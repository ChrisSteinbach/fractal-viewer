# `src/distance/` — how far a point is from the shape

The estimators on the processor. The kernels that repeat them on the graphics card are
in [distance-gpu.md](distance-gpu.md).

- `escape-de.ts` — escape-time fold render's CPU oracle, and now a HYBRID
  FORMULA CHAIN: the canonical Mandelbox/Juliabox object and its
  hybrids, for exactly the systems the IFS gate refuses (one or more
  flat maps of which at least one does NOT contract, no final transform,
  no kaleidoscope that rotates out of 3D — `analyzeEscapeSystem` is the
  deliberate COMPLEMENT of `analyzeSurfaceSystem`, which admits exactly
  when EVERY map contracts).
  THE LIST IS THE SEQUENCE (Mandelbulber2's `seq->GetSequence(i)`):
  orbit step `i` applies link `i mod n`, `+ p` and the bailout test
  after EACH link, and a PASS is one full cycle — so
  `ESCAPE_TIME_ITERATIONS`, the preview depth clamp and the GPU's
  `maxDepth` keep meaning "how many times is each link applied". The
  rejected alternative, CHAINING (all n links inside one pass), was
  measured fattening toward a solid ball as links were added — the
  near-sphere defect returning — and survives only as an executable local
  in `scripts/escape-chain.harness.ts`, the sheet the SHIPPED estimator
  draws.
  A LINK NEED NOT BE A FOLD: the chain admits the two
  POWER maps beside its three folds — the triplex 8th power (`bulb`)
  and the quaternion square (`qsquare`) — so one document can hold a
  Mandelbox and a Mandelbulb in ONE chain. A link contributes its
  forward map and its LOCAL Lipschitz factor (`8·|y|⁷` from
  `bulb-de.ts`, a heuristic; `2·|y|` from `qjulia-de.ts`, EXACT because
  quaternion norms multiply), inheriting each map's shipped status
  rather than adding a new one. A LONE power map is
  REFUSED — `bulb-de.ts`'s estimator is the better one for that shape —
  which keeps this gate DISJOINT from `analyzeBulbSystem` rather than
  merely ordered before it, and costs no range because two power links
  ARE a chain. A power link's WEIGHT is free (`dr` accounts for `w`
  exactly), unlike `analyzeBulbSystem`'s lone map. THE ORBIT STAYS IN
  `v` SPACE with the literal `+ 1`: the power modules work in `y` space
  and seed `dr` at `sigma_max(M)`, the same recurrence in different
  coordinates, but that factoring needs ONE `M` and a chain has n.
  THE ESTIMATE FORM FOLLOWS THE CHAIN'S ESCAPE LAW
  (`EscapeDE.logEstimate`, ONE flag per chain resolved at build and
  carried on both wires): folds escape exponentially and read the linear
  `r/dr`; a power link makes the chain super-exponential and it reads
  the Böttcher `0.5·r·ln r/dr`. That does NOT reopen the sweep that
  refused the log form for the FOLD family — uniform-rescale equivariance
  cannot reach a map with `V(λy) = λ^d V(y)`.
  THE PREDICTED STIFFNESS HAZARD DOES NOT REPRODUCE — the blank-frame
  figures were the PROTOTYPE's CHAINING arm's, and cycling re-tethers
  the query after every link (the story, the table and the figures:
  docs/escape-time-family.md). SO NO AUTO-SCALE AND NO NEW SIGNAL: the
  closed-form hint (`escapeLinkStiffnessLimit`) was written, measured
  firing on every row, and DELETED — it stays executable as the refuted
  prediction's record.
  TWO INSTRUMENT RULES. Ball fill is a seeded uniform sample against
  `escapeSetContains`, NEVER A GRID (a fold's structure sits on its own
  walls — the integers, at the classic `boxLimit` — so a grid's planes
  land there and over-sample them), and it bites THIN sets, which is
  why it is easy to miss. AND A DISTANCE THRESHOLD IS NOT A MEMBERSHIP
  ORACLE IN EITHER DIRECTION — a small estimate means "near a boundary"
  for an ESCAPER too.
  `estimateEscapeDistance` iterates the maps FORWARD with ONE shared
  scalar running derivative (Buddhi/Rrrola `DE = |v|/dr` — the field's
  standard heuristic, not a certified bound), mirrored by
  `surface-material-glsl-escape.ts`'s `SURFACE_ESCAPE` arm and
  `surface-de-gpu.ts`'s `core:"escape"` kernel. `ESCAPE_STEP_SCALE` is
  the one marcher-damping definition both mirrors import, and it STAYS
  0.35 AT EVERY CHAIN LENGTH, MEASURED rather than assumed (refuting a
  prediction that chains would need heavier damping) — cycling floors
  `dr` after every link, so no two folds compound
  between floors and the slack per step is the single map's. BAILOUT
  STAYS 4 for the same measured reason it always was: raising it at a
  fixed budget inflates the set rather than revealing it. Phone-cheap
  by construction (the n-times budget is a ceiling only a non-escaping
  orbit pays, and every extra link is another chance to escape). f32 is
  safe on the GPU mirrors: the bailout test bounds `|v|` entering every
  link and the per-link `+ 1` floors `dr`.
  EMPTY CHAINS ARE REACHABLE inside the gate — a big enough pre-scale
  escapes everywhere on the first pass and the mode renders a blank
  frame — so `escapeSetContains` (membership) and `probeEscapeFill` (a
  seeded sample of the bailout ball) exist to say so. THE PROBE MEASURES
  VOLUME AND MUST NOT BE READ AS "WILL IT RENDER": thin sets render
  coherent objects at zero measured volume (a slice through shells is a
  set of surfaces no volume statistic sees). The signal fires off the
  FIRST completed settle's own hit count instead
  (`SurfaceSettle.land`, off BOTH engines'); the bar is
  `SURFACE_BLANK_HIT_FRACTION` (0.001) and NOT zero (the marcher accepts
  at `uAcceptPixelEps`). It reports, never refuses, and neither probe is
  wired into `analyzeEscapeSystem`/`buildEscapeDE`, which stay cheap.
  KALEIDOSCOPE is a query-space wedge fold (`foldQueryIntoSector`), not
  an orbit operation: `g` is 1-Lipschitz and an isometry per sector,
  the orbit is seeded AND offset by `g(p)`, so the set is exactly
  `g^-1(M)` — dihedral rather than the chaos game's cyclic (a cyclic
  fold is discontinuous and would certify empty balls across the seam),
  free per orbit step, and `SymmetryParams.blend` is deliberately
  unread exactly as in `surface-de.ts`.
  THE CHAIN TWIST (`twist.ts`, the twisted Menger's block)
  is an orbit operation at every link: `v <- R(f(v) + q + off)` — an
  isometry (dr unchanged, bailout 4); live twists disclose and refuse
  tiling/traps; a `w` extension lifts a flat chain to escape4. Certified
  frozen, both dimensions. Record: the family doc.
  EACH LINK CARRIES its resolved fold lengths and optional
  `postM`/`postT`. The forward post runs after the weighted fold/power and
  before `+ p`; `derivGrowth` multiplies base/post sigma-max bounds around
  the nonlinear body. Different links may carry different fold apparatus,
  and `foldLipschitz` tests the real `fR²/mR²`, keeping this gate the IFS
  gate's exact complement. Pinned against an INDEPENDENT oracle:
  `scripts/spherefold-radius-sweep.harness.ts`'s own parameterized copy
  of `runEscapeOrbit` agrees bit-exactly including a two-link chain
  whose links carry DIFFERENT radii.
  ONE-LINK, UNSYMMETRISED SYSTEMS ARE BIT-IDENTICAL to the original
  single-fold loop (pinned in `escape-de.test.ts` against a frozen copy),
  and the cycle carries into both shader mirrors: GLSL has per-link
  `uEscM`/`uEscT`/`uEscParams` plus the shared post block, while WGSL uses
  one `GpuMap` per link. `EscapeDE extends EscapeLink`
  survives as the head link's
  flat wire, now frozen layout ballast nothing reads to render.
  The rendered set is the MANDELBROT-form set — the per-iteration
  offset is the QUERY POINT, which is what makes it the
  object published Mandelbox renders show; the original Julia form (offset
  = the document's `t`) rendered a near-SPHERE and lives on as a local
  in `scripts/escape-form-sweep.harness.ts`, not as the permanent
  document flag it would cost. `t` survives as the PRE-fold offset — a
  live deformation knob, classic Mandelbox at `t = 0` — so the mode
  adds NO document state and stays a render MODE over the existing
  vocabulary (morphs/mutations/persistence untouched).
  SHAPE-TRAP VERDICT: color only, one accumulator in the shared orbit
  runners, mirrored by both 3D GLSL arms and all three forward WGSL cores.
  Full record — including its agreement evidence — in
  `docs/escape-time-family.md`.
- `escape-de-4d.ts` — the escape-time chain's 4D half, for the
  systems whose maps reach out of the `w = 0` hyperplane. Everything
  structural in `escape-de.ts` is dimension-free and carries verbatim —
  cycling, the per-link `+ p`, the shared scalar `dr` with its `+ 1`
  floor, the bailout radius, `ESCAPE_STEP_SCALE`, both estimate forms —
  so this module duplicates only the maps' ARITHMETIC (`variations4.ts`'s,
  bit-exact against the 3D forms at `w = 0`) and IMPORTS every constant
  and link code from its twin: what a chain IS has one definition.
  `qsquare` becomes the FULL quaternion square, whose `2|q|` stays EXACT
  rather than heuristic because quaternion norms multiply on the whole
  algebra — which is the point of the lift, since `variations4.ts` calls
  that map "the only entry whose 4D form is the DEFINITION and whose 3D
  form is the restriction". THREE REFUSALS, each with its own reason: a
  `bulb` link (`bulb-de.ts`'s model refusal, unchanged by dimension —
  triplex numbers have no fourth component, so a lifted triplex power
  carries `w` untouched and its `dr` would be computed on the other
  three); a SYMMETRY twist (a double rotation's fundamental domain is
  not a wedge, so there is no sector retraction — the `w`-PLANE it
  admits, and `foldQueryIntoSector4` folds all six; the CHAIN twist
  composes and is the bullet above); and a SLAB at any thickness (a
  forward orbit has no branch enumeration, so a segment straddling a box
  fold's wall maps to a bent polyline in one step — `surface-de-4d.ts`'s
  `slabExact4` refusal for a stronger reason no fold kind escapes). The
  anchor is pinned with `toBe` and its one seam disclosed: the AFFINE
  composition paths agree to ULPs and not to the bit once a transform
  rotates, which is `affine4.ts`'s own rounding and predates this file.
  Oracle for `surface-de-gpu.ts`'s `core: "escape4"`; NO fragment
  mirror, so an escape-shaped 4D session is compute-only exactly as the
  4D fold-branch port made fold-shaped ones. THREE PRESETS reach it,
  from the 4D menu group: `mandelboxBrick`/`mandelboxColumn` (one map
  turned in `xw`/`yw` — the rotation plane picks the long axis) and
  `hybridChainShells` (the rotation on its POWER link, the cheapest
  position). Figures: `docs/escape-time-family.md`.
- `qjulia-de.ts` — the quaternion Julia set's CPU oracle. Its module doc
  carries every settled verdict: the conjugacy, the CERTIFIED estimate,
  the smooth-alone renderer refusal (CLOSED won't-do, measured), the
  hybrid-chain reuse, the cost figures; a nonidentity post is REFUSED.
- `bulb-de.ts` — the Mandelbulb CPU oracle. Its module doc carries every
  settled verdict: the Mandelbrot form and `y`-space orbit, the Böttcher
  estimate with the `dr` floor, measured step scale 1.0, the
  lone-bulb/escape-chain split, the post refusal, the mirrors' warning.
  THE CHAIN TWIST rides it as the chain's placement one factoring over
  (the y-space step constants composed onto the DE; recurrence, bailout
  and estimate untouched; the z-axis twist IS the commuting control;
  `w` refused, 3D-only). Record: bulb-de.ts's module doc.
- `balloon-de.ts` — the balloon inverted-union DE: the scene as
  the UNION of the attractor and its sphere-inverted echo
  `I(p) = c + R²(p−c)/|p−c|²`, bounded by
  `min(DE(p), (|p−c|/rho)·DE(I(p)))` over the UNTOUCHED public
  estimators — the `descendLens` idiom one wrapper further out,
  conservative at every R (the measured verdict; module doc carries the
  certification argument against the DE's own probe-fit ball, margined
  by `BALLOON_RHO_MARGIN`). The march-epsilon cutoff contract survives
  through the inverse-scaled inner cutoff; `BALLOON_FAR_CAP_RHO` is the
  march-entry far cap every arm shares (capped rays fall to background;
  the grid is clearance-gated: 5/6 rest rows pass, spherefold refuses).
  CPU oracle for the `SURFACE_BALLOON` GLSL variant
  (`surface-material.ts`) and the `balloon: true` WGSL kernels
  (`surface-de-gpu.ts`, bench-pinned by `balloonEval`/`balloonMarch`
  legs); the explorer echo (`scene.ts`'s shared-geometry echo Points)
  reuses only the inversion + the far-cap vocabulary. IFS systems only:
  both FORWARD-ORBIT modes render plain — a filled solid's interior
  reaches the ball center, so its echo swallows the camera (the measured
  verdict for the escape folds; the Mandelbulb's own routing re-measured
  it rather than inheriting it — the figures are balloon-de.ts's module
  doc's) — and the estimator composed under
  the union must be far-field SOUND (a true lower bound outside the
  ball; the escape heuristic's `|q|` is not).
  `balloonMarch` is what both tracers march with (centre, margined rho, `R`
  and the far cap), one definition for the live view and the Evolve pictures.
  Balloon on/`R` persist in the scene document; `R` is authored NORMALIZED
  (multiples of the raw ball radius, `buildBalloon`'s `rMult`), one
  continuous parameter across the explorer echo and the surface balloon.
  THE 4D LIFTS are semantic decisions and ball choices, no new algebra.
  The surface arm inverts in the SLICED 3D space and hands the
  estimator `(q, w0)` on both terms — SLICE THEN INVERT, so the echo is the
  inversion of exactly what is drawn, where inverting in 4D and slicing the
  result would draw the echo of a DIFFERENT slice (`I₄({w = w0})` is a
  3-sphere; the two agree exactly at `w0 = 0` for this origin-anchored
  ball). The Points arm applies the same reduction-first rule as
  PROJECT THEN INVERT: rotate/project the stored 4D point, preserve its
  w-ramp and soft-slice weight, then invert that visible 3D point through
  the full 4D ball, centred where the pose displays the 4D origin. Projection of a 4D
  inversion would not be the echo of the cloud on screen. The 3D bound then
  applies word for word, because a 4D estimate lower-bounds the 4D
  distance and hence the IN-SLICE one. `balloonBall4` takes the ORIGIN
  (`SurfaceDE4` has no `boundCenter` — it is origin-anchored, and
  `buildSurfaceDE4`'s own comment warns against copying 3D's centred fit
  blindly) and the FULL `visibleBoundingRadius`, not a slice-adjusted
  one: the slice sits inside `ball(0, R4)`, so the bound stays certified
  and the shell does not pulse as the slider scrubs. A `halfExtent` rides
  both terms untouched — the inversion never touches `w` — so the
  Möbius-ball helper this lift and the 4D slab work agreed to share was
  NOT needed here; it shipped anyway (`inversion.ts`), against a
  spherefold slab port that stays refused. The WGSL 4D wrapper is the 3D
  text UNCHANGED, which is the same decision seen from the kernel side.
  THE ECHO'S COLOUR IS AUTHORED, as ONE pair across both
  arms: `balloonTint`/`balloonTintStrength` mix the SHELL's base albedo
  toward an authored colour BEFORE lighting (`mix(base, tint, strength)`),
  so the shell still shades as geometry and the specular stays untinted.
  Strength 0 — the default and the absent-field value — is `mix(x, y, 0)`
  = x exactly, so every document predating it renders byte for byte. The
  surface arms gate it on the oracle's OWN `BalloonDistance.shell`
  attribution, which all three shader mirrors had been dropping: the WGSL
  hit-info now carries it as a balloon-only `shell` member beside
  `colorPos`, both GLSL arms as an out-param, ties to the fractal term in
  every mirror. The pair rides `ShadeParams` (208/220, struct 224) and NOT
  the frozen balloon DE params block — it LIGHTS a hit, it does not move
  geometry — and `surface-de-gpu.ts`'s shade entry being SHARED across all
  seven cores is what made the 4D half one emission rather than a lift.
  THE INDEPENDENT BALLOON PALETTE is likewise one authored LUT consumed by
  Points, Flame, Solid and Surface in both dimensions. Solid samples it only
  for a strict echo-attributed inverted-volume query, before balloon tint;
  changing it is a live material-texture update and never restarts the voxel
  worker or rebuilds its density volume.
  NO SECOND BRIGHTNESS KNOB, and `BALLOON_ECHO_DIM` stays a module
  constant: the default tint is BLACK, so the strength slider alone reads
  as a dimmer (`mix(base, black, s)` = `base·(1−s)`), where one shared dim
  field would have had to carry two different "today" values — 0.5 in the
  additive-points echo, 1.0 in the lit-surface shell — and so could not be
  byte-identical in both arms.
  `balloonEnclosure(de)` is the ball a Surface block leg encloses a frame
  with: the build's `enclosure` on a plain system, else `balloonBall`. A
  lens system's ball is its origin-centred visible bound, and its legs
  place about the origin, so that ball is already exact there.
- `block-de.ts` — SHAPES MADE OF BLOCKS (the sponges, Jerusalem Cube, Tesseract
  Dust) searched by their boxes, in 3D and 4D with one text: a 3D shape is a 4D
  one without end along w. `blockTree` recognises one. Every map only shrinks,
  shifts and mirrors along the axes, and every corner of the shape's box belongs
  to the shape, so a piece that is not followed any further can be taken for its
  box. A tetrahedron leaves most of its box empty and keeps the search by balls,
  as do turned and folded maps, schedules, chaos, condensation and thick
  4D slices. `blockDistance` is the CPU oracle of
  `blockSearchWgsl`. Its packed `blockTree` uniform uses group 0, binding 13
  beside the Surface params wire. Ordinary WebGPU compiles the search only
  for a recognized tree. Real light's affine kernels carry both searches and
  an all-zero uniform selects balls, so a step on the Timeline can change the
  shape. Real light recognizes a sector rotation when it permutes the signed
  axes and conjugates the recursive maps and their root visibility back into
  the same set. That preserves the same box tree at every level. Both modes
  query the same hit attribution. The smallest blocks in
  the box search have square pits where the ball search has bumps.
  `npm run bench:surface` compares the ordinary kernels with the CPU box
  search, and `npm run bench:gpu -- --real-light-only` checks the reach-limited
  queries and the shared hit attribution.
- `surface-de.ts` — surface render's CPU oracle: `analyzeSurfaceSystem`
  (eligibility gate: eligible/degraded/ineligible + reasons),
  `buildSurfaceDE` (BASE inverse maps + the kaleidoscope the descent
  SWEEPS around them — the sector sweep replaced the old symmetry
  expansion, so slots are base maps at any order; the module doc carries
  the validity argument and why a single wedge FOLD is unsound here — +
  seeded bounding-radius probe), `estimateDistance` (width-4 beam
  inverse-map descent + sibling certificates: the paired A/B chains —
  width 1 = the old greedy descent, measured overshooting, kept for
  tests — plus two validity slots, rank-3/4 chains live only while
  in-sphere, closing the 3+-simultaneous-branch drops; tables in
  `scripts/surface-beam.harness.ts`) + production
  `estimateDistanceRefined` (the 4D spike's extra Hutchinson level on
  folded sibling certificates, ported down from 4D — kills the balloon
  ghosts plain certificates rendered across voids; lazily guarded,
  measured void-false-hits 0 on every preset; the march-epsilon
  cutoff + the value-exact sphere-floor pin exit the descent
  early, both mirrored in the GLSL bodies; branch-and-bounding
  the fold branch enumeration adds dual bit-identical no-op skips —
  floor prune moved ahead of the child transform, then sigma-form +
  directional child-radius lower bounds — measured 75x fewer
  transforms/call on mandelboxKifs; the descent takes a probe-fit
  centered bounding ball where it beats the origin ball, axis-projected
  under kaleidoscope; an optional cone-footprint parameter caps descent
  depth per query, previewMaxDepth's argument per-step). Fold FINALs wrap
  untouched cores via `descendLens`, with floors/prunes and no contraction
  gate. Pure-swirl FINALs (tag 4) keep global-G hit acceptance and full
  epsilon compensation while echo strides compose certified local and
  Balloon empty-ball bounds with a damped approach in 3D/4D; radius and
  nonlinear-slab refusals remain. Proof: `docs/swirl-surface-lens.md`.
  THE ENCLOSURE ABOUT A REQUESTED CENTRE
  (`SurfaceDEBuildOptions.enclosureCenter`, read back as
  `SurfaceDE.enclosure`) is the bound's own certification evaluated
  there. It takes the probe's farthest point, times `RADIUS_PAD`, plus
  1e-3, raised to the analytic closure, from level 0's probe and closure
  under a schedule. With the option absent the field
  is absent and nothing else changes. It serves Surface block legs
  (`surface-block-leg.ts`), whose floor and balloon sit about a lerped
  centre. From frame to frame the chosen bound can switch between its fit
  and the origin ball, and the Ritter fit is itself a greedy construction
  that jumps. The farthest-point radius moves continuously with the cloud.
  It is a build option rather than a function field because the DE
  crosses `postMessage` to the grid worker as plain data.
  POST BOUNDS: affine uses the exact composite; folds keep base/post
  singular bounds separate around V and return branch floors through
  `sigma_min(post)`; final visible radius includes post matrix+t.
  THE FOLD'S RADII ARE AUTHORED, NOT BAKED IN: the branch algebra's
  constants became expressions of the map's own lengths (inner inverse
  `×0.25 -> ×mR²/fR²` and its sigma `4 -> fR²/mR²`, inner output region
  `r <= 2 -> r <= fR²/mR`, mid shell `[1,2] -> [fR, fR²/mR]` with
  inversion `u/|u|² -> fR²u/|u|²` and certified factor `|u| -> |u|/fR`,
  box preimages `±2 − u -> ±2·wall − u` and in-box region
  `[-1,1] -> [-wall, wall]`), derived ONCE per map into
  `SurfaceFoldRadii` (these sit inside a per-candidate, per-branch loop)
  and carried on `SurfaceDEMap.foldRadii` and the lens.
  `SPHEREFOLD_LIPSCHITZ` survives only as the CLASSIC value the docs and
  tests quote — the live bound is `variation-folds.ts`'s
  `sphereFoldLipschitz`, which the contraction gate and the depth cap
  read, so the knob moves the Surface/escape-time seam (exactly one
  shipped system, `mandelboxKifs`, is close enough to cross it).
  `SPHEREFOLD_MID_MIN_R` SCALES WITH `fR`, NOT `fR²` — it guards the mid
  inversion's image `fR²/|u|`, so holding that to `1e3·fR` makes the
  threshold `1e-3·fR`; `fR²` would be a length² where a length belongs
  and would break the uniform-rescale equivariance the fold family has
  (the two are indistinguishable at the classic `fR = 1`, which is why
  the first sketch of the change proposed the wrong one).
  Byte-identity at the defaults is by CONSTRUCTION — at the classic
  lengths every expression reduces to the literal that shipped. Oracle
  for `surface-material.ts`, the `flame.ts` <-> `chaos-gpu.ts`
  discipline one render mode over — and EVERY GPU MIRROR NOW READS THE
  AUTHORED LENGTHS, so the CPU/GPU divergence is closed and the feature
  is reachable: `ui.ts` gives each fold variation the lengths that fold
  actually reads. The wire is the three AUTHORED lengths everywhere, not
  this struct's eight derived fields — three numbers a reader can check
  against the document beat eight combinations, which would be eight
  chances to disagree — and each kernel re-derives the branch algebra
  from them (`foldRadiiOf`, this file's `surfaceFoldRadii` field for
  field). Two producers still leave the fields alone, now by CHOICE
  rather than as that divergence's mitigation: `random-system.ts` does
  not roll them (no evidence they improve the generator, and rolling
  `minRadius` would move systems across the eligibility seam behind the
  user's back), and `mutate-system.ts` perturbs a present one but never
  materializes an absent one (so a mutation grid stays a grid of the
  system you brought it).
  ROOT VISIBILITY (opacity 0). `SurfaceDEMap.rootHidden` hides a map's
  top-level piece `f_k(A)` and nothing else, so the map cannot leave the
  system: dropping it (weight 0) would also drop its images under the other
  maps and shrink the set everywhere. A descent reads a chain's FIRST A map
  as the outermost one and every live chain sits at the same loop depth, so
  the whole rule is one comparison, `surfaceRootHides(map, depth,
rootDepth)`: skip a hidden map where the depth is the schedule's, admit it
  everywhere else. No chain state, no extra slot, every core. The bounds stay
  those of the whole `A`, which contains what is shown, so they stay sound
  and only loosen. Emitters carry the same flag and skip the root
  condensation term (`condensation-de.ts`'s `atRoot`). The one-level
  certificate and the pre-band stamp expansion read levels below their
  candidate, so they reach the A root only under a schedule. The native
  carriers calibrate on drawn points alone (`rootVisibleProbeIndices`).
  Only an exact 0 hides: a fractional opacity builds the solid system and
  says so on the record (`rootOpacity`), for `surface-opacity.ts` to draw.
  `surfaceAllHiddenRefusal` states why a document with every
  map hidden has nothing to draw. Ground truth is the chaos game split by
  the map each point records (`surface-de-root-hidden.test.ts`, 3D and 4D),
  beside a bit-for-bit twin: the hidden system IS a one-level schedule over
  its visible maps.
- `surface-de-4d.ts` — `surface-de.ts` one dimension up (born as the 4D
  surface DE spike): Jacobi `singularValues4`, `analyzeSurfaceSystem4`,
  `buildSurfaceDE4` (final-transform lens included; also derives
  `radiusBand` — the visible set's probe-seeded 4D center + [minD,
  maxD] distance band: the radius color source's normalizer,
  matching `buildColors4`'s radius convention so the full ramp is in
  play, slice/rotor-invariant), beam
  `estimateDistance4` + ghost-free `estimateDistance4Refined` — the 4D
  surface render's CPU oracle, mirrored by `surface-material-4d.ts`.
  Reads the fold's authored radii at all three of its own branch sites
  SHARING `SurfaceFoldRadii`/`surfaceFoldRadii` with 3D
  rather than redefining them (the resolved lengths are dimension-free,
  and two copies of "what does an absent field mean" is how a 3D system
  and its 4D lift start rendering different objects); the one genuinely
  new part is the FOURTH box axis, whose `pw0/pw1/pw2` and `dwUp/dwDn`
  take the same treatment as x/y/z and whose visible-radius bound's `+ 4`
  — the axis COUNT — becomes `4·wall²`.
  Root visibility is the 3D rule imported (`surfaceRootHides`), gated at
  the same sites in every 4D core.
  Measured verdict + numbers in the module doc (the SLICE CAVEAT's ~10%
  flat `w0` cost; its 20-40x off-centre cliff does not reproduce on
  either engine).
  Slab queries (`halfExtent`) route three ways — exact segment arithmetic
  (boxfold/affine), the BOUNDED MIDPOINT COVER (`SLAB_COVER_PIECES` 16,
  sound at any count) for nonlinear folds and final lenses, refusal only
  for swirl/condensation — mirrored by `surface-de-gpu.ts`'s
  `slabCover`, routed by the app, both gates green in both browsers;
  under a FINITE group the cover composes with the wall split per piece
  (the Mandelbox-plus-tiling acceptance case, live), the lattice arm
  still refuses. Proof:
  `docs/surface-slice-thickness.md`.
- `surface-de-carriers.ts`, `surface-de-stamps.ts`, `surface-de-lens.ts` and
  their `-4d` twins — more of the estimators: the native-trap carriers the
  builder calibrates patterns with; condensation's pre-band stamp expansion,
  called by the descents with their own frontier; and the fold or swirl final
  lens, which seeds root descents through the untouched cores
  (`surface-de-fold-lens.test.ts` writes the fold lens out without its
  shortcuts and holds both twins to that). In 4D the
  per-query rules and point arithmetic (the post inverse with its slab
  half-extent, the segment radius) are `surface-de-query-4d.ts`. Scratch
  stays with the one query that owns it. The order post, sector, schedule,
  fold branch, inverse map and slice extent is the descent's, not a module's
  to reorder.
- `surface-de-descent.ts`, `surface-de-fold.ts`, `surface-de-certificate.ts` —
  the descents, one owner each: the affine beam ladder (ordinary and refined
  in one body, told apart by `refine`), the fold frontier (ordinary and
  refined, with its scratch and test tap) and the one-level refined
  certificate. In 4D the two affine estimators are two modules,
  `surface-de-descent-4d.ts` and `surface-de-refined-4d.ts`, beside
  `surface-de-fold-4d.ts` and the fold frontier's
  `surface-de-certificate-4d.ts`; the refined affine one keeps its own
  certificate closure. `surface-de.ts` and `surface-de-4d.ts` hold the public
  queries, the shading widths and the slab gates, and choose the descent.
- `surface-grid.ts` — empty-space skip grid for the 3D surface march:
  conservative distance floors, priced per-system by
  `surfaceGridEstimator`, sampled by the 3D march before paying a
  descent; `pickSurfaceGridResolution` sizes the build from a measured
  pilot slab against a 3s budget. Module doc carries the validity chain
  (floor semantics, the pricing classes) and the 3D-only refusal.
- `surface-slots.ts` — the three per-slot shading inputs every surface tracer
  takes (per-slot "By Transform" colors, orbit-trap palette coordinates,
  and RESOLVED finishes), keyed on `baseIndex` into the DOCUMENT's
  transforms. Honors an authored `Transform.colorIndex`, else the
  surface's own even spread — pure, shared by the app and `gpu-bench/`
  so neither drifts from it. `surfaceSlotsAuthorFinish` is the finish
  COMPILE GATE's predicate — keyed on the SLOT list, so a weight-0
  transform's authored finish cannot force the parametric program;
  a session's plan derives the gated list ONCE per surface enter (forward
  sessions pass ONE slot, the head transform's, matching firstChoice 0,
  and EVERY kind must have it — the 4D chain's shipped
  without for one review round, so `SurfacePlan.materials` is required). `ifsShadeSlots` is the IFS slot list itself, 3D and 4D: the maps,
  then ONE slot per base condensation emitter however many C0 records its
  symmetry expands to. Keying on bare `de.maps` undercounts a condensation
  system, and the WebGL packer throws on the short color list. Its
  contiguity guard reads `includes(undefined)`, because `some` skips the
  hole an emitter past the end leaves; it moved out of main.ts so the
  block-leg sheet keys slots the way a session does.
  `surfaceMaterialsWithin` keeps a list that is longer than a WebGL tracer's
  uniform array away from that tracer, whose packer throws on it. Such a scene
  is drawn by WebGPU; before, a finish on a map of a shape with more than 24
  parts (the Hyper-Menger Sponge has 48) sent Surface back to Points.
- `mesh-sdf-texture.ts` — uploads the baked distances of mesh shapes for the
  kernels of `surfaceMeshSdfWgslSource`, which Surface and Glass both run.
