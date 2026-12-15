// M4a controls are fixed. M4b exercises search separately below.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import * as g from '../src/render-geometry.js';
import { contacts, routeStep } from '../src/render-routing.js';
import { readSvg } from './rendering/read-svg.js';
import { inspect } from './rendering/inspect.js';
import { markerGeometry } from './rendering/oracle-primitives.js';
import { clearance, curve, shape } from './rendering/oracle-clearance.js';
import {
  ledger,
  drawing,
  arch,
  small,
  sharedLedger,
  shared,
  shortShared,
  fallbackLedger,
  fallbackDrawing,
  fallbackSites,
  doubleExit
} from './rendering/fixtures/math.js';

// Approved private seam. Append private exports to an isolated copy.
async function inspection() {
  const dir = mkdtempSync(join(tmpdir(), 'mechlang-m4b-'));
  try {
    writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
    for (const file of ['render.js', 'render-geometry.js', 'render-routing.js', 'molecules.js']) {
      const bytes = readFileSync(new URL('../src/' + file, import.meta.url));
      const suffix =
        file === 'render.js'
          ? '\nexport {inventoryStep,buildInventory,renderMolecule};\n'
          : file === 'render-routing.js'
            ? '\nexport {forwardSearch,orderedSearch,PREFIX_STOP};\n'
            : '';
      const copy = join(dir, file);
      writeFileSync(copy, Buffer.concat([bytes, Buffer.from(suffix)]));
      assert.deepEqual(readFileSync(copy).subarray(0, bytes.length), bytes);
    }
    return {
      ...await import(pathToFileURL(join(dir, 'render.js')).href),
      ...await import(pathToFileURL(join(dir, 'render-routing.js')).href)
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const {
  inventoryStep: inventory, buildInventory, renderMolecule,
  forwardSearch, orderedSearch, PREFIX_STOP
} = await inspection();
const xy = (x, y) => ({ x, y });
const array = (p) => [p.x, p.y];
const controls = (points) => points.map(([x, y]) => g.point(x, y));
function scene(data, positions) {
  const step = inventory(
    data,
    0,
    new Map(Object.values(data.species).map((key, i) => [key, i])),
    positions
  );
  assert(!step.issues.some((issue) => issue.severity === 'error'));
  return step;
}
function fixed(
  step,
  index,
  from,
  to,
  points,
  scale = 1,
  budget = g.placementBudget(step.binding.intents.length)
) {
  const intent = step.binding.intents[index];
  const source = contacts(intent.source, step)[from],
    target = contacts(intent.target, step)[to];
  assert(source && target);
  return g.certifyTransfer(
    step,
    intent,
    { source, target, controls: controls(points), scale },
    budget
  );
}
const positions = { a: xy(0, 0), b: xy(180, 0) };
const ions = scene(ledger[0], positions);
const sides = contacts(ions.binding.intents[0].source, ions);
assert.deepEqual(
  sides.map((c) => array(c.endpoint)),
  [
    [0, -10600],
    [8600, 0],
    [0, 10600],
    [-8600, 0]
  ]
);
assert.deepEqual(
  sides.map((c) => c.ordinal),
  [0, 1, 2, 3]
);
const twins = scene(
  { ...ledger[0], arrows: [...ledger[0].arrows, ...ledger[0].arrows] },
  positions
);
const firstFace = contacts(twins.binding.intents[0].source, twins)[0];
const secondFaces = contacts(twins.binding.intents[1].source, twins);
assert(!g.compatibleContacts(firstFace, secondFaces[0]));
assert(g.compatibleContacts(firstFace, secondFaces[1]));

const inverse = { n: xy(-200, 0), s: xy(-20, 0) };
const dual = scene(sharedLedger[0], inverse);
const incoming = contacts(dual.binding.intents[0].target, dual);
const departures = contacts(dual.binding.intents[1].source, dual);
assert.deepEqual(
  incoming.map((c) => [c.K.x, c.K.y, c.outward.dy]),
  [
    [-1600, 0, 1],
    [-1600, 0, -1],
    [1600, 0, 1],
    [1600, 0, -1]
  ]
);
assert.deepEqual(
  departures.map((c) => g.compatibleContacts(incoming[0], c)),
  [false, false, false, true]
);
for (const [count, step, where] of [
  [3, sharedLedger[0], inverse],
  [5, ledger[0], positions]
]) {
  const busy = scene({ ...step, arrows: Array(count).fill(step.arrows[0]) }, where);
  assert.deepEqual(contacts(busy.binding.intents[0].target, busy), []);
}
for (const [name, svg, data, origins, options] of [
  ['straight', drawing, ledger, positions, [[1, 3]]],
  ['arch', arch, ledger, positions, [[2, 2]]],
  [
    'shared',
    shared,
    sharedLedger,
    inverse,
    [
      [2, 0],
      [3, 0]
    ]
  ],
  [
    'reduced',
    shortShared,
    sharedLedger,
    inverse,
    [
      [2, 0],
      [3, 0]
    ]
  ],
  ['fallback', fallbackDrawing, fallbackLedger, { x: xy(0, 0), y: xy(180, 0) }, [[1, 3]]]
]) {
  const independent = inspect(
    svg,
    { name: 'literal', horizontal: false, legacy: name === 'fallback' ? fallbackSites : undefined },
    data
  );
  assert.deepEqual(independent.issues, [], name);
  const step = scene(data[0], origins);
  const budget = g.placementBudget(options.length);
  const paths = readSvg(svg).items.filter((p) => p.kind === 'path');
  const routes = paths.map((path, i) => {
    const result = fixed(step, i, ...options[i], path.controls, path.head.scale, budget);
    assert.equal(result.status, 'clear', name + ' ' + result.reason);
    const { head } = result.route;
    assert.deepEqual(head.vertices.map(array), markerGeometry(path).vertices);
    assert.deepEqual(array(head.end), path.end);
    assert.deepEqual([head.refX * 1000, head.refY * 1000], path.head.ref);
    assert.equal(head.markerId, path.head.id);
    assert.equal(head.markerWidth * 1000, path.head.points[2]);
    assert.equal(head.markerHeight * 1000, path.head.points[5]);
    return result.route;
  });
  if (routes.length === 2) {
    assert.equal(g.certifyBetween(routes[0], routes[1], budget).status, 'clear');
    assert.equal(g.certifyBetween(routes[1], routes[1], budget).reason, 'SHARED_CONTACT');
  }
  console.log(
    name,
    'fixed transfers',
    routes.length,
    'pairs',
    budget.pairs,
    'visits',
    budget.visits,
    'depth',
    budget.maxDepth
  );
}

const smallPath = readSvg(small).items.find((p) => p.kind === 'path');
assert.equal(fixed(ions, 0, 2, 2, smallPath.controls, 0.75).reason, 'REDUCED_HEAD');
assert.deepEqual(
  inspect(small, { name: 'literal', horizontal: false }, ledger).issues.map((i) => i.kind),
  ['head scale']
);
for (const [scale, base, end, width] of [
  [1, 11200, 9600, 4000],
  [0.75, 8400, 7200, 3000]
]) {
  const h = g.headAt(xy(0, 0), g.vector(-1, 0), scale);
  assert.deepEqual(h.vertices.map(array), [
    [base, width],
    [0, 0],
    [base, -width]
  ]);
  assert.deepEqual(array(h.end), [end, 0]);
}
assert.throws(() => g.headAt(xy(0, 0), g.vector(1, 1)), /INVALID_AXIS/);
assert.throws(() => g.headAt(xy(0, 0), g.vector(0, 0)), /INVALID_AXIS/);
assert.throws(() => g.headAt(xy(0, 0), g.vector(1, 0), 0.5), /INVALID_SCALE/);
const badEnd = [
  [0, 10600],
  [0, 34600],
  [180000, 21400],
  [180000, 21400]
];
assert.equal(fixed(ions, 0, 2, 2, badEnd).reason, 'TANGENT');
assert.equal(
  fixed(ions, 0, 1, 3, [
    [8601, 0],
    [160600, 0]
  ]).reason,
  'ATTACHMENT'
);
assert.equal(
  fixed(ions, 0, 1, 3, [
    [8600, 0],
    [20600, 0],
    [148600, 0],
    [160600, 0]
  ]).reason,
  'STRAIGHT_CUBIC'
);
const raised = scene(ledger[0], { a: xy(0, 0), b: xy(180, 40) });
assert.equal(
  fixed(raised, 0, 2, 2, [
    [0, 10600],
    [0, 22600],
    [180000, 73400],
    [180000, 61400]
  ]).reason,
  'NECK_DIRECTION'
);
// The start lies just one unit from the left corner of its own base.
const hooked = scene(ledger[0], { a: xy(0, 0), b: xy(5, -10.8) });
const hook = fixed(hooked, 0, 2, 2, [
  [0, 10600],
  [0, 22600],
  [5000, 22600],
  [5000, 10600]
]);
assert.equal(hook.part, 'pre-neck');
assert.equal(hook.status, 'violation');

const water = { species: { a: 'H2O', b: 'H2O' }, arrows: ledger[0].arrows };
for (const [x, base, expected] of [
  [32.8, 13400, 'clear'],
  [32.799, 13399, 'violation']
]) {
  const step = scene(water, { a: xy(0, 0), b: xy(x, 0) });
  assert.equal(
    fixed(step, 0, 1, 3, [
      [8600, 0],
      [base, 0]
    ]).status,
    expected
  );
}
for (const [x, expected] of [
  [49.999, 'clear'],
  [50, 'violation']
]) {
  const step = scene(water, { a: xy(0, 0), b: xy(x, 0) });
  assert.equal(
    fixed(
      step,
      0,
      1,
      3,
      [
        [8600, 0],
        [Math.round(1000 * x) - 16600, 0]
      ],
      0.75
    ).status,
    expected
  );
}
const repeated = scene({ ...water, arrows: [{ from: 'a.O-O', to: 'b.O' }] }, positions);
const legacy = contacts(repeated.binding.intents[0].source, repeated);
assert.deepEqual(
  legacy.map((c) => array(c.endpoint)),
  Array(4).fill([0, 0])
);
assert.equal(
  fixed(repeated, 0, 1, 3, [
    [0, 0],
    [160600, 0]
  ]).reason,
  'DISTANCE'
);
const same = scene({ ...water, arrows: [{ from: 'a.O', to: 'a.O' }] }, positions);
assert.equal(
  fixed(same, 0, 1, 3, [
    [8600, 0],
    [-19400, 0]
  ]).reason,
  'COINCIDENT'
);

// Strict t=1/8 clearance on the approach-side line, independently of
// the other stroke. The oracle checks the entire nonexempt line segment.
const double = { species: { x: 'CH2=O', y: 'H2O' }, arrows: [{ from: 'x.O-C', to: 'y.O' }] };
for (const [y, base, expected] of doubleExit) {
  const step = scene(double, { x: xy(-20, 0), y: xy(0, y) });
  const starts = contacts(step.binding.intents[0].source, step);
  assert.deepEqual(
    starts.map((c) => [c.endpoint.x, c.endpoint.y, c.direction.dy]),
    [
      [0, 0, 1],
      [0, 0, -1]
    ]
  );
  const result = fixed(step, 0, 0, 0, [
    [0, 0],
    [0, base]
  ]);
  assert.equal(result.status, expected);
  const line = shape([
    [-160000, 24000],
    [160000, 24000]
  ]);
  assert.equal(
    clearance(
      curve([
        [0, base],
        [0, 8 * base]
      ]),
      line,
      8 * 2350
    ).status,
    expected
  );
  if (expected === 'violation') assert.deepEqual(result.owner, [[[0, 'x'], 0], 0]);
  console.log('double exit', base, result.status, 'visits', result.visits);
}
const arrival = scene(
  { ...double, arrows: [{ from: 'y.O', to: 'x.C-O' }] },
  { x: xy(-20, 0), y: xy(0, -80) }
);
assert.equal(
  fixed(arrival, 0, 2, 1, [
    [0, -69400],
    [0, -11200]
  ]).status,
  'clear'
);
const departed = scene(double, { x: xy(-20, 0), y: xy(100, -80) });
assert.equal(
  fixed(departed, 0, 0, 2, [
    [0, 0],
    [0, 12000],
    [100000, -46600],
    [100000, -58600]
  ]).reason,
  'DEPARTURE'
);
const blocked = scene(
  { ...water, species: { ...water.species, wall: 'H2O' } },
  { ...positions, wall: xy(80, 0) }
);
const hit = fixed(blocked, 0, 1, 3, [
  [8600, 0],
  [160600, 0]
]);
assert.equal(hit.status, 'violation');
assert.deepEqual(hit.owner, [[[0, 'wall'], 'O'], 'label']);
const cross = scene(
  {
    species: { ...water.species, c: 'H2O', d: 'H2O' },
    arrows: [...water.arrows, { from: 'c.O', to: 'd.O' }]
  },
  { ...positions, c: xy(90, -90), d: xy(90, 90) }
);
const horizontal = fixed(cross, 0, 1, 3, [
  [8600, 0],
  [160600, 0]
]);
const vertical = fixed(cross, 1, 2, 0, [
  [90000, -79400],
  [90000, 68600]
]);
assert.equal(horizontal.status, 'clear');
assert.equal(vertical.status, 'clear');
assert.deepEqual(g.certifyBetween(horizontal.route, vertical.route, g.placementBudget(2)), {
  status: 'violation',
  reason: 'DISTANCE',
  visits: 1,
  part: 'shaft/shaft'
});
console.log('Contact, scale, neck, span, crossing and obstruction checks passed');

// Synthetic oblique and very short templates exercise cases absent from
// the axis-aligned registry. Keep M3 ownership and stroke identities.
function customBond(x, y, count) {
  const step = scene(
    { ...double, arrows: Array(count).fill(double.arrows[0]) },
    { x: xy(-20, 0), y: xy(0, 90) }
  );
  const occurrence = step.byAlias.get('x');
  const local = g.localGeometry(occurrence.id, {
    atoms: { C: xy(-x, -y), O: xy(x, y) },
    bonds: [['C', 'O', 2]]
  });
  assert.deepEqual(g.intrinsicIssues(local), []);
  const placed = g.positionGeometry(local, xy(0, 0));
  const edge = placed.bonds[0];
  occurrence.positioned = placed;
  occurrence.local = local;
  occurrence.byAtom = new Map(placed.atoms.map((a) => [a.id[1], a]));
  occurrence.edges = new Map([
    [edge.a, new Map([[edge.b, edge]])],
    [edge.b, new Map([[edge.a, edge]])]
  ]);
  step.occupied = step.occurrences.flatMap((o) => o.positioned.occupied);
  const binding = step.binding;
  const old = binding.intents[0].source.effectiveId;
  binding.incidence.set(edge.id, binding.incidence.get(old));
  binding.incidence.delete(old);
  for (const { source } of binding.intents)
    Object.assign(source, { edge, effectiveId: edge.id, nominal: edge.midpoint });
  return step;
}
const oblique = customBond(20, 20, 2);
const obliqueChoices = contacts(oblique.binding.intents[0].source, oblique);
// 1600/sqrt(2) = 1131.3708... . Positive normal is down on a tie.
assert.deepEqual(
  obliqueChoices.map((c) => [c.K.x, c.K.y, c.outward.dy]),
  [
    [-1131, -1131, 1],
    [-1131, -1131, -1],
    [1131, 1131, 1],
    [1131, 1131, -1]
  ]
);
assert.deepEqual(
  obliqueChoices[0].site.edge.strokes.map((s) => array(s.p)),
  [
    [-22121, -17879],
    [-17879, -22121]
  ]
);
const hidden = customBond(8, 0, 2);
assert.deepEqual(contacts(hidden.binding.intents[0].source, hidden), []);
// Unique oblique contact. A head along the vertical axis extends
// outside the +/-4.8 strip, despite the correctly located tip.
const angle = customBond(20, 20, 1);
const transfer = angle.binding.intents[0];
const reverseSite = (s, end) => ({ ...s, selector: { ...s.selector, end } });
const reversed = {
  id: transfer.id,
  source: reverseSite(transfer.target, 'from'),
  target: reverseSite(transfer.source, 'to')
};
angle.binding.intents = [reversed];
for (const site of [reversed.source, reversed.target])
  angle.binding.incidence.set(site.effectiveId, [site.selector]);
const wide = fixed(angle, 0, 0, 0, [
  [0, 79400],
  [0, 11200]
]);
assert.equal(wide.reason, 'HEAD_STRIP');
assert.equal(wide.part, 'head');

// Named stroke only. The shaft cannot pass back through its source after
// the exempt prefix, even with a valid outward tangent at both ends.
const reentry = scene(double, { x: xy(-20, 0), y: xy(10, -40) });
const back = fixed(reentry, 0, 0, 2, [
  [0, 0],
  [0, 24000],
  [10000, 5400],
  [10000, -18600]
]);
assert.equal(back.status, 'violation');
assert.equal(back.part, 'main');
assert.deepEqual(back.owner, [[[0, 'x'], 0], 0]);
// Same start as the exit fixture, but at t=1/16 the center has
// traveled 5.615... along the edge. It is still within the paint gap.
const escape = scene(double, { x: xy(-20, 0), y: xy(500, -21.4) });
const outside = fixed(escape, 0, 0, 2, [
  [0, 0],
  [0, 24000],
  [500000, 24000],
  [500000, 0]
]);
assert.equal(outside.reason, 'DISTANCE');
assert.deepEqual(outside.owner, [[[0, 'x'], 0], 0]);
assert.equal(outside.visits, 4); // two neck visits, root and prefix

// A genuine free midpoint can be used without acquiring any edge.
const free = scene(
  { species: { a: 'CH3COCH3', b: 'H2O' }, arrows: [{ from: 'a.Ca-O', to: 'b.O' }] },
  { a: xy(0, 0), b: xy(-80, -17.5) }
);
const unmasked = fixed(free, 0, 3, 1, [
  [20000, -17500],
  [-60600, -17500]
]);
assert.equal(unmasked.status, 'clear');
assert.equal(unmasked.route.source.site.kind, 'legacyPoint');
assert.equal(unmasked.route.source.axis, undefined);

const shortBudget = g.placementBudget(1);
shortBudget.visits = shortBudget.limit - 1;
const interrupted = fixed(
  ions,
  0,
  2,
  2,
  [
    [0, 10600],
    [0, 34600],
    [180000, 45400],
    [180000, 21400]
  ],
  1,
  shortBudget
);
assert.equal(interrupted.status, 'unresolved');
assert.equal(interrupted.reason, 'PLACEMENT_LIMIT');
assert.equal(interrupted.part, 'pre-neck');
assert.equal(interrupted.visits, 1);
assert(!interrupted.route);
console.log('Quantized and hidden ports, restricted strip, reentry and exhaustion checked');

// Private serialization for M4b. Consume the real compiled mechanism and
// pinned layout. No serializer or test switch is added to production.
import { parseMechlang } from '../src/parse.js';
import { compile } from '../src/compile.js';
import { render } from '../src/render.js';
import { cases, canonical, warnings } from './rendering/fixtures/canonical.js';

const coord = (p) => p.x / 1000 + ' ' + p.y / 1000;
function pathElement(route) {
  const { controls, head } = route;
  const command = controls.length === 2 ? 'L' : 'C';
  const d = [
    'M',
    coord(controls[0]),
    command,
    ...controls.slice(1).map(coord),
    'L',
    coord(head.end)
  ].join(' ');
  return (
    '<path d="' +
    d +
    '" stroke="black" fill="none" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" marker-end="url(#' +
    head.markerId +
    ')"/>'
  );
}
function markerElement(h) {
  return (
    '<marker id="' +
    h.markerId +
    '" markerWidth="' +
    h.markerWidth +
    '" markerHeight="' +
    h.markerHeight +
    '" refX="' +
    h.refX +
    '" refY="' +
    h.refY +
    '" orient="auto" markerUnits="strokeWidth">' +
    '<polygon points="0 0, ' +
    h.markerWidth +
    ' ' +
    h.refY +
    ', 0 ' +
    h.markerHeight +
    '" fill="black"/></marker>'
  );
}

// Only the private preview's viewport changes. Preserve every origin.
function previewBox(steps, results) {
  const boxes = steps.map((step) => step.envelope);
  function include(p, pad = 0, den = 1n) {
    const x = Number(p.x) / Number(den),
      y = Number(p.y) / Number(den);
    boxes.push(
      g.box(Math.floor(x - pad), Math.floor(y - pad), Math.ceil(x + pad), Math.ceil(y + pad))
    );
  }
  for (const { routes } of results)
    for (const route of routes) {
      for (const piece of route.shaft) {
        let cells = [piece];
        if (piece.kind === 'cubic')
          for (let d = 0; d < 3; d++) cells = cells.flatMap((c) => g.subdivide(c));
        for (const c of cells) for (const p of c.points) include(p, 800, c.den);
      }
      for (const vertex of route.head.vertices) include(vertex);
    }
  const bounds = g.union(boxes);
  if (!bounds) return '0 0 160 160';
  const x = Math.floor(bounds.left / 1000) - 80,
    y = Math.floor(bounds.top / 1000) - 80;
  return [
    x,
    y,
    Math.ceil(bounds.right / 1000) + 80 - x,
    Math.ceil(bounds.bottom / 1000) + 80 - y
  ].join(' ');
}

function preview(data, steps, results) {
  const markers = new Map(),
    body = [];
  for (const [i, step] of steps.entries()) {
    for (const occurrence of step.occurrences) {
      body.push(renderMolecule(occurrence.positioned, g.vector(0, 0)));
    }
    for (const route of results[i].routes) {
      markers.set(route.head.scale, route.head);
      body.push(pathElement(route));
    }
  }
  const defs = [1, 0.75].filter((s) => markers.has(s)).map((s) => markerElement(markers.get(s)));
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + previewBox(steps, results) + '">',
    '<defs>',
    ...defs,
    '</defs>',
    ...body,
    '</svg>',
    ''
  ].join('\n');
}

function compiled(name) {
  const messages = [],
    saved = console.warn;
  try {
    console.warn = (...args) => messages.push(args.join(' '));
    const input = readFileSync(new URL('../examples/' + name + '.mech', import.meta.url), 'utf8');
    const mechanism = compile(parseMechlang(input));
    assert.deepEqual(mechanism.steps, canonical[name]);
    assert.deepEqual(messages, warnings[name] ?? []);
    return mechanism;
  } finally {
    console.warn = saved;
  }
}

export function routedExample(test) {
  const { file, name, horizontal } = test;
  const data = compiled(name);
  const scene = buildInventory(data, horizontal);
  assert(scene.ok, file);
  const results = scene.steps.map((step) => {
    const result = routeStep(step);
    assert(result.ok, file + ' ' + JSON.stringify(result.issue));
    assert.deepEqual(result.skips, []);
    assert.deepEqual(
      result.routes.map((route) => route.id),
      data.steps[step.stepIndex].arrows.map((_, i) => [step.stepIndex, i])
    );
    assert.deepEqual(routeStep(step), result, 'non-deterministic search ' + file);
    return result;
  });
  const svg = preview(data, scene.steps, results);
  const check = inspect(svg, test);
  assert.deepEqual(
    readSvg(render(data, horizontal)),
    readSvg(svg),
    'public and private scene ' + file
  );
  assert.deepEqual(check.issues, [], file);
  assert.deepEqual(check.witnesses, [], file);
  assert.deepEqual(check.omissions, [], file);
  const moleculeItems = (s) => readSvg(s).items.filter((item) => item.kind !== 'path');
  assert.deepEqual(
    moleculeItems(svg),
    moleculeItems(render(data, horizontal)),
    'fixed molecular paint ' + file
  );
  assert.deepEqual(data.steps, canonical[name]);
  const routes = results.flatMap((r) => r.routes);
  assert.equal(routes.length, check.drawings.length);
  const arrows = check.drawings.map((a, i) => {
    const route = routes[i];
    const { source, target } = route.intent;
    assert.deepEqual([source.selector.raw, target.selector.raw], [a.from, a.to]);
    assert.deepEqual(a.controls, route.controls.map(array));
    assert.deepEqual(a.end, array(route.head.end));
    assert.deepEqual(a.vertices, route.head.vertices.map(array));
    assert.equal(a.head.old, false);
    return {
      id: a.id,
      from: a.from,
      to: a.to,
      source: a.source.id,
      target: a.target.id,
      controls: a.controls,
      end: a.end,
      vertices: a.vertices,
      scale: a.head.scale
    };
  });
  return {
    file,
    svg,
    oracle: {
      issues: check.issues,
      witnesses: check.witnesses,
      omissions: check.omissions,
      arrows,
      viewport: check.viewport
    },
    stats: results.map((r) => r.stats)
  };
}
export const reports = cases.map(routedExample);
for (const { file, oracle, stats } of reports)
  console.log(
    'Certified',
    file,
    'arrows',
    oracle.arrows.length,
    'visits',
    stats.reduce((sum, s) => sum + s.budget.visits, 0)
  );
assert.equal(reports.length, 18);
assert.equal(reports.flatMap((r) => r.oracle.arrows).length, 24);

// Adversarial placements are independent of public layout. For each
// successful search recheck every selected transfer and pair from scratch.
function checked(step) {
  const result = routeStep(step);
  assert(result.ok, JSON.stringify(result.issue));
  const budget = g.placementBudget(result.routes.length);
  for (const [i, r] of result.routes.entries()) {
    const choice = {
      source: r.source,
      target: r.target,
      controls: r.controls,
      scale: r.head.scale
    };
    assert.equal(g.certifyTransfer(step, step.binding.intents[i], choice, budget).status, 'clear');
    for (const previous of result.routes.slice(0, i))
      assert.equal(g.certifyBetween(previous, r, budget).status, 'clear');
  }
  assert.equal(
    result.stats.budget.visits,
    result.stats.arrows.reduce((v, row) => v + row.visits, result.stats.assignment.visits)
  );
  return result;
}
function rejected(step, code) {
  const r = routeStep(step);
  assert(!r.ok);
  assert.equal(r.issue.code, code);
  assert(!('routes' in r) && !('selected' in r.stats));
  return r;
}
function summarize({ stats, issue }) {
  return { stats, issue };
}

// 16 face pairs, exactly one straight choice per scale. The threshold
// tests also distinguish the nested enumeration ordinal from sorted rank.
for (const [span, count, ordinal] of [
  [47.999, 66, 14],
  [48, 98, 21],
  [49.999, 98, 21],
  [50, 49, 21],
  [83.999, 49, 21],
  [84, 65, 28]
]) {
  const result = checked(scene(water, { a: xy(0, 0), b: xy(span, 0) }));
  const row = result.stats.arrows[0];
  assert.equal(row.generated, count);
  assert.equal(row.lines, span < 50 ? 2 : 1);
  assert.equal(row.full, span < 50 ? count / 2 : count);
  assert.deepEqual(result.routes[0].score, [0, Math.round(span * 1000) - 16800, 0, 1, 3, ordinal]);
}
// An unrestricted full arch outranks a shorter reduced line. Symmetric
// arches tie in length, so the first face wins.
const gap32 = { a: xy(0, 0), b: xy(32, 0) };
assert.deepEqual(checked(scene(water, gap32)).routes[0].score, [0, 78000, 12000, 0, 0, 0]);
const reducedOnly = checked(
  scene(
    { ...water, species: { ...water.species, c: 'H2O', d: 'H2O' } },
    { ...gap32, c: xy(16, -36), d: xy(16, 36) }
  )
);
assert.deepEqual(reducedOnly.routes[0].score, [1, 15200, 0, 1, 3, 47]);
assert.deepEqual(array(reducedOnly.routes[0].head.end), [16600, 0]);

const transferPair = {
  species: { a: 'CH2=CH2', b: 'CH2=O' },
  arrows: [{ from: 'a.Ca-Cb', to: 'b.C-O' }]
};
const twoEdges = scene(transferPair, { a: xy(0, 0), b: xy(0, 100) });
const doubleRoute = checked(twoEdges);
assert.deepEqual(doubleRoute.routes[0].score, [0, 100000, 0, 0, 1, 4]);
const doubleSvg = preview({ steps: [transferPair] }, [twoEdges], [doubleRoute]);
const doubleOracle = inspect(doubleSvg, { name: 'two-edges', horizontal: true }, [transferPair]);
assert.deepEqual(doubleOracle.issues, []);
assert.equal(doubleOracle.drawings.length, 1);
const noExit = rejected(scene(transferPair, { a: xy(0, 0), b: xy(0, 40) }), 'NO_CLEAR_ROUTE');
assert.equal(noExit.stats.extensions, 0);
assert.equal(noExit.stats.unresolved, 0);
const congested = scene(
  { ...double, arrows: Array(3).fill(double.arrows[0]) },
  { x: xy(0, 0), y: xy(0, 100) }
);
const capacity = rejected(congested, 'PORT_CAPACITY');
assert.equal(capacity.stats.generated, 0);
assert.equal(capacity.issue.endpoint, 'from');
assert.equal(rejected(same, 'COINCIDENT').stats.budget.visits, 0);
assert.equal(rejected(repeated, 'LEGACY_UNDRAWABLE').issue.rawFrom, 'a.O-O');
assert.equal(checked(free).routes[0].source.site.kind, 'legacyPoint');
const omission = checked(
  scene({ ...water, arrows: [{ from: 'absent', to: 'b.O' }, ...water.arrows] }, positions)
);
assert.deepEqual(
  omission.routes.map((r) => r.id),
  [[0, 1]]
);
assert.equal(omission.skips[0].code, 'MISSING_ALIAS');

// Straight paths cross. Exhausting every second list must advance the
// first arrow. The first successful choice goes above the vertical pair.
const detour = checked(
  scene(
    {
      species: { ...water.species, c: 'H2O', d: 'H2O' },
      arrows: [...water.arrows, { from: 'c.O', to: 'd.O' }]
    },
    { ...positions, c: xy(90, -30), d: xy(90, 30) }
  )
);
assert.deepEqual(
  detour.stats.selected.map((s) => s.rank),
  [11, 0]
);
assert.equal(detour.stats.backtracks, 11);
assert.equal(detour.stats.extensions, 11 * 22 + 2);
assert.deepEqual(detour.routes[0].score, [0, 298000, 48000, 0, 0, 2]);
const impossible = rejected(cross, 'ARROW_CONFLICT');
assert.equal(impossible.stats.unresolved, 0);
assert.equal(impossible.stats.assignment.pairChecks, 29 * 31);
assert.equal(impossible.stats.extensions, 29 + 29 * 31);

const three = checked(scene({ ...water, arrows: Array(3).fill(water.arrows[0]) }, positions));
assert.equal(new Set(three.routes.map((r) => r.source.side)).size, 3);
assert.equal(new Set(three.routes.map((r) => r.target.side)).size, 3);
const extensionCap = rejected(
  scene({ ...water, arrows: Array(4).fill(water.arrows[0]) }, positions),
  'SEARCH_LIMIT'
);
assert.equal(extensionCap.stats.limit, 'EXTENSION_LIMIT');
assert.equal(extensionCap.stats.extensions, 2560);
assert(!extensionCap.stats.budget.exhausted);

// Exhaust the actual one-arrow visit allowance using distinct distant
// masks. A previously accepted local choice must never leak as a route.
function exhaustVisits() {
  const species = { ...water.species },
    origins = { ...positions };
  for (let i = 0; i < 3400; i++) {
    species['far' + i] = 'H2O';
    origins['far' + i] = xy(i * 180, 400);
  }
  return rejected(scene({ ...water, species }, origins), 'SEARCH_LIMIT');
}
const visitCap = exhaustVisits();
assert.equal(visitCap.stats.limit, 'PLACEMENT_LIMIT');
assert.equal(visitCap.stats.budget.visits, 300000);
assert(visitCap.stats.arrows[0].accepted > 0);
assert.equal(visitCap.stats.extensions, 0);
export const challenges = Object.fromEntries(
  Object.entries({
    reducedOnly,
    doubleRoute,
    noExit,
    capacity,
    detour,
    impossible,
    three,
    extensionCap,
    visitCap
  }).map(([k, r]) => [k, summarize(r)])
);
for (const [key, { stats, issue }] of Object.entries(challenges))
  console.log(
    key,
    issue?.code ?? 'clear',
    stats.limit ?? '-',
    'generated',
    stats.generated,
    'extensions',
    stats.extensions,
    'pops',
    stats.backtracks,
    'visits',
    stats.budget.visits
  );

// Independent finite-relation checks. Three two-valued variables give
// 12 pair bits. Compare all 4096 relations with direct tuple enumeration.
{
  const lists = Object.freeze([0, 1, 2].map((i) =>
    Object.freeze([0, 1].map((rank) =>
      Object.freeze({ id: [0, i], rank, score: [0, 0, 0, 0, 0, rank] })
    ))
  ));
  const counters = (extensionLimit = 1920) => ({
    extensions: 0, probes: 0, backtracks: 0, unresolved: 0, limit: null,
    extensionLimit, countsByReason: {}, assignment: { pairChecks: 0, firstBlockers: {} }
  });
  const pass = { status: 'clear' };
  const reject = { status: 'violation', reason: 'DISTANCE' };
  const unknown = { status: 'unresolved', reason: 'DEPTH_LIMIT' };
  let restored = false;
  for (let mask = 0; mask < 4096; mask++) {
    const stats = counters();
    const pair = (a, b) => {
      assert(a.id[1] < b.id[1]);
      const offset = 4 * (a.id[1] + b.id[1] - 1);
      return mask & (1 << (offset + 2 * a.rank + b.rank)) ? pass : reject;
    };
    const result = forwardSearch(lists, {}, stats, pair);
    let exists = false;
    for (const a of lists[0])
      for (const b of lists[1])
        for (const c of lists[2])
          if ((mask & (1 << (2 * a.rank + b.rank))) &&
              (mask & (16 << (2 * a.rank + c.rank))) &&
              (mask & (256 << (2 * b.rank + c.rank)))) exists = true;
    assert.equal(Boolean(result), exists);
    if (result) {
      const [a, b, c] = result;
      assert.deepEqual(result.map((r) => r.id[1]), [0, 1, 2]);
      assert([pair(a, b), pair(a, c), pair(b, c)].every((r) => r === pass));
      if (stats.backtracks && a.rank === 1) restored = true;
    }
    assert.equal(stats.limit, null);
  }
  assert(restored);
  const seen = [];
  const small = [lists[0], lists[1].slice(0, 1), lists[2]];
  const stable = forwardSearch(small, {}, counters(), (a, b) => {
    seen.push([a.id[1], b.id[1]]);
    return pass;
  });
  assert.deepEqual(seen, [[0, 1], [0, 1], [1, 2], [1, 2], [0, 2], [0, 2]]);
  assert.deepEqual(stable.map((r) => r.rank), [0, 0, 0]);
  const two = lists.slice(0, 2);
  const exact = counters(4);
  assert(forwardSearch(two, {}, exact, () => pass));
  assert.equal(exact.extensions + exact.probes, 4);
  for (const cap of [1, 2, 3]) {
    const stats = counters(cap);
    assert.equal(forwardSearch(two, {}, stats, () => pass), null);
    assert.equal(stats.limit, 'EXTENSION_LIMIT');
    assert.equal(stats.extensions + stats.probes, cap);
  }
  const uncertain = counters();
  assert.equal(forwardSearch(two, {}, uncertain, () => unknown), null);
  assert.equal(uncertain.unresolved, 4);
  assert.equal(uncertain.limit, null);
  const interrupted = counters();
  const budget = { exhausted: false };
  assert.equal(forwardSearch(two, budget, interrupted, () => {
    budget.exhausted = true;
    return { status: 'unresolved', reason: 'PLACEMENT_LIMIT' };
  }), null);
  assert.equal(interrupted.probes, 1);
  assert.equal(interrupted.unresolved, 1);
  const prefix = counters();
  assert.equal(orderedSearch(two, {}, prefix, 0), PREFIX_STOP);
  assert.equal(prefix.limit, null);
  assert.equal(orderedSearch([[]], {}, prefix, 0), null);
  console.log('4096 binary relations, restoration, MRV ties, limits and interruption passed');
}
