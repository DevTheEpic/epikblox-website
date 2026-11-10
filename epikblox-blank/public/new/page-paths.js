// This is a presentation namespace, not a second API or game-server surface.
// In particular, an asset filename is never inferred to be a public page.
const simplePages = new Set([
  'home','account','catalog','character','characters','login','signup','logout',
  'inventory','forgot','friends','members','help','about','forums','terms','privacy','BrickNews',
  'download','epikclub','parents','create','build','admin','banned','appeals',
  '403','404','secret-button','bonus','bobux'
]);
const parentPages = new Set(['guide','safety','community','faqs','membership','learning']);
const officialGames = new Set(['crossroads','doomspire','fencing','midnight-sword-fight','moon-falling','speeding-wall','teapots-of-doom','terrian-test']);

export function isSitePagePath(path) {
  if (path === '/' || path === '/index.html') return true;
  if (typeof path !== 'string' || /[\\%\s\u0000-\u001f]/.test(path) || path.includes('//')) return false;
  const clean = path.replace(/\/index\.html$/, '').replace(/\/$/, '');
  if (/^\/[^/]+$/.test(clean) && simplePages.has(clean.slice(1))) return true;
  if (clean === '/forums.html' || clean === '/epicclubtesting.html') return true;
  if (/^\/parents\/[^/]+$/.test(clean) && parentPages.has(clean.split('/')[2])) return true;
  if (/^\/users(?:\/[1-9][0-9]{0,14})?$/.test(clean)) return true;
  if (/^\/users\/[1-9][0-9]{0,14}\/inventory$/.test(clean)) return true;
  if (/^\/assets(?:\/(?:upload|[1-9]\d{0,15}))?$/.test(clean)) return true;
  if (/^\/help\/(?:studio|tutorials|troubleshooting)$/.test(clean)) return true;
  if (clean === '/games') return true;
  if (/^\/games\/[^/]+$/.test(clean) && officialGames.has(clean.split('/')[2])) return true;
  if (/^\/games\/[1-9][0-9]{0,14}(?:\/[a-z0-9-]+)?$/.test(clean)) return true;
  return /^\/games\/community\/[a-f0-9-]{36}$/.test(clean);
}

// Root-relative UI destinations only. API, playable engine, download files,
// OAuth callbacks, external links and fragments retain their existing URLs.
export function pageURL(value) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || /[\\\s\u0000-\u001f]/.test(value)) return value;
  const path = value.split(/[?#]/, 1)[0];
  if (!isSitePagePath(path)) return value;
  const suffix = value.slice(path.length);
  return /^\/(?:home(?:\/index\.html)?\/?|index\.html)?$/.test(path) ? '/new/'+suffix : '/new'+value;
}

