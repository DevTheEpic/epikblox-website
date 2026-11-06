import {pageURL130} from '/site-paths130.js';
const pageURL=value=>pageURL130(value,location.origin);

// Rebase only page navigation. API calls, real gameplay, uploaded media and
// downloads keep the same origin/root paths and existing account permissions.
function update(element) {
 const attr=element.matches('form')?'action':'href';
 const original=element.getAttribute(attr);
 const scoped=pageURL(original);
 if(scoped!==original)element.setAttribute(attr,scoped);
}
function scan(node) {
 if(node.nodeType!==1&&node.nodeType!==9)return;
 if(node.matches?.('a[href],form[action]'))update(node);
 node.querySelectorAll('a[href],form[action]').forEach(update);
}
scan(document);
const observer=new MutationObserver(records=>{
 for(const record of records){
  if(record.type==='attributes')update(record.target);
  else for(const node of record.addedNodes)scan(node);
 }
});
const observe=()=>observer.observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['href','action']});
observe();
// Capture clicks too: a just-created link can be used before observer delivery.
document.addEventListener('click',event=>{const link=event.target.closest?.('a[href]');if(link)update(link);},true);
document.addEventListener('submit',event=>{if(event.target.matches?.('form[action]'))update(event.target);},true);
window.addEventListener('pagehide',()=>observer.disconnect());
window.addEventListener('pageshow',()=>{scan(document);observe();});
