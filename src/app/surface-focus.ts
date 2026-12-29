/**
 * Where Surface's Depth of Field is sharp (`SurfaceParams.focus`), told from a
 * picture and a camera: which place a pixel shows, and which one is so far off.
 */
import { viewDirection } from "./orbit";
import type { Vec3 } from "../fractal/types";

/** A camera as the tracers are told of it. */
export interface FocusCamera {
  invProjView: ArrayLike<number>;
  camPos: Vec3;
  camForward: Vec3;
}

/** What the camera sees of the place that is sharp. */
export interface FocusInView {
  /** How far off it is along the view; not above 0 beside or behind the
   * camera. */
  distance: number;
  /** The radius of the shape, to measure that by. */
  radius: number;
}

/** Ordinary light may show a pixel's place so many radii from the focus. */
const LOOKS = 12;

/**
 * How far off along the view the thing in a pixel is, or null for the backdrop.
 * A picture in ordinary light only keeps how far it is from the focus, in 127
 * steps for a radius of the shape before it and behind it. So `look`, which
 * draws the pixel for a focus and returns its layer bytes, is asked again with
 * the focus a radius on for as long as the thing is out of reach.
 */
export async function depthInOrdinaryLight(
  focus: number,
  radius: number,
  look: (
    focus: number,
  ) => ArrayLike<number> | null | Promise<ArrayLike<number> | null>,
): Promise<number | null> {
  let depth = focus;
  for (let i = 0; i < LOOKS; i++) {
    const layer = await look(depth);
    if (layer === null || layer[0] < 128) return null;
    const off = (layer[3] - 128) / 127;
    depth += off * radius;
    if (Math.abs(off) < 1) break;
  }
  return depth;
}

/** The place so far off along the view that is seen at `x` and `y` in the
 * picture, from -1 to 1 across and up. */
export function placeAtDepth(
  { invProjView, camPos, camForward }: FocusCamera,
  [x, y]: readonly [number, number],
  depth: number,
): Vec3 {
  const rd = viewDirection(invProjView, x, y);
  const ahead = rd.reduce((sum, r, a) => sum + r * camForward[a], 0);
  return camPos.map((e, a) => e + (rd[a] * depth) / ahead) as Vec3;
}

/** A place that is seen at an angle of more than 60° cannot be in the picture:
 * the focus then moves straight ahead of the camera instead. */
const IN_SIGHT = 0.5;

/** The place that is sharp once the focus is moved to `distance`: it stays
 * where it is in the picture. */
export function focusMovedTo(
  distance: number,
  focus: Vec3,
  { camPos, camForward }: Pick<FocusCamera, "camPos" | "camForward">,
): Vec3 {
  const away = focus.map((f, a) => f - camPos[a]);
  const depth = away.reduce((sum, d, a) => sum + d * camForward[a], 0);
  const along =
    depth > IN_SIGHT * Math.hypot(...away)
      ? away.map((d) => d / depth)
      : camForward;
  return camPos.map((e, a) => e + along[a] * distance) as Vec3;
}
