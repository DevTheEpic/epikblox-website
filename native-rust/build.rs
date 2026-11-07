fn main() {
    println!("cargo:rerun-if-changed=c");
    println!("cargo:rerun-if-changed=vendor/raylib");
    if std::env::var_os("CARGO_FEATURE_NATIVE").is_none() {
        return;
    }
    let mut build = cc::Build::new();
    build
        .file("c/platform.c")
        .file("c/ui.c")
        .file("c/audio.c")
        .file("c/avatar.c")
        .include("c")
        .include("vendor/raylib")
        .flag_if_supported("-std=c99")
        .flag_if_supported("/std:c11");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        let root = std::path::PathBuf::from(std::env::var_os("CARGO_MANIFEST_DIR").unwrap());
        let cef = std::path::PathBuf::from(
            std::fs::read_to_string(root.join("site-tools/cef-root.txt"))
                .expect("Run prepare-site.py before building Windows")
                .trim(),
        );
        build
            .file("c/windows.c")
            .define("UNICODE", None)
            .define("_UNICODE", None);
        cc::Build::new()
            .cpp(true)
            .file("c/site.cpp")
            .include(&cef)
            .flag_if_supported("/std:c++20")
            .flag_if_supported("/EHsc")
            .define("UNICODE", None)
            .define("_UNICODE", None)
            .compile("epik_site");
        println!(
            "cargo:rustc-link-search=native={}",
            cef.join("Release").display()
        );
        println!(
            "cargo:rustc-link-search=native={}",
            root.join("site-tools/build/libcef_dll_wrapper").display()
        );
        println!("cargo:rustc-link-lib=static=libcef_dll_wrapper");
        println!("cargo:rustc-link-lib=dylib=libcef");
        for lib in [
            "advapi32", "shell32", "ole32", "uuid", "propsys", "crypt32", "comdlg32", "shlwapi",
        ] {
            println!("cargo:rustc-link-lib={lib}");
        }
        let root = std::path::PathBuf::from(std::env::var_os("CARGO_MANIFEST_DIR").unwrap());
        let resource =
            std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap()).join("app.res");
        let result = std::process::Command::new("rc.exe")
            .arg("/nologo")
            .arg(format!("/I{}", root.display()))
            .arg(format!("/fo{}", resource.display()))
            .arg(root.join("c/app.rc"))
            .status()
            .expect("Windows resource compiler is missing");
        assert!(result.success(), "Windows app resources could not compile");
        println!("cargo:rustc-link-arg-bin=EpikBlox={}", resource.display());
    }
    build.compile("epik_platform");
}
