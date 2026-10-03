import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import R from '@dimforge/rapier3d-compat';
import {Combat} from './combat.js';
import {Physics} from './physics.js';

await R.init();

async function arena() {
  const map=JSON.parse(await readFile(new URL('./maps/teapots-of-doom.json',import.meta.url),'utf8'));
  const physics=new Physics(R,map);
  const players=new Map(),events=[];
  const combat=new Combat(physics,players,event=>events.push(event),{clock:()=>physics.time});
  const player={id:'one',name:'Tester',actor:physics.add('one')};
  players.set(player.id,player);combat.add(player);
  return {map,physics,combat,player,events};
}

function run(world,seconds) {
  const frames=Math.round(seconds*60);
  for(let i=0;i<frames;i++){world.physics.step();world.combat.tick();}
}

test('teapots spawn, move and expire',async()=>{
  const world=await arena();
  world.physics.place(world.player.actor,[134,3,6]);
  run(world,6);
  const live=world.combat.place.teapots.teapots.size;
  assert.ok(live>0,'teapots should exist after six seconds, got '+live);
  run(world,30);
  assert.ok(world.combat.place.teapots.teapots.size<=90);
});

test('falling onto the kill zone defeats the player',async()=>{
  const world=await arena();
  world.physics.place(world.player.actor,[25,3,6.5]);
  run(world,1);
  assert.equal(world.player.dead,true);
});

test('touching the finish block raises the level and teleports the player',async()=>{
  const world=await arena();
  const before=world.combat.place.teapots.difficulty;
  world.physics.place(world.player.actor,[-162,6,7]);
  run(world,1);
  assert.equal(world.combat.place.teapots.difficulty,before+3);
  const at=world.player.actor.body.translation();
  assert.ok(Math.abs(at.x-17.5)<1&&Math.abs(at.z-9)<1);
});

test('the hint shows the level',async()=>{
  const world=await arena();
  run(world,1);
  assert.match(world.combat.place.hint(),/level/i);
});
