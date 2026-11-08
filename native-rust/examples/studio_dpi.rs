// Run once per actual desktop content scale, e.g. Xft.dpi 96, 120 and 144.
// A magenta viewport makes gaps in the editor's edge-to-edge chrome detectable.
#[cfg(feature = "native")]
fn main() -> anyhow::Result<()> {
    use anyhow::ensure;
    use epikblox_native::{editor::Editor, service::Api, ui::Frame};
    use serde_json::json;
    use std::{
        ffi::{CString, c_char},
        path::PathBuf,
    };

    unsafe extern "C" {
        fn ep_init(assets: *const c_char, w: i32, h: i32, hidden: i32, studio: i32) -> i32;
        fn ep_poll(frame: *mut Frame);
        fn ep_begin(color: u32);
        fn ep_end();
        fn ep_fullscreen() -> i32;
        fn ep_capture(path: *const c_char);
        fn ep_close();
    }
    fn event(kind: u32, x: i32, y: i32) {
        unsafe {
            raylib_sys::PlayAutomationEvent(raylib_sys::AutomationEvent {
                frame: 0,
                type_: kind,
                params: [x, y, 0, 0],
            });
        }
    }
    let out = PathBuf::from(std::env::args_os().nth(1).expect("screenshot directory"));
    std::fs::create_dir_all(&out)?;
    let assets = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("assets");
    let asset_path = CString::new(assets.to_str().unwrap())?;
    ensure!(
        unsafe { ep_init(asset_path.as_ptr(), 1000, 680, 0, 1) } != 0,
        "Could not open Studio window"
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
    let world: serde_json::Value =
        serde_json::from_str(include_str!("../../studio/templates/join-beacon.json"))?;
    let doc = json!({"name":"DPI check","id":uuid::Uuid::new_v4().to_string(),"revision":1,"studioFormat":2,"world":world});
    let mut editor = Editor::new(Api::at("http://127.0.0.1:9")?, doc)?;
    let draw = |editor: &mut Editor| {
        let mut f = Frame::default();
        unsafe {
            ep_poll(&mut f);
            ep_begin(0xff00ffff);
        }
        editor.draw(&f, false, &assets, false);
        unsafe {
            ep_end();
        }
    };
    let native = unsafe { raylib_sys::GetWindowScaleDPI().x };
    let expected: f32 = std::env::args()
        .nth(2)
        .expect("expected native content scale")
        .parse()?;
    ensure!(
        (native - expected).abs() < 0.02,
        "Test display reports {native}, expected {expected}"
    );
    let scale = std::env::var("EPIK_UI_SCALE")
        .ok()
        .map(|s| s.parse::<f32>())
        .transpose()?
        .unwrap_or(native);

    // Deliberately use odd client sizes to catch fractional trailing pixels.
    for (index, (w, h)) in [(1013, 737), (1459, 941), (0, 0)].into_iter().enumerate() {
        unsafe {
            if index == 0 {
                raylib_sys::RestoreWindow();
            }
            if w > 0 {
                raylib_sys::SetWindowSize(w, h);
            } else {
                raylib_sys::MaximizeWindow();
            }
        }
        for _ in 0..10 {
            draw(&mut editor);
        }
        let width = unsafe { raylib_sys::GetRenderWidth() };
        let height = unsafe { raylib_sys::GetRenderHeight() };
        if w > 0 {
            ensure!(
                width == w && height == h,
                "Resize did not reach {w}×{h} ({width}×{height})"
            );
        } else {
            ensure!(
                width > 1459 && height > 941,
                "Use a maximizable window on a 1920x1080 or larger desktop, got {width}x{height}"
            );
        }

        // Choose another real Explorer row at each size; inject raw framebuffer
        // coordinates so raylib's own mouse-DPI conversion participates.
        let row = index % 2;
        let id = ["baseplate", "spawn"][row];
        let y = ((110. + 56. + (row as f32 + 1.5) * 23.) * scale).round() as i32;
        event(7, width - 15, y);
        event(6, 0, 0);
        draw(&mut editor);
        ensure!(
            editor.selected.as_deref() == Some(id),
            "Rightmost Explorer click missed {id} at native DPI {native}, {width}x{height}: {:?}",
            editor.selected
        );
        event(5, 0, 0);
        for _ in 0..3 {
            draw(&mut editor);
        }

        let file = out.join(format!("studio-{index}.png"));
        let dest = CString::new(file.to_str().unwrap())?;
        unsafe {
            ep_capture(dest.as_ptr());
        }
        let pixels = image::open(file)?.into_rgb8();
        ensure!(
            pixels.dimensions() == (width as u32, height as u32),
            "Capture has incorrect size"
        );
        let px = |x: i32, y: i32| pixels.get_pixel(x as u32, y as u32).0;
        let edge = width - 2;
        ensure!(
            px(edge, (48. * scale) as i32) == [255, 255, 255],
            "Ribbon gap at right edge"
        );
        ensure!(
            px(edge, height - 2) == [255, 255, 255],
            "Status bar gap at bottom-right"
        );
        ensure!(
            px(edge, height / 2) != [255, 0, 255],
            "Explorer/Properties gap at right edge"
        );
        ensure!(
            px(width / 3, height / 2) == [255, 0, 255],
            "The viewport is hidden"
        );
        ensure!(
            px(width - 12, y) == [212, 232, 247],
            "Clipped selected row did not reach the right edge"
        );
        let side = (width as f32 - 285. * scale).floor() as i32;
        let ink_in_row = |left: f32, top: f32, right: f32, bottom: f32| {
            let mut ink = 0;
            for py in (top * scale) as i32..(bottom * scale) as i32 {
                for x in side + (left * scale) as i32..side + (right * scale) as i32 {
                    if px(x, py).iter().all(|c| *c < 140) {
                        ink += 1;
                    }
                }
            }
            ink
        };
        ensure!(
            ink_in_row(6., 111., 112., 135.) > 15,
            "Explorer title was clipped"
        );
        let row_top = 110. + 56. + 23. * (1. + row as f32);
        ensure!(
            ink_in_row(56., row_top + 1., 175., row_top + 22.) > 15,
            "The selected object's name was clipped"
        );
        println!(
            "native={native} scale={scale} {width}x{height} selected={id} right/bottom/title OK"
        );
        if index != 1 {
            ensure!(
                unsafe { ep_fullscreen() } == 1,
                "Could not enter fullscreen"
            );
            for _ in 0..10 {
                draw(&mut editor);
            }
            ensure!(
                unsafe { ep_fullscreen() } == 0,
                "Could not leave fullscreen"
            );
            for _ in 0..10 {
                draw(&mut editor);
            }
            let restored = unsafe { (raylib_sys::GetRenderWidth(), raylib_sys::GetRenderHeight()) };
            ensure!(
                restored == (width, height),
                "F11 restored {:?} instead of {width}x{height}",
                restored
            );
        }
    }
    Ok(())
}
#[cfg(not(feature = "native"))]
fn main() {}
