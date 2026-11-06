#pragma once
const char* BRIDGE_JS=R"EPIK_BRIDGE((() => {
 'use strict';
 const SITE='https://epikblox-website.justusguy421.workers.dev';
 if(location.origin!==SITE||window!==window.top||!window.chrome?.webview)return;
 const transport=window.chrome.webview,pending=new Map(),subscribers=new Set();let sequence=0,joining=false;
 const request=(action,extra={})=>new Promise((resolve,reject)=>{const id=++sequence;const timer=setTimeout(()=>{pending.delete(id);reject(Error('The app did not respond.'));},15000);pending.set(id,{resolve,reject,timer});transport.postMessage({action,id,...extra});});
 window.epikAppUpdates=Object.freeze({state:()=>request('update-state'),check:()=>request('update-check'),install:()=>request('update-install'),continueStartup:()=>Promise.resolve(true),subscribe:fn=>{subscribers.add(fn);return()=>subscribers.delete(fn);}});
 transport.addEventListener('message',event=>{const message=event.data;
  if(message.kind==='response'){const item=pending.get(message.id);if(!item)return;pending.delete(message.id);clearTimeout(item.timer);message.ok?item.resolve(message.value):item.reject(Error(message.error||'App request failed.'));}
  else if(message.kind==='update')for(const fn of subscribers)fn(message.state);
  else if(message.kind==='launch')launch(message.uri);
  else if(message.kind==='resume-available')updateResume(Boolean(message.available));
 });
 const official={'crossroads':'Crossroads','test':'Crossroads','doomspire':'DoomSpire and Towers','fencing':'Fencing','midnight-sword-fight':'Midnight Sword Fight','speeding-wall':'Be Crushed by a Speeding Wall!','moon-falling':'Moon Falling','terrian-test':'Terrian Test','teapots-of-doom':'Dodge The Teapots of Doom'};
 const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
 function parse(value){try{if(typeof value!=='string'||value.length>512)return null;const u=new URL(value,SITE);let game,server;
  if(u.protocol==='epikblox:'){if(u.hostname!=='play'||u.username||u.password||u.port||u.hash||!['','/'].includes(u.pathname)||[...u.searchParams.keys()].some(k=>!['game','serverId'].includes(k))||u.searchParams.getAll('game').length!==1)return null;game=u.searchParams.get('game');}
  else {if(u.origin!==SITE)return null;const path=u.pathname.replace(/^\/new(?=\/)/,'');const c=/^\/play\/community\/([1-9][0-9]{0,14})(?:\/[^/]+)?\/?$/.exec(path),o=/^\/play\/([^/]+)\/?$/.exec(path);game=c?'community:'+c[1]:o?.[1];}
  server=u.searchParams.get('serverId');if(u.searchParams.getAll('serverId').length>1||server&&!uuid.test(server)||!(Object.hasOwn(official,game)||/^community:[1-9][0-9]{0,14}$/.test(game||'')))return null;
  return{game:game==='test'?'crossroads':game,serverId:server||''};
 }catch{return null;}}
 const read=async(path,options)=>{const r=await fetch(path,{credentials:'same-origin',...options}),data=await r.json();if(!r.ok)throw Error(data.error||'The game could not connect. Please retry.');return data;};
 function status(text){let box=document.getElementById('epik-native-launch-status');if(!box){box=document.createElement('div');box.id='epik-native-launch-status';box.setAttribute('role','status');box.style.cssText='position:fixed;bottom:24px;left:50%;transform:translateX(-50%);z-index:100000;background:#181818;color:#fff;padding:14px 22px;border:1px solid #666;border-radius:6px;max-width:90vw;font:16px SourceSansPro,Arial,sans-serif';document.body.append(box);}box.textContent=text;box.hidden=!text;}
 async function launch(value){const target=parse(value);if(!target||joining)return;joining=true;
  try{status('Opening EpikBlox…');const me=await read('/api/me');
   if(!me.loggedIn){sessionStorage.setItem('epik.native.pending',value);if(!/^\/(?:new\/)?login\/?$/.test(location.pathname))location.assign('/new/login/');else status('Sign in to join your game.');return;}
   let game;if(target.game.startsWith('community:')){const data=await read('/api/community-games/'+target.game.slice(10));game={gameId:data.gameId,placeId:data.placeId,revision:data.revision,name:data.name,creator:data.creator,url:data.url};}
   else game={gameId:target.game,name:official[target.game],creator:'EpikBlox',url:'/games/'+target.game};
   if(target.serverId)game.serverId=target.serverId;
   const ticket=await read('/api/multiplayer-ticket?game='+encodeURIComponent(game.gameId)+(target.serverId?'&serverId='+encodeURIComponent(target.serverId):''),{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
   await request('launch-game',{game,ticket:{server:ticket.server,token:ticket.token}});sessionStorage.removeItem('epik.native.pending');status('');
  }catch(error){status(error.message);}finally{joining=false;}
 }
 Object.defineProperty(window,'epikNativeLaunch',{value:launch,writable:false,configurable:false});
 document.addEventListener('click',event=>{const a=event.target.closest?.('a[href]');if(!a||event.button>0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;const target=parse(a.href);if(!target)return;event.preventDefault();event.stopImmediatePropagation();launch(a.href);},true);
 document.addEventListener('contextmenu',event=>event.preventDefault(),true);
 function updateResume(available){const b=document.getElementById('epik-native-resume');if(b)b.hidden=!available;}
 async function settings(){const host=document.getElementById('settings-account');if(!host||document.getElementById('epik-native-presence'))return;
  const section=document.createElement('section');section.className='settings-card';const title=document.createElement('h3');title.textContent='Discord Rich Presence';
  const label=document.createElement('label'),toggle=document.createElement('input');toggle.type='checkbox';toggle.id='epik-native-presence';label.append(toggle,document.createTextNode(' Show EpikBlox activity in Discord'));
  const note=document.createElement('p');note.textContent='Shows browsing or your current game while Discord desktop is open. No account credentials are shared.';
  const message=document.createElement('p');message.setAttribute('role','status');section.append(title,label,note,message);
  const resume=document.createElement('button');resume.id='epik-native-resume';resume.className='settings-action';resume.textContent='Return to game';resume.hidden=true;resume.onclick=()=>request('resume-game').catch(e=>message.textContent=e.message);section.append(resume);host.append(section);
  toggle.onchange=async()=>{try{const result=await request('presence-set',{enabled:toggle.checked});message.textContent=result.status;}catch(e){message.textContent=e.message;}};
  try{const result=await request('presence-state');toggle.checked=result.enabled;message.textContent=result.status;updateResume(result.playing);}catch(e){message.textContent=e.message;}
 }
 function ready(){const style=document.createElement('style');style.textContent='html,body,*{scrollbar-width:none!important}::-webkit-scrollbar{display:none!important}body{user-select:text!important;-webkit-user-select:text!important}img{user-select:all!important;-webkit-user-select:all!important}.app-update-status{display:none!important}';document.head.append(style);
  settings();let value;try{value=sessionStorage.getItem('epik.native.pending');}catch{}if(value&&!/^\/(?:new\/)?login\/?$/.test(location.pathname))launch(value);
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ready,{once:true});else ready();
})();

(() => {
 const api=window.epikAppUpdates;
 if(!api||document.documentElement.dataset.epikApp!=='desktop')return;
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
)EPIK_BRIDGE";
