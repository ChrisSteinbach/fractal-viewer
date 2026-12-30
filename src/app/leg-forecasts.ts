/**
 * What the panel says about a leg of the timeline before anyone plays it: that
 * it will morph in Surface, start its render anew first, or go through the
 * backdrop, and why. 3D and 4D, in three places:
 *
 * - under each row that a leg inside a run of Surface keyframes arrives at;
 * - on the line under Add keyframe: the leg that adding this scene would make;
 * - in the preset menu, whose entries are marked if they would morph.
 *
 * The verdict itself is the player's own (surface-leg-verdict.ts), given on
 * the documents that it will read. This class decides what to ask and when. It
 * asks again after everything that can change an answer, lets go of answers
 * that something newer has overtaken, and waits while a show plays or a clip is
 * made, for those need the computer.
 */
import { motionLegKind, surfaceMotionKeyframe } from "./timeline";
import type { TimelineStep } from "./timeline";
import { encodeScene } from "./persist";
import { presetMenuArrival, presetMorphHintCopy } from "./preset-morph-marks";
import type { AppState, RenderMode } from "./state-model";
import {
  SURFACE_LEG_VERDICT_PRIORITY,
  type SurfaceLegVerdictAsk,
  type SurfaceLegVerdictClient,
  type SurfaceLegVerdictPriority,
} from "./surface-leg-verdict-client";
import type { TimelineLegVerdict } from "./timeline-view";
import type { Ui } from "./ui";
import type { WebgpuAccess } from "../browser/webgpu-access";

/** After a change, so that a few at once are judged once. */
const SETTLE_MS = 50;
/** How often to look whether the computer is free again. */
const BUSY_MS = 1000;
/** Writing down what every entry of the menu would load takes a while: it is
 * done in slices this long, with room for the page in between. */
const SLICE_MS = 8;

export interface LegForecastsDeps {
  readonly verdicts: Pick<SurfaceLegVerdictClient, "judge" | "kept">;
  readonly steps: () => readonly TimelineStep[];
  readonly doc: () => AppState;
  /** The scene on screen, written down as a keyframe would hold it. */
  readonly encoded: () => string;
  readonly webgpu: Pick<WebgpuAccess, "available">;
  /** Whether the address asked for WebGPU everywhere. */
  readonly computeForced: boolean;
  /** Whether a show plays or a clip is made. */
  readonly busy: () => boolean;
  readonly panel: Pick<
    Ui,
    | "presetMenuValues"
    | "presetSectionOpen"
    | "setPresetMorphMarks"
    | "setTimelineLegVerdicts"
    | "setTimelineNextLegVerdict"
  >;
}

export class LegForecasts {
  private readonly rows = new Newest();
  private readonly line = new Newest();
  private readonly marks = new Newest();
  /** Whether WebGPU was there when the rows were judged, and the marks. Null
   * before the first time, and while there are no marks. */
  private rowsHadCompute: boolean | null = null;
  private marksHadCompute: boolean | null = null;
  /** The renderer that the line was last judged under. */
  private lineMode: RenderMode | null = null;

  constructor(private readonly app: LegForecastsDeps) {}

  /** The timeline changed. */
  timelineChanged(): void {
    void this.judgeRows();
    this.sceneSettled();
  }

  /** The scene changed and has come to rest. */
  sceneSettled(): void {
    this.judgeLineIn(SETTLE_MS);
    this.judgeMarksIn(SETTLE_MS);
  }

  /** The preset menu was opened or closed. It is judged only while open. */
  menuToggled(): void {
    this.judgeMarksIn(0);
  }

  /** Another renderer may be on screen. The line is for Surface only. */
  followRenderer(): void {
    const { renderMode } = this.app.doc();
    if (renderMode === this.lineMode) return;
    this.lineMode = renderMode;
    this.judgeLineIn(SETTLE_MS);
  }

  /** WebGPU may have come or gone. Which engine plays a leg can decide how: a
   * fold that appears on the way starts its render anew on WebGPU, and is
   * played in Points without it. */
  followEngine(): void {
    const { available } = this.app.webgpu;
    if (this.rowsHadCompute !== null && this.rowsHadCompute !== available)
      this.timelineChanged();
    else if (
      this.marksHadCompute !== null &&
      this.marksHadCompute !== available
    )
      this.judgeMarksIn(0);
  }

  /** The verdict on a leg to a scene that nobody has added yet, for whoever
   * wants it while `current` holds. */
  judge(
    from: string,
    to: string,
    current?: () => boolean,
  ): Promise<TimelineLegVerdict | null> {
    return this.app.verdicts.judge(
      this.leg(from, to, "next"),
      SURFACE_LEG_VERDICT_PRIORITY.live,
      current,
    );
  }

  private leg(
    from: string,
    to: string,
    where: SurfaceLegVerdictAsk["where"],
  ): SurfaceLegVerdictAsk {
    const { webgpu, computeForced } = this.app;
    return {
      from,
      to,
      where,
      computeAvailable: webgpu.available,
      computeForced,
    };
  }

  private async judgeRows(): Promise<void> {
    const { panel, steps, verdicts, webgpu } = this.app;
    const current = this.rows.begin();
    this.rowsHadCompute = webgpu.available;
    const shown = new Map<string, TimelineLegVerdict>();
    const open: { id: string; leg: SurfaceLegVerdictAsk }[] = [];
    const all = steps();
    all.forEach(({ id, mode, encoded }, i) => {
      if (mode !== "surface" || motionLegKind(all, i) !== "inside") return;
      const leg = this.leg(all[i - 1].encoded, encoded, "row");
      const kept = verdicts.kept(leg);
      if (kept === undefined) open.push({ id, leg });
      else if (kept !== null) shown.set(id, kept);
    });
    panel.setTimelineLegVerdicts(shown);
    const { row } = SURFACE_LEG_VERDICT_PRIORITY;
    await this.inTurn(open, row, current, ({ id }, verdict) => {
      if (verdict === null) return;
      shown.set(id, verdict);
      panel.setTimelineLegVerdicts(shown);
    });
  }

  private judgeLineIn(ms: number): void {
    this.line.in(ms, () => void this.judgeLine());
  }

  /** While it is judged, the line keeps what it said: a settled edit must not
   * blank it. */
  private async judgeLine(): Promise<void> {
    const { busy, doc, encoded, panel, steps } = this.app;
    const current = this.line.begin();
    const last = surfaceMotionKeyframe(steps());
    if (last === null || doc().renderMode !== "surface") {
      panel.setTimelineNextLegVerdict(null);
      return;
    }
    if (busy()) {
      this.judgeLineIn(BUSY_MS);
      return;
    }
    const verdict = await this.judge(last.encoded, encoded(), current);
    if (current()) panel.setTimelineNextLegVerdict(verdict);
  }

  private judgeMarksIn(ms: number): void {
    this.marks.in(ms, () => void this.judgeMarks());
  }

  private async judgeMarks(): Promise<void> {
    const { doc, panel, steps, verdicts, webgpu } = this.app;
    const current = this.marks.begin();
    const last = surfaceMotionKeyframe(steps());
    if (last === null || !panel.presetSectionOpen()) {
      this.marksHadCompute = null;
      panel.setPresetMorphMarks(null, null);
      return;
    }
    this.marksHadCompute = webgpu.available;
    const scene = doc();
    const morphs = new Map<string, boolean>();
    const open: { value: string; leg: SurfaceLegVerdictAsk }[] = [];
    if (!(await this.free(current))) return;
    let sliceEnds = performance.now() + SLICE_MS;
    for (const value of panel.presetMenuValues()) {
      if (performance.now() >= sliceEnds) {
        await pause(0);
        if (!(await this.free(current))) return;
        sliceEnds = performance.now() + SLICE_MS;
      }
      const arrival = presetMenuArrival(value, scene);
      if (arrival === null) continue;
      const leg = this.leg(last.encoded, encodeScene(arrival), "next");
      const kept = verdicts.kept(leg);
      if (kept === undefined) open.push({ value, leg });
      else morphs.set(value, kept?.tone === "ok");
    }
    let left = open.length;
    const show = (): void => {
      const count = [...morphs.values()].filter((morph) => morph).length;
      panel.setPresetMorphMarks(
        morphs,
        presetMorphHintCopy(left > 0 ? null : count),
      );
    };
    show();
    const { mark } = SURFACE_LEG_VERDICT_PRIORITY;
    await this.inTurn(open, mark, current, ({ value }, verdict) => {
      morphs.set(value, verdict?.tone === "ok");
      left--;
      show();
    });
  }

  /** Judge one leg after another, and hand each verdict on, until something
   * newer takes over. */
  private async inTurn<Open extends { leg: SurfaceLegVerdictAsk }>(
    open: readonly Open[],
    priority: SurfaceLegVerdictPriority,
    current: () => boolean,
    judged: (open: Open, verdict: TimelineLegVerdict | null) => void,
  ): Promise<void> {
    for (const each of open) {
      if (!(await this.free(current))) return;
      const verdict = await this.app.verdicts.judge(
        each.leg,
        priority,
        current,
      );
      if (!current()) return;
      judged(each, verdict);
    }
  }

  /** Wait until the computer is free. False if something newer has taken over
   * by then. */
  private async free(current: () => boolean): Promise<boolean> {
    while (current() && this.app.busy()) await pause(BUSY_MS);
    return current();
  }
}

/** Work of which only the newest run counts. */
class Newest {
  private run = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** Do it in `ms`, instead of what still waits. */
  in(ms: number, work: () => void): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(work, ms);
  }

  /** A run begins. The answer tells whether it is still the newest. */
  begin(): () => boolean {
    const run = ++this.run;
    return () => run === this.run;
  }
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
