import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import * as T from 'three';import {transform} from 'esbuild';
import {GRAPHICS_TIERS,graphicsProfile,shadowProfile,movementState} from '../epikblox-blank/public/graphics91.js?v=91';import {createBalancedRenderQuality} from '../epikblox-blank/public/gameplay-72.js';import {patchGraphics91} from '../src/graphics91.js';import {MOTION91} from '../scripts/animations91.mjs';import {parseGLB} from '../scripts/modern-r6-movement.mjs';import {loadAvatarGLB} from '../src/avatar-svg.js';
const read=p=>fs.readFile(new URL('../'+p,import.meta.url));
test('all ten levels honor relief/reflection boundaries and progressively expand shadows',()=>{
 let previous=0;for(const p of GRAPHICS_TIERS){assert.equal(p.studRelief,p.level>3);assert.equal(p.reflections,p.level>4);assert.ok(p.shadowHalf>previous);previous=p.shadowHalf;if(p.level<=5)assert.ok(p.shadowHalf<=32);const shadow=shadowProfile(p,2048);assert.ok(shadow.size<=2048);assert.equal(shadow.half,p.shadowHalf);assert.ok(shadow.far>0);}
 assert.equal(GRAPHICS_TIERS[9].sunRays,true);assert.equal(GRAPHICS_TIERS[9].shadowHalf,256);
});
test('changing quality immediately removes/restores surface normals and updates the live shadow camera callback',()=>{
 let ratio=1,updates=0;const renderer={capabilities:{maxTextureSize:4096},getPixelRatio:()=>ratio,setPixelRatio:v=>ratio=v,shadowMap:{}},quality=createBalancedRenderQuality(renderer,{surface:{devicePixelRatio:1,navigator:{}}});
 const scene=new T.Scene(),normal=new T.Texture(),m=new T.MeshPhongMaterial({normalMap:normal,shininess:35,specular:0x444444});m.userData.surfaceKind='studs';scene.add(new T.Mesh(new T.BoxGeometry(),m),new T.DirectionalLight());quality.bindScene(scene);quality.onProfileChange=()=>updates++;
 for(const level of [10,3,4,1,5,10]){quality.setMode(level);assert.equal(m.normalMap,level>3?normal:null);assert.equal(graphicsProfile(renderer).level,level);assert.equal(m.shininess,level>3?35:0);}
 assert.equal(updates,6);quality.dispose();
});
test('graphics adapter preserves valid client JS and gates water before its reflection pass',async()=>{
 const s=(await read('qa/native86/game85.js')).toString(),out=patchGraphics91(s);await transform(out);assert.equal(patchGraphics91(out),out);assert.ok(out.indexOf('if(!quality.reflections)')<out.indexOf('i=quality.reflectionFPS'));assert.ok(out.includes('__light91.render(N.profile)'));assert.throws(()=>patchGraphics91('unknown'),/signature changed/);
 assert.equal(movementState({state:'Walk',speed:8}),'Walk');assert.equal(movementState({state:'Walk',speed:16}),'Run');assert.equal(movementState({swimming:true,speed:0}),'SwimIdle');assert.equal(movementState({swimming:true,speed:5}),'Swim');
});
test('both new sets preserve geometry and tool clips, close their loops and animate every joint with finite poses',async()=>{
 for(const [rig,path]of [['r6','src/Avatar-2008.glb'],['r15','dist/assets/avatar/r15/Avatar-R15.glb']]){
  const before=await read('reference/animations91/'+rig+'-before.glb'),after=await read(path),a=parseGLB(before),b=parseGLB(after);for(const key of ['nodes','meshes','skins','materials'])assert.deepEqual(a.json[key],b.json[key]);assert.deepEqual(a.binary,b.binary.subarray(0,a.binary.length));for(const clip of a.json.animations.filter(c=>!MOTION91.includes(c.name)))assert.deepEqual(b.json.animations.find(c=>c.name===clip.name),clip);
  const g=await loadAvatarGLB(after),mix=new T.AnimationMixer(g.scene);for(const name of ['Idle','Walk','Run','Climb','Jump','Fall','Swim','SwimIdle']){const c=g.animations.find(c=>c.name===name);assert.ok(c);assert.ok(c.duration>0);const loop=!['Jump','Fall'].includes(name);for(const track of c.tracks){assert.ok([...track.values].every(Number.isFinite));const size=track.getValueSize();if(loop)for(let i=0;i<size;i++)assert.ok(Math.abs(track.values[i]-track.values[track.values.length-size+i])<1e-5);if(size===4)for(let i=0;i<track.values.length;i+=4)assert.ok(Math.abs(new T.Quaternion().fromArray(track.values,i).length()-1)<1e-5);}
   mix.stopAllAction();mix.clipAction(c).play();mix.update(c.duration*.37);g.scene.updateMatrixWorld(true);g.scene.traverse(m=>{if(m.isSkinnedMesh){m.skeleton.update();for(let i=0;i<m.geometry.attributes.position.count;i+=29){const v=m.getVertexPosition(i,new T.Vector3());assert.ok(v.toArray().every(Number.isFinite));assert.ok(v.length()<15);}}});
  }
 }
});
