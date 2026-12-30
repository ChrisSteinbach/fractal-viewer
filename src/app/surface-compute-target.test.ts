import { buildSurfaceDE } from "../fractal/surface-de-build";
import { defaultTransforms } from "../fractal/presets-flakes";
import { starFoundry } from "../fractal/presets-compositions";
import { resolveSphereInversion } from "../fractal/sphere-inversion";
import { buildSphereInversionDE } from "../fractal/sphere-inversion-de";
import { resolveTiling } from "../fractal/tiling";
import {
  isDescentTarget,
  isForwardTarget,
  isFourDTarget,
  isMengerTarget,
  isSphairahedronTarget,
  isSphereInversionTarget,
  sphereInversionGpuTablesFor,
  surfaceComputeShadeDeWidth,
  surfaceComputeTargetMeshIds,
  type SurfaceComputeAnyTarget,
} from "./surface-compute-target";

const kinds: SurfaceComputeAnyTarget["kind"][] = [
  "ifs",
  "ifs4",
  "escape",
  "escape4",
  "bulb",
  "menger",
  "menger4",
  "sphairahedron",
  "sphairahedron4",
  "sphereInversion",
  "sphereInversion4",
];
const of = (kind: SurfaceComputeAnyTarget["kind"]): SurfaceComputeAnyTarget =>
  ({ kind, de: {} }) as unknown as SurfaceComputeAnyTarget;

describe("the target's kind", () => {
  it.each([
    [
      "4D",
      isFourDTarget,
      ["ifs4", "escape4", "menger4", "sphairahedron4", "sphereInversion4"],
    ],
    ["a forward orbit", isForwardTarget, ["escape", "escape4", "bulb"]],
    ["a descent", isDescentTarget, ["ifs", "ifs4"]],
    ["a Menger carve", isMengerTarget, ["menger", "menger4"]],
    [
      "a sphairahedron",
      isSphairahedronTarget,
      ["sphairahedron", "sphairahedron4"],
    ],
    [
      "a sphere inversion",
      isSphereInversionTarget,
      ["sphereInversion", "sphereInversion4"],
    ],
  ])("says which kinds are %s", (_name, ask, expected) => {
    expect(kinds.filter((kind) => ask(of(kind)))).toEqual(expected);
  });
});

describe("surfaceComputeTargetMeshIds", () => {
  it("is empty for a mesh-free system", () => {
    expect(
      surfaceComputeTargetMeshIds({
        kind: "ifs",
        de: buildSurfaceDE(defaultTransforms()),
      }),
    ).toEqual([]);
  });

  it("names the meshes of a system's condensation shapes", () => {
    expect(
      surfaceComputeTargetMeshIds({
        kind: "ifs",
        de: buildSurfaceDE(starFoundry()),
      }).length,
    ).toBeGreaterThan(0);
  });

  it("reads a tiled session's clip shape as well", () => {
    const tiling = resolveTiling({
      group: "a3",
      clip: {
        parts: [
          { primitive: { kind: "sphere", radius: 0.4 }, combine: "union" },
        ],
      },
    })!;

    expect(
      surfaceComputeTargetMeshIds({
        kind: "ifs",
        de: buildSurfaceDE(defaultTransforms()),
        tiling,
      }),
    ).toEqual([]);
  });
});

describe("sphereInversionGpuTablesFor", () => {
  it("packs one table per built construction", () => {
    const authored = resolveSphereInversion({
      arrangement: "oct6",
      seed: { kind: "ball", size: 0.28 },
      depth: 2,
    });
    if (!authored.ok) throw new Error(authored.reasons.join("; "));
    const de = buildSphereInversionDE(authored.construction);

    expect(sphereInversionGpuTablesFor(de)).toBe(
      sphereInversionGpuTablesFor(de),
    );
  });
});

describe("surfaceComputeShadeDeWidth", () => {
  it("is one for the cores with no frontier to narrow", () => {
    expect(surfaceComputeShadeDeWidth(of("escape"))).toBe(1);
    expect(surfaceComputeShadeDeWidth(of("bulb"))).toBe(1);
  });
});
