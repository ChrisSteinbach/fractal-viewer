import { mulberry32 } from "../fractal/rng";
import { sanitizedMode, sanitizeThumbnailDataUrl } from "./collection";
import type { SavedSceneMode } from "./collection";
import { RENDERER_NAMES } from "./state";
import {
  sanitizeSampledSolidStatus,
  type SampledSolidStatus,
} from "./solid-render-status";

/**
 * The timeline — an ordered, AUTHORED sequence of keyframe steps played back
 * as a chain of morphs, with deterministic video export. Where
 * `drift.ts`'s ambient show wanders a collection at random, the timeline is
 * the directed counterpart: a user arranges specific scenes in a specific
 * order, with per-step morph/hold timing they control.
 *
 * Steps are stored as already-ENCODED strings, never decoded — the same
 * opaque-string stance `collection.ts` and `history.ts` take, and for the
 * same reason: this module doesn't need `persist.ts` (or Three.js, or the
 * DOM) to move a step around. Each step is a frozen, independent copy (its
 * own `encoded` + `thumbnail` + its own `morphMs`/`holdMs` — and, since
 * the render mode it plays in), NOT a reference into
 * `collection.ts`'s library — deleting a collection entry, or editing the
 * live scene, can never reach in and break a saved timeline. The one way
 * the live scene reaches a step is the explicit Replace (`replace`): the
 * author loads a keyframe into the editor, changes it, and writes it back
 * under the same id, place, timings and continuous-motion flag.
 *
 * Unlike `SceneCollection`, which evicts its oldest entry once a save pushes
 * past its cap, `add` here REFUSES once the timeline is at `TIMELINE_CAP`
 * and returns `null`: a collection is a grab-bag where losing the oldest
 * keeper is a minor annoyance, but an authored sequence is order-sensitive —
 * silently dropping step 1 out from under a 20-step timeline would corrupt
 * the very thing the user built. For the same reason `persist()` never
 * evict-and-retries the way `collection.ts`'s does on a write failure:
 * shortening the sequence to make a write fit would corrupt it exactly as
 * badly as a silent eviction would. A persist failure (e.g. quota) is
 * swallowed instead — the in-memory list stays correct for the session,
 * just not durable, and the next successful edit gets another chance to
 * save.
 *
 * `seed` is the timeline's own determinism root, persisted alongside the
 * steps. Playback derives each leg's morph seed from it via `legSeed` (one
 * per departure→arrival transition), so re-playing the same timeline —
 * including a deterministic video export render — reproduces the exact same
 * point-for-point morph every time. `clear()` re-rolls it: a cleared
 * timeline is a fresh authoring session and shouldn't echo the old one's
 * morphs if scenes happen to be re-added in the same order.
 */

/**
 * One keyframe in the timeline. `encoded` is a `persist.ts` `encodeScene`
 * wire string — opaque and immutable here, exactly like `collection.ts`'s
 * `SavedScene.encoded` (this module never decodes it). `thumbnail` is a
 * small image data URL (may be `""` if capture failed). `morphMs` is how
 * long the morph INTO this step takes — the leg from the previous step. The
 * FIRST step has no such leg: playback enters it by a cut (see
 * {@link playbackTimings}), so its stored `morphMs` is inert, kept only so a
 * reorder that moves another step to the front can bring it back to life.
 * `holdMs` is how long playback dwells on this step, once arrived, before
 * the next leg departs.
 */
export interface TimelineStep {
  id: string;
  encoded: string;
  thumbnail: string;
  morphMs: number;
  holdMs: number;
  /** Render mode this keyframe plays in: the renderer that was
   * showing when it was captured; absent = the points explorer. Playback
   * enters this renderer on arrival and holds the schedule until the render
   * meets its iteration budget — mirroring `SavedScene.mode`, and
   * like it stored on the STEP, never inside `encoded`, so the scene
   * document itself stays render-mode-less. */
  mode?: SavedSceneMode;
  /** Sampled-Solid status captured with this keyframe; absent for old steps
   * and every independently routed Surface/Flame/Points step. */
  solidStatus?: SampledSolidStatus;
  /** Continuous-motion flag + speed: PRESENT marks this Flame or Surface
   * keyframe as a member of a continuous-motion block (see
   * {@link motionLegKind}); the value is the orbit (3D) / tumble (4D) speed
   * multiplier, in the session speed sliders' units
   * ({@link MOTION_SPEED_MIN}..{@link MOTION_SPEED_MAX}). Absent = classic
   * playback, byte for byte. Only ever present on a step whose mode
   * {@link isMotionBlockMode} admits: every write path drops it elsewhere. */
  motionSpeed?: number;
}

/**
 * A keyframe's SCENE content: what a row's Replace writes into an existing
 * step ({@link TimelineStore.replace}) and its Undo puts back — the frozen
 * document, its picture, the renderer it plays in and, for Solid, the
 * sampled session's status. Never the step's id, place, timings or
 * continuous-motion flag, which belong to the sequence rather than the
 * scene and survive a replace.
 */
export type TimelineStepContent = Pick<
  TimelineStep,
  "encoded" | "thumbnail" | "mode" | "solidStatus"
>;

/**
 * What an import file hands to {@link TimelineStore.replaceAll} — a
 * {@link TimelineStep} minus its `id`. Ids are storage-internal,
 * minted per `TimelineStore` instance (see `counter` below); a file produced
 * by a different session or device carries ids that mean nothing here, so
 * import always mints fresh ones rather than trusting the file's — the same
 * stance `collection.ts`'s `ImportableScene` takes on its own backup file.
 */
export type ImportableTimelineStep = Omit<TimelineStep, "id">;

/** localStorage key the timeline is persisted under; distinct from
 * `collection.ts`'s and `persist.ts`'s own keys so the three never collide. */
export const TIMELINE_STORAGE_KEY = "fractal-viewer:timeline";

/** Cap on stored steps; `add` refuses (returns `null`) rather than evict
 * once the timeline is at this size — see the module doc for why. */
export const TIMELINE_CAP = 20;

/** A freshly added step's `morphMs`, before the user tunes it. */
export const DEFAULT_STEP_MORPH_MS = 4000;

/** A freshly added step's `holdMs`, before the user tunes it. */
export const DEFAULT_STEP_HOLD_MS = 2000;

/** Per-field ceiling for `morphMs`/`holdMs` — both are clamped to
 * `[0, MAX_STEP_MS]` wherever they're set (load, `setTiming`). */
export const MAX_STEP_MS = 30_000;

/** Continuous-motion speed bounds and default — the auto-orbit and 4D
 * tumble speed sliders' own domain (index.html), so a stored speed means
 * exactly what that slider would. */
export const MOTION_SPEED_MIN = 0.1;
export const MOTION_SPEED_MAX = 3;
export const DEFAULT_MOTION_SPEED = 1;

/**
 * Whether a keyframe captured in `mode` can belong to a continuous-motion
 * block: the two renderers that can morph a system in place while the view
 * moves — Flame (the worker's `setSystem`) and Surface (the tracer's
 * in-place system swap). Points has no render to keep alive across a leg,
 * and Solid rebuilds its whole voxel volume per system. The one predicate
 * the sanitizer and the panel share.
 */
export function isMotionBlockMode(
  mode: SavedSceneMode | undefined,
): mode is "flame" | "surface" {
  return mode === "flame" || mode === "surface";
}

/**
 * The stored `motionSpeed` for a step in `mode`, or `undefined` to drop it:
 * only a step {@link isMotionBlockMode} admits may carry one, and only a
 * finite number survives (clamped into the slider domain). The one
 * sanitizer the storage load, the whole-timeline replace and the file import
 * share.
 */
export function sanitizeMotionSpeed(
  mode: SavedSceneMode | undefined,
  value: unknown,
): number | undefined {
  if (!isMotionBlockMode(mode)) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return Math.min(Math.max(value, MOTION_SPEED_MIN), MOTION_SPEED_MAX);
}

function motionSpeedFields(
  mode: SavedSceneMode | undefined,
  value: unknown,
): { motionSpeed?: number } {
  const speed = sanitizeMotionSpeed(mode, value);
  return speed === undefined ? {} : { motionSpeed: speed };
}

/**
 * `step` carrying `content` as its scene: a fresh object (a caller holding
 * the old one keeps it unchanged) with the step's own id and timings, and
 * `motionSpeed` kept only where `content.mode` can carry it. The one
 * builder {@link TimelineStore.replace} and its Undo share, in `add`'s key
 * order.
 */
function withContent(
  step: TimelineStep,
  content: TimelineStepContent,
  motionSpeed: number | undefined,
): TimelineStep {
  return {
    id: step.id,
    encoded: content.encoded,
    thumbnail: content.thumbnail,
    mode: content.mode,
    ...(content.mode === "solid" && content.solidStatus
      ? { solidStatus: content.solidStatus }
      : {}),
    morphMs: step.morphMs,
    holdMs: step.holdMs,
    ...motionSpeedFields(content.mode, motionSpeed),
  };
}

/**
 * The toast a row's Replace raises for keyframe `n` (1-based), given the
 * step as it was and the mode the replace wrote. A replace that keeps the
 * renderer says only that it happened; one that moves the keyframe to
 * another renderer says where it now plays, since a Replace clicked before
 * a load re-entered its renderer captures Points; and one that cost the ↻
 * flag ({@link isMotionBlockMode}) says that too, because the row's motion
 * block has just split.
 */
export function replacedKeyframeCopy(
  n: number,
  before: Pick<TimelineStep, "mode" | "motionSpeed">,
  mode: SavedSceneMode | undefined,
): string {
  const head = `Keyframe ${String(n)} replaced`;
  if (before.mode === mode) return head;
  const plays = `now plays in ${RENDERER_NAMES[mode ?? "points"]}`;
  return before.motionSpeed !== undefined && !isMotionBlockMode(mode)
    ? `${head} — ${plays}, continuous motion off`
    : `${head} — ${plays}`;
}

/** Injectable dependencies; all default to browser/runtime globals. */
export interface TimelineDeps {
  storage?: Pick<Storage, "getItem" | "setItem">;
  /** Clock for id minting; defaults to `Date.now`. Injected for tests. */
  now?: () => number;
  /** Fresh-seed roller, used at first load (no persisted/valid seed) and by
   * `clear()`. Defaults to a `Math.random`-based 32-bit-ish roll. Injected
   * for tests so a re-roll is observable/deterministic. */
  rollSeed?: () => number;
}

/**
 * Clamp a step timing value to `[0, MAX_STEP_MS]`. `NaN` has no ordering to
 * clamp by, so it floors to `0` rather than propagating; `±Infinity` clamp
 * to the nearest bound like any other out-of-range value. Shared by the
 * loader (a stored value that passed `isTimelineStep`'s type check may still
 * be out of range, or even non-finite via a raw JSON overflow literal like
 * `1e999`) and `setTiming` (whose caller has already filtered to finite
 * values, so the `NaN` branch is dead there, but cheap to keep uniform).
 */
function clampMs(value: number): number {
  if (Number.isNaN(value)) return 0;
  return Math.min(Math.max(value, 0), MAX_STEP_MS);
}

/** Type-guards `v` down to a finite `number` — used for the persisted
 * `seed`, where anything else (missing, a string, `NaN`, `±Infinity`) rolls
 * a fresh one rather than trusting a corrupt determinism root. */
function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/**
 * Validate one untrusted parsed step: a non-null object with the right
 * field TYPES. Like `collection.ts`'s `isSavedScene`, this exists because
 * `localStorage` is just JSON text that a corrupt write, a manual edit, or a
 * future/older build could have shaped differently — entries are checked
 * individually and dropped rather than rejecting the whole load.
 * `morphMs`/`holdMs` only need to be numbers, not FINITE numbers: an
 * in-range check here would wrongly drop an otherwise-good step over a
 * garbage timing value, when clamping it (see `clampMs`, applied by the
 * caller once a step passes this check) is enough to make it safe to keep.
 * The optional `mode` is NOT checked here either, the same stance
 * `collection.ts`'s `isSavedScene` takes on its own `mode` field: a garbage
 * value shouldn't cost the whole step, so `loadTimeline` sanitizes it
 * separately via the shared `sanitizedMode` instead of this
 * function rejecting the step outright.
 */
function isTimelineStep(v: unknown): v is TimelineStep {
  if (typeof v !== "object" || v === null) return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.id === "string" &&
    typeof o.encoded === "string" &&
    typeof o.thumbnail === "string" &&
    typeof o.morphMs === "number" &&
    typeof o.holdMs === "number"
  );
}

function sanitizedSolidStatusFields(
  mode: SavedSceneMode | undefined,
  value: unknown,
): { solidStatus?: SampledSolidStatus } {
  const status =
    mode === "solid" ? sanitizeSampledSolidStatus(value) : undefined;
  return status === undefined ? {} : { solidStatus: status };
}

/**
 * Load `{ seed, steps }` from `storage`. Never throws: no storage, a missing
 * key, invalid JSON, or a non-object payload all yield an empty timeline
 * with a freshly rolled seed. A missing or non-finite `seed` also rolls
 * fresh even when the steps are otherwise valid — a corrupt seed shouldn't
 * cost the authored sequence, just its determinism root. `steps` that isn't
 * an array yields no steps; otherwise each entry is validated individually
 * (`isTimelineStep`) and dropped alone if malformed, survivors have their
 * timings clamped (`clampMs`) and are truncated to the first `TIMELINE_CAP`
 * — sliced AFTER filtering, so a dropped entry doesn't shift a later valid
 * one out of the window — since the list is stored in playback order. A
 * survivor's `thumbnail` is sanitized at decode time via
 * `sanitizeThumbnailDataUrl` (imported from `collection.ts` — the one
 * validator the storage loads and the import path share): a hostile or
 * corrupt stored value degrades to `""`, never a non-image URL under the
 * player's `img.src`, while storage keeps whatever was written.
 */
function loadTimeline(
  storage: Pick<Storage, "getItem" | "setItem"> | undefined,
  rollSeed: () => number,
): { seed: number; steps: TimelineStep[] } {
  if (!storage) return { seed: rollSeed(), steps: [] };
  try {
    const raw = storage.getItem(TIMELINE_STORAGE_KEY);
    if (raw === null) return { seed: rollSeed(), steps: [] };
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) {
      return { seed: rollSeed(), steps: [] };
    }
    const o = parsed as Record<string, unknown>;
    const seed = isFiniteNumber(o.seed) ? o.seed : rollSeed();
    const stepsRaw: unknown = o.steps;
    const steps = Array.isArray(stepsRaw)
      ? stepsRaw
          .filter(isTimelineStep)
          .slice(0, TIMELINE_CAP)
          .map((s) => ({
            id: s.id,
            encoded: s.encoded,
            thumbnail: sanitizeThumbnailDataUrl(s.thumbnail),
            morphMs: clampMs(s.morphMs),
            holdMs: clampMs(s.holdMs),
            mode: sanitizedMode(s.mode),
            ...sanitizedSolidStatusFields(
              sanitizedMode(s.mode),
              (s as TimelineStep & { solidStatus?: unknown }).solidStatus,
            ),
            ...motionSpeedFields(
              sanitizedMode(s.mode),
              (s as TimelineStep & { motionSpeed?: unknown }).motionSpeed,
            ),
          }))
      : [];
    return { seed, steps };
  } catch {
    return { seed: rollSeed(), steps: [] };
  }
}

/**
 * The timeline's persistent store, backed by localStorage under
 * `TIMELINE_STORAGE_KEY`. The intended shape of use: an authoring UI calling
 * `add`/`remove`/`move`/`setTiming` as the user builds and tunes a sequence
 * (and `replace` when a keyframe loaded back into the editor is written
 * back), a playback driver reading `all()` + `seed` (via `legSeed`) to run
 * the morph chain, and `clear()` to start over.
 */
export class TimelineStore {
  private readonly storage?: Pick<Storage, "getItem" | "setItem">;
  private readonly now: () => number;
  private readonly rollSeed: () => number;
  private steps: TimelineStep[];
  private seedValue: number;
  /** Disambiguates two adds in the same millisecond — see `add`'s id
   * generation. Scoped to this instance, not persisted. */
  private counter = 0;

  constructor(deps?: TimelineDeps) {
    this.storage = deps?.storage ?? safeLocalStorage();
    this.now = deps?.now ?? Date.now;
    this.rollSeed =
      deps?.rollSeed ?? (() => Math.floor(Math.random() * 0xffffffff));
    const loaded = loadTimeline(this.storage, this.rollSeed);
    this.steps = loaded.steps;
    this.seedValue = loaded.seed;
  }

  /** Defensive copy of the steps, in playback order (index 0 first). */
  all(): TimelineStep[] {
    return [...this.steps];
  }

  get size(): number {
    return this.steps.length;
  }

  /** The persisted determinism seed — see `legSeed`. */
  get seed(): number {
    return this.seedValue;
  }

  /**
   * Append a new step at the end of the timeline (playback order — unlike
   * `SceneCollection.add`'s newest-first unshift). No dedupe: re-adding a
   * scene already present is legitimate authoring (e.g. an A → B → A loop),
   * unlike a collection save where a repeat is a re-bump of the same
   * keeper. The new step gets `DEFAULT_STEP_MORPH_MS`/`DEFAULT_STEP_HOLD_MS`
   * timings and an id minted the same way `SceneCollection.add` does
   * (`${this.now()}-${this.counter++}`). `mode` is the renderer
   * the capture came from; omit for the points explorer (see
   * {@link SavedSceneMode}). Returns `null` without persisting once the
   * timeline is already at `TIMELINE_CAP` — see the module doc for why this
   * refuses instead of evicting. Persists on success.
   */
  add(
    encoded: string,
    thumbnail: string,
    mode?: SavedSceneMode,
    solidStatus?: SampledSolidStatus,
  ): TimelineStep | null {
    if (this.steps.length >= TIMELINE_CAP) return null;
    const step: TimelineStep = {
      id: `${this.now()}-${this.counter++}`,
      encoded,
      thumbnail,
      mode,
      ...(mode === "solid" && solidStatus ? { solidStatus } : {}),
      morphMs: DEFAULT_STEP_MORPH_MS,
      holdMs: DEFAULT_STEP_HOLD_MS,
    };
    this.steps.push(step);
    this.persist();
    return step;
  }

  /** Remove the step with this id (no-op if absent). Persists. */
  remove(id: string): void {
    this.steps = this.steps.filter((s) => s.id !== id);
    this.persist();
  }

  /**
   * Re-insert a previously removed step at the position it was removed
   * from — the undo side of {@link remove}, the same delete-toast pattern
   * as `SceneCollection.restore`: the caller hands back the exact
   * `TimelineStep` `remove` took out, plus its old index, because once a
   * step is gone there is nothing left to re-derive either from — and a
   * removed step may be the only copy of its scene anywhere. Unlike the
   * collection there is no `createdAt` ordering to re-derive a slot from —
   * the timeline IS its order — so the index is remembered instead, clamped
   * into the current range (a timeline shrunk since the delete restores at
   * its tail). A no-op when a step with this id is already present (a
   * double-restore) or the timeline is back at `TIMELINE_CAP` (the freed
   * slot was refilled) — the same refuse-over-evict stance as {@link add}.
   * Persists on success.
   */
  restore(step: TimelineStep, at: number): void {
    if (this.steps.length >= TIMELINE_CAP) return;
    if (this.steps.some((s) => s.id === step.id)) return;
    const index = Math.max(0, Math.min(at, this.steps.length));
    this.steps.splice(index, 0, step);
    this.persist();
  }

  /**
   * Swap the step with this id with its neighbor `delta` places over (`-1`
   * toward the start, `1` toward the end) — the authoring UI's reorder
   * buttons. No-op, without persisting, when the id is unknown or the swap
   * would run off either end (moving the first step up, or the last step
   * down). Persists only when a swap actually happened.
   */
  move(id: string, delta: -1 | 1): void {
    const at = this.steps.findIndex((s) => s.id === id);
    if (at === -1) return;
    const to = at + delta;
    if (to < 0 || to >= this.steps.length) return;
    const [step] = this.steps.splice(at, 1);
    this.steps.splice(to, 0, step);
    this.persist();
  }

  /**
   * Update one step's morph/hold timing. Each field in `timing` is
   * independent and optional: an omitted field leaves the step's current
   * value alone, and a PROVIDED-but-non-finite value (e.g. `NaN` from a
   * momentarily-cleared number input) also leaves the current value alone
   * rather than zeroing it — only a provided finite value is clamped (see
   * `clampMs`) and stored. No-op, without persisting, on an unknown id;
   * otherwise persists once the step is found, even if neither field ended
   * up changing.
   */
  setTiming(id: string, timing: { morphMs?: number; holdMs?: number }): void {
    const step = this.steps.find((s) => s.id === id);
    if (!step) return;
    if (timing.morphMs !== undefined && Number.isFinite(timing.morphMs)) {
      step.morphMs = clampMs(timing.morphMs);
    }
    if (timing.holdMs !== undefined && Number.isFinite(timing.holdMs)) {
      step.holdMs = clampMs(timing.holdMs);
    }
    this.persist();
  }

  /**
   * Flag (a finite `speed`) or unflag (`undefined`) one step as a
   * continuous-motion block member. Refuses — returns `false` without
   * persisting — on an unknown id, a step outside {@link isMotionBlockMode},
   * or a non-finite speed (a momentarily-cleared number input). A finite
   * speed is clamped into the slider domain. Unflagging deletes the field,
   * so the step returns to classic byte for byte. Persists on success.
   */
  setMotion(id: string, speed: number | undefined): boolean {
    const step = this.steps.find((s) => s.id === id);
    if (!step) return false;
    if (speed === undefined) {
      delete step.motionSpeed;
    } else {
      const clamped = sanitizeMotionSpeed(step.mode, speed);
      if (clamped === undefined) return false;
      step.motionSpeed = clamped;
    }
    this.persist();
    return true;
  }

  /**
   * Replace one step's thumbnail, leaving everything else — `id`, `encoded`,
   * `mode`, both timings, and its place in the sequence — exactly as it was.
   * `SceneCollection.setThumbnail`'s twin, for the same reason: a
   * 📍 Add keyframe taken during a flame/solid/surface render's first-frame
   * gap files a POINT-CLOUD picture under that render's tag, and thumbnail-patch.ts
   * re-photographs the step once the render's own first frame lands (see
   * `thumbnail-patch.ts` for the correction and its invalidation rule). A
   * correction addresses the step in place — re-adding it would append a
   * second keyframe to an authored sequence.
   *
   * `holding`, when given, is the document the correction was taken for:
   * only a step whose `encoded` is still that string is patched. Unlike a
   * collection entry a keyframe's document can change under its id
   * ({@link replace} and its Undo), and a picture of a document the step no
   * longer holds is the wrong picture. Returns whether the step was patched;
   * `false` (a deleted step, or one that moved on) is a no-op that does not
   * persist.
   */
  setThumbnail(id: string, thumbnail: string, holding?: string): boolean {
    const step = this.steps.find((s) => s.id === id);
    if (!step) return false;
    if (holding !== undefined && step.encoded !== holding) return false;
    step.thumbnail = thumbnail;
    this.persist();
    return true;
  }

  /**
   * Write `content` into the step with this id, in place: a row's Replace,
   * which hands the keyframe loaded into the editor the scene as edited
   * since. Everything that belongs to the SEQUENCE rather than the scene
   * stays — the id (the row's loaded mark and leg verdict line are keyed by
   * it), its place, both timings, and its continuous-motion speed while the
   * new mode can carry one ({@link isMotionBlockMode}; dropped otherwise,
   * the rule every write path applies). `solidStatus` is kept for a Solid
   * step only, `add`'s rule. A late thumbnail correction taken of the old
   * document no longer lands here ({@link setThumbnail}'s `holding`).
   *
   * Returns the step as it was — detached from the store, so a later edit
   * cannot reach it — for the caller's Undo ({@link revertReplace}), or
   * `null`, without persisting, for an unknown id. Persists on success.
   */
  replace(id: string, content: TimelineStepContent): TimelineStep | null {
    const at = this.steps.findIndex((s) => s.id === id);
    if (at === -1) return null;
    const before = this.steps[at];
    this.steps[at] = withContent(before, content, before.motionSpeed);
    this.persist();
    return before;
  }

  /**
   * Undo a {@link replace}: put `before` — what it returned — back in place,
   * by id: its scene content AND its continuous-motion speed, which a
   * replace into a mode that cannot carry one dropped. The CURRENT timings
   * stay: a replace never touches them, so a timing edit made since is not
   * the replace's to undo. Returns `false`, without persisting, when the
   * step is gone (removed, or the timeline was replaced by an import).
   */
  revertReplace(before: TimelineStep): boolean {
    const at = this.steps.findIndex((s) => s.id === before.id);
    if (at === -1) return false;
    this.steps[at] = withContent(this.steps[at], before, before.motionSpeed);
    this.persist();
    return true;
  }

  /**
   * Replace the ENTIRE timeline with `steps` and `seed` — the import file's
   * whole-timeline REPLACEMENT, not a merge. An authored sequence
   * isn't mergeable the way a collection backup is: `SceneCollection.
   * importScenes` interleaves a backup's entries into whatever library
   * already exists, but a timeline IS its order — there's no sensible way to
   * splice one imported sequence into another already-arranged one. So
   * import swaps the whole thing out instead, and the CALLER owns any undo
   * snapshot (e.g. capturing `all()`/`seed` beforehand) — this method
   * doesn't stage one itself.
   *
   * Each incoming step is minted a fresh id the same way `add` does
   * (`${this.now()}-${this.counter++}`) — imported steps carry none (a
   * timeline file omits `id`, the same storage-internal field the collection
   * file omits) — and its timings are clamped the same way the storage
   * loader clamps a loaded step's (`clampMs`): a hand-edited file can carry a
   * raw JSON overflow literal like `1e999`, which parses to `Infinity`.
   * Steps beyond `TIMELINE_CAP` are dropped by the same leading slice
   * `loadTimeline` applies.
   *
   * An omitted or non-finite `seed` rolls a fresh one via `rollSeed` —
   * `loadTimeline`'s exact stance on its own missing/corrupt seed: it
   * shouldn't cost the authored sequence, just its determinism root.
   * Persists.
   */
  replaceAll(steps: readonly ImportableTimelineStep[], seed?: number): void {
    this.steps = steps.slice(0, TIMELINE_CAP).map((s) => ({
      id: `${this.now()}-${this.counter++}`,
      encoded: s.encoded,
      thumbnail: s.thumbnail,
      mode: s.mode,
      ...(s.mode === "solid" && s.solidStatus
        ? { solidStatus: s.solidStatus }
        : {}),
      morphMs: clampMs(s.morphMs),
      holdMs: clampMs(s.holdMs),
      ...motionSpeedFields(s.mode, s.motionSpeed),
    }));
    this.seedValue = isFiniteNumber(seed) ? seed : this.rollSeed();
    this.persist();
  }

  /**
   * Empty the timeline and re-roll its `seed` — a cleared timeline is a
   * fresh deterministic universe, not a continuation of the old one's
   * morphs. Persists.
   */
  clear(): void {
    this.steps = [];
    this.seedValue = this.rollSeed();
    this.persist();
  }

  /**
   * Write `{ seed, steps }` to storage, swallowing any thrown error (e.g. a
   * full-quota `QuotaExceededError`) instead of evicting steps to make the
   * write fit — see the module doc for why. A failed write leaves the
   * in-memory list exactly as the edit left it; only durability is lost. A
   * no-op when no storage is available.
   */
  private persist(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(
        TIMELINE_STORAGE_KEY,
        JSON.stringify({ seed: this.seedValue, steps: this.steps }),
      );
    } catch {
      // Swallowed deliberately — see the doc comment above.
    }
  }
}

/**
 * Deterministic morph seed for playback leg `index` of a timeline whose
 * stored seed is `seed`. One `mulberry32` draw per leg, keyed off the
 * timeline's own seed AND the leg index (via `Math.imul`, which keeps the
 * mixing in 32-bit integer space the way the rest of the codebase's PRNG
 * code does — see `rng.ts`), so every playback run of the same timeline
 * hands each leg the same 32-bit morph seed. That per-run repeatability is
 * the deterministic half of the timeline's video export: re-rendering the same
 * timeline reproduces the exact same point-for-point morphs, frame for
 * frame.
 */
export function legSeed(seed: number, index: number): number {
  return (
    Math.floor(
      mulberry32((seed ^ Math.imul(index + 1, 0x9e3779b9)) >>> 0)() *
        0x100000000,
    ) >>> 0
  );
}

/**
 * The timings playback actually runs, index-aligned with the steps — THE one
 * definition the player's schedule, the authored-length label, the export's
 * frame count and its file budget, and each leg's launch all read.
 *
 * The first step is entered by a CUT: `morphMs` is zero there whatever the
 * step stores. A timeline is a self-contained clip, and a morph into its
 * first step could only start from whatever scene happened to be in the
 * editor when Play or Export was pressed — a lead-in the author never
 * authored, shown in the editor's renderer (Points), and, in an export,
 * recorded. Live playback cuts too, so the preview shows what the export
 * records. Every later step keeps its authored morph.
 */
export function playbackTimings(
  steps: readonly Pick<TimelineStep, "morphMs" | "holdMs">[],
): { morphMs: number; holdMs: number }[] {
  return steps.map((step, i) => ({
    morphMs: i === 0 ? 0 : step.morphMs,
    holdMs: step.holdMs,
  }));
}

/**
 * Total authored playback duration: the sum of {@link playbackTimings} — every
 * step's `morphMs` + `holdMs`, except that the first step's morph is a cut and
 * contributes nothing. Takes a `Pick` rather than full `TimelineStep`s so a
 * caller sketching a hypothetical timing edit (e.g. a live slider preview)
 * doesn't need to fabricate `id`/`encoded`/`thumbnail` just to total it up.
 */
export function timelineDurationMs(
  steps: readonly Pick<TimelineStep, "morphMs" | "holdMs">[],
): number {
  return playbackTimings(steps).reduce(
    (total, step) => total + step.morphMs + step.holdMs,
    0,
  );
}

/**
 * What leg `index` (the morph INTO step `index`, from step `index - 1`; the
 * first step is entered by a cut, which counts as a classic leg of length
 * zero) does under continuous motion:
 *
 * - `"classic"` — neither end is flagged: today's leg exactly.
 * - `"enter"` — the arrival is flagged and starts a block: the leg itself
 *   is classic (Points morph, glide to the saved pose, the arrival's
 *   renderer on arrival); the automatic motion starts from that pose once
 *   it lands.
 * - `"inside"` — both ends flagged in the SAME render mode: the morph
 *   renders in that mode while the motion runs on, over a view easing to
 *   the arrival's saved one (`block-view.ts`).
 * - `"leave"` — only the departure is flagged: the motion stops and the
 *   leg glides from wherever it ended to the arrival's saved pose.
 *
 * A block is a run of flagged steps of ONE render mode: a renderer cannot
 * morph into another one in place, so a leg between two flagged steps of
 * different modes is a boundary — the departing block ends and the arrival
 * enters a new one, which is exactly an `"enter"` leg (any leg that is not
 * `"inside"` stops the running motion).
 *
 * The hold AFTER leg `index` runs the motion exactly when step `index` is
 * flagged — i.e. after an `"enter"` or `"inside"` leg.
 */
export type MotionLegKind = "classic" | "enter" | "inside" | "leave";

export function motionLegKind(
  steps: readonly Pick<TimelineStep, "motionSpeed" | "mode">[],
  index: number,
): MotionLegKind {
  const arrival = steps[index];
  const departure = index > 0 ? steps[index - 1] : undefined;
  const arrives = arrival?.motionSpeed !== undefined;
  const departs = departure?.motionSpeed !== undefined;
  if (arrives) {
    return departs && departure?.mode === arrival?.mode ? "inside" : "enter";
  }
  return departs ? "leave" : "classic";
}

/**
 * The keyframe from which the next one would morph in Surface: the last one,
 * when it is a flagged Surface keyframe. The live line under Add keyframe, the
 * preset menu's marks and the Evolve dialog's morph option all judge from it.
 */
export function surfaceMotionKeyframe<
  Step extends Pick<TimelineStep, "motionSpeed" | "mode">,
>(steps: readonly Step[]): Step | null {
  const last = steps.at(-1);
  return last?.mode === "surface" && last.motionSpeed !== undefined
    ? last
    : null;
}

/**
 * The speed a newly flagged step `index` starts with: the nearest flagged
 * step BEFORE it, so a block authored left to right keeps one speed unless
 * the author changes it; {@link DEFAULT_MOTION_SPEED} when none precedes.
 */
export function inheritedMotionSpeed(
  steps: readonly Pick<TimelineStep, "motionSpeed">[],
  index: number,
): number {
  for (let i = Math.min(index, steps.length) - 1; i >= 0; i--) {
    const speed = steps[i].motionSpeed;
    if (speed !== undefined) return speed;
  }
  return DEFAULT_MOTION_SPEED;
}

/** localStorage access throws in some private-browsing / sandboxed contexts,
 * and there is no `window` at all outside a browser. Copied from
 * `collection.ts` rather than imported — it isn't exported there. */
function safeLocalStorage(): Storage | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}
