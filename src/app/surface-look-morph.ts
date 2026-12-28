/**
 * THE SURFACE LOOK MORPH: how a continuous-motion Surface block's inside leg
 * blends the parts of the render that are not geometry. `lerpSystem` carries
 * the system (the transforms, the shape trap's pose, the condensation band),
 * the background tween already crossfades the backdrop on every morph leg,
 * and this module carries the rest: the light, the color ramp, the floor, the
 * fog and the balloon's look. The Surface sibling of
 * `src/fractal/flame-look-morph.ts`, on that module's rules:
 *
 * - NUMBERS LERP. Periodic ones turn the nearest way round through
 *   morph.ts's `nearestAngle`: the light's azimuth (period 360°, wrapped back
 *   into the panel's [-180, 180)), the pentagrid floor's phason shifts
 *   (period 1) and its rotation (period 72°, the grid's own symmetry; the
 *   floor's resolver wraps both back into their domains, as it does any
 *   authored block's). A lighting rig blends as the renderer reads it, both
 *   ends through `resolveSurfaceLighting` first, so a light's facing normal
 *   lerps as a unit direction whatever length it was authored at; every
 *   consumer re-resolves the blend, and the resolver's fallback catches the
 *   one degenerate sample (exactly antipodal normals at t = 0.5).
 * - THE COLOR RAMP BLENDS AS THE LUT THE TRACER SAMPLES: entry-wise, on
 *   `surfaceColorLUT`'s output rather than on palette specs (flames' blend
 *   uses `paletteBlender`). The Surface ramp depends on more than the
 *   palette: the color source picks which palette it reads, and the
 *   explorer's gamma bends the height/radius ramps. The LUT is the one place
 *   where every input is already resolved. It blends only while both ends
 *   share a color source. Across a source change it switches with the
 *   source, because the two LUTs index different coordinates. The balloon's
 *   own palette blends the same way, and Inherit (no LUT) switches. An
 *   unchanged LUT stays `from`'s array throughout, so the caller can skip
 *   re-uploading it by identity.
 * - THE CAMERA EXPOSURE BLENDS IN STOPS, and fades in or out where only one
 *   end has one (`surfaceExposureBlend`). It is a field of its own here
 *   because the blended rig cannot say "half classic, half exposed", and a
 *   switch at t = 0.5 would jump the whole picture's brightness at once.
 * - REAL LIGHT FADES IN OR OUT where only one end has it: `realLight` is its
 *   share of the picture, and a picture in between is drawn in both lights and
 *   mixed (`surface-compute.ts`). It is a field of its own here for the
 *   exposure's reason.
 * - THE FOCUS MOVES IN A STRAIGHT LINE from one end's place to the other's. An
 *   end that names none has the centre of its shape. Both naming none stays
 *   none: the focus then follows the centre of the shape as it morphs. An end
 *   without Depth of Field has the other's focus, or the blur that comes in
 *   would look for its place first.
 * - A LENS OPENS AND CLOSES. Between two ends in real light its blur lerps,
 *   down to none for an end without Depth of Field. Where only one end has
 *   real light, each light keeps its own blur and takes it along as it fades
 *   (`ordinaryBlur`). Between two ends in ordinary light depth of field
 *   switches like everything below.
 * - EVERYTHING ELSE SWITCHES AT t = 0.5: the color source, the floor
 *   pattern, the settle's sample count, the pentagrid's
 *   color rule and palette, the floor's palette tie. The blended params
 *   spread the midpoint's side, so a SurfaceParams field added later rides
 *   the switch instead of dropping out of a leg.
 * - COMPILE-GATED FIELDS NEVER DIFFER INSIDE AN ADMITTED LEG. Lighting
 *   presence and the light count, the floor and the balloon decide the
 *   program, and `surface-block-leg.ts` refuses a leg that changes them. The
 *   morph stays total anyway: a rig that cannot blend switches at t = 0.5.
 * - ENDPOINTS ARE EXACT BY REFERENCE (`t <= 0` returns `from`, `t >= 1`
 *   returns `to`), `lerpSystem`'s contract, so a block's arrival shows the
 *   keyframe's own look rather than a re-derived copy of it.
 *
 * One module serves both dimensions. Both GLSL tracers and the compute
 * renderer read the one SurfaceParams document (`scene.surface.setSurfaceParams`
 * packs both materials and snapshots it for the compute frame spec), the one
 * color LUT, and the one fog and balloon pair, so the 4D twin has nothing to
 * restate. Every field here is live on both engines: uniforms on WebGL,
 * frame-spec fields (the LUTs versioned) on compute.
 */
import { nearestAngle } from "../fractal/morph";
import { buildPaletteLUT } from "../fractal/palette";
import { resolveFloorPentagrid } from "../fractal/pentagrid-floor";
import type { FloorPentagrid } from "../fractal/pentagrid-floor";
import {
  resolveSurfaceExposure,
  surfaceExposureBlend,
} from "../fractal/surface-exposure";
import type { SurfaceExposure } from "../fractal/surface-exposure";
import { realLightLensBlur, surfaceExposureStops } from "../fractal/real-light";
import { resolveSurfaceLighting } from "../fractal/surface-lighting";
import type {
  SurfaceDiskLight,
  SurfaceLighting,
} from "../fractal/surface-lighting";
import type { Vec3 } from "../fractal/types";
import { hexToRgb01 } from "./constants";
import { surfaceColorLUT } from "./control-spec";
import { resolveBalloonPalette } from "./state";
import type { AppState, SurfaceParams } from "./state";

/** The non-geometry half of a Surface render that a block leg blends, in the
 * vocabulary of the scene setters that install it. */
export interface SurfaceLook {
  /** `scene.surface.setSurfaceParams`'s document: the light, the color source and
   * speed, the environment light, the floor, depth of field, the rig. */
  surface: SurfaceParams;
  /** `scene.surface.setSurfaceExposure`'s camera exposure; null is the classic
   * picture. It wins over the rig's own field, which a blend cannot carry. */
  exposure: SurfaceExposure | null;
  /** `scene.surface.setSurfaceRealLightShare`'s pair: how much of the picture is in
   * real light, 0 to 1, */
  realLight: number;
  /** and how much of its own blur the rest of it has, 0 or 1. */
  ordinaryBlur: number;
  /** `scene.surface.setSurfaceColorLUT`'s 256×3 ramp ({@link surfaceColorLUT});
   * null for the per-map `"transform"` source, which samples no ramp. */
  colorLUT: Float32Array | null;
  /** `scene.setFogDensity`. */
  fogDensity: number;
  /** `scene.setFogTint`'s pair, the tint as sRGB in [0, 1]. */
  fogTint: Vec3;
  fogTintStrength: number;
  /** `scene.surface.setSurfaceBalloonRadius`'s multiplier. */
  balloonRadius: number;
  /** `scene.setBalloonTint`'s pair, the tint as sRGB in [0, 1]. */
  balloonTint: Vec3;
  balloonTintStrength: number;
  /** `scene.setBalloonPalette`'s LUT; null is Inherit. */
  balloonLUT: Float32Array | null;
}

/** The look `state` shows: what a leg's two ends are taken through. Real light
 * develops it only where WebGPU can draw that. */
export function surfaceLookOf(
  state: AppState,
  computeAvailable = true,
): SurfaceLook {
  const balloonPalette = resolveBalloonPalette(state);
  const real = computeAvailable && state.surface.realLight !== undefined;
  return {
    surface: state.surface,
    exposure: resolveSurfaceExposure(surfaceExposureStops(state.surface, real)),
    realLight: real ? 1 : 0,
    ordinaryBlur: state.surface.depthOfField ? 1 : 0,
    colorLUT: surfaceColorLUT(state),
    fogDensity: state.fogDensity,
    fogTint: hexToRgb01(state.fogTint),
    fogTintStrength: state.fogTintStrength,
    balloonRadius: state.balloonRadius,
    balloonTint: hexToRgb01(state.balloonTint),
    balloonTintStrength: state.balloonTintStrength,
    balloonLUT:
      balloonPalette === null ? null : buildPaletteLUT(balloonPalette),
  };
}

/**
 * A per-sample look blender for one leg (module doc). `t` is the same morph
 * parameter the leg's `lerpSystem` sample uses. `centers` is where the shape
 * has its middle at both ends (`surface-block-leg.ts`'s balls). Everything
 * that does not depend on `t` (the resolved rigs, whether each LUT changes) is
 * settled once here, not per sample.
 */
export function surfaceLookMorph(
  from: SurfaceLook,
  to: SurfaceLook,
  centers: readonly [Vec3, Vec3],
): (t: number) => SurfaceLook {
  const params = surfaceParamsBlender(from.surface, to.surface);
  const focus = focusBlender(from.surface, to.surface, centers);
  const blur = blurBlender(from, to);
  const colorLUT =
    from.surface.colorSource === to.surface.colorSource
      ? lutBlender(from.colorLUT, to.colorLUT)
      : (t: number) => (t < 0.5 ? from.colorLUT : to.colorLUT);
  const balloonLUT = lutBlender(from.balloonLUT, to.balloonLUT);
  return (t) => {
    if (t <= 0) return from;
    if (t >= 1) return to;
    const surface = params(t);
    const { depthOfField, lens, ordinaryBlur } = blur(t);
    surface.depthOfField = depthOfField;
    if (lens !== null && realLightLensBlur(surface) !== lens)
      surface.realLight = { ...surface.realLight, blur: lens };
    const place = focus(t);
    if (place === undefined) delete surface.focus;
    else surface.focus = place;
    return {
      surface,
      exposure: surfaceExposureBlend(from.exposure, to.exposure, t),
      realLight: lerp(from.realLight, to.realLight, t),
      ordinaryBlur,
      colorLUT: colorLUT(t),
      fogDensity: lerp(from.fogDensity, to.fogDensity, t),
      fogTint: lerpVec3(from.fogTint, to.fogTint, t),
      fogTintStrength: lerp(from.fogTintStrength, to.fogTintStrength, t),
      balloonRadius: lerp(from.balloonRadius, to.balloonRadius, t),
      balloonTint: lerpVec3(from.balloonTint, to.balloonTint, t),
      balloonTintStrength: lerp(
        from.balloonTintStrength,
        to.balloonTintStrength,
        t,
      ),
      balloonLUT: balloonLUT(t),
    };
  };
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

const lerpVec3 = (a: Vec3, b: Vec3, t: number): Vec3 => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
];

/** Lerp the nearest way round a circle of `period`. */
const turn = (a: number, b: number, t: number, period: number): number =>
  lerp(a, nearestAngle(a, b, period), t);

/** The azimuth's turn, wrapped back into the panel's [-180, 180). */
function turnAzimuth(a: number, b: number, t: number): number {
  const degrees = turn(a, b, t, 360);
  return degrees - 360 * Math.floor((degrees + 180) / 360);
}

/** Entry-wise LUT blend. A LUT equal at both ends stays `a` (the same
 * array); a missing side, or a length mismatch, switches at t = 0.5. Only
 * ever called with t inside (0, 1): {@link surfaceLookMorph} returns the
 * endpoints by reference before reaching it. */
function lutBlender(
  a: Float32Array | null,
  b: Float32Array | null,
): (t: number) => Float32Array | null {
  if (a === null || b === null || a.length !== b.length) {
    return (t) => (t < 0.5 ? a : b);
  }
  if (a.every((value, i) => value === b[i])) return () => a;
  return (t) => {
    const out = new Float32Array(a.length);
    for (let i = 0; i < a.length; i++) out[i] = lerp(a[i], b[i], t);
    return out;
  };
}

function surfaceParamsBlender(
  a: SurfaceParams,
  b: SurfaceParams,
): (t: number) => SurfaceParams {
  const lighting = lightingBlender(a.lighting, b.lighting);
  const pentagrid = pentagridBlender(a.floorPentagrid, b.floorPentagrid);
  const realLight = a.realLight ?? b.realLight;
  // Where only one end has real light, its share takes the mist along.
  const mist = [a, b].map((end) => (end.realLight ?? realLight)?.mist ?? 0);
  return (t) => {
    const out: SurfaceParams = {
      ...(t < 0.5 ? a : b),
      lightAzimuth: turnAzimuth(a.lightAzimuth, b.lightAzimuth, t),
      lightElevation: lerp(a.lightElevation, b.lightElevation, t),
      ambient: lerp(a.ambient, b.ambient, t),
      colorSpeed: lerp(a.colorSpeed, b.colorSpeed, t),
      envLight: lerp(a.envLight, b.envLight, t),
      floorTileScale: lerp(a.floorTileScale, b.floorTileScale, t),
      floorEmission: lerp(a.floorEmission, b.floorEmission, t),
    };
    // Each blender returns the midpoint side's own value whenever it
    // switches (absent included), which the spread above already placed.
    const rig = lighting(t);
    if (rig !== undefined) out.lighting = rig;
    const grid = pentagrid(t);
    if (grid !== undefined) out.floorPentagrid = grid;
    // On all the way: its share does the fading.
    if (realLight !== undefined) {
      const { mist: _ends, ...rest } = realLight;
      const some = lerp(mist[0], mist[1], t);
      out.realLight = some > 0 ? { ...rest, mist: some } : rest;
    }
    return out;
  };
}

/** Where the picture is sharp, or nothing where no end says so. */
function focusBlender(
  from: SurfaceParams,
  to: SurfaceParams,
  centers: readonly [Vec3, Vec3],
): (t: number) => Vec3 | undefined {
  const [a, b] = [
    (from.depthOfField || !to.depthOfField ? from : to).focus,
    (to.depthOfField || !from.depthOfField ? to : from).focus,
  ];
  if (a === undefined && b === undefined) return () => undefined;
  return (t) => lerpVec3(a ?? centers[0], b ?? centers[1], t);
}

/** Depth of field by the light that each end really has: the blur of its lens,
 * or null between two ends in ordinary light, and whether the ordinary light
 * has a blur of its own. An end without one of the two lights takes that
 * light's from the other end, where alone it is seen. */
function blurBlender(
  from: SurfaceLook,
  to: SurfaceLook,
): (t: number) => {
  depthOfField: boolean;
  lens: number | null;
  ordinaryBlur: number;
} {
  const lit = [from, to].find(({ realLight }) => realLight > 0);
  if (lit === undefined) {
    return (t) => {
      const { surface, ordinaryBlur } = t < 0.5 ? from : to;
      return { depthOfField: surface.depthOfField, lens: null, ordinaryBlur };
    };
  }
  const [a, b] = [from, to].map((end) =>
    realLightLensBlur((end.realLight > 0 ? end : lit).surface),
  );
  const { ordinaryBlur } = from.realLight > 0 ? to : from;
  return (t) => {
    const lens = lerp(a, b, t);
    return { depthOfField: lens > 0 || ordinaryBlur > 0, lens, ordinaryBlur };
  };
}

/** A same-count rig blends light by light, on the resolved ends; anything
 * else (absent on either side, a different count) switches at t = 0.5. */
function lightingBlender(
  a: SurfaceLighting | undefined,
  b: SurfaceLighting | undefined,
): (t: number) => SurfaceLighting | undefined {
  if (a === undefined || b === undefined) return (t) => (t < 0.5 ? a : b);
  const ra = resolveSurfaceLighting(a);
  const rb = resolveSurfaceLighting(b);
  if (ra.lights.length !== rb.lights.length) return (t) => (t < 0.5 ? a : b);
  return (t) => ({
    lights: ra.lights.map((light, i) => blendLight(light, rb.lights[i], t)),
    ambient: lerpVec3(ra.ambient, rb.ambient, t),
    specular: lerp(ra.specular, rb.specular, t),
    roughness: lerp(ra.roughness, rb.roughness, t),
  });
}

function blendLight(
  a: SurfaceDiskLight,
  b: SurfaceDiskLight,
  t: number,
): SurfaceDiskLight {
  return {
    position: lerpVec3(a.position, b.position, t),
    normal: lerpVec3(a.normal, b.normal, t),
    radius: lerp(a.radius, b.radius, t),
    color: lerpVec3(a.color, b.color, t),
    intensity: lerp(a.intensity, b.intensity, t),
  };
}

/** The pentagrid floor's block. Absent at both ends stays absent; absent at
 * one end blends against the defaults it means (`resolveFloorPentagrid`). */
function pentagridBlender(
  a: Partial<FloorPentagrid> | undefined,
  b: Partial<FloorPentagrid> | undefined,
): (t: number) => Partial<FloorPentagrid> | undefined {
  if (a === undefined && b === undefined) return () => undefined;
  const ra = resolveFloorPentagrid(a);
  const rb = resolveFloorPentagrid(b);
  return (t) => {
    const side = t < 0.5 ? ra : rb;
    return {
      shifts: [
        turn(ra.shifts[0], rb.shifts[0], t, 1),
        turn(ra.shifts[1], rb.shifts[1], t, 1),
        turn(ra.shifts[2], rb.shifts[2], t, 1),
        turn(ra.shifts[3], rb.shifts[3], t, 1),
        turn(ra.shifts[4], rb.shifts[4], t, 1),
      ],
      rotationDeg: turn(ra.rotationDeg, rb.rotationDeg, t, 72),
      colorRule: side.colorRule,
      palette: side.palette,
      grout: lerp(ra.grout, rb.grout, t),
    };
  };
}
