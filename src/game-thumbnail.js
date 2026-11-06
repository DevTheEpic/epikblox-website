import {sampleMapTexture,sampleMapSky} from './thumbnail-textures.js';
import {encodePNG} from './clothing-png.js';
import {expandTerrainMap} from '../epikblox-blank/public/procedural-terrain.js';
import {iterateTerrainFaces,iterateWaterTriangles,waterDepthAt} from '../epikblox-blank/public/terrain-shape.js';

export const THUMBNAIL_VERSION=6;
export const GAME_CAMERAS={
 crossroads:{eye:[50,34,16],target:[-55,20,110]},
 doomspire:{eye:[130,80,110],target:[0,108,-75]},
 'moon-falling':{eye:[220,145,240],target:[0,215,0]},
 fencing:{eye:[-65,18,165],target:[-19,7,110]},
 'midnight-sword-fight':{eye:[-55,22,190],target:[50,25,360]},
 'speeding-wall':{eye:[-150,16,75],target:[160,24,65]},
 'teapots-of-doom':{eye:[147,17,62],target:[10,9,0]},
 'terrian-test':{eye:[-53,33,73],target:[12,8,0]}
};
const sub=(a,b)=>a.map((v,i)=>v-b[i]),dot=(a,b)=>a.reduce((v,n,i)=>v+n*b[i],0),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],normal=a=>{const n=Math.hypot(...a)||1;return a.map(v=>v/n);};
function rotate([vx,vy,vz],[x,y,z,w]){const tx=2*(y*vz-z*vy),ty=2*(z*vx-x*vz),tz=2*(x*vy-y*vx);return [vx+w*tx+y*tz-z*ty,vy+w*ty+z*tx-x*tz,vz+w*tz+x*ty-y*tx];}
export function closeGameCamera(map){
 if(GAME_CAMERAS[map.gameId])return GAME_CAMERAS[map.gameId];
 const spawn=map.spawns?.[0]||[0,1,0];
 const nearby=(map.parts||[]).filter(p=>!['baseplate','spawn'].includes(p.id)&&p.s[1]>1&&Math.hypot(p.p[0]-spawn[0],p.p[2]-spawn[2])<120);
 const target=nearby.length?nearby.reduce((sum,p)=>sum.map((v,i)=>v+p.p[i]/nearby.length),[0,0,0]):[spawn[0],spawn[1]+4,spawn[2]-22];
 target[1]=Math.max(spawn[1]+3,Math.min(spawn[1]+18,target[1]));
 return {eye:[spawn[0]-18,spawn[1]+12,spawn[2]+28],target};
}

// Render the actual map geometry from a nearby perspective camera. Pixel work
// and output size are bounded; generated community thumbnails are saved once.
export async function renderGameThumbnail(input,{width=480,height=270,camera,textures}={}){
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<16||height<16||width>960||height>540)throw Error('Invalid thumbnail dimensions.');
 const map=expandTerrainMap(input);camera??=closeGameCamera(map);
 const forward=normal(sub(camera.target,camera.eye)),right=normal(cross(forward,[0,1,0])),up=cross(right,forward),focal=height/(2*Math.tan(Math.PI/6));
 const pixels=new Uint8ClampedArray(width*height*4),depth=new Float32Array(width*height);depth.fill(Infinity);
 const night=Number.isFinite(map.clockHour)?map.clockHour<6||map.clockHour>19:map.gameId==='midnight-sword-fight';
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=(y*width+x)*4,t=y/height;const direction=forward.map((f,k)=>f+right[k]*(x+.5-width/2)/focal+up[k]*(height/2-y-.5)/focal);const sky=textures?sampleMapSky(night?textures.night:textures.day,direction,!night):night?[20+12*t,28+15*t,53+24*t]:[102+75*t,169+47*t,218+24*t];pixels.set([...sky,255],i);}
 const skyColors=pixels.slice();
 const normalVector=normal,normalWater=r=>normal([-(r[0]*.3),1,-(r[1]*.3)]);
 const view=p=>{const v=sub(p,camera.eye);return [dot(v,right),dot(v,up),dot(v,forward)];};
 function triangle(world,color,{uv,texture,textureScale=1,water=false}={}){
  const n=normal(cross(sub(world[1],world[0]),sub(world[2],world[0]))),light=(night?.25:.6)+(night?.25:.4)*Math.abs(dot(n,normal([-.4,.9,.5]))),rgb=color.match(/[0-9a-f]{2}/gi).map(c=>parseInt(c,16)*light);
  let polygon=world.map((p,i)=>({p,v:view(p),uv:uv?.[i]||[0,0]})),clipped=[];
  for(let i=0;i<polygon.length;i++){const a=polygon[i],b=polygon[(i+1)%polygon.length],inside=a.v[2]>=.5,next=b.v[2]>=.5;if(inside)clipped.push(a);if(inside!==next){const t=(.5-a.v[2])/(b.v[2]-a.v[2]);clipped.push({p:a.p.map((v,k)=>v+(b.p[k]-v)*t),v:a.v.map((v,k)=>v+(b.v[k]-v)*t),uv:a.uv.map((v,k)=>v+(b.uv[k]-v)*t)});}}
  if(clipped.length<3||clipped.every(p=>p.v[2]>650))return;
  for(let j=1;j<clipped.length-1;j++){
   const vertices=[clipped[0],clipped[j],clipped[j+1]],points=vertices.map(({v})=>[width/2+focal*v[0]/v[2],height/2-focal*v[1]/v[2],1/v[2]]),[a,b,c]=points;
   const area=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1]);if(Math.abs(area)<1e-7)continue;
   const lod=texture?Math.max(0,Math.log2(Math.max(...[0,1,2].map(i=>{const next=(i+1)%3;return Math.hypot((vertices[i].uv[0]-vertices[next].uv[0])*texture[0].width,(vertices[i].uv[1]-vertices[next].uv[1])*texture[0].height)/Math.max(1,Math.hypot(points[i][0]-points[next][0],points[i][1]-points[next][1]));})))):0;
   const x0=Math.max(0,Math.floor(Math.min(a[0],b[0],c[0]))),x1=Math.min(width-1,Math.ceil(Math.max(a[0],b[0],c[0]))),y0=Math.max(0,Math.floor(Math.min(a[1],b[1],c[1]))),y1=Math.min(height-1,Math.ceil(Math.max(a[1],b[1],c[1])));
   for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
    const wa=((b[1]-c[1])*(x+.5-c[0])+(c[0]-b[0])*(y+.5-c[1]))/area,wb=((c[1]-a[1])*(x+.5-c[0])+(a[0]-c[0])*(y+.5-c[1]))/area,wc=1-wa-wb;
    if(wa<0||wb<0||wc<0)continue;const z=1/(wa*a[2]+wb*b[2]+wc*c[2]),index=y*width+x;if(z>=depth[index])continue;
    let tex=[255,255,255];
    if(texture){const u=(wa*a[2]*vertices[0].uv[0]+wb*b[2]*vertices[1].uv[0]+wc*c[2]*vertices[2].uv[0])*z,v=(wa*a[2]*vertices[0].uv[1]+wb*b[2]*vertices[1].uv[1]+wc*c[2]*vertices[2].uv[1])*z;tex=sampleMapTexture(texture,u,v,lod);}
    let shaded=rgb.map((c,k)=>c*tex[k]/255*(texture?textureScale:1));
    if(water&&textures){
     const point=[0,1,2].map(k=>(wa*a[2]*vertices[0].p[k]+wb*b[2]*vertices[1].p[k]+wc*c[2]*vertices[2].p[k])*z),ripple=tex.map(c=>c/127.5-1),normal=normalWater(ripple),viewDirection=normalVector(sub(camera.eye,point)),incidence=Math.max(0,dot(normal,viewDirection)),reflection=normal.map((v,k)=>2*incidence*v-viewDirection[k]),sky=sampleMapSky(night?textures.night:textures.day,reflection,!night),fresnel=.0204+.9796*(1-incidence)**5,deep=waterDepthAt(map.terrain,point[0],point[2]),shade=(.58+.42*Math.exp(-deep*.07))*(.97+ripple[1]*.045);
     shaded=[22,123,172].map((c,k)=>c*shade*(1-fresnel)+sky[k]*fresnel);
    }
    const fog=Math.min(.3,z/1600),i=index*4;for(let k=0;k<3;k++)pixels[i+k]=shaded[k]*(1-fog)+skyColors[i+k]*fog;depth[index]=z;
   }
  }
 }
 const corners=[[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]],faces=[[0,1,2,3],[1,5,6,2],[5,4,7,6],[4,0,3,7],[3,2,6,7],[4,5,1,0]];
 for(const original of (map.parts||[]).slice(0,5000)){
  // The moon thumbnail previews the real falling cycle at 60 seconds.
  const part={...original,p:original.visualPosition||original.p,s:original.visualSize||original.s,shape:original.visualShape??original.shape};
  if(part.behavior==='moon')part.p=[part.p[0],part.p[1]-600,part.p[2]];
  if(part.alpha<.1||!/^#[0-9a-f]{6}$/i.test(part.color))continue;
  const transform=v=>rotate(v.map((n,i)=>n*part.s[i]/2),part.q||[0,0,0,1]).map((v,i)=>v+part.p[i]);
  if(part.shape===0){
   const sphere=(lat,lon)=>[Math.sin(lat)*Math.cos(lon),Math.cos(lat),Math.sin(lat)*Math.sin(lon)];
   for(let lat=0;lat<8;lat++)for(let lon=0;lon<12;lon++){const a=lat*Math.PI/8,b=(lat+1)*Math.PI/8,c=lon*Math.PI/6,d=(lon+1)*Math.PI/6,pts=[sphere(a,c),sphere(b,c),sphere(b,d),sphere(a,d)].map(transform);triangle([pts[0],pts[1],pts[2]],part.color);triangle([pts[0],pts[2],pts[3]],part.color);}continue;
  }
  // EpikBlox's map renderer uses X-axis cylinders for shape 2 and Y-axis
  // cylinders for shape 3. Preserve the game's actual visual geometry.
  if(part.shape===2||part.shape===3){
   const cylinder=(height,angle)=>part.shape===2?[height,Math.cos(angle),Math.sin(angle)]:[Math.cos(angle),height,Math.sin(angle)];
   const center=height=>transform(part.shape===2?[height,0,0]:[0,height,0]);
   for(let step=0;step<20;step++){
    const a=step*Math.PI/10,b=(step+1)*Math.PI/10,pts=[cylinder(-1,a),cylinder(-1,b),cylinder(1,b),cylinder(1,a)].map(transform);
    triangle([pts[0],pts[1],pts[2]],part.color);triangle([pts[0],pts[2],pts[3]],part.color);
    triangle([center(-1),pts[1],pts[0]],part.color);triangle([center(1),pts[3],pts[2]],part.color);
   }continue;
  }
  const points=corners.map(transform);
  for(const [index,f] of faces.entries()){
   const face=[5,0,4,1,2,3][index],surface=part.surfaces?.[face]??(face===2&&part.surface==='studs'?3:0),texture=surface===3?textures?.studs:surface===4?textures?.inlets:null;
   const uv=f.map(i=>{const [x,y,z]=corners[i].map((v,k)=>v*part.s[k]/2),u=face===0?-z:face===1?z:face===5?-x:x,v=face===2?-z:face===3?z:y,w=face<2?part.s[2]:part.s[0],h=face===2||face===3?part.s[2]:part.s[1];return [(u+w/2)/2,(v+h/2)/4];});
   for(const order of [[0,1,2],[0,2,3]])triangle(order.map(i=>points[f[i]]),part.color,{texture,textureScale:2,uv:order.map(i=>uv[i])});
  }
 }
 if(map.terrain){const colors={grass:'#689c3d',sand:'#d7c594',rock:'#777b72',side:'#627146'};for(const face of iterateTerrainFaces(map.terrain,{mergeFlat:true,span:144})){const texture=textures?.[face.material];triangle(face.points,texture?'#bdbdbd':colors[face.material]||'#72845b',{texture,uv:face.points.map(v=>face.material==='side'?[(v[0]+v[2])/8,v[1]/16]:[-v[0]/16,-v[2]/16])});}for(const face of iterateWaterTriangles(map.terrain))triangle(face,'#167bac',{water:true,texture:textures?.water,uv:face.map(p=>[p[0]*.05,-p[2]*.05])});}
 return encodePNG({width,height,pixels});
}
