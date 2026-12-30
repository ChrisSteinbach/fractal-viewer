/**
 * The colour, depth-style and backdrop rows: which of the flat, 4D, Solid and
 * Surface colour choices apply to the renderer and dimension on screen.
 */
import type { ScalarControls } from "./scalar-controls";
import type { ColorPanel } from "./color-panel";
import {
  colorModeUsesGamma,
  colorModeUsesRampPalette,
  fourDColorModeUsesGamma,
  fourDColorModeUsesRampPalette,
} from "../fractal/color";
import type { AppState } from "./state-model";

export interface ColorRowsHost {
  scalars(): ScalarControls;
  colors(): ColorPanel;
}

export class ColorRows {
  // The surface render's own settings block: lighting sliders plus the
  // base-color source/palette selects, the same mode-section pattern one
  // render mode over. surfacePaletteRow additionally gates on colorSource
  // being "palette", "rings", "sheets", or "shapeTrap" (all four sample the
  // user-selected palette) — like glowBrightnessRow's renderStyle gate.
  // surfaceColorSpeedRow gates more narrowly, on exactly "palette": color
  // speed shapes only that source's orbit-trap blend.
  private readonly surfacePaletteRow: HTMLElement;
  private readonly surfaceColorSpeedRow: HTMLElement;
  private readonly colorModeRow: HTMLElement;
  private readonly colorDimensionalRefusal: HTMLElement;
  /** The 4D Color select's wrapper — {@link colorModeRow}'s non-flat sibling
   * in the Scene color section: exactly one of the pair shows, and
   * `#rampPaletteRow` sits statically beneath them (gate and gated
   * co-located, with no DOM re-homing). */
  private readonly fourDColorRow: HTMLElement;
  /** The 4D depth-fade toggle's wrapper — renderStyleRow's non-flat sibling
   * in the Points Depth section. */
  private readonly fourDDepthFadeRow: HTMLElement;
  private readonly renderStyleRow: HTMLElement;
  private readonly depthDimensionalRefusal: HTMLElement;
  private readonly glowBrightnessRow: HTMLElement;
  private readonly rampPaletteRow: HTMLElement;
  private readonly colorGammaRow: HTMLElement;
  /** Solid-local presentation of the authored color definition. The
   * dimensional selector always leads its renderer-owned Scene color section;
   * these references gate the dependent orbit/ramp/position branches. */
  private readonly solidColorModeRow: HTMLElement;
  private readonly solidFourDColorRow: HTMLElement;
  private readonly solidOrbitPaletteRow: HTMLElement;
  private readonly solidRampPaletteRow: HTMLElement;
  private readonly solidColorGammaRow: HTMLElement;
  /** The gradient-shape row is inert for the per-pixel flame backdrop and
   * hides while that image source is selected. Its authored state remains in
   * AppState and returns when a gradient mode is selected again. */
  private readonly backgroundShapeRow: HTMLElement;
  /** The generated Flame backdrop's own palette row. Unlike the gradient
   * shape, it shows only while the image-backed mode is selected. */
  private readonly backgroundFlamePaletteRow: HTMLElement;

  constructor(
    byId: <T extends HTMLElement>(id: string) => T,
    private readonly host: ColorRowsHost,
  ) {
    this.surfacePaletteRow = byId("surfacePaletteRow");
    this.surfaceColorSpeedRow = byId("surfaceColorSpeedRow");
    this.colorModeRow = byId("colorModeRow");
    this.colorDimensionalRefusal = byId("colorDimensionalRefusal");
    this.fourDColorRow = byId("fourDColorRow");
    this.fourDDepthFadeRow = byId("fourDDepthFadeRow");
    this.renderStyleRow = byId("renderStyleRow");
    this.depthDimensionalRefusal = byId("depthDimensionalRefusal");
    this.glowBrightnessRow = byId("glowBrightnessRow");
    this.rampPaletteRow = byId("rampPaletteRow");
    this.colorGammaRow = byId("colorGammaRow");
    this.solidColorModeRow = byId("solidColorModeRow");
    this.solidFourDColorRow = byId("solidFourDColorRow");
    this.solidOrbitPaletteRow = byId("solidOrbitPaletteRow");
    this.solidRampPaletteRow = byId("solidRampPaletteRow");
    this.solidColorGammaRow = byId("solidColorGammaRow");
    this.backgroundShapeRow = byId("backgroundShapeRow");
    this.backgroundFlamePaletteRow = byId("backgroundFlamePaletteRow");
  }

  sync(state: AppState, nonFlat: boolean): void {
    // The surface palette select means anything for "palette", "rings",
    // "sheets" and "shapeTrap" — all four sample the user-selected palette
    // — like glowBrightnessRow, hidden whenever none of those is active.
    this.surfacePaletteRow.classList.toggle(
      "hidden",
      state.surface.colorSource !== "palette" &&
        state.surface.colorSource !== "rings" &&
        state.surface.colorSource !== "sheets" &&
        state.surface.colorSource !== "shapeTrap",
    );
    // The color-speed slider only shapes the "palette" source's orbit-trap
    // blend weight — inert for rings/sheets (a different coordinate off
    // the same descent) and every other source, so it hides unless
    // "palette" is exactly the active one.
    this.surfaceColorSpeedRow.classList.toggle(
      "hidden",
      state.surface.colorSource !== "palette",
    );
    // Inside Points, dormant flat look remains visible-disabled beside an
    // accessible reason instead of silently disappearing. Its stored value
    // is untouched and becomes editable again when the document returns to
    // flat. The whole Points Scene color section is mode-gated above.
    this.colorModeRow.classList.remove("hidden");
    this.host.scalars().input("colorMode").disabled = nonFlat;
    this.colorDimensionalRefusal.classList.toggle("hidden", !nonFlat);
    // The active 4D look sits beside that dormant flat selector in the same
    // authored Color home rather than moving into View.
    this.fourDColorRow.classList.toggle("hidden", !nonFlat);
    this.fourDDepthFadeRow.classList.toggle("hidden", !nonFlat);
    this.renderStyleRow.classList.remove("hidden");
    const renderStyle = this.host
      .scalars()
      .input("renderStyle") as HTMLSelectElement;
    renderStyle.disabled = false;
    // The dedicated 4D material/composer carries Glow/Bloom and DOF. Aerial's
    // colored fog and EDL's single-front-depth assumption still do not compose
    // with translucent additive W layers, so disable exactly those choices
    // without erasing a stored flat selection.
    for (const option of renderStyle.options) {
      option.disabled =
        nonFlat && (option.value === "aerial" || option.value === "edl");
    }
    this.depthDimensionalRefusal.classList.toggle("hidden", !nonFlat);
    // The Symmetry section deliberately does NOT gate on `nonFlat`: every
    // render path sweeps or expands the kaleidoscope for a 4D system too, so
    // the controls stay editable — and the old "parked kaleidoscope" note died
    // with the hiding, since no authored symmetry is inert anymore (a w-plane
    // or twist makes the system itself 4D). The manual brightness override
    // only means anything for the glow render style, so — like the flame/solid
    // sub-panels above — it's hidden whenever that style isn't the active one
    // under the stored Glow selection even while non-flat, where it remains
    // visible-disabled with its parent refusal.
    this.glowBrightnessRow.classList.toggle(
      "hidden",
      state.renderStyle !== "glow",
    );
    this.host.scalars().setDisabled("glowBrightnessSlider", false);
    // The shared ramp/contrast inputs also feed Surface Height/Radius. Keep
    // those rows reachable during such a Surface session independently of
    // the Points/4D color selection shown above; otherwise the active
    // dimensional color choice owns their ordinary dependent visibility.
    const activeSurfaceRamp =
      state.renderMode === "surface" &&
      (state.surface.colorSource === "height" ||
        state.surface.colorSource === "radius");
    this.rampPaletteRow.classList.toggle(
      "hidden",
      !activeSurfaceRamp &&
        (nonFlat
          ? !fourDColorModeUsesRampPalette(state.fourDColor)
          : !colorModeUsesRampPalette(state.colorMode)),
    );
    // Contrast is part of Surface's normalized Height/Radius LUT in both
    // dimensions; outside that active consumer it remains flat Points detail.
    const storedFlatGamma = colorModeUsesGamma(state.colorMode);
    const activeFourDGamma = fourDColorModeUsesGamma(state.fourDColor);
    this.colorGammaRow.classList.toggle(
      "hidden",
      !activeSurfaceRamp && !storedFlatGamma && !(nonFlat && activeFourDGamma),
    );
    this.host
      .scalars()
      .setDisabled(
        "colorGammaSlider",
        nonFlat && !activeSurfaceRamp && !activeFourDGamma,
      );
    // Solid starts with the same dimensional selector as Points. Its one
    // additional Orbit palette option reveals the palette branch; ordinary
    // modes use the same ramp/position/contrast dependency gates as Points.
    const solidActive = state.renderMode === "solid";
    const solidOrbitActive = solidActive && state.solid.paletteId !== "legacy";
    this.solidColorModeRow.classList.toggle("hidden", !solidActive || nonFlat);
    this.solidFourDColorRow.classList.toggle(
      "hidden",
      !solidActive || !nonFlat,
    );
    this.solidOrbitPaletteRow.classList.toggle("hidden", !solidOrbitActive);
    const solidColorModeActive = solidActive && !solidOrbitActive;
    const solidUsesRamp = nonFlat
      ? fourDColorModeUsesRampPalette(state.fourDColor)
      : colorModeUsesRampPalette(state.colorMode);
    this.solidRampPaletteRow.classList.toggle(
      "hidden",
      !solidColorModeActive || !solidUsesRamp,
    );
    const solidUsesGamma = nonFlat
      ? fourDColorModeUsesGamma(state.fourDColor)
      : colorModeUsesGamma(state.colorMode);
    this.solidColorGammaRow.classList.toggle(
      "hidden",
      !solidColorModeActive || !solidUsesGamma,
    );
    this.host.colors().syncPickers(state, nonFlat, solidColorModeActive);
    // The gradient shape has no meaning for the Flame backdrop's per-pixel
    // image. Hide the row while that mode is selected without clearing its
    // authored value — switching back restores the same shape.
    this.backgroundShapeRow.classList.toggle(
      "hidden",
      state.background.mode === "flame",
    );
    this.backgroundFlamePaletteRow.classList.toggle(
      "hidden",
      state.background.mode !== "flame",
    );
    // The generated backdrop runs the chaos game on the transforms, which a
    // sphere-inversion block replaces, so main.ts rests it on the gradient
    // placeholder and the Flame choice disables without prose (the owner's
    // no-ambient-copy rule). Only the Flame choice is refused: every other
    // backdrop still draws.
    const blockPresent = state.sphereInversion !== undefined;
    const flameOption = Array.from(
      this.host.scalars().select("background").options,
    ).find((option) => option.value === "flame");
    if (flameOption) flameOption.disabled = blockPresent;
  }
}
