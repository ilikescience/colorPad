import { converter, formatHex, clampRgb, parse, differenceEuclidean } from 'culori';
import { foregroundLuminance, yToOkhslLightness, luminanceToScale, rgbLuminance } from './math.js';
import { monotoneCubic } from './spline.js';

const toRgb = converter('rgb');
const toOkhsl = converter('okhsl');

const STEPS = Array.from({ length: 21 }, (_, i) => i * 50);

const defaultSatEval = (x) => -4 * x * x + 4 * x;
const defaultHueEval = () => 0;

/**
 * Find the OKHsl lightness that produces a target CIE Y luminance
 * for a specific hue and saturation. Uses binary search because
 * OKHsl L → Y is hue/saturation-dependent with no closed-form inverse.
 */
function solveOkhslLightness(targetY, h, s) {
  targetY = Math.max(0, Math.min(1, targetY));
  if (s < 0.001) return yToOkhslLightness(targetY); // neutral — no chromaticity error
  let lo = 0, hi = 1;
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) / 2;
    const rgb = clampRgb(toRgb({ mode: 'okhsl', h, s, l: mid }));
    const y = rgbLuminance(rgb.r, rgb.g, rgb.b);
    if (y > targetY) hi = mid; else lo = mid;
  }
  return (lo + hi) / 2;
}

/**
 * Generate a palette for a given hue and saturation.
 *
 * @param {number} hue - Hue angle in degrees (0–360)
 * @param {number} saturation - Peak saturation (0–1)
 * @param {Function} satEval - Saturation curve evaluator (x in [0,1]) → multiplier
 * @param {Function} hueEval - Hue offset curve evaluator (x in [0,1]) → offset multiplier
 * @param {number} hueRange - Max hue offset in degrees
 * @returns {Array<{scale: number, hex: string, rgb: {r: number, g: number, b: number}, luminance: number}>}
 */
export function generatePalette(hue, saturation, satEval = defaultSatEval, hueEval = defaultHueEval, hueRange = 30, Yb = 1) {
  return STEPS.map((scale) => generateSwatch(hue, saturation, scale, satEval, hueEval, hueRange, Yb));
}

/**
 * Generate a single swatch at an arbitrary scale.
 */
export function generateSwatch(hue, saturation, scale, satEval = defaultSatEval, hueEval = defaultHueEval, hueRange = 30, Yb = 1) {
  const Y = foregroundLuminance(scale, Yb);
  const x = scale / 1000;
  const s = saturation * satEval(x);
  const h = hue + hueEval(x) * hueRange;
  const l = solveOkhslLightness(Y, h, s);
  const rgb = clampRgb(toRgb({ mode: 'okhsl', h, s, l }));
  const hex = formatHex(rgb);
  return {
    scale,
    hex,
    rgb: { r: Math.round(rgb.r * 255), g: Math.round(rgb.g * 255), b: Math.round(rgb.b * 255) },
    luminance: Y,
  };
}

/**
 * Parse a hex string into hue data for pin matching.
 */
export function parseHexToHueData(hex, Yb = 1) {
  const parsed = parse(hex);
  if (!parsed) return null;
  const rgb = toRgb(parsed);
  const okhsl = toOkhsl(parsed);
  const Y = rgbLuminance(rgb.r, rgb.g, rgb.b);
  const scale = luminanceToScale(Y, Yb);
  return {
    hex: formatHex(rgb),
    okhsl: { h: okhsl.h ?? 0, s: okhsl.s, l: okhsl.l },
    luminance: Y,
    scale: Math.max(0, Math.min(1000, scale)),
    rgb: { r: Math.round(rgb.r * 255), g: Math.round(rgb.g * 255), b: Math.round(rgb.b * 255) },
  };
}

const deltaEOklab = differenceEuclidean('oklab');
// 0.3 OKLab Delta E ≈ "just noticeable" perceptual difference threshold
const MAX_DELTA_E = 0.3;

export function usesAbsoluteSaturation(hue) {
  return hue.satCurve !== null || hue.hueCurve !== null;
}

export function buildEvalPair(hue, globalSatCurve, globalHueCurve) {
  const satCurve = hue.satCurve ?? globalSatCurve;
  const hueCurve = hue.hueCurve ?? globalHueCurve;
  return {
    satEval: monotoneCubic(satCurve.points),
    hueEval: monotoneCubic(hueCurve.points),
    saturation: usesAbsoluteSaturation(hue) ? 1 : hue.saturation,
    hueRange: hue.hueRange ?? 30,
  };
}

/**
 * Find the hue ramp whose generated swatch at pinScale is closest
 * to pinHex in OKLab perceptual distance (Delta E).
 */
export function findMatchingHue(hues, pinHex, pinScale, globalSatCurve, globalHueCurve, Yb = 1) {
  const pinColor = parse(pinHex);
  if (!pinColor) return null;

  let best = null;
  let bestDist = Infinity;

  for (const hue of hues) {
    const evalPair = buildEvalPair(hue, globalSatCurve, globalHueCurve);
    const swatch = generateSwatch(hue.hue, evalPair.saturation, pinScale, evalPair.satEval, evalPair.hueEval, evalPair.hueRange, Yb);
    const swatchColor = parse(swatch.hex);
    if (!swatchColor) continue;

    const dist = deltaEOklab(pinColor, swatchColor);
    if (dist < bestDist) {
      bestDist = dist;
      best = hue;
    }
  }

  return bestDist <= MAX_DELTA_E ? best : null;
}

/**
 * Apply OKHsl overrides to swatches, replacing generated colors at matching scales.
 */
export function applyOverrides(swatches, overrides) {
  if (!overrides || Object.keys(overrides).length === 0) return swatches;
  return swatches.map((swatch) => {
    if (swatch.pinned) return swatch;
    const ov = overrides[swatch.scale];
    if (!ov) return swatch;
    const okhslColor = { mode: 'okhsl', h: ov.h, s: ov.s, l: ov.l };
    const rgb = clampRgb(toRgb(okhslColor));
    const hex = formatHex(rgb);
    const Y = rgbLuminance(rgb.r, rgb.g, rgb.b);
    return {
      ...swatch,
      hex,
      rgb: { r: Math.round(rgb.r * 255), g: Math.round(rgb.g * 255), b: Math.round(rgb.b * 255) },
      luminance: Y,
      hasOverride: true,
      overrideOkhsl: ov,
    };
  });
}

/**
 * Merge pinned swatches into a generated palette, sorted by scale.
 */
export function mergePinsIntoPalette(palette, pins) {
  if (!pins || pins.length === 0) return palette;
  const pinSwatches = pins.map((pin) => ({
    scale: Math.round(pin.scale),
    hex: pin.hex,
    rgb: pin.rgb,
    luminance: pin.luminance,
    pinned: true,
    pinId: pin.id,
  }));
  // Pins win over generated swatches at the same scale
  const pinScales = new Set(pinSwatches.map((p) => p.scale));
  const filtered = palette.filter((s) => !pinScales.has(s.scale));
  return [...filtered, ...pinSwatches].sort((a, b) => a.scale - b.scale);
}

export function buildRampSwatches(hue, evalPair, Yb = 1) {
  const removed = hue.removedSteps || [];
  const palette = generatePalette(hue.hue, evalPair.saturation, evalPair.satEval, evalPair.hueEval, evalPair.hueRange ?? 30, Yb);
  const filtered = palette.filter((s) => !removed.includes(s.scale));
  const withPins = mergePinsIntoPalette(filtered, hue.pins);
  const stepSwatches = (hue.steps || []).map((scale) => ({
    ...generateSwatch(hue.hue, evalPair.saturation, scale, evalPair.satEval, evalPair.hueEval, evalPair.hueRange ?? 30, Yb),
    customStep: true,
  }));
  const sorted = [...withPins, ...stepSwatches].sort((a, b) => a.scale - b.scale);
  return applyOverrides(sorted, hue.overrides);
}

/**
 * Convert a palette array to DTCG token format with structured color values.
 */
export function paletteToDTCG(name, palette, pins) {
  const group = { $type: 'color' };
  for (const { scale, hex, rgb } of palette) {
    group[`${scale}`] = {
      $value: {
        colorSpace: 'srgb',
        components: [+(rgb.r / 255).toFixed(3), +(rgb.g / 255).toFixed(3), +(rgb.b / 255).toFixed(3)],
        hex,
      },
    };
  }
  if (pins) {
    for (const pin of pins) {
      group[`${Math.round(pin.scale)}-pin`] = {
        $value: {
          colorSpace: 'srgb',
          components: [+(pin.rgb.r / 255).toFixed(3), +(pin.rgb.g / 255).toFixed(3), +(pin.rgb.b / 255).toFixed(3)],
          hex: pin.hex,
        },
        $description: 'Pinned color',
      };
    }
  }
  return { [name]: group };
}

/**
 * Parse a DTCG token file into groups of colors for import.
 * Returns [{ name, tokens: [{ key, hex, scaleFromKey }] }]
 */
export function parseDTCGImport(json) {
  const groups = [];

  function resolveHex(value) {
    if (typeof value === 'string') {
      return value.startsWith('#') ? value : '#' + value;
    }
    if (value && typeof value === 'object') {
      if (value.hex) return value.hex;
      if (value.components) {
        let [r, g, b] = value.components;
        if (r > 1 || g > 1 || b > 1) { r /= 255; g /= 255; b /= 255; }
        return formatHex(clampRgb({ mode: 'rgb', r, g, b }));
      }
    }
    return null;
  }

  function parseScaleKey(key) {
    const match = key.match(/^(\d+)(-pin)?$/);
    return match ? parseInt(match[1], 10) : null;
  }

  function walk(obj, name) {
    const tokens = [];
    const children = [];

    for (const [key, val] of Object.entries(obj)) {
      if (key.startsWith('$')) continue;
      if (val && typeof val === 'object' && '$value' in val) {
        const hex = resolveHex(val.$value);
        if (hex) tokens.push({ key, hex, scaleFromKey: parseScaleKey(key) });
      } else if (val && typeof val === 'object') {
        children.push([key, val]);
      }
    }

    if (tokens.length > 0) {
      groups.push({ name, tokens });
    }

    for (const [childKey, childVal] of children) {
      walk(childVal, childKey);
    }
  }

  walk(json, 'imported');
  return groups;
}

/**
 * Convert all hues to a full DTCG token file.
 * @param {Array} hues - Hue configs
 * @param {Array} palettes - Pre-generated palettes
 * @param {Array} [evalPairs] - Per-hue [{satEval, hueEval}] for custom step generation
 */
function assembleExportPalette(hue, palette, evalPair, Yb) {
  const removed = hue.removedSteps || [];
  const filtered = palette.filter((s) => !removed.includes(s.scale));
  const sat = evalPair?.saturation ?? (usesAbsoluteSaturation(hue) ? 1 : hue.saturation);
  const stepSwatches = (hue.steps || []).map((s) => generateSwatch(hue.hue, sat, s, evalPair?.satEval, evalPair?.hueEval, evalPair?.hueRange ?? 30, Yb));
  const merged = [...filtered, ...stepSwatches];
  return applyOverrides(merged, hue.overrides);
}

export function huesToDTCG(hues, palettes, evalPairs, Yb = 1) {
  const tokens = {};
  hues.forEach((hue, i) => {
    const name = hue.name || `hue-${hue.hue}`;
    const fullPalette = assembleExportPalette(hue, palettes[i], evalPairs?.[i], Yb);
    Object.assign(tokens, paletteToDTCG(name, fullPalette, hue.pins));
  });
  return tokens;
}

function buildFullPalettes(hues, palettes, evalPairs, Yb = 1) {
  return hues.map((hue, i) => {
    const name = hue.name || `hue-${hue.hue}`;
    const exported = mergePinsIntoPalette(assembleExportPalette(hue, palettes[i], evalPairs?.[i], Yb), hue.pins);
    return { name, swatches: exported.map(({ scale, hex }) => ({ scale, hex })) };
  });
}

export function huesToCSS(hues, palettes, evalPairs, Yb = 1) {
  const lines = [':root {'];
  for (const { name, swatches } of buildFullPalettes(hues, palettes, evalPairs, Yb)) {
    for (const { scale, hex } of swatches) {
      lines.push(`  --${name}-${scale}: ${hex};`);
    }
  }
  lines.push('}');
  return lines.join('\n');
}

export function huesToTailwind(hues, palettes, evalPairs, Yb = 1) {
  const colors = {};
  for (const { name, swatches } of buildFullPalettes(hues, palettes, evalPairs, Yb)) {
    colors[name] = {};
    for (const { scale, hex } of swatches) {
      colors[name][scale] = hex;
    }
  }
  return { theme: { extend: { colors } } };
}
