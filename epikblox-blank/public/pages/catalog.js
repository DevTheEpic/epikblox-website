import {browse} from '/pages/classic-browse.js';
import {paintCatalogAccessory} from '/avatars.js';
import {catalogItem} from '/catalog-items.js';

const modes={TopFavorites:'Favorite',BestSelling:'Best Selling',RecentlyUpdated:'Recently Updated',ForSale:'For Sale',PublicDomain:'Public Domain'};
const categories={'8':'Accessories','2':'T-Shirts','11':'Shirts','12':'Pants','13':'Decals','10':'Models','9':'Places'};
const times={PastWeek:'Past Week',PastDay:'Past Day',PastMonth:'Past Month',AllTime:'All-time'};
let catalog={items:[],owned:[],loggedIn:false};
try{const response=await fetch('/api/catalog');if(!response.ok)throw Error('The catalog could not load. Please reload to try again.');catalog=await response.json();}
catch(error){document.getElementById('catalog-status').textContent=error.message;}
const owned=new Set(catalog.owned||[]),status=document.getElementById('catalog-status');
function card(item){
  const article=document.createElement('article');article.className='accessory-card';
  const image=new Image(240,240);image.alt=item.name+' on a gray avatar facing right';
  const title=document.createElement('h3');title.textContent=item.name;
  const price=document.createElement('p');price.textContent='Price: '+item.price+(item.price===0?' (Free)':'');
  const button=document.createElement('button');button.type='button';
  button.textContent=owned.has(item.id)?'Owned':'Buy';button.disabled=owned.has(item.id);button.setAttribute('aria-label',(owned.has(item.id)?'Owned: ':'Buy ')+item.name);
  button.onclick=async()=>{
    if(!catalog.loggedIn){location.href='/login';return;}
    button.disabled=true;status.textContent='Buying '+item.name+'...';
    try{
      const response=await fetch('/api/catalog/buy',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({itemId:item.id})});
      const result=await response.json();if(!response.ok)throw Error(result.error||'Could not buy this item.');
      owned.add(item.id);button.textContent='Owned';button.setAttribute('aria-label','Owned: '+item.name);
      const link=document.createElement('a');link.href='/character#accessories';link.textContent='Equip it on your avatar';status.replaceChildren(item.name+' added to your accessories. ',link);
    }catch(error){button.disabled=false;status.textContent=error.message;}
  };
  const creator=catalogItem(item.id)?.creator;
  const byline=document.createElement('p');
  if(creator){
    const link=document.createElement('a');
    link.href='/users/'+creator.id;
    link.textContent=creator.name;
    byline.append('By ',link);
  }
  article.append(image,title,byline,price,button);paintCatalogAccessory(image,item.id);return article;
}
browse({m:modes,c:categories,t:times},state=>{
  const items=catalog.items.filter(item=>state.c==='8'&&item.name.toLowerCase().includes(state.q.trim().toLowerCase()));
  document.getElementById('catalog-heading').textContent=modes[state.m]+' '+categories[state.c]+', '+times[state.t];
  document.querySelector('.HeaderPager').textContent=items.length+' '+(items.length===1?'item':'items');
  document.getElementById('catalog').replaceChildren(...items.map(card));
  const empty=document.getElementById('empty');empty.hidden=items.length>0;empty.textContent=state.q.trim()?'No items match “'+state.q.trim()+'”.':'No '+categories[state.c].toLowerCase()+' are available yet.';
},{c:'8'});