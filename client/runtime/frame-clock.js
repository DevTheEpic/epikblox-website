// Copyright 2026 The Rook Contributors. Apache-2.0.
// Adapted from Rook's FrameClock for JavaScript; added bounded gaps and reset.
export class FrameClock {
  constructor({refreshHz = null, maxDelta = 0.1} = {}) {
    this.maxDelta = maxDelta;
    this.refresh = null;
    this.carry = 0;
    this.setRefresh(refreshHz);
  }

  setRefresh(hz) {
    const refresh = Number.isFinite(hz) && hz > 0 ? 1 / hz : null;
    if (refresh !== this.refresh) {
      this.refresh = refresh;
      this.reset();
    }
  }

  reset() {
    this.carry = 0;
  }

  step(measured) {
    if (!Number.isFinite(measured) || measured <= 0) return 0;
    if (measured > this.maxDelta) {
      this.reset();
      return this.maxDelta;
    }
    if (this.refresh === null) return measured;
    const due = measured + this.carry;
    const refreshes = Math.max(1, Math.round(due / this.refresh));
    const carry = due - refreshes * this.refresh;
    if (carry < -2 * this.refresh) {
      this.reset();
      return measured;
    }
    this.carry = carry;
    return Math.min(this.maxDelta, refreshes * this.refresh);
  }
}
