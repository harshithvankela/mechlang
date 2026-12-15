import assert from 'node:assert/strict';
import { render, RenderGeometryError } from '../src/render.js';
import { readSvg } from './rendering/read-svg.js';
import { inspect } from './rendering/inspect.js';

const step = (species, arrows = []) => ({ species, arrows });
const draw = (steps, horizontal = false) => readSvg(render({ steps }, horizontal));
const labels = (result) =>
  result.items.filter((i) => i.kind === 'text' && i.font !== 11).map((t) => t.at);
const empty = step({});
assert.equal(draw([]).viewBoxText, '0 0 160 160');
assert.equal(draw([empty]).viewBoxText, '0 0 160 160');
assert.deepEqual(labels(draw([empty, step({ a: 'OH-' })])), [[380000, 380000]]);
assert.equal(draw([step({ a: 'OH-' })]).viewBoxText, '33 37 188 192');

// Four scalar punctuation boundaries and 64 alias scalars reserve space
// before escaping. A later step must start beyond the actual right edge.
const alias = '😀<&>' + 'x'.repeat(60);
const wide = step({ [alias]: 'missing', b: 'OH-' });
const after = step({ a: 'H2O' });
const vertical = draw([wide, after]);
assert.equal(vertical.viewBoxText, '36 37 1085 432');
assert.equal(vertical.items[0].raw, '[' + alias + '?]');
assert.deepEqual(labels(vertical), [
  [120000, 140000],
  [1019250, 140000],
  [380000, 380000]
]);
const horizontal = draw([wide, after], true);
assert.equal(horizontal.viewBoxText, '33 47 1074 282');
assert.deepEqual(labels(horizontal), [
  [120000, 140000],
  [120000, 240000],
  [1019250, 140000]
]);
const products = {
  ...step({ a: 'H2O', b: 'H2O', p: 'OH-', q: 'OH-', r: 'OH-' }),
  originalSpecies: { a: 'H2O', b: 'H2O' }
};
assert.deepEqual(labels(draw([products, after])), [
  [120000, 140000],
  [300000, 140000],
  [570000, 260000],
  [570000, 360000],
  [570000, 460000],
  [380000, 496000]
]);
assert.deepEqual(labels(draw([products], true)), [
  [120000, 140000],
  [120000, 240000],
  [120000, 640000],
  [120000, 740000],
  [120000, 840000]
]);
assert.deepEqual(labels(draw([{ ...step({ p: 'OH-' }), originalSpecies: {} }], true)), [
  [120000, 440000]
]);
const negative = step({ a: 'CH3COCH3', b: 'CH3COCH3', c: 'CH3COCH3', d: 'CH3COCH3' }, [
  { from: 'a.O', to: 'd.O' }
]);
assert.equal(draw([negative]).viewBoxText, '33 -3 794 232');
console.log('Envelope spacing, signed paint bounds and product packing passed');

const trio = { a: 'CH3-Br', b: 'CH3-Br', c: 'CH3-Br' };
const retry = step(trio, [
  { from: 'a.Br', to: 'a.C-Br' },
  { from: 'a.C-Br', to: 'c.Br' }
]);
const expanded = render({ steps: [retry] }, true);
const measured = inspect(expanded, { name: 'expand', horizontal: true }, [retry]);
assert.deepEqual(measured.issues, []);
assert.deepEqual(
  measured.occurrences.map((m) => m.origin[1]),
  [140000, 264000, 388000]
);
assert.equal(measured.drawings.length, 2);
const saved = console.warn;
const warnings = [];
try {
  console.warn = (s) => warnings.push(s);
  const alternative = structuredClone(retry);
  alternative.arrows[0].from = 'a.Br-bad';
  assert.equal(render({ steps: [alternative] }, true), expanded);
} finally {
  console.warn = saved;
}
assert.deepEqual(warnings, [
  '[mechlang] LEGACY_SINGLE step 1 arrow 1 — from "a.Br-bad" resolves to [[0,"a"],"Br"]'
]);
console.log('Successful retry at 124 pitch, ordered arrows and single warning verified');
const recovered = step(trio, [{ from: 'a.C-Br', to: 'c.C-Br' }]);
const stack = [step(trio), recovered, step(trio)];
const turned = render({ steps: stack }, true);
const stackCheck = inspect(turned, { name: 'stack', horizontal: true, upwardSteps: [1] }, stack);
assert.deepEqual(stackCheck.issues, []);
assert.equal(stackCheck.drawings.length, 1);
assert.throws(() => inspect(turned, { name: 'stack', horizontal: true }, stack), /atom offset/);

// A heterogeneous stack remains ineligible for turning.
const trapped = step({ ...trio, d: 'H2O' }, [{ from: 'a.C-Br', to: 'c.C-Br' }]);
assert.throws(
  () => draw([trapped], true),
  (e) => {
    assert(e instanceof RenderGeometryError);
    assert.equal(e.code, 'NO_CLEAR_ROUTE');
    assert.deepEqual(
      e.attempts.map((a) => a.placement),
      [0, 1, 2]
    );
    assert(e.attempts.every((a) => a.attempts > 0 && a.code === e.code));
    for (const a of e.attempts) {
      assert.deepEqual(a.firstBlockers.DISTANCE.owner, [[[0, 'b'], 0], 0]);
      assert.deepEqual(Object.keys(a.firstBlockers), Object.keys(a.countsByReason));
      assert(a.visits > 0 && a.extensions === 0);
    }
    console.log('Exhausted trials', JSON.stringify(e.attempts));
    return true;
  }
);
assert.throws(
  () => draw([step({ a: 'H2O' }, [{ from: 'a.O', to: 'a' }])]),
  (e) => e.code === 'COINCIDENT' && e.attempts.length === 1
);
assert.throws(
  () => draw([step({ ['x'.repeat(77000)]: 'missing' })]),
  (e) => e.code === 'BOUNDS'
);
assert.throws(
  () => draw([step({ ['bad\0']: 'missing' })]),
  (e) => e.code === 'INVALID_GEOMETRY'
);
assert.throws(
  () => render(null),
  (e) =>
    e instanceof RenderGeometryError &&
    e.issue.arrowIndex === null &&
    e.issue.stepIndex === null &&
    e.issue.attempts === 0
);
// A failure in a later step carries the prior warnings exactly once.
const emitted = [];
try {
  console.warn = (m) => emitted.push(m);
  const skipped = step({ a: 'H2O' }, [{ from: 'absent', to: 'a.O' }, { from: 'a.O' }]);
  assert.throws(
    () => render({ steps: [skipped, trapped] }, true),
    (e) => {
      assert(e instanceof RenderGeometryError);
      assert.deepEqual(
        e.issues.map((i) => [i.code, i.stepIndex, i.arrowIndex, i.endpoint]),
        [
          ['UNRESOLVED_ALIAS', 0, 0, 'from'],
          ['MISSING_ENDPOINT', 0, 1, 'to'],
          ['NO_CLEAR_ROUTE', 1, 0, null]
        ]
      );
      assert.equal(e.issues[1].rawTo, null);
      assert.equal(e.attempts.length, 3);
      return true;
    }
  );
} finally {
  console.warn = saved;
}
assert.deepEqual(emitted, [
  '[mechlang] UNRESOLVED_ALIAS step 1 arrow 1 — from "absent" omitted',
  '[mechlang] skipping malformed arrow with missing endpoint'
]);

// All four combinations must coexist in an ordered, certified scene.
const four = step(Object.fromEntries(Array.from('abcdefgh', (key) => [key, 'CH3-Br'])), [
  { from: 'a.Br', to: 'b.C' },
  { from: 'c.Br', to: 'd.C-Br' },
  { from: 'e.C-Br', to: 'f.C' },
  { from: 'g.C-Br', to: 'h.C-Br', inferenceType: 'leaving' }
]);
for (const h of [false, true]) {
  const check = inspect(render({ steps: [four] }, h), { name: 'four', horizontal: h }, [four]);
  assert.deepEqual(check.issues, []);
  assert.equal(check.drawings.length, 4);
}
console.log('Four simultaneous endpoint combinations verified');
