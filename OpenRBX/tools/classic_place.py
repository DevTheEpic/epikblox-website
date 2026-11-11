from creator_scene import from_xml, to_xml
import hashlib
from functools import lru_cache
import json
import math
import re
import uuid
from xml.etree import ElementTree as ET
from PIL import ImageColor
from classic_palette import PALETTE
from classic_terrain import TERRAIN_MARKER, model as terrain_model

MARKER="__EpikbloxPlaceObjectId"
WEB_REF="EpkWeb_"
SHAPES={0:0,1:1,2:1,3:2}

@lru_cache(maxsize=1024)
def nearest(color):
    rgb=ImageColor.getrgb(color)
    return min(PALETTE,key=lambda i:sum((a-b)**2 for a,b in zip(rgb,ImageColor.getrgb(PALETTE[i]))))

def add(parent,cls,name):
    node=ET.SubElement(parent,"Item",{"class":cls,"referent":"E"+uuid.uuid4().hex})
    props=ET.SubElement(node,"Properties")
    ET.SubElement(props,"string",name="Name").text=name
    return node,props

def scalar(p,kind,name,value): ET.SubElement(p,kind,name=name).text=str(value)
def vec(p,name,values,field="Vector3"):
    node=ET.SubElement(p,field,name=name)
    for key,n in zip("XYZ",values): ET.SubElement(node,key).text=format(n,".10g")
    return node

def stamp(node,id_):
    node.set("referent", WEB_REF+id_)

def matrix(q):
    x,y,z,w=q
    return [[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],
            [2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],
            [2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]]

def quaternion(m):
    trace=sum(m[i][i] for i in range(3))
    if trace>0:
        a=2*math.sqrt(trace+1)
        q=[(m[2][1]-m[1][2])/a,(m[0][2]-m[2][0])/a,(m[1][0]-m[0][1])/a,a/4]
    else:
        i=max(range(3),key=lambda k:m[k][k]);j=(i+1)%3;k=(i+2)%3
        a=2*math.sqrt(max(1e-12,1+m[i][i]-m[j][j]-m[k][k]));q=[0.,0.,0.,0.]
        q[i]=a/4;q[j]=(m[j][i]+m[i][j])/a;q[k]=(m[k][i]+m[i][k])/a;q[3]=(m[k][j]-m[j][k])/a
    length=math.hypot(*q)
    return [component/length for component in q]

def import_world(world):
    if "classicPlace" in world:
        return to_xml(world["classicPlace"])
    root=ET.Element("epikblox",version="4");work,_=add(root,"Workspace","Workspace")
    pack,_=add(root,"StarterPack","StarterPack")
    marker,props=add(pack,"StringValue","__EpikbloxStarterTools")
    scalar(props,"string","Value"," ".join(str(i) for i in world.get("starterTools",[1,2,3,4])))
    by_id={m["id"]:m for m in world.get("models",[])}
    parents={None:work}
    def parent(key):
        if key not in parents:
            model=by_id[key]; obj,_=add(parent(model.get("parent")),"Folder" if model.get("kind")=="Folder" else "Model",model["name"])
            stamp(obj,key);parents[key]=obj
        return parents[key]
    for key in by_id:parent(key)
    for part in world["parts"]:
        spawn=part["id"]=="spawn"
        obj,p=add(parent(part.get("parent")),"SpawnLocation" if spawn else "WedgePart" if part["shape"]==2 else "Part",part.get("name","Part"))
        stamp(obj,part["id"])
        scalar(p,"int","BrickColor",nearest(part["color"]));scalar(p,"token","shape",SHAPES[part["shape"]])
        scalar(p,"token","FormFactor",0)
        for key,value in (("Anchored",part.get("anchored",True)),("CanCollide",part.get("solid",True)),("Locked",part.get("locked",False))):
            scalar(p,"bool",key,str(value).lower())
        scalar(p,"float","Transparency",1-part.get("alpha",1))
        scalar(p,"token","TopSurface",3 if part.get("surface")=="studs" else 0)
        vec(p,"size",part["s"]); pose=vec(p,"CFrame",part["p"],"CoordinateFrame"); rot=matrix(part["q"])
        for i,row in enumerate(rot):
            for j,v in enumerate(row): ET.SubElement(pose,"R%d%d"%(i,j)).text=format(v,".10g")
        if spawn:
            _,p=add(obj,"Decal","Spawn");scalar(p,"token","Face",1)
            ET.SubElement(ET.SubElement(p,"Content",name="Texture"),"url").text="rbxasset://textures/SpawnLocation.png"
    if world.get("terrain"):
        terrain_model(work,json.dumps(world["terrain"],separators=(",",":")))
    return ET.tostring(root,encoding="utf-8",short_empty_elements=False)

def export_world(xml, previous):
    info = {}
    graph = from_xml(xml, info)
    objects = graph["objects"]
    previous = previous or {}
    world = dict(previous) if previous else {"version": 1, "spawn": [0, .55, 0]}
    workspace = next((obj["id"] for obj in objects if obj["parent"] is None and obj["class"] == "Workspace"), None)
    if workspace is None:
        raise ValueError("This file contains no Workspace.")

    def fields(obj):
        return {name: value for _, name, value in obj["properties"]}

    markers, terrain, stock = {}, {}, {}
    for obj in objects:
        if obj["class"] != "StringValue":
            continue
        props = fields(obj)
        target = {MARKER: markers, TERRAIN_MARKER: terrain, "__EpikbloxStarterTools": stock}.get(props.get("Name"))
        if target is not None:
            target[obj["parent"]] = props.get("Value", "")

    old = {item["id"]: item for key in ("parts", "models") for item in previous.get(key, ())}
    old_ids = {ref: part["id"] for ref, part in zip(previous.get("classicPartRefs", ()), previous.get("parts", ()))}
    old_models = {model["id"] for model in previous.get("models", ())}
    for obj in previous.get("classicPlace", {}).get("objects", ()):
        if obj["class"] == "StringValue" and obj["parent"] not in old_ids:
            props = fields(obj)
            if props.get("Name") == MARKER and props.get("Value") in old_models:
                parent = obj["parent"]
                copy_id = "c_" + hashlib.sha256(parent.encode()).hexdigest()[:40]
                old_ids[parent] = copy_id if copy_id in old_models else props["Value"]
    reserved = {key: ref for ref, key in old_ids.items()}
    web_refs = any(obj["id"].startswith(WEB_REF) for obj in objects)
    native = info.get("external", False) or "classicPlace" in previous or not (markers or web_refs)
    parents = {workspace: None}
    seen, parts, models, refs = set(), [], [], []

    for obj in objects:
        cls, ref, parent_ref = obj["class"], obj["id"], obj["parent"]
        if parent_ref is None:
            if cls == "StarterPack" and ref in stock:
                slots = [int(n) for n in stock[ref].split()]
                if len(set(slots)) != len(slots) or any(n < 1 or n > 10 for n in slots):
                    raise ValueError("Invalid website starter tool slots.")
                if "starterTools" in world or slots != [1, 2, 3, 4]:
                    world["starterTools"] = slots
            continue
        if parent_ref not in parents:
            if not (cls == "StringValue" and parent_ref in stock and fields(obj).get("Name") == "__EpikbloxStarterTools"):
                native = True
            continue
        parent = parents[parent_ref]
        props = fields(obj)
        name = props.get("Name", cls)
        if cls == "Model" and ref in terrain:
            if terrain[ref] == "SmoothGrid":
                raise ValueError("The website accepts seeded terrain. Save your imported voxel place locally as .epik.")
            world["terrain"] = json.loads(terrain[ref])
            continue
        if cls == "Camera" or cls == "StringValue" and name == MARKER:
            continue
        if cls == "Decal" and name == "Spawn" and (props.get("Texture") or {}).get("url", "").lower().endswith("/spawnlocation.png"):
            continue
        container = cls in ("Model", "Folder")
        if not container and cls not in ("Part", "SpawnLocation", "Seat", "FlagStand", "WedgePart"):
            native = True
            parents[ref] = parent
            continue
        if cls in ("Seat", "FlagStand", "WedgePart") or (cls == "Folder" and not ref.startswith(WEB_REF) and ref not in markers):
            native = True
        web_id = ref[len(WEB_REF):] if ref.startswith(WEB_REF) else ref
        key = old_ids.get(ref) or markers.get(ref) or web_id
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", key) or key in seen or reserved.get(key, ref) != ref:
            key = "c_" + hashlib.sha256(ref.encode()).hexdigest()[:40]
            while key in seen or reserved.get(key, ref) != ref:
                key = uuid.uuid4().hex
        if cls == "SpawnLocation" and "spawn" not in seen and (not old or key == "spawn"):
            key = "spawn"
        seen.add(key)
        entry = dict(old.get(key, {}), id=key, name=name)
        entry.pop("parent", None)
        if parent is not None:
            entry["parent"] = parent
        parents[ref] = key if container else parent
        if container:
            if cls == "Folder":
                entry["kind"] = "Folder"
            models.append(entry)
            continue
        pose, size = props.get("CFrame"), props.get("size")
        if pose is None or size is None:
            raise ValueError("Missing geometry for " + name)
        entry["p"], entry["s"] = pose[:3], size
        q = quaternion([pose[3:6], pose[6:9], pose[9:12]])
        if "q" not in entry or abs(sum(a*b for a,b in zip(entry["q"], q))) < .99999999:
            entry["q"] = q
        brick = props.get("BrickColor", 194)
        if "color" not in entry or nearest(entry["color"]) != brick:
            entry["color"] = PALETTE.get(brick, "#a3a2a4")
        shape = props.get("shape", 1)
        if shape not in (0, 1, 2):
            raise ValueError("Unsupported shape on " + name)
        entry.update(shape=2 if cls=="WedgePart" else {0:0,1:1,2:3}[shape], surface="studs" if props.get("TopSurface") == 3 else "smooth", locked=key == "spawn")
        if key != "spawn":
            for field, prop in (("anchored","Anchored"), ("solid","CanCollide")):
                entry.pop(field, None)
                if not props.get(prop, True):
                    entry[field] = False
            entry.pop("alpha", None)
            if props.get("Transparency", 0):
                entry["alpha"] = 1 - props["Transparency"]
        elif "spawn" not in old or any(abs(a-b) > .0001 for a,b in zip(entry["p"], old["spawn"]["p"])):
            world["spawn"] = [pose[0], pose[1] + size[1]/2 + .05, pose[2]]
        parts.append(entry)
        refs.append(ref)

    world["parts"] = parts
    if models:
        world["models"] = models
    else:
        world.pop("models", None)
    if native:
        world.update(classicPlace=graph, classicPartRefs=refs)
    return world
