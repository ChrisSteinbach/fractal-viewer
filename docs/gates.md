# Browser checks and harness sheets

A browser check works the built app in a real browser and says pass or fail.
`scripts/<name>.verify.mjs` is the check, and the comment at its top says what it
holds, how it is narrowed and what it has measured. Its entry in
`scripts/lib/gate-registry.mjs` says when it runs and which files it covers.

## The rule

| When                       | What                                  | Who starts it                                  |
| -------------------------- | ------------------------------------- | ---------------------------------------------- |
| every pull request         | what `ci.yml` runs                    | nobody                                         |
| before a merge             | the card checks `gate:affected` names | you, on a real graphics card: five at most     |
| after every merge, on main | the `"merge"` checks, on SwiftShader  | nobody: `.github/workflows/browser-checks.yml` |
| after every merge, on main | the [graphics comparison]             | nobody: `.github/workflows/gpu-agreement.yml`  |
| [health check]             | the `"card"` checks                   | you: `npm run verify -- --card`                |
| every deploy               | the site itself                       | nobody: `deploy.yml`                           |

[graphics comparison]: gpu-agreement-ci.md
[health check]: health-check.md

- **Before a merge or a deploy comes only what checks the change itself and is through
  in minutes.** What takes longer runs on `main` after the merge and holds up nothing.
  It may let a fault be live until that is through, half an hour, and taking one back
  takes a quarter. Before, every change waited, faulty or not. For a day in December
  2026 a deploy even needed a green night of browser checks. That asks about the
  calendar and not about the commit: it refuses a good one, and lets one through that
  was merged after the night's run.
- **A red run on `main` is loud.** `npm test` ends with it, and so does the run of every
  pull request (`scripts/main-red.ts`). Whoever sees it mends or reverts first.
- **A check passes on `main`.** One that fails there is mended or deleted before
  other work goes on. There is no list of failures that everybody knows about: a
  check that is allowed to fail holds nothing.
- **"Inconclusive" is a failure.** A check that cannot decide on the device it runs
  on is moved to the other one, or deleted.
- **A check waits for what it wants to see, never for a number of seconds.** The
  machines that GitHub lends have four processors and no graphics card.
- **`"merge"` is where a new check belongs** when SwiftShader does it in ten
  minutes on four processors (`taskset -c 0-3` tries that out). Drawing that needs
  WebGPU at speed is `"card"`. Better still is a unit test: only what a browser
  alone can show needs one of these.
- **What measures is no check.** `scripts/<name>.probe.mjs` answers a question when
  somebody asks it, and nobody has to keep it green.

The rule replaced a hand-kept table that named 77 scripts, of which three ran by
themselves. For five changes in twelve `gate:affected` named all of them, so nobody
followed it, and nine failed on `main`, each found only by chance.

## Running them

```bash
npm run gate:affected                    # which to run for this branch
npm run verify -- scene-restore glass    # those two, on the graphics card of :0
npm run verify -- --mode=sw guides       # on SwiftShader
npm run verify -- --merge                # all that runs after a merge
npm run verify -- --card                 # the whole card run
gh workflow run browser-checks.yml --ref <branch>   # the same on GitHub
```

The runner builds once, serves the build and runs one check after another in one
warm browser (`docs/gate-velocity.md`). `AGENTS.md` says how a real card is reached
from a shell without a desktop. Side by side on one machine checks fail falsely: a
page that somebody else keeps busy draws later than the check expects.

A check started by itself takes its arguments as `--key=value`. Those that read
theirs through `scripts/lib/gate-args.mjs` stop at one they do not know: an address
without its `--url=` used to be passed over, and the check then tested another build
on its default port.

**Every script takes its browser from `scripts/lib/browser.mjs`.** It keeps Surface's
4D WebGL program off a real graphics card, where it has reset the whole desktop
(`docs/surface-glsl-tracers.md`): the page refuses the program and the check fails.
SwiftShader runs it.

## Harness sheets

`scripts/*.harness.ts`, run with
`npx vitest run --config scripts/vitest.harness.config.ts scripts/<name>`, are this project's executable measurement records — the argument for a
decision, kept runnable rather than summarized. Two shared instruments
carry the rules. `scripts/de-preview.ts` is the SHARED renderer eight of
them import (`renderPreview`, `writeContactSheet`, `encodePng`, and the
`DistanceEstimator`/`PanelStats` vocabulary): a CPU sphere-marcher with
AO/shadow switches, a settable step budget and an always-counted
`exhausted`, so a new sheet writes its estimator and its panel list, NEVER
a ninth marcher. `de-preview-parallel.ts` schedules that SAME marcher
across worker threads behind a data factory — byte-identical tiles pinned
per adoption, 4.1x measured on chain-speckle (`docs/gate-velocity.md`) —
still not a marcher. `scripts/set-extent.ts` is the other: the ONE
definition of "how much of a ball does this set fill, and how far out does
it reach", against a MEMBERSHIP oracle the caller supplies and never a
threshold on a distance — the fill/reach mechanics and the five-copies
story they corrected are `docs/harness-sheets.md`'s. Output lands under
`scripts/out/`, which is gitignored —
regenerate rather than commit megabytes of PNG.

The catalogue of sheets and what each one's verdict was is in
`docs/harness-sheets.md`.
