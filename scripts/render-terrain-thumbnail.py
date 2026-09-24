"""Render the actual terrain triangles and original textures. No text overlays."""
from pathlib import Path
import json, subprocess
import numpy as np
from PIL import Image

root=Path(__file__).resolve().parents[1]
script="""
import {readFile} from 'node:fs/promises';
import {terrainFaces,waterTriangles} from './epikblox-blank/public/terrain-shape.js';
const m=JSON.parse(await readFile('./multiplayer-server/maps/terrian-test.json'));
console.log(JSON.stringify({faces:terrainFaces(m.terrain),water:waterTriangles(m.terrain)}));
"""
data=json.loads(subprocess.check_output(['node','--input-type=module','-e',script],cwd=root))
width,height=1000,625
camera=np.array([.50,.72,.85]);camera/=np.linalg.norm(camera)
right=np.cross([0,1,0],camera);right/=np.linalg.norm(right);up=np.cross(camera,right)
vertices=np.array([p for face in data['faces'] for p in face['points']])
projected=np.stack([vertices@right,-vertices@up],axis=1)
scale=min((width-40)/np.ptp(projected[:,0]),(height-35)/np.ptp(projected[:,1]))
offset=np.array([width/2,height/2])-(projected.min(axis=0)+projected.max(axis=0))/2*scale
yy=np.linspace(0,1,height)[:,None,None]
rgb=np.broadcast_to(np.array([105,166,215])*(1-yy)+np.array([201,228,243])*yy,(height,width,3)).copy()
depth=np.full((height,width),-np.inf)
textures={k:np.array(Image.open(root/'epikblox-blank/public/assets/terrain'/v).convert('RGB')) for k,v in {'grass':'grassTop.png','sand':'sandTop.png','rock':'graniteTop.png','side':'grassSide.png'}.items()}
light=np.array([-.5,1,.6]);light/=np.linalg.norm(light)

def draw(points,material):
 p=np.array(points,dtype=float);n=np.cross(p[1]-p[0],p[2]-p[0]);n/=max(1e-9,np.linalg.norm(n))
 if n@camera<=0:return
 xy=np.stack([p@right,-p@up],axis=1)*scale+offset;zs=p@camera
 a,b,c=xy;den=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1])
 if abs(den)<1e-8:return
 x0,y0=np.maximum(0,np.floor(xy.min(axis=0)).astype(int));x1,y1=np.minimum([width-1,height-1],np.ceil(xy.max(axis=0)).astype(int))
 if x1<x0 or y1<y0:return
 y,x=np.mgrid[y0:y1+1,x0:x1+1];x=x+.5;y=y+.5
 w0=((b[1]-c[1])*(x-c[0])+(c[0]-b[0])*(y-c[1]))/den;w1=((c[1]-a[1])*(x-c[0])+(a[0]-c[0])*(y-c[1]))/den
 w=np.stack([w0,w1,1-w0-w1],axis=-1);z=w@zs;current=depth[y0:y1+1,x0:x1+1];mask=(w.min(axis=-1)>=-1e-5)&(z>current)
 if not mask.any():return
 world=w@p;target=rgb[y0:y1+1,x0:x1+1]
 if material=='water':
  ripple=np.sin(world[:,:,0]*.65+world[:,:,2]*.2)*2+np.cos(world[:,:,2]*.8)*2
  color=target*.28+(np.array([37,134,187])+ripple[:,:,None])*.72
 else:
  texture=textures[material]
  u,v=((world[:,:,0]+world[:,:,2])/8,world[:,:,1]/16) if material=='side' else (-world[:,:,0]/16,-world[:,:,2]/16)
  ix=(u%1*texture.shape[1]).astype(int)%texture.shape[1];iy=((1-v)%1*texture.shape[0]).astype(int)%texture.shape[0]
  color=texture[iy,ix]*(.60+.40*max(0,n@light))
 target[mask]=color[mask];current[mask]=z[mask]

for face in data['faces']:draw(face['points'],face['material'])
for face in data['water']:draw(face,'water')
Image.fromarray(np.clip(rgb,0,255).astype('uint8')).resize((800,500),Image.Resampling.LANCZOS).save(root/'epikblox-blank/public/assets/places/terrian-test.png')
print('Rendered Terrian Test from the shared terrain geometry.')
