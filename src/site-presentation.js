import {newClientURL} from './new-client-paths.js';

// Keep app detection, updates, account policy checks, and game presentation
// independent of the website's visual theme.
const behaviorAssets = '<script type="module" src="/discord-play-prompt.js?v=1"></script><link rel="stylesheet" href="/site-controls.css?v=1"><script type="module" src="/presence.js"></script><link rel="stylesheet" href="/theme-toggle.css?v=1"><link rel="stylesheet" href="/rating-colors.css?v=1"><script src="/app-context.js?v=halloween-2"></script><script src="/app-updates.js?v=1" defer></script><link rel="stylesheet" href="/policy.css?v=1"><script type="module" src="/policy-notice.js?v=1"></script>';
const iconAssets = '<link rel="stylesheet" href="/site-icons.css?v=1"><script src="/site-icons.js?v=1" defer></script>';
const fontAssets = '<link rel="preload" href="/font.ttf" as="font" type="font/ttf" crossorigin><link rel="stylesheet" href="/epikfont.css"><link rel="stylesheet" href="/responsive.css">';

// Fullscreen games retain their existing HUD, cursor, and typography.
export const gamePresentationAssets = '<script type="module" src="/presence.js"></script><script src="/app-context.js?v=halloween-2"></script><link rel="stylesheet" href="/site-2011.css?v=1"><link rel="stylesheet" href="/site-halloween.css?v=2">'+iconAssets+'<script src="/app-updates.js?v=1" defer></script><link rel="stylesheet" href="/policy.css?v=1"><script type="module" src="/policy-notice.js?v=1"></script>'+fontAssets;

// Tags in stored templates are stripped during current-site rendering.
const retiredPresentationAssets = behaviorAssets+'<link rel="stylesheet" href="/site-2011.css?v=1"><link rel="stylesheet" href="/classic-theme.css?v=1">'+iconAssets;
export const newPresentationAssets = '<script src="/new/theme.js?v=2016-2"></script><link rel="stylesheet" href="/new/fonts.css">'+behaviorAssets+iconAssets+'<link rel="stylesheet" href="/responsive.css"><link rel="stylesheet" href="/new/site-2016.css?v=1"><link rel="stylesheet" href="/new/site-2016-nav.css?v=1"><script type="module" src="/new/navigation-context.js"></script>';

export const presentationAssets = newPresentationAssets;

export function pagePresentationAssets(route) {
  if (route === 'new/index.html') return behaviorAssets;
  if (typeof route === 'string' && route.startsWith('new/')) return '';
  return presentationAssets + fontAssets;
}

export function applyPagePresentation(html, route) {
  return html.replace('</head>', pagePresentationAssets(route)+'</head>');
}

export function applyNewPagePresentation(html, route) {
  let result = html.replace(/<link\b[^>]*href=["']\/site-halloween\.css[^"']*["'][^>]*>/gi,'');
  const archivedPage=/\bdata-epik-original-page=/.test(result);
  // Remove only presentation tags inserted by the old build; retain each
  // page's styles, form markup, account checks, and behavior modules.
  const oldTags = (retiredPresentationAssets + fontAssets).match(/<(?:script\b[^>]*><\/script|link\b[^>]*)>/g) || [];
  for (const tag of oldTags) {
    if(!archivedPage||!behaviorAssets.includes(tag))result=result.replaceAll(tag, '');
  }
  if (archivedPage) {
    const originalAssets = behaviorAssets+'<link rel="stylesheet" href="/new/site-2016-nav.css?v=1"><script type="module" src="/new/navigation-context.js"></script>';
    const tags=originalAssets.match(/<(?:script\b[^>]*><\/script|link\b[^>]*)>/g)||[];
    const present=new Set([...result.matchAll(/\b(?:src|href)=["']([^"']+)["']/g)].map(match=>match[1].split(/[?#]/)[0]));
    for(const tag of tags){
      const resource=/\b(?:src|href)="([^"]+)"/.exec(tag)?.[1]?.split('?')[0];
      if(resource&&!present.has(resource)&&!present.has(newClientURL(resource))){
        result=result.replace('</head>',tag+'</head>');present.add(resource);
      }
    }
    return result;
  }
  if (!result.includes('/new/site-2016.css')) result = result.replace('</head>', newPresentationAssets+'</head>');
  result = result.replace(/<body\b([^>]*)>/i, (tag, attributes) => {
    if (/\bclass\s*=\s*(["'])(.*?)\1/i.test(attributes)) {
      return '<body'+attributes.replace(/\bclass\s*=\s*(["'])(.*?)\1/i, (match, quote, classes) => 'class='+quote+(classes.split(/\s+/).includes('epik-site-2016')?classes:classes+' epik-site-2016')+quote)+'>';
    }
    return '<body'+attributes+' class="epik-site-2016">';
  });
  if (!/id=["'](?:shared-header|site-header)["']/.test(result) && !result.includes('data-epik-theme-toggle')) {
    result = result.replace(/<main\b[^>]*>/i, tag => tag+'<button type="button" class="site-theme-standalone" data-no-icons data-epik-theme-toggle aria-label="Black theme" aria-pressed="true">White theme</button>');
  }
  return result;
}
