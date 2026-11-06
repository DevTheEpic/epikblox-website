import {readJSONResponse} from './json-response.js';

export function createClassicWidgets({root,menu,fetcher=(...args)=>fetch(...args),resetInput=()=>{}}){
 const doc=root.ownerDocument,win=doc.defaultView,abort=new win.AbortController(),events={signal:abort.signal};
 const make=(tag,text)=>{const el=doc.createElement(tag);if(text!==undefined)el.textContent=text;return el;};
 const notices=make('section');notices.id='classic-notifications';notices.setAttribute('aria-label','Notifications');notices.setAttribute('aria-live','polite');root.append(notices);
 let disposed=false,consoleLog=null,statsLine=null,lastStats=0,friendLoaded=false,purchaseGeneration=0;
 const timers=new Set(),logs=[],friendState=new Map(),shownRequests=new Set(),filters={info:true,warning:true,error:true};
 function notify(title,text,onSelect){
  if(disposed)return;const card=make('div');card.className='classic-notification';
  const content=make(onSelect?'button':'div');if(onSelect){content.type='button';content.onclick=()=>{card.remove();onSelect();};}content.append(make('strong',title),make('span',text));
  const close=make('button','×');close.type='button';close.setAttribute('aria-label','Dismiss '+title);close.onclick=()=>card.remove();card.append(content,close);notices.append(card);while(notices.children.length>3)notices.firstElementChild.remove();
  const timer=win.setTimeout(()=>{card.remove();timers.delete(timer);},onSelect?15000:6000);timers.add(timer);
 }
 function drawLogs(){if(!consoleLog?.isConnected)return;const atEnd=consoleLog.scrollHeight-consoleLog.scrollTop-consoleLog.clientHeight<30;consoleLog.replaceChildren();for(const row of logs){if(!filters[row.kind])continue;const line=make('div',row.time+' -- '+row.text);line.dataset.kind=row.kind;consoleLog.append(line);}if(atEnd)consoleLog.scrollTop=consoleLog.scrollHeight;}
 function log(kind,text){if(disposed)return;logs.push({kind:filters[kind]===undefined?'info':kind,text:String(text).slice(0,1000),time:new Date().toLocaleTimeString()});if(logs.length>300)logs.shift();drawLogs();}
 function showConsole(){
  menu.custom('Developer Console',(body,{action})=>{
   body.dataset.page='console';const tabs=make('div');tabs.className='classic-console-tabs';const local=action('Local Console',()=>{});local.setAttribute('aria-pressed','true');const server=action('Server Console',()=>{});server.disabled=true;server.title='Server logs are available only through the hosting dashboard.';tabs.append(local,server);body.append(tabs);
   const controls=make('div');controls.className='classic-console-filters';for(const key of Object.keys(filters)){const label=make('label'),check=make('input');check.type='checkbox';check.checked=filters[key];check.onchange=()=>{filters[key]=check.checked;drawLogs();};label.append(check,make('span',key==='info'?'Output':key==='warning'?'Warnings':'Errors'));controls.append(label);}controls.append(action('Clear',()=>{logs.length=0;drawLogs();}));body.append(controls);
   statsLine=make('p','Waiting for a game frame…');statsLine.id='classic-console-stats';consoleLog=make('div');consoleLog.id='classic-console-log';consoleLog.setAttribute('role','log');consoleLog.tabIndex=0;body.append(statsLine,consoleLog,action('Close',()=>menu.close()));drawLogs();
   const title=body.querySelector('h2');title.title='Drag to move';title.style.touchAction='none';let drag=null;
   title.onpointerdown=e=>{if(e.button!==0)return;e.preventDefault();title.setPointerCapture?.(e.pointerId);const rect=body.getBoundingClientRect();drag={id:e.pointerId,x:e.clientX,y:e.clientY,left:rect.left,top:rect.top};};
   title.onpointermove=e=>{if(drag?.id!==e.pointerId)return;body.style.position='fixed';body.style.margin='0';body.style.left=Math.max(0,Math.min(win.innerWidth-100,drag.left+e.clientX-drag.x))+'px';body.style.top=Math.max(0,Math.min(win.innerHeight-50,drag.top+e.clientY-drag.y))+'px';};title.onpointerup=title.onpointercancel=()=>{drag=null;};
  });
 }
 async function json(url,body){const response=await fetcher(url,{credentials:'same-origin',cache:'no-store',...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});const data=await readJSONResponse(response,'Game service');if(!response.ok)throw Error(data.error||'The request could not be completed.');return data;}
 function friendPopup(row){
  menu.custom('Friend Request',(body,{action,close})=>{
   const avatar=make('img');avatar.className='classic-popup-avatar';avatar.src='/api/avatar-image?user='+encodeURIComponent(row.player.username);avatar.alt=row.player.username;avatar.onerror=()=>avatar.remove();
   body.append(avatar,make('p','Would you like to be friends with '+row.player.username+'?'));const buttons=make('div');buttons.className='menu-buttons';const status=make('p');status.setAttribute('role','status');body.append(status,buttons);
   const decide=async choice=>{for(const b of buttons.children)b.disabled=true;status.textContent='Sending…';try{await json('/api/friends',{playerId:row.player.playerId,requestId:row.requestId,action:choice});friendState.set(row.player.playerId,choice==='accept'?'friends':'none');if(body.contains(buttons))close();notify(choice==='accept'?'New Friend':'Friend Request',choice==='accept'?'You are now friends with '+row.player.username+'.':'Request declined.');}catch(error){status.textContent=error.message;for(const b of buttons.children)b.disabled=false;}};
   buttons.append(action('Accept',()=>decide('accept')),action('Decline',()=>decide('decline')));
  });
 }
 function friends(data){
  for(const row of data.items||[]){
   if(row.relationship==='incoming'&&row.requestId&&!shownRequests.has(row.requestId)){shownRequests.add(row.requestId);notify('Friend Request','From '+row.player.username,()=>friendPopup(row));}
   if(friendLoaded&&row.relationship==='friends'&&friendState.get(row.player.playerId)==='outgoing')notify('New Friend',row.player.username+' accepted your friend request.');
   friendState.set(row.player.playerId,row.relationship);
  }
  friendLoaded=true;
 }
 async function promptPurchase(itemId){
  const generation=++purchaseGeneration;let bodyRef;
  menu.custom('Purchase Item',(body,{action,close})=>{bodyRef=body;body.append(make('p','Loading item…'),action('Cancel',close));});
  const current=()=>!disposed&&generation===purchaseGeneration&&menu.open&&bodyRef.dataset.purchase===String(generation);
  bodyRef.dataset.purchase=String(generation);
  try{
   const data=await json('/api/catalog');if(!current())return;const item=(data.items||[]).find(row=>row.id===itemId);if(!item)throw Error('This item is not available for in-game purchase. Open the catalog to view uploaded accessories.');
   menu.custom('Purchase Item',(body,{action,close})=>{
    bodyRef=body;body.dataset.purchase=String(generation);const info=make('p');info.textContent=data.owned?.includes(item.id)?'You already own '+item.name+'.':'Would you like to buy '+item.name+' for '+(item.price===0?'FREE':item.price+' Bobux')+'?';body.append(info);
    const status=make('p');status.setAttribute('role','status');const buttons=make('div');buttons.className='menu-buttons';body.append(status,buttons);
    if(!data.owned?.includes(item.id))buttons.append(action(item.price===0?'Take Free':'Buy Now',async()=>{for(const b of buttons.children)b.disabled=true;status.textContent='Purchasing…';try{await json('/api/catalog/buy',{itemId:item.id});if(current()){status.textContent='You now own '+item.name+'.';buttons.replaceChildren(action('OK',close));}}catch(error){if(current()){status.textContent=error.message;for(const b of buttons.children)b.disabled=false;}}}));buttons.append(action(data.owned?.includes(item.id)?'OK':'Cancel',close));
   });
  }catch(error){if(current())menu.custom('Purchase Item',(body,{action,close})=>body.append(make('p',error.message),action('OK',close)));}
 }
 win.addEventListener('keydown',e=>{if(e.key!=='F9'||e.defaultPrevented||e.repeat||e.target.closest?.('input,textarea,select,[contenteditable="true"]'))return;e.preventDefault();showConsole();},events);
 const onError=e=>log('error',e.message||'A client error occurred.');win.addEventListener('error',onError,events);
 log('info','EpikBlox client console ready.');
 return{notify,log,showConsole,friends,promptPurchase,
  tick(dt,info,connection){lastStats+=dt;if(lastStats<.5)return;lastStats=0;if(statsLine?.isConnected)statsLine.textContent=Math.round(1/Math.max(.001,dt))+' FPS  |  '+(info?.render?.calls||0)+' draw calls  |  '+(info?.render?.triangles||0).toLocaleString()+' triangles  |  '+connection;},
  message(title,text){menu.custom(String(title).slice(0,80),(body,{action,close})=>body.append(make('p',String(text).slice(0,2000)),action('OK',close)));},
  destroy(){disposed=true;purchaseGeneration++;abort.abort();for(const timer of timers)win.clearTimeout(timer);notices.remove();}
 };
}
