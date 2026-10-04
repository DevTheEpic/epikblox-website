import {materialChoices,canChooseMaterial,materialFor} from '/avatar-materials.js?v=1';
import {requireUser} from '/site.js';
import {palette,defaults,paintAvatar,paintCatalogAccessory} from '/avatars.js';
import {isFaceId} from '/faces.js';

const status = document.getElementById('status');

try {
  const user = await requireUser();

  if (user) {
    const colors = {...defaults};
    let selectedFace=isFaceId(user.data?.face)?user.data.face:'Smile';
    let customFaces=[];
    try{
      const response=await fetch('/api/faces');
      if(response.ok)customFaces=(await response.json()).faces||[];
    }catch{}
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
        if(select.value!==selectedFace){selectedFace='Smile';select.value='Smile';}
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
        paintAvatar(avatar,colors,user.username,selectedMaterial,equipped,selectedFace);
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
        paintAvatar(avatar,colors,user.username,selectedMaterial,equipped,selectedFace);
      });
      label.append(select);
      document.getElementById('colors').append(label);
    }

    document.getElementById('character-content').hidden = false;
    status.hidden = true;
    paintAvatar(avatar,colors,user.username,selectedMaterial,equipped,selectedFace);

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
    const statusLines=[document.getElementById('wardrobe-status'),document.getElementById('shirts-status'),document.getElementById('pants-status')];
    const wardrobeStatus={set textContent(text){for(const line of statusLines)line.textContent=text;}};
    async function loadWardrobe(){
      const response=await fetch('/api/catalog');if(!response.ok)throw Error('Accessories could not load.');const catalog=await response.json();
      let creations=[];
      try{const found=await fetch('/api/catalog/creations');if(found.ok)creations=(await found.json()).items||[];}catch{}
      const mine=creations.filter(i=>catalog.owned.includes(i.id));
      const owned=[...catalog.items.filter(i=>catalog.owned.includes(i.id)),...mine.filter(i=>i.kind==='accessory')];
      const ownedShirts=mine.filter(i=>i.kind==='shirt'||i.kind==='tshirt');
      const ownedPants=mine.filter(i=>i.kind==='pants');
      document.getElementById('accessories-empty').hidden=owned.length>0;
      document.getElementById('shirts-empty').hidden=ownedShirts.length>0;
      document.getElementById('pants-empty').hidden=ownedPants.length>0;
      function render(){for(const [id,list] of [['owned-accessories',owned],['owned-shirts',ownedShirts],['owned-pants',ownedPants]])document.getElementById(id).replaceChildren(...list.map(item=>{
        const card=document.createElement('article');card.className='accessory-card';const image=new Image(240,240);image.alt=item.name;
        const title=document.createElement('h3');title.textContent=item.name;const button=document.createElement('button');button.type='button';
        button.textContent=equipped.includes(item.id)?'Remove':'Equip';button.setAttribute('aria-pressed',String(equipped.includes(item.id)));button.setAttribute('aria-label',button.textContent+' '+item.name);
        button.onclick=async()=>{button.disabled=true;wardrobeStatus.textContent='Saving...';try{
          const response=await fetch('/api/avatar/equip',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({itemId:item.id,equipped:!equipped.includes(item.id)})});const result=await response.json();if(!response.ok)throw Error(result.error||'Could not save.');
          equipped=result.equipped;render();paintAvatar(avatar,colors,user.username,selectedMaterial,equipped,selectedFace);wardrobeStatus.textContent='Saved!';
        }catch(error){button.disabled=false;wardrobeStatus.textContent=error.message;}};
        card.append(image,title,button);if(['tshirt','shirt','pants'].includes(item.kind))image.src='/api/catalog/creations/'+item.id+'/image';else paintCatalogAccessory(image,item.id);return card;
      }));}render();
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

