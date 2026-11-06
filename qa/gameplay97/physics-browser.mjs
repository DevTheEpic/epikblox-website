import {spawn} from 'node:child_process';
import {chromium as pw} from 'playwright';

import fs from 'node:fs/promises';
import {patchGameplayLab97} from '../../src/game-feel97.js';
import {gameplayLabMap97} from '../../epikblox-blank/public/gameplay-lab97-map.js';
const root=new URL('../../',import.meta.url).pathname,mode=process.argv[2]||'baseline';
let source=patchGameplayLab97(await fs.readFile(root+'/qa/gameplay97-live.js','utf8'),{mode});
const proxy=spawn('python3',[root+'/qa/gameplay97/proxy.py'],{stdio:'ignore'}),browser=await pw.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--no-sandbox','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:1024,height:600}}),errors=[],requests=[];
page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(r.url()));
try{
 await page.route('**/lab-client.js',r=>r.fulfill({body:source,contentType:'application/javascript'}));
 await page.route('**/gameplay-feel97.js*',r=>r.fulfill({path:root+'/epikblox-blank/public/gameplay-feel97.js',contentType:'application/javascript'}));
 await page.goto('http://127.0.0.1:8091/qa91');
 await page.addScriptTag({type:'importmap',content:JSON.stringify({imports:{three:'/vendor/three/build/three.module.js','three/addons/':'/vendor/three/addons/'}})});
 await page.evaluate(async map=>{const m=await import('/lab-client.js');window.map97=map;window.g=await m.startGame({user:{loggedIn:true,username:'Local physics fixture',playerId:0,data:{}},gameId:'crossroads',game:{id:'control-lab',name:'Local control test',tools:[]},map});g.graphics.setMode(2);g.lab97.stop();},gameplayLabMap97());
 const report=await page.evaluate(async()=>{
  const {Physics}= {Physics:g.lab97.physicsClass},R=g.physics.R,map=map97,out={mode:location.hash,kind:'actual-client local tests; no multiplayer claims',scenarios:{}};
  const fresh=pos=>{const p=new Physics(R,structuredClone(map),{authoritative:true}),a=p.add('local-test',pos);for(let i=0;i<30;i++){p.input(a,{x:0,z:0});p.step();}return {p,a};};
  const step=(p,a,input,count)=>{let maxY=-Infinity,states={},events={},minSpeed=Infinity,maxSpeed=0;for(let i=0;i<count;i++){p.input(a,typeof input==='function'?input(i):input);p.step();maxY=Math.max(maxY,a.body.translation().y);states[a.state]=(states[a.state]||0)+1;minSpeed=Math.min(minSpeed,a.speed);maxSpeed=Math.max(maxSpeed,a.speed);for(const e of p.events)events[e.name]=(events[e.name]||0)+1;}return {end:{...a.body.translation()},maxY,states,events,minSpeed,maxSpeed};};
  out.scenarios.directional=[];
  for(let i=0;i<8;i++){const {p,a}=fresh([0,.04,0]),t=i*Math.PI/4,b={...a.body.translation()};const r=step(p,a,{x:Math.cos(t),z:Math.sin(t)},60);const before={...a.body.translation()},stop=step(p,a,{x:0,z:0},30);out.scenarios.directional.push({angle:i*45,distance:Math.hypot(r.end.x-b.x,r.end.z-b.z),stopDistance:Math.hypot(stop.end.x-before.x,stop.end.z-before.z)});p.dispose();}
  {const {p,a}=fresh([0,.04,0]);const initial=a.body.translation().y;out.scenarios.jump=step(p,a,i=>({x:0,z:0,j:i===0}),90);out.scenarios.jump.rise=out.scenarios.jump.maxY-initial;p.dispose();}
  for(const [name,pos,input,frames] of [['seams',[-44,.24,-28],{x:1,z:0},120],['stairs',[-35,.04,20],{x:0,z:1},120],['tall-obstacle',[-15,.04,24],{x:0,z:1},90],['slope20',[15,.04,24],{x:0,z:1},100],['slope40',[35,.04,24],{x:0,z:1},100],['slope65',[55,.04,24],{x:0,z:1},100],['low-ceiling',[-20,.04,-52],{x:0,z:0,j:true},1],['wall',[38,.04,-18],{x:0,z:1},100],['ladder',[-70,.04,25],{x:0,z:1},100]]){const {p,a}=fresh(pos);out.scenarios[name]=step(p,a,input,frames);p.dispose();}
  {const {p,a}=fresh([65,2.04,-50]);const start={...a.body.translation()},id=map.lab97.platform;for(let i=0;i<60;i++){p.parts.setKinematic(id,[65+(i+1)*.05,1,-50],[0,0,0,1]);p.input(a,{x:0,z:0});p.step();}out.scenarios.platform={start,end:{...a.body.translation()},platformDistance:3};p.dispose();}
  const reset=()=>{g.lab97.resetInput();g.physics.place(g.mine,[0,.04,0]);g.lab97.resetClock();for(let i=0;i<8;i++)g.lab97.advance(1000/60+.00001);};
  reset();const b={...g.mine.body.translation()};g.canvas.focus();dispatchEvent(new KeyboardEvent('keydown',{code:'KeyW',bubbles:true}));g.lab97.advance(1000/60+.00001);const body={...g.mine.body.translation()},visual=g.local.root.position.toArray();out.scenarios.firstInputFrame={body,visual,bodyTravel:Math.hypot(body.x-b.x,body.z-b.z),visibleTravel:Math.hypot(visual[0]-b.x,visual[2]-b.z),separation:Math.hypot(visual[0]-body.x,visual[2]-body.z)};dispatchEvent(new KeyboardEvent('keyup',{code:'KeyW',bubbles:true}));g.lab97.advance(1000/60+.00001);
  reset();g.physics.place(g.mine,[0,.3,0]);g.mine.vy=-8;g.physics.input(g.mine,{x:0,z:0,j:true});g.lab97.resetInput();let jumpEvents=0;for(let i=0;i<10;i++){g.lab97.advance(1000/60+.00001);jumpEvents+=g.physics.events.filter(e=>e.name==='jump').length;}out.scenarios.jumpClearedOnFocus={jumpEvents,height:g.mine.body.translation().y};
  const T=await import('three');const head=new T.Vector3(0,5,0),desired=new T.Vector3(0,5,-12),target=new T.Vector3();const c=g.physics.world.createCollider(R.ColliderDesc.cuboid(5,10,.5).setTranslation(0,5,-3));c.userData={map:true};g.physics.world.step();g.lab97.resolveCamera(head,desired,target,1/60);const near=target.distanceTo(head);g.physics.world.removeCollider(c,true);g.physics.world.step();g.lab97.resolveCamera(head,desired,target,1/60);out.scenarios.cameraRelease={near,afterOneFrame:target.distanceTo(head),distanceJump:target.distanceTo(head)-near};
  out.frames=[];reset();for(const hz of [30,60,120]){reset();g.lab97.keys.add('KeyW');let elapsed=0;while(elapsed<1-1e-8){const dt=Math.min(1/hz,1-elapsed);g.lab97.advance(dt*1000+.000001);elapsed+=dt;}out.frames.push({hz,position:{...g.mine.body.translation()}});}
  reset();out.errors=[];out.rig=g.local.rigType;out.physicsVersion=13;return out;
 });
 report.mode=mode;report.errors=errors;report.networkRequests=requests.filter(u=>/game-transport|multiplayer-ticket/.test(u));
 await fs.writeFile('./feel97-'+mode+'.json',JSON.stringify(report,null,2));await page.screenshot({path:'./feel97-'+mode+'.png'});console.log(JSON.stringify(report));await page.evaluate(()=>g.dispose());
}finally{await browser.close();proxy.kill();}
