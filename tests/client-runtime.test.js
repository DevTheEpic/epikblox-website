import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {parse} from 'acorn';
import {JSDOM} from 'jsdom';
import {Vector3, EventDispatcher, Spherical} from 'three';
import {FrameClock} from '../client/runtime/frame-clock.js';
import {createGameRenderLoop} from '../client/runtime/frame-loop.js';
import {attachMovementInput} from '../client/runtime/movement-input.js';
import {attachRightDrag100} from '../client/runtime/right-drag.js';
import {attachArrowCamera, attachCameraZoom} from '../client/runtime/camera-controls.js';
import {releaseRuntime, sessionFor} from '../client/runtime/resources.js';
import {patchRuntime} from '../client/patch-runtime.mjs';

function harness(height = 600) {
  const dom = new JSDOM('<body><canvas></canvas><input><button>Menu</button></body>', {pretendToBeVisual: true});
  const win = dom.window, doc = win.document, canvas = doc.querySelector('canvas');
  Object.defineProperty(canvas, 'clientHeight', {value: height});
  Object.defineProperty(doc, 'hasFocus', {value: () => true});
  let locked = null, hidden = false, lockRequests = 0;
  Object.defineProperty(doc, 'pointerLockElement', {get: () => locked});
  Object.defineProperty(doc, 'hidden', {get: () => hidden});
  doc.exitPointerLock = () => { locked = null; doc.dispatchEvent(new win.Event('pointerlockchange')); };
  canvas.requestPointerLock = () => { lockRequests++; return Promise.reject(Error('Not available')); };
  canvas.setPointerCapture = () => {};
  canvas.hasPointerCapture = () => false;
  const camera = {position: new Vector3(0, 5, 10)};
  const controls = Object.assign(new EventDispatcher(), {domElement: canvas, target: new Vector3(), enabled: true,
    enableRotate: true, rotateSpeed: 1.2, minPolarAngle: 0, maxPolarAngle: Math.PI, minDistance: 0.05, maxDistance: 160,
    update() { this.dispatchEvent({type: 'change'}); }});
  const renderer = {domElement: canvas, frame: null, setAnimationLoop(fn) { this.frame = fn; }, setRenderTarget() {}};
  const event = (target, type, values = {}) => {
    const e = new win.MouseEvent(type, {bubbles: true, cancelable: true, clientX: 100, clientY: 100, ...values});
    for (const [k, v] of Object.entries({pointerType: 'mouse', pointerId: 1, movementX: 0, movementY: 0, ...values}))
      if (!['clientX', 'clientY', 'button', 'buttons'].includes(k)) Object.defineProperty(e, k, {value: v});
    target.dispatchEvent(e);
    return e;
  };
  const key = (type, code, target = canvas, more = {}) => target.dispatchEvent(new win.KeyboardEvent(type,
    {bubbles: true, cancelable: true, code, ...more}));
  return {dom, win, doc, canvas, camera, controls, renderer, event, key,
    angle: () => new Spherical().setFromVector3(camera.position).theta,
    lock() { locked = canvas; doc.dispatchEvent(new win.Event('pointerlockchange')); },
    hide(value) { hidden = value; doc.dispatchEvent(new win.Event('visibilitychange')); },
    lockRequests: () => lockRequests,
    close() { releaseRuntime(canvas); win.close(); }};
}

test('Rook clock carries jitter without accumulating simulation drift', () => {
  const clock = new FrameClock({refreshHz: 60});
  const measured = [0.016, 0.0173, 0.0196, 0.0137, 0.0167, 0.0167];
  let wall = 0, simulated = 0;
  for (let i = 0; i < 6000; i++) {
    const dt = measured[i % measured.length]; wall += dt; simulated += clock.step(dt);
    assert(Math.abs(wall - simulated) < 1 / 60);
  }
  clock.setRefresh(null);
  assert.equal(clock.step(0.0042), 0.0042);
  assert.equal(clock.step(8), 0.1);
  assert.equal(clock.step(-1), 0);
  assert.equal(clock.step(Infinity), 0);
});

test('late and early display frames avoid a small backwards correction', () => {
  const clock = new FrameClock({refreshHz: 60});
  const steps = [0.0167, 0.025, 0.008, 0.0167, 0.0167].map(dt => Math.round(clock.step(dt) * 60));
  assert.deepEqual(steps, [1, 2, 1, 1, 1]);
});

test('frame pacing has the same simulation time on 30, 60, 144 and 240 Hz displays', () => {
  for (const hz of [30, 60, 144, 240]) {
    const h = harness(), deltas = [];
    const loop = createGameRenderLoop(h.renderer, {document: h.doc, window: h.win});
    try {
      loop.start((_now, dt) => deltas.push(dt));
      for (let i = 0; i <= hz * 10; i++) h.renderer.frame(i * 1000 / hz);
      assert(Math.abs(deltas.reduce((a, b) => a + b, 0) - 10) < 1 / 30, String(hz));
      assert(deltas.every(dt => dt >= 0 && dt <= 0.1));
      assert(deltas.length <= 603);
    } finally { loop.stop(); h.close(); }
  }
});

test('a hidden game resumes without catching up minutes of old input', () => {
  const h = harness(), times = [], deltas = [], keys = new Set();
  const loop = createGameRenderLoop(h.renderer, {document: h.doc, window: h.win});
  attachMovementInput({target: h.win, canvas: h.canvas, keys});
  try {
    loop.start((now, dt) => { times.push(now); deltas.push(dt); });
    h.renderer.frame(1000); h.renderer.frame(1017); h.key('keydown', 'KeyW');
    assert(keys.has('KeyW')); h.hide(true);
    assert.equal(h.renderer.frame, null); assert.equal(keys.size, 0);
    h.hide(false); h.renderer.frame(61000); h.renderer.frame(61017);
    assert.equal(times.at(-2), 61000);
    assert.equal(deltas.at(-2), 0);
    assert(deltas.reduce((a, b) => a + b, 0) < 0.035);
    h.renderer.frame(71017); assert(loop.stats.droppedSeconds > 9);
    assert.equal(times.at(-1), 71017);
    assert.equal(deltas.at(-1), 0.1);
  } finally { loop.stop(); h.close(); }
});

test('three consecutive drawing failures stop safely and one transient failure recovers', async () => {
  const h = harness(); let errors = 0, fatal = 0, broken = true;
  const loop = createGameRenderLoop(h.renderer, {document: h.doc, window: h.win, onError: () => errors++, onFatal: () => fatal++});
  try {
    loop.start(() => { if (broken) throw Error('Draw failed'); });
    h.renderer.frame(0); broken = false; h.renderer.frame(17);
    assert.equal(fatal, 0); broken = true;
    h.renderer.frame(34); h.renderer.frame(51); h.renderer.frame(68);
    await Promise.resolve();
    assert.equal(errors, 2); assert.equal(fatal, 1); assert.equal(h.renderer.frame, null);
  } finally { h.close(); }
});

test('WASD releases through stopped bubbling, focus loss, text entry and hidden tabs', () => {
  const h = harness(), keys = new Set(); let blocked = false;
  attachMovementInput({target: h.win, canvas: h.canvas, keys, blocked: () => blocked});
  h.canvas.addEventListener('keyup', e => e.stopPropagation());
  try {
    h.key('keydown', 'KeyW'); assert(keys.has('KeyW'));
    h.key('keyup', 'KeyW'); assert.equal(keys.size, 0);
    h.key('keydown', 'KeyW'); h.win.dispatchEvent(new h.win.Event('blur')); assert.equal(keys.size, 0);
    h.key('keydown', 'KeyW'); h.doc.querySelector('input').focus(); assert.equal(keys.size, 0);
    h.key('keydown', 'KeyW', h.doc.querySelector('input')); assert.equal(keys.size, 0);
    h.canvas.focus(); h.key('keydown', 'KeyW'); blocked = true; h.key('keydown', 'KeyD'); assert.equal(keys.size, 0);
    blocked = false; h.key('keydown', 'KeyA'); h.hide(true); assert.equal(keys.size, 0);
  } finally { h.close(); }
});

test('jump is an input edge and does not consume keyboard-focused interface actions', () => {
  const h = harness(); let jumps = 0;
  attachMovementInput({target: h.win, canvas: h.canvas, keys: new Set(), onJump: () => jumps++});
  try {
    h.key('keydown', 'Space'); h.key('keydown', 'Space'); h.key('keydown', 'Space', h.canvas, {repeat: true});
    assert.equal(jumps, 1); h.key('keyup', 'Space'); h.key('keydown', 'Space'); assert.equal(jumps, 2);
    h.key('keyup', 'Space'); h.key('keydown', 'Space', h.doc.querySelector('button')); assert.equal(jumps, 2);
    h.key('keydown', 'Space', h.canvas, {ctrlKey: true}); assert.equal(jumps, 2);
  } finally { h.close(); }
});

test('camera rotation is independent of window height and never counts pointer/mouse duplicates', () => {
  const angles = [];
  for (const height of [480, 720, 1440]) {
    const h = harness(height);
    attachRightDrag100(h.canvas, h.camera, h.controls);
    try {
      h.event(h.canvas, 'pointerdown', {button: 2, buttons: 2}); h.lock();
      h.event(h.win, 'pointermove', {buttons: 2, movementX: 100});
      h.event(h.win, 'mousemove', {buttons: 2, movementX: 100});
      angles.push(h.angle());
      assert(Math.abs(h.angle() + 0.36) < 1e-9);
    } finally { h.close(); }
  }
  assert.deepEqual(angles, [angles[0], angles[0], angles[0]]);
});

test('left/right button chords, lock denial and Chromium lock warps keep the drag responsive', () => {
  const h = harness(); let starts = 0, ends = 0;
  h.controls.addEventListener('start', () => starts++); h.controls.addEventListener('end', () => ends++);
  attachRightDrag100(h.canvas, h.camera, h.controls);
  try {
    h.event(h.canvas, 'pointerdown', {buttons: 1});
    h.event(h.canvas, 'mousedown', {button: 2, buttons: 3});
    h.event(h.win, 'mousemove', {buttons: 3, clientX: 200}); assert(h.angle() < -0.3);
    h.event(h.win, 'mouseup', {button: 0, buttons: 2}); h.lock();
    const angle = h.angle(); h.event(h.win, 'mousemove', {buttons: 0, movementX: -900});
    assert.equal(h.angle(), angle); assert.equal(ends, 0);
    h.event(h.win, 'mousemove', {buttons: 2, movementX: 20}); assert(h.angle() < angle);
    h.event(h.win, 'mouseup', {button: 2}); assert.equal(starts, 1); assert.equal(ends, 1);
    assert.equal(h.doc.pointerLockElement, null);
  } finally { h.close(); }
});

test('first-person camera unlocks on focus loss, and disposed cameras cannot grab input again', () => {
  const h = harness();
  attachRightDrag100(h.canvas, h.camera, h.controls, {isFirstPerson: () => true});
  try {
    h.lock(); h.event(h.win, 'mousemove', {movementX: 10}); assert(h.angle() < 0);
    h.win.dispatchEvent(new h.win.Event('blur')); assert.equal(h.doc.pointerLockElement, null);
    releaseRuntime(h.canvas); const angle = h.angle(), requests = h.lockRequests();
    h.event(h.canvas, 'pointerdown', {button: 2, buttons: 2}); h.event(h.win, 'mousemove', {buttons: 2, movementX: 100});
    assert.equal(h.angle(), angle); assert.equal(h.lockRequests(), requests);
  } finally { h.close(); }
});

test('a late pointer-lock response cannot recapture an unfocused first-person window', () => {
  const h = harness();
  attachRightDrag100(h.canvas, h.camera, h.controls, {isFirstPerson: () => true});
  try {
    h.event(h.canvas, 'pointerdown', {button: 2, buttons: 2});
    h.win.dispatchEvent(new h.win.Event('blur'));
    h.lock();
    assert.equal(h.doc.pointerLockElement, null);
    const angle = h.angle();
    h.event(h.win, 'mousemove', {movementX: 100}); assert.equal(h.angle(), angle);
    h.win.dispatchEvent(new h.win.Event('focus'));
    h.event(h.canvas, 'pointerdown', {button: 2, buttons: 2}); h.lock();
    h.event(h.win, 'mousemove', {buttons: 2, movementX: 20}); assert(h.angle() < angle);
  } finally { h.close(); }
});

test('arrow camera runs in the game frame and releases when a textbox takes focus', () => {
  const h = harness(); attachArrowCamera(h.camera, h.controls);
  const loop = createGameRenderLoop(h.renderer, {document: h.doc, window: h.win});
  const angles = [];
  try {
    loop.start(() => angles.push(h.angle())); h.renderer.frame(0);
    h.key('keydown', 'ArrowLeft'); h.renderer.frame(17); assert(angles.at(-1) > 0);
    h.doc.querySelector('input').focus(); h.renderer.frame(34); assert.equal(angles.at(-1), angles.at(-2));
    releaseRuntime(h.canvas); assert.equal(sessionFor(h.canvas).beforeFrame.size, 0);
  } finally { h.close(); }
});

test('wheel and touch pinch keep first-person transitions and stop after disposal', () => {
  const h = harness(); attachCameraZoom(h.canvas, h.camera, h.controls);
  try {
    const original = h.camera.position.length();
    const wheel = value => h.canvas.dispatchEvent(new h.win.WheelEvent('wheel', {bubbles: true, cancelable: true, deltaY: value}));
    wheel(-500); assert(h.camera.position.length() < original);
    for (let i = 0; i < 10; i++) wheel(-500);
    assert(h.camera.position.length() < 0.7); wheel(1); assert(Math.abs(h.camera.position.length() - 3) < 1e-8);
    h.event(h.canvas, 'pointerdown', {pointerType: 'touch', pointerId: 1, clientX: 0});
    h.event(h.canvas, 'pointerdown', {pointerType: 'touch', pointerId: 2, clientX: 100});
    h.event(h.canvas, 'pointermove', {pointerType: 'touch', pointerId: 2, clientX: 200});
    assert(h.camera.position.length() < 3);
    releaseRuntime(h.canvas); const distance = h.camera.position.length(); wheel(500); assert.equal(h.camera.position.length(), distance);
  } finally { h.close(); }
});

test('both game and editor replace the active controls and release them on renderer disposal', async () => {
  for (const file of ['game.js', 'build/client.js']) {
    const source = await fs.readFile(new URL('../client/runtime-snapshot/' + file, import.meta.url), 'utf8');
    const output = patchRuntime(source);
    parse(output, {ecmaVersion: 'latest', sourceType: 'module'});
    assert.equal(patchRuntime(output), output);
    for (const name of ['attachMovementInput', 'createGameRenderLoop', 'attachArrowCamera', 'attachCameraZoom', 'releaseRuntime'])
      assert(output.includes('__clientRuntime.' + name), name);
    assert(output.includes('Number.isFinite(__frameDelta)?__frameDelta:'));
    assert.throws(() => patchRuntime(source.replace('onTextFocus', 'unknownInput')), /boundary changed/);
  }
});
