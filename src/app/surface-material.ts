/**
 * The surface render's GPU sphere-tracer: a full-screen-quad
 * ShaderMaterial that marches camera rays against an analytic distance
 * estimator for the IFS attractor — width-4 beam inverse-map descent with
 * REFINED sibling certificates (the measured ghost-eliminator ported down
 * from the 4D tracer, closing the smooth "balloon" membranes the plain
 * certificates rendered across attractor voids), precomputed by
 * `buildSurfaceDE` (`src/fractal/surface-de.ts`) and packed into
 * fixed-size uniform arrays here — BASE maps only, with kaleidoscope
 * copies swept as sectors around them rather than expanded into slots, so
 * the array budget no longer caps symmetry order. The validity slots ride
 * along too — rank-3/4 candidate chains that stay live only while
 * in-sphere, closing the multi-branch drops width 2 alone still had. Hits
 * are shaded in the solid raymarcher's vocabulary — DE-gradient normals,
 * Lambert diffuse + Blinn-Phong specular, a soft penumbra shadow ray
 * toward the light, DE-probed ambient occlusion — with four base-color
 * sources (by-transform, orbit-trap palette, height ramp, radius ramp; the
 * ramps sample a 256x1 LUT built CPU-side by color.ts's ONE ramp
 * definition) and exponential depth fog toward the backdrop. Rays that
 * miss paint the same dark gradient backdrop as the explorer, so the mode
 * reads as the same scene, surfaced.
 *
 * The GLSL `surfaceDE` mirrors `estimateDistanceRefined` in
 * `surface-de.ts` line for line (the `refine === true` path of its shared
 * descent body) — the tested CPU oracle, the same discipline as `flame.ts`
 * <-> `flame-gpu.ts`. That is TWO compiled variants behind the
 * `SURFACE_FOLDS` define, flipped by `setSurfaceSystem` when the DE's
 * fold-ness changes (a session-set-scale program rebuild): `0` compiles
 * the affine ladder bodies above byte-for-byte as they shipped, `1`
 * compiles fold-frontier bodies mirroring the oracle's `descendFold` — the
 * `SURFACE_FOLD_BEAM_WIDTH`-slot frontier with region floors, floored
 * keys, the drop-fold rule and floor-vs-best pruning that make pure-fold
 * maps (27/3/81 inverse branches each) marchable at all. Per-map fold data
 * rides a `uFoldParams` vec4 array that REPLACES `uTrapIndex` under the
 * define (the trap coordinate moves into its `.w`), so both variants meet
 * the same uniform budget.
 *
 * The three shading taps (normal gradient, penumbra shadow, ambient
 * occlusion) ride the 1-arg value form, which fold systems route to
 * `surfaceDEProbe` — a narrower instantiation of the SAME descent template
 * (the WGSL twin's probe-width verdict ported to the fragment path; one
 * text, two names, so the bodies cannot drift). Its width is the system's
 * `SURFACE_SHADE_W` define: 4 where the fold fan is small, 1 where it is
 * large (`surfaceShadeDeWidth`, at WebGL's own lower limit). The figures below are width 1's. Taps light a hit the
 * full-width march already certified, never decide geometry — the march
 * and hit acceptance stay at FOLD_W. Measured (Iris Xe, real driver, cold
 * Mesa cache, `scripts/shade-width-ab.mjs`): the probe CUT the fold
 * program's ~25s Mesa link 17.9x (25.5-26.4s -> 1.42-1.53s, n=3/arm) —
 * Mesa inlines the width-12 body at every call site, and with the probe
 * only the march still does — which also dissolved the link-watchdog
 * session-death lottery (the A/B's only context losses were baseline-arm,
 * kernel silent throughout). Boxfold-pair settles 509-987ms vs baseline
 * 695-1296ms, settled frames identical within session noise (cross-arm
 * pixel diff == within-arm rerun diff); equal 210s mandelboxKifs windows
 * resolve ~2.3x more frame at width 1, its crease pixels staying
 * march-bound (the fragment path's residual — compute owns those sessions
 * where an adapter exists). `?surfshadewidth=N` overrides the width per
 * session; N = FOLD_W disables the probe and reproduces the pre-probe
 * source byte for byte.
 *
 * This module is the tracer's import path and holds no code of its own:
 * the GLSL, the variant assembler, the tiling transforms, construction,
 * uniform and texture updates, rebuild decisions and system installs are
 * the `surface-material-*.ts` modules it re-exports
 * (docs/modules/app-surface-webgl.md lists them). Everything GLSL lives
 * in them, everything camera/frame in `scene.ts`, which sets `uCamPos`,
 * `uInvProjView` and `uPixelEps` per frame.
 * GLSL3 because the DE needs dynamic loop bounds and non-constant
 * uniform-array indexing (ES 1.00 fragment shaders allow neither); Three
 * injects the built-in vertex attributes and matrix uniforms for GLSL3
 * ShaderMaterials automatically.
 */
// The system program's vocabulary lives GLSL-free in
// surface-system-program.ts (the leg verdict worker judges programs
// without this tracer's source); its long-standing import path is here.
export {
  SURFACE_MAX_MAPS,
  SURFACE_MAX_RECORDS,
  escapeSystemWantPost,
  surfaceSystemProgramMismatch,
  surfaceSystemWants,
} from "./surface-system-program";
export type {
  SurfaceSystemProgram,
  SurfaceSystemWants,
} from "./surface-system-program";
// The sphere-inversion arm's block caps and capacity arithmetic live in
// fractal/surface-sphere-inversion-gpu.ts, beside the table wire they size
// and the WGSL kernel's own cap, because surface-eligibility.ts has to read
// them to decide whether a construction has a WebGL fallback at all and it
// imports only pure modules.
export {
  SPHERE_INVERSION_GLSL_COLOR_SLOTS as SURFACE_SPHERE_INVERSION_COLOR_SLOTS,
  SPHERE_INVERSION_GLSL_MAX_GENERATORS as SURFACE_SPHERE_INVERSION_MAX_GENERATORS,
  SPHERE_INVERSION_GLSL_MAX_SEED_MEMBERS as SURFACE_SPHERE_INVERSION_MAX_SEED_MEMBERS,
  SPHERE_INVERSION_GLSL_TABLE_ENTRIES as SURFACE_SPHERE_INVERSION_TABLE_ENTRIES,
  sphereInversionFitsFragmentArm,
} from "../fractal/surface-sphere-inversion-gpu";
export {
  SURFACE_GRID_SKIP_CAP,
  SURFACE_CONDENSATION_GLSL_DEPTH_MAX,
  SURFACE_FULL_MARCH_STEPS,
  SURFACE_PREVIEW_MARCH_STEPS,
  SURFACE_FULL_SHADOW_STEPS,
  SURFACE_PREVIEW_SHADOW_STEPS,
  SURFACE_FULL_AO_TAPS,
  SURFACE_PREVIEW_AO_TAPS,
  SURFACE_FULL_HIT_FLOOR,
  SURFACE_PREVIEW_HIT_FLOOR,
  SURFACE_SPHAIRA_MAX_FACES,
  SURFACE_SPHAIRA_MAX_TERMS,
  SURFACE_SPHAIRA_MAX_PIECES,
} from "./surface-material-limits";
export { SURFACE_GLSL_STRIP_BYTES } from "./surface-material-preprocess";
export { buildSurfaceFragment } from "./surface-material-fragment";
export {
  surfaceFragmentResolvedFor,
  surfaceFragmentFor,
} from "./surface-material-assembler";
export {
  installSurfaceOpacityStates,
  surfaceOpacityStatesOf,
  setSurfaceRootHidden,
  createSurfaceOpacityMixMaterial,
  createSurfaceBlitMaterial,
} from "./surface-material-present";
export {
  configureSurfaceLUTTexture,
  configureSurfaceGridTexture,
  emptySurfaceGridTexture,
  surfaceShapeMeshSdfUniform,
  setSurfaceShapeMeshSdf,
  setSurfaceGrid,
  setSurfaceGridEnabled,
} from "./surface-material-textures";
export { createSurfaceMaterial } from "./surface-material-create";
export {
  materialSurfaceTiling,
  surfaceTilingWouldChange,
  installSurfaceTiling,
} from "./surface-material-tiling-install";
export { setSurfaceShapeTrapUniforms } from "./surface-material-shape-install";
export {
  surfaceSystemVariant,
  escapeSystemRebuild,
  bulbSystemRebuild,
  mengerSystemRebuild,
} from "./surface-material-rebuild";
export type { SurfaceSystemVariant } from "./surface-material-rebuild";
export {
  retargetSurfaceSystem,
  setSurfaceSystem,
} from "./surface-material-ifs-system";
export {
  retargetEscapeSystem,
  retargetBulbSystem,
  setEscapeSystem,
  setBulbSystem,
} from "./surface-material-escape-system";
export {
  sphereInversionHitFloor,
  retargetMengerSystem,
  setMengerSystem,
  sphairahedronFragmentArmLimit,
  setSphairahedronSystem,
  setSphereInversionSystem,
} from "./surface-material-subject-system";
export {
  setSurfaceBalloon,
  packSurfaceBalloonTint,
  packSurfaceBalloonPalette,
  packSurfacePentagridUniforms,
  setSurfaceGroundPlane,
  setSurfaceMaterials,
  setSurfaceLighting,
} from "./surface-material-scene";
export type {
  SurfaceBalloonSpec,
  SurfaceGroundPlaneSpec,
} from "./surface-material-scene";
