import assert from 'node:assert/strict';

export const generic = {
  type: 'unsupported-transform',
  message: 'Unable to infer products for transform sequence.'
};

const donors = [
  { key: 'CN-', token: 'CN', atom: 'C', product: 'CH3-CN', other: 'OH-' },
  { key: 'OH-', token: 'OH', atom: 'O', product: 'CH3-OH', other: 'CN-' }
];

const substrates = [
  { key: 'CH3-F', atom: 'F', ion: 'F-' },
  { key: 'CH3-Cl', atom: 'Cl', ion: 'Cl-' },
  { key: 'CH3-Br', atom: 'Br', ion: 'Br-' },
  { key: 'CH3-I', atom: 'I', ion: 'I-' }
];

export function ambiguity(groups) {
  const parts = groups.map(({ role, aliases }) =>
    role + ': ' + aliases.map(alias => JSON.stringify(alias)).join(', ')
  );
  return {
    type: 'ambiguous-transform',
    message: 'Ambiguous transform (' + parts.join(' | ') + '). Automatic inference skipped.',
    groups
  };
}

export function sourceFor(species, transforms) {
  return [
    'step {', '  species:',
    ...Object.entries(species).map(([alias, key]) => '    ' + alias + ' = ' + key),
    '  transform {',
    ...transforms.map(op => '    ' + op.type + ' ' + op.bond.join('-')),
    '  }', '}'
  ].join('\n');
}

export function expectedStep(species, transforms, arrows, products, diagnostics) {
  const display = { ...species };
  products.forEach((key, i) => { display['inferred_' + i] = key; });
  return {
    species: display, originalSpecies: { ...species }, arrows, transforms,
    mechanism: products.length ? 'SN2' : null, diagnostics
  };
}

export function generatedProducts(step) {
  return Object.entries(step.species)
    .filter(([alias]) => !Object.hasOwn(step.originalSpecies, alias))
    .map(([, key]) => key);
}

function* permutations(entries) {
  if (!entries.length) {
    yield [];
    return;
  }
  for (const [i, entry] of entries.entries()) {
    const rest = entries.filter((_, index) => index !== i);
    for (const tail of permutations(rest)) yield [entry, ...tail];
  }
}

// These are fixture roles. Build the expected arrows and products before
// permuting any declarations. The same template under two aliases is a tie.
function* family(group, donor, sub, extra, ambiguousRole) {
  const entries = [['nuc', donor.key], ['target', sub.key], ...extra];
  const form = { type: 'form', bond: ['C', donor.token] };
  const brk = { type: 'break', bond: ['C', sub.atom] };
  const anchor = 'target.C-' + sub.atom;
  const attack = {
    curved: true, inferred: true, inferenceType: 'attack',
    from: 'nuc.' + donor.atom, to: anchor
  };
  const leaving = {
    curved: true, inferred: true, inferenceType: 'leaving',
    from: anchor, to: 'target.' + sub.atom, local: true
  };
  const aliases = ambiguousRole === 'substrate' ? ['target', 'twin'] : ['nuc', 'twin'];
  function expectation(species, reversed) {
    const transforms = reversed ? [brk, form] : [form, brk];
    if (ambiguousRole) {
      const formIndex = reversed ? 1 : 0;
      const transformIndex = ambiguousRole === 'substrate' ? 1 - formIndex : formIndex;
      return expectedStep(species, transforms, [], [], [
        ambiguity([{ role: ambiguousRole, transformIndex, aliases }])
      ]);
    }
    const arrows = reversed ? [leaving, attack] : [attack, leaving];
    return expectedStep(species, transforms, arrows, [donor.product, sub.ion], []);
  }
  for (const order of permutations(entries)) {
    const species = Object.fromEntries(order);
    const expected = expectation(species, false);
    yield {
      group, ambiguous: Boolean(ambiguousRole),
      source: sourceFor(species, expected.transforms), expected,
      reversed: expectation(species, true)
    };
  }
}

export function* benchmarkFixtures() {
  for (const donor of donors) {
    for (const sub of substrates) {
      yield* family('control', donor, sub, []);
      yield* family('free ion', donor, sub, [['ion', sub.ion]]);
      yield* family('extra nucleophile', donor, sub, [['other', donor.other]]);
      for (const other of substrates.filter(item => item !== sub)) {
        const second = ['second', other.key];
        yield* family('extra substrate', donor, sub, [second]);
        yield* family('both', donor, sub, [second, ['other', donor.other]]);
      }
      yield* family('duplicate substrate', donor, sub, [['twin', sub.key]], 'substrate');
      yield* family('duplicate nucleophile', donor, sub, [['twin', donor.key]], 'nucleophile');
    }
  }
}

// Record each case even on the red baseline. Keep terminal output bounded.
export function caseRunner() {
  const totals = new Map();
  return {
    check(category, name, fn) {
      if (!totals.has(category)) totals.set(category, { pass: 0, fail: 0 });
      const count = totals.get(category);
      try {
        fn();
        count.pass++;
      } catch (error) {
        count.fail++;
        process.exitCode = 1;
        if (count.fail <= 2) {
          console.error(category + ' / ' + name + '\n' + String(error).slice(0, 650));
        }
      }
    },
    report() {
      for (const [name, count] of totals) {
        console.log(name + ': ' + count.pass + ' passed, ' + count.fail + ' failed');
      }
    }
  };
}

export function captureWarnings(fn) {
  const messages = [];
  const saved = console.warn;
  console.warn = message => messages.push(message);
  try {
    return { value: fn(), messages };
  } finally {
    console.warn = saved;
  }
}

export function assertCompiled(actual, expected) {
  assert.deepEqual(generatedProducts(actual), generatedProducts(expected), 'generated product order');
  assert.deepEqual(actual, expected);
}
