# Surface GLSL tracers — `surface-material.ts` / `surface-material-4d.ts`

This is the full measurement record for the two GLSL3 fragment tracers.
CLAUDE.md's `surface-material.ts` and `surface-material-4d.ts` bullets are
condensed pointers into this document — read here for the byte figures, the
measurements and the verdicts.

The tracers' separately retained background sidecar, its exact boundary, and
the decision not to split out retained re-shading state are recorded in
[`surface-background-layer.md`](surface-background-layer.md).

## Pure swirl final lens

The 3D final-lens wrapper accepts lens-only tag 4. The 4D affine tracer adds a
source-selected `SURFACE4_SWIRL_LENS` wrapper, retaining WebGL fallback for an
affine base under a bounded swirl final; a folded 4D base still needs compute.
Both wrappers undo post, signed weight, the full-dimensional swirl rotation
and pre-affine in order. The global certificate divides distance and the whole
primary-hit epsilon together. Normal and material footprints remain in their
existing pixel units. Installing the 4D lens clears any stale slab uniform,
and a subsequent nonzero slab upload throws. The shared proof, supported radius,
source-size and real-browser records live in
[swirl-surface-lens.md](swirl-surface-lens.md).

## The 3D tracer

`surface-material.ts` is a GLSL3 full-screen-quad sphere tracer mirroring
`surface-de.ts`'s `estimateDistanceRefined` line for line — the same oracle
discipline as `flame-gpu.ts`. BASE maps are packed into fixed-size (24-slot)
uniform arrays, with kaleidoscope sectors swept from three scalar uniforms
rather than expanded into slots, so symmetry order no longer counts against
the cap. Callers gate eligibility on the bare active-map count first, so an
over-cap count throws here rather than degrading silently.

Orbit-trap color blends descent choices TOP-DOWN — depth-0 copy dominates,
flam3's convention. The per-level decay is now the Color speed slider
(default 0.5, which reproduces that original fixed behavior), and the
rings/sheets orbit-trap color sources ride the same hit-info descent.

### Post-affine wire and stage order

A 3D program with any live map or final-lens post defines `SURFACE_POST` and
attaches one std140 `SurfacePosts3` block: 24 homogeneous map matrices plus one
lens matrix, 1,600 bytes against WebGL2's guaranteed 16 KiB minimum block size.
Keeping the maps' 96 vec4-equivalents plus the lens's four outside the default
block is load-bearing because the classic map arrays already consume about
seven vectors per slot against the guaranteed 224 fragment-vector floor. Descent and
fold-lens records carry the inverse post, while escape-chain records carry the
forward post, matching their CPU oracles' opposite traversal directions. A
posted final fold is un-posted before the fold-final inverse and its visible
radius includes the forward post matrix and translation.

Fold region floors are measured after that un-post and therefore return to
outer space through `sigma_min(post)`. Map factors reuse `uFoldRadii.w`; a
posted fold-final widens `uLensRadii` from vec3 to vec4 under the same compile
gate and uses its `.w`. Neither consumes another default-block vector, and the
post-free source retains the earlier vec3 declaration and arithmetic.

The group exists before compilation but is attached only while the resolved
source contains `SURFACE_POST`; returning to a post-free system detaches it and
restores the exact earlier fragment source. Unit tests pin column-major packing,
identity slots, live-map/escape/lens stage order, teardown, and source identity.
The durable real-driver compile/draw check is
`scripts/surface-post.verify.mjs`: it forces `?surfacegl&surfacestate` through
the UI for recursive affine, recursive folded-map, affine-base plus posted
final-fold, and forward-escape fixtures, then gates WebGL engine selection,
settled draw, post persistence and the unmasked renderer. On 2026-09-07 all
four linked and settled on verified Mesa Intel Iris Xe with screenshot coverage
14.84%, 11.85%, 16.40% and 18.89%, respectively.

## Mirrored-lattice carrier (routed)

Both fragment tracers generate the mirrored affine-A1 estimator wrapper AND
march it live. `latticeFoldSource` is the one dialect-shared floor-modulo
body: x/z fold in 3D, x/z/w after the true inverse rotor lift in 4D, with y
untouched. A lattice-only `uTilingH` and the frozen presentation radius
`uTilingPresentationR` accompany the append-only selector code 7. Scale or
outer-radius changes update uniforms without recompiling; the query-only fade
onset is source-generated, while kind or analytic-clip changes also regenerate
source. The installer rejects non-canonical resolver data and a radius not
owned by the current estimator.

The wrapper folds once, invokes each public core overload once, maxes with the
full-radius origin ball and then the optional clip. Height, radius and
object-attached pattern use the folded hit; world-space lighting remains at the
displayed hit. The generated-source matrix covers inverse, fold, lens, floor,
finish/pattern, condensation/schedule/chaos, escape, bulb and trap arms in 3D,
plus every legal 4D inverse arm. Absent and finite-reflection source hashes are
pinned to the pre-lattice bytes, and every emitted lattice source stays below
the existing 65,536-byte strip ceiling.

THE CARRIER IS WIRED into the live march: `latticePresentationInterval`
replaces the visible-sphere gate in `main()` (tEnter seeds the fog origin,
tFar bounds the march, and the miss/ground branches are reached exactly as
before — a ray outside the carrier is a miss); the 4D arm evaluates the slab
through the inverse rotor's y row ASSEMBLED ACROSS COLUMNS —
`vec4(uInvRotor[0][1], uInvRotor[1][1], uInvRotor[2][1], uInvRotor[3][1])`,
never `uInvRotor[1]` (GLSL `mat4` is column-indexed, so that is the second
COLUMN) — with the slab refusal appended, and the 4D hit fog normalizes by
the full certified radius, never the slice-adjusted `sliceVisR`. Each shadow
ray computes its OWN carrier and is fully lit past its own `tFar`; the plain
probe overload guards with `latticePresentationContains` (an out-of-carrier
tap returns open space, so the window never becomes geometry, casts a shadow
or contributes AO); and the ground plane's single-ball shadow corridor and
AO-reach certificates are replaced by carrier tests (an infinite lattice
repeats content beyond the ball — the shortcuts are unsound there).

After the existing entry-relative depth fog, the shared carrier emitter's
`latticePresentationVisibility` fades the shaded hit toward that pixel's own
backdrop from 8R to the 10R carrier. This changes no estimator or terminal;
RGB carries the fade, hit alpha stays 1, and the trace sidecar carries the same
fractional coverage for capture compositing and DOF. The 4D tracer reuses the
same wrapper and therefore evaluates the policy in displayed 3D.

The 2026-08-31 headed Chrome probe reported the unmasked renderer
`ANGLE (Intel, Mesa Intel(R) Iris(R) Xe Graphics (TGL GT2), OpenGL ES 3.2)`.
It compiled and rendered nine representative programs: 3D affine, lens,
ground plane, escape, bulb and finish+pattern; 4D plain, ground plane and
finish+pattern. All 9/9 returned GL error 0 with no program diagnostic. The
same matrix passed SwiftShader independently before the Iris run.

The durable browser gate `scripts/surface-lattice.verify.mjs` passed on a
verified Mesa Intel Iris Xe display: its thirteen-row 3D/4D inverse
affine/fold/forward, clip and ground-plane route matrix exposed progress,
settled on the expected engine, drew 33.03–74.65% of the frame and retained
the authored lattice block. The 3D final-fold lens drew 47.48%/47.49% on
WebGL/compute and fold4 drew 33.03% on compute; the untiled/finite/lattice trio
differed by 7.67%/25.09%/25.10%; a persisted hash reload reproduced within
4.15%. The UI gate separately reloads and renders the app's clean Copy Link.

## Scheduled finite B prefix

`SURFACE_SCHEDULE` is a resolved program arm in both fragment tracers, not a
second estimator. The public DE keeps A in `maps` and carries supported,
affine-only B records in `schedule.maps`; `setSurfaceSystem` /
`setSurfaceSystem4` pack the fixed arrays in physical
`[A][B][symmetry-expanded condensation emitters]` order. `uMapCount` remains
the A recursive count, `uScheduleCount` names B's contiguous suffix and
`uCondMapCount` points past both to the emitter suffix. B slots are initialized
with no fold, post, trap, color or finish state. Authored B posts are also
stripped from the schedule's certified inner bounds, matching the point
engine's affine-only schedule contract. The 24-record gate covers the whole
physical sequence, while the independent shade count remains A plus unique
emitters.

`uScheduleDepth` is the finite word length `k`. At global loop depth `d < k`,
the helpers select only slots `[uMapCount, uMapCount + uScheduleCount)`, return
symmetry order 1, and classify children against the bound for `d + 1`. From
`d = k` onward they select `[0, uMapCount)` and restore A's authored
kaleidoscope sweep. Query space has already passed through the ordinary or
fold final-lens inverse before that loop; the lens is not a level. This is the
inverse of the plotted `A -> k B maps -> lens` order, including noncommuting B
words, rather than an A descent with B appended at the bottom.

The 3D wire keeps depth-0's scheduled root in the classic
`uBoundCenter/uBoundingRadius/uEscapeRadius` fields, then carries five inner
`vec4(center, radius)` values plus five escape radii for global depths 1..5.
The 4D twin keeps its root in the classic origin-centred pair and carries five
`vec2(radius, escapeRadius)` inner bounds. Depths beyond `k` clamp to the A
entry. Root and terminal terms read the current-level bound; every generated
candidate reads the child-level bound. That distinction is load-bearing at
the `k - 1 -> k` boundary and is pinned in source/packing tests rather than
left to a single root-radius approximation.

Condensation is absent while `d < k`; afterward the shader subtracts `k`
before comparing the inclusive C0 depth band or asking whether a future child
can still reach it. Hit-info similarly starts material attribution at the
first A level. Rings and sheets still follow the complete B trajectory as
geometry/pattern coordinates, but B never becomes a material slot. An absent,
empty or zero-depth schedule removes `SURFACE_SCHEDULE` and reproduces the
legacy program and uniforms exactly. Generated-source gates cover schedule,
schedule + condensation, fold lens and 3D/4D variants under the 65,536-byte
emitted-source ceiling.

## Root visibility

`SURFACE_HIDDEN` compiles when some map or emitter authors an opacity, in
both tracers (an explicit 1 too: a timeline fade then keeps one program). It skips that record where it would be a chain's first A map and
admits it at every deeper level, the rule and the sites of `surface-de.ts`'s
`surfaceRootHides`. 3D reads one lane of `uRootHidden` (six `vec4`s) per
physical slot; 4D reads the unused `y` of the block's `uMapTrap`, so its
std140 layout is untouched. Measured emitted source, off to on: 3D plain
31,006 to 31,422 bytes and with lens, balloon, finish, pattern, condensation,
schedule, xaos and posts together 58,214 to 58,755; 4D 17,907 to 18,087, and
38,955 to 39,291 with the arms it has.

Space tiling makes the largest programs, and they do not all sit under 65,536
bytes. The worst is 3D `h3` with a clip, lens, floor, finish, pattern,
condensation, schedule, xaos and posts: 65,990 bytes without the gate and 66,531
with it. Cinematic lighting on top makes it 73,435 and 73,976. The fold arm's
stamp expansion has since added 1,279 to each, so the largest is 75,255. Of
2,496 combinations without cinematic lighting, 16 pass 65,536 without the gate
and 22 with it (4 and 10 before the expansion); the largest 4D one is 51,547.
That figure is this project's margin, not the crash, which is near 80 KB: on an
RX 7900 XTX (radeonsi, 2026-12-16) the four `h3` sizes measured before the
expansion and their `a3` counterparts all linked, in 6.6 to 8.3 s each for the
`a3` ones, and so did the 75,255 and its `a3` counterpart. Under 5 KB is left
before 80,000, so measure the tiled program, not the untiled one, before adding
text to either arm.

Without a hidden
map the emitted source was compared with the previous commit's over 120
variants (lens, balloon, floor, condensation, schedule, xaos and posts, both
dimensions) and is byte-identical.

## Graph-directed A descent

`SURFACE_CHAOS` is the graph-directed arm shared by the 3D and 4D fragment
tracers. The built DE supplies one 24-bit predecessor mask per compact active
state: while a reverse chain is in outer component `j`, source state `i` is a
candidate only when the point engine can make the forward transition `i -> j`.
Any positive xaos scalar creates support; its magnitude affects point density
but not the implicit set. A row whose weighted support is empty receives the
point engine's global fallback mask rather than becoming a dead row.

Each beam/frontier lane carries its state beside position, scale and
certificate data. Root is the `0xffffffffu` wildcard. Scheduled B levels leave
it untouched, the first A inverse establishes it, and deeper affine/fold,
refinement, slab and hit-info paths enforce it. Recursive state indices follow
A map order; unique emitters follow recursive maps, and all symmetry copies
use the emitter's existing shade/state index when filtering condensation
terminals. The single global bound remains conservative for every component.

Six `vec4` uniforms carry the 24 masks only in a graph-aware program. Every
24-bit integer mask is exactly representable in fragment `highp float`; the
shader decodes one bit with power-of-two arithmetic, avoiding a pathological
dynamic unsigned shift in Mesa's fragment path. The feature composes with
schedule and condensation without changing physical map order or logical shade
order. An absent/all-one matrix removes the define,
uniforms and chain-state code exactly, preserving the classic shader source
and uploads; forward escape/bulb programs never accept the arm. An exhaustive
legal-option source sweep measured a 54,839-byte maximum in 3D and 38,086 bytes
in 4D with graph, schedule and condensation live, below the unchanged
65,536-byte linker ceiling.

That float decode is release evidence, not a stylistic preference: the
dynamic-`uint` version left the real-Iris 24-map WebGL presentation leg inside
shader work past its ten-minute settle limit. With the exact float mask, the
same graph-aware full-detail leg settled in 8.4 seconds and agreed with the
compute effect mask at 97.856% overlap.

## Shared background shape

Both tracers' `void main()` used to open with its own literal
`mix(uBgBottom, uBgTop, clamp(vUv.y, 0.0, 1.0))`. That line is now
`mix(uBgBottom, uBgTop, backgroundShapeT(vUv))`, where `backgroundShapeT`
is spliced in verbatim (beside `envTint`, declared before both the
ground-plane arm and `main()`) from `fractal/background-shape.ts` — the
one shape definition every mirror (these two GLSL tracers, the WGSL
compute kernel, the voxel raymarcher, the canvas 2D backdrop, and the fog
midpoint) now reads. `vUv` already IS the full-image UV for these
fragment tracers — a capture scissors strips out of a full-size target
rather than tracing a smaller one — so no `uBgOffset`/`uBgExtent`
uniforms were added here; the compute kernel, which traces capture BANDS
of a larger image, carries that pair instead (`docs/surface-gpu-kernels.md`).

### Radial vignette

The second shape (`BACKGROUND_SHAPES[1]`, `"radial"`): a soft vignette,
smoothstep of the normalized distance from a centre, darkened corners with
a lighter glow behind the attractor on every shipped backdrop (the
`background-shape.ts` module doc's darker-top-lighter-bottom argument).
Three new uniforms carry it, declared right beside `uBgTop`/`uBgBottom` in
both tracers: `uBgShape` (int, 0 = linear / 1 = radial — the shipped
`backgroundShapeCode` mapping), `uBgCenter` (vec2, normalized image
coordinates, `(0.5, 0.5)` by every caller today), and `uBgScale` (vec2,
`background-shape.ts`'s `backgroundRadialScale` of whatever full image
`vUv` spans — the per-axis correction that keeps the vignette CIRCULAR in
real pixels rather than elliptical in normalized UV space on a non-square
viewport). `scene.ts`'s `setBackground` pushes all three to both tracers
(and to the voxel raymarcher) alongside the existing stops; a live viewport
resize re-derives `uBgScale` and re-pushes it even when neither the stops
nor the shape kind moved, since the correction is aspect-dependent.

The shared `backgroundShapeT` body itself is no longer LITERALLY
byte-identical between the GLSL and WGSL emissions once the radial branch
reads through `BackgroundShapeDialect.field` — GLSL's flat `uBgCenter`
cannot share a spelling with WGSL's `shade.bgCenter` struct field. The two
emitted bodies diverge in exactly four tokens (the field accessor prefix,
the local-declaration keyword — WGSL's `let r` has no GLSL equivalent, a
type-prefixed local declaration has no WGSL one — the `float`/`f32` type
spelling, and WGSL's mandatory `u` suffix on the `uBgShape == 1`
comparison) and are pinned identical everywhere else by
`background-shape.test.ts`'s own normalizing test — the shared math still
cannot drift between dialects, only its per-dialect spelling can differ.

## Environment-lit ambient

The backdrop tints the light, hue-preserving, so the render sits IN its
background instead of floating in front of it. An additive backdrop light
is invisible against the default near-black backdrop, which is most
sessions — so instead the sampled backdrop is normalized to its own max
channel before blending, which moves HUE only and never brightness:

```
envTint(n) = mix(vec3(1.0), e / max(max(e.r, max(e.g, e.b)), 1.0e-4), uEnvLight)
   where e = mix(uBgBottom, uBgTop, n.y * 0.5 + 0.5)
```

REFUTED FIRST CUT: the tint originally scaled only the AMBIENT half —
`vec3 lit = uAmbient * ao * envTint(n) + vec3((1.0 - uAmbient) * diffuse *
shadow)` — and settled frames at strength 1, the MAXIMUM, were
indistinguishable from strength 0 on both built-in backdrops in a
side-by-side read. THE REFUSAL WAS ON PERCEPTIBILITY, NOT ON
MEASURABILITY, and the distinction is worth stating precisely because the
ambient-only cut does NOT measure zero. Its own A/B (mandelboxClassic, the
escape GLSL arm, 800x500, against each backdrop's strength-0 baseline)
reads:

| backdrop | pair  | px differing | meanAbs (changed px) | maxΔ | meanSigned R / G / B    |
| -------- | ----- | ------------ | -------------------- | ---- | ----------------------- |
| dark     | 0→0.4 | 7.277%       | 3.0401               | 11   | −0.516 / −0.148 / 0.000 |
| dark     | 0→1   | 7.277%       | 8.1941               | 30   | −1.394 / −0.395 / 0.000 |
| haze     | 0→0.4 | 7.277%       | 2.6866               | 11   | −0.486 / −0.101 / 0.000 |
| haze     | 0→1   | 7.277%       | 7.1971               | 30   | −1.305 / −0.266 / 0.000 |

DO NOT READ THAT TABLE AGAINST THE SHIPPED FORM'S BELOW: they are
DIFFERENT SCENES at different rasters (this one mandelboxClassic at
800x500, the other a boxfold pair at 480x300, chosen because
`mandelboxKifs` never settled), so the two `meanAbs` columns are not
comparable and no ratio between them means anything. What the ambient-only
table establishes on its own is the thing that mattered: at the MAXIMUM
the strongest single channel moves 30/255 on a small minority of pixels
and the frame reads the same. A feature whose maximum cannot be seen has
failed its own acceptance ("the backdrop VISIBLY grounds the render"),
which is a judgement about the render and not about a number — so the
number is recorded here rather than used to justify the call.

A headless SwiftShader A/B of the SHIPPED whole-lit-term form
(`scripts/tmp-envlight-ab.mjs`, a throwaway harness modeled on
`surface-repro.verify.mjs`; deleted after this measurement, numbers kept
here) confirms the tint reads now: the boxfold PAIR (two single-variation
boxfold maps — the same fold-lens fragment fallback arm `mandelboxKifs`
would take, but settling on headless SwiftShader's software rasterizer at
480x300, since the eight-corner `mandelboxKifs` preset never reached a
completed settle in 240s at any strength — stuck marching the real settle
pass, not merely slow to start), dark and haze backdrops, strength 0 vs 0.35
vs 1, diffed against its own strength-0 baseline (144,000 px/frame,
canvas-only screenshot):

| backdrop | pair   | px differing         | meanAbs (all px) | meanAbs (changed px) | maxΔ | meanSigned R / G / B       |
| -------- | ------ | -------------------- | ---------------- | -------------------- | ---- | -------------------------- |
| dark     | 0→0.35 | 1204/144000 (0.836%) | 0.0307           | 3.6708               | 17   | −0.0498 / −0.0423 / 0.0000 |
| dark     | 0→1    | 1204/144000 (0.836%) | 0.0970           | 11.5988              | 54   | −0.1576 / −0.1334 / 0.0000 |
| haze     | 0→0.35 | 1200/144000 (0.833%) | 0.0241           | 2.8900               | 17   | −0.0447 / −0.0275 / 0.0000 |
| haze     | 0→1    | 1204/144000 (0.836%) | 0.0746           | 8.9280               | 52   | −0.1403 / −0.0837 / 0.0000 |

Every differing pixel is a lit surface HIT — this scene's thin dust is
~1200-1300 hit pixels out of 144,000, and essentially all of them move —
so `meanAbs (changed px)` is the number that answers "is this visible on
the geometry": 11.6/255 (4.5%) at full strength on dark, 8.9/255 (3.5%) on
haze, with individual channel swings up to 54/255 (21%) — plainly visible
on the lit surface, not a rounding wobble, which is what the ambient-only
cut never achieved even at strength 1.

MEANSIGNED B IS ZERO ON BOTH BACKDROPS, not a coincidence: both built-in
stops (`#0d0d18`/`#1f2039` dark, `#3c4a72`/`#5d6d9b` haze) have BLUE as
their brightest channel, so `envTint`'s own-max-channel normalization
divides by (approximately) the blue value at every sampled point —
`envTint`'s blue component comes out near 1 (identity) while red and green,
being smaller than blue in both stops, scale down. The tint therefore reads
as a cooling/darkening of red and green rather than a shift toward blue,
on EITHER shipped backdrop — an artifact of both backdrops sharing a
blue-dominant hue, not a general property of the formula (a red- or
green-dominant custom backdrop would move a different channel pair).

The reason the ambient-only cut failed travels rather than being a fluke of
that scene: ambient is a quarter of the light at the shipped default
(`uAmbient` 0.25), and this app's dark and haze stop pairs sit close
together in hue, so a directional sample mixed between them barely
varies — a small slice of a nearly-uniform color is imperceptible against
the diffuse three-quarters of the light staying neutral.

THE SHIPPED FORM multiplies the WHOLE `lit` term instead, ambient and
diffuse-times-shadow together:

```
OLD:  float lit = uAmbient * ao + (1.0 - uAmbient) * diffuse * shadow;
NEW:  vec3  lit = (uAmbient * ao + (1.0 - uAmbient) * diffuse * shadow) * envTint(n);
```

Specular is deliberately OUTSIDE the product at every call site — added to
`lit * linBase` after the fact, never multiplied through — because an
untinted highlight is what keeps a strongly tinted render from reading
monochrome instead of lit.

HUE-NORMALIZATION ITSELF is a decision worth recording alongside the
ambient-only refutation: an honest additive environment term (`lit +=
uEnvLight * e`) is invisible against this app's near-black default
backdrop — the one every new session and most saved links actually use —
so the physically honest form would be a feature nobody could see. Dividing
the sampled backdrop by its own max channel turns the knob into a hue
carrier instead, which is what makes it read at the default backdrop and
not just on haze.

STRENGTH 0 IS BIT-EXACT: `mix(a, b, 0)` returns `a` exactly regardless of
`b` (the `max(..., 1e-4)` guard keeps `e / …` finite so a zero-strength
blend never risks a NaN contaminating the result), so `envTint` reduces to
`vec3(1.0)` and `lit` reduces to the scalar formula that predates the
environment light — the product of a scalar and `vec3(1.0)` is that scalar
per component, same operand order.

The `envTint` helper is declared once per file (GLSL needs declaration
before use, and each file's `main()` is a single template, so it cannot be
shared across `surface-material.ts` and `surface-material-4d.ts` as one
function) — a pinned test in `surface-material-4d.test.ts` asserts the two
bodies agree character for character (whitespace normalized, since the 3D
"off" variant strips while the 4D "off" variant does not) so the mirror
cannot drift.

A panel **Environment** slider (`surfaceEnvLightSlider`, `state.ts`'s
`envLight`, `DEFAULT_SURFACE_ENV_LIGHT`) exposes the strength, default 0.35
— deliberately non-zero, so existing shared links render with a subtle
environment tint now. It is a different knob from the fog's **Tint** (which
retargets the depth _fog_ by distance, not the light by normal); the two
compose additively and are worth checking by eye at both extremes together
before calling a look finished. `voxel-material.ts` (the ◆ Solid raymarcher)
is deliberately NOT environment-lit — see that module's own doc comment for
the reason.

Re-measured resolved 3D variant sizes after the whole-lit-term change (raw
resolved / what the driver actually gets, all under the 64KB
`SURFACE_GLSL_STRIP_BYTES` strip threshold once stripped): affine 82284 B
-> 28944 B (stripped), fold lens 85507 B -> 28708 B (stripped), balloon
88698 B -> 30305 B (stripped), plane 88532 B -> 31281 B (stripped),
lens+plane 91755 B -> 31045 B (stripped), escape 55114 B (53.8KB, NOT
stripped), bulb 38578 B (37.7KB, NOT stripped). The chain twist's pair
moved the bulb arm to 42672 B resolved (41.7KB, still NOT stripped) — two
uniforms plus the step-affine branch in both orbit bodies — and left every
other arm's bytes untouched (the pattern-off baseline's six bulb rows are
the only rows that moved).

## Variant arms

**`SURFACE_FOLD_LENS`**: compiles when a fold FINAL lens is present. The
preprocessor renames the descent bodies to `surfaceDECore`; the wrapper owns
the public `surfaceDE` overloads, mirroring `descendLens`. The cores' own
`uFinal*` lens uniforms are packed IDENTITY — the wrapper applies the real
lens from `uLens*`.

**`SURFACE_ESCAPE`**: replaces the descent bodies wholesale with
`escape-de.ts`'s forward loop. `setEscapeSystem` packs it; main.ts routes
here when the IFS gate refuses but `analyzeEscapeSystem` admits. It has been
the FALLBACK since the escape compute port, with `surface-compute.ts`'s
WebGPU renderer preferred whenever an adapter exists — same marcher, tiers,
strips, capture; no grid (its validity chain is IFS-specific).

It CYCLES the whole formula chain: `uEscM`/`uEscT`/`uEscParams` are declared
INSIDE the arm (the `SURFACE_BULB` precedent) as one slot per link,
`uMapCount` is the link count, and `uMaxDepth * uMapCount` single-link steps
keep `uMaxDepth` meaning PASSES. `uSymOrder`/`uSymPlane` drive
`foldQuerySector` — the kaleidoscope's dihedral query-space wedge fold,
applied once before the orbit. The 24-slot cap is the mode's cap:
eligibility is one answer for both engines, and the compute arm's storage
list has none.

A link may be a POWER map, which cost the arm three things and no layout
change:

- The fold pair's `kind != 2` / `kind != 1` tests are exhaustive by
  NEGATION over {1, 2, 3}, so kinds 4 and 5 sit behind a `kind < 4` GUARD
  rather than beside them. Unguarded, kind 4 satisfies both tests and
  runs both folds — the hazard `surface-de-gpu.ts`'s doc cites as why the
  Mandelbulb became a sixth CORE there.
- `bulbPow8` is DUPLICATED from the `SURFACE_BULB` arm character for
  character, because the two arms are alternatives and neither can see a
  definition emitted inside the other. A test diffs the two bodies so the
  copy cannot drift.
- `uEscLogForm` is a scalar, not the params tail that comment once
  reserved, because the estimate form is ONE number per CHAIN read after
  the orbit — making it depend on which link happened to terminate would
  put a step across every boundary between the two forms.

The hit-info trap gained a second interpolant for the same reason it had to:
`log(r/R)/log(growth)` models constant-factor growth, and a PRE-SCALED power
link routinely has `growth < 1`, so the guard fired and the trap fell back
to the raw integer count — the Mandelbrot form's palette confetti, through
the back door. A power-terminated orbit instead reads `log(log r / log
R)/log d`, off the DEGREE tracked beside `growth`.

**`SURFACE_BULB`**: the escape arm's SIBLING and `resolveVariantArms`' fifth
JS-resolved key, nested inside `SURFACE_ESCAPE`'s `#else` — the two are
alternatives, each replacing the descent bodies wholesale, so
`surfaceFragmentFor` refuses the pair. It is `bulb-de.ts`'s forward
triplex-power loop, packed by `setBulbSystem`, whose `uBulb*` uniforms are
declared INSIDE the arm so no other variant pays their bytes against the
Mesa cliff. It is the FALLBACK arm for bulb sessions exactly as
`SURFACE_ESCAPE` is for fold ones (`?surfacegl` / no adapter / device loss);
the compute `core: "bulb"` kernel is preferred.

**`SURFACE_GROUND_PLANE`**: `resolveVariantArms`' fourth JS-resolved key. An
infinite one-sided floor below the session ball, lit by a `shadeGroundPlane`
entry mirroring the WGSL arm term for term (penumbra shadow + AO under two
analytic ball certificates, matte lighting, the shared fog formula), called
from all three miss exits. It composes with every other variant except
`SURFACE_BALLOON` (throws — no horizon inside the shell); off, it resolves
byte-identical to the pre-plane build.

**`SURFACE_BALLOON`**: the inverted-union echo arm, mirrored one dimension
up by the balloon's 4D lift. It also carries the echo's OWN tint:
`uBalloonTint`/`uBalloonTintStrength` declare INSIDE the arm — the
`SURFACE_BULB` precedent, no other variant pays their bytes — packed by a
single shared `packSurfaceBalloonTint`, declared in this file and called by
`scene.ts` on BOTH `surfaceMaterial` and `surfaceMaterial4`, since the two
materials declare the identical uniform names. That is the established
direction of reuse this file already carries the other way —
`surface-material-4d.ts` imports `surfaceFragmentFor` and
`SurfaceBalloonSpec` from here — so one pack helper living here too is the
same rule, not a new one.

`surfaceDEBalloonHitInfo` gained an `out float shell` right after
`out vec3 colorPos` in both files' signatures; the 4D file's own trailing
`out float sStar` stays LAST, so the new parameter slots in before it, not
after. Both files mix at the identical base-albedo site — right after the
color source resolves `base`, before the normal is even sampled:
`base = mix(base, uBalloonTint, uBalloonTintStrength * shell)`, gated
`#if SURFACE_BALLOON`. That is before lighting, so the shell still shades
as geometry and the specular stays untinted (the `envTint` rule above).
Strength 0, the default, is `mix(x, y, 0.0)` = x exactly — today's frame
byte for byte — and `shell` (the same `dS < dF` argmin the hit-info
wrapper already computes) restricts the mix to the echo term alone, so a
fractal-term hit is untouched at any strength.

**`SURFACE_FINISH`**: `resolveVariantArms`' sixth JS-resolved key, the
per-transform surface FINISH — `fractal/surface-finish.ts`'s five fields
(specular, shininess, metalness, reflect, transmit) replacing the shading
site's FIXED Blinn-Phong lines. It is the first arm that composes with
EVERYTHING: `surfaceFragmentResolvedFor` refuses nothing new — escape,
bulb, lens, balloon and floor all take it — because it touches only the
lighting composition in `main()`, never the descent bodies. Three splice
points, identical in both files:

- `uniform vec4 uMapFinishA[MAX_MAPS]` / `uMapFinishB[MAX_MAPS]` — the
  two material wire lanes `surfaceMaterialLanes` defines, A = (specular,
  shininess, metalness, reflect) and B = (transmit, reflectionTint,
  patternConfig, scale). The pattern encoding now occupies the tail that the
  finish landing originally reserved. They are declared INSIDE either
  material arm (the `SURFACE_BULB`
  precedent, so an unfinished program pays no bytes) but in the SHARED
  uniform section right after `uMapColor`, so the forward-orbit arms,
  which replace the descent bodies wholesale, read them exactly as the
  descents do. In 3D they are default-block arrays; in 4D they are the
  std140 block's two TRAILING members, and UNCONDITIONAL — see the 4D
  section for why.
- `finishShade(...)`, spliced under the define right after `envTint` from
  `surfaceFinishShadeSource(SURFACE_FINISH_GLSL)` — the ONE body template
  the WGSL shade entry also emits, so the three mirrors cannot drift on
  the arithmetic. It reads `uLightDir`/`uAmbient`/`uEnvLight`/`uBgTop`/
  `uBgBottom`, all declared above it.
- The shading site: `int fSlot = clamp(firstChoice, 0, uMapCount - 1);`
  then `col` assigned from `finishShade` over the six locals, the pixel's
  `background`, and `uMapFinishA[fSlot]` / `uMapFinishB[fSlot]` in the
  arm's branch, today's fixed `diffuse`/`halfVec`/`specular`/`lit`/
  `linBase`/`col` lines in its `#else`. The fog lines after it and the
  balloon's `tEnter` clamp and base-albedo tint mix are untouched in both
  branches. `bg` is the pixel's own `background` — the backdrop its miss
  path would have written — which both tracers name identically, so the
  fetch line is character for character the same in 3D and 4D (a test
  pins it). The forward arms set `firstChoice` 0, so there the HEAD
  transform's finish is the scene's; the caller packs it as the one live
  slot.

IT IS DEFINE-GATED BECAUSE IT IS NOT A BYTE-IDENTITY: at the classic
lanes `finishShade` reproduces the fixed formula VALUE for value (every
extra term reduces to `* 1.0`, `+ 0.0` or `mix(x, y, 0.0)` —
`surface-finish.test.ts` pins the TS mirror exact in double precision),
but `pow(x, fa.y)` against a uniform is not `pow(x, 32.0)` against a
literal, and a driver may well compile them differently. So the
CALLER owns the gate: `setSurfaceFinishes`/`setSurface4Finishes` take
`null` whenever `isClassicSurfaceFinish` holds for every slotted
transform, and an unauthored document compiles literally today's program
text — with the arm OFF the resolved source is byte-identical to the
pre-finish build on every one of the twelve 3D pairings (a test sweeps
them). Every slot is written on every call, unlisted ones back to the
CLASSIC lanes, and the slot DEFAULTS are the classic lanes rather than
zero — a stray enabled read renders the fixed highlight, not matte
black. A lanes-only call (a finish slider's drag tick) never touches the
shader; only the define flip rebuilds, through `surfaceFragmentFor` with
the material's CURRENT arms. Every recompose site in both files —
`setSurfaceSystem`, `setEscapeSystem`, `setBulbSystem`,
`setSurfaceBalloon`, `setSurfaceGroundPlane`, and the 4D balloon and
plane setters — reads the finish define back and threads it, so no
system swap, mode flip or scene-arm toggle silently hands an authored
finish back to the fixed formula (one test per file walks all of them).

COMPILED, NOT JUST COMPOSED: every finish-on program — all twelve 3D
pairings under both `SURFACE_FOLDS` arms where the split exists, and the
three 4D arms — plus the finish-off controls, 42 programs, compile clean
as WebGL2 fragment shaders on headless Chromium's ANGLE (SwiftShader
Vulkan). A compile is not a render, and no caller packs a finish yet;
the in-app picture is the wiring slice's to verify.

**`SURFACE_SPHERE_INVERSION`**: the sphere-inversion seed orbit's 3D
FALLBACK arm (`?surfacegl`, no adapter, device loss; the WGSL `sphereInv`
core is preferred). It replaces the descent bodies wholesale, the escape/bulb
precedent, so `surfaceFragmentResolvedFor`'s trailing `sphereInversion` flag
REFUSES escape, bulb, lens, balloon, pattern, shape trap, condensation,
schedule, chaos, post and tiling; ground plane, finish and lighting compose.
`setSphereInversionSystem` packs it; every other system setter deletes the
define and detaches the block, and the four re-resolve setters thread the
flag.

The body is the WGSL `siEstimate`/`siGeneration`/`siSeedMember` statement for
statement, NOT a fresh transcription of the CPU oracle. It therefore carries
the WGSL core's four recorded departures (the unit-arrangement radial reject
and nearest-centre search, the absolute `1e-6` slack, the `2^-20·r` pole
floor, the ignored cutoff). A test strips both dialects to one token stream
(declaration types, `let`/`var`/`fn`, `u` suffixes, integer casts and the
accessor spellings removed, `select` spelled as a ternary) and requires them
equal. A second test reads the tables back OFF the material and runs them
through the f32 twin against the CPU oracle, so the GLSL wire is the one the
twin and the bench already certify. Hit attribution is the WGSL hit-info's:
`firstChoice` = generation, coloured from the block's `uSiColor[D + 3]`
rather than `uMapColor` (35 generations at `D = 32` exceed the 24 map slots),
trap = generation/(D + 2), rings = the fold ring, sheets = the seed member.
`uMapCount` is 1, so the finish fetch reads the one shared material from
slot 0.

STORAGE: a std140 block `SurfaceSphereInv3` of 183 table vec4 (the 3D wire
`(c.xyz, ±r)` at the caps `n = 12`, `s = 3`: `n + s + n(s + n − 1)`) and
35 colour vec4, 3,488 B against WebGL2's guaranteed 16 KiB. The header rides
three default uniforms (`uSiCounts`, `uSiRadii`, `uSiUnit`): three.js writes
UBO numbers as floats, so the integers cannot share the block. The caps are
the 3D registry's own maxima (`ico12`, `cutShell`), and the count is monotone
in both, so EVERY 3D construction is admitted at every depth (a test sweeps
all nine arrangement × seed pairs at `D = 32`); no 3D construction is
compute-only. The 4D tables do not fit (the 600-cell cut shell is 472,416 B).

HIT FLOOR: the WGSL packer clamps acceptance to `max(R·hitFloor, slack)`.
The fragment tracer's floor is a multiple of `uBoundingRadius`, so scene.ts
writes `sphereInversionHitFloor(floor, R) = max(floor, slack/R)` whenever the
arm is compiled. Without it the zoom-scaled full floor (down to `1e-7`) would
accept below the slack and stall rays.

VERIFIED ON THE REAL DRIVER (Mesa Intel Iris Xe via ANGLE, headed Chromium,
`?surfacegl`): the program links in under a second (956 ms / 936 ms,
`KHR_parallel_shader_compile` on), and the settled frames match the compute
engine's geometry (coverage IoU 0.9998 on oct6 pearls D 8, 1.0000 on the
ico12 cut shell D 5, where colours also agree to 0.012/255). The table and
the one compute-side colour clamp are in `docs/sphere-inversion-gpu.md`
("GLSL arm as shipped").

## The Mesa link cliff and the source-size rule

Turning the ground plane on would have pushed the shared fold/affine source
past the Mesa crash cliff, so plane programs resolve through
`stripGlslSource` instead — a whole-source comment/indentation strip (the
mechanism the width-1 shade probe already used, extended) emitting the
identical token stream at a fraction of the raw size.

THE STRIP IS A SIZE RULE, not the plane arm's private habit:
`surfaceFragmentFor` strips any resolved source past
`SURFACE_GLSL_STRIP_BYTES` (64KB). A size threshold is the honest predicate
for a size cliff; a hand-kept list of which variants strip is what drifts
the next time one grows a paragraph.

**Measure before adding the next paragraph** to any arm — two questions
against two thresholds, not one:
`surfaceFragmentResolvedFor(escape, lens, balloon, plane, bulb, finish).length`
against `SURFACE_GLSL_STRIP_BYTES` decides whether the strip engages, and
`surfaceFragmentFor(escape, lens, balloon, plane, bulb, finish).length`
against the ~80KB Mesa cliff decides whether the driver can walk it. The
4D wrapper pair, `surface4FragmentResolvedFor(balloon, plane, finish)` /
`surface4FragmentFor(balloon, plane, finish)`, asks the same two
questions of the 4D source through the same resolver.

NOTE: the 4D fragment tracer needed no fold mirror at all — it carries no
fold GLSL (the 4D fold-branch port made fold-shaped 4D sessions
compute-only), so the parameterized-fold mirroring work's list of mirrors
was one longer than the code.

## Measured sizes

The fold's authored lengths cost this file ~2.2KB — `uFoldRadii[MAX_MAPS]`
inside the folds arm, `uLensRadii` beside `uLensParams`,
`uEscRadii[MAX_MAPS]` inside the escape arm, a `foldRadiiOf` helper
mirroring `surfaceFoldRadii` field for field, and longer expressions at the
four inverse-branch sites and the escape arm's two forward folds — which
took the BALLOON variant from 80.9KB to 83.1KB, i.e. past the size that
crashed Mesa (82.2KB observed as the crash cliff). Measured after the strip
rule was applied: affine 74.6->28.0KB, lens 77.6->27.8KB, balloon
80.9->29.3KB, with escape (39.8KB) and bulb (34.1KB) keeping their comments
unstripped at the time.

The escape arm's power-map support (described above) cost the arm a further
8.3KB — escape 42.2 -> 50.5KB, escape+balloon 48.8 -> 57.1KB — so both still
kept their comments at that point.

The balloon pairing was flagged as the one to watch: another paragraph or
two would put it over the 64KB strip threshold. That is not a hazard in
itself — stripped, it comes down to ~15KB, far under the 82.2KB that crashed
Mesa — and balloon+escape is not even reachable in the app (balloon is
IFS-only), but crossing the threshold does mean the arm stops reading as
source in a driver log.

AND A PARAGRAPH DULY ARRIVED: the corrected clamp-cost record added ~1.7KB,
so the measured sizes at that point were escape 52.3KB and escape+balloon
58.7KB — 11.7KB and 5.3KB of headroom respectively. Measured at the same
time: the affine/lens/balloon variants were unaffected because they strip
unconditionally (28.1 / 27.8 / 29.4KB), and `bulb` sat at 36.3KB.
`SURFACE_BULB`'s own resolved source measured ~33KB, against the descent
variants' ~77KB.

Turning the ground plane on, before stripping, would have pushed the
shared fold/affine source (~76.5KB shipped) past the measured ~80KB Mesa
crash cliff (82.2KB observed). Stripped, plane programs emit the
identical token stream at ~30KB raw, the ~79KB lens variant included
(29.6KB with the floor).

The shared `backgroundShapeT` splice (one function, ~460B, spliced beside
`envTint` and read from `main()`'s background line) cost every variant the
same handful of bytes, measured raw / what the driver gets (escape and bulb
stay under 64KB, so for them "what the driver gets" equals raw — unstripped,
same as before this addition): affine 82939B / 29007B, lens 86170B / 28771B,
balloon 89379B / 30368B, plane 89203B / 31344B, escape 55762B / 55762B,
escape+balloon 62390B / 62390B, bulb 39161B / 39161B. Every arm stays far
under the 82.2KB crash cliff, and none crosses the 64KB strip threshold in
either direction — nothing here changes the strip/no-strip decision for any
variant.

The radial vignette grew `backgroundShapeT`'s body (a branch reading three
new uniforms, `uBgShape`/`uBgCenter`/`uBgScale`, declared beside
`uBgTop`/`uBgBottom`) and cost every 3D variant a further handful of bytes,
measured "what the driver gets": affine 29194B (+187), lens 28958B (+187),
balloon 30555B (+187), plane 31531B (+187), escape 56105B (+343),
escape+balloon 62707B (+317), bulb 39569B (+408). Every arm still stays far
under the 82.2KB crash cliff and no variant's strip/no-strip decision moved.

The balloon tint — `uBalloonTint`/`uBalloonTintStrength` declared inside the
arm, the `shell` out-param, and the base-albedo mix — cost every
BALLOON-carrying variant a fixed amount and every other variant nothing,
measured "what the driver gets" against the prior HEAD (d13264a): 3D balloon
30555B -> 30743B (+188), 3D balloon+lens 30371B -> 30559B (+188), 3D
escape+balloon 62707B -> 63913B (+1206), 4D balloon 17086B -> 17274B (+188).
Every non-balloon variant is unchanged: 3D plain 29194B, 3D lens 28958B, 3D
escape 56105B, 3D bulb 39569B, 3D plane 31531B, 4D plain 62804B, 4D plane
18159B.

The +188/+1206 split is the strip threshold, not the change itself. 3D
plain, 3D balloon, 3D balloon+lens and 4D balloon are all STRIPPED
(comments gone), so their resolved source gained only the ~188B of LIVE
TOKENS the change adds; 3D escape, 3D escape+balloon, 3D bulb and 4D plain
stay UNSTRIPPED (comments kept), so 3D escape+balloon — the one
balloon-carrying variant in that group — carries the new code's comments
too, the whole +1206.

That reading is measured, not inferred: 4D balloon's RAW pre-strip source
went 68176B -> 69399B, **+1223B** — the same ~1.2KB of source the
unstripped escape+balloon pairing shows as +1206. The change costs every
balloon-carrying arm the same ~1.2KB of text; the strip is simply
deleting most of it again wherever it engages, leaving the ~188B of live
tokens behind. (`surface-material-4d.ts`'s own pinned raw/stripped figure
above `surface4FragmentFor` carries that pair.)

That leaves 3D escape+balloon as the pairing to watch, per this doc's own
MEASURE-BEFORE-ADDING-THE-NEXT-PARAGRAPH rule: it now sits at 64667B, 869B
under the 65,536B (64KB) `SURFACE_GLSL_STRIP_BYTES` threshold. The margin
is SMALLER than the +1206B line above implies, and the gap is unexplained:
between that measurement and this one the variant grew ~1.3KB that nobody
recorded, and the tracker-id sweep then handed ~570B back. Trust the 869B,
not the arithmetic — which is the rule working, not a footnote to it. Crossing it
is NOT a cliff — the threshold is only where the STRIP engages, and a
stripped source runs a fraction of its raw size (the descent-family variants
measured earlier in this section stripped from ~83-92KB raw down to
~28-31KB, roughly a third) — the Mesa cliff is ~80KB and stripping is what
keeps every variant far below it. And it is a MEASUREMENT pairing only:
balloon is IFS-only, so no shipped session ever compiles this source.

The chain twist cost the escape arm its uniforms (`uEscTwist`/`uEscTwistM`/
`uEscTwistB`), the two orbit bodies' anchor hoist + conditional wrap, and
the per-step bailout's move to `uEscapeRadius` — measured resolved /
emitted: escape finish0 60494B (unstripped, both), escape finish1 62893B
(unstripped), escape+trap 64171B (unstripped), escape+geometry+trap 64218B
(unstripped), escape+finish+trap 66570B resolved / 14959B emitted (NOW
STRIPPED — the benign crossing this doc predicted for every arm
eventually), escape+geometry+finish+trap 66617B / 15585B (stripped). The
trap-free and finish-free rows keep their comments; the finish rows'
commentary now lives in the resolved source only.

A FULL RE-MEASUREMENT of every variant closes out three stale figures in
`surface-material.ts`'s own comments: the fold-lens variant was called
"~79KB" against the ~80KB Mesa cliff, the escape arm "escape ~40KB", the
bulb arm "bulb ~34KB". Per finding (a) below, all three were RESOLVED
sizes read as though the cliff — an EMITTED threshold — applied to them
directly.

RESOLVED is the source after the JS-side variant arms resolve, before the
strip decision — the quantity `SURFACE_GLSL_STRIP_BYTES` (65536 B) is
compared against. EMITTED is what `surfaceFragmentFor` returns, i.e. what
the driver walks — the quantity the Mesa cliff applies to. Measured today
at every variant, both numbers. Three pairings appear here for the first
time — 3D escape+plane, 3D bulb+balloon, 3D bulb+plane — and a fourth,
3D lens+balloon, has had its emitted size recorded before (as
`balloon+lens`, in the balloon-tint paragraph) but never its resolved
one:

| variant               | resolved B | emitted B | stripped |
| --------------------- | ---------- | --------- | -------- |
| 3D base (affine/fold) | 83022      | 29194     | yes      |
| 3D lens               | 86223      | 28958     | yes      |
| 3D escape             | 55845      | 55845     | no       |
| 3D bulb               | 39357      | 39357     | no       |
| 3D balloon            | 91670      | 30881     | yes      |
| 3D plane              | 89255      | 31531     | yes      |
| 3D lens+balloon       | 95281      | 30697     | yes      |
| 3D lens+plane         | 92456      | 31295     | yes      |
| 3D escape+balloon     | 64681      | 64681     | no       |
| 3D escape+plane       | 62078      | 12803     | yes      |
| 3D bulb+balloon       | 48572      | 48572     | no       |
| 3D bulb+plane         | 45590      | 10918     | yes      |
| 4D base               | 62388      | 62388     | no       |
| 4D balloon            | 68865      | 17274     | yes      |
| 4D plane              | 70150      | 18159     | yes      |

The SURFACE_MENGER arm's rows (2026-10-07, the carve family's landing), the
same two questions against the two thresholds:

| variant         | resolved B | emitted B | stripped |
| --------------- | ---------- | --------- | -------- |
| 3D menger       | 39017      | 39017     | no       |
| 3D menger+plane | 46883      | 12512     | yes      |

The carve arm is the smallest alternative in the file — a carve chain: no
maps arrays, no orbit, no estimator branches — with 25 KB of resolved
headroom, and it composes with nothing but the ground plane (the resolver
refuses every other pairing: the arm sits beside escape/bulb in the
alternatives chain, so a second variant on would resolve the menger's text
away or leave the session expecting machinery the arm deleted). menger4 has
no fragment mirror at all (the escape4 verdict); the 4D carve is
compute-only.

This table supersedes the three module comments above and the 64667 B /
869 B escape+balloon figure two paragraphs up: a comment correction inside
the escape and bulb arms' own GLSL template text cost each arm +14 B,
moving escape+balloon's watched margin to 64681 B, 855 B under the
threshold.

Every EMITTED size for a STRIPPED variant came back byte-identical across
that edit — 3D base 29194, lens 28958, balloon 30881, plane 31531,
lens+balloon 30697, lens+plane 31295, escape+plane 12803, bulb+plane
10918 — while only the two unstripped arms moved. The strip deletes
comments, so a comment-only edit cannot reach the driver at all;
`surface-material-4d.ts`'s own module doc states this as ONLY THE RAW SIDE
MOVES ON A COMMENT-ONLY EDIT, and this re-measurement is a second,
independent instance of it.

NO REAL-DRIVER RE-VERIFICATION IS OWED for that edit, and the reason is
checked rather than assumed: dumping every one of the fifteen variants
with comments and indentation removed, before and against after, gives
fifteen byte-identical files. The two unstripped arms hand the compiler
14 more bytes each, all of them comment; the token stream Mesa actually
parses is unchanged everywhere. Three findings follow.

**(a)** The stale figures were RESOLVED sizes read as if the cliff applied
to them. The cliff applies to the EMITTED source — what the driver walks.
The fold-lens variant resolves at 86223 B and reaches the driver at
28958 B; a reader checking "~79KB against an ~80KB cliff" was comparing
the wrong number to the wrong threshold, and would have concluded there
was about 1KB of room where the true emitted headroom is over 50KB. Every
figure in this family has to say which of the two sizes it is.

**(b)** The cliff is structurally out of reach, and the strip rule is why.
A resolved source under 65536 B is emitted whole; one over it is stripped
to roughly a THIRD (measured: 83022 B -> 29194 B, 86223 -> 28958, 95281 ->
30697). Two rows in the table above look like counterexamples and are
not: 3D escape+plane (62078 -> 12803) and 3D bulb+plane (45590 -> 10918)
strip despite resolving well under the threshold, because
`surfaceFragmentFor` strips unconditionally whenever `plane !== 0` — the
plane arm's own rule, sitting beside the size rule in the same return
expression, not a consequence of it. For the size-triggered rows, the
emitted size is capped near the strip threshold, and for an emitted
source to reach the 82.2KB that crashed Mesa the resolved source would
have to pass ~190KB — where the entire unresolved template, every arm's
text live at once, is 139164 B. The largest emitted source of any variant
today is 3D escape+balloon at 64681 B, unstripped precisely because it
sits under the threshold. "Roughly half", which this doc and the module
have both said, understates the strip: it is closer to a third.

**(c)** The gate that should have caught the drift could not fail.
`surface-material.test.ts` carried a test named "keeps every variant's
source under the Mesa compiler cliff this file has crashed into twice",
asserting `surfaceFragmentFor(...).length < 64 * 1024` — an assertion on
the EMITTED length against the STRIP threshold, which the strip rule
guarantees by construction. Worse, at the one moment it mattered it
INVERTED: an arm growing past the threshold turns stripping ON, dropping
the emitted length to a third, so the assertion passed MORE comfortably
exactly when the property it was meant to guard — escape and bulb keeping
their commentary — broke. It is renamed "the strip rule caps what the
driver walks below the threshold, which is what puts the Mesa cliff out
of reach" and kept for what it actually proves, now across all twelve
3D pairings rather than seven; a
redundant copy of the same assertion inside the `SURFACE_ESCAPE
cross-family links` suite is gone rather than left beside it. A second,
new test, "keeps the two shipped forward arms under the strip threshold,
so their commentary survives into a driver log", gates the RESOLVED
length of escape and bulb alone, through a new export,
`surfaceFragmentResolvedFor` (a 4D twin, `surface4FragmentResolvedFor`,
reuses it rather than restating it). Until now, reaching the resolved
length at all required a throwaway copy of the module with `export`
added to its privates — a measurement rule nobody could actually run,
which is how three figures drifted 4.4-14.5KB without a failing test. 3D
escape+balloon, at 64681 B and 855 B under the threshold, is deliberately
NOT gated this way: crossing is benign (stripped it comes down to
~15KB, nowhere near the cliff), and it is a measurement-only pairing —
balloon is IFS-only, escape is forward, so no shipped session compiles
it. A gate 855 B from firing would fail CI for a non-hazard.

THE CONFLATION HAD SPREAD OUTSIDE THESE TWO MODULES, which a sweep for
stale FIGURES would have missed and a sweep for the mistake found:
`src/fractal/background-shape.ts` justified keeping one comment short
because "`surface-material-4d.ts` has only ~2.8 KB of headroom under the
`SURFACE_GLSL_STRIP_BYTES` 64 KB source-size cliff". The headroom is
3,148 B, and the threshold is not a cliff — crossing it costs the 4D plain
arm its commentary in a driver log and nothing else. A file three
directories away was budgeting its prose against a hazard that does not
exist, which is the clearest evidence that "the 64KB cliff" had become the
project's working shorthand for two different numbers.

Two more figures in this doc's own 4D section were off by the same
re-measurement: the balloon and plane arms cost 6,477 B and 7,762 B over
the plain source, not the "~5.4KB and ~7.8KB" recorded — an arm understated
by about a kilobyte, though the ~75KB monolithic-source conclusion it
supports survives (76,627 B measured, and the argument was never close to
its margin).

### The shape-trap arm's sizes

The escape-family shape trap bakes its shape SDF into the program and keeps
the pose, mode, threshold and fade live. Its optional escape-only geometry
arm also keeps an inclusive post-link level band live, shares the hit-info
path's local SDF with color, and min-unions `0.9 * localSdf / (invScale * dr)`
with the ordinary escape estimate. Bulb traps stay color-only. Geometry-off
sources retain the pre-geometry hashes exactly. Measured resolved sizes
against the 65,536 B strip line:

| variant            | resolved B | headroom | result                       |
| ------------------ | ---------- | -------- | ---------------------------- |
| 3D escape          | 60412      | 5124     | unstripped                   |
| 3D escape + finish | 62811      | 2725     | unstripped; pairing to watch |
| 3D escape geometry | 60459      | 5077     | unstripped                   |
| geometry + finish  | 62858      | 2678     | unstripped; pairing to watch |
| 3D bulb            | 43752      | 21784    | unstripped                   |
| 3D escape + plane  | 67900      | —        | strips under the plane rule  |

The 67,900 B plane row crossing is benign: plane-bearing variants always
strip independently of size, so no shipped driver program approaches the
Mesa cliff. The live margin to watch is geometry + finish's 2,678 B; measure
again before extending either forward arm.

The forced `?surfacegl` real-Iris menu check compiled and settled `Fold Chain
Gear` through this arm with zero exhausted rays; Geometry on versus off
changed 23.28% of its 1024×640 pixels (the compute arm measured 23.26%).

### The finish arm's sizes

The per-transform finish arm (`SURFACE_FINISH`, above) is the first
addition measured across EVERY pairing in BOTH states at once — fifteen
variants, arm off and arm on, resolved and emitted, against the
previous table's figures. "Off" is the column every shipped session
compiles until a document authors a finish; "on" is what it compiles
then.

| variant               | off resolved | off emitted | stripped | on resolved | on emitted | stripped | Δ resolved | Δ emitted |
| --------------------- | ------------ | ----------- | -------- | ----------- | ---------- | -------- | ---------- | --------- |
| 3D base (affine/fold) | 83022        | 29194       | yes      | 85055       | 30049      | yes      | +2033      | +855      |
| 3D lens               | 86223        | 28958       | yes      | 88256       | 29813      | yes      | +2033      | +855      |
| 3D escape             | 55845        | 55845       | no       | 57878       | 57878      | no       | +2033      | +2033     |
| 3D bulb               | 39357        | 39357       | no       | 41390       | 41390      | no       | +2033      | +2033     |
| 3D balloon            | 91670        | 30881       | yes      | 93703       | 31736      | yes      | +2033      | +855      |
| 3D plane              | 89255        | 31531       | yes      | 91288       | 32386      | yes      | +2033      | +855      |
| 3D lens+balloon       | 95281        | 30697       | yes      | 97314       | 31552      | yes      | +2033      | +855      |
| 3D lens+plane         | 92456        | 31295       | yes      | 94489       | 32150      | yes      | +2033      | +855      |
| 3D escape+balloon     | 64681        | 64681       | no       | 66714       | 13180      | **yes**  | +2033      | −51501    |
| 3D escape+plane       | 62078        | 12803       | yes      | 64111       | 13658      | yes      | +2033      | +855      |
| 3D bulb+balloon       | 48572        | 48572       | no       | 50605       | 50605      | no       | +2033      | +2033     |
| 3D bulb+plane         | 45590        | 10918       | yes      | 47623       | 11773      | yes      | +2033      | +855      |
| 4D base               | 62765        | 62765       | no       | 63464       | 63464      | no       | +699       | +699      |
| 4D balloon            | 69242        | 17330       | yes      | 69941       | 18113      | yes      | +699       | +783      |
| 4D plane              | 70527        | 18215       | yes      | 71226       | 18998      | yes      | +699       | +783      |

Five things the table says, in the order they matter.

**(1) The 3D "off" column is the previous table to the byte.** All
twelve 3D rows — 83022, 86223, 55845, 39357, 91670, 89255, 95281, 92456,
64681, 62078, 48572, 45590 — are the figures recorded before the arm
existed, resolved AND emitted, which is the JS-side resolution doing
what it is for: with the arm off not one byte of finish text reaches the
resolved source, and a test asserts the omitted argument, the explicit
0, and the pre-finish build are the same string across the sweep.

**(2) The 3D "off" column is NOT what the 4D "off" column is.** The 4D
rows moved without the arm: base 62388 → 62765 B (+377 raw), balloon
68865 → 69242 B resolved and 17274 → 17330 B emitted (+56), plane 70150
→ 70527 B and 18159 → 18215 B (+56). That +56 B of live tokens in every
4D program is the two `vec4 uMapFinishA[MAX_MAPS]` /
`uMapFinishB[MAX_MAPS]` block members, which are declared
UNCONDITIONALLY — the 4D section below carries the layout argument — and
the rest of the +377 is their four-line doc, which the strip deletes
where it engages. The unfinished 4D program's VALUES are untouched
(two dead declarations read by nothing), which is the envTint /
backgroundShapeT growth precedent rather than the byte-identity the 3D
default-block arrays keep; and it is the one place this slice spends
the 4D plain arm's headroom on purpose, 3148 → 2771 B.

**(3) The arm costs every 3D variant the same 2033 B of source and the
same 855 B of live tokens.** The +2033/+855 split is the strip threshold
again, exactly as the balloon tint's +1206/+188 was: `finishShade`'s
body, the two uniform declarations, the fetch, and three comment
paragraphs total 2033 B raw, of which the strip leaves 855 B of tokens
wherever it engages. The unstripped arms — escape, bulb, bulb+balloon —
carry the whole 2033 B, comments included. The delta is identical on
all twelve rows because the arm lives entirely in the shared section
and `main()`, which every variant emits once; nothing about it is
per-variant.

**(4) Exactly ONE pairing flips strip status, and it is the one this
doc said would.** 3D escape+balloon, the "pairing to watch" at 64681 B
with 855 B of headroom, crosses the 65536 B threshold with the arm on —
66714 B resolved — and so reaches the driver STRIPPED at 13180 B, a
fifth of its off size (the −51501 B in the emitted column is that
crossing, not a saving). The crossing is benign in every way the
previous record said it would be: stripped it is nowhere near the
cliff, the token stream is identical, and the only thing lost is its
commentary in a driver log — for a measurement-only pairing no shipped
session compiles (balloon is IFS-only, escape is forward). A test pins
the crossing as the contract (over the threshold, therefore stripped,
therefore under a quarter of the threshold emitted) rather than as the
figure. No other row changes column: every 3D descent variant stripped
before and strips after; escape (7658 B of headroom left), bulb
(24146 B) and bulb+balloon (14931 B) stay unstripped with the arm on;
escape+plane and bulb+plane strip under the plane rule regardless. The 4D
figures in this paragraph are the historical finish landing before patterned
materials existed: the plain arm was 63464 B with 2072 B of headroom. The
finish-only baseline RE-MEASURED at the sphere-inversion arm's landing is
65409 B with **127 B** of headroom (4D plain alone 64296 B, 1240 B). A
1658 B figure stood here until then; it was stale, because later shared
growth had spent the margin without this line being re-measured. The
pattern-on 4D plain arm crosses the strip threshold as recorded below.

**(5) Nothing approaches the emitted cliff.** The largest program any
driver is handed is still 3D escape+balloon with the arm OFF at 64681 B;
with it on the largest is 3D escape at 57878 B, then 3D bulb+balloon at
50605 B. Every stripped variant sits between 10.9 and 32.4 KB. The whole
UNRESOLVED 3D template, every arm's text live at once, grew 139164 →
142130 B, still well under the ~190 KB a resolved source would need for
its stripped third to reach the 82.2 KB that crashed Mesa.

THE PAIRING TO WATCH, updated. With the arm off it is still 3D
escape+balloon at 64681 B, 855 B under — unchanged, because the arm is
off. With the arm on, escape+balloon has already crossed and there is
nothing left to watch there; the current nearest unstripped margin is
**4D plain + finish at 127 B** (65409 B, a shipped pairing; re-measured, the
1658 B once recorded here was stale). The old 2072 B figure was the
pre-pattern finish landing. Patterned 4D plain crosses and
strips, as measured in the next section; this is benign and costs only source
comments in the driver diagnostic.
Crossing there is as benign as every other crossing in this section
(strip, not cliff), but it is the first time a crossing would cost a
SHIPPED 4D session its commentary, where escape+balloon's never cost a
session anything.

### The sphere-inversion arm's sizes

Measured at its landing, resolved against `SURFACE_GLSL_STRIP_BYTES`
(65536 B) and emitted against the ~80 KB cliff:

| variant                     | resolved B | emitted B | stripped | headroom under the strip |
| --------------------------- | ---------- | --------- | -------- | ------------------------ |
| sphere inversion            | 41695      | 41695     | no       | 23841                    |
| sphere inversion + finish   | 44094      | 44094     | no       | 21442                    |
| sphere inversion + lighting | 47562      | 47562     | no       | 17974                    |
| + plane                     | 49561      | 15447     | yes      | (plane rule)             |
| + plane + finish            | 52960      | 17305     | yes      | (plane rule)             |
| + plane + finish + lighting | 60006      | 23903     | yes      | (plane rule)             |

The arm sits within 1.2 KB of the bulb arm (40520 B), as the scoping plan's
section 6 predicted. It keeps its comments in a driver log. Every
pre-existing 3D and 4D variant measured the same byte count before and after,
and the source hash pins held: the arm's text lives only inside
`#if SURFACE_SPHERE_INVERSION` / `#else` / `#endif` directive lines, which the
JS-side resolver never emits. A test gates the property (off: no token of
the arm in any of the twelve legacy pairings at either finish state; on:
under the threshold unstripped, every pairing under the cliff).

### The pattern arm's sizes

The per-transform pattern arm (`SURFACE_PATTERN`) is the
second additively-independent arm measured across every pairing in both
states: the same fifteen variants as the finish table, pattern off and
on, against the previous table's figures. "Off" is byte-identical to
the pre-pattern build — pinned by commit-hash baselines in
`src/app/surface-pattern-baseline.ts`, generated from the pre-pattern
tree (8f5fb4d) — and "on" is what a document authors a pattern from then.

| variant               | off resolved | off emitted | on resolved | on emitted | Δ resolved |
| --------------------- | ------------ | ----------- | ----------- | ---------- | ---------- |
| 3D base (affine/fold) | 83022        | 29194       | 95243       | 38365      | +12221     |
| 3D lens               | 86223        | 28958       | 99062       | 38149      | +12839     |
| 3D escape             | 55845        | 55845       | 68066       | 19637      | +12221     |
| 3D bulb               | 39357        | 39357       | 51578       | 51578      | +12221     |
| 3D balloon            | 91670        | 30881       | 103948      | 40095      | +12278     |
| 3D plane              | 89724        | 31939       | 101945      | 41110      | +12221     |
| 3D lens+balloon       | 95281        | 30697       | 108120      | 39888      | +12839     |
| 3D lens+plane         | 92925        | 31703       | 105764      | 40894      | +12839     |
| 3D escape+balloon     | 64681        | 64681       | 76959       | 21539      | +12278     |
| 3D escape+plane       | 62547        | 13211       | 74768       | 22382      | +12221     |
| 3D bulb+balloon       | 48572        | 48572       | 60850       | 60850      | +12278     |
| 3D bulb+plane         | 46059        | 11326       | 58280       | 20497      | +12221     |
| 4D base               | 62765        | 62765       | 74312       | 25031      | +11547     |
| 4D balloon            | 69242        | 17330       | 80880       | 26560      | +11638     |
| 4D plane              | 70996        | 18623       | 82543       | 27776      | +11547     |

Four things the table says.

**(1) The off column is the pre-pattern tree to the byte.** Every row
matches the hash baselines in `src/app/surface-pattern-baseline.ts` —
generated from the actual pre-.5 tree (8f5fb4d) — resolved AND emitted,
across every 3D pairing × finish and every 4D arm × finish. (The finish
table above this one shows slightly smaller plane rows: those figures
predate the balloon-tint and pattern-calibration scaffolding, and the
baseline hash is what pins the current tree, not this doc's earlier
prose.) The pattern arm lives entirely inside resolver-owned
`#if SURFACE_PATTERN` blocks (body, routing, fold-lens handoff), so with
the flag off not one new token reaches the resolved source — pinned three
ways: the finish-identity tests, token-absence sweeps, and the committed
baselines.

**(2) The arm costs every variant a ~9.6KB shared body plus a routing
splice.** The patternShade body — noise, macro ramps, scale-stable
detail, albedo, decode — is 9598 B of nearly comment-free GLSL emitted
once per file (the "one template, both dimensions" rule), and the
routing (main()'s splice plus the fold-lens handoff and the shared
A/B-gate declarations) adds ~1.5-2.6KB depending on the scene arms (the
balloon cpos branch and the fold-lens handoff are the larger ones).
Because the body has almost no comments, the strip deletes little:
stripped variants grow by ~9-12KB emitted, not the finish arm's 855B.
The 4D rows' resolved deltas are smaller because their source is shorter
to begin with.

**(3) Most pattern-on variants cross the strip threshold; the bulb family
stays under.** The 4D plain arm — the table the previous section called
"where it should measure first" — crosses at 74312 B resolved (from
62765 B), exactly the benign event that section predicted: stripped to
25031 B emitted, and the crossing costs a SHIPPED 4D session its
commentary in a driver log (the first time any crossing did; the pattern
arm has no comments, so only the surrounding arms' prose is lost). 3D
escape (68066 B), 3D balloon (103948 B), and 3D escape+balloon (76959 B)
also cross. The three BULB rows stay under the threshold — 51578 B
(bulb), 60850 B (bulb+balloon) and 58280 B resolved (bulb+plane; it
strips anyway under the plane rule) — so bulb sessions remain the
pattern-on variants that still read as source in a driver log.

**(4) Nothing approaches the emitted cliff.** The largest program any
driver is handed with the pattern on is 3D bulb+balloon at 60850 B
(unstripped), then 3D bulb at 51578 B; every stripped variant sits
between 17.9 and 42.9 KB — far under the 82.2 KB that crashed Mesa. The
whole UNRESOLVED 3D template grew to ~155 KB, still under the ~190 KB a
resolved source would need for its stripped third to reach the crash.

REAL-BROWSER COMPILE + RENDER (`scripts/pattern.verify.mjs`,
640x360): every leg forces the WebGL arm (`?surfacegl`) — the WGSL
compute kernel's pattern math lands with the WGSL twin below, so a
compute leg would render unpatterned by design — and the compared captures assert
engine=webgl. Three routes, each three legs (none, patterned, strength-0
control): lens3 (3D fold-FINAL lens, wood on transform 0)
patterned-vs-none 3.80% central-region structural and strength-0-vs-none
0.000%; ifs4plane (4D IFS + floor, marble on all four transforms — its
transform 0's xw rotation puts map 0's copy outside the visible slice,
so a single-slot pattern never fires there) 1.06% / 0.000%; escape3 (3D
escape-time Mandelbox + floor, strata on the head transform) 9.19% /
0.000%. The strength-0 rows are the strongest form of the identity
claim: the SAME program compiled (pattern gate on), the same
calibration, only the mix coefficient at 0 — pixel-exact against the
pattern-absent document. On headless SwiftShader the lens3/ifs4plane
pairs are compared at stage 1 (the pre-supersampling frame) and escape3
reaches the SETTLED 8-pass latch; on the REAL DRIVER (--mode=x11::0,
Intel Iris Xe / Mesa via ANGLE) all three routes settle: lens3 3.81%,
ifs4plane 1.13%, escape3 9.19%, strength-0 0.000% everywhere.

THE WGSL TWIN renders the SAME documents on the compute path
with the same effect: `scripts/pattern.compute.verify.mjs` (no
`?surfacegl`, engine=compute asserted at capture time) measures lens3
3.81%, ifs4plane 1.13%, escape3 9.19% — byte-for-byte the WebGL rows —
plus the compute-only escape4 Mandelbox Brick at 5.13%, strength-0
0.000% everywhere, on the real driver at the settled 8-pass latch. The
WGSL-side wiring is documented in `surface-gpu-kernels.md`'s pattern
lanes section.

### The optics arm's sizes

The dielectric transport lane (`SURFACE_OPTICS`,
`docs/surface-dielectric-transport.md`'s GLSL-twins section) is the third
additively-independent arm. The shared `surfaceTransportSource` text —
emitted optics body, both boundary backends, the work-list trace — plus
the shade-site branch and the lane pair cost, measured resolved/driver
bytes against the pre-optics tree:

| variant    | off resolved | off emitted | on resolved | on emitted | Δ emitted |
| ---------- | -----------: | ----------: | ----------: | ---------: | --------: |
| 3D affine  |        84185 |       29971 |      104959 |      42185 |    +12214 |
| 3D lens    |        90088 |       31957 |      110862 |      44171 |    +12214 |
| 3D balloon |        93618 |       31919 |      114392 |      44133 |    +12214 |
| 3D plane   |        92051 |       33444 |      113229 |      45924 |    +12480 |
| 3D finish  |        86584 |       31080 |      107358 |      43294 |    +12214 |
| 3D pattern |        96425 |       39216 |      118210 |      51526 |    +12310 |

The pattern row completes the shipped-arm table: optics+pattern composes
on both twins (the 4D pairing resolves at 97832 B, emitted 38476 B,
+12370 — strips on, under the cliff), so no 3D optics pairing exceeds
51.6KB emitted. Every 3D optics program strips (the base sources already sit past the
64KB threshold), and the emitted figures sit far under the 82.2KB Mesa
cliff — 51.5KB (pattern) is the worst measured pairing. Refused pairings: the two
forward arms and the cinematic rig (resolver throws); the fold frontier
(the material gate). The 4D twin's optics lane rides the std140 block's
unconditional trailing member instead of a default-block array — its
~1.9KB raw cost lands in EVERY 4D program and pushed the plain+finish
arm over the strip threshold (the off arm, 64686 B, is now that file's
tightest unstripped margin; the re-recorded hashes and the margin note
live in `surface-material-4d.test.ts`). The closed-solid backend adds no
resolved bytes at absent (it is a resolved arm of the spliced text) and
is compile-verified in both dimensions on the real driver through a
temporary backend force.

The lane's real-browser gates (RX 7900 XTX / radeonsi, settled, the
invalidation sweep's shared fixtures): `scripts/surface-optics-glsl.verify.mjs`
traces the settled `?surfacegl` frame per dimension — live near-black
14.08% (3D tetra) / 0.32% (4D w-slice) against a stripped control ~0,
structural diff 16.5% / 8.0% (max delta 249) — and the invalidation
sweep's `--lane=webgl` runs the invalidation arms (byte-identical
reloads, mid-trace edits, mode exit, restart storm) with that signature
as the lane-live observable. A near-black frame is the estimator
backend's disclosed vacuous state on IFS geometry, not a glass render;
the full rows live in the transport contract's GLSL-twins section.

### The 2026-09-27 refinedCert head restore (a silent-entry regression, found and fixed)

Unifying `refinedCert`'s signature on 2026-09-26 (the per-component descent
balls) deleted the plain head's `#else` arm while gating the head on
`SURFACE_CONDENSATION || SURFACE_SCHEDULE || SURFACE_CHAOS` — a compound the
JS-side resolver evaluates FALSE outside those arms — so every resolved
build that carries the region but not those arms shipped a bare body and a
dangling brace under the driver's `SURFACE_FOLDS=0`: `vec3 sImg = img;`
undeclared at top level, program link failure, and the entry handler's
"Surface tracer failed to compile; returning to explorer" bounce with no
note and no toast. That is EVERY affine GLSL shape — plain, lens, balloon,
plane, escape, bulb, sphere-inversion 3D and ALL of the 4D tracer's arms —
and the shipped GLSL-side gates missed it because their sessions carry one
of the three arms (the head emitted) or replace the descent wholesale in
arms the gates drive through compute only. The break shipped two layers:
the headless body, and the same commit's per-candidate state balls, whose
`stateBoundRadius(eState)` sites read a chaos-guarded declaration — layer
two failed every non-chaos build independently. The fix is the head and
`eState` UNCONDITIONAL in both twins (the state helpers already fall back
to the union ball for a non-state index, so the plain build reads exactly
what it read before the per-component work), the resolver's two compound
keys retired with the guard text, and the pairing unit tests now assert
head-before-body in every descent-carrying arm. Re-measured (Iris Xe
hardware, `scripts/surface-post.verify.mjs`): pre-fix, all three
`SURFACE_FOLDS=0` rows bounce at entry (`shader=false`); post-fix, 4/4 PASS
including `inverse-affine`, `inverse-affine-lens` and `forward-escape`, the
escape arm's settle being that row's first app-gated GLSL run since the
resolvers landed. The bytes: every descent-carrying arm gains ~531 B
resolved (3D escape 57343→57874, bulb 40855→41386); the 4D base arm
65221→65981 — CROSSING the 64KB strip threshold, the documented benign
event the 4D section's watch predicted, so no 4D arm is unstripped any
more and every shipped driver program is the stripped token stream, all
far under the 82.2KB Mesa cliff (4D pattern 27134 B emitted is the worst
4D pairing). The frozen source hashes and the size pins advance in
`surface-pattern-baseline.ts` and the two material test files.

## The probe-width verdict

The three shading taps (normal/shadow/AO) ride the value form, which fold
systems route to `surfaceDEProbe` — a width-1 instantiation of the SAME
fold-descent template (the probe-width verdict on the fragment path: one
text, two names; march/hit acceptance stay width 12).

Measured on Iris (cold cache, `scripts/shade-width-ab.mjs`,
`?surfshadewidth=N` A/B — N=12 disables the probe and reproduces the
pre-change source byte for byte): the probe CUT the fold program's ~25s Mesa
link 17.9x, to ~1.45s. Mesa inlines the width-12 body per call site; with
the probe, only the march still does. This dissolved the link-watchdog
session-death lottery along with it, settled boxfold pairs in 509-987ms
(baseline 695-1296ms) with frames identical within session noise, and
resolved ~2.3x more mandelboxKifs frame per equal window (crease pixels stay
march-bound; compute owns fold AND fold-lens sessions where an adapter
exists).

The fold-lens variant deliberately carries no probe: its taps keep
full-width cores through the public wrapper, and the compute probe-width
verdict never covered lenses (the twin renders no foldFinal systems). A
size-cliff reason this exclusion once carried has RETIRED — the source
resolves at 86223 B and reaches the driver STRIPPED at 28958 B, nowhere
near the ~80KB EMITTED cliff (full re-measurement above, under "Measured
sizes") — so reinstating it needs a fresh measurement of the emitted
source, not the resolved one. The port itself was left UNDONE when the
surface-optimization seam closed by decision: two independent attempts to
trade cheap arithmetic for skipped descent work were both refuted on the
real GPU, and the stakes were lower by then anyway, since
`SURFACE_FOLD_LENS` had become the no-adapter/`?surfacegl` fallback rather
than the lens session's primary tracer.

## Grid sampling and step budgets

The march samples `surface-grid.ts`'s floors (a NEAREST 3D texture) before
paying a descent (the empty-space-skip half of the march-epsilon cutoff
work): a floor above the pixel epsilon (`uAcceptPixelEps`, the tier-pinned
acceptance eps — NOT the buffer-scaled `uPixelEps`) is both a no-hit proof
and a safe stride, damped by the same `uStepScale` as analytic steps.
Gridless marching stays the always-correct fallback.

Skips drain their own whole-ray cap (`SURFACE_GRID_SKIP_CAP`), never the
analytic march budget, and the full-tier budget is 160: charging cheap
conservative skips against 96 march steps starved rays that thread gaps or
graze faces, dissolving far/threaded geometry into view-dependent dropout
speckle — measured and healed in `scripts/erosion-repro.harness.ts`.

### The balloon reads the grid IN THE BOX ONLY

Balloon mode shipped gridless: the stored floors bound the FRACTAL, the
balloon marches the UNION of the fractal and its inverted echo, and the
shell can be nearer to a sample than any fractal-only floor admits. They are
re-enabled under a per-frame validity gate (`surface-grid.ts`'s
`balloonClearsGridBox`, `R^2/rho > |c| + sqrt(3)*halfExtent`, whose module
doc carries the derivation and the six-system measurement), written to
`uGridEnabled` by `setSurfaceGridEnabled` — the texture stays installed, so
a radius sweep costs a uniform write and the grid REQUEST stays a
once-per-session decision.

The march needed one change beside the flag, and it is a consequence of
balloon rays not being sphere-bounded. A balloon ray starts at the CAMERA
and runs to `uBalloonFar` past the balloon centre instead of crossing the
visible sphere, so most of its samples land OUTSIDE the grid cube — where
the sampler's edge clamp hands back a BORDER cell's floor. That floor is
still a valid FRACTAL bound there (the cube is convex and contains the
attractor, so clamping is a projection onto it and cannot increase the
distance to the set), but it bounds nothing about the SHELL, which at every
radius the gate admits lies entirely outside the cube. So the balloon arm
refuses the skip outright when the sample's texture coordinate leaves
`[0,1]^3`, which is exactly the in-box restriction the gate's coverage
measurement modelled: its 18.1-31.1% of a balloon march's steps skipped
(48.7-71.1% of what the same grid buys the plain march over the same rays)
is the rate AFTER it across the four admitted measured systems. Spherefold's
corrected origin-visible cube fails the clearance gate at rest and therefore
never reads its unsafe diagnostic floors. The guard is compiled into the `SURFACE_BALLOON` arm
alone — every other variant's march is confined to the `1.02 *
uVisibleRadius` sphere inscribed in the `1.03` cube and can never meet it,
so their sources stay byte-identical.

## Condensation shape arm

Emitter-enabled IFS documents compile a resolved `SURFACE_CONDENSATION` arm
instead of sending a universal shape library to the driver. One SDF body per
unique authored emitter shape is baked into the program; `uCondShape` selects
it for each symmetry-expanded emitter record. The fixed inverse arrays hold A
maps first, an optional B schedule suffix second, and emitter records last,
while `uMapCount` stays the recursive A count. `uCondMapCount` is therefore A
plus B; `uCondCount`, inclusive `uCondMinDepth`/`uCondMaxDepth`,
`uCondShade` and `uShadeCount` describe the suffix and its material slots.
Feature-off resolution remains byte-identical to the pre-condensation source.

Both fragment tracers fold the shape term at the root and every visited
descendant, including retained, terminal and fold/lens paths. The 3D arm uses
the posed solid SDF; the 4D arm uses
`length(vec2(max(sdShape(local.xyz), 0.0), local.w))`, embedding that solid at
local w=0 rather than extruding it. A nonzero 4D slice thickness is refused.
Hit-info attributes material as described in the next section.

### Condensation material attribution

MATERIAL IS A-ROOTED, THE POINT ENGINE'S CONVENTION. A surface point lying on
a copy `A_i1 ∘ … ∘ A_id (C)` of an emitter wears the slot of its depth-0 A
choice `i1`, which is the last map applied going forward. That is how Points
colors the same point under the `transform` color source, and it is what
[architecture.md](architecture.md) means by "the first A choice supplies the
material". Only the ROOT C0 term, the emitter evaluated before any A choice
(global depth `k` under a schedule, otherwise 0), carries the emitter's own
`uCondShade` slot. Base color, pattern, finish and optics all read that one
`firstChoice`.

Every hit descent (the 3D affine and fold arms, the 4D affine arm, and the
WGSL `affine`/`fold`/`affine4`/`fold4` shade cores) folds every C0 term into
its distance exactly as before. It also tracks the root term's distance and
shade on the side (`rootD`/`rootS` in GLSL, `condRootBest`/`condRootShade` in
WGSL). At depth 0 it assigns the A choice unconditionally, and at the tail it
hands the emitter's shade over only when the root distance is `<=` the
descent's final minimum, so the root surface is the nearest term. Emitter-only
documents have no A choice, so the root always wins and the attribution is
unchanged.

The previous rule was nearest-term-wins: any C0 term that beat the running
minimum wrote the emitter's shade, and the depth-0 map pick ran only where the
child's ball key beat that minimum. That inverted Points on Gearworks. Its
deep gear copies won on their own C0 terms and rendered in the emitter's
orange, and the central root gear sits inside the children's bounding balls,
where the ball key reads negative and beat it, so the central gear rendered in
the maps' blue. The rule costs 159 emitted bytes on the 336-combination tiling
sweep's worst case (lens + plane + finish + pattern + condensation + schedule

- chaos, clipped): 65,153 → 65,312 bytes, leaving 224 bytes under the ceiling.

AN EVICTED IN-BALL SUBTREE MAY ONLY FOLD ITS BALL TERMINAL BEFORE THE BAND
OPENS. The eviction terminal `scale * (radius - R)` is the distance to the
invariant ball enclosing the subtree's enabled descendants — a sound lower
bound, but not a hit signal, because that ball encloses the whole attractor
and any query inside it reads as a hit. A two-cluster xaos document with two
emitters (band `minDepth 1 / maxDepth 24`, ten recursive maps against the
width-4 beam) inflated the analytic ball to `R = 4.226` against a ~2.42
probe-fit enclosure: the CPU oracle returned plain/refined `-0.828` at a
point whose sampled-cloud clearance is `+0.176`, so the whole ball rendered
as one surface. Once the candidate's own level is band-enabled its C0 term
has already been folded at generation, and the terminal is redundant; only
the pre-band levels, which no C0 term can speak for, keep it. The gate is
one shared predicate (`condensationBandOpenAtNextDepth`) mirrored in the CPU
oracles, both fragment tracers and the WGSL cores. It leaves the closed-band
adversary intact (`surface-de.test.ts` "evaluates every child C0 before beam
pruning and covers evicted future bands") and is pinned by the open-band
regression beside it ("never folds an evicted in-ball subtree's enclosing
ball as a hit once the band is open": a gearworks plus remote-contraction
void probe measured `-0.221` before the gate and positive after). The
condensation harness's coverage figures are unchanged (its four-map systems
never evict).

THE CLOSED-BAND GAP THE GATE LEFT IS CLOSED BY THE STAMP EXPANSION, and
what it cannot reach is refused. A band opening at level 2 (`minDepth` 2,
the gate's own disclosure: the same document measured `-0.828` at
`minDepth 2`) still folded the bare terminal at its single pre-band level,
because more than four in-ball candidates sat under one query there. The
expansion (`expandPreBandStamps`, `expandPreBandStampsFold`,
`expandPreBandStamps4`, `expandPreBandStampsFold4`) replaces that terminal
where the band opens EXACTLY one level below the candidate
(`depth + 2 == firstCondensationDepth`): each (sector, map) grandchild
folds its escape certificate when it leaves its ball — refined on the affine
arms, under the walk's own last-level gate, one level deeper — and the C0
term at the band's first enabled level otherwise, the same term the beam's
own children fold at generation. Why it must refine, and what the last level
folds, is in [the kernels' record](surface-gpu-kernels.md). A stamp at the
query through an in-ball chain folds negative, so the adversary keeps its hit
signal, now through the C0 term; the two-cluster fixture moves to `+0.00066` plain / `+0.062` refined at the
void probe, and the evicted-subtree terminal gate's first-level-1
regression is bit-identical.
The expansion is one level deep on purpose: a full tree to the band is
exponential (the band sliders run to 24), so a band opening THREE OR MORE
levels past the schedule prefix keeps bare terminals at its shallower
pre-band levels — measured `-0.131`/`-0.408` at first levels 3/4 on the
fixture — and `condensationDeepBandRefusal` refuses exactly that class
(its first pre-band level evicting past the width-4 beam: recursive maps
times the sector order above 4, or schedule maps above 4) with an
actionable reason; bands opening at 2 are expansion-covered at any map
count, and Gearworks' three recursive maps (which never evict at depth 0)
keep their working first-level-3 band. The residual: bands opening 4+
deep over admitted map counts keep bare terminals at the deeper pre-band
levels, whose folds shrink with the accumulated contraction and are masked
by tight balls. Every arm carries the expansion: the GLSL tracers'
`condensationExpandStamps` (one body, whose fold half compiles under
`SURFACE_FOLDS`) and the four WGSL descent cores' (bench-pinned).

The fold arm got it last. It had been left out to keep the
fold+tiling+condensation program under 65,536 emitted bytes, and the largest of
the 336 tiled combinations the suite sweeps had 224 of them left. Root
visibility, posts and cinematic lighting had already taken shipped programs past
that line, to 73,976, and they link, so the sweep's bound is now 67,000 and the
line is the margin, not a reason. The expansion costs 1,279 bytes on the largest
program: `h3` with every arm on goes from 73,976 to 75,255, and `h3` and `a3`
both linked on the RX 7900 XTX in 5 to 8 s.

THE FOLD ARM WITH EMITTERS HAD NEVER COMPILED WITHOUT A SCHEDULE. The evicted
piece's scale was read under `SURFACE_CONDENSATION` from the commit that added
emitters and declared only under `SURFACE_SCHEDULE`, so the driver refused the
program (`'evScale' : undeclared identifier`). 3D fold scenes prefer WebGPU, so
only the WebGL fallback met it. The evicted tuple is now declared by the arm
that reads it, and `surface-material.test.ts` checks that pairing.

Mesh-bearing trap or condensation bodies call the same catalog-indexed
`shapeMeshSdf` seam. The material lazily creates one cached 64³ R32F
`Data3DTexture`; one `sampler3D` and one eight-`texelFetch` manual trilinear
helper serve every mesh part in the resolved program. This matches the CPU
bake's conservative node interpolation and costs exactly one texture unit.
Analytic-only source remains sampler-free and does not trigger the bake.

The uniform wire is capped at 24 total A-map plus supported B-map plus
symmetry-expanded emitter records and 24 unique shade slots. B does not add a
shade slot. Nearly-flat poses and final-transform emitters are rejected before this
arm. [Emitter-only scenes](emitter-only-surface.md) have zero A records and
retain the active C0 suffix, with a traversal floor that completes B and the
zero-child exit; an unbounded band cannot create future A children.
Escape and bulb use the separate forward-orbit construction and cannot
compile it. Balloon and the surface grid remain admissible because both wrap
or sample the same condensation-aware public estimator.

Source-size verification on the landed generator (resolved / emitted bytes):
3D condensation 92,067 / 35,524; 3D condensation + finish 94,468 / 36,635;
4D condensation 69,529 / 20,970; 4D condensation + finish 71,460 / 22,453.
Every emitted program stays below 65,536 bytes. As a feature-off control,
escape + finish remains 59,134 / 59,134 bytes.

## The 4D tracer

`surface-material-4d.ts` is the 4D twin: it sphere-traces the `w = w0` slice
of the rotor-posed 4D attractor, mirroring `surface-de-4d.ts`'s
`estimateDistance4Refined` line for line — refined certificates plus the
width-4 beam (the 4D spike's measured ghost eliminator, plus the rank-3/4
validity slots).

The slice has THICKNESS: `uSliceHalfW > 0` makes every descent query the
SEGMENT spanning `|w - uW0| <= h` instead of the point `(p, uW0)`, so the
mode renders a SLAB's projected shadow rather than a cross-section. This
mirrors the oracle's `halfExtent` line for line — one `vec4` per
chain/candidate, `segmentRadius` in place of every `length`, and the
visible-ball gate widened to `max(0, |uW0| - h)`. `segment` is a
dynamically-uniform branch, so `h = 0` — the shipped default — costs nothing
beyond the extra live registers and renders today's frame value for value.

Rotor + w-slice are LIVE per-frame view uniforms (`setSurfaceView4`), unlike
flame/solid-4D's frozen snapshot. The slider is normalized rotated-w;
`scene.ts`'s `setSurface4View` converts it to the tracer's world `uW0`
through `wSupport`, so one slider position is one hyperplane across every
mode. The 24-map cap matches 3D's — the per-map arrays ride a std140 uniform
BLOCK (5,376 bytes with its current eight members, still within the guaranteed
16KB; the original four-member core was 2,688 bytes, and the current arrays
would exceed the guaranteed 224 default-block fragment vectors) — and the
kaleidoscope SWEEPS like 3D's, so 24 slots means 24 transforms at any order.
It is the FALLBACK's cap: the compute route's storage maps wire carries 48
(`surface-de-gpu.ts`'s `SURFACE_COMPUTE_MAX_MAPS`, the 24/48 lift — a
25..48-record system is compute-only, and the eligibility gate refuses
this arm's count without compute; the 3D tracer's own
`SURFACE_MAX_MAPS` prices the same split one dimension down).

Since the 4D cut, this tracer is the PLAIN-4D fallback arm (`?surfacegl` /
no adapter / device loss — compute is 1.7x faster there). Since the
shade-sizer width fix it is the fallback for EVERY 4D system and the
preferred arm for none: it briefly held kaleidoscope 4D as its MEASURED
HOME, and lost it on a re-measurement.

That episode is worth keeping, because this arm was right for two different
reasons and then wrong. The compute arm never settled a 6-minute order-6
observation this arm settled in 10.9s (~35x). The 4D kernel-cost
investigation attributed the gap: the estimator's own cost is superlinear in
order for BOTH arms (algorithmic depth growth, CPU-oracle-matched —
`scripts/aff4-order-cpu.harness.ts`), so the residual was the compute arm's
host loop and not kernel codegen; the uniform-maps and
refinedCert-divergence kernel suspects were both refuted with data. The
off-centre-slice investigation made both arms forceable and read 147s here
against 179s there — a 1.2x inside THIS arm's own 147/444/604/637s
run-to-run spread, so the rule then stood on a null result rather than a
win. The shade-sizer width fix found the compute arm's actual cost (a
hit-shade batch width fixed by its own cost model's attribution pivot rather
than by the scene) and the row became 637.5s here against 53.1s there, with
a ~5% spread against this arm's 4x one. Nothing about this tracer regressed;
the other arm stopped wasting 90% of its shade dispatches. The full record
is in `docs/surface-compute-renderer.md`.

### 4D variant arms and the resolution mechanism

THREE VARIANT ARMS exist — the balloon inverted-union and the ground plane,
each lifted from its 3D original and mirroring it term for term, and the
per-transform finish, which is the SAME arm as 3D's rather than a lift
(one `#if SURFACE_FINISH` over one shared shading site, see the variant
arms above) — and the MECHANISM is the one deviation, forced by
measurement: this source was 62,388 B with 3,148 B of headroom under the
64KB strip threshold when the two scene arms landed (62,804 B with the
radial-vignette branch, re-measured after the shared `backgroundShapeT`
splice — 62,711 B before the vignette, 62,251 B before the splice, 61,751 B
before the environment light; 62,765 B with 2,771 B of headroom since the
finish lanes' two unconditional block members), and the arms cost 6,477 B
and 7,762 B over the plain source (measured as resolved-with-arm minus
resolved-without, the "~5.4KB and ~7.8KB" this paragraph carried until
the full re-measurement above — the balloon figure understated its arm by
about a kilobyte), so one monolithic `#if` source would be ~76,600 B and
EVERY 4D session would pay it, in the band where the 3D fold program
takes ~25s to link.

So the arms resolve JS-side, through `surfaceFragmentFor` ITSELF rather
than a second preprocessor (`surface4FragmentFor` is a three-argument
wrapper, `(balloon, plane, finish)`, threading each to the 3D resolver's
own slot), and the `defines` keys are `SURFACE4_*` — `SURFACE4_FINISH`
now the third — while the GLSL directives stay the 3D names — deliberate,
called out at both sites, and renaming them would break resolution.

Measured after the radial-vignette branch: off, 62,804 B (under threshold,
so NOT stripped); balloon 68,176 -> 17,086 B stripped; plane 70,588 ->
18,159 B stripped. The finish arm's own rows — off and on, all three
arms — are in the finish table above.

THE FINISH LANES ARE UNCONDITIONAL BLOCK MEMBERS, where 3D's are
define-gated arrays, and the reason is the std140 contract this file has
always carried: the `SurfaceMaps4` block's MEMBER ORDER is the layout the
`THREE.UniformsGroup` derives its offsets from (three walks the group's
uniform list in order, each typed-array member at a 16-byte boundary with
its own byte length as storage), so a member that came and went with the
define would move every offset on every finish toggle, and a group built
for one layout bound to a program compiled for the other is SILENT offset
corruption — the wrong floats in the wrong lanes, no error. Declaring
`vec4 uMapFinishA[MAX_MAPS]` / `uMapFinishB[MAX_MAPS]` unconditionally,
after `uMapTrap` and before the later inverse-post pair, in the same A-then-B
order in the group, means the layout is one layout in both states; only the
READ is define-gated. The price is
measured, not estimated: 768 B of the 16 KB block (2688 → 3456 B, 24 × 2
× 16), ZERO default-block uniform vectors, +56 B of live tokens in every
4D program (the two declarations; +377 B raw with their doc before the
strip), and the plain arm's headroom 3148 → 2771 B — against the
value-identity of the unfinished program, which is untouched, since
nothing reads the two members until the arm is compiled. The
placeholders are the CLASSIC lanes (`(0.4, 32, 0, 0)` / `(0, 0, 0, 0)`),
written by the same placeholder loop that seeds `colorSigma`'s unit
sigma and for the same reason: a stray read of an unwritten slot
renders the fixed highlight rather than a black one. A test pins the
member list — all eight in order, finish A/B followed by inverse-post M/T —
against the block text, and the group's length at eight.

## The radeonsi page fault (a driver defect, not pursued)

On the RX 7900 XTX (radeonsi, navi31, Mesa 26.0.8, ANGLE on GL) the 4D
tracer page-faults the GPU under motion: the kernel logs a gfxhub fault in
`SQC (data)` (a scalar read, PERMISSION_FAULTS 0x3) from Chrome's winsys
submit thread, resets the gfx ring, and the page loses its WebGL context;
every other GPU client on the desktop takes the reset too. Repro:
`pentatope` or `swirlPentatope` at `?surfacestate&surfacegl`, 960x540,
continuous orbit drags; it faults in 10-25 s. A settled still ran 240 s
clean, and the 3D tracer under the same drags never faulted.

Refuted: the lens and the balloon (plain `pentatope` faults), an
out-of-range uniform index (static audit: every dynamic index is loop- or
clamp-bounded by the 24-map limit), ACO (`AMD_DEBUG=usellvm` faults),
optimized variants (`nooptvariant`), DMA shader upload (`nodmashaders`),
and UBO upload churn (skipping identical `bufferSubData` still faults).
Replacing the 4D estimator with a sphere ran clean; copying the
`SurfaceMaps4` arrays into globals at the top of `main()` lowered the rate
but did not remove it. Fault addresses read as float bit patterns or
null, the same signature others report from non-WebGL Chrome/Electron
workloads on other AMD parts, which points at the driver rather than this
shader. ANGLE-Vulkan (RADV) did not fault but drew an empty canvas.

The owner closed the diagnosis, the mitigation and the upstream report
on 2026-12-08: this project explores fractals and does not chase driver
defects. The gate keeps the case behind `--unsafe-4d-webgl`, and
SwiftShader's 4D case covers that swap path.

## What could not be copied

Three things could not be carried over from the 3D balloon/plane arms
verbatim:

- `balloonInnerDE`'s far-field clamp: it exists for 3D's FORWARD cores,
  whose zero-iteration far value is not a distance to anything. This
  tracer's core has a value-exact sphere floor that already is the
  bound — the arm records that a future 4D forward core still owes this
  clamp.
- `shadeGroundPlane`'s normalizer: it uses the FULL 4D radius, not
  `sliceVisR`, because `sliceVisR` collapses at the slab edges and would
  make the floor breathe as the slider scrubs.
- The post-march miss's sphere-exit/exhaustion split, which had to be
  ADDED rather than copied: 3D splits it because it has a floor to
  classify into, and EXHAUSTED never planes.

## Retained focus depth and shared presentation

Both fragment tracers write the background sidecar's alpha on every terminal
path. `uFocusPlane.xyz` is normalized camera-forward and `.w` is the projected
depth of the active enclosing-ball centre. Covered fractal/balloon hits use the
actual winning hit position; the analytic floor uses its plane intersection;
miss, exhausted, and target-prefill paths use the far sentinel. The signed CoC
is normalized by `uVisibleRadius`, so the focal region follows the active
Surface framing scale instead of a screen-size or world-unit constant.

The shared blit owns the optional nine-tap depth-aware gather. It is runtime
gated and enabled only for the final canvas hop; target-to-target preview and
supersample copies stay raw. Each neighbor is background-recomposited at its
own UV before filtering, and covered near depth rejects farther samples. The
off branch is the former literal copy/compositor, so default-off documents do
not change pixels or shader variants.

## The coverage-alpha leak

The tracers' output alpha is the COVERAGE flag — 1 where the frame drew
something (hit, lit ground plane), 0 where it shows only its backdrop —
counted by scene.ts's settle fold so the WebGL arm can answer the
blank-frame question the WebGPU arm answers from its per-ray status tally.
It shipped on the claim that the channel was invisible ("blitted with
NoBlending into a canvas created alpha:false").

THAT CLAIM WAS WRONG, and the failure it caused was the two 4D arms drawing
measurably different frames: three r163+ creates the canvas WebGL context
with `alpha: true` UNCONDITIONALLY — the `WebGLRenderer` constructor's
`alpha` param only picks the default CLEAR alpha (verified in three r185's
source, `WebGLRenderer.js`'s `contextAttributes`). With `premultipliedAlpha:
true` (the default), the compositor treats canvas RGB as premultiplied, so a
coverage-0 pixel with nonzero RGB composites as `canvas_rgb + page_bg · (1 −
0)` — the page's own background ADDED to the pane. The app's page background
is `--bg: #0f1018` = (15, 16, 24).

MEASURED, on the settled PNGs of `scripts/surface-4d.verify.mjs`'s two IoU
scenes (real Iris, 1024x640, identity rotor, centred slice — the frames
behind the gate's IoU 0.240/0.354 FAIL): the `?surfacegl` arm's miss pixels
read exactly `DARK backdrop + (15, 16, 24)` — the delta was (15, 16, 24) on
98.3-98.9% of 146,414 clean background samples per channel on plain4 (the
stragglers one count lower, quantization), the same on kaleido4,
height-independent to ±0.02 — while HIT pixels matched the compute arm byte
for byte and the compute arm's backdrop matched `resolveBackground`'s DARK
pair exactly (its DataTexture carries alpha 255 everywhere, so its pane
never composited). The `#vignette` DOM overlay darkens both arms' pane edges
multiplicatively and cancels in the comparison. The two candidates the
original report's own WHERE-TO-START named are hereby REFUTED as the driver:
the strip pump's linear-light supersample averaging and
`buildSurfaceComputeBackground`'s Math.round quantization each bound at
~1/255 on a constant backdrop, two orders under the measured offset.

The leak began at the coverage flag itself (e502afe, the `1.0 -> 0.0`
miss-alpha flip) — the 4D cut's IoU 0.996 predates it — and reached every
WebGL surface present since: live previews, settles, and the Save-PNG
capture path, whose present-then-`toBlob` snapshot read the same alpha-0
canvas (an exported miss pixel carried alpha 0 into the PNG). The 3D
fallback arms (escape, bulb, fold-lens under `?surfacegl`/no-adapter) leaked
the same way; it was FOUND on the 4D gate only because that is the one gate
that compares the two engines' frames.

THE FIX IS AT THE PRESENT BOUNDARY, one line: `BLIT_FRAGMENT` copies RGB
verbatim and FORCES ALPHA TO 1. The blit is every surface present's last hop
— settle target, preview target, the compute frame's DataTexture, and the
capture path's present-then-toBlob — so the coverage flag stays a private
channel of the trace targets, which is where the coverage flag's two
readbacks (`foldSurfaceSample`, `measureSurfaceCoverage`) read it; no reader
consumes alpha from a blit DESTINATION (the one target-to-target blit, the
preview -> settle seed, is fully overwritten by strips before any
pass-completion readback). The WGSL kernels already write alpha 1.0 on every
path, so the fix also makes the two engines' presented alpha identical.
RE-MEASURED at the fix, same gate, same protocol (real Iris, dev server,
both scenes): plain4 IoU 0.240 -> 1.000 (compute 52,506 object px, surfacegl
52,505, intersection 52,505) and kaleido4 0.354 -> 0.990 (90,070 / 90,173 /
89,674), both arms settled, liveness passed, no page errors, VERDICT: PASS —
and a direct pixel diff of the two plain4 settles reads delta (0, 0, 0) on
100% of the same 146,414 clean background samples that measured (15, 16, 24)
before. The gate's own

> = 0.5 bar was deliberately left FAILING through the investigation and
> needed no adjustment.
