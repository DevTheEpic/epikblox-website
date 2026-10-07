import test from 'node:test';
import assert from 'node:assert/strict';
import {createGameStats,statsGameId} from './game-stats.js';
import {verifyModerationRequest} from './moderation-auth.js';
import {Combat} from './combat.js';
const secret='stats-server-test-secret-0123456789abcdef';

test('reconnection preserves a play, switching games adds one, and Build never affects totals',async()=>{
 const requests=[],collector=createGameStats({origin:'https://epik.test',secret,fetchStats:async(url,options)=>{assert.equal(url.pathname,'/api/internal/game-stats');assert(await verifyModerationRequest(secret,options.body,new Headers(options.headers),'game-stats'));requests.push(JSON.parse(options.body));return Response.json({ok:true});}});
 try{
  const player={id:'a',room:{id:'crossroads'}};collector.recordPlay(player);collector.recordPlay(player);
  collector.recordPlay({id:'a',room:{id:'community:123:1'}});collector.recordPlay({id:'a',room:{id:'build:fixture'}});
  collector.recordDeath({id:'a',room:{id:'build:fixture'}},null);await collector.flush();
  assert.equal(requests[0].events.length,2);assert.equal(requests[0].events[1].gameId,'community-123');
  assert.equal(statsGameId('community:123:9'),'community-123');assert.equal(collector.diagnostics().pending,0);
 }finally{await collector.close();}
});

test('an outage retries identical event IDs and new events are not lost during an in-flight save',async()=>{
 let first=true,release,started;const bodies=[],ready=new Promise(resolve=>started=resolve);
 const collector=createGameStats({origin:'https://epik.test',secret,log(){},fetchStats:async(url,{body})=>{bodies.push(JSON.parse(body));if(first){first=false;return new Response(null,{status:503});}if(bodies.length===2){started();await new Promise(resolve=>release=resolve);}return Response.json({ok:true});}});
 try{
  const a={id:'a',room:{id:'crossroads'}};collector.recordPlay(a);assert.equal(await collector.flush(),false);
  const retry=collector.flush();await ready;collector.recordDeath(a,null);release();assert.equal(await retry,true);
  assert.equal(bodies[0].events[0].id,bodies[1].events[0].id);assert.equal(collector.diagnostics().pending,1);
  await collector.flush();assert.equal(collector.diagnostics().pending,0);
 }finally{await collector.close();}
});

test('combat reports each legitimate death once and awards no KO for a reset',()=>{
 const events=[],players=new Map(),physics={map:{parts:[]},setDead(){}};
 const combat=new Combat(physics,players,()=>{},{onDeath:(victim,killer)=>events.push([victim.id,killer?.id||null])});
 const player=id=>({id,name:id,actor:{body:{translation:()=>({x:0,y:0,z:0}),rotation:()=>({x:0,y:0,z:0,w:1})}}});
 const a=player('a'),b=player('b');combat.add(a);combat.add(b);players.set('a',a);players.set('b',b);
 combat.kill(a,'b');combat.kill(a,'b');assert.equal(b.kos,1);assert.deepEqual(events,[['a','b']]);
 b.accountPaused=true;combat.kill(b,'a');assert.equal(events.length,1);b.accountPaused=false;combat.kill(b,'b');assert.deepEqual(events[1],['b',null]);
});
