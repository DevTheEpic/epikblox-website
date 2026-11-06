// Protocol regression against the real relay implementation, with isolated test
// accounts. This is not evidence of two real players or native Windows gameplay.
import test from 'node:test';import assert from 'node:assert/strict';import {createServer} from 'node:http';import {once} from 'node:events';
import {createHTTPTransport} from '../../multiplayer-server/http-transport.js';
import {Relay,SITE} from '../simulation/transport.mjs';
test('relay uses the server-issued session and does not duplicate actions after a lost response',{timeout:10000},async()=>{
 let joins=0,actions=0,dropped=false,error;const responses=[];
 const transport=createHTTPTransport({origin:SITE,verifyJoin:()=>({id:'isolated-fixture'}),connect:socket=>socket.on('message',raw=>{const m=JSON.parse(raw);if(m.type==='join'){joins++;socket.send(JSON.stringify({type:'welcome',id:'isolated-fixture'}));}else{actions++;socket.send(JSON.stringify({type:'echo',value:m}));}})});
 const server=createServer(transport.handle);server.listen(0,'127.0.0.1');await once(server,'listening');
 let relay;relay=new Relay({type:'join',version:13,token:'isolated.fixture'},{receive:m=>{responses.push(m);if(m.type==='welcome')relay.send({type:'tool',op:'equip',slot:2,equipSeq:1});if(m.type==='echo')relay.close();},failed:m=>error=m,fetcher:async(_url,options)=>{
  const request=JSON.parse(options.body);const response=await fetch('http://127.0.0.1:'+server.address().port,options);
  if(request.sequence===1&&!dropped){dropped=true;await response.arrayBuffer();throw Error('simulated response loss');}
  return response;
 }});
 try{await relay.start();assert.equal(error,undefined);assert.equal(joins,1);assert.equal(actions,1);assert(dropped);assert.equal(responses.filter(m=>m.type==='echo').length,1);assert.match(relay.session,/^[A-Za-z0-9_-]{43}$/);}
 finally{relay.close();transport.dispose();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
test('rejected relay sessions report a terminal error instead of retrying a consumed ticket',async()=>{let failed,calls=0;const relay=new Relay({type:'join',token:'test.fixture'},{receive:()=>{},failed:m=>failed=m,fetcher:async()=>{calls++;return new Response('{}',{status:401});}});await relay.start();assert.equal(calls,1);assert.match(failed,/fresh ticket/);});
