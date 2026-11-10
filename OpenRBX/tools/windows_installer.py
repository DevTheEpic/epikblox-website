import argparse
import ctypes
from ctypes import wintypes
import hashlib
import json
import os
from pathlib import Path
import queue
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import tkinter as tk
from tkinter import filedialog, ttk

from PIL import Image, ImageTk
import classic_update as updater
from update_progress import UpdateCancelled

APPS = ("EPIKBLOX Player.exe", "EPIKBLOX Studio.exe")
REQUIRED = (*APPS,"EpikbloxAvatar.exe","EpikbloxLuau.dll","EpikbloxUpdater.dll",
            "Player Runtime/EPIKBLOX Browser.exe","Player Runtime/EpikbloxUpdater.dll")
CAPTION = 'Downloading a "Better" version on Epikblox!'
ASSETS = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parents[1] / "assets"))


def installation_lease(root):
    value = 1469598103934665603
    encoded = str(root).encode("utf-16-le")
    for offset in range(0, len(encoded), 2):
        unit = int.from_bytes(encoded[offset:offset + 2], "little")
        value ^= unit + 32 if 65 <= unit <= 90 else unit
        value = (value * 1099511628211) & 0xffffffffffffffff
    known = ctypes.create_unicode_buffer(260)
    if ctypes.windll.shell32.SHGetFolderPathW(None, 0x1c, None, 0, known) != 0:
        raise OSError("Windows could not locate the local application data folder.")
    folder = Path(known.value) / "Epikblox" / "Updater" / f"{value:016x}"
    folder.mkdir(parents=True, exist_ok=True)
    return folder / "active.lock"


def recovery_folders(root):
    for folder in root.glob(".epikblox-update-*"):
        if folder.is_junction() or folder.is_symlink():
            raise ValueError("An update recovery folder is redirected.")
        if (folder / "journal.json").is_file():
            yield folder


def installation_state(root):
    if root.parent == root:
        raise ValueError("Choose an application folder inside the drive.")
    manifest = root / updater.NAME
    if not manifest.is_file():
        manifest = next((f/"old"/updater.NAME for f in recovery_folders(root)
                         if (f/"old"/updater.NAME).is_file()), manifest)
    if manifest.is_file():
        state = updater.metadata(manifest)
        if not all(name in state["files"] for name in APPS):
            raise ValueError("This folder does not contain an EPIKBLOX installation.")
        return state
    if root.exists() and (not root.is_dir() or any(root.iterdir())):
        raise ValueError("Choose an empty folder or one that already contains EPIKBLOX.")
    return None


def require_payload(root):
    files = set(updater.metadata(root / updater.NAME)["files"])
    if any(name not in files or not updater.checked(root,name).is_file() for name in REQUIRED):
        raise ValueError("The Windows package is missing required application files.")


def shortcuts(root):
    menu = Path(os.environ["APPDATA"]) / "Microsoft/Windows/Start Menu/Programs/EPIKBLOX"
    menu.mkdir(parents=True, exist_ok=True)
    command = """
$ErrorActionPreference='Stop'
$shell=New-Object -ComObject WScript.Shell
foreach ($name in @('EPIKBLOX Player','EPIKBLOX Studio')) {
    $path=Join-Path $env:EPIK_SETUP_SHORTCUTS ($name+'.lnk')
    $target=Join-Path $env:EPIK_SETUP_TARGET ($name+'.exe')
    $link=$shell.CreateShortcut($path)
    $link.TargetPath=$target
    $link.WorkingDirectory=$env:EPIK_SETUP_TARGET
    $link.IconLocation=$target+',0'
    $link.Save()
}
"""
    powershell = Path(os.environ["SystemRoot"]) / "System32/WindowsPowerShell/v1.0/powershell.exe"
    subprocess.run([str(powershell), "-NoProfile", "-NonInteractive", "-Command", command],
                   env=dict(os.environ, EPIK_SETUP_TARGET=str(root), EPIK_SETUP_SHORTCUTS=str(menu)),
                   creationflags=subprocess.CREATE_NO_WINDOW, stdout=subprocess.DEVNULL,
                   stderr=subprocess.PIPE, check=True, timeout=30)


class Progress:
    def __init__(self, events, cancelled):
        self.events = events
        self.cancelled = cancelled
        self.last = 0
        self.phase = ""

    def update(self, phase, done=0, total=0):
        if self.cancelled.is_set():
            raise UpdateCancelled()
        now = time.monotonic()
        if phase != self.phase or now - self.last >= 0.10:
            self.events.put(("progress", phase, done, total))
            self.phase, self.last = phase, now


def install_package(root, minimum_build, upgrade, add_shortcuts, progress):
    kernel = ctypes.windll.kernel32
    kernel.CreateMutexW.argtypes = [wintypes.LPVOID, wintypes.BOOL, wintypes.LPCWSTR]
    kernel.CreateMutexW.restype = wintypes.HANDLE
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    key = hashlib.sha256(os.path.normcase(str(root)).encode()).hexdigest()[:32]
    mutex = kernel.CreateMutexW(None, False, "Local\\EpikbloxWizard-" + key)
    if not mutex:
        raise ctypes.WinError()
    try:
        if kernel.GetLastError() == 183:
            raise ValueError("Another installer is already working on this folder.")
        state = installation_state(root)
        if upgrade and state is None:
            raise ValueError("The installed release could not be found. Choose its folder in Setup.")
        if state:
            lease = installation_lease(root)
            for recovery in recovery_folders(root):
                handle = updater.wait_for_apps(root,lease,progress)
                try:
                    journal = recovery / "journal.json"
                    if journal.is_file():
                        updater.recover(root,recovery)
                finally:
                    kernel.CloseHandle(handle)
            state = installation_state(root)
        progress.update("Checking for the current Windows release")
        with updater.fetch("/download/bundle.json") as response:
            feed = json.loads(response.read(128 * 1024))
        version = feed.get("windowsBuild")
        if type(version) is not int or version < max(minimum_build, 1):
            raise ValueError("The website is serving an unexpected build. Please retry.")
        repair = state and state["build"] == version and any(
            not updater.checked(root,name).is_file() for name in REQUIRED)
        if state and state["build"] >= version and not repair:
            require_payload(root)
            if add_shortcuts and not upgrade:
                shortcuts(root)
            return "This installation is up to date."
        root.parent.mkdir(parents=True, exist_ok=True)
        if state:
            staged = updater.stage(root, feed, progress=progress.update, repair=bool(repair))
            if staged:
                try:
                    require_payload(staged / "new")
                    handle = updater.wait_for_apps(root, lease, progress)
                    try:
                        updater.install(root, staged, progress=progress.update, repair=bool(repair))
                    finally:
                        kernel.CloseHandle(handle)
                finally:
                    if not (staged / "journal.json").exists():
                        shutil.rmtree(staged, ignore_errors=True)
        else:
            with tempfile.TemporaryDirectory(prefix=".epik-setup-", dir=root.parent) as temp:
                scratch = Path(temp)
                (scratch / updater.NAME).write_text(json.dumps({"product":"Epikblox64","build":0,"files":[]}))
                staged = updater.stage(scratch, feed, progress=progress.update)
                if staged is None:
                    raise ValueError("The website did not provide an installable build.")
                require_payload(staged / "new")
                progress.update("Installing EPIKBLOX Player and Studio")
                if root.exists():
                    root.rmdir()
                os.rename(staged / "new", root)
        if add_shortcuts and not upgrade:
            try:
                shortcuts(root)
            except (OSError, subprocess.SubprocessError):
                return "Both apps are installed. Open them from your installation folder. The Start menu shortcuts could not be created."
        return "EPIKBLOX Player and Studio are ready."
    finally:
        kernel.CloseHandle(mutex)


def artwork(relative, size):
    with Image.open(ASSETS / relative) as source:
        image = source.convert("RGBA")
    bounds = image.getchannel("A").getbbox()
    if bounds:
        image = image.crop(bounds)
    image.thumbnail(size, Image.Resampling.LANCZOS)
    return ImageTk.PhotoImage(image)


class Wizard:
    def __init__(self, window, options):
        self.window = window
        self.options = options
        self.running = False
        self.finished = False
        self.result = 2
        self.cancelled = threading.Event()
        self.events = queue.Queue()
        self.destination = tk.StringVar(value=str(options.update or options.install_dir or
            Path(os.environ["LOCALAPPDATA"]) / "Programs" / "EPIKBLOX"))
        self.links = tk.BooleanVar(value=True)
        window.title("EPIKBLOX Setup")
        window.minsize(620, 370)
        window.configure(bg="white")
        window.columnconfigure(0, weight=1)
        window.rowconfigure(1, weight=1)
        self.icon = artwork("branding/App_LOGO.png", (64,64))
        window.iconphoto(True, self.icon)
        self.logo = artwork("installer/wordmark.png", (400,70))
        self.avatar = artwork("installer/character.png", (145,230))
        tk.Label(window,image=self.logo,bg="white",pady=13).grid(row=0,column=0,sticky="ew")
        body = tk.Frame(window,bg="white",padx=16,pady=8)
        body.grid(row=1,column=0,sticky="nsew")
        body.columnconfigure(1,weight=1)
        tk.Label(body,image=self.avatar,bg="white").grid(row=0,column=0,sticky="ns",padx=(4,22))
        panel = tk.Frame(body,bg="white")
        panel.grid(row=0,column=1,sticky="new")
        panel.columnconfigure(0,weight=1)
        self.heading = tk.Label(panel,text="Install EPIKBLOX Player and Studio",bg="white",
                                fg="#152e3b",font=("Segoe UI",14,"bold"),anchor="w")
        self.heading.grid(row=0,column=0,columnspan=2,sticky="ew",pady=(10,12))
        tk.Label(panel,text="Installation folder",bg="white",anchor="w").grid(row=1,column=0,columnspan=2,sticky="ew")
        self.entry=ttk.Entry(panel,textvariable=self.destination,width=38)
        self.entry.grid(row=2,column=0,sticky="ew",pady=(4,8))
        self.browse=ttk.Button(panel,text="Browse…",command=self.browse_folder)
        self.browse.grid(row=2,column=1,padx=(5,0),pady=(4,8))
        self.link_control=tk.Checkbutton(panel,text="Add Start menu shortcuts",variable=self.links,
                                        bg="white",activebackground="white",anchor="w")
        self.link_control.grid(row=3,column=0,columnspan=2,sticky="ew")
        self.message=tk.Label(panel,text="",bg="white",fg="#263c48",justify="left",anchor="w",wraplength=385)
        self.message.grid(row=4,column=0,columnspan=2,sticky="ew",pady=(12,4))
        self.bar=ttk.Progressbar(panel,maximum=100)
        self.bar.grid(row=5,column=0,columnspan=2,sticky="ew")
        self.bar.grid_remove()
        actions=ttk.Frame(window,padding=(12,8))
        actions.grid(row=2,column=0,sticky="ew")
        actions.columnconfigure(0,weight=1)
        self.primary=ttk.Button(actions,text="Install",command=self.start)
        self.primary.grid(row=0,column=1,padx=4)
        self.cancel=ttk.Button(actions,text="Cancel",command=self.close)
        self.cancel.grid(row=0,column=2,padx=4)
        window.protocol("WM_DELETE_WINDOW",self.close)
        self.path=None
        if options.update:
            self.link_control.grid_remove()
            window.after(100,self.start)
        window.after(100,self.poll)

    def browse_folder(self):
        folder=filedialog.askdirectory(parent=self.window,title="Choose the EPIKBLOX installation folder")
        if folder:
            self.destination.set(folder)

    def close(self):
        if self.running:
            self.cancelled.set()
            self.cancel.configure(state="disabled")
            self.message.configure(text="Cancelling setup…")
        else:
            self.window.destroy()

    def start(self):
        if self.finished:
            self.window.destroy()
            return
        if self.running:
            return
        try:
            raw=self.destination.get().strip()
            if not raw or not Path(raw).is_absolute():
                raise ValueError("Choose a full installation folder path.")
            self.path=Path(raw).resolve()
            installation_state(self.path)
        except (ValueError,OSError) as error:
            self.message.configure(text=str(error));return
        self.cancelled.clear()
        self.running=True
        self.window.title(CAPTION)
        self.heading.configure(text="Updating EPIKBLOX" if self.options.update else "Installing EPIKBLOX")
        for control in (self.primary,self.entry,self.browse,self.link_control):
            control.configure(state="disabled")
        self.bar.grid()
        add_links=self.links.get()
        def work():
            try:
                message=install_package(self.path,self.options.build,bool(self.options.update),add_links,
                                        Progress(self.events,self.cancelled))
                self.events.put(("done",message))
            except UpdateCancelled:
                self.events.put(("cancelled",))
            except Exception as error:
                self.events.put(("failed",str(error)))
        threading.Thread(target=work,daemon=True).start()

    def poll(self):
        while not self.events.empty():
            event=self.events.get_nowait()
            if event[0]=="progress":
                _,phase,done,total=event
                self.message.configure(text=phase)
                self.bar.configure(value=100*done/total if total else 0)
            elif event[0]=="cancelled":
                self.running=False
                self.window.destroy()
                return
            elif event[0]=="failed":
                self.running=False
                self.result=1
                self.window.title("EPIKBLOX Setup")
                self.heading.configure(text="Setup could not finish")
                self.message.configure(text=event[1])
                self.bar.grid_remove()
                self.primary.configure(text="Retry",state="normal")
                self.cancel.configure(text="Close",state="normal")
                if not self.options.update:
                    for control in (self.entry,self.browse,self.link_control):
                        control.configure(state="normal")
            elif event[0]=="done":
                self.running=False
                self.finished=True
                self.result=0
                self.window.title("EPIKBLOX Setup")
                self.heading.configure(text="Installation complete")
                self.message.configure(text=event[1])
                self.primary.configure(text="Finish",state="normal")
                self.bar.configure(value=100)
                self.cancel.grid_remove()
                if self.options.update:
                    self.window.after(1400,self.window.destroy)
        self.window.after(100,self.poll)


def main():
    parser=argparse.ArgumentParser()
    targets=parser.add_mutually_exclusive_group()
    targets.add_argument("--update",type=Path)
    targets.add_argument("--install-dir",type=Path)
    parser.add_argument("--build",type=int,default=0)
    options=parser.parse_args()
    try:
        ctypes.windll.shcore.SetProcessDpiAwareness(1)
    except (OSError, AttributeError):
        ctypes.windll.user32.SetProcessDPIAware()
    window=tk.Tk()
    ui=Wizard(window,options)
    window.mainloop()
    return ui.result


if __name__=="__main__":
    raise SystemExit(main())
