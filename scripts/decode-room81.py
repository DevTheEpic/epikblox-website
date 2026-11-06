import sys,struct,re,json,pathlib
sys.path.insert(0,str(pathlib.Path(__file__).parent/'reference'))
from read_place import R,lz4
root=pathlib.Path(__file__).resolve().parent.parent;assets=root/'reference/avatar81/assets';out={}
for path in assets.glob('*.asset'):
 d=path.read_bytes();p=[];n=[];uv=[];colors=[];idx=[]
 if d.startswith(b'<roblox'):
  r=R(d);r.take(32);b=None
  while r.i<len(d):
   tag=r.take(4);co=r.u32();size=r.u32();r.u32();raw=r.take(co or size)
   if co:raw=lz4.block.decompress(raw,uncompressed_size=size)
   if tag==b'PROP':
    c=R(raw);c.u32();name=c.s();typ=c.u8()
    if name=='MeshData':b=c.take(c.u32());break
  key=[86,46,110,88,49,32,48,4,52,105,12,119,12,1,94,0,26,96,55,105,29,82,43,7,79,36,89,101,83,4,122];b=bytes(v^key[i%31] for i,v in enumerate(b));assert b[:10]==b'CSGMDL\x02\0\0\0';nv,st=struct.unpack_from('<II',b,42);assert st==84
  for i in range(nv):
   off=50+i*84;p.extend(struct.unpack_from('<3f',b,off));n.extend(struct.unpack_from('<3f',b,off+12));colors.extend(b[off+24:off+27]);u,v=struct.unpack_from('<2f',b,off+32);uv.extend([u,1-v])
  off=50+nv*84;ni=struct.unpack_from('<I',b,off)[0];idx=list(struct.unpack_from('<'+str(ni)+'I',b,off+4))
 elif d.startswith((b'version 1.00',b'version 1.01')):
  lines=d.decode().splitlines();triples=[list(map(float,x.split(','))) for x in re.findall(r'\[([^]]+)\]',''.join(lines[2:]))];assert len(triples)==int(lines[1])*9;scale=.5 if lines[0].strip()=='version 1.00' else 1
  for i in range(0,len(triples),3):p.extend(v*scale for v in triples[i]);n.extend(triples[i+1]);uv.extend([triples[i+2][0],1-triples[i+2][1]])
 elif d.startswith(b'version 2.00'):
  off=d.index(b'\n')+1;hs,vs,fs,nv,nf=struct.unpack_from('<HBBII',d,off)
  for i in range(nv):
   x=struct.unpack_from('<8f',d,off+hs+i*vs);p.extend(x[:3]);n.extend(x[3:6]);uv.extend([x[6],1-x[7]])
  idx=list(struct.unpack_from('<'+str(nf*3)+'I',d,off+hs+nv*vs))
 else:continue
 out[path.stem]={'position':p,'normal':n,'uv':uv,'color':colors,'index':idx}
(root/'reference/avatar81/meshes.json').write_text(json.dumps(out,separators=(',',':')));print('decoded',len(out),'native meshes')
