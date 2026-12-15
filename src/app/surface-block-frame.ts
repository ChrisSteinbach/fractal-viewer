/**
 * A CONTINUOUS-MOTION SURFACE BLOCK'S FRAME: what one in-place swap
 * installs, derived the way the session's entry derives its own. The block
 * player (main.ts) samples a leg through `surface-block-leg.ts`'s
 * `surfaceBlockLegSystem`, and every sample needs what the entry built for
 * the departure: the DE, the shade wire (one color and orbit-trap
 * coordinate per slot), the material wire, the compute create-target, and
 * the ball the frame's own DE certifies for the leg's placement
 * (`surface-block-leg.ts`'s `surfaceLegPlacementBall`). Every
 * derivation is imported from its owner: the DE builders, `surface-slots.ts`
 * and `balloon-de.ts`. So a swapped frame and a fresh entry of the same
 * system cannot disagree.
 *
 * The session's entry fixes everything here but the system
 * ({@link SurfaceBlockSession}): the route kind, the compute create-target's
 * balloon and floor flags, the hybrid schedule (which `lerpSystem` does not
 * carry and admission rule 2 holds equal at both ends), the shape trap, and whether the session's
 * material wire admitted optics. A block never tiles: the player refuses a
 * tiled leg in place and plays it classically, because the tiling's
 * resolution and the lattice camera are session-entry choreography.
 *
 * Main.ts's session entry builds its compute targets through
 * {@link surfaceComputeSwapTarget} too, so the target a swap plans and the
 * one the session was created from come from one definition.
 *
 * On a SET PATH a frame between the ends takes a
 * {@link SurfaceBlockShadeBlend}. Each keyframe resolves its palette over
 * its own map count, which one lerped system cannot reproduce, so the
 * frame shades every slot from the two keyframes' own colours and trap
 * coordinates, matched through the path's sources and lerped at `t`: a
 * duplicate wears its source map's colour, and no other map changes hue
 * when the leg starts.
 */
import {
  balloonBall,
  balloonBall4,
  balloonEnclosure,
} from "../fractal/balloon-de";
import { buildBulbDE } from "../fractal/bulb-de";
import type { BulbDE } from "../fractal/bulb-de";
import { buildEscapeDE } from "../fractal/escape-de";
import type { EscapeDE } from "../fractal/escape-de";
import { buildEscapeDE4 } from "../fractal/escape-de-4d";
import type { EscapeDE4 } from "../fractal/escape-de-4d";
import { buildMengerDE } from "../fractal/menger-de";
import type { MengerDE } from "../fractal/menger-de";
import { buildMengerDE4 } from "../fractal/menger-de-4d";
import type { MengerDE4 } from "../fractal/menger-de-4d";
import { resolveMengerTwist } from "../fractal/menger-twist";
import type { MorphSystem, SetAdmissibleEnds } from "../fractal/morph";
import { resolveShapeTrap } from "../fractal/shape-trap";
import { buildSurfaceDE } from "../fractal/surface-de";
import type { SurfaceBall, SurfaceDE } from "../fractal/surface-de";
import { buildSurfaceDE4 } from "../fractal/surface-de-4d";
import type { SurfaceDE4 } from "../fractal/surface-de-4d";
import type { SurfaceMaterialSlots } from "../fractal/surface-material-wire";
import type { TwistAuthored } from "../fractal/twist";
import type { HybridSchedule, ShapeTrap, Vec3 } from "../fractal/types";
import type {
  MengerComputeTarget,
  SurfaceComputeSessionSystem,
  SurfaceComputeTarget,
} from "./surface-compute";
import { chainTwistGate } from "./surface-eligibility";
import {
  ifsShadeSlots,
  surfaceForwardSlot,
  surfaceSlotColors,
  surfaceSlotMaterials,
  surfaceTrapIndices,
} from "./surface-slots";
import type { SurfaceSlot } from "./surface-slots";

/** The route kinds a block swaps in place: the compute renderer's
 * `SURFACE_COMPUTE_SWAP_KINDS`, and the WebGL retarget family's kinds. */
export type SurfaceBlockKind =
  "ifs" | "ifs4" | "escape" | "escape4" | "bulb" | "menger" | "menger4";

/** What the live session's entry fixed: the frame changes none of it. */
export interface SurfaceBlockSession {
  kind: SurfaceBlockKind;
  /** The compute create-target's balloon flag (descent kinds only). */
  balloon: boolean;
  /** The compute create-target's floor flag, as the entry resolved it: a
   * descent's floor yields to its balloon, a forward orbit's never has to. */
  groundPlane: boolean;
  schedule: HybridSchedule | null;
  /** The forward kinds' trap, which the compute kernels bake at create;
   * null for the descents and the Menger carve, and under a live twist. */
  shapeTrap: ShapeTrap | null;
  /** Whether the session's material wire admitted the optical model. */
  admitOptics: boolean;
}

/** The fields of a document {@link surfaceBlockSessionOf} reads. */
export interface SurfaceBlockSessionDocument {
  balloonEcho: boolean;
  groundPlane: boolean;
  schedule?: HybridSchedule | null;
  chainTwist?: TwistAuthored | null;
  shapeTrap?: ShapeTrap | null;
}

/**
 * The session a document's entry on `kind` creates, given the material wire
 * that entry installed (`materials`, the scene's stored session wire). The
 * flags resolve exactly as main.ts's entries resolve them. The chain twist
 * is not fixed here: each frame reads its own system's.
 */
export function surfaceBlockSessionOf(
  kind: SurfaceBlockKind,
  doc: SurfaceBlockSessionDocument,
  materials: SurfaceMaterialSlots | null,
): SurfaceBlockSession {
  const descent = kind === "ifs" || kind === "ifs4";
  const carve = kind === "menger" || kind === "menger4";
  const twisted = chainTwistGate(doc.chainTwist).verdict === "live";
  return {
    kind,
    balloon: descent && doc.balloonEcho,
    groundPlane: descent
      ? doc.groundPlane && !doc.balloonEcho
      : doc.groundPlane,
    schedule: doc.schedule ?? null,
    // A live twist refuses the trap (the eligibility's combination policy),
    // so a twisted chain's entry bakes none. The carve refuses it outright.
    shapeTrap: descent || carve || twisted ? null : (doc.shapeTrap ?? null),
    admitOptics: materials?.optics === true,
  };
}

/** A frame's DE, tagged with the route kind that built it. */
export type SurfaceBlockBuiltDE =
  | { kind: "ifs"; de: SurfaceDE }
  | { kind: "ifs4"; de: SurfaceDE4 }
  | { kind: "escape"; de: EscapeDE }
  | { kind: "escape4"; de: EscapeDE4 }
  | { kind: "bulb"; de: BulbDE }
  | { kind: "menger"; de: MengerDE }
  | { kind: "menger4"; de: MengerDE4 };

export interface SurfaceBlockFrame {
  built: SurfaceBlockBuiltDE;
  /** Per shade slot: `surface-slots.ts`'s colors and trap coordinates. A
   * forward orbit has its one slot, and so has a Menger carve. */
  colors: Vec3[];
  trapIndices: number[];
  materials: SurfaceMaterialSlots | null;
  /** The ball the frame's own DE certifies: what the leg's placement must
   * enclose ({@link surfaceBlockFrameBall}). */
  ball: SurfaceBall;
}

/**
 * A set-path frame's shading (`surface-block-leg.ts`'s
 * `surfaceBlockLegPath`): between the keyframes `from` and `to` at `t`.
 * Each keyframe resolves its palette over its OWN map count
 * (`surface-slots.ts`), which one lerped system cannot reproduce: its count
 * is the path's, so a duplicate map would take a hue of its own and every
 * other map's hue would shift at the leg's first frame.
 */
export interface SurfaceBlockShadeBlend {
  from: MorphSystem;
  to: MorphSystem;
  path: SetAdmissibleEnds;
  t: number;
}

/**
 * Each slot's colour and trap coordinate on a set-path frame: the two
 * keyframes' own, read through the path's source maps, lerped at `t`. A
 * duplicate wears its source's colour at the departure, and the arrival's
 * palette lands exactly at the arrival.
 */
function blendedSlotShade(
  slots: readonly SurfaceSlot[],
  blend: SurfaceBlockShadeBlend,
): { colors: Vec3[]; trapIndices: number[] } {
  // An active map always has a source at both ends; an inactive one has
  // no slot.
  const through = (source: readonly number[]): SurfaceSlot[] =>
    slots.map((slot) => ({
      baseIndex: Math.max(0, source[slot.baseIndex] ?? 0),
    }));
  const fromSlots = through(blend.path.fromSource);
  const toSlots = through(blend.path.toSource);
  const fromColors = surfaceSlotColors(blend.from.transforms, fromSlots);
  const toColors = surfaceSlotColors(blend.to.transforms, toSlots);
  const fromTraps = surfaceTrapIndices(blend.from.transforms, fromSlots);
  const toTraps = surfaceTrapIndices(blend.to.transforms, toSlots);
  const t = blend.t;
  return {
    colors: fromColors.map((c, i) => [
      c[0] + (toColors[i][0] - c[0]) * t,
      c[1] + (toColors[i][1] - c[1]) * t,
      c[2] + (toColors[i][2] - c[2]) * t,
    ]),
    trapIndices: fromTraps.map((v, i) => v + (toTraps[i] - v) * t),
  };
}

/** A descent frame's per-slot shading: the system's own, or a set-path
 * frame's blend. */
function descentSlotShade(
  transforms: MorphSystem["transforms"],
  slots: readonly SurfaceSlot[],
  blend: SurfaceBlockShadeBlend | null,
): { colors: Vec3[]; trapIndices: number[] } {
  if (blend !== null) return blendedSlotShade(slots, blend);
  return {
    colors: surfaceSlotColors(transforms, slots),
    trapIndices: surfaceTrapIndices(transforms, slots),
  };
}

/**
 * A built end's attractor bound about the ORIGIN, the bound a set path
 * prices its neutral fold walls from (`morph.ts`'s `SetPathBounds`): a 3D
 * IFS's raw bound is a ball about `boundCenter`, so its centre's distance
 * adds to the radius; a 4D one is origin-centred already. Only the union
 * kinds take a set path; a forward kind's own ball is returned for
 * completeness.
 */
export function surfaceBlockOriginBound(built: SurfaceBlockBuiltDE): number {
  if (built.kind === "ifs") {
    return Math.hypot(...built.de.boundCenter) + built.de.boundingRadius;
  }
  return built.de.boundingRadius;
}

/**
 * Build the frame `system` installs on `session`. A 3D IFS frame certifies
 * its raw attractor about `enclosureCenter`, the leg's placement centre for
 * this sample, when one is given. A set-path frame passes its `blend`,
 * which shades its slots from the two keyframes' own palettes.
 */
export function buildSurfaceBlockFrame(
  session: SurfaceBlockSession,
  system: MorphSystem,
  enclosureCenter: Vec3 | null = null,
  blend: SurfaceBlockShadeBlend | null = null,
): SurfaceBlockFrame {
  const { transforms, finalTransform, symmetry } = system;
  switch (session.kind) {
    case "ifs": {
      const de = buildSurfaceDE(transforms, finalTransform, symmetry, {
        condensationDepthBand: system.condensationDepthBand ?? undefined,
        schedule: session.schedule,
        ...(enclosureCenter ? { enclosureCenter } : {}),
      });
      const slots = ifsShadeSlots(de);
      const built: SurfaceBlockBuiltDE = { kind: "ifs", de };
      return {
        built,
        ...descentSlotShade(transforms, slots, blend),
        materials: surfaceSlotMaterials(
          transforms,
          slots,
          de.patternCalibration,
          de.visibleBoundingRadius,
          session.admitOptics,
        ),
        ball: surfaceBlockFrameBall(built),
      };
    }
    case "ifs4": {
      const de = buildSurfaceDE4(transforms, finalTransform, symmetry, {
        condensationDepthBand: system.condensationDepthBand ?? undefined,
        schedule: session.schedule,
      });
      const slots = ifsShadeSlots(de);
      const built: SurfaceBlockBuiltDE = { kind: "ifs4", de };
      return {
        built,
        ...descentSlotShade(transforms, slots, blend),
        materials: surfaceSlotMaterials(
          transforms,
          slots,
          de.patternCalibration,
          de.visibleBoundingRadius,
          session.admitOptics,
        ),
        ball: surfaceBlockFrameBall(built),
      };
    }
    case "escape":
      return forwardFrame(
        {
          kind: "escape",
          de: buildEscapeDE(
            transforms,
            finalTransform,
            symmetry,
            system.chainTwist,
          ),
        },
        transforms,
      );
    case "escape4":
      return forwardFrame(
        {
          kind: "escape4",
          de: buildEscapeDE4(
            transforms,
            finalTransform,
            symmetry,
            system.chainTwist,
          ),
        },
        transforms,
      );
    case "bulb":
      return forwardFrame(
        {
          kind: "bulb",
          de: buildBulbDE(
            transforms,
            finalTransform,
            symmetry,
            system.chainTwist,
          ),
        },
        transforms,
      );
    case "menger":
    case "menger4":
      return carveFrame(session.kind, system);
  }
}

/** A Menger carve's frame. The block is the subject, so the transforms are
 * dormant but for the one shade slot's colour, and no finish, pattern or
 * optics slot is read off them: the entry's classic wire. Throws, as the
 * other builders do on a system they refuse, for a block the resolver
 * refuses or one of the other dimension. */
function carveFrame(
  kind: "menger" | "menger4",
  system: MorphSystem,
): SurfaceBlockFrame {
  const resolution = system.mengerTwist
    ? resolveMengerTwist(system.mengerTwist)
    : { ok: false as const, reasons: ["the system has no Menger carve"] };
  if (!resolution.ok) throw new Error(resolution.reasons.join("; "));
  const construction = resolution.construction;
  if ((construction.dim === 4) !== (kind === "menger4")) {
    throw new Error("the Menger carve changes dimension");
  }
  const built: SurfaceBlockBuiltDE =
    kind === "menger4"
      ? { kind, de: buildMengerDE4(construction) }
      : { kind, de: buildMengerDE(construction) };
  return {
    built,
    colors: surfaceSlotColors(system.transforms, [
      surfaceForwardSlot(system.transforms),
    ]),
    trapIndices: [0],
    materials: null,
    ball: surfaceBlockFrameBall(built),
  };
}

/** A forward orbit's frame: the one slot its kernels' `firstChoice = 0`
 * shades, which is the first positive-weight transform. The optical model
 * is never admitted on a forward orbit (the entries' own gate). */
function forwardFrame(
  built: Extract<SurfaceBlockBuiltDE, { kind: "escape" | "escape4" | "bulb" }>,
  transforms: MorphSystem["transforms"],
): SurfaceBlockFrame {
  const slots = [surfaceForwardSlot(transforms)];
  return {
    built,
    colors: surfaceSlotColors(transforms, slots),
    trapIndices: [0],
    materials: surfaceSlotMaterials(
      transforms,
      slots,
      built.de.patternCalibration,
      built.de.boundingRadius,
      false,
    ),
    ball: surfaceBlockFrameBall(built),
  };
}

/**
 * The ball a session ENTERED on `built` places its focus, balloon and floor
 * under: what a leg's endpoints glide between. The scene's installs derive
 * exactly this (`placeSurfaceSystem`, `placeSurfaceSystem4`,
 * `placeForwardSystem` and their compute twins).
 */
export function surfaceBlockEntryBall(built: SurfaceBlockBuiltDE): SurfaceBall {
  switch (built.kind) {
    case "ifs":
      return balloonBall(built.de);
    case "ifs4":
      return balloonBall4(built.de);
    default:
      return { center: [0, 0, 0], radius: built.de.boundingRadius };
  }
}

/**
 * The ball a frame's own DE certifies, which the leg's placement must
 * enclose: a plain 3D IFS's enclosure about the centre its build was asked
 * for (`balloonEnclosure`), else the kind's own origin-centred ball, which
 * is already exact about the origin every such leg places about.
 */
export function surfaceBlockFrameBall(built: SurfaceBlockBuiltDE): SurfaceBall {
  return built.kind === "ifs"
    ? balloonEnclosure(built.de)
    : surfaceBlockEntryBall(built);
}

/** The forward kinds' shape-trap half of a compute create-target: the
 * shape the kernels bake, and the optional marching use of it. The live
 * pose rides every frame spec instead. */
export function surfaceComputeShapeTrapTarget(
  trap: ShapeTrap | null,
): Pick<
  Extract<SurfaceComputeTarget, { kind: "escape" }>,
  "shapeTrap" | "shapeTrapGeometry"
> {
  if (!trap) return {};
  const resolved = resolveShapeTrap(trap);
  return {
    shapeTrap: trap.shape,
    ...(resolved.geometry ? { shapeTrapGeometry: resolved } : {}),
  };
}

/** The flags a swap kind's compute create-target carries besides its DE. */
export interface SurfaceComputeSwapFlags {
  balloon: boolean;
  groundPlane: boolean;
  shapeTrap: ShapeTrap | null;
  tiling?: SurfaceComputeTarget["tiling"];
}

/**
 * The compute create-target for a swap kind's DE: session entry's and a
 * block frame's one definition. A descent carries the balloon; a forward
 * orbit carries the shape trap; a Menger carve carries neither, nor a
 * tiling (its gate refuses all three).
 */
export function surfaceComputeSwapTarget(
  built: SurfaceBlockBuiltDE,
  flags: SurfaceComputeSwapFlags,
): SurfaceComputeTarget | MengerComputeTarget {
  const tiling = flags.tiling;
  switch (built.kind) {
    case "ifs":
      return {
        kind: "ifs",
        de: built.de,
        balloon: flags.balloon,
        groundPlane: flags.groundPlane,
        tiling,
      };
    case "ifs4":
      return {
        kind: "ifs4",
        de: built.de,
        balloon: flags.balloon,
        groundPlane: flags.groundPlane,
        tiling,
      };
    case "escape":
      return {
        kind: "escape",
        de: built.de,
        groundPlane: flags.groundPlane,
        tiling,
        ...surfaceComputeShapeTrapTarget(flags.shapeTrap),
      };
    case "escape4":
      return {
        kind: "escape4",
        de: built.de,
        groundPlane: flags.groundPlane,
        tiling,
        ...surfaceComputeShapeTrapTarget(flags.shapeTrap),
      };
    case "bulb":
      return {
        kind: "bulb",
        de: built.de,
        groundPlane: flags.groundPlane,
        tiling,
        ...surfaceComputeShapeTrapTarget(flags.shapeTrap),
      };
    case "menger":
      return {
        kind: "menger",
        de: built.de,
        groundPlane: flags.groundPlane,
      };
    case "menger4":
      return {
        kind: "menger4",
        de: built.de,
        groundPlane: flags.groundPlane,
      };
  }
}

/** What `SurfaceComputeRenderer.setSystem` swaps in for `frame`. */
export function surfaceBlockComputeSystem(
  session: SurfaceBlockSession,
  frame: SurfaceBlockFrame,
): SurfaceComputeSessionSystem {
  return {
    target: surfaceComputeSwapTarget(frame.built, session),
    colors: frame.colors,
    trapIndices: frame.trapIndices,
    materials: frame.materials,
  };
}

/**
 * Why a frame's material wire cannot replace the session's in place, or
 * null. The wire's three compile gates (finish, pattern, optics) decide
 * each engine's program: the WebGL tracers rebuild on a gate change, and the
 * compute plan's shape includes them. A lane-only change is free on both.
 */
export function surfaceBlockMaterialsRefusal(
  live: SurfaceMaterialSlots | null,
  next: SurfaceMaterialSlots | null,
): string | null {
  const from = surfaceBlockMaterialGates(live);
  const to = surfaceBlockMaterialGates(next);
  return from === to ? null : `the material gates change (${from} to ${to})`;
}

/** A material wire's compile gates as one label: `classic`, or the gates
 * it opens joined by `+` (`finish+pattern`). Two wires with one label
 * share both engines' programs ({@link surfaceBlockMaterialsRefusal}). */
export function surfaceBlockMaterialGates(
  m: SurfaceMaterialSlots | null,
): string {
  return m === null
    ? "classic"
    : [
        m.finish ? "finish" : "",
        m.pattern ? "pattern" : "",
        m.optics ? "optics" : "",
      ]
        .filter(Boolean)
        .join("+");
}
