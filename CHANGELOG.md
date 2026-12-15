# Changelog

All notable changes to MechLang will be documented in this file.

Format follows [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

---

## [Unreleased]

---

## [0.19.1] - 2026-12-15

Codename: Compatibility Recovery

### Fixed

- Recovered ten mixed-transfer cases by switching from ordered depth-first search to minimum remaining values (MRV) with forward checking on eligible third placements after 2,378 extensions. Both phases share the existing budgets.
- Recovered two horizontal cases by reorienting a stack with an intervening obstruction or a shared double bond. Contact rules and continuous clearance checks are unchanged.

Direct compatibility rose from 212/230 to 214/230 and mixed-transfer compatibility from 38/48 to 48/48. All previously successful SVGs in both samples retained their bytes. The [renderer contract](docs/renderer-contract.md#diagnostics-and-compatibility) lists the 16 remaining cases by failure code.

---

## [0.19.0] — Rendering Integrity

### Added

- Continuous clearance checks for text reservations, bond strokes, arrow shafts and marker triangles.
- Typed `RenderGeometryError` diagnostics with placement attempts and bounded search counters.
- Independent SVG checks, historical defect controls and adversarial rendering tests.

### Changed

- Inferred leaving arrows now start at the referenced bond. Atom contacts use label faces. Shared bond contacts split across opposite sides.
- Steps pack according to painted bounds. An eligible mixed-transfer step can turn its local coordinates on the final placement.
- SVG bytes and warnings change. Some previously emitted drawings now fail certification. The compatibility review records 28 reproducible examples. Missing aliases and legacy reference fallbacks now produce explicit diagnostics.
- CLI geometry errors exit 1 without writing a partial drawing or replacing an existing output.

### Limitations

- The search is finite and order-sensitive. Font substitution and small-scale charge visibility remain viewer-dependent. See the [renderer contract](docs/renderer-contract.md).
- The DSL, compiled data model, transform resolution and chemistry heuristics are unchanged.

---

## [0.18.0] - 2026-12-13

Codename: Single Source of Truth

### Overview

v0.18 introduces deterministic Semantic Resolution to MechLang.

Previously, validation, arrow inference, and product inference independently selected molecular participants, allowing declaration order and competing species to produce inconsistent results.

The compiler now resolves each parsed step exactly once, establishing a single source of truth for molecular participant selection and bond-site identification.

This release strengthens the semantic foundation required for future molecular graph rewriting, reaction-state construction, and multi-step chemical evolution.

### Added

- `transform-resolution.js` — pure, read-only transform resolution module with zero runtime dependencies.
- Structural carbon–halide bond discovery using actual atom identities and molecular topology.
- Structured ambiguity diagnostics identifying competing aliases and source operation indices.
- Step-specific ambiguity reporting through the CLI.
- Seven resolution outcomes: `empty`, `pair`, `form-only`, `break-only`, `missing`, `ambiguous`, and `unsupported`.
- Comprehensive semantic resolution, engine projection, adversarial, and authored-integrity regression tests.
- Automatic test-suite discovery through `tests/run.js`.

### Changed

- `compile.js` now resolves each step exactly once and distributes the shared resolution to both inference engines.
- `semantic-engine.js` projects validation warnings and automatic electron-flow arrows from the resolved result.
- `product-engine.js` projects products, mechanism classifications, and diagnostics from the same resolved result.
- Supported substitutions select the unique matching nucleophile and methyl-halide substrate independently of declaration order.
- Ambiguous, incomplete, and unsupported sequences suppress inconsistent automatic inference.
- Unique standalone operations retain their corresponding automatic arrow.
- Authored arrows take precedence over the complete automatic arrow list.
- Generated product aliases use the lowest available numeric suffix.
- Local testing and GitHub Actions share a single aggregate test command.
- Warning tests use isolated operating-system temporary directories.

### Fixed

- Declaration-order-dependent participant selection.
- Inconsistent substrate selection between attack and departure arrows.
- Product inference failures caused by unrelated competing species.
- Silent selection between ambiguous molecular occurrences.
- Generated product aliases overwriting authored species.
- Incorrect renderer classification of authored aliases beginning with `inferred_`.
- Loss of authored aliases overlapping inherited JavaScript property names.
- Inherited-property conflicts during species persistence.
- Registry and atom lookup failures involving inherited properties.
- Invalid SVG text serialization for authored fallback labels.
- Non-finite arrow coordinates caused by inherited atom selectors.
- Windows test portability issues.

### Architecture

The semantic pipeline now follows:

```text
.mech source
    ↓
  parse.js
    ↓
  compile.js
    ↓
  MoleculeGraph construction
    ↓
  transform-resolution.js
    ↓
  Shared resolution
    ├── Validation warnings
    ├── Arrow inference
    └── Product inference
    ↓
  Compiled mechanism
    ↓
  render.js
    ↓
  SVG
```

The resolver establishes molecular participants and structural sites without mutating molecular graphs, generating products, constructing arrows, or performing I/O.

Inference engines consume resolution results rather than independently selecting molecular participants.

### Design Decisions

- Resolve once, project independently.
- Preserve authored molecular occurrences and their identities.
- Discover structural bonds independently of reaction-rule eligibility.
- Reject ambiguous assignments rather than selecting arbitrary participants.
- Preserve participant selection across declaration and operation ordering while retaining authored operation order in automatic arrows.
- Keep semantic resolution independent of rendering geometry.
- Maintain zero runtime dependencies.

### Compatibility

- Existing DSL grammar remains unchanged.
- The compiled mechanism structure is preserved.
- Existing two-argument inference functions remain available through compatibility wrappers.
- Explicit `arrow()` blocks remain authoritative.
- Unsupported automatic inference is handled conservatively.
- Consumers should account for the new structured ambiguity diagnostics and additional validation warnings.

### Verified

| Verification | Result |
| --- | ---: |
| Supported semantic benchmark | 928/928 |
| Paired operation reversals | 928/928 |
| Resolver unit tests | 124/124 |
| Engine projection tests | 12/12 |
| Direct-engine tests | 23/23 |
| Compiler and CLI edge cases | 43/43 |
| Authored-integrity tests | 25/25 |
| Executable test suites | 14/14 |
| Canonical SVG baseline comparisons | 18/18 |
| SVG XML and finite-coordinate validation | 18/18 |

The supported semantic benchmark improved from **304/928 (32.76%) to 928/928 (100%)**, correcting all 624 recorded contract failures.

These results measure compliance with the supported semantic contract, not generalized chemical reaction prediction accuracy.

The implementation was verified locally on Windows with Node.js 24.12.0 and through GitHub Actions on Node.js 18 and 20.

### Known Limitations

- Existing arrow-placement, label-clearance, and spatial-layout limitations remain.
- Some malformed source operations may be discarded during parser recovery.
- Duplicate species declarations retain their last assigned value.
- Parser block termination and graph-construction exception handling require further review.
- Compiled outputs retain some borrowed AST references.
- Semantic inference remains restricted to supported molecular templates and transform patterns.
- Atom-conserving molecular graph rewriting and automatic reaction-state evolution remain outside the scope of this release.

### What's Next

- Rendering integrity and electron-flow geometry.
- Improved molecular and product positioning.
- Molecular identity and reaction-state construction.
- Multi-step chemical-state evolution.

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
