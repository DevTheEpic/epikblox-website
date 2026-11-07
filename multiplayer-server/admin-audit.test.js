import assert from 'node:assert/strict';
import test from 'node:test';
import {createAdminAudit} from './admin-audit.js';
import {createAdminCommands} from './admin-commands.js';
import {verifyModerationRequest} from './moderation-auth.js';

const secret='s'.repeat(40);

function player(name,room,id=name+'-id') {
  return {id,name,room,dead:false,socket:{readyState:1,messages:[]},actor:{yaw:0,fly:false,vy:0,stepTarget:null,launch:{x:0,z:0},revision:0,body:{translation:()=>({x:0,y:0,z:0}),rotation:()=>({x:0,y:0,z:0,w:1})}}};
}

test('successful admin commands are recorded and failed ones are not',()=>{
  const room={id:'crossroads',physics:{place(){},launch(){},ray:()=>null}};
  const admin=player('Gnarpy',room,'a'.repeat(24)),friend=player('Friend',room,'b'.repeat(24));
  const players=new Map([admin,friend].map(item=>[item.id,item]));
  const records=[];
  const run=createAdminCommands({players,cooldownScales:new Map(),send:(socket,message)=>socket.messages.push(message),isOpen:()=>true,record:event=>records.push(event)});
  run(admin,{type:'admin',op:'roster'});
  run(admin,{type:'admin',op:'fly',on:true});
  run(admin,{type:'admin',op:'cooldown',scale:2,target:friend.id});
  run(admin,{type:'admin',op:'kill',target:'missing'});
  run(friend,{type:'admin',op:'fly',on:true});
  assert.deepEqual(records,[
    {adminId:admin.id,op:'fly',detail:'on',gameId:'crossroads'},
    {adminId:admin.id,op:'cooldown',detail:'Friend 2x',gameId:'crossroads'}
  ]);
});

test('a failing recorder never breaks the command',()=>{
  const room={id:'crossroads',physics:{place(){},launch(){},ray:()=>null}};
  const admin=player('Gnarpy',room);
  const run=createAdminCommands({players:new Map([[admin.id,admin]]),cooldownScales:new Map(),send:(socket,message)=>socket.messages.push(message),isOpen:()=>true,record(){throw new Error('down');}});
  run(admin,{type:'admin',op:'fly',on:true});
  assert.equal(admin.actor.fly,true);
  assert.equal(admin.socket.messages.at(-1).ok,true);
});

test('audit events are sent signed and kept until the server accepts them',async()=>{
  const calls=[];let accept=false;
  const audit=createAdminAudit({origin:'https://example.test',secret,uuid:()=>'11111111-1111-1111-1111-111111111111',now:()=>1700000000000,log(){},fetchAudit:async(url,init)=>{
    calls.push({url:String(url),init});
    return {ok:accept,json:async()=>({ok:accept})};
  }});
  audit.record({adminId:'a'.repeat(24),op:'fly',detail:'on',gameId:'crossroads'});
  audit.record({adminId:5,op:'fly',detail:'on'});
  assert.equal(audit.diagnostics().pending,1);
  assert.equal(await audit.flush(),false);
  assert.equal(audit.diagnostics().pending,1);
  accept=true;
  assert.equal(await audit.flush(),true);
  assert.equal(audit.diagnostics().pending,0);
  const last=calls.at(-1);
  assert.equal(last.url,'https://example.test/api/internal/admin-audit');
  assert.equal(await verifyModerationRequest(secret,last.init.body,new Headers(last.init.headers),'admin-audit'),true);
  assert.equal(await verifyModerationRequest(secret,last.init.body,new Headers(last.init.headers),'game-stats'),false);
  assert.deepEqual(JSON.parse(last.init.body).events,[{id:'11111111-1111-1111-1111-111111111111',at:1700000000000,adminId:'a'.repeat(24),op:'fly',detail:'on',gameId:'crossroads'}]);
  await audit.close();
});
