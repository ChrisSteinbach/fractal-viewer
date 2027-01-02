import { buildEscapeDE } from "../distance/escape-de";
import { resolveSphereInversion } from "../shape/sphere-inversion";
import { buildSphereInversionDE } from "../distance/sphere-inversion-de";
import { buildSurfaceDE } from "../distance/surface-de-build";
import { buildSurfaceDE4 } from "../distance/surface-de-build-4d";
import { defaultTransforms } from "../examples/presets-flakes";
import { presetTransforms } from "../examples/presets-catalog";
import { foldChain } from "../examples/presets-escape";
import {
  planSurfaceComputeSwap,
  surfaceComputeSessionPlan,
  surfaceComputeSessionShape,
  type SurfaceComputeSessionSettings,
  type SurfaceComputeSessionSystem,
} from "./surface-compute-plan";
import type { SurfaceComputeAnyTarget } from "./surface-compute-target";

const settings: SurfaceComputeSessionSettings = {
  shadeDeWidth: undefined,
  lighting: false,
  opticsBackend: undefined,
  transportMaxPaths: undefined,
  sphereInversionTransportChunkPaths: undefined,
  sphereInversionExactNormal: false,
  transportLogOff: false,
};
const limits = { maxComputeWorkgroupStorageSize: 16384 };

const system = (
  target: SurfaceComputeAnyTarget,
  slots = 4,
): SurfaceComputeSessionSystem => ({
  target,
  colors: Array.from({ length: slots }, () => [1, 1, 1]),
  trapIndices: Array.from({ length: slots }, (_, i) => i / slots),
  materials: null,
});

const ifs = (): SurfaceComputeAnyTarget => ({
  kind: "ifs",
  de: buildSurfaceDE(defaultTransforms()),
});

describe("the shading taps' width in a session's plan", () => {
  const folds = (type: "spherefold" | "mandelbox", count: number) =>
    buildSurfaceDE(
      Array.from({ length: count }, (_, id) => ({
        id,
        position: [0.1 * id, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.1, 0.1, 0.1],
        variations: [{ type, weight: 1 }],
      })),
    );
  const shadeSource = (
    de: ReturnType<typeof buildSurfaceDE>,
    shadeDeWidth?: number,
  ): string =>
    surfaceComputeSessionPlan(
      {
        target: { kind: "ifs", de },
        colors: de.maps.map(() => [1, 1, 1]),
        trapIndices: de.maps.map((_, i) => i),
        materials: null,
      },
      {
        shadeDeWidth,
        lighting: false,
        opticsBackend: undefined,
        transportMaxPaths: undefined,
        sphereInversionTransportChunkPaths: undefined,
        sphereInversionExactNormal: false,
        transportLogOff: false,
      },
      { maxComputeWorkgroupStorageSize: 16384 },
    ).sources.shade;

  it("is four on a sparse fold system and one on a dense one", () => {
    const sparse = folds("spherefold", 2);
    const dense = folds("mandelbox", 13);
    expect(shadeSource(sparse)).toBe(shadeSource(sparse, 4));
    expect(shadeSource(sparse)).not.toBe(shadeSource(sparse, 1));
    expect(shadeSource(dense)).toBe(shadeSource(dense, 1));
  });
});

describe("the session plan's variants", () => {
  it.each(["menger", "hyperMenger"] as const)(
    "allocates the box uniform for the %s march and shade",
    (preset) => {
      const maps = presetTransforms(preset);
      const target: SurfaceComputeAnyTarget =
        preset === "menger"
          ? { kind: "ifs", de: buildSurfaceDE(maps) }
          : { kind: "ifs4", de: buildSurfaceDE4(maps) };
      const plan = surfaceComputeSessionPlan(
        system(target, maps.length),
        settings,
        limits,
      );

      expect(plan.blockTreeData).not.toBeNull();
      for (const code of Object.values(plan.sources)) {
        if (code !== null)
          expect(code).toContain("@binding(13) var<uniform> blockTree");
      }
    },
  );

  it("keeps the classic program and bindings for an affine tetrahedron", () => {
    const maps = presetTransforms("sierpinski");
    const plan = surfaceComputeSessionPlan(
      system({ kind: "ifs", de: buildSurfaceDE(maps) }, maps.length),
      settings,
      limits,
    );

    expect(plan.blockTreeData).toBeNull();
    expect(plan.sources.march).not.toContain("blockTree");
    expect(plan.sources.shade).not.toContain("blockTree");
  });

  it("plans a 4D descent with its own kernels and params size", () => {
    const three = surfaceComputeSessionPlan(system(ifs()), settings, limits);
    const four = surfaceComputeSessionPlan(
      system({ kind: "ifs4", de: buildSurfaceDE4(defaultTransforms()) }),
      settings,
      limits,
    );

    expect(four.sources.march).not.toBe(three.sources.march);
    expect(four.paramsBufferSize).not.toBe(three.paramsBufferSize);
  });

  it("reads a small sphere-inversion table from workgroup memory only where the device has room", () => {
    const authored = resolveSphereInversion({
      arrangement: "oct6",
      seed: { kind: "ball", size: 0.28 },
      depth: 2,
    });
    if (!authored.ok) throw new Error(authored.reasons.join("; "));
    const glass = system({
      kind: "sphereInversion",
      de: buildSphereInversionDE(authored.construction),
    });

    const roomy = surfaceComputeSessionPlan(glass, settings, limits);
    const tight = surfaceComputeSessionPlan(glass, settings, {
      maxComputeWorkgroupStorageSize: 256,
    });

    expect(roomy.sources.march).toContain("var<workgroup>");
    expect(tight.sources.march).not.toBe(roomy.sources.march);
  });
});

describe("planSurfaceComputeSwap", () => {
  const live = () => {
    const plan = surfaceComputeSessionPlan(system(ifs()), settings, limits);
    return {
      gone: false,
      settings,
      shape: surfaceComputeSessionShape(plan),
    };
  };

  it("admits the same shape of system", () => {
    expect(planSurfaceComputeSwap(live(), system(ifs()), limits).ok).toBe(true);
  });

  it.each(["menger", "hyperMenger"] as const)(
    "keeps a %s motion session through an intermediate shape that needs the ball search",
    (preset) => {
      const maps = presetTransforms(preset);
      const tilted = maps.map((map, i) =>
        i === 0 ? { ...map, rotation: [0, 0, 12] as typeof map.rotation } : map,
      );
      const original = system(
        preset === "menger"
          ? { kind: "ifs", de: buildSurfaceDE(maps) }
          : { kind: "ifs4", de: buildSurfaceDE4(maps) },
        maps.length,
      );
      const next = system(
        preset === "menger"
          ? { kind: "ifs", de: buildSurfaceDE(tilted) }
          : { kind: "ifs4", de: buildSurfaceDE4(tilted) },
        tilted.length,
      );
      const installed = {
        gone: false,
        settings,
        shape: surfaceComputeSessionShape(
          surfaceComputeSessionPlan(original, settings, limits),
        ),
      };
      const holding = planSurfaceComputeSwap(installed, next, limits, true);

      expect(installed.shape.boxSearch).toBe(true);
      expect(holding.ok).toBe(true);
      if (!holding.ok || !holding.plan.blockTreeData)
        throw new Error("the motion box buffer was not retained");
      expect(
        new Uint8Array(holding.plan.blockTreeData).every((lane) => lane === 0),
      ).toBe(true);
      expect(planSurfaceComputeSwap(installed, next, limits).ok).toBe(false);
    },
  );

  it.each([
    ["a destroyed session", { gone: true }, "the session is gone"],
    [
      "a session built without a plan",
      { settings: null },
      "the session was built without a plan",
    ],
    [
      "a session with no shape",
      { shape: null },
      "the session was built without a plan",
    ],
  ])("refuses %s", (_name, change, reason) => {
    expect(
      planSurfaceComputeSwap({ ...live(), ...change }, system(ifs()), limits),
    ).toEqual({ ok: false, reason });
  });

  it("refuses a kind that is never retargeted in place", () => {
    const sphere = system({
      kind: "sphairahedron",
    } as unknown as SurfaceComputeAnyTarget);

    expect(planSurfaceComputeSwap(live(), sphere, limits)).toEqual({
      ok: false,
      reason: "a sphairahedron session is never retargeted in place",
    });
  });

  it("reports why a system cannot be planned", () => {
    const broken = system({
      kind: "ifs",
      de: {},
    } as unknown as SurfaceComputeAnyTarget);

    const result = planSurfaceComputeSwap(live(), broken, limits);

    expect(result.ok === false && result.reason).toMatch(
      /^the system cannot be planned: /,
    );
  });

  it("refuses a system whose kernel text differs, naming what differs", () => {
    const escape = system(
      { kind: "escape", de: buildEscapeDE(foldChain()) },
      1,
    );

    const result = planSurfaceComputeSwap(live(), escape, limits);

    expect(result.ok).toBe(false);
  });
});
