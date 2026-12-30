/**
 * The surface render's GPU sphere-tracer: a full-screen-quad
 * ShaderMaterial that marches camera rays against an analytic distance
 * estimator for the IFS attractor — width-4 beam inverse-map descent with
 * REFINED sibling certificates (the measured ghost-eliminator ported down
 * from the 4D tracer, closing the smooth "balloon" membranes the plain
 * certificates rendered across attractor voids), precomputed by
 * `buildSurfaceDE` (`src/distance/surface-de.ts`) and packed into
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
 * This module builds the material, with placeholder uniforms and the classic
 * variant's source. The GLSL, the variant assembler, the tiling transforms,
 * uniform and texture updates, rebuild decisions and system installs are the
 * `surface-material-*.ts` modules (docs/modules/app-surface-webgl.md lists
 * them). Everything camera/frame is in `scene.ts`, which sets `uCamPos`,
 * `uInvProjView` and `uPixelEps` per frame.
 * GLSL3 because the DE needs dynamic loop bounds and non-constant
 * uniform-array indexing (ES 1.00 fragment shaders allow neither); Three
 * injects the built-in vertex attributes and matrix uniforms for GLSL3
 * ShaderMaterials automatically.
 */
import {
  CLASSIC_SURFACE_MATERIAL,
  surfaceMaterialLanes,
} from "../distance/surface-material-wire";
import { DARK_BACKDROP } from "../look/background";
import { hexToRgb01 } from "../look/color";
import { LATTICE_PRESENTATION_RADIUS_MULT } from "../shape/lattice-march";
import {
  SURFACE_FULL_AO_TAPS,
  SURFACE_FULL_HIT_FLOOR,
  SURFACE_FULL_MARCH_STEPS,
  SURFACE_FULL_SHADOW_STEPS,
  SURFACE_MAX_SCHEDULE_DEPTH,
  SURFACE_SPHAIRA_MAX_FACES,
  SURFACE_SPHAIRA_MAX_TERMS,
} from "./surface-material-limits";
import { SURFACE_MAX_MAPS } from "./surface-system-program";
import {
  SPHERE_INVERSION_GLSL_COLOR_SLOTS as SURFACE_SPHERE_INVERSION_COLOR_SLOTS,
  SPHERE_INVERSION_GLSL_TABLE_ENTRIES as SURFACE_SPHERE_INVERSION_TABLE_ENTRIES,
} from "../distance/surface-sphere-inversion-gpu";
import { SURFACE_VERTEX } from "./surface-material-present";
import {
  type SurfacePostBuffers,
  surfacePostBuffers,
  surfaceSphereInversionBuffers,
  writeSurfaceLensPost,
  writeSurfacePostSlot,
} from "./surface-material-blocks";
import * as THREE from "three";
import {
  configureSurfaceLUTTexture,
  surfaceGridUniforms,
  surfaceShapeMeshSdfUniform,
} from "./surface-material-textures";
import { lightDirection } from "../shape/vec";
import { surfaceFragmentFor } from "./surface-material-assembler";
import { surfaceLightingUniforms } from "./surface-lighting-material";

/** Screen-space gradient the tracer paints on a miss — the same authored
 * sRGB stops as `scene.ts`'s `darkBackground` (both read `DARK_BACKDROP`), so
 * entering the mode doesn't visibly swap backdrops. Parsed with the pure
 * helper, not `new THREE.Color(hex)`: this module evaluates before scene.ts
 * disables ColorManagement, and the string constructor would linearize. */
const BG_TOP = new THREE.Vector3(...hexToRgb01(DARK_BACKDROP.top));

const BG_BOTTOM = new THREE.Vector3(...hexToRgb01(DARK_BACKDROP.bottom));

/** The classic+none material's two wire lanes — `(0.4, 32, 0, 0)` /
 * `(0, 1, 0, 0)`, derived through `surfaceMaterialLanes` rather than retyped
 * so the slot default and the packer can never disagree about lane order.
 * The value every `uMapFinishA`/`uMapFinishB` slot holds until
 * {@link setSurfaceMaterials} writes it, and the value unreached slots are
 * reset to. */
export const CLASSIC_MATERIAL_LANES = surfaceMaterialLanes(
  CLASSIC_SURFACE_MATERIAL,
);

/** Build the surface material with placeholder uniforms (zero maps, unit
 * sphere): complete and compilable before the first system arrives, painting
 * only the backdrop until {@link setSurfaceSystem} runs. The per-map arrays
 * are allocated ONCE at the compile-time cap and mutated in place — Three
 * binds uniform values by object identity, so replacing them would orphan
 * the binding. */
export function createSurfaceMaterial(): THREE.ShaderMaterial {
  // A 1x1 white placeholder LUT so the material is complete (and compiled)
  // before the scene uploads a real 256x1 ramp — the ramps themselves are
  // built CPU-side by color.ts's ONE ramp definition, never here.
  const placeholderLUT = new THREE.DataTexture(
    new Uint8Array([255, 255, 255, 255]),
    1,
    1,
  );
  configureSurfaceLUTTexture(placeholderLUT);
  const postMatrices = new Float32Array(SURFACE_MAX_MAPS * 16);
  const posts = new THREE.UniformsGroup();
  posts.setName("SurfacePosts3");
  posts.setUsage(THREE.DynamicDrawUsage);
  posts.add(new THREE.Uniform(postMatrices));
  const lensPost = new Float32Array(16);
  posts.add(new THREE.Uniform(lensPost));
  const postBuffers: SurfacePostBuffers = {
    group: posts,
    matrices: postMatrices,
    lens: lensPost,
  };
  for (let j = 0; j < SURFACE_MAX_MAPS; j++) {
    writeSurfacePostSlot(postBuffers, j, null, null);
  }
  writeSurfaceLensPost(postBuffers, null, null);
  const siTable = new Float32Array(SURFACE_SPHERE_INVERSION_TABLE_ENTRIES * 4);
  const siColors = new Float32Array(SURFACE_SPHERE_INVERSION_COLOR_SLOTS * 4);
  const sphereInversionGroup = new THREE.UniformsGroup();
  sphereInversionGroup.setName("SurfaceSphereInv3");
  sphereInversionGroup.setUsage(THREE.DynamicDrawUsage);
  sphereInversionGroup.add(new THREE.Uniform(siTable));
  sphereInversionGroup.add(new THREE.Uniform(siColors));
  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      ...surfaceLightingUniforms(),
      ...surfaceGridUniforms(),
      uShapeMeshSdf: surfaceShapeMeshSdfUniform(),
      uInvM: {
        value: Array.from(
          { length: SURFACE_MAX_MAPS },
          () => new THREE.Matrix3(),
        ),
      },
      uInvT: {
        value: Array.from(
          { length: SURFACE_MAX_MAPS },
          () => new THREE.Vector3(),
        ),
      },
      uSigmaMin: { value: new Array<number>(SURFACE_MAX_MAPS).fill(1) },
      uStateCenter: {
        value: Array.from(
          { length: SURFACE_MAX_MAPS },
          () => new THREE.Vector3(),
        ),
      },
      uStateRadius: {
        value: new Array<number>(SURFACE_MAX_MAPS).fill(1),
      },
      uMapColor: {
        value: Array.from(
          { length: SURFACE_MAX_MAPS },
          () => new THREE.Vector3(),
        ),
      },
      // Per-map unified material wire, alive under either independent
      // SURFACE_FINISH/SURFACE_PATTERN gate (setSurfaceMaterials). Unconditional
      // entries like the balloon's — Three.js ignores entries the compiled
      // program does not use — and DEFAULTED TO THE CLASSIC LANES rather
      // than zero, so a stray enabled read renders the fixed formula's own
      // highlight instead of a matte black surface.
      uMapFinishA: {
        value: Array.from(
          { length: SURFACE_MAX_MAPS },
          () => new THREE.Vector4(...CLASSIC_MATERIAL_LANES.a),
        ),
      },
      uMapFinishB: {
        value: Array.from(
          { length: SURFACE_MAX_MAPS },
          () => new THREE.Vector4(...CLASSIC_MATERIAL_LANES.b),
        ),
      },
      uPatternCalibration: { value: new THREE.Vector4() },
      uTrapIndex: { value: new Array<number>(SURFACE_MAX_MAPS).fill(0) },
      // Condensation records reuse the inverse/sigma arrays after the
      // ordinary-map prefix. These selectors are indexed by emitter-record
      // ordinal, not by the shared record slot.
      uCondCount: { value: 0 },
      uCondMapCount: { value: 0 },
      uShadeCount: { value: 0 },
      uCondMinDepth: { value: 0 },
      uCondMaxDepth: { value: 0 },
      uCondShape: { value: new Array<number>(SURFACE_MAX_MAPS).fill(0) },
      uCondShade: { value: new Array<number>(SURFACE_MAX_MAPS).fill(0) },
      uCondState: { value: new Array<number>(SURFACE_MAX_MAPS).fill(0) },
      uRootHidden: {
        value: Array.from(
          { length: SURFACE_MAX_MAPS / 4 },
          () => new THREE.Vector4(),
        ),
      },
      uChaosPredecessorMasks: {
        value: Array.from({ length: 6 }, () => new THREE.Vector4()),
      },
      // Fold-variant per-map data: (foldKind, 1/w, |w|*sigmaMin,
      // trapIndex). Only the variant selected by the SURFACE_FOLDS define
      // has this uniform active — Three.js ignores entries the compiled
      // program does not use, so both arrays stay packed unconditionally.
      uFoldParams: {
        value: Array.from(
          { length: SURFACE_MAX_MAPS },
          () => new THREE.Vector4(0, 1, 1, 0),
        ),
      },
      // Per-map fold data: AUTHORED (minRadius, fixedRadius, boxLimit) plus
      // the post's region-floor sigma. The default IS the classic
      // Mandelbox set with an inert post factor, so a slot
      // setSurfaceSystem has not reached reads as an unparameterized fold
      // rather than as a divide by zero.
      uFoldRadii: {
        value: Array.from(
          { length: SURFACE_MAX_MAPS },
          () => new THREE.Vector4(0.5, 1, 1, 1),
        ),
      },
      uMapCount: { value: 0 },
      uScheduleCount: { value: 0 },
      uScheduleDepth: { value: 0 },
      uScheduleBounds: {
        value: Array.from(
          { length: SURFACE_MAX_SCHEDULE_DEPTH },
          () => new THREE.Vector4(0, 0, 0, 1),
        ),
      },
      uScheduleEscapeRadius: {
        value: new Array<number>(SURFACE_MAX_SCHEDULE_DEPTH).fill(2),
      },
      uSymOrder: { value: 1 },
      uSymPlane: { value: 1 },
      uSymStep: { value: new THREE.Vector2(1, 0) },
      uBoundingRadius: { value: 1 },
      uBoundCenter: { value: new THREE.Vector3() },
      uEscapeRadius: { value: 2 },
      uMaxDepth: { value: 0 },
      uStepScale: { value: 1 },
      uVisibleRadius: { value: 1 },
      uFinalInvM: { value: new THREE.Matrix3() },
      uFinalInvT: { value: new THREE.Vector3() },
      uFinalSigmaMin: { value: 1 },
      // Fold final lens: inert defaults; alive only under the
      // SURFACE_FOLD_LENS define.
      uLensParams: { value: new THREE.Vector4(0, 1, 1, 1) },
      uLensInvM: { value: new THREE.Matrix3() },
      uLensInvT: { value: new THREE.Vector3() },
      // The lens fold's lengths, classic by default for uFoldRadii's reason.
      uLensRadii: { value: new THREE.Vector4(0.5, 1, 1, 1) },
      // Escape-time render: inert defaults; alive only under the
      // SURFACE_ESCAPE define. One slot per CHAIN LINK (the document's
      // transform list IS the formula sequence), sized like the descent's
      // per-map arrays — slots past uMapCount are never read.
      uEscM: {
        value: Array.from(
          { length: SURFACE_MAX_MAPS },
          () => new THREE.Matrix3(),
        ),
      },
      uEscT: {
        value: Array.from(
          { length: SURFACE_MAX_MAPS },
          () => new THREE.Vector3(),
        ),
      },
      uEscParams: {
        value: Array.from(
          { length: SURFACE_MAX_MAPS },
          () => new THREE.Vector4(0, 1, 1, 0),
        ),
      },
      // Per-LINK fold lengths, SQUARED for the sphere pair — EscapeLink's
      // own form. The classic Mandelbox set by default, so an unreached
      // slot could never divide by zero.
      uEscRadii: {
        value: Array.from(
          { length: SURFACE_MAX_MAPS },
          () => new THREE.Vector4(0.25, 1, 1, 0),
        ),
      },
      // Which estimate form the escape orbit's terminal radius is read
      // through: inert unless SURFACE_ESCAPE, and 0 is the linear form
      // the fold-only chain always read, so a stale read is the old
      // behaviour.
      uEscLogForm: { value: 0 },
      // The chain twist's rows + offset + on-flag — inert unless
      // SURFACE_ESCAPE, and flag 0 with identity rows is the untwisted
      // behaviour the bodies then run verbatim.
      uEscTwist: { value: 0 },
      uEscTwistM: { value: new THREE.Matrix3() },
      uEscTwistB: { value: new THREE.Vector3() },
      // Mandelbulb render: inert defaults; alive only under the
      // SURFACE_BULB define (sigmaMax 1 and a bailout of 1 so a stray
      // enabled read could never divide by zero or take log of zero).
      uBulbM: { value: new THREE.Matrix3() },
      uBulbT: { value: new THREE.Vector3() },
      uBulbParams: { value: new THREE.Vector4(1, 1, 0, 0) },
      uBulbTwistM: { value: new THREE.Matrix3() },
      uBulbTwistC: { value: new THREE.Vector3() },
      // Menger carve render: inert defaults; alive only under the
      // SURFACE_MENGER define (levels 1 so a stray enabled read could
      // never divide by zero; the twist rows are the identity, the flag
      // 0 — the classic sponge's inert read).
      uMenM: { value: new THREE.Matrix3() },
      uMenB: { value: new THREE.Vector3() },
      uMenParams: { value: new THREE.Vector4(1, 0, 0, 0) },
      // Sphairahedron fold render: inert defaults; alive only under the
      // SURFACE_SPHAIRA define (counts 0 so a stray enabled scan reads no
      // faces; the tables zero — the setter fills them from the DE). The
      // lengths are the WIRE's — two vec4s per face/term at the arm caps
      // (the shader declaration's own comment) — never the caps: sized
      // 6/8 the setter's per-face pairs silently clipped and the fold
      // read out-of-bounds uniforms past three faces.
      uSphFaces: {
        value: Array.from(
          { length: SURFACE_SPHAIRA_MAX_FACES * 2 },
          () => new THREE.Vector4(),
        ),
      },
      uSphTerms: {
        value: Array.from(
          { length: SURFACE_SPHAIRA_MAX_TERMS * 2 },
          () => new THREE.Vector4(),
        ),
      },
      uSphPieces: {
        value: Array.from({ length: 2 }, () => new THREE.Vector4()),
      },
      uSphParams: { value: new THREE.Vector4(0, 0, 0, 0) },
      // The shape trap's live pose/mode quantities — read only under the
      // SURFACE_SHAPE_TRAP arms (uTrapPose is position.xyz + invScale;
      // uTrapParams is mode/threshold/fade). Identity/off defaults so a
      // stray read before the first push is inert.
      uTrapInvRot: { value: new THREE.Matrix3() },
      uTrapPose: { value: new THREE.Vector4(0, 0, 0, 1) },
      uTrapParams: { value: new THREE.Vector4(0, 0.25, 0, 0) },
      // Inclusive post-link geometry band. This is an integer uniform in
      // its resolved arm; Vector2 is supported by Three's ivec2 uploader.
      uTrapGeometryLevels: { value: new THREE.Vector2(0, 0) },
      // Balloon inverted-union: inert defaults; alive only under the
      // SURFACE_BALLOON define (rho 1 so a stray enabled read could never
      // divide by zero). Three.js ignores entries the compiled program
      // does not use, so these stay unconditional.
      uBalloonCenter: { value: new THREE.Vector3() },
      uBalloonR: { value: 0 },
      uBalloonRho: { value: 1 },
      uBalloonFar: { value: 0 },
      // The echo's independent tint: inert default (strength 0,
      // packSurfaceBalloonTint's own default) is a bit-exact identity —
      // see the uBalloonTint declaration above. Unconditional like the
      // rest of this block.
      uBalloonTint: { value: new THREE.Vector3() },
      uBalloonTintStrength: { value: 0 },
      // Inherit aliases the already-valid primary placeholder and disables
      // the branch; scene.ts installs a separate 256x1 texture only for a
      // non-inherit balloon palette.
      uBalloonColorLUT: { value: placeholderLUT },
      uBalloonPaletteEnabled: { value: 0 },
      // Ground plane: inert defaults; alive only under the
      // SURFACE_GROUND_PLANE define (ball radius 1 so a stray enabled
      // read could never divide by zero). Three.js ignores entries the
      // compiled program does not use, so these stay unconditional.
      uGroundY: { value: 0 },
      uGroundFadeStart: { value: 0 },
      uGroundFadeEnd: { value: 0 },
      uGroundBallR: { value: 1 },
      uGroundBallC: { value: new THREE.Vector3() },
      uGroundAlbedo: { value: new THREE.Vector3(1, 1, 1) },
      uGroundPattern: { value: 0 },
      uGroundTileScale: { value: 0.64 },
      uGroundEmission: { value: 0 },
      // The pentagrid floor's 32-float wire, zeroed until
      // packSurfacePentagridUniforms writes it (mutated in place — Three
      // binds uniform values by object identity). Zeroed means scale 0 to
      // a stray enabled read, but the branch that reads it dispatches on
      // uGroundPattern, which the same pack keeps at 0 — inert together.
      uPentagridData: { value: new Float32Array(32) },
      // Sphere-inversion header: inert unless SURFACE_SPHERE_INVERSION
      // (setSphereInversionSystem); the tables ride the SurfaceSphereInv3
      // block, attached only while the arm is compiled.
      uSiCounts: { value: [0, 0, 0, 1] },
      uSiRadii: { value: new THREE.Vector4() },
      uSiUnit: { value: 0 },
      // The live tiling selector plus the lattice half-cell. Finite roots and
      // either arm's optional clip remain baked source. h = 1 is an inert,
      // non-dividing placeholder while lattice is absent, and the
      // presentation radius's 10 = 10 * R placeholder is the frozen
      // window multiplier (a stray read at the default is a sane window,
      // never a divide-by-zero).
      uTilingGroup: { value: 0 },
      uTilingH: { value: 1 },
      uTilingPresentationR: { value: LATTICE_PRESENTATION_RADIUS_MULT },
      uColorSource: { value: 0 },
      uColorSpeed: { value: 0.5 },
      uColorLUT: { value: placeholderLUT },
      uLightDir: { value: new THREE.Vector3(...lightDirection(135, 50)) },
      uAmbient: { value: 0.25 },
      uCamPos: { value: new THREE.Vector3() },
      uInvProjView: { value: new THREE.Matrix4() },
      // Automatic Surface focal plane. Scene wiring replaces this at every
      // frame arm; this finite forward/depth pair keeps the placeholder
      // material total before the first camera push.
      uFocusPlane: { value: new THREE.Vector4(0, 0, -1, 1) },
      uBgTop: { value: BG_TOP.clone() },
      uBgBottom: { value: BG_BOTTOM.clone() },
      // Background shape: linear defaults — 0 is inert, center/scale
      // unread by "linear" — so a stray enabled read could never divide
      // by zero.
      uBgShape: { value: 0 },
      uBgCenter: { value: new THREE.Vector2(0.5, 0.5) },
      uBgScale: { value: new THREE.Vector2(1, 1) },
      uFogDensity: { value: 1 },
      uFogTint: { value: new THREE.Vector3(1, 1, 1) },
      uFogTintStrength: { value: 0 },
      // Environment light: matches state-params.ts's DEFAULT_SURFACE_ENV_LIGHT,
      // the way uAmbient above mirrors its own default.
      uEnvLight: { value: 0.35 },
      // Placeholder; the scene overwrites it per frame with the camera's
      // true angular pixel size.
      uPixelEps: { value: 0.002 },
      uAcceptPixelEps: { value: 0.002 },
      // The pixel CENTRE: zero here is what makes a single-pass trace
      // value-identical to the pre-supersampling one. The scene rewrites
      // it per ARMED JOB — setSurfaceFrameUniforms resets it to zero, and
      // only a supersampling pass past the first sets it otherwise — so
      // no abandoned settle can leak a jitter into the preview or the
      // export that follows it. Spelled out, all four: THREE.Vector4's
      // own default is (0, 0, 0, 1), and that 1 is the dither's y offset
      // in PIXELS — it would move the march-start hash a whole pixel on
      // every trace this app makes.
      uPixelJitter: { value: new THREE.Vector4(0, 0, 0, 0) },
      // Full-tier defaults; the scene overwrites all four per tier.
      uMarchSteps: { value: SURFACE_FULL_MARCH_STEPS },
      uShadowSteps: { value: SURFACE_FULL_SHADOW_STEPS },
      uAoTaps: { value: SURFACE_FULL_AO_TAPS },
      uHitFloor: { value: SURFACE_FULL_HIT_FLOOR },
    },
    // Which descent bodies are compiled in: SURFACE_FOLDS 0 = the affine
    // ladder pair (byte-for-byte the shader that predates the fold
    // frontier), 1 = the fold-frontier pair. SURFACE_FOLD_LENS 1
    // additionally renames the bodies to surfaceDECore and compiles the
    // fold-lens wrapper as the public surfaceDE. SURFACE_ESCAPE 1 replaces
    // the descent bodies wholesale with the escape-time loop.
    // SURFACE_BALLOON 1 wraps whichever variant compiled in the balloon
    // inverted-union (setSurfaceBalloon) — like the lens and escape names
    // it is resolved JS-side, so the entry here is change detection (and a
    // program-cache key), never driver-parsed text. SURFACE_FINISH 1
    // (setSurfaceMaterials) swaps the shading site's fixed lighting formula
    // for the per-map parametric one; it composes with EVERY variant and
    // is resolved the same JS-side way.
    // setSurfaceSystem/setEscapeSystem flip these when the system's shape
    // changes — rare, session-enter-scale recompiles.
    defines: {
      SURFACE_FOLDS: 0,
      SURFACE_FOLD_LENS: 0,
      SURFACE_ESCAPE: 0,
      SURFACE_BULB: 0,
      SURFACE_MENGER: 0,
      SURFACE_SPHAIRA: 0,
      SURFACE_BALLOON: 0,
      SURFACE_GROUND_PLANE: 0,
      SURFACE_FINISH: 0,
      // The escape family's shape-trap color channel — JS-resolved like
      // the arms around it (the entry is change detection and a
      // program-cache key). The trap's SHAPE also keys the rebuild, via
      // userData.surfaceTrapShapeKey: two trap sessions with different
      // specs share this define but not a program.
      SURFACE_SHAPE_TRAP: 0,
      SURFACE_CONDENSATION: 0,
    },
    vertexShader: SURFACE_VERTEX,
    // The lens/escape arms are resolved JS-side (resolveVariantArms) so
    // the driver never parses another variant's text — the fold
    // compiler's measured source-size edge. SURFACE_FOLDS stays a
    // driver-side define, exactly as shipped.
    fragmentShader: surfaceFragmentFor(0, 0),
    depthTest: false,
    depthWrite: false,
  });
  surfacePostBuffers.set(material, postBuffers);
  surfaceSphereInversionBuffers.set(material, {
    group: sphereInversionGroup,
    table: siTable,
    colors: siColors,
  });
  material.addEventListener("dispose", () => sphereInversionGroup.dispose());
  // The group is deliberately not attached until a system carries a live
  // post; the post-free shader has no matching block and keeps its historic
  // source/arithmetic path.
  material.addEventListener("dispose", () => posts.dispose());
  return material;
}
