import type { Bounds } from "../shape/types";
import type { Vec3 } from "../shape/vec";

export const MIN_RADIUS = 1;
export const MAX_RADIUS = 100;
/** Ordinary perspective used by every fitted/reset view. Deep zoom narrows
 * the lens only after the physical orbit reaches {@link MIN_RADIUS}. */
export const DEFAULT_CAMERA_FOV = 60;
/** Wider authored interior framing; ordinary reset/fit remains 60 degrees. */
export const MAX_CAMERA_FOV = 90;
/** Numerical floor for continuous zoom. At this field of view the target-plane
 * footprint is ~3,300x smaller than the ordinary 60 degree lens while the
 * camera itself remains a safe unit away from the focus. Going narrower would
 * make adjacent ~1000px rays approach f32 angular resolution in the current
 * WebGL/WGSL pipelines; the UI surfaces this as the numeric limit. */
export const MIN_DEEP_ZOOM_FOV = 0.02;
/** Hard performance ceiling for adaptive analytic-surface depth. The renderer's
 * bounded strip pump still protects responsiveness; this cap bounds the work
 * of each individual distance query and gives the UI a concrete limit. */
export const MAX_DEEP_ZOOM_SURFACE_DEPTH = 256;
export const MIN_PHI = 0.01;
export const MAX_PHI = Math.PI - 0.01;
/** Radians of orbit per pixel of drag. */
export const ROTATE_SPEED = 0.01;

/**
 * Camera position at boot (see `main.ts`'s `new OrbitCamera(BOOT_CAMERA_POSITION)`).
 * Exported so {@link fitRadius} can fall back to its radius when a system's
 * bounds are degenerate — there is no box to measure a fit distance from —
 * without the two files drifting out of sync.
 */
export const BOOT_CAMERA_POSITION: Vec3 = [5, 4, 5];
const BOOT_RADIUS = Math.hypot(...BOOT_CAMERA_POSITION);

/** Spherical coordinates in Three.js's convention (phi measured from +Y). */
export interface Spherical {
  radius: number;
  theta: number;
  phi: number;
}

/**
 * A complete orbit-camera pose: the target point plus the flattened
 * {@link Spherical} offset of the camera from it — everything needed to restore
 * an exact framing (see {@link OrbitCamera}). Lives here, with the camera math,
 * rather than in `persist.ts`: it is a plain-data view of {@link OrbitCamera}'s
 * own fields, and both `persist.ts` (the save/share/collection codec's `camera`
 * document field) and `history.ts` (the out-of-band undo/redo pose) carry
 * it without either depending on the other.
 *
 * `radius`/`phi` are clamped to [{@link MIN_RADIUS}, {@link MAX_RADIUS}] /
 * [{@link MIN_PHI}, {@link MAX_PHI}] wherever a pose is applied or decoded;
 * `theta` (azimuth) is unbounded, matching {@link Spherical}.
 */
export interface CameraPose {
  target: Vec3;
  radius: number;
  theta: number;
  phi: number;
  /** Vertical field of view in degrees. Absent in documents written before
   * continuous zoom and therefore interpreted as {@link DEFAULT_CAMERA_FOV}. */
  fov?: number;
  /** Whether dolly input may continue through the lens after MIN_RADIUS.
   * Optional so legacy saved views keep their original camera contract. */
  infiniteZoom?: boolean;
  /** Rotation of the view about its own line of sight, in radians (see
   * {@link cameraUpVector} for the sign). Absent means 0 — the world-Y-up
   * view every document before it was written with. Only an imported flam3
   * genome authors one today (its `rotate`, which no yaw/pitch can express —
   * see `flame-file-framing.ts`'s `flam3CameraPose`); no gesture changes it. */
  roll?: number;
}

/** Whether two poses look from the same place, the same way and through the same
 * lens. What adding up a slow turn leaves behind in the angle is no difference. */
export function sameCamera(a: CameraPose, b: CameraPose): boolean {
  return (
    a.radius === b.radius &&
    Math.abs(a.theta - b.theta) < 1e-9 &&
    a.phi === b.phi &&
    a.fov === b.fov &&
    a.roll === b.roll &&
    a.target.every((v, i) => v === b.target[i])
  );
}

/** A roll folded into (-π, π], so two windings of one view compare and
 * encode alike. A whole number of turns folds to exactly 0 (the fold's own
 * rounding residue would otherwise write a roll into an upright document). */
export function normalizeRoll(roll: number): number {
  const r = Math.atan2(Math.sin(roll), Math.cos(roll));
  if (Math.abs(r) < 1e-12) return 0;
  // Keep the half-open interval's own end.
  return r <= -Math.PI ? Math.PI : r;
}

/**
 * The camera's up vector for an orbit pose with this `roll`: the world-Y-up
 * vector the unrolled orbit uses (Three's default `camera.up` through
 * `lookAt`), turned by `roll` about the line of sight. The sign is chosen
 * so that, on screen (x right, y up), a point the unrolled camera shows at
 * `s` shows at `R(-roll)·s` — the camera turns counter-clockwise by `roll`,
 * the picture clockwise. `roll = 0` returns exactly `[0, 1, 0]`, so the
 * unrolled path stays byte-for-byte the one Three has always taken.
 */
export function cameraUpVector(
  position: Vec3,
  target: Vec3,
  roll: number,
): Vec3 {
  if (roll === 0) return [0, 1, 0];
  // Backward axis (Three's camera +z), and the unrolled right/up pair.
  let bx = position[0] - target[0];
  let by = position[1] - target[1];
  let bz = position[2] - target[2];
  const bl = Math.hypot(bx, by, bz);
  if (!(bl > 0)) return [0, 1, 0];
  bx /= bl;
  by /= bl;
  bz /= bl;
  // right = worldUp × back
  let rx = bz;
  const ry = 0;
  let rz = -bx;
  const rl = Math.hypot(rx, rz);
  if (!(rl > 0)) return [0, 1, 0];
  rx /= rl;
  rz /= rl;
  // up0 = back × right
  const ux = by * rz - bz * ry;
  const uy = bz * rx - bx * rz;
  const uz = bx * ry - by * rx;
  const c = Math.cos(roll);
  const s = Math.sin(roll);
  // Rolled up = −sin·right + cos·up0 (the rolled right is cos·right + sin·up0).
  return [-s * rx + c * ux, -s * ry + c * uy, -s * rz + c * uz];
}

/** Widen a saved view's display lens just enough to keep its central square
 * visible in portrait. The authored FOV stays in the camera pose. */
export function squareFramingFov(fov: number, aspect: number): number {
  if (!(aspect > 0 && aspect < 1)) return fov;
  return (Math.atan(Math.tan((fov * Math.PI) / 360) / aspect) * 360) / Math.PI;
}

export function clampCameraFov(fov: number): number {
  return Math.max(MIN_DEEP_ZOOM_FOV, Math.min(MAX_CAMERA_FOV, fov));
}

/** Extra magnification contributed by the deep-zoom lens (1 at the ordinary
 * 60 degree view). Tangents make this an exact target-plane scale ratio. */
export function deepZoomMagnification(fov: number): number {
  return (
    Math.tan((DEFAULT_CAMERA_FOV * Math.PI) / 360) /
    Math.tan((clampCameraFov(fov) * Math.PI) / 360)
  );
}

export interface AdaptiveSurfaceDetail {
  depth: number;
  capped: boolean;
}

/** Extend an analytic surface's iteration/descent budget as the lens narrows.
 * IFS surfaces pass their slowest certified contraction so each added level
 * resolves the requested scale. Forward escape/bulb surfaces pass null and
 * receive one extra orbit step per doubled magnification. */
export function adaptiveSurfaceDetail(
  baseDepth: number,
  magnification: number,
  slowestSigma: number | null,
): AdaptiveSurfaceDetail {
  const mag = Math.max(1, magnification);
  const extra =
    slowestSigma !== null && slowestSigma > 0 && slowestSigma < 1
      ? Math.ceil(Math.log(1 / mag) / Math.log(slowestSigma))
      : Math.ceil(Math.log2(mag));
  const desired = baseDepth + Math.max(0, extra);
  return {
    depth: Math.min(MAX_DEEP_ZOOM_SURFACE_DEPTH, desired),
    capped: desired >= MAX_DEEP_ZOOM_SURFACE_DEPTH,
  };
}

export function clampPhi(phi: number): number {
  return Math.max(MIN_PHI, Math.min(MAX_PHI, phi));
}

export function clampRadius(radius: number): number {
  return Math.max(MIN_RADIUS, Math.min(MAX_RADIUS, radius));
}

/** Spherical → Cartesian offset, matching `THREE.Vector3.setFromSpherical`. */
export function sphericalToCartesian(s: Spherical): Vec3 {
  const sinPhiRadius = s.radius * Math.sin(s.phi);
  return [
    sinPhiRadius * Math.sin(s.theta),
    s.radius * Math.cos(s.phi),
    sinPhiRadius * Math.cos(s.theta),
  ];
}

/** Cartesian → spherical, matching `THREE.Spherical.setFromCartesianCoords`. */
export function sphericalFromCartesian(
  x: number,
  y: number,
  z: number,
): Spherical {
  const radius = Math.sqrt(x * x + y * y + z * z);
  if (radius === 0) return { radius: 0, theta: 0, phi: 0 };
  return {
    radius,
    theta: Math.atan2(x, z),
    phi: Math.acos(Math.max(-1, Math.min(1, y / radius))),
  };
}

/**
 * Orbit camera state: a target point and the spherical offset of the camera
 * from it. Pure (no Three.js) so the rotate/dolly/pan math is unit-tested;
 * `scene.ts` reads {@link OrbitCamera.position} each frame to place the camera.
 */
export class OrbitCamera {
  readonly spherical: Spherical;
  readonly target: Vec3;
  /** Vertical perspective field of view in degrees. Owned beside the orbit so
   * input, persistence, timelines and the Three.js projection share one pose. */
  fov = DEFAULT_CAMERA_FOV;
  /** Whether the display preserves this authored view's central square. */
  savedFraming = false;
  infiniteZoom = false;
  /** Rotation about the line of sight ({@link CameraPose.roll}). */
  roll = 0;

  constructor(position: Vec3, target: Vec3 = [0, 0, 0]) {
    this.target = [...target];
    this.spherical = sphericalFromCartesian(
      position[0] - target[0],
      position[1] - target[1],
      position[2] - target[2],
    );
  }

  /** Orbit by a screen-space drag delta in pixels (x right, y down). Under
   * a roll the delta is first turned back into the unrolled view's axes, so
   * a drag still tumbles the object the way the finger moves on screen. */
  rotate(dx: number, dy: number): void {
    let ux = dx;
    let uy = dy;
    if (this.roll !== 0) {
      const c = Math.cos(this.roll);
      const s = Math.sin(this.roll);
      ux = c * dx + s * dy;
      uy = -s * dx + c * dy;
    }
    this.spherical.theta -= ux * ROTATE_SPEED;
    this.spherical.phi = clampPhi(this.spherical.phi - uy * ROTATE_SPEED);
  }

  /** {@link cameraUpVector} for the live pose. */
  up(): Vec3 {
    return cameraUpVector(this.position(), this.target, this.roll);
  }

  /** Zoom by a multiplicative factor (> 1 moves the camera away). */
  dolly(factor: number): void {
    if (!Number.isFinite(factor) || factor <= 0) return;
    if (!this.infiniteZoom) {
      this.spherical.radius = clampRadius(this.spherical.radius * factor);
      return;
    }

    // Preserve one continuous target-plane footprint across the handoff:
    // ordinary dolly changes radius under the 60 degree lens; once radius 1
    // is reached, narrowing the lens changes the same footprint instead. On
    // zoom-out the order reverses automatically. The camera never crosses its
    // focus and never approaches the near plane.
    const baseTan = Math.tan((DEFAULT_CAMERA_FOV * Math.PI) / 360);
    const currentTan = Math.tan((this.fov * Math.PI) / 360);
    const desiredFootprint = this.spherical.radius * currentTan * factor;
    const radiusAtOrdinaryLens = desiredFootprint / baseTan;
    if (radiusAtOrdinaryLens >= MIN_RADIUS) {
      this.spherical.radius = clampRadius(radiusAtOrdinaryLens);
      this.fov = DEFAULT_CAMERA_FOV;
      return;
    }

    this.spherical.radius = MIN_RADIUS;
    this.fov = clampCameraFov(
      (2 * Math.atan(desiredFootprint / MIN_RADIUS) * 180) / Math.PI,
    );
  }

  /** Enable/exit continuous zoom. Exiting restores the ordinary lens; the
   * radius and focus remain, so the user can resume normal navigation. */
  setInfiniteZoom(enabled: boolean): void {
    this.infiniteZoom = enabled;
    if (!enabled) this.fov = DEFAULT_CAMERA_FOV;
  }

  /** Return to the ordinary lens without changing whether the mode is armed. */
  resetLens(): void {
    this.fov = DEFAULT_CAMERA_FOV;
    this.savedFraming = false;
  }

  get deepMagnification(): number {
    return deepZoomMagnification(this.fov);
  }

  get deepZoomLimitReached(): boolean {
    return this.fov <= MIN_DEEP_ZOOM_FOV;
  }

  /** Shift the orbit target by a world-space delta. */
  panBy(dx: number, dy: number, dz: number): void {
    this.target[0] += dx;
    this.target[1] += dy;
    this.target[2] += dz;
  }

  /** Current world-space camera position. */
  position(): Vec3 {
    const offset = sphericalToCartesian(this.spherical);
    return [
      this.target[0] + offset[0],
      this.target[1] + offset[1],
      this.target[2] + offset[2],
    ];
  }
}

// --- Auto-fit: frame a freshly-generated attractor in view ----------------
//
// Triggered only on whole-system replacement (a preset load or "Surprise Me"),
// never on a geometry edit or Regenerate — see the call sites in main.ts.

/** Midpoint of a point cloud's axis-aligned bounding box. */
export function boundsCenter(bounds: Bounds): Vec3 {
  return [
    (bounds.minX + bounds.maxX) / 2,
    (bounds.minY + bounds.maxY) / 2,
    (bounds.minZ + bounds.maxZ) / 2,
  ];
}

/**
 * Camera distance that frames `bounds` entirely within a `fovYRadians` x
 * `aspect` perspective frustum, with `margin` breathing room (1.25 = a 25%
 * pad beyond a snug fit).
 *
 * Treats the box as a bounding sphere of radius `r` (half its diagonal) and
 * solves `r * margin = distance * tan(halfAngle)` for distance, using
 * whichever of the vertical/horizontal half-angles is narrower — the wider
 * one always has room to spare, so the narrower one is what actually
 * constrains the fit in a viewport that isn't square.
 *
 * A near-zero `r` (an empty or collapsed cloud has nothing to measure a fit
 * distance from) falls back to the boot camera's own radius instead of
 * producing a degenerate (zero or NaN) distance.
 */
export function fitRadius(
  bounds: Bounds,
  fovYRadians: number,
  aspect: number,
  margin = 1.25,
): number {
  const dx = bounds.maxX - bounds.minX;
  const dy = bounds.maxY - bounds.minY;
  const dz = bounds.maxZ - bounds.minZ;
  const r = 0.5 * Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (r < 1e-6) return clampRadius(BOOT_RADIUS);

  const halfFovY = fovYRadians / 2;
  const halfFovX = Math.atan(Math.tan(halfFovY) * aspect);
  const halfAngle = Math.min(halfFovY, halfFovX);
  return clampRadius((r * margin) / Math.tan(halfAngle));
}

/** The direction a camera looks in at a place in its picture, from -1 to 1
 * across and up. */
export function viewDirection(
  m: ArrayLike<number>,
  x: number,
  y: number,
): Vec3 {
  const [near, far] = [-1, 1].map((z) => {
    const w = m[3] * x + m[7] * y + m[11] * z + m[15];
    return [0, 1, 2].map(
      (r) => (m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r]) / w,
    );
  });
  const d = far.map((v, a) => v - near[a]);
  const len = Math.hypot(...d);
  return d.map((v) => v / len) as Vec3;
}
