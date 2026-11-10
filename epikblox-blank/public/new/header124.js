import {markPageLinks,updatePageAccount} from './nav-account.js';

export function compactBobux(value) {
  if (!Number.isSafeInteger(value) || value < 0) return '—';
  for (const [scale, suffix] of [[1e12, 't'], [1e9, 'b'], [1e6, 'm'], [1e3, 'k']]) {
    if (value >= scale) return (Math.floor(value / (scale / 10)) / 10).toFixed(1).replace(/\.0$/, '') + suffix;
  }
  return String(value);
}

export function installBobuxHeader(doc = document, win = window, loadSession) {
  if (doc.documentElement.dataset.epikBobuxHeader) return;
  doc.documentElement.dataset.epikBobuxHeader = 'true';
  const controllers = new Set();
  let pending, checkedAt = 0, user, failed = false;
  const initial = loadSession || (() => import('/new/client/site.js?v=build-59').then(module => module.getSession()));

  function render() {
    const header = doc.querySelector('[data-page-navigation]');
    if (header) {
      updatePageAccount(header, user);
      markPageLinks(header, win.location.pathname);
    }
    const value = user?.loggedIn && Number.isSafeInteger(user.data?.bobux) && user.data.bobux >= 0 ? user.data.bobux : null;
    const exact = value === null ? null : value.toLocaleString('en-US');
    const label = failed ? 'Balance unavailable. Open again to retry.' : !user ? 'Loading Bobux balance…' : !user.loggedIn ? 'Sign in to see your balance.' : exact === null ? 'Balance unavailable.' : exact + ' Bobux';
    for (const state of controllers) {
      state.amount.textContent = compactBobux(value);
      state.detail.textContent = label;
      state.button.title = label;
      state.button.setAttribute('aria-label', value === null ? 'Bobux menu. ' + label : 'Bobux menu, ' + exact + ' Bobux');
    }
  }

  function refresh(first = false, maxAge = 15000) {
    if (pending || (!first && Date.now() - checkedAt < maxAge)) return pending;
    pending = (first ? initial() : win.fetch('/api/me', {cache: 'no-store', credentials: 'same-origin', signal: win.AbortSignal.timeout(10000)}).then(async response => {
      if (response.status === 401) return {loggedIn: false};
      if (!response.ok) throw Error('Balance unavailable');
      return response.json();
    })).then(result => { user = result; failed = false; }).catch(() => { user = null; failed = true; }).finally(() => {
      checkedAt = Date.now(); pending = null; render();
    });
    return pending;
  }

  function mount() {
    const anchor = doc.querySelector('[data-site-account-tools], #site-theme-toggle, #new-theme-toggle');
    if (!anchor || anchor.parentElement.querySelector('[data-bobux-menu]')) return;
    const root = doc.createElement('div');
    root.className = 'site-bobux124'; root.dataset.bobuxMenu = '';
    const button = doc.createElement('button');
    button.type = 'button'; button.className = 'site-bobux124-toggle';
    button.setAttribute('aria-expanded', 'false'); button.setAttribute('aria-controls', 'site-bobux124-panel');
    const icon = doc.createElement('img'); icon.src = '/new/images/epik-currency.svg'; icon.alt = ''; icon.width = 24; icon.height = 24;
    const amount = doc.createElement('span'); amount.className = 'site-bobux124-amount';
    button.append(icon, amount);
    const panel = doc.createElement('div'); panel.id = 'site-bobux124-panel'; panel.className = 'site-bobux124-panel'; panel.hidden = true;
    const detail = doc.createElement('p'); detail.className = 'site-bobux124-exact'; detail.setAttribute('aria-live', 'polite');
    const nav = doc.createElement('nav'); nav.setAttribute('aria-label', 'Bobux');
    for (const [label, href] of [['Bobux', "/bobux/"], ['Terms', "/terms/#purchases-and-chargebacks"]]) {
      const link = doc.createElement('a'); link.textContent = label; link.href = href; nav.append(link);
    }
    panel.append(detail, nav); root.append(button, panel); anchor.before(root);
    function close(restore = false) { panel.hidden = true; button.setAttribute('aria-expanded', 'false'); if (restore) button.focus(); }
    function open() { for (const state of controllers) state.close(); panel.hidden = false; button.setAttribute('aria-expanded', 'true'); refresh(false, 2000); }
    button.addEventListener('click', () => panel.hidden ? open() : close());
    button.addEventListener('keydown', event => {
      if (event.key === 'ArrowDown') { event.preventDefault(); open(); nav.firstElementChild.focus(); }
    });
    root.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !panel.hidden) { event.preventDefault(); event.stopPropagation(); close(true); }
    });
    root.addEventListener('focusout', () => win.setTimeout(() => { if (!root.contains(doc.activeElement)) close(); }, 0));
    nav.addEventListener('click', event => { if (event.target.closest('a')) close(); });
    controllers.add({root, button, amount, detail, close});
    render();
    if (!checkedAt) refresh(true);
  }
  doc.addEventListener('pointerdown', event => { for (const state of controllers) if (!state.root.contains(event.target)) state.close(); });
  doc.addEventListener('visibilitychange', () => { if (!doc.hidden && controllers.size) refresh(false, 60000); });
  win.addEventListener('pageshow', event => { if (event.persisted && controllers.size) refresh(false, 0); });
  doc.addEventListener('epik:navigation-ready', mount);
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', mount, {once: true});
  mount();
}

if (typeof document !== 'undefined') installBobuxHeader();
