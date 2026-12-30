/**
 * The two sides of a scenario, 3D or 4D: the CPU reference and the shipped backend,
 * prepared from the same system, view and palette. What follows them is one
 * pipeline for both dimensions, so the comparison itself cannot differ.
 */
import { rotationMatrix4, toTransform4 } from "../../fractal/affine4";
import { buildBalloonFromBall } from "../../fractal/balloon";
import { prepareChaosGame } from "../../fractal/chaos-game-prepare";
import type { PreparedChaosGame } from "../../fractal/chaos-game-prepare";
import { prepareChaosGame4 } from "../../fractal/chaos-game-prepare-4d";
import { runChaosGame4 } from "../../fractal/chaos-game-4d";
import type { PreparedChaosGame4 } from "../../fractal/chaos-game-prepare-4d";
import {
  UNIFORM_POINT_COLOR,
  W_SIDE_PALETTES,
  buildColorModeLUT,
  transformColors,
} from "../../fractal/color";
import type { FourDRenderColor } from "../../fractal/color";
import { accumulateFlame } from "../../fractal/flame";
import type { FlameBalloonEcho } from "../../fractal/flame";
import type { FlameHistogram } from "../../fractal/flame-histogram";
import type { Mat4, Vec3, Vec4 } from "../../fractal/vec";
import { accumulateFlame4 } from "../../fractal/flame-4d";
import { buildPaletteLUT } from "../../fractal/palette";
import {
  composeFlameProjection4,
  composeRotorProjection4,
} from "../../fractal/project4";
import type { FourDView } from "../../fractal/project4";
import { mulberry32 } from "../../fractal/rng";
import type { Transform4 } from "../../fractal/types";
import {
  createGpuFlameBackend,
  createGpuFlameBackend4,
} from "../flame-gpu-backend";
import { FLAME_FILTER_RADIUS } from "../flame-accum-backend";
import type {
  FlameAccumBackend,
  GpuBackendRequest,
  GpuBackendRequest4,
} from "../flame-accum-backend";
import { wSupport } from "../rotor4";
import * as THREE from "three";
import { resolveSeed } from "./equal-n";
import type {
  ScenarioDef,
  ScenarioDef3D,
  ScenarioDef4D,
} from "./flame-scenarios";

/** Fixed seed shared by every CPU rng and GPU backend request — same
 * seed-class, not byte-identical orbits (see flame-gpu.ts's module doc for
 * why the GPU's many PCG32 chains diverge from the CPU's single mulberry32
 * orbit). */
export const SEED = resolveSeed(
  new URLSearchParams(window.location.search).get("seed"),
  0xc0ffee,
);

export const BACKEND_SMOKE =
  new URLSearchParams(window.location.search).get("backendSmoke") === "1";

export const DISPLAY_WIDTH = BACKEND_SMOKE ? 32 : 960;

export const DISPLAY_HEIGHT = BACKEND_SMOKE ? 24 : 540;

const SUPERSAMPLE = 2;

const ACCUM_WIDTH = DISPLAY_WIDTH * SUPERSAMPLE;

const ACCUM_HEIGHT = DISPLAY_HEIGHT * SUPERSAMPLE;

/**
 * Same recipe as `scene.ts`'s `flameProjectionMatrix`: a frozen camera's
 * combined projection*view, row-major-flattened (`Mat4`'s convention).
 */
export function buildProjection(
  width: number,
  height: number,
  position: [number, number, number],
  lookAt: [number, number, number],
): Mat4 {
  const camera = new THREE.PerspectiveCamera(50, width / height, 0.1, 100);
  camera.position.set(position[0], position[1], position[2]);
  camera.lookAt(lookAt[0], lookAt[1], lookAt[2]);
  camera.updateMatrixWorld();
  const combined = camera.projectionMatrix
    .clone()
    .multiply(camera.matrixWorldInverse);
  return Array.from(combined.transpose().elements);
}

/** Assemble the production {@link GpuBackendRequest} for a 3D scenario —
 * the GPU counterpart of `prepareCpu`'s CPU-side setup. */
function toGpuBackendRequest(
  def: ScenarioDef3D,
  projection: Mat4,
  width = ACCUM_WIDTH,
  height = ACCUM_HEIGHT,
  displayWidth = DISPLAY_WIDTH,
  displayHeight = DISPLAY_HEIGHT,
): GpuBackendRequest {
  const echoColorLUT =
    def.balloonEcho && def.balloonPaletteId
      ? (buildPaletteLUT(def.balloonPaletteId) ?? undefined)
      : undefined;
  return {
    transforms: def.transforms,
    finalTransform: def.finalTransform,
    order: def.symmetry.order,
    plane: def.symmetry.plane,
    palette: def.paletteId,
    schedule: def.schedule ?? null,
    depthLift: def.depthLift ?? null,
    projection,
    width,
    height,
    seed: SEED,
    displayWidth,
    displayHeight,
    progressiveFilterRadius: FLAME_FILTER_RADIUS,
    echo: def.balloonEcho,
    echoColorLUT,
    pointTilingPlan: def.pointTilingPlan,
  };
}

/**
 * Advance one CPU oracle chunk: `n` more iterations into `histogram`
 * (`undefined` = fresh start, warmup included), continuing `rng`. Closes
 * over everything scenario-fixed (prepared system, projection, palette/
 * color, view) so the shared chunk loops below ({@link runCpuTimed} /
 * {@link runCpuExactly}) drive `accumulateFlame` and `accumulateFlame4`
 * identically — the same one-seam shape as the production
 * `FlameAccumBackend`, but for the ORACLE side of the comparison.
 */
export type CpuChunkFn = (
  n: number,
  histogram: FlameHistogram | undefined,
  rng: () => number,
) => FlameHistogram;

/**
 * A scenario's two engines: the CPU oracle's chunk function and
 * the production GPU backend factory — everything dimension-specific,
 * behind which `runScenario`'s timed/equal-N/display-downsample pipeline is
 * shared verbatim by the 3D and 4D kernels. Built by {@link prepare3D} /
 * {@link prepare4D}.
 */
export interface ScenarioEngines {
  cpuChunk: CpuChunkFn;
  createBackend: () => Promise<FlameAccumBackend>;
}

/** Build a 3D scenario's engines: `prepareChaosGame` + `accumulateFlame`
 * on the oracle side, `createGpuFlameBackend` on the production side. The
 * raster defaults to the bench's own; the standalone adaptive check passes
 * a small one. */
export function prepare3D(
  def: ScenarioDef3D,
  width = ACCUM_WIDTH,
  height = ACCUM_HEIGHT,
  displayWidth = DISPLAY_WIDTH,
  displayHeight = DISPLAY_HEIGHT,
): ScenarioEngines {
  const prepared: PreparedChaosGame = prepareChaosGame(
    def.transforms,
    def.finalTransform,
    def.symmetry,
    def.schedule ?? null,
    def.depthLift ?? null,
  );
  const palette: Vec3[] = transformColors(
    def.transforms.length,
    def.transforms.map((t) => t.colorIndex),
  );
  const lut = buildPaletteLUT(def.paletteId) ?? undefined;
  const echoColorLUT =
    def.balloonEcho && def.balloonPaletteId
      ? (buildPaletteLUT(def.balloonPaletteId) ?? undefined)
      : undefined;
  const projection = buildProjection(width, height, def.cameraPos, def.lookAt);
  return {
    cpuChunk: (n, histogram, rng) =>
      accumulateFlame(
        prepared,
        projection,
        width,
        height,
        n,
        rng,
        palette,
        histogram,
        lut,
        def.balloonEcho,
        echoColorLUT,
        def.pointTilingPlan,
      ),
    createBackend: () =>
      createGpuFlameBackend(
        toGpuBackendRequest(
          def,
          projection,
          width,
          height,
          displayWidth,
          displayHeight,
        ),
      ),
  };
}

/** Points in the small explorer-stand-in cloud {@link prepare4D} runs to
 * derive the view exactly the way the app does — enough for stable bounds/
 * center/radius statistics, cheap enough to run once per scenario. */
const EXPLORER_CLOUD_POINTS = 100_000;

/**
 * Build a 4D scenario's engines: `prepareChaosGame4` + `accumulateFlame4`
 * on the oracle side, `createGpuFlameBackend4` on the production side —
 * both fed the IDENTICAL projection/view/color objects, so the comparison
 * pins the kernels, not the setup.
 *
 * The frozen view is derived exactly the way `main.ts`'s
 * `fourDRenderSnapshot` derives the app's: run the explorer's own cloud
 * (`runChaosGame4`, through `def.finalTransform` when the scenario has one —
 * see `toTransform4`'s `null`-preserving lift below), then take its bounds'
 * half-extents into `wSupport(rotor, halfExtents)` for `invWAmp` (same 1e-6
 * degenerate floor), its center as the rotor pivot, and its min/max 4D
 * distance from center as the "radius" color mode's normalization range. The
 * camera isn't authored per scenario like the 3D defs': it looks at the
 * cloud's own xyz-center from a fixed offset direction at `3 * radius` — far
 * enough to frame any of these systems at any tumble angle under the shared
 * 50° FOV.
 */
export function prepare4D(
  def: ScenarioDef4D,
  width = ACCUM_WIDTH,
  height = ACCUM_HEIGHT,
  displayWidth = DISPLAY_WIDTH,
  displayHeight = DISPLAY_HEIGHT,
): ScenarioEngines {
  const transforms4 = def.system().map(toTransform4);
  const final4 =
    def.finalTransform === null ? null : toTransform4(def.finalTransform);
  const prepared4: PreparedChaosGame4 = prepareChaosGame4(
    transforms4,
    final4,
    def.symmetry,
    def.schedule ?? null,
    def.depthLift ?? null,
  );
  // Lensed cloud: the view (bounds/center/radius statistics below) derives
  // from the explorer cloud exactly the way the app's own explorer cloud
  // does — through the final-transform lens when the scenario has one, not
  // the pre-lens orbit — and through the kaleidoscope, which widens it.
  const cloud = runChaosGame4(
    transforms4,
    EXPLORER_CLOUD_POINTS,
    mulberry32(SEED),
    final4,
    def.symmetry,
    undefined,
    // The view derives from the composed cloud, exactly as the app's own
    // explorer cloud carries the schedule — and the depth lift.
    def.schedule ?? null,
    def.depthLift ?? null,
  );
  const rotor = rotationMatrix4(def.rotation);
  const b = cloud.bounds;
  const halfExtents: Vec4 = [
    (b.maxX - b.minX) / 2,
    (b.maxY - b.minY) / 2,
    (b.maxZ - b.minZ) / 2,
    (b.maxW - b.minW) / 2,
  ];
  const invWAmp =
    1 /
    Math.max(def.pointTilingOriginRadius ?? wSupport(rotor, halfExtents), 1e-6);
  const view: FourDView = {
    invWAmp,
    sliceOn: def.sliceOn,
    sliceCenter: def.sliceCenter,
    sliceWidth: def.sliceWidth,
    sliceRelativeColor: def.sliceRelativeColor,
  };

  // The "radius" mode's normalization range: min/max 4D distance from the
  // cloud's center over the explorer cloud itself — fourDRenderSnapshot's
  // own loop, verbatim.
  const { positions, w, count, center } = cloud;
  let radiusMin = Infinity;
  let radiusMax = 0;
  for (let i = 0; i < count; i++) {
    const dx = positions[i * 3] - center[0];
    const dy = positions[i * 3 + 1] - center[1];
    const dz = positions[i * 3 + 2] - center[2];
    const dw = w[i] - center[3];
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz + dw * dw);
    if (d < radiusMin) radiusMin = d;
    if (d > radiusMax) radiusMax = d;
  }
  if (!Number.isFinite(radiusMin)) radiusMin = 0;

  const color = buildBenchFourDColor(def, transforms4, {
    center,
    halfExtents,
    radiusMin,
    radiusMax,
  });

  // Auto-framing camera (see this function's doc): a fixed offset direction,
  // distance proportional to the cloud's own bounding radius.
  const dir = new THREE.Vector3(0.8, 0.55, 1.0).normalize();
  const viewCenter: Vec4 =
    def.pointTilingOriginRadius === undefined ? center : [0, 0, 0, 0];
  const dist = Math.max(
    3 * (def.pointTilingOriginRadius ?? cloud.radius),
    1e-3,
  );
  const cameraPos: [number, number, number] = [
    viewCenter[0] + dir.x * dist,
    viewCenter[1] + dir.y * dist,
    viewCenter[2] + dir.z * dist,
  ];
  const camera = buildProjection(width, height, cameraPos, [
    viewCenter[0],
    viewCenter[1],
    viewCenter[2],
  ]);
  const rotorProjection = composeRotorProjection4(rotor, viewCenter);
  const projection = composeFlameProjection4(camera, rotorProjection);
  const balloonEcho: FlameBalloonEcho | undefined = def.balloonEcho
    ? {
        balloon:
          def.pointTilingOriginRadius === undefined
            ? {
                center: [center[0], center[1], center[2]],
                rho: cloud.radius * 1.02,
                R: cloud.radius * def.balloonEcho.radiusMultiple,
              }
            : buildBalloonFromBall(
                { center: [0, 0, 0], radius: def.pointTilingOriginRadius },
                def.balloonEcho.radiusMultiple,
              ),
        tint: def.balloonEcho.tint,
        tintStrength: def.balloonEcho.tintStrength,
        weight: def.balloonEcho.weight,
      }
    : undefined;
  const echoColorLUT =
    balloonEcho && def.balloonPaletteId
      ? (buildPaletteLUT(def.balloonPaletteId) ?? undefined)
      : undefined;

  return {
    cpuChunk: (n, histogram, rng) =>
      accumulateFlame4(
        prepared4,
        projection,
        view,
        width,
        height,
        n,
        rng,
        color,
        histogram,
        balloonEcho,
        balloonEcho ? rotorProjection : undefined,
        balloonEcho ? camera : undefined,
        echoColorLUT,
        def.pointTilingPlan,
      ),
    createBackend: () =>
      createGpuFlameBackend4({
        transforms4,
        finalTransform4: final4,
        order: def.symmetry.order,
        plane: def.symmetry.plane,
        twist: def.symmetry.twist ?? 0,
        projection,
        view,
        color,
        width,
        height,
        seed: SEED,
        displayWidth,
        displayHeight,
        progressiveFilterRadius: FLAME_FILTER_RADIUS,
        echo: balloonEcho,
        echoColorLUT,
        rotorProjection: balloonEcho ? rotorProjection : undefined,
        cameraProjection: balloonEcho ? camera : undefined,
        schedule: def.schedule ?? null,
        depthLift: def.depthLift ?? null,
        pointTilingPlan: def.pointTilingPlan,
      } satisfies GpuBackendRequest4),
  };
}

/**
 * The session's `buildFourDColor` dispatch (flame-worker-scene.ts), restated
 * over a {@link ScenarioDef4D}: a non-`"legacy"` palette wins (structural),
 * `"legacy"` dispatches on the explorer color mode — same precedence, same
 * LUT/palette constructors, so the bench renders the exact color pipeline
 * the app would for that palette/mode combination.
 *
 * Takes the BASE 4D transforms (not just a count) so the `"transform"` case
 * can thread each map's authored `colorIndex` through to
 * {@link transformColors}, exactly like the worker's own `buildFourDColor`
 * reuses its stored `baseTransforms4`.
 */
function buildBenchFourDColor(
  def: ScenarioDef4D,
  transforms4: Transform4[],
  cloudStats: {
    center: Vec4;
    halfExtents: Vec4;
    radiusMin: number;
    radiusMax: number;
  },
): FourDRenderColor {
  const lut = buildPaletteLUT(def.paletteId);
  if (lut !== null) {
    return { kind: "structural", lut };
  }
  switch (def.colorMode) {
    case "wBlueOrange":
    case "wPurpleGreen":
    case "wCyanMagenta":
      return { kind: "wRamp", side: W_SIDE_PALETTES[def.colorMode] };
    case "transform":
      return {
        kind: "transform",
        palette: transformColors(
          transforms4.length,
          transforms4.map((t) => t.colorIndex),
        ),
      };
    case "height":
      return {
        kind: "height",
        lut: buildColorModeLUT(
          "height",
          def.colorGamma ?? 1,
          def.rampPalette ?? "legacy",
        ),
        minY: cloudStats.center[1] - cloudStats.halfExtents[1],
        maxY: cloudStats.center[1] + cloudStats.halfExtents[1],
      };
    case "radius":
      return {
        kind: "radius",
        lut: buildColorModeLUT(
          "radius",
          def.colorGamma ?? 1,
          def.rampPalette ?? "legacy",
        ),
        center: cloudStats.center,
        minD: cloudStats.radiusMin,
        maxD: cloudStats.radiusMax,
      };
    case "position":
      return {
        kind: "position",
        min: [
          cloudStats.center[0] - cloudStats.halfExtents[0],
          cloudStats.center[1] - cloudStats.halfExtents[1],
          cloudStats.center[2] - cloudStats.halfExtents[2],
        ],
        max: [
          cloudStats.center[0] + cloudStats.halfExtents[0],
          cloudStats.center[1] + cloudStats.halfExtents[1],
          cloudStats.center[2] + cloudStats.halfExtents[2],
        ],
        colorGamma: def.colorGamma ?? 1,
        axisColors: def.positionAxisColors,
      };
    case "uniform":
      return { kind: "uniform", color: UNIFORM_POINT_COLOR };
  }
}

/** Build whichever dimension's engines a scenario calls for. */
export function buildEngines(def: ScenarioDef): ScenarioEngines {
  return def.kind === "3d" ? prepare3D(def) : prepare4D(def);
}
