import {orbitCamera, RADIANS_PER_PIXEL} from './orbit.js';
import {isTextEntry, listen, own} from './resources.js';

export function attachRightDrag100(canvas, camera, controls, {
  isFirstPerson = () => false,
  lookScale = 0.6,
  sensitivity = () => 1,
  onHold = () => {},
  onRelease = () => {}
} = {}) {
  const page = canvas.ownerDocument;
  const surface = page.defaultView;
  const capture = {capture: true};
  let held = false;
  let disposed = false;
  let focused = page.hasFocus?.() !== false;
  let hadLock = false;
  let mouseId = null;
  let capturedId = null;
  let lastX = 0;
  let lastY = 0;

  function exitLock() {
    try { page.exitPointerLock?.(); } catch {}
  }

  function stop({unlock = false} = {}) {
    hadLock = false;
    const wasHeld = held;
    held = false;
    const id = capturedId;
    capturedId = null;
    try {
      if (id !== null && canvas.hasPointerCapture?.(id)) canvas.releasePointerCapture(id);
    } catch {}
    if (wasHeld) {
      onRelease();
      controls.dispatchEvent({type: 'end'});
    }
    if (page.pointerLockElement === canvas && (unlock || !isFirstPerson())) exitLock();
  }

  function requestLock() {
    if (disposed || !focused || page.hidden || page.pointerLockElement === canvas) return;
    try { canvas.requestPointerLock?.()?.catch(() => {}); } catch {}
  }

  function begin(event) {
    if (disposed || !focused || !controls.enabled || page.hidden) return;
    event.stopImmediatePropagation();
    if (held) return;
    canvas.focus?.({preventScroll: true});
    held = true;
    lastX = event.clientX;
    lastY = event.clientY;
    onHold(lastX, lastY);
    try {
      if (mouseId !== null) {
        canvas.setPointerCapture?.(mouseId);
        capturedId = mouseId;
      }
    } catch {}
    controls.dispatchEvent({type: 'start'});
    requestLock();
  }

  function move(event) {
    if (!focused || !controls.enabled || page.hidden || isTextEntry(page.activeElement)) {
      stop({unlock: true});
      return;
    }
    const locked = page.pointerLockElement === canvas;
    const firstPerson = isFirstPerson();
    if (!held && !(locked && firstPerson)) return;
    if (held && !(event.buttons & 2)) {
      if (!locked) stop();
      return;
    }
    const dx = locked ? event.movementX : event.clientX - lastX;
    const dy = locked ? event.movementY : event.clientY - lastY;
    lastX = event.clientX;
    lastY = event.clientY;
    if (!controls.enableRotate) return;
    const value = Number(sensitivity());
    const scale = RADIANS_PER_PIXEL * (controls.rotateSpeed ?? 1) *
      (Number.isFinite(value) ? Math.max(0, Math.min(10, value)) : 1) * (firstPerson ? lookScale : 1);
    orbitCamera(camera, controls, -dx * scale, -dy * scale, {firstPerson});
  }

  const removers = [
    listen(canvas, 'pointerdown', event => {
      if (event.pointerType !== 'mouse') return;
      mouseId = event.pointerId;
      if (event.button === 2) begin(event);
      else if (controls.enabled && isFirstPerson()) requestLock();
    }, capture),
    listen(canvas, 'mousedown', event => { if (event.button === 2) begin(event); }, capture),
    listen(surface, 'mousemove', move, capture),
    listen(surface, 'mouseup', event => { if (event.button === 2) stop(); }, capture),
    listen(surface, 'pointerup', event => { if (event.pointerType === 'mouse' && event.button === 2) stop(); }, capture),
    listen(surface, 'pointercancel', event => { if (event.pointerType === 'mouse' && event.pointerId === mouseId) stop(); }, capture),
    listen(surface, 'blur', () => { focused = false; stop({unlock: true}); }, capture),
    listen(surface, 'focus', () => { focused = true; }, capture),
    listen(surface, 'focusin', event => { if (isTextEntry(event.target)) stop({unlock: true}); }, capture),
    listen(surface, 'keydown', event => { if (event.code === 'Escape') stop({unlock: true}); }, capture),
    listen(page, 'visibilitychange', () => { if (page.hidden) stop({unlock: true}); }),
    listen(page, 'pointerlockchange', () => {
      const locked = page.pointerLockElement === canvas;
      if (disposed || !focused || page.hidden || isTextEntry(page.activeElement) || (!held && !isFirstPerson())) {
        if (locked) exitLock();
      } else if (hadLock && !locked) stop();
      hadLock = locked && held;
    }),
    listen(canvas, 'contextmenu', event => event.preventDefault(), capture)
  ];
  const change = () => {
    if (!controls.enabled) stop({unlock: true});
    else if (!held && page.pointerLockElement === canvas && !isFirstPerson()) exitLock();
  };
  controls.addEventListener('change', change);
  const reset = () => stop({unlock: true});
  return own(canvas, () => {
    disposed = true;
    reset();
    for (const remove of removers) remove();
    controls.removeEventListener('change', change);
  }, reset);
}
