const sessions = new WeakMap();

export function sessionFor(canvas) {
  let session = sessions.get(canvas);
  if (!session) {
    session = {beforeFrame: new Set(), reset: new Set(), dispose: new Set()};
    sessions.set(canvas, session);
  }
  return session;
}

export function own(canvas, dispose, reset) {
  if (!canvas) return dispose;
  const session = sessionFor(canvas);
  let disposed = false;
  const release = () => {
    if (disposed) return;
    disposed = true;
    session.dispose.delete(release);
    if (reset) session.reset.delete(reset);
    dispose();
  };
  session.dispose.add(release);
  if (reset) session.reset.add(reset);
  return release;
}

export function resetRuntime(canvas) {
  if (!canvas) return;
  const session = sessions.get(canvas);
  if (session) for (const reset of [...session.reset]) reset();
}

export function releaseRuntime(canvas) {
  const session = canvas && sessions.get(canvas);
  if (!session) return;
  sessions.delete(canvas);
  const failures = [];
  for (const release of [...session.dispose]) {
    try { release(); } catch (error) { failures.push(error); }
  }
  session.beforeFrame.clear();
  session.reset.clear();
  session.dispose.clear();
  if (failures.length) console.error('Client cleanup:', new AggregateError(failures));
}

export function listen(target, name, handler, options) {
  target?.addEventListener(name, handler, options);
  return () => target?.removeEventListener(name, handler, options);
}

export function isTextEntry(element) {
  return !!element && (element.isContentEditable ||
    /^(INPUT|TEXTAREA|SELECT)$/.test(element.tagName) ||
    !!element.closest?.('[contenteditable]:not([contenteditable="false"])'));
}
