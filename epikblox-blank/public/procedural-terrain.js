// A compact saved seed expands into the same land in Build, Play and Render.
// Workers only validate/store this descriptor; they never generate the grid.
export const TERRAIN_SIZE=3000,TERRAIN_CELL=12;
export const TERRAIN_MATERIALS=['grass','sand','normal','wood','slate','concrete','diamondplate','aluminum','ice'];
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
const smooth=v=>v*v*(3-2*v);
export function cleanTerrainSpec(value){
 if(value===null||value===undefined)return null;
 if(value.version!==1||value.size!==TERRAIN_SIZE||value.cell!==TERRAIN_CELL||!Number.isInteger(value.seed)||value.seed<0||value.seed>0xffffffff)throw Error('Invalid terrain. Generate a new 3000 × 3000 map.');
 return {version:1,size:TERRAIN_SIZE,cell:TERRAIN_CELL,seed:value.seed};
}
export function newTerrainSpec(){return cleanTerrainSpec({version:1,size:TERRAIN_SIZE,cell:TERRAIN_CELL,seed:crypto.getRandomValues(new Uint32Array(1))[0]});}
function noise(seed,x,z){
 const ix=Math.floor(x),iz=Math.floor(z),fx=smooth(x-ix),fz=smooth(z-iz);
 const hash=(a,b)=>{let h=seed^Math.imul(a,374761393)^Math.imul(b,668265263);h=Math.imul(h^(h>>>13),1274126177);return ((h^(h>>>16))>>>0)/4294967295*2-1;};
 const a=hash(ix,iz)*(1-fx)+hash(ix+1,iz)*fx,b=hash(ix,iz+1)*(1-fx)+hash(ix+1,iz+1)*fx;
 return a*(1-fz)+b*fz;
}
export function generateTerrain(value){
 const spec=cleanTerrainSpec(value);if(!spec)return null;
 const {size,cell,seed}=spec,columns=size/cell,rows=columns,n=columns+1,heights=new Float32Array(n*n),materials=new Array(columns*rows),waterLevel=-8;
 const sample=(x,z)=>{
  const broad=noise(seed,x/570+31,z/570-17),mountain=noise(seed^0x3f81a9,x/225+8,z/225+39),detail=noise(seed^0x758c2,x/80-45,z/80+22);
  const h=broad*105+Math.max(0,mountain)*55+detail*7;
  // Keep the existing spawn and central baseplate usable when adding terrain.
  const edge=smooth(clamp((Math.max(Math.abs(x),Math.abs(z))-80)/100));
  return Math.round(clamp(h,-56,165)*edge*100)/100;
 };
 for(let j=0;j<n;j++)for(let i=0;i<n;i++)heights[j*n+i]=sample(i*cell-size/2,j*cell-size/2);
 const biomes=['grass','grass','grass','wood','normal','concrete','diamondplate','aluminum','slate','ice'];
 for(let j=0;j<rows;j++)for(let i=0;i<columns;i++){
  const x=(i+.5)*cell-size/2,z=(j+.5)*cell-size/2,k=j*n+i,h=(heights[k]+heights[k+1]+heights[k+n]+heights[k+n+1])/4;
  const slope=Math.max(Math.abs(heights[k]-heights[k+1]),Math.abs(heights[k]-heights[k+n]))/cell;
  const zone=Math.min(biomes.length-1,Math.floor((noise(seed^0x55aacc,x/180+57,z/180-29)+1)*.5*biomes.length));
  materials[j*columns+i]=h<waterLevel+5?'sand':slope>.65?'slate':h>105?'ice':Math.max(Math.abs(x),Math.abs(z))<110?'grass':biomes[zone];
 }
 return {version:1,origin:[-size/2,-size/2],cell,columns,rows,heights,materials,waterLevel,bottom:-64,classicMaterials:true,seed};
}
const cached=new Map();
export function expandTerrainMap(map){
 if(!map.terrainSpec)return map;
 const spec=cleanTerrainSpec(map.terrainSpec),key=JSON.stringify(spec);
 if(!cached.has(key)){if(cached.size>=4)cached.delete(cached.keys().next().value);cached.set(key,generateTerrain(spec));}
 return {...map,terrain:cached.get(key)};
}
