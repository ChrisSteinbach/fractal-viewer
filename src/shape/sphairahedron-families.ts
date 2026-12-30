/**
 * The shipped sphairahedron families and their policy: what each one reads,
 * its wall system and balls, the dimension it names and its open valid
 * region, and the construction-existence path ({@link buildSphairahedron})
 * that morph intermediates resolve through. The document's authored form and
 * its refusals are `sphairahedron.ts`.
 */

import {
  buildInfinite,
  makeFinite,
  RT2,
  RT3,
  wallSystem236,
  wallSystem244,
  wallSystem333,
  type BallSpec,
  type WallSystem,
} from "./sphairahedron-construction";
import {
  SPHAIRAHEDRON_FAMILIES,
  type SphairahedronConstruction,
  type SphairahedronFamilyId,
  type SphairahedronPlane,
} from "./sphairahedron-geometry";

/** A solved radius within `tol · max(1, threshold)` of its region threshold
 * is ON the boundary: admitted, disclosed degraded. */
export const SPHAIRAHEDRON_REGION_BOUNDARY_TOL = 1e-9;

export function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

// ------------------------------------------------------------ the families

/** The moduli each family reads, its defaults, and its region: per ball, the
 * tangency threshold to the wall the ball does NOT bound (the derived
 * reading of the appendix's boundary curves — module doc). The tetra
 * families have no free moduli and no region; the prism's single threshold
 * on its unpinned ball is Prop 3.12's wall-circle fit (r2 < 1 ⟺ z2² < 6). */
export interface SphairahedronFamily {
  dim: 3 | 4;
  label: string;
  reads: readonly ("za" | "zb" | "z2")[];
  defaults: { za?: number; zb?: number; z2?: number };
  balls: (m: { za?: number; zb?: number; z2?: number }) => BallSpec[];
  wallSystem: () => WallSystem;
  divide?: (dim: 3 | 4) => SphairahedronPlane;
  /** Ball name → (untouched wall, radius threshold): the region is every
   * ball STRICTLY clear of its untouched wall; ON the threshold is the
   * admitted boundary. */
  region: Readonly<Record<string, { wall: number; threshold: number }>>;
}

const PI3 = Math.PI / 3;

export const FAMILIES: Readonly<
  Record<SphairahedronFamilyId, SphairahedronFamily>
> = Object.freeze({
  tetra333: {
    dim: 3,
    label: "tetra 333",
    reads: [],
    defaults: {},
    // The arrows take the moduli record even when the family reads none:
    // a zero-parameter arrow loses the contextual return type and the
    // tuple-typed specs degrade to number[] pairs.
    balls: (_m) => [
      { corner: [0, 1], height: 0, theta: [PI3, PI3], radius: 1, name: "b" },
    ],
    wallSystem: () => wallSystem333(0.5),
    divide: (dim) => ({
      n: [0, 1, 0, 0].slice(0, dim),
      h: 0,
    }),
    region: {},
  },
  tetra4: {
    dim: 4,
    label: "tetra 333 (4D)",
    reads: [],
    defaults: {},
    balls: (_m) => [
      { corner: [0, 1], height: 0, theta: [PI3, PI3], radius: 1, name: "b" },
    ],
    wallSystem: () => wallSystem333(0.5),
    divide: (dim) => ({
      n: [0, 1, 0, 0].slice(0, dim),
      h: 0,
    }),
    region: {},
  },
  prism2: {
    dim: 3,
    label: "prism type 2",
    reads: ["z2"],
    defaults: { z2: 2 },
    balls: (m) => [
      {
        corner: [0, 1],
        height: m.z2 as number,
        theta: [PI3, PI3],
        name: "b2",
      },
      {
        corner: [0, 2],
        height: 0,
        theta: [Math.PI / 6, Math.PI / 2],
        radius: Math.sqrt(3),
        name: "b4",
      },
    ],
    wallSystem: () => wallSystem333(1),
    // Prop 3.12's wall-circle fit: the ball's circle radius on the wall,
    // ρ = r2·sin(π/3), must be below half the wall face width w/2 = √3,
    // which in the ball radius reads r2 < 2 ⟺ z2² < 6 (the open interval
    // (−√6, √6)). The pinned b4's own wall circle spans its whole wall
    // face BY DESIGN (the prism's second vertex) — inherent to the
    // construction, not a boundary.
    region: { b2: { wall: 0, threshold: 2 } },
  },
  cube1: {
    dim: 3,
    label: "cube type 1",
    reads: ["za", "zb"],
    defaults: { za: 0.5, zb: 1.0 },
    balls: (m) => [
      { corner: [0, 1], height: 0, theta: [PI3, PI3], name: "b2" },
      {
        corner: [0, 2],
        height: m.za as number,
        theta: [PI3, PI3],
        name: "b4",
      },
      {
        corner: [1, 2],
        height: m.zb as number,
        theta: [PI3, PI3],
        name: "b6",
      },
    ],
    wallSystem: () => wallSystem333(0.5),
    region: {
      b2: { wall: 2, threshold: 0.75 },
      b4: { wall: 1, threshold: 0.75 },
      b6: { wall: 0, threshold: 0.75 },
    },
  },
  cube4: {
    dim: 3,
    label: "cube type 4",
    reads: ["za", "zb"],
    defaults: { za: 0.4, zb: 0.3 },
    balls: (m) => [
      {
        corner: [0, 1],
        height: 0,
        theta: [Math.PI / 6, PI3],
        name: "b2",
      },
      {
        corner: [0, 2],
        height: m.za as number,
        theta: [PI3, PI3],
        name: "b4",
      },
      {
        corner: [1, 2],
        height: m.zb as number,
        theta: [PI3, Math.PI / 2],
        name: "b6",
      },
    ],
    wallSystem: () => wallSystem236(),
    region: {
      b2: { wall: 2, threshold: 2 * RT3 - 3 },
      b4: { wall: 1, threshold: 4 - 2 * RT3 },
      b6: { wall: 0, threshold: 4 * RT3 - 6 },
    },
  },
  cube9: {
    dim: 3,
    label: "cube type 9",
    reads: ["za", "zb"],
    defaults: { za: 0.3, zb: 0.2 },
    balls: (m) => [
      {
        corner: [0, 1],
        height: 0,
        theta: [Math.PI / 4, Math.PI / 4],
        name: "b2",
      },
      {
        corner: [0, 2],
        height: m.za as number,
        theta: [Math.PI / 2, Math.PI / 4],
        name: "b4",
      },
      {
        corner: [1, 2],
        height: m.zb as number,
        theta: [Math.PI / 4, Math.PI / 2],
        name: "b6",
      },
    ],
    wallSystem: () => wallSystem244(),
    region: {
      b2: { wall: 2, threshold: 0.5 },
      b4: { wall: 1, threshold: 1 / RT2 },
      b6: { wall: 0, threshold: 2 * RT2 - 2 },
    },
  },
});

export function isFamilyId(v: unknown): v is SphairahedronFamilyId {
  return (
    typeof v === "string" &&
    (SPHAIRAHEDRON_FAMILIES as readonly unknown[]).includes(v)
  );
}

/** The dimension an authored block's family names — `3`, `4`, or `null`
 * when the id is not a shipped family (absent, unknown, or not a string).
 * It reads ONLY the family: a block refused for any other reason still
 * names its dimension, so repairing that reason never flips the scene
 * between 3D and 4D. The scene-level dimension derivation is its caller. */
export function sphairahedronAuthoredDimension(
  authored: unknown,
): 3 | 4 | null {
  if (!isPlainObject(authored)) return null;
  const id = authored.family;
  return isFamilyId(id) ? FAMILIES[id].dim : null;
}

// ------------------------------------------------- region and construction

/** The region reading of a solved construction: which balls are past their
 * untouched-wall threshold (refusal reasons), which sit ON it (the
 * disclosed boundary). */
export function regionRead(
  family: SphairahedronFamily,
  names: readonly string[],
  radii: readonly number[],
): { reasons: string[]; boundary: boolean } {
  const reasons: string[] = [];
  let boundary = false;
  for (let i = 0; i < names.length; i++) {
    const entry = family.region[names[i]];
    if (!entry) continue;
    const r = radii[i];
    const tol =
      SPHAIRAHEDRON_REGION_BOUNDARY_TOL * Math.max(1, entry.threshold);
    if (r > entry.threshold + tol) {
      reasons.push(
        `ball ${names[i]}'s sphere crosses the wall it does not bound ` +
          `(radius ${r.toPrecision(6)} > ${entry.threshold.toPrecision(6)}): ` +
          "outside the family's valid region",
      );
    } else if (Math.abs(r - entry.threshold) <= tol) {
      boundary = true;
    }
  }
  return { reasons, boundary };
}

/**
 * Build the construction for a family at a moduli record — the
 * construction-existence path. Validates only what a construction needs
 * (finite moduli; the region is NOT checked here — the document resolver
 * owns it, and morph intermediates resolve through this path because the
 * region is not convex, module doc). Throws when the construction cannot
 * be built.
 */
export function buildSphairahedron(
  familyId: SphairahedronFamilyId,
  moduli: { za?: number; zb?: number; z2?: number },
  inversion?: { c: readonly number[]; r: number } | null,
): SphairahedronConstruction {
  const family = FAMILIES[familyId];
  const dim = family.dim;
  for (const key of family.reads) {
    const v = moduli[key];
    if (v !== undefined && !isFiniteNumber(v)) {
      throw new Error(`modulus ${key} ${String(v)} is not a finite number`);
    }
  }
  const filled: { za?: number; zb?: number; z2?: number } = {};
  for (const key of family.reads) {
    const v = moduli[key];
    filled[key] = v === undefined ? family.defaults[key] : v;
  }
  const specs = family.balls(filled);
  const { scene } = buildInfinite({
    dim,
    ws: family.wallSystem(),
    balls: specs,
    divide: family.divide?.(dim),
  });
  const names = specs.map((s) => s.name);
  const { boundary } = regionRead(family, names, scene.radii);
  const construction: SphairahedronConstruction = {
    dim,
    family: familyId,
    moduli: filled,
    finite: false,
    inversion: null,
    foldFaces: scene.foldFaces,
    pieces: scene.pieces,
    probe: scene.probe,
    divide: scene.divide,
    bound: scene.bound,
    seeds: scene.seeds,
    vertices: scene.vertices,
    foldCap: scene.foldCap,
    radii: scene.radii,
    ballCenters: scene.ballCenters,
    verification: scene.verification,
    regionBoundary: boundary,
  };
  if (inversion) {
    const fin = makeFinite(scene, inversion);
    return {
      ...construction,
      finite: true,
      inversion: { c: [...inversion.c], r: inversion.r },
      foldFaces: fin.foldFaces,
      pieces: fin.pieces,
      probe: fin.probe,
      bound: fin.bound,
      seeds: fin.seeds,
      vertices: fin.vertices,
    };
  }
  return construction;
}

export function ballNames(family: SphairahedronFamilyId): readonly string[] {
  return family === "prism2"
    ? ["b2", "b4"]
    : family === "tetra333" || family === "tetra4"
      ? ["b"]
      : ["b2", "b4", "b6"];
}
