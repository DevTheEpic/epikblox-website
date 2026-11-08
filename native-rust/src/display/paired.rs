// Paired evidence is opt-in and bounded. This module never waits for DWM or
// disk. Raylib retains sole ownership of frame timing, input and presentation.
mod timing;
use self::timing::{Controls, Phase, Schedule, WAIT, WINDOW};
use super::{App, paired_desktop::Desktop, paired_store::Store};
use crate::ui::Frame;
use serde_json::json;
use std::{
    ffi::{CStr, c_char, c_void},
    path::Path,
    time::Instant,
};

#[repr(C)]
#[derive(Default)]
struct GlSample {
    qpc: u64,
    frequency: u64,
    qpc_done: u64,
    hwnd: u64,
    expected_dc: u64,
    current_dc: u64,
    expected_rc: u64,
    current_rc: u64,
    dc_hwnd: u64,
    expected_glfw: u64,
    current_glfw: u64,
    fb_w: i32,
    fb_h: i32,
    window_w: i32,
    window_h: i32,
    client_w: i32,
    client_h: i32,
    dpi_x: i32,
    dpi_y: i32,
    viewport: [i32; 4],
    scissor: [i32; 4],
    scissor_on: i32,
    read_fbo: i32,
    draw_fbo: i32,
    read_buffer: i32,
    draw_buffer: i32,
    default_read_buffer: i32,
    default_draw_buffer: i32,
    pack_pbo: i32,
    pack_alignment: i32,
    marker_drawn: i32,
    readback: i32,
    marker_matched: i32,
    byte_count: u32,
    rgba: *const u8,
    double_buffer: i32,
    pixel_format: i32,
    pixel_format_flags: u32,
    read_dc: u64,
    read_dc_hwnd: u64,
    read_dc_query: i32,
    gdi_clip_type: i32,
    gdi_clip: [i32; 4],
    gdi_map_mode: i32,
    gdi_marker_visible: i32,
    gdi_center_visible: i32,
    bound_read: i32,
    bound_draw: i32,
    selected_read: i32,
    selected_draw: i32,
    sample_buffers: i32,
    samples: i32,
    read_completeness: u32,
    draw_completeness: u32,
    direct_status: i32,
    blit_status: i32,
    control_status: i32,
    direct_bytes_changed: i32,
    direct_white_samples: i32,
    marker_expected_whites: i32,
    error_before: u32,
    error_select: u32,
    error_stamp: u32,
    error_read: u32,
    error_control: u32,
    error_blit: u32,
    error_restore: u32,
    stereo: i32,
    gdi_format_count: i32,
    gdi_layer: i32,
    gdi_pixel_type: i32,
    gdi_dc_origin: [i32; 2],
    wgl_format_query: i32,
    wgl_draw_window: i32,
    wgl_opengl: i32,
    wgl_doublebuffer: i32,
    wgl_stereo: i32,
    wgl_swap_method: i32,
    wgl_acceleration: i32,
    wgl_multisample_query: i32,
    wgl_sample_buffers: i32,
    wgl_samples: i32,
    wgl_format_error: u32,
    wgl_multisample_error: u32,
}
unsafe extern "C" {
    pub(super) fn ep_pair_gl_init();
    fn ep_render_probe_flush();
    fn ep_end_flushed();
    fn ep_window_handle() -> *mut c_void;
    fn ep_pair_stamp(token: u32, image: i32, out: *mut GlSample) -> i32;
    fn ep_pair_driver(field: i32) -> *const c_char;
    fn ep_observe_next_swap() -> i32;
    fn ep_take_swap_result(dc: *mut usize, ok: *mut i32, win32_error: *mut u32) -> i32;
}

fn driver(field: i32) -> String {
    let p = unsafe { ep_pair_driver(field) };
    if p.is_null() {
        return String::new();
    }
    unsafe { CStr::from_ptr(p) }
        .to_string_lossy()
        .chars()
        .take(200)
        .collect()
}

struct Run {
    store: Store,
    desk: Desktop,
    schedule: Schedule,
    next_token: u32,
    control_frames: u64,
    move_input_frames: u64,
    camera_input_frames: u64,
    control_samples: u64,
    origin: Option<([f32; 3], glam::Vec3)>,
    max_horizontal: f32,
    max_turn: f32,
    role: &'static str,
}

pub(super) struct Capture {
    active: Option<Run>,
    writing: Option<Store>,
    armed_for_next: bool,
}

impl Capture {
    pub(super) fn new(armed_for_next: bool) -> Self {
        if armed_for_next && crate::diagnostics::capture_commit().is_some() {
            crate::diagnostics::event("capture_startup_armed", 0, 1);
        }
        Self {
            active: None,
            writing: None,
            armed_for_next,
        }
    }
    pub(super) fn arm_relaunched_join(&mut self) {
        self.close_run("joined_another_game");
        self.armed_for_next = true;
        crate::diagnostics::event("capture_relaunch_armed", 0, 1);
    }
    fn close_run(&mut self, reason: &str) {
        if let Some(mut run) = self.active.take() {
            run.desk.finish();
            run.store
                .handle()
                .record(json!({"kind":"window_ended","reason":reason,"requested_pairs":run.schedule.shots,
                    "timing_phase":run.schedule.phase.name(),"elapsed_ms":run.schedule.armed_at.elapsed().as_millis() as u64,
                    "first_control_ms":run.schedule.first_action_in_ms,"control_frames":run.control_frames,
                    "move_input_frames":run.move_input_frames,"camera_input_frames":run.camera_input_frames,
                    "control_samples":run.control_samples,"max_horizontal_displacement_studs":run.max_horizontal,
                    "max_camera_turn_radians":run.max_turn}));
            run.store.finish();
            self.writing = Some(run.store);
        }
    }

    pub(super) fn present(
        &mut self,
        app: &mut App,
        screen: i32,
        frame: u64,
        input: &Frame,
        trigger: bool,
        profile: &Path,
    ) -> bool {
        let Some(commit) = crate::diagnostics::capture_commit() else {
            return false;
        };
        let role = match screen {
            2 => "studio_play",
            3 => "player",
            4 => "offline",
            _ => "",
        };
        // A change of surface can also happen while drawing (e.g. Stop or Leave).
        // Never hand a website, editor, account form or menu to either sampler.
        let has_world = !role.is_empty()
            && app.game.is_some()
            && app.editor.is_none()
            && !app.menu
            && !app.chat_open;
        let now = Instant::now();
        if self
            .active
            .as_ref()
            .is_some_and(|s| !has_world || s.role != role)
        {
            self.close_run("left_gameplay");
        } else if self
            .active
            .as_ref()
            .is_some_and(|s| s.schedule.done(now))
        {
            self.close_run("duration");
        }
        if self.writing.as_ref().is_some_and(Store::completed) {
            self.writing = None;
            app.notify("Capture ended. See Diagnostics / PairedCapture.");
        }
        if self.active.is_none()
            && self.writing.is_none()
            && trigger
            && !has_world
            && (app.editor.is_some() || app.game.is_none() && app.user["loggedIn"] == true)
        {
            self.armed_for_next = !self.armed_for_next;
            app.notify(if self.armed_for_next {
                "Capture armed for the next game. Editor and account pages are excluded."
            } else {
                "Capture disarmed."
            });
        }
        let continuing = self.active.is_some();
        if self.active.is_none()
            && self.writing.is_none()
            && (trigger || self.armed_for_next)
            && has_world
        {
            let pre_join = self.armed_for_next;
            self.armed_for_next = false;
            let store = match Store::start(&profile.join("Diagnostics"), role) {
                Ok(s) => s,
                Err(e) => {
                    eprintln!("Could not start paired capture: {}", e.kind());
                    app.notify("Could not open the diagnostic capture folder.");
                    return false;
                }
            };
            crate::diagnostics::event("paired_capture_started", frame, i64::from(pre_join));
            let tx = store.handle();
            tx.record(json!({"kind":"capture_build","source_commit":commit,"base_commit":"fac8b19fc5c0151402c81dff2426bc78e1e80a97","version":env!("CARGO_PKG_VERSION"),
                "opengl_vendor":driver(0),"opengl_renderer":driver(1),"opengl_version":driver(2),
                "world_pixels":"marker-excluded image area","duration_ms":WINDOW.as_millis() as u64,
                "max_wait_for_controls_ms":WAIT.as_millis() as u64,
                "trigger":"first_focused_game_control","pre_join_armed":pre_join}));
            let hwnd = unsafe { ep_window_handle() } as usize;
            let desk = Desktop::start(hwnd, tx);
            let uuid = uuid::Uuid::new_v4();
            let token = u32::from_le_bytes(uuid.as_bytes()[..4].try_into().unwrap()).max(1);
            self.active = Some(Run {
                store,
                desk,
                schedule: Schedule::new(now, pre_join),
                next_token: token,
                control_frames: 0,
                move_input_frames: 0,
                camera_input_frames: 0,
                control_samples: 0,
                origin: None,
                max_horizontal: 0.,
                max_turn: 0.,
                role,
            });
            app.notify("Capture armed. Walk or turn to start; press F8 again to start immediately.");
        }
        let Some(run) = self.active.as_mut() else {
            return false;
        };
        let game = app
            .game
            .as_ref()
            .expect("active capture requires native gameplay");
        let camera = app.camera;
        let position = game.physics.position().to_array();
        let player_yaw = game.physics.actor.yaw;
        let direction = (camera.target - camera.position).normalize_or_zero();
        let (origin, original_direction) = *run.origin.get_or_insert((position, direction));
        run.max_horizontal = run.max_horizontal.max((position[0] - origin[0]).hypot(position[2] - origin[2]));
        if original_direction.length_squared() > 0. && direction.length_squared() > 0. {
            let angle = original_direction.cross(direction).length().atan2(original_direction.dot(direction));
            run.max_turn = run.max_turn.max(angle);
        }
        let focused = input.focused != 0;
        let connected = game.connected();
        let eligible = focused && connected;
        let input_state = Controls::polled(input.keys, input.dx != 0. || input.dy != 0.,
            input.right != 0, camera.first_person() || camera.shift_lock);
        let controls = input_state.qualifies(focused, connected);
        let move_input = input_state.move_input;
        let camera_input = input_state.camera_input;
        let phase_before = run.schedule.phase;
        let sample_no = run.schedule.shots;
        let shot = run.schedule.sample(now, controls, continuing && trigger);
        run.control_frames += u64::from(controls);
        run.move_input_frames += u64::from(eligible && move_input);
        run.camera_input_frames += u64::from(eligible && camera_input);
        run.control_samples += u64::from(controls && shot);
        let tx = run.store.handle();
        let elapsed_ms = now.duration_since(run.schedule.armed_at).as_millis() as u64;
        if phase_before != run.schedule.phase {
            tx.record(json!({"kind":"timing_transition","phase":run.schedule.phase.name(),"frame":frame,
                "wait_ms":elapsed_ms,"eligible":eligible,"move_input":move_input,"camera_input":camera_input}));
        }
        if run.schedule.phase == Phase::Armed && !shot {
            // Preserve the writer budget while waiting. No readback or special
            // framebuffer operation is needed between the baseline and user input.
            super::text(12., 35., 16., "Capture armed: walk or turn, or F8 to start now.", 0xffffffff);
            return false;
        }
        let token = run.next_token;
        run.next_token = run.next_token.wrapping_add(1).max(1);
        let mut info = GlSample::default();
        let totals = crate::diagnostics::paired_activity();
        let pose = json!({"frame":frame,"expected_token":token,"sample":shot,"scene":role,
            "camera_position":camera.position.to_array(),"camera_target":camera.target.to_array(),
            "camera_yaw":camera.yaw,"camera_pitch":camera.pitch,"player_position":position,"player_yaw":player_yaw,
            "focused":input.focused!=0,"minimized":unsafe{raylib_sys::IsWindowMinimized()},
            "controls":{"wasd_bits":input_state.wasd,"orbit_keys":input_state.arrows,"right_drag":input_state.right_drag,"camera_input":camera_input,
                "move_input":move_input,"focused":input.focused!=0,"connected":game.connected(),"eligible":eligible},
            "active_input":totals.map(|t|t.0),"sim_ticks":totals.map(|t|t.1),"moving_ticks":totals.map(|t|t.2),
            "timing_phase":run.schedule.phase.name(),"elapsed_ms":elapsed_ms});
        if shot {
            tx.record(json!({"kind":"back_read_requested","expected_token":token,"frame":frame,"pose":pose}));
        }
        super::rect(8., 34., 184., 22., 0x181818ff);
        super::text(
            12.,
            35.,
            16.,
            &format!("F8 {} • frame {frame}", if run.schedule.phase == Phase::Armed { "armed" } else { "recording" }),
            0xffffffff,
        );
        // EndDrawing flushes a second, now-empty batch. No world/UI draws occur
        // after this readback and before the existing GLFW swap of this HWND.
        unsafe {
            ep_render_probe_flush();
        }
        let status = unsafe { ep_pair_stamp(token, shot.into(), &mut info) };
        let state = json!({"kind":"render_frame","frame":frame,"expected_token":token,"pose":pose,"scene":role,
            "camera_position":camera.position.to_array(),"camera_target":camera.target.to_array(),"player_position":position,
            "qpc_before_marker":info.qpc,"qpc_after_back_read":info.qpc_done,"qpc_frequency":info.frequency,
            "marker_drawn":info.marker_drawn!=0,"gl_status":status,"draw_fbo":info.draw_fbo,"viewport":info.viewport,
            "framebuffer_px":[info.fb_w,info.fb_h],"window":info.hwnd,"dc_hwnd":info.dc_hwnd,
            "current_glfw":info.current_glfw, "current_dc":info.current_dc, "current_rc":info.current_rc});
        tx.record(state);
        if !shot {
            unsafe {
                ep_end_flushed();
            }
            return true;
        }
        let world = &game.physics.map;
        // Only the default window's original marker can validate its image.
        // The private solid-color test is reported independently.
        let evidence = match status {
            2 => "validated_direct",
            3 => "validated_default_back_blit",
            -1 => "context_or_drawable_mismatch",
            -2 => "entry_point_unavailable",
            -3 => "unavailable_or_single_buffered_surface",
            -5 => "readback_allocation_limit",
            -6 => "probe_gl_error",
            -7 => "marker_mismatch",
            -8 => "destination_untouched",
            -9 => "framebuffer_or_selector_unavailable",
            -10 => "foreign_read_drawable",
            _ => "capture_unavailable",
        };
        let format = json!({
            "gdi_format_count":info.gdi_format_count,"gdi_layer":info.gdi_layer,
            "gdi_pixel_type":info.gdi_pixel_type,"gdi_dc_origin":info.gdi_dc_origin,
            "gl_stereo":info.stereo,
            "wgl_format_query":info.wgl_format_query,"wgl_format_error":info.wgl_format_error,
            "wgl_draw_window":info.wgl_draw_window,"wgl_opengl":info.wgl_opengl,
            "wgl_doublebuffer":info.wgl_doublebuffer,"wgl_stereo":info.wgl_stereo,
            "wgl_swap_method":info.wgl_swap_method,"wgl_acceleration":info.wgl_acceleration,
            "wgl_multisample_query":info.wgl_multisample_query,"wgl_multisample_error":info.wgl_multisample_error,
            "wgl_sample_buffers":info.wgl_sample_buffers,"wgl_samples":info.wgl_samples
        });
        let details = json!({
            "outcome":evidence,"pixel_format_probe":format,"direct_status":info.direct_status,"blit_status":info.blit_status,
            "control_status":info.control_status,"direct_bytes_changed":info.direct_bytes_changed,
            "direct_white_samples":info.direct_white_samples,"marker_expected_whites":info.marker_expected_whites,
            "wgl_read_dc_queried":info.read_dc_query!=0,"read_dc":info.read_dc,"read_dc_hwnd":info.read_dc_hwnd,
            "effective_read_fbo":info.bound_read,"effective_draw_fbo":info.bound_draw,
            "effective_read_buffer":info.selected_read,"effective_draw_buffer":info.selected_draw,
            "read_completeness":info.read_completeness,"draw_completeness":info.draw_completeness,
            "sample_buffers":info.sample_buffers,"samples":info.samples,
            "gdi_clip_type":info.gdi_clip_type,"gdi_clip":info.gdi_clip,"gdi_map_mode":info.gdi_map_mode,
            "gdi_marker_visible":info.gdi_marker_visible,"gdi_center_visible":info.gdi_center_visible,
            "gl_errors":{"before":info.error_before,"select":info.error_select,"stamp":info.error_stamp,
              "read":info.error_read,"control":info.error_control,"blit":info.error_blit,"restore":info.error_restore}
        });
        let meta = json!({"frame":frame,"sample_no":sample_no,"scene":role,"pose":pose,
            "parts":world.parts.len(),"terrain_cells":world.terrain.as_ref().map(|t|[t.columns,t.rows]),
            "framebuffer_px":[info.fb_w,info.fb_h],"window_units":[info.window_w,info.window_h],"client_px":[info.client_w,info.client_h],
            "dpi":[info.dpi_x,info.dpi_y],"window":info.hwnd,"dc_hwnd":info.dc_hwnd,"expected_dc":info.expected_dc,"current_dc":info.current_dc,
            "expected_rc":info.expected_rc,"current_rc":info.current_rc,"expected_glfw":info.expected_glfw,"current_glfw":info.current_glfw,
            "viewport":info.viewport,"scissor":info.scissor,"scissor_enabled":info.scissor_on!=0,
            "read_fbo":info.read_fbo,"draw_fbo":info.draw_fbo,"read_buffer":info.read_buffer,"draw_buffer":info.draw_buffer,
            "default_read_buffer":info.default_read_buffer,"default_draw_buffer":info.default_draw_buffer,
            "pack_buffer":info.pack_pbo,"pack_alignment":info.pack_alignment,"gl_doublebuffer":info.double_buffer,
            "pixel_format":info.pixel_format,"pixel_format_flags":info.pixel_format_flags,
            "capture_source":"default GL_BACK after world, UI and render batch flush; before existing GLFW swap",
            "qpc_before":info.qpc,"qpc_after":info.qpc_done,"qpc_frequency":info.frequency,"read_status":status,
            "native_marker_matches":info.marker_matched!=0,"readback_evidence":details});
        let size = (info.fb_w as i64)
            .checked_mul(info.fb_h as i64)
            .and_then(|v| v.checked_mul(4));
        let pixels = if matches!(status, 2 | 3) && info.marker_matched != 0
            && info.fb_w > 0
            && info.fb_h > 0
            && !info.rgba.is_null()
            && size == Some(info.byte_count.into())
            && info.byte_count <= 64 * 1024 * 1024
        {
            Some((info.fb_w as u32, info.fb_h as u32, unsafe {
                std::slice::from_raw_parts(info.rgba, info.byte_count as usize).to_vec()
            }))
        } else {
            None
        };
        // Queue the actual back pixels before swap. If WGL never returns,
        // the writer can still persist the last intended frame and camera state.
        tx.internal(token, meta, pixels);
        run.desk.sample(token, frame);
        let armed = unsafe { ep_observe_next_swap() } != 0;
        unsafe {
            ep_end_flushed();
        }
        let (mut dc, mut ok, mut error) = (0usize, 0, 0u32);
        let got = if armed {
            unsafe { ep_take_swap_result(&mut dc, &mut ok, &mut error) }
        } else {
            0
        };
        tx.record(json!({"kind":"swap_return","frame":frame,"expected_token":token,"end_drawing_returned":true,
            "swap_observer_armed":armed,"swap_observed":got,"swap_dc":(got==1).then_some(dc),
            "swap_succeeded":(got==1).then_some(ok!=0),"swap_win32_error":(got==1 && ok==0).then_some(error)}));
        true
    }
}

impl Drop for Capture {
    fn drop(&mut self) {
        self.close_run("application_exit");
    }
}
