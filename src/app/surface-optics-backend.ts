/** Exact dielectric transport admission for sphere inversion in 3D and 4D. */
import {
  resolveSphereInversion,
  SPHERE_INVERSION_DEFAULTS,
  sphereInversionAuthorsOptics,
  type SphereInversionAuthored,
} from "../fractal/sphere-inversion";
import type { SurfaceParams } from "./state";

/** The seed kinds whose glass the look gate RENDERED (the pearls are balls,
 * the lace is a shell). The signed field is sound for a cut shell too — its
 * argument never reads the seed kind — but no glass panel of one was ever
 * reviewed, and admission is a look decision as well as a soundness one. */
export const SPHERE_INVERSION_GLASS_SEED_KINDS: readonly string[] =
  Object.freeze(["ball", "shell"]);

/** The deepest depth the look gate swept (1–8): 1–3 clean glass, 4 speckle,
 * 6–8 lace, every one resolving. Deeper is unreviewed and costlier. */
export const SPHERE_INVERSION_GLASS_MAX_DEPTH = 8;

/** Exact transport is available for the reviewed seed kinds and depths.
 * The displayed 4D point is lifted through the live zero-thickness slice. */
export function glassUsesExactSpheres(
  block: SphereInversionAuthored | null | undefined,
): boolean {
  if (!block) return false;
  const kind = block.seed?.kind ?? SPHERE_INVERSION_DEFAULTS.seedKind;
  if (!SPHERE_INVERSION_GLASS_SEED_KINDS.includes(kind)) return false;
  const resolved = resolveSphereInversion(block);
  return (
    resolved.ok &&
    resolved.construction.depth <= SPHERE_INVERSION_GLASS_MAX_DEPTH
  );
}

/** Give unauthored generations the dielectric default in the renderer's
 * input. Existing optical media keep their authored finish and absorption. */
export function sphereInversionGlassMaterials(
  block: SphereInversionAuthored,
): SphereInversionAuthored {
  if (sphereInversionAuthorsOptics(block)) return block;
  const materials = (block.materials?.length ? block.materials : [{}]).map(
    (material) => ({ ...material, optics: { model: "dielectric" as const } }),
  );
  return { ...block, materials };
}

/** The light a session draws. Glass bends light where other sessions shade a
 * hit, so placed lights have nowhere to enter: a glass session draws the plain
 * light the document keeps beside them, without their camera exposure. */
export function sessionLight(
  params: SurfaceParams,
  glass: boolean,
): SurfaceParams {
  if (!glass || !params.lighting) return params;
  const plain = { ...params };
  delete plain.lighting;
  return plain;
}
