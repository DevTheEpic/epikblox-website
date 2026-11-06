// Projection bases/segment selection adapted from the pinned revival Mesher.cpp.
// Provenance and the retained collision geometry are documented in reference/terrain105.
export const TERRAIN105 = Object.freeze({revision:105,tile:512,border:85,stride:682,width:2046,height:1364});
export const BASIS_U105=[[0,0,-1],[0,0,1],[1,0,0],[-1,0,0],[.7,0,-.7],[-.7,0,-.7],[.7,0,.7],[-.7,0,.7],[1,0,0],[.7,-.7,0],[.7,.7,0],[1,0,0],[1,0,0],[-1,0,0],[-.7,-.7,0],[-.7,.7,0],[-1,0,0],[-1,0,0]];
export const BASIS_V105=[[0,-1,0],[0,-1,0],[0,-1,0],[0,-1,0],[0,-1,0],[0,-1,0],[0,-1,0],[0,-1,0],[0,0,1],[0,0,1],[0,0,1],[0,-.7,.7],[0,.7,.7],[0,0,-1],[0,0,-1],[0,0,-1],[0,-.7,-.7],[0,.7,-.7]];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const unit=a=>{const length=Math.hypot(...a)||1;return a.map(x=>x/length);};
const segment4=([x,,z])=>Math.abs(x)>Math.abs(z)?Number(x<0):2+Number(z<0);
export function projection105(n){
 if(n[1]>.9)return 8;if(n[1]>.4)return 9+segment4(n);if(n[1]<-.8)return 13;if(n[1]<-.6)return 14+segment4(n);
 const [x,,z]=n,ax=Math.abs(x),az=Math.abs(z);return ax>az*2?Number(x<0):az>ax*2?2+Number(z<0):4+2*Number(x<0)+Number(z<0);
}
export function layer105(kind,segment){
 // Native material table tiling is divided by the four-stud voxel size.
 if(kind==='grass')return segment>=13?{tile:2,scale:.45/4}:segment>=8?{tile:0,scale:.25/4}:{tile:1,scale:.2/4};
 if(kind==='sand')return {tile:segment>=8?3:4,scale:.25/4};
 return {tile:5,scale:.55/4};
}
export function uv105(point,kind,normal){
 const segment=projection105(normal),{tile,scale}=layer105(kind,segment);
 return [dot(point,BASIS_U105[segment])*scale,dot(point,BASIS_V105[segment])*scale,
  ((tile%3)*682+85)/2046,(Math.floor(tile/3)*682+85)/1364];
}
export function buildTerrain105(t){
 const n=t.columns+1,count=n*(t.rows+1),positions=Array.from({length:count},(_,i)=>[t.origin[0]+i%n*t.cell,t.heights[i],t.origin[1]+Math.floor(i/n)*t.cell]);
 const soft=Array.from({length:count},()=>[0,0,0]),kinds=[],faces=[];
 const add=(ids,side=false)=>{
  const [a,b,c]=ids.map(i=>positions[i]),u=b.map((v,k)=>v-a[k]),v=c.map((v,k)=>v-a[k]),normal=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
  if(!side)for(const id of ids)for(let k=0;k<3;k++)soft[id][k]+=normal[k];
  faces.push({ids,normal:unit(normal),side});
 };
 for(let j=0;j<t.rows;j++)for(let i=0;i<t.columns;i++){const a=j*n+i;add([a,a+n,a+1]);add([a+1,a+n,a+n+1]);}
 for(let j=0;j<=t.rows;j++)for(let i=0;i<=t.columns;i++){
  const votes=new Map();for(const [x,z]of [[i,j],[i-1,j],[i,j-1],[i-1,j-1]])if(x>=0&&x<t.columns&&z>=0&&z<t.rows){const k=t.materials[z*t.columns+x]||'grass';votes.set(k,(votes.get(k)||0)+1);}
  kinds.push([...votes].sort((a,b)=>b[1]-a[1])[0]?.[0]||'grass');soft[j*n+i]=unit(soft[j*n+i]);
 }
 const wall=(a,b)=>{const c=positions.length;positions.push([positions[a][0],t.bottom,positions[a][2]],[positions[b][0],t.bottom,positions[b][2]]);kinds.push(kinds[a],kinds[b]);add([a,b,c],true);add([b,c+1,c],true);};
 for(let i=0;i<t.columns;i++){wall(i,i+1);wall(t.rows*n+i+1,t.rows*n+i);}
 for(let j=0;j<t.rows;j++){wall((j+1)*n,j*n);wall(j*n+t.columns,(j+1)*n+t.columns);}
 const result={position:[],normal:[],terrainUv0:[],terrainUv1:[],terrainUv2:[],terrainWeights:[],terrainTop:[]};
 for(const {ids,normal:hard,side}of faces){
  const normals=ids.map(id=>side?hard:kinds[id]==='rock'?hard:soft[id]);
  const projections=ids.map((id,k)=>side?hard:kinds[id]==='rock'&&dot(hard,soft[id])<=.75?hard:soft[id]);
  const top=projections.map(p=>Number(projection105(p)>=8));
  for(let v=0;v<3;v++){
   const point=positions[ids[v]];result.position.push(...point);result.normal.push(...normals[v]);result.terrainWeights.push(...[0,1,2].map(k=>Number(k===v)));result.terrainTop.push(...top);
   for(let k=0;k<3;k++)result['terrainUv'+k].push(...uv105(point,kinds[ids[k]],projections[k]));
  }
 }
 return result;
}
