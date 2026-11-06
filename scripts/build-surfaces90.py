"""Convert official current-client DDS color/normal maps to the game atlas layout."""
from pathlib import Path
from PIL import Image
import math,json,hashlib
root=Path(__file__).resolve().parent.parent
source=root/'reference/surfaces90'
diffuse=Image.open(source/'plastic-diffuse.dds').convert('RGBA')
packed=Image.open(source/'plastic-normal.dds').convert('RGBA')
normal=Image.new('RGBA',packed.size)
for y in range(packed.height):
 for x in range(packed.width):
  r,g,b,a=packed.getpixel((x,y)); nx=a/127.5-1; ny=g/127.5-1
  nz=math.sqrt(max(0,1-nx*nx-ny*ny))
  normal.putpixel((x,y),(a,g,round((nz+1)*127.5),255))
# Original client bands have eight 64px rows; the game consumes four per band.
color=Image.new('RGBA',(128,1280)); normals=Image.new('RGBA',(128,1280),(128,128,255,255))
for target,start in [(0,0),(1,1024),(2,512),(4,1536)]:
 color.paste(diffuse.crop((0,start,128,start+256)),(0,target*256))
 normals.paste(normal.crop((0,start,128,start+256)),(0,target*256))
# The existing fourth (circle) surface is unrelated to studs/inlets.
old=Image.open(root/'reference/bodies89/surfaces-before89.png').convert('RGBA')
color.paste(old.crop((0,old.height*3//5,old.width,old.height*4//5)).resize((128,256)),(0,768))
# One fetch supplies matching color and normal maps; top half is color, bottom normal.
combined=Image.new('RGBA',(128,2560));combined.paste(color,(0,0));combined.paste(normals,(0,1280))
(root/'dist/img').mkdir(exist_ok=True)
combined.save(root/'dist/img/Surfaces-Roblox90.png')
for path in ['dist/thumbnail-textures/surfaces.png','epikblox-blank/public/thumbnail-textures/surfaces.png']: color.save(root/path)
(source/'PROVENANCE.json').write_text(json.dumps({'retrievedAt':'2026-10-27','clientVersion':'0.745.0.7451137','upload':'version-5a21b87bbc2641cf','source':'https://setup.rbxcdn.com/version-5a21b87bbc2641cf-content-textures3.zip','files':{p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in source.glob('*.dds')},'normalEncoding':'DXT5nm: X alpha, Y green, reconstruct positive Z; no procedural replacement shape.'},indent=2))
print('Converted current-client studs/inlets and matching normals: 128x2560')
