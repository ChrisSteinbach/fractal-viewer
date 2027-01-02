# `surface-compute.ts` — the WebGPU compute surface renderer, in full

This is the full record behind CLAUDE.md's `surface-compute.ts` bullet
(`src/surface/surface-compute.ts`). The bullet in CLAUDE.md is the condensed
routing table and the rules; this document keeps every measured number,
every measurement narrative, and every refuted premise behind it.

The separately retained background sidecar, its nonlinear supersampling
boundary, and the decision not to retain exact re-shading state are recorded in
[`surface-background-layer.md`](surface-background-layer.md).

## Which sessions route here

`surface-compute.ts` is the WebGPU compute renderer for fold-shaped 3D
surface sessions: systems with base-map folds OR a fold FINAL lens
(`deHasFolds(de) || foldFinal`; the DE picks the kernel core and the lens
wrapper, and the first march slice's prior scales by the lens branch count
27/3/81 ÷ 8). Since the escape port it also takes escape-time sessions — the
non-contracting pure-fold map, or the CHAIN of them, that the IFS gate
refuses. Since that port's 4D cut it also takes 4D surface sessions — plain
ones from the cut itself, and every other 4D system since the shade-sizer
width fix.

All of those PREFER compute when an adapter exists: no fold GLSL ever
compiles (the ~25s Mesa link / ~5.7s lens link / i915-preemption entry
hazards never engage), and there is no grid request (gridless by decision,
measured).

FOLD-shaped 4D sessions (4D base-map folds or a 4D fold FINAL, any symmetry
order) are compute-ONLY. The fragment 4D tracer deliberately carries no fold
GLSL, so the eligibility gate refuses entry when compute is unavailable, and
a mid-session compute loss exits the mode with a toast rather than falling
back.

KALEIDOSCOPE 4D (non-fold, order > 1) came here too with the shade-sizer
width fix, so there is no order split left: EVERY 4D session prefers
compute, and the fragment 4D tracer is its fallback arm.

That line moved twice. The 4D cut kept order > 1 on the fragment tracer
because the WGSL sector sweep never settled a 6-minute observation the
fragment arm settled in 10.9s. The 4D kernel-cost investigation exonerated
the kernel — the DE's cost is algorithmically superlinear in order for BOTH
arms (CPU-oracle-matched), and the uniform-maps/refinedCert suspects were
refuted on the extended `--surface-aff4-sweep` leg. The off-centre-slice
investigation then made both arms forceable and re-measured: WebGL 147s
against compute 179s, a 1.2x sitting inside the fragment arm's own
147/444/604s spread, so the rule stood on a null result. The shade-sizer
width fix found what the compute arm was actually spending that time on — a
hit-shade batch width that was its cost model's attribution pivot rather
than anything about the scene — and fixing it moved the row decisively.
MEASURED, real Iris Xe at 1024x640, identity rotor, both arms forced,
`scripts/slice-cliff.probe.mjs --arm=both --slices=0 --settle=1`:

| scene                               | WebGL       | compute    |
| ----------------------------------- | ----------- | ---------- |
| plain4 (3 maps, order 1)            | 11.5 s      | 3.0 s      |
| kaleido4 (2 maps, order 6, twist 1) | **637.5 s** | **53.1 s** |

53.1s is 2.8x faster than the FASTEST run the fragment arm has ever recorded
on that scene and 12x this cell's, with a ~5% run-to-run spread against a 4x
one — no longer a null result in either magnitude or repeatability. First
frame moves the same way, 0.21s against 4.86s. The two arms agree on the
picture: plain 4D measured an object-mask IoU of 0.996 at the 4D cut, and
`scripts/surface-engines.verify.mjs` compares them pixel by pixel after every merge;
both settle the same 8 supersampling passes at `subPixelSample`'s offsets,
which the strip pump and this module share by import.

What the 12x does NOT buy is a cheap scene: kaleido4 is still tens of
seconds, because the DE's superlinear order cost is paid by whichever arm
renders it. That is disclosed by the progress row, never a refusal.

ESCAPE-shaped 4D sessions (a non-flat chain the 4D IFS gate refuses) are
compute-ONLY for the fold-4D reason unchanged: an escape chain IS
fold-shaped, and the fragment 4D tracer carries no forward-orbit GLSL
either, so entry is refused without compute and a mid-session loss exits
with the same toast one family over.

SPHERE-INVERSION sessions (a document carrying the scene-level
`sphereInversion` block, which replaces the transform system as the subject)
route here in BOTH dimensions, on `core:"sphereInv"` (3D) and
`core:"sphereInv4"` (native 4D, rotor/slice per frame like every 4D kind).
They are compute-ONLY in both for now: no fragment arm exists, so the gate
refuses entry without compute and a mid-session loss exits the mode with a
toast instead of falling back to a WebGL tracer that would draw the transform
system. `surface-eligibility.ts`'s `sphereInversionHasFragmentArm` is the one
per-dimension predicate a fragment arm flips (the 3D GLSL arm is planned; 4D
stays compute-only, since the 600-cell tables fit no uniform block). The
session door routes on the gate's own kind rather than re-classifying,
refuses Balloon, holds 4D slice thickness at zero, keeps the explorer's
camera framing (the Points cloud is an exact boundary sample of the same set),
and packs one colour slot per generation (`D + 3`) sharing one material. The
construction is fixed at create: a block change restarts a live session, and
`surfaceComputeForceFrameKey` takes the resolved construction as its second
argument. Full record: `docs/sphere-inversion-gpu.md`.

A TILED session (finite or mirrored-lattice) routes exactly where its
untiled shape routes — the tiling block rides the `SurfaceComputeTarget`
and the frame specs' params packers derive the carrier from it, so the
lattice session marches the presentation carrier (sphere ∩ attractor-y
slab at the frozen 10R window) through the same bounded loop, then fades
coverage from 8R to backdrop in the shared shade entry used by every core,
supersampling pass and capture tile. The lattice camera
frames the canonical cell, never the global lattice, and a lattice
session never requests the empty-space grid (its floors bound the
attractor, not the infinite mirror image).

A CONTINUOUS-MOTION BLOCK keeps its session's route. A block retargets the
installed system in place every frame (`setSystem` here, the scene's
`retargetSurfaceSystem` family on the WebGL arm), and on the WebGL arm it
marches GRIDLESS for its whole life: the grid's floors bound the DE they
were built from, so the retarget drops the grid and refuses late builds.
When playback stops, the block requests the grid again for the system it
ended on, so the settle that follows is gridded.
That made the shapes the WebGL arm takes today (fold-free, unlit, no
optics, at most 24 records) an open question, since that arm's speed was
assumed to lean on the grid. MEASURED on a real RX 7900 XTX (ANGLE/radeonsi
for WebGL, the same card's WebGPU adapter), 1024x640, production build,
quiet baseline, `scripts/surface-block-route.probe.mjs`: one fresh session
per cell, each cell the median of five discrete keyboard orbit steps (a
fresh full render of a moved scene, which every block frame is), the table
the mean of two cells; milliseconds from the keypress to the completed
full-quality settle:

| preset       | WebGL + grid | WebGL gridless | compute |
| ------------ | ------------ | -------------- | ------- |
| default      | 1533         | 1347           | 2200    |
| sierpinski   | 1895         | 1784           | 1943    |
| menger       | 1806         | 2103           | 3066    |
| octahedron   | 1352         | 1139           | 1918    |
| dodecahedron | 1732         | 1857           | 3046    |
| jerusalem    | 1828         | 1803           | 3049    |

Losing the grid moves the WebGL settle by -16% to +16% (gridless is the
faster arm on four of the six), while compute's full-quality frame, the
price class of an export frame, costs 1.09-1.69x the gridless WebGL one. So
a block on these shapes STAYS on WebGL: compute would make every export
frame slower and add a route change at each block boundary. Compute's
preview did complete sooner (130-217 ms against 203-263 ms gridless), but
each arm previews at its own rung, so that column prices a different image
and decides nothing here. Each repeated pair of settles agreed within 8%;
the preview pairs did not (up to 27% apart), and entry, which carries the
first program link, swung up to 2.5x between identical cells, so neither
column is read.

## Ordinary-light boxes

The ordinary WebGPU march and shade programs use the existing box tree for
point queries on admitted 3D and 4D systems. Their color and orbit lookups
match Real light's. When a live compute morph crosses between box and ball
geometry, its intermediate samples keep the live programs. The landing
selects the arrived shape's program, re-entering Surface when needed.

Measured on a quiet RX 7900 XTX in Chromium at 1200×750 with eight samples.
Each row is the median of three runs from pressing Surface to its completed
settle, with the same saved camera and document on both builds.

| View                       | Ball search | Box search | Speedup |
| -------------------------- | ----------: | ---------: | ------: |
| Menger Sponge              |      3.83 s |     2.73 s |   1.40× |
| Menger Sponge, closer view |      5.86 s |     3.73 s |   1.57× |
| Hyper-Menger Sponge        |     16.57 s |     4.02 s |   4.12× |

All six arms finished with zero exhausted rays. The normal-framed 3D run's
separate GPU trace went from a median 1.06 s of settled march and shade work
to 0.33 s. The wall time still exceeds the 2× target in 3D. Fixed march sweeps
of 4, 8 and 16 steps made the box build slower at the same camera. The
ordinary WebGL estimator and its measured map limits are recorded in
[Surface GLSL tracers](surface-glsl-tracers.md#box-shaped-ifs-on-webgpu).

## Targets and cores

`create()` takes a `SurfaceComputeAnyTarget`: the `SurfaceComputeTarget`
union `{kind:"ifs"|"escape"|"bulb"|"escape4"|"ifs4"}` plus the two
sphere-inversion kinds `{kind:"sphereInversion"|"sphereInversion4"}`, which
are neither forward nor descent (`isDescentTarget` names `ifs`/`ifs4`,
`isSphereInversionTarget` the two new kinds). The `kind` picks the kernel
core:

- `ifs4` → affine4 or fold4, off `deHasFolds4` (the 3D `deHasFolds` split
  one dimension up).
- `bulb` → `core:"bulb"`, structurally the escape arm one formula over.
- `escape4` → `core:"escape4"`.

`isForwardTarget` names the THREE forward-orbit kinds (`escape`, `bulb`,
`escape4`) so a branch cannot serve one and miss another. `isFourDTarget`
names the two kinds whose frame spec must carry `view4` (`ifs4` and
`escape4` — `escape4` is in both sets). The params packer and the maps
buffer's layout/existence are the only things that vary by kind; the
bounded march/shade host loop, progressive presents, and failure ladder
stay shared regardless of kind.

`isForwardTarget` no longer means "no maps buffer": both ESCAPE kinds
carry their formula chain on the maps binding, so every maps-shaped
branch names them ahead of the predicate, and `bulb` is the one
bindingless kind left.

The BALLOON and the FLOOR ride an `ifs4` target since their own 4D lifts,
with the 3D arm's own precedence (the two never compile together, and the
balloon wins). No FORWARD kind ever balloons, in either dimension. Escape
and plain-affine `ifs4` targets scale no prior (the forward loop is
phone-cheap, and the pessimistic march prior only errs toward smaller first
slices); fold/lens-shaped `ifs4` targets scale by branch count the way 3D
does. Only the MARCH slice has a prior to scale since the two-term shade
cost model — the shade sizer opens with an empty cost model and a
one-workgroup capacity.

The `ifs4` kind's rotor/slice view is PER-FRAME SPEC STATE (`spec.view4`,
re-read from the scene's `setSurface4View` state at every spec assembly
and repacked per pass — the fragment tracer's live-uniform discipline
carried across the WebGPU seam; a missing `view4` throws), and
`surfaceComputeForceFrameKey` includes the pose so a timeline leg's
rotor/slice glide never re-presents a stale frame.

`SURFACE_ESCAPE` GLSL and the fragment 4D tracer are the fallback arms
(`?surfacegl` / no adapter / device loss), exactly like `SURFACE_FOLD_LENS`;
the render-backend detail vocabulary widened to cover them
(`surfaceWebglDetail`'s param is `computeShaped` now — every 4D system is
compute-shaped).

MEASURED (at the fold-lens compute port, Iris Xe real driver, dev regime):
the fold-FINAL lens archetype previews in 0.94s and settles a full 1280x720
frame in 9.4s (0 exhausted) where the WebGL A/B of the same hash was 43%
settled at 30s; the 81-branch mandelbox field class settles in ~35-55s
(thermally variable) against a 2min+ WebGL grind.

The renderer owns the device (bench acquisition idioms + flame-backend
error taxonomy) and the frame loop.

`create()`'s opts also carry the session's gated finishes: `null` means
classic — today's kernels unchanged — and non-null compiles `finish: true`
and packs the stride-3 shadeMaps. Finishes are compiled at create time, like
colors, rather than read per frame; the frame spec still discloses the finish
list so the offline force-frame memo re-traces a finish-only leg instead of
serving a stale frame.

## Frame decisions and device ownership

`SurfaceComputeRenderer.runFrame` binds one sample's buffers, uploads and
seeds, then drives the sweep, the transport lane and publication in that
order. It owns the cancellation check against the session's current token,
loss latch and teardown request. A progress sink can cancel its own frame.
Returning from it, or from a timestamp map, must check again before any
more work can be staged. The frame stays counted during all of these
waits, including calibration. Only the renderer can destroy the device.

What a frame hands on is handed on with that boundary as a question
(`cancelled`), never as a copy of the state behind it.

The same scheduling code serves 3D and 4D.

- `surface-compute-batches.ts` defines the arithmetic used for work limits,
  capacity, progress and cadence. Existing callers can still import the
  functions and constants from `surface-compute.ts`.
- `SurfaceDispatchSchedule` receives the frame's device limits, pins,
  deadlines and initial cost. A completed fence supplies wall time, the
  calibrated round trip and optional pass times. A presentation supplies
  both endpoints, including the sink. Only the hit model and its lighting
  counterpart carry over between samples of a supersampling job.
- `SurfaceRaySweep` uses that evidence to slice the active list, classify
  returned status words and drain free and hit queues. A plane shades as a
  hit and never enters optical transport. A budget cut drains the group and
  leaves unresolved pixels seeded. Supersession or loss discards the frame.
- `surface-compute-transport.ts` owns the fixed replay batches and adaptive
  pool. The pool reports its next prediction with the result. The renderer
  accepts it only while the same frame owns the session. A running chunk
  keeps its list, pass and slots. Only a pending ray advances its replay
  pass. A speculative result waits for its predecessor.
- `SurfaceComputeSubmissions` submits each dispatch on its own, keeps the
  staged-byte count and closes fence groups. `SurfaceComputeClock` holds the
  session's fence calibration and the pass clock's verdict.
  `SurfaceComputeReadback` maps results back.
- `surface-compute-frame-transport.ts` gives the transport lane its buffers,
  submissions and readbacks.
- `surface-compute-results.ts` presents partial pictures and assembles the
  finished ones. `SurfaceComputeSampleJob` folds a supersampled job's passes.

Separating the scheduling reduced `runFrame` from 2,515 to 1,127 physical
lines and the renderer file from 5,804 to 4,654 code lines by the source-size
test. Separating planning, resources, submission, readback, transport and
publication then brought `runFrame` to 382 physical lines and the file to
935 code lines, under the ordinary limit.

The sweep tests feed a deterministic clock and status words. The renderer
tests also cancel from the first presentation and deliver device loss
followed by teardown with allocation still outstanding.

### Frame comparison on the RX 7900 XTX

Three quiet Chrome runs of `scripts/surface-fence-cost.probe.mjs` per
build and dimension on 27 December 2026, 1280×720, one sample, default
grouping, with `--cover4` for the nonlinear 4D fixture. These are the
settle frame's own durations. The before build is `cf16a390`.

| Fixture      | Before (ms)   | After (ms)    | Dispatches before / after | Fences before / after |
| ------------ | ------------- | ------------- | ------------------------- | --------------------- |
| 3D fold lens | 693, 725, 720 | 682, 680, 694 | 86 / 86                   | 36 / 37               |
| 4D cover     | 432, 409, 428 | 433, 429, 420 | 91 / 91                   | 28 / 28               |

Every run finished with zero active and exhausted rays. All six 3D runs
reported 266,667 hits. The 4D fixture varied between 19,141 and 19,411
hits across launches. Fence grouping depends on measured work and the
next presentation deadline. These short runs establish no speedup.
An exploratory 480×270 run of the original 4D fixture averaged 127 hits
per dispatch and failed the floor check even though the capacity rose
from 64 to 4,096. The comparison above uses the gate's default raster
and unchanged checks. The full hardware Surface benchmark passed with
a quiet baseline.

For a fixed pose, the exposure gate's classic, exposed, saved and
post-save WebGPU PNGs were byte-identical across builds in 3D and 4D.
The transmission export gate's 900×560 Glass Pearls pictures had zero
pixel differences between full and banded output in both dimensions.
Firefox survived 20 mode exits 900 ms apart during a 3D lens session
and another 20 with the 4D nonlinear cover at thickness 0.2.

## The frame loop and batch sizing

March slices are sized from a measured per-ray·step EMA, and `stepsThisPass`
doubles toward 32 whenever a whole sweep fits one slice and that sweep's
costliest dispatch came in under the pass target (the steps ladder's own
section, below, says what it did before it heard that cost). The shade-sizer
width fix priced that half and found it small — 5.8% of a settle before its
own fix, 19.9% after, with the sweep readbacks at 0.06% and ~2% of the
settle in per-dispatch fixed cost — so the EMA's shape is a known, measured,
declined lever rather than an unexamined one. Shade batches are sized in HIT
units (the shading probe's second lesson): terminal rays queue by status —
misses are one background write; hits, and ground-plane PLANE terminals, pay
the probe evals and arrive scanline-CLUSTERED. Batches are predicted from a
two-term cost model — `intercept + n·marginal`, whose whole record is two
sections down — under a slow-trust double/quarter capacity ladder, and the
WIDTH that model asks for is the attribution pivot's rather than the
scene's, which is the width fix's finding and the section after the cost
model's.

The original design doubled capacity in RAY units, which let a run of misses
inflate capacity before a hit band paid for it — that caused five
kernel-confirmed i915 GPU hangs. The fix floors batches at one WORKGROUP,
never one hit: within a workgroup, cost is depth-dominated, so sub-workgroup
batches buy no submission-wall safety. The old 1-hit floor was a one-way
trapdoor — one hit band past the pass target, and every 1-ray batch
re-measures the full per-submission wall as its per-hit cost; the estimate
latches that in, producing ~4 hits/s serialization that reads as a settle
parked forever at a pose-dependent percent. This is the Mesa-25.2.8 settle
"park" (see below). The `?surfacetrace` flag and
`scripts/fold-settle-park.repro.mjs` are that diagnosis' kept instruments.
The cost model's finding is that the SAME trapdoor ran at every width below
the occupancy knee, not only at n=1, and that the fix for it is a cost model
with an intercept rather than a wider floor.

With the workgroup floor, no submission outruns the i915 watchdog.

Shading probes ride a narrow descent (`surfaceComputeShadeDeWidth`): width 4
where the system expands few fold candidates, width 1 where it expands many
(23.8x cheaper shading than the full beam on `mandelboxKifs`). The active list is host-compacted.
Presents are progressive between every bounded piece.

### Compaction reads 4 B per active ray

Host compaction needs exactly one field of the ray state — the status —
and used to get it by reading the ENTIRE `states` buffer back after every
march sweep: 16 B per FRAME ray, whether the active list still held every
ray or a hundred. The march kernel now writes each dispatched ray's
post-pass status to its own SLOT in the list being rebuilt
(`surface-de-gpu.ts`'s `statusOut` flag), and the sweep reads
`4 × |active|` bytes instead.

Three details make it a plain win rather than a trade:

- The kernel writes SLOT-relative (`statusOut[gid]`), so no params field
  moves — the frozen wire is untouched. Each march slice's dispatch
  carries a `copyBufferToBuffer` into the sweep's staging at that slice's
  own offset, riding the SAME submission, so there is no extra submission
  and no extra fence; the sweep still pays exactly one `mapAsync` round
  trip, as it always did. That copy's (small) cost lands inside the
  measured march time, which is where it belongs.
- The `states` buffer loses its MAP_READ staging twin and its COPY_SRC
  usage: nothing reads it back at all now. A frame's per-ray commitment
  fell 44 B → 36 B; the later background-layer output and staging twin
  bring the total back to 44 B (see "Raster limits" below for why the
  device ceiling still does not move).
- The terminal tally (`SurfaceComputeFrame.counts`) is kept as rays LEAVE
  the active list, with `active` the remainder, replacing a final
  whole-buffer scan of a buffer the loop no longer reads. Same numbers,
  including on truncated frames, where the stranded rays counted as
  ACTIVE before and still do.

The gate came free. `gpu-bench`'s leg B (`runSurfaceComputeFrameLeg` and
its escape/plane/4D siblings) drives the PRODUCTION renderer and gates
`frame.counts.hit` against a CPU sanity march's hit rate — which is now
the side channel's own tally, so mis-indexed slots fail the bench. The
bench's own march legs never set the flag and their generated source is
byte-identical, so no bench edit was needed anywhere.

**MEASURED** (real Iris Xe, headed Chrome on `:0`, one full settle per
arm of the pose-pinned 2-map boxfold pair at a 1400x900 window — a
1.26M-ray pane — via `scripts/march-readback-ab.mjs`, the A/B instrument
that work left behind; the two arms are the same script against the two
builds, told apart by the trace vocabulary alone):

| per settle                   | before (`states`)   | after (`status`)           |
| ---------------------------- | ------------------- | -------------------------- |
| sweep readbacks              | 58                  | 58                         |
| transferred                  | 923.79 MiB          | 74.82 MiB — **12.3x less** |
| host time blocked            | 739.0 ms            | 102.0 ms — **7.2x less**   |
| per sweep                    | 15.93 MiB / 12.7 ms | 1.29 MiB / 1.8 ms          |
| `present` readback (control) | 33.65 MiB / 54 ms   | 33.65 MiB / 52 ms          |
| `final` readback (control)   | 38.50 MiB           | 38.50 MiB                  |
| frames traced                | 10 (10 completed)   | 10 (10 completed)          |
| settle                       | 35.0 s              | 35.0 s                     |

The 12.3x factors cleanly: **4x** from reading a `u32` status where a
`vec4f` ray state was read, and **3.1x** from paying only for rays still
MARCHING (mean active list 338k against a mean frame raster of 1.04M).
Identical sweep counts and byte-identical control readbacks across the
arms say the march schedule did not move — the arms did the same work.

AND THE WALL TIME DID NOT MOVE, which is the honest half of the result:
637 ms off a 35 s settle is ~1.8%, inside the settle poll's own 5 s
resolution. The first draft of this record ASSERTED why ("the settle is
shade-dominated") — so the instrument grew a WHERE THE TIME WENT line and
the same settle was re-run to find out. Measured, same scene and raster:

| GPU submissions + sweep readbacks | count | ms      | share     |
| --------------------------------- | ----- | ------- | --------- |
| shade dispatches                  | 2634  | 23070.8 | **84.8%** |
| march dispatches                  | 114   | 4013.9  | 14.8%     |
| sweep readbacks (after)           | 58    | 107.0   | **0.4%**  |

So the assertion held — but the number is the point: the status side channel
moved the readback from ~2.7% of that total to 0.4%, of a settle whose other
99.6% is the shade half. The saving is transfer volume and host-blocked
time, and it is worth most exactly where the raster-ceiling field report
found the problem — an export tile at the 4M-ray cap read a flat 64 MB of
ray state per sweep, tens of sweeps a tile, and now reads 4 B per ray still
marching.

That table also says something that work did not set out to find, and which
became the free/hit shade-drain split — and a MEAN over the two shade queues
is not a finding, so the instrument grew one more regex (the `shade BEGIN
isFree=` flag) and the settle was run once more. The 84% splits:

| shade dispatches | count | ms      | share | mean     |
| ---------------- | ----- | ------- | ----- | -------- |
| free (miss)      | 2492  | 7926.7  | 29.3% | 3.2 ms   |
| hit              | 135   | 14881.1 | 55.0% | 110.2 ms |

Both halves say something, and the first draft of this paragraph had the
first one wrong by an order of magnitude. **Free batches are 29%, not 84%**:
the flat 4096-ray cap the two queues then shared is 4096 rays of one
background write each costing 3.2 ms, which IS the per-submission wall
(there is no work in it), so a 1.26M-ray frame spends ~307 submissions
painting backdrop, times the 8 supersampling passes. Raising that cap 16x
has a hard ceiling of 7.9 s on this 35 s settle — real, bounded, ~22%, and
NOT "most of the settle". (What raising it actually bought is the next
section, and it beat that ceiling.) **The hit half is the bigger one** — 135
dispatches x ~178 hits at ~0.62 ms per hit, the width-1 probe cost the
probe-width verdict already cut 23.8x, re-paid by every one of the 8 passes
— and this record closed by calling it real work no batch-cap change
touches. That last clause did not survive its own instrument: see "The hit
half is not work either" below.

Proven output-identical rather than argued: `scripts/surface-repro.probe.mjs
--scenario=all --runs=2 --mode=x11::0` was run against BOTH builds, and
every settled PNG is byte-identical across them — boxfold3 (fold core),
lens3 (lens wrapper, hit 60912 both sides, the figure that script's own
doc already recorded), pentatope4 and pentatope4direct (affine4 core),
sierpinski3 (the WebGL arm, control) — each also DETERMINISTIC within its
own build. `npm run bench:surface --display=:0` reports
`surfaceDe: verdict=pass`, and every compute-frame leg's
hit+miss+exhausted sums exactly to its raster (4637+32227 = 36864, and so
on through the escape, chain, ifs4 and fold4 legs), which is the new
tally's arithmetic checked seven ways.

### The free shade queue drains whole

The split above left the free half's cap un-run, and the answer turned out
to be that there is no cap to pick: THE FREE QUEUE HAS NO COST TO MODEL.
Every exit the shade entry offers a non-HIT status is the same two lines —
evaluate the backdrop ramp at this pixel's row, store it — and that is
checked per core rather than assumed, which is what the split's own design
asked for: EXHAUSTED falls through the same `st.y != HIT` exit as MISS in
all seven, and the ground plane's PLANE terminals are queued with the HITS,
where their probe evals belong. So the free queue now drains WHOLE, one
dispatch per march sweep, bounded by nothing but the device's own dispatch
ceiling. `SURFACE_COMPUTE_MAX_SHADE_BATCH` became
`SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH` with it: one constant standing for
both queues is what let a MEAN over them read as a finding in the first
place.

**MEASURED** (`scripts/march-readback-ab.mjs` again, same pose-pinned
2-map boxfold pair, same 1400x900 window / 1.26M-ray pane, same real Iris
Xe; the arms are the two builds):

| per settle             | before (4096 cap) | after (whole queue) |
| ---------------------- | ----------------- | ------------------- |
| settle wall            | 35.0 s            | **25.0 s** (−28.6%) |
| free shade dispatches  | 2492              | **58** — one/sweep  |
| free shade GPU time    | 8047.7 ms (29.3%) | 232.6 ms (1.1%)     |
| mean per free dispatch | 3.2 ms @ 4096     | 4.0 ms @ ~1.2M      |
| hit shade              | 140 / 15193.2 ms  | 150 / 15927.6 ms    |
| march                  | 114 / 4143.9 ms   | 114 / 4030.0 ms     |
| sweep readbacks        | 58 / 112.0 ms     | 58 / 103.0 ms       |
| present readbacks      | 7 / 47.0 ms       | 4 / 26.0 ms         |

The mean column is the one-line proof that the 3.2 ms was wall and not
work: **~300x the rays for 25% more time**. The hit and march rows are
the controls, and they move by run-to-run variance alone (a third run of
the same after build read 140 / 15157.1 ms of hit shade — the spread
between two runs of one build, not a difference between builds). The free
dispatch count
landing exactly on the sweep count (58) is the other — the queue is
emptied every time it is touched, so the floor is now "how many times
does a march sweep terminate a ray", which is a property of the march
schedule and not of any cap.

AND IT BEAT ITS OWN PREDICTED CEILING, which is worth saying because the
predicted ceiling was 7.9 s and the settle gave up 10.0 s. The extra ~2.1 s
is host-side and outside the GPU accounting entirely: 2434 fewer dispatches
is 2434 fewer command encoders, `writeBuffer` uploads and
`onSubmittedWorkDone` round trips (~1.15 ms each here), plus three fewer
whole-frame present readbacks that used to fire inside the free drain.
Accounted GPU time fell 7.2 s; the settle fell 10.0 s.

`scripts/surface-repro.probe.mjs --scenario=all --runs=2 --mode=x11::0`
against both builds measured the same thing a second way, at 1280x720,
per SETTLE, and across five scenes rather than one — and its numbers are
the ones that say who the change is FOR:

| scenario (compute)      | before     | after     | settle wall |
| ----------------------- | ---------- | --------- | ----------- |
| pentatope4 (5.7k hits)  | 256 passes | 35 passes | −42.7%      |
| pentatope4direct        | 255 passes | 41 passes | −38.9%      |
| boxfold3 (1.8k hits)    | 253 passes | 32 passes | −30.4%      |
| lens3 (60.9k hits)      | 268 passes | 61 passes | −17.8%      |
| sierpinski3 (WebGL arm) | —          | —         | control     |

The pass counts fall by 210-225 in every row, which is exactly `misses /
4096` for each raster — the free drain, and nothing else. The WALL falls
least on lens3 and most on the sparse 4D slices, which is the change's own
prediction confirmed and the honest way to describe the feature: the saving
scales with the MISS count, so the frames that take longest benefit least.
It is 3D and 4D alike (the affine4 core has no folds and gains the most
here), and it is one number, not a quality knob — every settled PNG across
all ten runs is byte-identical between the two builds, and each is
deterministic within its own build.

BOTH SIZING PATHS NOW CLAMP AT THE DEVICE'S DISPATCH CEILING
(`surfaceComputeMaxDispatchRays`), and neither did before. Every dispatch
here is one-dimensional at 64 threads per workgroup, so
`maxComputeWorkgroupsPerDimension` is a ray count once multiplied
through — 4,194,240 at the spec minimum this renderer never raises. A
free batch asks for its whole queue by design, and a march slice comes
out of a measured cost EMA a cheap far-field frame can drive low enough
to ask for the whole active list; either can exceed that on a raster the
memory ceiling allows, since a spec-minimum 128 MiB binding is 8.4M rays.
WebGPU answers an over-limit `dispatchWorkgroups` with a validation error
that invalidates the encoder, so the submission would silently do NOTHING
and those pixels would keep their seed — a latent, hidpi-only wrong-image
path, not a crash. `surfaceComputeMaxFrameRays` deliberately does NOT
meet the same ceiling: a frame's rays are a memory question and a
dispatch's are a submission-shape one, and folding them together would
make a 4K pane fit one rung softer for a bound no single piece of work
has to meet.

### The hit half is not work either — it is wall (the free/hit split found it, the two-term model fixed it)

The compaction record two sections up closes by calling the hit queue "real
work no batch-cap change touches". That is wrong, and the free-queue work's
own instrument is what says so. A third run of the shipped build printed the
new HIT SHADE COST vs BATCH SIZE table (140 hit dispatches, 15157.1 ms):

| batch size | dispatches | hits | totalMs | meanMs/disp | meanUs/hit |
| ---------- | ---------- | ---- | ------- | ----------- | ---------- |
| 1-63       | 32         | 591  | 2791.4  | 87.2        | 4723.2     |
| 64-127     | 50         | 4023 | 5142.6  | 102.9       | 1278.3     |
| 128-255    | 39         | 7109 | 4636.1  | 118.9       | 652.1      |
| 256-511    | 19         | 6238 | 2587.0  | 136.2       | 414.7      |

Cost per DISPATCH rises 1.56x while hits per dispatch rise ~11x — a
latency-bound dispatch, and the flat region reaches at least 8
workgroups where `shadeHitBatchSize`'s own argument only claims one.

THE TABLE ALONE PROVES NOTHING, which is the methodological half worth
keeping: batch size is CHOSEN from the cost EMA against a fixed ms/dispatch
target, so "small batches have high µs/hit" is close to tautological — the
sizer would draw that shape whether or not the small batches were really
more expensive per hit. So the discriminating experiment was run: force the
batch floor to 512 so size varies INDEPENDENTLY of the EMA, same scene, same
pose, same window. Settle 25.0 s → **15.0 s**, hit shade 15157.1 → **7853.3
ms**, dispatches 140 → 70, and mean ms/dispatch 108.3 → 112.2 — UNCHANGED,
which is the whole result. Cumulative from the baseline before the
free-queue drain that is 35.0 s → 15.0 s, 2.33x.

The root cause was one line and it is the settle park's trapdoor one order
up: `nextShadeHitEmaUs` was fed `shadeMs * 1000 / batch.length`, a
submission's WHOLE time over its ray count, so a 16-hit batch recorded its
~85 ms latency floor as 5.2 ms per hit where the marginal cost is ~0.26 ms —
and the sizer then divided the pass target by that inflated number and
picked another small batch. The park fix cured the degenerate 1-ray case
with a one-workgroup floor; the loop ran at every width below the occupancy
knee. That intercept is NOT the per-submission wall (the free queue measured
that separately at 3-4 ms, so at most ~0.6 s of the 15.2 s was submission
overhead) — it is the batch's DEEPEST ray, since lanes run in parallel
across EUs and a batch's hits come from one scanline band.

THE FLOOR WAS THE EXPERIMENT, NOT THE DESIGN, and the two-term model shipped
instead. A floor is a one-way promise to submit that much work whatever the
measurements believe, and this is the exact mechanism behind five
kernel-confirmed i915 hangs and the Mesa park.

#### What shipped

`ShadeHitCost` is `cost(n) = intercept + n·marginal`, in µs, and seven
pieces hang off it.

1. **The model replaces the per-hit EMA.** `shadeHitBatchSize` divides
   the budget by the MARGINAL term after paying the intercept, so a
   narrow dispatch no longer teaches the sizer that hits are expensive.
2. **The attribution is by width.** One observation, two unknowns, so
   `nextShadeHitCost` splits the surprise `w = n / (n + 512)` to the
   marginal and the rest to the intercept — a one-workgroup batch is
   nearly all fixed cost, a wide one is nearly all marginal. 512 is eight
   workgroups, the width the table above measured the cost curve still
   flat at. The split is exact-fitting (after the update the model
   reproduces the measurement at that width), so nothing is
   double-counted in either direction, and a genuine spike still cuts the
   next batch by more than 6x in ONE step.
3. **The allowance is `max(pass target − intercept, intercept)`**, i.e.
   fill the pass target, or spend at most as much on hits as the fixed
   cost already being paid — and never past what
   `SURFACE_COMPUTE_SHADE_DISPATCH_CEILING_MS` leaves. Below the knee that
   is just the 250 ms pass target; above it — mandelboxKifs measures a
   630-1280 ms intercept — refusing to widen buys no safety at all,
   because the wall IS the intercept, and costs an order of throughput.
4. **The capacity ladder's growth threshold is that budget**, not a fixed
   `PASS_TARGET / 2`. That constant was the OTHER half of the stall: it
   froze the capacity at whatever width cost 125 ms, ~256 hits on the
   boxfold pair against a measured optimum of ~1050.
5. **One sizer per supersampling JOB.** Passes 1..N−1 differ from pass 0
   by a sub-pixel offset and nothing else, so re-learning the model from
   one workgroup eight times over was eight climbs for one frame's worth
   of information. Across FRAMES the pose can jump, which is exactly what
   the ladder's first-encounter bound is for, so the carry stops there.
6. **A partial hit batch is HELD for the next sweep.** Draining the queue
   to empty after every sweep paid the intercept for slivers: measured 6
   hit dispatches per settle frame where the sizer had priced 2. The hold
   ends when the march can no longer add to the queue (so the outer
   loop's own condition still drains it before the frame ends) or when
   one progressive-present interval has passed since the last hit
   dispatch (so the screen keeps developing). Rays held over a budget cut
   keep their seed pixels, which after the first frame is the previous
   frame's shading of very nearly the same geometry, not backdrop — a
   new, bounded loss on truncated frames (at most one batch's worth, and
   only the preview path passes a wall budget at all).
7. **The marginal may not fall by more than half on one measurement**
   (`SURFACE_COMPUTE_SHADE_MARGINAL_DECAY`). The model clamps it at zero,
   and zero means FREE: without a rate limit one cheap dispatch has the
   sizer asking for the entire capacity, which on a fold monster is a
   multi-second submission. It is reachable rather than theoretical — a
   wide batch of ground-plane terminals, which the ground plane queues
   WITH the hits but which shade analytically, is exactly that surprise
   landing on a model converged to expensive fold hits, and it is the
   hit-unit sizing lesson's "a cheap run inflates the capacity a hit band
   then pays" re-opened one level up, in the cost model rather than in the
   queue. Halving bounds the next
   batch at twice the last, the rate the ladder already enforces, and it
   costs nothing measured (the marginal's real per-dispatch moves during a
   convergence are a few percent).

There is no per-hit cost PRIOR any more. `SURFACE_COMPUTE_INITIAL_HIT_SHADE_US`
(20 ms/hit) could only ask for fewer hits than the one-workgroup starting
capacity already gives, while its 0.4-per-dispatch decay held ~7
dispatches at the floor before the measurements it was guarding against
could speak. The capacity ladder is the first-encounter bound; the model
is the sizer.

#### Measured (real Iris Xe, Mesa 25.2.8, headed Chrome on `:0`)

`scripts/march-readback-ab.mjs`, one settle per arm, the pose-pinned
`boxfoldPair` at 1400x900 (1.26M rays) — the free-queue section's own scene,
so the numbers chain:

| arm                  | settle       | hit shade     | hit disp | ms/disp | disp/frame | worst dispatch      |
| -------------------- | ------------ | ------------- | -------- | ------- | ---------- | ------------------- |
| shipped              | 25029 ms     | 14807.4 ms    | 139      | 106.5   | 13.9       | 181.2 ms @ len 369  |
| + cost model         | 15016 ms     | 6248.0 ms     | 57       | 109.6   | 5.7        | 173.6 ms @ len 491  |
| + partial-batch hold | **10072 ms** | **2650.4 ms** | **20**   | 132.5   | **2.0**    | 188.3 ms @ len 2197 |

The middle row is the forced-512-floor experiment reproduced by the model
rather than by a constant, to the second (15.0 s both times). Cumulative
from the baseline before the free-queue drain: **35.0 s → 10.1 s, 3.5x**. A
converged frame now shades all ~2240 of its hits in ONE 2246-hit dispatch of
174 ms; it used to take 14 dispatches and 1.8 s.

The same run's cost-vs-width table extends those two buckets further, and
the last column is the whole argument:

| batch size | dispatches | hits  | totalMs | meanMs/disp | meanUs/hit |
| ---------- | ---------- | ----- | ------- | ----------- | ---------- |
| 1-63       | 3          | 95    | 177.0   | 59.0        | 1863.2     |
| 64-127     | 1          | 64    | 134.9   | 134.9       | 2107.8     |
| 128-255    | 2          | 378   | 213.8   | 106.9       | 565.6      |
| 256-511    | 2          | 724   | 263.5   | 131.8       | 364.0      |
| 512-1023   | 3          | 2389  | 379.9   | 126.6       | 159.0      |
| 1024+      | 9          | 14311 | 1481.3  | 164.6       | **103.5**  |

`lens3` (the fold-FINAL lens, ~93k hits per frame — the frame-FILLING case)
gains less and for a reason worth writing down: its per-hit cost is 17 µs,
so its big batches were already pinned at
`SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH` (4096) in BOTH arms and only the ramp
and the queue-limited slivers moved. Settle 35031 → 30034 ms (−14.3%), hit
shade 18084.4 → 13004.2 ms, 356 → 208 dispatches, worst dispatch 77.4 → 76.1
ms. (Its ~25 ms intercept is three orders under the dispatch ceiling, so the
ceiling correction below does not touch it.)

`mandelboxKifs` at 800x520 does not settle at all, so it was run as a
fixed 150 s window on each arm. It is the fold monster, and it is where
the ceiling's PLACEMENT turned out to matter more than anything else in
this change — the sizer that never got past 127 hits there now spends 86
of its 98 dispatches at 512-1023:

| arm             | hit disp | hits shaded | hit shade ms | hits/s    | worst dispatch      | p95    |
| --------------- | -------- | ----------- | ------------ | --------- | ------------------- | ------ |
| shipped         | 134      | 7961        | 127376.8     | 62.5      | 1714.8 ms @ len 64  | 1377.3 |
| 1000 ms ceiling | 112      | 13900       | 126815.1     | 109.6     | 1735.1 ms @ len 64  | 1515.5 |
| 2000 ms ceiling | 98       | 45178       | 119220.7     | **379.0** | 1731.3 ms @ len 512 | 1638.8 |

**6.1x the hits per second on the hardest scene the project has, and the
worst single submission did not move across any of the three arms**
(1714.8 / 1735.1 / 1731.3 ms). These historical measurements predate the
deterministic `BOOT_SEED`: the scene was pose-less, so its then-random boot
cloud auto-framed each arm differently. The runs therefore were not
identical work — read the ratio as an order-of-magnitude statement, and the
worst-dispatch column, measured over ~100 dispatches per arm, as the reliable
one. Current direct pose-less boots reuse `BOOT_SEED`, and their async
full-density upgrade keeps `fit:false`, so neither the initial frame nor the
upgrade introduces that camera drift.

Its own cost-vs-width table is the cleanest statement of the finding
anywhere in this record — from 16 hits per dispatch to 512, cost per
dispatch goes 643.8 → 1015.4 ms (1.58x) while hits per dispatch go 32x,
i.e. 39253 → 1983 µs/hit (the 1000 ms arm, where the sizer visited every
bucket):

| batch size | dispatches | hits | totalMs | meanMs/disp | meanUs/hit |
| ---------- | ---------- | ---- | ------- | ----------- | ---------- |
| 1-63       | 5          | 82   | 3218.8  | 643.8       | 39253.7    |
| 64-127     | 75         | 5011 | 90364.6 | 1204.9      | 18033.2    |
| 128-255    | 16         | 2800 | 15788.2 | 986.8       | 5638.6     |
| 256-511    | 12         | 3959 | 13382.0 | 1115.2      | 3380.1     |
| 512-1023   | 4          | 2048 | 4061.5  | 1015.4      | 1983.2     |

#### The ceiling was strangling the scene it was there to protect

The dispatch ceiling shipped at 1000 ms and an adversarial read of the sizer
found why that was wrong before any of it reached hardware. A ceiling on the
predicted TOTAL necessarily squeezes the allowance to nothing as the
intercept approaches it — the intercept is measured, not chosen, so the only
lever a total ceiling leaves is refusing to put hits in a dispatch that is
going to cost that much anyway. That is the park's trapdoor rebuilt inside
its own replacement, and at 1000 ms it was not theoretical: mandelboxKifs's
model reaches an intercept of 960 ms, where the allowance had fallen to 38
ms and the sizer floored at one workgroup while a 500-hit batch would have
cost 4% more.

The fix is placement, not shape. The squeeze has to sit outside the range
real scenes measure in, and 2 s is where a dispatch's FIXED cost alone is
already a watchdog conversation — declining to widen THAT is the right
answer rather than a trapdoor. What the move bought, measured on the fold
monster: **3.5x the hits per second (109.6 → 379.0) at an unchanged worst
dispatch (1735.1 → 1731.3 ms)**. The 1000 ms constant was costing more
throughput than everything else in this change put together, on the one
scene that most needed it, and buying no watchdog margin for it.

Two smaller corrections from the same read, both shipped: the marginal's
fall is rate-limited (piece 7 above), because clamping it at zero let one
cheap dispatch ask for the whole capacity; and the capacity ladder's own
doc comment claimed to be "the ONLY bound on the first encounter with an
unmeasured-cost region", which is false once the model is calibrated —
the ladder saturates at the maximum within about six dispatches and
thereafter binds nothing, by design (the model sizes, the ladder paces
the climb out of an empty model). Three test assertions were vacuous and
are rewritten: one fed a measurement equal to the model's own prediction,
so the function returned its input unchanged and the assertion reduced to
`1051 > 0.9 × 1051`; the convergence simulation passed with the intercept
term disabled entirely, and now pins the RECOVERED terms rather than only
the width.

#### The watchdog question, answered by measurement rather than by a divisor

The reason the free-queue work did not ship the floor was that its safety
arithmetic ran through a measured AVERAGE (the probe-width A/B's ~108 ms/hit
at full width, ÷23.8 for the shipped width-1 probe) and that the A/B had not
run the near-surface fold-monster silhouettes. So `march-readback-ab.mjs`
grew three things for the cost model: a WORST SINGLE DISPATCH block with a
p95 beside it (a mean cannot answer a watchdog question), a HIT DISPATCHES
PER FRAME table (the sizer's ramp is per job, so a per-settle total hides
how much of a frame is spent climbing), and the scenes to ask on —
`--scene=lens3` for the frame-filling lens archetype plus a `--hash=` escape
hatch for anything else. All three scenes were then run on both arms. The
answer:

- **boxfoldPair: 181.2 ms → 188.3 ms** while the batch that produced it
  went from 369 hits to 2197 — 6x the width for 4% of the wall. That is
  the flat-cost-vs-width claim proven end to end, and it is the single
  most useful line in the dataset.
- **lens3: 77.4 ms → 76.1 ms**, at 4096 and 3728 hits respectively.
- **mandelboxKifs: 1714.8 → 1735.1 → 1731.3 ms** across the three arms.
  The worst submission on the fold monster is a property of the scene's
  deepest ray, not of the sizer's width: the shipped arm hit its worst at
  `len=64` — the FLOOR — and the final arm hit the same number at
  `len=512`. 1.7 s is 4.3x under the ~7.5 s i915 watchdog, and it was
  already there before this change.

`scripts/fold-settle-park.repro.mjs` (mandelboxKifs at 512x320, the
settle-park regression gate) never reports PARKED-WEDGED — the trace log
never stops growing on any arm — and its own trace shows the same flat curve
at a third raster (33 hits per dispatch costs 732.6 ms, 433 costs 921.8 ms).

At its documented default `--parkMs` it reports TIMEOUT, and its percent
readout is a fourth independent measurement of the change: **37% of the
settle in a 400 s window against the pre-change build's 10% in the same
window.**

ITS PARKED-**SPINNING** VERDICT, WHICH THIS SESSION TRIPPED, IS NOT ABOUT
THE RENDERER — and establishing that cost a control run worth keeping.
The probe's staleness test reads an INTEGER percent, and this scene at
this viewport resolves ~1 percentage point per 80 s of entirely healthy
work (a settle frame's whole shade phase is ~1.4 points of an 8-pass
job). Run at `--parkMs=90000`, tighter than the probe's own 150 s
default, the FIXED build reported PARKED-SPINNING at 12% — so the
pre-change build was run as a control on the same cap and reported **the
same verdict** at 10%, having taken 350 s to reach a frozen integer where
the fixed build took 190 s. The fixed build is strictly further along at
every instant and reported "parked" sooner only by arriving at a frozen
integer sooner. The probe's header now carries that so the next session
does not re-derive it, and PARKED-WEDGED — the trace log itself frozen —
is the verdict that means what it says.

AND the probe-width A/B's ~108 ms/hit — the number that safety arithmetic
ran through — is ITSELF a whole-submission-over-rays figure, which is to say
the exact statistic this section's finding says is not a per-hit cost. Its
frame was 660 hits in 31 s at width 1, i.e. 47 ms per hit amortized, where
the marginal cost fitted over the widest lever available here (16 to 512
hits per dispatch on the 800x520 run above) is ~0.75 ms/hit against a ~630
ms intercept. So the divisor was not merely uncertain in degree, it was
measuring the wrong quantity, and no arithmetic on it could have bounded a
submission in either direction. That is why the answer had to be a measured
WORST DISPATCH rather than a computation.

Fit the intercept over a WIDE lever or not at all: a secant through two
adjacent buckets of the park probe's own trace (19 vs 64 hits) reads 4.05
ms/hit — 5x the long-lever figure — because a 45-hit lever arm divides
bucket-mean noise by a small number. That reading is what a first draft of
this record quoted, and it happened to land on the probe-width A/B's 4.5
ms/hit, which made it look like a confirmation of the model rather than a
symptom of the lever.

`scripts/surface-repro.probe.mjs --scenario=all --runs=2 --mode=x11::0`
is DETERMINISTIC on all five scenarios with 0 differing pixels, and all
ten settled PNGs are byte-identical BETWEEN the two arms — a sizing
change may not move a pixel, and a ray's shading does not depend on which
batch carried it. That run is also the second, independent measurement of
the win, at 1280x720 and across five scenes rather than one:

| scenario (settle wall)  | before      | after      |         |
| ----------------------- | ----------- | ---------- | ------- |
| boxfold3                | 19.0/18.8 s | 9.2/9.4 s  | −51%    |
| pentatope4 (4D affine4) | 12.8/12.9 s | 7.8/7.7 s  | −39%    |
| pentatope4direct        | 12.8/12.9 s | 7.6/7.6 s  | −41%    |
| lens3                   | 26.2/25.9 s | 21.7/21.4s | −17%    |
| sierpinski3 (WebGL arm) | 13.1/5.3 s  | 12.1/5.4 s | control |

Its per-settle census agrees ray for ray across the arms — boxfold3's
`hit 1782 / miss 919818 / exhausted 0` is the same on both builds while
its frame goes 15538 ms / 32 passes → 5992 ms / 20 — which is the
independent check that the partial-batch hold strands nothing.

THE 4D ROWS ARE THE DIMENSIONAL-PARITY ANSWER and they are not a separate
lift: the sizer lives in the host frame loop, which is shared by all
seven kernel cores in both dimensions, so `core:"affine4"` gains what
`core:"fold"` gains — measured, not argued. `sierpinski3` runs the WebGL
strip pump and is unmoved, which is what a control is for.

#### Headroom this deliberately did not take

`lens3`'s batches sit at `SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH` = 4096
costing 66 ms against a 250 ms budget, so the model would ask for ~15000
hits if the constant let it — worth perhaps 5 s of that 30 s settle. It
was left alone. The constant is the last absolute stop on the model being
wrong, and raising it is a separate safety argument with its own
measurements (a batch is only as safe as the multiple by which an
unmeasured band can exceed the measured one), not a free win to bundle
into this one.

#### The headroom taken — the immersed regime's drain, and the cap that was its guard (2026-10-14)

The report that took it: a live Surface session on the sphere-less
sphaira families (tetra333) orbits "too slow to be practical". The
naive case does NOT reproduce it — at matched entry poses the infinite
tetra is cheaper than the finite control on every engine this repo can
drive (compute 1.7 s vs 2.1 s at 1024x640 on the RX 7900 XTX; SwiftShader
21 s vs 49 s), because its limit-set plane draws 5% of the pane where the
quasisphere draws 28%. What reproduces it is the owner's actual flow:
load the finite `sphairaOrb` preset, uncheck Finite in the panel (the
construction becomes the unbounded machinery, no camera refit), enter
Surface, zoom toward the plane — and the camera ends up INSIDE the union
of tiles, where every ray hits. That immersed regime is the defect, and
it is not sphaira-specific: dollying into the finite quasisphere costs
the same (8.4-10.5 s settles at 1920x1080). The sphere-less families just
reach immersion at ordinary zoom.

The regime's accounting (`?surfacetrace`, one 8x-AA settle pass at
1920x1080, 100% hit coverage — 2,073,600 hits): 536 dispatches, 87
fences, 1064 ms of wall against 162 ms of GPU work. 507 of the
dispatches are hit-shade batches of ≤4096 hits each, every one paying
~1.25 ms of submission wall against ~0.3 ms of GPU work; the settle is
6x its own GPU arithmetic, times eight AA passes. The March chunk EMA
self-corrects in-frame (its chunks grow 25000 → 2,073,600 rays within
one pass), so the shade width is the whole story.

The `?surfaceshadehits` A/B on the owner-flow document, 1920x1080
settles, RX 7900 XTX (`--display=:0`): auto (the 4096 cap) 8.0 s /
536 passes; 16384 → 4.4 s / 156; 65536 → 3.7 s / 61; 262144 → 3.5 s /
37, the last already march-floored. At `?surfacesamples=1`: 1.13 s →
0.50 s at 65536.

The raise, WITH its safety argument: the cap is 65536, and the width's
ceiling is no longer the cap alone — `shadeBandHitCap` clamps it by the
frame's own measured worst per-eval march rate (`marchWorstRayStepUs`,
saturated widths), because the march crosses every band the shade queue
will drain: `width ≤ SHADE_CEILING / (4096 × worstRayStepUs)` bounds the
unpriced band's product `width × marginal` at the shade dispatch ceiling
for any rate the record spans, which is exactly the multiple-by-which-an-
unmeasured-band-exceeds-the-measured-one argument the headroom note asked
for. The floor is the legacy 4096, so no scene's width shrinks below
today's; mandelboxKifs (march rate ~2 µs/ray·step) and kaleido4 keep
their byCost-bound widths and their behavior is byte-identical. The
stated residual: a scene whose shade bands cost more than 4096x the
march's worst saturated per-eval rate — a shadow corridor the primary
rays never crossed — can still land one bad dispatch, priced at the same
~2 s the 4096 cap accepted, now across every width.

Verified end to end on the raised cap (real driver, compute, 8 AA
samples): the owner-flow document's immersed settles fall 9.4-9.6 s →
3.4-3.5 s (533 → 58 passes) and its non-immersed azimuth settles
3.0-3.2 s → 1.6-1.7 s; `scripts/surface-repro.probe.mjs
--scenario=all --runs=2 --mode=x11::0` reports DETERMINISTIC with 0
differing pixels on all five scenarios (boxfold3, pentatope4,
pentatope4direct, lens3, sierpinski3 as the WebGL control) — a sizing
change may not move a pixel, and none moved.

`colorOut` WAS prefilled from the last frame, nearest-resampled — the strip
settle's preview-seeded-target discipline — and the record below is that
design's. It no longer is: the background-compositing split made every
frame's seed uncovered backdrop in BOTH the colour and layer buffers, since a
prior frame's RGB cannot be paired with coverage zero under this frame's
background reference, and that seed is now written on the device
("It is a VOLUME, not a count" below). The floor-rung preview question —
paint a 5%-resolved frame, or hold the last good one? — measured what that
buys during MOTION on a slow adapter, where every preview is a
budget-truncated one: the present is the PREVIOUS frame with its newly
resolved rays overwritten, so the pane never shows backdrop mid-drag.
Measured on 1280x720 Firefox WebGPU, dragging into a mandelbox-lens
close-up: mid-drag frames measured 0.98-0.99x the completed preview's size,
i.e. full coverage, and at the extreme a preview resolving ZERO rays in its
2.2s budget presents the prior image byte for byte. That refutes that
question's own premise — there is no worse frame being painted over a better
one to suppress, and a coverage threshold on the present would have had
nothing to fix. The pane heals at park through the unbudgeted completion
pass.

The loop also keeps per-frame status counts for field debugging.

### The width it asks for is the model's own pivot

This opened as a march-loop question — a kaleidoscope-4D scene at symmetry
order 6 that the compute arm settled in minutes — and the first thing that
had to happen was an accounting, because every suspect named up front was a
guess. `?surfacecompute` (the off-centre-slice work's own follow-up) made
the arm reachable on that shape; `--params=` carried it into
`scripts/march-readback-ab.mjs`. MEASURED, real Iris Xe / Mesa 25.2.8,
`kaleido4` (two maps, order 6, twist 1) at 1024x640, production build,
identity rotor, compute arm forced, 655360 rays, ten frames (two previews
and eight supersampling passes), 180.1 s to the settle latch:

| half of the frame loop | dispatches | ms       | share     |
| ---------------------- | ---------- | -------- | --------- |
| hit shade              | 524        | 165918.7 | **92.1%** |
| march                  | 130        | 10362.6  | 5.8%      |
| free shade             | 76         | 278.5    | 0.15%     |
| sweep readbacks        | 76         | 110.0    | 0.06%     |
| present readbacks      | 35         | 215.0    | 0.12%     |
| unaccounted (host)     | —          | ~3460    | 1.9%      |

**The march loop is not the cost, and neither is the host.** 98.1% of the
settle is GPU submissions, the whole compaction/readback story the status
side channel rewrote is 0.06%, and the step ramp works: 75 sweeps over ten
frames, 1.7 march dispatches per sweep, `stepsThisPass` climbing
1→2→4→8→16→32 as the active list drains (60/16/17/15/10/10 dispatches at
each). The march's own dispatches do carry a fixed cost — 40k rays cost 9.9
ms against 170k rays' 12.7 ms at one step, so ~9 ms of each is
width-independent — but 128 dispatches of it is ~1.2 s, 2% of the settle.
That is the cost model's "price the march the way we priced the shade"
answered and refused with a number rather than by assertion. Levers (a) and
(c) of the original suspect list go the same way: no preview truncated in
that run, and the 500 ms presents cost 215 ms in total.

So the residual was the hit sizer, and forcing its width — the lever the
sizer's own estimate normally decides, `?surfaceshadehits=N` — says why.
Each settle frame shades the SAME ~32.3k hits, so ms/frame is the
comparison:

| forced width   | 64     | 256   | 512         | 1024    | 3690   | 10764  |
| -------------- | ------ | ----- | ----------- | ------- | ------ | ------ |
| ms/dispatch    | 287    | 313   | 321         | 336     | 395    | 947    |
| ms/frame       | 144594 | 39661 | **20503**   | 10756   | 3452   | 2841   |
| settle         | —      | —     | **180.1 s** | 100.1 s | 40.2 s | 35.0 s |
| worst dispatch | 401.0  | 407.9 | 397.3       | 418.9   | 441.7  | 1371.1 |

A 168x width buys 3.3x the dispatch. The fit over all six widths is
`283.1 ms + 64.8 µs/hit`, so at the shipped 512 **ninety per cent of every
hit dispatch was fixed cost**, and simply doubling the batch halved the
settle. The fixed cost is not a submission's ~1.15 ms: a hit dispatch's
wall is its DEEPEST ray's shading chain — ~40 zero-cutoff on-surface DE
evals in series, and at order 6 one such eval is a deep sector-swept beam
descent — and lanes run in parallel across EUs, so until the batch fills
the machine that chain IS the dispatch. 512 hits is 8 workgroups on a
96-EU part.

#### Why the sizer could not find that out for itself

`nextShadeHitCost` preserves `interceptUs = PIVOT · marginalUs`
**identically, unclamped**. From a zeroed model, one update at width n
gives `I = (1−w)C` and `m = wC/n` with `w = n/(n+P)`, so
`I/m = n(1−w)/w = P`; and if `I = P·m` already then
`I'/m' = (I + Ps/(n+P))/(m + s/(n+P)) = P` for any surprise `s` at any
width. Two parameters, one measurement per dispatch, an exact fit — the
RATIO is fixed by the attribution weight and the data only ever moves the
scale.

That is not a defect in the model, which reproduces the cost at the width it
measured and predicts a doubling within a factor of two. It is a defect in a
SIZING rule written in terms of `intercept` alone: `shadeHitAllowanceUs`'s
middle branch divided an allowance proportional to `I` by `m`, so it
returned `K · PIVOT` hits on every scene in the project and nothing about
the scene survived into the answer. At the cost model's original `K = 1`
that is 512 — the number the table above measured leaving 90% of the
dispatch on fixed cost. The capacity ladder could not push past it either,
since its growth threshold was `shadeHitBudgetUs(I)` = the model's own
prediction of that same width: it stopped at exactly where the model wanted
to be.

**The word "unclamped" is load-bearing, and a first draft of this section
did not have it.** The marginal's decay floor
(`SURFACE_COMPUTE_SHADE_MARGINAL_DECAY`) binds when
`m + w·s/n < m·DECAY`, i.e. exactly when a dispatch measures under HALF
what the model predicted, and the ratio then becomes
`2·P·(measured/predicted)` — below `P` for anything that triggered it.
That trigger is ordinary operation, not a corner: a queue-limited sliver
lands most of a large positive surprise on the INTERCEPT (small `n`, small
`w`), and the next full-width batch measures a fraction of the inflated
prediction and trips the floor. Replaying the shipped sizer against
kaleido4's own fit with its own drain pattern, the ratio leaves `P` after
one such pair and settles around 250-310, and the width asked for lands in
1764-3584. So `K · PIVOT` is an UPPER BOUND rather than a constant, the
miss errs narrow, and the shipped settle's own numbers say so out loud —
3583 at its widest against a 2464 mean. None of that makes the width any
more the scene's: `2·P·(measured/predicted)` is as much an artifact of the
attribution weight and the decay floor as `P` is, so the conclusion is
unchanged and if anything stronger. `surface-compute.test.ts` now drives
the clamp and pins both halves — the ratio it lands on, and that the
sizer never asks for more than the dial names.

The fix is one constant read as what it is —
`SURFACE_COMPUTE_SHADE_WORK_PER_FIXED_COST`, a width in units of the
pivot, **7**, chosen off that table. 3584 is where the curve stops paying:
3690 measured 40.2 s against 10764's 35.0 s, a further 13% for 2.4x the
worst dispatch. MEASURED on the shipped build, same scene and machine:

|                           | before                               | after                    |
| ------------------------- | ------------------------------------ | ------------------------ |
| settle                    | 180131 ms                            | **55136 ms** (3.27x)     |
| hit shade                 | 524 dispatches / 165918.7 ms (92.1%) | 122 / 40855.7 ms (79.4%) |
| march                     | 130 / 10362.6 ms (5.8%)              | 128 / 10224.2 ms (19.9%) |
| sweep readbacks           | 76 / 110.0 ms                        | 75 / 113.0 ms            |
| batch width               | 512                                  | 3583 widest, 2464 mean   |
| **worst single dispatch** | **397.3 ms @ 512**                   | **417.5 ms @ 3583**      |

The last row is the watchdog answer a mean cannot give: the settle fell 3.3x
and the worst submission grew 5%, because the fold monster's worst dispatch
is its deepest ray and not the sizer's width — the same shape the cost model
measured one regime over.

The shipped 55.1 s is above the 40.2 s the forced 4096 reached, and the
difference is disclosed rather than tuned away: 17 dispatches of the
capacity ladder's climb out of one workgroup, and batches the sweep could
not fill (105 dispatches carried 258752 hits, a mean of 2464 against the
3583 asked for) because the partial-batch HOLD releases after one
progressive-present interval. Both are the pacing the cost model put there
on purpose.

`mandelboxKifs` — the hardest scene here, and the one whose intercept the
ceiling term governs — gains the same way, on the cost model's own protocol
for it (800x520, a 150 s fixed window, since it does not settle):

|                      | before          | after              |
| -------------------- | --------------- | ------------------ |
| hits shaded in 150 s | 45577           | 113259             |
| hit dispatches       | 96              | 60                 |
| **hits/s**           | **387.3**       | **1299.9** (3.36x) |
| worst dispatch       | 1744.5 ms @ 512 | 2056.5 ms @ 3583   |
| p95                  | 1611 ms         | 1952.8 ms          |

That "before" cell was taken on this build with `?surfaceshadehits=512` and
reads 387.3 hits/s against the 379.0 the cost model recorded for the shipped
sizer months earlier — a cross-session control on the protocol itself, not
just on the change. The worst dispatch is now the CEILING's number rather
than the pivot's: predicted total 2000 ms, measured 2056.5, a 2.8% model
error, and 3.6x under the ~7.5 s i915 watchdog where the cost model's 1731
ms was 4.3x under.

REGRESSION, `scripts/surface-repro.probe.mjs --scenario=all --runs=2
--mode=x11::0`, 1280x720, against the cost model's own recorded figures for
the same scenes: boxfold3 8.6/8.7 s (was 9.2/9.4), pentatope4 7.7/7.7
(7.8/7.7), pentatope4direct 7.6/7.6 (7.6/7.6), lens3 21.3/21.3 (21.7/21.4),
sierpinski3 13.3/5.3 on the WebGL control (12.1/5.4). Every scenario
DETERMINISTIC, 0 differing pixels. Those scenes barely move, and that is the
shape to expect: the change only reaches a dispatch whose fixed cost is
worth more than an eighth of the pass target, and `lens3` is still held by
`SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH` — see the headroom note above, which
stands unchanged.

### Presentation and routing

`surface-scene-capture.ts` presents frames as a DataTexture through the shared surface blit
(the one WebGL canvas — capture/recorder unchanged) and assembles specs with
uniform-exact camera/eps/tier quantities (acceptance eps stays native-height
— the tier-pinned acceptance rule). `surface-session.ts` routes to it and
`surface-compute-frames.ts` drives it:
the same tier clock and preview governor, latest-wins preview coalescing,
plus the unbudgeted completion pass — the preview frame is the one an
invalidation must CANCEL rather than wait out, since it is the only one with
no wall budget to expire. Offline force frames are memoized. Fallback is
one-way for the "failed" class: a device loss re-enters through the untouched
WebGL path and stays there (a dead device never returns). The
"unavailable" class — an adapter that is not there YET, usually Chrome's
GPU process still initializing — is the recoverable one
(`webgpu-reprobe.ts`): the boot probe retries a fresh
`requestAdapter()` on a short doubling backoff before latching, and a
session door re-probes a stale "unavailable" verdict before its routing
decision, so a page that lost the boot race recovers on its first Surface
click (measured 2026-10-10 on the AMD RX 7900 XTX: six of six fresh
contexts routed WebGL with the old one-shot probe). `?surfacegl` forces
WebGL one-way by choice.

The frame spec also carries `camForward` and `focusDepth`. The former is the
normalized camera world direction; the latter is
`dot(enclosingBall.center - camPos, camForward)`. Kernels store signed CoC in
the retained layer's alpha while leaving terminal state/count buffers alone.
The parameter ABI does not grow: `pose.fwd` already occupies its camera lane,
and the former pad at byte 92 now stores focus depth.

#### The present's cost is priced, and the cadence yields to it

A progressive present is a full-frame readback, a (lit) HDR encode and the
pane upload, so its cost scales with the raster while the cadence did not —
the shipped `SURFACE_COMPUTE_PROGRESS_MS` = 500 ms is fixed. MEASURED, AMD RX
7900 XTX, real driver `--display=:0`, production build, `?surfacetrace`:

| scene / pass (2.07 M-ray pane, 1920x1080) | presents | present cost | pass wall | share |
| ----------------------------------------- | -------- | ------------ | --------- | ----: |
| cathedral starter, lit, pass 1 (before)   | 5        | ~213 ms each | 3.88 s    | 28.2% |
| cathedral starter, lit, pass 1 (after)    | 3        | ~215 ms each | 3.42 s    | 18.9% |
| hyperkifs, unlit, pass 1                  | 25       | ~21 ms each  | 15.97 s   |  4.5% |

The lit row is the defect: at the fixed 500 ms cadence a ~210 ms present is
a `cost/(interval+cost)` duty cycle of ~29%, which is where the 30% figure
of the 501 s medium settle came from (687 presents × ~220 ms = 151 s of a
501 s pass — the mechanism, not the medium). The unlit row is the control:
a ~21 ms present never breaks 500 ms and must not move the cadence.

THE FIX PRICES PRESENTS THE WAY THE LOOP ALREADY PRICES DISPATCHES:
`maybePresent` (`surfaceComputePresenter`) measures its own whole span (readback through the sink —
`lastProgress` moves after the sink, so the upload is inside the measured
cost), folds it into a 0.5-EMA whose first reading ADOPTS fully, and
stretches the live interval to `cost·(1−share)/share` with
`SURFACE_COMPUTE_PRESENT_SHARE_MAX` = 0.2 — 4× the measured cost, bounding
the completion-to-completion duty at a fifth. The interval NEVER shrinks
below the base, so cheap presents (unlit panes, previews at their reduced
raster) leave the shipped cadence byte for byte. One live interval serves
all three consumers that price the same debt: the cadence itself, the fence
group's present-allowance, and the hit-batch hold bound. The no-automatic-
give-up and progressive-coverage contracts are untouched — presents keep
firing between bounded pieces of work for as long as the frame runs; only
their spacing yields to their measured cost. Passes 2..8 of a supersampling
settle present nothing (the job presents only sample 0's arena), so the
policy pays on pass 1 exactly, which is the frame a user watches.

## The Mesa park

See "The frame loop and batch sizing" above for the mechanism. In short:
a batch-sizing policy that let ray-unit doubling inflate capacity ahead
of payment, combined with a 1-hit floor, produced a one-way trapdoor on
Mesa 25.2.8 — once a hit band pushed past the pass target, every 1-ray
batch re-measured the full per-submission wall as its per-hit cost, the
spike-lift EMA latched it in, and the result was ~4 hits/s
serialization: a settle that reads as parked forever at a pose-dependent
completion percent. The fix was the one-workgroup floor (cost inside a
workgroup is depth-dominated, so a sub-workgroup batch buys no
submission-wall safety). `?surfacetrace` and
`scripts/fold-settle-park.repro.mjs` are the kept diagnostic instruments
for this failure mode.

The two-term cost model is this diagnosis finished. The floor cured the
degenerate case and left the mechanism running everywhere else: the flat
region reaches at least EIGHT workgroups, so every width below that was
re-measuring latency as per-hit cost, just less catastrophically. The EMA it
latched is gone — see "The hit half is not work either" above for the model
that replaced it, and for the fold-monster re-run of this same probe.

## Supersampling

SUPERSAMPLING rides the frame loop as `opts.samples`: N passes of the same
frame at N sub-pixel offsets (`subPixelSample` — pass 0 is the pixel CENTRE
exactly, the rest the R2 low-discrepancy sequence). Passes are averaged in
LINEAR light, because both tracers end with a `pow(lit, 1/2.2)` encode and
averaging the gamma-encoded bytes is the edge-darkening bug.

It is N FRAMES, not N rays per frame, so the eight per-ray buffers and every
watchdog bound stay exactly as measured, and the device ray ceiling is not
met N times sooner. The result is PROGRESSIVE: pass 0 is the
pre-supersampling frame, arriving when it always did and presenting its own
partials; every later pass only refines and presents when it lands; a
superseded job keeps what it finished.

FADED MAPS RIDE THE SAME PASSES. A map at a fractional Color > Opacity is
drawn as the mean of whole frames with it there and gone (`surface-opacity.ts`
owns which frames, and their weights). A job is then whole ROUNDS, each
tracing every state once; the live system's `writeOpacityState`
(`surface-compute-system.ts`) flips the map records' hidden
flags before a pass, and refuses to once the job is superseded, so it never
writes an old system's flags over a swapped-in one. Nothing is presented or
returned before the first round is whole, because half a round shows the piece
wrongly solid or wrongly gone; `onHeldProgress` carries the coverage until
then. A budgeted frame shares its wall over the first round and blends at most
three states. MEASURED on an RX 7900 XTX, Menger sponge, 1100x700, WebGPU: the
eight-pass settle takes 2.3 s with no, one or three faded maps; a drag's
preview takes 0.17 s, 0.30 s and 0.42 s. Eight states there took 0.93 s, the
reason for the cap. The preview governor is charged one state's share, since a
smaller raster buys back little of a frame that is mostly round trips. At one
sample per pixel the app's 0.5 picture equals the linear-light mean of its
solid and hidden ones to the byte's rounding: on WebGPU for the Menger sponge,
hyper-Menger, gearworks and Mandelbox KIFS, and on WebGL for the Menger sponge
and gearworks with the empty-space grid off and the 4D pentatope
(SwiftShader). With the grid on, each session's own grid moves sub-pixel holes
a little.

ONE EXCEPTION SHARES A POOL ACROSS THE PASSES: the sphere-inversion glass
JOINT POOL. A glass sample's transport is paced by its longest serial
traces, not by the device's width, so an unbudgeted, unlit, supersampled
glass frame traces every pass's primary rays first and then runs ONE
transport pool over all of them (the last pass's frame loop owns it). The
four per-ray buffers the transport touches become per-pass ARENAS
(`sphereInversionJointStride` rays each, 256-byte-aligned sub-range
bindings, pass 0 at offset 0 so every single-pass path is unchanged), and
the pool word's ray is `pass · stride + pixel`. Its size rules are
`surfaceComputeJointArenaBytes`: all passes' arenas inside
`SURFACE_COMPUTE_JOINT_ARENA_BYTES` (64 MiB), one storage binding and the
pool word's ray field, or the frame keeps one pool per pass. It moves no
pixel (a ray's arithmetic is its own), but it changes two things this
section promises. Pass 0's partials during the pool are its own arena
developing, as before. A job superseded MID-POOL, though, has no finished
pass to keep, because every pass finishes together. `?surfacesijoint=0` is
the per-pass schedule. Record: `docs/sphere-inversion-family.md`, "The
joint pool closes the 3D settle".

The speckle supersampling removes is sub-pixel STRUCTURE — measured, not
march undersampling (`exhausted` reads 0.00% at 20x the step budget) and
not reachable by any viewport (the impulse rate is FLAT across a 4x
resolution range: 16.0-16.1% for the single map, 23.0-23.5% for a
six-link chain, at 128/256/512px). 39-55% of pixels still move by more
than 24/255 between the 1-sample and the 16-sample render, against a
smooth sphere's 0.29% through the same marcher.

The set-extent correction re-measured that sheet on a corrected fitted
radius and moved one leg of it: the partial-coverage exponents read -0.34
(single map) and -0.73 (six links) against the sphere's -0.98 — not the
earlier -0.21..-0.36 — because partial coverage counts SILHOUETTE pixels,
and the old, inflated marching ball drew these objects far smaller than they
actually are. It is the weaker leg either way: a frame-filling object keeps
its structure in its interior, where a silhouette statistic cannot see it,
which is why the six-link row's coverage fell to the sphere's while its
impulse rate rose ABOVE the single map's.

The document's Surface **Antialiasing** choice goes to the live SETTLE and to
Save-PNG (`surface-compute-frames.ts`). The Quality slider offers 1, 2, 4, 8, or
16 samples per pixel and defaults to 8. It never applies to a preview (cheap by
definition) or an offline VIDEO force frame (the cost would multiply by the
frame count). The progress row discloses later passes as a trailing
`antialiasing pass k/N`, silent through pass 1. Changing the choice cancels and
restarts the active refinement; it persists with the Surface render settings.

THE WEBGL STRIP ARM NOW DOES THE SAME THING, and by the same algorithm
rather than a parallel one: it imports `subPixelSample`
(`surface-compute-samples.ts`), averages
in linear light, and spends the same resolved count on the settle and on
Save-PNG, so "N samples" has ONE meaning whichever engine a machine has. An in-shader
accumulation loop stayed refused for the reason above (all-or-nothing
per-strip cost fighting the strip pump's own bounding and evidence
machinery); instead the settle opens a SEQUENCE of N whole-frame strip jobs,
each armed exactly the way pass 0 is, so the pump, planner, fence groups and
evidence chain are untouched — measured flat per-pass strip counts on real
Iris: 152/258/258/300/258/258/258/258.

The accumulator is HOST-SIDE f32, not a float render target: ~2.1ms
against a ~390ms pass, one sync point per pass and outside any job, so
strip-planner never sees it. This is deliberate — the WebGL arm is the
FALLBACK arm and must not acquire an `EXT_color_buffer_float` dependency
on the devices that have the least capability.

Pass 0 is BYTE-IDENTICAL to the pre-supersampling frame, proved by building
twice and diffing: 0 of 120000 pixels differ on SwiftShader AND on real
Iris, max channel delta 0, the PNGs identical to the byte. That second run
is not ceremony — the escape port's lesson is that a classifier passed
SwiftShader clean and then real Iris flipped six "stable" rows, so whether
Mesa contracts `(vUv + 0.0) * 2.0 - 1.0` differently is a question only that
driver can answer. Edge energy falls 0.846x / 0.851x on the two adapters, so
the supersampling win is the object's own and not an artifact of the
rasterizer.

Sidecar R/G/B follow the existing arithmetic fold. Sidecar A does not: each
pixel retains the minimum encoded CoC among covered samples, while an
all-uncovered pixel stays at the far sentinel 255. This frontmost rule avoids
near/far cancellation at silhouettes and matches the WebGL host fold.

`?surfacesamples=N` is the escape hatch and the A/B instrument (N=1 restores
the exact single-pass behaviour). The override accepts integers 1–64 and wins
over the document setting for that page load. It is resolved once before the
renderer arms, disclosed beside Antialiasing in Quality, and supplied to both
WebGPU and WebGL; it is not a second engine-specific quality setting.

## Raster limits and tiled export

A frame's RASTER is bounded by the device, not the caller. The eight per-ray
buffers cost 44 B/ray (36 before the background-layer output/staging twin;
44 across five before the status side channel dropped the ray state's
MAP_READ twin), and it is the 16 B ray state as a BOUND
STORAGE buffer that a limit actually bites on. So `maxFrameRays =
min(maxBufferSize, maxStorageBufferBindingSize) / 16` — unchanged by that
change, which is worth stating because it was expected to move: a cheaper
readback cuts what a frame COMMITS, but the ceiling was never the total,
only the widest bound buffer. A frame that would exceed it throws
`SurfaceComputeFrameSizeError` up front, before reaching the kernels —
because WebGPU refuses SILENTLY here: an over-limit `createBuffer` call
returns an invalid buffer plus a validation error, and the first actual
REJECTION shows up at a staging `mapAsync` call ("Mapping WebGPU buffer
failed: Invalid buffer"). That was the field report: a 4x Save-PNG whose
32.5M rays wanted a 520 MB state buffer inside a ~1.4 GB frame, with the
size that caused it appearing nowhere in the error.

That ceiling is NOT met against the per-dispatch one
(`surfaceComputeMaxDispatchRays`, 4,194,240 rays at the workgroup limit this
renderer never raises) even though the dispatch ceiling is the lower of the
two on a spec-minimum device. They answer different questions — how much
memory may a frame commit, versus how much work may one submission carry —
and meeting them here would make a 4K pane trace soft for a bound no single
dispatch has to meet. The march slice and the free shade batch clamp at the
dispatch ceiling themselves; see "The free shade queue drains whole" above.

Both callers size against the ceiling. The live pane FITS
(`fitSurfaceComputeRaster`): one frame IS the image, so a hidpi raster past
the ceiling traces soft and blits up — the preview tier's own mechanism,
disclosed once per session. A capture TILES (`tileRows`, `capture-tiles.ts`), also
capped at `MAX_TILE_PIXELS`, so a device reporting gigabytes
of headroom still exports in ~144 MB pieces (~176 MB before the ray state's
staging twin went away; the 4M-ray cap itself is unchanged — it was chosen
against the watchdog and the allocator, not against the byte count).

`surface-scene-capture.ts`'s `captureSurfaceComputeFrame` traces the export as full-width
BANDS. Every band's spec is assembled in ONE synchronous span, because a
tiled export must outlive an auto-orbit/drift camera move — this is the
compute answer to the WebGL drain's frozen-uniforms approach. Each band is a
row range of the WHOLE image's projection, traced at the FULL image's trace
eps, with the backdrop pair left as the WHOLE image's stops and a
`bgOffset`/`bgExtent` pair carrying the band's own place in that image
instead — `look/background-shape.ts`'s shared shape reads FULL-IMAGE
coordinates, so a band just reports where it sits rather than re-deriving
its own two-stop sub-range. This retired `surfaceComputeBandStops`, which
existed only because a LINEAR ramp restricted to a sub-rectangle is still
linear; a non-linear shape has no such restriction to remap onto, while
re-deriving `imageUv` per pixel from the full extent works for every shape,
linear included. Band frames run with `capture: true`, outside the live
pane's seed chain. One band is the whole image on an ordinary export, and
that path is byte-identical to the untiled path (an absent
`bgOffset`/`bgExtent` defaults to offset `(0, 0)` and extent equal to the
frame's own raster).

Band completion never blurs a band. Host recomposition writes the band's CoC
byte into the otherwise private color alpha while placing rows in the one
full-image RGBA allocation. When Surface depth of field is enabled, the shared
blit reads that metadata after the final band and filters the complete image
once, so kernel tiles create neither blur seams nor a second full-image sidecar
allocation. Background and DoF enable state are both frozen at capture arm.

`?surfacemaxrays=N` pretends a device ceiling for testing.
`scripts/surface-export-tile.verify.mjs` is the gate: tiled vs untiled
export of one pinned pose. It measured a mean difference of 0.002/255 with
0.006% of pixels off by more than 8 while a band still derived rays from
its own raster; it measures **0.0000/255, max 0** now — byte for byte —
and the bar is bit-exact. See "A band is bit-exact" below.

### The fence round-trip, and why Firefox is ~100x slower

**Firefox no longer pays it: see "Firefox answers when asked" below, which
brought its round-trip to 5 ms.** What follows is why the loop measures its own
round-trip at all, and its Firefox figures are from before that.

**MEASURED, and now SUBTRACTED — see the fix below.** A trivial WGSL kernel
(one float written per invocation, so the GPU work is nothing) timed three
ways on the same real AMD RX 7900 XTX, hardware adapters confirmed in both
browsers:

|                                     | batched dispatch | per submit | per FENCED submit |
| ----------------------------------- | ---------------: | ---------: | ----------------: |
| Firefox                             |         0.150 ms |   1.010 ms |    **100.960 ms** |
| Chrome (`--enable-features=Vulkan`) |         0.100 ms |   0.057 ms |      **3.265 ms** |

Those are pure round-trips. Firefox's landing on a round 100 ms suggests
`onSubmittedWorkDone` resolves on a polling tick — the price is per fence
whatever sits behind it. The platform ratio is 31x. The renderer's own
calibration probe re-measures both numbers every session and agrees:
2.35-2.42 ms in Chrome, 84.3-100.0 ms in Firefox.

WHAT ONE FULL-PANE LIT PASS PAYS, from `?surfacetrace` on the same machine
(cathedral, 1920x1057): `frame start rays=2029440 … shadeHitCap0=4096`,
then `frame done passes=517 hit=1940489 miss=88951` in 25,970 ms. So 517
fenced dispatches cost 1.69 s in Chrome — 6.5% of the frame, real but not
the story — and 52 s in Firefox.

THE AMPLIFIER WAS THIS FILE'S OWN ADAPTIVE SIZING. The loop's dispatch
timing (then `dispatchTimed`, now
`SurfaceComputeSubmissions.flush`) returns
`performance.now() - t0` measured ACROSS its own
`await device.queue.onSubmittedWorkDone()`, so fence latency was inside the
number `nextShadeHitCost`, `nextShadeBatchSize`, `nextLightingRayCap` and
the march's per-ray·step EMA read. On Firefox every dispatch therefore
priced at >=84 ms however little work it did, and the models concluded the
GPU was desperately slow.

THE TWO LADDERS FAIL DIFFERENTLY, which the first write-up of this section
got wrong by treating them as one. `nextLightingRayCap` compares against a
50 ms target, which a ~100 ms fence puts permanently out of reach: the LIT
ladder can only ever quarter, `Math.floor(cap / 4)` walks it to
`SURFACE_COMPUTE_WORKGROUP_SIZE`, and a 640x360 lit settle measured **1102
hit dispatches for 71.5k hits — 65 each, the one-workgroup floor**. The
UNLIT hit ladder cannot be quartered by a fence that size at all:
`nextShadeBatchSize` quarters past `budgetMs * 2` and `shadeHitBudgetUs`'s
own floor is `SURFACE_COMPUTE_PASS_TARGET_MS` (250 ms), and the budget
inflates with the very intercept the measurement inflated — so it reaches
4096 on Firefox even unfixed, and what the fence costs there is march
slicing and dispatch count instead.

THIS IS `strip-planner.ts`'S OWN BUG ONE ENGINE OVER. That file subtracts
`SURFACE_STRIP_SYNC_TAX_MS` before pricing marginal trace work precisely so
a fixed per-sync cost cannot ratchet strips into a 1px absorbing state —
"a single ms/px number absorbs whatever fixed cost the constant
under-states, which is a ONE-WAY RATCHET". Its record also says a flat
subtraction was not enough on its own there, and the answer it grew is a
two-term model. The compute arm's answer is narrower because it ALREADY
has that model: the residue lands in `nextShadeHitCost`'s intercept and
sizing reads the marginal alone. The march's own model is single-term
(µs per ray·step) and does absorb the residue, but shrinking dilutes
nothing there — `SURFACE_COMPUTE_MARCH_CHUNK_MIN` floors the slice and a
bigger slice spreads the same residue over more ray·steps, so that term
falls as the chunk grows instead of ratcheting.

**THE FIX: measure the session's own round-trip and subtract it at one
chokepoint.** The loop calibrates on its first dispatch — one leading
alignment NULL dispatch plus five COUNTED ones (this frame's real pipeline
and bind group at ZERO workgroups, so a genuine submit-and-fence with no
GPU work, no side effect and no dependence on what the params buffer
holds; see "The first probe was a different population" just below for
why there is an alignment probe at all) — and thereafter returns BOTH
currencies: `wallMs`, the honest wall clock the tally and the trace lines
use, and `workMs`, that minus the fence, which is the only number any
sizing model or capacity ladder may read. The calibration hangs off the
first real dispatch rather than the top of `runFrame` so a frame that never
reaches one — the params-write seam the tiling tests stop at — never pays
for it, and it sits inside the frame's own in-flight accounting so
`destroy()` still drains it, with the frame token re-checked between probes
so cancellation stays responsive.

THE STATISTIC IS THE **MINIMUM** OF THE COUNTED PROBES, not the median. The
two errors are not symmetric: under-stating the round-trip leaves part of a
fixed cost in the number and is bounded by how much was left, while
over-stating it makes every dispatch read cheaper than it was — and
`nextShadeHitCost` reads `workMs` DIRECTLY, with the capacity ladder above
it binding nothing once the model is calibrated, so on that path the only
rate limit is `SURFACE_COMPUTE_SHADE_MARGINAL_DECAY`'s halving per update.
The probes are also back-to-back on a cold device, so the outliers a
five-sample run really carries are HIGH ones, which a median admits and a
minimum rejects. Under a polling-tick fence the subtraction under-states
what it removes anyway (a dispatch is charged the tick it lands in, less
one whole tick), so the residue is bounded by one fence quantum — a claim
the next subsection found was not yet true of the probes actually being
minimized, and fixed.

MEASURED before/after, same machine on `DISPLAY=:0`, production build, the
`scripts/surface-fence-cost.probe.mjs` fixture (a Sierpinski tetra under a
pure-mandelbox fold FINAL), one antialiasing pass, settle frame's own
duration read off the trace:

| arm                        | Chrome before | Chrome after | Firefox before | Firefox after |
| -------------------------- | ------------: | -----------: | -------------: | ------------: |
| unlit, 1280x720            |       1271 ms |      1191 ms |      32,291 ms |     13,221 ms |
| dispatches (march + shade) |      39 + 101 |     38 + 101 |      148 + 145 |      43 + 107 |
| LIT, 640x360               |        801 ms |       844 ms |     138,854 ms |      6,845 ms |
| dispatches (march + shade) |       30 + 43 |      29 + 42 |      91 + 1102 |       29 + 42 |
| lit ray cap, final         |          4096 |         4096 |        **128** |          4096 |

So Firefox's LIT settle is **20.3x** faster and its unlit one **2.44x**,
while Chrome is unmoved — its round-trip is 2.4 ms and the calibration
costs ~12 ms once per session. `scripts/surface-fence-cost.probe.mjs` is
the gate; its LIT arm is the discriminating one, and its verdict is the
pinning's machine-independent signature (a pinned ladder carries exactly
one workgroup per dispatch however fast the GPU is) rather than a
stopwatch. These rows predate the pass-duration instrument and were taken
under the wall currency throughout — which on Chrome is now the `--ts=0`
arm, and on Firefox is still the default.

`--cover4` runs the same ladder questions against a 4D nonlinear IFS (a
pentatope base under a mandelbox FINAL — the slab the bounded midpoint
cover answers, the session whose per-DE work is 16x and whose shading taps
rode a one-piece cover probe then: `docs/surface-slice-thickness.md`).
MEASURED on the developer Iris Xe, Chrome, `--display=:0`, production
build, one antialiasing pass, 1280x720, with the 3D fold-lens fixture as
the same-machine control (different documents, so read the machinery, not
the frame times): the cover session priced all 101 fence groups from the
GPU instrument (`ts=on`, 0 wall), calibrated a 2.36 ms round-trip, climbed
its hit cap 64 → 4096, carried 372 hits per hit dispatch and settled in
8871 ms (settle frame 6450 ms); the control read 2.28 ms, cap 64 → 4096,
2225 hits/dispatch, settle 46,185 ms (frame 32,455 ms). The 16x work
changes the constants, not the shape — the ladders did not pin and the
grouping still engaged.

The Firefox arm is now MEASURED (Playwright Firefox 153.0, build 1538,
same machine, `--display=:0`, production build, one antialiasing pass,
`--viewport=640x360` per the header's standing note): the cover session ran
compute on the real adapter, priced 48/48 groups from the WALL share
(`ts=on`, fence round-trip 100.00 ms — over the 25 ms engagement ceiling,
so wall is the designed currency there), grouped 48 fences behind 60
dispatches, climbed its hit cap 64 → 4096, carried 292 hits per hit
dispatch and settled in 8577 ms (settle frame 4304 ms; a cold-cache run
took 43.9 s to its first frame, the next 253 ms). The Chrome arm was
re-run under the fixed predicate the same day: fence 2.34 ms, 102/102
groups gpu-priced, PASS. THE ARM FOUND AND FIXED A
GATE DEFECT: the no-pin "instrument must engage" assertion ignored the
session's own calibrated fence, so Firefox's correct wall pricing failed
every cover run; the check now asserts the app's measured rule in BOTH
directions — gpu-priced groups required at or under the 25 ms
`SURFACE_COMPUTE_TS_FENCE_COST_MS` ceiling, wall pricing required above it
— so Chrome's engagement and Firefox's wall default are pinned by the same
predicate instead of by a browser's name.

#### The first probe was a different population

**A SECOND DEFECT IN THE SAME CALIBRATION, found after the fix above
shipped and measured live.** Nine runs of `scripts/surface-fence-cost.probe.mjs`
on this machine (real AMD RX 7900 XTX, `DISPLAY=:0`, production build)
traced calibrated round-trips of 56.94, 70.60, 41.84, 94.40, 84.18, 91.18,
88.46, 16.42 and 55.84 ms — scattered across most of the ~100 ms tick
the section above measured as Firefox's true per-fence cost. The 16.42 ms run's own
probe list read `16.42,100.56,100.26,100.12,100.16` — one low, variable
first probe followed by four probes clustered at essentially one tick —
and its settle ran **121,519 ms** (1011 shade dispatches at 71 hits each,
`--display=:0`, exit 3): the under-subtracted 16.42 ms pinned the lit
capacity ladder at the one-workgroup floor for the whole session, the
exact regression the fix above exists to prevent. Every one of the nine
runs shared that shape: a low first probe, then probes 2-5 within a
fraction of a millisecond of 100 ms.

THE MECHANISM: Firefox resolves `onSubmittedWorkDone` only on a ~100 ms
polling tick (`WebGPUParent`'s `MaintainDevices` timer, Mozilla bug
1870699), not at submit time. `SurfaceComputeClock.calibrate` had no fence to
follow before its first probe — it hangs off the session's first real
dispatch, so probe #1 is submitted at whatever phase of that tick the app
happened to reach it — while every later back-to-back probe is submitted
right after the PREVIOUS one resolved ON a tick, so it must wait a whole
tick. Probe #1 draws from a roughly uniform (0, 100] population; probes
2-5 draw from a population clustered near 100 ms. `Math.min()` over a
mixed sample is therefore overwhelmingly probe #1's draw, not a stable
platform constant — the calibration was sampling a DIFFERENT population
from the one it gets subtracted from, since every real frame-loop
dispatch (the group's flush, a staging read's `mapAsync`) is, like probes 2-5,
submitted shortly after an awaited fence.

`scripts/webgpu-fence-phase.repro.mjs` confirmed this away from the app
entirely (fresh page per rep, one launched browser, same discipline as
`webgpu-staging-ceiling.repro.mjs`), 20 reps on the same RX 7900 XTX:

| cell                                                                     | finding                                                                                                                                                                                        |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A — cold, random 0-250ms sleep, 11 back-to-back probes                   | Firefox probe #1 min/med/max 11/54.5/99 ms; probes #2-11 99-100/100/≤112 ms. Probe #1 was the minimum of probes 1-5 in **20/20** reps. Chrome: probe #1 min in only 6/20 (chance), all ~2.5 ms |
| B — one unmeasured alignment fence, then aligned + host-delay `δ` probes | wall ≈ 100 − δ across the whole 0-50ms range tested (δ=0/5/20/50 → medians 100/95/80/50 ms), busy-wait and `setTimeout` alike. Chrome: flat ~2.5 ms regardless of δ                            |
| C — after `mapAsync`                                                     | `mapAsync` round-trip itself min=93 med=100 max=111 ms; the dispatch submitted immediately after reads the same — `mapAsync` resolves on the SAME timer as `onSubmittedWorkDone`               |
| D — real GPU work, aligned (δ≈0)                                         | ~5ms work read min=99 med=100 max=104 ms of wall; ~150ms work read min=200 med=200 max=206 ms — one and two ticks exactly, confirming `wall = ceil((δ+W)/T)·T − δ` at δ≈0                      |

THE FIX: one unmeasured **alignment** fence before the counted probes
(`SURFACE_COMPUTE_FENCE_ALIGNMENT_PROBES = 1`), so the calibration
now times `1 + SURFACE_COMPUTE_FENCE_PROBES` dispatches and
`surfaceComputeFenceRoundTripMs` unconditionally discards the leading one
before taking the minimum of the rest — every counted probe now lands at
the same tick-aligned phase a real dispatch does. THE BOUND THAT MAKES
SUBTRACTING A ~FULL TICK SAFE: a tick-aligned probe (host delay ≈ 0) is
the LARGEST fence a tick-aligned dispatch can ever be charged, so the
aligned minimum cannot exceed one tick; a real dispatch landing with some
host delay reads up to that delay cheaper, so `workMs = max(0, wallMs −
fenceMs)` under-reads true work by less than one tick — the "residue
bounded by one fence quantum" claim two paragraphs up, now actually true
of the population being minimized, where a random-phase first probe could
previously leave up to a whole extra tick unsubtracted in every reading.

THIS SUPERSEDES THE BIMODAL-MINIMUM CAVEAT BELOW (under "Fewer fences").
Of the fixes that reading invited — more probes, a median-of-modes,
re-calibrating on near-zero work — none addresses the cause. MORE PROBES would not
have helped: every additional back-to-back probe after a cold start joins
the SLOW population, so the minimum still lands on probe #1 regardless of
count. A MEDIAN would have read ~100 ms on every one of these runs, since
only one probe is off-phase — but it OUTVOTES the wrong sample rather than
removing it, and gives back the minimum's rejection of HIGH outliers, the
over-subtracting direction. Re-calibrating on near-zero work would repair
the constant only after frames had already paid for it, and a mid-session
re-probe is aligned only because a fence happens to precede it — which is
the alignment fence, arrived at late.

AFTER THE FIX, same machine, same fixture, same gate, production build,
every run exit 0 and every run on a hardware adapter. The discarded
alignment probe still drew anywhere from 1.50 to 76.10 ms — run 4 of the
unlit arm would have calibrated at 1.50 ms before — while the counted
minimum landed within half a millisecond of one tick every time:

| arm (runs)                | calibrated ms | alignment probe ms | settle ms (before, same session) | lit cap |
| ------------------------- | ------------: | -----------------: | -------------------------------: | ------: |
| Firefox unlit 640x360 (6) |  99.78-100.02 |         1.50-76.10 |            4106-4402 (4499-5113) |       — |
| Firefox LIT 640x360 (6)   |  99.62-100.10 |        34.64-59.70 |  4273-4661 (4534, 5150, 121,519) |    4096 |
| Chrome unlit 1280x720 (2) |     0.67-2.38 |                  — |                        1088-1114 |       — |
| Chrome LIT 640x360 (2)    |     2.34-2.40 |                  — |                          744-755 |    4096 |

Firefox's lit hit dispatches carried 1660-1699 hits each on all six runs,
against the pinned floor's 71. Chrome's round-trip has no tick to align
to, and its settles are unmoved.

WHAT WAS STILL OWED, and is now done. After the fix a Firefox settle frame
was very nearly its fence COUNT times its fence latency — 150 fences x
~100 ms against a 13.2 s frame — so the remaining 8-11x against Chrome was
the per-fence price itself rather than the sizing. The lever for that is
fewer fences, and it is the next section.

It was ENGINE-WIDE rather than specific to any feature: every
compute-preferred session (fold-shaped 3D, escape-time, bulb and EVERY 4D
system) runs this loop.

#### Firefox answers when asked (`gpu-wait.ts`, 2026-12-23)

The 100 ms tick is not the only time Firefox looks: it also notices finished
work on the way whenever anything is submitted. So a wait that makes an empty
submission, `queue.submit([])`, every 4 ms hears of it within milliseconds.
Median of ten waits, one job at a time, Playwright Firefox 159.0 on the RX 7900
XTX:

| A job that Chrome reports after | 3 ms | 4 ms | 6 ms | 27 ms |
| ------------------------------- | ---: | ---: | ---: | ----: |
| Firefox, waiting                |  100 |  100 |  100 |   100 |
| Firefox, empty submissions      |    9 |    9 |   13 |    31 |
| One empty submit after the job  |  100 |  100 |  100 |   100 |

One empty submission right behind the job does not help, because the job is not
done yet when Firefox looks. An empty command buffer works no better than an
empty list.

Every wait of this renderer goes through `gpuDone`, `mapAsync` included. It asks
each queue once: an empty job that goes unnoticed for 25 ms means the browser
has to be made to look. Chrome's queues answer in 3 ms and are left alone, since
the empty submissions made a picture of long jobs 4% slower there.

The calibration above now reads 4.1 to 4.9 ms in Firefox, after an alignment
probe of 51. That is under the pass-duration instrument's 25 ms ceiling, but each
reading of the GPU's clock is one more wait in which Firefox has to be made to
look, and it costs more than it is worth: with it the pictures below took 2.9,
2.9, 3.3, 5.1 and 16.2 s. So a browser that has to be made to look goes on timing
its groups by the wall. From the click on Surface to the finished picture at 800
x 500, in the ordinary light:

| Scene               | Firefox before | Firefox now | Chrome |
| ------------------- | -------------: | ----------: | -----: |
| Mandelbulb          |         25.1 s |       2.0 s |  1.6 s |
| Mandelbox           |         25.1 s |       2.0 s |  1.8 s |
| Pentatope (4D)      |         27.9 s |       2.3 s |  2.1 s |
| 24-Cell Flake (4D)  |                |       4.1 s |  3.6 s |
| Hyper-Menger Sponge |                |      15.2 s | 14.4 s |

`scripts/surface-fence-cost.probe.mjs` holds each browser to its round-trip and
its clock. In Firefox its lit picture at 640 x 360 went from 4,644 ms to 880, and
the one at 1280 x 720, which was not finished after 300 s, takes 1.6 s.

### Fewer fences: dispatches are grouped, the fence is paid per group

**A DISPATCH IS STILL ITS OWN SUBMISSION. What changed is how many of them
one `onSubmittedWorkDone` stands behind.** The submission is the i915
preemption boundary and the reason this loop bounds every piece of work it
hands the driver; the FENCE is a host round-trip that costs the same
whatever sits behind it. Those are two different bounds, and only the
second was being paid per dispatch for no reason. `strip-planner.ts` made
exactly this trade once already on the WebGL arm — strips go out as
individually flushed draw groups, fenced only per
`SURFACE_STRIP_FENCE_GROUP_MS` of predicted work — and the work target here is
deliberately that file's 300 ms. The DISPATCH cap is not: it is a measured
browser ceiling, and it is the next-but-one paragraph.

**A MODEL PREDICTION IS THE WRONG INPUT HERE, AND THE FIRST DRAFT OF THIS
WORK USED ONE.** Both schedulers SIZE a dispatch to hit a target —
`marchChunkFor` divides the pass target by the per-ray·step EMA,
`shadeHitBatchSize` divides the hit allowance by the marginal — so a
dispatch's model-predicted cost is that target BY CONSTRUCTION. Measured on
Firefox at 640x360, every march slice of a settle predicted exactly
250.0 ms while measuring 26-29 ms of fence-free work, and a group sized off
that prediction closed at two dispatches on a lane where six were
affordable. The prediction carries no information; only the measurement
does.

SO FOUR BOUNDS CLOSE A GROUP, whichever comes first — the first three in
`surfaceComputeFenceGroupSize`, the fourth in
`surfaceComputeFenceGroupStagedFull`:

- **the bytes the group has staged**, `SURFACE_COMPUTE_FENCE_GROUP_STAGED_BYTES`
  (1 MiB): every `queue.writeBuffer`/`writeTexture` since the last fence —
  params blocks, ray lists, the frame's own uniforms and textures. It is
  asked BEFORE a dispatch stages its writes, so a raster-sized ray list never
  joins a group already holding staging, and again once the dispatch is
  submitted. It only ever shrinks a group: an EMPTY group never closes, so a
  dispatch whose own writes pass the ceiling still goes out, as a group of
  one, and no fence is skipped. The evidence is the staging repro's table
  below — row C (four dispatches, two 16 KB writes each) 0/20, row D (the
  same plus 8 MB) 7/20, row E (8 MB behind a group of one) 0/20, row F
  (32 MB across four dispatches) 13/20: staged VOLUME behind one fence is
  what kills. After the device seed the volume left is the ray lists — a
  march slice's list, and the free queue, which drains whole (3.7 MB at
  1280x720). The bound binds under `?surfacefencegroup` too, which is what
  made raising the count safe at any raster. It cannot fix row G: a
  single dispatch whose own list is tens of megabytes;

- **twice the lane's worst MEASURED per-dispatch work this frame**, against
  `SURFACE_COMPUTE_FENCE_GROUP_MS`. This is
  `surfaceComputeLightingFenceGroup` from the removed medium, constant for
  constant, and its reasoning holds unchanged: a running MAX can only be
  raised by a later, slower dispatch, which is the safe direction for a
  decision about how much work to queue. The maximum is per FRAME, so an
  expensive band cannot pin the group size for a session, and a lane whose
  dispatches really do measure at the pass target gets groups of one —
  which is how grouping stays off the frames that never needed it;
- **the dispatch count**, `SURFACE_COMPUTE_FENCE_GROUP_MAX`, which is a
  MEASURED BROWSER CEILING and not a tuning constant — see below. It binds
  in the case the work exists for, since a frame of queue-limited slivers
  measures almost nothing per dispatch, and it also keeps one measurement
  from being spread so thin it says nothing about any member;
- **the caller's own deadline** — the time before the next progressive
  present falls due, or before the frame budget cuts. Queued work is
  present debt and cancellation debt: the screen has to keep developing
  through a long drain, and a budget cut has to be able to land. A caller
  with nothing left to spend gets a group of one, which is the
  pre-grouping loop exactly.

**FIREFOX LOSES ITS DEVICE AT FOUR QUEUED DISPATCHES, AND THAT IS WHAT
SETS THE CAP.** Measured on this repository's AMD RX 7900 XTX on
`DISPLAY=:0`, the fence gate's own fixture, production build: with four or
more dispatches behind one `onSubmittedWorkDone`, the settle frame's FIRST
march sweep raises `Uncaptured WebGPU error: Not enough memory left`, the
device is lost, and the session falls back to the WebGL tracer. Reproduced
at `--fencegroup=4` and `=6`; clean at 1, 2 and 3.

| `--fencegroup` | 640x360 | 960x540 | 1280x720 |
| -------------- | ------- | ------- | -------- |
| 1, 2, 3        | compute | compute | compute  |
| 4, 6           | LOST    | —       | —        |

THAT TABLE IS THE HISTORY, NOT THE PRESENT: the prefill that made four
fatal left the queue when `runFrame`'s seed replaced the three staged
uploads (below), and the re-measurement that raised the cap is under "THE
CAP ROSE TO EIGHT" further down this section.

#### It is a VOLUME, not a count — what the app-free reproduction settled

THE FIRST READING OF THAT TABLE WAS WRONG, and it was wrong in the half
that pointed at a fix. It read "a COUNT, not a volume: three survive at
every raster tried, and the writes outstanding when it dies are ~16 KB
each", named OUTSTANDING QUEUE WRITES as the likely quantity — two per
dispatch, the params block and the ray list — and concluded that lifting
the cap was gated on unifying those two into one write per sweep. The
quantity was right; the writes named were not, and that unification would
have bought nothing.

`scripts/webgpu-staging-ceiling.repro.mjs` settles it away from this app
entirely: a routed one-line HTML page on an `https:` origin, a fresh
browser per rep, no build and no server, so what it measures is the
BROWSER. Firefox 153.0 (Playwright's build), the same RX 7900 XTX on
`DISPLAY=:0`, 10 rounds a rep.

TWENTY REPS A CELL, AND THAT IS THE MINIMUM THIS QUESTION TAKES — the
failure is stochastic, the same cell read 0/5 in one five-rep run and 5/5
in another, and the first draft of this section published a table of
five-rep cells that did not survive re-measurement. These are RATES:

| #   | queued behind ONE fence                             | died  |
| --- | --------------------------------------------------- | ----- |
| A   | 4 bare submits                                      | 0/20  |
| B   | 32 bare submits                                     | 6/20  |
| C   | 4 dispatches, 2 x 16 KB writes each (the app's own) | 0/20  |
| D   | C plus a frame's 8 MB prefill                       | 7/20  |
| E   | 1 dispatch, the same 8 MB prefill                   | 0/20  |
| F   | 4 dispatches, 2 x 4 MB writes each (32 MB staged)   | 13/20 |
| G   | 1 dispatch, a 32 MB prefill                         | 20/20 |
| H   | 4 dispatches, no writes, 128 MB merely HELD         | 0/20  |

**C against A** is the refutation: the app's own two writes per dispatch,
128 KB across a group, add nothing, so unifying them would have bought
nothing. **F against C** is the correction: the SAME dispatch count with
bigger writes kills 13/20, so the quantity is a VOLUME measured at fixed
count. **D against C** locates the app's volume — the frame's own PREFILL,
which `runFrame` stages before any dispatch. **E against D** says what a
fence group actually is: the same megabytes behind a group of one are
harmless, so the group is HOLD TIME on staging rather than a count of
anything. **H** rules out memory the device merely holds. And **B against
A** keeps the honest remainder: submissions do carry a cost of their own,
but it takes eight times the app's cap to reach a rate that 8 MB of
staging reaches at four.

WHY HOLD TIME IS THE RIGHT WORD. Firefox reclaims a submission's staging
only when a poll observes its fence: `WebGPUParent` starts its timer at
`POLL_TIME_MS = 100` and `MaintainDevices` calls
`wgpu_server_poll_all_devices`, and nothing polls at submit time
(Mozilla's bug 1870699, "Don't poll WebGPU from a timer"). That 100 ms
tick is the same one the section above measured from the outside as
Firefox's fence round-trip. `Not enough memory left` is wgpu's generic
`DeviceError::OutOfMemory` text rather than a report about VRAM — 23 of
this machine's 24 GB were free every time it fired.

**ROW G IS THE ONE NO FENCE GROUP CAN FIX.** A frame's prefill, while it
was staged, was 24 B/ray unlit (states 16, layer 4, colour 4) and 36 B/ray
lit, where the colour buffer widens to `vec4f` radiance — so 640x360 was
5.5 MB and 8.3 MB, and 1280x720 was 22 MB and 33 MB. The fence gate's unlit 640x360 fixture is
therefore cell D, dying at four dispatches a fence and clean at one, which
is its measured behaviour in the app. A LIT 1280x720 frame is cell G,
which dies 20/20 at a group of ONE, on the first fence, every run. That
has not been observed in the app yet, and only because a Firefox settle at
that raster does not complete inside 180 s to be observed at all.

A LOST DEVICE DOES NOT COME BACK IN THAT TAB. Across 20 probe reps that
actually killed one, 0 recovered: the replacement device cannot allocate
8 MB, and `requestDevice()` itself sometimes rejects with the same error —
at 0 ms, 500 ms and 3000 ms after the loss alike. So the one-way
"failed" verdict (`webgpu-access.ts`) is CORRECT rather than merely
conservative, and a retry-on-loss is a measured won't-do.

CHROME IS UNAFFECTED — 0/10 at 32 and at 512 bare submits a fence, and
0/10 on cell D, the exact shape that kills Firefox 7/20 — and it gains
nothing measurable from a wider group. **THE SHIPPED CAP OF TWO STOOD, FOR
A BETTER REASON THAN THE ONE IT WAS GIVEN, for as long as it stood:** the
failure is a RATE rather than a threshold, so "clean at three" was never a
property of three — it was one run of a cell whose neighbour at four dies
a third of the time — and the cost of being wrong is a compute-only
session, fold-shaped or escape-shaped 4D, losing its Surface renderer
outright with no way back. That rate logic is exactly why the cap's rise,
once the seed removed the volume, was MEASURED in the app rather than
assumed (below). **THE FRAME PREFILL IS NOW SEEDED ON THE DEVICE.** `runFrame` no longer
stages `color`, `layer` or `states` through the queue: one `seedFrame`
dispatch (`surface-de-gpu-helpers.ts`'s `surfaceComputeSeedWgsl`) writes all three
per ray — state `(-1, ACTIVE, 0, 0)`, the uncovered layer, the pixel's own
backdrop — reading the shade uniform the frame already uploads, so the
megabytes this ceiling is about stop being queued at all. What a frame
still stages is its 16-byte seed uniform, its params/shade uniforms and
the dispatches' ray lists. A same-size UPLOAD would not have been
equivalent: wgpu stages a `mappedAtCreation` or `writeBuffer` seed buffer
too, and row G is one such staging dying on its own. The colour seed can
change nothing in a completed frame — the shade entry overwrites every
terminal ray — so it is visible only on rays still active at a budget cut
and in mid-frame progressive presents.

**THE CAP ROSE TO EIGHT ON THE RE-MEASUREMENT THE PARAGRAPH ABOVE WAITED
FOR.** 2026-10-06, same machine, same fixture, production build. The gate
at pinned `?surfacefencegroup=4` and `=6` — the two counts the table above
lost — and `=8`, the candidate: every run clean on the compute engine and
a hardware adapter, across eight Firefox sessions (unlit 4/6/8 twice each
and 8 a third time, lit 8 once; no device loss, no uncaptured error) —
and the repro's row-C shape extended to a group of EIGHT, 0/20 at ten
rounds. `SURFACE_COMPUTE_FENCE_GROUP_MAX` is now 8, Chrome's own
`SURFACE_STRIP_FENCE_GROUP_MAX`: the smallest stack's is the bigger
number because the smallest stack's quantity left the queue. Measured
against the same run's cap-2 baseline (55 fences, settle frame 5006 ms),
the pinned arms carried 44-46 fences (45-46 unlit, 44 lit) and
4307-4517 ms — fences are the solid signal, the frame time its
~100 ms-a-fence consequence — and the unpinned default measured 47/4297
after the raise. What still bounds a
group: the staged bytes (1 MiB), twice the lane's worst measured work
against the 300 ms target, the caller's present/budget deadline — and the
count cap binds only on frames of queue-limited slivers, where it is the
whole reason they do not fence one at a time.

AND EACH LANE IS PILOTED. Until a lane's first group comes back measured
there is no measurement to size from, so that lane fences one dispatch at a
time — `surfaceComputeFenceGroupSize(null) = 1`, the shape the medium's own
pilot had. A shade group reads the HIT lane: a free batch has no cost of its
own to contribute, and pricing the group by the hits it also carries is the
conservative direction.

THE MEMORY QUESTION DOES NOT ANSWER ITSELF, and the paragraph that used to
stand here said it did. Its arithmetic is sound as far as it goes: each
queued dispatch writes its ray list through `queue.writeBuffer`, the march
slices PARTITION the active list and the shade batches partition the
queues, so a group's queued rays can never exceed the frame's own ray
count, which `maxFrameRays` bounds — at most one frame's active list, four
bytes a ray. What it missed is that the DISPATCHES were not where a frame's
staging was. `runFrame`'s three PREFILL writes preceded them and were an
order of magnitude larger, and they were the ones that reached the browser
ceiling above. With those writes replaced by the device seed, the partition
bound IS the frame's raster-scaled staging now: the ray lists, at most one
frame's worth across a group — 0.9 MB at 640x360, 3.7 MB at 1280x720. The
free queue drains whole, so an all-miss sweep can stage that much in ONE
write. That is what the staged-bytes bound above is for: a group closes
before a list that would carry it to 1 MiB joins it, and a list past 1 MiB
fences alone, so the partition argument no longer has to carry this by
itself.

**THE ATTRIBUTION IS THE PART TO GET RIGHT**, because a group measures ONE
time for N pieces of work and the models below still reason per dispatch.
The fence subtraction becomes one fence per GROUP, and then — on the wall
currency, the currency this section was written under and the one polled
backends still take:

- the march's per-ray·step EMA takes the group's AGGREGATE rate, its
  fence-free work over its total ray·steps — which is what a single
  dispatch of the same total rays would have given. One measurement, one
  EMA update;
- the hit queue's two-term model takes the group AS a group:
  `nextShadeHitCost` gained a dispatch COUNT and fits
  `d·intercept + N·marginal` to the one measurement. Every property the
  single-dispatch form had survives — the fit is still EXACT, and the
  `intercept = PIVOT · marginal` invariant is preserved identically with
  `w = N/(N + d·PIVOT)` — and at EQUAL widths the joint fit and folding
  each member at the equal share are the same answer by algebra, which is
  what makes the two attributions in this list consistent where they
  overlap. Unequal widths are where they part, and the joint fit is the
  one that does not have to guess which member was expensive;
- the two capacity LADDERS (`nextShadeBatchSize`, `nextLightingRayCap`)
  judge one dispatch against a budget, so they take
  `surfaceComputeGroupDispatchMs`'s EQUAL share, applied once per member in
  submit order. Per member rather than per group because the watchdog sees
  dispatches and because folding a group into one ladder step would slow
  the doubling climb out of the cold cap by the group size. The
  queue-limited rule is unchanged and still per member: a batch the sweep
  could not fill may shrink a capacity and never grow it;
- a FREE batch is attributed ZERO and feeds nothing. Not a convenience:
  its shade-entry exit is two lines, so what a free dispatch costs really
  is the submission and the fence rather than work — the measurement two
  sections up, 3.2 ms per free dispatch on a stack whose fence was ~3 ms.
  A group of nothing BUT free batches has no priced member, so its work is
  shared over the frees for the trace's sake alone.

ON THE GPU CURRENCY every one of these reads the group's pass durations
instead of a wall share, and the attributions stop being estimates: the EMA
still takes the aggregate rate, but of the summed pass durations; the
two-term fit is unchanged, its measurement now the group's GPU sum; the
ladders judge each member's OWN duration, so the equal share's one guess —
which member was expensive — is answered by the instrument instead; and a
free batch carries its own measured duration, which is the same two-lines
point seen through the instrument (its device time really is ~0). The
attribution rule per lane is fixed either way: wall shares stay equal,
GPU durations stay their own.

`?surfacefencegroup=N` PINS THE GROUP COUNT outright, and `=1` is the
pre-grouping loop value for value — which is how the rows below were taken:
ONE build, the two arms back to back,
`scripts/surface-fence-cost.probe.mjs --fencegroup=1` against the same
script with no flag. Against a remembered number from another checkout they
would not be comparable, because the thing being measured moves (the
calibration caveat at the end of this section).

MEASURED, this repository's AMD RX 7900 XTX on `DISPLAY=:0`, production
build, that gate's fixture, one antialiasing pass, the settle frame's own
duration off the trace. Firefox at 640x360 because it does not settle this
fixture at 1280x720 at ANY group size, the pre-grouping loop included:

| arm                    |   1 fence/dispatch |           grouped |
| ---------------------- | -----------------: | ----------------: |
| Firefox unlit, 640x360 | 6600 / 6820 / 7112 | 4707 /4704 / 4908 |
| fences (whole run)     |        73 /75 / 76 |       54 /55 / 55 |
| Firefox LIT, 640x360   |               6623 |              4644 |
| fences                 |                 73 |                54 |
| Chrome unlit, 1280x720 | 1319 / 1344 / 1311 | 1191 /1194 / 1235 |
| fences                 |      138 /138 /138 |       93 /95 / 95 |
| Chrome LIT, 640x360    |    892 / 880 / 867 |    893 /848 / 858 |
| fences                 |        71 /73 / 71 |       53 /53 / 53 |

So **Firefox settles 1.4x faster** and Chrome 1.09x unlit, flat lit — which
is the shape the fence price predicts: Firefox's calibrated round-trip on
those runs was 59-85 ms against Chrome's 2.4, so ~80% of a Firefox settle
frame was fence and ~25% of a Chrome one. DISPATCH COUNTS ARE UNCHANGED in
every arm (Chrome 37+101 both sides, Firefox 30+43 both sides): the design
claim is that only the fence count moves, and the table is where that gets
checked rather than asserted.

THE EMA MUST FOLD PER MEMBER FOR THAT TO BE TRUE, and the first version of
this did not. Folding a group's aggregate rate ONCE per group slows the
per-ray·step EMA's convergence — and with it `marchChunkFor`'s climb — by
the group size, which measured as a 141-dispatch Chrome settle becoming a
210-dispatch one at the same wall time: more, smaller slices, each still
paying a submission. The measurement covers `d` dispatches' worth of
ray·steps, so it is `d` dispatches' worth of evidence, and it is folded `d`
times.

A CAVEAT ON READING ANY OF THESE ROWS, and on the gate itself, AS MEASURED
AT THE TIME: the session's calibrated round-trip was BIMODAL on Firefox.
Eight consecutive runs of one fixture calibrated 77.8, 78.3, 18.6, 81.4,
37.2, 3.3, 59.0 and 67.2 ms, and one logged
`probes=71.36,100.22,100.16,99.94,100.36` — so the MINIMUM of five probes
could be a lucky fast one against a ~100 ms typical. When it landed low the
residue stayed inside every sizing model and the same frame measured
11.1 s (calibrated 18.6) or 29.3 s (calibrated 3.3) against the 4.7 s
median, on BOTH arms. The rows above are therefore matched by calibrated
round-trip rather than averaged over runs, and the low-draw runs are
reported here rather than dropped. Grouping MITIGATED that defect — the
subtraction is one fence per GROUP, so the residue was divided across the
group's dispatches — but did not fix it. **DIAGNOSED AND FIXED**: "The
first probe was a different population" under the section above names the
mechanism (a cold first fence samples a different, faster tick phase than
every later one) and the fix (one unmeasured alignment fence).

### What the driver's job timeout actually bounds

**A SINGLE DRIVER JOB IS CUT AT ~2.0 s ON THIS MACHINE, AND THE FENCE GROUP
IS NOT THE UNIT THE WATCHDOG COUNTS.** Both halves are measured, and the
second refutes the reading this loop was built on.

The question was forced by a loss the instruments could not explain. A
1920x1057 cathedral settle on the RX 7900 XTX lost its device at 182 s with
`amdgpu: ring gfx_0.0.0 timeout ... Process chrome`, while the renderer's own
`?surfacetrace` reported a worst per-dispatch time of 40 ms against a 50 ms
target. Something the driver timed was three orders of magnitude off what the
instrument reported, and until that is explained every dispatch-width bound in
this file is set against a number that does not bound the thing that kills the
device.

`scripts/webgpu-job-watchdog.repro.mjs` asks it away from this app entirely, in
`scripts/webgpu-staging-ceiling.repro.mjs`'s shape: a routed one-line HTML
document on an `https:` origin Playwright fulfils itself, no build, no server
and none of this app, a fresh browser per rep. Its arms all spend the SAME
total GPU time and differ only in how that total is handed to the queue —
`single` (one submit carrying the whole total), `serial` (K submits, EACH
awaited on its own fence), `group` (K submits behind ONE fence — the app's
fence group), and `multicb` (ONE `queue.submit([cb1..cbK])` of K command
buffers, which separates "several submit calls" from "several command
buffers").

MEASURED 12 September 2026, RX 7900 XTX, Chrome on `:0`, WebGPU adapter
`amd rdna-3`, kernel 7.0.0-29. `ring` is what `journalctl -k` recorded during
that row:

| arm     | shape       | total   | outcome               | ring      |
| ------- | ----------- | ------- | --------------------- | --------- |
| single  | 1 x 2000 ms | 2000 ms | survived (fence 2004) | clean     |
| single  | 1 x 3000 ms | 3000 ms | DIED                  | gfx reset |
| single  | 1 x 6000 ms | 6000 ms | DIED                  | gfx reset |
| serial  | 6 x 500 ms  | 3000 ms | survived              | clean     |
| serial  | 6 x 667 ms  | 4002 ms | survived              | clean     |
| serial  | 6 x 1000 ms | 6000 ms | survived              | clean     |
| group   | 3 x 500 ms  | 1500 ms | survived              | clean     |
| group   | 6 x 250 ms  | 1500 ms | survived              | clean     |
| group   | 2 x 900 ms  | 1800 ms | survived              | clean     |
| group   | 2 x 1000 ms | 2000 ms | survived              | clean     |
| group   | 2 x 1200 ms | 2400 ms | survived              | clean     |
| group   | 2 x 1400 ms | 2800 ms | survived              | clean     |
| group   | 2 x 1500 ms | 3000 ms | DIED 4 of 5 runs      | clean     |
| group   | 6 x 500 ms  | 3000 ms | DIED 1 of 2 runs      | clean     |
| group   | 12 x 250 ms | 3000 ms | DIED                  | clean     |
| group   | 6 x 667 ms  | 4002 ms | survived              | clean     |
| group   | 6 x 1000 ms | 6000 ms | DIED                  | clean     |
| group   | 12 x 500 ms | 6000 ms | DIED                  | clean     |
| multicb | 6 x 500 ms  | 3000 ms | DIED at 2042 ms       | gfx reset |
| multicb | 6 x 667 ms  | 4002 ms | DIED at 2033 ms       | gfx reset |
| multicb | 6 x 1000 ms | 6000 ms | DIED at 2063 ms       | gfx reset |

#### Four verdicts — two sharp, one refutation, one withdrawn

**1. ONE DRIVER JOB GETS ~2.0 s, not the 10 s amdgpu nominally gives its gfx
ring.** `single` survives 2000 ms (fence 2004 ms) and dies at 3000 ms;
`multicb` dies 2033, 2042 and 2063 ms into payloads of 4002, 3000 and 6000 ms —
the SAME instant regardless of how much work was behind it, which is what a
fixed deadline looks like. This is the reproducible, sharp number, and it is a
MACHINE's number: read it off the device in front of you, never off the
driver's documented default.

**2. K COMMAND BUFFERS IN ONE `submit()` ARE ONE DRIVER JOB.** That is the
whole of why `multicb` dies where `group` — the same K dispatches, the same
total, K separate `submit()` calls — does not. `surface-compute.ts` submits one
command buffer per submit, so it is clear of this; a caller that ever batched
command buffers to "save submissions" would be walking straight into it.

**3. THE FENCE GROUP IS NOT THE WATCHDOG'S UNIT, and the backlog reading is
REFUTED.** K separate submissions behind one `onSubmittedWorkDone` are K jobs
with K deadlines: 4002 ms of it survives, and 6000 ms survives when each second
is fenced. The prior reading — that a queued backlog accumulates into one
job — was already refuted by the kernel line that prompted this work:
`signaled seq=17130178, emitted seq=17130179` is a gap of ONE. Exactly one job
was emitted and unsignaled when the watchdog fired, not a backlog of as many
jobs as were queued.

**4. AN UNFENCED INTERVAL ALSO DIED NEAR 3 s — AND THIS ONE IS WITHDRAWN AS A
FINDING.** Every `group` death in the table is at a total of 3000 ms or more,
leaves NOTHING in the kernel log, and lands at the moment the interval's work
would have COMPLETED (2987, 2997, 2999, 3002, 3006, 5927, 5930 ms) rather than
at a deadline part-way through it. It was a rate rather than a threshold —
2x1500 ms died on four runs of five, 6x500 ms on one of two, and 6x667 ms not
at all — and it was first written up here as an open question about how much of
a backlog reaches the ring as one busy period.

THAT READING DOES NOT SURVIVE THE OBVIOUS ALTERNATIVE. These rows were taken on
a machine whose other workloads nobody was tracking, and an intermittent death
at a threshold nothing else in the probe shows is exactly what a second process
competing for the GPU produces. The machine's owner raised it, and there is no
record that can settle it: `sar` shows both windows equally quiet on CPU (4-8%
user, loadavg ~1 on 16 cores) but records NO GPU utilisation at all, which is
the only kind that would have mattered. VERDICTS 1 TO 3 ARE UNAFFECTED — a
fixed deadline landing at 2033, 2042 and 2063 ms under three different payloads
is not something contention manufactures, and verdict 3 rests partly on a
kernel sequence gap that is not a timing measurement at all. This one is not
load-bearing anywhere and should not be treated as measured until it is re-run
under `scripts/lib/machine-quiet.mjs`, which now attributes GPU busy time per
process so a contended run reports itself instead of being believed.

**A CLEAN JOURNAL IS NOT A CLEAN RUN.** Only the over-long single job takes
the logged `ring gfx_0.0.0 timeout ... Ring reset succeeded` path. The
withdrawn interval deaths lost the device with `A valid external Instance
reference no longer exists.` and wrote NOTHING to the kernel log, and whatever
caused them, that much is worth keeping: a session that reads the journal to
decide whether the driver was involved can be told nothing at all and conclude
it was not.

#### What it bounds here, and what the existing reading got half right

THE DERIVED BOUND IS VERDICT 1'S, APPLIED TO THE WHOLE INTERVAL: hold the GPU
work queued between two fences to the ~2 s a single job gets. With verdict 4
withdrawn the justification is no longer a measured interval death but simple
conservatism — the host cannot see how much of its queued backlog the driver
takes as one busy period, and a fence group is at most two dispatches, so
bounding the group bounds each member well under the deadline either way. At this project's usual 4x watchdog margin that is
~500 ms per fence interval, which the shipped
`SURFACE_COMPUTE_FENCE_GROUP_MS` of 300 ms already respects — PROVIDED the
prediction it sizes against is right, which is precisely what failed at 182 s.

THE CEILING IS ~2.0 s AND THE LADDERS AIM AT 50 ms, so the shipped widths are
nowhere near it and this measurement does not, by itself, ask for one of them
to move. What it moves is what the numbers MEAN.

AND THE HEADROOM IS NOT THEORETICAL. Instrumented with the submit-time line,
the worst configuration anyone has lost a device on — the cathedral at
1920x1057, authored 32-cell medium, lit ceiling lifted to 65536 — settled all
eight passes three times out of three (327.7, 329.2, 328.0 s, no ring reset).
Across one of those settles' 11,475 fence groups the widest MEASURED interval
was 76.6 ms, and the widest single submission of ANY kind was a 245 ms present
readback: 26x and 8x under the deadline. Worth noting which of those is which —
the readback is the biggest thing this renderer hands the queue, it is not a
dispatch, and no ladder here sizes it. `docs/cinematic-surface-lighting.md`
carries that run's figures and the one difference it did find, which is that
the run that died was 1.6x slower per pass than the three that did not.

**"THE WATCHDOG SEES DISPATCHES, NOT GROUPS" IS HALF RIGHT, AND THE HALF IT
MISSES IS THE DEADLINE.** The ladders used to pace on `groupWorkMs / members`
— a group's wall divided by how many dispatches shared it — on exactly that
stated ground. The dispatches really ARE separate jobs, so the reading survives
verdict 3 and only verdict 3. But the quantity the deadline is denominated in
is the INTERVAL's work, so the per-dispatch share understates it by the group
size, and the frame's seed submits — which ride the first fence untracked —
are not in the divisor at all. A ladder may keep stepping per member; the group's own
work is what is held against ~2 s, conservatively rather than because an
interval was measured dying.
`surfaceComputeFenceGroupAllowanceMs` now holds its PREDICTED work there —
`min(SURFACE_COMPUTE_FENCE_GROUP_MS, 2000/4)`, which picks the shipped 300 ms
and so binds nothing today, and exists so that target cannot be raised on
throughput grounds, which is what raising it looks like, past the measured
ceiling without something refusing it. The group's MEASURED `workMs` is still
read by nothing.

**THE PASS-DURATION INSTRUMENT CLOSED THE CURRENCY HALF OF THIS.** Where it
engages (below), every ladder step judges the member's OWN measured
begin-to-end on the device — no split, no fence inside the number — and the
group's total GPU work is the sum of its members' own durations. The wall
currency (polled fences, `?surfacets=0`) still reads the equal share and
still carries this paragraph's gaps, bounded as the section below records.

**AND AN INSTRUMENT BUILT ON FENCES CANNOT SEE ITS OWN FATAL DISPATCH.** Every
number this renderer records is taken when a fence resolves. The submission
that kills the device never resolves, so it is never recorded, and "the worst
dispatch we measured was 40 ms" is a statement about the SURVIVORS alone. That
is the gap the probe was written to explain, and it does not close by making
the existing number more accurate.

#### The march lane's true-cost cap (2026-10-05, the pane-scale fold-4D trips)

**THE MARCH LANE'S SIZING HAD NO WATCHDOG BOUND AT ALL, AND THE CLASS IT
COULD SIZE REACHED 3 s OF TRUE WORK.** The trigger, MEASURED 2026-10-05
pricing the progressive-present wall share (the baseline session of the
pane-scale 4D fold watchdog investigation): a
hyperkifs — 16-map fold4 — Surface entry at the 1920x1080 pane (2.07M rays,
8-sample settles, `?surfacetrace`, real driver) lost its device ~19 s in five
times one evening with `ring gfx_0.0.0 timeout`, each time exiting compute for
Points as a compute-only session must. Thirteen settle jobs on a QUIET machine
(the same scene, same pane) reproduced nothing — worst measured dispatch
515 ms — because the killing dispatch's cost depends on which scanline band
its slice lands on, not on anything reproducible run to run:

- the mid-sweep slices (steps 2, at a converged ~0.13-0.18 µs/ray·step EMA)
  are ~1.9M ray·steps in ONE dispatch — 427-439 ms measured on the cheap
  bands they actually landed on, and 3 s of TRUE work on the 1.6 µs band
  1.9M ray·steps of them measure (the pre-fix worst class, and the ~19 s
  mark is exactly where those sweeps run);
- the late sweeps (steps 32, ~8300-9892-ray queue-limited slices) measured
  315-515 ms — the same shape that the whole-active dispatch and the
  shipped 4096-ray floor could size into 1.7-11 s on the deepest bands the
  same settles' tails measured (13.2-87 µs/ray·step at 9-37 rays).

THE MECHANISM HAS TWO HALVES, and the second is what the first cut of this
fix missed. (a) The per-ray·step EMA prices the AVERAGE band; the driver cuts
the worst SUBMISSION, and a band's TRUE rate is invisible to the average by
construction. (b) **THE PER-RAY·STEP RATE IS WIDTH-DEPENDENT** — the same
deep bands read ~1.6-3 µs/ray·step at 159-316k-ray·step dispatches and
9-45 µs at 3-16k-ray·step ones (occupancy: a 980-ray slice is 16 workgroups
on 96 CUs, 83% of the machine idle behind unhidden latency). Any reactive
bound therefore feeds back into the width it prices, and the wrong statistic
picks the slow regime.

**THE FIX: `marchChunkFor` gains a worst-rate input, priced from SATURATED
dispatches only** (`SURFACE_COMPUTE_MARCH_SATURATION_MIN_RAYSTEPS` = 100k
ray·steps), capping every slice at one fence-group allowance of TRUE work —
`allowanceUs / (steps × worstRate)`. The evidence thresholds split by
consumer: the EMA (throughput) hears every dispatch at or above the sizer's
own floor (`SURFACE_COMPUTE_MARCH_EVIDENCE_MIN_RAYSTEPS` = 4096 ray·steps);
the cap (safety) hears saturated widths only. The floor is the shipped 4096
RAYS — the occupancy floor — yielding to the cap. Where nothing has been
measured the sizer is byte-identical to the shipped loop.

THE REFUTED INTERMEDIATE DESIGNS, each measured and kept as the record of why
the shipped shape is what it is:

- **A worst-rate cap fed ALL trusted readings ratchets itself into the slow
  regime.** Feeding the cap the sub-saturated 14-22 µs tail readings capped
  the tail's slices to 4-16k ray·steps, their own readings then read 15-45
  µs, the step ladder stalled (43 sweeps against the shipped 12) and the
  tail cost 16.2 s against the shipped 1.1 s — a 15x regression on one lane.
- **A threshold ABOVE the sizer's own output freezes the EMA.** With the
  honesty threshold at 4x the floor while the cold EMA still read the 90 µs
  prior, every sizer output was the 4096-ray × 1-step floor (sub-threshold),
  every reading filtered, the EMA frozen at the prior, and the frame ground
  2124 floor-sized slices for 23 s of march GPU.
- **An overshoot-driven predicted-cost budget (budget = allowance /
  max(seed, measured lag)) collapses the widths it means to protect.** The
  seed priced every frame at 150 ms of predicted work (the settle 1.5x);
  the measured lag (a frame max of 4-11x through the deep bands) held the
  crush there; the crushed budget then sized sub-saturated slices whose
  filtered readings could never refine it — a stable, slow fixed point
  (2124 dispatches again). The cap in TRUE units replaces it: the pass
  target (250 ms) stays the sizing target, and the deadline is priced on
  the quantity it is denominated in.

VERIFIED ENVELOPE (same machine, same scene, same pane, the shipped loop with
the cap): settle 97-103 s against the pre-fix 94-104 s — parity; worst march
dispatch 366-517 ms across six settle jobs — the pre-fix's own 515 ms
envelope; the 3 s monster class gone (the mid sweeps' slices now cap at
~455k ray·steps, ~300-730 ms on the first band they meet, ~300 ms once the
cap hears that band); zero device losses. The first-encounter residual — a
dispatch landing on a band DEEPER than anything measured this frame — is
bounded by one dispatch's worth of lag (~1.7-5.5x its prediction, ~1.4 s
theoretical worst) and prices the cap correctly from the next dispatch on.
That residual is the one class left, it is what the queue-limited len floor
already tolerated, and closing it reactively is what every design above
measured as a regression.

#### The steps ladder heard no measurement (2026-12-16, the slab-cover loss)

The sizers above bound a dispatch's WIDTH. Its step count was bounded by
nothing: the sweep's end called `nextStepsPerPass(stepsThisPass, 0)`, a
literal zero where the last pass's cost belongs, so the ladder doubled on
every sweep that fitted one slice. The 4096-ray floor makes that every sweep
of a small active list.

A small list is also where no sizer can see the cost. MEASURED on the RX 7900
XTX, Hyperbox KIFS at slice thickness 0.25 (sixteen descents per DE eval): one
step cost 100-340 ms at 256, 1024 and 4096 rays alike, because the dispatch
waits for its slowest workgroup. The EMA discards readings under 4096
ray·steps and the true-cost cap discards them under 100,000. So 641 rays x 4
steps ran 1262 ms against a predicted 231, nothing heard it, the next sweep
asked 348 rays for 8 steps, and the driver cut it (`ring gfx_0.0.0 timeout`).

`nextStepsPerPass` now takes the last sweep's costliest dispatch, every
reading counted whatever its width: double under the pass target (250 ms),
hold to twice it, and past that come back down in proportion, to one step if
need be. It reads the last sweep rather than the frame's worst, so one
inflated reading costs one sweep. The frame-loop test drives it through a fake
device whose dispatches cost 130 ms a step; with the zero restored the same
test submits 4160 ms.

**Covered hit batches aim at 500 ms**, a quarter of the deadline
(`SURFACE_COMPUTE_COVER_HIT_CEILING_MS`), where the plain lane's 2 s ceiling
is on this driver the deadline itself. A thick frame of a nonlinear 4D fold
set (`slabExact4` false) runs sixteen descents per hit and reaches it.
Thickness 0 keeps 2 s.

**REFUTED: dispatching a covered sweep's blocks scattered.** The argument was
that raster order lets a run of cheap background grow the slice just before it
lands on the object, and that blocks taken in a golden-ratio stride would
carry the same mix every time. Built and measured, it only cost. Same scene,
one pass, finish time and worst dispatch:

| Scene, thickness 0.25      | Raster order   | Scattered      |
| -------------------------- | -------------- | -------------- |
| Hyperbox KIFS, 640x360     | 19.6 s, 592 ms | 20.5 s, 591 ms |
| Hyperbox KIFS, 1280x720    | 37.3 s, 624 ms | 46.3 s, 624 ms |
| Hyperbox KIFS, 1920x1080   | 63.6 s, 404 ms | 84.3 s, 381 ms |
| `twistedSponge4`, 8 passes | 45.3 s, 394 ms | 52.5 s, 413 ms |

The worst dispatch did not move, because the paced step count and the
true-cost cap already hold it. The pictures were the same. The extra GPU time
shows up in both lanes; why was not established. What a thick frame costs is
in `docs/surface-slice-thickness.md`.

`timestamp-query` IS AVAILABLE ON THIS STACK — the probe reads it, and its
GPU-side figures track the host's fence wall to within 7 ms — and it is the
right instrument: a pass's own begin-to-end ON THE DEVICE, in the currency the
deadline is denominated in, with nothing split or subtracted. THE RENDERER NOW
CARRIES IT: `SurfaceComputeRenderer.create()` requests the feature where the
adapter exposes it, every compute pass writes a `timestampWrites` begin/end
pair, and the group's pairs are resolved and read back at its flush to feed
`nextShadeHitCost`, the two capacity ladders, the march per-ray·step EMA and
the group-size peaks IN PLACE OF the fence-subtracted wall share. The wall
tally stays the wall tally (`gpuMs`/`marchMs`/`shadeMs` keep summing what the
frame really waited on); only the SIZING input moved. `?surfacets=0` pins the
wall currency back on, `?surfacets=1` forces the GPU currency past the fence
cost below; the trace's fence lines say `src=gpu` or `src=wall` per group so
every measured row names its currency.

The work: a trace line written at SUBMIT rather than at the fence is the
cheaper half of the same fix, and it is now there: under `?surfacetrace`
each dispatch writes a `<lane> SUBMIT len=… ahead=… predicted=…` line as it is
handed to the queue, so a lost device names its last submission instead of
taking the answer with it. The `predicted=` figure is NOT evidence and nothing
sizes anything from it — a dispatch's predicted cost is its sizer's target by
construction — it is simply the only number that exists before the work runs.

#### The instrument's own measurements — where it engages, and what it cost

Both capability and cost were measured on this machine (RX 7900 XTX,
`DISPLAY=:0`), 12 September 2026:

- **Chrome/Dawn exposes the feature only behind
  `--enable-dawn-features=allow_unsafe_apis`; Firefox/wgpu exposes and grants
  it outright.** So a feature check alone would turn the instrument on in the
  browser where it is most expensive (below), and the engagement rule is the
  session's own measured fence round-trip instead.
- **A `resolveQuerySet` must NOT ride the pass's own submission.** An
  isolation matrix (`scripts/webgpu-ts-resolve.repro.mjs`, one encoder per
  pass, the app's calibration-probe flow) measured three arms: per-pass
  resolve with zero-workgroup probes — the first submission's copy read
  9 µs, every later copy read 0, including a 17.4 ms spin pass; three
  back-to-back passes in one fence group each resolving its own pair —
  NONDETERMINISTIC (all 0 in one rep, `[0, 0, 1.18]` in another, so a
  correct-looking value can surface and cannot be told from a real one
  from the reading alone); ONE resolve of all slots in its own submission
  after the fence — every pair correct, zero-workgroup passes included
  (3.2 µs each) and the spin pass at 17.4 ms. So the flush resolves the
  group's pairs in one tiny submission AFTER `onSubmittedWorkDone` and
  maps the read buffer — never inside a dispatch's encoder.
- **The resolve's price, per group, measured**: fence 2.5 ms + resolve
  submit 0.1 ms + map wait 2.6 ms = ~5.3 ms on Chrome, against the 2.5 ms
  the group pays without the instrument; on Firefox the same shape measured
  fence 100 ms + map wait 101 ms = 201 ms — the map delivers on the NEXT
  poll tick, so the GPU currency would double every polled-backend group.
- **The engagement rule is therefore `fenceMs <= 25 ms`**
  (`SURFACE_COMPUTE_TS_FENCE_COST_MS` = `SURFACE_COMPUTE_FENCE_GROUP_MS/12`),
  the session's own calibration deciding: Chrome engages (2.4 ms), Firefox
  stays on the wall currency exactly as shipped (99.9 ms then; now that it is
  made to look, because it has to be). In-app, the
  forced-GPU arm on Firefox confirmed the price the ceiling avoids: the same
  fixture settled 4228 ms on the wall currency and 7817 ms forced onto the
  GPU currency, with the ladder climbing in both.
- **The GPU currency's in-app cost on Chrome is the per-group resolve+map**,
  since the sizers converge to identical widths either way (identical ladder
  outcomes, identical hit widths — ~2626 hits/dispatch on both currencies):
  unlit 1280×720 settle frame 955-1009 ms on the wall currency vs 1107-1266
  ms instrumented (~15-20%), lit 640×360 904 vs 978 ms — ~2.8 ms per group
  on ~65-95 groups. On the full-resolution settles the instrument exists
  for, the overhead is the same few hundred ms against minutes. The wall
  tally and the tallies' meaning are unchanged; what the models read is
  exact.

AND WHAT THE CURRENCY BUYS, on the same trace: a hit group of two
dispatches measured wall 13.8 ms and GPU 10.5 ms — the split had been
charging both members for the fence and the submission overhead, and the
equal share (6.9 ms each) differed from the members' own device times
(5.3/5.9 ms) by enough to matter at the ladder's quartering threshold. The
seed submits no longer contaminate the first group: its `work` figure is the
march passes' own durations, not wall-minus-fence over the seed's work too.
And the group's total GPU work — the quantity the watchdog's deadline is
actually denominated in — is now measured rather than approximated by a
split. What the instrument still cannot see is the fatal dispatch: a pass
that never completes writes no readable pair, so the submit-time trace line
remains the only thing that names it.

#### Running the probe

HEADED ONLY — Chrome exposes no WebGPU adapter headless on this box, which is
also how the app failed:

```bash
export XAUTHORITY=$(ls -t /run/user/$(id -u)/.mutter-Xwaylandauth.* | head -1)
node scripts/webgpu-job-watchdog.repro.mjs --display=:0
node scripts/webgpu-job-watchdog.repro.mjs --display=:0 --arm=group --totalMs=3000 --groups=6
```

`--arm=calibrate` fits GPU time against the spin kernel's iteration count so
every other arm asks for a duration rather than a magic number, and never hangs
anything. Exit 3 is REPRODUCED (an interval over the ceiling killed the device
while the same work serially fenced did not — the expected verdict, and the
rows above still stand); 0 is CLEAN, meaning the browser, the driver or the
machine changed and the ceiling above is due a re-measurement; 2 is
INCONCLUSIVE (no adapter, or a software one); 1 is harness failure. RUN IT ON A
QUIET MACHINE, and expect ring resets: hanging the GPU is the point. Every
reset on this box has recovered, but a wedged GPU can still take a desktop
session with it.

### The lit dispatch width, and what one workgroup cost

**Measured on the participating medium, which has since been REMOVED on the
cost this section measures** (`docs/cinematic-surface-lighting.md`). The
width lesson stands and the sizer still runs — a lit dispatch's fixed cost
dominates a narrow one — but `mediumCost`, the per-cell sweep and the
phase split are gone with the medium.

`ShadeSizerState.lighting`'s `surfaceCost`/`mediumCost` shipped as inert
placeholders. `surfaceComputeLightingRayBatch`'s `affordable()` therefore
never bound, the width fell through to `rayCap` — one workgroup, never
updated — and every lit hit dispatch was 64 rays wide for the life of the
session, each paying a full 32-cell x 2-light medium sweep.

MEASURED (real AMD RX 7900 XTX, production build, cathedral, 64x64 = 4096
rays, ONE sample, one fresh session per width, lit width forced offline
through `?surfaceshadehits=N`):

    width               64      256     1024     4096
    ms/medium disp   5.756    7.200    9.880   13.978
    medium disps      4288     1088      288       96
    medium ms        24,647    7,791    2,754    1,120
    settle          27.22 s   8.76 s   3.29 s   1.54 s

The fit over that lever is **5.63 ms + 2.04 us/ray**. At the shipped width
that is 0.13 ms of marginal work inside a 5.76 ms dispatch — **97.7% fixed
cost**, because 64 invocations do not begin to fill the machine — and a
64x width buys 2.4x the dispatch for a 17.7x settle. Coverage is identical
(3840 covered / 256 miss / 0 exhausted) at every width: this is
scheduling, and the image does not change. It is the same shape the unlit
hit queue already measured and fixed (`nextShadeHitCost`'s own record,
`283.1 ms + 64.8 us/hit`, 90% fixed at width 512).

Both lanes are live now, and `nextLightingRayCap` paces the climb exactly
as `nextShadeBatchSize` paces the unlit queue. Same fixture, ladder
running: **27.22 s -> 4.655 s**, climbing 64/128/256/512/1024/2048/3328.
The 64px frame pays most of that climb because its early sweeps are
queue-limited and a queue-limited batch may not grow the capacity; a frame
with rays to spare reaches the ceiling in six dispatches out of hundreds.

WHAT WAS STILL OWED, from the same fit, and what happened instead. At
1920x1057 and 8 samples the frame went from ~26 h to ~59 min, still 40%
fixed / 60% marginal with 64 medium dispatches per shade batch to answer
for. The naive remedy — one medium cell per pass, letting supersampling
average — was a TRAP: every pass re-runs phase 0, ~23.7 s of surface shade
at pane scale, so reaching the authored sample count would have cost
~2.7 h. The medium needed its own progressive dimension over
already-shaded terminals. Nobody built it: a later full-pane measurement
put the authored cathedral at 9.5% after five minutes, against 130 s for a
complete eight-pass settle with the mist off, and the
medium was removed rather than optimized. Without it a lit frame is the
surface half alone — which is the 130 s.

THE FIXED 4096 LIT CEILING IS GONE. After the medium's removal, the same
cathedral at pane scale (1920x1057, 8 samples, mist density 0 — the SHIPPED
lit path) measured 118.75 s at the 4096 ceiling against 21.52 s lifted to
65536 — 5.5x, settled frame byte-identical, identical census
(docs/cinematic-surface-lighting.md carries the full table). The 4096 was
never derived: it arrived with the lighting integration copying the unlit
`SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH` number. The ladder's climb ceiling is
now the DEVICE'S OWN dispatch ceiling — the caller passes
`surfaceComputeMaxDispatchRays` to `nextLightingRayCap`, which takes the
ceiling as a parameter — and `surfaceComputeLightingRayBatch` carries no
width constant of its own: the 50 ms time target sizes, the device caps,
the ladder paces the climb. SHIPPED-RUN FIGURES on this machine (same
cached cathedral document, 1920x1057, 8 samples): the CAP climbed to
4,194,240 — the device ceiling itself — while the WIDTH stayed bound by
the 50 ms time target at 49,984 rays, worst attributed share 60.2 ms,
settled 22.25 s (timing uncertified: the desktop Firefox held ~95 ms/s of
GPU during the run; the certified 21.52 s is the branch's W0 row, which
this run's exact census match — covered 1,940,449 / miss 88,991 /
exhausted 0 — is consistent with). The fence gate's own fixture binds
earlier: its per-ray lit cost is high enough that the 50 ms target prices
~4.4k rays, so its lit ladder holds at 4096 — by TIME now, not by a wire.
The Firefox staging note: a 50k-ray dispatch stages a 200 KB active-list
write, under the 1 MiB group close, whose own rule sends a dispatch whose
write passes the ceiling out alone.

### The lit lane's fixed-cost branch (2026-12-09)

**The lit width rule had the target branch alone, and floored at one
workgroup on any lit scene whose slowest ray costs most of 50 ms.**
`surfaceComputeLightingRayBatch` sized on `(50 ms − intercept) / marginal`,
and `nextLightingRayCap` judged every dispatch against the bare 50 ms. The
unlit lane had already learned that this is wrong
(`shadeHitAllowanceUs`'s middle term: a dispatch whose fixed cost alone is
the target cannot be made cheaper by shrinking it). The lit lane never got
that term.

THE REPORT. The owner's clip export of the Platonic Bloom showcase timeline
ran to 94% in about two hours and then took hours more for the next 1%, the
end of its Menger Sponge (20 maps) → Sierpinski Tetrahedron (4 maps) leg. A
continuous-motion leg between different map counts takes morph.ts's set
path: 16 retiring maps converge onto duplicates of Sierpinski's 4 while
every map's scale grows from 1/3 to 1/2, so the in-between shapes overlap
more and more heavily. MEASURED (real RX 7900 XTX, production build, the
app's own Timeline Export clip on that leg alone, 4 fps, 1280x720, the
timeline's authored rig), seconds per frame by leg blend:

| blend | ≤ 0.50  | 0.56 | 0.74 | 0.79 | 0.84 | 0.89 | 0.93  | 0.96  | 0.98  | 0.995 | arrival |
| ----- | ------- | ---- | ---- | ---- | ---- | ---- | ----- | ----- | ----- | ----- | ------- |
| s     | 1.1–1.7 | 2.4  | 11.8 | 30.7 | 45.2 | 89.6 | 145.5 | 186.9 | 240.1 | 280.6 | 0.6     |

The same in-between systems as standalone scenes (320x180, 8 samples)
settle in 1.7–2.7 s under default lighting at every blend. Under the rig:
3.7 s at 0.5, 8.4 s at 0.8, 35.9 s at 0.9, 98.5 s at 0.99.

REFUTED FIRST, in order:

- **The estimator's cost.** The CPU oracle (`estimateDistanceRefined`, the
  affine ladder the GPU marches) costs 41–68 us per evaluation near the set
  from blend 0.5 to 0.99. That is flat.
- **The visibility march's step count.** A CPU replica of the march takes
  17–23 evaluations per shadow ray at every blend. A build that counted
  every GPU visibility step through the census's exhausted lane read 5.21M
  steps for the whole 0.5 settle and 6.83M at 0.99, 1.3x.
- **An earlier full-shadow exit** (clearance 0.001 → 0.02) saves about 1% of
  those steps.
- **The probe estimator.** The classic shading taps' width-1 probe is a
  FOLD-core instrument. This leg is affine, where `probeDe` is the full
  ladder already.

THE MECHANISM, from `?surfacetrace`, the blend-0.99 settle's lit hit
dispatches by width:

| width       | dispatches | hits   | us per hit | mean dispatch | worst    |
| ----------- | ---------- | ------ | ---------- | ------------- | -------- |
| 64          | 658        | 42,112 | 985.2      | 63.1 ms       | 170.4 ms |
| 65–255      | 103        | 15,848 | 416.1      | 64.0 ms       | 125.8 ms |
| 256–1023    | 134        | 60,092 | 159.5      | 71.5 ms       | 163.5 ms |
| 1024–4095   | 24         | 50,176 | 33.6       | 70.4 ms       | 193.3 ms |
| 4096 and up | 10         | 78,784 | 11.9       | 93.7 ms       | 184.5 ms |

A dispatch costs about what its slowest ray costs, whatever its width. The
frame's model read `43,775 + n·90.1 us`: the target branch then leaves
6.2 ms for hits, 69 of them, and a 63 ms one-workgroup dispatch sits
between the 50 ms target and twice it, so the ladder could neither climb
nor quarter. Wide dispatches barely moved along the leg, 5.1 us per hit at
0.5 against 11.9 at 0.99. Width is scheduling: forced through
`?surfaceshadehits=N`, the same frame settled in 12.7 s at 4,096 and 6.4 s
at 16,384, census identical (covered 43,540, 20 exhausted visibility
marches), worst dispatch ~210 ms at both.

THE FIX. The lit lane sizes on `shadeHitAllowanceUs` with its own target
(50 ms) and ceiling (`SURFACE_COMPUTE_LIGHTING_DISPATCH_CEILING_MS`, the
transport lane's 500 ms, for the transport lane's heavy-tail reason).
`nextLightingRayCap` is `nextShadeBatchSize` judged against the budget
each dispatch was sized for, recorded when the batch is sized. Below a
6.25 ms intercept the target branch binds, so every cheap lit scene sizes
exactly as before.

MEASURED AFTER (same machine, same documents):

| measurement (RX 7900 XTX, compute, `?surfacetrace` on both sides)    | before             | after   |
| -------------------------------------------------------------------- | ------------------ | ------- |
| leg frame at blend 0.5, 320x180, 8 samples                           | 4.5 s              | 4.9 s   |
| leg frame at blend 0.8                                               | 7.5 s              | 7.2 s   |
| leg frame at blend 0.9                                               | 38.9 s             | 10.2 s  |
| leg frame at blend 0.99                                              | 108.5 s            | 17.4 s  |
| the same frame under default lighting                                | 2.7 s              | 2.7 s   |
| the leg's clip export, 68 frames at 4 fps, 1280x720                  | 1,076 s            | 123 s   |
| that export's slowest frame (blend 0.995)                            | 280.6 s            | 16.8 s  |
| Folded Machines' Twisted Sponge, 1280x720                            | 289 s              | 37.7 s  |
| Hyperspace Prism's 24-Cell (4D, slice thickness 0.25), 1280x720      | unsettled at 600 s | 103.3 s |
| Platonic Bloom's Sierpinski Tetrahedron, the cheap control, 1280x720 | 4.5 s              | 4.7 s   |

The leg frames' before column is the step-counting build: the same frame
loop plus one add per visibility step. Main without the trace read 3.7,
8.4, 35.9 and 98.5 s. The census matches on every leg frame (covered
42,648 / 43,049 / 43,243 / 43,540), and so does the count of exhausted
visibility marches. The control's lit width still stops at 49,984 hits, the
cathedral's own figure, bound by the target branch as before. The fence
gate's lit arm
(`scripts/surface-fence-cost.probe.mjs --lighting --display=:0`) passes in
Chrome and Firefox, at 4,350 and 3,536 hits per lit dispatch.

WHAT IS LEFT. The fixed-cost branch's width is `K·PIVOT` = 3584 at most
(`SURFACE_COMPUTE_SHADE_WORK_PER_FIXED_COST`'s own doc), and the decay floor
lands it lower: the blend-0.99 frame's lit dispatches averaged 2,619 hits.
The forced 16,384 settled that frame 2.7x faster again. K was chosen by
measuring widths on an Iris Xe for the unlit lane, and nobody has measured
it on this machine for either lane.

### Adaptive hit batch width

On a quiet RX 7900 XTX, the same saved views settled at 800×500 with one
sample. The 3D Twisted Sponge and the 4D 24-Cell used a one-emitter
cinematic rig. The 24-Cell used slice thickness 0.25. The other three views
used classic lighting. Times are seconds from entering Surface to settle.

| Scene                 | Previous automatic | 4,096 hits | 8,192 hits | 16,384 hits | 32,768 hits | Peak GPU dispatch at 32,768 |
| --------------------- | -----------------: | ---------: | ---------: | ----------: | ----------: | --------------------------: |
| 4D kaleidoscope       |               1.03 |       0.80 |       0.68 |        0.64 |        0.61 |                     45.3 ms |
| Mandelbox KIFS        |               3.39 |       2.99 |       2.27 |        1.85 |        1.69 |                     90.6 ms |
| 4D Twisted Sponge     |               7.12 |       7.76 |       4.98 |        3.38 |        2.76 |                    277.3 ms |
| Lit 3D Twisted Sponge |               3.44 |       2.01 |       1.51 |        1.29 |        1.06 |                    117.3 ms |
| Lit 24-Cell           |               3.17 |       2.43 |       1.79 |        1.31 |        1.11 |                     93.0 ms |

The 32,768-hit pin fit the entire 4D kaleidoscope hit queue in one
dispatch. It still cut settle times between 9% and 19% on the other four
scenes. All paired pane captures and Save PNGs matched byte for byte.
Every width preserved the ray census with zero exhausted primary rays.

The cold sizer uses the existing two-term estimate. A filled hit batch
can propose up to 1.5 times its width. The proposal budgets at most half
the lane's ceiling at the observed time per hit. A wider filled batch
continues the trial when it improves time per hit by more than 10 percent.
A smaller gain retains the preceding width. A dispatch taking half the
ceiling or more drops the trial. A queue-limited batch can drop a trial
and earns no increase. Lit and unlit frames use the same rule while
retaining their own cost records and ceilings. The request enters the
existing hit allowance, capacity ladder, device and band limits.

Two paired automatic settles per scene at one sample reduced the lit 3D
Twisted Sponge from 2.67 to 2.42 s and lit 24-Cell from 2.91 to 2.71 s.
The peak lit dispatch was 106.9 ms. The unlit settles stayed within 2% of
baseline and dispatched the same number of hit batches per scene. Every
paired pane capture, PNG export and ray census again matched.

At eight samples with two paired settles, the lit Twisted Sponge averaged
14.32 to 8.64 s and the lit 24-Cell averaged 12.75 to 8.91 s. The two
adaptive Twisted Sponge runs took 5.82 and 11.45 s as the successive samples
settled on different batch widths. The peak lit dispatch was 116.9 ms.
All four pane capture and PNG export pairs matched byte for byte.

### The transport lane's own ceiling and ladder (2026-09-23)

The optical transport's `transportRays` lane had borrowed the shade sizer
whole, including two things that were wrong for it. Both surfaced on the
sphere-inversion glass backend on the RX 7900 XTX.

- **Its capacity started at the maximum.** An empty model asks for everything,
  so the lane's first "pilot" was a 4,096-ray dispatch. On the 600-cell glass
  subject that one submission ran 2.05 s and lost the device. The lane now
  starts at one workgroup, like the shade lane, and climbs the same
  `nextShadeBatchSize` ladder. A queue-limited batch may shrink the capacity
  but never grow it.
- **Its predicted-total ceiling was the shade lane's 2,000 ms**, which was
  placed against the i915's ~7.5 s watchdog. The AMD box cuts one submission
  at ~2.0 s, the ceiling's own value, and a transport ray's cost is its whole
  optical trace, heavy-tailed by orders of magnitude. Measured at that
  ceiling, the worst glass dispatches were 848 ms (oct6 D3), 1,436 ms
  (icosidodec30 D3), 1,456 ms (cell24 D2) and 1,847 ms (tess16 D2), each a
  ~3,500-ray batch the sizer grew into. `SURFACE_COMPUTE_TRANSPORT_DISPATCH_CEILING_MS`
  is 500 ms. After the change the worst dispatches read 813 ms (oct6) and
  1,169 ms (tess16): the tail still overshoots the prediction, but it lands
  well inside the cut.

What neither change could fix: a single WORKGROUP whose trace outruns the
watchdog. 600-cell glass at depth 2 still ran 2.06 s at a one-workgroup batch
and lost the device, so the routing refused glass past 30 generators until the
backend had a resumable trace. It now has one: the finite backend's same-trace
continuation, emitted for the sphere-inversion cores over the generic path
stride on binding 16 (binding 1 is their table), pausing every
`SPHERE_INVERSION_TRANSPORT_CHUNK_PATHS` processed paths. The cap is gone;
the measured rows are in `docs/sphere-inversion-family.md`.

The two chunked lanes are SIZED DIFFERENTLY, on purpose. The finite backend's
keeps its old shape exactly: each submission is bounded by its 2,048-path
chunk over a cheap exact DDA, and its model prices the whole multi-submission
batch, which a per-submission ceiling must not judge. The sphere-inversion
lane keeps the one-workgroup pilot and the ladder, judged against its WORST
CHUNK: a chunk is the submission, so the chunk is what the watchdog sees, and
one of its paths is an estimator march over the whole fold. An unchunked lane
has one chunk per batch, so its worst chunk IS its batch and its sizing did
not move.

THE SPHERE-INVERSION LANE IS A REFILL POOL, not a sequence of batches. A
fixed batch ran chunk after chunk until its slowest trace finished, and every
replay pass waited for its slowest ray, so a serial ~1 s trace (one that
rides the 2,048-path guard) trailed every batch and every pass. In the pool a
slot that finishes takes the next queued ray at once, and a ray whose trace
came back PENDING re-enters the queue at its next replay pass. Each slot
therefore carries its own ray, replay pass and fresh start in the ray-list
word the kernel reads (`finite-transport-work.ts`'s slot word: ray in bits
0–27, pass in 28–30, fresh in 31), and the kernel starts a slot by that bit
rather than the header's initialize. A drained slot inside the dispatch
width is re-sent on its old word and the kernel keeps its final status. The
only drain is the frame's own end. A ray's arithmetic is its own at every
schedule, so no pixel moves.

Each chunk is still one submission, and TWO LADDERS size it, WIDTH FIRST.
The width is the lane's two-term model and capacity ladder, learning only
from base-quantum chunks, up to `SURFACE_COMPUTE_TRANSPORT_POOL_SLOTS`. The
quantum (`nextTransportQuantum`, carried in the batch header,
`FINITE_TRANSPORT_BUFFER_HEADER_BYTES` 32 with the quantum at 16) grows only
while the pool cannot widen, because its queue has drained or its width is
at capacity. Letting the quantum grow first starved the width ladder of
base chunks, and the pool pinned at 256 rays and doubled the 3D settle. The
quantum doubles after a chunk under half of
`SURFACE_COMPUTE_TRANSPORT_QUANTUM_TARGET_MS` (64 ms), halves over it and
drops to the base past twice it. A second, independent guard caps it from
the latest full-width base chunk (`transportQuantumCap`: the multiple of the
base at which that chunk's per-path price reaches half the transport
ceiling), because a measured chunk is an average and one path can cost a
whole march. The 600-cell's heavy first chunk pins its quantum at the base.
The finite lane keeps its fixed batches and writes its fixed 2,048 every
submission. `?surfacesichunk=N` pins a FIXED quantum at session create,
which switches the pool and the ladder off: that is the A/B arm, the old
fixed-batch schedule. Measured rows: `docs/sphere-inversion-family.md`,
"The transport's cost".

THE POOL'S TAIL IS NOT A RUNG COST. Once every ray has had a slot, what is
left is the frame's longest serial traces, and their length is set per ray,
not by the raster. So a cut there is reported apart from other truncation
(`transport.tailCut`), and the preview loop reads it apart. A caller may
pass `endTail`, asked between chunks once the queue has drained. The preview
loop passes "an invalidation is waiting", and a frame that YIELDS presents
what it resolved and samples the governor as a whole frame, since its wall
is the rung's own work. A BUDGET cut in the tail feeds the governor nothing
and, parked, takes the completion pass at its own rung. Before this, a glass
preview's budget cut dropped the rung, to a raster that cost the same tail
and started cold. The measured sequence is in `docs/sphere-inversion-family.md`,
"Cold frames".

### A band is bit-exact

The band used to be a `camera.setViewOffset` SUB-FRUSTUM, and its rays
were the full image's rays only in exact arithmetic. Two things went wrong
with that, and the second is what a lit export could not absorb:

- the march-start DITHER hashed the ray's coordinates in its OWN raster
  (`hash2(vec2f(f32(px) + sub.x, f32(py) + sub.y))`), so every band past
  the first got a different dither phase from the whole image's — the
  0.006% residual above, read as a thin silhouette scatter in an unlit
  frame. In a LIT frame it is not thin: the dither moves the march start,
  the march start moves the terminal distance, and the terminal distance
  was the (since-removed) volumetric medium's whole integration length, so
  the mist re-integrated over a slightly different segment for every pixel
  of every band. MEASURED on the `cathedral` fixture at 64 px: 0.408/255 mean and
  5.9% of channels at the authored eight samples, 0.699 and 10.1% at one;
  against `scripts/cinematic-lighting.verify.mjs`'s 0.15 bar;
- the sub-frustum's own f32 rounding, which is real but small.

Both are gone. The projection stays the WHOLE image's for every band, and
the kernels derive the ray's NDC, the dither and (with lighting) the
transport's per-pixel seed from the FULL-IMAGE pixel — `bgOffset` plus the
band-local one, over `bgExtent` — exactly as the backdrop shape already
did. `params.rasterHeight` then reaches NO per-pixel arithmetic in the app
kernels at all (the `pose` bench-baseline ray arm still uses it and is
never banded), which is why bit-exactness is structural here rather than a
lucky measurement: a band and the whole image feed each shared pixel the
same numbers. `withViewBand` is gone with the sub-frustum.

MEASURED after the fix, real AMD RX 7900 XTX (radeonsi):
`surface-export-tile.verify.mjs` 900x560 in 9 bands, mean 0.0000/255,
max 0; `cinematic-lighting.verify.mjs` `cathedral`/compute 64 px in 4
bands, mean 0 and 0% of channels changed, at one sample and at the
authored eight (the two PNGs are byte-identical FILES); and the same gate's
non-flat 4D `slice4`/compute row, 64 px in 4 bands, mean 0 and 0% at one
sample. Both dimensional halves, because the changed text is the march and
shade entries every core shares. Both gates now assert bit-exactness
rather than a tolerance.

One measurement had to be corrected to see it. The cinematic gate's two
export arms did not trace the same document: the untiled arm exported the
session configured through the UI and the tiled arm a reload of its saved
hash, and `persist.ts` ROUNDS on encode — worth 0.127/255 mean and 1.2% of
channels on this fixture, which is most of what remained after the dither
fix and none of it tiling. The gate now reloads the saved document once
before either export, so the arms differ only in their ray cap.

### Radial vignette + bands

`SurfaceComputeFrameSpec` grows an optional `bgShape` — the same
optional/required split as `bgOffset`/`bgExtent`: absent defaults to
`{kind: "linear"}`, so gpu-bench's spec literals compile unchanged.
`surface-scene-compute.ts`'s `surfaceComputeFrameSpecAt` derives it from the live
`backdropShape` field and, for `"radial"`, computes `scale` via
`backgroundRadialScale` of `bgExtent` — the FULL image `bgOffset`/
`bgExtent` already name, NOT of this call's own `width`/`height`. That
distinction is the whole reason `surfaceComputeBandStops` had to go one
level up: a capture band's raster is a SLICE of the full export, and
scaling a vignette by the slice's own dimensions would draw a different
ellipse per band instead of one consistent vignette across the whole
tiled image. `captureSurfaceComputeFrame`'s per-band spec assembly needs
no separate handling for this — every band already computes its own
`bgOffset`/`bgExtent` from the SAME `band.fullHeight`, so `bgShape`'s
scale falls out of that existing plumbing for free.

`runFrame` packs `bgShape`/`bgCenter`/`bgScale` into `packSurfaceGpuShade`
exactly like `bgOffset`/`bgExtent`, and the device seed
(`surfaceComputeSeedWgsl`) reads that same shade uniform — so a radial
session's ACTIVE-ray seed (a budget cut, or a mid-frame progress present)
already shows the vignette instead of a stale linear guess. There is no host
row cache left to key: the seed re-evaluates the shape per pixel every frame
from the uniform the shade kernel reads, so a viewport resize under a live
radial session (which moves `scale` without moving `shapeKind`) cannot serve
a stale ellipse. The host mirror that used to prefill these rows,
`buildSurfaceComputeBackground`, is retired with its cache.

## Teardown

`destroy()` defers the real `device.destroy()` until every in-flight frame
unwinds. The failure it exists for: a frame parks on LIVE submitted GPU work
— `mapAsync` over a submitted `copyBufferToBuffer`, or `onSubmittedWorkDone`
over a submitted dispatch — and tearing the device down under one of those
took down the WHOLE Firefox process, not just a tab crash or a device-loss
toast.

`destroyed` now means "teardown requested" and `deviceDestroyed` means
"device gone" — the guard that stops both the idle path (`destroy()`
itself) and the drain path (`releaseFrame`, when the last in-flight frame
unwinds) from calling `device.destroy()` twice. The synchronous teardown
still runs whenever the device IS idle, which is what keeps gpu-bench's
one-device-alive-at-a-time invariant and `RenderSession.terminate()`'s
`void` contract untouched.

The same shape was open one module over and is now closed with the same
vocabulary: `flame-gpu-backend.ts` counts OPS where this module counts
frames.

Pinned by `surface-compute.test.ts` over a fake GPUDevice — the
`flame-gpu-backend.test.ts` idiom one module over, and the reason
`SurfaceComputeRenderer`'s constructor is PUBLIC over the named
`SurfaceComputeRendererInit` object: sixteen positional GPU resources behind
an adapter-acquiring `create()` left the whole state machine with no
injection point, so the only cover it had was a manual real-Firefox gate.
The fake CONFIGURES outcomes (a settle-on-demand device round trip, a
`destroy` spy) and implements no GPU behavior. What it pins is the COUNTED
SPAN — `renderFrame`'s increment to its `.finally` release — and the four
decisions hanging off it: the deferred teardown, the inline one when the
device is idle, exactly ONE `device.destroy()` across the
`destroyed`/`deviceDestroyed` split, and a drain that waits for the LAST of
two in-flight frames rather than the first (the plural case that matters,
since a latest-wins request during a live frame counts two). Each of those
was verified to FAIL under a matching mutation of the state machine, and
only that one.

What it cannot pin is the crash itself. The fake parks a frame at the
allocation error-scope round trip, where a real frame parks deeper on
`mapAsync`/`onSubmittedWorkDone` over submitted work — the same counted
span either way, but no Node process can say whether a driver survives a
teardown under it. `scripts/surface-teardown.verify.mjs` on a real
Firefox stays the authority on that.

### The browser teardown gates

Both gates are not npm scripts — they need a real Firefox build with WebGPU
enabled on a display, and they gate renderer LIFECYCLE rather than built
output, so the dev server hosts them: `npm run dev &`, then

```
node scripts/surface-teardown.verify.mjs --lens --toggleId=__modeExit --toggles=20
node scripts/surface-teardown.verify.mjs --cover4 --toggleId=__modeExit --toggles=20
node scripts/flame-teardown.verify.mjs --toggles=12
```

The surface gate restarts or exits a live surface session while
`SurfaceComputeRenderer` still has a frame parked on submitted GPU work —
the widest trigger, a mode exit, is what undo/redo, a preset load and
clicking Points all reach — which used to take down the whole Firefox
process rather than the tab. Exit 0 is a clean sweep, exit 3 means it
reproduced.

`--cover4` runs that same sweep against a cover-live 4D session (the
fence-cost gate's pentatope + mandelbox-FINAL class) with the slab
thickness driven to 0.2 after Surface is entered. Thickness is session
VIEW state and survives mode exits — only a whole-system replacement resets
the 4D view — so every re-entered session in the sweep stays cover-live.
MEASURED on the same stack (Iris Xe, Playwright Firefox 153.0, dev server):
20/20 mode-exit toggles, engine compute throughout, thickness 0.2 live,
exit 0. A launch whose one-way bootstrap probe latched WebGL before
Surface was asked can never run the qualification at all, so it exits 2
INCONCLUSIVE instead of 3: no cover work existed to tear down, and a rerun
is the measurement. The channel was exercised for real once (a cold launch
that never logged `compute tracer active`; the immediate rerun passed).

Its flame sibling storms the palette select — `setPalette` has no equality
guard, so every toggle reaches `startAccumulation` and therefore
`backend.destroy()` — against a 2B-iteration accumulation, so each teardown
lands on an op parked on `mapAsync`/`onSubmittedWorkDone`. Same 0/3 verdicts
plus exit 2 for INCONCLUSIVE, which this gate needs for a CPU fallback and
the surface gate now needs for a cover/tiling launch that never got a
WebGPU adapter: a run that fell back to CPU (or a software adapter),
or never caught a restart, never exercised the path and must not read as a
pass — so it counts `Flame GPU: backend up on` lines rather than trusting
`#flameProgress`, whose percentage stays rounded at 0% through a storm this
fast. `--toggleId=` also takes `flameSupersampleSlider`,
`symmetryOrderSlider`, and the sentinel `__modeExit` — that last one is
INFORMATIONAL, not a gate on the deferred teardown: leaving flame mode never
calls `destroy()` at all, since main.ts kills the worker with
`worker.terminate()`, orphaning a live map a different way. MEASURED on this
stack (RX 7900 XTX, real Firefox): a regression gate rather than a
reproduction — the crash does not reproduce on it.
