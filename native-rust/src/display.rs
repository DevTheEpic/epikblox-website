use crate::{
    camera::Camera,
    clock::FrameClock,
    map::{Map, parse_color},
    protocol::{self, Launch, Player},
    rig::Rig,
    service::{Api, GameRequest, PreparedGame, prepare_game},
    session::GameSession,
};
use anyhow::{Context, Result, ensure};
use crossbeam_channel::{Receiver, Sender, unbounded};
use glam::{Mat4, Quat, Vec3};
use raylib_sys as _;
use reqwest::Method;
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
#[derive(Default)]
struct Frame {
    dt: f32,
    mx: f32,
    my: f32,
    dx: f32,
    dy: f32,
    wheel: f32,
    width: i32,
    height: i32,
    focused: i32,
    close: i32,
    keys: u32,
    pressed: u32,
    left: i32,
    right: i32,
}
unsafe extern "C" {
    fn ep_label(x: f32, y: f32, size: f32, width: f32, label: *const c_char, color: u32);
    fn ep_ui_theme(dark: i32);
    fn ep_link(id: i32, x: f32, y: f32, w: f32, h: f32, label: *const c_char) -> i32;
    fn ep_image(path: *const c_char, x: f32, y: f32, w: f32, h: f32, tint: u32);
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
    fn ep_fullscreen();
    fn ep_capture(path: *const c_char);
    fn ep_open(url: *const c_char);
    fn ep_secret_save(path: *const c_char, data: *const u8, size: i32) -> i32;
    fn ep_secret_load(path: *const c_char, data: *mut u8, capacity: i32) -> i32;
}
fn c(s: &str) -> CString {
    CString::new(s.replace('\0', "")).unwrap()
}
fn text(x: f32, y: f32, size: f32, s: &str, color: u32) {
    unsafe { ep_text(x, y, size, c(s).as_ptr(), color) }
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
fn open(path: &str) {
    unsafe { ep_open(c(&format!("{}{path}", protocol::SITE)).as_ptr()) }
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
struct Scene {
    avatar: Vec<(i32, u32)>,
    rig: Rig,
    terrain: Vec<(i32, u32)>,
    tools: BTreeMap<u32, i32>,
    grips: Value,
}
impl Scene {
    fn load(assets: &Path, map: &Map) -> Result<Self> {
        unsafe {
            ep_reset_scene();
        }
        let rig = Rig::load(&assets.join("avatar-rig.json"))?;
        let metadata: Value = serde_json::from_slice(&std::fs::read(assets.join("avatar.json"))?)?;
        let mut avatar = vec![];
        for item in metadata.as_array().context("Missing avatar meshes.")? {
            let file = item["file"].as_str().context("Missing avatar mesh.")?;
            let mesh = unsafe {
                ep_ept(c(assets.join(file).to_str().context("Invalid asset path.")?).as_ptr())
            };
            ensure!(mesh >= 0, "Could not load avatar mesh.");
            let rgba = item["color"].as_array().context("Invalid avatar color.")?;
            let mut color = 0u32;
            for value in rgba {
                color = (color << 8) | (value.as_f64().unwrap_or(1.).clamp(0., 1.) * 255.) as u32;
            }
            avatar.push((mesh, color));
        }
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
            avatar,
            rig,
            terrain,
            tools,
            grips,
        })
    }
    fn render(&mut self, game: &mut GameSession, camera: &Camera, now: Instant, dt: f32) {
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
        self.rig
            .retain(&players.iter().map(|p| p.id.clone()).collect::<Vec<_>>());
        let mut bodies = BTreeMap::<(i32, u32), Vec<Mat4>>::new();
        for player in players {
            if player.dead {
                continue;
            }
            let (bones, hand) = self.rig.advance(&player, dt);
            if !camera.first_person() || game.id.as_deref() != Some(&player.id) {
                for (i, (mesh, color)) in self.avatar.iter().enumerate() {
                    let color = body_color(&player, i, *color);
                    bodies.entry((*mesh, color)).or_default().push(bones[i]);
                }
            }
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
        for ((mesh, color), matrices) in bodies {
            draw(mesh, &matrices, color);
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
fn body_color(player: &Player, mesh: usize, default: u32) -> u32 {
    let names = [
        "head", "torso", "rightarm", "leftarm", "rightleg", "leftleg",
    ];
    let name = names.get(mesh).copied().unwrap_or("");
    player
        .colors
        .get(name)
        .map(|c| parse_color(c, 1.))
        .unwrap_or(default)
}
enum Reply {
    User(Result<Value, String>),
    Games(Result<Value, String>),
    Game(Result<PreparedGame, String>),
    SignedOut(Result<(), String>),
}
fn worker<T: Send + 'static>(
    tx: Sender<Reply>,
    f: impl FnOnce() -> Result<T> + Send + 'static,
    wrap: fn(Result<T, String>) -> Reply,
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
    username: String,
    password: String,
    factor: String,
    remember: bool,
    session_file: PathBuf,
    community: Vec<Value>,
    game: Option<GameSession>,
    scene: Option<Scene>,
    camera: Camera,
    menu: bool,
    chat_open: bool,
    chat: String,
    gui: bool,
    toast: String,
    toast_until: Option<Instant>,
    tx: Sender<Reply>,
    rx: Receiver<Reply>,
    pending: Option<GameRequest>,
    dark: bool,
    page: String,
    search: String,
    drawer: bool,
}
impl App {
    fn new(api: Api, launch: Option<Launch>) -> Result<Self> {
        let (tx, rx) = unbounded();
        let dir = std::env::var_os("LOCALAPPDATA")
            .map(PathBuf::from)
            .unwrap_or(std::env::current_dir()?)
            .join("EpikBloxClient/UserData");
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
            Some(Launch::Build { .. }) => None,
            None => None,
        };
        let mut app = Self {
            api,
            user: Value::Null,
            busy: true,
            error: String::new(),
            username: String::new(),
            password: String::new(),
            factor: String::new(),
            remember: n > 0,
            session_file,
            community: vec![],
            game: None,
            scene: None,
            camera: Camera::default(),
            menu: false,
            chat_open: false,
            chat: String::new(),
            gui: true,
            toast: String::new(),
            toast_until: None,
            tx,
            rx,
            pending,
            dark: false,
            page: "Games".into(),
            search: String::new(),
            drawer: false,
        };
        let api = app.api.clone();
        worker(
            app.tx.clone(),
            move || api.json(Method::GET, "/api/me", None),
            Reply::User,
        );
        if matches!(launch, Some(Launch::Build { .. })) {
            app.error =
                "Build opens in your browser while the native editor is being ported.".into();
            open("/build");
        }
        Ok(app)
    }
    fn join(&mut self, target: GameRequest, assets: &Path) {
        self.busy = true;
        self.error.clear();
        let api = self.api.clone();
        let assets = assets.to_owned();
        worker(
            self.tx.clone(),
            move || prepare_game(&api, target, &assets),
            Reply::Game,
        );
    }
    fn replies(&mut self, assets: &Path) {
        while let Ok(reply) = self.rx.try_recv() {
            self.busy = false;
            match reply {
                Reply::User(Ok(value)) => {
                    self.user = value;
                    if self.user["loggedIn"] == true {
                        self.password.clear();
                        self.factor.clear();
                        if self.remember {
                            if let Some(cookie) = self.api.cookie() {
                                unsafe {
                                    ep_secret_save(
                                        c(self.session_file.to_str().unwrap_or("")).as_ptr(),
                                        cookie.as_ptr(),
                                        cookie.len() as i32,
                                    );
                                }
                            }
                        }
                        let api = self.api.clone();
                        worker(
                            self.tx.clone(),
                            move || api.json(Method::GET, "/api/community-games", None),
                            Reply::Games,
                        );
                        if let Some(target) = self.pending.take() {
                            self.join(target, assets);
                        }
                    }
                }
                Reply::Games(Ok(value)) => {
                    self.community = value["games"].as_array().cloned().unwrap_or_default();
                }
                Reply::Game(Ok(prepared)) => {
                    match GameSession::new(prepared).and_then(|session| {
                        Scene::load(assets, &session.physics.map).map(|scene| (session, scene))
                    }) {
                        Ok((game, scene)) => {
                            self.game = Some(game);
                            self.scene = Some(scene);
                            self.camera = Camera::default();
                            self.menu = false;
                            self.chat_open = false;
                            self.gui = true;
                        }
                        Err(e) => self.error = e.to_string(),
                    }
                }
                Reply::SignedOut(Ok(())) => {
                    self.user = Value::Null;
                    self.game = None;
                    self.scene = None;
                    let _ = std::fs::remove_file(&self.session_file);
                }
                Reply::User(Err(e))
                | Reply::Games(Err(e))
                | Reply::Game(Err(e))
                | Reply::SignedOut(Err(e)) => self.error = e,
            }
        }
    }
    fn notify(&mut self, message: &str) {
        self.toast = message.into();
        self.toast_until = Some(Instant::now() + std::time::Duration::from_secs(4));
    }
    fn lobby(&mut self, f: &Frame, assets: &Path) {
        let w = f.width as f32;
        let h = f.height as f32;
        let fg = if self.dark { 0xf5f5f5ff } else { 0x111111ff };
        let muted = if self.dark { 0xb0b0b0ff } else { 0x606060ff };
        let line = if self.dark { 0x3b3b3bff } else { 0xd3d3d3ff };
        unsafe {
            ep_ui_theme(self.dark as i32);
        }
        rect(0., 55., w, 1., line);
        let link = |id, x, y, width, height, label: &str| unsafe {
            ep_link(id, x, y, width, height, c(label).as_ptr()) != 0
        };
        if link(500, 12., 10., 34., 36., "") {
            self.drawer = !self.drawer;
        }
        for y in [21., 27., 33.] {
            rect(18., y, 18., 2., fg);
        }
        unsafe {
            ep_image(
                c(assets.join("logo.png").to_str().unwrap_or("")).as_ptr(),
                58.,
                13.,
                118.,
                30.,
                fg,
            );
        }
        for (i, name) in ["Games", "Catalog", "Bobux"].iter().enumerate() {
            if link(501 + i as i32, 188. + i as f32 * 84., 0., 84., 55., name) {
                if *name == "Games" {
                    self.page = (*name).into();
                } else {
                    open(if *name == "Catalog" {
                        "/catalog"
                    } else {
                        "/bobux"
                    });
                }
            }
        }
        field(
            510,
            452.,
            14.,
            (w - 740.).max(80.),
            28.,
            &mut self.search,
            false,
        );
        if link(
            511,
            w - 268.,
            0.,
            160.,
            55.,
            self.user["username"].as_str().unwrap_or("Log in"),
        ) {
            if self.user["loggedIn"] == true {
                open("/account");
            }
        }
        if link(
            512,
            w - 100.,
            8.,
            88.,
            38.,
            if self.dark { "Light" } else { "Dark" },
        ) {
            self.dark = !self.dark;
        }
        let x = ((w - 1000.) / 2.).max(32.);
        let width = (w - 64.).min(1000.);
        if self.user["loggedIn"] != true {
            text(x, 110., 32., "Log in to EpikBlox", fg);
            let form_x = x + 100.;
            let y = 206.;
            text(form_x, y, 20., "Character name or Email", fg);
            field(
                1,
                form_x + 220.,
                y - 8.,
                300.,
                40.,
                &mut self.username,
                false,
            );
            text(form_x, y + 64., 20., "Password", fg);
            field(
                2,
                form_x + 220.,
                y + 56.,
                300.,
                40.,
                &mut self.password,
                true,
            );
            text(form_x, y + 128., 19., "Authenticator or recovery code", fg);
            field(
                3,
                form_x + 220.,
                y + 120.,
                300.,
                40.,
                &mut self.factor,
                false,
            );
            if link(
                4,
                form_x + 220.,
                y + 172.,
                180.,
                30.,
                if self.remember {
                    "Remember me: on"
                } else {
                    "Remember me: off"
                },
            ) {
                self.remember = !self.remember;
            }
            if button(5, form_x + 220., y + 220., 300., 40., "Log In", !self.busy)
                && !self.username.is_empty()
                && !self.password.is_empty()
            {
                self.busy = true;
                self.error.clear();
                let api = self.api.clone();
                let username = self.username.clone();
                let password = Zeroizing::new(std::mem::take(&mut self.password));
                let factor = self.factor.clone();
                worker(
                    self.tx.clone(),
                    move || api.login(&username, &password, &factor),
                    Reply::User,
                );
            }
            if link(
                6,
                form_x + 220.,
                y + 274.,
                300.,
                30.,
                "Forgot password? / Sign Up",
            ) {
                open("/signup");
            }
        } else {
            text(x, 96., 32., &self.page, fg);
            let catalog: Value = std::fs::read(assets.join("games.json"))
                .ok()
                .and_then(|b| serde_json::from_slice(&b).ok())
                .unwrap_or(Value::Null);
            let cols = ((width + 16.) / 200.).floor().max(1.) as usize;
            let card_width = (width - (cols - 1) as f32 * 16.) / cols as f32;
            let mut target = None;
            let matching: Vec<_> = protocol::BUILT_INS
                .iter()
                .filter(|id| {
                    catalog[**id]["name"]
                        .as_str()
                        .unwrap_or(id)
                        .to_lowercase()
                        .contains(&self.search.to_lowercase())
                })
                .collect();
            for (i, id) in matching.iter().enumerate() {
                let cx = x + (i % cols) as f32 * (card_width + 16.);
                let cy = 158. + (i / cols) as f32 * 246.;
                if cy + 220. > h - 60. {
                    continue;
                }
                rect(cx, cy, card_width, 220., line);
                rect(
                    cx + 1.,
                    cy + 1.,
                    card_width - 2.,
                    218.,
                    if self.dark { 0x101010ff } else { 0xffffffff },
                );
                unsafe {
                    ep_image(
                        c(assets
                            .join("places")
                            .join(format!("{id}.png"))
                            .to_str()
                            .unwrap_or(""))
                        .as_ptr(),
                        cx + 1.,
                        cy + 1.,
                        card_width - 2.,
                        116.,
                        0xffffffff,
                    );
                }
                unsafe {
                    ep_label(
                        cx + 10.,
                        cy + 126.,
                        17.,
                        card_width - 20.,
                        c(catalog[**id]["name"].as_str().unwrap_or(id)).as_ptr(),
                        fg,
                    );
                }
                if button(
                    20 + i as i32,
                    cx + 10.,
                    cy + 176.,
                    card_width - 20.,
                    30.,
                    "Play",
                    !self.busy,
                ) {
                    target = Some(GameRequest {
                        game: (**id).to_owned(),
                        server: None,
                    });
                }
            }
            if let Some(target) = target {
                self.join(target, assets);
            }
        }
        if self.drawer {
            rect(
                0.,
                56.,
                190.,
                h - 56.,
                if self.dark { 0x101010ff } else { 0xffffffff },
            );
            rect(189., 56., 1., h - 56., line);
            for (i, (name, path)) in [
                ("Home", "/home"),
                ("Profile", "/account"),
                ("Settings", "/account"),
                ("Avatar", "/character"),
                ("Friends", "/friends"),
                ("BrickNews", "/BrickNews"),
            ]
            .iter()
            .enumerate()
            {
                if link(550 + i as i32, 12., 78. + i as f32 * 44., 165., 40., name) {
                    open(path);
                    self.drawer = false;
                }
            }
            if self.user["loggedIn"] == true && link(560, 12., h - 65., 165., 40., "Log out") {
                self.busy = true;
                self.drawer = false;
                let api = self.api.clone();
                worker(self.tx.clone(), move || api.logout(), Reply::SignedOut);
            }
        }
        if self.busy {
            text(x, h - 62., 18., "Connecting…", muted);
        }
        if !self.error.is_empty() {
            text(x, h - 38., 18., &self.error, 0xc4281cff);
        }
    }
    fn playing(&mut self, f: &Frame, now: Instant) {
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
            unsafe {
                ep_focus(200);
            }
        }
        if f.pressed & (1 << 7) != 0 && !self.chat_open && !self.menu {
            self.camera.shift_lock = !self.camera.shift_lock;
        }
        let blocked = self.menu || self.chat_open || f.focused == 0;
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
        if !blocked {
            self.camera.zoom(f.wheel);
        }
        let game = self.game.as_mut().unwrap();
        game.poll(now);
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
        }
        unsafe {
            ep_world_end();
        }
        if !blocked {
            for (i, slot) in game.tools.clone().iter().take(10).enumerate() {
                if f.pressed & (1 << (10 + i)) != 0 {
                    let slot = if game.equipped() == *slot { 0 } else { *slot };
                    if let Err(e) = game.equip(slot) {
                        self.error = e.to_string();
                    }
                }
            }
            if f.left != 0 {
                let aim = self.camera.aim(f.mx, f.my, w, h, mode != 0);
                let op = if game.equipped() == 12 { "cola" } else { "use" };
                if let Err(e)=game.action(json!({"type":"tool","op":op,"aim":aim.to_array(),"rayOrigin":self.camera.position.to_array()})){self.error=e.to_string();}
            }
        }
        if self.gui {
            rect(0., 0., w, 48., 0x19212cdd);
            text(20., 13., 21., &game.name, 0xffffffff);
            if button(250, w - 118., 8., 100., 32., "Menu", true) {
                self.menu = true;
                unsafe {
                    ep_mouse_mode(0);
                }
            }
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
                .unwrap_or(0.);
            rect(w - 242., h - 44., 220., 16., 0x30353cff);
            rect(
                w - 242.,
                h - 44.,
                220. * health.clamp(0., 1.),
                16.,
                0x47b36cff,
            );
            let count = game.tools.len().min(10);
            for (i, slot) in game.tools.clone().iter().take(count).enumerate() {
                let x = (w - count as f32 * 70.) / 2. + i as f32 * 70.;
                if button(
                    300 + i as i32,
                    x,
                    h - 78.,
                    64.,
                    56.,
                    &format!("{}\n{}", if i == 9 { 0 } else { i + 1 }, tool_name(*slot)),
                    game.connected(),
                ) {
                    let slot = if game.equipped() == *slot { 0 } else { *slot };
                    if let Err(e) = game.equip(slot) {
                        self.error = e.to_string();
                    }
                }
            }
            rect(12., 62., 390., 164., 0x18212c99);
            for (i, line) in game
                .chat
                .iter()
                .rev()
                .take(6)
                .collect::<Vec<_>>()
                .into_iter()
                .rev()
                .enumerate()
            {
                text(
                    22.,
                    72. + i as f32 * 23.,
                    17.,
                    &format!("{}: {}", line.name, line.text),
                    0xffffffff,
                );
            }
            if self.chat_open {
                field(200, 12., 234., 390., 38., &mut self.chat, false);
                if f.pressed & (1 << 2) != 0 && !self.chat.is_empty() {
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
                text(22., 234., 16., "Press / to chat", 0xd2dbe8ff);
            }
            if !game.hint.is_empty() {
                text(420., 64., 20., &game.hint, 0xffffffff);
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
                text(20., h - 108., 18., &self.error, 0xffbabaff);
            }
        }
        if self.menu {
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
                self.game = None;
                self.scene = None;
                self.menu = false;
                unsafe {
                    ep_mouse_mode(0);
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
    let mut app = App::new(api, launch)?;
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
        app.scene = Some(Scene::load(&assets, &game.physics.map)?);
        app.game = Some(game);
    }
    let frame_limit = option("--frames=").map(|v| v.parse::<u64>()).transpose()?;
    let capture = option("--capture=");
    let mut frames = 0u64;
    let mut clock = FrameClock::default();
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
        if frame.pressed & (1 << 6) != 0 {
            unsafe {
                ep_mouse_mode(0);
                ep_fullscreen();
            }
            app.notify("Press F11 to exit fullscreen");
        }
        if frame.pressed & (1 << 5) != 0 && app.game.is_some() {
            app.gui = !app.gui;
            app.notify(if app.gui {
                "GUI visible"
            } else {
                "Press F10 to regain GUI"
            });
        }
        unsafe {
            ep_begin(if app.game.is_some() {
                0x89b9dcff
            } else {
                if app.dark { 0x000000ff } else { 0xffffffff }
            });
        }
        if app.game.is_some() {
            app.playing(&frame, now);
        } else {
            unsafe {
                ep_mouse_mode(0);
            }
            app.lobby(&frame, &assets);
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
