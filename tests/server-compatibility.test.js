import test from 'node:test';
import assert from 'node:assert/strict';
import {handleGameServers} from '../src/game-servers.js';
const request=game=>new Request('https://epik.test/api/games/servers?game='+encodeURIComponent(game));
const env={MULTIPLAYER_URL:'wss://multiplayer.example.com'};
test('active live games remain joinable when an older backend redirects the directory',async()=>{
 const calls=[];const fetcher=async(url,options)=>{calls.push({url:String(url),redirect:options.redirect});return url.pathname==='/servers'?new Response(null,{status:302,headers:{Location:'https://epik.test/servers'}}):Response.json({ok:true,version:13,release:'build-v45',games:[{id:'crossroads',players:2,name:'Crossroads',private:'discard'}],connections:{private:'discard'}});};
 const response=await handleGameServers(request('crossroads'),env,fetcher),data=await response.json();assert.equal(response.status,200);assert.equal(data.servers.length,1);assert.equal(data.servers[0].players,2);assert.equal(data.servers[0].joinMode,'game');assert.equal(data.maxPlayers,null);assert.deepEqual(data.servers[0].members,[]);assert.ok(!JSON.stringify(data).includes('private'));
 assert.deepEqual(calls,[{url:'https://multiplayer.example.com/servers?game=crossroads',redirect:'manual'},{url:'https://multiplayer.example.com/health',redirect:'manual'}]);
});
test('empty and absent old rooms produce an honest empty directory; private build rooms are not disclosed',async()=>{
 const fetcher=async url=>url.pathname==='/servers'?new Response(null,{status:404}):Response.json({ok:true,version:13,release:'build-v45',games:[{id:'crossroads',players:0},{id:'build:private',players:4}]});
 for(const game of ['crossroads','community:31:2']){const response=await handleGameServers(request(game),env,fetcher);assert.equal(response.status,200);assert.deepEqual((await response.json()).servers,[]);}
 assert.equal((await handleGameServers(request('build:private'),env,fetcher)).status,400);
});
test('unavailable or malformed modern directories cannot turn into falsely healthy fallback rooms',async()=>{
 for(const response of [new Response(null,{status:503}),Response.json({servers:[],maxPlayers:24}),Response.json({servers:'broken',maxPlayers:20})]){let calls=0;const result=await handleGameServers(request('crossroads'),env,async()=>{calls++;return response;});assert.equal(result.status,503);assert.equal(calls,1);}
 for(const games of [[{id:'crossroads',players:-1}],[{id:'crossroads',players:2},{id:'crossroads',players:3}]]){const response=await handleGameServers(request('crossroads'),env,async url=>url.pathname==='/servers'?new Response(null,{status:302}):Response.json({ok:true,version:13,release:'build-v45',games}));assert.equal(response.status,503);}
});
