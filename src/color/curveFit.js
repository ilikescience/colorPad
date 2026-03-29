import { monotoneCubic } from './spline.js';
import { parseHexToHueData, generateSwatch } from './palette.js';
import { differenceEuclidean, parse } from 'culori';

// Below this OKHsl saturation, hue is perceptually undefined
const NEUTRAL_THRESHOLD = 0.05;
const deltaEOklab = differenceEuclidean('oklab');

function circularSignedDistance(h, base) {
  let d = h - base;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
}

function circularMean(hues, weights) {
  let sinSum = 0, cosSum = 0;
  for (let i = 0; i < hues.length; i++) {
    const rad = hues[i] * Math.PI / 180;
    sinSum += weights[i] * Math.sin(rad);
    cosSum += weights[i] * Math.cos(rad);
  }
  if (sinSum === 0 && cosSum === 0) return hues[0] ?? 0;
  return (Math.atan2(sinSum, cosSum) * 180 / Math.PI + 360) % 360;
}

function deduplicateByX(targets) {
  const map = new Map();
  for (const t of targets) {
    const key = Math.round(t.x * 10000);
    if (map.has(key)) {
      const existing = map.get(key);
      existing.ySum += t.y;
      existing.count += 1;
    } else {
      map.set(key, { x: t.x, ySum: t.y, count: 1 });
    }
  }
  return [...map.values()]
    .map(({ x, ySum, count }) => ({ x, y: ySum / count }))
    .sort((a, b) => a.x - b.x);
}

function ensureEndpoints(targets, zeroAtEdges) {
  const result = [...targets];
  const edgeY = zeroAtEdges ? 0 : result[0].y;
  const edgeYEnd = zeroAtEdges ? 0 : result[result.length - 1].y;
  if (result[0].x > 0.001) result.unshift({ x: 0, y: edgeY });
  if (result[result.length - 1].x < 0.999) result.push({ x: 1, y: edgeYEnd });
  return result;
}

/**
 * Fit a simplified set of control points to target values using greedy point removal.
 * Returns [{x, y}] that, when passed to monotoneCubic(), approximates all targets.
 */
export function fitCurveToPoints(targets, maxPoints = 7, maxError = 0.02) {
  if (targets.length <= maxPoints) return targets.map(({ x, y }) => ({ x, y }));

  let controlPoints = targets.map(({ x, y }) => ({ x, y }));

  while (controlPoints.length > 2) {
    let bestIdx = -1;
    let bestMaxErr = Infinity;

    for (let i = 1; i < controlPoints.length - 1; i++) {
      const removed = controlPoints.splice(i, 1)[0];
      const curve = monotoneCubic(controlPoints);

      let maxErr = 0;
      for (const target of targets) {
        const err = Math.abs(curve(target.x) - target.y);
        if (err > maxErr) maxErr = err;
      }

      controlPoints.splice(i, 0, removed);

      if (maxErr < bestMaxErr) {
        bestMaxErr = maxErr;
        bestIdx = i;
      }
    }

    if (controlPoints.length <= maxPoints && bestMaxErr > maxError) break;

    controlPoints.splice(bestIdx, 1);
  }

  return controlPoints;
}

/**
 * Fit saturation and hue curves to a group of imported DTCG tokens.
 * Returns {hue, hueRange, satCurve, hueCurve}, or null if no valid tokens.
 */
export function fitImportedGroup(tokens, Yb = 1) {
  const parsed = [];
  for (const token of tokens) {
    const data = parseHexToHueData(token.hex, Yb);
    if (!data) continue;
    const scale = token.scaleFromKey !== null ? token.scaleFromKey : data.scale;
    parsed.push({ x: Math.max(0, Math.min(1, scale / 1000)), h: data.okhsl.h, s: data.okhsl.s });
  }

  parsed.sort((a, b) => a.x - b.x);

  if (parsed.length === 0) return null;

  const chromatic = parsed.filter((p) => p.s >= NEUTRAL_THRESHOLD);

  if (chromatic.length === 0) {
    return {
      hue: 0,
      hueRange: 0,
      satCurve: { preset: null, points: [{ x: 0, y: 0 }, { x: 1, y: 0 }] },
      hueCurve: { preset: 'flat', points: [{ x: 0, y: 0 }, { x: 1, y: 0 }] },
    };
  }

  const baseHue = circularMean(
    chromatic.map((p) => p.h),
    chromatic.map((p) => p.s),
  );

  let maxDist = 0;
  for (const p of chromatic) {
    const dist = Math.abs(circularSignedDistance(p.h, baseHue));
    if (dist > maxDist) maxDist = dist;
  }
  const hueRange = maxDist < 1 ? 0 : Math.ceil(maxDist);

  let satTargets = deduplicateByX(parsed.map((p) => ({ x: p.x, y: p.s })));
  satTargets = ensureEndpoints(satTargets, true);

  let hueTargets;
  if (hueRange === 0) {
    hueTargets = [{ x: 0, y: 0 }, { x: 1, y: 0 }];
  } else {
    hueTargets = deduplicateByX(
      chromatic.map((p) => ({
        x: p.x,
        y: Math.max(-1, Math.min(1, circularSignedDistance(p.h, baseHue) / hueRange)),
      })),
    );
    hueTargets = ensureEndpoints(hueTargets, false);
  }

  const satPoints = fitCurveToPoints(satTargets, 7, 0.02);
  const huePoints = fitCurveToPoints(hueTargets, 7, 0.05);

  const fittedHue = Math.round(baseHue);
  const satEval = monotoneCubic(satPoints);
  const hueEval = monotoneCubic(huePoints);

  // Measure fit quality: max Delta E between imported and regenerated colors
  let maxDeltaE = 0;
  for (const token of tokens) {
    const data = parseHexToHueData(token.hex, Yb);
    if (!data) continue;
    const scale = token.scaleFromKey !== null ? token.scaleFromKey : data.scale;
    const regen = generateSwatch(fittedHue, 1, Math.max(0, Math.min(1000, scale)), satEval, hueEval, hueRange, Yb);
    const orig = parse(token.hex);
    const gen = parse(regen.hex);
    if (orig && gen) {
      const de = deltaEOklab(orig, gen);
      if (de > maxDeltaE) maxDeltaE = de;
    }
  }

  return {
    hue: fittedHue,
    hueRange,
    satCurve: { preset: null, points: satPoints },
    hueCurve: { preset: null, points: huePoints },
    maxDeltaE,
  };
}
