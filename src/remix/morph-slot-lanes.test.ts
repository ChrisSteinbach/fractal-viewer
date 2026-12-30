import {
  packGpuSystem,
  type GpuFlameSystemSpec,
} from "../chaos/flame-gpu-pack";
import { lerpSystem, type MorphSystem } from "./morph";
import {
  VARIATION_TYPES,
  type Transform,
  type VariationType,
} from "../shape/types";

function makeTransforms(count: number): Transform[] {
  return Array.from({ length: count }, (_, id) => ({
    id,
    position: [0.5, 0.5, 0.5],
    rotation: [0, 0, 0],
    scale: [0.5, 0.5, 0.5],
  }));
}

/** Default spec for tests that don't care about the specific system —
 * override just the field under test. */
function baseSpec(
  overrides: Partial<GpuFlameSystemSpec> = {},
): GpuFlameSystemSpec {
  return {
    transforms: makeTransforms(2),
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    palette: "legacy",
    ...overrides,
  };
}

// byte 1232, end of varTypesExtra
// The sparse lane block, appended at byte 1232.
const VAR_COUNT = 308;

describe("packGpuSystem validation", () => {
  it("packs a morph between two disjoint corpus-maximum transforms", () => {
    // The measured Electric Sheep maximum is 7 active variations on one
    // xform; `morph.ts` folds a TYPE union, so the widest sample between
    // two such transforms with no type in common is 14 lanes.
    const side = (types: readonly VariationType[]): MorphSystem => ({
      transforms: makeTransforms(1).map((t) => ({
        ...t,
        variations: types.map((type) => ({ type, weight: 1 })),
      })),
      finalTransform: null,
      symmetry: { order: 1, plane: "xz" },
    });
    const mid = lerpSystem(
      side(VARIATION_TYPES.slice(0, 7)),
      side(VARIATION_TYPES.slice(7, 14)),
      0.5,
    );

    const packed = packGpuSystem(baseSpec({ transforms: mid.transforms }));
    expect(new Uint32Array(packed.slots)[VAR_COUNT]).toBe(14);
  });
});
