/** The Surface gate's vocabulary: what it reads and what it answers. */
import type { MengerTwistAuthored } from "../shape/menger-twist";
import type { SphairahedronAuthored } from "../shape/sphairahedron";
import type { TwistAuthored } from "../shape/twist";
import type { CondensationDepthBand } from "../shape/condensation-de";
import type { SurfaceEligibilityStatus } from "../bounds/surface-de-state";
import type { SphereInversionAuthored } from "../shape/sphere-inversion";
import type { TilingSpec } from "../shape/tiling";
import type {
  HybridSchedule,
  ShapeTrap,
  SymmetryParams,
  Transform,
} from "../shape/types";

/**
 * The renderer family the document routes to if Surface is entered — the
 * vocabulary `surface-compute-target.ts`'s `SurfaceComputeTarget` uses, minus the
 * engine split (compute vs fragment is a machine question, not a document
 * one). `null` exactly when the status is `"ineligible"`: a refused document
 * routes nowhere.
 */
export type SurfaceRouteKind =
  | "ifs"
  | "escape"
  | "bulb"
  | "ifs4"
  | "escape4"
  | "sphereInversion"
  | "sphereInversion4"
  | "menger"
  | "menger4"
  | "sphairahedron"
  | "sphairahedron4";

/** A narrowly-scoped action the mode gate can offer to resolve the refusal
 * it is currently disclosing. This is structured analyzer output, never
 * inferred by matching user-facing prose. */
export type SurfaceEligibilityRecovery =
  "disableShapeTrapGeometry" | "includeCondensationRoot";

export interface SurfaceEligibilityResult {
  status: SurfaceEligibilityStatus;
  /** The user-facing sentence beside the gate — `null` for a clean pass. */
  note: string | null;
  kind: SurfaceRouteKind | null;
  recovery?: SurfaceEligibilityRecovery;
}

/**
 * The document fields that decide whether Surface has a truthful route.
 * This is intentionally the Surface-relevant projection of a full scene
 * snapshot: view poses and transient machine state cannot
 * change which mathematical object the document describes. That boundary is
 * why the tiling block's OTHER two combination refusals are NOT here: the
 * derivation does not know balloon-ness (a session flag, refused at the
 * session door) or the 4D slice thickness (a view pose — the contract's
 * "tiled 4D sessions run slice 0" refusal lives at the routing seam, where
 * `fourDView.sliceThickness` is live). This module refuses what the DOCUMENT
 * alone proves; the routing seam refuses what only the session knows.
 */
export interface SurfaceEligibilityDocument {
  transforms: Transform[];
  finalTransform?: Transform | null;
  symmetry: SymmetryParams;
  schedule?: HybridSchedule | null;
  shapeTrap?: ShapeTrap | null;
  tiling?: TilingSpec | null;
  condensationDepthBand?: CondensationDepthBand;
  sphereInversion?: SphereInversionAuthored | null;
  chainTwist?: TwistAuthored | null;
  mengerTwist?: MengerTwistAuthored | null;
  sphairahedron?: SphairahedronAuthored | null;
}

/** The one machine fact the document cannot answer (module doc and
 * {@link deriveSurfaceEligibility}). */
export interface SurfaceEligibilityOptions {
  computeAvailable: boolean;
}
