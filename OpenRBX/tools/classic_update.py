"""Verify the official release, stage it, and replace only managed files while both apps are closed."""
import ctypes as ct
from ctypes import wintypes
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import stat
import tempfile
import time
import urllib.request
from zipfile import ZipFile

ORIGIN="https://epikblox-website.justusguy421.workers.dev"
NAME="epikblox-release.json"
MAX_ZIP=512*1024**2
def metadata(path):
    data=json.loads(path.read_bytes())
    if data.get("product")!="Epikblox64" or type(data.get("build"))is not int or not isinstance(data.get("files"),list):raise ValueError("Invalid local release.")
    return data
def safe_name(name):
    p=PurePosixPath(name)
    if not isinstance(name,str) or not p.parts or name!="/".join(p.parts) or name.startswith("/") or "\\" in name or ":" in name or any(x.startswith(".") or x.endswith((" ",".")) or re.search(r"[\x00-\x1f]",x) for x in p.parts):
        raise ValueError("Invalid update path")
    if p.parts[0].lower() in {"userdata","profile","profiles"}:raise ValueError("Invalid managed folder")
    return name
def digest(path):
    with path.open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
def fetch(path):
    class FixedOrigin(urllib.request.HTTPRedirectHandler):
        def redirect_request(self,req,fp,code,msg,headers,newurl):
            if not newurl.startswith(ORIGIN+"/"):raise ValueError("Unexpected update origin")
            return super().redirect_request(req,fp,code,msg,headers,newurl)
    return urllib.request.build_opener(FixedOrigin()).open(urllib.request.Request(ORIGIN+path,headers={"User-Agent":"EPIKBLOX Windows Updater/1"}),timeout=25)
def stage(root,feed,opener=fetch):
    version=feed.get("windowsBuild");checksum=feed.get("sha256","");parts=feed.get("parts",[])
    if type(version)is not int or version<=metadata(root/NAME)["build"]:return None
    if feed.get("filename")!="Epikblox64.zip" or not re.fullmatch("[0-9a-f]{64}",checksum) or not 0<feed.get("size",0)<=MAX_ZIP or not 1<=len(parts)<=32:raise ValueError("Invalid update manifest")
    stage_dir=Path(tempfile.mkdtemp(prefix=".epikblox-update-",dir=root));ok=False
    try:
        archive=stage_dir/"download.zip";total=0
        with archive.open("xb") as out:
            for i,p in enumerate(parts):
                expected=f"/download/bundles/{checksum}/part-{i:03}.bin"
                if p["path"]!=expected or not 0<p["size"]<=25*1024**2 or not re.fullmatch("[0-9a-f]{64}",p["sha256"]):raise ValueError("Invalid update chunk")
                h=hashlib.sha256();count=0
                with opener(expected) as src:
                    while block:=src.read(128*1024):
                        count+=len(block);total+=len(block)
                        if count>p["size"] or total>feed["size"]:raise ValueError("Oversized update")
                        h.update(block);out.write(block)
                if count!=p["size"] or h.hexdigest()!=p["sha256"]:raise ValueError("Update chunk failed verification")
        if total!=feed["size"] or digest(archive)!=checksum:raise ValueError("Update failed verification")
        new=stage_dir/"new";new.mkdir()
        with ZipFile(archive) as z:
            seen=set();unpacked=0
            for info in z.infolist():
                if info.is_dir():continue
                name=safe_name(info.filename);key=name.casefold()
                if key in seen or stat.S_ISLNK(info.external_attr>>16):raise ValueError("Invalid archive member")
                seen.add(key);unpacked+=info.file_size
                if len(seen)>10000 or unpacked>2*1024**3:raise ValueError("Update is too large")
                path=new/name;path.parent.mkdir(parents=True,exist_ok=True)
                with z.open(info) as src,path.open("xb") as dst:shutil.copyfileobj(src,dst)
        release=metadata(new/NAME)
        if release["build"]!=version or {p.casefold() for p in release["files"]}|{NAME}!=seen:raise ValueError("Release file list does not match")
        for name in release["files"]:safe_name(name)
        archive.unlink();ok=True;return stage_dir
    finally:
        if not ok:shutil.rmtree(stage_dir,ignore_errors=True)
def checked(root,name):
    p=root/safe_name(name)
    if not p.resolve().is_relative_to(root.resolve()):raise ValueError("Update path escaped the app folder")
    # Installations may share a volume with junctions. A managed path must stay a regular path.
    for candidate in (p,*p.parents):
        if candidate==root:break
        if candidate.exists() and getattr(candidate.stat(follow_symlinks=False),"st_file_attributes",0)&0x400:raise ValueError("Unsupported update redirect")
    return p
def rollback(root,stage_dir,plan):
    for name,existed in reversed(plan):
        dst=checked(root,name);backup=stage_dir/"old"/name
        if backup.is_file():dst.parent.mkdir(parents=True,exist_ok=True);os.replace(backup,dst)
        elif not existed and dst.is_file():dst.unlink()
def install(root,stage_dir):
    new=stage_dir/"new";release=metadata(new/NAME);old=metadata(root/NAME)
    if release["build"]<=old["build"]:return
    names=set(old["files"])|set(release["files"])
    plan=[(n,checked(root,n).is_file()) for n in sorted(names)]+[(NAME,True)]
    for n,exists in plan:
        if exists and n not in old["files"] and n!=NAME:raise ValueError("A personal file occupies an update path")
    journal=stage_dir/"journal.json";journal.write_text(json.dumps(plan),encoding="utf-8")
    try:
        for name,existed in plan:
            dst=checked(root,name);incoming=new/name;backup=stage_dir/"old"/name
            if incoming.is_file() and existed and dst.stat().st_size==incoming.stat().st_size and digest(dst)==digest(incoming):continue
            if existed:backup.parent.mkdir(parents=True,exist_ok=True);os.replace(dst,backup)
            if incoming.is_file():dst.parent.mkdir(parents=True,exist_ok=True);os.replace(incoming,dst)
    except Exception:
        rollback(root,stage_dir,plan);journal.unlink();raise
    journal.unlink()
def exclusive(lease):
    k=ct.windll.kernel32;k.CreateFileW.restype=wintypes.HANDLE
    k.CreateFileW.argtypes=[wintypes.LPCWSTR,wintypes.DWORD,wintypes.DWORD,wintypes.LPVOID,wintypes.DWORD,wintypes.DWORD,wintypes.HANDLE]
    h=k.CreateFileW(str(lease),0x80000000,0,None,4,0x80,None)
    return None if h==ct.c_void_p(-1).value else h
def agent(root,lease):
    root=root.resolve();lease=lease.resolve()
    if not (root/NAME).is_file() or not lease.is_relative_to((Path(os.environ["LOCALAPPDATA"])/"Epikblox/Updater").resolve()):return
    k=ct.windll.kernel32;k.CreateMutexW.restype=wintypes.HANDLE;k.CloseHandle.argtypes=[wintypes.HANDLE]
    key=hashlib.sha256(os.path.normcase(str(root)).encode()).hexdigest()[:32]
    mutex=k.CreateMutexW(None,False,"Local\\EpikbloxUpdate-"+key)
    if not mutex:return
    if k.GetLastError()==183:k.CloseHandle(mutex);return
    try:
        while True:
            try:
                # A journal exists only during an interrupted replacement. Finish rollback before another update.
                leftovers=[p for p in root.glob(".epikblox-update-*") if (p/"journal.json").is_file()]
                if leftovers:
                    handle=exclusive(lease)
                    if handle:
                        try:
                            for p in leftovers:rollback(root,p,json.loads((p/"journal.json").read_text()));shutil.rmtree(p)
                        finally:k.CloseHandle(handle)
                with fetch("/download/bundle.json") as response:feed=json.loads(response.read(128*1024))
                prepared=stage(root,feed)
                if prepared:
                    while True:
                        handle=exclusive(lease)
                        if handle:break
                        time.sleep(2)
                    try:install(root,prepared)
                    finally:k.CloseHandle(handle)
                    shutil.rmtree(prepared,ignore_errors=True);return
            except (ValueError,OSError,KeyError,RuntimeError,EOFError):pass
            for _ in range(60):
                time.sleep(10);handle=exclusive(lease)
                if handle:k.CloseHandle(handle);return
    finally:k.CloseHandle(mutex)
