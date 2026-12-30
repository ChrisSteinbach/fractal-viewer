/** System B and depth-lift inputs, including their exact numeric companions. */
import { MAX_SCHEDULE_DEPTH } from "../fractal/chaos-game-prepare";
import {
  NO_DEPTH_LIFT,
  resolveDepthLift,
  type ResolvedDepthLift,
} from "../fractal/depth-lift";
import {
  enhanceRangeWithNumber,
  type RangeNumberControl,
} from "./range-number-control";
import {
  resolvePanelApplicability,
  type PanelContext,
} from "./panel-applicability";
import type { ScheduleHandlers } from "./schedule-editor";
import type { AppState } from "./state-model";

export class SchedulePanel {
  private handlers: ScheduleHandlers | null = null;
  readonly presets: HTMLOptGroupElement;
  /** The Hybrid schedule section's controls — see the UiHandlers schedule
   * trio for the contract each drives. */
  private readonly scheduleSource: HTMLSelectElement;
  private readonly scheduleInstalledOption: HTMLOptionElement;
  readonly saved: HTMLOptGroupElement;
  private readonly scheduleSnapshotBtn: HTMLButtonElement;
  private readonly scheduleDepthSlider: HTMLInputElement;
  private readonly scheduleDepthNumeric: RangeNumberControl;
  private readonly scheduleDepthLabel: HTMLElement;
  /** The Depth lift's four amount rows, keyed like {@link ResolvedDepthLift}:
   * the z/w offsets and the z/w inflate tilts. */
  private readonly depthLiftRows: Record<
    keyof ResolvedDepthLift,
    {
      slider: HTMLInputElement;
      label: HTMLElement;
      numeric: RangeNumberControl;
    }
  >;
  private readonly depthLiftDormantNote: HTMLElement;

  constructor(byId: <T extends HTMLElement>(id: string) => T) {
    this.scheduleSource = byId("scheduleSource");
    this.saved = byId("scheduleSourceSaved");
    this.scheduleSnapshotBtn = byId("scheduleSnapshotBtn");
    this.scheduleDepthSlider = byId("scheduleDepthSlider");
    this.scheduleDepthLabel = byId("scheduleDepthLabel");
    this.depthLiftDormantNote = byId("depthLiftDormantNote");
    // The sentinel the picker shows while a block is installed (the
    // document stores B's MAPS, not their source, so no source name can be
    // honestly re-selected after a reload/undo).
    const installedOption =
      this.scheduleSource.querySelector<HTMLOptionElement>(
        'option[value="__installed"]',
      );
    if (!installedOption) {
      throw new Error("Missing #scheduleSource option __installed");
    }
    this.scheduleInstalledOption = installedOption;
    this.presets = byId("scheduleSourcePresets");
    this.scheduleDepthNumeric = enhanceRangeWithNumber(
      this.scheduleDepthSlider,
      {
        min: 0,
        max: MAX_SCHEDULE_DEPTH,
        step: 1,
        ariaLabel: "Hybrid schedule depth exact value",
        onInput: (value, source) => {
          if (source === "number") {
            this.handlers?.onScheduleDepth(value, "input");
          }
        },
        onCommit: (value) => this.handlers?.onScheduleDepth(value, "commit"),
      },
    );
    const depthLiftRow = (id: string, limit: number, ariaLabel: string) => {
      const slider = byId<HTMLInputElement>(`${id}Slider`);
      return {
        slider,
        label: byId(`${id}Label`),
        numeric: enhanceRangeWithNumber(slider, {
          min: -limit,
          max: limit,
          step: 0.01,
          ariaLabel,
          onInput: (_value, source) => {
            if (source === "number") this.emitDepthLift("input");
          },
          onCommit: () => this.emitDepthLift("commit"),
        }),
      };
    };
    this.depthLiftRows = {
      z: depthLiftRow("depthLiftZ", 3, "Depth lift relief exact value"),
      w: depthLiftRow("depthLiftW", 3, "Depth lift 4D sheets exact value"),
      inflateZ: depthLiftRow(
        "depthLiftInflateZ",
        1.57,
        "Depth lift inflate exact value",
      ),
      inflateW: depthLiftRow(
        "depthLiftInflateW",
        1.57,
        "Depth lift 4D inflate exact value",
      ),
    };
  }

  bind(handlers: ScheduleHandlers): void {
    this.handlers = handlers;
    // The Hybrid schedule trio: the picker's value goes to the handler
    // verbatim (updateLabels re-syncs it to the document's own state — the
    // "__installed" sentinel or None — after the edit lands), the snapshot
    // button and depth slider are direct forwards.
    this.scheduleSource.addEventListener("change", () => {
      handlers.onScheduleSource(this.scheduleSource.value);
    });
    this.scheduleSnapshotBtn.addEventListener("click", () =>
      handlers.onScheduleSnapshot(),
    );
    this.scheduleDepthSlider.addEventListener("input", () => {
      handlers.onScheduleDepth(Number(this.scheduleDepthSlider.value), "input");
    });
    for (const { slider } of Object.values(this.depthLiftRows)) {
      slider.addEventListener("input", () => this.emitDepthLift("input"));
      slider.addEventListener("change", () => this.emitDepthLift("commit"));
    }
    this.scheduleDepthSlider.addEventListener("change", () => {
      handlers.onScheduleDepth(
        Number(this.scheduleDepthSlider.value),
        "commit",
      );
    });
  }

  /** Report every Depth lift amount (the sliders are the source of truth;
   * a numeric companion has already written its range on input). */
  private emitDepthLift(phase: "input" | "commit"): void {
    const amounts = { ...NO_DEPTH_LIFT };
    for (const [key, row] of Object.entries(this.depthLiftRows)) {
      const value = Number(row.slider.value);
      amounts[key as keyof ResolvedDepthLift] = value;
      row.label.textContent = value === 0 ? "off" : value.toFixed(2);
    }
    this.handlers?.onDepthLift(amounts, phase);
  }

  sync(
    state: Pick<AppState, "schedule" | "depthLift">,
    panelContext: PanelContext,
  ): void {
    // The Hybrid schedule rows reflect the DOCUMENT's block: the picker
    // shows the installed sentinel (the document stores B's maps, not
    // their source, so no source name can honestly survive a
    // reload/undo) and the depth slider the block's depth (0 = absent).
    const schedule = state.schedule;
    this.scheduleInstalledOption.hidden = schedule === undefined;
    if (schedule) {
      this.scheduleInstalledOption.textContent = `System B (${schedule.transforms.length} maps)`;
      this.scheduleSource.value = "__installed";
      this.scheduleDepthNumeric.setValue(schedule.depth);
      this.scheduleDepthLabel.textContent = String(schedule.depth);
    } else {
      this.scheduleSource.value = "";
      this.scheduleDepthNumeric.setValue(0);
      this.scheduleDepthLabel.textContent = "off";
    }

    // The Depth lift rows reflect the DOCUMENT's block (absent = both 0).
    const lift = resolveDepthLift(state.depthLift);
    const liftRule = resolvePanelApplicability("depthLift", panelContext);
    const liftReason = liftRule.kind === "disabled" ? liftRule.reason : "";
    for (const [key, row] of Object.entries(this.depthLiftRows)) {
      const value = lift[key as keyof ResolvedDepthLift];
      row.numeric.setValue(value);
      row.label.textContent = value === 0 ? "off" : value.toFixed(2);
      row.numeric.setDisabled(liftReason !== "");
    }
    if (this.depthLiftDormantNote.textContent !== liftReason)
      this.depthLiftDormantNote.textContent = liftReason;
    this.depthLiftDormantNote.classList.toggle("hidden", liftReason === "");
  }
}
