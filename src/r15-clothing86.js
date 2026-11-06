// Native R15 UVs refer to a full classic clothing template, not six projected
// R6 rectangles. Compose one opaque template per body color for server images.
export function r15ClothingTemplate(color,name,clothes,material=null){
 const width=585,height=559,pixels=new Uint8ClampedArray(width*height*4),rgb=color.replace('#','').match(/../g).map(x=>parseInt(x,16));
 const layers=[];if((name==='torso'||name.endsWith('leg'))&&clothes.pants)layers.push(clothes.pants);if((name==='torso'||name.endsWith('arm'))&&clothes.shirt)layers.push(clothes.shirt);
 const blend=(image,u,v,o)=>{const x=Math.max(0,Math.min(image.width-1,Math.floor(u*image.width))),y=Math.max(0,Math.min(image.height-1,Math.floor(v*image.height))),i=(y*image.width+x)*4,a=image.pixels[i+3]/255;for(let c=0;c<3;c++)pixels[o+c]=image.pixels[i+c]*a+pixels[o+c]*(1-a);};
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const o=(y*width+x)*4;pixels.set([...rgb,255],o);
  if(material){const i=((y%material.height)*material.width+x%material.width)*4;for(let c=0;c<3;c++)pixels[o+c]*=material.pixels[i+c]/255;}
  for(const image of layers)blend(image,(x+.5)/width,(y+.5)/height,o);
  if(name==='torso'&&clothes.tshirt&&x>=231&&x<359&&y>=74&&y<202)blend(clothes.tshirt,(x-231+.5)/128,(y-74+.5)/128,o);
 }
 return {width,height,pixels};
}
