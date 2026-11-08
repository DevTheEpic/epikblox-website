(() => {
  'use strict';
  if (window !== window.top || !window.epikNativeTransport || window.epikNativePlayer) return;
  const allowed = @@ORIGIN@@;
  const publicOrigin = @@PUBLIC_ORIGIN@@;
  if (location.origin !== allowed) return;
  function appURL(value) {
    const url = new URL(value, location.href);
    if (url.origin === publicOrigin) return new URL(url.pathname + url.search + url.hash, allowed);
    return url;
  }
  const transport = window.epikNativeTransport, pending = new Map(), fullscreenListeners = new Set();
  let sequence = Date.now() * 1000, syncing = null, launching = false, loggingOut = false;
  let signedIn = null, persisted = false, lastChecked = 0, watch = null, gameActive = false, checkingNavigation = false;
  const publicPages = new Set(['/signup','/login','/forgot','/reset','/reset-password','/verify-email','/appeals','/terms','/privacy','/parents','/about','/banned']);
  const pagePath = value => (value.replace(/^\/new(?=\/|$)/,'').replace(/\/+$/,'') || '/').replace(/\/index\.html$/,'') || '/';
  const publicPage = value => publicPages.has(pagePath(value));
  function signupIfGuest() { if (signedIn === false && !publicPage(location.pathname)) location.replace('/signup'); }
  function unavailable(status) {
    return status === 429 ? 'EpikBlox is temporarily rate limited. Please try again later.' : 'EpikBlox is temporarily unavailable. Please try again shortly.';
  }
  function messageFor(error) {
    const value = error?.message || String(error || '');
    return /<!doctype|<html|unexpected token|not valid json|decoding response body/i.test(value) ? unavailable(503) : value;
  }
  // Give all bundled website clients a JSON error on an API outage, preserving
  // the failure status. A failed request never becomes an empty success result.
  const fetchOnline = window.fetch.bind(window);
  window.fetch = async (input, options) => {
    let url;try {
      const original = new URL(typeof input === 'string' ? input : input?.url || input?.href || String(input), location.href);
      url = appURL(original.href);
      if (url.href !== original.href) input = input instanceof Request ? new Request(url.href,input) : url.href;
    } catch {}
    if (gameActive && url?.origin === allowed && url.pathname === '/api/presence'
        && (options?.method || input?.method || 'GET').toUpperCase() === 'POST') {
      return new Response(null, {status:204});
    }
    const response = await fetchOnline(input, options);
    if (!url) return response;
    const type = response.headers?.get('Content-Type');
    if (url.origin !== allowed || !url.pathname.startsWith('/api/') || !type || /(?:\/|\+)json\b/i.test(type) || [204,205,304].includes(response.status)) return response;
    if (response.ok && !/text\/html/i.test(type)) return response;
    const status = response.ok ? 502 : response.status, headers = new Headers(response.headers);
    headers.delete('Content-Length');headers.delete('Content-Encoding');headers.set('Content-Type','application/json; charset=utf-8');headers.set('Cache-Control','no-store');
    response.body?.cancel().catch(() => {});
    return new Response(JSON.stringify({error:unavailable(status),code:'SERVICE_UNAVAILABLE'}), {status,headers});
  };
  async function accountJSON(response) {
    try { const value = await response.json();if(value && typeof value === 'object' && !Array.isArray(value))return value; } catch {}
    throw Error(unavailable(response.status));
  }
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
    element.textContent = error ? messageFor(message) : message; element.hidden = !message;
  }
  transport.addEventListener('message', event => {
    const m = event.data;
    if (!m || typeof m !== 'object') return;
    if (m.kind === 'response') {
      const request = pending.get(m.id); if (!request) return;
      clearTimeout(request.timer); pending.delete(m.id);
      m.ok ? request.resolve(m.value) : request.reject(Error(m.error || 'The player could not complete that action.'));
    } else if (m.kind === 'error') { launching = false; notice(m.message, true); }
    else if (m.kind === 'progress') { notice(m.message); }
    else if (m.kind === 'game') { gameActive = !!m.active; launching = false; notice(''); }
    else if (m.kind === 'fullscreen') { for(const listener of fullscreenListeners)listener(!!m.fullscreen); if(!window.epikDisplayShortcuts129){notice(m.fullscreen ? 'Press F11 to exit fullscreen' : '');setTimeout(() => notice(''),4000);} }
  });
  function playable(value) {
    try {
      const u = appURL(value);
      if (u.protocol === 'epikblox:') return ['play', 'build'].includes(u.hostname);
      if (u.origin !== allowed) return false;
      const p = u.pathname.replace(/^\/new(?=\/)/, '');
      return p.startsWith('/play/') || /^\/build\/?$/.test(p) && u.searchParams.has('game');
    } catch { return false; }
  }
  async function sync() {
    if (syncing) return syncing;
    lastChecked = Date.now();
    syncing = (async () => {
      const response = await fetch('/api/me', {credentials: 'same-origin', cache: 'no-store'});
      const me = await accountJSON(response);
      if (response.status === 403 && me.banned) { await call('session', {loggedIn:false}); if (!/\/banned\/?$/.test(location.pathname)) location.replace('/banned'); return me; }
      if ((!response.ok && !(response.status === 401 && me.loggedIn === false)) || typeof me.loggedIn !== 'boolean') throw Error(unavailable(response.status));
      signedIn = me.loggedIn;
      if (me.loggedIn && !persisted) {
        const saved = await fetch('/api/account/session/persist', {method:'POST', credentials:'same-origin', headers:{'Content-Type':'application/json'}, body:'{}'});
        if (!saved.ok) throw Error((await accountJSON(saved)).error || unavailable(saved.status));
        persisted = true;
      }
      if (!me.loggedIn) persisted = false;
      await call('session', {loggedIn:me.loggedIn === true});
      signupIfGuest();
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
      if (!me.loggedIn) { sessionStorage.setItem('epik.native.pending', url); location.assign('/signup'); return; }
      sessionStorage.removeItem('epik.native.pending'); notice('Joining game…');
      const result = await call('play', {url});
      if (result.navigate) location.assign(result.navigate);
    } catch (error) { launching = false; notice(error.message, true); }
  }
  async function navigateWhenAuthenticated(url) {
    if (checkingNavigation) return;
    checkingNavigation = true;
    try {
      const me = await sync();
      if (me.banned) return;
      if (!me.loggedIn) { if(playable(url.href))sessionStorage.setItem('epik.native.pending',url.href);location.assign('/signup');return; }
      if (playable(url.href)) await launch(url.href); else location.assign(url.href);
    } catch (error) { notice(error.message,true); }
    finally { checkingNavigation = false; }
  }
  document.addEventListener('click', event => {
    const a = event.target.closest?.('a[href]');
    if (!a || event.button > 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const url = appURL(a.href);
    if (url.href !== a.href && url.origin === allowed) a.href = url.href;
    const protectedLink = url.origin === allowed && !url.pathname.startsWith('/api/') && !publicPage(url.pathname);
    if (signedIn === null && protectedLink) {
      event.preventDefault();event.stopImmediatePropagation();navigateWhenAuthenticated(url);return;
    }
    if (signedIn === false && protectedLink) {
      event.preventDefault();event.stopImmediatePropagation();if(playable(a.href))sessionStorage.setItem('epik.native.pending',a.href);location.assign('/signup');return;
    }
    if (!playable(a.href)) return;
    event.preventDefault(); event.stopImmediatePropagation(); launch(a.href);
  }, true);
  document.addEventListener('submit', event => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    const url = appURL(form.action);
    if (url.origin === allowed && url.href !== form.action) form.action = url.href;
    if (url.origin !== allowed || !/^\/(?:new\/)?logout\/?$/.test(url.pathname)) return;
    event.preventDefault(); event.stopImmediatePropagation();
    loggingOut = true;
    call('logout').catch(error => notice(error.message, true)).finally(() => location.assign('/signup'));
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
  function checkAccount(force = false) {
    if (document.hidden || launching || loggingOut || gameActive || (!force && Date.now() - lastChecked < 10000)) return;
    sync().catch(error => notice(error.message, true));
  }
  function watchAccount() { if (watch === null) watch = setInterval(() => checkAccount(),60000); }
  watchAccount();
  window.addEventListener('focus', () => checkAccount());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkAccount(); });
  window.addEventListener('popstate', () => { signupIfGuest();checkAccount(); });
  window.addEventListener('pageshow', event => { watchAccount();if(event.persisted)checkAccount(true); });
  window.addEventListener('pagehide', () => { clearInterval(watch);watch=null;for (const item of pending.values()) { clearTimeout(item.timer); item.reject(Error('Page changed.')); } pending.clear(); });
})();

