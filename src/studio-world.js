// Scene features introduced after Studio format 2. Positions are world-space.
export const soundAssets = ['tick','boing','bass','impact'];
const idPattern=/^[a-zA-Z0-9_-]{1,64}$/;
export function minimumStudioFormat(world) {
  return world.models?.length || world.sounds?.length || world.lighting ||
    world.parts.some(p=>p.parent || p.anchored===false || p.solid===false || (p.alpha??1)!==1) ? 3 : 2;
}
export function partProperties(part) {
  const fields={};
  for(const key of ['anchored','solid']) {
    if(part[key]===undefined)continue;
    if(typeof part[key]!=='boolean')throw Error('Invalid '+key+' value.');
    if(!part[key])fields[key]=false;
  }
  if(part.alpha!==undefined){
    if(!Number.isFinite(part.alpha)||part.alpha<0||part.alpha>1)throw Error('Opacity must be between 0 and 1.');
    if(part.alpha!==1)fields.alpha=part.alpha;
  }
  if(part.parent!==undefined){
    if(typeof part.parent!=='string'||!idPattern.test(part.parent))throw Error('Invalid parent model ID.');
    fields.parent=part.parent;
  }
  if((part.id==='baseplate'||part.id==='spawn') && Object.keys(fields).length)throw Error('The baseplate and spawn marker are locked.');
  return fields;
}
export function sceneProperties(value,parts,scripts) {
  const ids=new Set([...parts,...scripts].map(i=>i.id));
  function object(item){
    if(!item||typeof item.id!=='string'||!idPattern.test(item.id)||ids.has(item.id))throw Error('Invalid or duplicate object ID.');
    ids.add(item.id);
    if(typeof item.name!=='string'||!item.name.trim()||item.name.trim().length>60)throw Error('Use an object name between 1 and 60 characters.');
    const name=item.name.trim().toWellFormed();
    if(item.parent!==undefined && (typeof item.parent!=='string'||!idPattern.test(item.parent)))throw Error('Invalid parent model ID.');
    return {id:item.id,name,...(item.parent?{parent:item.parent}:{})};
  }
  const list=(key,max)=>{
    if(value[key]===undefined)return [];
    if(!Array.isArray(value[key])||value[key].length>max)throw Error('Invalid '+key+' list (maximum '+max+').');
    return value[key];
  };
  const models=list('models',256).map(object);
  const sounds=list('sounds',8).map(item=>{
    const info=object(item);
    if(!soundAssets.includes(item.asset)||!Array.isArray(item.p)||item.p.length!==3||
       !item.p.every(n=>Number.isFinite(n)&&Math.abs(n)<=2048)||!Number.isFinite(item.volume)||
       item.volume<0||item.volume>1||!Number.isFinite(item.radius)||item.radius<1||item.radius>512||
       typeof item.enabled!=='boolean')throw Error('Invalid sound asset, position, volume, radius or enabled state.');
    return {...info,p:item.p.map(n=>+n.toFixed(4)),asset:item.asset,volume:item.volume,radius:item.radius,enabled:item.enabled};
  });
  const byId=new Map(models.map(m=>[m.id,m]));
  for(const item of [...models,...parts,...sounds]){
    let parent=item.parent;
    for(let depth=0;parent;depth++){
      if(depth>=32||parent===item.id)throw Error('Model hierarchy contains a cycle or exceeds 32 parents.');
      const model=byId.get(parent);
      if(!model)throw Error('Parent model does not exist.');
      parent=model.parent;
    }
  }
  let lighting;
  if(value.lighting!==undefined){
    if(!value.lighting || !Number.isFinite(value.lighting.hour)||value.lighting.hour<0||value.lighting.hour>=24)throw Error('Lighting hour must be in [0, 24).');
    lighting={hour:value.lighting.hour};
  }
  return {...(models.length?{models}:{}),...(sounds.length?{sounds}:{}),...(lighting?{lighting}:{})};
}
