import assert from 'node:assert/strict';
import { compile } from '../src/compile.js';
import { MoleculeGraph } from '../src/molecule-graph.js';
import { resolveTransforms } from '../src/transform-resolution.js';
import { inferArrowsFromTransforms, validateTransforms } from '../src/semantic-engine.js';
import { inferProducts } from '../src/product-engine.js';
import { buildGraphMap } from './test-utils.js';

const form = { type: 'form', bond: ['C', 'OH'] };
const brk = { type: 'break', bond: ['C', 'Br'] };
const pair = [form, brk];
const generic = {
  type: 'unsupported-transform',
  message: 'Unable to infer products for transform sequence.'
};

function observe(fn) {
  const warnings = [];
  const previous = console.warn;
  try {
    console.warn = (...args) => warnings.push(args);
    return { value: fn(), warnings };
  } finally {
    console.warn = previous;
  }
}

function checkPrecedence() {
  const atoms = [
    { id: 'C0', element: 'C' }, { id: 'C1', element: 'C' },
    { id: 'X', element: 'Br' }, { id: 'Y', element: 'Br' }
  ];
  const bonds = [
    { from: 'C0', to: 'X', order: 2 }, { from: 'Y', to: 'C1', order: 1 }
  ];
  const species = { a: 'CH3-Br', b: 'CH3-Br', poor: 'custom', unknown: 'other' };
  const missing = { code: 'missing-nucleophile', key: 'OH-' };
  for (const reverse of [false, true]) {
    const order = values => reverse ? [...values].reverse() : values;
    const graphs = buildGraphMap(species);
    graphs.set('custom', new MoleculeGraph('custom', order(atoms), order(bonds), 1));
    graphs.set('other', new MoleculeGraph('wrong', order(atoms), order(bonds), 0));
    const map = new Map(order([...graphs]));
    const step = { species: Object.fromEntries(order(Object.entries(species))), transforms: pair };
    function reject(reason) {
      assert.deepEqual(resolveTransforms(step, map), {
        kind: 'unsupported', reason,
        warnings: [missing, { code: 'automatic-inference-skipped', reason }]
      });
      assert.deepEqual(inferArrowsFromTransforms(step, map), []);
      assert.deepEqual(inferProducts(step, map), {
        inferred: false, mechanism: null, products: [], diagnostics: [generic]
      });
    }
    step.transforms = [brk, form, null];
    reject('sequence');
    step.transforms = pair;
    reject('unavailable-graph');
    map.delete('other');
    reject('ineligible-structure');
    map.delete('custom');
    assert.deepEqual(resolveTransforms(step, map), {
      kind: 'missing', roles: ['nucleophile'], warnings: [missing],
      groups: [{ role: 'substrate', transformIndex: 1, aliases: ['a', 'b'] }]
    });
  }
}

function checkAliasedSites() {
  const species = { constructor: 'OH-', toString: 'CH3-I', decoy: 'CH3-Br' };
  const step = { species, transforms: [{ type: 'break', bond: ['C', 'I'] }, form] };
  const graphs = buildGraphMap(species);
  graphs.set('OH-', new MoleculeGraph('OH-', [{ id: 'donor', element: 'O' }], [], -1));
  graphs.set('CH3-I', new MoleculeGraph('CH3-I', [
    { id: 'Br', element: 'I' }, { id: 'O', element: 'C' }
  ], [{ from: 'Br', to: 'O', order: 1 }], 0));
  assert.deepEqual(inferArrowsFromTransforms(step, graphs), [
    { curved: true, inferred: true, inferenceType: 'leaving', local: true,
      from: 'toString.O-Br', to: 'toString.Br' },
    { curved: true, inferred: true, inferenceType: 'attack',
      from: 'constructor.donor', to: 'toString.O-Br' }
  ]);
  assert.deepEqual(inferProducts(step, graphs), {
    inferred: true, products: ['CH3-OH', 'I-'], mechanism: 'SN2', diagnostics: []
  });
  assert.deepEqual(observe(() => validateTransforms(step, graphs)).warnings, []);
  step.transforms = [form];
  assert.deepEqual(resolveTransforms(step, graphs), {
    kind: 'ambiguous', warnings: [],
    groups: [{ role: 'substrate', transformIndex: 0, aliases: ['decoy', 'toString'] }]
  });
}

function checkOwnKeysAndIsolation() {
  const species = { n: 'OH-', ['__proto__']: 'CH3-Br', s: 'CH3-Br' };
  const step = { species, transforms: pair, arrows: [{ curved: true, from: 'n.O', to: 's.C' }] };
  const ast = { steps: [step] };
  const before = structuredClone(ast);
  const expected = {
    type: 'ambiguous-transform',
    message: 'Ambiguous transform (substrate: "__proto__", "s"). Automatic inference skipped.',
    groups: [{ role: 'substrate', transformIndex: 1, aliases: ['__proto__', 's'] }]
  };
  const first = compile(ast).steps[0];
  const second = compile(ast).steps[0];
  first.diagnostics[0].groups[0].aliases.pop();
  first.species.s = 'changed';
  assert.deepEqual(second.diagnostics, [expected]);
  assert.deepEqual(second.arrows, before.steps[0].arrows);
  assert.deepEqual(second.species, before.steps[0].species);
  assert.equal(second.mechanism, null);
  assert.deepEqual(ast, before);
  assert.deepEqual(compile(ast).steps[0], second);
}

function checkMixedWarnings() {
  const species = { x: 'CH3-I' };
  const step = {
    species, arrows: [{ curved: false, from: 'x.I', to: 'x.C' }],
    transforms: [brk, form, , brk, form, { type: 'break', bond: ['X', 'Z'] }]
  };
  const map = buildGraphMap(species);
  const expected = [
    ['[mechlang] transform requires OH- nucleophile but none was found.'],
    ['[mechlang] break transform references missing bond C-Br.'],
    ['[mechlang] break transform references missing bond X-Z.'],
    ['[mechlang] Automatic inference skipped: unsupported transform sequence.']
  ];
  assert.deepEqual(observe(() => validateTransforms(step, map)).warnings, expected);
  const { value, warnings } = observe(() => compile({ steps: [step, step] }));
  assert.deepEqual(warnings, [...expected, ...expected]);
  for (const compiled of value.steps) {
    assert.deepEqual(compiled.diagnostics, [generic]);
    assert.equal(compiled.mechanism, null);
    assert.deepEqual(compiled.arrows, [{ curved: false, from: 'x.I', to: 'x.C' }]);
    assert.deepEqual(compiled.species, { x: 'CH3-I' });
  }
}

for (const check of [checkPrecedence, checkAliasedSites, checkOwnKeysAndIsolation, checkMixedWarnings]) {
  try {
    check();
    console.log(check.name, 'passed');
  } catch (error) {
    console.error(check.name, error instanceof assert.AssertionError ? 'assertion mismatch' : 'unexpected exception', error);
    process.exitCode = 1;
  }
}
