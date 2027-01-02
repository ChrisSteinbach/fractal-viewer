import type { ResolvedShapeTrap } from "../shape/shape-trap";
import type { ShapeSpec } from "../shape/types";
import type { SphereInversionWgslShape } from "./surface-sphere-inversion-gpu";
import type { ResolvedTiling } from "../shape/tiling";
import type { Vec3 } from "../shape/vec";

import { SURFACE_GPU_FRONTIER_ARRAYS } from "./surface-de-gpu-layout";

export interface SurfaceGpuKernelOptions {
  /**
   * Shade mode only: end the text before the classic shading entry and
   * emit the shape's own color, normal, floor, backdrop and distance as
   * functions instead (`real-light-gpu.ts` appends the passes that call
   * them). The color, normal and floor blocks are the classic entry's own
   * text, cut out rather than restated, so real light can never draw a
   * shape in other colors than today's light does.
   */
  realLight?: boolean;
  /** Use the point search by boxes in an affine core. Binding 13 must
   * carry the packed tree. Thick 4D queries still use the segment search. */
  blocks?: boolean;
  /** Emit only the formula field and its hit attribution. The caller owns
   * the entry point and group 0. The Surface params and tables use group 1. */
  glassField?: boolean;

  /** Optional linear HDR shade path. Inert in march/eval; absence preserves
   * shader source and the RGBA8 output layout. Binding6 becomes vec4f/ray,
   * binding12 supplies the optional actual raster backdrop. */
  lighting?: boolean;
  /** Which entry point (and binding interface) to generate. */
  mode: "eval" | "march" | "shade";
  /** Eval diagnostic: return the certified march stride instead of the
   * legacy acceptance distance. Uses the same scalar result buffer and
   * cutoff contract; ordinary eval and all shading keep their old values.
   * Inert outside eval mode. */
  evalStride?: boolean;
  /** Which CORE BODY to emit (module doc). "fold" (the default, and
   * every config predating the second core, byte-identical source) is the
   * width-`width` fold frontier mirroring `estimateDistance`; "affine" is
   * the fixed width-4 refined ladder mirroring `estimateDistanceRefined`
   * — the estimator a FOLD-FREE base map set is entitled to. Pick between
   * those two the way the CPU does, off `deHasFolds(de)`. Under "affine"
   * the `width`, `sharedFrontier`, `bnbStage2` and `shadeDeWidth` options
   * are all inert (the ladder has one width and no branch fan to cheapen
   * — the GLSL affine arm carries no probe either). "escape" is the
   * forward escape-time loop mirroring `estimateEscapeDistance` for
   * `analyzeEscapeSystem` systems, CYCLING through its formula chain
   * — pack with {@link packEscapeGpuParams} AND
   * {@link packEscapeGpuMaps} (binding 1 carries one `GpuMap` per link),
   * same inert options as "affine", and `lens` throws.
   * "affine4" is the refined ladder ONE DIMENSION UP
   * — `surface-de-4d.ts`'s `estimateDistance4Refined` behind the view
   * lift (rotor + w0 + slice-thickness slab) — for `analyzeSurfaceSystem4`
   * systems: pack with {@link packSurface4GpuParams} +
   * {@link packSurfaceGpuMaps4} (binding 1 is `array<GpuMap4>`), same
   * inert options as "affine", and a nonzero `footprint` throws at pack.
   * `lens` is LIVE — `descendLens4`'s branch sweep around this REFINED
   * core, i.e. `descendLens4(refine=true)`.
   * "fold4" is the FOLD frontier one dimension up —
   * `surface-de-fold-4d.ts`'s `descendFold4` refine=FALSE (3D's fold-core
   * precedent: refinement measured a value no-op on pure-fold systems)
   * behind the same view lift — for 4D systems whose base maps fold.
   * Pack it exactly like "affine4" (same params tail, same `GpuMap4`
   * maps, same footprint throw); `width` is LIVE here as it is under
   * "fold", `shadeDeWidth` emits the same probe descent, and
   * `sharedFrontier`/`bnbStage2` are inert by measured 3D verdict (see
   * their own docs). `lens` wraps it in the same sweep at
   * `descendLens4(refine=FALSE)` — the core cutoff the wrapper hands
   * down is the CPU's `refine ? innerCutoff : 0`, so this arm passes 0.
   * "bulb" is the escape core's SIBLING — `bulb-de.ts`'s
   * `estimateBulbDistance`, the forward triplex-power orbit — for
   * `analyzeBulbSystem` systems: pack with {@link packBulbGpuParams},
   * skip the maps buffer (binding 1 is not declared), same inert
   * options as "escape", and `lens`/`balloon` throw for the same
   * reasons. Deliberately NOT a fourth `foldKind` on the escape core:
   * those bodies dispatch on `kind != 2` / `kind != 1`, so an
   * unrecognized kind would silently run both folds.
   * "escape4" is the escape core ONE DIMENSION UP —
   * `escape-de-4d.ts`'s `estimateEscapeDistance4` behind the 4D cores'
   * view lift — for `analyzeEscapeSystem4` systems: pack with
   * {@link packEscape4GpuParams} AND {@link packEscape4GpuMaps} (binding
   * 1 is `array<GpuMap4>` carrying one FORWARD 4x4 per link), same inert
   * options as "escape", `lens`/`balloon` throw, `groundPlane` composes,
   * and a nonzero `footprint` or `sliceHalfW` throws at pack.
   * "sphereInv" and "sphereInv4" are the SPHERE-INVERSION cores —
   * `sphere-inversion-de.ts` / `-de-4d.ts`'s seed-orbit estimator, emitted
   * once for both dimensions by `surface-sphere-inversion-gpu.ts`'s
   * `sphereInversionWgslSource` (the 4D one behind escape4's view lift).
   * Neither a descent nor a forward orbit: binding 1 is re-typed
   * `siTable: array<vec4f>` ({@link packSphereInversionGpuTables}), the
   * header rides the variant block ({@link packSphereInversionGpuParams} /
   * {@link packSphereInversion4GpuParams}). `groundPlane`, `finish`,
   * `lighting`, `statusOut`, `rays` and `evalStride` compose; `width`,
   * `shadeDeWidth`, `sharedFrontier`, `bnbStage2`, `slabExt` and
   * `mapsUniform` are inert; lens, balloon, tiling, shape trap (colour and
   * geometry), condensation, schedule, xaos, pattern, optics and the slab
   * cover THROW, each with its reason (docs/sphere-inversion-gpu.md
   * section 3).
   */
  core?:
    | "fold"
    | "affine"
    | "escape"
    | "affine4"
    | "fold4"
    | "bulb"
    | "escape4"
    | "sphereInv"
    | "sphereInv4"
    | "menger"
    | "menger4"
    | "sphaira"
    | "sphaira4";
  /** Emit the FOLD FINAL-transform lens wrapper (`descendLens`, the
   * pure-fold final lens's vocabulary; the 4D arm lifts it to the 4D
   * cores as `descendLens4`): the descent body (any core but
   * "escape") is renamed `surfaceDECore` and a new `surfaceDE` sweeps
   * the lens's inverse fold branches around it, each an affine-lensed
   * core descent — so the mode entries' call sites are untouched text.
   * Absent or false reproduces the no-lens source byte for byte. Branch
   * kind and count are RUNTIME params (one pipeline per session, GLSL
   * parity). In shade mode the hit-info descent gets the same treatment
   * (renamed core + argmin-sweep wrapper) and the probe, when emitted, its
   * own renamed sweep — the fold-lens port's stage C. Under the 4D cores
   * the wrapper additionally OWNS THE VIEW LIFT — a documented deviation
   * from 3D's untouched-core signatures, forced by where the lift lives
   * (THE FOLD-LENS WRAPPER in the module doc) — and the lens rides the
   * appended {@link SURFACE_GPU_PARAMS4_LENS_BYTES} params block. */
  lens?: boolean;
  /** Apply the fold-final transform's own post-affine inverse before the
   * lens fold sweep. This is a separate compile gate so a lens whose post
   * is absent retains the pre-post generated source byte for byte. Its
   * inverse rows ride a params tail appended after every older optional
   * block; hosts must pair this flag with a post-bearing `foldFinal` packed
   * by {@link packSurfaceGpuParams}/{@link packSurface4GpuParams}. */
  lensPost?: boolean;
  /** Wrap the compiled variant in the BALLOON inverted-union
   * (`balloon-de.ts`'s `estimateBalloonDistance`, the SURFACE_BALLOON
   * GLSL arm's WGSL twin): after the (optional) lens composition
   * produces the block owning the public names — core, or lens wrapper
   * over core — those publics rename one level out to
   * `surfaceDE*Fractal` and an appended wrapper owns the public
   * `surfaceDE`/`surfaceDEProbe`/`surfaceDEHitInfo`, evaluating
   * `min(DE(p), (|p−c|/rho)·DE(I(p)))` over them — the lens's
   * token-rename mechanism one level further out, composing over ANY 3D
   * descent variant (fold/affine, lens or not), so the mode entries'
   * call sites stay textually untouched (THE BALLOON WRAPPER in the
   * module doc). Balloon params ride the appended {@link
   * SURFACE_GPU_PARAMS_BALLOON_BYTES} params block ({@link
   * packSurfaceGpuParams}'s third argument — a balloon kernel must be
   * fed a balloon-packed buffer). Absent or false reproduces the
   * no-balloon source byte for byte. Every FORWARD core THROWS — a
   * forward-orbit solid's interior reaches the ball center, so its echo
   * swallows the camera (the measured verdict for the escape folds,
   * re-measured on the Mandelbulb rather than inherited); those sessions
   * render plain. The 4D DESCENT cores compose, on the appended {@link
   * SURFACE_GPU_PARAMS4_BALLOON_BYTES} block ({@link
   * packSurface4GpuParams}'s `balloon` argument) — the wrapper text is
   * unchanged, which is what makes the semantics slice-then-invert (THE
   * BALLOON WRAPPER in the module doc). */
  balloon?: boolean;
  /** Ground plane: an infinite one-sided floor below the
   * session ball that MISS rays classify against in the march — a ray
   * crossing the floor inside the fade band terminates {@link
   * SURFACE_GPU_RAY_PLANE} instead of MISS (both sphere-gate early-outs
   * and the step loop's sphere exit; EXHAUSTED never planes) — and the
   * shade entry lights at the analytic crossing with the hit path's
   * penumbra-shadow/AO loops (probe-width discipline included), fog and
   * a radial fade into the pixel's own backdrop, mirroring the
   * SURFACE_GROUND_PLANE GLSL arm term for term. Plane quantities ride
   * the appended {@link SURFACE_GPU_PARAMS_PLANE_BYTES} params block
   * ({@link packSurfaceGpuParams}/{@link packEscapeGpuParams}'s
   * `groundPlane` argument — a plane kernel must be fed a plane-packed
   * buffer). Absent or false reproduces the no-plane source byte for
   * byte. `balloon` THROWS (the enclosing shell has no horizon for a
   * floor to sit on — the GLSL arm refuses the same pair); EVERY core is
   * supported — both FORWARD cores (the classic Mandelbox/Mandelbulb
   * floor) and the three 4D ones, whose plane block
   * rides the appended {@link SURFACE_GPU_PARAMS4_PLANE_BYTES} instead —
   * and `lens` composes exactly as the GLSL side's stripped lens+plane
   * program does. Inert in eval mode (no rays terminate). */
  groundPlane?: boolean;
  /** Space tiling, resolved by `tiling.ts` before this seam. Finite group
   * roots and either arm's optional analytic clip bake into the source; the
   * exact 16-byte tail carries a construction code plus lattice `h` when
   * live. Both wrappers fold the query FIRST and call the otherwise untouched
   * compiled core/lens once. Finite then maxes with the clip; lattice maxes
   * with its mandatory origin ball and the clip — `tiling-de.ts` exactly.
   * Null/absent emits the pre-tiling source byte for byte, and the finite arm
   * retains its already-shipped source byte for byte. All seven cores compose;
   * The core's kaleidoscope stays inside that call; no commuting is needed
   * (docs/tiling-contract.md). Lattice Balloon and a real 4D slab remain refused. Mesh-bearing
   * clips are refused until tiling owns a mesh-atlas binding. */
  tiling?: ResolvedTiling | null;
  /** Per-slot surface FINISHES (surface-finish.ts): replace the shade
   * entry's fixed Blinn-Phong lines with the emitted `finishShade`
   * (`surfaceFinishShadeSource(SURFACE_FINISH_WGSL)`) reading each hit
   * slot's authored lanes. Absent or false reproduces today's source
   * BYTE FOR BYTE across every mode/core/variant — and that is the
   * feature's byte-identity MECHANISM, not a convenience: `pow(x, 32.0)`
   * literal -> a per-slot uniform value is NOT an exact identity, so the
   * parametric path is compile-gated and an unauthored document compiles
   * literally today's program text (`foldVariationFn`'s
   * same-function-object philosophy applied to shaders; the classic
   * params reproduce the fixed formula's VALUES, never its bytes).
   * `finish: true` changes SHADE-MODE emission alone: march/eval kernels
   * never read `shadeMaps`, so their source stays byte-identical even
   * with the flag on — one options object can build a session's march
   * and shade kernels. Under shade + finish the `shadeMaps` stride grows
   * 1 -> 3 vec4f per slot: `[0]` (rgb, trapIndex) unchanged, `[1]` =
   * (specular, shininess, metalness, reflect), `[2]` = (transmit,
   * reflectionTint, patternConfig, scale); finish-only materials keep B.zw
   * zero, byte-identical to the pre-pattern stride. The lane order is
   * `surfaceMaterialLanes`' — the ONE definition, shared with the GLSL
   * uniform pair. Pack the buffer with {@link packSurfaceGpuShadeMaps}'
   * material slots, present exactly when finish OR pattern is set.
   * Deliberately NO `ShadeParams` append ({@link SURFACE_GPU_SHADE_BYTES}
   * stays 224) and NO frozen params-block change at any offset in either
   * dimension — the wire is the per-slot shadeMaps lane alone. The
   * FORWARD cores (escape/bulb/escape4) leave `hi.firstChoice` at its
   * constructed 0, so slot 0 IS their wire: the shared host selector's
   * first positive-weight transform, deterministic and disclosed. Under
   * `balloon` a shell
   * hit's `firstChoice` comes from the hit-info descent at the INVERTED
   * point, so the echo inherits its source map's finish for free —
   * `balloonTint`'s albedo-side mix and its ordering are unchanged (the
   * tint applies to `base` BEFORE `finishShade` sees it). The ground
   * plane stays MATTE: `shadeGroundPlane` is untouched by this flag (its
   * own recorded "lighting minus specular" decision). Composes with
   * every core and with lens/balloon/groundPlane — no new throws. */
  finish?: boolean;
  /** Independent per-slot patterned-albedo gate. Under shade mode it makes
   * shadeMaps stride 3, fetches the shared A/B lanes even when `finish` is
   * false (pattern-only keeps the fixed classic lighting lines), carries
   * the hit's raw attractor-frame source point on the hit-info (the
   * `source4` member), and splices the ONE shared pattern body
   * (surface-pattern-shade.ts's WGSL twin) plus the pattern arm's call
   * into the shade entry — the document's order: color source -> balloon
   * palette -> tint -> pattern -> lighting -> fog. The 224-byte ShadeParams layout
   * grows to 240 under shade+pattern with the calibration quartet
   * (`shade.patternCalibration`); march/eval kernels stay byte-identical,
   * and so does every pattern-absent shade kernel. */
  pattern?: boolean;
  /** The optical transport gate (`docs/surface-dielectric-transport.md`):
   * under SHADE mode it splices `dielectricOpticsSource("wgsl")` — the ONE
   * shared optics body, verbatim — plus the production boundary query (a
   * bounded march of the composed public estimator at
   * `DIELECTRIC_CROSSING_EPS_REL` of the slot's optical radius, anchored
   * same-boundary suppression per `DIELECTRIC_ANCHOR_ENVELOPE_REL`, the
   * march's own domain gates) and a second entry `transportRays` beside
   * `shadeRays`. The transport reads TWO new bindings: 13
   * `opticsMaps` (the frozen `packSurfaceGpuOpticsMaps` lane pair per
   * slot) and 14 `transportState` (two vec4f per ray: radiance.rgb +
   * residual, then status/failure/reason/generation), and ONE
   * `ShadeParams` member — `transport: vec4f`, the replay-pass word
   * (`SURFACE_GPU_SHADE_OPTICS_BYTES` / the pattern-absent 240).
   * Absent or false reproduces today's source BYTE FOR BYTE across every
   * mode/core/variant — the finish gate's compile-gate mechanism is the
   * whole feature's identity discipline: a document without authored
   * transmission compiles literally today's program text, constructs no
   * trace, and the classic finish path (including a legacy
   * `finish.transmit`) is untouched. The transport entry routes per ray:
   * a HIT whose slot resolves optics runs the replay-pass dielectric
   * trace (medium state caller-carried; a crossing's medium flip is
   * definitional, never a distance-sign inference), while a HIT on a
   * classic slot returns after one hit-info evaluation — shadeRays owns
   * that pixel exactly as before. Refusals, guards and inside misses are
   * unresolved work, never background; an invalid or schedule-exhausted
   * sample goes black with the frame's counts disclosing it. Composes
   * with every core and with lens/tiling/balloon/groundPlane (the
   * boundary query rides the same composed estimator the primary march
   * does); REFUSES the lighting gate — both entries own the hit path's
   * output. Rear radiance is the ENVIRONMENT ONLY in this emission
   * (backdrop + the ground-plane terminal, linearized by the file's 2.2
   * convention); rear fractal geometry is the rear-scene task's seam
   * (`transportRearRadiance`, one function). The GLSL twins arrive
   * separately. */
  optics?: boolean;
  /** The optical transport's per-sample path budget — the runtime's, not
   * the document's (the contract keeps work budgets out of material
   * identity), exposed so a caller can bound one dispatch's worst case:
   * the production lane sizes batches from measurements, and the
   * agreement legs bound their control dispatch under the job-watchdog/
   * kernel-driver submission ceilings. Both caps (processed paths and
   * interfaces — the oracle couples them) emit from this one number.
   * Absent emits the shipped cap byte-identically. */
  transportMaxPaths?: number;
  /** Finite optics shade only: pause after this many additional processed
   * paths, retaining the same LIFO trace and replay threshold in binding 1.
   * This is a scheduling quantum, not a work limit. Direct codegen defaults
   * to uninterrupted execution (undefined/0); the host explicitly supplies
   * its resolved production default. No other core or entry is changed. */
  finiteTransportChunkPaths?: number;
  /** Sphere-inversion glass shade only: the same continuation over the
   * generic path stride, pausing after this many additional processed
   * paths. Its storage takes binding 16 (binding 1 is the family's
   * `siTable`), and every WGSL identifier the finite text calls `finite*`
   * emits as `si*`. Direct codegen defaults to uninterrupted execution
   * (undefined/0); the host supplies the resolved production quantum. */
  sphereInversionTransportChunkPaths?: number;
  /** Sphere-inversion glass continuation only: the pending chain's replay
   * log (`finite-transport-work.ts`'s log constants). While a pool slot
   * traces pass k it appends each processed path's boundary-query answer
   * to its log region, and pass k+1 — pinned to the same slot by the
   * host, since the log rides the slot — consumes the region in order
   * for every pop whose bound exceeds pass k's theta (exactly the pops
   * pass k processed; the oracle's superset-in-order argument, executed
   * and verified by the fixture's replay arm) and answers only the new
   * band's queries itself. The radiance/residual arithmetic is untouched
   * (same order, same values), so no pixel moves; only the skipped
   * queries' march cost is saved — the cold pending chain's recompute,
   * which the fixture measured at 82% of pass 1. A pass writing region
   * parity k reads region parity k-1, whose header names the ray and
   * pass that wrote it: a slot inherited from another trace (a promoted
   * speculative pass) fails the check and recomputes whole. Absent/false
   * — every other backend, the unchunked diagnostics, the bench's log-off
   * arm — reproduces today's source BYTE FOR BYTE and allocates nothing. */
  transportLog?: boolean;
  /** The pentagrid floor's gate (`look/pentagrid-floor.ts`): the floor
   * PATTERN is a look field, so this flag keys the TEXT, never the pattern
   * value — a floor session compiles it exactly when the ground-plane arm
   * is on, and a live pattern/rule/palette/grout edit is a uniform rewrite
   * of the 32-float tail, never a kernel regeneration. Under SHADE mode it
   * declares the shade struct's `floorPentagrid: array<vec4f, 8>` member
   * (appended LAST in the conditional chain —
   * {@link SURFACE_GPU_SHADE_FLOOR_TAIL_BYTES}), splices the ONE shared
   * WGSL floor body (`pentagridFloorAlbedoSource`) beside the checker
   * branch both floor sites dispatch against (the checker text stays
   * inline), widens the pattern dispatch to
   * `>= 1.5` pentagrid / `>= 0.5` checker, and threads the finish room
   * body's pentagrid reflection + the `acceptEps` parameter it reads
   * (`params.pixelEps`, the march's own acceptance slope). The floor body
   * reads `shade.floorPentagrid` and `params.groundAlbedo` — the look's
   * wire on the shade struct, the ball on the geometry block. March and
   * eval kernels stay byte-identical (structurally inert outside shade
   * mode), and so does every floorPattern-absent shade kernel. THROWS
   * without `groundPlane` — there is no floor to paint. */
  floorPattern?: boolean;
  /** Only the sphere-inversion cores have a signed optical boundary. */
  opticsBackend?: "sphereInversion";
  /** The sphere-inversion glass backend's EXACT MÖBIUS NORMAL, OPT-IN and
   * not the shipped default: every transport normal (the boundary query's
   * landing and reported normals, the floor shadow's crossings) comes from
   * the binding member's folded normal reflected back
   * through the fold (`sphere-inversion.ts`'s
   * `sphereInversionFoldedNormal`, one estimator evaluation) instead of four
   * tetrahedron taps, falling back to the taps where no gradient exists.
   * It changes the normal the starters' images were approved with, so it
   * is a LOOK decision and ships only as this A/B arm
   * (`docs/sphere-inversion-family.md`, "The exact normal"). Requires
   * `opticsBackend: "sphereInversion"`; absent/false is byte-identical. */
  sphereInversionExactNormal?: boolean;
  /** The sphere-inversion cores' ONE construction (`sphereInv`/
   * `sphereInv4` only): its generator count and fold depth size the
   * estimator's per-evaluation private arrays and the fold's structural
   * loop bound (`sphereInversionWgslSource`'s `shape`) instead of the
   * registry maxima. The arithmetic is unchanged; the kernel must be run
   * only against that construction's table. Absent is byte-identical. */
  sphereInversionShape?: SphereInversionWgslShape;
  /** The sphere-inversion cores' table in WORKGROUP memory: its vec4
   * count, the construction's whole table (`sphereInversionWgslSource`'s
   * `workgroupTable`). Every entry of the module copies it first, then
   * reads it from there. Requires `sphereInversionShape` (the same frozen
   * construction). Absent is byte-identical. */
  sphereInversionWorkgroupTable?: number;
  /** The escape family's SHAPE-TRAP color channel (`types.ts`'s ShapeTrap;
   * the formula is `escape-de.ts`'s, defined once): bake this spec's SDF
   * into the kernel (`shapeSdfSource`, the create-time-geometry decision —
   * the finish flag's compile-gate precedent), run the trap's two
   * accumulators inside the shade hit-info orbit, carry the value as the
   * hit-info's `shapeTrap` member, and let the shade entry's color-source
   * dispatch read it at source 6. The LIVE pose/mode/threshold/fade
   * quantities ride the appended trap params block (module doc's layout;
   * {@link SURFACE_GPU_PARAMS_TRAP_BYTES} /
   * {@link SURFACE_GPU_PARAMS4_TRAP_BYTES}) — pack with the packers'
   * `shapeTrap` argument. FORWARD cores only (escape, bulb, escape4):
   * every descent core THROWS — the channel is the escape family's, and
   * the descent hit-info is a branch sweep with no forward orbit for the
   * accumulator to ride. Absent or null reproduces the trap-free source
   * BYTE FOR BYTE across every mode/core/variant. COLOR ONLY: march/eval
   * bodies never read the block (their structs declare it so one options
   * object builds a session's kernel pair), and no marching quantity
   * changes at any color setting. Geometry is the independent gate below. */
  shapeTrap?: ShapeSpec | null;
  /** Optional marching use of {@link shapeTrap}. Pass the SAME resolved trap
   * used by the params packer (it is accepted structurally, but only the flag
   * and these two endpoints are read). `geometry: true` compiles the
   * fold-chain term into `core: "escape"` / `"escape4"`; the posed SDF keeps
   * reading the existing live inverse pose/scale block, while the inclusive
   * zero-based band is a create-time constant. Omitted/null/false keeps the
   * color-only source byte-identical. `core: "bulb"` throws when enabled: its
   * power orbit is not eligible geometry and must never change silently. */
  shapeTrapGeometry?: Pick<
    ResolvedShapeTrap,
    "geometry" | "geometryLevelMin" | "geometryLevelMax"
  > | null;
  /** Condensation codegen input. Pass the DE's recursive map count plus its
   * symmetry-expanded emitters directly; codegen validates the same 24-record
   * and unique-shade suffix contract as the packers, then bakes one ShapeSpec
   * per unique base-emitter shade. Absent, null, or an empty emitter list
   * emits the pre-condensation source byte for byte. Descent cores only.
   * `sigmaMin` (the emitter affine's smallest singular value) is the
   * declared-resolution stride cap's world scale for mesh-bearing emitter
   * shapes — the closed-solid mesh treatment's derivation reads it. */
  condensation?: {
    mapCount: number;
    emitters: readonly {
      shape: ShapeSpec;
      shadeIndex: number;
      sigmaMin: number;
    }[];
  } | null;
  /** Hybrid alphabet codegen gate. `mapCount` is the recursive A count;
   * `scheduleMapCount` is the affine B suffix packed immediately after A.
   * A missing/null/zero-B value emits the legacy source byte for byte. */
  schedule?: {
    mapCount: number;
    scheduleMapCount: number;
  } | null;
  /** Graph-directed inverse-chain gate. `predecessorMasks[current]` has
   * bit `source` set exactly when the forward edge source -> current is
   * effective after weight support and the chaos game's degenerate-row
   * fallback. Recursive A states occupy the first map slots; unique
   * condensation emitters follow them and symmetry copies share a state.
   * Missing/null/zero-state input emits the classic source byte for byte. */
  chaos?: {
    activeStateCount: number;
    predecessorMasks: ArrayLike<number>;
  } | null;
  /** ROOT VISIBILITY gate (`surface-de-query.ts`'s `surfaceRootHides`): some map
   * or emitter carries `rootHidden`, so the descents skip it at the first A
   * level. The flag rides a lane the map record already had spare (`p1.y` in
   * 3D, `p1.z` in 4D), so the wire and the strides do not move. Derive it
   * with `surfaceHasRootOpacity`. Descent cores only. Absent or false
   * emits the classic source byte for byte, and packs the classic bytes. */
  rootHidden?: boolean;
  /** Per-map STATE-BOUND lane. When on, `GpuMap`/`GpuMap4` gain one
   * appended `stateBound: vec4f` member (`xyz` center, `w` radius) and the
   * affine ladders read it in place of the global ball wherever the CPU's
   * `descend`/`refinedCertValue` read a `SurfaceDEMap.stateBound*` field —
   * the multi-component fit that gives each xaos block its own descent
   * frame. Pack the maps buffer with `packSurfaceGpuMaps`/
   * `packSurfaceGpuMaps4` under the SAME `{ stateBounds: true }`, or the
   * stride disagrees; a zero lane falls back to the global ball, so a
   * DE without per-state bounds renders value for value either way.
   * Supported by `core: "affine"`/`"affine4"` only (every other core
   * THROWS: the fold frontiers' oracle reads no state ball). Absent or
   * false emits the pre-lane source byte for byte. */
  stateBounds?: boolean;
  /** March-mode ray derivation. "pose" (default) keeps the bench baseline:
   * NDC pixel centers against the pose basis — byte-identical output to
   * the pre-shade-split generator. "unproject" derives rays the GLSL
   * tracer's way (near/far clip points through shade.invProjView, with
   * params.ro as uCamPos) and adds the flag-gated march-start hash dither
   * — the app path, where inset/centered-projection parity matters.
   * Ignored outside march mode. */
  rays?: "pose" | "unproject";
  /** March-mode STATUS side-channel (module doc): also write each
   * dispatched ray's post-pass status as a `u32` at its own slot in the
   * active list — `@group(0) @binding(5) statusOut: array<u32>` — so the
   * host can rebuild the active list from 4 B per ACTIVE ray instead of
   * reading the whole 16 B/ray `states` buffer back per sweep. The value
   * is `u32(st.y)`, the {@link SURFACE_GPU_RAY_ACTIVE} vocabulary; every
   * exit of `marchRays` writes it, so a slot's word is always this pass's
   * answer and never a stale one. Absent or false reproduces the
   * pre-side-channel source byte for byte — which is what keeps the bench's
   * march baselines the same kernel they have always been — and THROWS
   * outside march mode (a host that binds a status buffer to an eval or
   * shade pipeline has a contract bug worth hearing about). HOST
   * CONTRACT: bind a `rays`-long `array<u32>` at binding 5 with the
   * pipeline layout declaring it `storage`; the kernel writes only slots
   * `[0, itemCount)`, so a slice's answers land at the slice's own
   * offsets and everything past `itemCount` keeps whatever was there. */
  statusOut?: boolean;
  /** Frontier width — `SURFACE_FOLD_BEAM_WIDTH` for production parity;
   * the bench sweeps 12/8/6/4 to reproduce the measured width curve. LIVE
   * under `core: "fold"` and `core: "fold4"`. IGNORED under the fixed
   * width-4 ladders `core: "affine"`/`"affine4"` (still validated, so a
   * bad value is caught wherever it came from). */
  width: number;
  /** Shade-mode only: frontier width for the shading PROBE evals — the
   * normal/shadow/AO taps in `shadeRays` (module doc). When set
   * and ≠ `width`, a second descent `surfaceDEProbe` is emitted at this
   * width (always private frontier arrays) and the probe taps call it.
   * Absent or equal to `width` reproduces the pre-probe-split source byte
   * for byte. Honored by both FRONTIER cores ("fold" and "fold4" — same
   * one-text-two-names derivation). Ignored outside shade mode. */
  shadeDeWidth?: number;
  /** Threads per workgroup. */
  workgroupSize: number;
  /** Workgroup-shared (banked, transposed) frontier vs private arrays.
   * Inert under `core: "affine"`/`"affine4"` — the unrolled ladders keep
   * their four chains in scalars, so there is no frontier to place — and
   * under `core: "fold4"`, whose frontier is ALWAYS function-scope
   * private: 3D measured the workgroup-shared variant 2-3.3x SLOWER, so
   * the 4D port ships the winner alone rather than re-emitting a banked
   * body no one would select ({@link surfaceGpuWorkgroupBytes} stays 0
   * there). */
  sharedFrontier: boolean;
  /** Include the stage-2 branch-and-bound skips (value no-ops).
   * Inert under `core: "affine"`/`"affine4"` — the skips bound FOLD
   * branch enumeration, and the ladders enumerate none — and under
   * `core: "fold4"`, which does not emit them per branch at all: 3D
   * measured them 1.4-1.6x slower GPU-side at both far-field and
   * near-surface poses, and they are value no-ops, so their absence costs
   * the 4D kernel nothing against its oracle (the 4D oracle additionally
   * bypasses them whole under a slab query — `descendFold4`'s SEGMENT
   * BYPASS note). A covered fold4 body applies the same bounds to whole
   * RUNS of branches instead (`slabCover`), whatever this flag says. */
  bnbStage2: boolean;
  /** The slab's register-pressure probe (module doc): the
   * order-6 kaleidoscope-4D sweep runs ~35x slower on compute than the
   * same estimator's fragment GLSL, and the suspected mechanism is the
   * extra live `ext` vec4f registers the slice-thickness slab threads
   * through every beam-ladder tuple. Meaningful ONLY under the 4D cores
   * `"affine4"` and `"fold4"` — inert everywhere
   * else, exactly like `width`/`sharedFrontier`/
   * `bnbStage2` under `core: "affine"`. Absent or `true` reproduces
   * today's slab source byte for byte. `false` emits the
   * 4D descent and hit-info bodies WITHOUT the half-extent
   * machinery: every `segmentRadius4(x, xExt)` call becomes `length(x)`,
   * and the `ext`/`aExt`/…/`imgExt`/`jExt` registers plus their
   * `if (params.sliceHalfW > 0.0)` propagation disappear — under
   * "fold4" that set is `ext`/`sExt`/`eu`/`preExt`/`imgExt` plus the
   * `fcExt`/`fnExt` frontier arrays and the u-space region-distance
   * relaxation the segment needs — the h=0-only kernel. The shared helpers `segmentRadius4`/
   * `mapApplyLinear4`/`finalApplyLinear4`/`rotorInvWCol4` stay declared
   * either way (a struct/function never reads past its own use; Tint
   * DCEs the unused ones). HOST CONTRACT: a `slabExt: false` pipeline
   * must never be fed a packed `sliceHalfW > 0` — the params struct
   * still declares the field, unread by the descent (the shade entry's
   * radius color multiplies it by a hit-info `sStar` this variant pins
   * at 0 — identically no slab influence), so the body would
   * silently render the h=0 slice; the packer cannot see kernel
   * options, so keeping the two in sync is the caller's obligation. */
  slabExt?: boolean;
  /** The bounded midpoint cover for systems {@link slabExt} cannot answer
   * exactly (module doc, THE SLAB COVER): meaningful ONLY under the 4D
   * DESCENT cores `"affine4"`/`"fold4"`, with `slabExt` on, and with no
   * tiling (tiled 4D slabs are refused at pack, so the composition is
   * refused here loudly rather than generated unsound). When set the
   * composed descent (core, or core under its fold-final lens) is renamed
   * `surfaceDECovered`/`surfaceDEProbeCovered` and generated as the POINT
   * estimator behind an external view lift — the `slabExt: false` body
   * verbatim — and an appended `surfaceDE` wrapper owns the public name:
   * it seeds the lifted query and its half-extent, then evaluates
   * {@link SLAB_COVER_PIECES} equally spaced midpoints of the segment and
   * returns `max(0, min_i(DE(mid_i) - halfPiece))` — the CPU oracle's
   * bound, whose complete-partition argument needs no Lipschitz field.
   * The march keeps the value-argmin sample of the hit it accepts in the
   * ray state (`st.w`), and shade lights and colors that hit from that ONE
   * sample: hit-info (`sStar = s_i`; the pattern `source4` from that
   * sample's own hit info), normal, shadow and AO — the surface the march
   * drew is that sample's level set. The march and shade kernels of a
   * cover session are therefore a PAIR. Under a FINITE tiling the cover
   * composes through the wall split: the split-plus-cover arm's piece
   * loop covers each folded piece over the same point body, and the
   * winning sample is kept in the original slab's parameter.
   * `sliceHalfW == 0` takes the point
   * body — value-for-value the no-cover kernel. Over a fold4 core the
   * covered body also steps over whole runs of fold branches whose outcome
   * is already decided (the GROUP SKIP, a value no-op like stage 2): on a
   * box-fold kaleidoscope that takes the cover's GPU time from 111 s to
   * 45-47 s (docs/surface-gpu-kernels.md). Absent or `false`
   * reproduces today's source byte for byte. HOST CONTRACT: a
   * `slabCover: true` pipeline must never be fed a slab for a system
   * `slabExact4` accepts (use the exact `slabExt` kernel there), and a
   * `slabExt: false` pipeline must never be fed `sliceHalfW > 0` — the
   * packer cannot see kernel options, so keeping the two in sync is the
   * caller's obligation. */
  slabCover?: boolean;
  /** The 4D maps-load probe: move the per-map data from the
   * runtime-sized STORAGE buffer to a fixed-size UNIFORM array —
   * `var<uniform> maps: array<GpuMap4, `{@link
   * SURFACE_GPU_UNIFORM_MAP_SLOTS}`>` — leaving every body byte-identical
   * (`maps[j]` is address-space-agnostic in WGSL). The fragment-GLSL 4D
   * tracer this kernel lost to at kaleidoscope order 6 reads its maps
   * from a std140 uniform BLOCK, which Mesa serves from the
   * constant cache / push space; the WGSL storage loads sit in the
   * innermost sector-sweep loop AND inside every `refinedCert` re-sweep,
   * behind Tint's runtime-sized-array robustness clamp — the suspected
   * per-iteration tax this option A/Bs. MEASURED VERDICT (real Iris Xe,
   * 2026-08-11, the extended `--surface-aff4-sweep=1` leg): REFUTED —
   * uniform-vs-storage moved nothing at any kaleidoscope order (fold4
   * 0.99x flat, affine4 0.79-1.02x with the regressions at the extremes),
   * values bit-identical throughout, so ANV already serves the
   * dynamically-uniform-index storage loads well and PRODUCTION NEVER
   * SETS THIS. The order-6 superlinearity the probe chased turned out
   * ALGORITHMIC, not realization-specific — the CPU oracle reproduces the
   * kernel's own curve on the same mixes (x13.5 affine4 / x58.9 fold4 at
   * order 6 vs the 6x naive work ratio;
   * `scripts/aff4-order-cpu.harness.ts`). The option stays as the
   * refutation's executable record, pinned by the sweep leg's
   * uniform-vs-storage agreement gates and the codegen tests' one-line-
   * swap equivalence. Meaningful ONLY under the 4D cores
   * (`"affine4"`/`"fold4"`) — structurally inert everywhere else, exactly
   * like `slabExt`. Absent or `false` reproduces the storage binding byte
   * for byte. HOST CONTRACT: a `mapsUniform: true` pipeline needs its
   * maps buffer created with UNIFORM (not STORAGE) usage and sized to the
   * full 24-slot footprint ({@link SURFACE_GPU_UNIFORM_MAP_SLOTS}'s doc),
   * and a bind-group layout whose binding 1 is
   * `{ buffer: { type: "uniform" } }`. */
  mapsUniform?: boolean;
}

/** Workgroup shared-memory bytes the generated kernel declares — what the
 * bench must cover via `maxComputeWorkgroupStorageSize` when it exceeds
 * the 16 384-byte WebGPU default. Zero for the private variant, and zero
 * for every non-`"fold"` core at any `sharedFrontier`: the affine
 * ladders declare no frontier arrays at all, the two forward loops have
 * no frontier concept to begin with (escape and bulb), and the fold4
 * frontier is private BY CONSTRUCTION (3D measured shared 2-3.3x slower,
 * so the option is inert there). */
export function surfaceGpuWorkgroupBytes(
  opts: Pick<
    SurfaceGpuKernelOptions,
    "width" | "workgroupSize" | "sharedFrontier" | "core" | "chaos"
  >,
): number {
  if (!opts.sharedFrontier || (opts.core ?? "fold") !== "fold") return 0;
  const arrays =
    SURFACE_GPU_FRONTIER_ARRAYS + (opts.chaos?.activeStateCount ? 2 : 0);
  return arrays * opts.width * opts.workgroupSize * 4;
}

/** Camera/raster description for march mode — the bench packs the
 * fold-cost-split harness pose (`poseRays`) into this shape. */
export interface SurfaceGpuPose {
  ro: Vec3;
  right: Vec3;
  up: Vec3;
  fwd: Vec3;
  /** `tan(fovRadians / 2)` for the vertical fov. */
  tanHalf: number;
  /** `rasterWidth / rasterHeight`. */
  aspect: number;
  rasterWidth: number;
  rasterHeight: number;
  /** Cone-eps slope — `2·tan(fov/2) / fullResHeightPx`, decoupled from
   * the bench raster exactly like the harness emulators. */
  pixelEps: number;
}

export interface SurfaceGpuRunParams {
  /** eval: query count. march: entries in the active list this pass. */
  itemCount: number;
  /** march: DE steps one dispatch may advance a ray (bounded work). */
  stepsThisPass?: number;
  /** eval: the oracle's `cutoff` argument (march derives eps per step). */
  cutoff?: number;
  /** Cone-footprint depth cap; 0 (default) = off, matching the
   * GLSL tracer. */
  footprint?: number;
  /** march: whole-ray analytic step budget (SURFACE_FULL_MARCH_STEPS). */
  marchSteps?: number;
  /** Overrides the packed maxDepth (offset 52). Default `de.maxDepth`.
   * The app passes render-tier.ts's previewMaxDepth for preview frames. */
  maxDepth?: number;
  /** Overrides the hit-floor fraction in the offset-80 derivation
   * (`boundingRadius * (run.hitFloor ?? SURFACE_GPU_HIT_FLOOR)`).
   * The app passes the preview tier's coarser floor. */
  hitFloor?: number;
  pose?: SurfaceGpuPose;
  /** Camera-space depth of the Surface focal plane, packed at the frozen
   * offset 92 formerly reserved as padding. The shade kernel compares each
   * covered hit against it along {@link SurfaceGpuPose.fwd}; default 0 keeps
   * the historical packers' optional-run contract for eval/march callers. */
  focusDepth?: number;
  /** Depth-fog density multiplier, packed at the frozen offset
   * 204 (module doc) by every params packer. Default 1 — the fixed fog
   * that preceded the density control — when omitted, matching the GLSL
   * tracers' own uFogDensity default; 0 disables depth fog in the shade
   * entry's fog term. */
  fogDensity?: number;
}
