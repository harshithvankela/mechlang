import assert from 'node:assert/strict';
import { cases, repeated } from './rendering/fixtures/canonical.js';
import { legacyCase, prototypeKeys } from './rendering/fixtures/adversarial.js';
import { inspect } from './rendering/inspect.js';
import { observe } from './rendering/run-live.js';

for (const test of cases) {
  const svg = observe(test);
  assert.equal(observe(test), svg, 'unstable observation ' + test.file);
  const { drawings, issues } = inspect(svg, test);
  // Identity and structural checks here. The live release command alone
  // enforces all geometry, including the known detached historical path.
  assert(!issues.some((x) => typeof x === 'string' && /lane|product spacing/.test(x)));
  for (const a of drawings) {
    assert(a.source && a.target);
    if (!a.head.old)
      assert(!issues.some((x) => x.arrow === a.id && /attachment|tangent/.test(x.kind)));
  }
  console.log('Ledger and ordered paint', test.file);
}
for (const horizontal of [false, true]) {
  const test = { name: 'twins', horizontal };
  const samples = repeated.map((expected) => observe(test, expected));
  assert.notEqual(samples[0], samples[1]);
  for (const [i, svg] of samples.entries()) {
    const check = (ledger) =>
      inspect(svg, test, ledger).issues.some((x) => x.kind === 'source attachment');
    assert.equal(check(repeated[i]), false);
    assert.equal(check(repeated[1 - i]), true, 'same key, wrong occurrence');
  }
}
console.log('18 canonical observations and 4 repeated-key discriminators passed');

for (const key of prototypeKeys) {
  // Exercise warning lookup as well as template lookup with inherited names.
  const test = { name: key, horizontal: false };
  const input = [{ species: { x: key }, arrows: [] }];
  const svg = observe(test, input);
  const result = inspect(svg, test, input);
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.occurrences, [
    {
      step: 1,
      alias: 'x',
      key,
      role: 'reactant',
      origin: [120000, 140000],
      box: [116750, 127000, 175250, 143250]
    }
  ]);
  assert.throws(() => inspect(svg.replace('[x?]', '[y?]'), test, input), /x\?/);
  assert(
    inspect(svg.replace('36 47 220 177', '36 47 219 177'), test, input).issues.includes(
      'viewport padding'
    )
  );
  assert.throws(() => inspect(svg, test), /unknown fixture/);
  assert.throws(() => observe(test), /unknown fixture/);
  console.log('Fallback literal, ownership and bounds passed', key);
}

for (const horizontal of [false, true]) {
  const { input, legacy, expectedWarnings } = legacyCase;
  const test = {
    name: 'legacy',
    horizontal,
    legacy,
    expectedWarnings: [
      '[mechlang] LEGACY_FIRST step 1 arrow 1 — from "n.unknown" resolves to [[0,"n"],"N"]',
      '[mechlang] UNRESOLVED_ALIAS step 1 arrow 2 — from "missing.O" omitted',
      ...expectedWarnings
    ]
  };
  const svg = observe(test, input);
  const result = inspect(svg, test, input);
  assert.deepEqual(
    result.occurrences.map((m) => m.role),
    ['reactant', 'reactant', 'product']
  );
  assert.deepEqual(result.occurrences[2].origin, horizontal ? [120000, 640000] : [570000, 260000]);
  assert.deepEqual(result.omissions, [
    { id: '1.2', from: 'missing.O', to: 'n.N', reason: 'absent alias' },
    { id: '1.4', from: 'twin.N', to: null, reason: 'missing endpoint' }
  ]);
  assert.deepEqual(
    result.drawings.map((a) => [a.id, a.from, a.source.id, a.to, a.target.id]),
    [
      ['1.1', 'n.unknown', 'n.N', 'twin.C', 'twin.C'],
      ['1.3', 'inferred_0.C-Br', 'inferred_0.C-Br', 'inferred_0.Br', 'inferred_0.Br']
    ]
  );
  const attachmentFailure = (r) => r.issues.some((x) => x.kind?.endsWith('attachment'));
  assert(!attachmentFailure(result));
  assert.deepEqual(result.issues, []);
  for (const source of [
    { alias: 'n', kind: 'atom', id: 'n.C' },
    { alias: 'twin', kind: 'atom', id: 'twin.N' }
  ]) {
    const wrong = structuredClone(legacy);
    wrong[0].arrows[0].source = source;
    assert(
      inspect(svg, { ...test, legacy: wrong }, input).issues.some(
        (x) => x.arrow === '1.1' && x.kind === 'source attachment'
      )
    );
  }
  const valid = structuredClone(input);
  valid[0].arrows[0].from = 'n.N';
  assert.equal(
    observe({ ...test, expectedWarnings: test.expectedWarnings.slice(1) }, valid),
    svg,
    'effective atom equivalence'
  );
  assert.throws(() => inspect(svg, test, valid), /raw fixture reference/);
  console.log(
    'Legacy association, roles, warning, omissions and negative controls passed',
    horizontal ? 'H' : 'V'
  );
}
