import { resolveTransforms } from './transform-resolution.js';

const skippedReasons = Object.freeze({
  sequence: 'unsupported transform sequence.',
  'unavailable-graph': 'required or potentially relevant molecular graph is unavailable.',
  'ineligible-structure': 'molecular structure is outside supported inference rules.',
  'unaddressable-reference': 'participant or atom reference cannot be encoded.'
});

function warningMessage(fact) {
  switch (fact.code) {
    case 'missing-nucleophile':
      return `[mechlang] transform requires ${fact.key} nucleophile but none was found.`;
    case 'missing-bond':
      return `[mechlang] break transform references missing bond ${fact.bond.join('-')}.`;
    case 'automatic-inference-skipped':
      if (!Object.hasOwn(skippedReasons, fact.reason)) {
        throw new Error(`Unknown inference skip reason: ${fact.reason}`);
      }
      return `[mechlang] Automatic inference skipped: ${skippedReasons[fact.reason]}`;
    default:
      throw new Error(`Unknown transform warning: ${fact.code}`);
  }
}

export function emitTransformWarnings(resolution) {
  switch (resolution.kind) {
    case 'missing':
    case 'unsupported':
      // The resolver already deduplicates and orders facts within this step.
      for (const fact of resolution.warnings) console.warn(warningMessage(fact));
      return;
    case 'empty':
    case 'pair':
    case 'form-only':
    case 'break-only':
    case 'ambiguous':
      return;
    default:
      throw new Error(`Unknown resolution kind: ${resolution.kind}`);
  }
}

function bondAnchor(substrate) {
  return `${substrate.alias}.${substrate.carbon.id}-${substrate.halogen.id}`;
}

function attack({ nucleophile, substrate }) {
  return {
    curved: true,
    inferred: true,
    inferenceType: 'attack',
    from: `${nucleophile.alias}.${nucleophile.atom.id}`,
    to: bondAnchor(substrate)
  };
}

function departure({ substrate }) {
  return {
    curved: true,
    inferred: true,
    inferenceType: 'leaving',
    from: bondAnchor(substrate),
    to: `${substrate.alias}.${substrate.halogen.id}`,
    local: true
  };
}

export function arrowsFromResolution(resolution) {
  switch (resolution.kind) {
    case 'pair':
      return resolution.formIndex === 0
        ? [attack(resolution), departure(resolution)]
        : [departure(resolution), attack(resolution)];
    case 'form-only':
      return [attack(resolution)];
    case 'break-only':
      return [departure(resolution)];
    case 'empty':
    case 'missing':
    case 'ambiguous':
    case 'unsupported':
      return [];
    default:
      throw new Error(`Unknown resolution kind: ${resolution.kind}`);
  }
}

export function validateTransforms(step, graphMap) {
  return emitTransformWarnings(resolveTransforms(step, graphMap));
}

export function inferArrowsFromTransforms(step, graphMap) {
  return arrowsFromResolution(resolveTransforms(step, graphMap));
}
