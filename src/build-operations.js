import {cleanBuildWorld} from './build-model.js';

const same=(a,b)=>JSON.stringify(a??null)===JSON.stringify(b??null);
export function buildChanges(before,after){
  const a=new Map(before.parts.map(p=>[p.id,p])),b=new Map(after.parts.map(p=>[p.id,p]));
  return [...new Set([...a.keys(),...b.keys()])].filter(id=>!same(a.get(id),b.get(id))).map(id=>({id,before:a.get(id)||null,after:b.get(id)||null}));
}
export function applyBuildChanges(value,edits){
  const world=cleanBuildWorld(value);
  if(!Array.isArray(edits)||!edits.length||edits.length>1500)throw Error('Invalid brick changes.');
  const parts=new Map(world.parts.map(p=>[p.id,p])),seen=new Set();
  for(const edit of edits){
    if(!edit||typeof edit.id!=='string'||seen.has(edit.id)||edit.id==='baseplate'||edit.id==='spawn')throw Error('That brick cannot be edited.');
    seen.add(edit.id);
    const normalize=part=>{
      if(part===null)return null;
      if(!part||part.id!==edit.id)throw Error('Invalid brick change.');
      return cleanBuildWorld({version:1,spawn:world.spawn,parts:[part]}).parts[0];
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
