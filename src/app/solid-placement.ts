/** The floor follows the displayed cloud. Balloon inversion follows the
 * installed voxel grid. A finite tiling supplies its own origin ball. */
import type { SurfaceBall } from "../fractal/surface-de";
import type { Vec3 } from "../fractal/types";
function origin(radius: number): SurfaceBall {
  return { center: [0, 0, 0], radius };
}
export function solidFloorBall(
  cloud: SurfaceBall | null,
  finiteRadius?: number,
): SurfaceBall | null {
  if (!cloud) return null;
  const ball = finiteRadius === undefined ? cloud : origin(finiteRadius);
  return ball.radius > 0 ? ball : null;
}
export function solidEchoBall(
  finiteRadius: number | null,
  shared: () => SurfaceBall | null,
  gridOrigin: Vec3 | null,
): SurfaceBall | null {
  if (finiteRadius !== null) return origin(finiteRadius);
  const ball = shared();
  return ball && gridOrigin
    ? { center: gridOrigin, radius: ball.radius }
    : ball;
}
