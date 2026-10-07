"""Build a seamless star atlas in the same four-by-three cross as Plain Sky."""
from pathlib import Path
import math,random
import numpy as np
from PIL import Image,ImageDraw
root=Path(__file__).resolve().parent.parent
size=512;randomizer=random.Random(20261007)
panels=[]
for face in range(6):
 v,u=np.mgrid[0:size,0:size];u=(u+.5)*2/size-1;v=(v+.5)*2/size-1
 direction_y=(np.ones_like(v)*(1 if face==2 else -1) if face in [2,3] else -v)/np.sqrt(1+u*u+v*v)
 horizon=(1-np.abs(direction_y))**4
 pixels=np.stack([3+4*horizon,7+7*horizon,16+10*horizon],axis=-1).astype('uint8')
 im=Image.fromarray(pixels)
 panels.append(im)
for _ in range(2800):
 y=randomizer.uniform(-1,1);angle=randomizer.uniform(0,2*math.pi);r=math.sqrt(1-y*y);x=r*math.cos(angle);z=r*math.sin(angle);a=max(abs(x),abs(y),abs(z))
 if a==abs(x):face=0 if x>0 else 1;u=-z/a if x>0 else z/a;v=-y/a
 elif a==abs(y):face=2 if y>0 else 3;u=x/a;v=z/a if y>0 else -z/a
 else:face=4 if z>0 else 5;u=x/a if z>0 else -x/a;v=-y/a
 px=(u+1)*size/2;py=(v+1)*size/2;brightness=randomizer.randrange(85,245);radius=.45 if brightness<210 else .9
 draw=ImageDraw.Draw(panels[face]);draw.ellipse((px-radius,py-radius,px+radius,py+radius),fill=(brightness,brightness,min(255,brightness+16)))
atlas=Image.new('RGB',(size*4,size*3),(0,0,0))
for image,(column,row) in zip(panels,[(3,1),(1,1),(2,0),(2,2),(2,1),(0,1)]):atlas.paste(image,(column*size,row*size))
destination=root/'epikblox-blank/public/textures/sky/night-cross.png';destination.parent.mkdir(parents=True,exist_ok=True);atlas.save(destination,optimize=True)
print(destination)
