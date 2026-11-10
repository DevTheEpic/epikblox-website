import ctypes as ct
from ctypes import wintypes as w
from pathlib import Path


class ProcessEntry(ct.Structure):
    _fields_ = [
        ("dwSize", w.DWORD), ("cntUsage", w.DWORD), ("th32ProcessID", w.DWORD),
        ("th32DefaultHeapID", ct.c_size_t), ("th32ModuleID", w.DWORD),
        ("cntThreads", w.DWORD), ("th32ParentProcessID", w.DWORD),
        ("pcPriClassBase", w.LONG), ("dwFlags", w.DWORD), ("szExeFile", w.WCHAR * 260)
    ]


def processes_in_installation(root):
    paths = {
        "epikblox player.exe": root / "EPIKBLOX Player.exe",
        "epikblox studio.exe": root / "EPIKBLOX Studio.exe",
        "epikblox browser.exe": root / "Player Runtime" / "EPIKBLOX Browser.exe",
        "epikbloxavatar.exe": root / "EpikbloxAvatar.exe"
    }
    kernel = ct.windll.kernel32
    kernel.CreateToolhelp32Snapshot.argtypes = [w.DWORD, w.DWORD]
    kernel.CreateToolhelp32Snapshot.restype = w.HANDLE
    kernel.Process32FirstW.argtypes = kernel.Process32NextW.argtypes = [w.HANDLE, ct.POINTER(ProcessEntry)]
    kernel.OpenProcess.argtypes = [w.DWORD, w.BOOL, w.DWORD]
    kernel.OpenProcess.restype = w.HANDLE
    kernel.QueryFullProcessImageNameW.argtypes = [w.HANDLE, w.DWORD, w.LPWSTR, ct.POINTER(w.DWORD)]
    kernel.CloseHandle.argtypes = [w.HANDLE]
    snapshot = kernel.CreateToolhelp32Snapshot(2, 0)
    if snapshot == ct.c_void_p(-1).value:
        raise ct.WinError()
    found = {}
    try:
        entry = ProcessEntry()
        entry.dwSize = ct.sizeof(entry)
        more = kernel.Process32FirstW(snapshot, ct.byref(entry))
        while more:
            name = entry.szExeFile.lower()
            if name in paths:
                process = kernel.OpenProcess(0x1000, False, entry.th32ProcessID)
                if process:
                    try:
                        image = ct.create_unicode_buffer(32768)
                        count = w.DWORD(len(image))
                        if (kernel.QueryFullProcessImageNameW(process, 0, image, ct.byref(count))
                                and Path(image.value) == paths[name]):
                            found[entry.th32ProcessID] = name
                    finally:
                        kernel.CloseHandle(process)
            more = kernel.Process32NextW(snapshot, ct.byref(entry))
    finally:
        kernel.CloseHandle(snapshot)
    return found


def close_windows(processes, requested):
    hosts = {pid for pid, name in processes.items() if name in ("epikblox player.exe", "epikblox studio.exe")}
    candidates = hosts or {pid for pid, name in processes.items() if name == "epikblox browser.exe"}
    candidates.difference_update(requested)
    closing_studios = {pid for pid in requested if processes.get(pid) == "epikblox studio.exe"}
    if not candidates and not closing_studios:
        return
    user = ct.windll.user32
    callback = ct.WINFUNCTYPE(w.BOOL, w.HWND, w.LPARAM)
    user.EnumWindows.argtypes = [callback, w.LPARAM]
    user.GetWindowThreadProcessId.argtypes = [w.HWND, ct.POINTER(w.DWORD)]
    user.GetWindow.argtypes = [w.HWND, w.UINT]
    user.GetWindow.restype = w.HWND
    user.GetPropW.argtypes = [w.HWND, w.LPCWSTR]
    user.GetPropW.restype = w.HANDLE
    user.GetClassNameW.argtypes = user.GetWindowTextW.argtypes = [w.HWND, w.LPWSTR, ct.c_int]
    user.FindWindowExW.argtypes = [w.HWND, w.HWND, w.LPCWSTR, w.LPCWSTR]
    user.FindWindowExW.restype = w.HWND
    user.GetWindowLongW.argtypes = [w.HWND, ct.c_int]
    user.IsWindowVisible.argtypes = user.IsWindowEnabled.argtypes = [w.HWND]
    user.PostMessageW.argtypes = [w.HWND, w.UINT, w.WPARAM, w.LPARAM]
    user.PostThreadMessageW.argtypes = [w.DWORD, w.UINT, w.WPARAM, w.LPARAM]
    visible = set()
    closed_frames = {}

    def has_open_dialog(hwnd):
        child = user.GetWindow(hwnd, 5)
        while child:
            if user.GetPropW(child, "Epikblox.Modal"):
                return True
            child = user.GetWindow(child, 2)
        return False

    def empty_studio_frame(hwnd):
        text = ct.create_unicode_buffer(64)
        user.GetClassNameW(hwnd, text, len(text))
        if text.value != "Epikblox-ATOM" or has_open_dialog(hwnd):
            return False
        user.GetWindowTextW(hwnd, text, len(text))
        if text.value != "Epikblox":
            return False
        mdi = user.FindWindowExW(hwnd, None, "MDIClient", None)
        child = user.GetWindow(mdi, 5) if mdi else None
        while child:
            if user.GetWindowLongW(child, -20) & 0x40:
                return False
            child = user.GetWindow(child, 2)
        return True

    @callback
    def visit(hwnd, _):
        pid = w.DWORD()
        thread = user.GetWindowThreadProcessId(hwnd, ct.byref(pid))
        if not user.IsWindowVisible(hwnd):
            if pid.value in closing_studios and empty_studio_frame(hwnd):
                closed_frames[pid.value] = thread
            return True
        visible.add(pid.value)
        if (pid.value in candidates and user.IsWindowEnabled(hwnd)
                and not user.GetWindow(hwnd, 4) and not has_open_dialog(hwnd)
                and user.PostMessageW(hwnd, 0x0010, 0, 0)):
            requested.add(pid.value)
            candidates.discard(pid.value)
        return True

    user.EnumWindows(visit, 0)
    for pid, thread in closed_frames.items():
        if pid not in visible:
            user.PostThreadMessageW(thread, 0x0012, 0, 0)
