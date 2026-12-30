/**
 * What one WebGPU compute Surface session traces: the target union, the
 * questions the host asks about a target's kind, and the few facts a target
 * alone decides. Pure and device-free: the planner, the frame loop, real
 * light and the leg verdict worker all read the same answers.
 */

import type { BulbDE } from "../fractal/bulb-de";
import type { EscapeDE } from "../fractal/escape-de";
import type { EscapeDE4 } from "../fractal/escape-de-4d";
import type { MengerDE } from "../fractal/menger-de";
import type { MengerDE4 } from "../fractal/menger-de-4d";
import type { ResolvedShapeTrap } from "../fractal/shape-trap";
import { shapeMeshIds, shapeSpecsMeshIds } from "../fractal/shapes";
import type { ShapeSpec } from "../fractal/types";
import type { MeshAssetId } from "../fractal/mesh-asset";
import type { SphairahedronDE } from "../fractal/sphairahedron-de";
import type { SphairahedronDE4 } from "../fractal/sphairahedron-de-4d";
import type { SphereInversionDE } from "../fractal/sphere-inversion";
import { surfaceShadeDeWidth } from "../fractal/surface-de";
import type { SurfaceDE } from "../fractal/surface-de-state";
import { surfaceShadeDeWidth4 } from "../fractal/surface-de-4d";
import type { SurfaceDE4 } from "../fractal/surface-de-state-4d";
import { packSphereInversionGpuTables } from "../fractal/surface-sphere-inversion-gpu";
import type { SphereInversionGpuTables } from "../fractal/surface-sphere-inversion-gpu";
import type { ResolvedTiling } from "../fractal/tiling";

/**
 * What one compute session traces: an IFS attractor descent (the fold and
 * fold-lens classes, `SurfaceDE` frozen at enter), an escape-time forward
 * orbit (`EscapeDE`, the systems `analyzeEscapeSystem` admits — the IFS
 * gate's complement), a Mandelbulb forward orbit (`BulbDE`, the systems
 * `analyzeBulbSystem` admits; structurally the escape kind one formula
 * over, so every branch below that names "escape" names this too), or a
 * 4D IFS descent (`SurfaceDE4`, the 4D cut — the systems
 * `analyzeSurfaceSystem4` admits; its rotor/slice VIEW is per-frame SPEC
 * state, never frozen here). The kind picks the kernel core, the params
 * packer and the maps buffer's layout; everything else — the bounded
 * march/shade host loop, the progressive presents, the failure ladder —
 * is shared.
 *
 * A fifth kind: a 4D escape-time forward orbit (`EscapeDE4`, the systems
 * `analyzeEscapeSystem4` admits — the 4D IFS gate's complement), which is
 * the first target that is BOTH forward and 4D. It takes the ifs4 kind's
 * per-frame `view4` and its `GpuMap4` maps layout, and the escape kind's
 * everything-else.
 *
 * An `ifs`/`ifs4` target's `balloon` flag, lifted to 4D with the rest,
 * compiles the kernels with the balloon inverted-union wrapper over
 * whichever core/lens the DE picks; the live balloon parameters then ride
 * every frame's spec (`SurfaceComputeFrameSpec.balloon` — the R slider's
 * live-per-frame door, view4's discipline). No FORWARD kind ever sets it
 * (the codegen throws for all three: a filled solid's echo swallows the
 * camera — the balloon's measured verdict for the escape solid,
 * re-measured on the Mandelbulb).
 */

export type SurfaceComputeTarget =
  | {
      kind: "ifs";
      de: SurfaceDE;
      balloon?: boolean;
      groundPlane?: boolean;
      tiling?: ResolvedTiling;
    }
  | {
      kind: "escape";
      de: EscapeDE;
      groundPlane?: boolean;
      tiling?: ResolvedTiling;
      /** The shape-trap channel's CREATE-TIME geometry (`AppState.shapeTrap`'s
       * shape): compiles the trap accumulator + baked SDF into the kernels
       * and grows their params struct; the LIVE pose/mode block then rides
       * every frame's spec (`SurfaceComputeFrameSpec.shapeTrap`). The three
       * FORWARD kinds only — the trap is the escape family's color channel
       * (the codegen throws for every descent core). */
      shapeTrap?: ShapeSpec;
      /** Optional marching use of that same baked shape. The live pose rides
       * the frame trap block; only the normalized enable/band compile here. */
      shapeTrapGeometry?: Pick<
        ResolvedShapeTrap,
        "geometry" | "geometryLevelMin" | "geometryLevelMax"
      >;
    }
  | {
      kind: "bulb";
      de: BulbDE;
      groundPlane?: boolean;
      tiling?: ResolvedTiling;
      shapeTrap?: ShapeSpec;
      shapeTrapGeometry?: Pick<
        ResolvedShapeTrap,
        "geometry" | "geometryLevelMin" | "geometryLevelMax"
      >;
    }
  | {
      kind: "escape4";
      de: EscapeDE4;
      groundPlane?: boolean;
      tiling?: ResolvedTiling;
      shapeTrap?: ShapeSpec;
      shapeTrapGeometry?: Pick<
        ResolvedShapeTrap,
        "geometry" | "geometryLevelMin" | "geometryLevelMax"
      >;
    }
  | {
      kind: "ifs4";
      de: SurfaceDE4;
      balloon?: boolean;
      groundPlane?: boolean;
      tiling?: ResolvedTiling;
    };

/**
 * The SPHERE-INVERSION kinds (docs/sphere-inversion-gpu.md): the scene-level
 * block's seed orbit on `core: "sphereInv"` / `"sphereInv4"`, named like the
 * Surface gate's routing kinds. The construction is FIXED AT CREATE (the
 * tables and header pack from `de` once; a construction edit is a session
 * restart), the ground plane composes, and `tiling` is declared absent so
 * the host's shared `target.tiling ?? null` reads stay typed. The 4D kind's
 * rotor/slice is per-frame `view4` state like every 4D kind's, and its slab
 * is refused at pack.
 *
 * Kept OUTSIDE {@link SurfaceComputeTarget} for now: that union's callers in
 * the app narrow "not forward" to the IFS kinds, which is exactly the
 * assumption these kinds break. The renderer accepts
 * {@link SurfaceComputeAnyTarget}; the app joins the two when it routes the
 * family.
 */
export type SphereInversionComputeTarget =
  | {
      kind: "sphereInversion";
      de: SphereInversionDE;
      groundPlane?: boolean;
      tiling?: undefined;
    }
  | {
      kind: "sphereInversion4";
      de: SphereInversionDE;
      groundPlane?: boolean;
      tiling?: undefined;
    };

/** Every kind the renderer can build. */
export type SurfaceComputeAnyTarget =
  | SurfaceComputeTarget
  | SphereInversionComputeTarget
  | MengerComputeTarget
  | SphairahedronComputeTarget;

/**
 * The MENGER kinds (the twisted mod-Menger carve family): the scene-level
 * block's construction on `core: "menger"` / `"menger4"`, named like the
 * Surface gate's routing kinds. The whole construction (the twist rows and
 * the levels) is packed from `de` into every frame's params, so nothing of
 * it is compiled in: an authored block edit restarts the session, and a
 * continuous-motion block swaps it in place
 * ({@link SurfaceComputeRenderer.setSystem}). The ground plane composes,
 * and `tiling` is declared absent (the carve refuses it at the gate).
 * Neither a descent nor a forward
 * orbit: the carve chain is bounded work by construction, so no frontier
 * width and no orbit bailout. The 4D kind's rotor/slice is per-frame
 * `view4` state like every 4D kind's, and its slab is refused at pack
 * (the carve estimator has no segment cover).
 *
 * Kept OUTSIDE {@link SurfaceComputeTarget} for the sphere-inversion
 * kinds' reason: that union's callers narrow "not forward" to the IFS
 * kinds, which is exactly the assumption these kinds break. The renderer
 * accepts {@link SurfaceComputeAnyTarget}; the app joins the two when it
 * routes the family.
 */
export type MengerComputeTarget =
  | {
      kind: "menger";
      de: MengerDE;
      groundPlane?: boolean;
      tiling?: undefined;
    }
  | {
      kind: "menger4";
      de: MengerDE4;
      groundPlane?: boolean;
      tiling?: undefined;
    };

/** The menger kinds, 3D and native 4D — bindingless, the construction on
 * the params variant block (the bulb/sphereInversion convention). */
export function isMengerTarget(
  target: SurfaceComputeAnyTarget,
): target is MengerComputeTarget {
  return target.kind === "menger" || target.kind === "menger4";
}

/**
 * The SPHAIRAHEDRON kinds (the sphairahedron family's limit-set render):
 * the scene-level block's construction on `core: "sphaira"` / `"sphaira4"`,
 * named like the Surface gate's routing kinds. The construction is FIXED
 * AT CREATE (the face/term/piece tables pack from `de` once into the
 * binding-1 table wire; a construction edit restarts the session), the
 * ground plane composes, and `tiling` is declared absent (the gate refuses
 * it). Neither a descent nor a forward orbit: the pass-restart face scan
 * is bounded work by the baked cap, so no frontier and no orbit bailout.
 * The 4D kind's rotor/slice is per-frame `view4` state like every 4D
 * kind's, and its slab is refused at pack (a segment through an inversion
 * bends — no certificate).
 *
 * Kept OUTSIDE {@link SurfaceComputeTarget} for the sphere-inversion
 * kinds' reason: that union's callers narrow "not forward" to the IFS
 * kinds, which is exactly the assumption these kinds break. The renderer
 * accepts {@link SurfaceComputeAnyTarget}; the app joins the two when it
 * routes the family.
 */
export type SphairahedronComputeTarget =
  | {
      kind: "sphairahedron";
      de: SphairahedronDE;
      groundPlane?: boolean;
      tiling?: undefined;
    }
  | {
      kind: "sphairahedron4";
      de: SphairahedronDE4;
      groundPlane?: boolean;
      tiling?: undefined;
    };

/** The sphairahedron kinds, 3D and native 4D — one shade slot per fold
 * face, the tables on binding 1 (the sphereInv convention). */
export function isSphairahedronTarget(
  target: SurfaceComputeAnyTarget,
): target is SphairahedronComputeTarget {
  return target.kind === "sphairahedron" || target.kind === "sphairahedron4";
}

/** The FORWARD-orbit kinds (escape, bulb, escape4): a forward orbit
 * rather than an inverse descent, so no descent lens and no frontier
 * width — and the same session-shaping consequences everywhere the host
 * loop asks "is this a descent?". Named once so a fourth forward core
 * cannot be added to one branch and missed in another.
 *
 * NOT "no maps buffer": the two ESCAPE kinds carry their formula chain on
 * the maps binding, so every maps-shaped branch names them before it
 * reaches this predicate — bulb is the one bindingless
 * kind. */
export function isForwardTarget(target: SurfaceComputeAnyTarget): target is
  | {
      kind: "escape";
      de: EscapeDE;
      groundPlane?: boolean;
      shapeTrap?: ShapeSpec;
      shapeTrapGeometry?: Pick<
        ResolvedShapeTrap,
        "geometry" | "geometryLevelMin" | "geometryLevelMax"
      >;
    }
  | {
      kind: "bulb";
      de: BulbDE;
      groundPlane?: boolean;
      shapeTrap?: ShapeSpec;
      shapeTrapGeometry?: Pick<
        ResolvedShapeTrap,
        "geometry" | "geometryLevelMin" | "geometryLevelMax"
      >;
    }
  | {
      kind: "escape4";
      de: EscapeDE4;
      groundPlane?: boolean;
      shapeTrap?: ShapeSpec;
      shapeTrapGeometry?: Pick<
        ResolvedShapeTrap,
        "geometry" | "geometryLevelMin" | "geometryLevelMax"
      >;
    } {
  return (
    target.kind === "escape" ||
    target.kind === "bulb" ||
    target.kind === "escape4"
  );
}

/** The inverse-DESCENT kinds (ifs, ifs4): the only ones whose DE carries a
 * fold final, condensation, a schedule or xaos. Named so "not forward" is
 * never read as "descent" — the sphere-inversion kinds are neither. */
export function isDescentTarget(
  target: SurfaceComputeAnyTarget,
): target is Extract<SurfaceComputeTarget, { kind: "ifs" | "ifs4" }> {
  return target.kind === "ifs" || target.kind === "ifs4";
}

/** The sphere-inversion kinds, 3D and native 4D. */
export function isSphereInversionTarget(
  target: SurfaceComputeAnyTarget,
): target is SphereInversionComputeTarget {
  return (
    target.kind === "sphereInversion" || target.kind === "sphereInversion4"
  );
}

const sphereInversionTables = new WeakMap<
  SphereInversionDE,
  SphereInversionGpuTables
>();

/** The packed table wire and header for a session's frozen construction,
 * packed once per DE (the maps buffer and every frame's params read it). */
export function sphereInversionGpuTablesFor(
  de: SphereInversionDE,
): SphereInversionGpuTables {
  let tables = sphereInversionTables.get(de);
  if (!tables) {
    tables = packSphereInversionGpuTables(de);
    sphereInversionTables.set(de, tables);
  }
  return tables;
}

/** Built-in mesh assets whose conservative atlas the frozen session reads. */
export function surfaceComputeTargetMeshIds(
  target: SurfaceComputeAnyTarget,
): MeshAssetId[] {
  if (isForwardTarget(target)) {
    return target.shapeTrap ? shapeMeshIds(target.shapeTrap) : [];
  }
  if (!isDescentTarget(target)) return [];
  const shapes =
    target.de.condensation?.emitters.map((emitter) => emitter.shape) ?? [];
  return shapeSpecsMeshIds(shapes);
}

/** The 4D kinds: the ones whose frame spec must carry `view4` (their
 * rotor/slice is per-FRAME state, never frozen at enter) and whose maps
 * ride the `GpuMap4` layout. `escape4` is in both this set and
 * {@link isForwardTarget}. */
export function isFourDTarget(target: SurfaceComputeAnyTarget): target is
  | {
      kind: "ifs4";
      de: SurfaceDE4;
      balloon?: boolean;
      groundPlane?: boolean;
    }
  | {
      kind: "escape4";
      de: EscapeDE4;
      groundPlane?: boolean;
      shapeTrap?: ShapeSpec;
    }
  | {
      kind: "sphereInversion4";
      de: SphereInversionDE;
      groundPlane?: boolean;
    }
  | {
      kind: "menger4";
      de: MengerDE4;
      groundPlane?: boolean;
    }
  | {
      kind: "sphairahedron4";
      de: SphairahedronDE4;
      groundPlane?: boolean;
    } {
  return (
    target.kind === "ifs4" ||
    target.kind === "escape4" ||
    target.kind === "sphereInversion4" ||
    target.kind === "menger4" ||
    target.kind === "sphairahedron4"
  );
}

/** Frontier width for the shade kernel's PROBE evals, the normal, shadow
 * and contact taps. They light a hit the full-width march already certified
 * and never decide geometry, so they run a narrower descent: width 4 where
 * the system expands few candidates, width 1 where it expands many
 * (`surfaceShadeDeWidth` and its 4D twin hold the rule; the measurements are
 * in `docs/fold-de-performance-brief.md`). Inert for the affine ladders and
 * the forward cores. Rerun the A/B with
 * `npm run bench:surface -- --display=:0 --surface-shade-width=1,4`. */
export function surfaceComputeShadeDeWidth(
  target: SurfaceComputeAnyTarget,
): number {
  return target.kind === "ifs"
    ? surfaceShadeDeWidth(target.de)
    : target.kind === "ifs4"
      ? surfaceShadeDeWidth4(target.de)
      : 1;
}
