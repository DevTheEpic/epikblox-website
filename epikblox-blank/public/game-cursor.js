import {CURSOR_ART} from './cursor-art.js';

export const GAME_CURSORS=Object.freeze(Object.fromEntries(Object.entries(CURSOR_ART).map(([key,art])=>[key,`url("${art.src}") ${art.hotspot} ${art.hotspot}, none`])));

export function installGameCursor(page=document){
 const root=page.documentElement,win=page.defaultView,style=page.createElement('style'),abort=new win.AbortController(),events={signal:abort.signal};
 // A DOM cursor stays visible at viewport edges, where browsers can reject an
 // oversized native image cursor. It also becomes part of game captures.
 style.textContent='html.epik-game-cursor,html.epik-game-cursor *,html.epik-game-cursor *::before,html.epik-game-cursor *::after{cursor:none!important}';
 page.head.append(style);root.classList.add('epik-game-cursor');
 const image=page.createElement('img');image.id='epik-locked-cursor';image.alt='';image.draggable=false;image.hidden=true;image.setAttribute('aria-hidden','true');
 image.style.cssText='position:fixed;pointer-events:none!important;z-index:2147483647;max-width:none!important;max-height:none!important;user-select:none;';page.body.append(image);
 let selected='arrow',centered=false,centerArt='locked',anchor=null,disposed=false,inside=false,lastX=win.innerWidth/2,lastY=win.innerHeight/2;
 function paint(){
  if(disposed)return;
  const frozen=!!page.pointerLockElement||!!anchor,art=CURSOR_ART[centered&&page.pointerLockElement?centerArt:selected];
  const visible=frozen||inside;
  root.classList.toggle('epik-cursor-frozen',frozen);image.hidden=!visible;image.style.display=visible?'block':'none';
  if(!visible)return;
  if(image.getAttribute('src')!==art.src)image.src=art.src;
  const x=centered&&page.pointerLockElement?win.innerWidth/2:anchor?.x??lastX,y=centered&&page.pointerLockElement?win.innerHeight/2:anchor?.y??lastY;
  image.style.width=art.size+'px';image.style.height=art.size+'px';image.style.left=Math.round(x-art.hotspot)+'px';image.style.top=Math.round(y-art.hotspot)+'px';
 }
 function set(value){const next=CURSOR_ART[value]?value:Object.keys(GAME_CURSORS).find(key=>GAME_CURSORS[key]===value)||'arrow';if(next===selected&&root.style.getPropertyValue('--epik-game-cursor'))return;selected=next;root.style.setProperty('--epik-game-cursor',GAME_CURSORS[selected]);paint();}
 const move=e=>{if(e.pointerType==='touch'){inside=false;paint();return;}inside=true;if(!page.pointerLockElement&&!anchor){lastX=e.clientX;lastY=e.clientY;}paint();};
 win.addEventListener('pointermove',move,{...events,capture:true});page.addEventListener('pointerdown',move,{...events,capture:true});
 page.addEventListener('pointerout',e=>{if(!e.relatedTarget){inside=false;paint();}},{...events,capture:true});
 page.addEventListener('pointerlockchange',paint,events);win.addEventListener('resize',paint,events);
 const unfreeze=()=>{anchor=null;paint();};win.addEventListener('blur',()=>{inside=false;unfreeze();},events);
 set('arrow');
 return {set,center(value,art='locked'){const next=art==='arrow'?'arrow':'locked';if(centered===!!value&&centerArt===next)return;centered=!!value;centerArt=next;paint();},freeze(x,y){inside=true;lastX=x;lastY=y;anchor={x,y};paint();},unfreeze,
  dispose(){if(disposed)return;disposed=true;abort.abort();image.remove();style.remove();root.classList.remove('epik-game-cursor','epik-cursor-frozen');root.style.removeProperty('--epik-game-cursor');}
 };
}
