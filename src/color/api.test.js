import { describe, it, expect } from 'vitest';
import { generateScale, fitScale, checkContrast, exportScales } from './api.js';
import { generateSwatch } from './palette.js';

function maxRgbDelta(a, b) {
  return Math.max(
    Math.abs(a.rgb.r - b.rgb.r),
    Math.abs(a.rgb.g - b.rgb.g),
    Math.abs(a.rgb.b - b.rgb.b),
  );
}

function expectRecoveredSamples(result, samples, maxDelta = 3, maxScaleDrift = 2) {
  for (let i = 0; i < samples.length; i++) {
    const sample = samples[i];
    const recovered = result.swatches.find((swatch) => swatch.scale === sample.scale);
    expect(recovered, `scale ${sample.scale}`).toBeDefined();
    expect(maxRgbDelta(recovered, sample), `scale ${sample.scale}`).toBeLessThanOrEqual(maxDelta);
    expect(Math.abs(result.inputMapping[i].scale - sample.scale), `mapping for ${sample.hex}`).toBeLessThanOrEqual(maxScaleDrift);
  }
}

describe('generateScale', () => {
  it('returns 21 swatches by default', () => {
    const result = generateScale({ hue: 220 });
    expect(result.swatches).toHaveLength(21);
  });

  it('returns specific steps when requested', () => {
    const result = generateScale({ hue: 220, steps: [0, 500, 1000] });
    expect(result.swatches).toHaveLength(3);
    expect(result.swatches.map((s) => s.scale)).toEqual([0, 500, 1000]);
  });

  it('scale 500 has contrast ≥ 4.5 against background', () => {
    const result = generateScale({ hue: 220, saturation: 0.8 });
    const s500 = result.swatches.find((s) => s.scale === 500);
    expect(s500.contrast).toBeGreaterThanOrEqual(4.5);
  });

  it('works on dark background', () => {
    const result = generateScale({ hue: 220, background: '#1a1a2e' });
    expect(result.backgroundLuminance).toBeLessThan(0.05);
    expect(result.swatches[0].contrast).toBeCloseTo(1, 0);
    expect(result.swatches[20].contrast).toBeGreaterThan(15);
  });

  it('returns error for invalid background', () => {
    const result = generateScale({ hue: 220, background: 'notacolor' });
    expect(result.error).toBeDefined();
  });

  it('rejects impossible saturation and step inputs', () => {
    expect(generateScale({ hue: 220, saturation: 5 }).error).toBe(
      'Saturation must be a finite number between 0 and 1',
    );
    expect(generateScale({ hue: 220, steps: [-10, 500, 2000] }).error).toBe(
      'Scale steps must be finite numbers between 0 and 1000',
    );
  });
});

describe('fitScale', () => {
  it('returns error for empty array', () => {
    expect(fitScale([]).error).toBeDefined();
  });

  it('reproduces unlabeled white-background samples at their original scales', () => {
    const sampleScales = [100, 300, 650, 900];
    const satEval = (x) => 0.15 + 0.75 * x;
    const hueEval = (x) => -0.8 + 1.4 * x;
    const samples = sampleScales.map((scale) =>
      generateSwatch(200, 1, scale, satEval, hueEval, 40, 1),
    );

    const result = fitScale(samples.map((sample) => sample.hex), { format: 'full' });

    expect(result.swatches).toHaveLength(21);
    expect(result.inputMapping).toHaveLength(samples.length);
    expectRecoveredSamples(result, samples);
  });

  it('reproduces unlabeled dark-background samples at their original scales', () => {
    const sampleScales = [100, 300, 650, 900];
    const satEval = (x) => 0.15 + 0.75 * x;
    const hueEval = (x) => -0.8 + 1.4 * x;
    const samples = sampleScales.map((scale) =>
      generateSwatch(200, 1, scale, satEval, hueEval, 40, 0),
    );

    const result = fitScale(samples.map((sample) => sample.hex), {
      background: '#000000',
      format: 'full',
    });

    expect(result.swatches).toHaveLength(21);
    expect(result.inputMapping).toHaveLength(samples.length);
    expectRecoveredSamples(result, samples, 4);
  });
});

describe('checkContrast', () => {
  it('white vs black is ~21:1', () => {
    const result = checkContrast('#ffffff', '#000000');
    expect(result.contrast).toBeGreaterThan(20);
    expect(result.meetsAA).toBe(true);
    expect(result.meetsAAA).toBe(true);
  });

  it('returns error for invalid hex', () => {
    expect(checkContrast('#fff', 'notacolor').error).toBeDefined();
  });
});

describe('exportScales', () => {
  it('exports semantically correct values across formats', () => {
    const scale = { hue: 220, saturation: 0.8, name: 'blue', background: '#000000' };
    const expected = Object.fromEntries(
      generateScale({ ...scale, format: 'full' }).swatches
        .filter((swatch) => [0, 500, 1000].includes(swatch.scale))
        .map((swatch) => [swatch.scale, swatch.hex]),
    );

    const css = exportScales([scale], 'css');
    const tw = exportScales([scale], 'tailwind');
    const dtcg = exportScales([scale], 'dtcg');

    expect(css).toContain(`--blue-0: ${expected[0]};`);
    expect(css).toContain(`--blue-500: ${expected[500]};`);
    expect(css).toContain(`--blue-1000: ${expected[1000]};`);
    expect(tw.theme.extend.colors.blue[0]).toBe(expected[0]);
    expect(tw.theme.extend.colors.blue[500]).toBe(expected[500]);
    expect(tw.theme.extend.colors.blue[1000]).toBe(expected[1000]);
    expect(dtcg.blue['0'].$value.hex).toBe(expected[0]);
    expect(dtcg.blue['500'].$value.hex).toBe(expected[500]);
    expect(dtcg.blue['1000'].$value.hex).toBe(expected[1000]);
  });

  it('respects each scale background when exporting a mixed batch', () => {
    const scales = [
      { hue: 220, saturation: 0.8, name: 'whitebg', background: '#ffffff' },
      { hue: 220, saturation: 0.8, name: 'blackbg', background: '#000000' },
    ];
    const white500 = generateScale({ ...scales[0], format: 'full' }).swatches.find((swatch) => swatch.scale === 500).hex;
    const black500 = generateScale({ ...scales[1], format: 'full' }).swatches.find((swatch) => swatch.scale === 500).hex;

    const css = exportScales(scales, 'css');
    const tw = exportScales(scales, 'tailwind');
    const dtcg = exportScales(scales, 'dtcg');

    expect(white500).not.toBe(black500);
    expect(css).toContain(`--whitebg-500: ${white500};`);
    expect(css).toContain(`--blackbg-500: ${black500};`);
    expect(tw.theme.extend.colors.whitebg[500]).toBe(white500);
    expect(tw.theme.extend.colors.blackbg[500]).toBe(black500);
    expect(dtcg.whitebg['500'].$value.hex).toBe(white500);
    expect(dtcg.blackbg['500'].$value.hex).toBe(black500);
  });

  it('rejects duplicate explicit scale names', () => {
    const result = exportScales([
      { hue: 220, saturation: 0.8, name: 'brand' },
      { hue: 120, saturation: 0.8, name: 'brand' },
    ], 'tailwind');

    expect(result).toEqual({
      error: 'Scale names must be unique; duplicate name "brand" would overwrite export output',
    });
  });

  it('rejects duplicate implicit names derived from hue', () => {
    const result = exportScales([
      { hue: 220.4, saturation: 0.8 },
      { hue: 220.49, saturation: 0.8 },
    ], 'dtcg');

    expect(result).toEqual({
      error: 'Scale names must be unique; duplicate name "hue-220" would overwrite export output',
    });
  });
});
