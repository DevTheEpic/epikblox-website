import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {createHmac} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {ObjectId} from 'mongodb';
import {createTicketVerifier} from '../multiplayer-server/join-tickets.js';
import {createHTTPTransport} from '../multiplayer-server/http-transport.js';
import {ensurePlaceIds} from '../src/place-ids.js';
import {handleCommunityGames} from '../src/community-games.js';
import {handleBuild} from '../src/build.js';
import {handleMultiplayerTicket} from '../src/multiplayer.js';
import {newBuildWorld,buildWorldToMap} from '../src/build-model.js';
import {memoryDatabase} from './helpers/memory-database.js';
import {clearTemplatePixels} from '../epikblox-blank/public/clothing-template.js';
import {decodePNG,encodePNG,cleanClothingPNG} from '../src/clothing-png.js';
import {renderAvatarSVG} from '../src/avatar-svg.js';
import {handleAvatarImage} from '../src/avatar-image.js';
const origin='https://epik.test',secret='test-only-secret-32-characters-long';
const req=(path,body)=>new Request(origin+path,{method:body?'POST':'GET',headers:{Origin:origin,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
const assets={fetch:async request=>{const path=new URL(request.url).pathname;try{return new Response(await readFile(new URL(path.startsWith('/src/')?'..'+path:'../epikblox-blank/public'+path,import.meta.url)));}catch{return new Response(null,{status:404});}}};
const thumbnail='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXioAAAAASUVORK5CYII=';

test('a real signed ticket survives HTTPS preflight, joins once, and cannot be replayed',async t=>{
 const usedTickets=new Map(),verify=createTicketVerifier({secret,usedTickets,hasGame:id=>id==='crossroads'}),now=Math.floor(Date.now()/1000);
 const body=Buffer.from(JSON.stringify({sub:'test-user',name:'Example',aud:'epikblox-test',iat:now,exp:now+60,jti:crypto.randomUUID(),gameId:'crossroads',colors:Object.fromEntries(['head','torso','leftarm','rightarm','leftleg','rightleg'].map(p=>[p,'#aaaaaa']))})).toString('base64url');
 const token=body+'.'+createHmac('sha256',secret).update(body).digest('base64url');let joins=0;
 const transport=createHTTPTransport({origin,verifyJoin:data=>verify(data.token,false,false),connect:socket=>socket.on('message',raw=>{const data=JSON.parse(raw);if(data.type==='join'){const identity=verify(data.token);joins++;socket.send(JSON.stringify({type:'welcome',id:identity.id}));}})});
 const server=http.createServer(transport.handle);server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>{transport.dispose();server.close();});
 const send=token=>fetch('http://127.0.0.1:'+server.address().port,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({join:{type:'join',token}})});
 const response=await send(token);assert.equal(response.status,200);const data=await response.json();assert.equal(data.closed,undefined);assert.equal(JSON.parse(data.messages[0]).type,'welcome');assert.equal(usedTickets.size,1);assert.equal(joins,1);
 assert.equal((await send(token)).status,403);assert.equal((await send(token+'x')).status,403);assert.equal(joins,1);
});

test('kaynem12 can build and publish only their own game; public links and tickets use numbered revisions',async()=>{
 const owner={_id:new ObjectId(),username:'Bustus',playerId:4},kaynem={_id:new ObjectId(),username:'kaynem12',playerId:22},id=crypto.randomUUID(),other=crypto.randomUUID(),world=newBuildWorld();
 const db=memoryDatabase({users:[owner,kaynem],privateBuildGames:[{_id:'22:'+id,id,owner:22,name:'Mine',revision:1,world},{_id:'4:'+other,id:other,owner:4,name:'Private',revision:1,world}]}),use=(_,cb)=>cb(db),env={ASSETS:assets,MULTIPLAYER_SECRET:secret,MULTIPLAYER_URL:'wss://render.example'};
 assert.equal((await handleBuild(req('/build'),env,async()=>kaynem,use)).status,200);
 assert.equal((await handleBuild(req('/api/build/games/'+other),env,async()=>kaynem,use)).status,404);
 const publish=await handleBuild(req('/api/build/games/'+id+'/publish',{name:'Hilly Test',revision:1,world,thumbnail}),env,async()=>kaynem,use);assert.equal(publish.status,200);assert.equal((await publish.json()).url,'/games/1/hilly-test');
 const info=await (await handleCommunityGames(req('/api/community-games/1'),env,use)).json();assert.equal(info.gameId,'community:1:2');assert.equal(info.owner,undefined);
 const map=await (await handleCommunityGames(req('/api/community-games/1/map?revision=2'),env,use)).json();assert.deepEqual(map,buildWorldToMap(world,{name:'Hilly Test',gameId:'community:1:2'}));
 assert.equal((await handleCommunityGames(req('/api/community-games/1/map?revision=1'),env,use)).status,409);
 const playing=await handleCommunityGames(req('/play/community/1/hilly-test'),{ASSETS:{fetch:()=>new Response('<!doctype html><title>Crossroads</title><body data-game="crossroads"><script src="/join-game.js"></script></body>')}},use);const html=await playing.text();assert.match(html,/data-community="1"/);assert.match(html,/join-game.js/);assert.doesNotMatch(html,/community\/client/);
 const ticket=await handleMultiplayerTicket(req('/api/multiplayer-ticket?game=community:1:2',{}),env,async()=>kaynem,use);assert.equal(ticket.status,200);const payload=JSON.parse(Buffer.from((await ticket.json()).token.split('.')[0],'base64url'));assert.equal(payload.gameId,'community:1:2');
 assert.equal((await handleMultiplayerTicket(req('/api/multiplayer-ticket?game=community:1:1',{}),env,async()=>kaynem,use)).status,409);
 assert.equal((await handleBuild(req('/build'),env,async()=>({...kaynem,moderation:{ban:{reason:'test'}}}),use)).status,404);
});

test('legacy place numbers backfill in order under concurrent requests without changing private ids',async()=>{
 const a=crypto.randomUUID(),b=crypto.randomUUID(),db=memoryDatabase({publishedGames:[{_id:a,id:a,publishedAt:new Date(1),name:'First'},{_id:b,id:b,publishedAt:new Date(2),name:'Second'}]});
 await Promise.all([ensurePlaceIds(db),ensurePlaceIds(db),ensurePlaceIds(db)]);assert.deepEqual(db.rows.publishedGames.map(g=>[g.id,g.placeId]),[[a,1],[b,2]]);
 const result=await handleCommunityGames(req('/games/community/'+b),{},(_,cb)=>cb(db));assert.equal(result.status,302);assert.equal(result.headers.get('Location'),'/games/2/second');
});

test('PNG template removal clears guides and labels but keeps drawn clothing and transparent skin areas',async()=>{
 const bytes=new Uint8Array(await readFile(new URL('../epikblox-blank/public/assets/clothing/shirt-template.png',import.meta.url))),original=await decodePNG(bytes),changed=new Uint8ClampedArray(original.pixels);
 const pos=(80*585+240)*4;changed.set([240,25,80,255],pos);const removed=clearTemplatePixels(changed,original.pixels);assert.ok(removed>10000);assert.deepEqual([...changed.slice(pos,pos+4)],[240,25,80,255]);
 const untouched=(90*585+250)*4;assert.equal(changed[untouched+3],0);assert.equal(changed[3],0);
 const encoded=await encodePNG({...original,pixels:changed}),roundtrip=await decodePNG(encoded);assert.deepEqual(roundtrip.pixels,changed);
 const clean=await decodePNG(await cleanClothingPNG(bytes,{ASSETS:assets}));assert.equal(clean.pixels.some((value,i)=>i%4===3&&value!==0),false);
 const ordinary=new Uint8ClampedArray(original.pixels.length);ordinary.fill(123);assert.equal(clearTemplatePixels(ordinary,original.pixels),0);
});

test('server avatar image includes fitted GLB hats and real clothing; public profile excludes private account fields',async()=>{
 const template=await decodePNG(new Uint8Array(await readFile(new URL('../epikblox-blank/public/assets/clothing/shirt-template.png',import.meta.url))));for(let y=74;y<202;y++)for(let x=231;x<359;x++)template.pixels.set([220,30,75,255],(y*585+x)*4);
 const cloth=await encodePNG(template),id=crypto.randomUUID(),items=[{_id:id,name:'Test shirt',kind:'shirt',data:Buffer.from(cloth).toString('base64')}];
 const svg=await renderAvatarSVG({username:'Example',equippedItems:['2026-epikblox-visor',id]},items,{ASSETS:assets});assert.match(svg,/data:image\/png;base64/);assert.doesNotMatch(svg,/Some accessories could not load/);assert.ok((svg.match(/polygon/g)||[]).length>100);await writeFile('/tmp/avatar-shirt.svg',svg);
 const db=memoryDatabase({users:[{_id:new ObjectId(),username:'Example',usernameKey:'example',password:'private',networkKeys:['private'],data:{bodyColors:{head:'#aaaaaa'},equippedItems:[id],bobux:50}}],creations:items});
 const response=await handleAvatarImage(req('/api/avatar-profile?user=Example'),{},(_,cb)=>cb(db));const profile=await response.json();assert.deepEqual(profile.profile.equippedItems,[id]);assert.doesNotMatch(JSON.stringify(profile),/private|bobux|data:image|base64/);
 const relay=await handleAvatarImage(req('/api/avatar-image?user=Example'),{MULTIPLAYER_URL:'wss://render.example'},()=>{throw Error('Image relay must not open the database');},async url=>{assert.equal(String(url),'https://render.example/avatar-image?user=example');return new Response(svg,{headers:{'Content-Type':'image/svg+xml'}});});assert.equal(relay.status,200);assert.equal(await relay.text(),svg);
});
