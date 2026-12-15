import { moleculeRegistry } from './molecules.js';
import * as geometry from './render-geometry.js';
import { routeStep } from './render-routing.js';

function resolveMol(alias, step) {
  if (!Object.hasOwn(step.species, alias)) return null;
  const molKey = step.species[alias];
  return Object.hasOwn(moleculeRegistry, molKey) ? moleculeRegistry[molKey] : null;
}

function escapeText(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function parseArrowRef(ref) {
  const dotIndex = ref.indexOf('.');

  if (dotIndex === -1) {
    return {
      alias: ref,
      atomLabel: null,
      atomB: null
    };
  }

  const alias = ref.slice(0, dotIndex);
  const atomPart = ref.slice(dotIndex + 1);
  const dashIdx = atomPart.indexOf('-');

  if (dashIdx === -1) {
    return {
      alias,
      atomLabel: atomPart,
      atomB: null
    };
  }

  return {
    alias,
    atomLabel: atomPart.slice(0, dashIdx),
    atomB: atomPart.slice(dashIdx + 1)
  };
}

function buildLaneMap(ast) {
  const map = new Map();
  let i = 0;

  for (const step of ast.steps) {
    for (const mol of Object.values(step.species)) {
      if (!map.has(mol)) {
        map.set(mol, i++);
      }
    }
  }

  return map;
}

function buildRenderEntities(step) {
  const entities = [];

  for (const [alias, molecule] of Object.entries(step.species)) {
    const inferred =
      step.originalSpecies == null
        ? alias.startsWith('inferred_')
        : !Object.hasOwn(step.originalSpecies, alias);

    entities.push({
      alias,
      molecule,

      role: inferred ? 'product' : 'reactant'
    });
  }

  return entities;
}

// Rotate coordinates only. Reconstruct masks and strokes from upright labels
// and the original ordered bond endpoints in the new local frame.
function orient(template, frame) {
  const atoms = Object.entries(template.atoms).map(([key, { x, y }]) => [
    key,
    frame === 'up' ? { x: y, y: -x } : { x: -x, y: -y }
  ]);
  return { ...template, atoms: Object.fromEntries(atoms) };
}

function occurrenceFor(step, id, sourceOrdinal, laneRank, role, frame) {
  const alias = id[1],
    key = step.species[alias];
  const occurrence = {
    id,
    alias,
    key,
    role,
    sourceOrdinal,
    laneRank,
    local: null,
    positioned: null,
    issues: []
  };
  if (typeof key !== 'string') {
    occurrence.issues.push({ code: 'INVALID_KEY' });
    return occurrence;
  }
  try {
    const template = resolveMol(alias, step);
    const local = geometry.localGeometry(id, frame ? orient(template, frame) : template);
    occurrence.local = local;
    occurrence.issues.push(...geometry.intrinsicIssues(local));
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    occurrence.issues.push({ code: error.message });
  }
  return occurrence;
}

function positionOccurrence(original, positions) {
  const occurrence = { ...original, issues: [...original.issues] };
  const { alias, local } = occurrence;
  if (!local) return occurrence;
  try {
    if (!Object.hasOwn(positions, alias) || positions[alias] == null) {
      occurrence.issues.push({ code: 'MISSING_POSITION' });
      return occurrence;
    }
    const { x, y } = positions[alias];
    const placed = geometry.positionGeometry(
      local,
      geometry.point(geometry.grid(x), geometry.grid(y))
    );
    occurrence.positioned = placed;
    occurrence.byAtom = new Map(placed.atoms.map((a) => [a.id[1], a]));
    occurrence.edges = new Map(placed.atoms.map((a) => [a.id, new Map()]));
    for (const bond of placed.bonds) {
      occurrence.edges.get(bond.a).set(bond.b, bond);
      occurrence.edges.get(bond.b).set(bond.a, bond);
    }
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    occurrence.issues.push({ code: error.message });
  }
  return occurrence;
}

function locate(raw, arrowId, end, eligible, byAlias) {
  if (typeof raw !== 'string') return { code: 'INVALID_REFERENCE' };
  const { alias, atomLabel: first, atomB: second } = parseArrowRef(raw);
  const selector = { arrowId, end, raw, alias, first, second };
  if (!Object.hasOwn(eligible, alias)) return { selector, code: 'MISSING_ALIAS' };
  const occurrence = byAlias.get(alias);
  if (!occurrence) return { selector, code: 'MISSING_POSITION' };
  if (occurrence.key !== eligible[alias]) return { selector, code: 'INCONSISTENT_KEY' };
  if (occurrence.issues.some((issue) => issue.code === 'MISSING_POSITION')) {
    return { selector, code: 'MISSING_POSITION' };
  }
  if (occurrence.issues.length) return { selector, code: 'INVALID_OCCURRENCE' };
  const { id: occurrenceId, positioned, byAtom, edges } = occurrence;
  const site = { selector, occurrenceId, legacyReason: null };
  const { fallback, atoms, origin } = positioned;
  if (fallback)
    return {
      ...site,
      kind: 'fallback',
      effectiveId: fallback.owner,
      nominal: origin,
      faceBox: fallback.reservation,
      legacyReason: 'LEGACY_TEXT'
    };
  const a = byAtom.get(first),
    b = byAtom.get(second);
  if (a && b) {
    const edge = edges.get(a.id).get(b.id);
    if (edge) return { ...site, kind: 'bond', effectiveId: edge.id, nominal: edge.midpoint, edge };
    // Keep the ordered pair even where its midpoint coincides with an atom.
    try {
      return {
        ...site,
        kind: 'legacyPoint',
        effectiveId: [a.id, b.id],
        nominal: geometry.midpoint(a.center, b.center),
        legacyReason: 'LEGACY_PAIR'
      };
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      return { selector, code: error.message };
    }
  }
  const atom = a ?? atoms[0];
  const legacyReason =
    first !== null && !a ? 'LEGACY_FIRST' : second !== null ? 'LEGACY_SINGLE' : null;
  return {
    ...site,
    kind: 'atom',
    effectiveId: atom.id,
    nominal: atom.center,
    faceBox: atom.label.reservation,
    legacyReason
  };
}

function bindArrows(step, stepIndex, byAlias) {
  const eligible = step.originalSpecies ?? step.species;
  const intents = [],
    skips = [],
    issues = [],
    incidence = new Map();
  function register(site) {
    // Legacy points carry no physical contact identity or stroke privileges.
    if (site.kind === 'legacyPoint') return;
    if (!incidence.has(site.effectiveId)) incidence.set(site.effectiveId, []);
    incidence.get(site.effectiveId).push(site.selector);
  }
  for (const [index, arrow] of step.arrows.entries()) {
    const id = [stepIndex, index];
    const rawFrom = arrow?.from,
      rawTo = arrow?.to;
    const context = { id, rawFrom, rawTo };
    if (!isRecord(arrow)) {
      issues.push({ ...context, code: 'INVALID_ARROW', severity: 'error' });
      continue;
    }
    if (!rawFrom || !rawTo) {
      const skip = { ...context, code: 'MISSING_ENDPOINT', end: rawFrom ? 'to' : 'from' };
      skips.push(skip);
      issues.push({ ...skip, severity: 'warning' });
      continue;
    }
    const source = locate(rawFrom, id, 'from', eligible, byAlias);
    const target = locate(rawTo, id, 'to', eligible, byAlias);
    let blocked = false;
    for (const [end, site] of [
      ['from', source],
      ['to', target]
    ]) {
      const code = site.code ?? site.legacyReason;
      if (!code) continue;
      const omission = code === 'MISSING_ALIAS' || code === 'MISSING_POSITION';
      const issue = {
        ...context,
        end,
        code,
        selector: site.selector,
        effectiveId: site.effectiveId,
        severity: omission || site.legacyReason ? 'warning' : 'error'
      };
      issues.push(issue);
      if (omission && !blocked) skips.push(issue);
      if (site.code) blocked = true;
    }
    if (blocked) continue;
    const { from, to, ...inputFlags } = arrow;
    intents.push({ id, source, target, inputFlags });
    register(source);
    register(target);
  }
  return { intents, skips, issues, incidence };
}

// Origins, pitches and reservation limits use integer thousandths.
function preferred(i, horizontal) {
  return geometry.point(120000 + 260000 * i, 140000 + (horizontal ? 0 : 240000 * i));
}

function localStep(step, index, lanes, frame) {
  return buildRenderEntities(step)
    .map(({ alias, molecule, role }, i) =>
      occurrenceFor(step, [index, alias], i, lanes.get(molecule), role, frame)
    )
    .sort((a, b) => a.laneRank - b.laneRank || a.sourceOrdinal - b.sourceOrdinal);
}

function place(local, horizontal, trial, origin, oriented = false) {
  const pad = trial * 24000,
    gap = 18000 + pad;
  const positions = Object.create(null);
  let prior = null,
    high = null,
    bottom = null;
  for (const role of ['reactant', 'product']) {
    const product = role === 'product',
      vertical = product || horizontal;
    if (!horizontal && product) {
      prior = null;
      high = null;
    }
    let first = true;
    for (const o of local) {
      if (o.role !== role || !o.local) continue;
      const b = o.local.envelope;
      const low = vertical ? b.top : b.left;
      let offset = 0;
      if (prior !== null) {
        const pitch = product && first ? 400000 : vertical && !oriented ? 100000 : 180000;
        offset = Math.max(prior + pitch + pad, high + gap - low);
      } else if (product) {
        offset = (horizontal ? 300000 : 120000) + pad;
        if (bottom !== null) offset = Math.max(offset, bottom + gap - low);
      }
      const x = horizontal ? 0 : product ? 450000 : offset,
        y = vertical ? offset : 0;
      positions[o.alias] = { x: (origin.x + x) / 1000, y: (origin.y + y) / 1000 };
      const end = offset + (vertical ? b.bottom : b.right);
      high = high === null ? end : Math.max(high, end);
      if (!product) bottom = bottom === null ? y + b.bottom : Math.max(bottom, y + b.bottom);
      prior = offset;
      first = false;
    }
  }
  return positions;
}

function inventoryStep(
  step,
  stepIndex,
  laneMap,
  positions,
  local = localStep(step, stepIndex, laneMap)
) {
  const byAlias = new Map(),
    issues = [];
  for (const original of local) {
    const occurrence = positionOccurrence(original, positions);
    const { alias } = occurrence;
    byAlias.set(alias, occurrence);
    for (const issue of occurrence.issues)
      issues.push({ ...issue, occurrenceId: occurrence.id, severity: 'error' });
  }
  // A conflicting display key is invalid even if no arrow names it.
  for (const [alias, occurrence] of byAlias) {
    if (
      step.originalSpecies != null &&
      Object.hasOwn(step.originalSpecies, alias) &&
      step.originalSpecies[alias] !== occurrence.key
    ) {
      issues.push({ code: 'INCONSISTENT_KEY', occurrenceId: occurrence.id, severity: 'error' });
    }
  }
  const occurrences = [...byAlias.values()];
  const occupied = occurrences.flatMap((o) => o.positioned?.occupied ?? []);
  const binding = bindArrows(step, stepIndex, byAlias);
  issues.push(...binding.issues);
  return {
    stepIndex,
    byAlias,
    occurrences,
    occupied,
    envelope: geometry.union(occupied.map((o) => o.bounds)),
    binding,
    issues
  };
}

function isRecord(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

// Build the first placement once. Private inspection uses the preferred
// scene origins. Production routes in step space before packing.
function buildInventory(mechanism, horizontal = false, relative = false) {
  const input = mechanism?.steps;
  if (
    !Array.isArray(input) ||
    Array.from(input).some(
      (step) =>
        !isRecord(step?.species) ||
        !Array.isArray(step.arrows) ||
        (step.originalSpecies != null && !isRecord(step.originalSpecies))
    )
  ) {
    return { ok: false, steps: [], issues: [{ code: 'INVALID_INPUT', severity: 'error' }] };
  }
  const lanes = buildLaneMap(mechanism);

  const steps = input.map((step, i) => {
    const local = localStep(step, i, lanes);
    const origin = relative ? geometry.point(0, 0) : preferred(i, horizontal);
    return inventoryStep(step, i, lanes, place(local, horizontal, 0, origin), local);
  });
  const issues = steps.flatMap((s) =>
    s.issues.map((issue) => ({ ...issue, stepIndex: s.stepIndex }))
  );
  return { ok: !issues.some((i) => i.severity === 'error'), steps, issues, lanes };
}

// Depth-three dyadic hulls are exact in binary at the grid ceiling.
// Round their extrema outward before selecting the next grid origin.
function paintBounds(step, routes) {
  const boxes = [step.envelope];
  for (const { shaft, head } of routes) {
    for (const piece of shaft) {
      let cells = [piece];
      if (piece.kind === 'cubic')
        for (let d = 0; d < 3; d++) cells = cells.flatMap((c) => geometry.subdivide(c));
      for (const cell of cells)
        for (const p of cell.points) {
          const x = Number(p.x) / Number(cell.den),
            y = Number(p.y) / Number(cell.den);
          boxes.push(
            geometry.box(
              Math.floor(x) - 800,
              Math.floor(y) - 800,
              Math.ceil(x) + 800,
              Math.ceil(y) + 800
            )
          );
        }
    }
    for (const { x, y } of head.vertices) boxes.push(geometry.box(x, y, x, y));
  }
  return geometry.union(boxes);
}

// Complete the same diagnostic shape for scene errors, skips and router failures.
function diagnostic(issue) {
  return {
    stepIndex: null,
    arrowIndex: null,
    endpoint: null,
    effectiveSites: null,
    obstacleOwner: null,
    placement: null,
    attempts: 0,
    countsByReason: {},
    firstBlockers: {},
    ...issue,
    rawFrom: issue.rawFrom ?? null,
    rawTo: issue.rawTo ?? null
  };
}

function message(issue) {
  const where = issue.stepIndex == null ? '' : ' step ' + (issue.stepIndex + 1);
  const arrow = issue.arrowIndex == null ? '' : ' arrow ' + (issue.arrowIndex + 1);
  return '[mechlang] ' + issue.code + where + arrow + ' — ' + issue.reason;
}
export class RenderGeometryError extends Error {
  constructor(issue, issues, attempts = []) {
    super(message(issue));
    this.name = 'RenderGeometryError';
    this.code = issue.code;
    this.issue = diagnostic(issue);
    this.issues = [...issues, this.issue];
    this.attempts = attempts;
  }
}

function warningsFor(step) {
  const warnings = [];
  const sites = new Map(
    step.binding.intents.map((i) => [i.id, [i.source.effectiveId, i.target.effectiveId]])
  );
  for (const issue of step.binding.issues) {
    if (issue.severity !== 'warning') continue;
    const missing = ['MISSING_POSITION', 'MISSING_ALIAS'].includes(issue.code);
    const code = missing ? 'UNRESOLVED_ALIAS' : issue.code;
    const raw = issue.end === 'from' ? issue.rawFrom : issue.rawTo;
    const reason =
      code === 'MISSING_ENDPOINT'
        ? 'skipping malformed arrow with missing endpoint'
        : issue.end +
          ' ' +
          JSON.stringify(raw) +
          (missing ? ' omitted' : ' resolves to ' + JSON.stringify(issue.effectiveId));
    warnings.push(
      diagnostic({
        effectiveSites: sites.get(issue.id) ?? null,
        ...issue,
        code,
        stepIndex: step.stepIndex,
        arrowIndex: issue.id[1],
        endpoint: issue.end,
        reason
      })
    );
  }
  return warnings;
}

function retryable(step, issue) {
  if (['INVALID_GEOMETRY', 'BOUNDS', 'PORT_CAPACITY'].includes(issue.code)) return false;
  const intent = step.binding.intents.find((i) => i.id[1] === issue.arrowIndex);
  if (issue.code === 'COINCIDENT') return intent.source.occurrenceId !== intent.target.occurrenceId;
  if (issue.code === 'LEGACY_UNDRAWABLE') {
    const site = issue.endpoint === 'from' ? intent.source : intent.target;
    const owner = step.byAlias.get(site.occurrenceId[1]);
    const { x, y } = site.nominal;
    if (
      owner.positioned.occupied.some(
        ({ kind, bounds: b }) =>
          kind !== 'stroke' && x >= b.left && x <= b.right && y >= b.top && y <= b.bottom
      )
    )
      return false;
  }
  return step.occurrences.length > 1;
}

// Check the positioned envelopes, including the row-to-product boundary.
// A running high edge for each role suffices even for overhanging labels.
function overlap(step, horizontal, gap) {
  let right = -Infinity,
    bottom = -Infinity;
  for (const role of ['reactant', 'product']) {
    for (const o of step.occurrences) {
      if (o.role !== role || !o.positioned) continue;
      const b = o.positioned.envelope;
      if (horizontal || role === 'product') {
        if (b.top < bottom + gap) return o.id;
      } else if (b.left < right + gap) return o.id;
      right = Math.max(right, b.right);
      bottom = Math.max(bottom, b.bottom);
    }
  }
  return null;
}

// Match the four transfers by bound identities, independent of arrow order,
// spelling of either bond, aliases and provenance. Only the final trial
// may change, after two failures during joint assignment.
function canOrient(step, attempts) {
  const { occurrences, binding } = step;
  const [first, second] = occurrences;
  if (
    attempts.length !== 2 ||
    !attempts.every(
      (a) =>
        a.code === 'ARROW_CONFLICT' ||
        (a.code === 'SEARCH_LIMIT' && a.reason === 'EXTENSION_LIMIT')
    ) ||
    occurrences.length !== 2 ||
    first.key !== second.key ||
    occurrences.some((o) => o.role !== 'reactant') ||
    binding.skips.length ||
    binding.intents.length !== 4
  )
    return false;

  const { atoms, bonds, charge } = first.local;
  if (
    charge ||
    atoms.length !== 3 ||
    bonds.length !== 2 ||
    atoms[0].center.x !== 0 ||
    atoms.some((a, i) => a.center.y !== 0 || (i && a.center.x <= atoms[i - 1].center.x))
  )
    return false;

  const [a, b, c] = first.positioned.atoms;
  const [d, e, f] = second.positioned.atoms;
  const single = first.edges.get(a.id).get(b.id);
  const source = first.edges.get(b.id).get(c.id);
  const target = second.edges.get(e.id).get(f.id);
  if (single?.order !== 1 || source?.order !== 2 || target?.order !== 2) return false;

  return [
    [a.id, e.id],
    [b.id, target.id],
    [source.id, d.id],
    [source.id, target.id]
  ].every(([from, to]) =>
    binding.intents.some(
      (i) =>
        !i.source.legacyReason &&
        !i.target.legacyReason &&
        i.source.effectiveId === from &&
        i.target.effectiveId === to
    )
  );
}

// Only retry genuine bond transfers with normals along the stacking axis.
// Use the recorded owner tuple, never the diagnostic message.
function obstructedStack(step, attempts) {
  const { occurrences, binding } = step;
  const { intents } = binding;
  if (
    attempts.length !== 2 ||
    binding.skips.length ||
    !occurrences.length ||
    !occurrences.every((o) => {
      const { atoms, bonds, charge } = o.local;
      return (
        o.role === 'reactant' && o.key === occurrences[0].key && !charge &&
        atoms.length === 2 && bonds.length === 1 &&
        atoms[0].center.y === atoms[1].center.y && atoms[0].center.x < atoms[1].center.x
      );
    }) ||
    !intents.every(({ source, target }) =>
      source.kind === 'bond' && target.kind === 'bond' &&
      source.occurrenceId !== target.occurrenceId
    )
  ) return false;

  const [first, second] = intents;
  if (intents.length === 2 && occurrences.length === 2) {
    return (
      attempts.every((a) => a.code === 'ARROW_CONFLICT') &&
      first.source.edge.order === 2 &&
      first.source.effectiveId === second.source.effectiveId &&
      first.target.effectiveId === second.target.effectiveId
    );
  }
  if (intents.length !== 1) return false;
  const index = (id) => occurrences.findIndex((o) => o.alias === id?.[1]);
  const from = index(first.source.occurrenceId);
  const to = index(first.target.occurrenceId);
  return attempts.every((a) => {
    const hit = a.firstBlockers?.DISTANCE;
    const obstacle = index(hit?.owner?.[0]?.[0]);
    return (
      a.code === 'NO_CLEAR_ROUTE' && a.arrowIndex === first.id[1] &&
      hit?.part === 'main' && obstacle > Math.min(from, to) && obstacle < Math.max(from, to)
    );
  });
}

function finalFrame(step, attempts, horizontal) {
  if (canOrient(step, attempts)) return { frame: horizontal ? 'up' : 'left', joint: true };
  if (horizontal && obstructedStack(step, attempts)) return { frame: 'up', joint: false };
  return null;
}

function routePlacement(input, initial, lanes, horizontal, warnings) {
  const local = initial.occurrences;
  const attempts = [];
  let step = initial;
  for (let trial = 0; trial <= 2; trial++) {
    const retry = trial === 2 ? finalFrame(initial, attempts, horizontal) : null;
    if (trial) {
      const current = retry
        ? localStep(input, initial.stepIndex, lanes, retry.frame)
        : local;
      const positions = place(current, horizontal, trial, geometry.point(0, 0), Boolean(retry));
      step = inventoryStep(input, initial.stepIndex, lanes, positions, current);
    }
    const collision =
      !step.issues.some((i) => i.severity === 'error') &&
      overlap(step, horizontal, 18000 + trial * 24000);
    if (collision) {
      attempts.push(
        diagnostic({
          code: 'OVERLAP',
          severity: 'error',
          stepIndex: step.stepIndex,
          placement: trial,
          obstacleOwner: collision,
          reason: 'Insufficient species separation'
        })
      );
      continue;
    }
    const result = routeStep(step, retry?.joint);
    if (result.ok)
      return {
        step,
        routes: result.routes,
        trial,
        attempts,
        bounds: paintBounds(step, result.routes)
      };
    const { arrows, assignment, budget, extensions } = result.stats;
    const firstBlockers = {};
    for (const phase of [...arrows, assignment]) {
      for (const [reason, blocker] of Object.entries(phase.firstBlockers)) {
        firstBlockers[reason] ??= { id: phase.id, ...blocker };
      }
    }
    const issue = diagnostic({
      ...result.issue,
      placement: trial,
      firstBlockers,
      extensions,
      probes: result.stats.probes,
      visits: budget.visits
    });
    if (issue.reason === 'OFF_GRID_OR_RANGE') issue.code = 'BOUNDS';
    attempts.push(issue);
    if (!retryable(step, issue)) break;
  }
  const priority = ['SEARCH_LIMIT', 'UNCERTAIN', 'LEGACY_UNDRAWABLE'];
  const last = attempts.at(-1);
  const primary =
    priority.map((code) => attempts.find((a) => a.code === code)).find(Boolean) ?? last;
  throw new RenderGeometryError({ ...primary, placement: last.placement }, warnings, attempts);
}

function viewport(bounds) {
  if (!bounds) return '0 0 160 160';
  const x = Math.floor(bounds.left / 1000) - 80,
    y = Math.floor(bounds.top / 1000) - 80;
  const width = Math.ceil(bounds.right / 1000) + 80 - x,
    height = Math.ceil(bounds.bottom / 1000) + 80 - y;
  if (width <= 0 || height <= 0 || [x, y, width, height].some((n) => Math.abs(n) > 1000000))
    throw new RangeError('VIEWPORT_RANGE');
  if (
    x * 1000 > bounds.left - 80000 ||
    y * 1000 > bounds.top - 80000 ||
    (x + width) * 1000 < bounds.right + 80000 ||
    (y + height) * 1000 < bounds.bottom + 80000
  )
    throw new RangeError('VIEWPORT_CONTAINMENT');
  return [x, y, width, height].join(' ');
}

function layout(mechanism, horizontal, warnings) {
  const scene = buildInventory(mechanism, horizontal, true);
  if (!scene.ok && !scene.steps.length)
    throw new RenderGeometryError(
      { code: 'INVALID_GEOMETRY', severity: 'error', reason: 'INVALID_INPUT' },
      warnings
    );
  const steps = [];
  let high = null,
    previous = null;
  for (const initial of scene.steps) {
    const i = initial.stepIndex;
    warnings.push(...warningsFor(initial));
    const drawing = routePlacement(mechanism.steps[i], initial, scene.lanes, horizontal, warnings);
    const { bounds } = drawing;
    const p = preferred(i, horizontal);
    let offset = horizontal ? p.x : p.y;
    if (previous !== null) offset = Math.max(offset, previous + (horizontal ? 260000 : 240000));
    if (bounds && high !== null)
      offset = Math.max(offset, high + 18000 - (horizontal ? bounds.left : bounds.top));
    const shift = geometry.vector(horizontal ? offset : p.x, horizontal ? p.y : offset);
    const paint = geometry.translateBox(bounds, shift);
    if (paint) {
      const end = horizontal ? paint.right : paint.bottom;
      high = high === null ? end : Math.max(high, end);
    }
    previous = offset;
    steps.push({ ...drawing, shift, paint });
  }
  return { steps, viewBox: viewport(geometry.union(steps.map((s) => s.paint))) };
}

function renderMolecule(positioned, shift) {
  const body = [];
  for (const item of positioned.occupied) {
    const p = item.primitive;
    if (item.kind === 'stroke') {
      const a = geometry.add(p.p, shift),
        b = geometry.add(p.q, shift);
      body.push(
        '<line x1="' +
          a.x / 1000 +
          '" y1="' +
          a.y / 1000 +
          '" x2="' +
          b.x / 1000 +
          '" y2="' +
          b.y / 1000 +
          '" stroke="black" stroke-width="1.5" stroke-linecap="butt"/>'
      );
      continue;
    }
    const { x, y } = geometry.add(p.at, shift);
    if (p.whiteMask) {
      const b = geometry.translateBox(p.whiteMask, shift);
      body.push(
        '<rect x="' +
          b.left / 1000 +
          '" y="' +
          b.top / 1000 +
          '" width="' +
          (b.right - b.left) / 1000 +
          '" height="18" fill="white"/>'
      );
    }
    const style = p.whiteMask
      ? ' text-anchor="middle" dominant-baseline="middle"'
      : p.kind === 'fallback'
      ? ' fill="red"'
      : '';
    body.push(
      '<text x="' +
        x / 1000 +
        '" y="' +
        y / 1000 +
        '" font-family="sans-serif" font-size="' +
        p.fontSize +
        '"' +
        style +
        '>' +
        escapeText(p.literal) +
        '</text>'
    );
  }
  return body.join('\n');
}

function renderPath(route, shift) {
  function coord(p) {
    const { x, y } = geometry.add(p, shift);
    return x / 1000 + ' ' + y / 1000;
  }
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
function marker(h) {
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
function serialize({ viewBox, steps }) {
  const heads = new Map(),
    body = [];
  for (const { step, shift, routes } of steps) {
    for (const o of step.occurrences) body.push(renderMolecule(o.positioned, shift));
    for (const route of routes) {
      heads.set(route.head.scale, route.head);
      body.push(renderPath(route, shift));
    }
  }
  const defs = [1, 0.75]
    .filter((scale) => heads.has(scale))
    .map((scale) => marker(heads.get(scale)));
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + viewBox + '">',
    ...(defs.length ? ['<defs>', ...defs, '</defs>'] : []),
    ...body,
    '</svg>',
    ''
  ].join('\n');
}

export function render(mechanism, horizontal = false) {
  const warnings = [];
  try {
    return serialize(layout(mechanism, horizontal, warnings));
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    throw new RenderGeometryError(
      { code: 'BOUNDS', severity: 'error', reason: error.message },
      warnings
    );
  } finally {
    // The initial binding is visited once in source order, never per trial.
    for (const issue of warnings)
      console.warn(
        issue.code === 'MISSING_ENDPOINT' ? '[mechlang] ' + issue.reason : message(issue)
      );
  }
}
