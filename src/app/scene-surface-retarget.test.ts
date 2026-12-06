import { describe, expect, it, vi } from "vitest";
import { buildBulbDE } from "../fractal/bulb-de";
import { buildEscapeDE } from "../fractal/escape-de";
import { buildMengerDE } from "../fractal/menger-de";
import { resolveMengerTwist } from "../fractal/menger-twist";
import {
  defaultTransforms,
  mandelboxKifs,
  pentatope,
} from "../fractal/presets";
import { PEACE_SIGN_SHAPE } from "../fractal/shapes";
import { resolveSphairahedron } from "../fractal/sphairahedron";
import { buildSphairahedronDE } from "../fractal/sphairahedron-de";
import {
  resolveSphereInversion,
  sphereInversionGenerationSlots,
} from "../fractal/sphere-inversion";
import { buildSphereInversionDE } from "../fractal/sphere-inversion-de";
import { buildSurfaceDE } from "../fractal/surface-de";
import { buildSurfaceDE4 } from "../fractal/surface-de-4d";
import type { SurfaceGrid } from "../fractal/surface-grid";
import type { ShapeTrap, Transform, Vec3 } from "../fractal/types";
import { FractalScene } from "./scene";
import { createSurfaceMaterial } from "./surface-material";
import { createSurfaceMaterial4 } from "./surface-material-4d";

// A continuous-motion block retargets the installed fragment system in
// place. These pin the scene half: the system is PLACED exactly as an
// install places it (balls, lighting bound, depth budget, fold class), the
// session's learned state survives (governor, strip evidence, fence
// backlog, preview cost), refusals change nothing, and an empty-space grid
// built for an earlier system can never land on a retargeted one.

/** A FractalScene without a WebGL context: real fragment materials, spied
 * session-entry resets, and every field the Surface install paths read. */
function bareScene() {
  const material = createSurfaceMaterial();
  const material4 = createSurfaceMaterial4();
  const governor = { reset: vi.fn() };
  const evidence = { reset: vi.fn() };
  const flush = vi.fn();
  const scene = Object.create(FractalScene.prototype) as FractalScene;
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
    surfaceRetargetedSinceInstall: false,
    surfaceZoomMagnification: 1,
    surfacePreviewGovernor: governor,
    stripEvidence: evidence,
    flushStripBacklog: flush,
    renderNeeded: false,
  };
  for (const [key, value] of Object.entries(fields)) {
    Reflect.set(scene, key, value);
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
    ].map((key) => [key, Reflect.get(scene, key)]),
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
    installed.scene.setSurfaceSystem(from, colors, traps);
    installed.scene.setSurfaceSystem(to, colors, traps);
    const retargeted = bareScene();
    retargeted.scene.setSurfaceSystem(from, colors, traps);

    expect(retargeted.scene.retargetSurfaceSystem(to, colors, traps)).toBe(
      null,
    );

    expect(placement(retargeted.scene)).toEqual(placement(installed.scene));
    expect(placement(retargeted.scene)).not.toEqual(
      placement(bareSceneWith(from, colors, traps)),
    );
  });

  it("keeps the governor, strip evidence, fence backlog and preview cost", () => {
    const { scene, governor, evidence, flush } = bareScene();
    scene.setSurfaceSystem(from, colors, traps);
    Reflect.set(scene, "surfacePreviewPxCostMs", 0.02);
    Reflect.set(scene, "surfaceFullPxCostMs", 0.5);
    Reflect.set(scene, "renderNeeded", false);
    governor.reset.mockClear();
    evidence.reset.mockClear();
    flush.mockClear();

    scene.retargetSurfaceSystem(to, colors, traps);

    expect(governor.reset).not.toHaveBeenCalled();
    expect(evidence.reset).not.toHaveBeenCalled();
    expect(flush).not.toHaveBeenCalled();
    expect(Reflect.get(scene, "surfacePreviewPxCostMs")).toBe(0.02);
    // The completed full frame priced a system that is gone.
    expect(Reflect.get(scene, "surfaceFullPxCostMs")).toBeNull();
    expect(scene.needsRender).toBe(true);
  });

  it("refuses a program flip, the compute route and an inactive tracer, changing nothing", () => {
    const folds = buildSurfaceDE(mandelboxKifs());
    const { scene, material, material4 } = bareScene();
    scene.setSurfaceSystem(from, colors, traps);
    Reflect.set(scene, "renderNeeded", false);
    const before = placement(scene);
    const version = material.version;
    const foldColors = colorsFor(folds.maps.length);

    expect(scene.retargetSurfaceSystem(folds, foldColors, [])).toMatch(
      /descent core/,
    );
    Reflect.set(scene, "surfaceComputeActive", true);
    expect(scene.retargetSurfaceSystem(to, colors, traps)).toMatch(/compute/);
    Reflect.set(scene, "surfaceComputeActive", false);
    Reflect.set(scene, "activeSurfaceMaterial", material4);
    expect(scene.retargetSurfaceSystem(to, colors, traps)).toMatch(
      /not installed on this tracer/,
    );

    expect(placement(scene)).toEqual(before);
    expect(material.version).toBe(version);
    expect(scene.needsRender).toBe(false);
  });

  it("drops the grid and refuses a late build until the next install", () => {
    const { scene } = bareScene();
    scene.setSurfaceSystem(from, colors, traps);
    expect(scene.setSurfaceGrid(tinyGrid())).toBe(true);
    expect(scene.surfaceGridInfo).not.toBeNull();

    scene.retargetSurfaceSystem(to, colors, traps);

    expect(scene.surfaceGridInfo).toBeNull();
    // A build requested for the entry system lands after the retarget.
    expect(scene.setSurfaceGrid(tinyGrid())).toBe(false);
    expect(scene.surfaceGridInfo).toBeNull();
    scene.setSurfaceSystem(to, colors, traps);
    expect(scene.setSurfaceGrid(tinyGrid())).toBe(true);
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
  scene.setSurfaceSystem(de, colors, traps);
  return scene;
}

describe("FractalScene 4D Surface retarget", () => {
  it("places the system exactly as an install does and keeps learned state", () => {
    const from = buildSurfaceDE4(pentatope());
    const to = buildSurfaceDE4(shifted(pentatope(), 0.1));
    const colors = colorsFor(Math.max(from.maps.length, to.maps.length));
    const traps = colors.map(() => 0);
    const installed = bareScene();
    installed.scene.setSurfaceSystem4(from, colors, traps);
    installed.scene.setSurfaceSystem4(to, colors, traps);
    const retargeted = bareScene();
    retargeted.scene.setSurfaceSystem4(from, colors, traps);
    retargeted.governor.reset.mockClear();
    retargeted.evidence.reset.mockClear();
    retargeted.flush.mockClear();

    expect(retargeted.scene.retargetSurfaceSystem4(to, colors, traps)).toBe(
      null,
    );

    expect(placement(retargeted.scene)).toEqual(placement(installed.scene));
    expect(retargeted.governor.reset).not.toHaveBeenCalled();
    expect(retargeted.evidence.reset).not.toHaveBeenCalled();
    expect(retargeted.flush).not.toHaveBeenCalled();
    // The 3D retarget is refused while the 4D tracer is on screen.
    expect(
      retargeted.scene.retargetSurfaceSystem(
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
    installed.scene.setEscapeSystem(from, [1, 0, 0], trap);
    installed.scene.setEscapeSystem(to, [0, 1, 0], moved);
    const retargeted = bareScene();
    retargeted.scene.setEscapeSystem(from, [1, 0, 0], trap);
    retargeted.governor.reset.mockClear();

    expect(
      retargeted.scene.retargetEscapeSystem(to, [0, 1, 0], moved),
    ).toBeNull();

    expect(placement(retargeted.scene)).toEqual(placement(installed.scene));
    expect(Reflect.get(retargeted.scene, "surfaceShapeTrap")).toBe(moved);
    expect(retargeted.governor.reset).not.toHaveBeenCalled();
    // A Mandelbulb is another arm of the same material: refused.
    expect(
      retargeted.scene.retargetBulbSystem(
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
        scene.setSurfaceSystem(
          de,
          colors,
          colors.map(() => 0),
        );
      },
    ],
    [
      "escape",
      (scene) => {
        scene.setEscapeSystem(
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
        scene.setBulbSystem(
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
        scene.setSphereInversionSystem(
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
        scene.setMengerSystem(buildMengerDE(r.construction), [1, 1, 1]);
      },
    ],
    [
      "sphairahedron",
      (scene) => {
        const r = resolveSphairahedron({ family: "tetra333" });
        if (!r.ok) throw new Error(r.reasons.join("; "));
        scene.setSphairahedronSystem(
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
      Reflect.set(after4D.scene, "activeSurfaceMaterial", after4D.material4);

      install(after4D.scene);

      expect(fresh.material.defines.SURFACE_GROUND_PLANE).toBe(1);
      expect(after4D.material.defines).toEqual(fresh.material.defines);
      expect(after4D.material4.defines.SURFACE4_GROUND_PLANE ?? 0).toBe(0);
    },
  );
});
