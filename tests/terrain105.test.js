import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {transform} from 'esbuild';
import {buildTerrain105,projection105,layer105,uv105} from '../epikblox-blank/public/terrain105-shape.js';
import {iterateTerrainFaces,terrainHeightAt} from '../epikblox-blank/public/terrain-shape.js';
import {patchTerrain105} from '../src/terrain105.js';
const map=JSON.parse(await fs.readFile(new URL('../dist/maps/terrian-test.json',import.meta.url),'utf8'));
test('new surface uses exactly the existing terrain triangles including the boundary walls',()=>{
 const old=[...iterateTerrainFaces(map.terrain)].flatMap(f=>f.points.flat()),next=buildTerrain105(map.terrain);
 assert.deepEqual(next.position,old);assert.ok(next.normal.every(Number.isFinite));
 const vertices=next.position.length/3;assert.equal(next.normal.length,vertices*3);
 for(let i=0;i<vertices;i++){const w=next.terrainWeights.slice(i*3,i*3+3);assert.equal(w.reduce((a,b)=>a+b),1);}
 for(const key of ['terrainUv0','terrainUv1','terrainUv2'])assert.equal(next[key].length,vertices*4);
});
test('revival projection and native tile scales distinguish tops, slopes and side walls',()=>{
 assert.equal(projection105([0,1,0]),8);assert.equal(projection105([1,0,0]),0);assert.equal(projection105([0,-1,0]),13);
 assert.equal(projection105([.6,.8,0]),9);assert.equal(layer105('grass',8).scale,1/16);assert.equal(layer105('grass',0).tile,1);
 assert.equal(layer105('sand',8).tile,3);assert.equal(layer105('rock',8).tile,5);
 assert.deepEqual(uv105([16,0,16],'grass',[0,1,0]).slice(0,2),[1,1]);
});
test('only Terrain Test render metadata changes; heights, material assignments, parts and spawn are preserved',async()=>{
 const before=JSON.parse(await fs.readFile(new URL('../qa/terrain105/map-before.json',import.meta.url),'utf8'));
 const actual=structuredClone(map);assert.equal(actual.terrain.renderProfile,'revival2016');delete actual.terrain.renderProfile;assert.deepEqual(actual,before);
 for(const [x,z]of [[-48,56],[0,0],[44,-28],[-80,-80],[90,50]])assert.equal(terrainHeightAt(map.terrain,x,z),terrainHeightAt(before.terrain,x,z));
});
test('bounded patch leaves the full prior client intact except the scoped terrain entry point',async()=>{
 const before=await fs.readFile(new URL('../qa/humanoid104/game104-live.js',import.meta.url),'utf8'),after=patchTerrain105(before);
 await transform(after);assert.equal(patchTerrain105(after),after);
 const restored=after.slice(after.indexOf('\n',after.indexOf('\n')+1)+1).replace('if(e.renderProfile==="revival2016")return __terrain105(s,e,t,{createWater:Gy,depthAt:br});','');
 assert.equal(restored,before);assert.throws(()=>patchTerrain105('unrecognized source'),/boundary changed/);
});
