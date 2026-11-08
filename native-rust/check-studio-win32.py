"""Drive the real Win32 game window in the local integration fixture."""
import ctypes as C
from pathlib import Path
from ctypes import wintypes as W
import json
import re
import sys
import time

user = C.WinDLL('user32', use_last_error=True)
kernel = C.WinDLL('kernel32', use_last_error=True)
user.SetProcessDPIAware()
title, _, requested = sys.argv[1].partition('#')
action, *args = sys.argv[2:]
if not requested.isdigit() or int(requested)<=0:
    sys.exit('Target must include native window title and positive child PID')
expected_pid=int(requested)
report={'action':action,'expectedPid':expected_pid,'title':title,'utcEpochMs':round(time.time()*1000)}
def unhandled(kind,value,trace):
    print(json.dumps({**report,'error':str(value)}),file=sys.stderr,flush=True)
    sys.__excepthook__(kind,value,trace)
sys.excepthook=unhandled

def fail(message,code=1):
    print(json.dumps({**report,'error':message}),file=sys.stderr,flush=True)
    sys.exit(code)
def checked(value,operation):
    if not value:
        err=C.get_last_error()
        fail(f'{operation} failed with Win32 error {err}: {C.FormatError(err).strip()}')
    return value
user.GetForegroundWindow.restype=W.HWND
user.GetFocus.restype=W.HWND
kernel.OpenProcess.restype=W.HANDLE
kernel.CloseHandle.argtypes=[W.HANDLE]
process=checked(kernel.OpenProcess(0x1000,False,expected_pid),'OpenProcess')
try:
    exit_code=W.DWORD();checked(kernel.GetExitCodeProcess(W.HANDLE(process),C.byref(exit_code)),'GetExitCodeProcess')
    if exit_code.value!=259:fail(f'Target process already exited with {exit_code.value}')
finally:kernel.CloseHandle(process)

def owner(hwnd):
    pid=W.DWORD();thread=user.GetWindowThreadProcessId(W.HWND(hwnd),C.byref(pid)) if hwnd else 0
    return thread,pid.value
callback=C.WINFUNCTYPE(W.BOOL,W.HWND,W.LPARAM)
found=[]
@callback
def find(hwnd,_):
    text=C.create_unicode_buffer(512);user.GetWindowTextW(hwnd,text,len(text))
    diagnostic=title in ('EpikBlox','EpikBlox Studio') and re.fullmatch(re.escape(title)+r' \[Frame Capture [0-9a-fA-F]{12}\]',text.value)
    if (text.value==title or diagnostic) and user.IsWindowVisible(hwnd) and owner(hwnd)[1]==expected_pid:found.append((hwnd,text.value))
    return True
checked(user.EnumWindows(find,0),'EnumWindows')
if not found:fail('Verified process has no matching visible window yet',11)
if len(found)!=1:fail('Multiple visible windows match this PID and title')
handle,matched_title=found[0];hwnd=W.HWND(handle)
target_thread,pid=owner(handle)
report.update(hwnd=hex(handle),matchedTitle=matched_title,actualPid=pid,targetThread=target_thread)
# Emit the target before a Win32 call can stall. A killed helper still leaves its HWND, PID and state.
print(json.dumps({**report, 'stage':'target_verified','initialForeground':hex(user.GetForegroundWindow() or 0),
                  'initialMinimized':bool(user.IsIconic(hwnd))}),file=sys.stderr,flush=True)
if action in ('minimize','restore'):
    minimized=action=='minimize'
    if bool(user.IsIconic(hwnd)) != minimized:
        checked(user.ShowWindowAsync(hwnd,6 if minimized else 9),'ShowWindowAsync')
    deadline=time.monotonic()+6
    while time.monotonic()<deadline and bool(user.IsIconic(hwnd))!=minimized:
        time.sleep(.05)
    if bool(user.IsIconic(hwnd))!=minimized:fail('Window did not enter the requested minimize/restore state')
    print(json.dumps({**report,'minimized':minimized,'foregroundAfter':hex(user.GetForegroundWindow() or 0)}),flush=True)
    sys.exit(0)
current=kernel.GetCurrentThreadId();foreground=user.GetForegroundWindow();fg_thread,_=owner(foreground)
attached=[]
try:
    for tid in set([target_thread,fg_thread])-{current,0}:
        if user.AttachThreadInput(current,tid,True):attached.append(tid)
    user.ShowWindow(hwnd,9)
    user.BringWindowToTop(hwnd);user.SetForegroundWindow(hwnd)
    if target_thread==current or target_thread in attached:user.SetFocus(hwnd)
    foreground=user.GetForegroundWindow();focus=user.GetFocus()
    report.update(foregroundHwnd=hex(foreground or 0),foregroundPid=owner(foreground)[1],focusedHwnd=hex(focus or 0),focusedPid=owner(focus)[1])
finally:
    for tid in attached:user.AttachThreadInput(current,tid,False)
if action in ('key','screenshot-key','point','click','stop','confirm-leave'):
    if foreground!=handle or focus!=handle:
        fail('Target window did not acquire keyboard focus; input was not sent')
def post(msg,wparam,lparam,label):
    C.set_last_error(0)
    checked(user.PostMessageW(hwnd,msg,wparam,lparam),label)
    report[label]='queued'
rect = W.RECT()
assert user.GetClientRect(hwnd, C.byref(rect))
base = W.POINT(0, 0)
assert user.ClientToScreen(hwnd, C.byref(base))
# The app uses design pixels for the UI, with Win32 positions in device pixels.
scale = user.GetDpiForWindow(hwnd) / 96
if action=='fit-test-window':
    # Isolated hosted test desktop only. Capture must never read beyond its output.
    class MonitorInfo(C.Structure):
        _fields_=[('size',W.DWORD),('monitor',W.RECT),('work',W.RECT),('flags',W.DWORD)]
    user.MonitorFromWindow.argtypes=[W.HWND,W.DWORD]
    user.MonitorFromWindow.restype=W.HANDLE
    mon=checked(user.MonitorFromWindow(hwnd,2),'MonitorFromWindow')
    user.GetMonitorInfoW.argtypes=[W.HANDLE,C.POINTER(MonitorInfo)]
    info=MonitorInfo();info.size=C.sizeof(info)
    checked(user.GetMonitorInfoW(mon,C.byref(info)),'GetMonitorInfoW')
    area=info.work
    width=min(860,area.right-area.left-32);height=min(660,area.bottom-area.top-32)
    if width<800 or height<600:fail('Hosted work area cannot hold a complete native test window')
    checked(user.SetWindowPos(hwnd,0,area.left+16,area.top+16,width,height,0x14),'Place test window within monitor')
    time.sleep(.25)
    client=W.RECT();checked(user.GetClientRect(hwnd,C.byref(client)),'Read placed client rect')
    tl=W.POINT(client.left,client.top);br=W.POINT(client.right,client.bottom)
    checked(user.ClientToScreen(hwnd,C.byref(tl)),'Map client start to screen')
    checked(user.ClientToScreen(hwnd,C.byref(br)),'Map client end to screen')
    report.update(clientPixels=[tl.x,tl.y,br.x,br.y],workArea=[area.left,area.top,area.right,area.bottom])
    if not (area.left<=tl.x<br.x<=area.right and area.top<=tl.y<br.y<=area.bottom):
        fail('Placed native test window exceeds verified work area')
elif action=='capture':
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
        report['source']='window_client_dc';report['allBlack']=not any(rgb)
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
elif action in ('click','stop','confirm-leave','point'):
    if action=='point': x,y=round(float(args[0])*rect.right),round(float(args[1])*rect.bottom)
    elif action=='stop': x,y=rect.right//2,round(18*scale)
    elif action=='confirm-leave':
        w,h=rect.right/scale,rect.bottom/scale; modal=min(800,w-24)
        x,y=round(((w-modal)/2+12+(modal-36)/4)*scale),round((min(h*.1,65)+107)*scale)
    else: x,y=(round(int(n)*scale) for n in args)
    assert user.SetCursorPos(base.x+x,base.y+y)
    point = (y << 16) | x
    post(0x0200, 0, point,'WM_MOUSEMOVE')  # WM_MOUSEMOVE
    time.sleep(.08)
    post(0x0201, 1, point,'WM_LBUTTONDOWN')
    time.sleep(.14)
    post(0x0202, 0, point,'WM_LBUTTONUP')
elif action=='screenshot-key':
    directory=Path(args[0]).resolve(strict=True)
    if not directory.is_dir():fail('Expected native screenshot working directory is missing')
    report['directory']=str(directory)
    existing={p.name for p in directory.glob('screenshot*.png')}
    code=0x7B;bits=1 | (user.MapVirtualKeyW(code,0) << 16)
    report['file']=None
    try:
        # A successful PostMessage only proves queueing. Synchronously deliver this
        # particular F12 edge so we can distinguish dispatch from rendering a PNG.
        sent=C.c_size_t();C.set_last_error(0)
        checked(user.SendMessageTimeoutW(hwnd,0x0100,code,bits,0x0003,6000,C.byref(sent)),'Dispatch F12 WM_KEYDOWN')
        report['WM_KEYDOWN']='wndproc_returned'
        limit=time.monotonic()+float(args[1] if len(args)>1 else 6)
        while time.monotonic()<limit:
            fresh=sorted(p.name for p in directory.glob('screenshot*.png') if p.name not in existing)
            if fresh:
                report['file']=fresh[-1];break
            time.sleep(.04)
    finally:post(0x0101,code,bits | (3 << 30),'WM_KEYUP')
elif action == 'key':
    keys={'F5':0x74,'F8':0x77,'F12':0x7B,'Escape':0x1B,'Left':0x25,'Right':0x27,'space':0x20}
    code=keys[args[0]] if args[0] in keys else ord(args[0].upper())
    scancode = user.MapVirtualKeyW(code,0)
    if args[0] in ('Left','Right'): scancode |= 0x100
    post(0x0100,code,1 | (scancode << 16),'WM_KEYDOWN')
    time.sleep(float(args[1]))
    post(0x0101,code,1 | (scancode << 16) | (3 << 30),'WM_KEYUP')
else:
    raise ValueError(action)

if action=='screenshot-key':
    following=user.GetForegroundWindow()
    report['foregroundAfterHwnd']=hex(following or 0)
    report['foregroundAfterPid']=owner(following)[1]
    if following!=handle or not user.IsWindow(hwnd) or owner(handle)[1]!=expected_pid:
        fail('Capture window changed while the trigger was active')
print(json.dumps(report),flush=True)
