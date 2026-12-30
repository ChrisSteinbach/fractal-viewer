/** The requested cloud, from discrete replacements and coalesced edits to
 * frame-by-frame morph samples. Only the terminal sample owns a load's fit.
 * The displayed picture stays in points-cloud until the worker replies. */
import { MAX_CUSTOM_MESH_RUNTIME_ASSETS } from "../shape/mesh-asset";
import type { SerializedPreparedMeshAsset } from "../shape/mesh-registry";
import type { MorphSystem } from "../remix/morph";
import {
  CloudGenerator,
  type CloudGeneratorDeps,
  type CloudParams,
} from "../points/cloud-generator";
import { documentCloudParams } from "./cloud-request";
import {
  MorphTween,
  MORPH_TWEEN_MS,
  type MorphSample,
} from "../remix/morph-tween";
import { MorphBudget } from "../remix/morph-budget";
import { toSnapshot, type SceneSnapshot } from "./scene-snapshot";
import { createFrameCoalescer } from "./regen-scheduler";
import { sceneCustomMeshIds } from "./scene-mesh-assets";
import { morphSystemOf } from "./state-composition";
import type { AppState } from "./state-model";

interface GenerationDeps extends CloudGeneratorDeps {
  state(): AppState;
  markStale(): void;
  customMeshWires(
    snapshot: SceneSnapshot,
  ): readonly SerializedPreparedMeshAsset[];
  nowMs(): number;
  offline(): boolean;
  prefersReducedMotion(): boolean;
  raf: (cb: () => void) => number;
  caf: (handle: number) => void;
}

export function createPointsGeneration(app: GenerationDeps) {
  const morphTween = new MorphTween();
  let morphFinalFit = false;
  const morphBudget = new MorphBudget();
  const cloudGenerator = new CloudGenerator({
    createWorker: app.createWorker,
    computeSync: app.computeSync,
    now: app.now,
    defer: app.defer,
    onResult(result, request, elapsedMs) {
      morphBudget.note(elapsedMs, request.numPoints);
      app.onResult(result, request, elapsedMs);
    },
  });
  const regenScheduler = createFrameCoalescer(
    () => regenerate(),
    app.raf,
    app.caf,
  );
  let subjectFitPending = false;

  function beginDocument() {
    subjectFitPending = false;
    cloudGenerator.beginDocument();
  }

  function regenerate(replaced = false, fit = false): void {
    // A document-true generation declares any in-flight morph over:
    // snap it — its terminal request goes out first, then this request
    // supersedes it (parking in the generator's latest-wins slot, whose
    // OR-merge keeps the terminal request's replaced/fit if they collapse).
    // Covers the explicit Regenerate click, a slider/drag's coalesced run,
    // and every other edit path that regenerates. No-op when no morph runs.
    snapMorph();
    // This request supersedes any coalesced run a drag/slider burst left
    // queued for the next frame — drop it so it can't fire a redundant second
    // request; the generator's own latest-wins slot handles anything already
    // in flight. Harmlessly a no-op when nothing is pending, including when
    // this call IS the coalesced run (the coalescer clears its handle before
    // invoking us).
    regenScheduler.cancel();
    // A pending subject fit arms this request: a discrete subject-block edit
    // replaced the cloud's subject wholesale, and the object the camera
    // should frame is somewhere else — the fit rides whichever regenerate
    // actually runs, so a superseding slider tick keeps the intent. Consumed
    // here so it can never surprise a later, unrelated regeneration.
    const fitIntent = fit || subjectFitPending;
    subjectFitPending = false;
    app.markStale();
    cloudGenerator.request(cloudParams(replaced, fitIntent));
  }

  /**
   * The whole-system-replacement regeneration: where a plain
   * `regenerate(true, fit)` would snap the display to the freshly loaded
   * system, this tweens it there — start (or chain-restart, see
   * MorphTween.start) a morph from the pre-load system toward the
   * document's new one, and let animate()'s per-frame poll stream the
   * interpolated generation requests. `from` must be captured BEFORE the
   * load mutated the document; `state` already IS the target here.
   * `durationMs` is the morph's length — the click-feedback default unless
   * a drift leg asks for its slower glide. Reduced motion opts out
   * entirely: the current snap behavior IS the reduced-motion path (the
   * `finish()` discard covers a morph left in flight when the OS preference
   * flipped mid-tween — the plain replaced request supersedes it whole).
   *
   * `seed` pins the morph's generation seed: a timeline playback leg passes
   * its deterministic per-leg seed (timeline.ts's legSeed) so every run of
   * the same timeline generates the same content stream; omitted, a fresh
   * random seed is rolled as ever. (A chained restart keeps the in-flight
   * morph's seed regardless — see MorphTween.start — which is itself the
   * timeline's own earlier leg seed during playback.)
   */
  function regenerateReplaced(
    from: MorphSystem,
    fit: boolean,
    durationMs = MORPH_TWEEN_MS,
    seed?: number,
  ): void {
    beginDocument();
    if (app.prefersReducedMotion()) {
      morphTween.finish();
      regenerate(true, fit);
      return;
    }
    // Supersede any coalesced pending run, exactly like regenerate() does —
    // the morph's own per-frame requests take over from here.
    regenScheduler.cancel();
    const target = currentMorphSystem();
    if (durationMs <= 0) {
      // A zero-length morph is a CUT (a timeline's first keyframe): send the
      // terminal request the morph would have ended on, now, under the same
      // pinned seed — not a tween whose first sample, taken on the very
      // millisecond it started, divides zero by zero. Any morph already in
      // flight is superseded whole: the document it was heading to is gone.
      morphTween.finish();
      morphFinalFit = fit;
      requestMorphSample({
        system: target,
        seed: seed ?? rollSeed(),
        final: true,
      });
      return;
    }
    const snapped = morphTween.start(
      from,
      target,
      seed ?? rollSeed(),
      // nowMs, not performance.now(): a timeline leg's morph must start on
      // the offline export's virtual clock, and animate() samples it with the
      // same clock.
      app.nowMs(),
      durationMs,
      (live, next) => {
        const ids = new Set([
          ...sceneCustomMeshIds(morphSnapshot(live)),
          ...sceneCustomMeshIds(morphSnapshot(next)),
        ]);
        return ids.size <= MAX_CUSTOM_MESH_RUNTIME_ASSETS;
      },
    );
    // A rapidly chained A -> B -> C morph can otherwise retain the union of
    // the live A/B intermediate and C, exceeding the explicit two-scene
    // working set. Snap to B first, then continue B -> C under the same seed.
    // This is the OLD endpoint, now the first intermediate of the new leg.
    // It must not consume the new load's camera, renderer or pose hints.
    if (snapped) requestMorphSample({ ...snapped, final: false });
    morphFinalFit = fit;
  }

  /** Project a morph system through the same scene dependency collector used
   * by cloudParams. The live target schedule remains in force during a
   * morph, while the interpolated transforms/final/trap replace its authored
   * endpoints. */
  function morphSnapshot(system: MorphSystem): SceneSnapshot {
    const state = app.state();
    return {
      ...toSnapshot(state),
      transforms: system.transforms,
      finalTransform: system.finalTransform ?? undefined,
      shapeTrap: system.shapeTrap ?? undefined,
      tiling: system.tiling ?? undefined,
      sphairahedron: system.sphairahedron ?? undefined,
    };
  }

  /** The attractor-shaping subset of the live document (morph.ts's
   * MorphSystem) — a morph endpoint, and equally the system fields a plain
   * generation request snapshots. */
  function currentMorphSystem(): MorphSystem {
    return morphSystemOf(app.state());
  }

  // Send one morph sample as a generation request. Intermediates go out
  // replaced:false / fit:false at a capped point count, so the fresh-visit
  // view resets, the camera fit, and a preset's render-mode hint all fire
  // exactly once — on the terminal sample's request, which is the REAL
  // replaced request the suppressed load regenerate would have sent: full
  // point count, `fit` as remembered from the load, and the SAME pinned seed
  // as every intermediate, so the settled cloud is the flow's own endpoint
  // rather than a fresh re-roll.
  function requestMorphSample(sample: MorphSample): void {
    app.markStale();
    cloudGenerator.request(
      cloudParams(sample.final, sample.final && morphFinalFit, sample),
    );
  }

  // Snap any in-flight morph straight to its target by sending its terminal
  // request immediately — the ONLY cancellation shape MorphTween supports
  // (see morph-tween.ts's "No cancel()"). No-op when idle. Call sites mirror
  // showcase.cancel's checklist: ordinary edits (applyEdit / regenerate),
  // entering a flame/solid render, and starting a build replay — while a NEW
  // replace-load deliberately does NOT snap (regenerateReplaced chain-restarts
  // the tween instead) and undo/redo discards rather than snaps (see
  // applyDecodedSnapshot).
  function snapMorph(): void {
    const sample = morphTween.finish();
    if (sample) requestMorphSample(sample);
  }

  // Snapshot the current document into a generation request (see
  // cloud-worker-core.ts's CloudRequest). The seed is rolled here — a live
  // Math.random can't cross postMessage — which as a side effect makes each
  // generation a reproducible pure function of its request, exactly like the
  // flame/voxel renders' start commands.
  //
  // A morph sample overrides only the attractor-shaping fields and pins the
  // seed; everything else — point count, color-bake inputs — derives from
  // live state as usual. The 4D routing flag follows the SAMPLED system's own
  // flatness, not the document's: mid-morph a flat↔4D pair takes the 4D path
  // exactly while the interpolated maps carry live w blocks
  // (cloud-request.ts's cloudIsNonFlat).
  function cloudParams(
    replaced: boolean,
    fit: boolean,
    morph?: MorphSample,
  ): CloudParams {
    const state = app.state();
    const meshAssets = app.customMeshWires(
      morph ? morphSnapshot(morph.system) : toSnapshot(state),
    );
    return {
      ...documentCloudParams(state, morph?.system),
      // Intermediates run at the adaptive budget — sized from measured
      // generation latency so each frame's request fits in roughly one
      // animation frame on this device (morph-budget.ts), scaled by the
      // user's Morph Detail preference; the terminal sample and every
      // non-morph request use the full count.
      numPoints:
        morph && !morph.final
          ? morphBudget.budget(
              state.numPoints,
              // An offline export runs every intermediate at the scene's own
              // count: the adaptive budget is sized from MEASURED
              // device speed — exactly the nondeterminism the frame-exact
              // path exists to remove — and the driver awaits each
              // generation anyway, so there is no frame rate to protect.
              app.offline() ? "full" : state.morphDetail,
            )
          : state.numPoints,
      seed: morph?.seed ?? rollSeed(),
      replaced,
      fit,
      ...(meshAssets.length > 0 ? { meshAssets } : {}),
    };
  }

  return {
    regenerate,
    regenerateReplaced,
    morphTween,
    snapMorph,
    currentMorphSystem,
    get fitting() {
      return morphFinalFit;
    },
    advance(now: number) {
      const sample = morphTween.sample(now);
      if (sample) requestMorphSample(sample);
    },
    restore(this: void, replaced: boolean, fit: boolean) {
      beginDocument();
      regenerate(replaced, fit);
    },
    schedule(fit = false) {
      subjectFitPending ||= fit;
      regenScheduler.schedule();
    },
    bootParams(seed: number) {
      return { ...cloudParams(false, false), seed };
    },
    request: (params: CloudParams) => cloudGenerator.request(params),
    generateSync: (params: CloudParams) => cloudGenerator.generateSync(params),
    peekNextId: () => cloudGenerator.peekNextId(),
    settle: () => cloudGenerator.settle(),
  };
}

/** Roll a fresh 32-bit generation seed — a live Math.random can't cross
 * postMessage, so every request carries an explicit one (see cloudParams). */
export function rollSeed(): number {
  return Math.floor(Math.random() * 0xffffffff);
}
