import assert from 'node:assert/strict';
import { MoleculeGraph } from '../src/molecule-graph.js';
import { findCarbonHalideBonds, resolveTransforms } from '../src/transform-resolution.js';
import { buildGraphMap } from './test-utils.js';

const F = { type: 'form', bond: ['C', 'OH'] };
const B = { type: 'break', bond: ['C', 'Br'] };
const CN = { type: 'form', bond: ['C', 'CN'] };
const pair = [F, B];
const species = { n: 'OH-', s: 'CH3-Br' };
const N = { alias: 'n', key: 'OH-', atom: { id: 'O', element: 'O' } };
const S = {
  alias: 's', key: 'CH3-Br', carbon: { id: 'C', element: 'C' },
  halogen: { id: 'Br', element: 'Br' }, order: 1
};
const unique = { kind: 'pair', formIndex: 0, nucleophile: N, substrate: S, warnings: [] };
const empty = { kind: 'empty', warnings: [] };
const noDonor = key => ({ code: 'missing-nucleophile', key });
const noBond = (a, b) => ({ code: 'missing-bond', bond: [a, b] });
const skip = reason => ({ code: 'automatic-inference-skipped', reason });
const unsupported = (reason, warnings = [skip(reason)]) => ({ kind: 'unsupported', reason, warnings });
const missing = (roles, warnings, groups = []) => ({ kind: 'missing', roles, groups, warnings });
const group = (role, transformIndex, ...aliases) => ({ role, transformIndex, aliases });
const ambiguous = (...groups) => ({ kind: 'ambiguous', groups, warnings: [] });

function graph(key, atoms, bonds, charge = 0) {
  return new MoleculeGraph(key, atoms.map(([id, element]) => ({ id, element })),
    bonds.map(([from, to, order]) => ({ from, to, order })), charge);
}

function edge(carbon, id, element, order) {
  return { carbon: { id: carbon, element: 'C' }, halogen: { id, element }, order };
}

function objectTree(root) {
  const objects = new Set();
  function visit(value) {
    if (value === null || typeof value !== 'object' || objects.has(value)) return;
    objects.add(value);
    for (const child of Object.values(value)) visit(child);
  }
  visit(root);
  return objects;
}

function assertDetached(output, inputs) {
  const returned = objectTree(output);
  for (const input of inputs) {
    for (const object of objectTree(input)) {
      assert.ok(!returned.has(object), 'returned object aliases another object tree');
    }
  }
}

function runTests() {
  let total = 0;
  let failures = 0;
  function test(name, fn) {
    total++;
    try {
      fn();
    } catch (error) {
      failures++;
      console.error(name, error);
    }
  }

  function check(name, declared, ops, expected, map = buildGraphMap(declared)) {
    test(name, () => {
      const step = { species: declared, transforms: ops };
      const result = resolveTransforms(step, map);
      assert.deepEqual(result, expected);
      assertDetached(result, [step, ...map.values()]);
    });
  }

  // Ten examples from M1 §5.4, with the amended missing and skip facts.
  check('01 unique despite competitors and free ion',
    { ...species, other: 'CN-', q: 'CH3-Cl', ion: 'Br-' }, pair, unique);
  check('02 missing donor', { s: 'CH3-Br', other: 'CN-' }, pair,
    missing(['nucleophile'], [noDonor('OH-')]));
  check('03 missing bond', { n: 'OH-', q: 'CH3-Cl', ion: 'Br-' }, pair,
    missing(['substrate'], [noBond('C', 'Br')]));
  check('04 ambiguous substrate', { n: 'OH-', twin: 'CH3-Br', s: 'CH3-Br' }, pair,
    ambiguous(group('substrate', 1, 's', 'twin')));
  check('05 ambiguous donor', { twin: 'OH-', s: 'CH3-Br', n: 'OH-' }, pair,
    ambiguous(group('nucleophile', 0, 'n', 'twin')));
  check('06 simultaneous ambiguity in reversed pair',
    { s2: 'CH3-Br', n2: 'OH-', s: 'CH3-Br', n: 'OH-' }, [B, F],
    ambiguous(group('nucleophile', 1, 'n', 'n2'), group('substrate', 0, 's', 's2')));
  check('07 extra operation', species, [...pair, { type: 'form', bond: ['X', 'Y'] }],
    unsupported('sequence'));
  check('08 form only', species, [F], { kind: 'form-only', nucleophile: N, substrate: S, warnings: [] });
  check('09 break only', { s: 'CH3-Br' }, [B], { kind: 'break-only', substrate: S, warnings: [] });
  check('10 empty', species, [], empty);

  for (const [form, key, element] of [[F, 'OH-', 'O'], [CN, 'CN-', 'C']]) {
    for (const x of ['F', 'Cl', 'Br', 'I']) {
      const declared = { electrophile: key, donor: 'CH3-' + x };
      const brk = { type: 'break', bond: ['C', x] };
      const expected = {
        kind: 'pair', nucleophile: { alias: 'electrophile', key, atom: { id: element, element } },
        substrate: {
          alias: 'donor', key: 'CH3-' + x, carbon: { id: 'C', element: 'C' },
          halogen: { id: x, element: x }, order: 1
        }, warnings: []
      };
      check(key + ' attack on methyl ' + x, declared, [form, brk], { ...expected, formIndex: 0 });
      check(key + ' reversed pair ' + x, declared, [brk, form], { ...expected, formIndex: 1 });
    }
  }

  const native = buildGraphMap(species);
  function replacement(key, value) {
    const map = new Map(native);
    map.set(key, value);
    return map;
  }
  const siteAtoms = [['Br1', 'Br'], ['Ca', 'C']];
  const site = graph('CH3-Br', siteAtoms, [['Br1', 'Ca', 1]]);
  const multisite = graph('custom', [['Z', 'C'], ['a', 'C'], ['x2', 'Br'], ['x1', 'Cl'], ['X', 'I']],
    [['x2', 'a', 2], ['a', 'X', 3], ['x1', 'Z', 1], ['DANGLING', 'Z', 1]]);
  const sites = [edge('Z', 'x1', 'Cl', 1), edge('a', 'X', 'I', 3), edge('a', 'x2', 'Br', 2)];

  test('structural query returns all sites in ordinal order and copies endpoints', () => {
    const expectedAtoms = structuredClone(multisite.atoms);
    const expectedBonds = structuredClone(multisite.bonds);
    const actual = findCarbonHalideBonds(multisite);
    assert.deepEqual(actual, sites);
    assertDetached(actual, [multisite]);
    actual[0].carbon.id = 'changed';
    actual.pop();
    assert.deepEqual(multisite.atoms, expectedAtoms);
    assert.deepEqual(multisite.bonds, expectedBonds);
    assert.deepEqual(findCarbonHalideBonds(multisite), sites);
    const reversed = new MoleculeGraph('custom', [...multisite.atoms].reverse(),
      multisite.bonds.map(({ from, to, order }) => ({ from: to, to: from, order })).reverse(), 1);
    assert.deepEqual(findCarbonHalideBonds(reversed), sites);
  });
  test('later carbon only and misleading local IDs', () => {
    const g = graph('m', [['C', 'O'], ['first', 'C'], ['Br', 'H'], ['later', 'C'], ['H', 'F']],
      [['C', 'Br', 1], ['first', 'Br', 1], ['H', 'later', 1]]);
    assert.deepEqual(findCarbonHalideBonds(g), [edge('later', 'H', 'F', 1)]);
  });
  test('disconnected carbon, dangling endpoints and free iodide', () => {
    assert.deepEqual(findCarbonHalideBonds(graph('m', siteAtoms, [['lost', 'Br1', 1]])), []);
    assert.deepEqual(findCarbonHalideBonds(graph('I-', [['I', 'I']], [], -1)), []);
  });
  const renamedMap = new Map([
    ['CH3-Br', site],
    ['CN-', graph('CN-', [['az', 'N'], ['n1', 'C']], [['az', 'n1', 1]], -1)]
  ]);
  const renamed = {
    ...unique, nucleophile: { alias: 'n', key: 'CN-', atom: { id: 'n1', element: 'C' } },
    substrate: { ...S, ...edge('Ca', 'Br1', 'Br', 1) }
  };
  check('actual atom IDs, reversed stored edges and map order', { n: 'CN-', s: 'CH3-Br' },
    [CN, B], renamed, renamedMap);
  check('nonmatching structural spectator', { ...species, other: 'other' }, pair, unique,
    replacement('other', graph('other', [['a', 'C'], ['b', 'F']], [['a', 'b', 1]])));
  check('ignore undeclared matching graph', species, pair, unique, replacement('custom', multisite));
  check('matching unsupported later-carbon site beside eligible substrate', { ...species, q: 'custom' },
    pair, unsupported('ineligible-structure'), replacement('custom', multisite));
  check('form-only considers all supported halides', { ...species, b: 'CH3-I' }, [F],
    ambiguous(group('substrate', 0, 'b', 's')));
  check('break-only ignores donor multiplicity', { ...species, twin: 'OH-' }, [B],
    { kind: 'break-only', substrate: S, warnings: [] });
  check('missing substrate for standalone form has no missing bond fact', { n: 'OH-' }, [F],
    missing(['substrate'], []));
  check('both missing, canonical warnings in reversed pair', {}, [B, CN],
    missing(['nucleophile', 'substrate'], [noDonor('CN-'), noBond('C', 'Br')]));
  check('missing before substrate ambiguity', { s: 'CH3-Br', S: 'CH3-Br' }, [B, F],
    missing(['nucleophile'], [noDonor('OH-')], [group('substrate', 0, 'S', 's')]));
  check('missing before donor ambiguity', { z: 'OH-', Z: 'OH-' }, [B, F],
    missing(['substrate'], [noBond('C', 'Br')], [group('nucleophile', 1, 'Z', 'z')]));

  for (const [name, value, warnings] of [
    ['double bond', graph('CH3-Br', siteAtoms, [['Ca', 'Br1', 2]]), []],
    ['wrong charge', graph('CH3-Br', siteAtoms, [['Ca', 'Br1', 1]], 1), []],
    ['extra carbon', graph('CH3-Br', [...siteAtoms, ['Cb', 'C']], [['Ca', 'Br1', 1]]), []],
    ['extra dangling edge', graph('CH3-Br', siteAtoms, [['Ca', 'Br1', 1], ['Ca', 'X', 1]]), []],
    ['disconnected', graph('CH3-Br', siteAtoms, []), [noBond('C', 'Br')]],
    ['wrong halogen', graph('CH3-Br', [['C', 'C'], ['Br', 'Cl']], [['C', 'Br', 1]]), [noBond('C', 'Br')]]
  ]) {
    check(name, species, pair, unsupported('ineligible-structure', [...warnings, skip('ineligible-structure')]),
      replacement('CH3-Br', value));
  }
  for (const [key, name, atoms, bonds, charge] of [
    ['OH-', 'incorrect charge', [['O', 'O']], [], 0],
    ['OH-', 'wrong element', [['O', 'H']], [], -1],
    ['OH-', 'extra node', [['O', 'O'], ['H', 'H']], [], -1],
    ['OH-', 'extra edge', [['O', 'O']], [['O', 'missing', 1]], -1],
    ['CN-', 'wrong order', [['C', 'C'], ['N', 'N']], [['C', 'N', 2]], -1],
    ['CN-', 'wrong elements', [['C', 'C'], ['N', 'O']], [['C', 'N', 1]], -1],
    ['CN-', 'wrong charge', [['C', 'C'], ['N', 'N']], [['C', 'N', 1]], 1],
    ['CN-', 'disconnected', [['C', 'C'], ['N', 'N']], [], -1]
  ]) {
    check(key + ' ' + name, { n: key, s: 'CH3-Br' }, [key === 'OH-' ? F : CN, B],
      unsupported('ineligible-structure'), replacement(key, graph(key, atoms, bonds, charge)));
  }

  const unavailable = unsupported('unavailable-graph');
  check('unlisted matching site alone cannot qualify as methyl', { n: 'OH-', s: 'custom' },
    pair, unsupported('ineligible-structure'),
    replacement('custom', graph('custom', siteAtoms, [['Ca', 'Br1', 1]])));
  check('inconsistent matching evidence alone prevents false absence', { n: 'OH-', s: 'other' },
    pair, unavailable, replacement('other', site));
  check('break-only ignores unavailable donor and dotted donor alias',
    { 'bad.n': 'OH-', s: 'CH3-Br' }, [B], { kind: 'break-only', substrate: S, warnings: [] },
    new Map([['CH3-Br', native.get('CH3-Br')]]));
  check('ambiguous break-only with shared graph', { s: 'CH3-Br', a: 'CH3-Br' }, [B],
    ambiguous(group('substrate', 0, 'a', 's')));
  check('ambiguous form-only uses index zero for both groups',
    { ...species, q: 'CH3-F', other: 'OH-' }, [F],
    ambiguous(group('nucleophile', 0, 'n', 'other'), group('substrate', 0, 'q', 's')));
  check('missing donor retains standalone substrate ambiguity', { s: 'CH3-Br', q: 'CH3-F' }, [F],
    missing(['nucleophile'], [noDonor('OH-')], [group('substrate', 0, 'q', 's')]));
  check('malformed input retains valid missing facts', {}, [null, B, F],
    unsupported('sequence', [noDonor('OH-'), noBond('C', 'Br'), skip('sequence')]));
  check('unsupported verb alone', species, [{ type: 'move', bond: ['C', 'Br'] }],
    unsupported('sequence', []));
  test('equal endpoint IDs use numeric order as the final discovery tie-breaker', () => {
    const repeated = graph('synthetic', siteAtoms, [['Ca', 'Br1', 10], ['Br1', 'Ca', 2]]);
    assert.deepEqual(findCarbonHalideBonds(repeated),
      [edge('Ca', 'Br1', 'Br', 2), edge('Ca', 'Br1', 'Br', 10)]);
  });
  check('missing donor graph', species, pair, unavailable, new Map([['CH3-Br', site]]));
  check('missing substrate graph suppresses false missing-bond fact', species, pair, unavailable,
    new Map([['OH-', native.get('OH-')]]));
  check('inconsistent known template name', species, pair, unavailable,
    replacement('CH3-Br', graph('wrong', [], [])));
  check('inconsistent alternative with actual site', { ...species, q: 'Mystery' }, pair, unavailable,
    replacement('Mystery', multisite));
  check('unrelated inconsistent graph and absent unknown', { ...species, q: 'Mystery', ion: 'missing' },
    pair, unique, replacement('Mystery', graph('wrong', siteAtoms, [])));
  check('unrelated absent methyl template for different halide', { ...species, q: 'CH3-F' },
    pair, unique, native);
  check('standalone form needs availability across all halides', { ...species, q: 'CH3-F' }, [F],
    unavailable, native);

  for (const [name, ops] of [['undefined', undefined], ['null', null]]) check(name, species, ops, empty);
  test('omitted transforms', () => assert.deepEqual(resolveTransforms({ species }, native), empty));
  for (const [name, container] of [
    ['object', F], ['empty string', ''], ['string', 'form C-OH'], ['false', false], ['zero', 0]
  ]) check('non-array ' + name, species, container, unsupported('sequence', []));

  const malformed = [
    ['null operation', null], ['wrong operation type', 1], ['missing type', { bond: ['C', 'OH'] }],
    ['missing tuple', { type: 'form' }], ['null tuple', { type: 'break', bond: null }],
    ['non-array tuple', { type: 'break', bond: 'C-Br' }], ['short tuple', { type: 'form', bond: ['C'] }],
    ['long tuple', { type: 'form', bond: ['C', 'OH', 'X'] }],
    ['non-string token', { type: 'break', bond: ['C', 7] }],
    ['sparse tuple', { type: 'break', bond: ['C', ,] }]
  ];
  for (const [name, bad] of malformed) {
    check(name, species, [bad], unsupported('sequence', []));
    check(name + ' after recognized pair', species, [...pair, bad], unsupported('sequence'));
  }
  check('sparse operation list without recognized operation', species, Array(2), unsupported('sequence', []));
  check('sparse operation list with recognized operation', species, [, F], unsupported('sequence'));
  for (const [name, ops] of [
    ['two forms', [F, CN]], ['duplicate form', [F, F]], ['duplicate break', [B, B]],
    ['two breaks', [B, { type: 'break', bond: ['C', 'Cl'] }]],
    ['duplicate pair', [...pair, ...pair]], ['extra recognized form', [...pair, F]]
  ]) check(name, { ...species, alt: 'CN-', q: 'CH3-Cl' }, ops, unsupported('sequence'));

  check('wrong orientation and lowercased form', species,
    [{ type: 'form', bond: ['OH', 'C'] }, { type: 'form', bond: ['C', 'oh'] }], unsupported('sequence', []));
  const literal = { type: 'break', bond: ['Ca', 'Br1'] };
  check('literal unsupported break with existing local IDs', species, [literal], unsupported('sequence', []),
    replacement('CH3-Br', site));
  check('entirely unrecognized missing literal break', {}, [literal, literal],
    unsupported('sequence', [noBond('Ca', 'Br1')]));
  check('fact order, exact payload and deduplication', {}, [
    { type: 'break', bond: ['Z', 'A'] }, F, { type: 'break', bond: ['C', 'Cl'] },
    B, F, CN, B, { type: 'break', bond: ['A', 'Z'] }, CN
  ], unsupported('sequence', [
    noDonor('CN-'), noDonor('OH-'), noBond('A', 'Z'), noBond('C', 'Br'), noBond('C', 'Cl'),
    noBond('Z', 'A'), skip('sequence')
  ]));

  const unencodable = unsupported('unaddressable-reference');
  check('empty selected donor alias', { '': 'OH-', s: 'CH3-Br' }, pair, unencodable);
  check('dotted selected substrate alias', { n: 'OH-', 's.1': 'CH3-Br' }, pair, unencodable);
  check('hyphenated attacking ID', species, pair, unencodable,
    replacement('OH-', graph('OH-', [['O-1', 'O']], [], -1)));
  check('hyphenated halogen ID', species, [B], unencodable,
    replacement('CH3-Br', graph('CH3-Br', [['C', 'C'], ['Br-1', 'Br']], [['C', 'Br-1', 1]])));
  check('hyphenated carbon ID', species, pair, unencodable,
    replacement('CH3-Br', graph('CH3-Br', [['C-1', 'C'], ['Br', 'Br']], [['Br', 'C-1', 1]])));
  check('unencodable spectator does not veto pair', { ...species, 'q.bad': 'CN-' }, pair, unique);
  check('empty before unavailable', species, [], empty, new Map());
  check('sequence before unavailable', species, [...pair, B], unsupported('sequence'), new Map());
  check('unavailable before ineligible', species, pair, unavailable,
    new Map([['CH3-Br', graph('CH3-Br', siteAtoms, [['Ca', 'Br1', 2]])]]));
  check('ineligible before missing', { s: 'CH3-Br' }, pair,
    unsupported('ineligible-structure', [noDonor('OH-'), skip('ineligible-structure')]),
    replacement('CH3-Br', graph('CH3-Br', siteAtoms, [['Ca', 'Br1', 2]])));
  check('ambiguity before unaddressable', { n: 'OH-', 's.bad': 'CH3-Br', z: 'CH3-Br' }, pair,
    ambiguous(group('substrate', 1, 's.bad', 'z')));

  test('shared graph, declaration and map order do not change groups', () => {
    const declared = { z: 'OH-', A: 'CH3-Br', a: 'OH-', Z: 'CH3-Br' };
    const expected = ambiguous(group('nucleophile', 0, 'a', 'z'), group('substrate', 1, 'A', 'Z'));
    for (const order of [Object.entries(declared), Object.entries(declared).reverse()]) {
      for (const entries of [[...native], [...native].reverse()]) {
        assert.deepEqual(resolveTransforms({ species: Object.fromEntries(order), transforms: pair },
          new Map(entries)), expected);
      }
    }
  });
  test('only own declared species contribute', () => {
    const declared = Object.assign(Object.create({ another: 'OH-' }), species);
    assert.deepEqual(resolveTransforms({ species: declared, transforms: pair }, native), unique);
  });

  test('input value and identity preservation, detached mutable results, repeatability, silence', () => {
    const step = structuredClone({ species: { n: 'CN-', s: 'CH3-Br' }, transforms: [CN, B], arrows: [] });
    const originalStep = structuredClone(step);
    const identities = [...renamedMap].map(([key, g]) => ({
      key, g, atoms: g.atoms, atomRefs: [...g.atoms], bonds: g.bonds, bondRefs: [...g.bonds],
      contents: structuredClone(g)
    }));
    const warn = console.warn;
    const calls = [];
    let actual;
    try {
      console.warn = (...args) => calls.push(args);
      actual = resolveTransforms(step, renamedMap);
      resolveTransforms({ species: {}, transforms: pair }, new Map());
    } finally {
      console.warn = warn;
    }
    assert.deepEqual(calls, []);
    assert.deepEqual(actual, renamed);
    assertDetached(actual, [step, ...renamedMap.values()]);
    const second = resolveTransforms(step, renamedMap);
    assertDetached(actual, [second]);
    actual.nucleophile.atom.id = 'changed';
    actual.substrate.carbon.element = 'changed';
    actual.warnings.push('changed');
    assert.deepEqual(second, renamed);
    assert.deepEqual(resolveTransforms(step, renamedMap), renamed);
    assert.deepEqual(step, originalStep);
    assert.deepEqual([...renamedMap.keys()], identities.map(entry => entry.key));
    for (const { key, g, atoms, atomRefs, bonds, bondRefs, contents } of identities) {
      assert.strictEqual(renamedMap.get(key), g);
      assert.strictEqual(g.atoms, atoms);
      assert.strictEqual(g.bonds, bonds);
      atomRefs.forEach((ref, i) => assert.strictEqual(g.atoms[i], ref));
      bondRefs.forEach((ref, i) => assert.strictEqual(g.bonds[i], ref));
      assert.deepEqual(structuredClone(g), contents);
    }
  });
  test('failure payloads remain independent of inputs and later calls', () => {
    const step = structuredClone({ species: { A: 'OH-', a: 'OH-' }, transforms: pair });
    const expected = missing(['substrate'], [noBond('C', 'Br')], [group('nucleophile', 0, 'A', 'a')]);
    const before = structuredClone(step);
    const first = resolveTransforms(step, native);
    const second = resolveTransforms(step, native);
    assert.deepEqual(first, expected);
    assertDetached(first, [step, second, ...native.values()]);
    first.groups[0].aliases.reverse();
    first.warnings[0].bond.pop();
    first.roles.pop();
    assert.deepEqual(step, before);
    assert.deepEqual(second, expected);
    assert.deepEqual(resolveTransforms(step, native), expected);
  });
  console.log(`Transform resolution: ${total - failures} passed, ${failures} failed`);
  if (failures) process.exitCode = 1;
}

runTests();
