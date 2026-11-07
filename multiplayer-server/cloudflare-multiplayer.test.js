import {createServer} from 'node:http';
import {signModerationRequest,verifyModerationRequest} from './moderation-auth.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {WebSocket} from 'ws';
import {VERSION} from './physics.js';
import {handleMultiplayerTicket} from '../src/multiplayer.js';

test('Cloudflare tickets join the same Render world and synchronize two players', async () => {
  const secret=randomBytes(40).toString('hex');
  const banned=new Set();
  const accounts=createServer(async(request,response)=>{
    let body='';for await(const chunk of request)body+=chunk;
    if(request.url!=='/api/internal/moderation'||!await verifyModerationRequest(secret,body,new Headers(request.headers),'status')){response.writeHead(403);response.end();return;}
    const {ids}=JSON.parse(body);response.setHeader('Content-Type','application/json');response.end(JSON.stringify({accounts:ids.map(id=>({id,banned:banned.has(id),version:0}))}));
  });
  accounts.listen(0,'127.0.0.1');await once(accounts,'listening');
  const origin='http://127.0.0.1:'+accounts.address().port;
  const port=3267;
  const child=spawn(process.execPath,['server.js'],{
    cwd:new URL('.',import.meta.url),
    env:{...process.env,PORT:String(port),MULTIPLAYER_SECRET:secret,
      WEBSITE_ORIGIN:origin+'/',PUBLIC_ORIGIN:'https://epikblox-website.onrender.com',MONGODB_URI:''},
    stdio:['ignore','pipe','pipe']
  });
  const clients=[];
  const base='http://127.0.0.1:'+port;
  let activityReader,activityText='';
  async function activityUntil(predicate){
    for(;;){const boundary=activityText.indexOf('\n\n');if(boundary>=0){const frame=activityText.slice(0,boundary);activityText=activityText.slice(boundary+2);if(frame.startsWith('data: ')){const data=JSON.parse(frame.slice(6));if(predicate(data))return data;}continue;}const chunk=await activityReader.read();if(chunk.done)throw new Error('Activity ended early');activityText+=new TextDecoder().decode(chunk.value);}
  }

  async function connect(id,game='crossroads') {
    // Use the production Cloudflare ticket handler with fixture identities.
    const response=await handleMultiplayerTicket(
      new Request(origin+'/api/multiplayer-ticket?game='+game,{method:'POST',headers:{Origin:origin,'User-Agent':'EpikbloxApp/Desktop/0.3.5'}}),
      {MULTIPLAYER_SECRET:secret,MULTIPLAYER_URL:'wss://epikblox-website.onrender.com/'},
      async()=>({_id:id,username:id,data:{},policyAcceptance:{version:"2026-10-12"}})
    );
    assert.equal(response.status,200);
    const {token}=await response.json();
    const socket=new WebSocket(base.replace('http:','ws:')+'/',{headers:{Origin:origin}});
    const messages=[];
    const client={socket,messages};
    clients.push(client);
    socket.on('message',raw=>messages.push(JSON.parse(raw)));
    await once(socket,'open',{signal:AbortSignal.timeout(5000)});
    socket.send(JSON.stringify({type:'join',version:VERSION,token}));
    client.welcome=await waitFor(client,message=>message.type==='welcome');
    return client;
  }

  function waitFor(client,predicate) {
    const seen=client.messages.find(predicate);
    if(seen)return Promise.resolve(seen);
    return new Promise((resolve,reject)=>{
      const finish=(error,value)=>{
        clearTimeout(timer);
        client.socket.off('message',receive);
        client.socket.off('close',closed);
        error?reject(error):resolve(value);
      };
      const receive=raw=>{const value=JSON.parse(raw);if(predicate(value))finish(null,value);};
      const closed=code=>finish(new Error('Connection closed: '+code));
      const timer=setTimeout(()=>finish(new Error('Multiplayer message timed out')),5000);
      client.socket.on('message',receive);
      client.socket.on('close',closed);
    });
  }

  try {
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error('Server startup timed out')),10000);
      child.stdout.on('data',data=>{
        if(String(data).includes('is ready')){clearTimeout(timer);resolve();}
      });
      child.once('exit',code=>{clearTimeout(timer);reject(new Error('Server exited: '+code));});
    });

    const activityResponse=await fetch(base+'/activity');assert.equal(activityResponse.headers.get('Content-Type'),'text/event-stream; charset=utf-8');activityReader=activityResponse.body.getReader();await activityUntil(data=>data.games.every(game=>game.players===0));
    const first=await connect('FixturePlayerOne');
    const second=await connect('FixturePlayerTwo');
    await activityUntil(data=>data.games.find(game=>game.id==='crossroads').players===2);
    assert.deepEqual(second.welcome.players.map(player=>player.id).sort(),['FixturePlayerOne','FixturePlayerTwo']);
    await waitFor(first,message=>message.type==='join'&&message.player.id==='FixturePlayerTwo');

    await waitFor(first,m=>m.type==='world'&&m.players.some(p=>p.id==='FixturePlayerOne'&&p.state==='Idle'&&p.grounded));
    first.socket.send(JSON.stringify({type:'chat',text:'/e dance',clip:'forged'}));
    assert.equal((await waitFor(first,m=>m.type==='chat-command')).command,'dance');
    const dancing=await waitFor(second,m=>m.type==='world'&&m.players.some(p=>p.id==='FixturePlayerOne'&&p.emote));
    const emote=dancing.players.find(p=>p.id==='FixturePlayerOne').emote;
    assert(Number.isSafeInteger(emote.clip)&&emote.n===1);
    assert(!second.messages.some(m=>m.type==='chat'&&m.text==='/e dance'));
    const viewer=await connect('DanceViewer');
    assert.equal(viewer.welcome.players.find(p=>p.id==='FixturePlayerOne').emote.clip,emote.clip);
    viewer.socket.close();await once(viewer.socket,'close');

    first.socket.send(JSON.stringify({type:'input',revision:(first.messages.filter(m=>m.type==='world').at(-1)||first.welcome).players.find(p=>p.id===first.welcome.id).revision,frames:[{n:1,x:1,z:0,j:false}]}));
    const world=await waitFor(second,message=>message.type==='world'&&
      message.players.some(player=>player.id==='FixturePlayerOne'&&player.ack===1));
    assert.equal(world.players.length,2);
    assert.equal(world.players.find(p=>p.id==='FixturePlayerOne').emote,null,'movement cancels the dance for other players');
    await new Promise(resolve=>setTimeout(resolve,1500));

    first.socket.send(JSON.stringify({type:'chat',text:'Hello friends!',name:'Bustus',id:'forged',admin:true}));
    const chat=await waitFor(second,message=>message.type==='chat');
    assert.deepEqual(chat,{type:'chat',id:'FixturePlayerOne',name:'FixturePlayerOne',text:'Hello friends!'});
    await waitFor(first,message=>message.type==='chat');
    first.socket.send(JSON.stringify({type:'chat',text:'Too soon'}));
    assert.match((await waitFor(first,message=>message.type==='chat-error')).message,/Wait/);
    second.socket.send(JSON.stringify({type:'chat',text:'%66uck',filtered:true}));
    for(const client of [first,second])assert.equal((await waitFor(client,message=>message.type==='chat'&&message.id==='FixturePlayerTwo')).text,'######');
    second.socket.send(JSON.stringify({type:'input',revision:(second.messages.filter(m=>m.type==='world').at(-1)||second.welcome).players.find(p=>p.id===second.welcome.id).revision,frames:[{n:2,x:0,z:0,j:false}]}));
    await waitFor(first,message=>message.type==='world'&&message.players.some(p=>p.id==='FixturePlayerTwo'&&p.ack===2));
    assert.equal(first.messages.filter(message=>message.type==='chat-error').length,1,'spam errors stay with the sender');
    assert.equal(second.messages.filter(message=>message.type==='chat').length,2,'masked messages reach everyone, while throttled messages do not');
    assert.equal(second.messages.filter(message=>message.type==='chat-error').length,0,'masked messages are accepted');

    const doom=await connect('Gnarpy','doomspire');
    const moon=await connect('MoonPlayer','moon-falling');
    assert.equal(doom.welcome.gameId,'doomspire');assert.equal(moon.welcome.gameId,'moon-falling');
    assert.deepEqual(doom.welcome.players.map(p=>p.id),['Gnarpy']);
    assert.deepEqual(moon.welcome.players.map(p=>p.id),['MoonPlayer']);
    moon.socket.send(JSON.stringify({type:'chat',text:'Hello from the moon'}));
    await waitFor(moon,message=>message.type==='chat');
    assert(!first.messages.some(message=>message.type==='chat'&&message.id==='MoonPlayer'),'chat stays inside its game');
    doom.socket.send(JSON.stringify({type:'tool',op:'equip',slot:5}));
    await waitFor(doom,m=>m.type==='combat'&&m.op==='equip'&&m.slot===5);
    for(let i=0;i<8;i++)doom.socket.send(JSON.stringify({type:'tool',op:'use',aim:[0,0,1],cooldown:0,nextUse:0,admin:true}));
    doom.socket.send(JSON.stringify({type:'input',revision:(doom.messages.filter(m=>m.type==='world').at(-1)||doom.welcome).players.find(p=>p.id===doom.welcome.id).revision,frames:[{n:30,x:0,z:0,j:false}]}));
    const fired=await waitFor(doom,m=>m.type==='world'&&m.players.some(p=>p.id==='Gnarpy'&&p.ack===30));
    assert.equal(doom.messages.filter(m=>m.type==='combat'&&m.op==='projectile').length,1,'former exception cannot burst-fire bombs');
    assert(fired.players.find(p=>p.id==='Gnarpy').reload>0);
    doom.socket.close();await once(doom.socket,'close');
    const reconnected=await connect('Gnarpy','doomspire');
    assert(reconnected.welcome.players.find(p=>p.id==='Gnarpy').reload>0,'reconnecting keeps the cooldown');
    reconnected.socket.send(JSON.stringify({type:'tool',op:'use',aim:[0,0,1],cooldown:0}));
    reconnected.socket.send(JSON.stringify({type:'input',revision:(reconnected.messages.filter(m=>m.type==='world').at(-1)||reconnected.welcome).players.find(p=>p.id===reconnected.welcome.id).revision,frames:[{n:31,x:0,z:0,j:false}]}));
    await waitFor(reconnected,m=>m.type==='world'&&m.players.some(p=>p.id==='Gnarpy'&&p.ack===31));
    assert.equal(reconnected.messages.filter(m=>m.type==='combat'&&m.op==='projectile').length,0,'reconnecting cannot fire early');
    moon.socket.send(JSON.stringify({type:'tool',op:'equip',slot:5}));
    moon.socket.send(JSON.stringify({type:'input',revision:(moon.messages.filter(m=>m.type==='world').at(-1)||moon.welcome).players.find(p=>p.id===moon.welcome.id).revision,frames:[{n:20,x:0,z:0,j:false}]}));
    const moonWorld=await waitFor(moon,m=>m.type==='world'&&m.players.some(p=>p.ack===20));
    assert.equal(moonWorld.players.length,1);assert.equal(moonWorld.players[0].equipped,0);
    assert(!first.messages.some(m=>m.player?.id==='Gnarpy'||m.id==='Gnarpy'));
    for(const game of ['fencing','midnight-sword-fight','speeding-wall','terrian-test']){
      const client=await connect('NewPlayer'+game,game);assert.equal(client.welcome.gameId,game);assert.equal(client.welcome.players.length,1);
      client.socket.send(JSON.stringify({type:'input',revision:(client.messages.filter(m=>m.type==='world').at(-1)||client.welcome).players.find(p=>p.id===client.welcome.id).revision,frames:[{n:1,x:1,z:0,j:false}]}));
      await waitFor(client,m=>m.type==='world'&&m.players.some(p=>p.ack===1));
    }
    const health=await (await fetch(base+'/health')).json();
    assert.deepEqual(health.games.map(g=>g.id),['crossroads','doomspire','moon-falling','fencing','midnight-sword-fight','speeding-wall','terrian-test','teapots-of-doom']);
    assert.equal(health.accounts,'cloudflare');
    assert.equal(health.website,origin);
    assert.equal(health.players,8);
    const page=await fetch(base+'/games?from=render',{redirect:'manual'});
    assert.equal(page.status,302);
    assert.equal(page.headers.get('location'),origin+'/games?from=render');

    const closed=once(first.socket,'close');
    banned.add('FixturePlayerOne');
    const body=JSON.stringify({ids:['FixturePlayerOne'],banned:true});
    const headers=await signModerationRequest(secret,body,'invalidate');
    assert.equal((await fetch(base+'/internal/moderation',{method:'POST',headers,body})).status,204);
    assert.equal((await closed)[0],4003);
    await waitFor(second,message=>message.type==='leave'&&message.id==='FixturePlayerOne');
    await activityUntil(data=>data.games.find(game=>game.id==='crossroads').players===1);
    second.socket.close();await once(second.socket,'close');
    await activityUntil(data=>data.games.find(game=>game.id==='crossroads').players===0);
    await assert.rejects(()=>connect('FixturePlayerOne'),/Connection closed: 4003/);
    assert.equal((await fetch(base+'/internal/moderation',{method:'POST',headers:{'Content-Type':'application/json'},body})).status,403);
  } finally {
    await activityReader?.cancel();
    for(const {socket} of clients)socket.terminate();
    child.kill('SIGTERM');
    await once(child,'exit');
    accounts.closeAllConnections();await new Promise(resolve=>accounts.close(resolve));
  }
});
