/**
 * The shared Scene / Look rows whose availability follows the renderer: Fog
 * and Tint, the balloon echo, the scene floor and Flame's highlight power.
 */
import type { ColorPanel } from "./color-panel";
import type { AppState } from "./state-model";
import { sceneFloorsDiffer } from "./state-floor";
import { realLightHasLamps } from "../surface/real-light";
import { SCENE_FLOOR_CONTROL_IDS } from "./control-spec-floor";
import { SPHERE_INVERSION_DORMANT_REASON } from "./sphere-inversion-controls";
import { SPHAIRAHEDRON_DORMANT_REASON } from "./sphairahedron-controls";
import {
  BALLOON_CENTRE_REFUSAL_REASON,
  resolvePanelApplicability,
  type PanelContext,
} from "./panel-applicability";

const SURFACE_FLOOR_BALLOON_REASON =
  "Floor unavailable while Balloon encloses this Surface. Its saved setting is preserved; turn Balloon off to edit or show it.";
/** The Floor section's per-view timing line (docs/panel-ia.md, Floor). */
const FLOOR_VIEW_HINTS = {
  solid: "Balloon temporarily hides the floor without clearing settings.",
  surface: "Turning the floor on or off restarts Surface.",
  glass: "Floor changes redraw the glass.",
  exactGlass: "Turning the floor on or off restarts the glass.",
} as const;
const FOG_REAL_SKY_REASON =
  "Real light has its own sky, and Mist instead of Fog (under Lighting). Background, Fog and Tint are kept.";
const FOG_REAL_LAMPS_REASON =
  "Real light has Mist instead of Fog (under Lighting). Fog and Tint are kept.";
const FOG_FOUR_D_DORMANT_REASON =
  "Fog and Tint are kept; 4D Points dim with Depth fade instead.";
const FOG_FOUR_D_BALLOON_REASON =
  "Fog changes Balloon’s fade horizon only; Tint does not color Balloon.";
function foglessPointsStyleName(state: AppState): string {
  switch (state.renderStyle) {
    case "glow":
      return "Glow + Bloom";
    case "dof":
      return "Depth of Field";
    case "edl":
      return "Eye-Dome Lighting";
    case "depthFade":
      return "Depth Fade";
    case "aerial":
      return "Aerial Haze";
  }
}

export interface SceneRowsHandlers {
  /** "Inflate" was clicked: sweep the balloon echo's radius from a
   * crumpled ball out to its rest size, turning the echo on first if it
   * wasn't already. */
  onBalloonInflate: () => void;
}

export interface SceneRowsHost {
  setDisabled(id: string, disabled: boolean): void;
  select(id: string): HTMLSelectElement;
  realLight(): boolean;
  colors(): ColorPanel;
  landedLatticeCloud(): boolean;
  holdsSubjectScene(): boolean;
}

export class SceneRows {
  // One shared Balloon presentation. The checkbox and scalar inputs are
  // table-driven (see SCALAR_CONTROLS); the palette remains authorable while
  // off, while the radius/tint rows are dependent detail.
  private readonly balloonEchoCheckbox: HTMLInputElement;
  private readonly balloonNote: HTMLElement;
  private readonly balloonPaletteSelect: HTMLSelectElement;
  private readonly balloonRadiusRow: HTMLElement;
  private readonly balloonInflateButton: HTMLButtonElement;
  /** The balloon echo's tint picker — same shape as fogTintColorInput
   * below: the strength slider beside it is table-driven
   * (SCALAR_CONTROLS's `balloonTintStrength` entry), so only the color
   * input needs its own reference here. balloonTintRow hides/shows exactly
   * with balloonRadiusRow (state.balloonEcho) — see the row toggles in
   * updateLabels. */
  private readonly balloonTintRow: HTMLElement;
  /** The Fog/Tint pair stays visible as authored Look state. These references
   * let {@link syncFogRows} disable density and tint independently: a Points
   * Balloon consumes density even when the main cloud has no fog pass, but it
   * never consumes fog tint. The scalar sliders remain table-driven. */
  private readonly fogNote: HTMLElement;
  // The scene's one floor, in one section that shows among Solid's,
  // Surface's and Glass's own settings. The floor stays authored while an
  // effective Surface Balloon owns the enclosing geometry: the checkbox
  // disables beside the reason and its dependent settings collapse. Solid's
  // Balloon hides the floor without touching the editor.
  private readonly floorSection: HTMLDetailsElement;
  private readonly floorEnabledCheckbox: HTMLInputElement;
  private readonly floorEnabledNote: HTMLElement;
  private readonly floorViewHint: HTMLElement;
  private readonly floorDifferNote: HTMLElement;
  private readonly floorStudioNote: HTMLElement;
  private readonly floorDependentRows: readonly HTMLElement[];
  /** The pentagrid pattern's authored details, visible only while the
   * section's pattern select reads "pentagrid" on top of the row's own
   * floor-visibility conditions. */
  private readonly floorPentagridRows: readonly HTMLElement[];
  private readonly flameHighlightPowerRow: HTMLElement;
  private readonly flameHighlightHint: HTMLElement;
  /** Whether the active Solid session's centre-density probe permits the
   * query-space echo. Session routing owns this transient result; it is not
   * authored AppState and never changes the shared Balloon editor's value. */
  private solidBalloonAvailable = true;
  /** Whether a pre-join scene's two saved floors differ, refreshed by
   * updateLabels for the Floor section. */
  private floorsDiffer = false;

  constructor(
    byId: <T extends HTMLElement>(id: string) => T,
    private readonly host: SceneRowsHost,
  ) {
    this.balloonEchoCheckbox = byId("balloonEchoCheckbox");
    this.balloonNote = byId("balloonNote");
    this.balloonPaletteSelect = byId("balloonPalette");
    this.balloonRadiusRow = byId("balloonRadiusRow");
    this.balloonInflateButton = byId("balloonInflateButton");
    this.balloonTintRow = byId("balloonTintRow");
    this.fogNote = byId("fogNote");
    this.floorSection = byId<HTMLDetailsElement>("floorSection");
    this.floorEnabledCheckbox = byId("floorEnabledCheckbox");
    this.floorEnabledNote = byId("floorEnabledNote");
    this.floorViewHint = byId("floorViewHint");
    this.floorDifferNote = byId("floorDifferNote");
    this.floorStudioNote = byId("floorStudioNote");
    this.floorDependentRows = [
      byId("floorPaletteTieRow"),
      byId("floorPatternRow"),
      byId("floorTileScaleRow"),
      byId("floorEmissionRow"),
    ];
    this.floorPentagridRows = [
      "floorPentagridShift0Row",
      "floorPentagridShift1Row",
      "floorPentagridShift2Row",
      "floorPentagridShift3Row",
      "floorPentagridShift4Row",
      "floorPentagridRotationRow",
      "floorPentagridRuleRow",
      "floorPentagridPaletteRow",
      "floorPentagridGroutRow",
    ].map((id) => byId(id));
    this.flameHighlightPowerRow = byId("flameHighlightPowerRow");
    this.flameHighlightHint = byId("flameHighlightHint");
  }

  bind(handlers: SceneRowsHandlers): void {
    // The shared balloon echo's one "Inflate" command. The app handler reads
    // the active renderer to choose live motion or Flame's restart path.
    this.balloonInflateButton.addEventListener("click", () =>
      handlers.onBalloonInflate(),
    );
  }

  setSolidBalloonAvailable(available: boolean): void {
    this.solidBalloonAvailable = available;
  }

  /** Apply Fog/Tint's exact consumer record from docs/panel-ia.md. Both are
   * authored Scene / Look state and therefore stay visible across renderer
   * changes. The registry answers for the renderer and the Glass scene; what
   * is left here are document predicates beyond its axes: Points' depth style,
   * the authored Balloon flag and Real light.
   *
   * Density and tint split only in Points: Balloon reuses density for its
   * bounded radial horizon, but has its own independent Balloon Tint. */
  syncFog(state: AppState, context: PanelContext): void {
    const applies = resolvePanelApplicability("fog", context);
    const nonFlat = context.dimension === "nonFlat";
    const points = state.renderMode === "points";
    const pointsMainFog =
      !nonFlat &&
      (state.renderStyle === "depthFade" || state.renderStyle === "aerial");
    const realLight = state.renderMode === "surface" && this.host.realLight();
    const mainFog =
      applies.kind === "enabled" && !realLight && (!points || pointsMainFog);
    const balloonHorizon = points && state.balloonEcho;

    this.host.setDisabled("fogSlider", !mainFog && !balloonHorizon);
    this.host.colors().setFogDisabled(!mainFog);
    this.host.setDisabled("fogTintStrength", !mainFog);

    let reason = "";
    if (!mainFog) {
      if (applies.kind === "disabled") {
        // The studio's reason already stands above, beside Background.
        reason = context.glass ? "" : applies.reason;
      } else if (realLight) {
        reason = realLightHasLamps(state.surface.lighting)
          ? FOG_REAL_LAMPS_REASON
          : FOG_REAL_SKY_REASON;
      } else if (nonFlat) {
        reason = balloonHorizon
          ? FOG_FOUR_D_BALLOON_REASON
          : FOG_FOUR_D_DORMANT_REASON;
      } else {
        const style = foglessPointsStyleName(state);
        reason = balloonHorizon
          ? `Fog affects Balloon’s fade horizon; ${style} has no fog pass, and Tint ignores Balloon.`
          : `Fog and Tint are kept for other renderers; ${style} has no depth-fog pass.`;
      }
    }
    this.fogNote.textContent = reason;
    this.fogNote.classList.toggle("hidden", reason === "");
  }

  /** Apply the active consumer's refusal to the one authored presentation.
   * Authored values survive disabled Surface/Solid sessions; palette remains
   * pre-authorable while merely off, and size/tint are dependent detail. */
  syncBalloon(context: PanelContext): void {
    const applicability = resolvePanelApplicability("balloon", context);
    const solidRefused =
      context.renderMode === "solid" && !this.solidBalloonAvailable;
    const refused = applicability.kind === "disabled" || solidRefused;
    const reason = solidRefused
      ? BALLOON_CENTRE_REFUSAL_REASON
      : context.surfaceKind === "sphereInversion"
        ? SPHERE_INVERSION_DORMANT_REASON
        : context.surfaceKind === "sphairahedron"
          ? SPHAIRAHEDRON_DORMANT_REASON
          : applicability.kind === "disabled"
            ? applicability.reason
            : "";
    const showDependent = !refused && this.balloonEchoCheckbox.checked;
    const heldLattice =
      context.renderMode === "points" &&
      this.balloonEchoCheckbox.checked &&
      this.host.landedLatticeCloud();
    // Not disabled: Surface's session refusal asks the user to turn it off.
    const heldSphereInversion =
      context.renderMode === "points" &&
      this.balloonEchoCheckbox.checked &&
      this.host.holdsSubjectScene();
    const pendingReason = heldLattice
      ? "Balloon stays dormant over the earlier lattice cloud until regeneration installs finite or ordinary Points. Use Regenerate if Auto-update is off."
      : heldSphereInversion
        ? "Balloon stays dormant over this subject block's scene: the family has no echo. The setting is kept for other scenes."
        : "";

    this.balloonEchoCheckbox.disabled = refused;
    this.balloonPaletteSelect.disabled = refused;
    this.balloonRadiusRow.classList.toggle("hidden", !showDependent);
    this.balloonTintRow.classList.toggle("hidden", !showDependent);
    this.balloonNote.textContent = reason || pendingReason;
    this.balloonNote.classList.toggle(
      "hidden",
      !refused && !heldLattice && !heldSphereInversion,
    );

    this.host.colors().setRampDisabled("balloon", refused);
  }

  /** The scene floor's one section (state-floor.ts's SceneFloor). It shows among
   * Solid's, Surface's and Glass's own settings and edits the floor all
   * three draw. Surface: only an applicable, enabled Balloon owns the
   * enclosure — the checkbox disables beside the reason and the details
   * collapse, while refused escape/bulb sessions leave Floor fully usable
   * even with the authored Balloon checkbox checked. Solid's Balloon hides
   * the floor renderer-side and never disables the editor. Rounded Glass
   * with studio surroundings shows the floor dormant beside the reason. A
   * pre-join scene whose two saved floors differ says so. Visibility reads
   * the synced controls (updateLabels syncs the scalars from state before
   * reaching this call, and the session-kind setter runs between state
   * changes, where the synced values still are the state's). */
  syncFloor(state: AppState, context: PanelContext): void {
    this.floorsDiffer = sceneFloorsDiffer(state);
    this.refreshFloor(context);
  }

  /** Repaint from the synced controls, between state changes. */
  refreshFloor(context: PanelContext): void {
    const applicability = resolvePanelApplicability("floor", context);
    this.floorSection.classList.toggle(
      "hidden",
      applicability.kind === "hidden",
    );
    const refused = applicability.kind === "disabled";
    const balloonOwnsSurface =
      context.renderMode === "surface" &&
      this.balloonEchoCheckbox.checked &&
      resolvePanelApplicability("balloon", context).kind === "enabled";
    for (const id of SCENE_FLOOR_CONTROL_IDS)
      this.host.setDisabled(id, refused);
    this.floorEnabledCheckbox.disabled = refused || balloonOwnsSurface;
    this.floorEnabledNote.textContent = balloonOwnsSurface
      ? SURFACE_FLOOR_BALLOON_REASON
      : "";
    this.floorEnabledNote.classList.toggle("hidden", !balloonOwnsSurface);
    this.floorStudioNote.textContent = refused ? applicability.reason : "";
    this.floorStudioNote.classList.toggle("hidden", !refused);
    this.floorDifferNote.classList.toggle("hidden", !this.floorsDiffer);
    const hint =
      context.renderMode === "solid"
        ? FLOOR_VIEW_HINTS.solid
        : context.renderMode === "surface"
          ? FLOOR_VIEW_HINTS.surface
          : context.glass === null || refused
            ? ""
            : context.glass.subject === "exact"
              ? FLOOR_VIEW_HINTS.exactGlass
              : FLOOR_VIEW_HINTS.glass;
    this.floorViewHint.textContent = hint;
    this.floorViewHint.classList.toggle("hidden", hint === "");
    const showDependent =
      !balloonOwnsSurface && this.floorEnabledCheckbox.checked;
    for (const row of this.floorDependentRows) {
      row.classList.toggle("hidden", !showDependent);
    }
    const showPentagrid =
      showDependent &&
      this.host.select("floorPatternSelect").value === "pentagrid";
    for (const row of this.floorPentagridRows) {
      row.classList.toggle("hidden", !showPentagrid);
    }
  }

  /** Flame's highlight power is dependent detail of its switch: hidden
   * while the hue-keeping highlight is off (absent in the document). */
  syncFlameHighlight(state: AppState): void {
    const on = state.flame.highlightPower !== undefined;
    this.flameHighlightPowerRow.classList.toggle("hidden", !on);
    this.flameHighlightHint.classList.toggle("hidden", !on);
  }
}
