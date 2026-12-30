# `src/chaos/` — where points land

The chaos game, on the processor and on the graphics card, and the finite tilings of
its points.

- `chaos-game.ts` — IFS iterator: warm-up, escape-reset, bounds tracking.
  Injected RNG for reproducibility; optional `IterationRng` keeps morphs
  point-for-point correspondent. An optional orbit buffer records each
  plotted step's orbit point before the post-word and lens; it draws
  nothing, and Glass's orbit sources walk it back. `SymmetryParams.blend` fades kaleidoscope
  weights continuously through `expandedSlotWeights`, the ONE expanded
  weight table the 4D preparer and both GPU flame packers also build;
  optional multi-system layers are byte-identical to classic when absent.
  FINAL-LENS COLOR: `resolveFinalColor` is the one definition of the lens's
  `colorIndex`/`colorSpeed`, a plot-time recolor of the PLOTTED coordinate
  only (never fed back; the depth lift keys on the orbit's). Its absent
  speed is 0, no recolor, unlike a base map's 0.5. Every reader that walks
  the coordinate (flame, voxel, both twins, both packers), the `.flame`
  export, `persist.ts`'s omit-the-default and `morph.ts`'s absent side
  resolve through it. Record: `docs/flame-interop.md` "The lens matches".
  PLOT OPACITY: `resolvePlotWeight` is the one definition of
  `Transform.opacity`'s deposit weight, flam3's `adjust_percentage` curve
  (`10^log2(opacity)`; absent and 1 are 1, exactly 0 is 0), and
  `preparePlotWeights` the per-BASE-map array both preparers carry as
  `plotWeight` (`null` when every map is at 1, so the hot loops run the
  pre-feature deposit). It weighs deposits only, never the orbit, the pick
  or the color walk. Morph lerps the raw value (absent side 1); mutation
  carries it verbatim, drawing nothing, so a hidden map stays hidden.
  Points reads it as a keep fraction: `visiblePointIndices` keeps point
  `i` iff `pointKeepHash(i)` is below its map's weight (no rng drawn), and
  `compactPoints` gathers the parallel per-point arrays.
  Surface reads only the exact 0 (`transformHidesAtRoot`, `surface-de.ts`).
  Record: `docs/flame-interop.md` fact 5.
  `Transform.chaos` (flam3's xaos, graph-directed selection): row = FROM
  map, entry j scales the pick of base j next, `systemHasChaos`/
  `chaosRowIsNonTrivial`/`resolveChaosEntry` the ONE definitions; picks
  stay one draw on every path; chi runs re-fuse each
  `CHAOS_SUB_ORBIT_POINTS` (a block-diagonal orbit never leaves its
  block); both Flame WGSL kernels transfer the oracle's row-major rows
  and keep `prevBase` across dispatches, so xaos never forces CPU; the
  fern|sponge preset pair is the reachability proof. `Transform.emitter`
  resets to a shape with exactly one primary draw in every point consumer.
  Surface admits emitter-only C0 in 3D/4D with root depth 0 and B
  prefixes over DISTINCT maps (`dedupeScheduleTransforms`); empty bands
  refuse. Proof:
  `docs/emitter-only-surface.md`. `HybridSchedule`:
  scene-level `{transforms, depth}`, B
  AFFINE-ONLY and stripped at every producer, applied at PLOT time —
  post-word THEN lens, `depth` primary-stream draws exactly when live,
  never fed back — in all four inlined mirrors AND both flame WGSL
  kernels (bench-pinned agreement scenarios); morphs never interpolate
  it (target's block pops at the leg's first push); `spongeOfFerns` +
  `PRESET_SCHEDULES` side table are its reachability. `Transform.post` is
  the THIRD point-consumer layer: after the variation sum and before the
  symmetry rotation, skipped by emitter steps. All eight CPU steppers and
  both Flame WGSL kernels carry it, forced by oracle tests.
  A STAGE THAT JOINS THE STEP JOINS `every-stage.fixture.ts` TOO: one system
  through every stage, no zero in its matrices, which holds the loops of
  Points, Solid and Flame to `stepOrbit` and `plotPoint` in 3D and 4D.
  WHERE IT LIVES: `chaos-game.ts` records the ordinary cloud.
  `chaos-game-prepare.ts` holds what a run works out once (plot
  policy, chi rows, the schedule table, symmetry, `prepareChaosGame`),
  `chaos-game-orbit.ts` the per-iteration reference (picks, `stepOrbit`,
  `plotPoint`, the warm-up, escape and re-fuse numbers),
  `chaos-game-emitters.ts` the emitters of both dimensions, and
  `chaos-game-tiled.ts` the bounded tiled Points recorder, which builds on
  `chaos-game.ts`. The tiled loop is its own
  hand-inlined copy on purpose: it counts source attempts apart from
  output points, stops at capacity or the `8N` cap and returns the tiling
  state, and the ordinary loop keeps none of that branch.
- `chaos-game-4d.ts` — 4D twin (`runChaosGame4`), same loop unrolled to four
  coords, with the same optional orbit buffer (w included). Kaleidoscope copies rotate in a PLANE, optionally with a `twist`
  (a double rotation — `affine4.ts`'s `symmetryRotation4`, which reproduces
  the 3D `symmetryRotation` entry for entry on the w-free planes).
  Split like its 3D twin: `chaos-game-prepare-4d.ts`,
  `chaos-game-orbit-4d.ts` and `chaos-game-tiled-4d.ts`, with selection,
  weights, color policy and emitters imported from the 3D modules.
- `chaos-gpu.ts` — the chaos game on the graphics card, CPU-oracle pinned by
  `npm run bench:gpu`. It composes the 3D kernel and specializes it for point
  tiling. Flame draws with it, and Glass and the finite tilings build theirs from
  its parts, so it is in `src/chaos/` and carries no renderer's name. What makes a
  flame's picture of the counts is Flame's own: `flame-gpu-histogram.ts`,
  `flame-gpu-downsample.ts` and `flame-gpu-adaptive.ts`.
  `-wire` holds the constants, case indices, strides and byte layouts (and the
  4D half's dimension-free ones); `-lanes` the sparse variation lanes and
  their capacity check; `-emitters` the triangle tables and `EmitterPart`
  writer (both dimension-free); `-pack` the per-system buffers, chain seeds,
  Params and dispatch plan; `-histogram` the four readback converters;
  `-downsample` and `-adaptive` each a display kernel with its params layout
  and packer, over either dimension's resident histogram. `-wire` is a leaf:
  its values are interpolated into WGSL strings while modules initialize.
  THE KERNEL TEXT is one `-wgsl-*` module per stage, concatenated in this
  order: `-prelude` (declarations, deposit, RNG), `-emitters`, the lane
  helpers, `-variations` (cases 0..63), `-warps` (64 and up; a NEW CASE goes
  here, and in the 4D twin), `-slot` and `-accumulate`. The pieces are not
  modules in WGSL's sense: one switch runs across two files. `-shared` and
  `-emitters` are the text both dimensions emit identically, each dimension
  keeping its own comments, which are part of the emitted bytes. Glass and
  point tiling cut the composed string at unique markers, so an edit to a
  marker line is their change too.
  A CHANGE HERE RUNS `npm run bench:gpu` ON A REAL CARD BEFORE ITS PR. GitHub
  runs it on SwiftShader after the merge, over the 3D/4D import graph, and
  whole every night. Each scenario owns its deadline there. Browser exits are
  not timeouts; partials never pass a gate. Policy:
  `docs/gpu-agreement-ci.md`.
  XAOS VERDICT: one draw through chi or fallback, oracle-built cumulative
  rows transferred, chain stride held at 32 via a spare aux lane.
  EMITTER VERDICT: bounded device samplers reproduce the CPU MEASURE rather
  than its rejection-loop draw sequence; one primary draw keeps selection
  aligned, and emitters never force CPU.
  FINAL-LENS COLOR rides the lens slot's own `colorIndex`/`colorSpeed`
  words (3D bytes 268/272, Slot4 316/320), which every slot already had:
  no offset moved. The kernels blend `plotColor` only when the lensed point
  is adopted, mirroring the CPU `pc`; `xform-color` and
  `hyperfern-structural` carry a recolor-only lens that pins it.
  PLOT OPACITY rides the first trailing pad word after the color pair
  (3D byte 276, Slot4 324) as `plotHide = 1 − resolvePlotWeight(opacity)`,
  the complement so the zero default (lens slot, B slots, every slot
  before the field) reads fully visible; no offset moved and two pad words
  remain. Replicated across kaleidoscope copies like the color pair. The
  kernels scale the fixed-point deposit (and the echo's and every tiled
  image's) by `1 − plotHide`, exactly 1.0 for a map without one. The CPU
  accumulators (flame, voxel, both twins) drop a weight-0 point after the
  lens and post-word drew their rng, and otherwise multiply every deposit
  by it (`* 1` is exact, so the absent path is the old bits). The voxel
  running mean becomes `vis / d`, which is `1 / d` exactly at weight 1.
  `xform-color` and `hyperfern-structural` carry a hidden and a
  half-visible map (`FERN_OPACITY`) that pin it.
  THE SLOT WIRE IS APPEND-ONLY. SPARSE-LANE VERDICT (2026-11-30): one lane
  PER `VariationType` (25 lanes, type-indexed `foldRadii`/`varParams`
  blocks) could not absorb flam3's 99 variations and their parameters, so
  the live variation wire is now a sparse block appended past the complete
  legacy Slot at byte 1232: `laneCount`, `preBlurWeight` (byte 1236; Slot4
  1300 — the block's first pad word, see batch 4 below) (+pad),
  `MAX_SLOT_LANES` = 16
  weights, 16 codes `type | paramOffset << 16`, and a
  `MAX_SLOT_PARAM_FLOATS` = 32 float per-slot pool. Every legacy variation
  field (per-type lanes, `varCount`, `foldRadii`, `varParams`, the two
  Extra arrays) keeps its offset, is written zero and is never read.
  Parameters are per LANE (`variationLaneParams`, the one definition both
  packers and the capacity check use), so a repeated type carries each
  entry's own tuple. `SLOT_STRIDE_BYTES` 1232 -> 1504.
  SIZING, measured over the local Electric Sheep archive (generations
  242/243/244/247: 34,548 genomes, 354,443 xforms/finalxforms, flam3's
  declared parameter counts): active variations per xform 1 for 57%, p99 =
  p99.99 = 5, maximum 7 (one xform); parameter floats 0 for 72%, p99 = 6,
  p99.99 = 14, maximum 20. 16 lanes hold a morph between the two widest
  transforms (`morph.ts` folds a type union: 7 + 7), and 32 floats a morph
  between two p99.99 transforms (14 + 14) or the single maximum. The
  `flam3-corpus-census` harness sheet re-measures these and fails when a
  batch's declared parameters or a corpus refresh breaks them.
  OVERFLOW DECISION: CPU route with disclosure, never a silent drop and
  never a session ratchet. The flame worker runs `findSlotCapacityOverflow`
  over the base maps and final lens at every `start`; a list past either
  bound renders THAT document on the CPU accumulator, the `backend` event
  carries `cpuReason: "variation-lanes"` (the panel note reads "too many
  variations on one transform for GPU"), `gpuFailed` is untouched, and the
  next fitting document goes back to GPU. Import is not refused: the CPU
  path renders the blend exactly, and the corpus never reaches the bound.
  The packer's `GpuSlotCapacityError` is the backstop. Bench rows
  `variation-pool`/`-4d` pin the pool round trip (repeated julian with two
  tuples, a seven-float pdj/curl/bipolar slice); on the RX 7900 XTX
  (`--display=:0`, quiet-certified) they read density TV 0.0104/0.0075
  against 0.02, every pre-existing parameterized row unchanged in verdict.
  FLAM3 BATCH 1 (cases 25..30): fisheye, waves, gaussian_blur, rectangles,
  blur, cylinder. Only rectangles takes pool floats (x, y). Waves reads
  its coupling LIVE off the slot's own affine rows — 3D `rowX.y`/`rowY.y`/
  `rowX.w`/`rowY.w`, 4D `rowX.y`/`rowY.y`/`trans.x`/`trans.y` — the
  `rings` precedent, never a parameter; kaleidoscope copies carry the base
  rows, so the coupling is the base map's in both renderers. The two blurs
  draw inside the lane loop in the CPU's order (gaussian_blur five, blur
  two), so the rows compare density. Bench rows `flam3-batch-1`/`-4d`
  (RX 7900 XTX, `--display=:0`, quiet-certified, 2026-12-01): density TV
  0.0091/0.0062 against 0.02; the stochastic floor matches
  `variation-pool`'s 0.0103. A deliberately broken kernel (fisheye unswapped
  and waves reading `rowX.x`) measured 0.39 and failed, so the row
  discriminates.
  FLAM3 BATCH 2 (cases 31..36): hyperbolic, rings2, eyefish, radial_blur,
  perspective, exponential. Pool floats: rings2 (dx = val² + 1e-10),
  radial_blur (spin, zoom), perspective (dist, vsin, vfcos) — the
  resolvers' precalcs, computed once in f64. `applyVariation` takes the
  lane weight as its last argument because radial_blur's contribution is
  not weight-proportional (flam3 scales only its four-draw gaussian); the
  lane returns contribution/weight and the loop multiplies it back, the
  CPU closure's exact form. rings2 spells out x86's `(int)` overflow to
  INT_MIN, since WGSL's own f32→i32 saturates. Bench rows
  `flam3-batch-2`/`-4d` (RX 7900 XTX, `--display=:0`, quiet-certified,
  2026-12-01): density TV 0.0027/0.0026 against 0.02. A deliberately
  broken kernel (eyefish swapped, radial_blur's weight division dropped)
  measured 0.75 and failed.
  FLAM3 BATCH 3 (cases 37..42): noise, super_shape, fan, power, bent,
  cross. super_shape's pool tuple is six floats (pm_4, n2, n3, rnd, holes,
  pneg1_n1), the largest so far; the corpus census still measures pool
  demand p99.99 14 / max 20 against 32, so the pool was not resized. fan
  reads the slot's own translation (3D `rowX.w`/`rowY.w`, Slot4
  `trans.x`/`.y`) and spells out C's fmod. `flam3Pow` restates C's `pow`
  for a non-negative base, which WGSL leaves undefined at 0 and computes as
  `exp2(y·log2 x)`; C's `pow(0, y<0) = +inf` becomes the largest finite
  f32, because a WGSL inf constant does not compile (measured: the first
  bench run refused both kernels) and a runtime non-finite is
  indeterminate. Bench rows `flam3-batch-3`/`-4d` (RX 7900 XTX,
  `--display=:0`, quiet-certified, 2026-12-01): density TV 0.0040/0.0029
  against 0.02. A deliberately broken kernel (fan reading atan2(y,x), bent's
  halves swapped) measured 0.47 and failed.
  FLAM3 BATCH 5 (cases 43..49): cosine, popcorn, parabola, waves2, disc2,
  secant2, arch. Pool floats: parabola (height, width), waves2 (scalex,
  scaley, freqx, freqy), disc2 (timespi, sinadd, cosadd — the resolver's
  precalc). popcorn reads the slot's own translation like fan. secant2 and
  arch read `applyVariation`'s lane weight INSIDE their formulas (cos(w·r),
  U·w·π) and return the unweighted value the loop multiplies back. disc2
  spells out C's `atan2(0, 0) = 0`. Bench rows `flam3-batch-5`/`-4d` (RX
  7900 XTX, `--display=:0`, quiet-certified, 2026-12-01): density TV
  0.0027/0.0026 against 0.02. A deliberately broken kernel (waves2 reading
  its own axis, secant2's weight dropped from the cosine) measured 0.60 and
  failed.
  FLAM3 BATCH 4 (cases 50..55, shipped after batch 5): flower, blob,
  pre_blur, ngon, fan2, pie. Pool floats: flower (petals, holes), blob
  (low, high, waves), ngon (sides, power, corners, circle), fan2 (dx =
  π(x² + EPS), y), pie (slices, rotation, thickness). fan2 and pie spell out
  x86's `(int)` overflow to INT_MIN; blob and ngon spell out C's
  `atan2(0, 0) = 0`. PRE_BLUR IS NOT A LANE: flam3 jitters the affine output
  (five draws) before every variation and sums nothing for it, so the
  packer drops it from the lanes (`activeVariations`; it costs no lane and
  no pool float) and writes the summed weight into `preBlurWeight`, the
  lane block's FIRST PAD WORD (3D byte 1236, Slot4 byte 1300). No offset
  moves and the stride is unchanged; the pad's zero default is "none", so
  every pre-batch-4 document packs byte-identically. `applySlot` jitters
  before the lane loop and treats a nonzero weight as variational even
  with no lanes, so a pre_blur-only map sums to the origin as in flam3.
  Case 52 exists only to keep `KERNEL_VARIATION_INDEX` total. Bench rows
  `flam3-batch-4`/`-4d` (RX 7900 XTX, `--display=:0`, quiet-certified,
  2026-12-01): density TV 0.0065/0.0050 against 0.02. A kernel with the
  jitter dropped measured 0.17 and failed. A kernel with blob's atan2
  unswapped measured 0.25 and failed, but only once the fixture's
  `blobWaves` was odd: at 6, `sin(6(π/2 - a)) = sin(6a)` and the swapped
  kernel PASSED. Even wave counts cannot pin the swap; keep the fixture
  odd.
  FLAM3 BATCH 6 (cases 56..63): rays, tangent, blade, conic, split,
  twintrian, bent2, wedge_sph. Pool floats: conic (eccentricity, holes),
  split (xsize, ysize), bent2 (x, y), wedge_sph (angle, hole, count, swirl)
  — raw, the kernel derives comp_fac. rays, blade and twintrian read
  `laneWeight` inside the formula (flam3's non-standard weight use) and
  draw once, as conic does (even at its pole, planar zero). WGSL has no
  log10: twintrian computes `log2(sin²)·LOG10_2` and spells flam3's
  badvalue → −30 as `sin² > 0`, since WGSL's log of 0 is not guaranteed
  −∞. wedge_sph spells out C's `atan2(0, 0) = 0`. Bench rows
  `flam3-batch-6`/`-4d` (RX 7900 XTX, `--display=:0`, quiet-certified,
  2026-12-01): density TV 0.0031/0.0026 against 0.02; the batch-4/5 and
  variation-pool rows unchanged and passing. A kernel with split reading
  its own axis and blade's lane weight dropped measured 0.54 and failed.
  FLAM3 BATCH 7 (cases 64..77): the complex-function family exp … coth,
  parameterless and draw-free — no pool tuple, no lane-weight read. Each
  quotient guards `d == 0.0` and log guards `r² == 0.0` to the CPU's planar
  zero: WGSL's `1/0` and `log(0)` are indeterminate, so the guard is
  required, not just matched. In f32 the guarded neighbourhood is wider
  (`cos 2t` rounds to 1 within ~2e-4 of a pole where f64 needs ~1e-8),
  and the CPU maps that neighbourhood to magnitudes past ~5000 (the pole's
  `1/|z−z₀|`) — past the escape wall at any weight above 0.01 — so the
  difference is a reseed against a plotted origin on a set of negligible
  measure. Bench rows `flam3-batch-7`/`-4d` (RX 7900 XTX, `--display=:0`,
  quiet-certified, 2026-12-05): density TV 0.0018/0.0021 against 0.02; the
  batch-6 and variation-pool (-4d) rows unchanged and passing. A kernel
  with coth's flam3 sign "fixed" and tan's denominator offset by 0.5
  measured 0.93/0.89 and failed.
  FLAM3 BATCH 8 (cases 78..86): square, boarders, butterfly, edisc,
  elliptic, foci, loonie, polar2, scry — no pool tuple. square draws twice,
  boarders once (before its branch); boarders' snap is WGSL's `round`,
  which is C's ties-to-even `rint` (the CPU's `rintHalfEven`). loonie and
  scry read `laneWeight` (scry's lane returns its value over it, as
  radial_blur's does). Every exact-zero divisor and log(0) is guarded to
  planar zero; edisc/elliptic clamp their radicands and `acos` argument
  (undefined, not merely NaN, outside the domain in WGSL). foci computes
  flam3's denominator `eˣ/2 + e⁻ˣ/2 − cos y` (= `cosh x − cos y`) as
  `2·sinh²(x/2) + 2·sin²(y/2)`, the same value without cancellation, and
  its numerators as `sinh x`, `sin y`. MEASURED: spelled flam3's way the
  pole's neighbourhood subtracts two numbers within f32 rounding of 1, and
  SwiftShader's `cos` (absolute error up to 2⁻¹¹, as Vulkan allows) took
  the row to density TV 0.029 on CI against 0.0079 on the RX 7900 XTX; a
  bisect dropping one warp at a time isolated foci (0.0071 without it) and
  the stable form measures 0.0083/0.0049 on SwiftShader. Past |x| = 40 it
  returns `(sign x, 0)`, the CPU's f64 value to far below f32 precision,
  rather than overflowing f32's `sinh`. Bench rows
  `flam3-batch-8`/`-4d` (RX 7900 XTX, `--display=:0`, quiet-certified,
  2026-12-05): density TV 0.0079/0.0048 against 0.02; batch-7 and
  variation-pool (-4d) rows unchanged and passing (0.0018/0.0021,
  0.0103/0.0075). A kernel with scry's weight division dropped and
  boarders' quarter push flipped measured 0.76/0.76 and failed.
  FLAM3 BATCH 9 (cases 87..93): cell (size), escher (beta), modulus and
  splits (x, y), stripes (space, warp), whorl (inside, outside), flux
  (spread), each read off the slot's pool raw; whorl and flux also read
  `laneWeight` and return their value over it. cell keeps its cell index
  in f32 (flam3's int cast differs only past 2^31 cells); modulus uses
  WGSL's truncated f32 `%` (C's `fmod`) with the CPU's 0 at a zero
  half-width; escher's and whorl's/flux's `atan2(0, 0)` is spelled as C's 0. Bench rows `flam3-batch-9`/`-4d` (2026-12-05): density TV
  0.0080/0.0058 on the RX 7900 XTX (`--display=:0`, quiet-certified) and
  0.0122/0.0061 on SwiftShader, against 0.02; variation-pool (-4d)
  unchanged. A kernel with whorl's twists swapped and escher's `vd`
  negated measured 0.72/0.58 and failed.
  FLAM3 BATCH 10 (cases 94..103): cpow (r, i, power), curve (xamp, yamp,
  xlength, ylength), lazysusan (space, twist, spin, x, y), oscilloscope
  (separation, frequency, amplitude, damping), popcorn2 (x, y, c),
  separation (x, xinside, y, yinside), wedge and wedge_julia (four each)
  and auger (freq, weight, sym, scale) off the pool raw, flam3's precalcs
  derived in the kernel; mobius reads eight floats, the widest tuple.
  cpow and wedge_julia take ONE `rand01` draw before any pole, as the CPU
  closure does; lazysusan reads `laneWeight`. `pow(0, y)` (undefined in
  WGSL for y ≤ 0) and `atan2(0, 0)` are spelled as C's. Bench rows
  `flam3-batch-10`/`-4d` (2026-12-05): density TV 0.0075/0.0058 on the RX
  7900 XTX (`--display=:0`, quiet-certified) and 0.0079/0.0059 on
  SwiftShader, against 0.02. A kernel with lazysusan's spin negated and
  mobius' `d` re/im swapped measured 0.78/0.55 and failed.
  DEPTH LIFT (`depth-lift.ts`): Params byte 156 (the old trailing pad) is
  `depthZ`; zero packs byte-identically. The kernel walks the color
  coordinate when `colorMode == 1 || depthZ != 0` (so the legacy palette
  lifts too) and adds `depthZ·(c − ½)` to the plotted point after the
  lens, ABOVE the point-tiling plot marker so the tiled specialization
  inherits it. Bench row `depth-lift` (legacy palette, planar fixture;
  RX 7900 XTX, `--display=:0`, quiet-certified, 2026-12-01): density TV
  0.0071 / maeRGB 0.052. A kernel that dropped the `depthZ` walk gate
  measured TV 0.87 and failed. The first fixture (spherical on map 2) failed
  maeRGB 2.87 WITH THE LIFT OFF — an origin pile-up, not the lift — so the
  fixture took sinusoidal instead of the cap rising.
  INFLATE (`depth-inflate.ts`): no wire change — `packGpuSystem` composes
  the CPU preparer's own inflated maps and lens (`inflateTransforms`/
  `inflateFinal`), so the tilt rides each slot's post and the contraction
  its affine. Bench row `inflate` (planar fixture + a z-flat lens; RX 7900
  XTX, `--display=:0`, quiet-certified, 2026-12-02): TV 0.0076 / maeRGB
  0.052. A packer that skipped the map inflation measured TV 0.87, one
  that skipped the lens pass-through 0.81; both failed.
- `chaos-gpu-4d.ts` — 4D WGSL kernel (4x4+t affines, `variations4`,
  rotor+camera projection, four `FourDRenderColor` modes). Same agreement
  harness, all old offsets frozen. Its strides and layouts are
  `chaos-gpu-4d-wire.ts`, its per-system buffers `chaos-gpu-4d-pack.ts`,
  which calls the 3D lane, emitter, color and chaos-row writers, and its
  kernel `chaos-gpu-4d-wgsl-{prelude,variations,warps,slot,accumulate}.ts`
  plus the 3D family's `-shared` and `-emitters` text.
  `SLOT4_STRIDE_BYTES` 1296 -> 1568: the
  3D Slot's sparse lane block appends at 1296 (its legacy lanes, like the
  3D Slot's, written zero and unread; `postTrans` remains at 1216), written
  by `chaos-gpu-lanes.ts`'s shared `writeSlotLanes` so the two kernels cannot
  disagree about a lane's encoding.
  DEPTH LIFT: Params4 byte 380 (the old pad) is `depthZ`, and the unused
  `colorMin.w` lane (byte 396) is the w amount; zeros pack
  byte-identically. The kernel lifts z as the 3D kernel does and adds the
  base map's sheet `w·(i/(n−1) − ½)` (½ for one map — `derivedColorIndex`
  restated in WGSL) before the color/slice block, above the tiling plot
  marker. THE W PIN rides the slot rows, not the wire: `packGpuSystem4`
  zeroes a pinned system's w rows exactly as `prepareChaosGame4` does
  (`depthLiftPinsW`/`pinAffine4W`). Bench rows (RX 7900 XTX,
  `--display=:0`, quiet-certified, 2026-12-01): `depth-lift-4d` (expanding
  planar fixture, pinned) TV 0.0113, `depth-lift-4d-mixed` (genuinely 4D,
  unpinned, sheets on top) TV 0.0025. A packer with the pin deleted measured
  TV 0.386 and failed; on a CONTRACTING fixture the same broken packer
  PASSED (its unpinned w collapsed on its own), which is why the row's
  fixture expands.
  INFLATE: `packGpuSystem4` composes `inflateTransforms4`/`inflateFinal4`,
  the 4D preparer's own maps (z and `(u, w)` tilts in `post4`, the w
  contraction replacing `toTransform4`'s expanding mean, the lens's z/w
  pass-through). Bench row `inflate-4d` (the expanding fixture + a z-flat
  lens, 2026-12-02): TV 0.0127. Skipping the map inflation measured TV
  0.41, skipping the lens 0.33; both failed.
- `point-tiling.ts` (+ `-plan.ts`) — plot-time space tiling for the forward
  renderers: canonical membership, the explicit u32 cursors and the image
  visits, RNG-free and allocation-free per image; 3D and 4D in one module.
  `-plan.ts` holds the resource limits, the finite groups' matrices and
  stabilizer cosets and the lattice cells and CDFs, and never reads a source
  point; import through `point-tiling.ts`. Record: `docs/tiling-contract.md`.
