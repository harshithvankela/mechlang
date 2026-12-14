// Hand-drawn positive control. S=(8.6,0), B=(160.6,0), T=(171.8,0).
// These expected values come from two literal 14 x 18 masks 180 units apart.
export const ledger = [
  {
    species: { a: 'OH-', b: 'OH-' },
    originalSpecies: { a: 'OH-', b: 'OH-' },
    arrows: [{ from: 'a.O', to: 'b.O', curved: true }]
  }
];

export const drawing = `<svg viewBox="-100 -120 400 220" xmlns="http://www.w3.org/2000/svg">
  <defs><marker id="arrowhead" markerWidth="7" markerHeight="5" refX="1" refY="2.5" markerUnits="strokeWidth" orient="auto">
    <polygon points="0 0, 7 2.5, 0 5" fill="black"/>
  </marker></defs>
  <rect x="-7" y="-9" width="14" height="18" fill="white"/>
  <text x="0" y="0" font-family="sans-serif" font-size="14" text-anchor="middle" dominant-baseline="middle">O</text>
  <text x="10" y="-12" font-family="sans-serif" font-size="11">−</text>
  <rect x="173" y="-9" width="14" height="18" fill="white"/>
  <text x="180" y="0" font-family="sans-serif" font-size="14" text-anchor="middle" dominant-baseline="middle">O</text>
  <text x="190" y="-12" font-family="sans-serif" font-size="11">−</text>
  <path d="M 8.6 0 L 160.6 0 L 162.2 0" fill="none" stroke="black" stroke-width="1.6"
    stroke-linecap="round" stroke-linejoin="round" marker-end="url(#arrowhead)"/>
</svg>`;

// Two bottom face normals. Apex at (180,10.2) and base center at (180,21.4).
export const arch = drawing
  .replace('400 220', '400 280')
  .replace('8.6 0 L 160.6 0 L 162.2 0', '0 10.6 C 0 34.6 180 45.4 180 21.4 L 180 19.8');

export const small = arch
  .replaceAll('arrowhead', 'arrowhead-small')
  .replace('Width="7"', 'Width="5.25"')
  .replace('Height="5"', 'Height="3.75"')
  .replace('refX="1" refY="2.5"', 'refX="0.75" refY="1.875"')
  .replace('7 2.5, 0 5', '5.25 1.875, 0 3.75')
  .replace('45.4 180 21.4 L 180 19.8', '42.6 180 18.6 L 180 17.4');

// M1 trial 5 in the bond frame. This is a literal drawing, independent of
// the implementation. The two arrows must use opposite sides of one edge.
export const sharedLedger = [
  {
    species: { n: 'CN-', s: 'CH3-Br' },
    originalSpecies: { n: 'CN-', s: 'CH3-Br' },
    arrows: [
      { from: 'n.C', to: 's.C-Br' },
      { from: 's.C-Br', to: 's.Br' }
    ]
  }
];
export const shared =
  drawing
    .slice(0, drawing.indexOf('</defs>') + 7)
    .replace('-100 -120 400 220', '-300 -130 450 270') +
  `
  <line x1="-200" y1="0" x2="-175" y2="0" stroke="black" stroke-width="1.5"/>
  <rect x="-207" y="-9" width="14" height="18" fill="white"/>
  <text x="-200" y="0" font-family="sans-serif" font-size="14" text-anchor="middle" dominant-baseline="middle">N</text>
  <rect x="-182" y="-9" width="14" height="18" fill="white"/>
  <text x="-175" y="0" font-family="sans-serif" font-size="14" text-anchor="middle" dominant-baseline="middle">C</text>
  <text x="-190" y="-12" font-family="sans-serif" font-size="11">−</text>
  <line x1="-20" y1="0" x2="20" y2="0" stroke="black" stroke-width="1.5"/>
  <rect x="-27" y="-9" width="14" height="18" fill="white"/>
  <text x="-20" y="0" font-family="sans-serif" font-size="14" text-anchor="middle" dominant-baseline="middle">C</text>
  <rect x="11" y="-9" width="18" height="18" fill="white"/>
  <text x="20" y="0" font-family="sans-serif" font-size="14" text-anchor="middle" dominant-baseline="middle">Br</text>
  <path d="M -175 10.6 C -175 58.6 -1.6 59.2 -1.6 11.2 L -1.6 9.6" fill="none" stroke="black"
    stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" marker-end="url(#arrowhead)"/>
  <path d="M 1.6 0 C 1.6 -24 20 -45.4 20 -21.4 L 20 -19.8" fill="none" stroke="black"
    stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" marker-end="url(#arrowhead)"/>
</svg>`;

// Trial 5 with the incoming full marker unchanged. In the bond frame the
// local base moves to -18.6, preserving the original apex at -10.2.
export const shortShared = shared
  .replace(
    '</defs>',
    `
  <marker id="arrowhead-small" markerWidth="5.25" markerHeight="3.75" refX="0.75" refY="1.875" markerUnits="strokeWidth" orient="auto">
    <polygon points="0 0, 5.25 1.875, 0 3.75" fill="black"/>
  </marker></defs>`
  )
  .replace(
    'M 1.6 0 C 1.6 -24 20 -45.4 20 -21.4 L 20 -19.8',
    'M 1.6 0 C 1.6 -24 20 -42.6 20 -18.6 L 20 -17.4'
  )
  .replace('url(#arrowhead)"/>\n</svg>', 'url(#arrowhead-small)"/>\n</svg>');

// Start-aligned four-scalar labels. Their right/left face midpoints
// share y=-4.875. The nominal fallback locations remain at y=0.
export const fallbackDrawing =
  drawing.slice(0, drawing.indexOf('</defs>') + 7).replace('400 220', '416 220') +
  `
  <text x="0" y="0" font-family="sans-serif" font-size="13" fill="red">[x?]</text>
  <text x="180" y="0" font-family="sans-serif" font-size="13" fill="red">[y?]</text>
  <path d="M 56.85 -4.875 L 164.35 -4.875 L 165.95 -4.875" fill="none" stroke="black"
    stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" marker-end="url(#arrowhead)"/>
</svg>`;
export const fallbackLedger = [
  { species: { x: 'constructor', y: '__proto__' }, arrows: [{ from: 'x.A', to: 'y.B' }] }
];
export const fallbackSites = [
  {
    arrows: [
      {
        raw: ['x.A', 'y.B'],
        source: { alias: 'x', kind: 'fallback', id: 'x' },
        target: { alias: 'y', kind: 'fallback', id: 'y' }
      }
    ]
  }
];

// M4a independent expectations. All coordinates and distances are ticks.
// Each solid is a point, a finite segment or an ordered convex polygon.
const floor4 = [
  [0, 0],
  [3000, 0]
];
const square4 = [
  [0, 0],
  [10, 0],
  [10, 10],
  [0, 10]
];
export const distanceCases = [
  ['endpoint', [[0, 0]], [[3, 4]], 5, 0],
  ['corner', square4, [[13, 14]], 5, 0],
  ['corner inside gap', square4, [[13, 14]], 6, -1],
  ['corner outside gap', square4, [[13, 14]], 4, 1],
  [
    'interior projection',
    [
      [0, 0],
      [6, 8]
    ],
    [[7, 1]],
    5,
    0
  ],
  [
    'coincident points',
    [
      [1, 1],
      [1, 1]
    ],
    [[1, 1]],
    0,
    0
  ],
  [
    'zero segment',
    [
      [3, 4],
      [3, 4]
    ],
    [[0, 0]],
    5,
    0
  ],
  [
    'overlap',
    [
      [0, 0],
      [8, 0]
    ],
    [
      [4, 0],
      [20, 0]
    ],
    0,
    0
  ],
  [
    'cross',
    [
      [0, 0],
      [10, 10]
    ],
    [
      [0, 10],
      [10, 0]
    ],
    1,
    -1
  ],
  [
    'containment',
    square4,
    [
      [3, 3],
      [6, 3],
      [3, 6]
    ],
    1,
    -1
  ],
  [
    'parallel',
    square4,
    [
      [12, 2],
      [14, 2],
      [14, 8],
      [12, 8]
    ],
    2,
    0
  ],
  [
    'large coordinates',
    [
      [-999999999, 999999999],
      [999999999, -999999999]
    ],
    [[1, 1]],
    1,
    1
  ]
];

// y(t) = 3 - 12t(1-t) + h. The minimum occurs at t=1/2.
// Rows contain name, path, obstacle, threshold, expected status.
export const clearanceCases = [
  [
    'boundary',
    [
      [0, 1603],
      [1000, 1599],
      [2000, 1599],
      [3000, 1603]
    ],
    floor4,
    1600,
    'clear'
  ],
  [
    'one tick too close',
    [
      [0, 1602],
      [1000, 1598],
      [2000, 1598],
      [3000, 1602]
    ],
    floor4,
    1600,
    'violation'
  ],
  [
    'one tick beyond',
    [
      [0, 1604],
      [1000, 1600],
      [2000, 1600],
      [3000, 1604]
    ],
    floor4,
    1600,
    'clear'
  ],
  [
    'finite cap',
    [
      [0, 0],
      [10000, 0]
    ],
    [[10800, 0]],
    800,
    'clear'
  ],
  [
    'cap intrudes',
    [
      [0, 0],
      [10000, 0]
    ],
    [[10799, 0]],
    800,
    'violation'
  ],
  [
    'collinear overshoot',
    [
      [0, 0],
      [9000, 0],
      [-9000, 0],
      [0, 0]
    ],
    [[2500, 0]],
    100,
    'violation'
  ],
  [
    'hull overlap alone',
    [
      [0, 0],
      [0, 4000],
      [4000, 4000],
      [4000, 0]
    ],
    [[2000, 1000]],
    500,
    'clear'
  ],
  [
    'narrow interior hit',
    [
      [0, 0],
      [1000000, 0],
      [2000000, 0],
      [3000000, 0]
    ],
    [[375000, 0]],
    1,
    'violation'
  ],
  [
    'control hull proof',
    [
      [0, 0],
      [1000, 1000],
      [2000, 2000],
      [3000, 3000]
    ],
    [[0, 3000]],
    2100,
    'clear'
  ]
];

// A tangency at t=1/3 with y=1+(3t-1)^2 cannot be isolated by
// dyadic cuts. The high-curvature pair stresses the separate node cap.
export const depthCase = [
  [0, 2],
  [1000, 0],
  [2000, 1],
  [3000, 5]
];
export const pairCase = [
  [
    [-900000000, 0],
    [-300000000, 100000],
    [300000000, 100000],
    [900000000, 0]
  ],
  [
    [-900000000, 2401],
    [-300000000, 102401],
    [300000000, 102401],
    [900000000, 2401]
  ]
];

// Distances from the midpoint to the lower C=O line and its required
// clearance are 3 and 2.35. S to B must span at least 8*(3+2.35).
export const doubleExit = [
  [64.2, 42800, 'clear'],
  [64.199, 42799, 'violation']
];
