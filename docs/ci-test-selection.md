# CI test selection

A pull request or a push to `main` runs what its diff can reach. A nightly run
on `main`'s tip runs everything. The rule for every part: **a change that cannot
be shown independent runs the check.**

## Why

Every PR ran every test file, and `ui.test.ts` alone is minutes. The GPU sweep
was all-or-nothing and over-selected: a colour picker whose files are all
outside the bench's import closure ran all 63 shards, about 620 runner-minutes.
Of nine consecutive full PR sweeps, four had nothing that could reach GPU code.

## Unit tests

`scripts/test-select.ts`, from the working tree against the PR's base or the
push's `before`. A test file runs when:

1. its import closure holds a changed file;
2. anything in its closure imports `fs` or `child_process` — what it reads is
   then not an import, so no graph shows its inputs; or
3. its closure cannot be walked (a glob loader, an unresolved import, `eval`).

Everything runs when the change is to `package.json`, the lockfile, `.nvmrc`, a
Vite or Vitest config, a `tsconfig`, `ci.yml`, or the selector itself
(`test-select.ts`, `gpu-ci-impact.ts`), and when there is no usable baseline.
No list of tests is maintained by hand. `npm run test:changed` runs the same
selection locally; `node scripts/test-select.ts --list` prints it.

Rule 2 is the cost to watch. One file read inside a slow test file puts that
file on every run, which is why the stylesheet checks live in
`style.test.ts` rather than in `ui.test.ts`; `test-select.test.ts` pins that.

Measured at introduction, 278 test files: a documentation change selects 18
(about 25s of test time, most of it the planner tests), the colour picker's
diff 20, a change to `ui.ts` 23 including `ui.test.ts` (269s on the development
machine). `ui.test.ts`'s closure was reached by 15 of the 40 code commits
before the change, so it is the next thing to split.

## Coverage

Nightly and manual runs only. It enforces no minimum, so it never decided a
PR, and its instrumentation forces a single worker. Instrumented code also runs
up to seven times slower: two nights were red over tests that take about 2s
without it. So `test:coverage` allows a test 30s instead of 5, and the job has 30
minutes instead of 20.

## Panel contrast

`ci.yml` asks `test-select.ts --app` and skips the job's build and both browser
legs when every changed file is documentation, a `*.test.ts`, a script other
than this gate's own, or a workflow other than `ci.yml`. It is a list of what
cannot reach the app, so an unfamiliar file runs the gate.

`lint`, `build` and `smoke` always run; each is under three minutes.

## The backstop

`ci.yml` runs nightly and on manual dispatch with every test, coverage and both
contrast legs. A failure there on something a PR skipped is a **selection bug**:
fix the rule, not only the test. Deploy reads the latest check of each required
name on the dispatched commit, so a red nightly on `main`'s tip also refuses
that commit.

## The GPU sweep

All-or-nothing, since every scenario loads one bench page. It skips when the
diff is outside the bench's import closure, and deploy compares against the
newest fully swept commit so a skipped sweep does not return there. Policy:
`docs/gpu-agreement-ci.md`.

## Not covered

The browser gates run by hand are still mapped by `npm run gate:affected`. A
change that does reach the kernels still runs the whole matrix.
