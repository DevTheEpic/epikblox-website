import base64
import hashlib
import io
import math
import re
import warnings
from pathlib import Path
from xml.etree import ElementTree as ET
from PIL import Image

CLASSES = set("Accoutrement Backpack BodyColors BodyForce BodyGyro BodyPosition BodyThrust BodyVelocity BoolValue BrickColorValue CFrameValue Camera Color3Value ControllerService Debris Decal Explosion Flag FlagStand Folder ForceField Glue Hat Hint Hole HopperBin Humanoid IntValue JointsService Lighting LocalScript Message Model Motor MotorFeature NumberValue ObjectValue Part Players ReplicatedStorage RocketPropulsion Rotate RotateP RotateV RunService Script Seat Selection ServerScriptService ServerStorage Shirt ShirtGraphic Sky Snap Sound SoundService SpawnLocation SpecialMesh StarterPack StringValue Team Teams Texture Tool Vector3Value Weld Workspace".split())
NUMERIC={"int","int64","float","double","token","BrickColor"}
FIELDS={"Vector3":list("XYZ"),"Vector2":list("XY"),"Color3":list("RGB"),"CoordinateFrame":list("XYZ")+["R%d%d"%(i,j) for i in range(3) for j in range(3)]}
ID=re.compile(r"[A-Za-z0-9_{}:-]{1,96}\Z")
HASH=re.compile(r"[a-f0-9]{64}\Z")
MIME="http://www.w3.org/2005/05/xmlmime"
NULL={"","null","nil"}
MAX_IMAGE=512*1024
LEGACY_FILES={"1014475","1014476","1014609","1014610","1014611","1014616","1014617","1014618","1014631","1014650","1014651","1014652","1014653","1014654","1014655","1030777","1030776"}

def approved_url(value):
    url=value.replace("\\","/")
    if re.fullmatch(r"rbxasset://(?:textures|fonts|sounds|meshes|accessories|legacy|sky)/[A-Za-z0-9 _./-]{1,200}",url,re.I):
        return all(piece not in ("", ".", "..") for piece in url[11:].split("/"))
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

def from_xml(xml):
    if len(xml)>12*1024*1024 or b"<!DOCTYPE" in xml.upper() or b"<!ENTITY" in xml.upper():raise ValueError("Invalid or oversized classic place XML.")
    root=ET.fromstring(xml);objects=[];images={};aliases={};ids=set();refs=[];pending=[]
    if root.tag not in {"roblox","epikblox"}:raise ValueError("Expected a classic place file.")
    def visit(item,parent,depth):
        if depth>56 or len(objects)>=2500:raise ValueError("Place exceeds the object or hierarchy limit.")
        cls=item.get("class","");ref=item.get("referent") or "Epik%d"%len(objects)
        if cls not in CLASSES:raise ValueError(f"Unsupported classic class {cls} ({item.findtext('Properties/string',cls)}).")
        if not ID.fullmatch(ref) or ref in ids:raise ValueError("Duplicate or invalid place referent: "+ref)
        ids.add(ref);rec={"id":ref,"class":cls,"parent":parent,"properties":[]};objects.append(rec);names=set()
        props=item.find("Properties")
        for e in ([] if props is None else props):
            tag=e.tag;name=e.get("name","");text=e.text or ""
            if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_ ]{0,63}",name) or name in names:raise ValueError(f"Invalid or repeated property on {cls}: {name}")
            names.add(name)
            if tag=="Content":
                if len(e)==0:value=None
                elif len(e)!=1:raise ValueError(f"Invalid content for {cls}.{name}")
                else:
                    child=e[0];raw=(child.text or "").strip()
                    if child.tag=="null":value=None
                    elif child.tag=="url" and approved_url(raw):value={"url":raw.replace("\\","/")}
                    elif child.tag=="binary" and cls in ("Decal","Texture","SpecialMesh","FileMesh","Tool","HopperBin"):
                        try:
                            data=base64.b64decode("".join(raw.split()),validate=True);digest=checked_png(data)
                        except Exception as ex:raise ValueError(f"{cls}.{name}: invalid PNG ({ex})") from ex
                        images[digest]=base64.b64encode(data).decode()
                        md=hashlib.md5(data).hexdigest();aliases[md]=digest;aliases["".join(format(v,"x") for v in bytes.fromhex(md))]=digest
                        value={"png":digest}
                    elif child.tag=="hash":value={"hash":raw.lower()};pending.append(value)
                    else:raise ValueError(f"{cls}.{name}: unsupported content. Insert the PNG in Studio or choose a bundled game asset.")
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
            rec["properties"].append([tag,name,value])
        for child in item.findall("Item"):visit(child,ref,depth+1)
    services=set()
    for item in root:
        if item.tag=="External":continue
        if item.tag!="Item":raise ValueError("Unsupported root element: "+item.tag)
        service=item.get("class","")
        if service in services:raise ValueError("Duplicate root service: "+service)
        services.add(service)
        visit(item,None,0)
    for cls,name,target in refs:
        if target not in ids:raise ValueError(f"{cls}.{name} points at missing object {target}")
    for val in pending:
        key=val.pop("hash");digest=aliases.get(key)
        if not digest:raise ValueError("A referenced image is missing. Reinsert the original PNG in Studio.")
        val["png"]=digest
    return {"version":1,"objects":objects,"images":images}

def to_xml(scene):
    root=ET.Element("epikblox",{"version":"4","xmlns:xmime":MIME});seen={}
    for obj in scene["objects"]:
        parent=seen[obj["parent"]] if obj["parent"] is not None else root
        child=ET.SubElement(parent,"Item",{"class":obj["class"],"referent":obj["id"]});seen[obj["id"]]=child
        props=ET.SubElement(child,"Properties")
        for tag,name,value in obj["properties"]:
            el=ET.SubElement(props,tag,name=name)
            if tag=="Content":
                if value is None:ET.SubElement(el,"null")
                elif "png" in value:ET.SubElement(el,"binary",{"xmime:contentType":"image/png"}).text=scene["images"][value["png"]]
                else:ET.SubElement(el,"url").text=value["url"]
            elif tag in FIELDS:
                for key,n in zip(FIELDS[tag],value):ET.SubElement(el,key).text=format(n,".10g")
            elif tag=="bool":el.text="true" if value else "false"
            elif tag=="Ref":el.text=value or "null"
            else:el.text=str(value)
    return ET.tostring(root,encoding="utf-8",short_empty_elements=False)
