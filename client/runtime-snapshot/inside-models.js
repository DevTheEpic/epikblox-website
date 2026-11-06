const rotate=(v,q)=>{
 const [x,y,z,w]=q,[a,b,c]=v,tx=2*(y*c-z*b),ty=2*(z*a-x*c),tz=2*(x*b-y*a);
 return [a+w*tx+y*tz-z*ty,b+w*ty+z*tx-x*tz,c+w*tz+x*ty-y*tx];
};
export function pointInsidePart(point,part,pose){
 if(!part||part.alpha<=0||pose?.hidden)return false;
 const p=pose?[pose.position.x,pose.position.y,pose.position.z]:part.visualPosition||part.p;
 const q=pose?[pose.rotation.x,pose.rotation.y,pose.rotation.z,pose.rotation.w]:part.q;
 const s=part.visualSize||part.s,delta=[point.x-p[0],point.y-p[1],point.z-p[2]];
 const radius=Math.hypot(...s)/2;if(delta.some(v=>Math.abs(v)>radius))return false;
 const v=rotate(delta,[-q[0],-q[1],-q[2],q[3]]),a=v.map((x,i)=>Math.abs(x)/(s[i]/2));
 const shape=part.visualShape??part.shape;
 if(shape===0)return a.reduce((sum,x)=>sum+x*x,0)<.995;
 if(shape===2)return a[0]<.995&&a[1]*a[1]+a[2]*a[2]<.995;
 if(shape===3)return a[1]<.995&&a[0]*a[0]+a[2]*a[2]<.995;
 return a.every(x=>x<.995);
}
export function containingModelParts(map,points,moving=new Map()){
 const groups=new Set(),single=new Set();
 map.parts.forEach((part,id)=>{if(points.some(point=>pointInsidePart(point,part,moving.get(id)))){
  if(part.group&&part.group!=='Workspace')groups.add(part.group);else single.add(id);
 }});
 if(groups.size)map.parts.forEach((part,id)=>{if(groups.has(part?.group))single.add(id);});
 return single;
}
