import { DIELECTRIC_ABSORPTION, DIELECTRIC_IOR } from "./surface-dielectric";
import { SURFACE_OPTICS_MODELS, type SurfaceOptics } from "../shape/types";
import type { Vec3 } from "../shape/vec";

/**
 * The optical-model document vocabulary — `surface-pattern.ts`'s role one
 * material sibling over. The transport contract
 * (`docs/surface-dielectric-transport.md`) defines the dielectric model and
 * its ONE executable definition (`surface-dielectric.ts`); this module owns
 * the ONE "absent means classic" rule for the AUTHORED state that selects it,
 * so persistence, morphs, mutation and the material wire cannot re-derive
 * any of it.
 *
 * THE SELECTOR. `Transform.optics.model` — `"dielectric"` is the only
 * admitted model. Absence of the field is the classic state, byte-identically
 * to every document predating it: a legacy `finish.transmit` of .35 or .90
 * keeps rendering the thin-shell blend-toward-backdrop, and is NOT
 * reinterpreted as the dielectric model merely because a number is stored.
 * Opting in is the selector's own presence — a future "Glass"-style finish
 * bundle, when the panel task authors one, will SET this field through the
 * per-field write rule and never store the bundle's name.
 *
 * SCOPE. The optical material is PER-SLOT, keyed on the same
 * `baseIndex` slot list as finish and pattern (`surface-slots.ts`): one
 * transform's part of the attractor can be glass while another stays metal,
 * and the transport contract's boundary events already carry the backend's
 * `materialSlot` attribution to read it per hit. The optical normalization
 * radius BASE is SCENE-DERIVED, never authored: the finite construction's
 * root half extent, matching the selected material; otherwise the session
 * DE's `visibleBoundingRadius`. Both are independent of the current 4D
 * slice, so tint does not pulse as the slice scrubs. The finite enclosing
 * sphere remains a separate geometry bound. There is no scene-wide authored
 * optical state in this vocabulary.
 *
 * UNITS AND DEFAULTS. `scale` is the optical scale: a dimensionless
 * MULTIPLIER on the derived radius, not an absolute length, so it is
 * world-defined and stable under zoom, raster and rotor/slice motion. Absent
 * ⇒ 1 — the selected finite material's optical normalization
 * (`DIELECTRIC_IOR`, `DIELECTRIC_ABSORPTION`, the solid's own half extent).
 * Other scene families retain their existing radius-relative material.
 * The resolver clamps
 * into {@link SURFACE_OPTICS_SCALE_FLOOR}..{@link SURFACE_OPTICS_SCALE_CEILING}:
 * below the floor the Beer tint saturates within 1% of the ball and reads
 * opaque; above the ceiling it is clear across the whole ball — both beyond
 * that are indistinguishable, and the clamp keeps the oracle's `radius > 0`
 * assertion satisfied for every resolved value.
 *
 * NOT AUTHORED (deliberately). The per-channel absorption rides the
 * qualified constants as defaults — the oracle takes them as parameters so
 * the qualified numbers ride in, and authoring them is a later, separately
 * reviewed decision. The restrained optical distortion IS in this vocabulary
 * now (one authored word: the virtual slab's thickness multiplier, absent ⇒
 * 0 = straight byte-identically; the transport contract's displaced rear
 * seam, qualified by the straight-vs-distorted panels), and the transport
 * lane's first reserved word carries it. The glass INDEX is authored too
 * (one word; the bending between two glass maps is the index DIFFERENCE),
 * while absorption stays constant. Work and chunk budgets (processed
 * paths, interfaces, stack) stay OUT of material identity: they are the
 * runtime's, not the document's.
 *
 * FIDELITY SPLIT. As for finish and pattern: `persist.ts` encodes/decodes
 * for fidelity only (finite values survive the wire untouched, no clamp), and
 * this module alone owns the domain a resolved value is read through. A
 * document whose every optical field is absent-or-non-finite decodes to no
 * optics at all.
 */

/** The admitted optical models live on `types.ts` (`SURFACE_OPTICS_MODELS`,
 * the single source of truth); this module owns the resolver and the domain.
 * The scale band below is the one {@link SurfaceOptics} domain. */

/** Optical-scale domain: see the module doc's UNITS AND DEFAULTS. The
 * resolver clamps into this band; 1 (the qualified appearance) sits inside. */
export const SURFACE_OPTICS_SCALE_FLOOR = 0.01;
export const SURFACE_OPTICS_SCALE_CEILING = 100;

/**
 * Distortion domain: the virtual slab's thickness band as a multiplier of
 * the resolved optical radius. Zero is the STRAIGHT state (byte-identical —
 * the resolver's default), the ceiling keeps the lateral offset restrained
 * to a quarter of the optical ball (the displacement never exceeds the
 * authored slab — its smooth bound is tied to the thickness). The band is
 * qualified by the straight-vs-distorted panels; negative and non-finite
 * resolve to 0.
 */
export const SURFACE_OPTICS_DISTORTION_CEILING = 0.25;

/**
 * Glass-index domain: the interior index of refraction band an authored
 * `ior` must sit in. The floor is just above 1 — 1 itself is air (no
 * interface, no bend, no Fresnel), and below it the medium is faster than
 * light (the distortion path's own `ior >= 1` refusal). The ceiling keeps
 * the stylized band inside the physically plausible: real solids top out
 * near diamond (2.42), and past ~3 every interior ray that is not
 * near-normal takes total internal reflection, which the transport's
 * interface budget would spend on mirror bounces rather than transmission.
 * The qualified default {@link DIELECTRIC_IOR} (1.45) sits inside on the
 * 0.01 grid the panel row rides (floor + 44 steps).
 */
export const SURFACE_OPTICS_IOR_FLOOR = 1.01;
export const SURFACE_OPTICS_IOR_CEILING = 3;

/**
 * The per-slot optical material a backend consumes — the transport oracle's
 * own {@link import("./surface-dielectric").DielectricMaterial} shape by
 * construction (the type alias makes the two structurally ONE, so a backend
 * hands a resolved slot straight to `nextBoundary`'s material checks with no
 * adapter and no second material type to drift). `radius` is the RESOLVED
 * normalization radius: derived radius × the authored-or-default scale.
 */
export type ResolvedSurfaceOptics = {
  ior: number;
  absorption: Vec3;
  radius: number;
  /**
   * The resolved distortion: the authored-or-zero slab thickness multiplier
   * (the resolver's band above). Zero is the straight state, byte-identically.
   */
  distortion: number;
};

/**
 * Resolve one transform's optical state against the session's derived
 * optical radius — the ONE place the absent/unknown-means-classic rule is
 * written down. Total on the authored block: `undefined` when the field is
 * absent or the model is not in {@link SURFACE_OPTICS_MODELS} (a future
 * model id on an old binary means "no optics here", the same quiet fallback
 * the finish decoder's unknown-field rule gives); a non-finite `scale`
 * resolves to 1; an out-of-band finite `scale` clamps. The derived radius is
 * the one input this resolver does NOT synthesize: a non-finite or
 * non-positive value is a broken session, not an authoring choice, and
 * throws — the pattern calibration's own refusal shape. `absorption` rides
 * the qualified constant; `distortion` resolves through its own band
 * (absent/non-finite ⇒ 0 — the straight state byte-identically; negative
 * clamps to 0, past the ceiling clamps down); the authored `ior` sits in
 * its own band (absent/non-finite ⇒ {@link DIELECTRIC_IOR} — the qualified
 * appearance byte-identically) and is the one leaf that REFUSES rather than
 * clamps: an out-of-band finite index drops the WHOLE block to the classic
 * state, the unknown-model rule — the sphere-inversion vocabulary's
 * refuse-not-clamp discipline, because a clamped index could silently merge
 * two authored glass media into one (the per-map media codes key on the
 * resolved lanes, so the bend the author asked for would vanish without a
 * trace), while a refused block renders its map opaque and visibly so.
 */
export function resolveSurfaceOptics(
  optics: SurfaceOptics | undefined,
  derivedRadius: number,
): ResolvedSurfaceOptics | undefined {
  const model = optics?.model;
  if (model === undefined || !SURFACE_OPTICS_MODELS.some((m) => m === model)) {
    return undefined;
  }
  if (!Number.isFinite(derivedRadius) || !(derivedRadius > 0)) {
    throw new TypeError(
      "surface-optics: the derived optical radius must be finite and positive",
    );
  }
  const ior = optics?.ior;
  if (
    ior !== undefined &&
    Number.isFinite(ior) &&
    !(ior >= SURFACE_OPTICS_IOR_FLOOR && ior <= SURFACE_OPTICS_IOR_CEILING)
  ) {
    return undefined;
  }
  const scale = Number.isFinite(optics?.scale)
    ? Math.min(
        SURFACE_OPTICS_SCALE_CEILING,
        Math.max(SURFACE_OPTICS_SCALE_FLOOR, optics?.scale as number),
      )
    : 1;
  const distortion = Number.isFinite(optics?.distortion)
    ? Math.min(
        SURFACE_OPTICS_DISTORTION_CEILING,
        Math.max(0, optics?.distortion as number),
      )
    : 0;
  return {
    ior: ior === undefined || !Number.isFinite(ior) ? DIELECTRIC_IOR : ior,
    absorption: [...DIELECTRIC_ABSORPTION] as Vec3,
    radius: derivedRadius * scale,
    distortion,
  };
}
