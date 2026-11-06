import {installScreenEffects93} from './screen-effects93.js?v=93';
import {assignGraphicsProfile,setSurfaceQuality} from './graphics91.js?v=91';
import {disposeExplosions} from './game-effects-72.js?v=72';
const runtimes=new WeakMap(),rosters=new WeakMap(),positions=new WeakMap(),qualities=new WeakMap();
export function lowPowerDevice(surface=globalThis){
 const n=surface.navigator||{};return /Silk|Echo Show|AFT/i.test(n.userAgent||'')||
  !!surface.matchMedia?.('(pointer:coarse)').matches&&((n.deviceMemory||8)<=4||(n.hardwareConcurrency||8)<=4);
}
export const targetFrameRate=()=>lowPowerDevice()?30:60;
export const reflectionFrameRate=editor=>lowPowerDevice()?6:editor?12:15;
export const gameRuntime=doc=>runtimes.get(doc);
export const gamePlayers=doc=>rosters.get(doc)||[];
export function setGamePlayers(players,doc=globalThis.document){
 if(!doc)return;const next=players.map(p=>({id:p.id,playerId:p.playerId,name:p.name}));
 if(JSON.stringify(next)===JSON.stringify(rosters.get(doc)))return;
 rosters.set(doc,next);doc.dispatchEvent(new doc.defaultView.Event('epik-roster-change'));
}
export function registerGameRuntime(runtime,doc=globalThis.document){
 if(!runtime||!doc)return runtime;runtimes.set(doc,runtime);doc.defaultView?.epikDisplayShortcuts129?.bindGame(runtime);
 qualities.get(runtime.renderer)?.bindScene(runtime.scene);
 runtime.graphics=qualities.get(runtime.renderer);
 const screen93=runtime.canvas&&runtime.hud?installScreenEffects93(runtime,doc):null;
 const dispose=runtime.dispose;runtime.dispose=function(...args){doc.defaultView?.epikDisplayShortcuts129?.clearGame(runtime);screen93?.dispose();runtimes.delete(doc);rosters.delete(doc);disposeExplosions();qualities.get(runtime.renderer)?.dispose();return dispose?.apply(this,args);};
 doc.dispatchEvent(new doc.defaultView.Event('epik-runtime-ready'));return runtime;
}

export function updateMovementPlayback(actor,state,dt){
 if(!actor?.action)return;
 let rate=1;
 if(!state.swimming&&state.state==='Walk')rate=Math.max(0,Math.min(2,(Number(state.speed)||0)/(actor.state==='Walk'?8:16)));
 if(!state.swimming&&state.state==='Climb'){
  const previous=positions.get(actor),at=actor.root?.position;
  const velocity=previous&&at&&dt>0&&dt<.2?(at.y-previous.y)/dt:Number(state.velocity?.y??state.v?.[1]??0);
  rate=Math.abs(velocity)<.05?0:Math.min(2,Math.abs(velocity)/9);
 }
 if(actor.root?.position)positions.set(actor,{y:actor.root.position.y});
 actor.action.setEffectiveTimeScale(rate);
}

export function createBalancedRenderQuality(renderer,{onResize=()=>{},surface=globalThis}={}){
 const low=lowPowerDevice(surface),coarse=!!surface.matchMedia?.('(pointer:coarse)').matches;
 const dpr=Math.min(surface.devicePixelRatio||1,low?1:coarse?1.25:1.5),target=low?30:60;
 let mode='auto',scale=1,tier=low?1:2,elapsed=0,samples=0,slow=0,cooldown=5,shadowTime=1,lights=[],scene=null,scan=0;
 let profile=assignGraphicsProfile(renderer,low?5:7);
 const apply=()=>{const ratio=dpr*scale;if(Math.abs(renderer.getPixelRatio()-ratio)>.001){renderer.setPixelRatio(ratio);onResize();}};
 const applyScene=()=>{if(!scene)return;lights=[];scene.traverse(o=>{
  if(o.isDirectionalLight&&o.shadow)lights.push(o);
  for(const material of Array.isArray(o.material)?o.material:[o.material])setSurfaceQuality(material,profile);
 });for(const light of lights){const size=Math.min(profile.shadowSize,renderer.capabilities?.maxTextureSize||4096);if(light.shadow.mapSize.x!==size){light.shadow.map?.dispose();light.shadow.map=null;light.shadow.mapSize.set(size,size);light.shadow.needsUpdate=true;}}};
 const changeProfile=()=>{profile=assignGraphicsProfile(renderer,mode==='auto'?[2,5,7][tier]:mode);apply();applyScene();api.onProfileChange?.(profile);};
 const api={onProfileChange:null,get scale(){return scale;},get profile(){return {...profile,scale};},
  bindScene(next){scene=next;applyScene();},refresh:apply,dispose(){scene=null;lights=[];qualities.delete(renderer);},
  setMode(next){if(next!=='auto'&&!(Number.isInteger(next)&&next>=1&&next<=10))return;mode=next;tier=next==='auto'?(low?1:2):next<=3?0:next<=6?1:2;scale=next==='auto'?1:assignGraphicsProfile(renderer,next).scale;elapsed=samples=slow=0;cooldown=5;changeProfile();},
  sample(dt){if(!(dt>0&&dt<.25))return;
   shadowTime+=dt;scan+=dt;renderer.shadowMap.autoUpdate=false;
   if(scan>.5){scan=0;applyScene();}
   if(shadowTime>=1/profile.shadowFPS){renderer.shadowMap.needsUpdate=true;shadowTime=0;}
   if(mode!=='auto')return;elapsed+=dt;samples++;cooldown-=dt;if(dt>1/(target*.8))slow++;
   if(elapsed<3)return;if(cooldown<=0){
    if(slow/samples>.3){if(tier>0)tier--;else scale=Math.max(.85,scale-.05);cooldown=6;}
    else if(elapsed/samples<1/(target*.95)){if(scale<1)scale=Math.min(1,scale+.025);else tier=Math.min(low?1:2,tier+1);cooldown=8;}
    changeProfile();
   }elapsed=samples=slow=0;
  }
 };qualities.set(renderer,api);apply();return api;
}
