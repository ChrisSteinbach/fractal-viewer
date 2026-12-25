/**
 * Resolve a Glass subject once per edit. Point systems share Flame's
 * generator. Formula subjects share Surface's CPU estimators, WGSL bodies,
 * packing and palette. A pose is an independent input to both routes.
 */
import {
  buildBulbDE,
  BULB_STEP_SCALE,
  bulbShapeTrap,
  estimateBulbDistance,
} from "../fractal/bulb-de";
import {
  buildEscapeDE,
  ESCAPE_STEP_SCALE,
  escapeShapeTrap,
  estimateEscapeDistance,
} from "../fractal/escape-de";
import {
  buildEscapeDE4,
  escapeShapeTrap4,
  estimateEscapeDistance4,
} from "../fractal/escape-de-4d";
import { type GlassPose, type GlassBall } from "../fractal/glass";
import {
  glassFormulaKernels,
  type GlassEstimator,
  type GlassFamily,
} from "../fractal/glass-formula";
import { buildMengerDE, estimateMengerDistance } from "../fractal/menger-de";
import {
  buildMengerDE4,
  estimateMengerDistance4,
} from "../fractal/menger-de-4d";
import { resolveMengerTwist } from "../fractal/menger-twist";
import { activeMeshSdfAtlas } from "../fractal/mesh-sdf-atlas-cache";
import type { MeshSdfAtlas } from "../fractal/mesh-shapes";
import type { ResolvedShapeTrap } from "../fractal/shape-trap";
import { shapeMeshIds } from "../fractal/shapes";
import {
  resolveSphairahedron,
  SPHAIRAHEDRON_STEP_SCALE,
  type SphairahedronConstruction,
} from "../fractal/sphairahedron";
import {
  buildSphairahedronDE,
  estimateSphairahedronDistance,
} from "../fractal/sphairahedron-de";
import { sphairahedronObjectBall } from "../fractal/sphairahedron-sample";
import {
  buildSphairahedronDE4,
  estimateSphairahedronDistance4,
} from "../fractal/sphairahedron-de-4d";
import {
  resolveSphereInversion,
  SPHERE_INVERSION_STEP_SCALE,
} from "../fractal/sphere-inversion";
import {
  buildSphereInversionDE,
  estimateSphereInversionDistance,
} from "../fractal/sphere-inversion-de";
import {
  buildSphereInversionDE4,
  estimateSphereInversionDistance4,
} from "../fractal/sphere-inversion-de-4d";
import {
  packBulbGpuParams,
  packEscapeGpuParams,
  packEscapeGpuMaps,
  packEscape4GpuParams,
  packEscape4GpuMaps,
  packMengerGpuParams,
  packMenger4GpuParams,
  packSphairaGpuParams,
  packSphaira4GpuParams,
  packSphairaGpuTables,
  packSphereInversionGpuParams,
  packSphereInversion4GpuParams,
  type SurfaceGpuKernelOptions,
} from "../fractal/surface-de-gpu";
import { dielectricIntrinsicPoint } from "../fractal/surface-dielectric";
import { packSphereInversionGpuTables } from "../fractal/surface-sphere-inversion-gpu";
import type { Vec3, Vec4 } from "../fractal/types";
import {
  glassColoringPalette,
  glassFormulaColoring,
  glassFormulaColorSource,
  glassPointColoring,
  glassShapeTrap,
  type GlassColoring,
} from "./glass-color";
import type { AppState } from "./state";
import { glassForwardCore, glassForwardRefusal } from "./surface-eligibility";
import { glassUsesExactSpheres } from "./surface-optics-backend";

export interface GlassFormula extends ReturnType<typeof glassFormulaKernels> {
  key: string;
  /** Baked distances for the mesh shapes of a trap, and whether they are part
   * of the object or only color it. */
  meshes?: { atlas: MeshSdfAtlas; geometry: boolean };
  ball: GlassBall;
  fourD: boolean;
  palette: Vec3[];
  maps?: Float32Array;
  params: (pose: GlassPose | null) => ArrayBuffer;
  oracle: (pose: GlassPose | null) => GlassEstimator;
}

/** The trap that a formula's skin shows: as a shape of its own, or as the
 * chosen color. An authored trap that is neither costs nothing. */
function trapInUse(state: AppState, family: GlassFamily) {
  const trap = glassShapeTrap(state, family);
  const colored = glassFormulaColorSource(state, family) === "shapeTrap";
  return trap?.geometry || colored ? trap : null;
}

/** Preserve the formula families' subject precedence. A Surface refusal
 * on a point system is immaterial here, including nonlinear variations,
 * schedules, and noncontractive intermediate morphs. A formula that its own
 * twist or trap leaves without an estimator is refused like a broken block. */
export function glassFamily(state: AppState): GlassFamily | null {
  if (state.sphereInversion) {
    const res = resolveSphereInversion(state.sphereInversion);
    if (!res.ok) throw new Error(res.reasons.join(". "));
    return res.construction.dim === 4 ? "sphereInv4" : "sphereInv";
  }
  if (state.mengerTwist) {
    const res = resolveMengerTwist(state.mengerTwist);
    if (!res.ok) throw new Error(res.reasons.join(". "));
    return res.construction.dim === 4 ? "menger4" : "menger";
  }
  if (state.sphairahedron) {
    const res = resolveSphairahedron(state.sphairahedron);
    if (!res.ok) throw new Error(res.reasons.join(". "));
    return res.construction.dim === 4 ? "sphaira4" : "sphaira";
  }
  const core = glassForwardCore(state);
  const refusal = core ? null : glassForwardRefusal(state);
  if (refusal) throw new Error(refusal);
  return core;
}

function view(pose: GlassPose | null) {
  if (!pose) throw new Error("Missing Glass slice pose.");
  return { rotor: pose.rotor, w0: pose.slice, sliceHalfW: 0 };
}

let sphairaFit:
  { key: string; ball: SphairahedronConstruction["bound"] } | undefined;

/** The measured object, never the DE's march ball: Glass sizes its volume,
 * coating, room and camera on it. Kept for the last construction, since a
 * formula is rebuilt on every document edit. */
function sphairaBall(construction: SphairahedronConstruction) {
  const key = JSON.stringify([construction.foldFaces, construction.pieces]);
  if (sphairaFit?.key !== key)
    sphairaFit = { key, ball: sphairahedronObjectBall(construction) };
  return sphairaFit.ball;
}

type Formula = Pick<GlassFormula, "maps" | "params"> & {
  radius: number;
  center?: readonly number[];
  stepScale: number;
  trap?: ResolvedShapeTrap | null;
  sphereInversionShape?: SurfaceGpuKernelOptions["sphereInversionShape"];
} & (
    | { distance: (p: Vec3) => number; trapAt?: (p: Vec3) => number }
    | { distance4: (p: Vec4) => number; trapAt4?: (p: Vec4) => number }
  );

function formula(state: AppState, family: GlassFamily): Formula {
  const run = { itemCount: 1 };
  const trap = trapInUse(state, family);
  const system = [
    state.transforms,
    state.finalTransform ?? null,
    state.symmetry,
    state.chainTwist ?? null,
  ] as const;
  switch (family) {
    case "escape": {
      const de = buildEscapeDE(...system);
      return {
        radius: de.boundingRadius,
        stepScale: ESCAPE_STEP_SCALE,
        trap,
        distance: (p) => estimateEscapeDistance(de, p, undefined, trap),
        trapAt: trap ? (p) => escapeShapeTrap(de, trap, p) : undefined,
        maps: packEscapeGpuMaps(de),
        params: () => packEscapeGpuParams(de, run, null, trap),
      };
    }
    case "escape4": {
      const de = buildEscapeDE4(...system);
      return {
        radius: de.boundingRadius,
        stepScale: ESCAPE_STEP_SCALE,
        trap,
        distance4: (p) => estimateEscapeDistance4(de, p, undefined, trap),
        trapAt4: trap ? (p) => escapeShapeTrap4(de, trap, p) : undefined,
        maps: packEscape4GpuMaps(de),
        params: (p) => packEscape4GpuParams(de, view(p), run, null, trap),
      };
    }
    case "bulb": {
      const de = buildBulbDE(...system);
      return {
        radius: de.boundingRadius,
        stepScale: BULB_STEP_SCALE,
        trap,
        distance: (p) => estimateBulbDistance(de, p),
        trapAt: trap ? (p) => bulbShapeTrap(de, trap, p) : undefined,
        params: () => packBulbGpuParams(de, run, null, trap),
      };
    }
    case "menger":
    case "menger4": {
      const res = state.mengerTwist && resolveMengerTwist(state.mengerTwist);
      if (!res?.ok) throw new Error("Invalid Menger construction.");
      if (family === "menger4") {
        const de = buildMengerDE4(res.construction);
        return {
          radius: de.visibleBoundingRadius,
          stepScale: de.stepScale,
          distance4: (p) => estimateMengerDistance4(de, p),
          params: (p) => packMenger4GpuParams(de, view(p), run),
        };
      }
      const de = buildMengerDE(res.construction);
      return {
        radius: de.visibleBoundingRadius,
        stepScale: de.stepScale,
        distance: (p) => estimateMengerDistance(de, p),
        params: () => packMengerGpuParams(de, run),
      };
    }
    case "sphaira":
    case "sphaira4": {
      const res =
        state.sphairahedron && resolveSphairahedron(state.sphairahedron);
      if (!res?.ok) throw new Error("Invalid sphairahedron construction.");
      const stepScale = SPHAIRAHEDRON_STEP_SCALE;
      const { radius, center } = sphairaBall(res.construction);
      if (family === "sphaira4") {
        const de = buildSphairahedronDE4(res.construction);
        return {
          radius,
          center,
          stepScale,
          distance4: (p) => estimateSphairahedronDistance4(de, p),
          maps: packSphairaGpuTables(de),
          params: (p) => packSphaira4GpuParams(de, view(p), run),
        };
      }
      const de = buildSphairahedronDE(res.construction);
      return {
        radius,
        center,
        stepScale,
        distance: (p) => estimateSphairahedronDistance(de, p),
        maps: packSphairaGpuTables(de),
        params: () => packSphairaGpuParams(de, run),
      };
    }
    case "sphereInv":
    case "sphereInv4": {
      const res =
        state.sphereInversion && resolveSphereInversion(state.sphereInversion);
      if (!res?.ok) throw new Error("Invalid sphere inversion construction.");
      const de =
        family === "sphereInv4"
          ? buildSphereInversionDE4(res.construction)
          : buildSphereInversionDE(res.construction);
      const tables = packSphereInversionGpuTables(de);
      const shared = {
        radius: de.boundingRadius,
        stepScale: SPHERE_INVERSION_STEP_SCALE,
        maps: tables.data,
        sphereInversionShape: {
          generators: tables.generatorCount,
          depth: tables.depth,
        },
      };
      return family === "sphereInv4"
        ? {
            ...shared,
            distance4: (p) => estimateSphereInversionDistance4(de, p),
            params: (p) => packSphereInversion4GpuParams(tables, view(p), run),
          }
        : {
            ...shared,
            distance: (p) => estimateSphereInversionDistance(de, p),
            params: () => packSphereInversionGpuParams(tables, run),
          };
    }
  }
}

export function glassFormula(
  state: AppState,
  family: GlassFamily,
): GlassFormula {
  const f = formula(state, family);
  const c = f.center;
  const center: Vec4 = c ? [c[0], c[1], c[2], c[3] ?? 0] : [0, 0, 0, 0];
  const ball = { center, radius: f.radius, extent: f.radius };
  const color = glassFormulaColorSource(state, family);
  const palette = glassColoringPalette(glassFormulaColoring(state, family));
  const meshIds = f.trap ? shapeMeshIds(f.trap.spec) : [];
  const key = JSON.stringify([
    family,
    state.transforms,
    state.finalTransform,
    state.symmetry,
    state.chainTwist,
    state.mengerTwist,
    state.sphairahedron,
    state.sphereInversion,
    f.trap,
    color,
    palette,
  ]);
  return {
    key,
    meshes: meshIds.length
      ? { atlas: activeMeshSdfAtlas(meshIds), geometry: !!f.trap?.geometry }
      : undefined,
    params: f.params,
    maps: f.maps,
    palette,
    ...glassFormulaKernels(
      family,
      color,
      f.trap ?? null,
      f.sphereInversionShape,
    ),
    ball,
    fourD: "distance4" in f,
    oracle(pose) {
      const { stepScale } = f;
      const colored = color === "shapeTrap";
      if ("distance" in f) {
        const { distance, trapAt: trap } = f;
        return {
          family,
          stepScale,
          distance,
          trap: colored ? trap : undefined,
        };
      }
      if (!pose) throw new Error("Missing Glass slice pose.");
      const { rotor, slice: w0 } = pose;
      const inverse = rotor.map(
        (_, i) => rotor[(i % 4) * 4 + Math.floor(i / 4)],
      );
      const intrinsic = (p: Vec3) => dielectricIntrinsicPoint(inverse, w0, p);
      const { distance4, trapAt4 } = f;
      return {
        family,
        stepScale,
        lattice:
          family === "escape4" ? { pose, distance: distance4 } : undefined,
        distance: (p) => distance4(intrinsic(p)),
        trap: colored && trapAt4 ? (p) => trapAt4(intrinsic(p)) : undefined,
      };
    },
  };
}

/** What Glass draws: exact clear balls, a formula family through its own
 * estimator, or a skin grown on the points of a system of maps. */
export type GlassSubject = "exact" | "points" | GlassFamily;

/** Null when the document's subject block is invalid: Glass refuses it. */
export function glassSubject(state: AppState): GlassSubject | null {
  if (glassUsesExactSpheres(state.sphereInversion)) return "exact";
  try {
    return glassFamily(state) ?? "points";
  } catch {
    return null;
  }
}

/** Which renderer colors a Glass document, and with what. Exact sphere
 * inversion is clear and has no coloring. Refused subjects have neither. */
export type GlassColorRoute =
  | { subject: "exact" }
  | { subject: "formula"; family: GlassFamily; coloring: GlassColoring }
  | { subject: "points"; coloring: GlassColoring };

export function glassColorRoute(state: AppState): GlassColorRoute | null {
  const subject = glassSubject(state);
  if (subject === null) return null;
  if (subject === "exact") return { subject };
  if (subject === "points")
    return { subject, coloring: glassPointColoring(state) };
  return {
    subject: "formula",
    family: subject,
    coloring: glassFormulaColoring(state, subject),
  };
}
