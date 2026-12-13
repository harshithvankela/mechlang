import assert from 'node:assert/strict';
import { parseMechlang } from '../src/parse.js';
import { compile } from '../src/compile.js';
import {
  assertCompiled, benchmarkFixtures, captureWarnings, caseRunner, sourceFor
} from './semantic-resolution-fixtures.js';

const runner = caseRunner();
const fixtures = [...benchmarkFixtures()];
const pair = [{ type: 'form', bond: ['C', 'OH'] }, { type: 'break', bond: ['C', 'Br'] }];
// Run these five once each as part of their family, with recognizable failure labels.
const landmarks = new Map([
  [{ nuc: 'OH-', target: 'CH3-Br', second: 'CH3-Cl' }, 'ML-0741'],
  [{ nuc: 'OH-', second: 'CH3-Cl', target: 'CH3-Br' }, 'ML-0742'],
  [{ nuc: 'OH-', target: 'CH3-Br', other: 'CN-' }, 'ML-0705'],
  [{ nuc: 'OH-', target: 'CH3-Br', twin: 'CH3-Br' }, 'ML-0801'],
  [{ nuc: 'OH-', target: 'CH3-Br', twin: 'OH-' }, 'ML-0807']
].map(([species, id]) => [sourceFor(species, pair), id]));

runner.check('generator', 'coverage', () => {
  const counts = {};
  for (const row of fixtures) counts[row.group] = (counts[row.group] ?? 0) + 1;
  assert.deepEqual(counts, {
    control: 16, 'free ion': 48, 'extra nucleophile': 48, 'extra substrate': 144,
    both: 576, 'duplicate substrate': 48, 'duplicate nucleophile': 48
  });
  assert.equal(new Set(fixtures.map(row => row.source)).size, 928);
  assert.equal(fixtures.filter(row => landmarks.has(row.source)).length, 5);
});

fixtures.sort((a, b) => Number(landmarks.has(b.source)) - Number(landmarks.has(a.source)));
for (const fixture of fixtures) {
  for (const reversed of [false, true]) {
    const expected = reversed ? fixture.reversed : fixture.expected;
    const source = sourceFor(expected.originalSpecies, expected.transforms);
    const label = landmarks.get(fixture.source) ?? Object.keys(expected.originalSpecies).join(',');
    const category = (reversed ? 'paired reversal' : 'benchmark') + ' / ' + fixture.group;
    runner.check(category, label, () => {
      const { value, messages } = captureWarnings(() => compile(parseMechlang(source)));
      assert.deepEqual(messages, []);
      assert.deepEqual(Object.keys(value), ['steps']);
      assert.equal(value.steps.length, 1);
      assertCompiled(value.steps[0], expected);
    });
  }
}
runner.report();
