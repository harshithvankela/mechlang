import assert from 'node:assert/strict';
import { canonical, templates, aliases, own } from './fixtures/canonical.js';
import { readSvg } from './read-svg.js';
import {
  add,
  sub,
  mul,
  dot,
  equal,
  corners,
  bounds,
  union,
  inflate,
  contains,
  inside,
  markerGeometry,
  curveBounds,
  derivative,
  power,
  positive
} from './oracle-primitives.js';
import { shape, curve, clearance, interior } from './oracle-clearance.js';

const dirs = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1]
];
const unit = (v) => dirs.find((n) => dot(v, n) > 0n && (v[0] === 0 || v[1] === 0));
const halfway = (a, b) => mul(add(a, b), 0.5);
const size = (a, b) => dot(sub(a, b), sub(a, b));
const signBox = ([x, y], text) => [x, y - 11000, x + 11000 * [...text].length, y + 3000];
const separated = (a, b, gap) =>
  a[2] + gap <= b[0] || b[2] + gap <= a[0] || a[3] + gap <= b[1] || b[3] + gap <= a[1];

// Literal expectations for the mixed-transfer fixture only. Never infer
// orientation from the observed SVG or change the canonical template table.
function mixedTemplate(horizontal) {
  const offsets = horizontal
    ? [[0, 0], [0, -40], [0, -80]]
    : [[0, 0], [-40, 0], [-80, 0]];
  return {
    atoms: offsets.map(([x, y], i) => ({ id: ['Ca', 'Cb', 'Cc'][i], label: 'C', x, y })),
    bonds: [['Ca', 'Cb', 1], ['Cb', 'Cc', 2]],
    sign: ''
  };
}

function occurrence(alias, key, take, sites, labels, lines, oriented) {
  const model = oriented ?? own(templates, key);
  const boxes = [];
  function label(id, box, point) {
    labels.push({ id, box });
    boxes.push(box);
    if (point) {
      assert(!sites.has(id), 'ambiguous site ID');
      sites.set(id, { alias, kind: model ? 'atom' : 'fallback', id, box, point });
    }
  }
  if (!model) {
    const text = take('text');
    assert.equal(text.literal, '[' + alias + '?]');
    assert.equal(text.font, 13);
    const [x, y] = text.at;
    label(
      alias,
      [x - 3250, y - 13000, x + 13000 * [...text.literal].length + 3250, y + 3250],
      text.at
    );
    return { origin: text.at, box: boxes[0] };
  }
  const strokes = model.bonds.map(([, , order]) =>
    Array.from({ length: order }, () => take('line').points)
  );
  let origin;
  for (const atom of model.atoms) {
    const { box } = take('rect'),
      text = take('text');
    assert.equal(text.literal, atom.label, 'atom label');
    assert.equal(text.font, 14);
    const offset = [atom.x * 1000, atom.y * 1000];
    origin ??= sub(text.at, offset);
    assert.deepEqual(text.at, add(origin, offset), 'atom offset');
    const [x, y] = text.at,
      w = atom.label.length === 1 ? 7000 : 4500 * atom.label.length;
    assert.deepEqual(box, [x - w, y - 9000, x + w, y + 9000], 'mask');
    label(alias + '.' + atom.id, box, text.at);
  }
  if (model.sign) {
    const charge = take('text');
    assert.equal(charge.literal, model.sign, 'charge');
    assert.equal(charge.font, 11);
    assert.deepEqual(
      charge.at,
      add(sites.get(alias + '.' + model.atoms[0].id).point, [10000, -12000]),
      'sign origin'
    );
    label(alias + '#charge', signBox(charge.at, model.sign));
  }
  model.bonds.forEach(([a, b, order], j) => {
    const p = sites.get(alias + '.' + a).point,
      q = sites.get(alias + '.' + b).point;
    const id = alias + '.' + a + '-' + b;
    const axis = unit(sub(q, p));
    assert(axis, 'fixture requires a nonzero cardinal bond');
    assert(!sites.has(id) && !sites.has(alias + '.' + b + '-' + a), 'ambiguous bond ID');
    const site = { alias, kind: 'bond', id, point: halfway(p, q), axis };
    sites.set(id, site);
    sites.set(alias + '.' + b + '-' + a, site);
    strokes[j].forEach((points, i) => {
      const n = [-axis[1], axis[0]];
      const shift = mul(n, order === 1 ? 0 : i === 0 ? 3000 : -3000);
      const expected = [p, q].map((v) => add(v, shift));
      assert.deepEqual(points, expected, 'bond strokes ' + id);
      boxes.push(inflate(bounds(points), 750));
      lines.push({ site, points });
    });
  });
  return { origin, box: union(boxes) };
}

// Historical witnesses use actual output coordinates bound to literal IDs.
function characterize(a, labels, record) {
  const { source, target, controls, end, head, tip, u } = a;
  if (source.axis && !equal(source.point, controls[0])) {
    const toward = sub(target.point, tip);
    record('RI-01', source.id + '>' + target.id, {
      startMiss: Math.hypot(...sub(controls[0], source.point)) / 1000,
      centerMiss: Math.hypot(...toward) / 1000,
      boxMiss:
        target.box &&
        Math.hypot(...tip.map((x, i) => Math.max(0, target.box[i] - x, x - target.box[i + 2]))) /
          1000,
      toward: (toward[0] * u[0] + toward[1] * u[1]) / 1000
    });
  }
  // The verified historical reference lies strictly inside the triangle.
  // If the reference is inside the mask, an open ball lies in both.
  if (head.old && target.box && inside(end, target.box))
    record('RI-02', target.id, { interior: end });
  if (source.box && inside(controls[0], source.box))
    record('RI-04', source.id, { origin: controls[0] });
  for (const l of labels) {
    if (l.id === source.id || l.id === target.id || l.id.endsWith('#charge')) continue;
    const hit = interior(controls, l.box);
    assert.notEqual(hit.status, 'unresolved', 'uncertified historical incidence');
    if (hit.status === 'violation') record('RI-03', l.id, hit);
  }
}

function contact(site, p, v, tail, uses, fail) {
  const outward = tail ? v : mul(v, -1);
  const ports = uses.get(site.id);
  const code = tail ? 'source attachment' : 'target attachment';
  if (site.kind === 'legacyPoint') {
    if (!equal(site.point, p) || ports.count !== 1) fail(code, site.id);
  } else if (site.axis) {
    const offset = sub(p, site.point);
    const signed = dot(offset, site.axis);
    if (
      ports.count === 1
        ? !equal(p, site.point)
        : ports.count !== 2 || size(p, site.point) !== 2560000n || signed ** 2n !== 2560000n
    )
      fail(code, site.id);
    if (dot(outward, site.axis) !== 0n) fail('bond incidence', site.id);
    if (ports.used.some((old) => equal(old.p, p) || equal(old.outward, outward)))
      fail('shared port', site.id);
  } else {
    const [l, t, r, b] = site.box;
    const face = [
      outward[0] === 0 ? (l + r) / 2 : outward[0] > 0 ? r : l,
      outward[1] === 0 ? (t + b) / 2 : outward[1] > 0 ? b : t
    ];
    if (!equal(p, add(face, mul(outward, tail ? 1600 : 1200)))) fail(code, site.id);
    if (ports.used.some((old) => equal(old.outward, outward))) fail('shared face', site.id);
  }
  ports.used.push({ p, outward });
}

// Strict verification observes paths only. No replica of the route search.
function certify(a, labels, lines, uses, prior, fail) {
  const { controls: c, end, source, target, vertices, tip, head } = a;
  const S = c[0],
    B = c.at(-1);
  const v = unit(sub(c[1], S)),
    u = unit(sub(end, B));
  if (!v || !u || !unit(sub(B, c.at(-2))) || !equal(unit(sub(B, c.at(-2))), u)) {
    fail('invalid tangent');
    return;
  }
  contact(source, S, v, true, uses, fail);
  contact(target, tip, u, false, uses, fail);
  if (!equal(sub(end, B), mul(u, 1600 * head.scale))) fail('stub length');
  if (head.scale !== 1 && size(source.point, target.point) >= 50000n ** 2n) fail('head scale');
  if (size(S, B) < 4800n ** 2n || size(S, tip) < 4800n ** 2n) fail('exposed length');
  if (equal(source.point, target.point)) fail('coincident');
  const shaft = [curve(c), curve([B, end])],
    triangle = shape(vertices);
  const check = (x, y, gap, kind, owner, options) => {
    const proof = clearance(x, y, gap, options);
    if (proof.status !== 'clear') fail(kind, owner, proof);
  };
  if (c.length === 4) {
    const dirs8 = [...dirs, [1, 1], [1, -1], [-1, 1], [-1, -1]];
    if (
      !dirs8.some(
        (n) =>
          dot(sub(B, S), n) > 0n &&
          dot(u, n) >= 0n &&
          c.slice(1).every((p, i) => dot(sub(p, c[i]), n) >= 0n)
      )
    )
      fail('fold');
    const span = size(source.point, target.point);
    const h = dot(sub(c[1], S), v);
    if (
      ![12000n, 24000n, 48000n, 84000n].includes(h) ||
      h !== dot(sub(B, c[2]), u) ||
      (h > 24000n && h * h > span)
    )
      fail('handle');
    for (const [n, k] of [
      [u, 7n],
      [v, 0n]
    ]) {
      if (k === 0n && !source.axis) continue;
      const [d, e, f] = derivative(power(c.map((p) => dot(p, n))));
      if (!positive([64n * d + 8n * k * e + k * k * f, 8n * e + 2n * k * f, f]))
        fail('local direction');
    }
    for (let i = 0n; i < 7n; i++)
      check(shaft[0], triangle, 1600, 'own neck', target.id, { interval: [i, 8n] });
  }
  for (const l of labels) {
    for (const piece of shaft)
      check(piece, shape(corners(l.box)), l.id === source.id ? 1600 : 2400, 'shaft/text', l.id);
    check(triangle, shape(corners(l.box)), l.id === target.id ? 1200 : 1600, 'head/text', l.id);
  }
  for (const { site, points } of lines) {
    const stroke = shape(points);
    const inStrip = (poly, d, p) =>
      poly.every((z) => {
        const offset = dot(sub(z, mul(p.map(BigInt), d)), site.axis);
        return offset >= -4800n * d && offset <= 4800n * d;
      });
    const exempt = (poly, d, k, count) => (k + 1n) * 8n <= count && inStrip(poly, d, S);
    check(shaft[0], stroke, 2350, 'shaft/bond', site.id, site === source ? { exempt } : undefined);
    check(shaft[1], stroke, 2350, 'stub/bond', site.id);
    if (site === target) {
      if (!inStrip(triangle.polygon, 1n, tip)) fail('head strip', site.id);
    } else check(triangle, stroke, 1550, 'head/bond', site.id);
  }
  for (const old of prior) {
    for (const p of old.shaft) {
      for (const q of shaft) check(p, q, 2400, 'shaft/shaft', old.id);
      check(p, triangle, 1600, 'shaft/head', old.id);
    }
    for (const p of shaft) check(p, old.triangle, 1600, 'head/shaft', old.id);
    check(old.triangle, triangle, 1600, 'head/head', old.id);
  }
  prior.push({ shaft, triangle, id: a.id });
}

// A fixture can supply an effective endpoint alongside the unchanged raw
// spelling. No selector splitting or fallback search is performed here.
function effectiveSite(raw, expected, sites, origins) {
  if (!expected) return sites.get(raw);
  const { alias, kind, id } = expected;
  assert(origins.has(alias), 'missing effective occurrence');
  if (kind === 'legacyPoint') {
    assert(typeof id === 'string' && id.length && !sites.has(id), 'ambiguous legacy point');
    assert(expected.offset.length === 2 && expected.offset.every(Number.isSafeInteger));
    return { alias, kind, id, point: add(origins.get(alias), expected.offset) };
  }
  const site = sites.get(id);
  assert(site && site.alias === alias && site.kind === kind, 'effective site identity');
  return site;
}

function expectedRole(step, alias, fixture) {
  if (step.originalSpecies != null)
    return Object.hasOwn(step.originalSpecies, alias) ? 'reactant' : 'product';
  // Legacy product roles are supplied explicitly, never chosen from geometry.
  const role = own(fixture?.roles, alias);
  if (!fixture?.roles && !alias.startsWith('inferred_')) return 'reactant';
  assert(role === 'reactant' || role === 'product', 'missing literal legacy role');
  return role;
}

// Numeric equality of the normalized viewBox alone cannot certify the
// serialized integer spelling. The reader still accepts historical input.
function serializationIssues(viewBoxText, viewport, items) {
  const issues = [];
  const report = (kind) => issues.push({ category: 'serialization', kind });
  const fields = viewBoxText.trim().split(/[ \t\r\n]+/);
  if (!fields.every((x) => /^(?:0|-?[1-9]\d*)$/.test(x))) report('non-integer viewBox');
  if (!items.length && !equal(viewport, [0, 0, 160000, 160000])) report('empty viewBox');
  return issues;
}

function collinear([start, p, q, end]) {
  const [x, y] = sub(end, start);
  // A zero chord is a geometry failure, not evidence of a straight path.
  return (x !== 0 || y !== 0) && [p, q].every((c) => dot(sub(c, start), [-y, x]) === 0n);
}

export function inspect(svg, test, ledger = own(canonical, test.name)) {
  assert(Array.isArray(ledger), 'unknown fixture');
  const { name, horizontal } = test;
  const { viewport, viewBoxText, items, defs } = readSvg(svg);
  const issues = serializationIssues(viewBoxText, viewport, items),
    occurrences = [],
    omissions = [],
    witnesses = [],
    drawings = [],
    steps = [];
  let cursor = 0;
  const take = (kind) => {
    const item = items[cursor++];
    assert.equal(item?.kind, kind, 'expected ' + kind + ' at element ' + cursor);
    return item;
  };
  const used = new Set();
  for (const [si, step] of ledger.entries()) {
    const sites = new Map(),
      labels = [],
      lines = [],
      paint = [],
      prior = [];
    const location = si + 1 + '.';
    const fixture = test.legacy?.[si];
    const names = aliases(name, si, step);
    const origins = new Map();
    const oriented = test.orientedSteps?.includes(si) ? mixedTemplate(horizontal) : null;
    // The expected frame comes from the fixture, never the observed SVG.
    const upright = test.upwardSteps?.includes(si);
    const molecules = names.map((alias) => {
      const key = own(step.species, alias);
      if (oriented) assert.equal(key, 'CH3-CH=CH2');
      if (upright) {
        assert(horizontal && !oriented);
        assert(['CH2=CH2', 'CH3-Br'].includes(key));
        const model = templates[key];
        const atoms = model.atoms.map((a, i) => ({ ...a, x: 0, y: i ? -40 : 0 }));
        return occurrence(alias, key, take, sites, labels, lines, { ...model, atoms });
      }
      return occurrence(alias, key, take, sites, labels, lines, oriented);
    });
    const roleLast = new Map();
    for (const [i, m] of molecules.entries()) {
      const alias = names[i];
      const role = expectedRole(step, alias, fixture);
      origins.set(alias, m.origin);
      occurrences.push({ step: si + 1, alias, key: own(step.species, alias), role, ...m });
      const axis = horizontal || role === 'product' ? 1 : 0;
      const last = roleLast.get(role);
      if (
        last &&
        (m.origin[axis] - last[axis] < (axis ? 100000 : 180000) ||
          m.origin[1 - axis] !== last[1 - axis])
      )
        issues.push('lane ' + location + names[i]);
      if (role === 'product' && !last && roleLast.has('reactant')) {
        const delta = sub(m.origin, roleLast.get('reactant'));
        if (
          horizontal
            ? delta[1] < 400000 || delta[0] !== 0
            : delta[1] < 120000 || m.origin[0] - molecules[0].origin[0] !== 450000
        )
          issues.push('product spacing');
      }
      roleLast.set(role, m.origin);
      if (paint.some((box) => !separated(box, m.box, 18000)))
        issues.push('species spacing ' + names[i]);
      paint.push(m.box);
    }
    const uses = new Map();
    const paths = [];
    if (fixture?.arrows)
      assert.equal(fixture.arrows.length, step.arrows.length, 'legacy ledger length');
    step.arrows.forEach(({ from, to }, ai) => {
      const id = location + (ai + 1);
      const expected = fixture?.arrows?.[ai];
      if (fixture?.arrows) {
        assert.deepEqual(expected?.raw, [from, to], 'raw fixture reference');
        if (expected.omit) {
          omissions.push({ id, from, to, reason: expected.omit });
          return;
        }
      }
      const path = take('path');
      used.add(path.head.id);
      const source = effectiveSite(from, expected?.source, sites, origins);
      const target = effectiveSite(to, expected?.target, sites, origins);
      for (const site of [source, target]) {
        assert(site, 'missing fixture site');
        if (!uses.has(site.id)) uses.set(site.id, { count: 0, used: [] });
        uses.get(site.id).count++;
      }
      paths.push({ ...path, ...markerGeometry(path), from, to, source, target, id });
    });
    for (const a of paths) {
      const fail = (kind, owner, proof) => issues.push({ arrow: a.id, kind, owner, proof });
      if (a.head.old) {
        characterize(a, labels, (code, owner, detail) =>
          witnesses.push({
            code,
            key: [horizontal ? 'H' : 'V', name, a.id, owner].join(' '),
            detail
          })
        );
        fail('legacy head and shaft');
        if (!equal(a.controls[0], a.source.point)) fail('source attachment', a.source.id);
        if (!equal(a.end, a.target.point)) fail('target attachment', a.target.id);
      } else {
        if (a.controls.length === 4 && collinear(a.controls))
          issues.push({ category: 'serialization', arrow: a.id, kind: 'straight cubic' });
        certify(a, labels, lines, uses, prior, fail);
      }
      paint.push(
        inflate(curveBounds(a.controls), 800),
        inflate(bounds([a.controls.at(-1), a.end]), 800),
        bounds(a.vertices)
      );
      drawings.push(a);
    }
    if (paint.length) {
      const box = union(paint);
      const axis = horizontal ? 0 : 1;
      if (steps.some((prev) => prev[axis + 2] + 18000 > box[axis])) issues.push('step overlap');
      if (!contains(viewport, inflate(box, 80000))) issues.push('viewport padding');
      steps.push(box);
    }
  }
  assert.equal(cursor, items.length, 'unassociated drawing content');
  for (const m of defs.values()) if (!used.has(m.id) && !m.old) issues.push('unused marker');
  return { issues, witnesses, drawings, steps, viewport, occurrences, omissions };
}
