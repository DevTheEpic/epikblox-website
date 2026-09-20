import assert from 'node:assert/strict';
import {readFile,access} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Physics} from './build/web-source/physics.js';
import {Combat} from './build/web-source/combat.js';
import {GAMES} from './build/web-source/game-definitions.js';
const root=path.dirname(fileURLToPath(import.meta.url));
const deps=process.env.EPIK_WEB_DEPS||path.join(root,'node_modules');
const require=createRequire(path.join(deps,'../package.json'));
const R=require('@dimforge/rapier3d-compat');
await R.init();
// Any accidental HTTP dependency is an immediate failure during local gameplay.
globalThis.fetch=()=>{throw new Error('Offline simulation attempted a network request.');};
const www=path.join(root,'build/offline-assets/www');
const source=await readFile(path.join(root,'build/web-source/game.js'),'utf8');
assert(!source.includes('new WebSocket'));
assert(!source.includes('/api/'));
assert(source.includes('combat.tick()'));
assert(source.includes('paused'));
const meta=JSON.parse(await readFile(path.join(root,'build/bundle-meta.json')));
for(const output of Object.values(meta.outputs))assert.equal(output.imports.length,0);
for(const asset of ['/src/Avatar-2008.glb','/src/Face.webp','/src/Logo.png','/src/Plain Sky.png',
  '/img/Surfaces.png','/img/TouchControlsSheet.png','/assets/2008/rocketlauncher.glb',
  '/assets/2008/sword.glb','/assets/2008/slingshot.glb','/assets/2008/superball.json',
  '/font.ttf','/offline-game.js','/play.html','/licenses.html'])await access(www+asset);
const sounds=JSON.parse(await readFile(www+'/src/sounds.json'));
for(const asset of Object.values(sounds))await access(www+asset);
for(const [id,game] of Object.entries(GAMES)){
  const map=JSON.parse(await readFile(www+game.map.split('?')[0]));
  const physics=new Physics(R,map,{authoritative:true});
  try{
    const actor=physics.add('local');
    const player={id:'local',name:'Player',actor};
    const players=new Map([[player.id,player]]),events=[];
    const combat=new Combat(physics,players,event=>events.push(event),{clock:()=>physics.time});
    combat.add(player);
    const tick=count=>{for(let i=0;i<count;i++){
      physics.input(actor,{n:i+1,x:0,z:0,j:false});physics.step();combat.tick();
      physics.setDead(actor,player.dead);
    }};
    tick(90);
    assert(!player.dead,id+' must spawn alive');
    assert(Object.values(actor.body.translation()).every(Number.isFinite));
    for(const slot of game.tools){
      tick(8);combat.command(player,{op:'equip',slot});
      assert.equal(player.equipped,slot,id+' includes tool '+slot);
    }
    if(!game.tools.length){combat.command(player,{op:'equip',slot:1});assert.equal(player.equipped,0);}
    combat.command(player,{op:'reset'});assert(player.dead);
    tick(302);assert(!player.dead,id+' respawns without a server');
    assert(events.some(e=>e.op==='respawn'));
    assert(Object.values(actor.body.translation()).every(Number.isFinite));
    console.log(id+': map, local physics, tools, reset, and respawn passed');
  }finally{physics.dispose();}
}
console.log('Offline asset and simulation checks passed for all six games.');
