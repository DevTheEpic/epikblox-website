import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {randomUUID} from 'node:crypto';
import {createRoomAdmission} from './room-admission.js';

function fixture(){
 let time=0;
 const rooms=new Map(),players=new Map();
 function createRoom(id,map){const room={id,gameId:map.gameId,serverId:randomUUID(),sourceMap:map,map,players:new Map()};rooms.set(id,room);return room;}
 const template=createRoom('crossroads',{gameId:'crossroads',parts:[]});
 const admission=createRoomAdmission({rooms,players,createRoom,now:()=>time,queueTimeout:100,send:(s,m)=>s.messages.push(m)});
 function request(id,serverId){const socket=new EventEmitter();socket.readyState=1;socket.messages=[];socket.close=(code)=>{socket.readyState=3;socket.emit('close',code);};const identity={id,playerId:Number(id)||1,name:'Player'+id,gameId:'crossroads'};const promise=admission.claim({identity,socket,template,serverId});return {socket,identity,promise};}
 async function commit(entry){const room=await entry.promise;const player={...entry.identity,socket:entry.socket,room};players.set(player.id,player);room.players.set(player.id,player);admission.release(entry.socket);return room;}
 return {rooms,players,template,admission,request,commit,advance:ms=>time+=ms};
}

test('41 simultaneous signed joins reserve 20, 20 and 1 seats without races',async()=>{
 const f=fixture(),entries=Array.from({length:41},(_,i)=>f.request(String(i+1)));
 await Promise.all(entries.map(f.commit));
 assert.deepEqual([...f.rooms.values()].map(r=>r.players.size),[20,20,1]);
 assert.equal(f.admission.snapshot('crossroads').reduce((n,r)=>n+r.players,0),41);
 assert(f.admission.snapshot('crossroads').every(r=>r.maxPlayers===20&&r.members.length===r.players));
});
test('a selected full room uses FIFO and normal play allocates another room',async()=>{
 const f=fixture();await Promise.all(Array.from({length:20},(_,i)=>f.commit(f.request(String(i+1)))));
 const a=f.request('21',f.template.serverId),b=f.request('22',f.template.serverId);
 assert.equal(a.socket.messages.at(-1).position,1);assert.equal(b.socket.messages.at(-1).position,2);
 const other=await f.commit(f.request('23'));assert.notEqual(other,f.template);
 f.template.players.delete('1');f.players.delete('1');f.admission.drain();
 assert.equal(await f.commit(a),f.template);assert.equal(b.socket.messages.at(-1).position,1);
 f.template.players.delete('2');f.players.delete('2');f.admission.drain();assert.equal(await f.commit(b),f.template);
 assert.equal(f.template.players.size,20);
});
test('disconnected accounts keep their reconnect seat and queues release cancellations',async()=>{
 const f=fixture();await Promise.all(Array.from({length:20},(_,i)=>f.commit(f.request(String(i+1)))));
 f.players.get('1').socket.readyState=3;
 const waiting=f.request('21',f.template.serverId);const cancelled=assert.rejects(waiting.promise,/Connection closed/);
 assert.equal(f.admission.snapshot('crossroads')[0].reserved,1);waiting.socket.close();await cancelled;
 assert.equal(f.admission.snapshot('crossroads')[0].waiting,0);
 assert.equal(await f.commit(f.request('1')),f.template);assert.equal(f.template.players.size,20);
});
test('queues expire, reject unknown servers and never expose private Build rooms',async()=>{
 const f=fixture();await Promise.all(Array.from({length:20},(_,i)=>f.commit(f.request(String(i+1)))));
 const waiting=f.request('21',f.template.serverId);const expired=assert.rejects(waiting.promise,/Queue expired/);f.advance(101);f.admission.drain();await expired;
 await assert.rejects(f.request('22',randomUUID()).promise,/Server closed/);
 f.template.build=true;assert.deepEqual(f.admission.snapshot('crossroads'),[]);
 await assert.rejects(f.request('23',f.template.serverId).promise,/Server closed/);
});
test('one account cannot reserve multiple seats or keep duplicate queue entries',async()=>{
 const f=fixture();await Promise.all(Array.from({length:20},(_,i)=>f.commit(f.request(String(i+1)))));
 const old=f.request('21',f.template.serverId);const replaced=assert.rejects(old.promise,/another game/);
 const current=f.request('21',f.template.serverId);await replaced;
 assert.equal(f.admission.snapshot('crossroads')[0].waiting,1);
 const closed=assert.rejects(current.promise,/Server restarting/);f.admission.close();await closed;
});
