/**
 * colorPad API — pure functions for LLM/programmatic access.
 *
 * Two core capabilities:
 *   1. generateScale(opts) — create a palette from scratch
 *   2. fitScale(hexes, opts) — derive a palette from existing colors
 *
 * All functions are stateless, synchronous, JSON-serializable I/O.
 */

import { generatePalette, generateSwatch, parseHexToHueData } from './palette.js';
import { wcagContrast, hexToLuminance } from './math.js';
import { monotoneCubic } from './spline.js';
import { fitImportedGroup } from './curveFit.js';
import { parse, formatHex, clampRgb, converter } from 'culori';

const toRgb = converter('rgb');
const SCALE_FORMATS = new Set(['hex', 'rgb', 'full']);
const EXPORT_FORMATS = new Set(['css', 'tailwind', 'dtcg']);

/**
 * Generate a full color scale from parameters.
 *
 * @param {object} opts
 * @param {number} opts.hue - Hue angle 0–360
 * @param {number} [opts.saturation=0.8] - Peak saturation 0–1
 * @param {string} [opts.name] - Scale name (used in export keys)
 * @param {string} [opts.background='#ffffff'] - Background hex color
 * @param {number[]} [opts.steps] - Scale values to generate (default: 0,50,100,...,1000)
 * @param {string} [opts.format='hex'] - Output format: 'hex' | 'rgb' | 'full'
 * @returns {object} { name, background, swatches: [{scale, hex, rgb?, contrast}] }
 */
export function generateScale(opts = {}) {
  const {
    hue = 220,
    saturation = 0.8,
    name = `hue-${Math.round(hue)}`,
    background = '#ffffff',
    steps,
    format = 'hex',
  } = opts;

  const inputError = validateScaleInput({ hue, saturation, name, steps, format });
  if (inputError) return { error: inputError };

  const Yb = hexToLuminance(background);
  if (Yb === null) return { error: 'Invalid background hex' };

  const palette = generatePalette(hue, saturation, undefined, undefined, 30, Yb);

  let swatches = palette;
  if (steps) {
    swatches = steps.map((scale) =>
      generateSwatch(hue, saturation, scale, undefined, undefined, 30, Yb)
    );
  }

  return {
    name,
    background,
    backgroundLuminance: Yb,
    swatches: swatches.map((s) => formatSwatch(s, Yb, format)),
  };
}

/**
 * Fit a color scale to a set of existing hex colors.
 * Derives the best hue, saturation curves, and hue offset curves
 * to reproduce the input colors and extrapolate to all standard steps.
 *
 * @param {string[]} hexes - Array of hex color strings
 * @param {object} [opts]
 * @param {string} [opts.name] - Scale name
 * @param {string} [opts.background='#ffffff'] - Background hex color
 * @param {string} [opts.format='hex'] - Output format: 'hex' | 'rgb' | 'full'
 * @returns {object} { name, hue, hueRange, background, maxDeltaE, inputMapping, swatches }
 */
export function fitScale(hexes, opts = {}) {
  const {
    name,
    background = '#ffffff',
    format = 'hex',
  } = opts;

  if (!Array.isArray(hexes) || hexes.length === 0) {
    return { error: 'hexes must be a non-empty array of hex color strings' };
  }

  const inputError = validateScaleInput({ name, format });
  if (inputError) return { error: inputError };

  const Yb = hexToLuminance(background);
  if (Yb === null) return { error: 'Invalid background hex' };

  const tokens = hexes.map((hex) => {
    const h = hex.startsWith('#') ? hex : `#${hex}`;
    return { key: '', hex: h, scaleFromKey: null };
  });

  const fit = fitImportedGroup(tokens, Yb);
  if (!fit) return { error: 'Could not parse any valid colors from input' };

  const satEval = monotoneCubic(fit.satCurve.points);
  const hueEval = monotoneCubic(fit.hueCurve.points);
  const palette = generatePalette(fit.hue, 1, satEval, hueEval, fit.hueRange, Yb);

  // Map each input hex to its nearest scale position
  const inputMapping = hexes.map((hex) => {
    const data = parseHexToHueData(hex.startsWith('#') ? hex : `#${hex}`, Yb);
    if (!data) return { hex, scale: null, error: 'invalid' };
    return { hex: data.hex, scale: Math.round(data.scale) };
  });

  return {
    name: name || `hue-${fit.hue}`,
    hue: fit.hue,
    hueRange: fit.hueRange,
    background,
    maxDeltaE: Math.round(fit.maxDeltaE * 1000) / 1000,
    satCurvePoints: fit.satCurve.points.length,
    hueCurvePoints: fit.hueCurve.points.length,
    inputMapping,
    swatches: palette.map((s) => formatSwatch(s, Yb, format)),
  };
}

/**
 * Export one or more scales in a given format.
 *
 * @param {object[]} scales - Array of scale definitions, each { hue, saturation?, name?, background? }
 * @param {string} [format='css'] - 'css' | 'tailwind' | 'dtcg'
 * @returns {string|object} Formatted output
 */
export function exportScales(scales, format = 'css') {
  if (!Array.isArray(scales) || scales.length === 0) {
    return { error: 'scales must be a non-empty array of scale definitions' };
  }

  if (!EXPORT_FORMATS.has(format)) {
    return { error: `Unknown format: ${format}` };
  }

  const duplicateNames = validateUniqueScaleNames(scales);
  if (duplicateNames) return { error: duplicateNames };

  const generated = scales.map((scale) => generateScale({ ...scale, format: 'full' }));
  const error = generated.find((result) => result.error);
  if (error) return error;

  if (format === 'css') {
    const lines = [':root {'];
    for (const scale of generated) {
      for (const swatch of scale.swatches) {
        lines.push(`  --${scale.name}-${swatch.scale}: ${swatch.hex};`);
      }
    }
    lines.push('}');
    return lines.join('\n');
  }

  if (format === 'tailwind') {
    const colors = {};
    for (const scale of generated) {
      colors[scale.name] = {};
      for (const swatch of scale.swatches) {
        colors[scale.name][swatch.scale] = swatch.hex;
      }
    }
    return { theme: { extend: { colors } } };
  }

  if (format === 'dtcg') {
    const tokens = {};
    for (const scale of generated) {
      const group = { $type: 'color' };
      for (const swatch of scale.swatches) {
        group[`${swatch.scale}`] = {
          $value: {
            colorSpace: 'srgb',
            components: [
              +(swatch.rgb.r / 255).toFixed(3),
              +(swatch.rgb.g / 255).toFixed(3),
              +(swatch.rgb.b / 255).toFixed(3),
            ],
            hex: swatch.hex,
          },
        };
      }
      tokens[scale.name] = group;
    }
    return tokens;
  }

  return { error: `Unknown format: ${format}` };
}

/**
 * Check the WCAG contrast ratio between two hex colors.
 *
 * @param {string} hex1
 * @param {string} hex2
 * @returns {object} { contrast, meetsAA, meetsAAA }
 */
export function checkContrast(hex1, hex2) {
  const y1 = hexToLuminance(hex1);
  const y2 = hexToLuminance(hex2);
  if (y1 === null || y2 === null) return { error: 'Invalid hex color' };
  const contrast = wcagContrast(y1, y2);
  return {
    hex1: formatHex(clampRgb(toRgb(parse(hex1)))),
    hex2: formatHex(clampRgb(toRgb(parse(hex2)))),
    contrast: Math.round(contrast * 100) / 100,
    meetsAA: contrast >= 4.5,
    meetsAAA: contrast >= 7,
  };
}

/**
 * Map one or more hex colors to their scale positions against a background.
 * This is the "pin" operation — given colors, find where they sit on the 0–1000 scale.
 *
 * @param {string[]} hexes - Array of hex color strings
 * @param {object} [opts]
 * @param {string} [opts.background='#ffffff'] - Background hex color
 * @returns {object} { background, colors: [{ hex, scale, contrast, okhsl }] }
 */
export function colorToScale(hexes, opts = {}) {
  const { background = '#ffffff' } = opts;

  if (!Array.isArray(hexes) || hexes.length === 0) {
    return { error: 'hexes must be a non-empty array of hex color strings' };
  }

  const Yb = hexToLuminance(background);
  if (Yb === null) return { error: 'Invalid background hex' };

  const colors = hexes.map((hex) => {
    const data = parseHexToHueData(hex.startsWith('#') ? hex : `#${hex}`, Yb);
    if (!data) return { hex, scale: null, error: 'invalid' };
    const contrast = Math.round(wcagContrast(data.luminance, Yb) * 100) / 100;
    return {
      hex: data.hex,
      scale: Math.round(data.scale),
      contrast,
      okhsl: { h: Math.round(data.okhsl.h), s: Math.round(data.okhsl.s * 100), l: Math.round(data.okhsl.l * 100) },
    };
  });

  return { background, colors };
}

// ── Helpers ──

function formatSwatch(swatch, Yb, format) {
  const contrast = Math.round(wcagContrast(swatch.luminance, Yb) * 100) / 100;
  const base = { scale: swatch.scale, hex: swatch.hex, contrast };
  if (format === 'rgb') return { ...base, rgb: swatch.rgb };
  if (format === 'full') return { ...base, rgb: swatch.rgb, luminance: swatch.luminance };
  return base;
}

function validateScaleInput({ hue, saturation, name, steps, format }) {
  if (hue !== undefined && !isFiniteNumberInRange(hue, 0, 360)) {
    return 'Hue must be a finite number between 0 and 360';
  }

  if (saturation !== undefined && !isFiniteNumberInRange(saturation, 0, 1)) {
    return 'Saturation must be a finite number between 0 and 1';
  }

  if (name !== undefined && (typeof name !== 'string' || !name.trim())) {
    return 'Scale name must be a non-empty string';
  }

  if (steps !== undefined) {
    if (!Array.isArray(steps) || steps.length === 0) {
      return 'Steps must be a non-empty array of scale values between 0 and 1000';
    }

    const invalidStep = steps.find((step) => !isFiniteNumberInRange(step, 0, 1000));
    if (invalidStep !== undefined) {
      return 'Scale steps must be finite numbers between 0 and 1000';
    }
  }

  if (format !== undefined && !SCALE_FORMATS.has(format)) {
    return `Unknown format: ${format}`;
  }

  return null;
}

function validateUniqueScaleNames(scales) {
  const seen = new Set();

  for (const scale of scales) {
    const inputError = validateScaleInput(scale);
    if (inputError) return inputError;

    const name = scale.name || `hue-${Math.round(scale.hue)}`;
    if (seen.has(name)) {
      return `Scale names must be unique; duplicate name "${name}" would overwrite export output`;
    }
    seen.add(name);
  }

  return null;
}

function isFiniteNumberInRange(value, min, max) {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}
