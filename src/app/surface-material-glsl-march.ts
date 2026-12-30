/**
 * The first half of the 3D main(): the camera ray, the bounding gate, the
 * sphere trace and the miss exits.
 */
import { SURFACE_LENS_SWIRL } from "../fractal/swirl-lens";
import { SURFACE_TRACE_EXHAUSTED_ALPHA } from "./surface-ray-census";

export const SURFACE_MARCH_GLSL = /* glsl */ `\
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
    }`;
