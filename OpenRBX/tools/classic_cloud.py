"""Use the website's authenticated place endpoints from classic Studio."""
import argparse
import base64
import ctypes
from ctypes import wintypes
import hashlib
import http.cookiejar
import io
import json
import os
import re
from pathlib import Path
import tempfile
import time
from urllib.error import HTTPError
from urllib.parse import urlencode, urljoin, urlsplit
from urllib.request import build_opener, HTTPCookieProcessor, Request
from PIL import Image, ImageDraw
from classic_place import export_world, import_world
from classic_profile import ORIGIN, SameOrigin

COOKIE="__Host-epikblox_session"

def atomic(path,data):
    path.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent,delete=False) as tmp:tmp.write(data)
    os.replace(tmp.name,path)

def protect(data,encrypt):
    class Blob(ctypes.Structure):
        _fields_=[("n",wintypes.DWORD),("p",ctypes.POINTER(ctypes.c_ubyte))]
    buf=(ctypes.c_ubyte*len(data)).from_buffer_copy(data);before=Blob(len(data),buf);after=Blob()
    fn=ctypes.windll.crypt32.CryptProtectData if encrypt else ctypes.windll.crypt32.CryptUnprotectData
    if not fn(ctypes.byref(before),None,None,None,None,1,ctypes.byref(after)):raise ctypes.WinError()
    try:return ctypes.string_at(after.p,after.n)
    finally:ctypes.windll.kernel32.LocalFree(after.p)

class Api:
    def __init__(self,home):
        self.home=home
        self.jar=http.cookiejar.CookieJar()
        self.opener=build_opener(SameOrigin(),HTTPCookieProcessor(self.jar))
        self.cached=""
        try:self.cached=protect((home/"cloud-session.bin").read_bytes(),False).decode("ascii")
        except (OSError,UnicodeError):pass
    def request(self,method,path,body=None,login=False):
        from world_pages import PAGE_TYPE, UPLOAD_TYPE, large, json_upload, request_stream, read_response
        if not path.startswith("/") or path.startswith("//"):raise ValueError("Invalid website path")
        has_world=isinstance(body,dict) and isinstance(body.get("world"),dict)
        raw=None
        if has_world and not large(body["world"]):
            raw=json_upload(body)
        bulk=has_world and raw is None
        origin="https://epikblox-website.onrender.com" if path.startswith("/api/build/") else ORIGIN
        headers={"Accept":PAGE_TYPE+", application/json","Origin":origin,"User-Agent":"Epikblox-ClassicStudio/2"}
        if self.cached and not login:headers["Cookie"]=COOKIE+"="+self.cached
        spool=None
        if login:
            raw=urlencode(body).encode();headers["Content-Type"]="application/x-www-form-urlencoded"
        elif bulk:
            spool,size=request_stream(body);raw=spool;headers["Content-Length"]=str(size);headers["Content-Type"]=UPLOAD_TYPE
        else:
            if body is not None and raw is None:raw=json.dumps(body,separators=(",",":"),allow_nan=False).encode()
            if raw is not None:headers["Content-Type"]="application/json"
        class LoginRedirect(SameOrigin):
            def http_error_302(self,req,fp,code,msg,hdrs):
                target=urljoin(req.full_url,hdrs.get("Location",""))
                if urlsplit(target)[:2]!=urlsplit(origin)[:2]:raise ValueError("Unexpected sign-in redirect")
                return fp
            http_error_303=http_error_302
        opener=build_opener(LoginRedirect(),HTTPCookieProcessor(self.jar)) if login else self.opener
        req=Request(origin+path,raw,headers,method=method)
        try:
            with opener.open(req,timeout=120 if bulk else 20) as resp:
                if login:
                    self.jar.extract_cookies(resp,req)
                    self.cached=next((c.value for c in self.jar if c.name==COOKIE),"")
                    return None
                return read_response(resp)
        except HTTPError as error:
            try:message=json.loads(error.read(10000)).get("error")
            except (ValueError,AttributeError):message=None
            if error.code==409:raise ValueError(message or "This place changed on the website. Reopen the latest revision before saving.") from None
            raise ValueError(message or "Website request failed (HTTP %d)."%error.code) from None
        finally:
            if spool is not None:spool.close()
    def account(self):
        user=self.request("GET","/api/me")
        if not user.get("loggedIn"):return None
        if self.cached:atomic(self.home/"cloud-session.bin",protect(self.cached.encode("ascii"),True))
        if user.get("username"):atomic(self.home/"account.txt",user["username"].encode("utf-8"))
        return user

def account_pipe(stored):
    import struct
    import sys
    home=Path(os.environ["LOCALAPPDATA"])/"Epikblox"/"ClassicStudio"
    api=Api(home)
    try:
        if not stored:
            with sys.stdin.buffer as stream:
                fields=[]
                for limit in (254,128,16):
                    header=stream.read(4)
                    if len(header)!=4:raise ValueError("Incomplete sign-in request.")
                    n=struct.unpack("<I",header)[0]
                    if n>limit:raise ValueError("Invalid sign-in field.")
                    raw=stream.read(n*2)
                    if len(raw)!=n*2:raise ValueError("Incomplete sign-in request.")
                    fields.append(raw.decode("utf-16-le"))
                if stream.read(1):raise ValueError("Invalid sign-in request.")
            api.cached=""
            api.request("POST","/login",{"identifier":fields[0],"password":fields[1],"twoFactorCode":fields[2]},True)
        user=api.account() if api.cached else None
        if not user or not user.get("username"):raise ValueError("Check your username, password and two-factor code.")
        result="OK\t"+user["username"]
    except (OSError,TimeoutError):
        result="ERROR\tThe website could not be reached. Check your connection and try again."
    except ValueError:
        result="ERROR\tSign-in failed. Check your username, password and two-factor code."
    sys.stdout.buffer.write(result.encode("utf-8"))
    sys.stdout.buffer.flush()

def thumbnail(world):
    img=Image.new("RGB",(480,270),(185,214,239));draw=ImageDraw.Draw(img)
    shapes=[]
    parts=world["parts"]
    stride=max(1,(len(parts)+5999)//6000)
    for part in parts[::stride]:
        x,y,z=part["p"];w,h,d=part["s"]
        corners=[(x+(w/2 if i&1 else -w/2),y+(h/2 if i&2 else -h/2),z+(d/2 if i&4 else -d/2)) for i in range(8)]
        for face,shade in (((2,3,7,6),1),((4,5,7,6),.78),((1,3,7,5),.65)):
            points=[corners[i] for i in face]
            shapes.append((sum(px+py+pz for px,py,pz in points)/4,[(px-pz,(px+pz)*.45-py) for px,py,pz in points],part["color"],shade))
    if shapes:
        points=[p for _,poly,_,_ in shapes for p in poly];xs,ys=zip(*points)
        scale=min(450/max(max(xs)-min(xs),1),245/max(max(ys)-min(ys),1));cx=(max(xs)+min(xs))/2;cy=(max(ys)+min(ys))/2
        for _,poly,color,shade in sorted(shapes,key=lambda face:face[0]):
            rgb=tuple(round(int(color[i:i+2],16)*shade) for i in (1,3,5))
            draw.polygon([(240+(x-cx)*scale,135+(y-cy)*scale) for x,y in poly],fill=rgb)
    stream=io.BytesIO();img.save(stream,"PNG")
    return "data:image/png;base64,"+base64.b64encode(stream.getvalue()).decode("ascii")

PLACE_UUID = re.compile(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}")

def validate_state(state):
    if not isinstance(state,dict) or not isinstance(state.get("id"),str) or not PLACE_UUID.fullmatch(state["id"]):
        raise ValueError("Invalid website place ID. Reopen the place from Epikblox.")
    revision=state.get("revision")
    if type(revision) is not int or not 1 <= revision < 2**53 or not isinstance(state.get("world"),dict):
        raise ValueError("Invalid website revision. Reopen the place from Epikblox.")

def save_place(api,state,filename,name,publish,save_state):
    if state is not None:
        validate_state(state)
    world=export_world(filename,(state or {}).get("world"))
    route="/api/build/v5/games" if "classicPlace" in world else "/api/build/v4/games"
    if not state:
        created=api.request("POST",route,{"name":name})
        state={"id":created["id"],"name":name,"revision":created.get("revision",1),"world":created.get("world",{})}
        validate_state(state)
        save_state(state) # retries use the same new draft
    path=route+"/"+state["id"]
    body={"name":name,"revision":state["revision"],"world":world}
    if publish:body["thumbnail"]=thumbnail(world)
    reply=api.request("POST" if publish else "PUT",path+"/publish" if publish else path,body)
    next_state=dict(state,name=name,revision=reply["revision"],world=world)
    validate_state(next_state)
    save_state(next_state)
    return next_state

def choose_account(root, api, allow_guest):
    import tkinter as tk
    from tkinter import messagebox, simpledialog, ttk

    try:
        remembered = (api.home/"account.txt").read_text(encoding="utf-8").strip()
    except OSError:
        remembered = ""
    class Login(simpledialog.Dialog):
        def body(self, frame):
            self.account = None
            self.fields = []
            if hasattr(root,"epik_icon"):
                ttk.Label(frame,image=root.epik_icon).grid(row=0,column=0,rowspan=3,padx=(6,12),pady=6)
            for i, label in enumerate(("Username or email", "Password", "Two-factor code (if used)")):
                ttk.Label(frame,text=label).grid(row=i,column=1,sticky="w",padx=6,pady=4)
                entry=ttk.Entry(frame,width=32,show="*" if i==1 else "")
                entry.grid(row=i,column=2,padx=6,pady=4)
                self.fields.append(entry)
            self.fields[0].insert(0,remembered)
            return self.fields[1] if remembered else self.fields[0]

        def buttonbox(self):
            bar=ttk.Frame(self)
            self.status=ttk.Label(self,text="",wraplength=360)
            self.status.pack(padx=8)
            self.submit=ttk.Button(bar,text="Sign in",command=self.ok)
            self.submit.pack(side="left",padx=4)
            if allow_guest:
                ttk.Button(bar,text="Guest",command=self.guest).pack(side="left",padx=4)
            else:
                ttk.Button(bar,text="Cancel",command=self.cancel).pack(side="left",padx=4)
            bar.pack(padx=8,pady=8)
            self.bind("<Return>",self.ok)
            self.bind("<Escape>",self.cancel)

        def guest(self):
            self.result={"guest":True}
            self.destroy()

        def ok(self, event=None):
            import queue
            import threading
            if getattr(self,"working",False):return
            name,password,factor=[f.get() for f in self.fields]
            if not name.strip() or not password:
                self.status.configure(text="Enter your username and password.")
                return
            self.working=True
            self.submit.configure(state="disabled")
            self.status.configure(text="Signing in...")
            result=queue.Queue(1)
            def authenticate():
                try:
                    candidate=Api(api.home)
                    candidate.cached=""
                    candidate.request("POST","/login",{"identifier":name,"password":password,"twoFactorCode":factor},True)
                    user=candidate.account()
                    if not user:raise ValueError("Check your username, password and two-factor code.")
                    result.put((candidate,user,None))
                except Exception as error:
                    result.put((None,None,str(error)))
            def finish():
                if result.empty():
                    self.after(60,finish)
                    return
                candidate,user,error=result.get()
                self.working=False
                if error:
                    self.submit.configure(text="Try again",state="normal")
                    self.status.configure(text=error)
                    return
                api.cached=candidate.cached
                self.result=user
                self.destroy()
            threading.Thread(target=authenticate,daemon=True).start()
            self.after(60,finish)

    return Login(root,"Sign in to "+root.title()).result

def app_dialog(kind, *fields):
    import sys
    line = " ".join([kind, *(str(value).encode("utf-8").hex() or "-" for value in fields)])
    if len(line) > 1024*1024:
        raise ValueError("The place selection is too large for this view.")
    sys.stdout.buffer.write((line+"\n").encode("ascii"))
    sys.stdout.buffer.flush()
    reply = sys.stdin.buffer.readline(8192).strip().split()
    if reply == [b"CANCEL"]:return None
    if len(reply)!=2 or reply[0]!=b"OK":raise OSError("Studio closed the dialog connection.")
    return "" if reply[1]==b"-" else bytes.fromhex(reply[1].decode("ascii")).decode("utf-8")

def browse_models(api, filename, dialog):
    from creator_scene import to_xml
    cursors=[""]
    while True:
        page=api.request("GET","/api/toolbox/models"+("?" + urlencode({"before":cursors[-1]}) if cursors[-1] else ""))
        models=page["models"]
        labels=[f"{m['name']} — {m['creator']} ({m['objects']} objects, {m['scripts']} scripts)" for m in models]
        if len(cursors)>1:labels.append("Previous page")
        if page.get("next"):labels.append("Next page")
        if not labels:
            dialog("INFO","Toolbox","No shared models yet. To add the first model, select it in Explorer and choose Share selected model.")
            return 2
        choice=dialog("CHOOSE","Toolbox","Choose a shared model",*labels)
        if choice is None:return 2
        index=int(choice)
        if index<len(models):
            selected=models[index]
            record=api.request("GET","/api/toolbox/models/"+selected["id"])
            if record["scripts"]:
                question=f"{record['name']} by {record['creator']} contains {record['scripts']} script(s). Insert this model? Review its scripts in Explorer before playtesting."
                if dialog("CONFIRM","Insert shared model",question) is None:continue
            atomic(filename,to_xml(record["scene"]))
            return 0
        if len(cursors)>1 and index==len(models):cursors.pop()
        else:cursors.append(page["next"])

def share_model(api, filename, suggested, dialog):
    from creator_scene import from_xml
    if filename.stat().st_size>12*1024*1024:raise ValueError("The selected model is too large for the Toolbox.")
    scene=from_xml(filename)
    name=dialog("INPUT","Share model","Name in the public Studio Toolbox",suggested[:80])
    if not name or not name.strip():return 2
    name=name.strip()
    if dialog("CONFIRM","Share model",f"Share {name} publicly, including its scripts, so other creators can insert and edit a copy?") is None:return 2
    api.request("POST","/api/toolbox/models",{"name":name,"scene":scene})
    dialog("INFO","Toolbox",name+" is available in Browse shared models.")
    return 0

def main(argv):
    import tkinter as tk
    from tkinter import messagebox, simpledialog, ttk
    parser=argparse.ArgumentParser()
    parser.add_argument("action",choices=("welcome","open","save","publish","model-browse","model-share"));parser.add_argument("--file",required=True,type=Path)
    parser.add_argument("--state",required=True,type=Path);parser.add_argument("--name",default="My place")
    parser.add_argument("--guest-session",action="store_true")
    parser.add_argument("--native-dialogs",action="store_true")
    parser.add_argument("--identity-out",type=Path,required=True)
    args=parser.parse_args(argv)
    home=Path(os.environ["LOCALAPPDATA"])/"Epikblox"/"ClassicStudio"
    import sys
    root=None
    if not args.native_dialogs:
        root=tk.Tk();root.title("EPIKBLOX Player" if os.environ.get("EPIKBLOX_ROLE")=="Player" else "EPIKBLOX Studio");root.withdraw()
        branding=Path(getattr(sys,"_MEIPASS",Path(__file__).resolve().parents[1]/"assets"/"branding"))
        icon=branding/"App_LOGO.png"
        if icon.is_file():
            from PIL import Image, ImageTk
            with Image.open(icon) as artwork:
                artwork.thumbnail((64,64),Image.Resampling.LANCZOS)
                root.epik_icon=ImageTk.PhotoImage(artwork.copy(),master=root)
            root.iconphoto(True,root.epik_icon)
    api=Api(home)
    def fail(e):
        if args.native_dialogs:app_dialog("ERROR","EPIKBLOX Studio",str(e)[:1400])
        else:messagebox.showerror("EPIKBLOX Studio",str(e),parent=root)
    try:
        if args.action=="welcome":
            user=choose_account(root,api,True)
            if not user: return 2
            atomic(args.identity_out,user.get("username","").encode("utf-8"))
            return 0
        if args.action=="model-browse":
            return browse_models(api,args.file,app_dialog)
        user=None if args.guest_session else api.account()
        if not user:
            if args.native_dialogs:
                if app_dialog("SIGNIN") is None:return 2
                api=Api(home);user=api.account()
            else:user=choose_account(root,api,False)
            if not user:return 2
        username=user["username"]
        atomic(args.identity_out,username.encode("utf-8"))
        if args.action=="model-share":
            return share_model(api,args.file,args.name,app_dialog)
        def persist(state):
            atomic(args.state,json.dumps(dict(state,account=username),ensure_ascii=False).encode("utf-8"))
        if args.action=="open":
            owned=api.request("GET","/api/build/games").get("games",[])
            shared=api.request("GET","/api/build/dashboard").get("shared",[])
            games={v["id"]:v for v in [*owned,*shared]}
            if not games:raise ValueError("This account has no places. Use File > Save to Epikblox to create a draft.")
            choices=list(games.values())
            class Places(simpledialog.Dialog):
                def body(self,frame):
                    self.list=tk.Listbox(frame,width=54,height=min(16,len(choices)),exportselection=False)
                    self.list.pack()
                    for g in choices:self.list.insert("end",g["name"])
                    self.list.selection_set(0);self.list.bind("<Double-Button-1>",lambda e:self.ok())
                    return self.list
                def apply(self):self.result=choices[self.list.curselection()[0]]["id"]
            if args.native_dialogs:
                selected=app_dialog("CHOOSE","Open from Epikblox","Choose a place",*(g["name"] for g in choices))
                key=choices[int(selected)]["id"] if selected is not None and selected.isdecimal() and int(selected)<len(choices) else None
            else:key=Places(root,username+" — Open from Epikblox").result
            if not key:return 2
            place=api.request("GET","/api/build/games/"+key)
            validate_state(place)
            atomic(args.file,import_world(place["world"]))
            atomic(Path(str(args.file)+".title"),place["name"].encode("utf-8"))
            persist({k:place[k] for k in ("id","name","revision","world")});return 0
        state=json.loads(args.state.read_bytes()) if args.state.is_file() else None
        if state and state.get("account","").casefold()!=username.casefold():raise ValueError("This place belongs to a different signed-in editing session.")
        name=(state or {}).get("name")
        if not name:
            name=app_dialog("INPUT","Save to Epikblox","Place name",args.name) if args.native_dialogs else simpledialog.askstring("Save to Epikblox","Place name",initialvalue=args.name,parent=root)
            if not name:return 2
        if args.action=="publish":
            label="Publish "+name+" to the website?"
            confirmed=(app_dialog("CONFIRM","Publish to Epikblox",label) is not None) if args.native_dialogs else messagebox.askokcancel("Publish to Epikblox",label,parent=root)
            if not confirmed:return 2
        updated=save_place(api,state,args.file,name,args.action=="publish",persist)
        notice=("%s was published." if args.action=="publish" else "%s was saved to your places.")%updated["name"]
        if args.native_dialogs:app_dialog("INFO","EPIKBLOX Studio",notice)
        else:messagebox.showinfo("EPIKBLOX Studio",notice,parent=root)
        return 0
    except Exception as error:
        fail(error);return 1
    finally:
        if root is not None:root.destroy()
