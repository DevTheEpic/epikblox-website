"""Export the existing six rigidly skinned meshes, original rig and animation clips."""
from pathlib import Path
import json,struct,sys
root=Path(__file__).resolve().parent.parent
out=Path(sys.argv[1] if len(sys.argv)>1 else root/'native-desktop/build/renderer-assets')
b=(root/'native-desktop/assets/source/avatar.glb').read_bytes();n=struct.unpack_from('<I',b,12)[0];doc=json.loads(b[20:20+n]);blob=b[28+n:]
def accessor(i):
 a=doc['accessors'][i];v=doc['bufferViews'][a['bufferView']];fmt={5126:'f',5125:'I',5123:'H',5121:'B'}[a['componentType']];count={'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16,'SCALAR':1}[a['type']];size=struct.calcsize('<'+fmt*count);offset=v.get('byteOffset',0)+a.get('byteOffset',0);stride=v.get('byteStride',size)
 return [struct.unpack_from('<'+fmt*count,blob,offset+j*stride) for j in range(a['count'])]
meta=[];points=[];bindings=[]
for i,m in enumerate(doc['meshes']):
 node=next(n for n in doc['nodes'] if n.get('mesh')==i);skin=doc['skins'][node['skin']]
 for pi,p in enumerate(m['primitives']):
  a=p['attributes'];pos=accessor(a['POSITION']);norm=accessor(a['NORMAL']);uv=accessor(a['TEXCOORD_0']);indices=[v[0] for v in accessor(p['indices'])] if 'indices' in p else list(range(len(pos)));data=bytearray(b'EPT1'+struct.pack('<I',len(indices)))
  weights=set(accessor(a['WEIGHTS_0']));joints=set(accessor(a['JOINTS_0']));assert weights=={(1.,0.,0.,0.)} and len(joints)==1,'Avatar format needs a full skinning exporter'
  joint=next(iter(joints))[0];bindings.append({'node':skin['joints'][joint],'inverseBind':accessor(skin['inverseBindMatrices'])[joint]});points.extend(pos)
  for idx in indices:data+=struct.pack('<21f',*pos[idx],*norm[idx],*uv[idx],0,0,*([0]*11))
  name=f'avatar-{i}-{pi}.mesh';(out/name).write_bytes(data);meta.append({'file':name,'color':doc['materials'][p['material']]['pbrMetallicRoughness']['baseColorFactor']})
low=[min(p[i] for p in points) for i in range(3)];high=[max(p[i] for p in points) for i in range(3)];scale=6/(high[1]-low[1]);offset=[-(low[0]+high[0])/2*scale,-low[1]*scale,-(low[2]+high[2])/2*scale]
clips={}
for animation in doc['animations']:
 channels=[];duration=0
 for channel in animation['channels']:
  sampler=animation['samplers'][channel['sampler']];assert sampler.get('interpolation','LINEAR')=='LINEAR';times=[a[0] for a in accessor(sampler['input'])];duration=max(duration,max(times));channels.append({'node':channel['target']['node'],'path':channel['target']['path'],'times':times,'values':accessor(sampler['output'])})
 clips[animation['name']]={'duration':duration,'channels':channels}
(out/'avatar.json').write_text(json.dumps(meta));(out/'avatar-rig.json').write_text(json.dumps({'nodes':doc['nodes'][:9],'bindings':bindings,'scale':scale,'offset':offset,'clips':clips}))
