// Conservative occlusion of whole spatial cells. Physics and network state stay loaded.
// A cell is hidden only if every corner lies behind the SAME opaque convex box.
const rotate=(v,q)=>{
 const [x,y,z,w]=q,[a,b,c]=v,tx=2*(y*c-z*b),ty=2*(z*a-x*c),tz=2*(x*b-y*a);
 return [a+w*tx+y*tz-z*ty,b+w*ty+z*tx-x*tz,c+w*tz+x*ty-y*tx];
};
export function partBounds(p) {
 const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
 const size=p.visualSize||p.s,position=p.visualPosition||p.p;
 for(let i=0;i<8;i++){
  const v=rotate(size.map((s,k)=>s*((i>>k)&1?.5:-.5)),p.q);
  for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],v[k]+position[k]);hi[k]=Math.max(hi[k],v[k]+position[k]);}
 }
 return {lo,hi};
}
function local(point,box){return rotate(point.map((x,k)=>x-box.p[k]),box.inverse);}
function blocks(from,to,half) {
 let near=0,far=1;
 for(let k=0;k<3;k++){
  const d=to[k]-from[k];
  if(Math.abs(d)<1e-9){if(Math.abs(from[k])>=half[k])return false;continue;}
  let a=(-half[k]-from[k])/d,b=(half[k]-from[k])/d;if(a>b)[a,b]=[b,a];
  near=Math.max(near,a);far=Math.min(far,b);if(near>=far)return false;
 }
 return near>0&&near<.999&&far>near;
}
export function createMapVisibility(map,setVisible) {
 const cells=new Map(),changed=new Set(),occluders=[];
 map.parts.forEach((p,id)=>{
  if(p.alpha<=0)return;
  const key=Math.max(...p.s)>64?'large:'+id:p.p.map(x=>Math.floor(x/24)).join(':');
  if(!cells.has(key))cells.set(key,{ids:[],lo:[Infinity,Infinity,Infinity],hi:[-Infinity,-Infinity,-Infinity],visible:true});
  const cell=cells.get(key),b=partBounds(p);cell.ids.push(id);
  for(let k=0;k<3;k++){cell.lo[k]=Math.min(cell.lo[k],b.lo[k]-.15);cell.hi[k]=Math.max(cell.hi[k],b.hi[k]+.15);}
  const dimensions=p.s.slice().sort((a,b)=>b-a);
  if(p.shape===1&&(p.visualShape??1)===1&&!p.visualSize&&!p.visualPosition&&p.alpha===1&&p.solid&&!p.behavior&&dimensions[0]*dimensions[1]>=100&&dimensions[2]>=.5){
   occluders.push({id,p:p.p,half:p.s.map(x=>x/2-.12),inverse:[-p.q[0],-p.q[1],-p.q[2],p.q[3]],area:dimensions[0]*dimensions[1],cells:new WeakMap()});
  }
 });
 const list=[...cells.values()];
 for(const cell of list){cell.center=cell.lo.map((v,k)=>(v+cell.hi[k])/2);cell.corners=Array.from({length:8},(_,i)=>cell.lo.map((v,k)=>(i>>k)&1?cell.hi[k]:v));}
 let last=null,invalid=true,hidden=0;
 function update(position) {
  const eye=[position.x,position.y,position.z];
  if(!invalid&&last&&eye.every((v,k)=>v===last[k]))return;
  last=eye;invalid=false;hidden=0;
  // Nearby, large walls are most useful. Cap the work even in enormous maps.
  const boxes=occluders.filter(o=>!changed.has(o.id)).map(o=>({box:o,from:local(eye,o),score:o.area/(1+o.p.reduce((d,v,k)=>d+(eye[k]-v)**2,0))})).sort((a,b)=>b.score-a.score).slice(0,24);
  for(const cell of list){
   let visible=true;
   const near=eye.every((v,k)=>v>=cell.lo[k]-4&&v<=cell.hi[k]+4);
   if(!near&&!cell.ids.some(id=>changed.has(id)))for(const {box,from} of boxes){
    if(cell.ids.includes(box.id))continue;
    let relative=box.cells.get(cell);
    if(!relative){relative={center:local(cell.center,box),corners:cell.corners.map(corner=>local(corner,box))};box.cells.set(cell,relative);}
    if(!blocks(from,relative.center,box.half))continue;
    if(relative.corners.every(corner=>blocks(from,corner,box.half))){visible=false;break;}
   }
   if(!visible)hidden+=cell.ids.length;
   if(visible!==cell.visible){cell.visible=visible;for(const id of cell.ids)setVisible(id,visible);}
  }
 }
 return {update,invalidate(id){changed.add(id);invalid=true;},reset(){changed.clear();invalid=true;for(const cell of list){cell.visible=true;for(const id of cell.ids)setVisible(id,true);}},get hidden(){return hidden;},get cells(){return list.length;}};
}
