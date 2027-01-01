/** Ramps, position-axis triples, background pairs and single tint pickers.
 * A state refresh updates only changed values to preserve the active drag. */
import { DEFAULT_FLAME_PALETTE } from "../flame/flame-params";
import {
  LEGACY_POSITION_AXIS_COLORS,
  type PositionAxisColors,
} from "../look/color";
import {
  CUSTOM_PALETTE_ID,
  hexToRgb,
  resolvePalette,
  rgbToHex,
  type CustomPalette,
  type PaletteSelection,
  type RampPalette,
} from "../look/palette";
import { resolveBackground, type BackgroundGradient } from "../look/background";
import { backgroundStopLabels } from "../look/background-shape";

import { resolveBalloonPalette } from "./state-look";
import type { AppState } from "./state-model";
import { RampEditor } from "./ramp-editor";
import type { ColorHandlers } from "./color-editor";

/** The rows that edit the shared `customPalette` slot (Balloon's own row is
 * separate). */
const CUSTOM_PALETTE_EDITOR_KINDS = [
  "background",
  "flame",
  "solid",
  "solidRamp",
  "surface",
  "ramp",
  "glassRamp",
  "glassOrbit",
] as const;
type CustomPaletteEditorKind = (typeof CUSTOM_PALETTE_EDITOR_KINDS)[number];

export class ColorPanel {
  private handlers: ColorHandlers | null = null;
  private readonly customPaletteEditors: Record<
    CustomPaletteEditorKind,
    { row: HTMLElement; editor: RampEditor }
  >;

  /** The Balloon's one Custom editor, backed by its independent slot. */
  private readonly balloonCustomPaletteEditor: {
    row: HTMLElement;
    editor: RampEditor;
  };

  private readonly balloonTintColorInput: HTMLInputElement;
  private readonly positionColorsRow: HTMLElement;
  private readonly positionAxisInputs: {
    x: HTMLInputElement;
    y: HTMLInputElement;
    z: HTMLInputElement;
  };
  private readonly positionColorsResetBtn: HTMLButtonElement;
  private readonly solidPositionColorsRow: HTMLElement;
  private readonly solidPositionAxisInputs: {
    x: HTMLInputElement;
    y: HTMLInputElement;
    z: HTMLInputElement;
  };
  private readonly solidPositionColorsResetBtn: HTMLElement;
  private readonly backgroundCustomRow: HTMLElement;
  private readonly backgroundInputs: {
    top: HTMLInputElement;
    bottom: HTMLInputElement;
  };
  /** The custom stops' name spans and wrapping labels — renamed and
   * reordered by shape (backgroundStopLabels). */
  private readonly backgroundStopInputs: HTMLElement;
  private readonly backgroundStopNames: {
    top: HTMLElement;
    bottom: HTMLElement;
  };
  private readonly backgroundStopLabelEls: {
    top: HTMLElement;
    bottom: HTMLElement;
  };
  private readonly fogTintColorInput: HTMLInputElement;

  constructor(
    private readonly doc: Document,
    private readonly byId: <T extends HTMLElement>(id: string) => T,
  ) {
    this.customPaletteEditors = {
      background: this.mountRampEditor("background"),
      flame: this.mountRampEditor("flame"),
      solid: this.mountRampEditor("solid"),
      solidRamp: this.mountRampEditor("solidRamp"),
      surface: this.mountRampEditor("surface"),
      ramp: this.mountRampEditor("ramp", "colorTimingHint"),
      glassRamp: this.mountRampEditor("glassRamp", "glassColorHint"),
      glassOrbit: this.mountRampEditor("glassOrbit", "glassColorHint"),
    };
    this.balloonCustomPaletteEditor = this.mountRampEditor(
      "balloon",
      "balloonTimingHint balloonNote",
    );

    this.balloonTintColorInput = this.byId("balloonTintColor");
    this.positionColorsRow = this.byId("positionColorsRow");
    this.positionAxisInputs = {
      x: this.byId("positionAxisX"),
      y: this.byId("positionAxisY"),
      z: this.byId("positionAxisZ"),
    };
    this.positionColorsResetBtn = this.byId("positionColorsReset");
    this.solidPositionColorsRow = this.byId("solidPositionColorsRow");
    this.solidPositionAxisInputs = {
      x: this.byId("solidPositionAxisX"),
      y: this.byId("solidPositionAxisY"),
      z: this.byId("solidPositionAxisZ"),
    };
    this.solidPositionColorsResetBtn = this.byId("solidPositionColorsReset");
    this.backgroundCustomRow = this.byId("backgroundCustomRow");
    this.backgroundInputs = {
      top: this.byId("backgroundTop"),
      bottom: this.byId("backgroundBottom"),
    };
    this.backgroundStopInputs = this.byId("backgroundStopInputs");
    this.backgroundStopNames = {
      top: this.byId("backgroundTopName"),
      bottom: this.byId("backgroundBottomName"),
    };
    this.backgroundStopLabelEls = {
      top: this.byId("backgroundTopLabel"),
      bottom: this.byId("backgroundBottomLabel"),
    };
    this.fogTintColorInput = this.byId("fogTintColor");
  }
  bind(handlers: ColorHandlers) {
    this.handlers = handlers;
    // Position axis colors: three pickers report as one triple — the app
    // state is the triple, so a drag in any one picker re-reads all three,
    // so the whole triple is reported together.
    for (const { row, inputs, reset } of [
      {
        row: this.positionColorsRow,
        inputs: this.positionAxisInputs,
        reset: this.positionColorsResetBtn,
      },
      {
        row: this.solidPositionColorsRow,
        inputs: this.solidPositionAxisInputs,
        reset: this.solidPositionColorsResetBtn,
      },
    ]) {
      row.addEventListener("input", () => {
        const colors = this.readPositionAxisColors(inputs);
        if (colors) handlers.onPositionAxisColors(colors);
      });
      reset.addEventListener("click", () =>
        handlers.onPositionAxisColors(LEGACY_POSITION_AXIS_COLORS),
      );
    }
    // Custom backdrop stops: two pickers report as one pair — the app state
    // is the pair, so a drag in either re-reads both, exactly like the
    // position axis row just above.
    this.backgroundCustomRow.addEventListener("input", () => {
      const custom = this.readBackgroundCustom();
      if (custom) handlers.onBackgroundCustom(custom);
    });
    // Fog tint color: bound to the single picker itself, not the row —
    // unlike the pair above, there is no sibling input to jointly
    // re-read, and the row also hosts the table-driven strength slider,
    // whose own "input" events must not re-trigger this handler.
    this.fogTintColorInput.addEventListener("input", () => {
      handlers.onFogTint(this.fogTintColorInput.value);
    });
    // The shared Balloon row hosts a bespoke color picker beside the
    // table-driven strength slider, so bind to the picker rather than the row.
    this.balloonTintColorInput.addEventListener("input", () => {
      handlers.onBalloonTint(this.balloonTintColorInput.value);
    });
  }
  setRampDisabled(
    kind: CustomPaletteEditorKind | "balloon",
    disabled: boolean,
  ) {
    const row =
      kind === "balloon"
        ? this.balloonCustomPaletteEditor
        : this.customPaletteEditors[kind];
    row.editor.setDisabled(disabled);
  }
  setFogDisabled(disabled: boolean) {
    this.fogTintColorInput.disabled = disabled;
  }
  syncRamps(state: AppState) {
    this.syncCustomPaletteEditors(state);
    this.syncBalloonCustomPaletteEditor(state);
  }
  syncPickers(
    state: AppState,
    nonFlat: boolean,
    solidColorModeActive: boolean,
  ) {
    // Keep a stored flat selection visible but disabled in other 4D modes.
    this.positionColorsRow.classList.toggle(
      "hidden",
      state.colorMode !== "position" &&
        !(nonFlat && state.fourDColor === "position"),
    );
    const positionColorsActive = nonFlat
      ? state.fourDColor === "position"
      : state.colorMode === "position";
    for (const input of Object.values(this.positionAxisInputs)) {
      input.disabled = nonFlat && !positionColorsActive;
    }
    this.positionColorsResetBtn.disabled = nonFlat && !positionColorsActive;
    this.solidPositionColorsRow.classList.toggle(
      "hidden",
      !solidColorModeActive || !positionColorsActive,
    );
    // Sync the pickers to state — only write on change, like
    // syncCustomPaletteEditors' recolor path, so a mid-drag picker isn't
    // clobbered by its own input event's resulting state update.
    const axes = state.positionAxisColors ?? LEGACY_POSITION_AXIS_COLORS;
    for (const axis of ["x", "y", "z"] as const) {
      const hex = rgbToHex(axes[axis]);
      for (const inputs of [
        this.positionAxisInputs,
        this.solidPositionAxisInputs,
      ]) {
        const input = inputs[axis];
        if (input.value !== hex) input.value = hex;
      }
    }
    // The custom backdrop pickers: shown only while the Background select
    // sits on Custom (therefore hidden for Flame too); synced to the resolved
    // stops with the same only-write-on-change guard as the axis pickers above.
    this.backgroundCustomRow.classList.toggle(
      "hidden",
      state.background.mode !== "custom",
    );
    // Radial puts `bottom` at the centre: name and order the stops in the
    // shape's terms, moving nodes only when the order actually changes.
    const stopLabels = backgroundStopLabels(state.background.shape ?? "linear");
    for (const stop of ["top", "bottom"] as const) {
      const name = this.backgroundStopNames[stop];
      if (name.textContent !== stopLabels[stop]) {
        name.textContent = stopLabels[stop];
      }
    }
    const firstStop = this.backgroundStopLabelEls[stopLabels.order[0]];
    if (this.backgroundStopInputs.firstElementChild !== firstStop) {
      this.backgroundStopInputs.prepend(firstStop);
    }
    const backdrop = resolveBackground(state.background);
    for (const stop of ["top", "bottom"] as const) {
      const hex = rgbToHex(backdrop[stop]);
      const input = this.backgroundInputs[stop];
      if (input.value !== hex) input.value = hex;
    }
    // The fog tint picker: synced the same only-write-on-change way as the
    // backdrop pickers just above — state already holds the hex string
    // directly (no rgbToHex conversion needed), so a gallery load or undo
    // moves the swatch instead of leaving it stale.
    if (this.fogTintColorInput.value !== state.fogTint) {
      this.fogTintColorInput.value = state.fogTint;
    }
    // The shared Balloon tint picker follows document loads and undo without
    // mode-specific mirrors.
    if (this.balloonTintColorInput.value !== state.balloonTint) {
      this.balloonTintColorInput.value = state.balloonTint;
    }
  }
  /** Build one Custom palette row's {@link RampEditor} into its
   * `…CustomPaletteEditor` mount. Every control is described by the row's
   * scope disclosure plus `extraDescribedBy` (the section's timing hint).
   * The Balloon instance reports through its own callback, never the
   * shared one. */
  private mountRampEditor(
    kind: CustomPaletteEditorKind | "balloon",
    extraDescribedBy = "",
  ): { row: HTMLElement; editor: RampEditor } {
    const p = `${kind}CustomPalette`;
    const disclosure = this.byId(`${p}Disclosure`).id;
    const balloon = kind === "balloon";
    const editor = new RampEditor({
      doc: this.doc,
      mount: this.byId(`${p}Editor`),
      strip: this.byId(`${p}Strip`),
      idPrefix: p,
      describedBy: balloon
        ? `${extraDescribedBy} ${disclosure}`.trim()
        : `${disclosure} ${extraDescribedBy}`.trim(),
      labelPrefix: balloon ? "Balloon " : "",
      onChange: (ramp) =>
        balloon
          ? this.handlers?.onBalloonCustomPalette(ramp)
          : this.handlers?.onCustomPalette(ramp),
    });
    return { row: this.byId(`${p}Row`), editor };
  }

  /** Each row follows its select. The enclosing section owns applicability.
   * All eight share a slot, so a change of renderer keeps the same ramp. */
  private syncCustomPaletteEditors(state: AppState): void {
    const paletteIdByKind: Record<CustomPaletteEditorKind, PaletteSelection> = {
      background: state.background.flamePaletteId ?? DEFAULT_FLAME_PALETTE,
      flame: state.flame.paletteId,
      solid: state.solid.paletteId,
      solidRamp: state.rampPaletteId,
      surface: state.surface.paletteId,
      ramp: state.rampPaletteId,
      glassRamp: state.rampPaletteId,
      glassOrbit: state.surface.paletteId,
    };
    for (const kind of CUSTOM_PALETTE_EDITOR_KINDS) {
      const { row, editor } = this.customPaletteEditors[kind];
      const isCustom =
        paletteIdByKind[kind] === CUSTOM_PALETTE_ID &&
        (kind !== "background" || state.background.mode === "flame");
      row.classList.toggle("hidden", !isCustom);
      if (!isCustom) continue;
      // Safe: resolvePalette returns a CustomPalette or RampPalette (never a
      // bare FlamePaletteId) when the selection is CUSTOM_PALETTE_ID.
      editor.sync(
        resolvePalette(CUSTOM_PALETTE_ID, state.customPalette) as
          CustomPalette | RampPalette,
      );
    }
  }

  /**
   * Sync the Balloon-only ramp editor. Its visibility follows only the
   * shared palette selection — never `balloonEcho` — so a Custom look can be
   * authored while the Balloon is off.
   */
  private syncBalloonCustomPaletteEditor(state: AppState): void {
    const isCustom = state.balloonPaletteId === CUSTOM_PALETTE_ID;
    const { row, editor } = this.balloonCustomPaletteEditor;
    row.classList.toggle("hidden", !isCustom);
    if (!isCustom) return;
    // The selection check above excludes resolveBalloonPalette's null arm.
    editor.sync(resolveBalloonPalette(state) as CustomPalette | RampPalette);
  }

  /** Read the three axis-color pickers as a PositionAxisColors, or null if any
   * fails to parse (can't happen for a real <input type="color">, whose
   * value is always a well-formed `#rrggbb`). */
  private readPositionAxisColors(inputs: {
    readonly x: HTMLInputElement;
    readonly y: HTMLInputElement;
    readonly z: HTMLInputElement;
  }): PositionAxisColors | null {
    const x = hexToRgb(inputs.x.value);
    const y = hexToRgb(inputs.y.value);
    const z = hexToRgb(inputs.z.value);
    if (!x || !y || !z) return null;
    return { x, y, z };
  }

  /** Read the two backdrop pickers as a BackgroundGradient, or null if
   * either fails to parse — the readPositionAxisColors contract, one row
   * over. */
  private readBackgroundCustom(): BackgroundGradient | null {
    const top = hexToRgb(this.backgroundInputs.top.value);
    const bottom = hexToRgb(this.backgroundInputs.bottom.value);
    if (!top || !bottom) return null;
    return { top, bottom };
  }
}
