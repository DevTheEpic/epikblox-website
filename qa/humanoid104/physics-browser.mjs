import {spawn} from 'node:child_process';
const {chromium:pw}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browserArgs=JSON.parse(process.env.CHROMIUM_ARGS||'["--no-sandbox","--enable-unsafe-swiftshader"]');

import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {patchGameplayLab97} from '../../src/game-feel97.js';
import {gameplayLabMap97} from '../../epikblox-blank/public/gameplay-lab97-map.js';
const r15=process.argv.includes('--r15'),live=process.argv.includes('--live');
const root=new URL('../../',import.meta.url).pathname,mode=process.argv[2]||'baseline';
const {patchHumanoid104}=await import('../../src/humanoid104.js');
let source=patchGameplayLab97(patchHumanoid104(await fs.readFile(live?root+'/qa/humanoid104/game104-live.js':root+'/qa/humanoid104/game103-before.js','utf8')),{mode});
source=source.replace('lab97:{stop:', 'lab97:{applyStatus:$f,spawnRemote:Xu,getRemote:id=>$e.get(id),removeRemote:sl,stop:');
const proxy=spawn('python3',[root+'/qa/humanoid104/proxy.py'],{stdio:'ignore'}),browser=await pw.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:browserArgs});
const page=await browser.newPage({viewport:{width:1024,height:600}}),errors=[],requests=[];
page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(r.url()));
try{
 if(!live)await page.route('**/humanoid104.js*',r=>r.fulfill({path:root+'/epikblox-blank/public/humanoid104.js',contentType:'application/javascript'}));
 if(r15)await page.route('**/api/avatar-profile?user=Bustus',r=>r.fulfill({json:{profile:{playerId:4,username:'Bustus',bodyType:'R15'}}}));
 await page.route('**/lab-client.js',r=>r.fulfill({body:source,contentType:'application/javascript'}));
 await page.route('**/gameplay-feel97.js*',r=>r.fulfill({path:root+'/epikblox-blank/public/gameplay-feel97.js',contentType:'application/javascript'}));
 await page.goto('http://127.0.0.1:8091/qa101');
 await page.addScriptTag({type:'importmap',content:JSON.stringify({imports:{three:'/vendor/three/build/three.module.js','three/addons/':'/vendor/three/addons/'}})});
 await page.evaluate(async ({map,r15})=>{const m=await import('/lab-client.js');window.map97=map;window.g=await m.startGame({user:{loggedIn:true,username:r15?'Bustus':'Local physics fixture',playerId:0,data:{}},gameId:'crossroads',game:{id:'control-lab',name:'Local control test',tools:[]},map});g.graphics.setMode(2);g.lab97.stop();},{map:gameplayLabMap97(),r15});
 const report=await page.evaluate(async()=>{
  const {Physics}= {Physics:g.lab97.physicsClass},R=g.physics.R,map=map97,out={mode:location.hash,kind:'actual-client local tests; no multiplayer claims',scenarios:{}};
  const fresh=pos=>{const p=new Physics(R,structuredClone(map),{authoritative:true}),a=p.add('local-test',pos);p.humanoidOptions.carryPlatforms=g.physics.humanoidOptions.carryPlatforms;for(let i=0;i<30;i++){p.input(a,{x:0,z:0});p.step();}return {p,a};};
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
  out.humanoid={shared:g.mine.humanoid===g.local.humanoid,state:g.mine.humanoid.GetState()};
  reset();const h=g.mine.humanoid,life=[],actions=[];h.Died.Connect(()=>life.push('dead'));h.Respawned.Connect(()=>life.push('alive'));h.Activated.Connect((name,id)=>actions.push(id));
  g.lab97.applyStatus(g.local,{id:'local',health:45,maxHealth:100,dead:false,equipped:1});
  out.humanoid.health=h.Health;out.humanoid.tool=h.tool;
  g.local.swing('ToolSlash',700);g.local.swing('ToolSlash',700);out.humanoid.actions=actions;
  g.lab97.applyStatus(g.local,{id:'local',health:0,maxHealth:100,dead:true,equipped:0});
  g.lab97.applyStatus(g.local,{id:'local',health:0,maxHealth:100,dead:true,equipped:0});
  g.lab97.applyStatus(g.local,{id:'local',health:100,maxHealth:100,dead:false,equipped:0});
  out.humanoid.lifecycle=life;out.humanoid.restoredHealth=h.Health;
  reset();h.MoveTo({x:3,y:.035,z:0});for(let i=0;i<30;i++)g.lab97.advance(1000/60+.00001);out.humanoid.moveToEnd={...g.mine.body.translation()};
  const remote={id:'fixture',name:'Remote fixture',p:[5,.035,0],q:[0,0,0,1],v:[0,0,0],state:'Idle',speed:0,health:100,maxHealth:100,dead:false,equipped:0};
  g.lab97.spawnRemote(remote,performance.now());const rv=g.lab97.getRemote('fixture'),rh=rv.humanoid;
  g.lab97.spawnRemote({...remote,p:[6,.035,0]},performance.now()+50);out.humanoid.remoteShared=rh===g.physics.players.get('fixture').humanoid&&rh===rv.humanoid;
  const connection=rh.StateChanged.Connect(()=>{});g.lab97.removeRemote('fixture');out.humanoid.remoteDisposed=rh.destroyed&&!connection.Connected;
  if(g.physics.humanoidOptions.carryPlatforms){
   out.platformCases={};
   {const {p,a}=fresh([67,2.04,-50]),id=map.lab97.platform;for(let i=0;i<60;i++){const angle=(i+1)*Math.PI/120;p.parts.setKinematic(id,[65,1,-50],[0,Math.sin(angle/2),0,Math.cos(angle/2)]);p.input(a,{x:0,z:0});p.step();}out.platformCases.rotating={...a.body.translation()};p.dispose();}
   {const {p,a}=fresh([65,2.04,-50]),id=map.lab97.platform;for(let i=0;i<60;i++){p.parts.setKinematic(id,[65,1+(i+1)*.02,-50],[0,0,0,1]);p.input(a,{x:0,z:0});p.step();}out.platformCases.rising={...a.body.translation()};p.dispose();}
   {const {p,a}=fresh([65,2.04,-50]),id=map.lab97.platform;for(let i=0;i<10;i++){p.parts.setKinematic(id,[65+(i+1)*.05,1,-50],[0,0,0,1]);p.input(a,{x:0,z:0,j:i===0});p.step();}out.platformCases.jumpRelease={...a.body.translation()};p.dispose();}
   {const {p,a}=fresh([65,2.04,-50]),id=map.lab97.platform;const wall=p.world.createCollider(R.ColliderDesc.cuboid(.5,10,6).setTranslation(68,5,-50));wall.userData={map:true};p.world.step();for(let i=0;i<60;i++){p.parts.setKinematic(id,[65+(i+1)*.05,1,-50],[0,0,0,1]);p.input(a,{x:0,z:0});p.step();}out.platformCases.wall={...a.body.translation()};p.dispose();}
   {const {p,a}=fresh([65,2.04,-50]),id=map.lab97.platform;p.parts.setKinematic(id,[100,1,-50],[0,0,0,1]);p.input(a,{x:0,z:0});p.step();out.platformCases.teleport={...a.body.translation()};p.dispose();}
  }
  out.frames=[];reset();for(const hz of [30,60,120]){reset();g.lab97.keys.add('KeyW');let elapsed=0;while(elapsed<1-1e-8){const dt=Math.min(1/hz,1-elapsed);g.lab97.advance(dt*1000+.000001);elapsed+=dt;}out.frames.push({hz,position:{...g.mine.body.translation()}});}
  reset();out.errors=[];out.rig=g.local.rigType;out.physicsVersion=13;return out;
 });
 assert.equal(report.humanoid.shared,true);assert.equal(report.humanoid.remoteShared,true);assert.equal(report.humanoid.remoteDisposed,true);
 assert.deepEqual(report.humanoid.lifecycle,['dead','alive']);assert.deepEqual(report.humanoid.actions,[700]);assert.equal(report.humanoid.health,45);assert.equal(report.humanoid.restoredHealth,100);
 assert.ok(report.humanoid.moveToEnd.x>2.7&&report.humanoid.moveToEnd.x<3.3);assert.equal(report.scenarios.jumpClearedOnFocus.jumpEvents,0);
 assert.ok(report.scenarios.directional.every(s=>Math.abs(s.distance-16)<.01&&s.stopDistance<.005));assert.equal(report.scenarios.jump.events.jump,1);
 if(mode==='checkpoint'){
  assert.ok(Math.abs(report.scenarios.platform.end.x-68)<.001);assert.ok(Math.abs(report.platformCases.rotating.z+52)<.001);
  assert.ok(Math.abs(report.platformCases.rising.y-3.235)<.001);assert.ok(Math.abs(report.platformCases.jumpRelease.x-65)<.001);
  assert.ok(report.platformCases.wall.x<66.65);assert.ok(Math.abs(report.platformCases.teleport.x-65)<.001);
  assert.equal(report.scenarios.firstInputFrame.separation,0);assert.ok(report.scenarios.cameraRelease.distanceJump<=.401);
 }
 assert.equal(errors.length,0);assert.equal(report.rig,r15?'R15':'R6');
 report.mode=mode;report.errors=errors;report.networkRequests=requests.filter(u=>/game-transport|multiplayer-ticket/.test(u));
 await fs.writeFile('./feel104-'+mode+(r15?'-r15':'')+(live?'-live':'')+'.json',JSON.stringify(report,null,2));await page.screenshot({path:'./feel104-'+mode+(r15?'-r15':'')+(live?'-live':'')+'.png'});console.log(JSON.stringify(report));await page.evaluate(()=>g.dispose());
}finally{await browser.close();proxy.kill();}
