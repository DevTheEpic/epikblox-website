#[path="display_lighting.rs"]
pub(crate) mod lighting;
use crate::editor::Editor;
use crate::diagnostics;
mod site_check;
mod lighting_check;
#[cfg(any(windows,test))]
mod paired;
#[cfg(any(windows,test))]
mod paired_store;
#[cfg(any(windows,test))]
mod paired_desktop;
use crate::lobby::{Command, Lobby};
use crate::ui::{self, Frame};
use crate::{
    appearance::{Appearances, OutfitNotice},
    avatar::{Avatars, HeldTools},
    camera::Camera,
    clock::FrameClock,
    map::{Map, parse_color},
    protocol::{self, Launch},
    service::{Api, GameRequest, PreparedGame, prepare_game_with_cancel},
    session::GameSession,
};
use anyhow::{Context, Result, ensure};
use crossbeam_channel::{Receiver, Sender, unbounded};
use glam::{Mat4, Quat, Vec3};
use raylib_sys as _;
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    ffi::{CString, c_char},
    path::{Path, PathBuf},
    sync::Arc,
    time::Instant,
};
use zeroize::Zeroizing;
#[repr(C)]
struct HudPlayer {
    name: *const c_char,
    player_id: u64,
    local: i32,
}
#[repr(C)]
#[derive(Default)]
struct HudRequest {
    target: u64,
    reason: *const c_char,
    note: *const c_char,
}

unsafe extern "C" {
    fn ep_init(assets: *const c_char, width: i32, height: i32, hidden: i32, studio: i32) -> i32;
    fn ep_close();
    fn ep_poll(f: *mut Frame);
    fn ep_input_edges_clear();
    fn ep_render_ready() -> i32;
    fn ep_mouse_mode(mode: i32);
    fn ep_cursor_test() -> i32;
    #[cfg(target_os = "windows")]
    fn ep_cursor_test_window() -> i32;
    fn ep_style(style: i32);
    fn ep_environment(eye: *const f32, target: *const f32, hour: f32, dt: f32, depth: f32, level: f32);
    fn ep_water_build(columns: i32, rows: i32, cell: f32, origin: *const f32, heights: *const f32,
                      level: f32, revival: i32, heightfield: i32) -> i32;
    fn ep_water_draw();
    fn ep_transparency(enabled: i32);
    fn ep_begin(color: u32);
    fn ep_end();
    fn ep_world(eye: *const f32, target: *const f32);
    fn ep_world_end();
    fn ep_draw_sky();
    fn ep_mesh(vertices: *const f32, count: i32) -> i32;
    fn ep_ept(path: *const c_char) -> i32;
    fn ep_reset_scene();
    fn ep_instances(mesh: i32, matrices: *const f32, count: i32, color: u32);
    fn ep_text(x: f32, y: f32, size: f32, text: *const c_char, color: u32);
    fn ep_rect(x: f32, y: f32, w: f32, h: f32, color: u32);
    fn ep_button(id: i32, x: f32, y: f32, w: f32, h: f32, text: *const c_char, enabled: i32)
    -> i32;
    fn ep_textbox(
        id: i32,
        x: f32,
        y: f32,
        w: f32,
        h: f32,
        text: *mut c_char,
        capacity: i32,
        secret: i32,
    ) -> i32;
    fn ep_focus(id: i32);
    fn ep_fullscreen() -> i32;
    fn ep_capture(path: *const c_char);
    fn ep_world_projectile(kind: i32, p: *const f32, v: *const f32, color: u32);
    fn ep_world_paint(p: *const f32, color: u32, seed: u32);
    fn ep_world_shield_load(glow: *const c_char, vortex: *const c_char);
    fn ep_world_shield(position: *const f32, eye: *const f32, target: *const f32);
    fn ep_world_burst(p: *const f32, eye: *const f32, target: *const f32, age: f32, radius: f32);
    fn ep_secret_save(path: *const c_char, data: *const u8, size: i32) -> i32;
    fn ep_secret_load(path: *const c_char, data: *mut u8, capacity: i32) -> i32;
    fn ep_audio_begin();
    fn ep_place_sound(clip:i32,id:*const c_char,distance:f32,radius:f32,gain:f32,pan:f32);
    fn ep_audio_end();
    fn ep_audio_event(op:*const c_char, kind:*const c_char, sound:*const c_char, slot:i32, lunge:i32, distance:f32, pan:f32);
    fn ep_audio_step(actor:*const c_char, speed:f32, distance:f32, pan:f32);
    fn ep_audio_rocket(id:u64, distance:f32, pan:f32);
    fn ep_damage_edges(w:f32, h:f32, amount:f32);
    fn ep_hud_toolbar(width:f32, player:*const c_char, health:f32, chat:i32, pack:i32, unread:i32) -> i32;
    fn ep_hud_slot(x:f32,y:f32,width:f32,height:f32,slot:i32,key:i32,label:*const c_char,selected:i32) -> i32;
    fn ep_hud_fade(seconds:f32,delay:f32) -> f32;
    fn ep_hud_open(help:i32);
    fn ep_hud_menu(width:f32,height:f32,roster:*const HudPlayer,count:i32,joined:i32,pending:i32,status:*const c_char,request:*mut HudRequest) -> i32;
    fn ep_hud_volume_get() -> i32;
    fn ep_hud_volume_set(value:i32);
    fn ep_audio_stop();
    fn ep_audio_idle();
    fn ep_selected(p: *const f32, s: *const f32);
}
fn c(s: &str) -> CString {
    CString::new(s.replace('\0', "")).unwrap()
}
fn text(x: f32, y: f32, size: f32, s: &str, color: u32) {
    unsafe { ep_text(x, y, size, c(s).as_ptr(), color) }
}
fn hud_label(x: f32, y: f32, size: f32, width: f32, value: &str, color: u32) {
    if width <= 0. {
        return;
    }
    let mut shown = value.to_owned();
    if ui::measure(size, &shown) > width {
        while !shown.is_empty() && ui::measure(size, &format!("{shown}...")) > width {
            shown.pop();
        }
        shown.push_str("...");
    }
    text(x, y, size, &shown, color);
}
fn backpack_layout(w: f32, h: f32, count: usize) -> (ui::Rect, usize, usize) {
    let columns = (((w - 64.).min(396.) / 66.).floor() as usize).max(1);
    let total_rows = count.div_ceil(columns).max(1);
    let rows = (((h - 180.) / 66.).floor() as usize).max(1).min(total_rows);
    let width = columns as f32 * 66. + 32.;
    let height = rows as f32 * 66. + 54.;
    (
        ui::Rect::new((w - width) / 2., (h - 96. - height).max(44.), width, height),
        columns,
        rows,
    )
}
fn rect(x: f32, y: f32, w: f32, h: f32, color: u32) {
    unsafe { ep_rect(x, y, w, h, color) }
}
fn button(id: i32, x: f32, y: f32, w: f32, h: f32, label: &str, enabled: bool) -> bool {
    unsafe { ep_button(id, x, y, w, h, c(label).as_ptr(), enabled as i32) != 0 }
}
fn field(id: i32, x: f32, y: f32, w: f32, h: f32, value: &mut String, secret: bool) -> bool {
    let mut buffer = Zeroizing::new([0u8; 1024]);
    let n = value.len().min(1023);
    buffer[..n].copy_from_slice(&value.as_bytes()[..n]);
    let active = unsafe {
        ep_textbox(
            id,
            x,
            y,
            w,
            h,
            buffer.as_mut_ptr().cast(),
            1024,
            secret as i32,
        ) != 0
    };
    let n = buffer.iter().position(|b| *b == 0).unwrap_or(1023);
    value.clear();
    value.push_str(&String::from_utf8_lossy(&buffer[..n]));
    active
}
fn draw(mesh: i32, matrices: &[Mat4], color: u32) {
    draw_style(mesh, matrices, color, if mesh == 1 { 1 } else { 0 });
}
fn draw_style(mesh: i32, matrices: &[Mat4], color: u32, style: i32) {
    if !matrices.is_empty() {
        unsafe {
            ep_style(style);
            ep_instances(mesh, matrices.as_ptr().cast(), matrices.len() as i32, color)
        }
    }
}
// The browser stores surfaces in +X, -X, +Y, -Y, +Z, -Z order.
// Only studs (3) and inlets (4) have maps. A missing entry gets its historic face default.
fn part_style(part: &crate::map::Part, mesh: i32, dynamic: bool) -> i32 {
    if mesh != 1 || dynamic { return 0; }
    let surfaces = part.extra.get("surfaces").and_then(Value::as_array);
    let mut bits = 0;
    for face in 0..6 {
        let default = match face { 2 => 3, 3 => 4, _ => 0 };
        let kind = surfaces.and_then(|v| v.get(face)).and_then(Value::as_i64).unwrap_or(default);
        let encoded = match kind { 3 => 1, 4 => 2, _ => 0 };
        bits |= encoded << (2 * face);
    }
    16 + bits
}
enum CharacterPose {
    Animated(HeldTools),
    Detached([Mat4; 6]),
}
impl CharacterPose {
    fn bones(&self) -> &[Mat4; 6] {
        match self {
            Self::Animated(pose) => pose.body_matrices(),
            Self::Detached(bones) => bones,
        }
    }
}
pub struct Scene {
    last_bones: std::collections::HashMap<String,[Mat4;6]>,
    avatars: Avatars,
    appearances: Appearances,
    local_outfit: Option<(String, OutfitNotice)>,
    terrain: Vec<(i32, u32)>,
    terrain_spec: Value,
    teapot_mesh: i32,
}
impl Scene {
    pub fn load(assets: &Path, map: &Map, api: Api) -> Result<Self> {
        unsafe {
            ep_reset_scene();
        }
        let avatars = Avatars::load(assets)?;
        let teapot_mesh = if map.game_id == "teapots-of-doom" {
            let path = assets.join("teapot-hazard.ept");
            let mesh = unsafe { ep_ept(c(path.to_str().context("Invalid teapot mesh path.")?).as_ptr()) };
            ensure!(mesh >= 0, "Could not load the teapot hazard mesh.");
            mesh
        } else { 0 };
        let glow = assets.join("forcefield_glow_main.png");
        let vortex = assets.join("forcefield_vortex_main.png");
        unsafe { ep_world_shield_load(c(glow.to_str().context("Invalid forcefield path.")?).as_ptr(),
                                      c(vortex.to_str().context("Invalid forcefield path.")?).as_ptr()); }
        let dir = std::env::var_os("LOCALAPPDATA")
            .map(PathBuf::from)
            .unwrap_or(std::env::current_dir()?)
            .join("EpikBloxClient/UserData/NativeAppearance");
        let appearances = Appearances::new(api, assets.into(), dir);
        let mut terrain = vec![];
        if let Some(t) = &map.terrain {
            for chunk in t.render_tiles() {
                let mut vertices = Vec::with_capacity(chunk.len() * 63);
                for [a, b, c] in chunk {
                    let normal = (b - a).cross(c - a).normalize_or_zero();
                    let mid = (a + b + c) / 3.;
                    let x = ((mid.x - t.origin[0]) / t.cell)
                        .floor()
                        .clamp(0., t.columns as f32 - 1.) as usize;
                    let z = ((mid.z - t.origin[1]) / t.cell)
                        .floor()
                        .clamp(0., t.rows as f32 - 1.) as usize;
                    let material = t
                        .materials
                        .get(z * t.columns + x)
                        .map(String::as_str)
                        .unwrap_or("grass");
                    let weights = match material {
                        "sand" => [0., 1., 0.],
                        "rock" => [0., 0., 1.],
                        _ => [1., 0., 0.],
                    };
                    for p in [a, b, c] {
                        vertices.extend_from_slice(&[
                            p.x,
                            p.y,
                            p.z,
                            normal.x,
                            normal.y,
                            normal.z,
                            p.x / 4.,
                            p.z / 4.,
                            0.,
                            0.,
                            0.,
                            0.,
                            0.,
                            0.,
                            0.,
                            0.,
                            0.,
                            0.,
                            0.,
                            0.,
                            0.,
                        ]);
                        let count = vertices.len();
                        vertices[count - 3..].copy_from_slice(&weights);
                    }
                }
                let mesh = unsafe { ep_mesh(vertices.as_ptr(), (vertices.len() / 21) as i32) };
                ensure!(mesh >= 0, "Could not upload terrain.");
                terrain.push((mesh, 0x70934fff));
            }
        }
        if let Some(t) = &map.terrain {
            if let Some(level) = t.water_level {
                let revival = t.extra.get("renderProfile").and_then(Value::as_str) == Some("revival2016");
                let heightfield = t.extra.get("heightfield").and_then(Value::as_bool).unwrap_or(false)
                    || map.extra.get("terrainSpec").is_some_and(|v| !v.is_null());
                ensure!(unsafe { ep_water_build(t.columns as i32,t.rows as i32,t.cell,
                    t.origin.as_ptr(),t.heights.as_ptr(),level,revival as i32,heightfield as i32) } != 0,
                    "Could not load the terrain water.");
            }
        }
        Ok(Self {
            last_bones: Default::default(),
            avatars,
            appearances,
            local_outfit: None,
            terrain,
            teapot_mesh,
            terrain_spec: map.extra.get("terrainSpec").cloned().unwrap_or(Value::Null),
        })
    }
    fn prepare_characters(&mut self, game: &mut GameSession, players: &[protocol::Player], dt: f32) -> Vec<Option<CharacterPose>> {
        let living: Vec<_> = players.iter().filter(|p| !p.dead).map(|p| p.id.clone()).collect();
        self.avatars.retain(&living);
        self.last_bones.retain(|id, _| players.iter().any(|p| &p.id == id));
        game.physics.retain_debris(players);
        players.iter().map(|player| {
            if !player.dead {
                let pose = self.avatars.pose(player, dt).ok()?;
                self.last_bones.insert(player.id.clone(), *pose.body_matrices());
                return Some(CharacterPose::Animated(pose));
            }
            if let Some(bones) = game.physics.debris_pose(&player.id) {
                return Some(CharacterPose::Detached(bones));
            }
            // The local head must still spawn in a room full of remote debris.
            let local = game.id.as_deref() == Some(player.id.as_str());
            if !game.physics.has_debris_room(local) { return None; }
            let bones = self.last_bones.remove(&player.id).or_else(|| {
                // A player may first appear in a snapshot already dead.
                self.avatars.pose(player, 0.).ok().map(|p| *p.body_matrices())
            })?;
            let bounds = std::array::from_fn(|i| self.avatars.body_bounds(i));
            game.physics.break_character(&player.id, bones, bounds, player.v.into());
            game.physics.debris_pose(&player.id).map(CharacterPose::Detached)
        }).collect()
    }
    fn follow_local_head(&self, game: &GameSession, camera: &mut Camera, players: &[protocol::Player], poses: &[Option<CharacterPose>]) {
        let local = players.iter().zip(poses).find(|(p, _)| game.id.as_deref() == Some(p.id.as_str()));
        let head = local.and_then(|(_, pose)| pose.as_ref())
            .map(|pose| self.avatars.head_center(pose.bones()))
            .unwrap_or_else(|| Camera::rest_head(game.physics.position()));
        let (revision, dead) = local.map_or((0, false), |(p, _)| (p.revision, p.dead));
        camera.follow_head(head, revision, dead, &game.physics);
    }
    pub fn render(&mut self, game: &mut GameSession, camera: &Camera, now: Instant, dt: f32) {
        let players = game.render_players(now);
        let poses = self.prepare_characters(game, &players, dt);
        self.render_prepared(game, camera, now, &players, &poses);
    }
    fn render_prepared(&mut self, game: &mut GameSession, camera: &Camera, now: Instant, players: &[protocol::Player], poses: &[Option<CharacterPose>]) {
        let changes = &game.part_updates;
        let mut batches = BTreeMap::<(i32, u32, i32,u8,u8), Vec<Mat4>>::new();
        let planes=lighting::view_planes();
        let shadowed=unsafe {lighting::ep_light_quality()>0};
        let mut lights=Vec::new();
        let mut casters=BTreeMap::<i32,Vec<lighting::Caster>>::new();
        let mut transparent = Vec::new();
        for (i, part) in game.physics.map.parts.iter().enumerate() {
            let update = changes.get(&i);
            if update.is_some_and(|u| u.gone) {
                continue;
            }
            let (base, q) = game.visual_part_pose(i, now).unwrap_or((part.p, part.q));
            let base = Vec3::from(base);
            let offset = Vec3::from(part.visual_position.unwrap_or(part.p)) - Vec3::from(part.p);
            let p = (base + offset).to_array();
            let size = part.visual_size.unwrap_or(part.s);
            if Vec3::from(p).distance_squared(camera.position) > 1800. * 1800. {
                continue;
            }
            let rot=Quat::from_array(q).normalize();
            if let Some(light)=lighting::source(part,p.into(),rot,size.into()){lights.push((i,light));}
            if part.alpha<=0.{continue;}
            let matrix = Mat4::from_scale_rotation_translation(
                size.into(),
                Quat::from_array(q).normalize(),
                p.into(),
            );
            let mesh = if game.physics.map.game_id == "teapots-of-doom" && part.name == "Teapot" && part.group == "Teapots" {
                self.teapot_mesh
            } else { part.visual_shape.unwrap_or(part.shape) as i32 };
            let bounds=lighting::Bounds::primitive(mesh,matrix);
            let visible=bounds.as_ref().is_none_or(|b|b.visible(&planes));
            if shadowed && part.alpha>=0.95 && part.extra.get("castShadow").and_then(Value::as_bool)!=Some(false) {
                casters.entry(mesh).or_default().push(lighting::Caster{id:i,matrix,radius:Vec3::from(size).length()*0.5,bounds});
            }
            if !visible {continue;}
            let color = update.and_then(|u| u.extra.get("color")).and_then(Value::as_str)
                .map(|c| parse_color(c,part.alpha)).unwrap_or_else(|| part.rgba());
            let style = part_style(part,mesh,update.is_some_and(|u| u.extra.contains_key("definition")));
            let (rough,metal)=lighting::factors(part);
            let key = (mesh,color,style,rough,metal);
            if part.alpha < 1.0 {
                transparent.push((Vec3::from(p).distance_squared(camera.position),key,matrix));
            } else {
                batches.entry(key).or_default().push(matrix);
            }
        }
        let mut bones=Vec::new();
        for pose in poses.iter().flatten() {
            for (i, bone) in pose.bones().iter().enumerate() {
                bones.push((self.avatars.body_mesh(i), *bone));
            }
        }
        lighting::shadows(camera,&mut lights,&casters,&self.terrain,&bones);
        for ((mesh,color,style,rough,metal), matrices) in batches {
            lighting::material(rough,metal);
            draw_style(mesh,&matrices,color,style);
        }
        lighting::material(225,0);
        for (mesh, color) in &self.terrain {
            draw_style(*mesh, &[Mat4::IDENTITY], *color, 2);
        }
        unsafe {ep_draw_sky();}
        self.local_outfit = None;
        let mut first_person_tool=None;
        let mut shields = Vec::new();
        unsafe{lighting::ep_shadow_poses_begin();}
        for (player, pose) in players.iter().zip(poses) {
            let revision = format!(
                "{}:{}",
                player.extra.get("equippedItems").unwrap_or(&Value::Null),
                player.extra.get("face").unwrap_or(&Value::Null)
            );
            let appearance = self.appearances.get(&player.name, &revision);
            let first_person = camera.first_person() && game.id.as_deref() == Some(player.id.as_str());
            if player.dead {
                if let Some(CharacterPose::Detached(bones)) = pose {
                    self.avatars.draw_body_pose(player, &appearance, bones, first_person);
                }
                continue;
            }
            if !game.offline && game.id.as_deref() == Some(&player.id) {
                let key = format!("{}:{revision}", player.name);
                self.local_outfit = self.appearances.notice(&key, now).map(|status| (key, status));
            }
            if !first_person && player.extra.get("protected") == Some(&Value::Bool(true)) {
                shields.push(player.p);
            }
            if let Some(CharacterPose::Animated(held)) = pose {
                if first_person {
                    first_person_tool = Some(held);
                } else {
                    self.avatars.draw_body_pose(player, &appearance, held.body_matrices(), false);
                    held.draw(false);
                }
            }
        }
        unsafe{lighting::ep_shadow_poses_end();}
        for projectile in game.projectiles.values() {
            let age = now.saturating_duration_since(projectile.received_at).as_secs_f32();
            let clearance = if projectile.slot() == 1 {
                game.physics.projectile_clearance(projectile.p, projectile.v, age)
            } else { None };
            let (p, v) = projectile.sample(age, clearance);
            unsafe { ep_world_projectile(projectile.slot(), p.as_ptr(), v.as_ptr(), projectile.tint()); }
        }
        for mark in &game.visuals.paint {
            unsafe { ep_world_paint(mark.p.as_ptr(), mark.color, mark.seed); }
        }
        let eye = camera.position.to_array();
        let target = camera.target.to_array();
        for burst in &game.visuals.bursts {
            let age = now.saturating_duration_since(burst.at).as_secs_f32();
            unsafe { ep_world_burst(burst.p.as_ptr(), eye.as_ptr(), target.as_ptr(), age, burst.radius); }
        }
        if !transparent.is_empty() {
            transparent.sort_unstable_by(|a,b| b.0.total_cmp(&a.0));
            unsafe { ep_transparency(1) };
            let mut matrices = Vec::new();
            for run in transparent.chunk_by(|a,b| a.1==b.1) {
                let (mesh,color,style,rough,metal)=run[0].1;
                lighting::material(rough,metal);
                matrices.clear();
                matrices.extend(run.iter().map(|part| part.2));
                draw_style(mesh,&matrices,color,style);
            }
            unsafe { ep_transparency(0) };
        }
        unsafe { ep_water_draw() };
        for position in shields {
            unsafe { ep_world_shield(position.as_ptr(), eye.as_ptr(), target.as_ptr()); }
        }
        if let Some(held)=first_person_tool {held.draw(true);}
    }
}
enum Reply {
    User(u64, Result<Value, String>),
    Progress(u64, u64, &'static str),
    Draft(u64, u64, Result<(Value, Arc<Map>), String>),
    Game(u64, u64, Result<PreparedGame, crate::transport::JoinFailure>),
    SignedOut(u64, Result<(), String>),
}
fn worker<T: Send + 'static>(
    tx: Sender<Reply>,
    f: impl FnOnce() -> Result<T> + Send + 'static,
    wrap: impl FnOnce(Result<T, String>) -> Reply + Send + 'static,
) {
    std::thread::spawn(move || {
        let _ = tx.send(wrap(f().map_err(|e| e.to_string())));
    });
}
struct App {
    api: Api,
    user: Value,
    busy: bool,
    error: String,
    session_file: PathBuf,
    game: Option<GameSession>,
    scene: Option<Scene>,
    camera: Camera,
    menu: bool,
    chat_open: bool,
    chat_visible: bool,
    players_visible: bool,
    chat_message_at: Option<Instant>,
    damage_flash: f32,
    last_health: Option<f32>,
    chat_active_at: Instant,
    unread_chat: i32,
    capture_frames: u8,
    menu_request: Option<Receiver<Result<String, String>>>,
    menu_status: String,
    backpack_open: bool,
    backpack_row: usize,
    chat: String,
    gui: bool,
    toast: String,
    toast_until: Option<Instant>,
    tx: Sender<Reply>,
    rx: Receiver<Reply>,
    pending: Option<GameRequest>,
    lobby: Lobby,
    editor: Option<Editor>,
    preview_editor: Option<(Editor, GameSession)>,
    pending_build: bool,
    auth_epoch: u64,
    last_game: Option<GameRequest>,
    join_progress: Option<&'static str>,
    join_generation: u64,
    join_cancel: Arc<std::sync::atomic::AtomicBool>,
    join_retry: crate::join_retry::JoinRetry,
}
impl App {
    fn new(
        api: Api,
        launch: Option<Launch>,
        assets: &Path,
        directory: Option<PathBuf>,
    ) -> Result<Self> {
        let (tx, rx) = unbounded();
        let dir = directory.unwrap_or(
            std::env::var_os("LOCALAPPDATA")
                .map(PathBuf::from)
                .unwrap_or(std::env::current_dir()?)
                .join("EpikBloxClient/UserData"),
        );
        std::fs::create_dir_all(&dir)?;
        let session_file = dir.join("native-session.bin");
        let volume = std::fs::read_to_string(dir.join("game-volume.txt"))
            .ok().and_then(|v| v.trim().parse::<i32>().ok()).unwrap_or(10);
        unsafe { ep_hud_volume_set(volume); }
        let mut bytes = Zeroizing::new([0u8; 4096]);
        let n = unsafe {
            ep_secret_load(
                c(session_file.to_str().unwrap_or("")).as_ptr(),
                bytes.as_mut_ptr(),
                4096,
            )
        };
        if n > 0 {
            api.restore_cookie(std::str::from_utf8(&bytes[..n as usize])?)?;
        }
        let pending = match &launch {
            Some(Launch::Play { game, server }) => Some(GameRequest {
                game: game.clone(),
                server: server.clone(),
            }),
            Some(Launch::Build { game: Some(id) }) => Some(GameRequest {
                game: format!("build:{id}"),
                server: None,
            }),
            Some(Launch::Build { game: None }) => None,
            None => None,
        };
        let lobby = Lobby::new(api.clone(), &dir, assets);
        let mut app = Self {
            api,
            user: Value::Null,
            busy: true,
            error: String::new(),
            session_file,
            game: None,
            scene: None,
            camera: Camera::default(),
            menu: false,
            chat_open: false,
            chat_visible: true,
            players_visible: true,
            chat_message_at: None,
            damage_flash: 0.,
            last_health: None,
            chat_active_at: Instant::now(),
            unread_chat: 0,
            capture_frames: 0,
            menu_request: None,
            menu_status: String::new(),
            backpack_open: false,
            backpack_row: 0,
            chat: String::new(),
            gui: true,
            toast: String::new(),
            toast_until: None,
            tx,
            rx,
            pending,
            lobby,
            editor: None,
            preview_editor: None,
            pending_build: matches!(launch, Some(Launch::Build { game: None })),
            auth_epoch: 0,
            last_game: None,
            join_progress: None,
            join_generation: 0,
            join_cancel: Arc::new(std::sync::atomic::AtomicBool::new(false)),
            join_retry: Default::default(),
        };
        let api = app.api.clone();
        worker(
            app.tx.clone(),
            move || api.current_user(),
            |result| Reply::User(0, result),
        );
        if matches!(launch, Some(Launch::Build { .. })) {
            app.lobby.navigate(crate::lobby::Page::Build);
        }
        Ok(app)
    }
    fn leave_studio(&mut self) {
        if let Some(mut editor)=self.editor.take(){editor.stop_preview();}
        if let Some((mut editor,_))=self.preview_editor.take(){editor.stop_preview();}
    }
    fn invalidate_join(&mut self) {
        self.join_progress = None;
        self.join_cancel.store(true, std::sync::atomic::Ordering::Relaxed);
        self.join_generation = self.join_generation.wrapping_add(1);
        self.join_retry = Default::default();
        self.last_game = None;
    }
    fn cancel_join(&mut self) {
        self.invalidate_join();
        self.busy = false;
    }
    fn join(&mut self, target: GameRequest, assets: &Path) {
        diagnostics::event("join_requested", 0, 0);
        let current_preview=self.editor.as_ref().and_then(|e|e.preview_id.as_deref())
            .or_else(||self.preview_editor.as_ref().and_then(|(e,_)|e.preview_id.as_deref()));
        if !target.game.strip_prefix("preview:").is_some_and(|id|Some(id)==current_preview) {
            self.leave_studio();
        }
        self.cancel_join();
        self.last_game = Some(target.clone());
        self.start_join_attempt(target, assets);
    }
    fn start_join_attempt(&mut self, target: GameRequest, assets: &Path) {
        self.join_cancel = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let cancel = self.join_cancel.clone();
        let generation = self.join_generation;
        self.busy = true;
        self.error.clear();
        let api = self.api.clone();
        let assets = assets.to_owned();
        let epoch = self.auth_epoch;
        let sender = self.tx.clone();
        if let Some(id) = target.game.strip_prefix("build:") {
            let id=id.to_owned();
            worker(sender, move || {
                ensure!(protocol::uuid(&id),"Invalid Studio place ID.");
                let doc=api.json(reqwest::Method::GET,&format!("/api/build/games/{id}"),None)?;
                let map=Arc::new(crate::service::map_from_build(&doc["world"])?);
                Ok((doc,map))
            }, move |result|Reply::Draft(epoch,generation,result));
            return;
        }
        std::thread::spawn(move || {
            let result = prepare_game_with_cancel(&api, target, &assets, cancel, |stage| {
                let _ = sender.send(Reply::Progress(epoch, generation, stage));
            })
                .map_err(crate::transport::JoinFailure::from_error);
            let _ = sender.send(Reply::Game(epoch, generation, result));
        });
    }
    fn join_failure(&mut self, reason: String, retry: Option<std::time::Duration>, now: Instant) {
        let delay = retry.and_then(|stable| self.join_retry.schedule(now, stable));
        self.busy = delay.is_some();
        let message = if let Some(delay) = delay {
            format!("{reason} Reconnecting in {}s (attempt {} of 5).", delay.as_secs(), self.join_retry.attempts)
        } else { reason };
        if let Some(editor)=self.editor.as_mut(){
            editor.report(message.clone());
            if delay.is_none(){editor.stop_preview();}
            return;
        }
        if let Some(game) = self.game.as_mut() {
            game.failure = Some(message);
        } else {
            self.error = message;
        }
    }
    fn poll_join_retry(&mut self, now: Instant, assets: &Path) {
        if self.last_game.is_none() { return; }
        if let Some(game) = &mut self.game {
            if let Some(stable) = game.retry_after_disconnect.take() {
                let reason = game.failure.clone().unwrap_or_default();
                self.join_failure(reason, Some(stable), now);
            }
        }
        if self.join_retry.take_due(now) {
            if let Some(target) = self.last_game.clone() {
                if let Some(game) = &mut self.game {
                    game.failure = Some("Reconnecting to the game…".into());
                }
                self.start_join_attempt(target, assets);
            }
        }
    }
    fn replies(&mut self, assets: &Path) -> bool {
        let mut entered_game = false;
        while let Ok(reply) = self.rx.try_recv() {
            if let Reply::Progress(epoch, generation, stage) = reply {
                if epoch == self.auth_epoch && generation == self.join_generation {
                    self.join_progress = Some(stage);
                }
                continue;
            }
            match &reply {
                Reply::User(epoch, _) | Reply::SignedOut(epoch, _) | Reply::Game(epoch, _, _) | Reply::Draft(epoch, _, _)
                    if *epoch != self.auth_epoch =>
                {
                    continue;
                }
                Reply::Game(_, generation, _) | Reply::Draft(_, generation, _) if *generation != self.join_generation => continue,
                _ => {}
            }
            self.busy = false;
            if matches!(reply, Reply::Game(..)) {
                self.join_progress = None;
            }
            match reply {
                Reply::Progress(..) => unreachable!(),
                Reply::User(_, Ok(value)) => {
                    if self.user["loggedIn"]==true && (value["loggedIn"]!=true || self.user["username"]!=value["username"]){
                        self.cancel_join();
                        self.leave_studio();self.game=None;self.scene=None;
                    }
                    self.user = value;
                    self.lobby.sync_user(&self.user);
                    if self.pending_build && self.user["loggedIn"] == true {
                        self.lobby.navigate(crate::lobby::Page::Build);
                        self.pending_build = false;
                    }
                    if self.user["loggedIn"] == true {
                        if let Some(cookie) = self.api.cookie() {
                            let saved = unsafe {
                                ep_secret_save(
                                    c(self.session_file.to_str().unwrap_or("")).as_ptr(),
                                    cookie.as_ptr(),
                                    cookie.len() as i32,
                                )
                            };
                            if saved == 0 {
                                let _ = std::fs::remove_file(&self.session_file);
                                self.error = "Could not save sign-in on this device.".into();
                            }
                        }
                        if let Some(target) = self.pending.take() {
                            self.join(target, assets);
                        }
                    } else if self.pending.take().is_some() {
                        self.error = "Log in to join this game.".into();
                    }
                }
                Reply::Draft(_,_,result)=>{
                    match result.map_err(anyhow::Error::msg).and_then(|(doc,map)|{
                        let mut editor=Editor::new(self.api.clone(),doc)?;
                        if let (Some(dir),Some(username))=(self.session_file.parent(),self.user["username"].as_str()){editor.attach_profile(dir,username);}
                        let draft=GameSession::draft(map,editor.document["name"].as_str().unwrap_or("Studio").into())?;
                        let scene=Scene::load(assets,&draft.physics.map,self.api.clone())?;
                        Ok((editor,draft,scene))
                    }){
                        Ok((editor,draft,scene))=>{self.preview_editor=None;self.editor=Some(editor);self.game=Some(draft);self.scene=Some(scene);self.menu=false;unsafe{ep_audio_stop();ep_mouse_mode(0);ep_focus(0);}},
                        Err(e)=>self.error=e.to_string()
                    }
                }
                Reply::Game(_, _, Ok(prepared)) => {
                    diagnostics::event("join_prepared",0,0);
                    diagnostics::stage(diagnostics::LOADING);
                    let is_studio_preview=self.editor.as_ref().and_then(|e| e.preview_id.as_deref())==prepared.game.strip_prefix("preview:") && prepared.game.starts_with("preview:");
                    match GameSession::new(prepared).and_then(|session| {
                        Scene::load(assets, &session.physics.map, self.api.clone())
                            .map(|scene| (session, scene))
                    }) {
                        Ok((game, scene)) => {
                            if is_studio_preview {
                                if let (Some(editor),Some(draft))=(self.editor.take(),self.game.take()) {self.preview_editor=Some((editor,draft));}
                            } else {self.editor=None;}
                            self.game = Some(game);
                            entered_game = true;
                            self.scene = Some(scene);
                            self.camera = Camera::default();
                            self.menu = false;
                            self.chat_open = false;
                            self.chat_visible = true;
                            self.players_visible = true;
                            self.chat_message_at = None;
                            self.chat_active_at = Instant::now();
                            self.unread_chat = 0;
                            self.capture_frames = 0;
                            self.damage_flash = 0.;
                            self.last_health = None;
                            self.menu_request = None;
                            self.menu_status.clear();
                            unsafe { ep_audio_stop(); }
                            self.backpack_open = false;
                            self.backpack_row = 0;
                            self.gui = true;
                        }
                        Err(e) => self.join_failure(e.to_string(), None, Instant::now()),
                    }
                }
                Reply::SignedOut(_, result) => {
                    self.leave_studio();
                    self.user = Value::Null;
                    self.editor = None;
                    self.game = None;
                    self.scene = None;
                    let _ = std::fs::remove_file(&self.session_file);
                    self.lobby.sync_user(&self.user);
                    if let Err(e) = result {
                        self.error = format!(
                            "Signed out on this device. Server logout could not finish: {e}"
                        );
                    }
                }
                Reply::User(_, Err(e)) => self.error = e,
                Reply::Game(_, _, Err(e)) => {
                    self.join_failure(e.message, e.retryable.then_some(std::time::Duration::ZERO), Instant::now());
                }
            }
        }
        entered_game
    }
    fn notify(&mut self, message: &str) {
        self.toast = message.into();
        self.toast_until = Some(Instant::now() + std::time::Duration::from_secs(4));
    }
    fn toggle_game_gui(&mut self) {
        self.gui = !self.gui;
        self.notify(if self.gui {
            "GUI visible"
        } else {
            "Press F10 to regain GUI"
        });
    }
    fn lobby(&mut self, f: &Frame, assets: &Path) {
        let commands = self
            .lobby
            .draw(f, &self.user, self.busy, &self.error, false);
        self.commands(commands, assets);
    }
    fn commands(&mut self, commands: Vec<Command>, assets: &Path) {
        for command in commands {
            match command {
                Command::Play(target) => {
                    if !self.busy {
                        self.join(target, assets);
                    }
                }
                Command::Login {
                    identifier,
                    password,
                    factor,
                } => {
                    if self.busy {
                        continue;
                    }
                    self.busy = true;
                    self.error.clear();
                    self.leave_studio();
                    self.invalidate_join();
                    self.auth_epoch += 1;
                    let epoch = self.auth_epoch;
                    let api = self.api.clone();
                    worker(
                        self.tx.clone(),
                        move || api.login(&identifier, &password, &factor),
                        move |r| Reply::User(epoch, r),
                    );
                }
                Command::Signup { name, password } => {
                    if self.busy {
                        continue;
                    }
                    self.busy = true;
                    self.error.clear();
                    self.leave_studio();
                    self.invalidate_join();
                    self.auth_epoch += 1;
                    let epoch = self.auth_epoch;
                    let api = self.api.clone();
                    worker(
                        self.tx.clone(),
                        move || api.signup(&name, &password),
                        move |r| Reply::User(epoch, r),
                    );
                }
                Command::Logout => {
                    if self.busy {
                        continue;
                    }
                    self.busy = true;
                    self.error.clear();
                    let _ = std::fs::remove_file(&self.session_file);
                    self.user = Value::Null;
                    self.lobby.sync_user(&self.user);
                    self.leave_studio();
                    self.game = None;
                    self.scene = None;
                    self.pending = None;
                    self.invalidate_join();
                    self.auth_epoch += 1;
                    let epoch = self.auth_epoch;
                    let api = self.api.clone();
                    let logout_cookie = api.cookie();
                    worker(
                        self.tx.clone(),
                        move || {
                            let cookie = logout_cookie;
                            api.logout_cookie(cookie.as_deref())
                        },
                        move |r| Reply::SignedOut(epoch, r),
                    );
                }
                Command::RefreshUser => {
                    let api = self.api.clone();
                    let epoch = self.auth_epoch;
                    worker(
                        self.tx.clone(),
                        move || api.current_user(),
                        move |r| Reply::User(epoch, r),
                    );
                }
            }
        }
    }
    fn website_request(&mut self, message: &Value, cookie: &str, assets: &Path) -> Result<Value> {
        match message["action"].as_str().unwrap_or("") {
            "session" => {
                if cookie.is_empty() || message["loggedIn"] == false {
                    self.leave_studio();
                    self.invalidate_join();
                    self.auth_epoch += 1;
                    self.api.forget_session();
                    let _ = std::fs::remove_file(&self.session_file);
                    self.user = Value::Null;
                    self.lobby.sync_user(&self.user);
                    self.pending = None;
                    self.busy = false;
                    self.game = None;
                    self.scene = None;
                    self.editor = None;
                } else if self.api.cookie().as_deref() != Some(cookie)
                    || self.user["loggedIn"] != true
                {
                    self.leave_studio();
                    self.invalidate_join();
                    self.auth_epoch += 1;
                    self.game=None;self.scene=None;
                    self.api.browser_cookie(cookie)?;
                    self.busy = true;
                    let epoch = self.auth_epoch;
                    let api = self.api.clone();
                    worker(
                        self.tx.clone(),
                        move || api.current_user(),
                        move |r| Reply::User(epoch, r),
                    );
                }
                Ok(json!({"saved":true}))
            }
            "play" => {
                let target =
                    crate::site::launch(message["url"].as_str().unwrap_or(""), &self.api.origin())?;
                let request = match target {
                    Launch::Play { game, server } => GameRequest { game, server },
                    Launch::Build { game: Some(id) } => GameRequest {
                        game: format!("build:{id}"),
                        server: None,
                    },
                    Launch::Build { game: None } => return Ok(json!({"navigate":"/build"})),
                };
                ensure!(!cookie.is_empty(), "Log in to join this game.");
                self.leave_studio();
                self.game = None;
                self.scene = None;
                self.invalidate_join();
                self.auth_epoch += 1;
                self.api.browser_cookie(cookie)?;
                self.pending = Some(request);
                self.busy = true;
                self.error.clear();
                let epoch = self.auth_epoch;
                let api = self.api.clone();
                worker(
                    self.tx.clone(),
                    move || api.current_user(),
                    move |r| Reply::User(epoch, r),
                );
                Ok(json!({"started":true}))
            }
            "logout" => {
                self.api.browser_cookie(cookie)?;
                self.busy = false;
                self.commands(vec![Command::Logout], assets);
                Ok(json!({"signedOut":true}))
            }
            "fullscreen-state" => {
                Ok(json!({"fullscreen":unsafe{raylib_sys::IsWindowFullscreen()}}))
            }
            "fullscreen" | "fullscreen-set" => {
                let current = unsafe { raylib_sys::IsWindowFullscreen() };
                let wanted = message["fullscreen"].as_bool().unwrap_or(!current);
                if wanted != current {
                    unsafe {
                        ep_mouse_mode(0);
                        ep_fullscreen();
                    }
                }
                Ok(json!({"fullscreen":unsafe{raylib_sys::IsWindowFullscreen()}}))
            }
            _ => anyhow::bail!("Unsupported website action."),
        }
    }
    fn edit_frame(&mut self,f:&Frame,now:Instant,assets:&Path) {
        let editor=self.editor.as_mut().unwrap();
        let game=self.game.as_mut().unwrap();
        if std::mem::take(&mut editor.redraw){
            let changed=(||->Result<()>{
                let map=crate::service::map_from_build_reusing(&editor.document["world"],&game.physics.map)?;
                if game.physics.map.extra.get("terrainSpec")!=map.extra.get("terrainSpec"){
                    self.scene=Some(Scene::load(assets,&map,self.api.clone())?);
                }
                game.physics=game.physics.rebuild(Arc::new(map))?;
                Ok(())
            })();
            if let Err(e)=changed{editor.report(e.to_string());}
        }
        editor.frame(f);
        unsafe{ep_mouse_mode(editor.rotating as i32);}
        editor.preview_form(&mut game.physics.map);
        let cam=editor.camera;
        let eye=cam.position.to_array();let target=cam.target.to_array();
        let terrain=game.physics.map.terrain.as_deref();
        unsafe{
            ep_environment(eye.as_ptr(),target.as_ptr(),game.physics.map.lighting.as_ref().map_or(game.clock_hour,|v|v.hour),f.dt,terrain.map_or(0.,|t|t.depth(eye[0],eye[2])),terrain.and_then(|t|t.water_level).unwrap_or(0.));
            ep_world(eye.as_ptr(),target.as_ptr());
        }
        if let Some(scene)=self.scene.as_mut(){scene.render(game,&cam,now,0.);}
        editor.draw_selection(&game.physics.map);
        unsafe{ep_world_end();}
        if editor.thumbnail_requested {
            editor.thumbnail_requested=false;
            editor.publish();
        }
        if !editor.manipulate(f,&cam,&mut game.physics.map){editor.world_click(f,&cam,&game.physics.map);}
        let action=editor.draw(f,self.lobby.dark,assets,self.busy);
        match action{
            Some(crate::editor::StudioAction::Preview(game))=>self.join(GameRequest{game,server:None},assets),
            Some(crate::editor::StudioAction::Close)=>{self.cancel_join(); self.leave_studio();self.game=None;self.scene=None;unsafe{ep_mouse_mode(0);}}
            None=>{}
        }
    }
    fn return_to_studio(&mut self,assets:&Path){
        let Some((mut editor,draft))=self.preview_editor.take() else{return;};
        self.cancel_join();
        self.game.take(); // Dropping the preview transport also releases the seat.
        self.scene.take();
        editor.stop_preview();
        match Scene::load(assets,&draft.physics.map,self.api.clone()){
            Ok(scene)=>self.scene=Some(scene),Err(e)=>editor.report(e.to_string()),
        }
        self.game=Some(draft);self.editor=Some(editor);self.menu=false;self.chat_open=false;self.gui=true;
        unsafe{ep_audio_stop();ep_mouse_mode(0);ep_focus(0);}
    }
    fn studio_test_bar(&mut self,f:&Frame,assets:&Path){
        let Some((editor,_))=self.preview_editor.as_ref() else{return;};
        let frame=ui::begin(f);let x=frame.width as f32/2.-62.;
        let stop=ui::button(2080,ui::Rect::new(x,5.,105.,30.),"Stop test",true) || f.pressed & (1<<23)!=0;
        if ui::outline(2081,ui::Rect::new(x+111.,5.,140.,30.),"Copy test link",true) {
            if let Some(id)=&editor.preview_id {unsafe{raylib_sys::SetClipboardText(c(&format!("epikblox://play?game=preview:{id}")).as_ptr())};}
        }
        ui::end();if stop{self.return_to_studio(assets);}
    }
    fn playing(&mut self, f: &Frame, now: Instant, assets: &Path) {
        let preview = self.game.as_ref().is_some_and(|game| game.game.starts_with("preview:"));
        if !preview {
            let _ = self.lobby.draw(f, &self.user, self.busy, "", true);
        }
        let w = f.width as f32;
        let h = f.height as f32;
        let dt = f.dt.clamp(0., 0.1);
        if f.pressed & (1 << 1) != 0 {
            if self.chat_open {
                self.chat_open = false;
                unsafe {
                    ep_focus(0);
                }
            } else {
                self.menu = !self.menu;
                if self.menu { unsafe { ep_hud_open(0); } }
            }
        }
        let editor_typing = self.editor.as_ref().is_some_and(|e| e.typing);
        let chat_shortcut = f.pressed & ((1 << 4) | (1 << 2)) != 0;
        let mut opened_chat = false;
        if chat_shortcut && self.gui && !editor_typing && !self.menu && !self.chat_open {
            opened_chat = true;
            self.chat_open = true;
            self.chat_visible = true;
            unsafe {
                ep_focus(200);
            }
        }
        if f.pressed & (1 << 7) != 0 && !self.chat_open && !self.menu {
            self.camera.shift_lock = !self.camera.shift_lock;
        }
        if !self.chat_open && !self.menu && ui::key_pressed(258) {
            self.players_visible = !self.players_visible;
        }
        if !self.chat_open && !editor_typing && self.gui && !self.menu {
            if ui::key_pressed(96) { self.backpack_open = !self.backpack_open; }
            if ui::key_pressed(290) {
                self.menu = true;
                unsafe { ep_hud_open(1); }
            }
        }
        let joining = self.game.as_ref().is_some_and(|g| !g.connected());
        let blocked = self.menu || self.chat_open || f.focused == 0 || editor_typing || joining;
        let mode = if blocked {
            0
        } else if self.camera.first_person() || self.camera.shift_lock {
            2
        } else if f.right != 0 {
            1
        } else {
            0
        };
        unsafe {
            ep_mouse_mode(mode);
        }
        if mode != 0 {
            self.camera.turn(f.dx, f.dy, 1., h);
        }
        if !blocked {
            let key = |bit: u32| i32::from(f.keys & (1u32 << bit) != 0);
            self.camera.orbit_keys(key(7) - key(6), key(8) - key(9), dt);
            let zoom = i32::from(f.pressed & (1 << 20) != 0) - i32::from(f.pressed & (1 << 21) != 0);
            if zoom != 0 { self.camera.zoom_key(zoom); }
        }
        let ui_scale = ui::display_scale();
        let over_backpack = self.gui
            && self.backpack_open
            && self.game.as_ref().is_some_and(|game| {
                backpack_layout(w / ui_scale, h / ui_scale, game.tools.len())
                    .0
                    .contains(f.mx / ui_scale, f.my / ui_scale)
            });
        if !blocked
            && !over_backpack
            && !(self.editor.is_some()
                && (f.mx >= f.width as f32 - 276. * ui_scale || f.my <= 96. * ui_scale))
        {
            self.camera.zoom(f.wheel);
        }
        let game = self.game.as_mut().unwrap();
        game.poll(now);
        if game.render_rebuild {
            let spec = game
                .physics
                .map
                .extra
                .get("terrainSpec")
                .cloned()
                .unwrap_or(Value::Null);
            if self
                .scene
                .as_ref()
                .is_none_or(|scene| scene.terrain_spec != spec)
            {
                self.scene = None;
                match Scene::load(assets, &game.physics.map, self.api.clone()) {
                    Ok(scene) => self.scene = Some(scene),
                    Err(e) => self.error = e.to_string(),
                }
            }
            game.render_rebuild = false;
        }
        game.input
            .sample(f.keys, f.pressed & 1 != 0, f.focused != 0, blocked);
        diagnostics::stage(diagnostics::SIMULATION);
        game.advance(dt, self.camera.yaw, mode == 2, now);
        diagnostics::stage(diagnostics::DRAW);
        let mut hud_players = game.render_players(now);
        let poses = self.scene.as_mut().map(|scene| {
            let poses = scene.prepare_characters(game, &hud_players, dt);
            scene.follow_local_head(game, &mut self.camera, &hud_players, &poses);
            poses
        });
        self.damage_flash = (self.damage_flash - dt * 1.7).max(0.);
        if let Some(hp) = game.my_player.as_ref().map(|p| p.health) {
            if let Some(old) = self.last_health {
                if hp < old { self.damage_flash = self.damage_flash.max((0.3 + (old-hp)/75.).min(1.)); }
            }
            self.last_health = Some(hp);
        }
        let spatial = |source: Vec3| {
            let delta = source - self.camera.position;
            (delta.length(), delta.normalize_or_zero().dot(self.camera.right()))
        };
        unsafe { ep_audio_begin(); }
        for sound in game.physics.map.sounds.iter().filter(|s|s.enabled) {
            let (distance,pan)=spatial(Vec3::from(sound.p));
            if distance<sound.radius {
                let index=match sound.asset.as_str() {"tick"=>0,"boing"=>1,"bass"=>2,"impact"=>3,_=>continue};
                unsafe{ep_place_sound(index,c(&sound.id).as_ptr(),distance,sound.radius,sound.volume,pan);}
            }
        }
        for player in &hud_players {
            if !player.dead && matches!(player.state.as_str(), "Walk" | "Run") {
                let (distance, pan) = spatial(Vec3::from(player.p) + Vec3::Y * 3.);
                unsafe { ep_audio_step(c(&player.id).as_ptr(), player.speed, distance, pan); }
            }
        }
        for (id, projectile) in &game.projectiles {
            if projectile.kind == "rocket" {
                let (distance, pan) = spatial(Vec3::from(projectile.p));
                unsafe { ep_audio_rocket(*id, distance, pan); }
            }
        }
        for effect in std::mem::take(&mut game.effects) {
            let op = if effect["type"] == "combat" { &effect["op"] } else { &effect["name"] };
            let projectile = &effect["projectile"];
            let position = [&effect["p"], &projectile["p"]].into_iter()
                .find_map(|v| serde_json::from_value::<[f32; 3]>(v.clone()).ok())
                .map(Vec3::from)
                .or_else(|| effect["id"].as_str().and_then(|id| game.player_position(id)))
                .unwrap_or_else(|| game.physics.position());
            let (distance, pan) = spatial(position);
            unsafe {
                ep_audio_event(c(op.as_str().unwrap_or("")).as_ptr(),
                    c(projectile["kind"].as_str().unwrap_or("")).as_ptr(),
                    c(effect["sound"].as_str().unwrap_or("")).as_ptr(),
                    effect["slot"].as_i64().unwrap_or(0) as i32,
                    (effect["lunge"] == true) as i32, distance, pan);
            }
        }
        unsafe { ep_audio_end(); }
        unsafe {
            let terrain = game.physics.map.terrain.as_deref();
            let eye = self.camera.position;
            ep_environment(eye.to_array().as_ptr(),self.camera.target.to_array().as_ptr(),
                game.physics.map.lighting.as_ref().map_or(game.clock_hour,|v|v.hour),dt,terrain.map_or(0.,|t| t.depth(eye.x,eye.z)),
                terrain.and_then(|t| t.water_level).unwrap_or(0.));
            ep_world(
                self.camera.position.to_array().as_ptr(),
                self.camera.target.to_array().as_ptr(),
            );
        }
        if let (Some(scene), Some(poses)) = (&mut self.scene, &poses) {
            scene.render_prepared(game, &self.camera, now, &hud_players, poses);
            if let Some(editor) = self.editor.as_ref() {
                if let Some(index) = editor.selected_part(&game.physics.map) {
                    let part = &game.physics.map.parts[index];
                    unsafe {
                        ep_selected(part.p.as_ptr(), part.s.as_ptr());
                    }
                }
            }
        }
        unsafe {
            ep_world_end();
        }
        if let Some(last) = game.chat.back().map(|line|line.at) {
            if self.chat_message_at != Some(last) {
                let fresh = game.chat.iter().rev().take_while(|line|self.chat_message_at.is_none_or(|at|line.at > at)).count();
                if !self.chat_visible {
                    self.unread_chat=(self.unread_chat + fresh as i32).min(100);
                }
                self.chat_active_at=now;
                self.chat_message_at=Some(last);
            }
        }
        if self.chat_visible { self.unread_chat=0; }
        if !blocked {
            for (i, slot) in game.tools.clone().iter().take(10).enumerate() {
                if f.pressed & (1 << (10 + i)) != 0 {
                    let slot = if game.equipped() == *slot { 0 } else { *slot };
                    if let Err(e) = game.equip(slot) {
                        self.error = e.to_string();
                    }
                }
            }
            let logical_w = w / ui_scale;
            let logical_h = h / ui_scale;
            let mx = f.mx / ui_scale;
            let my = f.my / ui_scale;
            let count = game.tools.len().min(10);
            let hotbar_width = count as f32 * 64_f32.min((logical_w - 34.) / count.max(1) as f32);
            let chat_width = 410_f32.min((logical_w * 0.48).max(240.));
            let chat_bottom = 80.
                + if game.chat.is_empty() && !self.chat_open {
                    0.
                } else {
                    170.
                };
            let players_width = 236_f32.min((logical_w * 0.36).max(150.));
            let over_gui = self.gui
                && (my < 36.
                    || self.scene.as_ref().is_some_and(|s| s.local_outfit.is_some())
                        && outfit_notice_rect(logical_w, logical_h).contains(mx, my)
                    || self.chat_visible
                        && ui::Rect::new(10., 46., chat_width, chat_bottom - 46.).contains(mx, my)
                    || self.players_visible
                        && ui::Rect::new(
                            logical_w - players_width - 8.,
                            44.,
                            players_width,
                            30. + hud_players.len().min(20) as f32 * 28.,
                        )
                        .contains(mx, my)
                    || count > 0
                        && ui::Rect::new(
                            (logical_w - hotbar_width) / 2.,
                            logical_h - 74.,
                            hotbar_width,
                            62.,
                        )
                        .contains(mx, my)
                    || self.backpack_open
                        && backpack_layout(logical_w, logical_h, game.tools.len())
                            .0
                            .contains(mx, my));
            if f.left != 0 && !over_gui && self.editor.is_none() {
                let aim = self.camera.aim(f.mx, f.my, w, h, mode == 2);
                let target = game.physics.cursor_target(self.camera.position, aim);
                let op = if game.equipped() == 12 { "cola" } else { "use" };
                if let Err(e)=game.action(json!({"type":"tool","op":op,"aim":aim.to_array(),"target":target.to_array(),"rayOrigin":self.camera.position.to_array()})){self.error=e.to_string();}
            }
        }
        if self.gui {
            let logical = ui::begin(f);
            let w = logical.width as f32;
            let h = logical.height as f32;
            ui::input(!self.menu);
            unsafe { ep_damage_edges(w,h,self.damage_flash); }
            if !self.menu {
                for actor in hud_players.iter().filter(|p|!p.dead) {
                    let pos = Vec3::from(actor.p) + Vec3::Y * 6.3;
                    if self.camera.position.distance_squared(pos) > 100.*100. {continue;}
                    let Some(line) = game.chat.iter().rev().take_while(|l| now.saturating_duration_since(l.at).as_secs_f32()<5.)
                        .find(|l| l.name == actor.name) else {continue};
                    let Some(p) = self.camera.project(pos,glam::Vec2::new(w,h)) else {continue};
                    let width = (ui::measure(16,&line.text)+16.).clamp(36.,200.);
                    let height = ui::text_height(16.,width-16.,&line.text).min(68.)+10.;
                    let x=p.x-width/2.; let y=p.y-height;
                    if x+width<0. || x>w || y+height<0. || y>h {continue;}
                    rect(x,y,width,height,0xfafafaf0);
                    rect(p.x-3.,p.y,6.,3.,0xfafafaf0);
                    ui::clip(ui::Rect::new(x,y,width,height));
                    ui::label(x+8.,y+4.,16,width-16.,&line.text,0x202020ff);
                    ui::unclip();
                }
            }
            let health = game.my_player.as_ref()
                .filter(|p| p.max_health > 0.)
                .map_or(0., |p| (p.health/p.max_health).clamp(0.,1.));
            let username = game.my_player.as_ref().map_or("", |p| p.name.as_str());
            match unsafe { ep_hud_toolbar(w, c(username).as_ptr(), health,
                self.chat_visible as i32, self.backpack_open as i32, self.unread_chat) } {
                1 => { self.menu=true; unsafe { ep_hud_open(0); } },
                2 => {
                    self.chat_visible=!self.chat_visible;
                    self.chat_active_at=now;
                    if !self.chat_visible { self.chat_open=false; unsafe { ep_focus(0); } }
                }
                3 => self.backpack_open=!self.backpack_open,
                4 => self.players_visible=!self.players_visible,
                _ => {}
            }
            if self.players_visible {
                let players = &mut hud_players;
                players.sort_by_key(|p| {
                    (
                        game.id.as_deref() != Some(p.id.as_str()),
                        p.name.to_lowercase(),
                    )
                });
                let width = 236_f32.min((w * 0.36).max(150.));
                let x = w - width - 8.;
                let count = players.len().min(20);
                rect(x, 44., width, 30. + count as f32 * 28., 0x242424bd);
                text(
                    x + 10.,
                    50.,
                    17.,
                    &format!("Players ({})", players.len()),
                    0xffffffff,
                );
                for (i, player) in players.iter().take(count).enumerate() {
                    let y = 76. + i as f32 * 28.;
                    if game.id.as_deref() == Some(player.id.as_str()) {
                        rect(x, y - 2., width, 27., 0xffffff22);
                    }
                    hud_label(x + 12., y, 17., width - 24., &player.name, 0xffffffff);
                }
            }

            let count = game.tools.len().min(10);
            let slot_width = 64_f32.min((w - 34.) / count.max(1) as f32);
            let hotbar_width = count as f32 * slot_width;
            for (i, slot) in game.tools.clone().iter().take(count).enumerate() {
                let x = (w - hotbar_width) / 2. + i as f32 * slot_width;
                let r = ui::Rect::new(x + 2., h - 74., slot_width - 4., 62.);
                let selected = game.equipped() == *slot;
                let pressed = unsafe { ep_hud_slot(r.x,r.y,r.w,r.h,*slot as i32,((i+1)%10) as i32,
                    c(tool_name(*slot)).as_ptr(),selected as i32) } != 0;
                if game.connected() && pressed {
                    let slot = if selected { 0 } else { *slot };
                    if let Err(e) = game.equip(slot) {
                        self.error = e.to_string();
                    }
                }
            }
            if self.backpack_open {
                let (panel, columns, rows) = backpack_layout(w, h, game.tools.len());
                let total_rows = game.tools.len().div_ceil(columns);
                let max_row = total_rows.saturating_sub(rows);
                self.backpack_row = self.backpack_row.min(max_row);
                if panel.contains(logical.mx, logical.my) && logical.wheel != 0. {
                    self.backpack_row =
                        (self.backpack_row as isize - logical.wheel.round() as isize)
                            .clamp(0, max_row as isize) as usize;
                }
                ui::fill(panel, 0x242424ee);
                text(
                    panel.x + 16.,
                    panel.y + 12.,
                    21.,
                    &format!("Backpack ({})", game.tools.len()),
                    0xffffffff,
                );
                if game.tools.is_empty() {
                    text(
                        panel.x + 16.,
                        panel.y + 57.,
                        17.,
                        "Your backpack is empty.",
                        0xffffffff,
                    );
                } else {
                    let first = self.backpack_row * columns;
                    for (index, slot) in game
                        .tools
                        .clone()
                        .iter()
                        .enumerate()
                        .skip(first)
                        .take(rows * columns)
                    {
                        let cell = index - first;
                        let r = ui::Rect::new(
                            panel.x + 16. + (cell % columns) as f32 * 66.,
                            panel.y + 44. + (cell / columns) as f32 * 66.,
                            60.,
                            58.,
                        );
                        let selected = game.equipped() == *slot;
                        let key=if index < 10 {((index+1)%10) as i32} else {-1};
                        let pressed = unsafe { ep_hud_slot(r.x,r.y,r.w,r.h,*slot as i32,key,
                            c(tool_name(*slot)).as_ptr(),selected as i32) } != 0;
                        if game.connected() && pressed {
                            if let Err(e) = game.equip(if selected { 0 } else { *slot }) {
                                self.error = e.to_string();
                            }
                        }
                    }
                    if max_row > 0 {
                        text(
                            panel.x + panel.w - 108.,
                            panel.y + 16.,
                            14.,
                            &format!("{}/{} rows", self.backpack_row + 1, max_row + 1),
                            0xc8d3deff,
                        );
                    }
                }
            }
            if self.chat_visible {
                let chat_width = 410_f32.min((w * 0.48).max(240.));
                let chat_y = 46.;
                let chat_height = if game.chat.is_empty() && !self.chat_open {
                    0.
                } else {
                    170.
                };
                if chat_height > 0. {
                    if self.chat_open || ui::Rect::new(10.,chat_y,chat_width,chat_height+38.).contains(logical.mx,logical.my) {
                        self.chat_active_at=now;
                    }
                    let age=now.saturating_duration_since(self.chat_active_at).as_secs_f32();
                    let bg_alpha=(unsafe {ep_hud_fade(age,0.5)} * 153.) as u32;
                    let text_alpha=(unsafe {ep_hud_fade(age,30.)} * 255.) as u32;
                    rect(10., chat_y, chat_width, chat_height, 0x24242400 | bg_alpha);
                    ui::clip(ui::Rect::new(
                        18.,
                        chat_y + 6.,
                        chat_width - 16.,
                        chat_height - 12.,
                    ));
                    let lines: Vec<_> = game
                        .chat
                        .iter()
                        .rev()
                        .take(7)
                        .collect::<Vec<_>>()
                        .into_iter()
                        .rev()
                        .map(|line| format!("{}: {}", line.name, line.text))
                        .collect();
                    let heights: Vec<_> = lines
                        .iter()
                        .map(|line| ui::text_height(17., chat_width - 22., line))
                        .collect();
                    let mut y = chat_y + chat_height - 8. - heights.iter().sum::<f32>();
                    for (line, height) in lines.iter().zip(heights) {
                        ui::label(20., y, 17, chat_width - 22., line, 0xffffff00 | text_alpha);
                        y += height;
                    }
                    ui::unclip();
                }
                let input_y = chat_y + chat_height + 4.;
                if self.chat_open {
                    field(200, 10., input_y, chat_width, 34., &mut self.chat, false);
                    if !opened_chat && f.pressed & (1 << 2) != 0 && !self.chat.trim().is_empty() {
                        if let Err(e) = game.send_chat(&self.chat) {
                            self.error = e.to_string();
                        } else {
                            self.chat.clear();
                            self.chat_open = false;
                            unsafe {
                                ep_focus(0);
                            }
                        }
                    }
                } else {
                    let prompt = ui::Rect::new(10., input_y, chat_width, 30.);
                    ui::fill(prompt, 0x24242499);
                    text(
                        20.,
                        input_y + 6.,
                        16.,
                        "To chat click here or press /",
                        0xffffffff,
                    );
                    if ui::hit(prompt) {
                        self.chat_open = true;
                        unsafe {
                            ep_focus(200);
                        }
                    }
                }
            }
            if let Some(scene) = self.scene.as_mut() {
                if let Some((key, status)) = scene.local_outfit.as_ref() {
                    let panel = outfit_notice_rect(w, h);
                    ui::fill(panel, 0x202020dc);
                    ui::label(panel.x + 7., panel.y + 8., 16, panel.w - 74., status.label(), 0xffffffff);
                    if *status != OutfitNotice::Loading && ui::button(8317,
                        ui::Rect::new(panel.x + panel.w - 61., panel.y + 4., 56., 28.), "Retry", true) {
                        scene.appearances.retry(key);
                    }
                }
            }
            // Place scripts draw plain text within the HUD and cannot cover the desktop or take focus.
            let script_width = (w * 0.45).max(150.).min(w - 20.);
            let mut script_y = h * 0.6;
            for line in game.place_ui.lines().iter().rev().take(3) {
                let height = ui::text_height(17., script_width - 16., line).min(h * 0.12) + 8.;
                script_y -= height;
                let panel = ui::Rect::new((w - script_width) * 0.5, script_y, script_width, height);
                ui::fill(panel, 0x182838d9);
                ui::clip(panel);
                ui::label(panel.x + 8., panel.y + 4., 17, script_width - 16., line, 0xffffffff);
                ui::unclip();
                script_y -= 3.;
            }
            if !game.hint.is_empty() {
                let left = if self.chat_visible {
                    438_f32.min(w * 0.51)
                } else {
                    16.
                };
                ui::label(
                    left,
                    48.,
                    18,
                    (w - left - if self.players_visible { 260. } else { 16. }).max(120.),
                    &game.hint,
                    0xffffffff,
                );
            }
            if !game.connected() || game.offline {
                text(
                    20.,
                    h - 40.,
                    18.,
                    game.failure.as_deref().unwrap_or(&game.status),
                    0xffdd9cff,
                );
            }
            if !self.error.is_empty() {
                ui::label(20., h - 108., 18, w - 40., &self.error, 0xffbabaff);
            }
            ui::input(true);
            ui::end();
        }
        if self.menu {
            let logical = ui::begin(f);
            let names: Vec<_> = hud_players.iter().map(|p|c(&p.name)).collect();
            let roster: Vec<_> = hud_players.iter().zip(&names).map(|(p, name)| HudPlayer {
                name: name.as_ptr(),
                player_id: if preview { 0 } else { p.extra.get("playerId").and_then(Value::as_u64).unwrap_or(0) },
                local: (game.id.as_deref()==Some(p.id.as_str())) as i32,
            }).collect();
            if let Some(rx)=&self.menu_request {
                match rx.try_recv() {
                    Ok(result) => {
                        self.menu_status=result.unwrap_or_else(|error|error);
                        self.menu_request=None;
                    }
                    Err(crossbeam_channel::TryRecvError::Disconnected) => {
                        self.menu_status="The account request was interrupted.".into();
                        self.menu_request=None;
                    }
                    Err(crossbeam_channel::TryRecvError::Empty) => {}
                }
            }
            let old_volume=unsafe { ep_hud_volume_get() };
            let mut request=HudRequest::default();
            let action=unsafe { ep_hud_menu(logical.width as f32,logical.height as f32,
                roster.as_ptr(),roster.len() as i32,game.connected() as i32,
                self.menu_request.is_some() as i32,c(&self.menu_status).as_ptr(),&mut request) };
            let volume=unsafe { ep_hud_volume_get() };
            if old_volume!=volume {
                if let Some(dir)=self.session_file.parent() {
                    if let Err(e)=std::fs::write(dir.join("game-volume.txt"),volume.to_string()) {
                        self.error=format!("Could not save game volume: {e}");
                    }
                }
            }
            match action {
                1 => self.menu=false,
                2 => {
                    match game.action(json!({"type":"tool","op":"reset"})) {
                        Ok(()) => self.menu=false,
                        Err(e) => self.error=e.to_string()
                    }
                }
                3 => {
                    unsafe { ep_audio_stop(); ep_mouse_mode(0); }
                    if self.preview_editor.is_some(){self.return_to_studio(assets);return;}
                    self.cancel_join();self.game=None; self.scene=None; self.editor=None; self.menu=false;
                }
                4 => { self.menu=false; self.capture_frames=3; }
                5 | 6 if !preview && request.target != 0 && self.menu_request.is_none() => {
                    let api=self.api.clone();
                    let target=request.target;
                    let game_id=game.game.clone();
                    let copy_text=|ptr:*const c_char| if ptr.is_null(){String::new()}else{
                        unsafe{ std::ffi::CStr::from_ptr(ptr).to_string_lossy().into_owned() }
                    };
                    let reason=copy_text(request.reason);
                    let note=copy_text(request.note);
                    let (tx,rx)=crossbeam_channel::bounded(1);
                    self.menu_request=Some(rx);
                    self.menu_status="Sending…".into();
                    std::thread::spawn(move || {
                        let result=(|| -> anyhow::Result<String> {
                            if action==6 {
                                api.json(reqwest::Method::POST,"/api/player-reports",
                                    Some(&json!({"playerId":target,"reason":reason,"note":note,"gameId":game_id})))?;
                                return Ok("Report sent to moderators.".into());
                            }
                            let current=api.json(reqwest::Method::GET,&format!("/api/friends?playerId={target}"),None)?;
                            let relationship=current["relationship"].as_str().unwrap_or("");
                            if relationship=="friends" { return Ok("Already friends.".into()); }
                            if relationship=="outgoing" { return Ok("Friend request already sent.".into()); }
                            let accept=relationship=="incoming";
                            let mut body=json!({"playerId":target,"action":if accept {"accept"}else{"request"}});
                            if let Some(id)=current.get("requestId") {body["requestId"]=id.clone();}
                            api.json(reqwest::Method::POST,"/api/friends",Some(&body))?;
                            Ok(if accept {"Friend request accepted."}else{"Friend request sent."}.into())
                        })();
                        let _=tx.send(result.map_err(|error|error.to_string()));
                    });
                }
                _ => {}
            }
            ui::end();
        }
        if !self.menu && self.game.as_ref().is_some_and(|g| !g.connected()) {
            unsafe {
                ep_mouse_mode(0);
            }
            let game = self.game.as_ref().unwrap();
            let failed = game.failure.is_some();
            let message = game.failure.as_deref().unwrap_or(&game.status).to_owned();
            let name = game.name.clone();
            let logical = ui::begin(f);
            let w = logical.width as f32;
            let h = logical.height as f32;
            let theme = ui::Theme::new(self.lobby.dark);
            ui::fill(ui::Rect::new(0., 0., w, h), 0x00000077);
            let r = ui::Rect::new((w - 520.) / 2., (h - 260.) / 2., 520., 260.);
            ui::panel(r, theme);
            ui::label(
                r.x + 24.,
                r.y + 24.,
                27,
                r.w - 48.,
                &if failed && self.busy {
                    format!("Reconnecting to {name}")
                } else if failed {
                    "Could not join game".into()
                } else {
                    format!("Joining {name}")
                },
                theme.fg,
            );
            ui::label(r.x + 24., r.y + 78., 19, r.w - 48., &message, theme.muted);
            let leave = ui::outline(
                410,
                ui::Rect::new(r.x + 24., r.y + 196., 210., 38.),
                "Back to games",
                true,
            );
            let retry = failed
                && ui::button(
                    411,
                    ui::Rect::new(r.x + 258., r.y + 196., 238., 38.),
                    "Retry",
                    !self.busy,
                );
            ui::end();
            if leave && self.preview_editor.is_some(){self.return_to_studio(assets);return;}
            if leave || retry {
                let target = self.last_game.clone();
                self.cancel_join();
                self.game = None;
                self.scene = None;
                self.editor = None;
                self.error.clear();
                if retry {
                    if let Some(target) = target {
                        self.join(target, assets);
                    }
                }
            }
        }
    }
}
fn outfit_notice_rect(w: f32, h: f32) -> ui::Rect {
    ui::Rect::new(10., h - 128., (w - 20.).min(342.), 36.)
}

pub(crate) fn tool_name(slot: u32) -> &'static str {
    match slot {
        1 => "Rocket",
        2 => "Sword",
        3 => "Sling",
        4 => "Ball",
        5 => "Bomb",
        6 => "Paint",
        7 => "Trowel",
        8 => "Delete",
        9 => "Grab",
        10 => "Clone",
        11 => "Radio",
        12 => "Cola",
        _ => "Tool",
    }
}
pub fn run() -> Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    #[cfg(target_os = "windows")]
    if args.iter().any(|a| a == "--cursor-test") {
        let result = unsafe { ep_cursor_test_window() };
        ensure!(
            result == 1,
            "Windows cursor visibility and release check failed ({result})."
        );
        return Ok(());
    }
    let option = |name: &str| {
        args.iter()
            .find_map(|a| a.strip_prefix(name).map(str::to_owned))
    };
    let exe = std::env::current_exe()?
        .parent()
        .context("Missing executable folder.")?
        .to_owned();
    let assets = option("--assets=").map(PathBuf::from).unwrap_or_else(|| {
        if exe.join("assets").is_dir() {
            exe.join("assets")
        } else {
            PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("assets")
        }
    });
    ensure!(
        assets.join("games.json").is_file(),
        "Native assets are missing. Run node native-rust/prepare-assets.mjs before building."
    );
    crate::assets::verify(&assets)?;
    let studio = args.iter().any(|arg| arg == "--studio");
    let launch = args
        .iter()
        .find(|a| a.starts_with("epikblox:") || a.starts_with(protocol::SITE))
        .map(|s| protocol::parse_launch(s))
        .transpose()?
        .or_else(|| studio.then_some(Launch::Build { game: None }));
    let api = if let Some(url) = option("--service=") {
        Api::at(&url)?
    } else {
        Api::new()?
    };
    if let Some(path) = option("--session-test=") {
        let token = Zeroizing::new(String::from(
            "__Host-epikblox_session=native-encryption-fixture",
        ));
        let path_c = c(&path);
        ensure!(
            unsafe { ep_secret_save(path_c.as_ptr(), token.as_ptr(), token.len() as i32) } == 1,
            "Could not encrypt session."
        );
        ensure!(
            unsafe { ep_secret_save(path_c.as_ptr(), token.as_ptr(), token.len() as i32) } == 1,
            "Could not replace the saved session."
        );
        let encrypted = std::fs::read(&path)?;
        ensure!(
            !encrypted
                .windows(token.len())
                .any(|bytes| bytes == token.as_bytes()),
            "Session was stored in plain text."
        );
        let mut restored = Zeroizing::new([0u8; 4096]);
        let size = unsafe { ep_secret_load(path_c.as_ptr(), restored.as_mut_ptr(), 4096) };
        ensure!(
            size == token.len() as i32 && &restored[..size as usize] == token.as_bytes(),
            "Saved session did not survive restart."
        );
        api.restore_cookie(std::str::from_utf8(&restored[..size as usize])?)?;
        ensure!(
            api.cookie().as_deref() == Some(token.as_str()),
            "Saved account cookie could not be restored."
        );
        std::fs::remove_file(&path)?;
        return Ok(());
    }
    let data_dir = option("--data-dir=").map(PathBuf::from);
    if args.iter().any(|arg| arg=="--local-test-peer") {
        ensure!(crate::site::local_origin(&api.origin()) && matches!(&launch,Some(Launch::Play{game,..}) if game.strip_prefix("preview:").is_some_and(protocol::uuid)), "Local test peer requires a private loopback preview.");
        let file=data_dir.as_deref().context("Missing private test profile.")?.join("local-peer-once");
        let token=Zeroizing::new(std::fs::read_to_string(&file)?);
        ensure!(token.len()==48 && token.bytes().all(|b|b.is_ascii_hexdigit()), "Invalid local test session.");
        std::fs::remove_file(file)?;
        api.restore_cookie(&format!("fixture={}",token.as_str()))?;
    }
    let mut app = App::new(api, launch, &assets, data_dir)?;
    let _diagnostics = diagnostics::Session::start(
        app.session_file.parent().context("Missing profile folder.")?, studio
    ).map_err(|error|eprintln!("Could not open the local diagnostic log: {error}"));
    app.lobby.studio = studio;
    if let Some(folder)=app.session_file.parent().and_then(Path::to_str){unsafe {lighting::ep_light_profile(c(folder).as_ptr())};}

    ensure!(
        unsafe {
            ep_init(
                c(assets.to_str().context("Invalid assets path.")?).as_ptr(),
                1100,
                760,
                0,
                i32::from(studio),
            )
        } != 0,
        "Could not create the native OpenGL window."
    );
    struct Window;
    impl Drop for Window {
        fn drop(&mut self) {
            diagnostics::shutdown_stage(diagnostics::NATIVE_SHUTDOWN);
            unsafe {
                ep_close();
            }
            diagnostics::shutdown_stage(diagnostics::CLOSE);
        }
    }
    let _window = Window;
    if args.iter().any(|arg|arg=="--lighting-test") {
        let run=option("--lighting-run=").map(|s|uuid::Uuid::parse_str(&s)).transpose()
            .context("Invalid lighting run identifier")?.unwrap_or_else(uuid::Uuid::new_v4);
        return lighting_check::run(&app,&assets,studio,run);
    }
    crate::diagnostics::label_capture_window(studio);
    #[cfg(windows)]
    let mut paired_capture = {
        if crate::diagnostics::capture_commit().is_some() {
            unsafe { paired::ep_pair_gl_init(); }
        }
        paired::Capture::new(args.iter().any(|a| a == "--capture-next-game"))
    };
    #[cfg(windows)]
    let paired_profile = app.session_file.parent().expect("profile has a directory").to_owned();
    if args.iter().any(|a| a == "--cursor-test") {
        for _ in 0..4 {
            unsafe {
                ep_begin(0x202732ff);
                ep_end();
            }
        }
        ensure!(
            unsafe { ep_cursor_test() } != 0,
            "Cursor visibility or release check failed."
        );
        return Ok(());
    }
    if let Some(id) = option("--offline=") {
        ensure!(
            id == "private-lab" || protocol::BUILT_INS.contains(&id.as_str()),
            "Unknown offline map."
        );
        let map = Arc::new(Map::read(&std::fs::read(
            assets.join("maps").join(format!("{id}.json")),
        )?)?);
        let game = GameSession::offline(map, "Offline physics test".into())?;
        app.scene = Some(Scene::load(&assets, &game.physics.map, app.api.clone())?);
        app.game = Some(game);
    }
    #[cfg(target_os = "windows")]
    if option("--offline=").is_none() && !crate::site::local_origin(&app.api.origin()) {
        unsafe extern "C" {
            fn ep_register_bundle();
        }
        unsafe {
            ep_register_bundle();
        }
    }
    let frame_limit = option("--frames=").map(|v| v.parse::<u64>()).transpose()?;
    let capture = option("--capture=");
    let mut lobby_capture_started: Option<Instant> = None;
    #[cfg(target_os = "windows")]
    let mut website =
        if !studio && option("--offline=").is_none() && !args.iter().any(|a| a == "--native-pages") {
            Some(crate::site::Site::new(
                app.session_file.parent().unwrap(),
                &app.api.origin(),
                app.api.cookie().as_deref().unwrap_or(""),
            )?)
        } else {
            None
        };
    #[cfg(not(target_os = "windows"))]
    let mut website: Option<crate::site::Site> = None;
    let mut frames = 0u64;
    let mut sent_progress = None;
    let mut clock = FrameClock::default();
    let mut website_logout: Option<u64> = None;
    let mut site_check = option("--site-check=")
        .map(|out| {
            site_check::Check::new(
                PathBuf::from(out),
                args.iter().any(|a| a == "--site-check-resume"),
                &app.api.origin(),
            )
        })
        .transpose()?;
    ensure!(
        site_check.is_none() || website.is_some(),
        "Website checks require the Windows page renderer."
    );
    // A queued press was aimed at the surface that had already been presented.
    // Do not deliver it to the lobby, editor, web page or menu that replaced it.
    let input_surface = |app: &App| (
        std::mem::discriminant(&app.lobby.page), app.auth_epoch, app.game.is_some(),
        app.editor.is_some(), app.menu, app.chat_open,
    );
    loop {
        let entering_surface = input_surface(&app);
        diagnostics::begin_frame();
        let mut frame = Frame::default();
        unsafe {
            ep_poll(&mut frame);
        }
        diagnostics::input(frame.keys != 0 || frame.pressed != 0 || frame.left != 0 || frame.right != 0 || frame.dx != 0. || frame.dy != 0. || frame.wheel != 0.);
        diagnostics::stage(diagnostics::MESSAGES);
        if frame.close != 0 {
            diagnostics::shutdown_stage(diagnostics::CLOSE);
            app.leave_studio();
            break;
        }
        ensure!(
            unsafe { ep_render_ready() } != 0,
            "The graphics context could not be restored. Restart EpikBlox and attach the diagnostics log."
        );
        let now = Instant::now();
        frame.dt = clock.step(frame.dt as f64) as f32;
        if app.replies(&assets) {
            #[cfg(windows)]
            if crate::diagnostics::capture_commit().is_some() && website.is_some() {
                unsafe extern "C" { fn ep_site_take_capture_next_join() -> i32; }
                if unsafe { ep_site_take_capture_next_join() } != 0 {
                    paired_capture.arm_relaunched_join();
                }
            }
        }
        app.poll_join_retry(now, &assets);
        if let Some(site) = website.as_mut() {
            if !app.busy {
                if let Some(id) = website_logout.take() {
                    site.reply(id, Ok(json!({"signedOut":true})));
                }
            }
            for mut event in site.tick() {
                if let Some(check) = &mut site_check {
                    if check.event(&event)? {
                        continue;
                    }
                }
                if event["kind"] != "request" {
                    continue;
                }
                let message = event["message"].take();
                if website_logout.is_some() {
                    site.reply(
                        message["id"].as_u64().unwrap_or(0),
                        Err("Sign out is finishing.".into()),
                    );
                    continue;
                }
                let cookie = Zeroizing::new(event["cookie"].as_str().unwrap_or("").to_owned());
                let result = app
                    .website_request(&message, &cookie, &assets)
                    .map_err(|e| e.to_string());
                if let Ok(value) = &result {
                    if let Some(path) = value["navigate"].as_str() {
                        site.execute(&format!(
                            "location.assign({})",
                            serde_json::to_string(path)?
                        ));
                    }
                }
                if message["action"]
                    .as_str()
                    .is_some_and(|a| a.starts_with("fullscreen"))
                {
                    if let Ok(value) = &result {
                        site.post(json!({"kind":"fullscreen","fullscreen":value["fullscreen"]}));
                    }
                }
                if let Err(error) = &result {
                    site.post(json!({"kind":"error","message":error}));
                }
                if message["action"] == "logout" && result.is_ok() {
                    website_logout = Some(message["id"].as_u64().unwrap_or(0));
                } else {
                    site.reply(message["id"].as_u64().unwrap_or(0), result);
                }
            }
            site.show(app.game.is_none() && !site.native_lobby);
            if app.join_progress != sent_progress {
                sent_progress = app.join_progress;
                if let Some(message) = sent_progress {
                    site.post(json!({"kind":"progress","message":message}));
                }
            }
            if !site.native_lobby && !app.error.is_empty() {
                site.post(json!({"kind":"error","message":app.error}));
                app.error.clear();
            }
        }
        let drawing_surface = input_surface(&app);
        if drawing_surface != entering_surface {
            unsafe { ep_input_edges_clear(); }
            frame.left = 0;
            frame.pressed = 0;
        }
        if frame.pressed & (1 << 6) != 0 {
            unsafe {
                ep_mouse_mode(0);
                ep_fullscreen();
            }
            app.notify("Press F11 to exit fullscreen");
            if let Some(site) = &website {
                site.post(json!({"kind":"fullscreen","fullscreen":unsafe{raylib_sys::IsWindowFullscreen()}}));
            }
        }
        if frame.pressed & (1 << 5) != 0 && app.game.is_some() {
            app.toggle_game_gui();
        }
        let scene = match &app.game {
            None => 0,
            Some(_) if app.editor.is_some() => 1,
            Some(game) if game.game.starts_with("preview:") => 2,
            Some(game) if game.offline => 4,
            Some(_) => 3,
        };
        diagnostics::scene(scene);
        diagnostics::stage(diagnostics::DRAW);
        // The embedded page pumps native events on this thread too.
        if website.is_some() {
            ensure!(
                unsafe { ep_render_ready() } != 0,
                "The graphics context could not be restored after updating the page. Attach the diagnostics log."
            );
        }
        unsafe {
            ep_begin(if app.game.is_some() {
                0x89b9dcff
            } else {
                if app.lobby.dark {
                    0x000000ff
                } else {
                    0xffffffff
                }
            });
        }
        if app.editor.is_some() && app.game.is_some(){
            app.edit_frame(&frame,now,&assets);
        } else if app.game.is_some() {
            app.playing(&frame, now, &assets);
            app.studio_test_bar(&frame,&assets);
        } else {
            unsafe {
                ep_audio_idle();
                ep_mouse_mode(0);
            }
            if let Some(site) = website.as_ref().filter(|s| !s.native_lobby) {
                app.lobby.tick(&app.user, false);
                site.panel(&frame);
            } else {
                app.lobby(&frame, &assets);
            }
        }
        if let Some(message) = app.join_progress.filter(|_| website.as_ref().is_none_or(|s| s.native_lobby) || app.game.is_some()) {
            text(20., frame.height as f32 - 70., 18., message, 0x0074bdff);
        }
        if app.toast_until.is_some_and(|t| now < t) {
            text(
                frame.width as f32 / 2. - 180.,
                frame.height as f32 - 140.,
                20.,
                &app.toast,
                0xffffffff,
            );
        }
        if input_surface(&app) != drawing_surface {
            unsafe { ep_input_edges_clear(); }
        }
        #[cfg(windows)]
        let captured = {
            crate::diagnostics::capture_commit().is_some() && paired_capture.present(
                &mut app, scene, frames + 1, &frame, ui::key_pressed(raylib_sys::KeyboardKey::KEY_F8 as i32), &paired_profile
            )
        };
        #[cfg(not(windows))]
        let captured = false;
        if !captured { unsafe { ep_end(); } }
        if app.capture_frames > 0 {
            app.capture_frames -= 1;
            if app.capture_frames == 0 {
                let parent=app.session_file.parent().context("Missing profile directory.")?;
                let dir=parent.join("Screenshots");
                if let Err(e)=std::fs::create_dir_all(&dir) {
                    app.notify(&format!("Could not save screenshot: {e}"));
                } else {
                    let path=dir.join(format!("EpikBlox-{}.png",uuid::Uuid::new_v4()));
                    unsafe { ep_capture(c(&path.to_string_lossy()).as_ptr()); }
                    if path.is_file() { app.notify("Saved to UserData/Profile/Screenshots"); }
                    else { app.notify("Could not save the screenshot."); }
                }
            }
        }
        frames += 1;
        if let (Some(check), Some(site)) = (&mut site_check, &website) {
            if check.tick(&mut app, site)? {
                break;
            }
        }
        if frame_limit.is_some_and(|n| frames >= n) {
            if let Some(path) = &capture {
                if let Some(site) = website.as_ref().filter(|s| !s.native_lobby && app.game.is_none()) {
                    if lobby_capture_started.is_none() {
                        site.capture(Path::new(path));
                        lobby_capture_started=Some(Instant::now());
                        continue;
                    }
                    if !std::fs::metadata(path).is_ok_and(|m|m.len()>1000) {
                        ensure!(lobby_capture_started.unwrap().elapsed().as_secs()<8, "Website lobby image was unavailable");
                        continue;
                    }
                } else {
                    unsafe { ep_capture(c(path).as_ptr()); }
                }
            }
            if let Some(path) = &capture {
                ensure!(
                    std::fs::metadata(path).is_ok_and(|m| m.len() > 1000),
                    "Screenshot could not be written."
                );
            }
            break;
        }
    }
    diagnostics::shutdown_stage(diagnostics::CLOSE);
    Ok(())
}
