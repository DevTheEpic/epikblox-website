(() => {
  'use strict';

  const storageKey = 'epik.new.theme';
  const connectedButtons = new WeakSet();
  const updateButtons = new Set();
  let theme = 'white';

  // This classic script runs in the head, before the page can paint.
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved === 'white' || saved === 'black') theme = saved;
  } catch {
    // Storage may be unavailable in private or restricted browsers.
  }

  function applyTheme() {
    document.documentElement.dataset.epikTheme = theme;
    document.documentElement.style.colorScheme = theme === 'black' ? 'dark' : 'light';
  }

  applyTheme();

  function connectButton() {
    const buttons = new Set([
      document.getElementById('new-theme-toggle'),
      document.getElementById('site-theme-toggle'),
      ...(document.querySelectorAll?.('[data-epik-theme-toggle]') || [])
    ]);
    for (const button of buttons) {
      if (!button || connectedButtons.has(button)) continue;
      connectedButtons.add(button);

      function updateButton() {
        const black = theme === 'black';
        button.textContent = black ? 'White theme' : 'Black theme';
        // Keep the accessible toggle name stable; pressed means black is active.
        button.setAttribute('aria-label', 'Black theme');
        button.setAttribute('aria-pressed', String(black));
        button.title = black
          ? 'Black theme is on. Switch to white theme.'
          : 'Black theme is off. Switch to black theme.';
      }

      updateButtons.add(updateButton);
      updateButton();
      button.addEventListener('click', () => {
        theme = theme === 'black' ? 'white' : 'black';
        applyTheme();
        updateButtons.forEach(update => update());
        try {
          localStorage.setItem(storageKey, theme);
        } catch {
          // The button still works for this page when preferences cannot save.
        }
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', connectButton, {once: true});
  } else {
    connectButton();
  }

  // Unbuilt pages can fetch their shared navbar after DOM ready.
  document.addEventListener('epik:navigation-ready', connectButton);
})();

(() => {
 'use strict';
 if(window.epikDisplayShortcuts129)return;
 const doc=document,win=window,native=win.epikFullscreen;
 const abort=new AbortController(),options={capture:true,signal:abort.signal};
 let runtime=null,hidden=false,toast=null,style=null,timer=0,fullscreen=false,initializing=!!native,stop=()=>{};
 function clearNotice(){clearTimeout(timer);timer=0;if(toast){toast.hidden=true;toast.textContent='';}}
 function notice(message){
  if(!doc.body)return;
  if(!toast){toast=doc.createElement('div');toast.id='epik-shortcut-toast129';toast.setAttribute('role','status');toast.setAttribute('aria-live','polite');doc.body.append(toast);}
  clearTimeout(timer);toast.textContent=message;toast.hidden=false;timer=setTimeout(clearNotice,6000);
 }
 function setHidden(value){
  hidden=!!value;
  doc.documentElement.classList.toggle('epik-gui-hidden129',hidden);
  if(hidden)doc.documentElement.dataset.epikGuiHidden='true';else delete doc.documentElement.dataset.epikGuiHidden;
 }
 function toggleGUI(){
  if(!runtime?.canvas?.isConnected||runtime.joined===false)return;
  if(!hidden){runtime.hud?.menu?.close();doc.activeElement?.blur?.();setHidden(true);notice('Press F10 to regain GUI');}
  else{setHidden(false);clearNotice();}
 }
 function syncFullscreen(value){
  const next=!!value;
  if(!initializing&&next&&!fullscreen)notice('Press F11 to exit Fullscreen');
  if(!next&&fullscreen&&toast?.textContent==='Press F11 to exit Fullscreen')clearNotice();
  fullscreen=next;
 }
 function ready(){
  if(style)return;
  style=doc.createElement('style');style.textContent=`
   #epik-shortcut-toast129{position:fixed;z-index:2147483647;left:50%;top:max(24px,env(safe-area-inset-top));transform:translateX(-50%);max-width:calc(100vw - 32px);padding:13px 20px;border:1px solid #ffffff30;border-radius:10px;background:#202124ed;color:#fff;font:500 15px/1.4 Arial,sans-serif;text-align:center;box-shadow:0 4px 20px #0003;pointer-events:none!important;visibility:visible!important}
   #epik-shortcut-toast129[hidden]{display:none!important}
   html.epik-gui-hidden129 body *:not([data-epik-game-canvas129]):not(#epik-shortcut-toast129){visibility:hidden!important;pointer-events:none!important}
   html.epik-gui-hidden129 [data-epik-game-canvas129]{visibility:visible!important;pointer-events:auto!important}
  `;doc.head.append(style);
  if(native){stop=native.subscribe(syncFullscreen);native.state().then(value=>{fullscreen=!!value;initializing=false;}).catch(()=>{initializing=false;});}
  else fullscreen=!!doc.fullscreenElement;
 }
 const key=event=>{
  if(event.ctrlKey||event.metaKey||event.altKey||event.shiftKey)return;
  if(event.key==='F11'&&!native){
   event.preventDefault();event.stopImmediatePropagation();if(event.repeat)return;
   Promise.resolve().then(()=>doc.fullscreenElement?doc.exitFullscreen():doc.documentElement.requestFullscreen()).catch(()=>notice('Fullscreen is unavailable.'));return;
  }
  if(event.key==='F10'&&runtime){event.preventDefault();event.stopImmediatePropagation();if(!event.repeat)toggleGUI();return;}
  if(hidden&&['Escape','Tab','F1','F9','Enter','/','`'].includes(event.key)){event.preventDefault();event.stopImmediatePropagation();}
 };
 win.addEventListener('keydown',key,options);
 win.addEventListener('epik-toggle-gui129',toggleGUI,{signal:abort.signal});
 doc.addEventListener('fullscreenchange',()=>syncFullscreen(!!doc.fullscreenElement),{signal:abort.signal});
 const api=Object.freeze({
  bindGame(value){if(runtime===value)return;api.clearGame(runtime);runtime=value;runtime?.canvas?.setAttribute('data-epik-game-canvas129','');},
  clearGame(value){if(value!==runtime)return;runtime?.canvas?.removeAttribute('data-epik-game-canvas129');runtime=null;setHidden(false);clearNotice();},
  get hidden(){return hidden;},
  destroy(){api.clearGame(runtime);stop();abort.abort();toast?.remove();style?.remove();delete win.epikDisplayShortcuts129;}
 });
 win.epikDisplayShortcuts129=api;
 if(doc.readyState==='loading')doc.addEventListener('DOMContentLoaded',ready,{once:true,signal:abort.signal});else ready();
 win.addEventListener('pagehide',event=>{if(event.persisted){setHidden(false);clearNotice();}else api.destroy();},{signal:abort.signal});
})();
