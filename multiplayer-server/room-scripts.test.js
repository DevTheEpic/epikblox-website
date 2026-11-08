import {test} from 'node:test';
import assert from 'node:assert/strict';
import R from '@dimforge/rapier3d-compat';
import {cleanPlaceScripts, compilePlaceScripts} from '../src/place-scripts.js';
import {newBuildWorld, buildWorldToMap} from '../src/build-model.js';
import {Physics} from './physics.js';
import {createRoomScripts} from './room-scripts.js';

const world = newBuildWorld();
const server = {
  id:'signal', name:'Population light', context:'server',
  source:'on PlayerAdded set spawn.Color = "#00ff00"\non PlayerAdded if players == 2 set spawn.Color = "#0088ff"\non PlayerRemoving set spawn.Color = "#990000"'
};
const client = {id:'greeting',name:'Greeting',context:'client',source:'on LocalPlayerAdded show "Hello, {player}!"'};

test('only compiled, bounded local UI instructions are exposed to the player', () => {
  const compiled = compilePlaceScripts([server, client], world.parts);
  assert.deepEqual(compiled.client, [{event:'LocalPlayerAdded', op:'show', text:'Hello, {player}!'}]);
  assert.deepEqual(cleanPlaceScripts(undefined, world.parts), []);
  for (const bad of [
    {...server, source:'on PlayerAdded set secret.Color = "#123456"'},
    {...server, source:'on PlayerAdded set spawn.Currency = "100000"'},
    {...server, source:'on PlayerAdded if players == 21 set spawn.Color = "#123456"'},
    {...server, source:'while (true) {}'},
    {...server, source:client.source}, {...client, source:server.source},
    {...client, source:'on LocalPlayerAdded show "\\u0000"'},
    {...client, source:'on LocalPlayerAdded show "\\ud800"'},
    {...client, source:'on LocalPlayerAdded show "'+'x'.repeat(161)+'"'},
    {...server, id:'baseplate'}
  ]) assert.throws(() => cleanPlaceScripts([bad],world.parts));
  assert.throws(() => cleanPlaceScripts([server,server],world.parts),/duplicate/i);
  assert.throws(() => cleanPlaceScripts([{...server,source:Array(65).fill(server.source.split('\n')[0]).join('\n')}],world.parts),/64 statements/);
});

test('join, leave and reconnect paint authoritative part deltas without changing the saved map', async () => {
  await R.init();
  const map = buildWorldToMap(world,{gameId:'community:8:1'}), original=structuredClone(map);
  const physics = new Physics(R,map);
  try {
    const scripts = createRoomScripts([server,client],physics);
    const paint = full => physics.parts.snapshot(full).find(part=>part.id===1)?.color;
    scripts.joined('a');
    assert.equal(paint(false),'#00ff00');
    scripts.joined('a');
    assert.equal(paint(false),undefined);
    scripts.joined('b');
    assert.equal(paint(true),'#0088ff');    // welcome sent to the joining client
    assert.equal(paint(false),'#0088ff');   // next world delta for connected peers
    scripts.left('b');
    assert.equal(paint(false),'#990000');
    scripts.left('b');
    assert.equal(paint(false),undefined);
    scripts.joined('b');
    assert.equal(paint(false),'#0088ff');
    assert.deepEqual(map,original);
  } finally { physics.world.free(); }
});

test('a preview character shares account moderation without displacing a live character', async () => {
  const {createHmac,randomUUID} = await import('node:crypto');
  const {createTicketVerifier} = await import('./join-tickets.js');
  const {createModerationGate} = await import('./moderation-gate.js');
  const secret='test signing secret '.repeat(2);
  const verify=createTicketVerifier({secret,usedTickets:new Map(),hasGame:()=>true});
  function ticket(gameId){
    const now=Math.floor(Date.now()/1000);
    const colors=Object.fromEntries(['head','torso','leftarm','rightarm','leftleg','rightleg'].map(k=>[k,'#ffffff']));
    const data=Buffer.from(JSON.stringify({sub:'example-account',playerId:73,name:'Example',colors,
      gameId,jti:randomUUID(),aud:'epikblox-test',appClient:'desktop',iat:now,exp:now+60})).toString('base64url');
    return data+'.'+createHmac('sha256',secret).update(data).digest('base64url');
  }
  const live=verify(ticket('crossroads')), preview=verify(ticket('preview:'+randomUUID()));
  assert.notEqual(live.id,preview.id);
  const players=new Map([live,preview].map(p=>[p.id,p])), removed=[];
  const gate=createModerationGate({origin:'http://localhost',secret,players,
    onRemove:(p,reason)=>removed.push([p.id,reason]),fetchStatus:async(url,req)=>{
      assert.deepEqual(JSON.parse(req.body).ids,['example-account']);
      return Response.json({accounts:[{id:'example-account',banned:false,version:0}]});
    }});
  assert.equal(await gate.join(preview),null);
  await gate.refresh();
  assert.deepEqual(removed,[]);
  gate.invalidate(['example-account'],true);
  assert.deepEqual(removed,[[live.id,'banned'],[preview.id,'banned']]);
});

test('authored unanchored objects start falling while non-colliding objects pass through the baseplate',async()=>{
  await R.init();
  const game=structuredClone(world);
  for(const [id,x,solid] of [['solid',12,true],['ghost',24,false]])game.parts.push({...game.parts[1],id,p:[x,6,0],s:[2,2,2],anchored:false,solid});
  const map=buildWorldToMap(game);
  const physics=new Physics(R,map);
  try{
    for(let i=0;i<120;i++)physics.step();
    const p=id=>physics.parts.colliders.get(id).translation().y;
    assert.ok(Math.abs(p(2)-1)<.15,p(2));
    assert.ok(p(3)<-5,p(3));
    assert.ok(physics.parts.snapshot(true).some(p=>p.id===3 && p.p[1]<0));
  }finally{physics.dispose?.();}
});
