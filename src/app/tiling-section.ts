/**
 * The space tiling rows and their disclosure, with the point count whose
 * wording a tiled cloud changes.
 */
import { shapeMeshIds } from "../fractal/shapes";
import {
  isLatticeTilingSpec,
  isResolvedLatticeTiling,
} from "../fractal/tiling";
import type { AppState } from "./state-model";
import { tilingClipSelectValue } from "./control-spec-composition";
import {
  resolvePanelApplicability,
  type PanelContext,
} from "./panel-applicability";
import {
  pointCountLabel,
  type FlameTilingOutcome,
  type PointTilingOutcome,
} from "./point-tiling-outcome";
import { type SolidTilingSessionResolution } from "../fractal/solid-tiling-session";

export interface TilingHost {
  setDisabled(id: string, disabled: boolean): void;
  select(id: string): HTMLSelectElement;
}

export class TilingSection {
  private readonly pointCount: HTMLElement;
  /** Result-associated Points tiling disclosure. The authored document may
   * move ahead while its worker request is queued; `pointTilingMatchesAuthored`
   * keeps that stale landed result distinct until the matching request lands. */
  private landedPointCount = 0;
  private landedPointTilingOutcome: PointTilingOutcome | undefined;
  private pointTilingMatchesAuthored = true;
  /** Worker-associated Flame tiling disclosure. A pending restart keeps its
   * last outcome so the panel can distinguish first preparation from applying
   * a later edit to an already-resolved session. */
  private flameTilingOutcome: FlameTilingOutcome | undefined;
  private flameTilingPending = false;
  /** Synchronous Solid tiling disclosure: main.ts re-derives the 3D live-
   * material or 4D worker-baked application arm on entry and relevant edits.
   * Null until the first Solid session resolves. */
  private solidTilingStatus: SolidTilingSessionResolution | null = null;
  /** Space tiling is shared authored Scene / Look state. Its editor remains
   * visible in every renderer; these rows disclose the active renderer's
   * next-entry/restart behavior and all composition refusals. The arm
   * chooser (finite groups vs mirrored lattice) drives which parameter rows
   * are visible. */
  private readonly tilingControls: HTMLElement;
  private readonly tilingTimingHint: HTMLElement;
  private readonly tilingNote: HTMLElement;
  private readonly tilingAuthoredClipOption: HTMLOptionElement;
  private readonly tilingGroupRow: HTMLElement;
  private readonly tilingCellScaleRow: HTMLElement;

  constructor(
    byId: <T extends HTMLElement>(id: string) => T,
    private readonly host: TilingHost,
  ) {
    this.pointCount = byId("pointCount");
    this.tilingControls = byId("tilingControls");
    this.tilingTimingHint = byId("tilingTimingHint");
    this.tilingNote = byId("tilingNote");
    this.tilingGroupRow = byId("tilingGroupRow");
    this.tilingCellScaleRow = byId("tilingCellScaleRow");
    const tilingAuthoredClipOption = Array.from(
      host.select("tilingClip").options,
    ).find((option) => option.value === "authored");
    if (!tilingAuthoredClipOption) {
      throw new Error("Missing #tilingClip option authored");
    }
    this.tilingAuthoredClipOption = tilingAuthoredClipOption;
  }

  /** Whether the landed Points result is an active lattice cloud. */
  get landedLatticeCloud(): boolean {
    return (
      this.landedPointTilingOutcome?.availability === "active" &&
      this.landedPointTilingOutcome.kind === "lattice"
    );
  }

  /** Keep space tiling's authored status visible across renderer changes.
   * The arm chooser (finite groups vs mirrored lattice) drives which
   * parameter rows are visible; the optional catalog ShapeSpec is only a
   * narrowing clip, so it stays independent of the arm. Options from the
   * other dimension remain named but disabled, while a mismatched imported
   * document retains its selected value and an adjacent recovery reason. */
  sync(state: AppState, nonFlat: boolean, context: PanelContext): void {
    const applies = resolvePanelApplicability("spaceTiling", context);
    this.host.setDisabled("tilingEnabledCheckbox", applies.kind === "disabled");
    if (applies.kind === "disabled") {
      this.tilingTimingHint.classList.add("hidden");
      this.tilingControls.classList.add("hidden");
      this.tilingNote.textContent = applies.reason;
      return;
    }
    this.tilingTimingHint.classList.remove("hidden");
    const tiling = state.tiling;
    const lattice = tiling !== undefined && isLatticeTilingSpec(tiling);
    // A symmetry edit can author a 3D↔4D transition while Solid deliberately
    // keeps its entry worker/frame until Points regenerates and the renderer
    // is re-entered. An active resolution therefore owns the timing label;
    // current document dimensionality is only the pre-entry/refusal fallback.
    const solidWorkerBaked =
      this.solidTilingStatus !== null
        ? this.solidTilingStatus.application === "worker-baked"
        : nonFlat;
    const solidDimensionHeld =
      this.solidTilingStatus !== null && solidWorkerBaked !== nonFlat;
    this.tilingControls.classList.toggle("hidden", !tiling);
    this.tilingGroupRow.classList.toggle("hidden", !tiling || lattice);
    this.tilingCellScaleRow.classList.toggle("hidden", !tiling || !lattice);
    this.tilingTimingHint.textContent =
      state.renderMode === "points"
        ? state.autoUpdate
          ? "Auto-update is on — changes regenerate Points automatically."
          : "Auto-update is off — use Regenerate to apply changes to Points."
        : state.renderMode === "flame"
          ? "Tiling edits restart Flame from the same seed and frozen view."
          : state.renderMode === "surface"
            ? lattice
              ? "Changing cell scale is live; changing kind or clip restarts Surface."
              : "Changes restart Surface without resetting the view."
            : solidDimensionHeld
              ? "This Solid frame keeps its entry dimension; authored tiling applies after Points regeneration and renderer re-entry."
              : solidWorkerBaked
                ? "Tiling edits restart the 4D Solid worker; rotor and W-slice edits restart it on release."
                : "Tiling edits are live in 3D Solid; reflected copies re-fold per frame.";

    const kind = this.host.select("tilingKind");
    const group = this.host.select("tilingGroup");
    const clip = this.host.select("tilingClip");
    // Balloon makes the infinite lattice dormant, so dependent details
    // disable while the kind selector offers finite reflections as recovery.
    // Dimension and clip-shape refusals do NOT disable: those
    // selectors are their adjacent recovery paths.
    const dormant = lattice && state.balloonEcho;
    kind.disabled = false;
    group.disabled = dormant;
    clip.disabled = dormant;
    this.host.setDisabled("tilingCellScaleSlider", dormant);
    for (const option of Array.from(group.options)) {
      option.disabled = nonFlat
        ? option.value.endsWith("3")
        : option.value.endsWith("4");
    }
    const clipValue = tilingClipSelectValue(state);
    this.tilingAuthoredClipOption.hidden = clipValue !== "authored";

    if (!tiling) {
      const staleTiledPoints =
        state.renderMode === "points" &&
        !this.pointTilingMatchesAuthored &&
        this.landedPointTilingOutcome?.availability === "active";
      this.tilingNote.textContent = staleTiledPoints
        ? state.autoUpdate
          ? "Off is authored — Points still shows the earlier tiled cloud while its untiled replacement runs."
          : "Off is authored, but Points still shows the earlier tiled cloud — Auto-update is off; use Regenerate to apply Off."
        : "Off — Points, Flame, Solid, and Surface render the original attractor once.";
      return;
    }

    if (lattice) {
      let note: string;
      if (state.balloonEcho) {
        note =
          "Unavailable with Balloon — the infinite lattice has no finite enclosing ball. Turn Balloon off or choose finite reflections." +
          this.pointsTilingPendingSuffix(state, "Balloon");
      } else if (tiling.clip && shapeMeshIds(tiling.clip).length > 0) {
        note =
          "Unavailable — tiling clips must be analytic. Choose None or an analytic clip." +
          this.pointsTilingPendingSuffix(state);
      } else if (state.renderMode === "points") {
        note = this.pointsTilingNote(state);
      } else if (state.renderMode === "flame") {
        note = this.flameTilingNote();
      } else if (state.renderMode === "solid") {
        note = this.solidTilingNote(nonFlat);
      } else {
        note =
          "Active in Surface — the attractor repeats in x and z (and w in 4D) at the cell scale above.";
      }
      if (nonFlat && state.renderMode !== "solid") {
        note +=
          state.renderMode === "flame"
            ? " In 4D Flame, raw lattice images are reduced by the frozen rotor and soft slice."
            : " 4D lattice tiling uses the zero-thickness W slice; slab thickness is unavailable while tiled.";
      }
      this.tilingNote.textContent = note;
      return;
    }

    const wants4 = tiling.group.endsWith("4");
    let note: string;
    // Keep refusal precedence identical to the disabled-state decision above:
    // a disabled recovery selector must always be accompanied by the reason
    // that tells the author how to re-enable it.
    if (wants4 !== nonFlat) {
      note =
        `${tiling.group.toUpperCase()} is a ${wants4 ? "4D" : "3D"} group, but this document is ${nonFlat ? "4D" : "3D"}. Choose a group under ${nonFlat ? "4D" : "3D"}.` +
        this.pointsTilingPendingSuffix(state);
    } else if (tiling.clip && shapeMeshIds(tiling.clip).length > 0) {
      note =
        "Unavailable — finite tiling clips must be analytic. Choose None or an analytic clip." +
        this.pointsTilingPendingSuffix(state);
    } else if (state.renderMode === "points") {
      note = this.pointsTilingNote(state);
    } else if (state.renderMode === "flame") {
      note = this.flameTilingNote();
    } else if (state.renderMode === "solid") {
      note = this.solidTilingNote(nonFlat);
    } else {
      note =
        "Active in Surface; edits restart the render and preserve its view.";
    }
    if (nonFlat && state.renderMode !== "solid") {
      note +=
        state.renderMode === "flame"
          ? " In 4D Flame, raw reflected images are reduced by the frozen rotor and soft slice."
          : " 4D finite tiling composes with slab thickness for segment-exact fold sets; other systems keep the zero-thickness slice.";
    }
    this.tilingNote.textContent = note;
  }

  /** Request-associated Points half of the shared tiling disclosure. Static
   * document refusals are handled before this method, so a landed worker
   * outcome can never mask the adjacent Balloon/dimension/mesh
   * recovery reason. */
  private pointsTilingNote(state: AppState): string {
    if (!this.pointTilingMatchesAuthored) {
      return state.autoUpdate
        ? "Awaiting regeneration — Points is still showing an earlier point-cloud result while the latest request runs."
        : "Stale Points result — Auto-update is off; use Regenerate to apply the authored tiling.";
    }
    const outcome = this.landedPointTilingOutcome;
    if (!outcome) {
      return state.autoUpdate
        ? "Awaiting regeneration — the authored tiling has not produced a Points result yet."
        : "Awaiting regeneration — Auto-update is off; use Regenerate to apply the authored tiling.";
    }
    if (outcome.availability === "refused") {
      return `Unavailable in Points — ${outcome.note}`;
    }
    const label = pointCountLabel(this.landedPointCount, outcome);
    if (outcome.fill === "underfilled") {
      return `Active in Points — ${label}; the bounded source-attempt budget was exhausted.`;
    }
    if (outcome.fill === "empty") {
      return `Active in Points — ${label}; no canonical source produced a tiled image.`;
    }
    return `Active in Points — ${label}.`;
  }

  /** Worker-associated Flame half of the shared tiling disclosure. Keeping
   * the last result while a new session is pending lets an authored edit read
   * as "Applying"; the first result, with nothing yet associated, reads as
   * "Preparing" instead. Static document conflicts are handled before this
   * method so their adjacent recovery remains authoritative. */
  private flameTilingNote(): string {
    const outcome = this.flameTilingOutcome;
    if (this.flameTilingPending) {
      return outcome === undefined
        ? "Preparing in Flame — resolving the authored tiling before accumulation; Flame will restart from the same seed and frozen view."
        : "Applying in Flame — restarting with the authored tiling from the same seed and frozen view.";
    }
    if (outcome === undefined) {
      return "Preparing in Flame — waiting for the authored tiling result before accumulation.";
    }
    if (outcome.availability === "off") {
      return "Applying in Flame — waiting for the authored tiling to replace the worker's untiled result from the same seed and frozen view.";
    }
    if (outcome.availability === "refused") {
      return `Unavailable in Flame — ${outcome.note}`;
    }
    return outcome.kind === "lattice"
      ? "Active in Flame — bounded mirrored lattice images accumulate with coverage-weighted density."
      : "Active in Flame — bounded reflected images accumulate with multiplicity-correct weighted density.";
  }

  /** Synchronously-resolved Solid half of the shared tiling disclosure. The
   * application discriminator keeps the 3D material fold distinct from 4D's
   * pre-projection worker deposition. */
  private solidTilingNote(nonFlat: boolean): string {
    const status = this.solidTilingStatus;
    if (!status) {
      return "Preparing in Solid — resolving the authored tiling before accumulation.";
    }
    const workerBaked = status.application === "worker-baked";
    if (workerBaked !== nonFlat) {
      return `Held in ${workerBaked ? "4D" : "3D"} Solid — the current frame keeps its entry tiling; authored changes apply after Points regeneration and renderer re-entry.`;
    }
    if (status.status === "off") {
      return "Solid renders the original attractor — tiling is off.";
    }
    if (status.status === "refused") {
      return `Unavailable in Solid — ${status.note}`;
    }
    const lattice = isResolvedLatticeTiling(status.resolved);
    if (workerBaked) {
      return lattice
        ? "Active in 4D Solid — bounded mirrored x/z/w images are baked into density before projection; copies resolve coarser than in the other renderers because the volume spans the shared lattice window; edits restart accumulation."
        : "Active in 4D Solid — bounded reflected images are baked into density before projection; edits restart accumulation.";
    }
    return lattice
      ? "Active in 3D Solid — the canonical density volume mirrors in x and z at the cell scale above."
      : "Active in 3D Solid — reflected copies render through the canonical density volume.";
  }

  /** Suffix for a document-level refusal while Points is still showing an
   * older result. Balloon stays dormant over a landed lattice until a
   * finite or ordinary replacement lands. */
  private pointsTilingPendingSuffix(
    state: AppState,
    conflict?: "Balloon",
  ): string {
    if (
      state.renderMode !== "points" ||
      this.pointTilingMatchesAuthored ||
      this.landedPointTilingOutcome?.availability !== "active"
    ) {
      return "";
    }
    const replacement = state.autoUpdate
      ? "the replacement request lands"
      : "you use Regenerate";
    if (
      conflict === "Balloon" &&
      this.landedPointTilingOutcome.kind === "lattice"
    ) {
      return ` Points still shows the earlier tiled cloud, so Balloon stays dormant until ${replacement}.`;
    }
    return ` Points still shows the earlier tiled cloud until ${replacement}.`;
  }

  setPointCount(
    count: number,
    outcome?: PointTilingOutcome,
    matchesAuthored = true,
  ): void {
    this.landedPointCount = count;
    this.landedPointTilingOutcome = outcome;
    this.pointTilingMatchesAuthored = matchesAuthored;
    this.pointCount.textContent = pointCountLabel(count, outcome);
  }

  /** Associate the latest worker-resolved Flame tiling result with the panel.
   * Starting a pending restart without a replacement outcome retains the last
   * result solely for Preparing-vs-Applying disclosure; passing `pending`
   * false with no outcome clears the association. */
  setFlameTilingOutcome(outcome?: FlameTilingOutcome, pending = false): void {
    if (outcome !== undefined || !pending) {
      this.flameTilingOutcome = outcome;
    }
    this.flameTilingPending = pending;
  }

  /** Associate the latest synchronously-resolved Solid tiling session with the
   * panel. The resolution names the dimension-specific application arm and
   * is re-derived on entry and on every tiling/balloon/symmetry edit. */
  setSolidTilingStatus(status: SolidTilingSessionResolution | null): void {
    this.solidTilingStatus = status;
  }

  /** Display-only count for Watch-it-build. Unlike {@link setPointCount},
   * this must not overwrite the landed tiling outcome or its authored-match
   * bit: a panel refresh during replay still describes the cloud being
   * revealed, and the normal count can be restored from that retained state
   * when replay ends. */
  setReplayPointCount(count: number): void {
    this.pointCount.textContent = `${count.toLocaleString()} pts`;
  }
}
