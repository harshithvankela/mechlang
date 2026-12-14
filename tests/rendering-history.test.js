import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { cases } from './rendering/fixtures/canonical.js';
import { inspect } from './rendering/inspect.js';

const load = (name) =>
  JSON.parse(
    readFileSync(new URL('./rendering/fixtures/history/' + name + '.json', import.meta.url))
  );
const data = load('svg-bytes'),
  hashes = load('sha256'),
  expected = load('defects');
const names = cases.map((c) => c.file).sort();
assert.equal(names.length, 18);
for (const map of [data, hashes]) assert.deepEqual(Object.keys(map).sort(), names);
const actual = { 'RI-01': [], 'RI-02': [], 'RI-03': [], 'RI-04': [] };
let count = 0;
for (const test of cases) {
  const bytes = Buffer.from(data[test.file], 'base64');
  assert.equal(bytes.toString('base64'), data[test.file]);
  const digest = createHash('sha256').update(bytes).digest('hex');
  assert.equal(digest, hashes[test.file], test.file);
  const { witnesses, drawings } = inspect(
    new TextDecoder('utf-8', { fatal: true }).decode(bytes),
    test
  );
  count += drawings.length;
  for (const w of witnesses) {
    actual[w.code].push(w.key);
    if (w.code === 'RI-01') {
      assert.equal(w.detail.startMiss.toFixed(4), '32.3110');
      assert.equal(w.detail.centerMiss.toFixed(4), '34.4015');
      assert.equal(w.detail.boxMiss.toFixed(4), '21.8469');
      assert(w.detail.toward < 0);
    }
  }
  console.log(JSON.stringify({ file: test.file, digest, witnesses }));
}
assert.equal(count, 24);
for (const ids of Object.values(actual)) ids.sort();
assert.deepEqual(actual, expected);
assert.deepEqual(
  Object.values(actual).map((a) => a.length),
  [2, 12, 9, 14]
);
console.log('18 immutable SVGs, 24 heads. RI-01..04 exact identities verified: 2/12/9/14');
