import test from 'node:test';import assert from 'node:assert/strict';import {JSDOM} from 'jsdom';
import {issueScreenSession93,handleScreenEffects93,ScreenEffectStore93} from '../src/screen-effects93.js';
import {installScreenEffects93,setScreenTicket93,mountScreenHelp93} from '../epikblox-blank/public/screen-effects93.js?v=93';
import {patchScreenClient93} from '../src/screen-client93.js';
import {handlePortableRequest} from '../src/portable-api.js';
import fs from 'node:fs/promises';
import {transform} from 'esbuild';
const secret='test-screen-secret-'.repeat(3),env={MULTIPLAYER_SECRET:secret};
const owner={_id:'owner',playerId:4,username:'Bustus'},friend={_id:'friend',playerId:8,username:'Friend'},other={_id:'other',playerId:9,username:'Other'};
async function session(user,gameId='crossroads'){return issueScreenSession93({sub:user._id,playerId:user.playerId,name:user.username,gameId},secret);}
function api(store,user,token,action,extra={},now=Date.now(),origin='https://epik.test'){return handleScreenEffects93(new Request('https://epik.test/api/game-screen93',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({session:token,action,clientRevision:98,...extra})}),env,async()=>user,{store,now});}
test('screen control requires Bustus account, signed identity, live same-room presence and same-origin requests',async()=>{
 const store=new ScreenEffectStore93(),a=await session(owner),b=await session(friend),c=await session(other,'sword-fight'),now=Date.now();
 for(const [u,t]of [[owner,a],[friend,b],[other,c]])assert.equal((await api(store,u,t,'heartbeat',{},now)).status,200);
 assert.equal((await api(store,friend,b,'set',{targetId:4,enabled:true},now)).status,403);
 assert.equal((await api(store,friend,a,'set',{targetId:8,enabled:true},now)).status,401);
 assert.equal((await api(store,owner,a.slice(0,-4)+'fake','heartbeat',{},now)).status,401);
 assert.equal((await api(store,owner,a,'set',{targetId:9,enabled:true},now)).status,409);
 assert.equal((await api(store,owner,a,'set',{targetId:8,enabled:true},now,'https://bad.test')).status,403);
 assert.equal((await api(store,owner,a,'set',{targetId:8,enabled:true},now)).status,200);
 assert.equal((await (await api(store,friend,b,'heartbeat',{},now+500)).json()).active,true);
 assert.equal((await (await api(store,other,c,'heartbeat',{},now+500)).json()).active,false);
 assert.equal((await api(store,owner,a,'set',{targetId:8,enabled:false},now+900)).status,200);
 assert.equal((await (await api(store,friend,b,'heartbeat',{},now+1000)).json()).active,false);
 assert.equal((await api(store,owner,a,'set',{targetId:8,enabled:true},now+20000)).status,409);
});
test('effect persists, clear-all stays room-scoped, and departed participants leave the roster',async()=>{
 const store=new ScreenEffectStore93(),a=await session(owner),b=await session(friend),now=Date.now();await api(store,owner,a,'heartbeat',{},now);await api(store,friend,b,'heartbeat',{},now);await api(store,owner,a,'set',{targetId:8,enabled:true},now);
 assert.equal((await (await api(store,friend,b,'heartbeat',{},now+180001)).json()).active,true);
 await api(store,owner,a,'heartbeat',{},now+181000);await api(store,owner,a,'set',{targetId:8,enabled:true},now+181000);await api(store,owner,a,'clear',{},now+182000);assert.equal(store.effects.size,0);
 await api(store,friend,b,'leave',{},now+183000);assert.deepEqual((await (await api(store,owner,a,'heartbeat',{},now+183000)).json()).players.map(p=>p.name),['Bustus']);
});
test('screen endpoint bounds its input and the portable bridge keeps authentication explicit',async()=>{
 const store=new ScreenEffectStore93();for(const body of ['null','[]','"text"',' '.repeat(4097)]){
  const response=await handleScreenEffects93(new Request('https://epik.test/api/game-screen93',{method:'POST',headers:{Origin:'https://epik.test','Content-Type':'application/json'},body}),env,async()=>owner,{store});assert.equal(response.status,400);
 }
 const response=await handlePortableRequest(new Request('https://epik.test/api/portable',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+'a'.repeat(43)},body:JSON.stringify({path:'/api/game-screen93',method:'POST',body:JSON.stringify({action:'heartbeat'})})}),async req=>{assert.equal(req.headers.get('Origin'),'https://epik.test');assert.equal(req.headers.get('Cookie'),'__Host-epikblox_session='+'a'.repeat(43));return Response.json({ok:true});});assert.equal((await response.json()).status,200);
});
test('native ticket adapter preserves valid JavaScript and does not duplicate capability handoff',async()=>{
 const raw=await fs.readFile(new URL('../qa/native86/game85.js',import.meta.url),'utf8'),patched=patchScreenClient93(raw);assert.equal(patchScreenClient93(patched),patched);assert.ok(patched.includes('__screenTicket93(ee.screenSession)'));await transform(patched);assert.throws(()=>patchScreenClient93('export{}'),/signature/);
});
test('Help action stays hidden for other players and target overlay leaves Core GUI above it and clears on dispose',async()=>{
 const dom=new JSDOM('<body><div id="classic-hud" style="position:fixed;z-index:8">Core GUI</div><section id="help"></section></body>',{url:'https://epik.test',pretendToBeVisual:true});const doc=dom.window.document;
 dom.window.HTMLCanvasElement.prototype.getContext=()=>({fillStyle:'',fillRect(){}});
 let canControl=false,active=false;const calls=[],runtime={joined:true,hud:{menu:{custom(){}}}};
 const api=installScreenEffects93(runtime,doc,{interval:60000,loadMaze:()=>new Promise(()=>{}),fetcher:async(u,o)=>{calls.push(JSON.parse(o.body));return Response.json({canControl,players:[],serverTime:Date.now(),active,effectId:active?'test-effect':null});}});const remove=mountScreenHelp93(doc.getElementById('help'),doc);setScreenTicket93('fixture',doc);await api.poll();assert.equal(doc.querySelector('.epik-screen-help93').hidden,true);
 canControl=true;active=true;await api.poll();assert.equal(doc.querySelector('.epik-screen-help93').hidden,false);const overlay=doc.getElementById('epik-screen-noise93');assert.ok(overlay);assert.equal(overlay.style.pointerEvents,'none');assert.ok(+overlay.style.zIndex<+doc.getElementById('classic-hud').style.zIndex);assert.equal(overlay.getAttribute('aria-hidden'),'true');
 runtime.joined=false;await api.poll();assert.equal(doc.getElementById('epik-screen-noise93'),null);api.dispose();remove();dom.window.close();
});
