"""Watch both Epikblox services from the Studio process; an expired reply disables Play."""
import ctypes
import json
import os
from pathlib import Path
import secrets
import time
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from classic_profile import ORIGIN
from classic_protocol import UPDATE_ID

SERVER = "https://epikblox-website.onrender.com"

def fetch(origin, query):
    url = origin + "/api/studio/update?" + query
    req = Request(url, headers={"User-Agent":"Epikblox-ClassicStudio/2","Accept":"application/json","Cache-Control":"no-cache"})
    with urlopen(req, timeout=4) as response:
        if response.geturl() != url or response.status != 200:
            return {}
        data = response.read(2049)
        return json.loads(data) if len(data) <= 2048 else {}

def connected(read=fetch):
    nonce = secrets.token_hex(16)
    query = urlencode({"updateId": UPDATE_ID, "nonce": nonce})
    for role, origin in (("website", ORIGIN), ("server", SERVER)):
        answer = read(origin, query)
        if not isinstance(answer,dict) or answer.get("compatible") is not True or answer.get("role") != role:
            return False
        if answer.get("nonce") != nonce or answer.get("updateId") != UPDATE_ID:
            return False
        if role == "website" and answer.get("appUpdateId") != UPDATE_ID:
            return False
    return True

def watch(status, parent):
    from classic_cloud import atomic
    kernel = ctypes.windll.kernel32
    kernel.OpenProcess.restype = ctypes.c_void_p
    handle = kernel.OpenProcess(0x00100000, False, int(parent))
    if not handle: return
    handle = ctypes.c_void_p(handle)
    path = Path(status)
    try:
        while kernel.WaitForSingleObject(handle,0) == 258:
            try: ready = connected()
            except (OSError,ValueError,TimeoutError): ready = False
            atomic(path,b"1" if ready else b"0")
            if kernel.WaitForSingleObject(handle,10000) != 258: break
    finally:
        kernel.CloseHandle(handle)
        path.unlink(missing_ok=True)
