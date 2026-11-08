use crate::{
    map::Map,
    protocol::{ACCOUNT_SERVICE, AGENT},
};
use anyhow::{Context, Result, anyhow, bail, ensure};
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
        Self::at(ACCOUNT_SERVICE)
    }
    pub fn at(origin: &str) -> Result<Self> {
        let origin = Url::parse(origin)?;
        let local = origin
            .host_str()
            .is_some_and(|h| h == "127.0.0.1" || h == "localhost" || h == "[::1]");
        ensure!(
            origin.origin().ascii_serialization() == ACCOUNT_SERVICE
                || local && origin.scheme() == "http",
            "Untrusted account service."
        );
        ensure!(
            origin.username().is_empty()
                && origin.password().is_none()
                && origin.path() == "/"
                && origin.query().is_none()
                && origin.fragment().is_none(),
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
        self.asset_bytes(path, limit, |_| {})
    }
    pub(crate) fn asset_bytes(&self, path: &str, limit: u64, status: impl FnOnce(u16)) -> Result<Vec<u8>> {
        let response = self.client.get(self.url(path)?).send()?;
        status(response.status().as_u16());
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
}

pub(crate) fn error_message(status: u16, value: &Value) -> String {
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

pub(crate) fn read_bounded(mut response: Response, limit: u64) -> Result<Vec<u8>> {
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

pub use crate::transport::Transport;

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
    prepare_game_with_cancel(api, target, assets, Arc::new(AtomicBool::new(false)), |_| {})
}

pub(crate) fn prepare_game_with_cancel(
    api: &Api,
    target: GameRequest,
    assets: &std::path::Path,
    cancel: Arc<AtomicBool>,
    progress: impl Fn(&'static str),
) -> Result<PreparedGame> {
    let stage = |label| -> Result<()> {
        ensure!(!cancel.load(Ordering::Relaxed), "Game join cancelled.");
        progress(label);
        Ok(())
    };
    stage("Opening place…")?;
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
    } else if let Some(id) = game.strip_prefix("preview:") {
        stage("Loading Studio test snapshot…")?;
        let data = api.json(Method::GET, &format!("/api/build/previews/{id}"), None)?;
        ensure!(data["gameId"] == game, "The service returned a different Studio test.");
        name = data["name"].as_str().unwrap_or("Studio play test").into();
        let map = Map::read(&serde_json::to_vec(&data["map"])?)?;
        ensure!(map.game_id.is_empty() || map.game_id == game, "The Studio test map does not match this session.");
        map
    } else if let Some(place) = game.strip_prefix("community:") {
        let (id, pinned) = place.split_once(':').map_or((place, None), |(id, rev)| (id, Some(rev)));
        let path = format!("/api/community-games/{id}");
        let metadata = pinned.map_or_else(|| path.clone(), |rev| format!("{path}?revision={rev}"));
        let data = api.json(Method::GET, &metadata, None)?;
        let revision = data["revision"].as_u64().filter(|r| *r > 0)
            .ok_or_else(|| anyhow!("Missing game revision."))?;
        let resolved = format!("community:{id}:{revision}");
        ensure!(data["gameId"] == resolved && pinned.is_none_or(|r| r == revision.to_string()), "The service returned a different place version.");
        name = data["name"].as_str().unwrap_or("Community game").into();
        stage("Loading published map…")?;
        let value = api.json(Method::GET, &format!("{path}/map?revision={revision}"), None)?;
        let map = Map::read(&serde_json::to_vec(&value)?)?;
        ensure!(map.game_id == resolved, "The published map does not match the requested version.");
        game = resolved;
        map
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
    if (game.starts_with("preview:") || game.starts_with("community:"))
        && let Some(list) = map.extra.get("tools").and_then(Value::as_array) {
        tools = list.iter().filter_map(Value::as_u64).filter(|slot| (1..=12).contains(slot)).map(|slot| slot as u32).collect();
    }
    map.game_id = game.clone();
    map.validate()?;
    stage("Map ready. Requesting game ticket…")?;
    let mut path = api.url("/api/multiplayer-ticket")?;
    path.query_pairs_mut().append_pair("game", &game);
    if let Some(server) = target.server {
        ensure!(crate::protocol::uuid(&server), "Invalid server.");
        path.query_pairs_mut().append_pair("serverId", &server);
    }
    let request_path = format!("{}?{}", path.path(), path.query().unwrap_or(""));
    ensure!(!cancel.load(Ordering::Relaxed), "Game join cancelled.");
    let reply = api.request(Method::POST, &request_path, None)?;
    if !(200..300).contains(&reply.status) {
        return Err(crate::transport::JoinFailure {
            message: error_message(reply.status, &reply.value),
            retryable: matches!(reply.status, 408 | 502 | 504),
        }
        .into());
    }
    let ticket = reply.value;
    let token = ticket
        .get("token")
        .and_then(Value::as_str)
        .ok_or_else(|| anyhow!("The game ticket is missing."))?;
    let server = ticket["server"]
        .as_str()
        .ok_or_else(|| anyhow!("The game server address is missing."))?;
    stage("Ticket ready. Connecting to game server…")?;
    let transport = Transport::connect_with_cancel(api, token.into(), server, cancel)?;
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
    fn joins_the_requested_published_revision_and_reports_real_stages() {
        use std::{cell::RefCell, io::{BufRead, BufReader, Write}, net::TcpListener};
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let api = Api::at(&format!("http://{}", listener.local_addr().unwrap())).unwrap();
        let server = std::thread::spawn(move || {
            for (expected, status, data) in [
                ("GET /api/community-games/123?revision=1 ", 200, json!({"gameId":"community:123:1","revision":1,"name":"Saved place"})),
                ("GET /api/community-games/123/map?revision=1 ", 200, json!({"gameId":"community:123:1","parts":[]})),
                ("POST /api/multiplayer-ticket?game=community%3A123%3A1 ", 403, json!({"error":"Test admission denied"})),
            ] {
                let (mut stream, _) = listener.accept().unwrap();
                let mut reader = BufReader::new(&stream);
                let mut line = String::new();
                reader.read_line(&mut line).unwrap();
                assert!(line.starts_with(expected), "Unexpected request {line}");
                loop {
                    line.clear();
                    if reader.read_line(&mut line).unwrap() == 0 || line.trim().is_empty() { break; }
                }
                let body = data.to_string();
                write!(stream, "HTTP/1.1 {status} Response\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).unwrap();
            }
        });
        let target = GameRequest { game: "community:123:1".into(), server: None };
        let stages = RefCell::new(Vec::new());
        let result = prepare_game_with_cancel(&api, target, std::path::Path::new("."),
            Arc::new(AtomicBool::new(false)), |stage| stages.borrow_mut().push(stage));
        assert_eq!(result.err().unwrap().to_string(), "Test admission denied");
        assert_eq!(stages.into_inner(), ["Opening place…", "Loading published map…", "Map ready. Requesting game ticket…"]);
        server.join().unwrap();
    }
    #[test]
    fn account_requests_cannot_escape_to_another_origin() {
        let api = Api::new().unwrap();
        assert_eq!(api.origin(), ACCOUNT_SERVICE);
        assert_eq!(
            api.url("/api/catalog").unwrap().as_str(),
            format!("{ACCOUNT_SERVICE}/api/catalog")
        );
        for path in [
            "//attacker.invalid/x",
            "https://other.invalid",
            "/x#fragment",
            "/x\\y",
        ] {
            assert!(api.url(path).is_err());
        }
        assert!(Api::at("https://other.invalid").is_err());
        assert!(Api::at(crate::protocol::SITE).is_err());
        assert!(Api::at("https://epikblox-website.onrender.com.evil.invalid").is_err());
        assert!(Api::at(&format!("{ACCOUNT_SERVICE}/#fragment")).is_err());
        assert!(Api::at("http://127.0.0.1:4000").is_ok());
    }
}
