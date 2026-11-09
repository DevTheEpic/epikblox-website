"""Assemble a portable classic Studio with embedded legacy media and visible Epikblox files."""
import argparse
from hashlib import sha256
from pathlib import Path
import shutil
from zipfile import ZipFile, ZIP_DEFLATED
from classic_media import PREFIX, digest_file

def package(executable, helper, dependencies, original, output, notices=(), player_assets=None):
    source = Path(__file__).resolve().parents[1] / "assets"
    content = source / "content"
    output.mkdir(parents=True, exist_ok=True)
    if any(output.iterdir()):
        raise ValueError("Choose an empty output directory")
    public = output / "Epikblox Assets"
    licenses = output / "Licenses"
    public.mkdir()
    licenses.mkdir()
    def copy(path, target):
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(path, target)
    studio = output / "EpikbloxStudio.exe"
    copy(executable, studio)
    copy(helper, output / "EpikbloxAvatar.exe")
    for name in ["rgmain.dll","rgdx.dll","rgpar.dll","fmodex.dll","SciLexer.dll"]:
        copy(dependencies / name, output / name)
    copy(source / "AppSettings.xml", output / "AppSettings.xml")
    for path in sorted(dependencies.glob("*LICENSE*.txt")):
        copy(path, licenses / path.name)
    for notice in notices:
        if notice.is_dir():
            shutil.copytree(notice, licenses / notice.name, dirs_exist_ok=True)
        else:
            copy(notice, licenses / notice.name)
    embedded = {"metadata/reflectionmetadata.xml": source / "ReflectionMetadata.xml"}
    for directory in ["sky","fonts","textures","sounds","music","places","legacy"]:
        for base in [original, content]:
            for path in sorted((base / directory).glob("*")):
                if path.is_file() and path.suffix.lower() not in (".dll",".exe") and path.name.lower() != "johntex.png":
                    embedded[path.relative_to(base).as_posix().lower()] = path
    for path in sorted(content.rglob("*")):
        if not path.is_file():
            continue
        rel = path.relative_to(content)
        name = path.name
        owned = (rel.parts[0] in {"terrain","accessories","shaders"} or
                 rel.parts[0]=="textures" and (name.startswith("Epikblox") or name in {"face.png","SpawnLocation.png","Character.png"}) or
                 rel.parts[0]=="fonts" and (name=="character.rbxm" or name.startswith("Epikblox") and name.endswith(".mesh")) or
                 rel.as_posix()=="places/EmptyPlace.rbxl")
        if owned:
            copy(path, public / rel)
            embedded.pop(rel.as_posix().lower(),None)
    for path in sorted((original / "fonts").glob("*.fnt")):
        copy(path, public / "fonts" / path.name)
        embedded.pop("fonts/" + path.name.lower(),None)
    if player_assets is not None:
        from classic_match import BUILTINS
        embedded["games/games.json"]=player_assets/"games.json"
        for game in BUILTINS:
            embedded["games/maps/"+game+".json"]=player_assets/"maps"/(game+".json")
    digest = sha256()
    with ZipFile(studio,"a",ZIP_DEFLATED,compresslevel=8) as archive:
        for name in sorted(embedded):
            data = embedded[name].read_bytes()
            archive.writestr(name,data)
            digest_file(digest,name,sha256(data).digest())
        archive.comment = PREFIX + digest.hexdigest().encode("ascii")
    with ZipFile(studio) as archive:
        if archive.testzip() is not None:
            raise ValueError("Embedded media failed validation")
    return studio

if __name__=="__main__":
    arg=argparse.ArgumentParser()
    for field in ["executable","helper","dependencies","original","output"]:
        arg.add_argument("--"+field,type=Path,required=True)
    arg.add_argument("--player-assets",type=Path)
    arg.add_argument("--notices",type=Path,nargs="*",default=[])
    package(**vars(arg.parse_args()))
