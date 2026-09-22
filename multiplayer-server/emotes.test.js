import test from 'node:test';
import assert from 'node:assert/strict';
import {DANCES,startDance,emoteStatus,updateEmote} from './emotes.js';
import {handleChat} from './chat.js';
import {handleSafeChat} from './safechat.js';
import {readFileSync} from 'node:fs';
const player=()=>({id:'dancer',name:'Dancer',actor:{state:'Idle',dead:false,grounded:true,input:{x:0,z:0,j:false}}});

test('all nine original dance variants can be selected and snapshots retain their phase',()=>{
 const p=player();assert.equal(DANCES.length,9);
 for(let i=0;i<DANCES.length;i++){
  assert(startDance(p,1000,()=>i));
  assert.deepEqual(emoteStatus(p,2250),{emote:{clip:DANCES[i],n:i+1,age:1.25}});
 }
});
test('walking, jumping, falling, climbing and death stop a dance, including between snapshots',()=>{
 for(const mutate of [p=>p.actor.input.x=1,p=>p.actor.input.z=-1,p=>p.actor.input.j=true,p=>p.actor.grounded=false,p=>p.actor.state='Climb',p=>p.actor.dead=true]){
  const p=player();assert(startDance(p));mutate(p);updateEmote(p);assert.equal(emoteStatus(p).emote,null);assert.equal(startDance(p),false);
  p.actor=player().actor;assert.equal(emoteStatus(p).emote,null,'stopping does not resume an interrupted dance');
 }
});
test('/e dance is private, uses the shared chat cooldown, and ignores forged clip choices',()=>{
 const p=player(),replies=[],broadcast=[];
 assert(handleChat(p,{type:'chat',text:' /E  dance ',clip:'forged',n:-1},m=>broadcast.push(m),m=>replies.push(m)));
 assert.deepEqual(replies,[{type:'chat-command',command:'dance'}]);assert.equal(broadcast.length,0);assert(DANCES.includes(emoteStatus(p).emote.clip));
 assert.equal(handleChat(p,{type:'chat',text:'/e dance'},()=>{},m=>replies.push(m)),false);
 const phrase=JSON.parse(readFileSync(new URL('./safechat.json',import.meta.url)))[0].id;
 assert.equal(handleSafeChat(p,{type:'safechat',phrase},()=>{}),false);
 assert.match(replies.at(-1).message,/Wait/);
 const walking=player();walking.actor.state='Walk';const errors=[];
 assert.equal(handleChat(walking,{type:'chat',text:'/e dance'},()=>assert.fail(),m=>errors.push(m)),false);assert.match(errors[0].message,/Stand still/);
});
