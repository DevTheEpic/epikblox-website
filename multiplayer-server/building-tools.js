const colors=['#b4d2e4','#a4bd47','#c4281c','#f5cd30','#0d69ac','#e29b40','#6b327c'];
export const paintColor=()=>colors[Math.floor(Math.random()*colors.length)];
export function useBuildingTool(combat,player,data) {
  const slot=player.equipped,physics=combat.physics,parts=physics.parts;
  if(slot<7)return false;
  if(!Array.isArray(data.target)||data.target.length!==3||!data.target.every(Number.isFinite))return true;
  const feet=player.actor.body.translation(),origin={x:feet.x,y:feet.y+4,z:feet.z};
  const delta=data.target.map((v,i)=>v-[origin.x,origin.y,origin.z][i]),distance=Math.hypot(...delta);
  if(distance<.1||distance>60)return true;
  const dir={x:delta[0]/distance,y:delta[1]/distance,z:delta[2]/distance};
  const hit=physics.ray(origin,dir,distance+1,player.actor,c=>!!c.userData?.map&&!c.isSensor());
  if(!hit)return true;
  const target=[origin.x+dir.x*hit.timeOfImpact,origin.y+dir.y*hit.timeOfImpact,origin.z+dir.z*hit.timeOfImpact];
  const id=hit.collider.userData?.part,part=physics.map.parts[id];
  if(slot===7) {
    if(hit.normal.y<.6)return true;
    // The Lua wall is 12 x 4 studs, assembled from the default 4 x 1.2 x 2 brick.
    const horizontal=Math.abs(dir.x)>Math.abs(dir.z),color=paintColor();
    for(let row=0;row<4;row++)for(let col=0;col<3;col++) {
      const offset=(col-1)*4;
      const block={p:[target[0]+(horizontal?0:offset),target[1]+.6+row*1.2,target[2]+(horizontal?offset:0)],q:horizontal?[0,Math.SQRT1_2,0,Math.SQRT1_2]:[0,0,0,1],s:[4,1.2,2],shape:1,color,alpha:1,solid:true,anchored:false,name:'Trowel brick'};
      const created=parts.create(block);if(created!==null)combat.temporary.set(created,combat.time+24);
    }
    player.nextUse[slot]=combat.time+combat.cooldown(player,5);combat.event('build',{p:target});return true;
  }
  if(slot===9&&Number.isInteger(player.grabbed)) {
    const held=physics.map.parts[player.grabbed];
    if(held&&!parts.changed.get(player.grabbed)?.gone)parts.setKinematic(player.grabbed,[target[0],target[1]+Math.max(...held.s)/2+.1,target[2]]);
    player.grabbed=null;player.nextUse[slot]=combat.time+combat.cooldown(player,.25);return true;
  }
  if(!part||part.anchored!==false||part.behavior||part.s.reduce((a,b)=>a*b,1)>2500||parts.changed.get(id)?.gone)return true;
  if(slot===8)parts.hide(id);
  if(slot===9)player.grabbed=id;
  if(slot===10) {
    const state=parts.changed.get(id);
    const copied={...part,p:state?.p||part.p,q:state?.q||part.q,color:state?.color||part.color};
    const created=parts.create({...copied,p:[copied.p[0],copied.p[1]+Math.max(...copied.s)+.25,copied.p[2]]});
    if(created!==null)combat.temporary.set(created,combat.time+120);
  }
  player.nextUse[slot]=combat.time+combat.cooldown(player,.25);
  return true;
}
