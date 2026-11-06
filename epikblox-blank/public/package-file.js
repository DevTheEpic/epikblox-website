import {inspectAccessoryFile} from './accessory-file.js';
export const PACKAGE_PARTS=Object.freeze(['head','torso','leftarm','rightarm','leftleg','rightleg']);
export const packagePartName=name=>String(name||'').toLowerCase().replace(/[^a-z]/g,'');
export function inspectPackageFile(bytes){
  if(bytes.length>2*1024*1024)throw Error('Character packages must be 2 MB or smaller.');
  const stats=inspectAccessoryFile(bytes),view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const json=JSON.parse(new TextDecoder().decode(bytes.subarray(20,20+view.getUint32(12,true))));
  const found=new Set();
  for(const node of json.nodes||[]){
    if(node.mesh===undefined)continue;const part=packagePartName(node.name);
    if(!PACKAGE_PARTS.includes(part)||found.has(part))throw Error('Use exactly six mesh nodes: Head, Torso, Left_Arm, Right_Arm, Left_Leg and Right_Leg.');
    if(node.skin!==undefined)throw Error('Export six unrigged body meshes; EpikBlox supplies the animation rig.');
    const mesh=json.meshes[node.mesh];if(!mesh||mesh.primitives?.length!==1)throw Error('Use one mesh section per body part.');
    if(mesh.primitives[0].targets)throw Error('Apply shape keys before exporting the package.');
    for(const value of [...(node.translation||[]),...(node.rotation||[]),...(node.scale||[]),...(node.matrix||[])])if(!Number.isFinite(value)||Math.abs(value)>10000)throw Error('Invalid body transform.');
    found.add(part);
  }
  if(found.size!==6||json.meshes.length!==6)throw Error('The package needs all six body parts.');
  return {...stats,parts:[...found]};
}
