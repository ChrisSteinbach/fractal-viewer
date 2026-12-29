/**
 * What Surface's section is asked for, read from the page's address.
 */
import type {
  SurfaceTransportLegBackend,
  SurfaceVariant,
} from "./surface-rows";

export interface SurfaceSectionConfig {
  agreementWidths: number[];
  timingWidths: number[];
  variants: SurfaceVariant[];
  sharedWg: number;
  privateWg: number;
  rasterWidth: number;
  rasterHeight: number;
  capMs: number;
  systems: "all" | "synthetic";
  timing: boolean;
  force: boolean;
  /** Shade probe-width A/B leg widths (`--surface-shade-width`, e.g.
   * "1,4"), default empty — the leg skips (silently) when this is empty. */
  surfaceShadeWidths: number[];
  /** Invalid `surfaceShadeWidth` tokens dropped while parsing
   * `surfaceShadeWidths` above (non-numeric or < 1) — unlike the other list
   * params' silent `parseSurfaceIntList` filter, this one is user-facing
   * enough (hand-typed while chasing the probe-width verdict) that a typo is
   * reported rather than silently doing nothing. Merged into the section's
   * `notes` by `runSurfaceShadeAbLeg`'s caller, since `parseSurfaceConfig`
   * runs before the section's `results` object exists. */
  shadeWidthNotes: string[];
  /** The 4D kernel-cost opt-in leg (`--surface-aff4-sweep=1`):
   * per-kaleidoscope-order affine4/fold4 eval-kernel timing across five
   * arms (slab vs no-slab, the slab's register-pressure probe; uniform vs
   * storage maps, the maps-load probe; affine4 vs fold4, the
   * fold-4D-at-high-order curve). Default false — the leg is silent and
   * never runs in CI; see `runSurfaceAff4SweepLeg`'s doc. */
  aff4Sweep: boolean;
  /** Ground-plane opt-in leg (`--surface-plane-frame=1`): one production
   * frame through a `groundPlane: true` kernel, checked against a strided
   * CPU sanity march in hit- AND plane-RATE terms. Default false — the leg is
   * silent and never runs in CI, the `aff4Sweep` gate's shape; see
   * `runSurfaceComputeFramePlaneLeg`'s doc for why it is opt-in (it is a
   * SECOND end-to-end frame on top of the five leg B already renders). */
  planeFrame: boolean;
  /** Device-sanity canary opt-in (`--surface-canary-trip=N`,
   * `surfaceCanaryTrip=N`): synthetically corrupt the Nth device-sanity
   * canary check (1-based) so the whole "device-unreliable" path — trip,
   * verdict, node printer, exit code — can be exercised end-to-end without
   * a real device upset. The trip detail is prefixed `SYNTHETIC` so a
   * rehearsal can never be mistaken for a real one. 0 (the default) =
   * off. */
  canaryTrip: number;
  /** Opt-in (`--surface-sphere-inversion-only=1`,
   * `surfaceSphereInversionOnly=1`): run ONLY the sphere-inversion legs
   * (`sphere-inversion-legs.ts`) after the canary arms — the iteration and
   * cost-sweep path. Its verdict is "fail" or "skipped", never "pass": a run
   * that skipped every other leg certifies nothing about the section. */
  sphereInversionOnly: boolean;
  /** Run only the signed sphere agreement after the device canary. */
  transportOnly: SurfaceTransportLegBackend | undefined;
  /** With {@link sphereInversionOnly} (`--surface-si-glass-envelope=1`,
   * `surfaceSiGlassEnvelope=1`): the curved-glass starters' renderer
   * envelope and depth curve, real adapters only. MEASURED, NOT GATED — a
   * line it misses is the envelope's finding, recorded as MISS. */
  siGlassEnvelope: boolean;
  /** `--surface-si-exact-normal=1`: the glass envelope's renderers take the
   * exact Möbius normal arm (`?surfacesinormal=exact`'s pin), the look A/B's
   * cost half. */
  siExactNormal: boolean;
  /** `--surface-si-joint-off=1`: the glass envelope's renderers keep one
   * transport pool per supersample (`?surfacesijoint=0`'s pin), the joint
   * pool's schedule A/B. */
  siJointOff: boolean;
  /** `--surface-si-shape-off=1`: the glass envelope's renderers size the
   * estimator's private arrays at the registry maxima
   * (`?surfacesishape=0`'s pin), the session-shaped kernel's A/B. */
  siShapeOff: boolean;
  /** `--surface-si-spec-off=1`: the glass envelope's renderers never
   * speculate a replay pass (`?surfacesispec=0`'s pin), that schedule's A/B. */
  siSpecOff: boolean;
  /** The pending chain's replay log OFF for the glass envelope's
   * session (`?surfaceSiLogOff=1`): the log's A/B arm; no pixel moves. */
  siLogOff: boolean;
}

function parseSurfaceIntList(raw: string | null, fallback: number[]): number[] {
  if (raw === null) return fallback;
  const parsed = raw
    .split(",")
    .map((s) => Number.parseInt(s.trim(), 10))
    .filter((n) => Number.isInteger(n) && n >= 1);
  return parsed.length > 0 ? parsed : fallback;
}

/** Like {@link parseSurfaceIntList}, but for `surfaceShadeWidth`: default
 * `[]` (absent = leg skipped) and every dropped token is reported instead
 * of silently vanishing — see `SurfaceSectionConfig.shadeWidthNotes`'s doc
 * for why this one param gets that treatment. */
function parseSurfaceShadeWidths(raw: string | null): {
  widths: number[];
  notes: string[];
} {
  if (raw === null) return { widths: [], notes: [] };
  const widths: number[] = [];
  const notes: string[] = [];
  for (const token of raw.split(",").map((s) => s.trim())) {
    if (token.length === 0) continue;
    const n = Number.parseInt(token, 10);
    if (Number.isInteger(n) && n >= 1) {
      widths.push(n);
    } else {
      notes.push(
        `surfaceShadeWidth: ignoring invalid entry "${token}" (must be a positive integer)`,
      );
    }
  }
  return { widths, notes };
}

/** URL-param surface config, all optional: `surfaceWidths` (agreement,
 * default 12,4), `surfaceTimingWidths` (default 12,8,6,4),
 * `surfaceVariants` (default shared,private), `surfaceWg` (shared default
 * 32; private uses 64 unless the param is given, in which case both use
 * it), `surfaceSize` (march raster, default 320x180), `surfaceCapMs`
 * (per-timing-config wall cap, default 120000), `surfaceSystems`
 * (all|synthetic — synthetic skips the mandelboxKifs preset),
 * `surfaceTiming` (0 skips timing), `surfaceForce` (1 runs timing even on
 * a software adapter), `surfaceShadeWidth` (shade probe-width A/B leg
 * widths, e.g. "1,4"; default empty — leg skipped), `surfaceAff4Sweep`
 * (opt-in per-order affine4 timing sweep, "1" = on; default off — see
 * `runSurfaceAff4SweepLeg`'s doc), `surfacePlaneFrame` (opt-in
 * ground-plane frame leg, "1" = on; default off — see
 * `runSurfaceComputeFramePlaneLeg`'s doc), `surfaceCanaryTrip` (opt-in
 * synthetic device-sanity trip at the Nth check; default 0 = off),
 * `surfaceSphereInversionOnly` ("1" runs only the sphere-inversion legs),
 * `surfaceTransportOnly` (a backend name runs only that backend's
 * transport agreement legs), `surfaceEnvelopeOnly` ("1" runs only the
 * renderer-envelope leg — the delegated lines' settle-line measurement
 * path). The two `*Only` paths' verdict is "fail" or "skipped", never
 * "pass". */
export function parseSurfaceConfig(
  params: URLSearchParams,
): SurfaceSectionConfig {
  const variants = (params.get("surfaceVariants") ?? "shared,private")
    .split(",")
    .map((s) => s.trim())
    .filter((s): s is SurfaceVariant => s === "shared" || s === "private");
  const wgRaw = params.get("surfaceWg");
  const wgParsed = wgRaw === null ? NaN : Number.parseInt(wgRaw, 10);
  const wgGiven = Number.isInteger(wgParsed) && wgParsed >= 1;
  const sizeMatch = /^(\d+)x(\d+)$/.exec(params.get("surfaceSize") ?? "");
  const capParsed = Number.parseInt(params.get("surfaceCapMs") ?? "", 10);
  const shadeWidths = parseSurfaceShadeWidths(params.get("surfaceShadeWidth"));
  const canaryTripParsed = Number.parseInt(
    params.get("surfaceCanaryTrip") ?? "",
    10,
  );
  return {
    agreementWidths: parseSurfaceIntList(params.get("surfaceWidths"), [12, 4]),
    timingWidths: parseSurfaceIntList(
      params.get("surfaceTimingWidths"),
      [12, 8, 6, 4],
    ),
    variants: variants.length > 0 ? variants : ["shared", "private"],
    sharedWg: wgGiven ? wgParsed : 32,
    privateWg: wgGiven ? wgParsed : 64,
    rasterWidth: sizeMatch ? Number.parseInt(sizeMatch[1], 10) : 320,
    rasterHeight: sizeMatch ? Number.parseInt(sizeMatch[2], 10) : 180,
    capMs: Number.isFinite(capParsed) && capParsed > 0 ? capParsed : 120_000,
    systems: params.get("surfaceSystems") === "synthetic" ? "synthetic" : "all",
    timing: params.get("surfaceTiming") !== "0",
    force: params.get("surfaceForce") === "1",
    surfaceShadeWidths: shadeWidths.widths,
    shadeWidthNotes: shadeWidths.notes,
    aff4Sweep: params.get("surfaceAff4Sweep") === "1",
    planeFrame: params.get("surfacePlaneFrame") === "1",
    sphereInversionOnly: params.get("surfaceSphereInversionOnly") === "1",
    transportOnly: (["sphereInversion"] as const).find(
      (b) => b === params.get("surfaceTransportOnly"),
    ),
    siGlassEnvelope: params.get("surfaceSiGlassEnvelope") === "1",
    siExactNormal: params.get("surfaceSiExactNormal") === "1",
    siJointOff: params.get("surfaceSiJointOff") === "1",
    siShapeOff: params.get("surfaceSiShapeOff") === "1",
    siSpecOff: params.get("surfaceSiSpecOff") === "1",
    siLogOff: params.get("surfaceSiLogOff") === "1",
    canaryTrip:
      Number.isInteger(canaryTripParsed) && canaryTripParsed >= 1
        ? canaryTripParsed
        : 0,
  };
}

export function surfaceWgFor(
  config: SurfaceSectionConfig,
  variant: SurfaceVariant,
): number {
  return variant === "shared" ? config.sharedWg : config.privateWg;
}
