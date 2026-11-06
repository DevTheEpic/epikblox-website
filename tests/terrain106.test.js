import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {buildTerrain105} from '../epikblox-blank/public/terrain105-shape.js';
import {iterateTerrainFaces,terrainHeightAt,waterDepthAt} from '../epikblox-blank/public/terrain-shape.js';
import {WATER106,waterDisplacement106,isUnderwater106} from '../epikblox-blank/public/terrain-water106-config.js';
import {handleGameplayLab97} from '../src/gameplay-lab97.js';
import {terrainMap106} from '../src/terrain-lab106.js';
import {patchTerrain106} from '../src/terrain106.js';
const t=terrainMap106.terrain;
test('smooth checkpoint render and collision triangles match, including its flat spawn area',()=>{
 assert.equal(t.shapeRevision,106);assert.equal(t.cell,2);assert.ok(t.heights.filter(h=>h%4!==0).length>t.heights.length*.75);
 assert.deepEqual(buildTerrain105(t).position,[...iterateTerrainFaces(t)].flatMap(f=>f.points.flat()));assert.ok(waterDepthAt(t,28,22)>12);
 const [x,y,z]=terrainMap106.spawns[0];assert.ok(y>terrainHeightAt(t,x,z));for(const dx of [-4,0,4])for(const dz of [-4,0,4])assert.equal(terrainHeightAt(t,x+dx,z+dz),terrainHeightAt(t,x,z));
});
test('featured server map remains unchanged until matching server collisions can deploy',async()=>{
 const before=JSON.parse(await fs.readFile(new URL('../qa/terrain105/map-before.json',import.meta.url),'utf8')),live=JSON.parse(await fs.readFile(new URL('../dist/maps/terrian-test.json',import.meta.url),'utf8'));delete live.terrain.renderProfile;assert.deepEqual(live,before);assert.notDeepEqual(t.heights,live.terrain.heights);
});
test('waves move, remain bounded and fade at shore',()=>{
 for(let time=0;time<15;time+=.1){assert.equal(Math.abs(waterDisplacement106(20,30,time,0)),0);assert.ok(Math.abs(waterDisplacement106(20,30,time,10))<=2*WATER106.height);}
 assert.notEqual(waterDisplacement106(28,22,0,12),waterDisplacement106(28,22,1,12));
});
test('underwater detection follows the waves and does not chatter at the boundary',()=>{
 const x=28,z=22,time=2,depth=12,surface=t.waterLevel+.025+waterDisplacement106(x,z,time,depth);
 assert.equal(isUnderwater106({x,y:surface-.5,z},t,time,depth),true);assert.equal(isUnderwater106({x,y:surface+.5,z},t,time,depth,true),false);
 assert.equal(isUnderwater106({x,y:surface,z},t,time,depth,false),false);assert.equal(isUnderwater106({x,y:surface,z},t,time,depth,true),true);assert.equal(isUnderwater106({x,y:-100,z},t,time,0,true),false);
});
test('checkpoint requires owner authentication and adapter preserves the rest of the client',async()=>{
 for(const suffix of ['/terrain106','/terrain106/session']){const req=new Request('https://epik.test/api/gameplay-lab97'+suffix);assert.equal((await handleGameplayLab97(req,{},async()=>null)).status,401);assert.equal((await handleGameplayLab97(req,{},async()=>({playerId:5,username:'other'}))).status,403);const r=await handleGameplayLab97(req,{},async()=>({playerId:4,username:'Bustus',data:{}}));assert.equal(r.status,200);assert.match(r.headers.get('cache-control'),/private, no-store/);}
 const before=await fs.readFile(new URL('../qa/terrain105/game105-live.js',import.meta.url),'utf8'),after=patchTerrain106(before);assert.equal(patchTerrain106(after),after);assert.equal(after.replace('import {addRevivalTerrain106 as __terrain105} from "/terrain106.js?v=106";','import {addRevivalTerrain105 as __terrain105} from "/terrain105.js?v=105";'),before);
});
