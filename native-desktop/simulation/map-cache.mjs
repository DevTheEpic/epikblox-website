import fs from 'node:fs/promises';
import path from 'node:path';
import {buildTerrain105} from '../../client/runtime-snapshot/terrain105-shape.js';
export const serializeMap=map=>JSON.stringify(map,(_key,v)=>ArrayBuffer.isView(v)?Array.from(v):v);
// Keep the original height grid and mesher; bound temporary memory with padded
// 64-cell tiles. Padding preserves the original normals/materials at tile seams.
export async function cacheTerrain(terrain,root,name='session',tileSize=64){
  const chunks=[],t=terrain;
  for(let z=0;z<t.rows;z+=tileSize)for(let x=0;x<t.columns;x+=tileSize){
    const endX=Math.min(t.columns,x+tileSize),endZ=Math.min(t.rows,z+tileSize),sx=Math.max(0,x-1),sz=Math.max(0,z-1),ex=Math.min(t.columns,endX+1),ez=Math.min(t.rows,endZ+1);
    const cols=ex-sx,rows=ez-sz,heights=[],materials=[];
    for(let j=sz;j<=ez;j++)for(let i=sx;i<=ex;i++)heights.push(t.heights[j*(t.columns+1)+i]);
    for(let j=sz;j<ez;j++)for(let i=sx;i<ex;i++)materials.push(t.materials[j*t.columns+i]);
    const sub={...t,columns:cols,rows,origin:[t.origin[0]+sx*t.cell,t.origin[1]+sz*t.cell],heights,materials};
    const a=buildTerrain105(sub),indices=[];
    for(let j=z-sz;j<endZ-sz;j++)for(let i=x-sx;i<endX-sx;i++){const start=(j*cols+i)*6;for(let k=0;k<6;k++)indices.push(start+k);}
    let walls=cols*rows*6;
    for(let i=0;i<cols;i++){if(z===0&&i>=x-sx&&i<endX-sx)for(let k=0;k<6;k++)indices.push(walls+i*12+k);if(endZ===t.rows&&i>=x-sx&&i<endX-sx)for(let k=6;k<12;k++)indices.push(walls+i*12+k);}
    walls+=cols*12;
    for(let j=0;j<rows;j++){if(x===0&&j>=z-sz&&j<endZ-sz)for(let k=0;k<6;k++)indices.push(walls+j*12+k);if(endX===t.columns&&j>=z-sz&&j<endZ-sz)for(let k=6;k<12;k++)indices.push(walls+j*12+k);}
    const center=[t.origin[0]+(x+endX)*t.cell/2,0,t.origin[1]+(z+endZ)*t.cell/2],buffer=Buffer.alloc(8+indices.length*84);buffer.write('EPT1');buffer.writeUInt32LE(indices.length,4);let offset=8,radius=0;
    for(const i of indices){radius=Math.max(radius,Math.hypot(...center.map((c,j)=>a.position[i*3+j]-c)));for(const [key,n]of [['position',3],['normal',3],['terrainUv0',4],['terrainUv1',4],['terrainUv2',4],['terrainWeights',3]])for(let k=0;k<n;k++){const value=a[key][i*n+k]-(key==='position'?center[k]:0);if(!Number.isFinite(value))throw Error('Invalid terrain mesh.');buffer.writeFloatLE(value,offset);offset+=4;}}
    const file=`${name}-${x}-${z}.mesh`;await fs.writeFile(path.join(root,file),buffer,{mode:0o600});chunks.push({file,center,radius});
  }
  await fs.writeFile(path.join(root,name+'.chunks.json'),JSON.stringify(chunks),{mode:0o600});return chunks;
}
