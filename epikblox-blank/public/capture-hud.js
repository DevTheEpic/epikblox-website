import html2canvas from 'html2canvas';
import {CAPTURE_WIDTH,CAPTURE_HEIGHT} from './capture-profile.js';

export function prepareCaptureDocument(clone,width,height){
 // Removing the in-flow WebGL canvas leaves only fixed-position GUI. Without
 // an explicit viewport the cloned body's height becomes zero; its inherited
 // overflow:hidden then clips away chat, usernames and the rest of the GUI.
 for(const root of [clone.documentElement,clone.body]){
  for(const [property,value] of Object.entries({background:'transparent',width:width+'px',height:height+'px','min-height':height+'px',margin:'0',padding:'0',overflow:'visible','box-sizing':'border-box'}))root.style.setProperty(property,value,'important');
 }
}

// Loaded only when the player requests a screenshot or recording. The game
// canvas is copied separately inside its render frame; this layer is HUD only.
export function createCaptureHUD({doc=document,gameCanvas=doc.querySelector('canvas'),render=html2canvas,fetcher=(...args)=>fetch(...args)}={}){
 const win=doc.defaultView,svgImages=new Map();let cache=null,pending=null,dirty=true,disposed=false,next=0;
 async function prepareClone(clone){
  prepareCaptureDocument(clone,win.innerWidth,win.innerHeight);
  // Nested SVG images lose relative URLs when html2canvas serializes the SVG
  // into a data URL. Embed the original MENU/joystick art in that copy only.
  await Promise.all([...clone.querySelectorAll('svg image')].map(async image=>{
   const href=image.getAttribute('href')||image.getAttribute('xlink:href');if(!href||href.startsWith('data:'))return;
   const url=new URL(href,doc.baseURI);if(url.origin!==new URL(doc.baseURI).origin)return;
   if(!svgImages.has(url.href))svgImages.set(url.href,(async()=>{
    const response=await fetcher(url.href,{cache:'force-cache',signal:AbortSignal.timeout(5000)});if(!response.ok)throw Error('Interface image could not load.');
    const bytes=new Uint8Array(await response.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
    return 'data:'+(response.headers.get('Content-Type')||'image/png')+';base64,'+win.btoa(binary);
   })().catch(error=>{svgImages.delete(url.href);throw error;}));
   const data=await svgImages.get(url.href);image.setAttribute('href',data);image.setAttributeNS('http://www.w3.org/1999/xlink','href',data);
  }));
 }
 const observer=new win.MutationObserver(changes=>{
  if(changes.some(change=>!change.target.closest?.('.html2canvas-container,#epik-locked-cursor')&&!(change.type==='childList'&&[...change.addedNodes,...change.removedNodes].every(n=>n.nodeType!==1||n.matches?.('.html2canvas-container')))))dirty=true;
 });observer.observe(doc.body,{subtree:true,childList:true,characterData:true,attributes:true});
 const resize=()=>{dirty=true;};win.addEventListener('resize',resize);doc.addEventListener('scroll',resize,true);doc.addEventListener('input',resize,true);
 function snapshot({force=false}={}){
  if(disposed)return Promise.resolve(null);
  // A screenshot requested during an older video snapshot must wait for a new
  // snapshot, so a just-arrived chat message or changed username is included.
  if(pending)return force?pending.then(()=>snapshot({force:true}),()=>snapshot({force:true})):pending;
  if(!force&&(!dirty||win.performance.now()<next))return Promise.resolve(cache);
  dirty=false;const started=win.performance.now(),existingFrames=new Set(doc.querySelectorAll('.html2canvas-container'));
  pending=Promise.resolve().then(()=>render(doc.body,{backgroundColor:null,logging:false,allowTaint:false,useCORS:true,imageTimeout:5000,
   width:win.innerWidth,height:win.innerHeight,windowWidth:win.innerWidth,windowHeight:win.innerHeight,scrollX:0,scrollY:0,scale:Math.min(1,CAPTURE_WIDTH/win.innerWidth,CAPTURE_HEIGHT/win.innerHeight),
   ignoreElements:element=>element===gameCanvas||['VIDEO','AUDIO','IFRAME','SCRIPT'].includes(element.tagName)||element.id==='epik-locked-cursor',
   onclone:prepareClone
  })).then(canvas=>{if(!disposed)cache=canvas;return disposed?null:cache;}).catch(error=>{dirty=true;throw error;}).finally(()=>{
   next=win.performance.now()+Math.min(750,Math.max(250,(win.performance.now()-started)*2));pending=null;
   for(const frame of doc.querySelectorAll('.html2canvas-container'))if(!existingFrames.has(frame))frame.remove();
  });
  return pending;
 }
 return{snapshot,dispose(){disposed=true;observer.disconnect();win.removeEventListener('resize',resize);doc.removeEventListener('scroll',resize,true);doc.removeEventListener('input',resize,true);cache=null;svgImages.clear();}};
}
