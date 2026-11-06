import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import {transform}from'esbuild';import {JSDOM}from'jsdom';
import {patchSun99}from'../src/sun99.js';
import {ScreenEffectStore93,issueScreenSession93,handleScreenEffects93}from'../src/screen-effects93.js';
import {installScreenEffects93,setScreenTicket93}from'../epikblox-blank/public/screen-effects93.js';
test('sun-only patch leaves the full movement and tool audio implementation byte-identical',async()=>{
 const s=await fs.readFile(new URL('../qa/gameplay97-live.js',import.meta.url),'utf8'),out=patchSun99(s);await transform(out);assert.equal(patchSun99(out),out);assert.throws(()=>patchSun99('unknown'),/signature/);
 // All replacements are inside the existing sun/moon factory; outside it stays exact.
 const start=s.indexOf('o=["sun.jpg"'),end=s.indexOf('"soft-classic-sun-2"',start);assert.ok(start>0&&end>start);
 const newStart=out.indexOf('o=["/textures/epik/sun98-mask.svg"'),newEnd=out.indexOf('"epik-soft-sun98"',newStart);
 assert.equal(out.slice(0,newStart),s.slice(0,start));assert.equal(out.slice(newEnd+'"epik-soft-sun98"'.length),s.slice(end+'"soft-classic-sun-2"'.length));
 assert.match(out,/g=y\(null,3.6,!1,l\)/);assert.ok(!out.includes('/audio98.js'));assert.match(out,/\/textures\/2008\/moon.jpg/);
});
test('Hell World survives restart and seven hours of renewed session, then clears on leave without following a new visit',async()=>{
 const env={MULTIPLAYER_SECRET:'restore99-secret'.repeat(4)},owner={_id:'owner',playerId:4,username:'Bustus'},target={_id:'target',playerId:8,username:'Target'},now=Date.now();let saved;
 const storage={get:async()=>structuredClone(saved),put:async(k,v)=>{saved=structuredClone(v);}};let store=new ScreenEffectStore93(storage);
 const issue=u=>issueScreenSession93({sub:u._id,playerId:u.playerId,name:u.username,gameId:'test',serverId:'private'},env.MULTIPLAYER_SECRET);
 const call=(u,session,action,at=now,extra={})=>handleScreenEffects93(new Request('https://epik.test/api/game-screen93',{method:'POST',headers:{Origin:'https://epik.test','Content-Type':'application/json'},body:JSON.stringify({session,action,clientRevision:98,...extra})}),env,async()=>u,{store,now:at});
 const a=await issue(owner),b=await issue(target);await call(owner,a,'heartbeat');await call(target,b,'heartbeat');await call(owner,a,'set',now,{targetId:8,enabled:true});store=new ScreenEffectStore93(storage);
 assert.equal((await(await call(target,b,'heartbeat',now+1800000)).json()).active,true);
 const renewed=await(await call(target,b,'heartbeat',now+21400000)).json();assert.ok(renewed.renewedSession);store=new ScreenEffectStore93(storage);
 assert.equal((await(await call(target,renewed.renewedSession,'heartbeat',now+25200000)).json()).active,true);
 assert.equal((await call(target,renewed.renewedSession,'dismiss',now+25200000)).status,403);
 await call(target,renewed.renewedSession,'leave',now+25200000);assert.equal(store.effects.size,0);
 store=new ScreenEffectStore93();await call(owner,a,'heartbeat');await call(target,b,'heartbeat');await call(owner,a,'set',now,{targetId:8,enabled:true});const fresh=await issue(target);assert.equal((await(await call(target,fresh,'heartbeat',now+1000)).json()).active,false);
});
test('late heartbeat from an old visit cannot reopen Hell World after leaving',async()=>{
 const dom=new JSDOM('<body></body>',{pretendToBeVisual:true}),doc=dom.window.document,runtime={joined:true,setHorrorInput94(){}};let respond,loaded=0,leaves=0;
 const api=installScreenEffects93(runtime,doc,{interval:60000,loadMaze:async()=>{loaded++;throw Error('Must not load');},fetcher:async(_url,o)=>JSON.parse(o.body).action==='leave'?(leaves++,Response.json({ok:true})):new Promise(resolve=>respond=resolve)});
 try{setScreenTicket93('old',doc);const pending=api.poll();runtime.joined=false;await api.poll();assert.equal(leaves,1);setScreenTicket93('new',doc);runtime.joined=true;respond(Response.json({active:true,effectId:'old',renewedSession:'old-renewal'}));await pending;assert.equal(loaded,0);assert.equal(doc.querySelector('canvas'),null);}finally{api.dispose();dom.window.close();}
});
