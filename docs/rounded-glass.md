# Rounded glass

A fractal's points grow a smooth, closed skin, and light bends through it.
Clear is plain glass. Colored tints the glass with the scene colors. Sealed
shows a matte fractal in those colors inside the clear coating. All three
work in 3D and 4D. Which colors a scene shows is under Scene color below.

The Glass mode uses the WebGPU engine in the app. The 54 map-based presets
include the 15 explorer attractors Surface refuses. The escape-time family,
Mandelbulbs, Menger carves, sphairahedra and both cut-shell Vaults seed the
same rounded skin with a formula. Ten sphere-inversion presets use exact
Clear glass through the same mode button. Exact Glass uses the scene's
surroundings. The rounded skin offers studio or scene surroundings.

| File                                | What it holds                                       |
| ----------------------------------- | --------------------------------------------------- |
| `src/glass/glass.ts`                | Reference for the skin: size, offers, passes, blur  |
| `src/glass/glass-core.ts`           | Sealed coverage, focus, crossing and matte shading  |
| `src/glass/glass-optics.ts`         | Reference for the light: crossing, bending, floor   |
| `src/glass/glass-gpu.ts`            | The same in WGSL, and the uniform they share        |
| `src/app/glass-view.ts`             | Document inputs, the fit cache and moving quality   |
| `src/app/glass-color.ts`            | Each scene's colors, for the picture and the legend |
| `src/glass/glass-device.ts`         | The device, its resources, teardown                 |
| `src/glass/glass-compute.ts`        | The passes and their pacing                         |
| `src/app/gpu-bench/glass.ts`        | The check of the two against each other             |
| `src/app/gpu-bench/glass-scenes.ts` | The ten reference scenes, shimmer and speed helpers |
| `scripts/glass-engine.probe.mjs`    | Draws the sheet, measures shimmer and speed         |

## The skin

**Size first.** `glassFit` runs a fixed 65,536-point cloud on the CPU once
per edit and returns a ball in the object's own frame, so a turn cannot
change it. It holds two lengths. The **radius** scales everything in the
recipe. The **extent** is how far out a point still gets glass.

Both follow the distance that holds 99.8% of the points: the radius is at
most 1.1 times that distance, the extent at most 1.5 times, and neither is
more than the farthest point needs. A variation can throw single points
anywhere, and one of them must not thicken the glass. Both lengths move
continuously with the cloud, so no slider makes the glass jump. Points past
the extent are dropped, which leaves a closed skin where a hard clip would
leave an open cut. None of the 94 presets loses a point. The widest is Dyed
Spiral, whose farthest point lies at 1.43 times the 99.8% distance.

**Then the points.** Flame's own chaos-game kernels run, 3D or 4D, with only
the deposit replaced, so weights, xaos, posts, variations, kaleidoscope, lens,
schedules, emitters and depth lift all work. 8.4 million points in 3D, 16.8
million in 4D, always from the same seed. In 4D the rotor alone decides where
a point appears. Its distance from the slice enters as one more squared
distance, so one 3D grid and one renderer serve both dimensions.

**One offer to each of the eight nearest cells.** With `l` the distance from
point to cell, `D` the skin's thickness and `dw` the distance from the slice,
all in cells, the cost is

    l² + 2D·(0.6·(largest component) + 0.4·l) + dw²

Each cell is one 32-bit word: the cost in the upper 22 bits, the number of
the point's last map in the lower 10. `atomicMin` keeps the best.

**Three passes, one per axis,** add the squared steps and take minima. They
are integer work, so the GPU and the reference agree cell for cell. Then the
distance is the square root, three Gaussian passes smooth the distances and
colors, and the result goes into a 3D half-float texture of 160³ cells.

### The first version, which failed

It kept the one best point in each cell. Which point wins flips as the object
turns, so the glass shimmered. 64 times as many points took the grain only
from 4.48 to 3.34 (of 255). The smooth offers above replaced it.

Shimmer is measured as three steps of a turn, 0.002 radians each, 24 samples,
same seed, and the mean of `|a − 2b + c|` over all pixels. Glass glitters
whenever the view moves, so the control moves only the camera, by the same
angle. 800×660, RX 7900 XTX:

| Scene                      | One point per cell | Now  | Control | Now / control |
| -------------------------- | ------------------ | ---- | ------- | ------------- |
| Tesseract Dust, Colored    | 1.63               | 0.96 | 1.98    | 0.48          |
| Hyper-Menger Sponge, Clear | 4.16               | 2.83 | 2.69    | 1.05          |

The first column comes from the prototype, whose control was 1.98 and 2.62.
The accepted limit is 1.10 times the control.

## Formula-backed scenes

The family builders supply the ball's center, scale and extent, except for
the sphairahedra. Their builder's ball holds every mirror sphere, most of it
empty: 5.0 times the object's radius for Quasi-Sphere, which drew it as a
speck, 2.3 to 4.6 times for the other 3D presets and 13 times for the 4D orb,
whose skin came out as a misshapen blob. Glass measures the object instead
(`sphairahedronObjectBall`), in both dimensions. An infinite terrain, or an
inversion sphere that turns the solid inside out, has no compact object and
keeps the builder's ball. The formulas,
GPU tables, and live rotor and world slice are shared with Surface. A query
near the set offers a cost that vanishes at the solid, then increases
continuously through the seed band as it moves away. The three nearest-site
passes propagate those offers in Euclidean grid units and the usual blur
rounds the resulting coating. Direct slice fills can exclude blocks of
8³ sites using the half diagonal plus the seed band's reach. The 4D
escape chains project fixed sites from the object's frame instead.

Colored uses Surface's color source, including trap colors on the
escape-time chains, per-face colors for sphairahedra, and generation colors
for the Vaults (see Scene color). Sealed uses the native march and a pixel-scale hit tolerance
inside the coating. The point coverage grid and its 8× close-up limit apply
to the map presets.

### Chain twist and shape traps

An escape-time chain takes all of the scene's chain twist, in 3D and 4D, and a
Mandelbulb takes its 3D rows. Both take a shape trap as the source of their
color, and a chain of conformal folds takes it as a part of the object too.
Glass reads the same document fields through the same builders and kernels as
Surface, and the panel shows the same two sections for them.

A trap that is neither a part of the object nor the chosen color stays out of
the kernel and out of the shape key. It costs nothing, and moving it redraws
nothing. The panel then says what would show it.

Six of the trap shapes (star, faceted crystal, heart, trefoil, moon and
snowflake) have no formula. Their baked distances are in a texture that Surface
reads too (`meshSdfTexture`), and the fill binds it. Sealed's core binds it only
where the trap is a part of the object, because the core takes its color from
the skin's labels.

**What no formula can draw is refused.** No estimator has a twist and a trap at
once, a trap as geometry on a Mandelbulb or a power chain, or a turn through W
on a Mandelbulb. Glass then gives Surface's reason (`glassForwardRefusal`).
Grown on the points of its maps, such a scene would be another object.

Up to December 25, 2026, it was. The twist reached the routing in the place of
the Menger carve, a block with the same fields, so nothing warned. A twisted
Mandelbox came out as eight small cubes grown on points, and a twisted
Mandelbulb as nothing. The six mesh shapes ended in a shader error and a return
to Points. Now every caller names the parts of the scene
(`surfaceEligibilityOf`).

**Checks.** `npm run bench:gpu -- --glass-only` has eight rows for this, on
Mandelbox, Mandelbox Brick (4D) and Mandelbulb: a twist on each, through W in
4D; a ring and a star as geometry; a star and a ring as color. Like the other
formula rows they compare which sites get a seed, and its cost, with the CPU
estimator. On the RX 7900 XTX and in SwiftShader no site differed, and no
row's mean cost by more than 0.000005 (limit 0.0001).

The three color rows also compare every seed's place in the palette. An orbit
that starts inside the object is chaotic, so its place is noise, and only sites
with a cost count: those outside. On December 25, 2026 none was off by more than
one entry on Mandelbox, and 0.04% on Mandelbulb, on both devices (limit 1%). In
4D a site inside the object has a cost as well, its distance from the slice.
There 6.6% were off on the card and 6.1% in SwiftShader (limit 15%). A trap that
was 1.25 times too large, moved by 0.2, turned by 0.5 radians or faded by 0.1
gave at least 26% on Mandelbox, 5% on Mandelbulb and 24% in 4D.

`scripts/glass-controls.verify.mjs` moves the same controls in the built app
(`docs/gates.md`).

### Formula fill times

RX 7900 XTX, Chrome on the real adapter, quiet GPU baseline. Each entry is
the median of three warm fills, including submission and completion.
These timings cover seed evaluation only. The Euclidean passes, blur,
lighting and ray trace run afterward. The two Sphaira rows were re-timed once
their ball fitted the object.

| Core                | Fixture              | 72³ skipped / full (ms) | 96³ skipped / full (ms) | 160³ skipped / full (ms) |
| ------------------- | -------------------- | ----------------------: | ----------------------: | -----------------------: |
| Escape 3D           | Mandelbox            |             5.79 / 5.17 |             8.62 / 7.13 |            40.34 / 38.48 |
| Escape 4D           | Mandelbox Brick      |             4.78 / 4.95 |             6.17 / 3.24 |            34.62 / 39.83 |
| Bulb                | Mandelbulb           |             1.17 / 5.68 |             2.41 / 2.44 |            11.68 / 13.87 |
| Menger 3D           | Twisted Menger Carve |             0.85 / 0.80 |           12.89 / 11.76 |             8.47 / 15.16 |
| Menger 4D           | Twisted Hyper-Menger |             5.42 / 3.65 |             1.56 / 6.79 |            11.53 / 41.44 |
| Sphaira 3D          | Quasi-Sphere         |             5.45 / 5.93 |           12.94 / 12.37 |            36.28 / 31.90 |
| Sphaira 4D          | Hexagram Orb (4D)    |             5.50 / 5.43 |             8.94 / 7.47 |            35.65 / 32.34 |
| Sphere inversion 3D | Octahedral Vault     |             5.48 / 5.50 |           10.62 / 11.11 |            38.08 / 23.94 |
| Sphere inversion 4D | 600-Cell Vault       |           11.35 / 11.73 |           25.00 / 25.34 |          109.94 / 103.44 |

Moving 4D formula previews cap the coating grid at 96³. A parked frame
uses 160³ on hardware. Block skipping preserved all seeds in the 32³ CPU
and GPU fixtures. Its timing varies by subject and grid size, with a large
gain for the settled Menger carves.
Repeat with `node scripts/glass-engine.probe.mjs --only=fill --sizes=72,96,160`.

`npm run bench:gpu -- --glass-only` passed on the RX 7900 XTX and SwiftShader
with one row for each of the nine formula cores. CPU and GPU agreed on
seed occupancy at all sites. The largest mean normalized cost error across
rows was 0.00000435 against a 0.0001 limit. Skipped and exhaustive fills
matched within each device. The existing point and Sealed agreement rows also passed.

### Formula shimmer

The original direct slice fill on the RX 7900 XTX, 800 × 660, used the
same three 0.002-radian steps and 24 samples
per step as the point-backed test. Values are 4D-turn shimmer divided by
camera-only shimmer. The moving run uses the 96³ coating grid at the
same measurement raster.

| Scene                | Settled Clear | Settled Sealed | Moving Clear | Moving Sealed |
| -------------------- | ------------: | -------------: | -----------: | ------------: |
| Mandelbox Brick      |          2.77 |           1.25 |         2.95 |          1.34 |
| Mandelbox Column     |          2.23 |           1.16 |         2.35 |          1.31 |
| Brick Rosette        |          2.14 |           1.18 |         2.43 |          1.26 |
| Hybrid Shells        |          2.38 |           1.86 |         2.45 |          1.98 |
| Turned Shells        |          2.24 |           1.82 |         2.47 |          2.13 |
| Twisted Hyper-Menger |          0.81 |           0.88 |         0.87 |          0.82 |
| Hexagram Orb (4D)    |          0.66 |           1.02 |         1.43 |          0.82 |

The five escape presets exceeded the 1.10 limit, as did moving Clear on
Hexagram Orb. A five-query wider seed band in the W direction reduced
some ratios and left Mandelbox Brick Clear at 2.19. With the single-slice
seed band, maximum Thickness and Smoothness gave 3.00 on the same row.

### Stabilizing 4D turns

On the escape chains a tiny turn changed the input to every orbit on
the coating grid. The new fill evaluates the same intrinsic lattice sites
as the object turns. Their pitch is `2.4 × radius / (N − 7)`, close to
one default coating cell and independent of the rotor and slice. Each
site offers its native formula cost plus the existing point cost to its
eight nearest projected cells. The signed distance `dw` from the current
slice, in cells, contributes `dw² / (1 − (dw/5)²)`. This exceeds the
representable cost before the site leaves the five-cell band in either
direction. The Sealed inclusion still marches the original formula at
the exact world slice, and color comes from the live Surface attribute.

The last row of the rotor gives the slice normal. Its largest absolute
component is at least ½. Scanning columns along that axis bounds the
length of every scan and avoids allocating a 4D volume. The GPU trims
the covering cube to the escape ball and visits the band in each column.
The CPU agreement check also walks all four axes exhaustively at 32⁴.
On the RX 7900 XTX, all 2,800 occupied sites in the Mandelbox Brick
fixture agreed and the mean normalized cost error was 1.06 × 10⁻⁷.
The whole-picture check also scans along X with a nonzero slice of 0.2.
Across 2,172 sites near that skin the largest CPU/GPU difference was
0.002 cells. Three capture bands reproduced the whole picture exactly.

The largest remaining changes on Mandelbox Brick were in the side
faces seen through repeated bends. Clear still measured 1.30× moving
and 1.36× settled in a four-cell band trial. Starting at the second
interface, each ray samples the normal within a cube centered on its hit.
The cube spans ¾ cell on escape chains and 3/16 cell on the 4D
sphairahedron in Clear and Colored. The wider footprint softened the
Orb's close-up too much. Even 3/16 cell took its settled Sealed ratio
to 1.118, so that look retains the direct normal on this family.
Both use the existing deterministic pixel and sample seed. The first
normal, intersection positions and sharp core use their original queries.
The tradeoff is softer secondary reflections and some grain at low sample
counts. The 3D formulas, Menger carves, Vaults and point skins use the
direct normal throughout.

On December 20, 2026 the quiet RX 7900 XTX ran Chrome 159 at 800 × 660.
Each number divides the 4D turn score by its camera-only control, both
using the same seed, three 0.002-radian steps and 24 samples per step.
Moving uses 96³, settled 160³.

| Scene                | Settled Clear | Settled Sealed | Moving Clear | Moving Sealed |
| -------------------- | ------------: | -------------: | -----------: | ------------: |
| Mandelbox Brick      |        1.0680 |         0.9972 |       1.0338 |        0.9699 |
| Mandelbox Column     |        0.9189 |         0.9139 |       0.9398 |        0.9156 |
| Brick Rosette        |        0.8581 |         0.8963 |       0.8969 |        0.8910 |
| Hybrid Shells        |        0.9286 |         0.9077 |       0.8892 |        0.8709 |
| Turned Shells        |        1.0359 |         1.0420 |       0.9365 |        0.9677 |
| Twisted Hyper-Menger |        0.8101 |         0.8839 |       0.8714 |        0.8215 |
| Hexagram Orb (4D)    |        0.8517 |         1.0159 |       1.0225 |        0.8223 |

The shape check compared the CPU Clear fields at the five escape
presets' opening poses, with and without the lattice on the same
`glassFormulaSeeds` oracle. At 160³, among sites within one cell of the
old interface, the median absolute field change was 0.18–0.32 cells
and the 95th percentile was 0.86–1.09 cells. The inside volumes
(`glassVolume` alpha below zero) overlapped by 89–97% intersection over
union. The two thin Shells were most sensitive. At 96³, moving the
world slice by 0.1 of the ball radius changed every new field, with
58–86% overlap against its own opening pose.

The same card measured these median warm fill times (ms, three trials)
on December 20 before the change and December 21 after it. Both runs
reported a quiet baseline. The first number in each pair uses production
skipping. The second covers the full grid of blocks. On the new escape
path, both scan the slice band and include the atomic grid clear. Skipping
trims the cube of columns enclosing the ball. The two other fills use
the original block test and show the timing variability between runs.

| Scene                |    96³ before |     96³ after |   160³ before |      160³ after |
| -------------------- | ------------: | ------------: | ------------: | --------------: |
| Mandelbox Brick      | 10.92 / 10.46 | 20.95 / 33.41 | 19.17 / 37.36 |  91.48 / 145.79 |
| Mandelbox Column     |   8.41 / 5.96 | 22.63 / 26.28 | 31.84 / 27.49 |  93.73 / 103.36 |
| Brick Rosette        |  11.07 / 5.11 | 22.57 / 37.67 | 20.37 / 38.79 | 132.99 / 176.44 |
| Hybrid Shells        |  12.80 / 6.95 | 29.94 / 40.08 | 31.92 / 21.39 | 114.39 / 163.59 |
| Turned Shells        |   9.57 / 7.89 | 34.73 / 36.31 | 25.82 / 26.84 | 103.73 / 165.62 |
| Twisted Hyper-Menger |   2.02 / 1.63 |  10.06 / 6.80 |  10.43 / 7.12 |     9.36 / 9.69 |
| Hexagram Orb (4D)    |  10.73 / 4.38 | 10.98 / 12.19 |  13.04 / 9.05 |   32.73 / 45.25 |

Reproduce on a quiet hardware adapter with the X display set up as in
`AGENTS.md`.

```bash
glass_scenes=mandelboxBrick,mandelboxColumn,brickRosette,hybridChainShells,turnedShells,mengerCarve4,sphairaOrb4
node scripts/glass-engine.probe.mjs --only=shimmer --scenes="$glass_scenes" --looks=clear,sealed
node scripts/glass-engine.probe.mjs --only=shimmer --scenes="$glass_scenes" --looks=clear,sealed --moving=96
node scripts/glass-engine.probe.mjs --only=fill --scenes="$glass_scenes" --sizes=96,160
```

### Exact sphere inversion

At 960 × 540 and one antialias sample, the Glass Pearls and Glass Cross
Pearls (4D) frames matched the original Surface transport screenshots
pixel for pixel. Their share links reproduced those frames and the three-band
PNG matched the single-band PNG in both dimensions. The 4D gate also scrubbed
the live slice and checked the visible zero-thickness restriction.

**Placed lights stay out of it.** They enter a Surface picture where a hit is
shaded, and exact glass bends the ray there instead, so the shader builder
refuses the two together. The app used to ask for both when a scene with
placed lights opened in Glass: the build failed, Glass closed with "Glass
needs WebGPU", its button locked, and the failure moved Surface to WebGL for
the rest of the visit, in 3D and 4D. `sessionLight`
(`src/app/surface-optics-backend.ts`) now gives a glass session the plain
light the document keeps beside them. The document keeps its placed lights.

## Point-backed Sealed

The coating defaults to 9% of the fitted radius. The same seeded chaos game
also fills a finer lattice. Each site keeps the strongest of the eight-corner
point offers. The offer falls with squared distance to the site and to the
4D slice. Four-bit values are packed eight to a word, and the GPU replaces
only the winning nibble with compare-and-exchange. Trilinear sampling and a
refined threshold crossing give the core a continuous surface between sites.

An inside ray uses the coarse distances to skip empty space and the coverage
lattice to find the first core hit before the next glass interface. Its matte
color, shadow and corner darkening sample the coarse field before blurring.
The same Beer absorption applies along the ray through the clear coating.

While moving, hardware uses a whole-object lattice up to 384³. A settled
picture uses 576³ on hardware and 160³ in software. Close-ups choose the
focus depth from the visible points in a deterministic 65,536-point sample.
The finer lattice is centered there, and blends into a second, whole-object
lattice at its edge so refracted rays can still see the rest of the fractal.
The largest pair on hardware is 576³ plus 384³ sites, or about 118 MiB packed.
The close-up gets up to 268 million deposits from the same orbit. The focus
box stops shrinking once the camera's target-plane magnification reaches 8×
relative to the fitted extent. The panel reports when the view goes past it.
Sealed continues a close dolly with the lens while keeping the eye back
from the coating. The target-plane magnification stays continuous.

On the RX 7900 XTX, the 800×660 shimmer probe measured three 0.002-radian
steps at 24 samples per step, with the same seed. The moving-quality row
uses the live view's 384³ coverage grid and point budget.

| Scene and quality                | 4D turn | Camera only | Ratio |
| -------------------------------- | ------- | ----------- | ----- |
| Hyper-Menger Sponge, settled     | 1.90    | 2.03        | 0.93  |
| Hyper-Menger Sponge, moving grid | 1.89    | 1.80        | 1.05  |
| Tesseract Dust, settled          | 1.77    | 3.02        | 0.59  |

The built app rendered all 54 map-based presets in Sealed. At 960 × 540
the close-ups settled in 1.35 s at 7.57× on Menger Sponge and 0.99 s at
7.53× on Hyper-Menger Sponge. The gate checked the notice past 8× in both
dimensions. Separate images at 8× the opening lens magnification showed
the smaller Menger holes and fine grain in the 4D point coverage.

The fixed benchmark compares packed coverage from a shared 4D point list,
then compares the first inclusion hit and matte color for rays through both
grid layers. The whole-chain rows add Menger Sponge and Tesseract Dust in
Sealed and check the same CPU picture and band seams as Clear and Colored.

On December 18, 2026 both benchmark runs passed. Each device agreed on all
24 hits and 17 misses. Across 574 occupied words, 10 sites differed by one
coverage level. The largest hit difference was 0.000070 fine cells. The
largest Sealed whole-picture mean difference was 0.097 of 255 on the
RX 7900 XTX and 0.113 on SwiftShader. The three capture bands matched pixel
for pixel. The benchmark took 11 s on the card and 73 s on local SwiftShader.

## Scene color

Each Glass scene shows one color source, and the legend draws that same
source. `src/app/glass-color.ts` is the one definition: the picture's
palette and the legend both read it.

**Map scenes** get their own Scene color section in Glass. By Transform
stays the default and uses each map's Color Index, as before. By Height and
By Radius are the Points and Solid ramps. They share the ramp palette, the
custom gradient and Color Contrast with Points and Solid. Palette (orbit
trap), Orbit rings and Orbit sheets are Surface's orbit sources, below; they
share Surface's palette, and the trap shares its Color speed. The choice is
stored as `glass.colorSource`, under Surface's names for the orbit sources,
and written only when it is not By Transform, so old links and scene files
keep their map colors. Glass does not reuse Points' own color source, because
every old link that used a ramp in Points would then change color in Glass.

The ramps use Points' definitions, measured once per edit on the same fixed
65,536-point cloud that sizes the glass. Height runs along Y from the lowest
point to the highest. Radius is the distance from the origin in 3D and from
the center of the 4D bounding box in 4D. Both are taken in the object's own
frame, before the rotor, so a 4D turn does not recolor the glass. A point's
label is its entry in the 256-entry ramp table, carried in the same 10-bit
label as a map number, so the passes and the blur are unchanged. The ramp's
center, offset and scale are appended to the uniform after the Sealed words.

**Orbit sources on map scenes.** Surface colors a point on the surface by
walking it back through the maps until the pieces are tiny. The trap blends
the Color Index of each map met on the way, each step back weighted by Color
speed. Rings take the walk's closest approach to the center of Surface's
bound, and sheets its closest approach to the plane y = 0, both in units of
the bound's radius. A point the chaos game plots has that walk behind it: its
own recent orbit, newest step first. So Glass keeps, on each GPU thread, a
window of the last steps: for each, the distance and |y| of the orbit point
the step started from and its map's Color Index. A plotted point's color is
read off that window. The CPU reference is `glassOrbitCoordinates` over the
chaos game's recorded orbit (`runChaosGame`'s optional orbit buffer, and its
4D twin's, which records w too).

The window's length, center and radius are Surface's own, from its
bounds-only build (`glassOrbitFrame`): Surface's descent depth, capped at 32
steps, and its bound, which is the fitted ball or the origin ball in 3D and
the origin ball in 4D. A scene Surface refuses, such as Barnsley's flat map,
uses the glass's own ball and 16 steps. Measured by
`scripts/glass-orbit-window.harness.ts` against Surface's CPU walk at 1,000
cloud points per preset (mean difference on a 0 to 1 scale; Surface's depth
in brackets):

| Preset, source       | 4 steps | 8 steps | 16 steps | 32 steps | Glass's ball, 16 | Shipped     |
| -------------------- | ------- | ------- | -------- | -------- | ---------------- | ----------- |
| Sierpinski, rings    | 0.0760  | 0.0296  | 0.0054   | 0.0277   | 0.1516           | 0.0000 (14) |
| Menger, rings        | 0.0608  | 0.0077  | 0.0326   | 0.0605   | 0.0344           | 0.0000 (9)  |
| Menger, sheets       | 0.0534  | 0.0061  | 0.0272   | 0.0531   | 0.0277           | 0.0000 (9)  |
| Pentatope, rings     | 0.0322  | 0.0105  | 0.0018   | 0.0086   | 0.1907           | 0.0000 (14) |
| Tesseract, rings     | 0.0619  | 0.0064  | 0.0405   | 0.0743   | 0.0424           | 0.0000 (9)  |
| Hyper-Menger, sheets | 0.0487  | 0.0055  | 0.0250   | 0.0484   | 0.0254           | 0.0000 (9)  |

At Surface's depth and bound the difference is float rounding (at most
3·10⁻⁵ on all ten rows the sheet prints). A shorter window misses the levels
Surface reaches, a longer one adds orbit points Surface never visits, and
Glass's own ball moves the rings' center by enough to cost up to 0.19. The
trap uses the same window and weights; Surface's CPU record has no trap
value to compare, so the GPU agreement check below pins it instead.

A thread's window lives in its private memory and is not carried between
batches. So when an orbit source is selected, every later skin batch first
runs the window's length again before it plots; the Sealed core's batches
carry no colors and skip it. Escapes and chaos-row restarts are not special
cases: on both CPU and GPU the window is simply the last steps the orbit
took.

Point for point the colors are Surface's, but the picture is not. Surface
colors the exact surface, and a point exactly on the Menger's top face stays
on it all the way back, so its sheets value stays high. Glass's skin blends
the colors of every point within its smoothing distance, and a point a
hundredth of the radius under a face walks inward within a few steps back.
Orbit colors change at every scale, so the blend is mottled and lower: by
Orbit rings, Menger's faces read blue in Glass where Surface's read green,
and by Orbit sheets Glass loses Surface's green top face. Height and Radius
vary smoothly, so the same blend changes them little.

In the built app on the RX 7900 XTX, at 480 by 320: on a Sealed Menger the
orbit trap changed 31% of pixels against By Transform, Color speed 90% a
further 29%, Orbit rings 30% and an Ember palette 31%, and Glass's Palette
select changed Surface's to Ember too. Swirl, which Surface refuses, changed
22% by the trap. Tesseract Dust by Orbit rings changed 20%, and its Sealed
link reloaded with Orbit rings selected and 1.0% of pixels different.
Menger's skin took 45 to 47 ms to build with an orbit source against 30 ms
By Transform: the extra is the window being refilled each batch.

**Formula scenes** show Surface's Scene color section, because they read
Surface's color source and tables. By Transform, the orbit-trap palette,
Height, Radius, orbit rings and orbit sheets come from the same hit
information Surface uses, and every formula family fills all of them. Shape
trap is evaluated only by the escape-time chains and Mandelbulbs. Elsewhere
Glass shows By Transform and disables that option. Color Speed is hidden in
Glass: Surface applies it only in the map-descent hit information, which no
Glass formula family uses, so it would change nothing.

**Looks.** Colored tints the coating with the source and Sealed colors the
matte core with it. Clear has no color, so the controls stay visible but
disabled, with the reason beside them. The ten exact sphere-inversion
presets are always Clear. Surface's Scene color section stays visible for
them, disabled, and says Surface still uses those colors. Their legend is
hidden even when an older document asks for Colored.

**Legend.** Hidden in Clear, in Colored at zero Color strength, and for
exact glass. Otherwise it shows the map colors for By Transform on map
scenes; the single forward color for the escape-time chains, Mandelbulbs
and Menger carves; one swatch per face for sphairahedra; the seed and then
each generation for the Vaults; a Height bar (low to high) or a Radius bar
(center to edge); and Surface's palette bar for the orbit sources.

**Checks.** `npm run bench:gpu -- --glass-only` labels 1,024 fixed points
with no ramp, with Height, with a 3D radius and with an off-center 4D
radius, and compares the GPU labels with `glassRampLabel`. For the orbit
sources it runs 64 fixed orbit tracks of 48 steps, half in 3D and half in
4D, through the GPU window, for each source at 9 steps with Color speed 0.5
and at 32 steps with Color speed 1, and compares every label after the
window fills with `glassOrbitCoordinates`.

Whole-chain rows grow the skin from unrelated points on each side: Swirl by
Height, Tesseract Dust by Radius, Menger by Orbit rings and Tesseract Dust by
Palette, each at its shipped window, and Menger and Tesseract Dust by Orbit
rings over a single step. Neighbouring points get alike colors, so the two
skins must agree in color as well as in shape. The color is the mean channel
difference, from 0 to 1, over cells within one cell of the skin. Two
unrelated clouds differ in color by the source's own grain, ten times more
for rings than for a ramp, so the check divides the GPU's difference by the
CPU reference's difference from itself with a second seed. The single-step
rows are there because a long window hides which orbit point a step
records. Measured on December 21, 2026:

| Largest difference                       | RX 7900 XTX | SwiftShader | Limit |
| ---------------------------------------- | ----------- | ----------- | ----- |
| Ramp label, in table entries             | 0           | 0           | 1     |
| Orbit label, in table entries            | 1           | 1           | 1     |
| Color near the skin, Swirl by Height     | 1.08        | 0.97        | 1.25  |
| Color near the skin, Tesseract by Radius | 1.01        | 0.99        | 1.25  |
| Color near the skin, Menger by rings     | 1.01        | 0.99        | 1.25  |
| Color near the skin, Tesseract by trap   | 1.02        | 1.03        | 1.25  |
| Color near the skin, rings over one step | 0.99        | 1.00        | 1.25  |

The color rows are ratios to the reference's own seed-to-seed difference,
which is 0.0036 for Swirl by Height, 0.0100 for Tesseract by Radius, 0.087
for Menger by rings and 0.013 for Tesseract by trap. The limit is 1 plus
three times the worst excess. Deliberate errors failed: a ramp read from
swapped X and Y (0.317 when this was an absolute difference), a trap that
ignored Color speed and rings at twice the distance (orbit labels 129 and
128 entries off), and a window that recorded the point a step lands on
instead of the one it starts from (22 on the single-step rows; 1.19 on
Menger's 9-step row, which alone would have passed). The orbit rows add
about 15 s to the SwiftShader run.

In the built app on the RX 7900 XTX, By Height changed 21% of Swirl's
pixels, a Sunset ramp a further 23%, and By Radius 25% of Tesseract Dust's.
A Sealed Tesseract Dust link reloaded with Radius selected and 0.5% of
pixels different. The orbit-trap palette changed 11% of Mandelbox. The
legends of Quasi-Sphere and 600-Cell Vault matched Surface's in Colored and
Sealed, and Glass Pearls showed none. Against a build of the previous main
branch, untouched formula scenes and an old Colored link were pixel-
identical. Untouched map scenes differed by as much as two runs of the same
build do (6–26%), because a preset frames itself from a live random cloud.

## The light

Rays march the distance field and refine the hit on a smooth cubic read of
the texture, which also gives the normal. The first two hits follow both the
reflected and the refracted ray. After that one is picked at random by its
Fresnel weight. The index is 1.45. Clear absorbs red most, hence its faint
blue. Colored absorbs by the local map color.

The floor is a checkerboard just below the object. A light map, traced from
the floor towards the light through the glass, gives it tinted shadows.
`GLASS_STUDIO` holds the approved floor. Its glow of 1.4 is part of the look:
without it the white tiles turn gray and the glass loses its contrast.

Studio is the default. **This scene’s own** surroundings draw the scene's one
floor instead, the floor Solid and Surface show (`state-floor.ts`'s `SceneFloor`,
read from Surface's block as before), with its pattern, tile size, floor
light, Penrose details and Backdrop tint. The Floor section after Glass's own
edits it; with the studio it stays visible and disabled beside the reason.
The look is not part of either choice, so switching to Sealed keeps both the
surroundings and the floor. The floor sits 1.02 times the fitted extent below
its center and tiles in fractions of that extent, as Solid and Surface do with
their own balls.

**The scene's own light and fog.** With its own surroundings a scene is also
lit and fogged by Surface's settings, with Surface's arithmetic
(`glassLighting`, `glassRear` and `glassFogged`; `glass-room.ts` reads them
from the document). The studio's fixed light is that same formula at Surface's
defaults, 135° around and 50° high with 25% ambient and 35% environment, under
the studio's sky. So a scene whose light nobody touched keeps it, and only
takes the hue of its own backdrop, as it does in Surface. Light, ambient and
environment fall on the floor, in the shadows and on Sealed's inside. Clear
and Colored glass has no shade of its own and shows them where it bends or
mirrors the floor. Fog lies on the floor and over the glass; the studio keeps
its own haze on the floor and none on the glass. None of these settings
changes a studio picture: eight scenes in the three looks were the same before
and after, with at most one pixel of a picture off by one step of 255.

A low light throws the shadow far. Below 25° the light map turns toward the
light and is drawn out, so that the whole shadow stays on it.

**Depth of Field** is a lens and works in both surroundings. Rays start on a
disc and meet on the plane that is sharp, so what is seen in and through the
glass blurs by its own way to the eye. `glassLens` gives it Real light's
default blur, 1.2% of the picture's height for what is infinitely far off, and
closes it for a place beside the camera. The samples of a pixel cover the disc
by a low-discrepancy sequence, from another start in every pixel. The lens
adds no visible grain of its own. Mean grain over the middle of an 800 × 560
picture, of 255, against 1,024 samples, with the time on the RX 7900 XTX:

| Samples | Menger, Clear | with the lens | Tesseract, Sealed | with the lens |
| ------- | ------------- | ------------- | ----------------- | ------------- |
| 1       | 24.9          | 28.5          | 22.2              | 31.7          |
| 16      | 5.5, 77 ms    | 5.4           | 5.3, 163 ms       | 6.0           |
| 64      | 2.7, 237 ms   | 2.6           | 2.6, 539 ms       | 2.7           |
| 256     | 1.2, 916 ms   | 1.2           | 1.2, 2.1 s        | 1.2           |

One sample of plain glass is grainy as it is, so a moving picture keeps the
lens and shows where the focus goes.

**What a click makes sharp.** The trace kernel itself says which place a pixel
shows: asked for the frame number `GLASS_PLACE`, it follows one ray through the
middle of the pixel, without the lens, and writes the place of the first hit
instead of its light (`placeMet`; `glassPlace` is the reference). So a pick
finds the glass, what the glass holds when the camera is inside it, or the
floor, with the skin and the picture's own camera, and nothing for the sky. The
picture in progress stops for it and starts again.

**Samples.** One a frame while something moves. A finished picture has 64
unless the scene asks for 16, 32, 128 or 256 (`glass.samples`, the panel's
**Refinement**), and Save PNG has the same number. Twice the samples take twice
the time and leave 0.7 of the grain, as the table shows. It is a field of its own
beside Surface's Antialiasing: a sample here is a path through the glass, and a
scene saved with one or two for its edges would get very grainy glass. The
picture is shown on its way at 8, 32 and 128 samples. A higher number goes on
from the samples there are, which gives the same picture to the bit as asking
for it at once.

**Submissions.** Every pass is its own submission. A picture is cut into
strips of whole workgroups. Small strips cost a fast card twice the time and
large ones could hang a slow one, so after the first the strips follow the
speed the card just showed, aiming at 50 ms. A limit of 2^21 pixels applies
last, because an easy view says nothing about the next one. Full HD at 64
samples went from 1.10 s to 0.47 s on Menger Sponge with this. Formula-backed
Sealed caps submissions at 16,384 pixels and splits wide strips into columns.

## Speed

RX 7900 XTX, Chrome, 1920×1080, quiet machine, times in milliseconds. Each is
the median, and includes the copy back to the page, about 10 ms. A moving
frame turns the camera in 3D, and the object in 4D, which grows a new skin
every frame.

| Scene                      | New skin | Moving frame | Worst | Finished picture |
| -------------------------- | -------- | ------------ | ----- | ---------------- |
| Twisted Tetrahedron, Clear | 10       | 22           | 29    | 324              |
| Menger Sponge, Colored     | 10       | 24           | 32    | 465              |
| Swirl, Colored             | 15       | 22           | 26    | 357              |
| Tesseract Dust, Colored    | 11       | 40           | 47    | 471              |
| Hyper-Menger Sponge, Clear | 11       | 40           | 46    | 506              |
| Hopf Bloom, Colored        | 21       | 47           | 53    | 382              |

**A 4D turn at full HD runs at 21 to 25 frames a second, below 60.** A live
view needs a smaller picture while it moves, or a way to show it without the
copy. The prototype grew a skin in 3.6–3.8 ms and turned in 4D at 13–16 ms,
without the copy.

The points are not the main reason for that gap. The same skins grown from
32,768 points, next to none:

| Scene               | All points | 32,768 points |
| ------------------- | ---------- | ------------- |
| Menger Sponge       | 10.3       | 4.6           |
| Hopf Bloom          | 20.9       | 8.0           |
| Tesseract Dust      | 10.9       | 9.5           |
| Hyper-Menger Sponge | 8.8        | 9.5           |

So curved maps cost real time, and plain 4D maps do not. The remainder is the
grid passes and the waits for the card, and has not been taken apart further.

The first picture of a session also compiles the kernels: up to 1.2 s, under
0.1 s once the browser has them cached.

### Firefox queue waits

Rounded Glass uses the shared `gpuDone` helper for dispatch fences, readback
and the device job's final drain. The dispatch sizes and deferred teardown
remain owned by the Glass engine.

MEASURED in Firefox 159.0 on the RX 7900 XTX, median of three paired runs at
800 × 500 with the rounded Clear look. Settled time starts at mode entry.
Moving time starts at the first pointer motion and ends when the next
one-sample preview appears.

| Scene           | Settled, before → after | First moving preview, before → after |
| --------------- | ----------------------: | -----------------------------------: |
| Sierpinski (3D) |          2,044 → 409 ms |                          124 → 20 ms |
| Pentatope (4D)  |          2,147 → 582 ms |                          142 → 18 ms |

## Checks

`npm run bench:gpu -- --glass-only` compares WGSL and reference. The full
sweep runs it too, in shard 1. It takes the stages one by one on fixed input:
the offers, the passes, the blur, two bends of 64 rays, and 64 spots of floor
light. Then it runs the whole chain in two 3D scenes and two 4D ones with
independent random points, compares the pictures, and checks that a picture
made in bands has no seams. Two more chains color the skin by a ramp (see
Scene color). Two stand outdoors (`glassOutdoors`), Colored in 3D and Sealed
in 4D: a low light, a backdrop that colors it, tinted fog and a wide lens.
Their worst block may differ by 8 instead of 18. The right picture differs by
4 to 5, and one without the lens, the fog, its tint, the light's hue or with
the light 10° off by 9 to 63.

In every scene of another shape it also asks for the places of some 74 clicks,
most of them in the middle, and at least five on the glass, on the floor and in
the sky. And it stops one picture in 3D and 4D at 16 samples, goes on to 40, and
compares every byte with the one that had 40 at once.

| Largest difference             | RX 7900 XTX | SwiftShader | Limit |
| ------------------------------ | ----------- | ----------- | ----- |
| Offer, in steps of its integer | 1           | 1           | 1     |
| Blurred distance, in cells     | 0.0059      | 0.0025      | 0.02  |
| Place of a hit                 | 0.011       | 0.0036      | 0.06  |
| Direction after a bend, 90%    | 0.0027      | 0.0005      | 0.02  |
| Direction after a bend, worst  | 0.044       | 0.0026      | 0.4   |
| Floor light                    | 0.0025      | 0.0003      | 0.03  |
| Place of a click, in cells     | 0.013       | 0.0000      | 0.06  |
| Picture mean, of 255           | 0.61        | 0.46        | 0.9   |
| Picture, worst block, of 255   | 7.5         | 6.3         | 18    |

The two picture rows are the worst of four random seeds. Near the angle where
glass turns into a mirror, the card's coarse texture weights are magnified,
so the worst ray has a wider limit than the rest.

Eight deliberate errors were each caught: the cost weight, the cut-off at the
extent, the reach of the passes, the blur's width, the glass index, the split
of the light, the floor's brightness, and the 4D slice distance.

**What it costs CI.** The check has no job of its own, which would add a runner
and its setup: the sweep's first shard runs it, beside the other checks that
belong to no scenario. On the development machine it took 35 s on SwiftShader and
8 s on the card on December 17, 2026. With the rows added since, it took 139 s
and 44 s on December 25. The first shard took 22 minutes that day, against 24
for the longest, so what is added here from now on makes the sweep longer.

`node scripts/glass-engine.probe.mjs` draws the ten reference scenes in all
three looks to `scripts/out/glass-engine/` and prints the shimmer and speed tables.
Use `--only=sheet --looks=sealed --scenes=menger,hyperMenger --zoom=8` for lens close-ups.
It is an instrument, not a gate. On 2026-12-17 the sheet matched the approved
pictures, with one deliberate difference: Swirl's tail is whole, where the
approved picture had it cut off by the older program's clipping.

## Preset review and Surface retirement

The December 18, 2026 review used twelve 960 × 640 production frames on
the RX 7900 XTX, with two candidate subjects per look and dimension. The
owner selected Colored Swirl and Sealed Glass Menger. Swirl uses the
standard preset fit. Glass Menger retains its reviewed camera. The existing
Glass Hyper-Menger uses the default Clear coating at its saved 4D pose.
Both Pearls presets retain exact transport and their authored room.

The two exact Pearls frames were pixel-identical to a fresh build of the
pre-removal main branch at 960 × 540 and one antialias sample on the same
adapter. Each preset's share link and three-band PNG matched its own
single-band reference. The full Surface agreement suite passed with 167
estimator rows and four exact transport rows on the quiet RX 7900 XTX.
The built app also loaded the old scene-level and per-map glass links
in Points and copied their original transforms.

The production entry chunk fell from 2,824.40 to 2,587.21 kB (−8.4%),
or 817.76 to 747.97 kB gzip. The Surface leg worker fell from 907.34 to
756.58 kB. The PWA precache shrank from 5,370.72 to 4,988.84 KiB.

## Live app

The December 18, 2026 built-app sweep rendered all 94 presets on the
RX 7900 XTX. It covered 54 point scenes, 30 formula scenes and 10 exact
sphere-inversion scenes. The first 93 settled at 240 × 135. The
120-generator Inversion Medallions retry settled in 94.8 s at 120 × 67
using one antialias sample. A separate gate settled all three looks on
11 formula presets, including both Vaults. Both Pearls also saved a
960 × 540 PNG when Save was pressed during startup.

Glass first presents one sample of the latest view. While the view changes,
the moving budget reduces the raster, then the grid and point count. Its
coarsest grid is 72 cells per side. In the engine trials, a 40-cell grid lost
the skin of Julia Set and Hyperfern. One seed gives the same orbit at every
pose. The 4D rotor and world slice change the skin as they move. In 3D, camera,
surroundings and tint strength changes can reuse it.

The display quad stretches the moving raster to fill the canvas. A raster
resize replaces the canvas texture because WebGL fixes its storage dimensions
at allocation. Updating the previous allocation with a smaller image only
rewrites its lower-left corner. The browser gate checks a full-size, half-size,
full-size sequence with distinct colors.

After 160 ms at the same view Glass starts its refinement
(`glass-schedule.ts`). Moving again cancels the obsolete refinement between
submissions. Without Quick previews, which is this browser's own choice as in
Surface, the last picture stays until then. PNG capture
freezes the centered view and uses full-image coordinates across storage-sized
bands. The document omits each default Glass value and the entire block when
all settings are at their defaults.

The December 18, 2026 browser gate passed on the RX 7900 XTX at 480 × 320.
During a 3D Menger orbit, the 360 × 240 previews took 3.8–5.9 ms. During a
Hyper-Menger 4D turn, they took 11.2–13.0 ms including each skin rebuild.
The full-size 64-sample frames took 182 ms and 141 ms, respectively. The gate
also checked the framebuffer at both raster sizes, the saved settings and
keyframe reload, and the 480 × 320 and 960 × 640 PNG exports.
