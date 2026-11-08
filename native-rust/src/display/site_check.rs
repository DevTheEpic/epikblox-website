use super::*;
use std::time::Duration;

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
        match self.phase {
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
                        unsafe {
                            ep_capture(
                                c(self
                                    .output
                                    .join("native-game-from-website.png")
                                    .to_str()
                                    .unwrap())
                                .as_ptr(),
                            );
                        }
                        ensure!(
                            app.session_file.is_file(),
                            "Website login was not saved for restart."
                        );
                        app.toggle_game_gui();
                        self.phase = 6;
                    }
                }
            }
            6 => {
                ensure!(!app.gui, "F10 did not hide the native game HUD.");
                unsafe {
                    ep_capture(
                        c(self
                            .output
                            .join("native-game-gui-hidden.png")
                            .to_str()
                            .unwrap())
                        .as_ptr(),
                    );
                }
                app.toggle_game_gui();
                self.phase = 7;
            }
            7 => {
                ensure!(app.gui, "F10 did not restore the native game HUD.");
                unsafe {
                    ep_capture(
                        c(self
                            .output
                            .join("native-game-gui-restored.png")
                            .to_str()
                            .unwrap())
                        .as_ptr(),
                    );
                }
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
