"""Prepare an app-local Windows renderer trial from the identified EpikBlox bundle."""
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import zipfile

BASE = "16512d61dfb69f93f117e6ec2e4741551d1abb5b516ca6c42779d5b26ed9db69"
MESA = "da0f71d9181b672c1918f3c342f11118c687f6059a46b16502845160733cc388"
native = Path(__file__).resolve().parent
base, driver, output, changes = map(lambda p: Path(p).resolve(), sys.argv[1:])
runtime = Path("UserData/Runtime")

def digest(file):
    with file.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()

if digest(base) != BASE or digest(driver) != MESA:
    raise ValueError("Unexpected base package or renderer distribution")
changes.mkdir(parents=True, exist_ok=False)
with zipfile.ZipFile(base) as archive:
    archive.extractall(output)
with tempfile.TemporaryDirectory() as tmp:
    temp = Path(tmp)
    dist = temp / "mesa"
    subprocess.run(["7z", "x", "-bd", "-bso0", "-y", str(driver), "-o"+str(dist)], check=True)
    dlls = ["opengl32.dll", "libgallium_wgl.dll", "dxil.dll"]
    for n in dlls:
        target = changes / runtime / n
        target.parent.mkdir(parents=True, exist_ok=True)
        if (output/runtime/n).exists():
            raise ValueError(f"Renderer would overwrite an existing dependency: {n}")
        shutil.copyfile(dist/"x64"/n, target)
    notices = changes / runtime / "licenses/Mesa-D3D12"
    notices.mkdir(parents=True)
    for f in dist.rglob("*"):
        if f.is_file() and (any(str(p).lower() in ("license","licenses") for p in f.relative_to(dist).parts) or f.name.lower().startswith(("license","licence","copying","copyright","notice","readme"))):
            target = notices/f.relative_to(dist)
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(f,target)
    if not any(f.is_file() for f in notices.rglob("*")):
        raise ValueError("Renderer notices are missing")
    icon = native / "assets/icon.ico"
    icon.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(output/runtime/"assets/icon.ico",icon)
    for studio, entry in [(False,Path("EpikBlox.exe")),(True,Path("UserData/EpikBloxStudio.exe"))]:
        define = ["/dEPIK_STUDIO"] if studio else []
        res = temp/(entry.stem+".res")
        subprocess.run(["rc","/nologo",*define,"/I"+str(native),"/fo"+str(res),str(native/"c/app.rc")],cwd=native,check=True)
        subprocess.run(["cl","/nologo","/O2","/MT","/std:c11","/DUNICODE","/D_UNICODE","/DEPIK_D3D12",*(["/DEPIK_STUDIO"] if studio else []),str(native/"c/bundle-launcher.c"),str(res),"/link","/SUBSYSTEM:WINDOWS","/ENTRY:wWinMainCRTStartup","shell32.lib","ole32.lib","user32.lib","/OUT:"+str(changes/entry)],cwd=temp,check=True)
    # A renderer trial in a second folder must not claim the installed URL handler.
    ini = runtime/"EpikBlox.ini"
    original = (output/ini).read_text()
    if original.count("bundle=1") != 1:
        raise ValueError("Unknown bundle registration configuration")
    (changes/ini).write_text(original.replace("bundle=1","bundle=0"))
for path in changes.rglob("*"):
    if path.is_file():
        target = output/path.relative_to(changes)
        target.parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(path,target)
summary = {f.relative_to(changes).as_posix():digest(f) for f in changes.rglob("*") if f.is_file()}
(changes.parent/"renderer-manifest.json").write_text(json.dumps({"baseSha256":BASE,"mesaSha256":MESA,"files":summary},indent=2))
print("Prepared the shared Direct3D 12 runtime and both launchers")
