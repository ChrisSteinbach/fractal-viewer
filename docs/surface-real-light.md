# Real light

Surface's **Real light** switch lights a finished picture the way a photograph
is lit: a sun and a sky, or the scene's own lamps, and the light that goes on
from wall to wall. 3D and 4D, WebGPU only. Previews keep the ordinary light. The
frames of a recorded clip are finished pictures and get real light, but as in
the ordinary light each looks through a pixel once, so their edges are rougher
than a still's.

| Part                                                   | Where                                                          |
| ------------------------------------------------------ | -------------------------------------------------------------- |
| The recipe: every constant, the sun, sky and exposure  | `src/fractal/real-light.ts`                                    |
| The shaders and their packers                          | `src/fractal/real-light-gpu.ts`                                |
| The plain CPU version they are held to                 | `src/fractal/real-light-reference.ts`                          |
| What draws a finished picture                          | `src/app/real-light-compute.ts`                                |
| What makes the copy and traces camera rays             | `real-light-copy.ts`, `real-light-levels.ts`                   |
| What runs it all in short jobs                         | `real-light-jobs.ts`, `job-pacer.ts`, `gpu-wait.ts`            |
| Distances, colors, normals and floor tiles it asks for | `src/fractal/surface-de-gpu.ts`, the `realLight` entry library |
| The switch                                             | `src/app/surface-lighting-controls.ts`, `surface.realLight`    |
| The checks                                             | the last section                                               |

## Why it works this way

What makes a render look photographed is mostly its light: shadows filled with
sky, recesses that glow with the color of their walls. That takes several
hundred light paths a pixel, each several bounces long. Sent through the exact
fractal they cost 15 times as much on a Mandelbulb and hours on a Menger
Sponge.

**So only what the camera sees is traced against the exact shape. All light
travels through a coarse 3D copy of it.** Soft light hardly notices: against the
same simulation through the exact shape, the average pixel is off by 0.1 to 5
levels of 255 (the table below).

The copy of a 4D slice is an ordinary 3D grid. Everything after the copy is
therefore the same code in both dimensions, and a 4D scene costs no more.

## How a picture is made

1. **Scan.** 64 x 64 x 64 points over the bounding ball find the shape's own
   box. The ball is too loose a box: a Menger Sponge fills 59% of its width.
2. **Copy.** A grid of up to 224 cells along the longest side of that box. Each
   cell asks Surface's own estimate for its distance and color, so the copy
   holds what the camera sees: the balloon, tilings, a thick 4D slice. Cells
   the scan proved empty are skipped.
3. **Flood.** Each cell finds its nearest cell that holds surface (jump
   flooding). The estimate's own value is kept as far as that distance bears
   it out: no more than 0.75 cells under it or 0.5 over. An estimate can fall
   short by any amount, and the copy can not.
4. **Look.** A coarse probe picture decides whether the view needs finer
   copies: up to four more, each a smaller part of the view in smaller cells,
   until a cell is a few pixels wide.
5. **Camera rays.** Empty space is crossed on the copy, the last steps on the
   exact shape. Color, pattern, finish and normal are today's own shader text.
6. **Light.** 16 passes, each shifted inside the pixel, of 32 paths: 512 a
   pixel. A path asks the sun and each lamp straight, then bounces: 5 times
   outdoors, 6 between lamps.
7. **Develop.** The camera curve of `surface-exposure.ts`, always.

**Escape-time shapes** (Mandelbox, Mandelbulb, the quaternion sets) have
estimates that leap between iteration counts. They get four extra sample points
a cell and a thicker solid limit (0.45 cells against 0.3). They are also cheap
enough to be asked themselves where light sets out: the rays from what the
camera sees, and from the first bounce, go by the exact shape for their first 3
cells. That keeps contact shadows finer than a cell.

## What it does to a scene's settings

- **No authored lights:** one warm sun from the scene's own Light angle and
  height, and one fixed soft sky, which is also what shows behind the shape.
- **Authored lamps:** they alone light the scene, and its Backdrop shows. The
  rig's exposure is used; a rig without one is shown at +1, because the classic
  last step would clip what the bounces add.
- **A rig without lamps** ("Ambient only") gets the sky without the sun: an
  overcast day, not darkness.
- **Ambient and Environment** are replaced by the sky. **Fog** is off: real
  light shows clear air. The panel rests those rows beside the reason and the
  document keeps them.
- **Finishes** become a metal share, a roughness and a coat. A metal reflects in
  its own color as far as its reflection tint says. See-through finishes show
  the Backdrop, least at their edges.
- **Glass** keeps its own light: with the Glass button on a sphere-inversion
  scene the switch rests.
- **The floor** is laid where the shape really touches it, found by rays from
  below, with today's tiles and glow.
- **The Timeline** can go from one real-light keyframe to the next. A leg with
  it at one end only is refused, like a balloon on at one end only.

The look (sun, sky and strength) is the owner's pick from labelled pictures of
six scenes. It is in the recipe, not in documents, which store only that the
switch is on and its exposure.

## How close to exact light

`?reallightreference=<paths>` draws the same picture with its light sent through
the exact shape. Mean difference per color channel in levels of 255, RX 7900
XTX, 400 x 250, exact pictures of 128 to 400 paths:

| Scene             | Normal view | 4x closer | 14 wheel clicks in |
| ----------------- | ----------- | --------- | ------------------ |
| Mandelbulb        | 0.22        | 1.63      | 1.89               |
| Menger Sponge     | 0.87        | 1.95      | 1.35               |
| Hyper-Menger (4D) | 0.13        | 0.72      | 1.64               |
| Mandelbox         | 1.11        | 4.63      | 8.66               |
| Menger cathedral  | 3.45        |           |                    |
| Jerusalem Cube    | 0.34        |           |                    |
| Gearworks         | 0.99        |           |                    |
| Fold chain        | 0.90        |           |                    |
| Icosahedron       | 2.90        |           |                    |
| Sphairahedron orb | 0.17        |           |                    |
| Pearls (4D)       | 0.18        |           |                    |
| Rhombi lace       | 1.01        |           |                    |
| Inside the vault  | 5.20        |           |                    |

The two interiors, where all light is bounced light, are the furthest off, and
evenly so: the cathedral 3.3 levels darker, the vault 4.5 brighter.

**The Mandelbox has no single exact answer close up.** The finer its estimate
is asked to resolve it, the darker its cracks get. At 4x, with the surface
counted as touched within 1e-4, 2e-4, 4e-4, 8e-4 and 1.6e-3 of the radius, the
exact picture's mean brightness is 109.3, 110.6, 112.3, 114.1 and 115.6; ours is
114.7. The first and last of those references differ by 4.6 levels between
themselves. The table takes 2e-4; against 4e-4 and 8e-4 ours is off by 3.8.

## Time

From the click on Surface to the finished picture, Chrome on an RX 7900 XTX,
800 x 500, shaders compiled before:

| Scene                    | Ordinary light | Real light |
| ------------------------ | -------------: | ---------: |
| Mandelbulb               |          1.6 s |      0.7 s |
| Mandelbox                |          1.8 s |      1.0 s |
| 24-Cell Flake (4D)       |          3.6 s |      1.1 s |
| Icosahedron              |         16.6 s |      1.2 s |
| Menger Sponge            |         19.3 s |      1.0 s |
| Hyper-Menger Sponge (4D) |         14.4 s |      2.5 s |
| Twisted Sponge (4D)      |      over 25 s |      5.4 s |
| Mandelbox KIFS           |      over 25 s |      7.4 s |
| Hyperbox KIFS (4D)       |      over 25 s |     10.5 s |
| All 79 presets, median   |          2.1 s |      0.9 s |
| Nine in ten within       |         14.7 s |      2.5 s |

Every preset is quicker than in the ordinary light, the quaternion chains the
least (1.45 times). Half a typical picture is the page starting up and showing a
preview; the copy, the camera rays and the light take about 0.14 s each. The
slowest scene of all is a thick slice of Hyperbox KIFS: 27 s.

Shaders compiled for the first time, in both lights: Mandelbulb 1.8 and 0.8 s,
Menger Sponge 18.4 and 1.4 s, Hyper-Menger Sponge 13.6 and 3.1 s, 24-Cell Flake
4.3 and 1.6 s.

A new camera keeps the copy: a Mandelbulb is finished again 0.24 s after the
last preview, the Hyper-Menger Sponge 1.5 s. More pixels cost the camera rays and
the light, never the copy:

| Real light               | 800 x 500 | 2560 x 1440 | 3840 x 2160 |
| ------------------------ | --------: | ----------: | ----------: |
| Mandelbulb               |     0.7 s |       1.3 s |       2.0 s |
| Menger Sponge            |     1.0 s |       2.8 s |       5.3 s |
| Hyper-Menger Sponge (4D) |     2.5 s |       8.7 s |             |

Firefox 159, 800 x 500, in both lights: Mandelbulb 2.0 and 1.1 s, Menger Sponge
10.4 and 1.5 s, Hyper-Menger Sponge 15.2 and 3.2 s, 24-Cell Flake 4.1 and 1.5 s,
Mandelbox KIFS over 35 and 9.5 s. Its pictures are Chrome's to within 0.07 levels
of 255.

## No long jobs

Every GPU job is its own submission and aims for 30 ms (`job-pacer.ts`). A job
takes as long as its slowest ray or as all of its work, whichever is longer.
Below some size it is the slowest ray, and halving such jobs makes a picture
take minutes and shortens none of them. So the pacer keeps the time of every
size it has tried and settles on the largest that is short enough. It stops
halving a long job only when a smaller one that really ran was no quicker. A
last job that is only partly full says little about its size and is not counted.

Camera rays march in rounds: each job takes its rays a number of steps further,
and rounds are repeated until no ray is left. When twice or four times the
longest job of a round would still be short enough, the next round takes that
many times the steps. When not one job of a round was short, single slow rays
are the cause, and the next round takes fewer. What is known about the sizes is
carried over. Work is taken in a scattered order, so that one job predicts the
next, and two jobs are in flight, so that the card never waits.

Two other rules were slower on the card. More steps only at a quarter of the
target made the costliest pictures 15 to 28% slower, because their rounds were a
third full. At least four steps a job made Hyperbox KIFS 25% slower: its jobs
then held 1,024 tiles of rays, and the card has room for several times that.

The longest single job, over every preset, 28 special scenes (balloons, thick
slices, tilings, lamps) and the seven costliest pictures at 2560 x 1440, was 65
ms; at 3840 x 2160 it was 59.

**Firefox** notices a finished job only every 100 ms, or when something else is
submitted. The pacer read 1 or 100 ms at random there and shrank its jobs to
nothing: a Mandelbulb was not finished after 36 s. `gpu-wait.ts` makes Firefox
look every 4 ms (`docs/surface-compute-renderer.md`), and the same picture takes
1.1 s.

Exact light is a tool for the testing address and keeps no such promise: a
single ray through a 4D sponge takes up to 430 ms.

## Searches that know how far to look

Every distance the copy and the camera ask for comes with a limit: what lies
further does not matter. The camera takes it from the copy, a cell from the
scan. So the searches in the `realLight` library differ from today's in what
they skip, and in nothing else. Today's kernels are the same text as before,
byte for byte (`handReach`, `nearer` and `fanByAxes` in `surface-de-gpu.ts` are
all behind the `realLight` option).

- **The limit** (`realLightReach`) is an argument kept in a variable, because
  the searches are nested: a final fold, a balloon, a tile and a thick slice
  each call the shape's own search and convert the limit into its units.
  Whoever calls a search sets it, every time; the call may change it.
  `real-light-gpu.test.ts` follows every call in 140 generated libraries and
  fails on one that does not.
- **Box folds, axis by axis.** A box fold sends a point to 27 places, 81 in 4D:
  three choices on each axis. A bound per axis rules most of them out before
  any is computed, for distances and for colors.
- **Branches further than the best answer** are not followed. A search follows
  12 at most, and one that runs out of room stops short of the surface, so
  leaving those out also makes crowded searches better: judged by a search with
  far more room, Mandelbox KIFS got nearer the truth at 720 of 878 points that
  changed.
- **Ties.** The flat faces of a box fold are the nearest point of many branches
  at once. A limit handed on is a hair shorter than the best answer, and an
  answer is nearer only by more than a hair; otherwise every tie is searched to
  the end (2.4 times the work on a slice of Hyperbox KIFS), or none is credited.
- **A thick 4D slice through folds** is the nearest of 16 thin ones. One job
  searches one of them, and each gives its answer to the next as the limit.
  Searched in one go, a single group of cells took 150 ms.

What they save at 800 x 500, whole picture, with the full searches first:

| Scene                             | Full searches  | With limits |
| --------------------------------- | -------------- | ----------- |
| Icosahedron, camera rays          | 350 ms         | 238 ms      |
| 24-cell, camera rays              | 556 ms         | 199 ms      |
| Hyper-Menger, camera rays         | 1,487 ms       | 792 ms      |
| Hyperbox KIFS, a thick slice, all | never finished | 3.6 s       |

All presets but two come out within 0.02 levels of the pictures the full
searches make. The two crowded ones, Hyperbox KIFS and Mandelbox KIFS, differ by
0.3 and 0.6, for the reason above. Only real light's kernels work this way so far.

## Tried and dropped

- **Glass's point cloud as the source of the copy.** Surface's estimate costs
  about the same and sees tilings, balloons, thick slices and colors that the
  points do not.
- **The nearest-cell distance alone, or the lower of it and the estimate.** The
  first is good to a cell only. The second darkened every sphere-packing scene:
  one estimate that falls short makes a wall in open space.
- **Stopping the descent at pieces smaller than a cell**, for the box-fold
  systems: no gain, and identical pictures.
- **Longer exact starts** (6, 12, 40 cells) on the Mandelbox: hardly closer,
  and dearer.
- **Longer creeping.** A ray that sets out along the surface may ask the exact
  shape 16 times before it goes on through the copy. A job takes as long as its
  slowest pixel, and at 40 questions those rays were nearly all of the light's
  time on the quaternion chains (531 ms, and 99 without any exact start), for a
  picture no closer: 5.61 against 5.69 on the Mandelbox at 4x. What 16 saves pays
  for the first bounce's exact starts, which bring that picture to 4.63.
- **Exact starts for every bounce:** 4.10 there, but the light of the quaternion
  chains then takes 6 to 8 s instead of half a second.
- **A limit for the probes of a normal.** Near a thin edge the estimate jumps,
  and two fern presets changed visibly. Those probes look all the way.

## Checks

- `real-light-reference.test.ts` holds the CPU version to physics: a shape of
  albedo 0.4 under a uniform sky sends back 0.4 everywhere, a lamp falls off
  with the square of its distance, the inside of a white ball adds up its
  bounces as the formula says.
- `npm run bench:gpu` (`-- --real-light-only` alone) holds the GPU to the CPU,
  in CI on a software GPU as well. A made-up shape goes through every pass, part
  by part: the grid, the copy, the floor, what the camera sees and its light
  (`gpu-bench/real-light.ts`). The light is compared at the GPU's own points: on
  a leaping estimate the two camera marches stop up to a hundredth of a unit
  apart, which light that sets out from the surface itself would show. Then the
  searches above are asked for distances in eight small systems, 3D and 4D, and
  compared with the CPU estimators (`gpu-bench/real-light-search.ts`). Worst
  seen on an RX 7900 XTX and on SwiftShader, and the limit:

  | Part                                         | Worst  | Limit |
  | -------------------------------------------- | ------ | ----- |
  | Cells whose distance is off                  | 0      | 0.1%  |
  | A cell's color                               | 0      | 0.002 |
  | The floor's height, in cells                 | 0.007  | 0.04  |
  | The floor's color                            | 2e-4   | 1e-3  |
  | Pixels where the camera sees something else  | 0.7%   | 2%    |
  | A picture's mean light                       | 0.02%  | 0.06% |
  | Single pixels                                | 0.04%  | 0.12% |
  | A distance found by a search                 | 2.4e-5 | 1e-4  |
  | The same through a swirl (the device's sine) | 0.5%   | 2%    |

  It takes 4 s on the card and 25 s on SwiftShader, half of that compiling the
  4D final fold. Fourteen deliberate breaks of the searches: thirteen are
  caught, and the other one is harmless. Five of the exact starts: four are
  caught, and the fifth changes the light by 0.05%.

- `real-light-gpu.test.ts` and `node scripts/surface-real-light.verify.mjs`,
  which holds the built app to all of the above (`docs/gates.md`).
