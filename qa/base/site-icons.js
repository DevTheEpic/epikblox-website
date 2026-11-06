// Small local SVG glyphs: no font dependency, network requests, or changed labels.
const paths = {
  home:'M2 8 8 2l6 6M4 7v7h3v-4h2v4h3V7',
  games:'M4 5h8l2 7-2 1-3-3H7l-3 3-2-1zM5 6v4M3 8h4M11 7h.1M12 9h.1',
  catalog:'M2 3h12v11H2zM5 3V2h6v1M2 6h12',
  character:'M10 3a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM5 6h6l3 4-2 1-2-3v6H6V8l-2 3-2-1z',
  users:'M7 4a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM1 13v-3c0-3 8-3 8 0v3ZM12 2a2 2 0 0 1 0 4m0 2c3 0 3 2 3 5h-3',
  chat:'M2 2h12v9H7l-4 3v-3H2zM5 5h6M5 8h4',
  star:'m8 1 2 4.5 5 .5-3.8 3.2 1.2 5-4.4-2.7-4.4 2.7 1.2-5L1 6l5-.5z',
  news:'M3 2h11v12H2V5h1M5 5h6M5 8h6M5 11h6',
  shield:'m8 1 6 2v5c0 3-4 6-6 7-2-1-6-4-6-7V3zM5 8l2 2 4-5',
  download:'M8 1v9M4 6l4 4 4-4M2 10v4h12v-4',
  upload:'M8 11V2M4 6l4-4 4 4M2 10v4h12v-4',
  menu:'M2 3h12M2 8h12M2 13h12',
  more:'m3 6 5 5 5-5', close:'m3 3 10 10M13 3 3 13',
  login:'M9 2h5v12H9M1 8h9M6 4l4 4-4 4', logout:'M7 2H2v12h5M6 8h9M11 4l4 4-4 4',
  add:'M8 2v12M2 8h12', remove:'M2 8h12',
  search:'M11 6a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM10 10l5 5',
  save:'M2 1h10l2 2v12H2zM5 1v5h6V1M5 10h6v5H5z',
  edit:'m2 11 9-9 3 3-9 9-4 1zM9 4l3 3',
  build:'m9 2 5 5-3 3-5-5zM7 6l-5 6 2 2 5-6M8 2l2-1 5 5-1 2',
  settings:'M3 4h10M3 8h10M3 12h10M5 2v4M11 6v4M7 10v4',
  mail:'M1 3h14v10H1zM1 3l7 6 7-6',
  lock:'M3 7h10v8H3zM5 7V4a3 3 0 0 1 6 0v3M8 10v2',
  play:'m4 2 10 6-10 6z', pause:'M4 2v12M12 2v12',
  stop:'M3 3h10v10H3z', record:'M13 8a5 5 0 1 1-10 0 5 5 0 0 1 10 0Z',
  camera:'M2 5h3l1-3h4l1 3h3v9H2zM11 9a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  refresh:'M13 6A5 5 0 0 0 4 3L2 5m0-4v4h4M3 10a5 5 0 0 0 9 3l2-2m0 4v-4h-4',
  trash:'M2 4h12M5 4V2h6v2M4 4l1 10h6l1-10M7 6v6M9 6v6',
  check:'m2 8 4 4 8-9', back:'m8 2-6 6 6 6M2 8h12', next:'m8 2 6 6-6 6M2 8h12',
  shirt:'m5 2-4 3 2 3 2-1v7h6V7l2 1 2-3-4-3c0 3-6 3-6 0Z',
  pants:'M4 2h8l1 12H9L8 6 7 14H3zM4 4h8',
  hat:'M2 10h12v3H2zM4 10l1-7h6l1 7',
  info:'M15 8A7 7 0 1 1 1 8a7 7 0 0 1 14 0ZM8 7v5M8 4h.1',
  coin:'M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0ZM8 4v8M10 5H7a1.5 1.5 0 0 0 0 3h2a1.5 1.5 0 0 1 0 3H6',
};
const images = new Map(Object.entries(paths).map(([key,d]) => [key,`url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="${d}" fill="none" stroke="black" stroke-width="1.5" stroke-linecap="square" stroke-linejoin="miter"/></svg>`)}")`]));
const selector = 'button,a[href],summary,[role="button"],[role="tab"],input[type="submit"],input[type="button"]';
function iconFor(el) {
  if (images.has(el.dataset.icon)) return el.dataset.icon;
  const text = (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || el.value || '').trim().toLowerCase();
  const href = el.getAttribute('href') || '';
  const rules = [
    [/search|find|scan/,'search'],[/logout|log out|sign out/,'logout'],[/login|log in|sign in/,'login'],
    [/password|lock|2fa|two.factor/,'lock'],[/download|export/,'download'],[/upload|publish|submit/,'upload'],
    [/screenshot|screen shot|photo/,'camera'],[/stop recording|stop/,'stop'],[/record/,'record'],[/pause/,'pause'],
    [/refresh|retry|reload|undo|redo|rotate/,'refresh'],[/delete|trash/,'trash'],[/save|apply/,'save'],
    [/close|cancel|dismiss/,'close'],[/back|previous|earlier/,'back'],[/next|more|continue/,'next'],
    [/remove|unequip|decline/,'remove'],[/buy|price/,'coin'],[/owned|equipped|accept|confirm|verif/,'check'],
    [/e.?mail|message|inbox/,'mail'],[/friend|member|people|invite|player|user/,'users'],
    [/accessor|hat/,'hat'],[/shirt/,'shirt'],[/pants/,'pants'],[/character|avatar|body|face/,'character'],
    [/create|edit|build|brick|terrain/,'build'],[/admin|ban|appeal|report|parent/,'shield'],
    [/forum|chat|reply|topic|send/,'chat'],[/news|blog|history/,'news'],[/catalog|item|inventory/,'catalog'],
    [/account|setting|option|quality/,'settings'],[/home|epikblox/,'home'],[/play|join|game/,'play'],
    [/add|new|register|sign up/,'add'],[/club|badge|favorite/,'star'],[/help|about|privacy|terms/,'info'],
  ];
  if (/^\/users\//.test(href)) return 'users';
  return rules.find(([pattern]) => pattern.test(text))?.[1] || 'next';
}
function decorate(el) {
  if (el.closest('[data-no-icons]') || el.querySelector('img,svg,canvas') || (!el.dataset.icon && !el.textContent.trim() && !el.value)) return;
  // Icon-only controls and gear slots already have artwork; keep their hit areas.
  if (el.matches('.avatar-lock,.slot,.hotbar-slot,.color-swatch,[data-color]')) return;
  const key = iconFor(el);
  if (el.dataset.controlIcon === key) return;
  el.dataset.controlIcon = key;
  el.classList.add('with-control-icon');
  el.style.setProperty('--control-icon', images.get(key));
}
function scan(node) {
  if (node.nodeType !== 1 && node.nodeType !== 9) return;
  if (node.matches?.(selector)) decorate(node);
  node.querySelectorAll(selector).forEach(decorate);
}
scan(document);
new MutationObserver(records => {
  const pending = new Set();
  for (const record of records) {
    const parent = (record.target.nodeType === 1 ? record.target : record.target.parentElement)?.closest?.(selector);
    if (parent) pending.add(parent);
    for (const node of record.addedNodes) if (node.nodeType === 1) pending.add(node);
  }
  pending.forEach(scan);
}).observe(document.body, {subtree:true,childList:true,characterData:true});

