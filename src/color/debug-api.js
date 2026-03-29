import { contrastRatio, foregroundLuminance, yToOkhslLightness, luminanceToScale } from './math.js';
import { generatePalette, parseHexToHueData } from './palette.js';

function json(res, data, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data, null, 2));
}

function parseQuery(url) {
  const params = new URL(url, 'http://localhost').searchParams;
  const obj = {};
  for (const [k, v] of params) obj[k] = v;
  return obj;
}

/**
 * Vite plugin that mounts debug API endpoints under /api/*.
 *
 * Endpoints:
 *
 *   GET /api/contrastRatio?scale=500
 *     → { scale, contrastRatio }
 *
 *   GET /api/foregroundLuminance?scale=500&Yb=1
 *     → { scale, Yb, luminance }
 *
 *   GET /api/yToOkhslLightness?Y=0.1796
 *     → { Y, okhslLightness }
 *
 *   GET /api/palette?hue=220&saturation=0.8
 *     → [{ scale, hex, rgb, luminance }, ...]
 *
 *   GET /api/validate
 *     → Runs known-value checks and returns pass/fail for each
 */
export function debugApi() {
  return {
    name: 'debug-api',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url.startsWith('/api/')) return next();

        const path = req.url.split('?')[0];
        const q = parseQuery(req.url);

        if (path === '/api/contrastRatio') {
          const scale = parseFloat(q.scale);
          if (isNaN(scale)) return json(res, { error: 'scale is required (0-1000)' }, 400);
          return json(res, { scale, contrastRatio: contrastRatio(scale) });
        }

        if (path === '/api/foregroundLuminance') {
          const scale = parseFloat(q.scale);
          const Yb = parseFloat(q.Yb ?? '1');
          if (isNaN(scale)) return json(res, { error: 'scale is required (0-1000)' }, 400);
          return json(res, { scale, Yb, luminance: foregroundLuminance(scale, Yb) });
        }

        if (path === '/api/yToOkhslLightness') {
          const Y = parseFloat(q.Y);
          if (isNaN(Y)) return json(res, { error: 'Y is required (0-1)' }, 400);
          return json(res, { Y, okhslLightness: yToOkhslLightness(Y) });
        }

        if (path === '/api/luminanceToScale') {
          const Y = parseFloat(q.Y);
          if (isNaN(Y)) return json(res, { error: 'Y is required (0-1)' }, 400);
          return json(res, { Y, scale: luminanceToScale(Y) });
        }

        if (path === '/api/parseHex') {
          const hex = q.hex;
          if (!hex) return json(res, { error: 'hex is required' }, 400);
          const data = parseHexToHueData(hex);
          if (!data) return json(res, { error: 'Invalid hex color' }, 400);
          return json(res, data);
        }

        if (path === '/api/palette') {
          const hue = parseFloat(q.hue ?? '220');
          const saturation = parseFloat(q.saturation ?? '0.8');
          return json(res, generatePalette(hue, saturation));
        }

        if (path === '/api/validate') {
          return json(res, runValidation());
        }

        return json(res, { error: 'Unknown endpoint' }, 404);
      });
    },
  };
}

function check(name, actual, expected, tolerance = 0.01) {
  const pass = Math.abs(actual - expected) <= tolerance;
  return { name, actual, expected, tolerance, pass };
}

function runValidation() {
  const results = [];

  // contrastRatio: scale 0 → 1, scale 1000 → ~20.9 (e^3.04)
  results.push(check('contrastRatio(0) ≈ 1', contrastRatio(0), 1, 0.001));
  results.push(check('contrastRatio(1000) ≈ e^3.04 ≈ 20.9', contrastRatio(1000), Math.exp(3.04), 0.1));

  // Two scales 500 apart should give ≥4.5:1 contrast ratio between them.
  // cr(x+500) / cr(x) = e^(3.04*0.5) ≈ 4.57
  const ratio500 = contrastRatio(500) / contrastRatio(0);
  results.push(check('contrastRatio(500)/contrastRatio(0) ≈ 4.57', ratio500, Math.exp(3.04 * 0.5), 0.1));

  // foregroundLuminance: scale 0 on white → Y=1 (white itself)
  results.push(check('foregroundLuminance(0, 1) ≈ 1', foregroundLuminance(0, 1), 1, 0.001));

  // foregroundLuminance: scale 500 on white → Y ≈ 0.18 (per blog post)
  results.push(check('foregroundLuminance(500, 1) ≈ 0.18', foregroundLuminance(500, 1), 0.18, 0.01));

  // foregroundLuminance: scale 1000 on white → Y ≈ 0 (near black)
  results.push(check('foregroundLuminance(1000, 1) ≈ 0', foregroundLuminance(1000, 1), 0, 0.01));

  // yToOkhslLightness: Y=1 → l=1, Y=0 → l≈0
  results.push(check('yToOkhslLightness(1) = 1', yToOkhslLightness(1), 1, 0.001));
  results.push(check('yToOkhslLightness(0) ≈ 0', yToOkhslLightness(0), 0, 0.001));

  // yToOkhslLightness: Y=0.18 → okhsl l ≈ 0.49 (mid-lightness)
  results.push(check('yToOkhslLightness(0.18) ≈ 0.49', yToOkhslLightness(0.18), 0.49, 0.02));

  // Palette: scale 0 should be white-ish (#ffffff at sat=0)
  const neutral = generatePalette(0, 0);
  const s0 = neutral.find(s => s.scale === 0);
  results.push(check('palette(0,0)[0].hex = #ffffff', s0.hex === '#ffffff' ? 1 : 0, 1, 0));

  // Palette: scale 1000 should be near-black at sat=0
  const s1000 = neutral.find(s => s.scale === 1000);
  const s1000dark = s1000.rgb.r < 10 && s1000.rgb.g < 10 && s1000.rgb.b < 10;
  results.push(check('palette(0,0)[1000] ≈ black', s1000dark ? 1 : 0, 1, 0));

  // Palette: scale 500 at sat=0 should be mid-gray (~#767676 range)
  const s500 = neutral.find(s => s.scale === 500);
  results.push(check('palette(0,0)[500].rgb.r ≈ 117 (mid-gray)', s500.rgb.r, 117, 5));

  // WCAG contrast check: scales 0 and 500 should have ≥4.5:1 contrast
  const Y0 = s0.luminance;
  const Y500 = s500.luminance;
  const wcagContrast = (Y0 + 0.05) / (Y500 + 0.05);
  results.push(check('WCAG contrast 0 vs 500 ≥ 4.5', wcagContrast, 4.5, 0.5));

  // luminanceToScale: round-trip with foregroundLuminance
  const rtY500 = foregroundLuminance(500, 1);
  results.push(check('luminanceToScale round-trip at 500', luminanceToScale(rtY500), 500, 0.1));
  const rtY250 = foregroundLuminance(250, 1);
  results.push(check('luminanceToScale round-trip at 250', luminanceToScale(rtY250), 250, 0.1));

  // parseHexToHueData: known color
  const blueData = parseHexToHueData('#3b82f6');
  results.push(check('parseHexToHueData(#3b82f6) hue ≈ 230', blueData.okhsl.h, 230, 10));
  results.push(check('parseHexToHueData(#3b82f6) scale in range', blueData.scale > 300 && blueData.scale < 600 ? 1 : 0, 1, 0));

  const allPassed = results.every(r => r.pass);
  return { allPassed, results };
}
