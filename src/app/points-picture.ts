/**
 * A small square picture of a scene as Points opens it, made without the live
 * view: its own point cloud, camera, 4D view, colours, depth style, fog,
 * backdrop and balloon echo. The cloud comes from the live view's own
 * generator, and the numbers its shaders use from `points-look.ts`; the
 * shaders' arithmetic is repeated here for the CPU.
 *
 * Left out is what lies over the picture (guides, grid, axes, the 4D
 * scaffold), and the generated image of a Flame backdrop, which has its dark
 * placeholder.
 */
import {
  backgroundColorAt,
  backgroundImageUv,
  backgroundMeanColor,
  backgroundRadialScale,
  type BackgroundShapeSpec,
} from "../look/background-shape";
import {
  buildColors4,
  fourDColorNeedsAttribute,
  W_SIDE_PALETTES,
  wRampColor,
  hexToRgb01,
} from "../look/color";
import { buildPaletteLUT, resolvePalette } from "../look/palette";
import {
  composeRotorProjection4,
  projectedOrigin4,
  SLICE_GHOST_FLOOR,
  sliceColorRemap,
  sliceWeight,
} from "../shape/project4";
import type { Ball, Bounds } from "../shape/types";
import type { Vec3 } from "../shape/vec";
import { clamp } from "../shape/vec";
import { fourDFramingBounds } from "../view/camera-tween";
import { documentCloudParams } from "./cloud-request";
import {
  cloudColorSlots,
  cloudHalfExtents4,
  generateCloud,
  type CloudResult,
  type CloudResult3D,
  type CloudResult4D,
} from "../points/cloud-worker-core";
import { glowExposure } from "./exposure";
import { FourDView, type FourDPose } from "../view/four-d-view";
import { fromSnapshot, type SceneSnapshot } from "./scene-snapshot";
import {
  openingPose,
  pictureCamera,
  pictureOnCanvas,
  type PictureCamera,
  type PictureView,
} from "../view/picture-view";
import {
  glowDot,
  PointRaster,
  softDot,
  type Spot,
} from "../points/point-raster";
import {
  BALLOON_ECHO_DIM,
  BALLOON_ECHO_POINT_SIZE,
  balloonEcho,
  BASE_POINT_SIZE,
  DISC_POINT_SIZE,
  DOF_APERTURE,
  DOF_MAX_BLUR,
  DOF_POINT_SIZE,
  EDL,
  fogBand,
  FOUR_D_BASE_INTENSITY,
  FOUR_D_SLICE_WIDTH,
  GLOW_BASE_OPACITY,
  GLOW_POINT_SIZE,
  pointsFogColor,
} from "../points/points-look";
import { wSupport } from "../view/rotor4";
import { initialState } from "./state-initial";
import { resolveBalloonPalette } from "./state-look";
import type { AppState } from "./state-model";
import { resolveSceneBackground } from "./on-screen";

/** Enough to tell two shapes apart on a tile, few enough for one a frame. The
 * shapes that are sampled rather than iterated cost several times as much a
 * point. */
const PICTURE_POINTS = 40_000;
const SAMPLED_PICTURE_POINTS = 20_000;

/** A close-up's points are large. Past this many raster pixels in all, only
 * every so-manyth of them is drawn. */
const PIXEL_BUDGET = 12_000_000;

/** Pixels of the raster a point may be blown up to, so that fewer points still
 * cover what the scene's own number would. */
const STAND_IN_PIXELS = 3;

/** How much of the disc sprite is opaque enough for `scene.ts`'s alpha test. */
const SOLID_DISC = 0.85;

const CAMERA_FAR = 1000;

/** The same scene always gives the same picture, and two scenes that differ a
 * little differ by just that. */
const SEED = 1;

export interface PointsPictureOptions {
  /** Pixels along each edge. */
  size: number;
  view: PictureView;
}

export function pointsPicture(
  scene: SceneSnapshot,
  { size, view }: PointsPictureOptions,
): Uint8ClampedArray<ArrayBuffer> {
  const state = fromSnapshot(scene, initialState(false));
  const raster = new PointRaster(size);
  const { extent, offset } = pictureOnCanvas(view, size);
  const shape: BackgroundShapeSpec = {
    kind: state.background.shape ?? "linear",
    scale: backgroundRadialScale(...extent),
  };
  const backdrop = resolveSceneBackground(state);
  raster.paintBackdrop((x, y) => {
    const [u, v] = backgroundImageUv(x, y, offset, extent);
    return backgroundColorAt(u, v, backdrop, shape);
  });

  const numPoints = Math.min(
    state.numPoints,
    state.mengerTwist || state.sphairahedron || state.sphereInversion
      ? SAMPLED_PICTURE_POINTS
      : PICTURE_POINTS,
  );
  const cloud = generateCloud({
    ...documentCloudParams(state),
    id: 0,
    numPoints,
    seed: SEED,
    replaced: true,
    fit: true,
  });
  if (cloud.count === 0) return raster.picture();

  const shown = cloud.fourD ? shown4(cloud, state, scene.fourD) : shown3(cloud);
  const camera = cameraFor(
    pictureCamera(
      scene.camera ?? openingPose(framingBounds(cloud), view),
      view,
    ),
    view,
    raster,
  );
  const drawing: Drawing = {
    raster,
    camera,
    shown,
    pointSize: state.pointSize,
    weight: state.numPoints / numPoints,
  };
  const echo = (): void => {
    if (cloud.balloonBall) drawEcho(drawing, state, cloud.balloonBall);
  };
  const { renderStyle } = state;
  const exposure =
    renderStyle === "glow"
      ? state.glowBrightness *
        glowExposure(
          cloud.count * drawing.weight,
          frameRadius(cloud),
          camera.radius,
          camera.fov,
          view.height,
        )
      : 1;

  if (cloud.fourD) {
    echo();
    drawProjection(drawing, state, exposure);
  } else if (renderStyle === "glow") {
    echo();
    drawGlow(drawing, GLOW_BASE_OPACITY * exposure);
  } else if (renderStyle === "dof") {
    echo();
    drawBlurred(drawing);
  } else {
    // Solid points come first, and hide the echo that is behind them.
    if (renderStyle === "edl") {
      drawSolid(drawing, DISC_POINT_SIZE, null);
    } else {
      const { fogTint, fogTintStrength } = state;
      const tint = hexToRgb01(fogTint);
      drawSolid(drawing, BASE_POINT_SIZE, {
        ...fogBand(
          distanceBetween(camera.position, shown.center),
          shown.radius,
          state.fogDensity,
        ),
        color: pointsFogColor(
          backgroundMeanColor(backdrop, shape),
          tint,
          fogTintStrength,
        ),
      });
    }
    echo();
    if (renderStyle === "edl") {
      raster.shadeCreases(EDL.radius * camera.zoom, CAMERA_FAR);
    }
  }
  return raster.picture(
    renderStyle === "glow" ? size / Math.min(view.width, view.height) : 0,
  );
}

// ---------------------------------------------------------------------------
// The camera
// ---------------------------------------------------------------------------

interface Camera extends PictureCamera {
  near: number;
  /** Pixels of the raster to one of the screen. */
  zoom: number;
  /** Raster pixels that one unit of the world spans at a distance of 1. */
  focal: number;
  /** The same for the size of a point, which does not follow the lens. */
  pointFocal: number;
}

/** What loading the cloud frames. */
const framingBounds = (cloud: CloudResult): Bounds =>
  cloud.fourD
    ? fourDFramingBounds(cloud.pivot, cloud.frameRadius)
    : cloud.frameBounds;

function cameraFor(
  seen: PictureCamera,
  { width, height }: PictureView,
  { edge }: PointRaster,
): Camera {
  const zoom = edge / Math.min(width, height);
  return {
    ...seen,
    near: clamp(seen.radius * 0.01, 0.01, 0.1),
    zoom,
    focal: edge / 2 / seen.slope,
    pointFocal: (height / 2) * zoom,
  };
}

const distanceBetween = (a: Vec3, b: Vec3): number =>
  Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);

// ---------------------------------------------------------------------------
// The cloud as it is shown: placed in 3D and coloured, a 4D one by its view
// ---------------------------------------------------------------------------

interface Shown {
  fourD: boolean;
  count: number;
  positions: Float32Array;
  colors: Float32Array;
  /** What a 4D slice leaves of each point; null when it is all. */
  slice: Float32Array | null;
  /** The ball that the fog and the focus go by. */
  center: Vec3;
  radius: number;
  /** Where the 4D view puts a point of the 4D world's own 3D space. */
  placed: (point: Vec3) => Vec3;
}

function shown3({ positions, colors, count }: CloudResult3D): Shown {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (let at = 0; at < count * 3; at++) {
    low[at % 3] = Math.min(low[at % 3], positions[at]);
    high[at % 3] = Math.max(high[at % 3], positions[at]);
  }
  const center = low.map((v, axis) => (v + high[axis]) / 2) as Vec3;
  let radius = 0;
  for (let n = 0; n < count; n++) {
    const reach = distanceBetween(vec(positions, n), center);
    radius = Math.max(radius, reach);
  }
  return {
    fourD: false,
    count,
    positions,
    colors,
    slice: null,
    center,
    radius,
    placed: (point) => point,
  };
}

function shown4(
  cloud: CloudResult4D,
  state: AppState,
  pose: FourDPose | undefined,
): Shown {
  const view = new FourDView();
  if (pose) view.applyPose(pose);
  else view.reset(false);
  const rotor = view.matrix();
  const { count, pivot, center } = cloud;
  const halfExtents = cloudHalfExtents4(cloud);
  const support = Math.max(wSupport(rotor, halfExtents), 1e-6);
  const slicing = {
    sliceOn: view.sliceOn,
    sliceRelativeColor: view.sliceRelColor,
    sliceCenter: view.effectiveSliceCenter(support),
    sliceWidth: FOUR_D_SLICE_WIDTH,
  };
  const { shift, invScale } = sliceColorRemap(slicing);
  const mode = state.fourDColor;
  const slots = cloudColorSlots(cloud, state.transforms);
  const own = fourDColorNeedsAttribute(mode)
    ? buildColors4(
        cloud,
        slots.length,
        mode,
        resolvePalette(state.rampPaletteId, state.customPalette),
        slots.map((slot) => slot.colorIndex),
        state.colorGamma,
        state.positionAxisColors,
        cloud.canonicalColorSource,
      )
    : null;
  const sides = fourDColorNeedsAttribute(mode) ? null : W_SIDE_PALETTES[mode];

  const projection = composeRotorProjection4(rotor, pivot, center);
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const slice = view.sliceOn ? new Float32Array(count) : null;
  for (let n = 0; n < count; n++) {
    const at = n * 3;
    const point = vec(cloud.positions, n);
    for (let row = 0; row < 3; row++) {
      positions[at + row] = applyRow(projection, row, point, cloud.w[n]);
    }
    const w = clamp(
      applyRow(projection, 3, point, cloud.w[n]) / support,
      -1,
      1,
    );
    if (own) {
      const side = vec(own, n);
      colors.set(wRampColor(w, { neg: side, pos: side }), at);
    } else if (sides) {
      colors.set(wRampColor((w - shift) * invScale, sides), at);
    }
    if (slice) {
      const { sliceCenter, sliceWidth } = slicing;
      slice[n] = sliceWeight(w, sliceCenter, sliceWidth, SLICE_GHOST_FLOOR);
    }
  }
  return {
    fourD: true,
    count,
    positions,
    colors,
    slice,
    center: [pivot[0], pivot[1], pivot[2]],
    radius:
      Math.hypot(...halfExtents) +
      Math.hypot(...pivot.map((v, axis) => v - center[axis])),
    // The echo's ball sits on the 4D origin.
    placed: () => projectedOrigin4(rotor, pivot),
  };
}

const vec = (values: Float32Array, n: number): Vec3 => [
  values[n * 3],
  values[n * 3 + 1],
  values[n * 3 + 2],
];

const applyRow = (m: Float64Array, row: number, v: Vec3, w: number): number =>
  m[row * 5] * v[0] +
  m[row * 5 + 1] * v[1] +
  m[row * 5 + 2] * v[2] +
  m[row * 5 + 3] * w +
  m[row * 5 + 4];

function frameRadius(cloud: CloudResult): number {
  if (cloud.fourD) return cloud.frameRadius;
  const { minX, maxX, minY, maxY, minZ, maxZ } = cloud.frameBounds;
  return Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) / 2;
}

// ---------------------------------------------------------------------------
// Drawing it, one function for each of the shaders
// ---------------------------------------------------------------------------

interface Drawing {
  raster: PointRaster;
  camera: Camera;
  shown: Shown;
  /** The scene's own multiplier. */
  pointSize: number;
  /** How many of the scene's points each one drawn stands for. */
  weight: number;
}

/** Calls `draw` for each point in view, `sizeOf` it being its size in the
 * world, or for every so-manyth when they are large: `times` is how many of
 * the scene's points it then stands for. The spot is only lent. */
function eachPoint(
  { raster: { edge }, camera, weight }: Drawing,
  positions: Float32Array,
  sizeOf: (n: number, distance: number) => number,
  draw: (n: number, spot: Spot, times: number) => void,
): void {
  const { position, right, up, forward, near, focal, pointFocal } = camera;
  const count = positions.length / 3;
  const middle = edge / 2;
  const spots = new Float32Array(count * 4);
  let covered = 0;
  for (let n = 0; n < count; n++) {
    const dx = positions[n * 3] - position[0];
    const dy = positions[n * 3 + 1] - position[1];
    const dz = positions[n * 3 + 2] - position[2];
    const distance = dx * forward[0] + dy * forward[1] + dz * forward[2];
    if (!(distance > near && distance < CAMERA_FAR)) continue;
    const across = dx * right[0] + dy * right[1] + dz * right[2];
    const high = dx * up[0] + dy * up[1] + dz * up[2];
    const x = (across * focal) / distance;
    const y = (high * focal) / distance;
    const pixels = (sizeOf(n, distance) * pointFocal) / distance;
    const visible = middle + Math.max(1, pixels) / 2;
    if (Math.abs(x) > visible || Math.abs(y) > visible) continue;
    spots[n * 4] = middle + x;
    spots[n * 4 + 1] = middle - y;
    spots[n * 4 + 2] = pixels;
    spots[n * 4 + 3] = distance;
    covered += Math.min(pixels, edge) ** 2;
  }
  const stride = Math.max(1, Math.ceil(covered / PIXEL_BUDGET));
  const spot: Spot = { x: 0, y: 0, pixels: 0, distance: 0 };
  for (let n = 0; n < count; n += stride) {
    spot.distance = spots[n * 4 + 3];
    if (spot.distance === 0) continue;
    spot.x = spots[n * 4];
    spot.y = spots[n * 4 + 1];
    spot.pixels = spots[n * 4 + 2];
    draw(n, spot, weight * stride);
  }
}

/** Opaque points: squares that fade into a fog, or discs without one. */
function drawSolid(
  drawing: Drawing,
  size: number,
  fog: { near: number; far: number; color: Vec3 } | null,
): void {
  const { raster, shown, pointSize, weight } = drawing;
  eachPoint(
    drawing,
    shown.positions,
    () => size * pointSize,
    (n, spot) => {
      const color = vec(shown.colors, n);
      const pixels = Math.max(
        spot.pixels,
        Math.min(STAND_IN_PIXELS, spot.pixels * Math.sqrt(weight)),
      );
      if (fog) {
        const { near, far } = fog;
        const veil = smoothstep((spot.distance - near) / (far - near));
        raster.solid(spot, pixels, mix(color, fog.color, veil), false);
      } else {
        raster.solid(spot, pixels * SOLID_DISC, color, true);
      }
    },
  );
}

function drawGlow(drawing: Drawing, opacity: number): void {
  const { raster, shown, pointSize } = drawing;
  eachPoint(
    drawing,
    shown.positions,
    () => GLOW_POINT_SIZE * pointSize,
    (n, spot, times) => {
      const paint = { profile: glowDot, opacity, times };
      raster.translucent(spot, vec(shown.colors, n), paint);
    },
  );
}

/** How far depth of field spreads a point. */
const blurOf = (distance: number, focus: number): number =>
  Math.min(DOF_MAX_BLUR, 1 + DOF_APERTURE * Math.abs(distance - focus));

function drawBlurred(drawing: Drawing): void {
  const { raster, camera, shown, pointSize } = drawing;
  const focus = distanceBetween(camera.position, shown.center);
  eachPoint(
    drawing,
    shown.positions,
    (_n, distance) => DOF_POINT_SIZE * pointSize * blurOf(distance, focus),
    (n, spot, times) => {
      const opacity = 1 / blurOf(spot.distance, focus) ** 2;
      const paint = { profile: softDot, opacity, times, over: true };
      raster.translucent(spot, vec(shown.colors, n), paint);
    },
  );
}

/** A 4D cloud, in each of the styles it has. */
function drawProjection(
  drawing: Drawing,
  { renderStyle, fourDDepthFade }: AppState,
  exposure: number,
): void {
  const { raster, camera, shown, pointSize } = drawing;
  const glow = renderStyle === "glow";
  const middle = distanceBetween(camera.position, shown.center);
  const fade = fourDDepthFade ? fogBand(middle, shown.radius) : null;
  const blur = (distance: number): number =>
    renderStyle === "dof" ? blurOf(distance, middle) : 1;
  const profile = glow ? glowDot : renderStyle === "dof" ? softDot : null;
  eachPoint(
    drawing,
    shown.positions,
    (_n, distance) =>
      (glow ? GLOW_POINT_SIZE : DOF_POINT_SIZE) * pointSize * blur(distance),
    (n, spot, times) => {
      let opacity =
        (FOUR_D_BASE_INTENSITY * exposure * (shown.slice?.[n] ?? 1)) /
        blur(spot.distance) ** 2;
      if (fade) {
        const { near, far } = fade;
        opacity *= 1 - smoothstep((spot.distance - near) / (far - near));
      }
      const paint = { profile, opacity, times, faintest: 0.0001 };
      raster.translucent(spot, vec(shown.colors, n), paint);
    },
  );
}

/** The balloon echo: every point as it is shown, turned inside out. */
function drawEcho(drawing: Drawing, state: AppState, ball: Ball): void {
  if (!(ball.radius > 0)) return;
  const { raster, shown } = drawing;
  const { count, positions } = shown;
  const { center, R, rho, floor2, fadeStart, fadeEnd } = balloonEcho(
    { center: shown.placed(ball.center), radius: ball.radius },
    state.balloonRadius,
    state.fogDensity,
  );
  const palette = resolveBalloonPalette(state);
  const lut = palette ? buildPaletteLUT(palette) : null;
  const tint = hexToRgb01(state.balloonTint);
  const echoes = new Float32Array(count * 3);
  // How much larger the echo is there, and what is left of its light.
  const larger = new Float32Array(count);
  const light = new Float32Array(count);
  for (let n = 0; n < count; n++) {
    const point = vec(positions, n);
    const d = point.map((v, axis) => v - center[axis]) as Vec3;
    const r2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
    const out = (R * R) / Math.max(r2, floor2);
    echoes.set(
      d.map((v, axis) => center[axis] + v * out),
      n * 3,
    );
    const reach = out * Math.sqrt(r2);
    larger[n] = clamp((reach / R) ** 2, 0.35, 8);
    light[n] = 1 - smoothstep((reach - fadeStart) / (fadeEnd - fadeStart));
  }
  eachPoint(
    drawing,
    echoes,
    (n) => BALLOON_ECHO_POINT_SIZE * larger[n],
    (n, spot, times) => {
      let color = vec(shown.colors, n);
      if (lut) {
        const t = distanceBetween(vec(positions, n), center) / rho;
        color = vec(lut, Math.min(255, Math.floor(t * 256)));
      }
      const dim =
        ((shown.fourD ? FOUR_D_BASE_INTENSITY : 1) * BALLOON_ECHO_DIM) /
        Math.max(larger[n], 1);
      const strength = state.balloonTintStrength;
      raster.translucent(
        spot,
        mix(color, tint, strength).map((v) => v * dim * light[n]) as Vec3,
        {
          profile: softDot,
          opacity: light[n] * (shown.slice?.[n] ?? 1),
          times,
        },
      );
    },
  );
}

const smoothstep = (t: number): number => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};

const mix = (a: Vec3, b: Vec3, t: number): Vec3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
