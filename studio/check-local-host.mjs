// Headless acceptance of the standalone SQLite development host. Two real WS
// clients exercise its normal signed ticket and authoritative script path.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const require=createRequire(new URL('../multiplayer-server/package.json',import.meta.url));
const WebSocket=require('ws');
const template=JSON.parse(await readFile(new URL('./templates/join-beacon.json',import.meta.url)));
const data=await mkdtemp(join(tmpdir(),'Epik SQLite host & restart-'));
const sqlite=join(data,'places.sqlite'),sockets=new Set();
const thumbnail='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/MDoAAAAASUVORK5CYII=';
let host,output='',origin;

async function wait(fn,why,timeout=20000){
  const end=Date.now()+timeout;
  while(Date.now()<end){
    const value=fn();if(value)return value;
    if(host?.exitCode!=null)throw Error('Local host exited '+host.exitCode+' during '+why);
    await sleep(30);
  }
  throw Error('Timed out during '+why);
}
async function ports(){
  // Reserve consecutive loopback ports. Release them immediately before spawn.
  for(let i=0;i<12;i++){
    const first=createServer(),second=createServer();
    try{
      first.listen(0,'127.0.0.1');await once(first,'listening');
      const p=first.address().port;if(p>65534)continue;
      second.listen(p+1,'127.0.0.1');await once(second,'listening');return p;
    }catch(e){if(e.code!=='EADDRINUSE')throw e;}
    finally{for(const s of [first,second])if(s.listening)await new Promise(r=>s.close(r));}
  }
  throw Error('No loopback port pair available.');
}
async function start(){
  const port=await ports();origin='http://127.0.0.1:'+port;output='';
  // No --runtime: the server starts normally without a GUI or dummy client.
  host=spawn(process.execPath,['studio/local-server.mjs','--sqlite='+sqlite,'--port='+port],{
    cwd:root,stdio:['pipe','pipe','pipe'],windowsHide:true,
  });
  for(const stream of [host.stdout,host.stderr])stream.on('data',chunk=>{output=(output+chunk).slice(-24000);});
  await wait(()=>output.includes('Commands: '),'host startup');
  const status=await fetch(origin+'/api/local/status');assert.equal(status.status,200);
  assert.equal((await status.json()).storage,'sqlite');
}
async function stop(){
  for(const s of sockets){if(s.readyState===WebSocket.OPEN){const ended=once(s,'close');s.close();await ended;}}
  sockets.clear();
  if(!host||host.exitCode!=null)return;
  const done=once(host,'exit'),timer=setTimeout(()=>host.kill(),12000);
  host.stdin.end('quit\n');
  try{assert.equal((await done)[0],0,'Host shut down cleanly');}finally{clearTimeout(timer);}
}
async function sign(name){
  const code=new RegExp(name+' sign-in code: ([\\w-]+)').exec(output)?.[1];assert.ok(code);
  const res=await fetch(origin+'/login',{method:'POST',redirect:'manual',headers:{Origin:origin},body:new URLSearchParams({identifier:name,password:code})});
  assert.equal(res.status,303);return res.headers.getSetCookie()[0].split(';')[0];
}
async function request(path,cookie,method='GET',body,expected=200){
  const res=await fetch(origin+path,{method,headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json','User-Agent':'EpikbloxApp/Desktop/0.4.9'},...(body?{body:JSON.stringify(body)}:{})});
  assert.equal(res.status,expected,method+' '+path);return res.json();
}
async function connect(cookie,gameId){
  const ticket=await request('/api/multiplayer-ticket?game='+encodeURIComponent(gameId),cookie,'POST');
  const ws=new WebSocket(ticket.server,{origin});sockets.add(ws);
  const messages=[];
  ws.on('message',m=>{messages.push(JSON.parse(m));if(messages.length>300)messages.shift();});
  await once(ws,'open');ws.send(JSON.stringify({type:'join',version:13,token:ticket.token}));
  async function receive(fn){
    return wait(()=>{const i=messages.findIndex(fn);if(i>=0)return messages.splice(i,1)[0];if(ws.readyState===WebSocket.CLOSED)throw Error('Game connection closed before expected message.');},'published gameplay message');
  }
  const welcome=await receive(m=>m.type==='welcome');
  assert.equal(welcome.gameId,gameId);assert(welcome.clientScripts.some(s=>s.op==='show'));
  assert(!JSON.stringify(welcome).includes('on PlayerAdded'));
  return {receive,welcome};
}
try{
  await start();
  const creator=await sign('StudioCreator'),guest=await sign('StudioGuest');
  const draft=await request('/api/build/v3/games',creator,'POST',{name:'Local restart check'},201);
  const route='/api/build/v3/games/'+draft.id;
  const saved=await request(route,creator,'PUT',{name:draft.name,revision:draft.revision,world:template});
  const fresh=await request(route,creator);assert.deepEqual(fresh.world.scripts,template.scripts);
  const preview=await request(route+'/preview',creator,'POST',{name:draft.name,revision:saved.revision,world:template},201);
  await request('/api/build/previews/'+preview.id,guest,'GET',undefined,404);
  await request('/api/build/previews/'+preview.id+'/stop',creator,'POST',{});
  await request('/api/build/previews/'+preview.id,creator,'GET',undefined,404);
  const publication=await request(route+'/publish',creator,'POST',{name:draft.name,revision:saved.revision,world:template,thumbnail});
  const gameId='community:'+publication.placeId+':'+publication.revision;
  const mapPath='/api/community-games/'+publication.placeId+'/map?revision='+publication.revision;
  const map=await request(mapPath,creator);const beacon=map.parts.findIndex(part=>part.id==='beacon');assert(beacon>=0);
  const isColor=(world,color)=>world.parts?.some(part=>part.id===beacon&&part.color===color);
  const first=await connect(creator,gameId);assert(isColor(first.welcome.world,'#45b86c'));
  const second=await connect(guest,gameId);assert(isColor(second.welcome.world,'#0088ff'));assert.equal(second.welcome.players.length,2);
  await first.receive(m=>m.type==='world' && isColor(m,'#0088ff'));
  await stop();await start();
  const newCookie=await sign('StudioCreator');const reopened=await request(route,newCookie);
  assert.equal(reopened.revision,publication.revision);assert.deepEqual(reopened.world.scripts,template.scripts);
  const durable=await request(mapPath,newCookie);assert.deepEqual(durable.parts,map.parts);
  const joined=await connect(newCookie,gameId);assert(isColor(joined.welcome.world,'#45b86c'));
  console.log(JSON.stringify({provider:'sqlite',twoSignedWebSockets:true,replicatedBeacon:true,stoppedPreview:true,savedRevision:publication.revision,restartedHostAndServer:true,rejoinedGame:gameId}));
}finally{
  try{await stop();}finally{await rm(data,{force:true,recursive:true,maxRetries:5});}
}
