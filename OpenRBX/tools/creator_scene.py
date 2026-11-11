import base64
import hashlib
import io
import json
import math
import sys
from functools import lru_cache
import re
import warnings
from xml.sax.saxutils import escape, quoteattr
from pathlib import Path
from xml.etree import ElementTree as ET
from PIL import Image

CLASSES = set("Accoutrement Backpack BodyColors BodyForce BodyGyro BodyPosition BodyThrust BodyVelocity BoolValue BrickColorValue CFrameValue Camera Color3Value ControllerService CylinderMesh Debris Decal Explosion Flag FlagStand Folder ForceField Geometry Glue Hat Hint Hole HopperBin Humanoid IntValue JointsService Lighting LocalScript ManualWeld Message Model Motor MotorFeature NumberValue ObjectValue Part Players ReplicatedStorage RocketPropulsion Rotate RotateP RotateV RunService Script Seat Selection ServerScriptService ServerStorage Shirt ShirtGraphic Sky Snap Sound SoundService SpawnLocation SpecialMesh StarterPack StringValue Team Teams Texture Tool Vector3Value WedgePart Weld Workspace".split())
NUMERIC={"int","int64","float","double","token","BrickColor"}
FIELDS={"Vector3":list("XYZ"),"Vector2":list("XY"),"Color3":list("RGB"),"CoordinateFrame":list("XYZ")+["R%d%d"%(i,j) for i in range(3) for j in range(3)]}
ID=re.compile(r"[A-Za-z0-9_{}:-]{1,96}\Z")
HASH=re.compile(r"[a-f0-9]{64}\Z")
MIME="http://www.w3.org/2005/05/xmlmime"
NULL={"","null","nil"}
MAX_IMAGE=512*1024
LEGACY_FILES={"1014475","1014476","1014609","1014610","1014611","1014616","1014617","1014618","1014631","1014650","1014651","1014652","1014653","1014654","1014655","1030777","1030776"}

@lru_cache(maxsize=1)
def bundled_paths():
    if getattr(sys,"frozen",False):
        manifest=Path(sys._MEIPASS)/"classic-bundled-media.json"
    else:
        manifest=Path(__file__).resolve().parents[2]/"src/classic-bundled-media.json"
    return frozenset(json.loads(manifest.read_text(encoding="utf-8")))

def registered_asset(value):
    match=re.fullmatch(r"epikbloxassetid://([1-9][0-9]{0,15})",value)
    return bool(match and int(match.group(1))<=9007199254740991)

def approved_url(value,field=""):
    if registered_asset(value):
        return field in {"Texture","TextureId","Graphic","MeshId","SoundId","SkyboxBk","SkyboxDn","SkyboxFt","SkyboxLf","SkyboxRt","SkyboxUp"}
    url=value.replace("\\","/")
    if re.fullmatch(r"rbxasset://(?:textures|fonts|sounds|meshes|accessories|legacy|sky|music)/[A-Za-z0-9 _./-]{1,200}",url,re.I):
        return re.sub(r"/+","/",url[11:]).lower() in bundled_paths()
    match=re.fullmatch(r"(?:https?://www\.roblox\.com/asset/?\?id=|rbxassetid://)([0-9]+)",url,re.I)
    return bool(match and match.group(1) in LEGACY_FILES)

def checked_png(data):
    if not 32<=len(data)<=MAX_IMAGE or data[:8]!=b"\x89PNG\r\n\x1a\n":raise ValueError("Expected a PNG image of up to 512 KiB.")
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        with Image.open(io.BytesIO(data)) as png:
            if png.format!="PNG" or not all(0<n<=2048 for n in png.size):raise ValueError("PNG dimensions must be between 1 and 2048 pixels.")
            png.verify()
        with Image.open(io.BytesIO(data)) as png:png.load()
    return hashlib.sha256(data).hexdigest()

MAX_PARTS=100000
PART_CLASSES={"Part","SpawnLocation","Seat","FlagStand","WedgePart"}
PART_LIMIT_ERROR="This game exceeds the maximum of 100,000 parts."
MAX_XML=512*1024*1024


class PlaceInput:
    def __init__(self, source):
        self.stream=io.BytesIO(source) if isinstance(source,(bytes,bytearray)) else Path(source).open("rb")
        self.tail=b""
        self.size=0

    def read(self,n):
        data=self.stream.read(n)
        self.size+=len(data)
        if self.size>MAX_XML:raise ValueError("The place XML exceeds 512 MiB.")
        scan=(self.tail+data).upper()
        if b"<!DOCTYPE" in scan or b"<!ENTITY" in scan or b"\0" in scan:
            raise ValueError("DTD, entity declarations and non-UTF-8 XML are not supported.")
        self.tail=scan[-9:]
        return data


def from_xml(xml,info=None):
    objects=[];images={};aliases={};ids=set();refs=[];pending=[]
    services=set();records=[];nodes=[];part_count=0;auxiliary_count=0
    shared={}
    runtime_timers=set()
    legacy_marked=set()
    def label(rec):
        return next((str(p[2])[:100] for p in rec["properties"] if p[1]=="Name"),rec["id"])
    def unsupported(rec,name):
        path="/".join([label(parent) for parent in records[:-1]]+[str(name)[:100]])
        raise ValueError(f"Unsupported classic class {rec['class'][:80]} on {path} (referent {rec['id']}).")
    def properties(rec,props):
        if rec["class"] not in CLASSES and rec["id"] not in runtime_timers:
            unsupported(rec,props.findtext("string[@name='Name']") or rec["id"])
        if rec["id"] in runtime_timers and any(e.get("name") not in ("Name","Archivable","archivable") for e in props):
            raise ValueError(f"The runtime Timer {rec['id']} has authored properties that cannot be published.")
        names=set();cls=rec["class"]
        if len(props)>140:raise ValueError(f"More than 140 properties on {cls}.")
        for e in props:
            tag=e.tag;name=e.get("name","");text=e.text or ""
            if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_ ]{0,63}",name) or name in names:raise ValueError(f"Invalid or repeated property on {cls}: {name}")
            names.add(name)
            if tag=="Content":
                if len(e)==0:value=None
                elif len(e)!=1:raise ValueError(f"Invalid content for {cls}.{name}")
                else:
                    child=e[0];raw=(child.text or "").strip()
                    if child.tag=="null":value=None
                    elif child.tag=="url" and approved_url(raw,name):value={"url":raw.replace("\\","/")}
                    elif child.tag=="binary" and cls in ("Decal","Texture","SpecialMesh","FileMesh","Tool","HopperBin"):
                        try:
                            data=base64.b64decode("".join(raw.split()),validate=True);digest=checked_png(data)
                        except Exception as ex:raise ValueError(f"{cls}.{name}: invalid PNG ({ex})") from ex
                        images[digest]=base64.b64encode(data).decode()
                        md=hashlib.md5(data).hexdigest();aliases[md]=digest;aliases["".join(format(v,"x") for v in bytes.fromhex(md))]=digest
                        value={"png":digest}
                    elif child.tag=="hash":value={"hash":raw.lower()};pending.append(value)
                    else:raise ValueError(f"{cls}.{name}: unsupported content. Upload the media at /assets/upload and use its Epikblox asset ID.")
            elif tag=="Color3" and not len(e):
                encoded=text.strip()
                if not re.fullmatch(r"(?:[0-9]{1,10}|0[xX][0-9a-fA-F]{1,8})",encoded):
                    raise ValueError(f"Invalid packed RGB color for {cls}.{name}")
                packed=int(encoded,16 if encoded.lower().startswith("0x") else 10)
                if packed>0xffffffff:raise ValueError(f"Packed RGB color is out of range for {cls}.{name}")
                value=[((packed>>shift)&255)/255 for shift in (16,8,0)]
            elif tag in FIELDS:
                if len(e)!=len(FIELDS[tag]) or {k.tag for k in e}!=set(FIELDS[tag]):raise ValueError(f"Invalid {cls}.{name} components")
                value=[float(e.findtext(k)) for k in FIELDS[tag]]
                if not all(math.isfinite(n) and abs(n)<=1e8 for n in value):raise ValueError(f"Invalid {cls}.{name} coordinates")
            elif tag=="bool":
                if text not in ("true","false","0","1"):raise ValueError("Invalid boolean "+name)
                value=text in ("true","1")
            elif tag in NUMERIC:
                value=float(text) if tag in ("float","double") else int(text)
                if not math.isfinite(value) or abs(value)>1e12:raise ValueError("Invalid number "+name)
            elif tag=="Ref":
                value=None if text in NULL else text
                if value:refs.append((cls,name,value))
            elif tag in ("string","ProtectedString"):
                if len(text.encode("utf-8"))>(131072 if cls in ("Script","LocalScript") and name=="Source" else 16384):raise ValueError(f"{cls}.{name} is too long")
                value=text
            else:raise ValueError(f"Unsupported property type {tag} on {cls}.{name}")
            prop=[tag,name,value]
            if tag not in ("Ref","Content") and (not isinstance(value,str) or len(value)<64):
                key=(tag,name,tuple(value) if isinstance(value,list) else value)
                known=shared.get(key)
                if known is not None:prop=known
                elif len(shared)<8192:shared[key]=prop
            rec["properties"].append(prop)
    source=PlaceInput(xml)
    try:
        for action,elem in ET.iterparse(source,events=("start","end")):
            if action=="start":
                parent=nodes[-1].tag if nodes else None
                nodes.append(elem)
                if not parent:
                    if elem.tag not in {"roblox","epikblox"}:raise ValueError("Expected a classic place file.")
                elif len(nodes)==2 and elem.tag not in {"Item","External"}:
                    raise ValueError("Unsupported root element: "+elem.tag)
                if elem.tag=="External" and len(nodes)==2 and info is not None:info["external"]=True
                if elem.tag!="Item":continue
                if parent not in ("Item","roblox","epikblox"):raise ValueError("Unexpected Item inside "+str(parent))
                depth=len(records)
                if depth>56:raise ValueError("Classic place hierarchy exceeds 56 parents.")
                cls=elem.get("class","");ref=elem.get("referent") or "Epik%d"%len(objects)
                if depth and records[-1]["id"] in runtime_timers:
                    raise ValueError(f"Move {cls} ({ref}) out of the runtime Timer before publishing.")
                if cls=="Timer" and not depth:runtime_timers.add(ref)
                if not ID.fullmatch(ref) or ref in ids:raise ValueError("Duplicate or invalid place referent: "+ref)
                if not depth:
                    if cls in services:raise ValueError("Duplicate root service: "+cls)
                    services.add(cls)
                if cls in PART_CLASSES:
                    part_count+=1
                    if part_count>MAX_PARTS:raise ValueError(PART_LIMIT_ERROR)
                ids.add(ref)
                record={"id":ref,"class":cls,"parent":records[-1]["id"] if records else None,"properties":[]}
                records.append(record)
                if ref not in runtime_timers:objects.append(record)
            else:
                if elem.tag=="Properties" and len(nodes)>1 and nodes[-2].tag=="Item":
                    properties(records[-1],elem);elem.clear()
                if elem.tag=="Item":
                    if records[-1]["class"] not in CLASSES and records[-1]["id"] not in runtime_timers:
                        unsupported(records[-1],label(records[-1]))
                    item=records[-1]
                    if item["class"] not in PART_CLASSES and item["id"] not in runtime_timers:
                        marker=False
                        if item["class"]=="StringValue" and len(records)>1 and item["parent"] not in legacy_marked and (records[-2]["class"] in PART_CLASSES or records[-2]["class"] in ("Folder","Model")):
                            strings={name:value for tag,name,value in item["properties"] if tag=="string"}
                            marker=strings.get("Name")=="__EpikbloxPlaceObjectId" and re.fullmatch(r"[A-Za-z0-9_-]{1,64}",strings.get("Value",""))
                        if marker:
                            legacy_marked.add(item["parent"])
                        else:
                            auxiliary_count+=1
                            if auxiliary_count>100000:raise ValueError("The game exceeds the maximum of 100,000 non-part objects.")
                    records.pop()
                    if len(nodes)>1:nodes[-2].remove(elem)
                    elem.clear()
                nodes.pop()
    finally:source.stream.close()
    for cls,name,target in refs:
        if target in runtime_timers:raise ValueError(f"{cls}.{name} points at the runtime Timer {target}. Change the reference before publishing.")
        if target not in ids:raise ValueError(f"{cls}.{name} points at missing object {target}")
    for val in pending:
        key=val.pop("hash");digest=aliases.get(key)
        if not digest:raise ValueError("A referenced image is missing. Reinsert the original PNG in Studio.")
        val["png"]=digest
    return {"version":1,"objects":objects,"images":images}

def write_xml(scene, output, decorate=None):
    children = {}
    for obj in scene["objects"]:
        children.setdefault(obj["parent"], []).append(obj)
    written = 0
    def emit(text):
        nonlocal written
        data = text.encode("utf-8")
        written += len(data)
        if written > MAX_XML:
            raise ValueError("The place XML exceeds 512 MiB.")
        output.write(data)

    def item(obj):
        cls, ref = obj["class"], obj["id"]
        attrs, extras = (obj["properties"], ()) if decorate is None else decorate(obj)
        pieces = ["<Item class=", quoteattr(cls), " referent=", quoteattr(ref), "><Properties>"]
        for tag, name, value in attrs:
            pieces.extend(("<", tag, " name=", quoteattr(name), ">"))
            if tag == "Content":
                if value is None:
                    pieces.append("<null/>")
                elif "png" in value:
                    pieces.extend(('<binary xmime:contentType="image/png">', scene["images"][value["png"]], "</binary>"))
                else:
                    pieces.extend(("<url>", escape(value["url"]), "</url>"))
            elif tag in FIELDS:
                for key, n in zip(FIELDS[tag], value):
                    pieces.extend(("<", key, ">", format(n,".17g"), "</", key, ">"))
            elif tag == "bool":
                pieces.append("true" if value else "false")
            elif tag == "Ref":
                pieces.append(escape(value or "null"))
            else:
                pieces.append(escape(str(value)))
            pieces.extend(("</", tag, ">"))
        pieces.append("</Properties>")
        emit("".join(pieces))
        for child in children.get(ref, ()):
            item(child)
        for child in extras:
            item(child)
        emit("</Item>")

    emit('<epikblox version="4" xmlns:xmime="'+MIME+'">')
    for obj in children.get(None, ()):
        item(obj)
    emit("</epikblox>")


def to_xml(scene):
    buffer = io.BytesIO()
    write_xml(scene, buffer)
    return buffer.getvalue()
