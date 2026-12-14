/**
 * Limit only decorative WebGL submissions, never simulation, input or active
 * combat. Allow a full-rate settling window after an interaction. Returning
 * zero on the first submission after a skip prevents the adaptive controller
 * from mistaking our own cap for a slow GPU (or a suddenly recovered one).
 */
export class IdleCadence {
  private idle = 0;
  private credit = 0;
  private skipped = false;

  constructor(private readonly fps: number, private readonly settleSeconds = 1) {}

  reset(): void {
    this.idle = this.credit = 0;
    this.skipped = false;
  }

  sample(dt: number, decorative: boolean): number | null {
    if (!decorative || !(dt > 0) || !Number.isFinite(dt)) {
      this.reset();
      return Number.isFinite(dt) && dt > 0 ? dt : 0;
    }
    this.idle += dt;
    if (this.idle < this.settleSeconds) return dt;
    const interval = 1 / this.fps;
    this.credit += Math.min(interval, dt);
    if (this.credit + 1e-8 < interval) {
      this.skipped = true;
      return null;
    }
    this.credit = Math.max(0, this.credit - interval);
    const sample = this.skipped ? 0 : dt;
    this.skipped = false;
    return sample;
  }
}
