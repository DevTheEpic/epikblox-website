import {cleanClothingImage} from '/clothing-template.js';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {createAvatarPreview} from '/avatar-preview.js?v=build-53';
import {prepareAccessoryModel} from '/accessory-anchors.js';
import {cleanAccessoryFit,DEFAULT_FIT} from '/accessory-fit.js';
import {inspectAccessoryFile} from '/accessory-file.js';
import {inspectSongFile} from '/songs.js';
const KINDS={accessories:{kind:'accessory',one:'Accessory',many:'Accessories',accept:'.glb',type:'model/gltf-binary',max:2097152,rules:'GLB, up to 2 MB and 25,000 triangles. Adjust the item here without changing your avatar.'},tshirts:{kind:'tshirt',one:'T-Shirt',many:'T-Shirts',accept:'.png',type:'image/png',max:524288,rules:'PNG up to 1024 × 1024 and 512 KB. Transparent areas show your skin.'},shirts:{kind:'shirt',one:'Shirt',many:'Shirts',accept:'.png',type:'image/png',max:524288,rules:'Use the classic 585 × 559 PNG template, up to 512 KB.'},pants:{kind:'pants',one:'Pants',many:'Pants',accept:'.png',type:'image/png',max:524288,rules:'Use the classic 585 × 559 PNG template, up to 512 KB.'},faces:{kind:'face',one:'Face',many:'Faces',accept:'.png,.webp',max:262144,rules:'Transparent PNG or WebP, up to 256 KB. A square image works best.'},songs:{kind:'song',one:'Song',many:'Songs',accept:'.mp3',type:'audio/mpeg',max:10485760,rules:'MP3 up to 10 MB. Published songs appear in the boombox song list.'}};
const cfg=KINDS[new URLSearchParams(location.search).get('c')]||KINDS.accessories,$=id=>document.getElementById(id);
const status=(text,error=false)=>{$('create-status').textContent=text;$('create-status').className=error?'error':'';};
const el=(tag,props={},...children)=>{const node=Object.assign(document.createElement(tag),props);node.append(...children);return node;};
let uploadFile=null;
let items=[],editing=null,source=null,previewTask,texture=null,fileRevision=0,validFile=false;
const fitInputs={};
for(const [name,label,min,max,step] of [['position','Position (studs)',-4,4,.05],['rotation','Rotation (degrees)',-180,180,5],['scale','Scale',.1,4,.05]]){
 const group=el('div',{className:'fit-group'},el('strong',{textContent:label}));fitInputs[name]=[];
 for(const [i,axis] of ['X','Y','Z'].entries()){const input=el('input',{type:'number',min,max,step,value:DEFAULT_FIT[name][i],ariaLabel:`${label} ${axis}`});input.oninput=updateDraft;fitInputs[name].push(input);group.append(el('label',{},axis,input));}$('fit-inputs').append(group);
}
const readFit=()=>cleanAccessoryFit(Object.fromEntries(Object.entries(fitInputs).map(([key,inputs])=>[key,inputs.map(input=>Number(input.value))])));
function writeFit(value){const fit=cleanAccessoryFit(value)||DEFAULT_FIT;for(const [key,inputs] of Object.entries(fitInputs))inputs.forEach((input,i)=>input.value=fit[key][i]);}
function getPreview(){return previewTask ||= createAvatarPreview($('create-preview'),{autoRotate:false}).then(async view=>{await view.setAppearance({},true);view.frame('full');return view;}).catch(error=>{previewTask=null;throw error;});}
async function updateDraft(){try{const fit=readFit();if(!fit)return;if(source)(await getPreview()).setDraftAccessory(source,{id:'draft',attach:$('create-attach').value,fit});}catch(error){status('Preview: '+error.message,true);}}
$('create-attach').onchange=updateDraft;$('reset-fit').onclick=()=>{writeFit();updateDraft();};
for(const link of document.querySelectorAll('[data-kind]'))if(link.dataset.kind===cfg.kind)link.setAttribute('aria-current','page');
$('create-title').textContent='Create '+cfg.one;$('create-rules').textContent=cfg.rules;$('create-file-label').textContent='Choose '+cfg.accept+' file';$('create-file').accept=cfg.accept;$('create-name').maxLength=cfg.kind==='face'?24:cfg.kind==='song'?40:50;
$('create-template').hidden=!['shirt','pants'].includes(cfg.kind);$('create-fitting').hidden=cfg.kind!=='accessory';$('create-list-title').textContent='My '+cfg.many;
if(cfg.kind==='face'){$('create-preview').hidden=true;$('image-preview').hidden=false;}
if(cfg.kind==='song'){$('create-preview').hidden=true;$('song-preview').hidden=false;$('create-artist-wrap').hidden=false;}
function renderList(){const query=$('creation-search').value.trim().toLowerCase();const found=items.filter(item=>item.name.toLowerCase().includes(query));$('create-list').replaceChildren(...found.map(row));$('create-empty').hidden=found.length>0;$('create-empty').textContent=query?'No matching creations.':'You have no '+cfg.many.toLowerCase()+' yet.';}
function row(item){
 const actions=el('div',{className:'create-item-actions'});
 if(item.kind==='accessory'){const edit=el('button',{type:'button',textContent:'Edit fit'});edit.onclick=()=>editItem(item);actions.append(edit);}
 const remove=el('button',{type:'button',textContent:'Delete'});remove.onclick=async()=>{if(!confirm(`Delete “${item.name}”? This cannot be undone.`))return;remove.disabled=true;try{const response=await fetch(item.kind==='face'?`/api/create/faces/${encodeURIComponent(item.id)}`:item.kind==='song'?`/api/create/songs/${item.id}`:`/api/create/items/${item.id}`,{method:'DELETE'});if(!response.ok)throw Error('Could not delete this item.');items=items.filter(i=>i.id!==item.id);if(editing?.id===item.id)cancelEdit();renderList();status('Deleted '+item.name+'.');}catch(error){status(error.message,true);remove.disabled=false;}};actions.append(remove);
 return el('li',{className:'create-item'},el('div',{className:'create-info'},el('strong',{textContent:item.name}),el('small',{textContent:`${new Date(item.createdAt).toLocaleDateString()}${item.attach?' · '+item.attach:''}${item.artist?' · '+item.artist:''}${item.removed?' · Removed by moderators':''}`})),actions);
}
async function editItem(item){editing=item;fileRevision++;source=null;validFile=false;$('create-file').value='';$('create-file').disabled=true;$('create-name').value=item.name;$('create-attach').value=item.attach;writeFit(item.fit);$('create-upload').textContent='Save changes';$('cancel-edit').hidden=false;status('Loading accessory…');$('create-form').scrollIntoView({behavior:'smooth',block:'start'});try{const loaded=await new GLTFLoader().loadAsync(`/api/create/items/${item.id}/file`);if(editing?.id!==item.id)return;source=prepareAccessoryModel(loaded.scene);await updateDraft();status('Adjust the fit, then save.');}catch(error){status(error.message,true);}}
function cancelEdit(){uploadFile=null;editing=null;source=null;fileRevision++;validFile=false;$('create-file').disabled=false;$('create-file').value='';$('create-name').value='';$('create-artist').value='';const clip=$('song-preview');if(clip.dataset.url){URL.revokeObjectURL(clip.dataset.url);delete clip.dataset.url;}clip.removeAttribute('src');clip.load();$('create-upload').textContent='Upload';$('cancel-edit').hidden=true;writeFit();previewTask?.then(view=>view.setDraftAccessory(null,{}));status('');}
$('cancel-edit').onclick=cancelEdit;$('creation-search').oninput=renderList;
$('create-file').onchange=async()=>{
 const file=$('create-file').files[0],revision=++fileRevision;uploadFile=file;source=null;validFile=false;$('create-file-stats').textContent='';if(!file)return;
 try{
  if(!cfg.accept.split(',').some(extension=>file.name.toLowerCase().endsWith(extension))||file.size>cfg.max)throw Error(cfg.rules);
  if(!$('create-name').value)$('create-name').value=file.name.replace(/\.[^.]+$/,'').slice(0,$('create-name').maxLength);
  const bytes=await file.arrayBuffer();if(revision!==fileRevision)return;
  if(cfg.kind==='accessory'){const stats=inspectAccessoryFile(new Uint8Array(bytes));$('create-file-stats').textContent=`${Math.ceil(file.size/1024)} KB · ${stats.triangles.toLocaleString()} triangles · ${stats.meshes} mesh sections`;const loaded=await new GLTFLoader().parseAsync(bytes,'');if(revision!==fileRevision)return;source=prepareAccessoryModel(loaded.scene);validFile=true;await updateDraft();}
  else if(cfg.kind==='song'){const problem=inspectSongFile(new Uint8Array(bytes));if(problem)throw Error(problem);if(revision!==fileRevision)return;const clip=$('song-preview');if(clip.dataset.url)URL.revokeObjectURL(clip.dataset.url);clip.dataset.url=URL.createObjectURL(file);clip.src=clip.dataset.url;validFile=true;$('create-file-stats').textContent=`${(file.size/1048576).toFixed(2)} MB`;}
  else {const url=URL.createObjectURL(file);try{const img=new Image();img.src=url;await img.decode();if(revision!==fileRevision)return;if(cfg.kind!=='face'&&(img.width>1024||img.height>1024||(['shirt','pants'].includes(cfg.kind)&&(img.width!==585||img.height!==559))))throw Error(cfg.rules);if(cfg.kind==='face'){$('image-preview').src=img.src;await $('image-preview').decode();}else{texture?.dispose();const cleaned=await cleanClothingImage(img);if(revision!==fileRevision)return;const cleanedFile=cleaned!==img?await new Promise(resolve=>cleaned.toBlob(resolve,'image/png')):file;if(revision!==fileRevision)return;uploadFile=cleanedFile;texture=new T.Texture(cleaned);texture.colorSpace=T.SRGBColorSpace;texture.generateMipmaps=false;texture.minFilter=T.LinearFilter;texture.magFilter=T.LinearFilter;texture.needsUpdate=true;(await getPreview()).setDraftClothing(texture,cfg.kind);}validFile=true;$('create-file-stats').textContent=`${img.width} × ${img.height} · ${Math.ceil(file.size/1024)} KB`;}finally{URL.revokeObjectURL(url);}}
  status('Ready to upload.');
 }catch(error){status(error.message,true);}
};
$('create-form').onsubmit=async event=>{
 event.preventDefault();const file=$('create-file').files[0],name=$('create-name').value.trim(),fit=readFit();
 if(!name)return status('Enter a name.',true);if(!editing&&(!file||!validFile))return status('Choose a valid file and wait for its preview.',true);if(cfg.kind==='accessory'&&!fit)return status('Check the fit values.',true);
 $('create-upload').disabled=true;status(editing?'Saving…':'Uploading…');
 try{const params=new URLSearchParams({kind:cfg.kind,name});if(cfg.kind==='song')params.set('artist',$('create-artist').value.trim());if(cfg.kind==='accessory'){params.set('attach',$('create-attach').value);params.set('fit',JSON.stringify(fit));}
 const response=await fetch(editing?`/api/create/items/${editing.id}`:`/api/create/items?${params}`,editing?{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,attach:$('create-attach').value,fit})}:{method:'POST',headers:{'Content-Type':cfg.type||file.type},body:uploadFile||file});const result=await response.json();if(!response.ok)throw Error(result.error||'Could not save.');items=[result.item,...items.filter(item=>item.id!==result.item.id)];cancelEdit();renderList();status('Saved '+result.item.name+'.');
 }catch(error){status(error.message,true);}finally{$('create-upload').disabled=false;}
};
try{const response=await fetch('/api/create/items?kind='+cfg.kind);if(!response.ok){const failure=await response.json().catch(()=>({}));throw Error(failure.error||'Could not load your creations.');}items=(await response.json()).items||[];renderList();}catch(error){status(error.message,true);}
