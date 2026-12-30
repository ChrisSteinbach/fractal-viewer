/**
 * What a genome header says about the picture: flam3's camera against the
 * orbit camera, its brightness against our exposure, and the probe that
 * frames an export with no flam3 view. See `docs/flame-interop.md`.
 */
import { runChaosGame } from "../fractal/chaos-game";
import { mulberry32 } from "../fractal/rng";
import type { SymmetryParams } from "../fractal/types";
import {
  DEFAULT_CAMERA_FOV,
  MAX_CAMERA_FOV,
  MAX_RADIUS,
  MIN_DEEP_ZOOM_FOV,
  MIN_RADIUS,
  normalizeRoll,
  sphericalToCartesian,
  type CameraPose,
} from "./orbit";
import { CAMERA_TARGET_LIMIT } from "./persist-view";
import type { SceneSnapshot } from "./scene-snapshot";
import { attrNumber } from "./flame-file-xml";

/** Exported image framing: flam3's `size`, and the fit margin around the
 * probe's trimmed bounds. */
export const EXPORT_SIZE = 1024;
const EXPORT_MARGIN = 1.15;

/** flam3's brightness lives INSIDE its gamma curve; our exposure lives
 * OUTSIDE ours. rect.c scales the log-density alpha by brightness before
 * gamma (`alpha = (k1 · log(1 + c[3]·k2))^(1/gamma)`, `k1 ∝ brightness`),
 * while `tonemapFlame` multiplies exposure into the already-gamma'd value.
 * Equal pixels therefore need `exposure^gamma = κ · brightness`:
 *
 *   exposure = (κ · brightness)^(1/gamma),   brightness = exposure^gamma / κ
 *
 * — so the old linear `brightness / 4` overexposed every hot genome
 * (brightness 15 at gamma 3.5 asked ×3.75 where flam3's curve sits nearer
 * ×2.7 on that genome's frame).
 *
 * κ is the ratio of the two tools' log-density anchors. flam3 normalizes
 * per WORLD-UNIT area (`k2 = 1/(area · sample_density)`, `area = W·H/scale²`
 * of ITS frame); we normalize on the mean deposited density of our own
 * re-fit frame. So κ falls with the genome's frame area, and the importer
 * uses `κ = FLAM3_BRIGHTNESS_AREA_GAIN / area`. MEASURED, not derived, by
 * `scripts/flame-brightness.harness.ts` (record: docs/flame-interop.md): per
 * genome κ held steady across a brightness × gamma grid, confirming the
 * form; across 15 corpus genomes κ alone spread 58× while κ·area spread
 * about 5× bar one outlier, cutting the median κ error from ×2.3 to ×1.6.
 * A genome with no usable size/scale falls back to the corpus-median κ. */
export const FLAM3_BRIGHTNESS_AREA_GAIN = 2.31;
/** Corpus-median κ, for a genome whose frame area is unknown. */

export const FLAM3_BRIGHTNESS_KAPPA_FALLBACK = 0.44;

/**
 * flam3's camera, as a genome header states it: the frame's `size` in
 * pixels, its `center`, its pixels per world unit (`scale · 2^zoom`, the
 * `ppux` rect.c computes) and its `rotate` in degrees. rect.c rotates each
 * plotted point about the center by `R(rotate)` (`rot = [[c, −s], [s, c]]`),
 * then maps it into an image whose rows run DOWN in world y:
 *
 *   NDC = diag(2·ppu/W, −2·ppu/H) · R(rotate) · (p − center)
 *
 * — measured pixel for pixel against flam3-render (docs/flame-interop.md).
 */
export interface Flam3Camera {
  width: number;
  height: number;
  centerX: number;
  centerY: number;
  pixelsPerUnit: number;
  rotateDeg: number;
}

/** The orbit camera that looks at an imported genome's `z = 0` plane the
 * way flam3 frames it. */
const FLAM3_VIEW_THETA = Math.PI;
const FLAM3_VIEW_PHI = Math.PI / 2;

/**
 * The orbit pose that shows a z-flat flame exactly as flam3 frames it.
 *
 * flam3's image is a MIRROR of a front view (`diag(1, −1)` above), and no
 * proper camera mirrors — so the camera looks from BEHIND the plane (at
 * `z < 0`, toward +z), whose unrolled screen is `diag(−1, 1)·(p − c)`.
 * `diag(1, −1)·R(θ) = R(π − θ)·diag(−1, 1)`, and a rolled camera shows
 * `R(−roll)` of its unrolled screen, so `roll = θ − π`. Distance: the frame's
 * world height `H/ppu` fills the vertical field of view, so on a canvas of
 * flam3's own aspect the crop is flam3's to the pixel; a wider canvas shows
 * more beside it, a narrower one crops the sides (the scale — pixels per
 * unit over the canvas height — is what is kept). A frame too small for the
 * orbit's {@link MIN_RADIUS} narrows the lens (continuous zoom) instead, one
 * too large for {@link MAX_RADIUS} widens it to {@link MAX_CAMERA_FOV} and
 * then clamps.
 */
export function flam3CameraPose(cam: Flam3Camera): CameraPose {
  const worldHeight = cam.height / cam.pixelsPerUnit;
  const halfTan = Math.tan((DEFAULT_CAMERA_FOV * Math.PI) / 360);
  let radius = worldHeight / 2 / halfTan;
  let fov = DEFAULT_CAMERA_FOV;
  if (radius < MIN_RADIUS) {
    radius = MIN_RADIUS;
    fov = Math.max(
      MIN_DEEP_ZOOM_FOV,
      (2 * Math.atan(worldHeight / 2 / MIN_RADIUS) * 180) / Math.PI,
    );
  } else if (radius > MAX_RADIUS) {
    radius = MAX_RADIUS;
    fov = Math.min(
      MAX_CAMERA_FOV,
      (2 * Math.atan(worldHeight / 2 / MAX_RADIUS) * 180) / Math.PI,
    );
  }
  const roll = normalizeRoll((cam.rotateDeg * Math.PI) / 180 - Math.PI);
  return {
    target: [cam.centerX, cam.centerY, 0],
    radius,
    theta: FLAM3_VIEW_THETA,
    phi: FLAM3_VIEW_PHI,
    ...(fov !== DEFAULT_CAMERA_FOV ? { fov } : {}),
    ...(fov < DEFAULT_CAMERA_FOV ? { infiniteZoom: true } : {}),
    ...(roll !== 0 ? { roll } : {}),
  };
}

/** How far (radians) a view may lean off the z axis and still export as a
 * flam3 crop. */
const FLAM3_AXIAL_TOLERANCE = 1e-4;

/**
 * The inverse of {@link flam3CameraPose}: the flam3 header that frames what
 * `pose` shows on a canvas of `aspect` (width / height), or `null` when no
 * flam3 header can — the view leans off the z axis (flam3 draws only the
 * XY plane), looks from the FRONT (a mirror of everything flam3 can draw),
 * or sits on the plane's far side. The frame's longer side is
 * {@link EXPORT_SIZE} pixels; its scale is the `z = 0` plane's, measured at
 * that plane's own distance from the eye.
 */
export function flam3CameraFromPose(
  pose: CameraPose,
  aspect: number,
): Flam3Camera | null {
  if (!(aspect > 0) || !Number.isFinite(aspect)) return null;
  const back = sphericalToCartesian({
    radius: 1,
    theta: pose.theta,
    phi: pose.phi,
  });
  if (back[2] > -Math.cos(FLAM3_AXIAL_TOLERANCE)) return null;
  // The eye sits at target.z − radius·|back.z|; the plane at z = 0.
  const eyeZ = pose.target[2] + pose.radius * back[2];
  const distance = -eyeZ;
  if (!(distance > 0)) return null;
  const fov = pose.fov ?? DEFAULT_CAMERA_FOV;
  const worldHeight = 2 * distance * Math.tan((fov * Math.PI) / 360);
  if (!(worldHeight > 0) || !Number.isFinite(worldHeight)) return null;
  // Where the line of sight crosses the plane: the target moved along it.
  const t = pose.target[2] / -back[2];
  const centerX = pose.target[0] + back[0] * t;
  const centerY = pose.target[1] + back[1] * t;
  const width =
    aspect >= 1 ? EXPORT_SIZE : Math.max(1, Math.round(EXPORT_SIZE * aspect));
  const height =
    aspect >= 1 ? Math.max(1, Math.round(EXPORT_SIZE / aspect)) : EXPORT_SIZE;
  const rotate = normalizeRoll((pose.roll ?? 0) + Math.PI);
  return {
    width,
    height,
    centerX,
    centerY,
    pixelsPerUnit: height / worldHeight,
    rotateDeg: (rotate * 180) / Math.PI,
  };
}

/** Read a genome header's camera, or `null` when its `size` or `scale` is
 * missing or unusable (the importer then leaves the document pose-less and
 * the app auto-fits, as before). `center`, `rotate` and `zoom` default as
 * flam3's own parser does: 0 0, 0 and 0. */
export function readFlam3Camera(flameEl: Element): Flam3Camera | null {
  const size = (flameEl.getAttribute("size") ?? "")
    .trim()
    .split(/\s+/)
    .map(Number.parseFloat);
  const scale = attrNumber(flameEl, "scale");
  const zoom = attrNumber(flameEl, "zoom") ?? 0;
  const width = size[0];
  const height = size[1];
  if (scale === undefined || !(width > 0) || !(height > 0)) return null;
  const pixelsPerUnit = scale * 2 ** zoom;
  if (!(pixelsPerUnit > 0) || !Number.isFinite(pixelsPerUnit)) return null;
  const center = (flameEl.getAttribute("center") ?? "")
    .trim()
    .split(/\s+/)
    .map(Number.parseFloat);
  const centerX = Number.isFinite(center[0]) ? center[0] : 0;
  const centerY = Number.isFinite(center[1]) ? center[1] : 0;
  // A center past the document's camera-target bound would be dropped by
  // the decoder anyway; treat it as unusable here so the fallback is the fit.
  if (
    Math.abs(centerX) > CAMERA_TARGET_LIMIT ||
    Math.abs(centerY) > CAMERA_TARGET_LIMIT
  ) {
    return null;
  }
  const rotateDeg = attrNumber(flameEl, "rotate") ?? 0;
  return { width, height, centerX, centerY, pixelsPerUnit, rotateDeg };
}

/** flam3's frame area in world units² (`W·H/scale²`), or `null` when the
 * genome's size or scale is missing or unusable. */
export function flam3FrameArea(
  width: number | undefined,
  height: number | undefined,
  scale: number | undefined,
): number | null {
  if (width === undefined || height === undefined || scale === undefined) {
    return null;
  }
  if (!(width > 0 && height > 0 && scale > 0)) return null;
  const area = (width * height) / (scale * scale);
  return Number.isFinite(area) && area > 0 ? area : null;
}

function brightnessKappa(frameArea: number | null): number {
  return frameArea === null
    ? FLAM3_BRIGHTNESS_KAPPA_FALLBACK
    : FLAM3_BRIGHTNESS_AREA_GAIN / frameArea;
}

/** The exposure that renders like flam3 at `brightness` and `gamma` over a
 * frame of `frameArea` world units² (pass the gamma this document will
 * actually render with — the clamped one). */
export function flam3ExposureFromBrightness(
  brightness: number,
  gamma: number,
  frameArea: number | null,
): number {
  return Math.max(0, brightnessKappa(frameArea) * brightness) ** (1 / gamma);
}

/** The inverse: the flam3 brightness that renders like `exposure` at
 * `gamma` over a frame of `frameArea`. Round-trips
 * {@link flam3ExposureFromBrightness} exactly at the same area. */
export function flam3BrightnessFromExposure(
  exposure: number,
  gamma: number,
  frameArea: number | null,
): number {
  return exposure ** gamma / brightnessKappa(frameArea);
}

/** Seed for the export framing probe — any fixed value keeps exports stable. */
const PROBE_SEED = 0x5eed;
const PROBE_POINTS = 4096;
/** Trim ratio for the framing probe's bounds — same rationale as
 * `framing-bounds.ts`: a nonlinear variation's sparse flung points shouldn't
 * inflate the frame. Deliberately its own constant, like `voxel.ts`'s. */
const PROBE_TRIM = 0.02;

/**
 * Frame the export like a camera fit: run a short seeded chaos probe and
 * take trimmed XY bounds (sparse flung points shouldn't set the frame — the
 * same rationale as `framing-bounds.ts`, deliberately re-derived here so the
 * codec stays self-contained). Falls back to flam3's classic
 * `center 0 0 / scale 240` for degenerate clouds.
 *
 * `symmetry` is the kaleidoscope the export actually EMITS, not the
 * document's — they differ only for a 4D one, which `encodeFlameFile` drops.
 * Framing the probe on what is written is what keeps the two in
 * agreement; for every w-free document the two are the same value, since the
 * caller's order is already `effectiveSymmetryOrder`'s, which is exactly what
 * `runChaosGame` would have clamped the document's to.
 */
export function probeFraming(
  s: SceneSnapshot,
  symmetry: SymmetryParams,
): {
  centerX: number;
  centerY: number;
  scale: number;
} {
  const fallback = { centerX: 0, centerY: 0, scale: 240 };
  const result = runChaosGame(
    s.transforms,
    PROBE_POINTS,
    mulberry32(PROBE_SEED),
    s.finalTransform ?? null,
    symmetry,
  );
  if (result.count < 16) return fallback;

  const xs = new Float64Array(result.count);
  const ys = new Float64Array(result.count);
  for (let i = 0; i < result.count; i++) {
    xs[i] = result.positions[i * 3];
    ys[i] = result.positions[i * 3 + 1];
  }
  xs.sort();
  ys.sort();
  const lo = Math.floor(result.count * PROBE_TRIM);
  const hi = Math.min(
    result.count - 1,
    Math.ceil(result.count * (1 - PROBE_TRIM)),
  );
  const minX = xs[lo];
  const maxX = xs[hi];
  const minY = ys[lo];
  const maxY = ys[hi];
  const spanX = maxX - minX;
  const spanY = maxY - minY;
  if (
    !Number.isFinite(spanX) ||
    !Number.isFinite(spanY) ||
    Math.max(spanX, spanY) < 1e-6
  ) {
    return fallback;
  }
  return {
    centerX: (minX + maxX) / 2,
    centerY: (minY + maxY) / 2,
    scale: EXPORT_SIZE / (Math.max(spanX, spanY) * EXPORT_MARGIN),
  };
}
