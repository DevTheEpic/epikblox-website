import {FrameClock} from './frame-clock.js';
import {listen, own, resetRuntime, sessionFor} from './resources.js';

export function createGameRenderLoop(renderer, {
  onError = console.error,
  onFatal = () => {},
  maxFPS = 60,
  backgroundFPS = 15,
  document: page = globalThis.document,
  window: surface = globalThis.window
} = {}) {
  const canvas = renderer.domElement;
  const clock = new FrameClock();
  const session = canvas ? sessionFor(canvas) : {beforeFrame: new Set()};
  const stats = {frames: 0, errors: 0, droppedSeconds: 0, delta: 0};
  let callback = null;
  let lastFrame = null;
  let due = null;
  let timeline = null;
  let failures = 0;
  let detach = [];
  let active = false;

  function reset() {
    lastFrame = null;
    due = null;
    clock.reset();
    resetRuntime(canvas);
  }

  function visibility() {
    reset();
    renderer.setAnimationLoop(callback && !page?.hidden ? draw : null);
  }

  function draw(now) {
    if (!callback || page?.hidden || !Number.isFinite(now)) return;
    const fps = page?.hasFocus?.() === false ? backgroundFPS : maxFPS;
    const interval = Number.isFinite(fps) && fps > 0 ? 1000 / fps : 0;
    if (due !== null && now + 0.01 < due) return;
    if (due === null || now < lastFrame) due = now;
    due = interval ? due + (Math.floor(Math.max(0, now - due) / interval) + 1) * interval : now;
    clock.setRefresh(interval ? fps : null);
    const measured = lastFrame === null ? 0 : Math.max(0, (now - lastFrame) / 1000);
    lastFrame = now;
    const dt = clock.step(measured);
    stats.droppedSeconds += Math.max(0, measured - clock.maxDelta);
    stats.delta = dt;
    timeline = timeline === null ? now : timeline + dt * 1000;
    try {
      for (const tick of session.beforeFrame) tick(dt);
      callback(timeline, dt);
      stats.frames++;
      failures = 0;
    } catch (error) {
      stats.errors++;
      try { renderer.setRenderTarget(null); renderer.autoClear = true; } catch {}
      if (++failures === 1) {
        try { onError(error); } catch {}
      }
      if (failures >= 3) {
        stop();
        try { onFatal(error); } catch {}
      }
    }
  }

  function stop() {
    active = false;
    callback = null;
    renderer.setAnimationLoop(null);
    queueMicrotask(() => { if (!active) renderer.setAnimationLoop(null); });
    for (const remove of detach.splice(0)) remove();
    reset();
  }

  const dispose = own(canvas, stop);
  return {
    stats,
    start(next) {
      if (typeof next !== 'function') throw new TypeError('A frame callback is required.');
      if (active) stop();
      active = true;
      callback = next;
      timeline = null;
      failures = 0;
      detach = [
        listen(page, 'visibilitychange', visibility),
        listen(surface, 'focus', reset),
        listen(surface, 'blur', reset)
      ];
      visibility();
    },
    stop,
    dispose
  };
}
