const R6={head:'Neck',torso:'TorsoJoint',rightarm:'RightShoulder',leftarm:'LeftShoulder',rightleg:'RightHip',leftleg:'LeftHip'};
// Rendering combines limbs for a small draw-call count. Physics still needs
// the fifteen original rigid parts, split by their skin-weighted frame bone.
export function deathParts(actor){
 if(actor.rigType!=='R15')return {entries:Object.entries(R6).filter(([name])=>actor.parts[name]).map(([name,bone])=>[name,bone,actor.parts[name],actor.parts[name]]),dispose(){}};
 const entries=[],temporary=[];
 try{
  for(const source of Object.values(actor.parts)){
   if(!source?.isSkinnedMesh)continue;
   const g=source.geometry,skin=g.attributes.skinIndex,weight=g.attributes.skinWeight,index=g.index,groups=new Map();
   if(!skin||!weight)throw Error('R15 breakup requires skin weights');
   const count=index?.count??g.attributes.position.count;
   for(let i=0;i<count;i+=3){const ids=[0,1,2].map(j=>index?index.getX(i+j):i+j),bone=skin.getX(ids[0]);
    if(ids.some(id=>skin.getX(id)!==bone||Math.abs(weight.getX(id)-1)>.0001))throw Error('R15 body triangle crosses rigid parts');
    if(!groups.has(bone))groups.set(bone,[]);groups.get(bone).push(...ids);
   }
   for(const [bone,ids]of groups){
    const frame=source.skeleton.bones[bone]?.name;if(!frame?.endsWith('Frame'))throw Error('R15 part frame missing');
    const unique=[...new Set(ids)],lookup=new Map(unique.map((id,i)=>[id,i])),geometry=g.clone();temporary.push(geometry);
    for(const [name,attribute]of Object.entries(g.attributes)){
     if(attribute.isInterleavedBufferAttribute)throw Error('Unexpected interleaved R15 geometry');
     const copy=attribute.clone(),values=new attribute.array.constructor(unique.length*attribute.itemSize);
     unique.forEach((id,i)=>values.set(attribute.array.subarray(id*attribute.itemSize,(id+1)*attribute.itemSize),i*attribute.itemSize));
     copy.array=values;copy.count=unique.length;geometry.setAttribute(name,copy);
    }
    geometry.setIndex(ids.map(id=>lookup.get(id)));geometry.clearGroups();geometry.computeBoundingBox();geometry.computeBoundingSphere();
    const mesh=source.clone(false);mesh.geometry=geometry;mesh.matrixWorld.copy(source.matrixWorld);
    const name=frame.slice(0,-5);mesh.name=name;entries.push([name,frame,mesh,source]);
   }
  }
  if(entries.length!==15)throw Error('R15 breakup expected fifteen parts');
  return {entries,dispose(){for(const g of temporary.splice(0))g.dispose();}};
 }catch(error){for(const g of temporary)g.dispose();throw error;}
}
