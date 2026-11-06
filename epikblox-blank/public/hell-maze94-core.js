export const CELL94=4;
export function random94(seed=94){let a=seed>>>0;return()=>{a+=0x6D2B79F5;let t=Math.imul(a^a>>>15,1|a);t^=t+Math.imul(t^t>>>7,61|t);return((t^t>>>14)>>>0)/4294967296;};}
export function makeMaze94(seed=94,size=23){
 if(!Number.isInteger(size)||size<9||size>41||size%2===0)throw Error('Invalid maze size');
 const random=random94(seed),cells=new Uint8Array(size*size).fill(1),stack=[[1,1]],open=[];cells[size+1]=0;
 const dirs=[[2,0],[-2,0],[0,2],[0,-2]];
 while(stack.length){const [x,z]=stack.at(-1),choices=dirs.map(([dx,dz])=>[x+dx,z+dz]).filter(([a,b])=>a>0&&b>0&&a<size-1&&b<size-1&&cells[b*size+a]);if(!choices.length){stack.pop();continue;}const [a,b]=choices[Math.floor(random()*choices.length)];cells[((z+b)/2)*size+(x+a)/2]=0;cells[b*size+a]=0;stack.push([a,b]);}
 // A few reconnecting corridors make repeated wandering less predictable.
 for(let z=2;z<size-2;z++)for(let x=2;x<size-2;x++)if(cells[z*size+x]&&random()<.045&&((!cells[z*size+x-1]&&!cells[z*size+x+1])||(!cells[(z-1)*size+x]&&!cells[(z+1)*size+x])))cells[z*size+x]=0;
 for(let z=1;z<size-1;z++)for(let x=1;x<size-1;x++)if(!cells[z*size+x])open.push([x,z]);
 return {size,cells,open,start:{x:CELL94*1.5,z:CELL94*1.5}};
}
export function cellOpen94(maze,x,z){return x>=0&&z>=0&&x<maze.size&&z<maze.size&&maze.cells[z*maze.size+x]===0;}
export function canStand94(maze,x,z,radius=.28){for(const dx of [-radius,radius])for(const dz of [-radius,radius])if(!cellOpen94(maze,Math.floor((x+dx)/CELL94),Math.floor((z+dz)/CELL94)))return false;return true;}
export function move94(maze,point,dx,dz){const steps=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.15));for(let i=0;i<steps;i++){if(canStand94(maze,point.x+dx/steps,point.z))point.x+=dx/steps;if(canStand94(maze,point.x,point.z+dz/steps))point.z+=dz/steps;}return point;}
export function path94(maze,start,end){
 const index=([x,z])=>z*maze.size+x,a=index(start),b=index(end),prev=new Int32Array(maze.cells.length).fill(-1),queue=[a];prev[a]=a;
 for(let q=0;q<queue.length&&prev[b]<0;q++){const at=queue[q],x=at%maze.size,z=Math.floor(at/maze.size);for(const [dx,dz]of [[1,0],[-1,0],[0,1],[0,-1]]){const nx=x+dx,nz=z+dz,n=nz*maze.size+nx;if(cellOpen94(maze,nx,nz)&&prev[n]<0){prev[n]=at;queue.push(n);}}}
 if(prev[b]<0)return [];const out=[];for(let at=b;at!==a;at=prev[at])out.push([at%maze.size,Math.floor(at/maze.size)]);return out.reverse();
}
export function fleshFrame94(data,width,height,time){
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const u=x/width*Math.PI*2,v=y/height*Math.PI*2;
  const fold=Math.sin(u*4+Math.sin(v*3+time*.65)*1.9+Math.sin(u-v+time*.24));
  const vein=Math.abs(Math.sin(v*5+Math.sin(u*3-time*.4)*1.3));
  const pore=((x*13+y*29+(x*y)%71)%31)/31,glow=.55+.1*Math.sin(time*1.1),ridge=Math.pow(Math.max(0,fold),2);
  const light=vein<.095?.15:(.32+.55*ridge+.12*pore)*glow;
  const i=(y*width+x)*4;data[i]=Math.round(36+190*light);data[i+1]=Math.round(2+20*light);data[i+2]=Math.round(7+25*light);data[i+3]=255;
 }
 return data;
}
