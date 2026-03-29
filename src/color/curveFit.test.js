import { describe, it, expect } from 'vitest';
import { fitCurveToPoints, fitImportedGroup } from './curveFit.js';
import { generatePalette, generateSwatch } from './palette.js';
import { rgbLuminance } from './math.js';
import { monotoneCubic } from './spline.js';

function swatchLuminance(swatch) {
  return rgbLuminance(swatch.rgb.r / 255, swatch.rgb.g / 255, swatch.rgb.b / 255);
}

describe('fitCurveToPoints', () => {
  it('returns input unchanged if <= maxPoints', () => {
    const pts = [{ x: 0, y: 0 }, { x: 0.5, y: 1 }, { x: 1, y: 0 }];
    const result = fitCurveToPoints(pts, 7);
    expect(result).toHaveLength(3);
  });

  it('reduces to maxPoints', () => {
    const pts = Array.from({ length: 21 }, (_, i) => ({ x: i / 20, y: Math.sin(i / 20 * Math.PI) }));
    const result = fitCurveToPoints(pts, 5);
    expect(result.length).toBeLessThanOrEqual(5);
  });

  it('preserves endpoints', () => {
    const pts = Array.from({ length: 21 }, (_, i) => ({ x: i / 20, y: i / 20 }));
    const result = fitCurveToPoints(pts, 3);
    expect(result[0].x).toBe(0);
    expect(result[result.length - 1].x).toBe(1);
  });

  it('fitted curve approximates targets within tolerance', () => {
    const pts = Array.from({ length: 21 }, (_, i) => ({ x: i / 20, y: Math.sin(i / 20 * Math.PI) }));
    const result = fitCurveToPoints(pts, 7, 0.05);
    const curve = monotoneCubic(result);
    for (const p of pts) {
      expect(Math.abs(curve(p.x) - p.y)).toBeLessThan(0.1);
    }
  });
});

describe('fitImportedGroup', () => {
  it('returns null for empty input', () => {
    expect(fitImportedGroup([])).toBeNull();
  });

  it('fits a single color', () => {
    const result = fitImportedGroup([{ key: '500', hex: '#3b82f6', scaleFromKey: 500 }]);
    expect(result).not.toBeNull();
    expect(result.satCurve).toBeDefined();
  });

  it('round-trips a white-background palette', () => {
    const orig = generatePalette(220, 0.8, undefined, undefined, 30, 1);
    const tokens = orig.map((s) => ({ key: String(s.scale), hex: s.hex, scaleFromKey: s.scale }));
    const fit = fitImportedGroup(tokens, 1);
    expect(fit.maxDeltaE).toBeLessThan(0.1);
  });

  it('round-trips a dark-background palette', () => {
    const Yb = 0.01;
    const orig = generatePalette(270, 0.8, undefined, undefined, 30, Yb);
    const tokens = orig.map((s) => ({ key: String(s.scale), hex: s.hex, scaleFromKey: s.scale }));
    const fit = fitImportedGroup(tokens, Yb);
    expect(fit.maxDeltaE).toBeLessThan(0.1);

    // Regenerate and compare
    const satEval = monotoneCubic(fit.satCurve.points);
    const hueEval = monotoneCubic(fit.hueCurve.points);
    const regen = generatePalette(fit.hue, 1, satEval, hueEval, fit.hueRange, Yb);
    for (let i = 0; i < orig.length; i++) {
      const dr = Math.abs(orig[i].rgb.r - regen[i].rgb.r);
      const dg = Math.abs(orig[i].rgb.g - regen[i].rgb.g);
      const db = Math.abs(orig[i].rgb.b - regen[i].rgb.b);
      expect(Math.max(dr, dg, db), `scale ${orig[i].scale}`).toBeLessThanOrEqual(3);
    }
  });

  it('handles all-neutral input', () => {
    const tokens = [
      { key: '0', hex: '#ffffff', scaleFromKey: 0 },
      { key: '500', hex: '#808080', scaleFromKey: 500 },
      { key: '1000', hex: '#000000', scaleFromKey: 1000 },
    ];
    const fit = fitImportedGroup(tokens, 1);
    expect(fit.hue).toBe(0);
    expect(fit.hueRange).toBe(0);
  });

  it('fitted palette still meets WCAG AA', () => {
    const tokens = [
      { key: '', hex: '#e63946', scaleFromKey: null },
      { key: '', hex: '#457b9d', scaleFromKey: null },
      { key: '', hex: '#1d3557', scaleFromKey: null },
    ];
    const fit = fitImportedGroup(tokens, 1);
    const satEval = monotoneCubic(fit.satCurve.points);
    const hueEval = monotoneCubic(fit.hueCurve.points);
    const palette = generatePalette(fit.hue, 1, satEval, hueEval, fit.hueRange, 1);

    for (let i = 0; i < palette.length; i++) {
      for (let j = i + 1; j < palette.length; j++) {
        if (palette[j].scale - palette[i].scale >= 500) {
          const y1 = swatchLuminance(palette[i]);
          const y2 = swatchLuminance(palette[j]);
          const cr = (Math.max(y1, y2) + 0.05) / (Math.min(y1, y2) + 0.05);
          expect(cr, `${palette[i].scale} vs ${palette[j].scale}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });
});
