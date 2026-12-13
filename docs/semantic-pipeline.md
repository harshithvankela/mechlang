# Transform resolution

## One decision per step

After parsing and explicit persistence, `compile` builds a map of registry keys to molecular graphs. Distinct aliases represent distinct occurrences, even when they share a graph. The compiler calls `resolveTransforms(step, graphMap)` once. Its result stays internal.

| Consumer | Responsibility |
| --- | --- |
| `emitTransformWarnings(result)` | Print ordered validation facts once per step |
| `arrowsFromResolution(result)` | Project automatic arrows using the selected aliases and actual atom IDs |
| `productsFromResolution(result)` | Return product keys, mechanism and structured diagnostics |

Direct callers can still use `validateTransforms`, `inferArrowsFromTransforms` and `inferProducts` with `(step, graphMap)`. Each wrapper resolves independently. The direct arrow helper returns automatic suggestions even if the caller supplied arrows. During compilation a nonempty authored list replaces the entire suggestion list. Product eligibility is independent of authored arrows.

## Supported requests

The supported form operations are `form C-OH` and `form C-CN`. A supported break is `break C-X` with X equal to F, Cl, Br or I. Tokens are case-sensitive and ordered. One form and one break may appear in either order.

`findCarbonHalideBonds` follows connected edges by element in either storage direction and preserves local IDs and order. Eligibility additionally requires the exact registry representation.

- OH- has charge −1, one oxygen and no edges. Attack originates at oxygen.
- CN- has charge −1, one carbon and one nitrogen joined by one order-1 edge in the simplified template. Attack originates at carbon.
- CH3-X is neutral with one carbon, one matching halogen and only their single bond.

A free halide cannot supply a site. Another molecule with a relevant out-of-scope site prevents automatic selection. A missing unrelated graph can be ignored. Its structure cannot be examined.

| Resolution | Automatic arrows | Product result |
| --- | --- | --- |
| empty | None | No diagnostic |
| pair | Attack and departure in source order | SN2, CH3-OH or CH3-CN followed by X- |
| form-only | Attack if the donor and substrate are unique across all supported halides | Generic diagnostic |
| break-only | Departure for the unique matching substrate, regardless of donors | Generic diagnostic |
| missing | None | Generic diagnostic |
| ambiguous | None | One ambiguity diagnostic |
| unsupported | None | Generic diagnostic |

Only a pair supplies products. Other results have a null mechanism. The generic diagnostic is `unsupported-transform` with message `Unable to infer products for transform sequence.`

## Failure priority and diagnostics

Absent, null and empty transform arrays are empty. Malformed or unsupported sequences, including duplicates and extra operations, fail as a whole. Next come relevant unavailable or inconsistently named graphs, then ineligible structures, missing roles, ambiguity and finally unencodable selected references. A dotted alias or hyphenated local atom ID cannot be used in automatic references. Missing results retain any other role's ambiguity internally.

The resolver returns warning facts. Validation prints deduplicated missing nucleophiles, then missing bonds, then at most one skip warning for rejected recognized work. The CLI prints only structured ambiguity messages after compilation and before rendering, once per affected step with a one-based step number. The diagnostic groups list nucleophile before substrate, sorted aliases in ordinal order and zero-based source indices. Reversing operations changes indices and arrow order. Reordering declarations can change layout while preserving semantic selection.

The parser may discard malformed lines or truncate extra bond suffixes before resolution. Duplicate declarations of the same alias collapse to the last value. The compiler cannot recover those original lines. This heuristic supports drawing a narrow substitution pattern. Graph rewriting, atom conservation and propagation of inferred products across steps remain outside its scope.
