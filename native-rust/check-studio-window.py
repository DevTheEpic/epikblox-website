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
if action in ('capture','click','key'):
    x11 = C.CDLL('libX11.so.6')
    xtst = C.CDLL('libXtst.so.6')
    x11.XOpenDisplay.restype = C.c_void_p
    display = C.c_void_p(x11.XOpenDisplay(None))
    if not display:
        raise RuntimeError('Failed to open test display')
    x11.XRaiseWindow(display, C.c_ulong(int(handle, 16)))
    x11.XSetInputFocus(display, C.c_ulong(int(handle, 16)), 2, 0)
    if action == 'capture':
        x11.XSync(display, 0)
        time.sleep(.35)
        subprocess.run(['import', '-window', handle, args[0]], check=True, timeout=10)
    elif action == 'click':
        x, y = map(int, args)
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
