import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import readline from 'node:readline';
import R from '../../client/runtime-snapshot/vendor/rapier/rapier.mjs';
import {Session} from './core.mjs';
import {Connection,SITE,AGENT,validateJoin,readJSON} from './transport.mjs';
import {buildWorldToMap} from '../../src/build-model.js';
import {expandTerrainMap} from '../../multiplayer-server/procedural-terrain.js';
import {cacheTerrain,serializeMap} from './map-cache.mjs';
// stdout is a private bounded NDJSON pipe, never a log. Secrets only arrive on stdin.
let session,connection,cache,timer,starting=false,ended=false,backpressure=false;
const emit=m=>{if(!ended){if(!process.stdout.write(JSON.stringify(m)+'\n'))backpressure=true;}};
process.stdout.on('drain',()=>backpressure=false);
process.stdout.on('error',()=>stop());
const assets=path.resolve(process.argv[2]||'renderer-assets');
function fail(message){connection?.close();clearInterval(timer);emit({type:'disconnected',message});}
async function stop(){if(ended)return;ended=true;clearInterval(timer);connection?.close();session?.close();if(cache)await fs.rm(cache,{recursive:true,force:true});process.exit(0);}
async function start(message){
  if(starting||session)throw Error('A session is already running.');starting=true;
  const offline=message.type==='local';if(!offline)validateJoin(message);
  emit({type:'loading',message:'Loading game and physics…'});
  let map;
  if(!offline&&message.gameId.startsWith('community:')){
    const id=message.gameId.split(':')[1],r=await fetch(SITE+'/api/community-games/'+id,{headers:{'User-Agent':AGENT},redirect:'error',signal:AbortSignal.timeout(15000)}),data=await readJSON(r,2*1024*1024);
    if(data.gameId!==message.gameId)throw Error('This game changed. Reopen its page to join the current version.');
    map=expandTerrainMap(buildWorldToMap(data.world,{name:data.name,gameId:data.gameId}));
    cache=await fs.mkdtemp(path.join(os.tmpdir(),'EpikBlox-map-'));await fs.mkdir(path.join(cache,'maps'));
    await fs.writeFile(path.join(cache,'maps/session.json'),serializeMap(map),{mode:0o600});if(map.terrain)await cacheTerrain(map.terrain,cache);
  }else{
    const id=offline?'private-lab':message.gameId;
    map=JSON.parse(await fs.readFile(path.join(assets,'maps',id+'.json'),'utf8'));map.gameId=id;
  }
  emit({type:'map',name:cache?'session':map.gameId,root:cache||assets,title:map.name||map.gameId,tools:map.tools||[1,2,3,4]});
  await R.init();
  session=new Session(R,map,{offline,send:m=>connection?.send(m)||false,emit});
  if(!offline){connection=new Connection(message,{receive:m=>session.receive(m),failed:fail,alive:()=>session.lastPacket=performance.now()});connection.start();}
  // The ticket is never retained in application state or written to disk.
  message.token=null;let last=performance.now(),lastOutput=0;
  timer=setInterval(()=>{try{const now=performance.now();session.advance((now-last)/1000);last=now;if(now-lastOutput>=1000/60&&!backpressure){const state=session.snapshot();if(state)emit(state);lastOutput=now;}if(!offline&&now-session.lastPacket>(session.joined?25000:60000))fail('No response from the game server. Reconnect to request a fresh ticket.');}catch(e){fail(e.message);}},4);
}
const input=readline.createInterface({input:process.stdin,crlfDelay:Infinity});
input.on('line',line=>{if(line.length>32768){fail('Invalid client message.');return;}try{const m=JSON.parse(line);if(m.type==='join'||m.type==='local')start(m).catch(e=>fail(e.message));else if(m.type==='input')session?.input(m);else if(m.type==='action')session?.action(m.value);else if(m.type==='stop')stop();}catch{fail('Invalid client message.');}});
input.on('close',stop);process.on('SIGTERM',stop);process.on('SIGINT',stop);
emit({type:'ready'});
