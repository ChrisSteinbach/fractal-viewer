# Large files outside the production size gate

`scripts/source-size.test.ts` holds what a visitor loads. This reviews the rest:
tracked TypeScript and JavaScript under `src/` and `scripts/` of 1,000 code
lines or more, counted the same way, plus the panel's markup and stylesheet.
It is a review. It changes no harness and no verdict.

67 files reach 1,000 lines. 66 did at `0c43cb64`; the new one is
`surface-material-digest.test.ts`, which pins the split GLSL generators.

| Family         | Files |   Lines | Disposition                                 |
| -------------- | ----: | ------: | ------------------------------------------- |
| Unit tests     |    42 | 108,447 | Follow the module splits, one family a time |
| Bench          |     3 |  24,040 | Cut the entry point by leg family           |
| Browser gates  |     9 |  14,082 | Cut one; keep the others whole              |
| Harness sheets |     9 |  14,196 | Keep whole                                  |
| Other scripts  |     4 |   5,366 | Keep the gate map and the three probe files |

## Before any of these cuts

A move of checking code can lose a check without failing anything. Each
follow-up records these before and after, and they must match:

- **Selection.** `node scripts/test-select.ts --list` for a change to the
  module under test. A test file runs when its import closure holds the change,
  and always when anything in the closure reads files
  ([ci-test-selection.md](ci-test-selection.md)). Keep file reads out of the
  new shared fixtures.
- **What ran.** The count and names of test cases, or the bench's row names and
  verdicts.
- **Time.** Wall time per file or per shard.
- **Memory.** Peak worker heap per file
  ([test-suite-memory.md](test-suite-memory.md)). A new jsdom file must let the
  event loop turn.

And a cut to verification never shares a change with a cut to the code it
judges, so that one side holds still while the other moves.

## Unit tests

The production split gave most of these a natural partition: one test file for
each new module or group of modules, with the shared fixtures in a
`*.fixture.ts`. A split does not narrow what a change selects when every part
imports the same entry module. It lets workers share the load.

Seconds are the sum of each file's test times with one worker on the
development machine. Peak heap was 108 MB or less in all twelve, far from any
limit, so memory is no reason to cut. Time is a reason only for the two Surface
estimator files.

| Test file                         | Lines | Seconds | Partition                                           |
| --------------------------------- | ----: | ------: | --------------------------------------------------- |
| `fractal/surface-de-gpu.test.ts`  | 9,993 |     3.6 | By WGSL core and packer, as `surface-de-gpu-*.ts`   |
| `app/persist.test.ts`             | 7,920 |     2.2 | By document domain, as `persist-*.ts`               |
| `app/surface-material.test.ts`    | 5,993 |     3.6 | By variant and install, as `surface-material-*.ts`  |
| `fractal/surface-de-4d.test.ts`   | 5,477 |    17.0 | By analysis, fold frontier and queries              |
| `fractal/surface-de.test.ts`      | 5,298 |    11.1 | The same cuts as its 4D twin                        |
| `app/surface-compute.test.ts`     | 4,907 |     2.1 | Move plan, raster and sample cases to those modules |
| `app/flame-worker-core.test.ts`   | 4,171 |     1.3 | By backend, 4D render, system swap and tiling       |
| `fractal/flame.test.ts`           | 3,751 |     0.6 | Accumulation apart from display                     |
| `fractal/flame-gpu.test.ts`       | 3,094 |     0.7 | Wire and packing apart from the kernels             |
| `app/state.test.ts`               | 3,073 |     0.0 | By reducer domain, as `state-*.ts`                  |
| `app/surface-eligibility.test.ts` | 2,703 |     1.0 | By route, as `surface-eligibility-*.ts`             |
| `fractal/variations.test.ts`      | 2,665 |     0.1 | Catalog apart from parameters and folds             |

The 30 other test files are between 1,000 and 2,500 lines, each about one
module. Split one when work on its module makes the file hard to use.

## Bench

`gpu-bench/main.ts` is 21,567 lines. One function, `runSurfaceDeSection`, spans
8,882 physical lines, and `runSurfaceTransportAgreementLegs` 1,308. The sibling
modules (`sphere-inversion-legs.ts`, `real-light*.ts`, `glass.ts`) show the
shape: a leg family in a module of its own, handed the device and the reporter.

- Keep in the entry: the URL parameters, the scenario roster, the order of the
  legs and the one result object.
- Move out by family: the DE agreement legs, the transport legs, the frame
  legs, the flame scenarios, and the f32 estimator mirrors.
- CI runs the sweep all or nothing, from the bench's import closure, and names
  its shards after scenarios (`gpu-ci-shard-minutes.json`). Neither changes if
  the scenario names stay.
- Before and after: the same row names and verdicts on SwiftShader and on a
  real driver, and the same shard roster.

`sphere-inversion-legs.ts` (1,326) and `glass.ts` (1,147) are each one family.
Keep them.

## Browser gates

`tiling-ui.verify.mjs` (4,227) holds several independent legs; the longest,
authoring, is 513 lines. Move leg bodies into `scripts/lib/`, keeping the
verdicts and the order in the gate. The other eight are between 1,000 and
1,950 lines and each judges one subject from one browser session. Keep them.

## Harness sheets

Each is the record of one measurement: its fixtures, its arms and its verdict
read together, and the recorded numbers come from that text. Keep them whole.
`spherefold-radius-sweep.harness.ts` is at exactly 1,000.

## Other scripts

`gate-map.ts` (1,600, up 265 from the new module paths) is one table that one
test checks. Keep it. Keep the other three too:
`pattern-release-fixtures.mjs` is imported by the pattern release check and
four Surface gates, and `video-export-quality.probe.mjs` and
`march-readback-ab.mjs` are the instruments behind recorded measurements
([modules/app-runtime.md](modules/app-runtime.md),
[surface-compute-renderer.md](surface-compute-renderer.md)).

## The panel's markup and stylesheet

`index.html` is 4,799 physical lines and `style.css` 3,453. The markup is read
as one page by the panel's tests and by the contrast gate, and the cascade
depends on the stylesheet's order. Cutting either needs a build step or an
import order that keeps the cascade. Neither pays for itself on line count.
Keep them.

## Proposed follow-ups

Each is mergeable alone.

1. Cut the bench entry point by leg family, DE agreement first.
2. Partition the Surface WGSL, DE and GLSL tests along the module families.
3. Partition the codec's tests by document domain, as the codec now is.
4. Partition the compute renderer's and Flame worker's tests.
5. Move `tiling-ui`'s legs into `scripts/lib/`.
