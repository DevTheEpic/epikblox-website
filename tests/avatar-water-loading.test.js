import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createBustusOverride} from '../epikblox-blank/public/bustus-override.js';

test('a slow or failed Water image cannot delay a player joining or make any body part invisible',async t=>{
 let rejectImage;t.mock.method(T.TextureLoader.prototype,'loadAsync',()=>new Promise((_,reject)=>{rejectImage=reject;}));
 t.mock.method(console,'warn',()=>{});
 const root=new T.Group(),parts={};
 for(const name of ['head','torso','leftarm','rightarm','leftleg','rightleg']){
  const part=new T.Mesh(new T.BoxGeometry(1,2,1),new T.MeshPhongMaterial({color:'#f5cd30'}));parts[name]=part;root.add(part);
 }
 const override=await createBustusOverride();
 const result=await Promise.race([override.apply(root,parts,'Kaynem12','water').then(()=>true),new Promise(resolve=>setImmediate(()=>resolve(false)))]);
 assert.equal(result,true,'An unavailable image must not hold up avatar creation');
 const visible=()=>{for(const part of Object.values(parts)){assert.equal(part.visible,true);assert.equal(part.material.opacity,1);assert.equal(part.material.transparent,false);assert.equal(part.material.color.getHexString(),'f5cd30');assert(part.material.normalMap);}};
 visible();rejectImage(Error('Offline texture fixture'));await new Promise(resolve=>setImmediate(resolve));visible();
 override.restore(root);for(const part of Object.values(parts)){part.geometry.dispose();part.material.dispose();}
});
