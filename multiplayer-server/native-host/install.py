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

WINDOWS = "33b9696d6d87af0990b81fcbaee6ddd29bafb26cad7cf66323037b8b81f56c6c"
ENGINE = "00141d5cc27a0e479050652f1fcfb4374cbae8281a4d3110636d42ea5ca110c1"
BASE = "https://epikblox-website.justusguy421.workers.dev/download/bundles/" + WINDOWS
CHUNKS = {
    0: (16777216, "da829ac03c5d0b2c66b59945539e7055ded0b7a37f8cb9a4716ebbe2e5a16973"),
    2: (16777216, "a4924a19c9b253ed0896d4106fc44b0b4f5c5ac0508152f9a397267c0cd6c9e9"),
    18: (7780892, "7b971cf7a980f9a79885b955f5aa943f130e84444e0cc69ab693dd3dfff9009c"),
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
