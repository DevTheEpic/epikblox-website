export function installSearch125(doc = document) {
  if (doc.documentElement.dataset.epikSearch125) return;
  doc.documentElement.dataset.epikSearch125 = 'true';
  const installed = new WeakSet();
  function mount() {
    for (const form of doc.querySelectorAll('#navbar-universal-search, #search-page-form')) {
      if (installed.has(form)) continue;
      installed.add(form);
      const input = form.querySelector('input[type=search]');
      if (!input) continue;
      form.action = "/search/"; form.method = 'get';
      input.name = 'q'; input.maxLength = 80; input.minLength = 2;
      input.setAttribute('aria-label', 'Search players and games');
      input.removeAttribute('aria-expanded'); input.removeAttribute('aria-controls');
      form.querySelector('.epik-search-results')?.remove();
      input.addEventListener('input', () => input.setCustomValidity(''));
      form.addEventListener('submit', event => {
        input.value = input.value.trim();
        if (input.value.length < 2 || input.value.length > 80) {
          event.preventDefault(); input.setCustomValidity('Enter between 2 and 80 characters.'); input.reportValidity();
        }
      });
    }
  }
  mount(); doc.addEventListener('epik:navigation-ready', mount);
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', mount, {once: true});
}

export async function loadSearchPage125(doc = document, win = window) {
  const root = doc.getElementById('search-results125');
  if (!root || root.dataset.loaded) return;
  root.dataset.loaded = 'true';
  const params = new URL(win.location.href).searchParams, q = (params.get('q') || '').trim();
  const status = doc.getElementById('search-status125'), retry = doc.getElementById('search-retry125');
  for (const input of doc.querySelectorAll('#navbar-universal-search input[type=search], #search-page-form input')) input.value = q;
  doc.getElementById('search-heading125').textContent = q ? 'Search results for “' + q + '”' : 'Search players and games';
  doc.title = q ? q + ' – Search – EpikBlox' : 'Search – EpikBlox';
  const text = (tag, value, className) => { const el = doc.createElement(tag); el.textContent = value; if (className) el.className = className; return el; };
  const safePath = value => typeof value === 'string' && /^\/(?!\/)/.test(value) && !/[\\\u0000-\u0020]/.test(value) ? value : null;
  const count = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
  function renderSection(type, rows, total, page, pageSize) {
    const list = doc.getElementById('search-' + type + '-list125'), pager = doc.getElementById('search-' + type + '-pages125');
    list.replaceChildren(); pager.replaceChildren();
    doc.getElementById('search-' + type + '-count125').textContent = total.toLocaleString('en-US');
    if (!rows.length) list.append(text('li', total ? 'No results on this page.' : 'No matching ' + type + '.', 'search-empty125'));
    for (const row of rows) {
      const href = safePath(row.url); if (!href) continue;
      const li = doc.createElement('li'), link = doc.createElement('a'); link.href = href; link.className = 'search-card125';
      const imagePath = safePath(type === 'players' ? row.headshot : row.thumbnail);
      if (imagePath) {
        const image = doc.createElement('img'); image.src = imagePath; image.alt = ''; image.loading = 'lazy'; image.width = 160; image.height = 160;
        image.addEventListener('error', () => { image.hidden = true; link.classList.add('search-image-missing125'); }, {once: true});
        link.append(image);
      }
      link.append(text('h3', type === 'players' ? row.username : row.name));
      const value = count(type === 'players' ? row.friends : row.visits), unit = type === 'players' ? 'friend' : 'visit';
      link.append(text('p', value.toLocaleString('en-US') + ' ' + unit + (value === 1 ? '' : 's'), 'search-card-meta125'));
      li.append(link); list.append(li);
    }
    const maxPage = Math.max(1, Math.ceil(total / pageSize));
    if (maxPage > 1 || page > 1) {
      const pageLink = (label, next) => {
        const url = new URL("/search/", win.location.origin); url.searchParams.set('q', q);
        for (const key of ['playersPage', 'gamesPage']) if (params.has(key)) url.searchParams.set(key, params.get(key));
        url.searchParams.set(type + 'Page', String(next)); url.hash = 'search-' + type + '125';
        const link = text('a', label); link.href = url.pathname + url.search + url.hash; pager.append(link);
      };
      if (page > 1) pageLink('Previous', page - 1);
      pager.append(text('span', 'Page ' + page + ' of ' + maxPage));
      if (page < maxPage && page < 1000) pageLink('Next', page + 1);
    }
  }
  async function load() {
    retry.hidden = true; root.hidden = true;
    if (q.length < 2 || q.length > 80) { status.textContent = 'Enter between 2 and 80 characters to search.'; return; }
    status.textContent = 'Searching…'; status.setAttribute('aria-busy', 'true');
    const url = new URL('/api/search', win.location.origin); url.searchParams.set('q', q);
    for (const key of ['playersPage', 'gamesPage']) if (params.has(key)) url.searchParams.set(key, params.get(key));
    try {
      const response = await win.fetch(url, {credentials: 'same-origin', cache: 'no-store', signal: win.AbortSignal.timeout(15000)});
      const data = await response.json();
      if (!response.ok) throw Error(data.error || 'Search could not load. Please try again.');
      for (const type of ['players', 'games']) renderSection(type, data[type] || [], count(data[type + 'Total']), data[type + 'Page'] || 1, data.pageSize || 24);
      root.hidden = false; status.textContent = 'Most popular first: players by friends, games by visits.';
      if (['#search-players125', '#search-games125'].includes(win.location.hash)) doc.querySelector(win.location.hash)?.scrollIntoView();
    } catch (error) { status.textContent = error.name === 'TimeoutError' ? 'Search took too long. Please try again.' : error.message || 'Search could not load. Please try again.'; retry.hidden = false; }
    finally { status.removeAttribute('aria-busy'); }
  }
  retry.addEventListener('click', load); await load();
}

if (typeof document !== 'undefined') {
  installSearch125();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => loadSearchPage125(), {once: true});
  else loadSearchPage125();
}
