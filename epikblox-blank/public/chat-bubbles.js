import * as T from 'three';

const FONT='16px EpikFont,Arial,sans-serif',LINE=18,PAD=12,TAIL=14;
export function layoutBubble(text,measure,maxWidth=230){
 const limit=maxWidth-PAD*2,lines=[];let line='';
 for(const word of String(text).trim().split(/\s+/u)){
  if(line&&measure(line+' '+word)<=limit){line+=' '+word;continue;}
  if(line){lines.push(line);line='';}
  for(const letter of word){if(line&&measure(line+letter)>limit){lines.push(line);line='';}line+=letter;}
 }
 if(line)lines.push(line);
 return{lines,width:Math.min(maxWidth,Math.max(50,...lines.map(measure).map(w=>Math.ceil(w)+PAD*2))),height:lines.length*LINE+16};
}
// The notification image already contains a tail. Its bottom centre is not a
// straight edge: stretching that region creates a thick, distorted lower rim.
// Reuse its top corners/edge, mirrored below, at the original compact UI scale.
export function drawBubbleFrame(ctx,image,x,y,width,height){
 const corner=10,sourceCorner=18;
 ctx.drawImage(image,sourceCorner,sourceCorner,95-sourceCorner*2,30,x+corner,y+corner,width-corner*2,height-corner*2);
 ctx.drawImage(image,0,sourceCorner,sourceCorner,30,x,y+corner,corner,height-corner*2);
 ctx.drawImage(image,95-sourceCorner,sourceCorner,sourceCorner,30,x+width-corner,y+corner,corner,height-corner*2);
 function edge(){
  ctx.drawImage(image,0,0,sourceCorner,sourceCorner,0,0,corner,corner);
  ctx.drawImage(image,sourceCorner,0,95-sourceCorner*2,sourceCorner,corner,0,width-corner*2,corner);
  ctx.drawImage(image,95-sourceCorner,0,sourceCorner,sourceCorner,width-corner,0,corner,corner);
 }
 ctx.save();ctx.translate(x,y);edge();ctx.restore();
 ctx.save();ctx.translate(x,y+height);ctx.scale(1,-1);edge();ctx.restore();
}
export function createChatBubbles({camera,getActor,getSelfId,document:doc=globalThis.document,loadImage=url=>new T.ImageLoader().loadAsync(url)}){
 const win=doc.defaultView,scene=new T.Scene(),view=new T.OrthographicCamera(0,1,1,0,.1,10);view.position.z=1;
 const bubbles=new Map(),point=new T.Vector3();let width=0,height=0,art=null,loading=false,disposed=false;
 function remove(id){const entry=bubbles.get(id);if(!entry)return;entry.sprite.removeFromParent();entry.texture.dispose();entry.sprite.material.dispose();bubbles.delete(id);}
 function clear(){for(const id of bubbles.keys())remove(id);}
 function loadArt(){if(loading)return;loading=true;Promise.all(['chatBubble_white_notify_bkg.png','chatBubble_white_tail.png'].map(name=>loadImage('/assets/ui-2013/'+name))).then(images=>{if(disposed)return;art=images;for(const entry of bubbles.values())entry.dirty=true;}).catch(()=>{});}
 function add(id,text,now=performance.now()){
  if(disposed)return;let entry=bubbles.get(id);
  if(!entry){
   if(bubbles.size>=24)remove(bubbles.keys().next().value);
   const canvas=doc.createElement('canvas'),ctx=canvas.getContext('2d');if(!ctx)return;
   const texture=new T.CanvasTexture(canvas);texture.colorSpace=T.SRGBColorSpace;texture.generateMipmaps=false;texture.minFilter=T.LinearFilter;
   const sprite=new T.Sprite(new T.SpriteMaterial({map:texture,transparent:true,depthTest:false,depthWrite:false,toneMapped:false}));sprite.center.set(.5,0);sprite.frustumCulled=false;
   entry={canvas,ctx,texture,sprite,lines:[],dirty:true};bubbles.set(id,entry);scene.add(sprite);loadArt();
  }
  entry.lines.push({text:String(text).slice(0,160),expires:now+10000});if(entry.lines.length>3)entry.lines.shift();entry.dirty=true;
 }
 function raster(entry){
  const {canvas,ctx}=entry;ctx.font=FONT;
  const layouts=entry.lines.map(line=>layoutBubble(line.text,text=>ctx.measureText(text).width,Math.max(90,Math.min(230,width-16))));
  const w=Math.max(...layouts.map(l=>l.width)),h=layouts.reduce((sum,l)=>sum+l.height+2,TAIL-2);
  if(canvas.width!==w*2||canvas.height!==h*2){entry.texture.dispose();canvas.width=w*2;canvas.height=h*2;}
  ctx.setTransform(2,0,0,2,0,0);ctx.font=FONT;ctx.textAlign='center';ctx.textBaseline='middle';
  let y=0;
  for(const [i,layout] of layouts.entries()){
   const x=(w-layout.width)/2;
   if(art)drawBubbleFrame(ctx,art[0],x,y,layout.width,layout.height);
   else{ctx.fillStyle='#fff';ctx.strokeStyle='#777';ctx.lineWidth=2;ctx.beginPath();ctx.roundRect(x+2,y+2,layout.width-4,layout.height-4,10);ctx.fill();ctx.stroke();}
   if(i===layouts.length-1){if(art)ctx.drawImage(art[1],(w-20)/2,y+layout.height-6,20,20);else{ctx.beginPath();ctx.moveTo(w/2-8,y+layout.height-2);ctx.lineTo(w/2,y+layout.height+TAIL-2);ctx.lineTo(w/2+8,y+layout.height-2);ctx.fill();ctx.stroke();}}
   ctx.fillStyle='#222';layout.lines.forEach((text,row)=>ctx.fillText(text,w/2,y+8+LINE*(row+.5)));y+=layout.height+2;
  }
  entry.sprite.scale.set(w,h,1);entry.texture.needsUpdate=true;entry.dirty=false;
 }
 function update(now=performance.now()){
  if(disposed)return;
  if(width!==win.innerWidth||height!==win.innerHeight){width=win.innerWidth;height=win.innerHeight;view.right=width;view.top=height;view.updateProjectionMatrix();for(const entry of bubbles.values())entry.dirty=true;}
  camera.updateMatrixWorld();
  for(const [id,entry] of bubbles){
   while(entry.lines[0]?.expires<=now){entry.lines.shift();entry.dirty=true;}
   const actor=getActor(id);if(!actor||!entry.lines.length){remove(id);continue;}
   point.copy(actor.headPoint);point.y+=1;actor.root.localToWorld(point);const distance=point.distanceTo(camera.position);point.project(camera);
   entry.sprite.visible=!(id===getSelfId()&&!actor.root.visible)&&distance<=100&&point.z>=-1&&point.z<=1&&Math.abs(point.x)<=1&&Math.abs(point.y)<=1;
   if(!entry.sprite.visible)continue;
   if(entry.dirty)raster(entry);
   entry.sprite.position.set((point.x+1)*width/2,(point.y+1)*height/2,0);
  }
 }
 return{add,update,clear,render(renderer){if(disposed||!bubbles.size)return;const before=renderer.autoClear;renderer.autoClear=false;try{renderer.render(scene,view);}finally{renderer.autoClear=before;}},dispose(){disposed=true;clear();}};
}
