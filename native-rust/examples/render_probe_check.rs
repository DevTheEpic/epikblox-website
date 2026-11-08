// Exercise the native renderer against a real GL context. Run with the generated
// assets and an empty temporary directory on X11 or the Windows desktop runner.
#[cfg(feature = "native")]
fn main() -> anyhow::Result<()> {
    use anyhow::{Context, ensure};
    use epikblox_native::diagnostics;
    use glam::{Mat4, Quat, Vec3};
    use std::{
        ffi::{CString, c_char, c_void},
        fs,
        path::PathBuf,
    };

    unsafe extern "C" {
        fn ep_init(assets: *const c_char, w: i32, h: i32, hidden: i32, studio: i32) -> i32;
        fn ep_close();
        fn ep_render_ready() -> i32;
        fn ep_begin(color: u32);
        fn ep_world(eye: *const f32, target: *const f32);
        fn ep_preview_light(eye: *const f32);
        fn ep_instances(mesh: i32, matrices: *const f32, count: i32, color: u32);
        fn ep_world_end();
        fn ep_end();
        fn ep_capture(path: *const c_char);
        fn ep_gl_check_asset(tag: *const c_char, key: u64) -> u32;
        fn glfwGetCurrentContext() -> *mut c_void;
        #[cfg(not(windows))]
        fn glfwMakeContextCurrent(window: *mut c_void);
        fn rlGetProcAddress(name: *const c_char) -> *mut c_void;
    }
    #[cfg(windows)]
    #[link(name = "opengl32")]
    unsafe extern "system" {
        fn wglMakeCurrent(dc: *mut c_void, rc: *mut c_void) -> i32;
        fn wglGetCurrentContext() -> *mut c_void;
    }
    let assets = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("assets");
    let out = PathBuf::from(
        std::env::args_os()
            .nth(1)
            .context("Supply a temporary output folder")?,
    );
    fs::create_dir_all(&out)?;
    let profile = out.join(format!("profile-{}", uuid::Uuid::new_v4()));
    let diag = diagnostics::Session::start(&profile, false)?;
    let path = CString::new(assets.to_str().context("Invalid assets path")?)?;
    ensure!(
        unsafe { ep_init(path.as_ptr(), 800, 600, 0, 0) } != 0,
        "No graphics window"
    );
    struct Window;
    impl Drop for Window {
        fn drop(&mut self) {
            unsafe { ep_close() }
        }
    }
    let window = Window;
    let context = unsafe { glfwGetCurrentContext() };
    ensure!(!context.is_null(), "No active context");
    let transforms = [
        Mat4::from_scale_rotation_translation(
            Vec3::new(2., 1.5, 1.),
            Quat::from_rotation_y(0.3),
            Vec3::new(-1.7, 0., 0.),
        ),
        Mat4::from_scale_rotation_translation(
            Vec3::new(1., 2.2, 1.2),
            Quat::from_rotation_z(-0.4),
            Vec3::new(1.8, 0.2, -1.),
        ),
    ];
    let draw = |single: bool| {
        diagnostics::begin_frame();
        unsafe {
            ep_begin(0x203040ff);
            let eye = [0., 2.8, 8.5];
            ep_preview_light(eye.as_ptr());
            ep_world(eye.as_ptr(), [0., 0., 0.].as_ptr());
            if single {
                for m in &transforms {
                    ep_instances(1, m.to_cols_array().as_ptr(), 1, 0x37cfcfff);
                }
            } else {
                ep_instances(1, transforms.as_ptr().cast(), 2, 0x37cfcfff);
            }
            ep_world_end();
            ep_end();
        }
    };
    let capture = |name: &str| -> anyhow::Result<image::RgbImage> {
        let path = out.join(name);
        unsafe {
            ep_capture(CString::new(path.to_str().context("Invalid capture path")?)?.as_ptr())
        };
        Ok(image::open(path)?.to_rgb8())
    };
    for _ in 0..4 {
        draw(false);
    }
    let batched = capture("instanced.png")?;
    // On Windows detach through WGL directly. GLFW's TLS still points at the
    // old context, exactly the case a GLFW-only binding check would miss.
    #[cfg(windows)]
    unsafe {
        ensure!(
            wglMakeCurrent(std::ptr::null_mut(), std::ptr::null_mut()) != 0
                && wglGetCurrentContext().is_null(),
            "WGL detach failed"
        );
    }
    #[cfg(not(windows))]
    unsafe {
        glfwMakeContextCurrent(std::ptr::null_mut());
    }
    ensure!(
        unsafe { ep_render_ready() } != 0 && unsafe { glfwGetCurrentContext() } == context,
        "The previous graphics context was not recovered"
    );
    for _ in 0..4 {
        draw(true);
    }
    let singles = capture("single.png")?;
    ensure!(batched.dimensions() == singles.dimensions());
    let foreground = batched.pixels().filter(|p| p[1] > 90 && p[0] < 85).count();
    let different = batched
        .pixels()
        .zip(singles.pixels())
        .filter(|(a, b)| (0..3).any(|i| a[i].abs_diff(b[i]) > 3))
        .count();
    ensure!(
        foreground > 1000 && different < foreground / 100,
        "Batch/single mismatch: {foreground} shaded pixels, {different} changed"
    );
    let clean = unsafe { ep_gl_check_asset(c"regression_pre".as_ptr(), 0) };
    ensure!(clean == 0, "Unexpected renderer GL error {clean:#x}");
    unsafe {
        let p = rlGetProcAddress(c"glEnable".as_ptr());
        ensure!(!p.is_null(), "No glEnable entry point");
        let gl_enable: unsafe extern "system" fn(u32) = std::mem::transmute(p);
        gl_enable(0xffff_ffff);
        ensure!(
            ep_gl_check_asset(c"regression_injected_error".as_ptr(), 0) == 0x0500,
            "Invalid GL enum was not captured"
        );
    }
    drop(window);
    drop(diag);
    let mut log = String::new();
    for item in fs::read_dir(profile.join("Diagnostics"))? {
        let path = item?.path();
        if path.is_file() {
            log.push_str(&fs::read_to_string(path)?);
        }
    }
    for event in [
        "context_rebind_result",
        "gpu_frame_complete",
        "regression_injected_error",
    ] {
        ensure!(log.contains(event), "Missing diagnostic {event}");
    }
    println!(
        "Recovered the existing context. {foreground} shaded pixels, {different} changed between single and instanced draws. GL error and GPU completion checks passed."
    );
    Ok(())
}
#[cfg(not(feature = "native"))]
fn main() {}
