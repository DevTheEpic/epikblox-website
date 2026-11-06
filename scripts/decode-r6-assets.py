"""Decode the original Roblox R6 KeyframeSequences; no authored replacement poses.

Binary layout reference: https://dom.rojo.space/binary.html (rojo-rbx).
Requires lz4. Original downloads and their SHA256s are retained beside the JSON.
"""
import hashlib, json, struct, xml.etree.ElementTree as ET
from pathlib import Path
import lz4.block

ROOT = Path(__file__).resolve().parents[1] / 'reference/animations70'

class Reader:
    def __init__(self, data): self.data, self.i = data, 0
    def take(self, n):
        b = self.data[self.i:self.i+n]; self.i += n
        assert len(b) == n
        return b
    def u8(self): return self.take(1)[0]
    def u32(self): return struct.unpack('<I', self.take(4))[0]
    def string(self): return self.take(self.u32()).decode()
    def ints(self, n):
        b = self.take(n*4)
        return [int.from_bytes(bytes(b[i+j*n] for j in range(4)), 'big') for i in range(n)]
    def floats(self, n):
        return [struct.unpack('<f', struct.pack('<I', (v>>1)|((v&1)<<31)))[0] for v in self.ints(n)]
    def refs(self, n):
        result=[]; value=0
        for v in self.ints(n): value += (v>>1)^-(v&1); result.append(value)
        return result

def binary(data):
    r=Reader(data); assert r.take(14)==b'<roblox!\x89\xff\r\n\x1a\n'; r.take(18)
    classes={}; nodes={}
    while r.i<len(data):
        tag=r.take(4); compressed=r.u32(); size=r.u32(); r.u32()
        raw=r.take(compressed or size)
        if compressed: raw=lz4.block.decompress(raw,uncompressed_size=size)
        c=Reader(raw)
        if tag==b'INST':
            cid=c.u32(); name=c.string(); assert c.u8()==0; refs=c.refs(c.u32())
            classes[cid]=refs
            for ref in refs:nodes[ref]={'class':name,'properties':{},'children':[]}
        elif tag==b'PROP':
            refs=classes[c.u32()]; name=c.string(); typ=c.u8(); n=len(refs)
            if typ==1: values=[c.string() for _ in refs]
            elif typ==2: values=[bool(c.u8()) for _ in refs]
            elif typ==4: values=c.floats(n)
            elif typ==0x12: values=c.ints(n)
            elif typ==0x10:
                rotations=[]
                for _ in refs:
                    rot=c.u8()
                    if rot==0: rotations.append(list(struct.unpack('<9f',c.take(36))))
                    else:
                        assert rot==2, ('Unexpected compact rotation',rot)
                        rotations.append([1,0,0,0,1,0,0,0,1])
                xs,ys,zs=c.floats(n),c.floats(n),c.floats(n)
                values=[{'position':[xs[i],ys[i],zs[i]],'rotation':rotations[i]} for i in range(n)]
            else: raise ValueError(('Unsupported animation property',name,typ))
            for ref,value in zip(refs,values):nodes[ref]['properties'][name]=value
        elif tag==b'PRNT':
            assert c.u8()==0
            n=c.u32(); children=c.refs(n); parents=c.refs(n)
            for child,parent in zip(children,parents):
                if parent!=-1:nodes[parent]['children'].append(nodes[child])
        elif tag==b'END\x00':break
    return next(v for v in nodes.values() if v['class']=='KeyframeSequence')

def xml(data):
    def item(e):
        p={}
        for v in e.find('Properties'):
            if v.tag=='CoordinateFrame':p[v.attrib['name']]={'position':[float(v.findtext(k)) for k in ['X','Y','Z']], 'rotation':[float(v.findtext('R'+str(i)+str(j))) for i in range(3) for j in range(3)]}
            elif v.tag in ['float','double']:p[v.attrib['name']]=float(v.text)
            elif v.tag in ['int','token']:p[v.attrib['name']]=int(v.text)
            elif v.tag=='bool':p[v.attrib['name']]=v.text=='true'
            else:p[v.attrib['name']]=v.text
        return {'class':e.attrib['class'],'properties':p,'children':[item(v) for v in e.findall('Item')]}
    return item(ET.fromstring(data).find('Item'))

def sequence(root):
    frames=[]
    for key in root['children']:
        if key['class']!='Keyframe':continue
        poses={}
        def walk(node):
            p=node['properties']
            if node['class']=='Pose':poses[p['Name']]={k:p[k] for k in ['CFrame','Weight','EasingStyle','EasingDirection'] if k in p}
            for child in node['children']:walk(child)
        walk(key)
        frames.append({'time':key['properties']['Time'],'poses':poses})
    frames.sort(key=lambda x:x['time'])
    return {'loop':root['properties'].get('Loop',False),'frames':frames}

if __name__=='__main__':
    manifest=json.loads((ROOT/'assets.json').read_text());out={}
    for name,asset in manifest.items():
        data=(ROOT/(name+'.rbxm')).read_bytes()
        assert hashlib.sha256(data).hexdigest()==asset['sha256']
        out[name]=sequence(binary(data) if data.startswith(b'<roblox!') else xml(data))
        print(name,len(out[name]['frames']),out[name]['frames'][-1]['time'])
    (ROOT/'keyframes.json').write_text(json.dumps(out,indent=2)+'\n')
