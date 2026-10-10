import html2canvas from 'html2canvas';
import {CAPTURE_WIDTH,CAPTURE_HEIGHT} from './capture-profile.js';

// Loaded only when the player requests a screenshot or recording. The game
// canvas is copied separately inside its render frame; this layer is HUD only.
export function createCaptureHUD({doc=document,render=html2canvas}={}){
 const win=doc.defaultView;let cache=null,pending=null,dirty=true,disposed=false,next=0,cooldown=500;
 const observer=new win.MutationObserver(changes=>{
  if(changes.some(change=>!change.target.closest?.('.html2canvas-container,#epik-locked-cursor')&&!(change.type==='childList'&&[...change.addedNodes,...change.removedNodes].every(n=>n.nodeType!==1||n.matches?.('.html2canvas-container')))))dirty=true;
 });observer.observe(doc.body,{subtree:true,childList:true,characterData:true,attributes:true});
 const resize=()=>{dirty=true;};win.addEventListener('resize',resize);
 function snapshot({force=false}={}){
  if(disposed)return Promise.resolve(null);if(pending)return pending;
  if(!force&&(!dirty||win.performance.now()<next))return Promise.resolve(cache);
  dirty=false;const started=win.performance.now();
  pending=render(doc.body,{backgroundColor:null,logging:false,allowTaint:false,useCORS:true,imageTimeout:5000,
   width:win.innerWidth,height:win.innerHeight,windowWidth:win.innerWidth,windowHeight:win.innerHeight,scrollX:0,scrollY:0,scale:Math.min(1,CAPTURE_WIDTH/win.innerWidth,CAPTURE_HEIGHT/win.innerHeight),
   ignoreElements:element=>['CANVAS','VIDEO','AUDIO','IFRAME','SCRIPT'].includes(element.tagName)||element.id==='epik-locked-cursor',
   onclone:clone=>{clone.documentElement.style.setProperty('background','transparent','important');clone.body.style.setProperty('background','transparent','important');}
  }).then(canvas=>{if(!disposed)cache=canvas;return disposed?null:cache;}).finally(()=>{cooldown=Math.max(500,(win.performance.now()-started)*8);next=win.performance.now()+cooldown;pending=null;});
  return pending;
 }
 return{snapshot,dispose(){disposed=true;observer.disconnect();win.removeEventListener('resize',resize);cache=null;}};
}
