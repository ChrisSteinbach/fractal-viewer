import type { MeshAssetId } from "./mesh-asset";
import type { Rng } from "./rng";
import type { Vec3, Vec4 } from "./vec";

/**
 * A composed affine map, stored as a row-major 3x3 linear part (rotation scaled
 * per column) plus a translation. Applying it to a point `p` computes
 * `m · p + t`, equivalent to a Three.js `Matrix4.compose(position, rotation,
 * scale)` applied to `(x, y, z, 1)`.
 */
export interface Affine {
  /** Row-major 3x3 = R · diag(scale). */
  m: number[];
  /** Translation (the transform's position). */
  t: Vec3;
}

/** A ball that encloses something: a set, a cloud of points, a scene. */
export interface Ball {
  center: Vec3;
  radius: number;
}

/**
 * A composed 4D affine map, stored as a row-major 4x4 linear part
 * (rotation scaled per column) plus a translation. Applying it to a point `p`
 * computes `m · p + t`. Mirrors {@link Affine}, one dimension
 * up: `m` has 16 entries instead of 9, `t` has 4 instead of 3.
 */
export interface Affine4 {
  /** Row-major 4x4 = R · diag(scale). */
  m: number[];
  /** Translation (the transform's position). */
  t: Vec4;
}

/** A primitive in its own frame, tagged on `kind`. */
export type ShapePrimitive =
  | { kind: "sphere"; radius: number }
  | { kind: "box"; half: Vec3 }
  /** Circle of radius `major` in the xy plane (axis z), tube radius
   * `minor`. `minor <= major` is the supported domain; a spindle torus
   * still evaluates but its sampler covers only the `major + ρcosφ > 0`
   * sheet. */
  | { kind: "torus"; major: number; minor: number }
  | { kind: "capsule"; a: Vec3; b: Vec3; radius: number }
  /** A stable built-in triangle mesh id. The document carries this id only;
   * geometry, sampler CDF and conservative SDF bake share the catalog entry
   * in `mesh-registry.ts`. */
  | { kind: "mesh"; meshId: MeshAssetId }
  /** The brief's parametric gear: `teeth` boxes of half-size
   * `tooth = [halfRadial, halfTangential]` centered at distance `radius`
   * (the root circle) on a body disc of the same radius, axle `hole`
   * (0 = none), extruded to `±halfHeight`. Outer radius is
   * `radius + tooth[0]`. */
  | {
      kind: "gear";
      teeth: number;
      radius: number;
      tooth: [number, number];
      hole: number;
      halfHeight: number;
    };

/** A part's similarity pose. Absent fields are the identity. The posed
 * field is the exact conjugation `scale * sd(Rᵀ(p - offset) / scale)`,
 * with `R` = `affine.ts`'s `rotationMatrixXYZ` (orthonormal, so the
 * inverse is the transpose). */
export interface ShapePose {
  offset?: Vec3;
  /** Intrinsic Euler XYZ, radians — the `Transform.rotation` convention. */
  rotate?: Vec3;
  /** Uniform scale, `> 0`; non-finite or `<= 0` resolves to 1 (module
   * doc's pose-domain rule). */
  scale?: number;
}

export interface ShapePart {
  primitive: ShapePrimitive;
  /** How this part folds into the running distance: `min` / `max`.
   * Part 0 must be `"union"`. */
  combine: "union" | "intersect";
  pose?: ShapePose;
}

/** The document-facing shape: a flat posed-part list (module doc). */
export interface ShapeSpec {
  parts: ShapePart[];
}

/**
 * The nonlinear variation functions, in UI order. Borrowed from the fractal
 * flame algorithm: each warps space in a distinctive way *after* a transform's
 * affine part, turning the strictly self-similar IFS into flowing, organic
 * shapes. `linear` is the identity (the plain affine result), included so it can
 * be blended in alongside the others.
 *
 * This array is the single source of truth for both the {@link VariationType}
 * type and the persistence validator (`VALID_VARIATION_TYPES` in `persist-variations.ts`)
 * *and* the function registry (`VARIATIONS` in `variations.ts`, a
 * `Record<VariationType, …>` so every name here must have an implementation), so
 * adding a variation is one edit and none of those can silently drift apart.
 */
export const VARIATION_TYPES = [
  "linear",
  "sinusoidal",
  "spherical",
  "swirl",
  "horseshoe",
  "polar",
  "handkerchief",
  "heart",
  "disc",
  "spiral",
  "bubble",
  "julia",
  // The Mandelbox fold family — append-only from here: the GPU kernels'
  // numeric ids (`KERNEL_VARIATION_INDEX` in `flame-gpu.ts`) follow this
  // order, so new types go at the END and existing entries never move.
  "boxfold",
  "spherefold",
  "mandelbox",
  // The quaternion square: `x` is the REAL part and `(y, z, w)` the
  // imaginary basis `(i, j, k)`, which is what makes the w = 0 restriction
  // bit-exact — `span{1, i, j}` is closed under squaring, so the 3D and 4D
  // registries agree at `w = 0` like every other entry. Authored with a
  // transform's translation as the Julia constant `c`, this is the map
  // `qjulia-de.ts`'s oracle estimates. NOTHING MARCHES IT ALONE: a renderer
  // of its own was refused by measurement, so authoring a `qsquare` map and
  // pressing Surface is refused — and that refusal at least NAMES the map,
  // appending a clause to the ordinary "uses variations" reason. What DOES
  // reach it is the escape-time CHAIN, where the map is a LINK rather than
  // an object of its own (`escape-de.ts`'s `ESCAPE_LINK_QSQUARE`). It
  // renders as a plain nonlinear warp in every other mode.
  "qsquare",
  // The White/Nylander triplex 8th power: the Mandelbulb's map,
  // `(r, θ, φ) ↦ (r⁸, 8θ, 8φ)` in spherical coordinates about the z axis
  // (`variations.ts`'s `triplexPow8`). Parameter-free on purpose — the power
  // is fixed at the iconic 8 and is NOT a document field, so this stays one
  // vocabulary entry rather than a knob every renderer, morph and persisted
  // scene would have to carry. Unlike `qsquare` it has NO 4D structure to
  // lift (triplex numbers are not an algebra), so the 4D twin warps `x, y, z`
  // and carries `w` through, exactly as the angular warps do. Iterated with
  // the query point re-added each step, its escape-time set is the Mandelbulb
  // (`bulb-de.ts`).
  "bulb",
  // The parametric julia family and curl — flam3's OWN wire spellings
  // (lowercase: the `.flame` importer matches attribute names against this
  // array by identity, and flam3 writes `julian="…"` not `juliaN="…"`).
  // These are the FIRST PARAMETRIC warps beside the folds: each carries
  // optional parameters on {@link Variation} under the fold radii's exact
  // treatment — ABSENT MEANS THE CLASSIC VALUE (flam3's own param defaults,
  // `variation-params.ts`'s `resolveJuliaParams`/`resolveCurlParams`), and all
  // three are xy-plane warps, so the 4D twin applies the same 2D form to
  // (x, y) and carries z AND w through like the angular warps. Nothing
  // inverse-descends them: every Surface/escape/bulb gate refuses them by
  // name, so only the flame renderers (CPU and both WGSL kernels) need the
  // math. Authored params ride the fold lengths' conventions everywhere —
  // one `resolve*` per family, mutate-if-present, never rolled.
  "julian",
  "juliascope",
  "curl",
  // The measured flam3 fidelity batch. Append-only project ids 20..24 (the
  // upstream variation numbers differ): five exact flam3 maps selected by the
  // differential harness. All five act in the xy-plane and carry z/w. Rings
  // is the legacy transform-coupled form: it reads the composed PRE-affine x
  // translation, not a new authored variation parameter.
  "bipolar",
  "diamond",
  "ex",
  "pdj",
  "rings",
  // flam3 batch 1 — the first six of the measured Electric Sheep unlock
  // order (docs/flame-interop.md). Append-only project ids 25..30. All six
  // act in the xy-plane and carry z/w. `waves` is transform-coupled like
  // `rings`: it reads the composed PRE-affine's y column and translation
  // (flam3's c[1][0], c[1][1], c[2][0], c[2][1]), never an authored field.
  // `gaussian_blur` and `blur` draw from the RNG (five and two draws).
  "fisheye",
  "waves",
  "gaussian_blur",
  "rectangles",
  "blur",
  "cylinder",
  // flam3 batch 2 — unlock positions 7..12 of the same measured order.
  // Append-only project ids 31..36; all six act in the xy-plane and carry
  // z/w. `radial_blur` draws four uniforms and reads its OWN blend weight
  // (flam3 scales the pseudo-gaussian by it and never scales the output),
  // so its composed entry is bound to that weight at compose time.
  "hyperbolic",
  "rings2",
  "eyefish",
  "radial_blur",
  "perspective",
  "exponential",
  // flam3 batch 3 — unlock positions 13..18 of the same measured order.
  // Append-only project ids 37..42; all six act in the xy-plane and carry
  // z/w. `noise` draws two uniforms and `super_shape` one (always, even at
  // rnd 0, as flam3 does); `fan` reads the live composed pre-affine
  // translation (c20, c21) like `rings`/`waves`.
  "noise",
  "super_shape",
  "fan",
  "power",
  "bent",
  "cross",
  // flam3 batch 5 — unlock positions 25..31 of the same measured order
  // (batch 4 is still open; ids stay append-only in shipping order, so
  // these take 43..49). All seven act in the xy-plane and carry z/w.
  // `popcorn` reads the live composed pre-affine translation (c20, c21);
  // `parabola` draws twice and `arch` once; `arch` and `secant2` read their
  // OWN blend weight inside the formula (flam3's "non-standard" use), so
  // their composed entries are bound to it at compose time.
  "cosine",
  "popcorn",
  "parabola",
  "waves2",
  "disc2",
  "secant2",
  "arch",
  // flam3 batch 4 — unlock positions 19..24, shipped after batch 5, so
  // ids 50..55. All act in the xy-plane and carry z/w. `pre_blur` is NOT a
  // summed variation: flam3 jitters the affine output by it (five draws)
  // BEFORE every other variation reads it and adds nothing to the sum, so
  // an xform carrying only pre_blur maps to the origin. `flower`, `pie` and
  // `pre_blur` draw from the RNG.
  "flower",
  "blob",
  "pre_blur",
  "ngon",
  "fan2",
  "pie",
  // flam3 batch 6 — the long tail's first measured slice: unlock positions
  // 32..37 of the census order (rays, tangent, blade, conic, split,
  // twintrian) plus the two names the flame-differential corpus ignores
  // most (bent2, wedge_sph); ids 56..63. All act in the xy-plane and carry
  // z/w. `rays`, `blade`, `twintrian` and `conic` draw once; `rays`,
  // `blade` and `twintrian` read their OWN blend weight inside the formula
  // (flam3's "non-standard" use), so their composed entries are bound to
  // it at compose time.
  "rays",
  "tangent",
  "blade",
  "conic",
  "split",
  "twintrian",
  "bent2",
  "wedge_sph",
  // flam3 batch 7 — the complex-function family, flam3 var82..var95: z =
  // x + iy through a complex elementary function, ids 64..77 in flam3's
  // own order. Parameterless, draw-free and planar; z/w carried. The
  // trigonometric/hyperbolic quotients have isolated poles (and `log` one
  // at the origin), each the finite-extension rule's planar zero.
  "exp",
  "log",
  "sin",
  "cos",
  "tan",
  "sec",
  "csc",
  "cot",
  "sinh",
  "cosh",
  "tanh",
  "sech",
  "csch",
  "coth",
  // flam3 batch 8 — the parameterless geometric warps, ids 78..86 in
  // flam3's own order (var43, 56, 57, 61, 62, 64, 66, 70, 72). Planar;
  // z/w carried. `square` draws twice and `boarders` once; `loonie` and
  // `scry` read their OWN blend weight inside the formula (flam3's
  // "non-standard" use), so their composed entries are bound to it at
  // compose time.
  "square",
  "boarders",
  "butterfly",
  "edisc",
  "elliptic",
  "foci",
  "loonie",
  "polar2",
  "scry",
  // flam3 batch 9 — the light-parameter warps, ids 87..93 in flam3's own
  // order (var58, 63, 68, 75, 76, 80, 97). Planar; z/w carried. Each
  // carries one or two flam3 parameters; `whorl` and `flux` read their
  // OWN blend weight inside the formula, so their composed entries are
  // bound to it at compose time.
  "cell",
  "escher",
  "modulus",
  "splits",
  "stripes",
  "whorl",
  "flux",
  // flam3 batch 10 — the heavy-parameter warps, ids 94..103 in flam3's
  // own order (var59, 60, 65, 69, 71, 73, 77, 78, 96, 98). Planar; z/w
  // carried. Each carries three to eight flam3 parameters; `cpow` and
  // `wedge_julia` draw once per application, and `lazysusan` reads its OWN
  // blend weight inside the formula, so its composed entry is bound to it.
  "cpow",
  "curve",
  "lazysusan",
  "oscilloscope",
  "popcorn2",
  "separation",
  "wedge",
  "wedge_julia",
  "auger",
  "mobius",
] as const;

/** One nonlinear warp a transform can apply after its affine part. */
export type VariationType = (typeof VARIATION_TYPES)[number];

/**
 * A nonlinear variation: it maps the point produced by a transform's affine
 * part to a warped point. Borrowed from Draves & Reckase's fractal flame
 * algorithm, where a "variation" is a fixed function `V(x, y)` applied after the
 * affine map. Most ignore the {@link Rng}; the stochastic ones (e.g. `julia`)
 * draw from it, so every variation takes it for a uniform signature.
 */
export type VariationFn = (x: number, y: number, z: number, rng: Rng) => Vec3;

/** The same in 4D. `variations4.ts` says how each one is lifted. */
export type VariationFn4 = (
  x: number,
  y: number,
  z: number,
  w: number,
  rng: Rng,
) => Vec4;

/**
 * A single weighted variation. A transform's post-affine point is the weighted
 * sum `Σ weight · V(type)` over its variations (flame-style blending), so a map
 * can mix, say, mostly `spherical` with a little `swirl`. Weight 0 disables the
 * variation; the weights are *not* normalised — they are free strengths.
 *
 * A list carries AT MOST ONE ENTRY PER TYPE — every producer treats it as a
 * type -> weight map: the editor's add-dropdown hides types the transform
 * already carries, `random-system.ts`/`mutate-system.ts` never roll or swap
 * onto a type already there, `flame-file-import.ts` reads one weight per (unique)
 * XML attribute name, `morph.ts` folds a union by type, and `persist.ts`
 * caps untrusted input at {@link VARIATION_TYPES}`.length`. That
 * makes the type vocabulary itself the bound on a blend's length. The GPU
 * flame kernels' sparse lanes (`flame-gpu-wire.ts`'s `MAX_SLOT_LANES`) are sized
 * from the measured flam3 corpus instead, far below that bound; a longer
 * blend renders on the CPU with a disclosed reason. Readers don't
 * depend on it — a repeated type simply adds, both on the CPU
 * (`composeVariations`) and in the kernels — so it is a budget convention,
 * not a parsing rule.
 *
 * THE FOLD RADII ARE THE FIRST PER-VARIATION PARAMETERS, and they
 * deliberately break the type -> weight mental model above rather than
 * pretending to fit it: `boxLimit` belongs to `boxfold` and `mandelbox`,
 * `minRadius`/`fixedRadius` to `spherefold` and `mandelbox`, and every other
 * type ignores all three. ABSENT MEANS THE CLASSIC MANDELBOX VALUES
 * (`variation-folds.ts`'s `SPHERE_FOLD_MIN_RADIUS` 0.5, `SPHERE_FOLD_FIXED_RADIUS`
 * 1, `BOX_FOLD_LIMIT` 1) and renders BYTE-IDENTICALLY to a document that
 * predates them — the same convention `weight` and `colorIndex` follow, and
 * the thing that keeps every existing document, preset, morph and `.flame`
 * import unmoved. `variation-folds.ts`'s {@link resolveFoldRadii} is the one place
 * that rule is written down; nothing else may re-derive it.
 *
 * WHY THERE ARE THREE AND NOT FOUR. The fold has exactly three lengths, and
 * only TWO dimensionless ratios of them are new shape: uniform pre-scale
 * is equivariant through both folds, so scaling all three together is what
 * the transform's own affine part already does. The two that survive
 * are the magnification `fixedRadius²/minRadius²` and the ball-vs-box ratio
 * `fixedRadius/boxLimit`. There is no size field, because size is not a
 * parameter.
 *
 * THE PARAMETRIC JULIA FAMILY AND CURL FOLLOW THE SAME TREATMENT, one
 * field family over: `julianPower`/`julianDist` belong to `julian`,
 * `juliascopePower`/`juliascopeDist` to `juliascope`, and `curlC1`/`curlC2`
 * to `curl`. ABSENT MEANS THE CLASSIC VALUE — flam3's own parameter
 * defaults (power 1, dist 1; c1 1, c2 0) — and
 * `variation-params.ts`'s {@link resolveJuliaParams}/`resolveCurlParams` are the
 * one place that rule is written, the exact role {@link resolveFoldRadii}
 * plays for the folds. As with the folds, the classic branch returns the
 * SHARED parameterless function object, so an unparameterized document runs
 * the same code it always would have.
 *
 * THE MEASURED FLAM3 FIDELITY BATCH adds two parameter families:
 * `bipolarShift` belongs to `bipolar`, and `pdjA`/`pdjB`/`pdjC`/`pdjD`
 * belong to `pdj`. ABSENT MEANS flam3's own zero defaults for all five
 * fields. `variation-params.ts`'s `resolveBipolarShift`/`resolvePdjParams` are the
 * one definitions; every other type ignores these fields. The `rings` warp
 * has no new field: exactly like flam3 var21, it reads the transform's live
 * composed pre-affine x translation.
 *
 * FLAM3 BATCH 1 adds one family: `rectanglesX`/`rectanglesY` belong to
 * `rectangles`. ABSENT MEANS flam3's own default 1 for both (and an authored
 * 0 is flam3's per-axis pass-through, kept). `resolveRectanglesParams` is
 * the one definition. `waves` has no field — like `rings`, it reads the
 * live composed pre-affine.
 *
 * FLAM3 BATCH 2 adds three families: `rings2Val` (`rings2`),
 * `radialBlurAngle` (`radial_blur`) and `perspectiveAngle`/
 * `perspectiveDist` (`perspective`). ABSENT MEANS flam3's own default, 0
 * for all four. `resolveRings2Val`, `resolveRadialBlurParams` and
 * `resolvePerspectiveParams` are the one definitions — the latter two also
 * own flam3's precalcs (spin/zoom, vsin/vfcos).
 *
 * FLAM3 BATCH 3 adds one family of six: `superShapeRnd`, `superShapeM`,
 * `superShapeN1`/`N2`/`N3` and `superShapeHoles` (`super_shape`). ABSENT
 * MEANS flam3's own default (rnd 0, m 0, n1 = n2 = n3 = 1, holes 0).
 * `resolveSuperShapeParams` is the one definition and owns flam3's
 * precalc (`pm_4 = m/4`, `pneg1_n1 = -1/n1`) and its parser's clamp of
 * rnd to [0, 1]. `fan` has no field — it reads the live pre-affine.
 *
 * FLAM3 BATCH 5 adds three families: `parabolaHeight`/`parabolaWidth`
 * (`parabola`), `waves2ScaleX`/`ScaleY`/`FreqX`/`FreqY` (`waves2`) and
 * `disc2Rot`/`disc2Twist` (`disc2`). ABSENT MEANS flam3's own default, 0
 * for all eight. `resolveParabolaParams`, `resolveWaves2Params` and
 * `resolveDisc2Params` are the one definitions; the last owns flam3's
 * `disc2_precalc` (timespi, sinadd, cosadd). `popcorn` has no field — it
 * reads the live pre-affine.
 *
 * FLAM3 BATCH 4 adds five families: `flowerPetals`/`flowerHoles` (0, 0),
 * `blobLow`/`blobHigh`/`blobWaves` (0, 1, 1), `ngonSides`/`ngonPower`/
 * `ngonCorners`/`ngonCircle` (5, 3, 2, 1), `fan2X`/`fan2Y` (0, 0) and
 * `pieSlices`/`pieRotation`/`pieThickness` (6, 0, 0.5) — ABSENT MEANS
 * flam3's own initializer, the value in parentheses. `resolveFlowerParams`,
 * `resolveBlobParams`, `resolveNgonParams`, `resolveFan2Params` and
 * `resolvePieParams` are the one definitions. `pre_blur` has no field: its
 * weight is its only parameter.
 *
 * FLAM3 BATCH 6 adds four families: `conicEccentricity`/`conicHoles` (0, 0
 * — the zero map), `splitXSize`/`splitYSize` (0, 0 — the identity),
 * `bent2X`/`bent2Y` (1, 1 — the identity) and `wedgeSphAngle`/
 * `wedgeSphHole`/`wedgeSphCount`/`wedgeSphSwirl` (0, 0, 1, 0) — ABSENT
 * MEANS flam3's own initializer, the value in parentheses.
 * `resolveConicParams`, `resolveSplitParams`, `resolveBent2Params` and
 * `resolveWedgeSphParams` are the one definitions. `rays`, `tangent`,
 * `blade` and `twintrian` have no field.
 *
 * FLAM3 BATCH 7 (the complex-function family `exp` … `coth`) adds no
 * field: flam3 declares no parameter for any of the fourteen.
 *
 * FLAM3 BATCH 8 (`square`, `boarders`, `butterfly`, `edisc`, `elliptic`,
 * `foci`, `loonie`, `polar2`, `scry`) adds no field either.
 *
 * FLAM3 BATCH 9's fields, each read only by its own type and each absent
 * or non-finite ⇒ flam3's default: `cellSize` (1), `escherBeta` (0),
 * `modulusX`/`modulusY` (0, 0 — the zero map), `splitsX`/`splitsY` (0, 0 —
 * the identity), `stripesSpace`/`stripesWarp` (0, 0 — the identity),
 * `whorlInside`/`whorlOutside` (0, 0), `fluxSpread` (0).
 * `resolveCellParams`, `resolveEscherParams`, `resolveModulusParams`,
 * `resolveSplitsParams`, `resolveStripesParams`, `resolveWhorlParams` and
 * `resolveFluxParams` are the one definitions.
 *
 * FLAM3 BATCH 10's fields, each read only by its own type and each absent
 * * or non-finite ⇒ flam3's initialize_xforms default:
 * `cpowR`/`cpowI`/`cpowPower` (1, 0, 1);
 * `curveXAmp`/`curveYAmp`/`curveXLength`/`curveYLength` (0, 0, 1, 1); `laz
 * ysusanSpace`/`lazysusanTwist`/`lazysusanSpin`/`lazysusanX`/`lazysusanY`
 * (0, 0, 0, 0, 0); `oscilloscopeSeparation`/`oscilloscopeFrequency`/`oscil
 * loscopeAmplitude`/`oscilloscopeDamping` (1, π, 1, 0);
 * `popcorn2X`/`popcorn2Y`/`popcorn2C` (0, 0, 0);
 * `separationX`/`separationXInside`/`separationY`/`separationYInside` (0,
 * 0, 0, 0); `wedgeAngle`/`wedgeHole`/`wedgeCount`/`wedgeSwirl` (0, 0, 1,
 * 0);
 * `wedgeJuliaPower`/`wedgeJuliaDist`/`wedgeJuliaCount`/`wedgeJuliaAngle`
 * (1, 0, 1, 0); `augerFreq`/`augerWeight`/`augerSym`/`augerScale` (1, 0.5,
 * 0, 1); `mobiusReA`/`mobiusImA`/`mobiusReB`/`mobiusImB`/`mobiusReC`/`mobi
 * usImC`/`mobiusReD`/`mobiusImD` (0, 0, 0, 0, 0, 0, 0, 0). mobius' all-
 * zero default is the zero map. `resolveCpowParams` …
 * `resolveMobiusParams` are the one definitions.
 */
export interface Variation {
  type: VariationType;
  weight: number;
  /**
   * The sphere fold's minimum radius `mR` — inside it the fold inflates by
   * the magnification `fixedRadius²/minRadius²`. Absent ⇒ 0.5.
   * `spherefold`/`mandelbox` only.
   */
  minRadius?: number;
  /**
   * The sphere fold's fixed radius `fR` — at and beyond it the fold is the
   * identity, and between the two radii it inverts. Absent ⇒ 1.
   * `spherefold`/`mandelbox` only.
   */
  fixedRadius?: number;
  /**
   * The box fold's reflection plane: each axis mirrors off `|t| = boxLimit`.
   * Absent ⇒ 1. `boxfold`/`mandelbox` only.
   */
  boxLimit?: number;
  /**
   * The julian variation's power `n` — the number of angular copies its
   * logarithmic spiral fans into, and the angle divisor. Absent ⇒ 1
   * (flam3's own param default). `julian` only. Resolved through
   * `variation-params.ts`'s {@link resolveJuliaParams}; finite with
   * `|power| >= 1e-6`, below which the classic 1 applies (power 0 is
   * degenerate — the angle division explodes).
   */
  julianPower?: number;
  /**
   * The julian variation's distance exponent `dist`: the output radius is
   * the input planar radius raised to `dist / (2·power)`. Absent ⇒ 1
   * (flam3's own default). `julian` only; any finite value — 0 is a unit
   * ring. Resolved through {@link resolveJuliaParams}.
   */
  julianDist?: number;
  /**
   * The juliascope variation's power — {@link julianPower}'s machinery with
   * the output angle's sign flipped by branch parity (flam3's var33). Absent
   * ⇒ 1. `juliascope` only; resolved through {@link resolveJuliaParams}.
   */
  juliascopePower?: number;
  /**
   * The juliascope variation's distance exponent. Absent ⇒ 1. Any finite
   * value. `juliascope` only; resolved through {@link resolveJuliaParams}.
   */
  juliascopeDist?: number;
  /**
   * The curl variation's real-plane coefficient `c1` of the complex
   * reciprocal it applies (`(x+iy) / (1 + c1·z + c2·z²)` as a complex
   * number, z = x + iy). Absent ⇒ 1 (flam3's own default). `curl` only;
   * any finite value. Resolved through `variation-params.ts`'s
   * {@link resolveCurlParams}.
   */
  curlC1?: number;
  /**
   * The curl variation's anti-holomorphic coefficient. Absent ⇒ 0 —
   * flam3's own default, where curl is a pure c1 term. `curl` only; any
   * finite value. Resolved through {@link resolveCurlParams}.
   */
  curlC2?: number;
  /**
   * The bipolar variation's vertical phase shift. Absent or non-finite ⇒ 0,
   * flam3's own default. `bipolar` only.
   */
  bipolarShift?: number;
  /** PDJ coefficient `a` in `sin(a·y) - cos(b·x)`. Absent ⇒ 0. `pdj` only. */
  pdjA?: number;
  /** PDJ coefficient `b` in `sin(a·y) - cos(b·x)`. Absent ⇒ 0. `pdj` only. */
  pdjB?: number;
  /** PDJ coefficient `c` in `sin(c·x) - cos(d·y)`. Absent ⇒ 0. `pdj` only. */
  pdjC?: number;
  /** PDJ coefficient `d` in `sin(c·x) - cos(d·y)`. Absent ⇒ 0. `pdj` only. */
  pdjD?: number;
  /**
   * The rectangles variation's x cell width. Absent or non-finite ⇒ 1,
   * flam3's own default; 0 passes x through. `rectangles` only.
   */
  rectanglesX?: number;
  /**
   * The rectangles variation's y cell height. Absent or non-finite ⇒ 1,
   * flam3's own default; 0 passes y through. `rectangles` only.
   */
  rectanglesY?: number;
  /** flam3's `rings2_val`. Absent or non-finite ⇒ 0. `rings2` only. */
  rings2Val?: number;
  /**
   * flam3's `radial_blur_angle`, in quarter turns (spin = sin(a·π/2),
   * zoom = cos(a·π/2)). Absent or non-finite ⇒ 0. `radial_blur` only.
   */
  radialBlurAngle?: number;
  /**
   * flam3's `perspective_angle`, in quarter turns. Absent or non-finite ⇒
   * 0. `perspective` only.
   */
  perspectiveAngle?: number;
  /**
   * flam3's `perspective_dist`. Absent or non-finite ⇒ 0 (flam3's default,
   * which collapses the warp to the origin). `perspective` only.
   */
  perspectiveDist?: number;
  /**
   * flam3's `super_shape_rnd`: the blend between a uniform draw and the
   * radius. Absent or non-finite ⇒ 0; clamped to [0, 1] on resolve, as
   * flam3's parser clamps it. `super_shape` only.
   */
  superShapeRnd?: number;
  /** flam3's `super_shape_m` (symmetry order). Absent or non-finite ⇒ 0.
   * `super_shape` only. */
  superShapeM?: number;
  /** flam3's `super_shape_n1` (overall exponent, applied as -1/n1). Absent
   * or non-finite ⇒ 1. `super_shape` only. */
  superShapeN1?: number;
  /** flam3's `super_shape_n2` (the |cos| exponent). Absent or non-finite ⇒
   * 1. `super_shape` only. */
  superShapeN2?: number;
  /** flam3's `super_shape_n3` (the |sin| exponent). Absent or non-finite ⇒
   * 1. `super_shape` only. */
  superShapeN3?: number;
  /** flam3's `super_shape_holes`, subtracted from the radius. Absent or
   * non-finite ⇒ 0. `super_shape` only. */
  superShapeHoles?: number;
  /** flam3's `parabola_height` (x amplitude). Absent or non-finite ⇒ 0.
   * `parabola` only. */
  parabolaHeight?: number;
  /** flam3's `parabola_width` (y amplitude). Absent or non-finite ⇒ 0.
   * `parabola` only. */
  parabolaWidth?: number;
  /** flam3's `waves2_scalex`. Absent or non-finite ⇒ 0. `waves2` only. */
  waves2ScaleX?: number;
  /** flam3's `waves2_scaley`. Absent or non-finite ⇒ 0. `waves2` only. */
  waves2ScaleY?: number;
  /** flam3's `waves2_freqx` (the frequency of the x wave, read off y).
   * Absent or non-finite ⇒ 0. `waves2` only. */
  waves2FreqX?: number;
  /** flam3's `waves2_freqy` (the frequency of the y wave, read off x).
   * Absent or non-finite ⇒ 0. `waves2` only. */
  waves2FreqY?: number;
  /** flam3's `disc2_rot`, in half turns (timespi = rot·π). Absent or
   * non-finite ⇒ 0. `disc2` only. */
  disc2Rot?: number;
  /** flam3's `disc2_twist`, in radians. Absent or non-finite ⇒ 0.
   * `disc2` only. */
  disc2Twist?: number;
  /** flam3's `flower_petals`. Absent or non-finite ⇒ 0. `flower` only. */
  flowerPetals?: number;
  /** flam3's `flower_holes`. Absent or non-finite ⇒ 0. `flower` only. */
  flowerHoles?: number;
  /** flam3's `blob_low`. Absent or non-finite ⇒ 0. `blob` only. */
  blobLow?: number;
  /** flam3's `blob_high`. Absent or non-finite ⇒ 1. `blob` only. */
  blobHigh?: number;
  /** flam3's `blob_waves`. Absent or non-finite ⇒ 1. `blob` only. */
  blobWaves?: number;
  /** flam3's `ngon_sides`. Absent or non-finite ⇒ 5. `ngon` only. */
  ngonSides?: number;
  /** flam3's `ngon_power`. Absent or non-finite ⇒ 3. `ngon` only. */
  ngonPower?: number;
  /** flam3's `ngon_corners`. Absent or non-finite ⇒ 2. `ngon` only. */
  ngonCorners?: number;
  /** flam3's `ngon_circle`. Absent or non-finite ⇒ 1. `ngon` only. */
  ngonCircle?: number;
  /** flam3's `fan2_x` (sector width, as π(x² + EPS)). Absent or
   * non-finite ⇒ 0. `fan2` only. */
  fan2X?: number;
  /** flam3's `fan2_y` (phase). Absent or non-finite ⇒ 0. `fan2` only. */
  fan2Y?: number;
  /** flam3's `pie_slices`. Absent or non-finite ⇒ 6. `pie` only. */
  pieSlices?: number;
  /** flam3's `pie_rotation`, radians. Absent or non-finite ⇒ 0. `pie`
   * only. */
  pieRotation?: number;
  /** flam3's `pie_thickness`. Absent or non-finite ⇒ 0.5. `pie` only. */
  pieThickness?: number;
  /** flam3's `conic_eccentricity`. Absent or non-finite ⇒ 0. `conic`
   * only. */
  conicEccentricity?: number;
  /** flam3's `conic_holes`. Absent or non-finite ⇒ 0. `conic` only. */
  conicHoles?: number;
  /** flam3's `split_xsize` (the x band frequency, read off x, that flips
   * y). Absent or non-finite ⇒ 0. `split` only. */
  splitXSize?: number;
  /** flam3's `split_ysize` (the y band frequency, read off y, that flips
   * x). Absent or non-finite ⇒ 0. `split` only. */
  splitYSize?: number;
  /** flam3's `bent2_x` (the factor on negative x). Absent or non-finite
   * ⇒ 1. `bent2` only. */
  bent2X?: number;
  /** flam3's `bent2_y` (the factor on negative y). Absent or non-finite
   * ⇒ 1. `bent2` only. */
  bent2Y?: number;
  /** flam3's `wedge_sph_angle`, radians. Absent or non-finite ⇒ 0.
   * `wedge_sph` only. */
  wedgeSphAngle?: number;
  /** flam3's `wedge_sph_hole`. Absent or non-finite ⇒ 0. `wedge_sph`
   * only. */
  wedgeSphHole?: number;
  /** flam3's `wedge_sph_count` (read as a real, never rounded). Absent or
   * non-finite ⇒ 1. `wedge_sph` only. */
  wedgeSphCount?: number;
  /** flam3's `wedge_sph_swirl`. Absent or non-finite ⇒ 0. `wedge_sph`
   * only. */
  wedgeSphSwirl?: number;
  /** flam3's `cell_size`. Absent or non-finite ⇒ 1. `cell` only. */
  cellSize?: number;
  /** flam3's `escher_beta`. Absent or non-finite ⇒ 0. `escher` only. */
  escherBeta?: number;
  /** flam3's `modulus_x` (the x half-width). Absent or non-finite ⇒ 0.
   * `modulus` only. */
  modulusX?: number;
  /** flam3's `modulus_y` (the y half-width). Absent or non-finite ⇒ 0.
   * `modulus` only. */
  modulusY?: number;
  /** flam3's `splits_x` (the x offset). Absent or non-finite ⇒ 0.
   * `splits` only. */
  splitsX?: number;
  /** flam3's `splits_y` (the y offset). Absent or non-finite ⇒ 0.
   * `splits` only. */
  splitsY?: number;
  /** flam3's `stripes_space`. Absent or non-finite ⇒ 0. `stripes` only. */
  stripesSpace?: number;
  /** flam3's `stripes_warp`. Absent or non-finite ⇒ 0. `stripes` only. */
  stripesWarp?: number;
  /** flam3's `whorl_inside` (the twist inside `r < weight`). Absent or
   * non-finite ⇒ 0. `whorl` only. */
  whorlInside?: number;
  /** flam3's `whorl_outside`. Absent or non-finite ⇒ 0. `whorl` only. */
  whorlOutside?: number;
  /** flam3's `flux_spread`. Absent or non-finite ⇒ 0. `flux` only. */
  fluxSpread?: number;
  /** flam3's `cpow_r`. Absent or non-finite ⇒ 1. `cpow` only. */
  cpowR?: number;
  /** flam3's `cpow_i`. Absent or non-finite ⇒ 0. `cpow` only. */
  cpowI?: number;
  /** flam3's `cpow_power`. Absent or non-finite ⇒ 1. `cpow` only. */
  cpowPower?: number;
  /** flam3's `curve_xamp`. Absent or non-finite ⇒ 0. `curve` only. */
  curveXAmp?: number;
  /** flam3's `curve_yamp`. Absent or non-finite ⇒ 0. `curve` only. */
  curveYAmp?: number;
  /** flam3's `curve_xlength`. Absent or non-finite ⇒ 1. `curve` only. */
  curveXLength?: number;
  /** flam3's `curve_ylength`. Absent or non-finite ⇒ 1. `curve` only. */
  curveYLength?: number;
  /** flam3's `lazysusan_space`. Absent or non-finite ⇒ 0. `lazysusan` only. */
  lazysusanSpace?: number;
  /** flam3's `lazysusan_twist`. Absent or non-finite ⇒ 0. `lazysusan` only. */
  lazysusanTwist?: number;
  /** flam3's `lazysusan_spin`. Absent or non-finite ⇒ 0. `lazysusan` only. */
  lazysusanSpin?: number;
  /** flam3's `lazysusan_x`. Absent or non-finite ⇒ 0. `lazysusan` only. */
  lazysusanX?: number;
  /** flam3's `lazysusan_y`. Absent or non-finite ⇒ 0. `lazysusan` only. */
  lazysusanY?: number;
  /** flam3's `oscilloscope_separation`. Absent or non-finite ⇒ 1. `oscilloscope` only. */
  oscilloscopeSeparation?: number;
  /** flam3's `oscilloscope_frequency`. Absent or non-finite ⇒ π. `oscilloscope` only. */
  oscilloscopeFrequency?: number;
  /** flam3's `oscilloscope_amplitude`. Absent or non-finite ⇒ 1. `oscilloscope` only. */
  oscilloscopeAmplitude?: number;
  /** flam3's `oscilloscope_damping`. Absent or non-finite ⇒ 0. `oscilloscope` only. */
  oscilloscopeDamping?: number;
  /** flam3's `popcorn2_x`. Absent or non-finite ⇒ 0. `popcorn2` only. */
  popcorn2X?: number;
  /** flam3's `popcorn2_y`. Absent or non-finite ⇒ 0. `popcorn2` only. */
  popcorn2Y?: number;
  /** flam3's `popcorn2_c`. Absent or non-finite ⇒ 0. `popcorn2` only. */
  popcorn2C?: number;
  /** flam3's `separation_x`. Absent or non-finite ⇒ 0. `separation` only. */
  separationX?: number;
  /** flam3's `separation_xinside`. Absent or non-finite ⇒ 0. `separation` only. */
  separationXInside?: number;
  /** flam3's `separation_y`. Absent or non-finite ⇒ 0. `separation` only. */
  separationY?: number;
  /** flam3's `separation_yinside`. Absent or non-finite ⇒ 0. `separation` only. */
  separationYInside?: number;
  /** flam3's `wedge_angle`. Absent or non-finite ⇒ 0. `wedge` only. */
  wedgeAngle?: number;
  /** flam3's `wedge_hole`. Absent or non-finite ⇒ 0. `wedge` only. */
  wedgeHole?: number;
  /** flam3's `wedge_count`. Absent or non-finite ⇒ 1. `wedge` only. */
  wedgeCount?: number;
  /** flam3's `wedge_swirl`. Absent or non-finite ⇒ 0. `wedge` only. */
  wedgeSwirl?: number;
  /** flam3's `wedge_julia_power`. Absent or non-finite ⇒ 1. `wedge_julia` only. */
  wedgeJuliaPower?: number;
  /** flam3's `wedge_julia_dist`. Absent or non-finite ⇒ 0. `wedge_julia` only. */
  wedgeJuliaDist?: number;
  /** flam3's `wedge_julia_count`. Absent or non-finite ⇒ 1. `wedge_julia` only. */
  wedgeJuliaCount?: number;
  /** flam3's `wedge_julia_angle`. Absent or non-finite ⇒ 0. `wedge_julia` only. */
  wedgeJuliaAngle?: number;
  /** flam3's `auger_freq`. Absent or non-finite ⇒ 1. `auger` only. */
  augerFreq?: number;
  /** flam3's `auger_weight`. Absent or non-finite ⇒ 0.5. `auger` only. */
  augerWeight?: number;
  /** flam3's `auger_sym`. Absent or non-finite ⇒ 0. `auger` only. */
  augerSym?: number;
  /** flam3's `auger_scale`. Absent or non-finite ⇒ 1. `auger` only. */
  augerScale?: number;
  /** flam3's `mobius_re_a`. Absent or non-finite ⇒ 0. `mobius` only. */
  mobiusReA?: number;
  /** flam3's `mobius_im_a`. Absent or non-finite ⇒ 0. `mobius` only. */
  mobiusImA?: number;
  /** flam3's `mobius_re_b`. Absent or non-finite ⇒ 0. `mobius` only. */
  mobiusReB?: number;
  /** flam3's `mobius_im_b`. Absent or non-finite ⇒ 0. `mobius` only. */
  mobiusImB?: number;
  /** flam3's `mobius_re_c`. Absent or non-finite ⇒ 0. `mobius` only. */
  mobiusReC?: number;
  /** flam3's `mobius_im_c`. Absent or non-finite ⇒ 0. `mobius` only. */
  mobiusImC?: number;
  /** flam3's `mobius_re_d`. Absent or non-finite ⇒ 0. `mobius` only. */
  mobiusReD?: number;
  /** flam3's `mobius_im_d`. Absent or non-finite ⇒ 0. `mobius` only. */
  mobiusImD?: number;
}

/**
 * Optional per-transform surface FINISH: how this map's part of the
 * attractor responds to light in Surface mode — a Blinn-Phong specular lobe
 * plus three physically-flavored knobs (metalness, image-based reflection,
 * thin-shell transmission) layered over it. Read by Surface mode's tracers
 * ONLY (`surface-material.ts`/`-4d.ts`, `surface-de-gpu.ts`'s shade entry);
 * every other render mode — points, flame, solid — never looks at it.
 *
 * Like the fold's three lengths ({@link Variation.minRadius} et al., one
 * feature over), `finish` deliberately breaks the "a transform's
 * per-variation data is a type -> weight map" model rather than pretending
 * to fit it — except it breaks a DIFFERENT model: these are per-TRANSFORM
 * shading parameters, not per-variation warp parameters, which is why the
 * field lives on {@link Transform} directly rather than inside a
 * {@link Variation} entry.
 *
 * ABSENT MEANS THE CLASSIC VALUES — today's hardcoded lighting formula
 * (specular 0.4, shininess 32, metalness/reflect/transmit all 0,
 * reflection tint 1) — BYTE-IDENTICALLY: an unauthored document, and every
 * document predating this field, renders exactly today's frame. Each field is independently
 * optional too, so a document may author `metalness` alone and leave the
 * rest classic. `surface-finish.ts`'s
 * {@link import("../look/surface-finish").resolveSurfaceFinish} is the one place
 * that rule is written down; nothing else may re-derive it.
 *
 * Procedural albedo is deliberately NOT here — this remains lighting response
 * only. {@link Transform.surfacePattern} is its document-level sibling.
 */
export interface SurfaceFinish {
  /**
   * Blinn-Phong specular strength, the highlight's brightness multiplier.
   * Absent ⇒ 0.4, today's fixed value. Clamped only from below (`>= 0`) at
   * resolve time — an overdriven highlight past the classic value is legal
   * authoring.
   */
  specular?: number;
  /**
   * Blinn-Phong specular exponent, the highlight's tightness (higher ⇒
   * smaller and sharper). Absent ⇒ 32, today's fixed value. Floored
   * strictly above 0 at resolve time — never at the classic value — so the
   * knob stays continuous down to a near-flat highlight instead of jumping.
   */
  shininess?: number;
  /**
   * How strongly this part of the surface reads as metal, `[0, 1]`. Absent
   * ⇒ 0, today's fully dielectric shading.
   */
  metalness?: number;
  /**
   * Image-based reflection weight, `[0, 1]`. Absent ⇒ 0 — today's shading
   * carries no reflection term at all.
   */
  reflect?: number;
  /**
   * Thin-shell transparency weight, `[0, 1]`. Absent ⇒ 0 — today's shading
   * is fully opaque.
   */
  transmit?: number;
  /**
   * How strongly a metal reflection inherits the transform's base color,
   * `[0, 1]`. Absent ⇒ 1, the colored-metal behavior that shipped before
   * this field. Chrome authors 0 so a red transform can still reflect an
   * achromatic room; Metal keeps 1 for deliberately colored metal.
   */
  reflectionTint?: number;
}

/**
 * The admitted optical models, in wire order — the single source of truth
 * for the {@link SurfaceOpticsModel} type and the persistence validator
 * (`SURFACE_OPTICS_MODELS.some` in `persist.ts`), so adding a model is one
 * edit and the runtime guard can never silently drift from the type, the
 * {@link COLOR_MODES} pattern.
 */
export const SURFACE_OPTICS_MODELS = ["dielectric"] as const;

export type SurfaceOpticsModel = (typeof SURFACE_OPTICS_MODELS)[number];

/**
 * Optional per-transform OPTICAL-MODEL selection: the transport contract's
 * dielectric glass (`docs/surface-dielectric-transport.md`), authored per
 * slot like finish and pattern. Read through
 * `surface-optics.ts`'s `resolveSurfaceOptics` — the ONE place the
 * absent/unknown-means-classic rule and the scale domain are written down.
 * ABSENT MEANS THE CLASSIC STATE byte-identically: a legacy
 * `finish.transmit` keeps rendering the thin-shell backdrop blend and is
 * never reinterpreted as refraction merely because its number is stored —
 * opting in is THIS field's presence, never a stored numeric value.
 */
export interface SurfaceOptics {
  /** The optical model this slot's surface uses. Required — the selector IS
   * the field; persistence drops a block whose model is missing or unknown. */
  model: SurfaceOpticsModel;
  /**
   * Optical scale: the Beer normalization radius as a dimensionless
   * MULTIPLIER of the session's derived optical radius (the DE's
   * `visibleBoundingRadius` — world-defined, stable under zoom, raster and
   * rotor/slice motion). Absent ⇒ 1, exactly the qualified appearance.
   * Clamped into `surface-optics.ts`'s floor/ceiling band at resolve time;
   * persistence never clamps.
   */
  scale?: number;
  /**
   * Restrained optical distortion: the virtual parallel slab's thickness as
   * a DIMENSIONLESS MULTIPLIER of the resolved optical radius, displaced at
   * the transport's rear seam only (`docs/surface-dielectric-transport.md`'s
   * rear-image contract). Absent ⇒ 0 — straight transmission, byte-identically
   * to every document predating it. Clamped into `surface-optics.ts`'s
   * distortion band at resolve time; persistence never clamps. The smooth
   * displacement bound is tied to this value, so the lateral offset never
   * exceeds the authored slab.
   */
  distortion?: number;
  /**
   * This slot's glass interior index of refraction (the exterior is 1). The
   * DIFFERENCE between two glass slots' indices is what makes their shared
   * boundary a bending interface — two maps at one index merge into one
   * medium that passes rays through silently. Absent ⇒ `DIELECTRIC_IOR`,
   * the qualified appearance, byte-identically to every document predating
   * the field. An out-of-band finite value REFUSES the whole optics block
   * (`surface-optics.ts`'s resolver — the sphere-inversion vocabulary's
   * refuse-not-clamp rule: a clamped index could silently merge two authored
   * media into one), never clamps; a non-finite value resolves to the
   * default like the other leaves.
   */
  ior?: number;
}

export const SURFACE_PATTERN_KINDS = ["wood", "marble", "strata"] as const;
export type SurfacePatternKind = (typeof SURFACE_PATTERN_KINDS)[number];
export const SURFACE_PATTERN_AXES = ["x", "y", "z"] as const;
export type SurfacePatternAxis = (typeof SURFACE_PATTERN_AXES)[number];

/** Optional per-transform procedural color, as the document writes it. Absence
 * of the whole object means no pattern. `surface-pattern.ts` resolves it. */
export interface SurfacePattern {
  kind: SurfacePatternKind;
  /** Cylinder/plane orientation. Hostile in-memory input falls back to y. */
  axis: SurfacePatternAxis;
  /** Periods across one normalized object-space unit. */
  scale?: number;
  /** Patterned-albedo blend. Absent resolves to 1. */
  strength?: number;
}

/**
 * One affine map in the iterated function system. Position, rotation (Euler
 * angles in radians, applied in XYZ order), and per-axis scale together define
 * a 4x4 transform — see {@link composeAffine}.
 */
export interface Transform {
  id: number;
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
  /**
   * Relative selection weight for the chaos game. The iterator picks each map
   * with probability proportional to its weight, so a frond map at weight 12 is
   * drawn ~12× as often as a leaflet at weight 1. Omitted ⇒ 1, and a system
   * whose weights are all 1 samples uniformly exactly as before.
   */
  weight?: number;
  /**
   * Optional palette index in `[0, 1]` — flam3's per-xform `color`.
   * The gradient slot a flame render's structural color coordinate is pulled
   * toward whenever this map is picked (see `flame.ts`'s `accumulateFlame`).
   * Omitted ⇒ DERIVED: `chaos-game-prepare.ts`'s `derivedColorIndex` spreads map
   * `i` of `n` evenly across the ramp (`i / (n - 1)`, or `0.5` when `n === 1`)
   * — exactly the hard-derived slot every flame rendered before this field
   * existed, so an absent value is byte-for-byte the old behaviour. Read by
   * the flame (`flame.ts`/`flame-4d.ts` and their WGSL twins) and the solid
   * voxel grid (`voxel.ts`/`voxel-4d.ts`), the two renders that walk a
   * structural color coordinate, and the surface tracer's orbit-trap
   * coordinate under its "Palette" color source, which reads this
   * slot rather than walking it (`src/distance/surface-slots.ts`'s
   * `surfaceTrapIndices`, whose own fallback spread agrees with
   * `derivedColorIndex` at every `n > 1` but parks a lone map at the ramp
   * start rather than mid-ramp). All three read it only with a gradient
   * palette active, and in all three an absent value renders exactly as it
   * did before this field existed.
   *
   * The IDENTITY-hue palette (`color.ts`'s `transformColors`) reads it
   * too — a second, independent mechanism: a map's `colorIndex`
   * picks its position on the hue wheel instead of the even `i / count`
   * spread (note the different derived fallback from the structural readers
   * above — `i / count`, not `derivedColorIndex`'s `i / (n - 1)` — the two
   * were already independent conventions before this field existed, and stay
   * that way). This is the "By Transform" identity color read everywhere a
   * map needs one consistent color across views, gradient palette or not:
   * the explorer's point-cloud and solid "By Transform" modes, the legend
   * and transform-list swatches, the surface tracers' By Transform slot
   * colors (`surfaceSlotColors`, alongside `surfaceTrapIndices` above), and
   * mutation-grid thumbnails. Absent renders exactly as it did before this
   * field existed here too, so no scene repaints until one authors
   * `colorIndex`.
   */
  colorIndex?: number;
  /**
   * Optional color speed in `[0, 1]` — flam3's per-xform `color_speed` (the
   * legacy `symmetry` attribute is `1 - 2·speed`). How far the structural
   * color coordinate moves toward {@link colorIndex} on each pick:
   * `c ← c·(1 - speed) + colorIndex·speed`. `0` pins the coordinate (flam3's
   * "symmetry" xforms, which shade without recoloring), `1` snaps it straight
   * to the slot. Omitted ⇒ `chaos-game-prepare.ts`'s `DEFAULT_COLOR_SPEED` (`0.5`), the halfway
   * blend every flame used before this field existed. Unlike {@link colorIndex},
   * this has no surface-tracer counterpart, since the surface descends a map
   * rather than picking one, leaving no per-pick coordinate for a speed to
   * move (see `src/distance/surface-slots.ts`).
   */
  colorSpeed?: number;
  /**
   * Optional plot opacity in `[0, 1]` — flam3's per-xform `opacity`. The map
   * still iterates and still walks the color coordinate exactly as before;
   * only the DEPOSIT of a point it produced is weighted, by
   * `chaos-game-prepare.ts`'s `resolvePlotWeight` (flam3's `adjust_percentage`
   * curve, `10^log2(opacity)`: 0.5 deposits at 0.1, 0 deposits nothing).
   * `0` is the "helper map" that steers the orbit without showing up: its
   * top-level piece `f(A)` vanishes while its images under the other maps
   * still plot. Unlike `weight`, it never changes which maps are picked, so
   * the attractor is the same set at every opacity. Omitted ⇒ `1`, byte for
   * byte the deposit every flame made before this field existed. Read by
   * the two density renders — the flame (`flame.ts`/`flame-4d.ts` and their
   * WGSL twins) and the solid voxel grid (`voxel.ts`/`voxel-4d.ts`) — and by
   * the point cloud, which has no deposit to weigh and instead draws that
   * fraction of the map's points (`chaos-game-prepare.ts`'s `visiblePointIndices`,
   * applied by the cloud worker). Surface reads the RAW value on the routes
   * that descend the maps (`surface-opacity.ts`): it is the share of what
   * lies behind that the map's top-level piece covers, so 0.5 covers half
   * and 0 leaves empty space. Keyed on the BASE map, so every kaleidoscope copy plots
   * as its map.
   */
  opacity?: number;
  /**
   * Optional shear `[xy, xz, yz]`, a unit upper-triangular factor `U` applied as
   * `M = R · diag(scale) · U`. Rotation + per-axis scale alone can only produce
   * orthogonal-column maps; shear supplies the remaining 3 degrees of freedom,
   * so position/rotation/scale/shear together express *any* affine map. Omitted
   * ⇒ no shear, leaving existing systems unchanged.
   */
  shear?: Vec3;
  /**
   * Optional nonlinear variations blended in after the affine part (see
   * {@link Variation} and `variations.ts`). Omitted or empty ⇒ the map stays
   * purely affine, leaving every existing system byte-for-byte unchanged.
   */
  variations?: Variation[];
  /**
   * Optional per-transform POST-AFFINE — flam3's `post=` attribute on a
   * nonlinear xform. A general affine (`types.ts`'s {@link Affine} shape:
   * row-major 3x3 linear part plus a translation, translation included —
   * flam3's own post carries one) applied to the variation sum's OUTPUT,
   * immediately BEFORE the kaleidoscope's symmetry post-rotation. The full
   * engine ordering a step realizes is
   *
   *     affine -> variation sum -> POST-AFFINE -> symmetry post-rotation
   *     -> escape guard -> [orbit] -> scheduled-hybrid post-word -> final lens
   *
   * so the per-copy forward map is `Rot_k ∘ P ∘ V ∘ A` — which is also the
   * exact decomposition Surface mode's inverse descent walks back
   * (`surface-de.ts`: un-rotate, un-post, un-fold branch, un-affine).
   *
   * Omitted ⇒ identity, BYTE-IDENTICALLY — the `weight?`/`shear?`/
   * `variations?` convention: every document, preset, morph and `.flame`
   * import predating this field renders exactly as it did, and an
   * identity-shaped post is indistinguishable from an absent one
   * (`persist.ts` omits it on encode; the mirrors identity-skip it).
   * Authored by `.flame` import (`flame-file-import.ts`) and by the panel's Post
   * group, which edits it through `affine.ts`'s `decomposeAffine` and
   * writes it only once a Post row moves; an untouched post SURVIVES
   * every other edit verbatim (the transform-list equality carries it).
   * Its 4D w-plane terms are {@link WExtension.post}.
   *
   * Read by every chaos-game consumer (points, both Flame backends, solid,
   * and their WGSL twins — where the post composes with the copy rotation
   * into the slot's single post block), by Surface's inverse descent (which
   * inverts it per map, replacing the orthogonal-only transpose shortcut),
   * and by the eligibility gates through `transformSigmas` (a post
   * participates in the map's contraction). Shape-EMITTER steps skip it
   * exactly as they skip the variations: a condensation set is a fixed
   * compact shape, and the post is part of the warp pipeline the emitter
   * branch replaces.
   */
  post?: Affine;
  /**
   * Optional 4D extension (see {@link WExtension}): the degrees of freedom
   * that let this map act in 4-space — a `w` position, an independent `w`
   * scale, and the three w-mixing rotation/shear planes — without promoting
   * the map to a full {@link Transform4}. This is what makes "4D" a property
   * of a SYSTEM (some transform's `w` block is present and non-trivial)
   * rather than a separate mode the whole system opts into. Omitted (or
   * present with every field absent/exactly `0`) ⇒ the map lives flat in the
   * `w = 0` slice, leaving existing systems byte-for-byte unchanged — the
   * same absent-means-identity convention as {@link Transform.weight}/
   * {@link Transform.shear}/{@link Transform.variations}. See `affine4.ts`'s
   * `isFlatTransform`/`systemIsFlat` (the flatness predicates) and
   * `toTransform4` (the lift that splices these overrides onto
   * `embedTransform3`'s embedding).
   */
  w?: WExtension;
  /**
   * Optional chaos row (flam3's "xaos", Mauldin–Williams graph-directed
   * selection): `chaos[j]` scales the probability of picking BASE transform
   * `j` (document order) when the PREVIOUSLY APPLIED base map was THIS one —
   * flam3's row convention: the row is the FROM side, each entry the TOWARD
   * side. The chaos game's next pick is then drawn with probability
   * ∝ `weight_j · chaos[j]` instead of `weight_j` alone, so a block-diagonal
   * matrix keeps two sub-systems as separate objects in one space and small
   * off-block entries leak them into each other in a controlled way.
   *
   * ABSENT ROW, ABSENT TAIL ENTRIES, AND ALL-1s ROWS ALL MEAN 1,
   * byte-identically (rows are padded/truncated to the base-transform count
   * at consumption — flam3's rule): a document carrying no non-trivial row
   * renders exactly as before this field existed, the `weight?`/`colorIndex?`
   * convention. `chaos-game.ts`'s {@link import("../chaos/chaos-game-prepare").systemHasChaos}
   * /`chaosRowIsNonTrivial` are the ONE definition of "non-trivial" and of
   * the consumption domain (entries clamp to `>= 0`; a non-finite entry
   * reads as 1 — defense only, `persist.ts` drops malformed rows); nothing
   * else may re-derive either. The final transform never carries one: it
   * sits outside selection entirely (it is plot-time), exactly as in flam3.
   *
   * Read by every chaos-game consumer (points, both Flame backends, solid)
   * and by Surface's inverse descent, which transposes positive weighted
   * support into predecessor masks. A Surface inverse-analysis refusal is
   * terminal: routing such a document into a chi-blind forward escape core
   * would march the unconstrained — wrong — object.
   */
  chaos?: number[];
  /**
   * Optional per-transform surface finish (see {@link SurfaceFinish}): how
   * this map's part of the attractor responds to light in Surface mode.
   * Omitted (or present with every field absent) ⇒ the classic hardcoded
   * Blinn-Phong formula, leaving every existing system byte-for-byte
   * unchanged — the same absent-means-identity convention as
   * {@link Transform.weight}/{@link Transform.shear}/
   * {@link Transform.variations}. Read by Surface mode's tracers only;
   * every other render mode ignores it.
   */
  finish?: SurfaceFinish;
  /**
   * Optional per-transform procedural albedo. Omitted means no pattern and is
   * an exact albedo identity; see `surface-pattern.ts` for the sole resolver,
   * domains, defaults, stable wire ids, and accepted CPU arithmetic. This is a
   * sibling of {@link finish}, never a field inside the lighting response.
   */
  surfacePattern?: SurfacePattern;
  /**
   * Optional shape EMITTER — Barnsley's IFS-with-condensation as a
   * transform kind: `H(S) = C₀ ∪ ⋃ f_j(S)`, with this shape as the fixed
   * compact set `C₀`. When the chaos game's selection picks a slot whose
   * base transform carries one, the step IGNORES the incoming orbit point
   * and emits a fresh uniform sample of the shape instead, posed by this
   * transform's OWN affine TRS (position/rotation/scale/shear — the
   * existing sliders are the shape's pose; the spec's internal part poses
   * stay reserved for shape authoring). The plotted cloud is then the union
   * of `f_w(C₀)` over all composition words `w` — "a 3D fractal of cog
   * wheels". {@link weight} doubles as the emission probability and
   * {@link colorIndex} as the emitter's own palette slot, both through the
   * unchanged selection/coloring machinery.
   *
   * The transform's {@link variations} are SKIPPED on emitter steps — a
   * condensation set is a fixed compact shape, and warping each sample
   * would render some other set (`chaos-game-orbit.ts`'s `stepOrbit` states the
   * rule where it acts). ABSENT MEANS TODAY'S BEHAVIOR byte-identically —
   * same stream, same output, zero extra draws (the `weight?`/`chaos?`
   * convention); `chaos-game-emitters.ts`'s `transformHasEmitter`/
   * `systemHasEmitters` are the ONE presence predicates every seam keys
   * on. The final transform never carries one — it sits outside selection
   * (plot-time), so nothing ever builds a sampler for it.
   *
   * Read by every chaos-game consumer (points, flame CPU, solid). The
   * flame WGSL kernels do NOT know it yet, so an emitter document forces
   * the flame CPU backend (disclosed in the backend note), and all five
   * surface/escape/bulb estimator gates refuse emitter documents outright:
   * condensation makes the attractor a SUPERSET of the plain one, and an
   * estimator without the shape term would march the wrong object.
   */
  emitter?: ShapeSpec;
}

/**
 * The color modes, in UI order. This array is the single source of truth for
 * both the {@link ColorMode} type and the persistence validator
 * (`VALID_COLOR_MODES` in `persist.ts`), so adding a mode is one edit and the
 * runtime guard can never silently drift from the type.
 */
export const COLOR_MODES = [
  "transform",
  "height",
  "radius",
  "position",
  "uniform",
] as const;

/** How point colors are derived from the generated cloud. */
export type ColorMode = (typeof COLOR_MODES)[number];

/**
 * How the 4D projection view colors points, in UI order. Same
 * single-source pattern as {@link COLOR_MODES}: this array drives the
 * {@link FourDColorMode} type and the persistence validator
 * (`VALID_FOUR_D_COLOR_MODES` in `persist.ts`), so adding a mode is one edit.
 * The `w…` entries are diverging palettes on the signed rotated 4th
 * coordinate, colored purely in-shader (see `color.ts`'s `W_SIDE_PALETTES`
 * and points-scene-materials.ts's `FOUR_D_VERTEX`); the remaining modes bake a
 * rotation-independent per-point color attribute instead (`color.ts`'s
 * `buildColors4`). Height and Position deliberately read the authored XYZ,
 * before the 4D view rotor, so their colors stay attached to the fractal just
 * as their 3D counterparts do while the camera orbits.
 */
export const FOUR_D_COLOR_MODES = [
  "wBlueOrange",
  "wPurpleGreen",
  "wCyanMagenta",
  "transform",
  "height",
  "radius",
  "position",
  "uniform",
] as const;

/** How the 4D projection derives point colors. */
export type FourDColorMode = (typeof FOUR_D_COLOR_MODES)[number];

/** The {@link FourDColorMode}s that color in-shader from the signed rotated
 * w — the diverging "w depth" palettes (see `color.ts`'s `W_SIDE_PALETTES`). */
export type WDepthColorMode = Extract<
  FourDColorMode,
  "wBlueOrange" | "wPurpleGreen" | "wCyanMagenta"
>;

/** The {@link FourDColorMode}s that bake a rotation-invariant per-point color
 * attribute on the CPU (see `color.ts`'s `buildColors4`) — the complement of
 * {@link WDepthColorMode}. */
export type FourDAttributeColorMode = Extract<
  FourDColorMode,
  "transform" | "height" | "radius" | "position" | "uniform"
>;

/**
 * The scheduled-hybrid post-word block — "a Menger sponge MADE OF ferns":
 * after each plotted attractor point of system A (and BEFORE the
 * final-transform lens), the chaos game applies {@link depth} independently
 * random maps drawn from this second transform list B, so the plotted
 * distribution is the depth-k B-arrangement of A's attractor — the union of
 * `s_w(A)` over all words `w` of length k. Finite k IS the artwork: as k
 * grows the A-copies shrink into invisibility and the plain B-attractor
 * returns.
 *
 * SCENE-LEVEL, not per-transform: the block rides the scene document (and
 * `AppState`) beside `finalTransform`, never inside a {@link Transform}.
 * ABSENT MEANS TODAY'S BEHAVIOR byte-identically — no block, no extra RNG
 * draws, same stream, same output (the `weight?`/`colorIndex?` convention at
 * scene scope). The UI removes the block at depth 0 (the classic-removal
 * rule), so a present block always has `depth` in 1..`MAX_SCHEDULE_DEPTH`
 * and a non-empty list; `chaos-game-prepare.ts`'s `prepareSchedule` is the one
 * consumption-domain owner and degrades anything else to absent.
 *
 * B IS AFFINE-ONLY, STORED STRIPPED: entries carry only
 * position/rotation/scale/shear and weight — no variations, no `w` block, no
 * chaos rows, no finish/color fields. The natural Bs (sponge/sierpinski
 * arrangements) are pure affine, and running B's variation blends would
 * multiply the mirror surface (CPU + GPU, 3D + 4D — every hand-inlined plot
 * seam and both WGSL kernels) for no demonstrated composition. The picker
 * strips at snapshot time and `persist.ts`'s decoder accepts only the affine
 * fields, so the engine (`chaos-game-prepare.ts`'s `prepareSchedule`) composes
 * affines alone and never consults the rest.
 */
export interface HybridSchedule {
  /** System B's maps — affine-only (see above), weighted like any transform
   * list ({@link Transform.weight}, absent ⇒ 1). */
  transforms: Transform[];
  /** How many random B-maps bend each plotted point — the word length k,
   * an integer in 1..`MAX_SCHEDULE_DEPTH` for a present block. */
  depth: number;
}

/**
 * The depth lift — "pop a planar flame into 3D/4D" EXACTLY. Two plot-time
 * offsets read from quantities the orbit already carries, so the xy shadow
 * of the lifted cloud is the unlifted cloud point for point:
 *
 * - `z`: every plotted point moves `z · (c − ½)` along world z, `c` the
 *   flam3 color coordinate (`c ← c·(1 − speed) + colorIndex·speed`, the
 *   same walk the structural palette reads). flam3's color recursion is a
 *   one-axis affine IFS, so this is a passenger depth coordinate: the
 *   palette's structure becomes physical relief.
 * - `w`: every plotted point moves `w · (s − ½)` along world w, `s` the
 *   even spread (`derivedColorIndex`) of the BASE map that produced it —
 *   the attractor's first-level decomposition `A = ∪ fᵢ(A)` exploded into
 *   one parallel sheet per map. Nonzero `w` makes the scene 4D.
 *
 * The offsets are added AFTER the post-word and the final lens, never fed
 * back into the orbit and never read by a variation (the 3D-radius
 * variations would otherwise couple depth into xy). SCENE-LEVEL beside
 * {@link HybridSchedule}. The block also carries the two INFLATE tilts
 * (below), which do change the orbit. ABSENT MEANS CLASSIC: an absent block,
 * or every amount 0, renders byte-identically; the editor removes the block
 * when all return to 0, and morphs/mutations/the random generator never add
 * one. `depth-lift.ts` owns the consumption domain.
 */
export interface DepthLift {
  /** World-units span of the color-coordinate relief along z. */
  z?: number;
  /** World-units span of the per-map sheets along w. */
  w?: number;
  /**
   * INFLATE (not exact, unlike `z`/`w`): tilt each map's output out of the
   * plane by this many radians, giving a planar genome genuinely 3D
   * dynamics (`depth-inflate.ts` owns the definition). Changes the orbit, so
   * the head-on image changes too.
   */
  inflateZ?: number;
  /** INFLATE into w: the same per-map tilt in each map's `(u, w)` plane.
   * Nonzero makes the scene 4D. */
  inflateW?: number;
}

/**
 * How a {@link ShapeTrap} turns its per-step candidates into ONE palette
 * coordinate: `"min"` keeps the orbit's closest weighted approach to the
 * shape (Pickover's classic), `"threshold"` keeps the FIRST weighted
 * candidate that dips under {@link ShapeTrap.threshold} — the stamps alone,
 * each shaded by how deep the crossing landed, everything else at the ramp's
 * top. Single source of truth for the type and the persistence validator,
 * the {@link COLOR_MODES} discipline.
 */
export const SHAPE_TRAP_MODES = ["min", "threshold"] as const;
export type ShapeTrapMode = (typeof SHAPE_TRAP_MODES)[number];

/**
 * The escape-time family's shape-trap block — Pickover shape-trapping as a
 * scene-level color channel, with an optional fold-chain geometry use. At
 * every step of the forward orbit the trap measures the orbit point's
 * distance to this posed shape. The shade paths can paint the accumulated
 * value through the surface palette; when {@link ShapeTrap.geometry} is true,
 * fold-only escape estimators can also union the pulled-back shape with the
 * escape set. The geometry eligibility gate lives at the app/shader seam;
 * the low-level document vocabulary only records the intent and level band.
 *
 * SCENE-LEVEL, beside {@link HybridSchedule}: one trap per document, riding
 * `AppState`/the scene document rather than a transform. ABSENT MEANS OFF
 * byte-identically — no block, no trap arithmetic anywhere, every emitted
 * shader byte-identical to the pre-trap build (the `weight?`/`chaos?`
 * convention at scene scope). Every OTHER field is optional with the
 * absent-means-classic rule: pose fields default to the identity
 * ({@link ShapePose}'s treatment), `mode` to `"min"`, `threshold` to
 * `shape-trap.ts`'s `DEFAULT_SHAPE_TRAP_THRESHOLD`, `fade` to 0. The
 * resolution domain — every default and floor — lives in ONE place,
 * `shape-trap.ts`'s `resolveShapeTrap`, exactly as the fold lengths' lives
 * in `resolveFoldRadii`; persistence carries pose/color numbers with
 * fidelity, while state and persistence canonicalize geometry's integer
 * band through that resolver.
 *
 * THE POSE IS IN ORBIT SPACE — the space the forward orbit's points live in
 * (`v` space for a chain, `y` space for the Mandelbulb), whose scale is the
 * family's bailout ball. The trap VALUE is scale-relative by construction
 * (distances are measured in the shape's own local units and normalized by
 * its bounding radius), so scrubbing `scale` moves the stamps' SIZE without
 * blowing the channel's [0, 1] range.
 */
export interface ShapeTrap {
  /** The trapped shape ({@link ShapeSpec} — `shapes.ts`'s vocabulary). */
  shape: ShapeSpec;
  /** Trap center in orbit space. Absent ⇒ the origin. */
  position?: Vec3;
  /** Intrinsic Euler XYZ, radians — the {@link ShapePose.rotate}
   * convention. Absent ⇒ no rotation. */
  rotation?: Vec3;
  /** Uniform scale, `> 0`; absent/non-finite/`<= 0` resolves to 1
   * (`resolveShapeTrap`). */
  scale?: number;
  /** Accumulation rule — see {@link SHAPE_TRAP_MODES}. Absent ⇒ `"min"`. */
  mode?: ShapeTrapMode;
  /** The `"threshold"` mode's crossing bar, in NORMALIZED shape units
   * (fractions of the shape's own bounding radius, so it composes with
   * `scale`). Read only under that mode. Absent ⇒ the classic default. */
  threshold?: number;
  /** Fade-by-iteration-index: step `i`'s candidate is weighted by
   * `1 + fade·i` before the min/threshold rule, so a positive fade biases
   * the channel toward the orbit's EARLY (large) stamps. Absent ⇒ 0. */
  fade?: number;
  /** Use the posed shape as fold-chain geometry as well as a color trap.
   * Absent/false ⇒ classic color-only behavior, byte-identically. Geometry
   * reads only `shape` and the pose fields: `mode`, `threshold`, and `fade`
   * remain color-channel controls. */
  geometry?: boolean;
  /** First eligible post-link orbit level, inclusive and zero-based.
   * Absent ⇒ 0. Finite values resolve to nonnegative integers. */
  geometryLevelMin?: number;
  /** Last eligible post-link orbit level, inclusive and zero-based.
   * Absent ⇒ unbounded. Finite values resolve to nonnegative integers;
   * reversed endpoints are sorted by `resolveShapeTrap`. */
  geometryLevelMax?: number;
}

/** Axis-aligned extent of a point cloud, plus radial extent from the origin. */
export interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  minR: number;
  maxR: number;
}

/**
 * Coordinate planes {@link SymmetryParams} can rotate copies IN. This array is
 * the single source of truth for both the {@link SymmetryPlane} type and the
 * persistence validator (`VALID_SYMMETRY_PLANES` in `persist-look.ts`), so the
 * runtime guard can never silently drift from the type.
 *
 * The names — and their index pairs — are exactly {@link Rotation4}'s six
 * planes: in 4D you rotate IN a plane, not ABOUT an axis (a simple rotation
 * fixes the orthogonal complement, an axis in 3D but a whole plane in 4D).
 * The three w-free planes (`xy`/`xz`/`yz`) are the ones that also have a 3x3,
 * and they are what the `SymmetryAxis` they replaced named from the other
 * side: axis `x` = plane `yz`, axis `y` = plane `xz`, axis `z` = plane `xy`.
 * See `affine.ts`'s `symmetryRotation` for the migration's exact matrices
 * (including the one sign the `R_ab` convention does NOT share with
 * "rotation about +y").
 */
export const SYMMETRY_PLANES = ["xy", "xz", "yz", "xw", "yw", "zw"] as const;

/** One coordinate plane a kaleidoscope's rotated copies turn in. */
export type SymmetryPlane = (typeof SYMMETRY_PLANES)[number];

/**
 * Rotational/mirror symmetry: replicate the whole transform set
 * `order` times, each copy rotated by an additional `2π / order` in
 * `plane`, producing a kaleidoscope — see `chaos-game-prepare.ts`'s
 * `prepareChaosGame`. `order: 1` is the identity regardless of
 * `plane`/`twist`: today's system, unreplicated — which is why
 * `affine4.ts`'s {@link import("./affine4").symmetryIsNonFlat} can never
 * force an order-1 system into 4D.
 */
export interface SymmetryParams {
  /** Number of rotated copies, including the unrotated original. `1` = off. */
  order: number;
  /** Coordinate plane the copies are rotated in. */
  plane: SymmetryPlane;
  /**
   * The SECOND angle of a 4D double rotation, as an integer number of
   * sectors: copy `k` additionally turns by `2π·k·twist / order` in the
   * plane ORTHOGONAL to {@link plane} (`xy`↔`zw`, `xz`↔`yw`, `xw`↔`yz`) —
   * implied by the choice of `plane`, never a second field. `0` (and absent,
   * the default) is a SIMPLE rotation, which is what every document
   * predating the 4D kaleidoscope has and what the 3D paths are the only
   * consumers of; `1` and `order - 1` are the left/right ISOCLINIC cases.
   * Holding the first angle at exactly `2π / order` is WLOG — reindexing `k`
   * reaches every cyclic subgroup of order `n` — so one integer covers the
   * whole family.
   *
   * A nonzero twist rotates the attractor OUT of the `w = 0` hyperplane, so
   * it makes the SYSTEM non-flat (`affine4.ts`'s `symmetryIsNonFlat`) exactly
   * as a `w`-plane does.
   */
  twist?: number;
  /**
   * Strength of the rotated copies, `0..1`: a weight multiplier on
   * every copy-`k>0` slot's selection probability (`prepareChaosGame`), so
   * `1` — and absent, the default — is the full kaleidoscope, `0` renders
   * bit-identically to `order: 1`, and values between thin the copies out.
   * Exists so a system morph can CROSSFADE a kaleidoscope instead of
   * snapping the discrete order (`morph.ts`'s symmetry rules): only ever set
   * on a morph's intermediate samples — the document, the UI, and
   * `persist.ts` never carry it.
   */
  blend?: number;
}

/**
 * Rotation of a 4D map, one optional angle in radians per coordinate
 * plane. A 4D rotation has SIX independent planes (vs. three axes in
 * 3D — in 4D you rotate *in a plane*, not *about an axis*): the three planes of
 * the embedded 3D space (`xy`, `xz`, `yz`) plus the three that mix in the fourth
 * coordinate (`xw`, `yw`, `zw`). Each field is the angle of `R_ab` as defined in
 * `affine4.ts` (rotating the `+a` axis toward `+b`). A missing/undefined field is
 * exactly 0 — see {@link Transform4}. All absent ⇒ the identity rotation.
 */
export interface Rotation4 {
  xy?: number;
  xz?: number;
  yz?: number;
  xw?: number;
  yw?: number;
  zw?: number;
}

/**
 * Shear of a 4D map: the six above-diagonal entries of a 4x4 unit
 * upper-triangular matrix `U`, the direct 4D extension of {@link Transform.shear}
 * (a `Vec3` `[xy, xz, yz]` in 3D). Each field `ab` sits at row `index(a)`, column
 * `index(b)` of `U` (with `x=0, y=1, z=2, w=3`), row-major:
 *
 *     U = | 1 xy xz xw |
 *         | 0  1 yz yw |
 *         | 0  0  1 zw |
 *         | 0  0  0  1 |
 *
 * The three 3D-plane entries (`xy`, `xz`, `yz`) occupy exactly the slots
 * `affine.ts`'s `shearMatrix` fills from a `Vec3`; the three `w`-column entries
 * (`xw`, `yw`, `zw`) are the new degrees of freedom the fourth coordinate adds.
 * A missing/undefined field is exactly 0 — mirroring {@link Rotation4}. All
 * absent ⇒ the identity (no shear). `U` is right-multiplied into `R·diag(scale)`
 * — see `affine4.ts` (`composeAffine4`).
 */
export interface Shear4 {
  xy?: number;
  xz?: number;
  yz?: number;
  xw?: number;
  yw?: number;
  zw?: number;
}

/**
 * Optional 4D extension a {@link Transform} can carry (its `w` field): the
 * degrees of freedom that let a 3D map act in 4-space — a translation along
 * `w`, an independent `w` scale, and the three w-mixing rotation/shear planes
 * — without promoting the map to a full {@link Transform4}. This is what lets
 * "4D" be a property of a SYSTEM (some transform's `w` block is present and
 * non-trivial) rather than a separate mode the whole system opts into — see
 * `affine4.ts`'s `isFlatTransform`/`systemIsFlat` (the flatness predicates)
 * and `toTransform4` (the lift that applies these overrides on top of
 * `embedTransform3`'s `w = 0` embedding).
 *
 * The rotation/shear fields are literally `Pick`s of {@link Rotation4}'s and
 * {@link Shear4}'s w-mixing entries, so their meaning is exactly the `R_ab`/
 * `U` convention documented there — this block never invents its own angle or
 * shear semantics, it just exposes the three w-planes each already defines.
 * Every field is independently optional, and absent ⇒ its embed default (see
 * each field below); a block with every field absent, or present and exactly
 * `0`, is equivalent to no block at all.
 */
export interface WExtension {
  /** The fourth position coordinate, `t_w`. Absent ⇒ `0`, the `w = 0` slice. */
  position?: number;
  /**
   * The fourth scale factor, `scale_w`. Absent ⇒ DERIVED — recomputed at lift
   * time as the map's mean spatial contraction `(|sx|+|sy|+|sz|)/3` (the same
   * value a plain 3D embed gets), rather than materialised once, so `scale_w`
   * keeps tracking later scale-X/Y/Z edits instead of freezing a stale mean.
   * Set it explicitly to pin `scale_w` independent of the 3D scale.
   */
  scale?: number;
  /**
   * The three w-mixing rotation planes (`R_ab` convention — see
   * {@link Rotation4}): rotating `+x`/`+y`/`+z` toward `+w`. A missing field
   * is exactly 0, matching {@link Rotation4} itself.
   */
  rotation?: Pick<Rotation4, "xw" | "yw" | "zw">;
  /**
   * The three w-column entries of {@link Shear4}'s unit upper-triangular `U`.
   * A missing field is exactly 0, matching {@link Shear4} itself.
   */
  shear?: Pick<Shear4, "xw" | "yw" | "zw">;
  /**
   * Optional w-plane terms of the map's POST-AFFINE ({@link Transform.post})
   * — the post's own 4D degrees of freedom, as the fields above are the
   * pre-affine's. See {@link WPostExtension}. Absent ⇒ the 3D post lifts
   * w-identity (`affine4.ts`'s `liftPostToPost4`), byte-identically.
   */
  post?: WPostExtension;
}

/**
 * The post-affine's w-plane terms ({@link WExtension.post}): the four
 * {@link WExtension} channels, one stage later in the step. The lift
 * (`affine4.ts`'s `toTransform4`) composes them AFTER the 3D post as
 *
 *     post4 = W · lift(post),   W = T_w · R_w · diag(1, 1, 1, scale) · U_w
 *
 * — `composeAffine4` of a map whose only terms are these — so the 3D post
 * keeps its meaning on the `w = 0` slice and these add the mixing a 3D
 * matrix cannot. A post on a nonlinear map cannot be absorbed into the
 * pre-affine (the variations sit between them) or the final lens (which
 * never feeds the orbit); in 4D that holds plane for plane, so the post's
 * w terms are their own degrees of freedom, not a restatement of the
 * pre-affine's.
 *
 * Every field absent ⇒ its IDENTITY — including `scale`, which is `1`, NOT
 * the pre-affine's derived mean contraction: the lift's w-identity verdict
 * (`liftPostToPost4`) is that a post never contracts `w` at a rate it has
 * no authored reason to know.
 */
export interface WPostExtension {
  /** The post's `w` translation. Absent ⇒ `0`. */
  position?: number;
  /** The post's `w` scale. Absent ⇒ `1`. */
  scale?: number;
  /** The post's w-mixing rotation planes; a missing plane is 0. */
  rotation?: Pick<Rotation4, "xw" | "yw" | "zw">;
  /** The post's w-column shear entries; a missing entry is 0. */
  shear?: Pick<Shear4, "xw" | "yw" | "zw">;
}

/**
 * One affine map of a 4D IFS. With shear and variations it now
 * parameterizes the FULL 20-dimensional affine group of R⁴ — 4 position +
 * 4 scale + 6 rotation ({@link Rotation4}) + 6 shear ({@link Shear4}) — the
 * exact `M = R · diag(scale) · U` (QR-style) picture of the 3D
 * {@link Transform} one dimension up, plus the same post-affine nonlinear
 * {@link Variation} blend. Every field but `position`/`scale` is optional and
 * absent ⇒ its identity, so a plain contraction stays a two-field object and
 * embeds/composes bit-identically. See `affine4.ts` (`composeAffine4`) and
 * `chaos-game-4d.ts`.
 */
export interface Transform4 {
  position: Vec4;
  scale: Vec4;
  /** Plane rotation; omitted ⇒ no rotation (identity linear part before scale). */
  rotation?: Rotation4;
  /**
   * Unit upper-triangular shear factor `U`, right-multiplied as
   * `M = R · diag(scale) · U` (see {@link Shear4}); omitted ⇒ no shear. The 4D
   * analogue of {@link Transform.shear}, completing the affine parameterization.
   */
  shear?: Shear4;
  /**
   * Nonlinear variations blended in after the affine part, same
   * weighted-sum semantics as {@link Transform.variations} (see
   * `variations4.ts`). Omitted or empty ⇒ the map stays purely affine.
   */
  variations?: Variation[];
  /**
   * Optional per-transform POST-AFFINE, mirroring {@link Transform.post}
   * one dimension up — `types.ts`'s {@link Affine4} shape (row-major 4x4
   * plus a `Vec4` translation), applied to the variation sum's output
   * immediately BEFORE the kaleidoscope's symmetry post-rotation, exactly
   * the 3D engine ordering one dimension up. Omitted ⇒ identity,
   * byte-identically.
   *
   * CARRIED ACROSS THE 3D → 4D LIFT: `affine4.ts`'s `embedTransform3`
   * splices a present {@link Transform.post} into `post4` — the 3D post's
   * 3x3 rides the upper-left block, the `w` row/column stay the identity
   * and the `w` translation 0 (the choice is documented there) — so a 3D
   * map that authors one keeps it in every 4D render rather than being
   * silently dropped. A map's {@link WExtension.post} block composes its
   * w-plane terms after that lift (`affine4.ts`'s `composePost4`).
   */
  post4?: Affine4;
  /**
   * Relative selection weight for the 4D chaos game, mirroring
   * {@link Transform.weight}. Omitted ⇒ 1.
   */
  weight?: number;
  /**
   * Palette index for the 4D flame's structural coloring, mirroring
   * {@link Transform.colorIndex} exactly. Omitted ⇒ the derived
   * even spread. Carried across the 3D → 4D lift by `affine4.ts`'s
   * `embedTransform3`, so a `Transform` that authors one keeps it in every
   * 4D render.
   */
  colorIndex?: number;
  /**
   * Color speed for the 4D flame's structural coloring, mirroring
   * {@link Transform.colorSpeed} exactly. Omitted ⇒ `chaos-game-prepare.ts`'s
   * `DEFAULT_COLOR_SPEED`.
   */
  colorSpeed?: number;
  /**
   * Plot opacity for the 4D density renders, mirroring
   * {@link Transform.opacity} exactly (`chaos-game-prepare.ts`'s
   * `resolvePlotWeight` is the one definition). Omitted ⇒ `1`. Carried
   * across the 3D → 4D lift by `affine4.ts`'s `embedTransform3`.
   */
  opacity?: number;
  /**
   * Chaos row for graph-directed selection, mirroring
   * {@link Transform.chaos} exactly — selection is dimension-agnostic, so
   * the meaning, the absent-means-1 rule and the consumption domain are all
   * `chaos-game.ts`'s one definition. Carried across the 3D → 4D lift by
   * `affine4.ts`'s `embedTransform3`, so a `Transform` that authors rows
   * keeps its graph in every 4D render.
   */
  chaos?: number[];
  /**
   * Shape emitter, mirroring {@link Transform.emitter} exactly — the shape
   * vocabulary is deliberately 3D (`shapes.ts`'s own parity statement), so
   * the 4D step samples the shape AT `w = 0` and lets this transform's 4D
   * affine pose the lifted `(x, y, z, 0)` sample; see `chaos-game-orbit-4d.ts`'s
   * `stepOrbit4` for the one place that choice acts. Meant to be carried
   * across the 3D → 4D lift by `affine4.ts`'s `embedTransform3` exactly as
   * {@link chaos} is.
   */
  emitter?: ShapeSpec;
}

/** Axis-aligned extent of a 4D point cloud (the 4D analogue of {@link Bounds}). */
export interface Bounds4 {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  minW: number;
  maxW: number;
}
