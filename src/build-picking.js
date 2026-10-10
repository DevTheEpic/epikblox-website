import * as T from 'three';

// At exact cell boundaries the native heightfield ray can miss from float
// rounding. Walk only the crossed cells and test their two original triangles.
export function pickTerrainGrid(terrain,ray,far=10000){
  if(!terrain)return null;
  const {origin,cell,columns,rows,heights}=terrain,n=columns+1;
  let enter=0,leave=far;
  for(const [axis,start,end] of [['x',origin[0],origin[0]+columns*cell],['z',origin[1],origin[1]+rows*cell]]){
    const o=ray.origin[axis],d=ray.direction[axis];
    if(Math.abs(d)<1e-12){if(o<start||o>end)return null;continue;}
    const a=(start-o)/d,b=(end-o)/d;enter=Math.max(enter,Math.min(a,b));leave=Math.min(leave,Math.max(a,b));
  }
  if(enter>leave)return null;
  const p=ray.at(enter,new T.Vector3());
  let i=Math.max(0,Math.min(columns-1,Math.floor((p.x-origin[0])/cell))),j=Math.max(0,Math.min(rows-1,Math.floor((p.z-origin[1])/cell)));
  const sx=Math.sign(ray.direction.x),sz=Math.sign(ray.direction.z);
  let tx=sx?(origin[0]+(i+(sx>0?1:0))*cell-ray.origin.x)/ray.direction.x:Infinity;
  let tz=sz?(origin[1]+(j+(sz>0?1:0))*cell-ray.origin.z)/ray.direction.z:Infinity;
  const dx=sx?Math.abs(cell/ray.direction.x):Infinity,dz=sz?Math.abs(cell/ray.direction.z):Infinity;
  const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3(),d=new T.Vector3(),point=new T.Vector3();
  for(let step=0;step<columns+rows+3&&i>=0&&j>=0&&i<columns&&j<rows;step++){
    const x=origin[0]+i*cell,z=origin[1]+j*cell,k=j*n+i,end=Math.min(tx,tz,leave);
    a.set(x,heights[k],z);b.set(x+cell,heights[k+1],z);c.set(x,heights[k+n],z+cell);d.set(x+cell,heights[k+n+1],z+cell);
    let nearest=null;
    for(const vertices of [[a,c,b],[b,c,d]])if(ray.intersectTriangle(...vertices,true,point)){
      const distance=point.distanceTo(ray.origin);
      if(distance>=enter-1e-6&&distance<=end+1e-6&&(!nearest||distance<nearest.distance))nearest={point:point.clone(),distance,normal:T.Triangle.getNormal(...vertices,new T.Vector3())};
    }
    if(nearest)return nearest;
    if(end>=leave||!Number.isFinite(end))break;
    const crossX=tx<=tz,crossZ=tz<=tx;enter=end;
    if(crossX){i+=sx;tx+=dx;}if(crossZ){j+=sz;tz+=dz;}
  }
  return null;
}

// Reuse the physics spatial index instead of intersecting all map triangles.
export function pickBuildWorld(physics,ray,meshes,terrainObject,exclude=null,far=10000){
  const hit=physics.ray(ray.origin,ray.direction,far,null,collider=>{
    const data=collider.userData;
    return !!data?.map&&(exclude===null||data.terrain||physics.map.parts[data.part]?.id!==exclude);
  });
  if(terrainObject&&!hit?.collider.userData?.terrain){
    const terrainHit=pickTerrainGrid(physics.map.terrain,ray,hit?.timeOfImpact??far);
    if(terrainHit)return {object:terrainObject,...terrainHit};
  }
  if(!hit)return null;
  const data=hit.collider.userData,part=data.terrain?null:physics.map.parts[data.part];
  const object=part?meshes.get(part.id):terrainObject;if(!object)return null;
  return {object,point:ray.at(hit.timeOfImpact,new T.Vector3()),normal:new T.Vector3().copy(hit.normal),distance:hit.timeOfImpact};
}

export function latestPointerUpdate(update){
  let pending=null;
  return {push(event){pending=event;},flush(){const event=pending;pending=null;if(event)update(event);},cancel(){pending=null;}};
}
