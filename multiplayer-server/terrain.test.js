import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import R from '@dimforge/rapier3d-compat';
import {Physics} from './physics.js';
import {terrainHeightAt,waterDepthAt,waterTriangles} from './terrain-shape.js';
await R.init();
const map=JSON.parse(await readFile(new URL('./maps/terrian-test.json',import.meta.url)));

test('visible terrain and collision heights agree throughout the map',()=>{
  const p=new Physics(R,map);
  try {
    for(let x=-114;x<116;x+=13)for(let z=-113;z<116;z+=17) {
      const hit=p.ray({x,y:100,z},{x:0,y:-1,z:0},150,null,c=>!!c.userData?.terrain);
      assert.ok(hit,`${x},${z} has a ground collider`);
      assert.ok(Math.abs(100-hit.timeOfImpact-terrainHeightAt(map.terrain,x,z))<.001);
    }
    assert.equal(waterDepthAt(map.terrain,999,999),0);
    for(const tri of waterTriangles(map.terrain)) {
      const x=tri.reduce((s,p)=>s+p[0],0)/3,z=tri.reduce((s,p)=>s+p[2],0)/3;
      assert.ok(waterDepthAt(map.terrain,x,z)>0,'water triangles stay inside the lake');
    }
  }finally{p.dispose();}
});

test('spawn is safe, hills can be climbed, and client/server physics agree',()=>{
  const server=new Physics(R,map),client=new Physics(R,map,{authoritative:false});
  try {
    const a=server.add('a'),b=client.add('a');
    for(let i=0;i<60;i++){server.step();client.step();}
    assert.ok(a.grounded);assert.ok(a.body.translation().y>10);
    for(const physics of [server,client])physics.place(physics.players.get('a'),[-52,terrainHeightAt(map.terrain,-52,4)+.1,4]);
    let maxY=0;
    for(let i=0;i<360;i++) {
      for(const physics of [server,client]){physics.input(physics.players.get('a'),{z:-1});physics.step();}
      maxY=Math.max(maxY,a.body.translation().y);
    }
    assert.ok(maxY>40,`hill climbed to ${maxY}`);
    assert.deepEqual(server.snapshot(a).p,client.snapshot(b).p);
  }finally{server.dispose();client.dispose();}
});

test('fall into the lake, float, and swim out onto the shore',()=>{
  const physics=new Physics(R,map);
  try {
    const a=physics.add('a',[24,25,24]);
    for(let i=0;i<240;i++)physics.step();
    assert.ok(Math.abs(a.body.translation().y-(map.terrain.waterLevel-3.2))<.1,JSON.stringify(a.body.translation()));
    assert.equal(a.swimming,true);assert.equal(a.grounded,false,'deep water uses buoyancy instead of standing');
    physics.input(a,{j:true});for(let i=0;i<90;i++)physics.step();
    assert.ok(a.body.translation().y>1.6,'jump raises swimmer in the water');
    physics.input(a,{x:-1});
    for(let i=0;i<420;i++)physics.step();
    const p=a.body.translation();
    assert.ok(p.x<-40,JSON.stringify(p));assert.ok(p.y>8,JSON.stringify(p));assert.ok(a.grounded);
    assert.ok(!physics.events.some(e=>e.name==='void'));
    assert.equal(a.swimming,false,'shore returns to normal movement');
  }finally{physics.dispose();}
});

test('client and server share physics and terrain geometry while keeping visual metadata',async()=>{
  for(const file of ['terrain-shape.js','physics.js']) {
    assert.equal(await readFile(new URL(file,import.meta.url),'utf8'),await readFile(new URL('../epikblox-blank/public/'+file,import.meta.url),'utf8'));
    assert.equal(await readFile(new URL(file,import.meta.url),'utf8'),await readFile(new URL('../client/runtime-snapshot/'+file,import.meta.url),'utf8'));
  }
  const visible=JSON.parse(await readFile(new URL('../epikblox-blank/public/maps/terrian-test.json',import.meta.url),'utf8'));
  for(const key of ['heights','columns','rows','cell','origin','bottom','waterLevel','materials'])assert.deepEqual(visible.terrain[key],map.terrain[key],key);
  assert.deepEqual(visible.parts,map.parts);assert.deepEqual(visible.spawns,map.spawns);
});
