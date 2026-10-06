// Slightly overlap triangle clips so Canvas antialiasing cannot expose mesh seams.
export function triangleOutline(points,padding=.6){
  const [a,b,c]=points,sign=Math.sign((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x));
  if(!sign)return points;
  const normals=points.map((p,i)=>{const q=points[(i+1)%3],length=Math.hypot(q.x-p.x,q.y-p.y)||1;return {x:sign*(q.y-p.y)/length,y:-sign*(q.x-p.x)/length};});
  return points.map((p,i)=>{const n=normals[i],previous=normals[(i+2)%3],amount=Math.min(padding/Math.max(.05,1+n.x*previous.x+n.y*previous.y),padding*4);return {x:p.x+(n.x+previous.x)*amount,y:p.y+(n.y+previous.y)*amount,z:p.z};});
}
