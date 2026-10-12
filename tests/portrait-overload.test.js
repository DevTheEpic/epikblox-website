import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createAvatarImages} from '../multiplayer-server/avatar-images.js';
const tick=()=>new Promise(r=>setImmediate(r));
function fixture(options={}){
 const messages=[],workers=[],metrics=[];let color='red';
 class Worker extends EventEmitter{constructor(){super();workers.push(this);}unref(){}postMessage(message){messages.push(message);}terminate(){this.terminated=true;}}
 const handle=createAvatarImages({origin:'https://fixture.test',workerFactory:()=>new Worker(),fetchProfile:async()=>Response.json({profile:{username:'Fixture',bodyColors:{head:color}},items:[]}),onMetric:m=>metrics.push(m),...options});
 function request(user='Fixture'){
  const response=new EventEmitter();response.writeHead=(status,headers)=>{response.status=status;response.headers=headers;};response.end=body=>{response.body=body;response.writableEnded=true;};
  const done=handle({url:'/avatar-image?user='+user,method:'GET',headers:{}},response);return {response,done};
 }
 return {request,messages,workers,metrics,setColor:value=>color=value};
}
test('identical portraits share one job and cache by authoritative appearance version',async()=>{
 const s=fixture(),a=s.request(),b=s.request();await tick();assert.equal(s.messages.length,1);
 s.workers[0].emit('message',{id:s.messages[0].id,svg:'<svg>red</svg>'});await Promise.all([a.done,b.done]);assert.equal(a.response.body,b.response.body);
 const cached=s.request();await cached.done;assert.equal(s.messages.length,1);
 s.setColor('blue');const changed=s.request();await tick();assert.equal(s.messages.length,2);s.workers[0].emit('message',{id:s.messages[1].id,svg:'<svg>blue</svg>'});await changed.done;assert.notEqual(changed.response.headers.ETag,a.response.headers.ETag);
});
test('overload is bounded and queue waiting consumes the end-to-end deadline',async()=>{
 const s=fixture({deadlineMs:40,maxPending:3}),requests=['One','Two','Three','Four'].map(s.request);await tick();
 assert.equal(requests[3].response.status,503);assert.equal(s.messages.filter(m=>m.id).length,2);
 await Promise.all(requests.map(r=>r.done));assert(requests.every(r=>r.response.status===503));assert(s.metrics.some(m=>m.name==='overload'));assert(s.workers.some(w=>w.terminated));
});
test('disconnecting one coalesced client retains the shared job; leaving the last cancels it',async()=>{
 const s=fixture(),a=s.request(),b=s.request();await tick();a.response.destroyed=true;a.response.emit('close');assert(!s.messages.some(m=>m.cancel));b.response.destroyed=true;b.response.emit('close');await Promise.all([a.done,b.done]);assert(s.messages.some(m=>m.cancel));
});
