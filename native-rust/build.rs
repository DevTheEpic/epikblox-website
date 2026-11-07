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
        build
            .file("c/windows.c")
            .define("UNICODE", None)
            .define("_UNICODE", None);
        cc::Build::new()
            .cpp(true)
            .file("c/site.cpp")
            .flag_if_supported("/std:c++17")
            .flag_if_supported("/EHsc")
            .define("UNICODE", None)
            .define("_UNICODE", None)
            .compile("epik_site");
        for lib in [
            "shell32", "ole32", "uuid", "propsys", "crypt32", "comdlg32", "shlwapi",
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
