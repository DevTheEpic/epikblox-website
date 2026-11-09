import json
import struct
import argparse
from pathlib import Path
from xml.etree import ElementTree as ET
from PIL import Image
from classic_skin import TILE, NAMES, DEFAULTS, face_index, mesh_uv, skin

parser = argparse.ArgumentParser(description="Export the project's Epikblox avatar to classic Studio content.")
parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[2])
parser.add_argument("--output", type=Path, default=Path(__file__).resolve().parents[1]/"assets/content")
parser.add_argument("--spawn", type=Path, help="Optional replacement for the existing spawn image")
args = parser.parse_args()
repo, out = args.root, args.output
spawn = args.spawn or out/"textures/SpawnLocation.png"
fonts, textures = out / "fonts", out / "textures"
fonts.mkdir(parents=True, exist_ok=True)
textures.mkdir(parents=True, exist_ok=True)
model = (repo / "src/Avatar-2008.glb").read_bytes()
length = struct.unpack_from("<I", model, 12)[0]
doc = json.loads(model[20:20+length])
binary = model[28+length:]
def rows(i):
    acc = doc["accessors"][i]
    view = doc["bufferViews"][acc["bufferView"]]
    fmt = "<" + {5126:"f",5123:"H",5125:"I",5121:"B"}[acc["componentType"]] * {"SCALAR":1,"VEC2":2,"VEC3":3}[acc["type"]]
    offset = view.get("byteOffset",0) + acc.get("byteOffset",0)
    stride = view.get("byteStride",struct.calcsize(fmt))
    return [struct.unpack_from(fmt,binary,offset+n*stride) for n in range(acc["count"])]
def prop(parent, kind, name, val):
    tag = ET.SubElement(parent, kind, name=name)
    tag.text = str(val)
    return tag
def vec(parent, name, v, kind="Vector3"):
    el = ET.SubElement(parent,kind,name=name)
    for k,x in zip("XYZ",v): ET.SubElement(el,k).text=f"{x:.7g}"
    return el
def uri(parent, name, value):
    el=ET.SubElement(parent,"Content",name=name)
    ET.SubElement(el,"url").text="rbxasset://"+value
def item(parent, kind, name):
    root=ET.SubElement(parent,"Item",{"class":kind,"referent":name.replace(" ","")})
    p=ET.SubElement(root,"Properties")
    prop(p,"string","Name",name)
    return root,p
root=ET.Element("epikblox",version="4")
unit,props=item(root,"Model","Epikblox Avatar")
prop(props,"Ref","PrimaryPart","Torso")
prop(props,"token","Controller",7)
face=Image.open(repo/"src/Face.webp").convert("RGBA")
face.save(textures/"face.png")
logo = Image.open(textures/"EpikbloxLogo.png").convert("RGBA")
if spawn.resolve() != (textures/"SpawnLocation.png").resolve():
    (textures/"SpawnLocation.png").write_bytes(spawn.read_bytes())
locations={"Head":((0,4.5,0),(2,1,1),24),"Torso":((0,3,0),(2,2,1),23),
           "Right Arm":((1.5,3,0),(1,2,1),24),"Left Arm":((-1.5,3,0),(1,2,1),24),
           "Right Leg":((.5,1,0),(1,2,1),37),"Left Leg":((-.5,1,0),(1,2,1),37)}
def trip(v):
    return "["+",".join(f"{x:.7g}" for x in v)+"]"
for node in (n for n in doc["nodes"] if "mesh" in n):
    name=node["name"].replace("_"," ")
    pos,size,color=locations[name]
    part,p=item(unit,"Part",name)
    prop(p,"int","BrickColor",color)
    for surface in ("Top","Bottom","Left","Right","Front","Back"):
        prop(p,"token",surface+"Surface",0)
    prop(p,"bool","CanCollide","true" if name in ("Head","Torso") else "false")
    vec(p,"size",size)
    c=vec(p,"CFrame",pos,"CoordinateFrame")
    for i in range(3):
        for j in range(3): ET.SubElement(c,f"R{i}{j}").text=str(int(i==j))
    mesh,p=item(part,"SpecialMesh",name.replace(" ","")+"Mesh")
    prop(p,"token","MeshType",5)
    vec(p,"Scale",(1,1,1))
    stem="Epikblox"+name.replace(" ","")
    uri(p,"MeshId","fonts/"+stem+".mesh")
    uri(p,"TextureId","textures/"+stem+".png")
    vec(p,"VertexColor",(1,1,1))
    gloss=Image.new("RGBA",(3*TILE,2*TILE))
    skin(name,DEFAULTS[NAMES.index(name)],face,logo,gloss=gloss).save(textures/(stem+".png"))
    gloss.save(textures/(stem+".png.gloss.png"))
    primitive=doc["meshes"][node["mesh"]]["primitives"][0]
    at=primitive["attributes"]
    positions,normals,uvs=(rows(at[k]) for k in ("POSITION","NORMAL","TEXCOORD_0"))
    indices=[a[0] for a in rows(primitive["indices"])] if "indices" in primitive else list(range(len(positions)))
    assert len(indices)%3==0
    lo = [min(v[k] for v in positions) for k in range(3)]
    hi = [max(v[k] for v in positions) for k in range(3)]
    with (fonts/(stem+".mesh")).open("w",newline="\n",encoding="ascii") as f:
        f.write(f"version 1.00\n{len(indices)//3}\n")
        for n,i in enumerate(indices):
            x,y,z=positions[i]; nx,ny,nz=normals[i]; u,v=uvs[i]
            tri=indices[n//3*3:n//3*3+3]
            side=face_index([normals[k] for k in tri])
            coords=[(positions[i][k]-lo[k])/max(hi[k]-lo[k],1e-8) for k in range(3)]
            u,v=mesh_uv(side,coords)
            # glTF faces +Z. Classic rigs face -Z and v1 mesh positions use half-studs.
            f.write(trip((2*(-x-pos[0]),2*(y-pos[1]),2*(-z-pos[2])))+trip((-nx,ny,-nz))+trip((u,v,0)))
        f.write("\n")
item(unit,"Humanoid","Humanoid")
ET.indent(root)
ET.ElementTree(root).write(fonts/"character.rbxm",encoding="utf-8",short_empty_elements=False)
