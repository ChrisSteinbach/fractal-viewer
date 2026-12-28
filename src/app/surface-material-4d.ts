/**
 * The 4D surface render's GPU sphere-tracer — the 4D twin of
 * `surface-material.ts`: a full-screen-quad ShaderMaterial that marches
 * camera rays against an analytic distance estimator for the `w = w0`
 * SLICE of a 4D IFS attractor — width-4 beam inverse-map descent with
 * REFINED sibling certificates, precomputed by `buildSurfaceDE4`
 * (`src/fractal/surface-de-4d.ts`) and packed here into the fixed-size
 * arrays of a std140 uniform BLOCK (that block is what lets the cap match
 * 3D's 24 maps). The refined certificate — one extra Hutchinson level
 * applied to every escaped, non-descended sibling before it freezes into
 * the running min — was the 4D surface spike's measured ghost-eliminator
 * (0.0% ghost-of-hits on every slice measured, down from a 4.7-84.6% range
 * unrefined); beam width 4 is hardcoded here exactly as in the 3D shader.
 * The rank-3/4 validity slots ride along too — extra chains that stay live
 * only while their image is in-sphere. Kaleidoscope sectors are SWEPT from
 * two default-block uniforms (`uSymOrder` + the backward-step
 * `uSymStepBack`) rather than expanded into slots — the 3D tracer's
 * sector-sweep shape one dimension up, with the whole `mat4` standing in
 * for 3D's `(cos, sin)` pair because a 4D double rotation carries two
 * angles; the slab query's half-extent rotates through the same matrix (an
 * isometry maps segments to segments).
 *
 * The rotor and w-slice arrive as VIEW uniforms rather than baked into the
 * packed maps: every query lifts `q = uInvRotor * vec4(p, uW0)` into the
 * attractor frame before the DE runs, which is valid because a rotation is
 * an isometry — distances, march steps, and gradients all survive the lift
 * unchanged.
 *
 * The slice has a THICKNESS. With `uSliceHalfW > 0` the query stops being
 * the point `(p, uW0)` and becomes the SEGMENT spanning `|w - uW0| <=
 * uSliceHalfW` over `p`, so what the tracer marches is a SLAB's projected
 * shadow rather than a single cross-section — thin structure that a
 * zero-thickness plane can only ever catch edge-on reads as solid. Affine
 * maps take segments to segments, which is why the whole descent
 * generalizes term for term: one extra `vec4` beside every chain's and
 * candidate's point (moved by each inverse map's LINEAR part alone —
 * translations slide a segment's centre, never its extent),
 * {@link segmentRadius} wherever the point path took `length`, and a
 * visible-ball gate widened to the slab's most generous `|w|`. The bound
 * only loosens, by at most `uSliceHalfW`, and its zero set is exactly the
 * shadow being marched; the validity argument in full is the SLAB QUERIES
 * section of `surface-de-4d.ts`'s module doc, whose `halfExtent` parameter
 * this mirrors. `uSliceHalfW == 0` — the shipped default — renders today's
 * frame value for value: `segmentRadius` degenerates to `length`, and a
 * zero extent stays zero through any linear map. Cost, honestly: the
 * `segment` flag each body hoists is dynamically uniform across a draw, so
 * the propagation branches are free when the slab is off, but the extra
 * `vec4` per slot is live register pressure either way.
 *
 * Hits are shaded in the same vocabulary as the 3D surface tracer and the
 * solid raymarcher — DE-gradient normals, Lambert diffuse + Blinn-Phong
 * specular, a soft penumbra shadow ray toward the light, DE-probed ambient
 * occlusion — with the same four base-color sources (by-transform,
 * orbit-trap palette, height ramp, radius ramp; the ramps sample a 256x1
 * LUT built CPU-side by color.ts's ONE ramp definition) and exponential
 * depth fog toward the backdrop. Rays that miss paint the same dark
 * gradient backdrop as the explorer, so the mode reads as the same scene,
 * surfaced.
 *
 * The GLSL `surfaceDE` mirrors `estimateDistance4Refined` in
 * `surface-de-4d.ts` line for line — the tested CPU oracle, the same
 * discipline `surface-material.ts` keeps with `surface-de.ts`. This module
 * is the 4D tracer's import path and holds no code of its own: the GLSL,
 * the variant assembler, construction, uniform updates, rebuild decisions
 * and system installs are the `surface-material-4d-*.ts` modules it
 * re-exports (docs/modules/app-surface-webgl.md lists them). Everything GLSL
 * lives in them, everything camera/frame/rotor in `scene.ts`, which sets
 * `uCamPos`, `uInvProjView` and `uPixelEps` per frame, plus the view
 * uniforms `uInvRotor`/`uW0` whenever the 4D view changes. GLSL3 for the
 * same reason as the 3D shader: the DE needs dynamic loop bounds and
 * non-constant uniform-array indexing.
 *
 * TWO ORTHOGONAL SCENE ARMS ride the tracer's source, the 4D halves of
 * capabilities that had shipped 3D-only: the BALLOON inverted union and
 * the GROUND PLANE floor, each lifting its 3D arm. Both are `#if` arms
 * resolved JS-side by {@link surface4FragmentFor}, so a session that wants
 * neither hands the driver the byte-identical source it always did;
 * `material.defines` carries the pair for change detection and as a
 * program-cache key, never as driver-parsed text. They are mutually
 * exclusive for the 3D reason, unchanged in 4D: there is no horizon inside
 * an enclosing shell. Independent per-transform FINISH and PATTERN arms
 * (`SURFACE_FINISH`/`SURFACE_PATTERN`, {@link setSurface4Materials}) share
 * the fixed A/B wire. Finish contributes the 3D tracer's `finishShade` body;
 * this plumbing bead gives pattern its calibration and compile gate but no
 * formula yet. Both compose with the scene arms. Their 4D-specific decision
 * is that the material lanes remain UNCONDITIONAL members of the
 * `SurfaceMaps4` std140 block, so the layout never moves when either gate
 * flips.
 *
 * THE BALLOON IS SLICE-THEN-INVERT, and that single sentence is the whole
 * 4D content of the lift. `I(p) = c + R²(p−c)/|p−c|²` is a plain 3D
 * inversion of the MARCHED point, applied BEFORE the descent's
 * `uInvRotor * vec4(p, uW0)` lift — so the echo is the 3D inversion of
 * exactly the slice being drawn, the explorer echo's own convention
 * (`scene.ts`'s shared-geometry echo Points), and the arm is textually the
 * 3D one: it wraps the `vec3` overloads and never touches `w`. The
 * alternative — inverting in the attractor frame and slicing afterwards —
 * would put `R`, `rho` and the center in a frame the rotor spins, so the
 * shell would swim every time the user tumbled the view, which is the
 * opposite of what a single continuous radius parameter means.
 *
 * THE BALLOON BALL IS THE ORIGIN AND THE FULL 4D VISIBLE RADIUS, decided
 * host-side (this shader only reads `uBalloon*`). `SurfaceDE4` is
 * origin-anchored by construction — there is no `boundCenter` in 4D, and
 * `buildSurfaceDE4` records why a centred fit must not be copied down from
 * 3D blindly — and the FULL radius, rather than `main()`'s slice-adjusted
 * `sliceVisR`, keeps the shell stable while the slice slider scrubs. It
 * stays conservative either way: the slice lies inside `ball(0, R4)`,
 * since `|q| <= |(q, w0)| <= R4`.
 *
 * The union's one structural difference from 3D is an ABSENCE: no
 * `balloonInnerDE` far-field clamp. That clamp exists in 3D for its two
 * FORWARD-ORBIT cores, whose far value is not a distance to anything; this
 * tracer has exactly one core, the certified beam descent, whose far field
 * IS its value-exact depth-0 sphere floor. The wrapper composes over
 * `surfaceDEFractal` directly, and a future 4D forward core would owe the
 * clamp.
 *
 * THE GROUND PLANE IS THE 3D PLANE VERBATIM. The floor lives in the sliced
 * 3D world space the camera orbits, so its geometry, its radial fade and
 * both analytic ball certificates are dimension-free; the only 4D content
 * sits inside `surfaceDE`, which lifts every shading tap through
 * `uInvRotor` and therefore lights the floor with the slice actually being
 * drawn. One thing the 4D `main()` had to GROW rather than copy: the
 * post-march miss now splits sphere-exit (`t > tFar`, may plane) from
 * budget EXHAUSTION (background, always) — 3D splits it because it has a
 * floor to split it for, and before the floor's 4D lift both outcomes here
 * painted the same backdrop so nothing distinguished them.
 */
// The 4D system program's vocabulary lives GLSL-free in
// surface-system-program-4d.ts, as the 3D twin's does; its long-standing
// import path is here.
export {
  SURFACE4_MAX_MAPS,
  surface4SystemProgramMismatch,
  surface4SystemWants,
} from "./surface-system-program-4d";
export type {
  Surface4SystemProgram,
  Surface4SystemWants,
} from "./surface-system-program-4d";
export {
  surface4FragmentFor,
  surface4FragmentResolvedFor,
} from "./surface-material-4d-assembler";
export { createSurfaceMaterial4 } from "./surface-material-4d-create";
export { surface4SystemVariant } from "./surface-material-4d-rebuild";
export type { Surface4SystemVariant } from "./surface-material-4d-rebuild";
export {
  retargetSurfaceSystem4,
  setSurfaceRootHidden4,
  setSurfaceSystem4,
} from "./surface-material-4d-system";
export {
  setSurfaceView4,
  setSurface4Balloon,
  setSurface4GroundPlane,
  setSurface4Materials,
  setSurface4Lighting,
} from "./surface-material-4d-scene";
