// The sole production import boundary. No observation supplies an expected value.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseMechlang } from '../../src/parse.js';
import { compile } from '../../src/compile.js';
import { render } from '../../src/render.js';
import { canonical, warnings, own } from './fixtures/canonical.js';

export function observe({ name, horizontal, expectedWarnings }, fixture) {
  const messages = [];
  const saved = console.warn;
  try {
    console.warn = (...args) => messages.push(args.join(' '));
    const expected = structuredClone(fixture ?? own(canonical, name));
    assert(Array.isArray(expected), 'unknown fixture');
    let mechanism;
    if (fixture) {
      mechanism = { steps: structuredClone(fixture) };
    } else {
      const source = readFileSync(
        new URL('../../examples/' + name + '.mech', import.meta.url),
        'utf8'
      );
      const ast = parseMechlang(source);
      const original = structuredClone(ast);
      mechanism = compile(ast);
      assert.deepEqual(ast, original, 'mutated AST');
    }
    assert.deepEqual(mechanism, { steps: expected }, 'compiled identity ' + name);
    const svg = render(mechanism, horizontal);
    assert.deepEqual(mechanism, { steps: expected }, 'mutated mechanism');
    assert.deepEqual(
      messages,
      expectedWarnings ?? own(warnings, name) ?? [],
      'diagnostics ' + name
    );
    return svg;
  } finally {
    console.warn = saved;
  }
}
