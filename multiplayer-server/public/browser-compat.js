// The hosted website also supports Chrome versions without AbortSignal.timeout.
if (typeof AbortSignal.timeout !== 'function') {
  AbortSignal.timeout = function timeout(milliseconds) {
    const controller = new AbortController();
    setTimeout(() => controller.abort(new DOMException('The request timed out.', 'TimeoutError')), milliseconds);
    return controller.signal;
  };
}
