// Recover timed-out lazy thumbnails when they enter the viewport. A list may
// finish its original timeout before an offscreen image starts downloading.
export function startImageRecovery(win=window){
 const doc=win.document,states=new WeakMap(),queued=new Set(),timers=new Set();let active=0,stopped=false;
 const source=value=>{try{const u=new URL(value,win.location.href);return u.origin===win.location.origin&&u.pathname==='/api/avatar-image'?u.href:null;}catch{return null;}};
 const unavailable=value=>value?.startsWith('data:image/svg+xml')&&/Avatar(?:%20| )unavailable/i.test(value);
 const visible=img=>{const r=img.getBoundingClientRect();return r.bottom>=-100&&r.top<=win.innerHeight+160&&r.right>=0&&r.left<=win.innerWidth;};
 function remember(img,oldValue){
  if(img.tagName!=='IMG')return;
  const current=img.getAttribute('src')||'',url=source(current)||source(oldValue);
  let state=states.get(img);
  if(url&&(!state||(!url.includes('imageRetry=')&&state.url!==url))){state={url,attempts:0,pending:false};states.set(img,state);}
  if(state&&unavailable(current)&&state.attempts<3){queued.add(img);observer?.observe(img);pump();}
 }
 function pump(){
  if(stopped||doc.hidden)return;
  for(const img of queued){
   if(active>=2)return;
   const state=states.get(img);
   if(!img.isConnected||!state||state.attempts>=3){queued.delete(img);observer?.unobserve(img);continue;}
   if(state.pending||!visible(img))continue;
   queued.delete(img);observer?.unobserve(img);state.pending=true;state.attempts++;active++;
   const probe=new win.Image(),url=new URL(state.url);url.searchParams.set('imageRetry',String(state.attempts));probe.decoding='async';
   let finished=false;
   const finish=ok=>{
    if(finished)return;finished=true;win.clearTimeout(timeout);timers.delete(timeout);probe.onload=probe.onerror=null;state.pending=false;active--;
    if(!stopped&&img.isConnected&&states.get(img)===state&&unavailable(img.getAttribute('src'))){
     if(ok){img.src=url.href;img.style.visibility='visible';img.removeAttribute('title');img.setAttribute('aria-busy','false');}
     else if(state.attempts<3){const timer=win.setTimeout(()=>{timers.delete(timer);queued.add(img);observer?.observe(img);pump();},1500*2**state.attempts);timers.add(timer);}
    }
    pump();
   };
   const timeout=win.setTimeout(()=>finish(false),22000);timers.add(timeout);probe.onload=()=>finish(true);probe.onerror=()=>finish(false);probe.src=url.href;
  }
 }
 const observer=win.IntersectionObserver?new win.IntersectionObserver(()=>pump(),{rootMargin:'160px'}):null;
 const mutations=new win.MutationObserver(records=>{for(const r of records){if(r.type==='attributes')remember(r.target,r.oldValue);else for(const n of r.addedNodes){if(n.nodeType!==1)continue;remember(n);for(const img of n.querySelectorAll('img'))remember(img);}}});
 for(const img of doc.querySelectorAll('img'))remember(img);
 mutations.observe(doc.documentElement,{childList:true,subtree:true,attributes:true,attributeOldValue:true,attributeFilter:['src']});
 doc.addEventListener('visibilitychange',pump);win.addEventListener('scroll',pump,{passive:true});win.addEventListener('resize',pump);
 function dispose(){stopped=true;mutations.disconnect();observer?.disconnect();queued.clear();for(const timer of timers)win.clearTimeout(timer);timers.clear();doc.removeEventListener('visibilitychange',pump);win.removeEventListener('scroll',pump);win.removeEventListener('resize',pump);}
 win.addEventListener('pagehide',dispose,{once:true});return {dispose};
}
if(typeof window!=='undefined')startImageRecovery();
