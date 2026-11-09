import hashlib
import ctypes
import ctypes.util
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
from urllib.request import Request, urlopen
from zipfile import ZipFile

WINDOWS = "6f59e91fcd4d33c904c7aa4d86b01280d76d9ff00eacb718fdf9c9346c412ef2"
ENGINE = "a87cdb692f5009f905d3739e1c9a27565d01f5112505941e52336b604d20363d"
BASE = "https://epikblox-website.justusguy421.workers.dev/download/bundles/" + WINDOWS
CHUNKS = {
    0: (16777216, "f4c6b0259e41d3b63b4b50b1e0efd0be0b1e43651abb85ac07152274253c96f2"),
    2: (16777216, "b2977ecc820ec97f0aa1a0ee87e54c8a45b2ea7bf071660a79a8e16b123a8fc8"),
    18: (7605573, "300d75e7d5f6b54480f5414fac9da2968b95f1f3a9804ac47649d9bd49c7c371"),
}
WINE = "https://github.com/Kron4ek/Wine-Builds/releases/download/11.0/wine-11.0-amd64-wow64.tar.xz"
WINE_SHA = "39574efa1132c3ca0d5c77dd2eddbe4a49cca0d6cc2c290ff4924493a1c40314"
XVFB = "https://github.com/unpins/xvfb/releases/download/v21.1.24-1/xvfb-21.1.24-1-x86_64-linux.zst"
XVFB_SHA = "3d37b304e32231532702f8173dd44287b31e5b03c474c9387820cf9e1e2a7003"
ROOT = Path(__file__).resolve().parent.parent / ".native-openrbx"
STUDIO = "EPIKBLOX Studio.exe"
DLLS = {"EpikbloxLuau.dll", "fmodex.dll", "rgdx.dll", "rgmain.dll", "rgpar.dll", "SciLexer.dll"}
FOLDERS = {"Epikblox Assets", "Microsoft.VC80.CRT", "Microsoft.VC80.MFC", "Licenses"}


def download(url, target, size, digest):
    for attempt in range(3):
        try:
            check = hashlib.sha256()
            count = 0
            request = Request(url, headers={"User-Agent": "EPIKBLOX Windows Updater/1", "Accept-Encoding": "identity"})
            with urlopen(request, timeout=80) as source, target.open("wb") as out:
                while block := source.read(262144):
                    count += len(block)
                    if count > size:
                        raise ValueError("Oversized native runtime input")
                    out.write(block)
                    check.update(block)
            if count != size or check.hexdigest() != digest:
                raise ValueError("Native runtime input failed SHA-256 verification")
            return
        except OSError:
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)


def install_engine(temp, app):
    app.mkdir()
    archive = temp / "windows.zip"
    chunk = temp / "chunk"
    with archive.open("wb") as out:
        for index, (size, digest) in CHUNKS.items():
            download(f"{BASE}/part-{index:03d}.bin", chunk, size, digest)
            out.seek(index * 16777216)
            with chunk.open("rb") as source:
                shutil.copyfileobj(source, out)
    with ZipFile(archive) as release:
        for name in release.namelist():
            if name.split("/")[0] in FOLDERS or name in DLLS | {STUDIO, STUDIO + ".config", "AppSettings.xml"}:
                release.extract(name, app)
    studio = app / STUDIO
    with ZipFile(studio) as media:
        offset = min(item.header_offset for item in media.infolist())
        assets = app / "Epikblox Assets"
        for name in media.namelist():
            if not (assets / name).exists():
                media.extract(name, assets)
    with studio.open("r+b") as output:
        output.truncate(offset)
    if hashlib.sha256(studio.read_bytes()).hexdigest() != ENGINE:
        raise ValueError("Room executable does not match the tested Studio engine")
    studio.rename(app / "Room.exe")
    (app / (STUDIO + ".config")).rename(app / "Room.exe.config")
    for assembly in ("Microsoft.VC80.CRT", "Microsoft.VC80.MFC"):
        for dll in (app / assembly).glob("*.dll"):
            (app / dll.name).symlink_to(Path(assembly) / dll.name)
    chunk.unlink()
    archive.unlink()


def install_display(temp, product):
    package = temp / "xvfb.zst"
    download(XVFB, package, 5919746, XVFB_SHA)
    lib = ctypes.CDLL(ctypes.util.find_library("zstd") or "libzstd.so.1")
    lib.ZSTD_getFrameContentSize.argtypes = [ctypes.c_void_p, ctypes.c_size_t]
    lib.ZSTD_getFrameContentSize.restype = ctypes.c_uint64
    lib.ZSTD_decompress.argtypes = [ctypes.c_void_p, ctypes.c_size_t, ctypes.c_void_p, ctypes.c_size_t]
    lib.ZSTD_decompress.restype = ctypes.c_size_t
    src = package.read_bytes()
    size = lib.ZSTD_getFrameContentSize(src, len(src))
    if not 0 < size < 64 * 1024**2:
        raise ValueError("Invalid Xvfb executable size")
    binary = ctypes.create_string_buffer(size)
    if lib.ZSTD_decompress(binary, size, src, len(src)) != size:
        raise ValueError("Invalid Xvfb package")
    target = product / "Xvfb"
    target.write_bytes(binary.raw)
    target.chmod(0o755)


def main():
    if not sys.platform.startswith("linux") or os.uname().machine != "x86_64":
        raise RuntimeError("The hosted OpenRBX runtime requires 64-bit x86 Linux")
    stamp = "wine-11.0/xvfb-21.1.24-1/" + ENGINE
    if (ROOT / "revision").is_file() and (ROOT / "revision").read_text() == stamp:
        return
    with tempfile.TemporaryDirectory(dir=ROOT.parent) as scratch:
        temp = Path(scratch)
        product = temp / "runtime"
        product.mkdir()
        install_engine(temp, product / "app")
        install_display(temp, product)
        package = temp / "wine.tar.xz"
        download(WINE, package, 73144724, WINE_SHA)
        wine = product / "wine"
        wine.mkdir()
        subprocess.run(["tar", "-xJf", str(package), "--strip-components=1", "-C", str(wine)], check=True)
        (product / "revision").write_text(stamp)
        if ROOT.exists():
            shutil.rmtree(ROOT)
        product.rename(ROOT)
    print("Verified the published Studio engine and Wine 11.0 for Linux rooms.", flush=True)


if __name__ == "__main__":
    main()
