use crate::{
    appearance::Appearances,
    avatar::Preview,
    images::Images,
    protocol,
    service::{Api, GameRequest},
    ui::{self, Frame, Rect, Theme},
};
use crossbeam_channel::{Receiver, Sender, unbounded};
use reqwest::Method;
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    path::{Path, PathBuf},
    time::{Duration, Instant},
};
use zeroize::{Zeroize, Zeroizing};
mod extras;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Page {
    Home,
    Games,
    Game(String),
    Friends,
    Profile(u64),
    Catalog,
    Inventory(u64),
    Avatar,
    Settings,
    Chat(u64),
    Signup,
    Forgot,
    Bobux,
    Build,
    Legal(bool),
    Info(String),
    Search,
    Create,
    Admin,
}

pub enum Command {
    Login {
        identifier: String,
        password: Zeroizing<String>,
        factor: String,
    },
    Signup {
        name: String,
        password: Zeroizing<String>,
    },
    Logout,
    Play(GameRequest),
    RefreshUser,
}
struct Resource {
    value: Value,
    error: String,
    pending: bool,
    loaded: Option<Instant>,
    generation: u64,
}
impl Default for Resource {
    fn default() -> Self {
        Self {
            value: Value::Null,
            error: String::new(),
            pending: false,
            loaded: None,
            generation: 0,
        }
    }
}
enum Effect {
    None,
    OpenBuild,
    Refresh,
    ChatSent(u64),
    EmailSent,
    SecuritySetup,
    SecurityCodes,
    Discord,
    DraftLoaded,
}
struct Action {
    refresh: Vec<String>,
    message: String,
    effect: Effect,
}
struct Response {
    epoch: u64,
    key: String,
    generation: u64,
    result: Result<Value, String>,
    action: Option<Action>,
}
struct Confirm {
    method: Method,
    title: String,
    message: String,
    path: String,
    body: Value,
    refresh: Vec<String>,
}

pub struct Lobby {
    pub studio: bool,
    api: Api,
    user: Value,
    epoch: u64,
    resources: BTreeMap<String, Resource>,
    tx: Sender<Response>,
    rx: Receiver<Response>,
    pub page: Page,
    back: Vec<Page>,
    forward: Vec<Page>,
    scroll: f32,
    body_height: f32,
    pub dark: bool,
    settings_file: PathBuf,
    drawer: bool,
    images: Images,
    revision: u64,
    username: String,
    password: String,
    factor: String,
    confirm_password: String,
    search: String,
    query: String,
    category: String,
    friend_tab: u8,
    selected_friend: Option<u64>,
    tab: u8,
    bio: String,
    bio_loaded: bool,
    email: String,
    code: String,
    secret: String,
    recovery: Vec<String>,
    color_part: usize,
    colors: Value,
    face: String,
    avatar_loaded: bool,
    action_busy: bool,
    status: String,
    error: String,
    confirmation: Option<Confirm>,
    commands: Vec<Command>,
    preview: Preview,
    appearances: Appearances,
    frame: Frame,
    client_id: String,
    presence_at: Instant,
    social_at: Instant,
    chat_at: Instant,
    chat_draft: String,
    chat_sequence: u64,
    policy_age: bool,
    policy_agree: bool,
    game_filter: String,
    assets: PathBuf,
    play_busy: bool,
    sidebar_scroll: f32,
    bobux_menu: bool,
    form: BTreeMap<String, String>,
    search_players_page: u32,
    search_games_page: u32,
    chat_dock: bool,
    chat_dock_person: u64,
    chat_dock_scroll: f32,
}
fn string<'a>(v: &'a Value, key: &str) -> &'a str {
    v.get(key).and_then(Value::as_str).unwrap_or("")
}
fn rows(v: &Value, key: &str) -> Vec<Value> {
    v.get(key)
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default()
}
fn encoded(s: &str) -> String {
    url::form_urlencoded::byte_serialize(s.as_bytes()).collect()
}
fn id(v: &Value) -> u64 {
    v["playerId"].as_u64().unwrap_or(0)
}
fn canonical_game_key(v: &Value) -> String {
    for field in ["gameId", "ratingId", "id", "placeId"] {
        let value = v[field]
            .as_str()
            .map(str::to_owned)
            .or_else(|| v[field].as_u64().map(|v| v.to_string()));
        if let Some(key) = value.and_then(|v| protocol::canonical_game_id(&v)) {
            return key;
        }
    }
    String::new()
}

impl Lobby {
    pub fn new(api: Api, dir: &Path, assets: &Path) -> Self {
        let (tx, rx) = unbounded();
        let settings_file = dir.join("native-settings.json");
        let settings: Value = std::fs::read(&settings_file)
            .ok()
            .and_then(|v| serde_json::from_slice(&v).ok())
            .unwrap_or(Value::Null);
        let now = Instant::now();
        Self {
            studio: false,
            preview: Preview::default(),
            appearances: Appearances::new(api.clone(), assets.into(), dir.join("NativeAppearance")),
            frame: Frame::default(),
            images: Images::new(api.clone(), dir.join("NativeCache")),
            api,
            user: Value::Null,
            epoch: 0,
            resources: BTreeMap::new(),
            tx,
            rx,
            page: Page::Home,
            back: vec![],
            forward: vec![],
            scroll: 0.,
            body_height: 0.,
            dark: settings["dark"].as_bool().unwrap_or(false),
            settings_file,
            drawer: true,
            revision: 0,
            username: String::new(),
            password: String::new(),
            factor: String::new(),
            confirm_password: String::new(),
            search: String::new(),
            query: String::new(),
            category: "all".into(),
            friend_tab: 0,
            selected_friend: None,
            tab: 0,
            bio: String::new(),
            bio_loaded: false,
            email: String::new(),
            code: String::new(),
            secret: String::new(),
            recovery: vec![],
            color_part: 0,
            colors: Value::Null,
            face: "Smile".into(),
            avatar_loaded: false,
            action_busy: false,
            status: String::new(),
            error: String::new(),
            confirmation: None,
            commands: vec![],
            client_id: uuid::Uuid::new_v4().to_string(),
            presence_at: now - Duration::from_secs(60),
            social_at: now,
            chat_at: now,
            chat_draft: String::new(),
            chat_sequence: 0,
            policy_age: false,
            policy_agree: false,
            game_filter: String::new(),
            assets: assets.into(),
            play_busy: false,
            sidebar_scroll: 0.,
            bobux_menu: false,
            form: BTreeMap::new(),
            search_players_page: 1,
            search_games_page: 1,
            chat_dock: false,
            chat_dock_person: 0,
            chat_dock_scroll: 0.,
        }
    }
    pub fn sync_user(&mut self, user: &Value) {
        if ["bodyColors", "face", "equippedItems"]
            .iter()
            .any(|field| self.user["data"][*field] != user["data"][*field])
        {
            self.avatar_loaded = false;
        }
        if self.user["data"]["bio"] != user["data"]["bio"] {
            self.bio_loaded = false;
        }
        if self.user["username"] != user["username"] {
            self.epoch += 1;
            self.resources.clear();
            self.form.clear();
            self.chat_dock = false;
            self.chat_dock_person = 0;
            self.back.clear();
            self.forward.clear();
            self.page = Page::Home;
            self.scroll = 0.;
            self.action_busy = false;
            self.bio_loaded = false;
            self.avatar_loaded = false;
            self.password.zeroize();
            self.factor.zeroize();
            self.confirm_password.zeroize();
            self.secret.zeroize();
            self.recovery.iter_mut().for_each(Zeroize::zeroize);
            self.recovery.clear();
            self.confirmation = None;
            self.selected_friend = None;
            self.chat_draft.zeroize();
            self.chat_sequence = 0;
        }
        self.user = user.clone();
    }
    pub fn navigate(&mut self, page: Page) {
        if self.page == page {
            return;
        }
        if self.back.len() >= 40 {
            self.back.remove(0);
        }
        self.back.push(self.page.clone());
        self.forward.clear();
        self.go(page);
    }
    fn go(&mut self, page: Page) {
        self.page = page;
        self.scroll = 0.;
        self.status.clear();
        self.error.clear();
        self.selected_friend = None;
        self.category = "all".into();
        self.tab = 0;
        self.chat_sequence = 0;
        self.chat_draft.zeroize();
        self.secret.zeroize();
        self.recovery.iter_mut().for_each(Zeroize::zeroize);
        self.recovery.clear();
        ui::focus(0);
    }
    fn fetch(&mut self, key: &str, path: &str) {
        let slot = self.resources.entry(key.into()).or_default();
        if slot.pending || slot.loaded.is_some() {
            return;
        }
        slot.pending = true;
        slot.error.clear();
        let generation = slot.generation;
        let epoch = self.epoch;
        let api = self.api.clone();
        let tx = self.tx.clone();
        let path = path.to_owned();
        let key = key.to_owned();
        std::thread::spawn(move || {
            let result = api
                .json(Method::GET, &path, None)
                .map_err(|e| e.to_string());
            let _ = tx.send(Response {
                epoch,
                key,
                generation,
                result,
                action: None,
            });
        });
    }
    fn data(&mut self, key: &str, path: &str) -> Value {
        self.fetch(key, path);
        self.resources
            .get(key)
            .map(|r| r.value.clone())
            .unwrap_or(Value::Null)
    }
    fn invalidate(&mut self, key: &str) {
        if let Some(v) = self.resources.get_mut(key) {
            v.loaded = None;
            v.pending = false;
            v.generation += 1;
        }
    }
    fn post(
        &mut self,
        key: &str,
        path: &str,
        body: Value,
        refresh: &[&str],
        message: &str,
        effect: Effect,
    ) {
        self.mutate(Method::POST, key, path, body, refresh, message, effect);
    }
    fn mutate(
        &mut self,
        method: Method,
        key: &str,
        path: &str,
        body: Value,
        refresh: &[&str],
        message: &str,
        effect: Effect,
    ) {
        if self.action_busy {
            return;
        }
        self.action_busy = true;
        self.error.clear();
        self.status.clear();
        let action = Action {
            refresh: refresh.iter().map(|s| s.to_string()).collect(),
            message: message.into(),
            effect,
        };
        let api = self.api.clone();
        let tx = self.tx.clone();
        let path = path.to_owned();
        let epoch = self.epoch;
        let key = key.to_owned();
        std::thread::spawn(move || {
            let mut body = body;
            let result = api
                .json(method, &path, Some(&body))
                .map_err(|e| e.to_string());
            if let Some(obj) = body.as_object_mut() {
                for field in ["password", "twoFactorCode", "code"] {
                    if let Some(Value::String(v)) = obj.get_mut(field) {
                        v.zeroize();
                    }
                }
            }
            let _ = tx.send(Response {
                epoch,
                key,
                generation: 0,
                result,
                action: Some(action),
            });
        });
    }
    fn poll(&mut self) {
        self.images.poll();
        while let Ok(response) = self.rx.try_recv() {
            if response.epoch != self.epoch {
                continue;
            }
            if let Some(action) = response.action {
                self.action_busy = false;
                match response.result {
                    Ok(v) => {
                        for key in action.refresh {
                            self.invalidate(&key);
                        }
                        self.status = action.message;
                        match action.effect {
                            Effect::OpenBuild => {
                                if let Some(id) = v["id"].as_str() {
                                    self.commands.push(Command::Play(GameRequest {
                                        game: format!("build:{id}"),
                                        server: None,
                                    }));
                                }
                                self.invalidate("builds");
                            }
                            Effect::Refresh => {
                                self.revision += 1;
                                self.commands.push(Command::RefreshUser);
                                self.avatar_loaded = false;
                                self.bio_loaded = false;
                                let prefix = format!("inventory:{}:", id(&self.user));
                                self.resources.retain(|key, _| !key.starts_with(&prefix));
                            }
                            Effect::ChatSent(other) => {
                                self.chat_draft.zeroize();
                                self.invalidate(&format!("chat:{other}"));
                                self.chat_at = Instant::now() - Duration::from_secs(5);
                            }
                            Effect::EmailSent => {
                                self.code.clear();
                                self.invalidate("email");
                            }
                            Effect::SecuritySetup => {
                                self.secret = string(&v, "secret").into();
                            }
                            Effect::SecurityCodes => {
                                self.secret.zeroize();
                                self.recovery = rows(&v, "recoveryCodes")
                                    .iter()
                                    .filter_map(Value::as_str)
                                    .map(str::to_owned)
                                    .collect();
                                self.invalidate("security");
                            }
                            Effect::Discord => {
                                self.invalidate("discord");
                                self.commands.push(Command::RefreshUser);
                            }
                            Effect::DraftLoaded => {
                                if let Some(file) = v["file"].as_str() {
                                    self.form.insert("create.path".into(), file.into());
                                    self.form.remove("create.validated");
                                }
                            }
                            Effect::None => {}
                        }
                    }
                    Err(e) => self.error = e,
                }
                continue;
            }
            if self
                .resources
                .get(&response.key)
                .is_none_or(|resource| resource.generation != response.generation)
            {
                continue;
            }
            let mut result = response.result;
            if response.key.starts_with("inventory:") {
                if let Some(base_key) = response.key.strip_suffix(":next") {
                    if let Ok(value) = &result {
                        if let Some(base) = self.resources.get_mut(base_key) {
                            let mut all = rows(&base.value, "items");
                            for item in rows(value, "items") {
                                if !all.iter().any(|old| old["id"] == item["id"]) {
                                    all.push(item);
                                }
                            }
                            base.value["items"] = json!(all);
                            base.value["nextCursor"] = value["nextCursor"].clone();
                        }
                        self.resources.remove(&response.key);
                        continue;
                    }
                }
            }
            if response.key.starts_with("older:") {
                if let Ok(value) = &result {
                    let other = response.key.split(':').nth(1).unwrap_or("");
                    let base_key = format!("chat:{other}");
                    if let Some(base) = self.resources.get_mut(&base_key) {
                        let mut all = rows(value, "messages");
                        all.extend(rows(&base.value, "messages"));
                        all.sort_by_key(|v| v["sequence"].as_u64().unwrap_or(0));
                        all.dedup_by_key(|v| v["sequence"].as_u64().unwrap_or(0));
                        base.value["messages"] = json!(all);
                        base.value["hasMore"] = value["hasMore"].clone();
                    }
                }
            } else if response.key.starts_with("chat:") {
                if let Ok(value) = &mut result {
                    if let Some(old) = self.resources.get(&response.key) {
                        let mut all = rows(&old.value, "messages");
                        all.extend(rows(value, "messages"));
                        all.sort_by_key(|v| v["sequence"].as_u64().unwrap_or(0));
                        all.dedup_by_key(|v| v["sequence"].as_u64().unwrap_or(0));
                        if all.len() > 250 {
                            all.drain(..all.len() - 250);
                        }
                        value["messages"] = json!(all);
                    }
                }
            }
            let resource = self.resources.entry(response.key).or_default();
            if resource.generation != response.generation {
                continue;
            }
            resource.pending = false;
            resource.loaded = Some(Instant::now());
            match result {
                Ok(v) => {
                    resource.value = v;
                    resource.error.clear();
                }
                Err(e) => resource.error = e,
            }
        }
    }
    fn resource_status(&mut self, key: &str, r: Rect, t: Theme) {
        if let Some(v) = self.resources.get(key) {
            if v.pending && v.value.is_null() {
                ui::label(r.x, r.y, 18, r.w, "Loading…", t.muted);
            } else if !v.error.is_empty() {
                self.error = v.error.clone();
                if ui::outline(900, r, "Retry", true) {
                    self.invalidate(key);
                }
            }
        }
    }
    fn portrait(&mut self, player: &Value, r: Rect, full: bool) {
        let name = string(player, "username");
        let rev = format!(
            "{}:{}:{}:{}",
            self.revision, player["equippedItems"], player["bodyColors"], player["face"]
        );
        ui::circle(
            r.x + r.w / 2.,
            r.y + r.h / 2.,
            r.w / 2.,
            if self.dark { 0x181818ff } else { 0xf1f1f1ff },
        );
        if let Some(path) = self.images.portrait(name, &rev, full) {
            ui::image(&path, r, 0xffffffff, !full);
        }
    }
    fn self_player(&self) -> Value {
        json!({"username":self.user["username"],"playerId":self.user["playerId"],"bodyColors":self.user["data"]["bodyColors"],"equippedItems":self.user["data"]["equippedItems"],"face":self.user["data"]["face"]})
    }
    fn game_list(&mut self) -> Vec<Value> {
        let catalog: Value = std::fs::read(self.assets.join("games.json"))
            .ok()
            .and_then(|s| serde_json::from_slice(&s).ok())
            .unwrap_or(Value::Null);
        let mut games:Vec<Value>=protocol::BUILT_INS.iter().map(|id|{let def=&catalog[*id];json!({"id":id,"gameId":id,"ratingId":id,"name":def["name"].as_str().unwrap_or(id),"creator":"Bustus","thumbnail":format!("/assets/places/{id}.png"),"description":def["description"].as_str().unwrap_or(""),"official":true})}).collect();
        games.extend(rows(
            &self.data("community", "/api/community-games"),
            "games",
        ));
        games
    }
    fn game_image(&mut self, game: &Value, r: Rect) {
        let id = string(game, "gameId");
        if protocol::BUILT_INS.contains(&id) {
            ui::cover(&Images::local(&self.assets, id), r, 0xffffffff);
        } else if let Some(file) = self
            .images
            .get(string(game, "thumbnail"), &game["revision"].to_string())
        {
            ui::cover(&file, r, 0xffffffff);
        }
    }
    fn card(&mut self, game: &Value, r: Rect, t: Theme) -> bool {
        ui::panel(r, t);
        self.game_image(game, Rect::new(r.x + 1., r.y + 1., r.w - 2., r.w - 2.));
        ui::label(
            r.x + 8.,
            r.y + r.w + 6.,
            18,
            r.w - 16.,
            string(game, "name"),
            t.fg,
        );
        ui::label(
            r.x + 8.,
            r.y + r.h - 64.,
            15,
            r.w - 16.,
            &format!("By {}", string(game, "creator")),
            t.muted,
        );
        if ui::button(
            610,
            Rect::new(r.x + 8., r.y + r.h - 38., r.w - 16., 30.),
            "Play",
            !self.play_busy,
        ) {
            let game = canonical_game_key(game);
            if !game.is_empty() {
                self.commands
                    .push(Command::Play(GameRequest { game, server: None }));
            }
            return false;
        }
        ui::hit(Rect::new(r.x, r.y, r.w, r.h - 42.))
    }
    pub fn tick(&mut self, user: &Value, playing: bool) {
        self.sync_user(user);
        self.poll();
        self.heartbeat(playing);
    }
    pub fn draw(
        &mut self,
        f: &Frame,
        user: &Value,
        busy: bool,
        app_error: &str,
        playing: bool,
    ) -> Vec<Command> {
        self.tick(user, playing);
        if playing {
            return std::mem::take(&mut self.commands);
        }
        let logical = ui::begin(f);
        let f = &logical;
        self.play_busy = busy;
        self.frame = Frame {
            dt: f.dt,
            mx: f.mx,
            my: f.my,
            dx: f.dx,
            dy: f.dy,
            wheel: f.wheel,
            width: f.width,
            height: f.height,
            focused: f.focused,
            close: f.close,
            keys: f.keys,
            pressed: f.pressed,
            left: f.left,
            right: f.right,
        };
        let t = Theme::new(self.dark);
        ui::theme(self.dark);
        let logged = self.user["loggedIn"] == true;
        let w = f.width as f32;
        let h = f.height as f32;
        if logged && self.social_at.elapsed() > Duration::from_secs(15) {
            self.social_at = Instant::now();
            self.invalidate("social");
        }
        let side = if !self.studio && logged && self.drawer { 175. } else { 0. };
        let available = w - side - 48.;
        let content_width = available.min(970.);
        let x = side + (w - side - content_width) / 2.;
        let top = 82.;
        let bottom = h - 40.;
        let over_preview = self.page == Page::Avatar
            && self.preview.three_d
            && Rect::new(
                x,
                top - self.scroll + 60.,
                (content_width * 0.38).min(340.),
                400.,
            )
            .contains(f.mx, f.my);
        let over_chat = logged
            && self.chat_dock
            && Rect::new(w - 384., h - 456., 368., 420.).contains(f.mx, f.my);
        if f.mx >= side && f.my >= 56. && self.confirmation.is_none() && !over_preview && !over_chat
        {
            self.scroll = (self.scroll - f.wheel * 44.)
                .clamp(0., (self.body_height - (bottom - top)).max(0.));
        }
        ui::fill(Rect::new(0., 0., w, h), t.bg);
        ui::clip(Rect::new(side, 56., w - side, h - 96.));
        ui::input(self.confirmation.is_none() && !over_chat);
        let y = top - self.scroll;
        self.body_height =
            if !logged && !matches!(self.page, Page::Signup | Page::Forgot | Page::Legal(_)) {
                self.login_page(x, y, content_width, t, busy, f);
                580.
            } else {
                match self.page.clone() {
                    Page::Home if self.studio => self.builds(x, y, content_width, t),
                    Page::Home => self.home(x, y, content_width, t),
                    Page::Games => self.games(x, y, content_width, t),
                    Page::Game(game) => self.game_detail(&game, x, y, content_width, t, busy),
                    Page::Friends => self.friends(x, y, content_width, t),
                    Page::Profile(person) => self.profile(person, x, y, content_width, t),
                    Page::Catalog => self.catalog(x, y, content_width, t, false),
                    Page::Inventory(person) => self.inventory(person, x, y, content_width, t),
                    Page::Avatar => self.avatar(x, y, content_width, t),
                    Page::Settings => self.settings(x, y, content_width, t),
                    Page::Chat(person) => self.conversation(person, x, y, content_width, t, f),
                    Page::Signup => self.signup_page(x, y, content_width, t, busy, f),
                    Page::Forgot => self.forgot(x, y, content_width, t),
                    Page::Bobux => self.bobux(x, y, content_width, t),
                    Page::Build => self.builds(x, y, content_width, t),
                    Page::Legal(terms) => self.legal(terms, x, y, content_width, t),
                    Page::Info(name) => self.info(&name, x, y, content_width, t),
                    Page::Search => self.search_results(x, y, content_width, t),
                    Page::Create => self.create_page(x, y, content_width, t),
                    Page::Admin => self.admin_page(x, y, content_width, t),
                }
            };
        ui::unclip();
        ui::input(self.confirmation.is_none());
        if self.studio {
            ui::fill(Rect::new(0., 0., w, 55.), 0x235886ff);
            ui::image(&self.assets.join("studio/Tool.png"), Rect::new(18., 11., 32., 32.), 0xffffffff, false);
            ui::label(62., 12., 25, w - 260., "EpikBlox Studio", 0xffffffff);
            if logged && ui::outline(19600, Rect::new(w - 115., 11., 95., 32.), "Sign out", !busy) {
                self.commands.push(Command::Logout);
            }
        } else {
            self.header(f, t, logged);
        }
        if side > 0. {
            self.sidebar(f, t);
        }
        if self.body_height > bottom - top {
            let track = bottom - top;
            let thumb = (track * track / self.body_height).max(32.);
            let offset = self.scroll / (self.body_height - track) * (track - thumb);
            ui::fill(Rect::new(w - 6., top + offset, 4., thumb), t.line);
        }
        ui::fill(Rect::new(side, h - 38., w - side, 38.), t.bg);
        ui::fill(Rect::new(side, h - 39., w - side, 1.), t.line);
        let message = if !self.error.is_empty() {
            &self.error
        } else if !app_error.is_empty() {
            app_error
        } else if self.action_busy || busy {
            "Connecting…"
        } else {
            &self.status
        };
        ui::label(
            side + 20.,
            h - 29.,
            17,
            w - side - 320.,
            message,
            if !self.error.is_empty() || !app_error.is_empty() {
                0xc4281cff
            } else {
                t.muted
            },
        );
        if logged && !self.studio {
            self.chat_panel(f, t);
        }
        ui::input(true);
        if let Some(confirm) = self.confirmation.take() {
            ui::fill(Rect::new(0., 0., w, h), 0x00000099);
            let r = Rect::new((w - 460.) / 2., (h - 250.) / 2., 460., 250.);
            ui::panel(r, t);
            ui::label(r.x + 24., r.y + 22., 27, r.w - 48., &confirm.title, t.fg);
            ui::label(
                r.x + 24.,
                r.y + 70.,
                19,
                r.w - 48.,
                &confirm.message,
                t.muted,
            );
            let accept = ui::button(
                990,
                Rect::new(r.x + 236., r.y + 184., 200., 40.),
                "Confirm",
                !self.action_busy,
            );
            let cancel = ui::outline(
                991,
                Rect::new(r.x + 24., r.y + 184., 190., 40.),
                "Cancel",
                true,
            ) || f.pressed & (1 << 1) != 0;
            if accept {
                let refresh: Vec<_> = confirm.refresh.iter().map(String::as_str).collect();
                self.mutate(
                    confirm.method,
                    "confirmed",
                    &confirm.path,
                    confirm.body,
                    &refresh,
                    "Saved.",
                    Effect::Refresh,
                );
            } else if !cancel {
                self.confirmation = Some(confirm);
            }
        }
        ui::end();
        std::mem::take(&mut self.commands)
    }
    fn heartbeat(&mut self, playing: bool) {
        if !self.studio && self.user["loggedIn"] == true && self.presence_at.elapsed() > Duration::from_secs(30) {
            self.presence_at = Instant::now();
            let api = self.api.clone();
            let client = self.client_id.clone();
            std::thread::spawn(move || {
                let _ = api.json(
                    Method::POST,
                    "/api/presence",
                    Some(&json!({"clientId":client,"playing":playing})),
                );
            });
        }
    }
    fn header(&mut self, f: &Frame, t: Theme, logged: bool) {
        let w = f.width as f32;
        let bar = if self.dark { 0x202329ff } else { 0x0074bdff };
        ui::fill(Rect::new(0., 0., w, 56.), bar);
        let nav = |r: Rect, label: &str| {
            if r.contains(f.mx, f.my) {
                ui::fill(r, 0x005e9cff);
            }
            ui::label(
                r.x + (r.w - ui::measure(18, label)) / 2.,
                r.y + (r.h - 18.) / 2. - 1.,
                18,
                r.w,
                label,
                0xffffffff,
            );
            ui::hit(r)
        };
        if nav(Rect::new(8., 8., 34., 40.), "") {
            self.drawer = !self.drawer;
        }
        ui::icon(0, Rect::new(16., 17., 22., 22.), 0xffffffff);
        ui::image(
            &self.assets.join("logo.png"),
            Rect::new(60., 10., 118., 36.),
            0xffffffff,
            false,
        );
        if ui::hit(Rect::new(54., 0., 130., 56.)) {
            self.navigate(Page::Home);
        }
        for (i, (name, page)) in [
            ("Games", Page::Games),
            ("Catalog", Page::Catalog),
            ("Bobux", Page::Bobux),
        ]
        .into_iter()
        .enumerate()
        {
            let r = Rect::new(190. + i as f32 * 80., 0., 80., 56.);
            if i == 2 {
                ui::icon(19, Rect::new(r.x + 3., 16., 24., 24.), 0xffffffff);
            }
            let label_rect = if i == 2 {
                Rect::new(r.x + 23., r.y, r.w - 23., r.h)
            } else {
                r
            };
            if nav(label_rect, name) {
                self.navigate(page);
            }
        }
        let sw = (w - 602.).max(75.);
        let active = ui::field(20, Rect::new(446., 14., sw, 28.), &mut self.search, 0, 120);
        if self.search.is_empty() {
            ui::label(455., 18., 17, sw - 20., "Search", t.muted);
        }
        if active && f.pressed & (1 << 2) != 0 {
            self.query = self.search.trim().to_owned();
            self.search_players_page = 1;
            self.search_games_page = 1;
            self.navigate(Page::Search);
        }
        if logged {
            let amount = self.user["data"]["bobux"].as_u64();
            let balance = amount.map(|n| n.to_string()).unwrap_or_else(|| "—".into());
            if nav(Rect::new(w - 126., 5., 74., 46.), "") {
                self.bobux_menu = !self.bobux_menu;
            }
            ui::icon(19, Rect::new(w - 121., 17., 23., 23.), 0xffffffff);
            ui::label(w - 91., 20., 16, 38., &balance, 0xffffffff);
        } else if nav(Rect::new(w - 126., 5., 74., 46.), "Log in") {
            self.navigate(Page::Home);
        }
        if nav(Rect::new(w - 45., 8., 37., 38.), "") {
            self.dark = !self.dark;
            let _ = std::fs::write(&self.settings_file, json!({"dark":self.dark}).to_string());
        }
        ui::icon(
            if self.dark { 8 } else { 9 },
            Rect::new(w - 37., 17., 22., 22.),
            0xffffffff,
        );
        if self.bobux_menu {
            let r = Rect::new(w - 244., 61., 220., 124.);
            ui::panel(r, t);
            ui::label(
                r.x + 14.,
                r.y + 14.,
                18,
                r.w - 28.,
                &format!("{} Bobux", self.user["data"]["bobux"].as_u64().unwrap_or(0)),
                t.fg,
            );
            if ui::link(25, Rect::new(r.x + 8., r.y + 47., 204., 30.), "Bobux") {
                self.bobux_menu = false;
                self.navigate(Page::Bobux);
            }
            if ui::link(
                26,
                Rect::new(r.x + 8., r.y + 81., 204., 30.),
                "Purchase terms",
            ) {
                self.bobux_menu = false;
                self.navigate(Page::Legal(true));
            }
            if f.left != 0 && !r.contains(f.mx, f.my) && f.my > 56. {
                self.bobux_menu = false;
            }
        }
    }
    fn sidebar(&mut self, f: &Frame, t: Theme) {
        let h = f.height as f32;
        ui::fill(Rect::new(0., 56., 175., h - 56.), t.panel);
        ui::fill(Rect::new(174., 56., 1., h - 56.), t.line);
        ui::label(12., 70., 18, 148., string(&self.user, "username"), t.fg);
        ui::fill(Rect::new(0., 104., 172., 1.), t.line);
        let me = id(&self.user);
        let mut links = vec![
            (1, "Home", Page::Home),
            (2, "Profile", Page::Profile(me)),
            (3, "Settings", Page::Settings),
            (4, "Avatar", Page::Avatar),
            (5, "Inventory", Page::Inventory(me)),
            (6, "Friends", Page::Friends),
            (15, "BrickNews", Page::Info("news".into())),
            (2, "Parents", Page::Info("parents".into())),
            (16, "Downloads", Page::Info("downloads".into())),
            (5, "Build", Page::Build),
        ];
        if self.user["canCreate"] == true {
            links.push((17, "Create", Page::Create));
        }
        if self.user["admin"] == true {
            links.push((18, "Admin", Page::Admin));
        }
        let visible = (h - 182.).max(100.);
        let total = links.len() as f32 * 44.;
        if f.mx < 175. && f.my > 106. && f.my < h - 70. {
            self.sidebar_scroll =
                (self.sidebar_scroll - f.wheel * 44.).clamp(0., (total - visible).max(0.));
        }
        ui::clip(Rect::new(0., 106., 175., visible));
        for (i, (icon, name, page)) in links.into_iter().enumerate() {
            let r = Rect::new(8., 114. + i as f32 * 44. - self.sidebar_scroll, 159., 40.);
            let selected = self.page == page
                || matches!((&self.page,&page),(Page::Info(a),Page::Info(b)) if a.starts_with("parents")&&b=="parents");
            if selected {
                ui::fill(r, t.hover);
            }
            if ui::link(40 + i as i32, r, "") {
                self.navigate(page);
            }
            ui::icon(icon, Rect::new(12., r.y + 6., 28., 28.), t.fg);
            ui::label(49., r.y + 10., 19, 111., name, t.fg);
            if i == 7 {
                ui::fill(Rect::new(10., r.y - 5., 155., 1.), t.line);
            }
        }
        ui::unclip();
        if ui::link(59, Rect::new(8., h - 90., 159., 40.), "Log out") {
            self.commands.push(Command::Logout);
        }
    }
    fn home(&mut self, x: f32, y: f32, w: f32, t: Theme) -> f32 {
        self.portrait(&self.self_player(), Rect::new(x, y, 150., 150.), false);
        ui::label(
            x + 166.,
            y + 35.,
            36,
            w - 166.,
            &format!("Hello, {}!", string(&self.user, "username")),
            t.fg,
        );
        ui::label(
            x + 166.,
            y + 89.,
            18,
            w - 166.,
            "Play games, build and make friends.",
            t.muted,
        );
        let friends = rows(&self.data("social", "/api/social"), "friends");
        ui::label(x, y + 164., 27, w - 150., "Friends", t.fg);
        if ui::button(
            100,
            Rect::new(x + w - 100., y + 164., 100., 30.),
            "See All",
            true,
        ) {
            self.navigate(Page::Friends);
        }
        ui::panel(Rect::new(x, y + 205., w, 190.), Theme { panel: t.bg, ..t });
        if friends.is_empty() {
            ui::label(
                x + 20.,
                y + 254.,
                19,
                w - 40.,
                "You have no friends yet. Open Friends to find people.",
                t.muted,
            );
            self.resource_status("social", Rect::new(x + 20., y + 300., 110., 30.), t);
        } else {
            let step = (w - 24.) / 8.;
            for (i, row) in friends.iter().take(8).enumerate() {
                let player = &row["player"];
                let size = (step - 12.).min(100.);
                let xx = x + 12. + i as f32 * step + (step - size) / 2.;
                self.portrait(player, Rect::new(xx, y + 225., size, size), false);
                self.presence(
                    string(row, "state"),
                    xx + size - 10.,
                    y + 225. + size - 10.,
                    t,
                );
                let name = string(player, "username");
                let label_x =
                    x + 12. + i as f32 * step + (step - ui::measure(16, name)).max(0.) / 2.;
                ui::label(label_x, y + 339., 16, step - 5., name, t.fg);
                if ui::hit(Rect::new(xx, y + 221., size, 132.)) {
                    self.navigate(Page::Profile(id(player)));
                }
            }
        }
        let recent = rows(&self.data("recent", "/api/games/recent"), "games");
        ui::label(x, y + 418., 27, w - 130., "Recent Games", t.fg);
        if ui::button(
            101,
            Rect::new(x + w - 100., y + 418., 100., 30.),
            "See All",
            true,
        ) {
            self.navigate(Page::Games);
        }
        let games = self.game_list();
        let cw = (w - 4. * 16.) / 5.;
        let ch = cw + 112.;
        let recent_y = y + 454.;
        if recent.is_empty() {
            ui::label(
                x,
                recent_y + 18.,
                19,
                w,
                "Games you play will appear here.",
                t.muted,
            );
            self.resource_status("recent", Rect::new(x, recent_y + 56., 110., 30.), t);
        } else {
            for (i, g) in recent.iter().take(5).enumerate() {
                let mut card = g.clone();
                let key = string(g, "id");
                let definition = games.iter().find(|r| string(r, "ratingId") == key);
                card["gameId"] = json!(canonical_game_key(g));
                card["creator"] = definition.map(|g| g["creator"].clone()).unwrap_or_else(|| {
                    json!(
                        if protocol::BUILT_INS.contains(&canonical_game_key(g).as_str()) {
                            "Bustus"
                        } else {
                            ""
                        }
                    )
                });
                if self.card(
                    &card,
                    Rect::new(x + i as f32 * (cw + 16.), recent_y, cw, ch),
                    t,
                ) {
                    self.navigate(Page::Game(string(&card, "gameId").into()));
                }
            }
        }
        let more_y = recent_y + if recent.is_empty() { 110. } else { ch + 24. };
        ui::label(x, more_y, 27, w, "More Games", t.fg);
        let cols = ((w + 16.) / 190.).floor().max(1.) as usize;
        let cw = (w - (cols - 1) as f32 * 16.) / cols as f32;
        let ch = cw + 112.;
        for (i, g) in games.iter().take(cols * 2).enumerate() {
            if self.card(
                g,
                Rect::new(
                    x + (i % cols) as f32 * (cw + 16.),
                    more_y + 44. + (i / cols) as f32 * (ch + 20.),
                    cw,
                    ch,
                ),
                t,
            ) {
                self.navigate(Page::Game(string(g, "gameId").into()));
            }
        }
        more_y - y + 44. + 2. * (ch + 20.)
    }
    fn presence(&self, state: &str, x: f32, y: f32, t: Theme) {
        if state == "online" {
            ui::circle(x, y, 6., 0x20b45aff);
        } else if state == "playing" {
            ui::circle(x, y, 12., t.panel);
            ui::icon(11, Rect::new(x - 10., y - 10., 20., 20.), 0x20b45aff);
        }
    }
    fn games(&mut self, x: f32, y: f32, w: f32, t: Theme) -> f32 {
        ui::label(x, y, 32, w, "Games", t.fg);
        ui::field(
            110,
            Rect::new(x + w - 300., y, 300., 36.),
            &mut self.game_filter,
            0,
            120,
        );
        if self.game_filter.is_empty() {
            ui::label(x + w - 286., y + 8., 18, 272., "Filter games", t.muted);
        }
        let search = if self.game_filter.is_empty() {
            self.query.to_lowercase()
        } else {
            self.game_filter.to_lowercase()
        };
        let games: Vec<_> = self
            .game_list()
            .into_iter()
            .filter(|g| string(g, "name").to_lowercase().contains(&search))
            .collect();
        let cols = ((w + 16.) / 195.).floor().max(1.) as usize;
        let cw = (w - (cols - 1) as f32 * 16.) / cols as f32;
        let ch = cw + 112.;
        for (i, g) in games.iter().enumerate() {
            if self.card(
                g,
                Rect::new(
                    x + (i % cols) as f32 * (cw + 16.),
                    y + 64. + (i / cols) as f32 * (ch + 20.),
                    cw,
                    ch,
                ),
                t,
            ) {
                self.navigate(Page::Game(string(g, "gameId").into()));
            }
        }
        if games.is_empty() {
            ui::label(x, y + 100., 20, w, "No games match your search.", t.muted);
        }
        self.resource_status(
            "community",
            Rect::new(
                x,
                y + 64. + games.len().div_ceil(cols) as f32 * (ch + 20.),
                110.,
                30.,
            ),
            t,
        );
        105. + games.len().div_ceil(cols) as f32 * (ch + 20.)
    }
    fn game_detail(&mut self, key: &str, x: f32, y: f32, w: f32, t: Theme, busy: bool) -> f32 {
        let canonical = protocol::canonical_game_id(key).unwrap_or_default();
        let key = canonical.as_str();
        if key.is_empty() {
            ui::label(x, y, 28, w, "This game is unavailable.", t.fg);
            if ui::button(119, Rect::new(x, y + 56., 180., 38.), "Browse games", true) {
                self.navigate(Page::Games);
            }
            return 200.;
        }
        let games = self.game_list();
        let found = games
            .iter()
            .find(|g| string(g, "gameId") == key || string(g, "ratingId") == key);
        let extra;
        if found.is_none() && key.starts_with("community:") {
            let place = key.split(':').nth(1).unwrap_or("");
            extra = self.data(
                &format!("game:{place}"),
                &format!("/api/community-games/{place}"),
            );
        } else {
            extra = Value::Null;
        }
        let game = found.unwrap_or(&extra).clone();
        if game.is_null() {
            ui::label(x, y, 28, w, "Loading game…", t.fg);
            self.resource_status(
                &format!("game:{}", key.split(':').nth(1).unwrap_or("")),
                Rect::new(x, y + 58., 120., 38.),
                t,
            );
            return 440.;
        }
        let game_id = string(&game, "gameId").to_owned();
        let rating_id = string(&game, "ratingId").to_owned();
        let left = (w * 0.62).min(640.);
        let image_h = left * 0.58;
        ui::label(x, y, 32, w, string(&game, "name"), t.fg);
        self.game_image(&game, Rect::new(x, y + 60., left, image_h));
        ui::label(
            x + left + 24.,
            y + 70.,
            24,
            w - left - 24.,
            &format!("By {}", string(&game, "creator")),
            t.fg,
        );
        if ui::button(
            120,
            Rect::new(x + left + 24., y + 150., w - left - 24., 54.),
            "Play",
            !busy && !self.action_busy,
        ) {
            self.commands.push(Command::Play(GameRequest {
                game: game_id.clone(),
                server: None,
            }));
        }
        let rating_key = format!("rating:{rating_id}");
        let rating = self.data(
            &rating_key,
            &format!("/api/games/{}/rating", encoded(&rating_id)),
        );
        ui::label(
            x + left + 24.,
            y + 230.,
            18,
            w - left - 24.,
            &format!(
                "{} likes   {} dislikes",
                rating["likes"].as_u64().unwrap_or(0),
                rating["dislikes"].as_u64().unwrap_or(0)
            ),
            t.muted,
        );
        let bw = (w - left - 36.) / 2.;
        for (i, (label, vote)) in [("Like", 1), ("Dislike", -1)].iter().enumerate() {
            let xx = x + left + 24. + i as f32 * (bw + 12.);
            let chosen = rating["myVote"] == *vote;
            ui::label(
                xx,
                y + 265.,
                17,
                bw,
                label,
                if *vote == 1 { 0x20a65aff } else { 0xd83a34ff },
            );
            if ui::outline(
                121 + i as i32,
                Rect::new(xx, y + 291., bw, 34.),
                if chosen { "Remove" } else { label },
                !rating.is_null() && !self.action_busy,
            ) {
                self.post(
                    "vote",
                    &format!("/api/games/{}/rating", encoded(&rating_id)),
                    json!({"vote":if chosen{0}else{*vote}}),
                    &[&rating_key],
                    "Vote saved.",
                    Effect::None,
                );
            }
        }
        let below = y + 60. + image_h + 26.;
        ui::label(x, below, 24, w, "Description", t.fg);
        ui::label(x, below + 38., 19, w, string(&game, "description"), t.muted);
        let sy = below + 120.;
        ui::label(x, sy, 26, w, "Servers", t.fg);
        let server_key = format!("servers:{game_id}");
        if ui::outline(124, Rect::new(x + w - 110., sy, 110., 32.), "Refresh", true) {
            self.invalidate(&server_key);
        }
        let servers = self.data(
            &server_key,
            &format!("/api/games/servers?game={}", encoded(&game_id)),
        );
        let list = rows(&servers, "servers");
        if list.is_empty() {
            ui::panel(Rect::new(x, sy + 48., w, 84.), t);
            ui::label(
                x + 18.,
                sy + 74.,
                19,
                w - 220.,
                if servers.is_null() {
                    "Loading servers…"
                } else {
                    "No active servers. Start a new server."
                },
                t.muted,
            );
            if ui::button(
                125,
                Rect::new(x + w - 188., sy + 70., 168., 38.),
                "Join",
                !busy,
            ) {
                self.commands.push(Command::Play(GameRequest {
                    game: game_id.clone(),
                    server: None,
                }));
            }
            self.resource_status(&server_key, Rect::new(x, sy + 144., 110., 30.), t);
        }
        for (i, server) in list.iter().enumerate() {
            let yy = sy + 48. + i as f32 * 112.;
            ui::panel(Rect::new(x, yy, w, 98.), t);
            let current = server["players"].as_u64().unwrap_or(0);
            let max = server["maxPlayers"].as_u64();
            let count = if let Some(max) = max {
                format!("{current} of {max} players")
            } else {
                format!("{current} players")
            };
            ui::label(x + 18., yy + 15., 19, w - 220., &count, t.fg);
            for (j, p) in rows(server, "members").iter().take(8).enumerate() {
                self.portrait(
                    &json!({"username":p["name"]}),
                    Rect::new(x + 18. + j as f32 * 44., yy + 44., 36., 36.),
                    false,
                );
            }
            if ui::button(
                130 + i as i32,
                Rect::new(x + w - 170., yy + 30., 150., 38.),
                if max.is_some_and(|m| current >= m) {
                    "Join queue"
                } else {
                    "Join"
                },
                !busy,
            ) {
                self.commands.push(Command::Play(GameRequest {
                    game: game_id.clone(),
                    server: server["id"]
                        .as_str()
                        .filter(|s| protocol::uuid(s))
                        .map(str::to_owned),
                }));
            }
        }
        sy - y + 80. + (list.len().max(1) as f32) * 112.
    }
    fn friends(&mut self, x: f32, y: f32, w: f32, t: Theme) -> f32 {
        ui::label(x, y, 32, w, "Friends", t.fg);
        for (i, name) in ["Friends", "Requests", "Find Friends"].iter().enumerate() {
            let r = Rect::new(x + i as f32 * 160., y + 54., 150., 38.);
            if ui::outline(200 + i as i32, r, name, true) {
                self.friend_tab = i as u8;
                self.selected_friend = None;
                self.scroll = 0.;
            }
            if self.friend_tab == i as u8 {
                ui::fill(Rect::new(r.x, r.y + r.h - 2., r.w, 2.), t.fg);
            }
        }
        let mut start = y + 116.;
        let social = self.data("social", "/api/social");
        let requests = self.data("friends", "/api/friends");
        let list = if self.friend_tab == 0 {
            rows(&social, "friends")
        } else if self.friend_tab == 1 {
            rows(&requests, "items")
                .into_iter()
                .filter(|r| r["relationship"] != "friends")
                .collect()
        } else {
            ui::field(
                203,
                Rect::new(x, start, w - 130., 38.),
                &mut self.query,
                0,
                20,
            );
            if ui::button(
                204,
                Rect::new(x + w - 116., start, 116., 38.),
                "Search",
                !self.query.is_empty(),
            ) {
                let key = format!("people:{}", self.query);
                self.invalidate(&key);
                self.fetch(
                    &key,
                    &format!("/api/members?q={}&sort=name", encoded(&self.query)),
                );
            }
            start += 64.;
            let key = format!("people:{}", self.query);
            let data = self
                .resources
                .get(&key)
                .map(|r| r.value.clone())
                .unwrap_or(Value::Null);
            self.resource_status(&key, Rect::new(x, start, 110., 30.), t);
            rows(&data,"members").into_iter().filter(|p|id(p)!=id(&self.user)).map(|p|{let relation=rows(&requests,"items").into_iter().find(|r|id(&r["player"])==id(&p));json!({"player":p,"relationship":relation.as_ref().map(|r|r["relationship"].clone()).unwrap_or(json!("none")),"requestId":relation.map(|r|r["requestId"].clone())})}).collect()
        };
        let cols = ((w + 16.) / 260.).floor().max(1.) as usize;
        let cw = (w - (cols - 1) as f32 * 16.) / cols as f32;
        let mut popup = None;
        ui::input(self.confirmation.is_none() && self.selected_friend.is_none());
        for (i, row) in list.iter().enumerate() {
            let p = &row["player"];
            let me = id(p);
            let xx = x + (i % cols) as f32 * (cw + 16.);
            let yy = start + (i / cols) as f32 * 166.;
            ui::panel(Rect::new(xx, yy, cw, 150.), t);
            self.portrait(p, Rect::new(xx + 14., yy + 17., 72., 72.), false);
            self.presence(string(row, "state"), xx + 77., yy + 80., t);
            ui::label(
                xx + 99.,
                yy + 20.,
                20,
                cw - 134.,
                string(p, "username"),
                t.fg,
            );
            ui::label(
                xx + 99.,
                yy + 64.,
                16,
                cw - 114.,
                match string(row, "state") {
                    "playing" => "In Game",
                    "online" => "Online",
                    _ => "Offline",
                },
                t.muted,
            );
            if ui::hit(Rect::new(xx + 10., yy + 10., cw - 50., 85.)) {
                self.navigate(Page::Profile(me));
            }
            let relationship = string(row, "relationship");
            if self.friend_tab == 0 || relationship == "friends" {
                if ui::outline(
                    210 + i as i32,
                    Rect::new(xx + 14., yy + 104., cw - 28., 32.),
                    "Chat",
                    !row["blocked"].as_bool().unwrap_or(false),
                ) {
                    self.navigate(Page::Chat(me));
                }
                ui::input(self.confirmation.is_none());
                if ui::link(
                    300 + i as i32,
                    Rect::new(xx + cw - 42., yy + 10., 30., 30.),
                    "",
                ) {
                    self.selected_friend = if self.selected_friend == Some(me) {
                        None
                    } else {
                        Some(me)
                    };
                }
                ui::icon(13, Rect::new(xx + cw - 38., yy + 14., 22., 22.), t.fg);
                ui::input(self.confirmation.is_none() && self.selected_friend.is_none());
                if self.selected_friend == Some(me) {
                    popup = Some((me, p.clone(), xx + cw - 190., yy + 44.));
                }
            } else {
                let request_id = row["requestId"].clone();
                let (action, label) = match relationship {
                    "incoming" => ("accept", "Accept"),
                    "outgoing" => ("cancel", "Cancel Request"),
                    _ => ("request", "Add Friend"),
                };
                if ui::outline(
                    400 + i as i32,
                    Rect::new(
                        xx + 14.,
                        yy + 104.,
                        if relationship == "incoming" {
                            (cw - 42.) / 2.
                        } else {
                            cw - 28.
                        },
                        32.,
                    ),
                    label,
                    !self.action_busy,
                ) {
                    self.post(
                        "friend",
                        "/api/friends",
                        json!({"playerId":me,"action":action,"requestId":request_id}),
                        &["friends", "social"],
                        "Friends updated.",
                        Effect::None,
                    );
                }
                if relationship == "incoming"
                    && ui::outline(
                        500 + i as i32,
                        Rect::new(xx + 28. + (cw - 42.) / 2., yy + 104., (cw - 42.) / 2., 32.),
                        "Decline",
                        !self.action_busy,
                    )
                {
                    self.post(
                        "friend",
                        "/api/friends",
                        json!({"playerId":me,"action":"decline","requestId":request_id}),
                        &["friends", "social"],
                        "Request declined.",
                        Effect::None,
                    );
                }
            }
        }
        ui::input(self.confirmation.is_none());
        if let Some((me, p, xx, yy)) = popup {
            let r = Rect::new(xx, yy, 178., 126.);
            ui::panel(r, t);
            if ui::link(601, Rect::new(xx + 4., yy + 4., 170., 36.), "View Profile") {
                self.navigate(Page::Profile(me));
                self.selected_friend = None;
            }
            if ui::link(602, Rect::new(xx + 4., yy + 44., 170., 36.), "Inventory") {
                self.navigate(Page::Inventory(me));
                self.selected_friend = None;
            }
            if ui::link(603, Rect::new(xx + 4., yy + 84., 170., 36.), "") {
                self.confirmation = Some(Confirm {
                    method: Method::POST,
                    title: "Remove friend?".into(),
                    message: format!("Remove {} from your friends?", string(&p, "username")),
                    path: "/api/friends".into(),
                    body: json!({"playerId":me,"action":"remove"}),
                    refresh: vec!["friends".into(), "social".into()],
                });
                self.selected_friend = None;
            }
            ui::label(xx + 38., yy + 92., 18, 130., "Unfriend", 0xd62828ff);
        }
        if list.is_empty() {
            ui::label(
                x,
                start + 28.,
                20,
                w,
                match self.friend_tab {
                    0 => "You have no friends yet.",
                    1 => "You have no pending requests.",
                    _ => "Search for a player by name.",
                },
                t.muted,
            );
        }
        if self.friend_tab < 2 {
            self.resource_status(
                if self.friend_tab == 0 {
                    "social"
                } else {
                    "friends"
                },
                Rect::new(
                    x,
                    start + list.len().div_ceil(cols) as f32 * 166. + 20.,
                    110.,
                    30.,
                ),
                t,
            );
        }
        start - y + list.len().max(1).div_ceil(cols) as f32 * 166. + 60.
    }
    fn profile(&mut self, person: u64, x: f32, y: f32, w: f32, t: Theme) -> f32 {
        let key = format!("profile:{person}");
        let data = self.data(&key, &format!("/api/users/{person}"));
        let p = &data["player"];
        ui::label(
            x,
            y,
            32,
            w,
            if p.is_null() {
                "Profile"
            } else {
                string(p, "username")
            },
            t.fg,
        );
        self.resource_status(&key, Rect::new(x, y + 60., 110., 30.), t);
        if p.is_null() {
            return 540.;
        }
        self.portrait(p, Rect::new(x, y + 62., 180., 180.), true);
        ui::label(x + 208., y + 74., 27, w - 208., string(p, "username"), t.fg);
        ui::label(
            x + 208.,
            y + 118.,
            18,
            w - 208.,
            &format!("Player #{}", id(p)),
            t.muted,
        );
        let stats = &data["gameplayStats"];
        let summary = format!(
            "Friends: {}     Visits: {}     KOs: {}     Wipeouts: {}",
            stats["friends"].as_u64().unwrap_or(0),
            stats["plays"].as_u64().unwrap_or(0),
            stats["kos"].as_u64().unwrap_or(0),
            stats["wipeouts"].as_u64().unwrap_or(0)
        );
        ui::label(x + 208., y + 162., 18, w - 208., &summary, t.fg);
        if ui::outline(
            620,
            Rect::new(x + 208., y + 209., 150., 36.),
            "Inventory",
            true,
        ) {
            self.navigate(Page::Inventory(person));
        }
        if person == id(&self.user) {
            if ui::outline(
                621,
                Rect::new(x + 374., y + 209., 150., 36.),
                "Edit Profile",
                true,
            ) {
                self.navigate(Page::Settings);
            }
        } else {
            let relation = self.data(
                &format!("relation:{person}"),
                &format!("/api/friends?playerId={person}"),
            );
            let relationship = string(&relation, "relationship");
            let label = match relationship {
                "friends" => "Chat",
                "incoming" => "Accept Request",
                "outgoing" => "Request Sent",
                _ => "Add Friend",
            };
            if ui::outline(
                622,
                Rect::new(x + 374., y + 209., 170., 36.),
                label,
                !self.action_busy && relationship != "outgoing" && !relation.is_null(),
            ) {
                if relationship == "friends" {
                    self.navigate(Page::Chat(person));
                } else {
                    let relation_key = format!("relation:{person}");
                    self.post("friend","/api/friends",json!({"playerId":person,"action":if relationship=="incoming"{"accept"}else{"request"},"requestId":relation["requestId"]}),&[&relation_key,"friends","social"],"Friend request updated.",Effect::None);
                }
            }
        }
        for (i, name) in ["About", "Creations"].iter().enumerate() {
            if ui::outline(
                624 + i as i32,
                Rect::new(x + i as f32 * 150., y + 280., 140., 38.),
                name,
                true,
            ) {
                self.tab = i as u8;
            }
            if self.tab == i as u8 {
                ui::fill(Rect::new(x + i as f32 * 150., y + 316., 140., 2.), t.fg);
            }
        }
        if self.tab == 0 {
            ui::label(x, y + 348., 25, w, "About", t.fg);
            ui::label(
                x,
                y + 388.,
                19,
                w,
                if string(p, "bio").is_empty() {
                    "No description yet."
                } else {
                    string(p, "bio")
                },
                t.muted,
            );
            ui::label(x, y + 540., 25, w, "Badges", t.fg);
            for (i, badge) in rows(p, "badges").iter().enumerate() {
                let label = badge
                    .as_str()
                    .or_else(|| badge["name"].as_str())
                    .unwrap_or("Badge");
                ui::outline(
                    630 + i as i32,
                    Rect::new(x + i as f32 * 170., y + 584., 159., 40.),
                    label,
                    false,
                );
            }
            680.
        } else {
            let games = rows(
                &self.data(
                    &format!("creations:{person}"),
                    &format!("/api/community-games?creator={person}"),
                ),
                "games",
            );
            let cols = ((w + 16.) / 200.).floor().max(1.) as usize;
            let cw = (w - (cols - 1) as f32 * 16.) / cols as f32;
            for (i, g) in games.iter().enumerate() {
                if self.card(
                    g,
                    Rect::new(
                        x + (i % cols) as f32 * (cw + 16.),
                        y + 350. + (i / cols) as f32 * (cw + 104.),
                        cw,
                        cw + 84.,
                    ),
                    t,
                ) {
                    self.navigate(Page::Game(string(g, "gameId").into()));
                }
            }
            if games.is_empty() {
                ui::label(x, y + 370., 20, w, "No published games yet.", t.muted);
            }
            400. + games.len().div_ceil(cols) as f32 * (cw + 104.)
        }
    }
    fn categories(&mut self, x: f32, y: f32, w: f32, t: Theme, avatar: bool) {
        let labels = if avatar {
            vec![
                ("Body", "body"),
                ("Shirts", "shirt"),
                ("Pants", "pants"),
                ("Accessories", "accessory"),
                ("T-Shirts", "tshirt"),
                ("Characters", "package"),
            ]
        } else {
            vec![
                ("All Items", "all"),
                ("Accessories", "accessory"),
                ("Shirts", "shirt"),
                ("Pants", "pants"),
                ("T-Shirts", "tshirt"),
                ("Characters", "package"),
            ]
        };
        let step = w / labels.len() as f32;
        for (i, (name, key)) in labels.into_iter().enumerate() {
            let r = Rect::new(x + i as f32 * step, y, step - 6., 36.);
            if ui::outline(650 + i as i32, r, name, true) {
                self.category = key.into();
            }
            if self.category == key {
                ui::fill(Rect::new(r.x, r.y + 34., r.w, 2.), t.fg);
            }
        }
    }
    fn catalog(&mut self, x: f32, y: f32, w: f32, t: Theme, equipment: bool) -> f32 {
        ui::label(x, y, 32, w, "Catalog", t.fg);
        self.categories(x, y + 52., w, t, false);
        let builtin = self.data("catalog", "/api/catalog");
        let creations = self.data("items", "/api/catalog/creations");
        let owned = rows(&builtin, "owned");
        let equipped = rows(&builtin, "equipped");
        let mut items = rows(&creations, "items");
        items.reverse();
        items.extend(rows(&builtin, "items").into_iter().map(|mut v| {
            v["kind"] = json!("accessory");
            v
        }));
        items.retain(|v| {
            (self.category == "all" || string(v, "kind") == self.category)
                && (!equipment || owned.contains(&v["id"]))
        });
        let cols = ((w + 16.) / 185.).floor().max(1.) as usize;
        let cw = (w - (cols - 1) as f32 * 16.) / cols as f32;
        let ch = cw + 126.;
        for (i, item) in items.iter().enumerate() {
            let xx = x + (i % cols) as f32 * (cw + 16.);
            let yy = y + 116. + (i / cols) as f32 * (ch + 20.);
            ui::panel(Rect::new(xx, yy, cw, ch), t);
            if let Some(file) = self
                .images
                .item(string(item, "id"), string(item, "updatedAt"))
            {
                ui::image(
                    &file,
                    Rect::new(xx + 6., yy + 6., cw - 12., cw - 12.),
                    0xffffffff,
                    false,
                );
            }
            ui::label(
                xx + 10.,
                yy + cw + 2.,
                18,
                cw - 20.,
                string(item, "name"),
                t.fg,
            );
            let price = item["price"].as_u64().unwrap_or(0);
            let have = owned.contains(&item["id"]);
            let wearing = equipped.contains(&item["id"]);
            ui::label(
                xx + 10.,
                yy + ch - 76.,
                16,
                cw - 20.,
                &if have {
                    "Owned".into()
                } else if price == 0 {
                    "Free".into()
                } else {
                    format!("B$ {price}")
                },
                t.muted,
            );
            if ui::outline(
                700 + i as i32,
                Rect::new(xx + 10., yy + ch - 44., cw - 20., 32.),
                if have {
                    if wearing { "Remove" } else { "Wear" }
                } else {
                    if price == 0 { "Get" } else { "Buy" }
                },
                !self.action_busy && !builtin.is_null(),
            ) {
                if have {
                    self.post(
                        "equip",
                        "/api/avatar/equip",
                        json!({"itemId":item["id"],"equipped":!wearing}),
                        &["catalog"],
                        "Avatar updated.",
                        Effect::Refresh,
                    );
                } else {
                    self.confirmation = Some(Confirm {
                        method: Method::POST,
                        title: if price == 0 { "Get Item" } else { "Buy Item" }.into(),
                        message: format!(
                            "Get {} for {}?",
                            string(item, "name"),
                            if price == 0 {
                                "Free".into()
                            } else {
                                format!("B$ {price}")
                            }
                        ),
                        path: "/api/catalog/buy".into(),
                        body: json!({"itemId":item["id"]}),
                        refresh: vec!["catalog".into()],
                    });
                }
            }
        }
        if items.is_empty() {
            ui::label(
                x,
                y + 150.,
                20,
                w,
                "There are no items in this category.",
                t.muted,
            );
        }
        self.resource_status(
            "catalog",
            Rect::new(
                x,
                y + 110. + items.len().div_ceil(cols) as f32 * (ch + 20.),
                110.,
                30.,
            ),
            t,
        );
        self.resource_status(
            "items",
            Rect::new(
                x + 125.,
                y + 110. + items.len().div_ceil(cols) as f32 * (ch + 20.),
                110.,
                30.,
            ),
            t,
        );
        170. + items.len().div_ceil(cols) as f32 * (ch + 20.)
    }
    fn inventory(&mut self, person: u64, x: f32, y: f32, w: f32, t: Theme) -> f32 {
        let key = format!("inventory:{person}:{}", self.category);
        let data = self.data(
            &key,
            &format!(
                "/api/inventory?playerId={person}&category={}",
                encoded(&self.category)
            ),
        );
        let title = if data["self"] == true {
            "My Inventory".into()
        } else {
            format!("{}'s Inventory", string(&data["player"], "username"))
        };
        ui::label(x, y, 32, w, &title, t.fg);
        self.categories(x, y + 52., w, t, false);
        let items = rows(&data, "items");
        let cols = ((w + 16.) / 185.).floor().max(1.) as usize;
        let cw = (w - (cols - 1) as f32 * 16.) / cols as f32;
        let ch = cw + 88.;
        for (i, item) in items.iter().enumerate() {
            let xx = x + (i % cols) as f32 * (cw + 16.);
            let yy = y + 116. + (i / cols) as f32 * (ch + 20.);
            ui::panel(Rect::new(xx, yy, cw, ch), t);
            if let Some(file) = self
                .images
                .item(string(item, "id"), &self.revision.to_string())
            {
                ui::image(
                    &file,
                    Rect::new(xx + 6., yy + 6., cw - 12., cw - 12.),
                    0xffffffff,
                    false,
                );
            }
            ui::label(
                xx + 10.,
                yy + cw + 2.,
                18,
                cw - 20.,
                string(item, "name"),
                t.fg,
            );
            ui::label(
                xx + 10.,
                yy + ch - 32.,
                16,
                cw - 20.,
                if item["equipped"] == true {
                    "Equipped"
                } else {
                    string(item, "kind")
                },
                t.muted,
            );
        }
        let by = y + 124. + items.len().div_ceil(cols) as f32 * (ch + 20.);
        if let Some(cursor) = data["nextCursor"].as_str() {
            let next_key = format!("{key}:next");
            let pending = self.resources.get(&next_key).is_some_and(|r| r.pending);
            if ui::outline(
                760,
                Rect::new(x, by, 180., 36.),
                if pending { "Loading…" } else { "Load more" },
                !self.action_busy && !pending,
            ) {
                self.invalidate(&next_key);
                self.fetch(
                    &next_key,
                    &format!(
                        "/api/inventory?playerId={person}&category={}&after={}",
                        encoded(&self.category),
                        encoded(cursor)
                    ),
                );
            }
            self.resource_status(&next_key, Rect::new(x + 196., by, 110., 30.), t);
        }
        if items.is_empty() {
            ui::label(
                x,
                y + 150.,
                20,
                w,
                "No items in this inventory category.",
                t.muted,
            );
        }
        self.resource_status(&key, Rect::new(x, by + 46., 110., 30.), t);
        by - y + 100.
    }
    fn avatar(&mut self, x: f32, y: f32, w: f32, t: Theme) -> f32 {
        self.preview.draft = None;
        ui::label(x, y, 32, w, "Avatar", t.fg);
        let preview = Rect::new(x, y + 60., (w * 0.38).min(340.), 400.);
        ui::panel(preview, t);
        let xx = preview.x + preview.w + 24.;
        let ww = w - preview.w - 24.;
        if !self.avatar_loaded {
            self.colors = self.user["data"]["bodyColors"].clone();
            let defaults = [
                "#f5cd30", "#0d69ac", "#f5cd30", "#f5cd30", "#4b974b", "#4b974b",
            ];
            for (i, key) in [
                "head", "torso", "rightarm", "leftarm", "rightleg", "leftleg",
            ]
            .iter()
            .enumerate()
            {
                if !self.colors[*key].is_string() {
                    self.colors[*key] = json!(defaults[i]);
                }
            }
            self.face = self.user["data"]["face"].as_str().unwrap_or("Smile").into();
            self.avatar_loaded = true;
        }
        self.preview.face_override = if matches!(self.face.as_str(), "Smile" | "Frown") {
            None
        } else {
            self.images.get(
                &format!("/api/faces/{}/image", encoded(&self.face)),
                &self.revision.to_string(),
            )
        };
        let view = Rect::new(
            preview.x + 1.,
            preview.y + 1.,
            preview.w - 2.,
            preview.h - 2.,
        );
        if self.preview.three_d {
            if let Err(error) = self.preview.draw(
                &self.assets,
                &mut self.appearances,
                &self.user,
                &self.colors,
                &self.face,
                self.revision,
                view,
                t,
                &self.frame,
            ) {
                self.error = error.to_string();
            }
        } else {
            let p = self.self_player();
            let rev = format!(
                "{}:{}:{}",
                self.revision, self.user["data"]["equippedItems"], self.user["data"]["bodyColors"]
            );
            if let Some(file) = self.images.portrait(string(&p, "username"), &rev, true) {
                ui::image(&file, view, 0xffffffff, false);
            }
        }
        if ui::outline(
            778,
            Rect::new(preview.x + 12., preview.y + preview.h - 42., 76., 30.),
            if self.preview.three_d { "2D" } else { "3D" },
            true,
        ) {
            self.preview.three_d = !self.preview.three_d;
        }
        if self.category == "all" {
            self.category = "body".into();
        }
        self.categories(xx, y + 62., ww, t, true);
        if self.category == "body" {
            let parts = [
                ("Head", "head"),
                ("Torso", "torso"),
                ("Right Arm", "rightarm"),
                ("Left Arm", "leftarm"),
                ("Right Leg", "rightleg"),
                ("Left Leg", "leftleg"),
            ];
            for (i, (name, key)) in parts.iter().enumerate() {
                let col = i % 2;
                let row = i / 2;
                let r = Rect::new(
                    xx + col as f32 * (ww / 2.),
                    y + 126. + row as f32 * 48.,
                    ww / 2. - 10.,
                    36.,
                );
                if ui::outline(780 + i as i32, r, name, true) {
                    self.color_part = i;
                }
                if self.color_part == i {
                    ui::fill(Rect::new(r.x, r.y + 34., r.w, 2.), t.fg);
                }
                if let Some(c) = self.colors[*key].as_str() {
                    ui::fill(
                        Rect::new(r.x + r.w - 23., r.y + 10., 15., 15.),
                        crate::map::parse_color(c, 1.),
                    );
                }
            }
            let colors = [
                "#f5cd30", "#c4281c", "#0d69ac", "#4b974b", "#da8541", "#7b2e8d", "#ff98dc",
                "#7c5c46", "#f2f3f3", "#a3a2a5", "#1b2a35",
            ];
            for (i, color) in colors.iter().enumerate() {
                let r = Rect::new(
                    xx + (i % 6) as f32 * 48.,
                    y + 290. + (i / 6) as f32 * 48.,
                    38.,
                    38.,
                );
                ui::fill(r, crate::map::parse_color(color, 1.));
                if ui::hit(r) {
                    self.colors[parts[self.color_part].1] = json!(color);
                }
            }
            let faces = self.data("faces", "/api/faces");
            let mut list = vec![
                json!({"id":"Smile","name":"Smile"}),
                json!({"id":"Frown","name":"Frown"}),
            ];
            list.extend(rows(&faces, "faces"));
            ui::label(xx, y + 410., 21, ww, "Face", t.fg);
            for (i, face) in list.iter().take(18).enumerate() {
                if ui::outline(
                    800 + i as i32,
                    Rect::new(
                        xx + (i % 3) as f32 * (ww / 3.),
                        y + 445. + (i / 3) as f32 * 42.,
                        ww / 3. - 8.,
                        34.,
                    ),
                    string(face, "name"),
                    true,
                ) {
                    self.face = string(face, "id").into();
                }
            }
            if ui::button(
                820,
                Rect::new(
                    xx,
                    y + 445. + list.len().min(18).div_ceil(3) as f32 * 42. + 16.,
                    180.,
                    40.,
                ),
                "Save Avatar",
                !self.action_busy,
            ) {
                self.post(
                    "avatar",
                    "/api/avatar",
                    json!({"colors":self.colors,"face":self.face}),
                    &[],
                    "Avatar saved.",
                    Effect::Refresh,
                );
            }
            540. + list.len().min(18).div_ceil(3) as f32 * 42.
        } else {
            let data = self.data("catalog", "/api/catalog");
            let creations = self.data("items", "/api/catalog/creations");
            let owned = rows(&data, "owned");
            let equipped = rows(&data, "equipped");
            let mut items = rows(&data, "items")
                .into_iter()
                .map(|mut v| {
                    v["kind"] = json!("accessory");
                    v
                })
                .collect::<Vec<_>>();
            items.extend(rows(&creations, "items"));
            items.retain(|v| string(v, "kind") == self.category && owned.contains(&v["id"]));
            let cols = (ww / 150.).floor().max(1.) as usize;
            let cw = (ww - (cols - 1) as f32 * 12.) / cols as f32;
            for (i, item) in items.iter().enumerate() {
                let ix = xx + (i % cols) as f32 * (cw + 12.);
                let iy = y + 126. + (i / cols) as f32 * (cw + 100.);
                ui::panel(Rect::new(ix, iy, cw, cw + 84.), t);
                if let Some(file) = self
                    .images
                    .item(string(item, "id"), string(item, "updatedAt"))
                {
                    ui::image(
                        &file,
                        Rect::new(ix + 4., iy + 4., cw - 8., cw - 8.),
                        0xffffffff,
                        false,
                    );
                }
                ui::label(ix + 8., iy + cw, 17, cw - 16., string(item, "name"), t.fg);
                let wearing = equipped.contains(&item["id"]);
                if ui::outline(
                    830 + i as i32,
                    Rect::new(ix + 8., iy + cw + 46., cw - 16., 30.),
                    if wearing { "Remove" } else { "Wear" },
                    !self.action_busy,
                ) {
                    self.post(
                        "equip",
                        "/api/avatar/equip",
                        json!({"itemId":item["id"],"equipped":!wearing}),
                        &["catalog"],
                        "Avatar updated.",
                        Effect::Refresh,
                    );
                }
            }
            if items.is_empty() {
                ui::label(
                    xx,
                    y + 150.,
                    19,
                    ww,
                    "You do not own any items in this category.",
                    t.muted,
                );
                if ui::outline(
                    860,
                    Rect::new(xx, y + 224., 160., 36.),
                    "Open Catalog",
                    true,
                ) {
                    self.navigate(Page::Catalog);
                }
            }
            (160. + items.len().div_ceil(cols) as f32 * (cw + 100.)).max(500.)
        }
    }
    fn settings(&mut self, x: f32, y: f32, w: f32, t: Theme) -> f32 {
        ui::label(x, y, 32, w, "Settings", t.fg);
        for (i, name) in ["Account Info", "Security", "Discord", "Terms"]
            .iter()
            .enumerate()
        {
            let r = Rect::new(x + i as f32 * 155., y + 52., 145., 38.);
            if ui::outline(880 + i as i32, r, name, true) {
                self.tab = i as u8;
                self.password.zeroize();
                self.factor.zeroize();
            }
            if self.tab == i as u8 {
                ui::fill(Rect::new(r.x, r.y + 36., r.w, 2.), t.fg);
            }
        }
        let yy = y + 124.;
        let fw = w.min(640.);
        match self.tab {
            0 => {
                if !self.bio_loaded {
                    self.bio = self.user["data"]["bio"].as_str().unwrap_or("").into();
                    self.bio_loaded = true;
                }
                ui::label(x, yy, 24, fw, "Personal Description", t.fg);
                ui::field(890, Rect::new(x, yy + 38., fw, 128.), &mut self.bio, 2, 500);
                ui::label(
                    x,
                    yy + 178.,
                    16,
                    fw,
                    &format!("{} / 500", self.bio.chars().count()),
                    t.muted,
                );
                if ui::button(
                    891,
                    Rect::new(x + fw - 140., yy + 174., 140., 36.),
                    "Save",
                    !self.action_busy,
                ) {
                    let profile_key = format!("profile:{}", id(&self.user));
                    self.post(
                        "bio",
                        "/api/account/bio",
                        json!({"bio":self.bio}),
                        &[&profile_key],
                        "Description saved.",
                        Effect::Refresh,
                    );
                }
                let email = self.data("email", "/api/account/email");
                ui::label(x, yy + 250., 24, fw, "Email Address", t.fg);
                ui::label(
                    x,
                    yy + 290.,
                    18,
                    fw,
                    &format!(
                        "{}{}",
                        email["email"].as_str().unwrap_or("No email linked"),
                        if email["verified"] == true {
                            " — Verified"
                        } else {
                            ""
                        }
                    ),
                    t.muted,
                );
                ui::label(x, yy + 334., 18, fw, "New email", t.fg);
                ui::field(
                    892,
                    Rect::new(x, yy + 362., fw, 38.),
                    &mut self.email,
                    0,
                    254,
                );
                ui::label(x, yy + 420., 18, fw, "Current password", t.fg);
                ui::field(
                    893,
                    Rect::new(x, yy + 448., fw, 38.),
                    &mut self.password,
                    1,
                    128,
                );
                ui::label(
                    x,
                    yy + 504.,
                    18,
                    fw,
                    "Authenticator or recovery code (if enabled)",
                    t.fg,
                );
                ui::field(
                    894,
                    Rect::new(x, yy + 532., fw, 38.),
                    &mut self.factor,
                    0,
                    64,
                );
                if ui::button(
                    895,
                    Rect::new(x, yy + 590., 200., 38.),
                    "Send verification",
                    !self.action_busy && !self.email.is_empty() && !self.password.is_empty(),
                ) {
                    let body = json!({"email":self.email,"password":self.password,"twoFactorCode":self.factor});
                    self.password.zeroize();
                    self.factor.zeroize();
                    self.post(
                        "email-send",
                        "/api/account/email/send",
                        body,
                        &["email"],
                        "Verification email sent.",
                        Effect::EmailSent,
                    );
                }
                ui::label(x, yy + 658., 18, fw, "8-digit code from your email", t.fg);
                ui::field(
                    896,
                    Rect::new(x, yy + 686., 260., 38.),
                    &mut self.code,
                    0,
                    8,
                );
                if ui::outline(
                    897,
                    Rect::new(x + 280., yy + 686., 160., 38.),
                    "Verify",
                    !self.action_busy && self.code.len() == 8,
                ) {
                    self.post(
                        "email-verify",
                        "/api/account/email/verify",
                        json!({"code":self.code}),
                        &["email", "security"],
                        "Email verified.",
                        Effect::Refresh,
                    );
                    self.code.zeroize();
                }
                self.resource_status("email", Rect::new(x, yy + 744., 110., 30.), t);
                920.
            }
            1 => {
                let security = self.data("security", "/api/account/security");
                let active = security["twoFactorEnabled"] == true;
                ui::label(x, yy, 25, fw, "Two-Step Verification", t.fg);
                ui::label(
                    x,
                    yy + 44.,
                    19,
                    fw,
                    if active {
                        "Authenticator enabled."
                    } else {
                        "Add an authenticator after verifying your email."
                    },
                    t.muted,
                );
                ui::label(x, yy + 100., 18, fw, "Current password", t.fg);
                ui::field(
                    900,
                    Rect::new(x, yy + 130., fw, 40.),
                    &mut self.password,
                    1,
                    128,
                );
                if !active && self.secret.is_empty() {
                    if ui::button(
                        901,
                        Rect::new(x, yy + 196., 220., 40.),
                        "Set up authenticator",
                        !self.action_busy && !self.password.is_empty(),
                    ) {
                        let body = json!({"password":self.password});
                        self.post(
                            "security-setup",
                            "/api/account/security/setup",
                            body,
                            &[],
                            "Add this key to your authenticator.",
                            Effect::SecuritySetup,
                        );
                    }
                }
                let mut cy = yy + 200.;
                if !self.secret.is_empty() {
                    ui::label(
                        x,
                        cy,
                        19,
                        fw,
                        "Enter this setup key in your authenticator:",
                        t.fg,
                    );
                    ui::field(
                        902,
                        Rect::new(x, cy + 36., fw, 40.),
                        &mut self.secret,
                        0,
                        128,
                    );
                    cy += 108.;
                }
                if active || !self.secret.is_empty() {
                    ui::label(x, cy, 18, fw, "Authenticator or unused recovery code", t.fg);
                    ui::field(
                        903,
                        Rect::new(x, cy + 30., fw, 40.),
                        &mut self.factor,
                        0,
                        64,
                    );
                    if ui::button(
                        904,
                        Rect::new(x, cy + 94., 220., 40.),
                        if active {
                            "Disable authenticator"
                        } else {
                            "Enable authenticator"
                        },
                        !self.action_busy && !self.password.is_empty() && !self.factor.is_empty(),
                    ) {
                        let body = json!({"password":self.password,"code":self.factor});
                        self.password.zeroize();
                        self.factor.zeroize();
                        self.post(
                            "security-save",
                            if active {
                                "/api/account/security/disable"
                            } else {
                                "/api/account/security/enable"
                            },
                            body,
                            &["security"],
                            if active {
                                "Authenticator disabled."
                            } else {
                                "Save your recovery codes somewhere safe."
                            },
                            Effect::SecurityCodes,
                        );
                    }
                }
                let codes_y = cy + 170.;
                for (i, code) in self.recovery.iter_mut().enumerate() {
                    ui::field(
                        910 + i as i32,
                        Rect::new(x, codes_y + i as f32 * 42., fw, 36.),
                        code,
                        0,
                        64,
                    );
                }
                self.resource_status("security", Rect::new(x, cy + 140., 110., 30.), t);
                (codes_y - y + 70. + self.recovery.len() as f32 * 42.).max(650.)
            }
            2 => {
                let discord = self.data("discord", "/api/account/discord");
                let linked = discord["discordLinked"] == true;
                ui::label(x, yy, 25, fw, "Discord", t.fg);
                ui::label(
                    x,
                    yy + 44.,
                    19,
                    fw,
                    if linked {
                        "Discord is linked to your EpikBlox account."
                    } else {
                        "Link your Discord account to play games."
                    },
                    t.muted,
                );
                if ui::outline(
                    930,
                    Rect::new(x + fw - 120., yy, 120., 34.),
                    "Refresh",
                    true,
                ) {
                    self.invalidate("discord");
                    self.commands.push(Command::RefreshUser);
                }
                if !linked {
                    ui::label(
                        x,
                        yy + 112.,
                        18,
                        fw,
                        "Discord linking currently finishes on the EpikBlox account page in your browser. Sign in there with this account, link Discord, then return and press Refresh.",
                        t.muted,
                    );
                    if ui::button(
                        933,
                        Rect::new(x, yy + 216., 260., 40.),
                        "Open Discord settings",
                        !self.action_busy,
                    ) {
                        ui::open(&format!("{}/account#discord-settings", protocol::SITE));
                        self.status =
                            "After linking Discord, return here and press Refresh.".into();
                    }
                    self.resource_status("discord", Rect::new(x, yy + 278., 110., 30.), t);
                    return 480.;
                }
                ui::label(x, yy + 116., 18, fw, "Current EpikBlox password", t.fg);
                ui::field(
                    931,
                    Rect::new(x, yy + 146., fw, 40.),
                    &mut self.password,
                    1,
                    128,
                );
                ui::label(
                    x,
                    yy + 206.,
                    18,
                    fw,
                    "Authenticator or recovery code (if enabled)",
                    t.fg,
                );
                ui::field(
                    932,
                    Rect::new(x, yy + 236., fw, 40.),
                    &mut self.factor,
                    0,
                    64,
                );
                if ui::button(
                    933,
                    Rect::new(x, yy + 302., 230., 40.),
                    "Disconnect Discord",
                    !self.action_busy && !self.password.is_empty(),
                ) {
                    let body = json!({"password":self.password,"code":self.factor});
                    self.password.zeroize();
                    self.factor.zeroize();
                    self.post(
                        "discord",
                        "/api/account/discord/unlink",
                        body,
                        &["discord"],
                        "Discord updated.",
                        Effect::Discord,
                    );
                }
                self.resource_status("discord", Rect::new(x, yy + 370., 110., 30.), t);
                590.
            }
            _ => {
                let policy = self.data("policy", "/api/policy");
                ui::label(x, yy, 25, fw, "Community Agreement", t.fg);
                ui::label(
                    x,
                    yy + 44.,
                    19,
                    fw,
                    if policy["accepted"] == true {
                        "You have agreed to the current Terms of Service."
                    } else {
                        "Review the Terms of Service and Privacy Policy to continue."
                    },
                    t.muted,
                );
                if ui::outline(
                    940,
                    Rect::new(x, yy + 110., 220., 40.),
                    "Terms of Service",
                    true,
                ) {
                    self.navigate(Page::Legal(true));
                }
                if ui::outline(
                    941,
                    Rect::new(x + 240., yy + 110., 220., 40.),
                    "Privacy Policy",
                    true,
                ) {
                    self.navigate(Page::Legal(false));
                }
                if policy["accepted"] != true {
                    if ui::outline(
                        942,
                        Rect::new(x, yy + 196., fw, 42.),
                        if self.policy_age {
                            "[x] I meet the age requirements in the Terms."
                        } else {
                            "[ ] I meet the age requirements in the Terms."
                        },
                        true,
                    ) {
                        self.policy_age = !self.policy_age;
                    }
                    if ui::outline(
                        943,
                        Rect::new(x, yy + 254., fw, 42.),
                        if self.policy_agree {
                            "[x] I agree to the Terms of Service."
                        } else {
                            "[ ] I agree to the Terms of Service."
                        },
                        true,
                    ) {
                        self.policy_agree = !self.policy_agree;
                    }
                    if ui::button(
                        944,
                        Rect::new(x, yy + 324., 220., 40.),
                        "Agree and Continue",
                        self.policy_age && self.policy_agree && !self.action_busy,
                    ) {
                        self.post(
                            "policy",
                            "/api/policy",
                            json!({"version":policy["version"],"agree":true,"eligible":true}),
                            &["policy"],
                            "Agreement saved.",
                            Effect::Refresh,
                        );
                    }
                }
                self.resource_status("policy", Rect::new(x, yy + 390., 110., 30.), t);
                600.
            }
        }
    }
    fn conversation(&mut self, person: u64, x: f32, y: f32, w: f32, t: Theme, f: &Frame) -> f32 {
        let social = self.data("social", "/api/social");
        let friends = rows(&social, "friends");
        if person == 0 {
            ui::label(x, y, 32, w, "Chat", t.fg);
            for (i, row) in friends.iter().enumerate() {
                let p = &row["player"];
                let yy = y + 64. + i as f32 * 82.;
                ui::panel(Rect::new(x, yy, w, 72.), t);
                self.portrait(p, Rect::new(x + 12., yy + 10., 52., 52.), false);
                ui::label(x + 82., yy + 14., 20, w - 180., string(p, "username"), t.fg);
                let unread = row["unreadCount"].as_u64().unwrap_or(0);
                ui::label(
                    x + 82.,
                    yy + 42.,
                    16,
                    w - 180.,
                    &if unread > 0 {
                        format!("{unread} unread")
                    } else {
                        string(row, "state").into()
                    },
                    t.muted,
                );
                if ui::hit(Rect::new(x, yy, w, 72.)) {
                    self.navigate(Page::Chat(id(p)));
                }
            }
            if friends.is_empty() {
                ui::label(
                    x,
                    y + 90.,
                    19,
                    w,
                    "Add a friend to start a conversation.",
                    t.muted,
                );
            }
            return 100. + friends.len() as f32 * 82.;
        }
        let friend = friends.iter().find(|r| id(&r["player"]) == person);
        let name = friend
            .map(|r| string(&r["player"], "username"))
            .unwrap_or("Friend");
        ui::label(x, y, 32, w - 180., name, t.fg);
        if ui::outline(
            950,
            Rect::new(x + w - 160., y, 160., 36.),
            "All conversations",
            true,
        ) {
            self.navigate(Page::Chat(0));
        }
        let key = format!("chat:{person}");
        if self.chat_at.elapsed() > Duration::from_secs(3) {
            self.chat_at = Instant::now();
            self.invalidate(&key);
        }
        let data = self.data(&key, &format!("/api/chat?playerId={person}"));
        let messages = rows(&data, "messages");
        let me = id(&self.user);
        let mut cy = y + 66.;
        if data["hasMore"] == true
            && ui::outline(951, Rect::new(x, cy, 180., 32.), "Older messages", true)
        {
            if let Some(first) = messages.first().and_then(|v| v["sequence"].as_u64()) {
                let older_key = format!("older:{person}:{first}");
                self.fetch(
                    &older_key,
                    &format!("/api/chat?playerId={person}&before={first}"),
                );
            }
        }
        cy += 46.;
        let mut newest = 0;
        for message in &messages {
            let own = message["senderId"] == me;
            let height = ui::text_height(18., w * 0.85 - 24., string(message, "text")) + 44.;
            let r = Rect::new(x + if own { w * 0.15 } else { 0. }, cy, w * 0.85, height);
            ui::panel(r, t);
            ui::label(
                r.x + 12.,
                r.y + 8.,
                15,
                r.w - 24.,
                if own {
                    string(&self.user, "username")
                } else {
                    name
                },
                t.muted,
            );
            ui::label(
                r.x + 12.,
                r.y + 30.,
                18,
                r.w - 24.,
                string(message, "text"),
                t.fg,
            );
            cy += height + 12.;
            newest = newest.max(message["sequence"].as_u64().unwrap_or(0));
        }
        if newest > self.chat_sequence && !self.action_busy {
            self.chat_sequence = newest;
            let api = self.api.clone();
            std::thread::spawn(move || {
                let _ = api.json(
                    Method::POST,
                    "/api/chat/read",
                    Some(&json!({"playerId":person,"sequence":newest})),
                );
            });
            self.invalidate("social");
        }
        if friend.is_some_and(|r| r["blocked"] == true) {
            ui::label(x, cy + 14., 19, w, "This conversation is blocked.", t.muted);
        } else {
            let active = ui::field(
                952,
                Rect::new(x, cy + 10., w - 122., 44.),
                &mut self.chat_draft,
                0,
                500,
            );
            let submit =
                ui::button(
                    953,
                    Rect::new(x + w - 108., cy + 10., 108., 44.),
                    "Send",
                    !self.action_busy && !self.chat_draft.trim().is_empty(),
                ) || (active && f.pressed & (1 << 2) != 0 && !self.chat_draft.trim().is_empty());
            if submit && !self.action_busy {
                self.post("message","/api/chat/send",json!({"playerId":person,"text":self.chat_draft,"clientId":uuid::Uuid::new_v4().to_string()}),&["social"],"",Effect::ChatSent(person));
            }
        }
        if ui::outline(
            954,
            Rect::new(x, cy + 78., 180., 34.),
            if friend.is_some_and(|r| r["blockedByMe"] == true) {
                "Unblock"
            } else {
                "Block"
            },
            !self.action_busy,
        ) {
            self.confirmation = Some(Confirm {
                method: Method::POST,
                title: "Chat block setting".into(),
                message: format!("Change your chat block setting for {name}?"),
                path: "/api/chat/block".into(),
                body: json!({"playerId":person,"blocked":!friend.is_some_and(|r|r["blockedByMe"]==true)}),
                refresh: vec!["social".into(), key.clone()],
            });
        }
        self.resource_status(&key, Rect::new(x + 200., cy + 78., 110., 30.), t);
        cy - y + 150.
    }
    fn login_page(&mut self, x: f32, y: f32, w: f32, t: Theme, busy: bool, f: &Frame) {
        ui::label(x, y + 18., 32, w, "Log in to EpikBlox", t.fg);
        let fx = x + ((w - 560.) / 2.).max(0.);
        let fw = w.min(560.);
        ui::label(fx, y + 110., 20, fw, "Character name or Email", t.fg);
        let a = ui::field(
            1000,
            Rect::new(fx, y + 142., fw, 42.),
            &mut self.username,
            0,
            254,
        );
        ui::label(fx, y + 208., 20, fw, "Password", t.fg);
        let b = ui::field(
            1001,
            Rect::new(fx, y + 240., fw, 42.),
            &mut self.password,
            1,
            128,
        );
        ui::label(
            fx,
            y + 306.,
            18,
            fw,
            "Authenticator or recovery code (if enabled)",
            t.fg,
        );
        let d = ui::field(
            1002,
            Rect::new(fx, y + 336., fw, 42.),
            &mut self.factor,
            0,
            64,
        );
        ui::label(
            fx,
            y + 396.,
            17,
            fw,
            "Stay signed in until you log out.",
            t.muted,
        );
        let can = !busy && !self.username.is_empty() && !self.password.is_empty();
        let submit = ui::button(1004, Rect::new(fx, y + 442., fw, 44.), "Log In", can)
            || (can && (a || b || d) && f.pressed & (1 << 2) != 0);
        if submit {
            self.commands.push(Command::Login {
                identifier: self.username.trim().into(),
                password: Zeroizing::new(std::mem::take(&mut self.password)),
                factor: std::mem::take(&mut self.factor),
            });
        }
        if ui::link(
            1005,
            Rect::new(fx, y + 502., fw / 2. - 8., 34.),
            "Forgot password?",
        ) {
            self.navigate(Page::Forgot);
        }
        if ui::link(
            1006,
            Rect::new(fx + fw / 2., y + 502., fw / 2., 34.),
            "Sign Up",
        ) {
            self.navigate(Page::Signup);
        }
    }
    fn signup_page(&mut self, x: f32, y: f32, w: f32, t: Theme, busy: bool, f: &Frame) -> f32 {
        ui::label(x, y + 18., 32, w, "Sign Up", t.fg);
        let fx = x + ((w - 560.) / 2.).max(0.);
        let fw = w.min(560.);
        ui::label(fx, y + 100., 20, fw, "Character name", t.fg);
        ui::field(
            1020,
            Rect::new(fx, y + 132., fw, 42.),
            &mut self.username,
            0,
            20,
        );
        ui::label(fx, y + 196., 20, fw, "Password", t.fg);
        ui::field(
            1021,
            Rect::new(fx, y + 228., fw, 42.),
            &mut self.password,
            1,
            128,
        );
        ui::label(fx, y + 292., 20, fw, "Confirm password", t.fg);
        let active = ui::field(
            1022,
            Rect::new(fx, y + 324., fw, 42.),
            &mut self.confirm_password,
            1,
            128,
        );
        ui::label(
            fx,
            y + 386.,
            17,
            fw,
            "Use 3–20 letters, numbers or underscores and a password of at least 8 characters.",
            t.muted,
        );
        let valid = (3..=20).contains(&self.username.len())
            && self
                .username
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || c == b'_')
            && self.password.len() >= 8
            && self.password == self.confirm_password
            && !busy;
        if ui::button(1023, Rect::new(fx, y + 452., fw, 44.), "Sign Up", valid)
            || (valid && active && f.pressed & (1 << 2) != 0)
        {
            self.confirm_password.zeroize();
            self.commands.push(Command::Signup {
                name: self.username.trim().into(),
                password: Zeroizing::new(std::mem::take(&mut self.password)),
            });
        }
        if ui::link(
            1024,
            Rect::new(fx, y + 512., fw, 34.),
            "Already have an account? Log in",
        ) {
            self.navigate(Page::Home);
        }
        590.
    }
    fn forgot(&mut self, x: f32, y: f32, w: f32, t: Theme) -> f32 {
        ui::label(x, y + 18., 32, w, "Reset Password", t.fg);
        ui::label(
            x,
            y + 86.,
            19,
            w.min(640.),
            "Enter the verified email address on your account to receive a password reset link.",
            t.muted,
        );
        ui::field(
            1040,
            Rect::new(x, y + 158., w.min(600.), 42.),
            &mut self.email,
            0,
            254,
        );
        if ui::button(
            1041,
            Rect::new(x, y + 226., 220., 40.),
            "Send reset email",
            !self.action_busy && !self.email.is_empty(),
        ) {
            self.post(
                "reset",
                "/api/password-reset/request",
                json!({"email":self.email}),
                &[],
                "If that address is verified, a reset email will arrive shortly.",
                Effect::None,
            );
        }
        if ui::outline(
            1042,
            Rect::new(x, y + 294., 220., 36.),
            "Back to Log In",
            true,
        ) {
            self.navigate(Page::Home);
        }
        440.
    }
    fn bobux(&mut self, x: f32, y: f32, w: f32, t: Theme) -> f32 {
        ui::label(x, y, 32, w, "Bobux", t.fg);
        ui::label(
            x,
            y + 74.,
            28,
            w,
            &format!(
                "Balance: B$ {}",
                self.user["data"]["bobux"].as_u64().unwrap_or(0)
            ),
            t.fg,
        );
        ui::label(
            x,
            y + 136.,
            20,
            w,
            "Bobux purchases are currently unavailable.",
            t.muted,
        );
        if ui::outline(
            1060,
            Rect::new(x, y + 200., 200., 38.),
            "Open Catalog",
            true,
        ) {
            self.navigate(Page::Catalog);
        }
        350.
    }
    fn builds(&mut self, x: f32, y: f32, w: f32, t: Theme) -> f32 {
        ui::label(x, y, 32, w, if self.studio { "My places" } else { "Build" }, t.fg);
        let data = self.data("builds", "/api/build/games");
        let dashboard = self.data("dashboard", "/api/build/dashboard");
        let mut games = rows(&data, "games");
        games.extend(rows(&dashboard, "shared"));
        let mut start = y + 68.;
        if self.user["canBuild"] == true {
            ui::field(
                1061,
                Rect::new(x, start, w - 180., 38.),
                &mut self.query,
                0,
                60,
            );
            if self.query.is_empty() {
                ui::label(x + 12., start + 10., 18, w - 200., "New game name", t.muted);
            }
            if ui::button(
                1062,
                Rect::new(x + w - 160., start, 160., 38.),
                "Create",
                !self.action_busy && !self.query.trim().is_empty(),
            ) {
                self.post(
                    "new-build",
                    if self.studio { "/api/build/v2/games" } else { "/api/build/games" },
                    json!({"name":self.query.trim()}),
                    &["builds"],
                    "Game created.",
                    Effect::OpenBuild,
                );
            }
            start += 66.;
        }
        ui::label(x, start, 22, w, "Your private and shared games", t.fg);
        start += 46.;
        for (i, g) in games.iter().enumerate() {
            let yy = start + i as f32 * 86.;
            ui::panel(Rect::new(x, yy, w, 72.), t);
            ui::label(x + 16., yy + 14., 21, w - 240., string(g, "name"), t.fg);
            ui::label(
                x + 16.,
                yy + 44.,
                16,
                w - 240.,
                &format!(
                    "{} parts · Revision {}",
                    g["partCount"].as_u64().unwrap_or(0),
                    g["revision"].as_u64().unwrap_or(1)
                ),
                t.muted,
            );
            if ui::button(
                1065 + i as i32,
                Rect::new(x + w - 156., yy + 18., 136., 36.),
                "Edit",
                !self.action_busy,
            ) {
                self.commands.push(Command::Play(GameRequest {
                    game: format!("build:{}", string(g, "id")),
                    server: None,
                }));
            }
        }
        start += games.len() as f32 * 86. + 32.;
        ui::label(x, start, 24, w, "Invitations", t.fg);
        let incoming = rows(&dashboard, "incoming");
        for (i, invite) in incoming.iter().enumerate() {
            let yy = start + 44. + i as f32 * 84.;
            ui::panel(Rect::new(x, yy, w, 70.), t);
            ui::label(
                x + 16.,
                yy + 12.,
                19,
                w - 250.,
                string(invite, "gameName"),
                t.fg,
            );
            ui::label(
                x + 16.,
                yy + 40.,
                16,
                w - 250.,
                string(invite, "senderName"),
                t.muted,
            );
            for (j, (label, accept)) in [("Accept", true), ("Decline", false)]
                .into_iter()
                .enumerate()
            {
                if ui::outline(
                    1200 + i as i32 * 2 + j as i32,
                    Rect::new(x + w - 220. + j as f32 * 106., yy + 20., 96., 34.),
                    label,
                    !self.action_busy,
                ) {
                    self.post(
                        "invite-response",
                        &format!(
                            "/api/build/invitations/{}/respond",
                            encoded(string(invite, "id"))
                        ),
                        json!({"accept":accept}),
                        &["dashboard", "builds"],
                        "Invitation updated.",
                        Effect::None,
                    );
                }
            }
        }
        if incoming.is_empty() {
            ui::label(x, start + 52., 18, w, "No pending invitations.", t.muted);
        }
        self.resource_status(
            "builds",
            Rect::new(x, start + 90. + incoming.len() as f32 * 84., 110., 30.),
            t,
        );
        start - y + 145. + incoming.len() as f32 * 84.
    }
    fn legal(&mut self, terms: bool, x: f32, y: f32, w: f32, t: Theme) -> f32 {
        ui::label(
            x,
            y,
            32,
            w,
            if terms {
                "Terms of Service"
            } else {
                "Privacy Policy"
            },
            t.fg,
        );
        let file = self
            .assets
            .join(if terms { "terms.txt" } else { "privacy.txt" });
        let content = std::fs::read_to_string(file).unwrap_or_else(|_| {
            "This page could not load. Please update EpikBlox and try again.".into()
        });
        let mut yy = y + 66.;
        for paragraph in content.split("\n\n") {
            let lines = paragraph
                .split('\n')
                .map(|line| ((ui::measure(19, line) / w).ceil() as usize).max(1))
                .sum::<usize>();
            if yy + lines as f32 * 25. >= 56. && yy < 1200. {
                ui::label(x, yy, 19, w, paragraph, t.fg);
            }
            yy += lines as f32 * 25. + 20.;
        }
        if ui::outline(
            1080,
            Rect::new(x, yy + 12., 240., 38.),
            "Back to Settings",
            true,
        ) {
            self.navigate(Page::Settings);
            self.tab = 3;
        }
        yy - y + 90.
    }
}
impl Drop for Lobby {
    fn drop(&mut self) {
        self.password.zeroize();
        self.factor.zeroize();
        self.confirm_password.zeroize();
        self.secret.zeroize();
        self.recovery.iter_mut().for_each(Zeroize::zeroize);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pagination_appends_on_delivery_and_stale_responses_are_ignored() {
        let dir = std::env::temp_dir().join(format!("epik-lobby-{}", uuid::Uuid::new_v4()));
        let mut lobby = Lobby::new(Api::new().unwrap(), &dir, &dir);
        let key = "inventory:900:all";
        let next = format!("{key}:next");
        lobby.resources.insert(
            key.into(),
            Resource {
                value: json!({"items":[{"id":"first"},{"id":"second"}],"nextCursor":"second"}),
                ..Resource::default()
            },
        );
        lobby.resources.insert(
            next.clone(),
            Resource {
                pending: true,
                generation: 1,
                ..Resource::default()
            },
        );
        lobby
            .tx
            .send(Response {
                epoch: lobby.epoch,
                key: next.clone(),
                generation: 0,
                result: Ok(json!({"items":[{"id":"stale"}],"nextCursor":null})),
                action: None,
            })
            .unwrap();
        lobby.poll();
        assert_eq!(rows(&lobby.resources[key].value, "items").len(), 2);
        lobby
            .tx
            .send(Response {
                epoch: lobby.epoch,
                key: next.clone(),
                generation: 1,
                result: Ok(json!({"items":[{"id":"second"},{"id":"third"}],"nextCursor":null})),
                action: None,
            })
            .unwrap();
        lobby.poll();
        let items = rows(&lobby.resources[key].value, "items");
        assert_eq!(items.len(), 3);
        assert_eq!(items[2]["id"], "third");
        assert!(lobby.resources[key].value["nextCursor"].is_null());
        assert!(!lobby.resources.contains_key(&next));
        drop(lobby);
        let _ = std::fs::remove_dir_all(dir);
    }
}
