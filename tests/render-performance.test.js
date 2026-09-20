import test from 'node:test';
import assert from 'node:assert/strict';
import {createMapVisibility} from '../epikblox-blank/public/map-visibility.js';
import {createRenderQuality} from '../epikblox-blank/public/render-quality.js';
import {createWorldColors} from '../epikblox-blank/public/world-colors.js';
import * as T from '../multiplayer-server/node_modules/three/build/three.module.js';
const part=(p,s,alpha=1,q=[0,0,0,1])=>({p,s,q,shape:1,solid:true,alpha});
test('only fully occluded cells are hidden; camera motion and destroyed walls reveal them',()=>{
 const parts=[part([0,0,12],[40,40,2]),part([0,0,32],[2,2,2]),part([70,0,32],[2,2,2])],visible=new Map();
 const v=createMapVisibility({parts},(id,on)=>visible.set(id,on));v.update({x:0,y:0,z:0});
 assert.equal(visible.get(1),false);assert.notEqual(visible.get(0),false);assert.notEqual(visible.get(2),false);
 v.update({x:45,y:0,z:26});assert.equal(visible.get(1),true);
 v.update({x:0,y:0,z:0});assert.equal(visible.get(1),false);
 v.invalidate(0);v.update({x:0,y:0,z:0});assert.equal(visible.get(1),true);
 v.reset();v.update({x:0,y:0,z:0});assert.equal(visible.get(1),false);
});
test('transparent walls, partially exposed parts and moving parts remain visible',()=>{
 for(const wall of [part([0,0,12],[40,40,2],.4),part([0,0,12],[10,40,2])]){
  const visible=new Map(),v=createMapVisibility({parts:[wall,part([5,0,32],[20,2,2])]},(id,on)=>visible.set(id,on));v.update({x:0,y:0,z:0});assert.notEqual(visible.get(1),false);
 }
 const visible=new Map(),v=createMapVisibility({parts:[part([0,0,12],[40,40,2]),part([0,0,32],[2,2,2])]},(id,on)=>visible.set(id,on));v.invalidate(1);v.update({x:0,y:0,z:0});assert.notEqual(visible.get(1),false);
});
test('adaptive resolution backs off under sustained load and stays bounded',()=>{
 const changes=[],q=createRenderQuality({setPixelRatio:value=>changes.push(value)});
 assert.equal(changes[0],1);
 for(let i=0;i<1800;i++)q.sample(1/25);assert.equal(q.scale,.8);assert(changes.length<8);
 for(let i=0;i<6000;i++)q.sample(1/60);assert.equal(q.scale,1);
});
test('material configuration handles added nested meshes and replacement materials without rescanning the scene',()=>{
 const scene=new T.Scene(),update=createWorldColors();update(scene);
 const group=new T.Group(),mesh=new T.Mesh(new T.BoxGeometry(),new T.MeshPhongMaterial());group.add(mesh);scene.add(group);
 assert.match(mesh.material.customProgramCacheKey(),/epik-world-colors/);
 const version=mesh.material.version;scene.traverse=()=>{throw new Error('No repeated scene scan');};update(scene);assert.equal(mesh.material.version,version);
 mesh.material=new T.MeshPhongMaterial();mesh.onBeforeRender();assert.match(mesh.material.customProgramCacheKey(),/epik-world-colors/);
});
