import {catalogItem} from '/catalog-items.js';
import {loadCreationInfos} from '/creations.js';
import {queueCatalogPreview} from '/avatars.js?v=build-59';
export async function renderEquippedItems(list,ids=[],face='Smile'){
 const selected=[...new Set(ids)].slice(0,16);list.replaceChildren();
 const entries=new Map();
 for(const id of selected){const li=document.createElement('li'),name=document.createElement('span');name.textContent=catalogItem(id)?.name||'Loading item…';li.append(name);list.append(li);entries.set(id,{li,name});}
 const faceRow=document.createElement('li');faceRow.textContent='Face: '+(face||'Smile');list.append(faceRow);
 const created=await loadCreationInfos(selected),byId=new Map(created.map(item=>[item.id||item._id,item]));
 for(const [id,{li,name}]of entries){const item=catalogItem(id)||byId.get(id);if(!item){name.textContent='Equipped item unavailable';continue;}name.textContent=item.name;const image=new Image(48,48);image.alt='';li.prepend(image);queueCatalogPreview(image,{...item,id});}
}
