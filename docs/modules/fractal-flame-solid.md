# `src/fractal/` — Flame, Solid and Glass render cores

The CPU fractal-flame accumulator and its WebGPU kernels (3D and 4D), the Solid render's voxel accumulators, and the rounded-glass engine's skin and light.

These entries moved word for word out of `AGENTS.md`'s Architecture section
when the file was split to fit smaller context windows. `AGENTS.md` keeps the
rules and a one-line index pointing here; the per-module verdicts, invariants
and measured records live in this file and the module's own header.
Each module's header comment and its subsystem doc remain authoritative where
they say more.

- `flame.ts` — CPU fractal-flame: `accumulateFlame` (2D histogram), and the
  public door for the display stages the 3D and 4D renders share:
  `flame-histogram.ts` (the one histogram layout, what a deposit weight means
  in it, and the supersample budget), `flame-downsample.ts` (the preview's
  fixed-radius filter), `flame-adaptive.ts` (density estimation) and
  `flame-tonemap.ts`. `tonemapFlame` (exposure/gamma/vibrancy, and flam3's optional
  `highlightPower`: absent is the per-channel clip, `>= 0` the
  hue-preserving one — `docs/flame-interop.md` "Highlight power"; the
  tone-map is CPU-only, so it has no WGSL mirror and serves 3D and 4D
  alike). CPU oracle for `flame-gpu.ts`.
  The tone-map anchor is the MEAN deposited density (`hitMass`/buckets,
  `log1p(h/mean)/log1p(32)`), never the hottest bucket — a ratio, so
  exposure is invariant under budget, pooling and deposit weights;
  `maxHits` is an instrument. `flame-differential.harness.ts` is the
  fidelity sheet; the finished adaptive pass is the banded
  `createAdaptiveDownsampleJob` (plan fixes the total; bands yield through
  the scheduler, `estimateProgress` drives the determinate bar, quick
  passes emit none). It is flam3's density estimation as a SCATTER: each
  source spreads with flam3's kernel (`exp(-4.5 d²/h²)`, cut at
  `ceil(h) - 1`) at the width its own home-block count selects
  (`h = (radius·ss + 1) / count^curve`), box-summed into output cells,
  edge sources renormalized so no mass leaves the frame. NEVER A
  PER-OUTPUT-CELL GATHER: that pulled every filament into a halo of the
  widest kernel (leg B lit coverage 59.5% vs flam3's 41.6%; the scatter
  42.5%) — record in `docs/flame-interop.md`. The class map
  (`adaptiveClassMap`) is the one definition both engines use; the GPU
  computes the same sum as a gather weighted by each SOURCE's class.
  Cost: `flame-density-estimate.harness.ts`.
  Its optional balloon echo deposits one full-weight, tint-only splat into
  that SAME histogram — no separate compositing, conformal magnification
  or radial fade (`scripts/flame-balloon.harness.ts`).
- `flame-4d.ts` — 4D twin (`accumulateFlame4`), CPU oracle for
  `flame-gpu-4d.ts`; slices with `0.06` ghost floor (not solid's `0`). Its
  balloon path reduces through the worker's current settled rotor first,
  inverts the visible
  3D point, then applies the camera — never a 4D inversion. The worker
  re-derives the balloon sphere on a live system edit and re-poses its
  centre on a view edit (`balloon-ball.ts`).
- `flame-gpu.ts` — WebGPU kernels, CPU-oracle pinned by `npm run bench:gpu`.
  It composes the 3D kernel, specializes it for point tiling and is the public
  door of what lands points; importers outside it name `flame-gpu.ts` or
  `flame-gpu-4d.ts` for that. Glass and the finite tilings land points with the
  same kernels, so all of this is shared (`chaos` in `scripts/parts.ts`). What
  makes a flame's picture of the counts is Flame's own and is imported by its own
  name: `-histogram`, `-downsample` and `-adaptive`.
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
  The packer's `FlameGpuSlotCapacityError` is the backstop. Bench rows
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
- `flame-gpu-4d.ts` — 4D WGSL kernel (4x4+t affines, `variations4`,
  rotor+camera projection, four `FourDRenderColor` modes). Same agreement
  harness, all old offsets frozen. Its strides and layouts are
  `flame-gpu-4d-wire.ts`, its per-system buffers `flame-gpu-4d-pack.ts`,
  which calls the 3D lane, emitter, color and chaos-row writers, and its
  kernel `flame-gpu-4d-wgsl-{prelude,variations,warps,slot,accumulate}.ts`
  plus the 3D family's `-shared` and `-emitters` text.
  `SLOT4_STRIDE_BYTES` 1296 -> 1568: the
  3D Slot's sparse lane block appends at 1296 (its legacy lanes, like the
  3D Slot's, written zero and unread; `postTrans` remains at 1216), written
  by `flame-gpu-lanes.ts`'s shared `writeSlotLanes` so the two kernels cannot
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
- `voxel.ts` — solid render: `accumulateVoxels` → 3D density grid →
  `voxelTextureData` (RGBA8 volume). `buildColorModeLUT` reuses `color.ts`.
- `point-tiling.ts` (+ `-plan.ts`) — plot-time space tiling for the forward
  renderers: canonical membership, the explicit u32 cursors and the image
  visits, RNG-free and allocation-free per image; 3D and 4D in one module.
  `-plan.ts` holds the resource limits, the finite groups' matrices and
  stabilizer cosets and the lattice cells and CDFs, and never reads a source
  point; import through `point-tiling.ts`. Record: `docs/tiling-contract.md`.
- `voxel-4d.ts` — 4D twin; slices with `0` floor (not flame's `0.06`).
- `glass.ts` — the rounded skin, one definition for 3D and 4D and the oracle
  for `glass-gpu.ts`. `docs/rounded-glass.md` has the method and figures.
  `glassFit` sizes a system ONCE PER EDIT in its own frame: never refit it per
  frame, or the glass swells as it turns. `radius` scales the recipe, `extent`
  is how far out a point gets glass; both move continuously with the cloud.
  Points past the extent are dropped, not clipped, so the skin stays closed.
  EVERY POINT OFFERS A COST TO ITS EIGHT NEAREST CELLS. One point kept per
  cell shimmers in a 4D turn, and more points do not cure it. The distance
  from the slice enters as `dw²`, measured under the bare rotor.
  `glassMeasure` returns the fit with the Height and Radius ramps from the
  same cloud, in the object's frame (Points' definitions: raw Y; radius
  from the origin in 3D, from the 4D bounding-box center in 4D). A ramp
  label is a 256-entry table index in the map-number bits.
- `glass-settings.ts` — what a scene says about its glass, for the editor and the
  saved scene: `resolveGlass` fills in the defaults, `compactGlass` leaves them
  out again. Absent `colorSource` is By Transform. `samples` is one of
  `GLASS_SAMPLE_CHOICES`, absent at the usual 64. It stands apart from `glass.ts`
  so that a file that only reads a setting does not load the skin, and with it
  the chaos games and Surface's bounds.
- `glass-core.ts` — the Sealed inclusion in both dimensions. Lattice sites
  retain the maximum of the spatial footprint weighted by distance to the
  slice, packed as eight four-bit values per word. A settled close-up places
  finer cells around visible points and retains a whole-object grid for
  refracted rays. The scalar sampler, crossing and matte shading are the
  oracle for the same WGSL operations. See `docs/rounded-glass.md`.
- `glass-formula.ts` — smooth formula offers in the same fixed-point field
  as point offers. Escape-time 4D samples a fixed object-space lattice
  and projects the columns crossing the live slice band. Other families
  sample the slice directly. CPU and WGSL share the costs and bounds.
  Sealed uses the native formula for the first inclusion hit; a trap that
  only colors the skin is left out of that kernel. The 4D
  escape and sphairahedron families filter secondary normals. See
  `docs/rounded-glass.md` for shimmer and fill costs.
- `glass-optics.ts` — the light's reference: camera, cubic crossing and
  normal, Beer, Fresnel split, floor light, `traceGlass`. Index and Fresnel
  come from `surface-dielectric.ts`. `GLASS_STUDIO` is the approved floor; its
  glow belongs to the look. A room without `light` and `fog` is the studio;
  with them it is lit and fogged by Surface's formula, and a camera with a
  `lens` blurs what is not at its focus (`glassCameraRay`). `glassPlace` is the
  place that a camera's ray shows, for the click that picks the focus. Reads the
  grid by an explicit 64-tap spline, on purpose not the eight hardware reads of
  the WGSL.
- `glass-gpu.ts` — WGSL mirrors. The point kernels are DERIVED from Flame's by
  replacing the deposit, with Flame's own text untouched, and throw when the
  text they replace is missing. The grid has its own uniform
  (576 bytes). All original offsets retain their layout. The appended
  lanes carry floor albedo, camera shift, the backdrop-image flag and the
  shared pentagrid wire, then the Sealed core at byte 432, then the point
  color (center, offset, scale, mode, the trap's decay) at byte 464 and
  the orbit window's length at byte 496, then from byte 500 the room's
  ambient light, the lens and its focus, the floor's tint, the fog and the
  light map's axis and stretch. Mode 0 keeps the map number, so
  an absent source deposits exactly as before; 1 and 2 are Height and
  Radius, 3 to 5 the orbit trap, rings and sheets. The orbit sources hook
  each chaos-game step, before `pos = np`, into a private window of up to
  `GLASS_ORBIT_STEPS_MAX` steps and read each map's trap value from
  binding 11. The frame number `GLASS_PLACE` asks the trace for a pixel's place
  instead of its light. Flame and Surface buffers retain their own layouts.
  Pinned by `npm run bench:gpu -- --glass-only`.
