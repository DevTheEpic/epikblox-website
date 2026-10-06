export const GAME_CURSORS=Object.freeze({
  arrow:'url("/assets/2008/ArrowCursor.png") 40 40, default',
  gun:'url("/assets/2008/GunCursor.png") 40 40, crosshair',
  wait:'url("/assets/2008/GunWaitCursor.png") 40 40, crosshair'
});
export function installGameCursor(page=document){
  const root=page.documentElement,style=page.createElement('style');
  style.textContent='html.epik-game-cursor,html.epik-game-cursor *,html.epik-game-cursor *::before,html.epik-game-cursor *::after{cursor:var(--epik-game-cursor)!important}';
  page.head.append(style);root.classList.add('epik-game-cursor');let previous='';
  const set=value=>{const cursor=GAME_CURSORS[value]||value;if(cursor===previous)return;previous=cursor;root.style.setProperty('--epik-game-cursor',cursor);};
  set('arrow');return {set,dispose(){style.remove();root.classList.remove('epik-game-cursor');root.style.removeProperty('--epik-game-cursor');}};
}
