import {
  CHAIN_STRIDE_BYTES,
  COLOR_FIXED_POINT_SCALE,
  EMITTER_OVERLAP_ATTEMPTS,
  FLAME_GPU_KERNEL_WGSL,
  HIST_U32_PER_BUCKET,
  KERNEL_VARIATION_INDEX,
  MAX_EMITTER_TRIANGLE_TABLE_BYTES,
  MAX_EMITTER_TRIANGLE_TABLE_FLOATS,
  FlameGpuSlotCapacityError,
  MAX_SLOT_LANES,
  MAX_SLOT_PARAM_FLOATS,
  PARAMS_BYTES,
  SLOT_STRIDE_BYTES,
  WEIGHT_FIXED_POINT_SCALE,
  buildGearTriangleTable,
  buildMeshTriangleTable,
  createGearTableBuilder,
  packChaosRowsTable,
  packGpuChains,
  packGpuColorLUT,
  packGpuParams,
  packGpuSystem,
  planGpuDispatches,
  findSlotCapacityOverflow,
  slotLaneDemand,
  variationLaneParams,
  writeSlotLanes,
} from "./flame-gpu";
import {
  DOWNSAMPLE_PARAMS_BYTES,
  packGpuDownsample,
} from "./flame-gpu-downsample";
import {
  ADAPTIVE_CLASS_U32S,
  ADAPTIVE_PARAMS_BAND_OFFSET_BYTES,
  ADAPTIVE_PARAMS_BYTES,
  FLAME_GPU_ADAPTIVE_WGSL,
  packGpuAdaptive,
} from "./flame-gpu-adaptive";
import {
  convertGpuDisplayHistogram,
  convertGpuHistogram,
} from "./flame-gpu-histogram";
import type { GpuFlameSystemSpec, GpuParamsFields } from "./flame-gpu";
import { FLAME_GPU_KERNEL_4D_WGSL, packGpuSystem4 } from "./flame-gpu-4d";
import { surfaceDeKernelWgsl } from "./surface-de-gpu";
import { composeAffine, rotationMatrixXYZ } from "./affine";
import {
  CHAOS_SUB_ORBIT_POINTS,
  MAX_TRANSFORMS,
  WARMUP_ITERATIONS,
  buildChaosSelection,
  prepareChaosGame,
} from "./chaos-game";
import { transformColors } from "./color";
import {
  OCCUPANCY_TILE,
  adaptiveClassMap,
  adaptiveDownsampleFlame,
  createFlameHistogram,
} from "./flame";
import type { FlameHistogram } from "./flame";
import type { Mat4 } from "./vec";
import { lerpSystem } from "./morph";
import type { MorphSystem } from "./morph";
import { buildPaletteLUT } from "./palette";
import { mulberry32 } from "./rng";
import {
  MESH_ASSET_IDS,
  ingestMeshAsset,
  installCustomMeshAsset,
  meshAsset,
  meshAssetCatalogIndex,
  meshAssetIdAtCatalogIndex,
  uninstallCustomMeshAsset,
  type CustomMeshAssetId,
  type MeshAssetId,
} from "./mesh-shapes";
import { VARIATION_TYPES } from "./types";
import type {
  SymmetryParams,
  Transform,
  Transform4,
  VariationType,
} from "./types";
import {
  GEAR_SHAPE,
  ORBIT_RING_SHAPE,
  PEACE_SIGN_SHAPE,
  prepareShapeSampler,
  shapeSdf,
} from "./shapes";
import type { ShapePrimitive, ShapeSpec } from "./shapes";

type GearPrimitive = Extract<ShapePrimitive, { kind: "gear" }>;

/** Compare a gear's triangle table with the signed distance every other
 * engine samples. `outside` is the share of the triangles' area that lies off
 * the profile; `areaRatio` is the table's total over the profile's own area,
 * integrated on a polar grid over one tooth's sector. Triangles that stay inside and add up to the
 * whole area also cover it, as long as none overlap, so the two numbers
 * together catch filled gaps, dropped corners and double cover. */
function gearTableAgainstProfile(gear: GearPrimitive): {
  outside: number;
  areaRatio: number;
} {
  const spec: ShapeSpec = { parts: [{ primitive: gear, combine: "union" }] };
  const reach = Math.hypot(gear.radius + gear.tooth[0], gear.tooth[1]);
  const inside = (x: number, y: number, slack: number): boolean =>
    shapeSdf(spec, x, y, 0) <= slack * reach;

  const builder = createGearTableBuilder();
  const { offset, triCount, totalArea } = buildGearTriangleTable(gear, builder);
  const { floats } = builder;
  const grid = 8;
  let outsideArea = 0;
  for (let t = 0; t < triCount; t++) {
    const area = floats[offset + t] - (t === 0 ? 0 : floats[offset + t - 1]);
    const v = floats.slice(
      offset + triCount + t * 6,
      offset + triCount + t * 6 + 6,
    );
    let misses = 0;
    for (let i = 0; i < grid; i++) {
      for (let j = 0; j < grid; j++) {
        // The kernel's own sqrt-barycentric map, at stratified draws.
        const su = Math.sqrt((i + 0.5) / grid);
        const u2 = (j + 0.5) / grid;
        const [a, b, c] = [1 - su, (1 - u2) * su, u2 * su];
        const x = v[0] * a + v[2] * b + v[4] * c;
        const y = v[1] * a + v[3] * b + v[5] * c;
        if (!inside(x, y, 1e-9)) misses++;
      }
    }
    outsideArea += (area * misses) / (grid * grid);
  }

  const radial = 4000;
  const angular = 180;
  const sector = (2 * Math.PI) / gear.teeth;
  let profileArea = 0;
  for (let i = 0; i < radial; i++) {
    const r = ((i + 0.5) / radial) * reach;
    for (let j = 0; j < angular; j++) {
      const theta = ((j + 0.5) / angular) * sector;
      if (inside(r * Math.cos(theta), r * Math.sin(theta), 0)) profileArea += r;
    }
  }
  profileArea *= (reach / radial) * ((2 * Math.PI) / angular); // all sectors.
  return {
    outside: outsideArea / totalArea,
    areaRatio: totalArea / profileArea,
  };
}

function meshEmitterShape(meshId: MeshAssetId, posed = false): ShapeSpec {
  return {
    parts: [
      {
        primitive: { kind: "mesh", meshId },
        combine: "union",
        ...(posed
          ? {
              pose: {
                offset: [0.1, -0.2, 0.3] as [number, number, number],
                rotate: [0.2, -0.1, 0.4] as [number, number, number],
                scale: 2,
              },
            }
          : {}),
      },
    ],
  };
}

/** Independent expectation for binding 7's mesh region: the prepared area
 * CDF followed by every indexed triangle expanded to three vec3f vertices. */
function expectedMeshTriangleTable(meshId: MeshAssetId): number[] {
  const asset = meshAsset(meshId);
  return [
    ...Array.from(asset.triangleCumulativeAreas, Math.fround),
    ...asset.triangles.flatMap((triangle) =>
      triangle.flatMap((vertex) =>
        Array.from(asset.vertices[vertex], Math.fround),
      ),
    ),
  ];
}

const CUSTOM_TETRA_ID_3D: CustomMeshAssetId = `mesh-sha256-${"a".repeat(64)}`;

function installCustomTetra3d(): void {
  installCustomMeshAsset(
    ingestMeshAsset(
      CUSTOM_TETRA_ID_3D,
      [
        [0, 0, 0],
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      [
        [0, 2, 1],
        [0, 1, 3],
        [0, 3, 2],
        [1, 2, 3],
      ],
      "GPU table test tetra",
    ),
  );
}

function makeTransforms(count: number): Transform[] {
  return Array.from({ length: count }, (_, id) => ({
    id,
    position: [0.5, 0.5, 0.5],
    rotation: [0, 0, 0],
    scale: [0.5, 0.5, 0.5],
  }));
}

/** Default spec for tests that don't care about the specific system —
 * override just the field under test. */
function baseSpec(
  overrides: Partial<GpuFlameSystemSpec> = {},
): GpuFlameSystemSpec {
  return {
    transforms: makeTransforms(2),
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    palette: "legacy",
    ...overrides,
  };
}

// Slot element offsets (4-byte units), restated directly from flame-gpu.ts's
// byte-layout doc comment (byte offset / 4) — independent of that module's
// own (private) offset constants, so a mistake in the implementation could
// not coincidentally agree with a matching mistake here.
const F32_PER_SLOT = SLOT_STRIDE_BYTES / 4; // 376
const ROW_X = 0; // byte 0
const ROW_Y = 4; // byte 16
const ROW_Z = 8; // byte 32
const POST_X = 12; // byte 48
const POST_Y = 16; // byte 64
const POST_Z = 20; // byte 80
// The LEGACY per-type lanes — frozen, written zero, never read.
const LEGACY_VAR_WEIGHTS = 24; // byte 96, array<vec4f, 5>
const LEGACY_VAR_COUNT = 64; // byte 256
const HAS_POST = 65; // byte 260
const CUM_WEIGHT = 66; // byte 264
const COLOR_INDEX = 67; // byte 268
const COLOR_SPEED = 68; // byte 272
const PLOT_HIDE = 69; // byte 276, the first trailing pad word
const LEGACY_FOLD_RADII = 72; // byte 288, array<vec4f, 3>
const LEGACY_VAR_PARAMS = 280; // byte 1120, array<vec4f, 3>
const LEGACY_VAR_TYPES_EXTRA_END = 308; // byte 1232, end of varTypesExtra
// The sparse lane block, appended at byte 1232.
const VAR_COUNT = 308; // byte 1232, laneCount (+ preBlurWeight, +2 pad)
const VAR_WEIGHTS = 312; // byte 1248, array<vec4f, 4>
const VAR_TYPES = 328; // byte 1312, array<vec4u, 4> — type | paramOffset << 16
const PARAM_POOL = 344; // byte 1376, array<vec4f, 8>
/** A lane code: the kernel case index low, its first pool float high. */
const laneCode = (type: number, paramOffset: number): number =>
  type | (paramOffset << 16);

describe("packGpuSystem validation", () => {
  it("rejects systems with more than MAX_TRANSFORMS transforms, matching prepareChaosGame's message", () => {
    const tooMany = makeTransforms(MAX_TRANSFORMS + 1);
    expect(() => packGpuSystem(baseSpec({ transforms: tooMany }))).toThrow(
      RangeError,
    );
    expect(() => packGpuSystem(baseSpec({ transforms: tooMany }))).toThrow(
      `IFS supports at most ${MAX_TRANSFORMS} transforms, got ${tooMany.length}`,
    );
  });

  it("rejects a transform with more active variations than MAX_SLOT_LANES", () => {
    const transforms = makeTransforms(1).map((t) => ({
      ...t,
      variations: Array.from({ length: MAX_SLOT_LANES + 1 }, () => ({
        type: "linear" as const,
        weight: 1,
      })),
    }));
    expect(() => packGpuSystem(baseSpec({ transforms }))).toThrow(
      FlameGpuSlotCapacityError,
    );
  });

  it("rejects a transform whose parameters overflow the pool even within the lane count", () => {
    // Nine PDJ entries: 9 lanes (fits) but 36 pool floats (does not).
    const transforms = makeTransforms(1).map((t) => ({
      ...t,
      variations: Array.from({ length: 9 }, () => ({
        type: "pdj" as const,
        weight: 1,
      })),
    }));
    expect(() => packGpuSystem(baseSpec({ transforms }))).toThrow(
      FlameGpuSlotCapacityError,
    );
  });

  it("packs a morph between two disjoint corpus-maximum transforms", () => {
    // The measured Electric Sheep maximum is 7 active variations on one
    // xform; `morph.ts` folds a TYPE union, so the widest sample between
    // two such transforms with no type in common is 14 lanes.
    const side = (types: readonly VariationType[]): MorphSystem => ({
      transforms: makeTransforms(1).map((t) => ({
        ...t,
        variations: types.map((type) => ({ type, weight: 1 })),
      })),
      finalTransform: null,
      symmetry: { order: 1, plane: "xz" },
    });
    const mid = lerpSystem(
      side(VARIATION_TYPES.slice(0, 7)),
      side(VARIATION_TYPES.slice(7, 14)),
      0.5,
    );

    const packed = packGpuSystem(baseSpec({ transforms: mid.transforms }));
    expect(new Uint32Array(packed.slots)[VAR_COUNT]).toBe(14);
  });
});

describe("findSlotCapacityOverflow", () => {
  it("returns null when every list fits", () => {
    expect(
      findSlotCapacityOverflow([
        undefined,
        [{ type: "pdj", weight: 1 }],
        [{ type: "linear", weight: 1 }],
      ]),
    ).toBeNull();
  });

  it("names the first list past the lane count, with its demand", () => {
    const wide = Array.from({ length: MAX_SLOT_LANES + 2 }, () => ({
      type: "linear" as const,
      weight: 1,
    }));
    expect(
      findSlotCapacityOverflow([[{ type: "linear", weight: 1 }], wide]),
    ).toEqual({ index: 1, lanes: MAX_SLOT_LANES + 2, paramFloats: 0 });
  });

  it("counts only active entries, as the packer does", () => {
    const list = [
      ...Array.from({ length: MAX_SLOT_LANES }, () => ({
        type: "linear" as const,
        weight: 1,
      })),
      { type: "pdj" as const, weight: 0 },
    ];
    expect(slotLaneDemand(list)).toEqual({
      lanes: MAX_SLOT_LANES,
      paramFloats: 0,
    });
    expect(findSlotCapacityOverflow([list])).toBeNull();
  });
});

describe("packGpuSystem slot layout (byte-layout pinning)", () => {
  it("appends the 272-byte sparse lane block after the complete 1232-byte legacy Slot", () => {
    expect(VAR_COUNT * 4).toBe(1232);
    expect(VAR_WEIGHTS * 4).toBe(1248);
    expect(VAR_TYPES * 4).toBe(1312);
    expect(PARAM_POOL * 4).toBe(1376);
    expect((PARAM_POOL + MAX_SLOT_PARAM_FLOATS) * 4).toBe(SLOT_STRIDE_BYTES);
    expect(SLOT_STRIDE_BYTES).toBe(1504);
  });

  it("writes every legacy per-type field zero, so no old offset carries a live value", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.4, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [
          { type: "mandelbox", weight: 1, fixedRadius: 1.5 },
          { type: "julian", weight: 1, julianPower: 3 },
          { type: "pdj", weight: 1, pdjA: 2 },
          { type: "rings", weight: 1 },
        ],
      },
    ];
    const f32 = new Float32Array(packGpuSystem(baseSpec({ transforms })).slots);
    expect(
      Array.from(f32.slice(LEGACY_VAR_WEIGHTS, LEGACY_VAR_COUNT + 1)),
    ).toEqual(new Array(LEGACY_VAR_COUNT + 1 - LEGACY_VAR_WEIGHTS).fill(0));
    expect(
      Array.from(f32.slice(LEGACY_FOLD_RADII, LEGACY_FOLD_RADII + 12)),
    ).toEqual(new Array(12).fill(0));
    expect(
      Array.from(f32.slice(LEGACY_VAR_PARAMS, LEGACY_VAR_TYPES_EXTRA_END)),
    ).toEqual(
      new Array(LEGACY_VAR_TYPES_EXTRA_END - LEGACY_VAR_PARAMS).fill(0),
    );
  });

  // Zero rotation + a distinct diagonal scale per axis, so each affine row's
  // expected numbers are obvious by eye (m = diag(scale)) rather than
  // needing composeAffine's trig to cross-check. Base 0 is pure affine; base
  // 1 carries 5 variations (crossing the array<vec4,3> boundary at lane 4),
  // and the final transform carries its own, smaller list.
  const LAYOUT_TRANSFORMS: Transform[] = [
    {
      id: 0,
      position: [0.1, 0.2, 0.3],
      rotation: [0, 0, 0],
      scale: [2, 3, 4],
      weight: 3,
    },
    {
      id: 1,
      position: [-0.4, -0.5, -0.6],
      rotation: [0, 0, 0],
      scale: [5, 6, 7],
      weight: 1,
      variations: [
        { type: "sinusoidal", weight: 1.5 },
        { type: "spherical", weight: 0.5 },
        { type: "swirl", weight: 2 },
        { type: "horseshoe", weight: 0.25 },
        { type: "polar", weight: 4 },
      ],
    },
  ];
  const LAYOUT_FINAL: Transform = {
    id: 2,
    position: [0.7, 0.8, 0.9],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    variations: [
      { type: "linear", weight: 1 },
      { type: "heart", weight: 0.3 },
    ],
  };

  function layoutSpec(): GpuFlameSystemSpec {
    return {
      transforms: LAYOUT_TRANSFORMS,
      finalTransform: LAYOUT_FINAL,
      symmetry: { order: 2, plane: "xz" },
      palette: "legacy",
    };
  }

  it("expands to order * baseTransformCount slots (2 * 2 = 4), plus one final slot", () => {
    const packed = packGpuSystem(layoutSpec());
    expect(packed.transformCount).toBe(4);
    expect(packed.baseTransformCount).toBe(2);
    expect(packed.slots.byteLength).toBe(5 * SLOT_STRIDE_BYTES);
  });

  it("writes each expanded slot's affine rows from its BASE transform, with the post-rotation kept separate", () => {
    const packed = packGpuSystem(layoutSpec());
    const f32 = new Float32Array(packed.slots);

    // Slots 0 (k=0) and 2 (k=1) both come from base transform 0 — copy 1's
    // rotation is NEVER baked into the affine rows, only into its post rows
    // (see the next test), so both slots' affine rows are identical.
    for (const slot of [0, 2]) {
      const base = slot * F32_PER_SLOT;
      expect(f32[base + ROW_X]).toBe(2);
      // toBeCloseTo, not toBe: rotationMatrixXYZ(0,0,0)'s off-diagonal terms
      // (e.g. -cos(0)*sin(0)) are IEEE -0, not +0 — a real sign-of-zero
      // quirk of that (authoritative, unmodified) function, not a defect
      // here. toBe uses Object.is, which treats -0 and 0 as different.
      expect(f32[base + ROW_X + 1]).toBeCloseTo(0, 6);
      expect(f32[base + ROW_X + 2]).toBeCloseTo(0, 6);
      expect(f32[base + ROW_X + 3]).toBeCloseTo(0.1, 6);
      expect(f32[base + ROW_Y]).toBeCloseTo(0, 6);
      expect(f32[base + ROW_Y + 1]).toBe(3);
      expect(f32[base + ROW_Y + 3]).toBeCloseTo(0.2, 6);
      expect(f32[base + ROW_Z + 2]).toBe(4);
      expect(f32[base + ROW_Z + 3]).toBeCloseTo(0.3, 6);
    }

    for (const slot of [1, 3]) {
      const base = slot * F32_PER_SLOT;
      expect(f32[base + ROW_X]).toBe(5);
      expect(f32[base + ROW_X + 3]).toBeCloseTo(-0.4, 6);
      expect(f32[base + ROW_Y + 1]).toBe(6);
      expect(f32[base + ROW_Y + 3]).toBeCloseTo(-0.5, 6);
      expect(f32[base + ROW_Z + 2]).toBe(7);
      expect(f32[base + ROW_Z + 3]).toBeCloseTo(-0.6, 6);
    }
  });

  it("sets hasPost and the post rows only for the rotated copy (k > 0)", () => {
    const packed = packGpuSystem(layoutSpec());
    const f32 = new Float32Array(packed.slots);
    const u32 = new Uint32Array(packed.slots);

    // Copy 0 (slots 0, 1) is never rotated — hasPost and the post rows stay
    // at the ArrayBuffer's zero default, mirroring prepareChaosGame's null.
    for (const slot of [0, 1]) {
      const base = slot * F32_PER_SLOT;
      expect(u32[base + HAS_POST]).toBe(0);
      expect(f32[base + POST_X]).toBe(0);
      expect(f32[base + POST_Y]).toBe(0);
      expect(f32[base + POST_Z]).toBe(0);
    }

    // Copy 1 (slots 2, 3) rotates by 2π * 1 / 2 = π about y.
    const r = rotationMatrixXYZ(0, Math.PI, 0);
    for (const slot of [2, 3]) {
      const base = slot * F32_PER_SLOT;
      expect(u32[base + HAS_POST]).toBe(1);
      expect(f32[base + POST_X]).toBeCloseTo(r[0], 6);
      expect(f32[base + POST_X + 1]).toBeCloseTo(r[1], 6);
      expect(f32[base + POST_X + 2]).toBeCloseTo(r[2], 6);
      expect(f32[base + POST_Y]).toBeCloseTo(r[3], 6);
      expect(f32[base + POST_Y + 1]).toBeCloseTo(r[4], 6);
      expect(f32[base + POST_Y + 2]).toBeCloseTo(r[5], 6);
      expect(f32[base + POST_Z]).toBeCloseTo(r[6], 6);
      expect(f32[base + POST_Z + 1]).toBeCloseTo(r[7], 6);
      expect(f32[base + POST_Z + 2]).toBeCloseTo(r[8], 6);
    }
  });

  it("writes varCount and the type/weight lanes, including a lane beyond index 3 (array<vec4,3>'s second vec4)", () => {
    const packed = packGpuSystem(layoutSpec());
    const f32 = new Float32Array(packed.slots);
    const u32 = new Uint32Array(packed.slots);

    // Base transform 0 has no variations.
    for (const slot of [0, 2]) {
      expect(u32[slot * F32_PER_SLOT + VAR_COUNT]).toBe(0);
    }

    // Base transform 1's 5 variations; both its copies (slots 1 and 3) carry
    // the identical list, each independently re-derived.
    const expectedTypes = [
      KERNEL_VARIATION_INDEX.sinusoidal,
      KERNEL_VARIATION_INDEX.spherical,
      KERNEL_VARIATION_INDEX.swirl,
      KERNEL_VARIATION_INDEX.horseshoe,
      KERNEL_VARIATION_INDEX.polar,
    ];
    const expectedWeights = [1.5, 0.5, 2, 0.25, 4];
    for (const slot of [1, 3]) {
      const base = slot * F32_PER_SLOT;
      expect(u32[base + VAR_COUNT]).toBe(5);
      for (let v = 0; v < 5; v++) {
        expect(u32[base + VAR_TYPES + v]).toBe(expectedTypes[v]);
        expect(f32[base + VAR_WEIGHTS + v]).toBeCloseTo(expectedWeights[v], 6);
      }
    }
  });

  it("places the final transform's slot at index transformCount, with its own affine/variations and hasPost 0", () => {
    const packed = packGpuSystem(layoutSpec());
    const f32 = new Float32Array(packed.slots);
    const u32 = new Uint32Array(packed.slots);
    const base = packed.transformCount * F32_PER_SLOT;

    expect(base).toBe(4 * F32_PER_SLOT);
    expect(f32[base + ROW_X]).toBe(1);
    expect(f32[base + ROW_X + 3]).toBeCloseTo(0.7, 6);
    expect(f32[base + ROW_Y + 1]).toBe(1);
    expect(f32[base + ROW_Y + 3]).toBeCloseTo(0.8, 6);
    expect(f32[base + ROW_Z + 2]).toBe(1);
    expect(f32[base + ROW_Z + 3]).toBeCloseTo(0.9, 6);
    expect(u32[base + HAS_POST]).toBe(0);

    expect(u32[base + VAR_COUNT]).toBe(2);
    expect(u32[base + VAR_TYPES]).toBe(KERNEL_VARIATION_INDEX.linear);
    expect(u32[base + VAR_TYPES + 1]).toBe(KERNEL_VARIATION_INDEX.heart);
    expect(f32[base + VAR_WEIGHTS]).toBeCloseTo(1, 6);
    expect(f32[base + VAR_WEIGHTS + 1]).toBeCloseTo(0.3, 6);
  });

  it("accumulates cumWeight as the running sum over expanded slots, in copy-major order (weights 3,1,3,1)", () => {
    const packed = packGpuSystem(layoutSpec());
    const f32 = new Float32Array(packed.slots);
    const expectedCum = [3, 4, 7, 8];
    for (let s = 0; s < 4; s++) {
      expect(f32[s * F32_PER_SLOT + CUM_WEIGHT]).toBeCloseTo(expectedCum[s], 6);
    }
    expect(packed.totalWeight).toBe(8);
    expect(packed.weighted).toBe(true);
  });

  it("leaves the final slot zeroed and hasFinal false when no final transform is given", () => {
    const packed = packGpuSystem(baseSpec());
    expect(packed.hasFinal).toBe(false);
    const f32 = new Float32Array(packed.slots);
    const u32 = new Uint32Array(packed.slots);
    const base = packed.transformCount * F32_PER_SLOT;
    for (let e = 0; e < F32_PER_SLOT; e++) {
      expect(f32[base + e]).toBe(0);
    }
    expect(u32[base + VAR_COUNT]).toBe(0);
  });
});

describe("packGpuSystem variation filtering", () => {
  it("drops non-finite/zero-weight variations (composeVariations' rule) and compacts survivors in original order", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [
          { type: "sinusoidal", weight: 1 },
          { type: "linear", weight: 0 }, // dropped: zero weight.
          { type: "spherical", weight: NaN }, // dropped: non-finite.
          { type: "swirl", weight: 3 },
        ],
      },
    ];
    const packed = packGpuSystem(baseSpec({ transforms }));
    const u32 = new Uint32Array(packed.slots);
    const f32 = new Float32Array(packed.slots);
    expect(u32[VAR_COUNT]).toBe(2);
    expect(u32[VAR_TYPES]).toBe(KERNEL_VARIATION_INDEX.sinusoidal);
    expect(u32[VAR_TYPES + 1]).toBe(KERNEL_VARIATION_INDEX.swirl);
    expect(f32[VAR_WEIGHTS]).toBe(1);
    expect(f32[VAR_WEIGHTS + 1]).toBe(3);
  });

  it("fills all MAX_SLOT_LANES lanes, each parameterized lane addressing its own pool slice", () => {
    // The first 16 types: three folds (3 floats each) among parameterless
    // warps, so lanes 12/13/14 sit at pool offsets 0/3/6 and lane 15 at 9.
    const variations = VARIATION_TYPES.slice(0, MAX_SLOT_LANES).map(
      (type, index) => ({ type, weight: index + 0.25 }),
    );
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations,
      },
    ];
    const packed = packGpuSystem(baseSpec({ transforms }));
    const f32 = new Float32Array(packed.slots);
    const u32 = new Uint32Array(packed.slots);
    expect(u32[VAR_COUNT]).toBe(MAX_SLOT_LANES);
    const offsets = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 6, 9];
    for (let v = 0; v < MAX_SLOT_LANES; v++) {
      expect(f32[VAR_WEIGHTS + v]).toBe(Math.fround(v + 0.25));
      expect(u32[VAR_TYPES + v]).toBe(laneCode(v, offsets[v]));
    }
    expect(Array.from(f32.slice(PARAM_POOL, PARAM_POOL + 10))).toEqual([
      0.25, 1, 1, 0.25, 1, 1, 0.25, 1, 1, 0,
    ]);
  });
});

describe("packGpuSystem fold radii", () => {
  it("packs each fold lane's own authored lengths, SQUARED for the sphere pair, into its pool slice", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [
          { type: "boxfold", weight: 1, boxLimit: 3 },
          {
            type: "mandelbox",
            weight: 1,
            minRadius: 0.25,
            fixedRadius: 1.5,
            boxLimit: 0.75,
          },
        ],
      },
    ];
    const packed = packGpuSystem(baseSpec({ transforms }));
    const f32 = new Float32Array(packed.slots);
    const u32 = new Uint32Array(packed.slots);
    expect(u32[VAR_TYPES]).toBe(laneCode(KERNEL_VARIATION_INDEX.boxfold, 0));
    expect(u32[VAR_TYPES + 1]).toBe(
      laneCode(KERNEL_VARIATION_INDEX.mandelbox, 3),
    );
    // boxfold: only the wall means anything, and the absent sphere pair
    // resolves to the classic 0.5/1 (squared, 0.25/1); mandelbox: all three
    // authored, the sphere pair squared.
    expect(Array.from(f32.slice(PARAM_POOL, PARAM_POOL + 7))).toEqual([
      0.25, 1, 3, 0.0625, 2.25, 0.75, 0,
    ]);
  });

  it("packs the classic set for a fold that authored none of them, so an old document reaches the kernel unmoved", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [{ type: "spherefold", weight: 1 }],
      },
    ];
    const f32 = new Float32Array(packGpuSystem(baseSpec({ transforms })).slots);
    expect(Array.from(f32.slice(PARAM_POOL, PARAM_POOL + 3))).toEqual([
      0.25, 1, 1,
    ]);
  });

  it("replicates a base map's lengths into every kaleidoscope copy, like the color pair and cumWeight", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [{ type: "mandelbox", weight: 1, fixedRadius: 1.5 }],
      },
    ];
    const packed = packGpuSystem(
      baseSpec({ transforms, symmetry: { order: 3, plane: "xz" } }),
    );
    const f32 = new Float32Array(packed.slots);
    expect(packed.transformCount).toBe(3);
    for (let s = 0; s < 3; s++) {
      const pool = s * F32_PER_SLOT + PARAM_POOL;
      expect(Array.from(f32.slice(pool, pool + 3))).toEqual([0.25, 2.25, 1]);
    }
  });
});

describe("packGpuSystem parametric variation params", () => {
  it("packs each julia type's resolved power/dist into its lane's slice, unsquared", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [
          { type: "julian", weight: 1, julianPower: 3, julianDist: 1.5 },
          {
            type: "juliascope",
            weight: 1,
            juliascopePower: -2,
            juliascopeDist: 0,
          },
        ],
      },
    ];
    const packed = packGpuSystem(baseSpec({ transforms }));
    const f32 = new Float32Array(packed.slots);
    const u32 = new Uint32Array(packed.slots);
    expect(u32[VAR_TYPES + 1]).toBe(
      laneCode(KERNEL_VARIATION_INDEX.juliascope, 2),
    );
    // julian's authored (3, 1.5) kept as-is (NOT squared — that is the
    // sphere pair's form); juliascope's negative power and deliberate dist 0
    // (a unit ring) both survive the resolver.
    expect(Array.from(f32.slice(PARAM_POOL, PARAM_POOL + 5))).toEqual([
      3, 1.5, -2, 0, 0,
    ]);
  });

  it("packs curl's resolved coefficients, and the classic set for absent params", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [
          { type: "curl", weight: 1, curlC1: 0.5, curlC2: -1.25 },
          { type: "julian", weight: 1 },
        ],
      },
    ];
    const f32 = new Float32Array(packGpuSystem(baseSpec({ transforms })).slots);
    expect(Array.from(f32.slice(PARAM_POOL, PARAM_POOL + 4))).toEqual([
      0.5, -1.25, 1, 1,
    ]);
  });

  it("replicates a base map's parameters into every kaleidoscope copy, like the fold lanes", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [{ type: "juliascope", weight: 1, juliascopePower: 5 }],
      },
    ];
    const packed = packGpuSystem(
      baseSpec({ transforms, symmetry: { order: 3, plane: "xz" } }),
    );
    const f32 = new Float32Array(packed.slots);
    for (let s = 0; s < 3; s++) {
      const pool = s * F32_PER_SLOT + PARAM_POOL;
      expect(Array.from(f32.slice(pool, pool + 2))).toEqual([5, 1]);
    }
  });

  it("resolves an out-of-domain power to the classic value, not the authored one", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [{ type: "julian", weight: 1, julianPower: 0 }],
      },
    ];
    const f32 = new Float32Array(packGpuSystem(baseSpec({ transforms })).slots);
    // Power 0 is degenerate (the angle division explodes); the resolver's
    // floor falls back to the classic 1, and the POOL carries the resolved
    // value so the kernel never sees a zero divisor.
    expect(Array.from(f32.slice(PARAM_POOL, PARAM_POOL + 2))).toEqual([1, 1]);
  });

  it("packs bipolar's shift and PDJ's a/b/c/d into consecutive lane slices", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.4, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [
          { type: "bipolar", weight: 1, bipolarShift: 0.375 },
          {
            type: "pdj",
            weight: 1,
            pdjA: 1.25,
            pdjB: -0.5,
            pdjC: 2,
            pdjD: -3,
          },
        ],
      },
    ];
    const packed = packGpuSystem(baseSpec({ transforms }));
    const f32 = new Float32Array(packed.slots);
    const u32 = new Uint32Array(packed.slots);
    expect(u32[VAR_TYPES]).toBe(laneCode(KERNEL_VARIATION_INDEX.bipolar, 0));
    expect(u32[VAR_TYPES + 1]).toBe(laneCode(KERNEL_VARIATION_INDEX.pdj, 1));
    expect(Array.from(f32.slice(PARAM_POOL, PARAM_POOL + 6))).toEqual([
      0.375, 1.25, -0.5, 2, -3, 0,
    ]);
  });

  it("packs a repeated type's two parameter tuples per LANE, as composeVariations resolves each entry", () => {
    // The type-indexed wire this replaced held ONE julian tuple per slot;
    // per-lane slices carry both, with a parameterless lane between them
    // taking no pool space.
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [
          { type: "julian", weight: 0.5, julianPower: 3, julianDist: 1.5 },
          { type: "linear", weight: 0.25 },
          { type: "julian", weight: 0.5, julianPower: -5, julianDist: 0.5 },
        ],
      },
    ];
    const packed = packGpuSystem(baseSpec({ transforms }));
    const f32 = new Float32Array(packed.slots);
    const u32 = new Uint32Array(packed.slots);
    expect(Array.from(u32.slice(VAR_TYPES, VAR_TYPES + 3))).toEqual([
      laneCode(KERNEL_VARIATION_INDEX.julian, 0),
      laneCode(KERNEL_VARIATION_INDEX.linear, 2),
      laneCode(KERNEL_VARIATION_INDEX.julian, 2),
    ]);
    expect(Array.from(f32.slice(PARAM_POOL, PARAM_POOL + 4))).toEqual([
      3, 1.5, -5, 0.5,
    ]);
  });
});

describe("pre_blur's slot stage", () => {
  it("lifts pre_blur out of the lanes into the lane block's first pad word", () => {
    const buf = new ArrayBuffer(
      4 * (4 + 2 * MAX_SLOT_LANES + MAX_SLOT_PARAM_FLOATS),
    );
    const f32 = new Float32Array(buf);
    const u32 = new Uint32Array(buf);
    writeSlotLanes(f32, u32, 0, [
      { type: "linear", weight: 0.75 },
      { type: "pre_blur", weight: 0.5 },
      { type: "pre_blur", weight: 0.25 },
    ]);
    expect(u32[0]).toBe(1); // laneCount: linear only
    expect(f32[1]).toBe(0.75); // preBlurWeight, repeated entries added
    expect(f32[4]).toBe(0.75); // the linear lane's weight
    expect(u32[4 + MAX_SLOT_LANES]).toBe(KERNEL_VARIATION_INDEX.linear);
  });

  it("leaves the pad word zero when no pre_blur is present, byte for byte", () => {
    const buf = new ArrayBuffer(
      4 * (4 + 2 * MAX_SLOT_LANES + MAX_SLOT_PARAM_FLOATS),
    );
    const f32 = new Float32Array(buf);
    writeSlotLanes(f32, new Uint32Array(buf), 0, [
      { type: "swirl", weight: 1 },
    ]);
    expect(f32[1]).toBe(0);
  });

  it("charges pre_blur no lane and no pool float", () => {
    expect(
      slotLaneDemand([
        { type: "pre_blur", weight: 2 },
        { type: "ngon", weight: 1 },
      ]),
    ).toEqual({ lanes: 1, paramFloats: 4 });
  });

  it("names preBlurWeight where both kernels' lane blocks had their first pad", () => {
    for (const wgsl of [FLAME_GPU_KERNEL_WGSL, FLAME_GPU_KERNEL_4D_WGSL]) {
      expect(wgsl).toMatch(
        /laneCount: u32,\n(\s*\/\/.*\n)*\s*preBlurWeight: f32,\n\s*_lanePad1: u32,/,
      );
    }
  });
});

describe("variationLaneParams", () => {
  it("gives every parameterless type an empty tuple and each parameterized type its kernel arity", () => {
    const arity: Partial<Record<VariationType, number>> = {
      boxfold: 3,
      spherefold: 3,
      mandelbox: 3,
      julian: 2,
      juliascope: 2,
      curl: 2,
      bipolar: 1,
      pdj: 4,
      rectangles: 2,
      rings2: 1,
      radial_blur: 2,
      perspective: 3,
      super_shape: 6,
      parabola: 2,
      waves2: 4,
      disc2: 3,
      flower: 2,
      blob: 3,
      ngon: 4,
      fan2: 2,
      pie: 3,
      conic: 2,
      split: 2,
      bent2: 2,
      wedge_sph: 4,
      cell: 1,
      escher: 1,
      modulus: 2,
      splits: 2,
      stripes: 2,
      whorl: 2,
      flux: 1,
      cpow: 3,
      curve: 4,
      lazysusan: 5,
      oscilloscope: 4,
      popcorn2: 3,
      separation: 4,
      wedge: 4,
      wedge_julia: 4,
      auger: 4,
      mobius: 8,
    };
    for (const type of VARIATION_TYPES) {
      expect(variationLaneParams({ type, weight: 1 })).toHaveLength(
        arity[type] ?? 0,
      );
    }
  });
});

describe("packGpuSystem fold radii kernel reads", () => {
  it("packs batch 9's tuples raw, absent ones as flam3's initializer", () => {
    expect(variationLaneParams({ type: "cell", weight: 1 })).toEqual([1]);
    expect(variationLaneParams({ type: "modulus", weight: 1 })).toEqual([0, 0]);
    expect(
      variationLaneParams({
        type: "whorl",
        weight: 1,
        whorlInside: 0.25,
        whorlOutside: -0.5,
      }),
    ).toEqual([0.25, -0.5]);
    expect(
      variationLaneParams({ type: "stripes", weight: 1, stripesWarp: 2 }),
    ).toEqual([0, 2]);
  });

  it("packs batch 6's absent parameters as flam3's initializer, never zeros", () => {
    expect(variationLaneParams({ type: "bent2", weight: 1 })).toEqual([1, 1]);
    expect(variationLaneParams({ type: "wedge_sph", weight: 1 })).toEqual([
      0, 0, 1, 0,
    ]);
    expect(
      variationLaneParams({
        type: "wedge_sph",
        weight: 1,
        wedgeSphAngle: 0.7,
        wedgeSphHole: 0.1,
        wedgeSphCount: 3,
        wedgeSphSwirl: 0.2,
      }),
    ).toEqual([0.7, 0.1, 3, 0.2]);
  });

  it("reads every lane and its parameters off the sparse block rather than the classic literals", () => {
    expect(FLAME_GPU_KERNEL_WGSL).toContain("laneWeights: array<vec4f, 4>");
    expect(FLAME_GPU_KERNEL_WGSL).toContain("laneTypes: array<vec4u, 4>");
    expect(FLAME_GPU_KERNEL_WGSL).toContain("paramPool: array<vec4f, 8>");
    expect(FLAME_GPU_KERNEL_WGSL).toContain(
      "applyVariation(code & 0xFFFFu, a, rng, slotIdx, code >> 16u, ringsDx, w)",
    );
    // The legacy per-type fields stay declared (frozen offsets) but unread.
    expect(FLAME_GPU_KERNEL_WGSL).toContain("foldRadii: array<vec4f, 3>");
    expect(FLAME_GPU_KERNEL_WGSL).not.toContain("slots[slotIdx].foldRadii");
    expect(FLAME_GPU_KERNEL_WGSL).not.toContain("slots[slotIdx].varParams");
    expect(FLAME_GPU_KERNEL_WGSL).not.toContain("slots[slotIdx].varWeights");
    expect(FLAME_GPU_KERNEL_WGSL).not.toContain("clamp(dot(p, p), 0.25, 1.0)");
    expect(FLAME_GPU_KERNEL_WGSL).not.toContain("clamp(dot(b, b), 0.25, 1.0)");
    expect(FLAME_GPU_KERNEL_WGSL).not.toContain(
      "clamp(p, vec3f(-1.0), vec3f(1.0))",
    );
    // The parametric julia family and curl's classic parameters
    // (power 1 / dist 1, c1 1 / c2 0) must ride the pool exactly as the
    // fold radii do — a kernel frozen at flam3's own defaults would render
    // every parameterized document as the classic object, and no test
    // would notice.
    expect(FLAME_GPU_KERNEL_WGSL).toContain(
      "let vp = vec2f(slotParam(slotIdx, po), slotParam(slotIdx, po + 1u));",
    );
    expect(FLAME_GPU_KERNEL_WGSL).toContain(
      "slots[slotIdx].rowX.w * slots[slotIdx].rowX.w + FLAM3_EPS",
    );
    expect(FLAME_GPU_KERNEL_WGSL).not.toContain("trunc(1.0 * rand01");
    expect(FLAME_GPU_KERNEL_WGSL).not.toContain("1.0 + p.x + 0.0 * (p.x");
  });
});

/** Every emitter-block field rides an f32 storage buffer, so a value that
 * isn't exactly representable in f32 (0.2, 0.3, most trig/volume results)
 * rounds on the way in — compare element-wise with a tolerance loose
 * enough to absorb that rounding but tight enough to catch a real mistake. */
function expectCloseArray(
  actual: readonly number[],
  expected: readonly number[],
  precision = 5,
): void {
  expect(actual.length).toBe(expected.length);
  for (let i = 0; i < expected.length; i++) {
    expect(actual[i]).toBeCloseTo(expected[i], precision);
  }
}

describe("packGpuSystem shape emitters", () => {
  /** Slot element offsets restated directly from flame-gpu.ts's byte-layout
   * doc (the fold-radii block's own discipline above): SLOT_EMITTER_FLAG et
   * al. at 84-88, and one EmitterPart's own 24-element (96 B) sub-layout. */
  const EMITTER_FLAG = 84;
  const EMITTER_PART_COUNT = 85;
  const EMITTER_TOTAL_WEIGHT = 86;
  const EMITTER_FALLBACK_PART = 87;
  const EMITTER_PARTS = 88;
  const EP_STRIDE = 24;
  const EP_KIND_PARAMS0 = 0;
  const EP_PARAMS1 = 4;
  const EP_POSE = 8;
  const EP_ROT0 = 12;
  const EP_ROT1 = 16;
  const EP_ROT2 = 20;

  function transformWithEmitter(emitter: ShapeSpec | undefined): Transform {
    return {
      id: 0,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      emitter,
    };
  }

  it("leaves every emitter field at zero and gearTable null for an emitter-free system", () => {
    const packed = packGpuSystem(baseSpec({ transforms: makeTransforms(2) }));
    const u32 = new Uint32Array(packed.slots);
    const f32 = new Float32Array(packed.slots);
    for (let s = 0; s < 2; s++) {
      const base = s * F32_PER_SLOT;
      expect(u32[base + EMITTER_FLAG]).toBe(0);
      expect(u32[base + EMITTER_PART_COUNT]).toBe(0);
      expect(f32[base + EMITTER_TOTAL_WEIGHT]).toBe(0);
      expect(u32[base + EMITTER_FALLBACK_PART]).toBe(0);
    }
    expect(packed.gearTable).toBeNull();
    expect(packed.multiPartEmitters).toBe(false);
  });

  it("packs a sphere part's kind tag and radius, with the identity pose when none is authored", () => {
    const spec: ShapeSpec = {
      parts: [{ primitive: { kind: "sphere", radius: 2.5 }, combine: "union" }],
    };
    const packed = packGpuSystem(
      baseSpec({ transforms: [transformWithEmitter(spec)] }),
    );
    const u32 = new Uint32Array(packed.slots);
    const f32 = new Float32Array(packed.slots);
    expect(u32[EMITTER_FLAG]).toBe(1);
    expect(u32[EMITTER_PART_COUNT]).toBe(1);
    const p = EMITTER_PARTS;
    expect(f32[p + EP_KIND_PARAMS0]).toBe(0); // sphere
    expect(f32[p + EP_KIND_PARAMS0 + 1]).toBe(2.5); // radius
    expect(Array.from(f32.slice(p + EP_POSE, p + EP_POSE + 4))).toEqual([
      0, 0, 0, 1,
    ]); // offset (0,0,0), scale 1
    expect(Array.from(f32.slice(p + EP_ROT0, p + EP_ROT0 + 3))).toEqual([
      1, 0, 0,
    ]);
    expect(Array.from(f32.slice(p + EP_ROT1, p + EP_ROT1 + 3))).toEqual([
      0, 1, 0,
    ]);
    expect(Array.from(f32.slice(p + EP_ROT2, p + EP_ROT2 + 3))).toEqual([
      0, 0, 1,
    ]);
    // A single-part spec's total weight is entirely its own, and rot0.w
    // (the cumulative pick weight) carries it — the sphere volume formula,
    // 4/3 * PI * r^3.
    const expectedVolume = (4 / 3) * Math.PI * 2.5 ** 3;
    expect(f32[EMITTER_TOTAL_WEIGHT]).toBeCloseTo(expectedVolume, 3);
    expect(f32[p + EP_ROT0 + 3]).toBeCloseTo(expectedVolume, 3);
    expect(packed.multiPartEmitters).toBe(false);
  });

  it("packs a box part's kind tag and half-extents", () => {
    const spec: ShapeSpec = {
      parts: [
        { primitive: { kind: "box", half: [1, 2, 3] }, combine: "union" },
      ],
    };
    const packed = packGpuSystem(
      baseSpec({ transforms: [transformWithEmitter(spec)] }),
    );
    const f32 = new Float32Array(packed.slots);
    const p = EMITTER_PARTS;
    expect(f32[p + EP_KIND_PARAMS0]).toBe(1); // box
    expect(
      Array.from(f32.slice(p + EP_KIND_PARAMS0 + 1, p + EP_KIND_PARAMS0 + 4)),
    ).toEqual([1, 2, 3]);
  });

  it("packs Orbit Ring through the existing torus tag and parameter lanes", () => {
    const packed = packGpuSystem(
      baseSpec({ transforms: [transformWithEmitter(ORBIT_RING_SHAPE)] }),
    );
    const f32 = new Float32Array(packed.slots);
    const p = EMITTER_PARTS;
    expect(f32[p + EP_KIND_PARAMS0]).toBe(2); // torus
    expect(f32[p + EP_KIND_PARAMS0 + 1]).toBeCloseTo(0.78, 5); // major
    expect(f32[p + EP_KIND_PARAMS0 + 2]).toBeCloseTo(0.26, 5); // minor
    expect(packed.gearTable).toBeNull();
    expect(packed.multiPartEmitters).toBe(false);
  });

  it("packs a capsule part's kind tag, both endpoints and its radius", () => {
    const spec: ShapeSpec = {
      parts: [
        {
          primitive: {
            kind: "capsule",
            a: [0, -1, 0],
            b: [0, 1, 0],
            radius: 0.2,
          },
          combine: "union",
        },
      ],
    };
    const packed = packGpuSystem(
      baseSpec({ transforms: [transformWithEmitter(spec)] }),
    );
    const f32 = new Float32Array(packed.slots);
    const p = EMITTER_PARTS;
    expect(f32[p + EP_KIND_PARAMS0]).toBe(3); // capsule
    expectCloseArray(
      Array.from(f32.slice(p + EP_KIND_PARAMS0 + 1, p + EP_KIND_PARAMS0 + 4)),
      [0, -1, 0], // a
    );
    expectCloseArray(
      Array.from(f32.slice(p + EP_PARAMS1, p + EP_PARAMS1 + 4)),
      [0, 1, 0, 0.2], // b, radius
    );
  });

  it("packs a gear's table sampler plus raw profile parameters in existing spare lanes", () => {
    const packed = packGpuSystem(
      baseSpec({ transforms: [transformWithEmitter(GEAR_SHAPE)] }),
    );
    const f32 = new Float32Array(packed.slots);
    const p = EMITTER_PARTS;
    expect(f32[p + EP_KIND_PARAMS0]).toBe(4); // gear
    const tableOffset = f32[p + EP_KIND_PARAMS0 + 1];
    const triCount = f32[p + EP_KIND_PARAMS0 + 2];
    expect(tableOffset).toBe(0); // the first (only) region in a fresh table.
    expect(triCount).toBeGreaterThan(0);
    expect(f32[p + EP_KIND_PARAMS0 + 3]).toBe(0.25); // GEAR_SHAPE's halfHeight.
    expectCloseArray(
      Array.from(f32.slice(p + EP_PARAMS1, p + EP_PARAMS1 + 4)),
      [1, 0.22, 0.16, 0.35], // radius, tooth.xy, hole for containment.
    );
    expect(f32[p + EP_ROT1 + 3]).toBeCloseTo((2 * Math.PI) / 8, 6);
    expect(packed.gearTable).not.toBeNull();
    // The region's cumAreas + vertex triples: triCount + triCount*6 floats.
    const gearFloats = new Float32Array(packed.gearTable!);
    expect(gearFloats.length).toBe(triCount + triCount * 6);
    // Cumulative areas are ascending and end at a positive total roughly
    // between the hole-to-root annulus and the full outer-disc area — a
    // coarse sanity bound, not a tight one (the profile isn't a disc).
    for (let i = 1; i < triCount; i++) {
      expect(gearFloats[i]).toBeGreaterThanOrEqual(gearFloats[i - 1]);
    }
    const total = gearFloats[triCount - 1];
    const rootArea = Math.PI * (1 ** 2 - 0.35 ** 2); // GEAR_SHAPE's radius/hole.
    const outerArea = Math.PI * (1 + 0.22) ** 2; // GEAR_SHAPE's radius+tooth[0].
    expect(total).toBeGreaterThan(rootArea);
    expect(total).toBeLessThan(outerArea);
  });

  it.each<[string, Partial<GearPrimitive>]>([
    ["the bundled cog", {}],
    // Tooth corners that stand clear of the body, with empty slivers under
    // them: the widest tooth a sector admits, barely raised off the disc.
    [
      "shallow teeth as wide as their sector",
      { teeth: 3, tooth: [0.01, Math.sin(Math.PI / 3)], hole: 0 },
    ],
    ["shallow, wide teeth", { teeth: 4, tooth: [0.05, 0.7], hole: 0 }],
    ["shallow, wide teeth around a hole", { teeth: 5, tooth: [0.02, 0.58] }],
    ["many narrow teeth", { teeth: 64, tooth: [0.3, 0.02] }],
    // Teeth so deep their boxes reach back past the axis and are cut off by
    // the sector edges instead of their own sides.
    ["teeth deeper than the body", { teeth: 6, tooth: [1.4, 0.45], hole: 0 }],
    ["a hole that leaves a thin ring", { hole: 0.9 }],
  ])("fills the profile and nothing else for %s", (_name, fields) => {
    const gear: GearPrimitive = {
      ...(GEAR_SHAPE.parts[0].primitive as GearPrimitive),
      ...fields,
    };

    const { outside, areaRatio } = gearTableAgainstProfile(gear);

    // What is left is the circles drawn as short chords.
    expect(outside).toBeLessThan(0.002);
    expect(Math.abs(areaRatio - 1)).toBeLessThan(0.004);
  });

  it("keeps a gear table bounded however many teeth a document asks for", () => {
    const gear: GearPrimitive = {
      ...(GEAR_SHAPE.parts[0].primitive as GearPrimitive),
      teeth: 1e9,
      tooth: [0.2, 1e-10],
    };
    const { triCount, totalArea } = buildGearTriangleTable(
      gear,
      createGearTableBuilder(),
    );
    expect(triCount).toBeLessThanOrEqual(2048);
    expect(totalArea).toBeGreaterThan(0);
  });

  it("gives a gear with no area a table that weighs nothing", () => {
    const gear: GearPrimitive = {
      kind: "gear",
      teeth: 8,
      radius: 0,
      tooth: [0, 0],
      hole: 0,
      halfHeight: 0.25,
    };
    const { triCount, totalArea } = buildGearTriangleTable(
      gear,
      createGearTableBuilder(),
    );
    expect(triCount).toBeGreaterThan(0);
    expect(totalArea).toBe(0);
  });

  it.each(MESH_ASSET_IDS)(
    "packs catalog mesh %s as kind 5 with its prepared CDF and expanded triangles",
    (meshId) => {
      const asset = meshAsset(meshId);
      const catalogIndex = meshAssetCatalogIndex(meshId);
      expect(asset.id).toBe(meshId);
      expect(meshAssetIdAtCatalogIndex(catalogIndex)).toBe(meshId);
      const spec = meshEmitterShape(meshId, true);
      const packed = packGpuSystem(
        baseSpec({ transforms: [transformWithEmitter(spec)] }),
      );
      expect(SLOT_STRIDE_BYTES).toBe(1504);
      const f32 = new Float32Array(packed.slots);
      const p = EMITTER_PARTS;
      expect(f32[p + EP_KIND_PARAMS0]).toBe(5);
      expect(f32[p + EP_KIND_PARAMS0 + 1]).toBe(0);
      expect(f32[p + EP_KIND_PARAMS0 + 2]).toBe(asset.triangles.length);
      expect(f32[p + EP_KIND_PARAMS0 + 3]).toBe(0);
      expect(packed.gearTable).not.toBeNull();
      const table = new Float32Array(packed.gearTable!);
      const n = asset.triangles.length;
      expect(table.length).toBe(n + n * 9);
      expect(Array.from(table)).toEqual(expectedMeshTriangleTable(meshId));
      // Mesh measure is surface area, so the part pose contributes scale^2,
      // unlike the scale^3 solid primitives above.
      expect(f32[EMITTER_TOTAL_WEIGHT]).toBeCloseTo(asset.totalArea * 4, 5);
      expect(f32[p + EP_ROT0 + 3]).toBeCloseTo(asset.totalArea * 4, 5);
    },
  );

  it("resolves a custom mesh and reuses one content table across parts, transforms, and symmetry copies", () => {
    installCustomTetra3d();
    try {
      const repeated: ShapeSpec = {
        parts: [
          {
            primitive: { kind: "mesh", meshId: CUSTOM_TETRA_ID_3D },
            combine: "union",
          },
          {
            primitive: { kind: "mesh", meshId: CUSTOM_TETRA_ID_3D },
            combine: "union",
            pose: { offset: [0.25, 0, 0] },
          },
        ],
      };
      const first = transformWithEmitter(repeated);
      const second: Transform = {
        ...transformWithEmitter(repeated),
        id: 1,
        position: [0.1, 0, 0],
      };
      const packed = packGpuSystem(
        baseSpec({
          transforms: [first, second],
          symmetry: { order: 3, plane: "xz" },
        }),
      );

      expect(packed.transformCount).toBe(6);
      const asset = meshAsset(CUSTOM_TETRA_ID_3D);
      const table = new Float32Array(packed.gearTable!);
      expect(table.length).toBe(asset.triangles.length * 10);
      expect(Array.from(table)).toEqual(
        expectedMeshTriangleTable(CUSTOM_TETRA_ID_3D),
      );

      const f32 = new Float32Array(packed.slots);
      for (let slot = 0; slot < packed.transformCount; slot++) {
        for (let part = 0; part < repeated.parts.length; part++) {
          const p = slot * F32_PER_SLOT + EMITTER_PARTS + part * EP_STRIDE;
          expect(f32[p + EP_KIND_PARAMS0]).toBe(5);
          expect(f32[p + EP_KIND_PARAMS0 + 1]).toBe(0);
          expect(f32[p + EP_KIND_PARAMS0 + 2]).toBe(asset.triangles.length);
        }
      }
    } finally {
      uninstallCustomMeshAsset(CUSTOM_TETRA_ID_3D);
    }
  });

  it("rejects an aggregate emitter triangle table over its named float and byte budget before appending", () => {
    expect(MAX_EMITTER_TRIANGLE_TABLE_BYTES).toBe(
      MAX_EMITTER_TRIANGLE_TABLE_FLOATS * Float32Array.BYTES_PER_ELEMENT,
    );
    installCustomTetra3d();
    try {
      const builder = createGearTableBuilder();
      builder.floats.length = MAX_EMITTER_TRIANGLE_TABLE_FLOATS - 39;
      expect(() =>
        buildMeshTriangleTable(
          { kind: "mesh", meshId: CUSTOM_TETRA_ID_3D },
          builder,
        ),
      ).toThrow(
        `aggregate ${MAX_EMITTER_TRIANGLE_TABLE_FLOATS}-float (${MAX_EMITTER_TRIANGLE_TABLE_BYTES}-byte) limit`,
      );
      expect(builder.floats.length).toBe(
        MAX_EMITTER_TRIANGLE_TABLE_FLOATS - 39,
      );
    } finally {
      uninstallCustomMeshAsset(CUSTOM_TETRA_ID_3D);
    }
  });

  it("the packed mesh CDF selects triangles in their catalog area proportions", () => {
    const asset = meshAsset("star-prism-v1");
    const packed = packGpuSystem(
      baseSpec({
        transforms: [transformWithEmitter(meshEmitterShape("star-prism-v1"))],
      }),
    );
    const table = new Float32Array(packed.gearTable!);
    const n = asset.triangles.length;
    const total = table[n - 1];
    const counts = new Uint32Array(n);
    const rng = mulberry32(0x5a17c0de);
    const draws = 100_000;
    for (let draw = 0; draw < draws; draw++) {
      const needle = rng() * total;
      let lo = 0;
      let hi = n - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (needle < table[mid]) hi = mid;
        else lo = mid + 1;
      }
      counts[lo]++;
    }
    for (let i = 0; i < n; i++) {
      const prior = i === 0 ? 0 : table[i - 1];
      const expected = (table[i] - prior) / total;
      if (expected === 0) {
        expect(counts[i]).toBe(0);
        continue;
      }
      const observed = counts[i] / draws;
      const sigma = Math.sqrt((expected * (1 - expected)) / draws);
      expect(Math.abs(observed - expected)).toBeLessThan(6 * sigma + 0.002);
    }
  });

  it("declares one frozen binding-7 triangle table and a bounded kind-5 barycentric mesh sampler", () => {
    expect(FLAME_GPU_KERNEL_WGSL).toContain(
      "@group(0) @binding(7) var<storage, read> emitterTriangleTable: array<f32>;",
    );
    expect(FLAME_GPU_KERNEL_WGSL).toContain("fn emitterDrawMesh(");
    expect(FLAME_GPU_KERNEL_WGSL).toContain(
      "let vBase = tableOffset + triCount + lo * 9u;",
    );
    expect(FLAME_GPU_KERNEL_WGSL).toContain("case 5u: { // mesh:");
    expect(FLAME_GPU_KERNEL_WGSL).toContain(
      "return v0 * (1.0 - su) + v1 * ((1.0 - u2) * su) + v2 * (u2 * su);",
    );
    expect(FLAME_GPU_KERNEL_WGSL).not.toContain("@binding(8)");
  });

  it("bakes a non-identity pose (offset, rotation, scale) forward — shapes.ts's toWorld convention", () => {
    const spec: ShapeSpec = {
      parts: [
        {
          primitive: { kind: "sphere", radius: 1 },
          combine: "union",
          pose: { offset: [1, 2, 3], rotate: [0.4, 0.5, 0.6], scale: 2 },
        },
      ],
    };
    const packed = packGpuSystem(
      baseSpec({ transforms: [transformWithEmitter(spec)] }),
    );
    const f32 = new Float32Array(packed.slots);
    const p = EMITTER_PARTS;
    expectCloseArray(
      Array.from(f32.slice(p + EP_POSE, p + EP_POSE + 4)),
      [1, 2, 3, 2],
    );
    const expectedRot = rotationMatrixXYZ(0.4, 0.5, 0.6);
    expectCloseArray(
      Array.from(f32.slice(p + EP_ROT0, p + EP_ROT0 + 3)),
      expectedRot.slice(0, 3),
    );
    expectCloseArray(
      Array.from(f32.slice(p + EP_ROT1, p + EP_ROT1 + 3)),
      expectedRot.slice(3, 6),
    );
    expectCloseArray(
      Array.from(f32.slice(p + EP_ROT2, p + EP_ROT2 + 3)),
      expectedRot.slice(6, 9),
    );
  });

  it("gives every part its own cumulative weight, ascending, summing to emitterTotalWeight", () => {
    const spec: ShapeSpec = {
      parts: [
        { primitive: { kind: "sphere", radius: 1 }, combine: "union" },
        { primitive: { kind: "sphere", radius: 2 }, combine: "union" },
      ],
    };
    const packed = packGpuSystem(
      baseSpec({ transforms: [transformWithEmitter(spec)] }),
    );
    const u32 = new Uint32Array(packed.slots);
    const f32 = new Float32Array(packed.slots);
    expect(u32[EMITTER_PART_COUNT]).toBe(2);
    const v1 = (4 / 3) * Math.PI * 1 ** 3;
    const v2 = (4 / 3) * Math.PI * 2 ** 3;
    const cum0 = f32[EMITTER_PARTS + EP_ROT0 + 3];
    const cum1 = f32[EMITTER_PARTS + EP_STRIDE + EP_ROT0 + 3];
    expect(cum0).toBeCloseTo(v1, 6);
    expect(cum1).toBeCloseTo(v1 + v2, 6);
    expect(f32[EMITTER_TOTAL_WEIGHT]).toBeCloseTo(v1 + v2, 6);
    expect(packed.multiPartEmitters).toBe(true);
  });

  it("packs the earliest positive-measure part as the bounded sampler fallback", () => {
    const spec: ShapeSpec = {
      parts: [
        { primitive: { kind: "sphere", radius: 0 }, combine: "union" },
        { primitive: { kind: "box", half: [1, 2, 3] }, combine: "union" },
        { primitive: { kind: "sphere", radius: 1 }, combine: "union" },
      ],
    };
    const packed = packGpuSystem(
      baseSpec({ transforms: [transformWithEmitter(spec)] }),
    );
    const u32 = new Uint32Array(packed.slots);
    expect(u32[EMITTER_FALLBACK_PART]).toBe(1);
    expect(SLOT_STRIDE_BYTES).toBe(1504);
  });

  it("bounds min-index overlap acceptance and keeps every posed containment formula in both dimensions", () => {
    expect(EMITTER_OVERLAP_ATTEMPTS).toBe(64);
    expect((7 / 8) ** EMITTER_OVERLAP_ATTEMPTS).toBeLessThan(0.000195);
    for (const source of [FLAME_GPU_KERNEL_WGSL, FLAME_GPU_KERNEL_4D_WGSL]) {
      expect(source).toContain("emitterOverlapAttempts: u32,");
      expect(source).toContain("override MULTI_PART_EMITTERS: bool = true;");
      expect(source).toContain("if (!MULTI_PART_EMITTERS || partCount <= 1u)");
      expect(source).toContain("fn emitterPartContains(");
      expect(source).toContain(
        "part.rot0.x * shifted.x + part.rot1.x * shifted.y + part.rot2.x * shifted.z",
      );
      expect(source).toContain(
        "d = emitterSdBox3(local, part.kindParams0.yzw);",
      );
      expect(source).toContain(
        "let q = vec2f(length(local.xy) - part.kindParams0.y, local.z);",
      );
      expect(source).toContain(
        "let h = clamp(dot(pa, ba) / max(dot(ba, ba), EPS), 0.0, 1.0);",
      );
      expect(source).toContain("let seg = part.rot1.w;");
      expect(source).toContain(
        "var attemptsLeft = params.emitterOverlapAttempts;",
      );
      expect(source).toContain("if (attemptsLeft == 0u)");
      expect(source).toContain("attemptsLeft -= 1u;");
      expect(source).not.toContain("attempt < EMITTER_OVERLAP_ATTEMPTS");
      expect(source).toContain(
        "slots[slotIdx].emitterParts[slots[slotIdx].emitterFallbackPart]",
      );
      expect(source).toContain(
        "if (u32(slots[slotIdx].emitterParts[pick].kindParams0.x) == 5u)",
      );
    }
  });

  it("keeps Peace's actual torus/capsule overlaps aligned with the 3D and 4D packed bounded samplers", () => {
    const packed3 = packGpuSystem(
      baseSpec({ transforms: [transformWithEmitter(PEACE_SIGN_SHAPE)] }),
    );
    const transform4: Transform4 = {
      position: [0, 0, 0, 0],
      scale: [1, 1, 1, 1],
      emitter: PEACE_SIGN_SHAPE,
    };
    const packed4 = packGpuSystem4({
      transforms4: [transform4],
      finalTransform4: null,
      symmetry: { order: 1, plane: "xz" },
      color: { kind: "wRamp", side: { neg: [0, 0, 0], pos: [1, 1, 1] } },
    });
    expect(packed3.multiPartEmitters).toBe(true);
    expect(packed4.multiPartEmitters).toBe(true);

    const cumulativeWeights = (
      slots: ArrayBuffer,
      partsOffset: number,
    ): number[] => {
      const f32 = new Float32Array(slots);
      return PEACE_SIGN_SHAPE.parts.map(
        (_part, i) => f32[partsOffset + i * EP_STRIDE + EP_ROT0 + 3],
      );
    };
    const cum3 = cumulativeWeights(packed3.slots, EMITTER_PARTS);
    // Slot4 starts its shared EmitterPart block at element 100; the part
    // sub-layout itself is byte-identical to the 3D block.
    const cum4 = cumulativeWeights(packed4.slots, 100);
    expectCloseArray(cum4, cum3, 6);

    const kinds3 = new Float32Array(packed3.slots);
    const kinds4 = new Float32Array(packed4.slots);
    expect(
      PEACE_SIGN_SHAPE.parts.map(
        (_part, i) => kinds3[EMITTER_PARTS + i * EP_STRIDE + EP_KIND_PARAMS0],
      ),
    ).toEqual([2, 3, 3, 3]);
    expect(
      PEACE_SIGN_SHAPE.parts.map(
        (_part, i) => kinds4[100 + i * EP_STRIDE + EP_KIND_PARAMS0],
      ),
    ).toEqual([2, 3, 3, 3]);

    const partSpecs = PEACE_SIGN_SHAPE.parts.map((part) => ({ parts: [part] }));
    const partDraws = partSpecs.map((spec) => prepareShapeSampler(spec));
    const histogram = (draw: () => readonly [number, number, number]) => {
      const bins = new Uint32Array(8 * 8 * 3);
      for (let i = 0; i < 60_000; i++) {
        const [x, y, z] = draw();
        const bx = Math.min(
          7,
          Math.max(0, Math.floor(((x + 1.12) / 2.24) * 8)),
        );
        const by = Math.min(
          7,
          Math.max(0, Math.floor(((y + 1.12) / 2.24) * 8)),
        );
        const bz = Math.min(
          2,
          Math.max(0, Math.floor(((z + 0.12) / 0.24) * 3)),
        );
        bins[(bz * 8 + by) * 8 + bx]++;
      }
      return bins;
    };
    const totalVariation = (a: Uint32Array, b: Uint32Array): number => {
      const totalA = a.reduce((sum, n) => sum + n, 0);
      const totalB = b.reduce((sum, n) => sum + n, 0);
      let l1 = 0;
      for (let i = 0; i < a.length; i++) {
        l1 += Math.abs(a[i] / totalA - b[i] / totalB);
      }
      return l1 / 2;
    };

    const cpuRng = mulberry32(0x0eace001);
    const cpuDraw = prepareShapeSampler(PEACE_SIGN_SHAPE);
    const cpu = histogram(() => cpuDraw(cpuRng));

    const packedHistogram = (cum: readonly number[], seed: number) => {
      const rng = mulberry32(seed);
      let rejected = 0;
      let fallbacks = 0;
      const draw = (): readonly [number, number, number] => {
        for (let attempt = 0; attempt < EMITTER_OVERLAP_ATTEMPTS; attempt++) {
          const target = rng() * cum[cum.length - 1];
          let pick = 0;
          while (target >= cum[pick]) pick++;
          const point = partDraws[pick](rng);
          let shadowed = false;
          for (let earlier = 0; earlier < pick; earlier++) {
            if (shapeSdf(partSpecs[earlier], ...point) <= 0) {
              shadowed = true;
              break;
            }
          }
          if (!shadowed) return point;
          rejected++;
        }
        fallbacks++;
        return partDraws[0](rng);
      };
      return { bins: histogram(draw), rejected, fallbacks };
    };

    const adjacent3 = packedHistogram(cum3, 0x0eace003);
    const adjacent4 = packedHistogram(cum4, 0x0eace004);
    // This is genuinely Peace-specific: both bounded mirrors encounter the
    // ring/bar junctions, while 64 proposals make fallback unobservable.
    expect(adjacent3.rejected).toBeGreaterThan(500);
    expect(adjacent4.rejected).toBeGreaterThan(500);
    expect(adjacent3.fallbacks).toBe(0);
    expect(adjacent4.fallbacks).toBe(0);
    const tv3 = totalVariation(cpu, adjacent3.bins);
    const tv4 = totalVariation(cpu, adjacent4.bins);
    console.log(
      `Peace packed-adjacent: 3D rejected ${adjacent3.rejected}, TV ${tv3.toFixed(6)}; ` +
        `4D rejected ${adjacent4.rejected}, TV ${tv4.toFixed(6)}; fallbacks 0/0`,
    );
    expect(tv3).toBeLessThan(0.06);
    expect(tv4).toBeLessThan(0.06);
  });

  it("gives a multi-kind spec's parts cumulative weights matching shapes.ts's own per-kind volumes — sphere, box, torus and capsule together", () => {
    // The two-sphere test above only ever compares ONE formula against
    // itself at two radii; this spec mixes all four non-gear kinds (gear's
    // area is a seeded Monte-Carlo measure, not a closed form, so it is
    // deliberately out of scope here) so a wrong constant in any ONE kind's
    // volume formula — sphere, box, torus or capsule — shows up as a wrong
    // PROPORTION between parts, which is exactly what the device's
    // multi-part pick (emitterSampleSlot's weighted binary search) samples
    // on: the CPU sampler and the packer must agree on each part's SHARE of
    // the total, not just its own value in isolation.
    const spec: ShapeSpec = {
      parts: [
        { primitive: { kind: "sphere", radius: 1 }, combine: "union" },
        { primitive: { kind: "box", half: [1, 2, 3] }, combine: "union" },
        {
          primitive: { kind: "torus", major: 1.5, minor: 0.3 },
          combine: "union",
        },
        {
          primitive: {
            kind: "capsule",
            a: [0, -1, 0],
            b: [0, 1, 0],
            radius: 0.4,
          },
          combine: "union",
          // A pose scale on the last part alone, so the check also covers
          // the packer's scale**3 factor rather than only the bare
          // primitive formulas.
          pose: { scale: 2 },
        },
      ],
    };
    const packed = packGpuSystem(
      baseSpec({ transforms: [transformWithEmitter(spec)] }),
    );
    const u32 = new Uint32Array(packed.slots);
    const f32 = new Float32Array(packed.slots);
    expect(u32[EMITTER_PART_COUNT]).toBe(4);
    // shapes.ts's closed-form volumes, which emitterPartWeight weighs by:
    // written out independently here, never read from primitiveVolume.
    const vSphere = (4 / 3) * Math.PI * 1 ** 3;
    const vBox = 8 * 1 * 2 * 3;
    const vTorus = 2 * Math.PI * Math.PI * 1.5 * 0.3 ** 2;
    const vCapsule =
      (Math.PI * 0.4 * 0.4 * 2 + (4 / 3) * Math.PI * 0.4 ** 3) * 2 ** 3;
    const expectedCum = [
      vSphere,
      vSphere + vBox,
      vSphere + vBox + vTorus,
      vSphere + vBox + vTorus + vCapsule,
    ];
    for (let i = 0; i < 4; i++) {
      const cum = f32[EMITTER_PARTS + i * EP_STRIDE + EP_ROT0 + 3];
      expect(cum).toBeCloseTo(expectedCum[i], 3);
    }
    expect(f32[EMITTER_TOTAL_WEIGHT]).toBeCloseTo(expectedCum[3], 3);
    // PROPORTIONAL, not just individually correct: a part's own SHARE of
    // the total is the number the device's binary search actually acts on
    // (emitterSampleSlot picks part i with probability weight[i]/total), so
    // this is the property that keeps the GPU part-pick's measure equal to
    // the CPU sampler's volume-proportional one.
    for (let i = 0; i < 4; i++) {
      const cum = f32[EMITTER_PARTS + i * EP_STRIDE + EP_ROT0 + 3];
      expect(cum / f32[EMITTER_TOTAL_WEIGHT]).toBeCloseTo(
        expectedCum[i] / expectedCum[3],
        4,
      );
    }
  });

  it("treats an unsamplable spec (an intersect part) as no emitter at all, mirroring prepareEmitters' plain-transform fallback", () => {
    const unsamplable: ShapeSpec = {
      parts: [
        { primitive: { kind: "sphere", radius: 1 }, combine: "union" },
        { primitive: { kind: "sphere", radius: 0.5 }, combine: "intersect" },
      ],
    };
    const packed = packGpuSystem(
      baseSpec({ transforms: [transformWithEmitter(unsamplable)] }),
    );
    const u32 = new Uint32Array(packed.slots);
    expect(u32[EMITTER_FLAG]).toBe(0);
    expect(packed.gearTable).toBeNull();
    expect(packed.multiPartEmitters).toBe(false);
  });

  it("replicates a base map's emitter block into every kaleidoscope copy, like the color pair and cumWeight", () => {
    const packed = packGpuSystem(
      baseSpec({
        transforms: [transformWithEmitter(GEAR_SHAPE)],
        symmetry: { order: 3, plane: "xz" },
      }),
    );
    expect(packed.transformCount).toBe(3);
    const u32 = new Uint32Array(packed.slots);
    const f32 = new Float32Array(packed.slots);
    for (let s = 0; s < 3; s++) {
      const base = s * F32_PER_SLOT;
      expect(u32[base + EMITTER_FLAG]).toBe(1);
      expect(f32[base + EMITTER_PARTS + EP_KIND_PARAMS0]).toBe(4); // gear
    }
  });

  it("shares one gear region across parts, transforms and symmetry copies with the same profile", () => {
    const cog = GEAR_SHAPE.parts[0].primitive as GearPrimitive;
    const pair: ShapeSpec = {
      parts: [
        { primitive: cog, combine: "union" },
        {
          // Thickness is not part of the profile, so this shares too.
          primitive: { ...cog, halfHeight: 0.1 },
          combine: "union",
          pose: { offset: [0, 0, 0.5] },
        },
      ],
    };
    const other: ShapeSpec = {
      parts: [{ primitive: { ...cog, teeth: 9 }, combine: "union" }],
    };
    const packed = packGpuSystem(
      baseSpec({
        transforms: [
          transformWithEmitter(pair),
          { ...transformWithEmitter(other), id: 1 },
        ],
        symmetry: { order: 3, plane: "xz" },
      }),
    );
    const f32 = new Float32Array(packed.slots);
    const regions = new Map<number, number>();
    for (let slot = 0; slot < packed.transformCount; slot++) {
      const parts = slot * F32_PER_SLOT + EMITTER_PARTS;
      const partCount = slot < 3 ? 2 : 1;
      for (let part = 0; part < partCount; part++) {
        const p = parts + part * EP_STRIDE + EP_KIND_PARAMS0;
        regions.set(f32[p + 1], f32[p + 2]);
      }
    }
    expect(regions.size).toBe(2); // the 8-tooth profile and the 9-tooth one.
    const triangles = [...regions.values()].reduce((a, b) => a + b, 0);
    expect(new Float32Array(packed.gearTable!).length).toBe(triangles * 7);
  });

  it("packs no emitter block for the final-transform lens slot even when the final transform authors one", () => {
    const packed = packGpuSystem(
      baseSpec({
        transforms: makeTransforms(1),
        finalTransform: transformWithEmitter(GEAR_SHAPE),
      }),
    );
    const u32 = new Uint32Array(packed.slots);
    const finalBase = packed.transformCount * F32_PER_SLOT;
    expect(u32[finalBase + EMITTER_FLAG]).toBe(0);
  });
});

describe("packGpuSystem compared with prepareChaosGame", () => {
  it("matches counts and weight-table fields when symmetry.blend is absent", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.2, 0, 0],
        rotation: [0.1, 0.2, 0.3],
        scale: [0.5, 0.5, 0.5],
        weight: 2,
      },
      {
        id: 1,
        position: [-0.2, 0.1, 0],
        rotation: [0, 0.4, 0],
        scale: [0.6, 0.5, 0.4],
        weight: 5,
      },
      {
        id: 2,
        position: [0, -0.2, 0.1],
        rotation: [0.2, 0, 0.1],
        scale: [0.4, 0.4, 0.4],
        weight: 1,
      },
    ];
    const symmetry: SymmetryParams = { order: 3, plane: "xy" };
    const prepared = prepareChaosGame(transforms, null, symmetry);
    const packed = packGpuSystem({
      transforms,
      finalTransform: null,
      symmetry,
      palette: "legacy",
    });

    expect(packed.transformCount).toBe(prepared.transformCount);
    expect(packed.baseTransformCount).toBe(prepared.baseTransformCount);
    expect(packed.weighted).toBe(prepared.weighted);
    expect(packed.totalWeight).toBe(prepared.totalWeight);

    const f32 = new Float32Array(packed.slots);
    const expectedCum = Array.from(prepared.cumulative);
    for (let s = 0; s < packed.transformCount; s++) {
      expect(f32[s * F32_PER_SLOT + CUM_WEIGHT]).toBeCloseTo(expectedCum[s], 6);
    }
  });

  it("thins rotated copies by symmetry.blend exactly as prepareChaosGame does", () => {
    const transforms = makeTransforms(1);
    const symmetry: SymmetryParams = {
      order: 3,
      plane: "xy",
      blend: 0.25,
    };
    const prepared = prepareChaosGame(transforms, null, symmetry);
    const packed = packGpuSystem({
      transforms,
      finalTransform: null,
      symmetry,
      palette: "legacy",
    });

    // A continuous-motion leg's sample crossfades a kaleidoscope through
    // blend, and the flame worker carries it to this packer, so the kernel's
    // table must be the CPU oracle's.
    const f32 = new Float32Array(packed.slots);
    expect(
      Array.from(
        { length: packed.transformCount },
        (_, s) => f32[s * F32_PER_SLOT + CUM_WEIGHT],
      ),
    ).toEqual(Array.from(prepared.cumulative));
    expect(Array.from(prepared.cumulative)).toEqual([1, 1.25, 1.5]);
    expect(packed.totalWeight).toBe(prepared.totalWeight);
    expect(packed.weighted).toBe(true);
  });

  it("gives every rotated copy a zero-width segment at blend 0", () => {
    const transforms = makeTransforms(2);
    const packed = packGpuSystem({
      transforms,
      finalTransform: null,
      symmetry: { order: 3, plane: "xy", blend: 0 },
      palette: "legacy",
    });
    const f32 = new Float32Array(packed.slots);
    expect(
      Array.from(
        { length: packed.transformCount },
        (_, s) => f32[s * F32_PER_SLOT + CUM_WEIGHT],
      ),
    ).toEqual([1, 2, 2, 2, 2, 2]);
    expect(packed.totalWeight).toBe(2);
  });

  it("resolves every slot's color pair to the value prepareChaosGame resolved for that BASE map", () => {
    // Deliberately mixed: one map authors both fields, one only a speed, one
    // neither — so the fallbacks are exercised on BOTH sides of the
    // comparison. This is the anti-drift pin: the packer must resolve through
    // the same derivedColorIndex/DEFAULT_COLOR_SPEED definitions the CPU
    // oracle's PreparedChaosGame does, or a flame would color differently on
    // GPU than on CPU.
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.2, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
        colorIndex: 0.8,
        colorSpeed: 0.3,
      },
      {
        id: 1,
        position: [-0.2, 0.1, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
        colorSpeed: 0.9,
      },
      {
        id: 2,
        position: [0, -0.2, 0.1],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
      },
    ];
    const symmetry: SymmetryParams = { order: 2, plane: "yz" };
    const prepared = prepareChaosGame(transforms, null, symmetry);
    const packed = packGpuSystem({
      transforms,
      finalTransform: null,
      symmetry,
      palette: "spectrum",
    });

    const f32 = new Float32Array(packed.slots);
    for (let s = 0; s < packed.transformCount; s++) {
      const baseIdx = s % packed.baseTransformCount;
      expect(f32[s * F32_PER_SLOT + COLOR_INDEX]).toBe(
        Math.fround(prepared.colorIndex[baseIdx]),
      );
      expect(f32[s * F32_PER_SLOT + COLOR_SPEED]).toBe(
        Math.fround(prepared.colorSpeed[baseIdx]),
      );
    }
  });
});

describe("packGpuSystem colors", () => {
  it("packs the legacy per-BASE-transform palette (transformColors) with colorMode 0", () => {
    const packed = packGpuSystem(baseSpec({ transforms: makeTransforms(3) }));
    expect(packed.colorMode).toBe(0);
    const colorsU32 = new Uint32Array(packed.colors);
    const palette = transformColors(3);
    for (let i = 0; i < 3; i++) {
      const [r, g, b] = palette[i];
      expect(colorsU32[i * 4]).toBe(Math.round(r * COLOR_FIXED_POINT_SCALE));
      expect(colorsU32[i * 4 + 1]).toBe(
        Math.round(g * COLOR_FIXED_POINT_SCALE),
      );
      expect(colorsU32[i * 4 + 2]).toBe(
        Math.round(b * COLOR_FIXED_POINT_SCALE),
      );
    }
  });

  it("packs a 256-entry gradient LUT with colorMode 1 for a non-legacy palette id", () => {
    const packed = packGpuSystem(baseSpec({ palette: "spectrum" }));
    expect(packed.colorMode).toBe(1);
    const colorsU32 = new Uint32Array(packed.colors);
    const lut = buildPaletteLUT("spectrum");
    if (!lut) throw new Error("spectrum should have a LUT");
    for (let i = 0; i < 256; i++) {
      expect(colorsU32[i * 4]).toBe(
        Math.round(lut[i * 3] * COLOR_FIXED_POINT_SCALE),
      );
      expect(colorsU32[i * 4 + 1]).toBe(
        Math.round(lut[i * 3 + 1] * COLOR_FIXED_POINT_SCALE),
      );
      expect(colorsU32[i * 4 + 2]).toBe(
        Math.round(lut[i * 3 + 2] * COLOR_FIXED_POINT_SCALE),
      );
    }
  });
});

// ---------------------------------------------------------------------------
// The per-transform palette index + color speed the kernel's
// structural walk blends with. The kernel reads them off the picked SLOT (no
// `% baseTransformCount` fold and no `i / (n - 1)` division of its own), so
// what these pin is the packer resolving absent fields exactly as
// `prepareChaosGame` does and replicating a base map's pair across its
// kaleidoscope copies.
// ---------------------------------------------------------------------------

describe("packGpuSystem plot opacity", () => {
  it("writes 1 - the flam3-curved plot weight into the 276 word, zero for a map that authors none", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        opacity: 0.5, // adjust_percentage(0.5) = 10^-1 = 0.1
      },
      { id: 1, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
    ];
    const f32 = new Float32Array(packGpuSystem(baseSpec({ transforms })).slots);
    expect(f32[PLOT_HIDE]).toBeCloseTo(0.9, 6);
    expect(f32[F32_PER_SLOT + PLOT_HIDE]).toBe(0);
  });

  it("writes the BASE map's opacity into every kaleidoscope copy of it", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        opacity: 0,
      },
      { id: 1, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
    ];
    const f32 = new Float32Array(
      packGpuSystem(
        baseSpec({ transforms, symmetry: { order: 2, plane: "xz" } }),
      ).slots,
    );
    // Slots 0, 1 are copy 0; slots 2, 3 are the rotated copy of each.
    expect([0, 1, 2, 3].map((k) => f32[k * F32_PER_SLOT + PLOT_HIDE])).toEqual([
      1, 0, 1, 0,
    ]);
  });
});

describe("packGpuSystem color slots", () => {
  it("packs a transform's authored colorIndex and colorSpeed verbatim", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        colorIndex: 0.75,
        colorSpeed: 0.2,
      },
      {
        id: 1,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        colorIndex: 0.125,
        colorSpeed: 1,
      },
    ];
    const f32 = new Float32Array(packGpuSystem(baseSpec({ transforms })).slots);
    expect(f32[COLOR_INDEX]).toBe(0.75);
    expect(f32[COLOR_SPEED]).toBe(Math.fround(0.2));
    expect(f32[F32_PER_SLOT + COLOR_INDEX]).toBe(0.125);
    expect(f32[F32_PER_SLOT + COLOR_SPEED]).toBe(1);
  });

  it("packs the final lens's color pair into its own slot's color words", () => {
    const finalTransform: Transform = {
      id: 0,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      colorIndex: 0.375,
      colorSpeed: 0.625,
    };
    const packed = packGpuSystem(baseSpec({ finalTransform }));
    const f32 = new Float32Array(packed.slots);
    const base = packed.transformCount * F32_PER_SLOT;
    expect(f32[base + COLOR_INDEX]).toBe(0.375);
    expect(f32[base + COLOR_SPEED]).toBe(0.625);
  });

  it("packs a lens that authors no color pair at speed 0, the no-recolor value", () => {
    const finalTransform: Transform = {
      id: 0,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    };
    const packed = packGpuSystem(baseSpec({ finalTransform }));
    const f32 = new Float32Array(packed.slots);
    const base = packed.transformCount * F32_PER_SLOT;
    expect(f32[base + COLOR_INDEX]).toBe(0);
    expect(f32[base + COLOR_SPEED]).toBe(0);
  });

  it("falls back to the even i/(n-1) spread and the 0.5 halfway speed when a transform authors neither", () => {
    // Three maps with no color fields at all: derivedColorIndex spreads them
    // 0, 0.5, 1 across the gradient and every speed is DEFAULT_COLOR_SPEED —
    // the exact behavior hard-coded in the kernel before those fields
    // existed.
    const f32 = new Float32Array(
      packGpuSystem(baseSpec({ transforms: makeTransforms(3) })).slots,
    );
    expect([0, 1, 2].map((s) => f32[s * F32_PER_SLOT + COLOR_INDEX])).toEqual([
      0, 0.5, 1,
    ]);
    expect([0, 1, 2].map((s) => f32[s * F32_PER_SLOT + COLOR_SPEED])).toEqual([
      0.5, 0.5, 0.5,
    ]);
  });

  it("gives a lone map the 0.5 midpoint rather than a 0/0 spread", () => {
    const f32 = new Float32Array(
      packGpuSystem(baseSpec({ transforms: makeTransforms(1) })).slots,
    );
    expect(f32[COLOR_INDEX]).toBe(0.5);
  });

  it("resolves each field independently — an authored speed does not suppress the derived index, or vice versa", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        colorSpeed: 0.9, // index absent -> derived 0.
      },
      {
        id: 1,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        colorIndex: 0.25, // speed absent -> 0.5.
      },
    ];
    const f32 = new Float32Array(packGpuSystem(baseSpec({ transforms })).slots);
    expect(f32[COLOR_INDEX]).toBe(0);
    expect(f32[COLOR_SPEED]).toBe(Math.fround(0.9));
    expect(f32[F32_PER_SLOT + COLOR_INDEX]).toBe(0.25);
    expect(f32[F32_PER_SLOT + COLOR_SPEED]).toBe(0.5);
  });

  it("writes the BASE map's pair into every kaleidoscope copy of it", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        colorIndex: 0.25,
        colorSpeed: 0.75,
      },
      {
        id: 1,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        colorIndex: 0.5,
        colorSpeed: 0.125,
      },
    ];
    const packed = packGpuSystem(
      baseSpec({ transforms, symmetry: { order: 3, plane: "xz" } }),
    );
    expect(packed.transformCount).toBe(6);
    const f32 = new Float32Array(packed.slots);
    // Copy-major expansion, so slots 0/2/4 are base map 0 and 1/3/5 base map
    // 1 — each copy colors as the map it is a copy of, which is what lets the
    // kernel skip the CPU's `idx % baseTransformCount` fold.
    for (const slot of [0, 2, 4]) {
      expect(f32[slot * F32_PER_SLOT + COLOR_INDEX]).toBe(0.25);
      expect(f32[slot * F32_PER_SLOT + COLOR_SPEED]).toBe(0.75);
    }
    for (const slot of [1, 3, 5]) {
      expect(f32[slot * F32_PER_SLOT + COLOR_INDEX]).toBe(0.5);
      expect(f32[slot * F32_PER_SLOT + COLOR_SPEED]).toBe(0.125);
    }
  });
});

describe("packGpuSystem chaos rows (the chi lane)", () => {
  // A weighted, kaleidoscoped chi fixture: order 2 expands 2 base maps to 4
  // slots, so the packed rows must weigh the EXPANDED slot list and each
  // rotated copy must inherit its base map's chi column. Values are
  // asserted against prepareChaosGame's OWN prepared tables — the transfer
  // contract: the packer ships the oracle's numbers, never a recomputation.
  const CHI_TRANSFORMS: Transform[] = [
    {
      id: 0,
      position: [0.5, 0, 0],
      rotation: [0, 0, 0],
      scale: [0.5, 0.5, 0.5],
      weight: 3,
      chaos: [1, 0.5],
    },
    {
      id: 1,
      position: [0, 0.5, 0],
      rotation: [0, 0, 0],
      scale: [0.5, 0.5, 0.5],
      weight: 1,
      chaos: [2, 1],
    },
  ];
  const CHI_SYMMETRY: SymmetryParams = { order: 2, plane: "xz" };

  it("transfers buildChaosSelection's own tables — per-row totals first, then one cumulative row per base over the expanded slots", () => {
    const packed = packGpuSystem(
      baseSpec({ transforms: CHI_TRANSFORMS, symmetry: CHI_SYMMETRY }),
    );
    const prepared = prepareChaosGame(CHI_TRANSFORMS, null, CHI_SYMMETRY);
    expect(packed.chaosRows).not.toBeNull();
    const f32 = new Float32Array(packed.chaosRows!);
    // Layout: baseTransformCount totals, then baseTransformCount rows of
    // transformCount cumulative entries each — (2 + 2 * 4) f32 elements.
    expect(f32.length).toBe(2 + 2 * 4);
    for (let i = 0; i < 2; i++) {
      expect(f32[i]).toBe(Math.fround(prepared.chaosRowTotals![i]));
      for (let s = 0; s < 4; s++) {
        expect(f32[2 + i * 4 + s]).toBe(Math.fround(prepared.chaosRows![i][s]));
      }
    }
  });

  it("weighs rotated copies by their base map's chi column — the worked numbers for weights (3, 1) under order 2", () => {
    const packed = packGpuSystem(
      baseSpec({ transforms: CHI_TRANSFORMS, symmetry: CHI_SYMMETRY }),
    );
    const f32 = new Float32Array(packed.chaosRows!);
    // Expanded slot weights are (3, 1, 3, 1); row 0's chi (1, 0.5) repeats
    // per copy: 3·1, 1·0.5, 3·1, 1·0.5 → cumulative (3, 3.5, 6.5, 7),
    // total 7; row 1's chi (2, 1): 3·2, 1·1, 3·2, 1·1 → cumulative
    // (6, 7, 13, 14), total 14. Totals lead, then the two rows.
    expect(Array.from(f32)).toEqual([7, 14, 3, 3.5, 6.5, 7, 6, 7, 13, 14]);
  });

  it("writes total 0 for a row the oracle recorded degenerate, so the kernel's rowTotal > 0 test IS pickIndex's fallback decision", () => {
    const transforms = CHI_TRANSFORMS.map((t, i) =>
      i === 0 ? { ...t, chaos: [0, 0] } : t,
    );
    const packed = packGpuSystem(baseSpec({ transforms }));
    const f32 = new Float32Array(packed.chaosRows!);
    expect(f32[0]).toBe(0); // row 0: every reachable entry zeroed.
    expect(f32[1]).toBeGreaterThan(0); // row 1 stays a live table.
  });

  it("stores 0 for a total whose f32 narrowing overflows — the one guard on top of the transferred decision", () => {
    // An authored weight past f32 range: the f64 total is finite (so the
    // oracle keeps the row) but its f32 form is Infinity, which the kernel
    // could not multiply a draw by — the packer falls that row back to the
    // global table, the conservative direction pickIndex already takes.
    const selection = buildChaosSelection(
      [{ chaos: [1, 2] }, { chaos: [0, 1] }],
      [1e39, 1],
      2,
    )!;
    expect(selection.chaosFallbackRows).toEqual([]);
    const f32 = new Float32Array(packChaosRowsTable(selection, 2, 2));
    expect(f32[0]).toBe(0); // f64 total 1e39 + 2 narrows to Infinity.
    expect(f32[1]).toBe(1); // row 1 zeroes the huge slot: total stays 1.
  });

  it("packs chaosRows null for a chi-free system, and for an all-trivial row that selects exactly as no row at all", () => {
    expect(packGpuSystem(baseSpec()).chaosRows).toBeNull();
    const trivial = makeTransforms(2).map((t, i) =>
      i === 0 ? { ...t, chaos: [1, 1] } : t,
    );
    expect(
      packGpuSystem(baseSpec({ transforms: trivial })).chaosRows,
    ).toBeNull();
  });

  it("no longer refuses a chi document — the CPU-force era's throw is gone with the kernels' lift", () => {
    expect(() =>
      packGpuSystem(baseSpec({ transforms: CHI_TRANSFORMS })),
    ).not.toThrow();
  });
});

describe("FLAME_GPU_KERNEL_WGSL chi selection", () => {
  it("declares the chaosRows binding and gates it on the params flag", () => {
    expect(FLAME_GPU_KERNEL_WGSL).toContain(
      "@group(0) @binding(6) var<storage, read> chaosRows: array<f32>;",
    );
    expect(FLAME_GPU_KERNEL_WGSL).toContain("chaosEnabled: u32,");
  });

  it("routes every transform pick through the one pickSlot definition — the main loop and the re-fuse warm-up cannot drift", () => {
    expect(FLAME_GPU_KERNEL_WGSL).toContain("fn pickSlot(");
    const calls = FLAME_GPU_KERNEL_WGSL.split("pickSlot(&rng, chiPrev)");
    expect(calls.length - 1).toBe(2); // warm-up + main pick, nothing else.
  });

  it("interpolates the CPU's own re-fuse cadence constants", () => {
    expect(FLAME_GPU_KERNEL_WGSL).toContain(
      `chiSub >= ${CHAOS_SUB_ORBIT_POINTS}u`,
    );
    expect(FLAME_GPU_KERNEL_WGSL).toContain(
      `for (var k = 0u; k < ${WARMUP_ITERATIONS}u; k++)`,
    );
  });

  it("carries the chi state in the 3D chain's aux.z and the 4D chain's aux.w — each struct's free lane", () => {
    expect(FLAME_GPU_KERNEL_WGSL).toContain("chains[chainIdx].aux.z & 0xFFFFu");
    expect(FLAME_GPU_KERNEL_4D_WGSL).toContain(
      "chains[chainIdx].aux.w & 0xFFFFu",
    );
    // The 4D kernel takes the whole lane verbatim: binding, pickSlot and
    // cadence included.
    expect(FLAME_GPU_KERNEL_4D_WGSL).toContain(
      "@group(0) @binding(6) var<storage, read> chaosRows: array<f32>;",
    );
    expect(FLAME_GPU_KERNEL_4D_WGSL).toContain("fn pickSlot(");
    expect(FLAME_GPU_KERNEL_4D_WGSL).toContain(
      `chiSub >= ${CHAOS_SUB_ORBIT_POINTS}u`,
    );
  });
});

describe("packGpuChains", () => {
  it("is deterministic for a given seed", () => {
    const a = new Uint8Array(packGpuChains(4, 7));
    const b = new Uint8Array(packGpuChains(4, 7));
    expect(Array.from(a)).toEqual(Array.from(b));
  });

  it("draws pos.xyz, a fixed 0.5 color coordinate, one aux.x seed, and one odd aux.y stream increment per chain, in exactly that order", () => {
    const numChains = 3;
    const seed = 42;
    const buf = packGpuChains(numChains, seed);
    const f32 = new Float32Array(buf);
    const u32 = new Uint32Array(buf);
    const f32PerChain = CHAIN_STRIDE_BYTES / 4;

    // A hand-rolled mulberry32(seed) sequence, drawn in the exact documented
    // order — the oracle packGpuChains must agree with, independent of its
    // own implementation.
    const rng = mulberry32(seed);
    for (let c = 0; c < numChains; c++) {
      const base = c * f32PerChain;
      const expectedX = rng() - 0.5;
      const expectedY = rng() - 0.5;
      const expectedZ = rng() - 0.5;
      const expectedAux = Math.floor(rng() * 0x100000000) >>> 0;
      const expectedInc = ((Math.floor(rng() * 0x100000000) << 1) | 1) >>> 0;
      expect(f32[base]).toBeCloseTo(expectedX, 6);
      expect(f32[base + 1]).toBeCloseTo(expectedY, 6);
      expect(f32[base + 2]).toBeCloseTo(expectedZ, 6);
      expect(f32[base + 3]).toBe(0.5);
      expect(u32[base + 4]).toBe(expectedAux);
      expect(u32[base + 5]).toBe(expectedInc);
    }
  });

  it("gives every chain an odd stream increment, distinct across chains", () => {
    const numChains = 512;
    const u32 = new Uint32Array(packGpuChains(numChains, 1234));
    const incs: number[] = [];
    for (let c = 0; c < numChains; c++) {
      const inc = u32[c * (CHAIN_STRIDE_BYTES / 4) + 5];
      expect(inc & 1).toBe(1);
      incs.push(inc);
    }
    expect(new Set(incs).size).toBe(numChains);
  });

  it("sizes the buffer as numChains * CHAIN_STRIDE_BYTES", () => {
    const buf = packGpuChains(10, 1);
    expect(buf.byteLength).toBe(10 * CHAIN_STRIDE_BYTES);
  });
});

describe("packGpuParams", () => {
  function fields(overrides: Partial<GpuParamsFields> = {}): GpuParamsFields {
    // prettier-ignore
    const projection: Mat4 = [
      1, 2, 3, 4,
      5, 6, 7, 8,
      -1, -2, -3, -4, // row 2 (clip Z): must never be read.
      13, 14, 15, 16,
    ];
    return {
      projection,
      width: 640,
      height: 480,
      transformCount: 12,
      baseTransformCount: 4,
      itersPerInvocation: 256,
      colorMode: 1,
      weighted: true,
      hasFinal: true,
      totalWeight: 9.5,
      numChains: 65536,
      scheduleCount: 0,
      scheduleDepth: 0,
      scheduleWeighted: false,
      scheduleTotalWeight: 0,
      chaosEnabled: false,
      ...overrides,
      echoPalette: overrides.echoPalette ?? false,
    };
  }

  it("packs the depth lift's z amount in the old pad word at byte 156", () => {
    const f32 = new Float32Array(packGpuParams(fields({ depthZ: 1.5 })));
    expect(f32[156 / 4]).toBe(1.5);
  });

  it("packs an absent depth lift byte-identically to an explicit zero", () => {
    const absent = new Uint8Array(packGpuParams(fields()));
    const zero = new Uint8Array(packGpuParams(fields({ depthZ: 0 })));
    expect(zero).toEqual(absent);
  });

  it("writes every field at its documented element offset", () => {
    const buf = packGpuParams(fields());
    expect(buf.byteLength).toBe(PARAMS_BYTES);
    const f32 = new Float32Array(buf);
    const u32 = new Uint32Array(buf);

    expect(Array.from(f32.slice(0, 4))).toEqual([1, 2, 3, 4]); // projX
    expect(Array.from(f32.slice(4, 8))).toEqual([5, 6, 7, 8]); // projY
    expect(Array.from(f32.slice(8, 12))).toEqual([13, 14, 15, 16]); // projW
    expect(u32[12]).toBe(640); // width
    expect(u32[13]).toBe(480); // height
    expect(u32[14]).toBe(12); // transformCount
    expect(u32[15]).toBe(4); // baseTransformCount
    expect(u32[16]).toBe(256); // itersPerInvocation
    expect(u32[17]).toBe(1); // colorMode
    expect(u32[18]).toBe(1); // weighted
    expect(u32[19]).toBe(1); // hasFinal
    expect(f32[20]).toBeCloseTo(9.5, 6); // totalWeight
    expect(u32[21]).toBe(65536); // numChains
    // Optional echo absent: its full scalar/vec4 block is zero, so the WGSL
    // takes the original one-splat specialization.
    expect(Array.from(u32.slice(22, 36))).toEqual(new Array(14).fill(0));
    expect(u32[38]).toBe(EMITTER_OVERLAP_ATTEMPTS);
    expect(u32[39]).toBe(0); // final Params alignment pad
  });

  it("packs the balloon echo's f32 inversion/color block without touching the camera rows", () => {
    const buf = packGpuParams(
      fields({
        echo: {
          balloon: { center: [1.25, -2.5, 3.75], rho: 4.5, R: 2 },
          tint: [0.2, 0.4, 0.8],
          tintStrength: 0.6,
          weight: 0.5,
        },
        echoPalette: true,
      }),
    );
    const f32 = new Float32Array(buf);
    expect(f32[22]).toBe(0.5); // echoWeight
    expect(f32[23]).toBe(4.5); // echoRho
    expect(Array.from(f32.slice(24, 28))).toEqual([1.25, -2.5, 3.75, 4]);
    expect(Array.from(f32.slice(28, 32))).toEqual([
      Math.fround(0.2),
      Math.fround(0.4),
      Math.fround(0.8),
      Math.fround(0.6),
    ]);
    expect(new Uint32Array(buf)[32]).toBe(1); // echoPaletteEnabled
    expect(Array.from(f32.slice(0, 12))).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 13, 14, 15, 16,
    ]);
  });

  it("packs an independent LUT without mutating the primary colors table", () => {
    const primary = packGpuSystem(baseSpec({ palette: "ember" })).colors;
    const before = Array.from(new Uint32Array(primary));
    const lut = buildPaletteLUT("aurora")!;
    const echo = packGpuColorLUT(lut);

    expect(echo).not.toBe(primary);
    expect(Array.from(new Uint32Array(primary))).toEqual(before);
    const echoWords = new Uint32Array(echo);
    expect(Array.from(echoWords.slice(0, 3))).toEqual([
      Math.round(lut[0] * COLOR_FIXED_POINT_SCALE),
      Math.round(lut[1] * COLOR_FIXED_POINT_SCALE),
      Math.round(lut[2] * COLOR_FIXED_POINT_SCALE),
    ]);
  });

  it("rejects a malformed independent LUT length", () => {
    expect(() => packGpuColorLUT(new Float32Array(3))).toThrow(RangeError);
  });

  it("ignores the projection matrix's row 2 (clip Z)", () => {
    // prettier-ignore
    const alteredRow2: Mat4 = [
      1, 2, 3, 4,
      5, 6, 7, 8,
      777, 888, 999, 111,
      13, 14, 15, 16,
    ];
    const a = packGpuParams(fields());
    const b = packGpuParams(fields({ projection: alteredRow2 }));
    expect(Array.from(new Float32Array(a))).toEqual(
      Array.from(new Float32Array(b)),
    );
  });

  it("encodes weighted and hasFinal independently at their own offsets", () => {
    const onlyWeighted = new Uint32Array(
      packGpuParams(fields({ weighted: true, hasFinal: false })),
    );
    const onlyHasFinal = new Uint32Array(
      packGpuParams(fields({ weighted: false, hasFinal: true })),
    );
    expect(onlyWeighted[18]).toBe(1);
    expect(onlyWeighted[19]).toBe(0);
    expect(onlyHasFinal[18]).toBe(0);
    expect(onlyHasFinal[19]).toBe(1);
  });

  it("writes chaosEnabled at element 37 (byte 148, the old trailing pad) and leaves the pre-chi words untouched", () => {
    const off = packGpuParams(fields({ chaosEnabled: false }));
    const on = packGpuParams(fields({ chaosEnabled: true }));
    expect(new Uint32Array(off)[37]).toBe(0);
    expect(new Uint32Array(on)[37]).toBe(1);
    // chaosEnabled false is the byte-identical pre-chi params block: the
    // flag's word sits in what was pad, so flipping it moves exactly one
    // word and PARAMS_BYTES never grew.
    expect(off.byteLength).toBe(PARAMS_BYTES);
    const offWords = Array.from(new Uint32Array(off));
    const onWords = Array.from(new Uint32Array(on));
    expect(onWords.slice(0, 37)).toEqual(offWords.slice(0, 37));
    expect(onWords.slice(38)).toEqual(offWords.slice(38));
  });
});

describe("planGpuDispatches", () => {
  it("matches the worked example: 20_000_000 requested over 65_536 chains at max 512", () => {
    const plan = planGpuDispatches(20_000_000, 65_536, 512);
    // ceil(20_000_000 / 65_536) = ceil(305.175...) = 306.
    expect(plan.itersPerInvocation).toBe(306);
    expect(plan.dispatches).toBe(1);
    // 65_536 * 306 = 20_054_016.
    expect(plan.iterations).toBe(20_054_016);
  });

  it("never under-runs the requested iteration count, across a spread of sizes", () => {
    const cases: Array<[number, number, number]> = [
      [1, 128, 512],
      [999, 128, 512],
      [100_000_000, 65_536, 512],
      [65_536 * 512, 65_536, 512], // exactly the single-dispatch boundary.
      [65_536 * 512 + 1, 65_536, 512], // one past it.
    ];
    for (const [requested, numChains, max] of cases) {
      const plan = planGpuDispatches(requested, numChains, max);
      expect(plan.iterations).toBeGreaterThanOrEqual(requested);
    }
  });

  it("keeps itersPerInvocation within [1, maxItersPerInvocation]", () => {
    const cases: Array<[number, number, number]> = [
      [1, 128, 512],
      [20_000_000, 65_536, 512],
      [100_000_000, 65_536, 512],
    ];
    for (const [requested, numChains, max] of cases) {
      const plan = planGpuDispatches(requested, numChains, max);
      expect(plan.itersPerInvocation).toBeGreaterThanOrEqual(1);
      expect(plan.itersPerInvocation).toBeLessThanOrEqual(max);
    }
  });

  it("always satisfies iterations = numChains * itersPerInvocation * dispatches", () => {
    const plan = planGpuDispatches(100_000_000, 65_536, 512);
    expect(plan.iterations).toBe(
      65_536 * plan.itersPerInvocation * plan.dispatches,
    );
  });

  it("uses a single dispatch with overshoot under numChains when the request fits one dispatch's capacity", () => {
    const numChains = 65_536;
    const requested = 20_000_000; // well under numChains * 512 = 33_554_432.
    const plan = planGpuDispatches(requested, numChains, 512);
    expect(plan.dispatches).toBe(1);
    expect(plan.iterations - requested).toBeLessThan(numChains);
  });

  it("caps itersPerInvocation at the maximum and adds dispatches for a request beyond one dispatch's capacity", () => {
    const numChains = 65_536;
    const max = 512;
    const perDispatchCapacity = numChains * max; // 33_554_432
    const requested = perDispatchCapacity * 2 + 1; // just over 2 full dispatches.
    const plan = planGpuDispatches(requested, numChains, max);
    expect(plan.itersPerInvocation).toBe(max);
    expect(plan.dispatches).toBe(3); // ceil((2x + 1) / x) = 3.
    expect(plan.iterations).toBe(perDispatchCapacity * 3);
  });

  it("degrades a non-positive request to the minimal single 1-iteration-per-invocation dispatch", () => {
    const zero = planGpuDispatches(0, 1024, 512);
    expect(zero).toEqual({
      itersPerInvocation: 1,
      dispatches: 1,
      iterations: 1024,
    });
    const negative = planGpuDispatches(-5, 1024, 512);
    expect(negative).toEqual(zero);
  });
});

describe("convertGpuHistogram", () => {
  function makeWords(
    width: number,
    height: number,
    buckets: Record<number, number[]>,
  ): Uint32Array {
    const words = new Uint32Array(width * height * HIST_U32_PER_BUCKET);
    for (const [bucket, values] of Object.entries(buckets)) {
      const w = Number(bucket) * HIST_U32_PER_BUCKET;
      values.forEach((v, i) => {
        words[w + i] = v;
      });
    }
    return words;
  }

  it("carries the lo/hi hit-count pair through the shared hit-weight scale", () => {
    const words = makeWords(2, 1, { 0: [5, 1, 0, 0, 0, 0, 0, 0] });
    const hist = convertGpuHistogram(words, 2, 1);
    expect(hist.hits[0]).toBe(4294967301 / WEIGHT_FIXED_POINT_SCALE);
  });

  it("scales colors by color fixed point times hit-weight fixed point", () => {
    const words = makeWords(1, 1, { 0: [10, 0, 512, 0, 256, 0, 128, 0] });
    const hist = convertGpuHistogram(words, 1, 1);
    const scale = COLOR_FIXED_POINT_SCALE * WEIGHT_FIXED_POINT_SCALE;
    expect(hist.sumRGB[0]).toBeCloseTo(512 / scale, 6);
    expect(hist.sumRGB[1]).toBeCloseTo(256 / scale, 6);
    expect(hist.sumRGB[2]).toBeCloseTo(128 / scale, 6);
  });

  it("recomputes maxHits as the max over every converted bucket", () => {
    const words = makeWords(2, 1, {
      0: [10, 0, 0, 0, 0, 0, 0, 0],
      1: [999, 0, 0, 0, 0, 0, 0, 0],
    });
    const hist = convertGpuHistogram(words, 2, 1);
    expect(hist.maxHits).toBe(999 / WEIGHT_FIXED_POINT_SCALE);
    // The mass is the tone-map's normalizer input: the exact sum of the
    // converted hits, recomputed in the same pass.
    expect(hist.hitMass).toBe(1009 / WEIGHT_FIXED_POINT_SCALE);
  });

  it("throws RangeError naming both the actual and expected word count on a length mismatch", () => {
    const words = new Uint32Array(10);
    const expectedWords = 4 * 4 * HIST_U32_PER_BUCKET;
    expect(() => convertGpuHistogram(words, 4, 4)).toThrow(RangeError);
    expect(() => convertGpuHistogram(words, 4, 4)).toThrow(/\b10\b/);
    expect(() => convertGpuHistogram(words, 4, 4)).toThrow(
      new RegExp(`\\b${expectedWords}\\b`),
    );
  });

  it("fully overwrites a reused out histogram's stale nonzero buckets", () => {
    const out = createFlameHistogram(2, 1);
    out.hits[0] = 12345;
    out.hits[1] = 6789;
    out.sumRGB.fill(42);
    out.maxHits = 12345;

    const words = makeWords(2, 1, { 0: [7, 0, 0, 0, 0, 0, 0, 0] }); // bucket 1 all-zero.
    const hist = convertGpuHistogram(words, 2, 1, out);

    expect(hist).toBe(out); // reused, not reallocated.
    expect(hist.hits[0]).toBe(7 / WEIGHT_FIXED_POINT_SCALE);
    expect(hist.hits[1]).toBe(0); // stale 6789 must not survive.
    expect(Array.from(hist.sumRGB)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(hist.maxHits).toBe(7 / WEIGHT_FIXED_POINT_SCALE);
    expect(hist.hitMass).toBe(7 / WEIGHT_FIXED_POINT_SCALE);
  });

  it("throws RangeError when out has different dimensions than requested", () => {
    const out = createFlameHistogram(3, 3);
    const words = new Uint32Array(2 * 2 * HIST_U32_PER_BUCKET);
    expect(() => convertGpuHistogram(words, 2, 2, out)).toThrow(RangeError);
  });
});

// ---------------------------------------------------------------------------
// GPU-side progressive display downsample — packGpuDownsample (the
// pure kernel/weight-table packer) and convertGpuDisplayHistogram (the
// readback converter). The WGSL itself (FLAME_GPU_DOWNSAMPLE_WGSL) is pinned
// by the agreement harness (src/app/gpu-bench/), not here — see that
// module's doc.
// ---------------------------------------------------------------------------

describe("packGpuDownsample", () => {
  // Params element offsets (4-byte units), restated directly from
  // flame-gpu.ts's DOWNSAMPLE_PARAMS_BYTES doc comment, independent of that
  // module's own (private) offset constants — same "can't coincidentally
  // agree with a matching mistake" reasoning as packGpuSystem's tests above.
  const P_SRC_W = 0;
  const P_SRC_H = 1;
  const P_OUT_W = 2;
  const P_OUT_H = 3;
  const P_SCALE_X = 4;
  const P_SCALE_Y = 5;
  const P_RADIUS_X = 6;
  const P_RADIUS_Y = 7;
  const P_KERNEL_Y_OFFSET = 8;
  const P_COL_WEIGHT_SUM_OFFSET = 9;

  /** Independent restatement of downsampleFlame's phase/sigma/radius
   * derivation (flame-downsample.ts) — the oracle packGpuDownsample's kernel values
   * must agree with, computed here from scratch rather than imported. */
  function expectedKernel(
    scale: number,
    filterRadius: number,
  ): { phase: number; sigma: number; radius: number; values: number[] } {
    const phase = 0.5 * (scale - 1);
    const sigma = Math.max(filterRadius, 1e-3) * scale;
    const radius = Math.max(1, Math.ceil(sigma * 3));
    const values: number[] = [];
    for (let k = -radius; k <= radius; k++) {
      const d = k - phase;
      values.push(Math.exp(-(d * d) / (2 * sigma * sigma)));
    }
    return { phase, sigma, radius, values };
  }

  it("writes srcW/srcH/outW/outH/scaleX/scaleY at their documented offsets", () => {
    const packed = packGpuDownsample(20, 12, 10, 4, 0.4); // scaleX=2, scaleY=3.
    expect(packed.params.byteLength).toBe(DOWNSAMPLE_PARAMS_BYTES);
    const u32 = new Uint32Array(packed.params);
    expect(u32[P_SRC_W]).toBe(20);
    expect(u32[P_SRC_H]).toBe(12);
    expect(u32[P_OUT_W]).toBe(10);
    expect(u32[P_OUT_H]).toBe(4);
    expect(u32[P_SCALE_X]).toBe(2);
    expect(u32[P_SCALE_Y]).toBe(3);
  });

  it("computes kernelX matching downsampleFlame's phase/sigma/radius formula at an EVEN scale (half-cell phase)", () => {
    const filterRadius = 0.4;
    const packed = packGpuDownsample(8, 8, 4, 4, filterRadius); // scale 2, even.
    const { phase, radius, values } = expectedKernel(2, filterRadius);
    expect(phase).toBe(0.5); // the even-scale half-cell offset.
    const u32 = new Uint32Array(packed.params);
    expect(u32[P_RADIUS_X]).toBe(radius);
    for (let k = 0; k < values.length; k++) {
      expect(packed.weights[k]).toBeCloseTo(values[k], 5);
    }
  });

  it("computes kernelY matching the same formula at an ODD scale (integer phase, no half-cell offset)", () => {
    const filterRadius = 0.4;
    const packed = packGpuDownsample(9, 9, 3, 3, filterRadius); // scale 3, odd.
    const { phase, radius, values } = expectedKernel(3, filterRadius);
    expect(phase).toBe(1); // the odd-scale integer offset — no phase kink.
    const u32 = new Uint32Array(packed.params);
    expect(u32[P_RADIUS_Y]).toBe(radius);
    const kernelYOffset = u32[P_KERNEL_Y_OFFSET];
    for (let k = 0; k < values.length; k++) {
      expect(packed.weights[kernelYOffset + k]).toBeCloseTo(values[k], 5);
    }
  });

  it("gives an interior column the full (unclipped) kernel sum reciprocal", () => {
    const filterRadius = 0.4;
    const packed = packGpuDownsample(40, 40, 20, 20, filterRadius); // scale 2.
    const { values } = expectedKernel(2, filterRadius);
    const fullSum = values.reduce((a, b) => a + b, 0);
    const u32 = new Uint32Array(packed.params);
    const colWeightSumOffset = u32[P_COL_WEIGHT_SUM_OFFSET];
    // A column safely in the interior (far from both edges) sees every tap
    // in bounds, so its reciprocal is exactly 1/fullSum.
    expect(packed.weights[colWeightSumOffset + 10]).toBeCloseTo(1 / fullSum, 5);
  });

  it("gives an edge column a smaller weight sum (larger reciprocal) than an interior column", () => {
    // A wide filterRadius against a small output so the leftmost column's
    // kernel footprint genuinely spills past the source's left edge.
    const packed = packGpuDownsample(20, 20, 10, 10, 2); // scale 2, wide kernel.
    const u32 = new Uint32Array(packed.params);
    const colWeightSumOffset = u32[P_COL_WEIGHT_SUM_OFFSET];
    const edgeRecip = packed.weights[colWeightSumOffset + 0];
    const interiorRecip = packed.weights[colWeightSumOffset + 5];
    expect(edgeRecip).toBeGreaterThan(interiorRecip);
  });

  it("gives an edge row the same clipped-sum treatment as an edge column (Y axis)", () => {
    const packed = packGpuDownsample(20, 20, 10, 10, 2);
    const u32 = new Uint32Array(packed.params);
    const rowWeightSumOffset = u32[P_COL_WEIGHT_SUM_OFFSET] + 10; // colWeightSumOffset + outW.
    const edgeRecip = packed.weights[rowWeightSumOffset + 0];
    const interiorRecip = packed.weights[rowWeightSumOffset + 5];
    expect(edgeRecip).toBeGreaterThan(interiorRecip);
  });

  it("sizes the weights array as kernelX + kernelY + outW + outH", () => {
    const outW = 6;
    const outH = 5;
    const packed = packGpuDownsample(12, 10, outW, outH, 0.4); // scaleX=2, scaleY=2.
    const u32 = new Uint32Array(packed.params);
    const radiusX = u32[P_RADIUS_X];
    const radiusY = u32[P_RADIUS_Y];
    const expectedLength = 2 * radiusX + 1 + (2 * radiusY + 1) + outW + outH;
    expect(packed.weights.length).toBe(expectedLength);
  });

  it("passes through a scale-1 (no supersample) axis without degenerating", () => {
    // scaleX = 1 (outW === srcW): downsampleFlame's own pass-through case —
    // phase 0, sigma pinned to MIN_FILTER_SIGMA's floor.
    const packed = packGpuDownsample(10, 20, 10, 10, 0.4); // scaleX=1, scaleY=2.
    const u32 = new Uint32Array(packed.params);
    expect(u32[P_SCALE_X]).toBe(1);
    const { phase, radius, values } = expectedKernel(1, 0.4);
    expect(phase).toBe(0);
    expect(u32[P_RADIUS_X]).toBe(radius);
    for (let k = 0; k < values.length; k++) {
      expect(packed.weights[k]).toBeCloseTo(values[k], 5);
    }
  });
});

describe("packGpuAdaptive", () => {
  // Params element offsets (4-byte units), restated directly from
  // flame-gpu.ts's ADAPTIVE_PARAMS_BYTES doc comment — same independent-
  // restatement discipline as packGpuDownsample's tests above.
  const A_SRC_W = 0;
  const A_SRC_H = 1;
  const A_OUT_W = 2;
  const A_OUT_H = 3;
  const A_SCALE_X = 4;
  const A_SCALE_Y = 5;
  const A_SRC_WORDS = 6;
  const A_TILE_STRIDE = 7;
  const A_TILES_X = 8;
  const A_TILES_Y = 9;
  const A_CLASS_COUNT = 10;
  const A_BAND_ROW_START = 11;
  const A_BAND_ROWS = 12;
  const A_MAX_RADIUS_X = 13;
  const A_MAX_RADIUS_Y = 14;

  const PARAMS = {
    estimatorRadius: 4,
    estimatorMinimumRadius: 0,
    estimatorCurve: 0.4,
  };

  /** A deterministic sparse-to-dense source so several radius classes exist:
   * counts climb per home block with a seeded jitter. */
  function source(width = 16, height = 16, scale = 2): FlameHistogram {
    const hist = createFlameHistogram(width, height);
    const rng = mulberry32(7);
    const outWidth = width / scale;
    for (let oy = 0; oy < height / scale; oy++) {
      for (let ox = 0; ox < outWidth; ox++) {
        const roll = rng();
        const count =
          roll < 0.3 ? 0 : roll < 0.7 ? 1 : 1 + Math.floor(rng() * 200);
        if (count === 0) continue;
        hist.hits[oy * scale * width + ox * scale] = count;
        hist.hitMass += count;
      }
    }
    return hist;
  }

  it("writes src/out dims, scales, bitmap geometry and class count at their documented offsets", () => {
    const packed = packGpuAdaptive(source(16, 16), 8, 8, PARAMS);
    expect(packed.params.byteLength).toBe(ADAPTIVE_PARAMS_BYTES);
    const u32 = new Uint32Array(packed.params);
    expect(u32[A_SRC_W]).toBe(16);
    expect(u32[A_SRC_H]).toBe(16);
    expect(u32[A_OUT_W]).toBe(8);
    expect(u32[A_OUT_H]).toBe(8);
    expect(u32[A_SCALE_X]).toBe(2);
    expect(u32[A_SCALE_Y]).toBe(2);
    expect(u32[A_SRC_WORDS]).toBe(1);
    expect(u32[A_TILES_X]).toBe(4);
    expect(u32[A_TILES_Y]).toBe(4);
    expect(u32[A_TILE_STRIDE]).toBe(5);
    expect(u32[A_CLASS_COUNT]).toBe(packed.classCount);
    expect(u32[A_BAND_ROW_START]).toBe(0);
    expect(u32[A_BAND_ROWS]).toBe(8);
    // The band pair is adjacent, so the driver's per-band rewrite is one
    // 8-byte writeBuffer at the exported offset.
    expect(ADAPTIVE_PARAMS_BAND_OFFSET_BYTES).toBe(A_BAND_ROW_START * 4);
  });

  it("carries the shared CPU class map verbatim as classOf", () => {
    const hist = source(16, 16);
    const packed = packGpuAdaptive(hist, 8, 8, PARAMS);
    const map = adaptiveClassMap(hist, 8, 8, PARAMS);
    expect(Array.from(packed.classOf)).toEqual(Array.from(map.classOf));
    expect(packed.classCount).toBe(map.classes.length);
  });

  it("packs the class table's radius fields and kernel offsets against the reduced kernels array", () => {
    const hist = source(16, 16);
    const packed = packGpuAdaptive(hist, 8, 8, PARAMS);
    const map = adaptiveClassMap(hist, 8, 8, PARAMS);
    for (let c = 0; c < packed.classCount; c++) {
      const klass = map.classes[c];
      const entry = c * ADAPTIVE_CLASS_U32S;
      expect(packed.classTable[entry]).toBe(klass.radiusX);
      expect(packed.classTable[entry + 1]).toBe(klass.radiusY);
      const kxOff = packed.classTable[entry + 2];
      const kyOff = packed.classTable[entry + 3];
      expect(
        Array.from(
          packed.kernels.subarray(kxOff, kxOff + klass.kernelX.length),
        ),
      ).toEqual(Array.from(klass.kernelX, Math.fround));
      expect(
        Array.from(
          packed.kernels.subarray(kyOff, kyOff + klass.kernelY.length),
        ),
      ).toEqual(Array.from(klass.kernelY, Math.fround));
    }
  });

  it("stores each class's per-source edge norms after its kernels", () => {
    const hist = source(16, 16);
    const packed = packGpuAdaptive(hist, 8, 8, PARAMS);
    const map = adaptiveClassMap(hist, 8, 8, PARAMS);
    for (let c = 0; c < packed.classCount; c++) {
      const klass = map.classes[c];
      const entry = c * ADAPTIVE_CLASS_U32S;
      const nx = packed.classTable[entry + 4];
      const ny = packed.classTable[entry + 5];
      expect(Array.from(packed.kernels.subarray(nx, nx + 16))).toEqual(
        Array.from(klass.normX, Math.fround),
      );
      expect(Array.from(packed.kernels.subarray(ny, ny + 16))).toEqual(
        Array.from(klass.normY, Math.fround),
      );
    }
  });

  it("gathers, over the packed tables, the sum the CPU scatter spreads", () => {
    // The WGSL gather's per-tap weight restated in TS over the packed f32
    // tables: every source within the widest reach, weighted by ITS OWN
    // class. Agreement with the CPU job pins the packing and the formula;
    // `npm run bench:gpu` pins the device side.
    const hist = source(16, 16);
    const packed = packGpuAdaptive(hist, 8, 8, PARAMS);
    const cpu = adaptiveDownsampleFlame(hist, 8, 8, PARAMS);
    const u32 = new Uint32Array(packed.params);
    const maxRX = u32[A_MAX_RADIUS_X];
    const maxRY = u32[A_MAX_RADIUS_Y];
    for (let oy = 0; oy < 8; oy++) {
      for (let ox = 0; ox < 8; ox++) {
        const baseX = ox * 2;
        const baseY = oy * 2;
        let sum = 0;
        const y0 = Math.max(0, baseY - maxRY);
        const y1 = Math.min(15, baseY + maxRY);
        const x0 = Math.max(0, baseX - maxRX);
        const x1 = Math.min(15, baseX + maxRX);
        for (let sy = y0; sy <= y1; sy++) {
          for (let sx = x0; sx <= x1; sx++) {
            const h = hist.hits[sy * 16 + sx];
            if (h <= 0) continue;
            const e =
              packed.classOf[(sy >> 1) * 8 + (sx >> 1)] * ADAPTIVE_CLASS_U32S;
            const rx = packed.classTable[e];
            const ry = packed.classTable[e + 1];
            const u = sx - baseX;
            const v = sy - baseY;
            if (Math.abs(u) > rx || Math.abs(v) > ry) continue;
            sum +=
              h *
              packed.kernels[packed.classTable[e + 2] + u + rx] *
              packed.kernels[packed.classTable[e + 3] + v + ry] *
              packed.kernels[packed.classTable[e + 4] + sx] *
              packed.kernels[packed.classTable[e + 5] + sy];
          }
        }
        const expected = cpu.hits[oy * 8 + ox];
        expect(Math.abs(sum - expected)).toBeLessThanOrEqual(
          1e-5 * Math.max(1, expected),
        );
      }
    }
  });

  it("sets the occupancy bitmap exactly for source cells with hits", () => {
    const hist = createFlameHistogram(64, 2);
    hist.hits[0] = 1; // word 0, bit 0
    hist.hits[31] = 2; // word 0, bit 31
    hist.hits[32] = 3; // word 1, bit 0
    hist.hits[64 + 5] = 4; // second row, bit 5
    const packed = packGpuAdaptive(hist, 64, 1, PARAMS);
    expect(packed.occBits.length).toBe(2 * 2);
    expect(packed.occBits[0]).toBe(((1 << 0) | (1 << 31)) >>> 0);
    expect(packed.occBits[1]).toBe(1 << 0);
    expect(packed.occBits[2]).toBe(1 << 5);
    expect(packed.occBits[3]).toBe(0);
  });

  it("charges each cell the base work plus the widest class's in-bounds footprint, and totals them", () => {
    const hist = source(16, 16);
    const packed = packGpuAdaptive(hist, 8, 8, PARAMS);
    const map = adaptiveClassMap(hist, 8, 8, PARAMS);
    const u32 = new Uint32Array(packed.params);
    expect(u32[A_MAX_RADIUS_X]).toBe(map.maxRadiusX);
    expect(u32[A_MAX_RADIUS_Y]).toBe(map.maxRadiusY);
    let expectedTotal = 0;
    for (let oy = 0; oy < 8; oy++) {
      for (let ox = 0; ox < 8; ox++) {
        const baseX = ox * 2;
        const baseY = oy * 2;
        const x0 = Math.max(0, baseX - map.maxRadiusX);
        const x1 = Math.min(15, baseX + map.maxRadiusX);
        const y0 = Math.max(0, baseY - map.maxRadiusY);
        const y1 = Math.min(15, baseY + map.maxRadiusY);
        const expected = 1 + (x1 - x0 + 1) * (y1 - y0 + 1);
        expect(packed.cellWork[oy * 8 + ox]).toBe(expected);
        expectedTotal += expected;
      }
    }
    expect(packed.totalWork).toBe(expectedTotal);
  });

  it("rejects a source whose dimensions aren't an exact multiple of the target", () => {
    const hist = createFlameHistogram(10, 8);
    expect(() => packGpuAdaptive(hist, 3, 8, PARAMS)).toThrow(RangeError);
    expect(() => packGpuAdaptive(hist, 10, 3, PARAMS)).toThrow(RangeError);
  });
});

describe("FLAME_GPU_ADAPTIVE_WGSL", () => {
  it("declares the four entry points over one 8-binding group, with the CPU tile size interpolated", () => {
    expect(FLAME_GPU_ADAPTIVE_WGSL).toContain("fn adaptiveMarkTiles");
    expect(FLAME_GPU_ADAPTIVE_WGSL).toContain("fn adaptiveScanTilesX");
    expect(FLAME_GPU_ADAPTIVE_WGSL).toContain("fn adaptiveScanTilesY");
    expect(FLAME_GPU_ADAPTIVE_WGSL).toContain("fn adaptiveGather");
    expect(FLAME_GPU_ADAPTIVE_WGSL).toContain(
      `const TILE: u32 = ${OCCUPANCY_TILE};`,
    );
    for (let binding = 0; binding < 8; binding++) {
      expect(FLAME_GPU_ADAPTIVE_WGSL).toContain(`@binding(${binding})`);
    }
  });
});
describe("convertGpuDisplayHistogram", () => {
  it("copies and removes the shared hit-weight scale from display data", () => {
    const out = createFlameHistogram(2, 1);
    const data = new Float32Array([5, 1, 2, 3, 9, 4, 5, 6]);
    const hist = convertGpuDisplayHistogram(data, 2, 1, out);
    expect(hist).toBe(out); // reused, not reallocated.
    expect(Array.from(hist.hits)).toEqual([
      5 / WEIGHT_FIXED_POINT_SCALE,
      9 / WEIGHT_FIXED_POINT_SCALE,
    ]);
    expect(Array.from(hist.sumRGB)).toEqual(
      [1, 2, 3, 4, 5, 6].map((x) => x / WEIGHT_FIXED_POINT_SCALE),
    );
  });

  it("recomputes maxHits as the max over every converted bucket", () => {
    const out = createFlameHistogram(2, 1);
    const data = new Float32Array([5, 0, 0, 0, 999, 0, 0, 0]);
    const hist = convertGpuDisplayHistogram(data, 2, 1, out);
    expect(hist.maxHits).toBe(999 / WEIGHT_FIXED_POINT_SCALE);
    // The mass is the tone-map's normalizer input: the exact sum of the
    // converted hits, recomputed in the same pass.
    expect(hist.hitMass).toBe(1004 / WEIGHT_FIXED_POINT_SCALE);
  });

  it("fully overwrites a reused out histogram's stale nonzero buckets", () => {
    const out = createFlameHistogram(2, 1);
    out.hits[0] = 12345;
    out.hits[1] = 6789;
    out.sumRGB.fill(42);
    out.maxHits = 12345;

    const data = new Float32Array([7, 0, 0, 0, 0, 0, 0, 0]); // bucket 1 all-zero.
    const hist = convertGpuDisplayHistogram(data, 2, 1, out);

    expect(hist.hits[0]).toBe(7 / WEIGHT_FIXED_POINT_SCALE);
    expect(hist.hits[1]).toBe(0); // stale 6789 must not survive.
    expect(Array.from(hist.sumRGB)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(hist.maxHits).toBe(7 / WEIGHT_FIXED_POINT_SCALE);
    expect(hist.hitMass).toBe(7 / WEIGHT_FIXED_POINT_SCALE);
  });

  it("throws RangeError naming both the actual and expected length on a data length mismatch", () => {
    const out = createFlameHistogram(2, 2);
    const data = new Float32Array(10);
    expect(() => convertGpuDisplayHistogram(data, 2, 2, out)).toThrow(
      RangeError,
    );
    expect(() => convertGpuDisplayHistogram(data, 2, 2, out)).toThrow(/\b10\b/);
    expect(() => convertGpuDisplayHistogram(data, 2, 2, out)).toThrow(/\b16\b/); // 2*2*4.
  });

  it("throws RangeError when out has different dimensions than requested", () => {
    const out = createFlameHistogram(3, 3);
    const data = new Float32Array(2 * 2 * 4);
    expect(() => convertGpuDisplayHistogram(data, 2, 2, out)).toThrow(
      RangeError,
    );
  });
});

describe("FLAME_GPU_KERNEL_WGSL balloon echo", () => {
  it("deposits primary and echo through one histogram helper with the f32 centre floor", () => {
    expect(FLAME_GPU_KERNEL_WGSL).toContain("fn depositPoint(");
    expect(FLAME_GPU_KERNEL_WGSL).toContain(
      `depositPoint(pp, rgb, u32(round(plotVis * ${WEIGHT_FIXED_POINT_SCALE}.0)));`,
    );
    expect(FLAME_GPU_KERNEL_WGSL).toContain(
      "let centerFloor = 1e-6 * params.echoRho;",
    );
    expect(FLAME_GPU_KERNEL_WGSL).toContain(
      "depositPoint(inv, echoRgb, echoWeightFix);",
    );
    expect(FLAME_GPU_KERNEL_WGSL).toContain(
      "let u = clamp(length(d) / params.echoRho, 0.0, 1.0);",
    );
    expect(FLAME_GPU_KERNEL_WGSL).toContain("echoBase = echoColors[li].xyz;");
  });

  it("keeps tint echo-only and carries neither radial fade nor conformal magnification", () => {
    expect(FLAME_GPU_KERNEL_WGSL).toContain("params.echoTintStrength");
    expect(FLAME_GPU_KERNEL_WGSL).not.toContain("echoFade");
    expect(FLAME_GPU_KERNEL_WGSL).not.toContain("echoMag");
  });
});

// ---------------------------------------------------------------------------
// Static tripwire tests for the variation switch's STRUCTURE. WGSL
// cannot execute under Vitest, so these tests can't check the variation
// FORMULAS — that's pinned by the browser agreement harness
// (src/app/gpu-bench/) against flame.ts's accumulateFlame. What CAN run here
// is a plain string/regex scan of FLAME_GPU_KERNEL_WGSL's applyVariation
// switch, pinned against KERNEL_VARIATION_INDEX: today, adding a
// VariationType without extending the WGSL switch, or renumbering
// KERNEL_VARIATION_INDEX against the WGSL cases, renders silently as
// `linear` (the switch's `default`) with a green CI.
// ---------------------------------------------------------------------------

describe("FLAME_GPU_KERNEL_WGSL variation switch", () => {
  /** Slices out just the `applyVariation` function body from a kernel
   * source. The 4D kernel (flame-gpu-4d.ts) has OTHER switches later in its
   * source — a color-mode dispatch with its own `case 0u: { // structural:`
   * etc. — that would poison a whole-source case scan, so this narrows to
   * the one function between `fn applyVariation` and the next top-level
   * `fn `. */
  function applyVariationBody(wgsl: string): string {
    const start = wgsl.indexOf("fn applyVariation");
    const end = wgsl.indexOf("\nfn ", start);
    return wgsl.slice(start, end === -1 ? wgsl.length : end);
  }

  it("pins KERNEL_VARIATION_INDEX to the exact case numbering both WGSL kernels are written against", () => {
    // The tripwire itself: renumbering this table without re-verifying BOTH
    // kernels' switches must be a loud, deliberate edit here, not a silent
    // one-line change.
    expect(KERNEL_VARIATION_INDEX).toEqual({
      linear: 0,
      sinusoidal: 1,
      spherical: 2,
      swirl: 3,
      horseshoe: 4,
      polar: 5,
      handkerchief: 6,
      heart: 7,
      disc: 8,
      spiral: 9,
      bubble: 10,
      julia: 11,
      boxfold: 12,
      spherefold: 13,
      mandelbox: 14,
      qsquare: 15,
      bulb: 16,
      julian: 17,
      juliascope: 18,
      curl: 19,
      bipolar: 20,
      diamond: 21,
      ex: 22,
      pdj: 23,
      rings: 24,
      fisheye: 25,
      waves: 26,
      gaussian_blur: 27,
      rectangles: 28,
      blur: 29,
      cylinder: 30,
      hyperbolic: 31,
      rings2: 32,
      eyefish: 33,
      radial_blur: 34,
      perspective: 35,
      exponential: 36,
      noise: 37,
      super_shape: 38,
      fan: 39,
      power: 40,
      bent: 41,
      cross: 42,
      cosine: 43,
      popcorn: 44,
      parabola: 45,
      waves2: 46,
      disc2: 47,
      secant2: 48,
      arch: 49,
      flower: 50,
      blob: 51,
      pre_blur: 52,
      ngon: 53,
      fan2: 54,
      pie: 55,
      rays: 56,
      tangent: 57,
      blade: 58,
      conic: 59,
      split: 60,
      twintrian: 61,
      bent2: 62,
      wedge_sph: 63,
      exp: 64,
      log: 65,
      sin: 66,
      cos: 67,
      tan: 68,
      sec: 69,
      csc: 70,
      cot: 71,
      sinh: 72,
      cosh: 73,
      tanh: 74,
      sech: 75,
      csch: 76,
      coth: 77,
      square: 78,
      boarders: 79,
      butterfly: 80,
      edisc: 81,
      elliptic: 82,
      foci: 83,
      loonie: 84,
      polar2: 85,
      scry: 86,
      cell: 87,
      escher: 88,
      modulus: 89,
      splits: 90,
      stripes: 91,
      whorl: 92,
      flux: 93,
      cpow: 94,
      curve: 95,
      lazysusan: 96,
      oscilloscope: 97,
      popcorn2: 98,
      separation: 99,
      wedge: 100,
      wedge_julia: 101,
      auger: 102,
      mobius: 103,
    });
  });

  it("encodes every case index and pool offset in one lane code without overlap", () => {
    // type | (paramOffset << 16): both halves must fit 16 bits.
    expect(Math.max(...Object.values(KERNEL_VARIATION_INDEX))).toBeLessThan(
      1 << 16,
    );
    expect(MAX_SLOT_PARAM_FLOATS).toBeLessThan(1 << 16);
    expect(MAX_SLOT_LANES % 4).toBe(0);
    expect(MAX_SLOT_PARAM_FLOATS % 4).toBe(0);
  });

  it("has a case for every variation type at its index, labeled with that variation's name", () => {
    const body = applyVariationBody(FLAME_GPU_KERNEL_WGSL);
    // The `// name` label rides each case's body, so a KERNEL_VARIATION_INDEX
    // entry renumbered to point at ANOTHER variation's case fails here even
    // though the case-number SET (checked next) still matches.
    for (const name of VARIATION_TYPES) {
      expect(body).toMatch(
        new RegExp(`case ${KERNEL_VARIATION_INDEX[name]}u: \\{ // ${name}\\b`),
      );
    }
  });

  it("switches on exactly the KERNEL_VARIATION_INDEX values — no missing or extra cases", () => {
    const body = applyVariationBody(FLAME_GPU_KERNEL_WGSL);
    const cases = [...body.matchAll(/case (\d+)u:/g)]
      .map((m) => Number(m[1]))
      .sort((a, b) => a - b);
    const expected = Object.values(KERNEL_VARIATION_INDEX).sort(
      (a, b) => a - b,
    );
    // A case missing from the switch falls into WGSL's `default` and
    // renders as `linear` — the exact silent failure this guards against.
    expect(cases).toEqual(expected);
  });
});

// ---------------------------------------------------------------------------
// The two flame kernels' triplexPow8 (case 16u), pinned.
//
// Every OTHER copy of the White/Nylander 8th power is held against something:
// bulb-de.ts iterates variations.ts's own function bit-exactly, the two GLSL
// forward arms are asserted character-for-character against each other
// (surface-material.test.ts), and surface-de-gpu.ts's `bulbPow8` is frozen as
// a literal in its own suite. These two hand-written kernel strings were the
// pair nobody read — a one-sided edit rendered a different object with a
// WebGPU adapter than without, and no test noticed.
//
// They cannot share a definition (one WGSL string per dimension, no
// preprocessor between them), so the claim is that their arithmetic is the
// same TEXT and that the coefficients are the ones surface-de-gpu froze.
// ---------------------------------------------------------------------------

describe("the flame kernels' triplexPow8 (case 16u)", () => {
  /** The bulb case's arithmetic: from its first statement to its return, so
   * the prose above it and the dimensional return below it — the two places
   * the kernels legitimately differ — stay out of the comparison. */
  function bulbArithmetic(wgsl: string): string {
    const open = wgsl.indexOf("    case 16u: {");
    expect(open).toBeGreaterThan(-1);
    const from = wgsl.indexOf("      let a = ", open);
    const ret = wgsl.indexOf("\n      return ", open);
    expect(from).toBeGreaterThan(open);
    expect(ret).toBeGreaterThan(from);
    return wgsl.slice(from, ret);
  }

  it("is the same text in the 3D and 4D kernels, which differ in the RETURN alone", () => {
    const three = bulbArithmetic(FLAME_GPU_KERNEL_WGSL);
    expect(three).toBe(bulbArithmetic(FLAME_GPU_KERNEL_4D_WGSL));
    // The extracted text is the whole power, not a prefix any two shaders
    // declaring a `let a` would match.
    expect(three).toContain("let a = p.x * p.x + p.y * p.y;");
    expect(three).toContain("let rho = sqrt(a);");
    expect(three).toContain("let v8 = 2.0 * u4 * v4;");
    // The one difference, stated: the 4D kernel carries w through untouched
    // (variations4.ts's rule for a map with no fourth component).
    expect(FLAME_GPU_KERNEL_WGSL).toContain(
      "      return vec3f(rho * s * u8, rho * s * v8, zOut);",
    );
    expect(FLAME_GPU_KERNEL_4D_WGSL).toContain(
      "      return vec4f(rho * s * u8, rho * s * v8, zOut, p.w);",
    );
  });

  it("carries surface-de-gpu.ts's frozen bulbPow8 coefficients, which is as close to that copy as a byte pin can get", () => {
    // A cross-file BYTE pin is impossible by construction: surface-de-gpu
    // emits a standalone `fn bulbPow8(y: vec3f, r2: f32)` — its callers
    // already have r2, and its zero guard is a var/if where a switch arm
    // uses select — while the flame kernels inline the power into a case
    // over `p` and compute r2 themselves. What DOES compare is the part a
    // transcription slip corrupts silently rather than failing to compile:
    // the Chebyshev T8 line (the polar output) and the U7 line (the azimuth
    // magnitude) hold every coefficient in the 8th power.
    const chebyshev = (wgsl: string): string[] =>
      wgsl
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => /^let (vz|zOut|s) = 128\.0 /.test(line))
        .map((line) =>
          line.replace("let vz =", "let zOut =").replace(/\by\./g, "p."),
        );
    const frozen = chebyshev(
      surfaceDeKernelWgsl({
        mode: "eval",
        width: 4,
        workgroupSize: 32,
        sharedFrontier: false,
        bnbStage2: false,
        core: "bulb",
      }),
    );
    // Both lines found, in one copy — an empty or half filter would make
    // the equalities below vacuous.
    expect(frozen.length).toBe(2);
    expect(chebyshev(FLAME_GPU_KERNEL_WGSL)).toEqual(frozen);
    expect(chebyshev(FLAME_GPU_KERNEL_4D_WGSL)).toEqual(frozen);
  });
});

describe("packGpuSystem scheduled-hybrid B slots", () => {
  function makeTransforms(count: number): Transform[] {
    return Array.from({ length: count }, (_, id) => ({
      id,
      position: [0.5, 0, 0] as const,
      rotation: [0, 0, 0] as const,
      scale: [0.5, 0.5, 0.5] as const,
    }));
  }
  const schedule = {
    transforms: [
      {
        id: 0,
        position: [-0.5, 0, 0] as [number, number, number],
        rotation: [0, 0, 0] as [number, number, number],
        scale: [0.5, 0.5, 0.5] as [number, number, number],
      },
      {
        id: 1,
        position: [0.5, 0.25, 0] as [number, number, number],
        rotation: [0, 0, 0] as [number, number, number],
        scale: [0.5, 0.5, 0.5] as [number, number, number],
        weight: 3,
      },
    ],
    depth: 2,
  };

  it("a schedule-less spec packs byte-identically to before the field existed (null and absent alike)", () => {
    const base = packGpuSystem({
      transforms: makeTransforms(3),
      finalTransform: null,
      symmetry: { order: 1, plane: "xz" },
      palette: "legacy",
    });
    const withNull = packGpuSystem({
      transforms: makeTransforms(3),
      finalTransform: null,
      symmetry: { order: 1, plane: "xz" },
      palette: "legacy",
      schedule: null,
    });
    expect(new Uint8Array(withNull.slots)).toEqual(new Uint8Array(base.slots));
    expect(base.slots.byteLength).toBe((3 + 1) * SLOT_STRIDE_BYTES);
    expect(base.scheduleCount).toBe(0);
    expect(base.scheduleDepth).toBe(0);
    expect(base.scheduleWeighted).toBe(false);
    // A dead block (depth 0) packs identically too — the one consumption
    // domain (resolveScheduleDepth) decides here exactly as on the CPU.
    const dead = packGpuSystem({
      transforms: makeTransforms(3),
      finalTransform: null,
      symmetry: { order: 1, plane: "xz" },
      palette: "legacy",
      schedule: { ...schedule, depth: 0 },
    });
    expect(new Uint8Array(dead.slots)).toEqual(new Uint8Array(base.slots));
  });

  it("appends affine-only B slots after the lens slot, with buildScheduleTable's cumulative weights", () => {
    const packed = packGpuSystem({
      transforms: makeTransforms(3),
      finalTransform: null,
      symmetry: { order: 1, plane: "xz" },
      palette: "legacy",
      schedule,
    });
    expect(packed.scheduleCount).toBe(2);
    expect(packed.scheduleDepth).toBe(2);
    expect(packed.scheduleWeighted).toBe(true);
    expect(packed.scheduleTotalWeight).toBe(4);
    expect(packed.slots.byteLength).toBe((3 + 1 + 2) * SLOT_STRIDE_BYTES);

    const f32 = new Float32Array(packed.slots);
    const u32 = new Uint32Array(packed.slots);
    const perSlot = SLOT_STRIDE_BYTES / 4;
    // B slot 0 sits at index transformCount + 1 = 4: its affine rows carry
    // the composed scale/translation (rowX = [0.5, 0, 0, -0.5]), cumWeight
    // is the running sum, and varCount/hasPost stay zero (affine-only —
    // applySlot on it is the plain affine, no draws).
    const b0 = 4 * perSlot;
    const aff0 = composeAffine(schedule.transforms[0]);
    expect(Array.from(f32.slice(b0, b0 + 4))).toEqual(
      [aff0.m[0], aff0.m[1], aff0.m[2], aff0.t[0]].map(Math.fround),
    );
    expect(f32[b0 + 66]).toBe(1); // cumWeight after entry 0.
    expect(u32[b0 + 64]).toBe(0); // varCount.
    expect(u32[b0 + 65]).toBe(0); // hasPost.
    const b1 = 5 * perSlot;
    const aff1 = composeAffine(schedule.transforms[1]);
    expect(Array.from(f32.slice(b1, b1 + 4))).toEqual(
      [aff1.m[0], aff1.m[1], aff1.m[2], aff1.t[0]].map(Math.fround),
    );
    expect(f32[b1 + 66]).toBe(4); // cumWeight after entry 1 (weight 3).
  });

  it("depth clamps through the shared domain at pack time", () => {
    const packed = packGpuSystem({
      transforms: makeTransforms(2),
      finalTransform: null,
      symmetry: { order: 1, plane: "xz" },
      palette: "legacy",
      schedule: { ...schedule, depth: 99 },
    });
    expect(packed.scheduleDepth).toBe(5);
  });
});

describe("packGpuParams schedule scalars", () => {
  it("writes the schedule four at their documented element offsets", () => {
    const buf = packGpuParams({
      projection: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
      width: 64,
      height: 64,
      transformCount: 3,
      baseTransformCount: 3,
      itersPerInvocation: 16,
      colorMode: 0,
      weighted: false,
      hasFinal: false,
      totalWeight: 3,
      numChains: 128,
      echoPalette: false,
      scheduleCount: 20,
      scheduleDepth: 3,
      scheduleWeighted: true,
      scheduleTotalWeight: 7.5,
      chaosEnabled: true,
    });
    const f32 = new Float32Array(buf);
    const u32 = new Uint32Array(buf);
    expect(buf.byteLength).toBe(PARAMS_BYTES);
    expect(u32[33]).toBe(20); // scheduleCount
    expect(u32[34]).toBe(3); // scheduleDepth
    expect(u32[35]).toBe(1); // scheduleWeighted
    expect(f32[36]).toBe(7.5); // scheduleTotalWeight
    expect(u32[37]).toBe(1); // chaosEnabled (byte 148, the old pad)
  });
});
