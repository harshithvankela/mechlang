/**
 * @typedef {{readonly type:'form'|'break', readonly bond:readonly [string,string]}} Transform
 * @typedef {{readonly species:Readonly<Record<string,string>>, readonly transforms?:readonly Transform[]|null}} ResolutionInput
 * @typedef {import('./molecule-graph.js').MoleculeGraph} MoleculeGraph
 * @typedef {ReadonlyMap<string,MoleculeGraph>} GraphMap
 * @typedef {'F'|'Cl'|'Br'|'I'} Halogen
 * @typedef {'CH3-F'|'CH3-Cl'|'CH3-Br'|'CH3-I'} MethylKey
 * @typedef {{readonly id:string, readonly element:'C'}} Carbon
 * @typedef {{readonly id:string, readonly element:'O'}} Oxygen
 * @typedef {{readonly id:string, readonly element:Halogen}} HalogenAtom
 * @typedef {{readonly carbon:Carbon, readonly halogen:HalogenAtom, readonly order:number}} StructuralBond
 * @typedef {({readonly alias:string, readonly key:'OH-', readonly atom:Oxygen}
 *          | {readonly alias:string, readonly key:'CN-', readonly atom:Carbon})} Nucleophile
 * @typedef {{readonly alias:string, readonly key:MethylKey, readonly carbon:Carbon,
 *            readonly halogen:HalogenAtom, readonly order:1}} Substrate
 * @typedef {'sequence'|'unavailable-graph'|'ineligible-structure'|'unaddressable-reference'} UnsupportedReason
 * @typedef {({readonly code:'missing-nucleophile', readonly key:'OH-'|'CN-'}
 *          | {readonly code:'missing-bond', readonly bond:readonly [string,string]}
 *          | {readonly code:'automatic-inference-skipped', readonly reason:UnsupportedReason})} WarningFact
 * @typedef {readonly [string,string,...string[]]} Alternatives
 * @typedef {{readonly role:'nucleophile', readonly transformIndex:0|1, readonly aliases:Alternatives}} NucGroup
 * @typedef {{readonly role:'substrate', readonly transformIndex:0|1, readonly aliases:Alternatives}} SubGroup
 * @typedef {(readonly [NucGroup] | readonly [SubGroup] | readonly [NucGroup,SubGroup])} AmbiguityGroups
 * @typedef {(readonly ['nucleophile'] | readonly ['substrate'] | readonly ['nucleophile','substrate'])} MissingRoles
 * @typedef {{readonly kind:'empty', readonly warnings:readonly []}} Empty
 * @typedef {{readonly kind:'pair', readonly formIndex:0|1, readonly nucleophile:Nucleophile,
 *            readonly substrate:Substrate, readonly warnings:readonly []}} Pair
 * @typedef {{readonly kind:'form-only', readonly nucleophile:Nucleophile, readonly substrate:Substrate,
 *            readonly warnings:readonly []}} FormOnly
 * @typedef {{readonly kind:'break-only', readonly substrate:Substrate, readonly warnings:readonly []}} BreakOnly
 * @typedef {{readonly kind:'missing', readonly roles:MissingRoles, readonly groups:AmbiguityGroups|readonly [],
 *            readonly warnings:readonly WarningFact[]}} Missing
 * @typedef {{readonly kind:'ambiguous', readonly groups:AmbiguityGroups, readonly warnings:readonly []}} Ambiguous
 * @typedef {{readonly kind:'unsupported', readonly reason:UnsupportedReason, readonly warnings:readonly WarningFact[]}} Unsupported
 * @typedef {Empty|Pair|FormOnly|BreakOnly|Missing|Ambiguous|Unsupported} Resolution
 */

const halogens = Object.freeze(['F', 'Cl', 'Br', 'I']);

function ordinal(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function copyAtom({ id, element }) {
  return { id, element };
}

/**
 * Discover carbon–halogen edges, preserving their order and local atom IDs.
 * @param {MoleculeGraph} graph
 * @returns {StructuralBond[]}
 */
export function findCarbonHalideBonds(graph) {
  const sites = [];
  for (const bond of graph.bonds) {
    let carbon = graph.getAtom(bond.from);
    let halogen = graph.getAtom(bond.to);
    if (!carbon || !halogen) continue;
    if (halogen.element === 'C') [carbon, halogen] = [halogen, carbon];
    if (carbon.element === 'C' && halogens.includes(halogen.element)) {
      sites.push({ carbon: copyAtom(carbon), halogen: copyAtom(halogen), order: bond.order });
    }
  }
  return sites.sort((a, b) =>
    ordinal(a.carbon.id, b.carbon.id) || ordinal(a.halogen.id, b.halogen.id) || a.order - b.order
  );
}

function describeOperation(op) {
  if (!op || typeof op !== 'object' || Array.isArray(op)) return null;
  if (op.type !== 'form' && op.type !== 'break') return null;
  if (!Array.isArray(op.bond) || op.bond.length !== 2) return null;
  const [a, b] = op.bond;
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return null;

  const donorKey = op.type === 'form' && a === 'C' && (b === 'OH' || b === 'CN') ? b + '-' : null;
  const halogen = op.type === 'break' && a === 'C' && halogens.includes(b) ? b : null;
  return { type: op.type, bond: [a, b], donorKey, halogen };
}

function declaredOccurrences(species, graphMap) {
  return Object.entries(species).map(([alias, key]) => {
    const graph = graphMap.get(key);
    return {
      alias, key, graph,
      available: graph != null && graph.name === key,
      sites: graph ? findCarbonHalideBonds(graph) : []
    };
  });
}

function missingBond(op, occurrences) {
  const [a, b] = op.bond;
  if (!op.halogen) {
    return !occurrences.some(({ available, graph }) => available && graph.hasBond(a, b));
  }
  // Neither an unavailable requested template nor observed matching evidence
  // supports a claim that this bond is missing, regardless of eligibility.
  return !occurrences.some(({ key, available, sites }) =>
    (!available && key === 'CH3-' + b) || sites.some(site => site.halogen.element === b)
  );
}

function warningFacts(operations, occurrences) {
  const donors = new Set();
  const bonds = new Map();
  for (const op of operations) {
    if (!op) continue;
    if (op.donorKey && !occurrences.some(({ key }) => key === op.donorKey)) donors.add(op.donorKey);
    if (op.type === 'break' && missingBond(op, occurrences)) bonds.set(JSON.stringify(op.bond), op.bond);
  }
  const sortedBonds = [...bonds.values()].sort(([a, b], [c, d]) => ordinal(a, c) || ordinal(b, d));
  return [
    ...[...donors].sort().map(key => ({ code: 'missing-nucleophile', key })),
    ...sortedBonds.map(bond => ({ code: 'missing-bond', bond }))
  ];
}

function attackingAtom(graph, key) {
  if (graph.charge !== -1) return null;
  if (key === 'OH-') {
    const [atom] = graph.atoms;
    if (graph.atoms.length === 1 && atom.element === 'O' && !graph.bonds.length) return copyAtom(atom);
  } else if (graph.atoms.length === 2 && graph.bonds.length === 1) {
    const carbon = graph.atoms.find(atom => atom.element === 'C');
    const nitrogen = graph.atoms.find(atom => atom.element === 'N');
    if (carbon && nitrogen && graph.bondOrder(carbon.id, nitrogen.id) === 1) return copyAtom(carbon);
  }
  return null;
}

function eligibleMethyl(graph, key, sites) {
  return graph.charge === 0 && graph.atoms.length === 2 && graph.bonds.length === 1 &&
    sites.length === 1 && sites[0].order === 1 && key === 'CH3-' + sites[0].halogen.element;
}

function candidates(occurrences, donorKey, halogen) {
  const donors = [];
  const substrates = [];
  let unavailable = false;
  let ineligible = false;

  for (const { alias, key, graph, available, sites } of occurrences) {
    const matching = halogen ? sites.filter(site => site.halogen.element === halogen) : sites;
    const methylKey = halogen ? key === 'CH3-' + halogen : halogens.some(x => key === 'CH3-' + x);
    // A completely unavailable unknown structure supplies no site evidence.
    // A mismatched graph can reveal relevance, but cannot supply a participant.
    if (!available) {
      if (key === donorKey || methylKey || matching.length) unavailable = true;
      continue;
    }
    if (key === donorKey) {
      const atom = attackingAtom(graph, key);
      if (atom) donors.push({ alias, key, atom });
      else ineligible = true;
    }
    if (methylKey || matching.length) {
      if (eligibleMethyl(graph, key, matching)) substrates.push({ alias, key, ...matching[0] });
      else ineligible = true;
    }
  }
  return { donors, substrates, unavailable, ineligible };
}

function unsupported(reason, warnings, recognized) {
  if (recognized) warnings.push({ code: 'automatic-inference-skipped', reason });
  return { kind: 'unsupported', reason, warnings };
}

function ambiguityGroup(role, transformIndex, participants) {
  return { role, transformIndex, aliases: participants.map(p => p.alias).sort() };
}

function encodable(alias, atoms) {
  return alias.length > 0 && !alias.includes('.') &&
    atoms.every(({ id }) => id.length > 0 && !id.includes('-'));
}

/**
 * Resolve occurrences declared in one parsed step. Every returned value is
 * detached from the step and its borrowed graphs.
 * @param {ResolutionInput} step
 * @param {GraphMap} graphMap
 * @returns {Resolution}
 */
export function resolveTransforms(step, graphMap) {
  const ops = step.transforms;
  if (ops == null || (Array.isArray(ops) && ops.length === 0)) return { kind: 'empty', warnings: [] };
  if (!Array.isArray(ops)) return unsupported('sequence', [], false);

  // Array.from visits holes. A sparse sequence must fail as a whole even
  // when its other members carry valid requests and validation facts.
  const operations = Array.from(ops, describeOperation);
  const forms = operations.filter(op => op?.donorKey);
  const breaks = operations.filter(op => op?.halogen);
  const recognized = forms.length + breaks.length;
  const occurrences = declaredOccurrences(step.species, graphMap);
  const warnings = warningFacts(operations, occurrences);
  if (recognized !== ops.length || forms.length > 1 || breaks.length > 1) {
    return unsupported('sequence', warnings, recognized > 0);
  }

  const [form] = forms;
  const [brk] = breaks;
  const { donors, substrates, unavailable, ineligible } =
    candidates(occurrences, form?.donorKey, brk?.halogen);
  if (unavailable) return unsupported('unavailable-graph', warnings, true);
  if (ineligible) return unsupported('ineligible-structure', warnings, true);

  const roles = [];
  if (form && !donors.length) roles.push('nucleophile');
  if (!substrates.length) roles.push('substrate');

  const formIndex = operations.indexOf(form);
  const groups = [];
  if (donors.length > 1) groups.push(ambiguityGroup('nucleophile', formIndex, donors));
  if (substrates.length > 1) groups.push(ambiguityGroup('substrate', brk ? operations.indexOf(brk) : 0, substrates));
  if (roles.length) return { kind: 'missing', roles, groups, warnings };
  if (groups.length) return { kind: 'ambiguous', groups, warnings };

  const [nucleophile] = donors;
  const [substrate] = substrates;
  if (!encodable(substrate.alias, [substrate.carbon, substrate.halogen]) ||
      (form && !encodable(nucleophile.alias, [nucleophile.atom]))) {
    return unsupported('unaddressable-reference', warnings, true);
  }
  if (!form) return { kind: 'break-only', substrate, warnings };
  if (!brk) return { kind: 'form-only', nucleophile, substrate, warnings };
  return { kind: 'pair', formIndex, nucleophile, substrate, warnings };
}
