const controls=new WeakMap(),tickets=new WeakMap();
export function setScreenTicket93(session,doc=globalThis.document){if(doc&&typeof session==='string')tickets.set(doc,session);}
export const screenControl93=doc=>controls.get(doc);
export function paintScreenNoise93(ctx,width,height,random=Math.random){
 ctx.fillStyle='#000';ctx.fillRect(0,0,width,height);
 for(let i=0;i<width*height*.16;i++){const x=Math.floor(random()*width),y=Math.floor(random()*height);ctx.fillStyle=random()<.6?'#be1018':'#eb2831';ctx.fillRect(x,y,1+Math.floor(random()*2),1+Math.floor(random()*3));}
}
export function installScreenEffects93(runtime,doc=globalThis.document,{fetcher=(...a)=>fetch(...a),interval=2000,loadMaze=()=>import('/hell-maze94.js?v=95')}={}){
 const win=doc.defaultView;let disposed=false,busy=false,timer=null,canvas=null,noiseTimer=null,activeId=null,encounter=null,loading=null,loadAbort=null,serial=0,retryAt=0,lastSession=null,wasJoined=false,state={canControl:false,players:[]},statusListeners=new Set();
 const announce=()=>{doc.dispatchEvent(new win.Event('epik-screen93-state'));for(const update of statusListeners)update();};
 const hide=()=>{++serial;loadAbort?.abort();loadAbort=null;encounter?.dispose();encounter=null;loading=null;canvas?.remove();canvas=null;win.clearInterval(noiseTimer);noiseTimer=null;runtime.setHorrorInput94?.(false);};
 function show(data){const id=data.active&&typeof data.effectId==='string'?data.effectId:null;if(!id){activeId=null;hide();return;}if(activeId!==id){hide();activeId=id;retryAt=0;}if(encounter||loading||Date.now()<retryAt)return;
  const generation=++serial;loadAbort=new win.AbortController();const signal=loadAbort.signal;
  runtime.setHorrorInput94?.(true);
  if(!canvas){canvas=doc.createElement('canvas');canvas.id='epik-screen-noise93';canvas.width=240;canvas.height=160;canvas.setAttribute('aria-hidden','true');canvas.style.cssText='position:fixed;inset:0;width:100%;height:100%;z-index:7;pointer-events:none;background:#000;image-rendering:pixelated';doc.body.append(canvas);}
  const draw=()=>{if(disposed||!activeId||runtime.joined!==true){hide();return;}const ctx=canvas?.getContext('2d');if(ctx)paintScreenNoise93(ctx,240,160);};draw();win.clearInterval(noiseTimer);noiseTimer=win.setInterval(draw,600);
  let seed=0;for(const ch of id)seed=(seed*31+ch.charCodeAt(0))>>>0;
  loading=loadMaze().then(async module=>{if(disposed||signal.aborted)return;const result=await module.createHellMaze94(runtime,doc,{seed,signal});if(disposed||signal.aborted||generation!==serial){result.dispose();return;}encounter=result;canvas?.remove();canvas=null;}).catch(()=>{if(!signal.aborted){retryAt=Date.now()+10000;runtime.setHorrorInput94?.(true);runtime.hud?.notify?.('Hell World','The maze could not load. Retrying; you can still leave through the menu.');}}).finally(()=>{if(generation===serial)loading=null;});
 }

 async function send(action,extra={}){
  const session=tickets.get(doc);if(!session)throw Error('Join the game first.');
  const r=await fetcher('/api/game-screen93',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({session,action,clientRevision:98,...extra}),signal:AbortSignal.timeout(8000)}),data=await r.json();
  if(!r.ok){if(r.status===401||r.status===403){state={canControl:false,players:[]};announce();}throw Error(data.error||'Screen effect unavailable.');}if(disposed||runtime.joined!==true||tickets.get(doc)!==session)return data;
  if(data.renewedSession){tickets.set(doc,data.renewedSession);lastSession=data.renewedSession;}state=data;show(data);announce();return data;
 }
 function leave(){const session=lastSession;lastSession=null;if(session)void fetcher('/api/game-screen93',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({session,action:'leave'}),keepalive:true}).catch(()=>{});}
 async function poll(){
  if(disposed)return;if(runtime.joined!==true||!tickets.get(doc)){hide();if(wasJoined){wasJoined=false;leave();state={canControl:false,players:[]};announce();}return;}if(busy)return;
  wasJoined=true;lastSession=tickets.get(doc);busy=true;try{await send('heartbeat');}catch{}finally{busy=false;}
 }
 const api={get state(){return state;},poll,async set(targetId,enabled){return send('set',{targetId,enabled});},async clear(){return send('clear');},async dismiss(){throw Error('Only Bustus can bring players back. You can leave the game.');},get encounter(){return encounter;},open(){
  if(!state.canControl)return;
  runtime.hud.menu.custom('Hell World',(body,{action,back})=>{
   const info=doc.createElement('p');info.textContent='Send a player into the horror maze. Choose them again to bring them back. They stay until you bring them back or they leave the game.';body.append(info);
   const list=doc.createElement('div'),status=doc.createElement('p');status.setAttribute('role','status');body.append(list,status);let pending=false;
   const render=()=>{list.replaceChildren();if(!state.players?.length){list.textContent='No players are connected yet.';return;}for(const person of state.players){const b=action(person.name+(person.active?' — Return':person.ready===false?' — Rejoin':''),async()=>{if(pending)return;pending=true;b.disabled=true;try{await api.set(person.playerId,!person.active);status.textContent=person.active?'Player returned.':person.name+' entered Hell World.';}catch(error){status.textContent=error.message;}finally{pending=false;render();}});b.classList.add('epik-screen-target93');b.style.cssText='display:block;width:100%;min-height:44px;margin:6px 0;text-align:left';b.disabled=pending||person.ready===false;list.append(b);}};
   const refresh=()=>{if(body.isConnected)render();else statusListeners.delete(refresh);};statusListeners.add(refresh);render();const buttons=doc.createElement('div');buttons.className='menu-buttons';buttons.append(action('Clear all',async()=>{try{await api.clear();status.textContent='Players returned.';}catch(error){status.textContent=error.message;}}),action('Back',back));body.append(buttons);
  });
 },dispose(){if(disposed)return;disposed=true;win.clearInterval(timer);hide();leave();statusListeners.clear();controls.delete(doc);tickets.delete(doc);}};
 controls.set(doc,api);timer=win.setInterval(poll,interval);void poll();return api;
}
export function mountScreenHelp93(content,doc=content.ownerDocument){
 const button=doc.createElement('button');button.type='button';button.textContent='Hell World';button.className='epik-screen-help93';button.hidden=true;button.style.minHeight='44px';button.onclick=()=>screenControl93(doc)?.open();content.append(button);
 const update=()=>button.hidden=!screenControl93(doc)?.state.canControl;doc.addEventListener('epik-screen93-state',update);update();return()=>{doc.removeEventListener('epik-screen93-state',update);button.remove();};
}
