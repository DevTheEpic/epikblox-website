(() => {
  'use strict';
  if (window !== window.top || !window.epikNativeTransport || window.epikNativePlayer) return;
  const allowed = @@ORIGIN@@;
  if (location.origin !== allowed) return;
  const transport = window.epikNativeTransport, pending = new Map(), fullscreenListeners = new Set();
  let sequence = Date.now() * 1000, syncing = null, launching = false, loggingOut = false;
  function call(action, extra = {}) {
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => { pending.delete(id); reject(Error('The player did not respond. Try Play again.')); }, 45000);
      pending.set(id, {resolve, reject, timer});
      transport.postMessage({action, id, ...extra});
    });
  }
  function notice(message, error = false) {
    if (!document.body) return;
    let element = document.getElementById('epik-native-player-status');
    if (!element) {
      element = document.createElement('div'); element.id = 'epik-native-player-status';
      element.setAttribute('role', 'status');
      element.style.cssText = 'position:fixed;bottom:20px;left:50%;transform:translateX(-50%);z-index:2147483647;max-width:80%;padding:14px 20px;background:#0074bd;color:white;font:18px Arial;border-radius:3px;box-sizing:border-box';
      document.body.append(element);
    }
    element.style.background = error ? '#a92525' : '#0074bd';
    element.textContent = message; element.hidden = !message;
  }
  transport.addEventListener('message', event => {
    const m = event.data;
    if (!m || typeof m !== 'object') return;
    if (m.kind === 'response') {
      const request = pending.get(m.id); if (!request) return;
      clearTimeout(request.timer); pending.delete(m.id);
      m.ok ? request.resolve(m.value) : request.reject(Error(m.error || 'The player could not complete that action.'));
    } else if (m.kind === 'error') { launching = false; notice(m.message, true); }
    else if (m.kind === 'game') { launching = false; notice(m.active ? '' : ''); }
    else if (m.kind === 'fullscreen') { for(const listener of fullscreenListeners)listener(!!m.fullscreen); if(!window.epikDisplayShortcuts129){notice(m.fullscreen ? 'Press F11 to exit fullscreen' : '');setTimeout(() => notice(''),4000);} }
  });
  function playable(value) {
    try {
      const u = new URL(value, location.href);
      if (u.protocol === 'epikblox:') return ['play', 'build'].includes(u.hostname);
      if (u.origin !== allowed) return false;
      const p = u.pathname.replace(/^\/new(?=\/)/, '');
      return p.startsWith('/play/') || /^\/build\/?$/.test(p) && u.searchParams.has('game');
    } catch { return false; }
  }
  async function sync() {
    if (syncing) return syncing;
    syncing = (async () => {
      const response = await fetch('/api/me', {credentials: 'same-origin', cache: 'no-store'});
      const me = await response.json();
      if (response.status === 403 && me.banned) { await call('session', {loggedIn:false}); if (!/\/banned\/?$/.test(location.pathname)) location.replace('/banned'); return me; }
      if (!response.ok) throw Error('Could not verify your account. Reconnect and try again.');
      if (me.loggedIn) {
        const saved = await fetch('/api/account/session/persist', {method:'POST', credentials:'same-origin', headers:{'Content-Type':'application/json'}, body:'{}'});
        if (!saved.ok) throw Error((await saved.json()).error || 'Could not keep this device signed in.');
      }
      await call('session', {loggedIn:me.loggedIn === true});
      return me;
    })().finally(() => { syncing = null; });
    return syncing;
  }
  async function launch(url) {
    if (!playable(url) || launching) return;
    launching = true;
    try {
      const me = await sync();
      if (me.banned) { launching=false; location.assign('/banned'); return; }
      if (!me.loggedIn) { sessionStorage.setItem('epik.native.pending', url); location.assign('/login'); return; }
      sessionStorage.removeItem('epik.native.pending'); notice('Joining game…');
      const result = await call('play', {url});
      if (result.navigate) location.assign(result.navigate);
    } catch (error) { launching = false; notice(error.message, true); }
  }
  document.addEventListener('click', event => {
    const a = event.target.closest?.('a[href]');
    if (!a || event.button > 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || !playable(a.href)) return;
    event.preventDefault(); event.stopImmediatePropagation(); launch(a.href);
  }, true);
  document.addEventListener('submit', event => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    const url = new URL(form.action, location.href);
    if (url.origin !== allowed || !/^\/(?:new\/)?logout\/?$/.test(url.pathname)) return;
    event.preventDefault(); event.stopImmediatePropagation();
    loggingOut = true;
    call('logout').catch(error => notice(error.message, true)).finally(() => location.assign('/login'));
  }, true);
  document.addEventListener('dragstart', event => { if (event.target.closest?.('img,picture,svg') || event.target.closest?.('a')?.querySelector('img,picture,svg')) event.preventDefault(); }, true);
  window.epikFullscreen = Object.freeze({
    subscribe:listener => { if(typeof listener!=='function')throw TypeError('A fullscreen listener is required.');fullscreenListeners.add(listener);return()=>fullscreenListeners.delete(listener); },
    state:() => call('fullscreen-state').then(r => r.fullscreen),
    toggle:() => call('fullscreen').then(r => r.fullscreen),
    set:value => call('fullscreen-set', {fullscreen:!!value}).then(r => r.fullscreen)
  });
  window.epikNativePlayer = Object.freeze({version:@@VERSION@@, launch, sync});
  async function ready() {
    document.documentElement.dataset.epikApp = 'desktop';
    try {
      const me = await sync();
      const saved = sessionStorage.getItem('epik.native.pending');
      if (me.loggedIn && saved && playable(saved)) launch(saved);
    } catch (error) { notice(error.message, true); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready, {once:true}); else ready();
  window.addEventListener('focus', () => { if (!launching && !loggingOut) sync().catch(() => {}); });
  window.addEventListener('pagehide', () => { for (const item of pending.values()) { clearTimeout(item.timer); item.reject(Error('Page changed.')); } pending.clear(); });
})();

