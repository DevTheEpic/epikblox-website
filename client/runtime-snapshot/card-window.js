import {cancelAvatarPreview} from './avatars.js?v=build-59';
export function debounce(fn,ms=150){let timer;const run=(...args)=>{clearTimeout(timer);timer=setTimeout(()=>fn(...args),ms);};run.cancel=()=>clearTimeout(timer);return run;}
export function cardWindow(host,makeCard,{size=24,update=()=>{}}={}){
  const pager=document.createElement('nav');pager.setAttribute('aria-label','Item pages');host.after(pager);
  const previous=document.createElement('button'),next=document.createElement('button'),label=document.createElement('span');
  previous.type=next.type='button';previous.textContent='Previous';next.textContent='Next';pager.append(previous,label,next);
  let page=0,items=[],cards=new Map();
  function render(){
    const pages=Math.max(1,Math.ceil(items.length/size));page=Math.min(page,pages-1);
    const slice=items.slice(page*size,(page+1)*size),keys=new Set(slice.map(i=>i.id));
    for(const [id,card] of cards)if(!keys.has(id)){for(const image of card.querySelectorAll('img'))cancelAvatarPreview(image);card.remove();cards.delete(id);}
    slice.forEach((item,index)=>{let card=cards.get(item.id);if(!card){card=makeCard(item);cards.set(item.id,card);}update(card,item);if(host.children[index]!==card)host.insertBefore(card,host.children[index]||null);});
    pager.hidden=pages===1;previous.disabled=page===0;next.disabled=page===pages-1;label.textContent=` Page ${page+1} of ${pages} `;
  }
  previous.onclick=()=>{page--;render();};next.onclick=()=>{page++;render();};
  return {set(nextItems,reset=false){items=nextItems;if(reset)page=0;render();},dispose(){for(const card of cards.values())for(const image of card.querySelectorAll('img'))cancelAvatarPreview(image);cards.clear();pager.remove();}};
}
