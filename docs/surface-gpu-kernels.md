# Surface GPU kernels (`src/distance/surface-de-gpu.ts`)

See [the notes on the modules](modules/distance-gpu.md) for the emitters,
parameter packers and frozen offsets. The public entry point and options
remain in the same import. A single dispatch selects the distance and
hit functions together so they cannot come from different families.

The split was checked against the previous generator in all three modes.
The original 957 digest cases stayed unchanged. The two sphere-inversion
cores add 174 cases recorded from that same generator. A separate seeded
comparison matched 7,543 shader strings and 11,957 refusals. Running the
original and split implementations on the same calls from 19 test files
also matched 3,110 kernel and seed results and 1,356 packing and map writes,
including refusals. The digest suite and the per-family wire tests remain
the repeatable checks.

## Overview

`surface-de-gpu.ts` is the WGSL fold-DE compute kernel — a spike, gated in
by the beam-width occupancy verdict and integrated as the app's compute
surface path. It mirrors `estimateDistance`'s `refine=false` fold path term
for term (the estimator the fold GLSL marches) under the `chaos-gpu.ts`
oracle discipline. It is source-generated per config: frontier width,
workgroup-SHARED (banked, transposed) vs private frontier storage, and
stage-2 branch-and-bound on/off (WGSL has no Mesa link cliff, so there's no
reason to strip source the way the GLSL side must).

## Pure swirl final lens

The affine/fold and affine4/fold4 wrappers accept lens-only tag 4 at the
existing 256/544 offsets. Its quartet at 272/560 is `(rho, G, 0, postSigma)`;
old fold meanings and every trailing offset remain unchanged. Eval, hit-info
and probe wrappers undo post, signed weight, swirl and pre-affine in that
order. The shared primary march divides its complete epsilon by G, including
the numeric floor; shade probe spacing and physical pixel footprints keep
their ordinary units. A nonzero 4D slab remains refused. The shared math,
support limit and qualification are in [swirl-surface-lens.md](swirl-surface-lens.md).

## Mirrored-lattice carrier (routed)

All seven cores source-generate the mirrored affine-A1 lattice estimator
wrapper in eval, march and shade programs. One dialect-shared authority emits
the floor-modulo x/z fold in 3D and x/z/w fold in 4D. The wrapper lifts through
the inverse 4D rotor before folding, evaluates the untouched core exactly once,
then intersects it with the resolver-authority origin ball and an optional
analytic clip. Inverse 3D reads `visibleRadius`, inverse 4D reads the full
`visRadius4` rather than the slice-adjusted march radius, and the three forward
cores read `boundingRadius`. Folded hit coordinates supply material
attribution. Tiling with balloon, kaleidoscope, a real 4D slab or a mesh clip
retains the established refusal.

The carrier is LIVE in every march/shade program: the shared carrier source
(lattice-march.ts's emitter) supplies `latticePresentationInterval`,
`latticePresentationContains` and the fog coordinate, and the march gate
replaces the visible-sphere gate with the interval (world sphere ∩
attractor-y slab at the frozen `10R` window; the 4D arm evaluates the
slab through the packed `rotorInvR1` row — the packed rows ARE the inverse
rotor's rows — with the slab refusal appended). The shade entry recomputes the
interval for the fog origin `tEnter`, bounds each shadow ray by its OWN
carrier (fully lit past its own `tFar`), and the wrapper's probe guard returns
open space (`2·presentationR`) for out-of-carrier taps, so the window never
becomes geometry, casts a shadow or contributes AO. The ground plane's
single-ball corridor and AO-reach certificates are replaced by carrier tests
under lattice; the 4D hit fog normalizes by the full `visRadius4`. After
ordinary depth fog, the shared radial presentation function fades hit colour
to the pixel backdrop from `8R` to `10R`; the fractional coverage rides the
existing layer sidecar while terminal alpha remains 1.
At exactly zero coverage its CoC byte uses the uncovered sentinel, matching
the GLSL `traceLayer` contract rather than retaining hit depth behind a fully
faded pixel.

The five params packers reuse the append-only 16-byte tiling tail. Finite
reflection remains `(groupCode, 0, 0, 0)` byte for byte; lattice is
`(7u, h, presentationR, 0)` — the third word, zero pad before the lattice arm,
now carries the frozen window radius (`authority ×
LATTICE_PRESENTATION_RADIUS_MULT`). Existing combination offsets and the
560/848-byte maxima are unchanged. Packers validate the canonical resolver
record and require its stored full radius to equal the precise estimator field
used by the kernel. The resolver additionally rejects half-cells whose f32
wire value becomes zero or whose shader-side `4h` becomes infinite.

The real-Iris Surface bench pins this layer in two legs. The eval ABI leg:
seven cores × three seam probes, with the 4D fixtures rotating visible x into
attractor w. The 2026-08-31 Mesa Intel Iris Xe run compiled, bound and
dispatched 7/7 and matched `tiling-de.ts` at 3/3 probes per core. The carrier
frame legs drive the PRODUCTION `SurfaceComputeRenderer` with lattice targets
(3D inverse, 3D escape, 4D inverse, 4D escape, and the 3D inverse with the
ground plane) against a strided CPU sanity march using the same carrier gate
and the family's tiled oracle: all five settled with hit-rate gaps ≤ 0.012 and
the plane row's plane-rate gap 0.012 (GPU 0.535 vs CPU 0.547, 19738 plane
terminals); the complete Surface verdict was pass.

## Scheduled hybrid prefix

The affine/fold and affine4/fold4 descent cores accept the same finite B
post-word the point engines plot. A scheduled kernel is still one descent with
a level-dependent alphabet: after the final-lens inverse, global depths
`d < k` enumerate only B's affine inverse records with symmetry order 1;
depths `d >= k` enumerate A with its authored symmetry. The lens wrapper stays
outside the core and is not a depth. Condensation returns no term in the B
prefix and subtracts `k` before applying its A-local depth band or
future-depth test. Hit-info keeps B's ring/sheet trajectory, but the first A
choice owns material attribution.

Map storage is one physical `[A][B][symmetry-expanded emitters]` sequence.
`params.mapCount` remains A's recursive count, `scheduleMapCount` selects B's
contiguous suffix, and condensation indexes emitters after both. The low-level
guard and app eligibility apply the 24-record cap to the complete sequence;
B adds no unique shade slot. Weighted schedules contain only maps in the point
picker's support, including every map under its all-zero uniform fallback.
The schedule contract is affine-only: an authored post on B is stripped from
both the physical wire and the certified inner bounds, so ignored point-engine
state cannot enlarge or move the rendered set. The codegen refuses the schedule
on forward escape/bulb cores because those
orbits have no inverse alphabet and rendering A alone would be a different
object.

The params ABI is append-only. After the last enabled feature tail comes one
`vec4u` lane `(scheduleMapCount, scheduleDepth, pad, pad)` and five
`vec4f` inner bounds for global depths 1..5. The root remains in the frozen
head fields. A 3D bound is `(center.xyz, radius)`; 4D writes an
origin-centred `(0,0,0,radius)`. The compute helper derives each escape radius
as `2R`, and clamps depths past `k` to the A bound. Root and terminal tests use
the current bound; candidate selection, pruning and refined certificates use
the next bound.

The resulting 3D schedule sizes are 384 bytes base/lens, 416 balloon and 432
plane; schedule + condensation ends at 400/432/448. In 4D the schedule forces
the shared 576-byte variant prefix and ends at 672 bytes base/lens, 704 balloon
and 720 plane; schedule + condensation ends at 688/720/736. A null, empty or
zero-depth schedule retains every legacy size and byte, and codegen omits the
schedule fields/helpers exactly. The schedule arm disables stage-2
branch-and-bound because A's center-specific metadata does not certify B
levels, so a scheduled program uses stage 1 throughout; schedule-free A
programs retain stage 2 unchanged. Nonzero estimator footprint is likewise
refused until its depth cap accounts for the non-stationary B prefix (the app
path uses zero).

A session's plan (`surface-plan.ts`) passes the schedule into analysis and both
DE builders, then hands the built DE unchanged to either `surface-material*.ts`
or `SurfaceComputeRenderer`. Engine preference does not change merely because B
exists: affine 3D remains naturally GLSL unless another compute preference is
present, and 4D still prefers compute. A scheduled analysis refusal is
terminal instead of falling through to a schedule-blind forward core.

## Root visibility

A map hidden in the current frame sets one spare float of its record
(`GpuMap.p1.y`, `GpuMap4.p1.z`): opacity 0 in every frame, a faded map in its
share of them (`surface-opacity.ts`, rewritten by
`writeSurfaceGpuRootHidden`). The `rootHidden` option emits `rootHides(j, depth)`:
true where the depth is the A root (`params.scheduleDepth` under a schedule,
else 0) and the flag is set. Every descent loop skips such a candidate,
affine/fold and affine4/fold4, value and hit-info bodies alike. The gate is a
call rather than inline text because the scheduled program is made by
rewriting the descent's own `depth == 0u` tests. The one-level certificate
and the pre-band stamp expansion take the gate only under a schedule, the
only case where they read the root. `condensationDistance` gains an `atRoot`
argument for hidden emitters. With no opacity authored the option is off and the
source and every packed byte are the previous ones.

## Graph-directed A descent

A live xaos matrix compiles an optional graph arm into every inverse WGSL core
(affine/fold and affine4/fold4, including lens and slab wrappers). The CPU DE
stores `predecessorMasks[current]`: bit `i` is set exactly when the point
engine's effective selection support contains the forward edge `i -> current`.
Positive xaos values are therefore binary here—magnitude changes measure, not
geometry—and a degenerate row uses global support just as `pickIndex` does.

The root chain carries `0xffffffff` as a wildcard. Schedule-only B levels keep
that value; the first A inverse records its compact source state, and every
deeper candidate must pass the predecessor mask for the outer chain state.
State travels beside the ordinary beam/frontier values through refinement and
hit-info, without changing the map-record stride. Recursive states use A's map
order. Unique emitter states follow them, symmetry copies share one state, and
their existing packed shade index doubles as that source state when the
condensation term is filtered.

The wire appends six `vec4u` lanes (24 predecessor masks, 96 bytes) after the
last tail enabled by schedule, condensation, balloon or plane features. The
source generator validates the active state count and masks against the same
24-slot ceiling, refuses graph metadata on forward escape/bulb cores, and
omits every field/helper/state array when xaos is absent or all ones. Thus a
classic document retains the previous WGSL text and params bytes exactly. A
graph-only program forces the established variant prefix before that tail, so
the pinned params sizes are 384 bytes in 3D and 672 bytes in 4D; combinations
append the same 96 bytes after their last enabled feature block.

### The per-state descent balls (`stateBounds`)

The probe-fit bound the build carries is a UNION of the selection graph's
components; descending every chain against it re-derives the multi-block
quality asymmetry the coverage probe fixed at build time. So the affine
ladders can instead descend each chain in its OWN component's frame, mirroring
`surface-de.ts`'s per-state ball sites one for one:

- the per-candidate `key`/`cert` radius, measured to the candidate state's
  ball (`descend`'s `mapBoundR`/`mapBoundC`),
- the promotion escape thresholds (`ESCAPE_FACTOR` × the chain state's ball),
- the rank-3/4 in-sphere tests and the condensation certificate gates and
  pre-band subtree terminals,
- the depth-cap A/B terminals, and
- `refinedCert`: each scanned map's image bound plus the
  `r - stateRadiusOf(currentState, …)` return.

A codegen option `stateBounds` appends the per-map lane after the post tail —
3D one `vec4f` (`xyz` centre, `w` radius, zero meaning the global ball),
4D two (`xyzw` fit centre, radius in the next lane's `.x` — the centre is
itself four components) — with `stateCenterOf`/`stateRadiusOf` (and `…4`)
accessors that fall back to the global ball for a zero lane, for a state at or
past `mapCount` (emitter states, the idle wildcard), and — 4D — for a segment
query, where the slab's level bound governs exactly as the CPU's
`segment ? R : stateBoundRadius` does. `packSurfaceGpuMaps`/`…4` append the
same lanes under `{ stateBounds: true }`, so the record stride and the kernel
struct change together; anything other than the affine/affine4 cores, a
missing chaos graph, or a hybrid schedule THROWS (the fold frontiers' oracle
reads no state ball, and a schedule's level bounds govern its levels). Off,
the emitted source is byte-identical to the pre-lane text — the digest pins
hold unchanged. The app turns the flag on for chaos descent targets with no
schedule (`surface-compute-plan.ts`'s `targetStateBounds`, kernel and packer from
one derivation), and the bench's xaos legs derive it through
`surfaceChaosStateBounds` the same way.

Measured on the Iris Xe at `:0` (6912-query grid over the fernSponge union
ball, eval mode, the bench's own tolerance): the union-bound kernels fail
4790/6912 (3D) and 4923/6912 (4D) against the per-state CPU oracles — maxAbs
0.67/0.80, maxRel 1.99/1.91 — while the state-bound kernels agree at 0
failures, maxAbs 4.5e-7 (3D) and 5.0e-7 (4D), maxRel 1.6e-6/2.1e-6, the fold
rows' error scale. The full `bench:surface` section cannot reach these legs on
this machine (the recorded device loss lands earlier); the focused probe page
that measured them was deleted after the run — the numbers above are the
record.

**The oracle's shared fallback drifted the scheduled rows (measured
2026-09-29, fixed in the same pass).** On the AMD box the section's two
GATING schedule rows — `scheduledSpongeOfFerns3` (4/700) and
`scheduledSpongeOfFerns4Flat` (7/700), signed both ways, maxAbs 5.5e-3 and
1.2e-2 — began failing after the state-bounds arc, deterministically. Root
cause, found by bisect (`dad021c6` full-section pass 09-22 → this commit
fail, verified with a fixed-query oracle dump whose WGSL digests are
byte-identical across the bisect): the descent's shared `stateBallRadius`
helper captured the function-scope `R` (the global ball) as its no-state
fallback, while the six sites it replaced had each read their own
per-depth `R` — the schedule LEVEL's bound when one exists. The helper's
own "a scheduled level ... bit for bit" claim was therefore false exactly
where a schedule's level bound differs from the global ball: with no state
balls attached (scheduled builds — the component walk skips
`preparedSchedule`), the oracle's escape/in-ball thresholds widened inside
the B block and its estimates shifted; the schedule WGSL never carries the
lane (the option refuses schedules), so the rows measure oracle-vs-kernel
and failed. The fix passes each site's own level radius explicitly; the
scheduled systems' refined estimates are restored bit for bit (fixed-query
dump equality against the pre-arc oracle), the schedule rows return to
fail=0 maxAbs 2.9e-7, and the full agreement section reads `verdict=pass`
on the same driver. Unit pins in `surface-de-emitters.test.ts` and
`surface-de-4d-emitters.test.ts` (48 near-attractor jittered queries per dimension,
exact-float) fail on the pre-fix descent and pass on the fixed one.

## Condensation shape term

The affine/fold and affine4/fold4 descent cores can compile Barnsley
condensation geometry. `buildSurfaceDE` / `buildSurfaceDE4` separate active
shape emitters from recursive maps, symmetry-expand their inverse poses,
and append those emitter records after the A prefix and any B schedule suffix.
`mapCount` therefore remains the recursive A alphabet size; the appended
control block is
four `u32`s `(emitterCount, minDepth, maxDepth, shadeCount)`. The depth band is
inclusive, root depth is 0, and an unbounded maximum is packed as `0xffffffff`.

The params sizes are append-only. In 3D, base/lens grows 288 -> 304 bytes,
balloon 320 -> 336 and plane 336 -> 352. In 4D condensation forces the shared
576-byte variant prefix even without a lens, then ends at 592 bytes; balloon
ends at 624 and plane at 640. These are preserved prefixes: a live final-lens
post appends its separate 48/80-byte tail after them. Feature-off buffers retain
every pre-existing size and byte. Emitter inverse records reuse the 10-vec4 `GpuMap` or 14-vec4
`GpuMap4` stride (each grew again by the per-map POST-AFFINE-inverse tail —
3 vec4 in 3D, 5 in 4D — appended at the struct's end; the escape packers
store the FORWARD post on those lanes), and the low-level guard caps total A + B + emitter records
and unique shade slots independently at 24. Symmetry copies keep their base
emitter's shade index, so geometry can expand without inventing material
slots.

The generated shader bakes one SDF function per unique authored emitter
shape, then evaluates `0.9 * sigmaAcc * sigmaEmitter * sdShape(local)` at the
root and every visited descendant admitted by the band. In 4D the local term
is `hypot(max(sdShape(local.xyz), 0), local.w)`: the authored 3D solid is
embedded at local w=0 rather than extruded. Condensation-aware pruning uses
the analytic invariant ball for the full recursive closure and folds its
subtree certificate for an in-ball dropped branch whenever a deeper enabled
level can still contribute.

A mesh-bearing shape body calls `shapeMeshSdf(sceneSlot, p)`, where bundled
and content-addressed local ids share one dense active-scene slot map. Such a
session appends no params bytes: it adds one unfilterable `r32float`
`texture_3d` at bind-group binding 11 to the march and shade layouts. The host
uploads the immutable 64³ active-mesh atlas once per renderer session;
the generated helper uses eight explicit `textureLoad`s and trilinear mixing,
matching the CPU lower-bound bake without relying on optional R32F filtering.
Analytic-only programs declare and allocate none of this resource.

The codegen refuses condensation on the three forward cores; the 4D packer
and CPU oracle also refuse nonzero slab thickness for a condensation system.
Eligibility refuses nearly-flat poses and final-transform emitters before packing.
[Emitter-only systems](emitter-only-surface.md) use the same cores with zero
A maps and an active root band, including qualified finite B prefixes. Their minimum
traversal budget completes the prefix and zero-child exit; future-subtree
certificates require real A children once B ends. No wire offsets change.
A FINITE band's affine descents stop at the band's last level
(`surface-de-query.ts`'s `condensationLastLevel`): there each child's own C0 term is
already folded and nothing below it is enabled, so its ball certificate is
+Infinity, the loop breaks after the level, and the A/B chains' ball
terminals are skipped. Before, those certificates bounded the plain
attractor and drew it as phantom surfaces past the levels the band names
(on the Glass beads starter the refined estimate read 0.0117 against the
band union's 0.252 at a Sierpinski corner vertex). The rule is mirrored in
the CPU descents, both GLSL arms (value and hit-info) and the WGSL
affine/affine4 value and hit-info bodies, gated on the emitted condensation
text. Unbounded bands and emitter-only systems never reach it. The fold
frontier carries the same rule (descendFold/descendFold4, the GLSL
SURFACE_FOLDS value form, the WGSL fold/fold4 cores).
THE EVICTED-SUBTREE BALL TERMINAL is gated the same way and for the
complementary reason: it folds only before the band opens at the
candidate's level, where no C0 term can speak for the subtree. Once the
band is enabled there, the terminal's enclosing ball spans the whole
attractor and fabricated a surface across its interior. The WGSL cores
carry the shared `condensationBandOpenAtNextDepth` predicate; the measured
before/after and the regression are recorded in
[Surface GLSL tracers](surface-glsl-tracers.md#condensation-shape-arm).
The stamp expansion closes the gate's closed-band gap in all four descent cores
(`condensationExpandStamps`, the (sector, map) grandchild sweep, and on the fold
cores every fold branch of each map — the two-cluster fixture's measured
`-0.131` to positive and the bench's emitter-only/agreement rows all green on
the real driver). Under a hybrid schedule the grandchild's level is `depth + 1`,
so the sweep reads that level's maps, sectors and ball. It first read the A maps
and `params.boundingRadius`, which under a schedule is the whole composite's
ball. No bench scene evicted an in-ball candidate inside a B prefix, so nothing
saw it. On twenty overlapping B maps that was wrong on 97 of 700 queries for an
open band two B levels deep, 91 of them too FAR (worst 0.22, so a ray could step
past a surface), and on 70 for a band opening one level below a one-level
prefix. Both read 0 now, worst 4.5e-7. The CPU oracle and both GLSL tracers had
it right.

The fold and fold4 cores got the expansion last, and until then folded the bare
ball terminal. That reads too NEAR, never too far: the terminal is negative
everywhere inside the ball, so a crowded fold scene whose band opens two levels
down drew false surface through the ball. On the two fold band fixtures
(`root-hidden.ts`) it was wrong on 350 and 281 of 700 queries in 3D and 350 and
276 in 4D. Their expansion decodes a branch from its index alone, with none of
the frontier's per-map hoists, because it runs only past an eviction. It carries
the frontier's floor-vs-best prune (a branch whose region floor already reaches
the running min cannot lower it), in the CPU oracles too. Over 500 queries of
four crowded fixtures the expansion adds at most 8% to a query's mean branch
count, but one 4D query paid 40,548 inverses without the prune and 3,304 with
it.

Porting it found three slips in the CPU oracles. `descendFold4` dropped an
evicted in-ball piece's region floor once the band was open, where 3D and both
kernels fold it: up to 18 of 1,500 queries read higher, by up to 0.128 on a
radius of 3.1, and one of them stepped past the set (0.0710 against a sampled
point 0.0610 away, pinned in `surface-de-4d-emitters.test.ts`).
`expandPreBandStampsFold4` measured from a xaos component's own centre against
the level's radius; a fold descent has only the level ball.

And the stage-2 skips are not value no-ops under condensation, in 3D or 4D. A
skipped candidate's ball certificate cannot advance the min, but its own C0 term
can: that one is damped to 0.9 of its distance. No shipped kernel carries the
skips, so the oracles read up to 0.057 above them on up to 7 of 800 queries.
Both oracles now leave stage 2 off when emitters are present, at 1.1 to 1.6
times the CPU time of such a fold query, and the `bnbStage2` option does the
same.

Against a 600-wide beam, which evicts almost nothing, an order-6 scene of three
fold maps read false surface on 313 of 3,198 queries with the ball terminal and
on 15 with the expansion. Readings above that reference rose from 1,048 to 1,183
with the same worst case (0.345): the beam drops pieces whether or not the band
is closed, and the negative ball had covered for some of them.

THE EXPANSION SWEEPS EVERY SECTOR AND REFINES WHAT IT FINDS. Its sector loop
used to re-seed the point each pass, so in every engine it checked sectors 0
and 1 only, and at order 3 and up it could read past a stamp. Carrying the point
across is not a fix by itself: a grandchild just outside its ball then folds the
plain `scale * (r - R)`, which is zero at the ball's edge, and the added sectors
drew those balls as shells (the app showed glossy fins across a clean scene). The
walk refines that certificate everywhere else, so the affine expansions now call
the same `refinedCert`. The fold expansions keep the plain one, as their walk
does; refining there moved the count of false surface by at most one query on
four fold scenes.

On the LAST level of a finite band there is no certificate, and the expansion
then dropped a grandchild outside its ball altogether, stamp included. The walk
folds every child's C0 term there, and now so does the expansion.

Measured against an exact branch-and-bound distance on three plain maps, order 6,
refined estimator:

| Band         | Before                        | Sweep alone                 | Now                         |
| ------------ | ----------------------------- | --------------------------- | --------------------------- |
| level 2 only | 48 of 5,892 too far, by 0.154 | 0                           | 0                           |
| level 2 up   | 19 of 5,011 too far, by 0.171 | 9, by 0.064, and 4 in shell | 18, by 0.115, none in shell |

The 18 are the beam's, not the expansion's: the same scene with all levels on
never expands anything and reads 19 too far, by the same 0.171. The sweep alone
looked better only because its false shells covered for them. A finite band is
exact: 1,500 queries of a twenty-map crowd at order 3 read none past a stamp, in
both dimensions and both estimators, where 11 to 15 did. The cost is not
measurable on the CPU (46 us a query before and after).

The plain 4D descent had a slip of its own. Its rank-3/4 ladder handed on an
evicted piece's scale and radius but not its point or state, so it expanded a
different piece. The refined descent, the one the app draws, did not.

What is left is f32 itself. Crowded folds hold many branches whose region floors
are equal in exact arithmetic, and rounding decides which of a pair is pruned or
evicted. Both answers are sound bounds, but they can be 0.29 apart. Raising each
emitter term to its branch's floor did not remove that (the count of sensitive
queries rose on two of four rows), so the estimator is unchanged and the fixture
avoids such queries. An RX 7900 XTX and SwiftShader flipped the same queries to
the same values.

The deep-band admission bound (`condensationDeepBandRefusal`, the CPU
analyzers') refuses bands opening 3+ past the schedule prefix whose first
pre-band level evicts past the beam.
Balloon needs no kernel fork: it
wraps the same public estimator, and the existing balloon/plane mutual
exclusion still applies. The separate 3D fragment-side grid also samples that
public estimator; it is not a WGSL compute path. Absent condensation emits the
pre-feature WGSL source byte for byte.

## The fold's authored lengths

The fold's authored lengths ride a dedicated `fold` lane in both map
layouts — `GpuMap` grew 6 -> 7 vec4, `GpuMap4` grew 8 -> 9 vec4 (then 7 -> 10
and 9 -> 14 by the per-map POST-AFFINE-inverse tails, appended at the
struct's end) — carrying
`resolveFoldRadii`'s own output `(mR, fR, wall)` plus
`sigma_min(post)` in the spare `.w`. Fold region floors and sphere-shell
certificates are measured after un-posting the query, so that factor returns
them to outer space without changing the separately accumulated core scale. A generated
`foldRadiiOf` re-derives the branch algebra from that lane
(`surfaceFoldRadii` field for field), once per map per descent level,
outside a branch loop that runs up to 81 times.

The ESCAPE core's lane says something different: `(mR², fR², wall)`, the
form `EscapeLink` keeps and the form `fR²/clamp(r², mR², fR²)` wants —
exactly as its `p0` already differs. Each packer transfers its OWN
oracle's numbers rather than recomputing them.

The 3D LENS needed a params slot and its block was full, so the lens
fold's lengths take the frozen offset 272 and the shared plane/balloon
block moves to 288, with the escape and bulb cores declaring a matching
pad so that block keeps ONE offset across every 3D core:

- params: 272 -> 288
- balloon: 320
- plane: 336
- shape trap: 336 -> 400 (`SURFACE_GPU_PARAMS_TRAP_BYTES` = 400)
- 4D lens: 576
- 4D shape trap: 624 -> 688 (`SURFACE_GPU_PARAMS4_TRAP_BYTES` = 688)

`foldRadiiOf` is emitted only where a fold branch reads it — the fold
cores, or ANY core under the lens wrapper — so affine kernels stay
byte-identical.

### The 4D tail has the same shape (the three 4D lifts)

One decision serves all three: the shared plane/balloon block lands at
the frozen offset 576 for EVERY 4D core, which the lens4 block being
declared unconditionally under either core is what buys — the 3D
`lens || balloon || groundPlane` rule one dimension up, zero-filled by
the packer when there is no lens (4D balloon -> 608, 4D plane -> 624).

The ground plane's own 4D lift put that hazard on record: a block appended
at offset 560 lands INSIDE the authored fold lengths' `lens4Fold` quartet
and corrupts it.

The escape family's shape-trap color channel appends after that shared
plane region. The 3D forward cores keep the plane declaration beneath it
even without a floor, so the trap starts at the frozen 336 and the params
buffer ends at 400. `core:"escape4"` follows the same rule one dimension
up: its trap starts at the frozen 624 and ends at 688. Both plane regions
are zero-filled when unused; a conditional declaration would make the trap
offset depend on the floor toggle and split one document across two wires.

## Kernel cores

The lens wrapper added the second core, the escape port the third and — its
4D cut — the fourth, the 4D fold-branch port the fifth, the Mandelbulb the
sixth, the 4D escape chain the seventh, and the sphere-inversion family the
eighth and ninth. The twisted mod-Menger carve family added the tenth and
eleventh (`core:"menger"`/`core:"menger4"`, below).

### `core:"affine"`

Emits the width-4 A/B + validity-slot REFINED ladder (mirrors
`estimateDistanceRefined`, the affine GLSL's estimator; width /
sharedFrontier / bnbStage2 / shadeDeWidth are inert) beside the fold
frontier, picked off `deHasFolds` exactly like the CPU.

### `core:"escape"`

Not a descent at all — it emits `escape-de.ts`'s
`estimateEscapeDistance`, the FORWARD fold orbit with the
Buddhi/Rrrola scalar derivative, in the `SURFACE_ESCAPE` GLSL arm's f32
formulation, for exactly the systems `analyzeEscapeSystem` admits.

The session's marching quantities ride the params uniform via
`packEscapeGpuParams`: the bailout ball packed as both bounding AND
visible sphere, `ESCAPE_STEP_SCALE`, `maxDepth` as the orbit's iteration
budget in PASSES through the same preview door the descents use,
`mapCount` the LINK COUNT, and `symOrder`/`symPlane` the query-space
wedge fold — with the head link still in the 208-271 VARIANT block as
frozen ballast, mutually exclusive with the lens block by construction
(escape+lens throws).

The orbit CYCLES the document's whole formula chain — link `i mod n`, `+ p`
and the bailout test after EACH link, `maxDepth * n` single-link steps —
reading one `GpuMap` per link off the maps storage binding
(`packEscapeGpuMaps`), so the escape core DOES declare buffer 1, and
`core:"bulb"` is the one bindingless core left.

A link's `kind` may be a POWER map (4 = triplex, 5 = quaternion square), so
the fold pair's negative `kind != 2u` / `kind != 1u` dispatch sits behind a
`kind < 4u` GUARD in both bodies — this file's own doc names an unguarded
new kind as the reason the Mandelbulb became a sixth core, and the guard is
what makes a fourth and fifth kind safe here. `bulbPow8` is HOISTED to one
definition emitted for the two forward cores rather than copied (declared in
the body block, so both the value body and the entry's hit-info see it, and
affine/fold kernels stay byte-identical), and the block's `escParams.w` at
offset 268 turned from pad into the ONE live word of the head-link ballast:
`EscapeDE.logEstimate`, the chain-level choice between `r/dr` and the
Böttcher `0.5·r·ln r/dr`. Its hit-info gained the matching second
interpolant, off the DEGREE of the link that produced the terminal radius (a
pre-scaled power link has `growth < 1`, which failed the old guard and
dropped the trap back to the raw integer confetti the Mandelbrot form
removed).

`width`/`sharedFrontier`/`bnbStage2`/`shadeDeWidth` are all inert, and its
hit-info reports the trap as the CONTINUOUS escape fraction: `escapedAt`
minus `log(r/R)/log(growth)` for the link that produced the escaping radius,
over the PASS budget `maxDepth`. The raw integer count is a step function of
position and painted the real Mandelbox as palette confetti — it looked fine
only while the escape set was a blob with one count everywhere; smoothed, it
is the canonical Mandelbox palette coordinate.

The denominator is the pass budget and NOT the chain's own `maxDepth * n`
step budget: `escapedAt` counts single-link steps and an orbit escapes after
a handful of them however long the chain is, so dividing by a budget that
multiplied with the link count shrank the reachable ramp per link added and
a chain painted in the bottom of its palette.

**MEASURED TWICE**, and the two populations disagree about the size of
the win. Over the whole surface, the median trap at 2/3/6 links went
0.180/0.110/0.056 -> 0.360/0.331/0.333. At the PIXELS chain-speckle's own
pose hits, it went 0.132/-/0.072 -> 0.265/-/0.431. Both agree on the
claim — n = 1 identical to the bit (the same expression), and the
SYSTEMATIC per-link collapse gone — but not on whether the result is
flat, so "no per-link trend" is what this normalizer buys, not
chain-invariance.

Cost is the clamp, and the corrected clamp-cost record moved it a long way:
6.78 / 10.59 / 31.44% of really-hit pixels at one / two / six links, up to
15.8% over the whole surface. The 1.9-8.6% this line used to quote was wrong
three ways — the two populations' labels were swapped where
`surface-material-glsl-escape.ts` records them, 1.9% is the TWO-link row rather than
anything at six, and the pixel figures predate the set-extent correction.

**THE PIXEL-POPULATION ROW IS POSE-DEPENDENT AND ITS POSE MOVED** (the
set-extent correction): `chain-speckle` fits its marching ball to the set's
reach, that fit was inflated by a halo of near-boundary escapers, and on the
corrected fit the shipped normalizer's median trap reads 0.430 at two
links and 0.710 at six against the recorded 0.265 and 0.431. Same
direction, same claim — no per-link collapse — measured on an object
that is no longer drawn smaller than it is, and the clamp share rose for
the same reason the median did: a smaller object in a larger frame
spends its hit pixels on the SILHOUETTE, where orbits escape early, and
the corrected frame fills with interior pixels whose orbits survive the
budget.

The sheet PRINTS that share now rather than leaving it to be quoted (it was
unfalsifiable for one release), and the same run bounds it twice: the raw
integer count clamps the identical pixels (6.78 / 10.61 / 31.44%), so the
saturation is the coordinate's own and not the continuous trap's smoothing,
and box-averaged over 16 sub-samples the rows read 0.16 / 0.00 / 0.00%, so
the flat top-of-ramp PATCHES are sub-pixel rather than regions of the object
— DIRECTIONAL for the shipped settle rather than its own figure, since this
averages the TRAP over 16 where both engines' supersampling averages the
shaded COLOUR over 8.

Without the optional geometry flag, the trap drives COLOR ONLY, with
rings/sheets over the orbit's closest radial / y-plane approaches — the
descent cores' colors-only convention.

The fold-only `escape` and `escape4` cores can also compile that same posed
shape into the distance field. After each active link, at inclusive orbit
level `i`, they evaluate the local SDF at the post-link point and form
`0.9 * localSdf / (invScale * drAfter)`. The result is min-unioned with the
ordinary escape-set estimate; `logEstimate` still transforms only that
ordinary term. In 4D, the shared 3D shape is extruded through w and therefore
samples `xyz`. Narrow finite bands skip the SDF entirely outside their levels,
and the hit-info body shares the one SDF evaluation needed by geometry and
trap color.

The shape and its inclusive level band are create-time codegen inputs, while
the existing trap block continues to carry the live pose. No uniform layout
grew: the 3D and 4D buffers remain 400 and 688 bytes, with trap starts at 336
and 624. Geometry absent or false emits the pre-feature color-only source byte
for byte. The bulb codegen and packer reject geometry explicitly: power maps
do not preserve the scalar conformal derivative contract used to pull the SDF
back, though their color trap remains valid.

### `core:"bulb"`

The escape core's SIBLING, one formula over: `bulb-de.ts`'s
`estimateBulbDistance` — the forward triplex-power orbit
`y <- M V(y) + y_0` with the Böttcher log estimate `0.5·|y|·ln|y| / dr` —
for the systems `analyzeBulbSystem` admits, in the `SURFACE_BULB` GLSL
arm's f32 formulation.

A sixth CORE and not a fourth `foldKind`, because the escape bodies
dispatch on `kind != 2`/`kind != 1` and an unrecognized kind would
silently run both folds. Everything structural is escape's (208..271
variant block via `packBulbGpuParams`, no maps binding, every frontier
knob inert, `maxDepth` as the orbit budget, lens/balloon throw); the
wire's one asymmetry is that the ORBIT bailout and the QUERY-space
marching ball are different numbers here, so `bulbParams.y` carries the
bailout and the frozen `boundingRadius` stays the marching ball.

Its trap is the continuous escape count in the POWER-map form
(`log(log r / log R)/log n`, not the fold arm's constant-factor
`log(r/R)/log(growth)`).

Three terms an identity-or-rotation fixture cannot see — the
`sigma_max(M)` `dr` seed, the trailing `+ sigma_max(M)`, and the `ln|y|`
clamp below 1 — are what the bench's uniformly SCALED fixture exists
for. MEASURED: dropping either sigma term is BIT-IDENTICAL on the two
sigmaMax = 1 systems and fails 545/700 and 259/700 queries on
`bulbScaled`.

### `core:"affine4"` (the 4D cut)

The refined ladder ONE DIMENSION UP — `surface-de-4d.ts`'s
`estimateDistance4Refined` behind the app's view lift, the estimator
`surface-material-4d-glsl-descent.ts` marches. The body's prologue does `rotorInv ·
vec4f(p, w0)` (the GLSL's `uInvRotor` line), the slab rides one vec4f
half-extent register beside every point (linear parts alone, gated on the
dynamically uniform `sliceHalfW > 0`), and the kaleidoscope sweeps ONE
backward-step 4×4 where 3D swept a `(cos, sin)` pair.

Its params variant tail (208..463, `SURFACE_GPU_PARAMS4_BYTES` 464,
`packSurface4GpuParams` + a per-frame `SurfaceGpu4View`) holds
rotor/stepBack/4D-lens rows as row-vec4 quartets — the buffer always stores
the ROW-MAJOR bytes of the matrix the body applies, the packer performing
the one real transpose (pose rotor → world-to-attractor, `setSurfaceView4`'s
exact dance) — plus w0/sliceHalfW/`visRadius4` and the radius-ramp band
(`SurfaceDE4.radiusBand` as center4/minD/invRange); maps are the `GpuMap4`
layout (`packSurfaceGpuMaps4`, 224-byte 4D stride — 144 pre-post, +80 for
the post-inverse tail).

Two frozen slots carry 4D semantics: `visibleRadius` packs the
SLICE-ADJUSTED `sliceVisR` so the shared march entry's sphere gate is
the 4D GLSL's textually unchanged, while the tail's `visRadius4` keeps
the FULL radius for the height color source and the radius source
normalizes its center-relative distance over the band — both
slice-invariant, the 4D GLSL mirrored (those two shade lines are the one
core-conditional interpolation in the shared entry text).

Fixed width 4 (inert knobs like `"affine"`); nonzero `footprint` THROWS
at pack (the 4D oracle has no cone cap).

### `core:"fold4"` (the 4D fold-branch port)

The FOLD frontier one dimension up — 4D fold base maps (`deHasFolds4`)
marched as the same width-configurable frontier as 3D `"fold"`,
slab(`ext`)-aware, sharing `GpuMap4` and the affine4 tail; no stage-2 B&B
emission by the 3D measured verdict, and `lens:true` wraps either 4D core in
`descendLens4`'s branch sweep (that port's second phase — the appended lens4
params block at 464..575, `SURFACE_GPU_PARAMS4_LENS_BYTES` 576 — 464..559 as
the port shipped it, plus the authored fold lengths' `lens4Fold` quartet at
560 — packed exactly when the DE carries a `foldFinal`; the old "4D lens
throws" rule is gone). A live fold-final post appends its inverse after every
older feature/chaos/tiling tail: 48 bytes in 3D or 80 in 4D. The generator
compile-gates that tail, un-posts before the branch sweep, and transforms only
the slab half-extent by its inverse linear part. A post-free params buffer has
no tail, and every older offset remains unchanged.

Bench legs `fold4Boxfold`/`Mandelbox`/`Kaleido`/`Slab` + a fold4
compute-frame leg pin it.

### The nonlinear slab cover (`slabCover`)

The 4D descent cores' answer for a system `slabExact4` refuses (a spherefold
or mandelbox branch takes a segment to an arc): the codegen option
`slabCover` renames the composed descent — core alone, or core under its
`descendLens4` wrapper — to `surfaceDECovered` and generates it as the
POINT body behind an external lift, then appends a public `surfaceDE`
wrapper that seeds the lifted query and its half-extent and returns
`max(0, min_i(DE_point(mid_i) - |e|/SLAB_COVER_PIECES))` — the CPU
oracle's bounded midpoint cover, complete-partition sound at any piece
count. The march also keeps WHICH sample won: the private `slabWinS`, stored
in a hit's free state lane (`st.w`; the last distance in every other kernel).
Shade seeds it back and asks that one sample for everything it lights the hit
with. `surfaceDEProbe` (normal/AO/shadow taps) is `DE(mid_win) - |e|/16`, the
level set the march stopped on, signed (a frontier core uses its own reading
at the hit when that is below `|e|/16`, the private `slabWinPad`). The ground
plane has no hit, so its taps ask `surfaceDEFloorProbe`, a four-piece cover of
the whole slab. The hit-info twin is one covered
hit-info at the winner with `sStar` overwritten, so radius/pattern coloring
rides the winning slab location, and a fold final keeps its own resolved
branch source. Why not a cheaper or a fuller probe:
`docs/surface-slice-thickness.md`. `sliceHalfW == 0` takes the point body, pinned bit-exact
against the `slabExt: false` kernel.

**The covered fold4 body skips whole runs of branches.** Sixteen descents per
eval each walk an 81-branch box fan (243 for the mandelbox) per map, chain and
level, and nearly every branch ends at a prune. The box code counts x fastest,
so 27, 9 or 3 consecutive branches share their w, w+z or w+z+y selectors. The
body tests the whole fan, then each run as it opens, and steps over a run in
which every branch is a state no-op. The tests are `descendFold4`'s own: the
region floor against `best`, and the stage-2 escape and full-frontier
bounds, with each still-open axis taken at its minimum over the three
selectors. Both only loosen a bound, so a run is skipped only when the
unskipped loop would change nothing in it.

MEASURED on the Hyperbox KIFS at thickness 0.25, 640x360, one sample. On the
CPU twin of the same skip, branch visits per march step fell from 480,952 to
34,691 (plus 31,486 run tests) and 2,880 of 2,880 compared rays were
bit-identical. On the RX 7900 XTX, under pinned one-step 4096-ray dispatches,
the settle's GPU time fell from 111 s to 45-47 s (march 62 to 26-27, hits 49 to
19-20). Testing the whole fan alone reached 73 s. Three further ideas were
measured on top and left out, because each changes what the cover returns and
so the CPU definition: starting each piece's descent at the running bound and
visiting the pieces far-apart first (42 s), skipping pieces whose certificate
another piece's value already settles (42 s), and the per-branch form of the
same test (40 s with the first).

The CPU oracle deliberately does NOT carry the skip. It walks every branch,
which is what makes the bench's agreement rows evidence that the skip is a
no-op. Per branch, stage 2 stays unemitted: 3D measured it 1.4-1.6x slower.
At the cover change, only the six covered fold4 programs changed in the
digest pin.

The option requires `slabExt` and
refuses `tiling` (tiled 4D slabs are refused at pack); `lens` composes
(cover outside the lens wrapper). `packSurface4GpuParams` now throws only
where the CPU entries refuse (`slabSupported4` — swirl final or
condensation), and `surface-compute-plan.ts` derives `canSlab`/`slabCover` from
`slabSupported4`/`slabExact4` for untiled ifs4 targets. Bench leg M5b
(`cover4SpherePair` and `cover4MandelFinal` at h = 0/0.10R/0.25R) gates
fail=0 against the composed CPU oracle; measured rows, the identity
cross-checks and the cost note are in
[surface-slice-thickness.md](surface-slice-thickness.md).

A `mapsUniform` codegen option (a 4D kernel-cost probe) moves the 4D cores'
maps binding to a fixed 24-slot uniform array. REFUTED for production —
0.99-1.02x at every kaleidoscope order on Iris, values bit-identical — and
kept as the refutation's executable record, agreement-gated by the extended
opt-in `--surface-aff4-sweep` leg (5 arms x orders 1-6, pilot-sized
watchdog-safe batches); that leg plus `scripts/aff4-order-cpu.harness.ts`
carry that investigation's closing verdict: the order superlinearity is the
ALGORITHM's own depth growth, CPU-oracle-matched, not kernel realization.

The affine4 eval-agreement leg (M3) gates fail=0 under a pure
ORACLE-CONTINUITY classifier — the f64 oracle at the query's six ±1-ULP
axis neighbors within tol/2 — because chord-bisected queries can park
exactly ON a beam-selection discontinuity (~3e-2 value step ~1 ULP wide)
where both sides are valid conservative bounds and pointwise comparison
is the wrong question. Measured: the oracle itself returns the GPU's
value 1-2 query-ULPs away. Exclusions are disclosed per system (5/2800
on SwiftShader) and capped at 3% — the escape leg's ensemble shape minus
the GPU modeling a ladder doesn't need.

All five descent-shaped cores share the public `surfaceDE(pIn, cutoff,
li)` signature, so the Modes described below are textually identical
whichever core is picked. And `lens:true` wraps EITHER descent core in
`descendLens`'s fold-FINAL branch sweep — the body token-renames to
`surfaceDECore` (hit-info to `surfaceDEHitInfoCore` behind the argmin
sweep, probe to `surfaceDEProbeCore` under the same sweep text renamed)
and the wrapper owns the public names, entries untouched; params grew
208 -> 272 (0-207 frozen) with the lens block zero-filled when absent,
and footprint+lens is refused at pack time (descendLens's per-branch
innerFootprint would need a core signature change; the app passes 0).

M1 lens rows gate at ~2e-7 (81-branch mandelbox worst case included). The
unproject classifier compares rendered geometry in three disclosed classes.
Same-status/same-depth rows pass directly; a one-sided hit can be an isolated
`silhouetteFlip` only when the CPU march's closest approach agrees with the
hitting side's t and straddles `d < eps` within the existing 1.5x band; and a
both-hit depth mismatch can be a `hitTCorridorMatch` only when 65 strict CPU
oracle samples find `d < eps` inside the existing ±t tolerance, clamped to the
legal entry/far interval. Corridor matches are separately capped at the smaller
of seven rays and 3% of both-hit rays; neither the t tolerance nor the hit
threshold grows. Failure and informational diagnostics have independent print
caps, and the kernel exposes its last evaluated d only in the benchmark state
lane, after updating that lane before the hit branch.

The 2026-09-07 verified Iris rerun covered the historical width-12,
workgroup-64 Mandelbox/KIFS blocker: 652/652 both-hit rays, four corridor
matches under the seven-ray cap, zero hit-t failures and `maxAbsT=0.0421`.
The pinned ray 3300 had GPU t 4.6593, CPU first-hit t 4.6869 and GPU terminal
`d/eps=0.497`; the CPU oracle found `d/eps=0.502` at t 4.6596 inside the
unchanged 0.00937 tolerance. The complete reduced real-driver surface matrix
passed. Earlier M1 lens and fold-pair rows each carried one one-sided
`silhouetteFlip` (0.6%/2% from the threshold); these remain separate from the
new both-hit corridor evidence because a miss runs to the sphere exit while a
hit stops at the surface.

The same run pins the POST-AFFINE additions across the production widths. The
3D fold, affine-final and posted fold-lens rows all had zero failures (worst
absolute error `2.01e-7`); the posted lens march had 88/88 paired hits, one
corridor match under its cap of two, and zero failures, and its production
frame completed with 597 hits. The 4D affine/fold/slab/four-lens matrix also
had zero failures (worst absolute error `3.40e-7`), including the production
fold4 slab frame. The posted forward rows closed at zero failures and zero
exclusions in both dimensions (`4.83e-7`/`4.32e-7` maximum absolute error).
Their first run's 286/290 exclusions exposed a stale BENCH oracle: both f32
twins omitted the post while the independent f64 oracle and GPU included it.
Applying `post(weight * V(Ap)) + p` in the twins removed every exclusion with
no fixture, tolerance or cap change. Full real-Iris verdict: pass.

**Re-verify surface kernel changes on `--display=:0`, not SwiftShader
alone** — the escape port re-proved it: the escape eval leg's first
classifier (a single fround twin of the oracle) passed SwiftShader clean,
then real Iris flipped 6 "stable" rows at maxAbs 0.41. A forward orbit is
chaotic (~8x/iteration noise growth into the escape-decision dichotomy; the
folds themselves are C0-continuous, so there is no boundary-proximity
predictor), and which rounding seeds flip is realization-dependent — so the
leg gates in LAYERS:

- pre-hoc, a seven-orbit ENSEMBLE classifier (`forwardQueryStable` — the
  fround twin at the query and its six one-ULP axis neighbors must all
  agree with the f64 oracle; exclusions disclosed per row and pinned
  under 20%, the structural not-eating-the-leg cap);
- post-hoc, a residual failure is absolved only if
  `forwardShadowFlipVerified` proves some 1..4-ULP neighbor orbit
  REPRODUCES the GPU's value within tolerance (the march legs'
  per-mismatch discipline lifted to eval; `flips=` in the row, capped at
  7).

Measured on real Iris AT the escape port, on the FOUR escape systems that
existed then: fail=0, worst row excluded=74/700 with flips=2, gated maxAbs
2.1e-6. That is a dated reading and not a standing baseline — the fixture
set is NINE systems now (the chain's shader mirrors added the three chain
rows, landing at 10.1/10.1/13.9% exclusions, and the authored fold lengths
added the parameterized one), so a later row's numbers have no business
being compared against it. The `escChainKaleido` SwiftShader false failure
was reported out of exactly that confusion, and closed on the standing
advice rather than on a cap change: judge the escape rows on `--display=:0`
(`docs/gpu-bench-surface.md` carries both adapters' figures).

A `computeFrameEscape` leg runs one production frame through
`SurfaceComputeRenderer` with a `{kind:"escape"}` target and checks it
against a strided CPU sanity march as HIT RATES rather than the per-pixel
status-exclusion tiers — the march entry text is shared across every core
(test-pinned) and the escape DE is eval-pinned, so a rate band absorbs the
same chaotic-orbit flips without duplicating that machinery for a second DE
type. Measured on real Iris: 256x144 in 136ms wall, 33 passes, 0 exhausted,
GPU hit rate 0.153 vs CPU 0.158 — the rates roughly halved at the Mandelbrot
form, which replaced a blob that filled 89.4% of its own ball with an object
that fills 3.5% (the set-extent correction's figures — the record read 94%
and 10% off a grid thresholding the estimate); the gate is the GAP between
the two rates, so it moved with them.

### Ordinary 3D and 4D fold point queries

**Ordinary point queries skip runs too.** The 3D and 4D fold cores share the
run generator. In 3D the 27-branch fan and its runs of 9 and 3 use the
3D map's existing bound lanes. In 4D the 81-branch fan and its runs of 27,
9 and 3 retain the cover's arithmetic. The exact segment query keeps its
extent-aware loop. The new ordinary branch skips neither condensation
queries nor optical shading. The covered programs and the Real light
point programs retain their previous text.

On a quiet RX 7900 XTX, two paired runs per preset at 1280×720 and one
sample used the same saved view and ordinary WebGPU settings. These are
the only shipped presets whose recursive maps take the fold cores. Fold finals over affine bases use the affine cores.

| Preset         | Full-fan settle | Run-skip settle | Speedup |
| -------------- | --------------: | --------------: | ------: |
| Mandelbox KIFS |         19.28 s |         13.24 s |   1.46× |
| Hyperbox KIFS  |         17.06 s |         11.54 s |   1.48× |

All four paired Save PNG files and pane captures matched byte for byte.
Both presets finished with the same hit count and zero exhausted rays.

**Orthogonal point fans check the axes first.** The ordinary 3D and 4D
queries share Real light's axis mask and color search. For distance, the
ordinary mask uses the greater of two radius limits. One limit preserves
every branch whose certificate could lower the current best. The other
preserves branches that could enter the frontier, using the escape radius
while there is room and the worst kept key when it is full. The mask keeps
the existing order among the surviving branches. Near-orthogonal maps use
the same rounding allowance as Real light. The ordinary search still starts
with its original reach and keeps the decided-run check for other maps.
The covered and exact segment paths preserve their existing behavior.

Two further paired runs per preset with the same saved views, driver, raster
and sample count reduced Mandelbox KIFS from 13.24 to 5.86 s and Hyperbox
KIFS from 11.54 to 5.64 s. The four saved PNGs and pane captures again matched
byte for byte. The other shader core families kept their existing source.

### `core:"escape4"`

The escape core ONE DIMENSION UP — `escape-de-4d.ts`'s
`estimateEscapeDistance4` — and the first core that is BOTH 4D and
FORWARD, which is the whole of its novelty: it takes the rotor prologue
and the `GpuMap4` maps layout from the descent cores and the orbit, the
params scalars and the colors-only hit-info from `core:"escape"`.

Three things fall away with the dimension and NOTHING is added:

- no `bulbPow8` (the gate refuses a triplex power);
- no slab (a forward orbit cannot thread a segment, so the packer THROWS
  on a nonzero `sliceHalfW`);
- no lens (an escape chain has no final transform, which is what lets
  its params block reuse lens4's 464..575 region).

Its wedge fold reads `SYM_PLANE_CODE4` — the index into
`SYMMETRY_PLANES` — and NOT the descents' `SYM_PLANE_CODE`, which
deliberately collapses `xw`/`yw`/`zw` onto their w-free twins: sound
where the kaleidoscope is a swept matrix, wrong where a fold picks its
two axes by name.

`lens`/`balloon` throw, `groundPlane` composes, and there is no fragment
mirror at all.

### `core:"menger"` / `core:"menger4"` (the twisted mod-Menger carve family)

The carve chain of `menger-de.ts`/`menger-de-4d.ts` — the twisted
mod-Menger sponge's single-chain estimator, for the sessions the
`mengerTwist` block routes (the block REPLACES the transform system as
the scene's subject; `docs/twisted-menger-family.md` carries the family
record, the soundness argument and the measured step scale 1.0).
Structurally the bulb core's shape one family over: bindingless (no maps
binding is declared; the construction rides the params VARIANT block), no
orbit, no bailout, `cutoff` accepted for signature parity and ignored —
the carve chain is bounded work by construction (`maxDepth` LEVELS of
sawtooth + carve).

- 3D variant block: the twist's rows in the escape head-link interleave
  (208..255 — `menM0..2`/`menT0..2`, `twistB = R·off` pre-composed) and
  the `(levels, twistFlag, 0, 0)` word at 256. The rows ALWAYS pack (they
  are the construction; the family's default twist is never the
  identity); the flag reads 0 exactly when the resolved twist is trivial
  (the classic sponge) — the flag-lane lesson's own rule — and the
  body's skip branch is value-exact against the oracle's unconditional
  application (the identity mat-vec is exact).
- `menParams.x` is the FULL level count because the hit-info's trap
  normalizes the winning level by it (`mengerTrap`'s own convention) —
  the preview-clamped `maxDepth` in the frozen block is the LOOP budget,
  a different number under the preview tier, which is why the word
  exists.
- 4D: the lens4 region one occupant over — `(levels, twistFlag, 0, 0)`
  at 464, the SO(4) rows at 480..543 (row-major bytes of the matrix the
  body applies), the offset at 544..559, 560..575 pad — sized to
  `SURFACE_GPU_PARAMS4_ESCAPE_BYTES` so the shared plane block keeps its
  frozen 576. The core sits behind the shared view lift (`liftMenger4`,
  `liftEscape4`'s own shape) and packs `sliceHalfW` 0, a nonzero one
  THROWING at pack (the carve estimator has no segment cover).
- The 4D carve term is the max over the six coordinate pairs of the
  pair's MIN — "at least two of four coordinates in middle thirds", the
  3D median's mirror image; `menger-de-4d.ts`'s module doc carries the
  order-statistic argument.
- `lens`, `balloon`, tiling, a shape trap, condensation/schedule/xaos and
  a nonzero footprint THROW, each with its reason; the ground plane
  composes (3D) and the 4D core's slab is held at zero
  (`MENGER_SLAB_REFUSAL`'s wording at the eligibility).
- The hit-info trap is the WINNING level's fraction; rings/sheets are the
  twisted orbit's closest radial/y-plane approaches (the escape/bulb
  bodies' vocabulary on the carve's twisted orbit), normalized by the box
  ball. `firstChoice` stays 0 — the carve chooses no map.

NOT a forward orbit and not chaotic: the M9/M10 bench legs gate fail=0
with NO ensemble/ring/flip classifier — the escape/bulb legs' discipline
deliberately does not apply — and the f32 twins' own twin-vs-oracle
agreement is the legs' extra gate (a carve row over tolerance is a bug,
never noise). The digest fixture carries both cores.

### `core:"sphereInv"` / `core:"sphereInv4"` (the sphere-inversion family)

These two cores carry the seed-orbit estimator of `sphere-inversion-de.ts` /
`sphere-inversion-de-4d.ts`. `surface-sphere-inversion-gpu.ts`'s
`sphereInversionWgslSource` emits it once for both dimensions; the 4D core sits
behind escape4's view lift, emitted under the name `liftSphereInv4`. They are
neither a descent nor a forward orbit:

- Binding 1 is re-typed `siTable: array<vec4f>`, the deduplicated
  generator / seed / copy / gap wire (688 B for oct6, 472,416 B for the 600-cell
  cut shell).
- The header (counts, radii, the unit-arrangement flag) rides the variant blocks
  at 208 / 464, padded so the ground-plane block keeps its frozen 288 / 576.
- The seven older cores' generated source is pinned byte for byte by
  `surface-de-gpu-digest.test.ts`.

The composition policy, the f32 argument and the hit attribution (trap =
generation, rings = closest radial approach, sheets = seed member) are in
`docs/sphere-inversion-gpu.md`.

CURVED GLASS. `opticsBackend: "sphereInversion"` (shade mode, these two cores
only) is the optical transport over the family's SIGNED field: the
`signed` estimator body adds an `SiResult.clear` member, and the boundary
query checks exact membership across each candidate crossing. Absent, both
cores' source is unchanged. The field's f32 argument, the measured interior
excess and the gate's reason are in `docs/sphere-inversion-family.md`'s WGSL
section.

MEASURED by the bench legs on a certified-quiet Intel Iris Xe on 2026-09-15.
Both cores compiled and passed every gate on their first device run:

- Eleven eval rows have `fail = 0`. The GPU never read above the f64 bound on a
  CPU-positive query.
- The pre-slack f32 overshoot peaks at `5.35e-7` against the `1e-6` slack.
- Hit-info attribution has zero mismatches, and the flat 4D reduction is
  bit-equal to the 3D kernel.
- Both 96×54 unproject marches have `fail = 0` with identical hit counts.
- The production frames completed with no exhausted rays: 3D over the floor,
  and 4D at two view4 poses on one renderer.

On one eval harness, per query:

| Subject                   | µs/query  |
| ------------------------- | --------- |
| 3D rows                   | 0.04–0.05 |
| escape4                   | 0.05      |
| 600-cell rows             | 0.20–0.32 |
| `mandelboxKifs` fold, w12 | ~10,300   |

The fold figure is on its own on-attractor-heavy mix. Rows and method are in
`docs/gpu-bench-surface.md`.

THE f32 ZOOM FLOOR. The kernel subtracts an absolute `1e-6` from every positive
bound, so the params packers clamp the hit acceptance `hitFloorEps` to at least
`1e-6` world units. Below it, a ray could never accept where the slack zeroes
the bound, and it would stall. The other cores' full-tier floor is
`R · max(1e-7, 1e-5 / magnification)` (`surface-scene-core.ts`'s `surfaceFullHitFloor`),
which follows the lens down to 100× magnification. A sphere-inversion session's
floor stops shrinking once magnification passes `10·R`: about 13× for the
600-cell (`R` 1.306) and 17× for the oct6 pearls (`R` 1.70). Past that, detail
finer than about `1e-6` world units is accepted rather than resolved. The
measured overshoot rules out shrinking the slack by more than about half
without a per-driver argument. The slack is a wire value (`siRadii.w`), so a
later non-unit arrangement can scale it without a layout change.

## Ground plane

Ground plane is an orthogonal `groundPlane` option, not a core of its own —
it composes with every descent/escape core, in both dimensions and with the
lens wrapper. It adds a fifth ray status, `SURFACE_GPU_RAY_PLANE` (4), that
the march classifies a sphere-gate/sphere-exit MISS into when a downward ray
crosses the floor inside its fade band (EXHAUSTED never planes); the shade
entry lights the crossing with the hit path's penumbra/AO probe-width
discipline under two analytic ball certificates.

Params append a 48-byte block at the frozen offset 288
(`SURFACE_GPU_PARAMS_PLANE_BYTES` 336; the 4D cores' own frozen 576,
`SURFACE_GPU_PARAMS4_PLANE_BYTES` 624), SHARED with the balloon block —
the two throw at codegen/pack together (no horizon inside the balloon's
shell).

THE 4D LIFT NEEDED NO NEW SHADER TEXT: the march classifier and the
shade entry are already shared across every core, so it is just the
params block, the struct splice, and deleting the throw. The floor is a
world-space plane in the SLICED 3D space, so every 3D certificate holds
verbatim once a ball is chosen; the app chooses the origin and the FULL
4D visible radius, so the floor does not slide as the slice scrubs (an
off-centre slice shows a smaller object floating above it, which is
honest — it IS a smaller slice).

`surface-compute.ts` prices PLANE terminals in the hit-priced queue, not
the miss path.

## Environment-lit ambient

`ShadeParams.envStrength` (`f32`, offset 152 — the former struct
alignment pad between `pixelJitter` at 144 and the 160-byte end, so
`SURFACE_GPU_SHADE_BYTES` is unchanged) is the WGSL mirror of the GLSL
tracers' `uEnvLight`: how far the shade entry's light is tinted toward the
backdrop sampled along the shading normal, hue-normalized so strength
moves color and never brightness. It is inlined at both `lit` sites (the
ground-plane arm's fixed `+y` normal, and the hit path's `n`) rather than
emitted as a WGSL helper function — WGSL has no source-size limit to save
against here, and inlining means a kernel mode that never shades pays
nothing extra by construction, with no risk of a stray function landing
in one it shouldn't:

```
let envE = mix(shade.bgBottom, shade.bgTop, n.y * 0.5 + 0.5);
let envTint = mix(vec3f(1.0), envE / max(max(envE.r, max(envE.g, envE.b)), 1.0e-4), shade.envStrength);
let lit = (shade.ambient * ao + (1.0 - shade.ambient) * diffuse * shadow) * envTint;
```

THE TINT MULTIPLIES THE WHOLE `lit` TERM, NOT JUST THE AMBIENT HALF — a
first cut that scaled only `shade.ambient * ao` by `envTint` and left the
diffuse half alone was MEASURED indistinguishable from strength 0 at
strength 1, the maximum, on both built-in backdrops (a real-browser A/B on
the GLSL mirror, since the tint math and the built-in dark/haze stop pairs
are shared with this kernel; see `docs/surface-glsl-tracers.md` for the
numbers). The reason travels: ambient is a quarter of the light by default
(`DEFAULT_SOLID_AMBIENT`, 0.25, shared by surface and solid), and this
app's dark (`#0d0d18`/`#1f2039`)
and haze (`#3c4a72`/`#5d6d9b`) stop pairs sit close in hue, so a
directional sample between them barely varies — a small slice of a nearly
uniform color is imperceptible. Specular is deliberately OUTSIDE the
product at every call site (added after `lit`, never multiplied through
it) — an untinted highlight is what keeps a strongly tinted render from
reading monochrome.

Absent/0 is the bit-exact pre-environment-light identity — `mix(a, b, 0)`
returns `a`, so `envTint` is `vec3f(1.0)` and `lit` reduces to the old
scalar formula (the product of a scalar and `vec3f(1.0)` is that scalar per
component). `packSurfaceGpuShade` defaults `envStrength` to 0 when omitted,
exactly like `fogTintStrength` and `pixelJitter` before it.

The compute-frame bench legs (`npm run bench:surface`) deliberately run
over a BLACK backdrop (`bgTop = bgBottom = [0, 0, 0]`) and never set
`envLight` on their specs, so `SurfaceComputeFrameSpec.envLight` stays
`undefined` and packs to `envStrength: 0` — the bit-exact identity, so
the shade path's agreement legs are unaffected by this change. Had a
bench spec set a nonzero strength over that backdrop, `envTint`'s
`max(..., 1e-4)` guard would still keep the ambient term from going
`NaN` (it would just read `vec3f(0.0)` and black out the ambient half),
but no shipped spec reaches that case.

## Shared background shape

`ShadeParams` grows two `vec2f` — `bgOffset` at offset 160, `bgExtent` at
168, `SURFACE_GPU_SHADE_BYTES` 160 → 176 — the WGSL half of
`look/background-shape.ts`'s coordinate contract: every tracer now
evaluates the backdrop shape at the pixel's FULL-IMAGE normalized
coordinates, `(px + 0.5 + bgOffset) / bgExtent`, rather than at a stop
pair pre-remapped for its own raster. `BACKGROUND_SHAPE_WGSL` emits the
shared `backgroundShapeT` body inside the shade-mode entry template only
(kernels that never shade — `eval`, `march` — stay byte-identical); the
shade entry's `bg` local becomes:

```
let imageUv = (vec2f(f32(px), f32(py)) + vec2f(0.5) + shade.bgOffset) / shade.bgExtent;
let bg = mix(shade.bgBottom, shade.bgTop, backgroundShapeT(imageUv));
```

Both fields are REQUIRED on `SurfaceGpuShadeParams` (unlike `envStrength` et
al.) — there is no safe default, since an absent extent divides by zero or
by one and silently renders the wrong shape rather than failing loudly. An
ordinary frame packs offset `(0, 0)` and extent equal to its own raster
size, which is bit-identical to the expression it replaced: `imageUv.y`
reduces to `(f32(py) + 0.5 + 0.0) / f32(rasterHeight)`, and adding an exact
`0.0` is exact in IEEE754. A capture band (`surface-compute.ts`) packs
offset `(0, bandBottom)` and extent equal to the FULL image — this is what
retired `surfaceComputeBandStops`, the old affine remap of the two stops
onto a band's own sub-range: that remap worked only because a LINEAR ramp
restricted to a sub-rectangle is still linear, where re-deriving `imageUv`
per pixel from the full extent works for any shape.

## Radial vignette

`ShadeParams` grows a further `vec2f` + `vec2f` + `u32` — `bgCenter` at
176, `bgScale` at 184, `bgShape` at 192 — `SURFACE_GPU_SHADE_BYTES` 176 ->
208 (192 + 4 = 196, rounded up to the struct's 16-byte alignment). These
carry `look/background-shape.ts`'s second shape, `"radial"`: `bgShape`
is `backgroundShapeCode`'s numeric kind (0 linear, 1 radial), `bgCenter`
the shape's normalized-image centre, `bgScale` `backgroundRadialScale` of
whatever full image `bgExtent` names — the per-axis correction that keeps
the vignette circular in real pixels rather than elliptical in normalized
UV space. All three are REQUIRED on `SurfaceGpuShadeParams`, the same
precedent as `bgOffset`/`bgExtent`: there is no universally-safe default
for a field whose meaning depends on a sibling field's (`bgShape`) value.

The shared `backgroundShapeT` body itself stops being LITERALLY
byte-identical between the GLSL and WGSL emissions here: the radial branch
reads `bgShape`/`bgCenter`/`bgScale` through each dialect's own
`BackgroundShapeDialect.field` accessor, and WGSL's `shade.bgCenter`
struct-field spelling cannot match GLSL's flat `uBgCenter` uniform. The two
emitted bodies diverge in exactly four tokens (the field accessor prefix,
the local-declaration keyword — WGSL's `let r` has no GLSL equivalent, a
type-prefixed local declaration has no WGSL one — the `float`/`f32` type
spelling, and WGSL's mandatory `u` suffix on the `bgShape == 1`
comparison); `background-shape.test.ts` pins the two bodies identical once
those tokens are normalized away, so the shared arithmetic still cannot
drift between dialects.

Every kernel core that shades (mode `"shade"` and march's `"unproject"`
rays arm) reads the new fields through the same `ShadeParams` binding as
`bgOffset`/`bgExtent` — no core-specific change, since the shade entry's
`imageUv`/`bg` computation is shared text across all seven cores.

## Full-image pixel coordinates: rays, dither, transport seed

`bgOffset`/`bgExtent` started as the BACKDROP's coordinate contract and
are now the whole frame's. Three more quantities are derived from the same
full-image pixel, and each one was a way for a capture BAND to render a
different picture from the untiled image it is a slice of:

- the ray's own NDC. The `march` arm's `"unproject"` rays and both shade
  entries build `full = vec2f(f32(px), f32(py)) + shade.bgOffset` and
  divide by `shade.bgExtent`, against the WHOLE image's `invProjView`.
  They used to divide the band-local pixel by `params.rasterWidth` /
  `params.rasterHeight` against a `camera.setViewOffset` SUB-FRUSTUM. The
  two are the same ray in exact arithmetic and NOT in f32;
- the march-start DITHER, `hash2(full + sub)`. This one is not a rounding
  difference at all: hashing the band-local row gives every band its own
  noise phase, so the dithered start — and with it the terminal
  distance — differs per pixel between a band and the whole image;
- the cinematic transport's per-pixel seed, `cinematicPixelSeed(pixel)`,
  which already read the full-image pixel and is what made the other two
  visible: the lit shade entry reproduced its random stream exactly while
  the geometry underneath it did not. (The seed is gone: the transport
  became deterministic on 2026-12-08.)

An ordinary frame packs offset `(0, 0)` and extent equal to its own
raster, so every one of these is the shipped expression value for value —
adding an exact `0.0` is exact in IEEE754, and `shade.bgExtent` holds
`f32(rasterWidth)`/`f32(rasterHeight)` themselves. `params.rasterHeight`
consequently reaches no per-pixel arithmetic in the app kernels; only the
non-`unproject` `pose` ray arm (the bench baseline, never banded) still
reads it. That is what makes a banded capture BIT-EXACT rather than merely
close, and both gates assert it as such — measured numbers and the
measurement's own correction in `docs/surface-compute-renderer.md`'s "A
band is bit-exact".

## Balloon echo tint

`ShadeParams` grows a `vec3f` + `f32` — `balloonTint` at offset 208,
`balloonTintStrength` at 220 — `SURFACE_GPU_SHADE_BYTES` 208 -> 224, and
this time with NO tail pad: 220 + 4 = 224 is already a multiple of the
struct's 16-byte alignment. The radial vignette's own rounding (192 + 4 =
196, rounded up to the 16-byte multiple 208) left a 196..207 pad behind
`bgShape`'s trailing `u32`, and the environment-light precedent above is
filling a pad IN PLACE rather than growing the struct — but a `vec3f`'s
`AlignOf` is 16, and 196 % 16 != 0, so that trick does not repeat here: the
pair has to land at the next 16-aligned offset instead. It rides
`ShadeParams` and not the frozen balloon DE params block — 288/320/336 in
3D, 464/576/608/624 in 4D — because it LIGHTS a hit rather than moving
geometry: the march reads only the DE params block and never touches
`ShadeParams`, so a tint living there would be invisible to every mode but
`shade`.

A balloon-only `shell: f32` member joins `SurfaceHitInfo` right beside
`colorPos`, added by the same balloon-only branch that already emits it.
WGSL value constructors are all-or-none, so every core's own full-member
constructor grows a matching zero
(`SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0, vec3f(0.0), 0.0)`) — and a zeroed
`shell` reads as the FRACTAL term, the safe direction: an untinted hit.
Only `surfaceDEHitInfo`'s balloon wrapper writes a live value, mirroring
the oracle's own `BalloonDistance.shell` attribution — 1.0 when the echo
term wins the argmin STRICTLY (`dS < dF`) and 0.0 otherwise, so a tie goes
to the fractal exactly as the CPU convention does:

```
if (dS < dF) {
  var hi = surfaceDEHitInfoFractal(inv.xyz, li);
  hi.colorPos = inv.xyz;
  hi.shell = 1.0;
  return hi;
}
var hi = surfaceDEHitInfoFractal(p, li);
hi.colorPos = p;
hi.shell = 0.0;
return hi;
```

The shade entry mixes at the base-albedo site — right after the color source
resolves `base` (map / trap / height / radius / rings / sheets) and before
the normal is even sampled, so before the sRGB decode and the lighting
product: `base = mix(base, shade.balloonTint, shade.balloonTintStrength *
hi.shell)`. That ordering is the same rule the `envTint` block states above
— the shell still shades as geometry (its normal/shadow/AO taps read the
same DE), and specular stays untinted, added to the lit product after the
fact rather than multiplied through. Strength 0 — the packer's default and
the document's absent-field value — is `mix(x, y, 0.0)` = x exactly: today's
frame byte for byte, and `hi.shell` restricts the mix to the echo term
alone, so a fractal-term hit inside a balloon scene is untouched at any
strength.

A `balloon: false` kernel emits NOTHING new but the two unconditional
`ShadeParams` members — `packSurfaceGpuShade` defaults both to the identity
([0, 0, 0] and 0) when omitted, exactly like `envStrength` and
`fogTintStrength` before them — since no non-balloon core declares
`hi.shell` and nothing outside a balloon shade entry ever reads
`shade.balloonTint`/`shade.balloonTintStrength`. Both dimensions reach it
from ONE emission: the shade entry's color-resolve block is shared text
across all seven cores, so the mix and the `shell` member cost the 4D cores
nothing beyond what the 3D ones already pay — the packer was already shared
across dimensions before the tint landed. And NO FORWARD KIND EVER BALLOONS:
`core:"escape"`/`"bulb"`/`"escape4"` all throw on `balloon: true` (the
balloon's IFS-only rule), so those three cores carry none of this.

## Surface finish lanes (the `finish` codegen flag)

`finish: true` swaps the shade entry's fixed Blinn-Phong lines — `diffuse`
through the `linBase * lit + specular` encode — for one call into
`finishShade`, the function `surface-finish.ts`'s
`surfaceFinishShadeSource(SURFACE_FINISH_WGSL)` emits verbatim (Blinn-Phong
with an authored specular/shininess pair, metalness tinting the highlight
and damping the diffuse, Schlick fresnel driving an image-based reflection
off the backdrop's two stops, and a thin-shell transmission mix after the
encode). It is spliced ONCE, immediately ahead of `shadeRays`, for all
seven cores — the shade entry is shared text, which is why the 4D half of
the feature costs no second emission (the balloon tint's own precedent one
section up).

THE WIRE IS THE `shadeMaps` STRIDE AND NOTHING ELSE. Under shade + finish
the buffer grows 1 -> 3 `vec4f` per slot: `[0]` keeps (rgb, trapIndex)
unchanged, `[1]` = (specular, shininess, metalness, reflect), `[2]` =
(transmit, reflectionTint, patternConfig, scale). The lane order is
`surfaceMaterialLanes`' single definition, shared with the GLSL tracers'
`uMapFinishA`/`uMapFinishB` uniform pair, so the two shader dialects cannot
disagree about which field rides which component. The finish landing's
zero-filled reserved tail is now the live patterned-material wire; the stride
remains three. `packSurfaceGpuShadeMaps`
grows the matching optional `finishes` argument (absent -> today's
1-vec4-stride buffer byte for byte; a length mismatch against `colors`
throws `RangeError`), and the binding declaration stays a runtime-sized
`array<vec4f>`, so keeping the packed stride in sync with the compiled flag
is a host contract, `slabExt`'s shape. Deliberately NO `ShadeParams` append
(`SURFACE_GPU_SHADE_BYTES` stays 224) and NO frozen params-block change at
any offset in either dimension: the finish is per-SLOT data, and the
per-slot buffer already existed.

SHADE-MODE EMISSION ONLY. March/eval kernels never read `shadeMaps`, so
their source is byte-identical even with the flag on — one options object
can build a session's march and shade kernels, and the bench's baselines
stay the kernels they were. Inside shade-mode text every `shadeMaps` read
site gains its `* 3` through one interpolated stride token — the four
hit-info trap reads (fold/affine/affine4/fold4) and the base-color read,
which also hoists its slot clamp into an `fSlot` local the two lane
fetches share; a site spelled without the token would silently read a
finish lane as a trap index, and a codegen test regexes the emitted source
so a missed site fails rather than miscolors.

BYTE IDENTITY IS A COMPILE GATE, NOT A DEFAULT-VALUES CLAIM. `pow(x, 32.0)`
with a literal exponent -> `pow(x, fa.y)` with a per-slot value is NOT an
exact identity (the classic params reproduce the fixed formula's VALUES,
never its bytes), so the parametric path is gated on the flag and an
unauthored document compiles literally today's program text —
`foldVariationFn`'s same-function-object philosophy applied to shaders.
Absent or `false` reproduces today's source byte for byte across every
mode, core and wrapper, pinned by the same omitted-vs-explicit sweep the
lens, balloon and plane flags carry.

Three composition rules, each inherited rather than invented:

- FORWARD CORES (escape/bulb/escape4) leave `hi.firstChoice` at its
  constructed 0, so slot 0 IS their wire — the HEAD transform's finish is
  the scene's, deterministic and disclosed, exactly as their hit-info
  already reads the head link's growth before a step has run.
- BALLOON: a shell hit's `firstChoice` comes from the hit-info descent at
  the INVERTED point, so the echo inherits its source map's finish for
  free; `balloonTint`'s albedo-side mix keeps its ordering (the tint
  applies to `base` BEFORE `finishShade` sees it), so a tinted shell
  shades under its own map's finish.
- GROUND PLANE STAYS MATTE: `shadeGroundPlane` is untouched by the flag —
  its own recorded "lighting minus specular" decision — so the floor
  carries no finish at any authoring.

No new throws anywhere: `finish` composes with every core and with
lens/balloon/groundPlane.

## Surface pattern lanes (the `pattern` codegen flag)

`pattern: true` compiles the pattern ALBEDO arm into the shade entry — the
WGSL twin of the GLSL tracers' `SURFACE_PATTERN` body, emitted from the
SAME template (`surface-pattern-shade.ts`'s dialect emission, the
`surfaceFinishShadeSource` discipline one feature over) so the two GLSL
tracers and the WGSL kernel cannot drift on the arithmetic; a test
collapses both dialect texts onto one canonical character stream. One
splice, immediately ahead of `shadeRays` (beside `finishShade`), serves
all seven cores — the shade entry is shared text.

THE SOURCE IS THE HIT-INFO, NOT THE SHADE ENTRY. The frame oracle's
`source4` member joins `SurfaceHitInfo` under the gate, and each core's
hit-info fills it with the raw attractor-frame point, reversing the
render's remaps in the surface-pattern-frame.ts order:

- 3D descent cores (fold, affine) fill their final-applied query `q`
  (`finalM * p + finalT`, the packed final INVERSE; identity under a fold
  final) — the GLSL `patternSource` after the `uFinalInvM` apply.
- The forward cores (escape, bulb) fill the plain hit `p`: no final
  transform can exist on a forward chain.
- The 4D descent cores (affine4, fold4) RE-LIFT the hit at its OWN w —
  `finalApply4(rotorInvApply4(vec4f(p, w0 + sStar * sliceHalfW)))` — the
  hit's w inserted BEFORE the inverse rotor (doing it after would
  screen-lock any w-mixing pose), then the affine final inverse.
- escape4 fills the plain rotor lift `liftEscape4(p)` (its slab is pinned
  0 and no final lens can exist; `finalApply4` is not even emitted for
  forward cores).
- The 4D LENS wrapper overwrites the core's fill with the WINNING BRANCH
  TUPLE `bestQ + sStar * bestExt` (the oracle's fold-final source; `bestQ`
  alone without a slab). The 3D lens and the balloon wrapper need NO
  splice: the core call already runs at the winning query (bestQ; the
  balloon argmin's `inv.xyz`/`p`), so the core's own fill IS the GLSL
  `patternFoldLensSource` / `cpos` value.

THE SHADE ENTRY NORMALIZES AND CALLS. 3D reads `(source4.xyz -
boundCenter) / boundingRadius` (the shared bound centre); 4D reads
`source4.xyz / boundingRadius` (the raw radius, implicit zero centre —
never the live slice radius). The footprint is the TIER-INDEPENDENT
acceptance epsilon at the hit depth: `params.pixelEps * t /
boundingRadius`, where `params.pixelEps` is the host-packed
`acceptPixelEps` (native-height derived — a preview coarsens sampling,
never acceptance), the GLSL `uAcceptPixelEps * t / uBoundingRadius` twin;
`tracePixelEps` stays the normal probe's own scale. The call reads the
hit slot's shared B lane (`fb`), the calibration quartet and the sheets
carrier, and lands in the document's order — colour source -> balloon
tint -> pattern -> lighting -> fog — with `shadeGroundPlane` untouched
(the floor stays unpatterned).

THE CALIBRATION RIDES SHADEPARAMS, SHADE-MODE ONLY. The rings/sheets
clamp quartet `(ringsLow, ringsInvSpan, sheetsLow, sheetsInvSpan)` —
`shade.patternCalibration` at offset 224, closing the struct at 240
(`SURFACE_GPU_SHADE_PATTERN_BYTES`) — is declared ONLY under shade +
pattern: a pattern-enabled MARCH kernel's text must stay byte-identical
(the acceptance sweep), and the march never reads the member. The host
sizes ONE buffer at 240 for both pipelines of a patterned session (a
struct never reads past its own size) and packs the quartet from the
session's materials.

BYTE IDENTITY IS A COMPILE GATE, as with finish: absent or `false`
reproduces today's source byte for byte across every mode, core and
wrapper, march/eval stay byte-identical under the flag, and the shade
stride (1 -> 3 under finish OR pattern) is the centralized token the
finish sweep already regexes.

MEASURED (this tree, 640x360, the .6 compute gate): the pattern body adds
a uniform ~11.7-11.8 KB to every shade kernel (fold 29799 -> 41546 B,
affine 26374 -> 38121, escape 21017 -> 32760, bulb 13920 -> 25663,
affine4 33679 -> 45471, fold4 38453 -> 50245, escape4 17923 -> 29644).
Real-driver (Intel Iris Xe / Mesa, `intel gen-12lp`) settle wall times for
a patterned session are within run-to-run noise of the strength-0 control
on the same kernel (e.g. lens3 3212 vs 3061 ms; escape4 667 vs 662 ms),
and the ray census is IDENTICAL across the unauthored/patterned/
strength-0 legs — the pattern changes shading, never geometry.

## Modes

`eval` (per-query distances) and `march` (bounded-dispatch ray march,
host-compacted active list) are the bench baselines, byte-identical since
the spike. `march` + `rays:"unproject"` swaps the ray derivation to the GLSL
tracer's `uInvProjView` unproject (+ flag-gated start dither) for the app
path, and `shade` runs the GLSL tracer's FULL shading (greedy width-1
hit-info descent, tetra normal, penumbra shadow, AO, linear-space lighting,
fog, LUT color sources) over host-compacted batches of TERMINAL rays.

March and shade are separate entries by measured verdict, not taste: the v1
megakernel shaded rays inside the march pass that terminated them and LOST
THE DEVICE on Iris (shading = ~40 zero-cutoff on-surface DE evals/hit — the
i915 watchdog through the shading door; numbers in the measured verdicts
below).

`shadeDeWidth` routes exactly those probe taps (normal/shadow/AO — they
LIGHT a hit the full-width march already certified, never decide geometry)
to a second narrow descent `surfaceDEProbe`, derived from the same body
template by token rename so the two cannot drift; app ships width 1.

### `statusOut` — the march's status side channel

The host compacts the active list from ONE field of the ray state, the
status. Reading it out of the `states` buffer costs 16 B per FRAME ray
per sweep — the whole buffer, however short the active list has become —
where 4 B per ACTIVE ray answers the same question. `statusOut: true`
(march mode only) declares
`@group(0) @binding(5) var<storage, read_write> statusOut: array<u32>`
and writes `u32(st.y)` there at EVERY exit of `marchRays`: the two
sphere-gate early-outs, the defensive non-ACTIVE guard, and the
fall-through. The index is the ray's SLOT in the active list, not its ray
id — the array being rebuilt — so a host that dispatches the sweep in
slices reads slice `k`'s answers at slice `k`'s own offsets. The
out-of-range guard (`slotI >= params.itemCount`) is the one exit that
must NOT write, and a codegen test pins that.

It is a pure side channel: nothing on the device reads it, so the ray
states, the pixels, and every measured quantity are what they were. Absent
or `false` reproduces the pre-side-channel source byte for byte, which is
what keeps the bench's own march legs (leg A's agreement march, the timing
sweep) the kernels they have always been — they never set it, and their
4/5-entry bind group layouts are untouched. Outside march mode it THROWS
rather than being ignored: a host that binds a status buffer to an eval or
shade pipeline has a contract bug.

Pinned end to end without a single bench edit, which is the nice part: leg B
(`runSurfaceComputeFrameLeg` and its escape/plane/4D siblings) drives the
PRODUCTION `SurfaceComputeRenderer`, and its gate is `frame.counts.hit`
against a CPU sanity march's hit rate — a tally that, is derived from this
side channel. Mis-index the slots and the hit rate diverges.

**MEASURED VERDICTS** (Iris Xe, real driver):

- march traces mandelboxKifs at width 12 in 49µs/ray primary (private
  frontier, stage 2 off) where the WebGL fragment tracer was unbounded
  (>1300µs/ray, measured by the fold-DE cost instrumentation);
- width superlinearity GONE (w12/w4 ≈ 3.3x);
- compiles ~0.1-0.3s vs the ~25s GLSL link cliff;
- workgroup-shared frontier 2-3.3x SLOWER than private;
- stage-2 B&B 1.4-1.6x slower GPU-side at BOTH far-field and
  near-surface poses — config stays stage-1-only;
- shading DOMINATED end-to-end cost after the app integration (full-width
  probes: 740s/frame at 96x54, unable to converge a 900s budget at a
  hit-dominated pose); the width-1 probes shade the identical 660-hit
  frame in 31s (23.8x, thermally understated) with
  eyeball-identical images — differences are a slight lightening of
  deep-crease shadow/AO from the greedy DE's overshoot, no structural
  artifacts.

## Consumed by / pinned by

Consumed by `src/surface/surface-compute.ts` (the fold- and escape-shaped
surface sessions' preferred tracer) and pinned by `src/app/gpu-bench/`'s
surface section (`npm run bench:surface`; real-driver timing via
`--display=:0`; `--surface-shade-width=N` reruns the probe-width A/B).
The appended `gearworksCondensation` agreement row uses the same 700-query
CPU oracle gate as the affine core, but compiles a dedicated gear-SDF pipeline;
`marchUnprojectCondensation` then runs the bounded app-ray march against the
CPU emulator. The established fold/lens/balloon fixtures and timing rows are
unchanged. The sphere-inversion cores are pinned by the section's
`sphere-inversion-legs.ts` (eval, attribution, march, frames, compile matrix,
timing); `--surface-sphere-inversion-only=1` runs those legs alone.
