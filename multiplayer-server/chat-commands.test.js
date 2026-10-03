import assert from 'node:assert/strict';
import test from 'node:test';
import {createAdminCommands} from './admin-commands.js';
import {createChatCommands,parseChatCommand,findPlayerByName} from './chat-commands.js';

function actorAt(x,y,z) {
  return {
    yaw:0,fly:false,vy:0,stepTarget:null,launch:{x:0,z:0},revision:0,
    body:{translation:()=>({x,y,z}),rotation:()=>({x:0,y:0,z:0,w:1})}
  };
}

function setup() {
  const killed=[];
  const room={
    id:'crossroads',
    combat:{kill:player=>killed.push(player.name)},
    physics:{
      placed:[],
      place(actor,position) {this.placed.push({actor,position});},
      ray(origin,direction) {return direction.y===-1?{timeOfImpact:3}:null;}
    }
  };
  const make=name=>({id:name+'-id',name,room,dead:false,socket:{readyState:1,messages:[]},actor:actorAt(0,0,0)});
  const admin=make('Gnarpy'),friend=make('FixtureFriend'),stranger=make('Stranger');
  const players=new Map([admin,friend,stranger].map(player=>[player.id,player]));
  const send=(socket,message)=>socket.messages.push(message);
  const isOpen=player=>player.socket.readyState===1;
  const adminCommand=createAdminCommands({players,cooldownScales:new Map(),send,isOpen});
  const run=createChatCommands({players,isOpen,adminCommand,send});
  const say=(player,text)=>run(player,{type:'chat',text});
  return {admin,friend,stranger,room,killed,say,players,isOpen};
}

test('parses only known commands that start with a question mark',()=>{
  assert.equal(parseChatCommand('?kill bob').name,'kill');
  assert.equal(parseChatCommand('?KILL bob').argument,'bob');
  assert.equal(parseChatCommand('?hello there'),null);
  assert.equal(parseChatCommand('kill bob'),null);
  assert.equal(parseChatCommand('?'),null);
});

test('finds players by exact name, case-insensitive name or unique prefix',()=>{
  const {players,isOpen}=setup();
  assert.equal(findPlayerByName(players,isOpen,'fixturefriend').player.name,'FixtureFriend');
  assert.equal(findPlayerByName(players,isOpen,'Fixture').player.name,'FixtureFriend');
  assert.ok(findPlayerByName(players,isOpen,'nobody').error);
});

test('?to teleports the admin beside the player',()=>{
  const world=setup();
  assert.equal(world.say(world.admin,'?to FixtureFriend'),true);
  assert.equal(world.room.physics.placed.at(-1).actor,world.admin.actor);
  assert.equal(world.admin.socket.messages.at(-1).type,'chat-command');
});

test('?bring moves the player to the admin',()=>{
  const world=setup();
  world.say(world.admin,'?bring fixture');
  assert.equal(world.room.physics.placed.at(-1).actor,world.friend.actor);
});

test('?kill defeats the player through combat',()=>{
  const world=setup();
  world.say(world.admin,'?kill FixtureFriend');
  assert.deepEqual(world.killed,['FixtureFriend']);
});

test('?fly toggles flight for me, for no argument and for another player',()=>{
  const world=setup();
  world.say(world.admin,'?fly me');
  assert.equal(world.admin.actor.fly,true);
  world.say(world.admin,'?fly');
  assert.equal(world.admin.actor.fly,false);
  world.say(world.admin,'?fly FixtureFriend');
  assert.equal(world.friend.actor.fly,true);
  assert.equal(world.admin.actor.fly,false);
});

test('?unfly always turns flight off for me, for no argument and for another player',()=>{
  const world=setup();
  world.say(world.admin,'?unfly');
  assert.equal(world.admin.actor.fly,false);
  world.admin.actor.fly=true;
  world.friend.actor.fly=true;
  world.say(world.admin,'?unfly me');
  assert.equal(world.admin.actor.fly,false);
  world.say(world.admin,'?unfly FixtureFriend');
  assert.equal(world.friend.actor.fly,false);
  world.say(world.admin,'?unfly FixtureFriend');
  assert.equal(world.friend.actor.fly,false);
});

test('non-admins send ordinary chat and nothing happens',()=>{
  const world=setup();
  assert.equal(world.say(world.stranger,'?kill FixtureFriend'),false);
  assert.deepEqual(world.killed,[]);
});

test('unknown players and missing arguments report an error',()=>{
  const world=setup();
  world.say(world.admin,'?kill nobody');
  assert.equal(world.admin.socket.messages.at(-1).type,'chat-error');
  world.say(world.admin,'?bring');
  assert.equal(world.admin.socket.messages.at(-1).type,'chat-error');
  world.say(world.admin,'?kill me');
  assert.equal(world.admin.socket.messages.at(-1).type,'chat-error');
  assert.deepEqual(world.killed,[]);
});

test('unknown question mark messages stay normal chat',()=>{
  const world=setup();
  assert.equal(world.say(world.admin,'?what is this game'),false);
});
