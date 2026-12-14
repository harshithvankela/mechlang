import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  compareDistance,
  intersects,
  corners,
  power,
  positive,
  curveBounds,
  markerGeometry
} from './rendering/oracle-primitives.js';
import { clearance, curve, shape, interior } from './rendering/oracle-clearance.js';
import { readSvg } from './rendering/read-svg.js';
import { inspect } from './rendering/inspect.js';
import {
  ledger,
  drawing,
  arch,
  small,
  shared,
  sharedLedger,
  shortShared,
  fallbackDrawing,
  fallbackLedger,
  fallbackSites
} from './rendering/fixtures/math.js';
import { invalid, mutations } from './rendering/fixtures/adversarial.js';

const point = [[0, 0]];
assert(intersects([0, 0], [2, 2], [0, 2], [2, 0]));
assert(intersects([0, 0], [2, 0], [1, 0], [3, 0]));
assert(intersects([0, 0], [0, 0], [0, 0], [1, 1]));
assert(!intersects([0, 0], [0, 0], [1, 1], [2, 2]));
assert(!intersects([0, 0], [2, 0], [3, 0], [4, 0]));
assert.equal(compareDistance(point, [[3, 4]], 5), 0);
assert.equal(compareDistance(point, [[3, 4]], 6), -1);
const square = corners([0, 0, 10, 10]);
assert.equal(
  compareDistance(
    [
      [2, 2],
      [4, 2],
      [3, 5]
    ],
    square,
    1
  ),
  -1
);
assert.equal(
  compareDistance(
    [
      [11, 11],
      [12, 11],
      [12, 12]
    ],
    square,
    1
  ),
  1
);
assert.equal(compareDistance([[10, 10]], square, 0), 0);
assert.equal(
  compareDistance(
    [
      [-1000000000, 0],
      [1000000000, 0]
    ],
    [[4, 1]],
    1
  ),
  0
);
console.log('Exact segments, degeneracies, projection, containment and separation passed');

assert.deepEqual(
  curveBounds([
    [0, 0],
    [1, 2],
    [2, 0]
  ]),
  [0, 0, 2, 1]
);
assert.deepEqual(
  curveBounds([
    [0, 0],
    [1, 4],
    [2, 4],
    [3, 0]
  ]),
  [0, 0, 3, 3]
);
assert.deepEqual(
  curveBounds([
    [1, 2],
    [1, 2],
    [1, 2],
    [1, 2]
  ]),
  [1, 2, 1, 2]
);
const repeated = power([1, -2, 4]); // (3t-1)^2
assert.deepEqual(repeated, [1n, -6n, 9n]);
assert(!positive(repeated));
assert(positive(repeated, true));
assert(positive([2n, -6n, 9n]));
assert(!positive([0n, -6n, 9n], true));
const tangent = curve([
  [0, 2],
  [1, 0],
  [2, 2]
]);
const floor = shape([
  [0, 0],
  [2, 0]
]);
assert.equal(clearance(tangent, floor, 1).status, 'clear');
assert.equal(clearance(tangent, floor, 2).status, 'violation');
assert.equal(clearance(tangent, floor, 1, { depth: 0 }).status, 'unresolved');
assert.equal(clearance(tangent, floor, 1, { budget: 1 }).status, 'unresolved');
const narrow = [
  [0, 0],
  [500000, 1],
  [1000000, 0]
];
assert.equal(interior(narrow, [333331, -1, 333333, 1]).status, 'violation');
assert.equal(interior(narrow, [333331, 1, 333333, 2]).status, 'clear');
assert.equal(
  clearance(
    curve([
      [0, 0],
      [20, 0]
    ]),
    curve([
      [2, -10],
      [2, 10]
    ]),
    1
  ).status,
  'violation'
);
const cap = curve([
  [0, 0],
  [10000, 0]
]);
assert.equal(clearance(cap, shape([[10799, 0]]), 800).status, 'violation');
assert.equal(clearance(cap, shape([[10800, 0]]), 800).status, 'clear');
console.log('Continuous bounds, repeated roots, narrow hit, tangency, caps and uncertainty passed');

const test = { name: 'literal', horizontal: false };
const inspectControl = (svg) => inspect(svg, test, ledger);
for (const svg of [drawing, arch]) {
  const result = inspectControl(svg);
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.witnesses, []);
  assert.equal(result.drawings.length, 1);
  assert.deepEqual(result.viewport.slice(0, 2), [-100000, -120000]);
}
assert.deepEqual(inspectControl(drawing).drawings[0].tip, [171800, 0]);
assert.deepEqual(inspectControl(arch).drawings[0].tip, [180000, 10200]);
const reduced = inspectControl(small);
assert.deepEqual(reduced.drawings[0].vertices, [
  [177000, 18600],
  [180000, 10200],
  [183000, 18600]
]);
assert.deepEqual(
  reduced.issues.map((x) => x.kind),
  ['head scale']
);
assert.throws(() => inspectControl(arch.replace('180 19.8', '180 21.4')), /degenerate terminal/);
assert(
  inspectControl(arch.replace('180 45.4', '180 21.4')).issues.some(
    (x) => x.kind === 'invalid tangent'
  )
);
assert(
  inspectControl(drawing.replace('L 162.2', 'L 162.1')).issues.some((x) => x.kind === 'stub length')
);
const escaped =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-20 -20 60 60">' +
  '<text x="0" y="0" font-size="13" font-family="sans-serif" fill="red">[a&amp;&lt;&gt;&amp;amp;?]</text></svg>';
assert.equal(readSvg(escaped).items[0].raw, '[a&<>&amp;?]');
assert.deepEqual(
  inspect(escaped, test, [{ species: { 'a&<>&amp;': 'Mystery' }, originalSpecies: {}, arrows: [] }])
    .issues,
  ['viewport padding']
);
for (const [from, to] of invalid) {
  assert(drawing.includes(from));
  assert.throws(() => readSvg(drawing.replace(from, to)));
}
console.log(
  'Valid line and cubic, full and scaled markers, negative viewport, escaping and',
  invalid.length,
  'reader rejections passed'
);

const bytes = JSON.parse(
  readFileSync(new URL('./rendering/fixtures/history/svg-bytes.json', import.meta.url))
);
const sample = Buffer.from(bytes['sn2.svg'], 'base64').toString('utf8');
const pinned = (svg) => inspect(svg, { name: 'sn2', horizontal: false });
const old = pinned(sample);
const transform = markerGeometry({
  ...old.drawings[0],
  controls: [
    [0, 0],
    [10000, 0]
  ],
  end: [10000, 0]
});
assert.deepEqual(transform.vertices, [
  [400, -4000],
  [11600, 0],
  [400, 4000]
]);
for (const [name, change, expected] of mutations) {
  const changed = change(sample);
  assert.notEqual(changed, sample);
  if (expected instanceof RegExp) assert.throws(() => pinned(changed), expected);
  else {
    const has = (result) => result.issues.some((x) => (x.kind ?? x) === expected);
    assert(!has(old), name);
    assert(has(pinned(changed)), name);
  }
  console.log('Mutation detected:', name, '=>', String(expected));
}

assert.deepEqual(inspect(shared, test, sharedLedger).issues, []);
const joined = shared.replace('M 1.6 0 C 1.6', 'M -1.6 0 C -1.6');
assert(inspect(joined, test, sharedLedger).issues.some((x) => x.kind === 'shared port'));
console.log('Shared bond geometry and merged-port rejection passed');

const scaledPair = inspect(shortShared, test, sharedLedger);
assert.deepEqual(scaledPair.issues, []);
assert.deepEqual(scaledPair.witnesses, []);
const [incoming, departure] = scaledPair.drawings;
assert.deepEqual([incoming.head.scale, departure.head.scale], [1, 0.75]);
assert.equal(incoming.target, departure.source);
assert.deepEqual(incoming.tip, [-1600, 0]);
assert.deepEqual(departure.controls[0], [1600, 0]);
assert.equal(
  Math.hypot(...departure.source.point.map((v, i) => v - departure.target.point[i])),
  20000
);
assert.deepEqual(departure.controls.at(-1), [20000, -18600]);
assert.deepEqual(departure.end, [20000, -17400]);
assert.deepEqual(departure.vertices, [
  [23000, -18600],
  [20000, -10200],
  [17000, -18600]
]);
assert.deepEqual(departure.tip, [20000, -10200]);
console.log(
  'Short shared pair passed: 20-unit nominal span, 1.2 stub, reduced head and full incoming head'
);

const textFlow = inspect(fallbackDrawing, { ...test, legacy: fallbackSites }, fallbackLedger);
assert.deepEqual(textFlow.issues, []);
assert.deepEqual(
  inspect(
    fallbackDrawing.replace('416 220', '400 220'),
    { ...test, legacy: fallbackSites },
    fallbackLedger
  ).issues,
  ['viewport padding']
);
assert.deepEqual(textFlow.drawings[0].source.point, [0, 0]);
assert.deepEqual(textFlow.drawings[0].target.box, [176750, -13000, 235250, 3250]);
assert.deepEqual(textFlow.drawings[0].tip, [175550, -4875]);
console.log('Literal fallback perimeter contacts passed');

// No new edge for a repeated atom selector. Its nominal point is inside
// the mask, so the face-attached arrow cannot stand in for that point.
const pairLedger = structuredClone(ledger);
pairLedger[0].arrows[0].from = 'a.O-O';
const legacy = [
  {
    arrows: [
      {
        raw: ['a.O-O', 'b.O'],
        source: { alias: 'a', kind: 'legacyPoint', id: 'a.O-O', offset: [0, 0] }
      }
    ]
  }
];
const pair = inspect(drawing, { ...test, legacy }, pairLedger);
assert.deepEqual(pair.drawings[0].source.point, [0, 0]);
assert.equal(pair.drawings[0].source.axis, undefined);
assert(pair.issues.some((x) => x.kind === 'source attachment'));
console.log('Legacy point retains nominal position without a bond exemption');

const empty = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160"></svg>';
assert.deepEqual(inspect(empty, test, []).issues, []);
const straightCubic = drawing.replace('L 160.6 0', 'C 32.6 0 136.6 0 160.6 0');
for (const [input, expected] of [
  [inspectControl(straightCubic), 'straight cubic'],
  [inspectControl(drawing.replace('-100 -120', '-100.5 -120')), 'non-integer viewBox'],
  [inspectControl(drawing.replace('400 220', '400.0 220')), 'non-integer viewBox'],
  [inspect(empty.replace('160 160', '1 1'), test, []), 'empty viewBox']
]) {
  assert.deepEqual(
    input.issues.map((x) => [x.category, x.kind]),
    [['serialization', expected]]
  );
  console.log('Serialization-only rejection passed', expected);
}
