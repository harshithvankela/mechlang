import {
  contactAt,
  dot,
  normal,
  norm2,
  subtract,
  headAt,
  certifyTransfer,
  certifyBetween,
  placementBudget
} from './render-geometry.js';

export function contacts(site, step) {
  const count =
    site.kind === 'legacyPoint' ? 1 : step.binding.incidence.get(site.effectiveId)?.length;
  if (!count || count > (site.kind === 'bond' ? 2 : 4)) return [];
  const ports = site.kind === 'bond' && count === 2 ? [-1600, 1600] : [0];
  const sides = site.kind === 'bond' ? [1, -1] : [0, 1, 2, 3];
  const result = [];
  for (const axialOffset of ports) {
    for (const side of sides) {
      const option = contactAt(site, step, axialOffset, side);
      if (option) result.push({ ...option, ordinal: result.length });
    }
  }
  return result;
}

// M4b. One call covers one fixed placement. Never alter the M3 inventory.
function forward(delta, direction) {
  return dot(delta, direction) > 0n && dot(delta, normal(direction)) === 0n;
}

// Validate the whole proposed net in certifyTransfer. An out-of-range
// handle rejects just that choice, leaving shorter choices available.
function control(p, direction, h) {
  return { x: p.x + h * direction.dx, y: p.y + h * direction.dy };
}

function* candidates(intent, step) {
  const sources = contacts(intent.source, step),
    targets = contacts(intent.target, step);
  const distance2 = norm2(subtract(intent.target.nominal, intent.source.nominal));
  const scales = distance2 < 50000n ** 2n ? [1, 0.75] : [1];
  const handles = [12000, 24000, 48000, 84000].filter(
    (h) => h <= 24000 || BigInt(h) ** 2n <= distance2
  );
  for (const scale of scales)
    for (const source of sources)
      for (const target of targets) {
        const S = source.endpoint;
        const B = headAt(target.endpoint, target.direction, scale).base;
        const span = subtract(B, S);
        const common = { source, target, scale };
        if (forward(span, source.direction) && forward(span, target.direction)) {
          yield { ...common, handle: 0, controls: [S, B] };
        }
        for (const handle of handles) {
          const P = control(S, source.direction, handle);
          const Q = control(B, target.direction, -handle);
          yield { ...common, handle, controls: [S, P, Q, B] };
        }
      }
}

function score(choice, head, ordinal) {
  const polygon = [...choice.controls, head.end, head.tip];
  let length = 0;
  for (let i = 1; i < polygon.length; i++) {
    const { dx, dy } = subtract(polygon[i], polygon[i - 1]);
    length += Math.abs(dx) + Math.abs(dy);
  }
  return [
    choice.scale === 1 ? 0 : 1,
    length,
    choice.handle,
    choice.source.ordinal,
    choice.target.ordinal,
    ordinal
  ];
}
function compareScores(a, b) {
  for (let i = 0; i < a.score.length; i++) {
    const delta = a.score[i] - b.score[i];
    if (delta) return delta;
  }
  return 0;
}

function recordRejection(stats, phase, result, detail) {
  const reason = result.reason;
  stats.countsByReason[reason] = (stats.countsByReason[reason] ?? 0) + 1;
  phase.firstBlockers[reason] ??= {
    ...detail,
    status: result.status,
    part: result.part ?? null,
    owner: result.owner ?? null
  };
  if (result.status === 'unresolved') stats.unresolved++;
}

function routesFor(step, intent, budget, stats) {
  const list = [];
  const row = {
    id: intent.id,
    generated: 0,
    lines: 0,
    full: 0,
    accepted: 0,
    visits: 0,
    firstBlockers: {}
  };
  stats.arrows.push(row);
  const start = budget.visits;
  for (const choice of candidates(intent, step)) {
    const ordinal = row.generated++;
    stats.generated++;
    if (choice.handle === 0) row.lines++;
    if (choice.scale === 1) row.full++;
    const result = certifyTransfer(step, intent, choice, budget);
    if (result.status !== 'clear') {
      recordRejection(stats, row, result, { ordinal });
      if (budget.exhausted) break;
      continue;
    }
    const { route } = result;
    list.push({
      ...route,
      id: intent.id,
      intent,
      controls: choice.controls,
      score: score(choice, route.head, ordinal)
    });
  }
  row.visits = budget.visits - start;
  row.accepted = list.length;
  return list.sort(compareScores);
}

// A prefix stop is internal. Only the shared work and visit ceilings
// produce public limits. Never rebuild incidence for a reduced domain.
const PREFIX_STOP = Symbol('prefix');

function assign(lists, budget, stats, joint) {
  // Smallest ordered prefix preserving all prior mixed SVG bytes in the
  // compatibility corpus. This is a policy cutoff, not a completeness bound.
  const stop = joint ? Math.min(2378, stats.extensionLimit) : stats.extensionLimit;
  const routes = orderedSearch(lists, budget, stats, stop);
  if (routes !== PREFIX_STOP) return routes;
  stats.assignment.handoff = stats.extensions;
  return forwardSearch(lists, budget, stats);
}

function debit(stats, field) {
  if (stats.extensions + stats.probes >= stats.extensionLimit) {
    stats.limit = 'EXTENSION_LIMIT';
    return false;
  }
  stats[field]++;
  return true;
}

// Only the live flags change. A frame owns every deletion since its mark.
// All live candidates have passed checks against every selected variable.
function forwardSearch(lists, budget, stats, certify = certifyBetween) {
  const live = lists.map((list) => new Uint8Array(list.length).fill(1));
  const sizes = lists.map((list) => list.length);
  const selected = Array(lists.length);
  const trail = [];
  const stack = [];

  function pushFrame() {
    let i = -1;
    for (let j = 0; j < lists.length; j++) {
      if (!selected[j] && (i < 0 || sizes[j] < sizes[i])) i = j;
    }
    stack.push({ i, next: 0, mark: trail.length });
  }

  function propagate(i, choice) {
    for (let j = 0; j < lists.length; j++) {
      if (selected[j]) continue;
      for (let k = 0; k < lists[j].length; k++) {
        if (!live[j][k]) continue;
        if (!debit(stats, 'probes')) return false;
        const other = lists[j][k];
        const prior = i < j ? choice : other;
        const later = i < j ? other : choice;
        stats.assignment.pairChecks++;
        const result = certify(prior, later, budget);
        if (result.status === 'clear') continue;
        recordRejection(stats, stats.assignment, result, {
          id: later.id,
          ordinal: later.score[5],
          priorId: prior.id,
          priorOrdinal: prior.score[5]
        });
        if (budget.exhausted) return false;
        live[j][k] = 0;
        sizes[j]--;
        trail.push([j, k]);
      }
      if (!sizes[j]) return false;
    }
    return true;
  }

  pushFrame();
  while (stack.length) {
    const frame = stack.at(-1);
    const { i, mark } = frame;
    if (selected[i]) {
      selected[i] = undefined;
      stats.backtracks++;
      while (trail.length > mark) {
        const [j, k] = trail.pop();
        live[j][k] = 1;
        sizes[j]++;
      }
    }
    while (frame.next < lists[i].length && !live[i][frame.next]) frame.next++;
    if (frame.next === lists[i].length) {
      stack.pop();
      continue;
    }
    if (!debit(stats, 'extensions')) return null;
    selected[i] = lists[i][frame.next++];
    if (stack.length === lists.length) return selected;
    if (propagate(i, selected[i])) pushFrame();
    else if (stats.limit || budget.exhausted) return null;
  }
  return null;
}

// next[i] is the first untried rank at depth i for the current prefix.
// All selected predecessors remain certified while this prefix is retained.
function orderedSearch(lists, budget, stats, stop) {
  const next = Array(lists.length).fill(0),
    selected = [];
  while (selected.length < lists.length) {
    const i = selected.length;
    if (next[i] === lists[i].length) {
      if (!i) return null;
      next[i] = 0;
      selected.pop();
      stats.backtracks++;
      continue;
    }
    if (stats.extensions === stop && stop < stats.extensionLimit) return PREFIX_STOP;
    if (!debit(stats, 'extensions')) return null;
    const candidate = lists[i][next[i]++];
    let accepted = true;
    for (const prior of selected) {
      stats.assignment.pairChecks++;
      const result = certifyBetween(prior, candidate, budget);
      if (result.status !== 'clear') {
        recordRejection(stats, stats.assignment, result, {
          id: candidate.id,
          ordinal: candidate.score[5],
          priorId: prior.id,
          priorOrdinal: prior.score[5]
        });
        if (budget.exhausted) return null;
        accepted = false;
        break;
      }
    }
    if (accepted) selected.push(candidate);
  }
  return selected;
}

function failure(step, stats, code, reason, intent = null, site = null, owner = null) {
  const issue = {
    code,
    severity: 'error',
    stepIndex: step.stepIndex,
    arrowIndex: intent?.id[1] ?? null,
    endpoint: site?.selector.end ?? null,
    rawFrom: intent?.source.selector.raw ?? null,
    rawTo: intent?.target.selector.raw ?? null,
    effectiveSites: intent ? [intent.source.effectiveId, intent.target.effectiveId] : null,
    obstacleOwner: owner,
    placement: 0,
    attempts: stats.generated,
    countsByReason: stats.countsByReason,
    reason
  };
  return { ok: false, issue, stats };
}

function localFailure(step, stats, intent) {
  const { firstBlockers, generated } = stats.arrows.at(-1);
  if (Object.values(firstBlockers).some((b) => b.status === 'unresolved'))
    return failure(step, stats, 'UNCERTAIN', 'Unresolved local predicate', intent);
  const point = [intent.source, intent.target].find((site) => site.kind === 'legacyPoint');
  if (point)
    return failure(
      step,
      stats,
      'LEGACY_UNDRAWABLE',
      'No certified path at the retained legacy point',
      intent,
      point
    );
  const obstacle = firstBlockers.DISTANCE ?? firstBlockers.HEAD_STRIP;
  const code = obstacle || !generated ? 'NO_CLEAR_ROUTE' : 'SHORT_OR_DEGENERATE';
  return failure(
    step,
    stats,
    code,
    'No certified local choice',
    intent,
    null,
    obstacle?.owner ?? null
  );
}

export function routeStep(step, joint = false) {
  const { intents, skips } = step.binding;
  const budget = placementBudget(intents.length);
  const stats = {
    arrows: [],
    generated: 0,
    extensions: 0,
    probes: 0,
    extensionLimit: 640 * Math.max(1, intents.length),
    backtracks: 0,
    unresolved: 0,
    limit: null,
    budget,
    countsByReason: {},
    assignment: { pairChecks: 0, firstBlockers: {} }
  };
  const invalid = step.issues.find((issue) => issue.severity === 'error');
  if (invalid) {
    const result = failure(
      step,
      stats,
      'INVALID_GEOMETRY',
      invalid.code,
      null,
      null,
      invalid.occurrenceId ?? null
    );
    const issue = result.issue;
    issue.arrowIndex = invalid.id?.[1] ?? null;
    issue.endpoint = invalid.end ?? null;
    issue.rawFrom = invalid.rawFrom ?? null;
    issue.rawTo = invalid.rawTo ?? null;
    return result;
  }
  for (const intent of intents) {
    for (const site of [intent.source, intent.target]) {
      const uses = step.binding.incidence.get(site.effectiveId);
      if (uses?.length > (site.kind === 'bond' ? 2 : 4))
        return failure(step, stats, 'PORT_CAPACITY', 'Too many incidences', intent, site);
    }
    if (!norm2(subtract(intent.source.nominal, intent.target.nominal))) {
      return failure(step, stats, 'COINCIDENT', 'Coincident nominal sites', intent);
    }
  }
  const lists = [];
  for (const intent of intents) {
    let list;
    try {
      list = routesFor(step, intent, budget, stats);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      return failure(step, stats, 'BOUNDS', error.message, intent);
    }
    if (budget.exhausted) {
      stats.limit = 'PLACEMENT_LIMIT';
      return failure(step, stats, 'SEARCH_LIMIT', stats.limit, intent);
    }
    if (!list.length) return localFailure(step, stats, intent);
    lists.push(list);
  }
  const beforeAssignment = budget.visits;
  const routes = assign(lists, budget, stats, joint);
  stats.assignment.visits = budget.visits - beforeAssignment;
  if (!routes) {
    if (budget.exhausted) stats.limit = 'PLACEMENT_LIMIT';
    if (stats.limit) return failure(step, stats, 'SEARCH_LIMIT', stats.limit);
    if (stats.unresolved)
      return failure(step, stats, 'UNCERTAIN', 'Unresolved predicate during search');
    return failure(step, stats, 'ARROW_CONFLICT', 'No compatible tuple of certified choices');
  }
  stats.selected = routes.map((r, i) => ({ id: r.id, rank: lists[i].indexOf(r), score: r.score }));
  return { ok: true, routes, skips, stats };
}
