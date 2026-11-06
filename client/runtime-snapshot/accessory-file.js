export function inspectAccessoryFile(bytes){
  const fail=message=>{throw new Error(message);};
  if(!(bytes instanceof Uint8Array)||bytes.length<28)fail('Upload a complete .glb model.');
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(view.getUint32(0,true)!==0x46546c67||view.getUint32(4,true)!==2||view.getUint32(8,true)!==bytes.length||view.getUint32(16,true)!==0x4e4f534a)fail('Upload a valid GLB 2.0 model.');
  const length=view.getUint32(12,true);if(length>bytes.length-20)fail('The model is incomplete.');
  let json;try{json=JSON.parse(new TextDecoder().decode(bytes.subarray(20,20+length)));}catch{fail('The model data could not be read.');}
  if(!json||!Array.isArray(json.meshes)||!json.meshes.length)fail('The model has no meshes.');
  for(const entry of [...(json.buffers||[]),...(json.images||[])])if(entry.uri&&!entry.uri.startsWith('data:'))fail('Embed all textures and buffers in the GLB before uploading.');
  if((json.extensionsRequired||[]).some(x=>['KHR_draco_mesh_compression','EXT_meshopt_compression'].includes(x)))fail('Export an uncompressed GLB so it works in every game.');
  let triangles=0,draws=0;
  for(const mesh of json.meshes)for(const p of mesh.primitives||[]){
    if(p.mode!==undefined&&p.mode!==4)fail('Use triangle meshes for accessories.');
    const count=json.accessors?.[p.indices??p.attributes?.POSITION]?.count;
    if(!Number.isSafeInteger(count)||count<3)fail('The model has invalid geometry.');
    triangles+=count/3;draws++;
  }
  if(triangles>25000||draws>32||(json.nodes?.length||0)>160)fail('Use at most 25,000 triangles, 32 mesh sections and 160 model nodes.');
  if(!draws||!Number.isFinite(triangles))fail('The model has invalid geometry.');
  return {triangles:Math.round(triangles),meshes:draws,textures:json.textures?.length||0,bytes:bytes.length};
}
