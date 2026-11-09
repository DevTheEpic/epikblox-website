"""Import Epikblox seed maps and classic SmoothGrid terrain into anchored, walkable geometry."""
import array
import json
from pathlib import Path
import sys
import struct
from xml.etree import ElementTree as ET

# SmoothGrid stores y/z/x layers, with X varying fastest.
TERRAIN_MARKER="__EpikbloxTerrainSource"
COLORS=(194,23,37,194,199,21,192,18,217,138,135,208,102,194,5,217,119,101,26,135,199,194,199,138)

def prop(p,tag,name,value):
    ET.SubElement(p,tag,name=name).text=str(value)

def model(work,source):
    terrain=ET.SubElement(work,"Item",{"class":"Model"})
    p=ET.SubElement(terrain,"Properties");prop(p,"string","Name","Terrain")
    meta=ET.SubElement(terrain,"Item",{"class":"StringValue"})
    p=ET.SubElement(meta,"Properties");prop(p,"string","Name",TERRAIN_MARKER);prop(p,"string","Value",source)
    return terrain

def brick(parent,x,y,z,w,h,d,material):
    if h<=0:return
    node=ET.SubElement(parent,"Item",{"class":"Part"});p=ET.SubElement(node,"Properties")
    prop(p,"string","Name","Water" if material==1 else "Terrain")
    prop(p,"bool","Anchored","true");prop(p,"bool","Locked","true")
    prop(p,"bool","CanCollide","false" if material==1 else "true")
    if material==1:prop(p,"float","Transparency",".4")
    prop(p,"int","BrickColor",COLORS[material] if material<len(COLORS) else 194)
    prop(p,"token","TopSurface",0);prop(p,"token","BottomSurface",0);prop(p,"token","FormFactor",0)
    psize=ET.SubElement(p,"Vector3",name="size");pose=ET.SubElement(p,"CoordinateFrame",name="CFrame")
    for key,extent,lower in zip("XYZ",(w,h,d),(x,y,z)):
        ET.SubElement(psize,key).text=format(extent,'.7g');ET.SubElement(pose,key).text=format(lower+extent/2,'.7g')
    for i in range(3):
        for j in range(3):ET.SubElement(pose,'R%d%d'%(i,j)).text=str(int(i==j))

def rectangles(grid):
    """Greedily combine horizontal equal cells; yield coordinates and their value."""
    rows=len(grid); cols=len(grid[0]) if rows else 0
    for z in range(rows):
        for x in range(cols):
            value=grid[z][x]
            if value is None:continue
            end=x+1
            while end<cols and grid[z][end]==value:end+=1
            bottom=z+1
            while bottom<rows and all(grid[bottom][i]==value for i in range(x,end)):bottom+=1
            for j in range(z,bottom):grid[j][x:end]=[None]*(end-x)
            yield x,z,end-x,bottom-z,value

def add_seed(work,spec):
    if spec.get("version") not in (1,2) or spec.get("size")!=3000 or spec.get("cell")!={1:12,2:4}[spec["version"]] or type(spec.get("seed")) is not int or not 0<=spec["seed"]<=0xffffffff:
        raise ValueError("Unsupported Epikblox terrain descriptor")
    import wasmtime
    bundle=Path(sys.executable).parent/"Epikblox Assets" if getattr(sys,"frozen",False) else Path(__file__).resolve().parents[1]/"assets/content"
    engine=wasmtime.Engine(); store=wasmtime.Store(engine)
    module=wasmtime.Module.from_file(engine,str(bundle/"terrain/epik-core.wasm"))
    exports=wasmtime.Instance(store,module,[]).exports(store)
    if "_initialize" in exports:exports["_initialize"](store)
    start=exports["epik_buffer"](store);count=751*751; end=start+count*4
    if exports["epik_generate_terrain"](store,spec["seed"],start,end)!=0:raise ValueError("Could not generate Epikblox terrain")
    heights=array.array('f');heights.frombytes(exports["memory"].read(store,start,end))
    materials=exports["memory"].read(store,end,end+750*750)
    terrain=model(work,json.dumps(spec,separators=(",",":")))
    # Represent large maps in 20-stud tiles to fit the 32-bit editor's physics and renderer.
    stride=5; cells=750//stride; side=stride*4
    grid=[];water=[]
    for row in range(cells):
        z=row*stride+stride//2;land=[];lake=[]
        for column in range(cells):
            x=column*stride+stride//2;h=round(heights[z*751+x]);mat=(2,7,3)[materials[z*750+x]]
            land.append((mat,h));lake.append(1 if h< -8 else None)
        grid.append(land);water.append(lake)
    for x,z,w,d,(mat,height) in rectangles(grid):brick(terrain,x*side-1500,-64,z*side-1500,w*side,height+64,d*side,mat)
    for x,z,w,d,_ in rectangles(water):brick(terrain,x*side-1500,-8.5,z*side-1500,w*side,.5,d*side,1)
    return terrain

def chunks(data):
    if len(data)<2 or data[0]!=1 or data[1] not in (4,5):
        raise ValueError("Unsupported SmoothGrid terrain version")
    edge=1<<data[1];total=edge**3;cursor=2;position=[0,0,0];num=0
    while cursor<len(data):
        num+=1
        if num>32768 or cursor+12>len(data):raise ValueError("Invalid terrain chunk table")
        for axis in range(3):position[axis]+=int.from_bytes(data[cursor+axis:cursor+12:3],"big",signed=True)
        if any(abs(p)>100000 for p in position):raise ValueError("Terrain chunk is out of range")
        cursor+=12;cells=bytearray();occupancy=bytearray()
        while len(cells)<total:
            if cursor>=len(data):raise ValueError("Truncated terrain chunk")
            tag=data[cursor];cursor+=1
            if cursor+bool(tag&64)+bool(tag&128)>len(data):raise ValueError("Truncated terrain run")
            fill=data[cursor] if tag&64 else 255;cursor+=bool(tag&64)
            count=data[cursor]+1 if tag&128 else 1;cursor+=bool(tag&128)
            if len(cells)+count>total:raise ValueError("Invalid terrain run length")
            cells.extend(bytes([tag&63])*count);occupancy.extend(bytes([fill])*count)
        yield tuple(position),edge,cells,occupancy

def add_smooth(work,data):
    if not data:return None
    terrain=model(work,"SmoothGrid")
    # Small maps retain individual four-stud cells. Large maps merge sampled interior volumes.
    coarse=4 if len(data)>300000 else 2 if len(data)>80000 else 1
    emitted=0
    for (cx,cy,cz),edge,cells,fills in chunks(data):
        size=edge//coarse;stride=coarse*4;half=coarse//2
        layers=[]
        for j in range(size):
            y=j*coarse+half
            layer=[]
            for k in range(size):
                z=k*coarse+half;base=(y*edge+z)*edge
                layer.append([cells[base+i*coarse+half] if fills[base+i*coarse+half]>=64 and cells[base+i*coarse+half] else None for i in range(size)])
            layers.append(layer)
        active={}
        for y,layer in enumerate(layers+[[]]):
            current=set(rectangles(layer))
            for key in list(active):
                if key not in current:
                    x,z,w,d,mat=key;begin=active.pop(key)
                    brick(terrain,cx*edge*4+x*stride,cy*edge*4+begin*stride,cz*edge*4+z*stride,w*stride,(y-begin)*stride,d*stride,mat)
                    emitted+=1
                    if emitted>65000:raise ValueError("This terrain exceeds the classic editor's geometry capacity")
            for key in current:active.setdefault(key,y)
    return terrain
