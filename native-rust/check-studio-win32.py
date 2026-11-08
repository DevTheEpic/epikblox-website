"""Drive the real Win32 game window in the local integration fixture."""
import ctypes as C
from ctypes import wintypes as W
import sys
import time
from PIL import ImageGrab

user = C.WinDLL('user32', use_last_error=True)
kernel = C.WinDLL('kernel32', use_last_error=True)
user.SetProcessDPIAware()
title, _, expected_pid = sys.argv[1].partition('#')
action, *args = sys.argv[2:]
callback = C.WINFUNCTYPE(W.BOOL, W.HWND, W.LPARAM)
found = []


@callback
def find(hwnd, _):
    text = C.create_unicode_buffer(512)
    user.GetWindowTextW(hwnd, text, len(text))
    pid = W.DWORD()
    user.GetWindowThreadProcessId(hwnd, C.byref(pid))
    if text.value == title and user.IsWindowVisible(hwnd) and (not expected_pid or pid.value == int(expected_pid)):
        found.append(hwnd)
        return False
    return True


user.EnumWindows(find, 0)
if not found:
    raise RuntimeError(f'No visible window for {title} and pid {expected_pid}')
hwnd = W.HWND(found[0])
user.GetForegroundWindow.restype = W.HWND
thread = kernel.GetCurrentThreadId()
foreground_thread = user.GetWindowThreadProcessId(user.GetForegroundWindow(), None)
attached = foreground_thread and thread != foreground_thread and user.AttachThreadInput(thread, foreground_thread, True)
try:
    user.ShowWindow(hwnd, 9)  # SW_RESTORE
    user.BringWindowToTop(hwnd)
    user.SetForegroundWindow(hwnd)
finally:
    if attached:
        user.AttachThreadInput(thread, foreground_thread, False)
rect = W.RECT()
assert user.GetClientRect(hwnd, C.byref(rect))
base = W.POINT(0, 0)
assert user.ClientToScreen(hwnd, C.byref(base))
# The app uses design pixels for the UI, with Win32 positions in device pixels.
scale = user.GetDpiForWindow(hwnd) / 96
if action == 'capture':
    time.sleep(.35)
    image = ImageGrab.grab(bbox=(base.x, base.y, base.x+rect.right, base.y+rect.bottom), all_screens=True)
    if image.getextrema() == ((0, 0), (0, 0), (0, 0)):
        # On a headless desktop, ask the DWM compositor for that window.
        window = ImageGrab.grab(window=hwnd.value)
        outer = W.RECT()
        assert user.GetWindowRect(hwnd, C.byref(outer))
        x, y = base.x-outer.left, base.y-outer.top
        image = window.crop((x,y,x+rect.right,y+rect.bottom))
    image.save(args[0])
elif action == 'click':
    x, y = (round(int(n)*scale) for n in args)
    assert user.SetCursorPos(base.x+x,base.y+y)
    point = (y << 16) | x
    user.PostMessageW(hwnd, 0x0200, 0, point)  # WM_MOUSEMOVE
    time.sleep(.08)
    user.PostMessageW(hwnd, 0x0201, 1, point)
    time.sleep(.14)
    user.PostMessageW(hwnd, 0x0202, 0, point)
elif action == 'key':
    code = ord(args[0].upper())
    scancode = user.MapVirtualKeyW(code,0)
    user.PostMessageW(hwnd,0x0100,code,1 | (scancode << 16))
    time.sleep(float(args[1]))
    user.PostMessageW(hwnd,0x0101,code,1 | (scancode << 16) | (3 << 30))
else:
    raise ValueError(action)
