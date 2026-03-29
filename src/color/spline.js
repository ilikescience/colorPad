/**
 * Monotone cubic Hermite interpolation (Fritsch-Carlson).
 * Given sorted [{x, y}, ...] (min 2 points), returns a function evaluating the curve at any x.
 * Clamps outside the point range.
 */
export function monotoneCubic(points) {
  const n = points.length;
  if (n < 2) return () => points[0]?.y ?? 0;
  if (n === 2) {
    const [p0, p1] = points;
    const slope = (p1.y - p0.y) / (p1.x - p0.x || 1);
    return (x) => {
      if (x <= p0.x) return p0.y;
      if (x >= p1.x) return p1.y;
      return p0.y + slope * (x - p0.x);
    };
  }

  const dx = [];
  const dy = [];
  const slopes = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = points[i + 1].x - points[i].x;
    dy[i] = points[i + 1].y - points[i].y;
    slopes[i] = dx[i] === 0 ? 0 : dy[i] / dx[i];
  }

  // Initial tangents: average of neighboring slopes
  const m = [];
  m[0] = slopes[0];
  for (let i = 1; i < n - 1; i++) {
    m[i] = (slopes[i - 1] + slopes[i]) / 2;
  }
  m[n - 1] = slopes[n - 2];

  // Fritsch-Carlson monotonicity constraint
  for (let i = 0; i < n - 1; i++) {
    if (slopes[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
    } else {
      const a = m[i] / slopes[i];
      const b = m[i + 1] / slopes[i];
      const s = a * a + b * b;
      if (s > 9) { // Fritsch-Carlson: a²+b² > 9 means tangent vector would overshoot monotonicity
        const t = 3 / Math.sqrt(s);
        m[i] = t * a * slopes[i];
        m[i + 1] = t * b * slopes[i];
      }
    }
  }

  return (x) => {
    if (x <= points[0].x) return points[0].y;
    if (x >= points[n - 1].x) return points[n - 1].y;

    // Binary search for interval
    let lo = 0, hi = n - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (points[mid].x <= x) lo = mid; else hi = mid;
    }

    const h = dx[lo];
    const t = (x - points[lo].x) / h;
    const t2 = t * t;
    const t3 = t2 * t;

    // Cubic Hermite basis
    return (
      (2 * t3 - 3 * t2 + 1) * points[lo].y +
      (t3 - 2 * t2 + t) * h * m[lo] +
      (-2 * t3 + 3 * t2) * points[lo + 1].y +
      (t3 - t2) * h * m[lo + 1]
    );
  };
}

export const SAT_PRESETS = {
  parabolic: [{ x: 0, y: 0 }, { x: 0.25, y: 0.75 }, { x: 0.5, y: 1 }, { x: 0.75, y: 0.75 }, { x: 1, y: 0 }],
  linear: [{ x: 0, y: 0 }, { x: 0.5, y: 1 }, { x: 1, y: 0 }],
  flat: [{ x: 0, y: 1 }, { x: 1, y: 1 }],
};

export const HUE_PRESETS = {
  flat: [{ x: 0, y: 0 }, { x: 1, y: 0 }],
};
