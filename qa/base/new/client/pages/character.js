import {cardWindow,debounce} from '/card-window.js';
import {createAvatarPreview,LOCK_ICON} from '/avatar-preview.js';
import {materialChoices,canChooseMaterial,materialFor} from '/avatar-materials.js?v=3';
import {requireUser} from '/site.js';
import {palette,defaults,queueCatalogPreview} from '/avatars.js';
import {isFaceId} from '/faces.js';

const status = document.getElementById('status');

try {
  const user = await requireUser();

  if (user) {
    const colors = {...defaults};
    let selectedFace=isFaceId(user.data?.face)?user.data.face:'Smile';
    let customFaces=[];
    let equipped=[...(user.data?.equippedItems||[])];
    const materialEnabled = canChooseMaterial(user.username);
    let selectedMaterial = materialFor(user.username,user.data?.avatarMaterial);
    const allowed = new Set(Object.values(palette));

    for (const part of Object.keys(colors)) {
      if (allowed.has(user.data?.bodyColors?.[part])) {
        colors[part] = user.data.bodyColors[part];
      }
    }

    const avatar = document.getElementById('avatar');
    let livePreview;
    const previewReady=createAvatarPreview(avatar).then(view=>{livePreview=view;return view;}).catch(error=>{const image=new Image();image.src='/api/avatar-image?user='+encodeURIComponent(user.username);image.alt=user.username+' avatar';image.style.cssText='width:100%;height:100%;object-fit:contain';avatar.replaceChildren(image);throw error;});
    const updatePreview=()=>previewReady.then(view=>view.setAppearance({colors,username:user.username,material:selectedMaterial,equipped,face:selectedFace})).catch(error=>console.warn(error.message));
    const lock=document.getElementById('avatar-lock');lock.innerHTML=LOCK_ICON;
    lock.onclick=()=>{const locked=lock.getAttribute('aria-pressed')!=='true';lock.setAttribute('aria-pressed',String(locked));lock.setAttribute('aria-label',locked?'Unlock automatic rotation':'Lock automatic rotation');lock.title=lock.getAttribute('aria-label');previewReady.then(view=>view.setLocked(locked)).catch(()=>{});};
    addEventListener('pagehide',()=>livePreview?.dispose(),{once:true});
    const saveStatus = document.getElementById('save-status');

    const names = {
      head:'Head',torso:'Torso',
      leftarm:'Left arm',rightarm:'Right arm',
      leftleg:'Left leg',rightleg:'Right leg',
      face:'Face'
    };

    for (const [part,name] of Object.entries(names)) {
      const label = document.createElement('label');
      label.className = 'color-row';
      label.textContent = name;

      const select = document.createElement('select');
      select.name = part;

      if (part == 'face') {
        select.add(new Option('Smile', 'Smile'));
        select.add(new Option('Frown', 'Frown'));
        for(const face of customFaces)select.add(new Option(face.name,face.id));

        select.value = selectedFace;
        if(select.value!==selectedFace){select.add(new Option('Saved face',selectedFace));select.value=selectedFace;}
      }
      else {
      for (const [name,value] of Object.entries(palette)) {
        select.add(new Option(name,value));
      }

      select.value = colors[part];
      select.style.borderLeftColor = colors[part];
      }

      select.addEventListener('change',() => {
        if(part==='face')selectedFace=select.value;else colors[part] = select.value;
        select.style.borderLeftColor = select.value;
        saveStatus.textContent = 'Unsaved changes';
        updatePreview();
      });

      label.append(select);
      document.getElementById('colors').append(label);
    }

    if (materialEnabled) {
      const label = document.createElement('label');
      label.className = 'color-row';
      label.textContent = 'Material';
      const select = document.createElement('select');
      select.id = 'avatar-material';
      select.style.borderLeftWidth = '1px';
      select.style.paddingInline = '5px';
      select.name = 'material';
      for (const {id,label} of materialChoices) select.add(new Option(label,id));
      select.value = selectedMaterial;
      select.addEventListener('change',() => {
        selectedMaterial = select.value;
        saveStatus.textContent = 'Unsaved changes';
        updatePreview();
      });
      label.append(select);
      document.getElementById('colors').append(label);
    }

    document.getElementById('character-content').hidden = false;
    status.hidden = true;
    updatePreview();
    const faceStatus=document.createElement('span'),faceRetry=document.createElement('button');
    faceStatus.setAttribute('role','status');faceRetry.type='button';faceRetry.textContent='Retry faces';faceRetry.hidden=true;
    document.getElementById('colors').append(faceStatus,faceRetry);
    async function loadFaces(){
      faceRetry.hidden=true;faceStatus.textContent='Loading additional faces…';
      try{
        const response=await fetch('/api/faces',{signal:AbortSignal.timeout(5000)});
        if(!response.ok)throw Error('Additional faces are unavailable. Built-in and saved options still work.');
        customFaces=(await response.json()).faces||[];
        const select=document.querySelector('select[name="face"]'),value=select.value;
        for(const face of customFaces){const option=[...select.options].find(o=>o.value===face.id);if(option)option.textContent=face.name;else select.add(new Option(face.name,face.id));}
        select.value=value;faceStatus.textContent='';
      }catch{faceStatus.textContent='Additional faces could not load. Built-in and saved options still work.';faceRetry.hidden=false;}
    }
    faceRetry.onclick=loadFaces;void loadFaces();

    const tabs=[...document.querySelectorAll('[data-tab]')];
    function selectTab(id,focus=false){
      if(!tabs.some(t=>t.dataset.tab===id))id='body';
      for(const tab of tabs){const active=tab.dataset.tab===id;tab.setAttribute('aria-selected',String(active));tab.tabIndex=active?0:-1;document.getElementById('panel-'+tab.dataset.tab).hidden=!active;if(active&&focus)tab.focus();}
    }
    for(const [i,tab] of tabs.entries()){
      tab.onclick=()=>{location.hash=tab.dataset.tab;selectTab(tab.dataset.tab);};
      tab.onkeydown=event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(i+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;location.hash=tabs[next].dataset.tab;selectTab(tabs[next].dataset.tab,true);};
    }
    addEventListener('hashchange',()=>selectTab(location.hash.slice(1)));selectTab(location.hash.slice(1));
    const statusLines=[document.getElementById('wardrobe-status'),document.getElementById('shirts-status'),document.getElementById('tshirts-status'),document.getElementById('pants-status')];
    const wardrobeStatus={set textContent(text){for(const line of statusLines)line.textContent=text;}};
    async function loadWardrobe(){
      const [response,found]=await Promise.all([fetch('/api/catalog',{signal:AbortSignal.timeout(15000)}),fetch('/api/catalog/creations',{signal:AbortSignal.timeout(15000)}).catch(()=>null)]);
      if(!response.ok)throw Error('Accessories could not load.');const catalog=await response.json();
      const creations=found?.ok?(await found.json()).items||[]:[];
      const mine=creations.filter(i=>catalog.owned.includes(i.id));
      const owned=[...catalog.items.filter(i=>catalog.owned.includes(i.id)),...mine.filter(i=>i.kind==='accessory')];
      const ownedShirts=mine.filter(i=>i.kind==='shirt');
      const ownedTshirts=mine.filter(i=>i.kind==='tshirt');
      const ownedPants=mine.filter(i=>i.kind==='pants');
      document.getElementById('accessories-empty').hidden=owned.length>0;
      document.getElementById('shirts-empty').hidden=ownedShirts.length>0;
      document.getElementById('tshirts-empty').hidden=ownedTshirts.length>0;
      document.getElementById('pants-empty').hidden=ownedPants.length>0;
      let equipBusy=false,queryKey='';
      function makeCard(item){
        const card=document.createElement('article');card.className='accessory-card';const image=new Image(240,240);image.alt=item.name;
        const title=document.createElement('h3');title.textContent=item.name;const button=document.createElement('button');button.type='button';
        button.textContent=equipped.includes(item.id)?'Remove':'Equip';button.setAttribute('aria-pressed',String(equipped.includes(item.id)));button.setAttribute('aria-label',button.textContent+' '+item.name);
        button.onclick=async()=>{if(equipBusy)return;equipBusy=true;button.disabled=true;wardrobeStatus.textContent='Saving...';try{
          const response=await fetch('/api/avatar/equip',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({itemId:item.id,equipped:!equipped.includes(item.id)})});const result=await response.json();if(!response.ok)throw Error(result.error||'Could not save.');
          equipped=result.equipped;render();updatePreview();wardrobeStatus.textContent='Saved!';
        }catch(error){button.disabled=false;wardrobeStatus.textContent=error.message;}finally{equipBusy=false;}};
        card.append(image,title,button);queueCatalogPreview(image,item);return card;
      }
      const windows=[['owned-accessories',owned],['owned-shirts',ownedShirts],['owned-tshirts',ownedTshirts],['owned-pants',ownedPants]].map(([id,items])=>({items,view:cardWindow(document.getElementById(id),makeCard,{update:(card,item)=>{const button=card.querySelector('button'),on=equipped.includes(item.id);button.textContent=on?'Remove':'Equip';button.disabled=false;button.setAttribute('aria-pressed',String(on));button.setAttribute('aria-label',button.textContent+' '+item.name);}})}));
      function render(){const query=document.getElementById('wardrobe-query').value.trim().toLowerCase();for(const {items,view} of windows)view.set(items.filter(item=>item.name.toLowerCase().includes(query)),query!==queryKey);queryKey=query;}
      const search=debounce(render);document.getElementById('wardrobe-query').oninput=search;render();
      addEventListener('pagehide',()=>{search.cancel();for(const {view} of windows)view.dispose();},{once:true});
    }
    loadWardrobe().catch(error=>{wardrobeStatus.textContent=error.message;});

    document.getElementById('colors-form').addEventListener('submit',async event => {
      event.preventDefault();

      const fields = document.getElementById('color-fields');
      if (fields.disabled) return;

      fields.disabled = true;
      saveStatus.textContent = 'Saving...';

      try {
        const response = await fetch('/api/avatar',{
          method:'POST',
          headers:{'Content-Type':'application/json'},
          body:JSON.stringify({colors,face:selectedFace,...(materialEnabled ? {material:selectedMaterial} : {})}),
          signal:AbortSignal.timeout(15000)
        });

        if (response.status === 401) {
          location.replace('/login');
          return;
        }

        const result = await response.json();

        if (!response.ok || result.saved !== true) {
          throw new Error(result.error || 'Could not save. Please try again.');
        }

        saveStatus.textContent = 'Saved!';
      } catch (error) {
        saveStatus.textContent = error.message;
      } finally {
        fields.disabled = false;
      }
    });
  }
} catch (error) {
  status.textContent = error.message;
}

