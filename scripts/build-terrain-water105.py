from pathlib import Path
import argparse,json,hashlib,urllib.request
from PIL import Image
import numpy as np
root=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser();parser.add_argument('--source',type=Path);args=parser.parse_args()
source=args.source or root/'reference/terrain105/water-originals';source.mkdir(parents=True,exist_ok=True)
records=json.loads((root/'reference/terrain105/sources.json').read_text());commit='e726dbd332409187f2f543418a6d6ff41b977352'
atlas=Image.new('RGB',(1290,1290))
for i in range(25):
 name=f'normal_{i+1:02}.dds';path='PlatformContent/pc/textures/water/'+name;record=next(x for x in records if x['path']==path);file=source/name
 if not file.exists():
  with urllib.request.urlopen('https://raw.githubusercontent.com/Intelinsidecom/roblox-master-2016/'+commit+'/'+path,timeout=90)as r:file.write_bytes(r.read())
 assert hashlib.sha256(file.read_bytes()).hexdigest()==record['sha256']
 raw=np.array(Image.open(file).convert('RGBA'));assert raw.shape==(256,256,4)
 x=raw[:,:,3].astype(np.float32)/127.5-1;y=raw[:,:,1].astype(np.float32)/127.5-1;z=np.sqrt(np.maximum(0,1-x*x-y*y))
 rgb=np.stack([raw[:,:,3],raw[:,:,1],np.rint((z+1)*127.5).astype(np.uint8)],axis=-1)
 tile=Image.fromarray(np.pad(rgb,((1,1),(1,1),(0,0)),mode='wrap'));atlas.paste(tile,((i%5)*258,(i//5)*258))
for folder in ['epikblox-blank/public','dist']:
 p=root/folder/'assets/terrain105/water.png';p.parent.mkdir(parents=True,exist_ok=True);atlas.save(p,compress_level=9)
print('Water frames packed at original resolution',atlas.size)
