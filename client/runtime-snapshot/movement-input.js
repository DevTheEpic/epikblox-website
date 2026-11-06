export function attachMovementInput({target=window,canvas,keys,onJump,blocked=()=>false,onTextFocus=()=>keys.clear()}){
 const editable=element=>!!element&&(element.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(element.tagName)||element.closest?.('[contenteditable="true"]'));
 const down=event=>{
  if(blocked()||event.defaultPrevented||editable(event.target))return;
  if(/^Key[WASD]$/.test(event.code)){event.preventDefault();keys.add(event.code);}
  if(event.code==='Space'){
   // Space must still activate a keyboard-focused interface button.
   if(event.target?.closest?.('button,[role="button"],a[href]'))return;
   event.preventDefault();if(!event.repeat)onJump();
  }
 };
 const up=event=>keys.delete(event.code);
 const focusInput=event=>{if(editable(event.target))onTextFocus();};
 const focus=()=>canvas.focus({preventScroll:true});
 canvas.tabIndex=0;
 // GUI buttons may stop propagation. Held keys must still release, and WASD
 // must keep working when a toolbar, chat-history or player-list button focuses.
 const capture={capture:true};
 target.addEventListener('keydown',down,capture);target.addEventListener('keyup',up,capture);target.addEventListener('focusin',focusInput);
 canvas.addEventListener('pointerdown',focus);
 return ()=>{target.removeEventListener('keydown',down,capture);target.removeEventListener('keyup',up,capture);target.removeEventListener('focusin',focusInput);canvas.removeEventListener('pointerdown',focus);};
}
