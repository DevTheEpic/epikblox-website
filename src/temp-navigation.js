import {classicLogoPath,isBrandImage,originalDocumentURL,tempOriginalPath,tempURL} from './temp-paths.js';
import {markPageLinks,updatePageAccount} from '../epikblox-blank/public/new/nav-account.js';

const scope = value => tempURL(value,location.href);
globalThis.__epikTempURL = scope;
globalThis.__epikTempPathname = path => tempOriginalPath(path) || path;
const elements = 'a[href],area[href],form[action],[formaction],img[src],source[srcset],iframe[src]';

function update(el) {
  if (el.matches('img,source')) {
    const base=originalDocumentURL(location.href).href;
    const firstCandidate=el.getAttribute('srcset')?.trim().split(/[\s,]/)[0];
    if (isBrandImage(el.getAttribute('src'),base) || isBrandImage(firstCandidate,base)) {
      if (el.matches('source')) el.setAttribute('srcset',classicLogoPath);
      else {
        el.src=classicLogoPath;
        el.removeAttribute('srcset');
        el.setAttribute('data-temp-logo','');
        el.alt='Epikblox Beta';
      }
    }
    return;
  }
  if (el.hasAttribute('download') || el.hasAttribute('data-page-updates')) return;
  const attr=el.matches('[formaction]')?'formaction':el.matches('form')?'action':el.matches('iframe')?'src':'href';
  const old=el.getAttribute(attr);
  const next=scope(old);
  if(next!==old) el.setAttribute(attr,next);
}
function scan(node) {
  if (node.nodeType!==1 && node.nodeType!==9) return;
  if(node.matches?.(elements)) update(node);
  node.querySelectorAll(elements).forEach(update);
}
const observer=new MutationObserver(records=>{
  for(const r of records) {
    if(r.type==='attributes') {if(r.target.matches(elements)) update(r.target);}
    else for(const node of r.addedNodes) scan(node);
  }
});
function observe() {
  observer.observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['href','action','formaction','src','srcset']});
}
observe();
document.addEventListener('click',e=>{const link=e.target.closest?.('a[href],area[href],[formaction]');if(link) update(link);},true);
document.addEventListener('submit',e=>{
  if(e.target.matches?.('form[action]')) update(e.target);
  if(e.submitter?.hasAttribute('formaction')) update(e.submitter);
},true);
window.addEventListener('pagehide',()=>observer.disconnect());
window.addEventListener('pageshow',()=>{scan(document);observe();});
document.addEventListener('DOMContentLoaded',async()=>{
  scan(document);
  const member=document.querySelector('[data-temp-member]');
  if(!member)return;
  const header=document.getElementById('temp-header');
  updatePageAccount(header,null,scope);
  markPageLinks(header,location.pathname);
  try {
    const r=await fetch('/api/me',{cache:'no-store',signal:AbortSignal.timeout(15000)});
    if(!r.ok)return;
    const u=await r.json();
    updatePageAccount(header,u,scope);
    markPageLinks(header,location.pathname);
    if(!u.loggedIn)return;
    document.querySelector('[data-temp-guest]').hidden=true;
    member.hidden=false;
    const name=document.querySelector('[data-temp-name]');
    name.textContent=u.username;
    name.href=Number.isSafeInteger(u.playerId)?'/temp/users/'+u.playerId:'/temp/account';
  } catch {}
});
