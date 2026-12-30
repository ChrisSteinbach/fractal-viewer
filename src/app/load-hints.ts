/**
 * The pending load-hint policy: a whole-system load arms up to
 * five hints that wait for the loaded cloud to actually LAND before they
 * fire — the render mode a preset/gallery entry/timeline step was authored
 * for, the deterministic accumulator seed a timeline render
 * keyframe pins, the saved 4D rotor/slice pose a document
 * carries, the authored view (camera, and 4D pose) a preset carries in
 * place of the auto-fit, and that the load is a ready-made scene of the menu,
 * which opens in its renderer by itself and may have a tip for its visitor.
 * Deferring them to arrival is the point: entering the
 * hinted renderer THEN — not at click time — lets the flame's frozen
 * projection snapshot a camera already fitted to the NEW attractor, and
 * applying the pose THEN lands it on top of the fresh-visit reset instead of
 * under it.
 *
 * What this module adds over three bare fields is the AWAIT KEY. The hints
 * used to be consumed (or discarded) by ANY replaced arrival, not the arrival
 * of the load that armed them — and a replaced request from the PREVIOUS load
 * can still be in flight when the next load arms. The interleaving is
 * deterministic, not exotic: a backgrounded tab's catch-up frame sends
 * timeline leg N's terminal replaced request and launches leg N+1 in one tick
 * (main.ts orders it exactly that way), so leg N's arrival consumed leg N+1's
 * hints — the mode entered a morph early with the wrong framing. Worse and
 * silent: a stale FLAT arrival nulled the pending 4D pose unconditionally, so
 * the real load's saved pose was discarded and the view fell back to the
 * fresh-visit reset — no error, just a scene restored posed wrong.
 *
 * So the await key — the smallest generation-request id that can be the
 * arming load's own — is recorded when the load's OPENING CLEAR runs
 * (`clearAll`, from the applyDecodedSnapshot/applyEdit every load path
 * enters through), via the injected `nextRequestId`
 * (CloudGenerator.peekNextId: ids are stamped monotonically at post time).
 * Consumption then requires `request.id >= awaitId`:
 *
 * - Captured at the CLEAR, not at the later arm, because the apply BETWEEN
 *   them can post the load's own landing synchronously: the non-morph
 *   restore path (undo/redo across a replace) and every reduced-motion load
 *   call `regenerate(true, ...)` inside the apply, so a key read at arm
 *   time would sit one id PAST the load's own request and the hint could
 *   never fire — the undo path's saved 4D pose would be silently lost, the
 *   precise symptom this module exists to fix, through a different door.
 * - `>=`, never `===`, because a morphing load's terminal replaced request
 *   is posted at morph END, many ids after the clear (every intermediate
 *   takes one) — and because the generator's latest-wins pending slot
 *   OR-merges a parked terminal into the NEWER request that overwrites it,
 *   so the arrival that lands a load's replacement can carry a later id
 *   than the load's own.
 * - An arrival BELOW the key is a request posted BEFORE this load began: an
 *   in-flight leftover of a previous load, which must neither consume a
 *   hint nor discard one. A request posted DURING the load's own apply — a
 *   snapped previous morph's terminal, or the load's own immediate
 *   regenerate — sits at or above the key and stays consumable, exactly as
 *   it always was: the fix draws the line at the load boundary, not inside
 *   the load's own tick.
 *
 * One await key covers every hint because every arming site sits
 * immediately after an applyDecodedSnapshot/applyEdit that cleared them all
 * on the load's behalf — at any moment the armed hints all belong to the same
 * load, and the clear that wiped the previous load's hints is the same call
 * that opened this load's window. The seed is the one hint consumed OUT of
 * the arrival handler (nextRenderSeed takes it at whichever session start
 * the mode hint triggers), so `takeSeed` stays unconditional, exactly as
 * before.
 *
 * Every load also says how it will land ({@link PendingLoadHints.willLand}), for
 * two reasons. A step back or forward over an edit in place must leave the
 * view alone, so its request does not carry the `replaced` mark that starts a
 * fresh visit; it never morphs, so the one request it sends is its landing all
 * the same. And steps can outrun a landing (a held Ctrl+Z, an edit undone while
 * a scene is still morphing in): the step supersedes it, and takes over what it
 * still owed ({@link PendingLoadHints.owed}).
 *
 * Pure and DOM-free so the interleaving is pinned by unit tests — the
 * standing extraction discipline; main.ts keeps only the wiring.
 */
import type { RenderMode } from "./state-model";
import type { PresetView } from "../examples/presets-tables";
import type { FourDPose } from "../view/four-d-view";

/** The two request fields consumption keys on — structurally satisfied by
 * `cloud-worker-core.ts`'s CloudRequest without importing its full wire. */
export interface HintArrival {
  id: number;
  replaced: boolean;
}

/** A step back or forward that lands as a replaced scene, or in place. */
export type HistoryStep = "step" | "inPlace";

/** How a load lands: with its replaced cloud, or, in place, with its only one. */
export type Landing = "load" | HistoryStep;

/** What a landing that has not come yet was going to bring. */
export interface OwedLanding {
  landing: Landing;
  /** Whether it frames the camera. */
  fit: boolean;
  mode: RenderMode | null;
  seed: number | null;
  view: PresetView | null;
  /** Null for a scene that has no 4D view, undefined when nothing was said
   * about it: a preset's starts afresh. */
  pose: FourDPose | null | undefined;
}

export class PendingLoadHints {
  private modeHint: RenderMode | null = null;
  private seedHint: number | null = null;
  private poseHint: FourDPose | null = null;
  /** True while a loaded document's Saved-view 4D field — including an
   * explicit ABSENCE from a legacy/flat document — still waits to land. */
  private poseArmed = false;
  /** A preset's authored view (`presets-tables.ts`'s PRESET_VIEWS), replacing the
   * arrival's camera auto-fit. Its 4D half needs the landed cloud's bounds,
   * which is why it waits for the arrival rather than applying at click. */
  private viewHint: PresetView | null = null;
  /** The load is a ready-made scene. Its tip is what to try there, said with
   * the first picture of the renderer the mode hint names. */
  private readyMadeHint: { tip: string | null } | null = null;
  /** How the last load lands, or null after a plain edit, which owes nothing. */
  private landing: Landing | null = null;
  private fit = false;
  /** Whether that landing is still to come. */
  private waiting = false;
  /** The request id the armed hints await — see the module doc. Stale (from
   * an older load) whenever nothing is armed, which is harmless: every take/
   * release no-ops on a null hint. */
  private awaitId = 0;

  /**
   * @param nextRequestId The id the NEXT generation request will be stamped
   * with (CloudGenerator.peekNextId), read lazily at each {@link clearAll} —
   * main.ts constructs this before the generator exists, and no clear can
   * run that early.
   */
  constructor(private readonly nextRequestId: () => number) {}

  /** The armed render mode, un-consumed — timelinePlayer's holding check
   * reads "is the render this hold awaits still coming". */
  get mode(): RenderMode | null {
    return this.modeHint;
  }

  /**
   * Whether the view the user is owed is already in place and only waits for
   * its renderer: a document that brought its camera, or a step in place. It
   * must reach that renderer as it stands, so automatic motion pauses until
   * then. A preset does not count: its camera is still being fitted.
   */
  get viewWaits(): boolean {
    return (
      this.waiting &&
      this.modeHint !== null &&
      (this.poseArmed || this.landing === "inPlace")
    );
  }

  /** Whether the camera is still the former scene's: the awaited landing frames
   * its own. Until then the document has none, or a link copied meanwhile would
   * open where the scene before was seen from. */
  get framesOnLanding(): boolean {
    return this.waiting && this.fit;
  }

  /** Everything the awaited landing still brings, for a step back or forward
   * that supersedes it to take over. Null once it has come. */
  get owed(): OwedLanding | null {
    if (this.landing === null || !this.waiting) return null;
    return {
      landing: this.landing,
      fit: this.fit,
      mode: this.modeHint,
      seed: this.seedHint,
      view: this.viewHint,
      pose: this.poseArmed ? this.poseHint : undefined,
    };
  }

  /** Arm the render-mode hint. `null` is a real arm (onPreset passes
   * `PRESET_RENDER_HINTS[preset] ?? null` — most presets clear). Value only:
   * the await key was captured by the load's opening {@link clearAll}. */
  armMode(mode: RenderMode | null): void {
    this.modeHint = mode;
  }

  /** Arm the deterministic accumulator seed (timeline legs only). */
  armSeed(seed: number): void {
    this.seedHint = seed;
  }

  /** The armed preset view, un-consumed — the morph's camera chase stands
   * down while one is waiting, since the landing replaces the fit it chases
   * toward. */
  get view(): PresetView | null {
    return this.viewHint;
  }

  /** Arm a preset's authored view. `null` is a real arm (onPreset passes
   * `PRESET_VIEWS[preset] ?? null`: most presets auto-fit). */
  armView(view: PresetView | null): void {
    this.viewHint = view;
  }

  /** Whether the last load was a step back or forward: it returns to the
   * renderer its user had chosen, and nothing opens by itself. */
  get isStep(): boolean {
    return this.landing === "step" || this.landing === "inPlace";
  }

  /** Arm that a ready-made scene is on its way. `null` where it has no tip. */
  armReadyMade(tip: string | null): void {
    this.readyMadeHint = { tip };
  }

  /**
   * Arm the loaded document's 4D Saved-view field. `null` is a real arm: it
   * prevents a delayed persistence tick from attaching the outgoing live
   * view's pose to a target document that carried none.
   */
  armPose(pose: FourDPose | null): void {
    this.poseHint = pose;
    this.poseArmed = true;
  }

  /**
   * Resolve the FourDPose a persistence snapshot should use while a loaded
   * document is still waiting for its replacement cloud. The target's saved
   * value outranks the outgoing live view until arrival, and a scene that brings
   * none has none until then: it starts afresh when it lands. Once it has, the
   * current live framing wins again.
   */
  poseForDocument(live: FourDPose | undefined): FourDPose | undefined {
    if (this.poseArmed) return this.poseHint ?? undefined;
    return this.waiting && this.landing !== "inPlace" ? undefined : live;
  }

  /** How the load that just opened lands (see the module doc). Said after its
   * {@link clearAll} and before its request goes out. */
  willLand(landing: Landing, fit: boolean): void {
    this.landing = landing;
    this.fit = fit;
    this.waiting = true;
  }

  /** Whether `arrival` lands the awaited load: its own replaced request, or
   * the only request of a step in place. */
  private lands(arrival: HintArrival): boolean {
    return (
      arrival.id >= this.awaitId &&
      (arrival.replaced || this.landing === "inPlace")
    );
  }

  /**
   * Every edit/load path's "a fresh edit supersedes whatever was waiting":
   * applyEdit, applyDecodedSnapshot, and a manual render-mode switch — AND
   * the moment the next load's await key is captured (see the module doc):
   * this runs at the top of the apply, BEFORE the apply can post the load's
   * own first request, so that request is `>=` the key and stays
   * consumable, while everything already in flight from before falls below
   * it. A clear with no arms after it (an ordinary edit, a manual mode
   * switch) just leaves the key high and the hints empty — harmless, since
   * every take/release no-ops on a null hint.
   */
  clearAll(): void {
    this.modeHint = null;
    this.seedHint = null;
    this.poseHint = null;
    this.poseArmed = false;
    this.viewHint = null;
    this.readyMadeHint = null;
    this.landing = null;
    this.waiting = false;
    this.awaitId = this.nextRequestId();
  }

  /** The user's hand landing on the 4D view takes it back from the document
   * (releaseFourDPoseControl): drop the pose, keep any mode/seed — a
   * timeline leg's render entry survives a mid-glide rotor grab. */
  clearPose(): void {
    this.poseHint = null;
    this.poseArmed = false;
  }

  /**
   * Consume the mode hint iff `arrival` is the awaited load's own replaced
   * landing (or a later one). A stale replaced arrival — id below the key —
   * returns null AND leaves the hint armed for the real landing.
   */
  takeMode(arrival: HintArrival): RenderMode | null {
    if (!this.lands(arrival)) return null;
    const mode = this.modeHint;
    this.modeHint = null;
    return mode;
  }

  /** Consume the view hint on the awaited load's own replaced landing —
   * {@link takeMode}'s exact gate: a stale replaced arrival returns null and
   * leaves the view armed for the real landing. */
  takeView(arrival: HintArrival): PresetView | null {
    if (!this.lands(arrival)) return null;
    const view = this.viewHint;
    this.viewHint = null;
    return view;
  }

  /** Consume that hint on the awaited load's own landing, as {@link takeMode}
   * does its renderer. Null for any other load. */
  takeReadyMade(arrival: HintArrival): { tip: string | null } | null {
    if (!this.lands(arrival)) return null;
    const hint = this.readyMadeHint;
    this.readyMadeHint = null;
    return hint;
  }

  /** Consume the seed hint — unconditional, at whichever flame/solid session
   * start the consumed mode hint triggered (nextRenderSeed). */
  takeSeed(): number | null {
    const seed = this.seedHint;
    this.seedHint = null;
    return seed;
  }

  /**
   * The pose to apply where the fresh-visit reset would otherwise fire, or
   * null. Gated on the id alone — the first non-flat arrival of a morphing
   * load is replaced:FALSE and must still show the destination orientation —
   * and NOT consumed here: a morph's in-between arrivals must not strand the
   * terminal one pose-less (releasePose below keys off the replaced landing).
   * A stale arrival gets null: it must not apply the NEXT load's pose to the
   * PREVIOUS load's cloud.
   */
  poseFor(arrival: HintArrival): FourDPose | null {
    return this.poseArmed && arrival.id >= this.awaitId ? this.poseHint : null;
  }

  /**
   * Discard the pose hint once the awaited load's replaced request lands —
   * even when it lands flat (a corrupt document can pair a 4D pose with flat
   * transforms). The fix this module exists for: a stale replaced arrival
   * (id below the key) no longer discards a pose the NEXT load is still
   * waiting to land.
   */
  releasePose(arrival: HintArrival): void {
    if (!this.lands(arrival)) return;
    this.waiting = false;
    this.poseHint = null;
    this.poseArmed = false;
  }
}
