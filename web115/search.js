// One controller per real navigation form, including late-loaded shared headers.
export function installSearch115(doc=document,win=window){
 const installed=new WeakSet();
 function mount(){for(const form of doc.querySelectorAll('#navbar-universal-search')){
  if(installed.has(form))continue;installed.add(form);
  const input=form.querySelector('input[type=search]');if(!input)continue;
  input.setAttribute('aria-label','Search players and games');input.autocomplete='off';input.setAttribute('aria-expanded','false');input.setAttribute('aria-controls','epik-search-results');
  const panel=doc.createElement('div');panel.id='epik-search-results';panel.className='epik-search-results';panel.hidden=true;panel.setAttribute('aria-label','Search results');form.append(panel);
  let timer,controller,revision=0,items=[],index=-1;
  const close=()=>{panel.hidden=true;input.setAttribute('aria-expanded','false');index=-1;};
  const open=()=>{panel.hidden=false;input.setAttribute('aria-expanded','true');};
  const note=text=>{const p=doc.createElement('p');p.className='epik-search-note';p.textContent=text;panel.append(p);};
  function render(data){panel.replaceChildren();items=[];index=-1;
   for(const [title,rows]of [['Players',data.players||[]],['Games',data.games||[]]]){
    const heading=doc.createElement('h3');heading.textContent=title;panel.append(heading);
    if(!rows.length){note('No matching '+title.toLowerCase()+'.');continue;}
    for(const row of rows){const a=doc.createElement('a');a.className='epik-search-result';a.href=row.url;
     if(title==='Players'){const img=doc.createElement('img');img.src=row.headshot;img.width=40;img.height=40;img.alt='';img.loading='lazy';img.addEventListener('error',()=>img.classList.add('unavailable'),{once:true});a.append(img);}
     const text=doc.createElement('span');text.textContent=title==='Players'?row.username:row.name;a.append(text);panel.append(a);items.push(a);
    }
   }
   if(data.partial)note('Some results are unavailable. Try again shortly.');open();
  }
  async function search(){const mine=++revision,q=input.value.trim();controller?.abort();if(q.length<2){close();return;}
   controller=new win.AbortController();panel.replaceChildren();note('Searching…');open();
   try{const r=await win.fetch('/api/search?q='+encodeURIComponent(q),{signal:controller.signal});if(!r.ok)throw Error('search');const data=await r.json();if(mine===revision&&input.value.trim()===q)render(data);}
   catch(e){if(e.name==='AbortError'||mine!==revision)return;panel.replaceChildren();note('Search could not load. Please try again.');open();}
  }
  input.addEventListener('input',()=>{clearTimeout(timer);revision++;controller?.abort();if(input.value.trim().length<2)close();else timer=setTimeout(search,220);});
  input.addEventListener('focus',()=>{if(panel.childElementCount&&input.value.trim().length>=2)open();});
  input.addEventListener('keydown',event=>{
   if(event.key==='Escape'){event.preventDefault();close();return;}
   if(['ArrowDown','ArrowUp'].includes(event.key)&&items.length&&!panel.hidden){event.preventDefault();index=(index+(event.key==='ArrowDown'?1:-1)+items.length)%items.length;items.forEach((a,i)=>a.classList.toggle('active',i===index));items[index].scrollIntoView({block:'nearest'});}
   if(event.key==='Enter'&&index>=0&&!panel.hidden){event.preventDefault();items[index].click();}
  });
  form.addEventListener('submit',event=>{event.preventDefault();clearTimeout(timer);search();});
  doc.addEventListener('pointerdown',event=>{if(!form.contains(event.target))close();});
  form.addEventListener('focusout',()=>setTimeout(()=>{if(!form.contains(doc.activeElement))close();},0));
 }}
 mount();doc.addEventListener('epik:navigation-ready',mount);
}
if(typeof document!=='undefined')installSearch115();
