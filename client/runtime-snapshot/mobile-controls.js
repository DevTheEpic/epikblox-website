export function createMobileControls(onMove,{mode='Thumbstick'}={}) {
  const root = document.createElement('div');
  root.id = 'mobile-controls';

  root.innerHTML = `
    <style>
      #mobile-controls {
        position:fixed;
        inset:0;
        z-index:6;
        pointer-events:none;
        --size:120px;
        --left:60px;
        --right:50px;
        --bottom:90px;
      }

      #mobile-controls[hidden], #mobile-controls button[hidden] {
        display:none;
      }

      #mobile-controls button {
        position:absolute;
        width:var(--size);
        height:var(--size);
        padding:0;
        border:0;
        border-radius:50%;
        background:none;
        touch-action:none;
        user-select:none;
        -webkit-user-select:none;
        -webkit-tap-highlight-color:transparent;
        pointer-events:auto;
      }

      #mobile-controls button:focus-visible {
        outline:2px solid white;
        outline-offset:4px;
      }

      #mobile-stick {
        left:calc(var(--left) + env(safe-area-inset-left,0px));
        bottom:calc(var(--bottom) + env(safe-area-inset-bottom,0px));
      }

      #mobile-jump {
        right:calc(var(--right) + env(safe-area-inset-right,0px));
        bottom:calc(var(--bottom) + env(safe-area-inset-bottom,0px));
      }

      #mobile-controls svg {
        display:block;
        width:100%;
        height:100%;
        overflow:hidden;
        pointer-events:none;
      }

      #mobile-controls #mobile-knob {
        position:absolute;
        left:25%;
        top:25%;
        width:50%;
        height:50%;
      }

      @media(max-width:500px),(max-height:500px) {
        #mobile-controls {
          --size:70px;
          --left:25px;
          --right:25px;
          --bottom:20px;
        }
      }
    </style>

    <button id="mobile-stick" type="button" aria-label="Move character">
      <svg viewBox="0 0 220 220" aria-hidden="true">
        <image href="/assets/ui-2013/TouchControlsSheet.png" width="512" height="512"/>
      </svg>
      <svg id="mobile-knob" viewBox="220 0 111 111" aria-hidden="true">
        <image href="/assets/ui-2013/TouchControlsSheet.png" width="512" height="512"/>
      </svg>
    </button>

    <button id="mobile-jump" type="button" aria-label="Jump">
      <svg viewBox="176 222 174 174" aria-hidden="true">
        <image href="/assets/ui-2013/TouchControlsSheet.png" width="512" height="512"/>
      </svg>
    </button>
  `;

  const touch = matchMedia('(any-pointer:coarse)');
  root.hidden = !(navigator.maxTouchPoints > 0 || touch.matches);
  document.body.append(root);

  const stick = root.querySelector('#mobile-stick');
  const knob = root.querySelector('#mobile-knob');
  const jump = root.querySelector('#mobile-jump');
  const jumpImage = jump.querySelector('svg');

  const listeners = new document.defaultView.AbortController();
  const options = {
    signal:listeners.signal,
    passive:false
  };

  let movePointer = null;
  let jumpPointer = null;
  let queuedJump = false;
  let centerX = 0;
  let centerY = 0;
  let radius = 60, originX=0, originY=0;
  stick.hidden=mode==='Click to Move';

  function stop(event) {
    event.preventDefault();
    event.stopPropagation();
  }

  function resetStick() {
    const id = movePointer;
    movePointer = null;

    if (id !== null && stick.hasPointerCapture(id)) {
      stick.releasePointerCapture(id);
    }

    stick.style.transform = '';
    knob.style.transform = '';
    onMove(0,0);
  }

  function resetJump(cancel=false) {
    const id = jumpPointer;
    jumpPointer = null;

    if (id !== null && jump.hasPointerCapture(id)) {
      jump.releasePointerCapture(id);
    }

    jumpImage.setAttribute('viewBox','176 222 174 174');

    if (cancel) queuedJump = false;
  }

  function reset() {
    resetStick();
    resetJump(true);
  }

  stick.addEventListener('pointerdown',event => {
    if (event.pointerType === 'mouse' || movePointer !== null) return;

    stop(event);

    const rect = stick.getBoundingClientRect();

    radius = rect.width/2;
    originX=rect.left+radius;originY=rect.top+radius;
    centerX = event.clientX;
    centerY = event.clientY;
    movePointer = event.pointerId;

    stick.setPointerCapture(movePointer);

    stick.style.transform =
      'translate('+
      (centerX-rect.left-radius)+'px,'+
      (centerY-rect.top-radius)+'px)';

    onMove(0,0);
  },options);

  stick.addEventListener('pointermove',event => {
    if (event.pointerId !== movePointer) return;

    stop(event);

    let dx = event.clientX-centerX, dy = event.clientY-centerY;
    if(mode==='Follow Thumbstick'){
      const length=Math.hypot(dx,dy);
      if(length>radius){centerX+=dx*(1-radius/length);centerY+=dy*(1-radius/length);dx=event.clientX-centerX;dy=event.clientY-centerY;stick.style.transform='translate('+(centerX-originX)+'px,'+(centerY-originY)+'px)';}
    }
    const scale = Math.max(radius,Math.hypot(dx,dy));

    const x = dx/scale;
    const y = dy/scale;

    knob.style.transform =
      'translate('+(x*radius)+'px,'+(y*radius)+'px)';

    onMove(x,y);
  },options);

  for (const name of ['pointerup','pointercancel','lostpointercapture']) {
    stick.addEventListener(name,event => {
      if (event.pointerId !== movePointer) return;

      stop(event);
      resetStick();
    },options);
  }

  jump.addEventListener('pointerdown',event => {
    if (event.pointerType === 'mouse' || jumpPointer !== null) return;

    stop(event);

    jumpPointer = event.pointerId;
    jump.setPointerCapture(jumpPointer);
    queuedJump = true;

    jumpImage.setAttribute('viewBox','0 222 174 174');
  },options);

  for (const name of ['pointerup','pointercancel','lostpointercapture']) {
    jump.addEventListener(name,event => {
      if (event.pointerId !== jumpPointer) return;

      stop(event);
      resetJump(name !== 'pointerup');
    },options);
  }

  for (const element of [stick,jump]) {
    element.addEventListener('contextmenu',stop,options);
    element.addEventListener('click',stop,options);
  }

  function refresh() {
    reset();
    root.hidden = !(navigator.maxTouchPoints > 0 || touch.matches);
  }

  addEventListener('resize',reset,{
    signal:listeners.signal
  });

  addEventListener('blur',reset,{
    signal:listeners.signal
  });

  document.addEventListener('visibilitychange',() => {
    if (document.hidden) reset();
  },{
    signal:listeners.signal
  });

  touch.addEventListener('change',refresh,{
    signal:listeners.signal
  });

  return {
    takeJump() {
      const value = queuedJump;
      queuedJump = false;
      return value;
    },

    reset,
    setMode(next){if(!['Thumbstick','Follow Thumbstick','Click to Move'].includes(next))return;reset();mode=next;stick.hidden=next==='Click to Move';},

    destroy() {
      reset();
      listeners.abort();
      root.remove();
    }
  };
}

