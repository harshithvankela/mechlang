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
  render.js       → SVG string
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

### `src/render.js`

Consumes compiled mechanism data. Produces a complete SVG string.
`render(mechanism, horizontal)` warns on incomplete arrow endpoints.
The renderer is fully blind to persistence mechanics — it sees only a
fully resolved species map per step.

Responsibilities:
- Resolve role aliases to molecule registry keys
- Build a global lane map for species ordering
- Compute per-step compact positions using local re-indexing
- Render molecule bonds and atom labels
- Render inferred products
- Render mechanism arrows with bond midpoint resolution
- Compute dynamic canvas dimensions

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
- Bond midpoints: `role.A-B` — both endpoints use the midpoint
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

## Arrow Direction Contract

Compiled arrow references determine direction. Inferred leaving arrows use a local offset near the departing atom.

- `from` atom coords → SVG path start (`M x1 y1`)
- `to` atom coords → SVG path end (where `marker-end` lands)
- Bowing direction (upward vs leftward) is geometry-based
- Start and end points are **never swapped** for any reason

---

## Key Constants (`render.js`)

| Constant | Value | Purpose |
|---|---|---|
| `STEP_Y_GAP` | 240 | Vertical distance between steps |
| `STEP_X_GAP` | 260 | Horizontal distance between steps |
| `MOLECULE_X_GAP` | 180 | Horizontal distance between molecules |
| `MOLECULE_Y_GAP` | 100 | Vertical distance between molecules |
| `STEP_Y_ORIGIN` | 140 | Y start position of first step |
| `STEP_X_ORIGIN` | 120 | X start position of first step |
| `PADDING` | 80 | Canvas edge padding |

---

## Output

- Default: `out/<filename>.svg`
- Horizontal: `out/<filename>.horizontal.svg`
- Directory created automatically if absent
