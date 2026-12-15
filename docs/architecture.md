# MechLang Architecture

This document describes the structural design of MechLang and the
responsibilities of each component in the pipeline.

---

## Pipeline Overview
```text
.mech source file
      ↓
  cli.js          → file I/O, argument parsing
      ↓
  parse.js        → AST (with persistence post-pass)
      ↓
  compile.js      → constructs per-step graphMap (MoleculeGraph instances)
      ↓               resolveTransforms once per step
      ↓               validation, arrow and product projections
  render.js       → SVG string or typed geometry failure
      ↓
  out/*.svg       → browser / export
```

The pipeline is strictly layered.

- `cli.js` handles I/O and wires the pipeline
- `parse.js` handles syntax only
- `compile.js` constructs MoleculeGraph instances per step, orchestrates chemistry reasoning using one shared resolution
- `molecule-graph.js` provides structural topology queries (atoms, bonds, charge) — read-only, no coordinates
- `transform-resolution.js` selects occurrences and structural sites and collects warning facts
- `semantic-engine.js` emits validation warnings and projects automatic arrows
- `product-engine.js` performs heuristic product synthesis from the same resolution
- `render.js` handles visualization only — uses molecules.js coordinates, never imports molecule-graph

No component reaches backward across layers.

---

## Components

### `src/parse.js`

Reads a `.mech` source string and produces an AST of the form:
```js
{
  steps: [
    {
      species: { role: "MoleculeKey", ... },
      arrows:  [ { curved: true, from: "role.atom", to: "role.atom" }, ... ],
      transforms: [ { type: "form" | "break", bond: ["A", "B"] }, ... ],
      persist: [ "role", ... ]
    }
  ]
}
```

Responsibilities:
- Tokenize and structure `.mech` source
- Parse `persist:` blocks and store raw aliases on each step
- Run a post-pass after all steps are parsed — resolve persisted aliases
  against the previous step's species map and merge into current step
- Emit `console.warn` on malformed input — never throw
- Produce no visual or geometric information
- Perform no chemistry validation

### `src/molecules.js`

A static registry of molecule definitions keyed by canonical name.
```js
export const moleculeRegistry = {
  "CH3-Br": {
    atoms: { C: { x: 0, y: 0 }, Br: { x: 40, y: 0 } },
    bonds: [["C", "Br"]],
    charge: 0
  },
  ...
}
```

Each molecule entry contains:
- `atoms` — keyed by atom symbol (or alias like `Ca`, `Cb`), each with relative `{x, y}`
- `bonds` — array of `[atomA, atomB]` for single or `[atomA, atomB, 2]` for double bonds
- `charge` — integer (-1, 0, 1)
- `labels` (optional) — display name overrides for aliased atoms (`Ca → "C"`)

Coordinates are heuristic and template-driven. No chemistry inference.

### `src/molecule-graph.js`

Provides a read-only structural graph abstraction over molecules in the registry.

A `MoleculeGraph` encapsulates:
- atoms (id, element)
- bonds (from, to, order)
- net molecular charge

Query methods: `getAtom`, `neighbors`, `hasBond`, `getBond`, `bondOrder`, `atomCount`, `bondCount`.

Factory: `MoleculeGraph.fromRegistry(name)` constructs a graph from a `molecules.js` entry.

MoleculeGraph stores topology only — no coordinates. The renderer never imports this module.

### Resolution and compilation

The compiler constructs one graph per available registry key in the step. The resolver considers each alias separately, including multiple occurrences of one template. It determines a unique supported assignment or explains why selection failed. See the [semantic pipeline](semantic-pipeline.md) for eligibility, failure precedence and direct-call wrappers.

The compiler passes the result to the semantic and product engines. It emits validation warnings, preserves a nonempty authored arrow list and otherwise projects automatic arrows. Generated products occupy the lowest available inferred suffixes in product order. The returned step contains only `species`, `originalSpecies`, `arrows`, `transforms`, `mechanism` and `diagnostics`. The CLI reports ambiguity diagnostics before rendering.

### Rendering Integrity (v0.19.0)

`render.js` binds step-local aliases to occurrence and site identities, counts shared contacts, orders lanes and places reactants and products. It packs complete steps and serializes the selected routes. The parser has already resolved persistence.

`render-geometry.js` builds local and positioned paint, computes contacts and marker geometry, and certifies continuous clearance. `render-routing.js` depends only on geometry. It ranks local candidates and assigns mutually compatible routes for one fixed placement. Neither module imports chemistry engines. See the [renderer contract](renderer-contract.md) for tolerances and budgets.

The first two trials use ordinary placement. Only after two assignment conflicts or extension limits can trial three reorient two same-template neutral reactants with an increasing horizontal three-atom chain A–B=C. The four bound transfers from the first to the second must be A→B, B→B=C, B=C→A and B=C→B=C. The match ignores arrow order, aliases, bond spelling and inference flags. No skipped or legacy transfers qualify.

Horizontal layout also permits an upward turn on trial three for a stack of identical neutral reactants with two atoms joined by one left-to-right horizontal bond. All transfers must connect bonds on different occurrences and none may be skipped. The `obstructedStack` check in `src/render.js` accepts two patterns.

- For one transfer, both ordinary attempts must report `NO_CLEAR_ROUTE`. The first main-shaft distance blocker in each attempt must belong to an intervening occurrence.
- For two transfers between two occurrences, both attempts must report `ARROW_CONFLICT`. The transfers must share the same directed pair of effective double-bond sites.

The renderer rebuilds coordinates, upright labels, strokes, owners, identities and incidence for that step. Vertical mode maps (x, y) to (−x, −y), horizontal mode to (y, −x). Minimum oriented pitch is 228 with a 66-unit envelope gap. Neither the registry nor neighboring steps are rotated.

---

## `.mech` Syntax
```
step {
  persist: role1, role2
  species:
    role = MoleculeKey
  arrow(
    curved,
    from = role.atomLabel,
    to   = role.atomLabel
  )
}
```

- One `step {}` block per mechanism step
- `persist:` carries named roles forward from the previous step (comma-separated)
- `species:` maps role names to molecule registry keys
- `arrow()` targets use dot notation: `role.atomLabel`
- Bond midpoints: `role.A-B` — the midpoint identifies the bond before port selection
- Multiple arrows per step supported

---

## Layout Modes

### Vertical (default)
- Steps arranged top-to-bottom
- Molecules spread left-to-right within each step row
- Canvas height scales with step count

### Horizontal (`--layout=horizontal`)
- Steps arranged left-to-right
- Molecules stack top-to-bottom within each step column
- Canvas width scales with step count

---

## Species Persistence (v0.12)

Molecules may be carried across steps using `persist:`:
```mech
step {
  species:
    nuc = CN-
    sub = CH3-Br
}
step {
  persist: nuc
  species:
    product = CH3-CN
    leaving = Br-
}
```

The post-pass in `parse.js` resolves `nuc` from step 1's species map
and injects it into step 2's species map before render. The renderer
sees a complete, self-contained species map per step — no hidden state.

---

## Direction, packing and output

Compiled references determine direction. Geometry chooses contacts and bends without reversing the transfer. Visible tips differ from marker references. Failure to certify the complete assignment yields a typed error.

Ordinary reactant pitch starts at 180 across a row or 100 down a column. Trials add 0, 24 or 48 units, with more space as needed for envelopes. Steps begin at preferred origin (120, 140) with subsequent preferred offsets of (260, 240) in vertical mode or (260, 0) in horizontal mode. Packing advances along the layout axis to separate painted bounds. The CLI writes only after rendering succeeds.

## Route assignment in v0.19.1 (unreleased)

Only the four-transfer oriented retry enables the fallback. All other placements use ordered depth-first search throughout. If ordered search still has work after 2,378 extensions, `assign` starts `forwardSearch` from the original ranked candidate lists with the remaining budgets. This cutoff preserved the prior SVG bytes in both compatibility samples. It is empirical and cannot guarantee success on new inputs.

Minimum remaining values (MRV) chooses the unassigned transfer with the smallest live domain, breaking ties by compiled index. Candidates keep their original rank. Each choice filters every remaining domain through pair certification in compiled pair order. A deletion trail restores live flags and counts on backtracking. Incidence stays fixed, so every surviving candidate is locally certified and compatible with every ancestor. The renderer emits the complete assignment in compiled order.

Independent SVG checks covered all 12 recoveries. The [renderer contract](renderer-contract.md#diagnostics-and-compatibility) records the two sample sizes and the 16 retained limitations. Broader placement eligibility, asymmetric handles and additional ports remain deferred.
