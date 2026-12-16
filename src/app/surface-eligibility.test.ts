import {
  defaultTransforms,
  PRESET_FINALS,
  PRESET_FINITE_SOLIDS,
  PRESET_NAMES,
  PRESET_RENDER_HINTS,
  PRESET_SCHEDULES,
  PRESET_SPHAIRAHEDRONS,
  PRESET_SPHERE_INVERSIONS,
  PRESET_SYMMETRIES,
  PRESET_TILINGS,
  PRESET_TRAPS,
  presetTransforms,
  pentatope,
  sierpinskiTetrahedron,
} from "../fractal/presets";
import type { Preset } from "../fractal/presets";
import { hyperMengerSpongeTransforms } from "../fractal/finite-solid";
import { mandelboxKifs, mengerSponge } from "../fractal/presets";
import { buildSurfaceDE } from "../fractal/surface-de";
import { DEFAULT_SURFACE_LIGHTING } from "../fractal/surface-lighting";
import { initialState } from "./state";
import { PEACE_SIGN_SHAPE, shapeSdfSource } from "../fractal/shapes";
import type { ShapeSpec } from "../fractal/shapes";
import type { TilingSpec } from "../fractal/tiling";
import type { SymmetryParams, Transform } from "../fractal/types";
import {
  SPHERE_INVERSION_ARRANGEMENTS,
  SPHERE_INVERSION_SEED_KINDS,
  resolveSphereInversion,
} from "../fractal/sphere-inversion";
import {
  SPHERE_INVERSION_GLSL_MAX_GENERATORS,
  SPHERE_INVERSION_GLSL_MAX_SEED_MEMBERS,
} from "../fractal/surface-sphere-inversion-gpu";
import {
  SPHERE_INVERSION_DORMANT_FINISHES,
  SPHERE_INVERSION_DORMANT_KALEIDOSCOPE,
  SPHERE_INVERSION_DORMANT_LENS,
  SPHERE_INVERSION_SLAB_REFUSAL,
  SURFACE_OPACITY_UNREAD,
  SURFACE_SHAPE_SOURCE_BUDGET_BYTES,
  deriveSurfaceDocumentEligibility,
  deriveSurfaceEligibility,
  sphairahedronSessionRefusal,
  sphairahedronRenderModeRefusal,
  sphereInversionDormantDisclosures,
  sphereInversionComputeOnlySubject,
  sphereInversionRenderModeRefusal,
  sphereInversionSessionRefusal,
  subjectRenderModeRefusal,
  surfaceComputePreferred,
  surfaceEligibilityHasRoute,
} from "./surface-eligibility";
import type { SurfaceEligibilityDocument } from "./surface-eligibility";
import { SURFACE_MAX_MAPS } from "./surface-material";
import { SURFACE4_MAX_MAPS } from "./surface-material-4d";
import { SURFACE_COMPUTE_MAX_MAPS } from "../fractal/surface-de-gpu";

const NO_SYMMETRY: SymmetryParams = { order: 1, plane: "xy" };

describe("emitter-only Surface routing", () => {
  for (const dimension of [3, 4] as const) {
    const emitter: Transform = {
      id: 1,
      position: [0.1, -0.2, 0.3],
      rotation: [0.2, 0.3, -0.1],
      scale: [1.2, 1.2, 1.2],
      emitter: {
        parts: [
          { primitive: { kind: "sphere", radius: 0.3 }, combine: "union" },
        ],
      },
      ...(dimension === 4
        ? {
            w: {
              position: 0.15,
              rotation: { xw: 0.3 },
              scale: 1.2,
            },
          }
        : {}),
    };

    it(`admits ${dimension}D finite emitters on either backend when level zero is included`, () => {
      for (const computeAvailable of [true, false]) {
        for (const band of [undefined, { maxDepth: 0 }, { maxDepth: 3 }]) {
          const result = deriveSurfaceEligibility(
            [emitter],
            null,
            NO_SYMMETRY,
            { computeAvailable },
            null,
            null,
            null,
            band,
          );
          expect(result).toMatchObject({
            status: "eligible",
            kind: dimension === 4 ? "ifs4" : "ifs",
          });
        }
      }
    });

    it(`refuses a ${dimension}D empty band and offers a root-only recovery through document eligibility`, () => {
      const document: SurfaceEligibilityDocument = {
        transforms: [emitter, { ...emitter, emitter: undefined, weight: 0 }],
        symmetry: NO_SYMMETRY,
        condensationDepthBand: { minDepth: 1, maxDepth: 3 },
      };
      const result = expectNeutralParity(document);
      expect(result).toMatchObject({
        status: "ineligible",
        kind: null,
        recovery: "includeCondensationRoot",
      });
      expect(result.note).toMatch(/root.*depth 0/);
      expect(
        deriveSurfaceDocumentEligibility({
          ...document,
          condensationDepthBand: { maxDepth: 0 },
        }).status,
      ).toBe("eligible");
    });

    it(`does not offer ${dimension}D root recovery when another refusal would remain`, () => {
      const result = deriveSurfaceDocumentEligibility({
        transforms: [{ ...emitter, scale: [0, 1, 1] }],
        symmetry: NO_SYMMETRY,
        condensationDepthBand: { minDepth: 1 },
      });
      expect(result.status).toBe("ineligible");
      expect(result.recovery).toBeUndefined();
      expect(result.note).toMatch(/nearly flat/);
    });

    it(`counts ${dimension}D symmetry-expanded emitters and scheduled maps against the same record limit`, () => {
      const transforms = [emitter, { ...emitter, id: 2 }];
      const schedule = {
        depth: 2,
        transforms: [
          {
            id: 3,
            position: [-0.6, 0, 0] as [number, number, number],
            rotation: [0, 0, 0] as [number, number, number],
            scale: [0.5, 0.5, 0.5] as [number, number, number],
          },
          {
            id: 4,
            position: [0.6, 0, 0] as [number, number, number],
            rotation: [0, 0, 0] as [number, number, number],
            scale: [0.5, 0.5, 0.5] as [number, number, number],
          },
        ],
      };
      const atCap = deriveSurfaceEligibility(
        transforms,
        null,
        { order: 11, plane: "xy" },
        { computeAvailable: true },
        schedule,
      );
      expect(atCap.status, atCap.note ?? "").toBe("eligible");
      // The cap split by engine, BOTH dimensions now (the 24/48 lift): 26
      // records ride the compute route with compute, and the over-cap crowd
      // is the compute cap's +1 (order 24 → 2 + 2·24 = 50 records), refused
      // outright with the compute tracer named. Without compute the 26 fall
      // to the compute-only refusal naming the WebGL count.
      const overOrder = 24;
      const overCount = 2 + 2 * overOrder;
      const overCap = deriveSurfaceEligibility(
        transforms,
        null,
        { order: overOrder, plane: "xy" },
        { computeAvailable: true },
        schedule,
      );
      expect(overCap.status).toBe("ineligible");
      expect(overCap.note).toMatch(
        new RegExp(
          `${overCount} map\\/emitter\\/schedule records \\(the ${dimension === 4 ? "4D compute " : "compute "}tracer carries at most ${SURFACE_COMPUTE_MAX_MAPS}\\)`,
        ),
      );
      expect(
        deriveSurfaceEligibility(
          transforms,
          null,
          { order: 12, plane: "xy" },
          { computeAvailable: true },
          schedule,
        ).status,
      ).toBe("eligible");
      const overNoCompute = deriveSurfaceEligibility(
        transforms,
        null,
        { order: 12, plane: "xy" },
        { computeAvailable: false },
        schedule,
      );
      expect(overNoCompute.status).toBe("ineligible");
      expect(overNoCompute.note).toMatch(/render on WebGPU compute only/);
    });

    it(`does not mistake a ${dimension}D B schedule for recursive geometry in an empty band`, () => {
      const result = deriveSurfaceDocumentEligibility({
        transforms: [{ ...emitter, chaos: [0] }],
        symmetry: NO_SYMMETRY,
        schedule: {
          depth: 2,
          transforms: [
            {
              ...emitter,
              emitter: undefined,
              w: undefined,
              scale: [0.5, 0.5, 0.5],
            },
          ],
        },
        condensationDepthBand: { minDepth: 1, maxDepth: 2 },
      });
      expect(result).toMatchObject({
        status: "ineligible",
        kind: null,
        recovery: "includeCondensationRoot",
      });
    });
  }
});

describe("swirl final Surface routing", () => {
  for (const [dimension, transforms, kind] of [
    [3, sierpinskiTetrahedron(), "ifs"],
    [4, pentatope(), "ifs4"],
  ] as const) {
    it(`admits a supported ${dimension}D swirl final on the WebGL fallback`, () => {
      const finalTransform: Transform = {
        id: 99,
        position: [0.01, -0.02, 0.01],
        rotation: [0.1, -0.2, 0.15],
        scale: [0.2, 0.2, 0.2],
        variations: [{ type: "swirl", weight: -5 }],
      };
      const route = deriveSurfaceEligibility(
        transforms,
        finalTransform,
        NO_SYMMETRY,
        { computeAvailable: false },
      );
      expect(route.status, route.note ?? "").not.toBe("ineligible");
      expect(route.kind).toBe(kind);
    });

    it(`refuses excessive ${dimension}D final swirl strength with an actionable reason`, () => {
      const finalTransform: Transform = {
        id: 99,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [2, 2, 2],
        variations: [{ type: "swirl", weight: 0.1 }],
      };
      const route = deriveSurfaceEligibility(
        transforms,
        finalTransform,
        NO_SYMMETRY,
        { computeAvailable: true },
      );
      expect(route.status).toBe("ineligible");
      expect(route.kind).toBeNull();
      expect(route.note).toMatch(/swirl/i);
      expect(route.note).toMatch(/scale|translation/i);
    });
  }
});

const NEAR_BUDGET_SHAPE: ShapeSpec = {
  parts: Array.from({ length: 8 }, (_, index) => ({
    primitive: {
      kind: "gear" as const,
      teeth: 13,
      radius: 0.91234567890123,
      tooth: [0.11234567890123, 0.01234567890123] as [number, number],
      hole: 0.21234567890123,
      halfHeight: 0.31234567890123,
    },
    combine: "union" as const,
    pose: {
      offset: [
        index + 0.12345678901235,
        index + 0.23456789012346,
        index + 0.34567890123457,
      ] as [number, number, number],
      rotate: [
        index + 0.45678901234568,
        index + 0.56789012345679,
        index + 0.67890123456789,
      ] as [number, number, number],
      scale: index + 1.12345678901235,
    },
  })),
};

function presetDocument(preset: Preset): SurfaceEligibilityDocument {
  return {
    transforms: presetTransforms(preset),
    finalTransform: PRESET_FINALS[preset]?.() ?? null,
    symmetry: PRESET_SYMMETRIES[preset] ?? NO_SYMMETRY,
    schedule: PRESET_SCHEDULES[preset]?.() ?? null,
    shapeTrap: PRESET_TRAPS[preset]?.() ?? null,
    tiling: PRESET_TILINGS[preset] ?? null,
    sphereInversion: PRESET_SPHERE_INVERSIONS[preset]?.() ?? null,
    finiteSolid: PRESET_FINITE_SOLIDS[preset] ?? null,
    sphairahedron: PRESET_SPHAIRAHEDRONS[preset]?.() ?? null,
  };
}

/** Derive a preset exactly as main.ts would present it: factory transforms,
 * its side-table final lens and kaleidoscope when it carries them. */
function derivePreset(
  preset: Preset,
  opts: { computeAvailable: boolean } = { computeAvailable: true },
) {
  const document = presetDocument(preset);
  return deriveSurfaceEligibility(
    document.transforms,
    document.finalTransform ?? null,
    document.symmetry,
    opts,
    document.schedule ?? null,
    document.shapeTrap ?? null,
    document.tiling ?? null,
    document.condensationDepthBand,
    document.sphereInversion ?? null,
    document.finiteSolid ?? null,
    // The subject-block tail, exactly the neutral derivation's own: the
    // chain twist is deliberately unread (its escape-lift clause), the
    // Menger carve and sphairahedron blocks ARE the document-level
    // routing.
    null,
    document.mengerTwist ?? null,
    document.sphairahedron ?? null,
  );
}

function expectNeutralParity(
  document: SurfaceEligibilityDocument,
): ReturnType<typeof deriveSurfaceEligibility> {
  const neutral = deriveSurfaceDocumentEligibility(document);
  const legacyComplete = deriveSurfaceEligibility(
    document.transforms,
    document.finalTransform ?? null,
    document.symmetry,
    { computeAvailable: true },
    document.schedule ?? null,
    document.shapeTrap ?? null,
    document.tiling ?? null,
    document.condensationDepthBand,
    document.sphereInversion ?? null,
    document.finiteSolid ?? null,
    null,
    document.mengerTwist ?? null,
    document.sphairahedron ?? null,
  );
  expect(neutral).toEqual(legacyComplete);
  return neutral;
}

describe("deriveSurfaceEligibility over the shipped presets", () => {
  it("admits every surface-hinted preset (none refuses its own showcase)", () => {
    const surfacePresets = PRESET_NAMES.filter(
      (p) => PRESET_RENDER_HINTS[p] === "surface",
    );
    expect(surfacePresets.length).toBeGreaterThan(0);
    for (const preset of surfacePresets) {
      const { status, note } = derivePreset(preset);
      expect(
        status,
        `${preset} should pass its own gate (note: ${note ?? "none"})`,
      ).not.toBe("ineligible");
    }
  });

  it("routes the flat IFS fold showcase to the ifs kind", () => {
    expect(derivePreset("mandelboxKifs").kind).toBe("ifs");
  });

  it("routes the canonical Mandelbox to the escape kind, naming the object", () => {
    const result = derivePreset("mandelboxClassic");
    expect(result.status).toBe("degraded");
    expect(result.kind).toBe("escape");
    expect(result.note).toContain("canonical Mandelbox");
  });

  it("names a hybrid chain as folds AND power maps, never 'these N folds'", () => {
    const result = derivePreset("hybridChainQuaternion");
    expect(result.status).toBe("degraded");
    expect(result.kind).toBe("escape");
    expect(result.note).toContain("hybrid formula chain");
  });

  it("routes the Mandelbulb trio to the bulb kind", () => {
    const result = derivePreset("mandelbulbClassic");
    expect(result.status).toBe("degraded");
    expect(result.kind).toBe("bulb");
    expect(result.note).toContain("Mandelbulb");
  });

  it("routes a 4D IFS preset to the ifs4 kind", () => {
    expect(derivePreset("pentatope").kind).toBe("ifs4");
  });

  // The twisted sponge's 4D twin hints Surface like its 3D sibling since
  // the 24/48 cap lift: the compute tracer's record cap
  // (SURFACE_COMPUTE_MAX_MAPS) carries the hyper-Menger's 48 maps, while
  // the WebGL fallback's 24-slot block does not — so the twin's route is
  // compute-only, the same disclosure class every fold-shaped 4D system
  // rides (its spherefold lens makes it fold-shaped). The no-compute
  // refusal is pinned in the cap-split test below.
  it("admits the twisted sponge's lens and its 48-map 4D twin on the compute route", () => {
    const sponge = derivePreset("twistedSponge");
    expect(sponge.status).toBe("eligible");
    expect(sponge.kind).toBe("ifs");
    const twin = derivePreset("twistedSponge4");
    expect(twin.status).toBe("eligible");
    expect(twin.kind).toBe("ifs4");
  });

  // The burst sibling shares the map lists, so its halves inherit the same
  // routing: the 3D pair is eligible in Surface, the 4D pair rides the
  // compute route at the same 48-record cap.
  it("admits the burst sibling and its 48-map 4D twin on the same compute route", () => {
    const burst = derivePreset("twistedSpongeBurst");
    expect(burst.status).toBe("eligible");
    expect(burst.kind).toBe("ifs");
    const twin = derivePreset("twistedSponge4Burst");
    expect(twin.status).toBe("eligible");
    expect(twin.kind).toBe("ifs4");
  });

  it("routes the 4D escape presets to the escape4 kind", () => {
    for (const preset of [
      "mandelboxBrick",
      "mandelboxColumn",
      "hybridChainShells",
    ] as const) {
      const result = derivePreset(preset);
      expect(result.status, preset).toBe("degraded");
      expect(result.kind, preset).toBe("escape4");
    }
  });

  it("refuses a 4D escape chain without compute, and says why", () => {
    const result = derivePreset("mandelboxBrick", { computeAvailable: false });
    expect(result.status).toBe("ineligible");
    expect(result.kind).toBe(null);
    expect(result.note).toContain("WebGPU compute");
  });

  it("routes the sphere-inversion showcases to the family's kinds by their block's dimension, not the placeholder transforms'", () => {
    for (const [preset, kind] of [
      ["inversionPearls", "sphereInversion"],
      ["inversionCubePearls", "sphereInversion"],
      ["inversionVault", "sphereInversion"],
      ["inversionLace", "sphereInversion"],
      ["inversionTetraFrame", "sphereInversion"],
      ["inversionDodecaWindows", "sphereInversion"],
      ["inversionRhombiLace", "sphereInversion"],
      ["inversionIcosidodecaStar", "sphereInversion"],
      ["inversionVault4", "sphereInversion4"],
      ["inversionMedallions4", "sphereInversion4"],
    ] as const) {
      const result = derivePreset(preset);
      expect(result.status, `${preset}: ${result.note}`).not.toBe("ineligible");
      expect(result.kind, preset).toBe(kind);
    }
  });

  it("routes the sphairahedron showcases to the family's kinds by their block's dimension, not the placeholder transforms'", () => {
    for (const [preset, kind] of [
      ["sphairaQuasisphere", "sphairahedron"],
      ["sphairaCraters4", "sphairahedron"],
      ["sphairaCraters9", "sphairahedron"],
      ["sphairaOrb", "sphairahedron"],
      ["sphairaTerrain", "sphairahedron"],
      ["sphairaOrb4", "sphairahedron4"],
    ] as const) {
      const result = derivePreset(preset);
      expect(result.status, `${preset}: ${result.note}`).not.toBe("ineligible");
      expect(result.kind, preset).toBe(kind);
    }
    // The 4D twin is compute-only (no 4D fragment arm — the escape4
    // verdict, three families running).
    const withoutCompute = derivePreset("sphairaOrb4", {
      computeAvailable: false,
    });
    expect(withoutCompute.status).toBe("ineligible");
    expect(withoutCompute.kind).toBe(null);
    expect(withoutCompute.note).toContain("WebGPU compute");
  });

  it("keeps a plain 4D IFS eligible without compute (the fragment fallback exists)", () => {
    expect(
      derivePreset("pentatope", { computeAvailable: false }).status,
    ).not.toBe("ineligible");
  });

  it("routes the glass showcases to their finite kinds, both dimensions", () => {
    const flat = derivePreset("glassMenger");
    expect(flat.status).toBe("degraded");
    expect(flat.kind).toBe("finiteSolid");
    const deep = derivePreset("glassMenger4");
    expect(deep.status).toBe("degraded");
    expect(deep.kind).toBe("finiteSolid4");
  });
});

describe("capability-neutral Surface document eligibility", () => {
  it("matches the complete-capability legacy derivation over every shipped preset", () => {
    for (const preset of PRESET_NAMES) {
      expect(
        deriveSurfaceDocumentEligibility(presetDocument(preset)),
        preset,
      ).toEqual(derivePreset(preset, { computeAvailable: true }));
    }
  });

  it("admits compute-only 4D escape and fold routes while preserving legacy machine refusals", () => {
    const escapeDocument = presetDocument("mandelboxBrick");
    expect(deriveSurfaceDocumentEligibility(escapeDocument)).toMatchObject({
      status: "degraded",
      kind: "escape4",
    });
    expect(derivePreset("mandelboxBrick", { computeAvailable: false })).toEqual(
      {
        status: "ineligible",
        note: "4D escape-time chains render on WebGPU compute, which is unavailable here",
        kind: null,
      },
    );

    const foldDocument: SurfaceEligibilityDocument = {
      ...presetDocument("mandelboxKifs"),
      transforms: presetTransforms("mandelboxKifs").map((transform, index) =>
        index === 0
          ? { ...transform, w: { rotation: { xw: 0.25 } } }
          : transform,
      ),
    };
    expect(deriveSurfaceDocumentEligibility(foldDocument)).toMatchObject({
      kind: "ifs4",
    });
    expect(
      deriveSurfaceEligibility(
        foldDocument.transforms,
        foldDocument.finalTransform ?? null,
        foldDocument.symmetry,
        { computeAvailable: false },
        foldDocument.schedule ?? null,
        foldDocument.shapeTrap ?? null,
      ),
    ).toEqual({
      status: "ineligible",
      note: "4D folds render on WebGPU compute, which is unavailable here",
      kind: null,
    });
  });

  it("leaves a fragment-capable 4D IFS unchanged when compute is unavailable", () => {
    const document = presetDocument("pentatope");
    const neutral = deriveSurfaceDocumentEligibility(document);
    const machineWithoutCompute = derivePreset("pentatope", {
      computeAvailable: false,
    });

    expect(neutral).toEqual(machineWithoutCompute);
    expect(neutral).toMatchObject({ status: "eligible", kind: "ifs4" });
  });

  it("routes a final-lens-only 4D document through the shared 4D analysis", () => {
    const document: SurfaceEligibilityDocument = {
      transforms: sierpinskiTetrahedron(),
      finalTransform: {
        id: 99,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        w: { position: 0.4, rotation: { xw: 0.2 } },
      },
      symmetry: NO_SYMMETRY,
    };

    expect(expectNeutralParity(document)).toMatchObject({
      status: "eligible",
      kind: "ifs4",
    });
  });

  it("preserves schedules, chaos rows and both dimensional record caps", () => {
    const pairB: Transform[] = [
      {
        id: 100,
        position: [-0.5, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
      },
      {
        id: 101,
        position: [0.5, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
      },
    ];
    const scheduled: SurfaceEligibilityDocument = {
      transforms: sierpinskiTetrahedron(),
      symmetry: NO_SYMMETRY,
      schedule: { transforms: pairB, depth: 2 },
    };
    expect(expectNeutralParity(scheduled)).toMatchObject({
      status: "eligible",
      kind: "ifs",
    });

    const chiEscape: SurfaceEligibilityDocument = {
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "mandelbox", weight: 2 }],
          chaos: [0.5],
        },
      ],
      symmetry: NO_SYMMETRY,
    };
    expect(expectNeutralParity(chiEscape)).toMatchObject({
      status: "ineligible",
      kind: null,
    });

    // The 3D cap is split by engine exactly like the 4D one (the 24/48
    // lift, the user's scheduled-Menger document the demand): the GLSL
    // tracer's 24 slots refuse only WITHOUT compute — with it the compute
    // route carries up to SURFACE_COMPUTE_MAX_MAPS records — so the parity
    // derivation's over-cap crowd is the compute cap's +1 in both
    // dimensions. The 25..48 split's own leaves are pinned in the cap-split
    // test below.
    const base3 = sierpinskiTetrahedron();
    const overCap3: SurfaceEligibilityDocument = {
      transforms: Array.from(
        { length: SURFACE_COMPUTE_MAX_MAPS + 1 },
        (_, index) => ({
          ...base3[index % base3.length],
          id: index,
        }),
      ),
      symmetry: NO_SYMMETRY,
    };
    expect(expectNeutralParity(overCap3)).toMatchObject({
      status: "ineligible",
      kind: null,
    });
    const base4 = presetTransforms("pentatope");
    const overCap4: SurfaceEligibilityDocument = {
      transforms: Array.from(
        { length: SURFACE_COMPUTE_MAX_MAPS + 1 },
        (_, index) => ({
          ...base4[index % base4.length],
          id: index,
        }),
      ),
      symmetry: NO_SYMMETRY,
    };
    expect(expectNeutralParity(overCap4)).toMatchObject({
      status: "ineligible",
      kind: null,
    });
  });

  it("preserves emitter, authored-source-budget and shape-trap decisions", () => {
    expect(expectNeutralParity(presetDocument("gearworks"))).toMatchObject({
      status: "eligible",
      kind: "ifs",
    });

    const emitters = sierpinskiTetrahedron().map((transform, index) =>
      index < 2 ? { ...transform, emitter: NEAR_BUDGET_SHAPE } : transform,
    );
    const sourceRefusal = expectNeutralParity({
      transforms: emitters,
      symmetry: NO_SYMMETRY,
    });
    expect(sourceRefusal).toMatchObject({ status: "ineligible", kind: null });
    expect(sourceRefusal.note).toContain("Authored custom-shape source needs");

    const geometryTrap = PRESET_TRAPS.foldChainGear!();
    expect(
      expectNeutralParity({
        transforms: presetTransforms("foldChainGear"),
        symmetry: NO_SYMMETRY,
        shapeTrap: geometryTrap,
      }),
    ).toMatchObject({ status: "degraded", kind: "escape" });

    const trapRefusal = expectNeutralParity({
      transforms: presetTransforms("default"),
      symmetry: NO_SYMMETRY,
      shapeTrap: geometryTrap,
    });
    expect(trapRefusal).toMatchObject({
      status: "ineligible",
      kind: null,
      recovery: "disableShapeTrapGeometry",
    });
  });

  it("treats eligible and degraded as routes and only ineligible as refusal", () => {
    const eligible = deriveSurfaceDocumentEligibility(
      presetDocument("default"),
    );
    const degraded = deriveSurfaceDocumentEligibility(
      presetDocument("mandelboxClassic"),
    );
    const ineligible = deriveSurfaceDocumentEligibility({
      transforms: [
        {
          id: 1,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "qsquare", weight: 1 }],
        },
      ],
      symmetry: NO_SYMMETRY,
    });

    expect(eligible.status).toBe("eligible");
    expect(degraded.status).toBe("degraded");
    expect(ineligible.status).toBe("ineligible");
    expect(surfaceEligibilityHasRoute(eligible)).toBe(true);
    expect(surfaceEligibilityHasRoute(degraded)).toBe(true);
    expect(surfaceEligibilityHasRoute(ineligible)).toBe(false);
  });
});

describe("deriveSurfaceEligibility caps and refusal notes", () => {
  // The 3D cap is split by engine (the 3D half of the 24/48 lift): the
  // WebGL tracer's fixed uniform arrays carry SURFACE_MAX_MAPS records and
  // the compute route carries SURFACE_COMPUTE_MAX_MAPS, so 25..48 records
  // are the compute-only class — admitted with compute (the routing seam
  // sends them there; plain affine 3D otherwise prefers the WebGL arm),
  // refused without it with the note naming the boundary — and past 48
  // nothing renders. Zero-weight maps still do not count, and exactly at
  // 24 the WebGL fallback exists so a compute-less machine keeps the route.
  it("splits the 3D record cap by engine, with the compute-only boundary disclosed", () => {
    const base = sierpinskiTetrahedron();
    const crowd = (n: number): Transform[] =>
      Array.from({ length: n }, (_, i) => ({
        ...base[i % base.length],
        id: i + 1,
      }));
    // One extra ZERO-weight map must not count against the cap...
    const overCap = deriveSurfaceEligibility(
      [...crowd(SURFACE_COMPUTE_MAX_MAPS), { ...base[0], id: 99, weight: 0 }],
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
    );
    expect(overCap.status).toBe("eligible");
    // ...and 49 ACTIVE maps refuse outright, naming the compute cap.
    const overCompute = deriveSurfaceEligibility(
      crowd(SURFACE_COMPUTE_MAX_MAPS + 1),
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
    );
    expect(overCompute.status).toBe("ineligible");
    expect(overCompute.kind).toBe(null);
    expect(overCompute.note).toBe(
      `${SURFACE_COMPUTE_MAX_MAPS + 1} maps (the compute tracer carries at most ${SURFACE_COMPUTE_MAX_MAPS})`,
    );
    // 25 maps, compute available: the compute route admits.
    expect(
      deriveSurfaceEligibility(crowd(SURFACE_MAX_MAPS + 1), null, NO_SYMMETRY, {
        computeAvailable: true,
      }),
    ).toMatchObject({ status: "eligible", kind: "ifs" });
    // 25 maps, no compute: refused, naming the boundary.
    const withoutCompute = deriveSurfaceEligibility(
      crowd(SURFACE_MAX_MAPS + 1),
      null,
      NO_SYMMETRY,
      { computeAvailable: false },
    );
    expect(withoutCompute.status).toBe("ineligible");
    expect(withoutCompute.kind).toBe(null);
    expect(withoutCompute.note).toBe(
      `${SURFACE_MAX_MAPS + 1} maps render on WebGPU compute only (the WebGL tracer carries at most ${SURFACE_MAX_MAPS}), which is unavailable here`,
    );
    // Exactly at the WebGL tracer's cap the fragment arm exists, so a
    // compute-less machine keeps the route.
    expect(
      deriveSurfaceEligibility(crowd(SURFACE_MAX_MAPS), null, NO_SYMMETRY, {
        computeAvailable: false,
      }),
    ).toMatchObject({ status: "eligible", kind: "ifs" });
    // The 3D escape-links gate prices the same split: the WebGL escape
    // arm carries 24 uEscM slots per link and the compute arm's storage
    // list carries 48 — so a chain past 24 is compute-only (admitted with
    // compute, refused without it), past 48 refused outright.
    const chainLink = presetTransforms("mandelboxClassic")[0];
    const chain = (n: number): Transform[] =>
      Array.from({ length: n }, (_, i) => ({ ...chainLink, id: i + 1 }));
    expect(
      deriveSurfaceEligibility(chain(SURFACE_MAX_MAPS + 1), null, NO_SYMMETRY, {
        computeAvailable: true,
      }),
    ).toMatchObject({ status: "degraded", kind: "escape" });
    const chainNoCompute = deriveSurfaceEligibility(
      chain(SURFACE_MAX_MAPS + 1),
      null,
      NO_SYMMETRY,
      { computeAvailable: false },
    );
    expect(chainNoCompute.status).toBe("ineligible");
    expect(chainNoCompute.note).toBe(
      `${SURFACE_MAX_MAPS + 1} chain links render on WebGPU compute only (the WebGL tracer carries at most ${SURFACE_MAX_MAPS}), which is unavailable here`,
    );
    const chainOverCompute = deriveSurfaceEligibility(
      chain(SURFACE_COMPUTE_MAX_MAPS + 1),
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
    );
    expect(chainOverCompute.status).toBe("ineligible");
    expect(chainOverCompute.note).toBe(
      `${SURFACE_COMPUTE_MAX_MAPS + 1} chain links (the escape-time compute tracer carries at most ${SURFACE_COMPUTE_MAX_MAPS})`,
    );
    // At 24 links the WebGL fallback exists, so compute-less keeps the
    // route.
    expect(
      deriveSurfaceEligibility(chain(SURFACE_MAX_MAPS), null, NO_SYMMETRY, {
        computeAvailable: false,
      }),
    ).toMatchObject({ status: "degraded", kind: "escape" });
  });

  // The 4D cap is split by engine: the GLSL fallback tracer's 24-slot
  // std140 block is the boundary below which the fragment arm exists at
  // all, and the compute route's runtime-sized storage wire carries the
  // 48-map hyper-Menger — so 25..48 records are the compute-only class
  // (admitted with compute, refused without it, the note naming the
  // boundary), past 48 nothing renders, and the escape4 link gate prices
  // the same compute cap (escape4 has no fragment arm to cap at all).
  it("splits the 4D record cap by engine, with the compute-only boundary disclosed", () => {
    const base4 = presetTransforms("pentatope");
    const crowd = (n: number): Transform[] =>
      Array.from({ length: n }, (_, i) => ({
        ...base4[i % base4.length],
        id: i + 1,
      }));
    // 25 maps, compute available: the compute route admits.
    expect(
      deriveSurfaceEligibility(
        crowd(SURFACE4_MAX_MAPS + 1),
        null,
        NO_SYMMETRY,
        { computeAvailable: true },
      ),
    ).toMatchObject({ status: "eligible", kind: "ifs4" });
    // 25 maps, no compute: refused, naming the boundary.
    const withoutCompute = deriveSurfaceEligibility(
      crowd(SURFACE4_MAX_MAPS + 1),
      null,
      NO_SYMMETRY,
      { computeAvailable: false },
    );
    expect(withoutCompute.status).toBe("ineligible");
    expect(withoutCompute.kind).toBe(null);
    expect(withoutCompute.note).toBe(
      `${SURFACE4_MAX_MAPS + 1} maps render on WebGPU compute only (the WebGL tracer carries at most ${SURFACE4_MAX_MAPS}), which is unavailable here`,
    );
    // Exactly at the GLSL tracer's cap the fragment fallback exists, so a
    // compute-less machine keeps the route (the shipped 24-map preset's
    // own case).
    expect(
      deriveSurfaceEligibility(crowd(SURFACE4_MAX_MAPS), null, NO_SYMMETRY, {
        computeAvailable: false,
      }),
    ).toMatchObject({ status: "eligible", kind: "ifs4" });
    // Past the compute cap nothing carries the system, compute or not.
    const overCompute = deriveSurfaceEligibility(
      crowd(SURFACE_COMPUTE_MAX_MAPS + 1),
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
    );
    expect(overCompute.status).toBe("ineligible");
    expect(overCompute.note).toBe(
      `${SURFACE_COMPUTE_MAX_MAPS + 1} maps (the 4D compute tracer carries at most ${SURFACE_COMPUTE_MAX_MAPS})`,
    );
    // The escape4 link gate prices the same compute cap — and without
    // compute the route refuses as the forward-orbit class always has.
    const chainLink = presetTransforms("mandelboxBrick")[0];
    const chain = (n: number): Transform[] =>
      Array.from({ length: n }, (_, i) => ({ ...chainLink, id: i + 1 }));
    const escapeGate = deriveSurfaceEligibility(
      chain(SURFACE_COMPUTE_MAX_MAPS + 1),
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
    );
    expect(escapeGate.status).toBe("ineligible");
    expect(escapeGate.note).toBe(
      `${SURFACE_COMPUTE_MAX_MAPS + 1} chain links (the 4D escape-time compute tracer carries at most ${SURFACE_COMPUTE_MAX_MAPS})`,
    );
  });

  it("appends the ONE qsquare hint in both the 3D and 4D refusal arms", () => {
    // A lone quaternion square is refused by every gate (the chain wants it
    // BESIDE a fold), and the hint naming the way out must be the same
    // sentence whichever dimension's arm produced it — the two used to be
    // separate literals 147 lines apart, the only duplicated prose in
    // main.ts.
    const qsquare: Transform[] = [
      {
        id: 1,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [{ type: "qsquare", weight: 1 }],
      },
    ];
    const flat = deriveSurfaceEligibility(qsquare, null, NO_SYMMETRY, {
      computeAvailable: true,
    });
    // An xw kaleidoscope makes the same document non-flat, routing it
    // through the 4D refusal arm instead.
    const nonFlat = deriveSurfaceEligibility(
      qsquare,
      null,
      { order: 2, plane: "xw" },
      { computeAvailable: true },
    );
    const hint =
      "a quaternion square renders only as a link in an escape-time chain — give it a map of its own beside a fold";
    expect(flat.status).toBe("ineligible");
    expect(nonFlat.status).toBe("ineligible");
    expect(flat.note?.endsWith(hint)).toBe(true);
    expect(nonFlat.note?.endsWith(hint)).toBe(true);
  });
});

describe("deriveSurfaceEligibility for shape-trap geometry", () => {
  const geometryTrap = PRESET_TRAPS.foldChainGear!();
  const colorTrap = { ...geometryTrap, geometry: false };

  it("admits the shipped conformal fold-chain geometry preset and a 4D conformal fold", () => {
    const flat = derivePreset("foldChainGear");
    expect(flat).toMatchObject({
      status: "degraded",
      kind: "escape",
    });
    const nonFlat = deriveSurfaceEligibility(
      presetTransforms("mandelboxBrick"),
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      null,
      geometryTrap,
    );
    expect(nonFlat).toMatchObject({ status: "degraded", kind: "escape4" });
    expect(flat.recovery).toBeUndefined();
    expect(nonFlat.recovery).toBeUndefined();
  });

  it("refuses geometry on 3D and 4D power chains with the color-only way out", () => {
    for (const preset of ["hybridChainCube", "hybridChainShells"] as const) {
      const result = deriveSurfaceEligibility(
        presetTransforms(preset),
        null,
        NO_SYMMETRY,
        { computeAvailable: true },
        null,
        geometryTrap,
      );
      expect(result.status, preset).toBe("ineligible");
      expect(result.kind, preset).toBeNull();
      expect(result.note, preset).toContain("fold-only conformal escape chain");
      expect(result.note, preset).toContain("power maps are unsupported");
      expect(result.note, preset).toContain("keep this trap as a color source");
      expect(result.recovery, preset).toBe("disableShapeTrapGeometry");
    }
  });

  it("refuses geometry on the Mandelbulb while its color-only trap remains routable", () => {
    const transforms = presetTransforms("mandelbulbClassic");
    const refused = deriveSurfaceEligibility(
      transforms,
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      null,
      geometryTrap,
    );
    expect(refused.status).toBe("ineligible");
    expect(refused.note).toContain("the Mandelbulb is a power map");
    expect(refused.recovery).toBe("disableShapeTrapGeometry");

    const colored = deriveSurfaceEligibility(
      transforms,
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      null,
      colorTrap,
    );
    expect(colored).toMatchObject({ status: "degraded", kind: "bulb" });
  });

  it("refuses anisotropic fold geometry in both dimensions without refusing color", () => {
    for (const preset of ["foldChain", "mandelboxBrick"] as const) {
      const transforms = presetTransforms(preset).map((transform, i) =>
        i === 0
          ? { ...transform, scale: [2, 1, 1] as [number, number, number] }
          : transform,
      );
      const refused = deriveSurfaceEligibility(
        transforms,
        null,
        NO_SYMMETRY,
        { computeAvailable: true },
        null,
        geometryTrap,
      );
      expect(refused.status, preset).toBe("ineligible");
      expect(refused.note, preset).toContain(
        "map 1 is anisotropic (ratio 2.00)",
      );
      expect(refused.note, preset).toContain(
        "keep this trap as a color source",
      );
      expect(refused.recovery, preset).toBe("disableShapeTrapGeometry");

      expect(
        deriveSurfaceEligibility(
          transforms,
          null,
          NO_SYMMETRY,
          { computeAvailable: true },
          null,
          colorTrap,
        ).kind,
        preset,
      ).toBe(preset === "foldChain" ? "escape" : "escape4");
    }
  });

  it("uses true conformality rather than the inverse-descent gate's 5% tolerance", () => {
    const transforms = presetTransforms("foldChain").map((transform, i) =>
      i === 0
        ? {
            ...transform,
            scale: [1.02, 1, 1] as [number, number, number],
          }
        : transform,
    );
    const result = deriveSurfaceEligibility(
      transforms,
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      null,
      geometryTrap,
    );
    expect(result.status).toBe("ineligible");
    expect(result.note).toContain("anisotropic (ratio 1.02)");
    expect(result.recovery).toBe("disableShapeTrapGeometry");
  });

  it("refuses geometry rather than silently dropping it on 3D and 4D inverse descents", () => {
    for (const preset of ["default", "pentatope"] as const) {
      const transforms = presetTransforms(preset);
      const refused = deriveSurfaceEligibility(
        transforms,
        null,
        NO_SYMMETRY,
        { computeAvailable: true },
        null,
        geometryTrap,
      );
      expect(refused.status, preset).toBe("ineligible");
      expect(refused.kind, preset).toBeNull();
      expect(refused.note, preset).toContain(
        "only on conformal fold-only escape chains",
      );
      expect(refused.note, preset).toContain(
        "inverse-descent attractor tracer",
      );
      expect(refused.recovery, preset).toBe("disableShapeTrapGeometry");

      const colored = deriveSurfaceEligibility(
        transforms,
        null,
        NO_SYMMETRY,
        { computeAvailable: true },
        null,
        colorTrap,
      );
      expect(colored.kind, preset).toBe(preset === "default" ? "ifs" : "ifs4");
    }
  });

  it("does not offer the geometry recovery for an unrelated refusal", () => {
    const result = deriveSurfaceEligibility(
      presetTransforms("mandelboxBrick"),
      null,
      NO_SYMMETRY,
      { computeAvailable: false },
      null,
      geometryTrap,
    );

    expect(result).toMatchObject({
      status: "ineligible",
      note: "4D escape-time chains render on WebGPU compute, which is unavailable here",
      kind: null,
    });
    expect(result.recovery).toBeUndefined();
  });
});

describe("deriveSurfaceEligibility chaos rows", () => {
  it("admits both shipped chi showcases through inverse Surface", () => {
    for (const preset of ["fernSponge", "fernSpongeLeak"] as const) {
      const result = derivePreset(preset);
      expect(result.status).toBe("degraded");
      expect(result.kind).toBe("ifs");
      expect(result.note).toContain("Anisotropic maps");
    }
  });

  it("refuses a chi-carrying escape-shaped document too — no arm slips through to march the wrong object", () => {
    // A non-contracting mandelbox with a row: the IFS gate refuses (chi +
    // does not contract), and the escape complement must NOT then admit it.
    const mandelbox: Transform = {
      id: 0,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      variations: [{ type: "mandelbox", weight: 2 }],
      chaos: [0.5],
    };
    const result = deriveSurfaceEligibility([mandelbox], null, NO_SYMMETRY, {
      computeAvailable: true,
    });
    expect(result.status).toBe("ineligible");
    expect(result.kind).toBeNull();
    expect(result.note).toContain("does not contract");
  });

  it("admits a live chi matrix on a genuine 4D attractor through inverse Surface", () => {
    const transforms = presetTransforms("pentatope");
    const graph = transforms.map((transform, row) => ({
      ...transform,
      chaos: transforms.map((_, predecessor) =>
        predecessor === row || predecessor === (row + 1) % transforms.length
          ? 1
          : 0,
      ),
    }));
    for (const computeAvailable of [false, true]) {
      const result = deriveSurfaceEligibility(graph, null, NO_SYMMETRY, {
        computeAvailable,
      });
      expect(result.status).not.toBe("ineligible");
      expect(result.kind).toBe("ifs4");
    }
  });
});

describe("deriveSurfaceEligibility and the scheduled-hybrid block", () => {
  const pairB: Transform[] = [
    {
      id: 0,
      position: [-0.5, 0, 0],
      rotation: [0, 0, 0],
      scale: [0.5, 0.5, 0.5],
    },
    {
      id: 1,
      position: [0.5, 0, 0],
      rotation: [0, 0, 0],
      scale: [0.5, 0.5, 0.5],
    },
  ];

  it("admits a live affine schedule through the inverse-descent route", () => {
    const result = deriveSurfaceEligibility(
      sierpinskiTetrahedron(),
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      { transforms: pairB, depth: 3 },
    );
    expect(result.status).toBe("eligible");
    expect(result.kind).toBe("ifs");
    expect(result.note).toBeNull();
  });

  it("admits the shipped Sponge of Ferns preset as a conservative affine descent", () => {
    const result = derivePreset("spongeOfFerns");
    expect(result.status).toBe("degraded");
    expect(result.kind).toBe("ifs");
    expect(result.note).toContain("Anisotropic maps");
  });

  it("never falls through to an A-only escape renderer when scheduled inverse analysis refuses", () => {
    const mandelbox: Transform = {
      id: 0,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      variations: [{ type: "mandelbox", weight: 2 }],
    };
    const result = deriveSurfaceEligibility(
      [mandelbox],
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      { transforms: pairB, depth: 1 },
    );
    expect(result.status).toBe("ineligible");
    expect(result.kind).toBeNull();
    expect(result.note).toContain("does not contract");
    expect(result.note).not.toContain("Escape-time render");
  });

  it("prices B records in the shared record cap", () => {
    const base = sierpinskiTetrahedron();
    // Distinct B compositions: compaction admits only the word set the
    // beam actually carries, so the cap prices genuine records.
    const scheduleTransforms = Array.from({ length: 45 }, (_, id) => ({
      ...pairB[id % pairB.length],
      id,
      position: [pairB[id % pairB.length].position[0] + id * 0.001, 0, 0] as [
        number,
        number,
        number,
      ],
    }));
    // 4 A maps + 45 B records = 49: past the compute cap, refused — B's
    // records price against the same cap the A maps do.
    const over = deriveSurfaceEligibility(
      base,
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      { transforms: scheduleTransforms, depth: 1 },
    );
    expect(over.status).toBe("ineligible");
    expect(over.note).toContain("49 map/schedule records");

    // Exactly at the compute cap (4 + 44 = 48) the gate admits.
    const atCap = deriveSurfaceEligibility(
      base,
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      { transforms: scheduleTransforms.slice(0, 44), depth: 1 },
    );
    expect(atCap.status).toBe("eligible");
    expect(atCap.kind).toBe("ifs");

    // 25 records (4 + 21) are the compute-only class: admitted with
    // compute, refused without it, the note naming the boundary.
    const mid = deriveSurfaceEligibility(
      base,
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      { transforms: scheduleTransforms.slice(0, 21), depth: 1 },
    );
    expect(mid.status).toBe("eligible");
    const midNoCompute = deriveSurfaceEligibility(
      base,
      null,
      NO_SYMMETRY,
      { computeAvailable: false },
      { transforms: scheduleTransforms.slice(0, 21), depth: 1 },
    );
    expect(midNoCompute.status).toBe("ineligible");
    expect(midNoCompute.note).toContain(
      "25 map/schedule records render on WebGPU compute only",
    );
  });

  it("matches B's weighted support and all-zero uniform fallback when counting records", () => {
    const base = sierpinskiTetrahedron();
    const many = Array.from({ length: 45 }, (_, id): Transform => ({
      ...pairB[id % pairB.length],
      id,
      position: [pairB[id % pairB.length].position[0] + id * 0.001, 0, 0] as [
        number,
        number,
        number,
      ],
      weight: 0,
    }));
    // Every weight zero: the table falls back to uniform support, so ALL
    // 45 B records count — 49 total, past the compute cap.
    const allZero = deriveSurfaceEligibility(
      base,
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      { transforms: many, depth: 1 },
    );
    expect(allZero.status).toBe("ineligible");
    expect(allZero.note).toContain("49 map/schedule records");

    const weighted = many.map((transform, index) => ({
      ...transform,
      weight: index === 7 ? 1 : 0,
    }));
    const oneSupported = deriveSurfaceEligibility(
      base,
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      { transforms: weighted, depth: 1 },
    );
    expect(oneSupported.status).toBe("eligible");
    expect(oneSupported.kind).toBe("ifs");
  });

  it("a dead block (depth 0 / empty B) refuses nothing — the one consumption domain decides", () => {
    const clean = deriveSurfaceEligibility(
      sierpinskiTetrahedron(),
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
    );
    for (const dead of [
      null,
      { transforms: pairB, depth: 0 },
      { transforms: [], depth: 3 },
    ]) {
      const result = deriveSurfaceEligibility(
        sierpinskiTetrahedron(),
        null,
        NO_SYMMETRY,
        { computeAvailable: true },
        dead,
      );
      expect(result).toEqual(clean);
    }
  });
});

describe("deriveSurfaceEligibility shape emitters", () => {
  it("admits the Gearworks condensation preset into the IFS descent", () => {
    const result = derivePreset("gearworks");
    expect(result.status).toBe("eligible");
    expect(result.kind).toBe("ifs");
    expect(result.note).toBeNull();
  });

  it("refuses an emitter-carrying escape-shaped document too — no arm slips through to march the plain object", () => {
    // A non-contracting mandelbox beside an emitter: the
    // IFS gate refuses, and the escape complement must NOT then admit it
    // (its own explicit emitter refusal is what closes that door).
    const mandelbox: Transform = {
      id: 0,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      variations: [{ type: "mandelbox", weight: 2 }],
      emitter: {
        parts: [
          { primitive: { kind: "sphere", radius: 0.5 }, combine: "union" },
        ],
      },
    };
    const result = deriveSurfaceEligibility(
      [mandelbox, { ...mandelbox, id: 1, emitter: undefined }],
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
    );
    expect(result.status).toBe("ineligible");
    expect(result.kind).toBeNull();
    expect(result.note).toContain("does not contract");
  });

  it("admits an emitter-carrying contracting 4D document", () => {
    const transforms: Transform[] = sierpinskiTetrahedron().map((t, i) =>
      i === 0
        ? { ...t, w: { rotation: { xw: 0.3 } } }
        : i === 1
          ? {
              ...t,
              emitter: {
                parts: [
                  {
                    primitive: { kind: "sphere", radius: 0.5 },
                    combine: "union",
                  },
                ],
              },
            }
          : t,
    );
    const result = deriveSurfaceEligibility(transforms, null, NO_SYMMETRY, {
      computeAvailable: true,
    });
    expect(result.status).not.toBe("ineligible");
    expect(result.kind).toBe("ifs4");
  });

  it("admits an intersection emitter into Surface even though point modes cannot sample it", () => {
    const transforms = sierpinskiTetrahedron().map((transform, index) =>
      index === 1
        ? {
            ...transform,
            emitter: {
              parts: [
                {
                  primitive: { kind: "sphere" as const, radius: 0.5 },
                  combine: "union" as const,
                },
                {
                  primitive: {
                    kind: "box" as const,
                    half: [0.25, 0.25, 0.25] as [number, number, number],
                  },
                  combine: "intersect" as const,
                },
              ],
            },
          }
        : transform,
    );
    expect(
      deriveSurfaceEligibility(transforms, null, NO_SYMMETRY, {
        computeAvailable: true,
      }),
    ).toEqual({ status: "eligible", note: null, kind: "ifs" });
  });

  it("enforces one aggregate 8192-byte budget in both dialects across active emitter functions", () => {
    const encoder = new TextEncoder();
    const glslBytes = encoder.encode(
      shapeSdfSource(NEAR_BUDGET_SHAPE, "glsl", "condensationSdf0"),
    ).byteLength;
    const wgslBytes0 = encoder.encode(
      shapeSdfSource(NEAR_BUDGET_SHAPE, "wgsl", "condensationShape0"),
    ).byteLength;
    const wgslBytes1 = encoder.encode(
      shapeSdfSource(NEAR_BUDGET_SHAPE, "wgsl", "condensationShape1"),
    ).byteLength;
    expect(glslBytes).toBeLessThanOrEqual(SURFACE_SHAPE_SOURCE_BUDGET_BYTES);
    expect(wgslBytes0).toBeLessThanOrEqual(SURFACE_SHAPE_SOURCE_BUDGET_BYTES);
    expect(wgslBytes0 + wgslBytes1).toBeGreaterThan(
      SURFACE_SHAPE_SOURCE_BUDGET_BYTES,
    );

    const one = sierpinskiTetrahedron().map((transform, index) =>
      index === 0 ? { ...transform, emitter: NEAR_BUDGET_SHAPE } : transform,
    );
    expect(
      deriveSurfaceEligibility(one, null, NO_SYMMETRY, {
        computeAvailable: true,
      }).status,
    ).toBe("eligible");

    const two = one.map((transform, index) =>
      index === 1 ? { ...transform, emitter: NEAR_BUDGET_SHAPE } : transform,
    );
    const refused = deriveSurfaceEligibility(two, null, NO_SYMMETRY, {
      computeAvailable: true,
    });
    expect(refused.status).toBe("ineligible");
    expect(refused.kind).toBeNull();
    // GLSL structurally deduplicates equal functions; WGSL emits one body
    // per base-emitter shade slot.
    expect(refused.note).toContain(`${glslBytes} GLSL bytes`);
    expect(refused.note).toContain(`${wgslBytes0 + wgslBytes1} WGSL bytes`);
    expect(refused.note).toContain(
      `${SURFACE_SHAPE_SOURCE_BUDGET_BYTES} bytes in each dialect`,
    );

    // Inactive emitters produce no function and therefore do not spend the
    // aggregate, even though their document field remains preserved.
    const inactiveSecond = two.map((transform, index) =>
      index === 1 ? { ...transform, weight: 0 } : transform,
    );
    expect(
      deriveSurfaceEligibility(inactiveSecond, null, NO_SYMMETRY, {
        computeAvailable: true,
      }).status,
    ).toBe("eligible");

    const nonFlatTwo = two.map((transform, index) =>
      index === 2 ? { ...transform, w: { rotation: { xw: 0.25 } } } : transform,
    );
    const glsl4dBytes = encoder.encode(
      shapeSdfSource(NEAR_BUDGET_SHAPE, "glsl", "condensation4Sdf0"),
    ).byteLength;
    const refused4d = deriveSurfaceEligibility(nonFlatTwo, null, NO_SYMMETRY, {
      computeAvailable: true,
    });
    expect(refused4d.status).toBe("ineligible");
    expect(refused4d.note).toContain(`${glsl4dBytes} GLSL bytes`);
    expect(refused4d.note).toContain(`${wgslBytes0 + wgslBytes1} WGSL bytes`);

    const symmetric = deriveSurfaceEligibility(
      two,
      null,
      { order: 2, plane: "xy" },
      { computeAvailable: true },
    );
    expect(symmetric.status).toBe("ineligible");
    expect(symmetric.note).toContain(`${glslBytes} GLSL bytes`);
    expect(symmetric.note).toContain(`${wgslBytes0 + wgslBytes1} WGSL bytes`);
  });

  it("applies the same source gate to the active forward-route shape trap", () => {
    const overBudgetShape: ShapeSpec = {
      parts: NEAR_BUDGET_SHAPE.parts.map((part) => ({
        ...part,
        pose: {
          ...part.pose,
          offset: [Number.MAX_VALUE, -Number.MAX_VALUE, Number.MAX_VALUE],
        },
      })),
    };
    const result = deriveSurfaceEligibility(
      presetTransforms("mandelboxClassic"),
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      null,
      { shape: overBudgetShape },
    );
    expect(result.status).toBe("ineligible");
    expect(result.kind).toBeNull();
    expect(result.note).toContain("Authored custom-shape source needs");
    const encoder = new TextEncoder();
    const trapGlsl = encoder.encode(
      shapeSdfSource(overBudgetShape, "glsl", "surfaceTrapSdf"),
    ).byteLength;
    const trapWgsl = encoder.encode(
      shapeSdfSource(overBudgetShape, "wgsl", "trapShapeSdf"),
    ).byteLength;
    expect(result.note).toContain(`${trapGlsl} GLSL bytes`);
    expect(result.note).toContain(`${trapWgsl} WGSL bytes`);
  });

  it("invalidates source eligibility cache entries after in-place mutation", () => {
    const mutable: ShapeSpec = {
      parts: [
        {
          primitive: { kind: "sphere", radius: 0.5 },
          combine: "union",
        },
      ],
    };
    const transforms = sierpinskiTetrahedron().map((transform, index) =>
      index === 0 ? { ...transform, emitter: mutable } : transform,
    );
    expect(
      deriveSurfaceEligibility(transforms, null, NO_SYMMETRY, {
        computeAvailable: true,
      }).status,
    ).toBe("eligible");

    mutable.parts = NEAR_BUDGET_SHAPE.parts.map((part) => ({
      ...part,
      pose: {
        ...part.pose,
        offset: [Number.MAX_VALUE, -Number.MAX_VALUE, Number.MAX_VALUE],
      },
    }));
    expect(
      deriveSurfaceEligibility(transforms, null, NO_SYMMETRY, {
        computeAvailable: true,
      }).status,
    ).toBe("ineligible");
  });

  it("prices symmetry-expanded emitter records against the common cap", () => {
    const transforms: Transform[] = Array.from(
      { length: SURFACE_COMPUTE_MAX_MAPS + 1 },
      (_, id) => ({
        id,
        position: [id * 0.01, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.25, 0.25, 0.25],
        ...(id === 0
          ? {}
          : {
              emitter: {
                parts: [
                  {
                    primitive: { kind: "sphere" as const, radius: 0.5 },
                    combine: "union" as const,
                  },
                ],
              },
            }),
      }),
    );
    const result = deriveSurfaceEligibility(transforms, null, NO_SYMMETRY, {
      computeAvailable: true,
    });
    expect(result.status).toBe("ineligible");
    expect(result.note).toContain("49 map/emitter records");
    // The compute-only class one engine down: 25 map/emitter records ride
    // the compute route with compute, refuse without it.
    const mid = deriveSurfaceEligibility(
      transforms.slice(0, 25),
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
    );
    expect(mid.status).toBe("eligible");
    const midNoCompute = deriveSurfaceEligibility(
      transforms.slice(0, 25),
      null,
      NO_SYMMETRY,
      { computeAvailable: false },
    );
    expect(midNoCompute.status).toBe("ineligible");
    expect(midNoCompute.note).toContain(
      "25 map/emitter records render on WebGPU compute only",
    );
  });
});

describe("deriveSurfaceEligibility and the tiling block", () => {
  function deriveWithTiling(
    preset: Preset,
    tiling: TilingSpec,
    symmetry: SymmetryParams = presetDocument(preset).symmetry,
  ) {
    const document = presetDocument(preset);
    return deriveSurfaceEligibility(
      document.transforms,
      document.finalTransform ?? null,
      symmetry,
      { computeAvailable: true },
      document.schedule ?? null,
      document.shapeTrap ?? null,
      tiling,
    );
  }

  it("admits tiling over a contracting kaleidoscope", () => {
    const result = deriveWithTiling(
      "mandelboxKifs",
      { group: "a3" },
      {
        ...NO_SYMMETRY,
        order: 2,
      },
    );
    expect(result.status).not.toBe("ineligible");
    expect(result.kind).toBe("ifs");
  });

  it("admits tiling over an escape-time kaleidoscope", () => {
    const document = presetDocument("mandelboxClassic");
    const result = deriveSurfaceEligibility(
      document.transforms,
      document.finalTransform ?? null,
      { ...document.symmetry, order: 2 },
      { computeAvailable: true },
      document.schedule ?? null,
      document.shapeTrap ?? null,
      { group: "b3" },
    );
    expect(result.status).not.toBe("ineligible");
    expect(result.kind).toBe("escape");
  });

  it("keeps a tiled document without a kaleidoscope exactly as eligible as the untiled one", () => {
    const plain = derivePreset("mandelboxKifs");
    const tiled = deriveWithTiling("mandelboxKifs", { group: "a3" });
    expect(tiled).toEqual(plain);
  });

  it("keeps a tiled 4D document eligible — eligibility refuses no dimension rule; the slab refusal lives at the routing seam", () => {
    const plain = derivePreset("pentatope");
    const tiled = deriveWithTiling("pentatope", { group: "a4" });
    expect(tiled).toEqual(plain);
    expect(tiled.status).not.toBe("ineligible");
  });

  it("refuses a finite group whose dimension does not match the document", () => {
    const group4On3 = deriveWithTiling("mandelboxKifs", { group: "a4" });
    expect(group4On3).toMatchObject({ status: "ineligible", kind: null });
    expect(group4On3.note).toContain("A4 tiling group is 4D");
    expect(group4On3.note).toContain("document is 3D");

    const group3On4 = deriveWithTiling("pentatope", { group: "a3" });
    expect(group3On4).toMatchObject({ status: "ineligible", kind: null });
    expect(group3On4.note).toContain("A3 tiling group is 3D");
    expect(group3On4.note).toContain("document is 4D");
  });

  it("admits the lattice arm through the same analysers the finite arm routes", () => {
    // The lattice renderer is live: the derivation no longer refuses the
    // recognized block — the routing arms resolve it against each
    // estimator's authority radius after the DE exists (the eligibility
    // gate's job ends at the shared refusals: balloon, the
    // 4D slab, mesh clips).
    for (const preset of ["sierpinski", "pentatope"] as Preset[]) {
      const result = deriveWithTiling(preset, {
        kind: "lattice",
        cellScale: 1,
      });
      expect(result.status).not.toBe("ineligible");
      expect(result.kind).not.toBeNull();
    }
  });

  it("keeps the lattice arm's backend independence", () => {
    const document = presetDocument("sierpinski");
    const derive = (computeAvailable: boolean) =>
      deriveSurfaceEligibility(
        document.transforms,
        document.finalTransform ?? null,
        document.symmetry,
        { computeAvailable },
        document.schedule ?? null,
        document.shapeTrap ?? null,
        { kind: "lattice", cellScale: 2 },
      );
    expect(derive(false)).toEqual(derive(true));
    expect(derive(false).status).not.toBe("ineligible");
  });

  it("refuses mesh-backed tiling clips before either shader backend can ignore them", () => {
    const result = deriveWithTiling("mandelboxKifs", {
      group: "a3",
      clip: {
        parts: [
          {
            primitive: { kind: "mesh", meshId: "star-prism-v1" },
            combine: "union",
          },
        ],
      },
    });
    expect(result).toMatchObject({ status: "ineligible", kind: null });
    expect(result.note).toContain("analytic shapes");
    expect(result.note).toContain("preserved in the document");
  });

  it("prices the tiling clip together with another baked authored shape", () => {
    const transforms = sierpinskiTetrahedron().map((transform, index) =>
      index === 0 ? { ...transform, emitter: NEAR_BUDGET_SHAPE } : transform,
    );
    const withoutClip = deriveSurfaceEligibility(
      transforms,
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      null,
      null,
      { group: "a3" },
    );
    expect(withoutClip.status).not.toBe("ineligible");

    const withClip = deriveSurfaceEligibility(
      transforms,
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      null,
      null,
      { group: "a3", clip: NEAR_BUDGET_SHAPE },
    );
    expect(withClip).toMatchObject({ status: "ineligible", kind: null });
    expect(withClip.note).toContain("Authored custom-shape source needs");
  });

  it("admits a tiled 3D kaleidoscope with either backend", () => {
    const document = presetDocument("mandelboxKifs");
    const withTiling = (computeAvailable: boolean) =>
      deriveSurfaceEligibility(
        document.transforms,
        document.finalTransform ?? null,
        { ...NO_SYMMETRY, order: 2 },
        { computeAvailable },
        document.schedule ?? null,
        document.shapeTrap ?? null,
        { group: "h3" },
      );
    expect(withTiling(false)).toEqual(withTiling(true));
    expect(withTiling(false).status).not.toBe("ineligible");
  });

  it("deriveSurfaceDocumentEligibility reads document.tiling (neutral parity holds for a tiled document)", () => {
    const tiled: SurfaceEligibilityDocument = {
      ...presetDocument("mandelboxKifs"),
      tiling: { group: "a3" },
      symmetry: { ...NO_SYMMETRY, order: 2 },
    };
    expectNeutralParity(tiled);
    expect(deriveSurfaceDocumentEligibility(tiled).kind).toBe("ifs");
  });

  it.each<TilingSpec>([{ group: "a4" }, { kind: "lattice", cellScale: 1.5 }])(
    "admits a genuinely 4D kaleidoscope under %j",
    (tiling) => {
      const result = deriveWithTiling("pentatope", tiling, {
        order: 3,
        plane: "xw",
        twist: 1,
      });
      expect(result.status).not.toBe("ineligible");
      expect(result.kind).toBe("ifs4");
    },
  );

  it("still routes dimension from a w-plane kaleidoscope before checking the finite group", () => {
    const result = deriveWithTiling(
      "sierpinski",
      { group: "a3" },
      {
        order: 3,
        plane: "xw",
      },
    );
    expect(result.status).toBe("ineligible");
    expect(result.note).toContain("this document is 4D");
  });

  it("deriveSurfaceDocumentEligibility admits the lattice arm at neutral parity", () => {
    const tiled: SurfaceEligibilityDocument = {
      ...presetDocument("pentatope"),
      tiling: { kind: "lattice", cellScale: 3 },
    };
    expectNeutralParity(tiled);
    const result = deriveSurfaceDocumentEligibility(tiled);
    expect(result.status).not.toBe("ineligible");
    expect(result.kind).not.toBeNull();
  });
});

describe("the sphere-inversion route", () => {
  const vault4 = {
    arrangement: "cell600",
    seed: { kind: "cutShell", size: 0.9, thickness: 0.04 },
    depth: 5,
  };
  const pearls3 = { arrangement: "oct6", seed: { size: 0.28 }, depth: 8 };
  const withCompute = { computeAvailable: true };
  const noCompute = { computeAvailable: false };
  const bothDimensions = [
    ["3D", pearls3, "sphereInversion"],
    ["4D", vault4, "sphereInversion4"],
  ] as const;
  const plainFinal: Transform = {
    id: 0,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
  };
  const trap = {
    shape: {
      parts: [
        {
          primitive: { kind: "sphere" as const, radius: 0.3 },
          combine: "union" as const,
        },
      ],
    },
  };

  function route(
    block: object | null,
    opts: { computeAvailable: boolean },
    overrides: Partial<SurfaceEligibilityDocument> = {},
  ) {
    const document: SurfaceEligibilityDocument = {
      transforms: sierpinskiTetrahedron(),
      symmetry: NO_SYMMETRY,
      ...overrides,
    };
    return deriveSurfaceEligibility(
      document.transforms,
      document.finalTransform ?? null,
      document.symmetry,
      opts,
      document.schedule ?? null,
      document.shapeTrap ?? null,
      document.tiling ?? null,
      document.condensationDepthBand,
      block,
    );
  }

  const glass = [{ optics: { model: "dielectric" } }];

  it("makes admitted GLASS a compute-only subject in both dimensions: refused without compute, never drawn opaque by the fragment arm", () => {
    for (const [, block] of bothDimensions) {
      expect(
        route({ ...block, depth: 3, materials: glass }, noCompute),
      ).toEqual({
        status: "ineligible",
        note: expect.stringMatching(
          /^(sphere-inversion glass scenes|native 4D sphere-inversion scenes) render on WebGPU compute/,
        ),
        kind: null,
      });
    }
    expect(route({ ...pearls3, materials: glass }, noCompute).note).toBe(
      "sphere-inversion glass scenes render on WebGPU compute, which is unavailable here",
    );
    expect(route({ ...pearls3, materials: glass }, withCompute)).toEqual({
      status: "eligible",
      note: null,
      kind: "sphereInversion",
    });
  });

  it("discloses glass the routing will not admit, and the scene keeps its WebGL fallback", () => {
    const deep = { ...pearls3, depth: 9, materials: glass };
    const result = route(deep, withCompute);
    expect(result.status).toBe("degraded");
    expect(result.note).toBe(
      "the scene renders opaque: glass is available up to depth 8",
    );
    // Refused glass renders opaque, so nothing makes it compute-only.
    expect(route(deep, noCompute).kind).toBe("sphereInversion");
  });

  it("routes a clean 3D block eligible with no note", () => {
    expect(route(pearls3, withCompute)).toEqual({
      status: "eligible",
      note: null,
      kind: "sphereInversion",
    });
  });

  it("routes a native 4D block degraded, disclosing the held slice thickness", () => {
    const result = route(vault4, withCompute);
    expect(result).toMatchObject({
      status: "degraded",
      kind: "sphereInversion4",
    });
    expect(result.note).toBe(SPHERE_INVERSION_SLAB_REFUSAL);
  });

  it("gives every construction the resolver can build today the arm it had", () => {
    // The per-construction answer replaced a per-DIMENSION one, so the first
    // thing it owes is that nothing shippable moved: every 3D registry
    // arrangement still falls back, every 4D one is still compute-only — and
    // the one 3D arrangement past the arm's generator ceiling, icosidodec30,
    // is compute-only by the cap rather than by the dimension.
    let checked = 0;
    for (const [id, arr] of Object.entries(SPHERE_INVERSION_ARRANGEMENTS)) {
      for (const kind of SPHERE_INVERSION_SEED_KINDS) {
        const resolution = resolveSphereInversion({
          arrangement: id,
          seed: { kind },
        });
        if (!resolution.ok) throw new Error(resolution.reasons.join("; "));
        expect(sphereInversionComputeOnlySubject(resolution.construction)).toBe(
          arr.dim === 4
            ? "native 4D sphere-inversion scenes"
            : arr.centers.length > SPHERE_INVERSION_GLSL_MAX_GENERATORS
              ? `sphere-inversion scenes with more than ${SPHERE_INVERSION_GLSL_MAX_GENERATORS} generators`
              : null,
        );
        checked++;
      }
    }
    expect(checked).toBe(33);
  });

  it("sends a 3D construction past the arm's generator cap to compute", () => {
    // Reachable from the authored form since icosidodec30 (below); this
    // synthetic construction keeps the cap's own arithmetic pinned apart from
    // any one arrangement. While the largest 3D arrangement was ico12's 12,
    // the per-dimension reading was right by coincidence: the first
    // arrangement past the cap would have passed the gate, taken the WebGL
    // branch and thrown inside setSphereInversionSystem.
    const overCap = {
      dim: 3 as const,
      generators: Array.from(
        { length: SPHERE_INVERSION_GLSL_MAX_GENERATORS + 1 },
        (_, i) => ({ center: [i, 0, 0], radius: 0.25 }),
      ),
      seed: [{ center: [0, 0, 0], radius: 0.28, complement: false }],
      depth: 8,
    };
    expect(sphereInversionComputeOnlySubject(overCap)).toBe(
      `sphere-inversion scenes with more than ${SPHERE_INVERSION_GLSL_MAX_GENERATORS} generators`,
    );
  });

  it("sends a 3D construction past the arm's seed-member cap to compute", () => {
    const overSeed = {
      dim: 3 as const,
      generators: [{ center: [1, 0, 0], radius: 0.25 }],
      seed: Array.from(
        { length: SPHERE_INVERSION_GLSL_MAX_SEED_MEMBERS + 1 },
        (_, i) => ({ center: [0, 0, 0], radius: 1 + i, complement: i > 0 }),
      ),
      depth: 4,
    };
    expect(sphereInversionComputeOnlySubject(overSeed)).toBe(
      `sphere-inversion scenes with more than ${SPHERE_INVERSION_GLSL_MAX_SEED_MEMBERS} seed members`,
    );
  });

  it("names the cap rather than the dimension, so the gate sentence stays one idiom", () => {
    // The refusal the user reads is `${subject} render on WebGPU compute,
    // which is unavailable here` for every subject, so a capacity refusal
    // has to be a plural noun phrase like the 4D one.
    const subjects = [
      "native 4D sphere-inversion scenes",
      `sphere-inversion scenes with more than ${SPHERE_INVERSION_GLSL_MAX_GENERATORS} generators`,
    ];
    for (const subject of subjects) {
      const note = `${subject} render on WebGPU compute, which is unavailable here`;
      expect(note.split(/\s+/).length).toBeLessThanOrEqual(60);
    }
  });

  it("refuses icosidodec30 without compute, naming the generator cap rather than the dimension", () => {
    const block = { arrangement: "icosidodec30" };
    expect(route(block, withCompute)).toEqual({
      status: "eligible",
      note: null,
      kind: "sphereInversion",
    });
    const result = route(block, noCompute);
    expect(result).toMatchObject({ status: "ineligible", kind: null });
    expect(result.note).toMatch(
      `sphere-inversion scenes with more than ${SPHERE_INVERSION_GLSL_MAX_GENERATORS} generators render on WebGPU compute, which is unavailable here`,
    );
  });

  it("routes a 3D block without compute to its fragment arm", () => {
    expect(route(pearls3, noCompute)).toEqual({
      status: "eligible",
      note: null,
      kind: "sphereInversion",
    });
  });

  it("refuses a 4D block without compute, naming compute as the reason", () => {
    const result = route(vault4, noCompute);
    expect(result).toMatchObject({ status: "ineligible", kind: null });
    expect(result.note).toMatch(
      /native 4D sphere-inversion scenes render on WebGPU compute, which is unavailable here/,
    );
  });

  it("never routes a 4D block to the transform system's renderer without compute", () => {
    const result = route(vault4, noCompute, {
      transforms: sierpinskiTetrahedron(),
    });
    expect(result.kind).toBeNull();
  });

  for (const [label, block] of bothDimensions) {
    it(`keeps a ${label} kaleidoscope dormant and disclosed instead of refusing`, () => {
      const result = route(block, withCompute, {
        symmetry: { order: 4, plane: "xy" },
      });
      expect(result.status).toBe("degraded");
      expect(result.kind).not.toBeNull();
      expect(result.note).toContain(SPHERE_INVERSION_DORMANT_KALEIDOSCOPE);
    });

    it(`keeps a ${label} final transform lens dormant and disclosed instead of refusing`, () => {
      const result = route(block, withCompute, { finalTransform: plainFinal });
      expect(result.status).toBe("degraded");
      expect(result.kind).not.toBeNull();
      expect(result.note).toContain(SPHERE_INVERSION_DORMANT_LENS);
    });

    it(`keeps ${label} per-transform finishes dormant and disclosed instead of refusing`, () => {
      const transforms = sierpinskiTetrahedron().map((t) => ({
        ...t,
        finish: { metalness: 1 },
      }));
      const result = route(block, withCompute, { transforms });
      expect(result.status).toBe("degraded");
      expect(result.kind).not.toBeNull();
      expect(result.note).toContain(SPHERE_INVERSION_DORMANT_FINISHES);
    });

    it(`refuses Space tiling on a ${label} block with its reason`, () => {
      const tiling = label === "3D" ? { group: "b3" } : { group: "b4" };
      const result = route(block, withCompute, {
        tiling: tiling as TilingSpec,
      });
      expect(result).toMatchObject({ status: "ineligible", kind: null });
      expect(result.note).toMatch(/Space tiling is not available/);
    });

    it(`refuses a shape trap on a ${label} block with its reason`, () => {
      const result = route(block, withCompute, { shapeTrap: trap });
      expect(result).toMatchObject({ status: "ineligible", kind: null });
      expect(result.note).toMatch(/shape trap is not available/);
    });

    it(`names a ${label} document refusal ahead of the missing compute`, () => {
      const result = route(block, noCompute, { shapeTrap: trap });
      expect(result.note).toMatch(/shape trap is not available/);
      expect(result.note).not.toMatch(/WebGPU compute/);
    });
  }

  it("lists every dormant setting at once, in a fixed order", () => {
    const transforms = sierpinskiTetrahedron().map((t) => ({
      ...t,
      finish: { specular: 0 },
    }));
    expect(
      sphereInversionDormantDisclosures(transforms, plainFinal, {
        order: 3,
        plane: "xy",
      }),
    ).toEqual([
      SPHERE_INVERSION_DORMANT_KALEIDOSCOPE,
      SPHERE_INVERSION_DORMANT_LENS,
      SPHERE_INVERSION_DORMANT_FINISHES,
    ]);
    expect(
      sphereInversionDormantDisclosures(
        sierpinskiTetrahedron(),
        null,
        NO_SYMMETRY,
      ),
    ).toEqual([]);
  });

  it("takes precedence over a transform system the IFS gate admits, and over one every gate refuses", () => {
    expect(route(null, withCompute).kind).toBe("ifs");
    expect(route(pearls3, withCompute).kind).toBe("sphereInversion");
    const refusedSystem: Transform[] = [
      { id: 0, position: [0, 0, 0], rotation: [0, 0, 0], scale: [2, 2, 2] },
    ];
    expect(route(null, withCompute, { transforms: refusedSystem }).status).toBe(
      "ineligible",
    );
    expect(route(vault4, withCompute, { transforms: refusedSystem }).kind).toBe(
      "sphereInversion4",
    );
  });

  it("carries the resolver's refusal reasons in the note for a refused block", () => {
    const result = route(
      { arrangement: "dodeca20", depth: 99, future: 1 },
      withCompute,
    );
    expect(result).toMatchObject({ status: "ineligible", kind: null });
    expect(result.note).toMatch(/^Sphere-inversion scene refused: /);
    expect(result.note).toMatch(/unknown arrangement "dodeca20"/);
    expect(result.note).toMatch(/depth 99/);
    expect(result.note).toMatch(/unknown field "future"/);
  });

  it("reports kissing generators as degraded with the tangency disclosure", () => {
    const result = route(
      { arrangement: "cube8", radiusFraction: 1 },
      withCompute,
    );
    expect(result.status).toBe("degraded");
    expect(result.note).toMatch(/tangent generator pair/);
  });

  it("routes through the document form exactly as through the positional form", () => {
    for (const block of [pearls3, vault4]) {
      expect(
        deriveSurfaceDocumentEligibility({
          transforms: sierpinskiTetrahedron(),
          symmetry: NO_SYMMETRY,
          sphereInversion: block,
        }),
      ).toEqual(route(block, withCompute));
    }
  });

  it("refuses Balloon at the session and admits a session without it", () => {
    expect(sphereInversionSessionRefusal({ balloonEcho: true })).toMatch(
      /Balloon is not available/,
    );
    expect(sphereInversionSessionRefusal({ balloonEcho: false })).toBeNull();
  });

  it("refuses Flame and Solid for a document carrying a block, in 3D and 4D", () => {
    for (const arrangement of ["oct6", "cell600"]) {
      for (const mode of ["flame", "solid"] as const) {
        expect(sphereInversionRenderModeRefusal({ arrangement }, mode)).toMatch(
          /Flame and Solid are unavailable/,
        );
      }
    }
  });

  it("refuses Flame and Solid even when the block itself is refused", () => {
    expect(
      sphereInversionRenderModeRefusal(
        { arrangement: "nope", depth: 99 },
        "flame",
      ),
    ).not.toBeNull();
  });

  it("the composite reads the subject families in derivation order and covers Points null", () => {
    // The one answer both consumers of the shared mode buttons read — the
    // door's toast and the buttons' disable — so its ORDER is load-bearing:
    // an SI block names the SI reason even when a sphaira block is
    // co-present, and a lone sphaira block names the sphaira reason.
    expect(
      subjectRenderModeRefusal(
        { arrangement: "oct6" },
        { family: "cube1" },
        "flame",
      ),
    ).toMatch(/sphere-inversion scene/);
    expect(
      subjectRenderModeRefusal(null, { family: "cube1" }, "flame"),
    ).toMatch(/sphairahedron scene/);
    expect(subjectRenderModeRefusal(null, null, "flame")).toBeNull();
    expect(
      subjectRenderModeRefusal({ arrangement: "oct6" }, null, "points"),
    ).toBeNull();
  });

  it("admits Points and Surface for a document carrying a block", () => {
    for (const mode of ["points", "surface"] as const) {
      expect(
        sphereInversionRenderModeRefusal({ arrangement: "cell600" }, mode),
      ).toBeNull();
    }
  });

  it("admits every render mode without a block", () => {
    for (const mode of ["points", "flame", "solid", "surface"] as const) {
      expect(sphereInversionRenderModeRefusal(undefined, mode)).toBeNull();
    }
  });
});

describe("the sphairahedron route's render-mode refusals", () => {
  it("refuses Flame and Solid for a document carrying a block, in 3D and 4D", () => {
    for (const family of ["cube1", "tetra4"]) {
      for (const mode of ["flame", "solid"] as const) {
        expect(sphairahedronRenderModeRefusal({ family }, mode)).toMatch(
          /Flame and Solid are unavailable/,
        );
      }
    }
  });

  it("refuses Flame and Solid even when the block itself is refused", () => {
    expect(
      sphairahedronRenderModeRefusal({ family: "nope" }, "solid"),
    ).not.toBeNull();
  });

  it("admits Points and Surface for a document carrying a block", () => {
    for (const mode of ["points", "surface"] as const) {
      expect(
        sphairahedronRenderModeRefusal({ family: "tetra333" }, mode),
      ).toBeNull();
    }
  });

  it("admits every render mode without a block", () => {
    for (const mode of ["points", "flame", "solid", "surface"] as const) {
      expect(sphairahedronRenderModeRefusal(undefined, mode)).toBeNull();
    }
  });

  it("refuses Balloon at the session and admits a session without it", () => {
    expect(sphairahedronSessionRefusal({ balloonEcho: true })).toMatch(
      /Balloon is not available/,
    );
    expect(sphairahedronSessionRefusal({ balloonEcho: false })).toBeNull();
  });
});

describe("the finite-solid route", () => {
  const mengerMaps = mengerSponge();
  const hyperMaps = hyperMengerSpongeTransforms();

  it("routes the shipped Menger maps to the finiteSolid kind with a disclosure", () => {
    const result = deriveSurfaceEligibility(
      mengerMaps,
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      null,
      null,
      null,
      undefined,
      null,
      { shape: "menger", level: 2 },
    );
    expect(result.status).toBe("degraded");
    expect(result.kind).toBe("finiteSolid");
    expect(result.note).toContain("level-2");
    expect(result.note).toContain("Menger");
  });

  it("routes the hyper-Menger's 48 maps to the native 4D kind", () => {
    const result = deriveSurfaceEligibility(
      hyperMaps,
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      null,
      null,
      null,
      undefined,
      null,
      { shape: "hyperMenger", level: 2 },
    );
    expect(result.status).toBe("degraded");
    expect(result.kind).toBe("finiteSolid4");
  });

  it("refuses every level of the certified band 0..2 entry and refuses deeper", () => {
    for (const level of [0, 1, 2]) {
      const result = deriveSurfaceEligibility(
        mengerMaps,
        null,
        NO_SYMMETRY,
        { computeAvailable: true },
        null,
        null,
        null,
        undefined,
        null,
        { shape: "menger", level },
      );
      expect(result.kind, `level ${level}`).toBe("finiteSolid");
    }
    const deep = deriveSurfaceEligibility(
      mengerMaps,
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      null,
      null,
      null,
      undefined,
      null,
      { shape: "menger", level: 3 },
    );
    expect(deep.status).toBe("ineligible");
    expect(deep.note).toContain("0..2");
  });

  it("refuses a shape/dimension mismatch instead of rendering either object", () => {
    const flat = deriveSurfaceEligibility(
      mengerMaps,
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      null,
      null,
      null,
      undefined,
      null,
      { shape: "hyperMenger", level: 2 },
    );
    expect(flat.status).toBe("ineligible");
    expect(flat.note).toContain("native 4D");
    const deep = deriveSurfaceEligibility(
      hyperMaps,
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      null,
      null,
      null,
      undefined,
      null,
      { shape: "menger", level: 2 },
    );
    expect(deep.status).toBe("ineligible");
    expect(deep.note).toContain("reaches into 4D");
  });

  it("refuses edited maps with the analyzer's reasons", () => {
    const edited = mengerMaps.map((t, i) =>
      i === 0
        ? {
            ...t,
            position: [t.position[0] + 0.01, t.position[1], t.position[2]] as [
              number,
              number,
              number,
            ],
          }
        : t,
    );
    const result = deriveSurfaceEligibility(
      edited,
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      null,
      null,
      null,
      undefined,
      null,
      { shape: "menger", level: 2 },
    );
    expect(result.status).toBe("ineligible");
    expect(result.note).toContain("not a construction offset");
  });

  it("refuses a refused block verbatim-style, naming the field", () => {
    const result = deriveSurfaceEligibility(
      mengerMaps,
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      null,
      null,
      null,
      undefined,
      null,
      { shape: "sponge", level: 2, warp: 1 } as unknown as Parameters<
        typeof deriveSurfaceEligibility
      >[9],
    );
    expect(result.status).toBe("ineligible");
    expect(result.note).toContain("sponge");
    expect(result.note).toContain("warp");
  });

  it("refuses tiling, a shape trap and a schedule with their own reasons", () => {
    const trap = deriveSurfaceEligibility(
      mengerMaps,
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      null,
      {
        shape: {
          parts: [
            { primitive: { kind: "sphere", radius: 0.2 }, combine: "union" },
          ],
        },
      },
      null,
      undefined,
      null,
      { shape: "menger", level: 2 },
    );
    expect(trap.status).toBe("ineligible");
    expect(trap.note).toContain("shape trap");
    const tiled = deriveSurfaceEligibility(
      mengerMaps,
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      null,
      null,
      { group: "a3" },
      undefined,
      null,
      { shape: "menger", level: 2 },
    );
    expect(tiled.status).toBe("ineligible");
    expect(tiled.note).toContain("Space tiling");
    const scheduled = deriveSurfaceEligibility(
      mengerMaps,
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      {
        transforms: [
          {
            id: 100,
            position: [0.1, 0, 0],
            rotation: [0, 0, 0],
            scale: [1, 1, 1],
          },
        ],
        depth: 2,
      },
      null,
      null,
      undefined,
      null,
      { shape: "menger", level: 2 },
    );
    expect(scheduled.status).toBe("ineligible");
    expect(scheduled.note).toContain("hybrid schedule");
  });

  it("refuses entry without compute, never handing the solid to a WebGL tracer", () => {
    const result = deriveSurfaceEligibility(
      mengerMaps,
      null,
      NO_SYMMETRY,
      { computeAvailable: false },
      null,
      null,
      null,
      undefined,
      null,
      { shape: "menger", level: 2 },
    );
    expect(result.status).toBe("ineligible");
    expect(result.note).toContain("WebGPU compute");
  });

  it("routes the construction as a plain IFS when the block is absent", () => {
    const result = deriveSurfaceEligibility(mengerMaps, null, NO_SYMMETRY, {
      computeAvailable: true,
    });
    expect(result.kind).toBe("ifs");
  });

  it("routes the shape-less block as the general word tree over the document's own maps", () => {
    // The owner's tetrahedron: 4 diagonal contractions, level 2 = 16 leaves.
    const result = deriveSurfaceEligibility(
      sierpinskiTetrahedron(),
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      null,
      null,
      null,
      undefined,
      null,
      { level: 2 },
    );
    expect(result.status).toBe("degraded");
    expect(result.kind).toBe("finiteSolid");
    expect(result.note).toContain("level-2");
    expect(result.note).toContain("Word-tree render");
  });

  it("routes the general block in 4D off the scene's dimension", () => {
    const result = deriveSurfaceEligibility(
      pentatope(),
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      null,
      null,
      null,
      undefined,
      null,
      { level: 1 },
    );
    expect(result.status).toBe("degraded");
    expect(result.kind).toBe("finiteSolid4");
  });

  it("admits the shipped construction's maps through the general block too", () => {
    // The cross-construction case: the same maps the shaped block verifies
    // by value also build a word tree. Eligibility admits; the enumeration
    // cap is a runtime resource bound, never an eligibility refusal.
    const result = deriveSurfaceEligibility(
      mengerMaps,
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      null,
      null,
      null,
      undefined,
      null,
      { level: 1 },
    );
    expect(result.status).toBe("degraded");
    expect(result.kind).toBe("finiteSolid");
  });

  it("refuses a general block whose map carries variations, with the analyzer's reason", () => {
    const varied = sierpinskiTetrahedron().map((t, i) =>
      i === 0
        ? { ...t, variations: [{ type: "swirl" as const, weight: 0.5 }] }
        : t,
    );
    const result = deriveSurfaceEligibility(
      varied,
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      null,
      null,
      null,
      undefined,
      null,
      { level: 1 },
    );
    expect(result.status).toBe("ineligible");
    expect(result.note).toContain("carries variations");
  });

  it("admits the viewer's default system, whose rotated maps the simplicial tree builds", () => {
    const result = deriveSurfaceEligibility(
      defaultTransforms(),
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      null,
      null,
      null,
      undefined,
      null,
      { level: 2 },
    );
    expect(result.status).toBe("degraded");
    expect(result.kind).toBe("finiteSolid");
    // The general block shades every map with its own material.
    expect(result.perMapMaterials).toBe(true);
  });

  it("refuses a general block without WebGPU compute", () => {
    const result = deriveSurfaceEligibility(
      sierpinskiTetrahedron(),
      null,
      NO_SYMMETRY,
      { computeAvailable: false },
      null,
      null,
      null,
      undefined,
      null,
      { level: 1 },
    );
    expect(result.status).toBe("ineligible");
    expect(result.note).toContain("WebGPU compute");
  });

  it("refuses the general block's combination policy like the shaped one", () => {
    const result = deriveSurfaceEligibility(
      sierpinskiTetrahedron(),
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      null,
      null,
      { group: "a3" },
      undefined,
      null,
      { level: 1 },
    );
    expect(result.status).toBe("ineligible");
    expect(result.note).toContain("Space tiling");
  });
});

describe("the chain twist's routing", () => {
  /** The canonical non-contracting Mandelbox chain the escape gate admits. */
  const mboxChain: Transform[] = [
    {
      id: 0,
      position: [0.4, 0.3, 0.2],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      variations: [{ type: "mandelbox", weight: 2 }],
    },
    {
      id: 1,
      position: [0, 0, 0],
      rotation: [0, 0.35, 0],
      scale: [1, 1, 1],
      variations: [{ type: "boxfold", weight: 1.6 }],
    },
  ];

  function derive(
    transforms: Transform[],
    twist: unknown,
    opts: { computeAvailable?: boolean; tiling?: TilingSpec | null } = {},
  ): ReturnType<typeof deriveSurfaceEligibility> {
    return deriveSurfaceEligibility(
      transforms,
      null,
      NO_SYMMETRY,
      { computeAvailable: opts.computeAvailable ?? true },
      null,
      null,
      opts.tiling ?? null,
      undefined,
      null,
      null,
      twist as never,
    );
  }

  it("leaves an absent or trivial twist exactly as before", () => {
    const plain = deriveSurfaceEligibility(mboxChain, null, NO_SYMMETRY, {
      computeAvailable: true,
    });
    const absent = derive(mboxChain, undefined);
    const trivial = derive(mboxChain, {
      rotation: [0, 0, 0],
      offset: [0, 0, 0],
    });
    for (const result of [absent, trivial]) {
      expect(result.status).toBe(plain.status);
      expect(result.kind).toBe(plain.kind);
      expect(result.note).toBe(plain.note);
    }
    expect(plain.kind).toBe("escape");
  });

  it("discloses a live twist on the escape note and refuses tiling beside it", () => {
    const live = derive(mboxChain, { rotation: [0.3, -0.2, 0.1] });
    expect(live.status).toBe("degraded");
    expect(live.kind).toBe("escape");
    expect(live.note).toContain("chain twist");
    const tiled = derive(
      mboxChain,
      { rotation: [0.3, 0, 0] },
      {
        tiling: { group: "a3" },
      },
    );
    expect(tiled.status).toBe("ineligible");
    expect(tiled.note).toContain("Space tiling");
  });

  it("lifts a w-bearing twist on a flat document to the 4D chain, compute-only", () => {
    const lifted = derive(mboxChain, { w: { offset: 0.3 } });
    expect(lifted.kind).toBe("escape4");
    expect(lifted.status).toBe("degraded");
    const withoutCompute = derive(
      mboxChain,
      { w: { offset: 0.3 } },
      {
        computeAvailable: false,
      },
    );
    expect(withoutCompute.status).toBe("ineligible");
    expect(withoutCompute.note).toContain("compute");
  });

  it("refuses a w-bearing twist on a chain the 4D gate refuses (a triplex-power link)", () => {
    const bulbChain: Transform[] = [
      ...mboxChain,
      {
        id: 2,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.4, 0.4, 0.4],
        variations: [{ type: "bulb", weight: 1 }],
      },
    ];
    const result = derive(bulbChain, { w: { offset: 0.3 } });
    expect(result.status).toBe("ineligible");
    expect(result.note).toContain("w extension");
    expect(result.note).toContain("triplex");
  });

  it("discloses the twist on the lone Mandelbulb route once the bulb core applies it", () => {
    const bulb: Transform[] = [
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [{ type: "bulb", weight: 1 }],
      },
    ];
    const result = derive(bulb, { rotation: [0.3, 0, 0] });
    expect(result.status).toBe("degraded");
    expect(result.kind).toBe("bulb");
    expect(result.note).toContain("Mandelbulb");
    expect(result.note).toContain("twist");
  });

  it("still refuses a w-bearing twist on the bulb route (no fourth axis to act on)", () => {
    const bulb: Transform[] = [
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [{ type: "bulb", weight: 1 }],
      },
    ];
    const result = derive(bulb, { rotation: [0.3, 0, 0], w: { offset: 0.2 } });
    expect(result.status).toBe("ineligible");
    expect(result.note).toContain("w extension");
  });

  it("discloses a dormant twist on an IFS route", () => {
    const ifs: Transform[] = [
      {
        id: 0,
        position: [0.5, 0.5, 0.5],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
        variations: [],
      },
      {
        id: 1,
        position: [-0.5, -0.5, 0.5],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
        variations: [],
      },
    ];
    const result = derive(ifs, { rotation: [0.3, 0, 0] });
    expect(result.kind).toBe("ifs");
    expect(result.status).toBe("degraded");
    expect(result.note).toContain("untwisted");
  });

  it("surfaces the resolver's refusal verbatim", () => {
    const result = derive(mboxChain, { rotation: [Number.NaN, 0, 0] });
    expect(result.status).toBe("ineligible");
    expect(result.note).toContain("chain twist refused");
  });

  it("refuses a shape trap beside a live twist", () => {
    const trap = { shape: PEACE_SIGN_SHAPE } as never;
    const result = deriveSurfaceEligibility(
      mboxChain,
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      null,
      trap,
      null,
      undefined,
      null,
      null,
      { rotation: [0.3, 0, 0] },
    );
    expect(result.status).toBe("ineligible");
    expect(result.note).toContain("shape trap");
  });
});

describe("the Menger carve's routing", () => {
  /** The flat placeholder transform system the carve blocks ride (the
   * sphere-inversion presets' own: the transforms render nothing under the
   * block, so their shape is irrelevant to every routing answer here). */
  const placeholder: Transform[] = [
    {
      id: 0,
      position: [0.5, 0.5, 0.5],
      rotation: [0, 0, 0],
      scale: [0.5, 0.5, 0.5],
      variations: [],
    },
    {
      id: 1,
      position: [-0.5, -0.5, 0.5],
      rotation: [0, 0, 0],
      scale: [0.5, 0.5, 0.5],
      variations: [],
    },
  ];

  function derive(
    mengerTwist: unknown,
    opts: {
      computeAvailable?: boolean;
      tiling?: TilingSpec | null;
      chainTwist?: unknown;
      symmetry?: SymmetryParams;
      finalTransform?: Transform | null;
    } = {},
  ): ReturnType<typeof deriveSurfaceEligibility> {
    return deriveSurfaceEligibility(
      placeholder,
      opts.finalTransform ?? null,
      opts.symmetry ?? NO_SYMMETRY,
      { computeAvailable: opts.computeAvailable ?? true },
      null,
      null,
      opts.tiling ?? null,
      undefined,
      null,
      null,
      opts.chainTwist ?? null,
      mengerTwist as never,
    );
  }

  it("routes the reference construction to the 3D carve, naming the different object", () => {
    const result = derive({
      levels: 4,
      rotation: [0, -0.9272952180016122, 0],
    });
    expect(result.kind).toBe("menger");
    expect(result.status).toBe("degraded");
    expect(result.note).toContain("Menger carve render");
    expect(result.note).toContain("rather than an IFS attractor");
  });

  it("routes a w-bearing block to the 4D hyper-Menger and refuses without compute", () => {
    const result = derive({
      levels: 4,
      rotation: [0, -0.9272952180016122, 0],
      w: { rotation: { xw: 0.3 } },
    });
    expect(result.kind).toBe("menger4");
    expect(result.note).toContain("4D hyper-Menger");
    const withoutCompute = derive(
      { levels: 4, w: { offset: 0.2 } },
      { computeAvailable: false },
    );
    expect(withoutCompute.status).toBe("ineligible");
    expect(withoutCompute.note).toContain("compute");
  });

  it("refuses tiling and a shape trap; composes the ground plane (no refusal)", () => {
    const tiled = derive(
      { rotation: [0.3, 0, 0] },
      { tiling: { group: "a3" } },
    );
    expect(tiled.status).toBe("ineligible");
    expect(tiled.note).toContain("Space tiling");
    const trapped = deriveSurfaceEligibility(
      placeholder,
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      null,
      { shape: PEACE_SIGN_SHAPE },
      null,
      undefined,
      null,
      null,
      null,
      { rotation: [0.3, 0, 0] } as never,
    );
    expect(trapped.status).toBe("ineligible");
    expect(trapped.note).toContain("shape trap");
  });

  it("discloses the dormant transform system: kaleidoscope, final lens, finishes", () => {
    const symmetry = { order: 5, plane: "xz" as const, twist: 0 };
    const withSym = derive({ rotation: [0.3, 0, 0] }, { symmetry });
    expect(withSym.note).toContain("kaleidoscope is not read");
    const final = {
      id: 9,
      position: [0, 0, 0] as [number, number, number],
      rotation: [0, 0, 0] as [number, number, number],
      scale: [1, 1, 1] as [number, number, number],
      variations: [],
    };
    const withLens = derive(
      { rotation: [0.3, 0, 0] },
      { finalTransform: final },
    );
    expect(withLens.note).toContain("final transform lens is not read");
  });

  it("discloses a co-present live chain twist as dormant (the carve applies its own)", () => {
    const result = derive(
      { rotation: [0.3, 0, 0] },
      {
        chainTwist: { rotation: [0.5, 0, 0] },
      },
    );
    expect(result.kind).toBe("menger");
    expect(result.note).toContain("chain twist");
    expect(result.note).toContain("its own twist");
  });

  it("surfaces the resolver's refusal verbatim, the block being the subject", () => {
    const result = derive({ levels: 99 });
    expect(result.status).toBe("ineligible");
    expect(result.note).toContain("Menger carve refused");
    const garbage = derive({ rotation: [Number.NaN, 0, 0] });
    expect(garbage.status).toBe("ineligible");
    expect(garbage.note).toContain("finite");
  });

  it("defers to the sphere-inversion block and discloses the co-present carve block dormant", () => {
    const result = deriveSurfaceEligibility(
      placeholder,
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      null,
      null,
      null,
      undefined,
      {
        arrangement: "oct6",
        radiusFraction: 0.9,
        seed: { kind: "ball", size: 0.3 },
      },
      null,
      null,
      { rotation: [0.3, 0, 0] } as never,
    );
    expect(result.kind).toBe("sphereInversion");
    expect(result.note).toContain("Menger-carve block is dormant");
  });
});

describe("the sphairahedron's routing", () => {
  /** The flat placeholder transform system subject blocks ride (the
   * Menger tests' own). */
  const placeholder: Transform[] = [
    {
      id: 0,
      position: [0.5, 0.5, 0.5],
      rotation: [0, 0, 0],
      scale: [0.5, 0.5, 0.5],
      variations: [],
    },
  ];

  function derive(
    sphairahedron: unknown,
    opts: {
      computeAvailable?: boolean;
      tiling?: TilingSpec | null;
      mengerTwist?: unknown;
      symmetry?: SymmetryParams;
      finalTransform?: Transform | null;
      shapeTrap?: { shape: ShapeSpec } | null;
    } = {},
  ): ReturnType<typeof deriveSurfaceEligibility> {
    return deriveSurfaceEligibility(
      placeholder,
      opts.finalTransform ?? null,
      opts.symmetry ?? NO_SYMMETRY,
      { computeAvailable: opts.computeAvailable ?? true },
      null,
      opts.shapeTrap ?? null,
      opts.tiling ?? null,
      undefined,
      null,
      null,
      null,
      opts.mengerTwist ?? null,
      sphairahedron as never,
    );
  }

  it("routes the tetra construction to the 3D kind, naming the different object", () => {
    const result = derive({ family: "tetra333" });
    expect(result.kind).toBe("sphairahedron");
    expect(result.status).toBe("degraded");
    expect(result.note).toContain("Sphairahedron render");
    expect(result.note).toContain("rather than an IFS attractor");
  });

  it("routes the 4D family to sphairahedron4, refuses without compute, and discloses the slab", () => {
    const result = derive({ family: "tetra4" });
    expect(result.kind).toBe("sphairahedron4");
    expect(result.note).toContain("w-slice");
    expect(result.note).toContain("slice thickness is held at zero");
    const withoutCompute = derive(
      { family: "tetra4" },
      { computeAvailable: false },
    );
    expect(withoutCompute.status).toBe("ineligible");
    expect(withoutCompute.note).toContain("compute");
    // A 3D family is untouched by the compute question.
    expect(
      derive({ family: "cube1" }, { computeAvailable: false }).status,
    ).toBe("degraded");
  });

  it("refuses tiling and a shape trap", () => {
    const tiled = derive({ family: "tetra333" }, { tiling: { group: "a3" } });
    expect(tiled.status).toBe("ineligible");
    expect(tiled.note).toContain("Space tiling");
    const trapped = derive(
      { family: "tetra333" },
      {
        shapeTrap: { shape: PEACE_SIGN_SHAPE },
      },
    );
    expect(trapped.status).toBe("ineligible");
    expect(trapped.note).toContain("shape trap");
  });

  it("discloses the dormant transform system: kaleidoscope, final lens, finishes", () => {
    const symmetry = { order: 5, plane: "xz" as const, twist: 0 };
    expect(derive({ family: "tetra333" }, { symmetry }).note).toContain(
      "kaleidoscope is not read",
    );
    const final = {
      id: 9,
      position: [0, 0, 0] as [number, number, number],
      rotation: [0, 0, 0] as [number, number, number],
      scale: [1, 1, 1] as [number, number, number],
      variations: [],
    };
    expect(
      derive({ family: "tetra333" }, { finalTransform: final }).note,
    ).toContain("final transform lens is not read");
  });

  it("routes a co-present Menger-carve block to the carve, disclosing the sphairahedron dormant", () => {
    // The derivation's subject order routes the co-presence to the carve
    // first — the sphairahedron route can never see a menger block.
    const result = derive(
      { family: "tetra333" },
      { mengerTwist: { rotation: [0.3, 0, 0] } },
    );
    expect(result.kind).toBe("menger");
    expect(result.note).toContain(
      "sphairahedron block is dormant here — the Menger carve is the subject",
    );
  });

  it("surfaces the resolver's refusal and the region gate verbatim, the block being the subject", () => {
    const unknownFamily = derive({ family: "cube2" });
    expect(unknownFamily.status).toBe("ineligible");
    expect(unknownFamily.note).toContain("Sphairahedron scene refused");
    // Past the prism's region: the crossing ball named.
    const pastRegion = derive({ family: "prism2", z2: 2.6 });
    expect(pastRegion.status).toBe("ineligible");
    expect(pastRegion.note).toContain("valid region");
  });

  it("discloses the region boundary as the analyzer's degradation, still routed", () => {
    const boundary = derive({ family: "prism2", z2: Math.sqrt(6) });
    expect(boundary.kind).toBe("sphairahedron");
    expect(boundary.status).toBe("degraded");
    expect(boundary.note).toContain("region boundary");
  });

  it("defers to the sphere-inversion block, then to the carve, each disclosing the sphairahedron dormant", () => {
    const underInversion = deriveSurfaceEligibility(
      placeholder,
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      null,
      null,
      null,
      undefined,
      {
        arrangement: "oct6",
        radiusFraction: 0.9,
        seed: { kind: "ball", size: 0.3 },
      },
      null,
      null,
      null,
      { family: "tetra333" },
    );
    expect(underInversion.kind).toBe("sphereInversion");
    expect(underInversion.note).toContain(
      "sphairahedron block is dormant here — the sphere inversion is the subject",
    );
    const underMenger = deriveSurfaceEligibility(
      placeholder,
      null,
      NO_SYMMETRY,
      { computeAvailable: true },
      null,
      null,
      null,
      undefined,
      null,
      null,
      null,
      { rotation: [0.3, 0, 0] } as never,
      { family: "tetra333" },
    );
    expect(underMenger.kind).toBe("menger");
    expect(underMenger.note).toContain(
      "sphairahedron block is dormant here — the Menger carve is the subject",
    );
  });

  it("refuses a balloon session (the union bound composes a heuristic)", () => {
    expect(sphairahedronSessionRefusal({ balloonEcho: true })).toContain(
      "Balloon is not available with a sphairahedron",
    );
    expect(sphairahedronSessionRefusal({ balloonEcho: false })).toBeNull();
  });
});

describe("surfaceComputePreferred", () => {
  /** A document holding `transforms`, every Surface extra off. */
  function docOf(transforms: Transform[]) {
    return { ...initialState(true), transforms };
  }

  it("leaves a plain affine IFS on WebGL", () => {
    const transforms = mengerSponge();

    expect(
      surfaceComputePreferred(
        buildSurfaceDE(transforms),
        docOf(transforms),
        true,
        false,
      ),
    ).toBe(false);
  });

  it("sends a fold system to compute", () => {
    const transforms = mandelboxKifs();

    expect(
      surfaceComputePreferred(
        buildSurfaceDE(transforms),
        docOf(transforms),
        true,
        false,
      ),
    ).toBe(true);
  });

  it("sends a lit scene to compute", () => {
    const transforms = mengerSponge();
    const doc = docOf(transforms);
    doc.surface = { ...doc.surface, lighting: DEFAULT_SURFACE_LIGHTING };

    expect(
      surfaceComputePreferred(buildSurfaceDE(transforms), doc, true, false),
    ).toBe(true);
  });

  it("obeys the ?surfacecompute hatch", () => {
    const transforms = mengerSponge();

    expect(
      surfaceComputePreferred(
        buildSurfaceDE(transforms),
        docOf(transforms),
        true,
        true,
      ),
    ).toBe(true);
  });

  it("never prefers compute where it is unavailable", () => {
    const transforms = mandelboxKifs();

    expect(
      surfaceComputePreferred(
        buildSurfaceDE(transforms),
        docOf(transforms),
        false,
        true,
      ),
    ).toBe(false);
  });
});

describe("Opacity 0 and Surface eligibility", () => {
  const SPHERE: ShapeSpec = {
    parts: [{ primitive: { kind: "sphere", radius: 0.3 }, combine: "union" }],
  };

  for (const dimension of [3, 4] as const) {
    const map = (id: number, patch: Partial<Transform> = {}): Transform => ({
      id,
      position: [0.3 * id - 0.3, 0.2 * id, 0.1],
      rotation: [0.2, 0.1 * id, 0],
      scale: [0.5, 0.5, 0.5],
      ...(dimension === 4 ? { w: { position: 0.1 * id + 0.1 } } : {}),
      ...patch,
    });
    const eligibility = (
      transforms: Transform[],
      band?: { minDepth?: number; maxDepth?: number },
    ) =>
      deriveSurfaceEligibility(
        transforms,
        null,
        NO_SYMMETRY,
        { computeAvailable: true },
        null,
        null,
        null,
        band,
      );
    const kind = dimension === 4 ? "ifs4" : "ifs";
    const hidden = { opacity: 0 };
    const emitter = { emitter: SPHERE };

    it(`keeps the ${dimension}D route while one map is visible`, () => {
      expect(eligibility([map(0), map(1, hidden)]).kind).toBe(kind);
    });

    it(`keeps the ${dimension}D route at the faintest non-zero opacity`, () => {
      expect(
        eligibility([map(0, { opacity: 0.01 }), map(1, hidden)]).kind,
      ).toBe(kind);
    });

    it(`refuses a ${dimension}D document whose every map is hidden, with the reason`, () => {
      const result = eligibility([map(0, hidden), map(1, hidden)]);
      expect(result.status).toBe("ineligible");
      expect(result.note).toMatch(/Opacity 0/);
    });

    it(`does not count an inactive map as a visible ${dimension}D one`, () => {
      expect(eligibility([map(0, { weight: 0 }), map(1, hidden)]).status).toBe(
        "ineligible",
      );
    });

    it.each([
      // [map hidden, emitter hidden, band, drawn]
      [true, false, undefined, true],
      [true, false, { minDepth: 1 }, false],
      [false, true, undefined, true],
      [false, true, { minDepth: 0, maxDepth: 0 }, false],
      [true, true, undefined, false],
    ])(
      `judges a ${dimension}D map (hidden %s) beside a shape (hidden %s) under band %j as drawn: %s`,
      (mapHidden, shapeHidden, band, drawn) => {
        const result = eligibility(
          [
            map(0, mapHidden ? hidden : {}),
            map(1, { ...emitter, ...(shapeHidden ? hidden : {}) }),
          ],
          band,
        );
        expect(result.kind).toBe(drawn ? kind : null);
        if (!drawn) expect(result.note).toMatch(/Opacity 0/);
      },
    );
  }

  it.each([
    [0, true],
    [0.5, true],
    [1, false],
  ])(
    "discloses on an escape-time route that Opacity %s is not read: %s",
    (opacity, disclosed) => {
      const fold: Transform = {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [-1.5, -1.5, -1.5],
        variations: [{ type: "mandelbox", weight: 1 }],
        opacity,
      };
      const result = deriveSurfaceEligibility([fold], null, NO_SYMMETRY, {
        computeAvailable: true,
      });
      expect(result.kind).toBe("escape");
      expect(result.note!.includes(SURFACE_OPACITY_UNREAD)).toBe(disclosed);
    },
  );
});
