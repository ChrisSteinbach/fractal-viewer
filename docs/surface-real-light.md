# Real light

Surface's **Real light** switch lights the picture the way a photograph is lit: a
sun and a sky, or the scene's own lamps, and the light that goes on from wall to
wall. 3D and 4D, WebGPU only. It stays on while the view moves, in recorded clips
and on the Timeline. Those pictures cannot spend a second on their light, so they
read it from cells of space that keep it ("Moving pictures" below).

| Part                                                   | Where                                                           |
| ------------------------------------------------------ | --------------------------------------------------------------- |
| The recipe: every constant, the sun, sky and exposure  | `src/surface/real-light.ts`                                     |
| The shaders and their packers                          | `src/surface/real-light-gpu.ts` and `-gpu-*.ts`                 |
| The plain CPU version they are held to                 | `src/surface/real-light-reference.ts`                           |
| Cells that keep their light, and their CPU version     | `real-light-cells.ts`, `real-light-cells-reference.ts` there    |
| Mist, and its CPU version                              | `real-light-mist.ts`, `real-light-mist-reference.ts` there      |
| Focus blur, and its CPU version                        | `real-light-lens.ts`, `real-light-lens-reference.ts` there      |
| What draws a picture: finished, moving, or of a clip   | `src/surface/real-light-compute.ts`                             |
| What a moving picture can afford, and its cells        | `real-light-motion.ts`, `real-light-lit.ts`                     |
| What makes the copy and traces camera rays             | `real-light-copy.ts`, `-levels.ts`, `-rays.ts`, `-floor.ts`     |
| What blurs what is out of focus                        | `real-light-blur.ts`                                            |
| What runs it all in short jobs                         | `real-light-jobs.ts`, `job-pacer.ts`, `gpu-wait.ts`             |
| Distances, colors, normals and floor tiles it asks for | `src/distance/surface-de-gpu.ts`, the `realLight` entry library |
| The switch                                             | `src/app/surface-lighting-controls.ts`, `surface.realLight`     |
| What is sharp, and picking it                          | `surface-focus.ts`, `-controls.ts`, `canvas-pick.ts`            |
| The checks                                             | the last section                                                |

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

## How a finished picture is made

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
   outdoors, 6 between lamps, and twice as often off metal. From the second pass
   on, blocks of 8 x 8 pixels whose light is grainy get up to four times the
   paths. A large picture is saved in bands, and each starts on a block's edge,
   so that it is the same as in one piece.
7. **Develop.** The camera curve of `surface-exposure.ts`, always.

**Escape-time shapes** (Mandelbox, Mandelbulb, the quaternion sets) have
estimates that leap between iteration counts. They get four extra sample points
a cell and a thicker solid limit (0.45 cells against 0.3). They are also cheap
enough to be asked themselves where light sets out: the rays from what the
camera sees, and from the first bounce, go by the exact shape for their first 3
cells. That keeps contact shadows finer than a cell.

**Shapes made of blocks** (the sponges, Jerusalem Cube, Tesseract Dust) have a
search of their own, which measures to boxes (`block-de.ts`). The others put a
ball round every piece. Round a cube it reaches 1.7 times as far as the sides
do, and round a 4D cube twice as far, so a camera ray through an opening keeps
meeting the balls of blocks beside its way. The boxes give the exact distance,
and most pieces are dropped on sight. MEASURED on an RX 7900 XTX at 1280 x 720,
one picture of a moving view: the Menger cathedral 59 ms and 138 before, a
turning 4D room at 0.4 of the size 34 and 92. There rays that had asked often
enough used to stop in the openings and fill them with rubble: 2.8% of the
blocks of 8 x 8 pixels were off by more than 24 levels, and 0.6% are now.
Finished pictures are cleaner too. Where blocks overlap, the search by balls
followed the wrong ones and left smooth sides rough.

**Sector rotations of a box tree.** A signed axis permutation can move
through one recursive transform when the conjugated transform belongs to
the same map set. The test includes each map's root visibility. Applying
the test to the sector step covers all its powers, and every accumulated
rotation preserves the base bounding box. Real light therefore uses the
same box tree in a quarter-turn Menger or Hyper-Menger kaleidoscope.
Other sector rotations keep the ball search.

Two paired gestures on a quiet RX 7900 XTX used the same saved views
and a 1280×720 viewport. The 3D gesture orbits Menger Sponge with four
xz sectors. The 4D gesture turns Hyper-Menger with four xw sectors and
zero slice thickness. The moving renderer chooses its own raster.
Each time is the mean of the two per-run median renderer times.

| Gesture  | Ball search | Box search | Mean preview pixels, before → after |
| -------- | ----------: | ---------: | ----------------------------------: |
| 3D orbit |     50.5 ms |      31 ms |                    43,083 → 660,730 |
| 4D turn  |    239.5 ms |    55.5 ms |                    24,866 → 239,685 |

The 4D median gap between completed previews went from 240 to 148 ms.
The two quarter-turn rows agree with the CPU on the RX 7900 XTX and
SwiftShader, including color attribution. The 13 existing hardware
search rows matched.

For a thick slice, a segment-to-box solver needs the minimum across the
segment. An exact leaf solver agreed with the CPU on both drivers.
Compared on the same Hyper-Menger turn at thickness 0.25, it took 61
instead of 58 ms at 440×275 and 87 instead of 59 ms at 600×375. It
remains an experiment. Thick slices use the ball estimator.

## What it does to a scene's settings

- **No authored lights:** one warm sun from the scene's own Light angle and
  height, and one fixed soft sky, which is also what shows behind the shape.
- **Authored lamps:** they alone light the scene, and its Backdrop shows. The
  rig's exposure is used; a rig without one is shown at +1, because the classic
  last step would clip what the bounces add.
- **A rig without lamps** ("Ambient only") gets the sky without the sun: an
  overcast day, not darkness.
- **Ambient and Environment** are replaced by the sky, and **Fog** and its Tint
  by Mist (below). The panel rests those rows beside the reason and the document
  keeps them.
- **Finishes** become a metal share, a roughness and a coat ("Metal" below). A
  metal reflects in its own color as far as its reflection tint says, and like
  chrome for the rest. See-through finishes show the Backdrop, least at their
  edges.
- **Glass** keeps its own light: with the Glass button on a sphere-inversion
  scene the switch rests.
- **The floor** is laid where the shape really touches it, found by rays from
  below, with today's tiles and glow. A picture has one floor. Where it is the
  mean of several shapes, as with a faded map, they share it: it lies under every
  piece that is at least a quarter there, and comes up past one that fades out
  of sight. On two floors the tiles would show twice.
- **The Timeline** goes from any keyframe to any other. Between two scenes in
  real light their sun, lamps and exposure blend. On the way to or from the
  ordinary light both pictures are drawn and mixed as light, and the floor rises
  for both: the ordinary one hangs a little below the ball around the shape.

The look (sun, sky and strength) is the owner's pick from labelled pictures of
six scenes. It is in the recipe, not in documents, which store only that the
switch is on and its exposure.

### Metal

- **Nearly polished.** The owner chose from four roughnesses, 0.53, 0.45, 0.38
  and 0.30, on a steel Mandelbulb, a gold Menger Sponge and a copper
  Hyper-Menger Sponge in 4D: "D (Nearly polished) looks best in all examples".
  So a metal's highlight is ten times as tight here as its Shininess says
  (`realLightGloss`), which puts the Metal finish at 0.30. That is also the
  limit: a true mirror would need the exact shape in what it shows. The panel
  says so beside a finish that asks for more, such as Chrome. Below 24 Shininess
  still makes metal duller. The ordinary light keeps every finish as it was.
- **Chrome reflects 55% of the light**, as the real one does (`CHROME_COLOR`).
  As the perfect mirror it is in the ordinary light, it was as bright as the sky
  around it and looked like frosted glass.
- **All light comes back.** Counting only light that bounces once inside the
  roughness, the dullest metal loses a quarter of it, and a nearly polished one 1
  to 5%. A factor by angle and roughness (`rlRebound`) gives the rest back: a
  white metal under a white sky is as bright as the sky to within 2%, 4% at the
  very edge.
- **Holes glow.** Metal walls can keep nine tenths of the light at every bounce, so
  the last bounces still show. Ten instead of five bring the mean red of a copper
  close-up from 156 to 162 levels of 255; 14 bring it to 163.
- **Far walls are duller** (a squared roughness of 0.5), whatever their finish.
  The copy has none of their small holes and edges, which spread light widely. The
  gold sponge then has 0.995 times the light it has with every wall exact, against
  1.025 with walls at 0.25 and 0.973 with walls at 1.
- **Grain.** Bounced light on shiny metal needs more paths than a matt wall. A
  pass measures how much a block's paths differ, and the next ones send as many
  as it takes to bring random paths down to 3 levels of 255, at most four times
  the usual number. MEASURED, two finished pictures of gold with other random
  numbers: 0.9 levels apart on average and 4.8 in the worst block, against 0.5
  and 3.1 for matt walls.

### Mist

One slider, `realLight.mist`, from 0 to 1. Absent is clear air, and so is 0. It
has a new name on purpose: old links may still carry the removed mist's `medium`
block, and they stay clear. The slider lives in real light and goes with it.

- **Light mist looks best.** The owner chose from none, 0.24, 0.32 and 0.40 in
  two 4D and two 3D scenes, two with the sun and two with lamps: "mist strength B
  looks best in all cases", which is 0.24. A scene made to show mist gets that.
- **It is white, the same everywhere, and keeps no light.** What it takes out of
  the picture behind it it sends elsewhere, more of it ahead than back
  (Henyey-Greenstein, 0.4), and it sends the camera some of all the light that
  passes. So an evenly bright room looks the same with it as without.
- **Everything lights it:** the sun and the lamps with shadows, which makes the
  shafts and halos, and the sky and all lit walls. Mist in a shaded corner is as
  bright as what is around it, and takes its color.
- **It takes Fog's place.** Fog and its Tint rest, so nothing fades twice.
- **Light on its way to a wall is not weakened.** Mist gives back about as much of
  it as it takes, and the walls stay as they were. No light has to be worked out
  again for them when the slider moves.
- **How thick it is goes by the size of the shape**, so the same number looks the
  same on a small one. At 0.24, 0.32 and 0.40 it hides 10, 23 and 40% of what is
  one radius away. Seen from outside, 0.30 is a flat haze and 0.45 nearly hides
  the shape: 0.15 to 0.25 suits that. The upper half is for views deep inside,
  where a radius is many times what the camera sees.
- **It ends 12 radii from the camera**, and what is left of the backdrop shows
  behind it.
- **A lamp glows** in it as a ball would that is 0.7 times as wide as the lamp.

How it is drawn (`real-light-mist.ts`):

1. **A few places on the camera ray** ask what light gets there: four a pixel in
   a moving view and for each camera position of a clip, and two in each of the 16
   passes of a finished picture.
2. **No grain.** The pixels of a block of 4 x 4 and the camera positions all take
   other places, and together they are evenly spread. A pixel also reads what the
   4 x 4 around it have found, as far as their rays are about as long. Any 4 x 4
   pixels hold the whole set.
3. **The sun** is asked for by one shadow ray a place through the copy, and only
   inside the tube of shadow behind the ball around the shape. Everywhere else it
   is sure to shine.
4. **Lamps.** The places are spread by the angle the lamp sees them under, so most
   are close to it. They only say what share of its light gets through. How bright
   it makes the whole ray is a sum of its own, for every pixel, over 12 places that
   are closer together toward both ends. Evenly spread ones made halos up to 15%
   too dim.
5. **Sky and walls** come from lit cells of the air, as in "Moving pictures"
   below, and in a finished picture too: they make up a fifth of its height each
   and get 1,024 paths. A place reads one of the eight cells around it, each as
   often as it would count.

MEASURED on an RX 7900 XTX in Chrome, 1600 x 1000, medians of five finished
pictures of the same view with and without it, in ms. A moving view and a clip
take no longer than without:

| Scene, mist at 0.32                   | Clear |  Mist |       |
| ------------------------------------- | ----: | ----: | ----: |
| Inside the Hyper-Menger Sponge (4D)   | 5,288 | 5,336 | +0.9% |
| Inside the Menger Sponge              | 3,257 | 3,363 | +3.3% |
| Menger cathedral, two lamps           | 3,727 | 3,793 | +1.8% |
| A room in the 4D sponge, the same two | 2,356 | 2,430 | +3.1% |

At 1200 x 750 it was 4 to 7% in rooms, and 10.5% on the quickest picture there
is, the Menger Sponge from outside.

**As close to exact light as without mist, and calmer.** MEASURED on the same
scenes, clear and with mist at 0.32, in levels of 255. "From exact light" is the
mean difference at 400 x 250 from a picture whose light asks the exact shape,
with 128 paths a pixel. "Shimmer" is how much a pixel of a slow camera move jumps
beyond its steady change, over seven frames of a clip at 960 x 600, with mist at
0.40:

| Scene                                 | From exact light | Shimmer    |
| ------------------------------------- | ---------------- | ---------- |
| Inside the Hyper-Menger Sponge (4D)   | 4.9 / 2.7        | 14.2 / 7.7 |
| Inside the Menger Sponge              | 7.3 / 6.3        | 8.2 / 7.6  |
| Menger cathedral, two lamps           | 5.3 / 4.1        | 10.0 / 6.7 |
| A room in the 4D sponge, the same two | 2.4 / 2.8        | 2.2 / 1.3  |

Where a lamp's halo is all there is to see, a pixel jumps by 0.04.

### Focus

With **Depth of Field** on, this light has a camera with a real lens. What is
nearer or further than the sharp place blurs, and past a blurred edge shows what
one side of the lens can see behind it. The ordinary light keeps its own blur,
which smears a finished picture by its depth.

- **What is sharp** is `surface.focus`, a place in displayed space, and the same
  for both lights. Absent is the centre of the shape, as ever. It is picked by
  clicking or tapping the picture, or set by its distance. Everything as far ahead
  of the camera as that place is sharp. It stays where it is while the camera
  moves, and in 4D the shape turns through it. A place on the shape itself would
  leave the slice after a small turn, and nothing in the picture would be sharp.
- **How much it blurs** is `realLight.blur`: the radius of the disc that a point
  infinitely far off turns into, as a share of the picture's height. So a view and
  the same view closer up are blurred alike. Absent is 0.012, as much as the
  ordinary light can blur, and 0.05 is the most. From 0.03 on it looks like a
  macro photo.
- **The lens closes while the camera flies past the sharp place**
  (`realLightLensOpen`), from where it sees it 73° beside the way ahead. There is no
  sharp plane behind a camera, and else the whole picture would turn sharp from
  one frame to the next.
- **On the Timeline** the sharp place moves in a straight line from one keyframe to
  the next, and the strength of the blur changes evenly. A keyframe without a place
  of its own counts as the centre of its shape. On the way to or from the ordinary
  light each of the two pictures keeps its own blur.

How it is drawn (`real-light-lens.ts`):

1. **Every camera position looks from another point of the lens** and aims at where
   the pixel's ray meets the sharp plane. Light, mist and cells work as without.
2. **A few positions are enough, because pixels share them.** The light of each goes
   into one of five layers: strong and mild blur in front, what is sharp, mild and
   strong blur behind. At the end every point of a blurred layer is spread over a
   disc. It is a share of the point's own blur, 1.6 divided by the root of the number
   of positions. Then the layers are put together from front to back. What is sharp
   is never touched.
3. **A finished picture has twice the positions** it has without a lens, 8 at least,
   and no more light paths. A clip has its 8. A moving view has one, the middle of the
   lens: all its blur comes from the discs, and what a blurred edge hides is filled in
   from around it.
4. **Strong blur is worked out in cells** of 2, 4 or 8 pixels and blended in between.
   More blur takes hardly longer.
5. **A band of a saved picture** is traced with more rows on either side, as far as
   the blur reaches. It is the same as in one piece then, byte for byte.

**How close it is** to the plain mean of 1,024 positions, which is what a real lens
does. MEASURED at 600 x 375 with a blur of 0.04, the root of the mean square in
levels of 255. "Plain" is what 16 positions make without layers:

| Scene                               | Plain | Finished | A clip | Moving |
| ----------------------------------- | ----: | -------: | -----: | -----: |
| Menger Sponge                       |   2.5 |      1.5 |    2.7 |    5.2 |
| Menger cathedral, two lamps         |   5.2 |      1.5 |    3.9 |    4.1 |
| The same, sharp further in          |   5.9 |      1.6 |    2.9 |    7.9 |
| Inside the Hyper-Menger Sponge (4D) |  12.8 |      4.5 |    6.9 |   10.3 |
| The same, sharp further in          |  16.4 |      3.9 |    5.8 |   12.7 |

What is left sits around small bright glints. A lens turns each into a disc with a
clean edge, and a few positions make a softer one.

**What it takes.** MEASURED on an RX 7900 XTX in Chrome, 1600 x 1000, medians of
five, in ms: without a lens, with a blur of 0.012, and with one of 0.04. A finished
picture pays for its camera rays, of which there are twice as many:

| Scene                               | Finished             | A clip's frame     | Moving          |
| ----------------------------------- | -------------------- | ------------------ | --------------- |
| Menger Sponge                       | 971 / 1305 / 1364    | 231 / 243 / 260    | 70 / 71 / 80    |
| Hyper-Menger Sponge (4D)            | 512 / 800 / 774      | 86 / 85 / 84       | 27 / 26 / 26    |
| Menger cathedral, two lamps         | 3713 / 4430 / 4890   | 347 / 410 / 484    | 99 / 106 / 101  |
| Inside the Hyper-Menger Sponge (4D) | 5296 / 10296 / 12174 | 1648 / 2082 / 2508 | 165 / 166 / 166 |

**Blurred pictures are calmer.** MEASURED on seven pictures of a slow camera move at
960 x 600, without a lens and with a blur of 0.03 to 0.04: how much a pixel jumps
beyond its steady change, in levels of 255 ("Shimmer" below):

| Scene                               | Moving view  | A clip      |
| ----------------------------------- | ------------ | ----------- |
| Menger Sponge                       | 2.62 / 0.83  | 1.21 / 0.45 |
| Hyper-Menger Sponge (4D)            | 0.45 / 0.16  | 0.20 / 0.07 |
| Menger cathedral, two lamps         | 9.02 / 1.31  | 5.08 / 0.85 |
| Inside the Hyper-Menger Sponge (4D) | 13.08 / 2.52 | 9.72 / 1.86 |

## Ready-made scenes

The switch starts off, so a visitor who never opens the Lighting section would not
meet any of this. The preset menu therefore begins with a group of ten scenes
that open in it (`surface-lighting-starters.ts`). The seconds are from the click
to the finished picture, on an RX 7900 XTX at 960 x 540:

| Scene               | What it shows                                               | Light     |   s |
| ------------------- | ----------------------------------------------------------- | --------- | --: |
| Porcelain Lace      | Rhombicuboctahedral Lace, blue and white, one star in focus | Sun       | 1.7 |
| Metal Studio        | The Mandelbulb in chrome                                    | Low sun   | 1.2 |
| Mandelbox Citadel   | Mandelbox KIFS in limestone, from low down                  | Low sun   | 5.8 |
| Menger Cathedral    | Inside a Menger Sponge, in mist                             | Two lamps | 2.7 |
| Balloon Cavern      | Between a sponge and its balloon, in thin mist              | Two lamps | 2.3 |
| Christmas Tree      | A fir whose every branch is the whole tree, with baubles    | Two lamps | 3.7 |
| Porcelain Bowl (4D) | 600-Cell Vault, cut where it opens like a bowl              | Sun       | 2.4 |
| Copper Stars (4D)   | Hyper-Menger Sponge, cut where its holes are stars          | Low sun   | 2.8 |
| Sunlit Spire (4D)   | Inside another cut of it, in mist, toward the sun           | Low sun   | 2.8 |
| Snow Crystal (4D)   | Four kinds of growth along w: each cut another snowflake    | Two lamps | 1.5 |

Each is an ordinary scene document, to edit, save and share like any other.

- **Its look leaves with it.** The colors, lamps and view were chosen for one
  shape and are wrong on the next: after Metal Studio every preset would be gray
  on a pale backdrop. So a scene that was composed like this says so in its
  document (`composedLook`), and the next preset, Surprise Me or leg of Drift
  starts from the look of a fresh visit (`freshLook` in `preset-load.ts`). Any
  other scene keeps the rule that a preset leaves your own settings alone. Undo
  brings the scene back as it was.
- **A screen taller than wide** gets a second view of the shape, made for it,
  where the first would cut off its sides. That is every scene but the
  cathedral. The menu picks the view when it opens the scene, and a saved link
  keeps the one it was saved with.
- **A tip.** The Snow Crystal says once, when it has opened, that every slice is
  another snowflake.
- **Without WebGPU** the 3D ones open in the ordinary light, except two. The 4D
  ones stay in Points and say why: a 4D sphere inversion and 48 maps in 4D are
  more than WebGL draws in any light.

**Two scenes wait for a press on Surface there.** MEASURED on WebGL at 1440 x 900 on
the same card. "Steps" are the parts of the shape times the levels one distance
query goes through:

| Scene             | Steps            | First rough picture          | Finished          |
| ----------------- | ---------------- | ---------------------------- | ----------------- |
| Porcelain Lace    | 4 x 14 = 56      | 0.4 s                        | 5 s               |
| Menger Cathedral  | 20 x 9 = 180     | 10 s                         | about six minutes |
| Balloon Cavern    | 20 x 9 = 180     | 11 s                         | about six minutes |
| Christmas Tree    | 13 x 50 = 650    | 29 % of it was there at 45 s | not waited for    |
| Mandelbox Citadel | 12 x 100 = 1,200 | 35 % of it was there at 40 s | not waited for    |

The top of the tree is 0.83 as large as the whole, so its copies shrink slowly. Steps
alone cost little: without its lamps the tree finished in 13 s at 640 x 400, where the
cathedral with its lamps took 79. A lamp's soft shadow makes every pixel ask again
and again, and folds multiply the paths at each level. So a shape of folds or one lit
by lamps with more than 400 steps stays in Points when it opens by itself, from this
menu or by a link that asks for Surface. It says why, and pressing Surface starts it
(`surfaceTakesMinutesOnWebgl`, 3D and 4D). Points shows both shapes at once. The two
interiors have nothing to show there, and a rough picture soon.

Such long work can also end badly. In 3 of some 30 short runs of the tree the page
lost its WebGL context, each time within ten seconds. Chrome's log named the cause
once: `vkAcquireNextImageKHR() hangs`, its own compositor giving up on its next image
while the card was busy. That test browser composites through Vulkan, which Chrome on
Linux does not do unless told to. The kernel recorded nothing.

## Moving pictures

A view that moves has some 40 ms for a picture. That is enough for the camera
rays and a few light paths a pixel, and few paths make grain, another one in
every picture. So the light is kept.

1. **Lit cells.** Space is divided into cells, and a pixel reads its light from
   the eight around the point it sees. A cell keeps what arrives there from all
   around (nine harmonics a color channel) and how much of the sun and of each
   lamp it sees. Only new ones need work: 16 to 256 paths through the copy. The
   pixel brings its own exact color and normal, so the surface stays as fine as
   its camera ray saw it.
2. **Cells belong to the world**, not to the view. Their size is a step of a
   ladder that doubles, chosen by how far away the camera sees them: about 48 of
   them make up the height of a picture. So a place keeps its cell while the
   camera moves, and nearly all cells in view are lit already. From one step to
   the next the light fades over, so flying in shows no jump.
3. **No grain.** All cells send their paths out in the same directions. Too few
   of them give a slightly wrong tone, and next door nearly the same one.
4. **Shadows finer than a cell.** Where the cells around a pixel see a lamp in
   part, the pixel sends 32 shadow rays of its own. Where all of them agree, one
   ray checks, because a thin shadow can lie between them.
5. **More light with every picture.** Time that is left goes into more paths for
   the cells in view, until they have 4,096. A view that comes to rest is shown
   sharp from its cells first, and the finished picture replaces it.
6. **A shape that turns or changes** needs a new copy for every picture: a rough
   one, 64 to 224 cells long, in the place where the last one was. Its cells are
   lit anew and mix in what they held before, as three times the new paths, or
   less where their light has changed.
7. **Metal.** What a dull coat mirrors is read from the harmonics around the
   pixel. For nearly polished metal two thirds of it comes from a ray of its own,
   which reads the cells where it lands. Those are twice as wide as elsewhere, or
   as wide as the metal blurs them: a clip sees a place from eight camera
   positions, each of them asks for others, and with fine ones a 1280 x 720 frame
   of the copper sponge wanted more than the 524,288 there is room for.

**A slow card gets rougher pictures, and never a refusal.** The size of a
turning shape's copy, the paths of a new cell, how often a camera ray may ask
the exact shape before the copy's small cells decide where it lands (4 to 64
times) and the size of the picture all follow what the last pictures took. The
finished picture is the same on every card.

**A smaller picture is often no quicker.** It takes as long as its slowest ray:
on the 4D Twisted Sponge a ninth of the pixels took 90 ms and the whole picture
110, so the size gives way last. `render-tier.ts` remembers what each size took,
goes down only as far as every step makes pictures a fifth quicker, and tries a
finer size first while it knows only one. For the same reason each of the four
probes of a normal has a thread of its own. That took the camera rays of the
Twisted Sponge from 29 to 17 ms a picture, of the Hyper-Menger Sponge from 11.5
to 6, and of Mandelbox KIFS from 15 to 10.

**Deep inside a shape the copy's cells look large.** Going by them there melted a
sponge's walls into blobs and let light through. Three things keep them:

- Where a cell looks wider than 8 pixels, a camera ray asks the exact shape 32
  times before the copy may decide where it lands, on every card.
- Finer copies are planned at the start of a picture, around what the last one
  saw that is still in view from where the camera is now.
- Once the camera has come a quarter of the way to what it saw, it may have gone
  through a wall, and nothing seen before is ahead of it. A quick look around,
  48 rays across, then finds out what is. The first picture of a close-up needs
  one too.

MEASURED on 60 pictures of a flight inward, each 3% nearer, 480 x 300, as the
distance from the same frames of a clip in blocks of 16 x 16 pixels, in levels
of 255. Planning ahead without the look around was the worst of all, 105 off
right behind a wall:

|                          | Mean off, before / now | Worst   | ms a picture, inside |
| ------------------------ | ---------------------- | ------- | -------------------- |
| Menger Sponge            | 2.4 / 1.9              | 18 / 8  | 28 / 60              |
| Hyper-Menger Sponge (4D) | 4.8 / 3.0              | 58 / 17 | 90 / 160             |

Then blocks got their own search ("Shapes made of blocks" above). MEASURED on
one path with balls and with boxes, against a clip with boxes: the Menger Sponge
is off by 2.5 and 2.3 levels and takes 68 and 48 ms a picture inside; the
Hyper-Menger Sponge is off by 4.4 and 2.4, at worst by 17 and 9, and takes 145
and 58 ms.

Light in a sponge comes in through small openings, which 64 paths can miss.
Inside the coarse copy's bounds, a moving view uses two thirds as many cells
across the image height and twice the base paths in each. The 12-cell minimum
and 256-path limit still apply. The direct shadow tests and front-side cell
weights are the same in both dimensions.

MEASURED on the RX 7900 XTX, at 480 × 300, over three paired 60-frame flights per
scene. Eye `(0.225, 0.12, 2.4 × 0.97^i)` for `i = 1…60`, looking along
`(0.48, −0.2, −1)` with a 60° field of view and zero exposure stops. The
Hyper-Menger uses the identity rotor and a thin slice at world
`w = 0.7497713763`. Error is the mean absolute difference of 16 × 16 block RGB
averages against matched uncompressed clip frames, including the partial
bottom-origin blocks. Each row shows the median of the runs. Times are moving
frame wall times, in ms.

| Scene             | Exterior error, first ten | Interior error, last ten | Interior median ms | Whole flight median ms |
| ----------------- | ------------------------: | -----------------------: | -----------------: | ---------------------: |
| Menger Sponge     |               0.58 → 0.58 |              5.10 → 3.64 |        31.6 → 32.0 |            28.3 → 28.0 |
| Hyper-Menger (4D) |               0.86 → 0.86 |              5.40 → 3.81 |        41.9 → 40.5 |            41.6 → 43.4 |

Using 1,024 paths at the original cell density brought the interior error to
0.76 and 1.86, with median interior frame times of 93 and 90 ms. Giving the
existing refinement budget to newly visible cells brought the errors to 4.08
and 3.42, with median times of about 42 and 57 ms. At 32 cells across and 128
paths, the last ten frames needed about 18,400 and 17,000 cells, down from
28,300 and 23,800.

**Clips** are drawn from the same kind of cells, but nothing in them depends on
how fast the computer is: 8 camera positions a pixel, 1,024 paths a cell, 64
cells from top to bottom, 64 shadow rays. They take over no light from the
pictures before the clip. Within the clip, an orbit reuses lighting. The
panel estimates a camera move at 30% of the last finished picture, capped at
its measured copy plus view time when available. A turning shape still uses
50%, as do timeline estimates that can include changes to the shape.

On an RX 7900 XTX at 1280 × 720, a two-second clip at 10 fps took the following
times per frame including export overhead. The cap helps where lamps dominate
the still. It leaves the other estimates alone. All times are in milliseconds.

| Scene               | Still | Copy | View | Light | Clip | Estimate |
| ------------------- | ----: | ---: | ---: | ----: | ---: | -------: |
| Menger Cathedral    |  2928 |  194 |  222 |  2229 |  426 |      416 |
| Balloon Cavern      |  2084 |  197 |  296 |  1308 |  452 |      493 |
| Porcelain Lace      |  1140 |  192 |  466 |   144 |  201 |      342 |
| Metal Studio        |   991 |  140 |  255 |   351 |  141 |      297 |
| Porcelain Bowl (4D) |  1398 |  194 |  563 |   346 |  480 |      699 |
| Copper Stars (4D)   |  2825 |  192 |  842 |  1433 | 1409 |     1413 |

Earlier measurements on an RX 7900 XTX at 800 x 500, in ms

| All presets       | Quickest | A quarter within | Half within | Three quarters | Slowest |
| ----------------- | -------: | ---------------: | ----------: | -------------: | ------: |
| Finished picture  |      243 |              326 |         388 |            558 |    9235 |
| Clip, camera move |       54 |               83 |         100 |            137 |    4254 |
| Clip, 4D turn     |       87 |              124 |         144 |            244 |    5389 |

**On the Timeline** a leg inside one Surface session draws a new picture for every
step, and takes the next step when the last one is on the screen. Building a step
used to measure the shape for a map's surface pattern each time. It does so now
only where a map has one: 37 ms before and 3 now on Hyper-Menger, in either light.

What does not move in Surface stays as it was: the automatic 4D rotation rests
there, and Drift shows a Surface scene once it is finished.

### How long they take

Chrome on an RX 7900 XTX at 1200 x 750, 2.5 seconds of a steady scripted drag, in
ms. "First" is from the start of the move to its first picture, "between" the
median from one picture to the next with the worst in brackets, "picture size" the
one shown for longest, and the last two are from letting go to the sharp and to
the finished picture:

| Scene                    | Move    | First | Between   | Picture size | Sharp | Finished |
| ------------------------ | ------- | ----: | --------- | ------------ | ----: | -------: |
| Octahedral Vault         | camera  |    87 | 26 (77)   | 1200 x 750   |    10 |      551 |
| Metal Studio             | camera  |    97 | 23 (45)   | 1200 x 750   |     7 |      637 |
| Mandelbulb               | camera  |    55 | 21 (31)   | 1200 x 750   |    17 |      538 |
| Menger Sponge            | camera  |   103 | 32 (60)   | 1200 x 750   |    35 |      709 |
| Mandelbox KIFS           | camera  |   359 | 59 (100)  | 264 x 165    |  1608 |     9207 |
| Tesseract Dust (4D)      | camera  |    89 | 25 (40)   | 1200 x 750   |    16 |      499 |
| Hyper-Menger Sponge (4D) | camera  |   109 | 41 (69)   | 1200 x 750   |   350 |      954 |
| Twisted Sponge (4D)      | camera  |   191 | 84 (121)  | 480 x 300    |  1038 |     4404 |
| Hyperbox KIFS (4D)       | camera  |   311 | 91 (218)  | 264 x 165    |  3002 |    12205 |
| Mandelbox Column (4D)    | 4D turn |    53 | 22 (36)   | 1200 x 750   |    16 |      791 |
| Tesseract Dust (4D)      | 4D turn |   113 | 26 (56)   | 1200 x 750   |    23 |      514 |
| 24-Cell Flake (4D)       | 4D turn |   110 | 46 (100)  | 900 x 563    |   511 |     1003 |
| 600-Cell Vault (4D)      | 4D turn |   113 | 38 (73)   | 900 x 563    |   518 |      882 |
| Hyper-Menger Sponge (4D) | 4D turn |   113 | 48 (104)  | 900 x 563    |   560 |     1249 |
| Twisted Sponge (4D)      | 4D turn |   214 | 83 (160)  | 360 x 225    |  1265 |     4354 |
| Hyperbox KIFS (4D)       | 4D turn |   423 | 221 (505) | 480 x 300    |  3619 |    12449 |

Pictures begin small and grow for about a second, as far as they stay quick
enough; the heaviest two shapes try a few sizes first. Firefox is a little slower:
40 ms between pictures of the Menger Sponge, 31 of the Octahedral Vault, 36 of
Tesseract Dust and 52 of the Hyper-Menger Sponge under a moving camera, 37 of
Tesseract Dust and 66 of the 600-Cell Vault in a 4D turn. No slower card was at
hand to measure on.

### How close they are

Mean difference from the finished picture per color channel, in levels of 255,
480 x 300, after seven pictures of a move. Averaged over blocks of pixels it is
the light that is off, and over single pixels their edges as well:

|                               | 16 x 16 blocks | 4 x 4 blocks | Single pixels |
| ----------------------------- | -------------: | -----------: | ------------: |
| Moving view, all 79 presets   |           0.91 |         1.20 |          2.27 |
| 4D turn, the 26 presets in 4D |           1.11 |         1.39 |          2.32 |
| A clip's frame, all presets   |           0.48 |         0.63 |          1.01 |
| Moving view, 22 other scenes  |           1.29 |         1.71 |          3.04 |
| A clip's frame of those       |           0.55 |         0.82 |          1.30 |

The other scenes have balloons, thick slices, tilings, lamps, faded maps, all
floors, depth of field and a room lit from outside. The furthest off is Fern |
Sponge (1% leak), by 11 to 12 levels, and there neither picture is right: its
leaves are thinner than a cell of the copy ("Thin leaves" below). The next are at
2 to 3.

Metal is further off than matt walls, because what it mirrors comes from larger
cells. Blocks of 16 x 16 pixels, then single ones:

|                            | Moving, metal | Moving, matt | Clip, metal | Clip, matt  |
| -------------------------- | ------------- | ------------ | ----------- | ----------- |
| Gold Menger Sponge         | 2.07 / 4.42   | 0.46 / 1.38  | 2.29 / 3.37 | 0.19 / 0.50 |
| Copper Hyper-Menger Sponge | 1.37 / 5.05   | 0.72 / 2.03  | 1.39 / 2.90 | 0.22 / 0.69 |
| Steel Mandelbulb           | 0.19 / 0.53   | 0.08 / 0.24  | 0.16 / 0.31 | 0.08 / 0.15 |

### Shimmer

How calm pictures are from one to the next: the mean of |a − 2b + c| over all
pixels of three in a row, which leaves out what changes evenly. Levels of 255,
steps of 0.002 radians, 800 x 500, a camera move first and then a 4D turn:

| Scene               | Moving view | Ordinary light | A clip      | Finished pictures |
| ------------------- | ----------- | -------------- | ----------- | ----------------- |
| 600-Cell Vault (4D) | 2.39 / 2.46 | 2.15 / 2.03    | 1.09 / 1.46 | 1.33 / 1.59       |
| Hyper-Menger Sponge | 3.05 / 3.05 | 3.49 / 3.19    | 1.51 / 1.70 | 1.82 / 1.90       |
| Tesseract Dust      | 1.13 / 1.43 | 1.24 / 1.44    | 0.58 / 0.85 | 0.47 / 0.76       |
| 24-Cell Flake       | 2.30 / 2.09 | 2.59 / 1.75    | 1.11 / 1.06 | 0.87 / 0.95       |
| Mandelbox Column    | 0.30 / 0.37 | 0.41 / 0.37    | 0.15 / 0.18 | 0.17 / 0.20       |

A 4D turn was meant to shimmer at most 1.1 times as much as a camera move.
Tesseract Dust (1.26) and Mandelbox Column (1.24) exceed that, and so do their
finished pictures (1.61 and 1.14), each of which has light of its own from 512
paths a pixel. What is left is the shape's edges, which come and go in a turn.

Metal shows a highlight on every small edge. It shimmers twice as much as matt
walls, in both lights, and less in real light than in the ordinary one. Close
views, which are full of edges:

| Metal finish                        | Moving view | Ordinary light | A clip | Finished pictures |
| ----------------------------------- | ----------- | -------------- | ------ | ----------------- |
| Gold Menger Sponge, camera move     | 10.7        | 13.6           | 6.9    |                   |
| Copper Hyper-Menger, camera move    | 13.1        | 17.8           | 7.9    | 5.7               |
| Copper Hyper-Menger Sponge, 4D turn | 13.7        | 17.4           | 8.6    | 6.7               |

## How close to exact light

`?reallightreference=<paths>` draws the same picture with its light sent through
the exact shape. Mean difference per color channel in levels of 255, RX 7900
XTX, 400 x 250, exact pictures of 128 to 400 paths:

| Scene                     | Normal view | 4x closer | 14 wheel clicks in |
| ------------------------- | ----------- | --------- | ------------------ |
| Mandelbulb                | 0.22        | 1.63      | 1.89               |
| Menger Sponge             | 0.53        | 1.95      | 1.35               |
| Hyper-Menger Sponge (4D)  | 1.16        |           |                    |
| Twisted Hyper-Menger (4D) | 0.13        | 0.72      | 1.64               |
| Mandelbox                 | 1.11        | 4.63      | 8.66               |
| Menger cathedral          | 4.18        |           |                    |
| Jerusalem Cube            | 0.34        |           |                    |
| Gearworks                 | 0.99        |           |                    |
| Fold chain                | 0.90        |           |                    |
| Icosahedron               | 2.90        |           |                    |
| Sphairahedron orb         | 0.17        |           |                    |
| Pearls (4D)               | 0.18        |           |                    |
| Rhombi lace               | 1.01        |           |                    |
| Inside the vault          | 5.20        |           |                    |

The two interiors, where all light is bounced light, are the furthest off, and
evenly so: the cathedral 3.9 levels brighter, the vault 4.5 darker. The normal
views of the two sponges, the cathedral and the Jerusalem Cube were measured with
the search by boxes, for both pictures. With balls the cathedral was off by as
much; its smallest blocks were drawn as bumps then, and are square pits now.

**Metal carries the copy's faults further.** Its walls keep the light that should
have left through holes smaller than a cell, which the copy closes. All light in
the picture against exact light, 200 x 125: the gold Menger Sponge 0.995, the
steel Mandelbulb 1.001, the copper Hyper-Menger Sponge 1.074. With matt walls the
two sponges are at 1.013 and 1.026. In exact light every wall has its own finish.

**Thin leaves come out too dark.** A leaf thinner than a cell is a cell thick in
the copy, and narrow gaps between leaves are closed. At 240 x 150 the three fern
presets are 12 to 20 levels darker than in exact light: Fern | Sponge 12, Sponge
of Ferns 13, Fern | Sponge (1% leak) 20. Moving views and clips are off by the
same.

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
| Hyper-Menger Sponge (4D) |         14.4 s |      1.3 s |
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

A new camera keeps the copy: a Mandelbulb is finished again 0.3 s after the last
preview, the Hyper-Menger Sponge 0.65 s. More pixels cost the camera rays and
the light, never the copy:

| Real light               | 800 x 500 | 2560 x 1440 | 3840 x 2160 |
| ------------------------ | --------: | ----------: | ----------: |
| Mandelbulb               |     0.7 s |       1.3 s |       2.0 s |
| Menger Sponge            |     1.0 s |       2.0 s |       3.8 s |
| Hyper-Menger Sponge (4D) |     1.3 s |       3.7 s |       6.8 s |

**Metal** takes up to half as long again as matt walls, because its light
bounces more often. At 800 x 500 a gold Menger Sponge that fills the picture takes
2.1 s and a matt one 1.4 s (15 s in the ordinary light), a copper Hyper-Menger
Sponge 2.3 and 1.7 s, a steel Mandelbulb 0.9 s either way. The extra paths of
grainy blocks add 7% to all 79 presets together. The median preset takes 0.02 s
longer, and Inversion Vault the most: 1.0 s instead of 0.6.

Firefox 159, 800 x 500, in both lights: Mandelbulb 2.0 and 1.1 s, Menger Sponge
10.4 and 1.5 s, Hyper-Menger Sponge 15.2 and 3.2 s, 24-Cell Flake 4.1 and 1.5 s,
Mandelbox KIFS over 35 and 9.5 s. Its pictures are Chrome's to within 0.07 levels
of 255, and those of metal to within 0.12.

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

A kind of work that has not run yet starts with a single unit. A finer copy
would do that in the middle of a move, with some 25 tiny jobs, so it starts from
what the level before it took, or the scan, taken 16 times. Over all presets a
block of a finer level cost at most 13.7 times one of the level before, and one
of the first level 1.5 times one of the scan.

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
scan. The Real light searches apply the limit through `handReach` and
`nearer`. The ordinary point kernels also use the axis mask for orthogonal
folds, with both a certificate and a frontier limit so their original
answers hold. [Ordinary point-search measurements](surface-gpu-kernels.md).

- **The limit** (`realLightReach`) is an argument kept in a variable, because
  the searches are nested: a final fold, a balloon, a tile and a thick slice
  each call the shape's own search and convert the limit into its units.
  Whoever calls a search sets it, every time; the call may change it.
  `surface-de-gpu-real-light.test.ts` follows every call in 140 generated libraries and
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
| The same, by boxes                |                | 332 ms      |
| Hyperbox KIFS, a thick slice, all | never finished | 3.6 s       |

All presets but two come out within 0.02 levels of the pictures the full
searches make. The two crowded ones, Hyperbox KIFS and Mandelbox KIFS, differ by
0.3 and 0.6, for the reason above. The ordinary axis mask preserves the
original frontier choices in these crowded scenes.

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
  and two fern presets changed visibly. Those probes look all the way, but for
  a moving view's, where that does not show.
- **A set number of searches a round** for a finished picture's camera rays.
  With 1, 2 and 4 Hyperbox KIFS takes 27.9, 22.4 and 27.9 s at 1200 x 750, and
  50 s with rounds that grow until a job takes its full 30 ms. As it is it took
  21.5.
- **Other ways through a crowd of blocks**, before they had a search of their
  own. On that turning 4D room a picture took 92 ms. Collecting the rays that were
  not done yet made it 107. To stop the search's check for pieces it had left out
  early, 90; to leave out pieces that miss the slice, 91; to drop pieces too far
  away on sight, 80; boxes for balls, 86. Without that check it took 29, and a
  fifth of the picture was wrong. Longer strides and a coarser hit made the walls
  swell. Boxes need no such check, and only that made them quick: 37 without it,
  and 33 with the far pieces dropped.
- **More light only for those cells of a clip that need it.** It saved a tenth
  of the time at most.
- **Cells of a clip that remember their light when the shape turns**, as a moving
  view's do. It hardly changed the shimmer, and without it every frame is the
  same whatever came before.
- **Other cures for grain on metal.** The same random directions for every pixel
  turn grain into streaks. Sharing the bounced light of 24 neighbors blurs small
  walls into each other. More paths for the first bounce only, or only for the
  later ones, was no better than whole ones for the same time. Directions spread
  evenly over two bounces at once gained nothing that could be measured.
- **One factor for the light that rough metal loses.** Right head on, it made the
  rims of dull metal up to twice too bright.
- **Focus blur from more camera positions alone.** 96 took 2.1 s on the Menger
  Sponge at 1200 x 750 and 18 to 25 s inside the 4D sponge. Some 300 are needed until
  no grain shows: inside the 4D sponge the plain mean of 32 was still 10.5 levels
  off, and 16 in layers are 5.3.
- **Three or seven layers instead of five.** All came out within 0.4 levels of each
  other. With five, strong blur has layers of its own that can be coarse.
- **Discs of another size.** A share of 0.15, 0.25, 0.35 and 0.5 of the blur, for 16
  positions, left the 4D sponge 7.5, 6.0, 5.3 and 5.3 levels off and the cathedral
  2.5, 2.2, 2.2 and 2.5. Less shows grain, and more smears what lies behind edges.
- **Random points of a disc** instead of all in it. With 16 of them inside the 4D
  sponge, sharp further in, pictures were 6.8 levels off, and 4.6 with all.
- **Another share for the sharp ray of polished metal in a moving view.** With all
  of it, two thirds, a third and none, the gold sponge was 5.7, 5.4, 6.8 and 8.4
  levels off the finished picture in blocks of 4 x 4 pixels, and the copper one
  7.1, 5.9, 7.1 and 9.2. So two thirds stayed.

## Checks

- `real-light-reference.test.ts` holds the CPU version to physics: a shape of
  albedo 0.4 under a uniform sky sends back 0.4 everywhere, a lamp falls off
  with the square of its distance, the inside of a white ball adds up its
  bounces as the formula says. `real-light-mist-reference.test.ts` does it for
  mist: under a uniform sky it does not show, and the shadow of a ball and the
  halo of a lamp are what 4,000 steps along the ray add up to. And
  `real-light-lens-reference.test.ts` does it for the lens: rays from all over it
  meet where things are sharp, a far point becomes a disc that keeps its light,
  and a sharp edge stays clean in front of a blurred wall.
- `npm run bench:gpu` (`-- --real-light-only` alone) holds the GPU to the CPU,
  in CI on a software GPU as well. A made-up shape goes through every pass, part
  by part: the grid, the copy, the floor, what the camera sees and its light
  (`gpu-bench/real-light.ts`). The light is compared at the GPU's own points: on
  a leaping estimate the two camera marches stop up to a hundredth of a unit
  apart, which light that sets out from the surface itself would show. Then the
  searches above are asked for distances in twelve small systems, 3D and 4D, and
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
  | Single pixels                                | 0.05%  | 0.12% |
  | Paths a grainy block gets in its next pass   | 0      | 3%    |
  | A distance found by a search                 | 2.4e-5 | 1e-4  |
  | The same through a swirl (the device's sine) | 0.5%   | 2%    |
  | The light a cell keeps, single cells         | 1.6%   | 5%    |
  | The same, all cells together                 | 0.48%  | 1.5%  |
  | How much a cell sees of the sun or a lamp    | 2e-4   | 0.002 |
  | Where a cell's light is gathered, in cells   | 0.0048 | 0.015 |
  | Cells with another number of light paths     | 0.8%   | 5%    |
  | Cells a picture needs that nobody asked for  | 0.2%   | 0.7%  |
  | A picture read from cells: its mean light    | 0.08%  | 0.17% |
  | and its single pixels                        | 0.09%  | 0.3%  |
  | How far from the surface a moving view's     |        |       |
  | camera rays land, in cells of the copy       | 0.81   | 1     |
  | The same on average, where cells look large, |        |       |
  | in world units                               | 0.0079 | 0.025 |
  | The light of all mist in a picture           | 0.07%  | 0.15% |
  | and of its single pixels                     | 0.17%  | 0.4%  |
  | Pixels whose mist is off by 2% or more       | 0.4%   | 1%    |
  | Places in mist that have no lit cell to read | 3.2%   | 6.5%  |
  | The light of a blurred picture               | 0.01%  | 0.04% |
  | and of its single pixels                     | 0.02%  | 0.06% |

  Half floats rounded down make 0.03% of a picture's light by themselves. The
  metal of a thin slit counts on its own: it is eight pixels. A finished picture
  asks for its cells of the air once, for its first camera position, and passes
  over the few places of the others that have none. In a picture of 48 x 32 pixels
  those are many.

  A lens is checked in two parts (`gpu-bench/real-light-lens.ts`): what each camera
  position sees through it, which has to keep the limits of a sharp picture, and
  the blurred picture made of what they saw. In these scenes everything has
  something like it next to it, and mistakes at the edge of a disc went unnoticed.
  So the second part also gets pictures that are made up, of single bright dots
  at every distance.

  It takes 10 s on the card and 70 s on SwiftShader. The lens is two and twelve of
  those. Fourteen deliberate breaks of the searches: thirteen are caught, and the
  other one is harmless. Nine of the search by boxes: seven are caught. Of the
  others, one changes none of 20,000 distances and one leaves out blocks of a
  20,000th of the shape. Five of the exact starts: four are caught, and the fifth
  changes the light by 0.05%. Twelve of the light on metal and the extra paths:
  all are caught. Twenty-six of the lit cells and the moving rays: twenty-two are
  caught. Three of the others change the light by less than 0.05%: cells behind a
  wall fade out a tenth of a cell further on, and mirrored cells are larger or
  smaller. The last one needs a mirror that shows the inside of a narrow hole in
  the sun. Twelve of the mist: all are caught. Twenty-eight of the lens:
  twenty-seven are caught. The other one looks at the mist from the middle of the
  lens. In two misty pictures it changes a pixel by 0.1 and 0.35 levels of 255 on
  average, and by 7 at most.

- `surface-de-gpu-real-light.test.ts`, `node scripts/surface-real-light.verify.mjs`, which
  holds the built app to all of the above, and `node
scripts/ready-made-scenes.verify.mjs` for the ready-made scenes
  (`docs/gates.md`).
