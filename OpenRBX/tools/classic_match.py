"""Join the same published rooms as the Windows Player and drive the classic engine."""
from classic_transport import RoomConnection
import concurrent.futures
import hashlib
import http.client
import json
import math
import os
from pathlib import Path
import queue
import re
import secrets
import select
import socket
import subprocess
import sys
import tempfile
import threading
import time
from urllib.parse import parse_qs, urlencode, urlsplit
from xml.etree import ElementTree as ET
from zipfile import ZipFile
from classic_place import add, matrix, nearest, scalar, vec
from functools import lru_cache

ACCOUNT="https://epikblox-website.onrender.com"
SITE="https://epikblox-website.justusguy421.workers.dev"
VERSION=13
BUILTINS={"crossroads","doomspire","fencing","midnight-sword-fight","speeding-wall","moon-falling","terrian-test","teapots-of-doom"}
UUID=re.compile(r"[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\Z")
brick=lru_cache(maxsize=512)(nearest)
def route(url):
    u=urlsplit(url)
    if len(url)>2048 or u.username or u.password or u.fragment or "\\" in url:raise ValueError("Invalid game address.")
    args=parse_qs(u.query,strict_parsing=True)
    if any(len(v)!=1 for v in args.values()):raise ValueError("Invalid game address.")
    sid=args.pop("serverId",[""])[0]
    if sid and not UUID.fullmatch(sid):raise ValueError("Invalid game server.")
    if u.scheme=="epikblox" and u.netloc in ("play","build") and u.path in ("","/"):
        game=args.pop("game",[""])[0]
        if u.netloc=="build":game="build:"+game
    else:
        if u.scheme+"://"+u.netloc not in (ACCOUNT,SITE):raise ValueError("Untrusted game address.")
        path=u.path.removeprefix("/new/") if u.path.startswith("/new/") else u.path.lstrip("/")
        path=path.strip("/")
        if path.startswith("play/community/"):
            segments=path.split("/")
            if len(segments) not in (3,4):raise ValueError("Invalid community place.")
            game="community:"+segments[2]
        elif path.startswith("play/"):game=path[5:]
        elif path=="build":game="build:"+args.pop("game",[""])[0]
        else:raise ValueError("Invalid game address.")
    if args:raise ValueError("Invalid game address.")
    if game=="test":game="crossroads"
    if game.startswith("community-"):game="community:"+game[10:]
    if game.isdecimal():game="community:"+game
    if game not in BUILTINS and not re.fullmatch(r"community:[1-9][0-9]{0,14}(?::[1-9][0-9]{0,14})?",game) and not (game.startswith(("preview:","build:")) and UUID.fullmatch(game.split(":")[1])):raise ValueError("Unknown game.")
    return game,sid

class Api:
    def __init__(self,origin,cookie=""):
        self.origin=origin;self.cookie=cookie;self.conn=None
        u=urlsplit(origin)
        if origin not in (ACCOUNT,SITE) and not (u.scheme=="http" and u.hostname in ("localhost","127.0.0.1")):raise ValueError("Untrusted service.")
    def close(self):
        if self.conn:self.conn.close();self.conn=None
    def request(self,method,path,body=None,bearer=""):
        u=urlsplit(self.origin)
        if self.conn is None:
            cls=http.client.HTTPSConnection if u.scheme=="https" else http.client.HTTPConnection
            self.conn=cls(u.hostname,u.port,timeout=14)
        headers={"Accept":"application/json","User-Agent":"EpikbloxApp/Desktop/1.290.11430 EpikbloxClassic/0.5.1","Origin":self.origin}
        if self.cookie:headers["Cookie"]=self.cookie
        if bearer:headers["Authorization"]="Bearer "+bearer
        if method=="POST":headers["Content-Type"]="application/json"
        data=None if body is None else json.dumps(body,separators=(",",":")).encode()
        try:
            self.conn.request(method,path,body=data,headers=headers);r=self.conn.getresponse()
            raw=r.read(12*1024*1024+1)
            if len(raw)>12*1024*1024:raise ValueError("Game data is too large.")
            if not 200<=r.status<300:
                try:reason=json.loads(raw).get("error")
                except (ValueError,AttributeError):reason=None
                raise ValueError(str(reason or f"The game service returned {r.status}.")[:220])
            return json.loads(raw or b"{}")
        except (OSError,http.client.HTTPException):
            self.close();raise

def bounded_vector(value,length,limit=100000):
    if not isinstance(value,(list,tuple)) or len(value)!=length or not all(type(n) in (int,float) and math.isfinite(n) and abs(n)<=limit for n in value):
        raise ValueError("Invalid game geometry.")
    return value

def terrain_file(work):
    terrain,_=add(work,"Model","Terrain")
    _,props=add(terrain,"StringValue","__EpikbloxTerrainSource");scalar(props,"string","Value","published")

def map_place(data,slots,out):
    if data.get("classicPlace") and not (data.get("terrain") or data.get("terrainSpec")):
        from creator_scene import to_xml
        document=ET.fromstring(to_xml(data["classicPlace"]))
        pack=document.find("Item[@class='StarterPack']")
        if pack is None:pack,_=add(document,"StarterPack","StarterPack")
        add(pack,"BoolValue","__EpikbloxOnlineTools")
        workspace=document.find("Item[@class='Workspace']")
        if workspace is None:raise ValueError("Published place has no Workspace.")
        by_ref={part.get("referent"):part for part in workspace.iter("Item")}
        for tool in document.findall(".//Item[@class='Tool']"):
            _,properties=add(tool,"StringValue","__EpikbloxToolId")
            scalar(properties,"string","Value",tool.attrib["referent"])
        for index,ref in enumerate(data.get("classicPartRefs",[])):
            if ref in by_ref:
                part=by_ref[ref]
                anchored=part.find("Properties/bool[@name='Anchored']")
                if anchored is not None:anchored.text="true"
                else:scalar(part.find("Properties"),"bool","Anchored","true")
                _,properties=add(part,"IntValue","__EpikbloxNetId")
                scalar(properties,"int","Value",index)
        ET.ElementTree(document).write(out,encoding="utf-8",short_empty_elements=False)
        return False
    root=ET.Element("epikblox",version="4");work,_=add(root,"Workspace","Workspace")
    if data.get("terrain") or data.get("terrainSpec"):
        terrain_file(work);ET.ElementTree(root).write(out,encoding="utf-8");return True
    parts=data.get("parts",[])
    if not isinstance(parts,list) or len(parts)>50000:raise ValueError("Invalid part list.")
    pack,_=add(root,"StarterPack","StarterPack")
    add(pack,"BoolValue","__EpikbloxOnlineTools")
    _,p=add(pack,"StringValue","__EpikbloxStarterTools")
    scalar(p,"string","Value"," ".join(str(n) for n in slots if type(n) is int and 1<=n<=12))
    groups={"":work}
    for index,part in enumerate(parts):
        group=str(part.get("group",""))[:200]
        if group not in groups:groups[group],_=add(work,"Model",group)
        obj,p=add(groups[group],"Part",str(part.get("name","Part"))[:120])
        _,tag=add(obj,"IntValue","__EpikbloxNetId");scalar(tag,"int","Value",index)
        color=part.get("color","#a1a5a2");scalar(p,"int","BrickColor",brick(color))
        shape=part.get("visualShape",part.get("shape",1))
        scalar(p,"token","shape",0 if shape==0 else 2 if shape==3 else 1);scalar(p,"token","FormFactor",0)
        if shape==2:
            _,mesh=add(obj,"SpecialMesh","Wedge");scalar(mesh,"token","MeshType",3)
        size=bounded_vector(part.get("visualSize",part["s"]),3)
        if any(n<=0 for n in size):raise ValueError("Invalid part size.")
        vec(p,"size",size);scalar(p,"bool","Anchored","true");scalar(p,"bool","CanCollide",str(bool(part.get("solid",True))).lower())
        scalar(p,"float","Transparency",1-max(0,min(1,part.get("alpha",1))))
        surf=part.get("surfaces",[0,0,0,0,0,0])
        for name,v in zip(("RightSurface","LeftSurface","TopSurface","BottomSurface","FrontSurface","BackSurface"),surf):
            if type(v) is int and 0<=v<=10:scalar(p,"token",name,v)
        pos=vec(p,"CFrame",bounded_vector(part.get("visualPosition",part["p"]),3),"CoordinateFrame")
        r=matrix(bounded_vector(part.get("q",[0,0,0,1]),4,2))
        for i in range(3):
            for j in range(3):ET.SubElement(pos,f"R{i}{j}").text=format(r[i][j],".8g")
    for n,xyz in enumerate(data.get("spawns",[])[:64]):
        _,p=add(work,"SpawnLocation","Spawn");vec(p,"size",[2,.25,2]);scalar(p,"bool","Anchored","true");scalar(p,"bool","CanCollide","false");scalar(p,"float","Transparency",1)
        xyz=bounded_vector(xyz,3);pose=vec(p,"CFrame",xyz,"CoordinateFrame")
        for i in range(3):
            for j in range(3):ET.SubElement(pose,f"R{i}{j}").text=str(int(i==j))
    if "clockHour" in data:
        _,props=add(root,"Lighting","Lighting");hour=float(data["clockHour"])%24
        scalar(props,"string","TimeOfDay",f"{int(hour):02}:{int(hour%1*60):02}:00")
    ET.ElementTree(root).write(out,encoding="utf-8",short_empty_elements=False)
    return False

def load_map(api,game,exe):
    if game.startswith("community:"):
        _,id,*rev=game.split(":");url="/api/community-games/"+id
        meta=api.request("GET",url+("?revision="+rev[0] if rev else ""));r=meta.get("revision")
        if type(r) is not int or r<1 or rev and str(r)!=rev[0]:raise ValueError("This game revision could not be opened.")
        key=f"community:{id}:{r}";data=api.request("GET",url+f"/map?revision={r}")
        if meta.get("gameId")!=key or data.get("gameId")!=key:raise ValueError("The game version does not match.")
        return key,data,data.get("tools",[1,2,3,4])
    if game.startswith("preview:"):
        meta=api.request("GET","/api/build/previews/"+game.split(":")[1])
        if meta.get("gameId")!=game:raise ValueError("This play-test snapshot has expired.")
        data=meta["map"];return game,data,data.get("tools",[])
    if game.startswith("build:"):
        meta=api.request("GET","/api/build/games/"+game.split(":")[1]);w=meta["world"]
        return game,dict(w,spawns=[w["spawn"]] if w.get("spawn") else []),w.get("starterTools",[])
    with ZipFile(exe) as z:
        data=json.loads(z.read("games/maps/"+game+".json"));catalog=json.loads(z.read("games/games.json"))
        return game,data,catalog[game].get("tools",data.get("tools",[]))

def hx(t):return str(t).encode("utf-8","replace").hex() or "2d"
def nums(values):return " ".join(format(float(n),".8g") for n in values)
class Room:
    def __init__(self,game,parts):
        self.game=game;self.parts=parts;self.current={};self.players={};self.local=None;self.ready=False;self.revision=None;self.epoch=None;self.welcome=False
        self.history={};self.feet=None;self.drift_since=None;self.last_board=None;self.shots=set();self.projectile_states={};self.last_combat=-1;self.early_chat=[]
        self.x=self.z=0.;self.j=False;self.seq=self.equip=0;self.last=time.monotonic();self.actions=[];self.lines=[]
    def row(self,p):
        ident=str(p["id"]);prev=self.players.get(ident,{});self.players[ident]=dict(prev,**p);p=self.players[ident]
        coord=bounded_vector(p["p"],3);rot=bounded_vector(p.get("q",[0,0,0,1]),4,2)
        if ident==self.local:
            revision=p.get("revision",0);force=int(revision!=self.revision);self.revision=revision
            if not force and p.get("state")=="Jump" and prev.get("state")!="Jump":
                self.lines.append("JUMP "+nums([bounded_vector(p.get("v",[0,0,0]),3)[1]]))
            if force:self.history.clear();self.drift_since=None
            ack=p.get("ack");predicted=self.history.get(ack)
            if not force and predicted and p.get("grounded") and not p.get("dead"):
                truth=bounded_vector(p.get("ackPosition") or coord,3)
                delta=[a-b for a,b in zip(truth,predicted)]
                previous=self.history.get(ack-4) if type(ack)is int else None
                settled=previous is not None and abs(previous[1]-predicted[1])<.2
                if math.hypot(delta[0],delta[2])>5 or settled and abs(delta[1])>.9:
                    now=time.monotonic()
                    if self.drift_since is None:self.drift_since=now
                    elif now-self.drift_since>.4:
                        step=[max(-.8,min(.8,delta[0])),0,max(-.8,min(.8,delta[2]))]
                        self.lines.append("ADJUST "+nums(step))
                        for key,v in self.history.items():self.history[key]=[a+b for a,b in zip(v,step)]
                        self.drift_since=now-.32
                else:self.drift_since=None
            else:self.drift_since=None
            self.lines.append(f"SELF {nums(coord)} {float(p.get('health',100)):.4f} {int(bool(p.get('dead')))} {force} {float(p.get('v',[0,0,0])[1]):.5f} {int(bool(p.get('grounded')))}")
        else:self.lines.append(f"OTHER {hx(ident)} {hx(p.get('name','Player'))} {nums(coord)} {nums(rot)} {int(bool(p.get('dead')))} {int(prev.get('revision')!=p.get('revision'))}")
    def leaderboard(self):
        board=[(p.get("name","Player"),int(p.get("kos",0)),int(p.get("wipeouts",0)),self.color(p)) for p in self.players.values()]
        if board==self.last_board:return
        self.last_board=board;self.lines.append("ROSTER")
        self.lines.extend(f"ROW {hx(name)} {ko} {wo} {color}" for name,ko,wo,color in board)
        self.lines.append("END")
    def color(self,p):
        code=p.get("nameColor","")
        return int(code[1:],16) if isinstance(code,str) and re.fullmatch(r"#[a-fA-F0-9]{6}",code) else 0xe2e2e2
    def projectile(self,p):
        ident=p.get("id")
        if type(ident)is not int or p.get("kind") not in {"bomb","rocket","pellet","superball","paintball"}:return
        self.shots.add(ident);self.projectile_states[ident]=p
        self.lines.append(f"SHOT {ident} {p['kind']} {nums(bounded_vector(p['p'],3))} {nums(bounded_vector(p['v'],3))} {brick(p.get('color','#c4c4c4'))}")
    def combat(self,event):
        serial=event.get("event",-1)
        if not isinstance(serial,int) or serial<=self.last_combat:return
        self.last_combat=serial;op=event.get("op");proj=event.get("projectile")
        if op in {"projectile","bounce","bomb-tick"} and isinstance(proj,dict):self.projectile(proj)
        if self.ready and (op=="sword" or op=="equip" and event.get("slot")==2):
            kind="equip" if op=="equip" else "lunge" if event.get("lunge") else "slash"
            actor="local" if event.get("id")==self.local else hx(event.get("id",""))
            self.lines.append(f"SFX {kind} {actor}")
        if op=="explosion":
            if self.ready:self.lines.append("BOOM "+nums(bounded_vector(event["p"],3))+" "+str(min(100,max(0,float(event.get("radius",12))))))
            if isinstance(proj,int):self.shots.discard(proj);self.projectile_states.pop(proj,None);self.lines.append(f"UNSHOT {proj}")
        if op=="remove-projectile":
            ident=event.get("id")
            if isinstance(ident,int):self.shots.discard(ident);self.projectile_states.pop(ident,None);self.lines.append(f"UNSHOT {ident}")
        if op=="launch" and event.get("id")==self.local:self.lines.append("LAUNCH "+nums([0,float(event["vy"]),0]))
    def world(self,w):
        if not isinstance(w,dict):return
        if self.epoch!=w.get("epoch",self.epoch):self.epoch=w.get("epoch");self.current.clear();self.lines.append("WORLDRESET")
        if isinstance(w.get("projectiles"),list):
            alive={p["id"] for p in w["projectiles"]}
            for ident in self.shots-alive:self.projectile_states.pop(ident,None);self.lines.append(f"UNSHOT {ident}")
            self.shots.intersection_update(alive)
            for p in w["projectiles"]:self.projectile(p)
        for change in w.get("parts",[]):
            i=change.get("id")
            if type(i)is not int or not 0<=i<50000:continue
            base=self.current.get(i, self.parts[i] if i<len(self.parts) else {})
            part=dict(base,**change.get("definition",{}));part.update({k:v for k,v in change.items() if k!="definition"})
            self.current[i]=part
            self.lines.append(f"PART {i} {int(bool(part.get('gone')))} {nums(bounded_vector(part.get('p',[0,0,0]),3))} {nums(bounded_vector(part.get('q',[0,0,0,1]),4,2))} {nums(bounded_vector(part.get('s',[1,1,1]),3))} {brick(part.get('color','#a1a5a2'))} {float(part.get('alpha',1))} {int(bool(part.get('solid',True)))} {int(part.get('shape',1))} {hx(part.get('name','Part')[:120])}")
    def consume(self,event):
        kind=event.get("type")
        if kind=="welcome":
            if event.get("version")!=VERSION or event.get("gameId")!=self.game:raise ValueError("Incompatible game session.")
            self.local=event["id"];self.welcome=True;self.world(event.get("world"));players=event["players"]
        elif kind=="world":
            self.world(event);players=event.get("players")
        elif kind=="join":players=[event["player"]]
        elif kind=="leave":
            i=event.get("id");self.players.pop(i,None);self.lines.append("DROP "+hx(i));self.leaderboard();return
        elif kind=="combat":self.combat(event);return
        elif kind in ("chat","safechat"):
            text=event.get("text",event.get("message",event.get("phrase","")))
            self.lines.append("CHAT "+hx(event.get("name","Player"))+" "+hx(text[:240])+" "+str(self.color(event if "nameColor" in event else self.players.get(event.get("id"),{}))));return
        elif kind in ("error","chat-error"):
            if not self.welcome:raise ValueError(str(event.get("message","Game admission failed."))[:220])
            self.lines.append("CHAT "+hx("Game")+" "+hx(event.get("message","Game error")));return
        else:return
        if players is not None:
            if len(players)>64:raise ValueError("Invalid server roster.")
            if kind=="world":
                for gone in set(self.players)-{p["id"] for p in players}:
                    self.players.pop(gone,None);self.lines.append("DROP "+hx(gone))
            for p in players:self.row(p)
            self.leaderboard()
    def initial_state(self):
        self.lines.clear();self.last_board=None;self.revision=None
        self.world({"parts":[dict(p,id=i) for i,p in self.current.items()],
                    "projectiles":list(self.projectile_states.values())})
        for p in self.players.values():self.row(p)
        self.leaderboard();self.lines.extend(self.early_chat);self.early_chat.clear()
    def command(self,text):
        v=text.split()
        if not v:return
        if v[0]=="READY":
            if not self.ready:self.initial_state();self.ready=True;announce("ready")
        elif v[0]=="INPUT" and len(v) in (4,7):
            self.x=max(-1,min(1,float(v[1])));self.z=max(-1,min(1,float(v[2])));self.j|=v[3]=="1"
            if len(v)==7:self.feet=bounded_vector(list(map(float,v[4:7])),3)
        elif v[0]=="RESET":self.actions.append({"type":"tool","op":"reset"})
        elif v[0]=="EQUIP" and len(v)==2:self.equip+=1;self.actions.append({"type":"tool","op":"equip","slot":int(v[1]),"equipSeq":self.equip})
        elif v[0]=="AUTHORED" and len(v)==3 and v[1] in ("equip","down","up") and re.fullmatch(r"[A-Za-z0-9_{}:-]{1,96}",v[2]):
            self.actions.append({"type":"classic-tool","op":v[1],"tool":v[2]})
        elif v[0]=="USE" and len(v)==8:
            aim=list(map(float,v[2:5]));eye=list(map(float,v[5:8]));self.actions.append({"type":"tool","op":"cola" if v[1]=="12" else "use","aim":aim,"rayOrigin":eye,"target":[p+100*x for p,x in zip(eye,aim)]})
        elif v[0] in ("CHAT","SAFE") and len(v)==2:
            message=bytes.fromhex(v[1]).decode("utf-8","replace")[:240]
            self.actions.append({"type":"chat","text":message} if v[0]=="CHAT" else {"type":"safechat","phrase":message})
    def outgoing(self):
        now=time.monotonic();steps=min(24,int((now-self.last)*60));out=self.actions;self.actions=[]
        if self.revision is not None and steps:
            self.last=now if steps==24 else self.last+steps/60
            frames=[]
            for i in range(steps):
                self.seq+=1;frames.append({"n":self.seq,"x":self.x,"z":self.z,"j":self.j});self.j=False
            if self.feet is not None:
                for frame in frames:self.history[frame["n"]]=self.feet[:]
                while len(self.history)>240:self.history.pop(next(iter(self.history)))
            out.append({"type":"input","revision":self.revision,"frames":frames})
        return out

def announce(kind,**data):
    print(json.dumps(dict(event=kind,**data),separators=(",",":")),flush=True)

def play(request,app,root,origin=ACCOUNT):
    cookie=request.get("cookie","")
    if not re.fullmatch(r"(?:__Host-epikblox_session|fixture)=[^;\s\r\n]{1,2048}",cookie):raise ValueError("Sign in to the Player to join a game.")
    api=Api(origin,cookie)
    if request.get("logout"):
        try:api.request("POST","/logout",{})
        finally:api.close()
        return 0
    embedded=request.get("embedded") is True
    game,server_id=route(request["url"]);announce("loading",message="Getting your account")
    account=api.request("GET","/api/me")
    if not account.get("loggedIn") or account.get("banned"):raise ValueError("Sign in to an active Epikblox account.")
    user=account["username"];announce("loading",message="Loading the place")
    game,data,slots=load_map(api,game,app)
    with tempfile.TemporaryDirectory(prefix="play-",dir=root) as td:
        place=Path(td)/"Game.epik";terrain=map_place(data,slots,place)
        env=dict(os.environ,EPIKBLOX_JOIN_USER=user,EPIKBLOX_PLAYER_HOSTED="1")
        if terrain:
            api.close();env["EPIKBLOX_TERRAIN_ERROR"]="1"
            if embedded:announce("terrain");return 86
            return subprocess.call([str(app),str(place)],env=env,cwd=app.parent)
        key=secrets.token_hex(32)
        ticket_path="/api/multiplayer-ticket?"+urlencode({"game":game,**({"serverId":server_id} if server_id else {})})
        announce("loading",message="Joining the game server")
        ticket=api.request("POST",ticket_path,{})
        api.close()
        endpoint=urlsplit(ticket["server"])
        local_test=origin.startswith("http://127.0.0.1:") and endpoint.scheme=="ws" and endpoint.hostname=="127.0.0.1"
        if not local_test and (endpoint.scheme!="wss" or endpoint.hostname!="epikblox-website.onrender.com" or endpoint.port not in (443,None)):raise ValueError("Untrusted game server.")
        if endpoint.path not in ("","/") or endpoint.query or endpoint.fragment or endpoint.username or endpoint.password:raise ValueError("Invalid game server.")
        service=Api(("http://" if local_test else "https://")+endpoint.netloc)
        transport=RoomConnection(ticket["server"],origin,{"type":"join","version":VERSION,"token":ticket["token"]},service)
        opened=False
        room=Room(game,data.get("parts",[]));proc=None;peer=None
        outfits={};waiting={};pool=concurrent.futures.ThreadPoolExecutor(max_workers=2)
        from classic_profile import prepare, USERNAME
        cache=Path(os.environ["LOCALAPPDATA"])/"Epikblox/ClassicStudio/avatars"
        with socket.socket() as listener:
            listener.bind(("127.0.0.1",0));listener.listen(1);listener.setblocking(False)
            env.update(EPIKBLOX_SESSION_KEY=key,EPIKBLOX_SESSION_PORT=str(listener.getsockname()[1]))
            deadline=time.monotonic()+80;buff=b"";out=b"";last_receipt=time.monotonic();next_send=0.
            try:
                while True:
                    if proc is not None and proc.poll() is not None:return proc.returncode
                    for event in transport.receive():
                        room.consume(event);last_receipt=time.monotonic()
                    for ident,p in room.players.items():
                        name=p.get("name","")
                        if ident!=room.local and outfits.get(ident)!=name and USERNAME.fullmatch(name):
                            outfits[ident]=name
                            waiting[ident]=pool.submit(prepare,name,app.parent/"Epikblox Assets",cache)
                    for ident,future in list(waiting.items()):
                        if future.done():
                            del waiting[ident]
                            if not future.exception() and ident in room.players:
                                room.lines.append("OUTFIT "+hx(ident));room.row(room.players[ident])
                    if not room.welcome and time.monotonic()>deadline:raise ValueError("The game server did not admit this player.")
                    if room.welcome and not opened:
                        opened=True
                        if embedded:announce("open",place=str(place),user=user,port=listener.getsockname()[1],key=key)
                        else:proc=subprocess.Popen([str(app),str(place)],cwd=app.parent,env=env)
                    if opened and peer is None:
                        if time.monotonic()>deadline:raise ValueError("The game window did not finish opening.")
                        try:client,_=listener.accept()
                        except (socket.timeout,BlockingIOError):client=None
                        if client:
                            client.settimeout(2);hello=b""
                            while b"\n" not in hello and len(hello)<1024:
                                b=client.recv(1024)
                                if not b:break
                                hello+=b
                            first,_,rest=hello.partition(b"\n")
                            if not secrets.compare_digest(first,b"HELLO "+key.encode()):client.close()
                            else:
                                peer=client;peer.setsockopt(socket.IPPROTO_TCP,socket.TCP_NODELAY,1);peer.setblocking(False);buff=rest
                    if not room.ready:
                        room.early_chat.extend(l for l in room.lines if l.startswith("CHAT "))
                        room.early_chat=room.early_chat[-128:];room.lines.clear()
                    if peer:
                        while select.select([peer],[],[],0)[0]:
                            chunk=peer.recv(16384)
                            if not chunk:
                                status=proc.poll() if proc else 0
                                return 0 if status is None else status
                            buff+=chunk
                            if len(buff)>65536:raise ValueError("Invalid game input.")
                        while b"\n" in buff:
                            line,buff=buff.split(b"\n",1)
                            if line==b"LEAVING":return 0
                            room.command(line.decode("ascii","strict"))
                        if room.lines:out+=("\n".join(room.lines)+"\n").encode("ascii");room.lines.clear()
                        while out and select.select([],[peer],[],0)[1]:out=out[peer.send(out):]
                        if len(out)>4*1024*1024:raise ValueError("The game stopped responding.")
                    elif len(room.lines)>60000:raise ValueError("The game did not finish opening.")
                    if time.monotonic()-last_receipt>65:raise ValueError("The server stopped sending game data.")
                    now=time.monotonic()
                    if room.actions or now>=next_send:
                        transport.send(room.outgoing());next_send=now+.033
                    time.sleep(.005)
            finally:
                pool.shutdown(wait=False,cancel_futures=True)
                if peer:peer.close()
                transport.close()
                if proc and proc.poll() is None:
                    try:proc.wait(timeout=15)
                    except subprocess.TimeoutExpired:proc.terminate();proc.wait()

def main():
    try:
        request=json.loads(sys.stdin.buffer.readline(16385))
        base=Path(sys.executable).parent;home=Path(os.environ["LOCALAPPDATA"])/"Epikblox"/"Player"/"games";home.mkdir(parents=True,exist_ok=True)
        return play(request,base/"EPIKBLOX Player.exe",home)
    except Exception as error:
        announce("error",message=str(error)[:240]);return 1
