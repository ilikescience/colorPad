import { describe, it, expect } from 'vitest';
import { generateScale, fitScale, checkContrast, exportScales } from './api.js';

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
});

describe('fitScale', () => {
  it('returns error for empty array', () => {
    expect(fitScale([]).error).toBeDefined();
  });

  it('fits brand colors', () => {
    const result = fitScale(['#e63946', '#457b9d', '#1d3557']);
    expect(result.hue).toBeGreaterThan(0);
    expect(result.swatches).toHaveLength(21);
    expect(result.inputMapping).toHaveLength(3);
  });

  it('fitted palette meets AA at 500 apart', () => {
    const result = fitScale(['#e63946', '#457b9d', '#1d3557']);
    for (let i = 0; i < result.swatches.length; i++) {
      for (let j = i + 1; j < result.swatches.length; j++) {
        if (result.swatches[j].scale - result.swatches[i].scale >= 500) {
          const cr = checkContrast(result.swatches[i].hex, result.swatches[j].hex);
          expect(cr.contrast, `${result.swatches[i].scale} vs ${result.swatches[j].scale}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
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
  it('exports CSS', () => {
    const css = exportScales([{ hue: 220, name: 'blue' }], 'css');
    expect(css).toContain(':root');
    expect(css).toContain('--blue-500');
  });

  it('exports Tailwind', () => {
    const tw = exportScales([{ hue: 220, name: 'blue' }], 'tailwind');
    expect(tw.theme.extend.colors.blue).toBeDefined();
    expect(Object.keys(tw.theme.extend.colors.blue).length).toBe(21);
  });

  it('exports DTCG', () => {
    const dtcg = exportScales([{ hue: 220, name: 'blue' }], 'dtcg');
    expect(dtcg.blue).toBeDefined();
    expect(dtcg.blue['500'].$value.hex).toMatch(/^#[0-9a-f]{6}$/);
  });
});
