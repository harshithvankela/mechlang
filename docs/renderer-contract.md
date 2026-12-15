# MechLang Renderer Contract

This document defines the formal contract between `parse.js`, `molecules.js`,
`semantic-engine.js`, `product-engine.js`, and `render.js`. Any change to these
interfaces must be reflected here.

---

## AST Contract (parse.js → compile.js → render.js)

`parse.js` exports one function:
```js
export function parseMechlang(source: string): AST
```

### AST Shape
```js
{
  steps: Step[]
}

Step {
  species:     { [role: string]: string }   // role → molecule registry key (fully resolved, including persisted)
  arrows:      Arrow[]
  transforms:  Transform[]
  persist:     string[]                     // raw alias list — informational only, already resolved into species
}

Arrow {
  curved: boolean
  from:   string    // "role" or "role.atomLabel" or "role.A-B"
  to:     string    // same format
}

Transform {
  type: "form" | "break"
  bond: [string, string]
}
```

### Parser Guarantees
- Never throws — emits `console.warn` and skips malformed input
- Returns `{ steps: [] }` for input containing no recognized steps
- `species` values are raw strings — the compiler builds graphs and the renderer looks up drawing templates
- Arrow `from`/`to` are raw strings — dot notation parsing is the renderer's job
- After the persistence post-pass, `species` on each step is fully resolved —
  persisted aliases are already merged in, renderer sees no difference
- `persist` array on each step is informational — renderer does not need to read it

---

## Molecule Registry Contract (molecules.js → render.js)

`molecules.js` exports one object:
```js
export const moleculeRegistry: { [key: string]: Molecule }
```

### Molecule Shape
```js
Molecule {
  atoms:   { [atomKey: string]: { x: number, y: number } }
  bonds:   [string, string, number?][]   // [atomA, atomB, order=1]
  charge:  number                        // integer, negative = anion
  labels?: { [atomKey: string]: string } // display override for aliased atoms
}
```

### Registry Guarantees
- All `x`, `y` values are relative offsets from molecule origin
- Bond order defaults to 1 when third element is absent
- `labels` is optional — renderer falls back to atom key if absent
- Charge 0 produces no charge annotation in the SVG

---

## Semantic boundary

The compiler calls the [transform resolver](semantic-pipeline.md) once per step. The engines project arrows, products and diagnostics from its result. The renderer receives compiled steps. A nonempty authored arrow list replaces all automatic arrows for that step.

## Compile Contract (compile.js)

`compile.js` exports one function:
```js
export function compile(ast): CompiledMechanism
```

### Compiled Mechanism Shape
```js
{
  steps: CompiledStep[]
}

AmbiguityGroup { role: "nucleophile" | "substrate", transformIndex: 0 | 1, aliases: string[] }

CompiledStep {
  species:          { [alias: string]: string }   // includes products in free inferred_N slots
  originalSpecies:  { [alias: string]: string }   // original species without inferred products
  arrows:           Arrow[]                       // explicit or inferred
  transforms:       Transform[]
  mechanism:        string | null                 // e.g. "SN2" if inferred
  diagnostics:      Array<{ type: string, message: string, groups?: AmbiguityGroup[] }>
}
```

### Compile Guarantees
- Deterministic output for identical AST input
- Emits ordered warning facts through `emitTransformWarnings`
- Infers arrows from transforms when `step.arrows` is empty
- Allocates the lowest free `inferred_N` suffix for each product
- Leaves file I/O to the CLI and SVG generation to the renderer
- Never mutates the input AST

---

## Renderer contract for v0.19.1 (unreleased) — Rendering Integrity

### Calling the renderer

```js
import { render, RenderGeometryError } from './src/render.js';

try {
  const svg = render(mechanism, false);
  // Write or display the complete drawing here.
} catch (error) {
  if (!(error instanceof RenderGeometryError)) throw error;
  console.error(error.code, error.issue, error.attempts);
}
```

The example assumes a compiled mechanism and imports relative to the project root. The renderer returns one SVG string or throws. It performs no file I/O. It may warn and omit a malformed arrow or an unresolved alias as described below. A routing failure never returns a partially assigned drawing.

### Identity and attachment

- Compiled arrow order and direction are preserved. The first dot separates a step-local alias from its selector. Bare aliases select the first atom. Use internal IDs such as `Ca` and `Cb` even when both display as C.
- An atom tail starts 1.6 SVG units outside a face midpoint. The visible target tip stops 1.2 outside the target face. Tangents are normal to the face. Shared text contacts require distinct faces, at most four.
- `role.A-B` and `role.B-A` identify the same bond. One incidence uses its midpoint. Two use opposite sides and offsets of ±1.6 along the template axis. Both strokes of a double bond must expose the contact. More than two incidences exceed capacity.
- The same rules apply to inferred departures. An arrow cannot be detached and moved next to a leaving atom. The registry remains schematic. Routing does not establish chemical validity.

### Paint and certification

All distances use SVG user units on a 0.001 grid. Atom labels use upright 14px sans-serif text centered on white masks of height 18 and width 14 for one UTF-16 unit or 9 times the string length otherwise. Display overrides take precedence. Nonzero signs use 11px text at (+10, −12) from the first atom. Bond strokes are 1.5 wide with butt caps. A double bond has two strokes offset ±3 along the normal.

A round 1.6 shaft follows a line or cubic to base B and a tangent stub to marker reference E. For visible tip T, approach unit vector u and scale s, B = T − 11.2su and E = B + 1.6su. The auto-oriented stroke-width marker is 7s by 5s with reference (s, 2.5s). Its triangle is 11.2s long and 8s wide. The final path coordinate is E. Full scale is preferred. Scale 0.75 is eligible only for nominal spans below 50. Tail-to-base and tail-to-tip distances must each reach 4.8.

| Tested geometry | Minimum separation |
|---|---:|
| Shaft center to source / other text reservations | 1.6 / 2.4 |
| Head polygon to target / other text reservations | 1.2 / 1.6 |
| Shaft center / head to bond axis | 2.35 / 1.55 |
| Different shaft centers | 2.4 |
| Shaft center to another head, either direction / head to head | 1.6 / 1.6 |

Only the contacted bond has a local exception within ±4.8 axially from its port. A departing main path must advance outward and may use that exception only in its first eighth. A target head must fit the strip. The cubic must clear its own head by 1.6 before its final eighth and advance toward the base in that last interval.

Continuous predicates use exact integer and rational comparisons with conservative subdivision. Each primitive pair permits 2,047 visits and depth 16 per curve. Unresolved checks never count as clear. These guarantees concern geometric reservations. Actual glyph ink depends on the viewer, font substitution, baseline support and scale. Minus signs can be faint at half size. Chromium and librsvg showed signs in the reviewed samples. Earlier CairoSVG minus-glyph issues remain open.

### Layout and finite search

First appearance of a molecule key determines global lane order, with source order breaking ties. Own `originalSpecies` keys are authored, including `inferred_0`. Legacy inputs lacking that map use the `inferred_` prefix for products. Steps pack along the selected axis with at least 18 separation between painted bounds. The viewBox includes strokes, text reservations, curves and markers, rounded outward with 80 padding. Minima may be negative. Empty output uses `0 0 160 160`.

At most three placements are tried. Ordinary padding is 0, 24, then 48. A narrowly eligible four-transfer step can use an oriented third placement after two joint conflicts or extension limits. In horizontal layout the third trial can also turn an eligible two-atom stack upward after two intervening obstructions or two shared double-bond conflicts. Both retries rebuild the step before routing. See [architecture](architecture.md) for eligibility. Fixed invalid input and port overflow do not benefit from retries.

At each placement, candidates use forward lines or equal cubic handles from 12, 24, 48 and 84, bounded by max(24, nominal span). Ranking prefers full size and shorter Manhattan control polygons, with deterministic tie breaks. Assignment starts with depth-first search in compiled order. Only the oriented four-transfer retry can switch to minimum remaining values with forward checking. If choices remain after 2,378 ordered extensions, the switch is internal. Output stays in compiled order.

For A routed intents each placement allows 160 candidates per arrow, 640 × max(1, A) assignment work units and 250,000 + 50,000A primitive visits. Each attempted extension and each fallback domain probe costs one work unit. Neither counter resets at the switch. For four intents this leaves 182 of 2,560 work units at handoff. A complete search can exhaust the candidate set before reaching a limit. An unresolved check cannot certify a route.

### Diagnostics and compatibility

Parser persistence warnings remain upstream. The CLI reports compiler diagnostics before renderer diagnostics. Binding warnings follow source order and are not repeated for retries.

| Input | Renderer behavior |
|---|---|
| Missing endpoint | Warn and omit the arrow |
| Missing own alias | Warn UNRESOLVED_ALIAS and omit |
| Unknown molecule | Escaped red `[alias?]` text. Transfers use its perimeter and warn LEGACY_TEXT |
| Unknown first atom | First atom with LEGACY_FIRST |
| Valid first atom, unknown second | Retain the named first atom with LEGACY_SINGLE |
| Repeated or nonadjacent pair | Retain the nominal midpoint with LEGACY_PAIR, without bond exceptions |

`RenderGeometryError` exposes `code`, primary `issue`, ordered `issues` and `attempts`. Structured step and arrow indices are zero-based where available. Messages use one-based locations. A placement record can include blockers, counts, visits, extensions and domain probes. The selected primary reason can come from an earlier trial.

| Code | Meaning |
|---|---|
| INVALID_GEOMETRY, BOUNDS, OVERLAP | Invalid inventory, exceeded coordinate or viewport bounds, or inadequate placement separation |
| PORT_CAPACITY, COINCIDENT | Too many contacts or coincident nominal sites |
| SHORT_OR_DEGENERATE, NO_CLEAR_ROUTE | No usable local path under the tested constraints |
| LEGACY_UNDRAWABLE | Retained legacy point cannot be used safely |
| ARROW_CONFLICT | No compatible assignment among the tested choices |
| UNCERTAIN | A required proof remained unresolved |
| SEARCH_LIMIT | Assignment work or placement visit budget exhausted |

Absolute coordinates and viewport spans are limited to 1,000,000. A missing position in a constructed private inventory can also invalidate the occurrence. Never assume silent fallback.

The CLI writes `out/<name>.svg` or `out/<name>.horizontal.svg` relative to its working directory, stripping a trailing lowercase `.mech`. It creates the directory on success and logs the rendered path. On a typed geometry failure it exits 1 before creating or writing output, reports that output was not updated and leaves an existing file untouched. Ordinary filesystem write failures have no rollback guarantee.

The historical 28-case inventory is unchanged. The [recovery ledger](../tests/rendering/fixtures/recovery.json) records current expectations by layout. The direct sample improved from 212/230 to 214/230 with two horizontal recoveries. The separate mixed-transfer sample improved from 38/48 to 48/48. All 12 recovered SVGs passed independent inspection.

| Retained direct failures | Count | Current limitation |
|---|---:|---|
| LEGACY_UNDRAWABLE | 8 | Legacy midpoint cannot be drawn as a certified contact |
| COINCIDENT | 2 | Source and target coincide |
| PORT_CAPACITY | 4 | Incidence exceeds the available certified contacts |
| SEARCH_LIMIT | 2 | Four transfers remain unresolved within the search budget |

These 16 observations describe the tested inputs under current representation and search rules. They do not establish geometric impossibility or bound failures on other inputs.
