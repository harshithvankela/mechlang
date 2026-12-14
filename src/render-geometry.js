// Private geometry. Coordinates are integer thousandths in the containing frame.
const LIMIT = 1_000_000_000;
const radius = 750;

function check(ok, code = 'INVALID_GEOMETRY') {
  if (!ok) throw new RangeError(code);
}
function integer(n, limit = LIMIT) {
  check(Number.isSafeInteger(n) && Math.abs(n) <= limit, 'OFF_GRID_OR_RANGE');
  return n === 0 ? 0 : n;
}
export function grid(value) {
  check(Number.isFinite(value), 'NON_FINITE');
  // Require round-trip equality, including inputs such as 1.001.
  const n = integer(Math.round(value * 1000));
  check(n / 1000 === value, 'OFF_GRID_OR_RANGE');
  return n;
}
export const point = (x, y) => ({ x: integer(x), y: integer(y) });
export const vector = (dx, dy) => ({ dx: integer(dx, 2 * LIMIT), dy: integer(dy, 2 * LIMIT) });
export const add = (p, v) => point(p.x + v.dx, p.y + v.dy);
export const subtract = (p, q) => vector(p.x - q.x, p.y - q.y);
export const dot = (a, b) => BigInt(a.dx) * BigInt(b.dx) + BigInt(a.dy) * BigInt(b.dy);
export const norm2 = (v) => dot(v, v);
export const normal = (v) => vector(-v.dy, v.dx);
export const midpoint = (p, q) => point((p.x + q.x) / 2, (p.y + q.y) / 2);
export function cardinal(v) {
  vector(v.dx, v.dy);
  check((v.dx === 0) !== (v.dy === 0), 'NOT_CARDINAL');
  return vector(Math.sign(v.dx), Math.sign(v.dy));
}
export function box(left, top, right, bottom) {
  check(left <= right && top <= bottom, 'INVERTED_BOX');
  return { left: integer(left), top: integer(top), right: integer(right), bottom: integer(bottom) };
}
export function union(boxes) {
  let r = null;
  for (const b of boxes) {
    if (b === null) continue;
    r = r
      ? box(
          Math.min(r.left, b.left),
          Math.min(r.top, b.top),
          Math.max(r.right, b.right),
          Math.max(r.bottom, b.bottom)
        )
      : box(b.left, b.top, b.right, b.bottom);
  }
  return r;
}
export function translateBox(b, { dx, dy }) {
  return b && box(b.left + dx, b.top + dy, b.right + dx, b.bottom + dy);
}
export function strokeBounds(p, q) {
  return box(
    Math.min(p.x, q.x) - radius,
    Math.min(p.y, q.y) - radius,
    Math.max(p.x, q.x) + radius,
    Math.max(p.y, q.y) + radius
  );
}
export const labelWidth = (s) => (s.length > 1 ? 9 * s.length : 14);
export const chargeText = (n) =>
  Math.abs(n) === 1 ? (n === 1 ? '+' : '−') : n > 0 ? n + '+' : Math.abs(n) + '−';

function text(owner, kind, literal, at) {
  check(
    typeof literal === 'string' &&
      literal.length &&
      !/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/u.test(literal),
    'INVALID_TEXT'
  );
  const { x, y } = at;
  const atom = kind === 'atom',
    k = [...literal].length,
    half = labelWidth(literal) * 500;
  const reservation = atom
    ? box(x - half, y - 9000, x + half, y + 9000)
    : kind === 'charge'
    ? box(x, y - 11000, x + 11000 * k, y + 3000)
    : box(x - 3250, y - 13000, x + 13000 * k + 3250, y + 3250);
  return {
    owner,
    kind,
    literal,
    at,
    fontSize: atom ? 14 : kind === 'charge' ? 11 : 13,
    align: atom ? 'middle' : 'start',
    baseline: atom ? 'middle' : 'alphabetic',
    reservation,
    whiteMask: atom ? reservation : null
  };
}

// Nearest integer to distance * component / length. Compare squares at
// half-grid boundaries, resolving exact ties away from zero.
function offset(component, length2, distance = 3000) {
  const square = (BigInt(distance) * BigInt(component)) ** 2n;
  let lo = 0n,
    hi = BigInt(distance);
  while (lo < hi) {
    const m = (lo + hi) / 2n;
    if (4n * square >= (2n * m + 1n) ** 2n * length2) lo = m + 1n;
    else hi = m;
  }
  return Math.sign(component) * Number(lo);
}

function bondRecord(id, a, b, order) {
  const delta = subtract(b.center, a.center),
    length2 = norm2(delta);
  check(length2 > 0n, 'ZERO_LENGTH');
  check(order === 1 || order === 2, 'INVALID_ORDER');
  const n = normal(delta);
  const dx = order === 2 ? offset(n.dx, length2) : 0,
    dy = order === 2 ? offset(n.dy, length2) : 0;
  const strokes = (order === 2 ? [1, -1] : [1]).map((sign, i) => {
    const displacement = vector(sign * dx, sign * dy);
    const p = add(a.center, displacement),
      q = add(b.center, displacement);
    return { id: [id, i], p, q, width: 2 * radius, cap: 'butt', bounds: strokeBounds(p, q) };
  });
  return { id, a: a.id, b: b.id, order, midpoint: midpoint(a.center, b.center), strokes };
}
function inventory(frame, origin, atoms, bonds, charge, fallback) {
  const occupied = [];
  for (const bond of bonds)
    for (const stroke of bond.strokes)
      occupied.push({
        owner: stroke.id,
        kind: 'stroke',
        primitive: stroke,
        paintRadius: radius,
        bounds: stroke.bounds
      });
  for (const label of [...atoms.map((a) => a.label), charge, fallback]) {
    if (label)
      occupied.push({
        owner: label.owner,
        kind: label.kind,
        primitive: label,
        paintRadius: 0,
        bounds: label.reservation
      });
  }
  return {
    frame,
    origin,
    atoms,
    bonds,
    charge,
    fallback,
    occupied,
    envelope: union(occupied.map((o) => o.bounds))
  };
}

// No registry lookup. IDs retain the actual parent tuple across translations.
export function localGeometry(id, template) {
  const origin = point(0, 0);
  if (template === null)
    return inventory(
      'local',
      origin,
      [],
      [],
      null,
      text([id, 'fallback'], 'fallback', '[' + id[1] + '?]', origin)
    );
  check(
    template?.atoms &&
      typeof template.atoms === 'object' &&
      !Array.isArray(template.atoms) &&
      Array.isArray(template.bonds),
    'INVALID_TEMPLATE'
  );
  const byKey = new Map();
  const atoms = Object.entries(template.atoms).map(([key, p]) => {
    check(key && p, 'INVALID_ATOM');
    const center = point(grid(p.x), grid(p.y)),
      atomId = [id, key];
    const literal =
      template.labels && Object.hasOwn(template.labels, key) ? template.labels[key] : key;
    const atom = { id: atomId, center, label: text([atomId, 'label'], 'atom', literal, center) };
    byKey.set(key, atom);
    return atom;
  });
  check(atoms.length, 'EMPTY_TEMPLATE');
  const bonds = [];
  for (const entry of template.bonds) {
    check(Array.isArray(entry) && (entry.length === 2 || entry.length === 3), 'INVALID_BOND');
    check(Object.hasOwn(entry, 0) && Object.hasOwn(entry, 1), 'INVALID_BOND');
    const [first, second] = entry;
    const order = entry.length === 2 ? 1 : entry[2];
    const a = byKey.get(first),
      b = byKey.get(second);
    check(a && b, 'MISSING_BOND_ENDPOINT');
    check(
      !bonds.some((e) => (e.a === a.id && e.b === b.id) || (e.a === b.id && e.b === a.id)),
      'DUPLICATE_BOND'
    );
    bonds.push(bondRecord([id, bonds.length], a, b, order));
  }
  check(Number.isSafeInteger(template.charge ?? 0), 'INVALID_CHARGE');
  const charge = template.charge
    ? text(
        [id, 'charge'],
        'charge',
        chargeText(template.charge),
        add(atoms[0].center, vector(10000, -12000))
      )
    : null;
  return inventory('local', origin, atoms, bonds, charge, null);
}
export function positionGeometry(local, origin) {
  check(local.frame === 'local', 'WRONG_FRAME');
  origin = point(origin.x, origin.y);
  const v = subtract(origin, local.origin);
  const move = (p) => add(p, v);
  function relocate(label) {
    if (!label) return null;
    const reservation = translateBox(label.reservation, v);
    return {
      ...label,
      at: move(label.at),
      reservation,
      whiteMask: label.whiteMask ? reservation : null
    };
  }
  const atoms = local.atoms.map((a) => ({
    ...a,
    center: move(a.center),
    label: relocate(a.label)
  }));
  const bonds = local.bonds.map((b) => ({
    ...b,
    midpoint: move(b.midpoint),
    strokes: b.strokes.map((s) => ({
      ...s,
      p: move(s.p),
      q: move(s.q),
      bounds: translateBox(s.bounds, v)
    }))
  }));
  return inventory(
    'positioned',
    origin,
    atoms,
    bonds,
    relocate(local.charge),
    relocate(local.fallback)
  );
}

// Parameter where a centerline first leaves its closed endpoint mask.
function exitFraction(p, q, mask) {
  let num = 1n,
    den = 1n;
  for (const [key, min, max] of [
    ['x', mask.left, mask.right],
    ['y', mask.top, mask.bottom]
  ]) {
    if (p[key] < min || p[key] > max) return null;
    const delta = q[key] - p[key],
      distance = BigInt(delta > 0 ? max - p[key] : p[key] - min),
      span = BigInt(Math.abs(delta));
    if (span && distance * den < num * span) {
      num = distance;
      den = span;
    }
  }
  return { num, den };
}
export function exposedInterval(stroke, startMask, endMask) {
  const lo = exitFraction(stroke.p, stroke.q, startMask),
    back = exitFraction(stroke.q, stroke.p, endMask);
  if (!lo || !back) return null;
  const hi = { num: back.den - back.num, den: back.den };
  return lo.num * hi.den < hi.num * lo.den ? { lo, hi } : null;
}

// Closed half-planes ax+by <= c of a reservation or a segment swept by
// a radius-750 square. This encloses the capsule even for diagonal edges.
function planes(b, stroke) {
  const result = [
    [1n, 0n, BigInt(b.right)],
    [-1n, 0n, -BigInt(b.left)],
    [0n, 1n, BigInt(b.bottom)],
    [0n, -1n, -BigInt(b.top)]
  ];
  if (stroke) {
    const n = normal(subtract(stroke.q, stroke.p)),
      x = BigInt(n.dx),
      y = BigInt(n.dy),
      c = x * BigInt(stroke.p.x) + y * BigInt(stroke.p.y),
      pad = BigInt(radius) * BigInt(Math.abs(n.dx) + Math.abs(n.dy));
    result.push([x, y, c + pad], [-x, -y, pad - c]);
  }
  return result;
}

// Each vertex of the bounded intersection lies on two nonparallel
// boundaries. Only an intersection wholly inside the shared mask is legal.
function conflict(a, b, mask = null) {
  const all = [...a, ...b],
    allowed = mask ? planes(mask) : null;
  for (let i = 0; i < all.length; i++) {
    const [u, v, w] = all[i];
    for (const [s, t, r] of all.slice(i + 1)) {
      const det = u * t - v * s;
      if (!det) continue;
      const x = w * t - v * r,
        y = u * r - w * s;
      const satisfies = ([l, m, n]) => (l * x + m * y - n * det) * det <= 0n;
      if (all.every(satisfies) && !allowed?.every(satisfies)) return true;
    }
  }
  return false;
}

export function intrinsicIssues(local) {
  const issues = [];
  const labels = local.occupied.filter((o) => o.kind !== 'stroke').map((o) => o.primitive);
  const masks = new Map(local.atoms.map((a) => [a.id, a.label.whiteMask]));
  for (const [i, a] of labels.entries())
    for (const b of labels.slice(i + 1)) {
      const p = a.reservation,
        q = b.reservation;
      if (p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom)
        issues.push({ code: 'TEXT_OVERLAP', owners: [a.owner, b.owner] });
    }
  const prior = [];
  for (const bond of local.bonds)
    for (const stroke of bond.strokes) {
      const ends = [bond.a, bond.b];
      if (!exposedInterval(stroke, masks.get(bond.a), masks.get(bond.b)))
        issues.push({ code: 'NO_EXPOSURE', owners: [stroke.id] });
      const sweep = planes(stroke.bounds, stroke);
      for (const label of labels) {
        if (label.kind === 'atom' && ends.includes(label.owner[0])) continue;
        if (conflict(sweep, planes(label.reservation)))
          issues.push({ code: 'STROKE_TEXT', owners: [stroke.id, label.owner] });
      }
      for (const other of prior) {
        const common = ends.find((id) => other.ends.includes(id));
        if (conflict(sweep, other.sweep, masks.get(common)))
          issues.push({ code: 'STROKE_CROSSING', owners: [other.id, stroke.id] });
      }
      prior.push({ ends, id: stroke.id, sweep });
    }
  return issues;
}

// M4a. Rational cells share a positive denominator across both coordinates.
// Scalars in public (renderer-private) constructors are integer grid ticks.
const difference = (p, q) => ({ x: p.x - q.x, y: p.y - q.y });
const product = (p, q) => p.x * q.x + p.y * q.y;
const cross = (p, q) => p.x * q.y - p.y * q.x;
const squared = (p) => product(p, p);
const sign = (n) => (n < 0n ? -1 : n > 0n ? 1 : 0);
const scalePoint = (p, k) => ({ x: p.x * k, y: p.y * k });
function cell(points, kind, den = 1n, depth = 0) {
  return { points, kind, den, depth };
}
function numerator(p) {
  point(p.x, p.y);
  return { x: BigInt(p.x), y: BigInt(p.y) };
}
export function convex(points) {
  check(points.length > 0, 'EMPTY_SHAPE');
  return cell(Array.from(points, numerator), 'solid');
}
export function pathPiece(points) {
  check(points.length === 2 || points.length === 4, 'INVALID_DEGREE');
  return cell(Array.from(points, numerator), points.length === 2 ? 'line' : 'cubic');
}

// Monotone chains remove duplicates and collinear interior points.
function hull(points) {
  const ordered = points.sort((a, b) => sign(a.x - b.x) || sign(a.y - b.y));
  const unique = ordered.filter(
    (p, i) => !i || p.x !== ordered[i - 1].x || p.y !== ordered[i - 1].y
  );
  if (unique.length <= 2) return unique;
  function chain(seq) {
    const out = [];
    for (const p of seq) {
      while (out.length >= 2) {
        const a = out.at(-2);
        if (cross(difference(out.at(-1), a), difference(p, a)) > 0n) break;
        out.pop();
      }
      out.push(p);
    }
    out.pop();
    return out;
  }
  return chain(unique).concat(chain(unique.reverse()));
}

function edgeDistance(a, b, gap2) {
  const v = difference(b, a),
    len = squared(v),
    projection = -product(a, v);
  if (projection <= 0n) return sign(squared(a) - gap2);
  if (projection >= len) return sign(squared(b) - gap2);
  return sign(cross(a, b) ** 2n - gap2 * len);
}

// dist(conv(A),conv(B)) = dist(0,conv({a-b})). Includes containment,
// intersections, parallel overlaps and point or segment degeneracies.
function compareHulls(a, b, gap) {
  const points = hull(
    a.points.flatMap((p) =>
      b.points.map((q) => difference(scalePoint(p, b.den), scalePoint(q, a.den)))
    )
  );
  const gap2 = (gap * a.den * b.den) ** 2n;
  if (points.length === 1) return sign(squared(points[0]) - gap2);
  let inside = points.length >= 3,
    nearest = 1;
  for (const [i, p] of points.entries()) {
    const q = points[(i + 1) % points.length];
    if (cross(p, q) < 0n) inside = false;
    nearest = Math.min(nearest, edgeDistance(p, q, gap2));
  }
  return inside ? sign(-gap2) : nearest;
}
function threshold(value) {
  check(Number.isSafeInteger(value) && value >= 0, 'INVALID_CLEARANCE');
  return BigInt(value);
}
export function compareDistance(left, right, gap) {
  return compareHulls(convex(left), convex(right), threshold(gap));
}

export function subdivide(piece, k = 1n, d = 2n) {
  check(
    piece.kind !== 'solid' && typeof k === 'bigint' && typeof d === 'bigint' && k > 0n && k < d,
    'INVALID_SPLIT'
  );
  const degree = piece.points.length - 1;
  let row = piece.points;
  const left = [],
    right = [];
  for (let i = degree; i >= 0; i--) {
    // Lift each row to the denominator of the final de Casteljau point.
    const factor = d ** BigInt(i);
    left.push(scalePoint(row[0], factor));
    right.unshift(scalePoint(row[i], factor));
    row = row
      .slice(1)
      .map((p, j) => ({ x: row[j].x * (d - k) + p.x * k, y: row[j].y * (d - k) + p.y * k }));
  }
  return [left, right].map((points) =>
    cell(points, piece.kind, piece.den * d ** BigInt(degree), piece.depth + 1)
  );
}

// Squared maximum deviation from the degree-elevated finite chord.
export function chordError2(piece) {
  check(piece.kind !== 'solid', 'INVALID_CHORD');
  if (piece.kind === 'line') return { num: 0n, den: 1n };
  const [p, a, b, q] = piece.points;
  function deviation(r, start, end) {
    return squared(difference(difference(scalePoint(r, 3n), scalePoint(start, 2n)), end));
  }
  const x = deviation(a, p, q),
    y = deviation(b, q, p);
  return { num: x > y ? x : y, den: 9n * piece.den ** 2n };
}
function axisGap(a, b, key) {
  function extent(c, scale) {
    let lo = c.points[0][key],
      hi = lo;
    for (const p of c.points) {
      if (p[key] < lo) lo = p[key];
      if (p[key] > hi) hi = p[key];
    }
    return [lo * scale, hi * scale];
  }
  const [l, r] = extent(a, b.den),
    [s, t] = extent(b, a.den);
  return s > r ? s - r : l > t ? l - t : 0n;
}
function boxesClear(a, b, gap) {
  return axisGap(a, b, 'x') ** 2n + axisGap(a, b, 'y') ** 2n >= (gap * a.den * b.den) ** 2n;
}

const MAX_DEPTH = 16,
  PAIR_LIMIT = 2047,
  FLAT = 25n;
export function placementBudget(arrows) {
  const limit = 250000 + 50000 * arrows;
  check(
    Number.isSafeInteger(arrows) && arrows >= 0 && Number.isSafeInteger(limit),
    'INVALID_BUDGET'
  );
  return { limit, visits: 0, pairs: 0, maxDepth: 0, exhausted: false };
}
const clear = Object.freeze({ status: 'clear' });
const violation = (reason) => ({ status: 'violation', reason });
const unresolved = (reason) => ({ status: 'unresolved', reason });

function samples(c, partial) {
  // A solid or ordinary finite line is itself exact. A partly exempt line
  // can only supply witnesses where the strip exception does not apply.
  if (c.kind !== 'cubic' && !partial) return [c];
  const [left] = subdivide(c);
  return [left.points[0], left.points.at(-1), scalePoint(c.points.at(-1), left.den / c.den)].map(
    (p) => cell([p], 'solid', left.den)
  );
}
function flatEnough(error) {
  return error.num <= FLAT ** 2n * error.den;
}
function chord(c) {
  return c.kind === 'cubic' ? cell([c.points[0], c.points[3]], 'line', c.den) : c;
}
function inStrip(c, { K, axis }) {
  const origin = scalePoint(numerator(K), c.den);
  const limit = (4800n * c.den) ** 2n * norm2(axis);
  return c.points.every((p) => {
    const v = difference(p, origin);
    return (v.x * BigInt(axis.dx) + v.y * BigInt(axis.dy)) ** 2n <= limit;
  });
}

// The exception is internal. The public pair predicate always checks the
// full sets. Each mandatory cut shares the original pair's visit counter.
function certifyCells(first, second, gap, budget, rule = null) {
  check(
    Number.isSafeInteger(budget.limit) &&
      Number.isSafeInteger(budget.visits) &&
      budget.visits >= 0 &&
      Number.isSafeInteger(budget.pairs) &&
      Number.isSafeInteger(budget.maxDepth),
    'INVALID_BUDGET'
  );
  let visits = 0;
  budget.pairs++;
  function visit(a, b, phase) {
    if (budget.visits >= budget.limit) {
      budget.exhausted = true;
      return unresolved('PLACEMENT_LIMIT');
    }
    if (visits >= PAIR_LIMIT) return unresolved('PAIR_LIMIT');
    visits++;
    budget.visits++;
    budget.maxDepth = Math.max(budget.maxDepth, a.depth, b.depth);
    if (phase === 'neck') return visit(subdivide(a, 7n, 8n)[0], b, null);
    if (phase === 'source') {
      const [prefix, rest] = subdivide(a, 1n, 8n);
      const start = visit(prefix, b, 'prefix');
      return start.status === 'clear' ? visit(rest, b, null) : start;
    }
    if (phase === 'target') return inStrip(a, rule) ? clear : violation('HEAD_STRIP');
    const partial = phase === 'prefix';
    if (partial && inStrip(a, rule)) return clear;
    if (boxesClear(a, b, gap) || compareHulls(a, b, gap) >= 0) return clear;
    if (!partial && a.kind !== 'cubic' && b.kind !== 'cubic') return violation('DISTANCE');

    const right = samples(b, false);
    for (const p of samples(a, partial)) {
      if (partial && inStrip(p, rule)) continue;
      for (const q of right) if (compareHulls(p, q, gap) < 0) return violation('DISTANCE');
    }
    const ea = a.kind === 'cubic' ? chordError2(a) : null;
    const eb = b.kind === 'cubic' ? chordError2(b) : null;
    if ((ea || eb) && (!ea || flatEnough(ea)) && (!eb || flatEnough(eb))) {
      const margin = ea && eb ? 2n * FLAT : FLAT;
      if (compareHulls(chord(a), chord(b), gap + margin) >= 0) return clear;
    }
    const canA = (partial || ea) && a.depth < MAX_DEPTH,
      canB = eb && b.depth < MAX_DEPTH;
    if (!canA && !canB) return unresolved('DEPTH_LIMIT');
    const splitA = canA && (!canB || ea.num * eb.den >= eb.num * ea.den);
    for (const child of subdivide(splitA ? a : b)) {
      const result = splitA ? visit(child, b, phase) : visit(a, child, phase);
      if (result.status !== 'clear') return result;
    }
    return clear;
  }
  const result = visit(first, second, rule?.phase);
  return { ...result, visits };
}

export function certifyPair(first, second, gap, budget) {
  return certifyCells(first, second, threshold(gap), budget);
}

// Contact construction uses the actual located frame, including masks
// around every stroke. Port displacements are quantized exactly once.
const faces = Object.freeze(
  [vector(0, -1), vector(1, 0), vector(0, 1), vector(-1, 0)].map(Object.freeze)
);
const times = (v, n) => vector(v.dx * n, v.dy * n);
const same = (p, q) => p.x === q.x && p.y === q.y;
const parallel = (a, b) => dot(a, b) > 0n && dot(a, normal(b)) === 0n;

function portVisible(edge, K, first, last) {
  const v = subtract(last.center, first.center),
    length = norm2(v);
  const axial = dot(subtract(K, first.center), v);
  if (axial <= 0n || axial >= length) return false;
  return edge.strokes.every((stroke) => {
    const open = exposedInterval(stroke, first.label.whiteMask, last.label.whiteMask);
    if (!open) return false;
    const along = dot(subtract(K, stroke.p), v);
    return along * open.lo.den > length * open.lo.num && along * open.hi.den < length * open.hi.num;
  });
}

function bondContact(site, occurrence, axialOffset, side) {
  const { edge } = site;
  const first = occurrence.byAtom.get(edge.a[1]),
    last = occurrence.byAtom.get(edge.b[1]);
  check(
    occurrence.edges.get(first.id).get(last.id) === edge && edge.id === site.effectiveId,
    'WRONG_EDGE'
  );
  const axis = subtract(last.center, first.center),
    len2 = norm2(axis);
  const shift = (n) => Math.sign(axialOffset) * offset(n, len2, 1600);
  const K = add(edge.midpoint, vector(shift(axis.dx), shift(axis.dy)));
  if (!portVisible(edge, K, first, last)) return null;
  const n = normal(axis);
  const best = faces.reduce((a, b) => (dot(a, n) >= dot(b, n) ? a : b));
  const outward = times(best, side);
  const signedNormal = times(n, side);
  const incidence = dot(outward, signedNormal);
  check(incidence > 0n && 2n * incidence ** 2n >= len2, 'SHALLOW_CONTACT');
  return { K, outward, signedNormal, axis };
}

function textContact(site, side) {
  const outward = faces[side];
  if (site.kind === 'legacyPoint') return { K: site.nominal, outward };
  const { left, top, right, bottom } = site.faceBox;
  const center = point((left + right) / 2, (top + bottom) / 2);
  const K = point(
    center.x + (outward.dx * (right - left)) / 2,
    center.y + (outward.dy * (bottom - top)) / 2
  );
  check(dot(subtract(K, center), outward) > 0n, 'INVALID_FACE');
  return { K, outward };
}

// One specified contact, with no search or fallback to another location.
export function contactAt(site, step, axialOffset, side) {
  const occurrence = step.byAlias.get(site.occurrenceId[1]);
  check(occurrence?.id === site.occurrenceId && occurrence.positioned, 'WRONG_OCCURRENCE');
  const bond = site.kind === 'bond',
    free = site.kind === 'legacyPoint';
  const uses = step.binding.incidence.get(site.effectiveId);
  if (!free) check(uses?.includes(site.selector), 'MISSING_INCIDENCE');
  if (bond) {
    check(side === 1 || side === -1, 'INVALID_SIDE');
    check(
      (uses.length === 1 && axialOffset === 0) ||
        (uses.length === 2 && (axialOffset === 1600 || axialOffset === -1600)),
      'INVALID_PORT'
    );
  } else {
    check(
      (free || uses.length <= 4) && axialOffset === 0 && Number.isInteger(side) && faces[side],
      'INVALID_FACE'
    );
  }
  const data = bond ? bondContact(site, occurrence, axialOffset, side) : textContact(site, side);
  if (!data) return null;
  const source = site.selector.end === 'from';
  const distance = bond || free ? 0 : source ? 1600 : 1200;
  const endpoint = add(data.K, times(data.outward, distance));
  const direction = times(data.outward, source ? 1 : -1);
  return { site, axialOffset, side, ...data, endpoint, direction };
}

export function compatibleContacts(a, b) {
  if (a.site.kind !== b.site.kind || a.site.effectiveId !== b.site.effectiveId) return true;
  if (a.site.kind === 'legacyPoint') return false;
  if (a.site.kind !== 'bond') return a.side !== b.side;
  return a.axialOffset !== b.axialOffset && a.side !== b.side;
}

export function headAt(T, u, scale = 1) {
  check(scale === 1 || scale === 0.75, 'INVALID_SCALE');
  check(norm2(vector(u.dx, u.dy)) === 1n, 'INVALID_AXIS');
  const tip = point(T.x, T.y);
  const base = add(tip, times(u, -11200 * scale));
  const end = add(base, times(u, 1600 * scale));
  const wing = times(normal(u), 4000 * scale);
  const vertices = [add(base, times(wing, -1)), tip, add(base, wing)];
  return {
    tip,
    base,
    end,
    vertices,
    axis: u,
    scale,
    markerId: scale === 1 ? 'arrowhead' : 'arrowhead-small',
    markerWidth: 7 * scale,
    markerHeight: 5 * scale,
    refX: scale,
    refY: 2.5 * scale
  };
}

// A positive projected derivative on a terminal interval ending at B
// also puts every earlier point of that interval behind B. In Bernstein
// form a(1-t)^2+2bt(1-t)+ct^2 is strictly positive iff a,c > 0 and
// either b >= 0 or b^2 < ac (complete the square).
function advancing(piece, v) {
  const projections = piece.points.map((p) => p.x * BigInt(v.dx) + p.y * BigInt(v.dy));
  const [a, b, c] = projections.slice(1).map((x, i) => x - projections[i]);
  if (piece.kind === 'line') return a > 0n;
  return a > 0n && c > 0n && (b >= 0n || b * b < a * c);
}

function nonfolding(controls, u) {
  const projections = [...faces, vector(1, 1), vector(-1, 1), vector(1, -1), vector(-1, -1)];
  const deltas = controls.slice(1).map((p, i) => subtract(p, controls[i]));
  const span = subtract(controls[3], controls[0]);
  return projections.some(
    (v) => dot(u, v) >= 0n && dot(span, v) > 0n && deltas.every((d) => dot(d, v) >= 0n)
  );
}

function checkSpine(controls, source, target, head, main) {
  const start = controls[0],
    base = controls.at(-1);
  if (!same(start, source.endpoint) || !same(base, head.base)) return 'ATTACHMENT';
  const span2 = norm2(subtract(source.site.nominal, target.site.nominal));
  if (!span2) return 'COINCIDENT';
  if (head.scale !== 1 && span2 >= 50000n ** 2n) return 'REDUCED_HEAD';
  if (norm2(subtract(start, base)) < 4800n ** 2n || norm2(subtract(start, head.tip)) < 4800n ** 2n)
    return 'SHORT_SPAN';
  const first = subtract(controls[1], start),
    last = subtract(base, controls.at(-2));
  if (!parallel(first, source.direction) || !parallel(last, target.direction)) return 'TANGENT';
  if (main.kind === 'cubic') {
    const h2 = norm2(first);
    if (
      h2 !== norm2(last) ||
      ![12000n, 24000n, 48000n, 84000n].some((h) => h * h === h2) ||
      (h2 > 24000n ** 2n && h2 > span2)
    )
      return 'HANDLE';
    if (!nonfolding(controls, head.axis)) return 'FOLD';
    if (controls.every((p) => dot(subtract(p, start), normal(head.axis)) === 0n))
      return 'STRAIGHT_CUBIC';
    if (!advancing(subdivide(main, 7n, 8n)[1], head.axis)) return 'NECK_DIRECTION';
  }
  if (source.axis && !advancing(subdivide(main, 1n, 8n)[0], source.signedNormal))
    return 'DEPARTURE';
  return null;
}

function reservationShape({ left, top, right, bottom }) {
  return convex([point(left, top), point(right, top), point(right, bottom), point(left, bottom)]);
}
function belongsTo(item, site) {
  if (item.kind === 'stroke')
    return site.kind === 'bond' && site.edge.strokes.includes(item.primitive);
  if (item.kind === 'atom') return site.kind === 'atom' && item.owner[0] === site.effectiveId;
  return item.kind === 'fallback' && site.kind === 'fallback' && item.owner === site.effectiveId;
}

function checkOccupied(route, item, budget) {
  const { source, target, shaft, triangle } = route;
  const bond = item.kind === 'stroke',
    from = belongsTo(item, source.site),
    to = belongsTo(item, target.site);
  const obstacle = bond
    ? convex([item.primitive.p, item.primitive.q])
    : reservationShape(item.bounds);
  for (const [index, piece] of shaft.entries()) {
    const rule =
      bond && from && index === 0 ? { phase: 'source', K: source.K, axis: source.axis } : null;
    const gap = bond ? 2350n : from ? 1600n : 2400n;
    const result = certifyCells(piece, obstacle, gap, budget, rule);
    if (result.status !== 'clear') return { ...result, part: index ? 'stub' : 'main' };
  }
  const rule = bond && to ? { phase: 'target', K: target.K, axis: target.axis } : null;
  const result = certifyCells(triangle, obstacle, bond ? 1550n : to ? 1200n : 1600n, budget, rule);
  return { ...result, part: 'head' };
}

// A valid M3 step supplies the owner tokens and every obstacle. Rebuild
// the two named choices before testing the supplied integer control net.
function verifyTransfer(step, intent, choice, budget) {
  check(
    !step.issues.some((i) => i.severity === 'error') && step.binding.intents.includes(intent),
    'INVALID_BINDING'
  );
  const { controls, scale = 1 } = choice;
  const main = pathPiece(controls);
  function locate(site, selected) {
    check(selected.site === site, 'WRONG_SITE');
    return contactAt(site, step, selected.axialOffset, selected.side);
  }
  const source = locate(intent.source, choice.source),
    target = locate(intent.target, choice.target);
  if (!source || !target) return violation('HIDDEN_PORT');
  const head = headAt(target.endpoint, target.direction, scale);
  const invalid = checkSpine(controls, source, target, head, main);
  if (invalid) return violation(invalid);
  const triangle = convex(head.vertices);
  if (main.kind === 'cubic') {
    const neck = certifyCells(main, triangle, 1600n, budget, { phase: 'neck' });
    if (neck.status !== 'clear') return { ...neck, part: 'pre-neck' };
  }
  const shaft = [main, pathPiece([head.base, head.end])];
  const route = { source, target, head, shaft, triangle };
  // Check contact owners before unrelated obstacles, retaining paint
  // order within each group. A failed local check stops immediately.
  const own = [],
    other = [];
  for (const item of step.occupied) {
    const contact = belongsTo(item, source.site) || belongsTo(item, target.site);
    (contact ? own : other).push(item);
  }
  for (const item of [...own, ...other]) {
    const result = checkOccupied(route, item, budget);
    if (result.status !== 'clear') return { ...result, owner: item.owner };
  }
  return { status: 'clear', route };
}
export function certifyTransfer(step, intent, choice, budget) {
  const start = budget.visits;
  try {
    const result = verifyTransfer(step, intent, choice, budget);
    return { ...result, visits: budget.visits - start };
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return { ...violation(error.message), visits: budget.visits - start };
  }
}

// Compare two individually accepted transfers. No assignment is made.
export function certifyBetween(earlier, later, budget) {
  const start = budget.visits;
  for (const a of [earlier.source, earlier.target]) {
    for (const b of [later.source, later.target]) {
      if (!compatibleContacts(a, b)) return { ...violation('SHARED_CONTACT'), visits: 0 };
    }
  }
  const groups = [
    [earlier.shaft, later.shaft, 2400, 'shaft/shaft'],
    [earlier.shaft, [later.triangle], 1600, 'shaft/head'],
    [[earlier.triangle], later.shaft, 1600, 'head/shaft'],
    [[earlier.triangle], [later.triangle], 1600, 'head/head']
  ];
  for (const [left, right, gap, part] of groups)
    for (const a of left)
      for (const b of right) {
        const result = certifyPair(a, b, gap, budget);
        if (result.status !== 'clear') return { ...result, part, visits: budget.visits - start };
      }
  return { status: 'clear', visits: budget.visits - start };
}
