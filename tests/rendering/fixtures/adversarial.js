// Each change targets one feature of a copy of an immutable observation.
export const mutations = [
  ['displaced anchor', (svg) => svg.replace('M 120 140', 'M 121 140'), 'source attachment'],
  ['missing bond', (svg) => svg.replace(/<line[^>]*\/>/, ''), /expected line/],
  ['marker reference', (svg) => svg.replace('refX="6"', 'refX="5"'), /marker reference/],
  [
    'missing charge',
    (svg) => svg.replace(/<text[^>]*font-size="11"[^>]*>[^<]*<\/text>/, ''),
    /expected text/
  ],
  [
    'reordered paths',
    (svg) => svg.replace(/(<path[^>]+\/>)(\s*)(<path[^>]+\/>)/, '$3$2$1'),
    'target attachment'
  ],
  ['clipped viewport', (svg) => svg.replace('640 300', '100 100'), 'viewport padding']
];

export const invalid = [
  ['<svg ', '<svg id="x" '],
  ['<svg ', '<svg viewBox="0 0 2 2" '],
  ['</svg>', '</svg>junk'],
  ['</defs>', '</marker>'],
  ['</svg>', ''],
  ['<path ', '<script '],
  ['M 8.6', 'm 8.6'],
  ['M 8.6', 'M Infinity'],
  ['L 162.2 0', 'L 162.2'],
  ['L 162.2 0', 'L 162.2 0 3'],
  ['url(#arrowhead)', 'url(#absent)'],
  ['>O<', '>&missing;<'],
  ['0 0, 7', '0 0,, 7'],
  ['refY="2.5"', 'refY="2.51"'],
  ['font-size="11"', 'style="display:none" font-size="11"']
];

// The renderer receives only input. All bindings and omission expectations
// are literal, independently reviewed observations for the pinned format.
export const prototypeKeys = ['constructor', '__proto__', 'toString', 'hasOwnProperty'];

export const legacyCase = {
  input: [
    {
      species: { n: 'CN-', twin: 'CN-', inferred_0: 'CH3-Br' },
      arrows: [
        { from: 'n.unknown', to: 'twin.C' },
        { from: 'missing.O', to: 'n.N' },
        { from: 'inferred_0.C-Br', to: 'inferred_0.Br' },
        { from: 'twin.N', to: null }
      ]
    }
  ],
  expectedWarnings: ['[mechlang] skipping malformed arrow with missing endpoint'],
  legacy: [
    {
      roles: { n: 'reactant', twin: 'reactant', inferred_0: 'product' },
      arrows: [
        {
          raw: ['n.unknown', 'twin.C'],
          source: { alias: 'n', kind: 'atom', id: 'n.N' },
          target: { alias: 'twin', kind: 'atom', id: 'twin.C' }
        },
        { raw: ['missing.O', 'n.N'], omit: 'absent alias' },
        {
          raw: ['inferred_0.C-Br', 'inferred_0.Br'],
          source: { alias: 'inferred_0', kind: 'bond', id: 'inferred_0.C-Br' },
          target: { alias: 'inferred_0', kind: 'atom', id: 'inferred_0.Br' }
        },
        { raw: ['twin.N', null], omit: 'missing endpoint' }
      ]
    }
  ]
};

// M3. Input offsets use SVG units. Expected boxes and lines are literal
// thousandths, in label and stroke order respectively. Each line ends
// with the two indices of its intended masks.
const A = { x: 0, y: 0 },
  B = { x: 40, y: 0 };
const leftMask = [-7000, -9000, 7000, 9000],
  rightMask = [33000, -9000, 47000, 9000];
const ab = [[0, 0], [40000, 0], 0, 1];
export const intrinsicCases = [
  ['separated', { atoms: { A, B }, bonds: [['A', 'B']] }, [leftMask, rightMask], [ab], []],
  [
    'touch',
    { atoms: { A, B: { x: 14, y: 0 } }, bonds: [] },
    [leftMask, [7000, -9000, 21000, 9000]],
    [],
    []
  ],
  [
    'overlap',
    { atoms: { A, B: { x: 13.999, y: 0 } }, bonds: [] },
    [leftMask, [6999, -9000, 20999, 9000]],
    [],
    ['TEXT_OVERLAP']
  ],
  [
    'sign touches',
    { atoms: { A, B: { x: 25, y: 0 } }, charge: -1, bonds: [] },
    [leftMask, [18000, -9000, 32000, 9000], [10000, -23000, 21000, -9000]],
    [],
    []
  ],
  [
    'sign overlaps',
    { atoms: { A, B: { x: 25, y: -1 } }, charge: 1, bonds: [] },
    [leftMask, [18000, -10000, 32000, 8000], [10000, -23000, 21000, -9000]],
    [],
    ['TEXT_OVERLAP']
  ],
  [
    'hidden double',
    { atoms: { A, B: { x: 14, y: 0 } }, bonds: [['A', 'B', 2]] },
    [leftMask, [7000, -9000, 21000, 9000]],
    [
      [[0, 3000], [14000, 3000], 0, 1],
      [[0, -3000], [14000, -3000], 0, 1]
    ],
    ['NO_EXPOSURE', 'NO_EXPOSURE']
  ],
  [
    'exposed double',
    { atoms: { A, B }, bonds: [['A', 'B', 2]] },
    [leftMask, rightMask],
    [
      [[0, 3000], [40000, 3000], 0, 1],
      [[0, -3000], [40000, -3000], 0, 1]
    ],
    []
  ],
  [
    'unrelated label',
    { atoms: { A, B, C: { x: 20, y: 0 } }, bonds: [['A', 'B']] },
    [leftMask, rightMask, [13000, -9000, 27000, 9000]],
    [ab],
    ['STROKE_TEXT']
  ],
  [
    'paint clips label',
    { atoms: { A, B, C: { x: 20, y: 9.5 } }, bonds: [['A', 'B']] },
    [leftMask, rightMask, [13000, 500, 27000, 18500]],
    [ab],
    ['STROKE_TEXT']
  ],
  [
    'crossing',
    {
      atoms: { A, B, C: { x: 20, y: -20 }, D: { x: 20, y: 20 } },
      bonds: [
        ['A', 'B'],
        ['C', 'D']
      ]
    },
    [leftMask, rightMask, [13000, -29000, 27000, -11000], [13000, 11000, 27000, 29000]],
    [ab, [[20000, -20000], [20000, 20000], 2, 3]],
    ['STROKE_CROSSING']
  ],
  [
    'incident',
    {
      atoms: { A, B, C: { x: 0, y: 30 } },
      bonds: [
        ['A', 'B'],
        ['A', 'C']
      ]
    },
    [leftMask, rightMask, [-7000, 21000, 7000, 39000]],
    [ab, [[0, 0], [0, 30000], 0, 2]],
    []
  ]
];

// Propene at (120,140). IDs are actual keys, zero-based bond ordinals,
// or ordered pairs for legacy points. All centers share y=140.
export const selectorCases = [
  ['x', 'atom', 'Ca', 120, null],
  ['x.Ca', 'atom', 'Ca', 120, null],
  ['x.Cb', 'atom', 'Cb', 160, null],
  ['x.Cc', 'atom', 'Cc', 200, null],
  ['x.Cb-Cc', 'bond', 1, 180, null],
  ['x.Cc-Cb', 'bond', 1, 180, null],
  ['x.Ca-Cb', 'bond', 0, 140, null],
  ['x.C', 'atom', 'Ca', 120, 'LEGACY_FIRST'],
  ['x.constructor', 'atom', 'Ca', 120, 'LEGACY_FIRST'],
  ['x.', 'atom', 'Ca', 120, 'LEGACY_FIRST'],
  ['x.-Cb', 'atom', 'Ca', 120, 'LEGACY_FIRST'],
  ['x.-', 'atom', 'Ca', 120, 'LEGACY_FIRST'],
  ['x.bad-Cb', 'atom', 'Ca', 120, 'LEGACY_FIRST'],
  ['x.bad-worse', 'atom', 'Ca', 120, 'LEGACY_FIRST'],
  ['x.Cb-bad', 'atom', 'Cb', 160, 'LEGACY_SINGLE'],
  ['x.Cb-', 'atom', 'Cb', 160, 'LEGACY_SINGLE'],
  ['x.Cb-Cc-more', 'atom', 'Cb', 160, 'LEGACY_SINGLE'],
  ['x.Cb.foo', 'atom', 'Ca', 120, 'LEGACY_FIRST'],
  ['x.Ca-Cc', 'legacyPoint', ['Ca', 'Cc'], 160, 'LEGACY_PAIR'],
  ['x.Cc-Ca', 'legacyPoint', ['Cc', 'Ca'], 160, 'LEGACY_PAIR'],
  ['x.Cb-Cb', 'legacyPoint', ['Cb', 'Cb'], 160, 'LEGACY_PAIR']
];
