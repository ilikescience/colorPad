import { converter, parse, formatHex, clampRgb } from 'culori';

const toOkhsl = converter('okhsl');
const toRgbMath = converter('rgb');

/**
 * Scale value (0–1000) → WCAG contrast ratio.
 * The constant 3.04 ≈ ln(21), mapping scale 1000 to the WCAG maximum contrast ratio of 21:1.
 */
export function contrastRatio(scale) {
  return Math.exp(3.04 * (scale / 1000));
}

/**
 * Given a scale value and background luminance Yb,
 * return the target foreground CIE Y luminance.
 *
 * Light backgrounds (Yb > 0.18): darker foreground
 * Dark backgrounds (Yb ≤ 0.18): lighter foreground
 */
export function foregroundLuminance(scale, Yb) {
  const x = scale / 1000;
  const cr = Math.exp(3.04 * x);

  if (Yb > 0.18) {
    return (Yb + 0.05) / cr - 0.05;
  }
  return cr * (Yb + 0.05) - 0.05;
}

/**
 * CIE Y luminance → scale value (0–1000).
 * Algebraic inverse of foregroundLuminance.
 */
export function luminanceToScale(Y, Yb = 1) {
  if (Yb > 0.18) {
    return (1000 / 3.04) * Math.log((Yb + 0.05) / (Y + 0.05));
  }
  return (1000 / 3.04) * Math.log((Y + 0.05) / (Yb + 0.05));
}

/**
 * WCAG relative luminance from linear RGB channels (each 0–1).
 * Coefficients from the sRGB color space definition (ITU-R BT.709).
 */
export function rgbLuminance(r, g, b) {
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

/**
 * sRGB channel (0–1, gamma-encoded) → linear luminance component.
 */
export function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/**
 * WCAG contrast ratio between two CIE Y luminance values.
 */
export function wcagContrast(Y1, Y2) {
  const lighter = Math.max(Y1, Y2);
  const darker = Math.min(Y1, Y2);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Hex color string → CIE Y luminance. Returns null for invalid input.
 */
export function hexToLuminance(hex) {
  const c = parse(hex?.startsWith?.('#') ? hex : `#${hex}`);
  if (!c) return null;
  const rgb = toRgbMath(c);
  return rgbLuminance(rgb.r, rgb.g, rgb.b);
}

export function yToOkhslLightness(Y) {
  Y = Math.max(0, Math.min(1, Y));
  // sRGB gamma transfer (IEC 61966-2-1)
  const srgb = Y <= 0.0031308
    ? 12.92 * Y
    : 1.055 * Math.pow(Y, 1 / 2.4) - 0.055;
  const result = toOkhsl({ mode: 'rgb', r: srgb, g: srgb, b: srgb });
  return result.l;
}
