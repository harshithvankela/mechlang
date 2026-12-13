import assert from 'node:assert/strict';
import { inferArrowsFromTransforms, validateTransforms } from '../src/semantic-engine.js';
import { inferProducts } from '../src/product-engine.js';
import { MoleculeGraph } from '../src/molecule-graph.js';
import { buildGraphMap } from './test-utils.js';
import { captureWarnings, caseRunner, generic } from './semantic-resolution-fixtures.js';

const runner = caseRunner();
const form = { type: 'form', bond: ['C', 'OH'] };
const brk = { type: 'break', bond: ['C', 'Br'] };
const pair = [form, brk];
const participants = { n: 'OH-', s: 'CH3-Br' };
const rejected = { inferred: false, mechanism: null, products: [], diagnostics: [generic] };
const empty = { ...rejected, diagnostics: [] };
const success = { inferred: true, mechanism: 'SN2', products: ['CH3-OH', 'Br-'], diagnostics: [] };
const arrows = [
  { curved: true, inferred: true, inferenceType: 'attack', from: 'n.O', to: 's.C-Br' },
  { curved: true, inferred: true, inferenceType: 'leaving', from: 's.C-Br', to: 's.Br', local: true }
];

const sequence = '[mechlang] Automatic inference skipped: unsupported transform sequence.';
const reference = '[mechlang] Automatic inference skipped: participant or atom reference cannot be encoded.';
const unavailable = '[mechlang] Automatic inference skipped: required or potentially relevant molecular graph is unavailable.';
const ineligible = '[mechlang] Automatic inference skipped: molecular structure is outside supported inference rules.';

function check(category, name, step, graphs, expectedProduct, expectedArrows, messages) {
  runner.check(category, name, () => {
    const before = structuredClone({ step, entries: [...graphs] });
    const warnings = captureWarnings(() => validateTransforms(step, graphs));
    const automatic = captureWarnings(() => inferArrowsFromTransforms(step, graphs));
    const products = captureWarnings(() => inferProducts(step, graphs));
    assert.deepEqual(structuredClone({ step, entries: [...graphs] }), before);
    assert.deepEqual(automatic, { value: expectedArrows, messages: [] });
    assert.deepEqual(products, { value: expectedProduct, messages: [] });
    assert.equal(warnings.value, undefined);
    assert.deepEqual(warnings.messages, messages);
  });
}

for (const [name, fields] of [['absent', {}], ['null', { transforms: null }], ['empty', { transforms: [] }]]) {
  check('empty containers', name, { species: participants, ...fields },
    buildGraphMap(participants), empty, [], []);
}
for (const [name, malformed] of [
  ['object', { type: 'form' }], ['string', 'form C-OH'], ['zero', 0],
  ['null member', [form, brk, null]], ['missing bond', [form, { type: 'break' }]],
  ['short tuple', [brk, { type: 'form', bond: ['C'] }]],
  ['long tuple', [form, { type: 'break', bond: ['C', 'Br', 'junk'] }]]
]) {
  // Arrays here contain at least one recognized operation. An invalid container
  // by itself has no recognized operation to report in an A2 skip warning.
  check('malformed containers', name, { species: participants, transforms: malformed },
    buildGraphMap(participants), rejected, [], Array.isArray(malformed) ? [sequence] : []);
}

function methyl(name, carbon = 'C', halogen = 'Br', order = 1, charge = 0) {
  return new MoleculeGraph(name, [
    { id: halogen, element: 'Br' }, { id: carbon, element: 'C' }
  ], [{ from: halogen, to: carbon, order }], charge);
}

const explicit = [{ curved: true, from: 's.Br', to: 'n.O' }];
function probe(name, configure, messages, expectedProduct = rejected, expectedArrows = []) {
  const step = { species: { ...participants }, transforms: pair, arrows: explicit };
  const graphs = buildGraphMap(step.species);
  configure(step.species, graphs);
  check('graph and reference guards', name, step, graphs, expectedProduct, expectedArrows, messages);
}

probe('missing substrate graph', (_, graphs) => graphs.delete('CH3-Br'), [unavailable]);
probe('missing donor graph', (_, graphs) => graphs.delete('OH-'), [unavailable]);
probe('inconsistent relevant name', (_, graphs) => graphs.set('CH3-Br', methyl('different')), [unavailable]);
probe('wrong donor charge', (_, graphs) => { graphs.get('OH-').charge = 0; }, [ineligible]);
probe('wrong bond order', (_, graphs) => graphs.set('CH3-Br', methyl('CH3-Br', 'C', 'Br', 2)), [ineligible]);
probe('wrong substrate charge', (_, graphs) => graphs.set('CH3-Br', methyl('CH3-Br', 'C', 'Br', 1, -1)), [ineligible]);
probe('eligible and ineligible matching structure', (species, graphs) => {
  species.alt = 'custom';
  graphs.set('custom', methyl('custom'));
}, [ineligible]);
probe('inconsistent graph under unrelated key with a matching site', (species, graphs) => {
  species.alt = 'custom';
  graphs.set('custom', methyl('wrong-name'));
}, [unavailable]);
probe('unaddressable local carbon ID', (_, graphs) => graphs.set('CH3-Br', methyl('CH3-Br', 'C-a')), [reference]);
probe('irrelevant missing graph', species => { species.alt = 'Mystery'; }, [], success, arrows);
probe('irrelevant inconsistent graph with no site', (species, graphs) => {
  species.alt = 'custom';
  graphs.set('custom', new MoleculeGraph('different', [{ id: 'H', element: 'H' }], [], 0));
}, [], success, arrows);
probe('undeclared matching template', (_, graphs) => graphs.set('custom', methyl('custom')),
  [], success, arrows);
probe('reversed edge, actual atom IDs, authored arrow does not replace direct suggestion', (_, graphs) => {
  graphs.set('CH3-Br', methyl('CH3-Br', 'Ca', 'Br1'));
}, [], success, [
  { ...arrows[0], to: 's.Ca-Br1' },
  { ...arrows[1], from: 's.Ca-Br1', to: 's.Br1' }
]);

runner.report();
