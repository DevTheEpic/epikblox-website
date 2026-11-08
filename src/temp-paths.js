import {canonicalPagePath130} from '../epikblox-blank/public/site-paths130.js';

export const classicLogoPath = '/temp/_logo.png';
export const classicScriptPath = '/temp/_navigation.js';
function invalidPath(path) {
  if (/[\\\s\u0000-\u001f]|\/\//.test(path)) return true;
  if (!path.includes('%')) return false;
  // Allow escaped spaces and UTF-8 names. Reject encoded ASCII route names,
  // separators and double encoding so the original access guards see one path.
  if (/%(?!20|[89a-f][0-9a-f])/i.test(path)) return true;
  try { decodeURIComponent(path); return false; } catch { return true; }
}
const servicePath = /^\/(?:api|oauth|auth|cdn-cgi|\.well-known|native|native-desktop|native-preview)(?:\/|$)/i;
const deliveryPath = /^\/download\/(?:bundles|releases|page-assets)(?:\/|$)/i;
// These are HTML views inside the private developer lab. Its original handler authenticates both.
const labViews = new Set(['/api/gameplay-lab97','/api/gameplay-lab97/terrain106']);

function pagePath(path) {
  if (!path.startsWith('/') || invalidPath(path) || /^\/temp(?:\/|$)/.test(path)) return null;
  if (/^\/downloads(?:\/|\/index\.html)?$/.test(path)) return '/download';
  const canonical = canonicalPagePath130(path);
  if (canonical) return canonical;
  if (labViews.has(path)) return path;
  if (servicePath.test(path) || deliveryPath.test(path) || /\/_[^/]+(?:\/|$)/.test(path)) return null;
  // Clean URLs can be backed by either a static document or a Worker handler.
  // The handler confirms the response is HTML before serving an unlisted document.
  // A directory may contain a literal dot (for example a version number).
  if (path.endsWith('/')) return path;
  const file = /\.(?:[cm]?js|css|map|json|xml|txt|md|ya?ml|webmanifest|png|jpe?g|gif|svg|ico|webp|avif|bmp|woff2?|ttf|otf|eot|mp[34]|ogg|wav|webm|wasm|gl[bt]f|glb|bin|zip|exe|msi|dmg|apk|pdf|gz)$/i;
  return file.test(path) ? null : path;
}

export function tempOriginalPath(path) {
  if (path === '/temp' || path === '/temp/') return '/home';
  return path.startsWith('/temp/') ? pagePath(path.slice(5)) : null;
}

export function scopedPagePath(path) {
  const original = pagePath(path);
  if (!original) return null;
  if (original === '/home') return '/temp';
  if (original === '/download') return '/temp/downloads';
  return '/temp' + original;
}

export function originalDocumentURL(value) {
  const url = new URL(value);
  const original = tempOriginalPath(url.pathname);
  if (original) url.pathname = original === '/download' ? '/download/' : original;
  return url;
}

export function tempURL(value,base) {
  if (typeof value !== 'string' || !value || /^[#?]/.test(value) || /[\\\u0000-\u001f]/.test(value)) return value;
  try {
    const original = originalDocumentURL(base);
    const url = new URL(value, original);
    if (!/^https?:$/.test(url.protocol) || url.origin !== original.origin) return value;
    const scoped = scopedPagePath(url.pathname);
    return scoped ? scoped+url.search+url.hash : value;
  } catch { return value; }
}

// Relative media references must still resolve against the original directory.
export function resourceURL(value,base) {
  if (!value || /^(?:[a-z][a-z0-9+.-]*:|\/|#|\?)/i.test(value)) return value;
  try {
    const url = new URL(value,base);
    return url.pathname+url.search+url.hash;
  } catch { return value; }
}

export function canScopeScript(path) {
  return /\.m?js$/i.test(path) && !invalidPath(path) && !servicePath.test(path) &&
    !path.startsWith('/temp/') && !deliveryPath.test(path);
}
export function tempClientURL(value,base) {
  try {
    const url = new URL(value,base);
    if (url.origin !== new URL(base).origin || !/^https?:$/.test(url.protocol) || !canScopeScript(url.pathname)) return value;
    return '/temp/_client'+url.pathname+url.search;
  } catch { return value; }
}

export function isBrandImage(value,base) {
  if (!value) return false;
  try {
    const url = new URL(value,base);
    return url.origin === new URL(base).origin &&
      /\/(?:assets\/branding\/epikblox[^/]*|EpicBloxLogo|src\/Logo)\.png$|\/images\/Logo\/roblox_logo\.svg$/i.test(url.pathname);
  } catch {return false;}
}
