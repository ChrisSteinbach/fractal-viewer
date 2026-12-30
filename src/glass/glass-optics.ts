/**
 * Scalar reference for the rounded renderer. Uses an explicit 64-tap
 * B-spline, independent of the eight hardware trilinear reads in WGSL.
 * All transport happens in the displayed 3D slice, in linear light.
 */
import type {
  BackgroundShape,
  BackgroundStops,
} from "../look/background-shape";
import type { GlassGrid } from "./glass";
import {
  pentagridFloorTone,
  type FloorPentagrid,
  type PentagridDerived,
} from "../look/pentagrid-floor";
import {
  DIELECTRIC_ABSORPTION,
  DIELECTRIC_IOR,
  dielectricBeerThroughput,
  dielectricFresnel,
  dielectricRefract,
} from "../look/surface-dielectric";
import type { Vec3 } from "../shape/vec";
import { clamp } from "../shape/vec";

export interface GlassCamera {
  eye: Vec3;
  target?: Vec3;
  forward: Vec3;
  right: Vec3;
  up: Vec3;
  tanHalfFov: number;
  /** Horizontal displacement of the optical center as a fraction of the full raster. */
  shiftX?: number;
  /** Absent is a pinhole, with everything sharp. */
  lens?: GlassLens;
}

/** A thin lens: rays start on a disc and meet on the plane that is sharp. */
export interface GlassLens {
  /** Radius of the disc, in the scene's units. */
  radius: number;
  /** How far off the sharp plane is, along the view. */
  focus: number;
}

/** Right-handed camera with a vertical field of view, in degrees. */
export function glassCamera(
  eye: Vec3,
  target: Vec3,
  up: Vec3,
  fov: number,
): GlassCamera {
  const cross = (a: Vec3, b: Vec3): Vec3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const forward = glassUnit(glassAdvance(target, eye, -1));
  const right = glassUnit(cross(forward, up));
  return {
    eye,
    target: [...target],
    forward,
    right,
    up: cross(right, forward),
    tanHalfFov: Math.tan((fov * Math.PI) / 360),
  };
}

/** The light of a scene, by Surface's settings. */
export interface GlassLight {
  /** Toward the light, a unit vector above the horizon. */
  direction: Vec3;
  /** The share that comes from everywhere. The rest comes from the light. */
  ambient: number;
  /** How far the backdrop colors the light. */
  environment: number;
}

/** The fog of a scene, by Surface's settings. */
export interface GlassFog {
  density: number;
  /** What it fades to besides the backdrop, and how much of that. */
  tint: Vec3;
  strength: number;
}

export interface GlassRoom {
  center: Vec3;
  /** The object's extent. The floor lies just below it and scales with it. */
  radius: number;
  background: BackgroundStops;
  shape: BackgroundShape;
  /** -1 is no floor, 0 plain, 1 checkered, 2 pentagrid: the Surface codes. */
  pattern: number;
  tileScale: number;
  emission: number;
  floorAlbedo?: Vec3;
  pentagrid?: { block: FloorPentagrid; derived: PentagridDerived };
  /** Absent is the studio's light. */
  light?: GlassLight;
  /** Absent is the studio's: some haze on the floor, and none on the glass. */
  fog?: GlassFog;
}

export const GLASS_FLOOR_ALBEDO: Vec3 = [0.62, 0.62, 0.62];

/** The approved studio floor. Without its glow the white tiles turn gray and
 * the glass loses the contrast it lives on. The sky that belongs to it is
 * `createGlassStudioBackground`. */
export const GLASS_STUDIO = {
  shape: "linear",
  pattern: 1,
  tileScale: 0.64,
  emission: 1.4,
} as const;

const elevation = (50 * Math.PI) / 180;
const diagonal = Math.cos(elevation) * Math.SQRT1_2;
export const GLASS_LIGHT: Vec3 = [-diagonal, Math.sin(elevation), diagonal];

/** Surface's environment tint: the hue of a piece of backdrop, never its
 * brightness. */
export function glassEnvironment(sky: readonly number[], strength: number) {
  const most = Math.max(...sky, 1e-4);
  return sky.map((c) => 1 + (c / most - 1) * strength) as Vec3;
}

/** The studio's light is Surface's own at its default settings, under the
 * studio's sky. Sealed's inside is lit in fixed colors, so nothing tints it. */
const STUDIO_LIGHT = {
  direction: GLASS_LIGHT,
  ambient: 0.25,
  environment: 0,
  floorTint: glassEnvironment([205, 214, 225], 0.35),
};

/** The light of a room, and what the sky above makes of it on the floor. */
export function glassLighting({
  light,
  background,
}: Pick<GlassRoom, "light" | "background">) {
  if (!light) return STUDIO_LIGHT;
  return {
    ...light,
    floorTint: glassEnvironment(background.top, light.environment),
  };
}

/** The square of floor that keeps the light's way through the glass. A low
 * light throws the shadow far, so the square is then turned toward it and
 * drawn out. */
export function glassShadowMap(grid: GlassGrid, room: GlassRoom, size: number) {
  const light = glassLighting(room).direction;
  const y = room.center[1] - 1.02 * room.radius;
  const t = (grid.center[1] - y) / light[1];
  const extent = 2.6 * grid.bound;
  const stretch = Math.max(1, (1.1 * grid.bound) / light[1] / extent);
  const level = Math.hypot(light[0], light[2]);
  const axis: [number, number] =
    stretch > 1 ? [light[0] / level, light[2] / level] : [1, 0];
  const x = grid.center[0] - light[0] * t;
  const z = grid.center[2] - light[2] * t;
  return {
    y,
    h: (2 * extent) / size,
    /** The corner, along the axis and across it. */
    lo: [
      x * axis[0] + z * axis[1] - extent * stretch,
      z * axis[0] - x * axis[1] - extent,
    ],
    axis,
    stretch,
  };
}

/** The ray of a place in the picture, from -1 to 1 across and down, that
 * starts at a point of the lens' unit disc. */
export function glassCameraRay(
  camera: GlassCamera,
  [across, down]: readonly [number, number],
  aspect: number,
  [u, v]: readonly [number, number] = [0, 0],
): { o: Vec3; r: Vec3 } {
  const { eye, forward, right, up, tanHalfFov, shiftX = 0, lens } = camera;
  const x = (across - 2 * shiftX) * tanHalfFov * aspect;
  const r = glassUnit(
    glassAdvance(glassAdvance(forward, right, x), up, -down * tanHalfFov),
  );
  if (!lens || lens.radius <= 0) return { o: eye, r };
  const shift = scale(glassAdvance(scale(right, u), up, v), lens.radius);
  const sharp = scale(r, lens.focus / dot(r, forward));
  return {
    o: glassAdvance(eye, shift, 1),
    r: glassUnit(glassAdvance(sharp, shift, -1)),
  };
}

export function glassAdvance(p: Vec3, d: Vec3, t: number): Vec3 {
  return [p[0] + d[0] * t, p[1] + d[1] * t, p[2] + d[2] * t];
}
function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function times(a: Vec3, b: Vec3): Vec3 {
  return [a[0] * b[0], a[1] * b[1], a[2] * b[2]];
}
function scale(v: Vec3, n: number): Vec3 {
  return [v[0] * n, v[1] * n, v[2] * n];
}
export function glassUnit(v: Vec3): Vec3 {
  return scale(v, 1 / (Math.sqrt(dot(v, v)) || 1));
}

/** Sample weights in increasing lattice order, with repeated edge cells. */
function weights(t: number, cubic: boolean) {
  if (!cubic) return [1 - t, t];
  const u = 1 - t;
  return [
    u ** 3 / 6,
    (4 - 6 * t * t + 3 * t ** 3) / 6,
    (4 - 6 * u * u + 3 * u ** 3) / 6,
    t ** 3 / 6,
  ];
}

export function glassSample(
  grid: GlassGrid,
  volume: Float32Array,
  p: Vec3,
  channel = 3,
  cubic = false,
): number {
  const { lo, h, size } = grid;
  const x = (p[0] - lo[0]) / h,
    y = (p[1] - lo[1]) / h,
    z = (p[2] - lo[2]) / h;
  const ix = Math.floor(x),
    iy = Math.floor(y),
    iz = Math.floor(z);
  const a = weights(x - ix, cubic),
    b = weights(y - iy, cubic),
    c = weights(z - iz, cubic);
  const offset = cubic ? 1 : 0;
  let sum = 0;
  for (let k = 0; k < c.length; k++) {
    const row = clamp(iz + k - offset, 0, size - 1) * size;
    for (let j = 0; j < b.length; j++) {
      const col = (row + clamp(iy + j - offset, 0, size - 1)) * size;
      for (let i = 0; i < a.length; i++) {
        const index = col + clamp(ix + i - offset, 0, size - 1);
        sum += a[i] * b[j] * c[k] * volume[index * 4 + channel];
      }
    }
  }
  return channel === 3 ? sum * grid.radius : sum;
}

export function glassNormal(
  grid: GlassGrid,
  volume: Float32Array,
  p: Vec3,
): Vec3 {
  let n: Vec3 = [1e-12, 1e-12, 1e-12];
  const offsets: Vec3[] = [
    [1, -1, -1],
    [-1, -1, 1],
    [-1, 1, -1],
    [1, 1, 1],
  ];
  for (const v of offsets)
    n = glassAdvance(
      n,
      v,
      0.5 *
        glassSample(grid, volume, glassAdvance(p, v, 0.5 * grid.h), 3, true),
    );
  return glassUnit(n);
}

export function glassInterval(
  grid: GlassGrid,
  o: Vec3,
  r: Vec3,
): [number, number] {
  const q = glassAdvance(o, grid.center, -1);
  const b = dot(q, r);
  const h = b * b - dot(q, q) + grid.bound ** 2;
  return h < 0 ? [1, -1] : [-b - Math.sqrt(h), -b + Math.sqrt(h)];
}

/** A sign change brackets a crossing. Switch to the smooth field before
 * the bracket and use that same field to refine the root and the normal. */
export function glassCrossing(
  grid: GlassGrid,
  volume: Float32Array,
  o: Vec3,
  r: Vec3,
  inside: boolean,
  limit: number,
): number {
  const { h } = grid;
  let t = h * 0.05,
    previous = t,
    last = 0,
    have = false;
  for (let i = 0; i < 400 && t < limit; i++) {
    const p = glassAdvance(o, r, t);
    const linear = glassSample(grid, volume, p);
    const v =
      Math.abs(linear) > 1.5 * h
        ? linear
        : glassSample(grid, volume, p, 3, true);
    if (v < 0 !== inside) {
      if (!have) {
        if (i < 2) {
          t += h * 0.15;
          continue;
        }
        return t;
      }
      let a = previous,
        b = t,
        fa = last,
        fb = v,
        m = t;
      for (let j = 0; j < 6; j++) {
        m = a + (b - a) * clamp(fa / (fa - fb), 0.05, 0.95);
        const d = glassSample(grid, volume, glassAdvance(o, r, m), 3, true);
        if (d < 0 === inside) {
          a = m;
          fa = d;
        } else {
          b = m;
          fb = d;
        }
        if (Math.abs(d) < h * 0.002) break;
      }
      return m;
    }
    previous = t;
    last = v;
    have = true;
    t += Math.max(Math.abs(v) * 0.93, h * 0.12);
  }
  return -1;
}

export function glassBeer(
  grid: GlassGrid,
  volume: Float32Array,
  o: Vec3,
  r: Vec3,
  t: number,
  tint: number,
): Vec3 {
  const a: Vec3 = [0, 0, 0];
  if (tint > 0) {
    const count = clamp(Math.floor(t / (grid.h * 2)) + 1, 2, 12);
    for (let i = 0; i < count; i++) {
      const p = glassAdvance(o, r, (t * (i + 0.5)) / count);
      const c = [0, 1, 2].map((k) => glassSample(grid, volume, p, k));
      const m = Math.max(...c, 1e-6);
      for (let k = 0; k < 3; k++)
        a[k] -= (Math.log(0.12 + (0.88 * c[k]) / m) * tint) / count;
    }
  }
  return (tint > 0 ? a : DIELECTRIC_ABSORPTION).map((v) =>
    dielectricBeerThroughput(v, t, grid.radius),
  ) as Vec3;
}

export function glassSplit(r: Vec3, n: Vec3, inside: boolean) {
  const from = inside ? DIELECTRIC_IOR : 1,
    to = inside ? 1 : DIELECTRIC_IOR;
  const cosine = clamp(Math.abs(dot(r, n)), 0, 1);
  return {
    reflectance: dielectricFresnel(cosine, from, to),
    reflected: glassUnit(glassAdvance(r, n, -2 * dot(r, n))),
    transmitted: dielectricRefract(r, n, from, to).direction,
  };
}

/** Straight shadow corridor, tinted by the segment integral and both
 * interface losses. The light map only has to change with the medium. */
export function glassShadow(
  grid: GlassGrid,
  volume: Float32Array,
  origin: Vec3,
  tint: number,
  r = GLASS_LIGHT,
): Vec3 {
  let o = glassAdvance(
    origin,
    r,
    Math.max(0, glassInterval(grid, origin, r)[0]),
  );
  let T: Vec3 = [1, 1, 1];
  let inside = false;
  for (let k = 0; k < 24; k++) {
    const t = glassCrossing(
      grid,
      volume,
      o,
      r,
      inside,
      glassInterval(grid, o, r)[1],
    );
    if (t < 0) break;
    const p = glassAdvance(o, r, t);
    if (inside) T = times(T, glassBeer(grid, volume, o, r, t, tint));
    T = scale(
      T,
      1 - glassSplit(r, glassNormal(grid, volume, p), inside).reflectance,
    );
    if (Math.max(...T) < 0.01) return [0, 0, 0];
    inside = !inside;
    o = glassAdvance(p, r, grid.h * 0.05);
  }
  return T;
}

/** Where a ray meets the floor, and how much of it the distance leaves in the
 * picture. Null for a ray that shows none. */
function glassFloorHit(
  { center, radius, pattern }: GlassRoom,
  o: Vec3,
  r: Vec3,
): { t: number; p: Vec3; seen: number } | null {
  const y = center[1] - 1.02 * radius;
  if (pattern < 0 || r[1] >= -1e-6 || o[1] <= y) return null;
  const t = (y - o[1]) / r[1];
  const p = glassAdvance(o, r, t);
  const away = Math.hypot(p[0] - center[0], p[2] - center[2]);
  const fade = clamp((away / radius - 4) / 6, 0, 1);
  return fade === 1 ? null : { t, p, seen: 1 - fade * fade * (3 - 2 * fade) };
}

export function glassRear(
  room: GlassRoom,
  o: Vec3,
  r: Vec3,
  sky: Vec3,
  shadow: (p: Vec3) => Vec3,
  pixelAngle = 0,
): Vec3 {
  const floor = glassFloorHit(room, o, r);
  if (!floor) return sky.map((c) => c ** 2.2) as Vec3;
  const { t, p, seen } = floor;
  const x = p[0] - room.center[0],
    z = p[2] - room.center[2];
  const cell = Math.max(room.tileScale * room.radius, 1e-4);
  const even = (Math.floor(x / cell) + Math.floor(z / cell)) % 2 === 0;
  const tone = room.pattern === 1 && even ? 0.035 : 1;
  const pentagrid = room.pentagrid;
  const neutral = room.floorAlbedo ?? GLASS_FLOOR_ALBEDO;
  const albedo =
    room.pattern === 2 && pentagrid
      ? pentagridFloorTone(
          pentagrid.derived,
          pentagrid.block.colorRule,
          pentagrid.block.grout,
          x,
          z,
          Math.max(Number.EPSILON, t * pixelAngle),
          neutral,
        )
      : neutral.map((value) => value * tone);
  const sh = shadow(p);
  const { direction, ambient, floorTint } = glassLighting(room);
  const fogDistance = t - clamp(dot(glassAdvance(room.center, o, -1), r), 0, t);
  const clear = 1 - glassFog(fogDistance, room, room.fog?.density ?? 1);
  return sky.map((bg, k) => {
    const light =
      (ambient + sh[k] * (1 - ambient) * direction[1]) * floorTint[k];
    const color = (light + room.emission) ** (1 / 2.2) * albedo[k];
    const far = glassFogColor(bg, k, room);
    return (bg + (far + (color - far) * clear - bg) * seen) ** 2.2;
  }) as Vec3;
}

/** Surface's depth fog: how much of a thing is lost so far off. */
function glassFog(distance: number, room: GlassRoom, density: number): number {
  return 1 - Math.exp(-0.12 * ((distance * density) / room.radius) ** 2);
}

/** What a channel fades to: the backdrop, as far as no tint is set. */
function glassFogColor(bg: number, k: number, { fog }: GlassRoom): number {
  return fog ? bg + (fog.tint[k] - bg) * fog.strength : bg;
}

/** The scene's fog over the glass itself, `depth` along the ray from where it
 * enters the ball around the glass. The studio has none. */
export function glassFogged(
  room: GlassRoom,
  light: Vec3,
  depth: number,
  sky: Vec3,
): Vec3 {
  if (!room.fog) return light;
  const lost = glassFog(depth, room, room.fog.density);
  return light.map((c, k) => {
    const shown = c ** (1 / 2.2);
    return (shown + (glassFogColor(sky[k], k, room) - shown) * lost) ** 2.2;
  }) as Vec3;
}

export interface GlassRay {
  o: Vec3;
  r: Vec3;
  inside: boolean;
  depth: number;
  throughput: Vec3;
}

export interface GlassTrace {
  grid: GlassGrid;
  volume: Float32Array;
  tint: number;
  /** Width of the normal sampling footprint in cells after the first bend. */
  secondaryFootprint?: number;
  random: () => number;
  rear: (o: Vec3, r: Vec3) => Vec3;
  core?: (o: Vec3, r: Vec3, limit: number) => { t: number; color: Vec3 } | null;
  /** Told when the camera's own ray meets something: how far that is from
   * where the ray enters the ball around the glass. */
  met?: (depth: number) => void;
}

/** Follow both children at the first two interfaces. Subsequent choices are
 * importance sampled, so their weights are already in the probability. */
export function traceGlass(scene: GlassTrace, eye: Vec3, dir: Vec3): Vec3 {
  const { grid, volume, tint } = scene;
  const insideEye =
    Math.hypot(...glassAdvance(eye, grid.center, -1)) < grid.bound &&
    glassSample(grid, volume, eye, 3, true) < 0;
  const stack: GlassRay[] = [
    { o: eye, r: dir, inside: insideEye, depth: 0, throughput: [1, 1, 1] },
  ];
  let sum: Vec3 = [0, 0, 0];
  for (let guard = 0; guard < 260 && stack.length; guard++) {
    const ray = stack.pop()!;
    const { r, inside } = ray;
    const [start, end] = glassInterval(grid, ray.o, r);
    const travel = inside ? 0 : Math.max(0, start);
    const o = glassAdvance(ray.o, r, travel);
    const t = glassCrossing(grid, volume, o, r, inside, end - travel);
    let thr = ray.throughput;
    const core = inside && scene.core?.(o, r, t < 0 ? end - travel : t);
    if (core) {
      if (guard === 0) scene.met?.(core.t);
      const beer = glassBeer(grid, volume, o, r, core.t, tint);
      sum = glassAdvance(sum, times(times(thr, beer), core.color), 1);
      continue;
    }
    if (t < 0) {
      sum = glassAdvance(sum, times(thr, scene.rear(ray.o, r)), 1);
      continue;
    }
    if (guard === 0) scene.met?.(t);
    if (inside) thr = times(thr, glassBeer(grid, volume, o, r, t, tint));
    const depth = ray.depth + 1;
    if (depth > 200 || Math.max(...thr) < 0.004) continue;
    const p = glassAdvance(o, r, t);
    const width = scene.secondaryFootprint ?? 0;
    const at =
      width > 0 && depth > 1
        ? (p.map((v) => v + (scene.random() - 0.5) * width * grid.h) as Vec3)
        : p;
    const n = glassNormal(grid, volume, at);
    const { reflected, transmitted, reflectance: f } = glassSplit(r, n, inside);
    const off = grid.h * 0.02 * (inside ? -1 : 1);
    const split = depth <= 2 && f < 1;
    const reflect = f >= 1 || split || scene.random() < f;
    if (reflect)
      stack.push({
        o: glassAdvance(p, n, off),
        r: reflected,
        inside,
        depth,
        throughput: split ? scale(thr, f) : thr,
      });
    if (split || !reflect)
      stack.push({
        o: glassAdvance(p, n, -off),
        r: transmitted,
        inside: !inside,
        depth,
        throughput: split ? scale(thr, 1 - f) : thr,
      });
  }
  return sum;
}

/** The place that this ray of the camera shows, for the click that picks what
 * is sharp: on the glass, on what it holds when the camera is inside, or on the
 * floor. Null for the sky. */
export function glassPlace(
  scene: GlassTrace,
  room: GlassRoom,
  eye: Vec3,
  dir: Vec3,
): Vec3 | null {
  let depth = -1;
  const met = (at: number) => {
    depth = at;
  };
  traceGlass({ ...scene, met }, eye, dir);
  if (depth < 0) return glassFloorHit(room, eye, dir)?.p ?? null;
  const front = Math.max(0, glassInterval(scene.grid, eye, dir)[0]);
  return glassAdvance(eye, dir, front + depth);
}
