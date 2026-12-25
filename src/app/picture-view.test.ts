import type { Vec3 } from "../fractal/types";
import {
  openingPose,
  pictureCamera,
  pictureOnCanvas,
  type PictureCamera,
} from "./picture-view";

const WIDE = { width: 1600, height: 900 };
const TALL = { width: 500, height: 1000 };
const POSE = { target: [1, 2, 3] as Vec3, radius: 4, theta: 0.7, phi: 1.1 };

/** Where a place lands on the picture: -1 to 1 from its left to its right and
 * from its bottom to its top. */
function seen(camera: PictureCamera, place: Vec3): [number, number] {
  const from = place.map((v, axis) => v - camera.position[axis]);
  const along = (axis: Vec3): number =>
    from.reduce((sum, v, at) => sum + v * axis[at], 0);
  const span = along(camera.forward) * camera.slope;
  return [along(camera.right) / span, along(camera.up) / span];
}

const beside = (axis: number, by: number): Vec3 =>
  POSE.target.map((v, at) => (at === axis ? v + by : v)) as Vec3;

describe("the camera of a picture", () => {
  it("has the target in the middle, and up above it", () => {
    const camera = pictureCamera(POSE, WIDE);
    const [x, y] = seen(camera, POSE.target);
    expect(x).toBeCloseTo(0);
    expect(y).toBeCloseTo(0);
    const [upX, upY] = seen(camera, beside(1, 0.5));
    expect(upX).toBeCloseTo(0);
    expect(upY).toBeGreaterThan(0);
  });

  it("turns with the scene's own roll", () => {
    const camera = pictureCamera({ ...POSE, roll: Math.PI / 2 }, WIDE);
    const [x, y] = seen(camera, beside(1, 0.5));
    expect(y).toBeCloseTo(0, 1);
    expect(Math.abs(x)).toBeGreaterThan(0.05);
  });

  it("shows the middle square of the canvas, wide or tall", () => {
    // A place at the upper edge of a wide canvas is at that of its picture. A
    // tall one's picture only reaches as far up as the canvas is wide.
    const height = Math.tan(pictureCamera(POSE, WIDE).fov / 2);
    expect(pictureCamera(POSE, WIDE).slope).toBeCloseTo(height);
    expect(pictureCamera(POSE, TALL).slope).toBeCloseTo(height / 2);
    expect(pictureOnCanvas(WIDE, 90)).toEqual({
      extent: [160, 90],
      offset: [35, 0],
    });
    expect(pictureOnCanvas(TALL, 100)).toEqual({
      extent: [100, 200],
      offset: [0, 50],
    });
  });

  it("magnifies by the scene's own lens", () => {
    const near = seen(pictureCamera({ ...POSE, fov: 5 }, WIDE), beside(1, 0.1));
    const far = seen(pictureCamera(POSE, WIDE), beside(1, 0.1));
    expect(near[1]).toBeGreaterThan(far[1] * 5);
  });

  it("has all of a scene in view that saved no view", () => {
    const bounds = {
      minX: -2,
      maxX: 4,
      minY: -1,
      maxY: 1,
      minZ: 0,
      maxZ: 3,
      minR: 0,
      maxR: 4,
    };
    const camera = pictureCamera(openingPose(bounds, WIDE), WIDE);
    for (const x of [bounds.minX, bounds.maxX]) {
      for (const y of [bounds.minY, bounds.maxY]) {
        for (const z of [bounds.minZ, bounds.maxZ]) {
          const [across, up] = seen(camera, [x, y, z]);
          expect(Math.abs(across)).toBeLessThan(1);
          expect(Math.abs(up)).toBeLessThan(1);
        }
      }
    }
  });
});
