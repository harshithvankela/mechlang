import { resolveTransforms } from './transform-resolution.js';
import { emitTransformWarnings, arrowsFromResolution } from './semantic-engine.js';
import { productsFromResolution } from './product-engine.js';
import { MoleculeGraph } from './molecule-graph.js';

export function compile(ast) {
  const steps = ast.steps.map(step => {

    const graphMap = new Map();
    for (const molKey of Object.values(step.species)) {
      if (!graphMap.has(molKey)) {
        try {
          graphMap.set(molKey, MoleculeGraph.fromRegistry(molKey));
        } catch {
          // Unknown molecules are skipped — renderer handles them as [alias?] fallback
        }
      }
    }

    const resolution = resolveTransforms(step, graphMap);
    emitTransformWarnings(resolution);

    const species = { ...step.species };
    const inference = productsFromResolution(resolution);

    if (inference.inferred) {
      let index = 0;
      for (const product of inference.products) {
        while (Object.hasOwn(species, `inferred_${index}`)) index++;
        species[`inferred_${index}`] = product;
        index++;
      }
    }

    const arrows = step.arrows.length > 0
      ? step.arrows
      : arrowsFromResolution(resolution);

    return {
      species,
      originalSpecies: step.species,
      arrows,
      transforms: step.transforms,
      mechanism: inference.mechanism,
      diagnostics: inference.diagnostics
    };
  });

  return { steps };
}
