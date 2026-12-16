import {
  resolveSurfaceOpacity,
  SURFACE_OPACITY_MAX_STATES,
  SURFACE_OPACITY_PREVIEW_STATES,
  surfaceHasRootFade,
  surfaceHasRootOpacity,
  surfaceOpacityPasses,
  surfaceOpacityStates,
  surfaceRootOpacityOf,
} from "./surface-opacity";
import type { SurfaceOpacitySystem } from "./surface-opacity";

/** One map per entry, each at that opacity (undefined = not authored). */
function system(
  opacities: readonly (number | undefined)[],
): SurfaceOpacitySystem {
  return {
    maps: opacities.map((opacity, baseIndex) => ({
      baseIndex,
      ...surfaceRootOpacityOf({ opacity }),
    })),
  };
}

/** What a ray that meets maps in `order` sees of each, then of the solid
 * backdrop: the weight of the states where it is the first one there. */
function seen(de: SurfaceOpacitySystem, order: readonly number[]): number[] {
  const shares = [...order, -1].map(() => 0);
  for (const { weight, hidden } of surfaceOpacityStates(de)) {
    const first = order.findIndex((slot) => !hidden[slot]);
    shares[first < 0 ? order.length : first] += weight;
  }
  return shares;
}

describe("the share a map covers", () => {
  it.each([
    [undefined, 1],
    [1, 1],
    [2, 1],
    [Number.NaN, 1],
    [0.5, 0.5],
    [0, 0],
    [-1, 0],
  ])("reads opacity %s as %s", (opacity, covers) => {
    expect(resolveSurfaceOpacity(opacity)).toBe(covers);
  });
});

describe("the frames whose mean draws faded maps", () => {
  it("is one full frame when nothing is authored", () => {
    expect(surfaceOpacityStates(system([undefined, undefined]))).toEqual([
      { weight: 1, hidden: [false, false], leads: true },
    ]);
  });

  it("is one frame when a map is only hidden", () => {
    expect(surfaceOpacityStates(system([0, undefined]))).toEqual([
      { weight: 1, hidden: [true, false], leads: true },
    ]);
  });

  it("covers the raw slider value and leaves the rest to what is behind", () => {
    const [front, behind] = seen(system([0.3, undefined]), [0]);
    expect(front).toBeCloseTo(0.3, 12);
    expect(behind).toBeCloseTo(0.7, 12);
  });

  it("shows up to three faded maps through one another", () => {
    const shares = seen(system([0.5, 0.4, 0.2]), [0, 1, 2]);
    expect(shares[0]).toBeCloseTo(0.5, 12);
    expect(shares[1]).toBeCloseTo(0.5 * 0.4, 12);
    expect(shares[2]).toBeCloseTo(0.5 * 0.6 * 0.2, 12);
    expect(shares[3]).toBeCloseTo(0.5 * 0.6 * 0.8, 12);
  });

  it("gives every map its own share however many fade", () => {
    const opacities = [0.1, 0.35, 0.35, 0.6, 0.9];
    const de = system(opacities);
    opacities.forEach((opacity, slot) => {
      expect(seen(de, [slot])[0]).toBeCloseTo(opacity, 12);
    });
  });

  it("fades any number of equal maps in two frames", () => {
    const de = system(Array.from({ length: 12 }, () => 0.4));
    expect(surfaceOpacityStates(de)).toHaveLength(2);
  });

  it("stays inside the frame cap for many different opacities", () => {
    const opacities = Array.from({ length: 24 }, (_, i) => (i + 0.5) / 24);
    const de = system(opacities);
    expect(surfaceOpacityStates(de)).toHaveLength(SURFACE_OPACITY_MAX_STATES);
    opacities.forEach((opacity, slot) => {
      expect(Math.abs(seen(de, [slot])[0] - opacity)).toBeLessThan(0.1);
    });
  });

  it.each([1, 2, 3, 6])(
    "never blends more than three frames for a preview of %s faded maps",
    (n) => {
      const opacities = Array.from({ length: n }, (_, i) => (i + 1) / (n + 1));
      const states = surfaceOpacityStates(
        system(opacities),
        SURFACE_OPACITY_PREVIEW_STATES,
      );
      expect(states.length).toBeLessThanOrEqual(3);
      expect(states.reduce((sum, s) => sum + s.weight, 0)).toBeCloseTo(1, 12);
    },
  );

  it.each([
    { name: "three maps", rest: [0.5, 0.4] },
    { name: "five maps", rest: [0.5, 0.4, 0.3, 0.7] },
  ])("meets the hidden and the solid scene without a jump, $name", (c) => {
    const order = [0, 1, 2];
    const at = (o: number): number[] => seen(system([o, ...c.rest]), order);
    for (const end of [0, 1]) {
      const near = at(Math.abs(end - 1e-9));
      at(end).forEach((share, i) => expect(near[i]).toBeCloseTo(share, 6));
    }
  });

  it("starts with the frame that hides the least", () => {
    const [first] = surfaceOpacityStates(system([0.01, 0.01, undefined, 0]));
    expect(first.hidden).toEqual([false, false, false, true]);
  });

  it("marks the heaviest frame as the one depth comes from", () => {
    const leads = (o: number): boolean[] =>
      surfaceOpacityStates(system([o])).map((s) => s.leads);
    expect(leads(0.6)).toEqual([true, false]);
    expect(leads(0.4)).toEqual([false, true]);
  });

  it("fades every copy of an emitter together and skips scheduled slots", () => {
    const de: SurfaceOpacitySystem = {
      maps: [{ baseIndex: 0 }],
      schedule: { depth: 1, maps: [{}, {}] },
      condensation: {
        emitters: [
          { baseIndex: 1, rootOpacity: 0.5 },
          { baseIndex: 1, rootOpacity: 0.5 },
        ],
      },
    };
    expect(surfaceOpacityStates(de).map((s) => s.hidden)).toEqual([
      [false, false, false, false, false],
      [false, false, false, true, true],
    ]);
  });
});

describe("the compile gates", () => {
  it("compiles the arm for an authored opacity of 1, so a leg can fade it", () => {
    expect(surfaceHasRootOpacity(system([1, undefined]))).toBe(true);
    expect(surfaceHasRootFade(system([1, undefined]))).toBe(false);
  });

  it("compiles nothing when no opacity is authored", () => {
    expect(surfaceHasRootOpacity(system([undefined]))).toBe(false);
  });
});

describe("the passes a frame takes", () => {
  it.each([
    [1, 8, 8],
    [2, 8, 8],
    [2, 1, 2],
    [3, 8, 9],
    [8, 1, 8],
  ])("%s states at %s samples take %s", (states, samples, passes) => {
    expect(surfaceOpacityPasses(states, samples)).toBe(passes);
  });
});
