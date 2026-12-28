import { buildSettings } from "./surface-de-gpu-settings";
import { buildVariants } from "./surface-de-gpu-variants";
import { buildCondensation } from "./surface-de-gpu-condensation";
import { buildShared } from "./surface-de-gpu-shared";
import { buildCore } from "./surface-de-gpu-core";
import { buildLensHit } from "./surface-de-gpu-lens-hit";
import { buildCover } from "./surface-de-gpu-cover";
import { buildHit } from "./surface-de-gpu-hit";
import { buildShading } from "./surface-de-gpu-shading";
import { buildVisibility } from "./surface-de-gpu-visibility";
import { buildTransport } from "./surface-de-gpu-transport";
import { buildOptics } from "./surface-de-gpu-optics";
import { buildMarch } from "./surface-de-gpu-march";
import { buildClassic } from "./surface-de-gpu-classic";
import { buildEntry } from "./surface-de-gpu-entry";
import { buildHeader } from "./surface-de-gpu-header";
import { buildLens } from "./surface-de-gpu-lens";
import { buildTiling } from "./surface-de-gpu-tiling";
import { assembleKernel } from "./surface-de-gpu-assemble";
import type { SurfaceGpuKernelOptions } from "./surface-de-gpu-options";

/**
 * WebGPU (WGSL) fold-DE kernel — the wavefront spike for brief §3.7
 * (`docs/fold-de-performance-brief.md`), gated in by the fold-DE cost
 * instrumentation's measured verdict: the WebGL fold tracer is
 * OCCUPANCY-bound (superlinear settle time in frontier width: w4 400s →
 * w6 1059s, w8+ unbounded on Iris Xe), not ALU-bound (the full
 * branch-and-bound cut bought ~14% at equal width). The suspected
 * mechanism is the `FOLD_W = 12` dynamically indexed per-thread frontier
 * (~672 bytes) spilling to scratch memory.
 *
 * This module carries the WGSL source generator and the buffer-packing
 * layer, following the `flame.ts` ↔ `flame-gpu.ts` oracle discipline one
 * render mode over: the kernel mirrors `surface-de.ts`'s
 * {@link estimateDistance} — the `descendFold` refine=FALSE path, exactly
 * the estimator the fold GLSL marches (surface-de.ts MIRROR NOTE) — term
 * for term, and `src/app/gpu-bench/` pins it against that CPU oracle on
 * real query points before any timing is trusted.
 *
 * The original seven kernel cores (`core`; the fold-lens compute port added the
 * second, the escape port the third and — its 4D cut — the fourth, the
 * 4D fold-branch sweep the fifth, the bulb kernel the sixth, the 4D
 * escape lift the seventh). The sphereInv(4), menger(4) and sphaira(4)
 * pairs bring the total to thirteen. surface-de-gpu-core.ts selects
 * the descent and hit attribution together.
 * Which estimator a system is entitled to is decided exactly as on the
 * CPU — its BASE maps for the two 3D descents AND for the two 4D ones
 * (`deHasFolds` / `deHasFolds4`), the escape gate for the forward fold
 * loop and the bulb gate for the forward triplex-power one,
 * with the 4D gate (`analyzeSurfaceSystem4`) admitting the pair:
 *
 * - `core: "fold"` (the default, and every config that predates the
 *   fold-lens port) emits the width-`width` fold frontier above —
 *   `descendFold` refine=false, the estimator the fold GLSL marches.
 * - `core: "affine"` emits the width-4 REFINED ladder instead: A/B beam
 *   chains plus the rank-3/4 V1/V2 validity slots, with the refined sibling
 *   certificate `refinedCert` on every escaped sibling — `surface-de.ts`'s
 *   `descend` refine=TRUE, i.e. {@link estimateDistanceRefined}, which is
 *   what `surface-material-glsl-affine.ts`'s body (the f32
 *   formulation this port follows line for line) marches. Reusing the fold
 *   frontier for affine maps would NOT be the same estimator (width 12 vs
 *   the ladder's 4, no refinement), so a second body is the only shape that
 *   keeps the term-for-term discipline.
 * - `core: "escape"` is not a descent at all: it emits
 *   `escape-de.ts`'s {@link estimateEscapeDistance} — the FORWARD fold
 *   orbit with the Buddhi/Rrrola scalar derivative, `DE = |v| / dr` —
 *   in the `SURFACE_ESCAPE` GLSL arm's f32 formulation, for exactly the
 *   systems `analyzeEscapeSystem` admits (one or more non-contracting
 *   pure folds; the IFS gate's complement). The orbit CYCLES through
 *   the document's whole formula chain — link `i mod n`,
 *   `+ p` and the bailout test after EACH link, one `GpuMap` per link on
 *   the maps storage binding ({@link packEscapeGpuMaps}), `mapCount` the
 *   link count and `maxDepth` still PASSES (`maxDepth * n` single-link
 *   steps) — with the kaleidoscope a query-space wedge fold off
 *   `symOrder`/`symPlane`. A link may also be a POWER map:
 *   `EscapeLinkKind` 4 is the triplex 8th power (this file's own
 *   `bulbPow8`, shared with the bulb core rather than copied) and 5 the
 *   quaternion square, so the fold pair's `kind != 2` / `kind != 1`
 *   dispatch — exhaustive by NEGATION over {1, 2, 3} alone — sits behind a
 *   `kind < 4u` GUARD in both the value and hit-info bodies; a kind that
 *   reached it unguarded would silently run both folds, which is the same
 *   hazard the bulb core's own bullet cites. The head link still rides the
 *   208..271 VARIANT block of the params uniform ({@link
 *   packEscapeGpuParams}) as frozen layout ballast the bodies no longer
 *   read — with ONE live word in it: `escParams.w` carries
 *   `EscapeDE.logEstimate`, the chain-level choice between `r / dr` and
 *   the Böttcher `0.5·r·ln r / dr` a power link's super-exponential
 *   escape needs. Its hit-info trap gained the matching second
 *   interpolant, picked by the DEGREE of the link that produced the
 *   terminal radius.
 *   `width`/`sharedFrontier`/
 *   `bnbStage2`/`shadeDeWidth` are all inert (no frontier, no branch
 *   fan, no probe — the GLSL arm's shape), and a
 *   fold-final `lens` THROWS (the escape gate refuses final
 *   transforms; nothing pins that shape).
 * - `core: "bulb"` is the escape core's SIBLING, one
 *   formula over: `bulb-de.ts`'s {@link estimateBulbDistance} — the
 *   FORWARD triplex-power orbit `y <- M V(y) + y_0` with the Böttcher
 *   log estimate `0.5·|y|·ln|y| / dr` — for exactly the systems
 *   `analyzeBulbSystem` admits (single pure `bulb` map at weight 1,
 *   flat, non-singular, no final, no kaleidoscope). A SIXTH core rather
 *   than a fourth `foldKind` on the escape one: the escape bodies
 *   dispatch on `kind != 2` / `kind != 1`, so a new kind value would
 *   silently run BOTH folds. Everything structural is the escape core's:
 *   the one forward map rides the 208..271 VARIANT block ({@link
 *   packBulbGpuParams}), the maps storage binding is NOT DECLARED,
 *   `width`/`sharedFrontier`/`bnbStage2`/`shadeDeWidth` are inert,
 *   `maxDepth` is the orbit's iteration budget (`BULB_ITERATIONS` full,
 *   preview-clamped through the same `run.maxDepth` door), and a
 *   fold-final `lens` THROWS (the bulb gate refuses final transforms
 *   too). THREE terms carry more than their weight and every one of
 *   them is invisible to an identity-or-rotation fixture, so the bench
 *   pins them with a uniformly SCALED system: `dr` seeds at
 *   `sigma_max(M)` (not 1 — `dy_0/dp` IS `M`), the recurrence's
 *   trailing `+ sigma_max(M)` is `escape-de.ts`'s `+ 1` carried through
 *   `M` (and FLOORS `dr`, which matters here because `8|y|⁷` shrinks
 *   wherever `|y| < 1`), and the estimate reads `|y|` — the PRE-power
 *   vector — never `|v|`. Its hit-info trap is the continuous escape
 *   count in the power-map form (the classic
 *   `log(log r / log R) / log n`, not the fold arm's constant-factor
 *   `log(r/R)/log(growth)`).
 * - `core: "affine4"` (that 4D cut) is the affine ladder ONE
 *   DIMENSION UP: `surface-de-4d.ts`'s `estimateDistance4Refined` — the
 *   width-4 refined beam with the rank-3/4 validity slots over 4×4+t
 *   inverse maps — for the systems `analyzeSurfaceSystem4` admits, i.e.
 *   the estimator `surface-material-4d-glsl-descent.ts` marches. The public
 *   signature stays `surfaceDE(pIn: vec3f, …)`: the VIEW LIFT lives in
 *   the body's own prologue (`q = rotorInv · vec4f(pIn, w0)`, the GLSL
 *   tracer's uInvRotor line), the slice-thickness slab rides a per-chain
 *   half-extent vec4f seeded from rotorInv's w column × sliceHalfW, and
 *   the kaleidoscope sweeps ONE backward-step 4×4 instead of
 *   the 3D (cos, sin) pair. Pack with {@link packSurface4GpuParams}
 *   (the 208.. tail IS this core's variant block — rotor, sector step,
 *   4D final lens, w0/sliceHalfW — and `visibleRadius` packs the
 *   SLICE-ADJUSTED sliceVisR so the shared march entry's sphere gate is
 *   the 4D GLSL's, textually unchanged) and {@link packSurfaceGpuMaps4}
 *   (binding 1 is `array<GpuMap4>` here). Same inert options as
 *   "affine" (the ladder is fixed at the oracle's `beamWidth` 4; no
 *   frontier, no probe), `footprint` THROWS at pack (the 4D oracle has
 *   no cone-footprint cap; hosts pass 0), and a fold-final `lens`
 *   wraps it in `descendLens4`'s branch sweep at refine=TRUE (the 4D
 *   lens arm: this core IS the refined estimator, so its root descents
 *   take the inner cutoff — THE FOLD-LENS WRAPPER below).
 * - `core: "fold4"` (the 4D fold-branch sweep) is the FOLD frontier one
 *   dimension up — `surface-de-4d.ts`'s `descendFold4` refine=FALSE,
 *   behind the identical view lift — for the 4D systems whose BASE maps
 *   fold (`deHasFolds4`, the CPU's own routing key). refine=false is
 *   3D's fold-core precedent, not a shortcut: the fold GLSL marches the
 *   plain estimator, and phase 1 measured refinement a value no-op on
 *   pure-fold systems. FOUR DELTAS from the 3D fold core, all the
 *   oracle's: the branch fans are 81 boxfold / 3 spherefold / 243
 *   mandelbox (`b = selX + 3·selY + 9·selZ + 27·selW`, mandelbox
 *   `b = boxIndex + 81·sphereIndex`, so the sphere branch turns over
 *   every 81st index and the mid-branch shell guard skips `b += 80`);
 *   every radius is `segmentRadius4` (the slice-thickness slab, per-axis
 *   region-distance relaxation included); the kaleidoscope sweeps ONE
 *   backward-step 4x4; and there is NO bound centre and NO cone-
 *   footprint depth cap (the loop runs plain `params.maxDepth`). Pack
 *   exactly like "affine4". `width` and `shadeDeWidth` are LIVE (the
 *   frontier and its width-1 shading probe); `sharedFrontier` and
 *   `bnbStage2` are inert by 3D's measured verdicts — shared frontier
 *   2-3.3x slower, stage-2 skips 1.4-1.6x slower — so this core emits the
 *   private frontier and the stage-1 floor prune ALONE. The skips are value
 *   no-ops, so agreement against the oracle is untouched by their
 *   absence. `lens` wraps it in the SAME `descendLens4` sweep at
 *   refine=FALSE: the wrapper hands this core cutoff
 *   0, exactly the CPU's `refine ? innerCutoff : 0`.
 * - `core: "escape4"` is the FORWARD escape-time orbit one
 *   dimension up — `escape-de-4d.ts`'s `estimateEscapeDistance4`, for
 *   exactly the systems `analyzeEscapeSystem4` admits (a non-flat chain
 *   of folds and quaternion squares that does not all contract; the 4D
 *   IFS gate's complement). It is BOTH a 4D core and a FORWARD one, and
 *   that combination is the whole of its novelty: it takes the 4D tail's
 *   rotor prologue (`rotorInv · vec4f(p, w0)`) and the `GpuMap4` maps
 *   layout from the descent cores, and its orbit, its params-block
 *   scalars and its colors-only hit-info from the 3D escape core. Three
 *   things fall away with the dimension: no `bulbPow8` (a triplex power
 *   has no fourth component, so `analyzeEscapeSystem4` refuses a `bulb`
 *   link and the `kind` dispatch is folds + the FULL quaternion square),
 *   no slab (a forward orbit cannot thread a segment — `sliceHalfW`
 *   packs 0), and no lens (an escape chain has no final transform, which
 *   is what lets its params block reuse lens4's region). The
 *   kaleidoscope is the query-space wedge fold, generalised to all six
 *   planes — the one place this core reads a `symPlane` the 3D one
 *   cannot. `width`/`sharedFrontier`/`bnbStage2`/`shadeDeWidth` are
 *   inert, `lens` and `balloon` throw, and `groundPlane` composes.
 * - `core: "menger"` / `core: "menger4"` are the twisted mod-Menger
 *   CARVE cores — `menger-de.ts`/`menger-de-4d.ts`'s single-chain carve
 *   estimator, for the sessions the `mengerTwist` block routes (the
 *   block REPLACES the transform system as the subject). Neither a
 *   descent nor a forward orbit: the carve chain is bounded work by
 *   construction (`maxDepth` LEVELS of sawtooth + carve, each an
 *   isometry away from exactness — the module doc of the oracles carries
 *   the lower-bound argument and the measured step scale 1.0), so there
 *   is no frontier, no orbit bailout, and no chaotic-orbit classifier on
 *   the bench legs. Bindingless like "bulb"; the whole construction
 *   rides the params VARIANT block — 3D: the twist's rows in the escape
 *   head-link interleave (208..255) + the (levels, twistFlag, 0, 0) word
 *   at 256; 4D: the lens4 region (the construction word at 464, the
 *   SO(4) rows + offset at 480..559). The twist flag reads 0 exactly
 *   when the resolved twist is trivial (the classic sponge) — the
 *   flag-lane lesson's own rule — and the body's skip branch is
 *   value-exact against the oracle's unconditional application (the
 *   identity mat-vec is exact). The 4D core sits behind the shared view
 *   lift (`liftMenger4`), packs `sliceHalfW` 0 with a nonzero THROW (the
 *   carve has no segment cover), and `menger` 3D composes the ground
 *   plane; `lens`, `balloon`, tiling, a shape trap and the
 *   transform-system features THROW, each with its reason. The hit-info
 *   trap is the WINNING level's fraction, normalized by the FULL level
 *   count in the variant word — the preview-clamped `maxDepth` is the
 *   loop budget, a different number under the preview tier, which is why
 *   that word exists.
 * - `core: "sphaira"` / `core: "sphaira4"` are the SPHAIRAHEDRON cores —
 *   `sphairahedron-de.ts`/`-4d.ts`'s IIS fold + accumulated-Jacobian
 *   estimate, for the sessions the `sphairahedron` block routes (the
 *   third subject-replacing block, after the sphere inversion and the
 *   Menger carve). The fold is a PASS-RESTART face scan — per pass, scan
 *   the faces in the construction's order (scan order is PART of the
 *   algorithm once faces intersect); a face sphere holding the point on
 *   its removed side inverts it (λ ×= R²/|p−c|²), a violated wall
 *   reflects it; passes repeat until a clean one or the cap
 *   ({@link SPHAIRAHEDRON_FOLD_CAP}, baked — a numerical guard, never an
 *   object parameter, so it is NOT preview-clamped: clamping passes
 *   would make far queries decision-unreliable). Bounded work by the
 *   cap, so there is no frontier, no orbit bailout and no chaotic-orbit
 *   classifier — the legs gate fail=0 like the carve's. NOT bindingless:
 *   the face system is a VARIABLE construction (≤ 6 faces, ≤ 8 tile
 *   terms), so it rides binding 1 re-typed `sphTable: array<vec4f>` —
 *   one vec4 pair per face/term (coords in A, `[r_or_h, kind, sense]` in
 *   B; dim-generic, 3D zero-pads the coordinate's w), the tile pieces as
 *   `[start, length, 0, 0]` vec4s at the tail — while the params VARIANT
 *   block carries only the counts vec4u (208 in 3D / 464 in 4D, padded
 *   under the shared plane/balloon block's frozen offset, the
 *   sphereInv/escape4 shape). `maxDepth` is inert (packed, never read —
 *   the loop budget is the baked cap), `footprint` throws (bounded
 *   work), the transform-system features, tiling, a shape trap and the
 *   balloon THROW (the union bound composes a heuristic — the forward
 *   families' reason), `groundPlane` composes, and `sliceHalfW` packs 0
 *   with a nonzero THROW at pack (a segment through an inversion bends —
 *   no certificate, the escape4/menger4 reason). The estimate applies
 *   the fudge itself ({@link SPHAIRAHEDRON_FUDGE}, measured — the march
 *   step scale packs 1, the fudge IS the damping) and takes NO cutoff:
 *   λ is not monotone, so there is no transportable running minimum —
 *   cutoff is accepted for signature parity and ignored, every return
 *   the cutoff-0 result. The hit-info's `firstChoice` is the fold's
 *   LAST-MOVE FACE (the per-face color source; one shade slot per face,
 *   clamped to slot 0 when the fold never moved) and `trap` the move
 *   count over {@link SPHAIRAHEDRON_TRAP_NORM} — the study's depth-color
 *   arm on the app ramp. The 4D core sits behind the shared view lift
 *   (`liftSphaira4`); no fragment mirror exists for it (the escape4
 *   verdict, three families running).
 *
 * All bodies share the public signature — `surfaceDE(pIn, cutoff,
 * li)` — so the mode entry points below are textually identical
 * whichever core is picked. The two 3D DESCENT cores additionally share the
 * descent PROLOGUE text (lens, sphere bound, bail threshold, the
 * cone-footprint depth cap) for the same reason `renameToProbe` exists: one
 * text cannot drift from itself; the two 4D cores share the same prologue
 * SHAPE (view lift, slab seed, 4D lens, sphere bound, bail threshold)
 * written per body, since only one of them carries a frontier to seed.
 * (The two FORWARD cores deliberately have NO prologue — those are
 * inverse-descent concepts, and their GLSL arms
 * replace the descent bodies wholesale.) `core: "affine"` IGNORES `width` (the
 * ladder is fixed at the oracle's production `beamWidth` 4),
 * `sharedFrontier` and `bnbStage2` (the unrolled ladder has no frontier
 * arrays and no fold branches to bound), and it declares no workgroup
 * storage ({@link surfaceGpuWorkgroupBytes} returns 0). The fold-lens
 * port's stage A shipped it eval/march-only with a shade throw; its stage C
 * replaced the throw with the affine hit-info descent below, so every mode
 * serves every core today.
 *
 * Lens-only kind 4 adds qualified swirl to this same wrapper in both
 * dimensions: one exact inverse, then one untouched core evaluation scaled
 * by the certified global inverse-Lipschitz bound for acceptance. Balloon
 * marches carry a separate certified echo stride, combining the local swirl
 * certificate and inversion of the core's empty ball; the primary fractal
 * retains its established stride. The existing lens tag at
 * 256/544 stores 4; the unused fold lengths at 272/560 store its pre-swirl
 * radius in x, the CPU-certified global denominator G in y, zero in z,
 * and the post sigma in w. No offset moves. Primary hit acceptance divides
 * its whole epsilon by the same G; dither, shading and material pixel
 * footprints remain unchanged. Inverse arithmetic shares
 * swirl-lens-shader.ts with GLSL; the global bound is built only on the CPU.
 * recursive swirl maps and nonzero 4D swirl slabs remain refused.
 *
 * THE FOLD-LENS WRAPPER (`lens`, that port's stage B) lifts `descendLens` —
 * the CPU route for `foldFinal` systems — over EITHER core. The chosen
 * descent body is emitted with its declaration token-renamed `fn
 * surfaceDE(` → `fn surfaceDECore(` — {@link renameToProbe}'s
 * mechanism playing `surface-material-glsl-lens.ts`'s `#define surfaceDE
 * surfaceDECore` move; neither body calls itself, so the declaration
 * site is the whole rename — and a new `surfaceDE` wrapper emitted
 * after it owns the public signature, so the mode entries' call sites
 * stay textually untouched. The wrapper enumerates the lens fold's
 * inverse branches (27 boxfold / 3 spherefold / 81 mandelbox — kind and
 * count are RUNTIME uniform reads, like the fold body's per-map kind
 * switch: one pipeline per session, the GLSL variant's shape) and seeds
 * one core descent per surviving branch; the region-floor prune, sphere-
 * certificate prune, visible-sphere pin, spherefold shell guard (with
 * the mandelbox `b += 26` box-expansion skip) and the
 * `min(best, cutoff) / factor` inner-cutoff contract are the oracle's,
 * value-exact, term for term — `SURFACE_FOLD_LENS`'s GLSL sweep is the
 * f32 formulation reference. The cores run their no-lens path verbatim:
 * `de.final` is null whenever `de.foldFinal` is set, so the packer's
 * identity-final fallback and `finalSigmaMin` 1 hold automatically, and
 * the REAL lens rides the appended params block below. Which core a
 * lens system wraps follows its BASE maps (`deHasFolds`), exactly the
 * CPU's inner routing — lens-over-affine mirrors
 * {@link estimateDistanceRefined} and lens-over-fold mirrors
 * {@link estimateDistance}, each still "the estimator the GLSL marches"
 * for its class. `lens: false` (and absent) generates byte-identical
 * source to the pre-lens generator for every config.
 *
 * THE 4D ARM lifts the same wrapper to `core:
 * "affine4"`/`"fold4"` as `descendLens4` (surface-de-4d.ts), with three
 * deltas the 3D text has no room for:
 *
 * - THE WRAPPER OWNS THE VIEW LIFT. 3D's cores take world points and
 *   keep their signatures untouched under the lens; the 4D cores derive
 *   their 4D query in their own PROLOGUE, so the sweep would redo the
 *   rotor apply per branch and — worse — could not hand a branch its
 *   transported preimage at all. Under the lens the prologue's lift and
 *   slab seed hoist into the wrapper, once, and the core's signature
 *   becomes `surfaceDECore(qIn: vec4f[, qExt: vec4f], cutoff, li)` (the
 *   hit-info and probe twins likewise). Everything after that line is
 *   the no-lens body's own text: the cores keep their `finalApply4`
 *   lines, which the packer's IDENTITY final rows make a bit-exact
 *   no-op ({@link packSurface4GpuParams}, `final` null whenever
 *   `foldFinal` is set — 3D's invariant one dimension up).
 * - THE REFINE SEAM. `descendLens4` routes its root descents
 *   `hasFolds ? descendFold4(…, refine ? innerCutoff : 0) : refine ?
 *   descend4Refined(…, innerCutoff) : descend4(…)`, and each kernel core
 *   mirrors ONE arm: "affine4" is the REFINED estimator, so it takes the
 *   march-epsilon inner cutoff `min(best, cutoff) / factor`; "fold4" is the
 *   PLAIN frontier, so it takes 0. Swapping them would silently mirror an
 *   estimator no oracle pins.
 * - THE 4D QUANTITIES. 81/3/243 branch fans with the four-digit box code
 *   (mandelbox sphere branch every 81st index, shell guard skipping
 *   `b += 80u`), `segmentRadius4` in place of every `length` so a
 *   slice-thickness slab rides through the lens (boxfold lenses only —
 *   `slabExact4`, which the packer now enforces), and an ORIGIN-anchored
 *   visible ball at the FULL 4D radius `params.visRadius4`, NOT the
 *   frozen `visibleRadius` slot this core fills with the slice-adjusted
 *   march gate. The lens itself rides the params block APPENDED past the
 *   4D tail ({@link SURFACE_GPU_PARAMS4_LENS_BYTES}), declared in the
 *   `Params` struct only under the lens, so every no-lens 4D kernel's
 *   text stays byte-identical.
 *
 * THE BALLOON WRAPPER (`balloon`) composes `balloon-de.ts`'s
 * `estimateBalloonDistance` — the inverted-union scene
 * `min(DE(p), (|p−c|/rho)·DE(I(p)))`, the SURFACE_BALLOON GLSL arm's
 * WGSL twin — over the compiled variant's PUBLIC names: the lens
 * mechanism one level further out. After the (optional) lens composition
 * produces the block owning `surfaceDE`/`surfaceDEProbe`/
 * `surfaceDEHitInfo`, those publics rename `…Fractal` and an appended
 * wrapper owns the public names, so the mode entries' call sites stay
 * textually untouched and ANY 3D descent variant (fold/affine, lens or not)
 * composes. The shell term's inner cutoff scales by the inverse of its
 * value factor (`cutoff / scale`), preserving the march-epsilon cutoff
 * contract verbatim (the oracle's module doc carries the argument). Tap
 * routing is the GLSL arm's: march/normal/AO ride the union, the SHADOW tap
 * calls `…Fractal` directly (the balloon receives shadows, never casts
 * them), and the hit-info wrapper argmin-routes to the winning term's
 * own query point (ties → fractal), reporting it as `colorPos` for the
 * height/radius color sources. Balloon mode also swaps the march
 * entry's visible-sphere gate for the oracle's far cap and the shade
 * entry's defensive no-intersection miss for a clamped fog origin
 * (march-entry semantics decided on the oracle). Balloon
 * params ride the appended {@link SURFACE_GPU_PARAMS_BALLOON_BYTES}
 * block — {@link packSurfaceGpuParams}'s third argument. The two FORWARD
 * cores THROW (a forward-orbit solid's interior reaches the ball center,
 * so its echo swallows the camera — the measured verdict for the escape
 * folds, re-measured on the Mandelbulb rather than inherited; those
 * sessions render plain, `core: "escape4"` included), and balloon +
 * nonzero footprint throws at pack. Absent or false generates
 * byte-identical source to the pre-balloon generator for every config.
 *
 * THE 4D DESCENT CORES COMPOSE WITH IT, and the wrapper
 * text is unchanged to do so — which is the semantic decision, not an
 * implementation convenience. Every core shares the public
 * `surfaceDE(pIn, cutoff, li)` signature over a MARCHED 3D point, and a
 * 4D core's body lifts that point to `(p, w0)` and applies the rotor in
 * its own prologue. So wrapping it inverts in the sliced 3D space and the
 * echo is the inversion of exactly what is drawn — SLICE-THEN-INVERT,
 * following the explorer echo's precedent, rather than the slice of a 4D
 * inversion (the two agree wherever the ball's centre lies on the slice,
 * which for this origin-anchored ball is `w0 = 0`). Its params ride the
 * appended {@link SURFACE_GPU_PARAMS4_BALLOON_BYTES} block.
 *
 * TWO FRONTIER VARIANTS, selected at source-generation time so the bench
 * can A/B them with everything else held equal:
 *
 * - `sharedFrontier: false` — the frontier lives in function-scope
 *   (private) arrays, the direct WGSL analog of the GLSL variant whose
 *   occupancy collapse the fold-DE cost instrumentation measured. This
 *   is the CONTROL.
 * - `sharedFrontier: true` — the frontier lives in workgroup shared
 *   memory, banked per thread (no cross-thread sharing, no barriers),
 *   TRANSPOSED so slot `s` of thread `li` sits at `s*WG + li`:
 *   consecutive threads touch consecutive words, which keeps shared-local
 *   accesses conflict-friendly. This is brief §3.7's direct fix for
 *   factor C. Budget: 14 arrays × width × workgroupSize × 4 bytes
 *   ({@link surfaceGpuWorkgroupBytes}) — at width 12 × WG 32 that is
 *   21 504 bytes, above WebGPU's 16 384-byte default limit, so the bench
 *   must request `maxComputeWorkgroupStorageSize` at device acquisition
 *   (nothing else in this repo does; the flame backend's requiredLimits
 *   comment applies).
 *
 * STAGE-2 BRANCH-AND-BOUND (`bnbStage2`): the fold descent's stage-2
 * skips are deliberately CPU-only in the GLSL (every encoding tried
 * pushed the Mesa/Iris link over the watchdog cliff). WGSL has no such
 * link cliff, so here they are a generation flag: `false` reproduces the
 * shipped GLSL body exactly; `true` adds the skips, which are VALUE
 * no-ops (bit-identical on the CPU gauntlet), so both variants pin
 * against the same oracle. The A/B answers the GLSL attempt's open
 * question on a compiler stack that can actually run it.
 *
 * MARCH MODE mirrors `scripts/erosion-repro.harness.ts`'s `march()` (the
 * canonical GLSL-march emulator), gridless: sphere gate at
 * `1.02 × visibleBoundingRadius` (origin-centered, like the GLSL), cone
 * eps `max(pixelEps·t, boundingRadius·SURFACE_GPU_HIT_FLOOR)`, hit on
 * `d < eps`, `t += d·stepScale`, full-tier budget. Ray state persists in
 * a storage buffer across bounded dispatches (`stepsThisPass` per pass),
 * and the host compacts the active list between passes — brief §3.7's
 * "compaction every N steps", which is also what keeps every submission
 * bounded (the kernel-confirmed i915 preemption-timeout lesson).
 *
 * MARCH RAY DERIVATION (`rays`, march mode only): `"pose"` (default)
 * keeps the bench baseline — NDC pixel centers against the pose basis,
 * byte-identical output to the pre-shade-split generator. `"unproject"`
 * derives rays the GLSL tracer's way — near/far clip points through
 * `shade.invProjView` (ShadeParams binds at 4 in this variant), with
 * `params.ro` doubling as uCamPos and the pose basis fields
 * (right/up/fwd/tanHalf/aspect) IGNORED — plus the tracer's march-start
 * hash dither (flags bit0; off for agreement runs). That is the app
 * path, where inset/centered-projection parity matters. Either way the
 * march writes RAY STATES ONLY, never pixels.
 *
 * MARCH STATUS SIDE-CHANNEL (`statusOut`): the host compacts the
 * active list from ONE field of the ray state — the status — so reading
 * the whole `states` buffer back to get it costs 16 B per FRAME ray a
 * sweep where 4 B per ACTIVE ray would do. With the flag set the march
 * additionally writes each dispatched ray's post-pass status as a `u32`
 * at its own SLOT in the active list (binding 5) — the array the host is
 * rebuilding — from every exit, the two sphere-gate early-outs and the
 * defensive non-ACTIVE guard included. A pure side channel: nothing
 * reads it back on the device, so the ray states, the pixels and every
 * measured quantity are what they were, which is what lets the bench
 * baselines stay byte-identical with the flag off.
 *
 * SHADE MODE (`shadeRays`) is the split's other half: one
 * dispatch over a host-compacted list of TERMINAL rays (status HIT /
 * MISS / EXHAUSTED; `itemCount` is the BATCH length, not the frame's ray
 * count). Misses and exhausted rays write the background gradient; hits
 * recompute the unproject + sphere gate for the fog origin and run the
 * full `surface-material-glsl-shading.ts` shade — greedy width-1 hit-info
 * descent (the fold shading overload's colors), tetrahedron normal,
 * soft shadow, AO, linear-space lighting, depth fog — term for term.
 * Shading is the EXPENSIVE half (hit-info descent + 4 normal + up-to-32
 * shadow + 5 AO `surfaceDE` calls, all at on-surface positions): the
 * earlier march+shade megakernel rode it on whichever march pass a ray
 * terminated in, so a mass-hit pass became one unbounded submission —
 * measured 1.1-5.3 s per pass and LOST THE DEVICE at full depth/budgets
 * (the i915 ~7.5 s watchdog, the preemption hang's failure class).
 * Separate entry points let the HOST size shade batches, so every
 * shading submission is bounded — that lesson applied to shading, not
 * just marching.
 *
 * SHADE PROBE WIDTH (`shadeDeWidth`): those on-surface probe evals
 * dominate END-TO-END fold frame cost (the compute path's landing
 * verdict), yet normal/shadow/AO are QUALITATIVE effects — they light a
 * hit the full-width march already certified, never decide geometry. In
 * shade mode, `shadeDeWidth` (when set and ≠ `width`) emits a second
 * descent `surfaceDEProbe` at that frontier width — the identical body
 * derived from the same template by token rename, so the two descents
 * cannot drift; width 1 is the old greedy descent, `surface-de.ts`'s
 * kept-for-tests vocabulary, too short on sparse fold systems, which ship
 * width 4 (`surfaceShadeDeWidth`) — and the probe taps call it while the
 * hit-info descent (already greedy width-1) and every other mode stay
 * untouched. The probe frontier is ALWAYS function-scope private arrays
 * regardless of `sharedFrontier`: narrow arrays are registers, which is
 * the point, and workgroup budgets stay a main-descent-only concern
 * ({@link surfaceGpuWorkgroupBytes} is unchanged). Absent or equal to
 * `width`, the generated source is byte-identical to the pre-probe-split
 * generator. Quality/timing A/B lives in `src/app/gpu-bench/`'s shade
 * A/B leg, images + march/shade split, since no CPU shading oracle
 * exists to pin against.
 *
 * Scope: BASE fold/affine maps + kaleidoscope sector sweep + affine
 * final lens; and the FOLD final lens — `lens: true` wraps any DESCENT core
 * in `descendLens`'s branch sweep (both 3D cores; both 4D cores as
 * `descendLens4` — THE FOLD-LENS WRAPPER above), with the lens fields
 * appended to the params uniform. A fold final's own post-affine is
 * compile-gated by `lensPost`: its inverse is appended after every older
 * optional tail, then applied before the lens sweep (and only its inverse
 * linear part is applied to a 4D slab half-extent). Footprint under a lens stays out ({@link
 * packSurfaceGpuParams} throws for 3D; the 4D packer refuses ANY
 * footprint already — the app path always passes 0). Stage C
 * finished the shade half: a per-core hit-info descent (the affine one
 * ports its GLSL twin's TRAJECTORY, colors only — the value side never
 * steers the ladder), and under the lens the hit-info renames to
 * `surfaceDEHitInfoCore` behind an argmin-sweep wrapper while the probe
 * (fold core only — the affine core ignores `shadeDeWidth`, like its
 * GLSL arm) gets the same sweep text renamed onto `surfaceDEProbeCore`.
 * Modes "eval" and "march" (rays "pose") are the original spike's
 * bench baselines (`src/app/gpu-bench/` pins them) and their generated
 * source is unchanged by the shade split; march rays "unproject" plus
 * mode "shade" are the GLSL tracer's mirror halves for the app
 * integration program.
 *
 * The byte layout and binding contract lives with the constants in
 * surface-de-gpu-layout.ts. See docs/modules/fractal-surface-gpu.md
 * for the file index and the frozen tail offsets.
 */

export {
  SURFACE_GPU_HIT_FLOOR,
  SURFACE_GPU_PARAMS_BYTES,
  SURFACE_GPU_LENS_POST_BYTES,
  SURFACE_GPU_PARAMS_BALLOON_BYTES,
  SURFACE_GPU_PARAMS_PLANE_BYTES,
  SURFACE_GPU_PARAMS_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS_BALLOON_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS_PLANE_CONDENSATION_BYTES,
  SURFACE_GPU_SCHEDULE_MAX_DEPTH,
  SURFACE_GPU_PARAMS_SCHEDULE_BYTES,
  SURFACE_GPU_PARAMS_BALLOON_SCHEDULE_BYTES,
  SURFACE_GPU_PARAMS_PLANE_SCHEDULE_BYTES,
  SURFACE_GPU_PARAMS_SCHEDULE_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS_BALLOON_SCHEDULE_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS_PLANE_SCHEDULE_CONDENSATION_BYTES,
  SURFACE_GPU_CHAOS_BYTES,
  SURFACE_GPU_PARAMS_CHAOS_BYTES,
  SURFACE_GPU_PARAMS_SCHEDULE_CONDENSATION_CHAOS_BYTES,
  SURFACE_GPU_PARAMS4_BYTES,
  SURFACE_GPU_PARAMS4_LENS_BYTES,
  SURFACE_GPU_LENS4_POST_BYTES,
  SURFACE_GPU_PARAMS4_ESCAPE_BYTES,
  SURFACE_GPU_PARAMS_SPHERE_INV_BYTES,
  SURFACE_GPU_PARAMS4_SPHERE_INV_BYTES,
  SURFACE_GPU_PARAMS_SPHAIRA_BYTES,
  SURFACE_GPU_PARAMS4_SPHAIRA_BYTES,
  SURFACE_GPU_PARAMS4_BALLOON_BYTES,
  SURFACE_GPU_PARAMS4_PLANE_BYTES,
  SURFACE_GPU_PARAMS4_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS4_BALLOON_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS4_PLANE_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS4_SCHEDULE_BYTES,
  SURFACE_GPU_PARAMS4_BALLOON_SCHEDULE_BYTES,
  SURFACE_GPU_PARAMS4_PLANE_SCHEDULE_BYTES,
  SURFACE_GPU_PARAMS4_SCHEDULE_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS4_BALLOON_SCHEDULE_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS4_PLANE_SCHEDULE_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS4_CHAOS_BYTES,
  SURFACE_GPU_PARAMS4_SCHEDULE_CONDENSATION_CHAOS_BYTES,
  SURFACE_GPU_PARAMS_TRAP_BYTES,
  SURFACE_GPU_PARAMS4_TRAP_BYTES,
  SURFACE_GPU_TILING_BYTES,
  SURFACE_GPU_PARAMS_TILING_BYTES,
  SURFACE_GPU_PARAMS4_TILING_BYTES,
  SURFACE_GPU_PARAMS4_ESCAPE_TILING_BYTES,
  SURFACE_GPU_MAP_VEC4,
  SURFACE_GPU_MAP_POST_VEC4,
  SURFACE_GPU_MAP_STATE_VEC4,
  SURFACE_GPU_MAP_STRIDE_BYTES,
  SURFACE_GPU_MAP_STATE_STRIDE_VEC4,
  SURFACE_GPU_MAP4_VEC4,
  SURFACE_GPU_MAP4_POST_VEC4,
  SURFACE_GPU_MAP4_STATE_VEC4,
  SURFACE_GPU_MAP4_STATE_STRIDE_VEC4,
  SURFACE_GPU_BLOCKS_BINDING,
  SURFACE_GPU_SHADE_BYTES,
  SURFACE_GPU_UNIFORM_MAP_SLOTS,
  SURFACE_COMPUTE_MAX_MAPS,
  SURFACE_GPU_SHADE_PATTERN_BYTES,
  SURFACE_GPU_SHADE_LIGHTING_BYTES,
  SURFACE_GPU_SHADE_OPTICS_BYTES,
  SURFACE_GPU_SHADE_FLOOR_TAIL_BYTES,
  SURFACE_GPU_TRANSPORT_MAX_PROCESSED_PATHS,
  SURFACE_GPU_TRANSPORT_MAX_INTERFACES,
  SURFACE_GPU_TRANSPORT_SHADOW_STEPS,
  SURFACE_GPU_TRANSPORT_PENDING,
  SURFACE_GPU_TRANSPORT_COMPLETE,
  SURFACE_GPU_TRANSPORT_RESIDUAL,
  SURFACE_GPU_TRANSPORT_UNRESOLVED,
  SURFACE_GPU_TRANSPORT_INVALID,
  SURFACE_GPU_TRANSPORT_SKIPPED,
  SURFACE_GPU_TRANSPORT_MEMBERSHIP_BISECT_STEPS,
  SURFACE_GPU_TRANSPORT_FAILURE_NONE,
  SURFACE_GPU_TRANSPORT_FAILURE_PROCESSED,
  SURFACE_GPU_TRANSPORT_FAILURE_INTERFACES,
  SURFACE_GPU_TRANSPORT_FAILURE_STACK,
  SURFACE_GPU_TRANSPORT_FAILURE_TRAVERSAL,
  SURFACE_GPU_TRANSPORT_FAILURE_INSIDE_MISS,
  SURFACE_GPU_TRANSPORT_CHAIN_CAP,
  SURFACE_GPU_TRANSPORT_CHAIN_RECORD_VECS,
  SURFACE_GPU_TRANSPORT_REASON_NONE,
  SURFACE_GPU_TRANSPORT_REASON_VISIT_CAP,
  SURFACE_GPU_TRANSPORT_REASON_INVALID_INPUT,
  SURFACE_GPU_TRANSPORT_REASON_STATE_MISMATCH,
  SURFACE_GPU_RAY_ACTIVE,
  SURFACE_GPU_RAY_HIT,
  SURFACE_GPU_RAY_MISS,
  SURFACE_GPU_RAY_EXHAUSTED,
  SURFACE_GPU_RAY_PLANE,
  SURFACE_GPU_FRONTIER_ARRAYS,
} from "./surface-de-gpu-layout";
export {} from "./surface-de-gpu-wire";
export {
  type SurfaceGpuKernelOptions,
  surfaceGpuWorkgroupBytes,
  type SurfaceGpuPose,
  type SurfaceGpuRunParams,
} from "./surface-de-gpu-options";
export {
  packSurfaceGpuParams,
  type SurfaceGpuGroundPlane,
  packEscapeGpuParams,
  packEscapeGpuMaps,
  packBulbGpuParams,
} from "./surface-de-gpu-pack";
export {
  packMengerGpuParams,
  packMenger4GpuParams,
  packSphairaGpuParams,
  packSphaira4GpuParams,
  packSphairaGpuTables,
} from "./surface-de-gpu-pack-subjects";
export {
  type SurfaceGpu4View,
  packSurface4GpuParams,
  packEscape4GpuParams,
  packEscape4GpuMaps,
  packSphereInversionGpuParams,
  packSphereInversion4GpuParams,
} from "./surface-de-gpu-pack4";
export {
  type SurfaceGpuMapPackOptions,
  packSurfaceGpuMaps,
  writeSurfaceGpuRootHidden,
  packSurfaceGpuMaps4,
} from "./surface-de-gpu-maps";
export {
  type SurfaceGpuShadeParams,
  packSurfaceGpuShade,
  packSurfaceGpuShadeMaps,
  packSurfaceGpuOpticsMaps,
} from "./surface-de-gpu-shade";
export {
  surfaceMeshSdfWgslSource,
  SURFACE_GPU_SEED_WORKGROUP_SIZE,
  SURFACE_GPU_SEED_PARAMS_BYTES,
  packSurfaceGpuSeed,
  SLAB_FLOOR_COVER_PIECES,
  surfaceComputeSeedWgsl,
} from "./surface-de-gpu-helpers";

export function surfaceDeKernelWgsl(opts: SurfaceGpuKernelOptions): string {
  const settings = buildSettings(opts);
  const variants = buildVariants({ settings });
  const condensation = buildCondensation({ settings, variants });
  const shared = buildShared({ settings, variants });
  const core = buildCore({ settings, condensation, variants, shared });
  const lensHit = buildLensHit({ settings, variants });
  const cover = buildCover({ settings, variants });
  const hit = buildHit({ settings, variants, core, lensHit, cover });
  const shading = buildShading({ settings, variants });
  const visibility = buildVisibility({ settings });
  const transport = buildTransport({ settings, variants, visibility });
  const optics = buildOptics({ settings, cover, shading, transport });
  const march = buildMarch({ settings, variants, hit, shading });
  const classic = buildClassic({
    settings,
    variants,
    cover,
    shading,
    visibility,
    march,
  });
  const entry = buildEntry({ settings, variants, cover, classic });
  const header = buildHeader({ settings, variants });
  const lens = buildLens({ settings, variants, core, cover });
  const tiling = buildTiling({ settings, variants, cover, hit, lens });
  return assembleKernel({
    settings,
    variants,
    condensation,
    shared,
    shading,
    optics,
    march,
    entry,
    header,
    lens,
    tiling,
  });
}
