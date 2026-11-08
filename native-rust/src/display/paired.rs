// Paired evidence is opt-in and bounded. This module never waits for DWM or
// disk. Raylib retains sole ownership of frame timing, input and presentation.
use super::{App, paired_desktop::Desktop, paired_store::Store};
use serde_json::json;
use std::{
    ffi::{CStr, c_char, c_void},
    path::Path,
    time::{Duration, Instant},
};

const LENGTH: Duration = Duration::from_secs(10);
// On the reported machine most assets first reached the GPU within 0.61 s.
const SAMPLE_MS: [u64; 8] = [0, 200, 550, 1250, 2700, 4700, 7000, 9100];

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
    start: Instant,
    next: Instant,
    next_token: u32,
    shots: u32,
    role: &'static str,
}

pub(super) struct Capture {
    active: Option<Run>,
    writing: Option<Store>,
    armed_for_next: bool,
}

impl Capture {
    pub(super) fn new(armed_for_next: bool) -> Self {
        Self {
            active: None,
            writing: None,
            armed_for_next,
        }
    }
    fn close_run(&mut self, reason: &str) {
        if let Some(mut run) = self.active.take() {
            run.desk.finish();
            run.store
                .handle()
                .record(json!({"kind":"window_ended","reason":reason,"requested_pairs":run.shots}));
            run.store.finish();
            self.writing = Some(run.store);
        }
    }

    pub(super) fn present(
        &mut self,
        app: &mut App,
        screen: i32,
        frame: u64,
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
            .is_some_and(|s| now.duration_since(s.start) >= LENGTH)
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
        if self.active.is_none()
            && self.writing.is_none()
            && (trigger || self.armed_for_next)
            && has_world
        {
            self.armed_for_next = false;
            let store = match Store::start(&profile.join("Diagnostics"), role) {
                Ok(s) => s,
                Err(e) => {
                    eprintln!("Could not start paired capture: {}", e.kind());
                    app.notify("Could not open the diagnostic capture folder.");
                    return false;
                }
            };
            let tx = store.handle();
            tx.record(json!({"kind":"capture_build","source_commit":commit,"base_commit":"fac8b19fc5c0151402c81dff2426bc78e1e80a97","version":env!("CARGO_PKG_VERSION"),
                "opengl_vendor":driver(0),"opengl_renderer":driver(1),"opengl_version":driver(2),
                "world_pixels":"marker-excluded image area","duration_ms":10000}));
            let hwnd = unsafe { ep_window_handle() } as usize;
            let desk = Desktop::start(hwnd, tx);
            let uuid = uuid::Uuid::new_v4();
            let token = u32::from_le_bytes(uuid.as_bytes()[..4].try_into().unwrap()).max(1);
            self.active = Some(Run {
                store,
                desk,
                start: now,
                next: now,
                next_token: token,
                shots: 0,
                role,
            });
            app.notify("Recording the game window for 10 seconds. Move and turn the camera.");
        }
        let Some(run) = self.active.as_mut() else {
            return false;
        };
        let game = app
            .game
            .as_ref()
            .expect("active capture requires native gameplay");
        let shot = (run.shots as usize) < SAMPLE_MS.len() && now >= run.next;
        let token = run.next_token;
        run.next_token = run.next_token.wrapping_add(1).max(1);
        let camera = app.camera;
        let position = game.physics.position().to_array();
        let player_yaw = game.physics.actor.yaw;
        let sample_no = run.shots;
        let mut info = GlSample::default();
        let tx = run.store.handle();
        let pose = json!({"frame":frame,"expected_token":token,"sample":shot,"scene":role,
            "camera_position":camera.position.to_array(),"camera_target":camera.target.to_array(),
            "camera_yaw":camera.yaw,"camera_pitch":camera.pitch,"player_position":position,"player_yaw":player_yaw,
            "focused":unsafe{raylib_sys::IsWindowFocused()},"minimized":unsafe{raylib_sys::IsWindowMinimized()}});
        if shot {
            tx.record(json!({"kind":"back_read_requested","expected_token":token,"frame":frame,"pose":pose}));
        }
        super::rect(8., 34., 184., 22., 0x181818ff);
        super::text(
            12.,
            35.,
            16.,
            &format!("F8 capture • frame {frame}"),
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
        run.shots += 1;
        if let Some(delay) = SAMPLE_MS.get(run.shots as usize) {
            run.next = run.start + Duration::from_millis(*delay);
            // At several seconds/frame near-simultaneous catch-up samples are
            // uninformative and put unnecessary pressure on the compositor.
            run.next = run.next.max(now + Duration::from_millis(150));
        }
        let world = &game.physics.map;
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
            "native_marker_matches":info.marker_matched!=0});
        let size = (info.fb_w as i64)
            .checked_mul(info.fb_h as i64)
            .and_then(|v| v.checked_mul(4));
        let pixels = if status == 2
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
