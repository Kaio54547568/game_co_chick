import type { Disposable } from '../types';

export const FIXED_STEP_SECONDS = 1 / 60;
export const MAX_FRAME_SECONDS = 0.05;

/**
 * Deterministic simulation, at most one presentation per animation frame. Use pause()
 * for combat or a covered preview; movement locks alone need not stop weather.
 * The visibility and context gates cannot undo a caller's explicit pause.
 */
export class EngineLoop implements Disposable {
  private readonly pauses = new Set<string>();
  private requested = false;
  private disposed = false;
  private frame: number | null = null;
  private lastTime: number | null = null;
  private accumulator = 0;
  private simulatedSeconds = 0;
  private sampleSeconds = 0;
  private sampleFrames = 0;
  private measuredFps = 0;

  constructor(
    private readonly update: (dt: number, elapsed: number) => void,
    private readonly render: (dt: number, interpolation: number) => void | false,
  ) {}

  get fps(): number { return this.measuredFps; }
  get elapsed(): number { return this.simulatedSeconds; }
  get running(): boolean { return this.requested && this.pauses.size === 0 && !this.disposed; }

  start(): void {
    if (this.disposed || this.requested) return;
    this.requested = true;
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.visibilityChanged);
      this.visibilityChanged();
    }
    this.schedule();
  }

  pause(reason = 'manual'): void {
    this.pauses.add(reason);
    this.cancelFrame();
  }

  resume(reason = 'manual'): void {
    this.pauses.delete(reason);
    this.schedule();
  }

  stop(): void {
    this.requested = false;
    this.cancelFrame();
    this.pauses.delete('manual');
    this.pauses.delete('visibility');
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityChanged);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.stop();
    this.pauses.clear();
  }

  private readonly visibilityChanged = (): void => {
    if (document.hidden) this.pause('visibility');
    else this.resume('visibility');
  };

  private schedule(): void {
    if (this.running && this.frame === null && typeof requestAnimationFrame !== 'undefined') {
      this.frame = requestAnimationFrame(this.tick);
    }
  }

  private cancelFrame(): void {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
    this.lastTime = null;
    this.accumulator = this.sampleSeconds = this.sampleFrames = this.measuredFps = 0;
  }

  private readonly tick = (time: number): void => {
    this.frame = null;
    if (!this.running) return;
    const previous = this.lastTime;
    this.lastTime = time;
    const rawDt = previous === null ? 0 : Math.max(0, time - previous) / 1000;
    const presented = this.advance(rawDt);
    // Measure presentations over wall time, not simulation or rAF ticks.
    if (this.running && rawDt > 0) {
      this.sampleSeconds += rawDt;
      if (presented) this.sampleFrames++;
      if (this.sampleSeconds >= 0.5) {
        this.measuredFps = Math.round(this.sampleFrames / this.sampleSeconds);
        this.sampleSeconds = this.sampleFrames = 0;
      }
    }
    this.schedule();
  };

  /** Also usable with a synthetic clock in headless tests after start(). */
  advance(rawSeconds: number): boolean {
    if (!this.running) return false;
    const dt = Number.isFinite(rawSeconds) ? Math.min(MAX_FRAME_SECONDS, Math.max(0, rawSeconds)) : 0;
    this.accumulator += dt;
    // The catch-up limit is three simulation steps, even after a long stall.
    while (this.accumulator + 1e-10 >= FIXED_STEP_SECONDS) {
      this.accumulator = Math.max(0, this.accumulator - FIXED_STEP_SECONDS);
      this.simulatedSeconds += FIXED_STEP_SECONDS;
      this.update(FIXED_STEP_SECONDS, this.simulatedSeconds);
      if (!this.running) return false; // e.g. an interaction synchronously opens combat
    }
    return this.render(dt, this.accumulator / FIXED_STEP_SECONDS) !== false;
  }
}
