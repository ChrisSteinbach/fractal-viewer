# `src/remix/` — blends, varies and invents scenes

Morphs, mutations and random systems.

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
  `variation-families.ts`'s `isActiveVariation` is the shared test. Whether two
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
  the whole morph's; `morph.ts` keeps the symmetry crossfade.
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
  gate). The modules below hold the rules; a change to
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
- `random-system.ts` — "Surprise Me" generator: rolls random IFS (2–4 maps,
  optional kaleidoscope, 25% 4D), quality-gated by chaos-game probes,
  rerolls up to 40×. Injected `Rng`; never rolls the optional post-affine,
  whose absence stays identity. PDJ is excluded from type rolls: this
  generator authors no parameters, and PDJ's zero defaults are constant.
- `morph-tween.ts` — replace-load morph driver: per-frame `lerpSystem`
  sampler with pinned seed. `points-generation.ts` streams intermediates sized by
  `morph-budget.ts`, sends real request on terminal sample. Configurable
  duration. Pure, tested.
- `morph-budget.ts` — adaptive intermediate point budget: EMA of per-point
  cost sizes each intermediate to ~one frame's chaos game, clamped
  `[MIN, MAX]`. The session-owned Performance → Morph Detail select trades
  smoothness for density. Pure, tested.
