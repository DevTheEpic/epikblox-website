import {readJSONResponse} from './json-response.js';
import {REPORT_REASONS} from './report-reasons.js';

export function createClassicMenu({root,resetInput=()=>{},onChange=()=>{},players=()=>[],playerName='',gameId='',getVolume=()=>1,setVolume=()=>{},leave=()=>{},settings,services={},fetcher=(...args)=>fetch(...args)}){
 const doc=root.ownerDocument,win=doc.defaultView,make=(tag,text)=>{const el=doc.createElement(tag);if(text!==undefined)el.textContent=text;return el;};
 const dock=make('div');dock.id='classic-menu-dock';
 const button=make('button');button.id='classic-menu-button';button.type='button';button.setAttribute('aria-label','MENU');button.setAttribute('aria-expanded','false');button.setAttribute('aria-controls','classic-menu-dialog');button.title='MENU (Esc)';
 // Preserve the original PNG perimeter; mask only the house and old caption.
 // Match each image's interior alpha. No generated or repainted texture is used.
 button.innerHTML='<svg viewBox="0 0 60 51" aria-hidden="true"><defs><mask id="classic-menu-icon-mask"><rect width="60" height="51" fill="white"/><rect x="15" y="10" width="34" height="37" fill="black"/></mask></defs><image href="/assets/ui-2013/SettingsButton_ovr.png" width="60" height="51" mask="url(#classic-menu-icon-mask)"/><rect x="15" y="10" width="34" height="37" fill="black" opacity=".8"/><text x="31" y="31" text-anchor="middle" fill="white" font-family="Arial,sans-serif" font-size="13" font-weight="bold">MENU</text></svg>';
 dock.append(button);root.append(dock);
 const overlay=make('div');overlay.id='classic-menu-overlay';overlay.hidden=true;
 const dialog=make('section');dialog.id='classic-menu-dialog';dialog.tabIndex=-1;dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-labelledby','classic-menu-title');overlay.append(dialog);root.append(overlay);
 let open=false,page='main',previousFocus=null,disposed=false,reporting=false,reportGeneration=0;
 const peers=new Map();
 const action=(label,callback,primary=false)=>{const b=make('button',label);b.type='button';if(primary)b.className='menu-primary';b.onclick=callback;return b;};
 function focusFirst(){(dialog.querySelector('button,input,select,textarea')||dialog).focus({preventScroll:true});}
 function setOpen(value){
  if(open===value)return;open=value;overlay.hidden=!open;root.dataset.menuOpen=String(open);button.setAttribute('aria-expanded',String(open));resetInput();
  if(open){previousFocus=doc.activeElement;if(doc.pointerLockElement)doc.exitPointerLock?.();for(const node of root.children){if(node===overlay||node===dock)continue;peers.set(node,node.inert);node.inert=true;}render('main');}
  else{reportGeneration++;for(const [node,inert] of peers)node.inert=inert;peers.clear();if(previousFocus?.isConnected)previousFocus.focus({preventScroll:true});}
  onChange(open);
 }
 function render(next){
  page=next;reportGeneration++;dialog.removeAttribute('style');delete dialog.dataset.purchase;dialog.replaceChildren();dialog.dataset.page=next;const title=make('h2',next==='main'?'Game Menu':next==='settings'?'Game Settings':next==='help'?'Game Instructions':next==='leave'?'Leave Game':'Report Abuse');title.id='classic-menu-title';dialog.append(title);
  if(next==='main'){
   const actions=make('div');actions.className='menu-actions';actions.append(action('Resume Game',()=>setOpen(false),true),action('Game Settings',()=>render('settings')));
   const grid=make('div');grid.className='menu-action-grid';
   grid.append(action('Help',()=>render('help')),action('Screenshot',()=>capture('screenshot')),action('Report Abuse',()=>renderReport()),action(services.capture?.recording?'Stop Recording':'Record Video',()=>capture('record')));
   actions.append(grid,action('Leave Game',()=>render('leave')));dialog.append(actions);
  }else if(next==='settings'){
   const label=make('label','Volume'),slider=make('input'),value=make('output');slider.id='classic-volume';slider.type='range';slider.min='0';slider.max='100';slider.step='1';slider.value=String(Math.round(getVolume()*100));label.htmlFor=slider.id;value.value=slider.value+'%';value.htmlFor=slider.id;
   slider.oninput=()=>{const n=Number(slider.value)/100;setVolume(n);settings?.set('volume',n);value.value=slider.value+'%';};dialog.append(label,slider,value);
   if(settings){
    selectSetting('Character & Camera Controls','controlMode',[['Classic','Classic'],['Mouse Lock Switch','Mouse Lock Switch']]);
    if(win.matchMedia?.('(any-pointer:coarse)').matches||win.navigator.maxTouchPoints>0)selectSetting('Touch Controls','touchMode',[['Thumbstick','Thumbstick'],['Follow Thumbstick','Follow Thumbstick'],['Click to Move','Click to Move']]);
    const row=make('div');row.className='menu-quality';const qlabel=make('label','Graphics Quality'),auto=make('input'),autoLabel=make('label','Auto'),quality=make('input'),out=make('output');
    quality.type='range';quality.min='1';quality.max='10';quality.step='1';quality.id='classic-graphics';quality.value=String(settings.value.graphics==='auto'?5:settings.value.graphics);qlabel.htmlFor=quality.id;auto.type='checkbox';auto.id='classic-graphics-auto';auto.checked=settings.value.graphics==='auto';autoLabel.htmlFor=auto.id;
    const update=()=>{quality.disabled=auto.checked;out.value=auto.checked?'Auto':quality.value;settings.set('graphics',auto.checked?'auto':Number(quality.value));};auto.onchange=update;quality.oninput=update;update();
    row.append(qlabel,auto,autoLabel,quality,out);dialog.append(row);
    selectSetting('After Capturing Video','captureMode',[['ask','Ask Me First'],['save','Save to My Computer']]);
   }
   const fullscreen=action(doc.fullscreenElement?'Exit Fullscreen':'Fullscreen',async()=>{
    try{if(doc.fullscreenElement)await doc.exitFullscreen();else await doc.documentElement.requestFullscreen();fullscreen.textContent=doc.fullscreenElement?'Exit Fullscreen':'Fullscreen';}catch{note.textContent='Fullscreen is unavailable in this browser.';}
   });fullscreen.disabled=!doc.documentElement.requestFullscreen;const note=make('p');note.setAttribute('role','status');if(!doc.documentElement.dataset.epikApp)dialog.append(fullscreen);dialog.append(note,action('Back',()=>render('main')));
  }else if(next==='help'){
   const dl=make('dl');for(const [key,value] of [['W A S D / arrows','Move / turn camera'],['Space / Jump','Jump'],['Right mouse / drag','Move camera'],['Mouse wheel / I O','Zoom camera'],['Shift','Toggle Mouse Lock (enable in Settings)'],['1–0','Equip tool'],['Backtick (`)','Open backpack'],['Tab','Expand player list'],['/ or Enter','Chat'],['Chat bubble button','Super Safe Chat'],['Escape','MENU'],['F1','Help'],['F9','Developer Console'],['F10 / Shift+F10','Graphics quality up / down'],['Touch controls','Joystick, jump and camera drag']])dl.append(make('dt',key),make('dd',value));dialog.append(dl,action('Developer Console',()=>{setOpen(false);services.console?.();}),action('Back',()=>render('main')));
  }else if(next==='leave'){
   if(services.capture?.recording){dialog.append(make('p','Finish your recording before leaving.'),action('Stop Recording',()=>capture('record')),action('Cancel',()=>render('main')));focusFirst();return;}
   dialog.append(make('p','Are you sure you want to leave the game?')); const buttons=make('div');buttons.className='menu-buttons';buttons.append(action('Leave',()=>leave()),action('Cancel',()=>render('main')));dialog.append(buttons);
  }
  focusFirst();
 }
 function selectSetting(label,key,choices){const el=make('select'),l=make('label',label);el.id='classic-setting-'+key;l.htmlFor=el.id;for(const [value,text]of choices){const o=make('option',text);o.value=value;el.append(o);}el.value=settings.value[key];el.onchange=()=>settings.set(key,el.value);dialog.append(l,el);}
 async function capture(kind){
  const service=services.capture;if(!service){custom('Capture',body=>body.append(make('p','Screen capture is unavailable in this browser.'),action('Back',()=>render('main'))));return;}
  // Close MENU before the next rendered frame is copied into the capture.
  setOpen(false);
  try{await (kind==='screenshot'?service.screenshot():service.toggleRecording());}catch(error){if(!disposed)services.notify?.('Capture',error.message);}
 }
 function custom(title,draw){setOpen(true);page='custom';reportGeneration++;dialog.removeAttribute('style');delete dialog.dataset.purchase;dialog.replaceChildren();dialog.dataset.page='custom';const h=make('h2',title);h.id='classic-menu-title';dialog.append(h);draw(dialog,{action,close:()=>setOpen(false),back:()=>render('main')});focusFirst();}
 function renderReport(chosen){
  render('report');const generation=reportGeneration;
  const form=make('form'),person=make('select'),reason=make('select'),note=make('textarea'),status=make('p');status.setAttribute('role','status');person.id='classic-report-player';reason.id='classic-report-reason';note.id='classic-report-note';note.maxLength=1000;note.rows=4;
  const available=players().filter(p=>p.name!==playerName&&Number.isSafeInteger(p.playerId)&&p.playerId>0);for(const p of available){const option=make('option',p.name);option.value=String(p.playerId);person.append(option);}if(chosen)person.value=String(chosen.playerId);
  for(const text of REPORT_REASONS)reason.append(make('option',text));
  for(const [text,input] of [['Which player?',person],['Type of abuse',reason],['Short description',note]]){const label=make('label',text);label.htmlFor=input.id;form.append(label,input);}
  const info=make('p','Reports are sent to EpikBlox moderators for review.');info.className='menu-note';form.append(info,status);
  const buttons=make('div');buttons.className='menu-buttons';const send=action('Submit',()=>{});send.type='submit';send.onclick=null;send.disabled=!available.length||reporting;buttons.append(send,action('Cancel',()=>render('main')));form.append(buttons);dialog.append(form);
  if(!available.length)status.textContent='There are no other players available to report.';
  form.onsubmit=async e=>{
   e.preventDefault();if(reporting||!person.value)return;reporting=true;send.disabled=true;status.textContent='Sending…';
   try{
    const response=await fetcher('/api/player-reports',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({playerId:Number(person.value),reason:reason.value,note:note.value,gameId})});const data=await readJSONResponse(response,'Report service');if(!response.ok)throw new Error(data.error||'Report could not be sent.');
    if(!disposed&&open&&generation===reportGeneration){form.replaceChildren(make('p','Thank you. Your report has been sent to the moderators.'),action('Back',()=>render('main')));focusFirst();}
   }catch(error){if(!disposed&&open&&generation===reportGeneration){status.textContent=error.message;send.disabled=false;}}
   finally{reporting=false;if(!disposed&&open&&page==='report'){const pending=dialog.querySelector('button[type=submit]');if(pending)pending.disabled=!dialog.querySelector('select')?.value;}}
  };
  focusFirst();
 }
 button.onclick=()=>setOpen(!open);
 const key=e=>{
  if(e.defaultPrevented)return;
  if(!e.repeat&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&!e.target.closest?.('input,textarea,select,[contenteditable="true"]')&&(e.key==='F12'||e.key==='PrintScreen')){e.preventDefault();capture(e.key==='F12'?'record':'screenshot');return;}
  if(e.key==='F9'&&!e.repeat){e.preventDefault();if(open&&dialog.dataset.page==='console')setOpen(false);else services.console?.();return;}
  if(e.key==='F1'&&!e.repeat){e.preventDefault();setOpen(true);render('help');return;}
  if(e.key==='Escape'&&!e.repeat){if(!open&&doc.getElementById('classic-inventory')?.dataset.open==='true')return;e.preventDefault();e.stopImmediatePropagation();if(open&&page!=='main')render('main');else setOpen(!open);return;}
  if(!open)return;
  if(e.key==='Tab'){
   const nodes=[...dialog.querySelectorAll('button,input,select,textarea,a[href]')].filter(node=>!node.disabled&&!node.hidden),first=nodes[0],last=nodes.at(-1);
   if(!nodes.length){e.preventDefault();dialog.focus();}else if(e.shiftKey&&(doc.activeElement===first||!dialog.contains(doc.activeElement))){e.preventDefault();last.focus();}else if(!e.shiftKey&&(doc.activeElement===last||!dialog.contains(doc.activeElement))){e.preventDefault();first.focus();}
  }
  // Prevent gameplay shortcuts from seeing keyboard events belonging to this dialog.
  e.stopImmediatePropagation();
 };
 // Bubble after form controls receive input; movement also checks the menu's state.
 win.addEventListener('keydown',key);
 return {get open(){return open;},showReport(p){setOpen(true);renderReport(p);},showPage(next){setOpen(true);render(['main','settings','help','leave'].includes(next)?next:'main');},custom,close:()=>setOpen(false),destroy(){disposed=true;reportGeneration++;if(open)setOpen(false);win.removeEventListener('keydown',key);dock.remove();overlay.remove();}};
}
