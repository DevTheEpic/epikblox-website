//! Game traffic goes directly to Render. Account cookies never enter this client.
use crate::{
    protocol::{ACCOUNT_SERVICE, AGENT, SITE, VERSION},
    service::{Api, error_message, read_bounded},
};
use anyhow::{Context, Result, anyhow, bail, ensure};
use crossbeam_channel::{Receiver, Sender, bounded};
use reqwest::blocking::Client;
use serde_json::{Value, json};
use std::{
    io::ErrorKind,
    net::TcpStream,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
    thread,
    time::{Duration, Instant},
};
use tungstenite::{
    Error as SocketError, HandshakeError, Message, WebSocket,
    client::IntoClientRequest,
    http::{
        HeaderValue,
        header::{ORIGIN, USER_AGENT},
    },
    protocol::WebSocketConfig,
    stream::MaybeTlsStream,
};
use url::Url;

type GameSocket = WebSocket<MaybeTlsStream<TcpStream>>;

#[derive(Clone, Debug)]
pub struct JoinFailure {
    pub message: String,
    pub retryable: bool,
}
impl std::fmt::Display for JoinFailure {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str(&self.message)
    }
}
impl std::error::Error for JoinFailure {}
impl JoinFailure {
    pub fn from_error(error: anyhow::Error) -> Self {
        if let Some(failure) = error.downcast_ref::<Self>() {
            return failure.clone();
        }
        let retryable = if let Some(error) = error.downcast_ref::<reqwest::Error>() {
            error.is_timeout() || error.is_connect() || error.is_body()
        } else if let Some(error) = error.downcast_ref::<SocketError>() {
            matches!(
                error,
                SocketError::Io(_)
                    | SocketError::ConnectionClosed
                    | SocketError::Protocol(
                        tungstenite::error::ProtocolError::ResetWithoutClosingHandshake
                    )
            )
        } else {
            error.downcast_ref::<std::io::Error>().is_some_and(|e| {
                matches!(
                    e.kind(),
                    ErrorKind::BrokenPipe
                        | ErrorKind::ConnectionReset
                        | ErrorKind::ConnectionAborted
                        | ErrorKind::UnexpectedEof
                        | ErrorKind::TimedOut
                        | ErrorKind::NotConnected
                )
            })
        };
        Self {
            message: error.to_string(),
            retryable,
        }
    }
    fn closed(code: u16, reason: &str) -> Self {
        Self {
            message: if reason.is_empty() {
                "The game connection closed.".into()
            } else {
                reason.chars().take(256).collect()
            },
            retryable: crate::join_retry::transient_close(code),
        }
    }
}

// Mirrors the browser's five-minute HTTPS preference on networks that accept
// an upgrade but never deliver game data. A fresh game ticket is still required.
static HTTPS_PREFERENCE: Mutex<Option<(String, Instant)>> = Mutex::new(None);
fn remember_https(endpoint: &Endpoint) {
    if let Ok(mut preference) = HTTPS_PREFERENCE.lock() {
        *preference = Some((
            endpoint.https.to_string(),
            Instant::now() + Duration::from_secs(300),
        ));
    }
}
fn prefers_https(endpoint: &Endpoint) -> bool {
    HTTPS_PREFERENCE.lock().is_ok_and(|p| {
        p.as_ref()
            .is_some_and(|(url, until)| url == endpoint.https.as_str() && *until > Instant::now())
    })
}

struct Endpoint {
    websocket: Url,
    https: Url,
    origin: String,
}
impl Endpoint {
    fn new(origin: &str, server: &str) -> Result<Self> {
        let websocket = Url::parse(server).context("The game server address is invalid.")?;
        ensure!(
            websocket.username().is_empty()
                && websocket.password().is_none()
                && websocket.query().is_none()
                && websocket.fragment().is_none()
                && websocket.path() == "/",
            "Untrusted game server address."
        );
        let local = |url: &Url| matches!(url.host_str(), Some("127.0.0.1" | "localhost" | "[::1]"));
        let account = Url::parse(origin)?;
        let fixture = account.scheme() == "http" && local(&account);
        if fixture {
            ensure!(
                websocket.scheme() == "ws" && local(&websocket),
                "Untrusted local game server."
            );
        } else {
            ensure!(
                (origin == ACCOUNT_SERVICE || origin == SITE)
                    && websocket.scheme() == "wss"
                    && websocket.host_str() == Some("epikblox-website.onrender.com")
                    && websocket.port_or_known_default() == Some(443),
                "Untrusted game server."
            );
        }
        let mut https = websocket.clone();
        https
            .set_scheme(if fixture { "http" } else { "https" })
            .unwrap();
        https.set_path("/api/game-transport");
        Ok(Self {
            websocket,
            https,
            origin: origin.into(),
        })
    }
    fn websocket(&self) -> Result<GameSocket> {
        let deadline = Instant::now() + Duration::from_secs(8);
        let mut stream = None;
        for address in self.websocket.socket_addrs(|| None)?.into_iter().take(4) {
            let left = deadline.saturating_duration_since(Instant::now());
            if left.is_zero() {
                break;
            }
            if let Ok(socket) =
                TcpStream::connect_timeout(&address, left.min(Duration::from_secs(3)))
            {
                stream = Some(socket);
                break;
            }
        }
        let stream = stream.ok_or_else(|| anyhow!("Could not open the game connection."))?;
        stream.set_nodelay(true)?;
        stream.set_read_timeout(Some(Duration::from_secs(5)))?;
        stream.set_write_timeout(Some(Duration::from_secs(5)))?;
        let mut request = self.websocket.as_str().into_client_request()?;
        request
            .headers_mut()
            .insert(ORIGIN, HeaderValue::from_str(&self.origin)?);
        request
            .headers_mut()
            .insert(USER_AGENT, HeaderValue::from_static(AGENT));
        let config = WebSocketConfig::default()
            .read_buffer_size(64 * 1024)
            .write_buffer_size(0)
            .max_write_buffer_size(64 * 1024)
            .max_message_size(Some(8 * 1024 * 1024))
            .max_frame_size(Some(8 * 1024 * 1024));
        // This performs a normal certificate-validated TLS handshake and does
        // not follow redirects or include the website's Cookie header.
        let (mut socket, _) =
            tungstenite::client_tls_with_config(request, stream, Some(config), None).map_err(
                |error| match error {
                    HandshakeError::Failure(error) => anyhow::Error::new(error),
                    HandshakeError::Interrupted(_) => {
                        anyhow!("The network interrupted the WebSocket handshake.")
                    }
                },
            )?;
        let tcp = match socket.get_mut() {
            MaybeTlsStream::Plain(tcp) => tcp,
            MaybeTlsStream::Rustls(tls) => &mut tls.sock,
            _ => bail!("Unsupported game connection."),
        };
        tcp.set_read_timeout(Some(Duration::from_millis(10)))?;
        tcp.set_write_timeout(Some(Duration::from_secs(3)))?;
        Ok(socket)
    }
}

pub struct Transport {
    outgoing: Sender<Value>,
    pub incoming: Receiver<Result<Value, JoinFailure>>,
    stop: Arc<AtomicBool>,
}
impl Transport {
    #[cfg(test)]
    pub(crate) fn test_channels() -> (Self, Sender<Result<Value, JoinFailure>>, Receiver<Value>) {
        let (outgoing, messages) = bounded(256);
        let (events, incoming) = bounded(512);
        (
            Self {
                outgoing,
                incoming,
                stop: Arc::new(AtomicBool::new(false)),
            },
            events,
            messages,
        )
    }
    pub fn connect(api: &Api, token: String, server: &str) -> Result<Self> {
        Self::connect_with_cancel(api, token, server, Arc::new(AtomicBool::new(false)))
    }
    pub(crate) fn connect_with_cancel(
        api: &Api,
        token: String,
        server: &str,
        stop: Arc<AtomicBool>,
    ) -> Result<Self> {
        ensure!(!stop.load(Ordering::Relaxed), "Game join cancelled.");
        ensure!(
            token.len() <= 16384
                && token.split('.').count() == 2
                && token
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-' || c == b'.'),
            "Invalid game ticket."
        );
        let endpoint = Endpoint::new(&api.origin(), server)?;
        let join = if prefers_https(&endpoint) {
            None
        } else {
            websocket_join(&token)
        };
        let (outgoing, messages) = bounded(256);
        let (events, incoming) = bounded(512);
        let stopped = stop.clone();
        // The worker owns an endpoint and a short-lived join ticket, never Api
        // or its cookie jar. A blocked WebSocket may fall back to HTTPS on the
        // same Render host; it never falls back to the Cloudflare relay.
        thread::Builder::new()
            .name("epik-game".into())
            .spawn(move || {
                let result = if let Some(join) = join {
                    match endpoint.websocket() {
                        Ok(socket) => {
                            let mut acknowledged = false;
                            let result = run_websocket(
                                socket,
                                &join,
                                &messages,
                                &events,
                                &stopped,
                                &mut acknowledged,
                            );
                            if !acknowledged {
                                result.map_err(|error| {
                                    let failure = JoinFailure::from_error(error);
                                    if failure.retryable {
                                        remember_https(&endpoint);
                                    }
                                    anyhow::Error::new(failure)
                                })
                            } else {
                                result
                            }
                        }
                        Err(error) if refused(&error) => {
                            Err(error.context("The game server refused the connection."))
                        }
                        Err(_) => {
                            remember_https(&endpoint);
                            run_https(&endpoint, &token, &messages, &events, &stopped)
                        }
                    }
                } else {
                    // Larger avatar tickets exceed the WebSocket server's
                    // 4 KiB frame limit. The direct HTTPS join accepts them.
                    run_https(&endpoint, &token, &messages, &events, &stopped)
                };
                if let Err(error) = result {
                    let _ = events.send(Err(JoinFailure::from_error(error)));
                }
            })?;
        Ok(Self {
            outgoing,
            incoming,
            stop,
        })
    }
    pub fn send(&self, value: Value) -> Result<()> {
        ensure!(value.to_string().len() <= 4096, "Game action is too large.");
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

fn refused(error: &anyhow::Error) -> bool {
    // Admission/auth/rate-limit responses are final. A compatibility fallback
    // must not bypass a refusal, redirect, or account protection.
    matches!(error.downcast_ref::<SocketError>(), Some(SocketError::Http(response))
        if !matches!(response.status().as_u16(), 400 | 404 | 405 | 426 | 501))
}
fn websocket_join(token: &str) -> Option<String> {
    let join = json!({"type":"join","version":VERSION,"token":token}).to_string();
    (join.len() <= 4096).then_some(join)
}
fn deliver(events: &Sender<Result<Value, JoinFailure>>, value: Value) -> Result<()> {
    if value["type"] == "world" {crate::diagnostics::world_packet();}
    events
        .send_timeout(Ok(value), Duration::from_secs(1))
        .map_err(|_| anyhow!("The game is not consuming network data."))
}
fn run_websocket(
    mut socket: GameSocket,
    join: &str,
    outgoing: &Receiver<Value>,
    events: &Sender<Result<Value, JoinFailure>>,
    stopped: &AtomicBool,
    acknowledged: &mut bool,
) -> Result<()> {
    if stopped.load(Ordering::Relaxed) {
        let _ = socket.close(None);
        return Ok(());
    }
    socket.send(Message::Text(join.to_owned().into()))?;
    let deadline = Instant::now() + Duration::from_secs(20);
    let result = (|| -> Result<()> {
        while !stopped.load(Ordering::Relaxed) {
            if !*acknowledged && Instant::now() >= deadline {
                return Err(JoinFailure::closed(4005, "Direct join timed out.").into());
            }
            for value in outgoing.try_iter().take(24) {
                socket.send(Message::Text(value.to_string().into()))?;
            }
            match socket.read() {
                Ok(Message::Text(text)) => {
                    let message: Value = serde_json::from_str(&text)?;
                    *acknowledged |= matches!(message["type"].as_str(), Some("welcome" | "queued"));
                    deliver(events, message)?;
                }
                Ok(Message::Binary(_)) => bail!("The game server returned invalid binary data."),
                Ok(Message::Close(close)) => {
                    let failure = match close {
                        Some(frame) => {
                            JoinFailure::closed(frame.code.into(), frame.reason.as_str())
                        }
                        None => JoinFailure::closed(1005, ""),
                    };
                    return Err(failure.into());
                }
                Ok(_) => {}
                Err(SocketError::Io(error))
                    if matches!(error.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {}
                Err(error) => return Err(error.into()),
            }
            // Flush automatic Pong replies even if the player is idle.
            socket.flush()?;
        }
        Ok(())
    })();
    let _ = socket.close(None);
    result
}

fn https_message(
    client: &Client,
    endpoint: &Endpoint,
    body: &str,
    session: Option<&str>,
) -> Result<Value> {
    ensure!(body.len() <= 32768, "Game message is too large.");
    let mut request = client
        .post(endpoint.https.clone())
        .header("Origin", &endpoint.origin)
        .header("Content-Type", "application/json")
        .body(body.to_owned());
    if let Some(session) = session {
        request = request.bearer_auth(session);
    }
    let response = request
        .send()
        .context("The game connection was interrupted.")?;
    let status = response.status().as_u16();
    if !(200..300).contains(&status) {
        let bytes = read_bounded(response, 64 * 1024).unwrap_or_default();
        let value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
        return Err(JoinFailure {
            message: error_message(status, &value),
            retryable: matches!(status, 408 | 502 | 504),
        }
        .into());
    }
    let bytes = read_bounded(response, 8 * 1024 * 1024)?;
    serde_json::from_slice(&bytes).context("The game server returned invalid data.")
}
fn run_https(
    endpoint: &Endpoint,
    token: &str,
    outgoing: &Receiver<Value>,
    events: &Sender<Result<Value, JoinFailure>>,
    stopped: &AtomicBool,
) -> Result<()> {
    let client = Client::builder()
        .user_agent(AGENT)
        .cookie_store(false)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(15))
        .connect_timeout(Duration::from_secs(8))
        .build()?;
    let mut body = json!({"join":{"type":"join","version":VERSION,"token":token}}).to_string();
    let mut session = None::<String>;
    let mut sequence = 0u64;
    let result = (|| -> Result<()> {
        while !stopped.load(Ordering::Relaxed) {
            let mut received = None;
            let mut failure = None;
            for attempt in 0..3 {
                if stopped.load(Ordering::Relaxed) {
                    break;
                }
                match https_message(&client, endpoint, &body, session.as_deref()) {
                    Ok(value) => {
                        received = Some(value);
                        break;
                    }
                    Err(error) => {
                        let error = JoinFailure::from_error(error);
                        if !error.retryable {
                            return Err(error.into());
                        }
                        failure = Some(anyhow::Error::new(error));
                        if attempt < 2 {
                            thread::sleep(Duration::from_millis(200 * (attempt + 1)));
                        }
                    }
                }
            }
            if stopped.load(Ordering::Relaxed) && received.is_none() {
                break;
            }
            let response = received
                .ok_or_else(|| failure.unwrap_or_else(|| anyhow!("The game connection closed.")))?;
            if session.is_none() {
                let id = response["id"]
                    .as_str()
                    .ok_or_else(|| anyhow!("Missing game session."))?;
                ensure!(
                    id.len() == 43
                        && id
                            .bytes()
                            .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-'),
                    "Invalid game session."
                );
                session = Some(id.into());
            }
            // A cancelled join may already have been admitted. Keep its ID
            // so the normal close path below releases its seat immediately.
            if stopped.load(Ordering::Relaxed) {
                break;
            }
            let values = response["messages"]
                .as_array()
                .ok_or_else(|| anyhow!("Missing game data."))?;
            ensure!(values.len() <= 512, "Too many game messages.");
            for value in values {
                deliver(
                    events,
                    if let Some(text) = value.as_str() {
                        serde_json::from_str(text)?
                    } else {
                        value.clone()
                    },
                )?;
            }
            if response
                .get("closed")
                .is_some_and(|v| !v.is_null() && v != false)
            {
                let close = &response["closed"];
                let code = close["code"]
                    .as_u64()
                    .and_then(|n| u16::try_from(n).ok())
                    .unwrap_or(1000);
                return Err(
                    JoinFailure::closed(code, close["reason"].as_str().unwrap_or("")).into(),
                );
            }
            thread::sleep(Duration::from_millis(35));
            let mut messages = vec![];
            let mut size = 0;
            for value in outgoing.try_iter().take(24) {
                let text = value.to_string();
                size += text.len();
                ensure!(size < 28000, "The outgoing game queue is too large.");
                messages.push(text);
            }
            sequence += 1;
            body = json!({"session":session,"sequence":sequence,"messages":messages}).to_string();
        }
        Ok(())
    })();
    if let Some(id) = session {
        let _ = https_message(
            &client,
            endpoint,
            &json!({"session":id,"close":true}).to_string(),
            Some(&id),
        );
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    fn read_request(socket: &mut TcpStream) -> (String, Value) {
        use std::io::{BufRead, BufReader, Read};
        socket
            .set_read_timeout(Some(Duration::from_secs(5)))
            .unwrap();
        let mut reader = BufReader::new(socket);
        let mut size = 0;
        let mut auth = String::new();
        for header in reader.by_ref().lines() {
            let header = header.unwrap();
            if header.is_empty() {
                break;
            }
            if let Some((name, value)) = header.split_once(':') {
                if name.eq_ignore_ascii_case("content-length") {
                    size = value.trim().parse::<usize>().unwrap();
                }
                if name.eq_ignore_ascii_case("authorization") {
                    auth = value.trim().to_owned();
                }
            }
        }
        let mut bytes = vec![0; size];
        reader.read_exact(&mut bytes).unwrap();
        (auth, serde_json::from_slice(&bytes).unwrap())
    }
    fn reply(socket: &mut TcpStream, status: &str, value: Value) {
        use std::io::Write;
        let body = value.to_string();
        write!(socket, "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", body.len(), body).unwrap();
    }
    #[test]
    fn refused_https_join_reaches_session_as_terminal_without_replaying_request() {
        use std::net::TcpListener;
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let server = std::thread::spawn(move || {
            let (mut socket, _) = listener.accept().unwrap();
            read_request(&mut socket);
            reply(
                &mut socket,
                "403 Forbidden",
                json!({"error":"Access revoked"}),
            );
        });
        let api = Api::at(&format!("http://{address}")).unwrap();
        let ticket = format!("{}.b", "a".repeat(5000));
        let transport = Transport::connect(&api, ticket, &format!("ws://{address}/")).unwrap();
        let failure = transport
            .incoming
            .recv_timeout(Duration::from_secs(5))
            .unwrap()
            .unwrap_err();
        assert!(!failure.retryable);
        assert!(failure.message.contains("Access revoked"));
        server.join().unwrap();
    }
    #[test]
    fn cancelled_http_join_closes_a_seat_admitted_while_request_was_in_flight() {
        use std::net::TcpListener;
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let (accepted, wait_for_request) = bounded(1);
        let (resume, wait_for_cancel) = bounded(1);
        let (closed, wait_for_close) = bounded(1);
        let limit = Duration::from_secs(5);
        let server = std::thread::spawn(move || {
            let id = "s".repeat(43);
            let (mut join, _) = listener.accept().unwrap();
            assert!(read_request(&mut join).1["join"].is_object());
            accepted.send(()).unwrap();
            wait_for_cancel.recv_timeout(limit).unwrap();
            reply(&mut join, "200 OK", json!({"id":id, "messages":[]}));
            let (mut close, _) = listener.accept().unwrap();
            let (auth, value) = read_request(&mut close);
            assert_eq!(auth, format!("Bearer {id}"));
            assert_eq!(value, json!({"session":id,"close":true}));
            reply(&mut close, "200 OK", json!({"messages":[]}));
            closed.send(()).unwrap();
        });
        let api = Api::at(&format!("http://{address}")).unwrap();
        let ticket = format!("{}.b", "a".repeat(5000));
        let transport = Transport::connect(&api, ticket, &format!("ws://{address}/")).unwrap();
        wait_for_request.recv_timeout(limit).unwrap();
        drop(transport);
        resume.send(()).unwrap();
        wait_for_close.recv_timeout(limit).unwrap();
        server.join().unwrap();
    }

    #[test]
    fn large_avatar_tickets_use_the_direct_https_join() {
        let overhead = websocket_join("").unwrap().len();
        let token = "a".repeat(4096 - overhead);
        assert_eq!(websocket_join(&token).unwrap().len(), 4096);
        assert!(websocket_join(&(token + "a")).is_none());
    }
    #[test]
    fn production_games_require_the_trusted_tls_server() {
        let value = Endpoint::new(SITE, "wss://epikblox-website.onrender.com/").unwrap();
        assert!(Endpoint::new(ACCOUNT_SERVICE, "wss://epikblox-website.onrender.com/").is_ok());
        assert_eq!(
            value.https.as_str(),
            "https://epikblox-website.onrender.com/api/game-transport"
        );
        for server in [
            "ws://epikblox-website.onrender.com/",
            "wss://evil.invalid/",
            "wss://epikblox-website.onrender.com.evil.invalid/",
            "wss://epikblox-website.onrender.com:444/",
            "wss://user:pass@epikblox-website.onrender.com/",
            "wss://epikblox-website.onrender.com/?token=x",
            "wss://epikblox-website.onrender.com/#x",
            "wss://epikblox-website.onrender.com/other",
            "ws://127.0.0.1:3000/",
        ] {
            assert!(Endpoint::new(SITE, server).is_err(), "{server}");
        }
    }
    #[test]
    fn insecure_fixture_connections_stay_on_loopback() {
        assert!(Endpoint::new("http://127.0.0.1:3000", "ws://127.0.0.1:4000/").is_ok());
        assert!(Endpoint::new("http://127.0.0.1:3000", "ws://evil.invalid/").is_err());
        assert!(
            Endpoint::new(
                "https://evil.invalid",
                "wss://epikblox-website.onrender.com/"
            )
            .is_err()
        );
    }
    #[test]
    fn compatibility_fallback_does_not_bypass_server_refusals() {
        for status in [301, 302, 401, 403, 429, 503] {
            let response = tungstenite::http::Response::builder()
                .status(status)
                .body(None)
                .unwrap();
            assert!(refused(&anyhow::Error::new(SocketError::Http(Box::new(
                response
            )))));
        }
        let response = tungstenite::http::Response::builder()
            .status(426)
            .body(None)
            .unwrap();
        assert!(!refused(&anyhow::Error::new(SocketError::Http(Box::new(
            response
        )))));
    }
}
