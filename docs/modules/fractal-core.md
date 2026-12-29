# `src/fractal/` — core vocabulary, affine algebra, chaos game, colour, presets

The dependency-free core's shared vocabulary: types, affine maps (3D and 4D), the chaos-game iterators, variations, colour and palettes, morph/mutation/random generation, presets and their side tables, shapes, and the sphere-inversion identity.

These entries moved word for word out of `AGENTS.md`'s Architecture section
when the file was split to fit smaller context windows. `AGENTS.md` keeps the
rules and a one-line index pointing here; the per-module verdicts, invariants
and measured records live in this file and the module's own header.
Each module's header comment and its subsystem doc remain authoritative where
they say more.

- `affine.ts` — Euler-XYZ rotation matrix + TRS compose/apply, matched to
  Three.js conventions; owns the shared `multiply3x3`/`inverse3x3`/
  `isIdentityAffine`/`composeLinearAffine` arithmetic. `composeAffine`
  STAYS PRE-POST: its callers ask for the transform's own affine, while
  each engine applies `Transform.post` at its explicit post stage.
  `symmetryRotation` turns one copy of a kaleidoscope; the chaos game, the
  distance estimate, the GPU packer and the flame file all take it from here, and
  `affine4.ts`'s `symmetryRotation4` reproduces it on the planes without w.
  `decomposeAffine` is its exact inverse (QR: `T·R·diag(s)·U`, reflection
  on `scale[1]`, so a lifted flam3 2D post reads as `flame-file.ts`'s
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
  WHERE IT LIVES: `chaos-game.ts` records the ordinary cloud and is the one
  import path. `chaos-game-prepare.ts` holds what a run works out once (plot
  policy, chi rows, the schedule table, symmetry, `prepareChaosGame`),
  `chaos-game-orbit.ts` the per-iteration reference (picks, `stepOrbit`,
  `plotPoint`, the warm-up, escape and re-fuse numbers),
  `chaos-game-emitters.ts` the emitters of both dimensions, and
  `chaos-game-tiled.ts` the bounded tiled Points recorder, which builds on
  `chaos-game.ts` and is imported by its own name. The tiled loop is its own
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
- `color.ts` — HSL→RGB and five color-mode palettes.
  `buildColorModeLUT`/`writePaletteRampColor` is the ONE ramp definition the
  explorer, solid render, and legend share (4D radius mode included).
  `writePositionColor` is the ONE custom-position definition `buildColors`
  and `accumulateVoxels` share. `fourDRenderColor` is the ONE dispatch from a
  Flame or Solid worker's palette and 4D color mode to its render color.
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
- `flame-look-morph.ts` — the non-geometry half of a continuous-motion
  timeline leg: palette + tonemap/estimator blend beside `lerpSystem`
  (which leaves colour to the app). Palettes blend as their shared 256×3
  LUTs, handed on as a 256-entry classic ramp (whose LUT is its entries);
  `"legacy"` (per-transform hue, no gradient) and `highlightPower`
  absent-vs-present are different code paths, so they SWITCH at t = 0.5
  rather than lerp. Endpoints by reference. Shared by 3D and 4D. Pure,
  tested.
- `morph.ts` — pure interpolation (`lerpSystem`): endpoint-exact at t=0/1,
  rotation lerped nearest-turn, transform-count mismatches fade surplus by
  weight, flat↔4D continuous via derived w-scale, kaleidoscope crossfade
  (identity tuple = order/plane/twist; that twist never interpolates; the
  CHAIN twist block does, `lerpTwist`, and so does the Menger carve's,
  `lerpMengerTwist`, whose absent rotation reads as that family's default
  and whose level count pops). Optional
  fold lengths lerp against their CLASSIC defaults; `Transform.post` lerps
  entrywise against IDENTITY. In both families both-absent stays absent.
  A variation list active on one side only fades against the other side's
  implicit `[linear 1]` (an affine map), never from nothing. Fading from
  nothing shrank a lens fade-in to 2% of the attractor's radius at t = 0.02;
  `variations.ts`'s `isActiveVariation` is the shared test. Whether two
  blocks are the SAME (a trap that glides rather than pops) is
  `canonicalJson`'s key-order-insensitive text, exported as the one such
  test (`surface-block-leg.ts` compares a leg's fixed fields through it).
  The nearest-turn rule, `nearestAngle`, is exported with a period
  (default 2π) for the same reason: `surface-look-morph.ts` turns the light's
  azimuth (360°) and the pentagrid floor's phases (1) and rotation (72°) by
  it rather than restating it.
  THE SET PATH (`setAdmissibleEnds`): a second policy for a SET renderer
  (Surface), the owner's accepted look for a Surface leg. A set renderer
  draws every active map's whole image, so the classic fades do not fade
  there. A weight-0 map pops in whole at the first intermediate sample, and
  a fold weighted against the implicit linear is a blend the IFS route
  cannot draw. It returns rewritten ENDS that `lerpSystem` runs between,
  or null when the classic path is unchanged. Each end draws exactly its
  keyframe's set. A map active at one end only grows out of a DUPLICATE of
  the other end's nearest active map, by translation with w included; a
  duplicate adds nothing to a union. A map affine at one end and a sole
  fold at the other takes that fold at its NEUTRAL lengths at the affine
  end: weight 1, a sphere fold's shell closed at its fixed radius, and a
  box wall `SET_PATH_NEUTRAL_MARGIN` (1.01x) past the map's image of the
  end's attractor bound (`SetPathBounds`, about the origin, priced only
  when a fold needs it). `fromSource`/`toSource` name each path map's
  keyframe map, for a caller that shades by the keyframes' own palettes.
  It refuses (null) on graph-directed rows or condensation emitters, where
  a duplicate is not nothing. Mirror flips and every other warp stay
  classic. Tests: `morph-set-path.test.ts`.
- `morph-variations.ts` / `morph-variation-params.ts` — the rules above are
  the whole morph's; `morph.ts` keeps the symmetry crossfade and re-exports.
  These two decide which entries of two lists correspond (pooled by type,
  the implicit linear of a one-sided list) and lerp every parameter through
  its classic value. A new variation parameter is added to both.
- `morph-maps.ts` / `morph-fields.ts` — a paired map field by field, the
  phantom padding and the final lens; xaos rows, emitter, w block, finish,
  pattern and post. 3D and 4D maps share them.
- `morph-blocks.ts` — the scene's subject and look blocks, and
  `canonicalJson`.
- `morph-set-path.ts` — `setAdmissibleEnds`, the set path above. It builds on
  `morph.ts` and is imported by its own name.
- `morph-lerp.ts` — blends of vectors, turns and values that may be absent. The
  blend of two numbers is `vec.ts`'s `lerp`.
- `mutate-system.ts` — one mutation child (`mutateSystemSeeded`): seeded
  nudge of every field, optional keys preserved; `wildcard` adds a structural
  kick: another warp in place of one, but a TURN of a map whose formula is the
  shape itself (the folds, `bulb`, `qsquare`). Clamps mirror slider spans, and a span WIDENS to include the source
  value (`clampFromSource`): a value outside it (Wood Grain's 33.6, a flat
  axis at 0, an imported `julianPower` of 5) is nudged from where it is, never
  further out, and an exact 0 scale or weight stays 0. Real domains
  (including `colorIndex`) keep a hard clamp. Any jitter-rule change
  bumps `SEEDED_MUTATION_ALGORITHM_VERSION`, whose doc comment lists every
  version's cause. PDJ is excluded from wildcard type swaps because its
  zero-default map is constant, but an authored PDJ still mutates.
  Quality-gated by `scoreSystem`. Drift and breeding never call it. Of a scene
  that is a Menger carve or a sphairahedron it varies the block, not the maps
  behind it (`subject-variation.ts`). The file is the seeded child (attempt
  gate) and the one import path: it passes on the version, the lockable domains
  and `mutateSphereInversionBlock`. The modules below hold the rules; a change to
  any of them is a jitter-rule change.
- `mutate-ranges.ts` — the jitter ranges and clamps that more than one rule
  reads, `clampFromSource` and `jitterWithinSpan`.
- `mutate-variations.ts` / `mutate-variation-params.ts` — one variation entry:
  which types jitter authored parameters, the fold lengths, and each family's
  arm. The order of the arms is the order of the draws. A new parametric
  variation gets its arm here.
- `mutate-fields.ts` / `mutate-domains.ts` — the per-field rules (scale axes,
  w block, finish, pattern), and what each lockable domain changes on a map.
- `mutate-structure.ts` — the wildcard kick: its swap pool, the turn for a
  shape formula, and the domain that owns it.
- `mutate-streams.ts` — the algorithm's version and its history, the lockable
  domains, the derived seed hash and the stream names. 3D and 4D maps share one
  draw sequence; the w block only adds `fourDExtension`'s stream.
- `mutate-subject.ts` — the carve and sphairahedron child, and the unseeded
  sphere-inversion block.
- `mutation-needs.ts` — what a child has to keep for Surface to go on drawing
  its parent's kind of shape: strength 1 for a lone Mandelbulb, even scales
  where a shape trap has geometry, and maps that shrink space go on shrinking it
  (`limitGrowth`). Asked per trait and from the parent alone, so a lock on one
  trait never moves another. MEASURED WITHOUT IT, over 90 scenes: the Mandelbulbs
  lost all their ordinary children, Fold Chain Gear all of them in Surface, and
  the KIFS scenes, whose maps stretch 0.912 of the 0.999 allowed, 20 of 21: with
  one map past the limit Surface takes the folds for a chain, which is an empty
  picture. Growth stops at `10^(-4/128)`, past which Surface leaves a smooth ball
  for detail, and not at the contraction limit. With it no scene has an empty
  tile and Surface refuses no child of a scene it draws.
- `palette.ts` — Iq cosine-gradient palettes (`buildPaletteLUT` → 256×3 LUT)
  - full-resolution `RampPalette` (`{kind:"ramp"}`, up to `MAX_RAMP_ENTRIES`),
    the authored AND imported form of Custom, plus the legacy 2–8-stop
    `CustomPalette` that older documents carry (decodes and renders
    unchanged; converted to a ramp only by an edit). `RampPalette.blend`:
    absent = classic nearest-entry (= flam3 step at 256 entries), `"linear"`
    = flam3 linear, baked into the LUT as each bin's exact mean
    (`buildLinearRampLUT`; verdict in `docs/flame-interop.md`).
    `PaletteSelection` = UI/state, `PaletteSpec` = worker/GPU wire,
    `resolvePalette` = bridge.
- `palette-ramp.ts` — the ramp editor's operations, pure: `seedRamp` (any
  named palette → 256 entries), `editableRamp` (legacy stops → ramp, at edit
  time only), adjust (hue/saturation/brightness/offset against a captured
  base), reverse, range fill, blend, `parsePaletteText` (Apophysis hex /
  flam3 `<color>` list), `sampleRampFromPixels` (arc-length path across an
  RGBA buffer). `rampEntriesFromHex` / `rampEntriesFromIndexed` are the ONE
  entry parsers; `.flame` import calls them. Every output is byte-quantized
  and keeps the blend flag absent when it was absent.
- `polytopes.ts` — the corners and edges of the five 4D polytopes among the
  presets (whose maps are made from the corners), and `polytopeOf`: which of them
  a scene's maps make. A map belongs to a corner that it leaves in place, and a
  scene to a polytope while that holds for more than half of the maps and of the
  corners. So it still does after an edit or two, and a saved or linked scene is
  recognized like the preset. The corners must reach into w, or the 3D octahedron,
  which has six of the 16-cell's eight, would count. Of the menu's presets the five
  are recognized and the five others that start from the same maps; every other
  one is not (all pinned).
- `presets.ts` — default + named systems (`fourFinishes` is the FINISH
  showcase: four corner maps under a boxfold lens, three finishes and
  one deliberately UNAUTHORED control, since a showcase that authors
  every map cannot show what absence renders) + add-transform, plus
  `christmasTree` and `snowCrystal`, which are no `Preset` keys: they are the
  shapes of two ready-made scenes (`surface-lighting-starters.ts`), plus
  `Partial<Record<Preset, …>>` SIDE TABLES main.ts's preset handler
  consumes: `PRESET_RENDER_HINTS`
  (the renderer a preset was authored for), and `PRESET_FINALS`
  (the plot-time lens a composition is built around;
  ABSENT MEANS CLEAR, so no lens survives a preset load into a system
  whose gate refuses one) and `PRESET_PALETTES` (the flame palette a
  composition was chosen with — built-in ids only, flame-hinted presets
  only); and `PRESET_SYMMETRIES` (the kaleidoscope a
  composition IS — today only `foldChainFlower`, whose subject is the
  five-fold query fold — on `PRESET_FINALS`'s ABSENT-MEANS-OFF rule,
  load-bearing in both directions since `analyzeBulbSystem` refuses any
  order above 1 and `analyzeEscapeSystem` refuses one that rotates into
  4D; main.ts also clears the twist, and no entry may carry one),
  `PRESET_TRAPS` (absent means CLEAR), `PRESET_SURFACE_PALETTES`
  (set-never-clear), `PRESET_SPHERE_INVERSIONS` (absent means CLEAR),
  `PRESET_GLASS` (sparse look settings, absent means Clear) and
  `PRESET_VIEWS` (saved camera + 4D rotor/slice landed with the cloud;
  absent means AUTO-FIT). Side tables rather than a wider `PRESETS` signature
  keep every preset from declaring what it does not carry.
  WHERE IT LIVES: `presets.ts` is the one import path, holding add-transform
  and re-exporting the rest. The ordered `PRESETS` catalog and the `Preset` type
  it defines: `presets-catalog.ts`. Constructors:
  `presets-flakes.ts` (gaskets, 3D and 4D), `-fern.ts`, `-compositions.ts`
  (xaos, schedule, condensation), `-flame.ts`, `-escape.ts`, `-surface.ts`
  (lenses, finishes, pattern, fold systems) and `-scenes.ts` (the two
  scene-only factories). Side tables and view types: `presets-tables.ts`.
- `project4.ts` — SO(4) rotor→matrix + camera projection, `FourDView`,
  `sliceWeight`, `SLICE_GHOST_FLOOR` (`0.06`). Two centres: the view turns
  about the pivot, while signed w is measured from the raw bounds box's
  midpoint, the only point its `wSupport` amplitude is exact from.
- `random-system.ts` — "Surprise Me" generator: rolls random IFS (2–4 maps,
  optional kaleidoscope, 25% 4D), quality-gated by chaos-game probes,
  rerolls up to 40×. Injected `Rng`; never rolls the optional post-affine,
  whose absence stays identity. PDJ is excluded from type rolls: this
  generator authors no parameters, and PDJ's zero defaults are constant.
- `rng.ts` — seedable mulberry32 PRNG, and `uniform`.
- `mesh-*` — the indexed meshes behind `ShapeSpec`'s mesh kind. Consumers
  import `mesh-shapes.ts`, which only names the public surface. `mesh-asset`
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
  type, in catalog order) and `composeVariations`; re-exports
  `variation-params`, `variation-families`, `variation-folds` and
  `flam3-variations`, so consumers keep one import. The vocabulary it
  composes, wherever each piece lives:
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
  packers, the editor and `.flame` I/O.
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
