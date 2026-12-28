/**
 * The 4D variant assembler: the 4D source (with the swirl lens transform
 * where asked for) through the 3D assembler, so one definition of what an
 * arm means serves both dimensions.
 */
import type { ResolvedTiling } from "../fractal/tiling";
import { SURFACE4_FRAGMENT } from "./surface-material-4d-fragment";
import type { ShapeSpec } from "../fractal/shapes";
import {
  surfaceFragmentFor,
  surfaceFragmentResolvedFor,
} from "./surface-material-assembler";
import { withSwirlLens4 } from "./surface-material-4d-glsl-lens";

/**
 * Compose the fragment source for a variant selection: `balloon` and
 * `plane`, the two scene arms above, resolved JS-side so the driver only
 * ever parses the arms a session actually uses.
 *
 * REUSED, NOT RE-DERIVED. {@link surfaceFragmentFor} already IS this
 * resolver: it takes the source as a parameter, it owns the `#if` nesting
 * bookkeeping, it owns the plane-over-balloon REFUSAL (no horizon inside
 * the shell — a `RangeError`, and callers gate first, so reaching it is a
 * bug), and it owns the SIZE RULE, which strips comments and indentation
 * from any resolved source past `SURFACE_GLSL_STRIP_BYTES` (64KB).
 * Standing up a second preprocessor here is precisely the drift the
 * twin-file convention exists to prevent — two copies of "what does this
 * directive mean" is how a 3D system and its 4D lift start rendering
 * different objects — so the arms in `SURFACE4_FRAGMENT` carry the 3D
 * directive NAMES and this wrapper pins the three 3D-only flags at 0.
 * `SURFACE_ESCAPE`, `SURFACE_BULB` and `SURFACE_FOLD_LENS` simply never
 * appear in this source. Recursive folds, fold finals and forward-orbit 4D
 * sessions are compute-only. Qualified swirl finals instead compile the
 * single-inverse wrapper below over this affine ladder; their nonzero slab
 * stays refused. The wrapper owns the view lift, and its point/bound
 * arithmetic shares swirl-lens-shader.ts with both WGSL dimensions.
 *
 * WHY JS-SIDE AT ALL, when three.js would happily prepend two defines and
 * let the driver's own preprocessor do it — preprocessor-DEAD text still
 * costs SOURCE BYTES, and source bytes are what Mesa prices (the 3D file's
 * measured ladder: ~68KB links in ~25s, ~80KB was called the cliff, 82.2KB
 * crashed the compiler outright, empty info log, lost context). MEASURED
 * here, raw resolved / what the driver gets:
 *
 * - off:     62765 B (61.3KB) / 62765 B — under 64KB, so NOT stripped
 *            (2771 B of headroom, down from 3148 B: the finish lanes'
 *            two UNCONDITIONAL block members and their four-line doc
 *            cost 377 B raw, 56 B of them live tokens, in every 4D
 *            program — the price of a layout that does not move when
 *            the finish define flips; before them the radial backdrop
 *            branch's 2732 B, itself down from 2825 B, since the shared
 *            backgroundShapeT body and its three new uniforms cost 93 B
 *            here even at "linear" defaults — docs/surface-glsl-tracers.md
 *            carries the environment-light and shared-background-shape
 *            history this continues).
 * - balloon: 69242 B (67.6KB) / 17330 B (16.9KB) — past the threshold, so
 *            the size rule strips it (the echo tint had moved it from
 *            68176 B / 17086 B to 69399 B / 17274 B: +1223 B raw, comments
 *            included, and +188 B once stripped — the uniforms and the
 *            shell-gated mix are the only bytes that survive the strip).
 * - plane:   70527 B (68.9KB) / 18215 B (17.8KB) — plane variants always
 *            strip.
 * - finish:  the current recorded material baseline leaves the plain 4D
 *            finish arm at 63878 B (1658 B of raw headroom). A patterned
 *            4D plain arm crosses and strips; that is expected and remains
 *            safely below the emitted driver cliff.
 *
 * ONLY THE RAW SIDE MOVES ON A COMMENT-ONLY EDIT: the strip deletes
 * comments anyway, so balloon's and plane's driver figures are invariant
 * under one, and `off` — the row that never strips — is the only one whose
 * driver bytes such an edit can reach at all.
 *
 * A single monolithic source carrying both arms would be ~76,600 B and every
 * 4D surface session — balloon or not, floor or not — would pay for it,
 * for the first time putting this tracer in the band where the 3D fold
 * program takes 25 seconds to link. Resolved per variant instead, OFF
 * keeps its shipped bytes exactly and each arm pays only for itself.
 *
 * `finish` is the per-map lighting arm ({@link setSurface4Materials}): it
 * threads to the 3D resolver's own
 * `finish` slot, composes with both scene arms, and at 0 resolves
 * byte-identical to the pre-finish build. Its sizes — the one arm that
 * moves the plain 4D source, since the shading site is shared — are in
 * `docs/surface-glsl-tracers.md`'s table.
 */
export function surface4FragmentFor(
  balloon = 0,
  plane = 0,
  finish = 0,
  pattern = 0,
  condensation: readonly ShapeSpec[] | null = null,
  schedule = 0,
  chaos = 0,
  tiling: ResolvedTiling | null = null,
  swirlLens = 0,
  lighting = 0,
  // The finite tiling wall split's compile gate, threaded through the 4D
  // resolver into `withTilingGlsl`'s `slabCapable`. Absent (false) keeps
  // every existing caller's source byte-identical.
  slabCapable = false,
  // The root-visibility gate, the 3D resolver's own last parameter.
  hidden = 0,
): string {
  return surfaceFragmentFor(
    0,
    0,
    balloon,
    plane,
    0,
    finish,
    pattern,
    swirlLens ? withSwirlLens4(SURFACE4_FRAGMENT) : SURFACE4_FRAGMENT,
    null,
    condensation,
    true,
    0,
    schedule,
    chaos,
    tiling,
    0,
    lighting,
    0, // sphereInversion — 4D sessions are compute-only there
    slabCapable,
    0, // menger
    0, // sphaira
    hidden,
  );
}

/**
 * {@link surface4FragmentFor}'s resolved-but-unstripped twin — reuses
 * {@link surfaceFragmentResolvedFor} rather than restating it, so there is
 * one definition of what a variant arm means across both dimensions.
 */
export function surface4FragmentResolvedFor(
  balloon = 0,
  plane = 0,
  finish = 0,
  pattern = 0,
  condensation: readonly ShapeSpec[] | null = null,
  schedule = 0,
  chaos = 0,
  tiling: ResolvedTiling | null = null,
  swirlLens = 0,
  lighting = 0,
  slabCapable = false,
  // The root-visibility gate, the 3D resolver's own last parameter.
  hidden = 0,
): string {
  return surfaceFragmentResolvedFor(
    0,
    0,
    balloon,
    plane,
    0,
    finish,
    pattern,
    swirlLens ? withSwirlLens4(SURFACE4_FRAGMENT) : SURFACE4_FRAGMENT,
    null,
    condensation,
    true,
    0,
    schedule,
    chaos,
    tiling,
    0,
    lighting,
    0, // sphereInversion — 4D sessions are compute-only there
    slabCapable,
    0, // menger
    0, // sphaira
    hidden,
  );
}
