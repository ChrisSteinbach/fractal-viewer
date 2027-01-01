import { identityRotorPair, rotateInPlane } from "../view/rotor4";
import { degToRad } from "./editor-axis";
import { parameterSweep, sweepParameters } from "./evolution-parameter-sweep";
import { toSnapshot } from "./scene-snapshot";
import { initialState } from "./state-initial";

it("keeps the original scene at the center and varies only two selected map settings", () => {
  const scene = toSnapshot(initialState(false));
  scene.camera = { target: [0.1, 0, -0.5], radius: 5, theta: 0.7, phi: 1.2 };
  const before = structuredClone(scene);
  const horizontal = { parameter: "rotation-x", step: 5 };
  const vertical = { parameter: "scale-y", step: 0.05 };
  const grid = parameterSweep(scene, 0, horizontal, vertical);
  expect(grid).toHaveLength(25);
  expect(grid[12].scene).toEqual(before);
  const map = before.transforms[0];
  expect(grid[0].scene).toEqual({
    ...before,
    transforms: [
      {
        ...map,
        rotation: [
          map.rotation[0] - degToRad(10),
          map.rotation[1],
          map.rotation[2],
        ],
        scale: [map.scale[0], map.scale[1] + 0.1, map.scale[2]],
      },
      ...before.transforms.slice(1),
    ],
  });
  expect(grid.slice(0, 5).map((cell) => cell.y)).toEqual(
    Array(5).fill(grid[0].y),
  );
  expect(
    grid.filter((_, index) => index % 5 === 0).map((cell) => cell.x),
  ).toEqual(Array(5).fill(grid[0].x));
  expect(parameterSweep(scene, 0, horizontal, vertical)).toEqual(grid);
  expect(scene).toEqual(before);
});

it("offers W-plane rotation in 4D and marks only the out-of-range combinations", () => {
  const scene = toSnapshot(initialState(false));
  expect(sweepParameters(scene).map(({ id }) => id)).not.toContain(
    "rotation-xw",
  );
  scene.fourD = {
    pair: rotateInPlane(identityRotorPair(), "yw", 0.3),
    sliceOn: true,
    sliceCenter: 0.25,
    sliceThickness: 0,
    sliceRelColor: false,
  };
  scene.transforms[0] = {
    ...scene.transforms[0],
    w: { position: 0.4, rotation: { xw: degToRad(175), yw: 0.2 } },
  };
  const grid = parameterSweep(
    scene,
    0,
    { parameter: "rotation-xw", step: 10 },
    { parameter: "position-w", step: 0.1 },
  );
  expect(grid[12].scene).toEqual(scene);
  expect(grid[0].scene?.fourD).toEqual(scene.fourD);
  expect(grid[0].scene?.transforms[0].w?.position).toBeCloseTo(0.6);
  expect(grid[0].scene?.transforms[0].w?.rotation?.xw).toBeCloseTo(
    degToRad(155),
  );
  expect(grid[0].scene?.transforms[0].w?.rotation?.yw).toBe(0.2);
  expect(grid.filter((cell) => cell.scene === null)).toHaveLength(10);
  expect(grid[3]).toMatchObject({
    scene: null,
    reason: "Rotation XW is outside its range.",
  });
});

it("refuses axes that edit the same setting or have a nonpositive step", () => {
  const scene = toSnapshot(initialState(false));
  const horizontal = { parameter: "position-x", step: 0.1 };
  expect(parameterSweep(scene, 0, horizontal, horizontal)).toEqual([]);
  expect(
    parameterSweep(scene, 0, horizontal, { parameter: "position-y", step: 0 }),
  ).toEqual([]);
});

it("keeps a mirrored W scale while sweeping the final transform's W position", () => {
  const scene = toSnapshot(initialState(false));
  scene.fourD = {
    pair: identityRotorPair(),
    sliceOn: false,
    sliceCenter: 0,
    sliceThickness: 0,
    sliceRelColor: false,
  };
  scene.finalTransform = { ...scene.transforms[0], w: { scale: -1.4 } };
  const grid = parameterSweep(
    scene,
    "final",
    { parameter: "position-w", step: 0.1 },
    { parameter: "position-x", step: 0.1 },
  );
  expect(grid[12].scene).toEqual(scene);
  expect(grid[13].scene?.finalTransform?.w).toEqual({
    scale: -1.4,
    position: 0.1,
  });
  expect(grid[13].scene?.transforms).toEqual(scene.transforms);
});
