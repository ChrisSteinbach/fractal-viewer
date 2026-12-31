# `src/shape/` — what a scene is made of

Maps (3D and 4D), variations, bodies, meshes, tilings and lenses, and the subject
blocks that take the place of the maps.

- `affine.ts` — Euler-XYZ rotation matrix + TRS compose/apply, matched to
  Three.js conventions; owns the shared `multiply3x3`/`inverse3x3`/
  `isIdentityAffine`/`composeLinearAffine` arithmetic. `composeAffine`
  STAYS PRE-POST: its callers ask for the transform's own affine, while
  each engine applies `Transform.post` at its explicit post stage.
  `symmetryRotation` turns one copy of a kaleidoscope; the chaos game, the
  distance estimate, the GPU packer and the flame file all take it from here, and
  `affine4.ts`'s `symmetryRotation4` reproduces it on the planes without w.
  `decomposeAffine` is its exact inverse (QR: `T·R·diag(s)·U`, reflection
  on `scale[1]`, so a lifted flam3 2D post reads as `flame-file-coefs.ts`'s
  `decomposeCoefs` does): the panel's Post group edits a matrix-stored
  post through the pre-affine's channels with it.
- `affine4.ts` — 4D affine group (4×4 + translation), the
  `multiply4x4`/`composeLinearAffine4` twins and `liftPostToPost4`
  (upper-left 3×3, identity w row/column); `toTransform4` (lift 3D→4D),
  `systemIsFlat`/`systemPartsAreNonFlat` derive dimensionality.
  POST W-PLANE TERMS SHIPPED, NOT REFUSED: `WExtension.post`
  (`WPostExtension`: position/scale/rotation/shear in w) composes AFTER
  the lifted 3D post, `post4 = W · lift(post)` (`composePost4`), with its
  scale's identity 1, not the pre-affine's derived mean. Why ship: a post
  on a nonlinear map is absorbed by neither the pre-affine (the variations
  sit between) nor the final lens (never fed back), plane for plane in 4D
  as in 3D. Cost was document-only: every 4D consumer (chaos game, both
  flame packers' slot post block, the Surface descents and their WGSL
  `mapUnpost4`, escape chain) already read a general 4×4
  `post4`, so no frozen wire moved. A non-identity block makes the map
  non-flat (`wPostIsIdentity`); morph fades it against the identity;
  mutation carries it verbatim (no draws, so every stream is unchanged).
- `depth-lift.ts` — the depth lift's ONE definition (`types.ts`'s
  `DepthLift`, scene-level `{z?, w?}`): plot-time offsets that pop a planar
  flame into 3D/4D EXACTLY. z adds `z·(c − ½)`, `c` the flam3 color
  coordinate (its recursion is a one-axis affine IFS, so the palette becomes
  relief); w adds `w·(spread − ½)` for the producing BASE map's even spread
  (`derivedColorIndex`), exploding `A = ∪ fᵢ(A)` into one sheet per map.
  PLOT TIME, NEVER A MAP ROW: added after the post-word and lens, never fed
  back — a z row would ride the variation sum, where the 3D-radius warps
  couple it into xy and carried-z warps scale it by Σ|w| (Electric Sheep
  p90 2.68). So the head-on (xy) histogram is UNCHANGED hit for hit
  (asserted per genome by `flame-depth-lift.harness.ts` and by
  `flame-depth-lift.test.ts`). The w term is STATELESS (keyed on the base index)
  because the 4D kernel's 32-byte Chain4 has no spare word for a carried
  address coordinate. THE W PIN: a w-flat system on the 4D path only
  because of its lift (`depthLiftPinsW`: every map, post and lens w-flat,
  kaleidoscope w-free) has its maps' w rows zeroed in BOTH
  `prepareChaosGame4` and `packGpuSystem4` (`pinAffine4W`), so it steps at
  w = 0: `toTransform4` gives a flat map w scale = mean(|sx|, |sy|, |sz|),
  over 1 for typical genomes, and unpinned w grew to the escape wall and
  smeared the sheets into streaks (measured on the sheet before the pin;
  the bench's expanding fixture: pinned vs unpinned TV 0.43). A genuinely
  4D system keeps its own w and the sheet adds on top. Consumers: Points,
  Flame, Solid (3D and 4D, CPU and both WGSL kernels); a nonzero w is the
  fourth input to `systemPartsAreNonFlat`. SURFACE REFUSES: it traces the
  transform system's estimator, never plotted points, so it passes `null`
  to the flatness formula and the panel disables the section beside the
  reason. ABSENT MEANS CLASSIC: absent/all-zero is byte-identical (the
  walk gate is exactly the old `colorLUT`/`structural` one at zero),
  `authorDepthLift` removes the block at zero, `.flame` export drops it
  with a warning. Record: `docs/flame-interop.md` "Depth lift".
- `depth-inflate.ts` — the depth lift's INFLATE terms' ONE definition
  (`DepthLift.inflateZ`/`inflateW`, radians): tilt each map's OUTPUT out of
  the plane (rotation about the in-plane axis at `i·golden angle`, sign
  alternating; `inflateW` the same in the `(u, w)` plane), composed into
  the map's post-affine, so a planar genome gets genuinely 3D/4D dynamics.
  NOT exact — the orbit changes. A flat map's z (w) scale becomes
  `min(1, sqrt|sx·sy|) · min(1, 1/Σ|v|)` (the weight-sum divisor keeps
  carried-z warps bounded, the cap keeps an expanding affine ahead of an
  inverting warp from expanding depth); a flat LENS gets the pass-through
  `1/Σ|v|` — without it `.flame` import's `scale.z = 0` lens flattened every
  plotted point back onto the plane (the first sheet's z extent read 0 on
  most genomes). Applied to the document's maps at the top of BOTH
  dimensions' preparers and BOTH GPU packers (`inflateTransforms`/
  `inflateFinal` and their `4` twins), so every engine composes the same
  maps and no kernel or wire changed. The 4D z-inflation equals the lift of
  the 3D one (`depth-inflate.test.ts`). A nonzero `inflateW` is 4D content
  (`depthLiftIsNonFlat`) and leaves the w pin off (the posts are no longer
  w-flat). Surface refuses with the rest of the block. `.flame` export
  drops it with its own warning. Record: `docs/flame-interop.md` "Inflate".
- `inversion.ts` — sphere inversion's ONE shared identity:
  `inversionBallScale`, the Möbius factor `R²/(|c|² − r²)` that takes a
  ball to a ball exactly, returning 0 — "no information", so a caller's
  bound degrades conservatively — when the region swallows the centre.
  `signedInversionBallScale` keeps the sign for generalized balls (a ball
  holding the centre maps to a complement). It was written as the helper that the
  4D slab work and the balloon lift agreed to share, before a second caller
  existed. The balloon lift did not need it: it slices and then inverts, which
  keeps the inversion 3D, and the slab rides both terms untouched. The spherefold
  slab port that would use it stays refused on the slab work's own measurements
  (`slabExact4`), so that port is what is still owed.
- `polytopes.ts` — the corners and edges of the five 4D polytopes among the
  presets (whose maps are made from the corners), and `polytopeOf`: which of them
  a scene's maps make. A map belongs to a corner that it leaves in place, and a
  scene to a polytope while that holds for more than half of the maps and of the
  corners. So it still does after an edit or two, and a saved or linked scene is
  recognized like the preset. The corners must reach into w, or the 3D octahedron,
  which has six of the 16-cell's eight, would count. Of the menu's presets the five
  are recognized and the five others that start from the same maps; every other
  one is not (all pinned).
- `project4.ts` — SO(4) rotor→matrix + camera projection, `FourDView`,
  `sliceWeight`, `SLICE_GHOST_FLOOR` (`0.06`). Two centres: the view turns
  about the pivot, while signed w is measured from the raw bounds box's
  midpoint, the only point its `wSupport` amplitude is exact from.
- `rng.ts` — seedable mulberry32 PRNG, and `uniform`.
- `mesh-*` — the indexed meshes behind `ShapeSpec`'s mesh kind. A document
  carries only a stable id. `mesh-asset`
  (ids, input budgets, the prepared type), `mesh-catalog` (bundled geometry),
  `mesh-prepare` (ingestion and area CDF), `mesh-topology` and
  `mesh-intersections` (manifold, orientation and bounded self-intersection
  refusals), `mesh-bvh` (identity-cached triangles and tree), `mesh-query`
  (surface sampling, distance and sign beside their linear oracles),
  `mesh-registry` (catalog and local LRU, pins, source wire, and how every
  worker checks and installs the meshes of a message), `mesh-bake`
  (the conservative lattice, its wire, CPU sampler and atlas; the lower-bound
  proof is its header). One `PreparedMeshAsset` object is both the sampler's
  and the bake's source, and the BVH and bake caches key on that object.
  Bundled geometry skips the self-intersection proof. Object space is 3D, so
  there is no 4D twin here: each consumer embeds the shape.
  `mesh-sdf-atlas-cache` selects a scene's atlas. `npm run bench:mesh-sdf`.
- `shapes.ts` — the multi-system epic's shape library: ONE document-facing
  `ShapeSpec` vocabulary (flat posed-part list, max 8 parts — no
  recursion, GPU packers need fixed blocks; Tier-1 primitives + the
  parametric gear; its types stand in `types.ts`) with TWO evaluators so every consumer renders the same
  object: `shapeSdf` (exact f64 SDF oracle, conservative under the
  min/max fold) and `prepareShapeSampler` (uniform-by-volume, min-index
  overlap acceptance; intersect parts are SDF-only, it throws).
  `shapeSdfSource` emits per-spec baked-constant code from ONE scalar
  template in glsl/wgsl/js dialects — the js dialect EXECUTES the shared
  template in tests against the oracle; the GPU-side executable pin lands
  with the first shader consumer. `SHAPE_MARCH_SAFETY` (0.9) is the one
  marching factor every consumer shares; the gear sector fold's domain
  (tooth must fit its sector, or the field overestimates) is disclosed in
  the module doc. Measured worst Lipschitz 1.000000 on both reference
  shapes; `scripts/shapes.harness.ts` is the visual + extent proof. The
  vocabulary is deliberately 3D — each consumer decides its embedding
  (stated in the module doc under the parity rule). Consumers own their
  persistence, while `app/bundled-shapes.ts` is the ONE registry for the
  shipped authoring choices (canonical spec, stable UI kind, label/icon,
  and emitter/trap eligibility); imported non-catalog specs remain Authored.
  Catalog meshes are prepared lazily and their exact nearest/sign queries
  use a deterministic identity-cached BVH; Surface atlases contain only the
  active scene's canonical id set, preserving stable catalog dispatch while
  analytic scenes allocate and upload nothing. Two-scene cache proof:
  `docs/mesh-sdf-delivery.md`.
- `subject-variation.ts` — how a scene that is a Menger carve or a
  sphairahedron is varied and bred, 3D and 4D: its block changes, and the maps
  that it hides stay. A CARVE turns and shifts and is whole at every setting. Of
  a SPHAIRAHEDRON the heights change and the centre of the inversion sphere,
  which decides what part of the endless landscape comes to the front. THE RADIUS
  FOLLOWS, because it only scales the picture: the shape reaches
  `r² / (2 · away)`, and `away`, from the centre to the endless solid, is found
  by looking in 400 directions. That is up to 25 % off what Surface shows of a
  wild child, where the spread of sampled points was up to 126 % off: the farther
  out, the fewer there are. LOST, and drawn again: a centre inside the solid
  (the shape turns inside out), a shape that grows out of the ball Surface draws
  it in (19 of 366 before the rule), and a face 1000 times larger than the shape
  (a centre 0.000003 from a ball filled its tile with one plain color).
  IT WRITES A FIELD THAT IS ABSENT, which no other mutation does: the turn of a
  carve, the heights, and the centre's `w` in 4D. The panel writes those only once
  they are moved, and they are what such a scene is about. A bred child has each
  setting from one of its parents; whether it is finite goes with the first, and
  so does the size of a mixed shape. MEASURED, 360 children of the six
  sphairahedra: no empty tile, 0.74 to 1.22 of the parent's size. Sphere
  inversions stay out; the dialog refuses them on opening.
- `types.ts` — type vocabulary: `Transform`/`Transform4`, `Affine`/`Affine4`,
  `ShapeSpec` and its parts, `VariationFn`/`VariationFn4`, `Bounds`/`Bounds4`,
  `WExtension`, and `Vec3`/`Vec4` passed on from `vec.ts`. It imports only what
  lies below it (`vec`, `rng`, `mesh-asset`, `surface-pattern`), so any module
  can take a type from it; `VARIATION_TYPES`/`COLOR_MODES`/
  `FOUR_D_COLOR_MODES`/`SYMMETRY_PLANES` const arrays (single source of
  truth). `Transform.post`/`Transform4.post4` are optional general affines,
  applied after the variation sum and before symmetry; ABSENT MEANS
  IDENTITY, and the 3D→4D lift embeds the post with w untouched.
  `Variation` adds only type-owned optional fields: fold radii; julian/
  juliascope/curl params; `bipolarShift`; `pdjA/B/C/D`; and
  `rectanglesX/Y`; `rings2Val`, `radialBlurAngle`, `perspectiveAngle/Dist`;
  `superShapeRnd/M/N1/N2/N3/Holes`; `parabolaHeight/Width`,
  `waves2ScaleX/ScaleY/FreqX/FreqY`, `disc2Rot/Twist`; `flowerPetals/Holes`,
  `blobLow/High/Waves`, `ngonSides/Power/Corners/Circle`, `fan2X/Y`,
  `pieSlices/Rotation/Thickness` (defaults flam3's initializer: 0/0,
  0/1/1, 5/3/2/1, 0/0, 6/0/0.5).
  Shared resolvers own every absent default; bipolar shift, all PDJ
  coefficients and every batch-2 parameter default to 0, rectangles' cell
  to flam3's 1, super_shape to flam3's initializer (rnd 0, m 0, n1 = n2 =
  n3 = 1, holes 0). Uniform fold size remains the transform affine's job.
- `variations.ts` — the `VARIATIONS` catalog (a total record, one warp per
  type, in catalog order) and `composeVariations`. What it composes is in
  `variation-params`, `variation-families`, `variation-folds` and
  `flam3-variations`. The vocabulary, wherever each piece lives:
  104 append-only types: 99 flam3 names (all of flam3
  3.1.1's) with its formulas,
  plus project-only `boxfold`/`spherefold`/`mandelbox`/`qsquare`/`bulb`.
  The measured five are frozen as follows (`r=hypot(x,y)`): bipolar is
  `(.5/π·ln(A+/A-), 2/π·wrapπ(.5·atan2(2y,r²-1)-π·shift/2))`,
  `A±=r²+1±2x`; diamond is `(x/r·cos(r),y/r·sin(r))`; ex uses
  `a=atan2(x,y)`, `u=r·sin(a+r)^3`, `v=r·cos(a-r)^3`, then `(u+v,u-v)`;
  PDJ is `(sin(a·y)-cos(b·x),sin(c·x)-cos(d·y))`; rings binds the LIVE
  COMPOSED pre-affine x translation `tx`, with `d=tx²+1e-10`,
  `R=fmod(r+d,2d)-d+r(1-d)`, output `(yR/r,xR/r)`. The finite extensions
  are also frozen: bipolar replaces only non-positive `A±` by `1e-30`,
  diamond/rings return planar zero at `r=0`, and curl keeps its EPS divisor.
  `resolveBipolarShift`/`resolvePdjParams` are the shared zero-default rules.
  Batch 1 (ids 25..30) is frozen as flam3 3.1.1 writes it: fisheye
  `R=2/(r+1)`, output `(R·y, R·x)` — SWAPPED, flam3's quirk, kept; waves
  binds the LIVE composed pre-affine `c10=m[0][1]`, `c11=m[1][1]`,
  `c20=tx`, `c21=ty` and is `(x+c10·sin(y/(c20²+1e-10)), y+c11·sin(x/
(c21²+1e-10)))`; gaussian_blur draws angle then FOUR uniforms (radius
  `Σ-2`), blur angle then radius — five and two draws, the order the GPU
  lanes mirror; rectangles is `(2⌊x/X⌋+1)X-x` per axis with 0 passing the
  axis through (`resolveRectanglesParams`, default 1); cylinder is
  `(sin x, y)`. None has a pole. Batch 2 (ids 31..36), flam3 3.1.1
  verbatim, `r=hypot(x,y)`: hyperbolic `(x/r/(r+1e-10), y/r·(r+1e-10))`;
  rings2 `dx=val²+1e-10`, `R=r+r(1-dx)-2dx·int((r+dx)/(2dx))`, output
  `(xR/r, yR/r)`, with `int` as x86 truncates (`flam3IntCast`: out of range
  is INT_MIN — the default look at val 0); eyefish `2/(r+1)·(x, y)`,
  UNswapped; radial_blur `g=w·(Σ4 uniforms-2)`, `ra·(cos,sin)(atan2(y,x)+
spin·g)+(zoom·g-1)·(x,y)`, bound to its own weight `w` and returned over
  it (four draws); perspective `t=1/(dist-y·vsin)`, `(dist·x·t,
vfcos·y·t)`; exponential `e^(x-1)·(cos πy, sin πy)`. Finite extensions:
  hyperbolic/rings2 planar zero at `r=0`, perspective planar zero where
  `dist=y·vsin` (all of it at the default dist 0). `resolveRings2Val`,
  `resolveRadialBlurParams` (`spin/zoom=sin/cos(angle·π/2)`) and
  `resolvePerspectiveParams` (`vsin=sin(angle·π/2)`,
  `vfcos=dist·cos(angle·π/2)`) are the one definitions of the defaults (all 0) and the precalcs; the random generator and the mutation wildcard skip
  perspective, whose default is a constant map (PDJ's reason). Batch 3
  (ids 37..42), flam3 3.1.1 verbatim: noise `(x·U₂·cos 2πU₁, y·U₂·sin
2πU₁)` (two draws, angle first); super_shape `θ=m/4·atan2(y,x)+π/4`,
  `k=((rnd·U+(1-rnd)r)-holes)·(|cos θ|^n2+|sin θ|^n3)^(-1/n1)/r`, output
  `k·(x,y)` — ONE draw, taken even at rnd 0 and at the pole, planar zero at
  `r=0`, `resolveSuperShapeParams` the one definition of the defaults, the
  precalc (`pm4=m/4`, `pneg1N1=-1/n1`) and flam3's parser clamp of rnd to
  [0,1]; fan `dx=π(c20²+1e-10)`, `a=atan2(x,y)` (flam3's swapped
  precalc_atan) stepped `∓dx/2` by C's `fmod(a+c21,dx)>dx/2`, output
  `r·(cos a, sin a)`, bound live from `PreAffineCoupling` like rings/waves;
  power `r^(x/r)·(y/r, x/r)`, planar zero at `r=0` (flam3 NaN, and the
  limit is direction-dependent); bent doubles negative x and halves
  negative y; cross `(x,y)·√(1/((x²-y²)²+1e-10))`, no pole. Batch 5
  (ids 43..49; batch 4 is still open, ids follow shipping order), flam3
  3.1.1 verbatim: cosine `(cos πx·cosh y, -sin πx·sinh y)`; popcorn
  `(x+c20·sin(tan 3y), y+c21·sin(tan 3x))`, bound live from
  `PreAffineCoupling`; parabola `(h·sin²r·U₁, w·cos r·U₂)`, two draws,
  height first, default the zero map (so the random generator and the
  mutation wildcard skip it, PDJ's reason); waves2 `(x+sx·sin(y·fx),
y+sy·sin(x·fy))`, default the identity; disc2 `t=rot·π·(x+y)`,
  `r=atan2(x,y)/π`, `((sin t+cosadd)r, (cos t+sinadd)r)`, with
  `resolveDisc2Params` the one definition of flam3's `disc2_precalc`
  (`sinadd/cosadd = sin/cos twist - 1`, scaled by `1+twist∓2π` past ±2π);
  secant2 `w·x`, `w·(1/cos(w·r) ± 1)` (+ where the cosine is negative) and
  arch `a=U·w·π`, `w·(sin a, sin²a/cos a)` — both bound to their own weight
  `w` (flam3's "non-standard" use), returned without it. Neither has an
  isolated NaN pole; an exact zero cosine overflows and reseeds. Batch 4
  (ids 50..55, shipped after batch 5), flam3 3.1.1 verbatim: flower `k=(U-
holes)·cos(petals·atan2(y,x))/r`, `k·(x,y)`, one draw, planar zero at
  `r=0`; blob `R=r·(low+(high-low)·(½+½sin(waves·atan2(x,y))))` — flam3's
  SWAPPED atan2 — output `(x/r·R, y/r·R)`, planar zero at `r=0`; ngon `b=
2π/sides`, `φ=θ-b⌊θ/b⌋` folded past `b/2`, `amp=(corners·(1/(cos φ+
1e-10)-1)+circle)/(r^power+1e-10)`, `amp·(x,y)`; fan2 `dx=π(x²+1e-10)`,
  `t=a+y-dx·int((a+y)/dx)` with `flam3IntCast` (overflowing at the default
  x 0), `a∓dx/2`, output `r·(sin a, cos a)` — sine first; pie slice
  `int(U₁·slices+½)`, angle `rot+2π(slice+U₂·thick)/slices`, `U₃·(cos,
sin)`, three draws, input unread. PRE_BLUR IS A STAGE, NOT A SUMMED
  TERM: `preBlurWeight` sums its entries, and both composers jitter the
  affine output by `g·(cos,sin)(2πU₅)`, `g=w(U₁+…+U₄-2)`, BEFORE every
  summed term reads it, wherever pre_blur is listed. A pre_blur-only list
  maps to the origin (flam3's empty sum). The random generator and the
  mutation wildcard skip it. Batch 6 (ids 56..63), flam3 3.1.1 verbatim,
  `r=hypot(x,y)`: rays `a=U·w·π`, `w·tan a·w/(r²+1e-10)·(cos x, sin y)`;
  tangent `(sin x/cos y, tan y)`; blade `ρ=U·w·r`, `w·x·(cos ρ+sin ρ,
cos ρ-sin ρ)`; twintrian `ρ=U·w·r`, `d=log10(sin²ρ)+cos ρ` (flam3's
  badvalue — NaN or past ±1e10, so the -∞ at sin ρ = 0 — replaced by -30),
  `w·x·(d, d-π·sin ρ)` — rays, blade and twintrian bound to their own
  weight `w` and returned with one `w` removed, each one draw; conic `k=
(U-holes)·e/(1+e·x/r)/r`, `k·(x,y)`, one draw taken even at the pole,
  planar zero at `r=0`, default (0, 0) the zero map (so the random
  generator and the mutation wildcard skip it, PDJ's reason); split flips
  y where `cos(x·xsize·π)<0` and x where `cos(y·ysize·π)<0`, default the
  identity; bent2 scales negative x by `bx` and negative y by `by`,
  default (1, 1) the identity; wedge_sph `ρ=1/(r+1e-10)`, `a=atan2(y,x)+
swirl·ρ`, `c=⌊(count·a+π)/(2π)⌋`, `a·(1-angle·count/(2π))+c·angle`,
  output `(ρ+hole)·(cos a, sin a)`, defaults 0/0/1/0, finite at the origin
  through flam3's EPS. `resolveConicParams`, `resolveSplitParams`,
  `resolveBent2Params`, `resolveWedgeSphParams` are the one definitions.
  Batch 7 (ids 64..77, flam3 var82..var95, in flam3's order), the
  complex-function family: `x + iy` through exp, log, sin, cos, tan, sec,
  csc, cot, sinh, cosh, tanh, sech, csch, coth, spelled as flam3 spells
  them (`log` = `(½ ln r², atan2(y, x))`; the quotients over `cos 2x +
cosh 2y`, `cosh 2y − cos 2x` and their hyperbolic swaps). Parameterless,
  draw-free; an exactly-zero denominator (and `log`'s origin) is planar
  zero. FLAM3'S `coth` QUIRK IS KEPT: `+sin 2y` makes it `coth(x − iy)`;
  the tests pin the other thirteen to an independent exp/log complex
  oracle and coth to the conjugate's. `COMPLEX_FUNCTION_VARIATION_TYPES`
  lists the fourteen once. None is a zero/constant map, so the random
  generator and the mutation wildcard roll all of them; the picker groups
  them as "Complex functions" with "Complex …" labels (`cos` alone would
  read as flam3's older `cosine`).
  Batch 8 (ids 78..86, flam3 var43/56/57/61/62/64/66/70/72, in flam3's
  order), the parameterless geometric warps: `square` (two draws, input
  unread), `boarders` (one draw taken before its branch; C's ties-to-even
  `rint` as `rintHalfEven`, which WGSL's `round` matches), `butterfly`,
  `edisc` and `elliptic` (elliptic coordinates about (±1, 0), focal
  radicands and `x/xmax` clamped where rounding crosses their bounds by an
  ulp), `foci` (= conj coth(z/2)), `polar2` (flam3's swapped
  `atan2(x, y)`), and `loonie`/`scry`, each bound to its own weight
  (`loonieVariationFn`, `scryVariationFn`; scry is returned over it, since
  flam3 never multiplies it in). Poles — boarders' lattice points on the
  shear branch, foci's `(0, 2kπ)`, the origin for loonie/polar2/scry, scry's
  negative-weight circle — are planar zero. The tests pin all nine to a
  literal transcription of flam3's C at three weights. None is a
  zero/constant map (square scatters, as pie does), so the random generator
  and the mutation wildcard roll all nine.
  Batch 9 (ids 87..93, flam3 var58/63/68/75/76/80/97), the light-parameter
  warps, each carrying flam3's raw parameters (absent ⇒ its
  `initialize_xforms` default; `resolveCellParams` … `resolveFluxParams`
  are the one definitions, imported by the 4D twin, morph, mutation, the
  editor, `.flame` I/O and the GPU pool): `cell` (`cellSize`, 1; flam3's
  int-cast cell index and its y negation kept; size 0 is planar zero),
  `escher` (`escherBeta`, 0; `z^(vc + i·vd)`, origin planar zero),
  `modulus` (`modulusX`/`Y`, 0; C's `fmod`, which JS `%` is —
  `modulusAxis` is shared; a zero half-width is 0, the band's closing
  limit, where flam3 writes NaN — so the default is the zero map and the
  random generator and mutation wildcard exclude it), `splits`
  (`splitsX`/`Y`, 0), `stripes` (`stripesSpace`/`Warp`, 0), and `whorl`
  (`whorlInside`/`Outside`, 0) and `flux` (`fluxSpread`, 0), each bound to
  its own weight (the circle `r = w` and the pole `(w, 0)` are planar
  zero). The tests pin all seven to a literal transcription of flam3's C
  at authored parameters and three weights.
  Batch 10 (ids 94..103, flam3 var59/60/65/69/71/73/77/78/96/98), the
  heavy-parameter warps, on batch 9's pattern (`resolveCpowParams` …
  `resolveMobiusParams` the one definitions; absent ⇒ `initialize_xforms`'
  default): `cpow` (`cpowR`/`I`/`Power`, 1/0/1) and `wedge_julia`
  (`wedgeJuliaPower`/`Dist`/`Count`/`Angle`, 1/0/1/0; flam3's
  `wedgeJulia_precalc` run in the closure) each take ONE draw per
  application, before any pole, so the stream shape never varies; `curve`
  (`curveXAmp`/`YAmp`/`XLength`/`YLength`, 0/0/1/1, lengths² floored at
  1e-20), `lazysusan` (`lazysusanSpace`/`Twist`/`Spin`/`X`/`Y`, all 0;
  bound to its own weight and returned over it, since flam3 adds the centre
  offset unweighted), `oscilloscope` (`oscilloscopeSeparation`/`Frequency`/
  `Amplitude`/`Damping`, 1/π/1/0 — flam3's fields are `oscope_*` and it
  READS both spellings but WRITES `oscilloscope_*`, as the importer and
  exporter do), `popcorn2` (`popcorn2X`/`Y`/`C`, 0), `separation`
  (`separationX`/`XInside`/`Y`/`YInside`, 0), `wedge` (`wedgeAngle`/
  `Hole`/`Count`/`Swirl`, 0/0/1/0), `auger` (`augerFreq`/`Weight`/`Sym`/
  `Scale`, 1/0.5/0/1; its own `weight` parameter, not the blend's) and
  `mobius` (`mobiusReA` … `mobiusImD`, all 0; Apophysis' `Re_A` … `Im_D`
  import too). Poles — cpow's origin and `power = 0`, wedge_julia's
  `power = 0` and its origin under a negative exponent, lazysusan's centre
  outside a non-positive-weight disc, mobius' zero denominator — are
  planar zero. mobius' default is therefore the zero map and the random
  generator and mutation wildcard exclude it. The tests pin all ten to a
  literal transcription of flam3's C at authored parameters, three weights
  and three draws.
  All Surface/escape/bulb/quaternion analyzers name these eighty-seven flam3-batch
  types when refusing them. Power maps remain escape-chain links.
  Fold authoring is still governed solely by `resolveFoldRadii`: defaults
  `mR/fR/wall=.5/1/1`, `mR∈[fR·1e-6,fR]`, wall 0 kept; classic params return
  the shared function and `sphereFoldLipschitz=fR²/mR²`. `triplexPow8`
  remains the trig-free White/Nylander form; triplex powers are not repeated
  squaring. `composeVariations(list, coupling)` binds rings, waves, fan and popcorn once,
  from `PreAffineCoupling` (`preAffineCoupling` / `-4`'s row-stride twin).
- `variation-catalog.ts` — the variation picker's vocabulary: a TOTAL
  `Record` over `VARIATION_TYPES` (group, one-line description of at most 14
  words, preview-only example), so a new variation without an entry fails
  to compile. EXAMPLES ARE PREVIEW-ONLY: params, a stand-in pre-affine
  coupling for the coupled warps, a `linear` companion for `pre_blur`, an
  xz slice for `bulb` and a tighter frame for `arch`/`secant2`. Adding from
  the picker still writes `{ type, weight }` alone (absent means classic).
- `variation-preview.ts` — thumbnail math, pure: a ±2 grid plus the unit
  circle pushed through `composeVariations` (the chaos game's own blend),
  seeded, non-finite outputs dropped, framed per tile on a quantile window
  and rasterized as 2×2 points colored by SOURCE position. Points, never a
  warped mesh, so tears and scatters need no special case. ±2, not ±1,
  because the folds are the identity inside the unit cube. The tile is a
  planar slice for both dimensions (`variations4.ts` agrees at `z = w = 0`);
  the triplex power's xy slice is honestly empty, so the catalog asks xz.
- `variations4.ts` — the `VARIATIONS4` catalog and `composeVariations4`:
  same 104 types, bit-exact at `w=0`; every exact-flam3 batch applies the
  identical xy form and carries z/w. Only arithmetic is twinned (in
  `variation-folds4` and `flam3-variations4`); resolvers, families and
  constants are imported so authored/default meaning cannot diverge.
- `variation-params.ts` — what an absent or out-of-domain parameter means:
  one resolver and classic value per parametric flam3 warp, the pre-affine
  coupling and the `pre_blur` weight. Read by both dimensions, the GPU
  packers, the editor and `.flame` I/O. The editor and Evolve read the
  asymmetric flam3 slider floors from `FLAM3_VARIATION_FLOORS`.
- `variation-families.ts` — the type guards and active-entry lists the
  composers and the analyzers' named refusals share; `isActiveVariation`.
- `variation-constants.ts` — `EPS`, `FLAM3_EPS`, `TWO_PI` for both
  dimensions.
- `variation-folds.ts` / `variation-folds4.ts` — the three project folds:
  lengths and `resolveFoldRadii` (3D file only), classic maps, builder.
- `flam3-variations.ts` / `flam3-variations4.ts` — flam3's parameterized,
  coupled and weight-bound closures. A classic instance lives beside its
  builder and the catalog lists that same object, so classic parameters run
  the catalog's own function.
- `vec.ts` — `Vec3`/`Vec4`/`Mat4`, the `clamp`, `lerp`, `smoothstep`,
  `wrapAngle`, `clone3` and `to255` helpers, and `lightDirection`, which turns a
  light's compass angle and height into the direction towards it. It imports
  nothing.
- `menger-twist.ts` — the twisted mod-Menger family's ONE vocabulary: the
  authored `mengerTwist` block (a `w` extension lifts to the 4D
  hyper-Menger and decides the scene's dimension), resolved
  sphere-inversion style; defaults are the reference construction
  itself. NOT AN IFS — the twist sits BETWEEN levels, no per-map
  composition closes. The estimators (`menger-de.ts`/`-4d.ts`) are the
  single-chain carve oracles, sound at every twist (isometry), step
  scale 1.0 measured; the 4D term is max-of-mins. ROUTED: the block is
  the scene's subject after the sphere-inversion one; tiling/trap
  refused, menger4 compute-only, bench-pinned fail=0 by the M9/M10
  legs, no orbit classifier. Nothing of the block compiles into either
  engine's program, so a continuous-motion Surface leg winds its twist in
  place. Record: `docs/twisted-menger-family.md`.
- `sphere-inversion.ts` — the family's ONE vocabulary: an authored
  form resolved to an explicit construction; bad values and unknown keys
  REFUSE, never clamp. The optional
  `sphereInversion` block persists VERBATIM (refused included), REPLACES the
  transform system as the subject; its arrangement decides the scene's
  dimension (`scene-dimension.ts`). `-de.ts`/`-de-4d.ts` twins: the
  TRANSPORTED CERTIFIED BOUND on the depth-D SEED ORBIT (never the limit
  set), step scale 1, the cutoff contract; f64 only, pinned by
  `sphere-inversion-oracle.ts`. SURFACE routes to bench-pinned WGSL
  `sphereInv`/`sphereInv4`; `SURFACE_SPHERE_INVERSION` (3D GLSL fallback)
  admits PER CONSTRUCTION (WebGL2's block). Native 4D and constructions
  past those caps need compute. Glass uses the signed `sphereInversion`
  transport for ball and shell seeds through depth 8, including the
  600-cell. Per-generation optical materials are read in Glass mode.
  The two cut-shell Vaults and deeper constructions use the formula skin.
  Kaleidoscope/lens/per-transform finishes DORMANT; tiling, balloon, trap,
  slab REFUSE. POINTS draws the same set; Flame/Solid REFUSE. CONTROLS:
  Scene / Look (`sphere-inversion-controls.ts`); replaced sections
  DISABLE. Record: docs/sphere-inversion-family.md + -gpu.md.
- `sphairahedron.ts` (+ `-de.ts`/`-de-4d.ts`/`-sample.ts`) — the
  SPHAIRAHEDRAL limit sets' ONE vocabulary — inversion in INTERSECTING
  spheres (sphairahedron.net-style), the third subject block after
  sphere-inversion and the Menger carve: an authored block (family ×
  moduli × the AUTHORED J) resolved to an explicit construction;
  out-of-region or unknown values REFUSE, never clamp, but a field the
  family does not read is IGNORED (a tetra keeps cube moduli harmlessly),
  and regions are OPEN — a threshold pair resolves, disclosed degraded.
  The region is NOT convex: morph midpoints resolve through
  `buildSphairahedron`, out-of-region intermediates render coherently.
  The estimator twins are the reference's pass-restart face scan,
  `tileSDF(folded)/|λ| · 0.2` with the fudge applied INSIDE the estimate
  and NO cutoff (λ is not monotone); the pass cap and fudge are BAKED
  numerics, never object parameters. Points draws by the sampler's TWO
  ARMS — the walk on finite constructions, the estimate's sign sweep on
  infinite ones (the family doc's Points section); the fold's last-move
  FACE is the color slot either way; Flame/Solid refuse at
  the mode doors; Surface routes to the bench-pinned WGSL
  `sphaira`/`sphaira4` with the `SURFACE_SPHAIRA` GLSL fallback (3D only;
  per-construction caps 6 faces / 8 terms / 2 pieces); Balloon, tiling,
  trap, slab and optics REFUSE; ground plane composes (the infinite
  families' limit set is their own parabolic fixed plane); NO camera
  refit (the Points cloud is an exact boundary sample). Presets on the
  `PRESET_SPHAIRAHEDRONS` side table carry the picker's PASTED J; the
  panel's moduli sliders scope DYNAMICALLY to the region interval given
  the other modulus. Per-face finishes author a DENSE list on the scan
  order (absent/null classic byte-identically; optics REFUSED; an edit
  RESTARTS; the finite flip re-orders the scan, so finishes re-map like
  the face colors). Record: docs/sphairahedron-family.md.
  WHERE IT LIVES: `sphairahedron.ts` the authored form, resolver and analyzer;
  `sphairahedron-geometry.ts` what a construction is, the inversion and the
  tile's distance; `-fold.ts` the fold evaluator and membership;
  `-construction.ts` wall systems, the ball solve and the infinite and
  finite geometry; `-families.ts` the family table, the open region and
  `buildSphairahedron`. None of the four imports `sphairahedron.ts`.
- `balloon.ts` — THE BALLOON: the sphere a scene is mirrored in, for every
  renderer, in 3D and 4D: the inversion, the margin on the radius, how far out a
  ray is followed, and the coordinate of the balloon's own palette. It needs
  nothing but points; which ball a scene has is `balloon-ball.ts`'s to say.
- `tiling.ts` — the ONE space-tiling vocabulary and resolver. The legacy
  finite arm stays `{group, clip?}`; mirrored affine-A1 repetition is
  `{kind: "lattice", cellScale, clip?}` with required finite
  `cellScale >= 1`, no core-authored default/max, `h = cellScale·R`
  from the core's certified origin-centred visible radius. The
  finite arm owns A3/B3/H3 and A4/B4/F4, their proven fold bound (32
  including jitter guard), roots and explicit-orbit test oracle; its estimate is
  `max(DE(fold(q)), clipDist(fold(q)))`. The lattice folds attractor-frame
  x/z in 3D and x/z/w in 4D with fixed work (resolution refuses an `h`
  or `4h` period the frozen f32 wire cannot represent);
  `tiling-de.ts` is the one-core-call CPU authority for all seven inverse/forward families and
  maxes the mandatory certified ball. Walls/seams are NEVER distance terms.
  `latticeFoldSource` is the ONE GLSL/WGSL floor-modulo emitter; code 7 + h
  reuse the 16-byte tail as `(7, h, 10R, 0)`; all seven WGSL and both GLSL
  wrappers are driver-qualified, with canonical resolver/full-radius seams.
  `lattice-march.ts` owns exact sphere∩attractor-y-slab intervals, probe/shadow
  membership, entry-relative fog, the shared carrier-source
  emitter and a bounded reference march against an EXPLICIT outer radius.
  THE CARRIER IS WIRED: the live lattice session marches only inside
  sphere(10R) ∩ slab(|attractor-y| ≤ R) on both engines/dimensions — the
  window never becomes geometry, shadow or AO, and the 8R→10R presentation
  stays ONE policy across every renderer, not a per-renderer lattice
  window. Renderer-only, real-Iris gated, not document state. The panel
  family is SPACE TILING (Scene / Look, every render mode): arm kind,
  analytic clip on either arm, lattice cell scale over the FROZEN 1.25–4
  range (default 1.5), per-mode edit timing disclosed beside the controls.
  An entirely unposed clip
  composition gets one shared per-entry pose from the folded-content fit
  (the bailout ball for forward families), never changing the document;
  any authored part pose preserves the whole composition. Routing resolves
  lattice blocks PER-ARM against each DE's authority radius (visible for
  the descents, bounding for the forward orbits — resolveTiling throws
  without it), refuses the empty-space grid (its floors bound the
  attractor, not the infinite mirror image), and frames the camera on
  the canonical cell (`latticeCameraFitBounds`).
  KALEIDOSCOPE COMPOSES in both dimensions: the nearest-copy theorem takes
  the already-symmetrized set as content; no commuting is needed. Source
  symmetry and schedule also govern the shared automatic clip fit.
  Point consumers preserve symmetry → schedule → lens → membership →
  images → 4D view → deposit, with unchanged bounded work and primary RNG.
  FINITE BALLOON COMPOSES: tile, slice/project, then invert the displayed
  set through its certified origin ball; lattice Balloon stays refused.
  Solid folds live in 3D (hierarchy off) and bakes before 4D projection
  (hierarchy kept, restarts from entry seed). Budgets, timing, backdrop and
  refusals live in the contract's consumer matrix. Absent/refused stays
  literal legacy; `scripts/tiling-symmetry.harness.ts` and its browser gate
  certify the widened combination without improving the core approximation.
  Finite WGSL wire is one
  live u32 in a 16-byte tail (12 zero pad; maxima 560 B/848 B). Bench-pinned
  on verified Iris and browser-gated by `scripts/surface-lattice.verify.mjs`;
  authoring and teardown gates are catalogued in the contract;
  `scripts/tiling-balloon.verify.mjs` gates all modes, both Surface engines,
  reload/export and held Points. The Flame proposal-CDF refusal's sheet is
  `scripts/flame-tiling-4d.harness.ts`. Full contract and proof:
  `docs/tiling-contract.md`.
