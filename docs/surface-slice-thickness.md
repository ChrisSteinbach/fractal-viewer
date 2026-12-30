# Surface slice thickness through folds and tiling

## Current behavior

The CPU oracle and the WebGPU compute kernels both answer slab queries for
spherefold and Mandelbox systems (recursive maps and final lenses alike)
with the **bounded midpoint cover** below, and the app routes the
combination: `surface-plan.ts` takes the panel's thickness availability from
`slabSupported4`, and an untiled nonlinear 4D session compiles the cover
kernel (`slabCover: true` in `surface-de-gpu.ts`) beside its h=0 point
kernel. A FINITE reflection tiling composes through the wall split
(below) for segment-exact fold sets — both 4D engines, the GLSL fallback
included — and through the SPLIT-PLUS-COVER arm (below) for the nonlinear
ones. The remaining refusals are swirl finals, condensation, forward
escape-time systems, and the lattice tiling arm; the CPU entries, the GPU
packers, and the UI enforce each independently, and the panel names the
refusing branch.

The initial report was reproduced on 12 September 2026 with a fresh production
build and a verified hardware Intel Iris Xe WebGPU adapter. A Mandelbox final,
A4 reflection tiling, and their combination all completed distinct renders
at W positions 0 and 0.25. Each kept the position field enabled and disabled
the thickness field with its existing adjacent explanation. This was a
position-liveness check, not qualification of a new thickness implementation.

## Why the existing segment cannot simply pass through

For the displayed point `p`, thickness queries the segment
`S = {(p, w0) + s e : -1 <= s <= 1}` in the inverse-rotated 4D frame.
Distance from `S` to the set lower-bounds distance to its projected slab.
Affine inverses, including individual boxfold branches, preserve segments.
A spherefold inversion curves them. Finite reflection tiling is piecewise
linear and can bend a segment whenever it crosses a reflection hyperplane.

The older `slab-ball-slack.harness.ts` compares the shipped segment with the
whole-query relaxation `max(0, DE(center) - |e|)`. That relaxation is a valid
bound but introduces thickness in spatial directions too. Its measured loss
of fractal detail remains a reason not to ship that formula as a slab.

## A continuous adaptive reference

`scripts/slab-adaptive.harness.ts` subdivides the **original** segment. Every
point evaluation therefore keeps the complete nonlinear lens and tiling in
their existing order; it never substitutes the chord of an inverted segment.

For an interval centered at `q` with half-length `r`, its certificate is

```text
L = max(0, DE(q) - r)
```

For every point `x` in that interval, the triangle inequality gives
`dist(x, A) >= dist(q, A) - |x-q| >= DE(q) - r`. The minimum certificate over
a complete interval cover is a lower bound on `dist(S, A)`. This argument
requires the point estimator's existing distance-bound contract, **not** a
new assumption that its returned field is 1-Lipschitz. It consequently does
not certify the heuristic escape-time family, which this sheet does not run.

The minimum sampled DE value is an **acceptance witness**, not an upper bound
on true distance. The solver refines until its certificate is close to one
of those witnesses. Within four pixel epsilons, the allowed gap is 1/16
of the current pixel epsilon; farther away it grows continuously toward a
25% relative gap, permitting cheaper, still conservative strides. The
threshold `witness - tolerance(witness)` is nondecreasing, so finding a
smaller witness never invalidates an earlier pruning decision. Normal
probes use the same rule with a fixed study epsilon of `0.002R`. That
probe choice is not a production shading contract.

Unlike subtracting the entire slab thickness, the unresolved spatial
relaxation now shrinks with the requested tolerance. The method inherits the
existing point estimator's hit approximation, so agreement with another
finite-depth estimator is a comparison, not independent set-membership proof.
Analytic segment-to-ball tests check the bound and absolute error independently,
including a sphere obtained using the shared 4D inversion-ball identity.
Zero thickness returns the point result exactly, including negative values.

Work exhaustion is a distinct `complete: false` result. It is never accepted
as a surface hit or a background miss. The rendering study throws if that
result appears instead of drawing a partial calculation.

## The shipped bounded midpoint cover

`src/distance/surface-de-4d.ts` answers a nonlinear slab query by splitting
the segment into `SLAB_COVER_PIECES` (16) equal pieces, running the POINT
estimator at each piece's midpoint, and returning

```text
min_i max(0, DE(mid_i) - |e| / pieces)
```

Every term is the triangle-inequality certificate above, evaluated over a
COMPLETE partition, so the result is a valid lower bound for **any** piece
count: the count is an accuracy and cost knob, never a soundness one. No
interval can be left unresolved because none is ever dropped — the work is
exactly `pieces` point descents, which is suspension-free and bounded, so
the flat-plane adversary's need for 131071 evaluations at 1e-5 tolerance
becomes a disclosed accuracy limit rather than an unbounded loop. Zero
thickness bypasses the cover entirely (one point query, bit-exact), and
boxfold/affine systems keep the exact segment path. The public entry's
cutoff contract survives: each piece receives `cutoff + pieceHalfLength`, so
a cover that clears the cutoff matches the full cover and a dip implies the
full cover dips.

The single-query alternative — carry a chord plus a controlled error bound
through the inversion (`inversion.ts`'s ball identity plus a sagitta) — was
written, independently pinned, and refuted by measurement. It keeps
direction at each crossing, but the slack compounds across a recursive
fold's many crossings and the certificate collapses to zero over a large
part of the bounding ball:

| Nonlinear fixture         | BALL hits | Adaptive hits | Chord-enclosure hits | Chord-enclosure adaptive IoU |
| ------------------------- | --------: | ------------: | -------------------: | ---------------------------: |
| Recursive spherefold pair |       460 |           149 |                  450 |                        0.331 |
| Mandelbox final           |       460 |           292 |                  448 |                        0.692 |

That is the whole-slab dilation back again: 97-100% of the ball arm's hit
mask. The executed record of the attempt lived in the same commit range and
was dropped from production when the cover shipped.

## The WGSL cover

`surface-de-gpu.ts` mirrors the cover for the two 4D descent cores
(`affine4`, `fold4`) under the codegen option `slabCover`, which requires
`slabExt` and refuses the tiling composition (tiled 4D slabs are refused at
pack, so no legal pipeline could be fed one). The composed descent — the
core alone, or the core under its `descendLens4` fold-final wrapper — is
generated as the POINT estimator behind an external view lift and renamed
`surfaceDECovered`; an appended `surfaceDE` wrapper owns the public name,
seeds `q0 = rotorInv(pIn, w0)` and `e = rotorInvWCol4() * sliceHalfW`, and
returns

```text
max(0, min_i DE_point(q0 + s_i e) - |e| / SLAB_COVER_PIECES)
```

with `s_i` the same equally spaced midpoints the CPU uses. Sampling in the
view frame and lifting per sample is exactly the CPU's attractor-frame
sampling (`rotorInv` is linear), and under a fold final the min over the
wrapper's branches commutes with the min over pieces, so the two engines
evaluate the same object. The march keeps WHICH sample won and hands it to
shade with the hit, so the hit-info twin is one covered hit-info at that
sample, overwriting `sStar` with the piece's parameter so radius and pattern
coloring ride the slab location that actually won (the no-lens pattern source
is recomputed at the winning sample; a fold final keeps its own resolved
branch tuple). Zero thickness takes the point body, and the
`sliceHalfW == 0` rows are pinned BIT-EXACT against the `slabExt: false`
point kernel. The cutoff contract survives: each sample receives
`cutoff + halfPiece`. `packSurface4GpuParams` now throws only where the CPU
entries refuse (`slabSupported4`: swirl final or condensation), and the
app's `canSlab`/`slabCover` derivation comes from the same predicate.

**THE SHADING TAPS READ THE WINNING SAMPLE.** A cover's march stops where
`DE(q0 + s_i e) = |e| / SLAB_COVER_PIECES` for ONE sample `s_i`, so near a hit
the drawn surface IS that sample's level set. The march keeps `s_i` in the
hit's free state lane, and shade mode's `surfaceDEProbe` is the point estimate
at that sample less the piece radius: one descent per tap, about 0 at the hit,
with the surface's own slope there. It is signed, because a normal tap may
land just inside. A frontier cover probes its existing width-1 point body; the
affine ladder probes the refined one. Zero thickness is the point probe.

The width-1 body can read a little less than the full one at the hit itself,
and a shadow ray that starts below zero blacks its pixel out: dots along every
seam between pieces. The frontier probe therefore measures from its OWN
reading at the hit when that is the smaller (`slabWinPad`).

A FLOOR pixel has no hit and so no winning sample. Its shadow and contact taps
cover the whole slab at four pieces (`SLAB_FLOOR_COVER_PIECES`). One piece
fattens the shadow by the slab's half-extent in every direction; four are
within a soft edge of all sixteen.

`npm run bench:surface`'s M5b leg pins the mirror against the CPU oracle on
two fixture families at h = 0, 0.10R and 0.25R under two pose rotors: the
recursive spherefold pair (`fold4` core, plain oracle) and a mandelbox
FINAL over `pentatope` (`affine4` core under the lens, refined oracle, the
lens post included). Measured on real hardware (Intel Iris Xe, bundled
Chrome 151, 14 September 2026), 700 queries per row:

| Fixture           | h      | Core    | fail | maxAbsErr | p99AbsErr | excluded |
| ----------------- | ------ | ------- | ---: | --------: | --------: | -------: |
| cover4SpherePair  | 0      | fold4   |    0 |    3.5e-7 |    2.7e-7 |        0 |
| cover4SpherePair  | 0.10 R | fold4   |    0 |    3.8e-7 |    2.9e-7 |        0 |
| cover4SpherePair  | 0.25 R | fold4   |    0 |    3.4e-7 |    2.8e-7 |        0 |
| cover4MandelFinal | 0      | affine4 |    0 |    4.4e-7 |    3.1e-7 |        0 |
| cover4MandelFinal | 0.10 R | affine4 |    0 |    4.4e-7 |    3.4e-7 |        0 |
| cover4MandelFinal | 0.25 R | affine4 |    0 |    3.7e-7 |    2.6e-7 |        0 |

The per-row tolerance floor is `2e-4 R`, so the measured error sits about
three orders below it. The h=0 identity cross-checks report
`mismatches=0, maxDelta=0` for both families. The same run also exercised
the app's compute path end to end on ifs4/fold4 sessions (the cover pair
compiles; the h=0 frame picks the point kernel), and those compute-frame
rows passed. One negative result to disclose: every full bench run on this
machine ended in a `device-unreliable` verdict — three real-driver runs
lost the device at `compute frame swirl lens4SwirlPostOverFold`, an
untouched leg whose session compiles exactly as it did before this work,
and SwiftShader runs lost it earlier still (including a stashed, unmodified
baseline), so the crash is this machine's, not a cover result. The cover
rows above are recorded before the loss and the leg itself reported
`fail=0`/`excluded=0` in every run.

The per-ray cost is 16 point descents wherever the slab is live. The figures
in this paragraph are from the first shipped shading probe, which covered the
whole segment as ONE piece, `max(0, DE(mid) - |e|)`, beside a 16-sample argmin
per shaded hit; the section on lighting below replaced both. MEASURED IN THE APP
on the Iris Xe, 1024x640, through `scripts/surface-4d-lift.verify.mjs`'s
thickness phase, before and after the one-piece shading probe: with every
tap paying the full cover, a mandelbox FINAL over pentatope was still on its
first full-detail sample after 30 minutes (`?surfacesamples=1`, progress
92%) — hours for the default settle. With the probe, the same scene's point
entry settles in 6.5 s, ONE cover sample completes in 60.0 s, and the
default 8-sample settle completes (one run measured 1915 s, including a
~25-minute driver stall between passes 5 and 6; the samples that ran clean
were ~60 s each). The recursive spherefold pair settles comfortably either
way. The browser gate now loads both cover scenes with `surfacesamples=1`
(its own wall clock, disclosed in its header) and requires a COMPLETED
settle at the thicker view, so the fold-final class is gated end to end
rather than at preview level. The fence-cost gate now has a `--cover4` arm
and PASSED on a cover-live session (Iris Xe, Chrome, production build):
all 101 fence groups priced from the GPU instrument (`ts=on`, 0 wall), a
2.36 ms round-trip, the hit cap climbed 64 → 4096, 372 hits per hit
dispatch, settle frame 6450 ms — the 16x work changed constants, not the
ladder/fence shape. The Firefox arm and the teardown gate on a cover
session have since both PASSED; figures are in the Cost qualification
bullet below.

The browser matrix's own gate now pins the zero-thickness identity per
cover class, measured as PIXELS rather than argued from the CPU oracle.
`scripts/surface-4d-lift.verify.mjs` drove three nonlinear slab scenes at
`?surfacesamples=1` for this table (the box-fold class below is its fourth);
each sets the panel's slice-thickness slider to 0.2,
waits for a completed settle, then returns the slider to ZERO and requires
a fresh settle to reproduce the pre-thickness canvas frame BYTE FOR BYTE
(`maxDelta === 0` over the whole canvas, not the coverage helper's 128px
downscale). MEASURED on the Iris Xe, bundled Chrome, production build,
14 September 2026:

| Cover scene                     | entry | thick @ 0.2 | back to 0 | identity             |
| ------------------------------- | ----: | ----------: | --------: | -------------------- |
| Recursive spherefold pair       |  2.2s |       21.8s |      1.0s | max0, 0.000% changed |
| Posed pair, authored radii+post |  1.9s |       15.7s |      1.0s | max0, 0.000% changed |
| Mandelbox FINAL over pentatope  |  6.8s |       59.2s |      4.5s | max0, 0.000% changed |

The posed scene is a NEW fixture: two spherefold maps under a pinned camera
and a non-identity rotor/slice, with AUTHORED fold radii (`0.8/1.2`) and a
map post. It is deliberately LENS-FREE, on a measurement: the first version
mixed a nonlinear base with the mandelbox final lens and its entry settle
had still not completed ~6 minutes in at `?surfacesamples=1` (the run was
stopped there), where the same maps and pose without the lens settle in
1.9s — and the lens class is gated separately by the mandelbox-final scene.
The gate now gives every scene its own settle budget (`scene.settleMs`),
entry included, rather than applying the global `--settle` to entry and the
per-scene value only to the thickness phase.

### The box-fold class: the scene that took the GPU down (2026-12-16)

The cover classes above are spherefold pairs and a fold final. The Hyperbox
KIFS preset (`hyperkifs`, eight mandelbox and eight boxfold maps) is the
heaviest shipped member: 2,592 fold branches per chain and level, times
sixteen pieces. At thickness 0 it settles. At 0.25 it lost the device inside
its preview, every time, and Surface fell back to Points.

MEASURED on the RX 7900 XTX (radeonsi, headed Chrome, production build, GPU
timestamps), first with every schedule pinned to the smallest dispatch. One
step of 256, 1024 or 4096 rays cost 100-340 ms, nearly the same at each width.
No single step came near the driver's ~2 s limit, so pausing a ray between
pieces was never needed. Unpinned, the dispatch that died was 348 rays x 8
steps. The step count had doubled without hearing that the sweep before it
cost 1262 ms.

Two changes, recorded where they live:

- **The schedule** (`docs/surface-compute-renderer.md`, "The steps ladder
  heard no measurement"): the step count follows the last sweep's costliest
  dispatch, and covered hit batches aim at 500 ms.
- **The kernel** (`docs/surface-gpu-kernels.md`, the cover section): the
  covered fold4 body steps over whole runs of fold branches whose outcome is
  already decided. The cover returns what it returned before; the GPU time of
  one pinned 640x360 sample fell from 111 s to 45-47 s.

With both, unpinned, at full quality (8 passes), at a nearly untilted 4D view.
"Screen" is pressing Surface to the finished picture, "Save PNG" the click to
the file:

| Pane      | Thickness | Screen | Save PNG | Worst dispatch |
| --------- | --------: | -----: | -------: | -------------: |
| 1280x720  |      0.25 |  218 s |    205 s |         419 ms |
| 1280x720  |      0.50 |  215 s |    201 s |         579 ms |
| 1920x1080 |      0.25 |  397 s |    381 s |         427 ms |
| 1920x1080 |      0.50 |  373 s |    355 s |         540 ms |

THE VIEW MATTERS MORE THAN THE THICKNESS. Picked from the preset menu, where the
scene arrives turned further, the same picture at 1280x720 and 0.25 took 331 s.
One pass at 1280x720 took 25 s at the untilted view, 41-67 s at two turned ones and 88-97 s
at the worst seen (9.9 us per ray-step against 2.9), so a full picture there is
about 12 minutes. The likely reason, not measured, is that the skip tests runs
along the box fan's own axes and a turned segment is rarely decided by one of
them. The worst dispatch across all of those was 673 ms.

With every schedule pinned to one step, the size and settings at which the old
kernel survives, the old and the new Save PNG at thickness 0.25 are the same
file byte for byte (137 s against 66 s). Thickness 0 is byte-identical unpinned
on this scene and on `twistedSponge4`, whose 0.25 settle is also unchanged
(45.3 s against 44-45 s) and byte-identical.

A one-keyframe timeline clip exports at both thicknesses, 25-29 s a frame at
1280x720 (a clip frame is one pass). The export's 60 s spend ceiling belongs to
the WebGL strip drain and does not reach this engine: a turned view at 1920x1080
took 84 s for its frame and saved.

`scripts/surface-4d-lift.verify.mjs` carries the sixteen maps at thickness
0.25 as its fourth cover scene, and the bench's cover leg carries four of them
(`cover4BoxKifs`, 105 queries a row because one CPU cover costs ~25 ms there)
against the CPU cover, which skips nothing. Measured 16 December 2026 on the RX
7900 XTX at h = 0, 0.10 R and 0.25 R: fail 0, excluded 0, maxAbsErr 1.9e-7,
2.1e-7 and 1.5e-7, and the h = 0 identity exact.

### Why a thick nonlinear slice used to draw nearly black

The first shading probe covered the whole segment as one piece,
`max(0, DE(mid) - |e|)`. That is a sound bound and useless for lighting:
around a thick hit it reads 0 everywhere, so the normal had no slope to
measure and only the ambient term was left. Silhouette and color stayed right,
which is why no gate saw it. Confirmed on the CPU oracle: at 360 thick hits on
`twistedSponge4` and `hyperkifs` (h = 0.25 R and 0.5 R) the old normal's length
is exactly 0 at every one. The winning sample's is a median 0.99 and 1.00 of a
perfect slope, and 0.19 at the worst hit.

Settle wall time on the RX 7900 XTX (radeonsi), production builds, 800x520.
One sample is the mean of two runs; the default eight samples is one run, two
on `twistedSponge4` at 0.25:

| Scene            | Thickness | Samples | one-piece probe | winning sample | ratio |
| ---------------- | --------: | ------: | --------------: | -------------: | ----: |
| `twistedSponge4` |      0.25 |       1 |          10.3 s |         11.3 s |  1.10 |
| `twistedSponge4` |       0.5 |       1 |           7.1 s |          7.6 s |  1.08 |
| `twistedSponge4` |      0.25 |       8 |          48.7 s |         57.6 s |  1.18 |
| `twistedSponge4` |       0.5 |       8 |          37.9 s |         42.7 s |  1.13 |
| `hyperkifs`      |      0.25 |       1 |          22.8 s |         17.1 s |  0.75 |
| `hyperkifs`      |       0.5 |       1 |          21.5 s |         18.0 s |  0.84 |
| `hyperkifs`      |      0.25 |       8 |         103.2 s |         73.9 s |  0.72 |
| `hyperkifs`      |       0.5 |       8 |         104.1 s |         83.0 s |  0.80 |

Thickness 0 is the same kernel and the same time.

The winner's hand-off is what pays for the real shadows and contact
darkening: without it the hit-info finds the sample again, 16 descents per
hit, and `twistedSponge4` takes 13.0 s.

Against a reference whose every tap covers the whole slab with all 16 pieces
and the full body (191 s against 7.5 s on `twistedSponge4` at 50,000 rays):
mean object brightness 94.3 there and 95.1 here. Close up on the spherefold
pair, a frontier scene, it is 98.0 and 95.5. There is no figure for
`hyperkifs`: unpaced, that reference resets the GPU.

Refused alternatives. Several pieces per tap for a hit's own lighting: 64-131
hits per 0.5-1 s dispatch. The frontier's full width for the normal taps alone:
21.8 s on `hyperkifs`, and it draws the sixteen pieces' edges as rings.

The hard-edged dark patches the sparse spherefold pair used to show were the
width-1 taps, at every thickness and in 3D too. Sparse fold systems now run
width 4, which matches the full-width frame
(`docs/fold-de-performance-brief.md` has the table). Dense ones, `hyperkifs`
among them, keep width 1.

The 4D lift gate now compares the bright side of each thick frame with the
same object's at thickness 0. On the one-piece probe the Hyperbox and
fold-final scenes read 0.50 and 0.66; they read 1.00 and 1.46 now, and the gate
asks for 0.8. The two small spherefold scenes pass on either probe.

There is no WebGL arm to add for a nonlinear 4D slab: fold-shaped 4D
sessions are compute-only and `surface-material-4d.ts` keeps refusing the
combination (`slabSupported4` false is never routed to it), which is why
the gate's engine column requires compute on all four.

The slab's reload and capture rows are their own gate,
`scripts/surface-slab-4d.verify.mjs` — the shared posed fixture re-framed at
camera radius 1.6, since the lift gate's 2.6 measures 151 covered rays at
h = 0, too sparse for a downscaled capture comparison (1.6 measures 9005 at
h = 0.2). MEASURED on the Iris Xe, headed Chrome, 14 September 2026:

- **Reload restores the pose, thickness included.** The app's own share
  link carries `fourD.sliceThickness = 0.2`; a real reload — forced through
  a unique query key, because a fragment-only navigation never reloads and
  the app leaves a scene that is already open alone — comes back with the slider at
  0.2, takes compute, settles the thick view (census 9005 covered rays
  against 151 at h = 0) and reproduces the pre-reload canvas BYTE FOR BYTE
  in the scene region (0.0000% changed, max 0). This CORRECTS the note the
  thickness work was parked with ("thickness is session view state and is
  NOT in the document; a reload keeps the scene/pose but not thickness"):
  pose-less documents do reset it on 4D entry (`resetFourDView`), but a
  shared scene's pose carries it, which is the path a reload takes. Non-
  vacuity: `FourDView.pose()` forced to report 0, rebuilt — the row fails
  at `carriedThickness=0`, slider 0, and 1.9542% changed / max 145.
- **Capture carries the thick render.** Three Save-PNGs, the explorer's,
  h = 0 and h = 0.2, each asked which pixels its shape covers. The thick one
  must cover the pixels the shape covers on screen, moved sideways by half
  of what the panel takes, and the other two must not. On the RX 7900 XTX,
  24 December 2026, as pixels both cover over pixels either covers: thick
  1.0000 (9005 on screen), h = 0 0.0168, explorer 0.0051, against bars of
  0.9 and 0.5. An export traced at thickness 0 reads 0.0168 and one that
  keeps the panel's shift 0.0000.

  REFUTED: judging this by brightness. The row first compared 64x64 grey
  averages and wanted the thick export twice as close to h = 0 as to the
  explorer's. That read 0.105 against 0.515 in September and failed a right
  picture in December (0.921 against 1.494), after two fixes of the light on
  exactly this shape: the shade of thick curved folds, and the normals of
  sparse fold scenes. The better the light, the further a lit body sits from
  an almost empty slice. The outline is the same before and after both.

## The split-plus-cover arm (tiling × nonlinear folds)

The wall split (`tiling.ts`'s `tilingSlabPieces`, the "Exact finite
reflection pieces" section below) and the bounded midpoint cover compose
without a new soundness surface, and this composition is what makes the
epic's Mandelbox-plus-tiling acceptance case live. The split enumerates
the folded pieces EXACTLY as the segment-exact arm does — the segment
divides at every wall crossing, the fold is one isometry per piece, each
piece's folded image is straight — and each folded piece is then answered
by the COVER over that straight segment instead of the segment machinery:

```text
min_j max(coverCert_j, clipSdf(mid_j) - halfLen_j)
coverCert_j = min_i max(0, DE_point(mid_ij) - halfLen_j / SLAB_COVER_PIECES)
```

Soundness is per piece: the cover's own triangle-inequality argument
certifies the piece's distance exactly as it certifies the untiled
segment (the piece is a complete partition, the point estimator's
distance-bound contract carries it), and the nearest-copy theorem equates
`d(S_j, T)` with `d(F_j, T)` — the same chain the segment-exact
composition uses. Work is `pieces × SLAB_COVER_PIECES` point descents per
query (at most 25 × 16 = 400 for F4) — bounded and suspension-free, and
the count is an accuracy knob per piece exactly as it is untiled. The
cutoff threads raw into each piece's entry and the cover prices its own
`+ halfPiece` internally, so the public cutoff contract survives the
composition unchanged. Zero thickness bypasses the split entirely (the
tiled point path, value for value). The clip is intersected PER PIECE at
one segment parameter, exactly as the segment-exact composition requires
(minimizing the DE and clip separately could pair a DE winner from one W
position with a clip winner from another).

CPU: `tiling-de.ts`'s `tiledSlabDistance4`/`tiledSlabSample4` ask each
piece of the UNTILED public entries (`estimateDistance4`/
`estimateDistance4Refined` at the piece's extent), which route to the
segment machinery or the cover by `slabExact4` — so the composition's
routing lives entirely in `assertFiniteSlab4`'s gate, which now refuses
only the lattice arm and a core without any slab certificate
(`slabSupported4` false: a swirl final lens or a condensation shape).
Unit tests pin the composition identity (the tiled answer equals the
piece loop evaluated independently), the soundness bracket against
point estimates along the segment, the cutoff contract, the clip's
per-piece narrowing, zero-thickness identity, and the surviving refusals.

WGSL: `surface-de-gpu.ts` composes the same way (`tiledSlabCover`): the
covered POINT body (the untiled cover's own `surfaceDECovered` rename)
sits behind the tiled wrapper's piece loop, which inlines the cover's
sample loop per piece; the packer
(`packSurface4GpuParams`) admits `sliceHalfW` wherever the CPU entries
do, and the codegen refuses only `slabCover` + the LATTICE arm. The
composed value wrapper's h=0 branch is the tiled POINT kernel's own
composition (fold once, point body, clip), pinned bit-exact by the bench
leg's identity A/B. The shading taps and the hit-info use the winning
sample here too: the march remaps it into the original slab coordinate
(`s = start + (sLocal + 1) / 2 * (end - start)`), the hit-info folds that one
position (so `tilingPoint`, the chamber point every 4D tiled color source
reads, is that sample's) and finds the wall piece holding it, and the probe
intersects the sample's estimate with the clip at that piece's midpoint,
exactly as the value wrapper does.

`npm run bench:surface`'s M5d leg pins the mirror against the tiled CPU
oracle on the same two fixture pairings M5b uses, one tiling over:
`tiled4CoverMandel` (the A4-aligned pentatope under the mandelbox FINAL
lens — the affine4 core under the lens, refined oracle, the lens post
included) and `tiled4CoverSphere` (the parameterized mandelbox+spherefold
pair under F4 — 24 walls, the widest split, AUTHORED fold lengths — the
fold4 frontier, plain oracle). Rows at h = 0, 0.10 R and 0.25 R under two
pose rotors, 700 queries per row; the h=0 rows carry the identity A/B
against the tiled point kernel.

| Fixture           | h      | Core    | fail | maxAbsErr | p99AbsErr | excluded |
| ----------------- | ------ | ------- | ---: | --------: | --------: | -------: |
| tiled4CoverSphere | 0      | fold4   |    0 |    2.1e-7 |    1.5e-7 |        0 |
| tiled4CoverSphere | 0.10 R | fold4   |    0 |    2.2e-7 |    1.7e-7 |        0 |
| tiled4CoverSphere | 0.25 R | fold4   |    0 |    2.7e-7 |    1.8e-7 |        0 |
| tiled4CoverMandel | 0      | affine4 |    0 |    1.2e-6 |    6.3e-7 |        0 |
| tiled4CoverMandel | 0.10 R | affine4 |    0 |    8.2e-7 |    6.8e-7 |        0 |
| tiled4CoverMandel | 0.25 R | affine4 |    0 |    1.2e-6 |    6.0e-7 |        0 |

The per-row tolerance floor is `2e-4 R`, three orders above the measured
error. The h=0 identity cross-checks report `mismatches=0, maxDelta=0`
for both families — the composed h=0 branch is the tiled point kernel bit
for bit. (Measured on the AMD RX 7900 XTX, real-driver
`npm run bench:surface -- --display=:0`, serial and quiet.)

The browser matrix's own gate, `scripts/surface-tiled-slab.verify.mjs`,
now carries the composed fixture — the SAME A4-aligned pentatope base,
tiling, camera (radius 1.6) and rotor/slice pose as its exact-segment
fixture, with the mandelbox final lens (AUTHORED fold lengths
0.375/0.5/0.75) that makes the fold set nonlinear — through the full
phase set: enter, row ENABLED, completed settles, visible thickness at
0.2, byte-exact zero return, a real reload carrying thickness, and the
capture discrimination. Its lattice variant (the same document under the
mirrored affine-A1 lattice) must still REFUSE the slab with the panel's
lattice reason while its h=0 slice renders — the explicit disclosure.

| Composed scene phase                    | figure                                                                                 |
| --------------------------------------- | -------------------------------------------------------------------------------------- |
| entry settle                            | 1.26s                                                                                  |
| thick (0.2) settle                      | 7.33s                                                                                  |
| thick vs entry                          | 50.14% changed                                                                         |
| back-to-0 identity                      | max 0, byte-exact (scene region)                                                       |
| reload identity                         | max 0, thickness 0.2 carried and restored                                              |
| capture thick-vs-zero / thick-vs-points | 3.09 / 4.11 (both > 1: the slab reached the export and it is not the explorer's image) |

MEASURED on the AMD RX 7900 XTX, bundled Chrome, production build,
1 October 2026, `?surfacesamples=1` throughout. The lattice variant's
disclosure row measured on the same run: the thickness row DISABLED with
the lattice reason, the h=0 slice still rendering (compute engine). The
exact-segment fixture's own rows are unchanged by this work (44.25%
changed at 0.2, identity max 0, reload max 0), and the 3D b3-tiled
parity fixture settles and draws (2.8s).

## Exact finite reflection pieces

All reflection hyperplanes are represented by the group orbits of the simple
roots. Antipodal normals describe the same hyperplane. A straight segment
crosses each hyperplane at most once; sorting its crossing parameters divides
it into pieces on which the fold is one isometry. Folding each piece's ends
therefore gives its full straight image.

This construction has a geometric cap, independent of pixel resolution:

| Group | Reflection hyperplanes | Maximum pieces |
| ----- | ---------------------: | -------------: |
| A3    |                      6 |              7 |
| B3    |                      9 |             10 |
| H3    |                     15 |             16 |
| A4    |                     10 |             11 |
| B4    |                     16 |             17 |
| F4    |                     24 |             25 |

SHIPPED (the tiling child's work): the wall table and the piece split are
`tiling.ts`'s `tilingReflectionWalls` / `tilingSlabPieces` — oracle-tested
against explicitly enumerated point orbits for all six groups, 3D included,
and the estimator composition is the one the tiling contract records
(min_j max(coreDE(F_j), clipSdf(mid_j) − halfLen_j), DE and clip combined
PER PIECE). The prototype's orbit checks live on in
`scripts/slab-adaptive.harness.ts`, whose SPLIT panel arm now drives the
SHIPPED public entry (`estimateDistance4RefinedTiled`) — the harness
reproduced its recorded reference on the A4 fixture: 153 hits, IoU 1.0
against the adaptive reference, at a median of 3 core calls per query
(p99 7, max 8) against the reference's median 21 (85,972 core calls for
the panel against the shipped entry's 9,062 — measured on the i7-1165G7
study, 13/14 September 2026 figures re-recorded 1 October 2026 with the
extracted vocabulary).

The prototype deliberately accepts NO clip: separately minimizing a clip
SDF and a DE can choose different points on a segment. The shipped
composition closes exactly that hole — the clip term is evaluated at each
folded piece's own midpoint minus that piece's half-length and maxed into
that piece's bound, so the intersection stays at one segment parameter.
The shipped vocabulary ALSO composes with the nonlinear bounded midpoint
cover now (the split-plus-cover arm above): each folded piece is answered
by the cover over its own straight segment, which lifts the old refusal —
"cannot transport a segment through a nonlinear final or base map" — for
the finite groups, at `pieces × SLAB_COVER_PIECES` point descents per
query. Lattice walls still need their own crossing enumeration and
bounded work; the finite-root table is not that enumeration, and the
lattice arm refuses a slab.

## Measured comparison

Run the following on its own to avoid distorting CPU costs:

```bash
SLAB_SIZE=64 npx vitest run --config scripts/vitest.harness.config.ts scripts/slab-adaptive.harness.ts
```

The shared `de-preview.ts` marcher produces the contact sheet and records
primary-ray exhaustion. Output lives under the ignored `scripts/out/slab-adaptive/`.
Columns are centre slice, whole-slab ball relaxation, adaptive interval
reference, the shipped cover (`COVER`, which IS the public entry), the
piece-count curve (`FIXED4/8/16/32`), and the existing segment or exact
finite split when available.

The 64×64 study uses one fixed W-mixing rotation, `w0 = 0.08R`, and world
half-thickness `h = 0.25R`. These are fractions of the DE's full visible
radius, **not** claims about the UI's normalized slider value. Ambient
occlusion and shadow are disabled to isolate geometry. All six fixtures
rendered and finished without exhausted primary rays.

On an Intel Core i7-1165G7, Node 22.23.2, 12 September 2026:

| Fixture                   | Centre hits | Ball hits | Adaptive hits | Segment / split hits | Adaptive calls per query, median / p99 / max |
| ------------------------- | ----------: | --------: | ------------: | -------------------: | -------------------------------------------: |
| Affine 16-cell flake      |         298 |      1584 |           714 |                  700 |                               21 / 101 / 191 |
| Boxfold final             |          47 |      1497 |           114 |                  119 |                                11 / 75 / 151 |
| Mandelbox final           |         356 |      1812 |           858 |                    — |                               37 / 157 / 435 |
| A4 tiling                 |         147 |      1468 |           501 |                  496 |                               17 / 149 / 295 |
| A4 + Mandelbox final      |         167 |      1812 |           379 |                    — |                               33 / 131 / 317 |
| Recursive spherefold pair |          90 |      1812 |           313 |                    — |                               33 / 257 / 439 |

Adaptive/segment hit-mask IoU was 0.9804 for the affine flake and 0.9098 for
the boxfold final. Adaptive/exact-split IoU was 0.9900 for A4 tiling. These
are small-raster comparisons at one pose and thickness, not a release matrix.
The adaptive nonlinear rows retain internal structure where the ball arm
fills the marching ball, but have no exact slab reference in this study.

The cover's own 32×32 study on the same machine (Node 22.23.2, 13 September
2026), with `h = 0.25R` and the same pose. Hit counts first, then hit-mask
IoU against the adaptive reference:

| Fixture                   | POINT | BALL | ADAPTIVE | COVER | COVER IoU | FIXED8 IoU | FIXED16 IoU | FIXED32 IoU |
| ------------------------- | ----: | ---: | -------: | ----: | --------: | ---------: | ----------: | ----------: |
| Affine 16-cell flake      |   201 |  460 |       50 |    50 |    1.0000 |          ¹ |           ¹ |           ¹ |
| Boxfold final             |    21 |  399 |       40 |    50 |    1.0000 |          ¹ |           ¹ |           ¹ |
| Mandelbox final           |   173 |  460 |      292 |   324 |    0.9012 |     0.8391 |      0.9012 |      0.9574 |
| A4 tiling (segments)      |    68 |  390 |      153 |     ² |         ² |          ² |           ² |           ² |
| A4 + Mandelbox final      |    75 |  460 |      160 |     ² |         ² |          ² |           ² |           ² |
| Recursive spherefold pair |    77 |  460 |      149 |   178 |    0.8371 |     0.6742 |      0.8371 |      0.9141 |

¹ Affine and boxfold systems run the exact segment path, so `COVER` and
`SEGMENT` are the same call; the IoU-1 row is the cross-check that the
cover did not disturb exactness, and the FIXED arms are the alternative
mechanism's curve, not something those systems would use.
² Tiled sessions run the wall split for segment-exact fold sets, and the
split-plus-cover composition for the nonlinear ones (below); the A4 +
Mandelbox-final row's slab is therefore live in the shipped app.

`COVER` equals `FIXED16` on the nonlinear rows by construction — the public
entry uses `SLAB_COVER_PIECES = 16`. Cost is the piece count in point
descents per query: 68,816 core calls for the Mandelbox-final panel and
63,792 for the spherefold panel, against the adaptive reference's 211,863
and 232,003. The 16-piece count retains most of the reference's structure
(IoU 0.84-0.90) at a third of its cost; 8 pieces is 0.67-0.84 and 32 is
0.91-0.96. These are CPU card counts at one pose and thickness; the GPU
mirror's own agreement rows are in the next section, and its interactive
dispatch/watchdog behaviour on a cover-live session is still to be gated.

The A4 exact split used a median/p99/max of **3/7/10** core queries and 42,215
core calls for the panel, versus 411,527 point-core calls for adaptive sampling.
Illustrative serial CPU times were 0.52s and 4.90s. The Mandelbox-final adaptive
panel used 1,143,096 core calls and took about 45s against 0.81s for its centre
slice. These timings are CPU study observations; no WebGPU timing, occupancy,
shader-link, or watchdog conclusion follows from them.

There is also a deterministic cost adversary: a segment parallel to an exact
flat surface at distance 0.01, with half-length 0.5. Absolute tolerances of
`1e-3`, `1e-4`, and `1e-5` require 1,023, 16,383, and 131,071 point calls.
A 255-call cap fails all three honestly. The shipped cover reads this as a
disclosed accuracy limit, not a refusal: sixteen pieces return a valid but
coarse bound in sixteen calls, and a scene whose detail sits at the
1e-5-tolerance scale will render softer than the adaptive reference would.
The cover may never be read as "as accurate as the adaptive solve" — only
as "sound, bounded, and retaining the measured IoU at the shipped count".

## Remaining implementation

The CPU oracle and the WGSL mirror are complete and tested for the
nonlinear systems: exact segment arithmetic for affine/boxfold, the bounded
midpoint cover for spherefold and Mandelbox (recursive maps AND final
lenses) on both engines, bit-exact zero thickness on both, the cutoff
contract through the cover, and routing/UI that admits the combination.
The TILING composition shipped (the tiling child's work): the finite wall
split for segment-exact fold sets on both engines and both 4D renderers,
with the routing, panel disclosures and the browser gate below. What
remains:

- **Cost qualification.** The shading taps cost one descent each
  (measured above), and the fence-cost gate's `--cover4` arm PASSED
  on Chrome — ladder and grouping intact under the 16x work — and now on
  Firefox at 640x360 (fence round-trip 100.00 ms, all 48 groups priced from
  the designed WALL currency, cap 64 → 4096, 48 fences for 60 dispatches,
  292 hits/hit dispatch, settle 8577 ms). Running the Firefox arm found and
  fixed a gate defect: the "instrument must engage" assertion ignored the
  session's own calibrated fence, so Firefox's correct wall pricing failed
  every cover run; it now asserts the app's measured rule in both
  directions (GPU currency required under the 25 ms ceiling, wall above
  it), so Chrome's engagement and Firefox's wall default are pinned by one
  predicate. `scripts/surface-teardown.verify.mjs`
  gained its own `--cover4` arm and PASSED 20/20 mode-exit toggles with
  thickness 0.2 live on the compute engine; a launch whose one-way adapter
  probe latched WebGL exits 2 INCONCLUSIVE instead of 3. Cost objected once,
  on the Hyperbox KIFS, and was answered without touching the cover's
  definition (the box-fold section above). The levers left are quality/cost
  decisions, not soundness ones: fewer pieces (measured IoU 0.67-0.84 at 8),
  scale pieces with thickness, or the per-system thickness cap the earlier
  study discussed.
- **The nonlinear cover's composition with tiling — SHIPPED** (the
  split-plus-cover arm above): the split's pieces each covered at their
  own midpoints, on both engines, with the bench's M5d agreement rows,
  the composed browser phases, and the lattice disclosure row in the
  tiled gate. The epic's Mandelbox-plus-tiling acceptance case is live.
- **Lattice walls.** The affine-A1 product's walls need their own
  crossing enumeration and bounded work; the finite groups' proven
  `maxWordLength` root table is not that enumeration. Refused, disclosed
  (the panel's tiling reason and the tiled gate's lattice row both name
  it).
- **Browser matrix.** The lift gate gates all THREE cover classes end to
  end (enter, row enabled, invalidation, completed settle, draw) at
  `surfacesamples=1`, including the zero-thickness identity on real pixels
  (byte-exact on all three), one posed rotor/slice view, and authored fold
  radii + a map post; the slab gate adds the reload and capture rows (pose-
  carried thickness restored byte-exactly, thick export separated from the
  h = 0 and explorer exports). The TILED classes have their own gate,
  `scripts/surface-tiled-slab.verify.mjs`, measured on the AMD RX 7900
  XTX, bundled Chrome, production build, 1 October 2026: the A4-tiled
  affine scene enters with the thickness row ENABLED (the report's own
  defect was this row disabled), the thick frame at h = 0.2 changes
  2.0879% of the canvas against the entry frame, driving back to zero
  reproduces the entry frame BYTE FOR BYTE (max 0, scene region), the
  share link carries `fourD.sliceThickness = 0.2` and a real reload
  restores the thick frame byte for byte (max 0), the thick capture sits
  4.96x closer to the h = 0 capture than to the explorer's (0.7749 vs
  3.8431), the engine column is compute throughout, and the 3D b3-tiled
  parity fixture settles and draws (2.5s). The COMPOSED class rides the
  same gate (the acceptance-case phases above, measured figures in the
  split-plus-cover section). Still owed: more thicknesses and rotor poses
  (one thickness — 0.2 — and one pose per class so far).

CPU agreement, the heavy-class cost fix, the fence/teardown gates, the
browser matrix (three cover classes with the zero-thickness identity, one
posed rotor/slice view, authored radii/posts, reload and capture rows)
and the tiling composition — exact and split-plus-cover, both engines,
with the acceptance case gated end to end — are all done; the lattice
walls' own crossing enumeration is the one remaining refusal, disclosed.
