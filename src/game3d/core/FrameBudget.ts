import type { QualityLevel } from '../types';

export type Pressure = 0 | 1 | 2;

/**
 * Keep the selected preset as a ceiling, never rewrite it. One bad shader
 * compile, texture upload or GC pause isn't evidence of a slow device.
 * EngineLoop clamps presentation dt to 50 ms; even that is well over budget.
 */
export class FrameBudget {
  private samples = 0;
  private slow = 0;
  private verySlow = 0;
  private duration = 0;
  private healthy = 0;
  private recovery = 8;

  constructor(readonly quality: QualityLevel, public pressure: Pressure = 0) {}

  /** Detail can fall independently of the user's saved ceiling. */
  get detail(): QualityLevel {
    if (this.pressure === 2 || this.quality === 'low') return 'low';
    return this.pressure === 1 ? 'medium' : this.quality;
  }

  /** True only when the render targets need to change. */
  observe(dt: number): boolean {
    if (!(dt > 0) || !Number.isFinite(dt)) {
      // First frame after tab restore, combat or an explicit pause.
      this.restart();
      return false;
    }
    this.samples++;
    this.duration += dt;
    if (dt > (this.quality === 'low' ? .037 : .023)) this.slow++;
    if (dt >= .044) this.verySlow++;
    // Hard stalls: do not spend seconds stepping through intermediate sizes.
    if (this.pressure < 2 && this.samples >= 8 && this.verySlow >= this.samples * .75) {
      return this.change(2);
    }
    if (this.duration < .8 || this.samples < 12) return false;
    if (this.pressure === 0 && this.slow >= this.samples * .4) return this.change(1);
    if (this.pressure === 1 && this.duration / this.samples > .031 && this.slow >= this.samples * .6) {
      return this.change(2);
    }
    if (this.pressure > 0 && this.duration / this.samples < .0185 && this.slow < this.samples * .05) {
      this.healthy += this.duration;
      if (this.healthy >= this.recovery) {
        // Back off if a more expensive tier proves unsustainable on this GPU.
        this.recovery = Math.min(this.recovery * 3, 90);
        return this.change(this.pressure === 2 ? 1 : 0);
      }
    } else this.healthy = 0;
    this.resetWindow();
    return false;
  }

  private resetWindow(): void {
    this.samples = this.slow = this.verySlow = this.duration = 0;
  }

  private restart(): void {
    this.healthy = 0;
    this.resetWindow();
  }

  private change(pressure: Pressure): boolean {
    this.pressure = pressure;
    this.restart();
    return true;
  }

  /** The CSS canvas, label and HUD sizes never change. Cap the actual buffer,
   * including screens whose CSS dimensions alone exceed a high-DPI budget. */
  pixelRatio(width: number, height: number, maxRatio: number): number {
    const area = width * height;
    const pixels = this.pressure === 2 ? 640_000 : this.pressure === 1 ? 1_440_000 :
      this.quality === 'high' ? 2_621_440 : 1_572_864;
    const cap = Math.sqrt(pixels / area);
    // Preserve detail on the smaller duel canvas and high-DPI phones.
    const scale = this.pressure === 2 ? (area < 400_000 ? .86 : .74) :
      this.pressure === 1 ? .86 : 1;
    return Math.min(cap, maxRatio * scale, this.pressure === 2 ? 1 : Infinity);
  }
}
