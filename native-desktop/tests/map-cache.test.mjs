import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {cacheTerrain,serializeMap} from '../simulation/map-cache.mjs';
import {buildTerrain105} from '../../client/runtime-snapshot/terrain105-shape.js';
test('community heightfields serialize as arrays, not numeric-key objects',()=>{const map={terrain:{heights:new Float32Array([1,2,3])}};assert.deepEqual(JSON.parse(serializeMap(map)).terrain.heights,[1,2,3]);});
test('tiled terrain preserves all original triangles and normals without internal walls',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'epik-cache-test-'));try{
  const t={columns:6,rows:5,cell:4,origin:[-12,-10],bottom:-24,heights:Array.from({length:42},(_,i)=>(i%7)*2+Math.floor(i/7)),materials:Array.from({length:30},(_,i)=>['grass','rock','sand'][i%3])};
  const full=buildTerrain105(t),chunks=await cacheTerrain(t,root,'session',3),vertices=[];
  for(const c of chunks){const b=await fs.readFile(path.join(root,c.file));assert.equal(b.toString('utf8',0,4),'EPT1');const n=b.readUInt32LE(4);assert.equal(b.length,8+n*84);for(let i=0;i<n;i++){const v=[];for(let k=0;k<6;k++)v.push(b.readFloatLE(8+i*84+k*4)+(k<3?c.center[k]:0));vertices.push(v.map(n=>n.toFixed(4)).join(','));}}
  const expected=[];for(let i=0;i<full.position.length/3;i++)expected.push([...full.position.slice(i*3,i*3+3),...full.normal.slice(i*3,i*3+3)].map(n=>n.toFixed(4)).join(','));
  assert.equal(vertices.length,expected.length);assert.deepEqual(vertices.sort(),expected.sort());
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
