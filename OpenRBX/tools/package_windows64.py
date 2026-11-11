"""Package both classic Windows apps, the existing Player pages, and both updater DLLs."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import shutil
from zipfile import ZIP_DEFLATED,ZipFile
from package_classic import package
from classic_protocol import UPDATE_ID

def copy(source,target):
    target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(source,target)

def pack_ui(original,target,repo,source_repo):
    target.mkdir(parents=True,exist_ok=True)
    manifest=json.loads((original/"manifest.json").read_bytes())
    files=manifest["files"]
    with (original/"interface.pak").open("rb") as prior,(target/"interface.pak").open("wb") as packed:
        for name,entry in sorted(files.items()):
            if "offset" in entry:
                prior.seek(entry["offset"]);data=prior.read(entry["size"])
            else:
                src=(original/name.lstrip("/")).resolve()
                if not src.is_relative_to(original.resolve()):raise ValueError("Invalid interface asset")
                if not src.is_file():src=source_repo/"epikblox-blank/public"/name.lstrip("/")
                data=src.read_bytes()
            if len(data)!=entry["size"] or entry.get("sha256",sha256(data).hexdigest())!=sha256(data).hexdigest():
                raise ValueError("The previous interface changed at "+name)
            if name in ("/download/index.html","/new/download/index.html","/download/bundle-download.js",
                        "/new/navbar.html","/surface-atlas.js","/surface-shader.js","/img/Surfaces-E101.png","/thumbnail-textures/surfaces.png"):
                updated=repo/"epikblox-blank/public"/name.lstrip("/")
                if updated.is_file():data=updated.read_bytes()
            entry.update(offset=packed.tell(),size=len(data),sha256=sha256(data).hexdigest())
            packed.write(data)
    (target/"manifest.json").write_text(json.dumps(manifest,separators=(",",":")),encoding="utf-8")

def write_player(base,studio,target):
    import ctypes as c
    from ctypes import wintypes as w
    copy(base,target);k=c.windll.kernel32
    k.LoadLibraryExW.restype=w.HMODULE;k.FindResourceW.argtypes=[w.HMODULE,c.c_void_p,c.c_void_p];k.FindResourceW.restype=w.HANDLE
    k.LoadResource.argtypes=[w.HMODULE,w.HANDLE];k.LoadResource.restype=w.HANDLE;k.LockResource.argtypes=[w.HANDLE];k.LockResource.restype=c.c_void_p
    k.SizeofResource.argtypes=[w.HMODULE,w.HANDLE];k.FreeLibrary.argtypes=[w.HMODULE]
    h=k.LoadLibraryExW(str(target),None,2);res=k.FindResourceW(h,1,16);size=k.SizeofResource(h,res)
    if not size:raise ValueError("The Windows version resource is missing")
    raw=c.string_at(k.LockResource(k.LoadResource(h,res)),size);k.FreeLibrary(h)
    for old,new in [("EPIKBLOX Studio","EPIKBLOX Player"),("EpikbloxStudio.exe","EpikbloxPlayer.exe")]:
        raw=raw.replace(old.encode("utf-16le"),new.encode("utf-16le"))
    k.BeginUpdateResourceW.restype=w.HANDLE;k.UpdateResourceW.argtypes=[w.HANDLE,c.c_void_p,c.c_void_p,w.WORD,c.c_void_p,w.DWORD];k.EndUpdateResourceW.argtypes=[w.HANDLE,w.BOOL]
    update=k.BeginUpdateResourceW(str(target),False);buffer=c.create_string_buffer(raw)
    if not update or not k.UpdateResourceW(update,16,1,1033,buffer,len(raw)) or not k.EndUpdateResourceW(update,False):raise OSError("Could not set the Player version information")
    with ZipFile(studio) as src,ZipFile(target,"a",ZIP_DEFLATED,compresslevel=8) as dst:
        for info in src.infolist():dst.writestr(info,src.read(info))
        dst.comment=src.comment

def vc80(out):
    import os
    from xml.etree import ElementTree as ET
    winsxs=Path(os.environ["WINDIR"])/"WinSxS"
    dependencies=[]
    for short in ["CRT","MFC"]:
        name="Microsoft.VC80."+short
        dirs=sorted(winsxs.glob("x86_"+name.lower()+"_1fc8b3b9a1e18e3b_8.0.50727.6195_*"))
        if not dirs:raise ValueError("Install the x86 Visual C++ 2005 SP1 redistributable before packaging")
        folder=dirs[0];manifest=winsxs/"Manifests"/(folder.name+".manifest");dest=out/name
        copy(manifest,dest/(name+".manifest"))
        for item in ET.parse(manifest).getroot():
            if item.tag.endswith("}file") and item.get("name"):copy(folder/item.get("name"),dest/item.get("name"))
        dependencies.append('<dependentAssembly><assemblyIdentity type="win32" name="'+name+'" processorArchitecture="x86" publicKeyToken="1fc8b3b9a1e18e3b"/><bindingRedirect oldVersion="8.0.0.0-8.0.50727.6195" newVersion="8.0.50727.6195"/></dependentAssembly>')
    config='<?xml version="1.0" encoding="UTF-8"?><configuration><windows><assemblyBinding xmlns="urn:schemas-microsoft-com:asm.v1">'+''.join(dependencies)+'</assemblyBinding></windows></configuration>'
    for entry in ["EPIKBLOX Player.exe.config","EPIKBLOX Studio.exe.config"]:(out/entry).write_text(config,encoding="utf-8")

def build(args):
    out=args.output;repo=Path(__file__).resolve().parents[2];previous=args.previous/"UserData/Runtime"
    engine=package(args.executable,args.helper,args.dependencies,args.original,out,args.notices,previous/"assets")
    studio=out/"EPIKBLOX Studio.exe";engine.rename(studio);write_player(args.executable,studio,out/"EPIKBLOX Player.exe")
    for example in sorted((repo/"OpenRBX/assets/examples").glob("*.epik")):
        copy(example,out/"Examples"/example.name)
    vc80(out)
    copy(Path(__file__).with_name("websocket-client-LICENSE.txt"),out/"Licenses/websocket-client.txt")
    runtime=out/"Player Runtime";runtime.mkdir()
    copy(args.shell,runtime/"EPIKBLOX Browser.exe")
    copy(args.updater32,out/"EpikbloxUpdater.dll");copy(args.updater64,runtime/"EpikbloxUpdater.dll")
    sdk=args.cef
    for base in [sdk/"Release",sdk/"Resources"]:
        for path in base.rglob("*"):
            if path.is_file() and path.suffix.lower() in {".dll",".bin",".pak",".dat",".json"}:
                copy(path,runtime/path.relative_to(base))
    for name in ["msvcp140.dll","msvcp140_1.dll","msvcp140_2.dll","msvcp140_atomic_wait.dll","vcruntime140.dll","vcruntime140_1.dll","concrt140.dll"]:
        if (previous/name).is_file():copy(previous/name,runtime/name)
    for name in ("LICENSE.txt","LICENSE","CREDITS.html"):
        if (sdk/name).is_file():copy(sdk/name,out/"Licenses/CEF"/name)
    pack_ui(previous/"ui",runtime/"ui",repo,args.source_repo)
    script=(repo/"native-rust/src/site-transport.js").read_text(encoding="utf-8")+"\n"+(repo/"native-rust/src/site-bridge.js").read_text(encoding="utf-8")
    script=script.replace("@@ORIGIN@@",json.dumps("https://epikblox-website.onrender.com")).replace("@@PUBLIC_ORIGIN@@",json.dumps("https://epikblox-website.justusguy421.workers.dev")).replace("@@VERSION@@",json.dumps(UPDATE_ID))
    (runtime/"player-bridge.js").write_text(script,encoding="utf-8")
    files=sorted(p.relative_to(out).as_posix() for p in out.rglob("*") if p.is_file())
    (out/"epikblox-release.json").write_text(json.dumps({"product":"Epikblox64","build":args.build,"files":files},separators=(",",":")),encoding="utf-8")
    with ZipFile(args.zip,"w",ZIP_DEFLATED,compresslevel=6) as z:
        for name in [*files,"epikblox-release.json"]:z.write(out/name,name)
    with ZipFile(args.zip) as z:
        if z.testzip() is not None:raise ValueError("Archive validation failed")
    with args.zip.open("rb") as f:
        import hashlib
        print(args.zip,args.zip.stat().st_size,hashlib.file_digest(f,"sha256").hexdigest(),flush=True)
if __name__=="__main__":
    parser=argparse.ArgumentParser()
    for key in ["executable","helper","dependencies","original","previous","output","zip","cef","shell","updater32","updater64","source-repo"]:parser.add_argument("--"+key,type=Path,required=True)
    parser.add_argument("--notices",type=Path,nargs="*",default=[]);parser.add_argument("--build",type=int,required=True)
    build(parser.parse_args())
