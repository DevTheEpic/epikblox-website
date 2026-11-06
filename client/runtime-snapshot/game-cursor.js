import {CURSOR_ART} from './cursor-art.js';
export const GAME_CURSORS=Object.freeze(Object.fromEntries(Object.entries(CURSOR_ART).map(([key,art])=>[key,`url("${art.src}") ${art.hotspot} ${art.hotspot}, auto`])));
const captures=new WeakMap();
export const getGameCursorCapture=doc=>captures.get(doc)?.()||null;
export function installGameCursor(page=document){
 const root=page.documentElement,win=page.defaultView,style=page.createElement('style'),abort=new win.AbortController(),events={signal:abort.signal};
 // Native cursors move independently of game FPS. Only pointer lock/right-drag
 // draws a stationary image. Captures use position state without layout reads.
 style.textContent='html.epik-game-cursor,html.epik-game-cursor *,html.epik-game-cursor *::before,html.epik-game-cursor *::after{cursor:var(--epik-game-cursor)!important}html.epik-cursor-frozen,html.epik-cursor-frozen *,html.epik-cursor-frozen *::before,html.epik-cursor-frozen *::after{cursor:none!important}';
 page.head.append(style);root.classList.add('epik-game-cursor');
 const image=page.createElement('img');image.id='epik-locked-cursor';image.alt='';image.draggable=false;image.hidden=true;image.setAttribute('aria-hidden','true');
 image.style.cssText='position:fixed;left:0;top:0;pointer-events:none!important;z-index:2147483647;max-width:none!important;max-height:none!important;user-select:none;';page.body.append(image);
 const images=Object.fromEntries(Object.entries(CURSOR_ART).map(([key,art])=>{const img=new win.Image();img.src=art.src;return[key,img];}));
 let selected='arrow',centered=false,centerArt='locked',anchor=null,disposed=false,inside=false,lastX=win.innerWidth/2,lastY=win.innerHeight/2;
 function state(){
  const locked=!!page.pointerLockElement,frozen=locked||!!anchor,key=centered&&locked&&centerArt==='locked'?'locked':selected,art=CURSOR_ART[key];
  const x=centered&&locked?win.innerWidth/2:anchor?.x??lastX,y=centered&&locked?win.innerHeight/2:anchor?.y??lastY;
  return{key,art,x,y,frozen,visible:frozen||inside};
 }
 function paint(){
  if(disposed)return;const s=state();root.classList.toggle('epik-cursor-frozen',s.frozen);image.hidden=!s.frozen||!s.visible;
  if(image.hidden)return;
  if(image.getAttribute('src')!==s.art.src)image.src=s.art.src;
  image.style.width=s.art.size+'px';image.style.height=s.art.size+'px';image.style.transform=`translate3d(${Math.round(s.x-s.art.hotspot)}px,${Math.round(s.y-s.art.hotspot)}px,0)`;
 }
 function set(value){const next=CURSOR_ART[value]?value:Object.keys(GAME_CURSORS).find(key=>GAME_CURSORS[key]===value)||'arrow';if(next===selected&&root.style.getPropertyValue('--epik-game-cursor'))return;selected=next;root.style.setProperty('--epik-game-cursor',GAME_CURSORS[selected]);paint();}
 const move=e=>{if(e.pointerType==='touch'){inside=false;return;}inside=true;if(!page.pointerLockElement&&!anchor){lastX=e.clientX;lastY=e.clientY;}};
 win.addEventListener('pointermove',move,{...events,capture:true,passive:true});page.addEventListener('pointerdown',move,{...events,capture:true,passive:true});
 page.addEventListener('pointerout',e=>{if(!e.relatedTarget)inside=false;},{...events,capture:true});
 page.addEventListener('pointerlockchange',paint,events);win.addEventListener('resize',paint,events);
 const unfreeze=()=>{anchor=null;paint();};win.addEventListener('blur',()=>{inside=false;unfreeze();},events);
 captures.set(page,()=>{const s=state();return s.visible?{image:images[s.key],left:s.x-s.art.hotspot,top:s.y-s.art.hotspot,width:s.art.size,height:s.art.size}:null;});
 set('arrow');
 return{set,center(value,art='locked'){const next=art==='locked'?'locked':'selected';if(centered===!!value&&centerArt===next)return;centered=!!value;centerArt=next;paint();},freeze(x,y){inside=true;lastX=x;lastY=y;anchor={x,y};paint();},unfreeze,
 dispose(){if(disposed)return;disposed=true;captures.delete(page);abort.abort();image.remove();style.remove();root.classList.remove('epik-game-cursor','epik-cursor-frozen');root.style.removeProperty('--epik-game-cursor');}};
}
