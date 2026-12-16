/**
 * See-through pieces in Surface: what a map's `Transform.opacity` means to
 * the renderers that descend the maps, and the frames that draw it.
 *
 * Opacity is the share of what lies behind that the map's own top-level
 * piece `f_k(A)` covers: the raw value, so 0.5 covers half. (Points, Flame
 * and Solid weigh deposits by `resolvePlotWeight`'s much steeper curve,
 * where 0.5 covers a tenth. The owner chose the raw value for Surface from
 * pictures of both, `scripts/see-through.harness.ts`.) Rays go straight on.
 * Nothing is refracted and no layers are counted along the ray.
 *
 * THE PICTURE IS A MEAN OF WHOLE FRAMES. A faded map is either there or not
 * there (`surface-de.ts`'s `surfaceRootHides`), and the image is the average
 * of both frames in linear light, weighted by its opacity. So shadows, the
 * floor, reflections and fog fade with the piece without a rule of their
 * own, opacity 0 and 1 are exactly the hidden and the solid scene, and no
 * tracer carries a line of text for it: a frame only needs to know which
 * maps it hides. Both engines average frames for antialiasing already, and
 * the same passes carry the states.
 */

/** What an estimator's map or emitter record carries from its transform's
 * opacity. Nothing at all unless the document authors one. */
export interface SurfaceRootOpacity {
  /** Opacity 0: the record's top-level piece is never drawn. */
  rootHidden?: true;
  /** An authored opacity above 0, at most 1. */
  rootOpacity?: number;
}

/** The share of what lies behind it that a map at `opacity` covers. Absent,
 * NaN and anything past 1 read as solid, as `resolvePlotWeight` reads them. */
export function resolveSurfaceOpacity(opacity: number | undefined): number {
  if (opacity === undefined || !(opacity < 1)) return 1;
  return opacity > 0 ? opacity : 0;
}

/** Whether Surface never draws `transform`'s own top-level piece. */
export function transformHidesAtRoot(transform: { opacity?: number }): boolean {
  return resolveSurfaceOpacity(transform.opacity) === 0;
}

/** Whether Surface draws `transform`'s own piece less than solid. */
export function transformFadesAtRoot(transform: { opacity?: number }): boolean {
  return resolveSurfaceOpacity(transform.opacity) < 1;
}

/** The fields a map or emitter record spreads in for `transform`. */
export function surfaceRootOpacityOf(transform: {
  opacity?: number;
}): SurfaceRootOpacity {
  if (transform.opacity === undefined) return {};
  const opacity = resolveSurfaceOpacity(transform.opacity);
  return opacity === 0 ? { rootHidden: true } : { rootOpacity: opacity };
}

interface OpacityRecord extends SurfaceRootOpacity {
  baseIndex: number;
}

/** The part of a built estimator this module reads. Plain data, so a DE that
 * crossed `postMessage` answers the same. */
export interface SurfaceOpacitySystem {
  maps: readonly OpacityRecord[];
  schedule?: { depth: number; maps: readonly unknown[] } | null;
  condensation?: { emitters: readonly OpacityRecord[] } | null;
}

function opacityRecords(de: SurfaceOpacitySystem): OpacityRecord[] {
  return [...de.maps, ...(de.condensation?.emitters ?? [])];
}

/**
 * Whether `de` needs the root-visibility arm compiled in: the WGSL kernels'
 * `rootHidden` and the GLSL tracers' `SURFACE_HIDDEN`. It follows the
 * AUTHORED field and not its value, so a timeline leg that fades a piece
 * from a written 1 down to 0 holds one program all the way.
 */
export function surfaceHasRootOpacity(de: SurfaceOpacitySystem): boolean {
  return opacityRecords(de).some(
    (r) => r.rootHidden === true || r.rootOpacity !== undefined,
  );
}

/** Whether some record of `de` draws less than solid. */
export function surfaceHasRootFade(de: SurfaceOpacitySystem): boolean {
  return opacityRecords(de).some(
    (r) => r.rootHidden === true || (r.rootOpacity ?? 1) < 1,
  );
}

/** One frame of the mean: which records it hides, and its share. */
export interface SurfaceOpacityState {
  /** Share of the mean. The states of one system sum to 1. */
  readonly weight: number;
  /** Per physical slot in both engines' order (maps, scheduled maps,
   * emitters): whether this frame hides the record at the root. */
  readonly hidden: readonly boolean[];
  /** The heaviest state. A value that cannot be averaged, like the depth a
   * pixel focuses at, comes from its frames. */
  readonly leads: boolean;
}

/** Up to this many faded maps show through one another: each is there or
 * not independently, so a pixel behind two of them sees both fade. Three
 * makes 2^3 = 8 frames, what the default antialiasing traces anyway. */
export const SURFACE_INDEPENDENT_FADES = 3;

/** The most frames one mean takes, for any document. */
export const SURFACE_OPACITY_MAX_STATES = 1 << SURFACE_INDEPENDENT_FADES;

/** The most frames a preview's mean takes. Every state costs a drag a whole
 * preview and no resolution buys it back: on WebGPU most of a small preview
 * is round trips, and three independent fades took a drag on the Menger
 * sponge from 0.17 s a frame to 0.93 s (RX 7900 XTX). */
export const SURFACE_OPACITY_PREVIEW_STATES = 3;

interface Fade {
  opacity: number;
  bases: number[];
}

/** Group equal opacities, then merge the closest pair until `max` are left.
 * A merged pair fades at its mean, weighted by how many maps it holds. */
function distinctFades(
  fades: ReadonlyMap<number, number>,
  max: number,
): Fade[] {
  const groups: Fade[] = [];
  for (const [base, opacity] of [...fades].sort((a, b) => a[1] - b[1])) {
    const last = groups.at(-1);
    if (last?.opacity === opacity) last.bases.push(base);
    else groups.push({ opacity, bases: [base] });
  }
  while (groups.length > max) {
    let at = 0;
    for (let i = 1; i + 1 < groups.length; i++) {
      const gap = groups[i + 1].opacity - groups[i].opacity;
      if (gap < groups[at + 1].opacity - groups[at].opacity) at = i;
    }
    const [a, b] = groups.splice(at, 2);
    const bases = [...a.bases, ...b.bases];
    groups.splice(at, 0, {
      opacity:
        (a.opacity * a.bases.length + b.opacity * b.bases.length) /
        bases.length,
      bases,
    });
  }
  return groups;
}

/**
 * The frames whose weighted mean draws `de`, at most `max` of them, the one
 * hiding the least first. A single state of weight 1 when nothing is faded.
 *
 * Where every combination of there and not there fits in `max` frames, each
 * gets one. Otherwise the faded maps share one threshold instead: a frame shows every map at least that opaque. Each
 * still covers exactly its own share, n distinct opacities cost n + 1
 * frames, and what is lost is seeing one faded piece through another that is
 * as solid or more. Either way the picture moves continuously with every
 * opacity.
 */
export function surfaceOpacityStates(
  de: SurfaceOpacitySystem,
  max: number = SURFACE_OPACITY_MAX_STATES,
): SurfaceOpacityState[] {
  // A depth-0 schedule is the identity: neither wire packs its maps.
  const scheduled = (de.schedule?.depth ?? 0) > 0 ? de.schedule!.maps : [];
  const slots: (OpacityRecord | null)[] = [
    ...de.maps,
    ...scheduled.map(() => null),
    ...(de.condensation?.emitters ?? []),
  ];
  const fades = new Map<number, number>();
  for (const record of opacityRecords(de)) {
    const opacity = record.rootOpacity ?? 1;
    if (record.rootHidden !== true && opacity < 1)
      fades.set(record.baseIndex, opacity);
  }
  let gone: { weight: number; bases: ReadonlySet<number> }[] = [
    { weight: 1, bases: new Set() },
  ];
  if (2 ** fades.size <= max) {
    for (const [base, opacity] of fades)
      gone = [
        ...gone.map((s) => ({ ...s, weight: s.weight * opacity })),
        ...gone.map((s) => ({
          weight: s.weight * (1 - opacity),
          bases: new Set([...s.bases, base]),
        })),
      ];
  } else {
    const groups = distinctFades(fades, max - 1);
    gone = [...groups, { opacity: 1, bases: [] }].map((group, i) => ({
      weight: group.opacity - (i > 0 ? groups[i - 1].opacity : 0),
      bases: new Set(groups.slice(0, i).flatMap((g) => g.bases)),
    }));
  }
  const heaviest = Math.max(...gone.map((s) => s.weight));
  const lead = gone.findIndex((s) => s.weight === heaviest);
  return gone.map(({ weight, bases }, i) => ({
    weight,
    hidden: slots.map(
      (slot) =>
        slot !== null &&
        (slot.rootHidden === true || bases.has(slot.baseIndex)),
    ),
    leads: i === lead,
  }));
}

/**
 * How many frames `samples` antialiasing samples take over `states` states:
 * whole rounds, each tracing every state once, so any completed round is the
 * right picture. One state takes exactly `samples`.
 */
export function surfaceOpacityPasses(states: number, samples: number): number {
  return states * Math.ceil(Math.max(1, samples) / states);
}
