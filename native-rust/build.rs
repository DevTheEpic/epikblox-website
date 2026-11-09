use std::fmt::Write;
use std::path::Path;

fn phrase_table(
    nodes: &[serde_json::Value],
    parent: i32,
    next_index: &mut i32,
    table: &mut String,
) {
    for node in nodes {
        let index = *next_index;
        *next_index += 1;
        let literal = |key: &str| {
            let value = node[key].as_str().expect("Invalid Safe Chat text");
            let mut encoded = String::from("\"");
            for byte in value.bytes() {
                write!(encoded, "\\{:03o}", byte).unwrap();
            }
            encoded.push('"');
            encoded
        };
        writeln!(
            table,
            "{{{}, {}, {}}},",
            literal("id"),
            literal("text"),
            parent
        )
        .unwrap();
        phrase_table(
            node["children"]
                .as_array()
                .expect("Invalid Safe Chat children"),
            index,
            next_index,
            table,
        );
    }
}

fn main() {
    println!("cargo:rerun-if-changed=c");
    println!("cargo:rerun-if-changed=vendor/raylib");
    let phrases = "../multiplayer-server/safechat.json";
    println!("cargo:rerun-if-changed={phrases}");
    let tree: Vec<serde_json::Value> =
        serde_json::from_slice(&std::fs::read(phrases).unwrap()).unwrap();
    let output = std::env::var_os("OUT_DIR").unwrap();
    let mut table = String::new();
    phrase_table(&tree, -1, &mut 0, &mut table);
    std::fs::write(Path::new(&output).join("safe_chat_tree.inc"), table).unwrap();
    cc::Build::new()
        .files([
            "c/gameplay_motion.c",
            "c/world-motion.c",
            "c/r6_playback.c",
            "c/join_retry.c",
            "c/safe_chat.c",
        ])
        .include(&output)
        .include("c")
        .flag_if_supported("-std=c99")
        .flag_if_supported("/std:c11")
        .compile("epik_gameplay");
    if std::env::var_os("CARGO_FEATURE_NATIVE").is_none() {
        return;
    }
    let mut build = cc::Build::new();
    build
        .file("c/platform.c")
        .file("c/render_probe.c")
        .file("c/paired_gl.c")
        .file("c/ui.c")
        .file("c/input_edges.c")
        .file("c/source_editor.c")
        .file("c/audio.c")
        .file("c/avatar.c")
        .file("c/avatar_gpu.c")
        .files([
            "c/game_hud.c",
            "c/studio_ui.c",
            "c/world-effects.c",
            "c/world_water.c",
            "c/place_lighting.c",
            "c/safe_chat_menu.c",
        ])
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
            .file("c/discord_presence.c")
            .file("c/observed_swap.c")
            .define("UNICODE", None)
            .define("_UNICODE", None);
        cc::Build::new()
            .cpp(true)
            .file("c/desktop_capture.cpp")
            .flag_if_supported("/std:c++17")
            .flag_if_supported("/EHsc")
            .define("UNICODE", None)
            .define("_UNICODE", None)
            .compile("epik_desktop_capture");
        for lib in ["d3d11", "dxgi", "dwmapi"] {
            println!("cargo:rustc-link-lib=dylib={lib}");
        }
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
        println!("cargo:rustc-link-arg-bin=EpikBlox=/MANIFEST:EMBED");
        println!(
            "cargo:rustc-link-arg-bin=EpikBlox=/MANIFESTINPUT:{}",
            root.join("c/app.manifest").display()
        );
    }
    build.compile("epik_platform");
}
