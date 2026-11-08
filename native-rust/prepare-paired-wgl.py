"""Prepare a temporary, SHA-checked build dependency for the Windows diagnostic."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import tarfile

CRATE = "raylib-sys-6.0.0"
CRATE_SHA = "36be0f95d9ea818847eedf4a6a73cbd5331db5a558069747dae827ac3c12fdf8"
WGL_SHA = "48c2cad35265f7311146182ec4ad811f551929cb6847ef3a0653abbedec88bf8"
WGL = "raylib/src/external/glfw/src/wgl_context.c"
WIN32_WINDOW = "raylib/src/external/glfw/src/win32_window.c"
WIN32_WINDOW_SHA = "b7ab5cfb53bb86688033699859399f2a90433e08e6d1aa2dba19c15be8db7fb6"

def checked_replace(source, old, new):
    if source.count(old) != 1:
        raise ValueError("Expected exactly one pinned GLFW anchor: " + old)
    return source.replace(old, new)

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="New private directory for this build")
    args = parser.parse_args()
    cargo_home = Path(os.environ.get("CARGO_HOME", Path.home() / ".cargo"))
    archive = next((p for p in (cargo_home / "registry" / "cache").glob("*/" + CRATE + ".crate")
                    if hashlib.sha256(p.read_bytes()).hexdigest() == CRATE_SHA), None)
    if archive is None:
        raise SystemExit("Run cargo fetch --locked for the native crate first.")
    out = args.output.resolve()
    out.mkdir(parents=True, exist_ok=False)
    # Trust only the exact upstream archive identified by Cargo.lock.
    with tarfile.open(archive, "r:gz") as tar:
        tar.extractall(out, filter="data")
    crate = out / CRATE
    wgl = crate / WGL
    if hashlib.sha256(wgl.read_bytes()).hexdigest() != WGL_SHA:
        raise SystemExit("Unexpected GLFW source")
    src = checked_replace(wgl.read_text(encoding="utf-8"), "#include <assert.h>",
                          '#include <assert.h>\n#include "epik_wgl_swap_observation.inl"')
    src = checked_replace(src, "    SwapBuffers(window->context.wgl.dc);",
                         "    epikSwapAndObserve(window->context.wgl.dc);")
    wgl.write_bytes(src.encode("utf-8"))
    shutil.copyfile(Path(__file__).resolve().parent / "c" / "wgl_swap_observation.inl",
                    wgl.with_name("epik_wgl_swap_observation.inl"))
    win32_window = crate / WIN32_WINDOW
    if hashlib.sha256(win32_window.read_bytes()).hexdigest() != WIN32_WINDOW_SHA:
        raise SystemExit("Unexpected GLFW Win32 input source")
    # GetActiveWindow can belong to a different process while input queues
    # are attached. Its GLFW property is an address in that other process.
    src = checked_replace(win32_window.read_text(encoding="utf-8"),
                          '        window = GetPropW(handle, L"GLFW");',
                          '        for (window = _glfw.windowListHead; window; window = window->next)\n'
                          '        {\n'
                          '            if (window->win32.handle == handle) break;\n'
                          '        }')
    win32_window.write_bytes(src.encode("utf-8"))
    config = out / "cargo-config.toml"
    config.write_text("paths = [" + json.dumps(crate.as_posix()) + "]\n", encoding="utf-8")
    print(config)

if __name__ == "__main__":
    main()
