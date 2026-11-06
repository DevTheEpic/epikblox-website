import * as T from 'three';

export const SURFACE_ATLAS_URL='/img/Surfaces-E101.png?v=101';
// Five bands: studs, inlets, Xs, circles, mixed. Each band spans four rows.
// Source width need not be even; normalize crops to the same in-game density.
export function createSurfaceTexture(image,section,{cell=false,anisotropy=4}={}){
 if(!(image.width>0&&image.height>0)||!Number.isInteger(section)||section<0||section>4)throw new Error('Invalid surface strip.');
 const half=image.height/2;
 const canvas=document.createElement('canvas');
 const side=Math.max(1,Math.round(image.width/2));
 canvas.width=cell?side:side*2;canvas.height=cell?side:side*4;
 canvas.getContext('2d').drawImage(image,0,section*half/5,
  cell?image.width/2:image.width,cell?half/20:half/5,
  0,0,canvas.width,canvas.height);
 const texture=new T.CanvasTexture(canvas);
 texture.colorSpace=T.NoColorSpace;
 texture.wrapS=texture.wrapT=T.RepeatWrapping;
 texture.magFilter=T.LinearFilter;
 texture.minFilter=T.LinearMipmapLinearFilter;
 texture.anisotropy=anisotropy;
 const normalCanvas=canvas.cloneNode();normalCanvas.getContext('2d').drawImage(image,0,half+section*half/5,cell?image.width/2:image.width,cell?half/20:half/5,0,0,canvas.width,canvas.height);const normal=new T.CanvasTexture(normalCanvas);normal.colorSpace=T.NoColorSpace;normal.wrapS=normal.wrapT=T.RepeatWrapping;normal.magFilter=T.LinearFilter;normal.minFilter=T.LinearMipmapLinearFilter;normal.anisotropy=anisotropy;texture.userData.surfaceNormal=normal;
 return texture;
}
