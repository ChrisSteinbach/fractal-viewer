import { PRESET_FINALS, PRESET_SYMMETRIES } from "../examples/presets-tables";
import { presetTransforms } from "../examples/presets-catalog";
import type { Preset } from "../examples/presets-catalog";
import { PEACE_SIGN_SHAPE } from "../shape/shapes";
import { DEFAULT_SURFACE_LIGHTING } from "../look/surface-lighting";
import type { ShapeTrap, Transform, Ball } from "../shape/types";
import {
  admitSurfaceBlockLeg,
  SURFACE_BLOCK_LEG_SAMPLES,
  surfaceBlockLegEntryEnd,
  surfaceBlockLegPath,
  surfaceBlockLegSamples,
  surfaceBlockLegSystem,
  surfaceLegPlacementBall,
  surfaceLegPlacementCenter,
} from "./surface-block-leg";
import type {
  SurfaceBlockLegEnd,
  SurfaceBlockLegProgram,
} from "./surface-block-leg";

/** A keyframe end holding preset `p`'s system with every fixed field off. */
function presetEnd(p: Preset): SurfaceBlockLegEnd {
  return {
    transforms: presetTransforms(p),
    finalTransform: PRESET_FINALS[p]?.() ?? null,
    symmetry: PRESET_SYMMETRIES[p] ?? { order: 1, plane: "xy" },
    balloonEcho: false,
    groundPlane: false,
  };
}

/** `end` with every map moved by `dx` — an authoring edit of one keyframe. */
function moved(end: SurfaceBlockLegEnd, dx: number): SurfaceBlockLegEnd {
  return {
    ...end,
    transforms: end.transforms.map((t) => ({
      ...t,
      position: [t.position[0] + dx, t.position[1], t.position[2]],
    })),
  };
}

describe("admitSurfaceBlockLeg's cheap rules", () => {
  it("admits an edit of an affine system on the ifs route", () => {
    const from = presetEnd("default");

    const verdict = admitSurfaceBlockLeg(from, moved(from, 0.05), {
      computeAvailable: true,
    });

    expect(verdict).toEqual({ admitted: true, kind: "ifs" });
  });

  it("admits an escape chain whose links glide between two presets", () => {
    const verdict = admitSurfaceBlockLeg(
      presetEnd("mandelboxClassic"),
      presetEnd("mandelboxRings"),
      { computeAvailable: true },
    );

    expect(verdict).toEqual({ admitted: true, kind: "escape" });
  });

  it("admits a shape trap whose pose glides between two keyframes", () => {
    const trap: ShapeTrap = {
      shape: PEACE_SIGN_SHAPE,
      position: [0.3, -0.2, 0.5],
      scale: 0.5,
      mode: "threshold",
      threshold: 0.3,
      fade: 0.1,
    };
    const from: SurfaceBlockLegEnd = {
      ...presetEnd("mandelboxClassic"),
      shapeTrap: trap,
    };
    const to: SurfaceBlockLegEnd = {
      ...from,
      shapeTrap: { ...trap, position: [-0.3, 0.2, 0.1] },
    };

    const verdict = admitSurfaceBlockLeg(from, to, { computeAvailable: true });

    expect(verdict).toEqual({ admitted: true, kind: "escape" });
  });

  it.each([
    [
      "a sphere-inversion block on the departure",
      { sphereInversion: { arrangement: "ico12" } },
      {},
      /sphere-inversion block/,
    ],
    [
      "a sphairahedron on the arrival",
      {},
      { sphairahedron: { family: "tetra333" } },
      /sphairahedron block/,
    ],
  ] as const)(
    "refuses %s before sampling the path",
    (_, onFrom, onTo, reason) => {
      const end = presetEnd("default");
      const from = { ...end, ...onFrom } as SurfaceBlockLegEnd;
      const to = { ...moved(end, 0.05), ...onTo } as SurfaceBlockLegEnd;

      const verdict = admitSurfaceBlockLeg(from, to, {
        computeAvailable: true,
      });

      expect(verdict).toMatchObject({ admitted: false, reason });
      expect(verdict).not.toHaveProperty("sample");
    },
  );

  it.each([
    ["3D", {}, "menger"],
    ["4D", { w: { rotation: { xw: 0.3 } } }, "menger4"],
  ] as const)(
    "admits a %s Menger carve whose twist differs between the keyframes",
    (_, w, kind) => {
      const from: SurfaceBlockLegEnd = {
        ...presetEnd("default"),
        mengerTwist: { rotation: [0, -0.9, 0], ...w },
      };
      const to: SurfaceBlockLegEnd = {
        ...from,
        mengerTwist: { rotation: [0.4, 0.5, 0], offset: [0.2, 0, 0], ...w },
      };

      const verdict = admitSurfaceBlockLeg(from, to, {
        computeAvailable: true,
      });

      expect(verdict).toEqual({ admitted: true, kind });
    },
  );

  it("admits a Menger carve leg whatever its dormant maps and schedule do", () => {
    const from: SurfaceBlockLegEnd = {
      ...presetEnd("default"),
      mengerTwist: { rotation: [0, 0.2, 0] },
    };
    const to: SurfaceBlockLegEnd = {
      ...presetEnd("menger"),
      mengerTwist: { rotation: [0, 0.6, 0] },
      schedule: { depth: 2, transforms: presetTransforms("default") },
    };

    const verdict = admitSurfaceBlockLeg(from, to, { computeAvailable: true });

    expect(verdict).toEqual({ admitted: true, kind: "menger" });
  });

  it("refuses a Menger carve whose levels differ, an absent count reading as the default", () => {
    const from: SurfaceBlockLegEnd = {
      ...presetEnd("default"),
      mengerTwist: {},
    };

    const toDefault = admitSurfaceBlockLeg(
      from,
      { ...from, mengerTwist: { levels: 4 } },
      { computeAvailable: true },
    );
    const toDeeper = admitSurfaceBlockLeg(
      from,
      { ...from, mengerTwist: { levels: 5 } },
      { computeAvailable: true },
    );

    expect(toDefault).toEqual({ admitted: true, kind: "menger" });
    expect(toDeeper).toMatchObject({
      admitted: false,
      code: "fixed",
      field: "carveLevels",
    });
  });

  it("refuses a Menger carve at one keyframe only, whichever it is", () => {
    const bare: SurfaceBlockLegEnd = presetEnd("default");
    const carved: SurfaceBlockLegEnd = {
      ...bare,
      mengerTwist: { levels: 3 },
    };
    const verdict = (from: SurfaceBlockLegEnd, to: SurfaceBlockLegEnd) =>
      admitSurfaceBlockLeg(from, to, { computeAvailable: true });

    expect(verdict(bare, carved)).toMatchObject({
      admitted: false,
      code: "kind",
      from: "ifs",
      to: "menger",
    });
    expect(verdict(carved, bare)).toMatchObject({
      admitted: false,
      code: "kind",
      from: "menger",
      to: "ifs",
    });
  });

  it("refuses a Menger carve that gains its fourth dimension", () => {
    const from: SurfaceBlockLegEnd = {
      ...presetEnd("default"),
      mengerTwist: {},
    };
    const to: SurfaceBlockLegEnd = {
      ...from,
      mengerTwist: { w: { rotation: { xw: 0.5 } } },
    };

    const verdict = admitSurfaceBlockLeg(from, to, { computeAvailable: true });

    expect(verdict).toMatchObject({
      admitted: false,
      code: "kind",
      from: "menger",
      to: "menger4",
    });
  });

  it("refuses a Menger carve under the balloon, which never enters Surface", () => {
    const from: SurfaceBlockLegEnd = {
      ...presetEnd("default"),
      mengerTwist: {},
      balloonEcho: true,
    };
    const to: SurfaceBlockLegEnd = {
      ...from,
      mengerTwist: { rotation: [0.5, 0, 0] },
    };

    const verdict = admitSurfaceBlockLeg(from, to, { computeAvailable: true });

    expect(verdict).toMatchObject({
      admitted: false,
      code: "route",
      at: "departure",
    });
  });

  it("refuses a hybrid schedule authored at one keyframe only", () => {
    const from = presetEnd("default");
    const to: SurfaceBlockLegEnd = {
      ...from,
      schedule: { transforms: presetTransforms("sierpinski"), depth: 1 },
    };

    const verdict = admitSurfaceBlockLeg(from, to, { computeAvailable: true });

    expect(verdict).toMatchObject({
      admitted: false,
      reason: "the hybrid schedule differs between the keyframes",
    });
  });

  it.each([
    ["a Mandelbulb", "mandelbulbClassic", "bulb"],
    ["an escape-time chain", "mandelboxClassic", "escape"],
  ] as const)(
    "admits a chain twist that differs between %s's keyframes",
    (_name, preset, kind) => {
      const from: SurfaceBlockLegEnd = {
        ...presetEnd(preset),
        chainTwist: { rotation: [0.4, 0, 0] },
      };
      const to: SurfaceBlockLegEnd = {
        ...from,
        chainTwist: { rotation: [0.9, 0, 0], offset: [0.2, 0, 0] },
      };

      const verdict = admitSurfaceBlockLeg(from, to, {
        computeAvailable: true,
      });

      expect(verdict).toEqual({ admitted: true, kind });
    },
  );

  it.each([
    ["a Mandelbulb", "mandelbulbClassic", "bulb"],
    ["an escape-time chain", "mandelboxClassic", "escape"],
  ] as const)(
    "admits a chain twist authored at one of %s's keyframes only",
    (_name, preset, kind) => {
      const from = presetEnd(preset);
      const to: SurfaceBlockLegEnd = {
        ...from,
        chainTwist: { rotation: [0.6, 0.3, 0] },
      };

      const verdict = admitSurfaceBlockLeg(from, to, {
        computeAvailable: true,
      });

      expect(verdict).toEqual({ admitted: true, kind });
    },
  );

  it("admits a w-plane twist that differs between a 4D chain's keyframes", () => {
    const from: SurfaceBlockLegEnd = {
      ...presetEnd("mandelboxClassic"),
      chainTwist: { w: { rotation: { xw: 0.3 } } },
    };
    const to: SurfaceBlockLegEnd = {
      ...from,
      chainTwist: { w: { rotation: { xw: 0.8 } } },
    };

    const verdict = admitSurfaceBlockLeg(from, to, { computeAvailable: true });

    expect(verdict).toEqual({ admitted: true, kind: "escape4" });
  });

  it("refuses a balloon that is on at one keyframe only", () => {
    const from = presetEnd("default");

    const verdict = admitSurfaceBlockLeg(
      from,
      { ...moved(from, 0.05), balloonEcho: true },
      { computeAvailable: true },
    );

    expect(verdict).toMatchObject({
      admitted: false,
      reason: "the balloon is on at one keyframe only",
    });
  });

  it("refuses a floor that is on at one keyframe only", () => {
    const from = presetEnd("default");

    const verdict = admitSurfaceBlockLeg(
      from,
      { ...moved(from, 0.05), groundPlane: true },
      { computeAvailable: true },
    );

    expect(verdict).toMatchObject({
      admitted: false,
      reason: "the floor is on at one keyframe only",
    });
  });

  it("refuses a lighting rig whose light count changes", () => {
    const rig = DEFAULT_SURFACE_LIGHTING;
    const from: SurfaceBlockLegEnd = { ...presetEnd("default"), lighting: rig };
    const to: SurfaceBlockLegEnd = {
      ...moved(from, 0.05),
      lighting: { ...rig, lights: rig.lights.slice(0, 1) },
    };

    const verdict = admitSurfaceBlockLeg(from, to, { computeAvailable: true });

    expect(rig.lights.length).toBe(2);
    expect(verdict).toMatchObject({
      admitted: false,
      reason: "the lighting rig differs in shape between the keyframes",
    });
  });

  it("admits a same-shape lighting rig whose numbers differ", () => {
    const rig = DEFAULT_SURFACE_LIGHTING;
    const from: SurfaceBlockLegEnd = { ...presetEnd("default"), lighting: rig };
    const to: SurfaceBlockLegEnd = {
      ...moved(from, 0.05),
      lighting: { ...rig, specular: rig.specular * 0.5 },
    };

    const verdict = admitSurfaceBlockLeg(from, to, { computeAvailable: true });

    expect(verdict).toEqual({ admitted: true, kind: "ifs" });
  });

  it("refuses a path that leaves Surface between two eligible keyframes", () => {
    const from = presetEnd("default");
    const to = presetEnd("mandelboxClassic");

    const verdict = admitSurfaceBlockLeg(from, to, { computeAvailable: true });

    // Both ends route (ifs, escape); the first blend of an affine map with
    // a folding one routes nowhere.
    expect(verdict).toEqual({
      admitted: false,
      code: "route",
      at: "path",
      note: "map 1 uses variations",
      reason: "the path leaves Surface (map 1 uses variations)",
      sample: 1,
    });
  });

  it("names the departing keyframe when only compute could draw it", () => {
    // An escape chain in 4D has no WebGL arm at all.
    const from = presetEnd("mandelboxBrick");

    const verdict = admitSurfaceBlockLeg(from, moved(from, 0.05), {
      computeAvailable: false,
    });

    expect(verdict).toMatchObject({
      admitted: false,
      reason: expect.stringMatching(
        /^the departing keyframe has no Surface route \(/,
      ),
      sample: 0,
    });
  });

  it("refuses a route kind change, naming the sample it happens at", () => {
    // One Mandelbox map at scale 2, then at scale -1.5: the blend's scale
    // crosses zero, where the map contracts and the affine IFS route takes
    // it for a few samples mid-leg.
    const verdict = admitSurfaceBlockLeg(
      presetEnd("mandelboxClassic"),
      presetEnd("mandelboxCube"),
      { computeAvailable: true },
    );

    expect(verdict).toMatchObject({
      admitted: false,
      reason: "the route kind changes (escape to ifs)",
    });
    const sample = verdict.admitted ? null : verdict.sample;
    expect(sample).toBeGreaterThan(0);
    expect(sample).toBeLessThan(SURFACE_BLOCK_LEG_SAMPLES);
  });

  it("refuses the weight-0 pop of a map that only the arrival has", () => {
    const from = presetEnd("default");
    const extra: Transform = {
      ...from.transforms[0],
      position: [0, 0, 0],
    };
    const to: SurfaceBlockLegEnd = {
      ...from,
      transforms: [...from.transforms, extra],
    };

    const verdict = admitSurfaceBlockLeg(from, to, { computeAvailable: true });

    expect(from.transforms).toHaveLength(4);
    expect(verdict).toEqual({
      admitted: false,
      code: "records",
      from: 4,
      to: 5,
      reason: "the descent record count changes (4 to 5)",
      sample: 1,
    });
  });
});

describe("admitSurfaceBlockLeg's flat-crossing rule", () => {
  /** `end` with every map's Y scale set to `y`. */
  function withScaleY(end: SurfaceBlockLegEnd, y: number): SurfaceBlockLegEnd {
    return {
      ...end,
      transforms: end.transforms.map((t) => ({
        ...t,
        scale: [t.scale[0], y, t.scale[2]],
      })),
    };
  }

  it("refuses a mirror flip whose zero a sample lands on", () => {
    // Chiral Lace's own Y scale is -0.5; the unmirrored lace departs.
    const to = presetEnd("chiral");
    const from = withScaleY(to, 0.5);

    const verdict = admitSurfaceBlockLeg(from, to, { computeAvailable: true });

    expect(to.transforms[0].scale[1]).toBe(-0.5);
    expect(verdict).toMatchObject({
      admitted: false,
      reason: expect.stringMatching(
        /^a map goes flat inside the leg \(map 1's Y scale at t = 0\.50;/,
      ),
    });
    expect(verdict).not.toHaveProperty("sample");
  });

  it.each([
    [-0.6, "0.45"],
    [-0.45, "0.53"],
  ])(
    "refuses a mirror flip to Y scale %d, whose zero falls between samples",
    (y, at) => {
      const from = withScaleY(presetEnd("chiral"), 0.5);
      const to = withScaleY(presetEnd("chiral"), y);

      const verdict = admitSurfaceBlockLeg(from, to, {
        computeAvailable: true,
      });

      expect(verdict).toMatchObject({
        admitted: false,
        reason: expect.stringContaining(`map 1's Y scale at t = ${at}`),
      });
    },
  );

  it("admits a Y scale edit that keeps its sign", () => {
    const from = withScaleY(presetEnd("chiral"), 0.5);
    const to = withScaleY(presetEnd("chiral"), 0.3);

    const verdict = admitSurfaceBlockLeg(from, to, { computeAvailable: true });

    expect(verdict).toEqual({ admitted: true, kind: "ifs" });
  });

  it("ignores a map that is inactive at both keyframes", () => {
    const base = presetEnd("default");
    const resting = (y: number): SurfaceBlockLegEnd => ({
      ...base,
      transforms: base.transforms.map((t, i) =>
        i === 3 ? { ...t, weight: 0, scale: [t.scale[0], y, t.scale[2]] } : t,
      ),
    });

    const verdict = admitSurfaceBlockLeg(resting(0.5), resting(-0.5), {
      computeAvailable: true,
    });

    expect(verdict).toEqual({ admitted: true, kind: "ifs" });
  });

  it("refuses a 4D map whose W scale changes sign", () => {
    const base = presetEnd("pentatope");
    const withW = (scale: number): SurfaceBlockLegEnd => ({
      ...base,
      transforms: base.transforms.map((t, i) =>
        i === 0 ? { ...t, w: { ...t.w, scale } } : t,
      ),
    });

    const verdict = admitSurfaceBlockLeg(withW(0.5), withW(-0.6), {
      computeAvailable: true,
    });

    expect(verdict).toMatchObject({
      admitted: false,
      reason: "a map goes flat inside the leg (map 1's W scale at t = 0.45)",
    });
  });

  it("refuses a post-affine whose determinant changes sign", () => {
    const base = presetEnd("default");
    const withPost = (zz: number): SurfaceBlockLegEnd => ({
      ...base,
      transforms: base.transforms.map((t, i) =>
        i === 1
          ? { ...t, post: { m: [1, 0, 0, 0, 1, 0, 0, 0, zz], t: [0, 0, 0] } }
          : t,
      ),
    });

    const verdict = admitSurfaceBlockLeg(withPost(1), withPost(-0.5), {
      computeAvailable: true,
    });

    expect(verdict).toMatchObject({
      admitted: false,
      reason:
        "a map goes flat inside the leg (map 2's post-affine at t = 0.67)",
    });
  });

  it("refuses a post-affine half turn, flat at its midpoint without a sign change", () => {
    // Identity to a half turn about z, entry by entry: diag(1 - 2t, 1 - 2t,
    // 1), whose determinant (1 - 2t)² touches zero and comes back.
    const base = presetEnd("default");
    const withPost = (m: number[]): SurfaceBlockLegEnd => ({
      ...base,
      transforms: base.transforms.map((t, i) =>
        i === 0 ? { ...t, post: { m, t: [0, 0, 0] } } : t,
      ),
    });

    const verdict = admitSurfaceBlockLeg(
      withPost([1, 0, 0, 0, 1, 0, 0, 0, 1]),
      withPost([-1, 0, 0, 0, -1, 0, 0, 0, 1]),
      { computeAvailable: true, samples: 7 },
    );

    expect(verdict).toMatchObject({
      admitted: false,
      reason:
        "a map goes flat inside the leg (map 1's post-affine at t = 0.50)",
    });
  });

  it("refuses a final transform whose scale changes sign", () => {
    const base = presetEnd("default");
    const withFinal = (y: number): SurfaceBlockLegEnd => ({
      ...base,
      finalTransform: {
        id: 9,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, y, 1],
      },
    });

    const verdict = admitSurfaceBlockLeg(withFinal(1), withFinal(-0.5), {
      computeAvailable: true,
    });

    expect(verdict).toMatchObject({
      admitted: false,
      reason:
        "a map goes flat inside the leg (the final transform's Y scale at t = 0.67)",
    });
  });

  it("refuses a pure fold whose weight changes sign", () => {
    const base = presetEnd("default");
    const withFold = (weight: number): SurfaceBlockLegEnd => ({
      ...base,
      transforms: base.transforms.map((t, i) =>
        i === 2 ? { ...t, variations: [{ type: "boxfold", weight }] } : t,
      ),
    });

    const verdict = admitSurfaceBlockLeg(withFold(0.8), withFold(-0.6), {
      computeAvailable: true,
    });

    expect(verdict).toMatchObject({
      admitted: false,
      reason:
        "a map goes flat inside the leg (map 3's fold weight at t = 0.57)",
    });
  });

  it("is not applied on a forward route, which inverts no map", () => {
    const verdict = admitSurfaceBlockLeg(
      presetEnd("mandelboxClassic"),
      presetEnd("mandelboxCube"),
      { computeAvailable: true },
    );

    expect(verdict).toMatchObject({
      admitted: false,
      reason: "the route kind changes (escape to ifs)",
    });
  });
});

describe("admitSurfaceBlockLeg's program check", () => {
  const from = presetEnd("default");
  const to = moved(from, 0.2);

  it("is not consulted when a cheap rule refuses", () => {
    const program: SurfaceBlockLegProgram<number> = {
      of: vi.fn(() => 0),
      mismatch: vi.fn(() => null),
    };

    admitSurfaceBlockLeg(from, presetEnd("mandelboxClassic"), {
      computeAvailable: true,
      program,
    });

    expect(program.of).not.toHaveBeenCalled();
  });

  it("refuses at the first sample whose program differs from the departure's", () => {
    // A program that flips once the first map has moved past x0 + 0.1.
    const x0 = from.transforms[0].position[0];
    const program: SurfaceBlockLegProgram<string> = {
      of: (sample) =>
        sample.transforms[0].position[0] > x0 + 0.1 ? "relinked" : "base",
      mismatch: (live, next) =>
        live === next ? null : `the program changes (${live} to ${next})`,
    };

    const verdict = admitSurfaceBlockLeg(from, to, {
      computeAvailable: true,
      program,
    });

    // 0.2 over 32 steps passes 0.1 after step 16.
    expect(verdict).toEqual({
      admitted: false,
      code: "program",
      reason: "the program changes (base to relinked)",
      sample: 17,
    });
  });

  it("compares every sample with the departure's program, once each", () => {
    const of = vi.fn(
      (sample: SurfaceBlockLegEnd) => sample.transforms[0].position[0],
    );
    const mismatch = vi.fn((): string | null => null);

    const verdict = admitSurfaceBlockLeg(from, to, {
      computeAvailable: true,
      program: { of, mismatch },
    });

    expect(verdict).toEqual({ admitted: true, kind: "ifs" });
    expect(of).toHaveBeenCalledTimes(SURFACE_BLOCK_LEG_SAMPLES + 1);
    expect(mismatch).toHaveBeenCalledTimes(SURFACE_BLOCK_LEG_SAMPLES);
    for (const [live] of mismatch.mock.calls as unknown as [number][]) {
      expect(live).toBe(from.transforms[0].position[0]);
    }
  });
});

describe("surfaceBlockLegSamples", () => {
  it("returns the keyframes themselves at the ends and the departure's fixed fields between", () => {
    const from: SurfaceBlockLegEnd = {
      ...presetEnd("default"),
      groundPlane: true,
      lighting: DEFAULT_SURFACE_LIGHTING,
    };
    const to: SurfaceBlockLegEnd = { ...moved(from, 0.2) };

    const samples = surfaceBlockLegSamples(from, to, 4);

    expect(samples).toHaveLength(5);
    expect(samples[0]).toBe(from);
    expect(samples[4]).toBe(to);
    expect(samples[2]).toMatchObject({
      groundPlane: true,
      balloonEcho: false,
      lighting: DEFAULT_SURFACE_LIGHTING,
    });
    expect(samples[2].transforms[0].position[0]).toBeCloseTo(
      from.transforms[0].position[0] + 0.1,
    );
  });
});

describe("the set-admissible path", () => {
  const noBounds = (): null => null;

  /** The default preset's end with a fifth map at the origin. */
  function withExtraMap(from: SurfaceBlockLegEnd): SurfaceBlockLegEnd {
    const extra: Transform = {
      ...from.transforms[0],
      id: 99,
      position: [0, 0, 0],
    };
    return { ...from, transforms: [...from.transforms, extra] };
  }

  it("grows an IFS leg's arriving map out of a duplicate", () => {
    const from = presetEnd("default");
    const to = withExtraMap(from);

    const path = surfaceBlockLegPath(from, to, true, noBounds);

    expect(path?.from.transforms).toHaveLength(5);
    expect(path?.fromSource).toHaveLength(5);
    expect(path?.from.transforms[4].position).toEqual(
      from.transforms[path!.fromSource[4]].position,
    );
  });

  it("grows an arriving map out of nothing where its source is faded", () => {
    // Two copies of a half-covering piece would cover three quarters.
    const solid = presetEnd("default");
    const from: SurfaceBlockLegEnd = {
      ...solid,
      transforms: solid.transforms.map((t) => ({ ...t, opacity: 0.5 })),
    };
    const { opacity: _faded, ...extra } = { ...from.transforms[0], id: 99 };
    const to = { ...from, transforms: [...from.transforms, extra] };

    const path = surfaceBlockLegPath(from, to, true, noBounds)!;
    const arriving = [0, 0.5].map(
      (t) => surfaceBlockLegSystem(path.from, path.to, path, t).transforms[4],
    );
    expect(arriving.map((t) => t.opacity)).toEqual([0, 0.5]);
  });

  it("keeps an escape chain's leg classic: its maps compose, not unite", () => {
    const from = presetEnd("mandelboxClassic");
    const to: SurfaceBlockLegEnd = {
      ...from,
      transforms: [...from.transforms, { ...from.transforms[0], id: 99 }],
    };

    expect(surfaceBlockLegPath(from, to, true, noBounds)).toBeNull();
  });

  it("admits the count change the classic path refuses as a pop", () => {
    const from = presetEnd("default");
    const to = withExtraMap(from);
    const path = surfaceBlockLegPath(from, to, true, noBounds);

    const verdict = admitSurfaceBlockLeg(from, to, {
      computeAvailable: true,
      path,
    });

    expect(verdict).toEqual({ admitted: true, kind: "ifs" });
  });

  it("draws the keyframes themselves at the ends and the path between", () => {
    const from = presetEnd("default");
    const to = withExtraMap(from);
    const path = surfaceBlockLegPath(from, to, true, noBounds)!;

    expect(surfaceBlockLegSystem(from, to, path, 0)).toBe(from);
    expect(surfaceBlockLegSystem(from, to, path, 1)).toBe(to);
    const mid = surfaceBlockLegSystem(from, to, path, 0.5);
    expect(mid.transforms).toHaveLength(5);
    const grown = path.from.transforms[4].position[0];
    expect(mid.transforms[4].position[0]).toBeCloseTo(grown / 2);
  });
});

describe("surfaceBlockLegEntryEnd", () => {
  /** The default preset's end with a fifth map at the origin. */
  function withExtraMap(from: SurfaceBlockLegEnd): SurfaceBlockLegEnd {
    const extra: Transform = {
      ...from.transforms[0],
      id: 99,
      position: [0, 0, 0],
    };
    return { ...from, transforms: [...from.transforms, extra] };
  }

  it("enters on the path's departure system", () => {
    const from = presetEnd("default");
    const path = surfaceBlockLegPath(
      from,
      withExtraMap(from),
      true,
      () => null,
    )!;

    const entry = surfaceBlockLegEntryEnd(from, path);

    expect(entry.transforms).toBe(path.from.transforms);
    expect(entry.finalTransform).toBe(path.from.finalTransform);
  });

  it("keeps the departure's fixed fields", () => {
    const from: SurfaceBlockLegEnd = {
      ...presetEnd("default"),
      balloonEcho: true,
      groundPlane: true,
    };
    const path = surfaceBlockLegPath(
      from,
      withExtraMap(from),
      true,
      () => null,
    )!;

    const entry = surfaceBlockLegEntryEnd(from, path);

    expect(entry.balloonEcho).toBe(true);
    expect(entry.groundPlane).toBe(true);
  });

  it("samples the entered leg from the entry, along the same path", () => {
    const from = presetEnd("default");
    const to = withExtraMap(from);
    const path = surfaceBlockLegPath(from, to, true, () => null)!;
    const entry = surfaceBlockLegEntryEnd(from, path);

    const entered = surfaceBlockLegSamples(entry, to, 4, path);
    const plain = surfaceBlockLegSamples(from, to, 4, path);

    expect(entered[0].transforms).toBe(path.from.transforms);
    expect(entered.slice(1)).toEqual(plain.slice(1));
  });
});

describe("surfaceLegPlacementCenter", () => {
  it("lerps the endpoint centres", () => {
    const from: Ball = { center: [0, 2, -1], radius: 1 };
    const to: Ball = { center: [4, 0, 1], radius: 3 };

    expect(surfaceLegPlacementCenter(from, to, 0.25)).toEqual([1, 1.5, -0.5]);
  });

  it("returns the endpoint centres by reference at and past the ends", () => {
    const from: Ball = { center: [0, 2, -1], radius: 1 };
    const to: Ball = { center: [4, 0, 1], radius: 3 };

    expect(surfaceLegPlacementCenter(from, to, 0)).toBe(from.center);
    expect(surfaceLegPlacementCenter(from, to, -1)).toBe(from.center);
    expect(surfaceLegPlacementCenter(from, to, 1)).toBe(to.center);
    expect(surfaceLegPlacementCenter(from, to, 2)).toBe(to.center);
  });
});

describe("surfaceLegPlacementBall", () => {
  it("returns each endpoint by reference, and past them", () => {
    const from: Ball = { center: [0, 0, 0], radius: 1 };
    const to: Ball = { center: [1, 0, 0], radius: 2 };

    expect(surfaceLegPlacementBall(from, to, from, 0)).toBe(from);
    expect(surfaceLegPlacementBall(from, to, from, -1)).toBe(from);
    expect(surfaceLegPlacementBall(from, to, to, 1)).toBe(to);
    expect(surfaceLegPlacementBall(from, to, to, 2)).toBe(to);
  });

  it("lerps the centre and radius while the frame fits inside", () => {
    const from: Ball = { center: [0, 0, 0], radius: 1 };
    const to: Ball = { center: [2, 0, 0], radius: 3 };
    // Halfway the lerped ball is centre (1, 0, 0), radius 2; the frame
    // needs only 0.5 + 1 = 1.5 of it.
    const frame: Ball = { center: [1, 0.5, 0], radius: 1 };

    expect(surfaceLegPlacementBall(from, to, frame, 0.5)).toEqual({
      center: [1, 0, 0],
      radius: 2,
    });
  });

  it("grows to a frame certified about the lerped centre that pokes out", () => {
    const from: Ball = { center: [0, 0, 0], radius: 1 };
    const to: Ball = { center: [2, 0, 0], radius: 1 };
    const frame: Ball = { center: [1, 0, 0], radius: 1.3 };

    expect(surfaceLegPlacementBall(from, to, frame, 0.5)).toEqual({
      center: [1, 0, 0],
      radius: 1.3,
    });
  });

  it("encloses a frame ball centred elsewhere by the triangle inequality", () => {
    const from: Ball = { center: [1, 2, 3], radius: 1 };
    const to: Ball = { center: [1, 2, 3], radius: 1 };
    // The frame reaches 0.7 + 0.8 = 1.5 from the lerped centre.
    const frame: Ball = { center: [1.2, 2.3, 3.6], radius: 0.8 };

    expect(surfaceLegPlacementBall(from, to, frame, 0.5).radius).toBeCloseTo(
      1.5,
      12,
    );
  });
});
