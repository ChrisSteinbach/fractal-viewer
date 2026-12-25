/**
 * What the WebGPU renderer is asked for when a small square Surface picture of
 * a scene is wanted: the system it draws, and one frame of it, the way a live
 * view that nobody moves settles. What a Surface session decides when it is
 * entered is decided here from the document alone, out of the same parts.
 *
 * Left out are the ordinary light's Depth of Field, which is a blur over the
 * finished picture, and the generated image of a Flame backdrop, which has its
 * dark placeholder. Sphere inversions have no picture: nothing asks for one.
 */
import { backgroundRadialScale } from "../fractal/background-shape";
import { balloonMarch } from "../fractal/balloon-de";
import { BULB_ITERATIONS } from "../fractal/bulb-de";
import {
  chamberContentFit,
  poseTilingForContent,
} from "../fractal/chamber-content";
import { condensationTraversalDepth } from "../fractal/condensation-de";
import { ESCAPE_TIME_ITERATIONS } from "../fractal/escape-de";
import { buildPaletteLUT } from "../fractal/palette";
import { presentationFloorSpec } from "../fractal/presentation-floor";
import { realLightLensBlur, realLightLensOpen } from "../fractal/real-light";
import { resolveSphairahedron } from "../fractal/sphairahedron";
import { buildSphairahedronDE } from "../fractal/sphairahedron-de";
import { buildSphairahedronDE4 } from "../fractal/sphairahedron-de-4d";
import {
  surfaceOriginVisibleRadius,
  type SurfaceBall,
} from "../fractal/surface-de";
import { slabSupported4 } from "../fractal/surface-de-4d";
import {
  surfaceLightingAmbientLevel,
  surfaceLightingRuntime,
} from "../fractal/surface-lighting";
import {
  surfaceMaterialsNeedAo,
  surfaceMaterialsNeedShadow,
} from "../fractal/surface-material-wire";
import {
  isLatticeTilingSpec,
  isResolvedLatticeTiling,
  resolveTiling,
  type ResolvedTiling,
} from "../fractal/tiling";
import type { ShapeTrap, Vec3 } from "../fractal/types";
import { clamp } from "../fractal/vec";
import { documentCloudParams } from "./cloud-request";
import { cloudHalfExtents4, generateCloud } from "./cloud-worker-core";
import { hexToRgb01 } from "./constants";
import { surfaceColorLUT } from "./control-spec";
import { FourDView } from "./four-d-view";
import { adaptiveSurfaceDetail } from "./orbit";
import type { SceneSnapshot } from "./persist";
import {
  openingPose,
  pictureCamera,
  pictureOnCanvas,
  type PictureCamera,
  type PictureView,
} from "./picture-view";
import { rotatedW, wSupport } from "./rotor4";
import {
  morphSystemOf,
  resolveBalloonPalette,
  resolveFloorPaletteAlbedo,
  resolveSceneBackground,
  SURFACE_COLOR_SOURCES,
  type AppState,
} from "./state";
import {
  buildSurfaceBlockFrame,
  surfaceBlockEntryBall,
  surfaceBlockSessionOf,
  surfaceComputeSwapTarget,
  type SurfaceBlockBuiltDE,
} from "./surface-block-frame";
import type {
  SurfaceComputeFrameSpec,
  SurfaceComputeSessionSystem,
} from "./surface-compute";
import {
  deriveSurfaceEligibility,
  type SurfaceEligibilityDocument,
  type SurfaceRouteKind,
} from "./surface-eligibility";
import {
  SURFACE_FULL_AO_TAPS,
  SURFACE_FULL_HIT_FLOOR,
  SURFACE_FULL_MARCH_STEPS,
  SURFACE_FULL_SHADOW_STEPS,
} from "./surface-material";
import { sphairahedronShadeSlots } from "./surface-slots";
import { lightDirection } from "./voxel-material";

/** Points that tell how far a 4D cloud reaches. */
const REACH_POINTS = 20_000;

type SurfaceDocument = SurfaceEligibilityDocument & { balloonEcho?: boolean };

/** How Surface draws the scene with WebGPU, or null where it refuses to. */
function surfaceRoute(scene: SurfaceDocument): SurfaceRouteKind | null {
  const { kind } = deriveSurfaceEligibility(
    scene.transforms,
    scene.finalTransform ?? null,
    scene.symmetry,
    { computeAvailable: true },
    scene.schedule ?? null,
    scene.shapeTrap ?? null,
    scene.tiling ?? null,
    scene.condensationDepthBand,
    scene.sphereInversion ?? null,
    scene.chainTwist ?? null,
    scene.mengerTwist ?? null,
    scene.sphairahedron ?? null,
  );
  // Neither has a ball that a balloon could be blown up around.
  const endless =
    kind === "sphairahedron" ||
    kind === "sphairahedron4" ||
    (scene.tiling && isLatticeTilingSpec(scene.tiling));
  return scene.balloonEcho && endless ? null : kind;
}

/** Whether Surface has a picture of the scene, and `"alone"` where Points has
 * nothing to show of it: a shape that is found by following each place forward
 * has no cloud, only a few stray dots. */
export function surfaceShows(scene: SurfaceDocument): boolean | "alone" {
  switch (surfaceRoute(scene)) {
    case null:
    case "sphereInversion":
    case "sphereInversion4":
      return false;
    case "escape":
    case "escape4":
    case "bulb":
      return "alone";
    default:
      return true;
  }
}

export interface SurfacePictureFrame {
  system: SurfaceComputeSessionSystem;
  spec: SurfaceComputeFrameSpec;
}

/** Null for a scene that has no such picture. `pixels` is the edge of the
 * square that is traced. */
export function surfacePictureFrame(
  state: AppState,
  saved: Pick<SceneSnapshot, "camera" | "fourD">,
  { pixels, view }: { pixels: number; view: PictureView },
): SurfacePictureFrame | null {
  const subject = subjectOf(state);
  if (!subject) return null;
  const { surface } = state;
  const { system, ball, fourD } = subject;
  const { materials } = system;
  const camera = pictureCamera(
    saved.camera ?? openingPose(ballBounds(ball), view),
    view,
  );
  const { position, forward } = camera;
  const { extent, offset } = pictureOnCanvas(view, pixels);
  const backdrop = resolveSceneBackground(state);
  const light = lightDirection(surface.lightAzimuth, surface.lightElevation);
  const away = (surface.focus ?? ball.center).map(
    (v, axis) => v - position[axis],
  );
  const focusDepth = away.reduce((sum, v, axis) => sum + v * forward[axis], 0);
  const albedo = resolveFloorPaletteAlbedo(state, "gradient", "surface");
  const floor = subject.groundPlane
    ? presentationFloorSpec(ball, {
        pattern: surface.floorPattern,
        tileScale: surface.floorTileScale,
        emission: surface.floorEmission,
        pentagrid: surface.floorPentagrid,
        ...(albedo ? { albedo } : {}),
      })
    : null;
  const echoPalette = subject.balloon ? resolveBalloonPalette(state) : null;
  const color =
    surface.colorSource === "shapeTrap" && !subject.shapeTrap
      ? "transform"
      : surface.colorSource;
  return {
    system,
    spec: {
      width: pixels,
      height: pixels,
      invProjView: inverseProjectionView(camera, view),
      camPos: position,
      camForward: forward,
      focusDepth,
      // The canvas's own pixels decide what counts as a hit, or fine threads
      // would swell in a small picture.
      acceptPixelEps: (2 * Math.tan(camera.fov / 2)) / view.height,
      tracePixelEps: (2 * camera.slope) / pixels,
      maxDepth: Math.max(
        subject.minimumDepth,
        adaptiveSurfaceDetail(
          Math.max(subject.depth, subject.minimumDepth),
          camera.zoom,
          subject.slowestSigma,
        ).depth,
      ),
      marchSteps: SURFACE_FULL_MARCH_STEPS,
      shadowSteps:
        floor || surfaceMaterialsNeedShadow(surface.ambient, materials)
          ? SURFACE_FULL_SHADOW_STEPS
          : 0,
      aoTaps:
        floor ||
        surfaceMaterialsNeedAo(
          surface.lighting
            ? surfaceLightingAmbientLevel(surface.lighting)
            : surface.ambient,
          materials,
        )
          ? SURFACE_FULL_AO_TAPS
          : 0,
      hitFloor: Math.max(1e-7, SURFACE_FULL_HIT_FLOOR / camera.zoom),
      lightDir: [light.x, light.y, light.z],
      ...(surface.lighting
        ? {
            lighting: surface.lighting,
            lightingRuntime: surfaceLightingRuntime({
              dimension: fourD ? 4 : 3,
              boundingRadius: subject.radius,
            }),
          }
        : {}),
      ...(surface.realLight
        ? {
            realLight: 1,
            mist: surface.realLight.mist,
            lensBlur:
              realLightLensBlur(surface) *
              realLightLensOpen(
                focusDepth / Math.max(Math.hypot(...away), 1e-30),
              ),
          }
        : {}),
      ambient: surface.ambient,
      envLight: surface.envLight,
      // Real light has Mist instead.
      fogDensity: surface.realLight ? 0 : state.fogDensity,
      fogTint: hexToRgb01(state.fogTint),
      fogTintStrength: state.fogTintStrength,
      bgTop: [...backdrop.top],
      bgBottom: [...backdrop.bottom],
      bgOffset: offset,
      bgExtent: extent,
      bgShape: {
        kind: state.background.shape ?? "linear",
        scale: backgroundRadialScale(...extent),
      },
      colorSource: SURFACE_COLOR_SOURCES.indexOf(color),
      colorSpeed: surface.colorSpeed,
      lut: rampBytes(surfaceColorLUT(state)),
      lutVersion: ++rampsMade,
      dither: true,
      ...(fourD
        ? { view4: slicedView(state, saved, subject.thickSlices) }
        : {}),
      ...(subject.balloon
        ? {
            balloon: subject.balloon,
            balloonTint: hexToRgb01(state.balloonTint),
            balloonTintStrength: state.balloonTintStrength,
            balloonLut: echoPalette && rampBytes(buildPaletteLUT(echoPalette)),
            balloonLutVersion: rampsMade,
          }
        : {}),
      ...(floor ? { groundPlane: floor } : {}),
      ...(subject.shapeTrap ? { shapeTrap: subject.shapeTrap } : {}),
      ...(materials ? { materials } : {}),
    },
  };
}

/** Tells the renderer that a picture's colours are not the last one's. */
let rampsMade = 0;

interface Subject {
  system: SurfaceComputeSessionSystem;
  /** What it is framed by, and stands on the floor with. */
  ball: SurfaceBall;
  /** The radius that its estimator is certified for. */
  radius: number;
  /** How deep a distance is looked for, and at least. */
  depth: number;
  minimumDepth: number;
  slowestSigma: number | null;
  fourD: boolean;
  /** Whether a 4D slice of it may have a thickness. */
  thickSlices: boolean;
  balloon: ReturnType<typeof balloonMarch> | null;
  groundPlane: boolean;
  shapeTrap: ShapeTrap | null;
}

function subjectOf(state: AppState): Subject | null {
  const kind = surfaceRoute(state);
  switch (kind) {
    case null:
    case "sphereInversion":
    case "sphereInversion4":
      return null;
    case "sphairahedron":
    case "sphairahedron4":
      return sphairahedronSubject(state);
  }
  const session = surfaceBlockSessionOf(kind, state);
  const { built, colors, trapIndices, materials } = buildSurfaceBlockFrame(
    session,
    morphSystemOf(state),
  );
  const ball = surfaceBlockEntryBall(built);
  const tiling = posedTiling(state, built);
  return {
    system: {
      target: surfaceComputeSwapTarget(built, {
        ...session,
        tiling: tiling ?? undefined,
      }),
      colors,
      trapIndices,
      materials,
    },
    ball,
    radius: built.de.boundingRadius,
    ...depthOf(built),
    fourD: kind === "ifs4" || kind === "escape4" || kind === "menger4",
    thickSlices:
      built.kind === "ifs4" &&
      slabSupported4(built.de) &&
      !(tiling && isResolvedLatticeTiling(tiling)),
    balloon: session.balloon
      ? balloonMarch(
          tiling ? { center: [0, 0, 0], radius: visibleRadius(built) } : ball,
          state.balloonRadius,
        )
      : null,
    groundPlane: session.groundPlane,
    shapeTrap: session.shapeTrap,
  };
}

function sphairahedronSubject(state: AppState): Subject | null {
  const authored = state.sphairahedron!;
  const resolution = resolveSphairahedron(authored);
  if (!resolution.ok) return null;
  const { construction } = resolution;
  const { groundPlane } = state;
  const fourD = construction.dim === 4;
  const target = fourD
    ? ({
        kind: "sphairahedron4",
        de: buildSphairahedronDE4(construction),
        groundPlane,
      } as const)
    : ({
        kind: "sphairahedron",
        de: buildSphairahedronDE(construction),
        groundPlane,
      } as const);
  const { boundCenter, boundingRadius, faceCount, foldCap } = target.de;
  return {
    system: { target, ...sphairahedronShadeSlots(faceCount, authored) },
    ball: {
      center: [boundCenter[0], boundCenter[1], boundCenter[2]],
      radius: boundingRadius,
    },
    radius: boundingRadius,
    depth: foldCap,
    minimumDepth: 0,
    slowestSigma: null,
    fourD,
    thickSlices: false,
    balloon: null,
    groundPlane,
    shapeTrap: null,
  };
}

const visibleRadius = (built: SurfaceBlockBuiltDE): number =>
  built.kind === "ifs" || built.kind === "ifs4"
    ? surfaceOriginVisibleRadius(built.de)
    : built.de.boundingRadius;

/** The scene's tiling, its clip shape laid where the shape is. */
function posedTiling(
  { tiling, transforms, finalTransform, symmetry, schedule }: AppState,
  built: SurfaceBlockBuiltDE,
): ResolvedTiling | null {
  const radius = visibleRadius(built);
  const raw = resolveTiling(tiling, radius);
  if (!raw) return null;
  return poseTilingForContent(
    raw,
    built.kind === "ifs" || built.kind === "ifs4"
      ? chamberContentFit(
          transforms,
          finalTransform ?? null,
          raw,
          built.kind === "ifs4",
          symmetry,
          schedule ?? null,
        )
      : { center: [0, 0, 0], radius },
  );
}

function depthOf(
  built: SurfaceBlockBuiltDE,
): Pick<Subject, "depth" | "minimumDepth" | "slowestSigma"> {
  if (built.kind === "ifs" || built.kind === "ifs4") {
    const { de } = built;
    return {
      depth: de.maxDepth,
      minimumDepth: condensationTraversalDepth(de, 0),
      slowestSigma: de.slowestSigma,
    };
  }
  return {
    depth:
      built.kind === "bulb"
        ? BULB_ITERATIONS
        : built.kind === "menger" || built.kind === "menger4"
          ? built.de.maxDepth
          : ESCAPE_TIME_ITERATIONS,
    minimumDepth: 0,
    slowestSigma: null,
  };
}

function rampBytes(ramp: Float32Array | null): Uint8Array | null {
  if (!ramp) return null;
  const bytes = new Uint8Array(256 * 4).fill(255);
  for (let i = 0; i < 256; i++) {
    for (let c = 0; c < 3; c++) {
      bytes[i * 4 + c] = Math.round(clamp(ramp[i * 3 + c], 0, 1) * 255);
    }
  }
  return bytes;
}

/** How the 4D shape is turned, and where it is cut. */
function slicedView(
  state: AppState,
  { fourD }: Pick<SceneSnapshot, "fourD">,
  thickSlices: boolean,
): NonNullable<SurfaceComputeFrameSpec["view4"]> {
  const view = new FourDView();
  if (fourD) view.applyPose(fourD);
  else view.reset(false);
  const rotor = view.matrix();
  // The cut is told in shares of the cloud that Points would have.
  const cloud = generateCloud({
    ...documentCloudParams(state),
    id: 0,
    numPoints: Math.min(state.numPoints, REACH_POINTS),
    seed: 1,
    replaced: true,
    fit: true,
  });
  const support = cloud.fourD ? wSupport(rotor, cloudHalfExtents4(cloud)) : 0;
  return {
    rotor,
    w0:
      rotatedW(rotor, view.sliceAnchor) +
      view.effectiveSliceCenter(support) * support,
    sliceHalfW: thickSlices ? view.sliceThickness * support : 0,
  };
}

const ballBounds = ({ center: [x, y, z], radius: r }: SurfaceBall) => ({
  minX: x - r,
  maxX: x + r,
  minY: y - r,
  maxY: y + r,
  minZ: z - r,
  maxZ: z + r,
  minR: 0,
  maxR: r,
});

/** From the coordinates of the whole canvas back to the world, column by
 * column. The picture is a piece of that, as a capture's tile is. */
function inverseProjectionView(
  { position: p, right, up, forward, fov }: PictureCamera,
  { width, height }: PictureView,
): Float32Array {
  const slope = Math.tan(fov / 2);
  const near = 0.1;
  const far = 1000;
  const wz = (near - far) / (2 * near * far);
  const w = (near + far) / (2 * near * far);
  const across = right.map((v) => (v * slope * width) / height) as Vec3;
  const high = up.map((v) => v * slope) as Vec3;
  // prettier-ignore
  return new Float32Array([
    ...across, 0,
    ...high, 0,
    p[0] * wz, p[1] * wz, p[2] * wz, wz,
    forward[0] + p[0] * w, forward[1] + p[1] * w, forward[2] + p[2] * w, w,
  ]);
}
