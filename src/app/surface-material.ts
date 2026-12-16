import * as THREE from "three";
import {
  withSurfaceLightingGlsl,
  surfaceLightingUniforms,
  installSurfaceLightingUniforms,
} from "./surface-lighting-material";
import type { SurfaceLighting } from "../fractal/surface-lighting";
import {
  condensationMeshDeclaredStrideCap,
  condensationTraversalDepth,
} from "../fractal/condensation-de";
import type { BulbDE } from "../fractal/bulb-de";
import { BULB_ITERATIONS, BULB_STEP_SCALE } from "../fractal/bulb-de";
import type { MengerDE } from "../fractal/menger-de";
import { MENGER_STEP_SCALE } from "../fractal/menger-de";
import type { SphairahedronDE } from "../fractal/sphairahedron-de";
import {
  SPHAIRAHEDRON_FOLD_CAP,
  SPHAIRAHEDRON_STEP_SCALE,
} from "../fractal/sphairahedron";
import { packSphairaGpuTables } from "../fractal/surface-de-gpu";
import type { EscapeDE } from "../fractal/escape-de";
import {
  ESCAPE_STEP_SCALE,
  ESCAPE_TIME_ITERATIONS,
  ESCAPE_TIME_RADIUS,
} from "../fractal/escape-de";
import {
  SHAPE_TRAP_GEOMETRY_LEVEL_MAX,
  SHAPE_TRAP_NO_CROSSING,
  resolveShapeTrap,
  shapeTrapInvNorm,
} from "../fractal/shape-trap";
import type { ResolvedShapeTrap } from "../fractal/shape-trap";
import {
  SHAPE_MARCH_SAFETY,
  shapeMeshIds,
  shapeSdfSource,
  shapeSpecsMeshIds,
  type ShapeSpec,
} from "../fractal/shapes";
import {
  activeMeshSdfAtlas,
  meshSdfAtlasShaderIndex,
} from "../fractal/mesh-sdf-atlas-cache";
import type { MeshAssetId, MeshSdfAtlas } from "../fractal/mesh-shapes";
import type { SurfaceDE } from "../fractal/surface-de";
import {
  SURFACE_OPACITY_PREVIEW_STATES,
  surfaceOpacityStates,
} from "../fractal/surface-opacity";
import type {
  SurfaceOpacityState,
  SurfaceOpacitySystem,
} from "../fractal/surface-opacity";
import {
  SPHEREFOLD_MID_MIN_R,
  SURFACE_FOLD_BEAM_WIDTH,
  SURFACE_FOLD_NONE,
  SURFACE_LENS_SWIRL,
  SYM_PLANE_CODE,
} from "../fractal/surface-de";
import { swirlLensShaderSource } from "../fractal/swirl-lens-shader";
import { inversionDistanceShaderSource } from "../fractal/inversion";
import {
  SPHERE_INVERSION_FOLD_DOMAIN,
  SPHERE_INVERSION_FOLD_EXHAUSTED,
  SPHERE_INVERSION_FOLD_POLE,
  SPHERE_INVERSION_MAX_DEPTH,
  SPHERE_INVERSION_STEP_SCALE,
  sphereInversionGenerationSlots,
  type SphereInversionTables,
} from "../fractal/sphere-inversion";
import {
  SPHERE_INVERSION_GLSL_COLOR_SLOTS as SURFACE_SPHERE_INVERSION_COLOR_SLOTS,
  SPHERE_INVERSION_GLSL_MAX_GENERATORS as SURFACE_SPHERE_INVERSION_MAX_GENERATORS,
  SPHERE_INVERSION_GLSL_MAX_SEED_MEMBERS as SURFACE_SPHERE_INVERSION_MAX_SEED_MEMBERS,
  SPHERE_INVERSION_GLSL_TABLE_ENTRIES as SURFACE_SPHERE_INVERSION_TABLE_ENTRIES,
  SPHERE_INVERSION_GPU_POLE_FLOOR,
  SPHERE_INVERSION_GPU_SLACK,
  packSphereInversionGpuTables,
  sphereInversionFitsFragmentArm,
} from "../fractal/surface-sphere-inversion-gpu";
import {
  SWIRL_BALLOON_STRIDE_TRANSITION,
  validatedSwirlLensRadius,
  validatedSwirlLensLipschitz,
} from "../fractal/swirl-lens";
import {
  LATTICE_PRESENTATION_RADIUS_MULT,
  latticePresentationCarrierSource,
} from "../fractal/lattice-march";
import {
  LATTICE_TILING_CODE,
  TILING_GROUP_INFO,
  isCanonicalResolvedLatticeTiling,
  isResolvedLatticeTiling,
  latticeFoldSource,
  tilingFoldSource,
  tilingGroupCode,
  tilingReflectionWalls,
  tilingSlabSource,
  type ResolvedFiniteTiling,
  type ResolvedLatticeTiling,
  type ResolvedTiling,
} from "../fractal/tiling";
import {
  BACKGROUND_SHAPE_GLSL,
  backgroundShapeSource,
} from "../fractal/background-shape";
import {
  SURFACE_FINISH_GLSL,
  surfaceFinishShadeSource,
} from "../fractal/surface-finish";
import { surfacePatternShadeSource } from "../fractal/surface-pattern-shade";
import {
  DEFAULT_FLOOR_PENTAGRID,
  PENTAGRID_FLOOR_GLSL,
  packFloorPentagridUniforms,
  pentagridDerived,
  pentagridFloorAlbedoSource,
  type FloorPentagrid,
} from "../fractal/pentagrid-floor";
import {
  CLASSIC_SURFACE_MATERIAL,
  surfaceMaterialLanes,
  surfaceMaterialOpticsLanes,
  type SurfaceMaterialSlots,
} from "../fractal/surface-material-wire";
import {
  DIELECTRIC_ANCHOR_ENVELOPE_REL,
  DIELECTRIC_CROSSING_EPS_REL,
  DIELECTRIC_DISTORTION_NORMAL_REL,
  DIELECTRIC_ENVIRONMENT_BOUND,
  DIELECTRIC_ERROR_BUDGET,
  DIELECTRIC_INITIAL_BRANCH_THETA,
  DIELECTRIC_MAX_STACK,
  DIELECTRIC_QUERY_MAX_STEPS,
  DIELECTRIC_REPLAY_PASSES,
  dielectricOpticsSource,
} from "../fractal/surface-dielectric";
import {
  SURFACE_GPU_TRANSPORT_COMPLETE,
  SURFACE_GPU_TRANSPORT_FAILURE_INSIDE_MISS,
  SURFACE_GPU_TRANSPORT_FAILURE_INTERFACES,
  SURFACE_GPU_TRANSPORT_FAILURE_PROCESSED,
  SURFACE_GPU_TRANSPORT_FAILURE_STACK,
  SURFACE_GPU_TRANSPORT_FAILURE_TRAVERSAL,
  SURFACE_GPU_TRANSPORT_INVALID,
  SURFACE_GPU_TRANSPORT_MAX_INTERFACES,
  SURFACE_GPU_TRANSPORT_MAX_PROCESSED_PATHS,
  SURFACE_GPU_TRANSPORT_MEMBERSHIP_BISECT_STEPS,
  SURFACE_GPU_TRANSPORT_PENDING,
  SURFACE_GPU_TRANSPORT_REASON_INVALID_INPUT,
  SURFACE_GPU_TRANSPORT_REASON_VISIT_CAP,
  SURFACE_GPU_TRANSPORT_RESIDUAL,
  SURFACE_GPU_TRANSPORT_SHADOW_STEPS,
  SURFACE_GPU_TRANSPORT_UNRESOLVED,
} from "../fractal/surface-de-gpu";
import type { ShapeTrap, Vec3 } from "../fractal/types";
import { DARK_BACKDROP, hexToRgb01 } from "./constants";
import { SURFACE_TRACE_EXHAUSTED_ALPHA } from "./surface-ray-census";
import { lightDirection } from "./voxel-material";
import {
  SURFACE_MAX_MAPS,
  SURFACE_MAX_RECORDS,
  escapeSystemWantPost,
  surfaceSystemProgramMismatch,
  surfaceSystemWants,
} from "./surface-system-program";
import type {
  SurfaceSystemProgram,
  SurfaceSystemWants,
} from "./surface-system-program";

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
 * `surfaceDEProbe` — a width-1 instantiation of the SAME descent template
 * (the WGSL twin's probe-width verdict ported to the fragment path; one
 * text, two names, so the bodies cannot drift). Taps light a hit the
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
 * Kept in its own module so `scene.ts` stays the
 * wiring layer: everything GLSL lives here, everything camera/frame lives
 * there (the scene sets `uCamPos`, `uInvProjView`, and `uPixelEps` per
 * frame).
 * GLSL3 because the DE needs dynamic loop bounds and non-constant
 * uniform-array indexing (ES 1.00 fragment shaders allow neither); Three
 * injects the built-in vertex attributes and matrix uniforms for GLSL3
 * ShaderMaterials automatically.
 */

/** Screen-space gradient the tracer paints on a miss — the same authored
 * sRGB stops as `scene.ts`'s `darkBackground` (both read `DARK_BACKDROP`), so
 * entering the mode doesn't visibly swap backdrops. Parsed with the pure
 * helper, not `new THREE.Color(hex)`: this module evaluates before scene.ts
 * disables ColorManagement, and the string constructor would linearize. */
const BG_TOP = new THREE.Vector3(...hexToRgb01(DARK_BACKDROP.top));
const BG_BOTTOM = new THREE.Vector3(...hexToRgb01(DARK_BACKDROP.bottom));

/** Whole-ray cap on empty-space-grid cell skips, SEPARATE from the
 * march-step budget. A skip is one NEAREST texel read — orders of
 * magnitude cheaper than the beam descent `uMarchSteps` exists to bound —
 * and the floors it steps by are deliberately conservative
 * (`surface-grid.ts`: DE at the cell center minus the cell half-diagonal),
 * so a ray threading gaps or grazing a face takes MANY of them where the
 * analytic march would take one large step. The grid's first cut charged
 * every skip against `uMarchSteps`, which SHRANK the march's reach exactly
 * on those rays — far or occlusion-threaded geometry dissolved into
 * per-pixel dropout speckle, worst wherever a view lined grazing faces up
 * (the one-sided erosion the bug's screenshots showed). Exhausting this
 * cap only falls through to the analytic step — never wrong, just slower.
 * 256 clears the worst whole-ray skip count measured across the erosion
 * pose sweeps (189, `scripts/erosion-repro.harness.ts`); doubling it
 * changed nothing measured. */
export const SURFACE_GRID_SKIP_CAP = 256;

/** The CPU schedule contract clamps a finite B prefix to five levels. The
 * root ball continues to use the classic uniforms; this is the number of
 * inner (depth 1..k) balls carried only by the resolved schedule arm. */
const SURFACE_MAX_SCHEDULE_DEPTH = 5;

/** Largest positive GLSL `int`, used as the wire sentinel for an unbounded
 * condensation depth band. JavaScript's MAX_SAFE_INTEGER would wrap through
 * WebGL's uniform1i conversion and disable the all-level default. */
export const SURFACE_CONDENSATION_GLSL_DEPTH_MAX = 0x7fffffff;

function condensationShapeDispatch(
  shapes: readonly ShapeSpec[],
  fourD: boolean,
): string {
  const fnPrefix = fourD ? "condensation4Sdf" : "condensationSdf";
  const dispatchName = fourD ? "condensation4ShapeSdf" : "condensationShapeSdf";
  const unique: ShapeSpec[] = [];
  const keys = new Map<string, number>();
  for (const shape of shapes) {
    const key = JSON.stringify(shape);
    if (!keys.has(key)) {
      keys.set(key, unique.length);
      unique.push(shape);
    }
  }
  const meshIds = shapeSpecsMeshIds(unique);
  const meshIndex = (id: MeshAssetId): number =>
    meshSdfAtlasShaderIndex(meshIds, id);
  const bodies = unique
    .map((shape, i) =>
      shapeSdfSource(shape, "glsl", `${fnPrefix}${i}`, { meshIndex }),
    )
    .join("\n");
  const choices = unique
    .map(
      (_, i) =>
        `${i === 0 ? "if" : "else if"} (shape == ${i}) return ${fnPrefix}${i}(q);`,
    )
    .join("\n  ");
  const meshHelper = meshIds.length > 0 ? `${shapeMeshSdfGlsl(meshIds)}\n` : "";
  return `${meshHelper}${bodies}\nfloat ${dispatchName}(int shape, vec3 q) {\n  ${choices}\n  return 1.0e30;\n}`;
}

/** GLSL implementation of shapes.ts's external
 * `shapeMeshSdf(catalogIndex, p)` call. There is ONE sampler and ONE manual
 * eight-texel trilinear body no matter how many authored parts reuse a mesh;
 * catalog-specific bounds, spacing and z slab are baked into the dispatch. */
function shapeMeshSdfGlsl(activeIds: readonly MeshAssetId[]): string {
  const atlas = activeMeshSdfAtlas(activeIds);
  const entries = atlas.entries
    .map((entry) => {
      const lo = entry.min.map(glslFloatLit).join(", ");
      const hi = entry.max.map(glslFloatLit).join(", ");
      return `  if (mesh == ${entry.shaderIndex}) return shapeMeshSdfSample(p, vec3(${lo}), vec3(${hi}), ${glslFloatLit(entry.cellSize)}, ${entry.zOffset}, ${entry.resolution});`;
    })
    .join("\n");
  return `uniform highp sampler3D uShapeMeshSdf;
float shapeMeshSdfSample(
  vec3 p,
  vec3 lo,
  vec3 hi,
  float cellSize,
  int zOffset,
  int resolution
) {
  vec3 g = (clamp(p, lo, hi) - lo) / cellSize;
  ivec3 i0 = ivec3(floor(g));
  ivec3 i1 = min(i0 + ivec3(1), ivec3(resolution - 1));
  vec3 f = g - vec3(i0);
  float v000 = texelFetch(uShapeMeshSdf, ivec3(i0.x, i0.y, zOffset + i0.z), 0).r;
  float v100 = texelFetch(uShapeMeshSdf, ivec3(i1.x, i0.y, zOffset + i0.z), 0).r;
  float v010 = texelFetch(uShapeMeshSdf, ivec3(i0.x, i1.y, zOffset + i0.z), 0).r;
  float v110 = texelFetch(uShapeMeshSdf, ivec3(i1.x, i1.y, zOffset + i0.z), 0).r;
  float v001 = texelFetch(uShapeMeshSdf, ivec3(i0.x, i0.y, zOffset + i1.z), 0).r;
  float v101 = texelFetch(uShapeMeshSdf, ivec3(i1.x, i0.y, zOffset + i1.z), 0).r;
  float v011 = texelFetch(uShapeMeshSdf, ivec3(i0.x, i1.y, zOffset + i1.z), 0).r;
  float v111 = texelFetch(uShapeMeshSdf, ivec3(i1.x, i1.y, zOffset + i1.z), 0).r;
  float interpolated = mix(
    mix(mix(v000, v100, f.x), mix(v010, v110, f.x), f.y),
    mix(mix(v001, v101, f.x), mix(v011, v111, f.x), f.y),
    f.z
  );
  vec3 outside = max(max(lo - p, p - hi), vec3(0.0));
  float boxDistance = length(outside);
  return boxDistance > 0.0 ? max(interpolated, boxDistance) : interpolated;
}
float shapeMeshSdf(int mesh, vec3 p) {
${entries}
  return 1.0e30;
}`;
}

const SURFACE_VERTEX = /* glsl */ `
  out vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/**
 * Default frontier width of the fold shading-probe descent (the WebGL port
 * of the compute twin's probe-width verdict): the value-form DE the
 * shading taps ride (normal gradient, penumbra shadow, ambient occlusion —
 * taps LIGHT a hit the full-width march already certified, never decide
 * geometry) runs a width-1 greedy descent instead of the FOLD_W frontier.
 * Width 1 is the old greedy descent the oracle keeps for tests — known to
 * overshoot, which reads as a slight lightening of deep-crease shadow/AO
 * and which the probe-width A/B measured as eyeball-identical frames at
 * 23.8x cheaper shading on the compute twin.
 */
export const SURFACE_SHADE_DE_WIDTH = 1;

/** `?surfshadewidth=N` (1..SURFACE_FOLD_BEAM_WIDTH) overrides the shipped
 * probe width for A/B runs, read once at module load like scene.ts's
 * `?surfperf`. N equal to the beam width DISABLES the probe and reproduces
 * the pre-probe fragment source byte for byte — the WGSL
 * twin's A/A discipline (equal widths emit identical source). */
function resolveShadeDeWidth(): number {
  if (typeof window === "undefined") return SURFACE_SHADE_DE_WIDTH;
  const raw = new URLSearchParams(window.location.search).get("surfshadewidth");
  if (raw === null) return SURFACE_SHADE_DE_WIDTH;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= SURFACE_FOLD_BEAM_WIDTH
    ? n
    : SURFACE_SHADE_DE_WIDTH;
}

/**
 * The fold-frontier descent body (the pure-fold branch sweep through its
 * branch-and-bound) as ONE template instantiated twice, mirroring
 * surface-de-gpu.ts's surfaceDEProbe derivation: the public `surfaceDE` at
 * width FOLD_W, plus (when the shade width differs) a `surfaceDEProbe`
 * copy at {@link SURFACE_SHADE_DE_WIDTH}. One text, two names: the bodies
 * cannot drift. Unlike the WGSL twin's module-scope frontier, the arrays
 * here are function-local, so the instances share scratch names safely and
 * only the function name and width vary.
 */
const foldDescentGlsl = (fnName: string, width: string): string =>
  `  float ${fnName}(vec3 p, float cutoff) {
    vec3 q = uFinalInvM * p + uFinalInvT;
    float startR = length(q - uBoundCenter);
    float sphereBound = startR - uBoundingRadius;
    float best = 1e30;
    // The oracle's bailBelow: -1e30 disables the test.
    float bailBelow =
      (cutoff > 0.0 && sphereBound * uFinalSigmaMin < cutoff) ? cutoff : -1e30;
    // The frontier (the oracle's fc* scratch): point, scale, floor and
    // selection radius per live chain.
    vec3 fcQ[${width}];
    float fcScale[${width}];
    float fcFloor[${width}];
    float fcR[${width}];
#if SURFACE_CHAOS
    int fcState[${width}];
#endif
    int chainCount = 1;
    fcQ[0] = q;
    fcScale[0] = 1.0;
    fcFloor[0] = 0.0;
    fcR[0] = startR;
#if SURFACE_CHAOS
    fcState[0] = -1;
#endif
    // Next-level kept tuples — UNSORTED, worst slot tracked by rescan
    // (the oracle's fn* scratch; see its insertion comment — Mesa dies on
    // the sorted insert-shift chains, one indexed write + a fixed-bound
    // read-only scan compiles).
    float fnKey[${width}];
    vec3 fnQ[${width}];
    float fnScale[${width}];
    float fnFloor[${width}];
    float fnR[${width}];
    float fnCert[${width}];
#if SURFACE_CHAOS
    int fnState[${width}];
#endif
#if SURFACE_CONDENSATION
    bool bandEnded = false;
#endif
    for (int depth = 0; depth < uMaxDepth; depth++) {
      if (chainCount == 0) {
        break;
      }
#if SURFACE_SCHEDULE
      vec4 childBound = surfaceLevelBound(depth + 1);
      float childEscape = surfaceLevelEscape(depth + 1);
      int mapBegin = surfaceLevelMapBegin(depth);
      int mapEnd = surfaceLevelMapEnd(depth);
      int symOrder = surfaceLevelSymOrder(depth);
#endif
#if SURFACE_CONDENSATION
      for (int c = 0; c < chainCount; c++) {
        condensationFold(
          fcQ[c],
          fcScale[c],
          depth
#if SURFACE_CHAOS
          , fcState[c]
#endif
          , best
        );
      }
      if (best <= sphereBound || best * uFinalSigmaMin < bailBelow) {
        return max(best, sphereBound) * uFinalSigmaMin;
      }
      bool futureCondensation = condensationFutureAfterChild(depth, uMapCount);
      // THE BAND'S LAST LEVEL (the affine body's rule): no descendant of
      // this level's children can hold an enabled C0, and each child's own
      // C0 folded as it was generated below. Every other term this level
      // could fold — the candidate's ball certificate, the mid branch's
      // shell bound, an evicted chain's drop floor, the depth-cap terminal
      // — speaks for the PLAIN attractor (ball and region certificates
      // alike bound where pieces of EVERY level live), which drew a finite
      // band's phantom attractor surfaces. They are gated, the frontier
      // swap still runs, and the loop ends with this level.
      bool lastLevel = uMapCount > 0 && !futureCondensation;
#else
      bool lastLevel = false;
#endif
      int keptCount = 0;
      float fnWorstKey = -1e30;
      int fnWorstIdx = 0;
      for (int c = 0; c < chainCount; c++) {
        float pScale = fcScale[c];
        float pFloor = fcFloor[c];
        vec3 sQ = fcQ[c];
#if SURFACE_CHAOS
        int pState = fcState[c];
#endif
#if SURFACE_SCHEDULE
        for (int k = 0; k < symOrder; k++) {
#else
        for (int k = 0; k < uSymOrder; k++) {
#endif
          if (k > 0) {
            sQ = stepSector(sQ);
          }
#if SURFACE_SCHEDULE
          for (int j = mapBegin; j < mapEnd; j++) {
#else
          for (int j = 0; j < uMapCount; j++) {
#endif
#if SURFACE_HIDDEN
            if (surfaceRootHides(j, depth)) continue;
#endif
#if SURFACE_CHAOS
            int childState = surfaceChaosChildState(depth, j);
            if (!surfaceChaosAllows(pState, childState)) continue;
#endif
            vec4 fp = uFoldParams[j];
            int kind = int(fp.x);
            int branchCount =
              kind == 0 ? 1 : (kind == 1 ? 27 : (kind == 2 ? 3 : 81));
            float absW = fp.z / uSigmaMin[j];
#if SURFACE_POST
            float postSigmaMin = uFoldRadii[j].w;
#endif
            FoldRadii fr = foldRadiiOf(uFoldRadii[j].xyz);
#if SURFACE_POST
            // The un-post stage sits between the sector sweep and branch
            // machinery. The compile-time off arm keeps the historic sQ
            // expressions byte-for-byte and pays no map-post block.
            vec3 postQ = applyMapPost(j, sQ);
#endif
            // Branch-and-bound stage 2 is deliberately CPU-ONLY. The
            // oracle's branch-and-bound skips (descendFold) are VALUE
            // no-ops, so this mirror computes identical values without them
            // — and every GLSL encoding tried (full dual-bound, dir-form
            // only, uniform-array data, in-shader-derived data) pushed this
            // variant's already-critical Mesa/Iris LINK over the browser
            // watchdog cliff: sessions died at entry with the
            // VALIDATE_STATUS-false/empty-log reset debris (stage 1 alone
            // links and runs clean — bisected commit by commit on the real
            // driver). The trade is measured: the width sweep shows this
            // kernel OCCUPANCY-bound (superlinear in frontier width; ALU
            // cuts bought ~14% at equal width), so the skip's GPU value is
            // small, while its CPU value (grid builds, oracle consumers:
            // 75x fewer transforms/call) is kept in full.
            vec3 u = vec3(0.0);
            float ru = 0.0;
            vec3 pre0 = vec3(0.0);
            vec3 pre1 = vec3(0.0);
            vec3 pre2 = vec3(0.0);
            vec3 dUp = vec3(0.0);
            vec3 dDn = vec3(0.0);
            vec3 v = vec3(0.0);
            float sfSigma = 1.0;
            float sfRd = 0.0;
            if (kind != 0) {
#if SURFACE_POST
              u = postQ * fp.y;
#else
              u = sQ * fp.y;
#endif
              if (kind == 1) {
                pre0 = u;
                pre1 = fr.wall2 - u;
                pre2 = -fr.wall2 - u;
                dUp = max(u - fr.wall, 0.0);
                dDn = max(-fr.wall - u, 0.0);
              } else {
                ru = length(u);
              }
            }
            for (int b = 0; b < branchCount; b++) {
              vec3 img;
              float branchSigma;
              // The candidate's floor is knowable BEFORE the child
              // transform (stage 1: branchRd needs only the branch
              // decode), so the floor-vs-best prune runs first and only
              // surviving branches pay the inverse application — the
              // oracle's exact order.
              float candFloor = pFloor;
              if (kind == 0) {
                if (candFloor > 0.0 && candFloor >= best) {
                  continue;
                }
#if SURFACE_POST
                img = uInvM[j] * postQ + uInvT[j];
#else
                img = uInvM[j] * sQ + uInvT[j];
#endif
                branchSigma = uSigmaMin[j];
              } else {
                float branchRd;
                if (kind == 2 || (kind == 3 && b % 27 == 0)) {
                  // (Re)compute the spherefold branch this b enters, with
                  // its distance to the branch's OUTPUT region.
                  int s = kind == 2 ? b : b / 27;
                  if (s == 0) {
                    v = u;
                    sfSigma = 1.0;
                    sfRd = max(fr.fixedR - ru, 0.0);
                  } else if (s == 1) {
                    v = fr.innerScale * u;
                    sfSigma = fr.innerSigma;
                    sfRd = max(ru - fr.outputR, 0.0);
                  } else {
                    if (ru < fr.midMinR) {
                      // f32 overflow guard: fold the unit-shell bound
                      // (~pScale * |w|, never a near-zero ghost term) and
                      // skip the branch + its box expansion. At the band's
                      // last level the shell bound speaks for out-of-band
                      // content only (the branch produces no candidate, and
                      // one it would is at radius fR²/|u| — far outside
                      // every C0's ball), so the fold is skipped with it.
#if SURFACE_POST
                      float shellCert =
                        pScale * absW * postSigmaMin * (fr.fixedR - ru);
#else
                      float shellCert = pScale * absW * (fr.fixedR - ru);
#endif
                      shellCert = max(shellCert, pFloor);
#if SURFACE_CONDENSATION
                      if (!lastLevel)
#endif
                      {
                        if (shellCert < best) {
                          best = shellCert;
                          if (
                            best <= sphereBound ||
                            best * uFinalSigmaMin < bailBelow
                          ) {
                            return max(best, sphereBound) * uFinalSigmaMin;
                          }
                        }
                      }
                      if (kind == 3) {
                        b += 26;
                      }
                      continue;
                    }
                    float invR2 = fr.fixedR2 / (ru * ru);
                    v = u * invR2;
                    sfSigma = ru * fr.invFixedR;
                    sfRd = max(max(fr.fixedR - ru, ru - fr.outputR), 0.0);
                  }
                  if (kind == 3) {
                    pre0 = v;
                    pre1 = fr.wall2 - v;
                    pre2 = -fr.wall2 - v;
                    dUp = max(v - fr.wall, 0.0);
                    dDn = max(-fr.wall - v, 0.0);
                  }
                }
                vec3 pre;
                if (kind == 2) {
                  pre = v;
                  branchRd = sfRd;
                } else {
                  // Box branch decode: per-axis preimage selectors, x
                  // fastest (b = selX + 3*selY + 9*selZ).
                  int bb = kind == 1 ? b : b % 27;
                  int selX = bb % 3;
                  int selY = (bb / 3) % 3;
                  int selZ = bb / 9;
                  pre = vec3(
                    selX == 0 ? pre0.x : (selX == 1 ? pre1.x : pre2.x),
                    selY == 0 ? pre0.y : (selY == 1 ? pre1.y : pre2.y),
                    selZ == 0 ? pre0.z : (selZ == 1 ? pre1.z : pre2.z)
                  );
                  vec3 dd = vec3(
                    selX == 0 ? max(dUp.x, dDn.x) : (selX == 1 ? dUp.x : dDn.x),
                    selY == 0 ? max(dUp.y, dDn.y) : (selY == 1 ? dUp.y : dDn.y),
                    selZ == 0 ? max(dUp.z, dDn.z) : (selZ == 1 ? dUp.z : dDn.z)
                  );
                  float boxRd = length(dd);
                  branchRd = kind == 1 ? boxRd : max(sfRd, sfSigma * boxRd);
                }
                if (branchRd > 0.0) {
#if SURFACE_POST
                  candFloor = max(
                    candFloor,
                    pScale * absW * postSigmaMin * branchRd
                  );
#else
                  candFloor = max(candFloor, pScale * absW * branchRd);
#endif
                }
                // Floor-vs-best prune: the subtree's every fold is >= its
                // floor, which already cannot advance the min. Pruned
                // branches never reach the inverse application below.
                if (candFloor > 0.0 && candFloor >= best) {
                  continue;
                }
                img = uInvM[j] * pre + uInvT[j];
                branchSigma = fp.z * sfSigma;
              }
#if SURFACE_SCHEDULE
              float r = length(img - childBound.xyz);
#else
              float r = length(img - uBoundCenter);
#endif
              float childScale = pScale * branchSigma;
#if SURFACE_CONDENSATION
              condensationFold(
                img,
                childScale,
                depth + 1
#if SURFACE_CHAOS
                , childState
#endif
                , best
              );
#endif
#if SURFACE_SCHEDULE
              float key = pScale * (r - childBound.w);
#else
              float key = pScale * (r - uBoundingRadius);
#endif
              if (candFloor > 0.0 && candFloor > key) {
                key = candFloor;
              }
#if SURFACE_SCHEDULE
              float cert = childScale * (r - childBound.w);
#else
              float cert = childScale * (r - uBoundingRadius);
#endif
              if (candFloor > 0.0 && candFloor > cert) {
                cert = candFloor;
              }
#if SURFACE_CONDENSATION
              // The candidate's ball certificate — the affine body's
              // last-level rule: at the band's last level it would bound
              // the plain attractor, so it folds nothing (the escape fold
              // below and the out-of-sphere eviction fold become no-ops).
              if (lastLevel) {
                cert = 1e30;
              }
#endif
              // Past the escape radius deeper refinement cannot improve
              // the min: fold the (floor-raised) certificate plain.
#if SURFACE_SCHEDULE
              if (r > childEscape) {
#else
              if (r > uEscapeRadius) {
#endif
                if (cert < best) {
                  best = cert;
                  if (
                    best <= sphereBound ||
                    best * uFinalSigmaMin < bailBelow
                  ) {
                    return max(best, sphereBound) * uFinalSigmaMin;
                  }
                }
                continue;
              }
              // Frontier insertion: unsorted storage, worst-slot replace
              // (the oracle's structure, term for term). Whatever leaves
              // the kept set folds plain: escaped tuples their
              // (floor-raised) certificate, in-sphere tuples their floor
              // — the drop-fold rule.
              float evR = 0.0;
              float evCert = 0.0;
              float evFloor = 0.0;
#if SURFACE_CONDENSATION
              // The newcomer, unless it displaces a kept piece below.
              vec3 evQ = img;
              float evScale = childScale;
#if SURFACE_CHAOS
              int evState = childState;
#else
              int evState = -1;
#endif
#endif
              bool evHas = false;
              if (keptCount == ${width} && key >= fnWorstKey) {
                evR = r;
                evCert = cert;
                evFloor = candFloor;
                evHas = true;
              } else {
                int slot;
                if (keptCount == ${width}) {
                  slot = fnWorstIdx;
                  evR = fnR[slot];
                  evCert = fnCert[slot];
                  evFloor = fnFloor[slot];
#if SURFACE_CONDENSATION
                  evQ = fnQ[slot];
                  evScale = fnScale[slot];
#if SURFACE_CHAOS
                  evState = fnState[slot];
#endif
#endif
                  evHas = true;
                } else {
                  slot = keptCount;
                  keptCount++;
                }
                fnKey[slot] = key;
                fnQ[slot] = img;
                fnScale[slot] = childScale;
                fnFloor[slot] = candFloor;
                fnR[slot] = r;
                fnCert[slot] = cert;
#if SURFACE_CHAOS
                fnState[slot] = childState;
#endif
                // Recompute the worst kept key once the frontier is full
                // — a fixed-bound scan of reads, first max wins.
                if (keptCount == ${width}) {
                  fnWorstKey = -1e30;
                  fnWorstIdx = 0;
                  for (int s2 = 0; s2 < ${width}; s2++) {
                    if (fnKey[s2] > fnWorstKey) {
                      fnWorstKey = fnKey[s2];
                      fnWorstIdx = s2;
                    }
                  }
                }
              }
              if (evHas) {
#if SURFACE_SCHEDULE
                if (evR > childBound.w) {
#else
                if (evR > uBoundingRadius) {
#endif
                  if (evCert < best) {
                    best = evCert;
                    if (
                      best <= sphereBound ||
                      best * uFinalSigmaMin < bailBelow
                    ) {
                      return max(best, sphereBound) * uFinalSigmaMin;
                    }
                  }
#if SURFACE_CONDENSATION
                } else if (
                  futureCondensation && !condensationBandOpenAtNextDepth(depth)
                ) {
                  // The evicted in-ball terminal, gated like the affine
                  // arms (the evicted-subtree terminal gate, which this
                  // arm had missed): once
                  // the band is open at the candidate's own level its C0
                  // term has already been folded and the enclosure ball
                  // must not double as a hit. One level short of the
                  // band's opening the stamp expansion folds the first
                  // enabled stamps' real terms instead.
                  condensationExpandStamps(
                    evQ, evScale, evR, evState, evFloor, depth, best
                  );
                  if (
                    best <= sphereBound ||
                    best * uFinalSigmaMin < bailBelow
                  ) {
                    return max(best, sphereBound) * uFinalSigmaMin;
                  }
#endif
                } else if (
#if SURFACE_CONDENSATION
                  // The drop-fold rule — gated at the band's last level
                  // like every other non-C0 term: the floor is a valid
                  // bound for the subtree's pieces at ANY level, so near
                  // out-of-band content it reads small and fabricates the
                  // phantom the last-level rule removes.
                  !lastLevel &&
#endif
                  evFloor > 0.0 &&
                  evFloor < best
                ) {
                  best = evFloor;
                  if (
                    best <= sphereBound ||
                    best * uFinalSigmaMin < bailBelow
                  ) {
                    return max(best, sphereBound) * uFinalSigmaMin;
                  }
                }
              }
            }
          }
        }
      }
      // The kept tuples become the next frontier.
      for (int i = 0; i < keptCount; i++) {
        fcQ[i] = fnQ[i];
        fcScale[i] = fnScale[i];
        fcFloor[i] = fnFloor[i];
        fcR[i] = fnR[i];
#if SURFACE_CHAOS
        fcState[i] = fnState[i];
#endif
      }
      chainCount = keptCount;
#if SURFACE_CONDENSATION
      // THE BAND ENDS HERE (the affine body's break): every level below
      // this one holds out-of-band content only, so the kept frontier
      // would never reach a term the band displays.
      if (lastLevel) {
        bandEnded = true;
        break;
      }
#endif
    }
    // Floor-raised KIFS terminals for every chain alive at the depth cap:
    // a floor-0 chain is a true preimage orbit (its negative terminal is
    // the hit signal), a strayed chain folds its certified positive floor.
    // A band that ENDED the descent leaves nothing below its chains: their
    // ball terminal would be the plain attractor's hit signal (the phantom
    // the last-level rule removes), so it folds only at a real depth cap —
    // the affine body's !bandEnded asymmetry, with the condensation terms
    // kept (they are +Infinity outside the band, no-ops either way).
    for (int c = 0; c < chainCount; c++) {
#if SURFACE_CONDENSATION
      condensationFold(
        fcQ[c],
        fcScale[c],
        uMaxDepth
#if SURFACE_CHAOS
        , fcState[c]
#endif
        , best
      );
#endif
#if SURFACE_CONDENSATION
      if (!bandEnded)
#endif
      {
#if SURFACE_SCHEDULE
        float terminal = fcScale[c] * (fcR[c] - surfaceLevelBound(uMaxDepth).w);
#else
        float terminal = fcScale[c] * (fcR[c] - uBoundingRadius);
#endif
        if (fcFloor[c] > 0.0 && fcFloor[c] > terminal) {
          terminal = fcFloor[c];
        }
        best = min(best, terminal);
      }
    }
    return max(best, sphereBound) * uFinalSigmaMin;
  }`;

/** Strip `//` comments, blank lines and indentation (GLSL has no string
 * literals to confuse this, and the probe body carries no preprocessor
 * directives that would need column 0 to themselves). The probe instance
 * ships stripped because fragment SOURCE SIZE is what Mesa's fold link
 * prices (see resolveVariantArms: ~68KB links in ~25s, ~80KB crashed) —
 * the public instance keeps its commentary and its exact shipped bytes. */
const stripGlslComments = (glsl: string): string =>
  glsl
    .split("\n")
    .map((line) => {
      const ix = line.indexOf("//");
      return (ix === -1 ? line : line.slice(0, ix)).trim();
    })
    .filter((line) => line.length > 0)
    .join("\n");

/** Whole-source stripper: block comments first (the uniform docs), then
 * {@link stripGlslComments}'s line-comment/blank/indent pass. BORN for the
 * ground-plane variants — the plane arm's text pushed the shared
 * fold/affine source past the measured Mesa crash cliff, and raw SOURCE
 * size is what that compiler prices, comments included (see
 * resolveVariantArms) — and GENERALIZED to the size rule at
 * {@link SURFACE_GLSL_STRIP_BYTES}, which is what a reader has to know
 * before believing the rest of this comment: it runs for every DESCENT
 * variant today, floor or no floor, because every one of them resolves
 * past the threshold. Stripping emits the identical token stream, and the
 * plane variants were NEW programs with no shipped-bytes baseline to
 * preserve — the probe instance's exact precedent, one level up. The arms
 * that stay UNDER the threshold are the ones that keep their commentary
 * verbatim: escape, bulb, and the 4D tracer's plain arm.
 * Driver-side `#` directives survive (they are not comments; leading
 * whitespace before `#` was
 * legal anyway and the trim leaves them at column 0). */
function stripGlslSource(glsl: string): string {
  return stripGlslComments(glsl.replace(/\/\*[\s\S]*?\*\//g, ""));
}

/**
 * The 3D fragment arm's block caps and their capacity arithmetic live in
 * `fractal/surface-sphere-inversion-gpu.ts`, beside the table wire they size
 * and the WGSL kernel's own cap, because `surface-eligibility.ts` has to read
 * them to decide whether a construction has a WebGL fallback at all and it
 * imports only pure modules. Re-exported here under the arm's own names for
 * the source below and its tests.
 */
export {
  SURFACE_SPHERE_INVERSION_COLOR_SLOTS,
  SURFACE_SPHERE_INVERSION_MAX_GENERATORS,
  SURFACE_SPHERE_INVERSION_MAX_SEED_MEMBERS,
  SURFACE_SPHERE_INVERSION_TABLE_ENTRIES,
  sphereInversionFitsFragmentArm,
};

/** The WGSL kernel's acceptance clamp (`packSphereInversionGpuParams`'
 * `max(R·hitFloor, slack)`) in the fragment tracer's form: the hit floor is
 * a multiple of `uBoundingRadius`, so it may never read below
 * `slack / R`, or a zoomed-in ray stalls where the slack zeroes the bound. */
export function sphereInversionHitFloor(
  hitFloor: number,
  boundingRadius: number,
): number {
  return Math.max(hitFloor, SPHERE_INVERSION_GPU_SLACK / boundingRadius);
}

/**
 * SURFACE_SPHERE_INVERSION: the sphere-inversion seed orbit's 3D fragment
 * arm — `surface-sphere-inversion-gpu.ts`'s WGSL `siEstimate` in GLSL,
 * statement for statement (a test normalizes the two dialects and compares
 * them token for token), so it carries the same four recorded departures
 * from the CPU oracle: the unit-arrangement radial reject + nearest-centre
 * search, the absolute f32 slack, the `2^-20·r` pole floor, and the ignored
 * cutoff. The tables are that module's deduplicated wire, packed unchanged
 * into a std140 block. Replaces the descent bodies wholesale, so it is an
 * ALTERNATIVE to the escape, bulb, lens and balloon arms.
 */
const sphereInversionArmGlsl = (): string => /* glsl */ `
  /** The table wire (packSphereInversionGpuTables, 3D: one (c.xyz, ±r)
   * vec4 per generalized ball — generators, seed members, then per
   * generator its seed images and gap balls) and the per-generation
   * "By Transform" colours. A block, not default uniforms: 218 vec4 would
   * blow WebGL2's guaranteed 224 fragment uniform vectors on their own. */
  layout(std140) uniform SurfaceSphereInv3 {
    vec4 uSiTable[${SURFACE_SPHERE_INVERSION_TABLE_ENTRIES}];
    vec4 uSiColor[${SURFACE_SPHERE_INVERSION_COLOR_SLOTS}];
  };
  /** (n, s, D, s + n - 1). */
  uniform ivec4 uSiCounts;
  /** (shared generator radius, its square, pole floor², slack). */
  uniform vec4 uSiRadii;
  /** 1 when the tables are a unit arrangement (the nearest-centre search). */
  uniform int uSiUnit;

  ${inversionDistanceShaderSource("glsl")}

  struct SiResult {
    float d;
    vec3 x;
    int k;
    int status;
    int parent;
    int first;
    int termJ;
    int termGap;
    float ring;
  };

  vec3 siCenter(int i) {
    return uSiTable[i].xyz;
  }

  // Signed radius: the member's sign rides the radius lane.
  float siRadius(int i) {
    return uSiTable[i].w;
  }

  float siMember(vec3 x, int i) {
    float rs = siRadius(i);
    float v = length(x - siCenter(i)) - abs(rs);
    return (rs < 0.0 ? -v : v);
  }

  // sphere-inversion-de.ts's evaluate3 in f32, cutoff ignored.
  SiResult siEstimate(vec3 q) {
    int n = uSiCounts.x;
    int s = uSiCounts.y;
    int depth = uSiCounts.z;
    int stride = uSiCounts.w;
    float slack = uSiRadii.w;
    vec3 x = q;
    int k = 0;
    int parent = -1;
    int first = -1;
    int status = ${SPHERE_INVERSION_FOLD_DOMAIN};
    float foldR[${SPHERE_INVERSION_MAX_DEPTH}];
    float foldR2[${SPHERE_INVERSION_MAX_DEPTH}];
    float ring = 1.0;
    // THE FOLD: each pass breaks or spends one inversion of the D budget.
    for (int it = 0; it <= ${SPHERE_INVERSION_MAX_DEPTH}; it++) {
      int found = -1;
      float foundD2 = 0.0;
      if (uSiUnit != 0) {
        if (abs(length(x) - 1.0) < uSiRadii.x + slack) {
          float bestDot = -3.0e38;
          int bestJ = -1;
          for (int j = 0; j < n; j++) {
            if (j == parent) {
              continue;
            }
            float dd = dot(x, siCenter(j));
            if (dd > bestDot) {
              bestDot = dd;
              bestJ = j;
            }
          }
          if (bestJ >= 0) {
            vec3 dv = x - siCenter(bestJ);
            float d2 = dot(dv, dv);
            float rj = siRadius(bestJ);
            if (d2 < rj * rj) {
              found = bestJ;
              foundD2 = d2;
            }
          }
        }
      } else {
        for (int j = 0; j < n; j++) {
          if (j == parent) {
            continue;
          }
          vec3 dv = x - siCenter(j);
          float d2 = dot(dv, dv);
          float rj = siRadius(j);
          if (d2 < rj * rj) {
            found = j;
            foundD2 = d2;
            break;
          }
        }
      }
      if (found < 0) {
        break;
      }
      if (k == depth) {
        status = ${SPHERE_INVERSION_FOLD_EXHAUSTED};
        break;
      }
      vec3 c = siCenter(found);
      float rf = siRadius(found);
      float r2 = rf * rf;
      if (foundD2 <= uSiRadii.z * r2) {
        status = ${SPHERE_INVERSION_FOLD_POLE};
        break;
      }
      x = c + (r2 / foundD2) * (x - c);
      foldR[k] = sqrt(foundD2);
      foldR2[k] = r2;
      ring = min(ring, foldR[k] / rf);
      if (k == 0) {
        first = found;
      }
      k++;
      parent = found;
    }
    SiResult res = SiResult(0.0, x, k, status, parent, first, -1, -1, ring);
    if (status == ${SPHERE_INVERSION_FOLD_POLE}) {
      return res;
    }
    int m = depth - k;
    // THE COVER: the folded seed, then each admissible generator's one-step
    // copy and depth-2 gap balls in one pass over the deduplicated wire.
    float best = -3.0e38;
    for (int i = 0; i < s; i++) {
      best = max(best, siMember(x, n + i));
    }
    float gd[${SURFACE_SPHERE_INVERSION_MAX_GENERATORS}];
    for (int i = 0; i < n; i++) {
      float di = length(x - siCenter(i));
      gd[i] = di;
      best = max(best, siRadius(i) - di);
    }
    int termJ = -1;
    int termGap = -1;
    if (best > 0.0) {
      for (int j = 0; j < n; j++) {
        bool isParent = j == parent;
        if (!isParent && m < 1) {
          continue;
        }
        float rj = siRadius(j);
        if (gd[j] - rj >= best) {
          continue;
        }
        int base = n + s + j * stride;
        float copy = gd[j] - rj;
        for (int i = 0; i < s; i++) {
          copy = max(copy, siMember(x, base + i));
        }
        float minGap = 3.0e38;
        int gapArg = 0;
        for (int i = 0; i + 1 < n; i++) {
          int e = base + s + i;
          float v = length(x - siCenter(e)) - siRadius(e);
          if (v < minGap) {
            minGap = v;
            gapArg = i;
          }
        }
        copy = max(copy, -minGap);
        if (copy < best) {
          best = copy;
          termJ = j;
          termGap = -1;
        }
        if (best <= 0.0) {
          break;
        }
        if ((isParent || m >= 2) && minGap < best) {
          best = minGap;
          termJ = j;
          termGap = gapArg;
        }
      }
    }
    // THE TRANSPORT, innermost first, then the absolute f32 slack. A return
    // <= 0 is the folded member signal, untransported, as on the CPU.
    float v = best;
    if (best > 0.0) {
      for (int i = k; i > 0; i--) {
        v = inversionDistanceLowerBound(foldR[i - 1], foldR2[i - 1], v);
      }
      v = max(0.0, v - slack);
    }
    res.d = v;
    res.termJ = termJ;
    res.termGap = termGap;
    return res;
  }

  // The winning term's word length (GENERATION).
  int siGeneration(SiResult res) {
    if (res.termJ < 0) {
      return res.k;
    }
    if (res.termGap < 0) {
      return res.k + 1;
    }
    return res.k + 2;
  }

  // The binding seed member of the winning intersection, else -1.
  int siSeedMember(SiResult res) {
    if (res.status == ${SPHERE_INVERSION_FOLD_POLE} || res.termGap >= 0) {
      return -1;
    }
    int n = uSiCounts.x;
    int s = uSiCounts.y;
    vec3 x = res.x;
    int seedBase = n;
    float rest = -3.0e38;
    if (res.termJ < 0) {
      for (int i = 0; i < n; i++) {
        rest = max(rest, siRadius(i) - length(x - siCenter(i)));
      }
    } else {
      int j = res.termJ;
      seedBase = n + s + j * uSiCounts.w;
      rest = length(x - siCenter(j)) - siRadius(j);
      for (int i = 0; i + 1 < n; i++) {
        int e = seedBase + s + i;
        rest = max(rest, siRadius(e) - length(x - siCenter(e)));
      }
    }
    float seedMax = -3.0e38;
    int seedArg = -1;
    for (int i = 0; i < s; i++) {
      float v = siMember(x, seedBase + i);
      if (v > seedMax) {
        seedMax = v;
        seedArg = i;
      }
    }
    return (seedMax >= rest ? seedArg : -1);
  }

  float surfaceDE(vec3 p, float cutoff) {
    return siEstimate(p).d;
  }

  float surfaceDE(vec3 p) {
    return siEstimate(p).d;
  }

  /** Hit-shading overload, the WGSL core's surfaceDEHitInfo: firstChoice is
   * the GENERATION (main() colours it from uSiColor), trap = generation over
   * D + 2, rings = the fold's closest normalized radial approach, sheets =
   * the binding seed member (0 for a wall, gap ball or pole). */
  float surfaceDE(
    vec3 p,
    out int firstChoice,
    out float trap,
    out float rings,
    out float sheets
  ) {
    SiResult res = siEstimate(p);
    int generation = siGeneration(res);
    int member = siSeedMember(res);
    firstChoice = generation;
    trap = clamp(float(generation) / float(uSiCounts.z + 2), 0.0, 1.0);
    rings = clamp(res.ring, 0.0, 1.0);
    sheets = member < 0 ? 0.0 : float(member + 1) / float(uSiCounts.y + 1);
    return res.d;
  }
`;

/** The probe instance, emitted only when the width differs from
 * the beam's and only into the NON-lens source: its taps keep full-width
 * cores through the public wrapper, and the compute probe-width verdict
 * never covered lenses (the twin renders no foldFinal systems).
 *
 * A THIRD reason this exclusion used to give has RETIRED, and is written
 * out so nobody reinstates it: that the lens source "already sits at the
 * Mesa cliff". It does not. The lens variant resolves past
 * {@link SURFACE_GLSL_STRIP_BYTES} and therefore reaches the driver
 * STRIPPED, at about a third of its resolved size — measured 86223 B
 * resolved against 28958 B emitted, where the cliff is ~80KB of EMITTED
 * source. The argument was sound when it was written, before the strip
 * became a size rule; reinstating one needs a fresh measurement of the
 * emitted source, which is the only size Mesa ever walks. Comments are
 * stripped in this body for the reason they always were — it is spliced
 * INTO another variant's source and has no shipped-bytes baseline of its
 * own, the precedent {@link stripGlslSource} later generalized. */
const foldProbeGlsl = (shadeDeWidth: number): string =>
  shadeDeWidth === SURFACE_FOLD_BEAM_WIDTH
    ? ""
    : `
#if SURFACE_FOLD_LENS
#else
${stripGlslComments(foldDescentGlsl("surfaceDEProbe", String(shadeDeWidth)))}
#endif`;

/** The value form the shading taps call, routed per the probe rule (probe
 * under SURFACE_FOLDS, full descent elsewhere) — or the pre-probe text
 * verbatim when the probe is disabled. */
const foldValueFormGlsl = (shadeDeWidth: number): string =>
  shadeDeWidth === SURFACE_FOLD_BEAM_WIDTH
    ? `  /** Value form: the full descent, no early-out — every caller that needs
   * the DISTANCE rather than a hit decision (normal taps, shadow rays,
   * occlusion probes) goes through here, exactly as they pass the oracle
   * its default cutoff of 0. */
  float surfaceDE(vec3 p) {
    return surfaceDE(p, 0.0);
  }`
    : `  /** Value form: what the shading taps call — normal gradient, penumbra
   * shadow and occlusion probes; the march and hit acceptance use the
   * cutoff overload and stay full-width. Fold systems route it to the
   * width-${String(shadeDeWidth)} shading-probe descent (the measured
   * probe-width verdict). The affine ladder keeps the full descent, and
   * under the fold lens the public wrapper below owns the taps with
   * full-width cores — see foldProbeGlsl for why the lens
   * variant carries no probe. */
  float surfaceDE(vec3 p) {
#if SURFACE_FOLD_LENS
    return surfaceDE(p, 0.0);
#else
#if SURFACE_FOLDS
    return surfaceDEProbe(p, 0.0);
#else
    return surfaceDE(p, 0.0);
#endif
#endif
  }`;

/**
 * The GLSL optical transport's ONE shared math text — the compute kernel's
 * optics emission (surface-de-gpu.ts's optics block) mirrored term for term
 * over the PUBLIC composed estimator, and spliced verbatim into both GLSL
 * tracers by {@link buildSurfaceFragment} (3D) and the 4D twin's template.
 * ONE text for both dimensions: the emitted optics body
 * (`dielectricOpticsSource("glsl")`, verbatim — no restated constants), the
 * runtime caps (the oracle's own constants; the runtime's two, shared with
 * the kernel's `SURFACE_GPU_TRANSPORT_*` vocabulary), the domain exit, the
 * optical normal, the production boundary query (the estimator backend —
 * the bounded march of the composed public estimator, so rotor/slice,
 * lenses, balloon, tiling compose exactly as they do for the primary hit),
 * the rear scene, and the oracle's work-list trace. The ONLY thing the
 * dimension parameter reaches is the domain radius: the visible bounding
 * sphere in 3D, the SLICE-ADJUSTED slice ball in 4D — the value the 4D
 * kernel packs as its `visibleRadius` slot so the shared march entry's
 * sphere gate is textually unchanged. The mirrored LATTICE carrier
 * rewrites the domain exit after splicing (the same `replaceRequired`
 * mechanism that rewrites the march's own sphere gate into the carrier
 * interval), so the static text carries the sphere form both dimensions
 * share.
 *
 * Everything downstream of the splice is the caller's: the uniforms the
 * block reads (`uMapOptics` — the frozen opticsMaps lane pair per slot,
 * `uStepScale`, the plane arm's floor, the public `surfaceDE`) all exist in
 * both templates by the time this text lands, AFTER every public-DE
 * redefinition (the fold-lens wrapper, the balloon union, the tiling
 * wrapper's public entries), which is what makes the boundary query march
 * the composed object. Runtime caps sit at the kernel's own numbers
 * (SURFACE_GPU_TRANSPORT_MAX_PROCESSED_PATHS 2048) — the oracle's 16,384
 * defaults are the qualified DDA's; these are the runtime's, and they are
 * declared, not dials.
 */
/** The domain exit's static sphere radius, per dimension — the ONE text the
 * mirrored-lattice wrapper rewrites into the presentation carrier interval
 * (the same mechanism that rewrites the march's own sphere gate). The 4D
 * query domain is the SLICE ball: |p| <= sliceVisR for the marched slab
 * (the 4D kernel packs this slice-adjusted value as its visibleRadius
 * slot), never the full unsliced radius. */
const transportDomainRadius3D = `  float radiusX = uVisibleRadius * 1.02;`;

/** The closed-solid field (opticsBackend "closedSolid"), per dimension —
 * the compute kernel's transportSolidField mirrored term for term. In 3D
 * it is the condensation term at the root, the same SAFETY-scaled
 * certified bound the primary march reads (the GLSL term carries SAFETY
 * inside, as the WGSL's does). In 4D the term's hypot form is a distance
 * to the shape flat and reads ZERO throughout its interior — no negative
 * region for a signed traversal — so the field is the ADDITIVE-PENALTY
 * form (condensation-de.ts's condensationSignedDistance4, mirrored):
 * sigmaMin · sdShape + |local w|, union min, SAFETY-scaled once — the
 * textbook max-form intersection SDF is REFUSED here, because at w = 0 it
 * reads max(sd, 0) = 0 inside; the penalty form is exact at the canonical
 * pose where the member's measure vanishes identically and degrades to
 * honest refusals off it. The displayed point embeds through the live
 * rotor/slice exactly as the descent's prologue does. Chaos and hybrid
 * schedules are refused for this backend, so the emitter loop needs
 * neither gate. */
const transportSolidField3D = (): string => `float transportSolidField(vec3 p) {
  return condensationTerm(p, 1.0, 0).x;
}`;
const transportSolidField4D =
  (): string => `// The 4D signed field: sigmaMin · sdShape + |local w|, union min —
// condensationSignedDistance4 mirrored; SAFETY scales it once here.
float transportSolidField(vec3 p) {
  vec4 q = uInvRotor * vec4(p, uW0);
  float best = 1.0e30;
  for (int e = 0; e < uCondCount; e++) {
    int slot = uMapCount + e;
    vec4 local = uInvM[slot] * q + uInvT[slot];
    float sd = condensation4ShapeSdf(uCondShape[e], local.xyz);
    float d = uMapColorSigma[slot].w * sd + abs(local.w);
    if (d < best) {
      best = d;
    }
  }
  return best * ${SHAPE_MARCH_SAFETY};
}`;
const transportDomainRadius4D = `  // The 4D query domain is the SLICE ball: |p| <= sliceVisR for the
  // marched slab (the 4D kernel packs this slice-adjusted value as its
  // visibleRadius slot), never the full unsliced radius — a child query
  // leaving the slab's ball is a miss, exactly as for the primary march.
  float sliceMinW = max(abs(uW0) - uSliceHalfW, 0.0);
  float radiusX =
    sqrt(max(uVisibleRadius * uVisibleRadius - sliceMinW * sliceMinW, 0.0)) *
    1.02;`;

/**
 * The closed-solid straight shadow visibility — the GLSL twins' text for
 * the compute kernel's `transportShadowVisibility`, token for token (the
 * rear-scene task's corridor fix). A bounded march of the SIGNED
 * closed-solid field along an UNREFRACTED ray, pairing the solid's
 * crossings: each entry pays (1 - Fresnel) into a per-channel
 * transmittance, Beer attenuates over the traversed interior, each exit
 * pays (1 - Fresnel), and a total-internal-reflection exit contributes
 * nothing straight through (the light exits elsewhere — a caustic this
 * model does not promise). The selected thin-layer visibility model for
 * direct-light/shadow rays: the solid attenuates instead of occluding.
 * Bounded work: the strides step the certified field's |f| on both
 * sides — a signed union field understates the distance on both of them,
 * so no stride can overshoot the boundary and the band above is always
 * sampled — and the runtime's own shadow budget paces the march
 * (SURFACE_GPU_TRANSPORT_SHADOW_STEPS — the caps are the runtime's, not
 * the document's), and an exhausted march returns the transmittance
 * accumulated so far — an over-report, disclosed here, never a
 * fabricated occluder. The material is slot 0's resolved optics lanes
 * (per-slot scales exist; the corridor reads the session's first slot —
 * the recorded attribution approximation).
 *
 * Spliced AHEAD of the ground-plane arm (beside the signed field, which
 * moves up with it from surfaceTransportSource for the same reason — the
 * boundary query and the corridor read ONE definition) so
 * shadeGroundPlane's corridor can call it. The shared optics body moves
 * up beside them: the ONE math text, still spliced once, now ahead of
 * every consumer.
 */
export function surfaceSolidShadowSource(fourD: boolean): string {
  return `#if SURFACE_OPTICS
  // ---- dielectric optical transport (docs/surface-dielectric-transport.md)
  // ---- surface-dielectric.ts's emitted GLSL optics body, verbatim — the
  // ONE shared math text the backends splice; no restated constants.
  // Spliced ahead of the ground-plane arm so the closed-solid floor
  // corridor's straight shadow visibility shares it; the transport block
  // below reuses the same definitions.
  ${dielectricOpticsSource("glsl")}
#if SURFACE_OPTICS_CLOSED_SOLID
${fourD ? transportSolidField4D() : transportSolidField3D()}
//__SOLID_MESH_CONTAINS__
  vec3 transportShadowVisibility(
    vec3 origin,
    vec3 dir,
    vec3 ballC,
    float ballR,
    float visR
  ) {
    // The corridor's analytic gates, evaluated here so the corridor's
    // call is one line: ball-behind (along <= 0) and a closest approach
    // clearing 1.05 R + 0.3 * along certify the ray misses the certified
    // ball entirely — nothing attenuates it, transmittance 1, zero field
    // evals (the corridor's own certificates, verbatim).
    vec3 toC = ballC - origin;
    float along = dot(toC, dir);
    float perp2 = dot(toC, toC) - along * along;
    float corridor = ballR * 1.05 + 0.3 * along;
    if (along <= 0.0 || perp2 >= corridor * corridor) {
      return vec3(1.0);
    }
    vec4 lane0 = uMapOptics[0];
    vec4 lane1 = uMapOptics[1];
    float ior = lane0.x;
    float radius = lane0.y;
    vec3 absorb = vec3(lane0.z, lane0.w, lane1.x);
    float eps = ${DIELECTRIC_CROSSING_EPS_REL} * radius;
    vec3 trans = vec3(1.0);
    bool inside = transportSolidField(origin) < 0.0;
    float cosEnter = 1.0;
    float segStart = 0.0;
    float ts = ballR * 4.0e-4;
    for (int i = 0; i < ${SURFACE_GPU_TRANSPORT_SHADOW_STEPS}; i++) {
      vec3 sp = origin + dir * ts;
      float f = transportSolidField(sp);
      if (!(f > -1.0e30)) {
        break;
      }
      if (abs(f) < eps//__SOLID_MESH_BAND_FIRE__) {
        // The declared crossing band: the boundary is here, within the
        // declared resolution. Fire the state's crossing (entry when
        // the march is outside, exit when inside), then leave the
        // band — it is ±eps in FIELD value and the SAFETY-scaled
        // field's gradient at a face is below 1, so the band can be
        // wider in SPACE than one fixed skip; a bounded advance until
        // the sample reads |f| >= eps keeps one crossing per band (a
        // re-fire would pay the interface's Fresnel pair a second
        // time).
        if (inside) {
          vec2 e = vec2(1.0, -1.0) * 0.5773;
          vec3 grad = e.xyy * transportSolidField(sp + e.xyy * eps) +
            e.yyx * transportSolidField(sp + e.yyx * eps) +
            e.yxy * transportSolidField(sp + e.yxy * eps) +
            e.xxx * transportSolidField(sp + e.xxx * eps);
          vec3 n = dot(grad, grad) > 1.0e-12 ? normalize(grad) : -dir;
          float segLen = ts - segStart;
          vec3 beer = vec3(
            exp(-absorb.x * segLen / radius),
            exp(-absorb.y * segLen / radius),
            exp(-absorb.z * segLen / radius)
          );
          float entryPass = 1.0 - dielectricFresnel(cosEnter, 1.0, ior);
          float exitPass = 1.0 - dielectricFresnel(abs(dot(dir, n)), ior, 1.0);
          trans = trans * beer * (entryPass * exitPass);
          cosEnter = 1.0;
          inside = false;
          if (max(max(trans.r, trans.g), trans.b) <= 0.0) {
            // Total internal reflection at the exit — the straight ray
            // keeps its energy inside; nothing transmits here.
            break;
          }
        } else {
          inside = true;
          segStart = ts;
          vec2 e = vec2(1.0, -1.0) * 0.5773;
          vec3 grad = e.xyy * transportSolidField(sp + e.xyy * eps) +
            e.yyx * transportSolidField(sp + e.yyx * eps) +
            e.yxy * transportSolidField(sp + e.yxy * eps) +
            e.xxx * transportSolidField(sp + e.xxx * eps);
          vec3 n = dot(grad, grad) > 1.0e-12 ? normalize(grad) : -dir;
          cosEnter = abs(dot(dir, n));
        }
        ts = ts + 2.0 * eps;
        for (int bandGuard = 0; bandGuard < 4; bandGuard++) {
          float fq = transportSolidField(origin + dir * ts);
          if (!(fq > -1.0e30) || abs(fq) >= eps) {
            break;
          }
          //__SOLID_MESH_BAND_ADVANCE__
          ts = ts + 2.0 * eps;
        }
        continue;
      }
      if ((f < 0.0 ? 1 : 0) != (inside ? 1 : 0)//__SOLID_MESH_FLIP__) {
        // A stride jumped clean across the band: the crossing happened
        // between the samples; report it here (within one stride — the
        // strides step the field itself, so no far overshoot exists).
        if (inside) {
          vec2 e = vec2(1.0, -1.0) * 0.5773;
          vec3 grad = e.xyy * transportSolidField(sp + e.xyy * eps) +
            e.yyx * transportSolidField(sp + e.yyx * eps) +
            e.yxy * transportSolidField(sp + e.yxy * eps) +
            e.xxx * transportSolidField(sp + e.xxx * eps);
          vec3 n = dot(grad, grad) > 1.0e-12 ? normalize(grad) : -dir;
          float segLen = ts - segStart;
          vec3 beer = vec3(
            exp(-absorb.x * segLen / radius),
            exp(-absorb.y * segLen / radius),
            exp(-absorb.z * segLen / radius)
          );
          float entryPass = 1.0 - dielectricFresnel(cosEnter, 1.0, ior);
          float exitPass = 1.0 - dielectricFresnel(abs(dot(dir, n)), ior, 1.0);
          trans = trans * beer * (entryPass * exitPass);
          if (max(max(trans.r, trans.g), trans.b) <= 0.0) {
            break;
          }
        } else {
          segStart = ts;
          vec2 e = vec2(1.0, -1.0) * 0.5773;
          vec3 grad = e.xyy * transportSolidField(sp + e.xyy * eps) +
            e.yyx * transportSolidField(sp + e.yyx * eps) +
            e.yxy * transportSolidField(sp + e.yxy * eps) +
            e.xxx * transportSolidField(sp + e.xxx * eps);
          vec3 n = dot(grad, grad) > 1.0e-12 ? normalize(grad) : -dir;
          cosEnter = abs(dot(dir, n));
        }
        inside = f < 0.0;
      }
      ts = ts + clamp(//__SOLID_MESH_STRIDE__abs(f) * uStepScale, ballR * 2.0e-4, visR);
      if (dot(sp - ballC, dir) > 0.0 && length(sp - ballC) > ballR * 1.05) {
        break;
      }
    }
    if (inside) {
      // Budget end inside the solid: the traversed interior attenuates
      // what accumulated so far; the unclosed exit's Fresnel stays
      // optimistic (the over-report disclosed above).
      float segLen = ts - segStart;
      vec3 beer = vec3(
        exp(-absorb.x * segLen / radius),
        exp(-absorb.y * segLen / radius),
        exp(-absorb.z * segLen / radius)
      );
      trans = trans * beer * (1.0 - dielectricFresnel(cosEnter, 1.0, ior));
    }
    return clamp(trans, vec3(0.0), vec3(1.0));
  }
#endif
#endif`;
}

export function surfaceTransportSource(fourD: boolean): string {
  const domainRadius = fourD
    ? transportDomainRadius4D
    : transportDomainRadius3D;
  return `
  // ---- dielectric optical transport (docs/surface-dielectric-transport.md)
  // ---- the shared GLSL optics body is spliced AHEAD of the ground-plane
  // arm (surfaceSolidShadowSource — the closed-solid floor corridor's
  // straight shadow visibility reads it); the machinery below reuses
  // those definitions.
  // The runtime's vocabulary and caps — the compute kernel's own numbers
  // (SURFACE_GPU_TRANSPORT_*), never raised to make a failing row green.
  const int TRANSPORT_STATUS_PENDING = ${SURFACE_GPU_TRANSPORT_PENDING};
  const int TRANSPORT_STATUS_COMPLETE = ${SURFACE_GPU_TRANSPORT_COMPLETE};
  const int TRANSPORT_STATUS_RESIDUAL = ${SURFACE_GPU_TRANSPORT_RESIDUAL};
  const int TRANSPORT_STATUS_UNRESOLVED = ${SURFACE_GPU_TRANSPORT_UNRESOLVED};
  const int TRANSPORT_STATUS_INVALID = ${SURFACE_GPU_TRANSPORT_INVALID};
  const int TRANSPORT_FAILURE_PROCESSED = ${SURFACE_GPU_TRANSPORT_FAILURE_PROCESSED};
  const int TRANSPORT_FAILURE_INTERFACES = ${SURFACE_GPU_TRANSPORT_FAILURE_INTERFACES};
  const int TRANSPORT_FAILURE_STACK = ${SURFACE_GPU_TRANSPORT_FAILURE_STACK};
  const int TRANSPORT_FAILURE_TRAVERSAL = ${SURFACE_GPU_TRANSPORT_FAILURE_TRAVERSAL};
  const int TRANSPORT_FAILURE_INSIDE_MISS = ${SURFACE_GPU_TRANSPORT_FAILURE_INSIDE_MISS};
  const int TRANSPORT_REASON_VISIT_CAP = ${SURFACE_GPU_TRANSPORT_REASON_VISIT_CAP};
  const int TRANSPORT_REASON_INVALID_INPUT = ${SURFACE_GPU_TRANSPORT_REASON_INVALID_INPUT};
  const float TRANSPORT_RADIANCE_BOUND = ${DIELECTRIC_ENVIRONMENT_BOUND.toFixed(1)};
  const float TRANSPORT_ERROR_BUDGET = ${DIELECTRIC_ERROR_BUDGET};
  const float TRANSPORT_INITIAL_THETA = ${DIELECTRIC_INITIAL_BRANCH_THETA};
  const int TRANSPORT_REPLAY_PASSES = ${DIELECTRIC_REPLAY_PASSES};
  const int TRANSPORT_MAX_STACK = ${DIELECTRIC_MAX_STACK};
  const int TRANSPORT_MAX_PROCESSED = ${SURFACE_GPU_TRANSPORT_MAX_PROCESSED_PATHS};
  const int TRANSPORT_MAX_INTERFACES = ${SURFACE_GPU_TRANSPORT_MAX_INTERFACES};
  const float TRANSPORT_CROSSING_EPS_REL = ${DIELECTRIC_CROSSING_EPS_REL};
  const float TRANSPORT_ANCHOR_ENVELOPE_REL = ${DIELECTRIC_ANCHOR_ENVELOPE_REL.toFixed(1)};
  const int TRANSPORT_QUERY_MAX_STEPS = ${DIELECTRIC_QUERY_MAX_STEPS};
  const float DIELECTRIC_DISTORTION_NORMAL_REL = ${DIELECTRIC_DISTORTION_NORMAL_REL};

  // One live path: the oracle's continuation payload, the kernel's
  // TransportPath struct. (The uMapOptics lane pair the trace reads is
  // declared by the SPLICING template — a default-block array in 3D, the
  // std140 block's unconditional trailing member in 4D — because the two
  // declarations live in different uniform blocks.)
  struct TransportPath {
    vec3 origin;
    vec3 dir;
    vec3 energy;
    int inside;
    int interfaces;
    float bound;
    int anchorPresent;
    vec3 anchorPoint;
    // The transmitted child of an exit crossing — the only path whose
    // terminal reads the rear scene through the glass, and the only one
    // the optical distortion displaces (its origin at a terminal IS that
    // exit point: the ray origin moves only at events). Every other child
    // resets the flag, so a mirror view at a later entry never displaces.
    int exitPresent;
  };

  // One boundary query's answer: 1 boundary, 2 miss, 3 refused.
  struct TransportBoundary {
    int kind;
    int reason;
    float t;
    vec3 normal;
  };

  struct TransportTrace {
    vec3 radiance;
    float residual;
    int status;
    int failure;
    int reason;
  };

  // The query's declared domain: exactly the primary march's own gates,
  // evaluated from the query's own origin/direction. -1.0 means "no
  // domain ahead" — an immediate miss.
  float transportDomainExit(vec3 origin, vec3 dir) {
${domainRadius}
    float bq = dot(origin, dir);
    float cq = dot(origin, origin) - radiusX * radiusX;
    float disc = bq * bq - cq;
    if (disc < 0.0) {
      return -1.0;
    }
    return -bq + sqrt(disc);
  }

  // The optical normal: the DE gradient's tetrahedron taps at the optical
  // crossing scale — the same estimator the crossing marched, tapped at
  // the scale that defines the optical surface (never a display
  // tolerance). A vanishing gradient faces the incident ray, the shade
  // entry's own fallback discipline; the transport's refraction/reflection
  // math is sign-agnostic in the normal, so no outward-sign inference is
  // needed or made.
  vec3 transportOpticalNormal(vec3 p, vec3 dir, float eps) {
    vec2 e = vec2(1.0, -1.0) * 0.5773;
    vec3 grad = e.xyy * surfaceDE(p + e.xyy * eps, 0.0) +
      e.yyx * surfaceDE(p + e.yyx * eps, 0.0) +
      e.yxy * surfaceDE(p + e.yxy * eps, 0.0) +
      e.xxx * surfaceDE(p + e.xxx * eps, 0.0);
    return dot(grad, grad) > 1.0e-12 ? normalize(grad) : -dir;
  }

  // The optical distortion's SMOOTHED normal: the SAME tetrahedron-tap
  // discipline, at the coherent world-defined radius (the oracle's
  // DIELECTRIC_DISTORTION_NORMAL_REL of the material's radius — ~20x the
  // declared crossing scale), independently of the fine visible surface
  // normal. Read over the SAME field the boundary query marches (the
  // signed closed-solid field when the backend is the closed-solid one,
  // the composed public estimator otherwise). A vanishing gradient
  // returns the zero vector — the displacement's applied flag turns that
  // into the deterministic straight terminal, never a guessed direction.
  float transportSmoothedField(vec3 p) {
#if SURFACE_OPTICS_CLOSED_SOLID
    return transportSolidField(p);
#else
    return surfaceDE(p, 0.0);
#endif
  }

  vec3 transportSmoothedNormal(vec3 p, float tapR) {
    vec2 e = vec2(1.0, -1.0) * 0.5773;
    vec3 grad = e.xyy * transportSmoothedField(p + e.xyy * tapR) +
      e.yyx * transportSmoothedField(p + e.yyx * tapR) +
      e.yxy * transportSmoothedField(p + e.yxy * tapR) +
      e.xxx * transportSmoothedField(p + e.xxx * tapR);
    float m = length(grad);
    return m > 1.0e-12 ? grad / m : vec3(0.0);
  }

  // The production boundary query (module doc), one of TWO backends the
  // resolver picks: the estimator march (absent's meaning — a bounded
  // march of the composed PUBLIC estimator from the query origin,
  // crossing at the optical scale, with the anchored same-boundary
  // suppression; the medium state is the caller's and stays the
  // caller's — the query never infers it from a distance sign) or the
  // closed-solid signed query over the session's condensation union,
  // whose sign is what unlocks the inside traversal a refracted child
  // needs.
#if SURFACE_OPTICS_CLOSED_SOLID
  const int TRANSPORT_REASON_STATE_MISMATCH = 3;

  // The closed-solid normal: the SAME tetrahedron-tap discipline as the
  // estimator normal, on the signed field — a smooth closed solid has no
  // tied-plane corners to resolve, and a vanishing gradient still faces
  // the incident ray. (The signed field itself is spliced ahead of the
  // ground-plane arm, where the floor corridor's straight shadow
  // visibility shares it.)
  vec3 transportSolidNormal(vec3 p, vec3 dir, float eps) {
    vec2 e = vec2(1.0, -1.0) * 0.5773;
    vec3 grad = e.xyy * transportSolidField(p + e.xyy * eps) +
      e.yyx * transportSolidField(p + e.yyx * eps) +
      e.yxy * transportSolidField(p + e.yxy * eps) +
      e.xxx * transportSolidField(p + e.xxx * eps);
    return dot(grad, grad) > 1.0e-12 ? normalize(grad) : -dir;
  }

  //__SURFACE_SOLID_QUERY__
#else
  TransportBoundary transportNextBoundary(
    vec3 origin,
    vec3 dir,
    int anchorPresent,
    vec3 anchorPoint,
    float eps
  ) {
    TransportBoundary result;
    result.kind = 3;
    result.reason = TRANSPORT_REASON_VISIT_CAP;
    result.t = 0.0;
    result.normal = vec3(0.0);
    vec3 p = origin;
    float t = 0.0;
    if (anchorPresent == 1) {
      // Same-boundary suppression, part 1: a child restarts AT its
      // boundary, so step past it before marching (the distance-field
      // analog of the qualified fixture's exact same-face rule).
      float skip = 2.0 * eps;
      p = p + dir * skip;
      t = t + skip;
    }
    float tFar = transportDomainExit(origin, dir);
    for (int i = 0; i < TRANSPORT_QUERY_MAX_STEPS; i++) {
      if (tFar < 0.0 || t >= tFar) {
        result.kind = 2;
        result.reason = 0;
        result.t = t;
        return result;
      }
      float d = surfaceDE(p, 0.0);
      if (!(d > -1.0e30)) {
        result.kind = 3;
        result.reason = TRANSPORT_REASON_INVALID_INPUT;
        return result;
      }
      float dd = max(d, 0.0);
      if (dd < eps) {
        vec3 hitP = p + dir * dd;
        float tc = t + dd;
        if (anchorPresent == 1 &&
            distance(hitP, anchorPoint) <= TRANSPORT_ANCHOR_ENVELOPE_REL * eps) {
          // Same-boundary suppression, part 2: a crossing inside the
          // anchor's envelope is the anchored boundary itself — step past
          // it and keep marching. Gaps narrower than the envelope merge
          // optically; the interface guard bounds what a long grazing
          // stretch costs.
          float skip = 2.0 * eps;
          p = hitP + dir * skip;
          t = tc + skip;
          continue;
        }
        result.kind = 1;
        result.reason = 0;
        result.t = tc;
        result.normal = transportOpticalNormal(hitP, dir, eps);
        return result;
      }
      float stride = d * uStepScale;
      p = p + dir * stride;
      t = t + stride;
    }
    return result;
  }
#endif

  // The rear scene's radiance behind an escaped ray, in LINEAR light —
  // resolved in PHYSICAL RAY ORDER (docs/surface-dielectric-transport.md,
  // the rear-scene contract): an escaped path's boundary query has
  // already proven the finite scene interval (the domain this function's
  // callers leave) free of the displayed object — every later fractal
  // hit is the transport's own boundary event, not a rear scene — so the
  // interval is empty by certificate, not by omission, and the terminal
  // order is the analytic plane (within its fade band — "the plane beats
  // the environment where it intersects") and then the procedural
  // background. The plane terminal is the shade entry's own floor shade,
  // linearized by the file's 2.2 convention, and its shadow corridor now
  // attenuates STRAIGHT through the optical solid under the closed-solid
  // backend (transportShadowVisibility) instead of reading the glass as
  // an opaque occluder. A backend whose boundary query is not
  // co-extensive with the displayed object owes this ONE seam a rear
  // march (later fractal hits as shaded terminals, own-slot material);
  // both shipped backends' misses certify the interval, so none is
  // emitted. Exhaustion is never relabelled: the transport's own
  // unresolved statuses stay dark, and the corridor's bounded admission
  // keeps its partial result.
  vec3 transportRearRadiance(vec3 origin, vec3 dir, vec3 bg) {
#if SURFACE_GROUND_PLANE
    if (origin.y > uGroundY && dir.y < -1.0e-6) {
      float rearCov;
      float rearLayerCoverage;
      float rearLayerFog;
      float rearLayerDepth;
      return pow(max(
        shadeGroundPlane(
          origin,
          dir,
          bg,
          rearCov,
          rearLayerCoverage,
          rearLayerFog,
          rearLayerDepth
        ),
        vec3(0.0)
      ), vec3(2.2));
    }
#endif
    return pow(max(bg, vec3(0.0)), vec3(2.2));
  }

  bool transportPushCut(float bound, float theta) {
    return bound <= theta;
  }

  float transportChildBound(vec3 energy) {
    return dielectricBranchBound(
      energy.r,
      energy.g,
      energy.b,
      TRANSPORT_RADIANCE_BOUND
    );
  }

  // The replay-pass trace (the contract's GPU resumption shape): one
  // sample, re-traced FROM SCRATCH each pass at the halved theta. The
  // primary boundary is the march's own hit — split exactly as the oracle
  // splits a boundary event (entering a denser medium cannot TIR) — then
  // the oracle's work-list loop, term for term, over the emitted optics
  // body. Guards, cuts and compositing are the oracle's own lines; the
  // caps are the runtime's.
  TransportTrace transportTrace(
    vec3 origin,
    vec3 dir,
    float theta,
    float ior,
    float radius,
    vec3 absorb,
    vec3 bg,
    float distortion
  ) {
    // GLSL reserves the kernel text's result-variable name, so the struct
  // carries a legal one here.
  TransportTrace result;
    result.radiance = vec3(0.0);
    result.residual = 0.0;
    result.status = TRANSPORT_STATUS_PENDING;
    result.failure = 0;
    result.reason = 0;
    TransportPath stack[TRANSPORT_MAX_STACK];
    int sp = 0;
    int processed = 0;
    vec3 radiance = vec3(0.0);
    float residual = 0.0;
    float eps = TRANSPORT_CROSSING_EPS_REL * radius;
    // --- the primary split (the march's own hit, entering from outside) ---
    // The accepted hit may sit up to one pixel footprint OUTSIDE the
    // surface; the child's anchored restart keeps only the 2·eps baseline
    // (the kernel's rule — the query's own march reaches the surface and
    // the anchor suppression absorbs the entry crossing).
    vec3 origin0 = origin;
    vec3 n0 = transportOpticalNormal(origin, dir, eps);
    float cosI0 = abs(dot(dir, n0));
    float f0 = dielectricFresnel(cosI0, 1.0, ior);
    vec4 bend0 = dielectricRefract(dir.x, dir.y, dir.z, n0.x, n0.y, n0.z, 1.0, ior);
    vec3 reflDir0 = dir - 2.0 * dot(dir, n0) * n0;
    TransportPath refl0;
    refl0.origin = origin0;
    refl0.dir = reflDir0;
    refl0.energy = vec3(f0);
    refl0.inside = 0;
    refl0.interfaces = 1;
    refl0.anchorPresent = 1;
    refl0.anchorPoint = origin0;
    refl0.exitPresent = 0;
    refl0.bound = transportChildBound(refl0.energy);
    TransportPath refr0;
    refr0.origin = origin0;
    refr0.dir = bend0.xyz;
    refr0.energy = vec3(1.0 - f0);
    refr0.inside = 1;
    refr0.interfaces = 1;
    refr0.anchorPresent = 1;
    refr0.anchorPoint = origin0;
    refr0.exitPresent = 0;
    refr0.bound = transportChildBound(refr0.energy);
    // Push the stronger child first (the oracle's order) so the weaker
    // actual-throughput child is processed first — with the oracle's cut
    // at the push (a grazing entry's weak child can fall below theta).
    if (refl0.bound >= refr0.bound) {
      if (refl0.bound <= theta) {
        residual = residual + refl0.bound;
      } else {
        stack[sp] = refl0;
        sp = sp + 1;
      }
      if (refr0.bound <= theta) {
        residual = residual + refr0.bound;
      } else {
        stack[sp] = refr0;
        sp = sp + 1;
      }
    } else {
      if (refr0.bound <= theta) {
        residual = residual + refr0.bound;
      } else {
        stack[sp] = refr0;
        sp = sp + 1;
      }
      if (refl0.bound <= theta) {
        residual = residual + refl0.bound;
      } else {
        stack[sp] = refl0;
        sp = sp + 1;
      }
    }
    // --- the oracle's work-list loop ---
    for (;;) {
      if (sp == 0) {
        result.status = residual > 0.0
          ? TRANSPORT_STATUS_RESIDUAL
          : TRANSPORT_STATUS_COMPLETE;
        break;
      }
      TransportPath path = stack[sp - 1];
      sp = sp - 1;
      if (transportPushCut(path.bound, theta)) {
        residual = residual + path.bound;
        continue;
      }
      if (processed >= TRANSPORT_MAX_PROCESSED) {
        residual = residual + path.bound;
        result.status = TRANSPORT_STATUS_UNRESOLVED;
        result.failure = TRANSPORT_FAILURE_PROCESSED;
        break;
      }
      if (path.interfaces >= TRANSPORT_MAX_INTERFACES) {
        residual = residual + path.bound;
        result.status = TRANSPORT_STATUS_UNRESOLVED;
        result.failure = TRANSPORT_FAILURE_INTERFACES;
        break;
      }
      processed = processed + 1;
      TransportBoundary hit =
#if SURFACE_OPTICS_CLOSED_SOLID
        transportNextBoundary(
          path.origin,
          path.dir,
          path.anchorPresent,
          path.anchorPoint,
          path.inside,
          eps
        );
#else
        transportNextBoundary(
          path.origin,
          path.dir,
          path.anchorPresent,
          path.anchorPoint,
          eps
        );
#endif
      if (hit.kind == 3) {
        residual = residual + path.bound;
        result.status = TRANSPORT_STATUS_UNRESOLVED;
        result.failure = TRANSPORT_FAILURE_TRAVERSAL;
        result.reason = hit.reason;
        break;
      }
      if (hit.kind == 2) {
        if (path.inside == 1 && path.interfaces != 1) {
          // An inside miss is unresolved, never a background hit — a
          // path that entered through a real crossing cannot miss a
          // closed solid, so this is an anomaly the frame discloses.
          residual = residual + path.bound;
          result.status = TRANSPORT_STATUS_UNRESOLVED;
          result.failure = TRANSPORT_FAILURE_INSIDE_MISS;
          break;
        }
        // The rear seam, displaced by the optical distortion when this
        // path read the rear scene THROUGH the glass (exitPresent — the
        // transmitted child of an exit crossing, whose origin here IS
        // that exit point). The origin-only displacement is the parallel
        // slab's exact ray-space reading: the direction is unchanged, so
        // the direction-only background is shift-invariant and the
        // structured plane terminal carries the bend. The front Fresnel
        // split rides the energy and is never touched; the geometry
        // queries never saw the displacement. Every fallback is the
        // deterministic straight terminal: zero distortion, a vanishing
        // smoothed normal, a degenerate tangent (the emitted fn's
        // applied flag).
        vec3 rearOrigin = path.origin;
        if (path.exitPresent == 1 && distortion > 0.0) {
          vec3 nS = transportSmoothedNormal(
            path.origin,
            DIELECTRIC_DISTORTION_NORMAL_REL * radius
          );
          vec4 disp = dielectricSlabDisplacement(
            path.dir.x,
            path.dir.y,
            path.dir.z,
            nS.x,
            nS.y,
            nS.z,
            ior,
            distortion * radius,
            distortion * radius
          );
          if (disp.w > 0.5) {
            rearOrigin = vec3(
              path.origin.x + disp.x,
              path.origin.y + disp.y,
              path.origin.z + disp.z
            );
          }
        }
        vec3 rear = transportRearRadiance(rearOrigin, path.dir, bg);
        radiance = radiance + rear * path.energy;
        if (any(isnan(radiance)) ||
            any(greaterThan(abs(radiance), vec3(3.0e38)))) {
          result.status = TRANSPORT_STATUS_INVALID;
          break;
        }
        continue;
      }
      // Boundary event: Beer over the traversed interior segment, then the
      // Fresnel split — the oracle's lines, the emitted optics body's fns.
      // The interface's media derive from the SEGMENT GEOMETRY — which side
      // of the surface the segment started on — not the inherited medium
      // flag: on every honest event the two agree exactly, and on a stale
      // one (the grazing TIR crawl's phantom band crossings, whose child
      // used to escape the solid and miss) the geometry re-anchors the
      // split. The path's inside flag stays the claimed medium the
      // boundary query cross-checks.
      vec3 n = hit.normal;
      float dotDN = dot(path.dir, n);
      vec3 childOrigin = path.origin + path.dir * hit.t;
      bool incidentInGlass = dot(path.origin - childOrigin, n) < 0.0;
      vec3 energy = path.energy;
      if (incidentInGlass) {
        energy = vec3(
          path.energy.r * dielectricBeerThroughput(absorb.r, hit.t, radius),
          path.energy.g * dielectricBeerThroughput(absorb.g, hit.t, radius),
          path.energy.b * dielectricBeerThroughput(absorb.b, hit.t, radius)
        );
      }
      float fromIor = incidentInGlass ? ior : 1.0;
      float toIor = incidentInGlass ? 1.0 : ior;
      vec4 bend = dielectricRefract(
        path.dir.x,
        path.dir.y,
        path.dir.z,
        n.x,
        n.y,
        n.z,
        fromIor,
        toIor
      );
      bool abort = false;
      if (bend.w > 0.5) {
        // Total internal reflection: one child, full (Beer-damped) energy,
        // the reflected direction, the incident medium.
        TransportPath child;
        child.origin = childOrigin;
        child.dir = bend.xyz;
        child.energy = energy;
        child.inside = incidentInGlass ? 1 : 0;
        child.interfaces = path.interfaces + 1;
        child.anchorPresent = 1;
        child.anchorPoint = childOrigin;
        child.exitPresent = 0;
        child.bound = transportChildBound(energy);
        if (transportPushCut(child.bound, theta)) {
          residual = residual + child.bound;
        } else if (sp >= TRANSPORT_MAX_STACK) {
          residual = residual + child.bound;
          result.status = TRANSPORT_STATUS_UNRESOLVED;
          result.failure = TRANSPORT_FAILURE_STACK;
          abort = true;
        } else {
          stack[sp] = child;
          sp = sp + 1;
        }
      } else {
        float f = dielectricFresnel(abs(dotDN), fromIor, toIor);
        TransportPath trans;
        trans.origin = childOrigin;
        trans.dir = bend.xyz;
        trans.energy = energy * (1.0 - f);
        trans.inside = incidentInGlass ? 0 : 1;
        trans.interfaces = path.interfaces + 1;
        trans.anchorPresent = 1;
        trans.anchorPoint = childOrigin;
        // Only the transmitted child of an EXIT crossing reads the rear
        // scene through the glass; every other child resets the flag, so
        // a mirror view at a later entry never displaces.
        trans.exitPresent = incidentInGlass ? 1 : 0;
        trans.bound = transportChildBound(trans.energy);
        TransportPath refl;
        refl.origin = childOrigin;
        refl.dir = path.dir - 2.0 * dotDN * n;
        refl.energy = energy * f;
        refl.inside = incidentInGlass ? 1 : 0;
        refl.interfaces = path.interfaces + 1;
        refl.anchorPresent = 1;
        refl.anchorPoint = childOrigin;
        refl.exitPresent = 0;
        refl.bound = transportChildBound(refl.energy);
        // Push the stronger child first, so the weaker actual-throughput
        // child is processed first; Fresnel is not assumed below 0.5.
        // GLSL ternaries are not allowed on structures — the longhand the
        // kernel text itself writes.
        TransportPath first;
        TransportPath second;
        if (refl.bound >= trans.bound) {
          first = refl;
          second = trans;
        } else {
          first = trans;
          second = refl;
        }
        if (transportPushCut(first.bound, theta)) {
          residual = residual + first.bound;
        } else if (sp >= TRANSPORT_MAX_STACK) {
          residual = residual + first.bound;
          result.status = TRANSPORT_STATUS_UNRESOLVED;
          result.failure = TRANSPORT_FAILURE_STACK;
          abort = true;
        } else {
          stack[sp] = first;
          sp = sp + 1;
        }
        if (!abort) {
          if (transportPushCut(second.bound, theta)) {
            residual = residual + second.bound;
          } else if (sp >= TRANSPORT_MAX_STACK) {
            residual = residual + second.bound;
            result.status = TRANSPORT_STATUS_UNRESOLVED;
            result.failure = TRANSPORT_FAILURE_STACK;
            abort = true;
          } else {
            stack[sp] = second;
            sp = sp + 1;
          }
        }
      }
      if (abort) {
        break;
      }
    }
    result.radiance = radiance;
    result.residual = residual;
    return result;
  }
`;
}

/**
 * The closed-solid boundary query's GLSL text, spliced at the baked
 * `//__SURFACE_SOLID_QUERY__` placeholder by the resolver — which ALWAYS
 * resolves the placeholder, so a session without the mesh band receives
 * the analytic text byte for byte (the bytes the baked source used to
 * carry) and every existing source is unchanged.
 *
 * `meshSolidBand` non-null is the mesh emitter's DECLARED-RESOLUTION
 * treatment (the transport contract's closed-solid section): the mesh
 * lattice's interior is not a certified stepping bound — nodes within a
 * cell radius of the surface store the blanket `-2r`, so |field|
 * overstates the interior clearance and the field's zero-crossing ramp is
 * steeper than a distance field, letting a band landing straddle it. The
 * declared treatment owns exactly that: the optical solid IS the
 * lattice's own negative region (the same declared wall the display's
 * primary march draws, and a superset of the true mesh — F <= sd
 * everywhere, so no wall is ever lost); membership is the field's sign,
 * EXACT BY DECLARATION for the declared set, emitted as
 * `transportSolidContains`; the query runs WITH the membership gate (the
 * anchor state the march can re-arrive, the sign-flip bisection that
 * finds a wall at any slope); and the interior strides (f < 0) cap at the
 * declared resolution — the tightest mesh member's cell at its own scale,
 * baked as a literal — so a deep stride cannot overshoot a declared wall
 * and sub-resolution gaps merge optically, declared, never silent. The
 * same three pieces the WGSL core emits for the same sessions
 * (`surface-de-gpu.ts`'s closed-solid block), token for token.
 */
export function surfaceSolidQuerySource(meshSolidBand: number | null): string {
  const analytic = `  // The closed-solid boundary query (option doc): the estimator query's
  // march structure over the SIGNED union field. The sign unlocks the
  // inside traversal a refracted child needs: outside, the field
  // understates the distance and the march steps it forward; inside, |f|
  // is the deepest containing part's certified depth — a lower bound on
  // the distance to the union's complement, because the merged interval
  // along the ray ends at the LAST containing part's exit — so a step
  // cannot cross the boundary without sampling its band. The medium
  // state is the caller's and is now CHECKED: at the anchored restart,
  // beyond the anchor envelope, a field whose membership contradicts the
  // caller's medium refuses state-mismatch (the qualified fixture's
  // exact-occupancy discipline, made real by the sign). The crossing
  // band is two-sided (|f| < eps); an inside crossing is reported at the
  // query point, an outside one advanced to the band's edge. The anchor
  // envelope, crossing scale, step budget and domain gate are the
  // estimator query's own definitions.
  TransportBoundary transportNextBoundary(
    vec3 origin,
    vec3 dir,
    int anchorPresent,
    vec3 anchorPoint,
    int inside,
    float eps
  ) {
    TransportBoundary result;
    result.kind = 3;
    result.reason = TRANSPORT_REASON_VISIT_CAP;
    result.t = 0.0;
    result.normal = vec3(0.0);
    vec3 p = origin;
    float t = 0.0;
    if (anchorPresent == 1) {
      // Same-boundary suppression, part 1 (the estimator query's rule).
      float skip = 2.0 * eps;
      p = p + dir * skip;
      t = t + skip;
      // The medium cross-check: just past the anchored boundary the
      // field's membership must agree with the caller's medium beyond
      // the anchor envelope — within it, the boundary's own band is
      // consistent with either medium (a grazing child rides it).
      float f0 = transportSolidField(p);
      if (f0 > -1.0e30 &&
          ((inside == 1 && f0 > TRANSPORT_ANCHOR_ENVELOPE_REL * eps) ||
           (inside == 0 && f0 < -TRANSPORT_ANCHOR_ENVELOPE_REL * eps))) {
        result.reason = TRANSPORT_REASON_STATE_MISMATCH;
        return result;
      }
    }
    float tFar = transportDomainExit(origin, dir);
    for (int i = 0; i < TRANSPORT_QUERY_MAX_STEPS; i++) {
      if (tFar < 0.0 || t >= tFar) {
        result.kind = 2;
        result.reason = 0;
        result.t = t;
        return result;
      }
      float f = transportSolidField(p);
      if (!(f > -1.0e30)) {
        result.kind = 3;
        result.reason = TRANSPORT_REASON_INVALID_INPUT;
        return result;
      }
      if (abs(f) < eps) {
        // Land the crossing ON the surface: one secant step along the
        // ray with the field's unit-normalized gradient at the query
        // point (the kernel's closed-solid query's own rule — the
        // band-edge advance left the hit short of the surface for
        // oblique approaches and the grazing TIR crawl's children
        // drifted). A touch whose zero is not ahead of the query point
        // within the band's own scale is not a crossing: step past the
        // band and keep marching.
        vec3 n0 = transportSolidNormal(p, dir, eps);
        float dN = dot(dir, n0);
        float run = abs(dN) > 1.0e-4 ? -f / dN : -1.0;
        if (!(run >= 0.0 && run <= 32.0 * eps)) {
          p += dir * (2.0 * eps);
          t += 2.0 * eps;
          continue;
        }
        float dd = run;
        vec3 hitP = p + dir * dd;
        float tc = t + dd;
        // Same-boundary suppression, part 2, MEDIUM-AWARE (the kernel's
        // rule): suppress only while the claimed medium continues
        // beyond the landing — a union's corner region puts a DIFFERENT
        // face within the anchor envelope, and the distance test alone
        // ate an honest exit crossing there.
        bool suppress = false;
        if (anchorPresent == 1 &&
            distance(hitP, anchorPoint) <= TRANSPORT_ANCHOR_ENVELOPE_REL * eps) {
          float fBeyond = transportSolidField(hitP + dir * (2.0 * eps));
          suppress = (inside == 1 && fBeyond < 0.0) ||
            (inside == 0 && fBeyond > 0.0);
        }
        if (suppress) {
          float skip = 2.0 * eps;
          p = hitP + dir * skip;
          t = tc + skip;
          continue;
        }
        result.kind = 1;
        result.reason = 0;
        result.t = tc;
        result.normal = transportSolidNormal(hitP, dir, eps);
        return result;
      }
      float stride = abs(f) * uStepScale;
      p = p + dir * stride;
      t = t + stride;
    }
    return result;
  }`;
  if (meshSolidBand === null) return analytic;
  const cap = glslFloatLit(meshSolidBand);
  return `  // Membership is the field's sign, EXACT BY DECLARATION for the mesh
  // lattice's own negative region (the declared solid — the transport
  // contract's declared-resolution treatment).
  bool transportSolidContains(vec3 p) {
    return transportSolidField(p) <= 0.0;
  }

${analytic
  // The mesh variant's gated pieces, spliced into the analytic text —
  // the WGSL core's gated query, token for token.
  .replace(
    `    vec3 p = origin;
    float t = 0.0;`,
    `    vec3 p = origin;
    float t = 0.0;
    // The membership gate re-anchors at a phantom landing, so the anchor
    // is the march's own state here rather than the caller's argument.
    int anchorState = anchorPresent;
    vec3 anchorPos = anchorPoint;`,
  )
  .replace(
    `           (inside == 0 && f0 < -TRANSPORT_ANCHOR_ENVELOPE_REL * eps))) {`,
    `           (inside == 0 && f0 < -TRANSPORT_ANCHOR_ENVELOPE_REL * eps)) &&
          // With an exact predicate the cross-check asks IT rather than
          // the sign of a bound, which reads the wrong side often enough
          // outside the anchor envelope to refuse honest children.
          transportSolidContains(p) != (inside == 1)) {`,
  )
  .replace(
    `    float tFar = transportDomainExit(origin, dir);
    for (int i = 0; i < TRANSPORT_QUERY_MAX_STEPS; i++) {`,
    `    float tFar = transportDomainExit(origin, dir);
    // The last sample's t, for the membership-crossed branch's bisection.
    float tPrev = t;
    for (int i = 0; i < TRANSPORT_QUERY_MAX_STEPS; i++) {`,
  )
  .replace(
    `        result.reason = TRANSPORT_REASON_INVALID_INPUT;
        return result;
      }
      if (abs(f) < eps) {`,
    `        result.reason = TRANSPORT_REASON_INVALID_INPUT;
        return result;
      }
      if ((inside == 1 ? f > 0.0 : f < 0.0) &&
          (anchorState == 0 ||
            distance(p, anchorPos) > TRANSPORT_ANCHOR_ENVELOPE_REL * eps) &&
          transportSolidContains(p) != (inside == 1)) {
        // THE MEMBERSHIP-CROSSED BRANCH (the twin's): the march has LEFT
        // the claimed medium without a band landing — the field's sign
        // and exact membership both contradict the claim. A transported
        // bound's gradient degenerates near a tangency cusp, so the
        // landing's "is the zero ahead" test can read backwards and step
        // past a real exit; unrecovered, the path fails its trace
        // inside-miss. Bisect exact membership between the previous
        // sample and this one and report the crossing at the bracket's
        // claimed-medium end.
        float lo = tPrev;
        float hi = t;
        for (int k = 0; k < ${SURFACE_GPU_TRANSPORT_MEMBERSHIP_BISECT_STEPS}; k++) {
          float mid = 0.5 * (lo + hi);
          if (transportSolidContains(origin + dir * mid) == (inside == 1)) {
            lo = mid;
          } else {
            hi = mid;
          }
        }
        result.kind = 1;
        result.reason = 0;
        result.t = lo;
        result.normal = transportSolidNormal(origin + dir * lo, dir, eps);
        return result;
      }
      tPrev = t;
      if (abs(f) < eps) {`,
  )
  .replace(
    `        bool suppress = false;
        if (anchorPresent == 1 &&
            distance(hitP, anchorPoint) <= TRANSPORT_ANCHOR_ENVELOPE_REL * eps) {`,
    `        bool suppress = false;
        if (transportSolidContains(hitP + dir * (2.0 * eps)) == (inside == 1)) {
          // THE MEMBERSHIP GATE (option doc): the band fired where the
          // certified bound is loose, not at a surface — membership does
          // not flip across this landing, so there is no interface here.
          // Step past it on the SAME budget; a phantom costs steps, never
          // a crossing.
          p = hitP + dir * (2.0 * eps);
          t = tc + 2.0 * eps;
          anchorState = 1;
          anchorPos = hitP;
          continue;
        }
        if (anchorState == 1 &&
            distance(hitP, anchorPos) <= TRANSPORT_ANCHOR_ENVELOPE_REL * eps) {`,
  )
  .replace(
    `      float stride = abs(f) * uStepScale;
      p = p + dir * stride;`,
    `      // The declared-resolution interior stride: inside the declared
      // solid (f < 0) the stride caps at the declared cell radius — |f|
      // overstates the clearance there — while outside it is the
      // certified bound and steps unchanged.
      float stride = f < 0.0
        ? min(abs(f) * uStepScale, ${cap})
        : abs(f) * uStepScale;
      p = p + dir * stride;`,
  )}`;
}

/**
 * Assemble the fragment source for one shading-probe width:
 * `SURFACE_FOLD_BEAM_WIDTH` disables the probe and reproduces the
 * pre-probe source byte for byte. Exported for tests; the module ships
 * exactly one build (SURFACE_FRAGMENT below).
 */
export function buildSurfaceFragment(shadeDeWidth: number): string {
  return /* glsl */ `
  precision highp float;
  precision highp sampler3D;

  const int MAX_MAPS = ${SURFACE_MAX_MAPS};
  const int GRID_SKIP_CAP = ${SURFACE_GRID_SKIP_CAP};
  /** Sphere-trace step budget per ray — a per-tier uniform: the preview
   * tier trades steps for frame rate on map-heavy systems whose DE cost
   * the depth clamp can't touch. Tracer-side only, like the loop caps
   * below — the DE bodies stay oracle-mirrored. */
  uniform int uMarchSteps;
  /** Penumbra shadow-ray step budget per hit (per-tier). */
  uniform int uShadowSteps;
  /** Ambient-occlusion probe count along the normal (per-tier). */
  uniform int uAoTaps;
  /** Absolute floor of the cone hit test, as a fraction of the bounding
   * radius (per-tier): the preview accepts coarser hits near the camera,
   * where uPixelEps * t degenerates. */
  uniform float uHitFloor;

  /** Inverse linear part per BASE map (uMapCount live slots; the rest are
   * stale/identity and never read). Kaleidoscope copies are swept, not
   * stored — see uSymOrder. */
  uniform mat3 uInvM[MAX_MAPS];
  /** Inverse translation per map: -inv(M_i) . t_i. */
  uniform vec3 uInvT[MAX_MAPS];
#if SURFACE_POST
  /** One homogeneous post-affine per slot. The same std140 block carries
   * inverse posts for IFS descent and forward posts for escape links; those
   * variants are mutually exclusive. Keeping this out of the default block
   * avoids 96 vectors at 24 maps — enough by itself to exceed WebGL2's
   * guaranteed 224 fragment-uniform vectors. */
  layout(std140) uniform SurfacePosts3 {
    mat4 uMapPost[MAX_MAPS];
    mat4 uLensPost;
  };
  vec3 applyMapPost(int slot, vec3 p) {
    return (uMapPost[slot] * vec4(p, 1.0)).xyz;
  }
  vec3 applyLensPost(vec3 p) {
    return (uLensPost * vec4(p, 1.0)).xyz;
  }
#endif
  /** Smallest singular value of each FORWARD map — the certified
   * contraction factor multiplied into the running scale product. */
  uniform float uSigmaMin[MAX_MAPS];
  /** sRGB 0..1 base color per map slot (keyed to base maps caller-side). */
  uniform vec3 uMapColor[MAX_MAPS];
#if SURFACE_SCHEDULE
  /** Finite B-prefix records occupy [uMapCount, uMapCount+uScheduleCount).
   * Inner level bounds occupy slots depth-1; depth >= uScheduleDepth clamps
   * to A's ordinary bound in the last live slot. The root remains the
   * classic uBoundCenter/uBoundingRadius/uEscapeRadius trio. */
  uniform int uScheduleCount;
  uniform int uScheduleDepth;
  uniform vec4 uScheduleBounds[${SURFACE_MAX_SCHEDULE_DEPTH}];
  uniform float uScheduleEscapeRadius[${SURFACE_MAX_SCHEDULE_DEPTH}];
#endif
#if SURFACE_CHAOS
  /** Reverse binary chi support. Entry current contains predecessor bit i
   * iff the forward point sampler can take i -> current. Six uvec4 lanes
   * cover the frozen 24-state cap without moving any classic uniform. */
  // Every 24-bit mask is exactly representable in fragment highp float.
  // Float arithmetic avoids a pathological dynamic-u32 shift in Mesa's
  // fragment compiler while preserving the same binary support test.
  uniform vec4 uChaosPredecessorMasks[6];
  /** Per-state certified balls for the descent's local frame (see
   * SurfaceDEMap.stateBoundCenter). Slot j is state j, matching
   * surfaceChaosChildState's slot-state identity; the build packs the
   * global ball into every slot when no per-component bounds exist, so
   * the arithmetic is identical for single-component systems. */
  uniform vec3 uStateCenter[${SURFACE_MAX_MAPS}];
  uniform float uStateRadius[${SURFACE_MAX_MAPS}];
  bool surfaceChaosAllows(int currentState, int predecessorState) {
    if (currentState < 0) return true;
    vec4 group = uChaosPredecessorMasks[currentState / 4];
    float mask = currentState % 4 == 0 ? group.x :
      (currentState % 4 == 1 ? group.y :
      (currentState % 4 == 2 ? group.z : group.w));
    float bit = exp2(float(predecessorState));
    return mod(floor(mask / bit), 2.0) >= 1.0;
  }
  int surfaceChaosChildState(int depth, int mapSlot) {
#if SURFACE_SCHEDULE
    if (depth < uScheduleDepth) return -1;
#endif
    return mapSlot;
  }
#endif
#if SURFACE_HIDDEN
  /** ROOT VISIBILITY (surface-de.ts's surfaceRootHides): one lane per
   * physical record slot, nonzero where that map or emitter is at opacity
   * 0. Such a record is skipped where it would be a chain's first A map
   * and admitted at every level below, so only its top-level piece goes. */
  uniform vec4 uRootHidden[${SURFACE_MAX_MAPS / 4}];
  bool surfaceSlotHidden(int slot) {
    return uRootHidden[slot / 4][slot % 4] != 0.0;
  }
  bool surfaceRootHides(int slot, int depth) {
#if SURFACE_SCHEDULE
    return depth == uScheduleDepth && surfaceSlotHidden(slot);
#else
    return depth == 0 && surfaceSlotHidden(slot);
#endif
  }
#endif
#if SURFACE_CONDENSATION
  /** Condensation C0 records append after the ordinary map prefix in the
   * same fixed arrays. uMapCount remains recursive; uCondCount counts the
   * symmetry-expanded emitter records. */
  uniform int uCondCount;
  uniform int uCondMapCount;
  uniform int uShadeCount;
  uniform int uCondMinDepth;
  uniform int uCondMaxDepth;
  uniform int uCondShape[MAX_MAPS];
  uniform int uCondShade[MAX_MAPS];
#if SURFACE_CHAOS
  /** The graph state of each physical emitter record. Recursive A states
   * are exactly their map indices; emitters need this explicit selector
   * because physical symmetry copies share one compact base state. */
  uniform int uCondState[MAX_MAPS];
#endif
  // One SDF body per unique authored emitter shape, baked at program-build
  // time; uCondShape selects it for each symmetry copy.
  //__SURFACE_CONDENSATION_SDFS__
  vec2 condensationTerm(
    vec3 q,
    float scale,
    int depth
#if SURFACE_CHAOS
    , int currentState
#endif
  ) {
#if SURFACE_SCHEDULE
    if (depth < uScheduleDepth) return vec2(1.0e30, -1.0);
    depth -= uScheduleDepth;
#endif
    if (depth < uCondMinDepth || depth > uCondMaxDepth) {
      return vec2(1.0e30, -1.0);
    }
    float best = 1.0e30;
    int shade = 0;
    for (int e = 0; e < uCondCount; e++) {
#if SURFACE_CHAOS
      if (!surfaceChaosAllows(currentState, uCondState[e])) continue;
#endif
#if SURFACE_HIDDEN
      // Past the schedule rebase above, so 0 is the A root either way.
      if (depth == 0 && surfaceSlotHidden(uCondMapCount + e)) continue;
#endif
      int slot = uCondMapCount + e;
      vec3 local = uInvM[slot] * q + uInvT[slot];
      float d =
        scale * 0.9 * uSigmaMin[slot] *
        condensationShapeSdf(uCondShape[e], local);
      if (d < best) {
        best = d;
        shade = uCondShade[e];
      }
    }
    return vec2(best, float(shade));
  }
  bool condensationFutureAfterChild(int loopDepth, int mapCount) {
#if SURFACE_SCHEDULE
    loopDepth -= uScheduleDepth;
#endif
    return loopDepth + 1 < 0 ||
      (mapCount > 0 && max(loopDepth + 2, uCondMinDepth) <= uCondMaxDepth);
  }
  /** The affine descent's firstCondensationDepth gate: the band is
   * enabled at the candidate level AFTER loopDepth. An evicted in-ball
   * subtree may only fold its enclosing-ball terminal before that point —
   * afterwards the candidate's own C0 term already spoke, and the loose
   * enclosure would otherwise read as a hit across its whole interior. */
  bool condensationBandOpenAtNextDepth(int loopDepth) {
#if SURFACE_SCHEDULE
    return loopDepth + 1 >= uCondMinDepth + uScheduleDepth;
#else
    return loopDepth + 1 >= uCondMinDepth;
#endif
  }
  void condensationFold(
    vec3 q,
    float scale,
    int depth
#if SURFACE_CHAOS
    , int currentState
#endif
    , inout float best
  ) {
    best = min(
      best,
      condensationTerm(
        q,
        scale,
        depth
#if SURFACE_CHAOS
        , currentState
#endif
      ).x
    );
  }
  // A-rooted shade: only the root C0 term keeps the emitter's slot.
  void condensationFoldHit(
    vec3 q,
    float scale,
    int depth,
#if SURFACE_CHAOS
    int currentState,
#endif
    inout float best,
    inout float rootD,
    inout int rootS
  ) {
    vec2 hit = condensationTerm(
      q,
      scale,
      depth
#if SURFACE_CHAOS
      , currentState
#endif
    );
    best = min(best, hit.x);
#if SURFACE_SCHEDULE
    depth -= uScheduleDepth;
#endif
    if (depth == 0 && hit.x < rootD) {
      rootD = hit.x;
      rootS = int(hit.y);
    }
  }
#endif
#if SURFACE_OPTICS
  /** The frozen opticsMaps lane pair per slot
   * (surface-material-wire.ts's surfaceMaterialOpticsLanes — ONE layout
   * both dimensions read): lane 2j = (ior, radius, absorption.r,
   * absorption.g), lane 2j+1 = (absorption.b, reserved, reserved,
   * reserved). Declared INSIDE the arm (the SURFACE_BULB precedent), so a
   * classic document's program pays no bytes; ior > 0 marks an optical
   * slot and the trace routes per hit. In 4D the lanes are the std140
   * block's unconditional trailing member instead — never declared twice. */
  uniform vec4 uMapOptics[2 * MAX_MAPS];
#endif
#if SURFACE_FINISH || SURFACE_PATTERN
  /** Per-map surface material, in surface-material-wire.ts's two wire
   * lanes (the ONE lane definition the WGSL shade stride shares): A =
   * (specular, shininess, metalness, reflect), B = (transmit,
   * reflectionTint, patternConfig, scale). Keyed to base maps like uMapColor and read at the shading
   * site through the hit's depth-0 map. Declared INSIDE the arm (the
   * SURFACE_BULB precedent), so an unfinished document's program pays no
   * bytes for them — and in this SHARED section rather than any other
   * arm, so every variant, the forward-orbit escape and bulb arms
   * included, can read them. */
  uniform vec4 uMapFinishA[MAX_MAPS];
  uniform vec4 uMapFinishB[MAX_MAPS];
#endif
#if SURFACE_PATTERN
  /** One calibration quartet per built DE/session, never repeated per map:
   * (ringsLow, ringsInvSpan, sheetsLow, sheetsInvSpan). The downstream
   * pattern-shading bead consumes it. */
  uniform vec4 uPatternCalibration;
#if SURFACE_SCHEDULE
  // The hit-info descent publishes the point after the finite B prefix;
  // pattern space begins there, while final lenses remain outside it.
  vec3 patternScheduleSource;
#endif
  /** The SURFACE_PATTERN shading arm's ONE shared body — the accepted V3
   * pattern arithmetic (surface-pattern-shade.ts), spliced by both GLSL
   * tracers so the 3D and 4D formula copies cannot drift. It reads no
   * uniforms directly: the call site in main() supplies the normalized
   * source hit, the hit's B lane, the per-DE calibration and the pixel
   * footprint. */
  ${surfacePatternShadeSource()}
#endif
#if SURFACE_FOLDS
  /** Fold-branch sweep, compiled in only for systems with pure-fold maps
   * (the SURFACE_FOLDS define; affine systems keep the ladder bodies
   * verbatim). Frontier width, from the oracle's measured
   * SURFACE_FOLD_BEAM_WIDTH. */
  const int FOLD_W = ${SURFACE_FOLD_BEAM_WIDTH};
  /** Per-map fold data + the orbit-trap coordinate uTrapIndex carries in
   * the affine variant (folded in here so the swap is uniform-budget
   * neutral): (foldKind 0..3, 1/w signed, |w|*sigmaMin, trapIndex). */
  uniform vec4 uFoldParams[MAX_MAPS];
  /** Per-map AUTHORED fold lengths: (minRadius, fixedRadius, boxLimit,
   * unused) — resolveFoldRadii's own output, the three numbers a document
   * carries. foldRadiiOf below re-derives the branch algebra from them,
   * so the wire stays checkable against the document by eye. The one new
   * per-map array this variant pays for; declared INSIDE the arm, so an
   * affine program is byte-identical to the pre-authored-lengths build. */
  uniform vec4 uFoldRadii[MAX_MAPS];
#else
  /** Per-slot palette coordinate in [0, 1] for the orbit trap
   * (CPU-precomputed from each slot's base-map index). */
  uniform float uTrapIndex[MAX_MAPS];
#endif
  uniform int uMapCount;
  /** Kaleidoscope sectors swept around every base map (>= 1). 1 leaves
   * the sweep a single pass with no rotation, which is what keeps
   * non-symmetric systems bit-identical to the pre-sweep tracer. */
  uniform int uSymOrder;
  /** Symmetry plane: 0 = yz, 1 = xz, 2 = xy (surface-de.ts's SYM_PLANE_CODE
   * — the pre-4D axis codes, renamed and not renumbered). */
  uniform int uSymPlane;
  /** cos/sin of ONE forward sector step 2*PI/uSymOrder. Sectors are walked
   * incrementally off this pair, so no per-sector transcendental — and no
   * order-sized uniform table the budget could not carry. */
  uniform vec2 uSymStep;
  /** Bounding-sphere radius R of the RAW attractor (pre final transform). */
  uniform float uBoundingRadius;
  /** Center of the raw attractor's bounding ball (the probe-fit
   * near-smallest enclosing ball when it beats the origin ball, else the
   * origin). Every attractor-sphere term below reads length(x -
   * uBoundCenter) - uBoundingRadius; u-space fold geometry and the
   * uVisibleRadius gates stay origin-anchored. The escape-time variant
   * never reads it (its uBoundingRadius is that mode's own
   * bailout radius). */
  uniform vec3 uBoundCenter;
  // Per-state local frame for the descent: slot j is state j under
  // SURFACE_CHAOS (surfaceChaosChildState's slot-state identity), with the
  // global ball packed into every slot when no per-component bounds exist.
  vec3 stateBoundCenter(int state) {
#if SURFACE_CHAOS
    return state >= 0 ? uStateCenter[state] : uBoundCenter;
#else
    return uBoundCenter;
#endif
  }
  float stateBoundRadius(int state) {
#if SURFACE_CHAOS
    return state >= 0 ? uStateRadius[state] : uBoundingRadius;
#else
    return uBoundingRadius;
#endif
  }
  /** Descent stops once the greedy image escapes this (2R): deeper
   * certificates cannot improve the min. */
  uniform float uEscapeRadius;
  /** Descent depth cap, sized CPU-side so the slowest contraction chain
   * resolves features below resolution. */
  uniform int uMaxDepth;
  /** March step multiplier in (0, 1]: 1 for conformal systems, smaller as
   * anisotropy grows (SurfaceEligibility.stepScale). */
  uniform float uStepScale;
  /** Radius bounding the VISIBLE set F(attractor) — the ray/sphere gate. */
  uniform float uVisibleRadius;
  /** Pre-inverted final-transform lens; identity / zero / 1 when absent. */
  uniform mat3 uFinalInvM;
  uniform vec3 uFinalInvT;
  uniform float uFinalSigmaMin;
#if SURFACE_SCHEDULE
  vec4 surfaceLevelBound(int depth) {
    if (depth <= 0) return vec4(uBoundCenter, uBoundingRadius);
    return uScheduleBounds[min(depth, uScheduleDepth) - 1];
  }
  float surfaceLevelEscape(int depth) {
    if (depth <= 0) return uEscapeRadius;
    return uScheduleEscapeRadius[min(depth, uScheduleDepth) - 1];
  }
  int surfaceLevelMapBegin(int depth) {
    return depth < uScheduleDepth ? uMapCount : 0;
  }
  int surfaceLevelMapEnd(int depth) {
    return depth < uScheduleDepth ? uMapCount + uScheduleCount : uMapCount;
  }
  int surfaceLevelSymOrder(int depth) {
    return depth < uScheduleDepth ? 1 : uSymOrder;
  }
#endif
  /** Pure-fold final lens: (foldKind, 1/w, |w|, sigmaMin of the lens's
   * affine part). Alive only under the SURFACE_FOLD_LENS define — the
   * wrapper past the descent bodies enumerates the fold's inverse
   * branches around the UNTOUCHED cores, and the uFinal* trio above is
   * packed IDENTITY so the cores run their no-lens arithmetic verbatim
   * (the oracle's descendLens / foldFinal split). */
  uniform vec4 uLensParams;
  uniform mat3 uLensInvM;
  uniform vec3 uLensInvT;
  /** The lens fold's AUTHORED lengths, uFoldRadii's per-map quartet for
   * the one map that is not in the array. Zero without a lens,
   * which the wrapper never reads. */
#if SURFACE_POST
  uniform vec4 uLensRadii;
#else
  uniform vec3 uLensRadii;
#endif
  /** Base-color source: 0 = by-transform (uMapColor), 1 = orbit-trap
   * palette, 2 = height ramp, 3 = radius ramp, 4 = orbit rings, 5 = orbit
   * sheets. Sources 1-5 sample uColorLUT. */
  uniform int uColorSource;
  /** Per-level decay of the orbit-trap blend weight (flam3's color
   * speed): 0.5 = the classic halving, 0 = pure depth-0 regions, 1 =
   * every level weighs the same. Read by the "palette" source only. */
  uniform float uColorSpeed;
  /** 256x1 RGBA ramp for sources 1-5, built CPU-side by color.ts's ONE
   * ramp definition and uploaded by the scene — no ramp math lands here. */
  uniform sampler2D uColorLUT;
  /** Unit vector pointing from surfaces TOWARD the light. */
  uniform vec3 uLightDir;
  uniform float uAmbient;
  uniform vec3 uCamPos;
  uniform mat4 uInvProjView;
  /** xyz = camera forward; w = enclosing-ball centre depth. */
  uniform vec4 uFocusPlane;
  uniform vec3 uBgTop;
  uniform vec3 uBgBottom;
  /** The backdrop's gradient SHAPE: 0 = linear (vertical ramp, the
   * shipped shape), 1 = radial (vignette). uBgCenter/uBgScale are the
   * radial branch's normalized-image centre and per-axis scale (see
   * fractal/background-shape.ts's backgroundRadialScale); linear ignores
   * both. Read by the shared backgroundShapeT body spliced in below. */
  uniform int uBgShape;
  uniform vec2 uBgCenter;
  uniform vec2 uBgScale;
  /** Depth-fog density multiplier: scales the traveled-distance term of
   * the fog blend below (main()'s float fog computation) — 1 is the fixed
   * fog it replaced, 0 (scene-set floor) fades it away entirely.
   * Scene-set, independent of the installed system — see scene.ts's
   * setFogDensity. */
  uniform float uFogDensity;
  /** Fog tint: what the depth fog blends toward is mix(background,
   * uFogTint, uFogTintStrength) — strength 0 (the default) is a bit-exact
   * identity, the pre-tint fog toward the
   * pixel's own backdrop color. scene.setFogTint keeps both current. */
  uniform vec3 uFogTint;
  uniform float uFogTintStrength;
  /** Environment-light strength: how far the light is tinted toward the
   * backdrop sampled along the shading normal. 0 is a bit-exact identity
   * — the neutral light it replaced. The tint multiplies the WHOLE lit
   * term, not just the ambient half: ambient-only was MEASURED invisible
   * even at strength 1 on both built-in backdrops (docs/
   * surface-glsl-tracers.md carries the numbers), because ambient is a
   * quarter of the light and this app's dark/haze stops are near the same
   * hue. Specular is deliberately left OUT of the product — the untinted
   * highlight is what keeps a strongly tinted render from reading
   * monochrome. */
  uniform float uEnvLight;
  /** The backdrop as a two-stop environment, normalized to its own max
   * channel so uEnvLight moves HUE and never brightness — which is what
   * lets the knob read at all against the near-black default backdrop,
   * where
   * an honest additive environment term would contribute nothing. */
  vec3 envTint(vec3 n) {
    vec3 e = mix(uBgBottom, uBgTop, n.y * 0.5 + 0.5);
    return mix(vec3(1.0), e / max(max(e.r, max(e.g, e.b)), 1.0e-4), uEnvLight);
  }
#if SURFACE_GROUND_PLANE
  uniform float uGroundY;
  uniform float uGroundFadeStart;
  uniform float uGroundFadeEnd;
  uniform float uGroundBallR;
  uniform vec3 uGroundBallC;
  uniform vec3 uGroundAlbedo;
  uniform int uGroundPattern;
  uniform float uGroundTileScale;
  uniform float uGroundEmission;
  /** The pentagrid floor's 32-float wire (fractal/pentagrid-floor.ts's
   * packFloorPentagridUniforms): seed offset xy, rhombus scale, five family
   * normals xy, five phason shifts, the color-rule id, the palette's
   * a/b/c/d, grout. Present with every floor variant; read only by the
   * pattern-2 branch below. */
  uniform float uPentagridData[32];
  /** The ONE body both GLSL tracers and the WGSL compute kernel splice —
   * pentagridFloorAlbedoSource's GLSL emission, beside the checker branch
   * it dispatches against (the checker text stays inline). It sits here,
   * before the finish lighting block below, so that block's room body can
   * call it in the reflection path: GLSL needs declaration before use, and
   * the direct path (shadeGroundPlane below) and the reflection must
   * agree. */
${pentagridFloorAlbedoSource(PENTAGRID_FLOOR_GLSL)}
#endif
#if SURFACE_FINISH
  /** The parametric lighting composition — fractal/surface-finish.ts's
   * ONE body template, emitted in the GLSL dialect (the WGSL shade entry
   * emits the same text in its own), so the three shader mirrors cannot
   * drift on the arithmetic. It reads uLightDir/uAmbient/uEnvLight and
   * the uBgTop/uBgBottom pair above, and at the classic lanes reproduces
   * the fixed formula in main()'s #else branch VALUE for value — never
   * byte for byte, which is why it is define-gated rather than shipped. */
  ${surfaceFinishShadeSource(SURFACE_FINISH_GLSL, true, true)}
#endif
  ${backgroundShapeSource(BACKGROUND_SHAPE_GLSL)}
  /** Angular pixel footprint of the ACTIVE buffer (scene-set per frame):
   * sizes the shading probes (normal offsets, ray dither) to the pixels
   * actually being rendered. NOT the hit test's epsilon — see
   * uAcceptPixelEps. */
  uniform float uPixelEps;
  /** Angular pixel footprint of the FULL-RESOLUTION frame (the settle /
   * capture buffer), scene-set per frame and tier-INDEPENDENT: the
   * march's hit acceptance, the grid's no-hit proof, and the DE's cutoff
   * all run at max(uAcceptPixelEps * t, uBoundingRadius * uHitFloor) in
   * EVERY tier. A tier may coarsen sampling, never acceptance: scaling
   * the acceptance epsilon with a preview's smaller buffer let it cross
   * the fold DE's loose-but-valid plateau band (fold-branch region floors
   * measure DE/D as low as 0.13 near fold faces, vs 0.6+ on affine
   * systems), which rendered entire box-face shells as crisp phantom
   * geometry on coarse rungs — solid faces the settle frame then erased,
   * except fold systems settle slowest, so the phantom was what users
   * actually saw. Pinning acceptance to the full-resolution epsilon makes
   * a preview unable to accept any hit the settle frame would reject;
   * measured on the phantom-face repro (CPU march emulation, 40-step
   * preview
   * budget): phantom hits 2 -> 0, hole cost 0.4-0.9% of true hits. */
  uniform float uAcceptPixelEps;
  /** Where inside its pixel THIS pass aims (the WebGL arm's
   * supersampling, the compute arm's shape in strip vocabulary). .xy is
   * the offset in UV, .zw the SAME offset in pixels; the scene derives
   * both from surface-compute.ts's subPixelSample, so the two engines
   * walk one R2 sequence. All zero is the pixel CENTRE, which is what
   * every single-pass trace writes — a preview, a thumbnail, an offline
   * force frame, and pass 0 of a supersampled settle — so the two reads
   * below add exactly 0.0 there and the frame is the pre-supersampling
   * frame value for value.
   *
   * TWO reads, deliberately. The ray's own UV moves (that is the sample),
   * and the march-start dither's hash takes the JITTERED pixel so passes
   * do not share a t offset — an identical dither under a moved ray would
   * correlate the banding it exists to break, and averaging would not
   * cancel it. The BACKGROUND gradient below reads the unjittered vUv on
   * purpose: it is a smooth ramp with nothing to alias, and it has to
   * agree with the seed the untraced strips still show. */
  uniform vec4 uPixelJitter;

  /** Empty-space-skipping grid, the CPU-built surface-grid.ts cube
   * uploaded as a 3D texture: each texel is a conservative distance floor
   * good for EVERY point of its cell (DE at the cell center minus the
   * cell's half-diagonal, f32-floored — see that module's validity
   * chain), 0 where no positive floor could be certified. NEAREST-sampled
   * so a lookup reads exactly the cell the point is in — interpolated
   * floors of NEIGHBOR cells would not be valid here. 0 while no grid has
   * arrived (uGridEnabled 0 keeps the
   * march off the placeholder anyway). */
  uniform sampler3D uGridTex;
  /** 1 / (2 * halfExtent) of the grid cube: world point -> texture
   * coordinate is p * uGridInvSpan + 0.5 (the cube is origin-centered,
   * like the traced sphere it covers). */
  uniform float uGridInvSpan;
  /** 1 once a grid for the ACTIVE system is uploaded, else 0 — and, in
   * balloon mode, 0 whenever the shell fails to clear the grid box (the
   * balloon's per-frame validity gate, setSurfaceGridEnabled's
   * write). */
  uniform float uGridEnabled;

  in vec2 vUv;
  layout(location = 0) out vec4 outColor;
  layout(location = 1) out vec4 outTraceLayer;

  /** RGB = coverage/fog/beta; A = signed CoC (focus 128, uncovered 255). */
  vec4 traceLayer(float coverage, float fog, float cameraDepth) {
    float beta = 1.0 - coverage +
      coverage * fog * (1.0 - uFogTintStrength);
    float coc = coverage > 0.0
      ? clamp(
          (cameraDepth - uFocusPlane.w) / max(uVisibleRadius, 1.0e-6),
          -1.0,
          1.0
        )
      : 1.0;
    float cocCode = (128.0 + 127.0 * coc) / 255.0;
    return vec4(coverage, fog, beta, cocCode);
  }

  /** Per-pixel dither for the march start so grazing rays don't band. */
  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
  }

  /** One sector step of the kaleidoscope sweep (the oracle's stepSector):
   * turn a point BACKWARD by 2*PI/uSymOrder in the symmetry plane. That
   * is the transpose of the rotation copy k applies AFTER its base map, so
   * descending through the copy un-rotates first; transposing a single-plane
   * rotation flips the sign of sin alone, which is why one (cos, sin) pair
   * of the FORWARD step drives every sector. */
  vec3 stepSector(vec3 p) {
    float c = uSymStep.x;
    float s = uSymStep.y;
    if (uSymPlane == 0) {
      return vec3(p.x, c * p.y + s * p.z, -s * p.y + c * p.z);
    }
    if (uSymPlane == 1) {
      return vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z);
    }
    return vec3(c * p.x + s * p.y, -s * p.x + c * p.y, p.z);
  }

  /** The fold's three AUTHORED lengths, re-expressed in the branch
   * algebra's own terms — surface-de.ts's surfaceFoldRadii field for
   * field. The wire carries the lengths and this derives the rest, once
   * per map per descent level, outside a branch loop that runs up to 81
   * times; at the classic (0.5, 1, 1) every expression is exactly the
   * literal that shipped, so an unparameterized document traces
   * bit-identically. Declared unconditionally: the fold-lens wrapper
   * reads
   * it around an AFFINE core too, where SURFACE_FOLDS is 0. */
  struct FoldRadii {
    float wall;
    float wall2;
    float fixedR;
    float invFixedR;
    float fixedR2;
    float innerScale;
    float innerSigma;
    float outputR;
    float midMinR;
  };

  FoldRadii foldRadiiOf(vec3 f) {
    float mR = f.x;
    float fR = f.y;
    float fR2 = fR * fR;
    float mR2 = mR * mR;
    return FoldRadii(
      f.z,
      2.0 * f.z,
      fR,
      1.0 / fR,
      fR2,
      mR2 / fR2,
      fR2 / mR2,
      fR2 / mR,
      ${SPHEREFOLD_MID_MIN_R} * fR
    );
  }

  /** One extra Hutchinson level on a frozen escaped candidate's own
   * inverse image (the oracle's refinedCert): the certificate becomes
   * childScale * max(r - R, min_j sigmaMin_j * (|invMap_j(img)| - R)) —
   * never below the plain childScale * (r - R). The 4D surface spike
   * measured this exact refinement eliminating every march ghost; the
   * port brings it down from the 4D tracer, closing the balloon membranes
   * the plain certificates painted across attractor voids. "Every map"
   * means every (sector, base map) pair, which the sweep spells out where
   * the expanded
   * slot list used to. */
  // The per-step cone-footprint depth cap is deliberately CPU-ONLY
  // (estimateDistance*'s optional footprint parameter). Every GLSL
  // encoding tried — a mutable global as the descent loop bound, and the
  // same global as an in-loop break under a uniform bound — regressed
  // this variant's already-critical Mesa/Iris fold LINK past the browser
  // watchdog (context lost at entry with the VALIDATE_STATUS-false reset
  // debris; bisected on the real driver). A depth-cap PARAMETER threaded
  // through the overloads (an SSA value, not a global) is the credible
  // future encoding.

#if SURFACE_FOLDS
  // The fold variant defines NO refinedCert at all: its descent folds
  // PLAIN certificates (the oracle's descendFold refine=false path). Two
  // reasons, both measured. Correctness: on fold systems the region
  // floors, not refinement, carry the ghost-killing — deep-void false
  // hits are 0 for both estimators, and refinement adds only a
  // width-bound tail the surface-beam harness discloses rather than gates
  // (refined-on-folds is harness-only; the gates pin the base row this
  // variant marches). Compile survival: refinement's inner (sector x map
  // x branch) sweep inlines into the frontier's innermost loop, and
  // Mesa's compiler already dies on this variant without it (Iris Xe:
  // linkProgram stall, empty info log, context lost). The affine variant
  // below keeps the refined discipline unchanged.
#else
  // The head is UNCONDITIONAL because the body and the descent's refined
  // fold sites are: gating the head on the condensation/schedule/chaos
  // arms (2026-09-26, unifying refinedCert's signature) left the
  // plain-affine build a bare body and dangling brace under the driver's
  // SURFACE_FOLDS=0, and every affine GLSL session bounced at entry —
  // the plain build's own head must always reach the driver.
  float refinedCert(
    vec3 img,
    float r,
    float childScale,
    int depth,
    int currentState
  ) {
#if SURFACE_CONDENSATION
#if SURFACE_CHAOS
    float inner = condensationTerm(img, 1.0, depth, currentState).x;
#else
    float inner = condensationTerm(img, 1.0, depth).x;
#endif
#else
    float inner = 1e30;
#endif
#if SURFACE_SCHEDULE
    vec4 currentBound = surfaceLevelBound(depth);
    vec4 childBound = surfaceLevelBound(depth + 1);
    int mapBegin = surfaceLevelMapBegin(depth);
    int mapEnd = surfaceLevelMapEnd(depth);
    int symOrder = surfaceLevelSymOrder(depth);
#endif
    vec3 sImg = img;
#if SURFACE_SCHEDULE
    for (int k = 0; k < symOrder; k++) {
#else
    for (int k = 0; k < uSymOrder; k++) {
#endif
      if (k > 0) {
        sImg = stepSector(sImg);
      }
#if SURFACE_SCHEDULE
      for (int j = mapBegin; j < mapEnd; j++) {
#else
      for (int j = 0; j < uMapCount; j++) {
#endif
#if SURFACE_SCHEDULE
#if SURFACE_HIDDEN
        if (surfaceRootHides(j, depth)) continue;
#endif
#endif
#if SURFACE_CHAOS
        int nextState = surfaceChaosChildState(depth, j);
        if (!surfaceChaosAllows(currentState, nextState)) continue;
#endif
#if SURFACE_POST
        vec3 jImg = uInvM[j] * applyMapPost(j, sImg) + uInvT[j];
#else
        vec3 jImg = uInvM[j] * sImg + uInvT[j];
#endif
#if SURFACE_SCHEDULE
        inner = min(
          inner,
          uSigmaMin[j] * (length(jImg - childBound.xyz) - childBound.w)
        );
#else
        inner = min(
          inner,
          uSigmaMin[j] *
            (length(jImg - stateBoundCenter(j)) - stateBoundRadius(j))
        );
#endif
      }
    }
#if SURFACE_SCHEDULE
    return childScale * max(r - currentBound.w, inner);
#else
    return childScale * max(r - stateBoundRadius(currentState), inner);
#endif
  }
#endif
#if SURFACE_CONDENSATION
  /** The oracle's expandPreBandStamps: one Hutchinson level past an
   * evicted in-ball candidate whose level is still below the band (the
   * caller's own !condensationBandOpenAtNextDepth(depth) gate). When the
   * band opens exactly one level further down, each (sector, map)
   * grandchild folds its escape certificate when it leaves its ball,
   * refined as the walk's own are, under the same last-level gate one
   * level deeper. Otherwise, and always on the band's last level, it
   * folds the C0 term at the band's first enabled level, the same term the beam's own children fold at
   * generation. A stamp at the query through an in-ball chain folds
   * negative; the subtree's deeper levels fall to the accepted
   * residual-drop class, exactly as they already do behind evictions at
   * band-open levels. When the band opens deeper still, the piece folds
   * its bare ball terminal here. The child arithmetic mirrors the descent
   * loop's own (sector sweep, post inverse, then base inverse), so the two
   * cannot drift.
   *
   * A fold program's grandchildren are its maps' fold BRANCHES, decoded
   * here from the branch index alone and measured against the level ball,
   * with the frontier's floor-vs-best prune and floor-raised certificate,
   * plain as every fold certificate here is (expandPreBandStampsFold). */
  void condensationExpandStamps(
    vec3 eQ,
    float eScale,
    float eR,
    int eState,
#if SURFACE_FOLDS
    float eFloor,
#endif
    int depth,
    inout float best
  ) {
    // The evicted piece's own level; its grandchildren sit one below.
    depth++;
    if (!condensationBandOpenAtNextDepth(depth)) {
#if SURFACE_SCHEDULE
      eR -= surfaceLevelBound(depth).w;
#else
#if SURFACE_FOLDS
      eR -= uBoundingRadius;
#else
      eR -= stateBoundRadius(eState);
#endif
#endif
      best = min(best, eScale * eR);
      return;
    }
#if SURFACE_SCHEDULE
    int begin = surfaceLevelMapBegin(depth);
    int end = surfaceLevelMapEnd(depth);
    int sectors = surfaceLevelSymOrder(depth);
#else
    int begin = 0;
    int end = uMapCount;
    int sectors = uSymOrder;
#endif
    // The grandchildren's certificate carries the same last-level gate the
    // walk's own certificates do, one level deeper than the loop's.
    bool gLast =
      uMapCount > 0 && !condensationFutureAfterChild(depth + 1, uMapCount);
    vec3 sQ = eQ;
    for (int k = 0; k < sectors; k++) {
      if (k > 0) sQ = stepSector(sQ);
      for (int j = begin; j < end; j++) {
#if SURFACE_SCHEDULE
#if SURFACE_HIDDEN
        if (surfaceRootHides(j, depth)) continue;
#endif
#endif
        int childState = -1;
#if SURFACE_CHAOS
        childState = surfaceChaosChildState(depth, j);
        if (!surfaceChaosAllows(eState, childState)) continue;
#endif
#if SURFACE_SCHEDULE
        vec4 ball = surfaceLevelBound(depth + 1);
#else
#if SURFACE_FOLDS
        vec4 ball = vec4(uBoundCenter, uBoundingRadius);
#else
        vec4 ball =
          vec4(stateBoundCenter(childState), stateBoundRadius(childState));
#endif
#endif
#if SURFACE_POST
        vec3 pre = applyMapPost(j, sQ);
#else
        vec3 pre = sQ;
#endif
        float sigma = uSigmaMin[j];
#if SURFACE_FOLDS
        float floorCert = 0.0;
        vec4 fp = uFoldParams[j];
        int kind = int(fp.x);
        int branchCount =
          kind == 0 ? 1 : kind == 1 ? 27 : kind == 2 ? 3 : 81;
        float regionScale = eScale * fp.z / sigma * uFoldRadii[j].w;
        FoldRadii fr = foldRadiiOf(uFoldRadii[j].xyz);
        vec3 u = pre * fp.y;
        float ru = length(u);
        // Distances to the two sphere regions; negative means inside, and
        // eFloor >= 0 absorbs that below.
        float outerRd = fr.fixedR - ru;
        float innerRd = ru - fr.outputR;
        for (int b = 0; b < branchCount; b++) {
          float branchRd = 0.0;
          if (kind != 0) {
            pre = u;
            sigma = 1.0;
            if (kind != 1) {
              int s = kind == 2 ? b : b / 27;
              if (s == 0) {
                branchRd = outerRd;
              } else if (s == 1) {
                pre *= fr.innerScale;
                sigma = fr.innerSigma;
                branchRd = innerRd;
              } else {
                if (ru < fr.midMinR) {
                  if (!gLast) best = min(best, max(regionScale * outerRd, eFloor));
                  if (kind == 3) b += 26;
                  continue;
                }
                pre *= fr.fixedR2 / (ru * ru);
                sigma = ru * fr.invFixedR;
                branchRd = max(outerRd, innerRd);
              }
            }
            if (kind != 2) {
              // Per axis: 0 the identity, +1 the upper wall, -1 the lower.
              vec3 side = vec3((ivec3(b, b / 3, b / 9) + 1) % 3 - 1);
              vec3 id = 1.0 - abs(side);
              branchRd = max(branchRd, sigma * length(
                max(mix(side * pre, abs(pre), id) - fr.wall, 0.0)
              ));
              pre = mix(side * fr.wall2 - pre, pre, id);
            }
            sigma *= fp.z;
          }
          floorCert = max(eFloor, regionScale * branchRd);
          if (floorCert > 0.0 && floorCert >= best) continue;
#endif
          vec3 img = uInvM[j] * pre + uInvT[j];
          float r = length(img - ball.xyz);
          if (!gLast && r > ball.w) {
            float cert = eScale * sigma * (r - ball.w);
#if SURFACE_FOLDS
            best = min(best, max(cert, floorCert));
#else
            if (cert < best) best = min(
              best,
              refinedCert(img, r, eScale * sigma, depth + 1, childState)
            );
#endif
          } else {
            condensationFold(img, eScale * sigma, depth + 1
#if SURFACE_CHAOS
              , childState
#endif
              , best);
          }
#if SURFACE_FOLDS
        }
#endif
      }
    }
  }
#endif

  /**
   * Both surfaceDE overloads mirror estimateDistanceRefined in
   * src/fractal/surface-de.ts (the tested CPU oracle) — any change there
   * must land in BOTH bodies here, and vice versa. Width-4 BEAM
   * inverse-map descent (paired A/B chains, plus the rank-3/4 validity
   * slots; the CPU oracle's beamWidth is always 4 in production builds,
   * so the tracer hardcodes it): each level expands every live chain
   * through every map — every (kaleidoscope sector, base map) pair, swept
   * rather than stored — and ranks the four smallest-key candidates by
   * chainScale * (r - R) — the best two continue as the next A/B chains,
   * and ranks 3/4 continue as extra chains ONLY while their image stays
   * in-sphere, folding the same REFINED certificate below the moment they
   * escape instead — and folds every OTHER escaped candidate's REFINED
   * certificate (refinedCert above) into the running min — so surfaces
   * reachable through a shallower or second-nearest branch are never
   * overshot, and barely-escaped siblings no longer freeze the near-zero
   * plain bounds that false-hit as balloons — while chains A/B keep
   * refining down to their terminal last-value bound (folded PLAIN when a
   * chain escapes past uEscapeRadius or the depth cap ends the loop,
   * exactly as the oracle keeps them; validity chains fold no cap
   * terminal at all — see the promote comment below). Every refined fold
   * site carries the oracle's laziness guard: refinement can only RAISE a
   * certificate, so a fold whose PLAIN certificate already fails to beat
   * the running min is skipped whole — bit-exact, and it caps the inner
   * sweeps at the folds that actually advance the min. See the oracle
   * module's doc for the validity argument and the measured numbers. 1e30
   * stands in for Infinity (slot-occupancy tests use < 1e29): with sigma
   * products <= 1 and real distances O(1..10) it can never be confused
   * for a real bound. This plain overload is the workhorse (march,
   * normals, shadow, occlusion); the out-param overload below adds
   * hit-shading extras.
   *
   * EARLY-OUT CUTOFF, mirroring the oracle's cutoff parameter. The march
   * needs a HIT DECISION, not a distance, so it passes its own acceptance
   * epsilon and the descent stops as soon as the value it would return is
   * already below it. A cutoff of 0.0 — the zero-argument overload below,
   * every tap that needs the DISTANCE — is the full descent. Above the
   * cutoff the value is the full-descent one (early exits only ever
   * return BELOW it, so step lengths never drift); below it, the full
   * descent would have landed below too, so the hit verdict is identical.
   * Both rest on best only ever FALLING, and on the exits testing it only
   * after a fold has SETTLED it — refined, here — never on the raw plain
   * certificate that gates the fold. Exiting on the latter would re-open
   * the balloon ghosts refinement exists to kill: a barely-escaped
   * sibling dips under the epsilon, the full descent lifts it back above.
   *
   * SPHERE FLOOR, mirroring the oracle's own unconditional exit. Once
   * best falls to or below sphereBound the return is already pinned at
   * sphereBound * uFinalSigmaMin — the epilogue clamps through max(best,
   * sphereBound), and best only ever falls, so no later fold can lift the
   * clamp back off sphereBound. The descent therefore exits the instant
   * best <= sphereBound, unconditionally — no cutoff involved. Unlike the
   * cutoff exit above, this one is value-exact for EVERY caller,
   * including a cutoff of 0.0 (the zero-argument overload below): it
   * returns the full-descent value bit-for-bit, always. Live on
   * anisotropic maps (certificates lose a sigmaMin/sigmaMax factor per
   * level and dip under the floor); provably dead on isotropic
   * invariant-ball maps, where certificates never dip (see the oracle's
   * paragraph).
   *
   * FOLD SYSTEMS compile the WIDE-FRONTIER variant instead — the oracle's
   * descendFold, selected by the SURFACE_FOLDS define at system-set time
   * so the affine ladder text above stays byte-for-byte what shipped: a
   * FOLD_W-slot frontier replaces the four ladder slots (fold maps spawn
   * 27/3/81 branch candidates and whole sets stay in-sphere at once),
   * every candidate carries a REGION FLOOR (the strongest scale * |w| *
   * regionDist certificate of its branch history) that its keys,
   * certificates and cap terminals are raised to, tuples dropped off the
   * frontier fold their floor (the drop-fold rule — validity at any
   * width), and candidates whose floor already reaches the running min
   * are pruned outright. Two deliberate departures from the affine
   * variant's shape, both forced by real drivers (Mesa on Iris Xe died
   * compiling the first cut — linkProgram stall, empty info log, lost
   * context): the frontier is stored UNSORTED with a tracked worst slot
   * (one indexed write + a fixed-bound read-only rescan, where the sorted
   * insert-shift's data-dependent chains killed the compiler), and the
   * variant marches the oracle's refine=false path — PLAIN certificates,
   * no refinedCert at all (see the fold refinedCert note above: on fold
   * systems the region floors carry the ghost-killing, and base is the
   * production estimator the harness gates). See descendFold's doc for
   * the measured numbers.
   */
#if SURFACE_BALLOON
// The balloon inverted-union scene. The wrapper at the bottom of this
// file composes fractal/balloon-de.ts's estimateBalloonDistance over the
// compiled variant's public DE — this rename points every variant's
// public definitions at surfaceDEFractal so the wrapper can own the
// public names, the SURFACE_FOLD_LENS idiom one level further out.
// uBalloon* are packed by setSurfaceBalloon from buildBalloon's
// convention: center + MARGINED rho (the bound's divisor), R in world
// units, uBalloonFar = BALLOON_FAR_CAP_RHO * raw ball radius.
uniform vec3 uBalloonCenter;
uniform float uBalloonR;
uniform float uBalloonRho;
uniform float uBalloonFar;
// The echo's own tint, packed by packSurfaceBalloonTint: mixed into the
// BASE COLOUR of a shell hit, before lighting, so the shell still shades
// as geometry and the specular stays untinted — the envTint precedent.
// Declared inside this arm, the SURFACE_BULB precedent: no other variant
// pays these bytes. Strength 0 is the default and mix(x, y, 0.0) == x
// exactly, so an unset tint is today's frame byte for byte.
uniform vec3 uBalloonTint;
uniform float uBalloonTintStrength;
// Independent balloon gradient. Disabled is explicit inherit: the shell
// keeps the already-resolved base colour and performs no texture lookup.
uniform sampler2D uBalloonColorLUT;
uniform float uBalloonPaletteEnabled;
#define surfaceDE surfaceDEFractal
#endif
#if SURFACE_SPHERE_INVERSION
${sphereInversionArmGlsl()}
#else
#if SURFACE_ESCAPE
  /** Escape-time render, a LIST: the FORWARD affine (M, t) of every CHAIN
   * LINK and its (kind, w, |w|·sigma_max(M), unused) quartet, uMapCount
   * slots live — the document's own transform list IS the formula
   * sequence (escape-de.ts's THE TRANSFORM LIST IS THE SEQUENCE).
   * Declared INSIDE the arm, the SURFACE_BULB precedent: an array per
   * link is the one uniform block the descent variants would pay real
   * EMITTED bytes for (uniforms are live tokens; they survive the strip)
   * and could never read. t is the PRE-fold offset; the per-iteration offset is the
   * query point (the Mandelbrot form). kind is escape-de.ts's
   * EscapeLinkKind — the three folds, plus the two POWER maps at 4 and 5.
   * BOTH TAILS ARE STILL UNUSED (uEscParams[i].w and uEscRadii[i].w): the
   * one flag this wire has gained since rides uEscLogForm below instead,
   * because it is one number per CHAIN and not
   * one per link. */
  uniform mat3 uEscM[MAX_MAPS];
  uniform vec3 uEscT[MAX_MAPS];
  uniform vec4 uEscParams[MAX_MAPS];
  /** Each LINK's own fold lengths, SQUARED for the sphere pair:
   * (minRadius^2, fixedRadius^2, boxLimit, unused), which is the form
   * EscapeLink keeps and the form fR2/clamp(r2, mR2, fR2) wants. A chain
   * may hold a different apparatus per link, so this is per-slot like the
   * three above and not a single uniform. */
  uniform vec4 uEscRadii[MAX_MAPS];
  /** Read the terminal radius through the Boettcher/Green's form 0.5*r*ln
   * r / dr (1) or the fold family's linear r / dr (0) —
   * EscapeDE.logEstimate, which is true exactly when some link is a POWER
   * map. A chain-level flag and not a per-link one: the estimate is read
   * once, after the orbit, and making it depend on WHICH link happened to
   * terminate would put a 1.4x step across every boundary between the two
   * (the multiplier 0.5*ln r is continuous in r; a per-link switch would
   * not be). This is the flag the block above once reserved a params tail
   * for — a scalar instead, since a per-link slot is the wrong shape for
   * one number per chain (the WGSL kernel, whose params block has no
   * scalars to spare, does
   * ride that tail). */
  uniform int uEscLogForm;

  /** The CHAIN TWIST's pre-composed isometry — twist.ts's block, the
   * shared vocabulary the twisted Menger family reads — as the orbit
   * applies it: v <- R(f(v) + q + off) at EVERY link (escape-de.ts's
   * CHAIN TWIST paragraph). uEscTwistM rows + uEscTwistB in q <- R q + b
   * form (b = R·off), uEscTwist the on-flag; the per-eval anchor
   * R·q + twistB is folded into the bodies at runtime from these (the
   * CPU hoists it once per query, and so do the bodies below). One set
   * per CHAIN — the twist is chain-level, like uEscLogForm — declared
   * INSIDE the arm so no other variant pays the bytes. Flag 0 runs the
   * untwisted line verbatim, and the uploader fills identity/zero rows
   * then, so the uniforms never carry an uninitialized word. */
  uniform int uEscTwist;
  uniform mat3 uEscTwistM;
  uniform vec3 uEscTwistB;

#if SURFACE_SHAPE_TRAP
  /** The shape trap's LIVE pose/mode quantities (escape-de.ts's
   * resolveShapeTrap fields; the shape GEOMETRY is baked below at
   * resolve time, the WGSL core's create-time decision). uTrapPose is
   * (position.xyz, invScale); uTrapParams is (mode, threshold, fade,
   * unused) — the same value set as the WGSL trapP lane in this arm's own
   * idiom. Declared INSIDE the arm, the uBulb* precedent: no other
   * variant pays these bytes. */
  uniform mat3 uTrapInvRot;
  uniform vec4 uTrapPose;
  uniform vec4 uTrapParams;
#if SURFACE_TRAP_GEOMETRY
  /** Inclusive zero-based post-link levels whose posed SDF joins the
   * escape set. Geometry is a resolved arm so color-only traps keep their
   * shipped source and arithmetic byte for byte. */
  uniform ivec2 uTrapGeometryLevels;
#endif
//__SURFACE_TRAP_SDF__
#if SURFACE_TRAP_GEOMETRY
  /** The one pose/SDF evaluation shared by geometry and color in the
   * hit-info orbit. The similarity's value factor is restored only at the
   * geometry use site by dividing through invScale. */
  float trapLocalSdf(vec3 pOrbit) {
    vec3 tl = (uTrapInvRot * (pOrbit - uTrapPose.xyz)) * uTrapPose.w;
    return surfaceTrapSdf(tl);
  }
  float trapCandidateFromLocal(float localSdf, int stepIdx) {
    return localSdf * __SURFACE_TRAP_INV_NORM__ *
      (1.0 + uTrapParams.z * float(stepIdx));
  }
#else
  /** escape-de.ts's shapeTrapCandidate in f32 — pose inverse WITHOUT the
   * value factor (distances in the shape's own local units), normalized
   * by the baked bounding radius so the channel is scale-relative, then
   * the fade-by-index weight. */
  float trapCandidate(vec3 pOrbit, int stepIdx) {
    vec3 tl = (uTrapInvRot * (pOrbit - uTrapPose.xyz)) * uTrapPose.w;
    return surfaceTrapSdf(tl) * __SURFACE_TRAP_INV_NORM__ *
      (1.0 + uTrapParams.z * float(stepIdx));
  }
#endif
  /** escape-de.ts's shapeTrapValue: min mode clamps the closest weighted
   * approach; threshold mode sweeps the first crossing over
   * [0, threshold] and reads 1.0 when nothing crossed (the resolver
   * floors the threshold, so the division is total). */
  float trapValue(float best, float cross) {
    if (uTrapParams.x < 0.5) {
      return clamp(best, 0.0, 1.0);
    }
    if (cross <= ${SHAPE_TRAP_NO_CROSSING}) {
      return 1.0;
    }
    return clamp(cross / uTrapParams.y, 0.0, 1.0);
  }

#endif
  /** escape-de.ts's foldQueryIntoSector — the kaleidoscope as a
   * QUERY-SPACE wedge fold, applied ONCE before the orbit (never inside
   * it: the escape set of v <- F(v) + p inherits a rotation only when F
   * commutes with it, which no added rotation arranges). The fold is
   * DIHEDRAL, rotations AND mirrors, and that is forced rather than
   * chosen — the cyclic fold the chaos game uses JUMPS across sector
   * seams, and a discontinuous map has no Lipschitz bound at all, so the
   * estimate would certify empty balls straight through the seam. g is
   * 1-Lipschitz and an isometry per sector, so the orbit is seeded AND
   * offset by g(p), the rendered set is exactly g^-1(M), and neither the
   * marching ball nor dr's "+ 1" needs a new term (the oracle's module
   * doc carries the argument). uSymOrder <= 1 returns the point
   * untouched, which is what keeps an unsymmetrised document
   * bit-identical to the pre-kaleidoscope escape arm's. Plane codes are
   * surface-de.ts's SYM_PLANE_CODE (0 = yz, 1 = xz, 2 = xy), and the two
   * axes per plane are the oracle's own ia/ib. Landing exactly on a
   * sector boundary is consistent either way a round() breaks the tie
   * (the two roundings differ by a reflection the mirror then undoes), so
   * GLSL's implementation-defined
   * half-way rule costs nothing here. */
  vec3 foldQuerySector(vec3 p) {
    if (uSymOrder <= 1) {
      return p;
    }
    float a = uSymPlane == 0 ? p.y : p.x;
    float b = uSymPlane == 2 ? p.y : p.z;
    float sector = 6.283185307179586 / float(uSymOrder);
    // Rotate BACK by the nearest whole sector, then mirror across the
    // first axis: a composition of half-space reflections, hence the
    // reflection group's fundamental-domain retraction.
    float turn = round(atan(b, a) / sector) * sector;
    float c = cos(turn);
    float s = sin(turn);
    float fa = a * c + b * s;
    float fb = abs(b * c - a * s);
    if (uSymPlane == 0) {
      return vec3(p.x, fa, fb);
    }
    if (uSymPlane == 1) {
      return vec3(fa, p.y, fb);
    }
    return vec3(fa, fb, p.z);
  }

  /** The SURFACE_BULB arm's bulbPow8, duplicated CHARACTER FOR CHARACTER:
   * the two forward-orbit arms are ALTERNATIVES — each replaces the
   * descent bodies wholesale, so surfaceFragmentFor refuses the pair and
   * neither can see a definition emitted inside the other — and a chain
   * LINK of kind 4 needs this map. Both mirror variations.ts's
   * triplexPow8, which is the definition; the test that
   * diffs the two arms' bodies is what keeps this copy honest. */
  vec3 bulbPow8(vec3 y, float r2) {
    float a = y.x * y.x + y.y * y.y;
    float z2 = y.z * y.z;
    float r4 = r2 * r2;
    float vz = 128.0 * z2 * z2 * z2 * z2 - 256.0 * z2 * z2 * z2 * r2 +
      160.0 * z2 * z2 * r4 - 32.0 * z2 * r4 * r2 + r4 * r4;
    float s = 128.0 * z2 * z2 * z2 * y.z - 192.0 * z2 * z2 * y.z * r2 +
      80.0 * z2 * y.z * r4 - 8.0 * y.z * r4 * r2;
    float rho = sqrt(a);
    float inv = rho > 0.0 ? 1.0 / rho : 0.0;
    float u1 = y.x * inv;
    float v1 = y.y * inv;
    float u2 = u1 * u1 - v1 * v1;
    float v2 = 2.0 * u1 * v1;
    float u4 = u2 * u2 - v2 * v2;
    float v4 = 2.0 * u2 * v2;
    float u8 = u4 * u4 - v4 * v4;
    float v8 = 2.0 * u4 * v4;
    return vec3(rho * s * u8, rho * s * v8, vz);
  }

  /**
   * Escape-time fold DE, CYCLING through the chain, mirroring
   * escape-de.ts's estimateEscapeDistance: iterate the chain's fold maps
   * FORWARD from the query with ONE shared scalar running derivative (the
   * Buddhi/Rrrola Mandelbox form), DE = |v| / dr. This variant REPLACES
   * the inverse-descent bodies wholesale — the whole #else arm below is
   * not compiled — and it is phone-cheap: ~30 branchless folds per link
   * per evaluation, no frontier, no branches. cutoff is accepted for
   * signature parity and ignored: the loop is fixed-cost, so the full
   * value is always returned, trivially satisfying the cutoff contract
   * (every return IS the cutoff-0 result).
   *
   * CYCLING, NOT CHAINING (the oracle's measured verdict):
   * Mandelbulber2's seq->GetSequence(i) — step i applies link i mod n,
   * with "+ q" and the bailout test after EACH link, never after all n
   * (chaining lets n folds compound between derivative floors and fattens
   * the set to 37.1% of the bailout ball at six links against cycling's
   * 0.2%, which is the "object WAS its own bounding sphere" defect the
   * Mandelbrot form fixed, returning). A PASS is one full cycle, so the
   * loop runs uMaxDepth * uMapCount single- link steps and uMaxDepth
   * keeps meaning "how many times is each link applied" at any chain
   * length — the preview tier's depth clamp included.
   */
  float surfaceDE(vec3 p, float cutoff) {
    vec3 q = foldQuerySector(p);
    vec3 v = q;
    float dr = 1.0;
    float r = length(v);
    int n = uMapCount;
    int steps = uMaxDepth * n;
    int li = 0;
#if SURFACE_TRAP_GEOMETRY
    float trapDistance = 1.0e30;
#endif
    // The CHAIN TWIST's per-eval anchor — R·q + b — hoisted out of the
    // loop so a step pays one mat-vec and one add, the CPU oracle's own
    // factoring (escape-de.ts's CHAIN TWIST paragraph). Flag 0 skips it.
    vec3 twistAnchor = uEscTwist != 0
      ? uEscTwistM * q + uEscTwistB
      : vec3(0.0);
    for (int i = 0; i < steps; i++) {
      // The ORBIT BAILOUT, not the marching ball: the set is defined by
      // the orbit staying inside ESCAPE_TIME_RADIUS, while
      // uBoundingRadius is the QUERY-space ball the tracer enters/exits
      // against — grown by the chain twist's offset length, so it cannot
      // double as this test (escape-de.ts's MARCHING BALL paragraph; the
      // WGSL core's value body reads the same lane).
      if (r > uEscapeRadius) {
        break;
      }
      vec4 prm = uEscParams[li];
      int kind = int(prm.x);
      vec3 y = uEscM[li] * v + uEscT[li];
      float localL = 1.0;
      // The FOLD family, GUARDED. The two tests below are exhaustive by
      // NEGATION over {1, 2, 3} alone, so a power kind has to be kept out
      // of them rather than added beside them — kind 4 satisfies both !=
      // 2 and != 1 and would silently run both folds.
      // (surface-de-gpu.ts's module doc names exactly that hazard as the
      // reason the Mandelbulb became a sixth CORE rather than a fourth
      // kind; the guard is what makes a fourth and fifth kind safe on
      // this one.)
      if (kind < 4) {
        if (kind != 2) {
          // The box fold (boxfold + mandelbox): per-axis reflections,
          // local factor 1.
          y = clamp(y, -uEscRadii[li].z, uEscRadii[li].z) * 2.0 - y;
        }
        if (kind != 1) {
          // The sphere fold (spherefold + mandelbox): variations.ts's
          // sphereFoldFactor, which IS the local conformal factor.
          float f = uEscRadii[li].y / clamp(dot(y, y), uEscRadii[li].x, uEscRadii[li].y);
          y *= f;
          localL = f;
        }
      } else if (kind == 4) {
        // The triplex 8th power. 8*r^7 is its radial/polar stretch —
        // bulb-de.ts's HEURISTIC factor, under-reading the azimuthal
        // stretch by up to 8x at the poles, which is the same class of
        // slack the folds contribute.
        float r2y = dot(y, y);
        localL = 8.0 * (r2y * r2y * r2y * sqrt(r2y));
        y = bulbPow8(y, r2y);
      } else {
        // The quaternion square on span{1, i, j}, closed there because
        // the v x v term drops. Its 2*|y| is EXACT rather than a
        // bound (quaternion norms multiply) — qjulia-de.ts's certified
        // factor, and the one certified term in the chain's product.
        localL = 2.0 * length(y);
        y = vec3(y.x * y.x - y.y * y.y - y.z * y.z, 2.0 * y.x * y.y, 2.0 * y.x * y.z);
      }
#if SURFACE_POST
      // The link's own POST-AFFINE, forward, before the +q offset — the
      // CPU orbit's rule.
      vec3 fOut = applyMapPost(li, prm.y * y);
#else
      vec3 fOut = prm.y * y;
#endif
      // The Mandelbrot form's offset — the QUERY POINT (folded before
      // the orbit), not the document's t (which stays the pre-fold offset
      // inside y above). The CHAIN TWIST wraps the whole sum —
      // v <- R(f(v) + q + off) — reading the twist's rows + offset with
      // the anchor hoisted above; the untwisted else is the original
      // line, verbatim.
      if (uEscTwist != 0) {
        v = uEscTwistM * fOut + twistAnchor;
      } else {
        v = fOut + q;
      }
      // EVERY LINK CONTRIBUTES ITS OWN FACTOR to the one shared dr, and
      // the "+ 1" — the per-link offset's own derivative — floors it once
      // per link rather than once per pass.
      dr = prm.z * localL * dr + 1.0;
      r = length(v);
#if SURFACE_TRAP_GEOMETRY
      if (i >= uTrapGeometryLevels.x && i <= uTrapGeometryLevels.y) {
        float tLocal = trapLocalSdf(v);
        trapDistance = min(
          trapDistance,
          ${SHAPE_MARCH_SAFETY} * tLocal / (uTrapPose.w * dr)
        );
      }
#endif
      li++;
      if (li == n) {
        li = 0;
      }
    }
#if SURFACE_TRAP_GEOMETRY
    float escapeDistance = uEscLogForm == 0
      ? r / dr
      : (r <= 1.0 ? 0.0 : 0.5 * r * log(r) / dr);
    return min(escapeDistance, trapDistance);
#else
    return uEscLogForm == 0
      ? r / dr
      // The Boettcher/Green's form for a chain that escapes
      // super-exponentially (escape-de.ts's ESTIMATE FORM paragraph).
      // ln r goes NEGATIVE below r = 1, which a converging orbit
      // reaches, and a negative estimate would march the tracer
      // BACKWARDS — returning 0 there is the inside signal and is safe in
      // the direction a sphere tracer needs. bulb-de.ts takes the
      // identical exit.
      : (r <= 1.0 ? 0.0 : 0.5 * r * log(r) / dr);
#endif
  }

  float surfaceDE(vec3 p) {
    return surfaceDE(p, 0.0);
  }

  /** Hit-shading overload: the same loop, with the classic escape-time
   * extras — trap is the CONTINUOUS escape fraction (the canonical Mandelbox palette
   * coordinate), rings/sheets are the orbit's closest radial / y-plane
   * approaches, the same trap vocabulary the IFS variants feed the shared
   * color sources. firstChoice is always 0 (a forward orbit chooses no
   * map — a chain applies every link in turn). */
  float surfaceDE(
    vec3 p,
    out int firstChoice,
    out float trap,
    out float rings,
#if SURFACE_SHAPE_TRAP
    out float sheets,
    out float shapeTrap
#else
    out float sheets
#endif
  ) {
    firstChoice = 0;
    rings = 1.0;
    sheets = 1.0;
    vec3 q = foldQuerySector(p);
    vec3 v = q;
    float dr = 1.0;
    float r = length(v);
    int n = uMapCount;
    int steps = uMaxDepth * n;
    int li = 0;
    int escapedAt = steps;
    // The CHAIN TWIST's per-eval anchor — the value form's hoist.
    vec3 twistAnchor = uEscTwist != 0
      ? uEscTwistM * q + uEscTwistB
      : vec3(0.0);
    // The growth factor of the link whose application produced the current
    // r — the head link's until a step has run, so a one-link document
    // reads uEscParams[0].z at every step exactly as it did before the
    // chain landed.
    float growth = uEscParams[0].z;
    // And its DEGREE, 0 until a step has run — which is also what a FOLD
    // leaves here, so a fold-only chain reads the constant-factor arm
    // below at every step exactly as it did before.
    float lastPower = 0.0;
#if SURFACE_SHAPE_TRAP
    float trapBest = 1.0e30;
    float trapCross = ${SHAPE_TRAP_NO_CROSSING};
#if SURFACE_TRAP_GEOMETRY
    float trapDistance = 1.0e30;
#endif
#endif
    for (int i = 0; i < steps; i++) {
      // The HIT-INFO orbit iterates to the GROWN ball, not the bailout —
      // its rings/sheets/escFrac read uBoundingRadius below and the
      // WGSL hit-info and the CPU carrier sample test the same ball (the
      // value form's ORBIT BAILOUT comment names the split).
      if (r > uBoundingRadius) {
        escapedAt = i;
        break;
      }
      vec4 prm = uEscParams[li];
      int kind = int(prm.x);
      vec3 y = uEscM[li] * v + uEscT[li];
      float localL = 1.0;
      // The FOLD family, GUARDED. The two tests below are exhaustive by
      // NEGATION over {1, 2, 3} alone, so a power kind has to be kept out
      // of them rather than added beside them — kind 4 satisfies both !=
      // 2 and != 1 and would silently run both folds.
      // (surface-de-gpu.ts's module doc names exactly that hazard as the
      // reason the Mandelbulb became a sixth CORE rather than a fourth
      // kind; the guard is what makes a fourth and fifth kind safe on
      // this one.)
      if (kind < 4) {
        if (kind != 2) {
          // The box fold (boxfold + mandelbox): per-axis reflections,
          // local factor 1.
          y = clamp(y, -uEscRadii[li].z, uEscRadii[li].z) * 2.0 - y;
        }
        if (kind != 1) {
          // The sphere fold (spherefold + mandelbox): variations.ts's
          // sphereFoldFactor, which IS the local conformal factor.
          float f = uEscRadii[li].y / clamp(dot(y, y), uEscRadii[li].x, uEscRadii[li].y);
          y *= f;
          localL = f;
        }
      } else if (kind == 4) {
        // The triplex 8th power. 8*r^7 is its radial/polar stretch —
        // bulb-de.ts's HEURISTIC factor, under-reading the azimuthal
        // stretch by up to 8x at the poles, which is the same class of
        // slack the folds contribute.
        float r2y = dot(y, y);
        localL = 8.0 * (r2y * r2y * r2y * sqrt(r2y));
        y = bulbPow8(y, r2y);
      } else {
        // The quaternion square on span{1, i, j}, closed there because
        // the v x v term drops. Its 2*|y| is EXACT rather than a
        // bound (quaternion norms multiply) — qjulia-de.ts's certified
        // factor, and the one certified term in the chain's product.
        localL = 2.0 * length(y);
        y = vec3(y.x * y.x - y.y * y.y - y.z * y.z, 2.0 * y.x * y.y, 2.0 * y.x * y.z);
      }
#if SURFACE_POST
      // The link's own POST-AFFINE, forward, before the +q offset — the
      // value form's rule above (hit-info shares the orbit's arithmetic).
      vec3 fOut = applyMapPost(li, prm.y * y);
#else
      vec3 fOut = prm.y * y;
#endif
      // The CHAIN TWIST wraps the whole sum, exactly as the value body
      // applies it — the hit-info colors what the value body's geometry
      // drew.
      if (uEscTwist != 0) {
        v = uEscTwistM * fOut + twistAnchor;
      } else {
        v = fOut + q;
      }
      dr = prm.z * localL * dr + 1.0;
      r = length(v);
      growth = prm.z;
      // The DEGREE of the link that produced this r — 0 for a fold, which
      // is asymptotically affine and has no exponent to multiply.
      lastPower = kind == 4 ? 8.0 : (kind == 5 ? 2.0 : 0.0);
      rings = min(rings, r / uBoundingRadius);
      sheets = min(sheets, abs(v.y) / uBoundingRadius);
#if SURFACE_SHAPE_TRAP
      // The trap's two accumulators, at exactly the orbit points
      // rings/sheets read (escape-de.ts's ONE formula).
#if SURFACE_TRAP_GEOMETRY
      float tLocal = trapLocalSdf(v);
      float tCand = trapCandidateFromLocal(tLocal, i);
      trapBest = min(trapBest, tCand);
      if (trapCross <= ${SHAPE_TRAP_NO_CROSSING} && tCand < uTrapParams.y) {
        trapCross = tCand;
      }
      if (i >= uTrapGeometryLevels.x && i <= uTrapGeometryLevels.y) {
        trapDistance = min(
          trapDistance,
          ${SHAPE_MARCH_SAFETY} * tLocal / (uTrapPose.w * dr)
        );
      }
#else
      float tCand = trapCandidate(v, i);
      trapBest = min(trapBest, tCand);
      if (trapCross <= ${SHAPE_TRAP_NO_CROSSING} && tCand < uTrapParams.y) {
        trapCross = tCand;
      }
#endif
#endif
      li++;
      if (li == n) {
        li = 0;
      }
    }
    // The CONTINUOUS escape count, not the raw integer. escapedAt is a
    // step function of position, so a palette over it lands adjacent
    // pixels on unrelated colours — confetti, and the more so the finer
    // the structure. Invisible while the escape set was a blob (one
    // iteration count everywhere = one flat colour); the real Mandelbox
    // shows it at once. The orbit leaves the bailout ball by a factor of
    // about growth per step, so how far PAST the radius it landed says
    // where between two counts it really crossed: n -
    // log(r/R)/log(growth). Guarded on having escaped at all (a bounded
    // orbit has r <= R, which would add rather than subtract) and on a
    // growth rate above 1 (below it nothing escapes, and log would flip
    // the sign).
    //
    // The denominator is uMaxDepth, NOT the step budget uMaxDepth * n.
    // escapedAt counts SINGLE-LINK steps and an orbit escapes after a
    // handful of them however long the chain is, so a denominator that
    // multiplies by the link count shrank the reachable slice of the ramp
    // with every link added and a chain painted in the bottom of its
    // palette. The pass budget is chain-length-INVARIANT, which is what a
    // colour coordinate wants; at n = 1 the two are the same expression,
    // so every shipped single-map object renders unchanged, and
    // SURFACE_BULB below has always normalized this way.
    //
    // MEASURED TWICE, by two populations that disagree about the size of
    // the win — recorded together, because the difference is the honest
    // part. Trap [p05 p50 p95]:
    //
    // (a) 20k near-boundary exterior samples per system, drawn uniformly in
    //     the bailout ball and kept where |DE| < 0.02 — the whole surface,
    //     pose-free. Unmoved by the set-extent correction (it never fits
    //     a marching ball), but NOT reproducible from any harness in the
    //     repo either, so read it as a dated record rather than a
    //     re-runnable figure:
    //       mandelboxClassic  1 link  was [0.152 0.291 0.832]  0.9% clamped
    //                                 now  IDENTICAL (same expression)
    //       foldChain         2       was [0.108 0.180 0.716]
    //                                 now [0.216 0.360 1.000] 12.2% clamped
    //       foldChainBoulder  3       was [0.071 0.110 0.575]
    //                                 now [0.214 0.331 1.000] 12.2% clamped
    //       that chain twice  6       was [0.036 0.056 0.439]
    //                                 now [0.215 0.333 1.000] 15.8% clamped
    //
    // (b) chain-speckle.harness.ts's own fixtures, sampled at the PIXELS a
    //     camera actually hits from its pose. TWO READINGS, because that
    //     sheet's marching ball moved under it (the set-extent
    //     correction: fitMarchRadius used to threshold a distance estimate
    //     on a grid, read high, and therefore drew these objects smaller
    //     than they are). The pair from before that correction is what
    //     established the CLAIM:
    //       1 link  was [0.125 0.230 0.757]  now IDENTICAL, 3.99% clamped
    //       2 links was [0.083 0.132 0.313]  now [0.166 0.265 0.626], 1.9%
    //       6 links was [0.043 0.072 0.205]  now [0.256 0.431 1.000], 8.6%
    //     and this is what a run prints TODAY, at the corrected framing —
    //     the sheet computes the clamp share itself now rather than
    //     leaving it to be quoted from a run nobody can repeat:
    //       1 link  [0.149 0.259 1.000]   6.78% clamped
    //       2 links [0.228 0.430 1.000]  10.59%
    //       6 links [0.317 0.710 1.000]  31.44%
    //
    // WHAT BOTH AGREE ON, and it is the claim: n = 1 is unchanged to the
    // bit, and the SYSTEMATIC per-link collapse is gone. The old medians
    // fell by roughly half with every link or two — 0.291/0.180/0.110/0.056
    // in (a), 0.230/0.132/0.072 in (b) — which is the defect, because it
    // tracked the link count rather than the fractal.
    //
    // WHAT THEY DISAGREE ON: whether the result is FLAT in chain length.
    // In (a) two, three and six links land within 0.03 of each other; in
    // (b) six links lands at 1.9x the single map's median and pins its p95
    // at the clamp. Different systems, different populations, so "flat" is
    // not a property this normalizer has — what it has is the absence of a
    // per-link trend. Where a given chain lands is the chain's business.
    //
    // The disclosed cost is the clamp, and the correction moved it UPWARD:
    // 6.78 / 10.59 / 31.44% of the pixels a camera actually hits at one /
    // two / six links (b), up to 15.8% over the whole surface (a). This
    // comment used to read "1.9-8.6% ... at six links (a); ... whole
    // surface (b)", which was wrong three ways at once — the two
    // population labels were swapped against the lists above, 1.9% is the
    // TWO-link row rather than anything at six, and the pixel figures
    // predate the marching-ball correction, which is what moved them. A
    // smaller object inside a larger frame spends its hit pixels on the
    // SILHOUETTE, where orbits escape early; the corrected frame fills
    // with interior pixels whose orbits survive the budget, so the clamp
    // share rose with everything else in that sheet.
    //
    // The longest-surviving orbits — the deepest creases — share the
    // ramp's top with the never-escaped ones. A better trade than the
    // whole object sharing its bottom, and the number to beat if anyone
    // revisits this with a normalizer that does not clamp. Two measured
    // mitigations from the same run: the RAW integer count clamps the
    // identical pixels (6.78 / 10.61 / 31.44%), so this is the
    // coordinate's own saturation and not something the continuous
    // smoothing introduced; and box-averaged over 16 sub-samples the rows
    // read 0.16 / 0.00 / 0.00%, so the flat top-of-ramp PATCHES are a
    // one-sample artifact rather than regions of the object. Read that
    // second one as DIRECTIONAL: it averages the TRAP over 16 sub-samples
    // where the supersampled settle averages the shaded COLOUR over 8, so
    // the shipped settle lands somewhere short of it. Averaging a pinned
    // sample with an unpinned one does not recover what the clamp
    // discarded either way — but it is not a third of the object painted
    // one colour.
    //
    // A SECOND INTERPOLANT, because which one reads the terminal radius
    // depends on the link that PRODUCED it. A fold grows by a constant
    // factor, so the ratio of logs linearises it; a power map multiplies
    // the exponent, so the count is log(log r / log R) / log d — the
    // SURFACE_BULB arm's own expression, with the link's degree in place
    // of its 8. Single-form was worse than merely imprecise on a power
    // link: a pre-scaled one routinely has growth = |w|*sigma_max BELOW 1,
    // so the guard fired, escFrac fell to 0 and the trap degenerated to
    // the raw integer step function this whole comment exists to have
    // removed — the palette confetti, through the back door.
    //
    // AND IT IS PER-TERMINATING-LINK WHERE THE ESTIMATE FORM (uEscLogForm)
    // IS PER-CHAIN, which reads as a contradiction until you ask what each
    // one is a function of. The estimate's multiplier 0.5*ln r is
    // CONTINUOUS in r, so choosing it per link would put a 1.4x step
    // across every boundary between the two — hence one number for the
    // whole chain. The escape count is a COUNT, and the link that carried
    // the orbit out of the ball is the one whose growth law says how far
    // past it the orbit landed. A chain holding both kinds terminates on
    // either, so a chain-level choice here would paint half its own orbits
    // with the wrong law.
    float escFrac = 0.0;
    if (escapedAt < steps) {
      if (lastPower > 1.0) {
        escFrac = clamp(log(log(r) / log(uBoundingRadius)) / log(lastPower), 0.0, 1.0);
      } else if (growth > 1.0) {
        escFrac = clamp(log(r / uBoundingRadius) / log(growth), 0.0, 1.0);
      }
    }
    trap = clamp((float(escapedAt) - escFrac) / float(uMaxDepth), 0.0, 1.0);
    rings = clamp(rings, 0.0, 1.0);
    sheets = clamp(sheets, 0.0, 1.0);
#if SURFACE_SHAPE_TRAP
    shapeTrap = trapValue(trapBest, trapCross);
#endif
#if SURFACE_TRAP_GEOMETRY
    float escapeDistance = uEscLogForm == 0
      ? r / dr
      : (r <= 1.0 ? 0.0 : 0.5 * r * log(r) / dr);
    return min(escapeDistance, trapDistance);
#else
    return uEscLogForm == 0
      ? r / dr
      // The Boettcher/Green's form for a chain that escapes
      // super-exponentially (escape-de.ts's ESTIMATE FORM paragraph).
      // ln r goes NEGATIVE below r = 1, which a converging orbit
      // reaches, and a negative estimate would march the tracer
      // BACKWARDS — returning 0 there is the inside signal and is safe in
      // the direction a sphere tracer needs. bulb-de.ts takes the
      // identical exit.
      : (r <= 1.0 ? 0.0 : 0.5 * r * log(r) / dr);
#endif
  }
#else
#if SURFACE_BULB
  /** Mandelbulb render: the FORWARD affine (M, t) of the single
   * triplex-power map and (sigma_max(M), bailout, twistFlag, unused).
   * Declared INSIDE the arm, unlike the escape variant's uEsc* trio: the
   * other variants would pay these EMITTED bytes (uniforms are live
   * tokens; they survive the strip) for uniforms they can never read. t is the PRE-power
   * offset, a live deformation knob with the textbook Mandelbulb at t =
   * 0; the per-iteration offset is derived from the query point (the
   * Mandelbrot form). The BAILOUT rides .y because it is the ORBIT's
   * ball, which — unlike the escape mode's — is NOT uBoundingRadius:
   * that stays the query-space marching ball. The twist's flag rides .z,
   * a lane packed 0 when absent (the flag-lane lesson's own rule); the
   * twist's composed pair rides the two uniforms beside, the WGSL bulb
   * core's final-transform ballast one render mode over. */
  uniform mat3 uBulbM;
  uniform vec3 uBulbT;
  uniform vec4 uBulbParams;
  /** The chain twist's composed step affine (bulb-de.ts's CHAIN TWIST
   * paragraph): the step matrix m' = M·R and the constant c0 = M·twistB +
   * t, so the twisted orbit is the shipped loop with the step's matrix
   * and offset swapped. */
  uniform mat3 uBulbTwistM;
  uniform vec3 uBulbTwistC;
  bool uBulbTwistFlag() {
    return uBulbParams.z != 0.0;
  }

#if SURFACE_SHAPE_TRAP
  /** The shape trap's live quantities — the SURFACE_ESCAPE arm's trio
   * character for character (the two forward arms are ALTERNATIVES, so
   * neither can see a definition emitted inside the other; the test that
   * diffs the two arms' bodies keeps the copies honest). */
  uniform mat3 uTrapInvRot;
  uniform vec4 uTrapPose;
  uniform vec4 uTrapParams;
//__SURFACE_TRAP_SDF__
  /** escape-de.ts's shapeTrapCandidate in f32 — pose inverse WITHOUT the
   * value factor (distances in the shape's own local units), normalized
   * by the baked bounding radius so the channel is scale-relative, then
   * the fade-by-index weight. */
  float trapCandidate(vec3 pOrbit, int stepIdx) {
    vec3 tl = (uTrapInvRot * (pOrbit - uTrapPose.xyz)) * uTrapPose.w;
    return surfaceTrapSdf(tl) * __SURFACE_TRAP_INV_NORM__ *
      (1.0 + uTrapParams.z * float(stepIdx));
  }
  /** escape-de.ts's shapeTrapValue: min mode clamps the closest weighted
   * approach; threshold mode sweeps the first crossing over
   * [0, threshold] and reads 1.0 when nothing crossed (the resolver
   * floors the threshold, so the division is total). */
  float trapValue(float best, float cross) {
    if (uTrapParams.x < 0.5) {
      return clamp(best, 0.0, 1.0);
    }
    if (cross <= ${SHAPE_TRAP_NO_CROSSING}) {
      return 1.0;
    }
    return clamp(cross / uTrapParams.y, 0.0, 1.0);
  }

#endif
  /** variations.ts's triplexPow8 — the White/Nylander 8th power in its
   * trig-free form: Chebyshev T8/U7 for the polar angle, three complex
   * squarings (de Moivre) for the azimuth, no transcendentals at all. The
   * power is BAKED IN: triplex multiplication is not associative, so p^8
   * is not ((p^2)^2)^2 (they disagree on 48.8% of queries) and every
   * power needs its own closed form — see bulb-de.ts's BULB_POWER doc.
   * r2 is passed in because every caller already has it. */
  vec3 bulbPow8(vec3 y, float r2) {
    float a = y.x * y.x + y.y * y.y;
    float z2 = y.z * y.z;
    float r4 = r2 * r2;
    float vz = 128.0 * z2 * z2 * z2 * z2 - 256.0 * z2 * z2 * z2 * r2 +
      160.0 * z2 * z2 * r4 - 32.0 * z2 * r4 * r2 + r4 * r4;
    float s = 128.0 * z2 * z2 * z2 * y.z - 192.0 * z2 * z2 * y.z * r2 +
      80.0 * z2 * y.z * r4 - 8.0 * y.z * r4 * r2;
    float rho = sqrt(a);
    float inv = rho > 0.0 ? 1.0 / rho : 0.0;
    float u1 = y.x * inv;
    float v1 = y.y * inv;
    float u2 = u1 * u1 - v1 * v1;
    float v2 = 2.0 * u1 * v1;
    float u4 = u2 * u2 - v2 * v2;
    float v4 = 2.0 * u2 * v2;
    float u8 = u4 * u4 - v4 * v4;
    float v8 = 2.0 * u4 * v4;
    return vec3(rho * s * u8, rho * s * v8, vz);
  }

  /**
   * Mandelbulb DE, mirroring bulb-de.ts's estimateBulbDistance: iterate
   * the single triplex-power map FORWARD from y_0 = M p + t with a scalar
   * running derivative, and read the Boettcher log estimate 0.5 * |y| *
   * ln|y| / dr off |y| — the PRE-power vector, never the post-power one
   * (the oracle's WHICH VECTOR THE ESTIMATE READS paragraph; mixing the
   * two silently renders a different object). This variant REPLACES the
   * inverse-descent bodies wholesale, exactly as SURFACE_ESCAPE does, and
   * is cheaper than that one: uMaxDepth (16 full, preview-clamped)
   * branchless iterations per evaluation, no frontier, no branches.
   * cutoff is accepted for signature parity and ignored: the loop is
   * fixed-cost, so the full value is always returned, trivially
   * satisfying the cutoff contract.
   */
  float surfaceDE(vec3 p, float cutoff) {
    float sigma = uBulbParams.x;
    float bail = uBulbParams.y;
    // y_0 = M p + t — the point the power is applied to, and the
    // Mandelbrot form's per-iteration offset in y space. Under a twist
    // this stays the SEED; the per-step affine below swaps.
    vec3 c = uBulbM * p + uBulbT;
    // The CHAIN TWIST's per-step affine: (M, y_0) untwisted;
    // (m' = M·R, m'·p + c0) twisted — the flag packed 0 when absent, so
    // the branchless line below is the shipped orbit byte for byte.
    mat3 stepM = uBulbTwistFlag() ? uBulbTwistM : uBulbM;
    vec3 stepC = uBulbTwistFlag() ? uBulbTwistM * p + uBulbTwistC : c;
    vec3 y = c;
    // dr bounds |d y_n / d p|, so it starts at |M| rather than 1.
    float dr = sigma;
    float r2 = dot(y, y);
    float r = sqrt(r2);
    for (int i = 0; i < uMaxDepth; i++) {
      if (r > bail) {
        break;
      }
      // 8*r^7 is the triplex power's radial/polar stretch, then M's
      // operator norm, then the offset's own derivative — the last term
      // also FLOORS dr at sigma, which is load-bearing wherever |y| < 1
      // (most of the interior: 8*r^7 SHRINKS there, and an unfloored dr
      // would return a distance vastly larger than the query's own
      // radius).
      dr = 8.0 * (r2 * r2 * r2 * r) * sigma * dr + sigma;
      vec3 v = bulbPow8(y, r2);
      y = stepM * v + stepC;
      r2 = dot(y, y);
      r = sqrt(r2);
    }
    // ln|y| goes NEGATIVE below |y| = 1, which a converging orbit reaches,
    // and a negative estimate would march the tracer BACKWARDS. Returning
    // 0 there is the inside signal and is safe in the direction a sphere
    // tracer needs.
    return r <= 1.0 ? 0.0 : 0.5 * r * log(r) / dr;
  }

  float surfaceDE(vec3 p) {
    return surfaceDE(p, 0.0);
  }

  /** Hit-shading overload: the same loop, with the escape family's
   * extras — trap is the CONTINUOUS escape count, rings/sheets the
   * orbit's closest radial / y-plane approaches, normalized by the
   * ORBIT's own ball (the bailout) rather than the query-space marching
   * radius. firstChoice is always 0 (one map). */
  float surfaceDE(
    vec3 p,
    out int firstChoice,
    out float trap,
    out float rings,
#if SURFACE_SHAPE_TRAP
    out float sheets,
    out float shapeTrap
#else
    out float sheets
#endif
  ) {
    firstChoice = 0;
    rings = 1.0;
    sheets = 1.0;
    float sigma = uBulbParams.x;
    float bail = uBulbParams.y;
    vec3 c = uBulbM * p + uBulbT;
    // The CHAIN TWIST's per-step affine, the value body's branch term for
    // term — the hit-info colors what the value body's geometry drew.
    mat3 stepM = uBulbTwistFlag() ? uBulbTwistM : uBulbM;
    vec3 stepC = uBulbTwistFlag() ? uBulbTwistM * p + uBulbTwistC : c;
    vec3 y = c;
    float dr = sigma;
    float r2 = dot(y, y);
    float r = sqrt(r2);
    int escapedAt = uMaxDepth;
#if SURFACE_SHAPE_TRAP
    float trapBest = 1.0e30;
    float trapCross = ${SHAPE_TRAP_NO_CROSSING};
#endif
    for (int i = 0; i < uMaxDepth; i++) {
      if (r > bail) {
        escapedAt = i;
        break;
      }
      dr = 8.0 * (r2 * r2 * r2 * r) * sigma * dr + sigma;
      vec3 v = bulbPow8(y, r2);
      y = stepM * v + stepC;
      r2 = dot(y, y);
      r = sqrt(r2);
      rings = min(rings, r / bail);
      sheets = min(sheets, abs(y.y) / bail);
#if SURFACE_SHAPE_TRAP
      // The trap's two accumulators, at exactly the orbit points
      // rings/sheets read (escape-de.ts's ONE formula).
      float tCand = trapCandidate(y, i);
      trapBest = min(trapBest, tCand);
      if (trapCross <= ${SHAPE_TRAP_NO_CROSSING} && tCand < uTrapParams.y) {
        trapCross = tCand;
      }
#endif
    }
    // The CONTINUOUS escape count, the escape arm's escFrac one map
    // family over — and NOT its formula. There the orbit leaves the
    // bailout ball by a roughly constant FACTOR per step, so how far past
    // the radius it landed is log(r/R)/log(growth); here the radius is
    // raised to the POWER n each step (r -> r^n up to the affine part),
    // so iterating once more takes log r to n*log r and the fraction is
    // the classic smooth iteration count log(log r / log R)/log n — 0
    // when the orbit lands exactly on the ball, 1 when it lands where one
    // more step from the ball would have put it. Guarded on having
    // escaped at all (a bounded orbit has r <= bail, whose log-ratio is
    // below 1 and whose log would flip the sign) and on a bailout above 1
    // (BULB_BAILOUT_FLOOR is 4, so log(bail) is comfortably positive).
    float escFrac = 0.0;
    if (escapedAt < uMaxDepth && bail > 1.0) {
      escFrac = clamp(log(log(r) / log(bail)) / log(8.0), 0.0, 1.0);
    }
    trap = clamp((float(escapedAt) - escFrac) / float(uMaxDepth), 0.0, 1.0);
    rings = clamp(rings, 0.0, 1.0);
    sheets = clamp(sheets, 0.0, 1.0);
#if SURFACE_SHAPE_TRAP
    shapeTrap = trapValue(trapBest, trapCross);
#endif
    return r <= 1.0 ? 0.0 : 0.5 * r * log(r) / dr;
  }
#else

#if SURFACE_MENGER
  /** Menger carve render: the construction's own twist — one mat3, one
   * offset, the (levels, twistFlag, unused, unused) word. Declared INSIDE
   * the arm, the SURFACE_BULB precedent: the other variants would pay
   * these EMITTED bytes (uniforms are live tokens; they survive the
   * strip) for uniforms they can never read. The twist is the
   * CONSTRUCTION — the rows always pack, and the flag reads 0 exactly
   * when the resolved twist is trivial (the classic sponge): the lane the
   * packer leaves zero, the flag-lane lesson's own rule, and the body's
   * skip branch, since applying the identity matrix is value-exact to
   * skipping it. */
  uniform mat3 uMenM;
  uniform vec3 uMenB;
  uniform vec4 uMenParams;
  bool uMenTwistFlag() {
    return uMenParams.y != 0.0;
  }

  /** GLSL mod(x, 2): x - 2*floor(x/2) — the sawtooth cell fold's
   * coordinate, duplicated from menger-de.ts under the twin-file
   * convention (the estimator is the text the mirrors are written
   * against). */
  float mengerSawtooth(float x) {
    return x - 2.0 * floor(x / 2.0);
  }

  /** sdBox(p, 1) — the construction's own box, read UNTWISTED: the twist
   * applies between levels, exactly as KentaYoshii/Raymarcher's loop
   * does (menger-de.ts's THE ESTIMATE paragraph). */
  float mengerBoxDistance(vec3 p) {
    vec3 q3 = abs(p) - vec3(1.0);
    vec3 m = max(q3, vec3(0.0));
    return length(m) + min(max(q3.x, max(q3.y, q3.z)), 0.0);
  }

  /**
   * Menger DE, mirroring menger-de.ts's estimateMengerDistance: the box,
   * then per level q <- R q + b (the twist, an isometry of R3 — which is
   * what makes the running max a true lower bound at every twist), the
   * sawtooth cell fold, s *= 3, the middle-third indicators, and
   * (median(r) - 1)/s — the level's carve. uMaxDepth (the level budget,
   * preview-clamped) iterations per evaluation, no frontier, no orbit,
   * no bailout — the carve chain is bounded work by construction. cutoff
   * is accepted for signature parity and ignored: the loop is
   * fixed-cost, so the full value is always returned, trivially
   * satisfying the cutoff contract.
   */
  float surfaceDE(vec3 p, float cutoff) {
    float d = mengerBoxDistance(p);
    vec3 q = p;
    float s = 1.0;
    for (int i = 0; i < uMaxDepth; i++) {
      if (uMenTwistFlag()) {
        q = uMenM * q + uMenB;
      }
      vec3 a = vec3(
        mengerSawtooth(q.x * s),
        mengerSawtooth(q.y * s),
        mengerSawtooth(q.z * s)
      ) - 1.0;
      s *= 3.0;
      vec3 r = abs(1.0 - 3.0 * abs(a));
      float c =
        (min(max(r.x, r.y), min(max(r.y, r.z), max(r.z, r.x))) - 1.0) / s;
      if (c > d) {
        d = c;
      }
    }
    return d;
  }

  float surfaceDE(vec3 p) {
    return surfaceDE(p, 0.0);
  }

  /** Hit-shading overload: the same loop, with the carve family's
   * extras — trap is the WINNING level's fraction (mengerTrap, normalized
   * by the FULL level count in uMenParams.x, not the clamped uMaxDepth),
   * rings/sheets the twisted orbit's closest radial / y-plane approaches,
   * normalized by the box ball. firstChoice is always 0 (the carve
   * chooses no map). */
  float surfaceDE(
    vec3 p,
    out int firstChoice,
    out float trap,
    out float rings,
    out float sheets
  ) {
    firstChoice = 0;
    rings = 1.0;
    sheets = 1.0;
    float d = mengerBoxDistance(p);
    vec3 q = p;
    float s = 1.0;
    int level = 0;
    for (int i = 0; i < uMaxDepth; i++) {
      if (uMenTwistFlag()) {
        q = uMenM * q + uMenB;
      }
      rings = min(rings, length(q) / uBoundingRadius);
      sheets = min(sheets, abs(q.y) / uBoundingRadius);
      vec3 a = vec3(
        mengerSawtooth(q.x * s),
        mengerSawtooth(q.y * s),
        mengerSawtooth(q.z * s)
      ) - 1.0;
      s *= 3.0;
      vec3 r = abs(1.0 - 3.0 * abs(a));
      float c =
        (min(max(r.x, r.y), min(max(r.y, r.z), max(r.z, r.x))) - 1.0) / s;
      if (c > d) {
        d = c;
        level = i;
      }
    }
    trap = uMenParams.x > 1.5
      ? clamp(float(level) / (uMenParams.x - 1.0), 0.0, 1.0)
      : 0.0;
    rings = clamp(rings, 0.0, 1.0);
    sheets = clamp(sheets, 0.0, 1.0);
    return d;
  }
#else
#if SURFACE_SPHAIRA
  /** Sphairahedron render: the IIS fold's pass-restart face scan over the
   * construction's tables (sphairahedron-de.ts, the WGSL sphaira core's
   * GLSL twin). Declared INSIDE the arm, the uMengerTwist/uBulb precedent:
   * the
   * other variants would pay these EMITTED bytes for uniforms they can
   * never read. The tables are packSphairaGpuTables' wire unchanged
   * (binding 1 on the kernel side): per face/term one vec4 pair — coords
   * in A (xyz, w zero-padded; the walls lift with n = (a0, 0, a1, 0),
   * exactly the CPU twin's wall lift) and [r_or_h, kind, sense] in B —
   * then one [start, length] vec4 per tile piece. The array lengths are
   * the WIRE's (TWO vec4s per face/term at the arm caps), not the caps
   * themselves: sized 6/8, the fold's uSphFaces[fi * 2 + 1] indexed past
   * the array for every construction over three faces, the out-of-bounds
   * uniforms read as inert zeros, the scan folded nothing, and the arm
   * rendered empty for EVERY shipped construction while its gate leg
   * settled vacuously. Caps 6 faces / 8 terms / 2 pieces cover every
   * shipped construction; a construction past them is compute-only
   * (sphairahedronFragmentArmLimit, the sphere-inversion family's
   * per-construction limit discipline). */
  uniform vec4 uSphFaces[12];
  uniform vec4 uSphTerms[16];
  uniform vec4 uSphPieces[2];
  /** (faceCount, termCount, pieceCount, 0) — the counts word, the WGSL
   * params variant block's single member. */
  uniform vec4 uSphParams;

  /** The tile SDF at the folded point: min over pieces of the max-form
   * intersections — negative inside the union of tiles, positive outside
   * (sphairahedron-de.ts's tileSDF3, the reference's exact convention). */
  float sphairaTileSDF(vec3 x) {
    float best = 1e30;
    for (int pi = 0; pi < int(uSphParams.z); pi++) {
      vec2 seg = uSphPieces[pi].xy;
      float d = -1e30;
      for (int t = int(seg.x); t < int(seg.x + seg.y); t++) {
        vec4 a = uSphTerms[t * 2];
        vec4 b = uSphTerms[t * 2 + 1];
        float v;
        if (b.y < 0.5) {
          v = length(x - a.xyz) - b.x;
          if (b.z < 0.5) {
            v = -v;
          }
        } else {
          v = dot(a.xyz, x) - b.x;
          if (b.z > 0.5) {
            v = -v;
          }
        }
        d = max(d, v);
      }
      best = min(best, d);
    }
    return best;
  }

  /** The fold, shared by both surfaceDE overloads so the attribution
   * cannot drift between them (the WGSL core's own helper): per pass,
   * scan the faces in the construction's order — scan order is PART of
   * the algorithm once faces intersect — a face sphere holding the point
   * on its REMOVED side inverts it (λ ×= R²/|p−c|²), a violated wall
   * reflects it (λ unchanged); passes repeat until a clean one or the
   * BAKED cap (a numerical guard, never an object parameter — no
   * uMaxDepth here). A query at a face sphere's centre (within the baked
   * relative pole floor) skips the inversion but keeps scanning — the
   * pole contract. minR/minY track the closest radial / y-plane
   * approaches over the pass ends (the hit overload's rings/sheets). */
  const int SPHAIRA_CAP = 50;
  const float SPHAIRA_FUDGE = 0.2;
  const float SPHAIRA_POLE2 = 1e-24;

  void sphairaFold(
    vec3 p,
    out vec3 x,
    out float lambda,
    out int moves,
    out int lastFace,
    out bool pole,
    out bool capped,
    out float minR,
    out float minY
  ) {
    x = p;
    lambda = 1.0;
    moves = 0;
    lastFace = -1;
    pole = false;
    capped = false;
    minR = length(p);
    minY = abs(p.y);
    for (int pass = 0; pass < SPHAIRA_CAP; pass++) {
      bool moved = false;
      for (int fi = 0; fi < int(uSphParams.x); fi++) {
        vec4 a = uSphFaces[fi * 2];
        vec4 b = uSphFaces[fi * 2 + 1];
        if (b.y < 0.5) {
          vec3 d = x - a.xyz;
          float d2 = dot(d, d);
          float r2 = b.x * b.x;
          bool removed = b.z > 0.5 ? d2 > r2 : d2 < r2;
          if (removed) {
            if (d2 < SPHAIRA_POLE2 * r2) {
              pole = true;
            } else {
              float k = r2 / d2;
              x = a.xyz + k * d;
              lambda *= k;
              moves++;
              moved = true;
              lastFace = fi;
            }
          }
        } else {
          float dd = dot(a.xyz, x) - b.x;
          if (dd > 0.0) {
            x -= 2.0 * dd * a.xyz;
            moves++;
            moved = true;
            lastFace = fi;
          }
        }
      }
      minR = min(minR, length(x));
      minY = min(minY, abs(x.y));
      if (!moved) {
        break;
      }
      if (pass == SPHAIRA_CAP - 1) {
        capped = true;
      }
    }
  }

  /** The author-form estimate: tileSDF(folded)/|λ| · fudge — the fudge IS
   * the damping (step scale 1, exactly the reference's marching
   * arithmetic). POLE returns 0, not a member. Cutoff accepted for
   * signature parity and ignored: λ is not monotone, so there is no
   * transportable running minimum — every return IS the cutoff-0 result
   * (the CPU states NO cutoff deliberately; the mirrors honor that). */
  float surfaceDE(vec3 p, float cutoff) {
    vec3 x;
    float lambda;
    int moves;
    int lastFace;
    bool pole;
    bool capped;
    float minR;
    float minY;
    sphairaFold(p, x, lambda, moves, lastFace, pole, capped, minR, minY);
    if (pole) {
      return 0.0;
    }
    return sphairaTileSDF(x) / abs(lambda) * SPHAIRA_FUDGE;
  }

  float surfaceDE(vec3 p) {
    return surfaceDE(p, 0.0);
  }

  /** Hit-shading overload: the same fold, with the scan family's extras —
   * firstChoice is the fold's LAST-MOVE FACE (the per-face color source;
   * a never-moved fold clamps to slot 0, the kernel-side attribution's
   * own rule), trap the move count over the trap normalizer (the study's
   * depth-color arm on the app ramp), rings/sheets the fold's closest
   * radial / y-plane approaches normalized by the marching ball. */
  float surfaceDE(
    vec3 p,
    out int firstChoice,
    out float trap,
    out float rings,
    out float sheets
  ) {
    vec3 x;
    float lambda;
    int moves;
    int lastFace;
    bool pole;
    bool capped;
    float minR;
    float minY;
    sphairaFold(p, x, lambda, moves, lastFace, pole, capped, minR, minY);
    firstChoice = max(lastFace, 0);
    trap = clamp(float(moves) / 16.0, 0.0, 1.0);
    rings = clamp(minR / uBoundingRadius, 0.0, 1.0);
    sheets = clamp(minY / uBoundingRadius, 0.0, 1.0);
    if (pole) {
      return 0.0;
    }
    return sphairaTileSDF(x) / abs(lambda) * SPHAIRA_FUDGE;
  }
#else
#if SURFACE_FOLD_LENS
  // Compile every descent body below under a CORE name: the fold-lens
  // wrapper past the hit variants owns the public surfaceDE overloads and
  // calls these once per lens branch (the oracle's descendLens). With the
  // define off this block vanishes and the bodies keep their shipped
  // names, untouched.
#if SURFACE_BALLOON
  // Under balloon+lens the surfaceDEFractal rename above is still active;
  // a bare re-#define of the same token would be a redefinition error.
  #undef surfaceDE
#endif
  #define surfaceDE surfaceDECore
#endif

#if SURFACE_FOLDS
${foldDescentGlsl("surfaceDE", "FOLD_W")}${foldProbeGlsl(shadeDeWidth)}
#else
  float surfaceDE(vec3 p, float cutoff) {
    vec3 q = uFinalInvM * p + uFinalInvT;
    float startR = length(q - uBoundCenter);
    float sphereBound = startR - uBoundingRadius;
    float best = 1e30;
    // The value below which this descent may stop (the oracle's
    // bailBelow). -1e30 disables the test: a cutoff of 0.0, and a depth-0
    // sphere floor that already holds the answer at or above the cutoff no
    // matter how far best falls, since the floor is what the return clamps
    // to. (That sphere floor case now has its own unconditional exit — the
    // sphere-floor pin below — that fires the moment best reaches it,
    // cutoff or not.)
    float bailBelow =
      (cutoff > 0.0 && sphereBound * uFinalSigmaMin < cutoff) ? cutoff : -1e30;
    // Chain slot A starts at the (lensed) query; slot B idles until beam
    // selection fills it. Each chain carries the contraction accumulated
    // INCLUDING its own map and the radius it was selected at.
    vec3 aQ = q;
    float aScale = 1.0;
    float aR = startR;
    bool aLive = true;
    vec3 bQ = vec3(0.0);
    float bScale = 1.0;
    float bR = 0.0;
    bool bLive = false;
    // Validity chains: they hold the level's rank-3/4 candidates ONLY
    // while their points are in-sphere, and carry no R field — unlike A/B
    // they never fold a terminal (see past the loop), and expansion
    // re-derives every child radius, so the selection radius is dead
    // weight once occupancy is decided.
    vec3 v1Q = vec3(0.0);
    float v1Scale = 1.0;
    bool v1Live = false;
    vec3 v2Q = vec3(0.0);
    float v2Scale = 1.0;
    bool v2Live = false;
    int aState = -1;
    int bState = -1;
    int v1State = -1;
    int v2State = -1;
#if SURFACE_CONDENSATION
    bool bandEnded = false;
#endif
    for (int depth = 0; depth < uMaxDepth; depth++) {
      if (!aLive && !bLive && !v1Live && !v2Live) {
        break;
      }
#if SURFACE_SCHEDULE
      vec4 childBound = surfaceLevelBound(depth + 1);
      float childEscape = surfaceLevelEscape(depth + 1);
      int mapBegin = surfaceLevelMapBegin(depth);
      int mapEnd = surfaceLevelMapEnd(depth);
      int symOrder = surfaceLevelSymOrder(depth);
#endif
#if SURFACE_CONDENSATION
      if (aLive) condensationFold(aQ, aScale, depth
#if SURFACE_CHAOS
        , aState
#endif
        , best);
      if (bLive) condensationFold(bQ, bScale, depth
#if SURFACE_CHAOS
        , bState
#endif
        , best);
      if (v1Live) condensationFold(v1Q, v1Scale, depth
#if SURFACE_CHAOS
        , v1State
#endif
        , best);
      if (v2Live) condensationFold(v2Q, v2Scale, depth
#if SURFACE_CHAOS
        , v2State
#endif
        , best);
      if (best <= sphereBound || best * uFinalSigmaMin < bailBelow) {
        return max(best, sphereBound) * uFinalSigmaMin;
      }
      bool futureCondensation = condensationFutureAfterChild(depth, uMapCount);
      bool lastLevel = uMapCount > 0 && !futureCondensation;
#endif
      // The four smallest-key candidates this level, key-ascending. The
      // sentinel r = 0 keeps empty slots out of every escaped-candidate
      // fold below.
      float c1Key = 1e30;
      vec3 c1Q = vec3(0.0);
      float c1Scale = 1.0;
      float c1R = 0.0;
      float c1Cert = 0.0;
      int c1State = -1;
      float c2Key = 1e30;
      vec3 c2Q = vec3(0.0);
      float c2Scale = 1.0;
      float c2R = 0.0;
      float c2Cert = 0.0;
      int c2State = -1;
      // Ranks 3/4, tracked the same way: a second insert-shift ladder fed
      // by everything the top-2 ladder evicts, so the pair holds exactly
      // the level's third- and fourth-smallest keys.
      float c3Key = 1e30;
      vec3 c3Q = vec3(0.0);
      float c3Scale = 1.0;
      float c3R = 0.0;
      float c3Cert = 0.0;
      int c3State = -1;
      float c4Key = 1e30;
      vec3 c4Q = vec3(0.0);
      float c4Scale = 1.0;
      float c4R = 0.0;
      float c4Cert = 0.0;
      int c4State = -1;
      for (int c = 0; c < 4; c++) {
        vec3 pQ = vec3(0.0);
        float pScale = 1.0;
        int pState = -1;
        if (c == 0) {
          if (!aLive) {
            continue;
          }
          pQ = aQ;
          pScale = aScale;
#if SURFACE_CHAOS
          pState = aState;
#endif
        } else if (c == 1) {
          if (!bLive) {
            continue;
          }
          pQ = bQ;
          pScale = bScale;
#if SURFACE_CHAOS
          pState = bState;
#endif
        } else if (c == 2) {
          if (!v1Live) {
            continue;
          }
          pQ = v1Q;
          pScale = v1Scale;
#if SURFACE_CHAOS
          pState = v1State;
#endif
        } else {
          if (!v2Live) {
            continue;
          }
          pQ = v2Q;
          pScale = v2Scale;
#if SURFACE_CHAOS
          pState = v2State;
#endif
        }
        // Sector sweep: the chain point turns one step per kaleidoscope
        // sector and every BASE map is applied to it there, so the
        // candidates — and their SECTOR-MAJOR enumeration order, the
        // order the expanded slot list was built in — are exactly the
        // ones the expansion produced. The ladders below therefore break
        // ties the same way, and the beam, the validity slots and the
        // cutoff exits see an unchanged stream. See the oracle module's
        // symmetry section for why a single wedge FOLD would not be sound
        // here.
        vec3 sQ = pQ;
#if SURFACE_SCHEDULE
        for (int k = 0; k < symOrder; k++) {
#else
        for (int k = 0; k < uSymOrder; k++) {
#endif
          if (k > 0) {
            sQ = stepSector(sQ);
          }
#if SURFACE_SCHEDULE
          for (int j = mapBegin; j < mapEnd; j++) {
#else
          for (int j = 0; j < uMapCount; j++) {
#endif
#if SURFACE_HIDDEN
            if (surfaceRootHides(j, depth)) continue;
#endif
            int childState = -1;
#if SURFACE_CHAOS
            childState = surfaceChaosChildState(depth, j);
            if (!surfaceChaosAllows(pState, childState)) continue;
#endif
#if SURFACE_POST
            vec3 img = uInvM[j] * applyMapPost(j, sQ) + uInvT[j];
#else
            vec3 img = uInvM[j] * sQ + uInvT[j];
#endif
#if SURFACE_SCHEDULE
            float r = length(img - childBound.xyz);
            float key = pScale * (r - childBound.w);
#else
            float r = length(img - stateBoundCenter(childState));
            float key = pScale * (r - stateBoundRadius(childState));
#endif
            float childScale = pScale * uSigmaMin[j];
#if SURFACE_CONDENSATION
            condensationFold(img, childScale, depth + 1
#if SURFACE_CHAOS
              , childState
#endif
              , best);
#endif
#if SURFACE_SCHEDULE
            float cert = childScale * (r - childBound.w);
#else
            float cert = childScale * (r - stateBoundRadius(childState));
#endif
#if SURFACE_CONDENSATION
            if (lastLevel) cert = 1e30;
#endif
            // Exactly one tuple leaves the top-2 ladder per candidate — the
            // displaced runner-up, or the candidate itself. It spills into
            // the rank-3/4 ladder or folds below; empty-slot sentinels flow
            // through both harmlessly (key 1e30 never inserts, r = 0 never
            // folds).
            float eKey = key;
            vec3 eQ = img;
            float eScale = childScale;
            float eR = r;
            float eCert = cert;
            // eState is UNCONDITIONAL: the plain build's state-bound sites
            // read it through the chaos-guarded helpers, which fall back to
            // the union ball whenever the index is not a real state
            // (2026-09-26 regression, layer two — an undeclared eState in
            // every non-chaos build).
            int eState = childState;
            if (key < c1Key) {
              eKey = c2Key;
              eQ = c2Q;
              eScale = c2Scale;
              eR = c2R;
              eCert = c2Cert;
#if SURFACE_CHAOS
              eState = c2State;
#endif
              c2Key = c1Key;
              c2Q = c1Q;
              c2Scale = c1Scale;
              c2R = c1R;
              c2Cert = c1Cert;
#if SURFACE_CHAOS
              c2State = c1State;
#endif
              c1Key = key;
              c1Q = img;
              c1Scale = childScale;
              c1R = r;
              c1Cert = cert;
#if SURFACE_CHAOS
              c1State = childState;
#endif
            } else if (key < c2Key) {
              eKey = c2Key;
              eQ = c2Q;
              eScale = c2Scale;
              eR = c2R;
              eCert = c2Cert;
#if SURFACE_CHAOS
              eState = c2State;
#endif
              c2Key = key;
              c2Q = img;
              c2Scale = childScale;
              c2R = r;
              c2Cert = cert;
#if SURFACE_CHAOS
              c2State = childState;
#endif
            }
            // Spill into the rank-3/4 ladder (unconditional at width 4);
            // what THAT evicts (or the spilled tuple itself, when it beats
            // neither slot) falls through to the fold below.
            if (eKey < c3Key) {
#if SURFACE_CONDENSATION
              // Keep the sentinel/occupancy key paired with the evicted
              // tuple: future condensation distinguishes an actual in-ball
              // eviction from the empty r=0 slot through this lane.
              float tKey = c4Key;
#else
              // The evicted key is dead past this point — only the folded
              // fields (point, scale, radius, certificate) survive; width 4
              // is hardcoded here, so there is no tKey.
#endif
              vec3 tQ = c4Q;
              float tScale = c4Scale;
              float tR = c4R;
              float tCert = c4Cert;
#if SURFACE_CHAOS
              int tState = c4State;
#endif
              c4Key = c3Key;
              c4Q = c3Q;
              c4Scale = c3Scale;
              c4R = c3R;
              c4Cert = c3Cert;
#if SURFACE_CHAOS
              c4State = c3State;
#endif
              c3Key = eKey;
              c3Q = eQ;
              c3Scale = eScale;
              c3R = eR;
              c3Cert = eCert;
#if SURFACE_CHAOS
              c3State = eState;
#endif
#if SURFACE_CONDENSATION
              eKey = tKey;
#endif
              eQ = tQ;
              eScale = tScale;
              eR = tR;
              eCert = tCert;
#if SURFACE_CHAOS
              eState = tState;
#endif
            } else if (eKey < c4Key) {
#if SURFACE_CONDENSATION
              float tKey = c4Key;
#endif
              vec3 tQ = c4Q;
              float tScale = c4Scale;
              float tR = c4R;
              float tCert = c4Cert;
#if SURFACE_CHAOS
              int tState = c4State;
#endif
              c4Key = eKey;
              c4Q = eQ;
              c4Scale = eScale;
              c4R = eR;
              c4Cert = eCert;
#if SURFACE_CHAOS
              c4State = eState;
#endif
#if SURFACE_CONDENSATION
              eKey = tKey;
#endif
              eQ = tQ;
              eScale = tScale;
              eR = tR;
              eCert = tCert;
#if SURFACE_CHAOS
              eState = tState;
#endif
            }
            // The tuple leaving the beam frontier: escaped candidates fold
            // their REFINED certificate (one extra Hutchinson level closes
            // the barely-escaped-sibling balloon) — skipped whole when its
            // plain certificate cannot beat the running min anyway (the
            // oracle's laziness guard, bit-exact); an in-sphere tuple
            // carries no positive certificate — it can only get here past
            // FOUR smaller keys, the (shrunken) residual drop the validity
            // slots left.
#if SURFACE_SCHEDULE
            if (eR > childBound.w && eCert < best) {
#else
            if (eR > stateBoundRadius(eState) && eCert < best) {
#endif
              best = min(
                best,
                refinedCert(eQ, eR, eScale, depth + 1, eState)
              );
              // Cutoff exit plus the sphere-floor pin: the folded
              // certificate is FINALIZED (already refined), and best only
              // falls from here. Once best is at or below sphereBound the
              // return is already pinned at sphereBound * uFinalSigmaMin
              // no matter how much further best still falls, so that case
              // exits unconditionally; short of it, the settled verdict
              // against the caller's cutoff means the rest of the descent
              // cannot lift it back either.
              if (best <= sphereBound || best * uFinalSigmaMin < bailBelow) {
                return max(best, sphereBound) * uFinalSigmaMin;
              }
#if SURFACE_CONDENSATION
#if SURFACE_SCHEDULE
            } else if (eKey < 1e29 && futureCondensation && eR <= childBound.w &&
                       !condensationBandOpenAtNextDepth(depth)) {
#else
            } else if (eKey < 1e29 && futureCondensation && eR <= stateBoundRadius(eState) &&
                       !condensationBandOpenAtNextDepth(depth)) {
#endif
              // One level short of the band's opening the stamp expansion
              // folds the first enabled stamps' real terms instead of the
              // invariant-ball terminal; deeper pre-band levels keep the
              // ball terminal.
              condensationExpandStamps(eQ, eScale, eR, eState, depth, best);
              if (best <= sphereBound ||
                  best * uFinalSigmaMin < bailBelow
              ) {
                return max(best, sphereBound) * uFinalSigmaMin;
              }
#endif
            }
          }
        }
      }
      // Promote: the best candidate continues as chain A, the runner-up
      // as chain B; past the escape radius a candidate folds its terminal
      // and dies instead (deeper refinement cannot improve the min).
      // Ranks 3/4 continue as validity chains ONLY while in-sphere;
      // escaped, they fold the same refined certificate they would have
      // folded without the slots.
      aLive = false;
      bLive = false;
      v1Live = false;
      v2Live = false;
      if (c1Key < 1e29) {
#if SURFACE_SCHEDULE
        if (c1R > childEscape) {
#else
        if (c1R > 2.0 * stateBoundRadius(c1State)) {
#endif
          best = min(best, c1Cert);
        } else {
          aQ = c1Q;
          aScale = c1Scale;
          aR = c1R;
#if SURFACE_CHAOS
          aState = c1State;
#endif
          aLive = true;
        }
      }
      if (c2Key < 1e29) {
#if SURFACE_SCHEDULE
        if (c2R > childEscape) {
#else
        if (c2R > 2.0 * stateBoundRadius(c2State)) {
#endif
          best = min(best, c2Cert);
        } else {
          bQ = c2Q;
          bScale = c2Scale;
          bR = c2R;
#if SURFACE_CHAOS
          bState = c2State;
#endif
          bLive = true;
        }
      }
      if (c3Key < 1e29) {
#if SURFACE_SCHEDULE
        if (c3R > childBound.w) {
#else
        if (c3R > stateBoundRadius(c3State)) {
#endif
          if (c3Cert < best) {
            best = min(
              best,
              refinedCert(c3Q, c3R, c3Scale, depth + 1, c3State)
            );
          }
        } else {
          v1Q = c3Q;
          v1Scale = c3Scale;
#if SURFACE_CHAOS
          v1State = c3State;
#endif
          v1Live = true;
        }
      }
      if (c4Key < 1e29) {
#if SURFACE_SCHEDULE
        if (c4R > childBound.w) {
#else
        if (c4R > stateBoundRadius(c4State)) {
#endif
          if (c4Cert < best) {
            best = min(
              best,
              refinedCert(c4Q, c4R, c4Scale, depth + 1, c4State)
            );
          }
        } else {
          v2Q = c4Q;
          v2Scale = c4Scale;
#if SURFACE_CHAOS
          v2State = c4State;
#endif
          v2Live = true;
        }
      }
      // Cutoff exit plus the sphere-floor pin, covering the four promote
      // folds above in one test: each either wrote a settled certificate
      // into best (refined at the two validity-slot sites, the
      // deliberately plain escape-radius bound at the other two) or
      // continued a chain, and best only falls from here. Once best is at
      // or below sphereBound the eventual return is already pinned at
      // sphereBound * uFinalSigmaMin, so that case exits unconditionally.
      // Deliberately NOT a break: the terminal bounds past the loop are
      // folds the FULL descent only makes at the depth cap, and folding
      // one here could drop best below a value that descent never
      // reaches.
      if (best <= sphereBound || best * uFinalSigmaMin < bailBelow) {
        return max(best, sphereBound) * uFinalSigmaMin;
      }
#if SURFACE_CONDENSATION
      if (lastLevel) {
        bandEnded = true;
        break;
      }
#endif
    }
    // Terminal bound of chains alive at the depth cap (the KIFS last-value
    // formula): non-positive when the chain tracked the attractor all the
    // way down.
#if SURFACE_CONDENSATION
    if (aLive) condensationFold(aQ, aScale, uMaxDepth
#if SURFACE_CHAOS
      , aState
#endif
      , best);
    if (bLive) condensationFold(bQ, bScale, uMaxDepth
#if SURFACE_CHAOS
      , bState
#endif
      , best);
    if (v1Live) condensationFold(v1Q, v1Scale, uMaxDepth
#if SURFACE_CHAOS
      , v1State
#endif
      , best);
    if (v2Live) condensationFold(v2Q, v2Scale, uMaxDepth
#if SURFACE_CHAOS
      , v2State
#endif
      , best);
#endif
#if SURFACE_CONDENSATION
    if (aLive && !bandEnded) {
#else
    if (aLive) {
#endif
#if SURFACE_SCHEDULE
      vec4 terminalBound = surfaceLevelBound(uMaxDepth);
      best = min(best, aScale * (aR - terminalBound.w));
#else
      best = min(best, aScale * (aR - stateBoundRadius(aState)));
#endif
    }
#if SURFACE_CONDENSATION
    if (bLive && !bandEnded) {
#else
    if (bLive) {
#endif
#if SURFACE_SCHEDULE
      vec4 terminalBound = surfaceLevelBound(uMaxDepth);
      best = min(best, bScale * (bR - terminalBound.w));
#else
      best = min(best, bScale * (bR - stateBoundRadius(bState)));
#endif
    }
    // Validity chains fold NO cap terminal — deliberately asymmetric with
    // A/B. In-sphere means inside the bounding SPHERE, not near the
    // attractor, so a validity chain's cap terminal is a vacuous negative
    // bound that can only ever pull the estimate toward a fabricated hit
    // (the membrane direction the validity-slot record calls the visually
    // harmful one), never fix a real one — the piece it tracks sits within
    // sigmaMax_chain * 2R of the query, sub-resolution wherever the depth
    // cap is not clamped. Measured (the beam harness, all systems, both
    // estimators, widths 3/4): folding them changes NOTHING — whenever a
    // validity chain survives to the cap, chain A holds an equal-or-deeper
    // branch whose terminal already dominates — so the fold is omitted on
    // principle, not cost. (The disclosed repro3 void-false-hit uptick, 0
    // -> 2/435 refined at width 4, comes from A's OWN terminal on wanderer
    // branches the validity slots keep alive in-sphere to the depth cap —
    // and in-sphere is not near-attractor, so the KIFS last-value bound is
    // vacuous for them at ANY cap size: re-measured unchanged after the
    // descent-depth ceiling rose from 48 to 128.)
    float d = max(best, sphereBound);
    return d * uFinalSigmaMin;
  }
#endif

${foldValueFormGlsl(shadeDeWidth)}

  /**
   * Hit-shading variant: the SAME refined beam descent as the plain
   * overload — keep the two bodies in lockstep, both mirror
   * estimateDistanceRefined — plus tracer-side extras that are NOT part
   * of the CPU oracle's distance contract (surface-de.ts mirrors distance
   * only). firstChoice is the depth-0 winning candidate's map, keying
   * by-transform color (identical to the old greedy pick: level 0 has one
   * chain at scale 1, so the selection key ranks by radius alone). trap
   * is a flame-style structural blend of the winning candidates' palette
   * coordinates, accumulated TOP-DOWN with geometrically decaying weight
   * (level d weighs uColorSpeed^d, normalized at the end; 0.5 is the
   * classic decay): the depth-0 choice — WHICH top-level copy of the
   * attractor the hit sits in — dominates the final coordinate, matching
   * flam3's convention where the LAST-applied transform dominates a
   * plotted point's color (descent order is application order reversed,
   * so descent level 0 is the most significant digit). The previous blend
   * ran the recurrence deepest-first — address digits that vary
   * sub-pixel, which rendered as per-pixel palette noise with no
   * distinguishable color regions. rings is the classic geometric orbit
   * trap: the winning chain's closest radial approach |image|/R across
   * the descent, min-tracked exactly where the trap blend samples —
   * radial shells in raw attractor space that follow the fractal's own
   * structure. sheets is rings' plane-trap sibling: the winning chain's
   * closest approach |image.y|/R to the attractor frame's y = 0 plane,
   * min-tracked the same way — nested laminar bands cutting across the
   * structure. (An escape-depth extra was tried in this slot first and
   * swapped out pre-release: on uniform-contraction systems the escape
   * level is pinned by the hit epsilon, not local structure, and it
   * rendered one flat hue.) It follows the per-level best candidate and
   * stops when every chain has escaped. Called ONCE per hit; the march
   * itself uses the plain overload.
   *
   * The SURFACE_FOLDS variant runs the same wide frontier as the plain
   * overload (no cutoff — full descent, mirroring the affine pair) and
   * reads its shading extras off a per-level BEST-CANDIDATE tracker:
   * the smallest floored key among every enumerated candidate, exactly
   * the tuple the affine ladders surface as c1 — including candidates
   * the frontier then prunes or escape-folds, which the affine c1 also
   * admits (its escape check happens at promote time).
   */
#if SURFACE_FOLDS
  /** Fold-variant hit shading: a GREEDY single-chain fold descent — at
   * each level the smallest floored-key candidate over every (sector,
   * base map, fold branch) triple is the tuple the affine body surfaces
   * as c1, and the chain follows it. No frontier arrays on purpose: this
   * overload only feeds colors (main() discards its return value — the
   * march already owns the hit), a second full frontier body is what
   * pushed Mesa's compiler over the edge, and a width-1 color pick
   * diverging from the width-12 march near beam ties is a shading
   * nuance, not a validity concern. The return value is the depth-0
   * sphere bound, kept only for signature parity with the affine
   * overload. */
  float surfaceDE(
    vec3 p,
    out int firstChoice,
    out float trap,
    out float rings,
    out float sheets
  ) {
    vec3 q = uFinalInvM * p + uFinalInvT;
#if SURFACE_PATTERN
#if SURFACE_SCHEDULE
    patternScheduleSource = q;
#endif
#endif
    firstChoice = 0;
#if SURFACE_CONDENSATION
    float condensationBest = 1e30;
    float rootD = 1e30;
    int rootS = 0;
#endif
    trap = 0.0;
    rings = 1.0;
    sheets = 1.0;
    float trapAcc = 0.0;
    float trapNorm = 0.0;
    float trapW = 1.0;
    vec3 chQ = q;
    float chScale = 1.0;
    float chFloor = 0.0;
    bool live = true;
#if SURFACE_CHAOS
    int chState = -1;
#endif
    for (int depth = 0; depth < uMaxDepth; depth++) {
      if (!live) {
        break;
      }
#if SURFACE_SCHEDULE
      vec4 childBound = surfaceLevelBound(depth + 1);
      float childEscape = surfaceLevelEscape(depth + 1);
      int mapBegin = surfaceLevelMapBegin(depth);
      int mapEnd = surfaceLevelMapEnd(depth);
      int symOrder = surfaceLevelSymOrder(depth);
#endif
#if SURFACE_CONDENSATION
      condensationFoldHit(
        chQ,
        chScale,
        depth,
#if SURFACE_CHAOS
        chState,
#endif
        condensationBest,
        rootD, rootS
      );
#endif
      float lbKey = 1e30;
      int lbMap = 0;
      float lbR = 0.0;
      float lbAbsY = 0.0;
      vec3 lbQ = vec3(0.0);
      float lbScale = 1.0;
      float lbFloor = 0.0;
#if SURFACE_CHAOS
      int lbState = -1;
#endif
      float pScale = chScale;
      float pFloor = chFloor;
      vec3 sQ = chQ;
#if SURFACE_SCHEDULE
      for (int k = 0; k < symOrder; k++) {
#else
      for (int k = 0; k < uSymOrder; k++) {
#endif
        if (k > 0) {
          sQ = stepSector(sQ);
        }
#if SURFACE_SCHEDULE
        for (int j = mapBegin; j < mapEnd; j++) {
#else
        for (int j = 0; j < uMapCount; j++) {
#endif
#if SURFACE_HIDDEN
          if (surfaceRootHides(j, depth)) continue;
#endif
#if SURFACE_CHAOS
          int childState = surfaceChaosChildState(depth, j);
          if (!surfaceChaosAllows(chState, childState)) continue;
#endif
          vec4 fp = uFoldParams[j];
          int kind = int(fp.x);
          int branchCount =
            kind == 0 ? 1 : (kind == 1 ? 27 : (kind == 2 ? 3 : 81));
          float absW = fp.z / uSigmaMin[j];
#if SURFACE_POST
          float postSigmaMin = uFoldRadii[j].w;
#endif
          FoldRadii fr = foldRadiiOf(uFoldRadii[j].xyz);
#if SURFACE_POST
          // The un-post stage between the sector and branch machinery.
          vec3 postQ = applyMapPost(j, sQ);
#endif
          vec3 u = vec3(0.0);
          float ru = 0.0;
          vec3 pre0 = vec3(0.0);
          vec3 pre1 = vec3(0.0);
          vec3 pre2 = vec3(0.0);
          vec3 dUp = vec3(0.0);
          vec3 dDn = vec3(0.0);
          vec3 v = vec3(0.0);
          float sfSigma = 1.0;
          float sfRd = 0.0;
          if (kind != 0) {
#if SURFACE_POST
            u = postQ * fp.y;
#else
            u = sQ * fp.y;
#endif
            if (kind == 1) {
              pre0 = u;
              pre1 = fr.wall2 - u;
              pre2 = -fr.wall2 - u;
              dUp = max(u - fr.wall, 0.0);
              dDn = max(-fr.wall - u, 0.0);
            } else {
              ru = length(u);
            }
          }
          for (int b = 0; b < branchCount; b++) {
            vec3 img;
            float branchSigma;
            float branchRd = 0.0;
            if (kind == 0) {
#if SURFACE_POST
              img = uInvM[j] * postQ + uInvT[j];
#else
              img = uInvM[j] * sQ + uInvT[j];
#endif
              branchSigma = uSigmaMin[j];
            } else {
              if (kind == 2 || (kind == 3 && b % 27 == 0)) {
                int s = kind == 2 ? b : b / 27;
                if (s == 0) {
                  v = u;
                  sfSigma = 1.0;
                  sfRd = max(fr.fixedR - ru, 0.0);
                } else if (s == 1) {
                  v = fr.innerScale * u;
                  sfSigma = fr.innerSigma;
                  sfRd = max(ru - fr.outputR, 0.0);
                } else {
                  if (ru < fr.midMinR) {
                    if (kind == 3) {
                      b += 26;
                    }
                    continue;
                  }
                  float invR2 = fr.fixedR2 / (ru * ru);
                  v = u * invR2;
                  sfSigma = ru * fr.invFixedR;
                  sfRd = max(max(fr.fixedR - ru, ru - fr.outputR), 0.0);
                }
                if (kind == 3) {
                  pre0 = v;
                  pre1 = fr.wall2 - v;
                  pre2 = -fr.wall2 - v;
                  dUp = max(v - fr.wall, 0.0);
                  dDn = max(-fr.wall - v, 0.0);
                }
              }
              vec3 pre;
              if (kind == 2) {
                pre = v;
                branchRd = sfRd;
              } else {
                int bb = kind == 1 ? b : b % 27;
                int selX = bb % 3;
                int selY = (bb / 3) % 3;
                int selZ = bb / 9;
                pre = vec3(
                  selX == 0 ? pre0.x : (selX == 1 ? pre1.x : pre2.x),
                  selY == 0 ? pre0.y : (selY == 1 ? pre1.y : pre2.y),
                  selZ == 0 ? pre0.z : (selZ == 1 ? pre1.z : pre2.z)
                );
                vec3 dd = vec3(
                  selX == 0 ? max(dUp.x, dDn.x) : (selX == 1 ? dUp.x : dDn.x),
                  selY == 0 ? max(dUp.y, dDn.y) : (selY == 1 ? dUp.y : dDn.y),
                  selZ == 0 ? max(dUp.z, dDn.z) : (selZ == 1 ? dUp.z : dDn.z)
                );
                float boxRd = length(dd);
                branchRd = kind == 1 ? boxRd : max(sfRd, sfSigma * boxRd);
              }
              img = uInvM[j] * pre + uInvT[j];
              branchSigma = fp.z * sfSigma;
            }
#if SURFACE_SCHEDULE
            float r = length(img - childBound.xyz);
#else
            float r = length(img - uBoundCenter);
#endif
            float candFloor = pFloor;
            if (branchRd > 0.0) {
#if SURFACE_POST
              candFloor = max(
                candFloor,
                pScale * absW * postSigmaMin * branchRd
              );
#else
              candFloor = max(candFloor, pScale * absW * branchRd);
#endif
            }
#if SURFACE_SCHEDULE
            float key = pScale * (r - childBound.w);
#else
            float key = pScale * (r - uBoundingRadius);
#endif
#if SURFACE_CONDENSATION
            condensationFoldHit(
              img,
              pScale * branchSigma,
              depth + 1,
#if SURFACE_CHAOS
              childState,
#endif
              condensationBest,
              rootD, rootS
            );
#endif
            if (candFloor > 0.0 && candFloor > key) {
              key = candFloor;
            }
            if (key < lbKey) {
              lbKey = key;
              lbMap = j;
              lbR = r;
              lbAbsY = abs(img.y);
              lbQ = img;
              lbScale = pScale * branchSigma;
              lbFloor = candFloor;
#if SURFACE_CHAOS
              lbState = childState;
#endif
            }
          }
        }
      }
      if (lbKey >= 1e29) {
        break;
      }
#if SURFACE_SCHEDULE
      if (depth == uScheduleDepth) {
#else
      if (depth == 0) {
#endif
        firstChoice = lbMap;
      }
#if SURFACE_SCHEDULE
#if SURFACE_PATTERN
      if (depth + 1 == uScheduleDepth) patternScheduleSource = lbQ;
#endif
      if (depth >= uScheduleDepth) {
        trapAcc += trapW * uFoldParams[lbMap].w;
        trapNorm += trapW;
        trapW *= uColorSpeed;
      }
      rings = min(rings, lbR / childBound.w);
      sheets = min(sheets, lbAbsY / childBound.w);
      if (lbR > childEscape) {
#else
      trapAcc += trapW * uFoldParams[lbMap].w;
      trapNorm += trapW;
      trapW *= uColorSpeed;
      rings = min(rings, lbR / uBoundingRadius);
      sheets = min(sheets, lbAbsY / uBoundingRadius);
      if (lbR > uEscapeRadius) {
#endif
        live = false;
      } else {
        chQ = lbQ;
        chScale = lbScale;
        chFloor = lbFloor;
#if SURFACE_CHAOS
        chState = lbState;
#endif
      }
    }
#if SURFACE_CONDENSATION
    if (live) {
      condensationFoldHit(
        chQ,
        chScale,
        uMaxDepth,
#if SURFACE_CHAOS
        chState,
#endif
        condensationBest,
        rootD, rootS
      );
    }
    if (rootD <= condensationBest) firstChoice = rootS;
#endif
    trap = trapNorm > 0.0 ? trapAcc / trapNorm : 0.0;
    rings = clamp(rings, 0.0, 1.0);
    sheets = clamp(sheets, 0.0, 1.0);
    return (length(q - uBoundCenter) - uBoundingRadius) * uFinalSigmaMin;
  }
#else
  float surfaceDE(
    vec3 p,
    out int firstChoice,
    out float trap,
    out float rings,
    out float sheets
  ) {
    vec3 q = uFinalInvM * p + uFinalInvT;
    float startR = length(q - uBoundCenter);
#if SURFACE_PATTERN
#if SURFACE_SCHEDULE
    patternScheduleSource = q;
#endif
#endif
    float sphereBound = startR - uBoundingRadius;
    float best = 1e30;
    vec3 aQ = q;
    float aScale = 1.0;
    float aR = startR;
    bool aLive = true;
    vec3 bQ = vec3(0.0);
    float bScale = 1.0;
    float bR = 0.0;
    bool bLive = false;
    // Validity chains: they hold the level's rank-3/4 candidates ONLY
    // while their points are in-sphere, and carry no R field — unlike A/B
    // they never fold a terminal (see past the loop), and expansion
    // re-derives every child radius, so the selection radius is dead
    // weight once occupancy is decided.
    vec3 v1Q = vec3(0.0);
    float v1Scale = 1.0;
    bool v1Live = false;
    vec3 v2Q = vec3(0.0);
    float v2Scale = 1.0;
    bool v2Live = false;
    int aState = -1;
    int bState = -1;
    int v1State = -1;
    int v2State = -1;
    firstChoice = 0;
    trap = 0.0;
    rings = 1.0;
    sheets = 1.0;
    float trapAcc = 0.0;
    float trapNorm = 0.0;
    float trapW = 1.0;
#if SURFACE_CONDENSATION
    bool bandEnded = false;
    float rootD = 1e30;
    int rootS = 0;
#endif
    for (int depth = 0; depth < uMaxDepth; depth++) {
      if (!aLive && !bLive && !v1Live && !v2Live) {
        break;
      }
#if SURFACE_SCHEDULE
      vec4 childBound = surfaceLevelBound(depth + 1);
      float childEscape = surfaceLevelEscape(depth + 1);
      int mapBegin = surfaceLevelMapBegin(depth);
      int mapEnd = surfaceLevelMapEnd(depth);
      int symOrder = surfaceLevelSymOrder(depth);
#endif
#if SURFACE_CONDENSATION
      if (aLive) condensationFoldHit(aQ, aScale, depth,
#if SURFACE_CHAOS
        aState,
#endif
        best, rootD, rootS);
      if (bLive) condensationFoldHit(bQ, bScale, depth,
#if SURFACE_CHAOS
        bState,
#endif
        best, rootD, rootS);
      if (v1Live) condensationFoldHit(v1Q, v1Scale, depth,
#if SURFACE_CHAOS
        v1State,
#endif
        best, rootD, rootS);
      if (v2Live) condensationFoldHit(v2Q, v2Scale, depth,
#if SURFACE_CHAOS
        v2State,
#endif
        best, rootD, rootS);
      bool futureCondensation = condensationFutureAfterChild(depth, uMapCount);
      bool lastLevel = uMapCount > 0 && !futureCondensation;
#endif
      float c1Key = 1e30;
      vec3 c1Q = vec3(0.0);
      float c1Scale = 1.0;
      float c1R = 0.0;
      float c1Cert = 0.0;
      int c1Map = 0;
      int c1State = -1;
      float c2Key = 1e30;
      vec3 c2Q = vec3(0.0);
      float c2Scale = 1.0;
      float c2R = 0.0;
      float c2Cert = 0.0;
      int c2State = -1;
      // Ranks 3/4, tracked the same way: a second insert-shift ladder fed
      // by everything the top-2 ladder evicts, so the pair holds exactly
      // the level's third- and fourth-smallest keys.
      float c3Key = 1e30;
      vec3 c3Q = vec3(0.0);
      float c3Scale = 1.0;
      float c3R = 0.0;
      float c3Cert = 0.0;
      int c3State = -1;
      float c4Key = 1e30;
      vec3 c4Q = vec3(0.0);
      float c4Scale = 1.0;
      float c4R = 0.0;
      float c4Cert = 0.0;
      int c4State = -1;
      for (int c = 0; c < 4; c++) {
        vec3 pQ = vec3(0.0);
        float pScale = 1.0;
        int pState = -1;
        if (c == 0) {
          if (!aLive) {
            continue;
          }
          pQ = aQ;
          pScale = aScale;
#if SURFACE_CHAOS
          pState = aState;
#endif
        } else if (c == 1) {
          if (!bLive) {
            continue;
          }
          pQ = bQ;
          pScale = bScale;
#if SURFACE_CHAOS
          pState = bState;
#endif
        } else if (c == 2) {
          if (!v1Live) {
            continue;
          }
          pQ = v1Q;
          pScale = v1Scale;
#if SURFACE_CHAOS
          pState = v1State;
#endif
        } else {
          if (!v2Live) {
            continue;
          }
          pQ = v2Q;
          pScale = v2Scale;
#if SURFACE_CHAOS
          pState = v2State;
#endif
        }
        // Sector sweep: the chain point turns one step per kaleidoscope
        // sector and every BASE map is applied to it there, so the
        // candidates — and their SECTOR-MAJOR enumeration order, the
        // order the expanded slot list was built in — are exactly the
        // ones the expansion produced. The ladders below therefore break
        // ties the same way, and the beam, the validity slots and the
        // cutoff exits see an unchanged stream. See the oracle module's
        // symmetry section for why a single wedge FOLD would not be sound
        // here.
        vec3 sQ = pQ;
#if SURFACE_SCHEDULE
        for (int k = 0; k < symOrder; k++) {
#else
        for (int k = 0; k < uSymOrder; k++) {
#endif
          if (k > 0) {
            sQ = stepSector(sQ);
          }
#if SURFACE_SCHEDULE
          for (int j = mapBegin; j < mapEnd; j++) {
#else
          for (int j = 0; j < uMapCount; j++) {
#endif
#if SURFACE_HIDDEN
            if (surfaceRootHides(j, depth)) continue;
#endif
            int childState = -1;
#if SURFACE_CHAOS
            childState = surfaceChaosChildState(depth, j);
            if (!surfaceChaosAllows(pState, childState)) continue;
#endif
#if SURFACE_POST
            vec3 img = uInvM[j] * applyMapPost(j, sQ) + uInvT[j];
#else
            vec3 img = uInvM[j] * sQ + uInvT[j];
#endif
#if SURFACE_SCHEDULE
            float r = length(img - childBound.xyz);
            float key = pScale * (r - childBound.w);
#else
            float r = length(img - stateBoundCenter(childState));
            float key = pScale * (r - stateBoundRadius(childState));
#endif
            float childScale = pScale * uSigmaMin[j];
#if SURFACE_CONDENSATION
            condensationFoldHit(
              img,
              childScale,
              depth + 1,
#if SURFACE_CHAOS
              childState,
#endif
              best,
              rootD, rootS
            );
#endif
#if SURFACE_SCHEDULE
            float cert = childScale * (r - childBound.w);
#else
            float cert = childScale * (r - stateBoundRadius(childState));
#endif
#if SURFACE_CONDENSATION
            if (lastLevel) cert = 1e30;
#endif
            // Exactly one tuple leaves the top-2 ladder per candidate — the
            // displaced runner-up, or the candidate itself. It spills into
            // the rank-3/4 ladder or folds below; empty-slot sentinels flow
            // through both harmlessly (key 1e30 never inserts, r = 0 never
            // folds).
            float eKey = key;
            vec3 eQ = img;
            float eScale = childScale;
            float eR = r;
            float eCert = cert;
            // eState is UNCONDITIONAL: the plain build's state-bound sites
            // read it through the chaos-guarded helpers, which fall back to
            // the union ball whenever the index is not a real state
            // (2026-09-26 regression, layer two — an undeclared eState in
            // every non-chaos build).
            int eState = childState;
            if (key < c1Key) {
              eKey = c2Key;
              eQ = c2Q;
              eScale = c2Scale;
              eR = c2R;
              eCert = c2Cert;
#if SURFACE_CHAOS
              eState = c2State;
#endif
              c2Key = c1Key;
              c2Q = c1Q;
              c2Scale = c1Scale;
              c2R = c1R;
              c2Cert = c1Cert;
#if SURFACE_CHAOS
              c2State = c1State;
#endif
              c1Key = key;
              c1Q = img;
              c1Scale = childScale;
              c1R = r;
              c1Cert = cert;
              c1Map = j;
#if SURFACE_CHAOS
              c1State = childState;
#endif
            } else if (key < c2Key) {
              eKey = c2Key;
              eQ = c2Q;
              eScale = c2Scale;
              eR = c2R;
              eCert = c2Cert;
#if SURFACE_CHAOS
              eState = c2State;
#endif
              c2Key = key;
              c2Q = img;
              c2Scale = childScale;
              c2R = r;
              c2Cert = cert;
#if SURFACE_CHAOS
              c2State = childState;
#endif
            }
            // Spill into the rank-3/4 ladder (unconditional at width 4);
            // what THAT evicts (or the spilled tuple itself, when it beats
            // neither slot) falls through to the fold below.
            if (eKey < c3Key) {
#if SURFACE_CONDENSATION
              // Keep the sentinel/occupancy key paired with the evicted
              // tuple; see the value body's identical ladder above.
              float tKey = c4Key;
#else
              // The evicted key is dead past this point — only the folded
              // fields (point, scale, radius, certificate) survive; width 4
              // is hardcoded here, so there is no tKey.
#endif
              vec3 tQ = c4Q;
              float tScale = c4Scale;
              float tR = c4R;
              float tCert = c4Cert;
#if SURFACE_CHAOS
              int tState = c4State;
#endif
              c4Key = c3Key;
              c4Q = c3Q;
              c4Scale = c3Scale;
              c4R = c3R;
              c4Cert = c3Cert;
#if SURFACE_CHAOS
              c4State = c3State;
#endif
              c3Key = eKey;
              c3Q = eQ;
              c3Scale = eScale;
              c3R = eR;
              c3Cert = eCert;
#if SURFACE_CHAOS
              c3State = eState;
#endif
#if SURFACE_CONDENSATION
              eKey = tKey;
#endif
              eQ = tQ;
              eScale = tScale;
              eR = tR;
              eCert = tCert;
#if SURFACE_CHAOS
              eState = tState;
#endif
            } else if (eKey < c4Key) {
#if SURFACE_CONDENSATION
              float tKey = c4Key;
#endif
              vec3 tQ = c4Q;
              float tScale = c4Scale;
              float tR = c4R;
              float tCert = c4Cert;
#if SURFACE_CHAOS
              int tState = c4State;
#endif
              c4Key = eKey;
              c4Q = eQ;
              c4Scale = eScale;
              c4R = eR;
              c4Cert = eCert;
#if SURFACE_CHAOS
              c4State = eState;
#endif
#if SURFACE_CONDENSATION
              eKey = tKey;
#endif
              eQ = tQ;
              eScale = tScale;
              eR = tR;
              eCert = tCert;
#if SURFACE_CHAOS
              eState = tState;
#endif
            }
            // The tuple leaving the beam frontier: escaped candidates fold
            // their REFINED certificate (one extra Hutchinson level closes
            // the barely-escaped-sibling balloon) — skipped whole when its
            // plain certificate cannot beat the running min anyway (the
            // oracle's laziness guard, bit-exact); an in-sphere tuple
            // carries no positive certificate — it can only get here past
            // FOUR smaller keys, the (shrunken) residual drop the validity
            // slots left.
#if SURFACE_SCHEDULE
            if (eR > childBound.w && eCert < best) {
#else
            if (eR > stateBoundRadius(eState) && eCert < best) {
#endif
              best = min(
                best,
                refinedCert(eQ, eR, eScale, depth + 1, eState)
              );
#if SURFACE_CONDENSATION
#if SURFACE_SCHEDULE
            } else if (eKey < 1e29 && futureCondensation && eR <= childBound.w &&
                       !condensationBandOpenAtNextDepth(depth)) {
#else
            } else if (eKey < 1e29 && futureCondensation && eR <= stateBoundRadius(eState) &&
                       !condensationBandOpenAtNextDepth(depth)) {
#endif
              // One level short of the band's opening the stamp expansion
              // folds the first enabled stamps' real terms instead of the
              // invariant-ball terminal; deeper pre-band levels keep the
              // ball terminal.
              condensationExpandStamps(eQ, eScale, eR, eState, depth, best);
#endif
            }
          }
        }
      }
#if SURFACE_SCHEDULE
      if (depth == uScheduleDepth) {
#else
      if (depth == 0) {
#endif
        firstChoice = c1Map;
      }
#if SURFACE_SCHEDULE
#if SURFACE_PATTERN
      if (depth + 1 == uScheduleDepth) patternScheduleSource = c1Q;
#endif
      if (depth >= uScheduleDepth) {
        trapAcc += trapW * uTrapIndex[c1Map];
        trapNorm += trapW;
        trapW *= uColorSpeed;
      }
      rings = min(rings, c1R / childBound.w);
      sheets = min(sheets, abs(c1Q.y) / childBound.w);
#else
      trapAcc += trapW * uTrapIndex[c1Map];
      trapNorm += trapW;
      trapW *= uColorSpeed;
      rings = min(rings, c1R / uBoundingRadius);
      sheets = min(sheets, abs(c1Q.y) / uBoundingRadius);
#endif
      aLive = false;
      bLive = false;
      v1Live = false;
      v2Live = false;
      if (c1Key < 1e29) {
#if SURFACE_SCHEDULE
        if (c1R > childEscape) {
#else
        if (c1R > 2.0 * stateBoundRadius(c1State)) {
#endif
          best = min(best, c1Cert);
        } else {
          aQ = c1Q;
          aScale = c1Scale;
          aR = c1R;
#if SURFACE_CHAOS
          aState = c1State;
#endif
          aLive = true;
        }
      }
      if (c2Key < 1e29) {
#if SURFACE_SCHEDULE
        if (c2R > childEscape) {
#else
        if (c2R > 2.0 * stateBoundRadius(c2State)) {
#endif
          best = min(best, c2Cert);
        } else {
          bQ = c2Q;
          bScale = c2Scale;
          bR = c2R;
#if SURFACE_CHAOS
          bState = c2State;
#endif
          bLive = true;
        }
      }
      if (c3Key < 1e29) {
#if SURFACE_SCHEDULE
        if (c3R > childBound.w) {
#else
        if (c3R > stateBoundRadius(c3State)) {
#endif
          if (c3Cert < best) {
            best = min(
              best,
              refinedCert(c3Q, c3R, c3Scale, depth + 1, c3State)
            );
          }
        } else {
          v1Q = c3Q;
          v1Scale = c3Scale;
#if SURFACE_CHAOS
          v1State = c3State;
#endif
          v1Live = true;
        }
      }
      if (c4Key < 1e29) {
#if SURFACE_SCHEDULE
        if (c4R > childBound.w) {
#else
        if (c4R > stateBoundRadius(c4State)) {
#endif
          if (c4Cert < best) {
            best = min(
              best,
              refinedCert(c4Q, c4R, c4Scale, depth + 1, c4State)
            );
          }
        } else {
          v2Q = c4Q;
          v2Scale = c4Scale;
#if SURFACE_CHAOS
          v2State = c4State;
#endif
          v2Live = true;
        }
      }
#if SURFACE_CONDENSATION
      if (lastLevel) {
        bandEnded = true;
        break;
      }
#endif
    }
#if SURFACE_CONDENSATION
    if (aLive) condensationFoldHit(aQ, aScale, uMaxDepth,
#if SURFACE_CHAOS
      aState,
#endif
      best, rootD, rootS);
    if (bLive) condensationFoldHit(bQ, bScale, uMaxDepth,
#if SURFACE_CHAOS
      bState,
#endif
      best, rootD, rootS);
    if (v1Live) condensationFoldHit(v1Q, v1Scale, uMaxDepth,
#if SURFACE_CHAOS
      v1State,
#endif
      best, rootD, rootS);
    if (v2Live) condensationFoldHit(v2Q, v2Scale, uMaxDepth,
#if SURFACE_CHAOS
      v2State,
#endif
      best, rootD, rootS);
#endif
#if SURFACE_CONDENSATION
    if (aLive && !bandEnded) {
#else
    if (aLive) {
#endif
#if SURFACE_SCHEDULE
      vec4 terminalBound = surfaceLevelBound(uMaxDepth);
      best = min(best, aScale * (aR - terminalBound.w));
#else
      best = min(best, aScale * (aR - stateBoundRadius(aState)));
#endif
    }
#if SURFACE_CONDENSATION
    if (bLive && !bandEnded) {
#else
    if (bLive) {
#endif
#if SURFACE_SCHEDULE
      vec4 terminalBound = surfaceLevelBound(uMaxDepth);
      best = min(best, bScale * (bR - terminalBound.w));
#else
      best = min(best, bScale * (bR - stateBoundRadius(bState)));
#endif
    }
    // Validity chains fold NO cap terminal — deliberately asymmetric with
    // A/B. In-sphere means inside the bounding SPHERE, not near the
    // attractor, so a validity chain's cap terminal is a vacuous negative
    // bound that can only ever pull the estimate toward a fabricated hit
    // (the membrane direction the validity-slot record calls the visually
    // harmful one), never fix a real one — the piece it tracks sits within
    // sigmaMax_chain * 2R of the query, sub-resolution wherever the depth
    // cap is not clamped. Measured (the beam harness, all systems, both
    // estimators, widths 3/4): folding them changes NOTHING — whenever a
    // validity chain survives to the cap, chain A holds an equal-or-deeper
    // branch whose terminal already dominates — so the fold is omitted on
    // principle, not cost. (The disclosed repro3 void-false-hit uptick, 0
    // -> 2/435 refined at width 4, comes from A's OWN terminal on wanderer
    // branches the validity slots keep alive in-sphere to the depth cap —
    // and in-sphere is not near-attractor, so the KIFS last-value bound is
    // vacuous for them at ANY cap size: re-measured unchanged after the
    // descent-depth ceiling rose from 48 to 128.) Normalize the top-down
    // blend. Every call that can reach a hit runs depth 0 (uMapCount >= 1,
    // chains start live), so trapNorm >= 1; the guard just keeps a
    // zero-map placeholder call from dividing by zero.
    trap = trapNorm > 0.0 ? trapAcc / trapNorm : 0.0;
#if SURFACE_CONDENSATION
    if (rootD <= best) firstChoice = rootS;
    // A finite emitter union has no recursive palette choices.
    if (uMapCount == 0) trap = uTrapIndex[firstChoice];
#endif
    rings = clamp(rings, 0.0, 1.0);
    sheets = clamp(sheets, 0.0, 1.0);
    float d = max(best, sphereBound);
    return d * uFinalSigmaMin;
  }
#endif

#if SURFACE_FOLD_LENS
  #undef surfaceDE
#if SURFACE_BALLOON
  // The lens wrapper owns the variant's PUBLIC names — which under the
  // balloon are surfaceDEFractal (the balloon wrapper past main()'s
  // prologue owns surfaceDE itself), so re-establish the rename.
  #define surfaceDE surfaceDEFractal
  #define surfaceDEMarch surfaceDEMarchFractal
#endif
  ${swirlLensShaderSource("glsl", 3)}
  ${inversionDistanceShaderSource("glsl")}
  /**
   * Pure-fold FINAL lens, mirroring the oracle's descendLens line for
   * line: the visible set is F(A) with F = w*V(M p + t), so each of V's
   * inverse branches seeds one root descent through the untouched cores
   * above (uFinal* is packed identity when this define is on), with the
   * fold branch vocabulary — preimage, conformal sigma, region floor —
   * lifted one level to the query. The estimate is the min over branch
   * terms, floored by the visible-set sphere bound. Prunes (region floor
   * vs best, sphere certificate vs best, visible-sphere pin) are
   * value-exact — see the oracle's doc for the argument, and the cutoff
   * contract note there for why inner descents receive min(best, cutoff)
   * / factor.
   */
  float surfaceDE(vec3 p, float cutoff) {
    float visBound = length(p) - uVisibleRadius;
    int kind = int(uLensParams.x);
    float absW = uLensParams.z;
#if SURFACE_POST
    float postSigmaMin = uLensRadii.w;
#endif
#if SURFACE_POST
    vec3 u = applyLensPost(p) * uLensParams.y;
#else
    vec3 u = p * uLensParams.y;
#endif
    if (kind == ${SURFACE_LENS_SWIRL}) {
      vec3 pre = swirlLensInverse(u);
      vec3 q = uLensInvM * pre + uLensInvT;
      float factor = absW * uLensParams.w / uLensRadii.y;
      return max(factor * surfaceDECore(q, cutoff / factor), visBound);
    }
#if SURFACE_POST
    FoldRadii fr = foldRadiiOf(uLensRadii.xyz);
#else
    FoldRadii fr = foldRadiiOf(uLensRadii);
#endif
    float best = 1e30;
    float ru = 0.0;
    vec3 pre0 = vec3(0.0);
    vec3 pre1 = vec3(0.0);
    vec3 pre2 = vec3(0.0);
    vec3 dUp = vec3(0.0);
    vec3 dDn = vec3(0.0);
    vec3 v = vec3(0.0);
    float sfSigma = 1.0;
    float sfRd = 0.0;
    if (kind == 1) {
      pre0 = u;
      pre1 = fr.wall2 - u;
      pre2 = -fr.wall2 - u;
      dUp = max(u - fr.wall, 0.0);
      dDn = max(-fr.wall - u, 0.0);
    } else {
      ru = length(u);
    }
    int branchCount = kind == 1 ? 27 : (kind == 2 ? 3 : 81);
    for (int b = 0; b < branchCount; b++) {
      if (kind == 2 || (kind == 3 && b % 27 == 0)) {
        int s = kind == 2 ? b : b / 27;
        if (s == 0) {
          v = u;
          sfSigma = 1.0;
          sfRd = max(fr.fixedR - ru, 0.0);
        } else if (s == 1) {
          v = fr.innerScale * u;
          sfSigma = fr.innerSigma;
          sfRd = max(ru - fr.outputR, 0.0);
        } else {
          if (ru < fr.midMinR) {
            // Shell guard (the oracle's): fold the settled shell bound,
            // skip the branch + its box expansion.
#if SURFACE_POST
            float shellCert = absW * postSigmaMin * (fr.fixedR - ru);
#else
            float shellCert = absW * (fr.fixedR - ru);
#endif
            if (shellCert < best) {
              best = shellCert;
              if (best <= visBound) {
                return visBound;
              }
              if (cutoff > 0.0 && best < cutoff) {
                return max(best, visBound);
              }
            }
            if (kind == 3) {
              b += 26;
            }
            continue;
          }
          float invR2 = fr.fixedR2 / (ru * ru);
          v = u * invR2;
          sfSigma = ru * fr.invFixedR;
          sfRd = max(max(fr.fixedR - ru, ru - fr.outputR), 0.0);
        }
        if (kind == 3) {
          pre0 = v;
          pre1 = fr.wall2 - v;
          pre2 = -fr.wall2 - v;
          dUp = max(v - fr.wall, 0.0);
          dDn = max(-fr.wall - v, 0.0);
        }
      }
      vec3 pre;
      float branchRd;
      if (kind == 2) {
        pre = v;
        branchRd = sfRd;
      } else {
        int bb = kind == 1 ? b : b % 27;
        int selX = bb % 3;
        int selY = (bb / 3) % 3;
        int selZ = bb / 9;
        pre = vec3(
          selX == 0 ? pre0.x : (selX == 1 ? pre1.x : pre2.x),
          selY == 0 ? pre0.y : (selY == 1 ? pre1.y : pre2.y),
          selZ == 0 ? pre0.z : (selZ == 1 ? pre1.z : pre2.z)
        );
        vec3 dd = vec3(
          selX == 0 ? max(dUp.x, dDn.x) : (selX == 1 ? dUp.x : dDn.x),
          selY == 0 ? max(dUp.y, dDn.y) : (selY == 1 ? dUp.y : dDn.y),
          selZ == 0 ? max(dUp.z, dDn.z) : (selZ == 1 ? dUp.z : dDn.z)
        );
        float boxRd = length(dd);
        branchRd = kind == 1 ? boxRd : max(sfRd, sfSigma * boxRd);
      }
#if SURFACE_POST
      float flr = absW * postSigmaMin * branchRd;
#else
      float flr = absW * branchRd;
#endif
      if (flr > 0.0 && flr >= best) {
        continue;
      }
      vec3 q = uLensInvM * pre + uLensInvT;
      float factor = absW * sfSigma * uLensParams.w;
      float rq = length(q - uBoundCenter);
      // The core never undercuts its own depth-0 sphere bound, so a branch
      // whose scaled sphere certificate reaches the running min cannot
      // advance it — an exact skip.
      if (factor * (rq - uBoundingRadius) >= best) {
        continue;
      }
      float innerCutoff = cutoff > 0.0 ? min(best, cutoff) / factor : 0.0;
      float term = factor * surfaceDECore(q, innerCutoff);
      term = max(term, flr);
      if (term < best) {
        best = term;
        if (best <= visBound) {
          return visBound;
        }
        if (cutoff > 0.0 && best < cutoff) {
          return max(best, visBound);
        }
      }
    }
    return max(best, visBound);
  }

  // x is the certified stride; y retains the scalar global-G acceptance.
  // Both derive from ONE raw descent, including each balloon source query.
  vec2 surfaceDEMarch(vec3 p, float cutoff) {
    if (int(uLensParams.x) != ${SURFACE_LENS_SWIRL}) {
      return vec2(surfaceDE(p, cutoff));
    }
    float visBound = length(p) - uVisibleRadius;
#if SURFACE_POST
    vec3 u = applyLensPost(p) * uLensParams.y;
#else
    vec3 u = p * uLensParams.y;
#endif
    vec3 pre = swirlLensInverse(u);
    vec3 q = uLensInvM * pre + uLensInvT;
    float affineFactor = uLensParams.z * uLensParams.w;
    float factor = affineFactor / uLensRadii.y;
    // A rejecting floor needs the exact raw value before recovering a
    // longer stride. A below-cutoff value alone promises only a hit.
    float innerCutoff = cutoff > 0.0 && visBound < cutoff ? cutoff / factor : 0.0;
    float raw = surfaceDECore(q, innerCutoff);
    float acceptance = max(factor * raw, visBound);
    if (acceptance < cutoff) return vec2(acceptance);
    float localLipschitz = swirlMarchInverseLipschitz(length(u), uLensRadii.x, uLensRadii.y);
    return vec2(max((affineFactor / localLipschitz) * raw, visBound), acceptance);
  }

  float surfaceDE(vec3 p) {
    return surfaceDE(p, 0.0);
  }
#if SURFACE_PATTERN
  // The fold-lens hit-info overload's winning core query, published for the
  // pattern arm in main() (see the assignment in that overload's epilogue).
  vec3 patternFoldLensSource;
#endif

  /** Hit-shading overload under the lens: re-run the branch loop tracking
   * the ARGMIN branch's core query, then fetch the shading extras from one
   * core hit call on that winner. Called once per accepted hit; the return
   * value keeps signature parity (main() discards it). */
  float surfaceDE(
    vec3 p,
    out int firstChoice,
    out float trap,
    out float rings,
    out float sheets
  ) {
    int kind = int(uLensParams.x);
    float absW = uLensParams.z;
#if SURFACE_POST
    float postSigmaMin = uLensRadii.w;
#endif
#if SURFACE_POST
    vec3 u = applyLensPost(p) * uLensParams.y;
#else
    vec3 u = p * uLensParams.y;
#endif
    if (kind == ${SURFACE_LENS_SWIRL}) {
      vec3 pre = swirlLensInverse(u);
      vec3 q = uLensInvM * pre + uLensInvT;
#if SURFACE_PATTERN
      patternFoldLensSource = q;
#endif
      return surfaceDECore(q, firstChoice, trap, rings, sheets);
    }
#if SURFACE_POST
    FoldRadii fr = foldRadiiOf(uLensRadii.xyz);
#else
    FoldRadii fr = foldRadiiOf(uLensRadii);
#endif
    float best = 1e30;
    float ru = 0.0;
    vec3 pre0 = vec3(0.0);
    vec3 pre1 = vec3(0.0);
    vec3 pre2 = vec3(0.0);
    vec3 dUp = vec3(0.0);
    vec3 dDn = vec3(0.0);
    vec3 v = vec3(0.0);
    float sfSigma = 1.0;
    float sfRd = 0.0;
    if (kind == 1) {
      pre0 = u;
      pre1 = fr.wall2 - u;
      pre2 = -fr.wall2 - u;
      dUp = max(u - fr.wall, 0.0);
      dDn = max(-fr.wall - u, 0.0);
    } else {
      ru = length(u);
    }
    // Fallback: the identity-branch query, so a fully pruned loop (only
    // reachable off-surface) still hands the core hit call a sane point.
    vec3 bestQ = uLensInvM * u + uLensInvT;
    int branchCount = kind == 1 ? 27 : (kind == 2 ? 3 : 81);
    for (int b = 0; b < branchCount; b++) {
      if (kind == 2 || (kind == 3 && b % 27 == 0)) {
        int s = kind == 2 ? b : b / 27;
        if (s == 0) {
          v = u;
          sfSigma = 1.0;
          sfRd = max(fr.fixedR - ru, 0.0);
        } else if (s == 1) {
          v = fr.innerScale * u;
          sfSigma = fr.innerSigma;
          sfRd = max(ru - fr.outputR, 0.0);
        } else {
          if (ru < fr.midMinR) {
            if (kind == 3) {
              b += 26;
            }
            continue;
          }
          float invR2 = fr.fixedR2 / (ru * ru);
          v = u * invR2;
          sfSigma = ru * fr.invFixedR;
          sfRd = max(max(fr.fixedR - ru, ru - fr.outputR), 0.0);
        }
        if (kind == 3) {
          pre0 = v;
          pre1 = fr.wall2 - v;
          pre2 = -fr.wall2 - v;
          dUp = max(v - fr.wall, 0.0);
          dDn = max(-fr.wall - v, 0.0);
        }
      }
      vec3 pre;
      float branchRd;
      if (kind == 2) {
        pre = v;
        branchRd = sfRd;
      } else {
        int bb = kind == 1 ? b : b % 27;
        int selX = bb % 3;
        int selY = (bb / 3) % 3;
        int selZ = bb / 9;
        pre = vec3(
          selX == 0 ? pre0.x : (selX == 1 ? pre1.x : pre2.x),
          selY == 0 ? pre0.y : (selY == 1 ? pre1.y : pre2.y),
          selZ == 0 ? pre0.z : (selZ == 1 ? pre1.z : pre2.z)
        );
        vec3 dd = vec3(
          selX == 0 ? max(dUp.x, dDn.x) : (selX == 1 ? dUp.x : dDn.x),
          selY == 0 ? max(dUp.y, dDn.y) : (selY == 1 ? dUp.y : dDn.y),
          selZ == 0 ? max(dUp.z, dDn.z) : (selZ == 1 ? dUp.z : dDn.z)
        );
        float boxRd = length(dd);
        branchRd = kind == 1 ? boxRd : max(sfRd, sfSigma * boxRd);
      }
#if SURFACE_POST
      float flr = absW * postSigmaMin * branchRd;
#else
      float flr = absW * branchRd;
#endif
      if (flr > 0.0 && flr >= best) {
        continue;
      }
      vec3 q = uLensInvM * pre + uLensInvT;
      float factor = absW * sfSigma * uLensParams.w;
      float rq = length(q - uBoundCenter);
      if (factor * (rq - uBoundingRadius) >= best) {
        continue;
      }
      float term = factor * surfaceDECore(q, 0.0);
      term = max(term, flr);
      if (term < best) {
        best = term;
        bestQ = q;
      }
    }
#if SURFACE_PATTERN
    // The pattern arm's source-hit handoff: a fold final is multivalued, so
    // the pattern evaluator cannot invent one matrix inverse — it must use
    // the WINNING branch's already-resolved core query (the frame oracle's
    // foldFinalSourceHit). The hit-info overload below is the only place
    // that point exists, so it publishes it here for main()'s pattern arm
    // to read (surface-pattern-frame.ts's contract, verbatim).
    patternFoldLensSource = bestQ;
#endif
    return surfaceDECore(bestQ, firstChoice, trap, rings, sheets);
  }
#endif

// Closes SURFACE_SPHAIRA's #else arm, then SURFACE_MENGER's #else arm,
// then SURFACE_BULB's #else arm, then SURFACE_ESCAPE's: everything from
// the fold-lens rename through the lens wrapper exists only when NEITHER
// forward-orbit variant (escape, bulb), the menger carve, nor the
// sphairahedron fold is on.
#endif
#endif
#endif
#endif
#endif

#if SURFACE_BALLOON
#undef surfaceDE
  // The balloon union: fractal/balloon-de.ts's estimateBalloonDistance
  // mirrored term for term over the variant's public DE. min(DE(p),
  // (|p-c|/rho)*DE(I(p))) is conservative at every R; the shell cutoff
  // scales by the inverse of its value factor so the cutoff early-exit
  // contract survives verbatim (the oracle's module doc carries the
  // argument).
  vec3 balloonInvert(vec3 p, out float scale) {
    vec3 d = p - uBalloonCenter;
    // f32 floor: 1e-6 * rho (the explorer echo's precedent, scene.ts) —
    // the CPU oracle's 1e-12 would drown in dot(d,d)'s f32 rounding
    // near c.
    float fl = 1.0e-6 * uBalloonRho;
    float r2 = max(dot(d, d), fl * fl);
    float r = max(length(d), fl);
    scale = r / uBalloonRho;
    return uBalloonCenter + (uBalloonR * uBalloonR / r2) * d;
  }
  // The union requires its inner estimator to be far-field SOUND — a true
  // lower bound on distance for queries outside the ball. The certified
  // IFS descents are (far queries exit through the value-exact sphere
  // floor), but the escape DE's zero-iteration far value is |q|/dr = |q|
  // — not a distance to anything — and the plain march never evaluates it
  // (the visible-sphere gate starts rays at the ball). The balloon march
  // DOES: unclamped, the very first step from the camera blew through the
  // whole scene and every ray missed (measured — a black frame). The
  // clamp below is exactly the certified far-field the IFS cores already
  // have: the set lives inside the bailout ball, so |q| - R_ball is a
  // true conservative bound out there; inside the ball the escape
  // heuristic applies unchanged (a claim-class note). NOTE the
  // app never routes an escape session here anymore — the escape solid's
  // interior reaches the ball center, so its echo swallows the camera
  // (scene.setEscapeSystem's measured-degeneracy comment) — but the
  // combination stays source-valid and the clamp records the far-field
  // requirement for any future composition.
  float balloonInnerDE(vec3 p, float cutoff) {
#if SURFACE_ESCAPE
    float rrEsc = length(p);
    if (rrEsc > uBoundingRadius) return rrEsc - uBoundingRadius;
#endif
#if SURFACE_BULB
    // The bulb DE needs the identical far-field clamp: its zero-iteration
    // far value is 0.5*|y|*ln|y|/sigma, likewise not a distance to
    // anything, and the set lives inside the same marching ball. A
    // separate #if rather than a compound condition, so both names stay
    // JS-resolved (resolveVariantArms) and no dead text ever reaches the
    // driver.
    float rrBulb = length(p);
    if (rrBulb > uBoundingRadius) return rrBulb - uBoundingRadius;
#endif
    return surfaceDEFractal(p, cutoff);
  }
  float balloonInnerDE(vec3 p) {
#if SURFACE_ESCAPE
    float rrEsc = length(p);
    if (rrEsc > uBoundingRadius) return rrEsc - uBoundingRadius;
#endif
#if SURFACE_BULB
    float rrBulb = length(p);
    if (rrBulb > uBoundingRadius) return rrBulb - uBoundingRadius;
#endif
    return surfaceDEFractal(p);
  }
  float surfaceDE(vec3 p, float cutoff) {
    float dF = balloonInnerDE(p, cutoff);
    float scale;
    vec3 q = balloonInvert(p, scale);
    float dS =
      scale * balloonInnerDE(q, cutoff > 0.0 ? cutoff / scale : 0.0);
    return min(dS, dF);
  }
#if SURFACE_FOLD_LENS
#undef surfaceDEMarch
  vec2 surfaceDEMarch(vec3 p, float cutoff) {
    vec2 fractal = surfaceDEMarchFractal(p, cutoff);
    float scale;
    vec3 q = balloonInvert(p, scale);
    float innerCutoff = cutoff > 0.0 ? cutoff / scale : 0.0;
    vec2 inner = surfaceDEMarchFractal(q, innerCutoff);
    vec2 shell = scale * inner;
    float radius = length(p - uBalloonCenter);
    if (uLensParams.x == 4.0 && (innerCutoff <= 0.0 || inner.y >= innerCutoff) && radius >= 1.0e-6 * uBalloonRho) {
      shell.x = max(shell.x, inversionDistanceLowerBound(radius, uBalloonR * uBalloonR, inner.x));
    }
    if (innerCutoff > 0.0 && inner.y < ${1 + SWIRL_BALLOON_STRIDE_TRANSITION} * innerCutoff) {
      float blend = max(0.0, ${(1 / SWIRL_BALLOON_STRIDE_TRANSITION).toFixed(1)} * (inner.y / innerCutoff - 1.0));
      shell.x = shell.y + blend * (shell.x - shell.y);
    }
    return min(shell, vec2(fractal.y));
  }
#endif
  // Composes over the variant's own NO-CUTOFF form, never the cutoff form
  // above: fold systems route that form to the width-1 probe, and
  // building on the cutoff form would silently upgrade every normal/AO
  // tap back to the full-width descent — the 23.8x shading regression.
  float surfaceDE(vec3 p) {
    float dF = balloonInnerDE(p);
    float scale;
    vec3 q = balloonInvert(p, scale);
    float dS = scale * balloonInnerDE(q);
    return min(dS, dF);
  }
  // Hit-info with argmin routing (the oracle's attribution convention:
  // ties -> fractal). The descent runs at the winning term's own query
  // point; colorPos reports that point so the height/radius color sources
  // read the shell's SOURCE geometry instead of clamping at the far wall.
  // shell mirrors the same argmin as a 0/1 flag — 1.0 when the inverted
  // echo term won, 0.0 on the fractal term or a tie — so the caller can
  // restrict the tint mix to shell hits alone.
  float surfaceDEBalloonHitInfo(
    vec3 p,
    out vec3 colorPos,
    out float shell,
    out int firstChoice,
    out float trap,
    out float rings,
    out float sheets
  ) {
    float dF = balloonInnerDE(p);
    float scale;
    vec3 q = balloonInvert(p, scale);
    float dS = scale * balloonInnerDE(q);
    if (dS < dF) {
      colorPos = q;
      shell = 1.0;
      return scale * surfaceDEFractal(q, firstChoice, trap, rings, sheets);
    }
    colorPos = p;
    shell = 0.0;
    return surfaceDEFractal(p, firstChoice, trap, rings, sheets);
  }

#endif
${surfaceSolidShadowSource(false)}
#if SURFACE_GROUND_PLANE
  /** Ground plane: an infinite one-sided floor at y = uGroundY, dropped
   * below the session ball (uGroundBallC/uGroundBallR — balloonBall's
   * convention for IFS, the origin bailout ball for escape; certified to
   * contain the visible set), receiving the fractal's penumbra shadow.
   * Only rays that MISS the fractal reach it: the ball sits strictly
   * above the plane, so along any downward ray every possible surface hit
   * precedes the plane crossing — the floor can never occlude geometry.
   * Uniforms live in this arm rather than the shared block so the OFF
   * variants' resolved source stays
   * byte-identical (the uBalloonCenter precedent). */
  /** The out param cov is the trace-alpha coverage flag: 1 where the
   * floor was actually lit, 0 where this function returned the caller's
   * own backdrop. The WebGPU arm counts a PLANE terminal for exactly
   * those pixels, so the two engines' blank-frame arithmetic agrees on a
   * document with a floor. */
  vec3 shadeGroundPlane(
    vec3 ro,
    vec3 rd,
    vec3 background,
    out float cov,
    out float layerCoverage,
    out float layerFog,
    out float layerDepth
  ) {
    cov = 0.0;
    layerCoverage = 0.0;
    layerFog = 0.0;
    layerDepth = 0.0;
    // One-sided: visible from above only; parallel or climbing rays miss.
    if (ro.y <= uGroundY || rd.y >= -1.0e-6) {
      return background;
    }
    float tp = (uGroundY - ro.y) / rd.y;
    vec3 hp = ro + rd * tp;
    vec2 rel = hp.xz - uGroundBallC.xz;
    // Scene-anchored radial fade to the pixel's own backdrop color, so
    // neither a disc edge nor a hard horizon ever shows; past the far
    // band the floor IS the background and the shading below is skipped.
    float fade =
      1.0 - smoothstep(uGroundFadeStart, uGroundFadeEnd, length(rel));
    if (fade <= 0.0) {
      return background;
    }
    cov = 1.0;
    layerCoverage = fade;
    layerDepth = dot(hp - ro, uFocusPlane.xyz);

    // Penumbra shadow toward the light: the hit path's DE loop, adapted
    // for a start OUTSIDE the certified ball. Two analytic gates make the
    // infinite floor affordable — cost proportional to the shadow
    // CORRIDOR, not the floor area:
    //  (a) ball behind: with the floor >= 1.02 R below the center, a
    //      shadow ray whose closest approach to the ball center lies at
    //      or behind its start keeps 8 d / ts >= 1 everywhere (d is at
    //      least |p - C| - R along it, and min_s 8 (sqrt(s^2 + D^2) - R)
    //      / s ~ 8 (0.992 D - R) >= 0 once D >= 1.008 R) — shadow is
    //      exactly 1, zero DE evals.
    //  (b) corridor: a closest approach clearing 1.05 R + 0.3 * along
    //      keeps the penumbra ratio provably >= 1 against the 8 / ts
    //      sharpening (numerically margined across the corridor's
    //      geometries) — again shadow 1 for free. The margin errs toward
    //      marching; the estimators' far field is their value-exact
    //      sphere floor, so the gated and marched answers agree at the
    //      boundary.
    // Inside the corridor the loop's exit is outside-AND-receding — the
    // hit path's |sp| > 1.05 R alone would fire immediately down here.
    float shadow = 1.0;
#if SURFACE_OPTICS_CLOSED_SOLID
    // Closed-solid: the shadow ray's visibility is the STRAIGHT
    // transmittance through the optical solid (the emitted
    // transportShadowVisibility — per-channel, Beer-tinted; the
    // corridor's analytic gates ride inside it). There is no opaque
    // occluder to penumbra-march — the displayed object IS the glass —
    // so the scalar penumbra below is compiled out with the backend.
    vec3 shadowV = transportShadowVisibility(
      hp,
      uLightDir,
      uGroundBallC,
      uGroundBallR,
      uVisibleRadius
    );
#else
    vec3 toC = uGroundBallC - hp;
    float along = dot(toC, uLightDir);
    float perp2 = dot(toC, toC) - along * along;
    float corridor = uGroundBallR * 1.05 + 0.3 * along;
    if (along > 0.0 && perp2 < corridor * corridor) {
      float ts = uGroundBallR * 4.0e-4;
      for (int i = 0; i < uShadowSteps; i++) {
        vec3 sp = hp + uLightDir * ts;
        float d = surfaceDE(sp);
        shadow = min(shadow, 8.0 * d / ts);
        ts += clamp(d, uGroundBallR * 2.0e-4, uVisibleRadius * 0.1);
        if (shadow < 0.02 ||
            (dot(sp - uGroundBallC, uLightDir) > 0.0 &&
              length(sp - uGroundBallC) > uGroundBallR * 1.05)) {
          break;
        }
      }
      shadow = clamp(shadow, 0.0, 1.0);
    }
#endif

    // Contact occlusion: the hit path's AO taps straight up from the
    // floor, skipped once the floor point is provably beyond every tap's
    // reach of the ball (each tap needs DE < tap height, and DE is at
    // least |hp - C| - hh - R — so |hp - C| >= R + 2 hh_max certifies
    // occlusion 0; 0.02 R of margin on top).
    float ao = 1.0;
    float reach = uGroundBallR * (1.02 + 0.04 * float(uAoTaps));
    vec3 relC = hp - uGroundBallC;
    if (dot(relC, relC) < reach * reach) {
      float occ = 0.0;
      float wgt = 1.0;
      float norm = 0.0;
      for (int i = 1; i <= uAoTaps; i++) {
        float hh = uGroundBallR * 0.02 * float(i);
        occ += wgt *
          clamp((hh - surfaceDE(hp + vec3(0.0, hh, 0.0))) / hh, 0.0, 1.0);
        norm += wgt;
        wgt *= 0.6;
      }
      ao = clamp(1.0 - 0.85 * occ / norm, 0.0, 1.0);
    }

    // The hit path's lighting minus specular (a matte floor), in the same
    // linear space: n is +y, so diffuse is just uLightDir.y.
    float diffuse = max(uLightDir.y, 0.0);
#if SURFACE_OPTICS_CLOSED_SOLID
    // The shadow term is the straight per-channel transmittance, so the
    // floor's lighting carries the glass's Beer tint instead of a black
    // occluder silhouette.
    vec3 lit = (uAmbient * ao + (1.0 - uAmbient) * diffuse * shadowV) *
      envTint(vec3(0.0, 1.0, 0.0));
#else
    vec3 lit = (uAmbient * ao + (1.0 - uAmbient) * diffuse * shadow) *
      envTint(vec3(0.0, 1.0, 0.0));
#endif
    vec3 floorAlbedo = uGroundAlbedo;
    if (uGroundPattern == 1) {
      float cell = max(uGroundBallR * uGroundTileScale, 1.0e-4);
      vec2 tile = floor((hp.xz - uGroundBallC.xz) / cell);
      float checker = mod(tile.x + tile.y, 2.0);
      floorAlbedo *= mix(0.035, 1.0, checker);
    } else if (uGroundPattern == 2) {
      // The pentagrid floor: rel is already this point relative to the
      // ball center, and the footprint is the tier-INDEPENDENT acceptance
      // epsilon at the plane distance (the pattern arm's convention — a
      // preview may coarsen sampling, never the material detail).
      floorAlbedo = floorPentagridAlbedo(rel, uAcceptPixelEps * tp);
    }
    vec3 floorLinear = pow(floorAlbedo, vec3(2.2));
    vec3 col = pow(
      floorLinear * (lit + vec3(uGroundEmission)),
      vec3(1.0 / 2.2)
    );

    // Depth fog, the hit path's formula at the plane distance: the fog
    // origin is the ray's closest approach to the ball center (clamped to
    // the segment), so the floor under the fractal stays as crisp as the
    // fractal and the fade band fogs like the far wall it is.
    float dist = tp - clamp(dot(uGroundBallC - ro, rd), 0.0, tp);
    float fog =
      1.0 - exp(-0.12 * pow(dist * uFogDensity / max(uVisibleRadius, 1.0e-6), 2.0));
    col = mix(col, mix(background, uFogTint, uFogTintStrength), clamp(fog, 0.0, 1.0));
    layerFog = clamp(fog, 0.0, 1.0);

    return mix(background, col, fade);
  }

#endif
#if SURFACE_OPTICS
  // The optical transport — spliced AFTER every public-DE redefinition (the
  // fold-lens wrapper, the balloon union, the tiling wrapper's public
  // entries) so its boundary query marches the composed object, and before
  // main(), whose shade site routes optical hits through the trace below.
  // ONE math text for both GLSL tracers (surfaceTransportSource); the
  // mirrored lattice carrier rewrites the domain exit after splicing, the
  // same way it rewrites the march's own sphere gate.
${surfaceTransportSource(false)}
#endif
  void main() {
    // The shared background shape at FULL-IMAGE coordinates. This arm
    // always traces the whole image (capture scissors strips out of a
    // full-size target), so vUv IS imageUv — the compute arm, which traces
    // capture BANDS, carries a bgOffset/bgExtent pair instead.
    vec3 background = mix(uBgBottom, uBgTop, backgroundShapeT(vUv));

    // Reconstruct the camera ray by unprojecting this pixel on the near
    // and far clip planes — at the supersampling pass's own point inside
    // the pixel (the pixel centre on every single-pass trace).
    vec2 ndc = (vUv + uPixelJitter.xy) * 2.0 - 1.0;
    vec4 nearP = uInvProjView * vec4(ndc, -1.0, 1.0);
    vec4 farP = uInvProjView * vec4(ndc, 1.0, 1.0);
    vec3 rd = normalize(farP.xyz / farP.w - nearP.xyz / nearP.w);
    vec3 ro = uCamPos;

#if SURFACE_BALLOON
    // Balloon mode drops the visible-sphere skip (the oracle module's
    // march-entry semantics): every ray can hit the enclosing shell, so
    // every ray marches from the camera, capped at uBalloonFar past the
    // balloon center — capped rays fall through to the existing background
    // below (the balloon is a HIT, not a background). The sphere entry
    // still seeds the fog origin, so the FRACTAL's own depth fog is
    // unchanged — and for rays that MISS the sphere the origin is the
    // closest-approach depth max(-b, 0), NOT 0: both forms meet at the
    // silhouette (disc -> 0 collapses the entry to -b), so the fog origin
    // is CONTINUOUS across the whole frame. Seeding misses from the camera
    // instead painted the sphere's silhouette as a visibly lighter disc
    // over the shell — same wall, ~|cam| less fog distance inside the disc
    // than one pixel outside it (user-reported on the R=0.99 mid-flip from
    // a far camera). Shell hits nearer than the origin clamp fog at zero
    // (the min just before the fog term).
    float radius = uVisibleRadius * 1.02;
    float b = dot(ro, rd);
    float c = dot(ro, ro) - radius * radius;
    float disc = b * b - c;
    float tFar = length(uCamPos - uBalloonCenter) + uBalloonFar;
    float t = 0.0;
    float tEnter = max(-b - (disc >= 0.0 ? sqrt(disc) : 0.0), 0.0);
#else
    // Entry/exit against the origin-centered sphere bounding the VISIBLE
    // set (small margin so silhouettes right at the bound aren't clipped):
    // solve |ro + t rd|^2 = radius^2. No intersection, or an exit behind
    // the camera, is a miss.
    float radius = uVisibleRadius * 1.02;
    float b = dot(ro, rd);
    float c = dot(ro, ro) - radius * radius;
    float disc = b * b - c;
    if (disc < 0.0) {
#if SURFACE_GROUND_PLANE
      float planeCov;
      float planeLayerCoverage;
      float planeLayerFog;
      float planeLayerDepth;
      outColor = vec4(
        shadeGroundPlane(
          ro,
          rd,
          background,
          planeCov,
          planeLayerCoverage,
          planeLayerFog,
          planeLayerDepth
        ),
        planeCov
      );
      outTraceLayer = traceLayer(
        planeLayerCoverage,
        planeLayerFog,
        planeLayerDepth
      );
#else
      outColor = vec4(background, 0.0);
      outTraceLayer = traceLayer(0.0, 0.0, 0.0);
#endif
      return;
    }
    float sq = sqrt(disc);
    float tFar = -b + sq;
    if (tFar <= 0.0) {
#if SURFACE_GROUND_PLANE
      float planeCovExit;
      float planeLayerCoverageExit;
      float planeLayerFogExit;
      float planeLayerDepthExit;
      outColor = vec4(
        shadeGroundPlane(
          ro,
          rd,
          background,
          planeCovExit,
          planeLayerCoverageExit,
          planeLayerFogExit,
          planeLayerDepthExit
        ),
        planeCovExit
      );
      outTraceLayer = traceLayer(
        planeLayerCoverageExit,
        planeLayerFogExit,
        planeLayerDepthExit
      );
#else
      outColor = vec4(background, 0.0);
      outTraceLayer = traceLayer(0.0, 0.0, 0.0);
#endif
      return;
    }
    float t = max(-b - sq, 0.0);
    // Where the ray enters the bounding sphere — the depth-fog origin.
    float tEnter = t;
#endif

    // Tiny dithered start: just breaks banding on grazing rays. Hashed on
    // the JITTERED pixel so supersampling passes get independent start
    // offsets instead of averaging one banding pattern N times.
    t += hash(gl_FragCoord.xy + uPixelJitter.zw) * uPixelEps * max(t, 1.0);

    // --- sphere trace
    // ------------------------------------------------------- Cone-style
    // hit test: accept once the bound drops below the pixel's angular
    // footprint at that depth (uPixelEps * t — resolution scales with
    // distance), floored so the test can't degenerate at t ~ 0. That same
    // epsilon is handed to the DE as its early-out cutoff: this test is
    // all the step asks of the descent, so the descent may stop as soon as
    // its bound is provably under it. A returned value at or above the
    // epsilon is the full-descent distance bit for bit, so the step length
    // below never drifts. The march runs the plain DE overload; the hit's
    // coloring extras are fetched once below.
#if SURFACE_FOLD_LENS
    float lensEpsScale = int(uLensParams.x) == ${SURFACE_LENS_SWIRL} ? 1.0 / uLensRadii.y : 1.0;
#endif
    bool hit = false;
    // Whole-ray budget for grid cell skips, SEPARATE from uMarchSteps: a
    // skip is one texel read, orders of magnitude cheaper than the descent
    // uMarchSteps exists to bound, and its conservative floor advances far
    // less than the analytic step it stands in for — charging skips
    // against the march budget shrank the ray's REACH, dissolving
    // far/threaded geometry into dropout speckle. Running dry here only
    // falls through to the analytic step: slower, never wrong.
    int gridSkips = GRID_SKIP_CAP;
    for (int i = 0; i < uMarchSteps; i++) {
      if (t > tFar) {
        break;
      }
      // Acceptance epsilon: tier-independent by design — see
      // uAcceptPixelEps.
      float eps = max(uAcceptPixelEps * t, uBoundingRadius * uHitFloor);
#if SURFACE_FOLD_LENS
      eps *= lensEpsScale;
#endif
      // Empty-space skip: texture reads against the precomputed grid
      // before paying a descent. The stored floor bounds the distance
      // from ANYWHERE in the sample's cell (surface-grid.ts's validity
      // chain), so a step of g cannot cross the surface — and a floor
      // above eps also proves this sample is no hit, so the analytic DE
      // has nothing to add. Cells outside the grid's certified sphere
      // store 0 and fall through; uStepScale damps the step exactly as
      // the analytic path damps its own, since the floors inherit the
      // same probed-bounding-radius margins the damping exists for.
      // Consecutive skips drain in this inner walk — the same
      // read/compare/step sequence the outer \`continue\` used to
      // produce, bit for bit — so they spend gridSkips, not analytic
      // march steps.
      if (uGridEnabled > 0.5) {
        for (; gridSkips > 0; gridSkips--) {
#if SURFACE_BALLOON
          // A balloon ray marches from the CAMERA out to the far cap
          // rather than across the visible sphere, so most of its samples
          // land OUTSIDE the grid cube — where the sampler's edge clamp
          // hands back a BORDER cell's floor. That floor still bounds the
          // FRACTAL from here (the cube is convex and holds the
          // attractor, so clamping is a projection onto it and can only
          // shorten the distance), but it bounds NOTHING about the SHELL,
          // which at any radius the enable admits lies entirely outside
          // the cube. So an out-of-box sample takes no skip at all — the
          // same in-box restriction the balloon's coverage measurement
          // modelled, whose admitted-system 18.1-31.1% of steps skipped is
          // the rate AFTER it. Inside the box the stored floor is a valid union bound by
          // that measurement's own per-cell check (surface-grid.ts's
          // balloon section).
          vec3 gridUv = (ro + rd * t) * uGridInvSpan + 0.5;
          if (any(lessThan(gridUv, vec3(0.0))) ||
              any(greaterThan(gridUv, vec3(1.0)))) {
            break;
          }
#endif
          float g =
            texture(uGridTex, (ro + rd * t) * uGridInvSpan + 0.5).r;
          if (g <= eps) {
            break;
          }
          t += g * uStepScale;
          if (t > tFar) {
            break;
          }
          eps = max(uAcceptPixelEps * t, uBoundingRadius * uHitFloor);
#if SURFACE_FOLD_LENS
          eps *= lensEpsScale;
#endif
        }
        if (t > tFar) {
          break;
        }
      }
      // The per-step cone-footprint depth cap runs CPU-side only — see
      // the note above the descent bodies for the measured Mesa link
      // cliff that keeps it out of this shader.
#if SURFACE_FOLD_LENS
      vec2 marchSample = surfaceDEMarch(ro + rd * t, eps);
      float d = marchSample.y;
#else
      float d = surfaceDE(ro + rd * t, eps);
#endif
      if (d < eps) {
        hit = true;
        break;
      }
#if SURFACE_FOLD_LENS
#if SURFACE_BALLOON
      t += marchSample.x * uStepScale;
#else
      t += d * uStepScale;
#endif
#else
      t += d * uStepScale;
#endif
    }
    if (!hit) {
      if (t > tFar) {
#if SURFACE_GROUND_PLANE
        // Sphere-exit misses land on the floor. A floor pixel is COVERED
        // when shadeGroundPlane sets planeCovMiss, otherwise it is a MISS.
        float planeCovMiss;
        float planeLayerCoverageMiss;
        float planeLayerFogMiss;
        float planeLayerDepthMiss;
        outColor = vec4(
          shadeGroundPlane(
            ro,
            rd,
            background,
            planeCovMiss,
            planeLayerCoverageMiss,
            planeLayerFogMiss,
            planeLayerDepthMiss
          ),
          planeCovMiss
        );
        outTraceLayer = traceLayer(
          planeLayerCoverageMiss,
          planeLayerFogMiss,
          planeLayerDepthMiss
        );
#else
        outColor = vec4(background, 0.0);
        outTraceLayer = traceLayer(0.0, 0.0, 0.0);
#endif
        return;
      }
      // The trace target's alpha is an invisible status byte: RGBA8 UNORM
      // encodes 0.5 as 128 for EXHAUSTED, distinct from MISS 0 and COVERED
      // 255. RGB remains the same backdrop, and BLIT_FRAGMENT strips the
      // status to presented alpha 1.
      outColor = vec4(background, ${SURFACE_TRACE_EXHAUSTED_ALPHA.toFixed(1)});
      outTraceLayer = traceLayer(0.0, 0.0, 0.0);
      return;
    }
    vec3 pos = ro + rd * t;

    // One hit-info evaluation for the coloring extras: the hit point's
    // depth-0 greedy map, orbit-trap coordinate, and rings/sheets traps
    // (the distance itself is discarded — the march already accepted this
    // point).
    int firstChoice;
    float trap;
    float rings;
    float sheets;
#if SURFACE_BALLOON
    // Argmin routing: a shell hit's extras come from the descent at its
    // INVERTED query point, and cpos carries that point to the
    // height/radius color sources below.
    vec3 cpos;
    float shell;
    surfaceDEBalloonHitInfo(pos, cpos, shell, firstChoice, trap, rings, sheets);
#else
#if SURFACE_SHAPE_TRAP
    // The trap-carrying forward overload's sixth out — only the
    // escape/bulb arms compile it (surfaceFragmentResolvedFor refuses
    // every other pairing), so this call site can name it plainly.
    float shapeTrap;
    surfaceDE(pos, firstChoice, trap, rings, sheets, shapeTrap);
#else
    surfaceDE(pos, firstChoice, trap, rings, sheets);
#endif
#endif
#if SURFACE_OPTICS
    // The optical transport's lane: a hit whose slot resolves an admitted
    // optical model is painted by the dielectric trace — the SAME inline
    // replay schedule the compute lane drives across dispatches, collapsed
    // into one invocation because this tracer renders whole strips
    // statelessly (every strip is a complete re-trace; the pump's
    // cancellation boundary is the strip draw). A classic slot falls
    // through to the classic shade site below, byte for byte.
    int oSlot = clamp(firstChoice, 0, uMapCount - 1);
#if SURFACE_CONDENSATION
    oSlot = clamp(firstChoice, 0, uShadeCount - 1);
#endif
    vec4 opticsLane0 = uMapOptics[oSlot * 2];
    vec4 opticsLane1 = uMapOptics[oSlot * 2 + 1];
    if (opticsLane0.x > 0.0) {
      float iorO = opticsLane0.x;
      float radiusO = opticsLane0.y;
      vec3 absorbO = vec3(opticsLane0.z, opticsLane0.w, opticsLane1.x);
      float distortionO = opticsLane1.y;
      for (int pass = 0; pass < TRANSPORT_REPLAY_PASSES; pass++) {
        float thetaO = dielectricReplayTheta(float(pass), TRANSPORT_INITIAL_THETA);
        TransportTrace traced = transportTrace(
          pos,
          rd,
          thetaO,
          iorO,
          radiusO,
          absorbO,
          background,
          distortionO
        );
        if (traced.status == TRANSPORT_STATUS_INVALID) {
          // Never retried, never presented as background: black.
          outColor = vec4(0.0, 0.0, 0.0, 1.0);
          outTraceLayer = traceLayer(1.0, 0.0, dot(pos - ro, uFocusPlane.xyz));
          return;
        }
        if ((traced.status == TRANSPORT_STATUS_COMPLETE ||
             traced.status == TRANSPORT_STATUS_RESIDUAL) &&
            traced.residual <= TRANSPORT_ERROR_BUDGET) {
          // The hit path's own output lines (the compute lane's accepted
          // paint): linear radiance encoded by the file's 2.2 convention,
          // then the depth fog at the primary hit. The fog's sphere entry
          // is recomputed here rather than reusing the march's tEnter — the
          // compute lane's own paint does the same, from the same ball.
          vec3 displayT = pow(max(traced.radiance, vec3(0.0)), vec3(1.0 / 2.2));
          float radiusG = uVisibleRadius * 1.02;
          float bqT = dot(ro, rd);
          float cqT = dot(ro, ro) - radiusG * radiusG;
          float sqT = sqrt(max(bqT * bqT - cqT, 0.0));
          float tEnterT = min(max(-bqT - sqT, 0.0), t);
          float fogT =
            1.0 - exp(-0.12 * pow((t - tEnterT) * uFogDensity / max(uVisibleRadius, 1.0e-6), 2.0));
          outColor = vec4(
            mix(displayT, mix(background, uFogTint, uFogTintStrength), clamp(fogT, 0.0, 1.0)),
            1.0
          );
          outTraceLayer = traceLayer(
            1.0,
            clamp(fogT, 0.0, 1.0),
            dot(pos - ro, uFocusPlane.xyz)
          );
          return;
        }
        if (traced.status == TRANSPORT_STATUS_UNRESOLVED) {
          // A failure is final at its first pass: a halved theta re-creates
          // the failing path and fails again (DIELECTRIC_REPLAY_PASSES).
          break;
        }
        // Still pending: the replay schedule re-traces this sample from
        // scratch at the next pass's halved theta; falling out of the loop
        // is the schedule exhausted — final UNRESOLVED work. Black, never
        // background.
      }
      outColor = vec4(0.0, 0.0, 0.0, 1.0);
      outTraceLayer = traceLayer(1.0, 0.0, dot(pos - ro, uFocusPlane.xyz));
      return;
    }
    // A classic slot: the classic shade site owns this pixel exactly as
    // before.
#endif

    // --- shade --------------------------------------------------------------
    // Normal from the DE gradient (tetrahedron offsets: four samples instead
    // of six), probed at the hit's own resolution scale. A hit with a
    // vanishing gradient still needs SOME normal; face the camera rather
    // than dividing by ~zero.
    float h = max(uPixelEps * t, uBoundingRadius * 2.0e-4);
    vec2 e = vec2(1.0, -1.0) * 0.5773;
    vec3 grad = e.xyy * surfaceDE(pos + e.xyy * h) +
      e.yyx * surfaceDE(pos + e.yyx * h) +
      e.yxy * surfaceDE(pos + e.yxy * h) +
      e.xxx * surfaceDE(pos + e.xxx * h);
    vec3 n = dot(grad, grad) > 1e-12 ? normalize(grad) : -rd;

    // Base color by source. Sources 1-5 sample the LUT built CPU-side by
    // color.ts's ONE ramp definition — no ramp math lands here; height and
    // radius normalize against the visible bounding sphere, the world-space
    // frame the tracer already lives in; rings and sheets arrive
    // pre-normalized from the descent.
    vec3 base;
    if (uColorSource == 0) {
#if SURFACE_SPHERE_INVERSION
      base = uSiColor[clamp(firstChoice, 0, uSiCounts.z + 2)].rgb;
#else
#if SURFACE_CONDENSATION
      base = uMapColor[clamp(firstChoice, 0, uShadeCount - 1)];
#else
      base = uMapColor[clamp(firstChoice, 0, uMapCount - 1)];
#endif
#endif
    } else {
      float u;
      if (uColorSource == 1) {
        u = trap;
#if SURFACE_BALLOON
      // The winning term's SOURCE point: a shell hit reads its
      // pre-inversion geometry, so the ramps sweep the same range as the
      // fractal's own instead of clamping at the far wall.
      } else if (uColorSource == 2) {
        u = clamp(cpos.y / uVisibleRadius * 0.5 + 0.5, 0.0, 1.0);
      } else if (uColorSource == 3) {
        u = clamp(length(cpos) / uVisibleRadius, 0.0, 1.0);
#else
      } else if (uColorSource == 2) {
        u = clamp(pos.y / uVisibleRadius * 0.5 + 0.5, 0.0, 1.0);
      } else if (uColorSource == 3) {
        u = clamp(length(pos) / uVisibleRadius, 0.0, 1.0);
#endif
      } else if (uColorSource == 4) {
        u = rings;
#if SURFACE_SHAPE_TRAP
      } else if (uColorSource == 5) {
        u = sheets;
      } else {
        // Source 6, the shape trap — reachable only in trap-carrying
        // sessions (scene.ts resolves the select's value to "transform"
        // for every other one).
        u = shapeTrap;
      }
#else
      } else {
        u = sheets;
      }
#endif
      base = texture(uColorLUT, vec2(u, 0.5)).rgb;
    }
#if SURFACE_BALLOON
    // Renderer-neutral balloon coordinate (balloon-de.ts): the normalized
    // radius of the exact pre-inversion source query whose shell image won.
    // Palette first, then the orthogonal tint mix below. Fractal-term hits
    // and explicit inherit retain the existing base path exactly.
    if (uBalloonPaletteEnabled > 0.5 && shell > 0.5) {
      float balloonU = clamp(
        length(cpos - uBalloonCenter) / uBalloonRho,
        0.0,
        1.0
      );
      float balloonIndex = min(floor(balloonU * 256.0), 255.0);
      base = texture(
        uBalloonColorLUT,
        vec2((balloonIndex + 0.5) / 256.0, 0.5)
      ).rgb;
    }
    // The echo's own tint, on the BASE ALBEDO before lighting — shell
    // restricts it to the inverted term (the oracle's own attribution;
    // ties go to the fractal), so a fractal-term hit is untouched at any
    // strength. strength 0 (the default) makes this mix(base,
    // uBalloonTint, 0.0) == base — today's frame byte for byte.
    base = mix(base, uBalloonTint, uBalloonTintStrength * shell);
#endif
#if SURFACE_PATTERN
    // Patterned albedo, BEFORE lighting and fog — the document's order:
    // color source -> balloon palette -> tint -> pattern -> lighting -> fog.
    // The pattern is object-attached, so the albedo reads the RAW attractor
    // point, reconstructed by reversing the render's remaps in the
    // surface-pattern-frame.ts order (visible hit -> balloon source query
    // -> final inverse; a fold final is multivalued and uses the winning
    // branch's already-resolved core query instead of an invented matrix
    // inverse). The hit's own slot picks its material from the shared B
    // lane; the footprint is the tier-INDEPENDENT acceptance epsilon at the
    // hit depth, normalized by the raw bounding radius, so preview and
    // settle tiers cannot change the material detail.
    vec3 patternSource;
#if SURFACE_SCHEDULE
    patternSource = patternScheduleSource;
    vec4 patternBound = surfaceLevelBound(uScheduleDepth);
    vec3 objectP = (patternSource - patternBound.xyz) / patternBound.w;
    float patternFootprint = uAcceptPixelEps * t / patternBound.w;
#else
#if SURFACE_FOLD_LENS
    patternSource = patternFoldLensSource;
#else
    patternSource = pos;
#if SURFACE_BALLOON
    if (shell > 0.5) {
      patternSource = cpos;
    }
#endif
    patternSource = uFinalInvM * patternSource + uFinalInvT;
#endif
    vec3 objectP = (patternSource - uBoundCenter) / uBoundingRadius;
    float patternFootprint = uAcceptPixelEps * t / uBoundingRadius;
#endif
#if SURFACE_CONDENSATION
    int patternSlot = clamp(firstChoice, 0, uShadeCount - 1);
#else
    int patternSlot = clamp(firstChoice, 0, uMapCount - 1);
#endif
    base = patternShade(
      base,
      objectP,
      uMapFinishB[patternSlot],
      uPatternCalibration,
      sheets,
      patternFootprint
    );
#endif

    // Soft shadow: classic DE penumbra toward the light — the shadow ray's
    // closest approach to a surface, sharpened by 8/ts, starting just off
    // the surface to dodge self-shadowing. Leaving the bounding sphere
    // means fully lit from there on, and near-black penumbras end early.
    float shadow = 1.0;
    float ts = h * 2.0;
    for (int i = 0; i < uShadowSteps; i++) {
      vec3 sp = pos + n * h * 2.0 + uLightDir * ts;
#if SURFACE_BALLOON
      // The balloon receives shadows, never casts them: shadow rays test
      // the FRACTAL alone, so the enclosing shell cannot black out the
      // scene it wraps. Tetra normal and AO stay on the public union
      // forms. balloonInnerDE, not surfaceDEFractal: a shell hit launches
      // this ray from far OUTSIDE the ball, where the escape core's raw
      // far value is unsound (its doc above) — the clamped form both
      // keeps it sound and walks the ray to the ball in a few steps, so
      // the fractal's occlusion is actually tested.
      float d = balloonInnerDE(sp);
#else
      float d = surfaceDE(sp);
#endif
      shadow = min(shadow, 8.0 * d / ts);
      ts += clamp(d, uBoundingRadius * 2.0e-4, uVisibleRadius * 0.1);
      if (shadow < 0.02 || length(sp) > uVisibleRadius * 1.05) {
        break;
      }
    }
    shadow = clamp(shadow, 0.0, 1.0);

    // Ambient occlusion: five short DE probes along the normal, each
    // measuring how far the free space at height hh falls short of hh
    // (crevices leave less), geometrically down-weighted with depth.
    float occ = 0.0;
    float wgt = 1.0;
    float norm = 0.0;
    for (int i = 1; i <= uAoTaps; i++) {
      float hh = uBoundingRadius * 0.02 * float(i);
      occ += wgt * clamp((hh - surfaceDE(pos + n * hh)) / hh, 0.0, 1.0);
      norm += wgt;
      wgt *= 0.6;
    }
    float ao = norm > 0.0
      ? clamp(1.0 - 0.85 * occ / norm, 0.0, 1.0)
      : 1.0;

#if SURFACE_FINISH
    // The hit's depth-0 map picks its AUTHORED finish — surface-finish.ts's
    // finishShade, the fixed formula of the #else branch made parametric,
    // handed this pixel's own backdrop for its reflection and transmission
    // terms. The forward arms (escape, bulb) set firstChoice 0, so there
    // the HEAD transform's finish is the scene's; the caller packs it as
    // the one live slot.
#if SURFACE_CONDENSATION
    int fSlot = clamp(firstChoice, 0, uShadeCount - 1);
#else
    int fSlot = clamp(firstChoice, 0, uMapCount - 1);
#endif
    vec3 col = finishShade(base, pos, n, rd, shadow, ao, background, uMapFinishA[fSlot], uMapFinishB[fSlot], uAcceptPixelEps);
#else
    float diffuse = max(dot(n, uLightDir), 0.0);
    vec3 halfVec = normalize(uLightDir - rd);
    float specular = pow(max(dot(n, halfVec), 0.0), 32.0) * 0.4;

    vec3 lit = (uAmbient * ao + (1.0 - uAmbient) * diffuse * shadow) *
      envTint(n);
    // Light in linear space (as in voxel-material.ts): base is
    // sRGB-authored (color.ts), so decode with gamma 2.2, apply the
    // light/specular product there, and re-encode for the pass-through
    // canvas (ColorManagement is off). A fully lit, specular-free surface
    // round-trips to base verbatim — the authored-color invariant the rest
    // of the app keeps — while midtones and shadows are no longer crushed
    // ~2x by scaling the gamma encoding itself.
    vec3 linBase = pow(base, vec3(2.2));
    vec3 col = pow(linBase * lit + vec3(specular * shadow), vec3(1.0 / 2.2));
#endif

#if SURFACE_BALLOON
    // A shell hit can land NEARER than the sphere entry seeding the fog
    // origin; clamp so the fog term's pow never sees a negative base
    // (undefined in GLSL) and such hits read fog-free — the march-entry
    // semantics above. tEnter is dead past the fog term.
    tEnter = min(tEnter, t);
#endif
    // Depth fog toward the backdrop: squared-exponential in the distance
    // traveled inside the bounding sphere — ~0.38 haze at the far side (a
    // full 2R chord), a depth cue matching the explorer's fog feel
    // (constants tuned by eye).
    float fog =
      1.0 - exp(-0.12 * pow((t - tEnter) * uFogDensity / max(uVisibleRadius, 1.0e-6), 2.0));
    col = mix(col, mix(background, uFogTint, uFogTintStrength), clamp(fog, 0.0, 1.0));

    // Alpha 1: a HIT. The alpha channel of this tracer's output is a
    // terminal-status flag — 1 where the frame drew something, 0 for a
    // miss, and 0.5 for an exhausted ray — and never an opacity. It is invisible to the
    // user because BLIT_FRAGMENT strips it to 1 at every present (three
    // r163+ creates the canvas alpha:true regardless of the renderer's
    // alpha param, so a coverage-0 pixel reaching the canvas composites
    // the page's own background ADDITIVELY over the pane — measured
    // +#0f1018 on every miss pixel); the one reader is scene.ts's settle
    // fold, which counts it off the TRACE target so the WebGL arm can
    // answer the blank-frame question the WebGPU arm answers from its own
    // per-ray status tally.
    outColor = vec4(col, 1.0);
    outTraceLayer = traceLayer(
      1.0,
      clamp(fog, 0.0, 1.0),
      dot(pos - ro, uFocusPlane.xyz)
    );
  }
`;
}

/** The one shipped fragment source, at the module-load-resolved probe
 * width. */
const SURFACE_FRAGMENT = buildSurfaceFragment(resolveShadeDeWidth());

interface SurfacePostBuffers {
  group: THREE.UniformsGroup;
  matrices: Float32Array;
  lens: Float32Array;
}

const surfacePostBuffers = new WeakMap<
  THREE.ShaderMaterial,
  SurfacePostBuffers
>();

/** Write one row-major 3x3+t affine as a column-major homogeneous mat4. */
function writeSurfacePostMatrix(
  target: Float32Array,
  at: number,
  m: readonly number[] | null,
  t: readonly number[] | null,
): void {
  if (m === null || t === null) {
    target.fill(0, at, at + 16);
    for (let d = 0; d < 4; d++) target[at + d * 4 + d] = 1;
    return;
  }
  target.set(
    [
      m[0],
      m[3],
      m[6],
      0,
      m[1],
      m[4],
      m[7],
      0,
      m[2],
      m[5],
      m[8],
      0,
      t[0],
      t[1],
      t[2],
      1,
    ],
    at,
  );
}

function writeSurfacePostSlot(
  buffers: SurfacePostBuffers,
  slot: number,
  m: readonly number[] | null,
  t: readonly number[] | null,
): void {
  writeSurfacePostMatrix(buffers.matrices, slot * 16, m, t);
}

function writeSurfaceLensPost(
  buffers: SurfacePostBuffers,
  m: readonly number[] | null,
  t: readonly number[] | null,
): void {
  writeSurfacePostMatrix(buffers.lens, 0, m, t);
}

/** Whether the post UBO is attached — the state
 * {@link installSurfacePostBlock} compares against, read-only. */
function surfacePostBlockAttached(material: THREE.ShaderMaterial): boolean {
  const buffers = surfacePostBuffers.get(material);
  if (!buffers) {
    throw new TypeError(
      "surface material has no post block — build it with createSurfaceMaterial",
    );
  }
  return material.uniformsGroups.includes(buffers.group);
}

/** Attach the post UBO exactly while the resolved shader declares it. */
function installSurfacePostBlock(
  material: THREE.ShaderMaterial,
  enabled: boolean,
): boolean {
  const buffers = surfacePostBuffers.get(material);
  if (!buffers) {
    throw new TypeError(
      "surface material has no post block — build it with createSurfaceMaterial",
    );
  }
  if (surfacePostBlockAttached(material) === enabled) return false;
  material.uniformsGroups = enabled
    ? [...material.uniformsGroups, buffers.group]
    : material.uniformsGroups.filter((group) => group !== buffers.group);
  return true;
}

interface SurfaceSphereInversionBuffers {
  group: THREE.UniformsGroup;
  table: Float32Array;
  colors: Float32Array;
}

const surfaceSphereInversionBuffers = new WeakMap<
  THREE.ShaderMaterial,
  SurfaceSphereInversionBuffers
>();

/** Attach the sphere-inversion block exactly while the resolved shader
 * declares it — the post block's rule. */
function installSphereInversionBlock(
  material: THREE.ShaderMaterial,
  enabled: boolean,
): boolean {
  const buffers = surfaceSphereInversionBuffers.get(material);
  if (!buffers) {
    throw new TypeError(
      "surface material has no sphere-inversion block — build it with createSurfaceMaterial",
    );
  }
  const attached = material.uniformsGroups.includes(buffers.group);
  if (attached === enabled) return false;
  material.uniformsGroups = enabled
    ? [...material.uniformsGroups, buffers.group]
    : material.uniformsGroups.filter((group) => group !== buffers.group);
  return true;
}

/**
 * Per-tier march/shading budgets: map-heavy systems (Menger's 20 flat
 * maps, high-order kaleidoscopes — whose sectors cost no slots but still
 * cost inverse applications) pay per DE CALL, which the preview depth
 * clamp can't reduce — so the preview also trims how many DE calls a pixel
 * can spend. All tracer-side (march loop, shadow loop, AO taps, hit-test
 * floor): none of these appear in the CPU oracle's distance contract, so
 * the oracle-mirrored DE bodies are untouched.
 *
 * The full-tier march budget was born at 96 and moved to 160 by the
 * one-sided erosion bug: rays that thread gaps in near geometry or graze a
 * face at a shallow angle legitimately need well over 96 analytic steps at
 * close-up eps, and exhaustion painted background through whole regions of
 * standing geometry (view-dependent dropout speckle — the measured tail:
 * 0.80% of one worst pose's true hits lost at 96, 0.00% at 160 on
 * sierpinski; menger 0.27% -> 0.02%). Cost is bounded where it matters:
 * every full-tier submission is already sliced to measured GPU time by the
 * strip planner, and ordinary rays exit on hit or sphere-exit long before
 * either cap.
 */
export const SURFACE_FULL_MARCH_STEPS = 160;
export const SURFACE_PREVIEW_MARCH_STEPS = 40;
export const SURFACE_FULL_SHADOW_STEPS = 32;
export const SURFACE_PREVIEW_SHADOW_STEPS = 12;
export const SURFACE_FULL_AO_TAPS = 5;
export const SURFACE_PREVIEW_AO_TAPS = 3;
/** Cone hit-test floor as a fraction of the bounding radius. The preview's
 * is coarser so close-up frames (where uPixelEps * t degenerates and every
 * ray is near-surface) accept early instead of burning the whole march
 * budget per pixel. */
export const SURFACE_FULL_HIT_FLOOR = 1.0e-5;
export const SURFACE_PREVIEW_HIT_FLOOR = 2.0e-4;

const BLIT_FRAGMENT = /* glsl */ `
  precision highp float;
  uniform sampler2D uSrc;
  uniform sampler2D uLayer;
  uniform int uHasSource;
  uniform int uHasLayer;
  uniform int uComposite;
  /** Final-presentation-only depth of field. The expensive tracers always
   * retain CoC; this runtime branch decides whether a blit filters it. */
  uniform int uDepthOfField;
  /** Tiled compute capture flattens RGB+background on the CPU and carries
   * the sidecar's CoC byte in source alpha. Ordinary live/GLSL paths keep
   * it in uLayer.a. Both modes still force final output alpha to one. */
  uniform int uDofMetadataInSourceAlpha;
  uniform sampler2D uTraceBgImage;
  uniform int uTraceBgKind;
  uniform vec3 uTraceBgTop;
  uniform vec3 uTraceBgBottom;
  uniform int uTraceBgShape;
  uniform vec2 uTraceBgCenter;
  uniform vec2 uTraceBgScale;
  uniform sampler2D uLiveBgImage;
  uniform int uLiveBgKind;
  uniform vec3 uLiveBgTop;
  uniform vec3 uLiveBgBottom;
  uniform int uLiveBgShape;
  uniform vec2 uLiveBgCenter;
  uniform vec2 uLiveBgScale;
  in vec2 vUv;
  layout(location = 0) out vec4 outColor;
  layout(location = 1) out vec4 outLayer;

  float blitBackgroundShapeT(
    vec2 p,
    int shape,
    vec2 center,
    vec2 scale
  ) {
    if (shape == 1) {
      float r = clamp(length((p - center) * scale), 0.0, 1.0);
      return r * r * (3.0 - 2.0 * r);
    }
    return clamp(p.y, 0.0, 1.0);
  }

  vec3 blitBackground(
    sampler2D image,
    int kind,
    vec3 bottom,
    vec3 top,
    int shape,
    vec2 center,
    vec2 scale,
    vec2 p
  ) {
    if (kind == 1) {
      return texture(image, p).rgb;
    }
    return mix(bottom, top, blitBackgroundShapeT(p, shape, center, scale));
  }

  /** Fetch one sample and apply the live-background delta BEFORE it enters
   * the optical gather. This order is load-bearing for background-only
   * edits: every color participating in the blur sees the same live
   * backdrop, so a recolor never needs a retrace and cannot leave a halo
   * baked against the reference backdrop. */
  vec3 blitCompositeSample(vec2 p, out vec4 source, out vec4 layer) {
    source = texture(uSrc, p);
    layer = uHasLayer == 1
      ? texture(uLayer, p)
      : vec4(0.0, 0.0, 1.0, 1.0);
    if (uDepthOfField == 1) {
      // Color and beta retain the targets' linear filtering, especially when
      // a low-resolution preview is stretched. Coverage and signed depth are
      // classifications: fetch their nearest stored texel so interpolation
      // cannot invent a false focal layer between foreground and backdrop.
      ivec2 sourceSize = textureSize(uSrc, 0);
      ivec2 sourcePixel = clamp(
        ivec2(p * vec2(sourceSize)),
        ivec2(0),
        sourceSize - ivec2(1)
      );
      if (uDofMetadataInSourceAlpha == 1) {
        source.a = texelFetch(uSrc, sourcePixel, 0).a;
      } else if (uHasLayer == 1) {
        ivec2 layerSize = textureSize(uLayer, 0);
        ivec2 layerPixel = clamp(
          ivec2(p * vec2(layerSize)),
          ivec2(0),
          layerSize - ivec2(1)
        );
        vec4 nearestLayer = texelFetch(uLayer, layerPixel, 0);
        layer.r = nearestLayer.r;
        layer.a = nearestLayer.a;
      }
    }
    vec3 rgb = source.rgb;
    if (uComposite == 1) {
      vec3 liveBg = blitBackground(
        uLiveBgImage,
        uLiveBgKind,
        uLiveBgBottom,
        uLiveBgTop,
        uLiveBgShape,
        uLiveBgCenter,
        uLiveBgScale,
        p
      );
      vec3 traceBg = blitBackground(
        uTraceBgImage,
        uTraceBgKind,
        uTraceBgBottom,
        uTraceBgTop,
        uTraceBgShape,
        uTraceBgCenter,
        uTraceBgScale,
        p
      );
      rgb += layer.b * (liveBg - traceBg);
    }
    return rgb;
  }

  /** Decode the tracer's exact byte-domain map. Source-alpha capture reserves
   * byte 255 for uncovered and caps covered far geometry at 254, retaining a
   * one-byte coverage distinction without another full-image attachment. */
  float blitSignedCoc(vec4 source, vec4 layer, out float coverage) {
    float encoded;
    if (uDofMetadataInSourceAlpha == 1) {
      encoded = source.a;
      coverage = encoded < (254.5 / 255.0) ? 1.0 : 0.0;
    } else {
      encoded = layer.a;
      coverage = layer.r;
    }
    return clamp((encoded * 255.0 - 128.0) / 127.0, -1.0, 1.0);
  }

  /** Eight deterministic Poisson-ish offsets plus the separately sampled
   * center below: fixed work, no resolution- or blur-dependent loop count. */
  const vec2 DOF_TAPS[8] = vec2[8](
    vec2( 0.314,  0.125),
    vec2(-0.236,  0.352),
    vec2(-0.421, -0.146),
    vec2( 0.181, -0.487),
    vec2( 0.658,  0.326),
    vec2(-0.611,  0.513),
    vec2(-0.704, -0.458),
    vec2( 0.529, -0.733)
  );

  vec3 blitDecodeLight(vec3 rgb) {
    return pow(max(rgb, vec3(0.0)), vec3(2.2));
  }

  vec3 blitEncodeLight(vec3 rgb) {
    return pow(max(rgb, vec3(0.0)), vec3(1.0 / 2.2));
  }

  void main() {
    // ALPHA IS FORCED TO 1 HERE, and this is load-bearing: the tracers'
    // alpha channel is a terminal-status flag (1 = covered, 0.5 =
    // exhausted, 0 = miss), a private side-channel of the render targets — and three
    // r163+ creates the canvas WebGL context with alpha:true
    // unconditionally (the WebGLRenderer \`alpha\` param only picks the
    // default CLEAR alpha), so a verbatim copy handed the compositor
    // coverage-0 pixels over a nonzero RGB, which premultiplied
    // compositing reads as "add the page background". Measured: every miss
    // pixel of a WebGL surface settle gained exactly the page's own --bg
    // #0f1018 — +(15, 16, 24)/255 — which is what drove the two 4D arms'
    // object-mask IoU to 0.24/0.35. The canvas present (and the capture
    // path's present-then-toBlob) is where the coverage channel must stop;
    // the settle-target readbacks that COUNT it read the trace target,
    // never a blit destination.
    if (uHasSource == 0) {
      // Composite-layer prefill: unresolved pixels are uncovered live
      // backdrop, not stale target memory.
      vec3 liveBg = blitBackground(
        uLiveBgImage,
        uLiveBgKind,
        uLiveBgBottom,
        uLiveBgTop,
        uLiveBgShape,
        uLiveBgCenter,
        uLiveBgScale,
        vUv
      );
      outColor = vec4(liveBg, 1.0);
      outLayer = vec4(0.0, 0.0, 1.0, 1.0);
      return;
    }
    vec4 centerSource;
    vec4 centerLayer;
    vec3 centerRgb = blitCompositeSample(
      vUv,
      centerSource,
      centerLayer
    );
    // Exact legacy presentation when disabled: one source/layer read, the
    // same optional beta delta, and forced opaque alpha. No CoC decode or
    // neighboring sample can perturb this branch.
    if (uDepthOfField == 0) {
      outColor = vec4(centerRgb, 1.0);
      outLayer = centerLayer;
      return;
    }

    float centerCoverage;
    float centerCoc = blitSignedCoc(
      centerSource,
      centerLayer,
      centerCoverage
    );
    // The quantized focal byte and its immediate neighbor stay perfectly
    // crisp on covered geometry. Uncovered backdrop carries +1, so it never
    // takes this shortcut and can receive the splat of defocused geometry.
    if (centerCoverage > 0.5 && abs(centerCoc) <= (1.5 / 127.0)) {
      outColor = vec4(centerRgb, 1.0);
      outLayer = centerLayer;
      return;
    }

    vec2 sourceSize = vec2(textureSize(uSrc, 0));
    float maxRadiusPx = max(
      1.0,
      min(sourceSize.x, sourceSize.y) * 0.012
    );
    vec2 maxRadiusUv = vec2(maxRadiusPx) / max(sourceSize, vec2(1.0));
    float centerRadius = max(abs(centerCoc), 1.0 / 127.0);
    vec3 sum = blitDecodeLight(centerRgb) * 1.5;
    float sumWeight = 1.5;
    for (int i = 0; i < 8; i++) {
      vec2 tap = DOF_TAPS[i];
      float tapDistance = length(tap) * centerRadius;
      vec2 tapUv = clamp(
        vUv + tap * maxRadiusUv * centerRadius,
        vec2(0.0),
        vec2(1.0)
      );
      vec4 tapSource;
      vec4 tapLayer;
      vec3 tapRgb = blitCompositeSample(tapUv, tapSource, tapLayer);
      float tapCoverage;
      float tapCoc = blitSignedCoc(tapSource, tapLayer, tapCoverage);

      // A source contributes only where its own blur disc reaches this
      // destination. The small feather hides the nine-tap boundary without
      // widening the bounded radius.
      float reach = smoothstep(
        tapDistance - 0.06,
        tapDistance + 0.06,
        abs(tapCoc)
      );
      // Covered near geometry rejects materially farther samples (especially
      // uncovered +1 backdrop), preventing the classic bright/dark halo.
      // The reverse is allowed: a nearer defocused source may reach a farther
      // or uncovered center, approximating foreground scatter in one gather.
      float coveredCenter = smoothstep(0.01, 0.25, centerCoverage);
      float farther = smoothstep(
        2.0 / 127.0,
        8.0 / 127.0,
        tapCoc - centerCoc
      );
      float depthWeight = 1.0 - coveredCenter * farther;
      // Fractional edge coverage tempers a foreground splat into uncovered
      // backdrop while full-coverage geometry retains its full authority.
      float nearer = step(tapCoc, centerCoc - 2.0 / 127.0);
      float edgeWeight = mix(
        1.0,
        max(tapCoverage, 0.08),
        nearer * (1.0 - coveredCenter)
      );
      float kernel = 1.0 - 0.35 * dot(tap, tap);
      float weight = max(kernel, 0.0) * reach * depthWeight * edgeWeight;
      sum += blitDecodeLight(tapRgb) * weight;
      sumWeight += weight;
    }
    outColor = vec4(
      blitEncodeLight(sum / max(sumWeight, 1.0e-6)),
      1.0
    );
    outLayer = centerLayer;
  }
`;

/**
 * Upscale blit for every surface present: stretches a traced target (or
 * the compute frame's DataTexture) over the canvas. Hand-rolled rather
 * than MeshBasicMaterial so no color-space chunk can ever transform the
 * tracer's authored-sRGB output (ColorManagement is off app-wide, and this
 * module keeps all surface GLSL in one place). RGB is copied verbatim;
 * ALPHA IS FORCED TO 1 (see BLIT_FRAGMENT's comment: the tracers' alpha is
 * the terminal-status flag, and letting it reach the always-alpha:true canvas
 * composited the page background into every miss pixel). `src` is the
 * preview target's texture — bound once here by object identity, which
 * `WebGLRenderTarget.setSize` preserves across reallocations.
 */
interface SurfaceOpacityUserData {
  surfaceOpacityStates?: {
    full: readonly SurfaceOpacityState[];
    preview: readonly SurfaceOpacityState[];
  };
}

const SOLID_STATES: readonly SurfaceOpacityState[] = [
  { weight: 1, hidden: [], leads: true },
];

/** Remember the frames `de`'s faded maps need (`surface-opacity.ts`) on its
 * material, and return the records the first of them hides. Shared with the
 * 4D tracer, whose install calls it too. */
export function installSurfaceOpacityStates(
  material: THREE.ShaderMaterial,
  de: SurfaceOpacitySystem,
): readonly boolean[] {
  const full = surfaceOpacityStates(de);
  (material.userData as SurfaceOpacityUserData).surfaceOpacityStates = {
    full,
    preview: surfaceOpacityStates(de, SURFACE_OPACITY_PREVIEW_STATES),
  };
  return full[0].hidden;
}

/** The frames whose weighted mean draws what `material` holds at `tier`, in
 * either tracer. A material off the descent arm has no map to fade: whatever system
 * it last held, it draws one frame. */
export function surfaceOpacityStatesOf(
  material: THREE.ShaderMaterial,
  tier: "full" | "preview" = "full",
): readonly SurfaceOpacityState[] {
  const gated =
    material.defines.SURFACE_HIDDEN === 1 ||
    material.defines.SURFACE4_HIDDEN === 1;
  return (
    (gated &&
      (material.userData as SurfaceOpacityUserData).surfaceOpacityStates?.[
        tier
      ]) ||
    SOLID_STATES
  );
}

/** Which physical slots the next 3D frame hides at the root. */
export function setSurfaceRootHidden(
  material: THREE.ShaderMaterial,
  hidden: readonly boolean[],
): void {
  const lanes = material.uniforms.uRootHidden.value as THREE.Vector4[];
  for (const lane of lanes) lane.set(0, 0, 0, 0);
  hidden.forEach((hides, slot) => {
    if (hides) lanes[slot >> 2].setComponent(slot & 3, 1);
  });
}

/** Both tracers' output gamma, undone before light is averaged. */
const OPACITY_MIX_FRAGMENT = /* glsl */ `
  precision highp float;
  uniform sampler2D uMean;
  uniform sampler2D uMeanLayer;
  uniform sampler2D uPass;
  uniform sampler2D uPassLayer;
  uniform float uShare;
  uniform int uTakeDepth;
  layout(location = 0) out vec4 outColor;
  layout(location = 1) out vec4 outLayer;
  void main() {
    ivec2 p = ivec2(gl_FragCoord.xy);
    vec4 pass = texelFetch(uPass, p, 0);
    vec4 passLayer = texelFetch(uPassLayer, p, 0);
    if (uShare >= 1.0) {
      outColor = pass;
      outLayer = passLayer;
      return;
    }
    vec4 mean = texelFetch(uMean, p, 0);
    vec4 meanLayer = texelFetch(uMeanLayer, p, 0);
    vec3 lit = mix(
      pow(max(mean.rgb, 0.0), vec3(2.2)),
      pow(max(pass.rgb, 0.0), vec3(2.2)),
      uShare
    );
    outColor = vec4(pow(lit, vec3(1.0 / 2.2)), mean.a);
    outLayer = vec4(
      mix(meanLayer.rgb, passLayer.rgb, uShare),
      uTakeDepth == 1 ? passLayer.a : meanLayer.a
    );
  }
`;

/** Blends one opacity state's traced frame into the mean of those before it,
 * on the GPU and in linear light: what keeps a preview with faded maps free
 * of readbacks. `uShare` is the frame's share of the mean so far, and 1
 * copies it. The status alpha stays the first frame's. */
export function createSurfaceOpacityMixMaterial(
  placeholder: THREE.Texture,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uMean: { value: placeholder },
      uMeanLayer: { value: placeholder },
      uPass: { value: placeholder },
      uPassLayer: { value: placeholder },
      uShare: { value: 1 },
      uTakeDepth: { value: 1 },
    },
    vertexShader: SURFACE_VERTEX,
    fragmentShader: OPACITY_MIX_FRAGMENT,
    depthTest: false,
    depthWrite: false,
  });
}

export function createSurfaceBlitMaterial(
  src: THREE.Texture,
  layer: THREE.Texture = src,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uSrc: { value: src },
      uLayer: { value: layer },
      uHasSource: { value: 1 },
      uHasLayer: { value: 0 },
      uComposite: { value: 0 },
      // Runtime final-presentation switches. Scene wiring enables the first
      // only for a canvas/capture present, never for an offscreen seed; the
      // second selects tiled compute capture's packed source alpha.
      uDepthOfField: { value: 0 },
      uDofMetadataInSourceAlpha: { value: 0 },
      // Both image samplers always have a complete fallback texture bound;
      // kind 0 keeps the shipping analytic-gradient path active.
      uTraceBgImage: { value: src },
      uTraceBgKind: { value: 0 },
      uTraceBgTop: { value: new THREE.Vector3() },
      uTraceBgBottom: { value: new THREE.Vector3() },
      uTraceBgShape: { value: 0 },
      uTraceBgCenter: { value: new THREE.Vector2(0.5, 0.5) },
      uTraceBgScale: { value: new THREE.Vector2(1, 1) },
      uLiveBgImage: { value: src },
      uLiveBgKind: { value: 0 },
      uLiveBgTop: { value: new THREE.Vector3() },
      uLiveBgBottom: { value: new THREE.Vector3() },
      uLiveBgShape: { value: 0 },
      uLiveBgCenter: { value: new THREE.Vector2(0.5, 0.5) },
      uLiveBgScale: { value: new THREE.Vector2(1, 1) },
    },
    vertexShader: SURFACE_VERTEX,
    fragmentShader: BLIT_FRAGMENT,
    depthTest: false,
    depthWrite: false,
  });
}

/** The sampler state every uploaded color LUT needs: linear filtering (ramp
 * lookups interpolate between the 256 stops) and edge clamping (u = 0 and
 * u = 1 must read the end stops, never wrap to the ramp's other end).
 * Mirrors configureVoxelTexture's pattern so scene.ts applies the exact
 * same state to every real LUT it uploads. */
export function configureSurfaceLUTTexture(texture: THREE.DataTexture): void {
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
}

/** Build the surface material with placeholder uniforms (zero maps, unit
 * sphere): complete and compilable before the first system arrives, painting
 * only the backdrop until {@link setSurfaceSystem} runs. The per-map arrays
 * are allocated ONCE at the compile-time cap and mutated in place — Three
 * binds uniform values by object identity, so replacing them would orphan
 * the binding. */
/** The sampler state every uploaded empty-space grid needs: NEAREST both
 * ways (a texel's floor is valid only for its OWN cell — interpolating
 * neighbors' floors is not a bound, see surface-grid.ts), edge clamping
 * (the march never leaves the cube, but a clamped read of a border cell is
 * at worst that cell's own valid floor), single-channel float. */
export function configureSurfaceGridTexture(
  texture: THREE.Data3DTexture,
): void {
  texture.format = THREE.RedFormat;
  texture.type = THREE.FloatType;
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.wrapR = THREE.ClampToEdgeWrapping;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
}

/** A 1x1x1 zero-floor placeholder so the material compiles complete before
 * (and independently of) any real grid upload — a zero floor never skips,
 * so even a stray enabled read would fall through to the analytic DE. */
export function emptySurfaceGridTexture(): THREE.Data3DTexture {
  const texture = new THREE.Data3DTexture(new Float32Array(1), 1, 1, 1);
  configureSurfaceGridTexture(texture);
  return texture;
}

/** The mesh-shape SDF atlas is a node lattice, not an image: each shader
 * lookup performs the same explicit eight-node interpolation as the CPU
 * oracle, so hardware filtering must stay disabled. */
function configureShapeMeshSdfTexture(texture: THREE.Data3DTexture): void {
  texture.format = THREE.RedFormat;
  texture.type = THREE.FloatType;
  texture.internalFormat = "R32F";
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.wrapR = THREE.ClampToEdgeWrapping;
  texture.unpackAlignment = 1;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
}

/** A complete, inert sampler binding for analytic-only programs. A fresh
 * placeholder per material avoids sharing disposal ownership; the expensive
 * active-set textures below are the ones deliberately cached. */
function emptyShapeMeshSdfTexture(): THREE.Data3DTexture {
  const texture = new THREE.Data3DTexture(new Float32Array(1), 1, 1, 1);
  configureShapeMeshSdfTexture(texture);
  return texture;
}

const cachedShapeMeshTextures = new WeakMap<
  MeshSdfAtlas,
  THREE.Data3DTexture
>();

function shapeMeshSdfTexture(
  activeIds: readonly MeshAssetId[],
): THREE.Data3DTexture {
  const atlas = activeMeshSdfAtlas(activeIds);
  const cached = cachedShapeMeshTextures.get(atlas);
  if (cached) return cached;
  const texture = new THREE.Data3DTexture(
    atlas.values,
    atlas.width,
    atlas.height,
    atlas.depth,
  );
  configureShapeMeshSdfTexture(texture);
  cachedShapeMeshTextures.set(atlas, texture);
  return texture;
}

/** Unconditional sampler uniform shared by the 3D/4D material constructors.
 * Three ignores it in analytic programs, while keeping every material
 * complete before any mesh-bearing system is installed. */
export function surfaceShapeMeshSdfUniform(): THREE.IUniform {
  const placeholder = emptyShapeMeshSdfTexture();
  const uniform: THREE.IUniform & { placeholder: THREE.Data3DTexture } = {
    value: placeholder,
    placeholder,
  };
  return uniform;
}

/** Select the cached atlas for exactly the installed specs' active assets,
 * otherwise restore this material's cheap 1^3 placeholder. */
export function setSurfaceShapeMeshSdf(
  material: THREE.ShaderMaterial,
  specs: readonly ShapeSpec[],
): void {
  const uniform = material.uniforms.uShapeMeshSdf as THREE.IUniform & {
    placeholder?: THREE.Data3DTexture;
  };
  // Constructors seed this private companion value. Keep the fallback for
  // foreign/test materials that install only `{ value }` before calling us.
  uniform.placeholder ??= emptyShapeMeshSdfTexture();
  const activeIds = shapeSpecsMeshIds(specs);
  uniform.value =
    activeIds.length > 0 ? shapeMeshSdfTexture(activeIds) : uniform.placeholder;
}

/** The grid uniform trio {@link createSurfaceMaterial} seeds and
 * {@link setSurfaceGrid} / {@link setSurfaceSystem} maintain. */
function surfaceGridUniforms(): Record<string, THREE.IUniform> {
  return {
    uGridTex: { value: emptySurfaceGridTexture() },
    uGridInvSpan: { value: 1 },
    uGridEnabled: { value: 0 },
  };
}

/**
 * Point the march at a freshly uploaded empty-space grid — or back at
 * nothing (`null`, the {@link setSurfaceSystem} reset: a new system's DE
 * invalidates every floor of the old one's grid, so the march must run
 * gridless until the new build lands). `halfExtent` is the grid cube's
 * half side (surface-grid.ts's `SurfaceGridSpec`); the caller owns the
 * texture's lifecycle, this only wires uniforms.
 */
export function setSurfaceGrid(
  material: THREE.ShaderMaterial,
  texture: THREE.Data3DTexture | null,
  halfExtent = 1,
): void {
  const u = material.uniforms;
  if (texture) {
    u.uGridTex.value = texture;
    u.uGridInvSpan.value = 1 / (2 * halfExtent);
    u.uGridEnabled.value = 1;
  } else {
    // Back to a fresh zero placeholder rather than leaving the old texture
    // referenced: the sampler binds whatever the uniform holds even with
    // the enable flag down, and a disposed texture would be silently
    // re-uploaded on the next bind.
    u.uGridTex.value = emptySurfaceGridTexture();
    u.uGridInvSpan.value = 1;
    u.uGridEnabled.value = 0;
  }
}

/**
 * Flip the march's grid reads on or off WITHOUT touching the texture: the
 * balloon's validity gate, `surface-grid.ts`'s
 * {@link balloonClearsGridBox}, is a per-frame answer about a grid the
 * session already built. `R` is the only live term in it, so a radius
 * sweep may cross the threshold in either direction many times over a
 * session — re-uploading (or re-requesting) a grid for that would cost
 * seconds where a uniform write costs nothing, which is why the REQUEST
 * and the ENABLE are two decisions.
 *
 * Enabling here is only meaningful while {@link setSurfaceGrid} has a
 * real texture installed; the caller (scene.ts) owns that invariant, and
 * the placeholder's zero floor never skips anyway.
 */
export function setSurfaceGridEnabled(
  material: THREE.ShaderMaterial,
  enabled: boolean,
): void {
  material.uniforms.uGridEnabled.value = enabled ? 1 : 0;
}

/** The classic+none material's two wire lanes — `(0.4, 32, 0, 0)` /
 * `(0, 1, 0, 0)`, derived through `surfaceMaterialLanes` rather than retyped
 * so the slot default and the packer can never disagree about lane order.
 * The value every `uMapFinishA`/`uMapFinishB` slot holds until
 * {@link setSurfaceMaterials} writes it, and the value unreached slots are
 * reset to. */
const CLASSIC_MATERIAL_LANES = surfaceMaterialLanes(CLASSIC_SURFACE_MATERIAL);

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
      // The optical transport's frozen lane pair per slot — zeros until
      // setSurfaceMaterials writes them (ior 0 = classic slot; the trace
      // routes per hit). Unconditional entry like the finish lanes'.
      uMapOptics: {
        value: Array.from(
          { length: 2 * SURFACE_MAX_MAPS },
          () => new THREE.Vector4(),
        ),
      },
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
      uLightDir: { value: lightDirection(135, 50) },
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
      // Environment light: matches state.ts's DEFAULT_SURFACE_ENV_LIGHT,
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

/** Pack a {@link SurfaceDE} + per-slot shading inputs into the material's
 * uniforms. `colors[j]` is the sRGB 0..1 color for shade slot j: recursive
 * maps first, then one slot per unique condensation emitter. `trapIndices`
 * remains map-keyed because its structural blend follows recursive choices.
 * `trapIndices` is optional for callers that predate the color sources:
 * omitting it zero-fills the live slots — an explicit reset, like the
 * final lens, so a previous system's traps never leak. Slots past the live
 * count keep stale values by design. `de.maps` is BASE maps, while
 * symmetry-expanded emitter inverse records append after them; uMapCount
 * guards recursive loops and uCondCount guards that suffix. Throws when
 * either the total record wire or unique shade wire exceeds 24. */
/** What {@link setSurfaceSystem} selects for a DE on a 3D material, and
 * whether selecting it regenerates the program. */
export interface SurfaceSystemVariant extends SurfaceSystemWants {
  optics: 0 | 1;
  opticsDropped: boolean;
  /** The first reason packing the DE regenerates the program, or null when
   * the pack writes uniforms only. */
  rebuild: string | null;
}

/** The program `material` holds, read back from its defines and stored
 * keys. Read raw where a define may never have been set, so an unset one
 * differs from every system's, as a fresh material must. */
function installedSurfaceSystemProgram(
  material: THREE.ShaderMaterial,
): SurfaceSystemProgram {
  const d = material.defines;
  const keys = material.userData as {
    surfaceCondensationShapeKey?: string | null;
  };
  return {
    wantFolds: d.SURFACE_FOLDS as 0 | 1,
    wantLens: d.SURFACE_FOLD_LENS as 0 | 1,
    wantSchedule: d.SURFACE_SCHEDULE === 1 ? 1 : 0,
    wantCondensation: d.SURFACE_CONDENSATION as 0 | 1,
    wantChaos: d.SURFACE_CHAOS === 1 ? 1 : 0,
    wantHidden: d.SURFACE_HIDDEN === 1 ? 1 : 0,
    wantPost: d.SURFACE_POST === 1 ? 1 : 0,
    hasPosts: surfacePostBlockAttached(material),
    condensationKey: keys.surfaceCondensationShapeKey as string | null,
  };
}

/**
 * The variant {@link setSurfaceSystem} selects for `de`: the compiled
 * descent pair (fold frontier vs affine ladders), whether the fold-lens
 * wrapper wraps it, the schedule/condensation/chaos/post arms, and whether
 * the optics gate survives. A define change forces a program rebuild —
 * rare at system-set time, and only when an arm actually flips.
 * READ-ONLY: the packer takes its rebuild decision from it, and a
 * continuous-motion block's in-place retarget refuses on a non-null
 * `rebuild` before packing anything — one predicate for both, so a
 * retarget can never relink by surprise.
 */
export function surfaceSystemVariant(
  material: THREE.ShaderMaterial,
  de: SurfaceDE,
  tiling: ResolvedTiling | null,
): SurfaceSystemVariant {
  const wants = surfaceSystemWants(de);
  const {
    wantFolds,
    wantLens,
    wantSchedule,
    wantCondensation,
    wantChaos,
    wantHidden,
    wantPost,
    hasPosts,
    condensationShapes,
    condensationKey,
  } = wants;
  const hasFolds = wantFolds === 1;
  const plane = material.defines.SURFACE_GROUND_PLANE === 1 ? 1 : 0;
  // The optics gate is the wire's admission one compile down, and a
  // FOLD-shaped system refuses the transport (the measured per-path cost
  // with no chunk boundary to yield at — the transport doc's fold row;
  // the same refusal the wire's closed-solid-only admission records for
  // the session). The define therefore cannot survive a swap onto a
  // fold-shaped system: cleared before the rebuild, and never
  // re-established (the fold session's wire is null — optics off).
  const optics = hasFolds ? 0 : material.defines.SURFACE_OPTICS === 1 ? 1 : 0;
  const opticsDropped = optics === 0 && material.defines.SURFACE_OPTICS === 1;
  const d = material.defines;
  const program = surfaceSystemProgramMismatch(
    installedSurfaceSystemProgram(material),
    wants,
  );
  const flips: [boolean, string][] = [
    [program !== null, program ?? ""],
    [
      d.SURFACE_ESCAPE !== 0 || d.SURFACE_BULB !== 0,
      "the material is on a forward-orbit arm",
    ],
    [d.SURFACE_GROUND_PLANE !== plane, "the floor define is unresolved"],
    [
      d.SURFACE_SPHERE_INVERSION === 1 ||
        d.SURFACE_MENGER !== 0 ||
        d.SURFACE_SPHAIRA !== 0,
      "the material is on a subject-family arm",
    ],
    [
      surfaceTilingWouldChange(material, tiling),
      "the tiling's kind or clip changes",
    ],
    [opticsDropped, "the optics gate drops for a fold-shaped system"],
  ];
  return {
    wantFolds,
    wantLens,
    wantSchedule,
    wantCondensation,
    wantChaos,
    wantHidden,
    wantPost,
    hasPosts,
    condensationShapes,
    condensationKey,
    optics,
    opticsDropped,
    rebuild: flips.find(([flipped]) => flipped)?.[1] ?? null,
  };
}

/**
 * A continuous-motion block's in-place retarget of a 3D IFS material:
 * exactly {@link setSurfaceSystem} — the same uniforms, the same grid reset
 * — when `de` keeps the installed program, else the reason it would not,
 * with the material untouched. One predicate decides for both
 * ({@link surfaceSystemVariant}), so a retarget writes what an install
 * writes and can never relink by surprise.
 */
export function retargetSurfaceSystem(
  material: THREE.ShaderMaterial,
  de: SurfaceDE,
  colors: Vec3[],
  trapIndices?: number[],
  tiling: ResolvedTiling | null = null,
): string | null {
  const refused = surfaceSystemVariant(material, de, tiling).rebuild;
  if (refused !== null) return refused;
  setSurfaceSystem(material, de, colors, trapIndices, tiling);
  return null;
}

export function setSurfaceSystem(
  material: THREE.ShaderMaterial,
  de: SurfaceDE,
  colors: Vec3[],
  trapIndices?: number[],
  tiling: ResolvedTiling | null = null,
): void {
  const swirlRadius =
    de.foldFinal?.foldKind === SURFACE_LENS_SWIRL
      ? validatedSwirlLensRadius(de.foldFinal.swirlRadius)
      : null;
  const swirlLipschitz =
    swirlRadius === null
      ? null
      : validatedSwirlLensLipschitz(swirlRadius, de.foldFinal!.swirlLipschitz);
  const schedule = de.schedule && de.schedule.depth > 0 ? de.schedule : null;
  const scheduleMaps = schedule?.maps ?? [];
  const emitters = de.condensation?.emitters ?? [];
  const recordCount = de.maps.length + scheduleMaps.length + emitters.length;
  const shadeCount = emitters.reduce(
    (count, emitter) => Math.max(count, emitter.shadeIndex + 1),
    de.maps.length,
  );
  if (recordCount > SURFACE_MAX_RECORDS) {
    throw new RangeError(
      `surface DE has ${de.maps.length} maps + ${scheduleMaps.length} schedule maps + ${emitters.length} condensation records, but the material carries at most ${SURFACE_MAX_RECORDS}`,
    );
  }
  if (shadeCount > SURFACE_MAX_MAPS) {
    throw new RangeError(
      `surface DE needs ${shadeCount} unique shade slots, but the material carries at most ${SURFACE_MAX_MAPS}`,
    );
  }
  if (colors.length < shadeCount) {
    throw new RangeError(
      `surface DE needs ${shadeCount} map/emitter colors, but received ${colors.length}`,
    );
  }
  // Decide the variant BEFORE anything installs: the decision reads the
  // material's tiling key and post attachment, which the installs below
  // overwrite.
  const variant = surfaceSystemVariant(material, de, tiling);
  installSurfaceTiling(material, tiling, false, de.visibleBoundingRadius);
  // A new system invalidates every floor of the old system's grid — march
  // gridless until the fresh build lands. The caller owns the old
  // texture's disposal.
  setSurfaceGrid(material, null);
  const u = material.uniforms;
  const posts = surfacePostBuffers.get(material);
  if (!posts) {
    throw new TypeError(
      "surface material has no post block — build it with createSurfaceMaterial",
    );
  }
  writeSurfaceLensPost(
    posts,
    de.foldFinal?.postInvM ?? null,
    de.foldFinal?.postInvT ?? null,
  );
  const invM = u.uInvM.value as THREE.Matrix3[];
  const invT = u.uInvT.value as THREE.Vector3[];
  const sigmaMin = u.uSigmaMin.value as number[];
  const stateCenters = u.uStateCenter.value as THREE.Vector3[];
  const stateRadii = u.uStateRadius.value as number[];
  const mapColor = u.uMapColor.value as THREE.Vector3[];
  const trapIndex = u.uTrapIndex.value as number[];
  const foldParams = u.uFoldParams.value as THREE.Vector4[];
  const foldRadii = u.uFoldRadii.value as THREE.Vector4[];
  const condShape = u.uCondShape.value as number[];
  const condShade = u.uCondShade.value as number[];
  const condState = u.uCondState.value as number[];
  const chaosMasks = u.uChaosPredecessorMasks.value as THREE.Vector4[];
  setSurfaceRootHidden(material, installSurfaceOpacityStates(material, de));
  const chaos = de.chaos ?? null;
  if (chaos) {
    if (
      chaos.activeStateCount !== shadeCount ||
      chaos.activeStateCount > SURFACE_MAX_MAPS ||
      chaos.predecessorMasks.length < chaos.activeStateCount ||
      chaos.emitterStateIndices.length !== emitters.length ||
      de.maps.some((map, j) => map.stateIndex !== j)
    ) {
      throw new RangeError("surface DE carries an invalid graph-state wire");
    }
  }
  for (let j = 0; j < SURFACE_MAX_MAPS; j++) {
    stateCenters[j].set(...de.boundCenter);
    stateRadii[j] = de.boundingRadius;
  }
  de.maps.forEach((map, j) => {
    if (map.stateBoundCenter !== undefined) {
      stateCenters[j].set(...map.stateBoundCenter);
    }
    if (map.stateBoundRadius !== undefined) {
      stateRadii[j] = map.stateBoundRadius;
    }
    const m = map.invM;
    // SurfaceDEMap.invM is ROW-major; Matrix3.set takes row-major arguments
    // and stores column-major internally — exactly the layout the GLSL
    // `mat3 * vec3` product expects, so this is a straight pass-through.
    invM[j].set(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8]);
    invT[j].set(...map.invT);
    writeSurfacePostSlot(posts, j, map.postInvM, map.postInvT);
    sigmaMin[j] = map.sigmaMin;
    mapColor[j].set(...colors[j]);
    const trap = trapIndices ? trapIndices[j] : 0;
    trapIndex[j] = trap;
    // The fold-variant vec4 carries the trap coordinate in .w so swapping
    // uTrapIndex out keeps the swap uniform-budget neutral.
    foldParams[j].set(map.foldKind, map.foldInvW, map.foldSigma, trap);
    // The map's three AUTHORED lengths plus the post-region sigma; the
    // shader's foldRadiiOf
    // re-derives the branch algebra from them, so this ships
    // resolveFoldRadii's output rather than surfaceFoldRadii's eight
    // combinations.
    foldRadii[j].set(
      map.foldRadii.minR,
      map.foldRadii.fixedR,
      map.foldRadii.wall,
      map.postSigmaMin,
    );
  });
  scheduleMaps.forEach((map, b) => {
    const slot = de.maps.length + b;
    const m = map.invM;
    invM[slot].set(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8]);
    invT[slot].set(...map.invT);
    // B is affine-only by the document rule: its post slot stays identity.
    writeSurfacePostSlot(posts, slot, null, null);
    sigmaMin[slot] = map.sigmaMin;
    trapIndex[slot] = 0;
    // B is a finite affine plot-stage word: it never inherits A's fold,
    // material, color or trap attribution even in a fold-capable program.
    foldParams[slot].set(SURFACE_FOLD_NONE, 1, map.sigmaMin, 0);
    foldRadii[slot].set(0.5, 1, 1, 1);
  });
  const shapeSlots = new Map<string, number>();
  emitters.forEach((emitter, e) => {
    const slot = de.maps.length + scheduleMaps.length + e;
    const m = emitter.invM;
    invM[slot].set(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8]);
    invT[slot].set(...emitter.invT);
    // Emitter steps skip the map's own post-affine (the emitter rule): the
    // slot's un-post stays identity.
    writeSurfacePostSlot(posts, slot, null, null);
    sigmaMin[slot] = emitter.sigmaMin;
    const key = JSON.stringify(emitter.shape);
    let shape = shapeSlots.get(key);
    if (shape === undefined) {
      shape = shapeSlots.size;
      shapeSlots.set(key, shape);
    }
    condShape[e] = shape;
    condShade[e] = emitter.shadeIndex;
    condState[e] = chaos?.emitterStateIndices[e] ?? 0;
    mapColor[emitter.shadeIndex].set(...colors[emitter.shadeIndex]);
    trapIndex[emitter.shadeIndex] = trapIndices?.[emitter.shadeIndex] ?? 0;
  });
  for (let group = 0; group < chaosMasks.length; group++) {
    const at = group * 4;
    chaosMasks[group].set(
      chaos?.predecessorMasks[at] ?? 0,
      chaos?.predecessorMasks[at + 1] ?? 0,
      chaos?.predecessorMasks[at + 2] ?? 0,
      chaos?.predecessorMasks[at + 3] ?? 0,
    );
  }
  // The compiled descent pair and its arms (surfaceSystemVariant's doc).
  const {
    wantFolds,
    wantLens,
    wantSchedule,
    wantCondensation,
    wantChaos,
    wantHidden,
    wantPost,
    condensationShapes,
    condensationKey,
    optics,
    opticsDropped,
  } = variant;
  installSurfacePostBlock(material, variant.hasPosts);
  setSurfaceShapeMeshSdf(material, condensationShapes ?? []);
  // The balloon flag is orthogonal session state owned by
  // setSurfaceBalloon — a system swap preserves whatever it last set.
  const balloon = material.defines.SURFACE_BALLOON === 1 ? 1 : 0;
  // The ground plane is likewise orthogonal session state owned by
  // setSurfaceGroundPlane — a system swap preserves it (every variant
  // carries the plane arm: its programs resolve through stripGlslSource,
  // far under the Mesa cliff).
  const plane = material.defines.SURFACE_GROUND_PLANE === 1 ? 1 : 0;
  // Finish and pattern are orthogonal session state owned together by
  // setSurfaceMaterials — a system swap preserves both, so a rebuild here
  // cannot silently drop either independent gate.
  const finish = material.defines.SURFACE_FINISH === 1 ? 1 : 0;
  const pattern = material.defines.SURFACE_PATTERN === 1 ? 1 : 0;
  if (variant.rebuild !== null) {
    material.defines.SURFACE_FOLDS = wantFolds;
    material.defines.SURFACE_FOLD_LENS = wantLens;
    // A previous escape-time or Mandelbulb session must hand the descent
    // bodies back — its shape trap with them (only the forward arms carry
    // one, so the ESCAPE/BULB flip above always accompanies this).
    material.defines.SURFACE_ESCAPE = 0;
    material.defines.SURFACE_BULB = 0;
    // A previous subject-family session (menger carve, sphairahedron fold)
    // hands its arm back too — these defines must read 0 for every
    // non-subject re-resolve, or a finish/pattern/optics flip here would
    // either drop the subject arm it claims or resolve a clash.
    material.defines.SURFACE_MENGER = 0;
    material.defines.SURFACE_SPHAIRA = 0;
    // A previous sphere-inversion session hands the bodies back too.
    delete material.defines.SURFACE_SPHERE_INVERSION;
    installSphereInversionBlock(material, false);
    if (opticsDropped) delete material.defines.SURFACE_OPTICS;
    if (wantPost) material.defines.SURFACE_POST = 1;
    else delete material.defines.SURFACE_POST;
    material.defines.SURFACE_SHAPE_TRAP = 0;
    delete material.defines.SURFACE_TRAP_GEOMETRY;
    material.defines.SURFACE_CONDENSATION = wantCondensation;
    if (wantChaos) material.defines.SURFACE_CHAOS = 1;
    else delete material.defines.SURFACE_CHAOS;
    if (wantHidden) material.defines.SURFACE_HIDDEN = 1;
    else delete material.defines.SURFACE_HIDDEN;
    if (wantSchedule) material.defines.SURFACE_SCHEDULE = 1;
    else delete material.defines.SURFACE_SCHEDULE;
    (
      material.userData as { surfaceTrapShapeKey?: string | null }
    ).surfaceTrapShapeKey = null;
    (
      material.userData as {
        surfaceCondensationShapeKey?: string | null;
        surfaceCondensationShapes?: ShapeSpec[] | null;
      }
    ).surfaceCondensationShapeKey = condensationKey;
    (
      material.userData as { surfaceCondensationShapes?: ShapeSpec[] | null }
    ).surfaceCondensationShapes = condensationShapes;
    (
      material.userData as { surfaceSolidMeshBand?: number | null }
    ).surfaceSolidMeshBand = condensationMeshDeclaredStrideCap(emitters);
    material.defines.SURFACE_GROUND_PLANE = plane;
    material.fragmentShader = surfaceFragmentFor(
      0,
      wantLens,
      balloon,
      plane,
      0,
      finish,
      pattern,
      SURFACE_FRAGMENT,
      null,
      condensationShapes,
      false,
      0,
      wantSchedule,
      wantChaos,
      tiling,
      wantPost,
      material.defines.SURFACE_LIGHTING === 1 ? 1 : 0,
      0, // sphereInversion — handed back above in this rebuild path
      optics,
      materialOpticsBackend(material),
      false, // slabCapable
      0, // menger
      0, // sphaira
      materialSolidMeshBand(material),
      wantHidden,
    );
    material.needsUpdate = true;
  }
  u.uMapCount.value = de.maps.length;
  u.uScheduleCount.value = scheduleMaps.length;
  u.uScheduleDepth.value = schedule?.depth ?? 0;
  if (schedule) {
    const scheduleBounds = u.uScheduleBounds.value as THREE.Vector4[];
    const scheduleEscape = u.uScheduleEscapeRadius.value as number[];
    for (let depth = 1; depth <= schedule.depth; depth++) {
      const bound = schedule.bounds[depth];
      scheduleBounds[depth - 1].set(...bound.center, bound.radius);
      scheduleEscape[depth - 1] = bound.escapeRadius;
    }
  }
  u.uCondCount.value = emitters.length;
  u.uCondMapCount.value = de.maps.length + scheduleMaps.length;
  u.uShadeCount.value = shadeCount;
  u.uCondMinDepth.value = Math.min(
    SURFACE_CONDENSATION_GLSL_DEPTH_MAX,
    de.condensation?.depthBand.minDepth ?? 0,
  );
  u.uCondMaxDepth.value = Math.min(
    SURFACE_CONDENSATION_GLSL_DEPTH_MAX,
    de.condensation?.depthBand.maxDepth ?? 0,
  );
  // The kaleidoscope the descent sweeps instead of expanding: three
  // scalars where every extra order used to cost `maps.length` slots.
  u.uSymOrder.value = de.symmetry.order;
  u.uSymPlane.value = SYM_PLANE_CODE[de.symmetry.plane];
  (u.uSymStep.value as THREE.Vector2).set(
    de.symmetry.stepCos,
    de.symmetry.stepSin,
  );
  u.uBoundingRadius.value = de.boundingRadius;
  (u.uBoundCenter.value as THREE.Vector3).set(
    de.boundCenter[0],
    de.boundCenter[1],
    de.boundCenter[2],
  );
  u.uEscapeRadius.value = de.escapeRadius;
  u.uMaxDepth.value = condensationTraversalDepth(de, de.maxDepth);
  u.uStepScale.value = de.stepScale;
  u.uVisibleRadius.value = de.visibleBoundingRadius;
  // The final lens must be RESET when absent — the previous system may
  // have had one, and identity / zero / 1 is the shader's "no lens"
  // encoding. With a FOLD lens the identity encoding is deliberate and
  // load-bearing: the descent cores must run their no-lens arithmetic
  // (the oracle keeps final null whenever foldFinal is set), and the
  // wrapper compiled by SURFACE_FOLD_LENS applies the real lens from
  // uLens* instead.
  const finalM = u.uFinalInvM.value as THREE.Matrix3;
  const finalT = u.uFinalInvT.value as THREE.Vector3;
  if (de.final) {
    const f = de.final.invM;
    finalM.set(f[0], f[1], f[2], f[3], f[4], f[5], f[6], f[7], f[8]);
    finalT.set(...de.final.invT);
    u.uFinalSigmaMin.value = de.final.sigmaMin;
  } else {
    finalM.identity();
    finalT.set(0, 0, 0);
    u.uFinalSigmaMin.value = 1;
  }
  const lensM = u.uLensInvM.value as THREE.Matrix3;
  const lensT = u.uLensInvT.value as THREE.Vector3;
  if (de.foldFinal) {
    const lens = de.foldFinal;
    (u.uLensParams.value as THREE.Vector4).set(
      lens.foldKind,
      lens.invW,
      lens.absW,
      lens.sigmaMin,
    );
    const m = lens.invM;
    lensM.set(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8]);
    lensT.set(...lens.invT);
    (u.uLensRadii.value as THREE.Vector4).set(
      swirlRadius ?? lens.foldRadii.minR,
      swirlLipschitz ?? lens.foldRadii.fixedR,
      lens.foldKind === SURFACE_LENS_SWIRL ? 0 : lens.foldRadii.wall,
      lens.postSigmaMin,
    );
  } else {
    (u.uLensParams.value as THREE.Vector4).set(0, 1, 1, 1);
    lensM.identity();
    lensT.set(0, 0, 0);
    // Reset to the CLASSIC set, not to zero: the no-lens encoding has to be
    // a fold this arithmetic could actually run, and 0 would divide by it.
    (u.uLensRadii.value as THREE.Vector4).set(0.5, 1, 1, 1);
  }
}

/**
 * Resolve the SURFACE_ESCAPE / SURFACE_FOLD_LENS preprocessor arms (and,
 * since, the bulb, balloon, ground-plane and finish arms — every key
 * surfaceFragmentResolvedFor passes) JS-SIDE, so the source each variant
 * hands the driver contains ONLY its own bodies. Measured necessity, not tidiness: Mesa's compiler sits on a
 * knife's edge with the fold-frontier variant — the shipped ~68KB source
 * links (in ~25s), but the SAME compiled tokens preceded by the
 * lens/escape variants' preprocessor-dead text pushed the source past 80KB
 * and the compile crashed outright, twice per session (empty info log,
 * lost context — the exact failure signature the fold branch sweep first
 * produced, resurrected by nothing but source growth). SURFACE_FOLDS stays
 * a driver-side define, exactly as shipped and measured. Handles the two
 * names' `#if` / `#else` / `#endif` with proper nesting bookkeeping for
 * every OTHER `#if`-family directive encountered inside their arms (those
 * lines pass through untouched for the driver).
 */
function resolveVariantArms(
  source: string,
  values: Record<string, number>,
): string {
  const out: string[] = [];
  // Each frame: whether this level is one of OURS, and whether lines at
  // this level are emitted (parent activity folded in).
  const stack: { mine: boolean; active: boolean }[] = [];
  const emitting = () => stack.every((f) => f.active);
  for (const line of source.split("\n")) {
    const directive = /^\s*#(if|ifdef|ifndef|else|elif|endif)\b(.*)$/.exec(
      line,
    );
    if (directive) {
      const [, kind, rest] = directive;
      if (kind === "if") {
        const name = rest.trim();
        if (name in values) {
          stack.push({ mine: true, active: emitting() && values[name] !== 0 });
          continue; // our directive lines never reach the driver
        }
        stack.push({ mine: false, active: emitting() });
        if (emitting()) out.push(line);
        continue;
      }
      if (kind === "ifdef" || kind === "ifndef") {
        stack.push({ mine: false, active: emitting() });
        if (emitting()) out.push(line);
        continue;
      }
      const top = stack[stack.length - 1];
      if (top?.mine) {
        if (kind === "else") {
          const parent = stack.slice(0, -1).every((f) => f.active);
          top.active = parent && !top.active;
        } else if (kind === "endif") {
          stack.pop();
        }
        // elif never appears in our arms.
        continue;
      }
      if (kind === "endif") stack.pop();
      if (emitting() || kind === "endif") {
        // Non-our directives pass through whenever their region emits;
        // the emitting() check above already reflects the post-pop state
        // for endif.
        if (stack.every((f) => f.active)) out.push(line);
      }
      continue;
    }
    if (emitting()) out.push(line);
  }
  return out.join("\n");
}

/**
 * Resolved-source size past which {@link surfaceFragmentFor} strips
 * comments and indentation before handing the driver a program.
 *
 * TWO SIZES, AND EVERY FIGURE IN THIS FILE MUST SAY WHICH IT IS. The
 * RESOLVED source — {@link surfaceFragmentResolvedFor} — is what this
 * threshold is compared against. The EMITTED source —
 * {@link surfaceFragmentFor} — is what the driver walks, and the ONLY
 * size the Mesa cliff applies to. For the descent variants they differ by
 * about 3x, so quoting one against the other's threshold is how a reader
 * concludes there is 1KB of room where there are 50. That mistake was
 * shipped in this file's own comments for weeks: the fold-lens variant
 * was described as "~79KB" against an "~80KB" cliff when it resolves at
 * 86223 B and reaches the driver at 28958 B.
 *
 * The three measurements this file has paid for, all on Mesa/Iris and all
 * of EMITTED source: ~68KB linked (in ~25s), ~80KB was called the cliff,
 * and 82.2KB crashed the compiler outright — empty info log, lost
 * context. All three predate the strip, so for them the two sizes WERE
 * the same number, which is how the distinction got lost. Stripping emits
 * the identical token stream, so the choice is only ever about how many
 * bytes the compiler has to walk.
 *
 * 64KB sits below the first of those, which is what makes the cliff
 * structurally unreachable rather than merely distant: a resolved source
 * under the threshold is emitted whole and so is under 64KB by
 * definition, and one over it is stripped to roughly a third, so reaching
 * 82.2KB emitted would take ~190KB resolved — where the whole UNRESOLVED
 * template, every arm live at once, is 142130 B. The largest emitted
 * source of any variant today is escape+balloon's 64681 B — a
 * measurement-only pairing, since balloon is IFS-only and escape is
 * forward — and it is unstripped precisely because it is under the
 * threshold. With the FINISH arm on that same pairing is the one whose
 * strip status flips (66714 B resolved, emitted stripped at 13180 B),
 * which is the benign event the threshold exists to make benign.
 *
 * So the threshold decides READABILITY, not safety. Every DESCENT variant
 * resolves past it and strips; the two forward-orbit arms stay under it
 * and keep their comments — escape 55845 B (9691 B of headroom), bulb
 * 39357 B (26179 B); with the finish arm on, escape 57878 B (7658 B) and
 * bulb 41390 B (24146 B) — which is where a reader most often wants to
 * see the shipped source. A test gates those two, finish on and off — not
 * the figures, which any edit moves, but the property they buy: "keeps
 * the two shipped forward arms under the strip threshold". It has to read
 * the RESOLVED length to do it, because crossing the threshold turns
 * stripping ON and drops the emitted length to a third, so an
 * emitted-length assertion passes MORE comfortably at exactly the moment
 * the property breaks. Every other
 * current size lives in `docs/surface-glsl-tracers.md`, measured per
 * change — the split that kept the 4D tracer's table right while this
 * file's prose rotted.
 */
export const SURFACE_GLSL_STRIP_BYTES = 64 * 1024;

/** Compose a paired march sample through the same tiling intersections as
 * the scalar estimator. Below-cutoff samples carry acceptance in both
 * lanes, so a rejecting clip floor also supplies a conservative stride. */
function tilingMarchSource(
  fourD: boolean,
  hasClip: boolean,
  lattice: boolean,
): string {
  const point = fourD ? "vec4" : "vec3";
  const clip = `tilingClipSdf(q${fourD ? ".xyz" : ""})`;
  const floor = lattice
    ? hasClip
      ? `max(length(q) - uVisibleRadius, ${clip})`
      : "length(q) - uVisibleRadius"
    : clip;
  return `
${fourD ? "" : "#if SURFACE_FOLD_LENS"}
vec2 surfaceDEMarch(vec3 p, float cutoff) {
  ${point} q;
  if (!surfaceTilingFold(p, q)) return vec2(0.0);
${fourD ? "  surfaceTilingQuery4 = q;\n" : ""}  vec2 inner = surfaceDEMarchTilingCore(${fourD ? "p" : "q"}, cutoff);
  ${hasClip || lattice ? `return max(inner, vec2(${floor}));` : "return inner;"}
}
${fourD ? "" : "#endif"}
`;
}

/**
 * Compile-gate the finite tiling wrapper around one tracer source. This is
 * deliberately a SOURCE transform rather than another conditional threaded
 * through the estimators: with `tiling === null` the function is never
 * called, so the pre-feature source is returned byte for byte; with tiling
 * present, the existing public `surfaceDE` entries in the estimator prefix
 * are token-renamed to `surfaceDETilingCore`, then one outer wrapper owns the
 * public overloads. The split point is the ground-plane arm: floor probes are
 * consumers of the public tiled estimator and therefore remain outside the
 * renamed prefix.
 *
 * 4D's public tracer takes a sliced `vec3` but its tiling fold is genuinely
 * four-dimensional. The compiled-only adapter replaces the two estimator
 * prologues' view lift with `surfaceTilingQuery4`, which the outer wrapper
 * fills from `tilingFold(uInvRotor * vec4(p, uW0))` before calling the
 * otherwise untouched bodies. Slabs are refused by the GUARD form below
 * (`|| uSliceHalfW > 0.0` returns the conservative 0) unless
 * {@link withTilingGlsl} receives `slabCapable` — the finite arm's composed
 * wall split (tiling.ts's `tilingSlabPieces`): the baked walls and cut
 * enumerator divide the lifted segment at every wall crossing, each folded
 * straight piece rides the same query globals into the untouched body, and
 * the answer mins the per-piece `max(core, clipSdf(mid) - halfLen)` — DE
 * and clip combined AT ONE SEGMENT PARAMETER. The gate is the resolver's
 * (`slabCapable`): the 4D arm's estimator is the segment-exact affine
 * descent, but the swirl lens (whose wrapper owns the lift and hard-disables
 * the segment flag) and the condensation shapes keep the guard form — their
 * slab refusals stand, and a stale live `uSliceHalfW` still returns 0.
 */
function withTilingGlsl(
  source: string,
  tiling: ResolvedTiling,
  fourD: boolean,
  trap: ShapeSpec | null,
  hasMarchPair: boolean,
  balloon = false,
  slabCapable = false,
): string {
  if (isResolvedLatticeTiling(tiling)) {
    return withLatticeTilingGlsl(source, tiling, fourD, trap, hasMarchPair);
  }
  const expectedDim = fourD ? 4 : 3;
  const canonicalInfo = TILING_GROUP_INFO[tiling.group];
  if (!canonicalInfo || tiling.info !== canonicalInfo) {
    throw new RangeError(
      "Space tiling must use resolveTiling's canonical frozen group info",
    );
  }
  if (tiling.info.dim !== expectedDim) {
    throw new RangeError(
      `${tiling.group} is ${tiling.info.dim}D and cannot compile into the ${expectedDim}D Surface tracer`,
    );
  }
  if (tiling.clip && shapeMeshIds(tiling.clip).length > 0) {
    throw new RangeError(
      "Space tiling clips support analytic ShapeSpec parts only; mesh clips are refused",
    );
  }
  // The finite estimator must be complete before Balloon inverts a query.
  // Keep the historical ground-plane split for every non-balloon source.
  const marker = (
    balloon
      ? /\n#if SURFACE_BALLOON\n#undef surfaceDE/
      : /\n#if SURFACE_GROUND_PLANE\n {2}\/\*\* Ground plane/
  ).exec(source);
  if (!marker || marker.index === undefined) {
    throw new Error("surface-material: tiling wrapper split point is missing");
  }
  const split = marker.index + 1;
  let core = source
    .slice(0, split)
    .replace(/\bsurfaceDE\b/g, "surfaceDETilingCore")
    .replace(/\bsurfaceDEMarch\b/g, "surfaceDEMarchTilingCore");
  if (balloon) {
    // The existing balloon macros rename the public descent. Tiling now
    // owns that public boundary, so leave the renamed core/lens names local
    // and give the tiled overloads the Fractal names explicitly below.
    core = core
      .replaceAll("#define surfaceDETilingCore surfaceDEFractal", "")
      .replaceAll("#define surfaceDEMarchTilingCore surfaceDEMarchFractal", "");
  }
  if (fourD) {
    const composed = slabCapable;
    let replaced = 0;
    core = core.replace(/vec4 q = uInvRotor \* vec4\(p, uW0\);/g, () => {
      replaced++;
      return "vec4 q = surfaceTilingQuery4;";
    });
    // The composed arm hands each folded piece's extent through a second
    // global beside the query, replacing the bodies' own `uInvRotor[3] *
    // uSliceHalfW` derivation. Point-only lifts (the balloon hit-info's
    // own) keep their q lines and have no ext line to replace — the
    // invariant is that NO descent body still derives an extent of its
    // own, which the post-check asserts.
    if (composed) {
      core = core.replace(
        /vec4 ext = segment \? uInvRotor\[3\] \* uSliceHalfW : vec4\(0\.0\);/g,
        "vec4 ext = surfaceTilingQuery4Ext;",
      );
      if (core.includes("uInvRotor[3] * uSliceHalfW")) {
        throw new Error(
          "surface-material: a 4D body still derives its own slab extent " +
            "under the composed tiling arm",
        );
      }
    }
    // +1 per prologue the early optics splice contributes to THIS core
    // half: the closed-solid transport field's own lift rides the same
    // `vec4 q = uInvRotor * vec4(p, uW0)` line. It sits before the
    // ground-plane split for non-balloon sources and after the balloon
    // arm's split otherwise, so the count reads the core half itself;
    // the backend refuses tiling, so the field's branch never reaches
    // the driver either way — the rewrite just keeps its count honest.
    const expectedPrologues =
      (hasMarchPair ? 3 : 2) +
      (core.includes("float transportSolidField(vec3 p) {") ? 1 : 0);
    if (replaced !== expectedPrologues) {
      throw new Error(
        `surface-material: expected ${expectedPrologues} 4D tiling query prologues, found ${replaced}`,
      );
    }
    // A fragment shader has no implicit float precision. Keep Three's
    // leading precision declaration first, then make the adapter query a
    // global before either renamed estimator body references it.
    const precision = "precision highp float;";
    const precisionAt = core.indexOf(precision);
    if (precisionAt < 0) {
      throw new Error(
        "surface-material: 4D tiling query precision anchor is missing",
      );
    }
    const declarationAt = precisionAt + precision.length;
    core = `${core.slice(0, declarationAt)}\nvec4 surfaceTilingQuery4;${core.slice(declarationAt)}`;
    if (composed) {
      const queryAt = core.indexOf("vec4 surfaceTilingQuery4;");
      core = `${core.slice(0, queryAt)}vec4 surfaceTilingQuery4Ext;\n${core.slice(queryAt)}`;
    }
  }
  let rest = source.slice(split);
  const replaceRequired = (from: string, to: string): void => {
    if (!rest.includes(from)) {
      throw new Error(
        `surface-material: tiling attribution site is missing (${from})`,
      );
    }
    rest = rest.replace(from, to);
  };
  // Hit ATTRIBUTION follows the folded source copy: replicated images keep
  // the chamber content's height/radius and object-attached pattern. World
  // position deliberately remains raw for normals, light, room/floor
  // reflection and fog — those describe where the visible copy actually is,
  // not which source copy supplied its authored material.
  if (fourD) {
    replaceRequired(
      "u = clamp(pos.y / uVisibleRadius * 0.5 + 0.5, 0.0, 1.0);",
      "u = clamp((transpose(uInvRotor) * surfaceTilingHitPoint).y / uVisibleRadius * 0.5 + 0.5, 0.0, 1.0);",
    );
    replaceRequired(
      "vec4 q4 = uInvRotor * vec4(pos, uW0 + sStar * uSliceHalfW);",
      "vec4 q4 = surfaceTilingHitPoint;",
    );
    replaceRequired(
      "vec4 patternLifted = uInvRotor * patternSource4;",
      "vec4 patternLifted = surfaceTilingHitPoint;",
    );
  } else {
    replaceRequired(
      "u = clamp(pos.y / uVisibleRadius * 0.5 + 0.5, 0.0, 1.0);",
      "u = clamp(surfaceTilingHitPoint.y / uVisibleRadius * 0.5 + 0.5, 0.0, 1.0);",
    );
    replaceRequired(
      "u = clamp(length(pos) / uVisibleRadius, 0.0, 1.0);",
      "u = clamp(length(surfaceTilingHitPoint) / uVisibleRadius, 0.0, 1.0);",
    );
    replaceRequired(
      "patternSource = pos;",
      "patternSource = surfaceTilingHitPoint;",
    );
  }
  if (balloon) {
    // The winning hit-info query has already set the canonical copy point.
    // Keep cpos itself visible-3D for the independent balloon palette, while
    // inherited height/radius/pattern repeat the tiled source's material.
    replaceRequired(
      "u = clamp(cpos.y / uVisibleRadius * 0.5 + 0.5, 0.0, 1.0);",
      fourD
        ? "u = clamp((transpose(uInvRotor) * surfaceTilingHitPoint).y / uVisibleRadius * 0.5 + 0.5, 0.0, 1.0);"
        : "u = clamp(surfaceTilingHitPoint.y / uVisibleRadius * 0.5 + 0.5, 0.0, 1.0);",
    );
    if (fourD) {
      replaceRequired(
        "vec4 q4 = uInvRotor * vec4(cpos, uW0 + sStar * uSliceHalfW);",
        "vec4 q4 = surfaceTilingHitPoint;",
      );
    } else {
      replaceRequired(
        "u = clamp(length(cpos) / uVisibleRadius, 0.0, 1.0);",
        "u = clamp(length(surfaceTilingHitPoint) / uVisibleRadius, 0.0, 1.0);",
      );
      replaceRequired(
        "patternSource = cpos;",
        "patternSource = surfaceTilingHitPoint;",
      );
    }
  }
  const point = fourD ? "vec4" : "vec3";
  const rawQuery = fourD ? "uInvRotor * vec4(p, uW0)" : "p";
  const clipSource = tiling.clip
    ? `${shapeSdfSource(tiling.clip, "glsl", "tilingClipSdf")}\n`
    : "";
  const clipTerm = tiling.clip
    ? `return max(inner, tilingClipSdf(q${fourD ? ".xyz" : ""}));`
    : "return inner;";
  const composed = fourD && slabCapable;
  const guard = composed
    ? `uTilingGroup != ${tilingGroupCode(tiling.group)}`
    : fourD
      ? `uTilingGroup != ${tilingGroupCode(tiling.group)} || uSliceHalfW > 0.0`
      : `uTilingGroup != ${tilingGroupCode(tiling.group)}`;
  const failHit = fourD
    ? "firstChoice = 0; trap = 0.0; rings = 0.0; sheets = 0.0; sStar = 0.0;"
    : trap
      ? "firstChoice = 0; trap = 0.0; rings = 0.0; sheets = 0.0; shapeTrap = 0.0;"
      : "firstChoice = 0; trap = 0.0; rings = 0.0; sheets = 0.0;";
  const hitSignature = fourD
    ? `
float surfaceDE(
  vec3 p,
  out int firstChoice,
  out float trap,
  out float rings,
  out float sheets,
  out float sStar
)`
    : trap
      ? `
float surfaceDE(
  vec3 p,
  out int firstChoice,
  out float trap,
  out float rings,
  out float sheets,
  out float shapeTrap
)`
      : `
float surfaceDE(
  vec3 p,
  out int firstChoice,
  out float trap,
  out float rings,
  out float sheets
)`;
  const hitArgs = fourD
    ? "firstChoice, trap, rings, sheets, sStar"
    : trap
      ? "firstChoice, trap, rings, sheets, shapeTrap"
      : "firstChoice, trap, rings, sheets";
  // The composed arm's per-piece clip term: the raw signed SDF at the
  // folded piece midpoint minus the piece half-length — the triangle
  // inequality on the true distance field, DE and clip combined AT ONE
  // SEGMENT PARAMETER.
  const slabClipPieceTerm = tiling.clip
    ? "max(inner, tilingClipSdf(surfaceTilingQuery4.xyz) - halfLen)"
    : "inner";
  const wrapper = composed
    ? `
// Finite reflection tiling through a SLAB query: the split vocabulary
// (tiling.ts's tilingSlabPieces — the baked walls and cut enumerator
// below) divides the lifted segment at every wall crossing — at most
// maxWordLength + 1 pieces, on each of which the fold is ONE isometry, so
// the piece's folded image is straight — and the untouched core answers
// each folded piece through the query globals. The answer is
// min_j max(coreDE(F_j), clipSdf(F_j mid) - halfLen_j): DE and clip
// combined PER PIECE so the intersection stays at one segment parameter.
// The cutoff threads like the WGSL cover's: a piece asked at
// cutoff + halfLen that clears it proves the piece clears cutoff. Zero
// thickness takes the point path, value for value.
uniform int uTilingGroup;
${tilingFoldSource(tiling.info, "glsl")}
${tilingSlabSource(tiling.info, "glsl", { walls: "tilingWalls", cuts: "tilingSlabCuts" })}
bool surfaceTilingFold4(vec4 raw, out vec4 q) {
  TilingFoldResult folded = tilingFold(raw);
  q = folded.point;
  return folded.ok;
}
${point} surfaceTilingHitPoint;
float surfaceDE(vec3 p, float cutoff) {
  if (${guard}) return 0.0;
  vec4 q0 = uInvRotor * vec4(p, uW0);
  if (uSliceHalfW <= 0.0) {
    vec4 q;
    if (!surfaceTilingFold4(q0, q)) return 0.0;
    surfaceTilingQuery4 = q;
    surfaceTilingQuery4Ext = vec4(0.0);
    float inner = surfaceDETilingCore(p, cutoff);
    ${clipTerm}
  }
  vec4 e = uInvRotor[3] * uSliceHalfW;
  float cuts[${tilingReflectionWalls(tiling.info).length + 2}];
  int cutCount = tilingSlabCuts(q0, e, cuts);
  float bound = 1e30;
  for (int k = 0; k + 1 < cutCount; k++) {
    float s0 = cuts[k];
    float s1 = cuts[k + 1];
    if (s1 <= s0) continue;
    TilingFoldResult fa = tilingFold(q0 + s0 * e);
    TilingFoldResult fb = tilingFold(q0 + s1 * e);
    if (!fa.ok || !fb.ok) return 0.0;
    surfaceTilingQuery4Ext = 0.5 * (fb.point - fa.point);
    surfaceTilingQuery4 = 0.5 * (fa.point + fb.point);
    float halfLen = length(surfaceTilingQuery4Ext);
    float inner = surfaceDETilingCore(p, cutoff > 0.0 ? cutoff + halfLen : 0.0);
    float pieceBound = ${slabClipPieceTerm};
    bound = min(bound, pieceBound);
  }
  return max(bound, 0.0);
}
float surfaceDE(vec3 p) {
  return surfaceDE(p, 0.0);
}
${hitSignature} {
  vec4 rawTilingPoint = uInvRotor * vec4(p, uW0);
  surfaceTilingHitPoint = rawTilingPoint;
  if (${guard}) {
    ${failHit}
    return 0.0;
  }
  if (uSliceHalfW <= 0.0) {
    vec4 q;
    if (!surfaceTilingFold4(rawTilingPoint, q)) {
      surfaceTilingHitPoint = rawTilingPoint;
      ${failHit}
      return 0.0;
    }
    surfaceTilingHitPoint = q;
    surfaceTilingQuery4 = q;
    surfaceTilingQuery4Ext = vec4(0.0);
    float inner = surfaceDETilingCore(p, ${hitArgs});
    ${clipTerm}
  }
  vec4 e = uInvRotor[3] * uSliceHalfW;
  float cuts[${tilingReflectionWalls(tiling.info).length + 2}];
  int cutCount = tilingSlabCuts(rawTilingPoint, e, cuts);
  float bestD = 1e30;
  float bestStart = -1.0;
  float bestEnd = 1.0;
  vec4 bestMid = vec4(0.0);
  vec4 bestExt = vec4(0.0);
  for (int k = 0; k + 1 < cutCount; k++) {
    float s0 = cuts[k];
    float s1 = cuts[k + 1];
    if (s1 <= s0) continue;
    TilingFoldResult fa = tilingFold(rawTilingPoint + s0 * e);
    TilingFoldResult fb = tilingFold(rawTilingPoint + s1 * e);
    if (!fa.ok || !fb.ok) {
      surfaceTilingHitPoint = rawTilingPoint;
      ${failHit}
      return 0.0;
    }
    surfaceTilingQuery4Ext = 0.5 * (fb.point - fa.point);
    surfaceTilingQuery4 = 0.5 * (fa.point + fb.point);
    float halfLen = length(surfaceTilingQuery4Ext);
    float pieceBound = surfaceDETilingCore(p);${tiling.clip ? `\n    pieceBound = max(pieceBound, tilingClipSdf(surfaceTilingQuery4.xyz) - halfLen);` : ""}
    if (pieceBound < bestD) {
      bestD = pieceBound;
      bestStart = s0;
      bestEnd = s1;
      bestMid = surfaceTilingQuery4;
      bestExt = surfaceTilingQuery4Ext;
    }
  }
  surfaceTilingQuery4 = bestMid;
  surfaceTilingQuery4Ext = bestExt;
  float inner = surfaceDETilingCore(p, ${hitArgs});
  float sLocal = sStar;
  surfaceTilingHitPoint = bestMid + sLocal * bestExt;
  sStar = bestStart + (sLocal + 1.0) * 0.5 * (bestEnd - bestStart);
  ${
    tiling.clip
      ? "return max(inner, tilingClipSdf(surfaceTilingHitPoint.xyz));"
      : "return inner;"
  }
}
`
    : `
// Finite reflection tiling: fold once, evaluate the untouched core, then
// intersect with the optional authored clip through max(core, signed SDF).
uniform int uTilingGroup;
${tilingFoldSource(tiling.info, "glsl")}
${clipSource}bool surfaceTilingFold(vec3 p, out ${point} q) {
  if (${guard}) return false;
  TilingFoldResult folded = tilingFold(${rawQuery});
  q = folded.point;
  return folded.ok;
}
${point} surfaceTilingHitPoint;
float surfaceDE(vec3 p, float cutoff) {
  ${point} q;
  if (!surfaceTilingFold(p, q)) return 0.0;
${fourD ? "  surfaceTilingQuery4 = q;\n" : ""}  float inner = surfaceDETilingCore(${fourD ? "p" : "q"}, cutoff);
  ${clipTerm}
}
float surfaceDE(vec3 p) {
  ${point} q;
  if (!surfaceTilingFold(p, q)) return 0.0;
${fourD ? "  surfaceTilingQuery4 = q;\n" : ""}  float inner = surfaceDETilingCore(${fourD ? "p" : "q"});
  ${clipTerm}
}
${hitSignature} {
  ${point} q;
  if (!surfaceTilingFold(p, q)) {
    surfaceTilingHitPoint = ${rawQuery};
    ${failHit}
    return 0.0;
  }
  surfaceTilingHitPoint = q;
${fourD ? "  surfaceTilingQuery4 = q;\n" : ""}  float inner = surfaceDETilingCore(${fourD ? "p" : "q"}, ${hitArgs});
  ${clipTerm}
}
`;
  const marchWrapper = hasMarchPair
    ? tilingMarchSource(fourD, tiling.clip !== undefined, false)
    : "";
  const tiled = `${wrapper}${marchWrapper}`;
  const publicTiled = balloon
    ? tiled
        .replace(/\bsurfaceDE\b/g, "surfaceDEFractal")
        .replace(/\bsurfaceDEMarch\b/g, "surfaceDEMarchFractal")
    : tiled;
  return `${core}${publicTiled}${rest}`;
}

/** Compile the mirrored affine-A1 lattice as a distinct source arm. The
 * finite wrapper above is deliberately left untouched: an existing finite
 * document must continue to produce the exact shader bytes it produced before
 * lattice support existed. `uTilingH` is the only lattice-specific live wire;
 * the estimator's already-live `uVisibleRadius` is the certified full-radius
 * authority used by the mandatory origin-ball intersection. */
function withLatticeTilingGlsl(
  source: string,
  tiling: ResolvedLatticeTiling,
  fourD: boolean,
  trap: ShapeSpec | null,
  hasMarchPair: boolean,
): string {
  if (!isCanonicalResolvedLatticeTiling(tiling)) {
    throw new RangeError(
      "Surface lattice tiling must use resolveTiling's canonical resolved geometry",
    );
  }
  if (tiling.clip && shapeMeshIds(tiling.clip).length > 0) {
    throw new RangeError(
      "Space tiling clips support analytic ShapeSpec parts only; mesh clips are refused",
    );
  }
  const fadeStartMult =
    tiling.presentation.fadeStartRadius / tiling.presentation.contentRadius;
  const fadeStartMultText = Number.isInteger(fadeStartMult)
    ? `${fadeStartMult}.0`
    : String(fadeStartMult);
  const marker = /\n#if SURFACE_GROUND_PLANE\n {2}\/\*\* Ground plane/.exec(
    source,
  );
  if (!marker || marker.index === undefined) {
    throw new Error("surface-material: tiling wrapper split point is missing");
  }
  const split = marker.index + 1;
  let core = source
    .slice(0, split)
    .replace(/\bsurfaceDE\b/g, "surfaceDETilingCore")
    .replace(/\bsurfaceDEMarch\b/g, "surfaceDEMarchTilingCore");
  if (fourD) {
    let replaced = 0;
    core = core.replace(/vec4 q = uInvRotor \* vec4\(p, uW0\);/g, () => {
      replaced++;
      return "vec4 q = surfaceTilingQuery4;";
    });
    // +1 per prologue the early optics splice contributes to THIS core
    // half: the closed-solid transport field's own lift rides the same
    // `vec4 q = uInvRotor * vec4(p, uW0)` line. It sits before the
    // ground-plane split for non-balloon sources and after the balloon
    // arm's split otherwise, so the count reads the core half itself;
    // the backend refuses tiling, so the field's branch never reaches
    // the driver either way — the rewrite just keeps its count honest.
    const expectedPrologues =
      (hasMarchPair ? 3 : 2) +
      (core.includes("float transportSolidField(vec3 p) {") ? 1 : 0);
    if (replaced !== expectedPrologues) {
      throw new Error(
        `surface-material: expected ${expectedPrologues} 4D tiling query prologues, found ${replaced}`,
      );
    }
    const precision = "precision highp float;";
    const precisionAt = core.indexOf(precision);
    if (precisionAt < 0) {
      throw new Error(
        "surface-material: 4D tiling query precision anchor is missing",
      );
    }
    const declarationAt = precisionAt + precision.length;
    core = `${core.slice(0, declarationAt)}\nvec4 surfaceTilingQuery4;${core.slice(declarationAt)}`;
  }
  let rest = source.slice(split);
  const replaceRequired = (from: string, to: string): void => {
    if (!rest.includes(from)) {
      throw new Error(
        `surface-material: tiling attribution site is missing (${from})`,
      );
    }
    rest = rest.replace(from, to);
  };
  if (fourD) {
    replaceRequired(
      "u = clamp(pos.y / uVisibleRadius * 0.5 + 0.5, 0.0, 1.0);",
      "u = clamp((transpose(uInvRotor) * surfaceTilingHitPoint).y / uVisibleRadius * 0.5 + 0.5, 0.0, 1.0);",
    );
    replaceRequired(
      "vec4 q4 = uInvRotor * vec4(pos, uW0 + sStar * uSliceHalfW);",
      "vec4 q4 = surfaceTilingHitPoint;",
    );
    replaceRequired(
      "vec4 patternLifted = uInvRotor * patternSource4;",
      "vec4 patternLifted = surfaceTilingHitPoint;",
    );
  } else {
    replaceRequired(
      "u = clamp(pos.y / uVisibleRadius * 0.5 + 0.5, 0.0, 1.0);",
      "u = clamp(surfaceTilingHitPoint.y / uVisibleRadius * 0.5 + 0.5, 0.0, 1.0);",
    );
    replaceRequired(
      "u = clamp(length(pos) / uVisibleRadius, 0.0, 1.0);",
      "u = clamp(length(surfaceTilingHitPoint) / uVisibleRadius, 0.0, 1.0);",
    );
    replaceRequired(
      "patternSource = pos;",
      "patternSource = surfaceTilingHitPoint;",
    );
  }
  const point = fourD ? "vec4" : "vec3";
  const rawQuery = fourD ? "uInvRotor * vec4(p, uW0)" : "p";
  const clipSource = tiling.clip
    ? `${shapeSdfSource(tiling.clip, "glsl", "tilingClipSdf")}\n`
    : "";
  const clipTerm = tiling.clip
    ? `return max(bounded, tilingClipSdf(q${fourD ? ".xyz" : ""}));`
    : "return bounded;";
  const guard = fourD
    ? `uTilingGroup != ${LATTICE_TILING_CODE} || uSliceHalfW > 0.0`
    : `uTilingGroup != ${LATTICE_TILING_CODE}`;
  const failHit = fourD
    ? "firstChoice = 0; trap = 0.0; rings = 0.0; sheets = 0.0; sStar = 0.0;"
    : trap
      ? "firstChoice = 0; trap = 0.0; rings = 0.0; sheets = 0.0; shapeTrap = 0.0;"
      : "firstChoice = 0; trap = 0.0; rings = 0.0; sheets = 0.0;";
  const hitSignature = fourD
    ? `
float surfaceDE(
  vec3 p,
  out int firstChoice,
  out float trap,
  out float rings,
  out float sheets,
  out float sStar
)`
    : trap
      ? `
float surfaceDE(
  vec3 p,
  out int firstChoice,
  out float trap,
  out float rings,
  out float sheets,
  out float shapeTrap
)`
      : `
float surfaceDE(
  vec3 p,
  out int firstChoice,
  out float trap,
  out float rings,
  out float sheets
)`;
  const hitArgs = fourD
    ? "firstChoice, trap, rings, sheets, sStar"
    : trap
      ? "firstChoice, trap, rings, sheets, shapeTrap"
      : "firstChoice, trap, rings, sheets";
  const foldSource = latticeFoldSource("glsl", fourD ? 4 : 3, "tilingFold");
  // The carrier: the finite presentation of an unbounded set — one
  // world-3D observation sphere intersected with the unrepeated-attractor-y
  // slab, the CPU authority's own emitted text (lattice-march.ts). The
  // interval bounds every primary/shadow march; the contains predicate
  // makes out-of-carrier probe taps open space, so the artificial window
  // never becomes geometry, casts a shadow or contributes AO. The
  // presentation radius is the frozen window multiplier times the
  // certified content radius R (uVisibleRadius is R on every GLSL arm).
  const carrierSource = latticePresentationCarrierSource(fourD ? 4 : 3, "glsl");
  const carrierContains = fourD
    ? `latticePresentationContains(p, uW0, vec4(uInvRotor[0][1], uInvRotor[1][1], uInvRotor[2][1], uInvRotor[3][1]), uVisibleRadius, uTilingPresentationR)`
    : `latticePresentationContains(p, uVisibleRadius, uTilingPresentationR)`;
  const wrapper = `
// Mirrored affine-A1 lattice: fold once, evaluate the untouched core once,
// then intersect with the certified origin ball and optional authored clip.
uniform int uTilingGroup;
uniform float uTilingH;
uniform float uTilingPresentationR;
${carrierSource}
${foldSource}
${clipSource}bool surfaceTilingFold(vec3 p, out ${point} q) {
  if (${guard}) return false;
  q = tilingFold(${rawQuery}, uTilingH);
  return true;
}
${point} surfaceTilingHitPoint;
float surfaceDE(vec3 p, float cutoff) {
  ${point} q;
  if (!surfaceTilingFold(p, q)) return 0.0;
${fourD ? "  surfaceTilingQuery4 = q;\n" : ""}  float inner = surfaceDETilingCore(${fourD ? "p" : "q"}, cutoff);
  float bounded = max(inner, length(q) - uVisibleRadius);
  ${clipTerm}
}
float surfaceDE(vec3 p) {
  // Probe taps outside the finite presentation carrier are OPEN SPACE:
  // the window boundary must never read as geometry, cast a shadow or
  // contribute AO (lattice-march.ts's contract). The march's cutoff
  // overload needs no guard — it only ever samples inside the interval.
  if (!${carrierContains}) {
    return 2.0 * uTilingPresentationR;
  }
  ${point} q;
  if (!surfaceTilingFold(p, q)) return 0.0;
${fourD ? "  surfaceTilingQuery4 = q;\n" : ""}  float inner = surfaceDETilingCore(${fourD ? "p" : "q"});
  float bounded = max(inner, length(q) - uVisibleRadius);
  ${clipTerm}
}
${hitSignature} {
  ${point} q;
  if (!surfaceTilingFold(p, q)) {
    surfaceTilingHitPoint = ${rawQuery};
    ${failHit}
    return 0.0;
  }
  surfaceTilingHitPoint = q;
${fourD ? "  surfaceTilingQuery4 = q;\n" : ""}  float inner = surfaceDETilingCore(${fourD ? "p" : "q"}, ${hitArgs});
  float bounded = max(inner, length(q) - uVisibleRadius);
  ${clipTerm}
}
`;
  // The march entry: the visible-sphere gate becomes the presentation
  // carrier interval. tEnter/tFar now delimit the carrier (the fog origin
  // is the window's entry, not the ball's), and every miss/ground branch
  // is reached exactly as before — a ray outside the carrier is a miss.
  // The 4D arm evaluates the slab through the inverse rotor's y row at
  // (ro, w0)/(rd, 0); the CPU authority's matrix4Y convention. GLSL mat4
  // is column-indexed, so the row is ASSEMBLED across columns rather than
  // read as uInvRotor[1] (which is the SECOND COLUMN).
  const carrierIntervalArgs = fourD
    ? `ro, rd, uW0, vec4(uInvRotor[0][1], uInvRotor[1][1], uInvRotor[2][1], uInvRotor[3][1]), uVisibleRadius, uTilingPresentationR`
    : `ro, rd, uVisibleRadius, uTilingPresentationR`;
  const entryGuard = fourD
    ? `uTilingGroup != ${LATTICE_TILING_CODE} || uSliceHalfW > 0.0`
    : `uTilingGroup != ${LATTICE_TILING_CODE}`;
  replaceRequired(
    fourD
      ? `    float radius = sliceVisR * 1.02;
    float b = dot(ro, rd);
    float c = dot(ro, ro) - radius * radius;
    float disc = b * b - c;
    if (disc < 0.0) {`
      : `    float radius = uVisibleRadius * 1.02;
    float b = dot(ro, rd);
    float c = dot(ro, ro) - radius * radius;
    float disc = b * b - c;
    if (disc < 0.0) {`,
    `    LatticeCarrierInterval latticeCarrier = latticePresentationInterval(
      ${carrierIntervalArgs}
    );
    if (!latticeCarrier.ok || ${entryGuard}) {`,
  );
  replaceRequired(
    `    float sq = sqrt(disc);
    float tFar = -b + sq;
    if (tFar <= 0.0) {`,
    `    float tFar = latticeCarrier.tFar;
    if (tFar <= 0.0) {`,
  );
  replaceRequired(
    `    float t = max(-b - sq, 0.0);
    // Where the ray enters the bounding sphere — the depth-fog origin.
    float tEnter = t;`,
    `    float t = latticeCarrier.tEnter;
    // Where the ray enters the presentation carrier — the depth-fog origin.
    float tEnter = t;`,
  );
  // The hit path's shadow loop: the shadow ray computes its OWN carrier
  // interval and is fully lit past its own tFar (the contract's shadow
  // rule); the old |sp| > 1.05 R ball exit would fire one step into any
  // ray leaving the ball, but lattice content repeats beyond the ball.
  const shadowCarrierArgs = fourD
    ? `uW0, vec4(uInvRotor[0][1], uInvRotor[1][1], uInvRotor[2][1], uInvRotor[3][1]), uVisibleRadius, uTilingPresentationR`
    : `uVisibleRadius, uTilingPresentationR`;
  replaceRequired(
    `    float shadow = 1.0;
    float ts = h * 2.0;
    for (int i = 0; i < uShadowSteps; i++) {
      vec3 sp = pos + n * h * 2.0 + uLightDir * ts;`,
    `    float shadow = 1.0;
    float ts = h * 2.0;
    // The shadow ray's own presentation carrier: content exists only
    // inside it, so past its own tFar the ray is fully lit, and a ray
    // that never enters it stays lit.
    LatticeCarrierInterval shadowCarrier = latticePresentationInterval(
      pos + n * h * 2.0, uLightDir, ${shadowCarrierArgs}
    );
    for (int i = 0; i < uShadowSteps; i++) {
      vec3 sp = pos + n * h * 2.0 + uLightDir * ts;`,
  );
  replaceRequired(
    fourD
      ? `      ts += clamp(d, uBoundingRadius * 2.0e-4, sliceVisR * 0.1);
      if (shadow < 0.02 || length(sp) > sliceVisR * 1.05) {
        break;
      }`
      : `      if (shadow < 0.02 || length(sp) > uVisibleRadius * 1.05) {
        break;
      }`,
    fourD
      ? `      ts += clamp(d, uBoundingRadius * 2.0e-4, uVisibleRadius * 0.1);
      if (shadow < 0.02 || !shadowCarrier.ok || ts > shadowCarrier.tFar) {
        break;
      }`
      : `      if (shadow < 0.02 || !shadowCarrier.ok || ts > shadowCarrier.tFar) {
        break;
      }`,
  );
  if (fourD) {
    // The 4D hit fog normalizes by the FULL certified radius R, not the
    // slice-adjusted sliceVisR (the contract's "normalized by R, not by
    // the presentation radius" rule; sliceVisR would collapse the fog
    // scale as the slice slider scrubs).
    replaceRequired(
      `      1.0 - exp(-0.12 * pow((t - tEnter) * uFogDensity / max(sliceVisR, 1.0e-6), 2.0));`,
      `      1.0 - exp(-0.12 * pow((t - tEnter) * uFogDensity / max(uVisibleRadius, 1.0e-6), 2.0));`,
    );
  }
  // The carrier edge is presentation coverage, never geometry. Blend the
  // shaded hit toward this pixel's own backdrop by the shared radial policy
  // and carry the same fractional coverage into the presentation sidecar.
  // The latter is load-bearing for background recomposition and depth of
  // field: beta = 1-cov + cov*fog*(1-tint) is the exact backdrop coefficient
  // of this blend followed by the existing depth fog.
  const alphaComment = fourD
    ? "    // Alpha is a terminal-status flag, not opacity:"
    : "    // Alpha 1: a HIT.";
  replaceRequired(
    `    col = mix(col, mix(background, uFogTint, uFogTintStrength), clamp(fog, 0.0, 1.0));

${alphaComment}`,
    `    col = mix(col, mix(background, uFogTint, uFogTintStrength), clamp(fog, 0.0, 1.0));
    float latticeVisibility = latticePresentationVisibility(
      pos, uVisibleRadius * ${fadeStartMultText}, uTilingPresentationR
    );
    col = mix(background, col, latticeVisibility);

${alphaComment}`,
  );
  replaceRequired(
    `    outTraceLayer = traceLayer(
      1.0,
      clamp(fog, 0.0, 1.0),`,
    `    outTraceLayer = traceLayer(
      latticeVisibility,
      clamp(fog, 0.0, 1.0),`,
  );
  // The ground plane: the single-ball shadow corridor and the
  // too-far-from-the-ball AO skip are INVALID for an infinite lattice
  // (content repeats beyond the ball — docs/tiling-contract.md's ground
  // paragraph). The lattice arm replaces both with carrier tests: the
  // shadow ray marches through its own carrier interval, and the AO taps
  // run unconditionally, out-of-carrier taps reading open space through
  // the guarded probe DE.
  const groundCarrierArgs = fourD
    ? `hp, uLightDir, uW0, vec4(uInvRotor[0][1], uInvRotor[1][1], uInvRotor[2][1], uInvRotor[3][1]), uVisibleRadius, uTilingPresentationR`
    : `hp, uLightDir, uVisibleRadius, uTilingPresentationR`;
  replaceRequired(
    `    float corridor = uGroundBallR * 1.05 + 0.3 * along;
    if (along > 0.0 && perp2 < corridor * corridor) {`,
    `    LatticeCarrierInterval groundShadowCarrier = latticePresentationInterval(
      ${groundCarrierArgs}
    );
    if (groundShadowCarrier.ok) {`,
  );
  replaceRequired(
    `        if (shadow < 0.02 ||
            (dot(sp - uGroundBallC, uLightDir) > 0.0 &&
              length(sp - uGroundBallC) > uGroundBallR * 1.05)) {
          break;
        }`,
    `        if (shadow < 0.02 || ts > groundShadowCarrier.tFar) {
          break;
        }`,
  );
  replaceRequired(
    `    float ao = 1.0;
    float reach = uGroundBallR * (1.02 + 0.04 * float(uAoTaps));
    vec3 relC = hp - uGroundBallC;
    if (dot(relC, relC) < reach * reach) {`,
    `    float ao = 1.0;
    {
      // The ball-reach AO certificate is invalid for an infinite
      // lattice: the taps run unconditionally and the guarded probe
      // DE reads any out-of-carrier tap as open space.`,
  );
  const marchWrapper = hasMarchPair
    ? tilingMarchSource(fourD, tiling.clip !== undefined, true)
    : "";
  // The optical transport's domain exit: the sphere gate becomes the
  // presentation carrier interval, exactly as the march entry's own gate
  // does above — an optical child query leaving the carrier is a miss (the
  // window never becomes geometry, shadow or AO; the boundary query never
  // marches past it either). Rewritten only when the source carries the
  // optics block: the 3D template always does; the 4D twin's does (it
  // splices the same {@link surfaceTransportSource} text), and any source
  // without the block is untouched.
  const domainRadius = fourD
    ? transportDomainRadius4D
    : transportDomainRadius3D;
  const opticsDomainSearch = `  float transportDomainExit(vec3 origin, vec3 dir) {
${domainRadius}
    float bq = dot(origin, dir);
    float cq = dot(origin, origin) - radiusX * radiusX;
    float disc = bq * bq - cq;
    if (disc < 0.0) {
      return -1.0;
    }
    return -bq + sqrt(disc);
  }`;
  const opticsDomainCarrier = `  float transportDomainExit(vec3 origin, vec3 dir) {
    LatticeCarrierInterval opticsCarrier = latticePresentationInterval(
      origin, dir${
        fourD
          ? ", uW0, vec4(uInvRotor[0][1], uInvRotor[1][1], uInvRotor[2][1], uInvRotor[3][1])"
          : ""
      }, uVisibleRadius, uTilingPresentationR
    );
    if (!opticsCarrier.ok || uTilingGroup != ${LATTICE_TILING_CODE}${
      fourD ? " || uSliceHalfW > 0.0" : ""
    }) {
      return -1.0;
    }
    return opticsCarrier.tFar;
  }`;
  if (rest.includes(opticsDomainSearch)) {
    rest = rest.replace(opticsDomainSearch, opticsDomainCarrier);
  }
  return `${core}${wrapper}${marchWrapper}${rest}`;
}

/**
 * Resolve the variant arms and return the raw composed source, before the
 * strip decision — the quantity {@link SURFACE_GLSL_STRIP_BYTES} is
 * compared against, and therefore the number the "measure before adding
 * the next paragraph" rule is about.
 *
 * Exported so that rule is executable rather than requiring a throwaway
 * copy of this module with `export` added to its privates, which is what
 * every previous measurement of these sizes actually did.
 * {@link buildSurfaceFragment} is the precedent for exporting a build for
 * tests.
 *
 * Both refusals — plane+balloon (no horizon inside the shell) and
 * escape+bulb (both would define surfaceDE twice) — live here rather than
 * in {@link surfaceFragmentFor}, so the two entry points cannot disagree
 * about which variant pairs are legal. `finish` refuses NOTHING: the
 * per-map finish arm replaces only the shading site's lighting lines and
 * composes with every variant, the two forward-orbit arms, the lens, the
 * balloon and the floor alike. `optics` refuses the forward-orbit arms and
 * the cinematic-lighting rig (both would own the hit path's output), and
 * composes with every descent arm the estimator query can march — the
 * fold-frontier refusal and the forward families' admission live at the
 * material setters and the session-side wire, where the compute kernel's
 * own fold refusal and `admitOptics` routing live.
 */
export function surfaceFragmentResolvedFor(
  escape: number,
  lens: number,
  balloon = 0,
  plane = 0,
  bulb = 0,
  finish = 0,
  pattern = 0,
  // `trap` sits AFTER `source`, unlike every earlier arm flag: the 4D
  // wrapper (surface-material-4d.ts) passes its own source positionally
  // at this slot, and the trap can never reach that dimension anyway
  // (escape4 has no fragment mirror).
  source: string = SURFACE_FRAGMENT,
  trap: ShapeSpec | null = null,
  condensation: readonly ShapeSpec[] | null = null,
  condensation4 = false,
  trapGeometry = 0,
  schedule = 0,
  chaos = 0,
  tiling: ResolvedTiling | null = null,
  post = 0,
  lighting = 0,
  // The sphere-inversion seed orbit's arm, appended last so every
  // positional caller keeps its meaning.
  sphereInversion = 0,
  // The optical transport's compile gate (the wire's third gate, one
  // dimension down): 1 splices the shared transport block and routes
  // optical hits through the inline replay trace. 0 — every document
  // predating the feature — resolves byte-identically. The ADMISSION
  // decisions the resolver cannot see (a fold-shaped 3D descent, the
  // forward families) live at the material setters and the session-side
  // wire, exactly where the compute kernel's own fold refusal and
  // `admitOptics: false` routing live.
  optics = 0,
  // The transport's boundary backend: 0 = the estimator march (absent's
  // meaning), 1 = the closed-solid signed query over the session's
  // condensation union — the compute kernel's opticsBackend option, with
  // the same refusal list (enforced above). The app does not route
  // closedSolid yet; the parameter exists so the arm's source, pins and
  // future routing share one resolver.
  opticsBackend = 0,
  // The finite 4D tiling arm's slab-composition gate, appended last so
  // every positional caller keeps its meaning: true emits the composed
  // wall split beside the tiled estimator (the 4D affine descent's
  // segment exactness), false keeps the guard form and every existing
  // source byte-identical. Only the 4D tracer's own setters pass it.
  slabCapable = false,
  // The Menger carve's arm, appended last so every positional caller
  // keeps its meaning (the sphereInversion flag's own reason).
  menger = 0,
  // The sphairahedron fold's arm, appended last so every positional
  // caller keeps its meaning (the menger flag's own reason).
  sphaira = 0,
  // The mesh emitter's declared-resolution treatment for the closed-solid
  // backend: the ONE shared derivation's answer
  // (condensationMeshDeclaredStrideCap), passed exactly when the
  // condensation shapes carry a mesh — the resolver validates the pairing
  // and emits the mesh query + the corridor's gated clauses from it.
  meshSolidBand: number | null = null,
  // The root-visibility gate, appended last so every positional caller
  // keeps its meaning: 1 when some map or emitter is at opacity 0. Off
  // resolves byte-identically.
  hidden = 0,
): string {
  if (hidden !== 0) {
    // Only the inverse-map descents have a top-level piece to hide, and
    // the closed-solid field is the union of every emitter.
    const clashes = [
      escape !== 0 && "SURFACE_ESCAPE",
      bulb !== 0 && "SURFACE_BULB",
      menger !== 0 && "SURFACE_MENGER",
      sphaira !== 0 && "SURFACE_SPHAIRA",
      sphereInversion !== 0 && "SURFACE_SPHERE_INVERSION",
      optics !== 0 && opticsBackend === 1 && "SURFACE_OPTICS_CLOSED_SOLID",
    ].filter((clash): clash is string => clash !== false);
    if (clashes.length > 0) {
      throw new RangeError(
        `SURFACE_HIDDEN cannot compile with ${clashes.join(", ")}`,
      );
    }
  }
  if (sphereInversion !== 0) {
    // The arm replaces the descent bodies wholesale (the escape/bulb
    // precedent) and has no wrapper, trap or tiling composition; the
    // WGSL core refuses the same set. Ground plane, finish and lighting
    // compose.
    const clashes = [
      escape !== 0 && "SURFACE_ESCAPE",
      bulb !== 0 && "SURFACE_BULB",
      lens !== 0 && "SURFACE_FOLD_LENS",
      balloon !== 0 && "SURFACE_BALLOON",
      pattern !== 0 && "SURFACE_PATTERN",
      trap !== null && "SURFACE_SHAPE_TRAP",
      condensation !== null && "SURFACE_CONDENSATION",
      condensation4 && "the 4D source",
      schedule !== 0 && "SURFACE_SCHEDULE",
      chaos !== 0 && "SURFACE_CHAOS",
      post !== 0 && "SURFACE_POST",
      tiling !== null && "SURFACE_TILING",
    ].filter((clash): clash is string => clash !== false);
    if (clashes.length > 0) {
      throw new RangeError(
        `SURFACE_SPHERE_INVERSION cannot compile with ${clashes.join(", ")}`,
      );
    }
  }
  if (menger !== 0) {
    // The carve arm replaces the descent bodies wholesale (the
    // escape/bulb precedent — it sits beside them in the alternatives
    // chain, so any of these flags on would resolve the menger's text
    // away or leave the session expecting machinery the arm deleted).
    // The WGSL menger core refuses the same set.
    const clashes = [
      escape !== 0 && "SURFACE_ESCAPE",
      bulb !== 0 && "SURFACE_BULB",
      lens !== 0 && "SURFACE_FOLD_LENS",
      balloon !== 0 && "SURFACE_BALLOON",
      trap !== null && "SURFACE_SHAPE_TRAP",
      condensation !== null && "SURFACE_CONDENSATION",
      schedule !== 0 && "SURFACE_SCHEDULE",
      chaos !== 0 && "SURFACE_CHAOS",
      post !== 0 && "SURFACE_POST",
      tiling !== null && "SURFACE_TILING",
      optics !== 0 && "SURFACE_OPTICS",
    ].filter((clash): clash is string => clash !== false);
    if (clashes.length > 0) {
      throw new RangeError(
        `SURFACE_MENGER cannot compile with ${clashes.join(", ")}`,
      );
    }
  }
  if (sphaira !== 0) {
    // The fold arm replaces the descent bodies wholesale (the
    // escape/bulb/menger precedent — it sits beside them in the
    // alternatives chain, so any of these flags on would resolve the
    // sphaira's text away or leave the session expecting machinery the
    // arm deleted). The WGSL sphaira core refuses the same set.
    const clashes = [
      escape !== 0 && "SURFACE_ESCAPE",
      bulb !== 0 && "SURFACE_BULB",
      menger !== 0 && "SURFACE_MENGER",
      lens !== 0 && "SURFACE_FOLD_LENS",
      balloon !== 0 && "SURFACE_BALLOON",
      trap !== null && "SURFACE_SHAPE_TRAP",
      condensation !== null && "SURFACE_CONDENSATION",
      schedule !== 0 && "SURFACE_SCHEDULE",
      chaos !== 0 && "SURFACE_CHAOS",
      post !== 0 && "SURFACE_POST",
      tiling !== null && "SURFACE_TILING",
      optics !== 0 && "SURFACE_OPTICS",
    ].filter((clash): clash is string => clash !== false);
    if (clashes.length > 0) {
      throw new RangeError(
        `SURFACE_SPHAIRA cannot compile with ${clashes.join(", ")}`,
      );
    }
  }
  if (plane !== 0 && balloon !== 0) {
    throw new RangeError(
      "SURFACE_GROUND_PLANE cannot compile into the balloon variant",
    );
  }
  if (optics !== 0 && (escape !== 0 || bulb !== 0)) {
    // The forward families' transport admission is unadmitted (the
    // capability matrix's own row — their estimators are heuristics, not
    // certified lower bounds, so their optical behavior is unqualified);
    // the session-side wire derives those arms with the optics gate off,
    // so reaching this throw is a bug in a caller that bypassed it.
    throw new RangeError(
      "SURFACE_OPTICS refuses the forward-orbit arms (escape/bulb)",
    );
  }
  if (optics !== 0 && lighting !== 0) {
    // Optics and cinematic lighting are exclusive (the codegen's own
    // refusal one dimension down): both own the hit path's output.
    throw new RangeError(
      "SURFACE_OPTICS cannot compile into the cinematic lighting variant",
    );
  }
  if (optics !== 0 && opticsBackend === 1) {
    // The closed-solid backend's gate — the compute codegen's own refusal
    // list, mirrored: the signed field IS the condensation union, so the
    // backend needs emitters and cannot follow any composition that moves
    // or wraps the union the field describes. Those sessions keep the
    // estimator query and its disclosed vacuous-optics state.
    if (condensation === null) {
      throw new RangeError(
        "SURFACE_OPTICS_CLOSED_SOLID needs condensation emitters — the signed field IS their union",
      );
    }
    if (chaos !== 0) {
      throw new RangeError(
        "SURFACE_OPTICS_CLOSED_SOLID cannot follow graph-directed selection",
      );
    }
    if (schedule !== 0) {
      throw new RangeError(
        "SURFACE_OPTICS_CLOSED_SOLID cannot follow a hybrid schedule — the B prefix moves the union the field describes",
      );
    }
    if (lens !== 0) {
      throw new RangeError(
        "SURFACE_OPTICS_CLOSED_SOLID cannot follow the fold-final lens",
      );
    }
    if (tiling !== null) {
      throw new RangeError("SURFACE_OPTICS_CLOSED_SOLID cannot follow tiling");
    }
    if (balloon !== 0) {
      throw new RangeError(
        "SURFACE_OPTICS_CLOSED_SOLID cannot follow the balloon echo",
      );
    }
    // Mesh-bearing emitter shapes ride the declared-resolution treatment:
    // the resolver emits the mesh query (the membership gate, the sign's
    // declaration, the interior stride cap) and the corridor's gated
    // clauses, keyed on the caller's `meshSolidBand` — the ONE shared
    // derivation (`condensationMeshDeclaredStrideCap`) the caller passed
    // here. A mesh shape without the band (or the band without a mesh
    // shape) is a caller bug: the treatment is one unit.
    const meshShapes = condensation.some(
      (shape) => shapeMeshIds(shape).length > 0,
    );
    if (meshShapes !== (meshSolidBand !== null)) {
      throw new RangeError(
        "SURFACE_OPTICS_CLOSED_SOLID: the mesh emitter's declared-resolution treatment is one unit — pass condensationMeshDeclaredStrideCap's answer as meshSolidBand exactly when the condensation shapes carry a mesh",
      );
    }
  }
  if (escape !== 0 && bulb !== 0) {
    // The two forward-orbit variants are alternatives, not a composition:
    // each replaces the descent bodies wholesale, so both on would define
    // surfaceDE twice. Callers gate on the system's shape (a system is
    // either fold-shaped or bulb-shaped), so reaching this is a bug.
    throw new RangeError("SURFACE_BULB and SURFACE_ESCAPE are exclusive");
  }
  if (tiling && isResolvedLatticeTiling(tiling) && balloon !== 0) {
    throw new RangeError(
      "Lattice SURFACE_TILING cannot compile into the balloon variant: the infinite set has no finite enclosing ball for inversion",
    );
  }
  if (trap !== null && escape === 0 && bulb === 0) {
    // The shape trap is the escape FAMILY's color channel: only the two
    // forward arms carry the accumulator and the six-out overload the
    // shared call site names under the define. The WGSL codegen refuses
    // the same shapes (its descent cores throw).
    throw new RangeError(
      "SURFACE_SHAPE_TRAP compiles only into the escape/bulb arms",
    );
  }
  if (trap !== null && balloon !== 0) {
    // Structurally unreachable in production — no forward session ever
    // balloons — and refused rather than left source-valid: the balloon
    // hit-info wrapper's out-list does not carry the trap channel.
    throw new RangeError(
      "SURFACE_SHAPE_TRAP cannot compile into the balloon variant",
    );
  }
  if (condensation !== null && (escape !== 0 || bulb !== 0)) {
    throw new RangeError(
      "SURFACE_CONDENSATION compiles only into inverse-map descent arms",
    );
  }
  if (schedule !== 0 && (escape !== 0 || bulb !== 0)) {
    throw new RangeError(
      "SURFACE_SCHEDULE compiles only into inverse-map descent arms",
    );
  }
  if (chaos !== 0 && (escape !== 0 || bulb !== 0)) {
    throw new RangeError(
      "SURFACE_CHAOS compiles only into inverse-map descent arms",
    );
  }
  // Geometry belongs only to the fold-chain escape estimator. A direct
  // bulb call may still carry a document trap (the app normally refuses
  // that combination); keeping this arm off guarantees it remains color
  // only rather than silently changing the bulb distance.
  const resolvedTrapGeometry =
    trap !== null && escape !== 0 && trapGeometry !== 0 ? 1 : 0;
  const gatedSource = tiling
    ? withTilingGlsl(
        source,
        tiling,
        condensation4,
        trap,
        condensation4 ? source.includes("vec2 surfaceDEMarch(") : lens !== 0,
        balloon !== 0,
        // The finite 4D arm's slab-composition gate, decided by the
        // CALLER (the 4D tracer's setter, which reads the built DE's
        // `slabExact4` and its own lens/condensation gates): the swirl
        // lens's wrapper owns the lift and hard-disables the segment
        // flag, and the condensation shapes need their own segment
        // evaluator, so both keep the guard form here.
        condensation4 && slabCapable,
      )
    : source;
  const resolved = resolveVariantArms(gatedSource, {
    SURFACE_ESCAPE: escape,
    SURFACE_BULB: bulb,
    SURFACE_MENGER: menger,
    SURFACE_SPHAIRA: sphaira,
    SURFACE_FOLD_LENS: lens,
    SURFACE_BALLOON: balloon,
    SURFACE_GROUND_PLANE: plane,
    "SURFACE_FINISH || SURFACE_PATTERN": finish || pattern,
    SURFACE_FINISH: finish,
    SURFACE_PATTERN: pattern,
    SURFACE_SHAPE_TRAP: trap !== null ? 1 : 0,
    SURFACE_TRAP_GEOMETRY: resolvedTrapGeometry,
    SURFACE_CONDENSATION: condensation !== null ? 1 : 0,
    SURFACE_SCHEDULE: schedule,
    SURFACE_CHAOS: chaos,
    SURFACE_HIDDEN: hidden,
    SURFACE_POST: post,
    SURFACE_SPHERE_INVERSION: sphereInversion,
    SURFACE_OPTICS: optics,
    // The backend define FORCES under the optics gate — the compute
    // kernel's own rule (its `opticsBackend` local resolves to "estimator"
    // whenever `optics` is off), mirrored here. Without it, a stamped
    // closed-solid backend surviving an optics drop compiles the floor
    // corridor's `transportShadowVisibility` call sites without their
    // definition (it splices under `#if SURFACE_OPTICS`), and the program
    // fails to link — the stripped-control compile failure the fixture
    // re-mint flushed out.
    SURFACE_OPTICS_CLOSED_SOLID: optics !== 0 ? opticsBackend : 0,
  });
  let baked = resolved;
  // The trap arm's two BAKED splices: the per-spec shape SDF
  // (`shapeSdfSource` — create-time geometry, the WGSL core's decision on
  // this engine) and the normalizer literal (`shapeTrapInvNorm`, the ONE
  // shared definition). Both placeholders live inside the
  // SURFACE_SHAPE_TRAP arms, so a trap-free resolve carries neither and
  // this replacement never runs — byte-identity by construction.
  if (trap !== null) {
    const meshIds = shapeMeshIds(trap);
    const meshHelper =
      meshIds.length > 0 ? `${shapeMeshSdfGlsl(meshIds)}\n` : "";
    baked = baked
      .replace(
        "//__SURFACE_TRAP_SDF__",
        meshHelper +
          shapeSdfSource(trap, "glsl", "surfaceTrapSdf", {
            meshIndex: (id) => meshSdfAtlasShaderIndex(meshIds, id),
          }),
      )
      .replace(
        "__SURFACE_TRAP_INV_NORM__",
        glslFloatLit(shapeTrapInvNorm(trap)),
      );
  }
  if (condensation !== null) {
    baked = baked.replace(
      "//__SURFACE_CONDENSATION_SDFS__",
      condensationShapeDispatch(condensation, condensation4),
    );
  }
  // The closed-solid boundary query, spliced per session: the analytic
  // text by default (the bytes the baked source used to carry — every
  // existing resolve unchanged), the mesh query (the declared-resolution
  // treatment) when `meshSolidBand` is set. The corridor's gated pieces
  // resolve alongside it — empty tokens when there is no mesh band, so
  // the analytic closed-solid and estimator resolves keep their bytes.
  baked = baked.replace(
    "  //__SURFACE_SOLID_QUERY__\n",
    `${surfaceSolidQuerySource(meshSolidBand)}\n`,
  );
  const meshGated = meshSolidBand !== null;
  baked = baked
    .replaceAll(
      "\n//__SOLID_MESH_CONTAINS__",
      meshGated
        ? `
  // Membership is the field's sign, EXACT BY DECLARATION for the mesh
  // lattice's own negative region (the declared solid — the transport
  // contract's declared-resolution treatment).
  bool transportSolidContains(vec3 p) {
    return transportSolidField(p) <= 0.0;
  }`
        : "",
    )
    .replaceAll(
      "//__SOLID_MESH_BAND_FIRE__",
      meshGated
        ? ` &&
          transportSolidContains(sp + dir * (2.0 * eps)) != inside `
        : "",
    )
    .replaceAll(
      "\n          //__SOLID_MESH_BAND_ADVANCE__",
      meshGated
        ? `
          // The exact predicate ends the advance once the sample agrees
          // with the medium the crossing established: a transported
          // BOUND's band is many times wider in space than the interface.
          if (transportSolidContains(origin + dir * ts) == inside) {
            break;
          }`
        : "",
    )
    .replaceAll(
      "//__SOLID_MESH_FLIP__",
      meshGated
        ? ` &&
        transportSolidContains(sp) != inside `
        : "",
    )
    .replaceAll(
      "//__SOLID_MESH_STRIDE__",
      meshGated
        ? `f < 0.0 ? min(abs(f) * uStepScale, ${glslFloatLit(meshSolidBand)}) : `
        : "",
    );
  return lighting
    ? withSurfaceLightingGlsl(baked, {
        finish: finish !== 0,
        plane: plane !== 0,
        balloon: balloon !== 0,
        condensation: condensation !== null,
        lattice: tiling !== null && isResolvedLatticeTiling(tiling),
        fourD: condensation4,
      })
    : baked;
}

/** A finite number as a GLSL float literal — `shapes.ts`'s `lit` rule
 * (String round-trips f64 exactly; a bare integer gains `.0`). Used for
 * the trap's baked normalizer. */
function glslFloatLit(x: number): string {
  if (!Number.isFinite(x)) {
    throw new Error(`surface-material: non-finite baked constant (${x})`);
  }
  const s = String(x);
  return /[.e]/.test(s) ? s : `${s}.0`;
}

/** Compose the fragment source for a variant selection — the driver only
 * ever sees SURFACE_FOLDS conditionals (see resolveVariantArms). `balloon`
 * resolves the SURFACE_BALLOON wrapper arms the same JS-side way — with it
 * 0 the resolved source is byte-identical to the pre-balloon build.
 * `plane` is the ground-plane arm under the same contract — 0 resolves
 * byte-identical to the pre-plane build — except that 1 additionally
 * strips comments/indentation from the WHOLE resolved source
 * ({@link stripGlslSource}): same token stream, new program, and the size
 * Mesa prices drops to roughly a THIRD (measured: the affine/fold base
 * 83022 B resolved, 29194 B emitted), which is what lets every variant
 * carry the floor, the lens included. Only `balloon` refuses the pair (the enclosing shell has no horizon for a
 * floor to sit on; callers gate, so reaching the throw is a bug). `bulb`
 * is the SECOND forward-orbit variant under the same contract — 0 resolves
 * byte-identical to the pre-bulb build, and it refuses to compile
 * alongside `escape` (each replaces the descent bodies wholesale, so both
 * on would define surfaceDE twice). `finish` is the per-map surface
 * finish arm (setSurfaceMaterials): 0 resolves byte-identical to the
 * pre-finish build — the fixed lighting formula, which is what the
 * caller's `isClassicSurfaceFinish` gate buys an unauthored document — and
 * 1 compiles the `uMapFinishA`/`uMapFinishB` arrays and the shared
 * `finishShade` body in their place. It composes with every variant and
 * takes no strip rule of its own: its ~1.9KB of text rides the size rule
 * below like any other paragraph. `source` defaults to the module's
 * assembled fragment; tests pass their own width-parameterized builds.
 *
 * THE STRIP IS A SIZE RULE, not the plane arm's private habit: any
 * resolved source past {@link SURFACE_GLSL_STRIP_BYTES} gets the same
 * treatment. The rule was bought by a measurement — the fold's authored
 * radii cost this file ~2.2KB of uniforms, a derivation helper and longer
 * expressions, which took the BALLOON variant from 80.9KB to 83.1KB, past
 * the 82.2KB that crashed Mesa outright. A size threshold is the honest
 * predicate for a size cliff: a hand-kept list of which variants strip is
 * exactly what drifts the next time one of them grows a paragraph.
 *
 * Read the length THIS returns against the ~80KB cliff, and
 * {@link surfaceFragmentResolvedFor}'s against
 * {@link SURFACE_GLSL_STRIP_BYTES}. Reading this one against the
 * threshold proves nothing: the strip rule caps it there by construction,
 * so the comparison holds however far any arm grows. */
export function surfaceFragmentFor(
  escape: number,
  lens: number,
  balloon = 0,
  plane = 0,
  bulb = 0,
  finish = 0,
  pattern = 0,
  // After `source` for surfaceFragmentResolvedFor's stated reason.
  source: string = SURFACE_FRAGMENT,
  trap: ShapeSpec | null = null,
  condensation: readonly ShapeSpec[] | null = null,
  condensation4 = false,
  trapGeometry = 0,
  schedule = 0,
  chaos = 0,
  tiling: ResolvedTiling | null = null,
  post = 0,
  lighting = 0,
  sphereInversion = 0,
  optics = 0,
  opticsBackend = 0,
  slabCapable = false,
  menger = 0,
  sphaira = 0,
  meshSolidBand: number | null = null,
  hidden = 0,
): string {
  const resolved = surfaceFragmentResolvedFor(
    escape,
    lens,
    balloon,
    plane,
    bulb,
    finish,
    pattern,
    source,
    trap,
    condensation,
    condensation4,
    trapGeometry,
    schedule,
    chaos,
    tiling,
    post,
    lighting,
    sphereInversion,
    optics,
    opticsBackend,
    slabCapable,
    menger,
    sphaira,
    meshSolidBand,
    hidden,
  );
  return plane !== 0 || resolved.length > SURFACE_GLSL_STRIP_BYTES
    ? stripGlslSource(resolved)
    : resolved;
}

/** Read the tiling block currently installed on a GLSL material. Kept in
 * userData because finite roots, the tiling kind, and the optional clip are
 * baked source; the selector and lattice half-cell are live uniforms. */
export function materialSurfaceTiling(
  material: THREE.ShaderMaterial,
  fourD = false,
): ResolvedTiling | null {
  const data = material.userData as {
    surfaceTiling?: ResolvedTiling | null;
    surfaceTiling4?: ResolvedTiling | null;
  };
  return (fourD ? data.surfaceTiling4 : data.surfaceTiling) ?? null;
}

/** The tiling block's baked-source identity. Lattice scale and the authority
 * radius are live state: only a kind/clip or dimension change alters
 * generated source. Keeps the finite key's exact historical bytes. ONE
 * definition: {@link installSurfaceTiling} stores it and
 * {@link surfaceTilingWouldChange} compares against the stored one. */
function surfaceTilingKey(tiling: ResolvedTiling | null): string | null {
  if (tiling === null) return null;
  if (isResolvedLatticeTiling(tiling)) {
    return JSON.stringify({
      kind: "lattice",
      clip: tiling.clip,
      fadeStartRadiusMult:
        tiling.presentation.fadeStartRadius / tiling.presentation.contentRadius,
    });
  }
  return JSON.stringify({ group: tiling.group, clip: tiling.clip });
}

function installedSurfaceTilingKey(
  material: THREE.ShaderMaterial,
  fourD: boolean,
): string | null {
  const data = material.userData as {
    surfaceTilingKey?: string | null;
    surfaceTilingKey4?: string | null;
  };
  return fourD
    ? (data.surfaceTilingKey4 ?? null)
    : (data.surfaceTilingKey ?? null);
}

/** Whether {@link installSurfaceTiling} would report a baked-source change
 * for `tiling` — read-only, for a variant decision taken before anything is
 * installed. */
export function surfaceTilingWouldChange(
  material: THREE.ShaderMaterial,
  tiling: ResolvedTiling | null,
  fourD = false,
): boolean {
  return (
    installedSurfaceTilingKey(material, fourD) !== surfaceTilingKey(tiling)
  );
}

/** Validate and install the material-side compile gate. Returns whether the
 * baked group/clip changed, so the owning system setter can rebuild exactly
 * once alongside its other source-regenerating state. */
export function installSurfaceTiling(
  material: THREE.ShaderMaterial,
  tiling: ResolvedTiling | null,
  fourD = false,
  authorityRadius?: number,
): boolean {
  const expectedDim = fourD ? 4 : 3;
  let lattice: ResolvedLatticeTiling | null = null;
  let finite: ResolvedFiniteTiling | null = null;
  if (tiling !== null) {
    if (isResolvedLatticeTiling(tiling)) lattice = tiling;
    else finite = tiling;
  }
  if (lattice && !isCanonicalResolvedLatticeTiling(lattice)) {
    throw new RangeError(
      "Surface lattice tiling must use resolveTiling's canonical resolved geometry",
    );
  }
  if (lattice && lattice.radius !== authorityRadius) {
    throw new RangeError(
      `Surface lattice radius ${lattice.radius} does not match the estimator authority ${String(authorityRadius)}`,
    );
  }
  const canonicalInfo = finite ? TILING_GROUP_INFO[finite.group] : null;
  if (finite && (!canonicalInfo || finite.info !== canonicalInfo)) {
    throw new RangeError(
      "Space tiling must use resolveTiling's canonical frozen group info",
    );
  }
  if (finite && finite.info.dim !== expectedDim) {
    throw new RangeError(
      `${finite.group} is ${finite.info.dim}D and cannot install on a ${expectedDim}D Surface material`,
    );
  }
  if (tiling?.clip && shapeMeshIds(tiling.clip).length > 0) {
    throw new RangeError(
      "Space tiling clips support analytic ShapeSpec parts only; mesh clips are refused",
    );
  }
  const balloonKey = fourD ? "SURFACE4_BALLOON" : "SURFACE_BALLOON";
  if (lattice && material.defines[balloonKey] === 1) {
    throw new RangeError(
      "Lattice tiling cannot compose with balloon: the infinite set has no finite enclosing ball for inversion",
    );
  }
  const key = surfaceTilingKey(tiling);
  const data = material.userData as {
    surfaceTiling?: ResolvedTiling | null;
    surfaceTiling4?: ResolvedTiling | null;
    surfaceTilingKey?: string | null;
    surfaceTilingKey4?: string | null;
  };
  const oldKey = installedSurfaceTilingKey(material, fourD);
  if (fourD) {
    data.surfaceTiling4 = tiling;
    data.surfaceTilingKey4 = key;
    if (tiling) material.defines.SURFACE4_TILING = 1;
    else delete material.defines.SURFACE4_TILING;
  } else {
    data.surfaceTiling = tiling;
    data.surfaceTilingKey = key;
    if (tiling) material.defines.SURFACE_TILING = 1;
    else delete material.defines.SURFACE_TILING;
  }
  material.uniforms.uTilingGroup.value = lattice
    ? LATTICE_TILING_CODE
    : finite
      ? tilingGroupCode(finite.group)
      : 0;
  material.uniforms.uTilingH.value = lattice ? lattice.h : 1;
  material.uniforms.uTilingPresentationR.value = lattice
    ? lattice.presentation.outerRadius
    : LATTICE_PRESENTATION_RADIUS_MULT;
  return oldKey !== key;
}

/**
 * Pack an {@link EscapeDE} — its whole formula CHAIN — and flip the
 * material onto the escape-time variant. The IFS-side uniforms the shared
 * marcher still reads — bounding/visible radii, uMaxDepth (the iteration
 * budget the preview tier clamps through previewMaxDepth), step scale,
 * slot-0 color for the by-transform source — are packed to the escape
 * set's values; everything descent-specific (inverse maps, sector sweep,
 * lenses, grid) is reset to inert, and no grid is ever uploaded for this
 * mode (the empty-space chain's validity argument is IFS-specific).
 *
 * TWO frozen slots carry escape meanings rather than inert ones, both
 * because they mean exactly the same thing here as they do for a descent:
 * `uMapCount` is the LINK COUNT the cycle wraps at, and
 * `uSymOrder`/`uSymPlane` are the query-space wedge fold's own order and
 * plane (never the descent's sector sweep, whose `uSymStep` pair stays
 * inert). Throws past {@link SURFACE_MAX_MAPS} links — the caller gates on
 * the active-map count first (main.ts's eligibility arm), exactly as the
 * IFS packer's cap is gated, so reaching the throw is a bug.
 */
/**
 * Push the shape trap's LIVE uniforms — `resolveShapeTrap`'s pose/mode
 * fields, the half of the wire that moves without a recompile (the baked
 * half — shape + normalizer — rides the fragment source, so a SPEC change
 * goes through {@link setEscapeSystem}/{@link setBulbSystem} instead).
 * scene.ts calls this on every trap pose/threshold/fade edit.
 */
export function setSurfaceShapeTrapUniforms(
  material: THREE.ShaderMaterial,
  rt: ResolvedShapeTrap,
): void {
  const u = material.uniforms;
  const m = rt.invRot;
  (u.uTrapInvRot.value as THREE.Matrix3).set(
    m[0],
    m[1],
    m[2],
    m[3],
    m[4],
    m[5],
    m[6],
    m[7],
    m[8],
  );
  (u.uTrapPose.value as THREE.Vector4).set(
    rt.position[0],
    rt.position[1],
    rt.position[2],
    rt.invScale,
  );
  (u.uTrapParams.value as THREE.Vector4).set(rt.mode, rt.threshold, rt.fade, 0);
  (u.uTrapGeometryLevels.value as THREE.Vector2).set(
    Math.min(SHAPE_TRAP_GEOMETRY_LEVEL_MAX, rt.geometryLevelMin),
    Math.min(SHAPE_TRAP_GEOMETRY_LEVEL_MAX, rt.geometryLevelMax),
  );
}

/** The trap SPEC a material's compiled program bakes, recovered from the
 * install key — what lets the orthogonal recompose sites (balloon, floor,
 * materials) thread the trap through a rebuild they trigger mid-session,
 * exactly as they thread every define. JSON round-trips f64 exactly, so
 * the re-baked constants are the installed ones to the bit. */
function materialTrapSpec(material: THREE.ShaderMaterial): ShapeSpec | null {
  if (material.defines.SURFACE_SHAPE_TRAP !== 1) return null;
  const key = (material.userData as { surfaceTrapShapeKey?: string | null })
    .surfaceTrapShapeKey;
  return key ? (JSON.parse(key) as ShapeSpec) : null;
}

/** The escape-only resolved geometry arm, threaded through orthogonal
 * recompiles just like the baked trap spec. */
function materialTrapGeometry(material: THREE.ShaderMaterial): number {
  return material.defines.SURFACE_TRAP_GEOMETRY === 1 ? 1 : 0;
}

function materialCondensationSpecs(
  material: THREE.ShaderMaterial,
): ShapeSpec[] | null {
  if (material.defines.SURFACE_CONDENSATION !== 1) return null;
  return (
    (material.userData as { surfaceCondensationShapes?: ShapeSpec[] | null })
      .surfaceCondensationShapes ?? null
  );
}

interface ShapeTrapInstall {
  wantTrap: number;
  wantGeometry: number;
  spec: ShapeSpec | null;
  key: string | null;
  changed: boolean;
  resolved: ResolvedShapeTrap | null;
}

/** The trap half of a forward install, read-only: the rebuild key (the
 * SHAPE bakes into the fragment, so its identity must key the program
 * exactly as a define does) and the resolved live block. */
function resolveShapeTrapInstall(
  material: THREE.ShaderMaterial,
  trap: ShapeTrap | null,
): ShapeTrapInstall {
  const spec = trap ? trap.shape : null;
  const key = spec ? JSON.stringify(spec) : null;
  const data = material.userData as { surfaceTrapShapeKey?: string | null };
  const resolved = trap ? resolveShapeTrap(trap) : null;
  return {
    wantTrap: resolved ? 1 : 0,
    wantGeometry: resolved?.geometry ? 1 : 0,
    spec,
    key,
    changed: (data.surfaceTrapShapeKey ?? null) !== key,
    resolved,
  };
}

/** Store the trap's rebuild key and push its live uniforms. Shared by the
 * two forward installers so neither can drift. */
function applyShapeTrapInstall(
  material: THREE.ShaderMaterial,
  install: ShapeTrapInstall,
): void {
  (
    material.userData as { surfaceTrapShapeKey?: string | null }
  ).surfaceTrapShapeKey = install.key;
  if (install.resolved) setSurfaceShapeTrapUniforms(material, install.resolved);
}

/**
 * Whether a forward-orbit install regenerates the program, and why — the
 * first difference between what `arm` compiles for this post set, trap and
 * tiling and what the material holds. READ-ONLY and shared by both forward
 * packers ({@link setEscapeSystem}, {@link setBulbSystem}) and their
 * continuous-motion retargets, so a retarget can never relink by surprise.
 * The Mandelbulb's arm carries no posts and no trap geometry, so it asks
 * for neither.
 */
function forwardSystemRebuild(
  material: THREE.ShaderMaterial,
  arm: "escape" | "bulb",
  wantPost: 0 | 1,
  trap: ShapeTrapInstall,
  tiling: ResolvedTiling | null,
): string | null {
  const d = material.defines;
  const onArm =
    arm === "escape"
      ? d.SURFACE_ESCAPE === 1 && d.SURFACE_BULB === 0
      : d.SURFACE_BULB === 1 && d.SURFACE_ESCAPE === 0;
  const wantGeometry = arm === "escape" ? trap.wantGeometry : 0;
  const flips: [boolean, string][] = [
    [!onArm, `the material is not on the ${arm} arm`],
    [
      d.SURFACE_FOLDS !== 0 ||
        d.SURFACE_FOLD_LENS !== 0 ||
        d.SURFACE_SCHEDULE === 1 ||
        d.SURFACE_CHAOS === 1 ||
        d.SURFACE_HIDDEN === 1 ||
        d.SURFACE_CONDENSATION !== 0,
      "a descent arm is still compiled",
    ],
    [
      d.SURFACE_SPHERE_INVERSION === 1 ||
        d.SURFACE_MENGER !== 0 ||
        d.SURFACE_SPHAIRA !== 0,
      "the material is on a subject-family arm",
    ],
    [
      (d.SURFACE_POST === 1 ? 1 : 0) !== wantPost ||
        surfacePostBlockAttached(material) !== (wantPost === 1),
      "a post-affine appears or goes",
    ],
    [
      d.SURFACE_SHAPE_TRAP !== trap.wantTrap ||
        materialTrapGeometry(material) !== wantGeometry ||
        trap.changed,
      "the shape trap changes",
    ],
    [
      surfaceTilingWouldChange(material, tiling),
      "the tiling's kind or clip changes",
    ],
    [d.SURFACE_OPTICS === 1, "a stale optics gate must clear"],
  ];
  return flips.find(([flipped]) => flipped)?.[1] ?? null;
}

/** {@link forwardSystemRebuild} for an escape-time chain. */
export function escapeSystemRebuild(
  material: THREE.ShaderMaterial,
  de: EscapeDE,
  trap: ShapeTrap | null,
  tiling: ResolvedTiling | null,
): string | null {
  return forwardSystemRebuild(
    material,
    "escape",
    escapeSystemWantPost(de),
    resolveShapeTrapInstall(material, trap),
    tiling,
  );
}

/** {@link forwardSystemRebuild} for the Mandelbulb. */
export function bulbSystemRebuild(
  material: THREE.ShaderMaterial,
  trap: ShapeTrap | null,
  tiling: ResolvedTiling | null,
): string | null {
  return forwardSystemRebuild(
    material,
    "bulb",
    0,
    resolveShapeTrapInstall(material, trap),
    tiling,
  );
}

/** {@link retargetSurfaceSystem}'s escape-time twin: exactly
 * {@link setEscapeSystem} when the chain keeps the installed program, else
 * why not, with the material untouched. */
export function retargetEscapeSystem(
  material: THREE.ShaderMaterial,
  de: EscapeDE,
  color: Vec3,
  trap: ShapeTrap | null = null,
  tiling: ResolvedTiling | null = null,
): string | null {
  const refused = escapeSystemRebuild(material, de, trap, tiling);
  if (refused !== null) return refused;
  setEscapeSystem(material, de, color, trap, tiling);
  return null;
}

/** {@link retargetSurfaceSystem}'s Mandelbulb twin: exactly
 * {@link setBulbSystem} when the bulb keeps the installed program, else
 * why not, with the material untouched. */
export function retargetBulbSystem(
  material: THREE.ShaderMaterial,
  de: BulbDE,
  color: Vec3,
  trap: ShapeTrap | null = null,
  tiling: ResolvedTiling | null = null,
): string | null {
  const refused = bulbSystemRebuild(material, trap, tiling);
  if (refused !== null) return refused;
  setBulbSystem(material, de, color, trap, tiling);
  return null;
}

export function setEscapeSystem(
  material: THREE.ShaderMaterial,
  de: EscapeDE,
  color: Vec3,
  trap: ShapeTrap | null = null,
  tiling: ResolvedTiling | null = null,
): void {
  if (de.links.length > SURFACE_MAX_MAPS) {
    throw new RangeError(
      `escape DE has ${de.links.length} links, but the material carries at most ${SURFACE_MAX_MAPS}`,
    );
  }
  // Decide BEFORE anything installs: the rule reads the tiling key, the
  // post attachment and the trap key, which the installs below overwrite.
  const wantPost = de.links.some((link) => link.postM !== null) ? 1 : 0;
  const trapInstall = resolveShapeTrapInstall(material, trap);
  const rebuild = forwardSystemRebuild(
    material,
    "escape",
    wantPost,
    trapInstall,
    tiling,
  );
  installSurfaceTiling(material, tiling, false, de.boundingRadius);
  setSurfaceGrid(material, null);
  const u = material.uniforms;
  const posts = surfacePostBuffers.get(material);
  if (!posts) {
    throw new TypeError(
      "surface material has no post block — build it with createSurfaceMaterial",
    );
  }
  const escM = u.uEscM.value as THREE.Matrix3[];
  const escT = u.uEscT.value as THREE.Vector3[];
  const escParams = u.uEscParams.value as THREE.Vector4[];
  const escRadii = u.uEscRadii.value as THREE.Vector4[];
  de.links.forEach((link, i) => {
    const m = link.m;
    escM[i].set(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8]);
    escT[i].set(...link.t);
    escParams[i].set(link.kind, link.w, link.derivGrowth, 0);
    // This LINK's own fold lengths — the squares EscapeLink already keeps,
    // so the wire transfers the oracle's numbers rather than recomputing
    // them. A chain may hold a different apparatus per link, which is why
    // this is per-slot.
    escRadii[i].set(link.minRadius2, link.fixedRadius2, link.boxLimit, 0);
    // The link's own POST-AFFINE, read FORWARD. The homogeneous UBO slot
    // carries matrix and translation without consuming default uniforms.
    writeSurfacePostSlot(posts, i, link.postM, link.postT);
  });
  installSurfacePostBlock(material, wantPost === 1);
  (u.uMapColor.value as THREE.Vector3[])[0].set(...color);
  (u.uTrapIndex.value as number[])[0] = 0;
  u.uMapCount.value = de.links.length;
  // The chain's estimate form — one number per CHAIN, resolved by the
  // oracle so the six mirrors cannot each decide it differently.
  u.uEscLogForm.value = de.logEstimate ? 1 : 0;
  // The chain twist — rows + offset + on-flag, one set per CHAIN. Null
  // fills identity/zero rows with flag 0 (never an uninitialized word);
  // flag 0 runs the bodies' untwisted lines verbatim.
  u.uEscTwist.value = de.twistM !== null ? 1 : 0;
  const twistM = de.twistM;
  const twistRows =
    twistM !== null
      ? [
          twistM[0],
          twistM[1],
          twistM[2],
          twistM[3],
          twistM[4],
          twistM[5],
          twistM[6],
          twistM[7],
          twistM[8],
        ]
      : [1, 0, 0, 0, 1, 0, 0, 0, 1];
  (u.uEscTwistM.value as THREE.Matrix3).set(
    twistRows[0],
    twistRows[1],
    twistRows[2],
    twistRows[3],
    twistRows[4],
    twistRows[5],
    twistRows[6],
    twistRows[7],
    twistRows[8],
  );
  const twistB = de.twistB;
  (u.uEscTwistB.value as THREE.Vector3).set(
    twistB !== null ? twistB[0] : 0,
    twistB !== null ? twistB[1] : 0,
    twistB !== null ? twistB[2] : 0,
  );
  u.uSymOrder.value = de.symmetryOrder;
  u.uSymPlane.value = SYM_PLANE_CODE[de.symmetryPlane];
  (u.uSymStep.value as THREE.Vector2).set(1, 0);
  u.uBoundingRadius.value = de.boundingRadius;
  // Escape's pattern frame is origin-anchored. Reset the shared IFS center
  // now so a later pattern-enabled shade variant cannot inherit the previous
  // system's fitted ball center when render families switch in place.
  (u.uBoundCenter.value as THREE.Vector3).set(0, 0, 0);
  // The per-step ORBIT BAILOUT — ESCAPE_TIME_RADIUS, the constant the
  // set is defined by. The descent uploaders pack their own outer-sphere
  // 2R into this same slot; the escape session's value body reads it as
  // the bailout, which must NOT be the twist-grown marching ball
  // (escape-de.ts's MARCHING BALL paragraph — the WGSL escape packer's
  // identical decision).
  u.uEscapeRadius.value = ESCAPE_TIME_RADIUS;
  u.uMaxDepth.value = ESCAPE_TIME_ITERATIONS;
  u.uStepScale.value = ESCAPE_STEP_SCALE;
  u.uVisibleRadius.value = de.boundingRadius;
  (u.uFinalInvM.value as THREE.Matrix3).identity();
  (u.uFinalInvT.value as THREE.Vector3).set(0, 0, 0);
  u.uFinalSigmaMin.value = 1;
  (u.uLensParams.value as THREE.Vector4).set(0, 1, 1, 1);
  (u.uLensInvM.value as THREE.Matrix3).identity();
  (u.uLensInvT.value as THREE.Vector3).set(0, 0, 0);
  // Preserve the balloon flag exactly like setSurfaceSystem:
  // balloon-over-escape is a supported wrap. The ground plane is
  // preserved the same way — the classic Mandelbox floor is exactly an
  // escape session's look — and so is the finish (the head link's, here).
  const balloon = material.defines.SURFACE_BALLOON === 1 ? 1 : 0;
  const plane = material.defines.SURFACE_GROUND_PLANE === 1 ? 1 : 0;
  const finish = material.defines.SURFACE_FINISH === 1 ? 1 : 0;
  const pattern = material.defines.SURFACE_PATTERN === 1 ? 1 : 0;
  // A stale optics define cannot survive a swap onto a forward arm — the
  // resolver refuses the pair, and the forward families' wire admits no
  // optics anyway. forwardSystemRebuild counts it as a rebuild, which
  // clears it and never re-establishes it (setSurfaceMaterials owns the
  // flip). A trap SPEC swap at the same define state still bakes a
  // different shape body — the trap key catches what the defines cannot.
  applyShapeTrapInstall(material, trapInstall);
  setSurfaceShapeMeshSdf(material, trapInstall.spec ? [trapInstall.spec] : []);
  if (rebuild !== null) {
    material.defines.SURFACE_ESCAPE = 1;
    // The two forward-orbit variants are exclusive: a previous Mandelbulb
    // session must hand the bodies back here too.
    material.defines.SURFACE_BULB = 0;
    // A previous subject-family session hands its arm back with the rest.
    material.defines.SURFACE_MENGER = 0;
    material.defines.SURFACE_SPHAIRA = 0;
    // A previous sphere-inversion session hands the bodies back too.
    delete material.defines.SURFACE_SPHERE_INVERSION;
    installSphereInversionBlock(material, false);
    delete material.defines.SURFACE_OPTICS;
    if (wantPost) material.defines.SURFACE_POST = 1;
    else delete material.defines.SURFACE_POST;
    material.defines.SURFACE_FOLDS = 0;
    material.defines.SURFACE_FOLD_LENS = 0;
    delete material.defines.SURFACE_SCHEDULE;
    delete material.defines.SURFACE_CHAOS;
    delete material.defines.SURFACE_HIDDEN;
    u.uScheduleCount.value = 0;
    u.uScheduleDepth.value = 0;
    material.defines.SURFACE_SHAPE_TRAP = trapInstall.wantTrap;
    if (trapInstall.wantGeometry) material.defines.SURFACE_TRAP_GEOMETRY = 1;
    else delete material.defines.SURFACE_TRAP_GEOMETRY;
    material.defines.SURFACE_CONDENSATION = 0;
    u.uCondCount.value = 0;
    (
      material.userData as {
        surfaceCondensationShapeKey?: string | null;
        surfaceCondensationShapes?: ShapeSpec[] | null;
      }
    ).surfaceCondensationShapeKey = null;
    (
      material.userData as { surfaceCondensationShapes?: ShapeSpec[] | null }
    ).surfaceCondensationShapes = null;
    material.fragmentShader = surfaceFragmentFor(
      1,
      0,
      balloon,
      plane,
      0,
      finish,
      pattern,
      undefined,
      trapInstall.spec,
      null,
      false,
      trapInstall.wantGeometry,
      0,
      0,
      tiling,
      wantPost,
      material.defines.SURFACE_LIGHTING === 1 ? 1 : 0,
      0, // sphereInversion — handed back above (forward arms refuse it)
      0, // optics — the forward arms refuse the transport
    );
    material.needsUpdate = true;
  }
}

/**
 * Pack a {@link BulbDE} and flip the material onto the Mandelbulb variant
 * — {@link setEscapeSystem}'s twin one formula over. The IFS-side uniforms
 * the shared marcher still reads — bounding/visible radii, uMaxDepth (the
 * iteration budget the preview tier clamps through previewMaxDepth), step
 * scale, slot-0 color for the by-transform source — are packed to the bulb
 * set's values; everything descent-specific (maps, symmetry, lenses, grid)
 * is reset to inert, and no grid is ever uploaded for this mode (the
 * empty-space chain's validity argument is IFS-specific). Note the ONE
 * asymmetry against the escape packer: the ORBIT's bailout ball and the
 * QUERY-space marching ball are different numbers here, so uBoundingRadius
 * takes the latter and the bailout rides uBulbParams.y.
 */
export function setBulbSystem(
  material: THREE.ShaderMaterial,
  de: BulbDE,
  color: Vec3,
  trap: ShapeTrap | null = null,
  tiling: ResolvedTiling | null = null,
): void {
  // Decide BEFORE anything installs (setEscapeSystem's order).
  const trapInstall = resolveShapeTrapInstall(material, trap);
  const rebuild = forwardSystemRebuild(
    material,
    "bulb",
    0,
    trapInstall,
    tiling,
  );
  installSurfaceTiling(material, tiling, false, de.boundingRadius);
  installSurfacePostBlock(material, false);
  setSurfaceGrid(material, null);
  const u = material.uniforms;
  const m = de.m;
  (u.uBulbM.value as THREE.Matrix3).set(
    m[0],
    m[1],
    m[2],
    m[3],
    m[4],
    m[5],
    m[6],
    m[7],
    m[8],
  );
  (u.uBulbT.value as THREE.Vector3).set(...de.t);
  (u.uBulbParams.value as THREE.Vector4).set(
    de.sigmaMax,
    de.bailout,
    de.twistStepM !== null && de.twistStepC !== null ? 1 : 0,
    0,
  );
  // The chain twist's composed step affine (bulb-de.ts's CHAIN TWIST
  // paragraph), uploaded and RESET like the escape arm's uEscTwist trio —
  // a live twist must never outlive its system.
  if (de.twistStepM !== null && de.twistStepC !== null) {
    (u.uBulbTwistM.value as THREE.Matrix3).set(
      de.twistStepM[0],
      de.twistStepM[1],
      de.twistStepM[2],
      de.twistStepM[3],
      de.twistStepM[4],
      de.twistStepM[5],
      de.twistStepM[6],
      de.twistStepM[7],
      de.twistStepM[8],
    );
    (u.uBulbTwistC.value as THREE.Vector3).set(...de.twistStepC);
  } else {
    (u.uBulbTwistM.value as THREE.Matrix3).identity();
    (u.uBulbTwistC.value as THREE.Vector3).set(0, 0, 0);
  }
  (u.uMapColor.value as THREE.Vector3[])[0].set(...color);
  (u.uTrapIndex.value as number[])[0] = 0;
  u.uMapCount.value = 1;
  u.uSymOrder.value = 1;
  u.uSymPlane.value = 1;
  (u.uSymStep.value as THREE.Vector2).set(1, 0);
  u.uBoundingRadius.value = de.boundingRadius;
  // Bulb query/object space is origin-anchored; see the escape twin above.
  (u.uBoundCenter.value as THREE.Vector3).set(0, 0, 0);
  u.uEscapeRadius.value = de.boundingRadius * 2;
  u.uMaxDepth.value = BULB_ITERATIONS;
  u.uStepScale.value = BULB_STEP_SCALE;
  u.uVisibleRadius.value = de.boundingRadius;
  (u.uFinalInvM.value as THREE.Matrix3).identity();
  (u.uFinalInvT.value as THREE.Vector3).set(0, 0, 0);
  u.uFinalSigmaMin.value = 1;
  (u.uLensParams.value as THREE.Vector4).set(0, 1, 1, 1);
  (u.uLensInvM.value as THREE.Matrix3).identity();
  (u.uLensInvT.value as THREE.Vector3).set(0, 0, 0);
  // Preserve the balloon, ground-plane and finish flags exactly like
  // setEscapeSystem — orthogonal session state their own setters own.
  const balloon = material.defines.SURFACE_BALLOON === 1 ? 1 : 0;
  const plane = material.defines.SURFACE_GROUND_PLANE === 1 ? 1 : 0;
  const finish = material.defines.SURFACE_FINISH === 1 ? 1 : 0;
  const pattern = material.defines.SURFACE_PATTERN === 1 ? 1 : 0;
  // A stale optics define cannot survive a swap onto a forward arm — see
  // setEscapeSystem's note.
  applyShapeTrapInstall(material, trapInstall);
  setSurfaceShapeMeshSdf(material, trapInstall.spec ? [trapInstall.spec] : []);
  if (rebuild !== null) {
    material.defines.SURFACE_BULB = 1;
    material.defines.SURFACE_ESCAPE = 0;
    // A previous subject-family session hands its arm back with the rest.
    material.defines.SURFACE_MENGER = 0;
    material.defines.SURFACE_SPHAIRA = 0;
    // A previous sphere-inversion session hands the bodies back too.
    delete material.defines.SURFACE_SPHERE_INVERSION;
    installSphereInversionBlock(material, false);
    delete material.defines.SURFACE_OPTICS;
    delete material.defines.SURFACE_POST;
    material.defines.SURFACE_FOLDS = 0;
    material.defines.SURFACE_FOLD_LENS = 0;
    delete material.defines.SURFACE_SCHEDULE;
    delete material.defines.SURFACE_CHAOS;
    delete material.defines.SURFACE_HIDDEN;
    u.uScheduleCount.value = 0;
    u.uScheduleDepth.value = 0;
    material.defines.SURFACE_SHAPE_TRAP = trapInstall.wantTrap;
    // Shape geometry is escape-only. A direct bulb install can still carry
    // the color trap, but never compiles or preserves the geometry arm.
    delete material.defines.SURFACE_TRAP_GEOMETRY;
    material.defines.SURFACE_CONDENSATION = 0;
    u.uCondCount.value = 0;
    (
      material.userData as {
        surfaceCondensationShapeKey?: string | null;
        surfaceCondensationShapes?: ShapeSpec[] | null;
      }
    ).surfaceCondensationShapeKey = null;
    (
      material.userData as { surfaceCondensationShapes?: ShapeSpec[] | null }
    ).surfaceCondensationShapes = null;
    material.fragmentShader = surfaceFragmentFor(
      0,
      0,
      balloon,
      plane,
      1,
      finish,
      pattern,
      undefined,
      trapInstall.spec,
      null,
      false,
      0,
      0,
      0,
      tiling,
      0,
      material.defines.SURFACE_LIGHTING === 1 ? 1 : 0,
      0, // sphereInversion — handed back above (forward arms refuse it)
      0, // optics — the forward arms refuse the transport
    );
    material.needsUpdate = true;
  }
}

/**
 * Whether a Menger-carve install regenerates the program, and why: the
 * carve's {@link forwardSystemRebuild}. READ-ONLY and shared by
 * {@link setMengerSystem} and {@link retargetMengerSystem}, so a retarget
 * can never relink by surprise. It reads no DE: the twist and the levels
 * are uniforms, so any carve fits a material already on the arm. A stale
 * optics define cannot survive a swap onto it (setEscapeSystem's note).
 */
export function mengerSystemRebuild(
  material: THREE.ShaderMaterial,
): string | null {
  const d = material.defines;
  const flips: [boolean, string][] = [
    [d.SURFACE_MENGER !== 1, "the material is not on the Menger carve arm"],
    [
      d.SURFACE_ESCAPE !== 0 ||
        d.SURFACE_BULB !== 0 ||
        d.SURFACE_SPHERE_INVERSION === 1,
      "another family's arm is still compiled",
    ],
    [
      d.SURFACE_FOLDS !== 0 ||
        d.SURFACE_FOLD_LENS !== 0 ||
        d.SURFACE_SCHEDULE === 1 ||
        d.SURFACE_CHAOS === 1 ||
        d.SURFACE_HIDDEN === 1 ||
        d.SURFACE_CONDENSATION !== 0,
      "a descent arm is still compiled",
    ],
    [
      d.SURFACE_POST === 1 || surfacePostBlockAttached(material),
      "a post-affine goes",
    ],
    [
      d.SURFACE_SHAPE_TRAP !== 0 || materialTrapGeometry(material) !== 0,
      "the shape trap goes",
    ],
    [d.SURFACE_OPTICS === 1, "a stale optics gate must clear"],
  ];
  return flips.find(([flipped]) => flipped)?.[1] ?? null;
}

/** {@link retargetSurfaceSystem}'s Menger-carve twin: exactly
 * {@link setMengerSystem} when the material is already on the carve's
 * program, else why not, with the material untouched. */
export function retargetMengerSystem(
  material: THREE.ShaderMaterial,
  de: MengerDE,
  color: Vec3,
): string | null {
  const refused = mengerSystemRebuild(material);
  if (refused !== null) return refused;
  setMengerSystem(material, de, color);
  return null;
}

/**
 * Pack a {@link MengerDE} and flip the material onto the MENGER variant —
 * the forward packers' twin one family over. The IFS-side uniforms the
 * shared marcher still reads — bounding/visible radii, uMaxDepth (the LEVEL
 * budget the preview tier clamps through previewMaxDepth), step scale, slot-0
 * color — are packed to the menger set's values; everything descent-specific
 * (maps, symmetry, lenses, grid) is reset to inert, and no grid is ever
 * uploaded for this mode (the empty-space chain's validity argument is
 * IFS-specific). The construction's twist rides uMenM/uMenB; the flag lane
 * reads 0 exactly when the resolved twist is trivial (the classic sponge) —
 * the packer's own rule one render mode over. The shape trap is REFUSED
 * (no accumulator covers the carve) and forced off; the menger route's own
 * trap channel is the hit-info's winning-level fraction, a color only.
 */
export function setMengerSystem(
  material: THREE.ShaderMaterial,
  de: MengerDE,
  color: Vec3,
): void {
  // Decide BEFORE anything installs: the rule reads the post attachment,
  // which the installs below overwrite.
  const rebuild = mengerSystemRebuild(material);
  installSurfaceTiling(material, null, false, de.boundingRadius);
  installSurfacePostBlock(material, false);
  setSurfaceGrid(material, null);
  const u = material.uniforms;
  const m = de.twistM;
  (u.uMenM.value as THREE.Matrix3).set(
    m[0],
    m[1],
    m[2],
    m[3],
    m[4],
    m[5],
    m[6],
    m[7],
    m[8],
  );
  (u.uMenB.value as THREE.Vector3).set(...de.twistB);
  // The flag lane, 0 exactly when the twist is trivial (the classic
  // sponge) — the WGSL packer's own trivialTwist rule.
  const trivialTwist =
    m[0] === 1 &&
    m[1] === 0 &&
    m[2] === 0 &&
    m[3] === 0 &&
    m[4] === 1 &&
    m[5] === 0 &&
    m[6] === 0 &&
    m[7] === 0 &&
    m[8] === 1 &&
    de.twistB[0] === 0 &&
    de.twistB[1] === 0 &&
    de.twistB[2] === 0;
  (u.uMenParams.value as THREE.Vector4).set(
    de.levels,
    trivialTwist ? 0 : 1,
    0,
    0,
  );
  (u.uMapColor.value as THREE.Vector3[])[0].set(...color);
  (u.uTrapIndex.value as number[])[0] = 0;
  u.uMapCount.value = 1;
  u.uSymOrder.value = 1;
  u.uSymPlane.value = 1;
  (u.uSymStep.value as THREE.Vector2).set(1, 0);
  u.uBoundingRadius.value = de.boundingRadius;
  // Carve space is origin-anchored; see the escape twin above.
  (u.uBoundCenter.value as THREE.Vector3).set(0, 0, 0);
  u.uEscapeRadius.value = de.boundingRadius * 2;
  u.uMaxDepth.value = de.levels;
  u.uStepScale.value = MENGER_STEP_SCALE;
  u.uVisibleRadius.value = de.visibleBoundingRadius;
  (u.uFinalInvM.value as THREE.Matrix3).identity();
  (u.uFinalInvT.value as THREE.Vector3).set(0, 0, 0);
  u.uFinalSigmaMin.value = 1;
  (u.uLensParams.value as THREE.Vector4).set(0, 1, 1, 1);
  (u.uLensInvM.value as THREE.Matrix3).identity();
  (u.uLensInvT.value as THREE.Vector3).set(0, 0, 0);
  // Preserve the balloon, ground-plane and finish flags exactly like
  // setEscapeSystem — orthogonal session state their own setters own.
  const balloon = material.defines.SURFACE_BALLOON === 1 ? 1 : 0;
  const plane = material.defines.SURFACE_GROUND_PLANE === 1 ? 1 : 0;
  const finish = material.defines.SURFACE_FINISH === 1 ? 1 : 0;
  const pattern = material.defines.SURFACE_PATTERN === 1 ? 1 : 0;
  setSurfaceShapeMeshSdf(material, []);
  if (rebuild !== null) {
    material.defines.SURFACE_MENGER = 1;
    material.defines.SURFACE_ESCAPE = 0;
    material.defines.SURFACE_BULB = 0;
    // A previous sphairahedron session hands its arm back — the sibling
    // subject define this setter's condition cannot see (MENGER is already
    // 1 there, so the condition must not depend on it).
    material.defines.SURFACE_SPHAIRA = 0;
    // A previous sphere-inversion session hands the bodies back too.
    delete material.defines.SURFACE_SPHERE_INVERSION;
    installSphereInversionBlock(material, false);
    delete material.defines.SURFACE_OPTICS;
    delete material.defines.SURFACE_POST;
    material.defines.SURFACE_FOLDS = 0;
    material.defines.SURFACE_FOLD_LENS = 0;
    delete material.defines.SURFACE_SCHEDULE;
    delete material.defines.SURFACE_CHAOS;
    delete material.defines.SURFACE_HIDDEN;
    u.uScheduleCount.value = 0;
    u.uScheduleDepth.value = 0;
    // The trap is refused: forced off whatever the document carries — the
    // call site's route already refused it at the gate.
    material.defines.SURFACE_SHAPE_TRAP = 0;
    delete material.defines.SURFACE_TRAP_GEOMETRY;
    material.defines.SURFACE_CONDENSATION = 0;
    u.uCondCount.value = 0;
    (
      material.userData as {
        surfaceCondensationShapeKey?: string | null;
        surfaceCondensationShapes?: ShapeSpec[] | null;
      }
    ).surfaceCondensationShapeKey = null;
    (
      material.userData as { surfaceCondensationShapes?: ShapeSpec[] | null }
    ).surfaceCondensationShapes = null;
    material.fragmentShader = surfaceFragmentFor(
      0,
      0,
      balloon,
      plane,
      0,
      finish,
      pattern,
      undefined,
      null,
      null,
      false,
      0,
      0,
      0,
      null,
      0,
      material.defines.SURFACE_LIGHTING === 1 ? 1 : 0,
      0, // sphereInversion — handed back above
      0, // optics — the carve arm refuses the transport
      0, // opticsBackend
      false, // slabCapable
      1, // menger
    );
    material.needsUpdate = true;
  }
}

/** The GLSL sphaira arm's per-table caps — every shipped construction
 * fits (4-6 faces, 5-7 terms, 1 piece); a construction past them is
 * COMPUTE-ONLY (`sphairahedronFragmentArmLimit`, the sphere-inversion
 * family's per-construction limit discipline — asked, never assumed from
 * the dimension). */
export const SURFACE_SPHAIRA_MAX_FACES = 6;
export const SURFACE_SPHAIRA_MAX_TERMS = 8;
export const SURFACE_SPHAIRA_MAX_PIECES = 2;

/**
 * The ONE routing answer the sphaira fragment arm turns on: null when the
 * WebGL tracer can draw this construction, else the cap it past — the
 * subject phrase the gate names and the routing seam reads, exactly
 * `sphereInversionComputeOnlySubject`'s discipline (a per-dimension "3D
 * always has an arm" would be true by coincidence, and one construction
 * past a cap would throw a RangeError into a render that had already been
 * promised).
 */
export function sphairahedronFragmentArmLimit(de: {
  faceCount: number;
  termCount: number;
  pieceCount: number;
}): "faces" | "terms" | "pieces" | null {
  if (de.faceCount > SURFACE_SPHAIRA_MAX_FACES) return "faces";
  if (de.termCount > SURFACE_SPHAIRA_MAX_TERMS) return "terms";
  if (de.pieceCount > SURFACE_SPHAIRA_MAX_PIECES) return "pieces";
  return null;
}

/**
 * Pack a {@link SphairahedronDE} and flip the material onto the SPHAIRA
 * variant — {@link setMengerSystem}'s twin one family over. The tables
 * are `packSphairaGpuTables`' wire unchanged (the WGSL core's binding 1,
 * which the bench legs pin to the CPU oracle), the counts word mirrors
 * the WGSL params variant block, and `colors` is one sRGB colour per
 * FOLD FACE — the hit-info's last-move-face attribution (the compute
 * wire's slot rule; each slot's trap coordinate is its face index over
 * faceCount − 1, computed here so the two tracers cannot drift). The
 * descent's shared uniforms are packed inert with the construction's
 * framing ball as both marching and visible sphere and step scale 1 (the
 * fudge IS the damping). Throws past the block's caps
 * ({@link sphairahedronFragmentArmLimit}) and for a colour count that is
 * not one per face.
 *
 * Ground plane and finish defines are preserved; the balloon, pattern and
 * optics defines are dropped (the fold refuses all three). Neither is
 * session state this arm can carry.
 */
export function setSphairahedronSystem(
  material: THREE.ShaderMaterial,
  de: SphairahedronDE,
  colors: readonly Vec3[],
): void {
  const limit = sphairahedronFragmentArmLimit({
    faceCount: de.faceCount,
    termCount: de.termCount,
    pieceCount: de.pieceCount,
  });
  if (limit !== null) {
    throw new RangeError(
      `sphairahedron construction (${de.faceCount} faces, ${de.termCount} terms, ${de.pieceCount} pieces) does not fit the 3D fragment arm: past the ${limit} cap`,
    );
  }
  if (colors.length !== de.faceCount) {
    throw new RangeError(
      `sphairahedron fold needs ${de.faceCount} face colours, got ${colors.length}`,
    );
  }
  installSurfaceTiling(material, null, false, de.boundingRadius);
  const postBlockChanged = installSurfacePostBlock(material, false);
  setSurfaceGrid(material, null);
  const u = material.uniforms;
  // The tables: packSphairaGpuTables' wire, vec4 pair per face/term and
  // the piece table at the tail — the kernel's binding 1, one layout
  // contract.
  const table = packSphairaGpuTables(de);
  const faceUniforms = u.uSphFaces.value as THREE.Vector4[];
  const termUniforms = u.uSphTerms.value as THREE.Vector4[];
  const pieceUniforms = u.uSphPieces.value as THREE.Vector4[];
  const facesVec4s = de.faceCount * 2;
  for (let i = 0; i < faceUniforms.length; i++) {
    const o = i * 4;
    if (i < facesVec4s) {
      faceUniforms[i].set(table[o], table[o + 1], table[o + 2], table[o + 3]);
    } else {
      faceUniforms[i].set(0, 0, 0, 0);
    }
  }
  const termsVec4s = de.termCount * 2;
  for (let i = 0; i < termUniforms.length; i++) {
    const o = (facesVec4s + i) * 4;
    if (i < termsVec4s) {
      termUniforms[i].set(table[o], table[o + 1], table[o + 2], table[o + 3]);
    } else {
      termUniforms[i].set(0, 0, 0, 0);
    }
  }
  for (let pi = 0; pi < pieceUniforms.length; pi++) {
    const o = (facesVec4s + termsVec4s + pi) * 4;
    if (pi < de.pieceCount) {
      pieceUniforms[pi].set(table[o], table[o + 1], table[o + 2], table[o + 3]);
    } else {
      pieceUniforms[pi].set(0, 0, 0, 0);
    }
  }
  (u.uSphParams.value as THREE.Vector4).set(
    de.faceCount,
    de.termCount,
    de.pieceCount,
    0,
  );
  const colorsArray = u.uMapColor.value as THREE.Vector3[];
  colors.forEach((c, i) => colorsArray[i].set(c[0], c[1], c[2]));
  const denom = Math.max(1, de.faceCount - 1);
  const trapArray = u.uTrapIndex.value as number[];
  for (let i = 0; i < de.faceCount; i++) trapArray[i] = i / denom;
  u.uMapCount.value = de.faceCount;
  u.uSymOrder.value = 1;
  u.uSymPlane.value = 1;
  (u.uSymStep.value as THREE.Vector2).set(1, 0);
  u.uBoundingRadius.value = de.boundingRadius;
  (u.uBoundCenter.value as THREE.Vector3).set(
    de.boundCenter[0],
    de.boundCenter[1],
    de.boundCenter[2],
  );
  u.uEscapeRadius.value = de.boundingRadius * 2;
  // Inert: the fold's pass cap is BAKED (a numerical guard, never an
  // object parameter — the preview tier's clamp would make far queries
  // decision-unreliable), so the slot carries the full cap for display
  // consistency and the body never reads it.
  u.uMaxDepth.value = SPHAIRAHEDRON_FOLD_CAP;
  u.uStepScale.value = SPHAIRAHEDRON_STEP_SCALE;
  u.uVisibleRadius.value = de.visibleBoundingRadius;
  (u.uFinalInvM.value as THREE.Matrix3).identity();
  (u.uFinalInvT.value as THREE.Vector3).set(0, 0, 0);
  u.uFinalSigmaMin.value = 1;
  (u.uLensParams.value as THREE.Vector4).set(0, 1, 1, 1);
  (u.uLensInvM.value as THREE.Matrix3).identity();
  (u.uLensInvT.value as THREE.Vector3).set(0, 0, 0);
  // Preserve the balloon, ground-plane and finish flags exactly like
  // setMengerSystem — orthogonal session state their own setters own.
  const balloon = material.defines.SURFACE_BALLOON === 1 ? 1 : 0;
  const plane = material.defines.SURFACE_GROUND_PLANE === 1 ? 1 : 0;
  const finish = material.defines.SURFACE_FINISH === 1 ? 1 : 0;
  const pattern = material.defines.SURFACE_PATTERN === 1 ? 1 : 0;
  // A stale optics define cannot survive a swap onto the fold arm — see
  // setEscapeSystem's note.
  const opticsStale = material.defines.SURFACE_OPTICS === 1;
  setSurfaceShapeMeshSdf(material, []);
  if (
    material.defines.SURFACE_SPHAIRA !== 1 ||
    material.defines.SURFACE_ESCAPE !== 0 ||
    material.defines.SURFACE_BULB !== 0 ||
    material.defines.SURFACE_MENGER === 1 ||
    material.defines.SURFACE_FOLDS !== 0 ||
    material.defines.SURFACE_SPHERE_INVERSION === 1 ||
    material.defines.SURFACE_FOLD_LENS !== 0 ||
    material.defines.SURFACE_SCHEDULE === 1 ||
    material.defines.SURFACE_CHAOS === 1 ||
    material.defines.SURFACE_HIDDEN === 1 ||
    material.defines.SURFACE_CONDENSATION !== 0 ||
    material.defines.SURFACE_POST === 1 ||
    material.defines.SURFACE_SHAPE_TRAP !== 0 ||
    materialTrapGeometry(material) !== 0 ||
    postBlockChanged ||
    opticsStale
  ) {
    material.defines.SURFACE_SPHAIRA = 1;
    material.defines.SURFACE_ESCAPE = 0;
    material.defines.SURFACE_BULB = 0;
    material.defines.SURFACE_MENGER = 0;
    // A previous sphere-inversion session hands the bodies back too.
    delete material.defines.SURFACE_SPHERE_INVERSION;
    installSphereInversionBlock(material, false);
    delete material.defines.SURFACE_OPTICS;
    delete material.defines.SURFACE_POST;
    material.defines.SURFACE_FOLDS = 0;
    material.defines.SURFACE_FOLD_LENS = 0;
    delete material.defines.SURFACE_SCHEDULE;
    delete material.defines.SURFACE_CHAOS;
    delete material.defines.SURFACE_HIDDEN;
    u.uScheduleCount.value = 0;
    u.uScheduleDepth.value = 0;
    // The trap is refused: forced off whatever the document carries — the
    // call site's route already refused it at the gate.
    material.defines.SURFACE_SHAPE_TRAP = 0;
    delete material.defines.SURFACE_TRAP_GEOMETRY;
    material.defines.SURFACE_CONDENSATION = 0;
    u.uCondCount.value = 0;
    (
      material.userData as {
        surfaceCondensationShapeKey?: string | null;
        surfaceCondensationShapes?: ShapeSpec[] | null;
      }
    ).surfaceCondensationShapeKey = null;
    (
      material.userData as { surfaceCondensationShapes?: ShapeSpec[] | null }
    ).surfaceCondensationShapes = null;
    material.fragmentShader = surfaceFragmentFor(
      0,
      0,
      balloon,
      plane,
      0,
      finish,
      pattern,
      undefined,
      null,
      null,
      false,
      0,
      0,
      0,
      null,
      0,
      material.defines.SURFACE_LIGHTING === 1 ? 1 : 0,
      0, // sphereInversion — handed back above
      0, // optics — the fold arm refuses the transport
      0, // opticsBackend
      false, // slabCapable
      0, // menger
      1, // sphaira
    );
    material.needsUpdate = true;
  }
}
export interface SurfaceBalloonSpec {
  /** The DE ball's center (balloon-de.ts's balloonBall convention). */
  center: Vec3;
  /** MARGINED radius — buildBalloon's divisor
   * (`ball.radius * BALLOON_RHO_MARGIN`). */
  rho: number;
  /** Balloon radius R, in world units (`rMult * ball.radius`). */
  R: number;
  /** March far cap: `BALLOON_FAR_CAP_RHO * raw ball radius`. */
  far: number;
}

/**
 * Pack a 3D sphere-inversion estimator (`buildSphereInversionDE`, or any
 * `buildSphereInversionTables` output) and flip the material onto the
 * SURFACE_SPHERE_INVERSION arm — {@link setBulbSystem}'s shape. The tables
 * are `packSphereInversionGpuTables`' wire unchanged (the WGSL core's
 * binding, which the f32 twin's tests pin to the CPU oracle), the header
 * mirrors the WGSL params header (`(n, s, D, stride)`, `(r, r², pole
 * floor², slack)`, the unit flag), and `colors` is one sRGB colour per
 * generation (`sphereInversionGenerationSlots(D)`). The descent's shared
 * uniforms are packed inert with the origin ball as both marching and
 * visible sphere and step scale 1. Throws for 4D tables, tables past the
 * block's caps ({@link sphereInversionFitsFragmentArm}) and a colour count
 * that is not one per generation.
 *
 * Ground plane, finish and lighting defines are preserved; the balloon is
 * dropped (it never composes with this family) and the pattern define is
 * cleared (refused for this family). Neither is session state this arm can
 * carry.
 */
export function setSphereInversionSystem(
  material: THREE.ShaderMaterial,
  tables: SphereInversionTables,
  colors: readonly Vec3[],
): void {
  if (!sphereInversionFitsFragmentArm(tables)) {
    throw new RangeError(
      `sphere-inversion tables (${tables.dim}D, ${tables.generatorCount} generators, ${tables.seedCount} seed members) do not fit the 3D fragment arm`,
    );
  }
  const slots = sphereInversionGenerationSlots(tables.depth);
  if (colors.length !== slots) {
    throw new RangeError(
      `sphere-inversion depth ${tables.depth} needs ${slots} generation colours, got ${colors.length}`,
    );
  }
  const buffers = surfaceSphereInversionBuffers.get(material);
  if (!buffers) {
    throw new TypeError(
      "surface material has no sphere-inversion block — build it with createSurfaceMaterial",
    );
  }
  if (material.defines.SURFACE_BALLOON === 1) setSurfaceBalloon(material, null);
  const gpu = packSphereInversionGpuTables(tables);
  buffers.table.fill(0);
  buffers.table.set(gpu.data);
  buffers.colors.fill(0);
  colors.forEach((c, g) => buffers.colors.set([c[0], c[1], c[2], 1], g * 4));
  const tilingChanged = installSurfaceTiling(
    material,
    null,
    false,
    tables.boundingRadius,
  );
  const postBlockChanged = installSurfacePostBlock(material, false);
  const blockChanged = installSphereInversionBlock(material, true);
  setSurfaceGrid(material, null);
  const u = material.uniforms;
  const counts = u.uSiCounts.value as number[];
  counts[0] = gpu.generatorCount;
  counts[1] = gpu.seedCount;
  counts[2] = gpu.depth;
  counts[3] = gpu.termStride;
  (u.uSiRadii.value as THREE.Vector4).set(
    gpu.uniformRadius,
    gpu.uniformRadius * gpu.uniformRadius,
    SPHERE_INVERSION_GPU_POLE_FLOOR ** 2,
    SPHERE_INVERSION_GPU_SLACK,
  );
  u.uSiUnit.value = gpu.uniformUnit ? 1 : 0;
  const R = tables.boundingRadius;
  (u.uMapColor.value as THREE.Vector3[])[0].set(...colors[0]);
  (u.uTrapIndex.value as number[])[0] = 0;
  // One slot for the shared lanes: the finish fetch clamps firstChoice to
  // uMapCount - 1, so every generation reads slot 0 — the ONE material.
  u.uMapCount.value = 1;
  u.uSymOrder.value = 1;
  u.uSymPlane.value = 1;
  (u.uSymStep.value as THREE.Vector2).set(1, 0);
  u.uBoundingRadius.value = R;
  (u.uBoundCenter.value as THREE.Vector3).set(0, 0, 0);
  u.uEscapeRadius.value = R * 2;
  u.uMaxDepth.value = tables.depth;
  u.uStepScale.value = SPHERE_INVERSION_STEP_SCALE;
  u.uVisibleRadius.value = R;
  (u.uFinalInvM.value as THREE.Matrix3).identity();
  (u.uFinalInvT.value as THREE.Vector3).set(0, 0, 0);
  u.uFinalSigmaMin.value = 1;
  (u.uLensParams.value as THREE.Vector4).set(0, 1, 1, 1);
  (u.uLensInvM.value as THREE.Matrix3).identity();
  (u.uLensInvT.value as THREE.Vector3).set(0, 0, 0);
  const plane = material.defines.SURFACE_GROUND_PLANE === 1 ? 1 : 0;
  const finish = material.defines.SURFACE_FINISH === 1 ? 1 : 0;
  const trapInstall = resolveShapeTrapInstall(material, null);
  applyShapeTrapInstall(material, trapInstall);
  setSurfaceShapeMeshSdf(material, []);
  if (
    material.defines.SURFACE_SPHERE_INVERSION !== 1 ||
    material.defines.SURFACE_ESCAPE !== 0 ||
    material.defines.SURFACE_BULB !== 0 ||
    material.defines.SURFACE_FOLDS !== 0 ||
    material.defines.SURFACE_MENGER !== 0 ||
    material.defines.SURFACE_SPHAIRA !== 0 ||
    material.defines.SURFACE_FOLD_LENS !== 0 ||
    material.defines.SURFACE_SCHEDULE === 1 ||
    material.defines.SURFACE_CHAOS === 1 ||
    material.defines.SURFACE_HIDDEN === 1 ||
    material.defines.SURFACE_CONDENSATION !== 0 ||
    material.defines.SURFACE_POST === 1 ||
    material.defines.SURFACE_PATTERN === 1 ||
    material.defines.SURFACE_SHAPE_TRAP !== 0 ||
    materialTrapGeometry(material) !== 0 ||
    trapInstall.changed ||
    postBlockChanged ||
    blockChanged ||
    tilingChanged
  ) {
    material.defines.SURFACE_SPHERE_INVERSION = 1;
    material.defines.SURFACE_ESCAPE = 0;
    material.defines.SURFACE_BULB = 0;
    // A previous subject-family session hands its arm back — the same
    // rule the sphere-inversion define itself enjoys in every setter.
    material.defines.SURFACE_MENGER = 0;
    material.defines.SURFACE_SPHAIRA = 0;
    delete material.defines.SURFACE_POST;
    delete material.defines.SURFACE_PATTERN;
    material.defines.SURFACE_FOLDS = 0;
    material.defines.SURFACE_FOLD_LENS = 0;
    delete material.defines.SURFACE_SCHEDULE;
    delete material.defines.SURFACE_CHAOS;
    delete material.defines.SURFACE_HIDDEN;
    u.uScheduleCount.value = 0;
    u.uScheduleDepth.value = 0;
    material.defines.SURFACE_SHAPE_TRAP = 0;
    delete material.defines.SURFACE_TRAP_GEOMETRY;
    material.defines.SURFACE_CONDENSATION = 0;
    u.uCondCount.value = 0;
    (
      material.userData as {
        surfaceCondensationShapeKey?: string | null;
        surfaceCondensationShapes?: ShapeSpec[] | null;
      }
    ).surfaceCondensationShapeKey = null;
    (
      material.userData as { surfaceCondensationShapes?: ShapeSpec[] | null }
    ).surfaceCondensationShapes = null;
    material.fragmentShader = surfaceFragmentFor(
      0,
      0,
      0,
      plane,
      0,
      finish,
      0,
      undefined,
      null,
      null,
      false,
      0,
      0,
      0,
      null,
      0,
      material.defines.SURFACE_LIGHTING === 1 ? 1 : 0,
      1, // sphereInversion — this install's own arm
      material.defines.SURFACE_OPTICS === 1 ? 1 : 0,
      materialOpticsBackend(material),
      false, // slabCapable
      0, // menger
      0, // sphaira
      materialSolidMeshBand(material),
    );
    material.needsUpdate = true;
  }
}

/**
 * Enable (`spec`) or disable (`null`) the balloon inverted-union wrapper:
 * the scene becomes `min(DE(p), (|p-c|/rho) * DE(I(p)))` over whichever
 * variant is compiled — affine, folds, fold lens or escape — mirroring
 * fractal/balloon-de.ts's `estimateBalloonDistance`. Flipping the flag
 * reassembles the fragment source through {@link surfaceFragmentFor} with
 * the material's CURRENT escape/lens flags (a session-set-scale program
 * rebuild, like the other variant defines); a call that changes only the
 * uniforms — the radius slider's per-drag-tick path — never touches the
 * shader.
 */
export function setSurfaceBalloon(
  material: THREE.ShaderMaterial,
  spec: SurfaceBalloonSpec | null,
): void {
  const tiling = materialSurfaceTiling(material);
  if (spec && tiling && isResolvedLatticeTiling(tiling)) {
    throw new RangeError(
      "Lattice tiling cannot compose with balloon: the infinite set has no finite enclosing ball for inversion",
    );
  }
  const u = material.uniforms;
  const center = u.uBalloonCenter.value as THREE.Vector3;
  if (spec) {
    center.set(...spec.center);
    u.uBalloonR.value = spec.R;
    u.uBalloonRho.value = spec.rho;
    u.uBalloonFar.value = spec.far;
  } else {
    // Zeros are fine while the define is off (the compiled program has no
    // balloon code to read them) — except rho, whose 1 keeps even a stray
    // enabled read divide-by-zero-free, matching createSurfaceMaterial's
    // inert defaults.
    center.set(0, 0, 0);
    u.uBalloonR.value = 0;
    u.uBalloonRho.value = 1;
    u.uBalloonFar.value = 0;
  }
  const want = spec ? 1 : 0;
  if (material.defines.SURFACE_BALLOON !== want) {
    // Balloon and ground plane never compile together — the enclosing
    // shell has no horizon for a floor to sit on — and the balloon is
    // senior: turning it on drops the plane define here, and the scene
    // re-asserts its stored floor intent (which its own balloon gate keeps
    // off) after every toggle.
    const plane =
      want === 1 ? 0 : material.defines.SURFACE_GROUND_PLANE === 1 ? 1 : 0;
    material.defines.SURFACE_BALLOON = want;
    material.defines.SURFACE_GROUND_PLANE = plane;
    material.fragmentShader = surfaceFragmentFor(
      material.defines.SURFACE_ESCAPE === 1 ? 1 : 0,
      material.defines.SURFACE_FOLD_LENS === 1 ? 1 : 0,
      want,
      plane,
      material.defines.SURFACE_BULB === 1 ? 1 : 0,
      material.defines.SURFACE_FINISH === 1 ? 1 : 0,
      material.defines.SURFACE_PATTERN === 1 ? 1 : 0,
      undefined,
      materialTrapSpec(material),
      materialCondensationSpecs(material),
      false,
      materialTrapGeometry(material),
      material.defines.SURFACE_SCHEDULE === 1 ? 1 : 0,
      material.defines.SURFACE_CHAOS === 1 ? 1 : 0,
      tiling,
      material.defines.SURFACE_POST === 1 ? 1 : 0,
      material.defines.SURFACE_LIGHTING === 1 ? 1 : 0,
      material.defines.SURFACE_SPHERE_INVERSION === 1 ? 1 : 0,
      material.defines.SURFACE_OPTICS === 1 ? 1 : 0,
      materialOpticsBackend(material),
      // The subject arms, read like every other define — see
      // setSurfaceMaterials's note (a balloon flip drops them otherwise).
      false,
      material.defines.SURFACE_MENGER === 1 ? 1 : 0,
      material.defines.SURFACE_SPHAIRA === 1 ? 1 : 0,
      materialSolidMeshBand(material),
      material.defines.SURFACE_HIDDEN === 1 ? 1 : 0,
    );
    material.needsUpdate = true;
  }
}

/**
 * Pack the balloon echo's independent tint: the shell-hit mix `mix(base,
 * uBalloonTint, uBalloonTintStrength * shell)` both tracers' `main()`
 * applies before lighting, gated on `surfaceDEBalloonHitInfo`'s own argmin
 * attribution. ONE helper serves BOTH dimensions — this module and
 * `surface-material-4d.ts` declare the identical `uBalloonTint`/
 * `uBalloonTintStrength` uniform names, the established direction of reuse
 * this module already carries the other way (the 4D material imports
 * {@link surfaceFragmentFor} and {@link SurfaceBalloonSpec} from here).
 * Unlike {@link setSurfaceBalloon} this never touches `defines` or
 * `fragmentShader`: the tint lives inside the existing `SURFACE_BALLOON`
 * arm, so there is no recompile to guard against — every call is the
 * radius slider's own per-drag-tick shape. Strength 0 (the default) is a
 * bit-exact identity, matching `createSurfaceMaterial`'s inert uniform.
 */
export function packSurfaceBalloonTint(
  material: THREE.ShaderMaterial,
  tint: Vec3,
  strength: number,
): void {
  const u = material.uniforms;
  (u.uBalloonTint.value as THREE.Vector3).set(...tint);
  u.uBalloonTintStrength.value = strength;
}

/**
 * Select an independent balloon gradient for either GLSL surface material.
 * `null` is explicit inherit: the shader retains its already-resolved base
 * colour and skips the lookup. This is a uniform-only live path; callers own
 * the texture's allocation/upload and render invalidation.
 */
export function packSurfaceBalloonPalette(
  material: THREE.ShaderMaterial,
  texture: THREE.DataTexture | null,
): void {
  const u = material.uniforms;
  if (texture) u.uBalloonColorLUT.value = texture;
  u.uBalloonPaletteEnabled.value = texture ? 1 : 0;
}

/** The ground plane's uniform payload, built by scene.ts from the session
 * ball (fractal/balloon-de.ts's balloonBall convention for IFS systems,
 * the origin bailout ball for escape) — see
 * {@link setSurfaceGroundPlane}. All quantities in world units. */
export interface SurfaceGroundPlaneSpec {
  /** Floor height: ball bottom with a small drop (scene.ts owns the
   * multipliers; the shadow gates' certificates assume >= 1.02 R below
   * the ball CENTER, which any drop below the ball bottom satisfies). */
  y: number;
  /** Radial fade band (from the ball center's xz): fully shaded inside
   * `fadeStart`, pure background past `fadeEnd`. */
  fadeStart: number;
  fadeEnd: number;
  /** The session ball the floor drops under — the shadow corridor and AO
   * reach gates certify against it. */
  ballCenter: Vec3;
  ballRadius: number;
  /** sRGB floor albedo (lit in linear space like every hit). */
  albedo: Vec3;
  /** 0 solid, 1 checker, 2 pentagrid (the uGroundPattern dispatch). */
  pattern?: 0 | 1 | 2;
  tileScale?: number;
  emission?: number;
  /** The pentagrid block, RESOLVED (presentationFloorSpec fills defaults).
   * Absent with pattern 2 packs the default block's wire — a stray read
   * stays sane, exactly the inert-defaults discipline the other fields
   * keep. */
  pentagrid?: FloorPentagrid;
}

/**
 * Write the pentagrid floor's 32-float wire into a tracer material's
 * `uPentagridData` uniform — in place, the value bound by identity. Pattern
 * 2 packs the spec's resolved block (absent → the default block, so a stray
 * enabled read stays divide-by-zero-free like the other inert defaults);
 * every other pattern zeroes it, the branch never reading it. ONE writer
 * for both GLSL tracers; the WGSL compute path packs the same wire into its
 * gated ShadeParams tail.
 */
export function packSurfacePentagridUniforms(
  material: THREE.ShaderMaterial,
  spec: SurfaceGroundPlaneSpec | null,
): void {
  const arr = material.uniforms.uPentagridData.value as Float32Array;
  if (spec !== null && spec.pattern === 2) {
    const block = spec.pentagrid ?? DEFAULT_FLOOR_PENTAGRID;
    arr.set(
      packFloorPentagridUniforms(
        pentagridDerived(block, spec.ballRadius, spec.tileScale ?? 0.64),
        block,
      ),
    );
  } else {
    arr.fill(0);
  }
}

/**
 * Enable (`spec`) or disable (`null`) the ground plane: an infinite
 * one-sided floor below the session ball that rays MISSING the fractal
 * intersect analytically and shade with the hit path's penumbra shadow +
 * AO + fog, fading radially into the backdrop. Flipping the flag
 * reassembles the fragment source through {@link surfaceFragmentFor} with
 * the material's CURRENT escape/lens flags (a session-set-scale program
 * rebuild, exactly {@link setSurfaceBalloon}'s contract; plane programs
 * resolve through {@link stripGlslSource}, so even the lens variant stays
 * far under the Mesa cliff). Throws if asked to enable over the balloon
 * variant — callers gate eligibility first (scene.ts's
 * applySurfaceGroundPlane), so reaching the refusal is a bug.
 */
export function setSurfaceGroundPlane(
  material: THREE.ShaderMaterial,
  spec: SurfaceGroundPlaneSpec | null,
): void {
  const u = material.uniforms;
  if (spec) {
    u.uGroundY.value = spec.y;
    u.uGroundFadeStart.value = spec.fadeStart;
    u.uGroundFadeEnd.value = spec.fadeEnd;
    u.uGroundBallR.value = spec.ballRadius;
    (u.uGroundBallC.value as THREE.Vector3).set(...spec.ballCenter);
    (u.uGroundAlbedo.value as THREE.Vector3).set(...spec.albedo);
    u.uGroundPattern.value = spec.pattern ?? 0;
    u.uGroundTileScale.value = spec.tileScale ?? 0.64;
    u.uGroundEmission.value = spec.emission ?? 0;
    packSurfacePentagridUniforms(material, spec);
  } else {
    // Zeros are fine while the define is off — except the ball radius,
    // whose 1 keeps even a stray enabled read divide-by-zero-free,
    // matching createSurfaceMaterial's inert defaults.
    u.uGroundY.value = 0;
    u.uGroundFadeStart.value = 0;
    u.uGroundFadeEnd.value = 0;
    u.uGroundBallR.value = 1;
    (u.uGroundBallC.value as THREE.Vector3).set(0, 0, 0);
    (u.uGroundAlbedo.value as THREE.Vector3).set(1, 1, 1);
    u.uGroundPattern.value = 0;
    u.uGroundTileScale.value = 0.64;
    u.uGroundEmission.value = 0;
    packSurfacePentagridUniforms(material, null);
  }
  const want = spec ? 1 : 0;
  if (material.defines.SURFACE_GROUND_PLANE !== want) {
    material.defines.SURFACE_GROUND_PLANE = want;
    // surfaceFragmentFor refuses plane-over-lens and plane-over-balloon;
    // passing the current defines through makes those caller bugs loud.
    material.fragmentShader = surfaceFragmentFor(
      material.defines.SURFACE_ESCAPE === 1 ? 1 : 0,
      material.defines.SURFACE_FOLD_LENS === 1 ? 1 : 0,
      material.defines.SURFACE_BALLOON === 1 ? 1 : 0,
      want,
      material.defines.SURFACE_BULB === 1 ? 1 : 0,
      material.defines.SURFACE_FINISH === 1 ? 1 : 0,
      material.defines.SURFACE_PATTERN === 1 ? 1 : 0,
      undefined,
      materialTrapSpec(material),
      materialCondensationSpecs(material),
      false,
      materialTrapGeometry(material),
      material.defines.SURFACE_SCHEDULE === 1 ? 1 : 0,
      material.defines.SURFACE_CHAOS === 1 ? 1 : 0,
      materialSurfaceTiling(material),
      material.defines.SURFACE_POST === 1 ? 1 : 0,
      material.defines.SURFACE_LIGHTING === 1 ? 1 : 0,
      material.defines.SURFACE_SPHERE_INVERSION === 1 ? 1 : 0,
      material.defines.SURFACE_OPTICS === 1 ? 1 : 0,
      materialOpticsBackend(material),
      // The subject arms, read like every other define — see
      // setSurfaceMaterials's note (a plane flip drops them otherwise).
      false,
      material.defines.SURFACE_MENGER === 1 ? 1 : 0,
      material.defines.SURFACE_SPHAIRA === 1 ? 1 : 0,
      materialSolidMeshBand(material),
      material.defines.SURFACE_HIDDEN === 1 ? 1 : 0,
    );
    material.needsUpdate = true;
  }
}

/** The optical transport's boundary backend, as the resolvers spell it:
 * 0 = the estimator march (absent's meaning, byte-identically), 1 = the
 * closed-solid signed query over the session's condensation union. The
 * value is SESSION state stamped onto the material's userData by
 * {@link setSurfaceOpticsBackend} — main.ts's per-session routing decision
 * — and read by every `surfaceFragmentFor` rebuild site, so a
 * balloon/plane/lighting/tiling toggle inside a session re-assembles with
 * the backend the session was admitted under rather than re-deciding it. */
export function setSurfaceOpticsBackend(
  material: THREE.ShaderMaterial,
  backend: "estimator" | "closedSolid",
): void {
  (material.userData as { surfaceOpticsBackend?: 0 | 1 }).surfaceOpticsBackend =
    backend === "closedSolid" ? 1 : 0;
}

/** {@link setSurfaceOpticsBackend}'s read side: the stamped value, or 0 —
 * the estimator — for a material nothing stamped (every document predating
 * the routing). */
export function materialOpticsBackend(material: THREE.ShaderMaterial): 0 | 1 {
  return (
    (material.userData as { surfaceOpticsBackend?: 0 | 1 })
      .surfaceOpticsBackend ?? 0
  );
}

/** The closed-solid mesh emitter's declared-resolution stride cap, as the
 * system setter stored it (`condensationMeshDeclaredStrideCap`'s answer
 * for the session's condensation emitters), or null for a material whose
 * shapes carry no mesh — and null too whenever the stamped backend is not
 * the closed-solid one (the treatment rides that backend's query alone). */
export function materialSolidMeshBand(
  material: THREE.ShaderMaterial,
): number | null {
  const band = (material.userData as { surfaceSolidMeshBand?: number | null })
    .surfaceSolidMeshBand;
  return materialOpticsBackend(material) === 1 && typeof band === "number"
    ? band
    : null;
}

/** Install the unified per-map A/B material wire and its independent compile
 * gates. `null` is exactly classic+none: every lane resets to the historical
 * classic values and both gated sources disappear. Pattern-only sessions keep
 * SURFACE_FINISH off (the fixed lighting literal remains) while the composite
 * declaration gate exposes A/B and SURFACE_PATTERN exposes the one per-DE
 * calibration quartet. Every slot is rewritten so no previous session leaks.
 * A lane-only edit with unchanged gates never rebuilds the shader. */
export function setSurfaceMaterials(
  material: THREE.ShaderMaterial,
  materials: SurfaceMaterialSlots | null,
): void {
  if (materials && materials.slots.length > SURFACE_MAX_MAPS) {
    throw new RangeError(
      `${materials.slots.length} surface materials, but the material carries at most ${SURFACE_MAX_MAPS}`,
    );
  }
  if (materials?.optics) {
    // The fold frontier's refusal (the capability matrix's measured row):
    // a fold transport trace costs ~250 ms per processed path and a
    // fragment is one all-or-nothing invocation — no chunk boundary to
    // yield at, so no cap bounds it. The session-side wire derives a
    // fold-shaped system's materials with the optics gate off, so
    // reaching this is a caller that bypassed it; refuse loudly rather
    // than compile a program the machine cannot run.
    if (material.defines.SURFACE_FOLDS === 1) {
      throw new RangeError(
        "surface-material: a fold-shaped descent refuses the optical transport (the measured per-path cost; no bounded invocation exists)",
      );
    }
    // MIXED WIRES ARE THE SUPPORTED SHAPE (the packer's own rule one
    // dimension down, packSurfaceGpuOpticsMaps): a slot that resolves no
    // optics packs the zero lanes, and ior 0 is the per-hit route-around —
    // transportRays skips the hit and this tracer's shade site reads
    // uMapOptics per hit slot with the same `> 0` test. Per-transform
    // mixed opaque/transmissive materials ride exactly these lanes; the
    // uniformity throw this gate used to raise made every mixed document
    // a failed session build.
  }
  const u = material.uniforms;
  const laneA = u.uMapFinishA.value as THREE.Vector4[];
  const laneB = u.uMapFinishB.value as THREE.Vector4[];
  const laneOptics = u.uMapOptics.value as THREE.Vector4[];
  for (let j = 0; j < SURFACE_MAX_MAPS; j++) {
    const lanes =
      materials && j < materials.slots.length
        ? surfaceMaterialLanes(materials.slots[j])
        : CLASSIC_MATERIAL_LANES;
    laneA[j].set(...lanes.a);
    laneB[j].set(...lanes.b);
    // The frozen opticsMaps lane pair (surfaceMaterialOpticsLanes): listed
    // slots to their lanes — under a live gate a listed slot always
    // resolves one (the uniformity throw above ran first) — and every
    // unreached slot back to all-zero, the classic route's exact bytes
    // (ior 0 marks it classic; the trace routes per hit).
    const opticsLanes =
      materials && j < materials.slots.length
        ? surfaceMaterialOpticsLanes(materials.slots[j])
        : null;
    if (opticsLanes) {
      laneOptics[j * 2].set(...opticsLanes[0]);
      laneOptics[j * 2 + 1].set(...opticsLanes[1]);
    } else {
      laneOptics[j * 2].set(0, 0, 0, 0);
      laneOptics[j * 2 + 1].set(0, 0, 0, 0);
    }
  }
  const calibration = u.uPatternCalibration.value as THREE.Vector4;
  if (materials?.pattern) {
    const c = materials.patternCalibration;
    calibration.set(c.ringsLow, c.ringsInvSpan, c.sheetsLow, c.sheetsInvSpan);
  } else {
    calibration.set(0, 0, 0, 0);
  }
  const wantFinish = materials?.finish ? 1 : 0;
  const wantPattern = materials?.pattern ? 1 : 0;
  const wantOptics = materials?.optics ? 1 : 0;
  const currentPattern = material.defines.SURFACE_PATTERN === 1 ? 1 : 0;
  const currentOptics = material.defines.SURFACE_OPTICS === 1 ? 1 : 0;
  if (
    material.defines.SURFACE_FINISH !== wantFinish ||
    currentPattern !== wantPattern ||
    currentOptics !== wantOptics
  ) {
    material.defines.SURFACE_FINISH = wantFinish;
    // Keep the classic material's define set byte-identical: the new key only
    // exists while the independent pattern gate is actually on.
    if (wantPattern) material.defines.SURFACE_PATTERN = 1;
    else delete material.defines.SURFACE_PATTERN;
    if (wantOptics) material.defines.SURFACE_OPTICS = 1;
    else delete material.defines.SURFACE_OPTICS;
    material.fragmentShader = surfaceFragmentFor(
      material.defines.SURFACE_ESCAPE === 1 ? 1 : 0,
      material.defines.SURFACE_FOLD_LENS === 1 ? 1 : 0,
      material.defines.SURFACE_BALLOON === 1 ? 1 : 0,
      material.defines.SURFACE_GROUND_PLANE === 1 ? 1 : 0,
      material.defines.SURFACE_BULB === 1 ? 1 : 0,
      wantFinish,
      wantPattern,
      undefined,
      materialTrapSpec(material),
      materialCondensationSpecs(material),
      false,
      materialTrapGeometry(material),
      material.defines.SURFACE_SCHEDULE === 1 ? 1 : 0,
      material.defines.SURFACE_CHAOS === 1 ? 1 : 0,
      materialSurfaceTiling(material),
      material.defines.SURFACE_POST === 1 ? 1 : 0,
      material.defines.SURFACE_LIGHTING === 1 ? 1 : 0,
      material.defines.SURFACE_SPHERE_INVERSION === 1 ? 1 : 0,
      wantOptics,
      materialOpticsBackend(material),
      // The subject-family arms ride the defines like every other flag:
      // a finish-gate flip inside a menger or sphairahedron GLSL session
      // must re-resolve WITH that arm, or the program loses the core the
      // tables on the material still describe. Every non-subject setter
      // hands these defines back on rebuild (the SPHERE_INVERSION
      // precedent), so what the defines carry here is the session's own
      // arm, nothing stale.
      false,
      material.defines.SURFACE_MENGER === 1 ? 1 : 0,
      material.defines.SURFACE_SPHAIRA === 1 ? 1 : 0,
      materialSolidMeshBand(material),
      material.defines.SURFACE_HIDDEN === 1 ? 1 : 0,
    );
    material.needsUpdate = true;
  }
}

/** Install the authored rig. Values are live uniforms; presence selects the shader. */
export function setSurfaceLighting(
  material: THREE.ShaderMaterial,
  lighting: SurfaceLighting | undefined,
): void {
  installSurfaceLightingUniforms(material, lighting);
  const enabled = lighting !== undefined;
  if ((material.defines.SURFACE_LIGHTING === 1) === enabled) return;
  if (enabled) material.defines.SURFACE_LIGHTING = 1;
  else delete material.defines.SURFACE_LIGHTING;
  material.fragmentShader = surfaceFragmentFor(
    material.defines.SURFACE_ESCAPE === 1 ? 1 : 0,
    material.defines.SURFACE_FOLD_LENS === 1 ? 1 : 0,
    material.defines.SURFACE_BALLOON === 1 ? 1 : 0,
    material.defines.SURFACE_GROUND_PLANE === 1 ? 1 : 0,
    material.defines.SURFACE_BULB === 1 ? 1 : 0,
    material.defines.SURFACE_FINISH === 1 ? 1 : 0,
    material.defines.SURFACE_PATTERN === 1 ? 1 : 0,
    undefined,
    materialTrapSpec(material),
    materialCondensationSpecs(material),
    false,
    materialTrapGeometry(material),
    material.defines.SURFACE_SCHEDULE === 1 ? 1 : 0,
    material.defines.SURFACE_CHAOS === 1 ? 1 : 0,
    materialSurfaceTiling(material),
    material.defines.SURFACE_POST === 1 ? 1 : 0,
    enabled ? 1 : 0,
    material.defines.SURFACE_SPHERE_INVERSION === 1 ? 1 : 0,
    material.defines.SURFACE_OPTICS === 1 ? 1 : 0,
    materialOpticsBackend(material),
    // The subject arms, read like every other define — see
    // setSurfaceMaterials's note (a lighting flip drops them otherwise).
    false,
    material.defines.SURFACE_MENGER === 1 ? 1 : 0,
    material.defines.SURFACE_SPHAIRA === 1 ? 1 : 0,
    materialSolidMeshBand(material),
    material.defines.SURFACE_HIDDEN === 1 ? 1 : 0,
  );
  material.needsUpdate = true;
}
