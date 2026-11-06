// Detect actual stacks of horizontal rungs, including rotated and unnamed ladders.
const rotate=([vx,vy,vz],[x,y,z,w])=>{
 const tx=2*(y*vz-z*vy),ty=2*(z*vx-x*vz),tz=2*(x*vy-y*vx);
 return [vx+w*tx+y*tz-z*ty,vy+w*ty+z*tx-x*tz,vz+w*tz+x*ty-y*tx];
};
export function detectLadders(map) {
 const columns=new Map(),result=[];
 for(const [id,p] of map.parts.entries()) {
  if(!p.solid||p.shape!==1||p.s[1]>1.35||p.s[1]<.1)continue;
  const axis=p.s[0]>=p.s[2]?0:2,width=p.s[axis],depth=p.s[2-axis];
  if(width<1.4||width>18||depth>2||width<depth*1.7)continue;
  let along=rotate(axis===0?[1,0,0]:[0,0,1],p.q);
  const up=rotate([0,1,0],p.q);
  if(Math.abs(along[1])>.12||Math.abs(up[1])<.95)continue;
  if(along[0]<-.01||Math.abs(along[0])<.01&&along[2]<0)along=along.map(x=>-x);
  const yaw=Math.atan2(along[2],along[0]);
  const key=[Math.round(p.p[0]*2),Math.round(p.p[2]*2),Math.round(yaw*20),Math.round(width)].join(':');
  if(!columns.has(key))columns.set(key,[]);
  columns.get(key).push({id,p,along,depth,width});
 }
 for(const column of columns.values()) {
  column.sort((a,b)=>a.p.p[1]-b.p.p[1]);let run=[];
  const flush=()=>{
   if(run.length<3||run.at(-1).p.p[1]-run[0].p.p[1]<3)return;
   const first=run[0],last=run.at(-1),[x,,z]=first.p.p;
   result.push({parts:run.map(r=>r.id),center:[x,z],along:[first.along[0],first.along[2]],
    width:Math.min(...run.map(r=>r.width)),depth:Math.max(...run.map(r=>r.depth)),
    low:first.p.p[1]-first.p.s[1]/2,high:last.p.p[1]+last.p.s[1]/2});
  };
  for(const rung of column){const gap=run.length?rung.p.p[1]-run.at(-1).p.p[1]:0;if(gap>4||gap<.35){flush();run=[];}run.push(rung);}flush();
 }
 // Keep authored ladders too; they can use irregular rung dimensions.
 for(const l of map.ladders||[]) {
  if(result.some(r=>r.parts.filter(id=>l.parts.includes(id)).length>=3))continue;
  result.push({parts:l.parts,center:[(l.min[0]+l.max[0])/2,(l.min[2]+l.max[2])/2],
   along:l.axis===0?[1,0]:[0,1],width:l.max[l.axis]-l.min[l.axis],depth:l.max[2-l.axis]-l.min[2-l.axis],low:l.min[1],high:l.max[1]});
 }
 return result;
}
