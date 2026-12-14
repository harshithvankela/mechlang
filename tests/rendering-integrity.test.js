// This import runs the unchanged strict gate unconditionally. Any
// nonzero process.exitCode propagates to the discovered aggregate.
import './rendering/release-check.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, rmSync, existsSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cases, canonical, templates } from './rendering/fixtures/canonical.js';
import { observe } from './rendering/run-live.js';
import { inspect } from './rendering/inspect.js';
import { readSvg } from './rendering/read-svg.js';

assert.equal(process.exitCode ?? 0, 0);
const counts = { paths: 0, bonds: 0, strokes: 0, masks: 0, signs: 0 };
for (const test of cases) {
  const svg = observe(test);
  const result = inspect(svg, test);
  const { items } = readSvg(svg);
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.witnesses, []);
  assert.deepEqual(result.omissions, []);
  assert.deepEqual(
    result.drawings.map((a) => [a.from, a.to]),
    canonical[test.name].flatMap((s) => s.arrows.map((a) => [a.from, a.to]))
  );
  assert(result.drawings.every((a) => !a.head.old));
  counts.paths += result.drawings.length;
  counts.strokes += items.filter((i) => i.kind === 'line').length;
  counts.masks += items.filter((i) => i.kind === 'rect').length;
  counts.signs += items.filter((i) => i.font === 11).length;
  for (const occurrence of result.occurrences) {
    counts.bonds += templates[occurrence.key].bonds.length;
  }
}
assert.deepEqual(counts, { paths: 24, bonds: 34, strokes: 38, masks: 88, signs: 30 });
console.log('Certified public paint', JSON.stringify(counts));

const dir = mkdtempSync(join(tmpdir(), 'mechlang-m5-'));
try {
  const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
  const source = join(dir, 'failure.mech');
  writeFileSync(
    source,
    'step {\n  species:\n    a = H2O\n  arrow(\n    curved,\n    from = a.O,\n    to = a.O\n  )\n}\n'
  );
  for (const horizontal of [false, true]) {
    const path = join(dir, 'out', 'failure' + (horizontal ? '.horizontal' : '') + '.svg');
    for (const stale of [false, true]) {
      const sentinel = Buffer.from('previous output\n');
      if (stale) {
        mkdirSync(join(dir, 'out'), { recursive: true });
        writeFileSync(path, sentinel);
      }
      const result = spawnSync(
        process.execPath,
        [cli, source, ...(horizontal ? ['--layout=horizontal'] : [])],
        { cwd: dir, encoding: 'utf8' }
      );
      assert.equal(result.status, 1);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /COINCIDENT step 1 arrow 1 .*was not updated/);
      assert.equal(result.stderr.trim().split('\n').length, 1);
      assert.equal(existsSync(path), stale);
      if (stale) assert.deepEqual(readFileSync(path), sentinel);
      console.log(
        JSON.stringify({
          horizontal,
          stale,
          exit: result.status,
          stdout: result.stdout,
          stderr: result.stderr,
          unchanged: true
        })
      );
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
