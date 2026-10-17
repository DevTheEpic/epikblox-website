import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as T from 'three';
import {loadAvatarGLB,renderAvatarSVG,textureClip} from '../src/avatar-svg.js';
import {encodePNG} from '../src/clothing-png.js';

const id='aaaaaaaa-bbbb-4ccc-addd-eeeeeeeeeeee';
// One square with a transparent PNG; no browser, GPU or external assets needed.
function accessory({alphaMode='MASK',image=true,textured=true,sampler=true,uri='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg=='}={}){
  const positions=new Float32Array([-1,-1,0,1,-1,0,1,1,0,-1,1,0]),uvs=new Float32Array([0,0,1,0,1,1,0,1]),indices=new Uint16Array([0,1,2,0,2,3]);
  const data=Buffer.concat([Buffer.from(positions.buffer),Buffer.from(uvs.buffer),Buffer.from(indices.buffer)]);
  const json={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0,TEXCOORD_0:1},indices:2,material:0}]}],buffers:[{byteLength:data.length}],bufferViews:[{buffer:0,byteOffset:0,byteLength:positions.byteLength},{buffer:0,byteOffset:positions.byteLength,byteLength:uvs.byteLength},{buffer:0,byteOffset:positions.byteLength+uvs.byteLength,byteLength:indices.byteLength}],accessors:[{bufferView:0,componentType:5126,count:4,type:'VEC3',min:[-1,-1,0],max:[1,1,0]},{bufferView:1,componentType:5126,count:4,type:'VEC2'},{bufferView:2,componentType:5123,count:6,type:'SCALAR'}],materials:[{alphaMode,alphaCutoff:.05,doubleSided:true,pbrMetallicRoughness:{baseColorTexture:{index:0}}}],textures:[{source:0,...(sampler?{sampler:0}:{})}],images:image?[{uri}]:[],...(sampler?{samplers:[{magFilter:9728,minFilter:9728,wrapS:10497,wrapT:33648}]}:{})};
  if(!textured)json.materials[0].pbrMetallicRoughness={baseColorFactor:[1,1,1,1]};
  const meta=Buffer.from(JSON.stringify(json)),padded=Buffer.concat([meta,Buffer.alloc((4-meta.length%4)%4,32)]),binary=Buffer.concat([data,Buffer.alloc((4-data.length%4)%4)]),header=Buffer.alloc(20),chunk=Buffer.alloc(8);
  header.writeUInt32LE(0x46546c67,0);header.writeUInt32LE(2,4);header.writeUInt32LE(28+padded.length+binary.length,8);header.writeUInt32LE(padded.length,12);header.writeUInt32LE(0x4e4f534a,16);chunk.writeUInt32LE(binary.length,0);chunk.writeUInt32LE(0x004e4942,4);
  return Buffer.concat([header,padded,chunk,binary]);
}
const env={ASSETS:{fetch:async request=>{assert.equal(new URL(request.url).pathname,'/src/Avatar-2008.glb');return new Response(await readFile(new URL('../src/Avatar-2008.glb',import.meta.url)));}}};
const render=bytes=>renderAvatarSVG({equippedItems:[id]},[{_id:id,name:'Fixture accessory',kind:'accessory',attach:'head',data:bytes.toString('base64')}],env,{catalog:'accessory'});
test('transparent accessory triangles do not paint white hitbox faces, while the gray avatar remains visible',async()=>{
  const cutout=await render(accessory()),opaque=await render(accessory({alphaMode:'OPAQUE'}));
  assert.ok(cutout.includes('data:image/png;base64,'));assert.match(cutout,/image-rendering:pixelated/);assert.match(cutout,/fill="#a3a3a3"/);
  assert.doesNotMatch(cutout,/<polygon[^>]+fill="#ffffff"/);assert.doesNotMatch(opaque,/<polygon[^>]+fill="#ffffff"/,'opaque textures also avoid white triangle underlays');
  const blended=await render(accessory({alphaMode:'BLEND'}));assert.doesNotMatch(blended,/<polygon[^>]+fill="#ffffff"/);
});
test('neighboring textured faces overlap their shared diagonal without growing thin triangles into spikes',()=>{
 const a=[{x:0,y:0},{x:20,y:0},{x:20,y:20}],b=[{x:0,y:0},{x:20,y:20},{x:0,y:20}],expandedA=textureClip(a),expandedB=textureClip(b);
 const inside=(p,polygon)=>polygon.every((v,i)=>{const next=polygon[(i+1)%polygon.length];return (next.x-v.x)*(p.y-v.y)-(next.y-v.y)*(p.x-v.x)>=0;});
 for(const point of [{x:10,y:9.9},{x:10,y:10.1}]){assert.ok(inside(point,expandedA));assert.ok(inside(point,expandedB));}
 for(const triangle of [a,b,[{x:0,y:0},{x:100,y:0},{x:100,y:.0001}]])textureClip(triangle).forEach(p=>assert.ok(triangle.some(v=>Math.hypot(p.x-v.x,p.y-v.y)<=.600001)));
 const thin=[{x:0,y:0},{x:100,y:0},{x:100,y:.01}],clip=textureClip(thin);
 for(const p of [{x:50,y:-.5},{x:50,y:.5}])assert(inside(p,clip),'Long thin faces retain padding across both sides');
});
test('body texture backgrounds retain skin without separate polygons exposing seams through clothing',async()=>{
 const svg=await renderAvatarSVG({},[],env,{catalog:'shirt'});
 assert.match(svg,/<rect width="1" height="1" fill="#a3a3a3"\/>/);
 assert.doesNotMatch(svg,/<polygon[^>]+fill="#a3a3a3"/);
 assert.match(svg,/<use href="#t/);
});
test('plain white accessory faces overlap their edges just like textured faces',async()=>{
 const solid=await render(accessory({textured:false,alphaMode:'OPAQUE'})),textured=await render(accessory({alphaMode:'OPAQUE'}));
 const white=[...solid.matchAll(/<polygon points="([^"]+)" fill="#ffffff"/g)].map(m=>m[1].split(' ').join('L'));
 assert.equal(white.length,2);
 for(const points of white)assert(textured.includes('M'+points+'Z'),'White faces must close the same subpixel gaps as their textured counterparts');
});
test('body face edges extend the complete clothing panel and sample inside its atlas pixels',async()=>{
 const data=Buffer.from(await encodePNG({width:585,height:559,pixels:new Uint8ClampedArray(585*559*4)})).toString('base64');
 const svg=await renderAvatarSVG({},[{kind:'shirt',data}],env,{catalog:'shirt'});
 assert(svg.includes(`transform="matrix(${1/127} 0 0 ${1/127} ${-231.5/127} ${-74.5/127})"`));
 assert.match(svg,/<rect x="-0\.0625" y="0" width="0\.0625" height="1"/);
 assert.match(svg,/<g id="t\d+"><use href="#t\d+-panel"/);
});
test('adjoining coplanar accessory triangles draw their texture once without a clipped internal diagonal',async()=>{
 const svg=await render(accessory());
 const id=svg.match(/<g id="([^"]+)"[^>]*><image href="data:image\/png;base64,[^"]+" width="1" height="1"/)?.[1];assert.ok(id);
 assert.equal((svg.match(new RegExp('<use href="#'+id+'" transform=','g'))||[]).length,1);
 assert.match(svg,/<clipPath[^>]+><path d="[^"]+Z M[^"]+Z" fill-rule="nonzero"/);
});
test('portraits embed each clothing bitmap once and reference it across the body panels',async()=>{
 const pixels=new Uint8ClampedArray(585*559*4);for(let i=0;i<pixels.length;i+=4)pixels.set([20,20,20,255],i);
 const data=Buffer.from(await encodePNG({width:585,height:559,pixels})).toString('base64');
 const svg=await renderAvatarSVG({},[{kind:'shirt',data},{kind:'pants',data}],env,{catalog:'shirt'});
 assert.equal((svg.match(/<image id="clothing-shirt"/g)||[]).length,1);assert.equal((svg.match(/<image id="clothing-pants"/g)||[]).length,1);
 assert((svg.match(/<use href="#clothing-shirt"/g)||[]).length>1);assert(svg.length<250000,'A dressed portrait with beveled clips must remain compact without repeating clothing files');
});
test('the server keeps embedded texture samplers and GLTF repeat defaults',async()=>{
  for(const sampler of [true,false]){
    const model=await loadAvatarGLB(accessory({sampler})),mesh=model.scene.children.find(part=>part.isMesh),map=mesh.material.map;
    assert.equal(map.wrapS,T.RepeatWrapping);assert.equal(map.wrapT,sampler?T.MirroredRepeatWrapping:T.RepeatWrapping);assert.equal(map.magFilter,sampler?T.NearestFilter:T.LinearFilter);assert.equal(map.flipY,false);assert.match(map.userData.svgURI,/^data:image\/png;base64,/);
  }
});
test('incomplete or unsupported accessory textures fail the catalog preview instead of returning a box or bare avatar',async()=>{
  await assert.rejects(render(accessory({image:false})),/fully load/);
  await assert.rejects(render(accessory({uri:'https://invalid.example/texture.png'})),/fully load/);
  await assert.rejects(render(Buffer.from('incomplete')),/fully load/);
});
