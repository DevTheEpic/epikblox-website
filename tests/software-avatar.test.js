import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createSoftwareAvatarRenderer} from '../epikblox-blank/public/software-avatar.js';

test('opaque and cutout textures cover adjoining triangles without repainting skin along their shared edge',()=>{
 const previous=globalThis.document,calls=[];
 const context={setTransform(){},clearRect(){},beginPath(){},moveTo(){},lineTo(){},closePath(){},save(){},restore(){},clip(){},transform(...values){assert(values.every(Number.isFinite));},fill(){calls.push('color');},drawImage(){calls.push('texture');}};
 globalThis.document={createElement:()=>({getContext:()=>context})};
 try{
  const renderer=createSoftwareAvatarRenderer(),scene=new T.Scene(),camera=new T.OrthographicCamera(-2,2,2,-2,.1,100);camera.position.z=5;
  const material=new T.MeshBasicMaterial({color:'#ffff00',map:new T.Texture({width:256,height:256})}),part=new T.Mesh(new T.PlaneGeometry(2,2),material);scene.add(part);
  for(const transparent of [false,true]){
   material.transparent=transparent;calls.length=0;renderer.render(scene,camera);
   assert.deepEqual(calls,['texture','texture'],'An opaque shirt or accessory must not have yellow or white triangle underlays');
  }
  material.map=null;calls.length=0;renderer.render(scene,camera);assert.deepEqual(calls,['color','color'],'Untextured parts still draw their selected color');
  part.geometry.dispose();material.dispose();renderer.dispose();
 }finally{globalThis.document=previous;}
});
