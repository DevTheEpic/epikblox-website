const KINDS = {
  accessories: {kind: 'accessory', one: 'Accessory', many: 'Accessories', accept: '.glb', type: 'model/gltf-binary', find: 'Find your .glb model file:', rules: 'Accessory models must be .glb files smaller than 2 MB.', max: 2 * 1024 * 1024},
  tshirts: {kind: 'tshirt', one: 'T-Shirt', many: 'T-Shirts', accept: '.png', type: 'image/png', find: 'Find your .png image file:', rules: 'T-Shirt images must be PNG files up to 1024 by 1024 pixels and smaller than 512 KB.', max: 512 * 1024},
  shirts: {kind: 'shirt', one: 'Shirt', many: 'Shirts', accept: '.png', type: 'image/png', find: 'Find your .png template file:', rules: 'Shirt images must use the 585 by 559 classic clothing template, saved as a PNG up to 1024 by 1024 pixels and smaller than 512 KB.', max: 512 * 1024},
  pants: {kind: 'pants', one: 'Pants', many: 'Pants', accept: '.png', type: 'image/png', find: 'Find your .png template file:', rules: 'Pants images must use the 585 by 559 classic clothing template, saved as a PNG up to 1024 by 1024 pixels and smaller than 512 KB.', max: 512 * 1024}
};
const requested = new URLSearchParams(location.search).get('c');
const key = Object.hasOwn(KINDS, requested) ? requested : 'accessories';
const cfg = KINDS[key];
const $ = id => document.getElementById(id);
const status = (text, error) => { $('create-status').textContent = text; $('create-status').className = error ? 'error' : ''; };

document.querySelectorAll('.create-side a').forEach(a => { if (a.dataset.kind === cfg.kind) a.setAttribute('aria-current', 'page'); });
$('create-title').textContent = cfg.kind === 'pants' ? 'Create Pants' : `Create ${/^[AEIOU]/i.test(cfg.one) ? 'an' : 'a'} ${cfg.one}`;
$('create-attach-row').hidden = cfg.kind !== 'accessory';
$('create-rules').textContent = cfg.rules;
$('create-file-label').textContent = cfg.find;
$('create-file').accept = cfg.accept;
$('create-list-title').textContent = cfg.many;
$('create-empty').textContent = `You haven't uploaded any ${cfg.many.toLowerCase()} yet.`;

const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

function thumb(item) {
  const box = el('div', {className: 'create-thumb'});
  if (item.kind !== 'accessory') box.append(el('img', {src: `/api/create/items/${item.id}/file`, alt: '', loading: 'lazy'}));
  else box.innerHTML = '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M10 34c0-9 5-18 14-18s14 9 14 18z"/><path d="M5 34h38"/></svg>';
  return box;
}

function row(item) {
  const menu = el('div', {className: 'create-menu', hidden: true}, el('button', {type: 'button', textContent: 'Delete'}));
  const gear = el('button', {type: 'button', textContent: '⚙ ▾', ariaLabel: `Options for ${item.name}`});
  gear.onclick = () => { menu.hidden = !menu.hidden; };
  menu.firstChild.onclick = async () => {
    if (!confirm(`Delete "${item.name}"? This can't be undone.`)) return;
    const r = await fetch(`/api/create/items/${item.id}`, {method: 'DELETE'});
    if (r.ok) { li.remove(); if (!$('create-list').children.length) $('create-empty').hidden = false; status(`Deleted ${item.name}.`); }
    else status((await r.json().catch(() => ({}))).error || 'Could not delete. Try again.', true);
  };
  const li = el('li', {className: 'create-item'}, thumb(item),
    el('div', {className: 'create-info'}, el('a', {href: '#', textContent: item.name, onclick: e => e.preventDefault()}), el('small', {textContent: `Created ${new Date(item.createdAt).toLocaleDateString('en-US')}${item.kind === 'accessory' ? ` · Attaches to ${item.attach}` : ''}`})),
    el('div', {className: 'create-sales'}, el('div', {}, el('small', {textContent: 'Total Sales: '}), el('b', {textContent: item.totalSales})), el('div', {}, el('small', {textContent: 'Last 7 days: '}), el('b', {textContent: item.lastWeekSales}))),
    el('div', {className: 'create-gear'}, gear, menu));
  return li;
}

async function load() {
  const r = await fetch(`/api/create/items?kind=${cfg.kind}`);
  if (!r.ok) { status('Could not load your creations. Try again.', true); return; }
  const {items} = await r.json();
  $('create-list').replaceChildren(...items.map(row));
  $('create-empty').hidden = items.length > 0;
}

$('create-upload').onclick = async () => {
  const file = $('create-file').files[0], name = $('create-name').value.trim();
  if (!file) return status(`Choose a ${cfg.accept} file first.`, true);
  if (!file.name.toLowerCase().endsWith(cfg.accept)) return status(`The file must be a ${cfg.accept} file.`, true);
  if (file.size > cfg.max) return status(`The file is too large. ${cfg.rules}`, true);
  if (!name) return status('Enter a name.', true);
  $('create-upload').disabled = true; status('Uploading…');
  try {
    const attach = cfg.kind === 'accessory' ? `&attach=${encodeURIComponent($('create-attach').value)}` : '';
    const r = await fetch(`/api/create/items?kind=${cfg.kind}&name=${encodeURIComponent(name)}${attach}`, {method: 'POST', headers: {'Content-Type': cfg.type}, body: file});
    const data = await r.json().catch(() => ({}));
    if (!r.ok) return status(data.error || 'Could not upload. Try again.', true);
    $('create-list').prepend(row(data.item)); $('create-empty').hidden = true;
    $('create-file').value = ''; $('create-name').value = ''; status(`Uploaded ${data.item.name}.`);
  } catch { status('Could not upload. Check your connection and try again.', true); }
  finally { $('create-upload').disabled = false; }
};

document.addEventListener('click', e => { if (!e.target.closest('.create-gear')) document.querySelectorAll('.create-menu').forEach(m => m.hidden = true); });
load();
