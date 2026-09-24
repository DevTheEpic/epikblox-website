# Render the uploaded model itself; requires numpy and Pillow.
from pathlib import Path
import json,struct,math,io
import numpy as np
from PIL import Image,ImageDraw
base=Path(__file__).resolve().parent.parent
data=(base/'epikblox-blank/public/assets/epikcola/epikcola.glb').read_bytes();jl=struct.unpack_from('<I',data,12)[0];g=json.loads(data[20:20+jl]);b=data[28+jl:]
def accessor(i):
 a=g['accessors'][i];v=g['bufferViews'][a['bufferView']];dim={'VEC3':3,'VEC2':2,'SCALAR':1}[a['type']];dtype={5126:'<f4',5123:'<u2',5125:'<u4'}[a['componentType']]
 return np.ndarray((a['count'],dim),dtype=dtype,buffer=b,offset=v.get('byteOffset',0)+a.get('byteOffset',0),strides=(v.get('byteStride',np.dtype(dtype).itemsize*dim),np.dtype(dtype).itemsize)).copy()
p=g['meshes'][0]['primitives'][0];v=accessor(p['attributes']['POSITION']);norm=accessor(p['attributes']['NORMAL']);uv=accessor(p['attributes']['TEXCOORD_0']);tris=accessor(p['indices']).reshape(-1,3)
tv=g['bufferViews'][g['images'][0]['bufferView']];texture=np.array(Image.open(io.BytesIO(b[tv['byteOffset']:tv['byteOffset']+tv['byteLength']])).convert('RGBA'))
def render(phi,size=384):
 phi=math.radians(phi);cam=np.array([math.sin(phi)*.955,.296,math.cos(phi)*.955]);cam/=np.linalg.norm(cam);right=np.cross([0,1,0],cam);right/=np.linalg.norm(right);up=np.cross(cam,right)
 pr=np.stack([v@right,-v@up,v@cam],axis=1);xy=pr[:,:2];span=np.ptp(xy,axis=0);scale=(size-36)/span.max();pr[:,:2]=(xy-(xy.min(axis=0)+xy.max(axis=0))/2)*scale+size/2
 out=np.zeros((size,size,4),dtype=np.uint8);zbuf=np.full((size,size),-np.inf);light=cam+np.array([-.6,1.1,.3]);light/=np.linalg.norm(light)
 for ids in tris:
  pts=pr[ids];a,c,d=pts[:,:2];den=(c[1]-d[1])*(a[0]-d[0])+(d[0]-c[0])*(a[1]-d[1])
  if abs(den)<1e-9:continue
  xmin,ymin=np.maximum(0,np.floor(pts[:,:2].min(axis=0)).astype(int));xmax,ymax=np.minimum(size-1,np.ceil(pts[:,:2].max(axis=0)).astype(int))
  y,x=np.mgrid[ymin:ymax+1,xmin:xmax+1];x=x+.5;y=y+.5
  w0=((c[1]-d[1])*(x-d[0])+(d[0]-c[0])*(y-d[1]))/den;w1=((d[1]-a[1])*(x-d[0])+(a[0]-d[0])*(y-d[1]))/den;w2=1-w0-w1;w=np.stack([w0,w1,w2],axis=-1)
  z=w@pts[:,2];current=zbuf[ymin:ymax+1,xmin:xmax+1];mask=(w.min(axis=-1)>=-1e-5)&(z>current)
  if not mask.any():continue
  tx=w@uv[ids];ix=np.clip((tx[:,:,0]*texture.shape[1]).astype(int),0,texture.shape[1]-1);iy=np.clip((tx[:,:,1]*texture.shape[0]).astype(int),0,texture.shape[0]-1);color=texture[iy,ix].copy();ns=w@norm[ids];ns/=np.maximum(1e-5,np.linalg.norm(ns,axis=-1,keepdims=True));shade=.62+.40*np.maximum(0,ns@light);color[:,:,:3]=np.clip(color[:,:,:3]*shade[:,:,None],0,255).astype('uint8');mask&=color[:,:,3]>127
  out[ymin:ymax+1,xmin:xmax+1][mask]=color[mask];current[mask]=z[mask]
 return Image.fromarray(out)
if __name__=='__main__':
 render(285,768).resize((256,256),Image.Resampling.LANCZOS).save(base/'epikblox-blank/public/assets/epikcola/icon.png')
