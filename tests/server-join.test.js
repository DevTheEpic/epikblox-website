import test from 'node:test';
import assert from 'node:assert/strict';
import {prejoinServer} from '../epikblox-blank/public/server-join.js';
const serverId='12345678-1234-1234-1234-123456789012';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(options={}){
 const status=[],errors=[];let ready=0,request;
 const socket={closed:false,send(text){this.sent=JSON.parse(text);},close(){this.closed=true;}};
 const pending=prejoinServer({gameId:'crossroads',serverId,onStatus:t=>status.push(t),onError:t=>errors.push(t),onReady:()=>ready++,fetcher:async(url,init)=>{request={url,init};return Response.json({token:'fixture',server:'wss://example.test/'});},connect:()=>socket,...options});
 return {socket,pending,status,errors,get ready(){return ready;},get request(){return request;}};
}
test('selected server queues over HTTPS then hands the occupied seat to the existing engine',async()=>{
 const f=fixture();await tick();f.socket.onopen();
 assert(f.request.url.includes('serverId='+serverId));assert.equal(f.socket.sent.version,13);
 f.socket.onmessage({data:JSON.stringify({type:'queued',position:3})});assert.match(f.status.at(-1),/line: 3/);assert.equal(f.ready,0);
 f.socket.onmessage({data:JSON.stringify({type:'welcome',serverId,gameId:'crossroads',version:13})});assert.equal(f.ready,1);assert(f.pending.transferred);
 f.pending.cancel();assert.equal(f.socket.closed,false,'page unload preserves the seat for the game connection');
});
test('cancelling a queue closes it and never navigates after a late message',async()=>{
 const f=fixture();await tick();f.pending.cancel();assert(f.socket.closed);
 f.socket.onmessage({data:JSON.stringify({type:'welcome',serverId,gameId:'crossroads',version:13})});assert.equal(f.ready,0);
});
test('a wrong room or a denied ticket cannot start the engine',async()=>{
 const f=fixture();await tick();f.socket.onmessage({data:JSON.stringify({type:'welcome',serverId,gameId:'doomspire',version:13})});assert.equal(f.ready,0);assert(f.socket.closed);assert.equal(f.errors.length,1);
 const denied=fixture({fetcher:async()=>Response.json({error:'Link Discord in Settings.'},{status:403})});await tick();assert.equal(denied.ready,0);assert.deepEqual(denied.errors,['Link Discord in Settings.']);
});
