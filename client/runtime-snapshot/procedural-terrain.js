// A compact saved seed expands into the same land in Build, Play and Render.
// Workers only validate/store this descriptor; they never generate the grid.
import {generateTerrainNative} from './native-core.js';
export const TERRAIN_SIZE=3000,TERRAIN_CELL=4;
export const TERRAIN_MATERIALS=['grass','sand','rock'];
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
const smooth=v=>v*v*(3-2*v);
export function cleanTerrainSpec(value){
 if(value===null||value===undefined)return null;
 const knownGrid=value.version===1&&value.cell===12||value.version===2&&value.cell===TERRAIN_CELL;
 if(!knownGrid||value.size!==TERRAIN_SIZE||!Number.isInteger(value.seed)||value.seed<0||value.seed>0xffffffff)throw Error('Invalid terrain. Generate a new 3000 × 3000 map.');
 return {version:value.version,size:TERRAIN_SIZE,cell:value.cell,seed:value.seed};
}
export function newTerrainSpec(){return cleanTerrainSpec({version:2,size:TERRAIN_SIZE,cell:TERRAIN_CELL,seed:crypto.getRandomValues(new Uint32Array(1))[0]});}
function noise(seed,x,z){
 const ix=Math.floor(x),iz=Math.floor(z),fx=smooth(x-ix),fz=smooth(z-iz);
 const hash=(a,b)=>{let h=seed^Math.imul(a,374761393)^Math.imul(b,668265263);h=Math.imul(h^(h>>>13),1274126177);return ((h^(h>>>16))>>>0)/4294967295*2-1;};
 const a=hash(ix,iz)*(1-fx)+hash(ix+1,iz)*fx,b=hash(ix,iz+1)*(1-fx)+hash(ix+1,iz+1)*fx;
 return a*(1-fz)+b*fz;
}
export function generateTerrain(value){
 const spec=cleanTerrainSpec(value);if(!spec)return null;
 const native=generateTerrainNative(spec.seed);
 if(native){
  const columns=TERRAIN_SIZE/TERRAIN_CELL,rows=columns;
  return {version:2,origin:[-TERRAIN_SIZE/2,-TERRAIN_SIZE/2],cell:TERRAIN_CELL,columns,rows,heights:native.heights,materials:Array.from(native.materialCodes,code=>TERRAIN_MATERIALS[code]),waterLevel:-8,bottom:-64,heightfield:true,seed:spec.seed};
 }
 return generateTerrainJS(spec);
}
// Kept as the deterministic fallback and an independent parity-test reference.
export function generateTerrainJS(value){
 const spec=cleanTerrainSpec(value);if(!spec)return null;
 const {size,seed}=spec,cell=TERRAIN_CELL,columns=size/cell,rows=columns,n=columns+1,heights=new Float32Array(n*n),materials=new Array(columns*rows),waterLevel=-8;
 // The same rounded hills, lake banks and four-stud wedges as Terrain Test.
 const regions=new Map(),regionSize=240;
 function region(i,j){
  const key=i+':'+j;if(regions.has(key))return regions.get(key);
  const random=k=>(noise(seed^Math.imul(k+1,1597334677),i+23,j-47)+1)/2;
  const hills=Array.from({length:3},(_,k)=>({x:(i+random(k*5))*regionSize,z:(j+random(k*5+1))*regionSize,rx:32+random(k*5+2)*36,rz:29+random(k*5+3)*38,h:16+random(k*5+4)*60}));
  const lake=random(16)<.7?{x:(i+.2+random(17)*.6)*regionSize,z:(j+.2+random(18)*.6)*regionSize,rx:40+random(19)*38,rz:35+random(20)*32}:null;
  const value={hills,lake};regions.set(key,value);return value;
 }
 const sample=(x,z)=>{
  let h=8+noise(seed,x/90+31,z/90-17)*2;
  const rx=Math.floor(x/regionSize),rz=Math.floor(z/regionSize);let bank=Infinity;
  for(let j=rz-1;j<=rz+1;j++)for(let i=rx-1;i<=rx+1;i++){
   const {hills,lake}=region(i,j);
   for(const hill of hills){const d=((x-hill.x)/hill.rx)**2+((z-hill.z)/hill.rz)**2;if(d<9)h+=hill.h*Math.exp(-d);}
   if(lake){const distance=Math.hypot((x-lake.x)/lake.rx,(z-lake.z)/lake.rz);if(distance<1.45)bank=Math.min(bank,-32+36*Math.max(0,distance-.18));}
  }
  h=Math.min(h,bank);
  // Keep the existing spawn and central baseplate usable when adding terrain.
  const edge=smooth(clamp((Math.max(Math.abs(x),Math.abs(z))-80)/100));
  return Math.round(clamp(h,-48,104)*edge/cell)*cell;
 };
 for(let j=0;j<n;j++)for(let i=0;i<n;i++)heights[j*n+i]=sample(i*cell-size/2,j*cell-size/2);
 // Limit neighboring heights to one voxel, just as the Terrain Test map does.
 for(let j=0;j<n;j++){
  for(let i=1;i<n;i++)heights[j*n+i]=Math.min(heights[j*n+i],heights[j*n+i-1]+cell);
  for(let i=n-2;i>=0;i--)heights[j*n+i]=Math.min(heights[j*n+i],heights[j*n+i+1]+cell);
 }
 for(let i=0;i<n;i++){
  for(let j=1;j<n;j++)heights[j*n+i]=Math.min(heights[j*n+i],heights[(j-1)*n+i]+cell);
  for(let j=n-2;j>=0;j--)heights[j*n+i]=Math.min(heights[j*n+i],heights[(j+1)*n+i]+cell);
 }
 for(let j=0;j<rows;j++)for(let i=0;i<columns;i++){
  const k=j*n+i,h=Math.min(heights[k],heights[k+1],heights[k+n],heights[k+n+1]);
  materials[j*columns+i]=h<=waterLevel+8?'sand':h>=32?'rock':'grass';
 }
 return {version:2,origin:[-size/2,-size/2],cell,columns,rows,heights,materials,waterLevel,bottom:-64,heightfield:true,seed};
}
const cached=new Map();
export function expandTerrainMap(map){
 if(!map.terrainSpec)return map;
 const spec=cleanTerrainSpec(map.terrainSpec),key=JSON.stringify(spec);
 if(!cached.has(key)){if(cached.size>=4)cached.delete(cached.keys().next().value);cached.set(key,generateTerrain(spec));}
 return {...map,terrain:cached.get(key)};
}
