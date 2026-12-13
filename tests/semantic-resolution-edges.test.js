import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from '../src/compile.js';
import { parseMechlang } from '../src/parse.js';
import {
  ambiguity, assertCompiled, captureWarnings, caseRunner, expectedStep, generic, sourceFor
} from './semantic-resolution-fixtures.js';

const runner = caseRunner();
const F = { type: 'form', bond: ['C', 'OH'] };
const B = { type: 'break', bond: ['C', 'Br'] };
const pair = [F, B];
const species = { n: 'OH-', s: 'CH3-Br' };
const products = ['CH3-OH', 'Br-'];
const attack = { curved: true, inferred: true, inferenceType: 'attack', from: 'n.O', to: 's.C-Br' };
const leaving = {
  curved: true, inferred: true, inferenceType: 'leaving', from: 's.C-Br', to: 's.Br', local: true
};
const missingDonor = '[mechlang] transform requires OH- nucleophile but none was found.';
const missingBond = '[mechlang] break transform references missing bond C-Br.';
const unknownBond = '[mechlang] break transform references missing bond X-Z.';
const genericOnly = [generic];
const sequence = '[mechlang] Automatic inference skipped: unsupported transform sequence.';
const reference = '[mechlang] Automatic inference skipped: participant or atom reference cannot be encoded.';
const subGroup = (transformIndex, aliases) => ({ role: 'substrate', transformIndex, aliases });
const nucGroup = (transformIndex, aliases) => ({ role: 'nucleophile', transformIndex, aliases });
const twins = { ...species, s2: 'CH3-Br' };
const donors = { ...species, n2: 'OH-' };
const both = { ...twins, n2: 'OH-' };
const singleD = {
  type: 'ambiguous-transform',
  message: 'Ambiguous transform (substrate: "s", "s2"). Automatic inference skipped.',
  groups: [subGroup(1, ['s', 's2'])]
};
const doubleD = {
  type: 'ambiguous-transform',
  message: 'Ambiguous transform (nucleophile: "n", "n2" | substrate: "s", "s2"). Automatic inference skipped.',
  groups: [nucGroup(1, ['n', 'n2']), subGroup(0, ['s', 's2'])]
};

function check(category, name, declared, ops, {
  arrows = [], generated = [], diagnostics = genericOnly, warnings = [], explicit = []
} = {}) {
  runner.check(category, name, () => {
    const step = { species: declared, transforms: ops, arrows: explicit, persist: [] };
    const ast = structuredClone({ steps: [step] });
    const before = structuredClone(ast);
    const expected = expectedStep(declared, ops, arrows, generated, diagnostics);
    for (let i = 0; i < 2; i++) {
      const { value, messages } = captureWarnings(() => compile(ast));
      assert.deepEqual(ast, before);
      assert.deepEqual(Object.keys(value), ['steps']);
      assert.equal(value.steps.length, 1);
      assertCompiled(value.steps[0], expected);
      assert.deepEqual(messages, warnings);
    }
  });
}

check('standalone', 'unique form', species, [F], { arrows: [attack] });
check('standalone', 'unique break with two donors', donors, [B], { arrows: [leaving] });
check('standalone', 'unique break without donor', { s: 'CH3-Br' }, [B], { arrows: [leaving] });
check('standalone', 'form missing donor', { s: 'CH3-Br' }, [F], { warnings: [missingDonor] });
check('standalone', 'form missing substrate', { n: 'OH-' }, [F]);
check('standalone', 'break missing bond with free ion', { ion: 'Br-', q: 'CH3-Cl' }, [B],
  { warnings: [missingBond] });
check('standalone', 'form with different halides', { ...species, a: 'CH3-F' }, [F],
  { diagnostics: [ambiguity([subGroup(0, ['a', 's'])])] });
check('standalone', 'form with duplicate donors', donors, [F],
  { diagnostics: [ambiguity([nucGroup(0, ['n', 'n2'])])] });
check('standalone', 'break with duplicate substrates', both, [B],
  { diagnostics: [ambiguity([subGroup(0, ['s', 's2'])])] });

check('missing and ambiguity', 'two substrates, no donor', { s: 'CH3-Br', s2: 'CH3-Br' }, pair,
  { warnings: [missingDonor] });
check('missing and ambiguity', 'two donors, no bond', { n: 'OH-', n2: 'OH-', q: 'CH3-F' }, pair,
  { warnings: [missingBond] });
check('missing and ambiguity', 'both missing, reversed', {}, [B, F],
  { warnings: [missingDonor, missingBond] });
check('missing and ambiguity', 'both ambiguous, reversed', both, [B, F], { diagnostics: [doubleD] });
check('missing and ambiguity', 'single ambiguity', twins, pair, { diagnostics: [singleD] });
check('missing and ambiguity', 'do not infer just attack', { ...species, ion: 'Cl-' },
  [F, { type: 'break', bond: ['C', 'Cl'] }],
  { warnings: ['[mechlang] break transform references missing bond C-Cl.'] });

const otherForm = { type: 'form', bond: ['C', 'CN'] };
const otherBreak = { type: 'break', bond: ['C', 'Cl'] };
const unknownForm = { type: 'form', bond: ['X', 'Y'] };
const unknownBreak = { type: 'break', bond: ['X', 'Z'] };
const crowded = { ...species, other: 'CN-', q: 'CH3-Cl' };
for (const [name, ops] of [
  ['duplicate form', [F, F]], ['duplicate break', [B, B]],
  ['repeated pair', [...pair, ...pair]], ['conflicting forms', [F, otherForm]],
  ['conflicting breaks', [B, otherBreak]], ['third supported operation', [...pair, otherBreak]],
  ['third unrecognized operation', [...pair, unknownForm]]
]) {
  check('unsupported', name, crowded, ops, { warnings: [sequence] });
}
check('unsupported', 'deduplicate missing facts', {}, [B, F, B, F],
  { warnings: [missingDonor, missingBond, sequence] });
check('unsupported', 'entirely unrecognized', species, [unknownForm, unknownBreak],
  { warnings: [unknownBond] });
check('unsupported', 'wrong orientation', species, [{ type: 'form', bond: ['OH', 'C'] }]);
check('unsupported', 'unaddressable donor', { 'bad.alias': 'OH-', s: 'CH3-Br' }, pair,
  { warnings: [reference] });
check('unsupported', 'unaddressable substrate', { n: 'OH-', 's.t': 'CH3-Br' }, pair,
  { warnings: [reference] });

const explicit = [
  { curved: false, from: 's.Br', to: 'n.O', note: 'authored' },
  { curved: true, from: 'n.O', to: null }
];
for (const [name, declared, ops, options] of [
  ['unique, contradictory direction and partial arrow', species, pair,
    { generated: products, diagnostics: [] }],
  ['ambiguous, arrow naming s', twins, pair, { diagnostics: [singleD] }],
  ['missing donor', { s: 'CH3-Br' }, pair, { warnings: [missingDonor] }],
  ['unsupported sequence', species, [F, B, B], { warnings: [sequence] }]
]) {
  check('explicit', name, declared, ops, { ...options, explicit, arrows: explicit });
}
check('compatibility', 'empty', species, [], { diagnostics: [] });
check('compatibility', 'unrelated unavailable key and authored prefix', {
  ...species, unknown: 'Mystery', inferred_note: 'HBr'
}, pair, { arrows: [attack, leaving], generated: products, diagnostics: [] });

for (const [name, donor, target] of [
  ['opaque names', 'q7', 'r_2'], ['swapped role names', 'substrate', 'nucleophile']
]) {
  check('rename', name, { [donor]: 'OH-', [target]: 'CH3-Br', n: 'CN-', s: 'CH3-F' }, pair, {
    arrows: [
      { ...attack, from: donor + '.O', to: target + '.C-Br' },
      { ...leaving, from: target + '.C-Br', to: target + '.Br' }
    ], generated: products, diagnostics: []
  });
}
check('rename', 'ordinal alias order and JSON escaping', { n: 'OH-', z: 'CH3-Br', 'a"b': 'CH3-Br' }, pair,
  { diagnostics: [ambiguity([subGroup(1, ['a"b', 'z'])])] });

runner.check('compatibility', 'reused aliases, persistence and local override', () => {
  const input = [
    sourceFor(species, pair),
    'step {\n  persist: n\n  species:\n    s = CH3-Cl\n  transform {\n    form C-OH\n    break C-Cl\n  }\n}',
    'step {\n  persist: n, s\n  species:\n    n = CN-\n  transform {\n    form C-CN\n    break C-Cl\n  }\n}'
  ].join('\n');
  const { value: ast, messages } = captureWarnings(() => parseMechlang(input));
  assert.deepEqual(messages, ['[mechlang] persist alias "n" already declared in species block — skipping.']);
  const before = structuredClone(ast);
  const clLeaving = { ...leaving, from: 's.C-Cl', to: 's.Cl' };
  const expected = { steps: [
    expectedStep(species, pair, [attack, leaving], products, []),
    expectedStep({ n: 'OH-', s: 'CH3-Cl' }, [F, otherBreak],
      [{ ...attack, to: 's.C-Cl' }, clLeaving], ['CH3-OH', 'Cl-'], []),
    expectedStep({ n: 'CN-', s: 'CH3-Cl' }, [otherForm, otherBreak],
      [{ ...attack, from: 'n.C', to: 's.C-Cl' }, clLeaving], ['CH3-CN', 'Cl-'], [])
  ] };
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(captureWarnings(() => compile(ast)), { value: expected, messages: [] });
    assert.deepEqual(ast, before);
  }
});

const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
function cliOutput(source) {
  const dir = mkdtempSync(join(tmpdir(), 'mechlang-resolution-'));
  try {
    writeFileSync(join(dir, 'case.mech'), source);
    const run = spawnSync(process.execPath, [cli, 'case.mech'], { cwd: dir, encoding: 'utf8' });
    if (run.error) throw run.error;
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout.trimEnd(), 'Rendered → out/case.svg');
    assert.match(readFileSync(join(dir, 'out', 'case.svg'), 'utf8'), /<svg\b/);
    return run.stderr.split(/\r?\n/).filter(Boolean);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
runner.check('CLI', 'one ambiguity per affected step with escaping', () => {
  const quoted = { n: 'OH-', z: 'CH3-Br', 'a"b': 'CH3-Br' };
  const source = [sourceFor(quoted, pair), sourceFor(species, pair), sourceFor(both, [B, F])].join('\n');
  const first = ambiguity([subGroup(1, ['a"b', 'z'])]);
  assert.deepEqual(cliOutput(source), [
    '[mechlang] Step 1: ' + first.message, '[mechlang] Step 3: ' + doubleD.message
  ]);
});
runner.check('CLI', 'A2 warning printed once, generic diagnostic stays quiet', () => {
  const source = sourceFor(species, [...pair, unknownForm]);
  const warnings = captureWarnings(() => compile(parseMechlang(source))).messages;
  const stderr = cliOutput(source);
  assert.deepEqual(warnings, [sequence]);
  assert.deepEqual(stderr, warnings);
});
runner.check('CLI', 'unique standalone quiet', () => assert.deepEqual(cliOutput(sourceFor(species, [F])), []));
runner.check('CLI', 'missing CN and literal missing bond', () => {
  const source = [sourceFor({ s: 'CH3-Br' }, [otherForm]), sourceFor({}, [unknownBreak])].join('\n');
  assert.deepEqual(cliOutput(source), [
    '[mechlang] transform requires CN- nucleophile but none was found.', unknownBond
  ]);
});

runner.check('CLI', 'identical ambiguity messages retain separate step numbers', () => {
  const repeated = sourceFor(twins, pair);
  const source = [repeated, sourceFor(species, []), repeated].join('\n');
  assert.deepEqual(cliOutput(source), [
    '[mechlang] Step 1: ' + singleD.message,
    '[mechlang] Step 3: ' + singleD.message
  ]);
});

runner.check('CLI', 'parser, validation, ambiguity and rendering warnings in phase order', () => {
  const malformedArrow = 'step {\n  arrow(\n    curved,\n    from = n.O\n  )\n}';
  const source = [
    sourceFor(twins, pair),
    sourceFor({}, [B, F, B]),
    sourceFor(both, [B, F]),
    malformedArrow
  ].join('\n');
  assert.deepEqual(cliOutput(source), [
    "[mechlang] Arrow is missing 'from' or 'to' — will be skipped during rendering.",
    missingDonor, missingBond, sequence,
    '[mechlang] Step 1: ' + singleD.message,
    '[mechlang] Step 3: ' + doubleD.message,
    '[mechlang] skipping malformed arrow with missing endpoint'
  ]);
});

runner.report();
