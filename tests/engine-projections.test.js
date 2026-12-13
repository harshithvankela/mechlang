import assert from 'node:assert/strict';
import {
  arrowsFromResolution, emitTransformWarnings, inferArrowsFromTransforms, validateTransforms
} from '../src/semantic-engine.js';
import { productsFromResolution, inferProducts } from '../src/product-engine.js';
import { buildGraphMap } from './test-utils.js';
import { captureWarnings, caseRunner, generic } from './semantic-resolution-fixtures.js';

const runner = caseRunner();
const form = { type: 'form', bond: ['C', 'OH'] };
const brk = { type: 'break', bond: ['C', 'Br'] };
const species = { n: 'OH-', s: 'CH3-Br' };
const nucleophile = { alias: 'n', key: 'OH-', atom: { id: 'O', element: 'O' } };
const substrate = {
  alias: 's', key: 'CH3-Br', carbon: { id: 'C', element: 'C' },
  halogen: { id: 'Br', element: 'Br' }, order: 1
};
const attack = { curved: true, inferred: true, inferenceType: 'attack', from: 'n.O', to: 's.C-Br' };
const leaving = {
  curved: true, inferred: true, inferenceType: 'leaving', from: 's.C-Br', to: 's.Br', local: true
};
const empty = { inferred: false, mechanism: null, products: [], diagnostics: [] };
const rejected = { ...empty, diagnostics: [generic] };
const success = { inferred: true, mechanism: 'SN2', products: ['CH3-OH', 'Br-'], diagnostics: [] };
const groups = [
  { role: 'nucleophile', transformIndex: 1, aliases: ['n', 'z"q'] },
  { role: 'substrate', transformIndex: 0, aliases: ['s', 't\\b'] }
];
const ambiguity = {
  type: 'ambiguous-transform',
  message: String.raw`Ambiguous transform (nucleophile: "n", "z\"q" | substrate: "s", "t\\b"). Automatic inference skipped.`,
  groups
};
const missingDonor = { code: 'missing-nucleophile', key: 'OH-' };
const missingBond = { code: 'missing-bond', bond: ['C', 'Br'] };
const missingText = '[mechlang] transform requires OH- nucleophile but none was found.';

function verify(resolution, declared, transforms, arrows, products, messages = []) {
  runner.check('projections and wrappers', resolution.kind, () => {
    const step = { species: declared, transforms, arrows: [{ curved: true, from: 's.Br', to: 'n.O' }] };
    const graphs = buildGraphMap(declared);
    const before = structuredClone({ resolution, step });
    const results = captureWarnings(() => [
      arrowsFromResolution(resolution), productsFromResolution(resolution),
      inferArrowsFromTransforms(step, graphs), inferProducts(step, graphs)
    ]);
    assert.deepEqual(results, { value: [arrows, products, arrows, products], messages: [] });
    for (const emit of [
      () => emitTransformWarnings(resolution),
      () => validateTransforms(step, graphs)
    ]) {
      assert.deepEqual(captureWarnings(emit), { value: undefined, messages });
    }
    assert.deepEqual({ resolution, step }, before);
  });
}

verify({ kind: 'empty', warnings: [] }, species, [], [], empty);
verify({ kind: 'pair', formIndex: 1, nucleophile, substrate, warnings: [] },
  species, [brk, form], [leaving, attack], success);
verify({ kind: 'form-only', nucleophile, substrate, warnings: [] },
  species, [form], [attack], rejected);
verify({ kind: 'break-only', substrate, warnings: [] }, species, [brk], [leaving], rejected);
verify({ kind: 'missing', roles: ['nucleophile'], groups: [groups[1]], warnings: [missingDonor] },
  { s: 'CH3-Br', 't\\b': 'CH3-Br' }, [brk, form], [], rejected, [missingText]);
verify({ kind: 'ambiguous', groups, warnings: [] },
  { 't\\b': 'CH3-Br', 'z"q': 'OH-', ...species }, [brk, form], [], { ...empty, diagnostics: [ambiguity] });
verify({
  kind: 'unsupported', reason: 'sequence',
  warnings: [missingDonor, missingBond, { code: 'automatic-inference-skipped', reason: 'sequence' }]
}, {}, [brk, form, brk], [], rejected, [
  missingText, '[mechlang] break transform references missing bond C-Br.',
  '[mechlang] Automatic inference skipped: unsupported transform sequence.'
]);

runner.check('isolation', 'nested ambiguity records', () => {
  const input = structuredClone({ kind: 'ambiguous', groups, warnings: [] });
  const first = productsFromResolution(input);
  const second = productsFromResolution(input);
  const diagnostic = first.diagnostics[0];
  diagnostic.groups[0].aliases.pop();
  diagnostic.groups[1].transformIndex = 1;
  diagnostic.groups.reverse();
  diagnostic.message = 'edited';
  first.diagnostics.pop();
  assert.deepEqual(input.groups, groups);
  assert.deepEqual(second, { ...empty, diagnostics: [ambiguity] });
  assert.deepEqual(productsFromResolution(input), second);
});

runner.check('isolation', 'actual IDs and fresh values', () => {
  const input = {
    kind: 'pair', formIndex: 0, warnings: [],
    nucleophile: { alias: 'n', key: 'CN-', atom: { id: 'C1', element: 'C' } },
    substrate: { ...substrate, carbon: { id: 'Ca', element: 'C' }, halogen: { id: 'Y2', element: 'I' }, key: 'CH3-I' }
  };
  const expected = [
    { ...attack, from: 'n.C1', to: 's.Ca-Y2' },
    { ...leaving, from: 's.Ca-Y2', to: 's.Y2' }
  ];
  const arrows = arrowsFromResolution(input);
  assert.deepEqual(arrows, expected);
  arrows[0].from = 'edited';
  arrows.pop();
  assert.deepEqual(arrowsFromResolution(input), expected);
  productsFromResolution(input).products.pop();
  assert.deepEqual(productsFromResolution(input), { ...success, products: ['CH3-CN', 'I-'] });
  const standalone = { kind: 'break-only', substrate, warnings: [] };
  productsFromResolution(standalone).diagnostics[0].message = 'edited';
  assert.deepEqual(productsFromResolution(standalone), rejected);
});

for (const project of [emitTransformWarnings, arrowsFromResolution, productsFromResolution]) {
  runner.check('invalid kind', project.name, () => {
    assert.throws(() => project({ kind: 'unknown', warnings: [] }), /Unknown resolution kind/);
  });
}
runner.report();
