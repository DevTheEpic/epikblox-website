use super::*;
use std::time::Duration;

// Exercise the actual GLFW/Win32 key path after the website gives its window
// back to gameplay. Messages go only to the focused native fixture window.
struct WalkKey {
    #[cfg(windows)]
    window: *mut std::ffi::c_void,
}
#[cfg(windows)]
#[link(name = "user32")]
unsafe extern "system" {
    fn GetForegroundWindow() -> *mut std::ffi::c_void;
    fn GetFocus() -> *mut std::ffi::c_void;
    fn PostMessageW(window: *mut std::ffi::c_void, message: u32, key: usize, detail: isize) -> i32;
}
impl WalkKey {
    fn press() -> Result<Self> {
        #[cfg(windows)]
        {
            unsafe extern "C" {
                fn ep_window_handle() -> *mut std::ffi::c_void;
            }
            let window = unsafe { ep_window_handle() };
            ensure!(
                !window.is_null()
                    && unsafe { GetForegroundWindow() == window && GetFocus() == window },
                "Native game window did not receive keyboard focus after Play."
            );
            // VK_W, scan code 0x11, one key press.
            ensure!(
                unsafe { PostMessageW(window, 0x0100, 0x57, 0x00110001) } != 0,
                "Could not deliver fixture movement key."
            );
            Ok(Self { window })
        }
        #[cfg(not(windows))]
        anyhow::bail!("Native window handoff requires Windows.")
    }
}
impl Drop for WalkKey {
    fn drop(&mut self) {
        #[cfg(windows)]
        unsafe {
            PostMessageW(self.window, 0x0101, 0x57, 0xc0110001u32 as isize);
        }
    }
}

pub(super) struct Check {
    output: PathBuf,
    resume: bool,
    phase: u8,
    started: Instant,
    phase_at: Instant,
    captured: bool,
    diagnosed: bool,
    logged_out: bool,
    relaunch: Option<std::process::Child>,
    relaunch_epoch: u64,
    chat_sent: bool,
    walk_key: Option<WalkKey>,
    client_start: Vec3,
    server_start: Vec3,
    presents: u8,
}
impl Check {
    pub(super) fn new(output: PathBuf, resume: bool, origin: &str) -> Result<Self> {
        ensure!(
            crate::site::local_origin(origin),
            "Website checks require an isolated local account service."
        );
        std::fs::create_dir_all(&output)?;
        Ok(Self {
            output,
            resume,
            phase: 0,
            started: Instant::now(),
            phase_at: Instant::now(),
            captured: false,
            diagnosed: false,
            logged_out: false,
            relaunch: None,
            relaunch_epoch: 0,
            chat_sent: false,
            walk_key: None,
            client_start: Vec3::ZERO,
            server_start: Vec3::ZERO,
            presents: 0,
        })
    }
    pub(super) fn event(&mut self, event: &Value) -> Result<bool> {
        if event["kind"] == "error" {
            anyhow::bail!("Website check: {}", event["message"]);
        }
        if event["kind"] == "capture" {
            ensure!(event["ok"] == true, "Website preview capture failed.");
            self.captured = true;
        }
        let message = &event["message"];
        if message["action"] == "session" && message["loggedIn"] == false && event["cookie"] == "" {
            self.logged_out = true;
        }
        if message["action"] == "diagnostic" {
            ensure!(
                message["version"] == env!("CARGO_PKG_VERSION")
                    && message["native"] == true
                    && message["bundled"] == true,
                "The website-to-player bridge did not load."
            );
            self.diagnosed = true;
            return Ok(true);
        }
        Ok(false)
    }
    // Capture after both buffers have presented the requested visual state.
    fn buffers_presented(&mut self) -> bool {
        self.presents += 1;
        if self.presents < 2 {
            return false;
        }
        self.presents = 0;
        true
    }
    fn capture_game(&self, name: &str) {
        unsafe {
            ep_capture(c(self.output.join(name).to_str().unwrap()).as_ptr());
        }
    }
    pub(super) fn tick(&mut self, app: &mut App, site: &crate::site::Site) -> Result<bool> {
        ensure!(
            self.started.elapsed() < Duration::from_secs(100),
            "Website check timed out at phase {}, account={}, busy={}, renderer={}, page={}, error={}",
            self.phase,
            app.user["loggedIn"],
            app.busy,
            site.loaded,
            site.page,
            site.error
        );
        let phase = self.phase;
        match phase {
            0 if site.loaded && site.page == if self.resume { "/home" } else { "/signup" } => {
                site.capture(&self.output.join("website-initial.png"));
                if !self.resume {
                    site.execute("const loginLink=document.createElement('a');loginLink.href='https://epikblox-website.justusguy421.workers.dev/login';loginLink.textContent='Log in';document.body.append(loginLink);loginLink.click()");
                    self.phase = 5;
                } else {
                    self.phase = 1;
                }
                self.phase_at = Instant::now();
            }
            5 if site.loaded && site.page == "/login" => {
                // Submit a real browser form and follow the server redirect.
                // The old fetch-only check missed login escaping into a browser.
                site.execute("const login=document.createElement('form');login.method='post';login.action='https://epikblox-website.justusguy421.workers.dev/login';for(const [name,value]of Object.entries({identifier:'NativeUiFixture',password:'fixture-only'})){const input=document.createElement('input');input.name=name;input.value=value;login.append(input);}document.body.append(login);login.requestSubmit()");
                self.phase = 1;
                self.phase_at = Instant::now();
            }
            1 if app.user["loggedIn"] == true
                && !app.busy
                && site.loaded
                && site.page == "/home"
                && self.phase_at.elapsed() > Duration::from_secs(2) =>
            {
                self.captured = false;
                site.execute("window.epikNativeTransport.postMessage({action:'diagnostic',native:document.documentElement.dataset.epikApp==='desktop',version:window.epikNativePlayer?.version,bundled:!!document.getElementById('HomeContainer'),href:location.href})");
                site.capture(&self.output.join(if self.resume {
                    "website-restored.png"
                } else {
                    "website-pages.png"
                }));
                self.phase = 2;
            }
            2 if self.diagnosed && self.captured => {
                if self.resume {
                    self.logged_out = false;
                    site.execute("const form=document.createElement('form');form.method='post';form.action='/logout';document.body.append(form);form.requestSubmit()");
                    self.phase = 4;
                } else {
                    site.execute("const link=document.createElement('a');link.href='/play/crossroads/';link.textContent='Play';document.body.append(link);link.click()");
                    self.phase = 3;
                }
                self.phase_at = Instant::now();
            }
            3 => {
                if let Some(game) = &mut app.game {
                    ensure!(
                        game.failure.is_none(),
                        "The website Play button could not join: {:?}",
                        game.failure
                    );
                    if game.connected() && self.phase_at.elapsed() > Duration::from_secs(2) {
                        ensure!(app.scene.is_some(), "The native renderer did not start.");
                        if self.relaunch.is_none() {
                            self.relaunch_epoch = app.auth_epoch;
                            self.relaunch = Some(
                                std::process::Command::new(std::env::current_exe()?)
                                    .arg(format!("--service={}", app.api.origin()))
                                    .arg(format!(
                                        "--data-dir={}",
                                        app.session_file.parent().unwrap().display()
                                    ))
                                    .args(crate::diagnostics::capture_commit().map(|_| "--capture-next-game"))
                                    .arg("epikblox://play?game=crossroads")
                                    .spawn()?,
                            );
                            return Ok(false);
                        }
                        let finished = self.relaunch.as_mut().unwrap().try_wait()?;
                        if let Some(code) = finished {
                            ensure!(
                                code.success(),
                                "The second launch could not forward to the running app."
                            );
                        }
                        if finished.is_none() || app.auth_epoch <= self.relaunch_epoch || app.busy {
                            return Ok(false);
                        }
                        let player = game.my_player.as_ref().context("Missing native avatar.")?;
                        ensure!(
                            player
                                .colors
                                .get("torso")
                                .is_some_and(|color| color == "#0d69ac"),
                            "Native avatar lost its account body colors."
                        );
                        let appearance = app.scene.as_mut().unwrap().appearances.get(
                            &player.name,
                            &format!(
                                "{}:{}",
                                player.extra.get("equippedItems").unwrap_or(&Value::Null),
                                player.extra.get("face").unwrap_or(&Value::Null)
                            ),
                        );
                        if appearance.shirt.is_none()
                            || appearance.pants.is_none()
                            || appearance.accessories.is_empty()
                        {
                            return Ok(false);
                        }
                        if !self.chat_sent {
                            game.send_chat("Hello from the native player")?;
                            self.chat_sent = true;
                            return Ok(false);
                        }
                        if !game
                            .chat
                            .iter()
                            .any(|line| line.text == "Hello from the native player")
                        {
                            return Ok(false);
                        }
                        ensure!(
                            app.gui
                                && app.players_visible
                                && app.chat_visible
                                && !game.tools.is_empty(),
                            "The native game HUD did not start visible."
                        );
                        if !self.buffers_presented() {
                            return Ok(false);
                        }
                        self.capture_game("native-game-from-website.png");
                        ensure!(
                            app.session_file.is_file(),
                            "Website login was not saved for restart."
                        );
                        self.client_start = game.physics.position();
                        self.server_start = Vec3::from(game.my_player.as_ref().unwrap().p);
                        self.walk_key = Some(WalkKey::press()?);
                        self.phase = 8;
                        self.phase_at = Instant::now();
                    }
                }
            }
            8 => {
                let game = app
                    .game
                    .as_ref()
                    .context("Game closed during walking check.")?;
                let client = game.physics.position() - self.client_start;
                let server = Vec3::from(game.my_player.as_ref().context("Missing local player")?.p)
                    - self.server_start;
                let (client_travel, server_travel) =
                    (client.x.hypot(client.z), server.x.hypot(server.z));
                ensure!(
                    self.phase_at.elapsed() < Duration::from_secs(8),
                    "Native W input failed to move the player (client {client_travel:.2}, server {server_travel:.2} studs)."
                );
                if client_travel < 1.0 || server_travel < 0.5 {
                    return Ok(false);
                }
                self.walk_key.take();
                self.phase = 9;
                println!(
                    "Native W input moved the predicted player {client_travel:.2} studs and the server player {server_travel:.2} studs."
                );
            }
            9 if self.buffers_presented() => {
                self.capture_game("native-game-after-walk.png");
                app.toggle_game_gui();
                self.phase = 6;
            }
            6 if self.buffers_presented() => {
                ensure!(!app.gui, "F10 did not hide the native game HUD.");
                self.capture_game("native-game-gui-hidden.png");
                app.toggle_game_gui();
                self.phase = 7;
            }
            7 if self.buffers_presented() => {
                ensure!(app.gui, "F10 did not restore the native game HUD.");
                self.capture_game("native-game-gui-restored.png");
                println!(
                    "Website sign-in and Play joined native multiplayer; clothing, accessories, chat, game HUD, GUI restore and external protocol handoff passed."
                );
                return Ok(true);
            }
            4 if self.logged_out && app.user["loggedIn"] != true && !app.busy => {
                ensure!(
                    !app.session_file.exists(),
                    "Log out retained the saved native session."
                );
                ensure!(
                    app.api.current_user()?["loggedIn"] != true,
                    "The native player stayed authenticated after website logout."
                );
                println!(
                    "Website sign-in survived process restart; website logout cleared browser/native authentication."
                );
                return Ok(true);
            }
            _ => {}
        }
        Ok(false)
    }
}

impl Drop for Check {
    fn drop(&mut self) {
        if let Some(child) = self.relaunch.as_mut() {
            if child.try_wait().ok().flatten().is_none() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }
}
