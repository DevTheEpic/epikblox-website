import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {cleanClassicScene, publicClassicScene} from '../src/classic-scene.js';
import {verifyClassicImages} from '../src/classic-png.js';
import {buildWorldToMap, cleanBuildWorld} from '../src/build-model.js';

const png='iVBORw0KGgoAAAANSUhEUgAAABMAAAALCAYAAACd1bY6AAAAJ0lEQVR4nGNkYKhn4GVg4KAGZmEQZ+BgYKAOZhk1jGM0zDiGVtIAAPOHCPl8qjxyAAAAAElFTkSuQmCC';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const key=digest(Buffer.from(png,'base64'));
const scene=()=>({version:1,objects:[
  {id:'W',class:'Workspace',parent:null,properties:[]},
  {id:'M',class:'Model',parent:'W',properties:[['string','Name','Rig']]},
  {id:'A',class:'Part',parent:'M',properties:[]},
  {id:'B',class:'Part',parent:'M',properties:[]},
  {id:'J',class:'Snap',parent:'A',properties:[['Ref','Part0','A'],['Ref','Part1','B']]},
  {id:'D',class:'Decal',parent:'B',properties:[['Content','Texture',{png:key}],['token','Face',5]]},
  {id:'H',class:'Humanoid',parent:'M',properties:[['float','Health',87]]},
  {id:'S',class:'Script',parent:'M',properties:[['string','Source','print("private server")']]},
  {id:'L',class:'LocalScript',parent:'M',properties:[['string','Source','print("client")']]}
],images:{[key]:png}});

test('native scene preserves references and original transparent PNG while keeping server source private',async()=>{
  const original=scene();
  assert.deepEqual(cleanClassicScene(original),original);
  await verifyClassicImages(original.images);
  const pub=publicClassicScene(original);
  assert.equal(pub.images[key],png);
  assert.deepEqual(pub.objects.find(o=>o.id==='J').properties,original.objects.find(o=>o.id==='J').properties);
  assert.deepEqual(pub.objects.find(o=>o.id==='S').properties,[['bool','Disabled',true]]);
  const world={version:1,spawn:[0,1,0],parts:[],classicPartRefs:[],classicPlace:original};
  assert.equal(cleanBuildWorld(world).classicPlace.objects.find(o=>o.id==='H').properties[0][2],87);
  assert.ok(!JSON.stringify(buildWorldToMap(world)).includes('private server'));
  assert.ok(JSON.stringify(buildWorldToMap(world)).includes('print(\\"client\\")'));
});

test('broken joint endpoints, unsupported classes, local files, size and corrupt image data are rejected',async()=>{
  const bad=scene();bad.objects[4].properties[0][2]='H';assert.throws(()=>cleanClassicScene(bad),/must reference a Part/);
  bad.objects[4].properties[0][2]='missing';assert.throws(()=>cleanClassicScene(bad),/missing object/);
  const other=scene();other.objects[8].class='Unimplemented';assert.throws(()=>cleanClassicScene(other),/Unsupported/);
  const local=scene();local.objects[5].properties[0][2]={url:'file:///private.png'};assert.throws(()=>cleanClassicScene(local),/Unsupported content/);
  const oversized=scene();oversized.images[key]='A'.repeat(700000);assert.throws(()=>cleanClassicScene(oversized),/oversized/);
  const broken=Buffer.from(png,'base64');broken[50]^=1;
  await assert.rejects(verifyClassicImages({[key]:broken.toString('base64')}),/reference/);
  await assert.rejects(verifyClassicImages({[digest(broken)]:broken.toString('base64')}),/Checksum/);
});

test('classic uploads accept rounded unit rotations and diagnose malformed rotations',()=>{
  const original=scene();
  const part={id:'A',name:'Stairs',p:[0,0,0],s:[4,1,4],q:[0,0,0,1.000001937498123],shape:1,color:'#a3a2a4',surface:'smooth'};
  const world={version:1,spawn:[0,1,0],parts:[part],classicPartRefs:['A'],classicPlace:original};
  assert.deepEqual(cleanBuildWorld(world).parts[0].q,[0,0,0,1]);
  assert.deepEqual(cleanBuildWorld(world).classicPlace,original);
  for(const q of [[0,0,0,2],[0,0,0,0],[1,1,0,0],[0,0,0]]){
    assert.throws(()=>cleanBuildWorld({...world,parts:[{...part,q}]}),/Invalid brick rotation/);
  }
});
