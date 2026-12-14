import assert from 'node:assert/strict';
import * as g from '../src/render-geometry.js';
import { moleculeRegistry } from '../src/molecules.js';
import { intrinsicCases } from './rendering/fixtures/adversarial.js';
import { intrinsicWitnesses } from './rendering/oracle-primitives.js';

assert.equal(g.grid(1.001), 1001);
assert.equal(g.grid(-0.001), -1);
assert.equal(g.grid(-0), 0);
for (const n of [1 / 3, 0.0001, NaN, Infinity, 1e9, '1', null])
  assert.throws(() => g.grid(n), RangeError);
for (const invalid of [
  () => g.point(1.1, 1),
  () => g.point(1000000001, 0),
  () => g.vector(2, Infinity),
  () => g.box(0, 0, -1, 2),
  () => g.cardinal({ dx: 1, dy: 1 }),
  () => g.cardinal(g.vector(0, 0)),
  () => g.add(g.point(1000000000, 0), g.vector(1, 0)),
  () => g.midpoint(g.point(0, 0), g.point(0, 1))
])
  assert.throws(invalid, RangeError);
const p = g.point(-10, 20),
  q = g.point(4, -6),
  v = g.subtract(q, p);
assert.deepEqual(v, { dx: 14, dy: -26 });
assert.deepEqual(g.add(p, v), q);
assert.deepEqual(g.midpoint(p, q), { x: -3, y: 7 });
assert.deepEqual(g.normal(v), { dx: 26, dy: 14 });
assert.equal(g.dot(v, g.normal(v)), 0n);
assert.equal(g.norm2(g.vector(999999999, 1)), 999999998000000002n);
assert.deepEqual(g.cardinal(g.vector(-300, 0)), { dx: -1, dy: 0 });
assert.equal(g.union([]), null);
assert.equal(g.translateBox(null, v), null);
assert.deepEqual(g.union([null, g.box(4, 3, 6, 7), g.box(5, 8, 7, 9)]), {
  left: 4,
  top: 3,
  right: 7,
  bottom: 9
});
assert.deepEqual(g.strokeBounds(p, q), { left: -760, top: -756, right: 754, bottom: 770 });

const id = [3, 'a'];
for (const [name, template, boxes, lines, expected] of intrinsicCases) {
  assert.deepEqual(intrinsicWitnesses(boxes, lines), expected, name);
  const local = g.localGeometry(id, template);
  const texts = local.occupied.filter((o) => o.kind !== 'stroke');
  assert.deepEqual(
    texts.map((t) => Object.values(t.bounds)),
    boxes,
    name
  );
  const actual = local.bonds.flatMap((b) =>
    b.strokes.map((s) => [
      Object.values(s.p),
      Object.values(s.q),
      ...[b.a, b.b].map((k) => local.atoms.findIndex((a) => a.id === k))
    ])
  );
  assert.deepEqual(actual, lines, name);
  const issues = g.intrinsicIssues(local);
  assert.deepEqual(
    issues.map((i) => i.code),
    expected,
    name
  );
  if (name === 'hidden double')
    assert.deepEqual(
      issues.map((i) => i.owners[0]),
      [
        [[id, 0], 0],
        [[id, 0], 1]
      ]
    );
  if (name === 'exposed double') {
    for (const s of local.bonds[0].strokes)
      assert.deepEqual(g.exposedInterval(s, ...texts.map((t) => t.bounds)), {
        lo: { num: 7000n, den: 40000n },
        hi: { num: 33000n, den: 40000n }
      });
  }
  console.log('Intrinsic', name, expected.join(',') || 'clear');
}
const atoms = { A: { x: 0, y: 0 }, B: { x: 30, y: 40 } };
for (const [bonds, reason] of [
  [[['A', 'A']], /ZERO_LENGTH/],
  [[['A', 'Z']], /MISSING_BOND_ENDPOINT/],
  [[['A', 'constructor']], /MISSING_BOND_ENDPOINT/],
  [
    [
      ['A', 'B'],
      ['B', 'A']
    ],
    /DUPLICATE_BOND/
  ],
  [[['A']], /INVALID_BOND/],
  [[['A', 'B', 3]], /INVALID_ORDER/]
])
  assert.throws(() => g.localGeometry(id, { atoms, bonds }), reason);
assert.throws(
  () => g.localGeometry(id, { atoms: { A: atoms.A, B: atoms.A }, bonds: [['A', 'B']] }),
  /ZERO_LENGTH/
);
assert.throws(() => g.localGeometry(id, { atoms: {}, bonds: [] }), /EMPTY_TEMPLATE/);
// One offset exits the wider start mask before entering the end mask.
// The other is covered. Swapping or checking just one stroke must fail.
const asymmetric = g.localGeometry(id, {
  atoms: { A: atoms.A, B: { x: 14, y: 12 } },
  labels: { A: 'Br' },
  bonds: [['A', 'B', 2]]
});
const gaps = asymmetric.bonds[0].strokes.map((s) =>
  g.exposedInterval(s, ...asymmetric.atoms.map((a) => a.label.whiteMask))
);
assert.deepEqual(gaps.map(Boolean), [true, false]);
assert.deepEqual(
  g
    .intrinsicIssues(asymmetric)
    .filter((i) => i.code === 'NO_EXPOSURE')
    .map((i) => i.owners),
  [[[[id, 0], 1]]]
);
const diagonal = g.localGeometry(id, { atoms, bonds: [['A', 'B', 2]] });
assert.deepEqual(
  diagonal.bonds[0].strokes.map((s) => s.p),
  [
    { x: -2400, y: 1800 },
    { x: 2400, y: -1800 }
  ]
);
assert.deepEqual(g.intrinsicIssues(diagonal), []);
const diverging = g.localGeometry(id, {
  atoms: { A: atoms.A, B: { x: 200, y: 0 }, C: { x: 200, y: 20 } },
  bonds: [
    ['A', 'B'],
    ['A', 'C']
  ]
});
assert(g.intrinsicIssues(diverging).some((i) => i.code === 'STROKE_CROSSING'));
const local = g.localGeometry(id, {
  atoms: { A: { x: -10, y: 1 } },
  bonds: [],
  labels: { A: 'Br' },
  charge: -2
});
assert.equal(local.charge.literal, '2−');
assert.equal(g.chargeText(2), '2+');
assert.deepEqual(Object.values(local.envelope), [-19000, -22000, 22000, 10000]);
const moved = g.positionGeometry(local, g.point(120000, 140000));
assert.deepEqual(Object.values(moved.envelope), [101000, 118000, 142000, 150000]);
assert.equal(moved.atoms[0].id, local.atoms[0].id);
assert.equal(moved.atoms[0].label.whiteMask, moved.atoms[0].label.reservation);
assert.deepEqual(local.atoms[0].center, { x: -10000, y: 1000 });
assert.throws(() => g.positionGeometry(moved, p), /WRONG_FRAME/);
const fallback = g.localGeometry([1, '😀<&>'], null);
assert.equal(fallback.fallback.literal, '[😀<&>?]');
assert.deepEqual(Object.values(fallback.envelope), [-3250, -13000, 94250, 3250]);
assert.throws(() => g.localGeometry([1, '\u0000'], null), /INVALID_TEXT/);
const before = structuredClone(moleculeRegistry);
for (const [key, t] of Object.entries(moleculeRegistry)) {
  const item = g.localGeometry([0, key], t);
  assert.deepEqual(g.intrinsicIssues(item), [], key);
  assert.deepEqual(
    item.atoms.map((a) => a.id[1]),
    Object.keys(t.atoms)
  );
  assert.deepEqual(
    item.bonds.map((b) => [b.a[1], b.b[1], b.order]),
    t.bonds.map(([a, b, n = 1]) => [a, b, n])
  );
  for (const o of item.occupied)
    assert.equal(o.owner, o.kind === 'stroke' ? o.primitive.id : o.primitive.owner);
}
assert.deepEqual(moleculeRegistry, before);
console.log('All pinned templates clear', Object.keys(before).length);

// M4a comparisons against independent literal geometry and the M2 oracle.
import { distanceCases, clearanceCases, depthCase, pairCase } from './rendering/fixtures/math.js';
import { compareDistance as referenceDistance } from './rendering/oracle-primitives.js';
import { curve, shape, clearance } from './rendering/oracle-clearance.js';
const ticks = (coords) => coords.map(([x, y]) => g.point(x, y));
const path = (coords) => g.pathPiece(ticks(coords));
const solid = (coords) => g.convex(ticks(coords));
for (const [name, a, b, gap, expected] of distanceCases) {
  assert.equal(referenceDistance(a, b, gap), expected, name);
  assert.equal(g.compareDistance(ticks(a), ticks(b), gap), expected, name);
  assert.equal(g.compareDistance(ticks(b), ticks(a), gap), expected, name);
}
assert.throws(() => g.convex([]), /EMPTY_SHAPE/);
assert.throws(
  () =>
    path([
      [0, 0],
      [1, 0],
      [2, 0]
    ]),
  /INVALID_DEGREE/
);
assert.throws(() => solid([[0, 0.1]]), /OFF_GRID/);
assert.throws(() => g.compareDistance([p], [q], -1), /INVALID_CLEARANCE/);
const cubic = path([
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1]
]);
const [l, r] = g.subdivide(cubic, 1n, 8n);
// x=3t(1-t), y=t^2(3-2t). At 1/8 these are 168/512 and 22/512.
assert.equal(l.den, 512n);
assert.deepEqual(l.points[3], { x: 168n, y: 22n });
assert.deepEqual(l.points[3], r.points[0]);
const [ll] = g.subdivide(l);
assert.deepEqual(ll.points.at(-1), { x: 720n, y: 46n });
assert.equal(ll.den, 4096n);
assert.throws(() => g.subdivide(cubic, 8n, 8n), /INVALID_SPLIT/);
for (const height of [24, 25, 26]) {
  const flat = path([
    [0, 0],
    [1000, height],
    [2000, height],
    [3000, 0]
  ]);
  assert.deepEqual(g.chordError2(flat), { num: 9n * BigInt(height) ** 2n, den: 9n });
}
assert.deepEqual(
  g.chordError2(
    path([
      [0, 0],
      [9000, 0],
      [-9000, 0],
      [0, 0]
    ])
  ),
  { num: 729000000n, den: 9n }
);

function proof(name, a, b, gap, expected) {
  const budget = g.placementBudget(1);
  const result = g.certifyPair(a, b, gap, budget);
  assert.equal(result.status, expected, name);
  assert.equal(result.visits, budget.visits);
  assert.deepEqual(g.certifyPair(a, b, gap, g.placementBudget(1)), result);
  console.log(
    name,
    result.status,
    result.reason ?? '-',
    'visits',
    result.visits,
    'depth',
    budget.maxDepth
  );
  return result;
}
for (const [name, a, b, gap, expected] of clearanceCases) {
  assert.equal(clearance(curve(a), shape(b), gap).status, expected, name);
  proof(name, path(a), solid(b), gap, expected);
}
const parabola = [
  [0, 1603],
  [1000, 1599],
  [2000, 1599],
  [3000, 1603]
];
const baseline = [
  [0, 0],
  [1000, 0],
  [2000, 0],
  [3000, 0]
];
for (const [gap, expected] of [
  [1600, 'clear'],
  [1601, 'violation']
]) {
  assert.equal(clearance(curve(parabola), curve(baseline), gap).status, expected);
  proof('two cubics', path(parabola), path(baseline), gap, expected);
}
const floor = [
  [0, 0],
  [3000, 0]
];
assert.equal(clearance(curve(depthCase), shape(floor), 1, { depth: 16 }).status, 'unresolved');
assert.deepEqual(proof('non-dyadic tangency', path(depthCase), solid(floor), 1, 'unresolved'), {
  status: 'unresolved',
  reason: 'DEPTH_LIMIT',
  visits: 25
});
assert.deepEqual(proof('parallel pair', path(pairCase[0]), path(pairCase[1]), 2400, 'unresolved'), {
  status: 'unresolved',
  reason: 'PAIR_LIMIT',
  visits: 2047
});
const budget = g.placementBudget(1);
assert.equal(budget.limit, 300000);
assert.equal(g.placementBudget(0).limit, 250000);
const separated = solid([[0, 0]]),
  distant = solid([[8, 0]]);
// Exercise the full actual placement limit, including repeated checks.
for (let i = 0; i < 300000; i++)
  assert.equal(g.certifyPair(separated, distant, 8, budget).status, 'clear');
assert.equal(budget.exhausted, false);
assert.deepEqual(g.certifyPair(separated, distant, 8, budget), {
  status: 'unresolved',
  reason: 'PLACEMENT_LIMIT',
  visits: 0
});
assert.equal(budget.visits, 300000);
assert.equal(budget.exhausted, true);
console.log('Placement limit reached at', budget.visits, 'next visit rejected');

// Fixed integer corpus, independent of production sampling and splitting.
// The oracle uses power polynomials and interval enclosures.
function differential() {
  let state = 7341;
  function coordinate() {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return (state % 100001) - 50000;
  }
  const net = () => Array.from({ length: 4 }, () => [coordinate(), coordinate()]);
  const counts = { clear: 0, violation: 0, unresolved: 0 };
  const budget = g.placementBudget(1);
  for (let i = 0; i < 160; i++) {
    const a = net(),
      b = net();
    const gap = 1 + (Math.abs(coordinate()) % 3200);
    const other = i % 2 ? b : b.slice(0, 2);
    const ref = clearance(curve(a), i % 2 ? curve(other) : shape(other), gap);
    const observed = g.certifyPair(path(a), i % 2 ? path(other) : solid(other), gap, budget);
    assert.equal(observed.status, ref.status, 'independent corpus ' + i);
    counts[observed.status]++;
  }
  assert(counts.clear && counts.violation);
  console.log(
    'Independent corpus',
    JSON.stringify(counts),
    'pairs',
    budget.pairs,
    'visits',
    budget.visits,
    'depth',
    budget.maxDepth
  );
}
differential();
