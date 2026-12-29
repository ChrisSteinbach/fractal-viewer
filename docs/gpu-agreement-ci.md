# GPU agreement CI

## When it runs

| When                                | What is compared                        |
| ----------------------------------- | --------------------------------------- |
| after every merge into `main`       | each renderer that the change can reach |
| every night at 03:17 UTC, on `main` | every renderer                          |
| by hand, on any branch              | every renderer                          |

The renderers here are Flame, Glass and Real light. Surface's own kernels are compared
by hand ([gpu-bench-surface.md](gpu-bench-surface.md)).

No merge and no deploy waits for it. `npm test` says when it is red, and then it is
mended or reverted before other work (`docs/gates.md`).

**A change to a kernel, to how its input is packed or to its CPU reference is compared
on a real graphics card before its pull request:**

```sh
npm run bench:gpu -- --chrome=bundled --display=:0 --duration=1
```

All 63 scenarios passed there in 14 minutes (RX 7900 XTX, 2026-12-29), and
`--scenarios=a,b` takes only those that the change is about. A new scenario, or one with
a new budget or threshold, also runs with `--swiftshader` in place of `--display=:0`:
that is what GitHub judges it on.

### Why not before a merge

Until 2026-12-29 it ran on every pull request, had to pass before a merge, and ran once
more before a deploy unless an older run had covered the same content. From 29 November
on, that came to this:

- 141 runs on pull requests compared everything, in 33 minutes on average and with
  about 650 runner-minutes each. 139 of them passed.
- Five runs of any kind were red, first attempts and nights included: three ran out of
  time, one job was called off by GitHub, and one had found a difference
  (`flam3-batch-8` on SwiftShader, 0.029 where 0.02 is allowed; 0.0079 on the card).
- 13 of the last 73 had no drawing code behind them. Twelve were updates of
  dependencies.

So every change waited half an hour, and one in 141 for a reason. That one would now be
on `main`, and perhaps live, for half an hour.

What spared `main` and the deploy a second run of the same content went with it: a
search for an older run with the same git tree, and a wait of up to 45 minutes for one
that was still going (`git log -- scripts/gpu-ci-swept.mjs`). Without a run before the
merge there is nothing to reuse.

### After a merge

The change is what is new since the newest commit of `main` on which a run passed, not
since the commit before the push. A run that was red or called off is thereby made up for
by the next one. And no number of small changes adds up to a kernel that nobody compared:
a run that compared nothing has shown that its commit has the same kernels as the one it
started from. That holds for each renderer alone. Without such a commit, or when GitHub
does not answer, everything is compared.

One run at a time. Of the merges that come meanwhile only the newest is compared, which
covers the others. The night's run has a place of its own, so no merge takes it away.

At most 26 shards run at once. GitHub gives this account 40 jobs, and neither CI on a
pull request nor a deploy should queue behind this. With the measured minutes of each
scenario the whole takes 29 minutes that way, and 21 with all 40.

## What can reach it

`scripts/gpu-ci-impact.ts` walks the TypeScript/JavaScript imports from each
renderer's page and from the script that visits the pages (`COMPARED`). Static
imports, re-exports, literal dynamic imports, type imports and relative URL assets
count. It walks both the base and head trees, so removing an import cannot erase the
old dependency's ownership. Package imports are checked against `package.json`;
package and lockfile changes themselves choose every renderer.

A renderer's 3D and 4D half go together: its backend, CPU references, packing,
shared maths and fixtures meet in its page. There is no list of kernel paths, and
none of which feature belongs to which scenario.

For each renderer and each changed path, in order:

1. If the renderer is made of it, before or after the change, the renderer is
   compared. Imported documentation and raw assets count.
2. Otherwise `docs/**`, Markdown and `.beads/**` are inert, as under the old
   workflow policy.
3. The selection's own two files choose every renderer.
4. What the bench can only reach by importing it — a JavaScript or TypeScript
   module under `scripts/` or `src/`, and a stylesheet or page under `src/` —
   is decided by closure membership alone, **new, deleted and renamed files
   included**. Git diff disables rename detection, so both paths are checked.
   `src/app/public/` (served by path), the bench directory's pages and ambient
   `.d.ts` declarations are outside this rule.
5. Everything else chooses every renderer: configuration, dependencies,
   workflow/runner edits, assets and files the policy does not understand.

Rules 3 to 5 replaced a stricter pair that swept for any new file and for any
changed import edge under `src/`. Neither added a proof: both closures are
rebuilt for each decision, so a route into one has to pass through an edit to a
file already in it. They did add sweeps — a colour picker whose files are all
outside the closure ran all 63 shards, and four of nine consecutive full PR
sweeps had nothing that could reach GPU code.

An unresolved or ambiguous import, unknown package or alias, computed import, glob loader,
unsupported import assignment, parse failure or missing root chooses the renderer
whose page led to it, and unavailable git history every renderer. Symlink/submodule source, worker and
generated-function loaders, and the vm executors are also uncertain — except a
`Worker`/`SharedWorker` whose first argument is the two-argument
`new URL(spec, base)` form, which is the module-reference shape the URL branch
resolves (a dynamic spec still throws through it). Runtime
file reads and fetches are DATA, not module edges: they name no module this
walker can resolve, and their output can only execute through one of the
executors it refuses, so `readFile`/`readFileSync`/`fetch` create no edge and
refuse nothing (see _The readFile uncertainty_ below). Selector execution failure makes the aggregate
red. Unsupported scenario-roster structure also makes it red because the union
cannot then be established. New dependency syntax must earn support through
tests before it can prove independence.

`gpu-ci-plan.json` records the reasons for each renderer, the roster and the chosen
jobs. The job summary shows the reasons.

## What it runs

If Flame is compared, `--backend-smoke` comes first: the production 3D/4D plain/tiled
programs compile, warm up, accumulate, return nonempty staging readbacks, and
run both GPU downsample passes. Display downsampling uses the existing CPU
comparison and thresholds. The small 64×48 accumulation buffers and a single
dispatch make this a backend liveness check, with its own `backendSmoke`
verdict and five-minute script cap. It never reports statistical agreement.
The ordinary image/numeric agreement budgets, thresholds and ss=1 check are
unchanged. A failed smoke prevents spending the entire agreement matrix on
invalid WGSL or an unavailable GPU path.

Each renderer has a page of its own under `src/app/gpu-bench/`, and a run visits those
it is asked for, one after the other. Glass's page
([rounded-glass.md](rounded-glass.md)) and Real light's
([surface-real-light.md](surface-real-light.md)) have one check each and get a job
each. Surface's own kernels are compared by hand
([gpu-bench-surface.md](gpu-bench-surface.md)).

For Flame's page the selector reads the literal `SCENARIOS` definitions
(`flame-scenarios.ts`) with the TypeScript parser. Names and dimensions follow any spread properties so their identity is
statically checkable. It generates one shard per scenario, using the browser's
existing round-robin partition with the roster length as its denominator; no
scenario list is copied into YAML. Tests compare every generated shard with
the browser's partition and check the exact union, including roster growth
beyond the former 27-shard ceiling. An added scenario gets its own job instead
of changing which expensive cases must share a deadline. Each individual
scenario still has to fit the whole-shard cap, 45 minutes since 2026-12-03
("The whole-shard cap outgrown by one scenario" below), under a 55-minute job
guard. The two checks of Flame's that belong to no scenario (ss=1 and both
adaptive-display arms) run once per sweep, in shard 1; every other shard
records them as `delegated` (see "The standalone checks run once per sweep"
below).

Commands:

```sh
# Everything in one local browser, in software (20-minute stall cap per completed scenario).
npm run bench:gpu -- --chrome=bundled --swiftshader --duration=1
# Everything on GitHub, including backend smoke.
gh workflow run gpu-agreement.yml --ref BRANCH
# Fast local backend check.
npm run bench:gpu -- --chrome=bundled --swiftshader --backend-smoke
# What a change would have compared, and the whole manifest, without running a GPU.
node scripts/gpu-ci-plan.mjs --base=BASE_SHA --head=HEAD_SHA
node scripts/gpu-ci-plan.mjs
# Reproduce hosted timing evidence (completed runs only).
node scripts/gpu-ci-metrics.mjs RUN_ID
```

The planner reads the roster from the checkout: check out `HEAD_SHA` when
inspecting another revision. The local browser may tire during a long software
sweep; the hosted partition is the isolated full-matrix form. A surface bench
remains its separate gate; this policy does not replace it.

The last job, `gpu-agreement`, passes only when the selection succeeded, everything that
it chose passed and nothing else ran. Failure, cancellation, missing outputs and
unexpected skips fail it. Without it a run would also be green when nothing was selected
by mistake, because GitHub skips the jobs then.

## Measurement record

### One page for every renderer, until 2026-12-29

One page compared everything, so it was made of the files of every renderer. A change to
Glass alone ran Flame's 63 jobs, and so did a change to Surface, which CI does not even
compare. Now each renderer has a page. By today's imports, the 142 pull requests that
were merged from 29 November on would have led to this:

| Compared             | After how many of 142 | Jobs each time |
| -------------------- | --------------------: | -------------: |
| before: the one page |                    97 |             64 |
| Flame                |                    72 |             64 |
| Glass, Real light    |                    96 |              2 |
| nothing              |                    45 |              0 |

49 of the 72 change maths or drawing code that Flame uses. The others come through
settings, packages, data files, the presets or the app's state, none of these more than
a few times. Leaving out the settings of linters, for one, would have spared a single
run, so there is no rule for it.

Flame's page is made of 155 files, Glass's of 365 and Real light's of 377: those two
still take their scenes from the app.

A page is only as narrow as its fixtures. Two of Flame's scenarios need the ball around
their system, and took it from Surface's distance estimate. They take it from the
preparation now, which measures the ball and nothing more. That alone was 19 files, and
the numbers are the same bit for bit.

### The minute that every job waited, until 2026-12-29

The scripts that serve the page themselves read the port from Vite's announcement
and, without one, went on with the usual port after a minute. On GitHub Vite
colours what it prints, and the codes stand between the colon and the digits: no
job there ever read the port. Each of the 64 jobs of a comparison waited 60 seconds
for nothing, and so did the smoke test in CI, which every pull request waits for.
Nobody saw it, because nothing failed. `scripts/lib/dev-server.ts` reads past the
codes, and a server that has not said where it serves is now an error.

### scripts/ outside the bench's closure, 2026-09-11

Every file under `scripts/` used to read as `unclassified configuration/asset`,
so editing one browser gate cost a full 36-shard sweep. A gate cannot reach
the kernels: nothing the bench imports imports it. `GPU_ROOTS` already carried
`scripts/gpu-flame-bench.mjs`, so the closure was tracked; only the
classification treated everything outside `src/` as unknown.

CLOSURE MEMBERSHIP ALONE DECIDES A `scripts/` MODULE, deliberately with no
import-edge check of its own — the check `src/` files get. Two reasons, and
the second is the load-bearing one:

1. The closure is recomputed over the HEAD tree, so a script that BECOMES
   reachable is already caught there as an agreement dependency.
2. Parsing them would gain nothing — membership is the whole decision — and
   parsing buys an uncertainty surface instead: one refused loader in any of
   the 137 files, however unreachable from the bench, falls the WHOLE
   selection back to `analysis uncertainty`. (The original text here argued
   from `readFileSync`/`fetch` being refused; since 2026-09-12 those are
   classified as data readers, not loaders — see _The readFile uncertainty_
   below — and the argument now rests on the refused loaders that remain,
   which `scripts/` files also use.)

The bench's only runtime spawn is `npm run dev`; it loads no `scripts/` file
by path (both `scripts/…` strings in it are comments, verified), so imports
are the whole story.

`SELECTION_MACHINERY` — `gpu-ci-impact.ts` and `gpu-ci-plan.mjs` — never takes
the independence path. Nothing imports them from the bench, so closure
membership would call them independent, and a gate must not narrow itself on
its own authority. The sweep does not validate them
(their tests do), so this buys attention rather than proof.

Measured on real commits:

| Changed                    | Before          | After                            |
| -------------------------- | --------------- | -------------------------------- |
| one `*.verify.mjs` gate    | full, 36 shards | independent                      |
| three gates at once        | full, 36 shards | independent                      |
| a `*.harness.ts` sheet     | full, 36 shards | independent                      |
| `gpu-flame-bench.mjs`      | full            | full — agreement dependency      |
| `gpu-bench-diagnostics.ts` | full            | full — agreement dependency      |
| `gpu-ci-impact.ts`         | full            | full — selection's own machinery |
| `src/fractal/flame-gpu.ts` | full            | full — agreement dependency      |
| `scripts/tsconfig.json`    | full            | full — unclassified (non-module) |

On the stale-bundle change's own 39-file diff that collapsed 38 reasons to
three — two new files and one `tsconfig.json`. The new files no longer count
(rule 4 above); the `tsconfig.json` still does.

NOT EXTENDED TO `.github/workflows/`. `deploy.yml` cannot affect kernel
agreement but `gpu-agreement.yml` defines the sweep, so the answer there is a
closure too — over YAML `uses:`/`workflow_call` edges, which this selector has
no machinery to read. It analyses TypeScript and JavaScript imports; inventing
a second graph for a handful of rarely-edited files is not worth the surface.

### The readFile uncertainty, 2026-09-12

The machine-quiet work moved per-process GPU-busy attribution into
`scripts/lib/machine-quiet.mjs` and imported it from the bench — putting a
`fs.readFile` caller INSIDE the closure the selector parses. `imports` refused
file readers (`fetch`/`readFile`/`readFileSync`) as unknown loaders by design,
so every selection from then on fell back to the same reason and planned the
full sweep for EVERY diff — the same shape as the `new URL` failure below: one
refusal in a file the every-run closure parses disables the selector entirely.
Measured at the worst, a diff with ZERO changed files planned `full=true`,
36 shards; PR 404's select log carried the reason verbatim while its diff
touched no kernel:

    analysis uncertainty: Error: unknown loader in scripts/lib/machine-quiet.mjs

The refusal was the wrong CLASSIFICATION for these three loaders, not a
missing exception. A readFile/fetch returns bytes: it names no module, cannot
put one in the graph, and its result can only execute through one of the
executors the walker refuses — direct eval, `new Function`, `Worker`, a
`require` member, `import.meta.glob` — each on its own, wherever it appears.
The reclassification closes the composition gap it would otherwise open by
refusing the `vm` executors (`runInContext`/`runInNewContext`/
`compileFunction`, `SourceTextModule`), which until then the readFile refusal
had been standing in front of. Re-anchoring `eval` past its exact form was
tried and REVERTED within the same session: a word-level match hits the word
`eval` anywhere in an expression's source text, and the bench's `main.ts`
carries IIFEs whose bodies legitimately contain `mode: "eval"` strings — the
real-checkout pin caught it before commit.

Replayed over real commits after the fix:

| Range                                 | Before                                 | After                                     |
| ------------------------------------- | -------------------------------------- | ----------------------------------------- |
| zero diff (`--base=HEAD --head=HEAD`) | full, 36 shards — the uncertainty      | independent, 0 shards                     |
| tracker sync only                     | full, 36 shards — the same uncertainty | independent, 0 shards                     |
| the `deploy.yml` admission edit       | full, 36 shards — the same uncertainty | full — `unclassified configuration/asset` |

The last row is the designed behavior, not the regression: a workflow edit is
the class the selector deliberately cannot classify (see the NOT EXTENDED note
above), so it sweeps — but now for a REASON, rather than because the selector
cannot reason at all. The closure-only reader that motivated the change still
sweeps as an agreement dependency when it itself changes: it is bench runtime
code.

### The worker idiom refused its own resolvable URL, 2026-09-13/27

Every PR touching `src/app/main.ts` selected a FULL sweep with

    analysis uncertainty: Error: unsupported runtime loader in src/app/main.ts

because the walker's loader refusal ran BEFORE the visitor could descend into
the URL node: `new Worker(new URL("./cloud-worker.ts", import.meta.url),
{ type: "module" })` is exactly the bundler idiom the `new URL` branch above
exists to resolve, but that branch only ever saw URLs standing alone. The
Worker/SharedWorker/Function/`SourceTextModule` refusal is otherwise right —
those loaders take CODE, not a specifier — so the fix narrows it, never
widens the closure: a Worker whose first argument is the TWO-argument
`new URL(spec, base)` form is let through to the URL branch, which adds the
literal spec (and still throws for a dynamic one, `unknown import`); a string
specifier (`new Worker("./x.ts")`), a variable, or a one-argument URL inside a
Worker all stay refused, each pinned. The shipped entry point carries four of
the idiom, `src/app/custom-mesh-importer.ts` one more, so this was not a
hypothetical surface.

Replayed over real commits after the fix (the first is the recorded forced
sweep this subsection is named for):

| Commit / range                       | Before                                                                                                                                            | After                                                                                           |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `51713a07` (only `src/app/main.ts`)  | full — the uncertainty above                                                                                                                      | independent, 0 shards                                                                           |
| `e8f912a` (12 files incl. `main.ts`) | full — `new/deleted/renamed file` + `agreement dependency: flame-worker-core.ts`, then the throw cut the reason loop before its last changed file | full — the same two reasons plus `agreement dependency: src/fractal/flame.ts`, uncertainty GONE |

The second row is the designed behavior, not a missed save: that commit
genuinely touches the bench's runtime, so it sweeps — and the fix even
improves the record, since the throw had been aborting the reasons loop
mid-way, hiding files that had earned their own named reason. The sweep is
now selected wholly by analysis; the uncertainty is no longer one of the
reasons.

### The selector was inert until 2026-09-10

Every run selected a FULL sweep whatever changed, so the impact machinery
this document describes was delivering none of the savings measured below.
Four hosted runs and three local replays all reported the identical reason:

    analysis uncertainty: Error: unknown import in scripts/gpu-flame-bench.mjs

`gpu-ci-impact.ts` treated EVERY `new URL(...)` as a possible module
reference. `scripts/gpu-flame-bench.mjs` builds one runtime HTTP address from
a template literal, which is a `TemplateExpression` rather than
`isStringLiteralLike`, so analysing that file threw and the whole selection
fell back. The file is in the closure every run analyses, so every run paid
it.

The branch exists for the bundler idiom `new URL(spec, import.meta.url)`,
the only form the tests covered. A ONE-argument `new URL(x)` cannot be a
module reference at all: a relative specifier with no base is a runtime
TypeError, so the argument is always an absolute runtime address. The
branch now requires a second argument. A dynamic first argument BESIDE a
base still fails closed — that one genuinely cannot be resolved, and a test
pins it so the narrowing cannot drift into unsoundness.

Replayed over real commits after the fix, the selector discriminates:

| Commit    | Change                       | Before | After                                     |
| --------- | ---------------------------- | ------ | ----------------------------------------- |
| `7ed79ce` | AGENTS.md only               | full   | independent, 0 shards                     |
| `883c60c` | tracker sync only            | full   | independent, 0 shards                     |
| `2c7f121` | touches `surface-compute.ts` | full   | full — `agreement dependency`             |
| `616e4f3` | adds a repro script          | full   | full — `unclassified configuration/asset` |

### The first measurements, 2026-09-07

The old broad trigger ran the same matrix for an independent UI source edit
as for a kernel/CPU-oracle edit. The baseline below therefore measures the
work that either class paid, with the unchanged 32-scenario roster.

Baseline: [main run 34129315979](https://github.com/ChrisSteinbach/fractal-viewer/actions/runs/34129315979),
commit `69f26681aee10e0c6680208dd7032ff442f1fa63`, 2026-09-07:

| Quantity                                           |              Observed value |
| -------------------------------------------------- | --------------------------: |
| Full workflow elapsed time, creation to completion |                      28m37s |
| Allocated runner time, 27 successful jobs          |              324.65 minutes |
| Agreement-step time summed across jobs             |              315.78 minutes |
| All setup, upload and teardown time combined       |        8.87 minutes (2.73%) |
| Longest job / longest agreement step               |             19m35s / 19m19s |
| GPU timed throughput across scenarios              | 61,353–182,471 iterations/s |

These are elapsed job allocations, not rounded billable minutes. The first
20 jobs were admitted before the remaining seven; the completion tail extends
about nine minutes beyond the longest individual job. Logs and API job/step
timestamps distinguish queue time from execution. The measurement helper
reproduces wall time and runner-minute totals without downloading images.

The independent-source probe changed one existing `src/app/ui.ts` tooltip,
with identical imports, in a disposable PR against the implementation branch.
Its GPU workflow [34155886040](https://github.com/ChrisSteinbach/fractal-viewer/actions/runs/34155886040)
passed with `full: false`, both GPU jobs skipped, and the stable aggregate
green. It took **5m08s elapsed and 0.467 runner-minutes**: selection used 25s
and the aggregate 3s. The remaining 4m40s was queue/orchestration time while the
separate full matrix occupied the hosted runner pool. This deliberately reports
the observed wall time under contention, not 28 seconds as a latency claim.
Against the old policy's identical-GPU-input baseline, allocated runner time
fell **99.86%**; no agreement scenario ran. The before row reuses the measured
full sweep because the tooltip changes none of its inputs; it does not claim a
second historical run of that exact tooltip commit.

The same probe's [ordinary CI run 34155886067](https://github.com/ChrisSteinbach/fractal-viewer/actions/runs/34155886067)
passed all four required checks: lint, build, test and WebGL smoke. This proves
the required-check acceptance path on GitHub, beyond the selector unit test.
The disposable [probe PR #377](https://github.com/ChrisSteinbach/fractal-viewer/pull/377)
was then closed without merging and its branch removed.

The GPU-sensitive harness/workflow implementation selected both groups in
[full run 34155672849](https://github.com/ChrisSteinbach/fractal-viewer/actions/runs/34155672849),
commit `2d1ccdad7635e32886b1f0f321888a52e8984271`. All 30 jobs passed: selection,
backend smoke, 27 agreement shards and the aggregate. Its logs contain exactly
the current roster's **32 distinct passing scenario records**, including all
image and downsample comparisons; all 27 standalone ss=1 checks passed too.

| Change class / policy                               | Full scenarios | Workflow elapsed | Allocated runner-minutes |
| --------------------------------------------------- | -------------: | ---------------: | -----------------------: |
| Old policy, either independent or sensitive source  |             32 |           28m37s |                   324.65 |
| New policy, measured independent tooltip PR         |              0 |            5m08s |                    0.467 |
| New policy, measured sensitive 3D/4D harness change |             32 |           25m54s |                   295.22 |

The full after-run spent 283.15 summed minutes in agreement steps. Its selector
took 21s, backend-smoke job 136s (129s in the browser/runner step), and aggregate
5s. The longest shard remained 19m35s, with a 19m17s agreement step. The smaller
full-run total is **run-to-run execution/queue variation, not a reduction in
agreement coverage or a claimed kernel optimization**: sensitive changes
still run the same complete workload, plus the early backend check. The
ordinary required checks also passed in
[implementation CI run 34155672887](https://github.com/ChrisSteinbach/fractal-viewer/actions/runs/34155672887).

Local backend smoke on 2026-09-07: all four programs passed on bundled Chromium
SwiftShader in **23.15 seconds of page work**. Injecting invalid WGSL into the
4D module produced a named 4D compilation failure and process exit 1 after the
two 3D programs passed. The injected source was restored. This is a negative
execution check, in addition to the selector's unit tests. Removing
`navigator.gpu` through a browser initialization script also produced a fatal
"WebGPU is not available" result, with no completion or smoke pass.

## Execution substrate and batching

The repository is public and had **zero configured self-hosted runners** when
queried on 2026-09-07. Standard GitHub-hosted public-repository jobs have no
runner-minute charge; [larger runners remain billed](https://docs.github.com/en/billing/concepts/product-billing/github-actions).
Runner-minutes here measure resource use and waiting, rather than a claimed
dollar saving. No paid runner was provisioned and no workstation was enrolled.

Batching has a small ceiling on this baseline: even eliminating all setup,
upload and teardown saves at most 8.87 of 324.65 minutes. A first-fit-decreasing
replay of the measured **whole shard steps**, pairing only when their sum fits
18 minutes, reduces 27 allocations to 24 while preserving the pre-existing
longer singletons. At the observed average overhead that saves only about
0.99 runner-minutes. Allowing pairs right up to 20 minutes gives 17 allocations,
but one reaches exactly the script cap, before browser startup variation. That
is not a safe replacement for the measured partition. These are batching
models, not additional hosted runs, and retain the per-shard ss=1 work.

The available local workstation has an i9-9900K (8 cores/16 threads) and Radeon
RX 7900 XTX, Mesa 25.2.8. `glxinfo -B` identifies that real driver; it is not the
Iris described by older machine notes. Real-GPU results must identify their
WebGPU adapter as well. A workstation run measures single-machine execution,
not hosted queue/cold-start time or a production self-hosted service level.

The attempted full real-driver union on 2026-09-07 used bundled Chromium,
`--display=:0 --duration=1`, on an otherwise quiet machine. The page reported
`amd rdna-3` and completed ten scenarios through `kaleido`, then the browser
closed during `variation-zoo`. The process exited 1 at **179.16 seconds**;
the error's cause was `Target page, context or browser has been closed`, not
an elapsed 20-minute deadline. No full agreement verdict or complete result
artifact was produced, so this is **inconclusive for agreement and a failed
full-gate execution**, not a measured speedup for all 32 scenarios. It provides
no basis to replace the successful hosted topology. Browser isolation would
need a separate measured trial before promoting this substrate.

The 2026-09-08 investigation repeated the original launch on the same Radeon
and Mesa stack, bundled Chromium revision 1234 (Chrome 151), with the original
runner from `026f2b2`. Fresh-browser `variation-zoo` passed in **35.876s of
browser lifetime**; the original full, single-browser run passed **all 32
scenarios (19 3D, 13 4D) and ss=1 in 575.675s of browser lifetime**, exiting
normally with code 0 and no signal. These times run from Playwright's browser
launch to process exit, including screenshots, and exclude dev-server startup
and the runner's remaining startup timer. Each returned scenario name was
checked against the source roster and every comparison/downsample verdict
was true. This did not reproduce the historical exit and does not identify
its cause. The original journal adds only the Chromium scope finishing, with
no crash, OOM or driver report in the surrounding interval.

Startup diagnostics did reveal a separate launch defect: setting `DISPLAY`
alone still selected Wayland on this desktop, and Chromium reported
`'--ozone-platform=wayland' is not compatible with Vulkan`. That warning
occurred in both successful original-launch repeats, so it is **not evidence
that Wayland caused the historical exit**. `--display` now explicitly passes
`--ozone-platform=x11`, matching its documented contract. WebGPU still must
identify `amd rdna-3`; a successful X connection alone does not certify the
compute adapter.

The first foreground X11 shard attempt was interrupted by an unexpected
top-level navigation to Google after five completed scenarios. Neither the
benchmark nor its runner requests that navigation. That attempt is not counted
as agreement evidence and does not establish why the historical browser closed.
It exposed two further runner problems: a replacement page could erase the
partial snapshot, and the wait would continue on that unrelated page. The wait
now refuses a changed URL, diagnostics record top-level navigation, and an
empty replacement page cannot overwrite the last benchmark sample.

Hardware runs now create an unfocused, minimized window by default; explicit
`--headed` keeps it visible. `--start-minimized` alone was ineffective because
Playwright creates a new target, and its viewport initialization restores the
window. A minimized/background CDP target with no Playwright viewport, followed
by direct emulation of the same 3040×1000 viewport, keeps it minimized. This was
checked both through CDP and the live window's `_NET_WM_STATE_HIDDEN` after
progress screenshots. This removes the automated run's interference with
desktop keyboard focus without switching to a software GPU or changing the
agreement workload.

The minimized X11 repeat used four sequential fresh browsers, `--shard=1/4`
through `4/4`, with diagnostics enabled and no concurrent test suite. **All
four exited 0 normally, with no page crash or unexpected browser disconnect.**
The eight returned names in each shard matched `applyScenarioShard` over the
source roster; their exact union was all **32 scenarios, 19 3D and 13 4D**, with
every comparison, display-downsample and all four ss=1 checks passing on
`amd rdna-3`. The experiment establishes a completed isolated union on this
host, not a reproducible explanation for the old exit or a replacement for
the hosted CI topology.

Minimization exposed a capture cost: about 85 seconds after the first shard's
agreement finished went into per-element screenshots. Clipping rendered
document rectangles still cost about 75 seconds on the fourth shard. The
final runner therefore serializes the completed **2D canvas bitmaps** directly
for minimized runs; the picture of the whole page (`flame-page.png` today) retains
the surrounding page and CSS borders.
Headless and explicit `--headed` element captures stay unchanged. This changes
artifact capture, not the equal-N workload or any agreement threshold.
The final capture path passed `sierpinski` and `chi-kaleido-4d` together with
ss=1, produced six 960×540 PNGs, and closed normally about two seconds after
agreement completed. Both CPU bitmaps matched the original screenshot
interiors pixel for pixel after removing their CSS borders.

Keep public PR execution on disposable hosted runners. GitHub explicitly
[warns against persistent self-hosted runners for public PRs](https://docs.github.com/en/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions#hardening-for-self-hosted-runners):
untrusted code can compromise their environment. A dedicated ephemeral GPU
runner for trusted full sweeps would need isolation, patching, browser/driver
maintenance, capacity and direct-cost accounting. Faster hardware is a
separate option for the full gate; it does not justify a full sweep after an
unrelated source change.

## Roster growth and independent deadlines

The tiling/symmetry extension grew the roster from 32 to 34. In the first
hosted run (2026-09-08, run `34202948983`), the fixed 27-way partition put
`tiling-multisystem-3d` and `chi-kaleido-4d` together in shard 7. The first
scenario completed; the second was still accumulating at 114.3 K iterations
per second when their shared 20-minute script deadline expired. This was
a whole-shard timeout, not a numerical comparison failure. The same cases
had been assigned to different jobs in the 32-scenario roster.

One scenario per generated shard removes that dependence on roster order.
The 34-scenario matrix adds seven runner setups and seven standalone ss=1
checks relative to the 27-job grouping. It neither increases a scenario's
sample budget nor removes any comparison, and it leaves both deadline
guards intact. Historical pooled-job cost figures below remain measurements
of their original partitions, not predictions for this matrix.
Local requalification passed 7,207 tests across 176 files, full lint and the
production build; 80 targeted planner, workflow, browser-partition and wait
tests include the roster-growth regression.

### Browser exit diagnostics

Use a separate output directory for each attempt:

```sh
mkdir -p scripts/out/flame-browser-exit
export XAUTHORITY=$(ls -t /run/user/$(id -u)/.mutter-Xwaylandauth.* | head -1)
export DISPLAY=:0
glxinfo -B | rg 'OpenGL renderer'
DEBUG=pw:browser npm run bench:gpu -- --chrome=bundled --display=:0 \
  --duration=1 --diagnostics --out=scripts/out/flame-browser-exit/full \
  > scripts/out/flame-browser-exit/full.log 2>&1
```

Add `--scenarios=variation-zoo` for a fresh-browser single-scenario check, or
run every `--shard=i/n` sequentially
with separate output paths for an isolated union. Verify the returned names
against the page's roster, every comparison and downsample verdict, and each
shard's ss=1 check; successful process exits alone do not establish coverage.

`--diagnostics` uses a loopback-only Playwright browser server to access its
child process. `browser-events.jsonl` records the actual command, browser
version, PID, progress, page crashes, disconnects, runner errors and process
exit code/signal. Deliberate teardown is marked separately. `browser-stderr.log`
captures stderr after attachment. For startup stderr, repeat without
`--diagnostics` using `DEBUG=pw:browser`; Playwright's server launch does not
stream those initial messages. No GPU work or second browser is added by
diagnostics.

`partial-results.json` is an atomic replacement of the last successful sample,
normally once per second. It carries the active scenario/phase, completed rows
and the page's `done` latch; it can lag a crash and never substitutes for a
completed gate. Final `results.json` is now written before screenshots, so an
image-capture failure cannot erase completed numeric evidence. Reusing an
output directory clears the prior final result before launch. Browser loss
preserves its actual exception; only Playwright's `TimeoutError` is described
as an elapsed deadline. Neither local rolling deadlines nor CI's total shard
cap changes.

`node scripts/gpu-bench-diagnostics.verify.mjs` exercises actual Chromium
`Page.crash`, browser SIGKILL and navigation away. Its synthetic completed row
tests artifact survival and failure attribution, not GPU agreement. Outputs
live under
`scripts/out/gpu-bench-diagnostics/`.

## The whole-shard cap outgrown by one scenario (2026-09-22)

With one scenario per shard, the CI script's whole-shard cap bounds a single
scenario plus the standalone ss=1 and adaptive-display checks. It is a hang
detector, not an agreement budget. It inherited the local runner's 20 minutes,
and `tiling-multisystem-3d` (shard 8) outgrew it while healthy.

- **Symptom.** Three of shard 8's last five runs failed with `benchmark did not
finish within 1200000ms; active=adaptive-display; completed=1`: the scenario
  had COMPLETED and the trailing standalone check was running when the cap
  fired. The PRs involved touched no flame code. Each timeout cleared on a
  rerun, so it was blocking merges intermittently.
- **Where the time goes.** The passing rerun spent 17m50s in page work
  (shard 7, `tiling-empty-3d`: 4m44s). Its recorded timings are small (GPU
  timed phase 19.2 s, CPU 1.0 s, adaptive-display 2.4 s), so the time is in
  what `results.json` does not time: the equal-N comparison. Every scenario
  runs `EQUAL_N_ITERATIONS` = 50,331,648 on each backend, and this scenario's
  GPU rate on SwiftShader is 54,527 iterations/s: **923 s, 15.4 minutes**, for
  the GPU pass alone (the CPU pass is 25 s). The partition history below
  recorded the same leg at about 12 minutes and 70K iterations/s, so its
  runner throughput has drifted down about a fifth since.
- **Fix.** `SHARD_BENCH_TIMEOUT_MS` = 30 minutes for `--shard` runs
  (now in `src/app/gpu-bench/runner-pages.ts`, which owns every wait cap and the
  pure `pageWait` that picks one, unit-tested). That leaves shard 8
  about 10 minutes of margin. The script plus about 2 minutes of setup still
  sits under the 40-minute job guard, so the script trips first and names the
  active phase. The local unsharded runner keeps its 20-minute per-scenario
  stall deadline; surface caps and the backend smoke are unchanged.
- **Not changed, deliberately (superseded 2026-12-03, "Per-scenario
  equal-N budgets" below).** The equal-N budget stays 50.3M for every
  scenario: the agreement thresholds were measured against that budget's
  noise floors, so shrinking it for one scenario would mean re-measuring its
  floor. Shard 28 (`emitter-menagerie-4d`, about 17 minutes) is the next
  longest; at 30 it has the same headroom.
- **Second wave, and the post-raise record.** The flake recurred 2026-09-18
  through 09-20 (runs 35367842793, 35428890329, 35468412384, 35500905922) and
  once more on 09-22 at 19:41Z (35775406930, a comment-only tree) with the
  identical message, before the raise reached CI — five more timeouts on the
  inherited 20 minutes. Since the 30-minute cap (runs after 2026-09-22T21:30Z):
  **47 successes, 15 cancelled (concurrent supersessions), zero shard-8
  timeouts** across four days of frequent sweeps, several of them concurrent
  with other in-flight sweeps. The mechanism the waves share is runner-side
  SwiftShader slowdown against a margin-sized cap, which is why the reruns
  always cleared; the cap now carries the measured worst page work instead of
  the era's typical.
- **Third wave: 30 outgrown too (2026-12-02).** One PR that touched no flame
  or bench code had shard 8 time out three runs in a row with
  `benchmark did not finish within 1800000ms; active=adaptive-display;
completed=1`. Each time the scenario had completed and the trailing checks
  were within seconds of done. Their own leg runs about 5 minutes after the
  equal-N pass, and the cap fired 4m47s to 5m07s after that pass ended. The
  GPU equal-N pass alone took 23 minutes, against the 15.4 recorded above.
  That is about 36K iterations/s, so the runner drift continued. Five
  passing runs of the same shard the day before measured 12m11s, 20m21s,
  23m12s, 24m38s and 29m00s of page work (waiting-line to results-written),
  so the 10-minute margin had already shrunk to one minute. Shards 7 and 28
  on the failing run stayed at 9 to 19 minutes, so this is still one heavy
  leg on a variable runner, not a slow pool.
- **Fix.** The cap goes to 45 minutes and the job guard to 55. 45 carries the
  worst measured page work, about 31 minutes, with about 14 minutes of
  margin. The guard keeps the script tripping first (setup is about 2
  minutes). The equal-N budget again stays 50.3M, for the reason above.

## The standalone checks run once per sweep (2026-12-03)

A shard-8 timeout on 2026-12-01 reported `active=adaptive-display`, which
read as the adaptive check overrunning. It was not: the check is built from
the roster's FIRST 3D and 4D scenario at a fixed 384×216 raster and an
8,000,000-iteration accumulate, so it costs the same in every shard. The
time had gone to shard 8's own equal-N pass (above); the cap merely fired
during the trailing leg.

What the logs did show is that the trailing leg was a fixed tax on every
shard. Shard timings from `[page:info] backend up` lines:

| Phase (SwiftShader) | Nightly 47017703050, shard 8 | Failed 46974445500, shard 8 | Nightly, shard 28 |
| ------------------- | ---------------------------- | --------------------------- | ----------------- |
| GPU equal-N pass    | 15m42s                       | 23m15s                      | 9m13s             |
| ss=1 check          | 56s                          | 1m18s                       | 55s               |
| adaptive 3D arm     | 1m46s                        | 2m13s                       | 1m41s             |
| adaptive 4D arm     | 1m43s                        | killed 1m26s in             | 1m42s             |

The adaptive arms' own gather is 0.2-0.3 s (`gpuMs`); the rest is the
8M-iteration accumulate. With 55 shards that was about 4.5 minutes times 54
redundant copies, roughly 240 of the nightly sweep's 948 runner-minutes. The
sweep peaked at 35-40 concurrent jobs (the account's runner pool, shared with
other workflows), so the last shards QUEUED for 16-36 minutes before starting
and wall time tracked total runner-minutes, not just the slowest shard.

**Fix.** `shardOwnsStandaloneChecks` (`src/app/gpu-bench/shard.ts`) gives the
checks to shard 1 alone; an unsharded run owns them itself. Other shards
record `{ delegated: "run by shard 1" }`, which `computeAgreement` counts as
covered and never as passing on its own: shard 1 exists at every shard count
and gates on its own verdict, and the stable aggregate requires every shard.
A `skipped` check still keeps a shard from passing, so losing WebGPU in shard
1 still fails closed. Nothing about the checks' budgets or thresholds
changed. Shard 1 measured 15.5 minutes of job time on the nightly with the
checks already included, well inside the 45-minute cap.

**Measured result.** PR #583's own sweep (run 47087952206, 55 shards, the
checks in shard 1 only), against the nightly before it (47017703050) and a
PR sweep that shared the pool with a push run (47058938829):

| Sweep               | Runner-minutes | Median job | Wall     |
| ------------------- | -------------- | ---------- | -------- |
| Nightly, before     | 948            | 17.7 min   | 38.0 min |
| PR, before (shared) | 965            | 17.6 min   | 56.3 min |
| PR #583, after      | 723            | 13.3 min   | 28.4 min |

## Heaviest scenarios first (2026-12-03)

Actions starts queued matrix jobs roughly in row order. In the nightly above
the 15 jobs that missed the 40-job first wave were all shards 30 and up, and
shard 41 (`flam3-batch-1-4d`, second heaviest) started 14 minutes late and
set the sweep's end. `checksFor` now orders rows by measured minutes,
heaviest first; each row keeps its roster index as its shard number, so the
browser partition is unchanged and only the start order moves. A scenario
missing from the table goes first: its cost is unknown, and a light job
started early costs nothing while a heavy one started late costs the tail.

The minutes live in `scripts/gpu-ci-shard-minutes.json`, committed, so the
plan stays deterministic and the planner makes no network call. Refresh it
from a complete green sweep with
`node scripts/gpu-ci-metrics.mjs RUN_ID --minutes > scripts/gpu-ci-shard-minutes.json`;
it maps each shard back to its scenario through the roster at the run's own
commit. A stale table only costs ordering, never correctness. Editing it
selects a full sweep (it is a non-source file under the selection policy),
which is also the run that measures the new order.

A list-scheduling replay of real job durations at 40 slots, which reproduced
the measured wall within half a minute (28.1 vs 28.4):

| Durations from       | Roster order | Heaviest first | Longest job |
| -------------------- | ------------ | -------------- | ----------- |
| Nightly 47017703050  | 36.6 min     | 31.3 min       | 23.6 min    |
| PR #583, 47087952206 | 28.1 min     | 26.4 min       | 26.4 min    |

After the standalone-check change, heaviest-first reaches the floor, which is
`tiling-multisystem-3d` alone (26 minutes; its equal-N pass ran at runner
throughput that day). Replaying with that one scenario at a quarter of its
equal-N budget projects 23.6 minutes: the pool is the limit again (707
runner-minutes over 40 slots), so the per-scenario budget has to cover the
heavy tier, not one scenario, to reach a 10-15 minute sweep.

**Measured, and the replay did not hold.** The first heaviest-first sweep
(run 47093918042) took 28.1 minutes and 736 runner-minutes, against 28.4
and 723 for the roster-order sweep before it: no measurable gain. Two
reasons. Actions honours row order only loosely: shard 8 (row 1) started at
once, but rows 17, 20, 24 and 28 were among the 16 jobs that missed the
40-job first wave. And per-scenario minutes swing about 2x between runs on
runner speed alone: `tiling-multisystem-3d` measured 26 then 11.8 minutes,
`emitter-menagerie-4d` 9.4 then 18.3. A one-run table is therefore a weak
predictor. The ordering stays because it costs nothing and still guards the
clear failure (a heavy shard starting a wave late, as shard 41 did), but it
is not a measured win. Runner variance also means a re-measured noise floor
needs more than one run.

## Per-scenario equal-N budgets (2026-12-03)

The sweep is bound by its runner pool (above), so its wall time follows total
runner-minutes. Most of each shard's minutes is the GPU equal-N pass on
SwiftShader, so shrinking that pass where the noise floor allows is the lever.
A scenario's `equalNCalls` (1..3 calls of 16,777,216 iterations; absent is
the calibrated 3, 50,331,648) sets its budget; `resolveEqualNCalls` in
`src/app/gpu-bench/equal-n.ts` validates it. Calls keep N an exact multiple of
the backend's chain count, so the "equal" in equal-N still holds exactly.

**Rule.** A scenario runs 1 call only if, at 1 call, the WORST of its three
agreement metrics as a fraction of its own threshold (MAE / `maeThreshold`,
max |bias| / 0.3, density TV / `densityTvThreshold`) stays at or below
**0.5 across every measured seed**: twice its observed worst, more headroom
than the worst full-budget scenario had in CI (`tiling-symmetry-3d`, 0.64).
Thresholds are unchanged; only budgets move. A scenario that fails the rule
at one call is measured at two calls under the same rule, and runs 2 if it
passes there (the two-call record below); otherwise it keeps 3.

**Method.** Six realizations per scenario at 1 call: the CI seed (0xc0ffee)
and seeds 1-5, through the measurement-only page overrides `?equalNCalls=`
and `?seed=` (runner flags `--equal-n-calls`, `--seed`; CI passes
neither). Measured on an AMD RX 7900 XTX through `--display=:0` (renderer
line checked; every run's quiet baseline `quiet=YES`), about 8.5 minutes per
55-scenario pass. The floor is the CPU oracle against the GPU at equal N, a
property of the scenario rather than the device, and SwiftShader CI is where
it is then confirmed. The metrics scaled about as 1/sqrt(N) predicts:
`tiling-symmetry-3d` 0.64 at 50.3M in CI to 1.18 at 16.8M (x1.84),
`inflate-4d` 0.63 to 1.21 (x1.92); sqrt(3) is 1.73.
Each row's metric columns are the worst over the six seeds, separately.

| Scenario                    | Worst ratio | MAE  | bias | density TV | CI bench min at 50.3M | Budget  |
| --------------------------- | ----------- | ---- | ---- | ---------- | --------------------- | ------- |
| `tiling-empty-3d`           | 0.00        | 0.00 | 0.00 | 0.00       | 12.7                  | 1 call  |
| `tiling-finite-4d`          | 0.00        | 0.00 | 0.00 | 0.00       | 11.8                  | 1 call  |
| `doublerot-radius`          | 0.01        | 0.01 | 0.00 | 0.00       | 6.8                   | 1 call  |
| `doublerot-wramp-slice`     | 0.01        | 0.01 | 0.00 | 0.00       | 13.1                  | 1 call  |
| `schedule-4d`               | 0.01        | 0.01 | 0.00 | 0.00       | 15.9                  | 1 call  |
| `tiling-finite-3d`          | 0.01        | 0.01 | 0.00 | 0.00       | 13.5                  | 1 call  |
| `tiling-multisystem-3d`     | 0.01        | 0.01 | 0.01 | 0.00       | 26                    | 1 call  |
| `tiling-balloon-4d`         | 0.02        | 0.02 | 0.01 | 0.00       | 14.3                  | 1 call  |
| `fern`                      | 0.07        | 0.07 | 0.01 | 0.00       | 6.7                   | 1 call  |
| `fold-zoo-parameterized-4d` | 0.07        | 0.07 | 0.01 | 0.00       | 15.6                  | 1 call  |
| `xform-color`               | 0.07        | 0.07 | 0.03 | 0.00       | 6.3                   | 1 call  |
| `exact-flam3-batch`         | 0.08        | 0.00 | 0.00 | 0.08       | 11.7                  | 1 call  |
| `exact-flam3-batch-4d`      | 0.11        | 0.00 | 0.00 | 0.11       | 8.4                   | 1 call  |
| `chi-isolated`              | 0.16        | 0.16 | 0.09 | 0.00       | 10.1                  | 1 call  |
| `tiling-lattice-max-3d`     | 0.16        | 0.16 | 0.02 | 0.00       | 11.6                  | 1 call  |
| `sierpinski`                | 0.17        | 0.17 | 0.13 | 0.00       | 15.2                  | 1 call  |
| `variation-zoo-4d`          | 0.18        | 0.18 | 0.03 | 0.00       | 15.1                  | 1 call  |
| `flam3-batch-2-4d`          | 0.22        | 0.01 | 0.00 | 0.22       | 15.9                  | 1 call  |
| `depth-lift-4d-mixed`       | 0.23        | 0.03 | 0.01 | 0.23       | 13.2                  | 1 call  |
| `flam3-batch-5-4d`          | 0.23        | 0.01 | 0.00 | 0.23       | 8.4                   | 1 call  |
| `flam3-batch-5`             | 0.24        | 0.03 | 0.01 | 0.24       | 14.7                  | 1 call  |
| `flam3-batch-6-4d`          | 0.24        | 0.04 | 0.01 | 0.24       | 16.6                  | 1 call  |
| `fold-zoo-4d`               | 0.24        | 0.24 | 0.01 | 0.00       | 16                    | 1 call  |
| `chi-kaleido-4d`            | 0.25        | 0.25 | 0.06 | 0.00       | 12.7                  | 1 call  |
| `flam3-batch-2`             | 0.25        | 0.02 | 0.01 | 0.25       | 12.4                  | 1 call  |
| `flam3-batch-3-4d`          | 0.25        | 0.02 | 0.01 | 0.25       | 16                    | 1 call  |
| `flam3-batch-6`             | 0.28        | 0.07 | 0.01 | 0.28       | 8.1                   | 1 call  |
| `kaleido-4d`                | 0.30        | 0.30 | 0.12 | 0.00       | 13.2                  | 1 call  |
| `emitter-gearworks`         | 0.31        | 0.31 | 0.07 | 0.00       | 10.8                  | 1 call  |
| `emitter-menagerie`         | 0.34        | 0.03 | 0.04 | 0.34       | 17.6                  | 1 call  |
| `emitter-menagerie-4d`      | 0.34        | 0.03 | 0.04 | 0.34       | 9.4                   | 1 call  |
| `flam3-batch-3`             | 0.34        | 0.07 | 0.01 | 0.34       | 11.6                  | 1 call  |
| `fold-zoo-parameterized`    | 0.37        | 0.37 | 0.21 | 0.00       | 12.3                  | 1 call  |
| `variation-zoo`             | 0.37        | 0.37 | 0.22 | 0.00       | 17.1                  | 1 call  |
| `flam3-batch-4-4d`          | 0.44        | 0.08 | 0.01 | 0.44       | 16                    | 1 call  |
| `swirl`                     | 0.49        | 0.49 | 0.03 | 0.00       | 14.3                  | 1 call  |
| `flam3-batch-1-4d`          | 0.55        | 0.15 | 0.01 | 0.55       | 13.7                  | 2 calls |
| `hyperfern-structural`      | 0.56        | 0.56 | 0.06 | 0.00       | 13.6                  | 2 calls |
| `flam3-batch-4`             | 0.57        | 0.14 | 0.02 | 0.57       | 15.2                  | 2 calls |
| `chi-leak`                  | 0.61        | 0.61 | 0.19 | 0.00       | 7.4                   | 2 calls |
| `depth-lift`                | 0.61        | 0.08 | 0.06 | 0.61       | 12.5                  | 2 calls |
| `fold-zoo`                  | 0.62        | 0.62 | 0.30 | 0.00       | 12.1                  | 2 calls |
| `variation-pool-4d`         | 0.65        | 0.10 | 0.01 | 0.65       | 14                    | 2 calls |
| `inflate`                   | 0.66        | 0.09 | 0.01 | 0.66       | 11.2                  | 2 calls |
| `schedule-sponge`           | 0.67        | 0.67 | 0.05 | 0.00       | 12.2                  | 2 calls |
| `tiling-lattice-4d`         | 0.69        | 0.69 | 0.19 | 0.00       | 11.5                  | 2 calls |
| `flam3-batch-1`             | 0.79        | 0.32 | 0.02 | 0.79       | 8.7                   | 3 calls |
| `kaleido`                   | 0.81        | 0.81 | 0.05 | 0.00       | 10.5                  | 3 calls |
| `tiling-symmetry-4d`        | 0.81        | 0.81 | 0.28 | 0.76       | 13.6                  | 3 calls |
| `variation-pool`            | 0.91        | 0.30 | 0.02 | 0.91       | 12                    | 3 calls |
| `tiling-balloon-3d`         | 0.97        | 0.79 | 0.61 | 0.97       | 11.8                  | 3 calls |
| `tiling-lattice-3d`         | 0.98        | 0.98 | 0.06 | 0.00       | 14.1                  | 3 calls |
| `depth-lift-4d`             | 0.99        | 0.32 | 0.03 | 0.99       | 13.3                  | 3 calls |
| `tiling-symmetry-3d`        | 1.18        | 1.18 | 0.32 | 0.00       | 10.7                  | 3 calls |
| `inflate-4d`                | 1.21        | 1.03 | 0.06 | 1.21       | 13.6                  | 3 calls |

36 scenarios run 1 call, including every heavy-tier scenario except
`flam3-batch-4`; of the other 19, 10 run 2 calls and 9 keep the full
budget (the two-call record below). `results.json` now records each
comparison's `equalNIterations` and the run's `seed`, so a reader can tell
which floor a number belongs to. To re-measure, run the bench with
`--equal-n-calls=1 --seed=S` over several seeds and apply the same rule.

**Measured on CI** (run 47161577553, its PR's own SwiftShader sweep, all 55
shards green): 723 to 501 runner-minutes, median job 13.3 to 7.0 minutes,
wall 28.4 to 23.2 minutes, against the sweep before it (47087952206). The
longest jobs are now the full-budget scenarios (`schedule-sponge` 18.8
minutes, then a run of 15-16 minute ones), so they set the floor. The
heaviest-first table was refreshed from this run. Going lower means either
two calls for some of the 19 (measure first) or a looser threshold, which
gives up sensitivity and is a separate decision.

### Two calls for the full-budget scenarios (2026-12-05)

The 19 scenarios that kept the full budget were measured again at two calls
(33,554,432 iterations) under the same rule and method: the CI seed and seeds
1-5 (`--equal-n-calls=2 --seed=S`), the same RX 7900 XTX through
`--display=:0`, renderer line checked and every run `quiet=YES`, about 5 to 9
minutes per 19-scenario pass. Every worst ratio fell from one call to two by
x1.38 to x1.53, against sqrt(2) = 1.41, so the floor kept scaling as
1/sqrt(N). Each row's metric columns are the worst over the six seeds,
separately.

| Scenario               | Worst at 1 call | Worst at 2 calls | MAE  | bias | density TV | 1-to-2 call ratio | Budget  |
| ---------------------- | --------------- | ---------------- | ---- | ---- | ---------- | ----------------- | ------- |
| `hyperfern-structural` | 0.56            | 0.37             | 0.37 | 0.08 | 0.00       | x1.53             | 2 calls |
| `flam3-batch-1-4d`     | 0.55            | 0.39             | 0.11 | 0.02 | 0.39       | x1.41             | 2 calls |
| `flam3-batch-4`        | 0.57            | 0.40             | 0.11 | 0.02 | 0.40       | x1.43             | 2 calls |
| `depth-lift`           | 0.61            | 0.44             | 0.06 | 0.06 | 0.44       | x1.40             | 2 calls |
| `fold-zoo`             | 0.62            | 0.44             | 0.44 | 0.32 | 0.00       | x1.41             | 2 calls |
| `chi-leak`             | 0.61            | 0.44             | 0.44 | 0.21 | 0.00       | x1.38             | 2 calls |
| `variation-pool-4d`    | 0.65            | 0.46             | 0.07 | 0.01 | 0.46       | x1.41             | 2 calls |
| `schedule-sponge`      | 0.67            | 0.47             | 0.47 | 0.06 | 0.00       | x1.43             | 2 calls |
| `inflate`              | 0.66            | 0.47             | 0.06 | 0.01 | 0.47       | x1.40             | 2 calls |
| `tiling-lattice-4d`    | 0.69            | 0.50             | 0.50 | 0.18 | 0.00       | x1.38             | 2 calls |
| `flam3-batch-1`        | 0.79            | 0.56             | 0.23 | 0.03 | 0.56       | x1.41             | 3 calls |
| `kaleido`              | 0.81            | 0.57             | 0.57 | 0.05 | 0.00       | x1.42             | 3 calls |
| `tiling-symmetry-4d`   | 0.81            | 0.58             | 0.58 | 0.27 | 0.54       | x1.39             | 3 calls |
| `variation-pool`       | 0.91            | 0.64             | 0.21 | 0.02 | 0.64       | x1.43             | 3 calls |
| `tiling-balloon-3d`    | 0.97            | 0.65             | 0.57 | 0.28 | 0.65       | x1.50             | 3 calls |
| `tiling-lattice-3d`    | 0.98            | 0.68             | 0.68 | 0.04 | 0.00       | x1.43             | 3 calls |
| `depth-lift-4d`        | 0.99            | 0.70             | 0.23 | 0.03 | 0.70       | x1.41             | 3 calls |
| `tiling-symmetry-3d`   | 1.18            | 0.80             | 0.80 | 0.14 | 0.00       | x1.47             | 3 calls |
| `inflate-4d`           | 1.21            | 0.85             | 0.75 | 0.06 | 0.85       | x1.42             | 3 calls |

10 scenarios run 2 calls; 9 keep 3. `tiling-lattice-4d` is the closest call:
its MAE sat at 0.497 to 0.499 of its bar on all six seeds, a floor rather than
seed noise, inside the rule by 0.001. The nine that keep three calls all
measured 0.56 or more.

The two-call budgets were checked against CI's own SwiftShader floor before
the change: the scheduled sweep 47516840009 had the 10 at 0.29 to 0.41 at
three calls, which sqrt(3/2) takes to 0.36 to 0.50 at two, the same floor the
real driver measured. The floor belongs to the scenario, not the device.

**Measured on CI** (run 47581657881, this change's own SwiftShader sweep, all
63 shards green), against the sweep before it (47576221762, the same roster):
676 to 644 runner-minutes, median job 9.9 to 9.0 minutes. Single jobs vary
widely between runners (`depth-lift-4d`, whose budget did not change, took
19.0 minutes in one and 11.2 in the other), so a scenario's minutes are one
sample each. Wall time rose, 27.6 to 33.6 minutes, and not from the budgets:
the heaviest-first table still held the 2026-12-03 minutes, which ranked
`variation-pool` 22nd (7.9 minutes then, 20.2 here), so it started nine
minutes after the first wave and its 20.4-minute job ended the sweep. The
table was refreshed from this run, which ranks it first. The slowest jobs were
three-call scenarios (`variation-pool` 20.2, `tiling-symmetry-4d` 19.3,
`tiling-symmetry-3d` 19.1 minutes of bench work), with one two-call scenario
among them (`flam3-batch-1-4d` 18.4) and two three-call ones well below them
(`depth-lift-4d` 11.2, `inflate-4d` 11.0). The next sweep (47584814999), the
first under the refreshed table, ran 31.5 minutes wall and 680 runner-minutes,
and its tail was neither order nor budget: `inflate-4d` started in the first
wave and ran 27.7 minutes of bench work, against 11.0 in the sweep before, and
`depth-lift-4d` 23.1 against 11.2. Per-job runner variance (up to 2.5x on one
scenario here) now moves the wall more than the budgets or the order do, so a
single sweep's wall time is not evidence for either.

## Earlier partition evidence

Before impact selection, the workflow moved out of `ci.yml` because it took
16m39s–19m32s against smoke's 1m50s. Workflow-level `paths-ignore` then exempted
only docs, Markdown and beads. The initial four-way split measured a 6m27s
slowest shard, at roughly 1.3× runner-minutes due to duplicated setup.

The multi-system wave forced four to eight to twelve shards. Four jobs put two
shards over the 20-minute script cap. Eight still timed out shard 6 and left
shards 4 and 7 only 48s and 31s of margin. Scenario legs spanned 2m14s–6m56s;
round-robin had grouped three heavy legs. Twelve limited the then-roster to
two scenarios each, with the slowest pair about 12m43s, about 13m20s including
fixed work. The 40-minute job cap remained above the unchanged script cap.

Tiling grew 23 scenarios to 30. At twelve shards, six jobs took 20.5–24 minutes
of bench work; four timed out and two passed with under a minute's margin.
The timed-out shards were 1/2/4/6, on variation-zoo-4d, fold-zoo-4d, the ss=1
check and emitter-menagerie; shard 1 was about 15s short. Typical legs took
5–7 minutes, heavy ones 9–14; tiling-multisystem-3d alone spent about 12 minutes
in GPU equal-N at about 70K iterations/s. Twenty-five left that index-5 leg
unpaired, with pairs and the slowest single around 14 minutes.

The exact-flam3 batch grew 30 to 32 scenarios. At 25 shards, indices 30/31
would pair with old indices 5/6, restoring the known heavy pairing. Twenty-seven
was the smallest round-robin count leaving old indices 5+ single; only old
indices 0–4 pair with new indices 27–31. No timeout or agreement threshold was
raised. That choice depended on the roster order and was replaced by the
per-scenario policy above when the next extension paired expensive cases.

Browser setup still uses cached, lockfile-pinned Playwright Chromium, without
`--with-deps`. On 2026-08-19 an apt mirror hung smoke and shards 1/3/4 (shard 1
twice) without reaching tests. Ubuntu's hosted image already supplied the
browser library closure; a future missing library should fail at launch and
trigger a deliberate setup repair. The alternative Playwright container was
rejected then for an uncached roughly 1GB pull, a tag requiring lockfile
synchronization, and root's sandbox-flag changes. Caching the browser solves a
different problem from impact selection.
