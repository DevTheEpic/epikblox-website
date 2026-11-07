import {isTextEntry, listen, own} from './resources.js';

const MOVEMENT = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD']);

export function attachMovementInput({
  target = globalThis.window,
  canvas,
  keys,
  onJump = () => {},
  blocked = () => false,
  onTextFocus = () => keys.clear()
}) {
  const page = canvas.ownerDocument;
  const held = new Set();
  const capture = {capture: true};
  let disposed = false;

  function reset() {
    held.clear();
    keys.clear();
  }

  function down(event) {
    if (disposed) return;
    if (blocked() || isTextEntry(event.target)) {
      reset();
      return;
    }
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (MOVEMENT.has(event.code)) {
      event.preventDefault();
      held.add(event.code);
      keys.add(event.code);
    } else if (event.code === 'Space') {
      if (event.target?.closest?.('button,[role="button"],a[href]')) return;
      event.preventDefault();
      if (!event.repeat && !held.has(event.code)) onJump();
      held.add(event.code);
    }
  }

  function up(event) {
    held.delete(event.code);
    keys.delete(event.code);
  }

  function focusInput(event) {
    if (!isTextEntry(event.target)) return;
    reset();
    onTextFocus();
  }

  const removers = [
    listen(target, 'keydown', down, capture),
    listen(target, 'keyup', up, capture),
    listen(target, 'focusin', focusInput),
    listen(target, 'blur', reset),
    listen(page, 'visibilitychange', () => { if (page.hidden) reset(); }),
    listen(canvas, 'pointerdown', () => {
      if (!blocked() && !page.hidden) canvas.focus({preventScroll: true});
    })
  ];
  canvas.tabIndex = 0;
  return own(canvas, () => {
    disposed = true;
    reset();
    for (const remove of removers) remove();
  }, reset);
}
