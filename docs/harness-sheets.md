# Harness Sheets

This is the catalogue `AGENTS.md`'s Commands section points to. It is the
full per-sheet record — every measured number, every verdict, every refuted
hypothesis — for this project's executable measurement records. The few
helper specs with no measured panels of their own are catalogued as helpers
and say so.

## What a harness sheet is

A harness sheet (`scripts/*.harness.ts`) is this project's executable
measurement record — the argument for a decision, kept runnable rather than
summarized. Run one with:

```bash
npx vitest run --config scripts/vitest.harness.config.ts scripts/<name>
```

Output lands under `scripts/out/`, which is gitignored. PNGs, manifests, keys,
and frozen review responses in that tree are run-local evidence, not repository
artifacts; archive a release run outside the checkout if it must remain
independently inspectable. Regeneration is appropriate for machine evidence,
but a human review cannot be reconstructed from its prose summary.

## The two shared instruments

`scripts/de-preview.ts` is the SHARED renderer eight of them import
(`renderPreview`, `writeContactSheet`, `encodePng`, and the
`DistanceEstimator`/`PanelStats` vocabulary): a CPU sphere-marcher with
AO/shadow switches, a settable step budget and an always-counted `exhausted`,
so a new sheet writes its estimator and its panel list, never a ninth
marcher. `scripts/de-preview-parallel.ts` schedules that SAME marcher across
worker threads behind a deterministic data factory — a sheet extracts its
scene construction into a module the workers rebuild from data, then swaps
call sites to `renderPreviewParallel`; tiles are byte-identical to the
serial path, adoption is pinned per sheet, and the measured walls (4.1x on
chain-speckle, the threshold and kill-switch contract) are in
`docs/gate-velocity.md`'s parallel-de-preview section.

`scripts/set-extent.ts` is the other shared instrument: the ONE
definition of "how much of a ball does this set fill, and how far out does
it reach", against a MEMBERSHIP oracle the caller supplies and never a
threshold on a distance, volume-uniform for fill (`probeEscapeFill`'s own
draw, term for term, and pinned bit-equal to it) and a shell walk from the
outside in for reach. Five sheets had each grown their own copy and all five
were wrong the same two ways — a grid aliases against a fold's walls, and
`de(p) < eps` is not membership in either direction — which corrected
figures in four module docs and cost two claims: the Juliabox's "narrow
usable band" does not exist, and `qjulia-beauty`'s "a deformed M never wins"
was the instrument.

## The Solid density sheet

### voxel-max-hierarchy

The max-alpha hierarchy's construction and payload measurement. It builds
deterministic sparse and dense RGBA8 volumes at 64³, 128³ and the production
192³ resolution, then requires duplicate payloads, exact level accounting and
an independently witnessed root maximum. Timing is printed evidence rather
than a flaky gate. On Node 22.23.2 and an i7-1165G7, repeated 192³ builds took
about 61 ms for the sparse fixture and 85 ms for the dense fixture; both add
exactly 1,048,560 bytes (0.1481 bytes per source voxel, 3.70% of RGBA8). The
proof, full table, progressive rebuild rule and allocation fallback are in
`docs/solid-density-acceleration.md`.

### solid-hierarchy-verify-helpers

The production-WebGL Solid verifier's helper spec
(`scripts/solid-hierarchy.verify.mjs`, the companion real-WebGL verifier
`voxel-hierarchy-traversal` names), not a measured sheet of its own. It pins
the helper module the verifier's verdicts are computed with —
`solid-hierarchy-verify-helpers.ts`'s CLI parsing (historical SwiftShader
defaults, hardware/display/chrome overrides, de-duplicated fixtures, range
refusals), median and stable-sample selection, the pixel gate's
channel-delta arithmetic, the software-adapter label test, and the known
service-worker SSL-noise filter. No measured panels; the numbers the
verifier itself produces are recorded under `voxel-hierarchy-traversal`.

## The surface DE's sheets

### cinematic-lighting

The owner-review reference for colored finite lights. Three matched-camera
rows use real application DEs: a Menger cathedral, a Balloon inverted-union
interior and a non-flat rotor-posed 4D slice. The columns compare the existing
Surface shade/fog formulas against a colored key/rim rig. A third column put
that rig behind a bounded homogeneous medium until the medium was removed on
its measured cost (`docs/cinematic-surface-lighting.md`); the rows and their
figures below predate that. Primary rays use `de-preview.ts`; visibility is
one centre-ray penumbra query per light in displayed space, the production
transport's (no samples since 2026-12-08). The linear hooks and regional
capture preserve legacy preview images, pinned by pre-change image hashes.

Each run writes separate panels, a labeled sheet and a manifest with full
geometry, cameras, palettes, light values, sampling settings and
visibility work counts under `scripts/out/cinematic-lighting/`. The images
prepare an owner decision; the harness never awards an aesthetic pass.
No production UI, document wire, GPU performance or browser qualification is
claimed. The model, measured record, review status and both-engine/both-dimension
integration audit live in `docs/cinematic-surface-lighting.md`.

### surface-lighting-agreement

The lighting transport's arithmetic gate: the CPU oracle's disk transport
(open disk, occlusion, gaps, walls beyond and just behind the emitter, a
partial penumbra, exhaustion) run through the EMITTED WGSL cores (25) and
representative production GLSL programs (15), the exact on-axis irradiance
checking the oracle — no primary marcher, no timing, no aesthetic claim. The WGSL/GLSL agreement rows gate to 0.0003 per channel;
every production program is accounted for, compiled or refused.

The AMD RX 7900 XTX box's GLSL compilation sweep is ENVIRONMENT-LIMITED and
the harness discloses it: empty-log compile refusals (a real GLSL error
carries a log) are recorded into `glslRefused` and the run exits green once
the arithmetic passes — 7 of 15 compile there (the 3D descent family); the
refusal starts at the 3D escape row's vertex and cascades across every later
compile, into a fresh context, so the stuck state is the driver's. The ORDER
is the fix: the agreement runs FIRST, the sweep LAST on its own context —
the stuck state once took the WebGPU device down with it. A log-bearing
refusal is still fatal (source). On 2026-12-08 the same box (Mesa 26.0.8)
compiled all 15 with none refused. Full record:
`docs/cinematic-surface-lighting.md`, "Remaining gates run".

### surface-beam

The beam-width sheet, and the one that decided a shipped default. Width-1
greedy descent OVERSHOOTS the true distance not just on the doubleRotation
profile the 4D surface DE spike found (~19% of R) but on plain shipped
presets — default
10.8%R, spiral 8.6%R, pyramid 6.2%R, jerusalem 6.1%R — at per-map
`sigma_max` as low as 0.4, while other systems at the SAME sigma stay
clean. So no gating predicate exists and `buildSurfaceDE`/`buildSurfaceDE4`
always build width 2. Width 2 collapses the violations to the
deep-descent fp-noise floor everywhere except three disclosed residual
profiles (kaleidoscope copies of a near-isometric map, m >= 3 slow-map
systems, `sigma_max >= 0.96`), improves tightness, and costs ~1.7-1.8x
inverse applications. Its tables are the ones `surface-de.ts`'s beam
comment points at.

A later pass widened the beam again: widths 3/4 are validity slots
(rank-3/4 chains, live only while in-sphere) that close the width-2
residual above, and `buildSurfaceDE`/`buildSurfaceDE4` now always
build width 4, not 2 — the width-1/2 rows survive only as the
bit-exactness regression of the pre-slot beam. The depth-ceiling
raise then took the shared cap 48 -> 128 (the old cap clamped
sigma-0.93 systems at 0.031R of unresolved feature size), and
section (4) extended the same width-invariance check to
PURE-FOLD systems, whose fixed-width branch frontier ignores
`beamWidth` entirely (0 mismatches across 5 profiles) — though its
bound is far looser than the affine one (median DE/D 0.13-0.20 vs
0.61-0.84). A later addendum then pinned the PRODUCTION estimator
per system class as the one that gates (base for fold, refined for
affine).

### fold-cost-split

The fold-DE cost instrumentation's experiment 2: the fold DE's cost,
factored as march steps per ray times inverse applications per call, on the
same rays — the split `docs/fold-de-performance-brief.md` §4 needed before
choosing between shrinking the branch fan and shrinking the bound. Counts
map VISITS through `harness-profiles.ts`'s shared `countingDE`, so its
numbers are
comparable 1:1 with the beam and grid sheets rather than with raw branch
arithmetic.

MEASURED VERDICT: factor A (apps/call, branch fan-out) dominates, not
factor B (steps/ray) — apps/call spans ~5.8 to ~275 across systems
(~47x) while steps/ray spans only ~3.8 to ~17.0 (~4.5x), confirming
the brief's branch-and-bound-first order. mandelboxKifs measures
~17.3k branch evaluations per DE call, ~98.7k per ray, matching the
brief's back-of-envelope estimate to within an order of magnitude.
The branch-and-bound follow-up's finer per-transform counter confirmed this
EXACTLY (1.000x against the apps x branch-fan-out reconstruction),
and found the counting Proxy itself expensive enough (~86x slower on
mandelboxKifs) to force a hard wall-clock cap into the harness's own
ray loops.

### lens-branch-cost

The heavy-lens class, and both halves of its own hypothesis came back
wrong. Branch survival through `descendLens`'s three value-exact prunes is 5.5%
(archetype) / 8.4% (the user's field class) of 81, not "most", and per EVAL
the field class costs only ~1.4x the archetype (262 vs 195 transforms) —
which cannot explain a ~15x/ray field gap, so the rest is framing and ray
count, with exhaustion ZERO at every framing tested. BEST-FIRST BRANCH
ORDERING WAS IMPLEMENTED AND REVERTED: it cut core descents/call 4.46 ->
2.26 and 6.83 -> 5.94 and was worth 9-15% of CPU wall, but measured a
1.46-1.54x REGRESSION on real Iris — the same trade the fold descent's
stage-2 B&B lost one level down. The remaining prize needs a stronger
IN-BALL certificate, not a cheaper route to the existing one.

### surface-grid-cost

The grid build-cost measurement: what a `buildSurfaceGrid` enter actually
costs on a pure-fold system, where every descent level fans one visited map
into 27/3/81 branches. It is why `surfaceGridEstimator` picks `"plain"` for
fold systems and `"refined"` for affine, and why the worker sizes its own
resolution off
a measured pilot slab. Rows whose PROJECTION past resolution 32 exceeds
240s print the projection instead of spending the minutes — which answers
the "does this take minutes" question without paying it.

MEASURED VERDICT: real in direction, not magnitude — mandelboxKifs
costs 55.8s refined vs 37.5s plain at 64^3 (~1.5x, tracking the
visit-count ratio), the 2-map fold pairs 0.3-13.4s with plain and
refined within noise, affine presets 0.13-0.29s. Floor quality is
estimator-invariant in practice (positive-floor fraction within ~0.6
points, median floor within ~0.7%R at every resolution), and
per-cell cost spans ~40x across systems, tracking descent depth plus
branch count rather than fold-kind alone.

### fold-phantom

The acceptance-eps fix's NEGATIVE CONTROL, kept for exactly that. The
suspect was `descendFold`'s region floors: a mixed affine+fold system evicts
in-sphere tuples constantly, and a folded near-zero floor in a genuine void
would put a sphere tracer onto the fold's own validity plane — a rendered
box face that is not attractor. The oracle pins CLEAN on every probe here,
so the mechanism was elsewhere (tier-scaled hit acceptance, the acceptance-eps
fix), and the sheet stays because a future regression that IS a true DE
plateau hit will fire in it.

### fold-radii-seam

The deferred-teardown crash hunt's exoneration of the authored fold
lengths. Across the whole admissible band and both box-limit extremes every
DE value is
finite, the bounding radius never moves off 1.77, per-eval cost stays
inside a factor of ~10 with no trend toward the seam, and `maxDepth`
saturates politely at 128 from `mR/fR ~ 0.73` down. The real defect was a
synchronous `device.destroy()` under an in-flight compute frame; this sheet
is the record of why the radii were ruled out on the way to it, plus a map
of the eligibility seam's exact arithmetic.

### erosion-repro

The eroded-detail bug, and it drove the shipped fix. The DE, the cutoff and
sphere-floor exits
and the grid floors are all sound (0 violations in 14k+ cell samples, 0
cutoff-contract mismatches); the erosion is pure MARCH-BUDGET EXHAUSTION,
because the skip loop charged every cheap grid skip against the same
96-step budget as a full descent and starved exactly the rays that thread
gaps or graze faces. Sizing the fix here took the worst-pose loss from
44/5508 true hits to 0 on sierpinski and 65/24418 to 5 on menger:
`SURFACE_GRID_SKIP_CAP` 256 as its own whole-ray cap plus a full-tier march
budget of 160.

### balloon-inversion

The balloon spike's sheet: is the balloon's inverted union marchable with the
SHIPPED estimators untouched? Its reference distance to the ECHO goes
through inversion's exact distortion identity rather than through inverted
f32 samples (inverting them would amplify their storage rounding by the
local conformal factor), and section 0 pins that identity against directly
inverted f64 points so the wrapper and its own reference cannot share a
bug.

MEASURED VERDICT: PROCEED — 0 off-set conservativeness violations
across 36 rows (6 systems x 3 R regimes x 2 estimators), provenance
(sampleMax/rho) holding 0.95-0.96 at 37x the ball probe's own
density, and erosion that TRANSPORTS rather than amplifies (the
shell term matches the un-inverted outer decile's own tail
everywhere). The one violation ever seen (a dev-run mandelboxKifs
refined tail) traced to the plain field rather than the balloon, and
reproduced unmodified on `surface-beam.harness.ts`. Conservative at every R
measured — the verdict
`balloon-de.ts` ships on.

Section (4) answers a different question: re-enabling the
empty-space grid in balloon mode (shipped OFF) skips 18.1-31.1%
of a march's FRACTAL-term steps at res 64 across the four admitted measured
systems, realizing 48.7-71.1% of
what the identical grid buys the plain march over the same rays —
the SHELL term (10.7-27.5%, a second grid read plus a rescale) is a
real but separate, uncosted opportunity. The corrected origin-visible grid
radius refuses spherefold at rest; its diagnostic grid has thousands of
unsafe floors. Safety holds on every admitted grid: under the correct
per-cell sufficient condition
(`floor + cellRadius <= distToShellBound`), 0 violations over
118k-140k positive-floor cells at res 64 (13k-18k at res 32), 51-61%
margin at the tightest cell.

### solid-balloon

The Solid arm's acceptance sheet: it voxelizes the attractor once, samples the
same packed RGBA8 field at the source and inverted queries, and prices the
far-horizon march without ever constructing an echo grid. The centre sweep uses
the app's 3D/4D routing, seeded bounds/accumulation, production RGBA8 pack and
WebGL-coordinate trilinear alpha, probed at the one sphere every renderer
inverts through (`balloon-ball.ts`).

MEASURED VERDICT at 192³ / 20M iterations / 500k cloud points: the packed grid
refuses sixteen shipped cases at the default 0.30 threshold. In 3D: barnsley
0.32243, spongeOfFerns 0.30794, mandelboxRings 0.99333, and foldChain,
foldChainFlower and foldChainGear at 0.42143. At the 4D origin: pentatope,
swirlPentatope, tiledPentatope, mirroredLattice4 and pentatopePinwheel 0.69202,
doubleRotation 0.53023, woodGrain 0.99276, sixteenCell 0.87384, hyperkifs
0.61052 and hopfBloom 0.75818. Every other shipped preset was admitted;
juliaPinwheel was the closest at 0.29082, then foldChainBoulder at 0.27356.
The cloud's bounding-box centre, probed before the renderers shared one sphere,
answered differently in 3D: it refused pyramid (0.50764), dyedSpiral (0.48610),
juliaPinwheel (0.33586) and gearworks (0.61583), all now admitted, and admitted
barnsley (0.08827) and spongeOfFerns (0.08644), now just over the threshold.
This is a live-grid refusal,
not permanent preset metadata: log normalization and threshold edits can move
the boundary.

The same sheet settles the density weight instead of copying a point-cloud dim
constant. At the 0.5× in-frame gate, strict shell-attributed coverage for weights
0.35 / 0.5 / 0.75 / 1.0 was 4.8 / 17.4 / 20.2 / 21.4% on default 3D and 0 /
6.9 / 50.5 / 55.9% on hyperfern 4D. Weight 1.0 is the most legible candidate and
the only one that preserves the source isovalue; lower weights change the echo
geometry to an effective threshold of `threshold / weight` rather than merely
dimming it.

At the shipped 1.6× radius, 64×48 matched rays over production 192³/20M grids
priced the legacy-primary-plus-echo march at a 10.79× analytic loop ceiling,
29.09× mean steps and 16.13× bounded texture fetches on default 3D; hyperfern
4D measured 8.31× / 9.56× / 6.75×. The larger mean ratio is real: an off-box
ray costs zero steps while the echo horizon covers every pixel. The sheet also
guards the implementation split that made the union honest: the primary AABB
arm retains the legacy interval, step count, jitter phase, and identical in-box
sample result, and lost zero matched source hits; only the echo arm pays the
ten-rho horizon.

A separate current-shader browser check at 192³/20M and 640×480 (adaptive
resolution off) measured median forced-redraw-plus-canvas-readback times of
267.5 ms off and 5448.9 ms on, or 20.37×, over three post-warmup samples per
arm. It compiled and rendered without page, console, or shader errors in
Chromium WebGL2, but used SwiftShader: treat it as a software-rasterizer stress
result and conservative wall-time bound, not representative GPU performance.

### aff4-order-cpu

The 4D kernel-cost attribution sheet, and it closed the question. The 4D
kaleidoscope's cost growth over ORDER is ALGORITHMIC, not a kernel
realization: CPU mean/query normalized to order 1 reads affine4 x1.8 / x4.9
/ x6.4 / x13.5 at orders 2/3/4/6 against the GPU's measured x14.4, and
fold4 x4.5 / x12.7 / x24.7 / x58.9 against the GPU's x76.4 — far above the
6x naive sweep-work ratio, with the p95 curve shifting the same way, so
SIMD max-over-lanes adds little. Nothing kernel-shaped is left to chase;
the residual app-level gap is the arms' march loops.

### slice-cost

The off-centre-slice measurement, and it answers a question
`surface-de-4d.ts` had carried open since the 4D spike minted THE SLICE
CAVEAT. Measured against a 600k-point
chaos-game GROUND TRUTH rather than against another bound, the slice
penalty `dist4 / dist3(slab)` reads p50 0.91 -> 0.82 across `plain4`'s whole
`w0` sweep and 0.94 -> 0.85 across `kaleido4`'s, with p10 0.58-0.83
throughout and the medians moving at most 0.03 when the truth slab shrinks
4x. The 4D distance is already ~90% of the in-slice distance AT EVERY
OFFSET — the estimator's own conservativeness is three times larger and
just as flat (`DE / dist4` 0.66-0.72). The march agrees: steps/ray
2.04-2.17 and 2.42-2.86 across the sweep with ZERO exhausted rays at every
row. So the reported 20-40x cliff is not DE looseness, and the slice-aware
certificate written for it — chains carrying the pulled-back slice normal,
off-slab branches dropped, the rest priced against the disc the slab cuts —
was measured at ~10% fewer march steps for 1.4-2.4x the work per
evaluation and NOT shipped. Its app-level half is
`scripts/slice-cliff.probe.mjs`.

### condensation-surface

The Gearworks condensation surface's visual proof, rendered entirely through
the SHIPPED estimators: `buildSurfaceDE`/`estimateDistanceRefined` in 3D and
`buildSurfaceDE4`/`estimateDistance4` at the exact w=0 point slice in 4D,
over the condensation depth band's three arms (all levels / root 0 /
levels 1-2), with no private estimator and no second marcher.

VISUAL VERDICT (2026-08-25): condensation reads — 3D coverage
23.6/22.1/22.0% and 4D 24.6/23.9/23.8% at 196px, zero exhausted rays at 700
steps. ROOT isolates the posed master cog, LEVELS 1-2 its first recursive
cog images at the tetrahedron cells, ALL their recursive closure; the 4D
embedded-solid slice resolves the same distinctions including gear holes and
tooth silhouettes, not a w-extruded slab.

### surface-morph-path

The measurement behind continuous-motion Surface block legs
(`src/app/surface-block-leg.ts`): of the leg paths a timeline block can
author, how many one live Surface session draws IN PLACE, why the rest
refuse, and what the pre-flight costs. The pool is the 64 presets with no
subject block, schedule, tiling or trap; 49 route with compute available, 9
of them compute-only. Each leg is cut at k / 32 and judged once per engine,
under that engine's machine fact. COMPUTE (compute available) compares the
session plan shape at every sample against `surfaceComputeSessionShapeMismatch`.
WEBGL ARMS (no compute) installs ONE material on the departure and
retargets it in place onto every sample, in path order, through the
tracers' `retarget*` calls: a dry run of playback. Targets are classic
throughout (no balloon, floor, lighting, finishes or tiling). Slots key on
`ifsShadeSlots`, never bare `de.maps`: on a condensation system the latter
is short by its base emitters, and the WebGL packer throws. PLACEMENTS
follows the floor's height (the placement ball's bottom) along the legs
compute draws in place, as a session install would place it from each
frame's DE alone (BEFORE) and as `surfaceLegPlacementBall` places it
(AFTER). A jump is an adjacent-sample step over 1% of R and over four
times the lerp's own step.

MEASURED VERDICT (2026-12-06, CPU-side only):

- EDIT PAIRS, the authoring case (each preset against two nudged copies at
  10%, 25% and 50% of the edit scale), always draw in place. Every leg whose
  ends share a route kind holds ONE program on compute: 96/96, 95/95 and
  92/92. On WebGL it holds on every leg whose departure WebGL can draw at
  all (78, 77, 76 legs). The remainder is exactly the compute-only
  departures: 4D escape chains, 4D folds, and hyperMenger's 48 maps.
- PRESET PAIRS (1176; 887 change kind at the ends; 289 same-kind) mostly
  refuse in the CHEAP rules. The path leaves Surface (a blended map or
  final transform that "uses variations", which the IFS route refuses).
  The descent record count changes (78 ifs, 28 ifs4, 15 escape, 6 escape4:
  the weight-0 pop). Or the kind flips: mandelboxClassic -> mandelboxCube
  is one Mandelbox map whose scale goes from 2 to -1.5 and crosses zero,
  where the map contracts and the IFS route takes it for k = 17-20. The
  cheap rules admit 23 pairs on compute and 18 on WebGL; the program holds
  on 20 and 15. The WebGL set is the compute set minus its five
  compute-only pairs. The three refusals are the SAME gearworks
  condensation pairs on both engines (compute: the march kernel's source;
  WebGL: the condensation shapes).
- COSTS: the cheap pre-flight is 0.1-2.8 ms per leg across two runs
  (mandelboxKifs the dearest). The full one is 8 ms (escape, bulb), 152 ms
  (default) and 1.86 s (mandelboxKifs), on either engine. Each sample
  builds a DE (55 ms on the KIFS, 4.3 on default), while the program itself
  is cheap: compute plan 0.06-0.24 ms; WebGL install 0.8-3.2 ms, then 4-18
  µs per retarget. So the cheap rules run at leg launch and the program
  check at play start or in a worker. PLAYBACK's per-frame cost is the
  blended system's DE build, not the retarget.
- PLACEMENTS: BEFORE, the 3D floor jumps on 5 of 7 preset legs and on
  6/38, 12/37 and 17/36 edit legs (worst 17.9%, 12.3%, 25.4% and 22.2% of
  R), wherever adjacent frames' bounds choose differently. AFTER, placed
  about the lerped centre over each frame's enclosure certified there, it
  jumps on 0, 0, 1 and 1 legs (worst 2.5%, the lerp's own step, then 0.3%,
  1.3% and 1.8%). It grows past the lerp by at most 1.7% of R, and every
  placement encloses its frame (the endpoints, which are the keyframes'
  own balls, to the probe's float32 storage). The 4D, escape and bulb
  balls were already origin-centred, so their only steps are the frame's
  own radius: at most 1.9%, on woodGrain's 4D edits. Traced along
  woodGrain #0 at 0.5, where the edit moves no weight and the probe's map
  choices are fixed, that radius still steps by 1.2-1.7% at three samples.
  It follows the probe's extremes; there is no choice of ball to remove. A
  first version chose between each frame's two bound candidates and only
  halved the 3D jumps (edits at 0.5: 17 -> 8 legs, worst 22.2% -> 15.7%),
  because the Ritter fit's own jumps survive any choice between them.
- SET PATH (2026-12-07; `morph.ts`'s `setAdmissibleEnds` through
  `surfaceBlockLegPath`, the ifs and ifs4 kinds only): the preset pairs
  drawn in place go from 20 to 79 on compute and from 15 to 67 on WebGL,
  and no pair admitted classically is lost. Every lift is a map-count
  change, the classic path's weight-0 pop: 31 ifs and 28 ifs4 on compute,
  31 and 21 on WebGL. The edit pairs change no map count and are
  unchanged. The FOLD half lifts nothing: a fold appearing at one end
  changes the program, so those pairs still refuse (compute: the march
  kernel's source, 39 ifs and 25 ifs4; WebGL: the fold lens appearing or
  going, 30, and the fold frontier against the affine ladders, 9). The
  player therefore pre-checks the set path's program, and such a leg ENTERS
  its session once on the path's departure end (`surfaceBlockLegEntryEnd`).
  The lifted legs' placements: 1 jump in 31 ifs
  legs (worst step 1.67% of R, growth 0.98%) and none in 28 ifs4 legs, but
  growth reaches 36% of R on doubleRotation -> woodGrain, whose step
  (8.96%) is under four times the lerp's (3.05%). RE-MEASURED the same day
  after the admission's exact flat-crossing rule
  (`surfaceBlockLegFlatCrossings`): the first run read 84 and 72, 36 ifs
  lifts on each engine, and 42 / 32 / 10 fold refusals. The difference is
  11 ifs set-path legs on each engine (e.g. menger -> chiral, chiral ->
  fourFinishes) whose Y scale changes sign: the sampled rule admitted the 5
  whose zero falls between two of the k / 32 samples, and the player drew
  near-flat frames there. All 11 now refuse as a map going flat. On the
  classic path the same rule refuses 50 preset pairs (32 + 16 + 2 ifs),
  every one already refused by another rule there, so the classic counts
  stand.
- ENTERED (2026-12-07): each set-path leg whose program refuses at an
  INTERIOR sample (the player prices one between-sample) judged again from
  the entry end. In place after the entry: compute 36 of 39 ifs and 6 of 8
  ifs4, WebGL 36 of 39 ifs (27 fold lens, 9 descent core). Still refused
  after it, the same refusal class: 3 ifs on each engine (e.g.
  mandelboxKifs -> fourFinishes) and 2 compute ifs4 (e.g. twistedSponge4
  -> hyperkifs); the player meets those mid-leg and re-enters on the
  arrival. The other 17 compute ifs4 program refusals are at the landing
  alone, a fold retiring, which the mid-leg fallback already draws. Preset
  pairs in place on compute: 79 -> 121 (the first run's 84 -> 129 counted
  the flat-crossing legs above). The player enters on compute only:
  on WebGL the entry end is too slow to trace (`docs/modules/app-runtime.md`,
  the block player). The edit pairs change no structure and enter nothing.

## The surface finish's sheet

### finish-pattern

The pre-wire refusal gate for the replacement hybrid coordinate stack. The
old result remains useful but narrow: using `rings` directly as Wood's macro
coordinate produced 74-79% ordinary-view edges and read as corrosion. The
accepted V3 prototype instead makes material identity object-attached: Wood
uses cylindrical latewood plus longitudinal grain, Marble uses sparse
non-periodic macro veins plus one dominant flowing detail vein and softly
gated mineral branches, and Strata uses plateau beds and narrow seams. A
source-space footprint selects and crossfades completed outputs from dyadic,
material-specific detail octaves. Deterministic p03/p97 `sheets`
calibration can bend those coherent fields by at most 0.08-0.10 of one cycle;
it never becomes the texture itself, and a degenerate span disables the warp.
Macro-only and world-space controls expose the expected zoom plateau.

Every run writes labeled diagnostics and a JSON manifest under a run-specific
`scripts/out/finish-pattern-<run>/` directory and refuses to overwrite it.
The legacy V3 CPU harness can reproduce its historical five-reviewer evidence:
its blinded decks are default-off and require a separate all-system 288 px hero
run that names a prior passing machine run. The current release decision uses
the production-browser owner gate documented below.
Geometry is cached once per system/rung, so the 28 material/control panels per
system cost only four CPU marches. The lighting-independent metric is
pre-lighting albedo-luminance residual; its edge and box-pyramid energy
calculations keep disconnected source-space components separate instead of
calling a geometry seam pattern speckle.

V2 MACHINE VERDICT (`20260821-hybrid-v2`, 96 px ladders): PROCEED to the human
semantic gate. Menger (affine), mandelbox-pair (fold), and a Menger affine
final lens render every Wood/Marble/Strata 1x/4x/16x/64x rung with zero
exhausted rays. The unchanged all-rung contract measures 9.3-34.9% residual
edge density (allowed 8-45%), 12.1-58.0% fine energy (ceiling 60%), and
27.3-66.8% 4-16 px energy (floor 25%). The weakest rung-to-rung residual
variance retention is 0.602 and the weakest 64x/1x ratio is 0.671 (required
0.60 and 0.50). Macro/world controls still collapse toward zero variance at
64x while the structured-detail rows retain material-scale variation.

V3 MACHINE VERDICT (`20260821-hybrid-v3-machine`, 96 px ladders): PASS. The
complete unchanged Menger, mandelbox-pair fold, and Menger final-lens matrix
passes every Wood/Marble/Strata rung at 1x/4x/16x/64x with zero exhausted rays.
Residual edge density is 9.3-30.0% (allowed 8-45%), fine energy is 11.4-58.0%
(ceiling 60%), and 4-16 px energy is 27.3-67.8% (floor 25%). The weakest
rung-to-rung residual-variance retention is 0.616 and the weakest 64x/1x
retention is 0.507, above the unchanged 0.60 and 0.50 floors. The passing
machine run emitted no blinded decks.

The historical V3 blinded-review fixtures were rendered at 288 px with one
mask-derived, pattern-independent camera per system. Every fixture had at least
10,000 object pixels, at least 55% object bounding-box width, no clipping, and
zero exhausted rays. Five decks received independent hidden permutations; the
key, unblinded sheet, manifest, and class counts stayed unavailable to those
reviewers until their choices and confidence scores were frozen.

Exact accepted V3 constants live in `src/fractal/surface-pattern.ts` (re-exported
by `finish-pattern-model.ts` for the harness) and the manifest:
Wood/Marble/Strata scales remain 3/1.35/2.6; all families crossfade fully to
structured detail; detail scale multipliers are 1/1.25/1; maximum dyadic octave
is 8; footprint full/off thresholds are 0.009/0.012; and native sheet warp caps
remain 0.08/0.10/0.08 cycles. Marble's detail uses one primary warped vein, a
low-frequency-gated 0.82 branch, a broad cloudy field, and fixed 2.25 ramp
contrast under light gray halo/core factors `[0.80,0.78,0.76]` and
`[0.40,0.43,0.49]`. The scored presentation uses the production shading
function with one fixed neutral studio finish (specular 0.1, shininess 16,
ambient 0.45) for every family and topology. Its fold-only eye/target/frame was
selected from the plain geometry mask and passes 288 px coverage, width,
clipping, and exhaustion checks without changing the machine camera.

Downstream calibration must sample finite native carriers deterministically,
retain p03/p97 low plus inverse-span, and disable spans below 0.02. It must not
replace the object-space Wood/Marble macro coordinates with rings or sheets.
The CPU cost contract remains three value-noise octaves: macro samples cost
48/48/24 lattice hashes and two-sample detail LOD costs 96/96/48 for
Wood/Marble/Strata.

The production coordinate/calibration contract is implemented in
`surface-pattern-frame.ts`, which names the raw-attractor source hit and its
exact reverse-routing order (balloon source, inverse 4D view at
`w0 + sStar*sliceHalfW`, then the affine or winning fold-final inverse).
`SurfaceDE`, `SurfaceDE4`, `EscapeDE`, `BulbDE`, and `EscapeDE4` each carry one
camera-independent `patternCalibration` with the shader-ready order
`(ringsLow, ringsInvSpan, sheetsLow, sheetsInvSpan)`; zero inverse-span is the
only disable bit. IFS builders reuse 256 evenly strided points of their
existing seeded 8192-point raw probe, while forward families use 256 seeded
uniform queries of their existing origin-centred ball. Final lenses therefore
leave calibration exactly unchanged. A dedicated session-entry gate builds a
12-map, depth-100 4D mandelbox system (eight 243-branch Mandelbox maps plus four
81-branch boxfold maps) in about 0.6-0.7 s on the development host and enforces
a 2.5 s developer-host budget, including the existing extent probe. The budget
is measured as CPU work, sampled as min-of-3 widest and min-of-2 reference
windows (a six-map, same-family subset of the preset: four mandelbox plus two
boxfold maps), then normalized by the reference's ~0.26-0.30 s development-host
rate; scheduler preemption, memory-latency, and IPC-flush bursts inflate both
windows together and cancel out of the normalized reading (measured 0.62-0.70 s
quiet, noisy, and under full 120-file parallel load, where the raw widest CPU
reading inflates ~3x), while a fold-path regression hits the widest build but
not the reference. A second assertion pins the widest/reference work ratio
under 2.7 (measured 2.08-2.32 across all run conditions), so a ~1.2x fold-path
regression trips the gate even where the normalized budget still clears. The
whole gate is skipped on the shared coverage runner, where measured contention
inflated the same build to 4.1 s. Its exact finite-coordinate hot
loop uses the shader's `sqrt(sum-of-squares)` length arithmetic. No camera,
rotor, slice, visible radius, or duplicate bound enters calibration.

For comparison, the exact V2 constants were: scales
Wood/Marble/Strata 3/1.35/2.6, three noise octaves, detail scale multipliers
1/2.5/1, maximum dyadic octave 8, footprint full/off thresholds 0.009/0.012,
and native-warp caps 0.08/0.10/0.08 cycles. Macro samples cost 48/48/24 value-
noise lattice hashes; a two-octave detail LOD sample costs 96/96/48. Shader
feasibility therefore remains a downstream budget question, not a claim made
by this CPU gate.

V3 SEMANTIC VERDICT (`20260821-hybrid-v3-review`): PASS. Five fresh reviewers
received independently permuted 288 px lit-only decks after the machine pass.
The strict scorer accepted 43/45 decisions (95.6%, required 80%). Every fold
hero reached 5/5; Menger and final-lens Marble each reached 4/5 with median
confidence 4; all other Wood and Strata heroes reached 5/5 with median
confidence 4 or 5. Thus every hero clears 4/5 and median confidence 3. The
review key names `20260821-hybrid-v3-machine`; deck hashes and exact frozen
responses were stored beside the review manifest in that run's gitignored
artifact directory. They are not implied to be present in a fresh checkout.

HISTORICAL V2 SEMANTIC VERDICT (`20260821-hybrid-v2`): REFUSE. Five fresh reviewers using
independently permuted decks scored 31/45 cards correctly (68.9%, required
80%). Menger and final-lens Wood/Strata each reached 5/5, while Menger and
final-lens Marble each reached only 3/5 and was twice called
noise/corrosion. The fold heroes scored Wood 1/5, Marble 3/5, and Strata 1/5;
the failed answers split among plain, noise/corrosion, and the wrong material.
Per system this is 13/15 Menger, 13/15 final lens, and 5/15 fold. Thus the V2
machine pass is real progress but cannot approve any product family across
the required topology matrix. Exact responses and confidences were preserved
as `review-results.json` beside that historical run manifest; like all
`scripts/out/` contents, that file is external/run-local evidence rather than
a tracked repository artifact.

HISTORICAL V1 SEMANTIC VERDICT (`20260821-hybrid-v1`): REFUSE. Five
independent blinded reviewers scored only 18/45 cards correctly (40%, required
80%). Only cards 01 and 02 reached 4/5 recognition; the remaining per-card
correct counts were 2/5, 0/5, 0/5, 0/5, 2/5, 1/5, and 3/5. The V1 native ramp
also replaced 94% of the family macro at close-up, allowing retained variance
to mask corrosion-like detail. Those results remain evidence and were not
reinterpreted or waived; V2 keeps every numeric threshold unchanged and
requires a fresh blinded semantic verdict.

### pattern-release production-browser gate

`scripts/pattern-release.verify.mjs` is the production proof that follows the
CPU refusal gate. It reuses a healthy preview on port 4173 or starts and owns
one when needed, drives persisted `#v1` documents through the real app at
960×540/DSF 1, waits only for the eight-pass settled latch, and reads the
active session's exact engine, adapter, and terminal-ray census from
`?surfacestate`. A release-eligible run uses `--mode=x11::0` and refuses
software adapters; `--mode=sw` is diagnostic and exits inconclusive even if
its arithmetic passes.

Run candidate camera/pose calibration first:

```bash
npm run verify:pattern-release -- --phase=preflight --mode=x11::0
```

The 32-cell preflight covers 1×, 4×, 16×, and 64× on both engines, including
both 4D slices. Every rung is required because exhaustion is not monotonic as
the camera travels through a self-similar object; endpoint-only evidence once
missed a real 16× grazing-ray cliff. It emits `calibrations.json` only when
every cell has at least 5% object coverage, at least 10,000 eroded interior
pixels, and zero exhausted rays. During calibration,
`--only-hero=affine3|fold3|affine4` runs a bounded single-hero diagnostic but
deliberately cannot emit calibrations. The full machine run consumes the
complete preflight's exact, git-SHA-bound file:

```bash
npm run verify:pattern-release -- \
  --phase=machine \
  --mode=x11::0 \
  --calibrations=scripts/out/pattern-release-<run>/calibrations.json
```

The full hero matrix is 128 settled captures: pattern-none plus
Wood/Marble/Strata at 1×/4×/16×/64× for affine3, base-fold3, and two affine4
slices, on compute and WebGL. Compatibility pairs cover lens/fold-final,
escape, bulb, kaleido4/fold4 refusal, escape4, balloon, LUT, and by-transform
color. Effect-metric contract V2 keeps the 8–45% edge-density and 60% maximum
fine-energy checks at every rung, and applies the anti-speckle midscale floor
at the ordinary 1× view where it was specified. The production normalized
post-light residual uses a 22.5% midscale floor; this replaces the prototype's
25% floor measured on 96px pre-lighting CPU panels. Zoom ladders retain at
least 55% variance rung-to-rung and 50% from 1× to 64×, allowing one bounded
transition dip only when the end-to-end detail recovers.

The verifier compares lighting-normalized signed effect maps, not beauty
frames: correlation must be at least 0.85, effect-mask IoU at least 0.70, and
scalar metrics must agree within 15%. Engine parity is eligible only after
both arms pass the 5%/10,000-pixel coverage gate. The manifest includes the git
SHA, persisted hash and pose, stage, exact active backend, ray census,
threshold version, raw/effect/mask hashes, sheets, parity, and variance
retention.

A real-driver machine pass emits one permuted nine-card blinded owner deck and
a null-valued results template. It never supplies answers or a verdict. Show
the owner only `review-deck-01.png`, the five allowed choices, and the response
template. The key, unblinded sheet, manifest, and class counts remain hidden
until all nine choices, confidence scores, and the explicit owner verdict are
frozen. The verdict is one of `approve`, `request-changes`, or
`downgrade-name`; a downgrade also names the current family and a non-empty
replacement label. Then validate the frozen response with:

```bash
npm run verify:pattern-release-review -- \
  --key=scripts/out/<run>/review/review-key.json \
  --results=/path/to/frozen-review-results.json \
  --out=/path/to/review-score.json
```

The shared validator requires schema 3, the exact run and owner deck, one
response for every card, allowed choices, integer confidence from 1 through 5,
and a complete explicit verdict. Choice accuracy is reported as evidence, not
turned into a synthetic multi-reviewer threshold. Only the owner's explicit
`approve` passes the naming gate. `request-changes` and `downgrade-name` refuse
the current names, and malformed or pending input fails closed. A machine pass
remains pending, never a material-name release verdict, until that blinded
owner decision passes.

### finish-reflection

The reflection half of the "the metal does not look like metal" rejection's
missing instrument. Four verdicts: a fractal is NOT a mirror — a
self-similar surface reflects INCOHERENTLY at rendering resolution (16x
supersampling converges to grey), and the sheet refuted its own first
draft's "returns the environment's mean" (checkerboard vs equal-mean uniform
sky: a flat 85/255); the reflection normal must be FILTERED — widening the
shading normal's tap for the reflection direction alone recovers coherence
(mean luminance unchanged, 25.6/255 of every pixel moves) — but the filter
has a window and fights the tracer, and its pixel-multiple parameterisation
is wrong (the coherence peak moved 8x -> 20x under a 1.53x panel resize), so
the shippable form is a world-space width or Toksvig/LEAN-style variance
filtering; and a tracer TRANSPORTS light, never creates it — on the shipped
dark backdrop three traced bounces moved mean luminance 26.7 -> 23.7, so the
emitting environment (widened sun lobe, radiating floor/sky room) is the
input tracing consumes and comes first, after which one bounce buys
properly-dark recesses (1.0% -> 18.5%) and the per-transform colour transfer
no cheaper approach reaches. Its local shading is pinned `finishShadeTs`-exact
at the shipped constants.

### see-through

What a FRACTIONAL Color > Opacity looks like in Surface: the Menger sponge's
near corner, and one piece of a posed hyper-Menger slice, faded from solid to
gone. In rows A and B the ray goes straight on and no
layers are counted. A first hit on the faded map blends its shaded surface
over the same ray traced again with that map hidden at the root, and a hit a
solid map also covers stays solid. Masking one map per pass, not every faded
map at once, is what keeps two faded maps continuous as either reaches 0.
Shadows blend between the frame lit with the piece and the frame lit without
it. The sheet compares how much a slider value covers: the raw slider (A, 0.5
covers half) against the plot-weight curve the other views use (B, 0.5 covers
a tenth). VERDICT: the owner chose A.

Row C is the shipped recipe at A's curve: the light mean of the frame with the
piece and the frame without it, so no kernel or tracer marches twice
(`surface-opacity.ts`). It differs from A in one place: the piece's own shadow
is not seen through the piece, where A drew it at opacity × (1 − opacity), a
quarter strength at 0.5. There C is brighter: 14,321 of 270,000 bytes differ
by more than 8/255 in 3D (worst 58) and 5,339 in 4D (worst 43). Everywhere
else the two are one picture. The study's opacity 0 differs from the shipped
hidden scene only where the piece touches a solid one: 885 bytes in 3D and
1,260 in 4D, because a ray that meets the contact seam first counts as solid.

### finish-transmission

Audits the current backdrop-only finish against straight-through surface
layers and a rear-image slab warp, using the shared CPU renderer and the
production Menger, Mandelbox, native posed Pentatope/Tesseract and native
4D Mandelbox estimators. A linear-fade control isolates colour-space changes;
removing a hidden opaque sphere proves that continuation actually reads rear
geometry. Budget exhaustion remains unresolved, never a background miss.
The Menger becomes a visible internal lattice, with a more glasslike warped
variant, at substantial continuation-query cost. The sampled clearance scan
and image-space warp are research mechanisms, not qualified production
transport. Sources, measured rows and the optical-solid alternative are in
[`surface-transmission.md`](surface-transmission.md). Outputs live under
`scripts/out/transmission-*` and are regenerated rather than committed.

The layered/world-bending revision adds `transmission-layer-field.harness.ts`
and `transmission-bend.harness.ts`, with contracts and negative qualification
results in [`surface-transmission-revision.md`](surface-transmission-revision.md).
`transmission-bend-tiles.harness.ts` pins irregular crops to untiled RGB and
transport traces, including the posed native 4D scene. This allows
`transmission-readable.mjs` to schedule the same renderer through parallel
workers and resumable outputs. `transmission-primary-review.mjs` reproduces
the current four 512px CPU reference stills. The full 256px CPU motion/control
batch was stopped; the 17px orchestration smoke is not appearance evidence.
`transmission-bend-gpu.mjs` subsequently renders full 512px 3D/4D pairs
and measures the rectangular preview/settled targets on verified hardware.
Its separate `transmission-gpu-review.mjs` page preserves numerical
refusals alongside completed full-size images. Timing scope, allocation
preflight and the remaining qualification limits are recorded in
[`transmission-gpu-images.md`](transmission-gpu-images.md).
The isolated `transmission-prominence-field.harness.ts` candidate bounds
the demonstrated small noise but loses a closely spaced opaque rear under
nearest-distance ownership. `transmission-gpu-divergence.mjs` reproduces
the old Brick ray and localizes its disagreement upstream of optical
transport. Both records remain separate from the displayed material, with
their limits in the revision study.

The owner rejected the full-size layered/bent appearance. The replacement
`transmission-dielectric-solid.harness.ts` checks explicitly closed finite
Menger and native hyper-Menger solids, anchored boundary continuation and
dielectric physics. The scalar and emitted-GPU controls pin the boundary
continuation and optical arithmetic; the initial depth-three full-tree GPU
diagnostic refuses completion.
The coarser depth-two comparison and its residual-replay contract are recorded
in [`surface-dielectric-study.md`](surface-dielectric-study.md). The owner
selected its 3D/4D appearance; the explicit geometry change and production
qualification limits remain.

### finish-pattern-review-score

The blinded owner-review validator's own test harness
(`scripts/finish-pattern-review-score.ts`, the module
`npm run verify:pattern-release-review` executes): it pins the schema-3
fail-closed contract — an explicit owner `approve` passes with recognition
reported as evidence, not turned into a threshold; a pending template
without a frozen verdict is rejected; a `downgrade-name` verdict requires
the named family and a distinct replacement; downgrade metadata on an
approval and duplicate responses are rejected. No measured panels; the
protocol it serves is the `pattern-release production-browser gate` section
above.

### finish-pattern-model

The accepted V3 pattern arithmetic's own executable pin, run through the
compatibility re-export (`scripts/finish-pattern-model.ts` ->
`src/fractal/surface-pattern.ts`) so the prototype evidence and the document
domain cannot acquire separate definitions. It asserts the model's behavior
rather than rendering new panels: deterministic p03/p97 carrier calibration
with clamps and the degenerate-span disable bit, the footprint detail gate's
off/full endpoints, wood's cylindrical axis response and
longitudinal-not-isotropic grain (cross/axial phase-gradient ratio > 5),
marble's sparse core/halo vein fractions and strata's at-least-three
coherent beds, the exact macro/detail crossfade, macro-only ignoring rings
and sheets exactly, `none`/strength-zero exact albedo identities, and
finite in-gamut output across a kind x axis x scale x strength x footprint
grid.

## The Surprise Me generator's sheet

### surprise-residual

The Surprise Me residual: how often a FLAT "Surprise Me" system that
cleared `randomSystem`'s
generation-time quality gate re-probes BELOW `MIN_OCCUPIED_CELLS` on fresh,
independently-seeded streams — the residual a finite-sample gate must have.
It measures the rate rather than ruling on it, so gate tuning can be A/B'd
against numbers; `SEEDS`/`PROBE`/`STREAMS` are env knobs.

## The escape-time family's sheets

### escape-form-sweep

The retired Julia form, still executable — the ORBIT form, not to be
confused with `escape-estimate-form` below.

### escape-estimate-form

The log-form refutation: swapping the fold family to the Böttcher log form
`0.5·|y|·ln|y|/dr` that `bulb-de.ts` and `qjulia-de.ts` use looks like a win
and is not a different bound at all. `log/linear` IS `0.5·ln r`, and an
escaping fold orbit lands just outside the radius-4 bailout ball, so the
ratio is pinned near `0.5·ln 4` — measured p50 0.744-0.819 across seven
fixtures. The control the original observation lacked is `linear x k`, one
constant, and it reproduces the log arm's whole result to within 0.00-0.45
hit points, beating it on `mandelboxCube`. Not boundary-adaptive either —
the near/far decile medians are flat on six of seven. And DIMENSIONALLY
WRONG once the fold's lengths are authorable: the fold family is
uniform-rescale equivariant, so an
estimator must satisfy `DE_λ(λp) = λ·DE(p)`; linear does BIT-EXACTLY, log
measures 44.8% median relative error, worst 107x, because `ln r` needs `r`
dimensionless and a fold's escape is asymptotically linear so the
Green's-function limit never arrives. `bulb-de.ts`/`qjulia-de.ts` differing
from `escape-de.ts` is correct BY CONSTRUCTION, not drift. Its docblock also
carries the live follow-up: the ~0.75 damping is reachable as
`ESCAPE_STEP_SCALE` 0.35 -> ~0.26 plus the acceptance epsilon, but that
re-opens the Mandelbrot-form cost/quality pick rather than winning
anything free.

### escape-chain

The formula chain's shipped cycling estimator, and the rejected per-pass
CHAINING arm beside it.

### hybrid-chain

The CROSS-FAMILY sheet: the prototype that asked whether the escape-time
family composes, now measuring the shipped answer against itself — it
cross-validates `estimateEscapeDistance` on bulb/qsquare chains
BIT-EXACTLY against its own independently-written orbit, and it is where
the power-link work's two verdicts are executable: that cycling dissolves
the power-link stiffness the prediction blocked on, and that the Böttcher
form is boundary-adaptive on a power-dominated chain where the log-form
sweep measured it flat on a fold one.

### chain-speckle

The supersampling and palette-ramp evidence: the speckle is sub-pixel, the
ramp is bottom-heavy.

### escape-trap-geometry

The shape-trap geometry decision: the production estimator ships
`min(escapeSet, trap)`, this sheet keeps the rejected trap-only arm local,
and the rendered sheet draws base / min-union / trap-only over the canonical
Mandelbox and the two-link fold chain with the peace sign and gear. Its
numeric leg compares local shape damping at 1.0 / the production 0.9 / a
stronger 0.7, probing ten fixed directions per check — a hit is an overshoot
witness; a miss is comparative evidence only, not a bound proof.

VERDICT (2026-08-25): ship `min(set, trap)` — union preserves the escape
object and grows legible trapped structure from it (84,386 hits vs base
78,988 vs trap-only 38,494, base and union exhausting zero rays), and
damping 0.9 improves the undamped full-radius comparison (92/74/75 at
1.0/0.9/0.7) without worsening the shipped 0.35 step comparison (44/44/33);
the stronger 0.7 buys nothing that justifies a second safety constant beside
the shared 0.9.

### slab-ball-slack

The segment+ball-slack certificate's verdict, and the sheet whose INSTRUMENT
is the argument: a
BOXFOLD-ONLY system answers a spherefold question, because its two arms are
the two ENDPOINTS of the lift under test — the shipped exact segment IS the
segment+ball-slack state with no mid crossing ever, and `max(0, DE(p) - h)`
IS the same state with the crossing at depth 0, so the gap between them
BRACKETS everything the lift could ever buy.

Verdict NEITHER, keep the refusal: the cheap form is a DILATION and not a
slab — a crisp fractal becomes the bare marching ball at the slider's own
ceiling, 44.4% of rays at 0.0 steps/px — it is FURTHER from the exact slab
than doing nothing on two of four controls, it floats the whole surface
toward the camera rather than adding a rind (mean depth error 16.9-68.8% of
the marching ball against the point query's 0.8-15.2%), and it overcharges
the bound by one to two orders of magnitude through DIRECTION-BLINDNESS (a
true slab costs 0.3-15%, a ball 29-100%). Both forms are SOUND — 0
violations in 9600 checks — which settles nothing. And the threaded design
cannot be justified from outside the descent: its ceiling is reached only
where no mid crossing happens, i.e. on the systems that ALREADY have the
exact slab, while every system it is FOR crosses that branch. Two named
instruments would reopen it.

### slab-adaptive

Continuous subdivision of the original 4D query segment over the existing
point DE, compared with the whole-slab ball relaxation, the shipped segment
oracle, and an exact finite-reflection polyline prototype. Checks analytic
distance bounds and zero-thickness identity, explicitly separates unfinished
queries from hits/misses, and checks all six reflection groups against
independently enumerated point orbits. The shared CPU marcher draws affine,
boxfold-final, Mandelbox-final, A4, A4-with-Mandelbox, and recursive-spherefold
cases.

Verdict (2026-09-12): finite reflection wall splitting has a bounded exact
query representation; generic adaptive queries preserve substantially more
detail than the old dilation but have no small resolution-independent work
cap. Both remain prototypes. Numerical evidence, limits and the production
work still owed are in `surface-slice-thickness.md`; existing slab refusals
are unchanged.

### escape-4d

The 4D chain's own measure-before-building sheet, and the one that
CONTRADICTS a prior record: an earlier sweep took the quaternion square's
`k` component — a `w` TRANSLATION — and found pure EROSION off the `w = 0`
slice, containment 94-98% and a blank frame by `w0 = 0.8`; a `w` ROTATION
reads containment 52-61% and still draws 16% of its rays at `w0 = 1.2`, so
roughly half of every offset slice is a genuinely different cut. That is the
empirical case for the 4D lift, and it is why the shipped 4D presets ROTATE
rather than translate.

Three more results: WHICH LINK carries the rotation decides everything — on
the head link it flattens the set along the rotated axis, x-extent
3.99 -> 1.29, and costs a third of the rays, where a POWER link costs
essentially nothing (47.9% -> 43.7%); a W-PLANE KALEIDOSCOPE has no visible
rosette, its symmetry plane containing `w` rather than lying in the
rendered slice, and is a measurable NO-OP at EVEN order — 1 point of 262144
differs at 2/4/6/8 against ~3700 at 3/5, so a preset authored at order 4
would silently be its 3D twin; and a pose ROTOR can CANCEL the document's
own `w` rotation, handing `mandelboxCube + xw = 1` back exact cube
proportions. Its refuted-in-sheet hypothesis is kept too: the entry-pose
hit drop is NOT sub-pixel structure the 8x settle supersampling would
repay — doubling the panel leaves the gap unchanged.

### bulb-preview

The Mandelbulb oracle's step-scale sweep.

### escape-family-preview

The three estimators side by side.

### qjulia-preview

Companion to `qjulia-beauty` below.

### qjulia-beauty

The quaternion Julia oracle's proof, and the twenty panels that demoted its
own WGSL/GLSL cores and its 4D lift to won't-do.

### flame-depth-lift

The depth lift on real Electric Sheep genomes (a local archive, `GENOMES=`),
through the production CPU flame accumulators: head-on unlifted, head-on
z-lifted, two oblique z-lifted views, and a 4D x–w view with both amounts.
It ASSERTS that the z-lifted head-on histogram equals the unlifted one hit
for hit (the lift's defining property). Record (2026-12-01, seven
generation-247 genomes): exact on all seven; the first run's x–w column
smeared into streaks on two genomes, which found the unpinned-w bug the
4D preparers' w pin now fixes. The look verdict is the owner's.

### flame-inflate

The depth lift's inflate tilts on real Electric Sheep genomes (`GENOMES=`)
through the production CPU preparers and flame accumulators: head-on flat,
head-on and oblique at tilt 0.35, oblique at 0.7, and a 4D x–w view with
both tilts; each tile frames its own robust extent. Its table measures, over
60 genomes, the escape fraction at four tilts beside the same genomes flat,
and the z extent over the xy extent. Record (2026-12-02): escapes 2.50% flat
→ 3.43% at tilt 1.2, worse than flat on at most 2 of 60; median z/xy 0.35
→ 0.98. The first run read z/xy 0.000, which found the flat-lens bug the
lens pass-through now fixes. The look verdict is the owner's. Full table:
`docs/flame-interop.md` "Inflate".

### flame-balloon

The flame balloon echo's histogram-weight decision, measured instead of
copying the Points arm's additive-blend dim constant. Three shipped systems
(tetrahedral, fern, and nonlinear radiolarian) render at weight 0.25 / 0.5 /
1.0 beside an echo-off control, with the same seed, enclosing ball, camera,
palette, and tone map in every column.

MEASURED VERDICT: weight 1.0. Echo-only/source mean-luminance ratios climbed
from 0.85 / 0.51 / 0.69 at weight 0.25, through 0.95 / 0.59 / 0.75 at 0.5,
to 1.04 / 0.67 / 0.78 at 1.0. No candidate produced a near-white pixel and
source-support luminance was effectively unchanged, so halving the deposited
weight bought no highlight safety; one source splat plus one full echo splat
was the clearest and most balanced histogram semantics.

The same sheet measured the Points arm's radial fade against no fade at the
frozen Flame frustum. At the 0.9x comparison radius it touched 0 of 31,570 /
47,031 / 80,000 visible echo samples. At the persisted 1.6x rest radius,
fade-on/off visible mass was 0.987449 / 0.115876 / 1.000000 (tetra / fern /
radiolarian): the fade erased 88.4% of the fern cave wall that still projected
on-screen. A Flame never re-fits its frozen camera, so those deposits cannot
drag bounds; the shipped histogram path deliberately keeps them and drops the
fade.

### julia-flame

The compositions three flame presets were picked from.

### flame-differential

The flame-render fidelity differential over Electric Sheep genomes
(`scripts/flame-differential.harness.ts`). PROVISIONING is durable: flam3
is the distro install (`sudo apt install flam3-utils flam3-palette`, 3.1.1 —
`flam3-cli.ts`'s `SYSTEM_FLAM3_INSTALL`, which the brightness sheet uses
too), the corpus a one-time
`git clone --depth 1 https://github.com/Yuiry-IV/flam3_xml_output ~/src/flam3_xml_output`.
The older ephemeral copies under /tmp/opencode are still used when the
durable ones are absent, and `FLAME_DIFF_*` overrides either. The sheet
skips legs and says where it looked when something is missing. Leg A filters a seeded genome sample through
`decodeFlameFile` (CLEAN = empty warning set, i.e. only what we implement)
and tables the ignored-attribute frequency; leg B renders up to 12 clean
genomes through BOTH renderers at 320x180 / flam3 quality 10 with the
per-genome framing re-fit disclosed as a residual; leg C ladders one fixed
clean genome at 0.25x-16x budgets, MAD to each side's own 64x reference.

MEASURED VERDICT (2026-09-03, seed 860158, 200-genome sample + 3,697-file
cohort top-up): fidelity-first, not patience. Only 12 of 3,879 scanned
genomes (0.3%; the sample-only estimate is 0.5%) import CLEAN — the corpus is
wall-to-wall unimplemented variations (pie 27 genomes, bent2 24, ex 24,
popcorn 24, rings 23, wedge_julia 22, juliascope 21, super_shape 21, pdj 20,
curl 19), which is the variation-shortlist evidence. On the 12 clean paired
renders ours reads consistently SOFTER at the same budget — lit fraction
lower on 9/12, MAD |RGB| 10.4-38.4 (median ~24.2), the two extreme rows
flung-outlier framing blowups of the disclosed re-fit residual — while the
noise ladder reads ours 2.095/1.638/1.157/0.655 vs flam3 3.270/2.216/1.323/
0.707 at 0.25x/1x/4x/16x: flam3 is noisier at every rung, both fall ~3x, so
at equal patience the complaint is the tone/sharpening pipeline and the
framing re-fit, not Monte-Carlo noise.

POST-AFFINE RERUN (2026-09-07, same seed, fresh 200-genome sample, no cohort
top-up): the current renderer imports 2/200 clean. Exhaustively scoring every
five-name batch against the scanner selected `bipolar`, `diamond`, `ex`, `pdj`,
`rings`: 9/200 clean (+7), versus 5/200 for the older pie/bent2/ex/popcorn/rings
shortlist. Sixty-two batches tie at nine; aggregate frequency 102 chooses this
representative rather than pretending the tie has a unique mathematical
winner. The five families therefore ship as one measured batch; rerun the
sheet to regenerate its gitignored manifest rather than committing corpus
output.

FLAM3 BATCH 1 RERUN (2026-12-01, same seed, fresh 200-genome sample, no
top-up, leg B skipped for want of the provisioned flam3): 10/200 clean
(5.0%), up from 9/200; no batch-1 name or parameter remains in any
ignored-attribute list. Batch 1 was ordered on the census corpus, where it
moves 12.5% to 32.8%; this corpus is dominated by names the census ranks
later (pie 27 genomes, bent2 24, popcorn 24, fan2 23, wedge_sph/tangent/blob
22), so one genome is the expected movement here — the second measurement
the epic asked for, disagreeing in size and agreeing in sign. The rerun also
found the sheet's restated copy of the importer's known-attribute set stale
(`rectangles_x`/`rectangles_y` scanned as unimplemented in 9 genomes while
the importer read them; the cross-check missed it because the importer's
warning truncates at eight names). The sheet now imports
`flame-file.ts`'s `KNOWN_XFORM_ATTRS`.

FLAM3 BATCH 2 RERUN (2026-12-01, same seed, fresh 200-genome sample, leg B
skipped for want of the provisioned flam3): 11/200 of the sample clean
(5.5%), up from 10/200; the cohort top-up scanned 34 further files for one
more (12 of 234, 5.1%); importer/scan cross-check 0/1410 mismatches; no
batch-2 name or parameter remains in any ignored-attribute list. The top
of the table is unchanged (pie 27, bent2 24, popcorn 24, fan2 23,
wedge_sph/tangent/blob 22) — names the census ranks after batch 2 — so this
corpus again moves by one genome while the census moves 17.6 points.

LEG B BASELINE (2026-12-01, after flam3 batches 3, 5 and 4; distro flam3
3.1.1, durable corpus; 19/200 clean, so no top-up; 12 pairs at 320x180,
flam3 quality 10 vs our 576,000 iterations): median |diff| MAD 26.96 (range
9.32-57.01). Lit coverage — the haze measured as spread — is ours 59.5%
vs flam3's 41.6% (medians), ours wider in 11 of 12 pairs; the contact sheet
shows our side a soft glow where flam3 draws crisp filaments, and the
|diff| column is mostly that glow. This is the before-number for the flame
density-estimation haze work: a fix should pull the lit-coverage gap and
the MAD down together. Rerun this leg after any change to flame density
estimation or tone mapping.

FLAM3 BATCH 3 RERUN (2026-12-01, same seed, fresh 200-genome sample, leg B
skipped for want of the provisioned flam3): 13/200 clean (6.5%), up from
11/200, which fills the 12-pair cohort without a top-up; importer/scan
cross-check 0/1168 mismatches; no batch-3 name or parameter remains in any
ignored-attribute list. This is the largest move on this corpus so far
(+2), and super_shape (21 genomes), power (17), bent (14) and fan (10) now
show in the implemented-presence line. The top of the ignored table is
still pie 27, bent2 24, popcorn 24, fan2 23, wedge_sph/tangent/blob 22.

FLAM3 BATCH 5 RERUN (2026-12-01, same seed, fresh 200-genome sample, leg B
skipped for want of the provisioned flam3): 16/200 clean (8.0%), up from
13/200; importer/scan cross-check 0/1122 mismatches; no batch-5 name or
parameter remains in any ignored-attribute list. popcorn (24 genomes) leaves
the top of the table, which is now pie 27, bent2 24, fan2 23,
wedge_sph/tangent/blob 22.

FLAM3 BATCH 4 RERUN (2026-12-01, same seed, fresh 200-genome sample, leg B
skipped for want of the provisioned flam3): 19/200 clean (9.5%), up from
16/200; importer/scan cross-check 0/1040 mismatches; no batch-4 name or
parameter remains in any ignored-attribute list. pie, fan2 and blob leave
the top of the table, which is now bent2 24 and wedge_sph 22.

FLAM3 BATCH 6 RERUN (2026-12-01, same seed, fresh 200-genome sample, leg
B run): 25/200 clean (12.5%), up from 19/200 — the largest move on this
corpus so far; importer/scan cross-check 0/936 mismatches; no batch-6 name
or parameter remains in any ignored-attribute list. bent2 (24 genomes),
wedge_sph and tangent (22), blade (21) and conic (20) now show in the
implemented-presence line; the top of the ignored table is now
wedge_julia 22, log/polar2/sech 21, loonie/cell 20. Three of the 12 leg-B
pairs are newly clean through batch 6 (seq_1572814069 wedge_sph,
seq_1573010342 blade, seq_1572746564 bent2) and the contact sheet draws
flam3's object in each; their MADs (35.1, 59.8, 43.2) are the disclosed
framing residual, not a different shape. Cohort medians: lit coverage
ours 46.4% vs flam3's 43.3%, MAD 32.5 — a different cohort from the
scatter baseline below, so not comparable to it.

FLAM3 BATCH 7 RERUN (2026-12-05, same seed, fresh 200-genome sample, leg
B run): 44/200 clean (22.0%), up from 25/200 — the complex-function family
was the corpus's densest missing cluster (log and sech 21 genomes each,
sinh 18, sec/tan/csc 17); importer/scan cross-check 0/828 mismatches; no
batch-7 name remains in any ignored-attribute list. The top of the
ignored table is now wedge_julia 22, polar2 21, loonie and cell 20. Five
of the 12 leg-B pairs are newly clean through batch 7 (seq_1573173702 sec
and csch, seq_1572361465 log, seq_1573144356 sinh, seq_1573202053 cot,
seq_1572653442 exp) and the contact sheet draws flam3's object in each;
the log pair's MAD (46.3) is mostly the disclosed framing re-fit, the
same strands shifted. Cohort medians: lit coverage ours 50.9% vs flam3's
50.8%, MAD 32.6 — again a different cohort, not comparable to earlier
rows.

FLAM3 BATCH 8 RERUN (2026-12-05, same seed, fresh 200-genome sample, leg
B run): 73/200 clean (36.5%), up from 44/200; importer/scan cross-check
0/750 mismatches; no batch-8 name remains in any ignored-attribute list.
The top of the ignored table is now wedge_julia 22, cell 20, modulus 19,
escher 17, whorl and cpow 16. Five of the 12 leg-B pairs carry a batch-8
name (seq_1573196615 butterfly, seq_1572604155 loonie, seq_1572654757 and
seq_1572505305 elliptic, seq_1572805250 polar2) and the contact sheet
draws flam3's object in each; the loonie and polar2 pairs' residual is
the disclosed framing re-fit. Cohort medians: lit coverage ours 53.5% vs
flam3's 54.1%, MAD 29.0 — a different cohort again, not comparable to
earlier rows.

FLAM3 BATCH 9 RERUN (2026-12-05, same seed, fresh 200-genome sample, leg
B run): 101/200 clean (50.5%), up from 73/200; importer/scan cross-check
0/592 mismatches; no batch-9 name or parameter remains in any
ignored-attribute list. The top of the ignored table is now wedge_julia
22, cpow 16, wedge 15. Two of the 12 leg-B pairs carry a batch-9 name
(seq_1572534557 modulus, seq_1572664050 whorl) and the contact sheet draws
flam3's object in both. Cohort medians: lit coverage ours 58.3% vs
flam3's 60.8%, MAD 30.8 — a different cohort again.

FLAM3 BATCH 10 RERUN (2026-12-05, same seed, fresh 200-genome sample, leg
B run): 200/200 clean (100%), up from 101/200; nothing is ignored, so the
importer/scan cross-check has nothing to compare (0/0). Four of the 12
leg-B pairs carry a batch-10 name: seq_1572387634 (lazysusan),
seq_1572872655 (wedge) and seq_1572520882 (wedge_julia) draw flam3's
object at flam3's composition; seq_1572996953 (curve, wedge_julia) draws
the same five-lobed flower, arc and dashed trail but REFRAMED, ours 31.0%
lit against flam3's 16.4% — disclosed residual (1), our probe-fit framing
against the genome's own centre/scale, not a formula difference (both
warps are pinned to flam3's C in the unit tests). Cohort medians: lit
coverage ours 59.7% vs flam3's 62.7%, MAD 23.0.

LEG B AFTER THE FLAM3 SCATTER (2026-12-01, same seed, cohort and flam3 as
the baseline): `adaptiveDownsampleFlame` now spreads each source with
flam3's kernel at its own count's width instead of gathering per output
cell. Lit coverage ours 42.5% vs flam3's 41.6% (medians; baseline 59.5%),
ours wider in 6 of 12 (baseline 11); median MAD 26.27 (baseline 26.96),
range 9.17-58.23. At `FLAME_DIFF_QUALITY=100` (flam3's widths are
count-driven, so quality matters): the gather 59.5% vs flam3's 39.1%, MAD
28.29, wider in 11; the scatter 39.8%, MAD 25.17, wider in 6. The haze is
gone from the contact sheet; the remaining MAD is the disclosed framing and
tone residuals. The isolating prototypes (no DE, flam3 kernel kept as a
gather, log-domain scatter) and what each measured are in
`docs/flame-interop.md`'s density-estimation section.

### flame-brightness

The flam3 `brightness` → `exposure` calibration
(`scripts/flame-brightness.harness.ts`; flam3-render from the distro and an
Electric Sheep corpus directory, default
`~/src/electric_sheep_genomes/ES_gen_247`; skips and says so when either is
missing). Renders clean genomes through flam3-render and our CPU path on
flam3's own camera, density estimation and supersampling off on both sides,
across a brightness × gamma grid, and fits the exposure whose sorted
luminance matches flam3's. Prints per-genome κ (should hold steady across the
grid), the corpus medians of κ·area and κ (the importer's
`FLAM3_BRIGHTNESS_AREA_GAIN` and fallback), and the quantile error of the old
and shipped mappings; writes an ours|flam3 eyeball pair per genome. Shares
the flam3 CLI, PNG decoder and corpus extraction with flame-differential
through `scripts/flam3-cli.ts`.

MEASURED VERDICT (2026-11-30, 15 fitted of 20 clean genomes): form confirmed,
κ·area median 2.31, κ median 0.44, median quantile L1 2.30 best / 18.83 old /
5.00 shipped. Full record: `docs/flame-interop.md` "Brightness".

HIGHLIGHT LEG (`FLAME_BRIGHT_HIGHLIGHT=1`, a second test in the same sheet).
flam3 renders at its own `highlight_power` 0 and 1, with brightness 15 and 40
and a -1 control. Our same histogram is fitted twice (classic clip and
`highlightPower`), each at its own best exposure. It prints the mean |RGB|
over flam3's hot pixels per cell and writes `highlight-manifest.json`.
VERDICT (2026-12-01, DE on, 20 genomes, 14 hot enough): the highlight is
closer in 21/28 cells at each power, with median 32.64 → 26.15 (power 0) and
42.90 → 35.42 (power 1). Full record: `docs/flame-interop.md` "Highlight
power".

DE-ON RE-FIT (2026-12-01, `FLAME_BRIGHT_DE=1`, after the flam3 scatter
replaced the hazy gather; 20 clean genomes, same seed — a DIFFERENT cohort
from 2026-11-30's, since later variation batches made more genomes import
clean). Run beside a DE-off control on the same cohort: DE off 17 fitted,
κ·area median 2.78, κ 0.247, quantile L1 2.88 best / 28.86 old / 5.93
shipped; DE on 18 fitted, κ·area 2.43, κ 0.201, L1 3.94 / 32.96 / 7.26. The
DE-on spread (85,000×) is one degenerate genome (247.09309: too dark to fit
with DE off; with DE on it clears the lit floor only at brightness ≥ 15,
where every fit pins at the exposure sweep's floor, κ = 0). Paired over the
17 genomes fitted both ways, DE ON moves κ·area by a median ×0.953 (range
0.83-1.02): −1.2% exposure at gamma 4. VERDICT: the shipped constants stand.
DE no longer biases the fit — the 5-10× drop that forced the DE-off
calibration was the old gather's haze — and the cohort drift (2.78 vs the
shipped 2.31, +4.7% exposure at gamma 4) sits inside the model's own
measured error (κ·area spread 4.2× across genomes, median κ miss ×1.6), so
re-fitting on it would chase cohort noise.

### flam3-corpus-census

What Electric Sheep genomes ask of the flame renderer
(`scripts/flam3-corpus-census.harness.ts`; corpus `FLAM3_CENSUS_CORPUS`,
default `~/src/electric_sheep_genomes`, a clone of
`github.com/earthbound19/electric_sheep_genomes`; the sheet skips and says
so when it is missing). It holds the one table of flam3 3.1.1's 99
variations with their declared parameter attribute names. Leg 0 checks that
table against every xform attribute in the corpus and fails on an
unclassified one. Leg 1 measures per-xform slot demand (active variations,
declared parameter floats) against the imported `MAX_SLOT_LANES` /
`MAX_SLOT_PARAM_FLOATS` and fails when the maximum xform, or a morph between
two p99.99 xforms, no longer fits. Leg 2 reports the clean fraction against
`VARIATION_TYPES`, the greedy unlock order, raw usage and dominance. Run it
after each flam3 variation batch.

MEASURED (2026-11-30, earthbound19 tip `d14d97d8`, generations
242/243/244/247): 34,548 genomes (34,533 with variations), 354,443
xforms/finalxforms. Slot demand per xform: lanes p50 1, p99 = p99.99 = 5,
max 7; pool floats p50 0, p99 6, p99.9 12, p99.99 14, max 20. No xform
exceeds the 16-lane / 32-float slot. Coverage: 20/99 flam3 variations
implemented, 4,327 genomes (12.5%) clean; greedy unlock 15.0% (fisheye),
17.6 (waves), 20.6 (gaussian_blur), 25.5 (rectangles), 29.7 (blur), 32.8
(cylinder), then hyperbolic, rings2, eyefish, radial_blur, perspective and
exponential reach 50.4% at twelve. Leg 0 settled two table questions. First,
flam3 3.1.1 writes oscilloscope's parameters as `oscilloscope_*` (its
internal field names are `oscope_*`). Second, `secant` (40 genomes),
`move`/`move_x`/`move_y` (42) and `split_shift` (120) occur only in genomes
with no flam3 version stamp and are not flam3 3.1.1 vocabulary. flam3
renders those genomes without them, so the sheet counts them separately and
excludes them from demand and coverage.

FLAM3 BATCH 1 (2026-12-01, same corpus): 26/99 implemented, 11,334 genomes
(32.8%) clean — exactly the greedy curve's sixth step. Slot demand is
unchanged (rectangles' two floats sit inside the measured p99.99 of 14 and
max of 20). Next on the curve: hyperbolic 35.5, rings2 38.1, eyefish 40.9,
radial_blur 44.4, perspective 47.7, exponential 50.4 (batch 2's six).

FLAM3 BATCH 2 (2026-12-01, same corpus): 32/99 implemented, 17,407 genomes
(50.4%) clean — exactly the greedy curve's twelfth step. Slot demand
unchanged (lanes max 7, pool p99.99 14 / max 20; the p99.99 morph pair 10
lanes / 28 floats still fits; no xform over the slot). Next on the curve:
noise 53.0, super_shape 55.7, fan 58.5, power 62.4, bent 67.2, cross 69.8.

FLAM3 BATCH 3 (2026-12-01, same corpus): 38/99 implemented, 24,117 genomes
(69.8%) clean — exactly the greedy curve's eighteenth step. Slot demand
unchanged (lanes max 7; pool p50 0, p99 6, p99.9 12, p99.99 14, max 20; the
p99.99 morph pair 10 lanes / 28 floats still fits). super_shape's six-float
tuple was already counted, because the census charges declared parameters
whether or not a genome writes them, so the 32-float pool needed no
resize. Next on the curve: flower 71.5, blob 73.2, pre_blur 74.9, ngon 76.4,
fan2 78.3, pie 79.9 (batch 4's six).

FLAM3 BATCH 5 (2026-12-01, same corpus), shipped AHEAD of batch 4 because
waves2 is the variation behind the brood genome (electricsheep.247.26977)
that opened the coverage epic: 45/99 implemented, 26,436 genomes (76.6%)
clean. That is off the greedy curve by construction — the curve's 89.2% for
these seven assumes batch 4's six first — and the reordered curve agrees:
batch 4's six now take it to exactly 89.2 (flower 78.7, pre_blur 80.7, fan2
82.7, ngon 84.8, blob 87.2, pie 89.2). Slot demand unchanged (lanes max 7;
pool p99.99 14 / max 20; the p99.99 morph pair 10 lanes / 28 floats still
fits).

FLAM3 BATCH 4 (2026-12-01, same corpus): 51/99 implemented, 30,812 genomes
(89.2%) clean — the greedy curve's thirty-first step, reached with batches 4
and 5 both in. Slot demand as printed is unchanged (lanes max 7; pool p99.99
14 / max 20); the sheet still charges pre_blur as a lane, which the packer
no longer spends, so the true lane demand is at most what it prints. Next
on the curve: rays 89.9, tangent 90.7, blade 91.3, conic 91.8, then a long
tail under 0.3 points each.

FLAM3 BATCH 6 (2026-12-01, same corpus): 59/99 implemented, 31,899 genomes
(92.4%) clean. The batch is the curve's next six (rays, tangent, blade,
conic, split, twintrian: 92.3) plus bent2 and wedge_sph, the two names the
flame-differential corpus ignored most. Slot demand unchanged (lanes max 7;
pool p99.99 14 / max 20; the p99.99 morph pair 10 lanes / 28 floats still
fits). Next on the curve: square 92.5, scry 92.6, sec 92.7, csch 92.7 —
each of the remaining forty under 0.3 points until edisc (+0.9), and
wedge_julia (+0.5), which the differential corpus now ignores most.

FLAM3 BATCH 7 (2026-12-05, same corpus): 73/99 implemented, 32,235 genomes
(93.3%) clean — the complex-function family's fourteen (exp … coth) as one
batch. Slot demand unchanged (lanes max 7; pool p99.99 14 / max 20; the
p99.99 morph pair 10 lanes / 28 floats still fits; the family declares no
parameter). Next on the curve: loonie 93.8, curve 94.0, scry 94.2,
butterfly 94.3, boarders 94.5, auger 94.7, wedge 95.0, then edisc (+0.9 at
twelfth) and wedge_julia (+0.5 at twentieth).

FLAM3 BATCH 8 (2026-12-05, same corpus): 82/99 implemented, 32,744 genomes
(94.8%) clean — square, boarders, butterfly, edisc, elliptic, foci,
loonie, polar2 and scry as one batch. Slot demand unchanged (lanes max 7;
pool p99.99 14 / max 20; the p99.99 morph pair 10 lanes / 28 floats still
fits; the nine declare no parameter). The seventeen left, greedy: mobius
95.3, auger 96.2, curve 96.4, wedge 96.7, popcorn2 96.9, whorl 97.0,
escher 97.2, oscilloscope 97.8, modulus 98.1, stripes 98.3, cell 98.6,
wedge_julia 99.0, flux 99.4, lazysusan 99.7, cpow 100.0, then splits and
separation (no further genome).

FLAM3 BATCH 9 (2026-12-05, same corpus): 89/99 implemented, 33,030 genomes
(95.6%) clean — cell, escher, modulus, splits, stripes, whorl and flux.
Slot demand unchanged: the sheet already charged their declared
parameters (lanes max 7; pool p99.99 14 / max 20; the p99.99 morph pair 10
lanes / 28 floats still fits). The ten left, greedy: mobius 96.2, auger
97.2, oscilloscope 97.6, curve 98.2, wedge_julia 98.7, wedge 99.1,
popcorn2 99.4, lazysusan 99.7, cpow 100.0, separation (no further
genome).

FLAM3 BATCH 10 (2026-12-05, same corpus): 99/99 implemented — every
variation flam3 3.1.1 defines — and all 34,533 genomes that carry a
variation (100.0%) clean; the greedy unlock list is empty. Slot demand is
unchanged and was always charged for these parameters: lanes max 7; pool
p99.99 14 / max 20 of 32 (mobius' eight floats included); no xform over
the slot; the p99.99 morph pair 10 lanes / 28 floats still fits. The only
attributes the corpus still carries that the importer ignores are
non-flam3 ones (split_shift 120 genomes, move/move_x/move_y 42, secant
40).

### flame-estimate-progress

The banded adaptive density-estimate pass's executable record: a seeded thin
800x450 source (2% occupancy, 400x225 output) exercises the shape imported
genomes have — nearly every cell asks the widest kernel and the
empty-footprint skip rarely fires — through `createAdaptiveDownsampleJob`.
It gates byte-identity between banded and one-shot output at band budgets
from one cell to unbounded, plus strict monotonic `done` ending exactly at
`total`, and prints the plan share and throughput for the imported params
(11/0.6/0) and the app defaults (6/0.4/0).

MEASURED VERDICT (2026-09-13, Node 22.23.2, i7-1165G7): with the
occupied-footprint clip in place the pass is 660ms imported / 225ms defaults,
the plan 104ms / 28ms (15.81% / 12.40% of the total, 2540M / 2276M charged
work units per second in the gather), and `done` reaches `total` exactly on
every run. The clip cut the gather ~10x on this fixture (the pre-clip numbers
were 2.19s / 6.68s with an ~8ms plan — 0.36% / 0.12%, 206-212M taps/s — and
the plan is now material, which is why the clipping sheet re-measures it at
app size). The same sheet's development produced
the code's implementation note: a closure-slot read per tap measured ~13% slower and a
flat indexed loop ~5% slower than top-level functions binding their arrays to
locals, which is why `planAdaptiveDownsample`/`runAdaptiveGather` are split
out; at parity (interleaved A/B against a `main` worktree, 6 rounds x 2 param
sets) the min delta was -1.5% to +1.0%.

SCATTER (2026-12-01, Node 22.23.5, i9-9900K): with the flam3 scatter
replacing the gather the same fixture runs 21ms imported / 13ms defaults
(plan 4.1 / 4.0ms; 215M / 154M taps/s), byte-identical banded vs one-shot
at every budget and `done` exactly `total`. The plan/gather paragraphs
above are the gather's record; the scatter keeps the same top-level,
locals-bound shape.

### flame-density-estimate

The occupied-footprint clipping sheet — the measurement behind
`adaptiveDownsampleFlame`'s clipped gather and the app-realistic decision
about the residual pass's home. Per real Electric Sheep genome (four genomes
under `FLAME_ESTIMATE_CORPUS`, decoded through `decodeFlameFile` -> the app's
scene decode -> `prepareChaosGame` -> `accumulateFlame`) it reports the
radius-class histogram, predicted vs charged vs paid taps, plan/gather/pass
times, and output agreement against a frozen pre-change implementation
(`FLAME_ESTIMATE_PRE=1`, the default), plus a dense fully-occupied control.
`PRE=0` skips the frozen arm (minutes per genome at app size) for a cheap
residual-only re-measurement.

MEASURED VERDICT (2026-09-13, Node 22.23.2, i7-1165G7, 960x540/ss3/20M with
the app defaults 6/0.4/0): the clip is exact (0 bucket and tone-byte deltas)
and cuts pass times 4.4-53x (11.7-68.9s -> 0.2-10.0s imported; 1.8-21.3s ->
0.1-3.6s defaults); the bitmap visits 0.10-14.4% of the full rectangle's
taps; the dense control pays +18.5% (505ms vs 426ms). At the app-realistic
1920x950/ss3/20M raster the residual pass is still the longest phase on two
of four genomes (35.11s and 25.67s against 20.32s and 3.79s accumulation;
31-32x the 0.73-1.20s progressive redisplay tick), so the decision moved the
pass off the CPU worker: the GPU compute gather at the `FlameAccumBackend`
seam, with the worker-pool split (caps at this machine's 4 physical cores)
and CPU-only refusal (still dominant) rejected on those numbers. The port
then SHIPPED (see `docs/architecture.md`'s flame section): the app-level
gate is `scripts/flame-adaptive.verify.mjs`, whose GPU arm settles an
imported genome with a 1431ms estimate phase inside the decision's 2000ms
bar against the CPU arm's 15868ms, and the exactness gate is the gpu-bench
adaptive-display agreement leg. The narrative lives in `docs/architecture.md`'s
flame section.

SCATTER COST (2026-12-01, Node 22.23.5, i9-9900K, 1920x950/ss3/20M,
`FLAME_ESTIMATE_PRE=0`, the old clipped gather timed from a `main` worktree
on the same machine): imported params 13.75 / 26.72 / 5.95 / 19.79s ->
0.88 / 1.71 / 0.24 / 0.65s (242/243/244/247, plan 0.14-0.31s of it);
defaults 6/0.4/0 5.07 / 10.90 / 1.55 / 6.40s -> 0.75 / 1.32 / 0.21 /
0.45s; the 5760x2850 fully-occupied control 1614ms -> 1554ms. The scatter
visits occupied sources only, and a dense source reaches one or two output
cells, so the CPU pass is now 16-25x faster at the imported params and
under the decision's ~2s bar on every row — the CPU fallback is no longer
the 13-18x-over-bar path the GPU port was chosen to escape.

### spherefold-radius-sweep

The ratio sweep: the sphere fold's frozen `mR`/`fR` and the box wall, swept
as the
two DIMENSIONLESS RATIOS that survive conjugation — its conjugation-control
arm, exact at IoU 1.000 / relief 0.0000 over a 4x apparatus span, is what
makes the other columns shape differences rather than zooms; verdict: both
ratios are real, and the ONE-SHOT final-transform lens is the most
sensitive role of the three.

A follow-up added four arms where that sheet stopped, its estimator now taking
one parameter record PER LINK and cycling the chain like `runEscapeOrbit`,
wedge fold included, pinned bit-exact on 2-link, 3-link, order-5 and
order-3 systems: a chain DAMPS its own links 3.8-6.4x — the same map alone
against itself as link 0 of three — and the links barely interact
(0.72-0.91x at four of five arms); the BARE sphere fold has no escape-time
object at all, structurally, since without a box fold to bring points back
in the orbit is empty above `|w| ~ 1.2` and a heuristic-invisible smooth
solid below it, so the control runs through the LENS instead — where the
box must be pre-scaled into biting or the two rows agree at IoU exactly
1.000; the kaleidoscope is orthogonal to the ratio; and the ELIGIBILITY
SEAM (`SPHEREFOLD_LIPSCHITZ` IS the magnification ratio, so it moves both
gates) is reached by exactly ONE shipped system — `mandelboxKifs`, 9% away,
`mR` 0.478 instead of 0.500 — while the three escape presets would need
`mR > fR` and all three chains are unreachable at any ratio behind a
box-fold link that expands regardless.

### shapes

The shape library's visual + extent proof: the peace sign, Orbit Ring, gear,
and full mesh catalog plus a union+intersect die-and-ring composition marched
through the shared tracer at `SHAPE_MARCH_SAFETY`, with every sampler splatted
on the same sheet so the two evaluators are judged as one object. Also the home
of the library's fill/reach measurement (`set-extent.ts`'s instrument):
analytic membership uses the exact SDF's sign, while meshes use exact catalog
containment because their conservative distance field intentionally carries a
thin negative pad outside the triangles. The root tsconfig's `rootDir: "src"`
refuses a `src/` test importing from `scripts/`, so the instrument leg lives
here, asserted.

MEASURED VERDICT: the peace sign reads as the icon, Orbit Ring keeps a
clearly open center, the heart notch and crescent bite remain concave, all
twelve snowflake side branches survive, the crystal facets read, the trefoil
shows over/under depth, and every SDF/sampler pair agrees. Renders hit 39.1 /
52.0 / 29.9 / 28.5 / 35.8 / 14.7 / 56.7 / 46.0 / 46.7 / 27.1% of pixels
(peace / orbit / gear / die-and-ring / star / crystal / heart / crescent /
snowflake / trefoil), all with zero exhausted rays. Exact mesh fill / reach /
bound measured star 14.73% / 1.0229 / 1.0385, crystal 13.18% / 1.1155 /
1.1500, heart 24.77% / 1.1447 / 1.1536, crescent 18.28% / 1.0277 / 1.0427,
snowflake 15.71% / 1.0587 / 1.0771, and trefoil 6.16% / 1.0206 / 1.0292.
Peace sign fill 7.36%, reach 1.1195 against bound 1.1200; Orbit Ring fill
22.06%, reach 1.0398 against 1.0400; gear fill 19.99%, reach 1.2495 against
1.2556. The pre-Orbit Lipschitz sweep measured
worst finite-difference Lipschitz 1.000000 for Peace and gear — the gear's
predicted slight seam overshoot does not materialize, because the folded
field's VALUE is continuous across seams (the tooth box is symmetric about
the sector mid-plane); only the gradient direction flips there, which
neither a central difference nor a secant reads as > 1. Sampler cost: 5.93 /
6.34 / 4.58 / 16.32 rng draws per accepted sample (peace / orbit / gear
solid / gear outline), while every mesh costs 4.00.

Peace's torus and capsules overlap deliberately. The shared device
min-index correction was already gated with genuinely
overlapping-sphere fixtures: its corrected 50.3M equal-N SwiftShader run
measured normalized density TV 0.005883 in 3D and 0.005872 in 4D, below the
0.03 gate. Those are correction-algorithm results, not a Peace-specific live
GPU measurement. Focused production tests instead pin the canonical Peace
spec's CPU and packed 3D/4D inputs and exercise its actual junctions against
the corrected CPU distribution: coarse density TV 0.029350 / 0.028950 in
the 3D/4D packed-adjacent mirrors, with 7,369 / 7,258 rejected overlapping
proposals and zero 64-attempt fallbacks. Those deterministic tests are not a
live GPU claim; this sheet provides the actual-spec visual/extent evidence
without repeating the long GPU run.

### voxel-hierarchy-traversal

The Solid max-hierarchy traversal's deterministic work-count sheet: 3,072
matched orthographic rays over sparse islands, a deliberately full dense
volume, and a thin nonlinear warped ring at 192³ / 220 fixed steps. It prices
cell spans 8/16/32 while requiring every accelerated first-hit lattice index to
equal the unaccelerated one.

MEASURED VERDICT: span 16. Sparse and nonlinear combined-fetch ratios were
0.066 and 0.099 of baseline (99.1% / 95.9% of trilinear RGBA8 reads removed),
against span 8's 0.114/0.126 and span 32's 0.074/0.138, with zero mismatches in
all nine rows. The full dense arm hits immediately and is bounded at exactly
one extra nearest R8 read: 3,072 hierarchy plus 3,072 baseline RGBA8 reads.
The companion real-WebGL verifier gates matched production captures and prints
descriptive timing; its recorded 192³ SwiftShader run changed four channels by
one byte and measured 137.20 ms accelerated versus 326.22 ms fallback median
capture latency.

## The sphere-inversion family's sheet

### sphere-inversion

The pre-gate evidence for a Surface family built from iterated sphere
inversions, with its prototype math in `scripts/sphere-inversion-orbit.ts`. It
renders the DEPTH-D SEED ORBIT `O_D` (never the limit set) through
`de-preview.ts` in 3D and native 4D, with Mandelbox cube, B3 tiling and Balloon
comparison panels. The distance is a transported empty-ball bound, marched at
step scale 1.0.

MEASURED VERDICT: a dedicated estimator is required, the 3D half is striking,
and the native 4D half is genuine but less striking.

- **Estimator.** Against the exact explicit orbit (937–3,201 copies, about
  6,000 off-set queries per arrangement, kissing included), the transported
  bound had 0 violations, with p05/p50 of 0.37–0.48 / 0.94–0.96 of the true
  distance. The Bridges 2016 form overshoots on 82–87% of queries by up to
  2.9x at factor 1. At factor 0.08 it costs 33.7 against 13.2 steps/ray and
  fattens every pearl.
- **Exhaustion.** 0.0% of rays on every panel of every sheet.
- **Existing vocabulary.** A spherefold conjugated by its affine and post is
  exactly one fold step. The contractive IFS gate refuses it with or without a
  seed emitter, and the escape chain admits it but draws a tripod spike (reach
  0.029).
- **Exact 4D reductions.**
  - The flat 4D embedding reproduces the 3D object bit for bit (75,937
    queries, byte-identical panel).
  - An identity slice is exactly its in-plane sub-arrangement's 3D orbit (IoU
    1.000).
- **Genuine and passive 4D fixtures**, separated by copy containment, not
  IoU. Genuinely new arrangement comes from the cell24 perforated shell (0.51,
  0.24, 0.00) and tangent tess16 (0.47–0.81). The eight-hypersphere cross8
  mostly erodes its octahedral lace (0.84–1.00).

Full record and the author's assessment for the owner:
`docs/sphere-inversion-family.md`.

### sphere-inversion-4d-search

The native 4D beauty search the gate verdict set as a condition of preset
authoring (`scripts/sphere-inversion-4d-search.harness.ts`, on the same
prototype and `de-preview.ts`). Four rounds at 128 px covered twelve
arrangement families, the 600-cell's seeds and kiss slice, near-identity lace
poses, and lit interior vaults. A 320 px winners sheet then set three subjects
beside the 3D bar.

It adds two image-weighted genuineness columns, because lace has no volume
for the cloud columns to measure:

- the colour difference against the explicit in-plane 3D sub-arrangement
  through the same camera (passive floor 0.2–9.6%);
- the share of copy pixels whose fold word matches the identity pose's
  (erosion test, calibrated at 1.00 on the flat embedding's passive offset).

MEASURED VERDICT: every panel 0.0% exhausted. The 600-cell is the only family
dense enough to survive slicing. Its cut-shell PEARL-WINDOW VAULT meets the 3D
vault bar at genuine poses (word match 0.35–0.44, 38–44% off its 3D
sub-arrangement). Its MEDALLION SPHERE matches the 3D lace shell (0.03–0.68,
27–32%). Its LACE SNOWFLAKES are genuine (0.13–0.36) but read as lace stars
and dust. That subject's striking identity cage is 3D-reducible. The failures
are duoprisms, Hopf necklaces, random S³, both 24-cell orientations, an
in-plane clique with off-plane cutters, and ball seeds generally (the seed's
own slice dominates).

The argument for why slices dust, exact parameters and pose sequences:
`docs/sphere-inversion-family.md` ("Native 4D beauty search").

### sphere-inversion-oracle

The production sphere-inversion estimators
(`src/fractal/sphere-inversion-de.ts` and its 4D twin) against the independent
explicit-orbit oracle (`src/fractal/sphere-inversion-oracle.ts`) at every depth
the oracle affords, plus the stress fixtures where a conservative step is most
likely to fail. About 30 s on one core. Violations are reported per fixture and
per depth, and any one fails the sheet.

MEASURED VERDICT: 0 violations on every row, 3D and 4D; the true distance
converges geometrically with depth; the stride COLLAPSES at kissing cusps
without ever overshooting.

- **Depth sweep** (about 400 off-set queries per row, half uniform and half on
  rays toward pieces at 1e-5..1 of the ray). oct6 r .70 and kissing to D5
  (4,687 pieces), cube8 kissing to D4 (3,201), ico12 .99 to D3 (1,597), the
  cube8 shell to D3, the oct6 vault to D4, tess16 kissing to D3 (3,857),
  cross8 kissing to D4 and the cell24 shell to D2: 0 violations. Estimate/true
  p05 0.26–0.45 and p50 0.64–0.93 at depth >= 2 (1.000 at depth 0 for ball
  seeds, where the bound is the exact seed SDF).
- **Convergence.** The largest drop of the true distance at 120 uniform
  queries when depth D is added falls about 2x per level: oct6 kissing
  0.33/0.14/0.067/0.033/0.018 for D = 1..5, cube8 kissing
  0.35/0.12/0.057/0.029, tess16 0.31/0.099/0.034, cross8
  0.33/0.14/0.061/0.028.
- **Cusps** (rays onto kissing tangency points, 1e-1..1e-7 away; oct6, cube8,
  cross8 at D4, tess16 at D3): 0/300 violations each, ratio p50
  1.8e-4..3.2e-4 and min 4e-9..1.6e-7. Sound, and the reason a ray aimed at a
  cusp creeps.
- **600-cell subjects** (section (c): the pearl-window vault and medallion
  sphere to D2, 14,401 pieces, 60 queries at D2): 0 violations, D2 p05
  0.39–0.40, p50 0.70–0.85. CPU cost at D5: 3.5 / 2.4 us/eval uniform and
  2.7 / 1.5 us/eval near the surface (vault / medallion).
- **Near-tangent generators** (oct6 .999 and .9999, cube8 .9999 at D4, tess16
  .999 at D3): 0 violations, p05 0.26–0.42, p50 0.65–0.80.
- **Narrow openings** (shells crossing .995-kissing generators, queried
  across the openings; oct6 D4, cube8 D3, tess16 D2): 0 violations, p05
  0.69–0.79.

Full record: `docs/sphere-inversion-family.md`'s CPU core section.

### sphere-inversion-sample

The Points sampler's cost (`src/fractal/sphere-inversion-sample.ts`): prepare
time, ns per emitted point over a 200k cloud (median of three, one core),
skipped fraction, patch count and generation histogram, beside the chaos game
on the default preset. Set identity is the unit tests' job, not this sheet's.
About 12 s.

MEASURED VERDICT (this machine, 2026-09-15): the sampler costs 3–42x a
chaos-game iteration (0.10 us), and no row skipped a point. oct6 pearls D8
0.31 us (prepare 1 ms, one patch); ico12 lace shell D6 1.30 us and vault D8
1.97 us (7 ms, 13–14 patches); cell24 shell .98 D5 1.11 us (16 ms); cell600
vault D5 4.22 us and medallion D5 3.07 us (100 ms, 110/122 patches, 107/120
walls); cell600 vault D10 4.32 us (141 ms) — depth barely moves the cost,
because the walk stops early and deep generations hold under 1% of the
samples. The policy that follows is `SPHERE_INVERSION_POINTS_MAX` = 500,000
samples per cloud (about 2.1 s of worker time at the worst subject) and a
cached sampler per block, so a colour or count edit skips the pilot.

### sphere-inversion-gencount

The family's CPU cost AGAINST GENERATOR COUNT
(`scripts/sphere-inversion-gencount.harness.ts`): every registry arrangement,
4 to 120 generators, at the cost probe's representative seeds. Per row it
times one estimator query uniform in the bounding ball and 0.005 off the set
(Points boundary samples pushed out), and the Points sampler's prepare and
per-point cost over 200k, each the median of three runs on one core.

Verdict: the covering tables grow quadratically (21 to 993 balls across 3D)
and the cost does not follow them. Near-set eval is close to linear in `n`
(about 0.16 + 0.011·n µs in 3D, 1.6–1.9 µs at 120); uniform queries grow
about 3× across 3D; Points prepare grows linearly for shells and the
per-point cost follows the seed kind, not `n`. It is the CPU half of
`docs/sphere-inversion-family.md`'s "Cost against generator count"; the GPU
half is the cost probe's `gencount` plan and the bench's timing rows.

### sphere-inversion-glass

`scripts/sphere-inversion-glass.harness.ts` — the CURVED-GLASS look gate.
Renders dielectric glass on the sphere-inversion seed orbit in both
dimensions, through `surface-dielectric.ts` over a prototype signed field the
sheet builds from public calls alone, beside matched opaque controls. Pins the
field three ways (sign against exact membership, clearance against the
explicit orbit, interior stepping), sweeps DEPTH and the declared optical
RESOLUTION, and keeps the refuted `measured`-medium row. Verdict and measured
rows: `docs/sphere-inversion-family.md`'s glass section. Writes
`sphere-inversion-glass-{3d,depth,medium,eps,matched,4d}.png`.

### condensation-glass

`scripts/condensation-glass.harness.ts` — the general curved solid's look
gate: glass on the condensation set of an ordinary IFS over a finite depth
band (`condensation-solid.ts`), rendered through the shared
`glass-preview.ts` renderer beside opaque controls, with a depth sweep and
the word search's nodes per field evaluation. Verdict: sphere and torus
emitters read as glass at every depth (97.6–100% resolved); the gear's
conservative SDF leaves 47.7% unresolved. Record:
`docs/surface-dielectric-transport.md`, "The general curved solid". Writes
`scripts/out/condensation-glass*.png`.

### condensation-glass-app-twin

`scripts/condensation-glass-app-twin.harness.ts` — the curved-solid glass
starters at the app's own camera and 960x540 raster, run through the kernel's
f64 transport twin with the kernel's replay schedule. Verdict: the twin
reproduced the app's pre-fix 90% and its failure mix, so the gap to the look
sheet was not f32, raster, pose or the display estimator. It was two kernel
rules: a forced primary split at silhouette near-misses (a whispering-gallery
TIR orbit that caps) and band crossings taken without a membership flip.
With both fixed the twin resolves 99.94% / 98.24%. `CGT_SPLIT=1` and
`CGT_NOGATE=1` restore each pre-fix rule. Record:
`docs/surface-dielectric-transport.md`, "The resolved-share gap". Prints only.

### sphere-inversion-glass-cost

`scripts/sphere-inversion-glass-cost.harness.ts` — where the curved-glass
transport spends its field evaluations. Traces the `glassPearls` starter
through the f64 transport twin with the kernel's replay schedule and tallies
every signed-field and membership evaluation at the kernel's call count, by
replay pass, query outcome and medium, with an `|f|/eps` histogram. It also
checks the failure-is-final rule's premise, that no trace accepted at a later
pass had failed at an earlier one. Verdict: re-tracing failed traces was 48%
of the work, and most of what remains is the march within 4·eps of a wall.
Its second test is the refuted early stop's record: stopping a trace once
its residual passes the budget changes no outcome and saves 0.4%, and it
barely shortens the chained critical path at 192 px. Its
critical-path line prices three replay schedules per glass hit: in order,
chained on first pending (the pool's pending chain), and fully side by side
(`SIGC_SIZE` sets the raster; 192 approximates the envelope's preview).
Record: `docs/sphere-inversion-family.md`, "The transport's cost" and "Cold
frames". Prints only.

## The space-tiling sheet

### tiling

The space-tiling feature's go/no-go measurement (`scripts/tiling.harness.ts`)
— the executable half of `docs/tiling-contract.md`'s "Evidence owed". One
fixture per group (a3/b3/h3/a4/b4/f4): the shipped polytope gaskets
(octahedronFlake, icosahedronFlake, pentatope, sixteenCellFlake,
twentyFourCellFlake) plus a constructed ALIGNED tetrahedron for a3 (the
shipped sierpinskiTetrahedron's content in the misaligned A3 chamber
measured compact — 100% within 0.25R of the centroid — so its authored clip
was inert), each with an authored chamber clip and measured against the
chamber-content cloud oracle `d(F(q), S_cloud)`.

MEASURED VERDICT: **GO**. Zero overshoot on every fixture (0 violations on
all probe classes at the 1e-9 threshold; exact-class erosion 0), zero
verified false walls (the marcher's own acceptance-gated stop test plus a
dense local oracle — orbits seeded at the folded point — behind every flag),
the fold never expires (max steps 6/9/15/10/16/23 against the proven bounds
6/9/15/10/16/24; 0 cap hits, 0 nulls), all clip renders distinct, and every
legal GLSL combination's emitted source under the 64KB strip bound (243 B
minimum headroom, 16.6KB under the ~80KB Mesa cliff even at the tightest
row). Two disclosures ride the verdict: the a4 pentatope's single 0.01R-proxy
flag is a VERIFIED NEAR-MISS, not a stop (est 0.95%R vs the render's
acceptance 0.97%R at its worst-case ray, content 14.3%R away, dense-verified
— the surface-beam slow-march allowance class at the clip boundary's graze),
and the b4 sixteenCellFlake's clip-cut copies render sub-pixel at 200px (the
B4 chamber's content is compact; the tiled set is real — reach 0.899R — and
its no-clip panel is 16.2% distinct). The sheet also measures the
G-invariance of the shipped gaskets (0.022-0.238R — they are symmetric under
a CONJUGATE of the frozen groups, which is what makes the tiling cut them),
the nearest-copy theorem at fp precision (identity gap 5.1e-7 = the fold's
disclosed epsilon-stop bound), the fold-step distribution and wrapper cost
(0.75-1.20x), and the pre-tiling GLSL headroom for the subsequent tracer work
(largest legal 3D combination 112494 B resolved; the tiling arm's ~2-4KB
resolved growth crosses the tightest rows' strip threshold — benign strip,
the escape+balloon precedent).

### tiling-symmetry

`scripts/tiling-symmetry.harness.ts` qualifies Space tiling over an already
symmetrized attractor in both dimensions, for finite reflection and mirrored
lattice arms. The nearest-copy theorem needs no commuting; independent
explicit images, same-seed point provenance, wall checks and the shared
preview support removing the blanket kaleidoscope refusal. It measures
transport of the existing core's approximation, not an improvement to that
core. Full figures and the legal-combination correction:
`docs/tiling-contract.md`, “Kaleidoscope composition”.

### swirl-lens

`scripts/swirl-lens.harness.ts` qualifies a pure nonlinear final transform
in both dimensions. It retains the original global-segment certificate
experiment and its visible thin-slice failures, then compares fixed geometry
at several resolutions and against a control with the raw hit tolerance.
The admitted path uses a constant all-query inverse bound and divides the
entire march hit epsilon by that same bound. A strength cap and the
160-step budget remain explicit; no loose image-wide threshold hides new
components. Its `SWIRL_MARCH_QUALIFY=1` leg adds the production paired echo
stride at fixed 3D/4D poses, plain and with visible Balloon, at 128/256/512
pixels. Exact matched-raw masks, echo/primary activation and the unchanged
160-step limit gate it. Proof, comparisons and reproduction commands:
[Swirl final transforms in Surface](swirl-surface-lens.md).

### lattice-tiling

The phase-2 route decision (`scripts/lattice-tiling.harness.ts`). An
asymmetric sphere sits wholly inside one canonical cell so its explicit
mirrored and translated infinite orbits are exact, independent truth oracles.
The sheet compares the affine A1 mirror, classic half-open opRep, a
wall-clamped translation and exact translated-neighbour enumeration over
50,000 seeded 3D queries. It also takes the chosen x/z/w fold through an xw
rotor of 0.63 at the off-centre slice `w0 = 0.37`, renders all candidates
through the shared preview marcher, and measures finite observation-ball
occupancy through the shared membership instrument.

MEASURED VERDICT: **SHIP THE MIRROR; DEFER CERTIFIED TRANSLATION; REFUSE
UNCLAMPED OPREP.** The mirror had 0/50,000 overshoots in 3D and 0/20,000 in
the rotated 4D slice (maximum equality error `8.88e-16`). OpRep overshot
12,753/50,000 queries by up to 0.760348. Both translation repairs were sound,
but the wall clamp returned a false zero on all 1,407 seam probes while true
geometry remained at least 0.504497 away. The shared 160px/160-step panels
reported hits / exhausted / evaluations of 5,528 / 0 / 354,799 for the 3D
mirror, 25,600 / 0 / 25,600 for the clamp (every pixel became false wall),
4,101 / 0 / 354,822 for exact translation, and 1,672 / 0 / 306,218 for the 4D
mirror slice. The exact-neighbour prototype pays nine core calls per 3D query;
even the directional exact minimum still needs four in 3D and eight in 4D,
where the mirror needs one after two/three scalar folds.

Within the deliberately finite radius-4 observation ball, 32,768 membership
samples read mirror 0.534058% fill / 3.99910 reach and translation 0.524902% /
3.99449. Those are comparable-local-presence rows, not global extents: both
sets have infinite reach. The preview's radius-ten window is likewise ten
cell half-widths, not evidence for production range.

The 2026-08-31 production-browser cell-scale sweep ran the live Surface path
on verified Mesa Intel Iris Xe at 800x500. Every row was Surface-eligible,
settled, drew, and reported zero page errors; coverage is the screenshot's
non-backdrop share. Values 1.05 and 5 are guard samples outside the exposed
panel endpoints, not additional authoring range.

| Dimension | `cellScale` | Coverage |
| --------- | ----------: | -------: |
| 3D        |        1.05 |    62.4% |
| 3D        |        1.25 |    55.1% |
| 3D        |         1.5 |    49.1% |
| 3D        |           2 |    41.5% |
| 3D        |           3 |    36.5% |
| 3D        |           4 |    34.6% |
| 3D        |           5 |    34.2% |
| 4D        |        1.05 |    41.1% |
| 4D        |        1.25 |    37.7% |
| 4D        |         1.5 |    36.2% |
| 4D        |           2 |    35.6% |
| 4D        |           3 |    34.3% |
| 4D        |           4 |    34.0% |
| 4D        |           5 |    33.8% |

This sweep freezes the panel's 1.25–4 authoring range and 1.5 default in both
dimensions. Presentation extent is a separate renderer-only decision, settled
by the browser sheet below rather than inferred from cell-scale coverage.

Since the carrier shipped, two real-driver gates hold the same verdicts
with the production renderer (all on verified Mesa Intel Iris Xe,
`npm run bench:surface -- --display=:0`): the five lattice carrier frame
legs — 3D inverse, 3D escape, 4D inverse, 4D escape and the 3D inverse with
the ground plane — settled with hit-rate gaps 0.001–0.012 against the
family's tiled CPU oracle through the SAME carrier gate, the plane row's
plane-rate gap 0.012 (GPU 0.535 vs CPU 0.547, 19738 plane terminals), and
the durable browser gate `scripts/surface-lattice.verify.mjs` passed its full
thirteen-row, eight-pass route matrix (3D/4D inverse affine/fold and forward;
every row exposed progress, settled and drew on the expected engine with the
lattice block retained; the 3D fold lens drew 47.48%/47.49% on WebGL/compute
and fold4 drew 33.03% on compute; the untiled/finite/lattice trio differed by
7.67%/25.09%/25.10%; a persisted-document reload reproduced within 4.15%).
The UI gate separately reloads the app's clean Copy Link and
enters/settles/draws its unchanged hash with diagnostic instrumentation.

### lattice-presentation

The production-browser edge sheet
(`scripts/lattice-presentation.verify.mjs`) fixes one camera outside the
largest candidate carrier, classifies ordinary and grazing ray chords from
the analytic sphere intersection, and sweeps hard 8/10/12R windows plus
6/8/9R smoothstep onsets against a 10R carrier. Query-only diagnostics install
each pair without changing the authored hash. The accepted pair is promoted
through 3D/4D inverse and forward fixtures, both engines, ground plane, depth
fog, and real Save PNG downloads at the identical closed-panel camera.

MEASURED VERDICT (2026-08-31, 800x500, verified Mesa Intel Iris Xe): **SHIP A
10R CARRIER WITH 8R->10R BACKDROP COVERAGE.** Hard 8/10/12R coverage was
45.17/47.99/49.02% in WebGL and 45.16/47.99/49.02% in compute. The 6/8/9R
fade candidates covered 45.47/46.10/47.63%; 6R erased nearly everything the
8R hard cut did, while 9R stayed within 0.36 points of the hard 10R edge. The
8R onset kept 0.93 points beyond hard 8R, removed 1.89 points from hard 10R,
and reduced the analytic carrier-edge jump P95 from 48 to 9. Candidate engine
agreement was 0.013-0.014 mean channel delta with no more than 0.028% of
pixels over delta 8. All 22 scene rows passed; promoted draws ranged
15.89-64.78%, 4D inverse cross-engine mask IoU was 1.0, and both ground/fog
pairs changed by mean 14.42 while preserving carrier/plane edge P95s of 9/4
and 4/3. Nine Save PNGs were pixel-identical to the settled live frame; the
compute DoF/radial-background row differed by mean 0.010 with no pixel over
delta 8.

The release matrix composes that visual verdict with the owning lifecycle
gates. `tiling-ui.verify.mjs` passed five settled hardware presets, exact
finite/lattice replacement, both app-copied link arms and malformed-block
recovery. `capture-export.verify.mjs --tiling=a3` passed 15/15 including a
real mid-drain cancel with no download and exact A3 collection encoding.
`surface-teardown.verify.mjs --lens --tiling=a3 --toggleId=__modeExit
--toggles=20 --toggleGapMs=900` survived 20/20 Firefox/Iris compute exits with
the exact block retained. Finally, `surface-fallback.verify.mjs ... fg`
painted the 4D lattice through WebGL with a visible "compute unavailable"
transition and refused the fold-4D lattice with its WebGPU reason.

### point-tiling

The forward-renderer decision sheet (`scripts/point-tiling.harness.ts`) makes
the exact finite-group matrices and mirrored-lattice images locally, with
`enumerateOrbit` and exhaustive cell expansion as independent oracles. It
compares complete-orbit output budgeting, one-image cycling and bounded
acceptance-credit stratification on normalized 64x64 histograms; measures all
six group orders, analytic clipping and stabilizers; and tests 3D/4D lattice
scale extremes plus an adversarial xw rotor and the projected ghost-floor
counterexample.

MEASURED VERDICT (2026-09-01, Node 22): **USE ACCEPTANCE CREDIT WITH A
256-IMAGE POINTS BURST, A 32-IMAGE ACCUMULATION BURST, AND A RAW-SPACE
8R->10R CARRIER.** Canonical acceptance was exactly 1/order. At equal output
work F4 Points retained 98.2% of exhaustive occupancy at normalized L1
0.0484, versus 97.5% / 0.1195 for complete-orbit budgeting and 29.8% / 0.8885
for one-image cycling. The 32-image F4 accumulation row retained 89.5% / L1
0.1551, while credit accounting kept cumulative deposits no greater than
attempts and reduced dense canonical input to one deposit per attempt.

The tight minimum-scale 10R plans contained 97 cells in 3D and 739 in 4D;
one-test lattice CDF stratification retained 68.7% of the exhaustive 4D
occupancy at L1 0.2888. Raw-4D membership changed zero times under rotation
(maximum fade delta `2.78e-15`), while successively wider projected raw-w
windows exposed 9, 17 and 33 visible ghosted cells. Every simple-wall finite
orbit was exactly half its group order and the lattice seam fixture selected
exactly its 39 distinct images. Full formulas, legal combinations, renderer
budgets, empty/underfilled behavior and edit timing are in
`docs/tiling-contract.md` phase 3.

### solid-tiling-4d

The 4D Sampled Solid representation decision sheet
(`scripts/solid-tiling-4d.harness.ts`). `accumulateVoxels4` deposits into a
rotor-projected, w-sliced 3D grid, so 3D Solid's query-space fold cannot be
lifted onto that texture. The sheet reduces five candidates to one
displayed-3D density grid and mass-normalizes every one of them: exhaustive
replication as truth; direct weighted deposition through the shipped 32-image
credit estimator; a Solid-only slice-aware importance selection; a raw-4D
`N^4` canonical volume rendered by a query-space 4D fold with w-taps; and the
refused post-projection displayed-3D fold. Fixture is `pentatope` under A4,
B4, F4 and the shipped `mirroredLattice4` lattice, at an identity pose and a
genuine xw rotation of 0.63 rad at slice centre 0.37.

MEASURED VERDICT (2026-09-01, Node 22): **DEPOSIT BOUNDED PRE-PROJECTION
IMAGES INTO THE UNCHANGED DISPLAYED VOLUME — SHIPPED ESTIMATOR ON THE FINITE
ARMS, A SLICE-AWARE PROPOSAL CDF ON THE LATTICE.** Normalized L1 against
exhaustive replication at the w-mixing pose was 0.1659/0.3213/0.5571/0.0875
for the shipped estimator on A4/B4/F4/lattice and 0.0624/0.1798/0.3297/0.0529
with slice-aware selection, against 0.7392-1.0554 for the raw-4D volume and
1.8241-1.9650 for the post-projection fold. The selected architecture holds
today's 27.0 MB texture and 108.0 MB working set, measures a per-ray fetch
multiplier of 0.968-1.000 against the untiled baseline's 162.64 fetches/ray,
and rebuilds a settled rotor/slice edit at 0.82x-1.28x the untiled restart.

The raw-4D volume is the only candidate that keeps a genuine 4D fold and the
only one that makes rotor and slice edits free — proven pose-independent,
byte-identical between a volume built at one pose and rendered at another —
and it fails anyway: at N = 64 it holds 22,017 occupied cells of 16,777,216
(0.13%), so a 3-plane through it retains 1.43-1.61 of the reference occupancy
on the finite arms and 0.30-0.34 on the lattice, and its w-taps multiply all
seven folded query paths by 24 (finite) or 231 (lattice). Slice-aware
selection on the FINITE arms is better per attempt and not better per second
above A4, and it reaches 3.63x-8.04x attempts in candidate tests. The lattice
arm's 19.20 voxels per content diameter at the frozen 10R carrier misses the
sheet's predeclared floor of 32; the carrier sweep measured 10R/8R/6R/4R at
171/81/33/19 cells and L1 0.0875/0.0873/0.0791/0.0987, so 6R is the first row
that clears the floor and carries the best error — a presentation-policy
decision left open rather than settled by the renderer that wanted it. The
sheet also corrects an inherited figure: canonical finite acceptance is
`1/order` only for a chamber-balanced fixture, and pentatope measured
3.026%/1.955%/0.698% under A4/B4/F4. Full architecture, per-arm policies and
refusals are in `docs/tiling-contract.md`'s 4D Solid representation section.

### flame-tiling-4d

The 4D Flame slice-aware lattice proposal CDF's sheet: whether Solid's
slice-visibility re-weighting transfers to Flame's 2D histogram prior to any
WGSL lift (the 256 KiB plan-cap question is a later phase and deliberately
not measured here). The verdict and its full record are in
`docs/tiling-contract.md`'s "4D Flame lattice proposal: measured refusal"
section: the raw accumulator gain is real, unbiased and cost-free (L1
0.63x/0.72x of shipped), but the proposal is REFUSED on the shipped
tone-mapped display — the off-centre regression is entirely ghost-borne, and
the ghost mass the log-density curve amplifies is flame-authored mass
Solid's display lacks.

### preset-4d-showcase

The six 4D showcase presets' design record — `hopfBloom`, `juliaStrata`,
`pentatopePinwheel` (the first 4D Flame compositions), `turnedShells`,
`brickRosette` and `hyperkifs` — the session that answered "can the 4D half
pay for itself with new presets". It renders the flame trio through
`accumulateFlame4` at the structural palette, the escape pair through the
CPU oracle behind `de-preview.ts`, and prints the acceptance columns the
preset docs quote: the turned-head chain's slice extent 3.16/3.99/3.99
against the flat control's 3.97/3.99/3.99 with the 4-ball fill RISING
0.415% -> 0.476% (a head-link turn trades slice width for `w` depth, the
measured opposite of the power-link turn `hybridChainShells` ships); the
brick's wedge orders, order 2 an EXACT no-op (0/65536 points move), order 3
moving 8.0% and order 4 5.3%; and `hyperkifs`' isotropy, all four extents
±1.09 at maxDepth 100 — the property that makes its slice sweep productive.

It also CORRECTS a prior record's scope: `escape-4d`'s even-order no-op
(1 point of 262144 at orders 2/4/6/8) holds for the near-isotropic chain it
swept, but NOT for the brick — the `xw` turn breaks every per-axis mirror
but the one the wedge order 2 folds across, so higher even orders move
thousands of points. Odd order 3 remains the smallest rosette that is
neither identity nor mirror.

Deliberately NO CPU panel renders `hyperkifs`' picture: the 4D fold descent
costs ~1 ms per query at 16 fold maps, so a full CPU render is tens of
minutes — its picture is a compute-path question, verified once in the
browser (all six presets enter their hinted renderer and settle on the RX
7900 XTX, zero console errors).
