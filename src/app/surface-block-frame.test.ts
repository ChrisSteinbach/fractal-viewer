import { balloonBall, balloonBall4 } from "../fractal/balloon-de";
import { buildEscapeDE } from "../fractal/escape-de";
import {
  defaultTransforms,
  foldChain,
  mandelbulbClassic,
  mandelboxBrick,
  pentatope,
  PRESET_SCHEDULES,
  PRESET_TRAPS,
  presetTransforms,
} from "../fractal/presets";
import { buildSurfaceDE } from "../fractal/surface-de";
import { buildSurfaceDE4 } from "../fractal/surface-de-4d";
import type { Transform } from "../fractal/types";
import {
  buildSurfaceBlockFrame,
  surfaceBlockEntryBall,
  surfaceBlockMaterialsRefusal,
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
} from "./surface-slots";

const XZ = { order: 1, plane: "xz" } as const;

/** A plain session of `kind`: no balloon, floor, schedule, twist or trap. */
function session(
  kind: SurfaceBlockSession["kind"],
  overrides: Partial<SurfaceBlockSession> = {},
): SurfaceBlockSession {
  return {
    kind,
    balloon: false,
    groundPlane: false,
    schedule: null,
    chainTwist: null,
    shapeTrap: null,
    admitOptics: false,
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
    expect(frame.built.de).toEqual(
      buildSurfaceDE(transforms, null, XZ, {
        condensationDepthBand: undefined,
        schedule: null,
      }),
    );
  });

  it("builds a scheduled frame under the session's schedule", () => {
    const transforms = presetTransforms("spongeOfFerns");
    const schedule = PRESET_SCHEDULES.spongeOfFerns!();

    const frame = buildSurfaceBlockFrame(session("ifs", { schedule }), {
      transforms,
      finalTransform: null,
      symmetry: XZ,
    });

    expect(frame.built.de).toEqual(
      buildSurfaceDE(transforms, null, XZ, { schedule }),
    );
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
        de.visibleBoundingRadius,
        false,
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

  it("builds a 4D escape chain's frame on the 4D chain builder", () => {
    const frame = buildSurfaceBlockFrame(session("escape4"), {
      transforms: mandelboxBrick(),
      finalTransform: null,
      symmetry: XZ,
    });

    expect(frame.built.kind).toBe("escape4");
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
    const s = surfaceBlockSessionOf(
      "ifs",
      { balloonEcho: true, groundPlane: true },
      null,
    );

    expect(s.balloon).toBe(true);
    expect(s.groundPlane).toBe(false);
  });

  it("keeps a forward orbit's floor and never balloons it", () => {
    const s = surfaceBlockSessionOf(
      "escape",
      { balloonEcho: true, groundPlane: true },
      null,
    );

    expect(s.balloon).toBe(false);
    expect(s.groundPlane).toBe(true);
  });

  it("keeps a forward orbit's trap and drops a descent's", () => {
    const trap = PRESET_TRAPS.foldChainGear!();

    expect(
      surfaceBlockSessionOf(
        "escape",
        { balloonEcho: false, groundPlane: false, shapeTrap: trap },
        null,
      ).shapeTrap,
    ).toBe(trap);
    expect(
      surfaceBlockSessionOf(
        "ifs",
        { balloonEcho: false, groundPlane: false, shapeTrap: trap },
        null,
      ).shapeTrap,
    ).toBeNull();
  });

  it("admits optics only when the session's installed wire did", () => {
    const transforms: Transform[] = defaultTransforms().map((t) => ({
      ...t,
      finish: { metalness: 1 },
    }));
    const de = buildSurfaceDE(transforms, null, XZ);
    const wire = surfaceSlotMaterials(
      transforms,
      ifsShadeSlots(de),
      de.patternCalibration,
      de.visibleBoundingRadius,
    );

    expect(
      surfaceBlockSessionOf(
        "ifs",
        { balloonEcho: false, groundPlane: false },
        wire,
      ).admitOptics,
    ).toBe(false);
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
        surfaceSlotMaterials(shiny, slots, de.patternCalibration, 1),
        surfaceSlotMaterials(dull, slots, de.patternCalibration, 1),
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
        surfaceSlotMaterials(
          shiny,
          ifsShadeSlots(de),
          de.patternCalibration,
          1,
        ),
      ),
    ).toMatch(/classic to finish/);
  });
});
