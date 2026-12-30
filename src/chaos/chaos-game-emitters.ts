/**
 * Shape emitters as the chaos game samples them: which transforms carry one,
 * the typed capability answer for a spec, the prepared per-map samplers and the
 * one-draw seed derivation. The shape vocabulary is 3D, so the 4D game uses
 * these as they are.
 */

import { MissingMeshAssetError } from "../shape/mesh-asset";
import type { Rng } from "../shape/rng";
import { prepareShapeSampler } from "../shape/shapes";
import type { ShapeSpec } from "../shape/types";
import type { Vec3 } from "../shape/vec";

/**
 * Whether a transform is a shape EMITTER (see
 * {@link import("../shape/types").Transform.emitter}): a present spec with at
 * least one part. PRESENCE, deliberately not samplability or activity —
 * the ONE predicate every seam keys on (the five surface/escape/bulb
 * gates, the flame worker's CPU force, and `persist.ts`'s encoder read
 * this, `systemHasChaos`'s role one layer over):
 *
 * - SAMPLABILITY is resolved per slot at prepare time instead
 *   ({@link prepareEmitters}' fallback) — deciding it here would run the
 *   sampler's own validation (a gear's seeded Monte-Carlo area measure)
 *   inside gates that fire on every document edit, and an authored spec
 *   the sampler must refuse is an authoring error the gates should
 *   surface rather than silently render past.
 * - ACTIVITY (weight > 0) is deliberately not consulted either — chi's
 *   own convention, and the weight-0 corner is refused conservatively
 *   rather than reasoned about: an all-zero-weight system's selection
 *   degrades to the uniform draw over every map (`prepareChaosGame`'s
 *   `weighted` flag needs a positive total), so even a "never selected"
 *   emitter can fire there.
 */
export function transformHasEmitter(t: { emitter?: ShapeSpec }): boolean {
  return t.emitter !== undefined && t.emitter.parts.length > 0;
}

/**
 * Whether a system carries shape emitters at all: any transform's emitter
 * is present ({@link transformHasEmitter}). The structural parameter type
 * lets `Transform4` lists — whose emitters ride the 3D → 4D lift verbatim
 * — share the one definition, exactly like {@link systemHasChaos}. The
 * final transform never carries one (it sits outside selection), so
 * callers pass the base list alone.
 */
export function systemHasEmitters(
  transforms: readonly { emitter?: ShapeSpec }[],
): boolean {
  for (const t of transforms) {
    if (transformHasEmitter(t)) return true;
  }
  return false;
}

/** A prepared shape-emitter draw. Exported as part of the capability result
 * so consumers that need both the admission answer and the sampler never
 * prepare a gear's measured outline twice. */
export type EmitterSampler = (rng: Rng) => Vec3;

/** Why a present emitter cannot replace its transform's ordinary map step. */
export type EmitterSamplerUnsupportedReason =
  "intersection" | "zero-measure" | "invalid";

/**
 * The one typed capability answer for an emitter spec. `"absent"` includes
 * the document vocabulary's empty-parts identity; `"unsupported"` is the
 * documented plain-transform fallback and names whether the blocker is an
 * SDF-only intersection, a measureless union, or malformed shape state.
 */
export type EmitterSamplerCapability =
  | {
      status: "absent";
      sampler: null;
      reason: null;
      detail: null;
    }
  | {
      status: "sampleable";
      sampler: EmitterSampler;
      reason: null;
      detail: null;
    }
  | {
      status: "unsupported";
      sampler: null;
      reason: EmitterSamplerUnsupportedReason;
      detail: string;
    };

type PresentEmitterSamplerCapability = Exclude<
  EmitterSamplerCapability,
  { status: "absent" }
>;

const ABSENT_EMITTER_SAMPLER: EmitterSamplerCapability = {
  status: "absent",
  sampler: null,
  reason: null,
  detail: null,
};

/** Shape specs are immutable document values in normal app flow. Cache the
 * complete answer by identity so eligibility, UI disclosure, and run
 * preparation can all ask without repeating a gear's seeded measure probe. */
interface CachedEmitterSamplerCapability {
  fingerprint: string;
  capability: PresentEmitterSamplerCapability;
}

const emitterSamplerCapabilityCache = new WeakMap<
  ShapeSpec,
  CachedEmitterSamplerCapability
>();

function emitterSpecFingerprint(spec: ShapeSpec): string | null {
  try {
    return JSON.stringify(spec);
  } catch {
    return null;
  }
}

function emitterSamplerUnsupportedReason(
  detail: string,
): EmitterSamplerUnsupportedReason {
  if (detail.startsWith('shape sampler: an "intersect" part')) {
    return "intersection";
  }
  if (detail.includes("no measure to sample")) return "zero-measure";
  return "invalid";
}

/**
 * Classify and, when possible, prepare one emitter spec. This is deliberately
 * total at the document boundary: malformed imported state becomes a typed
 * unsupported answer rather than escaping as an exception. The sampler and
 * every failure answer are cached by spec identity.
 */
export function emitterSamplerCapability(
  spec: ShapeSpec | undefined,
): EmitterSamplerCapability {
  if (spec === undefined) return ABSENT_EMITTER_SAMPLER;
  if (Array.isArray(spec.parts) && spec.parts.length === 0) {
    return ABSENT_EMITTER_SAMPLER;
  }
  const fingerprint = emitterSpecFingerprint(spec);
  const cached = emitterSamplerCapabilityCache.get(spec);
  if (fingerprint !== null && cached?.fingerprint === fingerprint) {
    return cached.capability;
  }
  let capability: PresentEmitterSamplerCapability;
  try {
    capability = {
      status: "sampleable",
      sampler: prepareShapeSampler(spec),
      reason: null,
      detail: null,
    };
  } catch (error) {
    if (error instanceof MissingMeshAssetError) throw error;
    const detail = error instanceof Error ? error.message : String(error);
    capability = {
      status: "unsupported",
      sampler: null,
      reason: emitterSamplerUnsupportedReason(detail),
      detail,
    };
  }
  if (fingerprint !== null) {
    emitterSamplerCapabilityCache.set(spec, { fingerprint, capability });
  }
  return capability;
}

/**
 * Build the per-BASE-map emitter samplers a prepared chaos game carries,
 * or `null` when no transform's emitter yields one — the common case, in
 * which {@link stepOrbit} and every hand-inlined mirror run their
 * pre-emitter paths untouched (zero extra draws, byte-identical output).
 * Indexed by BASE map (`idx % baseTransformCount`), never the expanded
 * slot: a kaleidoscope copy inherits its base map's emitter exactly as it
 * inherits its chi column and color slot.
 *
 * THE FALLBACK RULE: a present emitter whose sampler cannot be prepared —
 * `prepareShapeSampler` throws on an `"intersect"` part (SDF-only spec: no
 * exact per-part sampling scheme exists), on structural violations and on
 * a measureless spec — resolves to `null` and the transform behaves as
 * the PLAIN transform (affine + variations), because sampling is simply
 * impossible for such a spec and a thrown generation would take the whole
 * cloud down for one bad field. Presets never author one; the gates still
 * refuse the document on PRESENCE ({@link transformHasEmitter}'s
 * conservative line). Prepared ONCE per run here — never per step — since
 * a gear spec's volume measure runs a seeded Monte-Carlo integration.
 *
 * Selection-side twin of {@link buildChaosSelection}: shared by
 * `prepareChaosGame` and `chaos-game-prepare-4d.ts`'s `prepareChaosGame4` (the
 * shape vocabulary is 3D — the 4D step embeds the sample at `w = 0`), so
 * the two dimensions cannot drift on what an emitter samples.
 */
export function prepareEmitters(
  transforms: readonly { emitter?: ShapeSpec }[],
): (EmitterSampler | null)[] | null {
  let any = false;
  const emitters = transforms.map((t) => {
    if (!transformHasEmitter(t)) return null;
    const capability = emitterSamplerCapability(t.emitter);
    if (capability.status === "sampleable") {
      any = true;
      return capability.sampler;
    }
    // SDF-only / degenerate / malformed spec — the documented
    // plain-transform fallback above.
    return null;
  });
  return any ? emitters : null;
}

/**
 * Derive an emitter step's sampler seed from the orbit stream: EXACTLY ONE
 * `rng()` draw, spread over the full u32 space. The ONE definition of the
 * derivation — {@link stepOrbit}, both dimensions' inlined mirrors and
 * every test replicate through it — so the byte-identity rule holds
 * everywhere: an emitter step costs the PRIMARY stream one draw beyond the
 * selection draw regardless of how many draws the sampler's internal
 * rejection loop spends on the DERIVED `mulberry32(seed)` stream
 * (`prepareShapeSampler` documents unbounded redraws as policy), which is
 * what keeps a morph's pinned-seed pick correspondence intact.
 */
export function emitterSeed(rng: Rng): number {
  return (rng() * 0x100000000) >>> 0;
}

/** A reseedable emitter-sample stream for the hand-inlined hot loops:
 * `reseed(seed)` rewinds it, after which `draw` yields exactly
 * `mulberry32(seed)`'s sequence (`rng.ts`'s algorithm restated so one
 * object serves a whole run — `IterationRng`'s allocation-free shape;
 * pinned equal to `mulberry32` in chaos-game.test.ts). {@link stepOrbit}
 * itself just allocates `mulberry32(emitterSeed(rng))` per emitter step —
 * it already allocates its `OrbitStep` — and the two are draw-for-draw
 * identical. */
export interface EmitterStream {
  reseed(seed: number): void;
  draw: Rng;
}

/** Create an {@link EmitterStream} — one per accumulation run, reseeded per
 * emitter step. */
export function createEmitterStream(): EmitterStream {
  let state = 0;
  return {
    reseed(seed: number): void {
      state = seed >>> 0;
    },
    draw(): number {
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
  };
}
