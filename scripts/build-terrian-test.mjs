import {mkdir,writeFile} from 'node:fs/promises';
import {terrainHeightAt} from '../epikblox-blank/public/terrain-shape.js';

// An original EpikBlox map; the four-stud grid makes flat cells and classic wedges.
const t={cell:4,columns:60,rows:60,origin:[-120,-120],bottom:-20,waterLevel:4,heights:[],materials:[]};
const hill=(x,z,cx,cz,rx,rz,h)=>h*Math.exp(-(((x-cx)/rx)**2+((z-cz)/rz)**2));
for(let j=0;j<=t.rows;j++)for(let i=0;i<=t.columns;i++) {
  const x=t.origin[0]+i*t.cell,z=t.origin[1]+j*t.cell;
  let h=10+hill(x,z,-52,-48,35,33,40)+hill(x,z,64,-58,31,40,27)+hill(x,z,-72,53,40,29,15);
  h+=2*Math.sin(x/19)*Math.cos(z/23);
  const lake=Math.hypot((x-26)/46,(z-23)/35);
  const bank=-7+18*Math.max(0,lake-.18);
  if(lake<1.45)h=Math.min(h,bank);
  h=Math.min(h,8+(120-Math.max(Math.abs(x),Math.abs(z)))*.65);
  t.heights.push(Math.round(h/4)*4);
}
// Limit neighboring cells to one voxel of rise, keeping slopes walkable.
for(let pass=0;pass<5;pass++)for(let j=0;j<=t.rows;j++)for(let i=0;i<=t.columns;i++) {
  const k=j*61+i;
  for(const [a,b] of [[i-1,j],[i+1,j],[i,j-1],[i,j+1]])if(a>=0&&a<=60&&b>=0&&b<=60)t.heights[k]=Math.min(t.heights[k],t.heights[b*61+a]+4);
}
for(let j=0;j<t.rows;j++)for(let i=0;i<t.columns;i++) {
  const x=-118+i*4,z=-118+j*4,k=j*61+i;
  const h=Math.min(t.heights[k],t.heights[k+1],t.heights[k+61],t.heights[k+62]);
  t.materials.push(h<=8&&Math.hypot((x-26)/46,(z-23)/35)<1.6?'sand':h>=32?'rock':'grass');
}
const spawn=[-48,terrainHeightAt(t,-48,56)+.6,56];
const part=(name,p,s,color)=>({name,p,s,q:[0,0,0,1],shape:1,color,alpha:1,solid:true,anchored:true,surfaces:[0,0,3,0,0,0],group:'Spawn'});
const map={version:3,name:'Terrian Test',gameId:'terrian-test',clockHour:14,tools:[],beacons:[],terrain:t,
  spawns:[spawn],parts:[part('Spawn',[-48,spawn[1]-.35,56],[8,.5,8],'#a1a5a2')]};
for(const dir of ['epikblox-blank/public/maps','multiplayer-server/maps']) {
  const base=new URL('../'+dir+'/',import.meta.url);await mkdir(base,{recursive:true});
  await writeFile(new URL('terrian-test.json',base),JSON.stringify(map));
}
console.log('Built Terrian Test: 60 × 60 cells, four-stud wedges, sandy lake and rocky peaks.');
