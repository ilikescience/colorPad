import { describe, it, expect } from 'vitest';
import { monotoneCubic, SAT_PRESETS, HUE_PRESETS } from './spline.js';

describe('monotoneCubic', () => {
  it('returns constant for single point', () => {
    const f = monotoneCubic([{ x: 0.5, y: 0.7 }]);
    expect(f(0)).toBe(0.7);
    expect(f(0.5)).toBe(0.7);
    expect(f(1)).toBe(0.7);
  });

  it('linear interpolation for two points', () => {
    const f = monotoneCubic([{ x: 0, y: 0 }, { x: 1, y: 1 }]);
    expect(f(0)).toBeCloseTo(0, 5);
    expect(f(0.5)).toBeCloseTo(0.5, 5);
    expect(f(1)).toBeCloseTo(1, 5);
  });

  it('passes through all control points', () => {
    const pts = SAT_PRESETS.parabolic;
    const f = monotoneCubic(pts);
    for (const p of pts) {
      expect(f(p.x)).toBeCloseTo(p.y, 5);
    }
  });

  it('clamps outside range', () => {
    const f = monotoneCubic([{ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.9 }]);
    expect(f(0)).toBe(0.5);
    expect(f(1)).toBe(0.9);
  });

  it('parabolic preset peaks at x=0.5', () => {
    const f = monotoneCubic(SAT_PRESETS.parabolic);
    expect(f(0.5)).toBeCloseTo(1, 2);
    expect(f(0)).toBeCloseTo(0, 2);
    expect(f(1)).toBeCloseTo(0, 2);
  });

  it('flat preset is constant', () => {
    const f = monotoneCubic(SAT_PRESETS.flat);
    for (let x = 0; x <= 1; x += 0.1) {
      expect(f(x)).toBeCloseTo(1, 5);
    }
  });
});
