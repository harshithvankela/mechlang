# Examples

This directory contains example MechLang files demonstrating the current capabilities of the language, semantic pipeline, and renderer.

## Canonical Examples

### sn2.mech

The primary reference example.

Demonstrates:
- Single-step reaction
- Hydroxide, methyl bromide and an authored leaving ion
- Curved-arrow electron flow
- Atom-based anchor resolution

This example represents the intended “happy path” for users.

### acid_base.mech

A compact acid-base mechanism example.

Demonstrates:
- Explicit species declarations
- Proton transfer
- Curved-arrow electron flow
- Bond-breaking electron flow
- Explicit atom and bond anchors

This example provides a minimal introduction to representing a complete mechanism in MechLang.

### transform_test.mech

The canonical semantic-transform example.

Demonstrates:
- `transform {}` blocks
- Automatic curved-arrow inference
- Heuristic product inference
- Product rendering
- Leaving-group departure rendering

This example demonstrates the compiler's ability to infer mechanism visualization from semantic reaction transforms.

## Semantic Diagnostics Examples

### transform_warning_test.mech

A small semantic warning example.

Used to test:
- Invalid transform detection
- Graceful warning output
- Non-fatal rendering behavior

## Robustness Examples

### sn2_alt.mech

An alternative formulation of the same reaction.

Used to test:
- Different arrow targets
- Anchor resolution flexibility
- Renderer stability under variation

### persistence_test.mech

A multi-step example demonstrating `persist:` behavior.

Used to test:
- Species carry-forward
- Step-local rendering
- Multi-step consistency

### sn1_steps.mech

A step-wise SN1-style example.

Used to test:
- Multi-step sequencing
- Independently declared species in each step
- Step-separated arrow flow

### sn2_steps.mech

A single authored cyanide attack on methyl bromide. Despite the filename this file contains one step.

Used to test:
- Step-aware arrow resolution
- A single bond target

### double_bond_test.mech

A double-bond layout example.

Used to test:
- `C=C` and `C=O` rendering
- Bond order handling
- Label aliasing for duplicated atoms

## Reading transform output

Run `node src/cli.js examples/transform_test.mech` and repeat with `--layout=horizontal`. The unique CN- and CH3-Br pair yields attack and departure arrows, CH3-CN and Br-. In `transform_warning_test.mech`, the requested donor and C-Cl bond are absent. The renderer draws the declared substrate without automatic arrows or products.

The [README examples](../README.md#declaration-order) show how to add a competing halide or a duplicate occurrence. Only `persistence_test.mech` uses explicit carry-forward here. Drawn intermediates and products are illustrative templates.

## Notes

Examples are illustrative, not exhaustive.

They may evolve as the compiler, semantic engine, and renderer gain new capabilities.
