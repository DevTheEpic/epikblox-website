#[cfg(feature = "native")]
fn main() -> anyhow::Result<()> {
    use anyhow::ensure;
    use epikblox_native::{
        lobby::{Command, Lobby, Page},
        service::Api,
        ui::Frame,
    };
    use std::{
        ffi::{CString, c_char},
        path::PathBuf,
    };
    unsafe extern "C" {
        fn ep_init(assets: *const c_char, w: i32, h: i32, hidden: i32, studio: i32) -> i32;
        fn ep_poll(frame: *mut Frame);
        fn ep_begin(color: u32);
        fn ep_end();
        fn ep_capture(path: *const c_char);
        fn ep_close();
        fn ep_world(eye: *const f32, target: *const f32);
        fn ep_world_end();
        fn ep_sky(eye: *const f32, target: *const f32, night: i32);
        fn ep_instances(mesh: i32, matrices: *const f32, count: i32, color: u32);
    }
    fn c(s: &str) -> CString {
        CString::new(s).unwrap()
    }
    let args: Vec<_> = std::env::args().skip(1).collect();
    let origin = args
        .first()
        .ok_or_else(|| anyhow::anyhow!("Missing fixture URL"))?;
    let url = url::Url::parse(origin)?;
    ensure!(
        url.scheme() == "http"
            && url
                .host_str()
                .is_some_and(|h| h == "127.0.0.1" || h == "localhost"),
        "UI checks require a local fixture service."
    );
    let out = PathBuf::from(
        args.get(1)
            .ok_or_else(|| anyhow::anyhow!("Missing screenshot folder"))?,
    );
    std::fs::create_dir_all(&out)?;
    let assets = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("assets");
    epikblox_native::assets::verify(&assets)?;
    let scale = std::env::var("EPIK_UI_SCALE")
        .ok()
        .and_then(|v| v.parse::<f32>().ok())
        .unwrap_or(1.);
    let api = Api::at(origin)?;
    let mut user = api.login("NativeUiFixture", "fixture-only", "")?;
    ensure!(
        unsafe {
            ep_init(
                c(assets.to_str().unwrap()).as_ptr(),
                (1280. * scale) as i32,
                (900. * scale) as i32,
                0,
                0,
            )
        } == 1,
        "Could not open UI test window"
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
    let mut lobby = Lobby::new(api.clone(), &out.join("userdata"), &assets);
    fn event(kind: u32, a: i32, b: i32) {
        unsafe {
            raylib_sys::PlayAutomationEvent(raylib_sys::AutomationEvent {
                frame: 0,
                type_: kind,
                params: [a, b, 0, 0],
            });
        }
    }
    let draw = |lobby: &mut Lobby,
                user: &mut serde_json::Value,
                click: Option<(i32, i32)>,
                name: Option<&str>|
     -> anyhow::Result<Vec<Command>> {
        if let Some((x, y)) = click {
            event(7, (x as f32 * scale) as i32, (y as f32 * scale) as i32);
            event(6, 0, 0);
        }
        let mut frame = Frame::default();
        unsafe {
            ep_poll(&mut frame);
            ep_begin(0xffffffff);
        }
        let commands = lobby.draw(&frame, user, false, "", false);
        unsafe {
            ep_end();
        }
        if let Some(name) = name {
            unsafe {
                ep_capture(c(out.join(name).to_str().unwrap()).as_ptr());
            }
        }
        if click.is_some() {
            event(5, 0, 0);
        }
        Ok(commands)
    };
    for (index, page) in [
        Page::Home,
        Page::Games,
        Page::Game("crossroads".into()),
        Page::Friends,
        Page::Profile(900),
        Page::Catalog,
        Page::Inventory(900),
        Page::Avatar,
        Page::Settings,
        Page::Chat(901),
        Page::Bobux,
        Page::Legal(true),
        Page::Info("news".into()),
        Page::Info("parents".into()),
        Page::Info("downloads".into()),
        Page::Create,
        Page::Admin,
    ]
    .into_iter()
    .enumerate()
    {
        if std::env::var_os("EPIK_UI_QUICK").is_some() && ![0, 3, 6].contains(&index) {
            continue;
        }
        lobby.sync_user(&user);
        lobby.navigate(page);
        for _ in 0..180 {
            for command in draw(&mut lobby, &mut user, None, None)? {
                if matches!(command, Command::RefreshUser) {
                    user = api.json(reqwest::Method::GET, "/api/me", None)?;
                }
            }
        }
        draw(
            &mut lobby,
            &mut user,
            None,
            Some(&format!("native-page-{index:02}.png")),
        )?;
    }
    fn check_join(
        api: &Api,
        target: epikblox_native::service::GameRequest,
        assets: &std::path::Path,
        out: &std::path::Path,
    ) -> anyhow::Result<()> {
        use epikblox_native::{
            camera::Camera, display::Scene, service::prepare_game, session::GameSession,
        };
        use std::time::{Duration, Instant};
        let prepared = prepare_game(api, target, assets)?;
        let mut game = GameSession::new(prepared)?;
        let mut scene = Scene::load(assets, &game.physics.map, api.clone())?;
        let mut camera = Camera::default();
        let start = Instant::now();
        while start.elapsed() < Duration::from_secs(3) {
            let mut frame = Frame::default();
            unsafe {
                ep_poll(&mut frame);
                ep_begin(0xffffffff);
            }
            let now = Instant::now();
            game.poll(now);
            ensure!(
                game.failure.is_none(),
                "Native UI join failed: {:?}",
                game.failure
            );
            let (head, wanted) = camera.desired(game.physics.position());
            let safe = game.physics.camera(head, wanted);
            camera.place(game.physics.position(), safe);
            unsafe {
                ep_sky(
                    camera.position.to_array().as_ptr(),
                    camera.target.to_array().as_ptr(),
                    0,
                );
                ep_world(
                    camera.position.to_array().as_ptr(),
                    camera.target.to_array().as_ptr(),
                );
            }
            scene.render(&mut game, &camera, now, frame.dt);
            unsafe {
                ep_world_end();
                ep_end();
            }
        }
        ensure!(
            game.connected(),
            "The native Play action never received a welcome from the real game server."
        );
        unsafe {
            ep_capture(c(out.to_str().unwrap()).as_ptr());
        }
        Ok(())
    }
    lobby.navigate(Page::Home);
    for _ in 0..30 {
        draw(&mut lobby, &mut user, None, None)?;
    }
    // Use the native chat dock and input field against the existing chat handler.
    draw(&mut lobby, &mut user, Some((1100, 883)), None)?;
    draw(&mut lobby, &mut user, None, None)?;
    draw(&mut lobby, &mut user, Some((1010, 520)), None)?;
    for _ in 0..30 {
        draw(&mut lobby, &mut user, None, None)?;
    }
    draw(&mut lobby, &mut user, Some((1010, 823)), None)?;
    draw(&mut lobby, &mut user, None, None)?;
    unsafe {
        raylib_sys::SetClipboardText(c("Native dock hi").as_ptr());
    }
    event(2, 341, 0);
    event(2, 86, 0);
    draw(&mut lobby, &mut user, None, None)?;
    event(1, 86, 0);
    event(1, 341, 0);
    draw(&mut lobby, &mut user, None, None)?;
    draw(&mut lobby, &mut user, Some((1220, 823)), None)?;
    for _ in 0..80 {
        draw(&mut lobby, &mut user, None, None)?;
    }
    draw(&mut lobby, &mut user, None, Some("native-chat-dock.png"))?;
    let chat = api.json(reqwest::Method::GET, "/api/chat?playerId=901", None)?;
    ensure!(
        chat["messages"]
            .as_array()
            .is_some_and(|m| m.iter().any(|m| m["text"] == "Native dock hi")),
        "Native dock did not send the composed message"
    );
    draw(&mut lobby, &mut user, Some((1238, 464)), None)?;
    draw(&mut lobby, &mut user, None, None)?;
    // The header search uses the same native text controls.
    draw(&mut lobby, &mut user, Some((800, 28)), None)?;
    draw(&mut lobby, &mut user, None, None)?;
    unsafe {
        raylib_sys::SetClipboardText(c("cross").as_ptr());
    }
    event(2, 341, 0);
    event(2, 86, 0);
    draw(&mut lobby, &mut user, None, None)?;
    event(1, 86, 0);
    event(1, 341, 0);
    draw(&mut lobby, &mut user, None, None)?;
    event(2, 257, 0);
    draw(&mut lobby, &mut user, None, None)?;
    event(1, 257, 0);
    for _ in 0..60 {
        draw(&mut lobby, &mut user, None, None)?;
    }
    draw(&mut lobby, &mut user, None, Some("native-search.png"))?;
    lobby.navigate(Page::Home);
    for _ in 0..10 {
        draw(&mut lobby, &mut user, None, None)?;
    }
    let command = draw(&mut lobby, &mut user, Some((332, 805)), None)?
        .into_iter()
        .find_map(|c| {
            if let Command::Play(target) = c {
                Some(target)
            } else {
                None
            }
        })
        .ok_or_else(|| anyhow::anyhow!("Recent Games Play did not start a game"))?;
    ensure!(
        command.game == "crossroads",
        "Recent Games selected the wrong game"
    );
    check_join(&api, command, &assets, &out.join("native-joined-game.png"))?;
    lobby.navigate(Page::Game("community-1001".into()));
    for _ in 0..180 {
        draw(&mut lobby, &mut user, None, None)?;
    }
    let command = draw(&mut lobby, &mut user, Some((1010, 252)), None)?
        .into_iter()
        .find_map(|c| {
            if let Command::Play(target) = c {
                Some(target)
            } else {
                None
            }
        })
        .ok_or_else(|| anyhow::anyhow!("Community Play did not start a game"))?;
    ensure!(
        command.game == "community:1001:1",
        "Community game revision was not resolved"
    );
    check_join(
        &api,
        command,
        &assets,
        &out.join("native-joined-community.png"),
    )?;
    println!(
        "Recent Games and community Play buttons joined and rendered real multiplayer sessions."
    );
    println!(
        "Native chat dock sent a real private message and the header search rendered results."
    );
    lobby.navigate(Page::Catalog);
    for _ in 0..10 {
        draw(&mut lobby, &mut user, None, None)?;
    }
    // First free item: Get, then the real purchase confirmation.
    draw(&mut lobby, &mut user, Some((500, 482)), None)?;
    draw(&mut lobby, &mut user, None, None)?;
    draw(&mut lobby, &mut user, Some((748, 529)), None)?;
    for _ in 0..100 {
        for command in draw(&mut lobby, &mut user, None, None)? {
            if matches!(command, Command::RefreshUser) {
                user = api.json(reqwest::Method::GET, "/api/me", None)?;
            }
        }
    }
    let catalog = api.json(reqwest::Method::GET, "/api/catalog", None)?;
    ensure!(
        catalog["owned"]
            .as_array()
            .is_some_and(|a| a.iter().any(|id| id == "cone")),
        "Native catalog purchase did not reach the account service"
    );
    // Keep both themes in the render artifacts.
    lobby.navigate(Page::Home);
    lobby.dark = true;
    for _ in 0..30 {
        draw(&mut lobby, &mut user, None, None)?;
    }
    draw(&mut lobby, &mut user, None, Some("native-home-dark.png"))?;
    let build_id = "22345678-1234-4234-9234-123456789012";
    let document = api.json(
        reqwest::Method::GET,
        &format!("/api/build/games/{build_id}"),
        None,
    )?;
    let mut editor = epikblox_native::editor::Editor::new(api.clone(), document)?;
    let camera = epikblox_native::camera::Camera {
        yaw: 0.,
        pitch: -2_f32.atan2(14.),
        position: glam::Vec3::new(0., 4., 14.),
        target: glam::Vec3::new(0., 2., 0.),
        ..Default::default()
    };
    let editor_frame = |editor: &mut epikblox_native::editor::Editor,
                        click: Option<(i32, i32)>|
     -> anyhow::Result<()> {
        if let Some((x, y)) = click {
            event(7, (x as f32 * scale) as i32, (y as f32 * scale) as i32);
            event(6, 0, 0);
        }
        let mut frame = Frame::default();
        unsafe {
            ep_poll(&mut frame);
            ep_begin(0x89b9dcff);
            ep_world(
                camera.position.to_array().as_ptr(),
                camera.target.to_array().as_ptr(),
            );
        }
        let map = epikblox_native::service::map_from_build(&editor.document["world"])?;
        for part in &map.parts {
            let matrix = glam::Mat4::from_scale_rotation_translation(
                part.s.into(),
                glam::Quat::from_array(part.q),
                part.p.into(),
            );
            unsafe {
                ep_instances(1, matrix.to_cols_array().as_ptr(), 1, part.rgba());
            }
        }
        unsafe {
            ep_world_end();
        }
        editor.world_click(&frame, &camera, &map);
        editor.draw(&frame, false, &assets, false);
        unsafe {
            ep_end();
        }
        if click.is_some() {
            event(5, 0, 0);
        }
        Ok(())
    };
    editor_frame(&mut editor, Some((44, 62)))?;
    editor_frame(&mut editor, None)?;
    editor_frame(&mut editor, Some((640, 450)))?;
    editor_frame(&mut editor, None)?;
    ensure!(
        editor.selected.as_deref() == Some("ui-brick"),
        "Native editor did not select the brick under the cursor"
    );
    editor_frame(&mut editor, Some((1042, 615)))?;
    editor_frame(&mut editor, None)?;
    event(2, 341, 0);
    event(2, 65, 0);
    editor_frame(&mut editor, None)?;
    event(1, 65, 0);
    event(1, 341, 0);
    editor_frame(&mut editor, None)?;
    unsafe {
        raylib_sys::SetClipboardText(c("4").as_ptr());
    }
    event(2, 341, 0);
    event(2, 86, 0);
    editor_frame(&mut editor, None)?;
    event(1, 86, 0);
    event(1, 341, 0);
    editor_frame(&mut editor, None)?;
    editor_frame(&mut editor, Some((1120, 787)))?; // Apply Part to the local edit document.
    editor_frame(&mut editor, None)?;
    let draft = api.json(reqwest::Method::GET, &format!("/api/build/games/{build_id}"), None)?;
    ensure!(draft["world"]["parts"].as_array().unwrap().iter().any(
        |part| part["id"] == "ui-brick" && part["p"][0] != 4.
    ), "Applying an edit saved the draft without an explicit Save");
    editor_frame(&mut editor, Some((444, 62)))?; // Save the edited draft.
    for _ in 0..120 {
        editor_frame(&mut editor, None)?;
    }
    let saved = api.json(
        reqwest::Method::GET,
        &format!("/api/build/games/{build_id}"),
        None,
    )?;
    ensure!(
        saved["world"]["parts"]
            .as_array()
            .unwrap()
            .iter()
            .any(|p| p["id"] == "ui-brick" && p["p"][0] == 4.),
        "Native property editing did not save the position"
    );
    unsafe {
        ep_capture(c(out.join("native-editor.png").to_str().unwrap()).as_ptr());
    }
    println!("Native editor selection, text input and saved transforms passed.");
    println!("Native page navigation, account data and catalog purchase passed.");
    Ok(())
}
#[cfg(not(feature = "native"))]
fn main() {}
