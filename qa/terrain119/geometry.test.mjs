import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';
import {terrainChunks119,waterChunks119,terrainFields119,heightAt119,waveHeight119} from '../../client/terrain119-shape.js';
import {terrainHeightAt,iterateTerrainFaces,iterateWaterTriangles} from '../../client/runtime-snapshot/terrain-shape.js';
import {generateTerrain,generateTerrainJS} from '../../client/runtime-snapshot/procedural-terrain.js';
import {installCppCore} from '../../client/runtime-snapshot/native-core.js';
const map=JSON.parse(await fs.readFile('client/runtime-snapshot/maps/terrian-test.json')),t=map.terrain;
const pointKey=p=>p.map(v=>Math.round(v*1e5)).join(','),triKey=p=>p.map(pointKey).sort().join('|');
test('visible terrain triangles and collision surface remain identical',()=>{
 const old=[...iterateTerrainFaces(t)].map(f=>triKey(f.points)).sort(),current=[];
 for(const c of terrainChunks119(t,{chunkCells:7}))for(let i=0;i<c.index.length;i+=3)current.push(triKey([0,1,2].map(j=>Array.from(c.position.subarray(c.index[i+j]*3,c.index[i+j]*3+3)))));
 assert.deepEqual(current.sort(),old);
 for(let i=0;i<1000;i++){const x=t.origin[0]+((i*37.13)%(t.columns*t.cell)),z=t.origin[1]+((i*19.27)%(t.rows*t.cell));assert.equal(heightAt119(t,x,z),terrainHeightAt(t,x,z));}
});
test('normals and material weights match on every shared chunk vertex',()=>{
 const vertices=new Map();let duplicates=0,mixed=0;
 for(const c of terrainChunks119(t,{chunkCells:7}))if(c.top)for(let i=0;i<c.position.length;i+=3){
  const key=pointKey(Array.from(c.position.subarray(i,i+3))),n=Array.from(c.normal.subarray(i,i+3)),w=Array.from(c.terrainWeights.subarray(i,i+3));
  assert.ok(Math.abs(Math.hypot(...n)-1)<1e-6);assert.ok(n[1]>0);assert.ok(Math.abs(w.reduce((a,b)=>a+b)-1)<1e-6);
  if(w.filter(x=>x>0).length>1)mixed++;if(vertices.has(key)){assert.deepEqual([...n,...w],vertices.get(key));duplicates++;}else vertices.set(key,[...n,...w]);
 }assert.ok(duplicates>100);assert.ok(mixed>100);
});
test('water covers the same wet footprint without unmatched interior edges',()=>{
 const edges=new Map();let area=0,oldArea=0,shore=0;
 for(const tri of iterateWaterTriangles(t))oldArea+=Math.abs((tri[1][0]-tri[0][0])*(tri[2][2]-tri[0][2])-(tri[1][2]-tri[0][2])*(tri[2][0]-tri[0][0]))/2;
 for(const c of waterChunks119(t,{chunkCells:7}))for(let i=0;i<c.index.length;i+=3){
  const ids=Array.from(c.index.subarray(i,i+3)),p=ids.map(id=>[c.position[id*3],-c.position[id*3+1]]);
  area+=Math.abs((p[1][0]-p[0][0])*(p[2][1]-p[0][1])-(p[1][1]-p[0][1])*(p[2][0]-p[0][0]))/2;
  for(let j=0;j<3;j++){const a=p[j],b=p[(j+1)%3],key=[pointKey(a),pointKey(b)].sort().join('|');if(!edges.has(key))edges.set(key,{count:0,a,b,da:c.waterDepth[ids[j]],db:c.waterDepth[ids[(j+1)%3]]});edges.get(key).count++;}
 }
 assert.ok(Math.abs(area-oldArea)<.01);
 for(const {count,a,b,da,db}of edges.values()){
  assert.ok(count<=2);if(count===2)continue;
  const perimeter=(a[0]===b[0]&&(a[0]===t.origin[0]||a[0]===t.origin[0]+t.columns*t.cell))||(a[1]===b[1]&&(a[1]===t.origin[1]||a[1]===t.origin[1]+t.rows*t.cell));
  if(!perimeter){assert.ok(da<1e-5&&db<1e-5,JSON.stringify({a,b,da,db}));shore++;}
 }assert.ok(shore>10);
});
test('waves loop exactly and never lift shoreline vertices',()=>{
 for(let i=0;i<1000;i++){let x=i*.317,z=i*1.327,time=i*.077,depth=i%25;assert.ok(Math.abs(waveHeight119(x,z,time,depth)-waveHeight119(x,z,time+8,depth))<1e-12);assert.equal(waveHeight119(x,z,time,0),0);assert.ok(Math.abs(waveHeight119(x,z,time,depth))<=.27);}
});
test('all-dry, all-wet, fractional shores, and missing water stay valid',()=>{
 const flat={columns:3,rows:3,cell:4,origin:[-6,-6],bottom:-12,heights:Array(16).fill(-2),materials:Array(9).fill('grass'),waterLevel:0};
 assert.equal([...waterChunks119({...flat,waterLevel:undefined})].length,0);assert.equal([...waterChunks119({...flat,waterLevel:-4})].length,0);
 for(const chunks of [waterChunks119(flat,{chunkCells:1}),waterChunks119({...flat,heights:flat.heights.map((_,i)=>Math.sin(i)*3)},{chunkCells:1})])for(const c of chunks){assert.ok(c.index.length);assert.ok([...c.position,...c.waterDepth].every(Number.isFinite));assert.ok(Math.max(...c.index)<c.position.length/3);}
});
test('full 3000-stud player terrain has bounded indexed geometry',async()=>{
 installCppCore(await WebAssembly.compile(await fs.readFile('client/runtime-snapshot/native/epik-core.wasm')));
 const start=performance.now(),terrain=generateTerrain({version:2,size:3000,cell:4,seed:119}),generationMs=performance.now()-start;
 const begin=performance.now();let bytes=0,triangles=0,chunks=0,waterChunks=0;
 for(const c of terrainChunks119(terrain)){chunks++;bytes+=c.position.byteLength+c.normal.byteLength+c.terrainWeights.byteLength+c.index.byteLength;triangles+=c.index.length/3;}
 const terrainMs=performance.now()-begin,waterStart=performance.now();
 for(const c of waterChunks119(terrain)){waterChunks++;bytes+=c.position.byteLength+c.waterDepth.byteLength+c.index.byteLength;}
 const result={environment:'Node CPU geometry benchmark, not GPU or multiplayer',generationMs,terrainMs,waterMs:performance.now()-waterStart,bytes,chunks,waterChunks,triangles};
 assert.ok(bytes<80*1024*1024,JSON.stringify(result));assert.equal(triangles,750*750*2+750*8);assert.ok(chunks<=257);
 await fs.writeFile('qa/terrain119/full-map-benchmark.json',JSON.stringify(result,null,2));
});
