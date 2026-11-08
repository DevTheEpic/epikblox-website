// Headless acceptance of the standalone SQLite development host. Two real WS
// clients exercise its normal signed ticket and authoritative script path.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile} from 'node:fs/promises';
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
const fixtureArg=process.argv.slice(2).find(arg=>arg.startsWith('--avatar-fixture='));
const fixturePath=fixtureArg?.slice('--avatar-fixture='.length);
if(fixtureArg&&!fixturePath)throw Error('Supply the extracted fixed avatar fixture directory.');
const outfit=process.argv.slice(2).find(arg=>arg.startsWith('--outfit='))?.slice('--outfit='.length)||'full';
assert(['full','body','pants','shirt','plush','visor'].includes(outfit));
if(outfit!=='full'&&!fixturePath)throw Error('Selecting an outfit requires a verified fixture.');
const visor='2026-epikblox-visor';
const outfitAssets=[
  {id:'b0e92628-0789-444a-aa06-d84ac97954e4',type:'pants',route:'image'},
  {id:'cf8dd489-02b7-48f7-b42c-4967a18e18cc',type:'shirt',route:'image'},
  {id:'b86b61ea-e294-4452-aed9-59fd3c7c5d5b',type:'plush',route:'model'},
  {id:visor,type:'visor',route:'/assets/accessories/'+visor+'.glb'},
].map(asset=>({...asset,route:asset.route.startsWith('/')?asset.route:'/api/catalog/creations/'+asset.id+'/'+asset.route}));
function expectedIds(enabled){
  if(!enabled)return [];
  return outfitAssets.filter(asset=>outfit==='full'||asset.type===outfit).map(asset=>asset.id).sort();
}
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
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
async function start(useFixture=false){
  const port=await ports();origin='http://127.0.0.1:'+port;output='';
  // No --runtime: the server starts normally without a GUI or dummy client.
  host=spawn(process.execPath,['studio/local-server.mjs','--sqlite='+sqlite,'--port='+port,...(useFixture?[fixtureArg,'--outfit='+outfit]:[])],{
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
async function checkFixtureInputRejection(){
  const {loadAvatarReplay}=await import('./avatar-replay.mjs');
  const bad=join(data,'tampered');
  await mkdir(bad);
  await writeFile(join(bad,'manifest.json'),JSON.stringify([{id:'../../local-records',bytes:1}]));
  await assert.rejects(loadAvatarReplay(bad),/manifest\.json/);
  if(!fixturePath)return;
  // These are disposable copies of the original reproducer, altered one at a time.
  for(const name of ['manifest.json','profile.json',...outfitAssets.map(asset=>
    asset.id+(['plush','visor'].includes(asset.type)?'.glb':'.png'))]){
    await copyFile(join(fixturePath,name),join(bad,name));
  }
  const pants=outfitAssets.find(asset=>asset.type==='pants').id+'.png';
  const image=await readFile(join(bad,pants));
  image[image.length-1]^=1;
  await writeFile(join(bad,pants),image);
  await assert.rejects(loadAvatarReplay(bad),/Offline avatar file/);
  await rm(join(bad,pants));
  await assert.rejects(loadAvatarReplay(bad),/Offline avatar file/);
  if(process.platform!=='win32'){
    await symlink(join(fixturePath,pants),join(bad,pants));
    await assert.rejects(loadAvatarReplay(bad),/Offline avatar file/);
    await rm(join(bad,pants));
  }
  await copyFile(join(fixturePath,pants),join(bad,pants));
  await assert.rejects(loadAvatarReplay(bad,join(bad,'app.exe')),/visor/);
  const profile=await readFile(join(bad,'profile.json'));
  profile[profile.length-1]^=1;
  await writeFile(join(bad,'profile.json'),profile);
  await assert.rejects(loadAvatarReplay(bad),/profile\.json/);
}
async function checkLocalIdentities(creator,guest,usesFixture){
  const manifest=usesFixture?await readFile(join(fixturePath,'manifest.json')):null;
  if(manifest)assert.equal(hash(manifest),'d4d361b1a252e497a0a1c2eb5eae4127db2bb36cd21d8d653f47703399f492e1');
  const items=manifest?JSON.parse(manifest):[];
  const accountCode=/StudioCreator sign-in code: ([\w-]+)/.exec(output)[1];
  const realLogin=await fetch(origin+'/login',{method:'POST',redirect:'manual',headers:{Origin:origin},
    body:new URLSearchParams({identifier:'Bustus',password:accountCode})});
  assert.equal(realLogin.status,401);
  assert.equal(realLogin.headers.get('set-cookie'),null);
  assert.equal((await fetch(origin+'/api/avatar-profile?user=Bustus',{headers:{Cookie:creator}})).status,404);
  for(const [name,id,token,canBuild] of [['StudioCreator',1,creator,true],['StudioGuest',2,guest,false]]){
    const me=await request('/api/me',token);
    assert.equal(me.username,name);assert.equal(me.playerId,id);assert.equal(me.canBuild,canBuild);
    assert.deepEqual(me.data,{});
    const {profile}=await request('/api/avatar-profile?user='+name,guest);
    assert.equal(profile.username,name);assert.equal(profile.playerId,id);
    assert.deepEqual([...profile.equippedItems].sort(),expectedIds(usesFixture&&id===1));
  }
  const anonymous=await fetch(origin+'/api/avatar-profile?user=StudioCreator');
  assert.equal(anonymous.status,200);
  assert.deepEqual((await anonymous.json()).profile.equippedItems,[]);
  await request('/api/build/v3/games',guest,'POST',{name:'Not owned'},403);
  for(const path of ['/api/catalog/buy','/api/avatar/equip']){
    await request(path,creator,'POST',{itemId:visor,equipped:true},404);
  }
  for(const path of ['/manifest.json','/profile.json','/assets/accessories/SHA256SUMS.txt',
                     '/api/catalog/creations/unknown/image','/api/catalog/creations/%2e%2e%2fmanifest.json/model']){
    const result=await fetch(origin+path,{headers:{Cookie:guest}});
    assert.equal(result.status,404,'Unexpected readable path '+path);
  }
  for(const asset of outfitAssets){
    const served=await fetch(origin+asset.route,{headers:{Cookie:guest}});
    assert.equal(served.status,usesFixture?200:404,asset.route);
    if(usesFixture){
      const unsigned=await fetch(origin+asset.route);
      assert.equal(unsigned.status,401,'Fixture assets require a local session');
      const bytes=Buffer.from(await served.arrayBuffer()),entry=items.find(item=>item.id===asset.id);
      assert.equal(bytes.length,entry.bytes);assert.equal(hash(bytes),entry.sha256);
      const foreign=await fetch(origin+asset.route,{headers:{Origin:'https://example.invalid',Cookie:guest}});
      assert.equal(foreign.status,403);
      const write=await fetch(origin+asset.route,{method:'POST',headers:{Origin:origin,Cookie:creator}});
      assert([404,405].includes(write.status),'Fixture must be read-only');
    }
  }
}
function checkReplicatedOutfits(players,usesFixture){
  assert.equal(players.length,2);
  const creator=players.find(player=>player.name==='StudioCreator'&&player.playerId===1);
  const guest=players.find(player=>player.name==='StudioGuest'&&player.playerId===2);
  assert(creator&&guest,'Expected two distinct local players in the same room');
  assert.deepEqual(guest.equippedItems,[]);
  assert.deepEqual([...creator.equippedItems].sort(),expectedIds(usesFixture));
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
  await checkFixtureInputRejection();
  await start(Boolean(fixturePath));
  const creator=await sign('StudioCreator'),guest=await sign('StudioGuest');
  await checkLocalIdentities(creator,guest,Boolean(fixturePath));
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
  const second=await connect(guest,gameId);assert(isColor(second.welcome.world,'#0088ff'));checkReplicatedOutfits(second.welcome.players,Boolean(fixturePath));
  await first.receive(m=>m.type==='world' && isColor(m,'#0088ff'));
  await stop();await start();
  const newCookie=await sign('StudioCreator');
  assert.equal((await request('/api/me',creator)).loggedIn,false);
  await checkLocalIdentities(newCookie,await sign('StudioGuest'),false);
  const reopened=await request(route,newCookie);
  assert.equal(reopened.revision,publication.revision);assert.deepEqual(reopened.world.scripts,template.scripts);
  const durable=await request(mapPath,newCookie);assert.deepEqual(durable.parts,map.parts);
  const joined=await connect(newCookie,gameId);assert(isColor(joined.welcome.world,'#45b86c'));
  console.log(JSON.stringify({provider:'sqlite',verifiedOutfitFiles:fixturePath?4:0,outfit:fixturePath?outfit:'default',isolatedLocalIdentities:true,twoSignedWebSockets:true,replicatedBeacon:true,stoppedPreview:true,savedRevision:publication.revision,restartedHostAndServer:true,rejoinedGame:gameId}));
}finally{
  try{await stop();}finally{await rm(data,{force:true,recursive:true,maxRetries:5});}
}
