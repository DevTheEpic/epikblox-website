"""Read binary place containers and convert the classic engine's supported instances to XML."""
import base64
import struct
import zlib
from pathlib import Path
from xml.etree import ElementTree as ET
from classic_terrain import add_smooth
from classic_palette import PALETTE

class TerrainPlaceError(ValueError):
    """The Windows apps close after displaying the terrain error screen."""


class Reader:
    def __init__(self,data):self.data=memoryview(data);self.offset=0
    def take(self,n):
        if n<0 or self.offset+n>len(self.data):raise ValueError("Truncated place chunk")
        result=self.data[self.offset:self.offset+n];self.offset+=n;return result
    def byte(self):return self.take(1)[0]
    def u32(self):return struct.unpack("<I",self.take(4))[0]
    def string(self):return bytes(self.take(self.u32()))
    def ints(self,n):
        b=self.take(n*4)
        return [int.from_bytes(bytes(b[k*n+i] for k in range(4)),"big") for i in range(n)]
    def floats(self,n):
        return [struct.unpack("<f",struct.pack("<I",(v>>1)|((v&1)<<31)))[0] for v in self.ints(n)]
    def refs(self,n):
        value=0;out=[]
        for v in self.ints(n):value+=(v>>1)^-(v&1);out.append(value)
        return out
    def vec(self,n):return list(zip(self.floats(n),self.floats(n),self.floats(n)))

def decode_transform(r,n):
    basis=((1,0,0),(0,1,0),(0,0,1),(-1,0,0),(0,-1,0),(0,0,-1));rot=[]
    for _ in range(n):
        code=r.byte()
        if not code:rot.append(struct.unpack("<9f",r.take(36)));continue
        a,b=divmod(code-1,6)
        if a>5 or a%3==b%3:raise ValueError("Invalid place rotation")
        x,y=basis[a],basis[b];z=tuple(x[(i+1)%3]*y[(i+2)%3]-x[(i+2)%3]*y[(i+1)%3] for i in range(3))
        rot.append(tuple(v for row in zip(x,y,z) for v in row))
    return list(zip(r.vec(n),rot))

def decode(r,t,n):
    if t==1:return [r.string() for _ in range(n)]
    if t==2:return [bool(r.byte()) for _ in range(n)]
    if t==3:return [(v>>1)^-(v&1) for v in r.ints(n)]
    if t==4:return r.floats(n)
    if t==5:return [struct.unpack("<d",r.take(8))[0] for _ in range(n)]
    if t in (11,18):return r.ints(n)
    if t in (12,14):return r.vec(n)
    if t==16:return decode_transform(r,n)
    if t==19:return r.refs(n)
    if t==26:return list(zip(r.take(n),r.take(n),r.take(n)))
    return None

def convert_binary(data):
    import lz4.block
    import zstandard
    if not data.startswith(b"<roblox!\x89\xff\r\n\x1a\n"):raise ValueError("Invalid binary place header")
    root=ET.Element("epikblox",version="4");stream=Reader(data);stream.take(32);classes={};nodes={};props={};parents={};terrain={};total=0
    while stream.offset<len(data):
        tag=bytes(stream.take(4));compressed=stream.u32();size=stream.u32();stream.u32()
        total+=size
        if size>64*1024**2 or total>256*1024**2:raise ValueError("Place is too large for classic Studio")
        raw=bytes(stream.take(compressed or size))
        if compressed:
            raw=zstandard.ZstdDecompressor().decompress(raw,max_output_size=size) if raw.startswith(b'\x28\xb5\x2f\xfd') else lz4.block.decompress(raw,uncompressed_size=size)
        if len(raw)!=size:raise ValueError("Invalid place chunk size")
        r=Reader(raw)
        if tag==b"INST":
            key=r.u32();cls=r.string().decode();r.byte();count=r.u32()
            if count>250000 or len(nodes)+count>250000:raise ValueError("Too many instances")
            ids=r.refs(count);classes[key]=(cls,ids)
            for id_ in ids:
                node=ET.Element("Item",{"class":cls,"referent":"R"+str(id_)})
                nodes[id_]=node;props[id_]=ET.SubElement(node,"Properties")
        elif tag==b"PROP":
            cls,ids=classes[r.u32()];name=r.string().decode();typ=r.byte()
            if cls=="Terrain" and name not in ("SmoothGrid","ClusterGrid","ClusterGridV3","PhysicsGrid"):continue
            vals=decode(r,typ,len(ids))
            if vals is None:continue
            for id_,val in zip(ids,vals):
                if cls=="Terrain":
                    if isinstance(val,bytes) and len(val)>2:raise TerrainPlaceError("This game contains terrain.")
                    continue
                p=props[id_]
                if typ==1:
                    if name in ("AttributesSerialize","Tags","BinaryString","MaterialColors") or b"\x00" in val:continue
                    text=val.decode("utf-8","replace")
                    if any(ord(c)<32 and c not in "\n\r\t" for c in text):continue
                    if name in ("MeshId","TextureId","SoundId","Texture","LinkedSource","SkyboxBk","SkyboxDn","SkyboxFt","SkyboxLf","SkyboxRt","SkyboxUp"):
                        ET.SubElement(ET.SubElement(p,"Content",name=name),"url").text=text
                    else:ET.SubElement(p,"string",name=name).text=text
                elif typ in (2,3,4,5,11,18,19):
                    tagname={2:"bool",3:"int",4:"float",5:"double",11:"int",18:"token",19:"Ref"}[typ]
                    ET.SubElement(p,tagname,name=name).text=(str(val).lower() if typ==2 else ("null" if val<0 else "R"+str(val)) if typ==19 else str(val))
                elif typ==14:
                    v=ET.SubElement(p,"Vector3",name=name)
                    for k,value in zip("XYZ",val):ET.SubElement(v,k).text=format(value,".8g")
                elif typ==16:
                    v=ET.SubElement(p,"CoordinateFrame",name=name);xyz,rot=val
                    for k,value in zip(["X","Y","Z"]+["R%d%d"%(i,j) for i in range(3) for j in range(3)],xyz+rot):ET.SubElement(v,k).text=format(value,".8g")
                elif typ==26 and name=="Color3uint8":
                    color=min(PALETTE,key=lambda b:sum((int(PALETTE[b][1+2*i:3+2*i],16)-val[i])**2 for i in range(3)))
                    ET.SubElement(p,"int",name="BrickColor").text=str(color)
        elif tag==b"PRNT":
            r.byte();count=r.u32()
            if count>len(nodes):raise ValueError("Invalid instance hierarchy")
            parents=dict(zip(r.refs(count),r.refs(count)))
        elif tag==b"END\x00":break
    for id_,parent in parents.items():
        if id_ not in nodes or (parent!=-1 and parent not in nodes):raise ValueError("Invalid place parent")
        if nodes[id_].get("class")!="Terrain":(root if parent<0 else nodes[parent]).append(nodes[id_])
    workspace=root.find("Item[@class='Workspace']")
    if workspace is None:raise ValueError("Place has no Workspace")
    reject_terrain(root)
    return root

def reject_terrain(root):
    for node in root.iter("Item"):
        props=node.find("Properties")
        if props is None: continue
        if node.get("class")=="StringValue" and props.findtext("*[@name='Name']")=="__EpikbloxTerrainSource" and props.findtext("*[@name='Value']"):
            raise TerrainPlaceError("This game contains terrain.")
        if node.get("class")=="Terrain":
            for grid in props:
                if grid.get("name") in ("SmoothGrid","ClusterGrid","ClusterGridV3","PhysicsGrid") and (grid.text or "").strip():
                    if len(base64.b64decode("".join(grid.text.split()),validate=True))>2:
                        raise TerrainPlaceError("This game contains terrain.")

def convert_file(source,target):
    if source.stat().st_size>128*1024**2:raise ValueError("Place is too large for classic Studio")
    data=source.read_bytes()
    if data.startswith(b"<roblox!"):root=convert_binary(data)
    else:
        root=ET.fromstring(data);reject_terrain(root);work=root.find("Item[@class='Workspace']")
        if work is None:raise ValueError("Place has no Workspace")
        for terrain in list(work.findall("Item[@class='Terrain']")):
            props=terrain.find("Properties")
            encoded=props.findtext("*[@name='SmoothGrid']","") if props is not None else ""
            if encoded:add_smooth(work,base64.b64decode("".join(encoded.split()),validate=True))
            elif props is not None and props.findtext("*[@name='ClusterGridV3']","").strip():raise ValueError("This older ClusterGrid terrain encoding is unsupported.")
            work.remove(terrain)
    ET.ElementTree(root).write(target,encoding="utf-8",short_empty_elements=False)
