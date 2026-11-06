"""Original primitive tool geometry. No models, textures or sounds from Roblox archives."""
from pathlib import Path
import struct,json,sys,math
out=Path(sys.argv[1]);meta=[]
blue=(.045,.25,.65);steel=(.48,.53,.61);dark=(.035,.045,.065);orange=(.95,.3,.04)
vertices=[]
def tri(a,b,c,color):
 u=[b[i]-a[i] for i in range(3)];v=[c[i]-a[i]for i in range(3)];n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];l=math.sqrt(sum(x*x for x in n))or 1;n=[x/l for x in n]
 for p in [a,b,c]:vertices.append((*p,*n,*([0]*12),*color))
def box(center,size,color):
 p=[[center[i]+size[i]*s[i]/2 for i in range(3)]for s in [(-1,-1,-1),(1,-1,-1),(1,1,-1),(-1,1,-1),(-1,-1,1),(1,-1,1),(1,1,1),(-1,1,1)]]
 for a,b,c,d in [(0,3,2,1),(4,5,6,7),(0,4,7,3),(1,2,6,5),(3,7,6,2),(0,1,5,4)]:tri(p[a],p[b],p[c],color);tri(p[a],p[c],p[d],color)
def tube(center,length,radius,color):
 for i in range(16):
  a=i*math.tau/16;b=(i+1)*math.tau/16
  points=[[center[0]+x*length/2,center[1]+radius*math.cos(t),center[2]+radius*math.sin(t)]for x,t in [(-1,a),(1,a),(1,b),(-1,b)]]
  tri(points[0],points[1],points[2],color);tri(points[0],points[2],points[3],color)
  tri([center[0]-length/2,center[1],center[2]],points[3],points[0],dark);tri([center[0]+length/2,center[1],center[2]],points[1],points[2],dark)
for slot in [1,2,3,5,6,7]:
 vertices=[]
 if slot==1:tube((1.15,0,0),3,.42,blue);tube((2.65,0,0),.2,.5,steel);box((0,-.65,0),(.35,.9,.35),dark)
 if slot==2:box((0,0,.4),(.28,.28,.9),dark);box((0,0,.9),(1.1,.22,.18),blue);box((0,0,1.65),(.42,.16,1.5),steel);tri((-.21,0,2.4),(.21,0,2.4),(0,0,2.8),steel)
 if slot==3:box((0,.2,0),(.35,1.3,.3),blue);box((-.7,1,0),(.3,1.2,.3),blue);box((.7,1,0),(.3,1.2,.3),blue);box((0,.6,0),(1.5,.3,.3),blue);box((0,1.5,0),(1.4,.12,.12),orange)
 if slot==5:box((0,-.55,0),(1.2,1.2,1.2),blue);box((0,.15,0),(.35,.4,.35),steel);box((0,.4,0),(.1,.2,.1),orange)
 if slot==6:box((0,-.5,.4),(.65,.65,1.9),blue);box((0,-1,0),(.35,.8,.35),dark);box((0,.1,.4),(.7,.5,.7),orange)
 if slot==7:box((0,-.3,0),(.3,1,.3),blue);tri((0,-.7,0),(-.7,-1.5,.2),(.7,-1.5,.2),steel)
 name=f'tool-{slot}.mesh';data=b'EPT1'+struct.pack('<I',len(vertices))+b''.join(struct.pack('<21f',*v)for v in vertices);(out/name).write_bytes(data);meta.append({'slot':slot,'mesh':name,'provenance':'Original EpikBlox primitive geometry, native117'})
for old in out.glob('tool-*.png'):old.unlink()
(out/'tools.json').write_text(json.dumps(meta))
