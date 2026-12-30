import { sceneWithSurface } from "./scene-surface.fixture";
import { describe, expect, it, vi } from "vitest";
import { buildBulbDE } from "../distance/bulb-de";
import { buildEscapeDE } from "../distance/escape-de";
import { buildMengerDE } from "../shape/menger-de";
import { buildMengerDE4 } from "../shape/menger-de-4d";
import { resolveMengerTwist } from "../shape/menger-twist";
import type {
  MengerTwistAuthored,
  MengerTwistConstruction,
} from "../shape/menger-twist";
import { defaultTransforms, pentatope } from "../examples/presets-flakes";
import { mandelboxKifs } from "../examples/presets-surface";
import { mandelbulbClassic } from "../examples/presets-escape";
import { PEACE_SIGN_SHAPE } from "../shape/shapes";
import { resolveSphairahedron } from "../shape/sphairahedron";
import { buildSphairahedronDE } from "../distance/sphairahedron-de";
import {
  resolveSphereInversion,
  sphereInversionGenerationSlots,
} from "../shape/sphere-inversion";
import { buildSphereInversionDE } from "../distance/sphere-inversion-de";
import { buildSurfaceDE } from "../distance/surface-de-build";
import { buildSurfaceDE4 } from "../distance/surface-de-build-4d";
import type { SurfaceGrid } from "../distance/surface-grid";
import type { ShapeTrap, Transform } from "../shape/types";
import type { Vec3 } from "../shape/vec";
import type { FractalScene } from "./scene";
import { createSurfaceMaterial } from "../surface/surface-material";
import { createSurfaceMaterial4 } from "../surface/surface-material-4d";

// A continuous-motion block retargets the installed fragment system in
// place. These pin the scene half: the system is PLACED exactly as an
// install places it (balls, lighting bound, depth budget, fold class), the
// session's learned state survives (governor, strip evidence, fence
// backlog, preview cost), refusals change nothing, and an empty-space grid
// built for an earlier system can never land on a retargeted one.

function carve(block: MengerTwistAuthored): MengerTwistConstruction {
  const r = resolveMengerTwist(block);
  if (!r.ok) throw new Error(r.reasons.join("; "));
  return r.construction;
}

/** A FractalScene without a WebGL context: real fragment materials, spied
 * session-entry resets, and every field the Surface install paths read. */
function bareScene() {
  const material = createSurfaceMaterial();
  const material4 = createSurfaceMaterial4();
  const governor = { reset: vi.fn() };
  const evidence = { reset: vi.fn() };
  const flush = vi.fn();
  const scene = sceneWithSurface();
  const fields: Record<string, unknown> = {
    surfaceMaterial: material,
    surfaceMaterial4: material4,
    activeSurfaceMaterial: material,
    surfaceQuad: { material },
    surfaceComputeActive: false,
    surfaceBalloonOn: false,
    surfaceBalloonRMult: 1.6,
    surfaceGroundPlaneOn: true,
    surfaceComputeParams: null,
    surfaceFloorPaletteAlbedo: null,
    surfaceGridTexture: null,
    surfaceGridHalfExtent: null,
    surfaceGridResolution: null,
    surfaceGridEpoch: 0,
    surfaceZoomMagnification: 1,
    surfacePreviewGovernor: governor,
    surfaceRealPreviewGovernor: governor,
    stripEvidence: evidence,
    strips: { flushBacklog: flush },
    renderNeeded: false,
  };
  for (const [key, value] of Object.entries(fields)) {
    Reflect.set(key in scene["surface"] ? scene["surface"] : scene, key, value);
  }
  return { scene, material, material4, governor, evidence, flush };
}

/** The DE-derived state an install and a retarget must agree on. */
function placement(scene: FractalScene): Record<string, unknown> {
  return Object.fromEntries(
    [
      "surfaceFocusBall",
      "surfaceBalloonBall",
      "surfaceGroundBall",
      "surfaceLightingBoundRadius",
      "surfaceMinimumDepth",
      "surfaceBaseMaxDepth",
      "surfaceSlowestSigma",
      "surfaceFullMaxDepth",
      "surfaceDeFoldClass",
    ].map((key) => [
      key,
      Reflect.get(key in scene["surface"] ? scene["surface"] : scene, key),
    ]),
  );
}

function shifted(transforms: Transform[], dx: number): Transform[] {
  return transforms.map((t) => ({
    ...t,
    position: [t.position[0] + dx, t.position[1] * 0.9, t.position[2]],
  }));
}

function colorsFor(count: number): Vec3[] {
  return Array.from({ length: count }, (_, i) => [i % 2, 0.5, 1 - (i % 2)]);
}

function tinyGrid(): SurfaceGrid {
  return { resolution: 2, halfExtent: 1.03, values: new Float32Array(8) };
}

describe("FractalScene 3D Surface retarget", () => {
  const from = buildSurfaceDE(defaultTransforms());
  const to = buildSurfaceDE(shifted(defaultTransforms(), 0.15));
  const colors = colorsFor(Math.max(from.maps.length, to.maps.length));
  const traps = colors.map((_, i) => i / colors.length);

  it("places the system exactly as an install of it does", () => {
    const installed = bareScene();
    installed.scene.surface.setSurfaceSystem(from, colors, traps);
    installed.scene.surface.setSurfaceSystem(to, colors, traps);
    const retargeted = bareScene();
    retargeted.scene.surface.setSurfaceSystem(from, colors, traps);

    expect(
      retargeted.scene.surface.retargetSurfaceSystem(to, colors, traps),
    ).toBe(null);

    expect(placement(retargeted.scene)).toEqual(placement(installed.scene));
    expect(placement(retargeted.scene)).not.toEqual(
      placement(bareSceneWith(from, colors, traps)),
    );
  });

  it("keeps the governor, strip evidence, fence backlog and preview cost", () => {
    const { scene, governor, evidence, flush } = bareScene();
    scene.surface.setSurfaceSystem(from, colors, traps);
    scene["surface"].costs.observePreview(0.02);
    scene["surface"].costs.observeFull(0.5, 1);
    Reflect.set(scene, "renderNeeded", false);
    governor.reset.mockClear();
    evidence.reset.mockClear();
    flush.mockClear();

    scene.surface.retargetSurfaceSystem(to, colors, traps);

    expect(governor.reset).not.toHaveBeenCalled();
    expect(evidence.reset).not.toHaveBeenCalled();
    expect(flush).not.toHaveBeenCalled();
    expect(scene["surface"].costs.previewMs).toBe(0.02);
    // The completed full frame priced a system that is gone.
    expect(scene["surface"].costs.fullMs).toBeNull();
    expect(scene.needsRender).toBe(true);
  });

  it("refuses a program flip, the compute route and an inactive tracer, changing nothing", () => {
    const folds = buildSurfaceDE(mandelboxKifs());
    const { scene, material, material4 } = bareScene();
    scene.surface.setSurfaceSystem(from, colors, traps);
    Reflect.set(scene, "renderNeeded", false);
    const before = placement(scene);
    const version = material.version;
    const foldColors = colorsFor(folds.maps.length);

    expect(scene.surface.retargetSurfaceSystem(folds, foldColors, [])).toMatch(
      /descent core/,
    );
    Reflect.set(scene["surface"], "surfaceComputeActive", true);
    expect(scene.surface.retargetSurfaceSystem(to, colors, traps)).toMatch(
      /compute/,
    );
    Reflect.set(scene["surface"], "surfaceComputeActive", false);
    Reflect.set(scene["surface"], "activeSurfaceMaterial", material4);
    expect(scene.surface.retargetSurfaceSystem(to, colors, traps)).toMatch(
      /not installed on this tracer/,
    );

    expect(placement(scene)).toEqual(before);
    expect(material.version).toBe(version);
    expect(scene.needsRender).toBe(false);
  });

  it("drops the grid and refuses a build requested before the retarget", () => {
    const { scene } = bareScene();
    scene.surface.setSurfaceSystem(from, colors, traps);
    const entryTicket = scene.surface.surfaceGridTicket;
    expect(scene.surface.setSurfaceGrid(tinyGrid(), entryTicket)).toBe(true);
    expect(scene.surface.surfaceGridInfo).not.toBeNull();

    scene.surface.retargetSurfaceSystem(to, colors, traps);

    expect(scene.surface.surfaceGridInfo).toBeNull();
    // A build requested for the entry system lands after the retarget.
    expect(scene.surface.setSurfaceGrid(tinyGrid(), entryTicket)).toBe(false);
    expect(scene.surface.surfaceGridInfo).toBeNull();
  });

  it("installs a grid requested for the retargeted system when the block ends", () => {
    const { scene } = bareScene();
    scene.surface.setSurfaceSystem(from, colors, traps);
    scene.surface.retargetSurfaceSystem(to, colors, traps);

    // The block-end request reads the ticket after the last retarget.
    const blockEndTicket = scene.surface.surfaceGridTicket;

    expect(scene.surface.setSurfaceGrid(tinyGrid(), blockEndTicket)).toBe(true);
    expect(scene.surface.surfaceGridInfo).not.toBeNull();
  });

  it("refuses a block-end grid once another retarget has replaced its system", () => {
    const { scene } = bareScene();
    scene.surface.setSurfaceSystem(from, colors, traps);
    scene.surface.retargetSurfaceSystem(to, colors, traps);
    const staleTicket = scene.surface.surfaceGridTicket;

    scene.surface.retargetSurfaceSystem(from, colors, traps);

    expect(scene.surface.setSurfaceGrid(tinyGrid(), staleTicket)).toBe(false);
    expect(scene.surface.surfaceGridInfo).toBeNull();
  });

  it("refuses a block-end grid once a fresh install has replaced its system", () => {
    const { scene } = bareScene();
    scene.surface.setSurfaceSystem(from, colors, traps);
    scene.surface.retargetSurfaceSystem(to, colors, traps);
    const staleTicket = scene.surface.surfaceGridTicket;

    scene.surface.setSurfaceSystem(to, colors, traps);

    expect(scene.surface.setSurfaceGrid(tinyGrid(), staleTicket)).toBe(false);
    expect(
      scene.surface.setSurfaceGrid(tinyGrid(), scene.surface.surfaceGridTicket),
    ).toBe(true);
  });
});

/** A bare scene with `de` installed — the placement a retarget must move
 * away from, so the parity check above is not vacuous. */
function bareSceneWith(
  de: ReturnType<typeof buildSurfaceDE>,
  colors: Vec3[],
  traps: number[],
): FractalScene {
  const { scene } = bareScene();
  scene.surface.setSurfaceSystem(de, colors, traps);
  return scene;
}

describe("FractalScene 4D Surface retarget", () => {
  it("places the system exactly as an install does and keeps learned state", () => {
    const from = buildSurfaceDE4(pentatope());
    const to = buildSurfaceDE4(shifted(pentatope(), 0.1));
    const colors = colorsFor(Math.max(from.maps.length, to.maps.length));
    const traps = colors.map(() => 0);
    const installed = bareScene();
    installed.scene.surface.setSurfaceSystem4(from, colors, traps);
    installed.scene.surface.setSurfaceSystem4(to, colors, traps);
    const retargeted = bareScene();
    retargeted.scene.surface.setSurfaceSystem4(from, colors, traps);
    retargeted.governor.reset.mockClear();
    retargeted.evidence.reset.mockClear();
    retargeted.flush.mockClear();

    expect(
      retargeted.scene.surface.retargetSurfaceSystem4(to, colors, traps),
    ).toBe(null);

    expect(placement(retargeted.scene)).toEqual(placement(installed.scene));
    expect(retargeted.governor.reset).not.toHaveBeenCalled();
    expect(retargeted.evidence.reset).not.toHaveBeenCalled();
    expect(retargeted.flush).not.toHaveBeenCalled();
    // The 3D retarget is refused while the 4D tracer is on screen.
    expect(
      retargeted.scene.surface.retargetSurfaceSystem(
        buildSurfaceDE(defaultTransforms()),
        colors,
        traps,
      ),
    ).toMatch(/not installed on this tracer/);
  });
});

describe("FractalScene forward-orbit Surface retarget", () => {
  const trap: ShapeTrap = {
    shape: PEACE_SIGN_SHAPE,
    position: [0.3, -0.2, 0.5],
    scale: 0.5,
    mode: "threshold",
    threshold: 0.3,
    fade: 0.1,
  };

  function mandelbox(position: Vec3, scale = 1): Transform {
    return {
      id: 0,
      position,
      rotation: [0, 0, 0],
      scale: [scale, scale, scale],
      variations: [{ type: "mandelbox", weight: 2 }],
    };
  }

  it("places an escape chain as its install does and stores the trap's moved pose", () => {
    const from = buildEscapeDE([mandelbox([0.4, 0.3, 0.2])]);
    const to = buildEscapeDE([mandelbox([0.1, -0.2, 0.6], 1.2)]);
    const moved: ShapeTrap = { ...trap, position: [0, 0, 0.1] };
    const installed = bareScene();
    installed.scene.surface.setEscapeSystem(from, [1, 0, 0], trap);
    installed.scene.surface.setEscapeSystem(to, [0, 1, 0], moved);
    const retargeted = bareScene();
    retargeted.scene.surface.setEscapeSystem(from, [1, 0, 0], trap);
    retargeted.governor.reset.mockClear();

    expect(
      retargeted.scene.surface.retargetEscapeSystem(to, [0, 1, 0], moved),
    ).toBeNull();

    expect(placement(retargeted.scene)).toEqual(placement(installed.scene));
    expect(Reflect.get(retargeted.scene["surface"], "surfaceShapeTrap")).toBe(
      moved,
    );
    expect(retargeted.governor.reset).not.toHaveBeenCalled();
    // A Mandelbulb is another arm of the same material: refused.
    expect(
      retargeted.scene.surface.retargetBulbSystem(
        buildBulbDE([
          {
            id: 0,
            position: [0, 0, 0],
            rotation: [0, 0, 0],
            scale: [1, 1, 1],
            variations: [{ type: "bulb", weight: 1 }],
          },
        ]),
        [1, 1, 1],
        moved,
      ),
    ).toMatch(/not on the bulb arm/);
  });

  it("places a Menger carve as its install does, keeping the session's learned state", () => {
    const from = buildMengerDE(carve({ levels: 3 }));
    const to = buildMengerDE(carve({ levels: 3, rotation: [0.4, 0, 0] }));
    const installed = bareScene();
    installed.scene.surface.setMengerSystem(to, [0, 1, 0]);
    const retargeted = bareScene();
    retargeted.scene.surface.setMengerSystem(from, [1, 0, 0]);
    retargeted.governor.reset.mockClear();
    retargeted.flush.mockClear();

    expect(
      retargeted.scene.surface.retargetMengerSystem(to, [0, 1, 0]),
    ).toBeNull();

    expect(placement(retargeted.scene)).toEqual(placement(installed.scene));
    expect(retargeted.governor.reset).not.toHaveBeenCalled();
    expect(retargeted.flush).not.toHaveBeenCalled();
  });
});

describe("FractalScene Surface installs after a 4D session", () => {
  // A 4D WebGL session leaves its tracer active, and a 3D install's
  // balloon and floor applies dispatch on the active tracer — so every 3D
  // install must make its own tracer active BEFORE it places the system,
  // or the floor lands on the 4D material and the 3D one draws without it.
  const installs: [string, (scene: FractalScene) => void][] = [
    [
      "IFS",
      (scene) => {
        const de = buildSurfaceDE(defaultTransforms());
        const colors = colorsFor(de.maps.length);
        scene.surface.setSurfaceSystem(
          de,
          colors,
          colors.map(() => 0),
        );
      },
    ],
    [
      "escape",
      (scene) => {
        scene.surface.setEscapeSystem(
          buildEscapeDE([
            {
              id: 0,
              position: [0.4, 0.3, 0.2],
              rotation: [0, 0, 0],
              scale: [1, 1, 1],
              variations: [{ type: "mandelbox", weight: 2 }],
            },
          ]),
          [1, 0, 0],
        );
      },
    ],
    [
      "bulb",
      (scene) => {
        scene.surface.setBulbSystem(
          buildBulbDE([
            {
              id: 0,
              position: [0, 0, 0],
              rotation: [0, 0, 0],
              scale: [1, 1, 1],
              variations: [{ type: "bulb", weight: 1 }],
            },
          ]),
          [1, 1, 1],
        );
      },
    ],
    [
      "sphere-inversion",
      (scene) => {
        const r = resolveSphereInversion({
          arrangement: "ico12",
          seed: { kind: "cutShell" },
          depth: 5,
        });
        if (!r.ok) throw new Error(r.reasons.join("; "));
        scene.surface.setSphereInversionSystem(
          buildSphereInversionDE(r.construction),
          colorsFor(sphereInversionGenerationSlots(5)),
        );
      },
    ],
    [
      "Menger carve",
      (scene) => {
        const r = resolveMengerTwist({});
        if (!r.ok) throw new Error(r.reasons.join("; "));
        scene.surface.setMengerSystem(buildMengerDE(r.construction), [1, 1, 1]);
      },
    ],
    [
      "sphairahedron",
      (scene) => {
        const r = resolveSphairahedron({ family: "tetra333" });
        if (!r.ok) throw new Error(r.reasons.join("; "));
        scene.surface.setSphairahedronSystem(
          buildSphairahedronDE(r.construction),
          colorsFor(4),
        );
      },
    ],
  ];

  it.each(installs)(
    "a %s install packs the floor onto the 3D tracer",
    (_, install) => {
      const fresh = bareScene();
      install(fresh.scene);
      const after4D = bareScene();
      Reflect.set(
        after4D.scene["surface"],
        "activeSurfaceMaterial",
        after4D.material4,
      );

      install(after4D.scene);

      expect(fresh.material.defines.SURFACE_GROUND_PLANE).toBe(1);
      expect(after4D.material.defines).toEqual(fresh.material.defines);
      expect(after4D.material4.defines.SURFACE4_GROUND_PLANE ?? 0).toBe(0);
    },
  );
});

// The compute route's half: the renderer swaps its own buffers
// (SurfaceComputeRenderer.setSystem), and the scene keeps the placement
// the frame specs read in step, without an entry's resets.
describe("FractalScene compute Surface retarget", () => {
  const from = buildSurfaceDE(defaultTransforms());
  const to = buildSurfaceDE(shifted(defaultTransforms(), 0.15));

  it("places a 3D IFS system exactly as a compute entry of it does", () => {
    const entered = bareScene();
    entered.scene.surface.enterSurfaceComputeSession(to, true, false);
    const retargeted = bareScene();
    retargeted.scene.surface.enterSurfaceComputeSession(from, true, false);
    const before = placement(retargeted.scene);

    expect(
      retargeted.scene.surface.retargetSurfaceComputeSystem({
        kind: "ifs",
        de: to,
      }),
    ).toBeNull();

    expect(placement(retargeted.scene)).toEqual(placement(entered.scene));
    expect(placement(retargeted.scene)).not.toEqual(before);
  });

  it("keeps the governor, strip evidence, fence backlog and preview cost", () => {
    const { scene, governor, evidence, flush } = bareScene();
    scene.surface.enterSurfaceComputeSession(from, false, true);
    scene["surface"].costs.observePreview(0.02);
    Reflect.set(scene, "renderNeeded", false);
    governor.reset.mockClear();
    evidence.reset.mockClear();
    flush.mockClear();

    scene.surface.retargetSurfaceComputeSystem({ kind: "ifs", de: to });

    expect(governor.reset).not.toHaveBeenCalled();
    expect(evidence.reset).not.toHaveBeenCalled();
    expect(flush).not.toHaveBeenCalled();
    expect(scene["surface"].costs.previewMs).toBe(0.02);
    expect(scene.needsRender).toBe(true);
  });

  it("keeps a floorless 4D session's floor ball absent", () => {
    const entered = bareScene();
    entered.scene.surface.enterSurfaceCompute4Session(
      buildSurfaceDE4(shifted(pentatope(), 0.1)),
      false,
      false,
    );
    const retargeted = bareScene();
    retargeted.scene.surface.enterSurfaceCompute4Session(
      buildSurfaceDE4(pentatope()),
      false,
      false,
    );

    retargeted.scene.surface.retargetSurfaceComputeSystem({
      kind: "ifs4",
      de: buildSurfaceDE4(shifted(pentatope(), 0.1)),
    });

    expect(placement(retargeted.scene)).toEqual(placement(entered.scene));
    expect(
      Reflect.get(retargeted.scene["surface"], "surfaceGroundBall"),
    ).toBeNull();
  });

  it("places a forward orbit on its marching ball and never balloons it", () => {
    const de = buildBulbDE(mandelbulbClassic());
    const entered = bareScene();
    entered.scene.surface.enterSurfaceComputeBulbSession(
      true,
      de.boundingRadius,
    );
    const retargeted = bareScene();
    retargeted.scene.surface.enterSurfaceComputeBulbSession(true, 0.5);

    retargeted.scene.surface.retargetSurfaceComputeSystem({ kind: "bulb", de });

    expect(placement(retargeted.scene)).toEqual(placement(entered.scene));
    expect(
      Reflect.get(retargeted.scene["surface"], "surfaceBalloonBall"),
    ).toBeNull();
  });

  it.each([
    ["3D", "menger", false],
    ["4D", "menger4", true],
  ] as const)(
    "places a %s Menger carve exactly as a compute entry of it does",
    (_, kind, fourD) => {
      const construction = carve({
        levels: 3,
        ...(fourD ? { w: { rotation: { xw: 0.4 } } } : {}),
      });
      const de = fourD
        ? buildMengerDE4(construction)
        : buildMengerDE(construction);
      const entered = bareScene();
      entered.scene.surface.enterSurfaceComputeMengerSession(
        fourD,
        true,
        de.boundingRadius,
        de.maxDepth,
      );
      const retargeted = bareScene();
      retargeted.scene.surface.enterSurfaceComputeMengerSession(
        fourD,
        true,
        0.5,
        1,
      );

      expect(
        retargeted.scene.surface.retargetSurfaceComputeSystem({ kind, de }),
      ).toBeNull();

      expect(placement(retargeted.scene)).toEqual(placement(entered.scene));
    },
  );

  it("refuses off the compute route and across dimensions, changing nothing", () => {
    const webgl = bareScene();
    webgl.scene.surface.setSurfaceSystem(
      from,
      colorsFor(4),
      [0, 0.25, 0.5, 0.75],
    );
    const webglBefore = placement(webgl.scene);
    const compute = bareScene();
    compute.scene.surface.enterSurfaceComputeSession(from, false, false);
    const computeBefore = placement(compute.scene);

    expect(
      webgl.scene.surface.retargetSurfaceComputeSystem({ kind: "ifs", de: to }),
    ).toMatch(/not on the compute renderer/);
    expect(
      compute.scene.surface.retargetSurfaceComputeSystem({
        kind: "ifs4",
        de: buildSurfaceDE4(pentatope()),
      }),
    ).toMatch(/changes dimension/);

    expect(placement(webgl.scene)).toEqual(webglBefore);
    expect(placement(compute.scene)).toEqual(computeBefore);
  });
});

describe("FractalScene Surface leg placement", () => {
  it("drops the floor under the leg's ball, not the installed system's", () => {
    const { scene, material } = bareScene();
    scene.surface.setSurfaceSystem(
      buildSurfaceDE(defaultTransforms()),
      colorsFor(4),
      [0, 0.25, 0.5, 0.75],
    );
    const ball = { center: [0.1, 0.2, 0.3] as Vec3, radius: 2.5 };

    scene.surface.setSurfaceLegPlacement(ball);

    expect(Reflect.get(scene["surface"], "surfaceFocusBall")).toEqual(ball);
    expect(Reflect.get(scene["surface"], "surfaceBalloonBall")).toEqual(ball);
    expect(material.uniforms.uGroundBallR.value).toBe(2.5);
    expect(
      (
        material.uniforms.uGroundBallC.value as { toArray(): number[] }
      ).toArray(),
    ).toEqual([0.1, 0.2, 0.3]);
  });

  it("gives no ball to a session that carries none", () => {
    const { scene } = bareScene();
    scene.surface.enterSurfaceComputeEscapeSession(false, 2);

    scene.surface.setSurfaceLegPlacement({ center: [0, 0, 0], radius: 3 });

    expect(Reflect.get(scene["surface"], "surfaceBalloonBall")).toBeNull();
    expect(Reflect.get(scene["surface"], "surfaceGroundBall")).toBeNull();
    expect(Reflect.get(scene["surface"], "surfaceFocusBall")).toEqual({
      center: [0, 0, 0],
      radius: 3,
    });
  });
});
