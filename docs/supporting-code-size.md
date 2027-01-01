# Large files outside the production size gate

`scripts/source-size.test.ts` holds what a visitor loads. This reviews the rest:
tracked TypeScript and JavaScript under `src/` and `scripts/` of 1,000 code
lines or more, counted the same way, plus the panel's markup and stylesheet.
It is a review. It changes no harness and no verdict.

68 files reach 1,000 lines (counted 2026-12-29).

| Family         | Files |   Lines | Disposition                                 |
| -------------- | ----: | ------: | ------------------------------------------- |
| Unit tests     |    41 | 103,962 | Follow the module splits, one family a time |
| Bench          |     7 |  16,121 | Cut the Surface section by kernel core      |
| Browser gates  |     7 |  11,841 | Cut one; keep the others whole              |
| Harness sheets |     9 |  14,194 | Keep whole                                  |
| Other scripts  |     4 |   4,836 | Keep all four                               |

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

| Test file                          | Lines | Seconds | Partition                                           |
| ---------------------------------- | ----: | ------: | --------------------------------------------------- |
| `distance/surface-de-gpu.test.ts`  | 9,992 |     3.6 | By WGSL core and packer, as `surface-de-gpu-*.ts`   |
| `app/persist.test.ts`              | 7,920 |     2.2 | By document domain, as `persist-*.ts`               |
| `surface/surface-material.test.ts` | 5,989 |     3.6 | By variant and install, as `surface-material-*.ts`  |
| `surface/surface-compute.test.ts`  | 4,907 |     2.1 | Move plan, raster and sample cases to those modules |
| `distance/surface-de-4d.test.ts`   | 4,650 |    17.0 | By analysis, fold frontier and queries              |
| `distance/surface-de.test.ts`      | 4,607 |    11.1 | The same cuts as its 4D twin                        |
| `flame/flame-worker-core.test.ts`  | 4,169 |     1.3 | By backend, 4D render, system swap and tiling       |
| `flame/flame.test.ts`              | 3,751 |     0.6 | Accumulation apart from display                     |
| `app/state.test.ts`                | 2,713 |     0.0 | By reducer domain, as `state-*.ts`                  |
| `app/surface-eligibility.test.ts`  | 2,703 |     1.0 | By route, as `surface-eligibility-*.ts`             |
| `shape/variations.test.ts`         | 2,652 |     0.1 | Catalog apart from parameters and folds             |
| `chaos/chaos-gpu.test.ts`          | 2,585 |     0.7 | Wire and packing apart from the kernels             |

The 29 other test files are between 1,000 and 2,500 lines, each about one
module. Split one when work on its module makes the file hard to use.

### Document codec split

The 571 codec cases now follow the codec's domains. Each suite still exercises
the public wire and snapshot entry points. The shared fixture supplies a fresh
snapshot and raw payload helpers. Node's browser-compatible base64 functions and
the existing injected location, history and storage objects cover these cases.

| Suite                   | Cases |
| ----------------------- | ----: |
| Scene, link and storage |    60 |
| Transform fields        |    76 |
| Variations              |    35 |
| Renderer settings       |    89 |
| Look                    |   186 |
| View                    |    55 |
| Subjects                |    46 |
| Emitters                |    24 |

Compared against main before the split, all 571 case names and verdicts match.
For each of the nine codec modules, the selector still reaches every codec
case and exactly the same files outside these suites. With six workers, the
eight suites took 2.83 seconds wall time, down from 3.66 seconds for the one
jsdom file. Peak reported heap in a worker went from 95 MB to 40 MB.

### Surface compute and Flame worker tests

Surface's renderer suite went from 5,895 to 616 physical lines. The pure
batch, raster and transport checks sit by those modules. Session, system
swap, lighting, optics and shader agreement have focused suites at
their original entry points. The existing plan and sample suites keep their
device-free checks. Flame's worker suite went from 5,149 to 1,042 physical
lines, with backend, display, 4D view, system swap and tiling checks alongside
it. Each renderer shares its fake device or worker harness within its part.

The seven original suites and eighteen resulting suites ran the same 446
named cases, all passing. One-worker wall time went from 7.25 s to 9.56 s,
with more per-file imports. Peak reported worker heap fell from 106 MB to
74 MB. The CI selector chose identical unrelated test files for all fifteen
sampled production changes. For example, a renderer entry change now selects
six Surface suites instead of the original combined suite. A Flame worker core
change similarly selects six worker suites. Pure Surface batch and raster
checks can run without loading the renderer fixture.

### Surface distance and material checks

The four large files above are now 35 suites with shared, file-read-free
fixtures. The CPU estimators have matching analysis, queries, symmetry, fold and
emitter suites, plus a 4D slab suite. The WGSL tests follow the packers and
kernel families, and the GLSL tests follow the installed variants and fragment
arms.

The 1,388 case names and verdicts matched across the four partitions and their
neighboring suites, including 976 cases moved from the four original files. All
273 suite and helper bodies matched after formatting. For 27 representative
production files, the CI selector chose the same suites once the fragments were
mapped to their original file. The four families measured as follows on one
worker. Test seconds are the sum of the time spent in each family's files.

| Original family | Checks | Test seconds before | Test seconds after | Peak heap before | Peak heap after |
| --------------- | -----: | ------------------: | -----------------: | ---------------: | --------------: |
| 3D CPU distance |    157 |               10.88 |              11.49 |            50 MB |           38 MB |
| 4D CPU distance |    146 |               16.38 |              17.09 |            55 MB |           43 MB |
| GPU distance    |    472 |                3.73 |               4.95 |            71 MB |           53 MB |
| GLSL material   |    201 |                3.71 |               4.28 |            96 MB |           81 MB |

Wall time for all 1,388 cases moved from 71.01 to 80.22 seconds on one worker
and from 19.41 to 24.00 seconds on six. The partition groups checks with their
modules and reduces peak worker heap. More files add startup and transform time.

## Bench

Until 2026-12-29 one page compared every renderer: `gpu-bench/main.ts`, 21,567
lines. Now each renderer has its page (`flame-page.ts`, `glass-page.ts`,
`real-light-page.ts`, `surface-page.ts`), and what the page held stands in modules by
subject: the scenarios, the engines and the runs of Flame; the rows, the systems, the
f32 mirrors and the leg families of Surface. Everything was moved as it stood. The
names of the scenarios and the shard roster are the same.

`runSurfaceDeSection` went from 8,884 to 1,136 physical lines. The section
builds its CPU fixtures and runs the GPU legs in order through the
`surface-bench-*.ts` modules. Each core owns its agreement code. The lens,
slab, shape-trap, march and finished-frame checks each have their own modules
for cases that span cores. The driver owns the result and the device lifecycle,
including the canary, final verdict and teardown.

The full comparison on a quiet RX 7900 XTX matched 167 agreement rows,
20 cross-check rows, four transport rows and all 456 boolean results in order.
The 19 kernel canvases matched byte for byte. The split run took 422 seconds
with `npm run bench:surface -- --chrome=bundled --display=:0 --duration=1`.
[Surface's comparison protocol](gpu-bench-surface.md).

## Browser gates

`tiling-ui.verify.mjs` keeps the CLI, fixture roster, verdicts and execution
order. Its independent legs and shared browser setup now live in nine
`scripts/lib/tiling-ui-*.mjs` files. The gate went from 4,853 to 816 physical
lines. The other six large gates each judge one subject from one browser
session and stay whole.

The full 800×640 settled run on a quiet Radeon RX 7900 XTX produced the
same 231 passing rows in order and the same 51 PNG filenames before and
after the move. Wall time was 162.35 s and 161.06 s, respectively. Peak
sampled Node runner heap was 59.1 MiB and 59.0 MiB. The selector returned
identical test lists for changes to the gate (35 files), `tiling-section.ts`
(107), `tiling.ts` (315), and `tiling-de.ts` (36).

## Harness sheets

Each is the record of one measurement: its fixtures, its arms and its verdict
read together, and the recorded numbers come from that text. Keep them whole.
`spherefold-radius-sweep.harness.ts` is at exactly 1,000.

## Other scripts

Keep all four:
`pattern-release-fixtures.mjs` is imported by the pattern release check and
four Surface gates, and `pattern-release.probe.mjs`,
`video-export-quality.probe.mjs` and `march-readback-ab.mjs` are the
instruments behind recorded measurements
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

1. The `runSurfaceDeSection` partition is recorded above.
2. The Surface WGSL, DE and GLSL partition is recorded above.
3. Partition the codec's tests by document domain, as the codec now is.
