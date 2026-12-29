/** The floor follows the displayed cloud. Balloon inversion follows the
 * installed voxel grid. A finite tiling supplies its own origin ball. */
import type { Ball } from "../fractal/types";
import type { Vec3 } from "../fractal/types";
function origin(radius: number): Ball {
  return { center: [0, 0, 0], radius };
}
export function solidFloorBall(
  cloud: Ball | null,
  finiteRadius?: number,
): Ball | null {
  if (!cloud) return null;
  const ball = finiteRadius === undefined ? cloud : origin(finiteRadius);
  return ball.radius > 0 ? ball : null;
}
export function solidEchoBall(
  finiteRadius: number | null,
  shared: () => Ball | null,
  gridOrigin: Vec3 | null,
): Ball | null {
  if (finiteRadius !== null) return origin(finiteRadius);
  const ball = shared();
  return ball && gridOrigin
    ? { center: gridOrigin, radius: ball.radius }
    : ball;
}
