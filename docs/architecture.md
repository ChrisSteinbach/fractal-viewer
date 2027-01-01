# Architecture

Fractal Explorer renders an **Iterated Function System (IFS)** with the _chaos game_
and draws the result as a Three.js point cloud. Its parts are folders of `src/`:
the shared maths, the five renderers and the app around them ([The parts](#the-parts)).

## The chaos game

An IFS is a small set of contractive affine maps `f₁, … , fₙ`. Its **attractor**
is the unique set `A` satisfying `A = ⋃ᵢ fᵢ(A)`. The chaos game approximates `A`
cheaply:

1. Start from an arbitrary point `p`.
2. Pick a map `fᵢ` at random and set `p ← fᵢ(p)`.
3. Plot `p` and repeat.

After a short **warm-up** (the first 100 iterations are discarded so the orbit
settles onto the attractor), every subsequent point lands on — or vanishingly
close to — `A`. With four corner-contraction maps you get a Sierpinski
tetrahedron; with the 20 edge maps of a subdivided cube you get a Menger sponge.

`runChaosGame(transforms, numPoints, rng, finalTransform?)` in
`src/chaos/chaos-game.ts` implements exactly this. It:

- composes each transform once into an `Affine` (see below),
- iterates, writing interleaved `xyz` into a `Float32Array`,
- records which transform produced each point (`Uint8Array`, hence the 256-map
  cap, `MAX_TRANSFORMS`),
- **reseeds** the point to a fresh random spot if a coordinate escapes past ±50
  (guards against non-contractive user edits diverging to infinity),
- tracks the cloud's bounding box and radial extent for normalized coloring.

The RNG is injected, so passing a seeded `mulberry32` (from `rng.ts`) makes a run
fully reproducible — which is what the tests rely on.

Space-tiled Points use separate `runChaosGameTiledPoints` and
`runChaosGame4TiledPoints` recorders; the ordinary functions above remain the
literal untiled branch. The tiled recorders run the same orbit, schedule and
final lens, then test the plotted source against canonical chamber/clip or
lattice membership. Accepted sources emit bounded images which never feed
back into the orbit. Each image copies its source transform and canonical
coordinates for color, while 4D images retain raw `xyzw` until the live rotor,
projection and soft slice. The authored point count is an output cap, not a
promise: work stops after `8N` source attempts (and `8N` lattice proposals),
and the worker reports `complete`, `underfilled`, or `empty` rather than
substituting an untiled cloud. Selection has its own deterministic cursor and
consumes no chaos RNG, so source-attempt numbering continues to drive xaos
re-fusing and per-iteration RNG exactly as in the untiled recorder.

## Affine transforms

Each `Transform` is a position, an Euler rotation (radians, **XYZ order**), and a
per-axis scale — the same representation Three.js uses for an `Object3D` —
plus an optional shear (`xy`/`xz`/`yz`, a unit upper-triangular term with no
`Object3D` equivalent) that reaches the rest of the affine group. `composeAffine`
turns it into `M = T · R · S · U(shear)` (shear absent or all-zero collapses
`U` to the identity, so an unsheared `Transform` composes exactly as before),
stored as a row-major 3×3 linear part plus a translation, and `applyAffine`
computes `M · p`:

```
applyAffine(t, p) = position + R · (scale ⊙ p)   // shear = 0; see composeAffine for the general case
```

`rotationMatrixXYZ` reproduces `THREE.Matrix4.makeRotationFromEuler` for
`order = "XYZ"` element-for-element, so the math here matches what the guide boxes
do on the GPU and the fractal looks identical to the original standalone version.
`affine.test.ts` pins this down with identity, single-axis 90° rotations, scale,
translation, and a composed case against hand-computed values.

## Nonlinear variations

Strict affine maps only ever produce self-similar, straight-edged attractors.
**Variations** are nonlinear functions applied to a transform's point _after_
its affine part, warping space into flowing, organic, "impossible" shapes.
`variations.ts` holds one hundred and four as pure `(x, y, z, rng) → [x, y, z]` functions: a
dozen classics borrowed from Draves & Reckase's _fractal flame_ algorithm
(`spherical`, `swirl`, `bubble`, `julia`, …), the parametric julia family and
curl — flam3's own `julian`/`juliascope`/`curl` with their per-variation
parameters (`julian_power`, `curl_c1`, …) as optional fields on `Variation`,
absent meaning flam3's own defaults through `resolveJuliaParams`/
`resolveCurlParams`, the fold lengths' exact treatment — five more measured
flam3 maps (`bipolar`, `diamond`, `ex`, `pdj`, `rings`; bipolar and PDJ carry
their native parameters, while rings reads the transform's live pre-affine x
translation), flam3 batch 1's six (`fisheye`, `waves`, `gaussian_blur`,
`rectangles`, `blur`, `cylinder`; rectangles carries its cell size, waves
reads the live pre-affine's y column and translations, and the two blurs
draw from the RNG), flam3 batch 2's six (`hyperbolic`, `rings2`, `eyefish`,
`radial_blur`, `perspective`, `exponential`; rings2, radial_blur and
perspective carry flam3's raw parameters and their resolvers run flam3's
precalcs, and radial_blur draws from the RNG and reads its own weight),
flam3 batch 3's six (`noise`, `super_shape`, `fan`, `power`, `bent`,
`cross`; super_shape carries six raw parameters whose resolver runs flam3's
precalc and rnd clamp, fan reads the live pre-affine's translations, and
noise and super_shape draw from the RNG), flam3 batch 5's seven (`cosine`,
`popcorn`, `parabola`, `waves2`, `disc2`, `secant2`, `arch`; parabola,
waves2 and disc2 carry raw parameters and disc2's resolver runs flam3's
precalc, popcorn reads the live pre-affine's translations, parabola and arch
draw from the RNG, and secant2 and arch read their own weight), flam3 batch 4's
six (`flower`, `blob`, `pre_blur`, `ngon`, `fan2`, `pie`; each but pre_blur
carries flam3's raw parameters, flower and pie draw from the RNG, and
pre_blur is not summed at all — the composers lift it out as a jitter of
the affine output that every other variation then reads), flam3 batch 6's
eight (`rays`, `tangent`, `blade`, `conic`, `split`, `twintrian`, `bent2`,
`wedge_sph`; conic, split, bent2 and wedge_sph carry raw parameters, rays,
blade, conic and twintrian draw from the RNG, and rays, blade and twintrian
read their own weight), flam3 batch 7's fourteen complex functions (`exp`,
`log`, `sin`, `cos`, `tan`, `sec`, `csc`, `cot`, `sinh`, `cosh`, `tanh`,
`sech`, `csch`, `coth`; parameterless and draw-free, `x + iy` through the
named function, `coth` with flam3's sign quirk), flam3 batch 8's nine
parameterless geometric warps (`square`, `boarders`, `butterfly`, `edisc`,
`elliptic`, `foci`, `loonie`, `polar2`, `scry`; square and boarders draw from
the RNG, loonie and scry read their own weight), flam3 batch 9's seven
light-parameter warps (`cell`, `escher`, `modulus`, `splits`, `stripes`,
`whorl`, `flux`; each carries flam3's raw parameters, whorl and flux read
their own weight), flam3 batch 10's ten heavy-parameter warps (`cpow`,
`curve`, `lazysusan`, `oscilloscope`, `popcorn2`, `separation`, `wedge`,
`wedge_julia`, `auger`, `mobius`; three to eight raw parameters each, cpow
and wedge_julia draw from the RNG, lazysusan reads its own weight) —
which completes flam3 3.1.1's ninety-nine — the two escape-time power maps (`qsquare` and `bulb`), plus the
Mandelbox fold family covered below.

A transform carries an optional `variations: { type, weight }[]`. Its post-affine
point is the **weighted blend** `Σ weight · V(type)` — flame semantics, so the
weights are free strengths, not a normalized mix. `composeVariations` compiles a
list into one blend function, returning `null` when there is nothing to apply
(no list, or every weight zero). That `null` is the fast path: every existing
preset has no variations, so `runChaosGame` takes the identical affine-only code
path and consumes the RNG exactly as before — old scenes render byte-for-byte
unchanged.

The classic variations are planar; each is generalized to 3-D consistently
(radial warps use the full `x²+y²+z²`, angular warps act in the xy-plane and
carry `z`). Nonlinear maps can diverge or hit a singularity, so every function is
kept total with a small `EPS` floor on its divisors, and the chaos game's escape
check also reseeds on any **non-finite** coordinate — one bad landing can never
poison the rest of the orbit with `NaN`. `variations.test.ts` covers the math and
the totality guarantee; `chaos-game.test.ts` covers finiteness, seed-determinism
(including the stochastic `julia`), and that a variation actually moves points.

A third family, the **Mandelbox folds** (`boxfold`/`spherefold`/`mandelbox`),
is natively 3-D rather than a lift of a planar formula: `boxfold`
reflects each axis back off the `|t| = wall` planes
(`2·clamp(t, −wall, wall) − t`, continuous at the fold), `spherefold` is the
classic Mandelbox ball fold — scaling by `fR²/clamp(r², mR², fR²)`, the clamp
floor doing double duty as the totality guard — and `mandelbox` composes the
two as `sphereFold(boxFold(p))`, its own variation because blending is a
weighted **sum**: no combination of `boxfold` and `spherefold` weights can
express a composition. The variation's `weight` plays the classic Mandelbox
scale `s` (`s·sphereFold(boxFold(p))`; weight 2 reproduces the canonical step).

Those three lengths — the ball's minimum and fixed radii `mR`/`fR`, and the
box wall — are **per-variation fields**, and an ABSENT field means the classic
0.5 / 1 / 1 byte-identically: `variation-folds.ts`'s `resolveFoldRadii`
is the one place that rule lives, and `foldVariationFn` hands back the shared
classic entry at the defaults, so a document predating the fields runs the
same function object it always ran. There is no fourth SIZE field on purpose.
Only two DIMENSIONLESS RATIOS of the three lengths can be new shape — a
uniform rescale of all three is equivariant through both folds, so it is
already exactly what the transform's own affine part does — and a ratio
sweep measured both, finding `fR/wall` the stronger of the two (the other
being the ball's own `fR/mR`, whose square is the magnification the
eligibility gates read) and the one-shot final-transform lens the most sensitive of the three
roles a fold can play.

The `radiolarian` and `swirl` presets showcase the feature (`mandelbox` showcases
the fold family); the transform editor's **Variations** group adds/removes/weights
them live, and nests each fold's own lengths under its weight row — only the ones
that fold actually reads, since a box fold has no sphere and a sphere fold has no
wall. A map whose variation list is exactly one fold-family entry is also the
one nonlinear case the surface distance estimator can descend — see **The surface
distance estimator** below.

One variation renders a wholly different fractal on its own, unblended: `julia`
on a single transform translated by `−c` performs exact Inverse Iteration for the
classic 2-D Julia set of `z² + c` — a fractal with no self-similar
IFS structure of its own, found "for free" in the existing variation vocabulary
rather than designed in. The `julia`/`juliaDust` presets showcase it, one a
genuinely connected curve (Douady's rabbit) and one an unambiguous Cantor
dust; see `docs/julia-sets.md` for the recipe, why two presets, and the
harmonic-measure coverage bias IIM inherits.

## Scheduled hybrid post-word

A scene may carry a `HybridSchedule` beside its transform list: a second,
affine-only system B and a finite word length `k` in 1..5. The ordinary chaos
game still evolves system A and leaves that orbit state untouched; only when a
point is about to be plotted does it draw `k` B maps, apply them in draw order,
and then apply the final-transform lens. The visible set before that lens is
therefore the finite union `B^k(A)` — a sponge made of whole ferns, rather than
one combined transform list in which sponge maps also recurse down every fern
branch. Symmetry belongs to A and has already made its copy before B arranges
it; B never inherits A's symmetry.

`chaos-game.ts` owns B's selection semantics through `prepareSchedule`. Unit
weights take the one-draw uniform fast path. A genuinely weighted table gives
support only to positive-width cumulative intervals, so zero-probability maps
do not add geometry; if the total is zero or otherwise disables the weighted
table, the established all-zero fallback is uniform and every B map is again
in support. `prepareSchedule4` lifts the same stripped 3D affines through
`toTransform4`; B deliberately has no variations, `w` block, chaos row, finish
or color attribution. An absent block, an empty B, or depth 0 is the exact
classic path: no extra RNG draws, slots, source variants or buffers.

The block is scene-level state (`AppState.schedule`) because it changes every
render consumer together. A selected preset, saved scene or current-system
snapshot is stripped to the affine fields; `persist.ts` writes the block to
scene files and shared links and decodes it with quiet whole-block fallback;
the cloud worker, both Flame backends, both voxel accumulators and the Surface
builders all receive that same document value. A preset installs its schedule
through `PRESET_SCHEDULES`, and every preset without one clears the old block
instead of accidentally composing the incoming artwork with stale B state.

Schedule and Xaos edits use the transform editor's settled scene-composition
planner rather than inventing live worker commands those render sessions do not
support. Input updates the document, Surface eligibility, and (when Auto-update
is on) the Points request. At settlement, flat Balloon-off Flame/Solid sessions
restart once with their active seed; 4D and Balloon sessions stage the change
until fresh Points-derived support exists; Surface re-enters with its camera
preserved or follows the analyzer refusal back to Points. The snapshot attached
to each landed cloud includes the schedule, so a later appearance-only edit
cannot mistake stale 4D/Balloon support for current support.

The UI exposes three operations that share preset/saved-scene source names but
not semantics. A preset replaces A; Workflow's isolated-block action preserves
A, copies and seats B, then creates Xaos rows; Hybrid System B stores a stripped
affine-only snapshot for the finite post-word. All three apply on selection.
The two source pickers keep independent DOM state and share preset labels
and saved-scene option construction.

The Xaos editor illustrates where the boundaries matter. `XaosPanel` owns
the elements and drafts. `createXaosEditor` validates an action before asking
for a checkpoint, holds incoming mesh pins and checks the document again
after an asynchronous read. The reducers own row semantics. The shared
edit path owns the undo burst, regeneration and renderer decision. A matrix
cell is discrete. A leak drag changes the document on input and settles on
release, when it is safe to rebuild the row. A block addition is a replacement
with a new fit. Carrying the whole preflight state across the return to Points
would revive the previous mode after its worker stopped, so the editor
publishes only the prepared transforms into the live state.

The shipped **Sponge of Ferns** composes a spread Menger B at depth 2 over
Barnsley's A. Barnsley's exact stem has a singular zero x column, which a
Surface inverse cannot represent, so only this showcase's private A factory
widens that scale to `1e-3`; the standalone Barnsley preset stays canonical.
The result is still roughly 160:1 anisotropic and honestly enters Surface as a
degraded system at the conservative step-scale floor.

## Final transform

A **final transform** (the fractal-flame _final xform_) is one more affine +
variation map — a `Transform` like any other — applied to every point _as it is
plotted_, never fed back into the orbit. It acts as a lens over the whole cloud:
the same `spherical` inversion that turns a triangular gasket into interlocking
bubbles can bend an entire attractor at once.

`runChaosGame` takes it as an optional fourth argument, composed once into its own
`Affine` + variation blend. In the recording loop it maps the orbit point to the
_plotted_ point while the orbit state `x/y/z` is left untouched — so the lens
changes only what is drawn (and the bounding box tracked over it), not the
iteration. Omitted (or `null`), the loop takes the exact same path and consumes
the RNG identically, so lens-free scenes stay byte-for-byte unchanged. Because a
nonlinear lens can still diverge, a non-finite result falls back to the un-bent
point rather than writing `NaN`/`Inf` into the buffer.

Being a global effect, the lens lives in `AppState.finalTransform` (not the
transform array) and persists across preset loads like `colorMode` /
`renderStyle`. The panel's **Final-transform lens** toggle enables a default (identity,
no-op) lens and reveals it as a `"final"` row in the edit list; selecting it opens
the ordinary transform editor, minus the selection **Weight** (meaningless for a
map applied to every point). `chaos-game.test.ts` pins the plot-time-only
semantics — a pure-affine lens leaves the transform indices identical and each
plotted point is the orbit point run through it — plus finiteness at a singularity
and seed-determinism with a stochastic lens.

## Color modes

`buildColors(result, transforms, mode)` in `color.ts` produces a parallel
`Float32Array` of per-point RGB. The five modes:

| Mode        | Mapping                                             |
| ----------- | --------------------------------------------------- |
| `transform` | one hue per map (evenly spaced)                     |
| `height`    | y normalized → blue → green → red                   |
| `radius`    | distance from origin → warm (inner) to cool (outer) |
| `position`  | normalized xyz → rgb (axis colors pickable)         |
| `uniform`   | constant cyan `(0.4, 0.8, 1.0)`                     |

`hslToRgb` matches `THREE.Color.setHSL`'s algorithm. The renderer runs with
**color management disabled** (`THREE.ColorManagement.enabled = false` in
`scene.ts`), so these authored sRGB values are sent to the GPU verbatim instead of
being round-tripped through linear space — a predictable, testable pipeline.

The `height`/`radius`/`position` modes additionally take a **color contrast**
exponent (`colorModeUsesGamma`): each mode's normalized coordinate `t`
is reshaped to `t ** colorGamma` before mapping to a color (1 = linear, today's
mapping; below 1 spreads out the low end of the range, above 1 the high end).
The solid render's voxel LUT (`buildColorModeLUT` in `voxel.ts`) is built with
the exact same gamma, so a converged solid's colors and the live explorer's
point colors can never drift apart.

The `height`/`radius` ramps' colors themselves are also swappable
(`colorModeUsesRampPalette`): a scene-level **ramp palette** selection
(`AppState.rampPaletteId` — a `palette.ts` preset, the user's custom gradient,
or the default `"legacy"` built-in ramps) makes both ramps sample the chosen
gradient at the same gamma-mapped coordinate instead of the built-in HSL
formulas. One definition again: `writePaletteRampColor` in `color.ts` is
shared by `buildColors`' branches and `buildColorModeLUT`, so the explorer's
points, the solid render's colorMode-driven voxels, and the panel legend all
recolor together. The 4D projection's "By Height" and "By 4D Radius" modes
follow the same selection and shared contrast exponent.

The `position` mode is not a 1-D ramp (a 256×3 LUT indexes one coordinate;
position has three), so instead of the ramp palette it takes three
user-pickable **axis colors** (`AppState.positionAxisColors`): each
channel becomes `min(1, 0.2 + 0.8 · (tx·A + ty·B + tz·C))` over the
gamma-mapped normalized coordinates — a dark-gray base plus the
coordinate-weighted blend, so no corner of the bounds fades to black. The
default (field absent) is the legacy identity `A,B,C = red, green, blue`,
which reduces the blend to the original `t·0.8 + 0.2` per channel exactly.
Axis colors that share channels can clip toward their sum near the far corner
of the bounds — deliberate: a directional normalization was rejected because
it collapses the diagonal brightness dimension. One
definition again: `writePositionColor` in `color.ts` is shared by
`buildColors`' position branch and the solid render's `accumulateVoxels`, and
the panel legend shows the live axis colors as X/Y/Z swatches.

## Data flow

```
                 ┌──────────────── src/chaos, src/look ───────────────┐
 presets-*  ──▶ transforms ──▶ runChaosGame ──▶ result ──▶ buildColors ──▶ colors
                 └───────────────────┬───────────────────────┬─────────┘
                                     │ positions             │ colors
                                     ▼                        ▼
 main.ts  ──────────────────▶  scene.setPoints(positions, colors)  ──▶  WebGL
   ▲   │                              ▲
   │   │ state (reducers)             │ applyCamera(orbit) each frame
   │   ▼                              │
  ui.ts ◀── handlers ──┐         interactions.ts ──▶ orbit / guide-box edits
   (panel + list)      └───────────── user input ──────────────┘
```

The boxed segment above — `runChaosGame` through
`buildColors` — executes inside `cloud-worker.ts` (`cloud-worker-core.ts`'s
`generateCloud`), reached by `cloud-generator.ts` posting a request from the
main thread, not inline where this diagram might suggest. The worker
transfers `positions`/`colors` (and, on the 4D path, `w`) back as zero-copy
buffers; it's `main.ts`'s arrival handler, `applyCloudResult`, that actually
calls `scene.setPoints`, not `regenerate()` itself. The one exception is the
very first generation at boot, which runs `generateCloud` synchronously
(`generateSync`) so first paint isn't a worker round-trip behind. See "Render
workers & cross-origin isolation" below for the cloud worker's transport and
fallback design.

`main.ts` holds the single `AppState`, mutates it only through the pure reducers
in `state-*.ts`, and after each change calls the relevant refreshers
(`regenerate` → re-run the chaos game; `guides.refresh` → draw the boxes and
lines around the cloud; `refreshUi` → update labels and the transform list). The
animation loop applies the orbit camera, retightens the fog, and renders.

## The 4D extension

Every `Transform` can carry an optional `w?: WExtension` block (`shape/types.ts`):
a `w` position, an independent `w` scale, and the three rotation/shear planes that
mix `w` into the other three coordinates (`xw`, `yw`, `zw`). A block that's absent,
or present with every field absent or exactly `0`, means the map lives flat in the
`w = 0` slice — the same absent-means-identity convention `weight`/`shear`/
`variations` already use. `w.scale` defaults to DERIVED rather than `1`: left
unset, it's recomputed at lift time as the map's mean spatial contraction
`(|sx|+|sy|+|sz|)/3`, so it keeps tracking later scale edits instead of freezing a
value that was only ever true once. `affine4.ts`'s `isFlatTransform`/`systemIsFlat`
turn this into a predicate over a whole system, and `state-view.ts`'s `systemIsNonFlat`
extends it to the final transform (per its own enabled semantics) — together this
is the entire definition of "4D": a property DERIVED from `state.transforms` /
`state.finalTransform`, not a stored mode.

`toTransform4` lifts a `Transform` into a `Transform4` — 4 position + 4 scale + up
to 6 rotation planes + 6 shear planes + variations + weight, the full
20-dimensional affine group of ℝ⁴ one dimension up from `Transform`'s 12 — by
starting from `embedTransform3`'s `w = 0` embedding (built across the earlier
4D-embedding spikes, untouched by the unification) and splicing in whatever `w`
overrides the transform carries. The embed rewrites `composeAffine`'s Euler-XYZ
rotation as three of `Transform4`'s six plane angles (`{ yz: rx, xz: −ry, xy: rz }`
— the sign flip on `xz` corrects for `RY`'s opposite handedness from the `R_xz`
plane convention), agreeing with `rotationMatrixXYZ` to within floating-point
rounding (tests pin it at 1e-12) while keeping the embedding's `w` row/column
exactly `[0,0,0,1]`, and carries shear/variations across unchanged — so a lifted
3D system's `w = 0` slice renders as its source 3D fractal. The splice itself is
sparse: a transform with no `w` block returns exactly `embedTransform3(t)`, same
shape, same absent fields, which is what lets `w.scale` keep meaning "derived"
until a user or a preset actually sets it.

`chaos-game-4d.ts`'s `runChaosGame4` is the 4D sibling of `runChaosGame`: the same
warm-up/escape/reseed/bounds shape extended to four coordinates, the same
per-transform nonlinear-variation blend, and the same optional plot-time
final-transform lens as the 3D path. Its own header explains why it's a
hand-unrolled DUPLICATE rather than an n-generic abstraction over the 3D path —
the hot loop rewards branch-predictable, register-friendly, unrolled coordinates
over a dimension-generic one — sharing only the genuinely-common constants
(`WARMUP_ITERATIONS`, `ESCAPE_LIMIT`, `MAX_TRANSFORMS`). `variations4.ts` lifts the
same one hundred and four variation functions `variations.ts` documents, by the identical
convention one dimension up (angular warps carry `z` AND `w` through unchanged —
all eighty-seven exact-flam3 warps added in the twelve fidelity batches are xy-plane
warps and lift exactly that way; radial warps and `swirl` use the full 4D radius
`x²+y²+z²+w²`; the fold family
treats `w` exactly like a spatial axis, so `boxfold` reflects all four axes and
`spherefold`/`mandelbox` invert through the full 4D radius), with an anchor
property stronger than the rotation embed's: at `w = 0` every lifted function
reproduces its 3D counterpart bit-for-bit (not just to rounding), so an embedded
3D system's `w = 0` slice warps exactly like the native 3D path.

`points-generation.ts` requests each sample. `cloud-request.ts` computes
the sample's dimension, including Depth lift. `points-cloud.ts` keeps
the displayed dimension, support, colors and framing bounds tied to the
landed request while the next runs. Loading another document retires
the old requests before the next morph can post. A flat request takes the untouched `runChaosGame` path inside the
worker (or on the main thread, in the boot/fallback cases), byte-identical to
before this feature existed; a non-flat one lifts every
transform (and the enabled final transform, if any) through `toTransform4` —
now done worker-side, inside `cloud-worker-core.ts`'s `generateCloud` — and
runs `runChaosGame4` instead, uploaded with `scene.setPoints4` rather than
`scene.setPoints` once the result arrives.

`viewIs4D` — the cached flatness flag the hot paths (the animation loop, the
interaction callbacks, guide-box suppression) read instead of re-deriving
`systemIsNonFlat` every frame or pointer move — is now written by the arrival
handler, `applyCloudResult`, rather than by `regenerate()` itself, so it always
matches the DISPLAYED cloud rather than the most recently requested one: during
the brief in-flight window after an edit flips flatness, the view deliberately
stays with the old cloud. The "fresh visit" resets (`resetFourDView` /
`resetAutoOrbitView`) and the camera auto-fit move with it: `regenerate`'s
`replaced`/`fit` arguments ride the request (OR-merged across a coalesce, so a
superseded preset load's intent survives into whichever request actually runs
— see `cloud-generator.ts`) and fire from `applyCloudResult` once that
request's result lands. Point color is a separate concern from generating the
cloud — see below. Rotational symmetry was once 3D-only by the same recorded
decision that kept flame and solid flat, its control hidden whenever
the system was non-flat; the 4D kaleidoscope overturned that last holdout:
`runChaosGame4` now has a kaleidoscope stage of its own (copies rotate in
any of the six coordinate planes, optionally with a `twist` — a double rotation), a w-plane or
nonzero twist by itself makes the system 4D (`affine4.ts`'s
`symmetryIsNonFlat`), and the Symmetry controls stay put. The flame and solid
renders left the same decision earlier with their 4D variants,
covered under "The flame still and the solid voxel render" below.

Seeing the result is a separate concern from generating it. `scene.ts` renders a
non-flat cloud with a dedicated shader material: the vertex shader rotates each
point about the cloud's 4D pivot by a `uRot4` uniform, drops the rotated `w` to
project orthographically, and colors the point according to the panel's **4D
Color** select. Three of its eight modes are diverging palettes on the
signed rotated `w` — blue/orange (the default), purple/green, or cyan/magenta,
each a `{neg, pos}` pair in `color.ts`'s `W_SIDE_PALETTES` fed to the shader as
uniforms — toward `−w`/`+w`; the other five swap in a fixed per-point color
attribute baked by `color.ts`'s `buildColors4`: producing transform, raw
authored Y height, 4D distance from the cloud center, raw authored XYZ
position with the shared Axis Colors, or uniform cyan. Height/Radius/Position
also consume the shared Color Contrast, while Height/Radius consume the shared
ramp palette. These coordinates stay attached to the fractal as the 4D VIEW
rotor turns, just as their flat counterparts stay attached under camera orbit.
Either way the signed rotated `w` — which picks the
diverging side and, in every mode, drives the dim gray notch near `w = 0` — is
normalized by the cloud's 4D bounding box's support in the rotated-w direction
(`rotor4.ts`'s `wSupport`, rotation-covariant so anisotropic clouds never wash
out toward gray), so the fourth dimension stays legible in brightness no matter
which mode is active. The projection renders with additive blending so the
several w-layers an orthographic projection folds onto the same screen pixel stay
visible and sum toward white where they overlap, instead of the nearest layer
hiding the rest. That composition admits fade-to-black attenuation, but a
colored haze would add its fog color once per W layer and EDL has no single
front/depth surface to inspect. Those two depth styles remain disclosed
refusals. Glow uses the same bloom composer over soft HDR sprites emitted by
the dedicated 4D material; Depth of Field computes its circle of confusion
from each projected point's camera depth and conserves additive energy as the
sprite spreads. The independent fade-to-black toggle remains available in
every style.

`uRot4` is driven from `rotor4.ts`, which represents the
accumulated 4D VIEW rotation as a pair of unit quaternions (`RotorPair`) — the
SO(4)-as-quaternion-pair identity `x ↦ p·x·q̄` — rather than an accumulated matrix,
so the slow auto-tumble and the Shift-drag/Shift-wheel gestures
(`interactions.ts`) can compose new deltas on top and renormalize cheaply over an
arbitrarily long session; it never touches the chaos game itself, which composes
`rotationMatrix4` once per transform at generation time instead. This view
state lives in a session-owned `FourDView`: the rotor pair, current tumble
mechanism and speed, and an optional soft w-slice (a Gaussian opacity window around
a chosen `w`, so a cross-section fades in without hard-culling the points
outside it, with an opt-in slice-relative recolor that recenters the w-ramp
palettes on the slice window — `project4.ts`'s `sliceColorRemap`). Its lifetimes
split deliberately: a `FourDPose` snapshot of rotor + slice is **Saved view**
framing carried by links, files, Collection and Timeline. Main owns the one
3D-orbit/4D-tumble auto-motion choice as **This browser** state; each contextual
speed is **This session**. Tumble is the 4D counterpart because it turns hidden
planes; automatic camera orbit would only spin the projected 3D result, while
manual camera orbit remains available. Flat Solid can advance the turntable
without touching its world-space accumulation. Surface parks continuous motion
so its refinement can settle. Non-flat Flame and Solid also park automatic
tumble, but keep manual rotor/slice editing reachable: pointer and slider edits
commit once on release, while wheel and keyboard bursts commit after 150 ms of
quiet, restarting the active accumulation at that settled endpoint. A pose-less
fresh visit resets to a
baseline only on a flat-to-non-flat transition or a whole-system replacement;
a loaded Saved view restores its pose over that baseline, and one that came with
a link stands still until somebody moves it (`opened-link.ts`). An ordinary
parameter edit never resets it. The 4D presets (`pentatope`,
`doubleRotation`, and the later wave — `tesseract`, `sixteenCell`,
`twentyFourCell`, `duoprism`, `hyperfern` — all in `presets-*.ts`; the earlier
standalone `presets4.ts` is gone, merged into the same factory record every
other preset lives in) span static polytope flakes and dynamic w-rotation
systems. Around a polytope flake the Points view also draws the polytope's own
edges (`polytopes.ts`, `src/app/guides.ts`), tumbled through the identical
rotation so the projection's motion reads as genuinely 4D at a glance. Which
polytope, if any, is read from the scene's maps, so the edges stay through an
Undo, a reload and a link.

Continuous zoom extends the same `OrbitCamera`/`CameraPose` rather than adding
a second camera. `orbit.ts` converts dolly input into one continuous
target-plane footprint: radius changes under the ordinary 60° lens down to the
safe radius floor, then FOV changes down to 0.02°. The camera therefore never
passes through its maintained target, and pan remains the single way to move
that target. `scene.ts::applyCamera` owns projection updates and a
radius-proportional near plane. The optional `fov`/`infiniteZoom` pose fields
travel with saved views and timeline camera glides; legacy poses omit them and
retain the 60° contract.

Analytic Surface is the detail-generating consumer. `surface-scene.ts` retains each
3D/4D session's unmagnified maximum depth plus its slowest certified IFS
contraction, then derives a live full-tier depth from lens magnification for
both WebGL and WebGPU. Forward escape/bulb paths add one step per octave; all
paths cap at 256, while the full-tier hit floor shrinks to a bounded f32 floor.
Points and Solid are fixed global samples, so their UI calls the operation
magnification rather than adaptive generation. The View status reports that
distinction and surfaces both the depth-work and numeric FOV caps.

## Scene persistence

`persist.ts` keeps the explorer share-ready. A persistent projection of
`AppState` carries authored scene and renderer settings; `main.ts` adds optional
Saved-view framing (`CameraPose` and, for a non-flat view, `FourDPose`). The
result is serialized to a compact `v1=<base64url>` payload and written to both
the URL hash (`history.replaceState`, so edits don't pile up in the back-button
stack) and `localStorage`, debounced so slider drags don't thrash. A view that
comes to rest somewhere else is written as well, though it is no edit
(`address-view.ts`). On load the hash wins over storage — a pasted link beats the
last locally saved document.
A hash that changes under the running page, by a link pasted into the tab or by
Back and Forward, makes the browser load nothing: `address-scenes.ts` names the
scene. `scene-navigation.ts` requests the same undoable load from
`scene-restore.ts` as the collection uses.

`scene-snapshot.ts` defines the document and projects the same authored
fields in both directions. Restore reads each field explicitly. Spreading an
incoming object over the previous state let genuinely omitted fields retain
a previous lens or custom gradient. It could also overwrite a session choice
when the object carried extra keys. The projection now checks every authored
key against `AppState` at compile time. View poses stay with the view owner.

The portable codec and crossover share the document type, the parameter
ranges in `state-params.ts` and the vocabulary of each fractal family. They answer
different questions. A portable import needs a usable scene. An exact parent
must retain everything that contributed to its identity. Passing a parent
through the codec could change its precision, ids or authored content.

| Field                              | Editing and restore                                                              | Portable scene                                                                                 | Exact crossover parent                                        |
| ---------------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Point count                        | `setNumPoints` applies editor limits                                             | `decodeScene` accepts finite numeric input and clamps to the portable range, including zero    | Requires an in-range number                                   |
| Transform and optional W extension | `setTransforms` replaces the system, `setFinalTransform` sets or clears its lens | A flat map needs no W block. Invalid coordinates reject the scene. The decoder assigns map ids | Checks the supplied coordinates and requires distinct map ids |
| System B                           | `setSchedule` strips maps to affine data                                         | A malformed schedule drops as a whole                                                          | A malformed schedule rejects the parent                       |
| Custom palette                     | `setCustomPalette` keeps a dormant slot even when a built-in palette is active   | Only a valid payload enables Custom. A missing slot clears the old one                         | Validates the supplied palette before any mixing              |

`scene-file.ts` verifies a scene with the never-throwing decoder and keeps
the original encoded string. Unknown versions, invalid JSON, malformed
transforms and unknown color modes or render styles reject the scene.
Injected storage and location keep this boundary testable without a browser.

`edit-session.ts` checkpoints the pre-edit
`encodeScene(toSnapshot(state))`. History carries pose and any exact
authority separately. Saving can attach the camera and 4D framing. Only a
link can request a renderer with `openIn`, and the active mode stays in
the session. Motion, preview, light markers and the link preference live in
`viewer-prefs.ts`. The paired 3D and 4D fixtures in `scene-snapshot.test.ts`
exercise legacy omissions, malformed blocks, invalid coordinates and undo.

`collection.ts` layers a second, user-driven path over the same codec.
Where `persist.ts` autosaves the single current scene, `collection.ts` keeps a
multi-slot library — any number of saved `encodeScene` strings, each paired
with a small JPEG thumbnail, under its own `localStorage` key — so saving or
deleting a kept discovery never disturbs the live scene or its undo history.
Loading an entry from the collection is a whole-system replacement, the same
treatment a preset load gets, which is what makes it non-destructive: keep a
discovery, keep tweaking, and it's still there to load back.

Evolution Lab deliberately is not a third persistence layer. Its exact,
unrounded node snapshots, previews, topology certificates, algorithm
profiles, ancestry, A/B pins, and acquired Collection authorities live only
for the lifetime of the currently loaded page; reloading or closing the tab
discards that workspace. Autosave, hash links, scene files, and Collection
entries still receive only the ordinary `SceneSnapshot`, and **Save current
scene to Collection** promotes that one scene without its branches or
ancestry. This boundary avoids presenting the compact, rounded `v1` scene wire
as authority for exact lineage digests, keeps graph and custom-mesh budgets out
of ordinary scene sharing, and prevents a shared keeper from silently
disclosing the creative path that produced it. Any future durable workspace
would need a separate, explicit, versioned storage and export design rather
than an optional field added to the scene codec.

Within that page-local lifetime, lineage reconciliation uses the same exact
SHA-256 scene digest as crossover authority, which leaves out transform ids and
the view (camera and 4D pose); the rounded portable wire is never treated as
proof that the displayed scene still equals a node.
Ordinary undo entries remain compact encoded strings, but may carry a small
opaque exact-scene digest token while a matching lineage or pinned comparison
authority exists. That token lets undo/redo resolve the graph-owned unrounded
snapshot; camera and 4D pose continue through history's separate pose channel.
Prune or root reset invalidates an otherwise unowned token, releases the node
normally, and makes an older history entry fall back to the portable scene and
visibly detach. Auxiliary mutation/branch counters are swept with pruned nodes,
ordered crossover counters use a graph-cap recent-pair cache plus retained
child provenance as their floor, and external comparison identity is bounded
by the two owned pins rather than a session-long tombstone set.

## The flame still and the solid voxel render

The panel presents the explorer, Flame, and Solid sampling budgets through one
preferred-number convention. Points use 1k/2k/5k through 5M, Flame uses
1M/2M/5M through 2B, and Solid uses 1M/2M/5M through 100M. Their range inputs
carry detent indexes, not raw counts. A decoded legacy document may still hold
an exact value between detents: state and the readout preserve it until the
user moves the thumb, whose nearest position is chosen in logarithmic space.
This keeps persistence lossless while making equal slider travel mean equal
multiplicative cost across all three renderers.

The five renderer buttons share one session-only `AppState.renderMode`.
Points is the live explorer and the starting mode. Flame and Solid accumulate
chaos-game samples in workers. Surface traces a distance estimate. Glass
uses its own rounded renderer or the Surface tracer for exact spheres.
Links, saved scenes and keyframes can request a mode separately from the
scene document. The display can still show Points while a request is pending
or while the active renderer is starting.

| Event                | Authority and effect                                                                                                                                                                                                                                                                                | Who depends on it                                                                               |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Request              | `renderer-switch` checks Glass availability and subject restrictions. A refused switch keeps the active session.                                                                                                                                                                                    | Panel, links, preset hints, playback and restore                                                |
| Replace or cancel    | `scene-restore` and `scene-navigation` request Points even when Points is still active. The switch supersedes a pending `SurfaceDoor` turn. A click on a running renderer preserves its restart.                                                                                                    | Undo, Redo, presets and late adapter replies                                                    |
| Leave and prepare    | The switch lands the morph and 4D view, exits the previous owner, then installs single view before the next projection snapshot. Returning to Points restores its chosen layout.                                                                                                                    | Four views, Flame camera, Solid grid and capture                                                |
| Open and commit      | `SurfaceDoor` waits for any adapter retry before starting. `RenderSession.enter` takes the new handle and activates. `createRendererModes` commits the button and updates the automatic background. Only the active controller may release it, including when both Glass paths use the same button. | Mode controls, automatic background, guides and progress                                        |
| Ready                | Surface can drive frames after a WebGPU renderer arrives or the WebGL program links. `SurfaceSession.canDraw` opens at this point.                                                                                                                                                                  | Frame scheduling, PNG and clip capture may start here.                                          |
| First usable picture | Flame installs an image, Solid a current grid, and rounded Glass a frame. The first-frame gate fires once per generation. Surface and exact Glass use the first reusable WebGPU frame or completed WebGL mean.                                                                                      | Collection and timeline saves made during startup need a matching late thumbnail.               |
| Settle               | The worker budget, Glass flight or Surface frame pipeline determines completion. A preview can already be visible.                                                                                                                                                                                  | Playback, PNG and clip export wait for the required progress and drain.                         |
| Restart or failure   | A restart retires the handle and closes the gate. Failed worker startup releases partial resources and deactivates. Worker liveness, Glass flight identity and Surface serials reject stale events.                                                                                                 | The active owner returns to Points on fatal errors. A failed WebGPU Surface can retry on WebGL. |

A preset can declare the mode it was authored to
showcase (`PRESET_RENDER_HINTS` — the "Flame" optgroup's
Radiolarian/Swirl/Dyed Spiral, and the "Escape-time" group's Mandelboxes,
Mandelbulbs and cross-family Hybrid Chains),
which `scene-navigation.ts` applies when the new cloud lands,
snapping the camera fit first so the flame's frozen projection frames the
new attractor. Presets, Surprise Me, mutation picks, and random Drift are
Workflow doors shared across modes, but replacement itself always exits an
active renderer and morphs through Points. That makes a same-mode authored
hint a real re-entry rather than a no-op against the previous renderer
session. Collection Drift remains distinct: it follows each saved mode tag
and holds while a converging renderer finishes. Two sibling side tables ride
the same lookup:
`PRESET_FINALS` gives a preset the final-transform LENS it was composed
around — and, absent, CLEARS whatever lens the session had, so one preset's
lens can never re-pose the next one's attractor — and `PRESET_PALETTES`
gives a flame showcase the built-in palette it was chosen with. The flame and solid renders each run in their own Web Worker
(see "Render workers" below) so their hundreds of millions of iterations
never touch the main thread; the surface render, covered in its own section
below, needs neither.

All four controllers use `RenderSession` for
the handle lifecycle (`enter` / `exit` / a defensive `terminate`) and a
**first-frame gate** — `main.ts`'s animation loop keeps drawing the ordinary
explorer until the worker's first frame arrives, then swaps the canvas over, so
entering a render never flashes empty. `flame-session.ts` and
`solid-session.ts` own their transport and worker events. The
flame **freezes** the view: the 3D scene stops drawing and pointer gestures are
blocked (the still belongs to one fixed camera), and once the first image lands
the canvas shows only a full-screen flame quad. The solid keeps the **live**
orbit camera every frame and raymarches a world-space volume, so its result is
still something you fly around.

**The flame still** (`flame.ts`) is the fractal-flame image proper: a 2-D
histogram, one bucket per display pixel, accumulating a **hit count** and a
**summed color** (`FlameHistogram`), then tone-mapped to an image. Its buckets
are `Float64Array`, not `Float32` — a converged bucket's summed color can climb
past 2²⁴ and silently stop growing in f32 while its hit count keeps rising,
desaturating exactly the brightest region. `tonemapFlame` sends accumulated
density through a `log1p(h / mean) / log1p(32)` curve — `mean` the MEAN
DEPOSITED density (`hitMass / (width * height)`, `hitMass` the exact running
sum of deposited weights; 32 = `FLAME_DENSITY_SATURATION`, calibrated to the
median max/mean of the shipped systems, ~31.5) — under four controls:
`exposure`, `gamma` (with a `gammaThreshold` below which a linear chord replaces
the power curve, so lone speckles don't blow up), and `vibrancy` (density-scaled
color vs. a flat gamma curve) — collapsing byte-for-byte to the pre-gamma
tone-map at `gamma: 1, vibrancy: 1`. The anchor is the mean, not the hottest
bucket, deliberately: flam3's own `rect.c` curve is hits-relative-to-mean, and
anchoring on `maxHits` made whole-image brightness a function of the single
hottest bucket — one contractive map's tiny image region drove max/mean to
21356 and crushed the frame, and a converging render's exposure drifted with
the budget (max/mean 20.5 -> 10.0 across a 16x ladder on one system). Because
the mean is a property of the histogram itself (maintained at every deposit
site, recomputed exactly by both downsamplers and all four GPU converters), the
curve is invariant under more iterations, under supersample pooling, and under
tiling/echo deposit weights — the image converges in appearance, not just in
detail. Supersampled buckets are boxed down each
frame by the cheap fixed-radius `downsampleFlame`; a finished or paused render
can also run `adaptiveDownsampleFlame`, flam3's density estimation: every
source bucket spreads its mass with a kernel whose width its OWN count
selects, wide where samples are sparse and pin-sharp where they are dense.
It was a per-OUTPUT-cell gather until the flam3 haze correction (2026-12-01):
an empty cell beside a filament took the widest radius and pulled the
filament into a halo, with a kernel three times flam3's besides. The scatter,
flam3's width curve and kernel, and the measurement (lit coverage 59.5% ->
42.5% against flam3's 41.6%) are recorded in `docs/flame-interop.md`. Handing a previous
histogram back resumes the orbit exactly, so a render refines progressively
rather than restarting.

That finished-frame pass is a banded JOB, not a synchronous call
(`createAdaptiveDownsampleJob`): a synchronous PLAN resolves the class map
and walks every occupied source once, fixing the pass's total in
whole-number WORK units (the output cells each source's kernel reaches, plus
one base unit per output cell for the final write), so the denominator is
exact before the first tap; the SCATTER then spreads sources in bounded
bands across scheduler ticks into a private accumulator the display slot
receives only when the pass finishes. (The paragraphs below describing the
plan/gather split, the clip and its measurements are the GATHER's record,
kept because the GPU port still walks that way; the CPU scatter has no clip
to make — it visits occupied sources only.) The
worker posts
`estimateProgress` events at most once per the accumulation's own 150ms
redisplay interval, and the readout renders the percentage on the same
`--progress` fill the iteration bar uses ("applying density estimate… 42%")
until the frame event restores the iteration counters. Both phases are
top-level functions binding their arrays to locals: the same tap loop read from
a job closure measured ~13% slower and a flat indexed loop ~5% slower, and at
parity (interleaved A/B against the pre-banding implementation, min delta
-1.5% to +1.0%). With the occupied-footprint clip in place the same 800x450
fixture runs 660ms imported / 225ms defaults, the plan now 104ms / 28ms
(15.81% / 12.40% of the total, 2540M / 2276M charged work units per second in
the gather) — the clip cut the gather ~10x, which is why the plan's share is
material rather than noise and is re-measured at app size by the clipping
sheet (0.3-0.6s at 1920x950).
The pass is dimension-agnostic — the histogram is 2D and 3D and 4D Flame
sessions share the same worker path — and every band boundary preserves the
generation/run-id guards: a restart or a live estimator edit abandons the
superseded pass before it writes or emits, while a pass that finishes in its
first (inline) band emits no progress events at all, so a common quick pass
keeps the pulse-only timing it always had. Banded output is byte-identical to
the one-shot pass at every work budget, and `done` reaches `total` exactly
(whole-number units). The measurement record is
`scripts/flame-estimate-progress.harness.ts`.

The gather CLIPS each cell to its occupied footprint. The plan's occupancy
summed-area table locates the occupied-tile bounding box inside the kernel
rectangle (four binary searches over O(1) counts), and a cell-resolution
occupied bitmap — one bit per source cell, built in the same scan — drives
the gather across only the bits in that box, with a direct loop for any word
whose covered segment is fully occupied. Contribution sums are exact under
the clip (an empty cell adds `weight * 0`); the normalization is NOT clipped,
so the full-footprint weight sum is memoized per radius class and per
distinct clipped range pair in the exact flat term order the old loop used,
which keeps the clipped pass bit-identical to the unclipped one rather than
merely equal in real arithmetic. Measured on four imported Electric Sheep
genomes at 960x540 output, supersample 3 and 20M iterations: pass times fall
4.4-53x (11.7-68.9s -> 0.2-10.0s at the imported params, 1.8-21.3s -> 0.1-3.6s
at the app defaults 6/0.4/0), and the bitmap visits 0.10-14.4% of the full
rectangle's taps. The dense 2880x1620 fully-occupied control costs +18.5%
over the pre-change pass (505ms against 426ms, the added plan scan) with
identical output.

THE RESIDUAL PASS'S HOME was then decided on the app-realistic raster
(1920x950 = viewport x min(DPR, 2) at DPR 1 on the dev machine's 1080p panel,
supersample 3, 20M iterations, all four genomes): accumulation is
5.7/20.3/6.0/3.8s and the clipped pass 0.55/35.11/6.36/25.67s at the imported
params (0.36/12.13/2.14/9.09s at the app defaults), against a 0.73-1.20s
progressive redisplay tick. The interactive bar the decision states is ~2s at
this window — twice the progressive tick — and 243 and 247 miss it by 13-18x
(they are also still the longest phase, 1.7x and 6.8x their accumulations),
so CPU-only refusal is refused. A worker pool was rejected on the same
measurement: it caps at this machine's 4 physical / 8 logical cores (the
35.1s worst row lands at ~4.4-8.8s, still over the bar) and would need the
525MB full-resolution histogram shared through SAB. The chosen home is the
GPU compute gather at the `FlameAccumBackend` seam: the accumulation
histogram is already resident for the app's preferred (GPU) sessions, the
progressive display downsample proves the resident-buffer readback pattern on
this hardware (the bench's `redisplayCost` leg measures the GPU downsample
well under the CPU full-readback path), and the CPU job stays the oracle and
the fallback for machines without WebGPU. The measurement record is
`scripts/flame-density-estimate.harness.ts`.

THE PORT SHIPPED. `FlameAccumBackend.adaptiveDisplay` is the optional seam
(CPU backends do not implement it; `beginAdaptiveRebuild` prefers it whenever
it exists and falls back to the CPU job — in the SAME display slot, under the
same pass id — on any non-abort failure, so a GPU failure can never leave a
half-written display). The class mapping is CPU-side: `flame-adaptive.ts`'s
`adaptiveClassMap`, the first step of `createAdaptiveDownsampleJob`'s plan
extracted for both engines, because a quantized radius-class boundary is a
DISCONTINUITY — one cell crossing it moves its normalization by a percent,
not an ULP — so f32 GPU counts must never pick a class. The device runs an
occupancy prepass (tile mark + two serial SAT scans) and a row-banded gather
over the same resident emulated-u64 histogram the display downsample reads,
with the occupied-tile bounding box, bitmap walk and direct
fully-occupied-word loop the CPU gather used. Since the scatter correction
it gathers the SCATTER's sum: every cell scans the widest class's reach and
weights each source by that source's own class (box-summed kernel times the
source's edge renormalization, both uploaded from `adaptiveClassMap`), with
no per-destination normalization. One kernel and packer
pair serve 3D and 4D through the shared `GpuFlameBackend`; bands are sized
from measured wall time toward a ~100ms target, charged through the CPU job's
own whole-number `adaptiveGatherWork` unit (over each cell's full in-bounds
footprint, the widest class's reach — the clipped total would need the gather's own occupancy search,
and a determinate bar needs a total before the first band), and re-checked
for supersession between bands via the seam's `onBand` callback. The bench's
adaptive-display agreement leg (`src/app/gpu-bench/flame-display.ts`) pins the GPU
output to `adaptiveDownsampleFlame` on the same histogram and params, 3D and
4D, at a measured f32 tolerance (1e-4 relative / 1e-2 absolute per bucket,
1e-4 on `maxHits`/`hitMass`; measured worst-case relative errors 4.9e-6 hits
and 5.3e-6 color on i7-1165G7 / Iris Xe; after the scatter correction,
quiet-certified on the RX 7900 XTX at `--display=:0`: 7.2e-7 hits / 6.8e-7
color in 3D and 6.0e-7 / 7.4e-7 in 4D, mass 1.8e-8 / 2.5e-8). The app-level gate is
`scripts/flame-adaptive.verify.mjs`: on imported genome
electricsheep.243.02595.flam3 at 1920x950/ss3/20M, the built app's GPU arm
settles with a 1431ms estimate phase inside the 2000ms bar (4 determinate
progress events), against the CPU arm's 15868ms — the port is ~11x faster on
the machine and the genome the decision called the worst row, on both engines
reaching a completed settle with disclosed progress. After the scatter correction (2026-12-01, RX
7900 XTX at `--display=:0`, i9-9900K, quiet-certified) the same gate reads
GPU 489ms (3 progress events) against CPU 1125ms (6): the CPU fallback now
clears the bar on its own, because the scatter visits occupied sources only.
The GPU gather still scans the widest class's reach for every cell (9.6G
charged units on this genome), so a densely occupied frame costs it more
than the old per-cell footprint did; the CPU scatter is the cheap engine
there.

**Saved scenes re-render at a different brightness — deliberately, with no
decoder migration.** The anchor change above is a look fix, and a
decoder-side exposure compensation would need the old render's `maxHits`,
which is unknowable at decode time (the histogram doesn't ride the document);
forking the tone map per document version would be worse than a disclosed
re-render. So existing saved scenes and shared links re-render at whatever
exposure the mean-anchored curve gives them — typically close to before (the
constant was calibrated to the shipped systems' median max/mean), visibly
brighter for contractive-map systems that the old anchor crushed, and
possibly darker for sparse ones with a huge hottest bucket. If a saved scene
now exposes wrong, adjust the **Exposure** slider (it persists with the scene
as before, unchanged in encoding and range). `maxHits` survives on the
histogram as an instrument only — gpu-bench's agreement legs and the tiling
sheets report it — and anchors nothing.

The optional point-space tiling plan sits at that same plot boundary in both
CPU accumulators and both WebGPU kernels: one canonical source iteration still
owns transform selection, xaos, emitter draws, schedule, final lens and source
color, then a bounded visitor deposits at most 32 weighted finite or lattice
images. CPU credit and image cursor ride `FlameHistogram`; the GPU twin keeps
equivalent state per chain across dispatches. Neither spends a chaos RNG draw.
The 4D paths perform the true raw-xyzw image action before the frozen rotor,
projection and soft slice; source color provenance remains canonical except
for image-owned w-ramp and slice weight. The worker resolves the raw document
block before seeding, completes valid empty content as a transparent frame,
and uses the ordinary GPU route with CPU fallback. Tiling edits replace the
worker from the same source seed and frozen view, preserving a learned CPU
fallback and detaching stale hosts for latest-wins delivery. Absent/refused
plans keep the literal historical accumulator, kernel and backend path.

The generated Flame backdrop follows the same authored block: its snapshot
carries the schedule, the raw tiling and the balloon legality bit (never the
echo payload — the backdrop deliberately omits that outer layer), so the
decorative one-million-step CPU render shows the same tiled object the full
render does, and the tiling/schedule controls invalidate it through
`trackAutoBackground` even with Points' Auto-update off. Pixel evidence in
`scripts/tiling-ui.verify.mjs`'s backdrop scope.

Flame color comes from `palette.ts`: Inigo-Quilez cosine gradients
(`channel(t) = a + b·cos(2π(c·t + d))`), precomputed once per render into a flat
256×3 LUT by `buildPaletteLUT`. A structural color coordinate rides the orbit —
nudged toward the chosen transform's palette slot each step, consuming no
RNG — and indexes that LUT, so orbit-adjacent points share a hue (flam3-style
structural coloring). Both ends of that nudge are per-transform (flam3's
`color`/`color_speed`): a map's optional `colorIndex` names its slot and
its optional `colorSpeed` says how far the coordinate travels toward it
(`c ← c·(1 - speed) + colorIndex·speed`). Absent, they derive to the even spread
`i / (n - 1)` and a halfway `0.5` — the fixed behaviour that predated the fields,
bit for bit — so authored color structure survives a `.flame` round trip while
every existing scene renders unchanged. The surface render's orbit-trap
palette source reads that same authored `colorIndex`; `colorSpeed`,
a per-pick quantity, stops at the flame and the solid grid — the surface has
no pick to carry it. The sentinel `"legacy"` palette opts out of the gradient
for a flat per-transform hue. The same palettes serve the solid render — and
the explorer's height/radius ramp recolor (see **Color modes**).
A user-authored **custom palette** joins the presets as 2–8 evenly
spaced sRGB stops sampled piecewise-linearly into the same LUT, so it flows
through the CPU accumulators, the WGSL kernels' packed color table, and the
legend identically; the scene codec persists it as `#rrggbb` strings, and the
gradient editors under the five primary selectors — Points **Color ramp
palette**, Flame and Solid **Palette (restarts render)**, Surface **Palette**,
and **Backdrop flame palette** — all edit the one
scene-wide slot. Balloon's Custom gradient is a separate slot.

**The solid voxel render** (`voxel.ts`) trades the 2-D histogram for a
world-space **3-D density grid**. An affine IFS carries no analytic distance
field to raymarch, so the solid render marches _measured_ density — the chaos
game's own per-voxel hit counts — paying the convergence cost once rather than
per view. This is the app's one sampled-density renderer: nonlinear and
stochastic variations take this same Solid route unchanged, while Surface
remains the separately routed analytic/distance-estimator renderer. There is
no sampled-Surface mode, accumulator, or marcher alongside it.

The grid is world-space and **camera-independent**. Camera orbit, zoom, density
threshold, light direction, ambient/environment light, backdrop, fog, and the
optional floor re-present the installed volume without re-running the chaos
game. Only inputs baked into occupancy or running RGB — geometry, symmetry,
the active 4D projection/slice, structural palette or applicable color source,
and resolution — belong to accumulation. The iteration budget controls how
far the retained orbit continues; changing it can resume or finish the same
grid without moving the volume.
`computeVoxelBounds` sizes the grid from a pilot orbit using trimmed
per-axis quantiles (robust to a stray variation outlier), cubed and padded; each
voxel keeps a hit count plus a **running-mean** color (accurate in f32 without
the flame's f64 trick). Color tracks the live point cloud exactly — the same
`colorMode` formulas and the same `colorGamma` contrast exponent, baked once into
a `buildColorModeLUT`, so a solidified attractor can never drift in hue from the
explorer it was captured from — or a palette gradient, as in the flame.
`voxelTextureData` packs the grid into an RGBA8 volume: color in RGB,
**log-normalized density in alpha** via the same `log1p` curve family the
flame tone-map uses — anchored on the grid's own hottest voxel rather than the
flame's mean deposited density (see `voxelTextureData`'s doc), since a solid's
isosurface threshold keys on per-voxel solidity against the densest voxel, not
on whole-image exposure. Density plus running RGB is the complete authored
voxel payload; the acceleration structure below is derived from packed alpha,
not another accumulation channel. The payload audit and the condition for ever
reopening that decision are recorded in
`docs/solid-voxel-payload-decision.md`.

`voxel-material.ts` and `voxel-shader*.ts` are the GPU side — a Three.js GLSL3
`ShaderMaterial` that raymarches the volume behind a full-screen quad:
reconstruct each pixel's camera ray, intersect the grid's box, sample one
dithered **fixed lattice** until packed trilinear density crosses the strict
`>` threshold, then bisect the last-outside/first-inside bracket five times
against that same density field. The refined inside endpoint is shaded from a
central-difference density gradient with a hard
shadow ray, a short ambient-occlusion tap, and Blinn-Phong lighting. Threshold,
light direction, and ambient are plain uniforms `scene.ts` pushes live, so those
controls re-render with no worker round-trip — which is also why the solid worker
needs no SharedArrayBuffer fast path (nothing on the main thread is tone-mapping),
unlike the flame.

`voxel-raymarch.ts` is the pure CPU geometry oracle for that primary path. It
samples the same packed alpha field at WebGL texel centres with ClampToEdge
trilinear reconstruction, clips the same AABB interval, exposes the pixel hash
as an explicit deterministic phase, applies the same strict `>` threshold, and
returns the outside/inside bracket after the same five bisections. Accelerated
traversals compare against this path; they do not define a second density field.

`voxel-max-hierarchy.ts` derives threshold-independent empty-space bounds from
that exact packed field. Its base domain is the `N + 1` continuous interpolation
cells per axis, including the two clamped boundary half-cells; the first stored
level pools two cells and their full texel halo, and later levels max-pool to a
one-byte root. The source RGBA8 texture stays the leaf, so the added 192³
payload is 1,048,560 alpha-only bytes. A fresh hierarchy belongs to each packed
progressive snapshot, while threshold edits reuse it live; allocation failure
falls back to the unchanged fixed-lattice marcher. Because a trilinear sample
is a convex combination of its supporting texel bytes, a node maximum at or
below the live strict threshold certifies that its whole continuous region is
empty; it can overestimate occupancy but cannot hide an above-isovalue sample.
The proof and measured build
cost are in `docs/solid-density-acceleration.md`.

The existing voxel worker owns the whole progressive generation. It accumulates
in adaptive chunks, throttles the O(N³) pack/build publication, and publishes
the texture, hierarchy, bounds, effective resolution, and convergence counters
as one transferable snapshot. Explicit hierarchy absence clears any preceding
hierarchy on the main thread; density from one generation is never paired with
acceleration from another. Its byte guard includes retained density, running
RGB, packed RGBA8, and the exact hierarchy layout before choosing an effective
resolution. Grid allocation failure ratchets down by the shared 32-voxel ladder;
hierarchy allocation failure instead latches acceleration off for that session
and publishes the still-valid texture. Texture-pack failure is fatal because
neither marcher then has a presentable field. Worker teardown uses a live-gated
host, so a queued callback from a terminated Solid entry cannot install a stale
snapshot or tear down the next render.

Point-space tiling reaches Sampled Solid through that worker, split by
dimension exactly like the renderers' other tiling consumers. In 3D the plan
is material-live: `resolveSolidTilingSession` resolves it and
`voxel-shader-tiling.ts`'s compile-gated arms fold every density/color query, with
the max-density hierarchy suspended while tiled (a straight ray maps to
reflected source segments, so node skips are invalid across them) and no
worker involvement. In 4D the same resolver routes to the WORKER-BAKED arm,
because the uploaded volume is a rotor-projected, w-sliced slice no query
fold can act on: the worker resolves the raw authored block before its seeded
orbit and `accumulateVoxels4` deposits bounded pre-projection images at the
plot boundary — the projected IMAGE's coverage and importance into density
and the running RGB mean, while structural/Transform/Height/Radius/Position/
Uniform color provenance stays owned by the canonical source and only the
w-ramp is recomputed from each raw image (the geometry/color provenance
split: color normalization keeps its own center/half-extents so canonical
colors survive the tiled geometry pivot, and an entry carrier radius keeps
an Active→Off or refused replacement from deriving support from a tiled cube
AABB). Nothing folds in displayed space, so the max-density hierarchy stays
VALID and enabled for baked 4D tiling — the inverse of 3D's suspension — and
`VoxelGrid.pointTiling` carries the credit/cursor across chunks exactly as
`FlameHistogram` does. Every tiling edit restarts the worker from the entry
seed (images are baked into density), retaining the displayed geometry frame;
settled rotor/slice endpoints rebuild inside that worker under the
revisioned `setFourDView` protocol, and stale-revision replies never publish.
The full representation record — the selection policies, the measured
refusals and the 10R carrier caveat — is `docs/tiling-contract.md`'s
"4D Solid representation" section; the browser gate is
`scripts/tiling-ui.verify.mjs --scope=solid4`.

`solid-render-status.ts` is the one user-facing model over that lifecycle. It
always identifies the mode as **Sampled Solid**, records requested and effective
N³ resolution separately, and derives convergence solely from
`iterationsDone / iterationsBudget`. Effective resolution is explicitly pending
until the worker resolves it; a lower value retains the requested fallback in
the label. Reaching the budget is "converged". Active snapshots saved before
then become "incomplete at P%", while cancellation and failure preserve the
last honest counters instead of fabricating completion. The live/accessibility
row, export wait, PNG filename/toast, Collection cards and backups, and Timeline
steps/playback all render snapshots of this same model. Older saved entries with
no snapshot stay readable and say that resolution/convergence is unavailable;
the document's existing mode codec is unchanged and Surface remains a separate
identity.

The GPU binds the hierarchy's cellSpan-16 level as one tiny nearest R8 3D
texture. Primary rays retain their original jittered fixed-step lattice:
certified-empty nodes consume multiple lattice indices, while an occupied
node's exit is cached and ordinary samples continue until it is crossed. The
next sampled index is still on the original lattice; skipping does not stretch
steps or define a new crossing. The same five bisections refine the same packed
trilinear density bracket. With no hierarchy, the literal unaccelerated program
samples every lattice point and remains the correctness oracle. This is
used for the ordinary primary and Balloon's straight source primary only;
shadow/AO/normal/color taps remain direct, and Balloon's sphere-inverted echo
cannot use linear node exits because it is curved in source texture space.
CPU agreement, work counts, real-WebGL pixels, and measured latency live in
`docs/solid-density-acceleration.md`; the production acceptance matrix and
operator record live in `docs/solid-density-qualification.md`.

Environment integration and the floor are **Solid-owned presentation**, not a
Surface route and not worker inputs. Their persisted defaults are environment
strength 0 and floor off, which select the literal pre-feature Solid shader
source. A nonzero environment strength applies Surface's normalized two-stop
hue convention without changing peak light strength. The shared pure
`presentationFloorSpec` derives a floor 1.02 presentation-ball radii below the
object, with the same 4R→10R fade geometry, neutral albedo, checker scale, and
emission vocabulary Surface consumes. Solid shades that one-sided plane only
after a density miss; its shadow/AO reads are bounded to the finite volume.
In 3D the scale ball is the uploaded cloud sphere. In 4D it is the
origin-centred, full unsliced 4D-radius sphere, so rotor and slice edits do not
make the horizon pulse. Balloon deliberately suppresses the floor program (the
shell has no horizon) but retains authored floor intent and restores it when
Balloon is cleared. All numeric look edits are uniforms; only crossing the
environment zero/nonzero or effective floor off/on axes selects a cached shader
variant, never a voxel rebuild.

The solid balloon is a **query-space union over that one volume**, not a second
voxel accumulation: while enabled, every combined-density query is
`max(density(p), density(I(p)))`, where `I` is the shared sphere inversion.
Growing a grid to contain the distant shell would spend almost all of its finite
resolution on empty space and crush the source attractor; sampling the existing
RGBA8 texture twice keeps its bounds and resolution intact. The volume sampler
is still `ClampToEdge` for ordinary in-box filtering, so the balloon program
checks coordinates itself and returns zero before every out-of-volume read — an
inverted query outside the finite field is empty, never a boundary texel smeared
across the shell. Echo color is attributed on a strict density win (ties stay
source), optionally takes the shared independent balloon palette, and mixes
toward `balloonTint` before lighting on that echo contribution only. The off arm
is a separate resolved shader program whose fragment source is the literal
pre-balloon source; turning the echo off therefore removes the longer march and
all balloon sampling rather than trusting a nominally inert uniform branch.

The density multiplier is **1.0**, a geometry/isovalue decision rather than the
Points renderer's brightness dim. A lower weight changes the echo contour to an
effective `threshold / weight`; at weight `<= 0.30` it cannot cross the default
strict hit test at all. The production 192³/20M matched-ray sweep at an in-frame
0.5× functional radius measured strict echo-attributed coverage for weights
0.35 / 0.5 / 0.75 / 1.0 at 4.8 / 17.4 / 20.2 / 21.4% on the default 3D system
and 0 / 6.9 / 50.5 / 55.9% on 4D hyperfern. Full weight is both the most
legible candidate and the only one that preserves the source field's exact
isovalue.

The centre refusal is evaluated against the **current packed, log-normalized
grid**, with WebGL-coordinate trilinear filtering, and compared with the live
Solid threshold; it is not a raw hit-count or a permanent property of a preset.
A progressive upload or threshold edit can therefore change the answer. At the
default threshold 0.30, the complete shipped-preset sweep (192³, 20M voxel
iterations, 500k-point ball probe, deterministic seeds) recorded these refused
cases; every other shipped preset was admitted:

| preset            | centre    | packed centre alpha |
| ----------------- | --------- | ------------------: |
| barnsley          | 3D        |             0.32243 |
| spongeOfFerns     | 3D        |             0.30794 |
| mandelboxRings    | 3D        |             0.99333 |
| foldChain         | 3D        |             0.42143 |
| foldChainFlower   | 3D        |             0.42143 |
| foldChainGear     | 3D        |             0.42143 |
| pentatope         | 4D origin |             0.69202 |
| swirlPentatope    | 4D origin |             0.69202 |
| tiledPentatope    | 4D origin |             0.69202 |
| mirroredLattice4  | 4D origin |             0.69202 |
| pentatopePinwheel | 4D origin |             0.69202 |
| doubleRotation    | 4D origin |             0.53023 |
| woodGrain         | 4D origin |             0.99276 |
| sixteenCell       | 4D origin |             0.87384 |
| hyperkifs         | 4D origin |             0.61052 |
| hopfBloom         | 4D origin |             0.75818 |

`juliaPinwheel` was the closest admitted control at 0.29082; 4D hyperfern
read 0.11039. The runnable record is `scripts/solid-balloon.harness.ts`.

The feature's main price is the march interval, not merely the second texture
sample. Echo-off rays intersect and stop at the source box. Echo-on rays run to
the shared `|camera - centre| + 10 rho` horizon, increasing their loop ceiling
to `ceil(tFar * uMarchSteps / maxBoxSpan)` (capped at 8192) so 220 samples are
not stretched across the whole cave. It runs beside, rather than replaces, the
primary AABB march: source sampling keeps the legacy interval, step count,
jitter phase, and identical in-box sample result; the echo alone pays the
distant interval, and the earlier refined hit is the union. On 64×48 matched
rays at the production 192³/20M grid and the
shipped 1.6× radius, the portable work accounting was:

| fixture      | off/on loop ceiling | ceiling ratio | mean-step ratio | bounded texture-fetch ratio |
| ------------ | ------------------: | ------------: | --------------: | --------------------------: |
| default 3D   |          220 / 2374 |        10.79× |          29.09× |                      16.13× |
| hyperfern 4D |          220 / 1829 |         8.31× |           9.56× |                       6.75× |

The mean can exceed the ceiling ratio because an off-box ray costs zero primary
steps while the balloon horizon covers every pixel; outside-zero checks make
the fetch ratio lower than the loop ratio. The matched primary arm lost zero
hits after the split (hyperfern stayed 7.7% off and on), the acceptance property
the earlier one-long-interval prototype failed. A current-program browser stress
measurement at the same 192³/20M default fixture, 640×480 with adaptive
resolution off, measured median forced-redraw-plus-canvas-readback times of
267.5 ms off and 5448.9 ms on (20.37×; three post-warmup samples per arm).
That run used Chromium WebGL2's SwiftShader software rasterizer and is a shader
compile/render check plus a deliberately conservative wall-time bound, not a
representative hardware-GPU claim. Browser wall time stays separate from the
portable accounting because it also includes draw synchronization and readback.

Both renders extend to 4D. There is no separate 4D worker: the flame and solid
`start` commands each carry an optional `fourD` block whose mere presence flips
the session onto the 4D chaos game and `accumulateFlame4` /
`accumulateVoxels4`. Entry freezes the geometry half — lifted `Transform4`s,
the cloud's 4D pivot and bounds box — and seeds a mutable worker-view half
with the current rotor, slice window (`sliceOn` / `sliceCenter` / `sliceWidth`),
and optional slice-relative recolor. Automatic tumble remains parked while the
worker converges. Manual view edits stay available, however: `input` updates the
live `FourDView`, then pointer/slider release or 150 ms of wheel/keyboard quiet
sends one `setFourDView` command. A changed spatial endpoint — rotor, slice
enable, center, or width — is one atomic Solid generation change: the main
thread increments an endpoint revision and closes the first-frame/capture gate
before posting; the worker derives rotated-w normalization from its retained
entry support, re-pilots projected bounds, and rebuilds density plus hierarchy
together. `restarted`, `progress`, and `grid` events echo that revision, and
main installs only the revision it currently expects. Rapid edits can therefore
finish queued old chunks without displaying or capturing them; the first
matching grid installs its density/hierarchy pair and reopens the gate.

Exact repeated endpoints are no-ops. A slice-relative-color-only edit rebuilds
only while the active classic W-ramp consumes that remap; structural and
attribute color paths stage the dormant value without invalidating their still
valid frame or advancing its revision. Palette or applicable baked-color edits
restart accumulation without re-piloting unchanged geometry. Ordinary 3D camera,
lighting, environment, floor, backdrop, fog, and threshold edits remain live
presentation and do not rebuild. Flame continues to refuse
ordinary camera and transform actions, while its Shift rotor, W-slice, and
visible motion-preference actions remain reachable; Solid's world-space camera
stays live. The shared authored color inputs similarly use atomic
`setColorInputs` commands to keep 4D color mode, contrast, applicable ramp
palette, and Axis Colors current when a mode-driven worker consumes them.
Solid exposes those inputs through the same selector/dependent-control pattern
in its own Scene color panel, adding Orbit palette as a UI-only branch rather
than revealing the Points panel. The 4D
flame
rides the same WebGPU path as the 3D one (see "GPU accumulation backend"), with
`accumulateFlame4` as its CPU oracle and fallback.

One asymmetry is deliberate: the **soft w-slice floor**. The point cloud and the
flame both slice with a small `SLICE_GHOST_FLOOR` (`0.06`, the single source of
truth in `project4.ts`), so geometry outside the slice window still registers as
faint ghost context in the additive render — the flame renders _the current
view_, ghosts included. The solid render slices with a floor of **`0`** instead:
an out-of-slice voxel contributes nothing, because a solid isosurface has no
translucency to fade a 6% pedestal into and would just fog the whole projection
with dross nobody asked to see solidified.

For the Solid balloon, voxelization performs that slice first and the material
then inverts its marched 3D query — the same **SLICE THEN INVERT** verdict as
the Surface arm below. Its ball nevertheless comes from the full unsliced 4D
cloud: origin-centred with the exact maximum `|p4|`, never the current voxel
AABB, the cloud's bbox centre, or the current slice. The shell consequently
does not pulse when the slice slider changes; only the sliced density sampled
through it changes.

## The surface distance estimator

A converged system can also be rendered a fourth way: as a
true implicit surface, sphere-traced against an analytic **distance
estimator** (DE) instead of accumulated from chaos-game samples. The chaos
game applies every map FORWARD — pick `fᵢ` at random, plot `fᵢ(p)` — while a
DE runs the maps BACKWARD from an arbitrary query point, descending whichever
inverse image lands nearest the origin and tracking the accumulated
contraction so the final distance can be un-scaled once the descent bottoms
out: the classic KIFS `dr *= scale` bookkeeping, generalized from a set of
maps that fold onto themselves to an arbitrary IFS. `src/distance/
surface-de-build.ts`'s `buildSurfaceDE` precomputes the inverse of every active base
map plus the one-step symmetry pose swept around those maps, a seeded probe of
the attractor's bounding radius and a pre-inverted final-transform lens;
`estimateDistance` is the descent itself, following
the two nearest inverse images at each level (the width-2 beam)
plus up to two more that hold the rank-3/4 candidates while they stay
in-sphere (the validity slots — in-sphere branches carry no positive
certificate, so before the slots a level with three or more simultaneous
in-sphere branches silently dropped the excess and measurably overshot),
while folding in a certified lower bound from every non-descended sibling
that escaped the bounding sphere, so the march crosses voids quickly
instead of stalling and the estimate stays tight near the surface without
needing the full exponential branch tree. The production estimator —
`estimateDistanceRefined`, the one the GLSL tracer mirrors — additionally
spends one extra Hutchinson level on each folded sibling certificate
(the 4D spike's ghost-eliminator ported back down): a barely-escaped
sibling otherwise freezes a near-zero bound the marcher false-hits,
rendering smooth "balloon" membranes across attractor voids (measured on
the default, sierpinski, pyramid, and jerusalem presets; refinement drives
every measured void false-hit to zero, and a fold-time laziness guard —
skip any fold whose plain certificate already fails to beat the running
min, bit-exact since refinement only raises certificates — keeps the cost
at ~2-4x inverse applications). See that module's doc comment for the
bound's derivation and the measured tables.

Both the WebGL tracer and WebGPU compute renderer end in the same retained
presentation boundary: RGBA8 color plus an RGBA8 sidecar containing coverage,
fog, live-background weight, and signed camera-space circle of confusion. The
focal plane faces the camera and passes through the place the scene keeps sharp
(`surface.focus`), or else through the active enclosing-ball centre. Surface's
optional depth of field is therefore a fixed-work screen-space gather, not
another DE/shade pass; toggling it and changing only the background re-present
retained data. Another focus traces again, because the circle of confusion is
measured from it. In real light a lens does the blurring instead
(`docs/surface-real-light.md`, "Focus"). Filtering is final-presentation-only,
so preview/settle intermediates, progressive strips, and supersampling remain
raw. WebGPU capture traces bands but assembles their CoC in color alpha before
one full-image gather, avoiding both band seams and a second 4× RGBA image.

A live scheduled hybrid turns that stationary inverse tree into one finite
level-dependent prefix. Query space first passes through the inverse final
lens — the lens is outside the word and is not a descent level. Global depths
`d < k` then enumerate only supported affine B inverses, with symmetry order
1, unwinding the last-applied B map first; depths `d >= k` enumerate A inverses
with A's authored symmetry. `maxDepth` includes those `k` finite levels before
the ordinary A-depth budget. B needs a finite inverse but no contraction gate:
it is not iterated to infinity. The 3D route additionally requires B to stay
flat; both dimensions include B's anisotropy in the conservative step scale.

The builder represents that prefix as `SurfaceScheduleDE` /
`SurfaceScheduleDE4` on the public DE. In 3D each `SurfaceLevelBound` carries
`center/radius/escapeRadius`; in 4D each origin-centred `SurfaceLevelBound4`
carries `radius/escapeRadius`. `bounds[0]` encloses `B^k(A)`, `bounds[k]`
encloses A, and intermediate global-depth entries enclose the corresponding
remaining B suffix. A candidate generated at depth `d` is classified against
`bounds[d + 1]`; root and terminal terms use the current `bounds[d]`. The
legacy 3D `boundCenter`, and both dimensions' `boundingRadius` /
`escapeRadius`, remain aliases of the root entry. The seeded calibration probe
follows the same visible order — schedule, then lens — while every B image
also receives an analytic affine ball certificate, so a sparse point sample
can never define the bound.

Condensation and material attribution remain A-local. No C0 term exists in
the B-only prefix; at global depth `d >= k`, condensation reads authored
A-depth `d - k`, including its future-enabled pruning test. Likewise B slots
can contribute geometric ring/sheet trajectories but own no color, finish,
pattern or trap slot: the first A choice at the B/A boundary supplies the
material. An emitter's own slot shows only on the root C0 surface, where no A
choice has been made; every copy of an emitter wears its first A choice, as
Points colors it ([the attribution record](surface-glsl-tracers.md#condensation-material-attribution)).
This shift is why a scheduled shader's physical record order is
`[A][B][symmetry-expanded emitters]` while its logical shade space is still A
plus unique emitters.

A non-trivial xaos matrix makes the A half of that tree graph-directed. If a
forward point step may select map `j` after map `i`, the support graph contains
the edge `i -> j`; the reverse descent therefore admits predecessor `i` only
while undoing a chain whose current outer component is `j`. The builder packs
that transpose as one bit mask per compact active state. A root chain is a
wildcard because no outer map has been chosen yet; a scheduled B prefix stays
wildcard too, and the first A inverse establishes the state. Every later
affine/fold candidate carries its chosen state through the same beam/frontier,
refinement, slab and native-carrier paths. Symmetry copies share their base
state, so xaos constrains logical maps rather than consuming more physical
records.

Only support matters to geometry: positive xaos magnitudes change sampling
measure but not the attractor. A row with no positively weighted destination,
or whose accumulated total is non-finite, uses the point engine's
global-selection fallback, so its mask exposes every globally supported
destination rather than becoming a dead vertex. At a condensation terminal
the same predecessor mask filters emitter states;
unique emitters follow recursive maps in compact state order and symmetry
copies share that state/material slot. The first implementation deliberately
keeps one global enclosing ball instead of component-specific bounds. Absent
or all-one rows allocate no graph metadata and retain the classic descent
source and packed bytes.

The shared `ShapeSpec` vocabulary admits both bundled catalog meshes and local
content-addressed meshes by stable id. While a watertight indexed asset is
resident, `mesh-prepare.ts` builds one shared prepared representation: the exact
triangle-area CDF drives CPU and Flame GPU surface sampling, while those same
prepared triangles produce a conservative 64³
R32F signed-distance node lattice. Exact nearest and parity queries use a
deterministic, identity-cached BVH; independent linear scans guard the
acceleration and conservative result in tests. The versioned bake remains lazy,
so analytic-only startup allocates neither the BVH nor its 1 MiB lattice. See
`mesh-sdf-delivery.md` for the proof boundary, cold-start budget and measurements.
Surface GLSL reads the active scene's compact cached atlas through one
`sampler3D`; Surface WGSL uses an unfilterable 3D texture at binding 11. Stable
document ids are mapped to dense scene-local shader slots and z slabs. Both perform the same explicit eight-node
interpolation as the CPU oracle, and analytic-only programs remain resource-
and source-byte-identical.

Local OBJ import accepts a bounded triangle-only subset and runs
canonicalization, SHA-256 addressing, manifold/orientation/self-intersection
validation, BVH construction, and the first conservative bake in a terminating
worker. Immutable canonical source and versioned derived bakes are committed in
one IndexedDB transaction. Scene loads stage and verify every referenced asset
before installing any runtime source or mutating the document; a missing,
version-stale, or corrupt derived bake is regenerated in that worker and
refreshed without discarding its valid immutable source. Worker renderers
receive the same canonical source wire. Local ids persist in autosave,
collection, and timeline documents, but their bytes never ride the compact
`#v1` wire: asset-bearing scenes clear the hash and disable Copy Link. JSON
scene, collection, and timeline export instead selects a strict version-2
envelope with one digest-keyed canonical geometry blob per unique source.
Geometry is little-endian, unpadded base64url; derived SDF bakes are deliberately
excluded and rebuilt by the mesh worker after import. Version-1 files and
asset-free exports retain their existing wire unchanged. A version-2 import
requires the manifest keys to equal every decoded scene reference exactly,
enforces per-source and aggregate byte/count budgets, verifies every SHA-256
digest, solid-validates and bakes every source off-thread, and commits the whole
source/bake set in one IndexedDB transaction before publishing the scene,
collection, or timeline. Any missing, extra, duplicate, corrupt, or over-budget
asset rejects the complete bundle.

Runtime retention is a rolling working set, not a second durable store. The
main realm keeps at most eight prepared custom sources (two maximum-sized
scenes) plus bounded transition leases; its serialized source and bake caches
are independent eight-entry LRUs. The authored current scene is pinned at
state publication. An undo/redo target, gallery load, xaos append, or saved
sequence is leased and rehydrated from IndexedDB before the document/history
commit, and a playback lease lives until that run stops. This preserves a hot
current+target handoff without letting a long session retain every mesh it has
ever visited. Persistent Cloud and Surface workers mirror the same
message-boundary LRU from a complete active-id list while receiving wires only
for cache misses; Surface additionally permits only one physical build plus
one latest pending request, bounding its mailbox clones. The global overlap of
the authored set and concurrent leases is capped at sixteen ids and trims back
to eight as soon as leases release. A rapid three-generation morph whose live
intermediate plus new target would exceed eight deliberately snaps to the old
target before starting the next leg. IndexedDB remains authoritative, so an
evicted source can be validated/prepared again and a missing or version-stale
derived bake rebuilt off-thread rather than forcing a synchronous cold bake on
playback.

Whether a valid DE exists at all — and how fast it can be marched — turns on
**conformality**. For an invertible affine map with linear part `M`,
`dist(p, f(A)) ≥ sigma_min(M) · dist(f⁻¹(p), A)`, where `sigma_min` is `M`'s
smallest singular value: an EQUALITY for a conformal map (rotation/reflection
plus uniform scale), and a genuine but progressively looser LOWER bound as a
map's per-axis scales pull apart (anisotropy). That is exactly why
`analyzeSurfaceSystem` gates eligibility the way it does — the sigma_min
bound is exact for conformal maps, so an all-conformal system marches at full
step; conservative for anisotropic ones, so the tracer only backs off its
step size rather than risk piercing the surface; and intractable for
nonlinear variations, which have no closed-form inverse for any bound to be
stated in terms of — so a system using variations is ineligible outright
(one exception below), alongside one whose maps don't contract
(Hutchinson's condition for the attractor to exist in the first place, and
for the descent to terminate). A
system extending into 4D is not a disqualifier but a route: it gets the
DE's 4D twin (two paragraphs down) instead of this 3D one.

The one exception is a **pure-fold map**: a map whose variation
list is exactly one active fold-family entry (`boxfold`/`spherefold`/
`mandelbox`) composes a genuine function `w·V(Mp + t)`, not a sum — unlike a
blend, which has no branch decomposition and stays ineligible forever — and
each fold is piecewise affine-or-conformal, so its inverse decomposes into
per-cell branches that are all sound to enumerate unconditionally (a dropped
cell intersection only shrinks a lower-bound term): 27 branches for
`boxfold`'s per-axis reflections, 3 for `spherefold`'s outer/inner/mid
pieces, 81 for `mandelbox`'s composition of the two. `spherefold`'s mid
branch — a unit-sphere inversion — defeats the "inverse maps expand, so
wanderers escape" argument the affine descent's terminals rest on, so every
candidate also carries a region floor, a certified bound on distance to its
own branch's output region, that catches the spurious never-escaping chains
the inversion would otherwise spawn. Because a fold map can leave dozens of
branches simultaneously in-sphere, the descent runs a width-12 frontier in
place of the affine ladder's four beam slots (see `surface-de.ts`'s module
doc for the full argument and measured numbers). Eligibility itself gates on
the composite Lipschitz bound `|w|·L_V·sigma_max(M) < 0.999` (`L = 1` for
`boxfold`'s isometries, `L = fR²/mR²` for the families carrying `spherefold`'s
inner branch — the classic ×4, and an authored length moves it), so a fold map
can read contractive in the editor yet fail the gate — and, the other way, a
small enough weight can rescue an expanding affine part. That same expression
is what the ESCAPE-TIME gate tests for EXPANSION — the complementary render
for fold maps that have no attractor to descend onto, described in
[controls.md](controls.md#panel-controls) rather than here — and since the
chain's 4D lift that complement holds in BOTH dimensions rather than only
where the system happens to be flat: `escape-de.ts`'s `analyzeEscapeSystem`
is the deliberate complement of `analyzeSurfaceSystem`, and
`src/distance/escape-de-4d.ts`'s `analyzeEscapeSystem4` the deliberate
complement of `analyzeSurfaceSystem4`
(the closing paragraphs of this section), so a fold that stops contracting has somewhere to go
whichever hyperplane it lives in instead of falling out of the mode when it
also reaches into `w`. A fold's own `mR` therefore sits on the seam between
the two renderers: lower it far enough and a Surface-mode IFS becomes an escape-time
set instead. The app discloses that rather than preventing it (the mode's
eligibility note names the different object), and the reach is narrow — of
every shipped system only **Mandelbox KIFS** can cross at all, at `mR` 0.478
against its default 0.500 (the fold-ratio sweep tabulated the rest: the
single-map escape presets would need `mR > fR`, outside the field's domain,
and every chain sits behind a box-fold link that expands at any ratio). The
shipped Fold Lattice preset's `mandelbox` + `linear` blend still reads "uses variations" under this rule. A pure-fold FINAL transform
is eligible too: the lens applies once, so its branches expand
into one round of root descents through the untouched cores
(`descendLens`), with no contraction gate — an un-iterated map needs none.
**Mandelbox KIFS** — twelve maps,
each exactly one fold entry — is the pure-fold showcase, and its preset
loads straight into Surface mode.

`src/surface/surface-material.ts` and the modules behind it are the GLSL
sphere-tracer, and it mirrors
`surface-de.ts`'s `estimateDistanceRefined` line for line — the same
symmetry-expanded inverse maps, sigma_min values, and bounding radii packed
into fixed-size uniform arrays (capped at 24 slots) instead of JS objects,
running the identical refined beam-descent loop per ray step. That mirror
is two compiled variants behind a `SURFACE_FOLDS` define — the
affine-ladder body unchanged, or a fold-frontier body mirroring the oracle's
`descendFold` — flipped by `setSurfaceSystem` in a rare, session-set-scale
program rebuild, never per frame. It is the same
CPU-oracle-to-GPU mirror discipline as `flame.ts` <-> `chaos-gpu.ts`: the
tested, dependency-free module is the source of truth, and the shader is a
hand-kept-in-lockstep port, not an independent implementation. Unlike the
flame/solid renders, there is no accumulation to converge, so the mode reuses
their `RenderSession` enter/exit/first-frame-gate machinery but with a
no-op worker stub in place of a real one — the tracer's one render call
against the live camera IS the first frame, and every orbit/zoom afterward
just repeats that same call, exactly like the solid render's raymarcher
re-running each frame against its density grid, only here against an
analytic field that has no convergence to wait on.

The app passes schedule and xaos state to eligibility analysis and to the
selected 3D or 4D builder before choosing a presentation engine. An inverse
refusal with either construction is terminal — falling through to an
escape/bulb forward core would ignore B or the graph and render a different
object. Otherwise the existing route remains in force: plain 3D affine systems
naturally use GLSL, fold/fold-lens 3D prefers compute, every 4D IFS prefers
compute, and their established fragment fallbacks remain available where that
system class has one. Each engine prices its physical records across A,
supported B and symmetry-expanded emitters. Xaos has its own 24-state ceiling
on both engines, with one state per active recursive map or base emitter. B
uses inverse records and leaves the shade and graph slots to A and the
emitters. Null/zero-depth schedules and absent/all-one xaos rows keep their
classic source and packed bytes exact.

Two speedups shave that per-ray cost without touching the oracle
discipline. The march hands its own acceptance epsilon to the DE as an
early-out **cutoff** (part 1): the descent stops the moment its bound is
provably below the hit threshold — at or above the cutoff the returned value
is the full-descent result bit for bit, so step sizes never drift, and a
value-exact twin exit fires unconditionally once the running min reaches the
depth-0 sphere floor. That acceptance epsilon is itself pinned to the
full-resolution frame in every tier: the interaction
preview tier (`render-tier.ts`) used to scale it down with its own smaller
buffer, and at a fold system's coarse rungs that epsilon crossed the fold
DE's loose-but-valid plateau band (region floors read as low as 0.13 DE/D
near fold faces), rendering whole box-face shells as phantom geometry — a
preview may coarsen sampling, never acceptance. And an
**empty-space-skipping grid** (part 2): on every 3D surface-session enter, a
dedicated worker runs
`src/distance/surface-grid.ts` — pricing each cell with a per-system estimator
(`surfaceGridEstimator`: the PLAIN one for fold systems, matching
what the fold GLSL tracer itself marches and measured ~1.5x cheaper with
near-identical floor quality, REFINED for affine) at the centers of a 64-cube
ceiling over the traced sphere, cutoff `cellRadius`, each cell storing the
descent value minus the cell half-diagonal, floored into f32 so quantization
can never round a bound upward. A fold build can still cost up to ~40x an
affine one at the same resolution, and the offline exporter's per-keyframe
await turns an unbounded build into an export stall rather than mere
background heat, so the worker times a measured pilot z-layer first and lets
`pickSurfaceGridResolution` downshift through a 64/48/32 ladder to fit a
3-second budget — floored at 32 rather than skipped outright, since a coarse
grid still beats gridless marching on exactly the systems expensive enough to
need one. Because distance fields are 1-Lipschitz, that stored floor is valid
from ANYWHERE in the cell, so the march samples the uploaded 3D texture
(NEAREST — interpolating neighbors' floors would not be a bound) before paying
a descent: a floor above the pixel epsilon is simultaneously a no-hit proof
and a safe stride. The grid is a session-scoped pure enhancement — latest-wins
by request id across session boundaries, no sync fallback (a lost worker just
means gridless, correct, slower marching), no 4D twin (the live rotor/slice
would invalidate a precomputed cube every frame) — and the offline exporter
awaits the build per surface keyframe so frame-exact clips never depend on how
fast the worker finished. Measured on SwiftShader at identical poses:
settled-frame trace time -13% on the default system, -8% on the void-poor
Menger sponge, with grid-vs-gridless frame diffs statistically identical to
run-to-run noise.

The same picture carries one dimension up (built on the 4D surface DE
spike's measured GO verdict). `src/distance/surface-de-4d.ts` is
`surface-de.ts` with four coordinates: the sigma_min inequality is
dimension-free, so the whole descent transfers verbatim; the singular values
need a deterministic cyclic-Jacobi eigen-solve where 3D had a closed form;
and the kaleidoscope rides the same sector SWEEP as 3D's (the expansion-to-sweep
swap lifted one dimension up: the descent turns each
chain point through the kaleidoscope's sectors instead of storing a composed
matrix per copy, so symmetry order costs descent time rather than slots),
leaving slots input maps 1:1 against the same 24-slot cap 3D uses, at any
order.
Those mat4-sized slots did start at 16, because in the DEFAULT uniform block
24 of them would have claimed 192 of the 224 fragment uniform vectors WebGL2
merely guarantees; moving the per-map arrays into a std140 uniform
BLOCK — 2688 bytes of a guaranteed 16KB, budgeted separately from the default
block — put the 24-map **24-cell** presets in reach and left the cap a
question of per-ray descent cost rather than uniform space. That cap is now
the GLSL FALLBACK's alone: the compute route's maps wire is a runtime-sized
storage buffer, so the record limit splits by engine in BOTH dimensions —
`SURFACE_COMPUTE_MAX_MAPS = 48` (`surface-de-gpu.ts`, one dimension-free
constant) on the compute route (the 48-map hyper-Menger presets and a
40-record scheduled Menger document surface there, compute-only past 24),
the GLSL tracers' 24 unchanged for their fallback arms, and the
maps-uniform probe keeps its fixed 24. What the app
marches is never the full 4D attractor but its
`w = sliceCenter` SLICE. A certified 4D DE lower-bounds slice distance for
free — distance to a subset only grows — but the spike measured the plain
bound reading as ghostly bulges near off-slice structure (structure close in
4D but not on the slice), traced 100% to shallow, barely-escaped sibling
certificates; `estimateDistance4Refined` spends one extra Hutchinson level
on exactly those certificates at fold time, which measurably eliminated
every ghost (0.0% ghost hits on all slices measured) while preserving
validity. `src/surface/surface-material-4d.ts` mirrors it under the same
lockstep-oracle discipline, with one live-view difference from every other
4D render: the SO(4) rotor and w-slice arrive as per-frame uniforms — a
rotation is an isometry, so the marched field is just
`DE4(rotorInv · (p, w0))` and step sizes, normals, and validity survive
untouched — meaning the pose stays exactly as live as the camera (tumble,
Shift-drag, and slice sweeps all keep working inside the mode). Flame/Solid-4D
instead hold the pose fixed within each accumulation because changing it
invalidates accumulated content, then restart once at a settled manual endpoint.
Since the 4D compute cut the same
estimator ALSO lives in `src/distance/surface-de-gpu.ts` as the compute
kernel's fourth core (`core:"affine4"`), and PLAIN 4D surface sessions
(symmetry order 1) prefer `src/surface/surface-compute.ts`'s WebGPU
renderer wherever an adapter exists — the rotor/slice ride every frame
spec (`view4`, re-read from the same scene state `setSurface4View`
maintains), so the live-pose discipline survives the seam — leaving
this fragment tracer as their fallback arm (`?surfacegl` / no adapter /
device loss). Kaleidoscope 4D stays HERE by measured verdict: the WGSL
sector sweep ran ~35x slower than this tracer's at order 6,
the same shape-keyed routing 3D uses between its affine and fold
classes.

That slice has a **thickness**. At the shipped default of 0 it is
the zero-thickness hyperplane described above, value for value. Above 0 the
query stops being the point `(p, w0)` and becomes the SEGMENT spanning
`|w - w0| <= h`, so the mode renders the projected shadow of a SLAB
`A ∩ {|w - w0| <= h}` rather than a cross-section — the same contract, one
dimension of the query thickened: a conservative lower bound whose zero set
is exactly "the segment meets the attractor". It works because affine maps
take segments to segments, so the descent carries one extra 4-vector (the
segment's half-extent, moved by each inverse map's linear part alone) and
every `|q| - R` ball certificate becomes a segment-to-centre distance; the
beam, the validity slots, the refined certificates, the terminal bound, the
sphere floor and the final-transform lens are all structurally untouched.
The extent GROWS down the descent — inverse maps expand — but only as fast
as the chain's contraction shrinks (`chainScale · |e| <= h`), so a slab
certificate sits within `h` of the point certificate it replaces and the
bound never degenerates. The slider is deliberately capped at half the
attractor's w-support: a sphere tracer stops at the first surface, so an
unbounded thickness would render only the projection's outer silhouette —
which is what SOLID mode already is. What the slab buys over Solid is
analytic detail with no grid ceiling, and the interesting regime is
thin-to-medium.

The escape-time complement carries up with it, and almost none of
it is new algebra. `src/distance/escape-de-4d.ts` is `escape-de.ts` over 4D
points: everything structural about the chain — cycling rather than chaining,
the per-link `+ p`, the bailout test after every link, the single shared
scalar derivative with its `+ 1` floor, the choice between the linear `r/dr`
and the Böttcher `0.5·r·ln r/dr` — is stated in norms and scalars, so it
transfers verbatim, and the module IMPORTS every constant and link code from
its 3D twin rather than restating them: what a chain IS has one definition
across both dimensions, and only the five maps' arithmetic widens (to
`variations4.ts`'s, anchored bit-exactly at `w = 0`, so a lifted 3D chain's
`w = 0` slice is its 3D object to the bit and the tests pin that with exact
equality rather than a tolerance). The map that gains most is `qsquare`,
whose 4D form is the DEFINITION and whose 3D form is the restriction: its
local factor `2|q|` stays EXACT rather than heuristic one dimension up,
because quaternion norms multiply on the whole algebra and not merely on the
3D subspace. That the lift buys anything is measured rather than assumed:
the 4D chain's own sheet swept both ways of leaving the hyperplane and found
a `w` ROTATION keeping only 52-61% of the `w = 0` slice's set while still
drawing 16% of its rays at `w0 = 1.2` — roughly half of every offset slice is a
genuinely different cut — where a `w` TRANSLATION merely erodes the same
object (94-98% containment, and a blank frame by `w0 = 0.8`), which is the
case for authoring a 4D chain as a rotation through `w` rather than a shift
along it. Three things the 3D chain has are refused here, each for its
own reason. A `bulb` link is refused because `bulb-de.ts`'s refusal is
dimension-independent — triplex numbers are ℝ³ with a spherical-coordinate
product and have no fourth component, so the lifted `bulb` carries `w`
through untouched, honest for the chaos game and useless to an estimator
whose `dr` is meanwhile being multiplied by `8|y|⁷` computed on the other
three — and such a system stays on the flat 3D path, where the carried axis
never moves. A nonzero kaleidoscope TWIST is refused because a double
rotation's fundamental domain is not a wedge, so there is no sector
retraction to fold the query into; the wedge itself generalizes cleanly, as
`foldQueryIntoSector4` folds any of the six coordinate planes — `w`-planes
included, which is exactly what the 3D gate turns away — and stays
1-Lipschitz and an isometry per sector, so the marching ball never moves.
And the SLAB is refused at every thickness, for a reason stronger
than the one that makes `surface-de-4d.ts`'s `slabExact4` refuse sphere
folds: a forward orbit has no branch enumeration at all, so a segment
straddling a box fold's wall becomes a bent polyline in a single step, and
the session clamps the slice thickness to zero rather than degrade into a
silently wrong image.

A 4D escape session is COMPUTE-ONLY, and by the shipped precedent rather
than as a shortcut: the fragment 4D tracer deliberately carries no fold GLSL,
an escape chain is fold-shaped by nature, and there is no
forward-orbit GLSL there either — so `surface-de-gpu.ts`'s `core:"escape4"`,
the first kernel core that is both 4D and FORWARD (it takes the rotor
prologue and the `GpuMap4` maps layout from the descent cores, and the params
scalars and colors-only hit-info from `core:"escape"`), is the only thing
that renders one. Entry is refused with the reason when no adapter is
available, and a mid-session compute loss exits the mode with a toast,
exactly as a fold-shaped 4D session does, rather than handing the frame to a
tracer that would draw a different object. The two wrappers the surface
render composes over its estimators — the ground plane and the balloon —
lifted in the same session, and both turned out to be decisions rather than
algebra. The ground plane
needed no new shader text at all — the march classifier and the shade entry
are already shared across every core — so it is a params block, a struct
splice and a deleted throw; the floor is an ordinary 3D plane under the
drawn slice, and the app anchors it at the origin with the FULL 4D visible
radius so it does not slide as the slice scrubs. The balloon
SLICES THEN INVERTS: the marched ray already lives in the sliced 3D space,
so the inversion stays a 3D operation on the marched point and the echo is
the inversion of exactly what is drawn, and the reading a user gets as the
slider scrubs, object and echo moving together. The explorer follows the same
dimensional-reduction-first rule: it PROJECTS THEN INVERTS the
displayed 3D point, with the source point's rotor, w-ramp and soft-slice weight,
through the full 4D ball, centred where the pose displays the 4D origin
(`balloon-ball.ts`, the one sphere every renderer shares). Projection of a 4D
inversion would echo a different object; a pose-adjusted projected ball would
make its normalized radius pulse during tumble. Likewise, inverting in 4D and
slicing the result would draw a DIFFERENT slice (`I₄({w = w0})` is a 3-sphere,
not a hyperplane; the two agree exactly at `w0 = 0` for this origin-anchored
ball). The 3D union bound then applies word for word, which is the point of
stating the surface semantics that way: a 4D estimate lower-bounds the 4D
distance, which is at most the in-slice distance, so it is a valid bound for
the slice. The balloon reaches
no FORWARD-ORBIT session in either dimension — a filled solid's interior
reaches the ball's centre, so its echo would swallow the camera — while the
floor, being a plane rather than a shell, survives there and is the
escape-time mode's classic look. That split is about the OBJECT, not the
dimension, which is why the floor ended up with no gate at all.

## Render workers & cross-origin isolation

Two of the app's three on-demand renders — the fractal-flame still and the
solid voxel view; the surface render, covered above, traces its frames
workerless and only borrows one for the optional empty-space grid
(`surface-grid-worker.ts`) — each run in a dedicated Web Worker
(`flame-worker.ts` / `voxel-worker.ts`) so hundreds of millions of
chaos-game iterations never touch the main thread. The workers are thin
`postMessage` glue around plain-Vitest-testable session state machines
(`flame-worker-core.ts` / `voxel-worker-core.ts`).

A third worker, `cloud-worker.ts`, generates the live point cloud
itself — the PRIMARY interactive view, not an on-demand still, so it runs from
boot rather than being entered/exited from the panel. Its shape differs from
the flame/voxel workers as much as its purpose: no session state machine
streaming chunked partial results, just a single one-shot request → response
(`cloud-worker-core.ts`'s `generateCloud`, computed fresh per call), with the
at-most-one-in-flight / latest-wins pump living on the main thread in
`cloud-generator.ts` rather than in the worker. The rAF coalescer
(`regen-scheduler.ts`) still fronts it — collapsing a drag/slider burst to one
request per animation frame — and the other surviving piece of that
main-thread era, the
allocation-free hand-inlined chaos-game recording loop, now runs inside the
worker's `generateCloud` instead of synchronously on the main thread; together
the two bound staleness to about one generation behind the live state, no
matter how fast the input events arrive.

Transport is postMessage transfer, never SharedArrayBuffer: unlike the flame's
tone-map, which re-reads its shared histogram buckets every frame, a cloud
result is consumed exactly once — uploaded to the GPU and discarded — so
there's nothing repeated for a shared buffer to pay for. And because the live
cloud IS the app, unlike the optional flame/solid overlays, `cloud-generator.ts`
carries a permanent fallback — the very same `generateCloud` run on the main
thread, in a task of its own — for when the worker can't be created, fails to
load, or crashes, so a dead worker degrades to janky-but-correct rather than a
dead app. Boot's first generation deliberately runs there too, at once, not as a
fallback but by design, so first paint already shows a
cloud instead of a blank frame behind a worker round-trip.

The flame worker's transport has two flavors:

- **SharedArrayBuffer (fast path)** — when the page is cross-origin isolated,
  the main thread allocates two SAB-backed display-resolution histogram slots;
  the worker downsamples into them alternately (a double buffer) and each
  update crosses as a scalars-only notification. The main thread tone-maps a
  live view of the shared buckets itself, so exposure/gamma/vibrancy sliders
  re-render instantly with no worker round trip.
- **postMessage transfer (fallback)** — without isolation the worker tone-maps
  and transfers a display-resolution RGBA image per update, exactly the
  original design.

Isolation needs `Cross-Origin-Opener-Policy` + `Cross-Origin-Embedder-Policy`
headers, which GitHub Pages cannot send. In dev, Vite's server sends them
natively (see `vite.config.ts`). In production, a hand-written service worker
(`src/app/sw/sw.ts`, built via vite-plugin-pwa's `injectManifest`) composes the
Workbox precache with a COOP/COEP response rewrap in a single fetch handler —
one handler because only the first `respondWith` on an event wins, and cache
hits must be rewrapped too or isolation would break exactly when offline. A
first-ever visit necessarily loads before any service worker controls the page,
so `register-sw.ts` reloads such a page once as soon as the worker claims it
(and never again — a sessionStorage marker prevents loops where isolation can't
work, and the app then simply stays on the transfer fallback). The service
worker lives in its own tiny TypeScript program (`src/app/sw/tsconfig.json`)
because its WebWorker lib conflicts with the app's DOM lib.

The reload is not free, though: anything the in-page session did inside
that window is lost unless it already lives somewhere the reloaded page
reads back on its own. The scene document does — `persist.ts` writes
every edit into the `#v1=` hash and `fractal-viewer:scene` localStorage
as it happens, so the reloaded page's boot restores it verbatim — but
`AppState.renderMode` does not, because it is session-only by design
(`state-model.ts`): a first-visit user who picked a Flame-group preset, or
switched render mode by hand, inside the reload window used to come back
in the Points explorer with no trace of the choice, because the restore
is a plain scene load and the preset's render-mode hint never re-fires.
`registerServiceWorker` takes an `onBeforeIsolationReload` hook and has the
reload — never the update reload below — wait for it, with any throw
swallowed, since isolation matters more than the carried state.
`scene-navigation.ts`'s hook first lets a scene still on its way arrive: until then its camera, its 4D
turn and its renderer are nowhere to be saved, and it came back in Points
under the last scene's camera. It waits as well for a Surface entry that still
asks for a WebGPU adapter, since the app reads Points until the answer. A
camera still gliding arrives at once. The hook then flushes the debounced edit
session, so the hash holds the CURRENT document rather than whatever survived
the save delay, and writes the live render mode, whether Surface still has to
frame the object, and whether a link's view was still untouched, through
`isolation-handoff.ts`'s `saveIsolationHandoff`: a one-load-wide sessionStorage
bridge, distinct from but riding alongside the loop-guard marker above, that the
next boot reads back with
`consumeIsolationHandoff`'s read-and-clear — so no later,
unrelated reload can re-arm a stale mode — and applies it once the boot
cloud and the camera framing have settled. The same fix moves registration
earlier too: a page that wants the isolation reload now registers immediately
instead of waiting for `load`, because that load is disposable anyway,
so the sooner the worker claims it and the reload fires, the smaller the
window in which interaction can be lost; an already-isolated page keeps
the original `load` timing, since it never reloads at all.

Neither everyday local surface forced that window open.
`npm run dev` never reaches this code path at all — `register-sw.ts`
registers no service worker in dev, which gets COOP/COEP natively from
Vite's dev-server headers instead (above). `npm run preview` sends the same
headers (Vite takes them over), so its pages never reload either, and on a local
server without them the window is real, unthrottled localhost timing, gone
between registration and reload before a person — let alone a script — could
act inside it. `scripts/isolation-reload.verify.mjs` is what actually closes
that gap: it serves the production build over a plain static server with no
COOP/COEP (`scripts/lib/unisolated-server.mjs`) and deliberately delays
`sw.js`'s response, widening the reload window on demand so an action taken
inside it — like the render-mode switch this bug lost — can be reproduced and
checked deterministically instead of by timing luck.

A later deploy's worker no longer takes over an already-open tab uninvited —
it waits, since `skipWaiting()` now only runs once a page posts the worker a
`SKIP_WAITING` message. `register-sw.ts` detects that waiting worker (at
registration, via `updatefound`, and via a `registration.update()` check
whenever the tab becomes visible again) and the app shows the dismissible
"new version" banner; reloading is the user's choice, applied by posting
`SKIP_WAITING` and reloading once on the resulting `controllerchange`. An
ignored banner costs nothing — the old worker keeps serving the old precache,
so the old build's content-hashed chunk URLs (the flame/voxel/cloud workers)
can no longer 404 mid-session. If another tab accepts instead, the remaining tabs
get the same banner via the replaced-controller path.

## GPU accumulation backend

Accumulation itself — not just display — is backend-pluggable: a
`FlameAccumBackend` seam in `flame-accum-backend.ts` lets the flame worker
session drive either the CPU chaos-game loop (`accumulateFlame`, unchanged)
or a WebGPU compute-shader backend, chosen per render behind a
`navigator.gpu` capability check (on phones too, since the on-device
validation passed), with CPU as the universal fallback and the ground truth
the GPU path is measured against. The WGSL kernel and its pure packing/
dispatch-planning/histogram-conversion layer live behind
`src/chaos/chaos-gpu.ts` and its `chaos-gpu-*` parts (dependency-free and Vitest-tested); `src/flame/
flame-gpu-backend.ts` drives it from inside the worker behind the
`FlameAccumBackend` seam. The kernel is a line-for-line WGSL port of
`accumulateFlame`'s inlined stepping logic (same transform pick, affine/
variation/symmetry math, escape-reseed, final-transform lens, color walk),
diverging only where GPU execution forces it: f32 instead of f64, and many
independent per-chain PCG32 streams instead of one mulberry32 orbit — so its
output is a statistically indistinguishable render of the same attractor, not
a byte-identical one.

That distinction is pinned by a standing statistical-agreement harness: a
dev-only benchmark/comparison page (`src/app/gpu-bench/flame.html`) and its headless
runner (`scripts/gpu-flame-bench.mjs`, `npm run bench:gpu`) accumulate the
same system on both backends from the same seed-class and check the CPU/GPU
renders agree within measured thresholds, exiting non-zero if they don't —
the same page also doubles as the phone-benchmarking path, since it works
interactively over the LAN like any other dev page. The `gpu-agreement`
workflow runs it on SwiftShader after every merge into `main` that can reach it,
with conservative import-graph selection over both dimensional halves, and whole
every night. A change that cannot be judged gets everything. A short production
backend check precedes agreement. No merge and no deploy waits for it: whoever
changes a kernel runs it on a real graphics card before. The selector, the
agreement thresholds, partition history and timing measurements are documented in
[GPU agreement CI](gpu-agreement-ci.md).

The local unsharded runner keeps a 20-minute stall deadline per completed
scenario; CI shards have a 45-minute whole-shard cap under a 55-minute job
guard.
Surface runs retain their separate 30/60-minute waits. Missing WebGPU or an
empty shard cannot pass. The scenario list includes a
"variation zoo" (3D and 4D) that enables all twelve classic variation types
across three maps plus a final-transform lens, so every hand-written WGSL
variation formula — not just the handful the showcase presets use — is
compared against `variations.ts`/`variations4.ts` every time; a separate
"fold zoo" (3D and 4D) pins the three-member Mandelbox fold family
(`boxfold`/`spherefold`/`mandelbox`) against the same oracles. vitest
separately pins the WGSL switch's case numbering to `KERNEL_VARIATION_INDEX`
statically. See `docs/flame-gpu-accumulation-spike.md` for the original
spike's go/no-go decision and measured numbers.

Agreement is necessary but not sufficient — a render that matches the CPU
oracle can still have its tab OOM-killed or thermally throttled under
sustained load on a memory- and heat-constrained phone. That survival check is
a separate on-device soak: `scripts/gpu-flame-soak.mjs` attaches to the phone's
live Chrome over the DevTools Protocol (`adb forward` + `connectOverCDP`) and,
alongside `adb shell`, samples the app's own backend/clamp/error notices,
`/proc/meminfo` MemAvailable (the real OOM oracle — `performance.memory` can't
see the GPU storage or MAP_READ staging buffers), SoC temperature, and a
low-memory-killer / device-lost logcat scan while you drive a full-res render
by hand over the LAN. The soak run (arm valhall, Android 10) passed cleanly:
minutes of continuous GPU accumulation with no thermal/memory kill, the GPU
path running _cooler_ than the CPU fallback it offloads, and — the device's
`maxStorageBufferBindingSize` binding at 256 MiB — a graceful limit-guard CPU
fallback once supersampling pushes the histogram past that ceiling
(`flame-gpu-backend.ts`).

The 4D flame render takes the same GPU path: `src/chaos/
chaos-gpu-4d.ts` lifts the kernel one dimension — 4x4+translation affines,
the `variations4` registry, the 20-coefficient rotor+camera projection, the
four `FourDRenderColor` modes, and the soft w-slice's fractional weights
carried through the integer histogram as a x256 fixed-point factor —
mirroring `accumulateFlame4` the way the 3D kernel mirrors `accumulateFlame`.
Both kernels share one driver (`flame-gpu-backend.ts` over
`flame-gpu-resources.ts`'s program-parameterized setup), one worker loop (`runChunk` drives 3D and 4D sessions alike through
the same `FlameAccumBackend` seam and GPU-failure ratchet), and one resident
display-downsample pipeline (the filter is linear, so the 4D buckets' extra
fixed-point factor just divides out on readback). The gpu-bench page's 4D
scenarios pin it against `accumulateFlame4` across all four color modes and
both slice states.

Point-space tiling rides that paired route in both dimensions. Only an active
plan builds a specialized kernel: binding 7 retains the existing emitter
float table and appends an aligned 16-float plan header plus clip, finite
root/matrix/directory data or lattice cell/CDF data; binding 8 is then the
32-byte-per-chain credit/cursor/diagnostic state. Keeping that state separate
preserves the established 32-byte 3D and 4D orbit-chain wires and both Params
layouts. Off and refused plans compile the literal historical kernel source
and retain the old binding layout and buffers byte for byte.

The specialization replaces only the plot color/deposit arm. Orbit stepping,
xaos/emitter draws, scheduled post-word and final lens run once before
canonical membership; selected images never feed back. In 4D the finite or
lattice action occurs on raw xyzw before projection. Structural, transform,
radius, height, position and uniform colors remain source-owned, while w-ramp
and soft-slice weight are recomputed from each raw image. Balloon remains an
upstream legality refusal, so no tiled kernel can deposit an echo.

The lattice proposal CDF is transferred as strictly increasing endpoint and
mass high/low-16 pairs, all exactly representable in f32, with a final endpoint
of 2^32 and at least one integer tick per proposal. Selection and importance
correction use the same quantized mass; the packer rejects any non-finite f32
wire value. The largest finite splat is F4's 1,152; x256 weight quantization
makes the largest weight add 294,912, and the additional x256 color factor
makes 75,497,472, both safely within one u32 atomic add before the existing
emulated-u64 accumulation. The packed lattice bound is below 740.

Targeted agreement on verified Mesa Intel Iris Xe passed every scenario-owned
noise bar: finite 3D MAE 0.0065 / density TV 0.0163; minimum-scale lattice 3D
MAE 0.940 / TV 0.0375 (threshold 2); the F4 chamber 4D fixture MAE 0.000657 /
TV 0.00636; and minimum-scale lattice 4D MAE 2.790 / TV 0.0471 with near-zero
signed bias (threshold 5).

The extended Iris matrix also passed maximum-scale lattice 3D (MAE 0.132 / TV
0.0154), an excluding analytic clip with both histograms exactly empty, and a
single legal emitter + xaos + schedule + final-lens composition (MAE 0.00695 /
TV 0.00523), keeping the real emitter prefix and appended plan live together.

## Save-PNG readiness

`still-export.ts` decides, for each render mode, what a Save-PNG press is allowed to
capture and when. The rule is simple to state and was not always followed:
Save-PNG's arm is the render mode's, full stop. A render that has not
produced its picture yet is waited for behind the export modal
(`planPngExport`'s `awaitReady`, disclosed and cancellable) rather than
silently swapped for the explorer's — `scene.captureFrame` is reached by
being in points mode and by nothing else.

The bug this replaced is worth keeping on record because of how easy it was
to trigger by accident. Each render arm used to read `renderMode === X &&
session.hasFirstFrame` and fall through to the point cloud whenever that
gate failed. The Export-size select reached that fall-through on purpose:
changing it restarts the flame session, so picking 2x or 4x and pressing
Save right away found the flame gate still false and downloaded the
explorer's point cloud instead — at the flame's own camera framing, not the
export size just chosen. The fix routes all three arms through one shared
`planRenderWait`, so no arm can restate (or misstate) the rule, and no
future arm can offer a wait/rough-save action by copying a neighbour that
forgot to wire it correctly.

Flame's wait is not merely a startup gap: it waits for the accumulation
actually meeting its budget, because the flame canvas IS the export, and the worker's finishing chunk
re-filters the histogram adaptively where every progressive frame in
between uses the fixed-radius filter — a mid-accumulation PNG is a
categorically coarser picture, not merely an earlier one. Solid and Surface
wait only for their first frame, because both produce their export at
capture time by re-tracing rather than by reading an accumulator.

The flame wait carries a second exit besides Cancel: "Save now (rough)",
which restores the "save what's on screen" behaviour the old fall-through
bug used to provide by accident — offered only where the wait is genuinely
long (the accumulation budget scales with export area, so 4x multiplies it
by sixteen). It is flame only, because Solid's wait is the voxel grid build
with no partial result to deliver.

The rough-save press latches, and is honoured only once `hasFirstFrame` —
which is the feature actually being "wait for the first frame instead of
the whole budget". Without that latch, a press landing in the Export-size
restart gap would deliver the PREVIOUS session's canvas at the PREVIOUS
session's size: the same class of bug the fix above closed, reopened
through a new door. Ties go to the budget — the wait loop re-checks
readiness before honouring a rough-save press — so a press that the
finished render beat to the line gets an ordinary toast rather than one
labelled "rough".

### The gate

`scripts/flame-export.verify.mjs` (not an npm script — it asserts what a
downloaded IMAGE contains, which no unit test reaches; run
`npm run build && npm run preview &` first, then
`node scripts/flame-export.verify.mjs https://localhost:4173`) is the
executable half of this section.

It saves a POINTS reference and a converged FLAME reference from one pinned
camera and then asks of every later PNG only which of the two it is closer
to — mean absolute difference over a 64x64 grayscale downscale. A
comparison rather than a tuned "is this smooth" heuristic, and exactly the
question the bug above was about. Blobs are read through a
`URL.createObjectURL` hook, each stamped with the moment it appeared, so the
second assertion — did the PNG land only once the accumulation FINISHED —
is answerable at all. It runs on SwiftShader, where the flame takes its CPU
backend and the quality slider is pinned to its 1M floor.

SOLID's phase asks the same question of the TRACE instead — its
`#solidProgress` reads 0% until the worker's grid lands — because the
explorer RE-SEEDS its chaos game on every mode switch, so a points reference
does not survive one. Measured: the two distances came out 5.1 vs 5.1 when
the image test was tried there.

A last phase asks where the subject sits. The flame used to be accumulated for
the view beside the open panel, and its canvas is the export, so every PNG,
clip and thumbnail had the subject half a panel (150 px) to the left. It is
accumulated for the centered view now, and only slid on screen.

MEASURED at the fix: 16/16 on the fixed build, and on the pre-fix build 6
failures naming every symptom. Phase 2's 2x save right after the
Capture-size restart came back the POINTS EXPLORER at 1640x1080 — distance
3.4 to the points reference against 13.5 to the flame, and the SIZE was
right, which is how it evaded notice. Phase 3 pressed at 5% and saved at 5%.
Phase 5's Save on solid's entry landed with its readout at 0%. Neither flame
wait was disclosed at all. That run also killed the report's open "the 2x
restart is failing outright" hypothesis: the 2x session converges fine, so
the export was racing a first-frame gap, not a broken render.

## Why this split?

Putting the IFS math, color mapping, presets, RNG, orbit camera, and state
reducers in pure modules means the parts worth testing are tested with fast,
deterministic unit tests and no WebGL context.

The same holds inside `src/app/`. What needs a real browser to mean anything is
how a picture looks, what a graphics card does and how the page feels: the gates
(`docs/gates.md`) are for those. The app's own logic does not need one, so it
does not wait for one.

### What goes into a module of its own

`main()` makes the parts of the app and connects them. It holds them, gives each
what it needs and passes on what each reports. That is wiring, and running the
app is enough to check it. As soon as a piece of code decides something,
remembers something from one call to the next, or keeps time, it goes into a
module of its own:

- A class with private fields, or plain functions where there is nothing to
  remember.
- What it needs from the app is handed to it when it is made: named functions,
  and of the big objects only the methods it calls (`Pick<FractalScene, …>`). So
  a test can give it a scene, a clock and a worker of its own.
- What it has to say comes out through functions it was given (`onFinished`,
  `onLeft`). It never reaches back into `main()`.
- Its tests stand beside it and run without a browser. Where one cannot be
  written, the module still ties a decision to something that only a browser has:
  take the two apart.

`surface-session.ts`, `surface-motion-block.ts` and `evolution-lab.ts` are
examples. A question to ask of every change to `main.ts`, `ui.ts` or `scene.ts`:
which unit test fails if this is wrong?

This was not a rule at first. The docs said that the browser side is "kept thin
and verified by running the app". Nothing checked the first half, and the second
let everything in `main()` go without tests. Three times parts of it were taken
out, and each time it grew back, because nothing held the result: 1,506 lines on
9 July 2026 and 7,569 on 16 August; 7,433 two days later and 10,919 on 31 August;
16,545 on 24 December. No step was large: half of the commits that touched the
file added twenty lines or less. But twenty lines are always easier to add where
all the variables already are than to a module that first has to be given them.
In the end a fault went live that a unit test would have shown: one kind of
session left a variable behind, and scenes with placed lights stopped drawing
after it (`surface-session-facts.ts` in `docs/modules/app-surface.md`).
`scripts/source-size.test.ts` holds the sizes now.

### The parts

A renderer takes a shape, its look and a view, and gives a picture. So the project
has five parts that draw, and none of them uses another. What two of them need
belongs to neither: it is a part of its own, named for what it is. That way a part
can be split off with its tests, a change reaches only what builds on it, and no
code has to be written twice.

| Part       | What it is                                                                                   |
| ---------- | -------------------------------------------------------------------------------------------- |
| `shape`    | what a scene is made of: maps, variations, bodies, tilings, lenses                           |
| `look`     | how it looks: colours, palettes, finishes, patterns, light, backdrop                         |
| `view`     | where it is seen from: the camera and the turn in 4D                                         |
| `chaos`    | where points land: the chaos game, on the processor and in WGSL                              |
| `bounds`   | how strongly the maps shrink, and the ball that every point stays in                         |
| `distance` | how far a point is from the shape: on the processor, in WGSL and GLSL                        |
| `browser`  | what a renderer gets from the browser: the graphics card, pauses, pictures                   |
| `points`   | the renderer that shows the points themselves                                                |
| `flame`    | the renderer that counts points per pixel                                                    |
| `solid`    | the renderer that counts points per voxel                                                    |
| `glass`    | the renderer that grows glass on the shape                                                   |
| `surface`  | the renderer that traces rays to the shape                                                   |
| `examples` | the ready-made scenes                                                                        |
| `remix`    | blends, varies and invents scenes                                                            |
| `app`      | all around it: the saved scene, the panel, the timeline, and what ties each renderer to them |

Each part is a folder of `src/`, and its tests are in there with it. The notes on its
modules are in `docs/modules/`, in the document with the part's name. `scripts/parts.ts`
says which others each may use, and `scripts/parts.test.ts` holds that, tests
included. A part calculates: it knows no package and no web page. The files that do
need the browser, such as those that draw, are named in `eslint.config.mjs`.

The graphics comparisons share Vite's `src/app/gpu-bench/` directory. The
part check assigns their comparison code to Flame, Glass or Surface and
allows all three to use the common runner and the ready-made scenes. Entry
pages supply the fixtures that need the app, including Glass's edited scenes
and Surface's saved Pearls views. Only the entry pages and their fixture
builders use the app.

**How it came about.** On 29 December 2026 the owner asked why Flame needs things
that belong to Surface. It did not need Surface: the distance estimate describes
the shape and only carried Surface's name, and the choice of a palette stood among
the settings of the whole app. Sorted by what each file is, 58 of 4,078 links
between source files crossed a border, and 25 of the test files did. All of them
were sorted out within the day, in one of four ways, and a new one is best solved
the same way:

- What two parts need went down to the part that it describes. The palette choice
  is about the look, the direction of the light and a 4×4 matrix are plain
  geometry (`vec.ts`), the ball around the maps is a bound (`balloon-ball.ts`).
- The settings of a renderer stand in a file of that renderer (`surface-params.ts`,
  `solid-params.ts`, `points-style.ts`), and `state-model.ts` puts them together to
  the scene. Glass's are part of the look (`glass-settings.ts`), because ready-made
  scenes set them too.
- Where a renderer asks something of the app, it says what in a type of its own,
  with only the fields that it reads, and the app hands it over.
- A test case that needs two parts stands with the upper one. That is why the
  ready-made scenes are tested in four files: `presets.test.ts` looks at what they
  say, and `chaos-game-presets.test.ts`, `surface-de-presets.test.ts` and
  `escape-de-presets.test.ts` at what each engine makes of them.

On 30 December each part got its folder. Before that, `src/fractal/` held what is
calculated and `src/app/` all the rest, so that each renderer lay in both.

A file that renderers share does not carry the name of one. The chaos game on the
graphics card was called `flame-gpu*`, and Glass took its kernels from there; it is
`chaos-gpu*` now. The `surface-de*` files in `distance/` keep their name: the surface
in it is the fractal's, not the renderer that is called after it.

**Splitting a part off.** `npm run part:alone flame` shows that it can be done: it
copies Flame and the parts that it takes something from to an empty place, checks the
types there and runs the tests. All five renderers pass that. Flame's own code takes
from six parts (`shape`, `look`, `view`, `chaos`, `bounds`, `browser`), its tests from
`distance` and `examples` too, and it needs no package. On 30 December 2026 the app
took 12 names from it, besides starting its worker. To publish it as a package, or to
give it a repository of its own, there would still be to do:

- **A build.** The imports name files without their ending. A bundler finds them, Node
  and the browser do not.
- **A package for the shared parts**, as soon as a second renderer is published. Else
  each would bring its own copy of them.
- **The comparison with the graphics card.** Its pages stand in `src/app/gpu-bench/`,
  some of them take scenes and settings from the app, and `npm test` does not run them.
- **The rules**: `eslint.config.mjs`, `scripts/parts.ts` and the limits below hold for
  the whole project and would have to be set up there again.

The borders are held by a test and not by the compiler. TypeScript could do it, with a
project for each part, but then each part would need two, because its tests may use more
than its code does, and all of them would have to say again what `scripts/parts.ts` says
in one table.

### What holds for the whole project

A change can be fine for what it is meant to do while the project as a whole gets
worse. In the four days after files got a size limit, 25 to 29 December 2026, those
over 1,000 lines went from 35 to none. In the same days the files that import each
other in a circle went from 12 to 80, because only the first number was looked at.
So these limits are held together, in every test run and in the linter. They judge
the project, not the change: one that goes over a limit makes room in the same
pull request, in the part it works on or in any other.

| What                                                                     | On 29 December 2026 |    Limit | Held by                          |
| ------------------------------------------------------------------------ | ------------------: | -------: | -------------------------------- |
| Lines of code in a file                                                  |     996 at the most |    1,000 | `scripts/source-size.test.ts`    |
| Files of a part with a package or the page that are not listed there     |                none |     none | `eslint.config.mjs`              |
| Files with Three.js that are not among the drawing files listed there    |                none |     none | `eslint.config.mjs`              |
| Circles of files that load each other                                    |                none |     none | `scripts/project-limits.test.ts` |
| Circles of files that import each other, types included                  |        one, 8 files | that one | `scripts/project-limits.test.ts` |
| Exports that nobody uses                                                 |                none |     none | `scripts/project-limits.test.ts` |
| Names that a file passes on for another                                  |                 629 |     none | `scripts/project-limits.test.ts` |
| Files and names that are taken, or replaced in a test, and not there     |                none |     none | `scripts/project-limits.test.ts` |
| Links between parts that may not use each other, tests included          |                none |     none | `scripts/parts.test.ts`          |
| Code inside functions of more than 200 lines of code                     |               19.8% |    20.5% | `scripts/project-limits.test.ts` |
| Code in blocks of ten lines that are in two places, 3D/4D twins left out |                8.3% |       9% | `scripts/project-limits.test.ts` |

The two shares have some room, so that a small change rarely meets them. When one
falls well below its limit, the test asks for a lower limit. Raising one is for the
owner to decide. `scripts/source-measures.ts` says how each is counted.

How they develop, and what has no limit because a number alone cannot judge it, is
looked at after every 25 merged pull requests: [the health check](health-check.md).

**Where a shared type belongs.** There were 16 circles, all of types, and 15 of
them had one cause: a type stood in a file that lies above the files that need it.
Mostly that was the file that passes on the parts of a module family
(`variations.ts`, `morph.ts`, `chaos-game.ts`, `evolution-candidate.ts`), and the
parts imported it from there. So:

- A type that several files share stands in the lowest of them, or in a file
  below them all: `types.ts` for the words that every part uses,
  `surface-de-gpu-context.ts` for what the kernel builders are given.
- No file passes on names of another: an import names the file that defines the
  name. Until 30 December 2026, 156 lists passed on 629 names, so that a family
  had one import path. Whoever took a name there depended on everything behind it.
  Without them a change to one source file reaches 90 of the 491 test files in the
  mean and not 107, and 29 files instead of 54 reach more than half of them.

**The circle that is left** is Surface's drawing: `surface-scene.ts` and the seven
`surface-scene-*.ts` files with the functions of its one class. They work on the
57 changeable fields of that class, so each of them needs its type. Moving the type
would only hide that. It opens when the fields get owners of their own.

### Ownership review across 3D and 4D

The comparison starts at `be91b0d4` and ends at `e50ed0a1`. Both revisions
use the file selection and TypeScript token count in
`scripts/source-size.test.ts`. Physical spans include comments and blank lines
from the declaration through its closing brace. Methods count method
declarations. Mutable fields count property declarations without `readonly`.

| Measure                                                   |    Before |     After |
| --------------------------------------------------------- | --------: | --------: |
| Physical lines in `main()`                                |     5,226 |     3,523 |
| Direct `let` bindings in `main()`                         |        24 |         9 |
| Mutable fields in `FractalScene`                          |        63 |        11 |
| Mutable fields in `SurfaceScene`                          |        86 |        57 |
| Of those, fields written by at least two external helpers |        35 |         7 |
| Methods in `Ui`                                           |       241 |       229 |
| Physical lines in `SurfaceComputeRenderer.runFrame`       |     2,515 |     1,127 |
| Production TypeScript files over 1,000 code lines         | 34 of 380 | 34 of 408 |
| Code lines in those 34 files                              |    96,397 |    90,275 |
| All production TypeScript code lines                      |   189,423 |   191,477 |

The same 34 files still exceed 1,000 code lines. They lost 6,122 lines
between them while production code grew by 2,054 lines overall. The five
files below have tighter limits. The largest remaining file is the 3D GLSL
tracer generator, `surface-material.ts`, at 9,739 code lines. Its emitted
shader length has a separate [link limit](surface-glsl-tracers.md). Both
tracers have since been split into the `surface-material*.ts` modules, each
below 1,000 code lines.

| File                 | Code lines before | Code lines after | New limit |
| -------------------- | ----------------: | ---------------: | --------: |
| `main.ts`            |             3,979 |            2,868 |     2,950 |
| `scene.ts`           |             3,771 |            1,284 |     1,350 |
| `ui.ts`              |             9,978 |            8,717 |     8,800 |
| `surface-compute.ts` |             5,804 |            4,654 |     4,750 |
| `persist.ts`         |             3,330 |            3,201 |     3,250 |

`surface-compute.ts` has since been separated further and is held to the
ordinary 1,000-line limit; [its record](surface-compute-renderer.md) says how.

**Renderer decisions.** `renderer-switch.ts` owns the requested mode, who can
leave it, and layout handoff. Each controller still knows when its own
worker, adapter or tracer response has expired. `RenderSession` owns the
handle and the first-picture latch. Three regressions exercise that division.

- `scene-navigation.test.ts` resolves a deferred adapter after a Points
  preset replaces the scene. The request cannot take over the new scene.
- `render-session.test.ts` throws during restart. The old handle terminates
  once and no handle survives the failed start.
- `surface-session.test.ts` distinguishes being able to draw from having a
  picture. Only a completed picture can repair a saved thumbnail.

**Where changes now belong.** The [editor modules](modules/app-document-ui.md)
handle Xaos matrix validation, asynchronous saved-source replacement and
gesture settlement outside the panel host. A late reply cannot release a
newer selection's mesh pins. `live-camera.ts` decides whether an arriving
cloud can move the camera. The owners of the drawing ([Points](modules/points.md),
[Solid](modules/solid.md)) can change grid placement or replay independently of the
other renderers. [Compute scheduling](surface-compute-renderer.md) can
change batch widths in both dimensions without changing device teardown.
[Document projection](#scene-persistence) can clear an absent field without
changing the portable codec or crossover policy.

**What stays shared.** The scene host owns the common camera, canvas and
capture projection because every drawing owner has to see the same viewport
during a save. The compute renderer owns submissions, cancellation and device
destruction because outstanding work can outlive a session. The seven
[shared Surface fields](surface-strip-pipeline.md) cover six installation
values and the Real light failure latch. The count covers direct writes to
`this.field` in production `surface-scene-*` helpers. It excludes mutations
inside textures, arrays and child objects.

Two concentrations remain visible. `Ui` still coordinates panel refresh and
holds the transform form's draft and 4D controls. Five of the nine direct
`let` bindings in `main()` belong to one Describe dialog, including the link
held while a user edits text. Those bindings have a shorter lifetime than
the scene, app state, axis projection and balloon sweep that use the other
four. Both are candidates for further isolation.

### Source size audit

The comparison starts at `0c43cb64` and ends where the stage's last module
split landed. Both use the file selection and TypeScript token count in
`scripts/source-size.test.ts`.

| Measure                                                    |         Before |          After |
| ---------------------------------------------------------- | -------------: | -------------: |
| Production TypeScript files over 1,000 code lines          |      34 of 408 |       0 of 723 |
| Files at exactly 1,000                                     |              0 |              0 |
| Largest file                                               |          9,739 |            996 |
| Special size limits                                        |             34 |              0 |
| All production TypeScript code lines                       |        191,477 |        198,294 |
| Of those, import and re-export lines                       |          7,896 |         12,064 |
| Physical lines in `main()`                                 |          3,523 |          1,073 |
| Direct `let` bindings in `main()`                          |              9 |              1 |
| Physical lines in `SurfaceComputeRenderer.runFrame`        |          1,127 |            382 |
| Module-level `let` bindings                                |             75 |             64 |
| Lines inside a repeated 10-line block                      | 20,651 (11.6%) | 19,750 (11.0%) |
| Import cycles at run time                                  |              0 |              0 |
| Cycles counting type-only imports (cycles / files in them) |         7 / 40 |        16 / 81 |

All 34 files came under 1,000, so no exception is retained. `shapes.ts` and
`sphere-inversion.ts` were already at 996 and did not change.

**The growth is mostly the price of splitting.** Production code grew by 6,817
lines, and import and re-export lines account for 4,168 of them. 315 files are
new. None is over 897 lines.

**Type-only cycles went up.** Neighbouring modules that were one file now
import each other's types. Nothing loads in a circle at run time. All but one were
opened afterwards ([What holds for the whole project](#what-holds-for-the-whole-project)).

| File (baseline)                    | Before | After |
| ---------------------------------- | -----: | ----: |
| `surface-material.ts`              |  9,739 |   100 |
| `ui.ts`                            |  8,717 |   952 |
| `surface-de-4d.ts`                 |  5,731 |   181 |
| `surface-compute.ts`               |  4,654 |   935 |
| `surface-de.ts`                    |  4,591 |   187 |
| `chaos-gpu.ts`                     |  4,053 |   165 |
| `surface-material-4d.ts`           |  3,968 |    28 |
| `control-spec.ts`                  |  3,291 |    79 |
| `persist.ts`                       |  3,201 |   485 |
| `main.ts`                          |  2,868 |   978 |
| `chaos-gpu-4d.ts`                  |  2,844 |   220 |
| `mesh-shapes.ts`                   |  2,266 |    59 |
| `variations.ts`                    |  2,196 |   656 |
| `morph.ts`                         |  2,162 |    92 |
| `state.ts`                         |  2,043 |    10 |
| `flame-worker-core.ts`             |  2,002 |   433 |
| `mutate-system.ts`                 |  1,958 |   228 |
| `voxel-material.ts`                |  1,939 |   438 |
| `flame-file.ts`                    |  1,891 |    18 |
| `presets.ts`                       |  1,815 |   294 |
| `evolution-snapshot-validation.ts` |  1,759 |   244 |
| `real-light-gpu.ts`                |  1,639 |   292 |
| `sphairahedron.ts`                 |  1,462 |   331 |
| `variations4.ts`                   |  1,413 |   695 |
| `surface-eligibility.ts`           |  1,395 |   358 |
| `chaos-game.ts`                    |  1,310 |   333 |
| `point-tiling.ts`                  |  1,307 |   802 |
| `scene.ts`                         |  1,284 |   864 |
| `flame-gpu-backend.ts`             |  1,209 |   360 |
| `real-light-copy.ts`               |  1,204 |   782 |
| `chaos-game-4d.ts`                 |  1,190 |   378 |
| `flame.ts`                         |  1,093 |   492 |
| `evolution-lab.ts`                 |  1,079 |   957 |
| `glass-compute.ts`                 |  1,002 |   741 |

**What holds behaviour.** The three session failures from the ownership review
keep their regressions: `scene-navigation.test.ts` and `render-session.test.ts`
are unchanged, and `surface-session.test.ts` only follows the scene's new
`surface` property. `persist.test.ts` is unchanged, so old links are read as
they were. The Surface WGSL digests and the flame slot strides are as before.
The Real light WGSL, Solid shader and Surface GLSL text is pinned by digests
recorded before those files were split, in both dimensions.

The supporting code outside this count has its own review in
[supporting-code-size.md](supporting-code-size.md).
