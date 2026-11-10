import {installPageHeader} from './page-navigation.js';
export const siteWordmark = '/assets/branding/epikblox-beta.png';
const stylesheet = '/site-appearance.css';
export const navigationVersion = 'nav-2';
const previousMark = /^(?:\/download\/page-assets\/[^/]+)?\/(?:assets\/branding\/epikblox-(?:monochrome(?:-2015-o)?|original)\.png|(?:new\/)?images\/Logo\/roblox_logo\.svg|(?:src\/Logo|EpicBloxLogo)\.png)(?:[?#].*)?$/i;
const appearanceButton = /<button\b(?=[^>]*(?:\bid\s*=\s*["'](?:site|new)-theme-toggle["']|\bdata-epik-theme-toggle\b))[^>]*>[\s\S]*?<\/button\s*>/gi;
const displayScripts = new Map([['/theme.js','/new/theme.js'],['/new/theme.js','/new/theme.js'],['/new/header124.js','/new/header124.js']]);

function brandTag(tag) {
  return tag.replace(/(\s(?:src|srcset|content)\s*=\s*)(["'])([^"']*)\2/gi,(whole,prefix,quote,value)=>{
    if(previousMark.test(value)) return prefix+quote+siteWordmark+quote;
    if(!/^\s*srcset/i.test(prefix)) return whole;
    const candidates=value.replace(/(^|,\s*)(\/[^,\s]+)/g,(part,lead,url)=>previousMark.test(url)?lead+siteWordmark:part);
    return prefix+quote+candidates+quote;
  });
}

export function siteAppearanceHTML(html, current) {
  if(!/<head\b/i.test(html)) return html;
  let result=installPageHeader(html,current).replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>|<style\b[^>]*>[\s\S]*?<\/style\s*>|<button\b[^>]*>[\s\S]*?<\/button\s*>|<(?:html|img|source|meta)\b[^>]*>/gi,tag=>{
    if(/^<script\b/i.test(tag)) return tag.replace(/^(<script\b[^>]*?\ssrc\s*=\s*)(["'])([^"']*)\2/i,(all,prefix,quote,src)=>{
      const path=displayScripts.get(src.split(/[?#]/,1)[0]);
      return path ? prefix+quote+path+'?v='+(path==='/new/header124.js'?navigationVersion:'silver-1')+quote : all;
    });
    if(/^<button\b/i.test(tag)) return tag.replace(appearanceButton,'<span hidden data-site-account-tools></span>');
    if(/^<(?:img|source|meta)\b/i.test(tag)) return brandTag(tag);
    if(/^<html\b/i.test(tag)) {
      const clean=tag.replace(/\s+data-(?:epik-theme|site-finish)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,'');
      return clean.replace(/^<html\b/i,'<html data-site-finish="silver" data-epik-theme="silver"');
    }
    return tag;
  });
  const versionedStyle=stylesheet+'?v='+navigationVersion;
  result=result.replace(/(<link\b[^>]*\shref=)(["'])\/site-appearance\.css(?:\?[^"']*)?\2/gi,(_,prefix,quote)=>prefix+quote+versionedStyle+quote);
  if(!result.includes(versionedStyle)) result=result.replace(/<\/head\s*>/i,'<link rel="stylesheet" href="'+versionedStyle+'"></head>');
  return result;
}
