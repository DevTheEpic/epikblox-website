import {playerColor} from './player-colors.js';
import {roleFor} from './chat-roles.js?v=1';
export async function createSafeChat({camera,getSocket,getSelfId,getActor,resetInput,blocked=()=>false}) {
  const response = await fetch('/safechat.json',{cache:'no-cache',signal:AbortSignal.timeout(10000)});
  if (!response.ok) throw new Error('Safe chat phrases could not load.');
  const tree = await response.json();
  const phrases = new Map();
  function index(nodes) {
    for (const node of nodes) {
      if (typeof node.id !== 'string' || typeof node.text !== 'string' || !Array.isArray(node.children)) {
        throw new Error('Invalid safe chat phrases.');
      }
      phrases.set(node.id,node.text);
      index(node.children);
    }
  }
  index(tree);
  const controller = new AbortController();
  const options = {signal:controller.signal};
  const style = document.createElement('style');
  style.textContent = `
    #epik-chat{--chat-width:min(310px,44vw);position:fixed;left:14px;top:60px;z-index:20;font:16px Arial,sans-serif}
    #epik-chat button{font:inherit;color:#111;background:#fff;border:2px solid #333;cursor:pointer;min-height:40px}
    #epik-chat button:hover{background:#d9eafa}
    #epik-chat button:focus-visible{outline:3px solid #2472ad;outline-offset:1px}
    #epik-chat button:disabled{color:#777;cursor:default;background:#eee}
    #epik-chat #epik-chat-toggle{position:fixed;left:14px;top:12px;padding:0;width:44px;height:40px;border:0;background:transparent url('/assets/2008/Chat.png') center/32px 23px no-repeat}
    #epik-chat #epik-chat-toggle:hover{background-image:url('/assets/2008/Chat_ovr.png')}
    #epik-chat #epik-chat-toggle:active{background-image:url('/assets/2008/Chat_dn.png')}
    #epik-chat #epik-chat-minimize{position:fixed;left:58px;top:18px;width:28px;height:28px;min-height:28px;padding:0;border:0;border-radius:3px;background:#fff5;color:#333;font-size:16px;line-height:28px}
    #epik-chat #epik-chat-minimize:hover,#epik-chat #epik-chat-minimize:focus-visible{background:#fffc}
    #epik-chat #epik-chat-heading-minimize{width:28px;height:28px;min-height:28px;padding:0;border:0;background:transparent;color:#fff;font-size:16px;line-height:28px}
    #epik-chat #epik-chat-heading-minimize:hover{background:#ffffff26}
    #epik-chat-menu{position:relative;width:var(--chat-width);box-sizing:border-box;max-height:calc(100dvh - 80px);overflow-y:auto;overscroll-behavior:contain;background:#eee;border:2px solid #222;box-shadow:3px 3px #0004}
    #epik-chat-menu[hidden]{display:none}
    #epik-chat [hidden]{display:none!important}
    #epik-chat-tabs{display:flex;padding:5px 5px 0;gap:5px}
    #epik-chat-tabs button{flex:1}
    #epik-chat-tabs button[aria-selected="true"]{background:#c4ddf1;font-weight:bold;border-bottom-color:#2472ad}
    #epik-chat-compose{padding:9px}
    #epik-chat-compose label{display:block;font-size:14px;margin-bottom:6px}
    #epik-chat-input{box-sizing:border-box;width:100%;resize:none;min-height:70px;max-height:25dvh;font:16px Arial,sans-serif;padding:7px;border:2px inset #ccc}
    #epik-chat-compose-footer{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:5px}
    #epik-chat-compose-footer small{font-size:12px;color:#444}
    #epik-chat-submit{min-width:78px}
    #epik-chat-heading{display:flex;align-items:center;gap:10px;padding:6px;background:#74a8d3;color:#fff}
    #epik-chat-title{flex:1;font-weight:bold}
    #epik-chat-list{max-height:min(45dvh,350px);overflow:auto;overscroll-behavior:contain;padding:5px}
    .epik-chat-row{display:flex;gap:4px;margin:3px 0}
    .epik-chat-row .epik-chat-send{flex:1;text-align:left;padding:7px 9px}
    .epik-chat-row .epik-chat-open{width:42px;flex:none}
    #epik-chat-status{display:block;padding:7px 9px;font-size:13px}
    #epik-chat-log{position:fixed;top:60px;left:14px;width:min(330px,calc(100vw - 130px));max-height:min(46dvh,360px);overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;z-index:15;font:15px EpikFont,Arial,sans-serif}
    #epik-chat-log:empty{display:none}
    #epik-chat[data-open="true"] #epik-chat-log{left:calc(24px + var(--chat-width));width:min(330px,calc(100vw - var(--chat-width) - 38px))}
    #epik-chat-log div{background:#ffffffdc;margin-bottom:4px;padding:5px 8px;overflow-wrap:anywhere}
    .epik-chat-bubble{position:fixed;left:0;top:0;max-width:220px;padding:9px 13px;background:white;color:black;border:2px solid #333;border-radius:12px;font:16px Arial,sans-serif;text-align:center;overflow-wrap:anywhere;pointer-events:none;z-index:12;transform:translate(-50%,-100%)}
    .epik-chat-bubble:after{content:'';position:absolute;left:50%;bottom:-8px;width:12px;height:12px;background:white;border-right:2px solid #333;border-bottom:2px solid #333;transform:translateX(-50%) rotate(45deg)}
    @media(max-width:600px){#epik-chat{font-size:14px}#epik-chat-heading{gap:4px;padding:4px}#epik-chat-tabs{gap:3px;padding:3px}#epik-chat-compose{padding:5px}#epik-chat-log{font-size:14px}}
  `;
  document.head.append(style);
  function element(tag,parent,text) {
    const item = document.createElement(tag);
    if (text !== undefined) item.textContent = text;
    parent.append(item);
    return item;
  }
  function button(parent,text,action) {
    const item = element('button',parent,text);
    item.type = 'button';
    item.addEventListener('click',action);
    return item;
  }
  const root = element('div',document.body);
  root.id = 'epik-chat';
  const toggle = button(root,'Chat',() => menu.hidden ? open(mode) : close());
  toggle.id = 'epik-chat-toggle';
  toggle.setAttribute('aria-label','Chat and Safe Chat');
  toggle.textContent='';
  toggle.setAttribute('aria-controls','epik-chat-menu');
  toggle.setAttribute('aria-expanded','false');
  const minimize = button(root,'−',() => setMinimized(!log.hidden));
  minimize.id = 'epik-chat-minimize';
  minimize.setAttribute('aria-label','Minimize chat');
  minimize.setAttribute('aria-controls','epik-chat-menu epik-chat-log');
  minimize.setAttribute('aria-expanded','true');
  minimize.title = 'Minimize chat';
  const menu = element('section',root);
  menu.id = 'epik-chat-menu';
  menu.setAttribute('aria-label','Epikblox chat');
  menu.hidden = true;
  const heading = element('div',menu);
  heading.id = 'epik-chat-heading';
  const back = button(heading,'‹',() => { trail.pop(); show(); });
  back.setAttribute('aria-label','Back');
  const title = element('span',heading);
  title.id = 'epik-chat-title';
  const headingMinimize=button(heading,'−',() => { setMinimized(true); minimize.focus(); });
  headingMinimize.id='epik-chat-heading-minimize';
  headingMinimize.setAttribute('aria-label','Minimize chat');
  button(heading,'×',close).setAttribute('aria-label','Close chat');
  const tabs=element('div',menu);tabs.id='epik-chat-tabs';tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','Chat mode');
  const typedTab=button(tabs,'Chat',()=>open('typed'));
  const safeTab=button(tabs,'Safe Chat',()=>open('safe'));
  for(const [tab,id,panel] of [[typedTab,'epik-chat-typed-tab','epik-chat-compose'],[safeTab,'epik-chat-safe-tab','epik-chat-list']]){
    tab.id=id;tab.setAttribute('role','tab');tab.setAttribute('aria-controls',panel);
  }
  tabs.addEventListener('keydown',event=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(event.key)){event.preventDefault();const next=event.key==='Home'?'typed':event.key==='End'?'safe':mode==='typed'?'safe':'typed';open(next,false);(next==='typed'?typedTab:safeTab).focus();}},options);
  const compose=element('form',menu);compose.id='epik-chat-compose';compose.setAttribute('role','tabpanel');compose.setAttribute('aria-labelledby',typedTab.id);
  const label=element('label',compose,'Say something');label.htmlFor='epik-chat-input';
  const input=element('textarea',compose);input.id='epik-chat-input';input.maxLength=160;input.rows=2;input.placeholder='Press Enter to send';input.setAttribute('aria-describedby','epik-chat-status');
  const composeFooter=element('div',compose);composeFooter.id='epik-chat-compose-footer';
  const counter=element('small',composeFooter,'0 / 160');
  const submit=element('button',composeFooter,'Send');submit.id='epik-chat-submit';submit.type='submit';
  compose.addEventListener('submit',event=>{event.preventDefault();sendText();},options);
  input.addEventListener('input',()=>{counter.textContent=input.value.length+' / 160';updateAvailability();},options);
  input.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing){event.preventDefault();sendText();}},options);
  const list = element('div',menu);
  list.id = 'epik-chat-list';
  list.setAttribute('role','tabpanel');list.setAttribute('aria-labelledby',safeTab.id);
  const status = element('small',menu);
  status.id = 'epik-chat-status';
  status.setAttribute('role','status');
  const log = element('div',root);
  log.id = 'epik-chat-log';
  log.setAttribute('role','log');
  log.setAttribute('aria-live','polite');
  log.setAttribute('aria-label','Chat from the last 3 minutes');
  log.tabIndex = 0;
  const trail = [], bubbles = new Map(), entries = [];
  const point = camera.position.clone();
  let socket = null, cooldown = 0, disposed = false, mode='typed', notice='', noticeUntil=0, pending=null;
  function setMinimized(value) {
    if(value)close();
    root.dataset.minimized=String(value);
    log.hidden=value;
    minimize.textContent=value?'+':'−';
    minimize.title=value?'Restore chat':'Minimize chat';
    minimize.setAttribute('aria-label',minimize.title);
    minimize.setAttribute('aria-expanded',String(!value));
    if(!value)log.scrollTop=log.scrollHeight;
  }
  function open(next,focus=true){
    if(blocked())return;
    resetInput();
    if(document.pointerLockElement)document.exitPointerLock?.();
    if(log.hidden)setMinimized(false);
    mode=next;menu.hidden=false;root.dataset.open='true';toggle.setAttribute('aria-expanded','true');show();
    if(focus&&mode==='typed')input.focus();
  }
  function close() {
    if(menu.contains(document.activeElement))document.activeElement.blur();
    menu.hidden = true;
    root.dataset.open='false';
    toggle.setAttribute('aria-expanded','false');
  }
  function show() {
    const node = trail.at(-1);
    title.textContent = mode==='typed'?'Epikblox Chat':node?.text || 'Safe Chat';
    back.hidden=mode!=='safe';
    back.disabled = !node;
    compose.hidden=mode!=='typed';list.hidden=mode!=='safe';
    for(const [tab,selected] of [[typedTab,mode==='typed'],[safeTab,mode==='safe']]){tab.setAttribute('aria-selected',String(selected));tab.tabIndex=selected?0:-1;}
    list.replaceChildren();
    for (const entry of node?.children || tree) {
      const row = element('div',list);
      row.className = 'epik-chat-row';
      button(row,entry.text,() => send(entry.id)).className = 'epik-chat-send';
      if (entry.children.length) {
        const open = button(row,'›',() => { trail.push(entry); show(); });
        open.className = 'epik-chat-open';
        open.setAttribute('aria-label','More '+entry.text+' phrases');
      }
    }
    updateAvailability();
  }
  function updateAvailability() {
    const now=performance.now(),connected = getSocket()?.readyState === 1;
    if(pending&&now>=pending.until){pending=null;notice='Message not confirmed. You can try again.';noticeUntil=now+5000;}
    const waiting = now < cooldown || !!pending;
    status.textContent = !connected ? 'Join multiplayer to chat.' : now<noticeUntil ? notice : waiting ? 'Wait a moment…' : mode==='typed'?'Enter sends your message.':'Click a phrase to send it. › opens more choices.';
    submit.disabled=!connected||waiting||!input.value.trim();
    list.querySelectorAll('.epik-chat-send').forEach(b => { b.disabled = !connected || waiting; });
  }
  function sendText(){
    if(blocked())return;
    const connection=getSocket(),raw=input.value;
    if(!raw.trim()||raw.length>160||pending||connection?.readyState!==1||performance.now()<cooldown)return;
    if(connection.bufferedAmount>65536){notice='Connection is busy. Try again in a moment.';noticeUntil=performance.now()+4000;updateAvailability();return;}
    try{
      connection.send(JSON.stringify({type:'chat',text:raw}));
      pending={raw,until:performance.now()+10000};cooldown=performance.now()+1500;noticeUntil=0;updateAvailability();
    }catch{notice='Message could not send. Try again.';noticeUntil=performance.now()+4000;updateAvailability();}
  }
  function send(phrase) {
    if(blocked())return;
    const connection = getSocket();
    if (!phrases.has(phrase) || pending || connection?.readyState !== 1 || performance.now() < cooldown || connection.bufferedAmount > 65536) return;
    try {
      connection.send(JSON.stringify({type:'safechat',phrase}));
      cooldown = performance.now()+1500;
      close();
    } catch { updateAvailability(); }
  }
  function receive(event) {
    if(blocked())return;
    if (event.currentTarget !== socket) return;
    let data;
    try { data = JSON.parse(event.data); } catch { return; }
    if(data?.type==='chat-error'){
      if(typeof data.message==='string'&&data.message.length<=200){pending=null;notice=data.message;noticeUntil=performance.now()+6000;updateAvailability();}
      return;
    }
    if(data?.type==='chat-command'&&data.command==='admin'){
      if(pending&&input.value===pending.raw){input.value='';counter.textContent='0 / 160';}
      pending=null;notice=typeof data.message==='string'?data.message.slice(0,200):'Done.';noticeUntil=performance.now()+4000;updateAvailability();return;
    }
    if(data?.type==='chat-command'&&data.command==='dance'){
      if(pending&&input.value===pending.raw){input.value='';counter.textContent='0 / 160';}
      pending=null;notice='Dancing. Move or jump to stop.';noticeUntil=performance.now()+4000;updateAvailability();close();return;
    }
    const text=data?.type==='safechat'?phrases.get(data.phrase):data?.type==='chat'?data.text:null;
    if(typeof text!=='string'||!text.length||text.length>160||typeof data.id!=='string'||typeof data.name!=='string'||data.name.length>40||!getActor(data.id))return;
    if(data.type==='chat'&&data.id===getSelfId()){
      if(pending&&input.value===pending.raw){input.value='';counter.textContent='0 / 160';}
      pending=null;noticeUntil=0;updateAvailability();
    }
    const now = performance.now();
    let bubble = bubbles.get(data.id);
    if (!bubble) {
      if (bubbles.size >= 24) {
        const [id,old] = bubbles.entries().next().value;
        old.element.remove(); bubbles.delete(id);
      }
      const item = element('div',document.body);
      item.className = 'epik-chat-bubble';
      bubble = {element:item,expires:0};
      bubbles.set(data.id,bubble);
    }
    bubble.element.textContent = text;
    bubble.expires = now+6000;
    const atBottom=log.scrollHeight-log.scrollTop-log.clientHeight<24;
    const line = element('div',log);
    const nameColor=getActor(data.id)?.nameColor||playerColor(data.name),role=roleFor(data.name);
    const name = element('span',line,data.name);name.style.color=nameColor;name.style.textShadow='1px 1px #222';
    if(role){const tag=element('span',line,' ['+role.label+']');tag.style.color=role.color;tag.style.textShadow='1px 1px #222';}
    const colon=element('span',line,': ');colon.style.color=nameColor;colon.style.textShadow='1px 1px #222';
    element('span',line,text);
    entries.push({element:line,expires:now+180000});
    if(atBottom)log.scrollTop=log.scrollHeight;
  }
  function update() {
    if (disposed) return;
    const connection = getSocket();
    if (connection !== socket) {
      socket?.removeEventListener('message',receive);
      socket = connection;
      pending=null;
      socket?.addEventListener('message',receive);
      for (const bubble of bubbles.values()) bubble.element.remove();
      bubbles.clear();
    }
    if (!menu.hidden) updateAvailability();
    const now = performance.now();
    while (entries[0]?.expires <= now) entries.shift().element.remove();
    camera.updateMatrixWorld();
    for (const [id,bubble] of bubbles) {
      const actor = getActor(id);
      if (!actor || bubble.expires <= now) {
        bubble.element.remove(); bubbles.delete(id); continue;
      }
      point.copy(actor.headPoint);
      point.y += 1;
      actor.root.localToWorld(point);
      const distance = point.distanceTo(camera.position);
      point.project(camera);
      bubble.element.hidden = (id === getSelfId() && !actor.root.visible) || distance > 100 || point.z < -1 || point.z > 1 || Math.abs(point.x) > 1 || Math.abs(point.y) > 1;
      bubble.element.style.left = ((point.x+1)*innerWidth/2)+'px';
      bubble.element.style.top = ((1-point.y)*innerHeight/2)+'px';
    }
  }
  root.addEventListener('pointerdown',event => { resetInput(); event.stopPropagation(); },options);
  root.addEventListener('keydown',event => {
    event.stopPropagation();
    if (event.key === 'Escape') { close(); toggle.focus(); }
  },options);
  root.addEventListener('keyup',event=>event.stopPropagation(),options);
  document.addEventListener('keydown',event=>{
    if(event.defaultPrevented||event.isComposing||event.ctrlKey||event.altKey||event.metaKey||!['Enter','/','-'].includes(event.key))return;
    if(root.contains(event.target)||event.target.closest?.('input,textarea,select,[contenteditable="true"]'))return;
    event.preventDefault();event.stopPropagation();open('typed');
  },{...options,capture:true});
  document.addEventListener('pointerdown',event => { if (!root.contains(event.target)) close(); },options);
  function dispose() {
    if (disposed) return;
    disposed = true;
    controller.abort();
    socket?.removeEventListener('message',receive);
    for (const bubble of bubbles.values()) bubble.element.remove();
    root.remove(); log.remove(); style.remove();
  }
  addEventListener('pagehide',dispose,options);
  show();
  update();
  return {update,dispose};
}
