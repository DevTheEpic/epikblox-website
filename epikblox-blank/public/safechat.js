import {gameRuntime} from './gameplay-72.js?v=72';
import {createChatBubbles} from './chat-bubbles.js?v=68';
import {playerColor} from './player-colors.js';
import {gamePlayers} from './gameplay-72.js?v=72';
import {isChatMuted,setChatMuted} from './chat-preferences86.js?v=86';
export const isConsoleCommand=text=>/^\s*\/console\s*$/i.test(text);
export const isLocalChatCommand=text=>/^\s*\/(?:clear|help|\?|mute|unmute)(?:\s|$)/i.test(text);
function openDeveloperConsole(){const hud=gameRuntime(globalThis.document)?.hud;if(typeof hud?.showConsole!=='function')return false;hud.showConsole();return true;}
export async function createSafeChat({camera,getSocket,getSelfId,getActor,resetInput,blocked=()=>false,runCommand=()=>false,openConsole=openDeveloperConsole,fetcher=fetch,createBubbles=createChatBubbles}){
 const response=await fetcher('/safechat.json',{cache:'default',signal:AbortSignal.timeout(10000)});if(!response.ok)throw Error('Safe chat phrases could not load.');
 const tree=await response.json(),phrases=new Map();
 function index(nodes){for(const node of nodes){if(typeof node.id!=='string'||typeof node.text!=='string'||!Array.isArray(node.children))throw Error('Invalid safe chat phrases.');phrases.set(node.id,node.text);index(node.children);}}index(tree);
 const doc=document,win=doc.defaultView,controller=new win.AbortController(),events={signal:controller.signal},make=(tag,parent,text)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;parent?.append(n);return n;};
 const skin=make('link',doc.head);skin.rel='stylesheet';skin.href='/classic-chat.css?v=68';
 const root=make('div',doc.body);root.id='epik-chat';root.dataset.minimized='false';
 const history=make('section',root);history.id='epik-chat-history';history.setAttribute('aria-label','Chat');
 const log=make('div',history);log.id='epik-chat-log';log.setAttribute('role','log');log.setAttribute('aria-live','polite');log.setAttribute('aria-label','Chat history');log.tabIndex=0;
 const minimize=make('button',history,'−');minimize.id='epik-chat-minimize';minimize.type='button';minimize.setAttribute('aria-label','Minimize chat');minimize.setAttribute('aria-expanded','true');
 const form=make('form',root);form.id='epik-chat-compose';
 const input=make('input',form);input.id='epik-chat-input';input.maxLength=160;input.autocomplete='off';input.setAttribute('aria-label','Chat message');input.placeholder='To chat click here or press "/" or "-" key';
 const submit=make('button',form,'Send');submit.id='epik-chat-submit';submit.type='submit';
 const status=make('span',root);status.id='epik-chat-status';status.setAttribute('role','status');
 const toggle=make('button',root);toggle.id='epik-chat-toggle';toggle.type='button';toggle.title='Super Safe Chat';toggle.setAttribute('aria-label','Super Safe Chat');toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-controls','epik-safe-menu');
 const menu=make('div',root);menu.id='epik-safe-menu';menu.hidden=true;menu.setAttribute('aria-label','Super Safe Chat');
 const entries=[],trail=[],bubbles=createBubbles({camera,getActor,getSelfId,document:doc});let socket=null,disposed=false,pending=null,cooldown=0,noticeUntil=0,notice='',lastAvailability=0,followLatest=true;
 log.addEventListener('scroll',()=>{if(!log.hidden)followLatest=log.scrollHeight-log.scrollTop-log.clientHeight<24;},events);
 const ready=()=>!blocked()&&getSocket()?.readyState===1;
 function minimizeChat(value){root.dataset.minimized=String(value);log.hidden=value;if(value){closeSafe();input.blur();}else if(followLatest)log.scrollTop=log.scrollHeight;minimize.textContent=value?'+':'−';minimize.setAttribute('aria-label',value?'Restore chat':'Minimize chat');minimize.setAttribute('aria-expanded',String(!value));}
 minimize.onclick=()=>minimizeChat(root.dataset.minimized!=='true');
 function focusChat(){if(blocked())return;resetInput();minimizeChat(false);closeSafe();if(doc.pointerLockElement)doc.exitPointerLock?.();input.focus();}
 function closeSafe(){if(menu.hidden&&!trail.length&&!menu.childNodes.length)return;menu.hidden=true;toggle.setAttribute('aria-expanded','false');trail.length=0;menu.replaceChildren();}
 function setNotice(text,ms=5000){notice=text;noticeUntil=performance.now()+ms;availability();}
 function availability(){
  const now=performance.now();if(pending&&now>pending.until){pending=null;setNotice('Message not confirmed. You can try again.');return;}
  const waiting=now<cooldown||!!pending,disabled=!ready()||waiting,submitDisabled=!input.value.trim()||(!isConsoleCommand(input.value)&&!isLocalChatCommand(input.value)&&disabled);if(submit.disabled!==submitDisabled)submit.disabled=submitDisabled;
  if(!menu.hidden)for(const b of menu.querySelectorAll('.epik-chat-send'))if(b.disabled!==disabled)b.disabled=disabled;
  const text=now<noticeUntil?notice:'';if(status.textContent!==text)status.textContent=text;
 }
 function showSafe(){
  if(blocked())return;if(doc.pointerLockElement)doc.exitPointerLock?.();menu.hidden=false;toggle.setAttribute('aria-expanded','true');drawColumns();
 }
 function drawColumns(focusDepth){
  const scrolls=[...menu.children].map(column=>column.scrollTop);menu.replaceChildren();let nodes=tree,anchor=toggle.getBoundingClientRect();
  const touch=win.matchMedia?.('(pointer:coarse)').matches,visibleStart=win.innerWidth<500?Math.max(0,trail.length-1):0;
  for(let depth=0;depth<=trail.length;depth++){
   const column=make('div',menu);column.className='epik-safe-column';column.setAttribute('role','menu');column.setAttribute('aria-label',depth?trail[depth-1].text:'Super Safe Chat');
   const active=trail[depth];let nextAnchor=null;
   if(depth===visibleStart&&depth>0){const back=make('button',column,'‹ Back');back.type='button';back.onclick=()=>{trail.splice(Math.max(0,depth-1));drawColumns(depth-1);};}
   for(const entry of nodes){
    const row=make('div',column);row.className='epik-safe-row';const send=make('button',row,entry.text);send.type='button';send.className='epik-chat-send';send.title=entry.text;send.setAttribute('role','menuitem');send.onclick=()=>sendPhrase(entry.id);
    if(entry.children.length){
     const more=make('button',row,'›');more.type='button';more.className='epik-chat-open';more.setAttribute('aria-label','More '+entry.text+' phrases');more.setAttribute('aria-haspopup','menu');more.setAttribute('aria-expanded',String(active?.id===entry.id));
     const expand=focus=>{if(trail[depth]?.id===entry.id){if(focus)menu.querySelectorAll('.epik-safe-column')[depth+1]?.querySelector('button')?.focus();return;}trail.splice(depth,Infinity,entry);drawColumns(focus?depth+1:undefined);};
     more.onclick=()=>expand(true);row.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse')expand(false);});
     row.addEventListener('keydown',e=>{if(e.key==='ArrowRight'){e.preventDefault();expand(true);}});
    }
    if(!entry.children.length)row.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse'&&trail.length>depth){trail.splice(depth);drawColumns();}});
    if(active?.id===entry.id)nextAnchor=row;
   }
   column.hidden=depth<visibleStart;
   const width=touch?150:Math.min(180,Math.max(100,...nodes.map(n=>n.text.length*6+25))),height=Math.min(win.innerHeight-24,(nodes.length+(depth===visibleStart&&depth>0?1:0))*(touch?30:20));
   const left=depth===visibleStart?45:Math.min(win.innerWidth-width-4,anchor.right+1),top=Math.max(4,Math.min(win.innerHeight-height-12,anchor.top||win.innerHeight*.35));
   column.style.width=width+'px';column.style.left=Math.max(4,left)+'px';column.style.top=top+'px';
   column.scrollTop=scrolls[depth]||0;
   if(nextAnchor){anchor=nextAnchor.getBoundingClientRect();if(!anchor.width)anchor={right:left+width,top};}
   if(focusDepth===depth)column.querySelector('button')?.focus();
   nodes=active?.children||[];
  }
  availability();
 }
 toggle.onclick=()=>menu.hidden?showSafe():closeSafe();
 menu.addEventListener('keydown',e=>{
  const column=e.target.closest('.epik-safe-column');if(!column)return;
  if(e.key==='Escape'){e.preventDefault();closeSafe();toggle.focus();return;}
  if(e.key==='ArrowLeft'&&trail.length){e.preventDefault();trail.pop();drawColumns(trail.length);return;}
  if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
  const buttons=[...column.querySelectorAll('.epik-chat-send,button')].filter((b,i,a)=>!b.disabled&&a.indexOf(b)===i),at=buttons.indexOf(doc.activeElement);e.preventDefault();buttons[e.key==='Home'?0:e.key==='End'?buttons.length-1:(at+(e.key==='ArrowUp'?-1:1)+buttons.length)%buttons.length]?.focus();
 },events);
 function sendText(){
  if(isLocalChatCommand(input.value)){
   const [,command,target='']=/^\s*\/(\S+)\s*(.*?)\s*$/.exec(input.value),name=command.toLowerCase();
   if(name==='clear'){log.replaceChildren();entries.length=0;bubbles.clear();followLatest=true;setNotice('Chat cleared.');}
   else if(name==='help'||name==='?')system('Chat commands: /clear, /mute Username, /unmute Username, /e dance, /console.');
   else{const people=gamePlayers(doc),person=people.find(p=>p.name.toLowerCase()===target.toLowerCase());
    if(!target)system('Type /'+name+' followed by a player username.');
    else if(!person)system('That player is not in this server.');
    else if(person.id===getSelfId())system('You cannot mute yourself.');
    else{setChatMuted(person.name,name==='mute',doc);system(person.name+(name==='mute'?' muted for this session.':' unmuted.'));}
   }
   input.value='';input.blur();availability();return;
  }
  if(isConsoleCommand(input.value)){if(!openConsole()){setNotice('Developer console is still loading. Try again in a moment.');return;}input.value='';input.blur();availability();return;}
  if(!ready()||!input.value.trim()||pending||performance.now()<cooldown)return;const connection=getSocket(),raw=input.value;
  if(runCommand(raw)){input.value='';input.blur();availability();return;}
  if(connection.bufferedAmount>65536){setNotice('Connection is busy. Try again in a moment.');return;}
  try{connection.send(JSON.stringify({type:'chat',text:raw}));pending={raw,until:performance.now()+10000};cooldown=performance.now()+1500;input.blur();availability();}catch{setNotice('Message could not send. Try again.');}
 }
 function sendPhrase(id){if(!ready()||!phrases.has(id)||pending||performance.now()<cooldown||getSocket().bufferedAmount>65536)return;try{getSocket().send(JSON.stringify({type:'safechat',phrase:id}));cooldown=performance.now()+1500;closeSafe();}catch{setNotice('Message could not send. Try again.');}}
 form.addEventListener('submit',e=>{e.preventDefault();sendText();},events);input.addEventListener('input',availability,events);input.addEventListener('focus',resetInput,events);
 function receive(event){
  if(event.currentTarget!==socket)return;let data;try{data=JSON.parse(event.data);}catch{return;}
  if(data.type==='chat-error'){pending=null;if(typeof data.message==='string'&&data.message.length<=200)setNotice(data.message);return;}
  if(data.type==='chat-command'&&data.command==='dance'){if(pending&&input.value===pending.raw)input.value='';pending=null;availability();input.blur();return;}
  const text=data.type==='safechat'?phrases.get(data.phrase):data.type==='chat'?data.text:null;
  if(typeof text!=='string'||!text.length||text.length>160||typeof data.id!=='string'||typeof data.name!=='string'||data.name.length>40)return;
  if(data.type==='chat'&&data.id===getSelfId()){if(pending&&input.value===pending.raw)input.value='';pending=null;noticeUntil=0;availability();}
  if(data.id!==getSelfId()&&isChatMuted(data.name,doc))return;
  const now=performance.now(),actor=getActor(data.id)
  const atBottom=followLatest,previousTop=log.scrollTop,line=make('div',log);
  const name=make('span',line,'['+data.name+']: ');name.style.color=actor?.nameColor||playerColor(data.name);make('span',line,text);entries.push(line);
  let removedHeight=0;while(entries.length>200){const old=entries.shift();removedHeight+=old.getBoundingClientRect().height;old.remove();}
  if(!log.hidden)log.scrollTop=atBottom?log.scrollHeight:Math.max(0,previousTop-removedHeight);
  if(!actor)return;
  bubbles.add(data.id,text,now);
 }
 function update(){
  if(disposed)return;const connection=getSocket();
  if(connection!==socket){socket?.removeEventListener('message',receive);socket=connection;pending=null;socket?.addEventListener('message',receive);bubbles.clear();}
  const now=performance.now();if(now-lastAvailability>200){availability();lastAvailability=now;}if(blocked()){closeSafe();if(doc.activeElement===input)input.blur();}
  bubbles.update(now);
 }
 root.addEventListener('pointerdown',e=>e.stopPropagation(),events);root.addEventListener('keydown',e=>{if(e.target===input)e.stopPropagation();if(e.key==='Escape'){e.preventDefault();closeSafe();input.blur();}},events);
 doc.addEventListener('keydown',e=>{if(blocked()||e.defaultPrevented||e.isComposing||e.ctrlKey||e.altKey||e.metaKey||!['/','-','Enter'].includes(e.key)||root.contains(e.target)||e.target.closest?.('input,textarea,select,button,a,[contenteditable="true"]'))return;e.preventDefault();e.stopPropagation();focusChat();},{...events,capture:true});
 doc.addEventListener('pointerdown',e=>{if(!root.contains(e.target))closeSafe();},events);win.addEventListener('resize',()=>{if(!menu.hidden)drawColumns();},events);
 function system(text){
  const atBottom=followLatest,previousTop=log.scrollTop,line=make('div',log);
  make('span',line,text).style.color='#ffd24a';entries.push(line);
  let removedHeight=0;while(entries.length>200){const old=entries.shift();removedHeight+=old.getBoundingClientRect().height;old.remove();}
  if(!log.hidden)log.scrollTop=atBottom?log.scrollHeight:Math.max(0,previousTop-removedHeight);
  setNotice(text);
 }
 function dispose(){if(disposed)return;disposed=true;controller.abort();socket?.removeEventListener('message',receive);bubbles.dispose();root.remove();skin.remove();}
 doc.addEventListener('epik-chat-mute-change',()=>bubbles.clear(),events);
 win.addEventListener('pagehide',dispose,events);availability();update();return{update,render:renderer=>bubbles.render(renderer),dispose,focus:focusChat,openSafe:showSafe,system};
}
