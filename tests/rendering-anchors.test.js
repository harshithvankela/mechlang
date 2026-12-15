import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseMechlang } from '../src/parse.js';
import { compile } from '../src/compile.js';
import { inspect } from './rendering/inspect.js';
import * as renderer from '../src/render.js';
import { canonical } from './rendering/fixtures/canonical.js';
import { selectorCases } from './rendering/fixtures/adversarial.js';
import { markerGeometry } from './rendering/oracle-primitives.js';
import { expectedIdentity } from './rendering/oracle-primitives.js';
import { readSvg } from './rendering/read-svg.js';

// M1 inspection seam. Keep imports intact and verify the entire copied body.
async function inspectModule() {
  const dir = mkdtempSync(join(tmpdir(), 'mechlang-m3-'));
  try {
    writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
    for (const file of ['render.js', 'render-geometry.js', 'render-routing.js', 'molecules.js']) {
      const body = readFileSync(new URL('../src/' + file, import.meta.url));
      const suffix =
        file === 'render.js' ? '\nexport {buildInventory,inventoryStep,canOrient,layout};\n' : '';
      const copy = join(dir, file);
      writeFileSync(copy, Buffer.concat([body, Buffer.from(suffix)]));
      assert.deepEqual(readFileSync(copy).subarray(0, body.length), body);
    }
    return await import(pathToFileURL(join(dir, 'render.js')).href);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
assert.deepEqual(Object.keys(renderer), ['RenderGeometryError', 'render']);
const { buildInventory, inventoryStep, canOrient, layout } = await inspectModule();
const species = { x: 'CH3-CH=CH2', y: 'CH3-CH=CH2' };
const input = (arrows, extra = {}) => ({ steps: [{ species, arrows, ...extra }] });
const arrow = (from, to) => ({ from, to, curved: true });
const paths = (mechanism) =>
  readSvg(renderer.render(mechanism, false)).items.filter((i) => i.kind === 'path');
function identify(site) {
  return {
    raw: site.selector.raw,
    owner: site.occurrenceId,
    kind: site.kind,
    id: site.effectiveId,
    strokes: site.edge?.strokes.map((s) => s.id) ?? [],
    nominal: site.nominal,
    reason: site.legacyReason
  };
}
for (const row of selectorCases) {
  const [raw, kind, , x, reason] = row;
  const data = input([arrow(raw, 'y.Ca'), arrow('y.Ca', raw)]);
  const result = buildInventory(data);
  assert(result.ok, raw);
  const { intents, incidence } = result.steps[0].binding;
  const expected = expectedIdentity(row);
  for (const site of [intents[0].source, intents[1].target]) {
    assert.deepEqual(identify(site), expected, raw);
    assert.equal(incidence.has(site.effectiveId), kind !== 'legacyPoint');
    if (kind === 'atom')
      assert.deepEqual(Object.values(site.faceBox), [
        x * 1000 - 7000,
        131000,
        x * 1000 + 7000,
        149000
      ]);
    if (kind === 'legacyPoint') assert(!site.edge && !site.faceBox);
  }
  assert.deepEqual(
    result.issues.map((i) => i.code),
    reason ? [reason, reason] : []
  );
  // Keep the literal nominal references above. Now check the actual
  // source and visible apex on both ends, independently of control choice.
  if (kind === 'legacyPoint') {
    assert.throws(
      () => paths(data),
      (e) => e instanceof renderer.RenderGeometryError && e.code === 'LEGACY_UNDRAWABLE'
    );
  } else {
    const [out, back] = paths(data);
    function face(p, c, tail) {
      const dx = Math.abs(p[0] - c),
        dy = Math.abs(p[1] - 140000),
        offset = tail ? 1600 : 1200;
      assert((dx === 0 && dy === 9000 + offset) || (dy === 0 && dx === 7000 + offset), raw);
    }
    face(markerGeometry(out).tip, 300000, false);
    face(back.controls[0], 300000, true);
    const start = out.controls[0],
      tip = markerGeometry(back).tip;
    if (kind === 'atom') {
      face(start, x * 1000, true);
      face(tip, x * 1000, false);
    } else {
      assert.deepEqual(
        [start[0], tip[0]].sort((a, b) => a - b),
        [x * 1000 - 1600, x * 1000 + 1600]
      );
      assert.deepEqual([start[1], tip[1]], [140000, 140000]);
    }
  }
  console.log('Selector', raw, kind, x, reason ?? 'valid');
}
const mixed = input([
  arrow('x.Ca', 'y.Cb'),
  arrow('x.Cb', 'y.Cb-Cc'),
  arrow('x.Cc-Cb', 'y.Ca'),
  { ...arrow('x.Cb-Cc', 'y.Cc-Cb'), inferred: true, inferenceType: 'leaving', local: true }
]);
const before = structuredClone(mixed);
const scene = buildInventory(mixed);
assert.deepEqual(scene, buildInventory(mixed));
assert.deepEqual(mixed, before);
const step = scene.steps[0],
  { intents, incidence } = step.binding;
assert.deepEqual(
  intents.map((i) => [i.id, i.source.kind, i.target.kind]),
  [
    [[0, 0], 'atom', 'atom'],
    [[0, 1], 'atom', 'bond'],
    [[0, 2], 'bond', 'atom'],
    [[0, 3], 'bond', 'bond']
  ]
);
// Nominal locations stay fixed on the joint input. Preserve the four
// endpoint combinations under the new, certified contact policy.
assert.deepEqual(
  intents.map((i) => [i.source.nominal.x, i.target.nominal.x]),
  [
    [120000, 340000],
    [160000, 360000],
    [180000, 300000],
    [180000, 360000]
  ]
);
// Keep the synthetic M3 flags and exercise the same simultaneous transfers
// from supported syntax. The inspector receives literal expected geometry.
const compiledMixed = compile(parseMechlang(`step {
  species:
    x = CH3-CH=CH2
    y = CH3-CH=CH2
  arrow(
    curved,
    from = x.Ca,
    to = y.Cb
  )
  arrow(
    curved,
    from = x.Cb,
    to = y.Cb-Cc
  )
  arrow(
    curved,
    from = x.Cc-Cb,
    to = y.Ca
  )
  arrow(
    curved,
    from = x.Cb-Cc,
    to = y.Cc-Cb
  )
}`));
assert.deepEqual(
  compiledMixed.steps[0].arrows,
  mixed.steps[0].arrows.map(({ from, to }) => arrow(from, to))
);
const compiledMixedBefore = structuredClone(compiledMixed);
const conflicts = [{ code: 'ARROW_CONFLICT' }, { code: 'SEARCH_LIMIT', reason: 'EXTENSION_LIMIT' }];
assert(canOrient(step, conflicts));
assert(!canOrient(step, conflicts.slice(0, 1)));
assert(!canOrient(step, [conflicts[0], { code: 'SEARCH_LIMIT', reason: 'PLACEMENT_LIMIT' }]));
// Vary all four bond spellings independently with renamed aliases and
// different arrow ordering. Eligibility must not depend on provenance.
for (let mask = 0; mask < 16; mask++) {
  const bond = (bit) => (mask & bit ? 'Cb-Cc' : 'Cc-Cb');
  const renamed = input(
    [
      arrow('first.' + bond(1), 'second.' + bond(2)),
      arrow('first.Cb', 'second.' + bond(4)),
      arrow('first.' + bond(8), 'second.Ca'),
      arrow('first.Ca', 'second.Cb')
    ],
    { species: { first: species.x, second: species.y } }
  );
  assert(canOrient(buildInventory(renamed).steps[0], conflicts));
}
const transfers = mixed.steps[0].arrows;
for (const other of [
  input(transfers.slice(1)),
  input([...transfers, arrow('missing.Ca', 'y.Cb')]),
  input([arrow('x.unknown', 'y.Cb'), ...transfers.slice(1)]),
  input([arrow('x.Cc', 'y.Cb'), ...transfers.slice(1)]),
  input([arrow('y.Cb', 'x.Ca'), ...transfers.slice(1)]),
  input(transfers, { species: { ...species, z: 'OH-' } }),
  input(transfers, { species: { y: species.y, x: species.x } })
])
  assert(!canOrient(buildInventory(other).steps[0], conflicts));

for (const horizontal of [false, true]) {
  const test = { name: 'mixed', horizontal, orientedSteps: [0] };
  const reordered = input([1, 0, 2, 3].map((i) => transfers[i]));
  const snapshot = structuredClone(reordered);
  const recovered = renderer.render(reordered, horizontal);
  assert.equal(renderer.render(reordered, horizontal), recovered);
  assert.deepEqual(reordered, snapshot);
  const verified = inspect(recovered, test, reordered.steps);
  assert.deepEqual(verified.issues, []);
  assert.deepEqual(verified.omissions, []);
  assert.equal(verified.drawings.length, 4);

  const svg = renderer.render(mixed, horizontal);
  assert.equal(renderer.render(compiledMixed, horizontal), svg);
  const checked = inspect(svg, test, mixed.steps);
  assert.deepEqual(checked.issues, []);
  assert.deepEqual(checked.omissions, []);
  assert.equal(checked.drawings.length, 4);
  assert.deepEqual(
    checked.occurrences.map((o) => o.origin),
    [[120000, 140000], horizontal ? [120000, 368000] : [348000, 140000]]
  );

  // Check both neighbors use their ordinary local frames, even with the
  // same template. Rebound sites must belong to this trial's occurrences.
  const ordinary = input([]).steps[0];
  const packed = { steps: [ordinary, mixed.steps[0], ordinary] };
  const drawings = layout(packed, horizontal, []).steps;
  assert.deepEqual(drawings.map((d) => d.trial), [0, 2, 0]);
  for (const i of [0, 2])
    assert.deepEqual(drawings[i].step.occurrences[0].local.atoms[1].center, { x: 40000, y: 0 });
  const current = drawings[1].step;
  assert.equal(drawings[1].attempts.length, 2);
  assert.deepEqual(current.binding.intents[3].inputFlags, intents[3].inputFlags);
  for (const intent of current.binding.intents) {
    for (const site of [intent.source, intent.target]) {
      const owner = current.byAlias.get(site.selector.alias);
      assert.equal(site.occurrenceId, owner.id);
      assert(current.binding.incidence.get(site.effectiveId).includes(site.selector));
      if (site.kind === 'bond') {
        assert(owner.positioned.bonds.includes(site.edge));
        for (const stroke of site.edge.strokes)
          assert(current.occupied.some((item) => item.primitive === stroke));
      }
    }
  }
}
assert.deepEqual(mixed, before);
assert.deepEqual(compiledMixed, compiledMixedBefore);
console.log('Joint M3 and authored transfers independently certified in both layouts');

const expectedContacts = [
  [
    [120000, 129400],
    [340000, 129800]
  ],
  [
    [160000, 129400],
    [360000, 140000]
  ],
  [
    [180000, 140000],
    [300000, 150200]
  ],
  [
    [180000, 140000],
    [360000, 140000]
  ]
];
for (const [index, transfer] of mixed.steps[0].arrows.entries()) {
  const rendered = paths(input([transfer]));
  assert.equal(rendered.length, 1);
  assert.deepEqual(
    [rendered[0].controls[0], markerGeometry(rendered[0]).tip],
    expectedContacts[index]
  );
}
assert.deepEqual(intents[3].inputFlags, {
  curved: true,
  inferred: true,
  inferenceType: 'leaving',
  local: true
});
const edge = intents[2].source.edge;
assert.equal(edge, intents[3].source.edge);
assert.notDeepEqual(edge.id, intents[3].target.edge.id);
assert.deepEqual(
  incidence.get(edge.id).map((s) => [s.arrowId, s.end, s.first, s.second]),
  [
    [[0, 2], 'from', 'Cc', 'Cb'],
    [[0, 3], 'from', 'Cb', 'Cc']
  ]
);
assert.deepEqual(
  edge.strokes.map((s) => [s.p, s.q]),
  [
    [
      { x: 160000, y: 143000 },
      { x: 200000, y: 143000 }
    ],
    [
      { x: 160000, y: 137000 },
      { x: 200000, y: 137000 }
    ]
  ]
);
assert.deepEqual(
  step.occurrences.map((o) => [o.id, o.key, o.laneRank, o.sourceOrdinal]),
  [
    [[0, 'x'], 'CH3-CH=CH2', 0, 0],
    [[0, 'y'], 'CH3-CH=CH2', 0, 1]
  ]
);
assert.deepEqual(
  step.occurrences[0].local.atoms.map((a) => a.label.literal),
  ['C', 'C', 'C']
);
assert.deepEqual(Object.values(step.envelope), [113000, 131000, 387000, 149000]);
assert.equal(step.occupied.length, 12);
// Negative controls use coincident coordinates so position alone cannot pass.
const observed = identify(intents[0].source);
for (const change of [{ owner: [0, 'y'] }, { id: [[0, 'x'], 'Cb'] }, { kind: 'legacyPoint' }]) {
  assert.throws(
    () => assert.deepEqual({ ...observed, ...change }, expectedIdentity(selectorCases[1])),
    assert.AssertionError
  );
}
const pair = identify(
  buildInventory(input([arrow('x.Ca-Cc', 'y')])).steps[0].binding.intents[0].source
);
assert.equal(pair.kind, 'legacyPoint');
const invented = { ...pair, kind: 'bond', id: edge.id, strokes: edge.strokes.map((s) => s.id) };
const literalPair = expectedIdentity(selectorCases.find(([raw]) => raw === 'x.Ca-Cc'));
assert.deepEqual(pair, literalPair);
assert.throws(() => assert.deepEqual(invented, literalPair), assert.AssertionError);
assert.deepEqual(pair.nominal, intents[1].source.nominal);
assert.notDeepEqual(pair.id, intents[1].source.effectiveId);

const roles = { inferred_a: 'CN-', inferred_b: 'OH-' };
const generated = input([arrow('inferred_a.C', 'inferred_b.O')], {
  species: roles,
  originalSpecies: { inferred_a: 'CN-' }
});
const [authored, product] = buildInventory(generated).steps[0].occurrences;
assert.deepEqual([authored.role, product.role], ['reactant', 'product']);
assert.equal(buildInventory(generated).steps[0].binding.skips[0].code, 'MISSING_ALIAS');
assert.deepEqual(paths(generated), []);
const legacy = input([arrow('inferred_a.C', 'inferred_b.O')], { species: roles });
const old = buildInventory(legacy).steps[0];
assert(old.occurrences.every((o) => o.role === 'product'));
assert.equal(old.binding.intents.length, 1);
assert.equal(paths(legacy).length, 1);
const proto = input([arrow('__proto__.Cl', 'constructor.C'), arrow('constructor.C', 'toString')], {
  species: { ['__proto__']: 'Cl-', constructor: 'constructor', toString: '__proto__' }
});
const ps = buildInventory(proto).steps[0];
assert.deepEqual(ps.binding.intents[0].source.effectiveId, [[0, '__proto__'], 'Cl']);
const fallback = ps.binding.intents[0].target;
assert.deepEqual(fallback.effectiveId, [[0, 'constructor'], 'fallback']);
assert.equal(fallback.legacyReason, 'LEGACY_TEXT');
assert.deepEqual(fallback.nominal, { x: 300000, y: 140000 });
assert.deepEqual(Object.values(fallback.faceBox), [296750, 127000, 485250, 143250]);
assert.equal(ps.occurrences[1].positioned.atoms.length, 0);
assert.deepEqual(
  paths(proto).map((p) => p.controls[0][0]),
  [130600, 391000]
);
assert(
  renderer.render(input([], { species: { '😀<&>': 'missing' } })).includes('[😀&lt;&amp;&gt;?]')
);

for (const horizontal of [false, true]) {
  for (const steps of Object.values(canonical)) {
    const data = { steps: structuredClone(steps) };
    const result = buildInventory(data, horizontal);
    assert(result.ok);
    assert.deepEqual(data.steps, steps);
    for (const s of result.steps)
      assert.equal(s.binding.intents.length, steps[s.stepIndex].arrows.length);
  }
  const persisted = structuredClone(canonical.persistence_test);
  persisted[1].arrows = [arrow('nuc.C', 'leaving.Br')];
  const [one, two] = buildInventory({ steps: persisted }, horizontal).steps;
  assert.deepEqual(
    two.occurrences.map((o) => o.alias),
    ['nuc', 'product', 'leaving']
  );
  assert.deepEqual(two.binding.intents[0].source.effectiveId, [[1, 'nuc'], 'C']);
  assert.notEqual(one.byAlias.get('nuc').id, two.byAlias.get('nuc').id);
  assert.deepEqual(two.byAlias.get('nuc').positioned.origin, {
    x: 380000,
    y: horizontal ? 140000 : 380000
  });
}
const omitted = input([
  arrow('missing.C', 'x'),
  arrow('constructor', 'y'),
  arrow('x', ' x'),
  arrow('x', 'y')
]);
const bound = buildInventory(omitted).steps[0].binding;
assert.deepEqual(
  bound.skips.map((s) => s.end),
  ['from', 'from', 'to']
);
assert.deepEqual(
  bound.intents.map((i) => i.id),
  [[0, 3]]
);
assert.equal(paths(omitted).length, 1);
const dotted = input([arrow('a.b.C', 'y')], { species: { 'a.b': 'CN-', y: 'OH-' } });
assert.equal(buildInventory(dotted).issues[0].code, 'MISSING_ALIAS');
assert.deepEqual(paths(dotted), []);
const absent = input([arrow('z', 'x')], { originalSpecies: { ...species, z: 'OH-' } });
assert.equal(buildInventory(absent).steps[0].binding.skips[0].code, 'MISSING_POSITION');
assert.deepEqual(paths(absent), []);
const noOrigin = inventoryStep(input([arrow('x', 'y')]).steps[0], 0, new Map(), {
  y: { x: 20, y: 0 }
});
assert.equal(noOrigin.issues[0].code, 'MISSING_POSITION');
assert.equal(noOrigin.binding.intents.length, 0);
assert.equal(noOrigin.binding.skips[0].code, 'MISSING_POSITION');
const mismatch = input([arrow('x.C', 'y')], { originalSpecies: { ...species, x: 'CN-' } });
assert.equal(buildInventory(mismatch).issues[0].code, 'INCONSISTENT_KEY');
assert.throws(
  () => paths(mismatch),
  (e) => e instanceof renderer.RenderGeometryError && e.issue.reason === 'INCONSISTENT_KEY'
);
assert.equal(buildInventory(input([], { originalSpecies: { x: 'CN-' } })).ok, false);
const inherited = input([arrow('x', 'y')], { originalSpecies: Object.create(species) });
assert.equal(buildInventory(inherited).steps[0].binding.skips[0].code, 'MISSING_ALIAS');
assert.deepEqual(paths(inherited), []);
const malformed = input([arrow(12, 'y')]);
assert.equal(buildInventory(malformed).issues[0].code, 'INVALID_REFERENCE');
assert.throws(
  () => renderer.render(malformed),
  (e) => e instanceof renderer.RenderGeometryError && e.issue.reason === 'INVALID_REFERENCE'
);
const missing = input([arrow('', 12), arrow('x', undefined)]);
const messages = [],
  saved = console.warn;
try {
  console.warn = (m) => messages.push(m);
  assert.deepEqual(
    buildInventory(missing).issues.map((i) => i.code),
    ['MISSING_ENDPOINT', 'MISSING_ENDPOINT']
  );
  assert.deepEqual(messages, []);
  assert.deepEqual(paths(missing), []);
} finally {
  console.warn = saved;
}
assert.deepEqual(
  messages,
  Array(2).fill('[mechlang] skipping malformed arrow with missing endpoint')
);
for (const bad of [
  null,
  { steps: [null] },
  input([null]),
  input([], { species: { x: 1 } }),
  input([], { originalSpecies: [] }),
  input([], { species: { '\u0000': 'unknown' } })
])
  assert.equal(buildInventory(bad).ok, false);
assert.equal(buildInventory(input([], { species: {} })).steps[0].envelope, null);
console.log('Binding matrix, public paths, occurrence ownership and malformed inputs passed');
