import * as T from 'three';

export const SURFACE_ATLAS_URL='/img/Surfaces.png?v=8';
// Five bands: studs, inlets, Xs, circles, mixed. Each band spans four rows.
// Source width need not be even; normalize crops to the same in-game density.
export function createSurfaceTexture(image,section,{cell=false,anisotropy=4}={}){
 if(!(image.width>0&&image.height>0)||!Number.isInteger(section)||section<0||section>4)throw new Error('Invalid surface strip.');
 const canvas=document.createElement('canvas');
 const side=Math.max(1,Math.round(image.width/2));
 canvas.width=cell?side:side*2;canvas.height=cell?side:side*4;
 canvas.getContext('2d').drawImage(image,0,section*image.height/5,
  cell?image.width/2:image.width,cell?image.height/20:image.height/5,
  0,0,canvas.width,canvas.height);
 const texture=new T.CanvasTexture(canvas);
 texture.colorSpace=T.NoColorSpace;
 texture.wrapS=texture.wrapT=T.RepeatWrapping;
 texture.magFilter=T.LinearFilter;
 texture.minFilter=T.LinearMipmapLinearFilter;
 texture.anisotropy=anisotropy;
 return texture;
}
