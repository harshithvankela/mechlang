import assert from 'node:assert/strict';

// Closed grammar, deliberately narrower than general XML/SVG. All numeric
// geometry is integral thousandths. Reject additional precision, never round.
function fixed(token) {
  assert(/^-?(?:0|[1-9]\d{0,6})(?:\.\d{1,3})?$/.test(token), 'bad decimal ' + token);
  const [a, b = ''] = token.replace('-', '').split('.');
  const value = Number(a + b.padEnd(3, '0'));
  assert(value <= 1e9, 'coordinate range');
  return value && token.startsWith('-') ? -value : value;
}

function numbers(raw, count) {
  const tokens = raw.trim().split(/[ \t\n\r]+/);
  assert.equal(tokens.length, count, 'numeric arity');
  return tokens.map(fixed);
}

function decode(raw) {
  assert(!/&(?!amp;|lt;|gt;|quot;|apos;)|[<>]/.test(raw), 'unsupported text escape');
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  return raw.replace(/&(amp|lt|gt|quot|apos);/g, (_, name) => entities[name]);
}

function tree(source) {
  assert(!/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/u.test(source));
  const root = { children: [] };
  const stack = [root];
  let i = 0;
  while (i < source.length) {
    const parent = stack.at(-1);
    const input = source.slice(i);
    const close = /^<\/([A-Za-z]+)>/.exec(input);
    if (close) {
      assert.equal(parent.name, close[1], 'unbalanced tags');
      stack.pop();
      i += close[0].length;
      continue;
    }
    if (source[i] !== '<') {
      const raw = /^[^<]+/.exec(input)[0];
      if (parent.name === 'text') parent.text = decode(raw);
      else assert(/^[ \t\r\n]*$/.test(raw), 'unexpected text');
      i += raw.length;
      continue;
    }
    const start = /^<([A-Za-z]+)/.exec(input);
    assert(start && stack.length <= 4, 'unsupported tag');
    const node = { name: start[1], a: Object.create(null), children: [] };
    parent.children.push(node);
    i += start[0].length;
    for (;;) {
      const attr = /^[ \t\n\r]+([A-Za-z][A-Za-z0-9-]*)="([^"<>&]*)"/.exec(source.slice(i));
      if (!attr) break;
      assert(!Object.hasOwn(node.a, attr[1]), 'duplicate attribute');
      node.a[attr[1]] = attr[2];
      i += attr[0].length;
    }
    const end = /^[ \t\n\r]*(\/?)>/.exec(source.slice(i));
    assert(end, 'attribute syntax');
    if (!end[1]) stack.push(node);
    i += end[0].length;
  }
  assert.equal(stack.length, 1, 'unclosed element');
  assert.equal(root.children.length, 1, 'single SVG root required');
  return root.children[0];
}

function attrs(node, tag, required, optional = []) {
  assert.equal(node?.name, tag, 'expected ' + tag);
  const keys = required ? required.split(' ') : [];
  for (const k of keys) assert(Object.hasOwn(node.a, k), 'missing ' + k);
  for (const k of Object.keys(node.a))
    assert(keys.includes(k) || optional.includes(k), 'unsupported ' + k);
  if (!['svg', 'defs', 'marker'].includes(tag)) assert.equal(node.children.length, 0);
  return node.a;
}

function marker(node) {
  const a = attrs(node, 'marker', 'id markerWidth markerHeight refX refY orient markerUnits');
  assert(['arrowhead', 'arrowhead-small'].includes(a.id));
  assert.equal(a.orient, 'auto');
  assert.equal(a.markerUnits, 'strokeWidth');
  const scale = a.id === 'arrowhead' ? 1 : 0.75;
  const old = fixed(a.refX) === 6000 && scale === 1;
  assert.equal(fixed(a.refX), old ? 6000 : scale * 1000, 'marker reference');
  const w = scale * 7000,
    h = scale * 5000;
  assert.deepEqual([a.markerWidth, a.markerHeight, a.refY].map(fixed), [w, h, h / 2]);
  assert.equal(node.children.length, 1);
  const polygon = attrs(node.children[0], 'polygon', 'points fill');
  assert.equal(polygon.fill, 'black');
  const points = numbers(polygon.points.replace(/[ \t\r\n]*,[ \t\r\n]*/g, ' '), 6);
  assert(!/^\s*,|,\s*$|,\s*,/.test(polygon.points));
  assert.deepEqual(points, [0, 0, w, h / 2, 0, h]);
  return { id: a.id, old, scale, points, ref: [fixed(a.refX), fixed(a.refY)] };
}

function path(node, defs) {
  const a = attrs(node, 'path', 'd fill stroke stroke-width marker-end', [
    'stroke-linecap',
    'stroke-linejoin'
  ]);
  assert.equal(a.fill, 'none');
  assert.equal(a.stroke, 'black');
  assert.equal(fixed(a['stroke-width']), 1600);
  const id = /^url\(#([a-z-]+)\)$/.exec(a['marker-end'])?.[1];
  const head = defs.get(id);
  assert(head, 'unresolved marker');
  const tokens = a.d.trim().split(/[ \t\r\n]+/);
  const point = () => [fixed(tokens.shift()), fixed(tokens.shift())];
  assert.equal(tokens.shift(), 'M');
  const controls = [point()];
  const op = tokens.shift();
  assert((head.old ? ['L', 'Q'] : ['L', 'C']).includes(op), 'path command');
  for (let i = 0; i < { L: 1, Q: 2, C: 3 }[op]; i++) controls.push(point());
  let end = controls.at(-1);
  if (!head.old) {
    assert.equal(tokens.shift(), 'L', 'missing stub');
    end = point();
  }
  assert.equal(tokens.length, 0, 'path arity');
  assert.equal(a['stroke-linecap'] ?? 'butt', head.old ? 'butt' : 'round');
  assert.equal(a['stroke-linejoin'] ?? 'miter', head.old ? 'miter' : 'round');
  return { kind: 'path', controls, end, head };
}

function primitive(node, defs) {
  if (node.name === 'path') return path(node, defs);
  if (node.name === 'line') {
    const a = attrs(node, 'line', 'x1 y1 x2 y2 stroke stroke-width', ['stroke-linecap']);
    assert.equal(a.stroke, 'black');
    assert.equal(fixed(a['stroke-width']), 1500);
    assert.equal(a['stroke-linecap'] ?? 'butt', 'butt');
    return {
      kind: 'line',
      points: [
        [fixed(a.x1), fixed(a.y1)],
        [fixed(a.x2), fixed(a.y2)]
      ]
    };
  }
  if (node.name === 'rect') {
    const a = attrs(node, 'rect', 'x y width height fill');
    assert.equal(a.fill, 'white');
    const [x, y, w, h] = [a.x, a.y, a.width, a.height].map(fixed);
    assert(w > 0 && h > 0);
    return { kind: 'rect', box: [x, y, x + w, y + h] };
  }
  const a = attrs(node, 'text', 'x y font-family font-size', [
    'text-anchor',
    'dominant-baseline',
    'fill'
  ]);
  assert.equal(a['font-family'], 'sans-serif');
  const font = fixed(a['font-size']) / 1000;
  assert([11, 13, 14].includes(font));
  assert.equal(a.fill ?? 'black', font === 13 ? 'red' : 'black');
  assert.equal(a['text-anchor'], font === 14 ? 'middle' : undefined);
  assert.equal(a['dominant-baseline'], font === 14 ? 'middle' : undefined);
  assert(node.text?.trim());
  return {
    kind: 'text',
    font,
    raw: node.text,
    literal: node.text.trim(),
    at: [fixed(a.x), fixed(a.y)]
  };
}

export function readSvg(source) {
  const root = tree(source);
  const a = attrs(root, 'svg', 'xmlns viewBox');
  assert.equal(a.xmlns, 'http://www.w3.org/2000/svg');
  const [x, y, w, h] = numbers(a.viewBox, 4);
  assert(w > 0 && h > 0);
  const defs = new Map();
  if (root.children[0]?.name === 'defs') {
    const group = root.children.shift();
    attrs(group, 'defs', '');
    for (const item of group.children) {
      const m = marker(item);
      assert(!defs.has(m.id), 'duplicate marker');
      defs.set(m.id, m);
    }
  }
  const items = root.children.map((n) => primitive(n, defs));
  // Keep lexical evidence. Conversion to thousandths loses e.g. "160.0".
  return { viewport: [x, y, x + w, y + h], viewBoxText: a.viewBox, defs, items };
}
