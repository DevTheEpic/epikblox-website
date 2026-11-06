// Existing EpikBlox catalog behavior bound to the preserved 2016 catalog DOM.
import {cardWindow,debounce} from '/card-window.js';
import {queueCatalogPreview} from '/avatars.js?v=build-59';
import {catalogItem} from '/catalog-items.js';
const $=id=>document.getElementById(id),categories={all:['All items',null],'8':['Accessories','accessory'],'2':['T-Shirts','tshirt'],'11':['Shirts','shirt'],'12':['Pants','pants'],'17':['Character Packages','package']};
const params=new URLSearchParams(location.search);let category=Object.hasOwn(categories,params.get('c'))?params.get('c'):'8',catalog={items:[],owned:[],loggedIn:false},creations=[];
$('query').value=params.get('q')||'';if(['newest','oldest','name'].includes(params.get('sort')))$('catalog-sort').value=params.get('sort');
let loadFailed=false;
const responses=await Promise.allSettled(['/api/catalog','/api/catalog/creations'].map(async url=>{const response=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(15000)});if(!response.ok)throw Error();return response.json();}));
if(responses[0].status==='fulfilled')catalog=responses[0].value;
if(responses[1].status==='fulfilled')creations=responses[1].value.items||[];
if(responses.some(result=>result.status==='rejected')){loadFailed=true;$('catalog-status').textContent=responses.every(result=>result.status==='rejected')?'The catalog could not load.':'Some catalog items could not load. Available items are shown below.';const retry=document.createElement('button');retry.type='button';retry.textContent='Retry';retry.onclick=()=>location.reload();$('catalog-status').append(' ',retry);}

const owned=new Set(catalog.owned||[]),items=[...(catalog.items||[]).map(item=>({...item,kind:'accessory',creator:catalogItem(item.id)?.creator})),...creations];
function card(item){
 const article=$('catalog-card-template').content.firstElementChild.cloneNode(true),image=article.querySelector('.original-image');image.alt=item.name+' on a gray avatar';
 const title=article.querySelector('.CatalogItemName .name');title.textContent=item.name;title.title=item.name;title.removeAttribute('href');
 const imageLink=article.querySelector('.item-image-wrapper a');imageLink.removeAttribute('href');
 const creator=article.querySelector('.catalog-creator');
 if(item.creator?.name){if(item.creator.id){const link=document.createElement('a');link.href="/users/"+item.creator.id;link.textContent=item.creator.name;creator.append(link);}else creator.textContent=item.creator.name;}
 article.querySelector('.robux').textContent=(item.price||0)===0?'Free':'B$ '+item.price;
 const button=article.querySelector('.catalog-buy');button.textContent=owned.has(item.id)?'Owned':'Buy';button.disabled=owned.has(item.id);button.setAttribute('aria-label',button.textContent+' '+item.name);
 button.onclick=async()=>{if(!catalog.loggedIn){location.href="/login";return;}button.disabled=true;$('catalog-status').textContent='Buying '+item.name+'…';try{const response=await fetch('/api/catalog/buy',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({itemId:item.id})});const result=await response.json();if(!response.ok)throw Error(result.error||'Could not buy this item.');owned.add(item.id);const tab={accessory:'accessories',shirt:'shirts',tshirt:'tshirts',pants:'pants',package:'packages'}[item.kind],link=document.createElement('a');link.href="/character#"+tab;link.textContent='Equip it';$('catalog-status').replaceChildren(item.name+' added to your wardrobe. ',link);render();}catch(error){button.disabled=false;$('catalog-status').textContent=error.message;}};
 queueCatalogPreview(image,item);return article;
}
const windowed=cardWindow($('catalog-items'),card,{update:(article,item)=>{const button=article.querySelector('button');button.textContent=owned.has(item.id)?'Owned':'Buy';button.disabled=owned.has(item.id);}});
let filterKey='';
function render(){
 const query=$('query').value.trim().toLowerCase(),sort=$('catalog-sort').value,show=$('catalog-owned').value,kind=categories[category][1];
 const found=items.filter(item=>(!kind||item.kind===kind)&&(item.name+' '+(item.creator?.name||'')).toLowerCase().includes(query)&&(show==='all'||owned.has(item.id)===(show==='owned')));
 const time=item=>Date.parse(item.createdAt||'')||0;
 found.sort((a,b)=>sort==='name'?a.name.localeCompare(b.name):((sort==='newest'?-1:1)*(time(a)-time(b))||a.name.localeCompare(b.name)));
 const key=JSON.stringify([query,sort,show,kind]);windowed.set(found,key!==filterKey);filterKey=key;$('catalog-heading').textContent=categories[category][0];$('catalog-count').textContent=(loadFailed?'Showing ':'')+found.length+' '+(found.length===1?'item':'items');$('empty').hidden=found.length>0||loadFailed;$('empty').textContent='No items match these filters.';$('categoriesForKeyword').value=category;
 for(const link of document.querySelectorAll('[data-category]')){if(link.dataset.category===category)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');}
 const url=new URL(location.href);url.search=new URLSearchParams({c:category,sort,...(query?{q:$('query').value}: {})});history.replaceState(null,'',url);
}
for(const link of document.querySelectorAll('[data-category]'))link.onclick=event=>{event.preventDefault();category=link.dataset.category;render();};
$('categoriesForKeyword').onchange=()=>{category=$('categoriesForKeyword').value;render();};
$('search').onsubmit=event=>{event.preventDefault();render();};const search=debounce(render);$('query').oninput=search;$('catalog-sort').onchange=render;$('catalog-owned').onchange=render;render();
addEventListener('pagehide',()=>{search.cancel();windowed.dispose();},{once:true});
