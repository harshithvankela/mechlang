# Changelog

All notable changes to MechLang will be documented in this file.

Format follows [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

---

## [Unreleased]

### Added

- Semantic Resolution (Single Source of Truth) resolves each parsed step once for validation, arrows and products.
- Structured ambiguity diagnostics identify competing aliases and source operation indices. The CLI reports each affected step.

### Changed

- Supported substitutions use the unique matching donor and methyl halide regardless of declaration order. Ambiguous, incomplete or unsupported sequences suppress automatic inference. Unique standalone operations retain their single arrow.
- Authored arrows take precedence as a complete list. Generated product aliases use the lowest free suffix.
- Local tests and CI share one suite discovery command. Warning fixtures use private OS temporary directories.

### Fixed

- Preserve authored and persisted aliases that overlap inherited property names.
- Use safe registry and atom lookups and escape SVG label text.

---

## [0.17.0] - 2026-07-18

### Added

- `molecule-graph.js` — read-only structural graph abstraction (atoms, bonds, charge)
- MoleculeGraph query API: `getAtom`, `neighbors`, `hasBond`, `getBond`, `bondOrder`, `atomCount`, `bondCount`
- `MoleculeGraph.fromRegistry()` factory constructs graphs from molecule registry entries
- Per-step `graphMap` (`Map<string, MoleculeGraph>`) constructed in compile.js

### Changed

- `compile.js` now owns MoleculeGraph construction and passes `graphMap` to both engines
- `semantic-engine.js` receives `graphMap` — no longer imports moleculeRegistry directly for topology
- `product-engine.js` receives `graphMap` — species classification uses structural graph queries instead of string matching
- Engine function signatures updated: `validateTransforms(step, graphMap)`, `inferArrowsFromTransforms(step, graphMap)`, `inferProducts(step, graphMap)`

### Architecture

- Topology (MoleculeGraph) is separated from coordinates (molecules.js)
- Chemistry engines are graph consumers, not graph constructors
- Renderer remains unchanged — uses molecules.js coordinates only, never imports molecule-graph

---

## [0.16.0] - 2026-06-21

### Changed

- Extracted CLI entrypoint into `src/cli.js` — render.js is now a pure importable module
- Introduced `compile.js` pipeline orchestrator — semantic validation, arrow inference, and product inference are orchestrated before rendering
- Eliminated `LABEL_BOXES` global mutable state from renderer (passed as parameter instead)
- `render.js` no longer imports semantic-engine or product-engine — receives pre-compiled mechanism data

### Architecture

Pipeline is now:

```text
.mech source
    ↓
  cli.js          → orchestrates I/O
    ↓
  parse.js        → AST
    ↓
  compile.js      → semantic validation + arrow inference + product inference
    ↓
  render.js       → SVG string (pure function, no I/O)
    ↓
  out/*.svg
```

---

## [0.15.0] - 2026-05-20

### Added

- Heuristic product inference engine
- Inferred product rendering
- SN2 reaction synthesis
- Curved-arrow inference
- Leaving-group arrow rendering
- Product placement system
- Semantic transform validation
- Reaction-state synthesis groundwork
- Graph-based semantic mutation groundwork

### Improved

- Arrow routing geometry
- Bond midpoint anchor handling
- SVG mechanism rendering
- Separation between semantic inference and rendering

### Fixed

- Leaving-group arrow overlap
- Curved arrow hook artifacts
- Arrow-anchor collisions
- Inferred product layout clashes

---

## [0.14.0] - 2026-05-18

Codename: From Intent to Flow

### Overview

v0.14 introduces semantic transform operations to MechLang.

Mechanisms can now describe chemical state changes directly through declarative bond operations such as:

```mech
transform {
  form C-CN
  break C-Br
}
```

Instead of manually specifying curved-arrow geometry, MechLang can now infer electron-flow arrows automatically from semantic transforms.

This marks the beginning of MechLang's transition from a rendering-oriented DSL into a chemistry semantics engine.

### Added

#### Semantic transform blocks

New DSL syntax:

```mech
transform {
  form A-B
  break C-D
}
```

Supported operations:

* `form`
* `break`

Transforms are parsed into structured AST operations independent from rendering.

#### Automatic curved-arrow inference

The semantic engine now infers curved-arrow electron flow directly from transform operations.

Current supported inference patterns:

* SN2 nucleophilic attack
* Leaving-group departure

Example:

```mech
transform {
  form C-CN
  break C-Br
}
```

automatically generates:

* nucleophilic attack arrow
* leaving-group electron departure arrow

without explicit `arrow()` declarations.

#### Semantic diagnostics

Compiler-style warnings added for invalid transform semantics.

Examples:

* missing required nucleophile
* breaking nonexistent bonds

Warnings never crash rendering. SVG output is still produced.

#### semantic-engine.js

Chemistry reasoning logic extracted from `render.js` into a dedicated semantic engine layer.

Architecture now cleanly separates:

* parsing
* semantic reasoning
* rendering

Pipeline:

```text
.mech
  ↓
parse.js
  ↓
semantic-engine.js
  ↓
render.js
  ↓
SVG
```

#### Regression tests

Added initial semantic-engine regression tests:

* transform inference
* unsupported transforms
* invalid semantic warnings

Introduced root-level `tests/` structure.

### Design Decisions

Transforms are currently heuristic and deterministic rather than graph-rewrite based.

This release intentionally avoids full molecular graph mutation in favor of:

* predictable behavior
* stable semantics
* architecture-first iteration

The semantic engine is designed to evolve independently from the renderer.

### Compatibility

All existing `.mech` files remain compatible.

Manual `arrow()` blocks continue to work unchanged.

Transform inference acts as a fallback when explicit arrows are absent.

### Verified

```bash
node src/cli.js examples/transform_test.mech
node src/cli.js examples/transform_warning_test.mech
node tests/semantic-engine.test.js
```
