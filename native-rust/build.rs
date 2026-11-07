fn main() {
    println!("cargo:rerun-if-changed=c");
    println!("cargo:rerun-if-changed=vendor/raylib");
    if std::env::var_os("CARGO_FEATURE_NATIVE").is_none() {
        return;
    }
    let mut build = cc::Build::new();
    build
        .file("c/platform.c")
        .include("c")
        .include("vendor/raylib")
        .flag_if_supported("-std=c99")
        .flag_if_supported("/std:c11");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        build
            .file("c/windows.c")
            .define("UNICODE", None)
            .define("_UNICODE", None);
        for lib in ["shell32", "ole32", "uuid", "propsys", "crypt32"] {
            println!("cargo:rustc-link-lib={lib}");
        }
    }
    build.compile("epik_platform");
}
