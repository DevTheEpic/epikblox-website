import {partProperties,sceneProperties} from './studio-world.js';
import {cleanClassicScene, cleanClassicRefs, publicClassicScene} from './classic-scene.js';
import {cleanPlaceScripts} from './place-scripts.js';
import {cleanTerrainSpec} from '../epikblox-blank/public/procedural-terrain.js';
import {MAX_PARTS,PART_LIMIT_ERROR} from './part-limits.js';
export {MAX_PARTS} from './part-limits.js';
export const MAX_BUILD_BYTES = 5500000;
export const snap = (value, step = 1) => Math.round(value / step) * step;
const vector = (value, count, min, max) => Array.isArray(value) && value.length === count && value.every(n => typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max);
const fail = message => { throw new Error(message); };
export function cleanBuildName(name) {
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 60) fail('Use a game name between 1 and 60 characters.');
  return name.trim().toWellFormed();
}
export function newBuildWorld() {
  return {version:1,spawn:[0,.55,0],parts:[
    {id:'baseplate',name:'Baseplate',p:[0,-.5,0],q:[0,0,0,1],s:[128,1,128],shape:1,color:'#73777c',surface:'studs',locked:false},
    {id:'spawn',name:'Spawn',p:[0,.25,0],q:[0,0,0,1],s:[6,.5,6],shape:1,color:'#a3a2a5',surface:'studs',locked:true}
  ]};
}
export function cleanBuildPart(part,ids=new Set(),classic=false) {
    if(!part || typeof part.id!=='string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(part.id) || ids.has(part.id)) fail('Invalid or duplicate brick ID.');
    ids.add(part.id);
    if(!vector(part.p,3,classic?-99999:-2048,classic?99999:2048)||!vector(part.s,3,classic?Number.MIN_VALUE:.25,classic?2048:256)) fail('Brick position or size is outside the supported range.');
    const rotationLimit=classic?1.01:1;
    if(!vector(part.q,4,-rotationLimit,rotationLimit)) fail('Invalid brick rotation.');
    const length=Math.hypot(...part.q);
    if(length<.99||length>1.01)fail('Invalid brick rotation.');
    if(![0,1,3].includes(part.shape)||!/^#[0-9a-f]{6}$/i.test(part.color)||!['studs','smooth'].includes(part.surface)) fail('Invalid brick appearance.');
    return {id:part.id,name:typeof part.name==='string'?part.name.slice(0,60).toWellFormed():'Brick',p:classic?part.p:part.p.map(n=>+n.toFixed(4)),s:classic?part.s:part.s.map(n=>+n.toFixed(4)),q:part.q.map(n=>n/length),shape:part.shape,color:part.color.toLowerCase(),surface:part.surface,locked:part.id==='spawn',...partProperties(part,classic)};
}

export function cleanBuildWorld(value) {
  if (!value || value.version !== 1 || !Array.isArray(value.parts)) fail('Invalid game format or missing parts list.');
  if (value.parts.length > MAX_PARTS) fail(PART_LIMIT_ERROR);
  const classic=Object.hasOwn(value,"classicPlace");
  if (!vector(value.spawn,3,classic?-100000:-2048,classic?100000:2048)) fail('Invalid spawn position.');
  const ids=new Set();
  const parts=value.parts.map(part=>cleanBuildPart(part,ids,classic));
  const terrain=cleanTerrainSpec(value.terrain);
  const scripts=cleanPlaceScripts(value.scripts,parts);
  const native={};
  if (Object.hasOwn(value, "classicPlace")) {
    native.classicPlace=cleanClassicScene(value.classicPlace);
    native.classicPartRefs=cleanClassicRefs(value.classicPartRefs,native.classicPlace,parts.length);
  }
  return {version:1,spawn:[...value.spawn],parts,...native,...(terrain?{terrain}:{}),...(scripts.length?{scripts}:{}),...sceneProperties(value,parts,scripts)};
}


// Publish only the player-facing part of a place. The canonical editor document
// can also contain trusted server-side behavior.
export function publicBuildWorld(value) {
  return redactBuildWorld(cleanBuildWorld(value));
}

export function redactBuildWorld(value) {
  const {scripts = [], ...world} = value;
  if (world.classicPlace) world.classicPlace=publicClassicScene(world.classicPlace);
  const client = scripts.filter(script => script.context === 'client');
  return client.length ? {...world,scripts:client} : world;
}

// Both the editor and published places feed the same map format to the game engine.
export function buildWorldToMap(value,{name='My game',gameId='build'}={}){
 const world=cleanBuildWorld(value);
 const scene=world.classicPlace?{classicPlace:publicClassicScene(world.classicPlace),classicPartRefs:world.classicPartRefs}:{};
 for(const key of ['models','lighting','sounds'])if(world[key])scene[key]=world[key];
 if(world.parts.some(p=>p.anchored===false))scene.studioDynamics=true;
 return {...scene,version:3,name,gameId,tools:world.starterTools??[1,2,3,4],spawns:[world.spawn],...(world.terrain?{terrainSpec:world.terrain}:{}),parts:world.parts.map(part=>({solid:true,anchored:true,alpha:1,...part,surfaces:[0,0,part.surface==='studs'?3:0,part.surface==='studs'?4:0,0,0]}))};
}
