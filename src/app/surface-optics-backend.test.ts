import { describe, expect, it } from "vitest";
import { buildSurfaceDE } from "../fractal/surface-de";
import { buildSurfaceDE4 } from "../fractal/surface-de-4d";
import type { Transform } from "../fractal/types";
import { identityRotorPair, rotorMatrix } from "./rotor4";
import { createSurfaceTransmissionStarter } from "./surface-transmission-starters";
import { GEAR_SHAPE } from "../fractal/shapes";
import {
  PRESET_SPHERE_INVERSIONS,
  sierpinskiTetrahedron,
} from "../fractal/presets";
import type { SphereInversionAuthored } from "../fractal/sphere-inversion";
import {
  SPHERE_INVERSION_GLASS_MAX_DEPTH,
  glassUsesExactSpheres,
  sphereInversionGlassMaterials,
  surfaceClosedSolidAdmitted,
  surfaceCondensationSolidAdmitted,
  surfaceOpticsOutlook,
  type Surface4OpticsPose,
} from "./surface-optics-backend";

/**
 * The closed-solid routing admission — the codegen refusal list evaluated
 * before any create, over the qualified emitter-only union shape. Every
 * refusal is exercised the way a session can actually reach it.
 *
 * The second subject is the document-level OUTLOOK mirror the panel's
 * optics note reads (`surfaceOpticsOutlook`): the same refusal terms at
 * document level, so the boundary is visible at authoring time. Its tests
 * pin agreement with the DE-level predicate over the same systems, because
 * a disagreement between the two is by definition a bug in the mirror.
 */

const emitterOnly: Transform[] = [
  {
    id: 0,
    position: [0.35, -0.1, 0.05],
    rotation: [0.15, -0.2, 0.1],
    scale: [0.35, 0.35, 0.35],
    weight: 1,
    emitter: {
      parts: [{ primitive: { kind: "sphere", radius: 1 }, combine: "union" }],
    },
  },
  {
    id: 1,
    position: [-0.4, 0.25, -0.05],
    rotation: [-0.1, 0.12, -0.2],
    scale: [0.3, 0.3, 0.3],
    weight: 1,
    emitter: {
      parts: [
        { primitive: { kind: "box", half: [0.7, 0.5, 0.8] }, combine: "union" },
      ],
    },
  },
];

const canonicalPose4: Surface4OpticsPose = {
  rotor: rotorMatrix(identityRotorPair()),
  w0: 0,
  sliceHalfW: 0,
};

describe("surfaceClosedSolidAdmitted", () => {
  it("admits the qualified emitter-only union in 3D", () => {
    const de = buildSurfaceDE(emitterOnly, null, { order: 1, plane: "xy" }, {});
    expect(de.maps.length).toBe(0);
    expect(surfaceClosedSolidAdmitted(de, {})).toBe(true);
  });

  it.each([0, 1])(
    "refuses a union whose shape %s is hidden, in both dimensions and the outlook",
    (index) => {
      const hidden = emitterOnly.map((t, i) =>
        i === index ? { ...t, opacity: 0 } : t,
      );
      const symmetry = { order: 1, plane: "xy" } as const;
      expect(
        surfaceClosedSolidAdmitted(
          buildSurfaceDE(hidden, null, symmetry, {}),
          {},
        ),
      ).toBe(false);
      expect(
        surfaceClosedSolidAdmitted(
          buildSurfaceDE4(hidden, null, symmetry, {}),
          {},
          canonicalPose4,
        ),
      ).toBe(false);
      for (const route of ["ifs", "ifs4"])
        expect(
          surfaceOpticsOutlook(route, {
            transforms: hidden,
            finalTransform: null,
            schedulePresent: false,
            tilingPresent: false,
            balloonOn: false,
          }),
        ).toEqual({ resolves: false });
    },
  );

  it("admits the qualified emitter-only union at the canonical 4D pose", () => {
    const de = buildSurfaceDE4(
      emitterOnly,
      null,
      { order: 1, plane: "xy" },
      {},
    );
    expect(surfaceClosedSolidAdmitted(de, {}, canonicalPose4)).toBe(true);
  });

  it("refuses systems without condensation emitters", () => {
    const maps: Transform[] = [
      {
        id: 0,
        position: [0.3, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
        weight: 1,
      },
    ];
    const de = buildSurfaceDE(maps, null, { order: 1, plane: "xy" }, {});
    expect(surfaceClosedSolidAdmitted(de, {})).toBe(false);
  });

  it("refuses emitter-plus-map systems — the field describes only the root union", () => {
    const mixed: Transform[] = [
      ...emitterOnly,
      {
        id: 2,
        position: [0.2, 0.2, 0.2],
        rotation: [0, 0, 0],
        scale: [0.4, 0.4, 0.4],
        weight: 1,
      },
    ];
    const de = buildSurfaceDE(mixed, null, { order: 1, plane: "xy" }, {});
    expect(de.maps.length).toBeGreaterThan(0);
    expect(de.condensation).toBeDefined();
    expect(surfaceClosedSolidAdmitted(de, {})).toBe(false);
  });

  it("refuses tiling and balloon compositions", () => {
    const de = buildSurfaceDE(emitterOnly, null, { order: 1, plane: "xy" }, {});
    expect(surfaceClosedSolidAdmitted(de, { tiling: true })).toBe(false);
    expect(surfaceClosedSolidAdmitted(de, { balloon: true })).toBe(false);
  });

  it("refuses a final transform — the signed field is the bare root term", () => {
    const lens: Transform = {
      id: 9,
      position: [0, 0, 0],
      rotation: [0.3, 0, 0],
      scale: [1, 1, 1],
    };
    const de = buildSurfaceDE(emitterOnly, lens, { order: 1, plane: "xy" }, {});
    expect(de.final).not.toBeNull();
    expect(surfaceClosedSolidAdmitted(de, {})).toBe(false);
  });

  it("refuses a 4D pose off the canonical composition", () => {
    const de = buildSurfaceDE4(
      emitterOnly,
      null,
      { order: 1, plane: "xy" },
      {},
    );
    // A slab never carries the flat exactly.
    expect(
      surfaceClosedSolidAdmitted(
        de,
        {},
        { ...canonicalPose4, sliceHalfW: 0.1 },
      ),
    ).toBe(false);
    // An off-centre slice erodes every member by |w0|.
    expect(
      surfaceClosedSolidAdmitted(de, {}, { ...canonicalPose4, w0: 0.2 }),
    ).toBe(false);
    // An xw rotor turns the flats out of the slice.
    const tilted = [...canonicalPose4.rotor];
    const a = 0.4;
    const c = Math.cos(a);
    const s = Math.sin(a);
    // Row-major xw plane rotation: x' = c·x - s·w, w' = s·x + c·w.
    const rotated = [...tilted];
    rotated[0] = c;
    rotated[3] = -s;
    rotated[12] = s;
    rotated[15] = c;
    expect(
      surfaceClosedSolidAdmitted(de, {}, { ...canonicalPose4, rotor: rotated }),
    ).toBe(false);
  });

  it("refuses a 4D member whose pose mixes w into the displayed space", () => {
    // A transform rotated in the xw plane lifts the member's flat out of
    // the w = 0 slice — the penalty form erodes it, so the admission
    // refuses before the transport can refuse every path on it.
    const tilted4: Transform[] = [
      {
        ...emitterOnly[0],
        w: { rotation: { xw: 0.5 } },
      },
    ];
    const de = buildSurfaceDE4(tilted4, null, { order: 1, plane: "xy" }, {});
    expect(surfaceClosedSolidAdmitted(de, {}, canonicalPose4)).toBe(false);
  });

  it("admits members whose common flat the slice carries, at any world w", () => {
    // The canonical composition generalized: members posed at one common
    // w translation, the slice ON that hyperplane — the penalty vanishes
    // identically, exactly as at the w = 0 lift.
    const lifted: Transform[] = emitterOnly.map((t) => ({
      ...t,
      w: { position: 0.3 },
    }));
    const de = buildSurfaceDE4(lifted, null, { order: 1, plane: "xy" }, {});
    expect(
      surfaceClosedSolidAdmitted(de, {}, { ...canonicalPose4, w0: 0.3 }),
    ).toBe(true);
    // The same pose with the slice OFF the flats erodes every member.
    expect(
      surfaceClosedSolidAdmitted(de, {}, { ...canonicalPose4, w0: 0 }),
    ).toBe(false);
  });
});

describe("surfaceCondensationSolidAdmitted (the general curved solid)", () => {
  const beads = (shape = emitterOnly[0].emitter!): Transform[] => [
    ...sierpinskiTetrahedron(),
    { ...emitterOnly[0], id: 9, emitter: shape },
  ];
  const band = { condensationDepthBand: { maxDepth: 2 } };
  const noSym = { order: 1, plane: "xy" as const };

  it("admits an IFS of exact-SDF emitters over a finite band, both dimensions", () => {
    expect(
      surfaceCondensationSolidAdmitted(
        buildSurfaceDE(beads(), null, noSym, band),
        {},
      ),
    ).toBe(true);
    expect(
      surfaceCondensationSolidAdmitted(
        buildSurfaceDE4(beads(), null, noSym, band),
        {},
        canonicalPose4,
      ),
    ).toBe(true);
  });

  it("leaves emitter-only C0 to the closed-solid backend: the two are disjoint", () => {
    const de = buildSurfaceDE(emitterOnly, null, noSym, band);
    expect(surfaceClosedSolidAdmitted(de, {})).toBe(true);
    expect(surfaceCondensationSolidAdmitted(de, {})).toBe(false);
  });

  it("refuses an unbounded band, a gear emitter, tiling and balloon", () => {
    expect(
      surfaceCondensationSolidAdmitted(
        buildSurfaceDE(beads(), null, noSym, {}),
        {},
      ),
    ).toBe(false);
    expect(
      surfaceCondensationSolidAdmitted(
        buildSurfaceDE(beads(GEAR_SHAPE), null, noSym, band),
        {},
      ),
    ).toBe(false);
    const de = buildSurfaceDE(beads(), null, noSym, band);
    expect(surfaceCondensationSolidAdmitted(de, { tiling: true })).toBe(false);
    expect(surfaceCondensationSolidAdmitted(de, { balloon: true })).toBe(false);
  });

  it("refuses a 4D pose off the canonical slice", () => {
    const de = buildSurfaceDE4(beads(), null, noSym, band);
    expect(
      surfaceCondensationSolidAdmitted(de, {}, { ...canonicalPose4, w0: 0.2 }),
    ).toBe(false);
    expect(
      surfaceCondensationSolidAdmitted(
        de,
        {},
        { ...canonicalPose4, sliceHalfW: 0.05 },
      ),
    ).toBe(false);
  });
});

describe("surfaceOpticsOutlook — the general curved solid's document mirror", () => {
  const beads = (emitter = emitterOnly[0].emitter!): Transform[] => [
    ...sierpinskiTetrahedron(),
    { ...emitterOnly[0], id: 9, emitter },
  ];
  const view = (
    transforms: Transform[],
    extra: Partial<Parameters<typeof surfaceOpticsOutlook>[1]> = {},
  ) => ({
    transforms,
    finalTransform: null,
    schedulePresent: false,
    tilingPresent: false,
    balloonOn: false,
    condensationDepthBand: { maxDepth: 2 },
    symmetry: { order: 1, plane: "xy" as const },
    ...extra,
  });

  it("resolves maps beside exact-SDF emitters over a finite band", () => {
    expect(surfaceOpticsOutlook("ifs", view(beads()))).toEqual({
      resolves: "closed-solid",
      sliceCoupled: false,
    });
  });

  it("keeps classic for an unbounded band, a gear, a map variation and past the edge ceiling", () => {
    expect(
      surfaceOpticsOutlook(
        "ifs",
        view(beads(), { condensationDepthBand: undefined }),
      ),
    ).toEqual({ resolves: false });
    expect(surfaceOpticsOutlook("ifs", view(beads(GEAR_SHAPE)))).toEqual({
      resolves: false,
    });
    const swirled = beads();
    swirled[0] = { ...swirled[0], variations: [{ type: "swirl", weight: 1 }] };
    expect(surfaceOpticsOutlook("ifs", view(swirled))).toEqual({
      resolves: false,
    });
    expect(
      surfaceOpticsOutlook(
        "ifs",
        view(beads(), { symmetry: { order: 17, plane: "xy" } }),
      ),
    ).toEqual({ resolves: false });
  });

  it("keeps classic in 4D for a map that turns into w", () => {
    const turned = beads();
    turned[1] = { ...turned[1], w: { rotation: { xw: 0.3 } } };
    expect(surfaceOpticsOutlook("ifs4", view(turned))).toEqual({
      resolves: false,
    });
    const scaled = beads().map((t) => ({ ...t, w: { scale: 0.5 } }));
    expect(surfaceOpticsOutlook("ifs4", view(scaled))).toEqual({
      resolves: "closed-solid",
      sliceCoupled: true,
    });
  });
});

describe("surfaceClosedSolidAdmitted — the identity final", () => {
  it("admits an enabled-but-identity final transform (the lens nobody moved)", () => {
    const identityLens: Transform = {
      id: 9,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    };
    const de = buildSurfaceDE(
      emitterOnly,
      identityLens,
      { order: 1, plane: "xy" },
      {},
    );
    expect(de.final).not.toBeNull();
    expect(surfaceClosedSolidAdmitted(de, {})).toBe(true);
  });
});

describe("surfaceOpticsOutlook — the panel note's document mirror", () => {
  const view3D = {
    transforms: emitterOnly,
    finalTransform: null,
    schedulePresent: false,
    tilingPresent: false,
    balloonOn: false,
  };

  it("reads the finiteSolid route as resolving finite cells", () => {
    expect(surfaceOpticsOutlook("finiteSolid", view3D)).toEqual({
      resolves: "finite-cells",
    });
    expect(surfaceOpticsOutlook("finiteSolid4", view3D)).toEqual({
      resolves: "finite-cells",
    });
  });

  it("reads the emitter-only 3D route as resolving closed-solid, uncoupled", () => {
    expect(surfaceOpticsOutlook("ifs", view3D)).toEqual({
      resolves: "closed-solid",
      sliceCoupled: false,
    });
  });

  it("reads the emitter-only 4D route as closed-solid with the slice coupling", () => {
    expect(surfaceOpticsOutlook("ifs4", view3D)).toEqual({
      resolves: "closed-solid",
      sliceCoupled: true,
    });
  });

  it("keeps classic on forward and replaced-subject routes", () => {
    for (const kind of [
      "escape",
      "bulb",
      "escape4",
      "sphereInversion",
      "sphereInversion4",
      null,
    ]) {
      expect(surfaceOpticsOutlook(kind, view3D)).toEqual({ resolves: false });
    }
  });

  it("keeps classic on every composition the DE-level predicate refuses", () => {
    const mixedMap: Transform = {
      id: 2,
      position: [0.2, 0.2, 0.2],
      rotation: [0, 0, 0],
      scale: [0.4, 0.4, 0.4],
      weight: 1,
    };
    expect(
      surfaceOpticsOutlook("ifs", {
        ...view3D,
        transforms: [...emitterOnly, mixedMap],
      }),
    ).toEqual({ resolves: false });
    expect(
      surfaceOpticsOutlook("ifs", { ...view3D, schedulePresent: true }),
    ).toEqual({ resolves: false });
    expect(
      surfaceOpticsOutlook("ifs", { ...view3D, tilingPresent: true }),
    ).toEqual({ resolves: false });
    expect(surfaceOpticsOutlook("ifs", { ...view3D, balloonOn: true })).toEqual(
      { resolves: false },
    );
  });

  it("refuses a final the descent warps the query by, admits the identity lens", () => {
    const lens: Transform = {
      id: 9,
      position: [0, 0, 0],
      rotation: [0.3, 0, 0],
      scale: [1, 1, 1],
    };
    expect(
      surfaceOpticsOutlook("ifs", { ...view3D, finalTransform: lens }),
    ).toEqual({ resolves: false });
    const identityLens: Transform = { ...lens, rotation: [0, 0, 0] };
    expect(
      surfaceOpticsOutlook("ifs", { ...view3D, finalTransform: identityLens }),
    ).toEqual({ resolves: "closed-solid", sliceCoupled: false });
    // A variation on the final is a real warp even at an identity affine.
    const swirled: Transform = {
      ...identityLens,
      variations: [{ type: "swirl", weight: 0.9 }],
    };
    expect(
      surfaceOpticsOutlook("ifs", { ...view3D, finalTransform: swirled }),
    ).toEqual({ resolves: false });
  });

  it("agrees with the DE-level predicate over the shipped starters' documents", () => {
    for (const id of ["glass-garden", "glass-corner-cells"] as const) {
      const snap = createSurfaceTransmissionStarter(id);
      const de = buildSurfaceDE(
        snap.transforms,
        snap.finalTransform ?? null,
        { order: 1, plane: "xy" },
        {},
      );
      const outlook = surfaceOpticsOutlook("ifs", {
        transforms: snap.transforms,
        finalTransform: snap.finalTransform ?? null,
        schedulePresent: false,
        tilingPresent: false,
        balloonOn: false,
      });
      expect(outlook).toEqual({
        resolves: "closed-solid",
        sliceCoupled: false,
      });
      expect(surfaceClosedSolidAdmitted(de, {})).toBe(true);
    }
  });
});

describe("exact Glass for sphere inversion", () => {
  it("uses the formula skin for the two cut-shell Vaults and exact transport for the other presets", () => {
    const formula = Object.entries(PRESET_SPHERE_INVERSIONS)
      .filter(([, factory]) => !glassUsesExactSpheres(factory()))
      .map(([name]) => name);
    expect(formula).toEqual(["inversionVault", "inversionVault4"]);
  });

  it("admits reviewed depths for ball and shell seeds in both dimensions", () => {
    for (const arrangement of [
      "oct6",
      "cross8",
      "tess16",
      "cell24",
      "cell600",
    ]) {
      expect(
        glassUsesExactSpheres({
          arrangement,
          seed: { kind: "shell" },
          depth: SPHERE_INVERSION_GLASS_MAX_DEPTH,
        }),
      ).toBe(true);
      expect(
        glassUsesExactSpheres({
          arrangement,
          depth: SPHERE_INVERSION_GLASS_MAX_DEPTH + 1,
        }),
      ).toBe(false);
    }
  });

  it("preserves authored optical media and supplies dielectric defaults without editing the document", () => {
    const authored: SphereInversionAuthored = {
      arrangement: "oct6",
      materials: [{ finish: { metalness: 1 } }],
    };
    const glass = sphereInversionGlassMaterials(authored);
    expect(glass.materials).toEqual([
      { finish: { metalness: 1 }, optics: { model: "dielectric" } },
    ]);
    expect(authored.materials).toEqual([{ finish: { metalness: 1 } }]);
    expect(sphereInversionGlassMaterials(glass)).toBe(glass);
  });
});
