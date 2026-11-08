//! Bundled website assets form the Windows page UI. The game renderer and simulation stay native.
use crate::{
    protocol::{self, Launch},
    ui::{self, Frame, Rect, Theme},
};
use anyhow::{Result, ensure};
use serde_json::{Value, json};
#[cfg(target_os = "windows")]
use std::ffi::{CString, c_char, c_void};
use std::path::Path;
#[cfg(target_os = "windows")]
use zeroize::Zeroizing;

#[cfg(target_os = "windows")]
unsafe extern "C" {
    fn ep_window_handle() -> *mut c_void;
    fn ep_site_init(
        window: *mut c_void,
        folder: *const c_char,
        origin: *const c_char,
        agent: *const c_char,
        script: *const c_char,
        cookie: *const c_char,
    ) -> i32;
    fn ep_site_tick();
    fn ep_site_probe_paint();
    fn ep_site_state() -> i32;
    fn ep_site_show(visible: i32);
    fn ep_site_pop(output: *mut c_char, capacity: i32) -> i32;
    fn ep_site_post(value: *const c_char);
    fn ep_site_retry();
    fn ep_site_close();
    fn ep_site_execute(script: *const c_char);
    fn ep_site_capture(path: *const c_char);
}
#[cfg(target_os = "windows")]
fn c(value: &str) -> CString {
    CString::new(value.replace('\0', "")).unwrap()
}
pub struct Site {
    pub status: String,
    pub error: String,
    visible: bool,
    pub loaded: bool,
    pub page: String,
    startup: std::time::Instant,
    paint_verified: bool,
    pub native_lobby: bool,
}
impl Site {
    pub fn new(dir: &Path, origin: &str, cookie: &str) -> Result<Self> {
        ensure!(
            origin == protocol::ACCOUNT_SERVICE || local_origin(origin),
            "Untrusted website origin."
        );
        #[cfg(target_os = "windows")]
        unsafe {
            let script = (include_str!("site-transport.js").to_owned()
                + "\n"
                + include_str!("site-bridge.js"))
            .replace("@@ORIGIN@@", &serde_json::to_string(origin)?)
            .replace("@@PUBLIC_ORIGIN@@", &serde_json::to_string(protocol::SITE)?)
            .replace(
                "@@VERSION@@",
                &serde_json::to_string(env!("CARGO_PKG_VERSION"))?,
            );
            let state = ep_site_init(
                ep_window_handle(),
                c(dir.to_str().unwrap_or("")).as_ptr(),
                c(origin).as_ptr(),
                c(protocol::AGENT).as_ptr(),
                c(&script).as_ptr(),
                c(cookie).as_ptr(),
            );
            if state == 2 {
                std::process::exit(0);
            }
            raylib_sys::SetTargetFPS(30);
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = (dir, cookie);
            anyhow::bail!("Website pages are supported by the Windows app.");
        }
        #[cfg(target_os = "windows")]
        Ok(Self {
            status: "Loading EpikBlox…".into(),
            error: String::new(),
            visible: true,
            loaded: false,
            page: String::new(),
            startup: std::time::Instant::now(),
            paint_verified: false,
            native_lobby: false,
        })
    }
    pub fn tick(&mut self) -> Vec<Value> {
        #[cfg(target_os = "windows")]
        let mut events = vec![];
        #[cfg(not(target_os = "windows"))]
        let events = vec![];
        #[cfg(target_os = "windows")]
        unsafe {
            ep_site_tick();
            if !self.paint_verified && !self.native_lobby { ep_site_probe_paint(); }
            for _ in 0..64 {
                let mut bytes = Zeroizing::new(vec![0u8; 65536]);
                let n = ep_site_pop(bytes.as_mut_ptr().cast(), bytes.len() as i32);
                if n <= 0 {
                    break;
                }
                if let Ok(value) = serde_json::from_slice::<Value>(&bytes[..n as usize]) {
                    match value["kind"].as_str() {
                        Some("native-lobby") => self.native_lobby = true,
                        Some("lobby-painted") => {
                            self.paint_verified = true;
                            crate::diagnostics::event("website_lobby_painted",0,1);
                        }
                        Some("loading") => self.loaded = false,
                        Some("loaded") => {
                            self.loaded = true;
                            self.page = value["path"].as_str().unwrap_or("").to_owned();
                            self.error.clear();
                        }
                        Some("error") => {
                            self.error = value["message"]
                                .as_str()
                                .unwrap_or("Could not load the website.")
                                .into()
                        }
                        Some("installing") => {
                            self.status = "Installing the website renderer…".into()
                        }
                        _ => {}
                    }
                    events.push(value);
                }
            }
        }
        if self.visible && !self.native_lobby && !self.paint_verified && self.startup.elapsed() >= std::time::Duration::from_secs(9) {
            self.native_lobby = true;
            crate::diagnostics::event("website_lobby_native_fallback",0,1);
        }
        events
    }
    pub fn show(&mut self, visible: bool) {
        if visible == self.visible {
            return;
        }
        self.visible = visible;
        #[cfg(target_os = "windows")]
        unsafe {
            ep_site_show(visible as i32);
            raylib_sys::SetTargetFPS(if visible { 30 } else { 120 });
        }
        self.post(json!({"kind":"game","active":!visible}));
    }
    pub fn post(&self, message: Value) {
        #[cfg(target_os = "windows")]
        unsafe {
            ep_site_post(c(&message.to_string()).as_ptr());
        }
        #[cfg(not(target_os = "windows"))]
        let _ = message;
    }
    pub fn reply(&self, id: u64, result: std::result::Result<Value, String>) {
        self.post(match result {
            Ok(value) => json!({"kind":"response","id":id,"ok":true,"value":value}),
            Err(error) => json!({"kind":"response","id":id,"ok":false,"error":error}),
        });
    }
    pub fn panel(&self, f: &Frame) {
        #[cfg(target_os = "windows")]
        if unsafe { ep_site_state() } == 1 {
            return;
        }
        let f = ui::begin(f);
        let theme = Theme::new(false);
        let w = f.width as f32;
        let h = f.height as f32;
        ui::fill(Rect::new(0., 0., w, h), theme.bg);
        let x = ((w - 620.) / 2.).max(24.);
        ui::label(x, h / 2. - 90., 32, w - 2. * x, "EpikBlox", theme.fg);
        ui::label(
            x,
            h / 2. - 30.,
            20,
            w - 2. * x,
            if self.error.is_empty() {
                &self.status
            } else {
                &self.error
            },
            theme.fg,
        );
        if !self.error.is_empty()
            && ui::button(1700, Rect::new(x, h / 2. + 70., 140., 38.), "Retry", true)
        {
            #[cfg(target_os = "windows")]
            unsafe {
                ep_site_retry();
            }
        }
        ui::end();
    }
    pub fn execute(&self, script: &str) {
        #[cfg(target_os = "windows")]
        unsafe {
            ep_site_execute(c(script).as_ptr());
        }
        #[cfg(not(target_os = "windows"))]
        let _ = script;
    }
    pub fn capture(&self, path: &Path) {
        #[cfg(target_os = "windows")]
        unsafe {
            ep_site_capture(c(path.to_str().unwrap_or("")).as_ptr());
        }
        #[cfg(not(target_os = "windows"))]
        let _ = path;
    }
}
impl Drop for Site {
    fn drop(&mut self) {
        #[cfg(target_os = "windows")]
        {
            crate::diagnostics::shutdown_stage(crate::diagnostics::BROWSER_SHUTDOWN);
            unsafe { ep_site_close(); }
            crate::diagnostics::shutdown_stage(crate::diagnostics::CLOSE);
        }
    }
}
pub fn local_origin(origin: &str) -> bool {
    url::Url::parse(origin).ok().is_some_and(|u| {
        u.scheme() == "http"
            && matches!(u.host_str(), Some("127.0.0.1" | "localhost"))
            && u.path() == "/"
            && u.query().is_none()
            && u.username().is_empty()
            && u.password().is_none()
    })
}
pub fn launch(value: &str, origin: &str) -> Result<Launch> {
    if value.starts_with("epikblox:") {
        return protocol::parse_launch(value);
    }
    let mut url = url::Url::parse(value)?;
    ensure!(
        url.origin().ascii_serialization() == origin
            || url.origin().ascii_serialization() == protocol::SITE,
        "Untrusted game address."
    );
    if local_origin(origin) || origin == protocol::ACCOUNT_SERVICE {
        let official = url::Url::parse(protocol::SITE)?;
        url.set_scheme(official.scheme()).unwrap();
        url.set_host(official.host_str())?;
        url.set_port(None).ok();
    }
    protocol::parse_launch(url.as_str())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_the_current_site_can_launch_the_native_player() {
        assert!(
            matches!(launch(&format!("{}/play/crossroads/",protocol::SITE),protocol::SITE),Ok(Launch::Play{game,..}) if game=="crossroads")
        );
        assert!(launch("https://other.example/play/crossroads/", protocol::SITE).is_err());
        assert!(
            matches!(launch(&format!("{}/play/crossroads/",protocol::ACCOUNT_SERVICE),protocol::ACCOUNT_SERVICE),Ok(Launch::Play{game,..}) if game=="crossroads")
        );
        assert!(matches!(
            launch(
                &format!("{}/play/crossroads/", protocol::SITE),
                protocol::ACCOUNT_SERVICE
            ),
            Ok(Launch::Play { .. })
        ));
        assert!(
            launch(
                "https://epikblox-website.onrender.com.evil.invalid/play/crossroads/",
                protocol::ACCOUNT_SERVICE
            )
            .is_err()
        );
        assert!(matches!(
            launch(
                "http://127.0.0.1:2020/play/crossroads/",
                "http://127.0.0.1:2020"
            ),
            Ok(Launch::Play { .. })
        ));
    }
}
