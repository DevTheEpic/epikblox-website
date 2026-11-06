export const TERRAIN119 = Object.freeze({chunkCells:48,textureScale:[8,14,12],normalStrength:[.28,.4,.2],waterPeriod:8,waveHeight:.18,shoreDepth:3});
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const normalize=(a,k)=>{const s=Math.hypot(a[k],a[k+1],a[k+2])||1;a[k]/=s;a[k+1]/=s;a[k+2]/=s;};
const materialIndex=kind=>kind==='grass'?0:kind==='sand'?2:1;
export const supportsTerrain119=t=>t&&t.materials.every(m=>['grass','rock','sand','side'].includes(m));

export function terrainFields119(t){
 const n=t.columns+1,count=n*(t.rows+1),normal=new Float32Array(count*3),weights=new Float32Array(count*3);
 const add=(a,b,c,x,y,z)=>{for(const id of [a,b,c]){const k=id*3;normal[k]+=x;normal[k+1]+=y;normal[k+2]+=z;}};
 const cell=t.cell;
 for(let j=0;j<t.rows;j++)for(let i=0;i<t.columns;i++){
  const a=j*n+i,b=a+1,c=a+n,d=c+1,ha=t.heights[a],hb=t.heights[b],hc=t.heights[c],hd=t.heights[d];
  add(a,c,b,cell*(ha-hb),cell*cell,cell*(ha-hc));
  add(b,c,d,cell*(hc-hd),cell*cell,cell*(hb-hd));
  const layer=materialIndex(t.materials[j*t.columns+i]);for(const id of [a,b,c,d])weights[id*3+layer]++;
 }
 for(let i=0;i<count;i++){const k=i*3;normalize(normal,k);const total=weights[k]+weights[k+1]+weights[k+2]||1;weights[k]/=total;weights[k+1]/=total;weights[k+2]/=total;}
 return {normal,weights};
}

export function* terrainChunks119(t,{chunkCells=TERRAIN119.chunkCells,fields=terrainFields119(t)}={}){
 const n=t.columns+1;
 for(let z=0;z<t.rows;z+=chunkCells)for(let x=0;x<t.columns;x+=chunkCells){
  const width=Math.min(chunkCells,t.columns-x),height=Math.min(chunkCells,t.rows-z),stride=width+1,count=stride*(height+1);
  const position=new Float32Array(count*3),normal=new Float32Array(count*3),weights=new Float32Array(count*3),index=new Uint32Array(width*height*6);
  for(let j=0;j<=height;j++)for(let i=0;i<=width;i++){
   const local=(j*stride+i)*3,id=(z+j)*n+x+i;
   position.set([t.origin[0]+(x+i)*t.cell,t.heights[id],t.origin[1]+(z+j)*t.cell],local);
   normal.set(fields.normal.subarray(id*3,id*3+3),local);weights.set(fields.weights.subarray(id*3,id*3+3),local);
  }
  for(let j=0;j<height;j++)for(let i=0;i<width;i++){const a=j*stride+i,k=(j*width+i)*6;index.set([a,a+stride,a+1,a+1,a+stride,a+stride+1],k);}
  yield {position,normal,terrainWeights:weights,index,top:true,x,z,width,height};
 }
 const position=[],normal=[],weights=[],index=[];
 const wall=(a,b)=>{
  const x0=t.origin[0]+a%n*t.cell,z0=t.origin[1]+Math.floor(a/n)*t.cell,x1=t.origin[0]+b%n*t.cell,z1=t.origin[1]+Math.floor(b/n)*t.cell;
  const nx=z1-z0,nz=x0-x1,length=Math.hypot(nx,nz),start=position.length/3;
  position.push(x0,t.heights[a],z0,x1,t.heights[b],z1,x0,t.bottom,z0,x1,t.bottom,z1);
  for(let i=0;i<4;i++){normal.push(nx/length,0,nz/length);weights.push(0,1,0);}
  index.push(start,start+1,start+2,start+1,start+3,start+2);
 };
 for(let i=0;i<t.columns;i++){wall(i,i+1);wall(t.rows*n+i+1,t.rows*n+i);}
 for(let j=0;j<t.rows;j++){wall((j+1)*n,j*n);wall(j*n+t.columns,(j+1)*n+t.columns);}
 yield {position:new Float32Array(position),normal:new Float32Array(normal),terrainWeights:new Float32Array(weights),index:new Uint32Array(index),top:false};
}

export function heightAt119(t,x,z){
 const u=(x-t.origin[0])/t.cell,v=(z-t.origin[1])/t.cell;if(u<0||v<0||u>t.columns||v>t.rows)return null;
 const i=Math.min(t.columns-1,Math.floor(u)),j=Math.min(t.rows-1,Math.floor(v)),a=u-i,b=v-j,n=t.columns+1,k=j*n+i;
 const h00=t.heights[k],h10=t.heights[k+1],h01=t.heights[k+n],h11=t.heights[k+n+1];
 return a+b<=1?h00+(h10-h00)*a+(h01-h00)*b:h11+(h01-h11)*(1-a)+(h10-h11)*(1-b);
}
export const depthAt119=(t,x,z)=>{const h=heightAt119(t,x,z);return h===null||!Number.isFinite(t.waterLevel)?0:Math.max(0,t.waterLevel-h);};
export function waveHeight119(x,z,time,depth){
 if(depth<=0)return 0;
 const s=clamp(depth/TERRAIN119.shoreDepth,0,1),shore=s*s*(3-2*s),phase=(time%TERRAIN119.waterPeriod)*2*Math.PI/TERRAIN119.waterPeriod;
 return (Math.sin(x*.13+z*.09+phase)+.5*Math.sin(z*.17-x*.06-phase*2))*TERRAIN119.waveHeight*shore;
}

export function* waterChunks119(t,{chunkCells=TERRAIN119.chunkCells}={}){
 if(!Number.isFinite(t.waterLevel))return;
 const level=t.waterLevel,n=t.columns+1,point=(i,j)=>[t.origin[0]+i*t.cell,t.heights[j*n+i],t.origin[1]+j*t.cell];
 for(let z=0;z<t.rows;z+=chunkCells)for(let x=0;x<t.columns;x+=chunkCells){
  const position=[],depth=[],index=[],vertices=new Map(),width=Math.min(chunkCells,t.columns-x),height=Math.min(chunkCells,t.rows-z);
  const vertex=p=>{const key=p[0].toFixed(6)+','+p[2].toFixed(6);if(vertices.has(key))return vertices.get(key);const id=position.length/3;position.push(p[0],-p[2],0);depth.push(depthAt119(t,p[0],p[2]));vertices.set(key,id);return id;};
  const clip=points=>{
   const polygon=[];for(let k=0;k<3;k++){
    const a=points[k],b=points[(k+1)%3],inside=a[1]<level,next=b[1]<level;
    if(inside)polygon.push(a);
    if(inside!==next){const f=(level-a[1])/(b[1]-a[1]);polygon.push([a[0]+(b[0]-a[0])*f,level,a[2]+(b[2]-a[2])*f]);}
   }
   for(let k=1;k+1<polygon.length;k++){
    const a=polygon[0],b=polygon[k],c=polygon[k+1];if(Math.abs((b[0]-a[0])*(c[2]-a[2])-(b[2]-a[2])*(c[0]-a[0]))<1e-10)continue;
    index.push(vertex(a),vertex(b),vertex(c));
   }
  };
  for(let j=z;j<z+height;j++)for(let i=x;i<x+width;i++){const a=point(i,j),b=point(i+1,j),c=point(i,j+1),d=point(i+1,j+1);clip([a,c,b]);clip([b,c,d]);}
  if(index.length)yield {position:new Float32Array(position),waterDepth:new Float32Array(depth),index:new Uint32Array(index),x,z,width,height};
 }
}
