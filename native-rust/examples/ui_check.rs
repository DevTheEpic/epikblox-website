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
        fn ep_init(assets: *const c_char, w: i32, h: i32, hidden: i32) -> i32;
        fn ep_poll(frame: *mut Frame);
        fn ep_begin(color: u32);
        fn ep_end();
        fn ep_capture(path: *const c_char);
        fn ep_close();
        fn ep_world(eye: *const f32, target: *const f32);
        fn ep_world_end();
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
    let api = Api::at(origin)?;
    let mut user = api.login("NativeUiFixture", "fixture-only", "")?;
    ensure!(
        unsafe { ep_init(c(assets.to_str().unwrap()).as_ptr(), 1280, 900, 0) } == 1,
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
    let mut lobby = Lobby::new(api.clone(), &out.join("userdata"), &assets, false);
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
            event(7, x, y);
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
    ]
    .into_iter()
    .enumerate()
    {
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
        position: glam::Vec3::new(0., 4., 14.),
        target: glam::Vec3::new(0., 2., 0.),
        ..Default::default()
    };
    let editor_frame = |editor: &mut epikblox_native::editor::Editor,
                        click: Option<(i32, i32)>|
     -> anyhow::Result<()> {
        if let Some((x, y)) = click {
            event(7, x, y);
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
        editor.draw(&frame, false);
        unsafe {
            ep_end();
        }
        if click.is_some() {
            event(5, 0, 0);
        }
        Ok(())
    };
    editor_frame(&mut editor, Some((145, 70)))?;
    editor_frame(&mut editor, None)?;
    editor_frame(&mut editor, Some((640, 450)))?;
    editor_frame(&mut editor, None)?;
    ensure!(
        editor.selected.as_deref() == Some("ui-brick"),
        "Native editor did not select the brick under the cursor"
    );
    editor_frame(&mut editor, Some((1060, 246)))?;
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
    editor_frame(&mut editor, Some((1110, 502)))?;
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
