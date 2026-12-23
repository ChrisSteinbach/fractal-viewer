# GPU agreement CI

## Selection policy

`gpu-agreement.yml` runs its selector on every pull request and main push,
including documentation changes. It has no workflow path filter. The final
`gpu-agreement` check reports either completed agreement or a proved independent
change; failed analysis cannot silently disappear as a skipped workflow.

`scripts/gpu-ci-impact.ts` walks the TypeScript/JavaScript imports starting at
the actual benchmark page and headless runner. Static imports, re-exports,
literal dynamic imports, type imports and relative URL assets count. It walks
both the base and head trees, so removing an import cannot erase the old
dependency's ownership. Package imports are checked against `package.json`;
package and lockfile changes themselves select the full sweep.

The current ownership groups are **flame-3d and flame-4d together**. Their
production backend, CPU oracles, packing, shared math and scenario fixtures are
coupled through the same page. Module-level reachability therefore deliberately
selects both groups for either half. There is no manually maintained list of
kernel paths or scenario-to-feature assignments. Surface dependencies imported
by the combined benchmark page conservatively select flame agreement too.
Splitting that page into independent entry points could narrow this closure in
future; it is not necessary for independent UI changes to benefit now.

For each changed path, in order:

1. Membership in either dependency closure selects full agreement, including
   imported documentation and raw assets.
2. Otherwise `docs/**`, Markdown and `.beads/**` are inert, as under the old
   workflow policy.
3. The selector's own three files select full agreement.
4. What the bench can only reach by importing it — a JavaScript or TypeScript
   module under `scripts/` or `src/`, and a stylesheet or page under `src/` —
   is decided by closure membership alone, **new, deleted and renamed files
   included**. Git diff disables rename detection, so both paths are checked.
   `src/app/public/` (served by path), the bench directory's page and ambient
   `.d.ts` declarations are outside this rule.
5. Everything else selects full agreement: configuration, dependencies,
   workflow/runner edits, assets and files the policy does not understand.

Rules 3 to 5 replaced a stricter pair that swept for any new file and for any
changed import edge under `src/`. Neither added a proof: both closures are
rebuilt for each decision, so a route into one has to pass through an edit to a
file already in it. They did add sweeps — a colour picker whose files are all
outside the closure ran all 63 shards, and four of nine consecutive full PR
sweeps had nothing that could reach GPU code.

An unresolved or ambiguous import, unknown package or alias, computed import, glob loader,
unsupported import assignment, parse failure, missing root or unavailable git
history selects full agreement. Symlink/submodule source, worker and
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

PRs compare the event's base SHA with the checked-out merge tree, covering the
whole PR after every push. Main pushes compare `before` with the checked-out
commit, covering all pushed commits — and, before that, ask whether this push's
TREE was already swept green on another commit, which is how a rebase merge's
new SHAs inherit their PR's sweep (see _Tree identity_ below). That question is
asked on `push` alone, and it WAITS up to 45 minutes for a twin whose sweep is
still in flight rather than duplicating it. Schedule and manual dispatch force
full agreement regardless of a baseline. Deploy reuses this workflow at the
caller's exact commit. Inside a called workflow `github.event_name` is the
CALLER's event, so the tree question is never asked there — deploy asks it once
in its own preflight. A missing baseline is always full. `gpu-ci-plan.json` and
the job summary record the reasons, roster and selected matrix.

### Deploy compares against the last full sweep

A change that selection skips on its PR leaves `main` with no sweep of its own,
so a deploy asking only "was this tree swept?" would run the whole matrix for
it, moving the cost instead of removing it. Deploy's call passes `since-swept`:
`gpu-ci-swept.mjs --baseline` walks up to 30 first-parent ancestors for the
newest whose content carries a full sweep, and the planner (`--since=`) asks
the reach question of everything since. The diff is cumulative from a swept
commit, never from the previous push, so no number of skipped changes can add
up to an unswept kernel. No swept ancestor, or a failed lookup, sweeps. The
nightly sweep keeps the ancestor close.

## Gates and full cadence

Relevant PRs first run `--backend-smoke`: the production 3D/4D plain/tiled
programs compile, warm up, accumulate, return nonempty staging readbacks, and
run both GPU downsample passes. Display downsampling uses the existing CPU
comparison and thresholds. The small 64×48 accumulation buffers and a single
dispatch make this a backend liveness check, with its own `backendSmoke`
verdict and five-minute script cap. It never reports statistical agreement.
The ordinary image/numeric agreement budgets, thresholds and ss=1 check are
unchanged. A failed smoke prevents spending the entire agreement matrix on
invalid WGSL or an unavailable GPU path.

The full roster currently has 34 scenarios: 20 in 3D, 14 in 4D. The selector
reads the literal `SCENARIOS` definitions from the page with the TypeScript
parser. Names and dimensions follow any spread properties so their identity is
statically checkable. It generates one shard per scenario, using the browser's
existing round-robin partition with the roster length as its denominator; no
scenario list is copied into YAML. Tests compare every generated shard with
the browser's partition and check the exact union, including roster growth
beyond the former 27-shard ceiling. An added scenario gets its own job instead
of changing which expensive cases must share a deadline. Each individual
scenario still has to fit the whole-shard cap, 45 minutes since 2026-12-03
("The whole-shard cap outgrown by one scenario" below), under a 55-minute job
guard. The standalone checks (ss=1, both adaptive-display arms, the
rounded-glass check, `docs/rounded-glass.md`, and Surface's real light,
`docs/surface-real-light.md`) run once
per sweep, in shard 1; every other shard records them as `delegated` (see
"The standalone checks run once per sweep" below).

The full union runs:

- on affected or uncertain PRs and main pushes;
- nightly at **03:17 UTC**, on the default branch;
- on a **manual deployment**, before the deploy job can publish, when the
  commit's tree has no full sweep of its own AND something since the newest
  swept ancestor can reach the kernels (see below);
- on manual dispatch of **GPU agreement** for investigation.

Commands:

```sh
# Entire union, one local browser (20-minute stall cap per completed scenario).
npm run bench:gpu -- --chrome=bundled --swiftshader --duration=1
# Explicit full hosted matrix, including backend smoke.
gh workflow run gpu-agreement.yml
# Fast local backend check.
npm run bench:gpu -- --chrome=bundled --swiftshader --backend-smoke
# Inspect a committed delta or the full manifest, without running a GPU.
node scripts/gpu-ci-plan.mjs --base=BASE_SHA --head=HEAD_SHA
node scripts/gpu-ci-plan.mjs --full
# Reproduce hosted timing evidence (completed runs only).
node scripts/gpu-ci-metrics.mjs RUN_ID
```

The planner reads the roster from the checkout: check out `HEAD_SHA` when
inspecting another revision. The local browser may tire during a long software
sweep; the hosted partition is the isolated full-matrix form. A surface bench
remains its separate gate; this policy does not replace it.

## Required checks and deployment

The active main ruleset requires `lint`, `build`, `test`, `smoke` and
**`gpu-agreement`**, all from GitHub Actions (integration 15368), with a PR and
rebase-only merge. NO GPU SHARD IS REQUIRED AND NONE MAY BE: shard names carry
the matrix index and change whenever the roster does, so requiring one would
break the ruleset on the next scenario added. The stable aggregate is the only
safe name.

`gpu-agreement` became required on 2026-09-11, after the selector fix made it
cheap: an independent change now reports green in about 30 seconds, so the
requirement bites only on work that actually reaches the kernels — which is
where the gate was wanted anyway. `strict_required_status_checks_policy` stays
**false**, so a branch behind main can still merge; rebasing first is a choice
made for the sweep reuse, not a rule the ruleset enforces. Bypass actors remain
empty.

The additional stable `gpu-agreement` aggregate runs with `if: always()`. It
passes only when selection succeeded and either both GPU jobs succeeded, or a
proved independent selection skipped both. Failure, cancellation, missing
outputs and unexpected skips fail it — so requiring it is fail-closed in every
direction, including a selector that cannot run at all. Tests execute the actual
aggregate shell against these success/failure states and inspect the existing
required-check events and deploy dependency.

Deploy first runs the existing exact-SHA lint/build/test/smoke preflight, so a
missing or red ordinary check refuses before spending the full GPU sweep. That
gate stays an exact-commit question — it is cheap, and its early post-rebase
refusal is deliberate. Before `deploy` starts, one of three things holds: the
preflight found a full sweep recorded green on a commit carrying the same tree,
and `gpu-full` skips; or the `gpu-full` call proved that nothing since the
newest swept ancestor reaches the kernels; or it ran the full matrix and passed.

Deploy's sweep is a **content gate, not an environment liveness check**, which
is what admits the reuse. It runs on its own `ubuntu-latest` runner in a
separate job from `deploy`, against source and CPU oracles; it never touches the
built bundle or the publishing environment, so it cannot certify "the
environment doing the publishing is healthy". Liveness — does this content still
pass on today's runner image — is what the nightly 03:17 UTC full sweep on the
default branch already measures, so a per-deploy re-run of the same matrix on
the same content adds no liveness signal the nightly does not carry. A
SwiftShader or runner-image regression is a CI signal; it is not a reason to
block publishing a source-built bundle to users' real browsers.

`backend-smoke` is the **full** discriminator. The stable `gpu-agreement`
aggregate is green on both of its branches — a completed full sweep, and a
proved-independent selection that skipped both GPU jobs — so aggregate-green
alone would admit a commit whose kernels were never swept. On the full branch
the aggregate has already asserted that `backend-smoke` **and** every
`agreement` shard succeeded, while on the independent branch it asserts
`backend-smoke` is `skipped`. Aggregate-green plus `backend-smoke`-green
therefore proves the whole matrix ran and passed, with no shard counting.
`scripts/gpu-ci-swept.mjs` is that predicate: it reads a commit's check runs
(paginated, latest by id, counting the reusable call's prefixed
`gpu-full / …` names), and any missing, pending, red or unreadable result
resolves to "not swept" so the failure direction is always to sweep. It is
plain dependency-free JavaScript because the preflight job has no `npm ci`. Its
`--sha=X` mode asks that question of one exact commit; `--tree` asks it of the
commit's **content**, walking a bounded candidate list and accepting only a
commit whose tree matches byte for byte.

A push's independence skip still never counts as a sweep: selection
**skipped** the GPU jobs rather than running them, whatever tree it sat on. It
is measured from that push's own base, which may itself be unswept; only the
cumulative comparison above may skip at deploy. The "different SHA" refusal is superseded — not because the
conclusion was wrong but because the **commit was the wrong key**; see _Tree
identity_ below. Deployment stays manual. Rebase merges still need main CI to
finish before dispatch, and the live-site verification remains after
publication. PR/push cancellation groups are separate from nightly, manual and
deployment full runs.

## Tree identity: a sweep survives a rebase merge

A rebase merge mints new commit SHAs, which is why a PR's green checks do not
transfer to the merged commits. But git already records content identity
separately from commit identity, as the **tree** object, and a rebase replays
each patch onto the same base: only the parent and the committer date move.
Measured on the 2026-09-10 staging-ceiling merge, PR 391's branch against main
after `gh pr merge --rebase`:

| PR branch commit | Main commit | Tree (shared) |
| ---------------- | ----------- | ------------- |
| `d721cc7`        | `616e4f3`   | `3c191a94…`   |
| `e15e195`        | `2c7f121`   | `ebb08c3a…`   |
| `cc24bf8`        | `3b3a138`   | `ed8ef5ea…`   |

So `scripts/gpu-ci-swept.mjs --tree` asks the content question instead of the
commit one: is there a commit with a **byte-identical tree** carrying a green
full sweep? On that merge it collapses three full 36-shard sweeps into **one**.
It also covers, for free, a commit that only changed its message, an empty
rebase, a cherry-pick of an already-swept change, and a revert of a revert.

**The chain closes to one sweep only if both halves ask the tree question.**
The PR head sweeps; `gpu-agreement.yml`'s push-to-main run then finds the
rebased tip's tree already swept on that head and plans `full=false`, which
leaves main's tip carrying a green `gpu-agreement` aggregate with
`backend-smoke` **skipped**. The exact-SHA question reads that (correctly) as
"not swept", so a deploy still asking it would sweep a second time — net two
sweeps, not one. Deploy's preflight therefore asks `--tree` too, finds the same
twin, and skips: PR head sweeps → push skips → deploy skips.

The reuse reaches the plan as `node scripts/gpu-ci-plan.mjs --swept=<sha>`
rather than as a second skip condition beside `full`, so `full=false` stays the
one signal both GPU jobs and the stable aggregate read — the aggregate's
assertion that `full=false` implies both jobs `skipped` holds unchanged — and
`gpu-ci-plan.json` still records the reuse, and the impact analysis's own
reasons beneath it, in `reasons`, plus a structural `swept` field so a reader
need not parse a sentence. The job summary headlines a reuse as a reuse: both
outcomes end in no GPU jobs, but a reuse says this content already passed where
independence says it was never touched, and those are not the same claim.

### Propose versus decide

Candidates come from `GET /repos/{owner}/{repo}/commits/{sha}/pulls`, and that
association is a **heuristic**. It does not matter, which is the point of the
design: **the API only PROPOSES a candidate; tree equality DECIDES.** Verified
against this repo, all three merged commits propose the same PR head:

```
616e4f3 -> PR 391, head d721cc7
2c7f121 -> PR 391, head d721cc7
3b3a138 -> PR 391, head d721cc7
```

`616e4f3` and `d721cc7` share tree `3c191a94…`, so the tip's twin is found. The
two intermediate commits propose the same head, its tree differs from theirs,
and they sweep. A wrong proposal costs one tree comparison; it can never
produce a wrong verdict.

Trusting a twin is sound because **the tree IS the content**. If a full sweep
passed green on a commit with this exact tree, this content was swept —
including a fork PR's run, which executes in this repo's Actions on that
content. The unsound version is trusting a _claim_ about the tree rather than
the tree itself.

The candidate list is bounded (`MAX_TREE_CANDIDATES`, 5) with the target
commit itself **first**, so tree mode is a strict superset of the exact-SHA
question at no extra API call, and a pathological association list cannot
outrun the preflight job's `timeout-minutes: 2`. Every failure direction —
an unreadable tree, an unreadable candidate, an API error, a mismatched tree,
a candidate green only by an independence skip — resolves to "not swept" and
spends the sweep.

`commitTree` reads the tree from the API rather than `git rev-parse` on
purpose: deploy's preflight checkout is shallow while `select`'s is full, so
only one of the two callers could answer locally at all, and a candidate from
another branch or a fork PR need not be in either checkout. The trust boundary
is unchanged, since check runs already come from the same API. All three
endpoints used (commit, its pulls, its check runs) answer 200 on this public
repo with no token, so no `pull-requests: read` is added — and none may be, as
a reusable workflow cannot request more than its caller job grants and deploy's
`gpu-full` grants `contents: read` alone.

### Waiting for a twin's sweep that is still running

Tree reuse only pays when the twin's sweep has **finished**, and at the time
this was written nothing made it finish first: `gpu-agreement` was not a
required check, so the four that were — `lint`, `build`, `test`, `smoke` —
went green in ~6 minutes and the merge button was live roughly 27 minutes
before the PR's 36-shard sweep. Observed
on the first real merge after tree keying landed: the push-to-main run asked
the tree question, found the twin carrying no **completed** aggregate, and
correctly started a second full sweep of byte-identical content. The verdict
was right; the gap was that reuse depended on a human waiting for a sweep no
rule made them wait for.

MAKING `gpu-agreement` REQUIRED (2026-09-11) REMOVES THAT CAUSE, and the wait
STAYS as the belt to its braces. A required check means a PR cannot merge
before its own sweep concludes, so the push run should always find a completed
twin. The wait costs nothing when there is nothing to wait for — it returns at
once — and it still covers what the ruleset does not: a ruleset edited or
disabled in an emergency, a sweep whose result lands late, and any path that
reaches main without a PR. Deleting it would trade a free safety net for
nothing.

So `--wait` (push runs only) polls every 30s, up to a 45-minute budget, when a
tree twin's sweep is **in flight**. The trade is **one idle `ubuntu-latest`
runner for at most the budget, against 36 shard jobs of ~8 minutes each
(~290 runner-minutes)**. Wall clock is roughly unchanged: the wait ends when
the twin's sweep ends, which is about when a duplicate sweep started now would
have ended anyway. What is saved is the shard fleet, not time.

**Ask the workflow run, never the check run.** Measured on main's tip
`9163d1c` mid-sweep (2026-09-10): `backend-smoke` is `completed/success` and
there is **no `gpu-agreement` check run at all**, because that job carries
`needs: [select, backend-smoke, agreement]` and its check run does not exist
until the shards finish. "No aggregate check" is therefore ambiguous between
"no sweep ever ran here" and "one is running right now", and only
`GET /repos/{owner}/{repo}/actions/workflows/gpu-agreement.yml/runs?head_sha=…`
separates them, through each run's `status` (`queued`/`in_progress`/
`completed`) and `conclusion`.

**The self-deadlock is the hazard.** `candidateShas` puts the target commit
**first**, and the gpu-agreement run in flight on the target commit is _the run
doing the waiting_. Left alone it waits for itself to the budget and then
sweeps — strictly worse than sweeping at once. Both the target SHA and
`GITHUB_RUN_ID` are excluded, deliberately both: the SHA is the real rule, the
run id is insurance if candidate ordering ever changes, and each is pinned by
its own test.

Three more cases the poll handles, each a way to lose the budget:

1. **A cancelled twin ends the wait.** `gh pr merge --delete-branch` deletes
   the PR branch, and deleting a branch cancels its queued and in-progress
   runs. The wait stops on **any** completed status, never on success alone.
2. **An independence run is never waited for.** A run whose `backend-smoke` job
   is `completed/skipped` proved the change independent (or reused a sweep
   itself) and can never satisfy `fullSweepVerdict`. It is read from
   `/actions/runs/{id}/jobs`, where a skipped job is listed the moment
   selection decides (verified on run `34155886040`, the proved-independent
   probe: `backend-smoke completed/skipped`).
3. **A tree-mismatched twin is never waited for.** A sweep running on content
   that is not ours is worth none of the budget — the propose-versus-decide
   rule again, one poll further out.

**No two runs can wait for each other.** The step is `push`-only, so a PR run
never waits at all, and a push run's candidates — its own commit, its
associated PR heads, the push's `before` — are all commits that already
existed when it started. The wait graph therefore points strictly backwards in
time and cannot close a cycle.

Every failure direction stays "sweep": budget expiry, an API error, an
unclassifiable run, a cancelled or red twin. `select`'s `timeout-minutes` rises
to 60 to cover the budget and the job's own work, so expiry is always the
script's reported verdict and never a killed job reddening the aggregate over a
reuse that should merely not happen.

`waitDecision` is pure over per-candidate state the caller has already fetched
(`{sha, treeMatched, verdict, runs}`), so every rule above is tested without a
network or a clock; `waitForFullSweep` is the thin async shell that fetches,
decides and sleeps. Trees are read once per commit for the whole wait — a
commit's tree cannot change — while check runs and workflow runs are re-read
every poll, which is what turns a twin finishing green mid-wait into a reuse.

**Deploy's preflight deliberately does NOT wait.** A dispatch is manual and
re-dispatchable, so "wait, then dispatch again" is already the user's own call;
that job's `timeout-minutes` is 2, sized for a question answered in seconds;
and a deploy parked for half an hour holds the `pages` concurrency group that
`cancel-in-progress: false` already makes precious — the documented rollback
flow (revert through a PR, then dispatch fresh) would queue behind the parked
run. A dispatch whose twin sweep is still running simply sweeps, as before.

### What tree reuse deliberately does NOT cover

**A rebase onto a MOVED main.** The patches replay onto a different base, so
every tree is genuinely new content no run has ever seen — and that is exactly
where a semantic conflict hides: each side passed alone, the combination has
never been tested. A new tree sweeps. Nobody has to reason about which case
they are in; the tree hashes answer it.

Three caveats bound what a tree marker asserts:

1. **Same tree is not the same artifact.** `vite.config.ts` bakes the short SHA
   and the build date into `__BUILD_ID__` deliberately, so "same tree" never
   means "same `dist/`". Harmless here: the sweep runs against source and CPU
   oracles and never touches the built bundle.
2. **Same tree is not the same environment.** A reused sweep asserts that this
   content passed on a recent runner, never that it would pass now. Liveness is
   the nightly 03:17 UTC full sweep's job, which is why `schedule` and
   `workflow_dispatch` never consult the marker.
3. **The marker must record FULL**, never merely that the aggregate was green.
   `backend-smoke` is the discriminator, and it is what makes a green
   independence-skip result unusable as evidence — including the one this
   change itself creates on main's tip.

### Refuted alternative: an Actions cache marker

The first design wrote a `gpu-agreement-full-<tree>` entry through
`actions/cache` and had `select` consult it, on the belief that cache scoping
made the marker safe to trust. GitHub's dependency-caching reference (fetched
2026-09-10) refutes the mechanism:

> When a cache is created by a workflow run triggered on a pull request, the
> cache is created for the merge ref (`refs/pull/.../merge`). Because of this,
> the cache will have a limited scope and can only be restored by re-runs of
> the pull request.

> Workflow runs cannot restore caches created for child branches or sibling
> branches.

The scoping is real, and it **defeats** the mechanism rather than securing it:
the marker would be written by the PR run and read by the main push run, which
is precisely the direction the scoping forbids. The only case tree keying
exists to serve is the one the cache cannot serve. Independently, a cache key
is a _claim_ about a tree that an untrusted run could plant, where a check run
on a commit whose tree the API confirms is the tree itself — a second reason
the cache is the wrong store.

## Measurement record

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

`SELECTION_MACHINERY` — `gpu-ci-impact.ts`, `gpu-ci-plan.mjs`,
`gpu-ci-swept.mjs` — never takes the independence path. Nothing imports them
from the bench, so closure membership would call them independent, and a gate
must not narrow itself on its own authority. The sweep does not validate them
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
reasons. Selection cost was an owner decision taken 2026-09-27, against the
bead's drive-by warning.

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

### Verified end to end in production, 2026-09-10/11

Two rebase merges, both reusing the PR's own sweep rather than repeating it:

| Merged commit      | Reused from | Elapsed | Shard jobs |
| ------------------ | ----------- | ------: | ---------: |
| `a36a10e` (PR 393) | `7e2e56d`   |     40s |    0 of 36 |
| `53b4aff` (PR 394) | `207347d`   |     36s |    0 of 36 |

Against PR 393's own sweep, which ran 20:11:58 to 21:12:45 — **61 minutes**.
Both plans recorded `full=false`, `swept=<twin>` and the reuse reason; both
runs skipped `backend-smoke` and every shard, with the aggregate green.

The deploy half was confirmed on the same tip without dispatching a deploy.
On `53b4aff` the two questions disagree exactly as designed:

    --sha  : gpu-agreement is green but backend-smoke is completed/skipped
             — a proved-independent selection, not a full sweep
    --tree : tree 2df4a66 was already fully swept on commit 207347d

That is the "both halves must ask the tree question" argument observed rather
than reasoned: main's tip carries a green aggregate with `backend-smoke`
skipped BECAUSE its push run reused, so only the tree question can see the
sweep that actually happened.

### REBASE BEFORE MERGING, or the reuse cannot fire

A branch merged from behind replays onto a moved base, so every merged tree
is content no run has swept — correct, and it costs a full sweep. Rebased
onto the tip first, the merge is a no-op replay, the tree survives and the
push run reuses the PR's own sweep. PR 393 hit the good case by accident
(its branch happened to sit on the tip); PR 394 was rebased deliberately and
reused. The rule is in `AGENTS.md`.

### Duplicate sweeps on one tree, 2026-09-10

The staging-ceiling merge ran the same full 36-shard sweep THREE times on one
byte-identical tree:

| Run                | Event           | Shards | Note                         |
| ------------------ | --------------- | -----: | ---------------------------- |
| PR 391             | `pull_request`  |     36 | head `d721cc7`               |
| main tip `616e4f3` | `push`          |     36 | 17:30 → 18:03 (33 min)       |
| deploy 34509745795 | `workflow_call` |     36 | dispatched 17:41, overlapped |

The push and deploy sweeps were in flight together — 72 shard jobs for one
tree — and the deploy sweep produced no information the push sweep had not
already produced on the SAME SHA. It also lengthens the ROLLBACK path, which
`deploy.yml`'s header documents as "land a revert through a PR, then dispatch
a fresh run": that revert pays a push sweep and then a second full sweep at
dispatch, half an hour of it while production is wrong.

`scripts/gpu-ci-swept.mjs` was exercised against these real commits before
shipping. Both `616e4f3` and PR head `d721cc7` report swept — reading
`gpu-full / gpu-agreement` and `gpu-full / backend-smoke` as the latest
matches while ignoring all 72 `gpu-agreement (shard N)` runs, which
prefix-match the aggregate's name and must not satisfy it. Intermediate main
commits, which carry no `gpu-agreement` run of their own, report not swept.
Pagination is load-bearing and was observed to be: the same query without
`--paginate` reports `backend-smoke` MISSING on `616e4f3`, because the default
30-newest-first page truncates it behind the shard runs.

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
for minimized runs; `page.png` retains the surrounding page and CSS borders.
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
  (`src/app/gpu-bench/runner-wait.ts`, which now owns every wait cap and the
  pure `benchWaitTimeoutMs` that picks one, unit-tested). That leaves shard 8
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
  Remaining cost: a twin push run's 45-minute wait for an in-flight sweep
  (`scripts/gpu-ci-swept.mjs`, sized on a 33-minute sweep) can now expire
  while shard 8 is still running. Expiry runs a duplicate sweep instead of
  failing, so this costs runner minutes, never a red gate.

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
set the sweep's end. `fullMatrix` now orders rows by measured minutes,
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
