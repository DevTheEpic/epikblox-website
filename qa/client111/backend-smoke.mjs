import {createRequire} from 'node:module';
import fs from 'node:fs/promises';
import {build} from 'esbuild';
import assert from 'node:assert/strict';
import {createHmac,randomUUID} from 'node:crypto';
import {verifyModerationRequest,signModerationRequest} from '../../multiplayer-server/moderation-auth.js';
const require=createRequire(new URL('../../node_modules/wrangler/package.json',import.meta.url));
const {Miniflare,convertV4MiniflareOptions}=require('miniflare');
const out=new URL('./.backend/',import.meta.url).pathname,secret='isolated-test-key-111-not-a-production-secret',origin='https://epikblox-website.justusguy421.workers.dev';
await fs.mkdir(out,{recursive:true});
await build({entryPoints:['backend/qa-entry111.js'],outfile:out+'/rooms-worker.js',bundle:true,format:'esm',platform:'node',target:'es2022',external:['cloudflare:workers','node:*','./rapier111.wasm'],minify:true});
await fs.copyFile('backend/rapier111.wasm',out+'/rapier111.wasm');
const map=JSON.parse(await fs.readFile('multiplayer-server/map.json'));
const banned=new Set(),outbound=[];
const mf=new Miniflare(convertV4MiniflareOptions({workers:[{name:'rooms',modules:[{type:'ESModule',path:out+'/rooms-worker.js'},{type:'CompiledWasm',path:out+'/rapier111.wasm'}],modulesRoot:out,compatibilityDate:'2026-09-03',compatibilityFlags:['nodejs_compat'],durableObjects:{GAME_ROOMS:{className:'EpikRooms111',useSQLite:true}},bindings:{MULTIPLAYER_SECRET:secret},serviceBindings:{ASSETS:async request=>new URL(request.url).pathname==='/map.json'?Response.json(map):new Response('Not found',{status:404})},outboundService:async request=>{
 const path=new URL(request.url).pathname;outbound.push(path);const body=await request.text();
 if(path==='/api/internal/moderation'&&await verifyModerationRequest(secret,body,request.headers,'status'))return Response.json({accounts:JSON.parse(body).ids.map(id=>({id,banned:banned.has(id),version:0}))});
 if(path==='/api/internal/game-stats'&&await verifyModerationRequest(secret,body,request.headers,'game-stats'))return Response.json({ok:true});
 return new Response('Denied by isolated fixture',{status:403});
}}]}));
const token=(id,serverId)=>{const now=Math.floor(Date.now()/1000),body=Buffer.from(JSON.stringify({sub:id,playerId:Number(id.slice(-1))+1,name:'Fixture'+id,gameId:'crossroads',serverId,authVersion:0,aud:'epikblox-test',iat:now,exp:now+60,jti:randomUUID(),colors:Object.fromEntries(['head','torso','leftarm','rightarm','leftleg','rightleg'].map(k=>[k,'#aaaaaa']))})).toString('base64url');return body+'.'+createHmac('sha256',secret).update(body).digest('base64url');};
const post=async(body,id)=>{const r=await mf.dispatchFetch('http://local/api/game-transport',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...(id?{Authorization:'Bearer '+id}:{})},body:JSON.stringify(body)});return {status:r.status,data:await r.json()};};
async function join(id,serverId){const t=token(id,serverId),payload={join:{type:'join',version:13,profileVersion:2,token:t}},result=await post(payload);assert.equal(result.status,200);return {id:result.data.id,payload,messages:result.data.messages.map(JSON.parse),sequence:0};}
async function until(client,predicate,inputs=[]){const end=Date.now()+8000;while(Date.now()<end){const found=client.messages.find(predicate);if(found)return found;const r=await post({sequence:++client.sequence,messages:inputs.splice(0).map(JSON.stringify)},client.id);assert.equal(r.status,200);client.messages.push(...r.data.messages.map(JSON.parse));if(r.data.closed)throw Error('Closed '+JSON.stringify(r.data.closed));await new Promise(r=>setTimeout(r,30));}throw Error('Timed out waiting for fixture protocol');}
let a,b;
try{
 assert.equal((await mf.dispatchFetch('http://local/socket')).status,426);
 assert.equal((await mf.dispatchFetch('http://local/socket',{headers:{Upgrade:'websocket',Origin:'https://other.invalid'}})).status,403);
 const health=await mf.dispatchFetch('http://local/health'),data=await health.json();assert.equal(health.status,200);assert.equal(data.ok,true);assert.equal(data.release,'epikblox-direct-backend111');
 const directory=await mf.dispatchFetch('http://local/servers?game=crossroads');assert.equal(directory.status,200);assert.deepEqual((await directory.json()).servers,[]);
 assert.equal((await post({join:{type:'join',token:'invalid'}})).status,403);
 assert.equal((await post({sequence:1,messages:[]},'x'.repeat(43))).status,401);
 a=await join('fixture-1');const welcome=await until(a,m=>m.type==='welcome');assert.equal(welcome.gameId,'crossroads');
 const retry=await post(a.payload);assert.equal(retry.data.id,a.id,'lost join response reuses one seat');
 b=await join('fixture-2',welcome.serverId);const other=await until(b,m=>m.type==='welcome');assert.equal(other.serverId,welcome.serverId);assert.equal(other.players.length,2);
 const actor=welcome.players.find(p=>p.id===welcome.id),n=1;
 await until(a,m=>m.type==='world'&&m.players.some(p=>p.id===welcome.id&&p.ack===n),[{type:'input',revision:actor.revision,frames:[{n,x:1,z:1,j:true}]}]);
 const listing=await (await mf.dispatchFetch('http://local/servers?game=crossroads')).json();assert.equal(listing.servers[0].players,2);
 const invalidSequence=await post({sequence:999,messages:[]},a.id);assert.equal(invalidSequence.status,400);
 const body=JSON.stringify({ids:['fixture-2'],banned:true});banned.add('fixture-2');
 const removed=await mf.dispatchFetch('http://local/internal/moderation',{method:'POST',headers:await signModerationRequest(secret,body,'invalidate'),body});assert.equal(removed.status,204);
 const after=await (await mf.dispatchFetch('http://local/servers?game=crossroads')).json();assert.equal(after.servers[0].players,1);
 assert(outbound.includes('/api/internal/moderation'));
 console.log(JSON.stringify({checks:['health','empty directory','bad ticket','unknown session','authenticated join','idempotent join retry','two protocol sessions in one room','input acknowledgement','sequence rejection','signed moderation removal'],kind:'isolated Cloudflare runtime protocol fixtures; NOT two real gameplay clients',physics:'Rapier 0.19 (native replacement pending)'}));
}finally{for(const c of [a,b])if(c)await post({close:true},c.id).catch(()=>{});await mf.dispose();}
