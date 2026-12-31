# Health check

Every test run holds a few numbers of the whole project
([what holds for the whole project](architecture.md#what-holds-for-the-whole-project)).
They do not tell whether the parts are still cut in the right places, whether the
tests would notice a mistake, or what has crept up below a limit. A health check
does. No single change has to pay for it: it comes after a set amount of change.

## When

- **It is due after 25 merged pull requests** since the last one. That was a week at
  the pace of December 2026, and in a quiet month it is never. `npm test` says so
  when the tests are through, and so does the run of every pull request.
- **Whoever is at work then tells the owner**, in the message that ends the work.
  Nothing else does, so it would pass unnoticed.
- **It holds nothing up.** It says something about the project, and nothing about the
  change that is about to be merged or deployed.

`node scripts/health-due.mjs` says how many there are now. It counts from the commit
in the last column of the results below.

## Who

A session that did not write the code it looks at. Whoever has just built something
knows why it is the way it is, and no longer sees what that costs.

The owner starts it with "Do the health check in docs/health-check.md", in a copy of
the project of its own (a git worktree). Nothing else may be at work on the computer
meanwhile, or the tests and browser checks below can fail falsely. The first one took
two hours.

## How

1. **The numbers.** `npm run test:coverage`, then `npm run health`. It prints the
   table of results with a new column, and the places where a closer look is worth
   most. Where the project got better, lower the limit that holds it. Where a number
   got worse below its limit, find out what did it.
2. **A design review of one to three areas**, no more: the most changed, the least
   tested, the most tangled. Read the code and its history. Has each part one job?
   Does it know only what it needs? Can it be changed and tested without the others?
   How many files did the last changes there have to touch? Whether the renderers
   still stand by themselves, `npm run part:alone points flame solid glass surface`
   says.
3. **Planted mistakes.** `node scripts/planted-mistakes.ts --count=120` changes one
   small thing at each of 120 random places, in memory only, and lists those that no
   unit test notices. That takes about ten minutes with nothing else at work on the
   computer; beside other work a slow test can look like a failed one. Read the list:
   a mistake without any effect does not count. A test is worth writing where one like
   it would reach a visitor or damage a saved scene. With `--at=<file>:<line>` the
   tool says whether the new test holds the line.
4. **All browser checks for a graphics card**: `npm run verify -- --card`, about 70
   minutes with nothing else on the card ([browser checks](gates.md)). Where another
   program's preview holds port 4173 the run stops at once; add `--preview-port=4211`.
   A check that fails runs again by itself, more than once where it then passes, and
   the result says whether the app or the check is at fault. Then
   `npm run bench:surface -- --display=:0`, 7 minutes more: nothing runs that
   comparison of Surface's graphics kernels by itself
   ([why](gpu-agreement-ci.md)).
5. **What piles up**: security updates, red runs on `main`, the time that a pull request
   waits, and in the tracker the issues that are settled, double or no longer wanted.
   Read each open one against the code as well. A file that moved is found by its
   name, but not a function that went to another file, or a state that is long past:
   on 30 December 2026 ten of 44 open issues were wrong in that way.
6. **The result is at most three pieces of work**, the most worthwhile for the whole
   project. The owner agrees to them, and they go ahead of new features. Everything
   else goes under [Accepted](#accepted) with its reason, so that nobody raises it
   again.
7. The new column goes into the table, with the numbers that only the health check
   itself can give. The older columns stay as they are.

## Results

| What was counted                                      | 29 Dec 2026 `71806fe7` | 30 Dec 2026 `d663bdf4` |
| ----------------------------------------------------- | ---------------------: | ---------------------: |
| Pull requests merged since the one before             |                      – |                      6 |
| Lines of code in all parts                            |                197,401 |                196,749 |
| Files with 900 lines of code or more                  |                      9 |                      9 |
| Files that import each other in a circle              |                      8 |                      8 |
| Code in functions of more than 200 lines              |                  19.8% |                  19.9% |
| Code that stands in two places                        |                   8.3% |                   8.3% |
| Exports that only tests use                           |                     63 |                     63 |
| Most things that one module is handed                 |                     52 |                     52 |
| Modules that are handed more than 20 things           |                     15 |                     15 |
| Files that take the whole of a big class              |                     15 |                     15 |
| Of the parts that renderers share, the unit tests run |                    96% |                    96% |
| Of the renderers                                      |                    84% |                    84% |
| Of the app and its scenes                             |                    87% |                    87% |
| Of the files with Three.js                            |                    68% |                    68% |
| Planted mistakes that the unit tests notice           |               43 of 59 |              82 of 111 |
| Browser checks that pass on a graphics card           |               39 of 39 |               37 of 39 |
| Runs on main that were green                          |             346 of 350 |               20 of 21 |
| Minutes that a pull request waits for its checks      |                     30 |                      6 |
| Security updates that wait, and in what visitors get  |                8 and 0 |                8 and 0 |

What some of them mean:

- **What a module is handed** is the interface or type that lists what it needs from
  outside (`ShowsDeps`, `SurfaceHost`). A long list is no fault in itself, and that is
  why it has no limit: one bundle object would hide it and mend nothing.
- **A big class** has 100 methods and fields or more: `Ui`, `FractalScene`,
  `SurfaceScene`. A file that takes all of it can use anything in it, where
  `Pick<FractalScene, …>` would say what it uses.
- **Exports that only tests use** are partly the reference that the graphics kernels
  are compared with, and partly what an earlier change left behind.
- **Planted mistakes** in code that no unit test runs count as not noticed.

`scripts/source-measures.ts` says how the code is counted, `scripts/health.ts` where
the other numbers come from.

## What each one found

**29 December 2026** was no health check. It is the state after the project got its
limits and the browser checks were sorted out, before the first health check and
before the backlog of open issues. An evaluation after the backlog compares with it.
Its runs on `main` are those since 14 November. How much the unit tests run was
sorted anew on 30 December, when [the parts](architecture.md#the-parts) got their
folders: from the same report, by the folder that each file is in now.

**30 December 2026** was the first health check, on main at `d663bdf4`, a day and six
merged pull requests after the column before it. The project is in good order: the
numbers have hardly moved, no limit was lowered because none of the numbers that have
one got better, and a pull request now waits 6 minutes, not 30, since the graphics
comparison runs after the merge.

- **Long functions** went from 19.8% to 19.9% of the code because about 700 lines of
  other code went away. The long functions themselves grew by 6 lines.
- **Two card checks failed, and the app was at fault in neither.** `surface-swirl` had
  failed at once since the night before: it read the backdrop's colours out of a file's
  text, and they had moved to another file. It now imports them, so that such a move
  fails `npm test`. `surface-dof` failed twice in eighteen runs of the same app. It
  picks places on a 4D shape whose framing and middle the app takes from random points.
  They move by about one part in a hundred from one load to the next, which puts
  another depth of the shape under a picked place. It now opens the shape with a fixed
  view, and its figures are the same from run to run. No limit in it was loosened.
- **The five renderers still stand by themselves** (`npm run part:alone`).
- **Surface's graphics kernels agree with the processor** on this card, in every
  comparison of `npm run bench:surface`.
- **Planted mistakes:** of 120 places in two samples, 9 had no effect, and the tests
  noticed 82 of the other 111. The two samples alone say 35 of 54 and 47 of 57, so one
  sample of 60 says little by itself.
- **What the tests do not notice and a visitor would meet:**
  - Flame and Solid on the processor repeat the chaos game's step by hand, in 3D and
    4D, and no test runs some of their optional parts: a post transform in Solid and in
    4D Flame, and a final transform's variations in 3D Flame. An imported flame file
    reaches the 3D ones.
  - A setting of a variation can be dropped by a morph (two such mistakes, in samples
    of two days).
  - No test holds the numbers of the random generator (`src/shape/rng.ts`).
  - Checks that keep bad data out: of a mesh's id and name in a scene file, and of the
    `w` values of the scenes that Evolve crosses.
- **For code that prepares an estimator, the graphics comparison is no second net.**
  The inverted maps in `src/bounds/` are read by the processor's estimate and packed for
  the graphics card from the same place, so both agree on a wrong one.
- **A fault that a visitor can meet:** under a Menger carve or a sphairahedron the maps
  and the Xaos matrix can still be edited, and the edit goes into the saved scene,
  while the panel says to turn the block off first. It has an issue of its own.
- **What piles up.** Eight security alerts, all in build and test tools and none in what
  visitors get; the critical one concerns Windows only. Six pull requests of
  Dependabot's wait since late November and early December. `main` was red once, from a race in the
  `capture-export` check, and was mended within the hour. In the tracker none is double;
  one, about the schedule on a real driver, is settled by this card run.

**Agreed with the owner as the next work, and done the same day:** (1) one pass in the
panel for the sections that a block replaces, with a test that a paint does not depend
on the one before; (2) the WebGL strip queue as a module of its own, with tests; (3)
tests at the places above where mistakes went unnoticed. A mistake planted at any of
them is noticed now, unless it changes no result.

## Accepted

What a health check looked at and left as it is, with the reason.

From the health check of 30 December 2026:

**Surface's drawing class**

- Preview, settle, save and the picking of a focus stay together: one material holds the
  frozen camera, there is one queue, and the preview's picture seeds the settle.
- `surface-scene-capture.ts` only coordinates a save. Moving it would test nothing new.
- `surface-scene-pictures.ts`, `strip-planner.ts`, `strip-evidence.ts` and
  `surface-scene-policy.ts` already own their state and are tested.
- Grid, zoom depth, compile probe and light switches: a few fields each.
- One class for 3D and 4D: one canvas, one quad, one queue.
- All 27 entries of `SurfaceHost` are used.
- Moving the shared type would only hide the circle of files. It shrinks as parts get
  their own owners.
- Installing a shape as one value: the copies differ, and nothing on screen differs
  today. Do it when the next family of shapes is added.
- One function for what a preview or a full frame traces with: a small gain. Do it with
  the next change to either engine.

**The wiring modules**

- The long lists handed to the compose modules are what honest wiring looks like. A
  forgotten entry does not compile; a bundle object would only hide them.
- The five compose modules are cut where the size limit drew them. Cutting again helps
  no test. `compose-panel.ts` builds the control effects that others reach through
  `main.ts`; move them when one is next changed.
- The whole `Ui` and `FractalScene` in the compose modules: a narrower type in an
  untested wiring file is a second list to keep up, and protects no test.
- Names that `main()` reaches through a function before it has made them: CI starts the
  app before a merge, and no fault came from a wrong order.
- `frame-loop.ts` and `startup.ts` are tested and have one job each.
- `main.ts` at 984 of 1,000 lines: no restructuring just for room.
- Renderers reporting to `render-progress.ts` instead of to the shows: its cost so far is
  one change that had to touch six files. Do it when the timeline next changes.
- The frame loop drawing clip frames too: no fault found since those lines moved where
  they are. Do it with the open fault of the Flame dip, which concerns the same fade.
- One tested place for the renderer in front: when a renderer next changes.

**The panel**

- The split into sections: 700 paints of the panel, before and after, differed in one
  element, the Menger carve's `W` rows, since mended.
- `SCALAR_CONTROLS` and `panel-applicability.ts`: a control or a refusal is one entry.
- `Ui`'s forwarding methods: no fault is traced to them. When `ui.ts` reaches its limit,
  hand out the section itself, Evolution first.
- The hand-wired sliders of `output-panel.ts` and `view-rows.ts`, until another is added.
- The two writers of the Color speed row, and `scene-rows.ts` reading painted controls.
- Testing most sections through `Ui` with the real page: it sees faults between them.

**The numbers and the tools**

- Planted mistakes that only a look can judge (the fade of the guide grid, the brightness
  of floor tiles, the size of a preview's dot) are not worth a test.
- The share of lines that the unit tests run counts the graphics comparison's pages,
  which run in a browser. That keeps the figure for the app low; it is no hole.
