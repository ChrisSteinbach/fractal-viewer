# Rounded glass

A fractal's points grow a smooth, closed skin, and light bends through it.
Clear is plain glass. Colored tints the glass with the map colors. Sealed
shows a matte, map-colored fractal inside the clear coating. All three work
in 3D and 4D, for any scene whose points spread out.

The Glass mode uses the WebGPU engine in the app. The 54 map-based presets
include the 15 explorer attractors Surface refuses. The remaining 40 get a
reason at the mode button.
The studio room and the scene's own surroundings are selectable. The older
Surface transmission controls keep serving their existing materials.

| File                                | What it holds                                       |
| ----------------------------------- | --------------------------------------------------- |
| `src/fractal/glass.ts`              | Reference for the skin: size, offers, passes, blur  |
| `src/fractal/glass-core.ts`         | Sealed coverage, focus, crossing and matte shading  |
| `src/fractal/glass-optics.ts`       | Reference for the light: crossing, bending, floor   |
| `src/fractal/glass-gpu.ts`          | The same in WGSL, and the uniform they share        |
| `src/app/glass-view.ts`             | Document inputs, the fit cache and moving quality   |
| `src/app/glass-compute.ts`          | The device, the passes, pacing, teardown            |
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

## Sealed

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

One sample a frame while something moves, 64 for a finished picture.

**Submissions.** Every pass is its own submission. A picture is cut into
strips of whole workgroups. Small strips cost a fast card twice the time and
large ones could hang a slow one, so after the first the strips follow the
speed the card just showed, aiming at 50 ms. A limit of 2^21 pixels applies
last, because an easy view says nothing about the next one. Full HD at 64
samples went from 1.10 s to 0.47 s on Menger Sponge with this.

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

## Checks

`npm run bench:gpu -- --glass-only` compares WGSL and reference. The full
sweep runs it too, in shard 1. It takes the stages one by one on fixed input:
the offers, the passes, the blur, two bends of 64 rays, and 64 spots of floor
light. Then it runs the whole chain in two 3D scenes and two 4D ones with
independent random points, compares the pictures, and checks that a picture
made in bands has no seams.

| Largest difference             | RX 7900 XTX | SwiftShader | Limit |
| ------------------------------ | ----------- | ----------- | ----- |
| Offer, in steps of its integer | 1           | 1           | 1     |
| Blurred distance, in cells     | 0.0059      | 0.0025      | 0.02  |
| Place of a hit                 | 0.011       | 0.0036      | 0.06  |
| Direction after a bend, 90%    | 0.0027      | 0.0005      | 0.02  |
| Direction after a bend, worst  | 0.044       | 0.0026      | 0.4   |
| Floor light                    | 0.0025      | 0.0003      | 0.03  |
| Picture mean, of 255           | 0.61        | 0.46        | 0.9   |
| Picture, worst block, of 255   | 7.5         | 6.3         | 18    |

The two picture rows are the worst of four random seeds. Near the angle where
glass turns into a mirror, the card's coarse texture weights are magnified,
so the worst ray has a wider limit than the rest.

Eight deliberate errors were each caught: the cost weight, the cut-off at the
extent, the reach of the passes, the blur's width, the glass index, the split
of the light, the floor's brightness, and the 4D slice distance.

**What it costs CI.** The engine check took 68 s on SwiftShader in the
December 17, 2026 PR sweep's first shard. On the development machine the
same check took 35 s on SwiftShader and 8 s on the card. It has no job of its own, which would add a runner and its setup.
Shard 1 took 8 minutes on the nightly of 2026-12-17, against 23 for the
longest shard, so the sweep does not get longer.

`node scripts/glass-engine.probe.mjs` draws the ten reference scenes in all
three looks to `scripts/out/glass-engine/` and prints the shimmer and speed tables.
Use `--only=sheet --looks=sealed --scenes=menger,hyperMenger --zoom=8` for lens close-ups.
It is an instrument, not a gate. On 2026-12-17 the sheet matched the approved
pictures, with one deliberate difference: Swirl's tail is whole, where the
approved picture had it cut off by the older program's clipping.

## Live app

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

After 160 ms at the same view Glass starts its 64-sample refinement. Moving
again cancels the obsolete refinement between submissions. PNG capture
freezes the centered view and uses full-image coordinates across storage-sized
bands. The document omits each default Glass value and the entire block when
all settings are at their defaults.

The December 18, 2026 browser gate passed on the RX 7900 XTX at 480 × 320.
During a 3D Menger orbit, the 360 × 240 previews took 3.8–5.9 ms. During a
Hyper-Menger 4D turn, they took 11.2–13.0 ms including each skin rebuild.
The full-size 64-sample frames took 182 ms and 141 ms, respectively. The gate
also checked the framebuffer at both raster sizes, the saved settings and
keyframe reload, and the 480 × 320 and 960 × 640 PNG exports.
