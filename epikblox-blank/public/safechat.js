import {playerColor} from './player-colors.js';
export async function createSafeChat({camera,getSocket,getSelfId,getActor,resetInput}) {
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
    #epik-chat{position:fixed;left:16px;bottom:18px;z-index:20;font:16px Arial,sans-serif}
    #epik-chat button{font:inherit;color:#111;background:#fff;border:2px solid #333;cursor:pointer;min-height:40px}
    #epik-chat button:hover{background:#d9eafa}
    #epik-chat button:focus-visible{outline:3px solid #2472ad;outline-offset:1px}
    #epik-chat button:disabled{color:#777;cursor:default;background:#eee}
    #epik-chat #epik-chat-toggle{padding:0;width:44px;height:40px;border:0;background:transparent url('/assets/2008/Chat.png') center/32px 23px no-repeat}
    #epik-chat #epik-chat-toggle:hover{background-image:url('/assets/2008/Chat_ovr.png')}
    #epik-chat #epik-chat-toggle:active{background-image:url('/assets/2008/Chat_dn.png')}
    #epik-chat-menu{position:absolute;left:0;bottom:50px;width:310px;max-width:calc(100vw - 32px);background:#eee;border:2px solid #222;box-shadow:3px 3px #0004}
    #epik-chat-menu[hidden]{display:none}
    #epik-chat-heading{display:flex;align-items:center;gap:10px;padding:6px;background:#74a8d3;color:#fff}
    #epik-chat-title{flex:1;font-weight:bold}
    #epik-chat-list{max-height:min(45dvh,350px);overflow:auto;overscroll-behavior:contain;padding:5px}
    .epik-chat-row{display:flex;gap:4px;margin:3px 0}
    .epik-chat-row .epik-chat-send{flex:1;text-align:left;padding:7px 9px}
    .epik-chat-row .epik-chat-open{width:42px;flex:none}
    #epik-chat-status{display:block;padding:7px 9px;font-size:13px}
    #epik-chat-log{position:fixed;top:14px;left:14px;max-width:min(330px,calc(100vw - 130px));z-index:15;pointer-events:none;font:15px EpikFont,Arial,sans-serif}
    #epik-chat-log div{background:#ffffffdc;margin-bottom:4px;padding:5px 8px;overflow-wrap:anywhere}
    .epik-chat-bubble{position:fixed;left:0;top:0;max-width:220px;padding:9px 13px;background:white;color:black;border:2px solid #333;border-radius:12px;font:16px Arial,sans-serif;text-align:center;overflow-wrap:anywhere;pointer-events:none;z-index:12;transform:translate(-50%,-100%)}
    .epik-chat-bubble:after{content:'';position:absolute;left:50%;bottom:-8px;width:12px;height:12px;background:white;border-right:2px solid #333;border-bottom:2px solid #333;transform:translateX(-50%) rotate(45deg)}
    @media(any-pointer:coarse){#epik-chat{bottom:165px}#epik-chat-list{max-height:calc(100dvh - 290px)}}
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
  if (navigator.maxTouchPoints > 0) root.style.bottom = '165px';
  const toggle = button(root,'Safe Chat',() => {
    resetInput();
    menu.hidden = !menu.hidden;
    toggle.setAttribute('aria-expanded',String(!menu.hidden));
    if (!menu.hidden) show();
  });
  toggle.id = 'epik-chat-toggle';
  toggle.setAttribute('aria-label','Safe Chat');
  toggle.textContent='';
  toggle.setAttribute('aria-controls','epik-chat-menu');
  toggle.setAttribute('aria-expanded','false');
  const menu = element('section',root);
  menu.id = 'epik-chat-menu';
  menu.setAttribute('aria-label','Epikblox safe chat');
  menu.hidden = true;
  const heading = element('div',menu);
  heading.id = 'epik-chat-heading';
  const back = button(heading,'‹',() => { trail.pop(); show(); });
  back.setAttribute('aria-label','Back');
  const title = element('span',heading);
  title.id = 'epik-chat-title';
  button(heading,'×',close).setAttribute('aria-label','Close safe chat');
  const list = element('div',menu);
  list.id = 'epik-chat-list';
  const status = element('small',menu);
  status.id = 'epik-chat-status';
  const log = element('div',document.body);
  log.id = 'epik-chat-log';
  log.setAttribute('role','log');
  log.setAttribute('aria-live','polite');
  const trail = [], bubbles = new Map(), entries = [];
  const point = camera.position.clone();
  let socket = null, cooldown = 0, disposed = false;
  function close() {
    menu.hidden = true;
    toggle.setAttribute('aria-expanded','false');
  }
  function show() {
    const node = trail.at(-1);
    title.textContent = node?.text || 'Epikblox';
    back.disabled = !node;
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
    const connected = getSocket()?.readyState === 1;
    const waiting = performance.now() < cooldown;
    status.textContent = !connected ? 'Join multiplayer to chat.' : waiting ? 'Wait a moment…' : 'Click a phrase to send it. › opens more choices.';
    list.querySelectorAll('.epik-chat-send').forEach(b => { b.disabled = !connected || waiting; });
  }
  function send(phrase) {
    const connection = getSocket();
    if (!phrases.has(phrase) || connection?.readyState !== 1 || performance.now() < cooldown || connection.bufferedAmount > 65536) return;
    try {
      connection.send(JSON.stringify({type:'safechat',phrase}));
      cooldown = performance.now()+1500;
      close();
    } catch { updateAvailability(); }
  }
  function receive(event) {
    if (event.currentTarget !== socket) return;
    let data;
    try { data = JSON.parse(event.data); } catch { return; }
    if (data?.type !== 'safechat' || !phrases.has(data.phrase) || typeof data.id !== 'string' || typeof data.name !== 'string' || data.name.length > 40 || !getActor(data.id)) return;
    const now = performance.now(), text = phrases.get(data.phrase);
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
    const line = element('div',log);
    const name = element('span',line,data.name+': ');name.style.color=getActor(data.id)?.nameColor||playerColor(data.name);name.style.textShadow='1px 1px #222';
    element('span',line,text);
    entries.push({element:line,expires:now+12000});
    while (entries.length > 5) entries.shift().element.remove();
  }
  function update() {
    if (disposed) return;
    const connection = getSocket();
    if (connection !== socket) {
      socket?.removeEventListener('message',receive);
      socket = connection;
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

