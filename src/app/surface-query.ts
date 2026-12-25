/**
 * The address bar's switches for measuring Surface. They choose how a picture
 * is drawn, never what it shows, and no copied link carries them.
 */
import type { LatticePresentationPolicy } from "../fractal/lattice-march";

export interface SurfaceQuery {
  /** `?surfacegl`: draw on WebGL. It wins over `?surfacecompute`. */
  readonly webglOnly: boolean;
  /** `?surfacecompute`: draw on WebGPU even what WebGL draws quicker. Which
   * engine suits which scene can only be measured where both can draw it: until
   * this switch was there, 4D kaleidoscopes went to WebGL, which turned out
   * 12 times slower. Plain affine 3D is the one kind left that prefers it. */
  readonly computeForced: boolean;
  /** `?surfacemaxrays=N`: no frame asks the device for more rays. A device sets
   * such a limit itself, and a picture beyond it is drawn in tiles. That takes
   * minutes at its real size; a small N makes a cheap picture do the same
   * (scripts/surface-export-tile.verify.mjs). */
  readonly maxRays: number | null;
  /** `?latticewindow=…&latticefade=…`: where the endless lattice fades out, for
   * the sweep that chose the shipped place. */
  readonly latticeFade: LatticePresentationPolicy | undefined;
}

export function parseSurfaceQuery(search: string): SurfaceQuery {
  const query = new URLSearchParams(search);
  const number = (name: string) => Number(query.get(name) ?? NaN);
  const maxRays = Number.parseInt(query.get("surfacemaxrays") ?? "", 10);
  const outerRadiusMult = number("latticewindow");
  const fadeStartRadiusMult = number("latticefade");
  return {
    webglOnly: query.has("surfacegl"),
    computeForced: query.has("surfacecompute"),
    maxRays: Number.isFinite(maxRays) && maxRays > 0 ? maxRays : null,
    latticeFade:
      Number.isFinite(outerRadiusMult) &&
      outerRadiusMult >= 1 &&
      fadeStartRadiusMult >= 0 &&
      fadeStartRadiusMult <= outerRadiusMult
        ? { outerRadiusMult, fadeStartRadiusMult }
        : undefined,
  };
}
