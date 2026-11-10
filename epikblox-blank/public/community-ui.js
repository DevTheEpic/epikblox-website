export function startCommunityUI(win=window,fetcher=win.fetch.bind(win)){
 const doc=win.document,prefix=win.location.pathname.startsWith('/new')?'/new':'',menus=new Set();let scheduled=false,disposed=false;
 const make=(tag,cls,text)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
 const inv=id=>{
  const url=prefix+(id?'/users/'+id+'/inventory':'/inventory');
  return win.__epikTempURL ? win.__epikTempURL(url) : url;
 };
 function closeMenus(except){for(const m of menus)if(m!==except)m.open=false;}
 function menuFor(container,id,button){
  if(!id||container.querySelector(':scope > .friend-options'))return;
  container.classList.add('has-friend-options');
  const details=make('details','friend-options'),summary=make('summary','','•••'),items=make('div','friend-options-items'),link=make('a','','Inventory');
  summary.setAttribute('aria-label','More options');link.href=inv(id);link.dataset.noIcons='';items.append(link);
  details.append(summary,items);container.append(details);menus.add(details);
  if(button){button.dataset.originalFriendLabel=button.textContent;button.textContent='Unfriend';button.classList.add('friend-options-remove');items.append(button);}
  details.addEventListener('toggle',()=>{if(details.open)closeMenus(details);});
 }
 function enhance(){
  scheduled=false;if(disposed)return;
  for(const m of menus)if(!m.isConnected)menus.delete(m);
  const homeInventory=doc.getElementById('nav-inventory');
  if(homeInventory&&homeInventory.getAttribute('href')!==inv()){
   homeInventory.href=inv();homeInventory.dataset.inventoryNav='';const icon=make('span','icon-nav-inventory');icon.setAttribute('aria-hidden','true');homeInventory.replaceChildren(icon,make('span','font-header-2','Inventory'));
  }
  for(const nav of doc.querySelectorAll('.site-nav'))if(!nav.querySelector('[data-inventory-nav]')){
   const list=nav.querySelector('ul'),link=make('a');link.href=inv();link.dataset.inventoryNav='';const icon=make('span','icon-nav-inventory');icon.setAttribute('aria-hidden','true');link.append(icon,make('span','','Inventory'));
   if(list){const li=make('li');li.append(link);const avatar=[...list.querySelectorAll('a')].find(a=>/\/character\/?$/.test(a.pathname))?.closest('li');if(avatar)avatar.after(li);else list.append(li);}else nav.append(link);
  }
  for(const card of doc.querySelectorAll('#friends-list > [data-person-card],#friends-list > .friend-card')){
   const id=card.querySelector('a[href*="/users/"]')?.getAttribute('href').match(/\/users\/(\d+)/)?.[1];
   const remove=[...card.querySelectorAll('button')].find(b=>/^(Remove Friend|Unfriend)$/i.test(b.textContent.trim()));menuFor(card,id,remove);
  }
  const profileId=win.location.pathname.match(/\/users\/(\d+)\/?$/)?.[1],friend=doc.getElementById('add-friend');
  if(profileId&&friend){
   const container=doc.querySelector('.profile-header-content')||doc.querySelector('.profile-header')||friend.parentElement;
   const removable=/^(Remove Friend|Unfriend)$/i.test(friend.textContent.trim());
   if(removable&&!friend.closest('.friend-options')){const existing=container.querySelector(':scope > .friend-options');if(existing){existing.querySelector('.friend-options-items').append(friend);friend.textContent='Unfriend';friend.classList.add('friend-options-remove');}else menuFor(container,profileId,friend);}
   else if(!removable&&friend.closest('.friend-options')){const menu=friend.closest('.friend-options');menu.open=false;friend.classList.remove('friend-options-remove');const host=doc.querySelector('.btn-friends')||container;host.append(friend);}
   if(!container.querySelector(':scope > .friend-options'))menuFor(container,profileId,null);
  }
  const membership=doc.getElementById('membership');if(membership&&membership.textContent!=='Beta Tester')membership.textContent='Beta Tester';
  if(doc.getElementById('game-rating')){doc.querySelector('main')?.classList.add('game-details-updated');const action=doc.getElementById('Actions_Place'),summary=doc.getElementById('Summary');if(action&&summary&&action.parentElement!==summary)summary.append(action);}
 }
 const queue=()=>{if(!scheduled&&!disposed){scheduled=true;win.queueMicrotask(enhance);}};
 const observer=new win.MutationObserver(queue);observer.observe(doc.body,{childList:true,subtree:true});enhance();
 const outside=event=>{if(!event.target.closest('.friend-options'))closeMenus();};doc.addEventListener('click',outside);
 const key=event=>{if(event.key==='Escape'){const open=[...menus].find(m=>m.open);if(open){open.open=false;open.querySelector('summary').focus();event.preventDefault();}}};doc.addEventListener('keydown',key);
 const page=doc.querySelector('[data-inventory-player]');let controller=null,sequence=0,category='all',cursor=null,loading=false;
 const categories=[['all','All Items'],['accessory','Accessories'],['tshirt','T-Shirts'],['shirt','Shirts'],['pants','Pants'],['package','Characters']];
 async function load(more=false){
  if(disposed||more&&loading)return;controller?.abort();controller=new win.AbortController();const run=++sequence;loading=true;
  const status=doc.getElementById('inventory-status'),next=doc.getElementById('inventory-more'),retry=doc.getElementById('inventory-retry'),list=doc.getElementById('inventory-items');
  next.disabled=true;retry.hidden=true;status.textContent='Loading inventory…';page.setAttribute('aria-busy','true');
  if(!more){list.replaceChildren();cursor=null;next.hidden=true;}
  try{
   const params=new win.URLSearchParams({playerId:page.dataset.inventoryPlayer,category,...(more&&cursor?{after:cursor}:{})});
   const response=await fetcher('/api/inventory?'+params,{credentials:'same-origin',cache:'no-store',signal:win.AbortSignal.any([controller.signal,win.AbortSignal.timeout(15000)])}),data=await response.json();
   if(!response.ok)throw Error(data.error||'Inventory could not load.');if(run!==sequence||disposed)return;
   for(const item of data.items){
    const li=make('li','inventory-card'),link=make('a','inventory-item-link'),img=make('img'),name=make('strong','inventory-item-name',item.name);
    link.href=prefix+'/catalog?q='+encodeURIComponent(item.name)+'&c=all';
    img.src=item.image;img.alt=item.name;img.width=220;img.height=220;img.loading='lazy';img.decoding='async';link.append(img,name);li.append(link);
    if(item.creator)li.append(make('span','inventory-creator','By '+item.creator));if(item.equipped)li.append(make('span','inventory-equipped','Equipped'));list.append(li);
   }
   cursor=data.nextCursor;next.hidden=!cursor;doc.getElementById('inventory-total').textContent=data.total+' '+(data.total===1?'item':'items');status.textContent=data.total?'':'No items in this category yet.';
  }catch(error){if(run===sequence&&!disposed&&error.name!=='AbortError'){status.textContent=error.message;retry.hidden=false;retry.onclick=()=>load(more);}}
  finally{if(run===sequence){loading=false;next.disabled=false;page.setAttribute('aria-busy','false');}}
 }
 if(page){
  const nav=doc.getElementById('inventory-categories');
  for(const [id,label] of categories){const b=make('button','',label);b.type='button';b.dataset.category=id;b.setAttribute('aria-pressed',String(id===category));b.onclick=()=>{category=id;for(const n of nav.children)n.setAttribute('aria-pressed',String(n===b));doc.getElementById('inventory-category-title').textContent=label;void load();};nav.append(b);}
  doc.getElementById('inventory-more').onclick=()=>load(true);void load();
 }
 function dispose(){disposed=true;controller?.abort();observer.disconnect();doc.removeEventListener('click',outside);doc.removeEventListener('keydown',key);}
 win.addEventListener('pagehide',dispose,{once:true});return {dispose,enhance};
}
if(typeof window!=='undefined')startCommunityUI();
