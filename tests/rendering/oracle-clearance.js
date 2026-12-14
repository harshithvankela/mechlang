import { big, corners, compareDistance, power, range } from './oracle-primitives.js';

// Independent interval arithmetic on restricted power polynomials. All
// intervals are closed. Samples only witness violations, never clearance.
export const shape = (polygon) => ({ polygon: polygon.map(big) });
export const curve = (points) => ({ axes: [0, 1].map((i) => power(points.map((p) => p[i]))) });

function cell(object, k = 0n, d = 1n) {
  if (object.polygon)
    return {
      object,
      k,
      d,
      denom: 1n,
      enclosure: object.polygon,
      samples: [object.polygon]
    };
  const [x, y] = object.axes.map((coeff) => range(coeff, k, d));
  const p = [x.start, y.start],
    q = [x.end, y.end];
  return {
    object,
    k,
    d,
    denom: x.denom,
    enclosure: object.axes[0].length === 2 ? [p, q] : corners([x.lo, y.lo, x.hi, y.hi]),
    samples: object.axes[0].length === 2 ? [[p, q]] : [[p], [q]]
  };
}
const split = (c) => [0n, 1n].map((i) => cell(c.object, c.k * 2n + i, c.d * 2n));
const lift = (poly, s) => poly.map(([x, y]) => [x * s, y * s]);
const where = (c) => (c.object.axes ? '[' + c.k + ',' + (c.k + 1n) + ']/' + c.d : 'fixed');

export function clearance(first, second, gap, options = {}) {
  let left = options.budget ?? 100000;
  const cap = 1n << BigInt(options.depth ?? 32);
  function check(a, b) {
    const result = (status) => ({ status, intervals: [where(a), where(b)] });
    if (--left < 0) return result('unresolved');
    // Entire interval must qualify for an intentional bond contact.
    const exempt = options.exempt;
    if (exempt && exempt(a.enclosure, a.denom, a.k, a.d)) return result('clear');
    const g = BigInt(gap) * a.denom * b.denom;
    const test = (p, q) => compareDistance(lift(p, b.denom), lift(q, a.denom), g);
    if (test(a.enclosure, b.enclosure) >= 0) return result('clear');
    for (const p of a.samples)
      for (const q of b.samples) {
        // If an exception might apply, wait for proof on the entire cell.
        if (test(p, q) < 0 && (!exempt || a.k * 8n >= a.d)) return result('violation');
      }
    const canSplit = (c) => c.object.axes && c.d < cap && (c.object.axes[0].length > 2 || exempt);
    const divideA = canSplit(a) && (!canSplit(b) || a.d <= b.d);
    if (!divideA && !canSplit(b)) return result('unresolved');
    let pending;
    for (const child of split(divideA ? a : b)) {
      const part = divideA ? check(child, b) : check(a, child);
      if (part.status === 'violation') return part;
      if (part.status === 'unresolved') pending = part;
      if (left < 0) break;
    }
    return pending ?? result('clear');
  }
  const a = options.interval ? cell(first, ...options.interval) : cell(first);
  return check(a, cell(second));
}

// Historical RI-03 concerns the open interior and centerline only.
export function interior(points, box) {
  const object = curve(points);
  let visits = 100000;
  function walk(k, d) {
    if (--visits < 0) return { status: 'unresolved' };
    const [x, y] = object.axes.map((coeff) => range(coeff, k, d));
    const [l, t, r, b] = box.map((v) => BigInt(v) * x.denom);
    if (x.hi <= l || x.lo >= r || y.hi <= t || y.lo >= b) return { status: 'clear' };
    for (const [px, py, i] of [
      [x.start, y.start, k],
      [x.end, y.end, k + 1n]
    ]) {
      if (px > l && px < r && py > t && py < b)
        return {
          status: 'violation',
          t: i + '/' + d,
          point: [Number(px) / Number(x.denom) / 1000, Number(py) / Number(x.denom) / 1000]
        };
    }
    if (d >= 2n ** 32n) return { status: 'unresolved' };
    const a = walk(2n * k, 2n * d);
    if (a.status === 'violation') return a;
    const c = walk(2n * k + 1n, 2n * d);
    return c.status === 'clear' ? a : c;
  }
  return walk(0n, 1n);
}
