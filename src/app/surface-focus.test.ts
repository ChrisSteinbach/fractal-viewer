import * as THREE from "three";
import type { Vec3 } from "../fractal/types";
import {
  depthInOrdinaryLight,
  focusMovedTo,
  placeAtDepth,
  type FocusCamera,
} from "./surface-focus";

/** A camera at (0, 0, 5) that looks at the origin. */
function camera(): FocusCamera {
  const it = new THREE.PerspectiveCamera(50, 1.6, 0.01, 100);
  it.position.set(0, 0, 5);
  it.updateMatrixWorld();
  const invProjView = new THREE.Matrix4()
    .multiplyMatrices(it.projectionMatrix, it.matrixWorldInverse)
    .invert()
    .toArray();
  return { invProjView, camPos: [0, 0, 5], camForward: [0, 0, -1] };
}

/** Ordinary light's bytes for something at `depth`, or for the backdrop. */
const bytes = (depth: number | null, radius: number) => (focus: number) => {
  if (depth === null) return [0, 0, 255, 255];
  const off = Math.max(-1, Math.min(1, (depth - focus) / radius));
  return [255, 0, 0, Math.round(128 + 127 * off)];
};

describe("depthInOrdinaryLight", () => {
  it("reads how far off a pixel is from how far it is from the focus", async () => {
    const depth = await depthInOrdinaryLight(5, 2, bytes(4.1, 2));

    expect(Math.abs(depth! - 4.1)).toBeLessThan(2 / 254 + 1e-9);
  });

  it.each([
    ["nearer", 0.7],
    ["farther", 11.3],
  ])("goes on looking for what is several radii %s", async (_, at) => {
    const depth = await depthInOrdinaryLight(5, 1, bytes(at, 1));

    expect(Math.abs(depth! - at)).toBeLessThan(1 / 254 + 1e-9);
  });

  it("finds nothing in the backdrop", async () => {
    expect(await depthInOrdinaryLight(5, 1, bytes(null, 1))).toBeNull();
  });

  it("finds nothing once the picture is given up", async () => {
    expect(await depthInOrdinaryLight(5, 1, () => null)).toBeNull();
  });
});

describe("placeAtDepth", () => {
  it("is straight ahead in the middle of the picture", () => {
    const place = placeAtDepth(camera(), [0, 0], 3);

    place.forEach((x, a) => expect(x).toBeCloseTo([0, 0, 2][a], 9));
  });

  it("is as far off along the view anywhere else in it", () => {
    const [x, y, z] = placeAtDepth(camera(), [1, -1], 3);

    // The edges of a picture 50 degrees high and 1.6 times as wide.
    const edge = 3 * Math.tan((25 * Math.PI) / 180);
    expect(x).toBeCloseTo(1.6 * edge, 9);
    expect(y).toBeCloseTo(-edge, 9);
    expect(z).toBeCloseTo(2, 9);
  });
});

describe("focusMovedTo", () => {
  const eye = { camPos: [0, 0, 5] as Vec3, camForward: [0, 0, -1] as Vec3 };

  it("moves the sharp place along the line that the camera sees it on", () => {
    expect(focusMovedTo(2, [1, 0.5, 1], eye)).toEqual([0.5, 0.25, 3]);
  });

  it.each([
    ["behind the camera", [0, 1, 9]],
    ["far to its side", [8, 0, 4]],
  ] as [string, Vec3][])(
    "starts straight ahead where the last place is %s",
    (_, focus) => {
      expect(focusMovedTo(2, focus, eye)).toEqual([0, 0, 3]);
    },
  );
});
