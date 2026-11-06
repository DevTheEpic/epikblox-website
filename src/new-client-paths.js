// Only navigation/account UI modules need namespace-aware copies. Rendering,
// API endpoints, game engines and appearance assets keep their existing URLs.
export const newClientPaths = new Set([
 '/discord-play-prompt.js','/profile-details.js','/account-bio.js','/account-sections.js','/build/packages.js','/presence.js','/site.js','/policy-notice.js','/app-updates.js','/app-context.js',
 '/admin.js','/password-reset.js','/build/hub.js','/create/create.js'
]);
export function isNewClientPath(path) {
 return newClientPaths.has(path) || /^\/pages\/[a-z0-9-]+\.js$/i.test(path);
}
export function newClientURL(value) {
 if(typeof value!=='string')return value;
 const match=/^([^?#]+)([?#].*)?$/.exec(value);
 if (match?.[1] === '/shared-header.js') return '/new/shared-header.js'+(match[2]||'');
 if (!match || !isNewClientPath(match[1])) return value;
 const base = match[1] === '/build/hub.js' || match[1] === '/create/create.js' ? '/new' : '/new/client';
 return base+match[1]+(match[2]||'');
}
