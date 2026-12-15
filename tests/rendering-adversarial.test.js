import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { contacts, routeStep } from '../src/render-routing.js';
import { compile } from '../src/compile.js';
import { render, RenderGeometryError } from '../src/render.js';
import * as g from '../src/render-geometry.js';
import { inspect } from './rendering/inspect.js';
import { clearance, curve, shape } from './rendering/oracle-clearance.js';

// Shift a parabola with its minimum at t=1/2 to both ends of the grid.
// Its minimum distance to the floor is exactly d, even after translation.
for (const origin of [-999990000, 0, 999990000]) {
  for (const gap of [1200, 1550, 1600, 2350, 2400]) {
    for (const delta of [-1, 0, 1]) {
      const d = gap + delta;
      const net = [d + 75, d - 25, d - 25, d + 75].map((y, i) => [
        origin + 1000 * i,
        origin + y
      ]);
      const floor = [[origin, origin], [origin + 3000, origin]];
      const points = (list) => list.map(([x, y]) => g.point(x, y));
      const expected = delta < 0 ? 'violation' : 'clear';
      assert.equal(clearance(curve(net), shape(floor), gap).status, expected);
      const path = g.pathPiece(points(net));
      const wall = g.convex(points(floor));
      const check = () => g.certifyPair(path, wall, gap, g.placementBudget(1));
      const result = check();
      assert.equal(result.status, expected);
      assert.deepEqual(check(), result);
    }
  }
}
for (const sign of [-1, 1]) {
  assert.equal(g.grid(sign * 1000000), sign * 1000000000);
  for (const x of [1000000.001, 999999.9995, Infinity])
    assert.throws(() => g.grid(sign * x), RangeError);
}
for (const x of [13.999, 14, 14.001]) {
  const atoms = { A: { x: 0, y: 0 }, B: { x, y: 0 } };
  const local = g.localGeometry([0, 't'], { atoms, bonds: [] });
  assert.deepEqual(g.intrinsicIssues(local).map((e) => e.code), x < 14 ? ['TEXT_OVERLAP'] : []);
}
console.log('45 translated clearance boundaries, range and mask controls passed');

function positive(steps, horizontal, ledger = steps) {
  const data = { steps };
  const original = structuredClone(data);
  const svg = render(data, horizontal);
  assert.equal(render(data, horizontal), svg);
  assert.deepEqual(data, original);
  const result = inspect(svg, { name: 'adversarial', horizontal }, ledger);
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.omissions, []);
  assert.equal(result.drawings.length, ledger.reduce((n, step) => n + step.arrows.length, 0));
  return result;
}

const arrow = (from, to) => ({ from, to, curved: true });
const repeat = (key, from, to, n) => ({
  species: { a: key, b: key },
  arrows: Array.from({ length: n }, () => arrow('a.' + from, 'b.' + to))
});

// Pin both the public outcome and the placement work, including early exits.
function reject(step, horizontal, code, index, extensions, visits) {
  const original = structuredClone(step);
  function run() {
    try {
      render({ steps: [step] }, horizontal);
    } catch (e) {
      assert(e instanceof RenderGeometryError);
      assert.equal(e.code, code);
      assert.equal(e.issue.stepIndex, 0);
      assert.equal(e.issue.arrowIndex, index);
      assert.deepEqual(e.attempts.map((a) => a.placement), visits.map((_, i) => i));
      assert.deepEqual(e.attempts.map((a) => a.visits), visits);
      for (const a of e.attempts) {
        assert.equal(a.code, code);
        assert.equal(a.extensions, extensions);
        if (code === 'SEARCH_LIMIT') assert.equal(a.reason, 'EXTENSION_LIMIT');
      }
      return [e.message, e.issues, e.attempts];
    }
    assert.fail('unexpected SVG for ' + code);
  }
  assert.deepEqual(run(), run());
  assert.deepEqual(step, original);
  console.log(horizontal ? 'H' : 'V', code, extensions, visits);
}

for (const horizontal of [false, true]) {
  for (const group of ['OH', 'CN']) {
    for (const halogen of ['F', 'Cl', 'Br', 'I']) {
      const species = { nuc: group + '-', sub: 'CH3-' + halogen };
      const form = { type: 'form', bond: ['C', group] };
      const leave = { type: 'break', bond: ['C', halogen] };
      const edge = 'sub.C-' + halogen;
      const attack = arrow(group === 'CN' ? 'nuc.C' : 'nuc.O', edge);
      const departure = arrow(edge, 'sub.' + halogen);
      for (const transforms of [[form], [leave], [form, leave], [leave, form]]) {
        const input = { species, transforms, arrows: [] };
        const { steps } = compile({ steps: [input] });
        const expected = transforms.map((t) => t === form ? attack : departure);
        const products = transforms.length === 2
          ? { inferred_0: 'CH3-' + group, inferred_1: halogen + '-' }
          : {};
        const ledger = [{ originalSpecies: species, species: { ...species, ...products }, arrows: expected }];
        assert.deepEqual(steps[0].arrows.map(({ from, to }) => arrow(from, to)), expected);
        assert.deepEqual(steps[0].species, ledger[0].species);
        positive(steps, horizontal, ledger);
      }
    }
  }
  console.log(horizontal ? 'H' : 'V', '32 halide transfer cases passed');
  const single = repeat('CH2=CH2', 'Ca-Cb', 'Cb-Ca', 1);
  positive([single], horizontal);
  const shared = repeat('CH2=CH2', 'Ca-Cb', 'Cb-Ca', 2);
  if (horizontal) {
    const svg = render({ steps: [shared] }, true);
    const result = inspect(svg, { name: 'shared', horizontal, upwardSteps: [0] }, [shared]);
    assert.deepEqual(result.issues, []);
    assert.equal(result.drawings.length, 2);
  } else positive([shared], false);
  const crowded = repeat('CH2=CH2', 'Ca-Cb', 'Cb-Ca', 3);
  crowded.arrows[1] = arrow('a.Cb-Ca', 'b.Ca-Cb');
  reject(crowded, horizontal, 'PORT_CAPACITY', 0, 0, [0]);
  reject(repeat('H2O', 'O', 'O', 5), horizontal, 'PORT_CAPACITY', 0, 0, [0]);
  reject(repeat('H2O', 'O', 'O', 4), horizontal, 'SEARCH_LIMIT', null, 2560,
    horizontal ? [13803, 13812, 13663] : [13798, 14186, 14388]);

  const warnings = [];
  const saved = console.warn;
  try {
    console.warn = (w) => warnings.push(w);
    reject(repeat('CH3-CH=CH2', 'Ca-Cc', 'Ca', 1), horizontal,
      'LEGACY_UNDRAWABLE', 0, 0, [horizontal ? 252 : 184]);
  } finally {
    console.warn = saved;
  }
  assert.deepEqual(warnings, Array(2).fill(
    '[mechlang] LEGACY_PAIR step 1 arrow 1 — from "a.Ca-Cc" resolves to [[[0,"a"],"Ca"],[[0,"a"],"Cc"]]'
  ));

  const alias = '<&>"' + 'x'.repeat(60);
  const wide = { species: { [alias]: 'missing', p: 'CH3+', n: 'OH-' }, arrows: [] };
  const three = {
    species: Object.fromEntries(Array.from('abcdef', (key) => [key, 'H2O'])),
    arrows: [arrow('a.O', 'b.O'), arrow('c.O', 'd.O'), arrow('e.O', 'f.O')]
  };
  positive([three, wide, structuredClone(three)], horizontal);
}
console.log('Shared contacts, doubles, resource caps, legacy and packed steps passed');

// Private placements isolate the one-grid span switch and a blocked
// two-unit corridor. Public layout never packs masks this closely.
async function privatePlacement() {
  const dir = mkdtempSync(join(tmpdir(), 'mechlang-m6-'));
  try {
    writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
    for (const file of ['render.js', 'render-geometry.js', 'render-routing.js', 'molecules.js']) {
      const body = readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');
      const suffix = file === 'render.js' ? '\nexport {inventoryStep};\n' : '';
      writeFileSync(join(dir, file), body + suffix);
    }
    return (await import(pathToFileURL(join(dir, 'render.js')).href)).inventoryStep;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const inventory = await privatePlacement();
// The original unturned placements still exhaust the same candidate lists.
for (const [y, visits] of [[100, 736], [124, 688], [148, 696]]) {
  const step = inventory(
    repeat('CH2=CH2', 'Ca-Cb', 'Cb-Ca', 2),
    0,
    new Map([['CH2=CH2', 0]]),
    { a: { x: 0, y: 0 }, b: { x: 0, y } }
  );
  const result = routeStep(step);
  assert.equal(result.issue.code, 'ARROW_CONFLICT');
  assert.equal(result.stats.extensions, 110);
  assert.equal(result.stats.budget.visits, visits);
}
function oxygenPair(x, blockers = {}) {
  const input = repeat('H2O', 'O', 'O', 1);
  for (const name of Object.keys(blockers)) input.species[name] = 'H2O';
  const positions = { a: { x: 0, y: 0 }, b: { x, y: 0 }, ...blockers };
  return inventory(input, 0, new Map([['H2O', 0]]), positions);
}
for (const [scale, span] of [[1, 32800], [0.75, 30000]]) {
  for (const delta of [-1, 0, 1]) {
    const step = oxygenPair((span + delta) / 1000);
    const [intent] = step.binding.intents;
    const source = contacts(intent.source, step)[1];
    const target = contacts(intent.target, step)[3];
    const controls = [source.endpoint, g.point(13400 + delta, 0)];
    const choice = { source, target, controls, scale };
    const result = g.certifyTransfer(step, intent, choice, g.placementBudget(1));
    if (delta < 0) assert.equal(result.reason, 'SHORT_SPAN');
    else assert.equal(result.status, 'clear');
  }
}
const trapped = oxygenPair(180, {
  up: { x: 0, y: -20 },
  down: { x: 0, y: 20 },
  left: { x: -16, y: 0 },
  right: { x: 16, y: 0 }
});
const failure = routeStep(trapped);
assert.equal(failure.ok, false);
assert.equal(failure.issue.code, 'NO_CLEAR_ROUTE');
assert.equal(failure.issue.arrowIndex, 0);
assert.equal(failure.stats.unresolved, 0);
assert.equal(failure.stats.arrows[0].accepted, 0);
assert.equal(failure.stats.extensions, 0);
assert.equal(failure.stats.generated, 65);
assert.equal(failure.stats.budget.visits, 435);
assert.deepEqual(routeStep(trapped), failure);
console.log('Trapped source', failure.stats.generated, 'choices', failure.stats.budget.visits, 'visits');

// Check ordered stroke normals for both directions of a vertical C=O.
for (const sign of [-1, 1]) {
  const local = g.localGeometry([0, 'co'], {
    atoms: { C: { x: 0, y: 0 }, O: { x: 0, y: sign * 40 } },
    bonds: [['C', 'O', 2]]
  });
  assert.deepEqual(g.intrinsicIssues(local), []);
  const placed = g.positionGeometry(local, g.point(-10000, 50000));
  const [edge] = placed.bonds;
  assert.deepEqual(edge.midpoint, g.point(-10000, 50000 + sign * 20000));
  for (const [i, stroke] of edge.strokes.entries()) {
    const x = -10000 + (i ? 3000 : -3000) * sign;
    assert.deepEqual(stroke.p, g.point(x, 50000));
    assert.deepEqual(stroke.q, g.point(x, 50000 + sign * 40000));
  }
}
