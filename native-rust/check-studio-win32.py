"""Drive the real Win32 game window in the local integration fixture."""
import ctypes as C
from pathlib import Path
from ctypes import wintypes as W
import sys
import time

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
if action=='capture':
    import struct, zlib
    gdi=C.WinDLL('gdi32',use_last_error=True)
    for func in [user.GetDC,gdi.CreateCompatibleDC,gdi.CreateCompatibleBitmap,gdi.SelectObject]:
        func.restype=C.c_void_p
    dc=C.c_void_p(user.GetDC(hwnd)); mem=C.c_void_p(gdi.CreateCompatibleDC(dc))
    width,height=rect.right,rect.bottom
    bmp=C.c_void_p(gdi.CreateCompatibleBitmap(dc,width,height))
    old=C.c_void_p(gdi.SelectObject(mem,bmp))
    try:
        assert gdi.BitBlt(mem,0,0,width,height,dc,0,0,0x00CC0020)
        gdi.SelectObject(mem,old)
        info=C.create_string_buffer(struct.pack('<IiiHHIIiiII',40,width,-height,1,32,0,0,0,0,0,0))
        pixels=C.create_string_buffer(width*height*4)
        assert gdi.GetDIBits(dc,bmp,0,height,pixels,C.byref(info),0)==height
        bgra=pixels.raw;rgb=bytearray(width*height*3)
        rgb[0::3],rgb[1::3],rgb[2::3]=bgra[2::4],bgra[1::4],bgra[0::4]
        rows=b''.join(b'\x00'+rgb[r*width*3:(r+1)*width*3] for r in range(height))
        def chunk(t, data):
            part=t+data
            return struct.pack('>I',len(data))+part+struct.pack('>I',zlib.crc32(part))
        with open(args[0],'wb') as capture:
            capture.write(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',width,height,8,2,0,0,0))+
                          chunk(b'IDAT',zlib.compress(rows,1))+chunk(b'IEND',b''))
    finally:
        gdi.SelectObject(mem,old);gdi.DeleteObject(bmp);gdi.DeleteDC(mem);user.ReleaseDC(hwnd,dc)
elif action=='resize':
    width,height=map(int,args)
    outer=W.RECT();assert user.GetWindowRect(hwnd,C.byref(outer))
    assert user.SetWindowPos(hwnd,0,0,0,width+outer.right-outer.left-rect.right,height+outer.bottom-outer.top-rect.bottom,0x16)
elif action=='minimize':
    user.ShowWindow(hwnd,6); assert user.IsIconic(hwnd)
elif action=='restore':
    assert not user.IsIconic(hwnd)
elif action in ('click','stop','confirm-leave','point'):
    if action=='point': x,y=round(float(args[0])*rect.right),round(float(args[1])*rect.bottom)
    elif action=='stop': x,y=rect.right//2,round(18*scale)
    elif action=='confirm-leave':
        w,h=rect.right/scale,rect.bottom/scale; modal=min(800,w-24)
        x,y=round(((w-modal)/2+12+(modal-36)/4)*scale),round((min(h*.1,65)+107)*scale)
    else: x,y=(round(int(n)*scale) for n in args)
    assert user.SetCursorPos(base.x+x,base.y+y)
    point = (y << 16) | x
    user.PostMessageW(hwnd, 0x0200, 0, point)  # WM_MOUSEMOVE
    time.sleep(.08)
    user.PostMessageW(hwnd, 0x0201, 1, point)
    time.sleep(.14)
    user.PostMessageW(hwnd, 0x0202, 0, point)
elif action=='screenshot-key':
    directory=Path(args[0]); existing=set(directory.glob('screenshot*.png'))
    code=0x7B  # VK_F12, sampled by raylib's screenshot handler
    bits=1 | (user.MapVirtualKeyW(code,0) << 16)
    if not user.PostMessageW(hwnd,0x0100,code,bits): raise OSError('Cannot send F12')
    try:
        limit=time.monotonic()+6
        while time.monotonic()<limit and not (set(directory.glob('screenshot*.png'))-existing):
            time.sleep(.05)
    finally:
        if not user.PostMessageW(hwnd,0x0101,code,bits | (3 << 30)): raise OSError('Cannot release F12')
elif action == 'key':
    keys={'F5':0x74,'F12':0x7B,'Escape':0x1B,'Left':0x25,'Right':0x27,'space':0x20}
    code=keys[args[0]] if args[0] in keys else ord(args[0].upper())
    scancode = user.MapVirtualKeyW(code,0)
    if args[0] in ('Left','Right'): scancode |= 0x100
    user.PostMessageW(hwnd,0x0100,code,1 | (scancode << 16))
    time.sleep(float(args[1]))
    user.PostMessageW(hwnd,0x0101,code,1 | (scancode << 16) | (3 << 30))
else:
    raise ValueError(action)
