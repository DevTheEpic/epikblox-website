import {orbitCamera, zoomCamera} from './orbit.js';
import {isTextEntry, listen, own, sessionFor} from './resources.js';

const ARROWS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

export function attachArrowCamera(camera, controls, {speed = 2.2, minPhi = 0.09} = {}) {
  const canvas = controls.domElement;
  const page = canvas.ownerDocument;
  const surface = page.defaultView;
  const held = new Set();
  const session = sessionFor(canvas);
  const reset = () => held.clear();
  function tick(dt) {
    if (!controls.enabled || page.hidden || isTextEntry(page.activeElement)) {
      reset();
      return;
    }
    const yaw = Number(held.has('ArrowLeft')) - Number(held.has('ArrowRight'));
    const pitch = Number(held.has('ArrowUp')) - Number(held.has('ArrowDown'));
    if (!yaw && !pitch) return;
    orbitCamera(camera, controls, yaw * speed * dt, pitch * speed * dt, {firstPerson: minPhi > 0});
  }
  const removers = [
    listen(surface, 'keydown', event => {
      if (!ARROWS.has(event.code) || event.defaultPrevented || !controls.enabled ||
          event.ctrlKey || event.altKey || event.metaKey || isTextEntry(event.target) ||
          event.target?.closest?.('button,[role="button"],a[href]')) return;
      event.preventDefault();
      held.add(event.code);
    }),
    listen(surface, 'keyup', event => held.delete(event.code), {capture: true}),
    listen(surface, 'blur', reset),
    listen(surface, 'focusin', event => { if (isTextEntry(event.target)) reset(); }),
    listen(page, 'visibilitychange', () => { if (page.hidden) reset(); })
  ];
  session.beforeFrame.add(tick);
  return own(canvas, () => {
    session.beforeFrame.delete(tick);
    reset();
    for (const remove of removers) remove();
  }, reset);
}

export function attachCameraZoom(canvas, camera, controls) {
  const page = canvas.ownerDocument;
  const surface = page.defaultView;
  const touches = new Map();
  let previousGap = 0;
  const reset = () => { touches.clear(); previousGap = 0; };
  const gap = () => {
    if (touches.size !== 2) return 0;
    const [a, b] = touches.values();
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  const options = {capture: true, passive: false};
  const removeTouch = event => { touches.delete(event.pointerId); previousGap = gap(); };
  const removers = [
    listen(page, 'wheel', event => {
      if (!controls.enabled || (event.target !== canvas && page.pointerLockElement !== canvas) ||
          isTextEntry(event.target) || !Number.isFinite(event.deltaY)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? surface.innerHeight : 1;
      zoomCamera(camera, controls, Math.exp(Math.max(-500, Math.min(500, event.deltaY * units)) * 0.0015));
    }, options),
    listen(canvas, 'pointerdown', event => {
      if (event.pointerType !== 'touch' || !controls.enabled) return;
      touches.set(event.pointerId, {x: event.clientX, y: event.clientY});
      previousGap = gap();
    }, options),
    listen(canvas, 'pointermove', event => {
      const point = touches.get(event.pointerId);
      if (!point) return;
      point.x = event.clientX;
      point.y = event.clientY;
      const next = gap();
      if (previousGap > 0 && next > 0) {
        event.preventDefault();
        zoomCamera(camera, controls, previousGap / next);
      }
      previousGap = next;
    }, options),
    ...['pointerup', 'pointercancel', 'lostpointercapture'].map(name => listen(surface, name, removeTouch, options)),
    listen(surface, 'blur', reset),
    listen(page, 'visibilitychange', reset)
  ];
  return own(canvas, () => { reset(); for (const remove of removers) remove(); }, reset);
}
