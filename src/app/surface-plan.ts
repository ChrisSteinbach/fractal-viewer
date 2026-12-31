/**
 * What a Surface session draws, decided before anything is touched.
 *
 * {@link planSurface} reads the scene and what the browser can do, and answers
 * with a plan: the estimator, the engine, the materials, what the camera should
 * frame and what the panel has to say. It has no effect of its own, so every
 * kind of scene can be checked without a browser. `surface-session.ts` carries
 * the plan out.
 *
 * Which KIND of object a scene is, the gate says (`surface-eligibility.ts`),
 * for the button and for this alike. The kinds that a timeline leg can swap in
 * place are built by the leg's own builder (`surface-block-frame.ts`), so a
 * session draws the same whether it is entered or swapped into.
 */
import type { SurfaceCalls } from "../surface/surface-scene";
import {
  chamberContentFit,
  poseTilingForContent,
} from "../chaos/chamber-content";
import type { LatticePresentationPolicy } from "../shape/lattice-march";
import { buildSphairahedronDE } from "../distance/sphairahedron-de";
import { buildSphairahedronDE4 } from "../distance/sphairahedron-de-4d";
import { resolveSphairahedron } from "../shape/sphairahedron";
import {
  resolveSphereInversion,
  sphereInversionGenerationSlots,
} from "../shape/sphere-inversion";
import { buildSphereInversionDE } from "../distance/sphere-inversion-de";
import { buildSphereInversionDE4 } from "../distance/sphere-inversion-de-4d";
import { deHasFolds } from "../distance/surface-de-query";
import {
  surfaceOriginVisibleRadius,
  type SurfaceDE,
} from "../bounds/surface-de-state";
import { deHasFolds4 } from "../distance/surface-de-query-4d";
import { slabSupported4 } from "../distance/surface-de-4d";
import type { SurfaceDE4 } from "../bounds/surface-de-state-4d";
import type { SurfaceMaterialSlots } from "../distance/surface-material-wire";
import { SURFACE_LENS_SWIRL } from "../shape/swirl-lens";
import {
  isLatticeTilingSpec,
  isResolvedLatticeTiling,
  resolveTiling,
  type ResolvedLatticeTiling,
  type ResolvedTiling,
} from "../shape/tiling";
import type { Vec3 } from "../shape/vec";
import { GLASS_WEBGPU_REASON } from "./glass-view";
import type { SurfaceSessionKind } from "./panel-applicability";
import {
  surfaceWebglDetail,
  type SurfaceComputeBlock,
} from "../browser/render-backend";
import { morphSystemOf } from "./state-composition";
import { setSurfaceRealLight } from "./state-renderers";
import type { AppState } from "./state-model";
import {
  buildSurfaceBlockFrame,
  surfaceBlockSessionOf,
  surfaceComputeSwapTarget,
  type SurfaceBlockBuiltDE,
  type SurfaceBlockKind,
  type SurfaceBlockSession,
} from "./surface-block-frame";
import type { SurfaceComputeAnyTarget } from "../surface/surface-compute-target";
import { SURFACE_MAX_MAPS } from "../surface/surface-system-program";
import {
  MENGER_BALLOON_REFUSAL,
  sphairahedronSessionRefusal,
  sphereInversionSessionRefusal,
} from "./surface-eligibility-subjects";
import {
  surfaceComputePreferred,
  surfaceTakesMinutesOnWebgl,
} from "./surface-eligibility-engine";
import { surfaceEligibilityOf } from "./surface-eligibility";
import { sphereInversionGlassMaterials } from "./surface-optics-backend";
import {
  newSurfaceSession,
  type SurfaceSessionFacts,
} from "./surface-session-facts";
import {
  sphairahedronShadeSlots,
  sphereInversionShadeSlots,
} from "../distance/surface-slots";
import type { Ui } from "./ui";

/** What the browser can do for a session. */
export interface SurfaceMeans {
  /** WebGPU may draw it (webgpu-access.ts). */
  readonly compute: boolean;
  /** `?surfacecompute`: it draws even what WebGL would draw quicker. */
  readonly computeForced: boolean;
  /** Whether the browser has WebGPU at all, and what was said against it: the
   * progress row of a WebGL session tells. */
  readonly computeSupported: boolean;
  readonly computeRefusal: SurfaceComputeBlock | null;
}

export interface SurfaceOrder {
  readonly doc: AppState;
  readonly means: SurfaceMeans;
  /** The Glass button's exact spheres (glassUsesExactSpheres). */
  readonly glass: boolean;
  /** Nobody pressed a button for it: a link or a ready-made scene did. */
  readonly unasked: boolean;
  /** Another fade for the endless lattice than the shipped one, for
   * measurements. */
  readonly latticeFade?: LatticePresentationPolicy;
}

/** The session does not start, and this says why. */
export interface SurfaceRefusal {
  readonly refusal: string;
  /** A word in passing, not an answer to whoever opened the scene. */
  readonly inPassing: boolean;
}

/** What the camera should show when the scene has just been opened: a ball
 * about the origin, or one cell of a lattice. */
export type SurfaceFraming =
  | { readonly ball: number }
  | { readonly cell: ResolvedLatticeTiling; readonly fourD: boolean };

/** The scene's ways into a session, one for each kind and engine. */
export type SurfaceInstaller = {
  readonly surface: SurfaceCalls<
    | "enterSurfaceCompute4Session"
    | "enterSurfaceComputeBulbSession"
    | "enterSurfaceComputeEscape4Session"
    | "enterSurfaceComputeEscapeSession"
    | "enterSurfaceComputeMengerSession"
    | "enterSurfaceComputeSession"
    | "enterSurfaceComputeSphairahedronSession"
    | "enterSurfaceComputeSphereInversionSession"
    | "setBulbSystem"
    | "setEscapeSystem"
    | "setMengerSystem"
    | "setSphairahedronSystem"
    | "setSphereInversionSystem"
    | "setSurfaceSystem"
    | "setSurfaceSystem4"
  >;
};

export interface SurfacePlan {
  /** What holds until the session ends. */
  readonly facts: SurfaceSessionFacts;
  /** The kind whose rows the panel shows. */
  readonly panel: SurfaceSessionKind;
  /** Why the slice has no thickness, for the panel. */
  readonly slabReason: SurfaceSlabReason;
  /** Finishes, patterns and glass by shade slot, or null where all are plain.
   * Both engines take them. */
  readonly materials: SurfaceMaterialSlots | null;
  /** Null where the cloud's own framing fits the object already. */
  readonly framing: SurfaceFraming | null;
  /** What WebGPU is asked to draw, or null: the session runs on WebGL. */
  readonly compute: {
    readonly target: SurfaceComputeAnyTarget;
    readonly colors: Vec3[];
    readonly traps: number[];
  } | null;
  /** Hand the object to the scene, for the engine that was chosen. */
  readonly install: (scene: SurfaceInstaller) => void;
  /** The system that WebGL draws quicker with an empty-space grid
   * (surface-grid-requests.ts). */
  readonly grid: { readonly de: SurfaceDE; readonly tiled: boolean } | null;
}

type SurfaceSlabReason = Parameters<Ui["setFourDSlabAvailable"]>[1];

const refuse = (refusal: string): SurfaceRefusal => ({
  refusal,
  inPassing: false,
});

/** What to draw, or why nothing is. Throws where a builder refuses a system
 * that the gate let through, which is a hole in the gate. */
export function planSurface(order: SurfaceOrder): SurfacePlan | SurfaceRefusal {
  const { doc, means, glass, unasked } = order;
  if (glass && !means.compute) return refuse(GLASS_WEBGPU_REASON);
  // The button has asked the gate already. A timeline, a restored scene and an
  // edit during the session come without the button, and a scheduled system that
  // cannot be descended must never reach a kind that ignores the schedule.
  const { status, kind, note } = surfaceEligibilityOf(
    glass ? { ...doc, shapeTrap: null, tiling: null } : doc,
    { computeAvailable: means.compute },
  );
  if (status === "ineligible" || kind === null) {
    return refuse(
      `Surface is unavailable: ${note ?? "this document has no supported surface estimator"}.`,
    );
  }
  if (unasked && !means.compute && surfaceTakesMinutesOnWebgl(doc, kind)) {
    return refuse(
      "Without WebGPU this scene takes many minutes to draw. Press Surface to start.",
    );
  }
  if (
    !glass &&
    doc.tiling &&
    isLatticeTilingSpec(doc.tiling) &&
    doc.balloonEcho
  ) {
    return refuse(
      "Lattice tiling is unavailable with Balloon: the infinite set has no finite enclosing ball. Choose finite reflections or turn Balloon off.",
    );
  }
  switch (kind) {
    case "sphereInversion":
    case "sphereInversion4":
      return planSphereInversion(order);
    case "sphairahedron":
    case "sphairahedron4":
      return planSphairahedron(order);
    case "menger":
    case "menger4":
      if (doc.balloonEcho)
        return { refusal: MENGER_BALLOON_REFUSAL, inPassing: true };
      return planSystem(order, kind);
    default:
      return planSystem(order, kind);
  }
}

/** The panel's rows for each kind, 3D and 4D alike. */
const PANEL_KIND: Readonly<Record<SurfaceBlockKind, SurfaceSessionKind>> = {
  ifs: "ifs",
  ifs4: "ifs",
  escape: "escape",
  escape4: "escape",
  bulb: "bulb",
  menger: "menger",
  menger4: "menger",
};

/** Maps that contract, whose estimator descends to the set, and in all the
 * other kinds one orbit followed forward or a carve. */
type Descent = Extract<SurfaceBlockBuiltDE, { kind: "ifs" | "ifs4" }>;
const descends = (built: SurfaceBlockBuiltDE): built is Descent =>
  built.kind === "ifs" || built.kind === "ifs4";

/** A scene of transforms, or a Menger carve: whatever a timeline leg can swap
 * in place. */
function planSystem(order: SurfaceOrder, kind: SurfaceBlockKind): SurfacePlan {
  const { doc, means } = order;
  const session = surfaceBlockSessionOf(kind, doc);
  const { built, colors, trapIndices, materials } = buildSurfaceBlockFrame(
    session,
    morphSystemOf(doc),
  );
  const preferred = (scene: AppState): boolean =>
    built.kind !== "ifs" ||
    surfaceComputePreferred(built.de, scene, true, means.computeForced);
  const compute = means.compute && preferred(doc);
  const fourD = kind === "ifs4" || kind === "escape4" || kind === "menger4";
  const tiling = tilingOf(order, built, fourD);
  const lattice = tiling && isResolvedLatticeTiling(tiling) ? tiling : null;
  const slab = slabOf(built, lattice !== null);
  const { boundingRadius } = built.de;
  return {
    facts: {
      ...newSurfaceSession(doc),
      is4D: fourD,
      slabAvailable: slab.available,
      blockKind: kind,
      latticePresentation: lattice?.presentation ?? null,
      forwardRadius: descends(built) ? null : boundingRadius,
      computeForRealLight:
        compute && !preferred(setSurfaceRealLight(doc, undefined)),
      webglDetail: compute
        ? null
        : webglDetail(
            means,
            built.kind !== "ifs" ||
              deHasFolds(built.de) ||
              built.de.foldFinal !== null,
          ),
      blankNotice: blankNotice(built),
    },
    panel: PANEL_KIND[kind],
    slabReason: slab.reason,
    materials,
    // The cloud of a map that does not contract is debris inside the object,
    // so the camera that fits it opens on a featureless wall.
    framing: !descends(built)
      ? { ball: boundingRadius }
      : lattice && { cell: lattice, fourD },
    compute: compute
      ? {
          target: surfaceComputeSwapTarget(built, {
            ...session,
            tiling: tiling ?? undefined,
          }),
          colors,
          traps: trapIndices,
        }
      : null,
    install: (scene) => {
      if (compute) enterCompute(scene, built, session, tiling);
      else installWebgl(scene, built, colors, trapIndices, session, tiling);
    },
    grid:
      built.kind === "ifs" && !compute
        ? { de: built.de, tiled: tiling !== null }
        : null,
  };
}

/** Why the session runs on WebGL, where WebGPU would have been its home. */
const webglDetail = (
  { computeSupported, computeRefusal }: SurfaceMeans,
  computeShaped: boolean,
): string | null =>
  surfaceWebglDetail({
    computeShaped,
    supported: computeSupported,
    block: computeRefusal,
  });

/**
 * The scene's tiling, sized by the radius that the kind's own estimator works
 * with: the wrappers of both engines throw at any other. A descent's reaches
 * from the origin to everything that is visible, a forward orbit's is its
 * marching ball.
 *
 * A clip that the document gives no place is put where the tiled content is:
 * shapes from the catalog are of unit size about the origin, the content of
 * every shipped system sits 0.4 to 1.6 units away, and a clip that meets
 * nothing leaves an empty picture. A forward orbit's content is its ball, for
 * its cloud is debris. The document keeps the clip as it is written.
 */
function tilingOf(
  { doc, latticeFade }: SurfaceOrder,
  built: SurfaceBlockBuiltDE,
  fourD: boolean,
): ResolvedTiling | null {
  const radius = descends(built)
    ? surfaceOriginVisibleRadius(built.de)
    : built.de.boundingRadius;
  const tiling = resolveTiling(doc.tiling, radius, latticeFade);
  if (!tiling) return null;
  const content = descends(built)
    ? chamberContentFit(
        doc.transforms,
        doc.finalTransform ?? null,
        tiling,
        fourD,
        doc.symmetry,
        doc.schedule ?? null,
      )
    : { center: [0, 0, 0] as Vec3, radius };
  return poseTilingForContent(tiling, content);
}

/** Whether the slice of a 4D session can have a thickness, and the reason that
 * the panel gives where it cannot. */
function slabOf(
  built: SurfaceBlockBuiltDE,
  lattice: boolean,
): { available: boolean; reason: SurfaceSlabReason } {
  switch (built.kind) {
    case "ifs4": {
      // Folds and finite reflections take one (docs/surface-slice-thickness.md).
      if (lattice) return { available: false, reason: "tiling" };
      if (slabSupported4(built.de)) return { available: true, reason: null };
      const swirl = built.de.foldFinal?.foldKind === SURFACE_LENS_SWIRL;
      return { available: false, reason: swirl ? "swirl" : "condensation" };
    }
    case "escape4":
      // One orbit cannot follow a segment through the maps, at any thickness.
      return { available: false, reason: null };
    case "menger4":
      return { available: false, reason: "menger" };
    default:
      return { available: true, reason: null };
  }
}

const BLANK =
  "rendered almost nothing — fewer than one ray in a thousand hit it.";

/** What to say when the first finished picture is empty. Only a forward orbit's
 * can be: every orbit may leave at once, as with folds that expand too much. */
function blankNotice(built: SurfaceBlockBuiltDE): string | null {
  switch (built.kind) {
    case "escape":
      // A power has a scale and no fold weight, so a chain's words name both.
      return built.de.links.length > 1
        ? `This chain ${BLANK} Its escape-time set may be empty or too thin to see; try a smaller weight or scale on one of the links.`
        : `This fold ${BLANK} Its escape-time set may be empty or too thin to see; try a smaller fold weight or scale.`;
    case "escape4":
      return `This 4D chain ${BLANK} Its escape-time set may be empty, too thin to see, or missed by this w-slice; try another slice, or a smaller weight or scale on one of the links.`;
    case "bulb":
      return `This power ${BLANK} Try a smaller scale on the map.`;
    default:
      return null;
  }
}

function enterCompute(
  scene: SurfaceInstaller,
  built: SurfaceBlockBuiltDE,
  { balloon, groundPlane, shapeTrap }: SurfaceBlockSession,
  tiling: ResolvedTiling | null,
): void {
  const { boundingRadius } = built.de;
  switch (built.kind) {
    case "ifs":
      scene.surface.enterSurfaceComputeSession(
        built.de,
        balloon,
        groundPlane,
        tiling,
      );
      return;
    case "ifs4":
      scene.surface.enterSurfaceCompute4Session(built.de, balloon, groundPlane);
      return;
    case "escape":
      scene.surface.enterSurfaceComputeEscapeSession(
        groundPlane,
        boundingRadius,
        shapeTrap,
      );
      return;
    case "escape4":
      scene.surface.enterSurfaceComputeEscape4Session(
        groundPlane,
        boundingRadius,
        shapeTrap,
      );
      return;
    case "bulb":
      scene.surface.enterSurfaceComputeBulbSession(
        groundPlane,
        boundingRadius,
        shapeTrap,
      );
      return;
    case "menger":
    case "menger4":
      scene.surface.enterSurfaceComputeMengerSession(
        built.kind === "menger4",
        groundPlane,
        boundingRadius,
        built.de.maxDepth,
      );
  }
}

function installWebgl(
  scene: SurfaceInstaller,
  built: SurfaceBlockBuiltDE,
  colors: Vec3[],
  traps: number[],
  { shapeTrap }: SurfaceBlockSession,
  tiling: ResolvedTiling | null,
): void {
  switch (built.kind) {
    case "ifs":
      scene.surface.setSurfaceSystem(built.de, colors, traps, tiling);
      return;
    case "ifs4":
      // Its tracer knows no folds and would draw another object.
      if (foldShaped4(built.de)) throw webgpuOnly("a fold in 4D");
      scene.surface.setSurfaceSystem4(built.de, colors, traps, tiling);
      return;
    case "escape":
      scene.surface.setEscapeSystem(built.de, colors[0], shapeTrap, tiling);
      return;
    case "bulb":
      scene.surface.setBulbSystem(built.de, colors[0], shapeTrap, tiling);
      return;
    case "menger":
      scene.surface.setMengerSystem(built.de, colors[0]);
      return;
    case "escape4":
    case "menger4":
      throw webgpuOnly(built.kind);
  }
}

const foldShaped4 = (de: SurfaceDE4): boolean =>
  deHasFolds4(de) ||
  (de.foldFinal !== null && de.foldFinal.foldKind !== SURFACE_LENS_SWIRL);

/** The gate refuses these without WebGPU, so none of them reaches WebGL. */
const webgpuOnly = (what: string): Error =>
  new Error(`${what} has no WebGL tracer`);

/** A block of sphere inversions, which stands in for the transforms. */
function planSphereInversion(
  order: SurfaceOrder,
): SurfacePlan | SurfaceRefusal {
  const { doc, means, glass } = order;
  const balloon = sphereInversionSessionRefusal({
    balloonEcho: !glass && doc.balloonEcho,
  });
  if (balloon) return { refusal: balloon, inPassing: true };
  const authored = doc.sphereInversion!;
  const construction = constructed(resolveSphereInversion(authored));
  const fourD = construction.dim === 4;
  const de = fourD
    ? buildSphereInversionDE4(construction)
    : buildSphereInversionDE(construction);
  // A hit tells its generation, and the generation has the color and the
  // material. Glass that cannot be drawn exactly is opaque, as the panel says.
  const generations = sphereInversionGenerationSlots(de.depth);
  const { colors, trapIndices } = sphereInversionShadeSlots(generations);
  const look = glass ? sphereInversionGlassMaterials(authored) : authored;
  const usedSlots = Math.min(generations, look.materials?.length ?? 0);
  const { materials } = sphereInversionShadeSlots(
    means.compute ? generations : Math.min(usedSlots, SURFACE_MAX_MAPS),
    look,
    de.boundingRadius,
    glass,
  );
  return {
    facts: {
      ...newSurfaceSession(doc),
      is4D: fourD,
      slabAvailable: !fourD,
      sphereInversion: construction,
      opticsBackend: materials?.optics === true ? "sphereInversion" : undefined,
      webglDetail: means.compute ? null : webglDetail(means, true),
      webglFinishNotice:
        !means.compute && usedSlots > SURFACE_MAX_MAPS
          ? `WebGL uses the first ${SURFACE_MAX_MAPS} finishes. Deeper rings repeat finish ${SURFACE_MAX_MAPS}.`
          : null,
      blankNotice: `This sphere-inversion scene ${BLANK} Try a larger seed, or a camera closer to the generators.`,
    },
    panel: "sphereInversion",
    slabReason: fourD ? "sphereInversion" : null,
    materials,
    // Its cloud is an exact sample of the same set, so the view fits already.
    // The enclosing ball would show the pearls at a quarter of the pane.
    framing: null,
    compute: means.compute
      ? {
          target: {
            kind: fourD ? "sphereInversion4" : "sphereInversion",
            de,
            groundPlane: doc.groundPlane,
          },
          colors,
          traps: trapIndices,
        }
      : null,
    install: (scene) => {
      if (means.compute) {
        scene.surface.enterSurfaceComputeSphereInversionSession(
          fourD,
          doc.groundPlane,
          de.boundingRadius,
          de.depth,
        );
      } else if (fourD) throw webgpuOnly("sphereInversion4");
      else scene.surface.setSphereInversionSystem(de, colors);
    },
    grid: null,
  };
}

/** A sphairahedron, which stands in for the transforms. */
function planSphairahedron(order: SurfaceOrder): SurfacePlan | SurfaceRefusal {
  const { doc, means } = order;
  const balloon = sphairahedronSessionRefusal({ balloonEcho: doc.balloonEcho });
  if (balloon) return { refusal: balloon, inPassing: true };
  const construction = constructed(resolveSphairahedron(doc.sphairahedron!));
  const { groundPlane } = doc;
  const target =
    construction.dim === 4
      ? {
          kind: "sphairahedron4" as const,
          de: buildSphairahedronDE4(construction),
          groundPlane,
        }
      : {
          kind: "sphairahedron" as const,
          de: buildSphairahedronDE(construction),
          groundPlane,
        };
  const fourD = target.kind === "sphairahedron4";
  const { faceCount, boundCenter, boundingRadius, foldCap } = target.de;
  // A hit tells its face, and the face has the color and the finish.
  const { colors, trapIndices, materials } = sphairahedronShadeSlots(
    faceCount,
    doc.sphairahedron,
  );
  return {
    facts: {
      ...newSurfaceSession(doc),
      is4D: fourD,
      slabAvailable: !fourD,
      sphairahedron: construction,
      webglDetail: means.compute ? null : webglDetail(means, true),
    },
    panel: "sphairahedron",
    slabReason: fourD ? "sphairahedron" : null,
    materials,
    // As with sphere inversions, the cloud is a sample of the set itself.
    framing: null,
    compute: means.compute ? { target, colors, traps: trapIndices } : null,
    install: (scene) => {
      if (means.compute) {
        scene.surface.enterSurfaceComputeSphairahedronSession(
          fourD,
          groundPlane,
          boundCenter,
          boundingRadius,
          foldCap,
        );
      } else if (target.kind === "sphairahedron4") {
        throw webgpuOnly(target.kind);
      } else scene.surface.setSphairahedronSystem(target.de, colors);
    },
    grid: null,
  };
}

/** The construction of a block that the gate has let through. */
function constructed<Construction>(
  resolution:
    { ok: true; construction: Construction } | { ok: false; reasons: string[] },
): Construction {
  if (!resolution.ok) throw new Error(resolution.reasons.join("; "));
  return resolution.construction;
}
