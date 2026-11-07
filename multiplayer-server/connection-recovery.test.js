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

test('account service outage pauses and resumes the same multiplayer connection and still enforces bans', async () => {
  const secret=randomBytes(40).toString('hex');
  const banned=new Set();let unavailable=false;
  const accounts=createServer(async(request,response)=>{
    let body='';for await(const chunk of request)body+=chunk;
    if(request.url!=='/api/internal/moderation'||!await verifyModerationRequest(secret,body,new Headers(request.headers),'status')){response.writeHead(403);response.end();return;}
    if(unavailable){response.writeHead(503);response.end();return;}
    const {ids}=JSON.parse(body);response.setHeader('Content-Type','application/json');response.end(JSON.stringify({accounts:ids.map(id=>({id,banned:banned.has(id),version:0}))}));
  });
  accounts.listen(0,'127.0.0.1');await once(accounts,'listening');
  const origin='http://127.0.0.1:'+accounts.address().port;
  const port=3268;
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

  function waitFor(client,predicate,timeout=5000) {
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
      const timer=setTimeout(()=>finish(new Error('Multiplayer message timed out')),timeout);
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

    const first=await connect('FixtureRecovery');
    await waitFor(first,m=>m.type==='world'&&m.players.some(p=>p.state==='Idle'&&p.grounded));
    unavailable=true;first.messages.length=0;
    const held=await waitFor(first,m=>m.type==='world'&&m.players.some(p=>p.accountPaused),75000);
    const original=held.players.find(p=>p.id==='FixtureRecovery');
    assert.equal(first.socket.readyState,WebSocket.OPEN,'the original socket remains connected during an outage');
    const offset=first.messages.length;
    first.socket.send(JSON.stringify({type:'input',revision:(first.messages.filter(m=>m.type==='world').at(-1)||first.welcome).players.find(p=>p.id===first.welcome.id).revision,frames:[{n:99,x:1,z:0,j:true}]}));
    first.socket.send(JSON.stringify({type:'tool',op:'equip',slot:1}));
    first.socket.send(JSON.stringify({type:'chat',text:'Cannot send while unverified'}));
    await new Promise(resolve=>setTimeout(resolve,200));
    const latest=first.messages.filter(m=>m.type==='world').at(-1).players.find(p=>p.id==='FixtureRecovery');
    assert.deepEqual(latest.p,original.p);assert.equal(latest.ack,original.ack);assert.equal(latest.equipped,0);
    assert(!first.messages.slice(offset).some(m=>m.type==='chat'));
    unavailable=false;
    const resumed=await waitFor(first,m=>m.type==='world'&&m.players.some(p=>p.id==='FixtureRecovery'&&p.accountPaused===false&&p.revision>original.revision),10000);
    assert(resumed);assert.equal(first.socket.readyState,WebSocket.OPEN);
    first.socket.send(JSON.stringify({type:'input',revision:(first.messages.filter(m=>m.type==='world').at(-1)||first.welcome).players.find(p=>p.id===first.welcome.id).revision,frames:[{n:100,x:1,z:0,j:false}]}));
    await waitFor(first,m=>m.type==='world'&&m.players.some(p=>p.ack===100));
    banned.add('FixtureRecovery');await once(first.socket,'close',{signal:AbortSignal.timeout(10000)});
    assert.equal(first.socket._closeCode,4003);
  }finally{
    for(const client of clients)client.socket.terminate();
    child.kill('SIGTERM');accounts.closeAllConnections();accounts.close();
  }
});
