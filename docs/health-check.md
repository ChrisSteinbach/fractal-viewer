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
- **It holds nothing up.** It says something about the project, and nothing about the
  change that is about to be merged or deployed.

`node scripts/health-due.mjs` says how many there are now. It counts from the commit
in the last column of the results below.

## Who

A session that did not write the code it looks at. Whoever has just built something
knows why it is the way it is, and no longer sees what that costs.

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
3. **Planted mistakes.** `node scripts/planted-mistakes.ts` changes one small thing at
   each of 60 random places, in memory only, and lists those that no unit test
   notices. That takes six minutes with nothing else at work on the computer; beside
   other work a slow test can look like a failed one. Read the list: a mistake
   without any effect does not count. A test is worth writing where one like it would
   reach a visitor or damage a saved scene. With `--at=<file>:<line>` the tool says
   whether the new test holds the line.
4. **All browser checks for a graphics card**: `npm run verify -- --card`, about 70
   minutes with nothing else on the card ([browser checks](gates.md)).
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

| What was counted                                      | 29 Dec 2026 `71806fe7` |
| ----------------------------------------------------- | ---------------------: |
| Pull requests merged since the one before             |                      – |
| Lines of code in all parts                            |                197,401 |
| Files with 900 lines of code or more                  |                      9 |
| Files that import each other in a circle              |                      8 |
| Code in functions of more than 200 lines              |                  19.8% |
| Code that stands in two places                        |                   8.3% |
| Exports that only tests use                           |                     63 |
| Most things that one module is handed                 |                     52 |
| Modules that are handed more than 20 things           |                     15 |
| Files that take the whole of a big class              |                     15 |
| Of the parts that renderers share, the unit tests run |                    96% |
| Of the renderers                                      |                    84% |
| Of the app and its scenes                             |                    87% |
| Of the files with Three.js                            |                    68% |
| Planted mistakes that the unit tests notice           |               43 of 59 |
| Browser checks that pass on a graphics card           |               39 of 39 |
| Runs on main that were green                          |             346 of 350 |
| Minutes that a pull request waits for its checks      |                     30 |
| Security updates that wait, and in what visitors get  |                8 and 0 |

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

## Accepted

What a health check looked at and left as it is, with the reason. Nothing yet: the
first one starts this list.
