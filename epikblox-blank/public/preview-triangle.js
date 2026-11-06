// Slightly overlap triangle clips so Canvas antialiasing cannot expose mesh seams.
// A smoothed vertex normal can point at an adjacent face. Choose the atlas
// panel from the triangle itself so bevels never sample a different body side.
export function bodyTriangleFace(position,ids){
  const [a,b,c]=ids,ux=position.getX(b)-position.getX(a),uy=position.getY(b)-position.getY(a),uz=position.getZ(b)-position.getZ(a);
  const vx=position.getX(c)-position.getX(a),vy=position.getY(c)-position.getY(a),vz=position.getZ(c)-position.getZ(a);
  const x=uy*vz-uz*vy,y=uz*vx-ux*vz,z=ux*vy-uy*vx,ax=Math.abs(x),ay=Math.abs(y),az=Math.abs(z);
  return az>=ax&&az>=ay?(z<0?1:0):ax>=ay?(x<0?2:3):(y>0?4:5);
}
export function triangleOutline(points,padding=.6){
  const [a,b,c]=points,sign=Math.sign((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x));
  if(!sign)return points;
  const normals=points.map((p,i)=>{const q=points[(i+1)%3],length=Math.hypot(q.x-p.x,q.y-p.y)||1;return {x:sign*(q.y-p.y)/length,y:-sign*(q.x-p.x)/length};});
  // Bevel each corner instead of shrinking a long miter. Even a very thin
  // triangle keeps the full perpendicular padding on every edge, with no spikes.
  return points.flatMap((p,i)=>[normals[(i+2)%3],normals[i]].map(n=>({x:p.x+n.x*padding,y:p.y+n.y*padding,z:p.z})));
}
