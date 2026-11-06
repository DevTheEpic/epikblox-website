import struct,json,lz4.block
from pathlib import Path
class R:
 def __init__(self,b):self.d=b;self.i=0
 def take(self,n):b=self.d[self.i:self.i+n];self.i+=n;assert len(b)==n;return b
 def u8(self):return self.take(1)[0]
 def u32(self):return struct.unpack('<I',self.take(4))[0]
 def s(self):return self.take(self.u32()).decode(errors='replace')
 def ints(self,n):
  b=self.take(n*4);return [int.from_bytes(bytes(b[i+j*n] for j in range(4)),'big') for i in range(n)]
 def floats(self,n):return [struct.unpack('<f',struct.pack('<I',(v>>1)|((v&1)<<31)))[0] for v in self.ints(n)]
 def refs(self,n):
  out=[];v=0
  for x in self.ints(n):v+=(x>>1)^-(x&1);out.append(v)
  return out
 def vec(self,n,axes=3):return list(map(list,zip(*(self.floats(n) for _ in range(axes)))))
def parse(path):
 r=R(Path(path).read_bytes());r.take(32);classes={};nodes={}
 while r.i<len(r.d):
  tag=r.take(4);co=r.u32();size=r.u32();r.u32();raw=r.take(co or size)
  if co:raw=lz4.block.decompress(raw,uncompressed_size=size)
  c=R(raw)
  if tag==b'INST':
   cid=c.u32();name=c.s();c.u8();refs=c.refs(c.u32());classes[cid]=refs
   for ref in refs:nodes[ref]={'id':ref,'class':name,'p':{},'children':[],'parent':-1}
  elif tag==b'PROP':
   refs=classes[c.u32()];name=c.s();typ=c.u8();n=len(refs)
   if typ==1:vals=[c.s() for _ in refs]
   elif typ==2:vals=[bool(c.u8()) for _ in refs]
   elif typ==3:vals=[(v>>1)^-(v&1) for v in c.ints(n)]
   elif typ==4:vals=c.floats(n)
   elif typ==5:vals=[struct.unpack('<d',c.take(8))[0] for _ in refs]
   elif typ in (0xb,0x12):vals=c.ints(n)
   elif typ in (0xc,0xe):vals=c.vec(n)
   elif typ==0xd:vals=c.vec(n,2)
   elif typ==0x13:vals=c.refs(n)
   elif typ==0x1a:vals=list(map(list,zip(c.take(n),c.take(n),c.take(n))))
   elif typ==0x10:
    rots=[]
    for _ in refs:
     k=c.u8()
     if k==0:rots.append(list(struct.unpack('<9f',c.take(36))))
     else:
      basis=[[1,0,0],[0,1,0],[0,0,1],[-1,0,0],[0,-1,0],[0,0,-1]];a=basis[(k-1)//6];b=basis[(k-1)%6];z=[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];rots.append([a[0],b[0],z[0],a[1],b[1],z[1],a[2],b[2],z[2]])
    vals=[{'position':p,'rotation':q} for p,q in zip(c.vec(n),rots)]
   else:continue
   for ref,v in zip(refs,vals):nodes[ref]['p'][name]=v
  elif tag==b'PRNT':
   c.u8();n=c.u32();chs=c.refs(n);pas=c.refs(n)
   for ch,pa in zip(chs,pas):
    nodes[ch]['parent']=pa
    if pa!=-1:nodes[pa]['children'].append(ch)
  elif tag==b'END\x00':break
 return nodes
