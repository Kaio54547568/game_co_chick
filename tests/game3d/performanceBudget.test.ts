import { describe, expect, it } from 'vitest';
import { FrameBudget } from '../../src/game3d/core/FrameBudget';

function sample(budget: FrameBudget, count: number, fps: number) {
  let transitions = 0;
  for (let i = 0; i < count; i++) if (budget.observe(1 / fps)) transitions++;
  return transitions;
}

describe('adaptive 3D render budget', () => {
  it('ignores short stalls and separates samples across tab/arena pauses', () => {
    const budget = new FrameBudget('high');
    sample(budget, 7, 20);
    budget.observe(0);
    sample(budget, 3, 20);
    sample(budget, 180, 60);
    expect(budget.pressure).toBe(0);
    expect(budget.pixelRatio(1280, 720, 1)).toBe(1);
  });

  it('reduces resolution first under mild pressure, preserves low at 30 fps', () => {
    const desktop = new FrameBudget('high');
    const phone = new FrameBudget('low');
    expect(sample(desktop, 120, 36)).toBe(1);
    expect(desktop.pressure).toBe(1);
    expect(desktop.pixelRatio(1280, 720, 1)).toBeLessThan(1);
    expect(sample(phone, 120, 30)).toBe(0);
    expect(phone.pressure).toBe(0);
  });

  it('avoids oscillation and retains the original manual preset', () => {
    const budget = new FrameBudget('medium');
    expect(sample(budget, 8, 20)).toBe(1);
    expect(budget.pressure).toBe(2);
    expect(sample(budget, 240, 60)).toBe(0);
    expect(sample(budget, 360, 60)).toBe(1);
    expect(budget.pressure).toBe(1);
    expect(sample(budget, 40, 20)).toBe(1);
    expect(sample(budget, 600, 60)).toBe(0);
    expect(budget.pressure).toBe(2);
    expect(budget.quality).toBe('medium');
  });

  it('recovers to full rendering on sustained healthy frames', () => {
    const budget = new FrameBudget('high', 2);
    expect(sample(budget, 2400, 60)).toBe(2);
    expect(budget.pressure).toBe(0);
    expect(budget.pixelRatio(1280, 720, 1)).toBe(1);
  });

  it('caps real pixels, even above 4K, and preserves small canvases at native detail', () => {
    const healthy = new FrameBudget('high');
    const constrained = new FrameBudget('medium', 2);
    const pixels = 5120 * 2880;
    expect(healthy.pixelRatio(5120, 2880, 2) ** 2 * pixels).toBeLessThanOrEqual(2_621_441);
    expect(constrained.pixelRatio(5120, 2880, 1.5) ** 2 * pixels).toBeLessThanOrEqual(921_601);
    expect(constrained.pixelRatio(390, 844, 1.5)).toBe(1);
    expect(constrained.pixelRatio(372, 220, 1.5)).toBe(1);
    expect(healthy.pixelRatio(390, 844, 1.5)).toBe(1.5);
  });
});
