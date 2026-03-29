import { describe, it, expect } from 'vitest';
import { contrastRatio, foregroundLuminance, luminanceToScale, rgbLuminance, srgbToLinear, wcagContrast, hexToLuminance, yToOkhslLightness } from './math.js';

describe('contrastRatio', () => {
  it('scale 0 → contrast ratio 1', () => {
    expect(contrastRatio(0)).toBeCloseTo(1, 3);
  });

  it('scale 1000 → contrast ratio ~21', () => {
    expect(contrastRatio(1000)).toBeCloseTo(Math.exp(3.04), 1);
    expect(contrastRatio(1000)).toBeGreaterThan(20);
  });

  it('scale 500 → ratio ≈ 4.57 (√21)', () => {
    expect(contrastRatio(500)).toBeCloseTo(4.57, 1);
  });

  it('ratio between scales 500 apart ≈ 4.57', () => {
    for (const base of [0, 100, 250, 500]) {
      const ratio = contrastRatio(base + 500) / contrastRatio(base);
      expect(ratio).toBeCloseTo(4.57, 1);
    }
  });
});

describe('foregroundLuminance + luminanceToScale round-trip', () => {
  it('round-trips on white background', () => {
    for (const scale of [0, 50, 250, 500, 750, 1000]) {
      const Y = foregroundLuminance(scale, 1);
      const back = luminanceToScale(Y, 1);
      expect(back).toBeCloseTo(scale, 1);
    }
  });

  it('round-trips on dark background', () => {
    for (const scale of [0, 50, 250, 500, 750, 1000]) {
      const Y = foregroundLuminance(scale, 0.01);
      const back = luminanceToScale(Y, 0.01);
      expect(back).toBeCloseTo(scale, 1);
    }
  });

  it('scale 0 on white → Y ≈ 1 (white itself)', () => {
    expect(foregroundLuminance(0, 1)).toBeCloseTo(1, 3);
  });

  it('scale 1000 on white → Y ≈ 0 (black)', () => {
    expect(foregroundLuminance(1000, 1)).toBeCloseTo(0, 2);
  });

  it('scale 0 on dark → Y ≈ Yb (background)', () => {
    expect(foregroundLuminance(0, 0.01)).toBeCloseTo(0.01, 2);
  });

  it('scale 1000 on dark → Y high (near white)', () => {
    expect(foregroundLuminance(1000, 0.01)).toBeGreaterThan(0.5);
  });
});

describe('rgbLuminance', () => {
  it('white → 1', () => {
    expect(rgbLuminance(1, 1, 1)).toBeCloseTo(1, 5);
  });

  it('black → 0', () => {
    expect(rgbLuminance(0, 0, 0)).toBeCloseTo(0, 5);
  });

  it('matches manual WCAG formula', () => {
    const r = 0.5, g = 0.3, b = 0.8;
    const manual = 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
    expect(rgbLuminance(r, g, b)).toBeCloseTo(manual, 10);
  });
});

describe('wcagContrast', () => {
  it('white vs black → 21:1', () => {
    expect(wcagContrast(1, 0)).toBeCloseTo(21, 1);
  });

  it('same color → 1:1', () => {
    expect(wcagContrast(0.5, 0.5)).toBeCloseTo(1, 5);
  });

  it('order-independent', () => {
    expect(wcagContrast(0.2, 0.8)).toBe(wcagContrast(0.8, 0.2));
  });
});

describe('hexToLuminance', () => {
  it('white → ~1', () => {
    expect(hexToLuminance('#ffffff')).toBeCloseTo(1, 3);
  });

  it('black → ~0', () => {
    expect(hexToLuminance('#000000')).toBeCloseTo(0, 3);
  });

  it('handles no-hash input', () => {
    expect(hexToLuminance('ffffff')).toBeCloseTo(1, 3);
  });

  it('returns null for invalid', () => {
    expect(hexToLuminance('xyz')).toBeNull();
  });
});
