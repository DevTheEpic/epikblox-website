#pragma once
static const char* BRIDGE_JS=R"EPIK118((() => {
 'use strict';
 const SITE='https://epikblox-website.justusguy421.workers.dev',VERSION='0.3.5';
 if(location.origin!==SITE||window!==window.top||!window.chrome?.webview)return;
 const transport=window.chrome.webview,pending=new Map(),subscribers=new Set();let sequence=0;const fullscreenSubscribers=new Set();let fullscreenValue=false;
 const receiveFullscreen=value=>{fullscreenValue=!!value;for(const fn of fullscreenSubscribers)fn(fullscreenValue);};
 const request=(action,extra={})=>new Promise((resolve,reject)=>{const id=++sequence;const timer=setTimeout(()=>{pending.delete(id);reject(Error('The app did not respond.'));},15000);pending.set(id,{resolve,reject,timer});transport.postMessage({action,id,...extra});});
 transport.addEventListener('message',event=>{const m=event.data;if(m.kind==='gui-toggle'){window.dispatchEvent(new Event('epik-toggle-gui129'));return;}if(m.kind==='fullscreen-state'){receiveFullscreen(m.fullscreen);return;}if(m.kind!=='response')return;const item=pending.get(m.id);if(!item)return;pending.delete(m.id);clearTimeout(item.timer);m.ok?item.resolve(m.value):item.reject(Error(m.error||'App request failed.'));});
 window.epikFullscreen=Object.freeze({state:async()=>{const s=await request('fullscreen-state');receiveFullscreen(s.fullscreen);return fullscreenValue;},toggle:async()=>{const s=await request('fullscreen-toggle');receiveFullscreen(s.fullscreen);return fullscreenValue;},set:async value=>{const s=await request('fullscreen-set',{fullscreen:!!value});receiveFullscreen(s.fullscreen);return fullscreenValue;},subscribe:fn=>{fullscreenSubscribers.add(fn);return()=>fullscreenSubscribers.delete(fn);}});
 let state={phase:'idle',version:VERSION,message:'Automatic updates are enabled.'},checking=false;
 function publish(phase,message){state={...state,phase,message};for(const fn of subscribers)fn(state);return state;}
 function newer(a,b){const valid=s=>/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.test(s);if(!valid(a)||!valid(b))return false;const x=a.split('.').map(Number),y=b.split('.').map(Number);for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]>y[i];return false;}
 async function install(){publish('installing','Opening the EpikBlox updater…');try{return await request('install-update');}catch(e){publish('error',e.message);throw e;}}
 async function check(){if(checking)return state;checking=true;publish('checking','Checking for updates…');try{const r=await fetch('/native-desktop/updates/latest.json',{cache:'no-store',signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('Could not reach the update service.');const data=await r.json();if(data.channel!=='epikblox-files-v1'||typeof data.version!=='string')throw Error('Invalid update response.');if(!newer(data.version,VERSION))return publish('current','You have the latest EpikBlox client.');publish('ready','An update is available.');await install();return state;}catch(e){return publish('error',e.message||'Could not check for updates.');}finally{checking=false;}}
 window.epikAppUpdates=Object.freeze({state:()=>Promise.resolve(state),check,install,continueStartup:()=>Promise.resolve(true),subscribe:fn=>{subscribers.add(fn);return()=>subscribers.delete(fn);}});
 const official=new Set(['crossroads','test','doomspire','fencing','midnight-sword-fight','speeding-wall','moon-falling','terrian-test','teapots-of-doom']);
 const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
 function parse(value){try{if(typeof value!=='string'||value.length>512)return null;const u=new URL(value,SITE);if(u.protocol==='epikblox:'){if(u.username||u.password||u.port||u.hash||!['','/'].includes(u.pathname))return null;const build=u.hostname==='build';if(!build&&u.hostname!=='play')return null;const keys=[...u.searchParams.keys()];if(keys.some(k=>k!=='game'&&(!build&&k!=='serverId'||build))||u.searchParams.getAll('game').length>1||u.searchParams.getAll('serverId').length>1)return null;const game=u.searchParams.get('game'),server=u.searchParams.get('serverId');if(build){if(game&&!uuid.test(game))return null;return SITE+'/build'+(game?'?game='+game:'');}if(!official.has(game)&&!/^community:[1-9][0-9]{0,14}$/.test(game||''))return null;if(server&&!uuid.test(server))return null;const p=game.startsWith('community:')?'/play/community/'+game.slice(10)+'/':'/play/'+(game==='test'?'crossroads':game)+'/';return SITE+p+(server?'?serverId='+server:'');}
  if(u.origin!==SITE)return null;const p=u.pathname.replace(/^\/new(?=\/)/,'');if(!/^\/play\/community\/[1-9][0-9]{0,14}(?:\/[^/]+)?\/?$/.test(p)&&!official.has(/^\/play\/([^/]+)\/?$/.exec(p)?.[1])&&!/^\/build\/?$/.test(p))return null;return u.href;
 }catch{return null;}}
 let joining=false;
 async function launch(value){const target=parse(value);if(!target||joining)return;joining=true;try{await request('launch-url',{url:target});}catch(e){let status=document.getElementById('epik-launch-error');if(!status){status=document.createElement('p');status.id='epik-launch-error';status.setAttribute('role','alert');(document.querySelector('main')||document.body).prepend(status);}status.textContent=e.message;}finally{joining=false;}}
 const gameplay=/^\/(?:new\/)?(?:play\/|build(?:\/|$))/.test(location.pathname);
 if(gameplay){window.epikAppAccountReady=(async()=>{try{const response=await fetch('/api/me',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(15000)});if(!response.ok)throw Error('Could not verify your account. Reconnect and reload this game.');const me=await response.json();if(me.loggedIn){sessionStorage.removeItem('epik.client.pending');return true;}sessionStorage.setItem('epik.client.pending',location.href);location.replace('/new/login/');return new Promise(()=>{});}catch(error){const show=()=>{const main=document.createElement('main');main.style.cssText='padding:32px;font:18px Arial';const title=document.createElement('h1');title.textContent='Connection interrupted';const message=document.createElement('p');message.textContent=error.message;const retry=document.createElement('button');retry.textContent='Retry';retry.onclick=()=>location.reload();const back=document.createElement('a');back.href='/new/games/';back.textContent=' Back to Games';main.append(title,message,retry,back);document.body.replaceChildren(main);};if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',show,{once:true});else show();throw error;}})();window.epikAppAccountReady.catch(()=>{});}
 document.addEventListener('click',e=>{const a=e.target.closest?.('a[href]');if(!a||e.button>0||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||!parse(a.href))return;e.preventDefault();e.stopImmediatePropagation();launch(a.href);},true);
 document.addEventListener('contextmenu',e=>e.preventDefault(),true);
 async function settings(){const host=document.getElementById('settings-account');if(!host||document.getElementById('epik-native-presence'))return;
  const section=document.createElement('section');section.className='settings-card';const h=document.createElement('h3');h.textContent='Discord Rich Presence';const label=document.createElement('label'),toggle=document.createElement('input');toggle.type='checkbox';toggle.id='epik-native-presence';label.append(toggle,document.createTextNode(' Show EpikBlox activity in Discord'));const status=document.createElement('p');status.setAttribute('role','status');section.append(h,label,status);host.append(section);
  toggle.onchange=async()=>{try{status.textContent=(await request('presence-set',{enabled:toggle.checked})).status;}catch(e){status.textContent=e.message;}};
  try{const s=await request('presence-state');toggle.checked=s.enabled;status.textContent=s.status;}catch(e){status.textContent=e.message;}

 }
 document.addEventListener('dragstart',event=>{if(event.target.closest?.('img,picture,svg')||event.target.closest?.('a')?.querySelector('img,picture,svg'))event.preventDefault();},true);
 function ready(){document.documentElement.dataset.epikApp='desktop';if(gameplay)document.documentElement.dataset.epikGame='true';const style=document.createElement('style');style.textContent='html,body,*{scrollbar-width:none!important}::-webkit-scrollbar{display:none!important}html:not([data-epik-game]) body{user-select:text!important;-webkit-user-select:text!important}html:not([data-epik-game]) img{user-select:all!important;-webkit-user-select:all!important}.app-update-status{display:none!important}';document.head.append(style);settings();const saved=sessionStorage.getItem('epik.client.pending');if(saved&&!gameplay&&!/^\/(?:new\/)?login\/?$/.test(location.pathname))fetch('/api/me',{credentials:'same-origin'}).then(r=>r.json()).then(me=>{if(me.loggedIn)launch(saved);}).catch(()=>{});if(/^\/(?:new\/)?play\//.test(location.pathname))request('game-title',{title:document.title.replace(/^EpikBlox\s*[–—-]\s*/,'').slice(0,90)}).catch(()=>{});setTimeout(check,2000);}
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ready,{once:true});else ready();
 const interval=setInterval(check,900000);window.addEventListener('pagehide',()=>{clearInterval(interval);for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('Page changed.'));}pending.clear();},{once:true});
})();

(() => {
 'use strict';
 if(window.epikDisplayShortcuts129)return;
 const doc=document,win=window,native=win.epikFullscreen;
 const abort=new AbortController(),options={capture:true,signal:abort.signal};
 let runtime=null,hidden=false,toast=null,style=null,timer=0,fullscreen=false,initializing=!!native,stop=()=>{};
 function clearNotice(){clearTimeout(timer);timer=0;if(toast){toast.hidden=true;toast.textContent='';}}
 function notice(message){
  if(!doc.body)return;
  if(!toast){toast=doc.createElement('div');toast.id='epik-shortcut-toast129';toast.setAttribute('role','status');toast.setAttribute('aria-live','polite');doc.body.append(toast);}
  clearTimeout(timer);toast.textContent=message;toast.hidden=false;timer=setTimeout(clearNotice,6000);
 }
 function setHidden(value){
  hidden=!!value;
  doc.documentElement.classList.toggle('epik-gui-hidden129',hidden);
  if(hidden)doc.documentElement.dataset.epikGuiHidden='true';else delete doc.documentElement.dataset.epikGuiHidden;
 }
 function toggleGUI(){
  if(!runtime?.canvas?.isConnected||runtime.joined===false)return;
  if(!hidden){runtime.hud?.menu?.close();doc.activeElement?.blur?.();setHidden(true);notice('Press F10 to regain GUI');}
  else{setHidden(false);clearNotice();}
 }
 function syncFullscreen(value){
  const next=!!value;
  if(!initializing&&next&&!fullscreen)notice('Press F11 to exit Fullscreen');
  if(!next&&fullscreen&&toast?.textContent==='Press F11 to exit Fullscreen')clearNotice();
  fullscreen=next;
 }
 function ready(){
  if(style)return;
  style=doc.createElement('style');style.textContent=`
   #epik-shortcut-toast129{position:fixed;z-index:2147483647;left:50%;top:max(24px,env(safe-area-inset-top));transform:translateX(-50%);max-width:calc(100vw - 32px);padding:13px 20px;border:1px solid #ffffff30;border-radius:10px;background:#202124ed;color:#fff;font:500 15px/1.4 Arial,sans-serif;text-align:center;box-shadow:0 4px 20px #0003;pointer-events:none!important;visibility:visible!important}
   #epik-shortcut-toast129[hidden]{display:none!important}
   html.epik-gui-hidden129 body *:not([data-epik-game-canvas129]):not(#epik-shortcut-toast129){visibility:hidden!important;pointer-events:none!important}
   html.epik-gui-hidden129 [data-epik-game-canvas129]{visibility:visible!important;pointer-events:auto!important}
  `;doc.head.append(style);
  if(native){stop=native.subscribe(syncFullscreen);native.state().then(value=>{fullscreen=!!value;initializing=false;}).catch(()=>{initializing=false;});}
  else fullscreen=!!doc.fullscreenElement;
 }
 const key=event=>{
  if(event.ctrlKey||event.metaKey||event.altKey||event.shiftKey)return;
  if(event.key==='F11'&&!native){
   event.preventDefault();event.stopImmediatePropagation();if(event.repeat)return;
   Promise.resolve().then(()=>doc.fullscreenElement?doc.exitFullscreen():doc.documentElement.requestFullscreen()).catch(()=>notice('Fullscreen is unavailable.'));return;
  }
  if(event.key==='F10'&&runtime){event.preventDefault();event.stopImmediatePropagation();if(!event.repeat)toggleGUI();return;}
  if(hidden&&['Escape','Tab','F1','F9','Enter','/','`'].includes(event.key)){event.preventDefault();event.stopImmediatePropagation();}
 };
 win.addEventListener('keydown',key,options);
 win.addEventListener('epik-toggle-gui129',toggleGUI,{signal:abort.signal});
 doc.addEventListener('fullscreenchange',()=>syncFullscreen(!!doc.fullscreenElement),{signal:abort.signal});
 const api=Object.freeze({
  bindGame(value){if(runtime===value)return;api.clearGame(runtime);runtime=value;runtime?.canvas?.setAttribute('data-epik-game-canvas129','');},
  clearGame(value){if(value!==runtime)return;runtime?.canvas?.removeAttribute('data-epik-game-canvas129');runtime=null;setHidden(false);clearNotice();},
  get hidden(){return hidden;},
  destroy(){api.clearGame(runtime);stop();abort.abort();toast?.remove();style?.remove();delete win.epikDisplayShortcuts129;}
 });
 win.epikDisplayShortcuts129=api;
 if(doc.readyState==='loading')doc.addEventListener('DOMContentLoaded',ready,{once:true,signal:abort.signal});else ready();
 win.addEventListener('pagehide',event=>{if(event.persisted){setHidden(false);clearNotice();}else api.destroy();},{signal:abort.signal});
})();

(() => {
 const api=window.epikAppUpdates;
 if(!api)return;
 const online=()=>api.check().catch(()=>{});
 window.addEventListener('online',online);
 window.addEventListener('pagehide',()=>window.removeEventListener('online',online),{once:true});
 const start=()=>{
  if(!/^\/(?:new\/)?account(?:\/|$)/.test(location.pathname)||document.getElementById('app-update-check'))return;
  const host=document.getElementById('settings-account');if(!host)return;
  const box=document.createElement('section');box.className='settings-card app-update-settings';box.setAttribute('aria-labelledby','app-update-title');
  const title=document.createElement('h3');title.id='app-update-title';title.textContent='App updates';
  const description=document.createElement('p');description.textContent='Epikblox checks automatically at startup, every 15 minutes, and when your connection returns.';
  const label=document.createElement('p');label.id='app-update-status';label.setAttribute('role','status');
  const retry=document.createElement('button');retry.type='button';retry.id='app-update-check';retry.className='settings-action';retry.textContent='Check for updates';
  box.append(title,description,label,retry);host.append(box);
  let phase='idle';
  const render=state=>{if(!state)return;phase=state.phase;label.textContent='Epikblox '+state.version+' · '+state.message;retry.disabled=['checking','downloading','installing'].includes(phase);retry.textContent=phase==='error'?'Retry update':phase==='ready'?'Install update':'Check for updates';};
  retry.onclick=()=>{retry.disabled=true;(phase==='ready'?api.install():api.check()).then(()=>api.state()).then(render).catch(()=>{retry.disabled=false;label.textContent='Could not check for updates. Try again when connected.';});};
  const unsubscribe=api.subscribe(render);window.addEventListener('pagehide',unsubscribe,{once:true});
  api.state().then(render).catch(()=>{});
 };
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
)EPIK118";
