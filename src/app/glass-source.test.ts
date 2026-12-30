import type { Preset } from "../fractal/presets-catalog";
import {
  GEAR_SHAPE,
  ORBIT_RING_SHAPE,
  STAR_PRISM_SHAPE,
} from "../fractal/shapes";
import type { TwistAuthored } from "../fractal/twist";
import { glassDocumentRefusal } from "./glass-view";
import { glassFamily, glassFormula } from "./glass-source";
import { presetLoadState } from "./preset-load";
import { initialState } from "./state-initial";
import { setChainTwist, setShapeTrap } from "./state-subjects";
import type { AppState } from "./state-model";
import { surfaceEligibilityOf } from "./surface-eligibility";

const scene = (preset: Preset): AppState =>
  presetLoadState(initialState(true), preset);
const twisted = (preset: Preset, twist: TwistAuthored): AppState =>
  setChainTwist(scene(preset), twist);
const trapped = (preset: Preset, shape = GEAR_SHAPE, geometry = false) =>
  setShapeTrap(scene(preset), { shape, geometry });
const coloredByTrap = (state: AppState): AppState => ({
  ...state,
  surface: { ...state.surface, colorSource: "shapeTrap" },
});

function formulaOf(state: AppState) {
  const family = glassFamily(state);
  if (!family) throw new Error("Glass grows this scene on points");
  return glassFormula(state, family);
}

const TURN: TwistAuthored = { rotation: [0.4, 0.2, 0] };
const TURN4: TwistAuthored = { ...TURN, w: { rotation: { xw: 0.4 } } };

describe("a chain twist in Glass", () => {
  it.each([
    ["mandelboxClassic", TURN, "escape"],
    ["mandelboxBrick", TURN4, "escape4"],
    ["mandelbulbClassic", TURN, "bulb"],
  ] as const)("keeps %s a formula", (preset, twist, family) => {
    expect(glassFamily(scene(preset))).toBe(family);
    expect(glassFamily(twisted(preset, twist))).toBe(family);
  });

  it.each([
    ["mandelboxClassic", TURN],
    ["mandelboxBrick", TURN4],
    ["mandelbulbClassic", TURN],
  ] as const)("turns the object itself in %s", (preset, twist) => {
    const pose = {
      rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
      slice: 0,
    };
    const plain = formulaOf(scene(preset));
    const turned = formulaOf(twisted(preset, twist));
    expect(turned.key).not.toBe(plain.key);
    const [a, b] = [plain, turned].map((formula) => {
      const { distance } = formula.oracle(pose);
      const r = formula.ball.radius * 0.7;
      return [
        [r, 0, 0],
        [0, r, 0],
        [r / 2, r / 2, r / 3],
      ].map((p) => distance([p[0], p[1], p[2]]));
    });
    expect(a).not.toEqual(b);
  });

  it("lifts a flat chain into 4D when it turns through W", () => {
    expect(glassFamily(twisted("mandelboxClassic", TURN4))).toBe("escape4");
  });
});

describe("a formula that its twist or trap leaves without an estimator", () => {
  it.each([
    [
      "a twist beside a trap",
      setChainTwist(trapped("mandelboxClassic"), TURN),
      /shape trap/i,
    ],
    [
      "a twist through W on the Mandelbulb",
      twisted("mandelbulbClassic", TURN4),
      /w extension/,
    ],
    [
      "a trap as geometry on the Mandelbulb",
      trapped("mandelbulbClassic", GEAR_SHAPE, true),
      /geometry/i,
    ],
  ] as const)("is refused with Surface's reason: %s", (_what, state, words) => {
    const { note, kind } = surfaceEligibilityOf(state, {
      computeAvailable: true,
    });
    expect(kind).toBeNull();
    expect(note).toMatch(words);
    expect(glassDocumentRefusal(state)).toBe(note);
  });

  it("does not turn a scene of maps away for a twist that nothing reads", () => {
    const state = twisted("sierpinski", TURN);
    expect(glassDocumentRefusal(state)).toBeNull();
    expect(glassFamily(state)).toBeNull();
  });
});

describe("a shape trap in Glass", () => {
  it("costs nothing until something shows it", () => {
    const plain = formulaOf(scene("mandelboxClassic"));
    const idle = formulaOf(trapped("mandelboxClassic", STAR_PRISM_SHAPE));
    expect(idle.key).toBe(plain.key);
    expect(idle.meshes).toBeUndefined();
  });

  it("carries its mesh when it colors the glass, and says it is not part of it", () => {
    const { key, meshes } = formulaOf(
      coloredByTrap(trapped("mandelboxClassic", STAR_PRISM_SHAPE)),
    );
    expect(key).not.toBe(formulaOf(scene("mandelboxClassic")).key);
    expect(meshes?.atlas.entries).toHaveLength(1);
    expect(meshes?.geometry).toBe(false);
  });

  it("carries its mesh as part of the object in 4D", () => {
    const { meshes } = formulaOf(
      trapped("mandelboxBrick", STAR_PRISM_SHAPE, true),
    );
    expect(meshes?.geometry).toBe(true);
  });

  it("needs no mesh for a shape with a formula of its own", () => {
    const state = trapped("mandelboxClassic", ORBIT_RING_SHAPE, true);
    expect(formulaOf(state).meshes).toBeUndefined();
  });

  it.each(["mandelboxClassic", "mandelbulbClassic"] as const)(
    "colors %s by the orbit's distance to it",
    (preset) => {
      const state = coloredByTrap(trapped(preset, ORBIT_RING_SHAPE));
      const { oracle, ball } = formulaOf(state);
      const at = oracle(null).trap;
      const colors = [0.2, 0.5, 0.8].map((f) => at?.([ball.radius * f, 0, 0]));
      expect(new Set(colors).size).toBeGreaterThan(1);
      expect(formulaOf(scene(preset)).oracle(null).trap).toBeUndefined();
    },
  );
});
