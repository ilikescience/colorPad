import { describe, it, expect } from 'vitest';
import { fitCurveToPoints, fitImportedGroup } from './curveFit.js';
import { generatePalette, generateSwatch } from './palette.js';
import { monotoneCubic } from './spline.js';

function maxRgbDelta(a, b) {
  return Math.max(
    Math.abs(a.rgb.r - b.rgb.r),
    Math.abs(a.rgb.g - b.rgb.g),
    Math.abs(a.rgb.b - b.rgb.b),
  );
}

function expectPaletteClose(orig, regen, maxDelta = 3) {
  expect(regen).toHaveLength(orig.length);
  for (let i = 0; i < orig.length; i++) {
    expect(maxRgbDelta(orig[i], regen[i]), `scale ${orig[i].scale}`).toBeLessThanOrEqual(maxDelta);
  }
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
    const satEval = monotoneCubic(fit.satCurve.points);
    const hueEval = monotoneCubic(fit.hueCurve.points);
    const regen = generatePalette(fit.hue, 1, satEval, hueEval, fit.hueRange, 1);
    expectPaletteClose(orig, regen);
  });

  it('round-trips a labeled dark-background palette', () => {
    const Yb = 0.01;
    const orig = generatePalette(270, 0.8, undefined, undefined, 30, Yb);
    const tokens = orig.map((s) => ({ key: String(s.scale), hex: s.hex, scaleFromKey: s.scale }));
    const fit = fitImportedGroup(tokens, Yb);

    const satEval = monotoneCubic(fit.satCurve.points);
    const hueEval = monotoneCubic(fit.hueCurve.points);
    const regen = generatePalette(fit.hue, 1, satEval, hueEval, fit.hueRange, Yb);
    expectPaletteClose(orig, regen);
  });

  it('reproduces unlabeled dark-background samples at their original scales', () => {
    const Yb = 0.01;
    const sampleScales = [100, 300, 650, 900];
    const satEval = (x) => 0.15 + 0.75 * x;
    const hueEval = (x) => -0.8 + 1.4 * x;
    const samples = sampleScales.map((scale) =>
      generateSwatch(200, 1, scale, satEval, hueEval, 40, Yb),
    );
    const tokens = samples.map((sample) => ({ key: '', hex: sample.hex, scaleFromKey: null }));
    const fit = fitImportedGroup(tokens, Yb);

    const fitSatEval = monotoneCubic(fit.satCurve.points);
    const fitHueEval = monotoneCubic(fit.hueCurve.points);

    for (const sample of samples) {
      const regen = generateSwatch(fit.hue, 1, sample.scale, fitSatEval, fitHueEval, fit.hueRange, Yb);
      expect(maxRgbDelta(sample, regen), `scale ${sample.scale}`).toBeLessThanOrEqual(4);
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

  it('reproduces unlabeled white-background samples at their original scales', () => {
    const sampleScales = [100, 300, 650, 900];
    const satEval = (x) => 0.15 + 0.75 * x;
    const hueEval = (x) => -0.8 + 1.4 * x;
    const samples = sampleScales.map((scale) =>
      generateSwatch(200, 1, scale, satEval, hueEval, 40, 1),
    );
    const tokens = samples.map((sample) => ({ key: '', hex: sample.hex, scaleFromKey: null }));
    const fit = fitImportedGroup(tokens, 1);

    const fitSatEval = monotoneCubic(fit.satCurve.points);
    const fitHueEval = monotoneCubic(fit.hueCurve.points);

    for (const sample of samples) {
      const regen = generateSwatch(fit.hue, 1, sample.scale, fitSatEval, fitHueEval, fit.hueRange, 1);
      expect(maxRgbDelta(sample, regen), `scale ${sample.scale}`).toBeLessThanOrEqual(4);
    }
  });
});
