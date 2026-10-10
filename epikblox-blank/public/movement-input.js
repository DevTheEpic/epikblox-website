export function attachMovementInput({target=window,canvas,keys,onJump,blocked=()=>false}){
 const editable=element=>!!element&&(element.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(element.tagName));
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
 const focus=()=>canvas.focus({preventScroll:true});
 canvas.tabIndex=0;
 target.addEventListener('keydown',down);target.addEventListener('keyup',up);
 canvas.addEventListener('pointerdown',focus);
 return ()=>{target.removeEventListener('keydown',down);target.removeEventListener('keyup',up);canvas.removeEventListener('pointerdown',focus);};
}
