export const primaryPages = [
  ['/games', 'Games'], ['/catalog', 'Catalog'], ['/assets', 'Assets'], ['/bobux', 'Bobux']
];

export const sidePages = [
  ['/home', 'Home', 'home'],
  ['/login', 'Profile', 'profile', 'data-page-profile'],
  ['/character', 'Avatar', 'charactercustomizer'],
  ['/inventory', 'Inventory', 'inventory', 'data-inventory-nav'],
  ['/friends', 'Friends', 'friends'],
  ['/members', 'People', 'profile'],
  ['/search', 'Search', 'search'],
  ['/account', 'Settings', 'settings'],
  ['/build', 'Build', 'inventory'],
  ['/assets/upload', 'Create', 'charactercustomizer', 'data-page-create'],
  ['/BrickNews', 'BrickNews', 'blog'],
  ['/parents', 'Parents', 'profile'],
  ['/download/', 'Downloads', 'trade'],
  ['/help', 'Help', 'blog']
];

export function navigationLinks(pages, href = path => path, current = '') {
  return pages.map(([path, label, icon, attr]) => {
    const active = path.replace(/\/$/, '') === current && !attr?.includes('data-page-');
    return `<a${icon ? '' : ' class="nav-menu-title"'} href="${href(path)}"${attr ? ' '+attr : ''}${active ? ' aria-current="page"' : ''}>${icon ? '<span class="icon-nav-'+icon+'" aria-hidden="true"></span>' : ''}<span>${label}</span></a>`;
  }).join('\n');
}

export function pageHeader(current = '') {
  return `<header id="site-header" class="site-header site-shell-2016" data-page-navigation data-no-icons>
  <div class="rbx-header navbar-fixed-top"><div class="container-fluid site-topbar">
    <div class="rbx-navbar-header"><div class="navbar-header"><a class="navbar-brand site-logo-link" href="/home" aria-label="EpikBlox home"><img class="site-logo" src="/assets/branding/epikblox-beta.png" alt="EpikBlox" width="148" height="26"></a></div></div>
    <nav class="site-primary-links" aria-label="Primary navigation">${navigationLinks(primaryPages, undefined, current)}</nav>
    <form class="rbx-navbar-search" id="navbar-universal-search" action="/search" method="get" role="search"><div class="input-group"><input class="input-field" name="q" type="search" maxlength="120" placeholder="Search" aria-label="Search players and games"><button class="input-addon-btn" type="submit" aria-label="Search"><span class="icon-nav-search" aria-hidden="true"></span></button></div></form>
    <div class="rbx-navbar-right"><div class="site-auth"><span data-guest><a href="/login">Log In</a><a href="/signup">Sign Up</a></span><div data-member hidden><form action="/logout" method="post"><button type="submit">Log out</button></form></div></div><span hidden data-site-account-tools></span></div>
  </div></div>
  <div class="rbx-left-col site-navigation" id="site-navigation"><div class="rbx-scrollbar"><div class="site-drawer-heading" data-page-identity hidden><strong data-page-name></strong></div><nav class="site-nav" aria-label="Main navigation">
    ${navigationLinks(sidePages, undefined, current)}
    <span data-account-pages></span>
  </nav></div></div></header>`;
}

const standardHeader = /<header\b(?=[^>]*\bid=["']site-header["'])[^>]*>[\s\S]*?<\/header\s*>/i;
const placeholder = /<div\b(?=[^>]*\bid=["']shared-header["'])[^>]*>\s*(?:<a\b[^>]*>[\s\S]*?<\/a>\s*)?<\/div\s*>/i;
const originalHeaderAndRail = /<div\b[^>]*\bid="header"\s+class="navbar-fixed-top rbx-header"[^>]*>[\s\S]*?<div\b[^>]*\bid="navigation"\s+class="rbx-left-col"[^>]*>[\s\S]*?<\/div>\s*<\/div>\s*(?=<div\s+class="container-main\b)/i;

export function installPageHeader(html, current) {
  if (html.includes('id="temp-header"') || !/<body\b/i.test(html)) return html;
  const header = pageHeader(current);
  let result = html;
  if (standardHeader.test(html)) result = html.replace(standardHeader, () => header);
  else if (placeholder.test(html)) result = html.replace(placeholder, () => header);
  else if (current && originalHeaderAndRail.test(html)) result = html.replace(originalHeaderAndRail, () => header);
  else if (current) result = html.replace(/<body\b[^>]*>/i, open => open + header);
  else return html;
  if (!result.includes('/new/site-2016-nav.css') && !result.includes('#site-header.site-shell-2016')) result = result.replace(/<\/head>/i,'<link rel="stylesheet" href="/new/site-2016-nav.css"></head>');
  if (!/<script\b[^>]*src=["']\/new\/header124\.js\b/.test(result)) result = result.replace(/<\/head>/i,'<script type="module" src="/new/header124.js"></script></head>');
  return result;
}
