# CI test selection

A pull request or a push to `main` runs what its diff can reach. A nightly run
on `main`'s tip runs everything. The rule for every part: **a change that cannot
be shown independent runs the check.** What takes longer than a few minutes is not
here at all: it runs on `main` after the merge (`docs/gates.md`).

## Why

Every PR ran every test file, and `ui.test.ts` alone was minutes. The GPU sweep
was all-or-nothing and over-selected: a colour picker whose files are all
outside the bench's import closure ran all 63 shards, about 620 runner-minutes.
Of nine consecutive full PR sweeps, four had nothing that could reach GPU code.

## Unit tests

`scripts/test-select.ts`, from the working tree against the PR's base or, after a
merge, against the last commit of `main` that passed (`scripts/last-passed.ts`). So
the next run makes up for a red one, and a green one says that all of `main` passes.
A deploy asks for no more than that. A test file runs when:

1. its import closure holds a changed file;
2. anything in its closure imports `fs` or `child_process` — what it reads is
   then not an import, so no graph shows its inputs; or
3. its closure cannot be walked (a glob loader, an unresolved import, `eval`).

Everything runs when the change is to `package.json`, the lockfile, `.nvmrc`, a
Vite or Vitest config, a `tsconfig`, `ci.yml`, or the selector itself
(`test-select.ts`, `gpu-ci-impact.ts`, `last-passed.ts`), and when there is no
usable baseline.
No list of tests is maintained by hand. `npm run test:changed` runs the same
selection locally; `node scripts/test-select.ts --list` prints it.

Rule 2 is the cost to watch. One file read inside a slow test file puts that
file on every run, which is why the stylesheet checks live in
`style.test.ts` rather than with the panel's tests; `test-select.test.ts` pins
that for all of them.

Measured at introduction, 278 test files: a documentation change selects 18
(about 25s of test time, most of it the planner tests), the colour picker's
diff 20, a change to `ui.ts` 23 including `ui.test.ts` (269s on the development
machine). `ui.test.ts`'s closure was reached by 15 of the 40 code commits
before the change, which made it the next thing to split.

## The panel's tests

`ui.test.ts` had grown to 1,100 tests in 18,000 lines and took 276 to 437s of
the nightly run, about 40% of it. Every test builds the whole panel, and two
things made that slow. Neither was a test:

- **jsdom 30.1.0 and 30.1.1 walk the whole page on each `document.…` read that
  follows an insertion** (their new named access on `document`; repaired in
  30.1.2). One panel cost 287ms on the development machine, and 91ms with
  30.1.3. The unchanged file went from 322 to 93s. When every jsdom test turns
  slow at once, profile one panel before changing the tests.
- **One file runs on one worker.** `ui.test.ts` keeps the panel as a whole
  (accordion, ranges, exact-number fields), and sixteen `ui-*.test.ts` files
  hold one part each, over the markup, handlers and lookups of
  `ui-panel.fixture.ts`. With eight workers the same 1,100 tests take 28s. Run
  as the nightly does (coverage, one worker, 677s in all on the development
  machine), the largest of them, `ui-color.test.ts`, takes 16s.

A split does not narrow what a change to `ui.ts` selects, since every one of
these files imports it; it lets the workers share them. Keeping one built panel
for the tests that only read it was planned and dropped: the 98 tests that read
only the markup cost 30ms each, and a panel kept between the others would carry
one test's state into the next.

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
fix the rule, not only the test. A deploy does not ask it: what counts there is
the run that a merge started on `main`.

## The GPU sweep

Not on a pull request, but after the merge, renderer by renderer: Flame, Glass and Real
light have a page each, and one is compared when the diff is in its page's import
closure. Policy: `docs/gpu-agreement-ci.md`.

## Not covered

The browser checks (`docs/gates.md`): one in three runs after every merge, on
SwiftShader, and most of the others need a graphics card, which CI has not.
