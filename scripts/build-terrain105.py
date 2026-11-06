from pathlib import Path
import argparse,json,hashlib,urllib.request
from PIL import Image
import numpy as np
root=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser();parser.add_argument('--source',type=Path);args=parser.parse_args()
source=args.source or root/'reference/terrain105/originals';source.mkdir(parents=True,exist_ok=True)
records=json.loads((root/'reference/terrain105/sources.json').read_text())
commit='e726dbd332409187f2f543418a6d6ff41b977352';layers=[0,1,2,7,8,10]
out=root/'epikblox-blank/public/assets/terrain105';out.mkdir(parents=True,exist_ok=True)
for name in ['diffuse','normal','specular']:
 path='PlatformContent/pc/terrain/'+name+'.dds';record=next(x for x in records if x['path']==path);file=source/(name+'.dds')
 if not file.exists():
  with urllib.request.urlopen('https://raw.githubusercontent.com/Intelinsidecom/roblox-master-2016/'+commit+'/'+path,timeout=120)as response:file.write_bytes(response.read())
 data=file.read_bytes();assert hashlib.sha256(data).hexdigest()==record['sha256']
 image=Image.open(file).convert('RGBA');assert image.size==(4096,4096)
 atlas=Image.new('RGBA',(2046,1364))
 for target,layer in enumerate(layers):
  x,y=(layer%6)*682,(layer//6)*682
  atlas.paste(image.crop((x,y,x+682,y+682)),((target%3)*682,(target//3)*682))
 if name=='normal':
  raw=np.array(atlas);x=raw[:,:,3].astype(np.float32)/127.5-1;y=raw[:,:,1].astype(np.float32)/127.5-1
  z=np.sqrt(np.maximum(0,1-x*x-y*y));rgb=np.stack([raw[:,:,3],raw[:,:,1],np.rint((z+1)*127.5).astype(np.uint8)],axis=-1)
  atlas=Image.fromarray(rgb)
 else:atlas=atlas.convert('RGB')
 atlas.save(out/(name+'.png'),compress_level=9)
 dest=root/'dist/assets/terrain105'/f'{name}.png';dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes((out/(name+'.png')).read_bytes())
 print(name,atlas.size,dest.stat().st_size)
(root/'reference/terrain105/atlas.json').write_text(json.dumps({'commit':commit,'sourceTiles':layers,'tileSize':512,'borderSize':85,'atlasSize':[2046,1364],'nativeTiling':{'grassTop':.25/4,'grassSide':.2/4,'grassBottom':.45/4,'sand':.25/4,'rock':.55/4},'normalConversion':'DXT5nm alpha/green, reconstruct blue as sqrt(max(0,1-x*x-y*y))','pixelResampling':False},indent=2)+'\n')
