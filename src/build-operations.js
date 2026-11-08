import {cleanBuildPart,cleanBuildWorld} from './build-model.js';
import {cleanTerrainSpec} from '../epikblox-blank/public/procedural-terrain.js';

const same=(a,b)=>JSON.stringify(a??null)===JSON.stringify(b??null);
export function buildChanges(before,after){
  before=cleanBuildWorld(before);after=cleanBuildWorld(after);
  const a=new Map(before.parts.map(p=>[p.id,p])),b=new Map(after.parts.map(p=>[p.id,p]));
  const changes=[...new Set([...a.keys(),...b.keys()])].filter(id=>!same(a.get(id),b.get(id))).map(id=>({id,before:a.get(id)||null,after:b.get(id)||null}));
  if(!same(before.terrain,after.terrain))changes.push({id:'$terrain',before:before.terrain||null,after:after.terrain||null});
  for(const key of ['scripts','models','sounds','starterTools','lighting']){
    const fallback=(key==='lighting'||key==='starterTools')?null:[];
    if(!same(before[key],after[key]))changes.push({id:'$'+key,before:before[key]??fallback,after:after[key]??fallback});
  }
  if(!same(before.spawn,after.spawn)){
    const marker=changes.findIndex(change=>change.id==='spawn');
    if(marker>=0 && changes[marker].before && changes[marker].after && same({...changes[marker].before,p:changes[marker].after.p},changes[marker].after))changes.splice(marker,1);
    changes.push({id:'$spawn',before:before.spawn,after:after.spawn});
  }
  return changes;
}
export function applyBuildChanges(value,edits){
  const world=cleanBuildWorld(value);
  if(!Array.isArray(edits)||!edits.length||edits.length>1506)throw Error('Invalid brick changes.');
  const parts=new Map(world.parts.map(p=>[p.id,p])),seen=new Set();
  for(const edit of edits){
    if(!edit||typeof edit.id!=='string'||seen.has(edit.id)||edit.id==='spawn')throw Error('That brick cannot be edited.');
    seen.add(edit.id);
    if(['$scripts','$spawn','$models','$sounds','$starterTools','$lighting'].includes(edit.id)){
      const key=edit.id.slice(1), fallback=(key==='lighting'||key==='starterTools')?null:[];
      const current=world[key]??fallback,before=edit.before??fallback;
      if(!same(current,before)){
        const error=Error('Another editor changed '+key+'. Reload the place before editing it.');error.code='BRICK_CONFLICT';throw error;
      }
      const after=edit.after??fallback;
      if(key!=='lighting' && !(key==='starterTools'&&after===null) && !Array.isArray(after))throw Error('Invalid '+key+' edit.');
      if((key==='lighting'||key==='starterTools') && after===null)delete world[key];else world[key]=after;
      if(key==='spawn'){
        const marker=parts.get('spawn');
        if(marker)parts.set('spawn',{...marker,p:[edit.after[0],edit.after[1]-marker.s[1]/2-.05,edit.after[2]]});
      }
      continue;
    }
    if(edit.id==='$terrain'){
      const before=cleanTerrainSpec(edit.before),after=cleanTerrainSpec(edit.after);
      if(!same(world.terrain,before)){const error=Error('Another editor changed the terrain. Their map was kept.');error.code='BRICK_CONFLICT';throw error;}
      if(after)world.terrain=after;else delete world.terrain;
      continue;
    }
    const normalize=part=>{
      if(part===null)return null;
      if(!part||part.id!==edit.id)throw Error('Invalid brick change.');
      return cleanBuildPart(part);
    };
    const before=normalize(edit.before),after=normalize(edit.after);
    if(!same(parts.get(edit.id),before)){
      const error=Error('Another editor changed this brick. Their change was kept.');error.code='BRICK_CONFLICT';throw error;
    }
    if(after)parts.set(edit.id,after);else parts.delete(edit.id);
  }
  return cleanBuildWorld({...world,parts:[...parts.values()]});
}
export const reverseBuildChanges=edits=>edits.map(({id,before,after})=>({id,before:after,after:before}));
