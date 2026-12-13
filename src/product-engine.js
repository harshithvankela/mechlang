import { resolveTransforms } from './transform-resolution.js';

function ambiguityDiagnostic(groups) {
  // Keep the resolver's canonical role and alias order, including source indices.
  const copies = groups.map(({ role, transformIndex, aliases }) => ({
    role,
    transformIndex,
    aliases: [...aliases]
  }));
  const details = copies.map(({ role, aliases }) => {
    const names = aliases.map(alias => JSON.stringify(alias)).join(', ');
    return `${role}: ${names}`;
  });
  return {
    type: 'ambiguous-transform',
    message: `Ambiguous transform (${details.join(' | ')}). Automatic inference skipped.`,
    groups: copies
  };
}

export function productsFromResolution(resolution) {
  const result = { inferred: false, mechanism: null, products: [], diagnostics: [] };
  switch (resolution.kind) {
    case 'pair': {
      const methyl = resolution.nucleophile.key === 'OH-' ? 'CH3-OH' : 'CH3-CN';
      return {
        inferred: true,
        mechanism: 'SN2',
        products: [methyl, resolution.substrate.halogen.element + '-'],
        diagnostics: []
      };
    }
    case 'empty':
      return result;
    case 'ambiguous':
      result.diagnostics.push(ambiguityDiagnostic(resolution.groups));
      return result;
    case 'form-only':
    case 'break-only':
    case 'missing':
    case 'unsupported':
      result.diagnostics.push({
        type: 'unsupported-transform',
        message: 'Unable to infer products for transform sequence.'
      });
      return result;
    default:
      throw new Error(`Unknown resolution kind: ${resolution.kind}`);
  }
}

export function inferProducts(step, graphMap) {
  return productsFromResolution(resolveTransforms(step, graphMap));
}
