// Literal expectations from the reviewed examples. Atom IDs and display text
// are deliberately separate, even where every carbon displays as C.
const atom = (id, x = 0, label = id) => ({ id, label, x, y: 0 });
const single = (id, sign = '') => ({ atoms: [atom(id)], bonds: [], sign });
const pair = (a, b, dx, sign = '', order = 1) => ({
  atoms: [atom(a), atom(b, dx)],
  bonds: [[a, b, order]],
  sign
});

export const templates = {
  H2O: single('O'),
  'F-': single('F', '−'),
  'I-': single('I', '−'),
  'CH3-F': pair('C', 'F', 35),
  'CH3-I': pair('C', 'I', 40),
  'CH3-OH': pair('C', 'O', 35),
  'OH-': single('O', '−'),
  'CN-': pair('N', 'C', 25, '−'),
  'Br-': single('Br', '−'),
  'Cl-': single('Cl', '−'),
  'CH3+': single('C', '+'),
  HBr: pair('H', 'Br', 30),
  'CH3-Br': pair('C', 'Br', 40),
  'CH3-Cl': pair('C', 'Cl', 40),
  'CH3-CN': pair('C', 'N', 50),
  'CH2=O': pair('C', 'O', 40, '', 2),
  'CH2=CH2': {
    atoms: [atom('Ca', 0, 'C'), atom('Cb', 40, 'C')],
    bonds: [['Ca', 'Cb', 2]],
    sign: ''
  }
};

const arrow = (from, to) => ({ curved: true, from, to });
const step = (originalSpecies, arrows = [], extra = {}) => ({
  species: { ...originalSpecies },
  originalSpecies,
  arrows,
  transforms: [],
  mechanism: null,
  diagnostics: [],
  ...extra
});
const substitution = (key, halogen) =>
  step(
    {
      nucleophile: key,
      substrate: 'CH3-' + halogen,
      leaving: halogen + '-'
    },
    [
      arrow(key === 'OH-' ? 'nucleophile.O' : 'nucleophile.C', 'substrate.C-' + halogen),
      arrow('substrate.C-' + halogen, 'leaving.' + halogen)
    ]
  );
const transforms = (halogen) => [
  { type: 'form', bond: ['C', 'CN'] },
  { type: 'break', bond: ['C', halogen] }
];
const reactants = { nuc: 'CN-', sub: 'CH3-Br' };
export const canonical = {
  acid_base: [
    step({ base: 'OH-', acid: 'HBr', leaving: 'Br-' }, [
      arrow('base.O', 'acid.H'),
      arrow('acid.H-Br', 'leaving.Br')
    ])
  ],
  double_bond_test: [step({ alkene: 'CH2=CH2', carbonyl: 'CH2=O' })],
  persistence_test: [
    step(reactants, [arrow('nuc.C', 'sub.C-Br')]),
    step({ product: 'CH3-CN', leaving: 'Br-', nuc: 'CN-' })
  ],
  sn1_steps: [
    step({ substrate: 'CH3-Br', leaving: 'Br-' }, [arrow('substrate.C-Br', 'leaving.Br')]),
    step({ carbocation: 'CH3+', nucleophile: 'OH-' }, [arrow('nucleophile.O', 'carbocation.C')])
  ],
  sn2: [substitution('OH-', 'Br')],
  sn2_alt: [substitution('CN-', 'Cl')],
  sn2_steps: [
    step({ nucleophile: 'CN-', electrophile: 'CH3-Br' }, [
      arrow('nucleophile.C', 'electrophile.C-Br')
    ])
  ],
  transform_test: [
    step(
      reactants,
      [
        { ...arrow('nuc.C', 'sub.C-Br'), inferred: true, inferenceType: 'attack' },
        { ...arrow('sub.C-Br', 'sub.Br'), inferred: true, inferenceType: 'leaving', local: true }
      ],
      {
        species: { ...reactants, inferred_0: 'CH3-CN', inferred_1: 'Br-' },
        mechanism: 'SN2',
        transforms: transforms('Br')
      }
    )
  ],
  transform_warning_test: [
    step({ sub: 'CH3-Br' }, [], {
      transforms: transforms('Cl'),
      diagnostics: [
        {
          type: 'unsupported-transform',
          message: 'Unable to infer products for transform sequence.'
        }
      ]
    })
  ]
};

export const warnings = {
  transform_warning_test: [
    '[mechlang] transform requires CN- nucleophile but none was found.',
    '[mechlang] break transform references missing bond C-Cl.'
  ]
};

// Paint order is independent of declaration order for the persisted occurrence.
export function aliases(name, index, expected) {
  return name === 'persistence_test' && index === 1
    ? ['nuc', 'product', 'leaving']
    : Object.keys(expected.species);
}

export const repeated = ['first', 'second'].map((alias) => [
  step({ first: 'OH-', second: 'OH-', sink: 'CH3-Br' }, [arrow(alias + '.O', 'sink.C')])
]);

export const cases = Object.keys(canonical).flatMap((name) =>
  [false, true].map((horizontal) => ({
    name,
    horizontal,
    file: name + (horizontal ? '.horizontal.svg' : '.svg')
  }))
);

// Externally supplied keys must never select Object.prototype entries.
export function own(table, key) {
  return table != null && Object.hasOwn(table, key) ? table[key] : undefined;
}
