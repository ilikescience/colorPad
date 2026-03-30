import { describe, it, expect } from 'vitest';
import { generatePalette, generateSwatch, parseHexToHueData, mergePinsIntoPalette, applyOverrides, huesToDTCG, huesToCSS, huesToTailwind, buildEvalPair, findMatchingHue } from './palette.js';
import { rgbLuminance, wcagContrast } from './math.js';
import { monotoneCubic, SAT_PRESETS } from './spline.js';

function swatchLuminance(swatch) {
  return rgbLuminance(swatch.rgb.r / 255, swatch.rgb.g / 255, swatch.rgb.b / 255);
}

function swatchContrast(a, b) {
  return wcagContrast(swatchLuminance(a), swatchLuminance(b));
}

// ─────────────────────────────────────────────────────────
// THE CORE INVARIANT
// Any two swatches 500+ apart must meet WCAG AA (4.5:1)
// ─────────────────────────────────────────────────────────

describe('500-apart pairs meet WCAG AA', () => {
  const hues = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330];
  const saturations = [0, 0.2, 0.5, 0.8, 1.0];

  for (const hue of hues) {
    for (const sat of saturations) {
      it(`hue ${hue}° sat ${sat} on white background`, () => {
        const palette = generatePalette(hue, sat, undefined, undefined, 30, 1);
        for (let i = 0; i < palette.length; i++) {
          for (let j = i + 1; j < palette.length; j++) {
            if (palette[j].scale - palette[i].scale >= 500) {
              const cr = swatchContrast(palette[i], palette[j]);
              expect(cr, `scale ${palette[i].scale} vs ${palette[j].scale}`).toBeGreaterThanOrEqual(4.5);
            }
          }
        }
      });
    }
  }

  // Dark backgrounds: AA guarantee holds where both target luminances
  // are within sRGB gamut (Y ∈ [0,1]). Very dark Yb causes the high end
  // to exceed Y=1 (sRGB ceiling), reducing achievable contrast.
  // Test the 0-vs-500 pair which stays in gamut for any Yb.
  const darkBgs = [0.005, 0.01, 0.05];
  for (const Yb of darkBgs) {
    for (const hue of [0, 120, 240]) {
      it(`hue ${hue}° on dark background Yb=${Yb}: scale 0 vs 500 meets AA`, () => {
        const palette = generatePalette(hue, 0.8, undefined, undefined, 30, Yb);
        const s0 = palette.find((s) => s.scale === 0);
        const s500 = palette.find((s) => s.scale === 500);
        const cr = swatchContrast(s0, s500);
        expect(cr).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
});

describe('palette boundary values', () => {
  it('scale 0 on white is white at sat=0', () => {
    const p = generatePalette(0, 0, undefined, undefined, 30, 1);
    expect(p[0].hex).toBe('#ffffff');
  });

  it('scale 1000 on white is near-black at sat=0', () => {
    const p = generatePalette(0, 0, undefined, undefined, 30, 1);
    const last = p[p.length - 1];
    expect(last.rgb.r).toBeLessThan(5);
    expect(last.rgb.g).toBeLessThan(5);
    expect(last.rgb.b).toBeLessThan(5);
  });

  it('scale 0 on dark bg matches the background', () => {
    const Yb = 0.01;
    const p = generatePalette(220, 0.8, undefined, undefined, 30, Yb);
    const lum = swatchLuminance(p[0]);
    expect(lum).toBeCloseTo(Yb, 1);
  });

  it('scale 1000 on dark bg is near-white', () => {
    const p = generatePalette(220, 0.8, undefined, undefined, 30, 0.01);
    const last = p[p.length - 1];
    expect(swatchLuminance(last)).toBeGreaterThan(0.8);
  });

  it('palette has 21 standard steps', () => {
    const p = generatePalette(220, 0.8);
    expect(p).toHaveLength(21);
    expect(p[0].scale).toBe(0);
    expect(p[20].scale).toBe(1000);
  });
});

describe('generateSwatch', () => {
  it('matches generatePalette at standard steps', () => {
    const palette = generatePalette(220, 0.8);
    for (const swatch of palette) {
      const single = generateSwatch(220, 0.8, swatch.scale);
      expect(single.hex).toBe(swatch.hex);
    }
  });

  it('works at arbitrary scales', () => {
    const swatch = generateSwatch(220, 0.8, 437);
    expect(swatch.scale).toBe(437);
    expect(swatch.hex).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('passes Yb through correctly', () => {
    const white = generateSwatch(220, 0.8, 500, undefined, undefined, 30, 1);
    const dark = generateSwatch(220, 0.8, 500, undefined, undefined, 30, 0.01);
    expect(white.hex).not.toBe(dark.hex);
  });
});

describe('solveOkhslLightness (implicit via generateSwatch)', () => {
  it('actual luminance matches target for saturated purple', () => {
    // This was the bug: purple at scale 500 had 4.36:1 instead of 4.57:1
    const swatch = generateSwatch(270, 0.8, 500, undefined, undefined, 30, 1);
    const actualY = swatchLuminance(swatch);
    const targetY = 0.1796; // foregroundLuminance(500, 1)
    expect(actualY).toBeCloseTo(targetY, 2);
  });

  it('actual luminance matches target across hues', () => {
    for (const hue of [0, 60, 120, 180, 240, 300]) {
      const swatch = generateSwatch(hue, 0.9, 500, undefined, undefined, 30, 1);
      const actualY = swatchLuminance(swatch);
      expect(actualY, `hue ${hue}`).toBeCloseTo(0.1796, 2);
    }
  });
});

describe('parseHexToHueData', () => {
  it('parses valid hex', () => {
    const data = parseHexToHueData('#3b82f6');
    expect(data).not.toBeNull();
    expect(data.hex).toBe('#3b82f6');
    expect(data.scale).toBeGreaterThan(0);
    expect(data.scale).toBeLessThan(1000);
  });

  it('returns null for invalid', () => {
    expect(parseHexToHueData('notacolor')).toBeNull();
  });

  it('respects Yb parameter', () => {
    const white = parseHexToHueData('#808080', 1);
    const dark = parseHexToHueData('#808080', 0.01);
    expect(white.scale).not.toBeCloseTo(dark.scale, 0);
  });
});

describe('mergePinsIntoPalette', () => {
  it('pins win over generated swatches at same scale', () => {
    const palette = [{ scale: 500, hex: '#aabbcc', rgb: { r: 170, g: 187, b: 204 } }];
    const pins = [{ id: '1', scale: 500, hex: '#ff0000', rgb: { r: 255, g: 0, b: 0 }, luminance: 0.2 }];
    const merged = mergePinsIntoPalette(palette, pins);
    const at500 = merged.filter((s) => s.scale === 500);
    expect(at500).toHaveLength(1);
    expect(at500[0].hex).toBe('#ff0000');
    expect(at500[0].pinned).toBe(true);
  });
});

describe('applyOverrides', () => {
  it('replaces swatch color at overridden scale', () => {
    const swatches = [{ scale: 500, hex: '#3b82f6', rgb: { r: 59, g: 130, b: 246 }, luminance: 0.2 }];
    const overrides = { 500: { h: 0, s: 0, l: 0 } };
    const result = applyOverrides(swatches, overrides);
    expect(result[0].hex).toBe('#000000');
    expect(result[0].hasOverride).toBe(true);
  });

  it('does not override pinned swatches', () => {
    const swatches = [{ scale: 500, hex: '#3b82f6', rgb: { r: 59, g: 130, b: 246 }, luminance: 0.2, pinned: true }];
    const overrides = { 500: { h: 0, s: 0, l: 0 } };
    const result = applyOverrides(swatches, overrides);
    expect(result[0].hex).toBe('#3b82f6');
  });
});

describe('export includes overrides', () => {
  const hue = {
    hue: 220, saturation: 0.8, name: 'blue',
    pins: [], steps: [], removedSteps: [],
    overrides: { 500: { h: 0, s: 0, l: 0 } },
  };
  const satEval = monotoneCubic(SAT_PRESETS.parabolic);
  const palette = generatePalette(220, 0.8, satEval, () => 0, 30, 1);
  const ep = [{ satEval, hueEval: () => 0, saturation: 0.8, hueRange: 30 }];

  it('DTCG export applies override', () => {
    const dtcg = huesToDTCG([hue], [palette], ep, 1);
    expect(dtcg.blue['500'].$value.hex).toBe('#000000');
  });

  it('CSS export applies override', () => {
    const css = huesToCSS([hue], [palette], ep, 1);
    expect(css).toContain('--blue-500: #000000');
  });

  it('Tailwind export applies override', () => {
    const tw = huesToTailwind([hue], [palette], ep, 1);
    expect(tw.theme.extend.colors.blue[500]).toBe('#000000');
  });
});

describe('custom hue curves stay consistent across render, matching, and export', () => {
  it('uses absolute saturation when only the hue curve is customized', () => {
    const globalSatCurve = { points: SAT_PRESETS.parabolic };
    const globalHueCurve = { points: [{ x: 0, y: 0 }, { x: 1, y: 0 }] };
    const hue = {
      hue: 220,
      saturation: 0.4,
      name: 'blue',
      pins: [],
      steps: [],
      removedSteps: [],
      satCurve: null,
      hueCurve: { preset: null, points: [{ x: 0, y: 0 }, { x: 0.5, y: 1 }, { x: 1, y: 0 }] },
      hueRange: 30,
    };

    const evalPair = buildEvalPair(hue, globalSatCurve, globalHueCurve);
    const ui500 = generateSwatch(hue.hue, evalPair.saturation, 500, evalPair.satEval, evalPair.hueEval, evalPair.hueRange, 1);
    const palette = generatePalette(hue.hue, evalPair.saturation, evalPair.satEval, evalPair.hueEval, evalPair.hueRange, 1);
    const css = huesToCSS([hue], [palette], [evalPair], 1);
    const tw = huesToTailwind([hue], [palette], [evalPair], 1);
    const match = findMatchingHue([hue], ui500.hex, 500, globalSatCurve, globalHueCurve, 1);

    expect(evalPair.saturation).toBe(1);
    expect(css).toContain(`--blue-500: ${ui500.hex};`);
    expect(tw.theme.extend.colors.blue[500]).toBe(ui500.hex);
    expect(match).toBe(hue);
  });
});

describe('pin export merging', () => {
  it('emits a single same-scale value in CSS and Tailwind exports', () => {
    const hue = {
      hue: 220,
      saturation: 0.8,
      name: 'blue',
      pins: [{ id: 'pin-1', scale: 500.1, hex: '#000000', rgb: { r: 0, g: 0, b: 0 }, luminance: 0 }],
      steps: [],
      removedSteps: [],
    };
    const palette = generatePalette(220, 0.8);
    const css = huesToCSS([hue], [palette], undefined, 1);
    const tw = huesToTailwind([hue], [palette], undefined, 1);
    const css500 = css.split('\n').filter((line) => line.includes('--blue-500:'));

    expect(css500).toEqual(['  --blue-500: #000000;']);
    expect(tw.theme.extend.colors.blue[500]).toBe('#000000');
  });
});
