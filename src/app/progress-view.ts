/**
 * The render progress rows for Flame, Solid and Surface, and the hidden live
 * region that announces their quartiles.
 */
import { formatIterationCount } from "./control-spec-core";
import {
  beginSampledSolidStatus,
  progressSampledSolidStatus,
  resolveSampledSolidResolution,
  sampledSolidConvergencePercent,
  sampledSolidIsReduced,
  sampledSolidStatusText,
  type SampledSolidStatus,
} from "./solid-render-status";

export interface SurfaceProgress {
  label: string;
  pct: number;
  detail?: string;
  skippable?: boolean;
}

export interface ProgressHandlers {
  /** The progress row's "Skip preview" button was clicked: abandon the
   * in-flight preview and start the full-detail render of this view now.
   * One-shot — the next move previews as usual. */
  onSurfaceSkipPreview: () => void;
}

/**
 * The four coarse boundaries `setFlameProgress`/
 * `setSolidProgress`/`setSurfaceProgress` announce through
 * the hidden `renderProgressAnnouncer` live region — four utterances per
 * render, not the hundreds a live region wired straight to the visible
 * per-repaint readout would produce.
 */
const PROGRESS_ANNOUNCE_QUARTILES = [25, 50, 75, 100] as const;

/**
 * The highest {@link PROGRESS_ANNOUNCE_QUARTILES} boundary at or below `pct`,
 * or 0 if `pct` hasn't reached 25 yet.
 */
function highestProgressQuartile(pct: number): number {
  let reached = 0;
  for (const q of PROGRESS_ANNOUNCE_QUARTILES) {
    if (pct >= q) reached = q;
  }
  return reached;
}

/**
 * Shared quartile-announce decision for `setFlameProgress`/
 * `setSolidProgress`/`setSurfaceProgress`/
 * `setFlameEstimateProgress`: `armed` is the highest quartile
 * already announced this phase (0 = none), kept on the caller's own field.
 * Returns `armed` unchanged and a null `text` for the common case — a
 * repaint that hasn't crossed a new boundary — or the boundary just crossed
 * plus its speech text, `"<spokenPrefix>, N percent"`. A pct that skips a
 * boundary (20% -> 60%) reports only the HIGHEST one newly crossed (50, not
 * 25 then 50), since `highestProgressQuartile` always returns the top of
 * the ladder at or below `pct`. `spokenPrefix` is the whole spoken clause
 * before the number (e.g. "Flame render", "Density estimate"), so a phase
 * with its own ladder can't accidentally inherit another's wording.
 */
function crossedProgressQuartile(
  spokenPrefix: string,
  pct: number,
  armed: number,
): { armed: number; text: string | null } {
  const reached = highestProgressQuartile(pct);
  if (reached <= armed) return { armed, text: null };
  return { armed: reached, text: `${spokenPrefix}, ${reached} percent` };
}

/**
 * Pulls the engine token ("WebGPU", "WebGPU (software)", "WebGL") out of a
 * surface progress label for `setSurfaceProgress`'s one-shot
 * live-region announcement. surface-progress.ts always writes
 * "<Preview|Full detail> · <engine>" — the part after the separator is the engine. Returns null for a
 * label with no " · " (defensive; every real caller includes one).
 */
function surfaceProgressEngine(label: string): string | null {
  const sep = label.indexOf(" · ");
  return sep === -1 ? null : label.slice(sep + 3);
}

export class ProgressView {
  /**
   * Render-progress announcer: ONE shared visually-hidden live region for
   * all three progress-bearing render modes below — flame, solid and surface
   * are mutually exclusive (only one render mode is ever active), so there
   * is no cross-mode collision to arbitrate. The visible
   * flameProgress/solidProgress/surfaceProgress readouts stay bare, non-live
   * text on purpose (see each setter's own doc); this element instead gets
   * text authored FOR SPEECH ("Flame render, 50 percent"), written at coarse
   * quartile boundaries only — see setFlameProgress/setSolidProgress/
   * setSurfaceProgress and {@link crossedProgressQuartile}.
   */
  private readonly renderProgressAnnouncer: HTMLElement;
  /**
   * The highest quartile already announced THIS render (0 = none yet), one
   * per progress-bearing mode — armed back to 0 whenever that mode's setter
   * sees its own reset signal (flame/solid: `iterationsDone` 0; surface:
   * `null`), exactly mirroring how the visible readout itself resets, so a
   * restart re-arms the announcer instead of finding every boundary already
   * "reached" by the render it replaced.
   */
  private flameAnnouncedQuartile = 0;
  private solidAnnouncedQuartile = 0;
  private surfaceAnnouncedQuartile = 0;
  /**
   * The highest quartile already announced for the CURRENT flame
   * density-estimate pass (0 = none). A SEPARATE ladder from
   * {@link flameAnnouncedQuartile} on purpose: the estimate runs after the
   * iterations have already announced "Flame render, 100 percent", so
   * feeding its 0..100 into that same ladder would either stay silent
   * forever (already armed at 100) or speak a nonsensical step backwards.
   * Re-armed by {@link setFlameEstimating} — one pulse per pass — so each
   * long estimate speaks its own "Density estimate, N percent" quartiles.
   */
  private flameEstimateAnnouncedQuartile = 0;
  /**
   * Surface-only one-shots, on a DIFFERENT cadence from the quartile fields
   * above: a cheap system's preview/settle job can complete within a single
   * frame, so re-arming per JOB (as the quartile above does, via
   * setSurfaceProgress's `null` reset) would re-announce the engine dozens of
   * times over one drag. `surfaceAnnouncedEngine` instead remembers the
   * last-announced value and announces again only on an actual change (e.g. a
   * mid-session compute -> WebGL fallback) — never reset by `null`.
   * `surfaceAntialiasingAnnounced` is a rising-edge flag on the OPPOSITE
   * cadence: it clears on every `null` and on every progress update whose
   * detail stops mentioning it (supersampling's cadence is silent through pass
   * 1 of 8), so each new settle's antialiasing phase earns its own one-shot.
   */
  private surfaceAnnouncedEngine: string | null = null;
  private surfaceAntialiasingAnnounced = false;
  /**
   * The progress state {@link setSurfaceProgress} last actually rendered —
   * surface mode's caller re-sends a settled frame's snapshot every RAF tick,
   * so the setter compares before writing. Keyed on the FULL rendered state
   * (text, bar, row visibility, skip visibility), never pct alone: a cheap
   * system's null -> 100% -> null cycle must keep landing.
   */
  private surfaceProgressApplied: {
    text: string;
    progressValue: string;
    rowHidden: boolean;
    skipHidden: boolean;
  } | null = null;
  private readonly flameProgress: HTMLElement;
  private readonly solidResolutionNote: HTMLElement;
  private readonly solidProgress: HTMLElement;
  /** One model backs the visible row, memory note, and speech cadence. Main
   * supplies complete snapshots; the two legacy narrow setters below merely
   * adapt older call sites/tests into this same model. */
  private sampledSolidStatus = beginSampledSolidStatus(192, 0);
  private readonly surfaceProgress: HTMLElement;
  private readonly surfaceSkipPreviewBtn: HTMLButtonElement;

  /** Device-level software-rasterizer warning (see
   * {@link setSoftwareRendererNote}) — sits OUTSIDE every mode-scoped block
   * below, so it stays visible across a render-mode switch instead of
   * disappearing with whichever status section owned it. */
  private readonly softwareRendererNote: HTMLElement;
  private readonly flameSupersampleNote: HTMLElement;
  private readonly flameBackendNote: HTMLElement;

  constructor(byId: <T extends HTMLElement>(id: string) => T) {
    this.softwareRendererNote = byId("softwareRendererNote");
    this.flameSupersampleNote = byId("flameSupersampleNote");
    this.flameBackendNote = byId("flameBackendNote");
    this.renderProgressAnnouncer = byId("renderProgressAnnouncer");
    this.surfaceProgress = byId("surfaceProgress");
    this.surfaceSkipPreviewBtn = byId("surfaceSkipPreviewBtn");
    this.flameProgress = byId("flameProgress");
    this.solidResolutionNote = byId("solidResolutionNote");
    this.solidProgress = byId("solidProgress");
  }

  bind(handlers: ProgressHandlers): void {
    this.surfaceSkipPreviewBtn.addEventListener("click", () => {
      handlers.onSurfaceSkipPreview();
    });
  }

  /** Reflect flame-render progress as an iteration count and percentage.
   * Also clears the busy state {@link setFlameEstimating} set — every
   * `progress`/`sharedFrame` event from the worker is what ends an
   * "estimating" spell, whichever one arrives next. */
  setFlameProgress(iterationsDone: number, iterationsBudget: number): void {
    // floor, not round: a 99.7%-done progressive frame must not claim
    // "(100%)" — reading 100% while the image is still not final is exactly
    // the ambiguity the busy indicator exists to remove.
    const pct =
      iterationsBudget > 0
        ? Math.min(100, Math.floor((iterationsDone / iterationsBudget) * 100))
        : 100;
    const done = formatIterationCount(iterationsDone);
    const budget = formatIterationCount(iterationsBudget);
    this.flameProgress.classList.remove("flame-progress-estimating");
    this.flameProgress.textContent = `${done} / ${budget} iterations (${pct}%)`;
    this.flameProgress.style.setProperty("--progress", `${pct}%`);
    this.announceFlameProgress(pct);
  }

  /**
   * The live-region half of {@link setFlameProgress}: announces only a
   * newly crossed {@link PROGRESS_ANNOUNCE_QUARTILES} boundary. `pct <= 0`
   * is this readout's own reset signal — a fresh session's
   * `setFlameProgress(0, budget)` (see main.ts's flame `resetProgress`) and
   * the worker's mid-session "restarted" event both call it that way — so
   * it re-arms the quartile rather than being treated as a crossing, and
   * clears the announcer text too: a render that restarts right after
   * reaching (say) 25% and lands on 25% again must still mutate the live
   * region, and an unchanged string is not guaranteed to re-announce.
   */
  private announceFlameProgress(pct: number): void {
    if (pct <= 0) {
      this.flameAnnouncedQuartile = 0;
      this.renderProgressAnnouncer.textContent = "";
      return;
    }
    const { armed, text } = crossedProgressQuartile(
      "Flame render",
      pct,
      this.flameAnnouncedQuartile,
    );
    this.flameAnnouncedQuartile = armed;
    if (text !== null) this.renderProgressAnnouncer.textContent = text;
  }

  /**
   * Busy pulse for the worker's adaptive density-estimation pass: shown right
   * when the worker posts `estimating` (it has just begun planning the pass).
   * The worker's banded pass follows with `estimateProgress` events carrying
   * done/total — {@link setFlameEstimateProgress} replaces this with a
   * determinate percentage — and a pass quick enough to finish in its first
   * band sends no determinate event at all, so on a common quick pass this
   * pulse simply lasts until the frame event replaces it. Cleared by the next
   * {@link setFlameProgress} call, which the following
   * `progress`/`sharedFrame` event always triggers.
   */
  setFlameEstimating(): void {
    // One pulse per pass: re-arm the estimate's own quartile ladder so a
    // re-estimate (after the iterations already spoke their 100%) still gets
    // its "Density estimate, N percent" announcements.
    this.flameEstimateAnnouncedQuartile = 0;
    this.flameProgress.textContent = "applying density estimate…";
    this.flameProgress.classList.add("flame-progress-estimating");
  }

  /**
   * Determinate half of {@link setFlameEstimating}: the worker's banded
   * density-estimate pass reporting work done against its fixed total (see
   * the worker's `estimateProgress` event). Renders the same `--progress`
   * fill the iteration bar uses, with the phase named in the text, and ends
   * the busy pulse. Deliberately a separate setter from
   * {@link setFlameProgress} so the estimate phase can never touch the
   * iteration counters or their text.
   *
   * The live-region announcer COVERS this phase, on its own ladder and
   * wording ("Density estimate, 50 percent"): the estimate is often the
   * longest single wait in a Flame render, and silence there is exactly the
   * accessibility gap the announcer exists to close. The ladder is re-armed
   * once per pass by {@link setFlameEstimating}; a pass that finishes in its
   * first band never reaches this setter at all, so the common quick pass
   * keeps the iteration announcement standing.
   */
  setFlameEstimateProgress(done: number, total: number): void {
    // floor, not round, mirroring setFlameProgress: 99.7% must not read 100.
    const pct =
      total > 0 ? Math.min(100, Math.floor((done / total) * 100)) : 100;
    this.flameProgress.textContent = `applying density estimate… ${pct}%`;
    this.flameProgress.style.setProperty("--progress", `${pct}%`);
    this.flameProgress.classList.remove("flame-progress-estimating");
    const { armed, text } = crossedProgressQuartile(
      "Density estimate",
      pct,
      this.flameEstimateAnnouncedQuartile,
    );
    this.flameEstimateAnnouncedQuartile = armed;
    if (text !== null) this.renderProgressAnnouncer.textContent = text;
  }

  /** Reflect every disclosed fact about the active sampled Solid session from
   * one model. This is the main-thread entry point used by live progress,
   * memory fallback, restart, cancellation and failure paths. */
  setSampledSolidStatus(status: SampledSolidStatus): void {
    this.sampledSolidStatus = status;
    const pct = sampledSolidConvergencePercent(status);
    const done = (status.iterationsDone / 1_000_000).toFixed(1);
    const budget = (status.iterationsBudget / 1_000_000).toFixed(1);
    this.solidProgress.textContent = `${sampledSolidStatusText(status)} · ${done}M / ${budget}M iterations`;
    this.solidProgress.style.setProperty("--progress", `${pct}%`);
    const resolutionNote = sampledSolidIsReduced(status)
      ? `Memory fallback active: requested ${status.requestedResolution}³, rendering ${String(status.effectiveResolution)}³ voxels.`
      : "";
    if (this.solidResolutionNote.textContent !== resolutionNote) {
      this.solidResolutionNote.textContent = resolutionNote;
    }
    this.announceSolidProgress(pct);
  }

  /** Compatibility adapter for callers that only own convergence counters. */
  setSolidProgress(iterationsDone: number, iterationsBudget: number): void {
    this.setSampledSolidStatus(
      progressSampledSolidStatus(
        this.sampledSolidStatus,
        iterationsDone,
        iterationsBudget,
      ),
    );
  }

  /** The live-region half of {@link setSolidProgress} — see
   * {@link announceFlameProgress}, its mirror. */
  private announceSolidProgress(pct: number): void {
    if (pct <= 0) {
      this.solidAnnouncedQuartile = 0;
      this.renderProgressAnnouncer.textContent = "";
      return;
    }
    const { armed, text } = crossedProgressQuartile(
      "Solid render",
      pct,
      this.solidAnnouncedQuartile,
    );
    this.solidAnnouncedQuartile = armed;
    if (text !== null) this.renderProgressAnnouncer.textContent = text;
  }

  /**
   * Reflect whether the resolution slider's requested value had to be reduced
   * to fit the worker's memory budget — the solid render's counterpart to
   * `Ui.setFlameSupersampleNote`, with the same `null`-clears contract and
   * the same text-driven visibility.
   */
  setSolidResolutionNote(effective: number | null, requested?: number): void {
    // `null` used to mean "clear". In the worker protocol it means the
    // requested resolution is effective, so preserve that meaning when a
    // requested value accompanies it; the no-argument clear used on session
    // teardown starts a fresh pending model.
    if (effective === null && requested === undefined) {
      this.sampledSolidStatus = beginSampledSolidStatus(
        this.sampledSolidStatus.requestedResolution,
        this.sampledSolidStatus.iterationsBudget,
      );
      this.solidResolutionNote.textContent = "";
      return;
    }
    this.setSampledSolidStatus(
      resolveSampledSolidResolution(
        this.sampledSolidStatus,
        effective,
        requested,
      ),
    );
  }

  /**
   * Reflect the surface trace's coverage: heavy fold poses grind their
   * preview/settle strip jobs for seconds to MINUTES, and the mode's verdict
   * is to never give up on a frame — this row is what lets the user decide
   * whether the pose is worth the wait. Same text-plus-underline idiom as
   * {@link setFlameProgress}; `null` hides the row (instant renders and
   * settled frames, the common case, never show it). Unlike the flame/solid
   * rows it hides rather than parking at 0%, because most surface renders
   * finish within a frame or two and a permanent "0%" would read as a stuck
   * render. POSE-derived and polled from the render loop — never shares
   * `Ui.setSurfaceEligibility`'s document-derived button tooltip. `detail`
   * is a fallback-reason token ("compute failed" / "compute unavailable")
   * appended TRAILING after the percentage, so the engine token and
   * percentage stay the prominent read — the render-backend disclosure's
   * legibility lesson: the eye catches leading tokens.
   *
   * `skippable` shows the one-shot "Skip preview" button under the row —
   * surface-progress.ts sets it exactly while a preview is grinding (the phase
   * with a full render to skip TO): a WebGL preview strip job, or the compute
   * path's unbudgeted completion pass. The button hides with the row, and
   * settles never show it (there is nothing after a settle to skip to).
   */
  setSurfaceProgress(
    progress: {
      label: string;
      pct: number;
      detail?: string;
      skippable?: boolean;
    } | null,
  ): void {
    const text =
      progress === null
        ? ""
        : `${progress.label} ${String(progress.pct)}%${progress.detail ? ` — ${progress.detail}` : ""}`;
    const progressValue = progress === null ? "0%" : `${String(progress.pct)}%`;
    const rowHidden = progress === null;
    const skipHidden = progress?.skippable !== true;
    const applied = this.surfaceProgressApplied;
    if (
      applied !== null &&
      applied.text === text &&
      applied.progressValue === progressValue &&
      applied.rowHidden === rowHidden &&
      applied.skipHidden === skipHidden
    ) {
      return;
    }
    this.surfaceProgressApplied = {
      text,
      progressValue,
      rowHidden,
      skipHidden,
    };
    this.surfaceSkipPreviewBtn.classList.toggle("hidden", skipHidden);
    if (progress === null) {
      // Clear text too, not just hide: a stale "99%" left in textContent
      // reads as a live percent to settle-scraping harnesses.
      this.surfaceProgress.textContent = "";
      this.surfaceProgress.classList.add("hidden");
      this.surfaceProgress.style.setProperty("--progress", progressValue);
      this.announceSurfaceProgress(null);
      return;
    }
    this.surfaceProgress.textContent = text;
    this.surfaceProgress.style.setProperty("--progress", progressValue);
    this.surfaceProgress.classList.remove("hidden");
    this.announceSurfaceProgress(progress);
  }

  /**
   * The live-region half of {@link setSurfaceProgress}. `null` is
   * this row's own reset signal (mirrors flame/solid's `pct <= 0` — see
   * {@link announceFlameProgress}): re-arms the quartile and the
   * antialiasing one-shot for whichever preview/settle job comes next, and
   * clears the announcer so a re-armed render landing on the same quartile
   * still mutates the live region. The engine one-shot deliberately does
   * NOT reset here — see {@link surfaceAnnouncedEngine}'s field doc: a
   * cheap system can cycle null -> 100% -> null once a frame during a drag,
   * and re-announcing "using WebGPU" on every one of those jobs would be
   * exactly the chatter this feature exists to avoid.
   *
   * A single call can have up to three genuinely new facts to speak (engine
   * first seen or changed, antialiasing just started, a quartile just
   * crossed) — collected and spoken as ONE utterance rather than raced as
   * three separate writes to the shared announcer.
   */
  private announceSurfaceProgress(
    progress: { label: string; pct: number; detail?: string } | null,
  ): void {
    if (progress === null) {
      // Re-arm for the next job — but unlike flame/solid's reset, do NOT
      // clear the announcer text (wave-5 review finding): surface nulls
      // arrive a frame after a settle completes, so a clear here wiped the
      // just-written "100 percent" before a screen reader could dequeue
      // the polite utterance — the one boundary that says the picture is
      // done. The text persists until the next genuinely new utterance
      // overwrites it; the narrow cost is that a later settle crossing the
      // SAME quartile as the last text written is not re-spoken, which is
      // the lesser loss by far.
      this.surfaceAnnouncedQuartile = 0;
      this.surfaceAntialiasingAnnounced = false;
      return;
    }
    const toAnnounce: string[] = [];
    const engine = surfaceProgressEngine(progress.label);
    if (engine !== null && engine !== this.surfaceAnnouncedEngine) {
      this.surfaceAnnouncedEngine = engine;
      toAnnounce.push(`Surface render, using ${engine}`);
    }
    const antialiasing =
      progress.detail?.includes("antialiasing pass") ?? false;
    if (antialiasing && !this.surfaceAntialiasingAnnounced) {
      toAnnounce.push("Surface render, antialiasing passes underway");
    }
    this.surfaceAntialiasingAnnounced = antialiasing;
    // Quartiles speak for FULL-DETAIL jobs only (wave-5 review finding):
    // preview jobs recycle continuously under auto-orbit/auto-tumble — a
    // motion that never parks would otherwise cross 25/50/75/100 per
    // preview, forever, which is the exact chatter this feature exists to
    // prevent. The settle is the render whose progress means something to
    // wait for, and it only runs on a parked view.
    if (progress.label.startsWith("Full detail")) {
      const { armed, text } = crossedProgressQuartile(
        "Surface render",
        progress.pct,
        this.surfaceAnnouncedQuartile,
      );
      this.surfaceAnnouncedQuartile = armed;
      if (text !== null) toAnnounce.push(text);
    }
    if (toAnnounce.length > 0) {
      this.renderProgressAnnouncer.textContent = toAnnounce.join(". ");
    }
  }

  /**
   * Reflect whether the supersample slider's requested value had to be
   * reduced to stay under the accumulation memory budget (see the flame
   * worker's `clampSupersampleToBudget` use in `flame-backend-selection.ts`) — a
   * runtime, device-dependent fact that
   * isn't part of AppState, so (like {@link setFlameProgress}) this is a
   * targeted setter main.ts calls directly rather than something
   * `updateLabels` derives from state. Pass `null` when running at the
   * requested value unclamped, to clear the note.
   *
   * TEXT ALONE drives visibility here and in the four sibling status notes:
   * the element stays rendered — never `.hidden` — because a live region
   * entering the accessibility tree already populated announces unreliably,
   * and this note is re-cleared at every render start, so populate-then-unhide
   * was its only path. style.css's `:empty` rule collapses the cleared state.
   */
  setFlameSupersampleNote(effective: number | null, requested?: number): void {
    if (effective === null) {
      this.flameSupersampleNote.textContent = "";
      return;
    }
    this.flameSupersampleNote.textContent =
      requested !== undefined
        ? `Reduced to ${effective}× (from ${requested}×) to fit available memory.`
        : `Reduced to ${effective}× to fit available memory.`;
  }

  /**
   * Which accumulation engine is driving the current flame render — reflects
   * the worker's one-time-per-backend `"backend"` event (see
   * `flame-accum-backend.ts`'s `FlameAccumBackend`), so a GPU render (or a
   * mid-session fallback to CPU) is visible rather than silent. `adapter` is
   * whatever label the GPU backend factory discovered (e.g. a `GPUAdapterInfo`
   * description); omitted for the CPU backend, or a GPU one with no better
   * label to offer. `detail` is a short why-am-I-on-CPU annotation ("GPU
   * failed", "WebGPU unavailable") shown when the CPU backend is a FALLBACK
   * rather than the natural choice — the one-word answer that makes a field
   * report of "it says CPU" diagnosable. `software` is the worker backend
   * event's own GPUAdapterInfo fallback/SwiftShader tell, escalating this
   * note's tier: true swaps the note's class from informational
   * `.flame-note-info` to warning `.flame-note` — software rasterization must
   * not pass as a normal backend note. The swap runs on every non-null call
   * (not just the software→hardware transition), so a later hardware backend
   * note un-escalates cleanly. `null` clears the note, mirroring
   * {@link setFlameSupersampleNote}'s contract (cleared at the start of every
   * render, before the fresh worker reports its own) — the tier classes are
   * left alone on that path, since an empty note shows neither way. Text alone
   * drives visibility (see {@link setFlameSupersampleNote}): the element stays
   * rendered so the live region actually announces the restart-time CPU
   * fallback.
   */
  setFlameBackendNote(
    backend: "gpu" | "cpu" | null,
    adapter?: string,
    detail?: string,
    software = false,
  ): void {
    if (backend === null) {
      this.flameBackendNote.textContent = "";
      return;
    }
    this.flameBackendNote.textContent =
      backend === "gpu"
        ? `GPU accumulation${adapter ? ` (${adapter})` : ""}`
        : `CPU accumulation${detail ? ` — ${detail}` : ""}`;
    this.flameBackendNote.classList.toggle("flame-note", software);
    this.flameBackendNote.classList.toggle("flame-note-info", !software);
  }

  /**
   * Device-level software-rasterizer warning: unlike the per-mode notes
   * elsewhere in this file, this one sits OUTSIDE every render mode (see
   * `softwareRendererNote`'s placement in index.html, ahead of `flameStatus`)
   * because a silently software-rendered session — the trigger incident was a
   * browser-blocklisted GPU — is exactly as misleading in Points as it is in
   * Flame or Surface. Warning-tier `.flame-note` (red, `var(--bad)`) per the
   * style.css contract: software rasterization standing in for the real GPU is
   * a "not quite what you asked for" condition, not a routine informational
   * note. A runtime, device-dependent fact that isn't part of `AppState`, so —
   * like {@link setFlameBackendNote} — this is a targeted setter main.ts calls
   * directly rather than something `updateLabels` derives. `null` clears the
   * note; text alone drives visibility (see {@link setFlameSupersampleNote}).
   */
  setSoftwareRendererNote(text: string | null): void {
    this.softwareRendererNote.textContent = text ?? "";
  }
}
