from creator_scene import from_xml, to_xml
import copy
import json
import math
import re
import uuid
from xml.etree import ElementTree as ET
from PIL import ImageColor
from classic_palette import PALETTE
from classic_terrain import TERRAIN_MARKER, model as terrain_model

MARKER="__EpikbloxPlaceObjectId"
SHAPES={0:0,1:1,3:2}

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
    _,p=add(node,"StringValue",MARKER);scalar(p,"string","Value",id_)

def matrix(q):
    x,y,z,w=q
    return [[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],
            [2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],
            [2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]]

def quaternion(m):
    trace=sum(m[i][i] for i in range(3))
    if trace>0:
        a=2*math.sqrt(trace+1)
        return [(m[2][1]-m[1][2])/a,(m[0][2]-m[2][0])/a,(m[1][0]-m[0][1])/a,a/4]
    i=max(range(3),key=lambda k:m[k][k]);j=(i+1)%3;k=(i+2)%3
    a=2*math.sqrt(max(1e-12,1+m[i][i]-m[j][j]-m[k][k]));q=[0.,0.,0.,0.]
    q[i]=a/4;q[j]=(m[j][i]+m[i][j])/a;q[k]=(m[k][i]+m[i][k])/a;q[3]=(m[k][j]-m[j][k])/a
    length=math.sqrt(sum(x*x for x in q));return [x/length for x in q]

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
            model=by_id[key]; obj,_=add(parent(model.get("parent")),"Model",model["name"])
            stamp(obj,key);parents[key]=obj
        return parents[key]
    for key in by_id:parent(key)
    for part in world["parts"]:
        spawn=part["id"]=="spawn"
        obj,p=add(parent(part.get("parent")),"SpawnLocation" if spawn else "Part",part.get("name","Part"))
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

def export_world(xml,previous):
    graph = from_xml(xml)
    root=ET.fromstring(xml)
    workspace=root.find("Item[@class='Workspace']")
    if workspace is None:raise ValueError("This file contains no Workspace.")
    native = root.find("External") is not None or bool((previous or {}).get("classicPlace"))
    stock_slots=None
    for service in root.findall("Item"):
        if service is workspace:
            continue
        children=service.findall("Item")
        if service.get("class")=="StarterPack":
            normal=[]
            for child in children:
                if child.get("class")=="StringValue" and child.findtext("Properties/string[@name='Name']")=="__EpikbloxStarterTools":
                    stock_slots=[int(s) for s in child.findtext("Properties/string[@name='Value']","").split()]
                    if len(stock_slots)!=len(set(stock_slots)) or not all(1<=i<=10 for i in stock_slots):
                        raise ValueError("Invalid website starter tool slots")
                else: normal.append(child)
            children=normal
        if children:
            native = True
    world=copy.deepcopy(previous or {"version":1,"spawn":[0,.55,0],"parts":[]})
    if stock_slots is not None and ("starterTools" in world or stock_slots!=[1,2,3,4]):
        world["starterTools"]=stock_slots
    old={i["id"]:i for i in world.get("parts",[])+world.get("models",[])}
    parts=[];models=[];seen=set();part_refs=[]
    def field(obj,name,default=""):
        entry=obj.find("Properties/*[@name='%s']"%name)
        return entry.text if entry is not None and entry.text is not None else default
    def convert(obj,parent=None):
        nonlocal native
        cls=obj.get("class");name=field(obj,"Name",cls)
        terrain=next((child for child in obj.findall("Item[@class='StringValue']") if field(child,"Name")==TERRAIN_MARKER),None)
        if cls=="Model" and terrain is not None:
            import json
            if field(terrain,"Value")=="SmoothGrid":
                raise ValueError("The website accepts seeded terrain. Save your imported voxel place locally as .epik.")
            world["terrain"]=json.loads(field(terrain,"Value"))
            return
        if cls=="Camera" or (cls=="StringValue" and name==MARKER):return
        if cls=="Decal" and name=="Spawn" and obj.findtext("Properties/Content/url","").lower().replace("\\","/").endswith("/spawnlocation.png"):return
        if cls not in ("Model","Folder","Part","SpawnLocation","Seat"):
            native = True
            for child in obj.findall("Item"):
                convert(child, parent)
            return
        if cls in ("Folder", "Seat"):
            native = True
        marker=next((n for n in obj.findall("Item[@class='StringValue']") if field(n,"Name")==MARKER),None)
        id_=field(marker,"Value") if marker is not None else ""
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}",id_) or id_ in seen: id_=uuid.uuid4().hex
        if cls=="SpawnLocation" and "spawn" not in seen and (not old or id_=="spawn"): id_="spawn"
        seen.add(id_)
        entry=copy.deepcopy(old.get(id_,{}));entry.update(id=id_,name=name)
        entry.pop("parent",None)
        if parent: entry["parent"]=parent
        if cls in ("Model","Folder"):
            if cls=="Folder":entry["kind"]="Folder"
            models.append(entry)
        else:
            size=obj.find("Properties/Vector3[@name='size']");pose=obj.find("Properties/CoordinateFrame[@name='CFrame']")
            if size is None or pose is None: raise ValueError("Missing geometry for "+name)
            entry["p"]=[float(pose.findtext(k)) for k in "XYZ"];entry["s"]=[float(size.findtext(k)) for k in "XYZ"]
            newq=quaternion([[float(pose.findtext("R%d%d"%(i,j))) for j in range(3)] for i in range(3)])
            if "q" not in entry or abs(sum(a*b for a,b in zip(entry["q"],newq)))<.99999999:entry["q"]=newq
            brick=int(field(obj,"BrickColor","194"))
            if "color" not in entry or nearest(entry["color"])!=brick:entry["color"]=PALETTE.get(brick,"#a3a2a4")
            entry["shape"]={0:0,1:1,2:3}[int(field(obj,"shape","1"))]
            entry["surface"]="studs" if field(obj,"TopSurface","0")=="3" else "smooth"
            entry["locked"]=id_=="spawn"
            if id_!="spawn":
                for key,source in (("anchored","Anchored"),("solid","CanCollide")):
                    entry.pop(key,None)
                    if field(obj,source,"true")=="false":entry[key]=False
                entry.pop("alpha",None);trans=float(field(obj,"Transparency","0"))
                if trans:entry["alpha"]=1-trans
            elif not previous or any(abs(a-b)>1e-4 for a,b in zip(entry["p"],old.get("spawn",{}).get("p",entry["p"]))):
                world["spawn"]=[entry["p"][0],entry["p"][1]+entry["s"][1]/2+.05,entry["p"][2]]
            parts.append(entry)
            part_refs.append(obj.get("referent"))
        for child in obj.findall("Item"): convert(child,id_ if cls in ("Model","Folder") else parent)
    for obj in workspace.findall("Item"):convert(obj)
    world["parts"]=parts
    if models:world["models"]=models
    else:world.pop("models",None)
    if native:
        world["classicPlace"] = graph
        world["classicPartRefs"] = part_refs
    return world
