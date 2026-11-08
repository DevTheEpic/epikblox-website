"""Send X11 input to a named native window on the disposable test display."""
import ctypes as C
import re
import subprocess
import sys
import time


def window(title):
    title, _, pid = title.partition('#')
    tree = subprocess.check_output(['xwininfo', '-root', '-tree'], text=True)
    pattern = r'^\s*(0x[\da-f]+) "' + re.escape(title) + r'".*?\d+x\d+\+[-\d]+\+[-\d]+\s+\+([-\d]+)\+([-\d]+)'
    for match in re.finditer(pattern, tree, re.M):
        if not pid or subprocess.check_output(['xprop','-id',match[1],'_NET_WM_PID'],text=True).strip().endswith('= '+pid):
            return match[1], int(match[2]), int(match[3])
    raise RuntimeError(f'{title} has no visible X window')


name, action, *args = sys.argv[1:]
handle, left, top = window(name)
if action in ('capture','click','key','resize','minimize','restore','stop','confirm-leave','point','scroll','replace-field'):
    x11 = C.CDLL('libX11.so.6')
    xtst = C.CDLL('libXtst.so.6')
    x11.XOpenDisplay.restype = C.c_void_p
    display = C.c_void_p(x11.XOpenDisplay(None))
    if not display:
        raise RuntimeError('Failed to open test display')
    if action!='restore':
        x11.XRaiseWindow(display, C.c_ulong(int(handle, 16)))
        x11.XSetInputFocus(display, C.c_ulong(int(handle, 16)), 2, 0)
    def client_point(x, y):
        # Negative coordinates follow a dock anchored to the opposite client edge.
        if x < 0 or y < 0:
            geometry = subprocess.check_output(['xwininfo', '-id', handle], text=True)
            if x < 0:
                x += int(re.search(r'Width: (\d+)', geometry)[1])
            if y < 0:
                y += int(re.search(r'Height: (\d+)', geometry)[1])
        return x, y

    if action == 'capture':
        x11.XSync(display, 0)
        time.sleep(.35)
        subprocess.run(['import', '-window', handle, args[0]], check=True, timeout=10)
    elif action == 'resize':
        w,h=map(int,args);x11.XResizeWindow(display,C.c_ulong(int(handle,16)),w,h)
    elif action == 'minimize':
        x11.XUnmapWindow(display,C.c_ulong(int(handle,16)))
    elif action == 'restore':
        x11.XMapRaised(display,C.c_ulong(int(handle,16)))
        x11.XSync(display,0); x11.XSetInputFocus(display,C.c_ulong(int(handle,16)),2,0)
    elif action == 'replace-field':
        def key(name,down):
            code=x11.XKeysymToKeycode(display,x11.XStringToKeysym(name.encode()))
            assert code, name
            xtst.XTestFakeKeyEvent(display,code,int(down),0)
            x11.XSync(display,0)
            time.sleep(.035)
        key('Control_L',True);key('a',True);key('a',False);key('Control_L',False)
        for ch in args[0]:
            if ch=='#':key('Shift_L',True)
            name={'#':'3','.':'period'}.get(ch,ch)
            key(name,True);key(name,False)
            if ch=='#':key('Shift_L',False)
        key('Return',True);key('Return',False)
    elif action == 'scroll':
        x,y,ticks=map(int,args)
        x,y=client_point(x,y)
        xtst.XTestFakeMotionEvent(display,-1,left+x,top+y,0)
        button=5 if ticks<0 else 4
        for _ in range(abs(ticks)):
            xtst.XTestFakeButtonEvent(display,button,1,0)
            xtst.XTestFakeButtonEvent(display,button,0,0)
            x11.XSync(display,0)
            time.sleep(.025)
    elif action in ('click','stop','confirm-leave','point'):
        if action in ('stop','confirm-leave','point'):
            result=subprocess.check_output(['xwininfo','-id',handle],text=True)
            width=int(re.search(r'Width: (\d+)',result).group(1))
            height=int(re.search(r'Height: (\d+)',result).group(1))
            if action=='point': x,y=round(float(args[0])*width),round(float(args[1])*height)
            elif action=='stop': x,y=width//2,18
            else:
                modal=min(800,width-24);x=int((width-modal)/2+12+(modal-36)/4);y=int(min(height*.1,65)+107)
        else: x, y = client_point(*map(int, args))
        xtst.XTestFakeMotionEvent(display, -1, left+x, top+y, 0)
        x11.XSync(display, 0)
        time.sleep(.06)
        xtst.XTestFakeButtonEvent(display, 1, 1, 0)
        x11.XSync(display, 0)
        time.sleep(.12)
        xtst.XTestFakeButtonEvent(display, 1, 0, 0)
    elif action == 'key':
        key = x11.XKeysymToKeycode(display, x11.XStringToKeysym(args[0].encode()))
        xtst.XTestFakeKeyEvent(display, key, 1, 0)
        x11.XSync(display, 0)
        time.sleep(float(args[1]))
        xtst.XTestFakeKeyEvent(display, key, 0, 0)
    else:
        raise ValueError(action)
    x11.XSync(display, 0)
    x11.XCloseDisplay(display)
