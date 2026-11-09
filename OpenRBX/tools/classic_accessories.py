"""Convert the catalog's embedded glTF triangle meshes to classic rigid attachments."""
import base64
import io
import json
import math
import struct
from xml.etree import ElementTree as ET
from PIL import Image

IDENTITY = (1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1)
BOUNDS = {"Head":(1.2365,1.2412,1.2364),"Torso":(2.1967,2,1.1),
          "Right Arm":(.96,2,1.04),"Left Arm":(.96,2,1.04),"Right Leg":(1,2,1.04),"Left Leg":(1,2,1.04)}
ATTACH = {"head":"Head","body":"Torso","leftarm":"Left Arm","rightarm":"Right Arm","leftleg":"Left Leg","rightleg":"Right Leg"}

def multiply(a,b):
    return tuple(sum(a[row+4*k]*b[k+4*col] for k in range(4)) for col in range(4) for row in range(4))

def trs(node):
    if "matrix" in node: return node["matrix"]
    x,y,z,w=node.get("rotation",(0,0,0,1))
    sx,sy,sz=node.get("scale",(1,1,1))
    tx,ty,tz=node.get("translation",(0,0,0))
    return ((1-2*(y*y+z*z))*sx,2*(x*y+z*w)*sx,2*(x*z-y*w)*sx,0,
            2*(x*y-z*w)*sy,(1-2*(x*x+z*z))*sy,2*(y*z+x*w)*sy,0,
            2*(x*z+y*w)*sz,2*(y*z-x*w)*sz,(1-2*(x*x+y*y))*sz,0,tx,ty,tz,1)

def transform(m,p,w):
    return tuple(sum(m[i+4*k]*p[k] for k in range(3))+w*m[i+12] for i in range(3))

def normalize(v):
    length=math.sqrt(sum(x*x for x in v))
    return tuple(x/length for x in v) if length>1e-9 else (0,1,0)

def rotate(v,angles):
    x,y,z=v
    for axis,angle in enumerate(angles):
        co,si=math.cos(math.radians(angle)),math.sin(math.radians(angle))
        if axis==0: y,z=y*co-z*si,y*si+z*co
        elif axis==1: x,z=x*co+z*si,-x*si+z*co
        else: x,y=x*co-y*si,x*si+y*co
    return (x,y,z)

def dot(a,b): return sum(x*y for x,y in zip(a,b))
def cross(a,b): return (a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0])
def normal_transform(m,n):
    a,b,c=m[0:3],m[4:7],m[8:11]
    basis=(cross(b,c),cross(c,a),cross(a,b))
    sign=-1 if dot(a,basis[0])<0 else 1
    return normalize(tuple(sign*sum(n[k]*basis[k][i] for k in range(3)) for i in range(3)))

def geometry(data):
    magic,version,size=struct.unpack_from("<4sII",data)
    if magic!=b"glTF" or version!=2 or size!=len(data): raise ValueError("Invalid catalog GLB")
    length,kind=struct.unpack_from("<I4s",data,12)
    if kind!=b"JSON" or length>2*1024*1024: raise ValueError("Invalid catalog mesh description")
    doc=json.loads(data[20:20+length]); blob=data[28+length:]
    def values(index):
        acc=doc["accessors"][index]; view=doc["bufferViews"][acc["bufferView"]]
        width={"SCALAR":1,"VEC2":2,"VEC3":3}[acc["type"]]
        fmt="<"+{5126:"f",5125:"I",5123:"H",5121:"B"}[acc["componentType"]]*width
        count=acc["count"]; size=struct.calcsize(fmt); stride=view.get("byteStride",size)
        start=view.get("byteOffset",0)+acc.get("byteOffset",0)
        if count<0 or count>500000 or stride<size or start<0 or (count and start+(count-1)*stride+size>len(blob)): raise ValueError("Invalid mesh buffer")
        return [struct.unpack_from(fmt,blob,start+i*stride) for i in range(count)]
    def material(index):
        mat=doc.get("materials",[{}])[index] if index is not None else {}
        pbr=mat.get("pbrMetallicRoughness",{}); factor=pbr.get("baseColorFactor",(1,1,1,1))
        if "baseColorTexture" not in pbr: return Image.new("RGBA",(2,2),tuple(round(max(0,min(1,k))*255) for k in factor))
        image=doc["images"][doc["textures"][pbr["baseColorTexture"]["index"]]["source"]]
        if "bufferView" in image:
            view=doc["bufferViews"][image["bufferView"]]; start=view.get("byteOffset",0); payload=blob[start:start+view["byteLength"]]
        elif image.get("uri","").startswith(("data:image/png;base64,","data:image/jpeg;base64,")):
            payload=base64.b64decode(image["uri"].split(",",1)[1],validate=True)
        else: raise ValueError("Catalog textures must be embedded")
        texture=Image.open(io.BytesIO(payload))
        if max(texture.size)>4096: raise ValueError("Catalog texture is too large")
        texture=texture.convert("RGBA");texture.thumbnail((1024,1024),Image.Resampling.LANCZOS)
        return texture
    primitives=[];visited=set(); tri_count=0
    def visit(index,parent):
        nonlocal tri_count
        if index in visited: raise ValueError("Cyclic mesh scene")
        visited.add(index);node=doc["nodes"][index]; m=multiply(parent,trs(node))
        if "mesh" in node:
            for prim in doc["meshes"][node["mesh"]]["primitives"]:
                if prim.get("mode",4)!=4: continue
                attr=prim["attributes"]; positions=[transform(m,p,1) for p in values(attr["POSITION"])]
                if not all(math.isfinite(x) for p in positions for x in p): raise ValueError("Invalid vertex")
                normals=[normal_transform(m,n) for n in values(attr["NORMAL"])] if "NORMAL" in attr else None
                uv=values(attr["TEXCOORD_0"]) if "TEXCOORD_0" in attr else [(0,0)]*len(positions)
                ix=[a[0] for a in values(prim["indices"])] if "indices" in prim else list(range(len(positions)))
                tri_count+=len(ix)//3
                if len(ix)%3 or tri_count>150000 or len(primitives)>=128: raise ValueError("Unsupported mesh complexity")
                primitives.append((positions,normals,uv,ix,material(prim.get("material"))))
        for child in node.get("children",[]):visit(child,m)
    for index in doc["scenes"][doc.get("scene",0)]["nodes"]:visit(index,IDENTITY)
    if not primitives: raise ValueError("Empty catalog mesh")
    return primitives

def prop(p,tag,name,value):
    el=ET.SubElement(p,tag,name=name);el.text=str(value);return el

def vector(p,name,xyz):
    el=ET.SubElement(p,"Vector3",name=name)
    for k,n in zip("XYZ",xyz):ET.SubElement(el,k).text=format(n,".7g")

def link(p,name,url):
    ET.SubElement(ET.SubElement(p,"Content",name=name),"url").text=url

def item(parent,kind,ref,name):
    obj=ET.SubElement(parent,"Item",{"class":kind,"referent":ref})
    p=ET.SubElement(obj,"Properties");prop(p,"string","Name",name);return obj,p

def attachment(model,meta,data,directory,prefix,number):
    primitives=geometry(data); kind=meta.get("_id","")
    target=ATTACH.get(meta.get("attach"),"Head" if meta.get("builtin") else "Torso")
    body=next(n for n in model.findall("Item") if n.findtext("Properties/string[@name='Name']")==target)
    frame=body.find("Properties/CoordinateFrame[@name='CFrame']")
    size=BOUNDS[target]
    positions=[v for part in primitives for v in part[0]]
    low=[min(v[i] for v in positions) for i in range(3)]; hi=[max(v[i] for v in positions) for i in range(3)]
    delta=[hi[i]-low[i] for i in range(3)]; f=meta.get("fit") or {}
    angles=f.get("rotation",[0,0,0]);center=list(f.get("position",[0,0,0]));origin=[0,0,0]
    if kind=="2026-epikblox-visor":
        scale=[size[0]*1.12/1.28793*.92]*2+[size[2]*1.07/1.0158*.92];center=[0,size[1]*.23,.1781*scale[2]]
    elif kind=="cone": scale=[size[0]*1.5]*3;center=[0,size[1]*.18,0]
    elif kind=="cheez-hat": scale=[size[0]*.75]*3;center=[0,size[1]*.5,0]
    elif kind=="teapot-hat": scale=[size[0]*.65,size[1]*.83,size[2]*.65];center=[0,size[1]*.26,0]
    else:
        denominator=max(delta[0],delta[2],delta[1]*.5) if target=="Head" else max(delta)
        if denominator<1e-6: raise ValueError("Empty accessory bounds")
        factor=(size[0] if target=="Head" else size[1])*1.1/denominator
        scale=[max(.001,min(100,float(k)))*factor for k in f.get("scale",[1,1,1])]
        origin=[(hi[i]+low[i])/2 for i in range(3)]
        if target=="Head":center[1]+=size[1]*.3+delta[1]*scale[1]*.5
    group,_=item(model,"Model","Accessory%d"%number,meta.get("name",kind))
    for j,(pos,normals,uv,indices,image) in enumerate(primitives):
        ref="Wear%d_%d"%(number,j)
        part,p=item(group,"Part",ref,"Handle" if j==0 else "MeshPart")
        prop(p,"bool","CanCollide","false");prop(p,"bool","Locked","true");vector(p,"size",(.2,.2,.2))
        p.append(ET.fromstring(ET.tostring(frame)))
        for side in ("Top","Bottom","Left","Right","Front","Back"): prop(p,"token",side+"Surface",0)
        shape,sp=item(part,"SpecialMesh",ref+"Mesh","Mesh");prop(sp,"token","MeshType",5)
        vector(sp,"Scale",(1,1,1));vector(sp,"VertexColor",(1,1,1));link(sp,"MeshId",prefix+ref+".mesh");link(sp,"TextureId",prefix+ref+".png")
        image.save(directory/(ref+".png"))
        def trip(v):return "["+",".join(format(k,".7g") for k in v)+"]"
        with (directory/(ref+".mesh")).open("w",encoding="ascii",newline="\n") as out:
            out.write("version 1.00\n%d\n"%(len(indices)//3))
            for offset in range(0,len(indices),3):
                tri=indices[offset:offset+3];a,b,c=(pos[i] for i in tri)
                flat=normalize(cross(tuple(b[k]-a[k] for k in range(3)),tuple(c[k]-a[k] for k in range(3))))
                for idx in tri:
                    v=rotate([(pos[idx][k]-origin[k])*scale[k] for k in range(3)],angles)
                    x,y,z=[v[k]+center[k] for k in range(3)]
                    src=normals[idx] if normals else flat
                    nx,ny,nz=normalize(rotate([src[k]/scale[k] for k in range(3)],angles))
                    u,t=uv[idx];out.write(trip((-2*x,2*y,-2*z))+trip((-nx,ny,-nz))+trip((u,1-t,0)))
        weld,wp=item(part,"Weld",ref+"Weld","AccessoryWeld")
        prop(wp,"Ref","Part0",body.attrib["referent"]);prop(wp,"Ref","Part1",ref)
