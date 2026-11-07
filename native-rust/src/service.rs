use crate::{
    map::Map,
    protocol::{AGENT, SITE, VERSION},
};
use anyhow::{Context, Result, anyhow, bail, ensure};
use crossbeam_channel::{Receiver, Sender, bounded};
use reqwest::{
    Method,
    blocking::{Client, Response},
    cookie::{CookieStore, Jar},
    header::{CONTENT_TYPE, LOCATION},
};
use serde_json::{Value, json};
use std::{
    io::Read,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    thread,
    time::Duration,
};
use url::Url;

#[derive(Clone)]
pub struct Api {
    client: Client,
    origin: Url,
    cookies: Arc<Jar>,
    persistent: Arc<AtomicBool>,
}

pub struct Reply {
    pub status: u16,
    pub value: Value,
    pub location: Option<String>,
}

impl Api {
    pub fn new() -> Result<Self> {
        Self::at(SITE)
    }
    pub fn at(origin: &str) -> Result<Self> {
        let origin = Url::parse(origin)?;
        let local = origin
            .host_str()
            .is_some_and(|h| h == "127.0.0.1" || h == "localhost" || h == "[::1]");
        ensure!(
            origin.origin().ascii_serialization() == SITE || local && origin.scheme() == "http",
            "Untrusted account service."
        );
        ensure!(
            origin.username().is_empty()
                && origin.password().is_none()
                && origin.path() == "/"
                && origin.query().is_none(),
            "Invalid account service."
        );
        let cookies = Arc::new(Jar::default());
        let client = Client::builder()
            .cookie_provider(cookies.clone())
            .user_agent(AGENT)
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(25))
            .connect_timeout(Duration::from_secs(12))
            .build()?;
        Ok(Self {
            client,
            origin,
            cookies,
            persistent: Arc::new(AtomicBool::new(false)),
        })
    }
    pub fn url(&self, path: &str) -> Result<Url> {
        ensure!(
            path.starts_with('/')
                && !path.starts_with("//")
                && !path.contains('\\')
                && !path.chars().any(char::is_control),
            "Invalid service address."
        );
        let url = self.origin.join(path)?;
        ensure!(
            url.origin() == self.origin.origin()
                && url.fragment().is_none()
                && url.username().is_empty()
                && url.password().is_none(),
            "Invalid service address."
        );
        Ok(url)
    }
    pub fn request(&self, method: Method, path: &str, body: Option<&Value>) -> Result<Reply> {
        let mut request = self
            .client
            .request(method, self.url(path)?)
            .header("Origin", self.origin.origin().ascii_serialization())
            .header("Accept", "application/json");
        if let Some(body) = body {
            request = request.json(body);
        }
        let response = request
            .send()
            .context("Could not reach Epikblox. Check your connection and retry.")?;
        let status = response.status().as_u16();
        let location = response
            .headers()
            .get(LOCATION)
            .and_then(|h| h.to_str().ok())
            .map(str::to_owned);
        let is_json = response
            .headers()
            .get(CONTENT_TYPE)
            .and_then(|h| h.to_str().ok())
            .is_some_and(|s| s.starts_with("application/json"));
        let bytes = read_bounded(response, 64 * 1024 * 1024)?;
        let value = if is_json {
            serde_json::from_slice(&bytes).context("The account service returned invalid data.")?
        } else {
            Value::Null
        };
        Ok(Reply {
            status,
            value,
            location,
        })
    }
    pub fn json(&self, method: Method, path: &str, body: Option<&Value>) -> Result<Value> {
        let response = self.request(method, path, body)?;
        ensure!(
            (200..300).contains(&response.status),
            "{}",
            error_message(response.status, &response.value)
        );
        ensure!(
            response.value.is_object() || response.value.is_array(),
            "The service returned a page instead of data."
        );
        Ok(response.value)
    }
    pub fn login(&self, identifier: &str, password: &str, factor: &str) -> Result<Value> {
        self.persistent.store(false, Ordering::Relaxed);
        ensure!(
            identifier.len() <= 254 && password.len() <= 512 && factor.len() <= 64,
            "Login fields are too long."
        );
        let response = self
            .client
            .post(self.url("/login")?)
            .header("Origin", self.origin.origin().ascii_serialization())
            .form(&[
                ("identifier", identifier),
                ("password", password),
                ("twoFactorCode", factor),
            ])
            .send()
            .context("Could not sign in. Check your connection and retry.")?;
        let status = response.status().as_u16();
        let redirect = response
            .headers()
            .get(LOCATION)
            .and_then(|h| h.to_str().ok())
            .unwrap_or("")
            .to_owned();
        let _ = read_bounded(response, 512 * 1024)?;
        if status == 429 {
            bail!("Too many login attempts. Wait a few minutes before retrying.");
        }
        if redirect.contains("invalid_factor") {
            bail!("Enter a valid two-factor or recovery code.");
        }
        if !(200..400).contains(&status) || redirect.contains("error=") {
            bail!("Username or password was not accepted.");
        }
        let user = self.current_user()?;
        ensure!(
            user.get("loggedIn").and_then(Value::as_bool) == Some(true),
            "The account could not finish signing in."
        );
        Ok(user)
    }
    pub fn logout(&self) -> Result<()> {
        let cookie = self.cookie();
        self.logout_cookie(cookie.as_deref())
    }
    pub fn logout_cookie(&self, cookie: Option<&str>) -> Result<()> {
        let result = (|| -> Result<()> {
            let client = Client::builder()
                .user_agent(AGENT)
                .redirect(reqwest::redirect::Policy::none())
                .timeout(Duration::from_secs(25))
                .connect_timeout(Duration::from_secs(12))
                .build()?;
            let mut request = client
                .post(self.url("/logout")?)
                .header("Origin", self.origin.origin().ascii_serialization())
                .header(CONTENT_TYPE, "application/x-www-form-urlencoded")
                .body("");
            if let Some(cookie) = cookie {
                request = request.header("Cookie", cookie);
            }
            let response = request.send()?;
            let status = response.status().as_u16();
            let _ = read_bounded(response, 512 * 1024)?;
            ensure!(
                (200..400).contains(&status),
                "Sign out could not finish. Retry when connected."
            );
            Ok(())
        })();
        if self.cookie().as_deref() == cookie {
            self.forget_session();
        }
        result
    }
    pub fn signup(&self, name: &str, password: &str) -> Result<Value> {
        self.persistent.store(false, Ordering::Relaxed);
        ensure!(
            (3..=20).contains(&name.len())
                && name.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_'),
            "Use 3–20 letters, numbers or underscores for your name."
        );
        ensure!(
            (8..=128).contains(&password.len()),
            "Use a password of 8–128 characters."
        );
        let response = self
            .client
            .post(self.url("/signup")?)
            .header("Origin", self.origin.origin().ascii_serialization())
            .header("Accept", "application/json")
            .form(&[("characterName", name), ("password", password)])
            .send()?;
        let status = response.status().as_u16();
        let redirect = response
            .headers()
            .get(LOCATION)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_owned();
        let data = read_bounded(response, 512 * 1024)?;
        if !(200..400).contains(&status) {
            let v = serde_json::from_slice(&data).unwrap_or(Value::Null);
            bail!("{}", error_message(status, &v));
        }
        ensure!(
            !redirect.contains("name_taken"),
            "That name is already taken."
        );
        ensure!(
            !redirect.contains("error="),
            "The name or password was not accepted."
        );
        let user = self.current_user()?;
        ensure!(
            user["loggedIn"] == true,
            "Your account could not finish signing up."
        );
        Ok(user)
    }
    pub fn current_user(&self) -> Result<Value> {
        let user = self.json(Method::GET, "/api/me", None)?;
        if user["loggedIn"] == true && !self.persistent.load(Ordering::Relaxed) {
            self.json(
                Method::POST,
                "/api/account/session/persist",
                Some(&json!({})),
            )?;
            self.persistent.store(true, Ordering::Relaxed);
        }
        Ok(user)
    }
    pub fn forget_session(&self) {
        if self.origin.scheme() == "http" {
            self.cookies
                .add_cookie_str("fixture=; Path=/; HttpOnly; Max-Age=0", &self.origin);
        }
        self.cookies.add_cookie_str(
            "__Host-epikblox_session=; Path=/; Secure; HttpOnly; Max-Age=0",
            &self.origin,
        );
        self.persistent.store(false, Ordering::Relaxed);
    }
    pub fn origin(&self) -> String {
        self.origin.origin().ascii_serialization()
    }
    pub fn browser_cookie(&self, value: &str) -> Result<()> {
        if self.cookie().as_deref() == Some(value) {
            return Ok(());
        }
        self.forget_session();
        if !value.is_empty() {
            self.restore_cookie(value)?;
            ensure!(
                self.cookie().is_some(),
                "Could not share the website sign-in with the native player."
            );
        }
        Ok(())
    }
    pub fn cookie(&self) -> Option<String> {
        self.cookies
            .cookies(&self.origin)
            .and_then(|h| h.to_str().ok().map(str::to_owned))
    }
    pub fn restore_cookie(&self, value: &str) -> Result<()> {
        ensure!(
            value.len() < 2048 && !value.contains(['\n', '\r']),
            "Invalid saved session."
        );
        for cookie in value.split(';') {
            if self.origin.scheme() == "http" && cookie.trim().starts_with("fixture=") {
                self.cookies.add_cookie_str(
                    &format!("{}; Path=/; HttpOnly", cookie.trim()),
                    &self.origin,
                );
            }
            if cookie.trim().starts_with("__Host-epikblox_session=") {
                self.cookies.add_cookie_str(
                    &format!("{}; Path=/; Secure; HttpOnly", cookie.trim()),
                    &self.origin,
                );
            }
        }
        Ok(())
    }
    pub fn bytes(&self, path: &str, limit: u64) -> Result<Vec<u8>> {
        let response = self.client.get(self.url(path)?).send()?;
        ensure!(
            response.status().is_success(),
            "Image or asset could not load."
        );
        read_bounded(response, limit)
    }
    pub fn upload(&self, path: &str, content_type: &str, bytes: Vec<u8>) -> Result<Value> {
        ensure!(
            !bytes.is_empty() && bytes.len() <= 10 * 1024 * 1024,
            "The file is empty or too large."
        );
        let response = self
            .client
            .post(self.url(path)?)
            .header("Origin", self.origin.origin().ascii_serialization())
            .header(CONTENT_TYPE, content_type)
            .header("Accept", "application/json")
            .timeout(Duration::from_secs(60))
            .body(bytes)
            .send()?;
        let status = response.status().as_u16();
        let data: Value = serde_json::from_slice(&read_bounded(response, 512 * 1024)?)?;
        ensure!(
            (200..300).contains(&status),
            "{}",
            error_message(status, &data)
        );
        Ok(data)
    }
    fn relay(&self, encoded: &str, session: Option<&str>) -> Result<Value> {
        ensure!(encoded.len() <= 32768, "Game message is too large.");
        let mut request = self
            .client
            .post(self.url("/api/game-transport")?)
            .header("Origin", self.origin.origin().ascii_serialization())
            .header(CONTENT_TYPE, "application/json")
            .timeout(Duration::from_secs(15))
            .body(encoded.to_owned());
        if let Some(id) = session {
            request = request.bearer_auth(id);
        }
        let response = request
            .send()
            .context("The game connection was interrupted.")?;
        let status = response.status().as_u16();
        let bytes = read_bounded(response, 8 * 1024 * 1024)?;
        let value: Value =
            serde_json::from_slice(&bytes).context("The game server returned invalid data.")?;
        ensure!(
            (200..300).contains(&status),
            "{}",
            error_message(status, &value)
        );
        Ok(value)
    }
}

fn error_message(status: u16, value: &Value) -> String {
    value
        .get("error")
        .and_then(Value::as_str)
        .filter(|s| s.len() <= 512)
        .map(str::to_owned)
        .unwrap_or_else(|| match status {
            401 => "Sign in to continue.".into(),
            403 => "This account cannot perform that action.".into(),
            404 => "That game or item is unavailable.".into(),
            409 => "This item changed. Refresh it before saving.".into(),
            _ => format!("The service could not complete this request (HTTP {status})."),
        })
}

fn read_bounded(mut response: Response, limit: u64) -> Result<Vec<u8>> {
    ensure!(
        response.content_length().is_none_or(|n| n <= limit),
        "Service response is too large."
    );
    let mut bytes = Vec::new();
    response.by_ref().take(limit + 1).read_to_end(&mut bytes)?;
    ensure!(
        bytes.len() as u64 <= limit,
        "Service response is too large."
    );
    Ok(bytes)
}

pub struct Transport {
    outgoing: Sender<Value>,
    pub incoming: Receiver<Result<Value, String>>,
    stop: Arc<AtomicBool>,
}

impl Transport {
    pub fn connect(api: Api, token: String) -> Result<Self> {
        ensure!(
            token.len() <= 16384
                && token.split('.').count() == 2
                && token
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-' || c == b'.'),
            "Invalid game ticket."
        );
        let (tx, rx) = bounded::<Value>(256);
        let (event_tx, event_rx) = bounded(512);
        let stop = Arc::new(AtomicBool::new(false));
        let stopped = stop.clone();
        thread::Builder::new()
            .name("epik-game".into())
            .spawn(move || {
                let run = || -> Result<()> {
                    let mut body =
                        json!({"join":{"type":"join", "version":VERSION, "token":token}})
                            .to_string();
                    let mut session: Option<String> = None;
                    let mut sequence = 0u64;
                    while !stopped.load(Ordering::Relaxed) {
                        let mut response = None;
                        let mut failure = None;
                        for attempt in 0..3 {
                            if stopped.load(Ordering::Relaxed) {
                                break;
                            }
                            match api.relay(&body, session.as_deref()) {
                                Ok(value) => {
                                    response = Some(value);
                                    break;
                                }
                                Err(error) => {
                                    failure = Some(error);
                                    thread::sleep(Duration::from_millis(200 * (attempt + 1)));
                                }
                            }
                        }
                        if stopped.load(Ordering::Relaxed) {
                            break;
                        }
                        let response = response.ok_or_else(|| {
                            failure.unwrap_or_else(|| anyhow!("The game connection closed."))
                        })?;
                        if session.is_none() {
                            let id = response
                                .get("id")
                                .and_then(Value::as_str)
                                .ok_or_else(|| anyhow!("Missing game session."))?;
                            ensure!(
                                id.len() == 43
                                    && id.bytes().all(|c| c.is_ascii_alphanumeric()
                                        || c == b'_'
                                        || c == b'-'),
                                "Invalid game session."
                            );
                            session = Some(id.to_owned());
                        }
                        let messages = response
                            .get("messages")
                            .and_then(Value::as_array)
                            .ok_or_else(|| anyhow!("Missing game data."))?;
                        ensure!(messages.len() <= 512, "Too many game messages.");
                        for message in messages {
                            let value = if let Some(text) = message.as_str() {
                                serde_json::from_str(text)?
                            } else {
                                message.clone()
                            };
                            event_tx
                                .send_timeout(Ok(value), Duration::from_secs(1))
                                .map_err(|_| anyhow!("The game is not consuming network data."))?;
                        }
                        if response
                            .get("closed")
                            .is_some_and(|v| !v.is_null() && v != false)
                        {
                            bail!("The game session closed. Rejoin to reconnect.");
                        }
                        thread::sleep(Duration::from_millis(35));
                        let mut messages = Vec::new();
                        let mut size = 0;
                        for value in rx.try_iter().take(24) {
                            let text = value.to_string();
                            size += text.len();
                            ensure!(size < 28000, "The outgoing game queue is too large.");
                            messages.push(text);
                        }
                        sequence += 1;
                        body = json!({"session":session, "sequence":sequence, "messages":messages})
                            .to_string();
                    }
                    if let Some(id) = session {
                        let _ =
                            api.relay(&json!({"session":id,"close":true}).to_string(), Some(&id));
                    }
                    Ok(())
                };
                if let Err(error) = run() {
                    let _ = event_tx.try_send(Err(error.to_string()));
                }
            })?;
        Ok(Self {
            outgoing: tx,
            incoming: event_rx,
            stop,
        })
    }
    pub fn send(&self, value: Value) -> Result<()> {
        ensure!(
            value.to_string().len() <= 16000,
            "Game action is too large."
        );
        self.outgoing
            .try_send(value)
            .map_err(|_| anyhow!("The game connection is too slow. Rejoin to reconnect."))
    }
    pub fn close(&self) {
        self.stop.store(true, Ordering::Relaxed);
    }
}
impl Drop for Transport {
    fn drop(&mut self) {
        self.close();
    }
}

#[derive(Clone, Debug)]
pub struct GameRequest {
    pub game: String,
    pub server: Option<String>,
}
pub struct PreparedGame {
    pub map: Arc<Map>,
    pub game: String,
    pub name: String,
    pub tools: Vec<u32>,
    pub transport: Transport,
    pub build: Option<Value>,
}

pub fn prepare_game(
    api: &Api,
    target: GameRequest,
    assets: &std::path::Path,
) -> Result<PreparedGame> {
    let mut game = if target.game.starts_with("build:") {
        target.game
    } else {
        crate::protocol::canonical_game_id(&target.game).ok_or_else(|| anyhow!("Unknown game."))?
    };
    let mut name = game.clone();
    let mut tools = vec![1, 2, 3, 4];
    let mut build = None;
    let mut map = if let Some(id) = game.strip_prefix("build:") {
        ensure!(crate::protocol::uuid(id), "Invalid private game.");
        let document = api.json(Method::GET, &format!("/api/build/games/{id}"), None)?;
        let map = map_from_build(&document["world"])?;
        name = document["name"].as_str().unwrap_or("Build").into();
        tools.clear();
        build = Some(document);
        map
    } else if game.starts_with("community:") {
        let id = game.split(':').nth(1).unwrap_or("").to_owned();
        ensure!(
            id.bytes().all(|c| c.is_ascii_digit()) && !id.is_empty(),
            "Invalid community game."
        );
        let data = api.json(Method::GET, &format!("/api/community-games/{id}"), None)?;
        game = data
            .get("gameId")
            .and_then(Value::as_str)
            .ok_or_else(|| anyhow!("The game is unavailable."))?
            .into();
        name = data
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or("Community game")
            .into();
        let revision = data["revision"]
            .as_u64()
            .ok_or_else(|| anyhow!("Missing game revision."))?;
        let value = api.json(
            Method::GET,
            &format!("/api/community-games/{id}/map?revision={revision}"),
            None,
        )?;
        Map::read(&serde_json::to_vec(&value)?)?
    } else {
        ensure!(
            crate::protocol::BUILT_INS.contains(&game.as_str()),
            "Unknown game."
        );
        if let Ok(catalog) = std::fs::read(assets.join("games.json")) {
            let catalog: Value = serde_json::from_slice(&catalog)?;
            if let Some(def) = catalog.get(&game) {
                name = def
                    .get("name")
                    .and_then(Value::as_str)
                    .unwrap_or(&game)
                    .into();
                tools = def
                    .get("tools")
                    .and_then(Value::as_array)
                    .map(|a| {
                        a.iter()
                            .filter_map(Value::as_u64)
                            .map(|n| n as u32)
                            .collect()
                    })
                    .unwrap_or_default();
            }
        }
        Map::read(&std::fs::read(
            assets.join("maps").join(format!("{game}.json")),
        )?)?
    };
    map.game_id = game.clone();
    map.validate()?;
    let mut path = api.url("/api/multiplayer-ticket")?;
    path.query_pairs_mut().append_pair("game", &game);
    if let Some(server) = target.server {
        ensure!(crate::protocol::uuid(&server), "Invalid server.");
        path.query_pairs_mut().append_pair("serverId", &server);
    }
    let request_path = format!("{}?{}", path.path(), path.query().unwrap_or(""));
    let ticket = api.json(Method::POST, &request_path, None)?;
    let token = ticket
        .get("token")
        .and_then(Value::as_str)
        .ok_or_else(|| anyhow!("The game ticket is missing."))?;
    let transport = Transport::connect(api.clone(), token.into())?;
    Ok(PreparedGame {
        map: Arc::new(map),
        game,
        name,
        tools,
        transport,
        build,
    })
}

pub fn map_from_build(world: &Value) -> Result<Map> {
    let mut value = world.clone();
    if let Some(object) = value.as_object_mut() {
        if let Some(spawn) = object.get("spawn").cloned() {
            object.insert("spawns".into(), json!([spawn]));
        }
        if let Some(spec) = object.remove("terrain") {
            object.insert("terrainSpec".into(), spec);
        }
        object.insert("version".into(), json!(3));
    }
    let map = Map::read(&serde_json::to_vec(&value)?)?;
    Ok(map)
}
pub fn map_from_build_reusing(world: &Value, previous: &Map) -> Result<Map> {
    if previous.terrain.is_some() && previous.extra.get("terrainSpec") == world.get("terrain") {
        let mut bricks = world.clone();
        if let Some(object) = bricks.as_object_mut() {
            object.remove("terrain");
        }
        let mut map = map_from_build(&bricks)?;
        map.terrain = previous.terrain.clone();
        map.extra
            .insert("terrainSpec".into(), world["terrain"].clone());
        map.validate()?;
        Ok(map)
    } else {
        map_from_build(world)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn restored_sign_in_is_shared_and_logout_forgets_the_token() {
        let api = Api::new().unwrap();
        api.restore_cookie("__Host-epikblox_session=persistent-fixture")
            .unwrap();
        let copy = api.clone();
        assert_eq!(
            copy.cookie().as_deref(),
            Some("__Host-epikblox_session=persistent-fixture")
        );
        copy.forget_session();
        assert!(api.cookie().is_none());
        assert!(copy.cookie().is_none());
    }
    #[test]
    fn account_requests_cannot_escape_to_another_origin() {
        let api = Api::new().unwrap();
        for path in [
            "//attacker.invalid/x",
            "https://other.invalid",
            "/x#fragment",
            "/x\\y",
        ] {
            assert!(api.url(path).is_err());
        }
        assert!(Api::at("https://other.invalid").is_err());
        assert!(Api::at("http://127.0.0.1:4000").is_ok());
    }
}
