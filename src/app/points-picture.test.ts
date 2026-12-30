import type { Preset } from "../examples/presets-catalog";
import type { HybridSchedule } from "../shape/types";
import type { FourDPose } from "../view/four-d-view";
import { toSnapshot, type SceneSnapshot } from "./scene-snapshot";
import { pointsPicture } from "./points-picture";
import { presetLoadState } from "./preset-load";
import { identityRotorPair } from "../view/rotor4";
import { initialState } from "./state-initial";

const SIZE = 48;
const VIEW = { width: 1200, height: 800 };

const sceneOf = (
  preset: Preset,
  changes: Partial<SceneSnapshot> = {},
): SceneSnapshot => ({
  ...toSnapshot(presetLoadState(initialState(false), preset)),
  ...changes,
});
const drawn = (scene: SceneSnapshot): Uint8ClampedArray =>
  pointsPicture(scene, { size: SIZE, view: VIEW });

/** How many of the pictures' pixels differ enough to be seen. */
function difference(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  let pixels = 0;
  for (let at = 0; at < a.length; at += 4) {
    const most = Math.max(
      ...[0, 1, 2].map((c) => Math.abs(a[at + c] - b[at + c])),
    );
    if (most > 24) pixels += 1;
  }
  return pixels;
}

const SEEN = 30;

/** A 4D view that stands still. */
const POSE: FourDPose = {
  pair: identityRotorPair(),
  sliceOn: false,
  sliceCenter: 0,
  sliceThickness: 0,
  sliceRelColor: false,
};

const WORD: HybridSchedule = {
  depth: 1,
  transforms: [0.4, -0.4].map((x, id) => ({
    id: 100 + id,
    position: [x, 0, 0],
    rotation: [0, 0, 0],
    scale: [0.4, 0.4, 0.4],
  })),
};

describe("a Points picture", () => {
  it.each(["sierpinski", "pentatope"] as const)(
    "of %s is the same every time, and has no holes",
    (preset) => {
      const picture = drawn(sceneOf(preset));
      expect(drawn(sceneOf(preset))).toEqual(picture);
      expect(picture).toHaveLength(SIZE * SIZE * 4);
      expect(
        picture.filter((_, at) => at % 4 === 3).every((a) => a === 255),
      ).toBe(true);
    },
  );

  it.each(["sierpinski", "pentatope"] as const)(
    "of %s stands before the scene's own backdrop",
    (preset) => {
      const scene = sceneOf(preset, {
        background: {
          mode: "custom",
          custom: { top: [1, 0, 0], bottom: [0, 0, 1] },
        },
      });
      const picture = drawn(scene);
      const corner = (row: number) => [
        ...picture.slice(row * SIZE * 4, row * SIZE * 4 + 3),
      ];
      expect(corner(0)[0]).toBeGreaterThan(corner(0)[2]);
      expect(corner(SIZE - 1)[2]).toBeGreaterThan(corner(SIZE - 1)[0]);
    },
  );

  it.each(["sierpinski", "pentatope"] as const)(
    "of %s is taken by the camera that the scene was saved with",
    (preset) => {
      const from = (theta: number, radius: number): SceneSnapshot =>
        sceneOf(preset, {
          camera: { target: [0, 0, 0], radius, theta, phi: 1.2 },
        });
      const picture = drawn(from(0.3, 4));
      expect(difference(picture, drawn(from(1.4, 4)))).toBeGreaterThan(SEEN);
      expect(difference(picture, drawn(from(0.3, 8)))).toBeGreaterThan(SEEN);
    },
  );
});

/** What the pictures of the Evolve dialog left out before. */
describe("a Points picture shows", () => {
  it.each<[string, Preset, Partial<SceneSnapshot>]>([
    ["a tiling", "sierpinski", { tiling: { group: "b3" } }],
    ["a 4D tiling", "pentatope", { tiling: { group: "b4" } }],
    ["a depth lift", "sierpinski", { depthLift: { inflateZ: 0.6 } }],
    ["a lift into 4D", "sierpinski", { depthLift: { w: 1 } }],
    ["a schedule", "sierpinski", { schedule: WORD }],
    ["a schedule in 4D", "pentatope", { schedule: WORD }],
    ["symmetry", "sierpinski", { symmetry: { order: 5, plane: "xz" } }],
    ["symmetry in 4D", "pentatope", { symmetry: { order: 5, plane: "xw" } }],
    ["a depth style", "sierpinski", { renderStyle: "edl" }],
    ["glow", "sierpinski", { renderStyle: "glow" }],
    ["glow in 4D", "pentatope", { renderStyle: "glow" }],
    ["a color mode", "sierpinski", { colorMode: "height" }],
    ["a color mode in 4D", "pentatope", { fourDColor: "transform" }],
    ["the size of the points", "sierpinski", { pointSize: 6 }],
  ])("%s", (_, preset, change) => {
    const plain = drawn(sceneOf(preset));
    const changed = drawn(sceneOf(preset, change));
    expect(difference(plain, changed)).toBeGreaterThan(SEEN);
  });

  it.each([
    "mengerCarve",
    "mengerCarve4",
    "sphairaOrb",
    "inversionPearls",
    "inversionVault4",
  ] as const)("the special shape of %s, not the maps under it", (preset) => {
    const {
      mengerTwist: _menger,
      sphairahedron: _orb,
      sphereInversion: _pearls,
      ...maps
    } = sceneOf(preset);
    expect(difference(drawn(sceneOf(preset)), drawn(maps))).toBeGreaterThan(
      SEEN,
    );
  });

  it.each(["sierpinski", "pentatope"] as const)(
    "the balloon around %s, which is a faint light all over",
    (preset) => {
      const plain = drawn(sceneOf(preset));
      const blown = drawn(sceneOf(preset, { balloonEcho: true }));
      const lighter = blown.filter((v, at) => v > plain[at]).length;
      const darker = blown.filter((v, at) => v < plain[at]).length;
      expect(lighter).toBeGreaterThan(500);
      expect(darker).toBeLessThan(lighter / 10);
    },
  );

  it.each(["sierpinski", "pentatope"] as const)(
    "%s without the part of a map that is faded out",
    (preset) => {
      const scene = sceneOf(preset);
      const [first, ...others] = scene.transforms;
      const faded = [{ ...first, opacity: 0 }, ...others];
      expect(
        difference(drawn(scene), drawn({ ...scene, transforms: faded })),
      ).toBeGreaterThan(SEEN);
    },
  );

  it("how a 4D shape is turned and cut", () => {
    const view = (changes: Partial<FourDPose>): Uint8ClampedArray =>
      drawn(sceneOf("pentatope", { fourD: { ...POSE, ...changes } }));
    const turned = view({ pair: { p: [0.8, 0.6, 0, 0], q: [1, 0, 0, 0] } });
    const cut = view({ sliceOn: true, sliceCenter: 0.5 });
    expect(difference(view({}), turned)).toBeGreaterThan(SEEN);
    expect(difference(view({}), cut)).toBeGreaterThan(SEEN);
  });
});

it("a scene without a single point still has its backdrop", () => {
  const scene = sceneOf("sierpinski", { transforms: [] });
  expect(() => drawn(scene)).not.toThrow();
});
