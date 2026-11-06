const STORAGE_KEY='epikblox.globalShadows';
const SHADOW_STRENGTH=.7;

export function createShadowPreference(storage=globalThis.localStorage){
 let enabled=true;
 try{enabled=storage?.getItem(STORAGE_KEY)!=='false';}catch{}
 return {get enabled(){return enabled;},set(value){enabled=value===true;try{storage?.setItem(STORAGE_KEY,String(enabled));}catch{}}};
}

export function mountShadowSetting(doc,preference){
 if(!doc?.defaultView?.MutationObserver)return ()=>{};
 function mount(){
  const dialog=doc.getElementById('classic-menu-dialog');
  if(dialog?.dataset.page!=='settings'||dialog.querySelector('#classic-global-shadows'))return;
  const quality=dialog.querySelector('.menu-quality');if(!quality)return;
  const row=doc.createElement('div'),label=doc.createElement('label'),select=doc.createElement('select');
  row.className='menu-global-shadows';
  Object.assign(row.style,{display:'grid',gridTemplateColumns:'1fr auto',alignItems:'center',gap:'12px',margin:'8px 0'});
  label.textContent='Global Shadows';label.htmlFor='classic-global-shadows';
  select.id=label.htmlFor;
  for(const [value,text] of [['true','On'],['false','Off']]){const option=doc.createElement('option');option.value=value;option.textContent=text;select.append(option);}
  select.value=String(preference.enabled);select.addEventListener('change',()=>preference.set(select.value==='true'));
  row.append(label,select);quality.after(row);
 }
 // The menu is rebuilt when switching pages. Observe only menu changes after
 // its initial creation; do not inspect the game world or canvas each frame.
 let menuObserver;
 const attach=()=>{
  const dialog=doc.getElementById('classic-menu-dialog');if(!dialog)return false;
  menuObserver=new doc.defaultView.MutationObserver(mount);
  menuObserver.observe(dialog,{childList:true});mount();return true;
 };
 let creationObserver;
 if(!attach()){
  creationObserver=new doc.defaultView.MutationObserver(()=>{if(attach())creationObserver.disconnect();});
  creationObserver.observe(doc.body,{childList:true,subtree:true});
 }
 return ()=>{creationObserver?.disconnect();menuObserver?.disconnect();};
}

export function installCharacterShadows(scene,character,{storage,document:doc=globalThis.document}={}){
 // Native lit materials already apply shadow visibility to direct light.
 // Leave their shaders and authored cast/receive flags intact so ambient,
 // textures, world geometry, avatars and late accessories all work normally.
 let preference;
 try{preference=createShadowPreference(storage);}catch{preference=createShadowPreference(null);}
 const watched=new WeakSet();
 function watch(object){
  if(object.isLight&&object.shadow)object.shadow.intensity=SHADOW_STRENGTH;
  if(!watched.has(object)){
   watched.add(object);object.addEventListener('childadded',event=>watch(event.child));
  }
  for(const child of object.children)watch(child);
 }
 watch(scene);
 const before=scene.onBeforeRender;
 scene.onBeforeRender=function(renderer,...args){
  before?.call(this,renderer,...args);
  if(renderer.shadowMap.enabled!==preference.enabled){
   renderer.shadowMap.enabled=preference.enabled;renderer.shadowMap.needsUpdate=true;
   scene.traverse(object=>{
    for(const material of Array.isArray(object.material)?object.material:[object.material])if(material)material.needsUpdate=true;
   });
  }
 };
 const unmount=mountShadowSetting(doc,preference);
 return {preference,destroy(){unmount();if(scene.onBeforeRender!==before)scene.onBeforeRender=before;}};
}
