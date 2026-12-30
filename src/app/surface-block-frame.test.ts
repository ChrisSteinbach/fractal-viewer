import { balloonBall, balloonBall4 } from "../bounds/balloon-ball";
import { buildEscapeDE } from "../distance/escape-de";
import { lerpSystem } from "../remix/morph";
import { setAdmissibleEnds } from "../remix/morph-set-path";
import { appendTransform } from "./append-transform";
import { defaultTransforms, pentatope } from "../examples/presets-flakes";
import {
  foldChain,
  mandelbulbClassic,
  mandelboxBrick,
} from "../examples/presets-escape";
import { PRESET_SCHEDULES, PRESET_TRAPS } from "../examples/presets-tables";
import { presetTransforms } from "../examples/presets-catalog";
import { buildBulbDE } from "../distance/bulb-de";
import { buildMengerDE } from "../shape/menger-de";
import { resolveMengerTwist } from "../shape/menger-twist";
import { buildSurfaceDE } from "../distance/surface-de-build";
import type { Vec3 } from "../shape/vec";
import { buildSurfaceDE4 } from "../distance/surface-de-build-4d";
import type { Transform } from "../shape/types";
import {
  buildSurfaceBlockFrame,
  surfaceBlockEntryBall,
  surfaceBlockMaterialsRefusal,
  surfaceBlockOriginBound,
  surfaceBlockSessionOf,
  surfaceComputeSwapTarget,
} from "./surface-block-frame";
import type { SurfaceBlockSession } from "./surface-block-frame";
import {
  ifsShadeSlots,
  surfaceForwardSlot,
  surfaceSlotColors,
  surfaceSlotMaterials,
  surfaceTrapIndices,
} from "../distance/surface-slots";

const XZ = { order: 1, plane: "xz" } as const;

/** A plain session of `kind`: no balloon, floor, schedule or trap. */
function session(
  kind: SurfaceBlockSession["kind"],
  overrides: Partial<SurfaceBlockSession> = {},
): SurfaceBlockSession {
  return {
    kind,
    balloon: false,
    groundPlane: false,
    schedule: null,
    shapeTrap: null,
    ...overrides,
  };
}

describe("buildSurfaceBlockFrame", () => {
  it("builds a 3D IFS frame's DE as the session entry builds it", () => {
    const transforms = defaultTransforms();

    const frame = buildSurfaceBlockFrame(session("ifs"), {
      transforms,
      finalTransform: null,
      symmetry: XZ,
    });

    expect(frame.built.kind).toBe("ifs");
    expect(frame.built.de).toEqual({
      ...buildSurfaceDE(transforms, null, XZ, {
        condensationDepthBand: undefined,
        schedule: null,
      }),
      patternCalibration: expect.anything(),
    });
  });

  it.each(["ifs", "ifs4"] as const)(
    "calibrates patterns as the session entry does, but only where a map of the %s wears one",
    (kind) => {
      const build = kind === "ifs" ? buildSurfaceDE : buildSurfaceDE4;
      const plain = kind === "ifs" ? defaultTransforms() : pentatope();
      const patterned: Transform[] = plain.map((t, i) =>
        i === 1 ? { ...t, surfacePattern: { kind: "wood", axis: "y" } } : t,
      );
      const calibrationOf = (transforms: Transform[]): unknown =>
        (
          buildSurfaceBlockFrame(session(kind), {
            transforms,
            finalTransform: null,
            symmetry: XZ,
          }).built.de as { patternCalibration: unknown }
        ).patternCalibration;

      const { patternCalibration } = build(patterned, null, XZ);
      expect(patternCalibration.ringsInvSpan).toBeGreaterThan(0);
      expect(calibrationOf(patterned)).toEqual(patternCalibration);
      expect(calibrationOf(plain)).toMatchObject({
        ringsInvSpan: 0,
        sheetsInvSpan: 0,
      });
    },
  );

  it("builds a scheduled frame under the session's schedule", () => {
    const transforms = presetTransforms("spongeOfFerns");
    const schedule = PRESET_SCHEDULES.spongeOfFerns!();

    const frame = buildSurfaceBlockFrame(session("ifs", { schedule }), {
      transforms,
      finalTransform: null,
      symmetry: XZ,
    });

    expect(frame.built.de).toEqual({
      ...buildSurfaceDE(transforms, null, XZ, { schedule }),
      patternCalibration: expect.anything(),
    });
  });

  it("places a 3D IFS frame on its enclosure about the requested centre", () => {
    const frame = buildSurfaceBlockFrame(
      session("ifs"),
      { transforms: defaultTransforms(), finalTransform: null, symmetry: XZ },
      [0.1, -0.05, 0.2],
    );

    expect(frame.ball.center).toEqual([0.1, -0.05, 0.2]);
    expect(frame.built.kind === "ifs" && frame.built.de.enclosure).toEqual(
      frame.ball,
    );
  });

  it("shades a 3D IFS frame's slots with the slot module's colors and trap coordinates", () => {
    const transforms = defaultTransforms();

    const frame = buildSurfaceBlockFrame(session("ifs"), {
      transforms,
      finalTransform: null,
      symmetry: XZ,
    });

    const slots = ifsShadeSlots(
      buildSurfaceDE(transforms, null, XZ, { schedule: null }),
    );
    expect(frame.colors).toEqual(surfaceSlotColors(transforms, slots));
    expect(frame.trapIndices).toEqual(surfaceTrapIndices(transforms, slots));
  });

  it("derives the frame's own material wire from the frame's transforms", () => {
    const transforms: Transform[] = defaultTransforms().map((t, i) =>
      i === 0 ? { ...t, finish: { metalness: 1 } } : t,
    );

    const frame = buildSurfaceBlockFrame(session("ifs"), {
      transforms,
      finalTransform: null,
      symmetry: XZ,
    });

    const de = buildSurfaceDE(transforms, null, XZ, { schedule: null });
    expect(frame.materials).toEqual(
      surfaceSlotMaterials(
        transforms,
        ifsShadeSlots(de),
        de.patternCalibration,
      ),
    );
    expect(frame.materials?.finish).toBe(true);
  });

  it("places a 4D frame on the 4D ball projected into the slice", () => {
    const transforms = pentatope();

    const frame = buildSurfaceBlockFrame(session("ifs4"), {
      transforms,
      finalTransform: null,
      symmetry: XZ,
    });

    expect(frame.built.kind).toBe("ifs4");
    expect(frame.ball).toEqual(
      balloonBall4(buildSurfaceDE4(transforms, null, XZ, { schedule: null })),
    );
  });

  it("places a forward orbit on the origin ball of its marching radius", () => {
    const transforms = foldChain();

    const frame = buildSurfaceBlockFrame(session("escape"), {
      transforms,
      finalTransform: null,
      symmetry: XZ,
    });

    expect(frame.ball).toEqual({
      center: [0, 0, 0],
      radius: buildEscapeDE(transforms).boundingRadius,
    });
  });

  it("shades a forward orbit's one slot, the first positive-weight map", () => {
    const transforms = mandelbulbClassic();

    const frame = buildSurfaceBlockFrame(session("bulb"), {
      transforms,
      finalTransform: null,
      symmetry: XZ,
    });

    expect(frame.colors).toEqual(
      surfaceSlotColors(transforms, [surfaceForwardSlot(transforms)]),
    );
    expect(frame.trapIndices).toEqual([0]);
  });

  it("builds a forward frame under the chain twist of its own system", () => {
    const transforms = presetTransforms("mandelbulbClassic");
    const chainTwist = { rotation: [0.7, 0, 0] as Vec3 };

    const frame = buildSurfaceBlockFrame(session("bulb"), {
      transforms,
      finalTransform: null,
      symmetry: XZ,
      chainTwist,
    });

    expect(frame.built.de).toEqual(
      buildBulbDE(transforms, null, XZ, chainTwist),
    );
  });

  it("builds a 4D escape chain's frame on the 4D chain builder", () => {
    const frame = buildSurfaceBlockFrame(session("escape4"), {
      transforms: mandelboxBrick(),
      finalTransform: null,
      symmetry: XZ,
    });

    expect(frame.built.kind).toBe("escape4");
  });

  it("builds a Menger carve's frame from its block, on its one classic slot", () => {
    const transforms = defaultTransforms().map((t) => ({
      ...t,
      finish: { specular: 1 },
    }));
    const mengerTwist = { rotation: [0.3, 0, 0] as Vec3, levels: 3 };
    const resolution = resolveMengerTwist(mengerTwist);
    if (!resolution.ok) throw new Error(resolution.reasons.join("; "));

    const frame = buildSurfaceBlockFrame(session("menger"), {
      transforms,
      finalTransform: null,
      symmetry: XZ,
      mengerTwist,
    });

    expect(frame.built).toEqual({
      kind: "menger",
      de: buildMengerDE(resolution.construction),
    });
    expect(frame.colors).toEqual(
      surfaceSlotColors(transforms, [surfaceForwardSlot(transforms)]),
    );
    expect(frame.materials).toBeNull();
  });

  it("throws for a Menger carve of the session's other dimension", () => {
    expect(() =>
      buildSurfaceBlockFrame(session("menger"), {
        transforms: defaultTransforms(),
        finalTransform: null,
        symmetry: XZ,
        mengerTwist: { w: { rotation: { xw: 0.4 } } },
      }),
    ).toThrow(/dimension/);
  });
});

describe("buildSurfaceBlockFrame on a set path", () => {
  /** The default system and the same with one map appended: a leg whose
   * set path grows the arriving map out of a duplicate. */
  function growingLeg() {
    const a = {
      transforms: defaultTransforms(),
      finalTransform: null,
      symmetry: XZ,
    };
    const b = { ...a, transforms: appendTransform(a.transforms, () => 0.5) };
    const path = setAdmissibleEnds(a, b, { from: 1, to: 1 });
    if (path === null) throw new Error("expected a set path");
    return { a, b, path };
  }

  /** Each of `system`'s maps as a slot of its own: the palette a keyframe
   * resolves over its own map count. */
  const ownSlots = (system: { transforms: Transform[] }) =>
    system.transforms.map((_, baseIndex) => ({ baseIndex }));

  it("shades a between-sample's slots from both keyframes' own palettes, lerped at t", () => {
    const { a, b, path } = growingLeg();
    const t = 0.25;

    const frame = buildSurfaceBlockFrame(
      session("ifs"),
      lerpSystem(path.from, path.to, t),
      null,
      { from: a, to: b, path, t },
    );

    const fromColors = surfaceSlotColors(a.transforms, ownSlots(a));
    const toColors = surfaceSlotColors(b.transforms, ownSlots(b));
    expect(frame.colors).toHaveLength(path.from.transforms.length);
    frame.colors.forEach((color, j) => {
      const c0 = fromColors[path.fromSource[j]];
      const c1 = toColors[path.toSource[j]];
      color.forEach((v, k) => {
        expect(v).toBeCloseTo(c0[k] + (c1[k] - c0[k]) * t, 12);
      });
    });
  });

  it("dresses the duplicate in its source map's colour at the departure", () => {
    const { a, b, path } = growingLeg();
    const duplicate = path.from.transforms.length - 1;

    const frame = buildSurfaceBlockFrame(
      session("ifs"),
      lerpSystem(path.from, path.to, 1e-9),
      null,
      { from: a, to: b, path, t: 1e-9 },
    );

    const fromColors = surfaceSlotColors(a.transforms, ownSlots(a));
    const source = path.fromSource[duplicate];
    frame.colors[duplicate].forEach((v, k) => {
      expect(v).toBeCloseTo(fromColors[source][k], 6);
    });
  });

  it("lerps a between-sample's trap coordinates between the keyframes' own", () => {
    const { a, b, path } = growingLeg();
    const t = 0.75;

    const frame = buildSurfaceBlockFrame(
      session("ifs"),
      lerpSystem(path.from, path.to, t),
      null,
      { from: a, to: b, path, t },
    );

    const fromTraps = surfaceTrapIndices(a.transforms, ownSlots(a));
    const toTraps = surfaceTrapIndices(b.transforms, ownSlots(b));
    frame.trapIndices.forEach((v, j) => {
      const v0 = fromTraps[path.fromSource[j]];
      const v1 = toTraps[path.toSource[j]];
      expect(v).toBeCloseTo(v0 + (v1 - v0) * t, 12);
    });
  });
});

describe("surfaceBlockOriginBound", () => {
  it("bounds a 3D IFS frame about the origin: its centre's distance plus its radius", () => {
    const transforms = defaultTransforms().map((t) => ({
      ...t,
      position: [
        t.position[0] + 1,
        t.position[1],
        t.position[2],
      ] as typeof t.position,
    }));
    const de = buildSurfaceDE(transforms, null, XZ, { schedule: null });

    expect(surfaceBlockOriginBound({ kind: "ifs", de })).toBeCloseTo(
      Math.hypot(...de.boundCenter) + de.boundingRadius,
      12,
    );
  });

  it("is a 4D frame's own radius, already about the origin", () => {
    const de = buildSurfaceDE4(pentatope(), null, XZ, { schedule: null });

    expect(surfaceBlockOriginBound({ kind: "ifs4", de })).toBe(
      de.boundingRadius,
    );
  });
});

describe("surfaceBlockEntryBall", () => {
  it("is a 3D IFS session's balloon ball, the ball its entry places under", () => {
    const de = buildSurfaceDE(defaultTransforms(), null, XZ);

    expect(surfaceBlockEntryBall({ kind: "ifs", de })).toEqual(balloonBall(de));
  });
});

describe("surfaceBlockSessionOf", () => {
  it("yields a descent's floor to its balloon, as the entry resolves the create-target", () => {
    const s = surfaceBlockSessionOf("ifs", {
      balloonEcho: true,
      groundPlane: true,
    });

    expect(s.balloon).toBe(true);
    expect(s.groundPlane).toBe(false);
  });

  it("keeps a forward orbit's floor and never balloons it", () => {
    const s = surfaceBlockSessionOf("escape", {
      balloonEcho: true,
      groundPlane: true,
    });

    expect(s.balloon).toBe(false);
    expect(s.groundPlane).toBe(true);
  });

  it("keeps a forward orbit's trap and drops a descent's", () => {
    const trap = PRESET_TRAPS.foldChainGear!();

    expect(
      surfaceBlockSessionOf("escape", {
        balloonEcho: false,
        groundPlane: false,
        shapeTrap: trap,
      }).shapeTrap,
    ).toBe(trap);
    expect(
      surfaceBlockSessionOf("ifs", {
        balloonEcho: false,
        groundPlane: false,
        shapeTrap: trap,
      }).shapeTrap,
    ).toBeNull();
  });
});

describe("surfaceComputeSwapTarget", () => {
  it("carries a descent's balloon and floor flags", () => {
    const de = buildSurfaceDE(defaultTransforms(), null, XZ);

    expect(
      surfaceComputeSwapTarget(
        { kind: "ifs", de },
        { balloon: true, groundPlane: false, shapeTrap: null },
      ),
    ).toEqual({
      kind: "ifs",
      de,
      balloon: true,
      groundPlane: false,
      tiling: undefined,
    });
  });

  it("bakes a forward orbit's trap shape into its target", () => {
    const trap = PRESET_TRAPS.foldChainGear!();
    const de = buildEscapeDE(foldChain());

    const target = surfaceComputeSwapTarget(
      { kind: "escape", de },
      { balloon: false, groundPlane: false, shapeTrap: trap },
    );

    expect(target.kind === "escape" && target.shapeTrap).toEqual(trap.shape);
  });

  it("carries no trap fields on a forward target without a trap", () => {
    const de = buildEscapeDE(foldChain());

    const target = surfaceComputeSwapTarget(
      { kind: "escape", de },
      { balloon: false, groundPlane: true, shapeTrap: null },
    );

    expect(Object.keys(target).sort()).toEqual([
      "de",
      "groundPlane",
      "kind",
      "tiling",
    ]);
  });
});

describe("surfaceBlockMaterialsRefusal", () => {
  it("admits a lane-only change", () => {
    const de = buildSurfaceDE(defaultTransforms(), null, XZ);
    const slots = ifsShadeSlots(de);
    const shiny = defaultTransforms().map((t) => ({
      ...t,
      finish: { metalness: 1 },
    }));
    const dull = defaultTransforms().map((t) => ({
      ...t,
      finish: { metalness: 0.5 },
    }));

    expect(
      surfaceBlockMaterialsRefusal(
        surfaceSlotMaterials(shiny, slots, de.patternCalibration),
        surfaceSlotMaterials(dull, slots, de.patternCalibration),
      ),
    ).toBeNull();
  });

  it("refuses a gate that turns on", () => {
    const de = buildSurfaceDE(defaultTransforms(), null, XZ);
    const shiny = defaultTransforms().map((t) => ({
      ...t,
      finish: { metalness: 1 },
    }));

    expect(
      surfaceBlockMaterialsRefusal(
        null,
        surfaceSlotMaterials(shiny, ifsShadeSlots(de), de.patternCalibration),
      ),
    ).toMatch(/classic to finish/);
  });
});
