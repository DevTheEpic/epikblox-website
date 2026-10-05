import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import {handleGameTransport} from '../src/game-transport.js';
import {readJSONResponse} from '../epikblox-blank/public/json-response.js';

const origin='https://epik.test',env={MULTIPLAYER_URL:'wss://render.example/'};
const request=(body='{}')=>new Request(origin+'/api/game-transport',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body});

test('Cloudflare relay forwards only to Render and retains signed join data and JSON rejection',async()=>{
 const join={join:{type:'join',token:'test-ticket'}};
 const response=await handleGameTransport(request(JSON.stringify(join)),env,async(url,options)=>{
  assert.equal(url,'https://render.example/api/game-transport');assert.equal(options.headers.Origin,origin);assert.equal(options.redirect,'manual');
  assert.deepEqual(JSON.parse(new TextDecoder().decode(options.body)),join);
  return Response.json({error:'Invalid login ticket'},{status:403});
 });
 assert.equal(response.status,403);assert.deepEqual(await response.json(),{error:'Invalid login ticket'});
});

test('relay rejects HTML, redirects and corrupt JSON without labeling them as valid JSON',async()=>{
 for(const upstream of [new Response('<!DOCTYPE html><title>Starting</title>',{headers:{'Content-Type':'text/html'}}),new Response(null,{status:302,headers:{Location:'https://other.test/'}}),new Response('<!DOCTYPE html>',{headers:{'Content-Type':'application/json'}})]){
  const response=await handleGameTransport(request(),env,async()=>upstream);
  assert.equal(response.status,502);assert.equal((await response.json()).code,'GAME_SERVER_RESPONSE');
 }
});

test('relay configuration, network and request errors are structured JSON',async t=>{
 t.mock.method(console,'error',()=>{});
 assert.equal((await (await handleGameTransport(request(),{})).json()).code,'GAME_SERVER_CONFIG');
 const unavailable=await handleGameTransport(request(),env,async()=>{throw new TypeError('fetch failed');});
 assert.equal(unavailable.status,503);assert.equal((await unavailable.json()).code,'GAME_SERVER_UNAVAILABLE');
 const oversized=await handleGameTransport(request('x'.repeat(32769)),env,()=>{throw Error('Should not forward');});
 assert.equal(oversized.status,413);assert.match((await oversized.json()).error,/large/);
});

test('unmatched API routes never fall through to the HTML asset handler',async()=>{
 for(const path of ['/api','/api/missing-route','/api/me/']){
  const response=await worker.fetch(new Request(origin+path),{ASSETS:{fetch(){throw Error('HTML fallback must not run');}}});
  assert.equal(response.status,404);assert.equal((await response.json()).code,'API_NOT_FOUND');
 }
});

test('database rejection is caught by the Worker JSON error boundary',async t=>{
 t.mock.method(console,'error',()=>{});
 const response=await worker.fetch(new Request(origin+'/api/community-games'),{USE_DATABASE:async()=>{throw Error('Database unavailable');}});
 assert.equal(response.status,503);assert.equal((await response.json()).code,'API_UNAVAILABLE');
});

test('client explains proxy HTML and malformed responses without exposing a JSON SyntaxError',async()=>{
 await assert.rejects(readJSONResponse(new Response('<!DOCTYPE html>',{headers:{'Content-Type':'text/html'}}),'The game server'),/web page instead of data/);
 await assert.rejects(readJSONResponse(new Response('<!DOCTYPE html>')),/invalid data/);
 const data={error:'Please log in again.'};assert.deepEqual(await readJSONResponse(Response.json(data,{status:401})),data);
});
