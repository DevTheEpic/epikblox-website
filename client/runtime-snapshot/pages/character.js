/* Epik R15 85 */
import {cardWindow,debounce} from '/card-window.js';
import {createAvatarPreview,LOCK_ICON} from "/avatar-mode75.js?v=93";
import {materialChoices,canChooseMaterial,materialFor} from '/avatar-materials.js?v=build-59';
import {requireUser} from '/site.js?v=build-59';
import {palette,defaults,queueCatalogPreview} from '/avatars.js?v=build-59';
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
    const updatePreview=()=>previewReady.then(view=>view.setAppearance({colors,username:user.username,playerId:user.playerId,material:selectedMaterial,equipped,face:selectedFace})).catch(error=>console.warn(error.message));
    const lock=document.getElementById('avatar-lock');lock.innerHTML=LOCK_ICON;
    lock.onclick=()=>{const locked=lock.getAttribute('aria-pressed')!=='true';lock.setAttribute('aria-pressed',String(locked));lock.setAttribute('aria-label',locked?'Unlock automatic rotation':'Lock automatic rotation');lock.title=lock.getAttribute('aria-label');previewReady.then(view=>view.setLocked(locked)).catch(()=>{});};
    addEventListener('pagehide',()=>livePreview?.dispose(),{once:true});
    const saveStatus = document.getElementById('save-status');
    const colorParts=[...document.querySelectorAll('[data-color-part]')];
    const refreshMannequin=()=>{for(const button of colorParts)button.style.backgroundColor=colors[button.dataset.colorPart];};
    refreshMannequin();
    const picker=document.getElementById('color-picker');
    if(picker){
      let activePart='head';
      const options=document.getElementById('color-options');
      for(const [name,value] of Object.entries(palette)){
        const button=document.createElement('button');button.type='button';button.className='ColorPickerItem';button.title=name;button.setAttribute('aria-label',name);button.dataset.color=value;button.style.backgroundColor=value;
        button.onclick=()=>{const select=document.querySelector('select[name="'+activePart+'"]');select.value=value;select.dispatchEvent(new Event('change',{bubbles:true}));for(const swatch of options.children)swatch.setAttribute('aria-pressed',String(swatch===button));};options.append(button);
      }
      for(const button of colorParts)button.onclick=()=>{activePart=button.dataset.colorPart;document.getElementById('color-picker-title').textContent=button.getAttribute('aria-label');for(const swatch of options.children)swatch.setAttribute('aria-pressed',String(swatch.dataset.color===colors[activePart]));picker.showModal();};
    }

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
        refreshMannequin();
        updatePreview();
      });

      label.append(select);
      (part==='face'&&document.getElementById('face-controls')||document.getElementById('colors')).append(label);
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

    const packageTab=document.createElement('button');packageTab.type='button';packageTab.dataset.tab='packages';packageTab.id='tab-packages';packageTab.setAttribute('role','tab');packageTab.setAttribute('aria-controls','panel-packages');packageTab.textContent='Packages';document.querySelector('[data-tab="pants"]').parentElement.append(packageTab);
    const packagePanel=document.createElement('section');packagePanel.id='panel-packages';packagePanel.hidden=true;packagePanel.setAttribute('role','tabpanel');packagePanel.setAttribute('aria-labelledby','tab-packages');packagePanel.innerHTML='<h2>Character Packages</h2><p id="packages-status" role="status"></p><div id="owned-packages" class="accessory-grid"></div><p id="packages-empty">You do not own any character packages yet. <a href="/catalog?c=17">Browse packages</a></p>';document.getElementById('panel-pants').after(packagePanel);
    const tabs=[...document.querySelectorAll('[data-tab]')];
    function selectTab(id,focus=false){
      if(!tabs.some(t=>t.dataset.tab===id))id=document.getElementById('character-content').dataset.defaultTab||'body';
      for(const tab of tabs){const active=tab.dataset.tab===id;tab.setAttribute('aria-selected',String(active));tab.tabIndex=active?0:-1;document.getElementById('panel-'+tab.dataset.tab).hidden=!active;if(active&&focus)tab.focus();}
    }
    for(const [i,tab] of tabs.entries()){
      tab.onclick=()=>{location.hash=tab.dataset.tab;selectTab(tab.dataset.tab);};
      tab.onkeydown=event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(i+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;location.hash=tabs[next].dataset.tab;selectTab(tabs[next].dataset.tab,true);};
    }
    addEventListener('hashchange',()=>selectTab(location.hash.slice(1)));selectTab(location.hash.slice(1));
    const statusLines=['wardrobe-status','shirts-status','tshirts-status','pants-status','packages-status','wearing-status'].map(id=>document.getElementById(id)).filter(Boolean);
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
      const ownedPackages=mine.filter(i=>i.kind==='package');document.getElementById('packages-empty').hidden=ownedPackages.length>0;
      document.getElementById('accessories-empty').hidden=owned.length>0;
      document.getElementById('shirts-empty').hidden=ownedShirts.length>0;
      document.getElementById('tshirts-empty').hidden=ownedTshirts.length>0;
      document.getElementById('pants-empty').hidden=ownedPants.length>0;
      let equipBusy=false,queryKey='';
      const itemTemplate=document.getElementById('avatar-item-template');
      function makeCard(item){
        const card=itemTemplate?itemTemplate.content.firstElementChild.cloneNode(true):document.createElement('article');
        if(!itemTemplate)card.className='accessory-card';
        const image=itemTemplate?card.querySelector('img'):new Image(240,240);image.alt=item.name;
        const title=itemTemplate?card.querySelector('.AssetName a'):document.createElement('h3');title.textContent=item.name;
        const button=itemTemplate?card.querySelector('button'):document.createElement('button');button.type='button';
        if(itemTemplate){const url='/catalog?c='+({tshirt:'2',shirt:'11',pants:'12',package:'17'}[item.kind]||'8');for(const link of card.querySelectorAll('a'))link.href=url;card.querySelector('.Detail').textContent=({tshirt:'T-Shirt',shirt:'Shirt',pants:'Pants',package:'Package'}[item.kind]||'Accessory');}
        button.textContent=equipped.includes(item.id)?'Remove':'Equip';button.setAttribute('aria-pressed',String(equipped.includes(item.id)));button.setAttribute('aria-label',button.textContent+' '+item.name);
        button.onclick=async()=>{if(equipBusy)return;equipBusy=true;button.disabled=true;wardrobeStatus.textContent='Saving...';try{
          const response=await fetch('/api/avatar/equip',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({itemId:item.id,equipped:!equipped.includes(item.id)}),signal:AbortSignal.timeout(15000)});const result=await response.json();if(!response.ok||!Array.isArray(result.equipped))throw Error(result.error||'Could not save.');
          equipped=result.equipped;render();updatePreview();wardrobeStatus.textContent='Saved!';
        }catch(error){button.disabled=false;wardrobeStatus.textContent=error.message;}finally{equipBusy=false;}};
        if(!itemTemplate)card.append(image,title,button);queueCatalogPreview(image,item);return card;
      }
      const cardOptions={update:(card,item)=>{const button=card.querySelector('button'),on=equipped.includes(item.id);button.textContent=on?'Remove':'Equip';button.disabled=false;button.setAttribute('aria-pressed',String(on));button.setAttribute('aria-label',button.textContent+' '+item.name);}};
      const windows=[['owned-accessories',owned],['owned-shirts',ownedShirts],['owned-tshirts',ownedTshirts],['owned-pants',ownedPants],['owned-packages',ownedPackages]].map(([id,items])=>({items,view:cardWindow(document.getElementById(id),makeCard,cardOptions)}));
      const wearingHost=document.getElementById('wearing-items');
      const wearingWindow=wearingHost?cardWindow(wearingHost,makeCard,cardOptions):null;
      const allItems=new Map([...catalog.items,...creations].map(item=>[item.id,item]));
      function render(){
        const query=document.getElementById('wardrobe-query').value.trim().toLowerCase();
        for(const {items,view} of windows)view.set(items.filter(item=>item.name.toLowerCase().includes(query)),query!==queryKey);
        queryKey=query;
        if(wearingWindow){wearingWindow.set(equipped.map(id=>allItems.get(id)||{id,name:'Item '+id,kind:'accessory'}));document.getElementById('wearing-empty').hidden=equipped.length>0;}
      }
      const search=debounce(render);document.getElementById('wardrobe-query').oninput=search;render();
      if(!found?.ok)wardrobeStatus.textContent='Some created items could not load. Reload to retry.';
      addEventListener('pagehide',()=>{search.cancel();for(const {view} of windows)view.dispose();wearingWindow?.dispose();},{once:true});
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
