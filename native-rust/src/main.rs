#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]

#[cfg(feature = "native")]
fn main() {
    #[cfg(target_os = "windows")]
    unsafe {
        unsafe extern "C" {
            fn ep_site_process() -> i32;
        }
        let code = ep_site_process();
        if code >= 0 {
            std::process::exit(code);
        }
    }
    #[cfg(target_os = "windows")]
    unsafe extern "C" {
        fn ep_discord_start();
        fn ep_discord_stop();
    }
    #[cfg(target_os = "windows")]
    if std::env::var_os("EPIKBLOX_BUNDLE_PRESENCE").is_none() {
        unsafe { ep_discord_start(); }
    }
    let result = epikblox_native::display::run();
    #[cfg(target_os = "windows")]
    unsafe {
        ep_discord_stop();
    }
    if let Err(error) = result {
        eprintln!("EpikBlox: {error:#}");
        if let Some(path) = std::env::var_os("EPIK_DIAGNOSTIC") {
            let _ = std::fs::write(path, format!("{error:#}"));
        }
        #[cfg(target_os = "windows")]
        if std::env::var_os("EPIK_DIAGNOSTIC").is_none() {
            unsafe extern "C" {
                fn ep_failure(message: *const std::ffi::c_char);
            }
            let message = std::ffi::CString::new(format!("{error:#}").replace('\0', "")).unwrap();
            unsafe {
                ep_failure(message.as_ptr());
            }
        }

        std::process::exit(1);
    }
}

#[cfg(not(feature = "native"))]
fn main() {
    eprintln!("Build with the native feature to run the client.");
}
