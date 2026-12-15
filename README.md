# mechlang

mechlang is an experimental, open-source, text-based language for representing organic chemistry reaction mechanisms and curved-arrow electron flow semantically.

Instead of manually drawing static mechanism diagrams, mechlang treats reactions as structured data that can be parsed, interpreted, and rendered programmatically.

---

## v0.19 — Rendering Integrity

MechLang now checks arrow contacts, shafts and arrowheads against the drawing before writing an SVG. Authored and inferred transfers use the same checks. A bond used once attaches at its midpoint. Two transfers sharing a bond use separate ports on opposite sides. Atom contacts sit outside the label mask.

```bash
node src/cli.js examples/sn2.mech
node src/cli.js examples/sn2.mech --layout=horizontal
```

Open `out/sn2.svg` or `out/sn2.horizontal.svg`. Check the exit status before using an existing file. A geometry failure leaves that file unchanged and exits 1. Library callers can catch `RenderGeometryError`. Missing endpoints or aliases can still produce warnings and omitted arrows.

**Upgrading from v0.18** — SVG bytes, bounds and warnings can change. Some inputs that previously produced files now fail. Routing uses at most three placements and finite search budgets. It can miss a valid route. The checks cover reserved label areas, and small signs may look different across fonts and viewers. See the [renderer contract](docs/renderer-contract.md) for limits, error codes and API usage.

**v0.19.1 — Compatibility Recovery** — On eligible steps, the third placement can rotate a blocked horizontal stack or use forward checking to assign four mixed transfers. Arrow direction, output order and clearance checks stay the same.

The direct compatibility sample improved from 212/230 to 214/230 successful renders. The separate mixed-transfer sample improved from 38/48 to 48/48. The 16 remaining direct failures involve eight unsupported legacy points, two coincident endpoints, four contact-capacity limits and two search limits. A search limit leaves feasibility open.

## What is mechlang?

mechlang is a small domain-specific language (DSL) designed to describe organic chemistry reactions using text.

A mechlang file encodes:

* reactants and products
* electron movement via curved arrows
* multi-step reaction semantics
* semantic bond transformations
* chemical intent rather than visual geometry

This textual description is parsed into a structured internal representation (an abstract syntax tree, or AST), which can then be rendered into diagrams or used for further analysis.

---

## Motivation

Organic reaction mechanisms are traditionally represented as drawings. While visually intuitive, these diagrams are fundamentally static: they are difficult to version-control, hard to edit incrementally, and lose their underlying chemical meaning once reduced to geometry.

mechlang explores an alternative approach:

* describe *what happens chemically* instead of *how it is drawn*
* separate chemical semantics from visual layout
* enable reproducible, programmatic generation of mechanisms
* build chemistry tooling around semantic reaction state

The project sits at the intersection of chemistry, programming language design, and scientific visualization.

---

## Architecture

The CLI parses a source file, compiles each step and renders SVG. The compiler constructs a step-local graph map and resolves participants once. Both engines consume that decision. The renderer uses registry coordinates for layout. See [architecture](docs/architecture.md) and [transform resolution](docs/semantic-pipeline.md).

## Semantic resolution (v0.18)

A unique pair of `form C-OH` or `form C-CN` and a matching break can infer two arrows and two product keys. Supported substrates are CH3-F, CH3-Cl, CH3-Br and CH3-I. The corresponding donor must be OH- or CN-.

### Declaration order

```mech
step {
  species:
    n = OH-
    target = CH3-Br
    other = CH3-Cl
  transform {
    form C-OH
    break C-Br
  }
}
```

Move `other` above `target` and the attack still runs from `n.O` to `target.C-Br`. Departure runs from that bond to `target.Br`. The products are CH3-OH and Br- in either declaration order. Reversing the two operation lines reverses the arrow list and updates source indices.

### Ambiguity

```mech
step {
  species:
    n = OH-
    target = CH3-Br
    twin = CH3-Br
  transform {
    form C-OH
    break C-Br
  }
}
```

The two substrate occurrences prevent automatic arrows and products. The CLI reports

```text
[mechlang] Step 1: Ambiguous transform (substrate: "target", "twin"). Automatic inference skipped.
```

The compiled `ambiguous-transform` diagnostic includes a `groups` array. Here the group has role `substrate`, zero-based `transformIndex` 1 and aliases `["target", "twin"]`.

A standalone form needs one matching donor and one eligible substrate across all supported halides. A standalone break needs only one matching substrate. Each successful standalone operation supplies one arrow and no products. A failed pair supplies no partial inference. Repeated or additional operations prevent automatic inference.

A nonempty authored arrow list takes precedence in full. It cannot break a tie for product inference. The compiler preserves authored names, including `__proto__` and `inferred_0`, and allocates each product the lowest unused `inferred_N` suffix. Explicit `persist:` declarations carry authored species forward. Inferred display products do not evolve into the next step's chemical state.

## Current Scope

mechlang is still an early-stage prototype focused on semantic architecture.

### Currently supported

* multi-step mechanisms
* curved-arrow electron flow
* semantic transform blocks
* automatic arrow inference
* heuristic product inference
* inferred product rendering
* semantic diagnostics
* species persistence
* SVG output
* horizontal and vertical layouts
* double-bond rendering
* charges
* semantic engine tests
* product engine tests
* product separation and leaving-group rendering

### Not yet supported

* full molecular graph rewriting
* transition-state visualization
* stereochemistry
* aromaticity
* rings
* triple bonds
* automated geometry optimization
* chemistry correctness validation

These limitations are intentional to keep the semantic architecture stable before scaling complexity.

---

## Mechanism Steps

All arrows must appear inside a `step { }` block.

A step groups arrows for one illustrated event. The parser can accept misplaced lines after a closing brace, so keep each event inside its own block.

Arrows outside steps are invalid.

---

## Step-Based Mechanism Semantics

Each `step {}` defines a self-contained semantic context:

* Species declared in a step exist only in that step
* Arrows may reference only species within the same step
* Arrow resolution is deterministic and local

For example, an authored arrow can target a bond midpoint.

```mech
step {
  species:
    nuc = CN-
    sub = CH3-Br
  arrow(
    curved,
    from = nuc.C,
    to = sub.C-Br
  )
}
```

Semantic Rules:

* `species:` defines named roles
* Arrow targets use `role.selector`
* Selectors may reference atoms or bonds
* Arrows cannot cross steps

---

## Species Persistence

Species may persist across steps using:

```mech
persist: nuc, base
```

Persistent species are resolved during parsing before rendering.

---

## Testing

With Node.js 18 or later, run `npm test`. The runner discovers each `tests/*.test.js` suite once. CI uses the same command on Node 18 and 20. There are no runtime dependencies.

Run the strict live drawing check separately with

```bash
node tests/rendering/release-check.js
```

---

## Commit Conventions

MechLang uses Conventional Commits.

Allowed types:

* feat
* fix
* refactor
* docs
* test
* chore

Example:

```text
feat(engine): infer arrows from semantic transforms
```

---

## License

Licensed under the Apache License 2.0.
