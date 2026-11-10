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
import subprocess
import tempfile
import time
import urllib.request
from zipfile import BadZipFile, ZipFile
from update_progress import ProgressDialog, UpdateCancelled
from update_processes import close_windows, processes_in_installation

ORIGIN="https://epikblox-website.justusguy421.workers.dev"
NAME="epikblox-release.json"
MAX_ZIP=512*1024**2
def metadata(path):
    data=json.loads(path.read_bytes())
    if data.get("product")!="Epikblox64" or type(data.get("build"))is not int or not isinstance(data.get("files"),list):raise ValueError("Invalid local release.")
    return data
def safe_name(name):
    if not isinstance(name,str):raise ValueError("Invalid update path")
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

def download_installer(directory,entry,progress,opener=fetch):
    if not isinstance(entry,dict):
        raise ValueError("Missing Windows installer details.")
    checksum=entry.get("sha256")
    size=entry.get("size")
    if (not isinstance(checksum,str) or not re.fullmatch("[a-f0-9]{64}",checksum)
            or type(size) is not int or not 0<size<=MAX_ZIP
            or entry.get("filename")!="einstall.exe"
            or entry.get("path")!=f"/download/installers/{checksum}/einstall.exe"):
        raise ValueError("The official Windows installer details are invalid.")
    output=directory/"einstall.exe"
    received=0
    digest_value=hashlib.sha256()
    progress.update("Downloading the EPIKBLOX installer",0,size)
    with opener(entry["path"]) as source, output.open("xb") as destination:
        while block:=source.read(128*1024):
            received+=len(block)
            if received>size:
                raise ValueError("The Windows installer exceeds its advertised size.")
            destination.write(block)
            digest_value.update(block)
            progress.update("Downloading the EPIKBLOX installer",received,size)
    if received!=size or digest_value.hexdigest()!=checksum:
        raise ValueError("The Windows installer failed verification.")
    return output

def run_update_installer(root,feed,working,opener=fetch):
    with tempfile.TemporaryDirectory(prefix="verified-installer-",dir=working) as temp:
        with ProgressDialog(str(feed.get("version",feed["windowsBuild"]))) as progress:
            executable=download_installer(Path(temp),feed["windowsInstaller"],progress,opener)
        status=subprocess.run([str(executable),"--update",str(root),"--build",str(feed["windowsBuild"])],
                              cwd=temp,creationflags=subprocess.CREATE_NO_WINDOW).returncode
        if status==2:
            raise UpdateCancelled()
        if status==1:
            return
        if status!=0 or metadata(root/NAME)["build"]<feed["windowsBuild"]:
            raise RuntimeError("The Windows installer could not finish the update.")

def stage(root,feed,opener=fetch,progress=None,repair=False):
    version=feed.get("windowsBuild");checksum=feed.get("sha256","");parts=feed.get("parts",[])
    current=metadata(root/NAME)["build"]
    if type(version)is not int or version<current or (version==current and not repair):return None
    if feed.get("filename")!="Epikblox64.zip" or not re.fullmatch("[0-9a-f]{64}",checksum) or not 0<feed.get("size",0)<=MAX_ZIP or not 1<=len(parts)<=32:raise ValueError("Invalid update manifest")
    stage_dir=Path(tempfile.mkdtemp(prefix=".epikblox-update-",dir=root));ok=False
    try:
        if progress:progress("Downloading the update",0,feed["size"])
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
                        if progress:progress("Downloading the update",total,feed["size"])
                if count!=p["size"] or h.hexdigest()!=p["sha256"]:raise ValueError("Update chunk failed verification")
        if progress:progress("Verifying the download")
        if total!=feed["size"] or digest(archive)!=checksum:raise ValueError("Update failed verification")
        new=stage_dir/"new";new.mkdir()
        with ZipFile(archive) as z:
            seen=set();unpacked=0
            entries=z.infolist()
            for index,info in enumerate(entries):
                if progress:progress("Unpacking the update",index,len(entries))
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
        if candidate.is_symlink() or candidate.is_junction():raise ValueError("Unsupported update redirect")
        if candidate.exists() and getattr(candidate.stat(follow_symlinks=False),"st_file_attributes",0)&0x400:raise ValueError("Unsupported update redirect")
    return p

def recover(root,folder):
    root=root.resolve()
    if folder.parent!=root or not folder.name.startswith(".epikblox-update-") or folder.is_symlink() or folder.is_junction():
        raise ValueError("Invalid update recovery folder.")
    previous=checked(folder,"old")
    incoming=checked(folder,"new")
    journal=checked(folder,"journal.json")
    if not journal.is_file() or not incoming.is_dir() or (previous.exists() and not previous.is_dir()):
        raise ValueError("Incomplete update recovery evidence.")
    local_file=checked(root,NAME)
    old_file=checked(previous,NAME)
    new_file=checked(incoming,NAME)
    if not old_file.is_file() and not new_file.is_file():
        raise ValueError("The update recovery release manifests are missing.")
    old=metadata(old_file if old_file.is_file() else local_file)
    new=metadata(new_file if new_file.is_file() else local_file)
    if new["build"]<old["build"]:
        raise ValueError("Invalid update recovery versions.")
    for release in (old,new):
        keys={safe_name(name).casefold() for name in release["files"]}
        if NAME in keys or len(keys)!=len(release["files"]):
            raise ValueError("Invalid files in update recovery release manifest.")
    old_names=set(old["files"])
    new_names=set(new["files"])
    expected=old_names|new_names|{NAME}
    if len({name.casefold() for name in expected})!=len(expected):
        raise ValueError("Conflicting update recovery paths.")
    plan=json.loads(journal.read_bytes())
    if not isinstance(plan,list) or len(plan)!=len(expected) or not plan or plan[-1]!=[NAME,True]:
        raise ValueError("The update recovery journal does not match the releases.")
    seen=set()
    restore=[]
    preserve=[]
    for entry in plan:
        if not isinstance(entry,list) or len(entry)!=2:
            raise ValueError("Invalid update recovery entry.")
        name,existed=entry
        if not isinstance(name,str) or name not in expected or name in seen or type(existed) is not bool:
            raise ValueError("The update recovery journal contains an unexpected file.")
        seen.add(name)
        dst=checked(root,name);backup=checked(previous,name);replacement=checked(incoming,name)
        if any(path.exists() and not path.is_file() for path in (dst,backup,replacement)):
            raise ValueError("An update recovery path is occupied by a directory: "+name)
        if ((existed and name!=NAME and name not in old_names) or (backup.is_file() and not existed)
                or (existed and not dst.is_file() and not backup.is_file())):
            raise ValueError("Inconsistent update recovery state for "+name)
        if backup.is_file():
            if dst.is_file() and replacement.is_file():
                raise ValueError("A file now occupies the update recovery path: "+name)
            restore.append((dst,backup,replacement))
        elif not existed and name in new_names and dst.is_file() and not replacement.is_file():
            preserve.append((name,dst))
    if preserve:
        recovered=Path(tempfile.mkdtemp(prefix="EPIKBLOX recovered files ",dir=root))
        for name,dst in preserve:
            saved=recovered/name;saved.parent.mkdir(parents=True,exist_ok=True);os.replace(dst,saved)
    for dst,backup,replacement in reversed(restore):
        if dst.is_file():
            replacement.parent.mkdir(parents=True,exist_ok=True);os.replace(dst,replacement)
        dst.parent.mkdir(parents=True,exist_ok=True);os.replace(backup,dst)
    journal.unlink()
    shutil.rmtree(folder)

def rollback(root,stage_dir,plan,new_names):
    for name,existed in reversed(plan):
        dst=checked(root,name);backup=stage_dir/"old"/name
        if backup.is_file():dst.parent.mkdir(parents=True,exist_ok=True);os.replace(backup,dst)
        elif not existed and name in new_names and dst.is_file() and not (stage_dir/"new"/name).is_file():dst.unlink()
def install(root,stage_dir,progress=None,repair=False):
    new=stage_dir/"new";release=metadata(new/NAME);old=metadata(root/NAME)
    if release["build"]<old["build"] or (release["build"]==old["build"] and not repair):return
    names=set(old["files"])|set(release["files"])
    plan=[(n,checked(root,n).is_file()) for n in sorted(names)]+[(NAME,True)]
    for n,exists in plan:
        if exists and n not in old["files"] and n!=NAME:raise ValueError("A personal file occupies an update path")
    journal=stage_dir/"journal.json";journal.write_text(json.dumps(plan),encoding="utf-8")
    try:
        for index,(name,existed) in enumerate(plan):
            if progress:progress("Installing the update",index,len(plan))
            dst=checked(root,name);incoming=new/name;backup=stage_dir/"old"/name
            if not existed and dst.exists():raise ValueError("A personal file occupies an update path")
            if incoming.is_file() and existed and dst.stat().st_size==incoming.stat().st_size and digest(dst)==digest(incoming):continue
            if existed:backup.parent.mkdir(parents=True,exist_ok=True);os.replace(dst,backup)
            if incoming.is_file():dst.parent.mkdir(parents=True,exist_ok=True);os.replace(incoming,dst)
    except Exception:
        rollback(root,stage_dir,plan,set(release["files"]));journal.unlink();raise
    journal.unlink()
def exclusive(lease):
    k=ct.windll.kernel32;k.CreateFileW.restype=wintypes.HANDLE
    k.CreateFileW.argtypes=[wintypes.LPCWSTR,wintypes.DWORD,wintypes.DWORD,wintypes.LPVOID,wintypes.DWORD,wintypes.DWORD,wintypes.HANDLE]
    h=k.CreateFileW(str(lease),0x80000000,0,None,4,0x80,None)
    return None if h==ct.c_void_p(-1).value else h

def wait_for_apps(root,lease,dialog):
    requested=set()
    while True:
        running=processes_in_installation(root)
        if not running:
            handle=exclusive(lease)
            if handle:
                return handle
        dialog.update("Save any open Studio work and close remaining EPIKBLOX windows to finish, or cancel the update.")
        requested.intersection_update(running)
        close_windows(running,requested)
        time.sleep(.4)

class Startup:
    def __init__(self, root, key, app, arguments):
        if app not in ("EPIKBLOX Player.exe", "EPIKBLOX Studio.exe") or not re.fullmatch(r"Local\\EpikbloxLaunch-[0-9a-f]{8}-[0-9a-f]{8}", key):
            raise ValueError("Invalid update launch")
        self.app = root / app
        self.arguments = list(arguments)
        self.accepted = False
        self.kernel = ct.windll.kernel32
        self.kernel.OpenEventW.argtypes = [wintypes.DWORD,wintypes.BOOL,wintypes.LPCWSTR]
        self.kernel.OpenEventW.restype = wintypes.HANDLE
        self.kernel.SetEvent.argtypes = [wintypes.HANDLE]
        self.kernel.WaitForSingleObject.argtypes = [wintypes.HANDLE,wintypes.DWORD]
        self.kernel.CloseHandle.argtypes = [wintypes.HANDLE]
        self.events = [self.kernel.OpenEventW(0x100002,False,key+suffix) for suffix in (".new",".go",".ok")]

    def take_over(self):
        if not self.accepted and all(self.events):
            self.kernel.SetEvent(self.events[0])
            self.accepted = self.kernel.WaitForSingleObject(self.events[2],2500) == 0

    def proceed(self):
        if self.events[1]:
            self.kernel.SetEvent(self.events[1])

    def close(self):
        self.proceed()
        for event in self.events:
            if event: self.kernel.CloseHandle(event)
        if self.accepted:
            env = dict(os.environ,EPIKBLOX_SKIP_UPDATE_ONCE="1")
            subprocess.Popen([str(self.app),*self.arguments],env=env,close_fds=True)


def agent(root, lease, launch=None):
    root = root.resolve()
    lease = lease.resolve()
    allowed = (Path(os.environ["LOCALAPPDATA"])/"Epikblox/Updater").resolve()
    if not (root/NAME).is_file() or not lease.is_relative_to(allowed) or lease.name!="active.lock":
        return
    startup = Startup(root,*launch) if launch else None
    k = ct.windll.kernel32
    k.CreateMutexW.argtypes = [ct.c_void_p,wintypes.BOOL,wintypes.LPCWSTR]
    k.CreateMutexW.restype = wintypes.HANDLE
    k.CloseHandle.argtypes = [wintypes.HANDLE]
    key = hashlib.sha256(os.path.normcase(str(root)).encode()).hexdigest()[:32]
    mutex = k.CreateMutexW(None,False,"Local\\EpikbloxUpdate-"+key)
    exists = k.GetLastError()==183
    try:
        if not mutex or exists: return
        while True:
            prepared = None
            upgrading = False
            try:
                for folder in root.glob(".epikblox-update-*"):
                    journal = folder/"journal.json"
                    if not journal.is_file(): continue
                    if startup: startup.take_over()
                    handle = exclusive(lease)
                    if not handle: raise OSError("Waiting to recover the update")
                    try:
                        if journal.is_file():recover(root,folder)
                    finally: k.CloseHandle(handle)
                with fetch("/download/bundle.json") as response:
                    feed = json.loads(response.read(128*1024))
                version = feed.get("windowsBuild")
                if type(version) is not int: raise ValueError("Invalid update version")
                if version <= metadata(root/NAME)["build"]:
                    (lease.parent/"pending").unlink(missing_ok=True)
                else:
                    upgrading = True
                    (lease.parent/"pending").touch()
                    if startup: startup.take_over()
                    if "windowsInstaller" in feed:
                        run_update_installer(root,feed,lease.parent)
                    else:
                        with ProgressDialog(str(feed.get("version",version))) as dialog:
                            prepared = stage(root,feed,progress=dialog.update)
                            if prepared:
                                handle = wait_for_apps(root,lease,dialog)
                                try: install(root,prepared,dialog.update)
                                finally: k.CloseHandle(handle)
                    (lease.parent/"pending").unlink(missing_ok=True)
                    return
            except UpdateCancelled:
                (lease.parent/"pending").unlink(missing_ok=True)
                return
            except (ValueError,OSError,KeyError,RuntimeError,EOFError,BadZipFile) as error:
                if upgrading:
                    (lease.parent/"pending").unlink(missing_ok=True)
                    ct.windll.user32.MessageBoxW(None,"EPIKBLOX could not finish the update.\n\n"+str(error),"EPIKBLOX Update",0x30)
                    return
            finally:
                if prepared and not (prepared/"journal.json").exists():
                    shutil.rmtree(prepared,ignore_errors=True)
                if startup: startup.proceed()
            if startup and startup.accepted: return
            for _ in range(30):
                time.sleep(10)
                handle = exclusive(lease)
                if handle:
                    k.CloseHandle(handle)
                    return
    finally:
        if mutex: k.CloseHandle(mutex)
        if startup: startup.close()
