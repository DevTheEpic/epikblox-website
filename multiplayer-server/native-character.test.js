import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {WebSocket} from 'ws';
import {handleMultiplayerTicket} from '../src/multiplayer.js';
import {VERSION} from './physics.js';
import {NativePhysics} from './native-physics.js';

test('native avatar records accept legacy, animated, corpse and authored tool snapshots',()=>{
  const body={setTranslation(){},setRotation(){},setNextKinematicTranslation(){},setNextKinematicRotation(){}};
  const actor={id:'player',body,velocity:{y:0},time:0};
  const host={handles:new Map([[1,actor]]),events:[],toolIds:new Set(['tool-1'])};
  const accept=line=>NativePhysics.prototype.receive.call(host,line);
  accept('@A 1 0 2 0 0 0 0 0 100 1');
  assert.equal(actor.state,'Idle');
  accept('@A 1 0 2 0 4 0 0 0 97 1 0.2 -0.3 0.5 -0.5');
  assert.deepEqual(actor.jointAngles,[.2,-.3,.5,-.5]);
  assert.equal(actor.state,'Walk');
  accept('@H 1 tool-1');assert.equal(actor.heldTool,'tool-1');
  accept('@H 1 unknown');assert.equal(actor.heldTool,null);
  const transforms=Array.from({length:6},(_,i)=>[i,3,10,0,0,0,1]).flat();
  accept('@R 1 '+transforms.join(' '));
  assert.deepEqual(actor.deathPose,transforms);
});

test('the native room reports equipped authored tools and clears them on unequip',{skip:!process.env.EPIKBLOX_OPENRBX_HOST,timeout:40000},async t=>{
  const {default:R}=await import('@dimforge/rapier3d-compat');
  await R.init();
  const item=(id,parent,klass,name,properties=[])=>({id,parent,class:klass,properties:[['string','Name',name],...properties]});
  const floor={p:[0,0,0],s:[100,2,100],q:[0,0,0,1],shape:1,solid:true,anchored:true};
  const map={parts:[floor],spawns:[[0,1,0]],classicPartRefs:['floor']};
  const scene={objects:[
    item('world',null,'Workspace','Workspace'),
    item('floor','world','Part','Floor',[['Vector3','size',floor.s],['bool','Anchored',true]]),
    item('kit',null,'StarterPack','StarterPack'), item('signal','kit','Tool','Signal Light'),
    item('handle','signal','Part','Handle',[['Vector3','size',[1,2,1]]])
  ],images:{}};
  const physics=new NativePhysics(R,map,process.env.EPIKBLOX_OPENRBX_HOST,scene);
  t.after(()=>physics.dispose());await physics.open();
  const first={actor:physics.add('Alice',[-4,2,0],false,{name:'Alice',playerId:1})};
  const second={actor:physics.add('Ben',[4,2,0],false,{name:'Ben',playerId:2})};
  for(let i=0;i<4;i++)await physics.stepNative();
  physics.useTool(first,{op:'equip',tool:'signal'});
  for(let i=0;i<4;i++)await physics.stepNative();
  assert.equal(first.actor.heldTool,'signal');assert.ok(!second.actor.heldTool);
  physics.useTool(first,{op:'equip',tool:'invented'});
  for(let i=0;i<3;i++)await physics.stepNative();
  assert.equal(first.actor.heldTool,'signal');
  physics.useTool(first,{op:'equip',tool:'-'});
  for(let i=0;i<3;i++)await physics.stepNative();
  assert.equal(first.actor.heldTool,null);
});

test('two clients in a native Crossroads room exchange poses, equipment, death and respawn',{skip:!process.env.EPIKBLOX_OPENRBX_HOST,timeout:90000},async t=>{
  const secret=randomBytes(40).toString('hex');
  const accounts=createServer(async(req,res)=>{
    let body='';for await(const chunk of req)body+=chunk;
    const data=JSON.parse(body||'{}');
    res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify(data.ids?{accounts:data.ids.map(id=>({id,banned:false,version:0}))}:{ok:true}));
  });
  accounts.listen(0,'127.0.0.1');await once(accounts,'listening');
  t.after(()=>accounts.close());
  const origin='http://127.0.0.1:'+accounts.address().port;
  const probe=createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');
  const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
  const server=spawn(process.execPath,['server.js'],{cwd:new URL('.',import.meta.url),env:{...process.env,PORT:String(port),MULTIPLAYER_SECRET:secret,WEBSITE_ORIGIN:origin,MONGODB_URI:''},windowsHide:true,stdio:['ignore','pipe','pipe']});
  t.after(()=>server.kill());let log='';
  server.stderr.on('data',s=>log+=s);
  await new Promise((resolve,reject)=>{
    const deadline=setTimeout(()=>reject(Error('Server startup: '+log)),18000);
    server.stdout.on('data',s=>{if(String(s).includes('is ready')){clearTimeout(deadline);resolve();}});
    server.once('exit',code=>{clearTimeout(deadline);reject(Error('Server exit '+code+': '+log));});
  });
  async function join(number){
    const ticket=await handleMultiplayerTicket(new Request(origin+'/api/multiplayer-ticket?game=crossroads',{method:'POST',headers:{Origin:origin,'User-Agent':'EpikbloxApp/Desktop/1.290.11422'}}),{MULTIPLAYER_SECRET:secret,MULTIPLAYER_URL:'wss://epikblox-website.onrender.com/'},async()=>({_id:'fixture-'+number,username:'Fixture'+number,playerId:number,data:{},policyAcceptance:{version:'2026-10-12'}}));
    assert.equal(ticket.status,200);
    const {token}=await ticket.json();
    const socket=new WebSocket('ws://127.0.0.1:'+port+'/', ['epikblox-v1','epikblox-ticket.'+token],{headers:{Origin:origin}});
    t.after(()=>socket.terminate());
    const messages=[];socket.on('message',raw=>messages.push(JSON.parse(raw)));
    await once(socket,'open',{signal:AbortSignal.timeout(10000)});
    const send=packet=>socket.send(JSON.stringify(packet));
    async function wait(predicate,from=0){
      const end=Date.now()+14000;
      while(Date.now()<end){
        const found=messages.slice(from).find(predicate);if(found)return found;
        if(socket.readyState===WebSocket.CLOSED)throw Error('Socket closed: '+log);
        await new Promise(r=>setTimeout(r,20));
      }
      throw Error('Timed out waiting for '+predicate+'; last types '+messages.slice(-6).map(p=>p.type)+' '+log);
    }
    send({type:'join',version:VERSION,token});
    const welcome=await wait(m=>m.type==='welcome');
    assert.equal(welcome.physicsEngine,'openrbx-2007');
    return {send,wait,welcome,messages,socket};
  }
  const a=await join(1),b=await join(2);
  const who=m=>m.type==='world' && m.players.find(p=>p.name==='Fixture1');
  const initial=who(await b.wait(m=>who(m)?.jointAngles?.length===4));
  a.send({type:'tool',op:'equip',slot:2,equipSeq:1});
  await b.wait(m=>who(m)?.equipped===2);
  const pose=[.45,-.75,.25,-1.25];
  a.send({type:'input',revision:initial.revision,frames:[{n:1,x:0,z:-1,j:false}],pose});
  const visible=await b.wait(m=>who(m)?.jointAngles?.[3]===pose[3]);
  assert.deepEqual(who(visible).jointAngles,pose);
  const native=who(await b.wait(m=>who(m)?.jointAngles?.length===4 && who(m).jointAngles[3]!==pose[3],b.messages.length));
  assert.equal(native.dead,false);
  const from=b.messages.length;
  a.send({type:'tool',op:'reset'});
  const dead=who(await b.wait(m=>who(m)?.dead && who(m)?.deathPose?.length===42,from));
  assert.equal(dead.health,0);assert.equal(dead.heldTool,null);
  const second=who(await b.wait(m=>who(m)?.dead && who(m)?.deathPose?.some((n,i)=>Math.abs(n-dead.deathPose[i])>.025),b.messages.length));
  assert.ok(second.deathPose.every(Number.isFinite));
  const alive=who(await b.wait(m=>who(m)?.dead===false && who(m)?.revision>initial.revision,from));
  assert.equal(alive.health,100);assert.equal(alive.equipped,0);assert.equal(alive.deathPose,undefined);
  a.send({type:'input',revision:alive.revision,frames:[{n:2,x:0,z:0,j:false}],pose:[0,0,0,9000]});
  const [code]=await once(a.socket,'close',{signal:AbortSignal.timeout(5000)});assert.equal(code,1008);
});
