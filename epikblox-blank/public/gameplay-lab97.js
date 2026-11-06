const base='/api/gameplay-lab97',params=new URLSearchParams(location.search);
const mode=params.get('mode')==='checkpoint'?'checkpoint':'baseline';
const panel=document.querySelector('#lab97'),status=document.querySelector('#status97'),station=document.querySelector('#station97'),reset=document.querySelector('#reset97');
document.querySelector('#mode97').textContent=mode==='checkpoint'?'· checkpoint 2':'· baseline';
panel.querySelector(`a[href="?mode=${mode}"]`).setAttribute('aria-current','page');
let game=null,timer=null,stationIndex=Math.max(0,Number(params.get('station'))||0);
try{
 const response=await fetch(base+'/session',{cache:'no-store'});
 if(!response.ok)throw Error(await response.text());
 const {user,map}=await response.json(),{startGame}=await import(base+'/client.js?mode='+mode);
 game=await startGame({user,map,gameId:'control-lab97',game:{id:'control-lab97',name:'Private control lab',tools:[]}});
 // Development fixtures use the existing rigid-body implementation locally.
 // This does not emulate a server or prove multiplayer behavior.
 const physics=game.physics,parts=physics.parts,platform=map.lab97.platform;
 parts.authoritative=true;
 map.parts.forEach((p,id)=>{if(p.loose)parts.activate(id);});
 const linked=map.parts.map((p,id)=>p.id.startsWith('connected-')?id:-1).filter(id=>id>=0).map(id=>parts.activate(id).body);
 const frame={x:0,y:0,z:0,w:1};
 physics.world.createImpulseJoint(physics.R.JointData.fixed({x:1,y:0,z:0},frame,{x:-1,y:0,z:0},frame),linked[0],linked[1],true).setContactsEnabled(false);
 const originalStep=physics.step.bind(physics);
 physics.step=()=>{
  parts.setKinematic(platform,[65+8*Math.sin(physics.time*.5),1,-50],[0,0,0,1]);
  originalStep();game.lab97.mapView.apply(parts.snapshot(),true);
 };
 map.lab97.stations.forEach((s,i)=>station.add(new Option(s.name,String(i))));
 stationIndex=Math.min(station.options.length-1,stationIndex);station.value=String(stationIndex);
 function go(){
  game.lab97.resetInput();const s=map.lab97.stations[Number(station.value)];
  const pos=s.p.slice();if(Number(station.value)===map.lab97.stations.length-1)pos[0]=65+8*Math.sin(physics.time*.5);
  physics.place(game.mine,pos);game.local.root.position.fromArray(pos);
  game.controls.target.set(pos[0],pos[1]+5,pos[2]);
  const dx=s.look[0]-s.p[0],dz=s.look[2]-s.p[2],length=Math.hypot(dx,dz)||1;
  game.camera.position.set(pos[0]-dx/length*14,pos[1]+9,pos[2]-dz/length*14);game.controls.update();
  const q=new URLSearchParams({mode,station:station.value});history.replaceState(null,'','?'+q);
  for(const a of panel.querySelectorAll('nav a[href^="?"]')){const p=new URLSearchParams(a.search);p.set('station',station.value);a.search=p;}
  game.canvas.focus();
 }
 station.disabled=false;reset.disabled=false;station.addEventListener('change',go);reset.addEventListener('click',go);
 panel.addEventListener('pointerdown',()=>game.lab97.resetInput());
 panel.addEventListener('focusin',()=>game.lab97.resetInput());
 game.canvas.tabIndex=0;
 status.textContent='Ready. Compare both modes at the same station.';
 timer=setInterval(()=>{document.querySelector('#metrics97').textContent=(game.mine.humanoid?.GetState()||game.mine.state)+' · '+game.mine.speed.toFixed(2)+' studs/s · height '+game.mine.body.translation().y.toFixed(2);},250);
 go();if(matchMedia('(max-width:600px),(max-height:500px)').matches)panel.firstElementChild.open=false;
 // Read-only development access for repeatable actual-client checks.
 window.epikLab97={game,map,mode,go};
}catch(error){status.textContent=error.message||'The lab could not load.';console.error(error);}
addEventListener('pagehide',()=>{clearInterval(timer);game?.dispose();},{once:true});
