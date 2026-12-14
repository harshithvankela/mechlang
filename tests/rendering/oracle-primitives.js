// Coordinates are exact grid integers. Segment predicates also accept BigInts
// after all points and distances have been lifted to a common denominator.
export const sub = (a, b) => a.map((x, i) => x - b[i]);
export const add = (a, b) => a.map((x, i) => x + b[i]);
export const mul = (a, k) => a.map((x) => x * k);
export const normal = ([x, y]) => [-y || 0, x];
export const equal = (a, b) => a.every((x, i) => x === b[i]);
export const big = (p) => p.map(BigInt);
export const dot = (a, b) => BigInt(a[0]) * BigInt(b[0]) + BigInt(a[1]) * BigInt(b[1]);
const cross = (a, b) => a[0] * b[1] - b[0] * a[1];
const turn = (a, b, c) => cross(sub(b, a), sub(c, a));
export const corners = ([l, t, r, b]) => [
  [l, t],
  [r, t],
  [r, b],
  [l, b]
];
export const inflate = ([l, t, r, b], d) => [l - d, t - d, r + d, b + d];
export function bounds(points) {
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
export const union = (boxes) => bounds(boxes.flatMap(corners));
export const inside = ([x, y], [l, t, r, b]) => x > l && x < r && y > t && y < b;
export const contains = (a, b) => a[0] <= b[0] && a[1] <= b[1] && a[2] >= b[2] && a[3] >= b[3];

function on(a, b, p) {
  return turn(a, b, p) === 0n && dot(sub(p, a), sub(p, b)) <= 0n;
}
export function intersects(...points) {
  const [a, b, c, d] = points.map(big);
  return (
    on(a, b, c) ||
    on(a, b, d) ||
    on(c, d, a) ||
    on(c, d, b) ||
    (turn(a, b, c) * turn(a, b, d) < 0n && turn(c, d, a) * turn(c, d, b) < 0n)
  );
}
const edges = (poly) => poly.map((a, i) => [a, poly[(i + 1) % poly.length]]);
function enclosed(p, poly) {
  if (poly.length < 3) return false;
  const signs = edges(poly).map(([a, b]) => turn(a, b, p));
  return (
    signs.some((s) => s !== 0n) && (signs.every((s) => s >= 0n) || signs.every((s) => s <= 0n))
  );
}

// Convex sets, including singleton points and closed segments. Return the
// sign of minimum distance minus gap. A touch at gap zero returns zero.
function comparePoint(p, a, b, gap2) {
  const v = sub(b, a),
    u = sub(p, a);
  const length2 = dot(v, v),
    projection = dot(u, v);
  if (projection <= 0n) return dot(u, u) - gap2;
  if (projection >= length2) return dot(sub(p, b), sub(p, b)) - gap2;
  return cross(v, u) ** 2n - gap2 * length2;
}
export function compareDistance(left, right, gap) {
  const a = left.map(big),
    b = right.map(big);
  const g2 = BigInt(gap) ** 2n;
  const overlap = g2 ? -1 : 0;
  if (enclosed(a[0], b) || enclosed(b[0], a)) return overlap;
  let result = 1;
  for (const [p, q] of edges(a))
    for (const [r, s] of edges(b)) {
      if (intersects(p, q, r, s)) return overlap;
      for (const v of [comparePoint(p, r, s, g2), comparePoint(r, p, q, g2)]) {
        if (v < 0n) return -1;
        if (!v) result = 0;
      }
    }
  return result;
}

// Power coefficients in ascending degree, no production imports.
export function power(values) {
  const [a, b, c, d] = values.map(BigInt);
  if (values.length === 2) return [a, b - a];
  if (values.length === 3) return [a, 2n * (b - a), a - 2n * b + c];
  if (values.length !== 4) throw Error('unsupported degree');
  return [a, 3n * (b - a), 3n * (a - 2n * b + c), d - 3n * c + 3n * b - a];
}
export function derivative(coeff) {
  return coeff.slice(1).map((v, i) => v * BigInt(i + 1));
}
export function positive(coeff, allowZero = false) {
  const [c, b = 0n, a = 0n] = coeff;
  if (coeff.length > 3) throw Error('degree exceeds quadratic');
  if (allowZero ? c < 0n || c + b + a < 0n : c <= 0n || c + b + a <= 0n) return false;
  // An interior minimum occurs at -b/(2a). This includes repeated roots.
  return (
    !(a > 0n && b < 0n && -b < 2n * a) || (allowZero ? 4n * a * c >= b * b : 4n * a * c > b * b)
  );
}

// Evaluate restricted power polynomial p((k+t)/d) on [0,1].
// Bound using signed term intervals. Monotone pieces use exact endpoints.
export function range(coeff, k, d) {
  const [a, b, c = 0n, e = 0n] = coeff;
  const A = ((e * k + c * d) * k + b * d * d) * k + a * d ** 3n;
  const B = 3n * e * k * k + 2n * c * k * d + b * d * d;
  const C = 3n * e * k + c * d;
  const delta = B + C + e;
  const terms = [B, C, e];
  const min = terms.reduce((s, x) => (x < 0n ? s + x : s), 0n);
  const max = min === 0n ? delta : delta - min;
  const slope = [B, 2n * C, 3n * e];
  const rising = positive(slope, true);
  const falling = positive(
    slope.map((x) => -x),
    true
  );
  return {
    lo: A + (rising ? 0n : falling ? delta : min),
    hi: A + (falling ? 0n : rising ? delta : max),
    start: A,
    end: A + delta,
    monotone: rising || falling,
    denom: d ** 3n
  };
}

function extremum(coeff, k = 0n, d = 1n) {
  const r = range(coeff, k, d);
  if (r.monotone || d >= 65536n) {
    const floor = (a) => Number(a / r.denom - (a % r.denom < 0n ? 1n : 0n));
    return [floor(r.lo), -floor(-r.hi) || 0];
  }
  const l = extremum(coeff, 2n * k, 2n * d),
    h = extremum(coeff, 2n * k + 1n, 2n * d);
  return [Math.min(l[0], h[0]), Math.max(l[1], h[1])];
}
export function curveBounds(points) {
  const [[l, r], [t, b]] = [0, 1].map((i) => extremum(power(points.map((p) => p[i]))));
  return [l, t, r, b];
}

export function markerGeometry({ controls, end, head }) {
  const delta = sub(end, controls.at(head.old ? -2 : -1));
  const length = Math.hypot(...delta);
  if (!length) throw Error('degenerate terminal derivative');
  const u = delta.map((x) => x / length);
  const n = normal(u);
  const vertices = [0, 2, 4].map((i) => {
    const x = ((head.points[i] - head.ref[0]) * 8) / 5;
    const y = ((head.points[i + 1] - head.ref[1]) * 8) / 5;
    return add(end, add(mul(u, x), mul(n, y)));
  });
  return { u, vertices, tip: vertices[1], cardinal: delta[0] === 0 || delta[1] === 0 };
}

// Independent checks on literal cardinal fixtures. Project each line onto
// its varying axis and subtract mask spans. Euclidean distance uses the
// existing exact polygon oracle, independently of production clipping.
export function intrinsicWitnesses(boxes, lines) {
  const failures = [];
  for (const [i, [l, t, r, b]] of boxes.entries())
    for (const [x, y, u, v] of boxes.slice(i + 1)) {
      if (Math.min(r, u) > Math.max(l, x) && Math.min(b, v) > Math.max(t, y))
        failures.push('TEXT_OVERLAP');
    }
  for (const [i, [p, q, a, b]] of lines.entries()) {
    const axis = p[0] === q[0] ? 1 : 0;
    if (p[1 - axis] !== q[1 - axis]) throw new Error('expected a cardinal fixture');
    const [low, high] = p[axis] < q[axis] ? [a, b] : [b, a];
    if (boxes[high][axis] <= boxes[low][axis + 2]) failures.push('NO_EXPOSURE');
    for (const [j, mask] of boxes.entries()) {
      if (j !== a && j !== b && compareDistance([p, q], corners(mask), 750) <= 0)
        failures.push('STROKE_TEXT');
    }
    for (const [s, t, c, d] of lines.slice(0, i)) {
      if (compareDistance([p, q], [s, t], 1500) > 0) continue;
      const shared = [a, b].find((k) => k === c || k === d);
      if (shared !== undefined) {
        const first = inflate(bounds([p, q]), 750),
          second = inflate(bounds([s, t]), 750);
        const common = first.map((v, j) =>
          j < 2 ? Math.max(v, second[j]) : Math.min(v, second[j])
        );
        if (contains(boxes[shared], common)) continue;
      }
      failures.push('STROKE_CROSSING');
    }
  }
  return failures;
}

// Preserve ownership on every nested tuple, including flanking strokes.
// A point at a real atom center can still be a legacy pair.
export function expectedIdentity([raw, kind, key, x, reason]) {
  const owner = [0, 'x'];
  const id = kind === 'legacyPoint' ? key.map((k) => [owner, k]) : [owner, key];
  const strokes =
    kind === 'bond'
      ? key === 1
        ? [
            [id, 0],
            [id, 1]
          ]
        : [[id, 0]]
      : [];
  return { raw, owner, kind, id, strokes, nominal: { x: x * 1000, y: 140000 }, reason };
}
