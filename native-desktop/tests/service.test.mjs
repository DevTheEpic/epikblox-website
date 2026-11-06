// Real local helper process/IPC test. Not a multiplayer or human playtest.
import test from 'node:test';import assert from 'node:assert/strict';import {spawn} from 'node:child_process';import readline from 'node:readline';import {fileURLToPath} from 'node:url';
test('packaged helper starts the local lab, moves, clears input, and exits with its parent pipe',{timeout:15000},async()=>{
 const root=fileURLToPath(new URL('../build/preview/',import.meta.url));const child=spawn(process.execPath,[root+'simulation.cjs',root+'renderer-assets'],{stdio:['pipe','pipe','pipe']});
 let state,lastError,exited=false;const events=[];let stderr='';child.stderr.on('data',b=>stderr+=b);child.on('exit',()=>exited=true);
 const reader=readline.createInterface({input:child.stdout});reader.on('line',line=>{const m=JSON.parse(line);events.push(m.type);if(m.type==='ready')child.stdin.write('{"type":"local"}\n');if(m.type==='state')state=m;if(m.type==='disconnected')lastError=m.message;});
 const wait=async fn=>{const deadline=performance.now()+8000;while(!fn()){if(lastError||exited)throw Error(lastError||stderr);if(performance.now()>deadline)throw Error('Helper timed out');await new Promise(r=>setTimeout(r,15));}};
 try{
  await wait(()=>state?.players?.[0]?.grounded);const start=state.players[0].p;
  const interval=setInterval(()=>child.stdin.write(JSON.stringify({type:'input',x:1,z:0,yaw:0,pitch:-.2,distance:14})+'\n'),30);
  try{await wait(()=>state.players[0].p[0]>start[0]+6);}finally{clearInterval(interval);}
  child.stdin.write('{"type":"input","x":0,"z":0,"active":false}\n');await wait(()=>state.players[0].speed<.01);
  const stopped=state.players[0].p[0];await new Promise(r=>setTimeout(r,150));assert.ok(Math.abs(state.players[0].p[0]-stopped)<.02);
  assert(events.includes('map'));assert(events.includes('joined'));assert(state.camera?.every(Number.isFinite));child.stdin.end();
  const deadline=performance.now()+2000;while(!exited&&performance.now()<deadline)await new Promise(r=>setTimeout(r,15));assert(exited,'helper must exit after its private parent pipe closes');
 }finally{child.kill('SIGKILL');reader.close();}
});
