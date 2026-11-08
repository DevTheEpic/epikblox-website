"""Make a private diagnostic from a verified Windows package and an instrumented engine and a capture-only export shortcut."""
from pathlib import Path
import argparse
import hashlib
import json
import shutil
import zipfile

p = argparse.ArgumentParser()
p.add_argument("base", type=Path)
p.add_argument("engine", type=Path)
p.add_argument("out", type=Path)
p.add_argument("commit")
args = p.parse_args()
assert len(args.commit) == 40 and all(c in "0123456789abcdef" for c in args.commit)
expected = "3eaf6ab2e74a284966f15f8055499d9d099855a010993b0fbdbb5c2d028cc39c"
def sha(path):
    with path.open("rb") as src:
        return hashlib.file_digest(src, "sha256").hexdigest()
assert sha(args.base) == expected, "Different Windows base package"
assert args.engine.read_bytes()[:2] == b"MZ"
exe = "UserData/Runtime/EpikBlox.exe"
export = "UserData/Profile/Diagnostics/Export-Frame-Capture.cmd"
collector = Path(__file__).with_name("Export-Frame-Capture.cmd")
args.out.mkdir(parents=True, exist_ok=True)
destination = args.out/"EpikBlox-Crossroads-Frame-Capture.zip"
with zipfile.ZipFile(args.base, "r") as old, zipfile.ZipFile(destination, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as new:
    names = old.namelist()
    assert len(set(names)) == len(names) and exe in names
    for item in old.infolist():
        if item.filename == exe:
            new.write(args.engine, exe)
        else:
            with old.open(item) as source, new.open(item, "w") as target:
                shutil.copyfileobj(source, target, 1024*1024)
    assert export not in names
    new.write(collector, export)
with zipfile.ZipFile(args.base) as old, zipfile.ZipFile(destination) as new:
    assert old.namelist() + [export] == new.namelist()
    assert new.read(export) == collector.read_bytes()
    assert all((i.CRC,i.file_size) == (new.getinfo(i.filename).CRC,new.getinfo(i.filename).file_size)
               for i in old.infolist() if i.filename != exe)
    assert new.testzip() is None
    assert hashlib.sha256(new.read(exe)).hexdigest() == sha(args.engine)
    assert args.commit.encode() in new.read(exe), "Missing source identity in Windows engine"
manifest = {"commit":args.commit, "revision":"Crossroads Frame Capture", "engineSha256":sha(args.engine),
            "packageSha256":sha(destination), "baseSha256":expected, "changedPath":exe,"addedPath":export}
(args.out/"capture-build.json").write_text(json.dumps(manifest,indent=2),encoding="utf-8")
print(json.dumps(manifest))
