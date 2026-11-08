use crate::editor::Editor;
mod site_check;
use crate::lobby::{Command, Lobby};
use crate::ui::{self, Frame};
use crate::{
    appearance::Appearances,
    avatar::Avatars,
    camera::Camera,
    clock::FrameClock,
    map::{Map, parse_color},
    protocol::{self, Launch},
    service::{Api, GameRequest, PreparedGame, prepare_game},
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
unsafe extern "C" {
    fn ep_init(assets: *const c_char, width: i32, height: i32, hidden: i32) -> i32;
    fn ep_close();
    fn ep_poll(f: *mut Frame);
    fn ep_mouse_mode(mode: i32);
    fn ep_cursor_test() -> i32;
    #[cfg(target_os = "windows")]
    fn ep_cursor_test_window() -> i32;
    fn ep_style(style: i32);
    fn ep_sky(eye: *const f32, target: *const f32, night: i32);
    fn ep_begin(color: u32);
    fn ep_end();
    fn ep_world(eye: *const f32, target: *const f32);
    fn ep_world_end();
    fn ep_mesh(vertices: *const f32, count: i32) -> i32;
    fn ep_ept(path: *const c_char) -> i32;
    fn ep_reset_scene();
    fn ep_instances(mesh: i32, matrices: *const f32, count: i32, color: u32);
    fn ep_sphere(position: *const f32, radius: f32, color: u32);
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
    fn ep_secret_save(path: *const c_char, data: *const u8, size: i32) -> i32;
    fn ep_secret_load(path: *const c_char, data: *mut u8, capacity: i32) -> i32;
    fn ep_audio_play(name: *const c_char, volume: f32, pan: f32, pitch: f32);
    fn ep_audio_walk(speed: f32, grounded: i32);
    fn ep_audio_stop();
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
pub struct Scene {
    avatars: Avatars,
    appearances: Appearances,
    terrain: Vec<(i32, u32)>,
    tools: BTreeMap<u32, i32>,
    grips: Value,
    terrain_spec: Value,
}
impl Scene {
    pub fn load(assets: &Path, map: &Map, api: Api) -> Result<Self> {
        unsafe {
            ep_reset_scene();
        }
        let avatars = Avatars::load(assets)?;
        let dir = std::env::var_os("LOCALAPPDATA")
            .map(PathBuf::from)
            .unwrap_or(std::env::current_dir()?)
            .join("EpikBloxClient/UserData/NativeAppearance");
        let appearances = Appearances::new(api, assets.into(), dir);
        let mut terrain = vec![];
        if let Some(t) = &map.terrain {
            let triangles = t.triangles();
            for chunk in triangles.chunks(19000) {
                let mut vertices = Vec::with_capacity(chunk.len() * 63);
                for triangle in chunk {
                    let [a, b, c] = *triangle;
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
        let mut tools = BTreeMap::new();
        let metadata: Value = serde_json::from_slice(&std::fs::read(assets.join("tools.json"))?)?;
        if let Some(items) = metadata.as_array() {
            for tool in items {
                if let (Some(slot), Some(file)) = (tool["slot"].as_u64(), tool["mesh"].as_str()) {
                    let mesh =
                        unsafe { ep_ept(c(assets.join(file).to_str().unwrap_or("")).as_ptr()) };
                    if mesh >= 0 {
                        tools.insert(slot as u32, mesh);
                    }
                }
            }
        }
        let grips = serde_json::from_slice(&std::fs::read(assets.join("grips.json"))?)?;
        Ok(Self {
            avatars,
            appearances,
            terrain,
            tools,
            grips,
            terrain_spec: map.extra.get("terrainSpec").cloned().unwrap_or(Value::Null),
        })
    }
    pub fn render(&mut self, game: &mut GameSession, camera: &Camera, now: Instant, dt: f32) {
        let changes = &game.part_updates;
        let mut batches = BTreeMap::<(i32, u32), Vec<Mat4>>::new();
        for (i, part) in game.physics.map.parts.iter().enumerate() {
            let update = changes.get(&i);
            if update.is_some_and(|u| u.gone) || part.alpha <= 0. {
                continue;
            }
            let base = Vec3::from(update.and_then(|u| u.p).unwrap_or(part.p));
            let offset = Vec3::from(part.visual_position.unwrap_or(part.p)) - Vec3::from(part.p);
            let p = (base + offset).to_array();
            let size = part.visual_size.unwrap_or(part.s);
            let q = update.and_then(|u| u.q).unwrap_or(part.q);
            if Vec3::from(p).distance_squared(camera.position) > 1800. * 1800. {
                continue;
            }
            let matrix = Mat4::from_scale_rotation_translation(
                size.into(),
                Quat::from_array(q).normalize(),
                p.into(),
            );
            batches
                .entry((
                    part.visual_shape.unwrap_or(part.shape) as i32,
                    update
                        .and_then(|u| u.extra.get("color"))
                        .and_then(Value::as_str)
                        .map(|c| parse_color(c, part.alpha))
                        .unwrap_or_else(|| part.rgba()),
                ))
                .or_default()
                .push(matrix);
        }
        for ((mesh, color), matrices) in batches {
            draw(mesh, &matrices, color);
        }
        for (mesh, color) in &self.terrain {
            draw_style(*mesh, &[Mat4::IDENTITY], *color, 2);
        }
        if let Some(t) = &game.physics.map.terrain {
            if let Some(y) = t.water_level {
                let size = Vec3::new(t.columns as f32 * t.cell, 0.06, t.rows as f32 * t.cell);
                let p = Vec3::new(t.origin[0] + size.x / 2., y, t.origin[1] + size.z / 2.);
                draw(
                    1,
                    &[Mat4::from_scale_rotation_translation(
                        size,
                        Quat::IDENTITY,
                        p,
                    )],
                    0x4e98c585,
                );
            }
        }
        let players = game.render_players(now);
        self.avatars
            .retain(&players.iter().map(|p| p.id.clone()).collect::<Vec<_>>());
        for player in players {
            if player.dead {
                continue;
            }
            let appearance = self.appearances.get(
                &player.name,
                &format!(
                    "{}:{}",
                    player.extra.get("equippedItems").unwrap_or(&Value::Null),
                    player.extra.get("face").unwrap_or(&Value::Null)
                ),
            );
            let hand = self
                .avatars
                .draw(
                    &player,
                    &appearance,
                    dt,
                    !camera.first_person() || game.id.as_deref() != Some(&player.id),
                )
                .unwrap_or(Mat4::IDENTITY);
            if let Some(mesh) = self.tools.get(&player.equipped) {
                let grip = &self.grips[player.equipped.saturating_sub(1) as usize];
                let position = grip
                    .get("position")
                    .and_then(|v| serde_json::from_value::<[f32; 3]>(v.clone()).ok())
                    .unwrap_or([0.; 3]);
                let q = grip
                    .get("rotation")
                    .and_then(|v| serde_json::from_value::<[f32; 4]>(v.clone()).ok())
                    .unwrap_or([0., 0., 0., 1.]);
                let scale = grip["scale"].as_f64().unwrap_or(1.) as f32;
                let m = hand
                    * Mat4::from_scale_rotation_translation(
                        Vec3::splat(scale),
                        Quat::from_array(q).normalize(),
                        position.into(),
                    );
                draw(*mesh, &[m], 0xb2b9c7ff);
            }
        }
        for projectile in &game.projectiles {
            if let Some(p) = projectile
                .get("p")
                .and_then(|v| serde_json::from_value::<[f32; 3]>(v.clone()).ok())
            {
                if p.into_iter().all(f32::is_finite) {
                    unsafe {
                        ep_sphere(p.as_ptr(), 0.35, 0xf4ba42ff);
                    }
                }
            }
        }
    }
}
enum Reply {
    User(u64, Result<Value, String>),
    Game(u64, Result<PreparedGame, String>),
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
    pending_build: bool,
    auth_epoch: u64,
    last_game: Option<GameRequest>,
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
            pending_build: matches!(launch, Some(Launch::Build { game: None })),
            auth_epoch: 0,
            last_game: None,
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
    fn join(&mut self, target: GameRequest, assets: &Path) {
        self.last_game = Some(target.clone());
        self.busy = true;
        self.error.clear();
        let api = self.api.clone();
        let assets = assets.to_owned();
        let epoch = self.auth_epoch;
        worker(
            self.tx.clone(),
            move || prepare_game(&api, target, &assets),
            move |result| Reply::Game(epoch, result),
        );
    }
    fn replies(&mut self, assets: &Path) {
        while let Ok(reply) = self.rx.try_recv() {
            match &reply {
                Reply::User(epoch, _) | Reply::SignedOut(epoch, _) | Reply::Game(epoch, _)
                    if *epoch != self.auth_epoch =>
                {
                    continue;
                }
                _ => {}
            }
            self.busy = false;
            match reply {
                Reply::User(_, Ok(value)) => {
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
                Reply::Game(_, Ok(prepared)) => {
                    self.editor = prepared
                        .build
                        .clone()
                        .and_then(|v| Editor::new(self.api.clone(), v).ok());
                    match GameSession::new(prepared).and_then(|session| {
                        Scene::load(assets, &session.physics.map, self.api.clone())
                            .map(|scene| (session, scene))
                    }) {
                        Ok((game, scene)) => {
                            self.game = Some(game);
                            self.scene = Some(scene);
                            self.camera = Camera::default();
                            self.menu = false;
                            self.chat_open = false;
                            self.chat_visible = true;
                            self.players_visible = true;
                            self.backpack_open = false;
                            self.backpack_row = 0;
                            self.gui = true;
                        }
                        Err(e) => self.error = e.to_string(),
                    }
                }
                Reply::SignedOut(_, result) => {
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
                Reply::User(_, Err(e)) | Reply::Game(_, Err(e)) => self.error = e,
            }
        }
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
                    self.editor = None;
                    self.game = None;
                    self.scene = None;
                    self.pending = None;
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
                    self.auth_epoch += 1;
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
                self.game = None;
                self.scene = None;
                self.editor = None;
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
    fn playing(&mut self, f: &Frame, now: Instant, assets: &Path) {
        let _ = self.lobby.draw(f, &self.user, self.busy, "", true);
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
            }
        }
        if f.pressed & (1 << 4) != 0 && !self.menu && !self.chat_open {
            self.chat_open = true;
            self.chat_visible = true;
            unsafe {
                ep_focus(200);
            }
        }
        if f.pressed & (1 << 7) != 0 && !self.chat_open && !self.menu {
            self.camera.shift_lock = !self.camera.shift_lock;
        }
        if !self.chat_open && !self.menu && unsafe { raylib_sys::IsKeyPressed(258) } {
            self.players_visible = !self.players_visible;
        }
        let editor_typing = self.editor.as_ref().is_some_and(|e| e.typing);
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
            self.camera.turn(f.dx, f.dy, 1.);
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
        game.advance(dt, self.camera.yaw, mode != 0, now);
        let (head, wanted) = self.camera.desired(game.physics.position());
        let safe = if self.camera.first_person() {
            head + self.camera.forward() * 0.05
        } else {
            game.physics.camera(head, wanted)
        };
        self.camera.place(game.physics.position(), safe);
        unsafe {
            ep_audio_walk(
                game.physics.actor.speed,
                (game.physics.actor.grounded && !game.physics.actor.dead && !blocked) as i32,
            );
        }
        for effect in std::mem::take(&mut game.effects) {
            let mut name = effect["name"].as_str().unwrap_or("");
            if effect["type"] == "combat" {
                name = match effect["op"].as_str().unwrap_or("") {
                    "equip" => "equip",
                    "sword" => {
                        if effect["lunge"] == true {
                            "lunge"
                        } else {
                            "sword"
                        }
                    }
                    "death" => "death",
                    "explosion" => "explosion",
                    "bomb-tick" => "tick",
                    "paint-splat" => "paint",
                    "bounce" => {
                        if effect["sound"] == "boing" {
                            "boing"
                        } else {
                            "collide"
                        }
                    }
                    "projectile" => match effect["projectile"]["kind"].as_str().unwrap_or("") {
                        "rocket" => "rocket",
                        "slingshot" => "sling",
                        _ => "",
                    },
                    _ => "",
                };
            }
            if name.is_empty() {
                continue;
            }
            let position = effect["p"]
                .as_array()
                .and_then(|_| serde_json::from_value::<[f32; 3]>(effect["p"].clone()).ok())
                .map(Vec3::from)
                .or_else(|| {
                    effect["id"]
                        .as_str()
                        .and_then(|id| game.player_position(id))
                })
                .unwrap_or(game.physics.position());
            let offset = position - self.camera.position;
            let distance = offset.length();
            let volume = (1. - distance / 110.).clamp(0., 1.);
            let pan = 0.5 + offset.normalize_or_zero().dot(self.camera.right()) * 0.45;
            unsafe {
                ep_audio_play(c(name).as_ptr(), volume, pan, 1.);
            }
        }
        unsafe {
            ep_sky(
                self.camera.position.to_array().as_ptr(),
                self.camera.target.to_array().as_ptr(),
                (game.clock_hour < 6. || game.clock_hour > 19.) as i32,
            );
            ep_world(
                self.camera.position.to_array().as_ptr(),
                self.camera.target.to_array().as_ptr(),
            );
        }
        if let Some(scene) = &mut self.scene {
            scene.render(game, &self.camera, now, dt);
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
        let mut hud_players = if self.gui {
            game.render_players(now)
        } else {
            vec![]
        };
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
                let aim = self.camera.aim(f.mx, f.my, w, h, mode != 0);
                let op = if game.equipped() == 12 { "cola" } else { "use" };
                if let Err(e)=game.action(json!({"type":"tool","op":op,"aim":aim.to_array(),"rayOrigin":self.camera.position.to_array()})){self.error=e.to_string();}
            }
        }
        if self.gui {
            let logical = ui::begin(f);
            let w = logical.width as f32;
            let h = logical.height as f32;
            // Native game controls use their own translucent HUD, rather than
            // inheriting the website's blue navigation buttons.
            rect(0., 0., w, 36., 0x242424e8);
            for (index, icon, label) in [(0, 0, "Menu"), (1, 7, "Chat"), (2, 5, "Backpack")] {
                let r = ui::Rect::new(6. + index as f32 * 42., 2., 38., 32.);
                let active = match index {
                    0 => self.menu,
                    1 => self.chat_visible,
                    _ => self.backpack_open,
                };
                if r.contains(logical.mx, logical.my) || active {
                    ui::fill(r, 0x66666699);
                }
                ui::icon(
                    icon,
                    ui::Rect::new(r.x + 8., r.y + 5., 22., 22.),
                    0xffffffff,
                );
                if ui::hit(r) {
                    match index {
                        0 => self.menu = true,
                        1 => {
                            self.chat_visible = !self.chat_visible;
                            if !self.chat_visible {
                                self.chat_open = false;
                                unsafe {
                                    ep_focus(0);
                                }
                            }
                        }
                        _ => self.backpack_open = !self.backpack_open,
                    }
                }
                if r.contains(logical.mx, logical.my) {
                    rect(r.x, 39., 82., 25., 0x242424ee);
                    text(r.x + 5., 42., 16., label, 0xffffffff);
                }
            }
            hud_label(144., 8., 19., (w - 450.).max(20.), &game.name, 0xffffffff);
            let health = game
                .my_player
                .as_ref()
                .map(|p| {
                    if p.max_health > 0. {
                        p.health / p.max_health
                    } else {
                        0.
                    }
                })
                .unwrap_or(0.)
                .clamp(0., 1.);
            let health_x = (w - 220.).max(164.);
            text(health_x, 9., 15., "Health", 0xffffffff);
            rect(health_x + 53., 11., 128., 13., 0x111111ff);
            let health_color = if health < 0.25 {
                0xe74c3cff
            } else if health < 0.5 {
                0xefb948ff
            } else {
                0x53c67aff
            };
            rect(health_x + 55., 13., 124. * health, 9., health_color);
            let players_button = ui::Rect::new(w - 34., 3., 30., 29.);
            ui::icon(
                6,
                ui::Rect::new(players_button.x + 4., 6., 23., 23.),
                0xffffffff,
            );
            if ui::hit(players_button) {
                self.players_visible = !self.players_visible;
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
                ui::fill(r, if selected { 0x2899dbe8 } else { 0x242424bd });
                if selected {
                    rect(r.x, r.y, r.w, 2., 0xffffffff);
                    rect(r.x, r.y + r.h - 2., r.w, 2., 0xffffffff);
                }
                text(
                    r.x + 5.,
                    r.y + 3.,
                    15.,
                    &if i == 9 {
                        "0".into()
                    } else {
                        (i + 1).to_string()
                    },
                    0xffffffff,
                );
                let name = tool_name(*slot);
                let size = if name.len() > 6 { 12 } else { 15 };
                ui::label(r.x + 4., r.y + 27., size, r.w - 8., name, 0xffffffff);
                if game.connected() && ui::hit(r) {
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
                        ui::fill(r, if selected { 0x2899dbe8 } else { 0x555555cc });
                        if index < 10 {
                            text(
                                r.x + 4.,
                                r.y + 3.,
                                14.,
                                &if index == 9 {
                                    "0".into()
                                } else {
                                    (index + 1).to_string()
                                },
                                0xffffffff,
                            );
                        }
                        hud_label(
                            r.x + 4.,
                            r.y + 27.,
                            14.,
                            r.w - 8.,
                            tool_name(*slot),
                            0xffffffff,
                        );
                        if game.connected() && ui::hit(r) {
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
                    rect(10., chat_y, chat_width, chat_height, 0x24242499);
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
                        ui::label(20., y, 17, chat_width - 22., line, 0xffffffff);
                        y += height;
                    }
                    ui::unclip();
                }
                let input_y = chat_y + chat_height + 4.;
                if self.chat_open {
                    field(200, 10., input_y, chat_width, 34., &mut self.chat, false);
                    if f.pressed & (1 << 2) != 0 && !self.chat.trim().is_empty() {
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
            ui::end();
        }
        if !self.menu && self.gui {
            if let Some(editor) = self.editor.as_mut() {
                editor.world_click(f, &self.camera, &game.physics.map);
                editor.draw(f, self.lobby.dark);
            }
        }
        if self.menu {
            let logical = ui::begin(f);
            let w = logical.width as f32;
            let h = logical.height as f32;
            rect(0., 0., w, h, 0x00000099);
            let x = (w - 340.) / 2.;
            let y = (h - 300.) / 2.;
            rect(x - 25., y - 24., 390., 310., 0x202935ff);
            text(x, y, 28., "Game menu", 0xffffffff);
            if button(400, x, y + 58., 340., 42., "Resume", true) {
                self.menu = false;
            }
            if button(
                401,
                x,
                y + 116.,
                340.,
                42.,
                "Reset character",
                game.connected(),
            ) {
                let _ = game.action(json!({"type":"tool","op":"reset"}));
                self.menu = false;
            }
            if button(402, x, y + 174., 340., 42., "Leave game", true) {
                unsafe {
                    ep_audio_stop();
                }
                self.game = None;
                self.scene = None;
                self.editor = None;
                self.menu = false;
                unsafe {
                    ep_mouse_mode(0);
                }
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
                &if failed {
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
            if leave || retry {
                self.game = None;
                self.scene = None;
                self.editor = None;
                self.error.clear();
                if retry {
                    if let Some(target) = self.last_game.clone() {
                        self.join(target, assets);
                    }
                }
            }
        }
    }
}
fn tool_name(slot: u32) -> &'static str {
    match slot {
        1 => "Rocket",
        2 => "Sword",
        3 => "Sling",
        4 => "Ball",
        5 => "Bomb",
        6 => "Paint",
        7 => "Build",
        8 => "Spring",
        9 => "Speed",
        10 => "Gravity",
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
    let launch = args
        .iter()
        .find(|a| a.starts_with("epikblox:") || a.starts_with(protocol::SITE))
        .map(|s| protocol::parse_launch(s))
        .transpose()?;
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
    let mut app = App::new(api, launch, &assets, data_dir)?;
    ensure!(
        unsafe {
            ep_init(
                c(assets.to_str().context("Invalid assets path.")?).as_ptr(),
                1100,
                760,
                0,
            )
        } != 0,
        "Could not create the native OpenGL window."
    );
    struct Window;
    impl Drop for Window {
        fn drop(&mut self) {
            unsafe {
                ep_close();
            }
        }
    }
    let _window = Window;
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
    #[cfg(target_os = "windows")]
    let mut website =
        if option("--offline=").is_none() && !args.iter().any(|a| a == "--native-pages") {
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
    loop {
        let mut frame = Frame::default();
        unsafe {
            ep_poll(&mut frame);
        }
        if frame.close != 0 {
            break;
        }
        let now = Instant::now();
        frame.dt = clock.step(frame.dt as f64) as f32;
        app.replies(&assets);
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
            site.show(app.game.is_none());
            if !app.error.is_empty() {
                site.post(json!({"kind":"error","message":app.error}));
                app.error.clear();
            }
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
        if app.game.is_some() {
            app.playing(&frame, now, &assets);
        } else {
            unsafe {
                ep_mouse_mode(0);
            }
            if let Some(site) = &website {
                app.lobby.tick(&app.user, false);
                site.panel(&frame);
            } else {
                app.lobby(&frame, &assets);
            }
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
        unsafe {
            ep_end();
        }
        frames += 1;
        if let (Some(check), Some(site)) = (&mut site_check, &website) {
            if check.tick(&mut app, site)? {
                break;
            }
        }
        if frame_limit.is_some_and(|n| frames >= n) {
            if let Some(path) = &capture {
                unsafe {
                    ep_capture(c(path).as_ptr());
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
    Ok(())
}
