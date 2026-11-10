import ctypes as ct
from ctypes import wintypes as w
import time
from uuid import UUID


class UpdateCancelled(Exception):
    pass


class ProgressDialog:
    def __init__(self, version):
        self.version = version
        self.ptr = ct.c_void_p()
        self.initialized = False
        self.last_update = 0
        self.phase = None

    def __enter__(self):
        ole = ct.windll.ole32
        self.initialized = ole.CoInitializeEx(None, 2) in (0, 1)
        clsid = ct.create_string_buffer(UUID("f8383852-fcd3-11d1-a6b9-006097df5bd4").bytes_le)
        iid = ct.create_string_buffer(UUID("ebbc7c04-315e-11d2-b62f-006097df5bd4").bytes_le)
        if ole.CoCreateInstance(ct.byref(clsid), None, 1, ct.byref(iid), ct.byref(self.ptr)) >= 0:
            self.call(5, (w.LPCWSTR,), 'Downloading a "Better" version on Epikblox!')
            self.call(10, (w.DWORD,w.LPCWSTR,w.BOOL,ct.c_void_p), 1, "Updating EPIKBLOX to "+self.version, False, None)
            self.call(3, (w.HWND,ct.c_void_p,w.DWORD,ct.c_void_p), None, None, 4, None)
        return self

    def call(self, index, types=(), *args):
        methods = ct.cast(self.ptr, ct.POINTER(ct.POINTER(ct.c_void_p))).contents
        return ct.WINFUNCTYPE(ct.c_long, ct.c_void_p, *types)(methods[index])(self.ptr, *args)

    def update(self, phase, done=0, total=1):
        if not self.ptr:
            return
        now = time.monotonic()
        if self.phase == phase and now-self.last_update < 0.12 and done != total:
            return
        if self.call(7):
            raise UpdateCancelled()
        if self.phase != phase:
            self.call(10, (w.DWORD,w.LPCWSTR,w.BOOL,ct.c_void_p), 2, phase, False, None)
        self.call(9, (ct.c_ulonglong,ct.c_ulonglong), done, max(1,total))
        self.phase = phase
        self.last_update = now

    def __exit__(self, *_):
        if self.ptr:
            self.call(4)
            self.call(2)
            self.ptr = None
        if self.initialized:
            ct.windll.ole32.CoUninitialize()
