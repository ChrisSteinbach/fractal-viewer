/**
 * The View section and the view rows it shares with Points: automatic orbit
 * and tumble, continuous zoom, the saved-view scope, the 4D slice and the
 * four-view layout.
 */
import { fourDColorNeedsAttribute } from "../look/color";
import type { AppState } from "./state-model";
import {
  type PointsAxisProjection,
  type PointsViewLayout,
} from "../points/points-view-layout";
import {
  MENGER_SLAB_REFUSAL,
  SPHERE_INVERSION_SLAB_REFUSAL,
  SPHAIRAHEDRON_SLAB_REFUSAL,
} from "./surface-eligibility-subjects";
import {
  type PanelContext,
  type SurfaceSessionKind,
} from "./panel-applicability";
import {
  enhanceRangeWithNumber,
  type RangeNumberControl,
} from "./range-number-control";

export interface ViewRowsHandlers {
  /** Switch the live Points editing workspace without changing document,
   * selection, generated points, or the authored Current camera. */
  onPointsViewLayout: (layout: PointsViewLayout) => void;
  /** Switch only the fixed X/Y/Z Points panes between perspective and
   * parallel projection; Current remains the authored perspective view. */
  onPointsAxisProjection: (projection: PointsAxisProjection) => void;
  /** The one browser-owned automatic-view-motion choice was changed. In a
   * flat view it drives the camera turntable; in a non-flat view it drives
   * the 4D rotor tumble. */
  onAutoMotionToggle: (checked: boolean) => void;
  /** Continuous zoom is Saved-view camera framing. Surface resolves new
   * analytic detail; sampled renderers retain the stable lens navigation. */
  onContinuousZoomToggle: (checked: boolean) => void;
  /** Restore the ordinary lens and auto-fit the active attractor. */
  onContinuousZoomReset: () => void;
  /** The 3D orbit-speed slider moved: `value` is the rate multiplier (×). */
  onAutoOrbitSpeedInput: (value: number) => void;
  /** The 4D tumble-speed slider moved: `value` is the rate multiplier (×). */
  onFourDTumbleSpeedInput: (value: number) => void;
  /** The 4D soft w-slice was toggled on or off. */
  onFourDSliceToggle: (checked: boolean) => void;
  /** The 4D slice-position slider moved: `value` is the slice center in
   * signed normalized rotated-w units, [-1, 1]. */
  onFourDSliceInput: (value: number) => void;
  /** The slice-position gesture settled. */
  onFourDSliceCommit: () => void;
  /** The 4D slice-thickness slider moved: `value` is the slab's
   * HALF-thickness in the same normalized rotated-w units as
   * {@link onFourDSliceInput}'s center, [0, 0.5]. Surface-only — the row
   * is shown exactly in a live 4D surface session (see
   * `syncViewRows`), whose tracer renders everything within
   * that much of the slice plane instead of the plane alone. */
  onFourDSliceThicknessInput: (value: number) => void;
  /** The slice-relative color option was toggled — recenter the w-ramp
   * color modes' diverging palette on the slice window. Live FourDView state,
   * exactly like the slice toggle/position above; a FourDPose snapshot carries
   * all three as Saved view framing. */
  onFourDSliceRelColorToggle: (checked: boolean) => void;
}

export interface ViewRowsHost {
  panelContext(): PanelContext;
  surfaceSessionKind(): SurfaceSessionKind | null;
}

export class ViewRows {
  private handlers: ViewRowsHandlers | undefined;
  // One stable VIEW section owns the browser's single automatic-motion
  // choice. Its contextual rows explain what that choice drives here: the
  // flat camera turntable or the non-flat rotor tumble. Their speeds remain
  // separate This-session mechanisms; Saved-view camera/rotor framing shares
  // the same home without becoming part of the preference.
  private readonly viewControls: HTMLElement;
  private readonly pointsLayoutRow: HTMLElement;
  private readonly pointsParallelViewsControls: HTMLElement;
  private readonly pointsParallelViewsToggle: HTMLInputElement;
  private readonly pointsParallelViewsNote: HTMLElement;
  private readonly pointsViewGrid: HTMLElement;
  private readonly pointsLayoutButtons: Record<
    PointsViewLayout,
    HTMLButtonElement
  >;
  private pointsViewLayout: PointsViewLayout = "single";
  private pointsAxisProjection: PointsAxisProjection = "perspective";
  private readonly threeDSavedViewScope: HTMLElement;
  private readonly fourDSavedViewScope: HTMLElement;
  private readonly autoMotionToggle: HTMLInputElement;
  private readonly continuousZoomRow: HTMLElement;
  private readonly continuousZoomToggle: HTMLInputElement;
  private readonly continuousZoomUnavailableNote: HTMLElement;
  private readonly continuousZoomControls: HTMLElement;
  private readonly continuousZoomStatus: HTMLOutputElement;
  private readonly continuousZoomResetBtn: HTMLButtonElement;
  private readonly autoOrbitRow: HTMLElement;
  private readonly autoOrbitSpeedSlider: HTMLInputElement;
  private readonly autoOrbitSpeedNumeric: RangeNumberControl;
  private readonly autoOrbitSpeedLabel: HTMLElement;
  // 4D VIEW controls. "4D" is a DERIVED property of the system now (see
  // affine4.ts's systemIsFlat/state-view.ts's systemIsNonFlat) rather than a mode
  // with its own entry/exit button, so only the tumble/slice block remains
  // here; its visibility (and the sub-blocks that hide alongside it — see
  // updateLabels) is a VIEW gate keyed on that same non-flatness, not a
  // separate on/off the user toggles.
  private readonly fourDSliceToggle: HTMLInputElement;
  private readonly fourDSliceToggleRow: HTMLElement;
  private readonly fourDSliceRow: HTMLElement;
  private readonly fourDSliceSlider: HTMLInputElement;
  private readonly fourDSliceNumeric: RangeNumberControl;
  private readonly fourDSliceLabel: HTMLElement;
  // Slice thickness: lives inside fourDSliceRow like the rel-color row
  // below, but with the OPPOSITE surface gate — a slab only means something
  // to the tracer that marches one, so its row shows exactly in a live 4D
  // surface session (see syncViewRows).
  private readonly fourDSliceThicknessRow: HTMLElement;
  private readonly fourDSliceThicknessUnavailableNote: HTMLElement;
  private readonly fourDSliceThicknessSlider: HTMLInputElement;
  private readonly fourDSliceThicknessNumeric: RangeNumberControl;
  private readonly fourDSliceThicknessLabel: HTMLElement;
  // Slice-relative color: lives inside fourDSliceRow (so it hides with the
  // slice), with its own row element hidden for the baked 4D color modes — the
  // remap only touches the w-ramp palettes (see updateLabels).
  private readonly fourDSliceRelColorToggle: HTMLInputElement;
  private readonly fourDSliceRelColorRow: HTMLElement;
  /** True while the panel is showing a LIVE 4D surface session: a non-flat
   * system in Surface mode, where the tracer re-poses the rotor and
   * re-marches the w slice every frame. It changes what the slice block
   * means, so {@link syncViewRows} keys on it — see updateLabels. */
  private fourDSurfaceLive = false;
  /** False while the live 4D surface session cannot take a slab at all,
   * for either of two reasons the row's own tooltip distinguishes: its
   * core has no slab certificate at all (a swirl final lens or a
   * condensation shape — a nonlinear fold set takes the bounded midpoint
   * cover, tiled or not), or it is an ESCAPE-TIME session, whose
   * forward orbit has no branch enumeration to thread a segment through
   * at any fold family. The LATTICE tiling arm refuses the same way (its
   * walls need their own crossing enumeration). Either way the session
   * clamps the slab to 0. The thickness row stays VISIBLE and DISABLES
   * with the reason — a silently vanishing control reads as "impossible,
   * no idea why". Session-scoped, set by the session's plan; true outside
   * such sessions. */
  private fourDSlabAvailable = true;
  private fourDSlabRefusal:
    | "swirl"
    | "tiling"
    | "condensation"
    | "sphereInversion"
    | "menger"
    | "sphairahedron"
    | null = null;
  // Auto-tumble speed: the shared autoMotion preference lives above; this
  // contextual speed is This-session only and never enters FourDPose. The
  // row hides in a live 4D surface session, where ambient motion is parked.
  private readonly fourDTumbleRow: HTMLElement;
  private readonly automaticMotionParkedHint: HTMLElement;
  private readonly fourDTumbleSpeedSlider: HTMLInputElement;
  private readonly fourDTumbleSpeedNumeric: RangeNumberControl;
  private readonly fourDTumbleSpeedLabel: HTMLElement;
  /** Is the projection ACTUALLY tumbling right now (main.ts's
   * `fourDView.tumbleOn`, whose default this matches)? Mirrored here because
   * the canvas help box names the motion and would otherwise claim a tumble
   * that is parked. Deliberately not the checkbox — unlike `sliceOn` (see
   * updateLabels' syncViewRows call), the control is not the truth: a
   * build replay's showcase forces the tumble on for its duration WITHOUT
   * touching the user's control (build-showcase.ts), and the help box
   * describes the canvas, not the panel. Kept in step by
   * {@link setFourDTumbleActive}, {@link resetFourDTumbleSpeed}, and the toggle's
   * own change handler. */
  private fourDTumbleActive = true;
  /** Last dimension reflected by updateLabels, used by the stable View
   * section's contextual row sync. */
  private viewIsNonFlat = false;
  /** True where continuous automatic motion is deliberately parked while
   * manual view gestures remain live (currently Surface, so refinement can
   * settle). The shared preference remains editable for the next live home. */
  private automaticMotionParked = false;
  /** True while automatic motion waits for somebody to move the view a link
   * brought (`opened-link.ts`). */
  private automaticMotionHeld = false;

  constructor(
    private readonly doc: Document,
    byId: <T extends HTMLElement>(id: string) => T,
    private readonly host: ViewRowsHost,
  ) {
    this.viewControls = byId("viewControls");
    this.pointsLayoutRow = byId("pointsLayoutRow");
    this.pointsParallelViewsControls = byId("pointsParallelViewsControls");
    this.pointsParallelViewsToggle = byId("pointsParallelViewsToggle");
    this.pointsParallelViewsNote = byId("pointsParallelViewsNote");
    this.pointsViewGrid = byId("pointsViewGrid");
    this.pointsLayoutButtons = {
      single: byId("pointsSingleViewBtn"),
      four: byId("pointsFourViewBtn"),
    };
    this.threeDSavedViewScope = byId("threeDSavedViewScope");
    this.fourDSavedViewScope = byId("fourDSavedViewScope");
    this.autoMotionToggle = byId("autoMotionToggle");
    this.continuousZoomRow = byId("continuousZoomRow");
    this.continuousZoomToggle = byId("continuousZoomToggle");
    this.continuousZoomUnavailableNote = byId("continuousZoomUnavailableNote");
    this.continuousZoomControls = byId("continuousZoomControls");
    this.continuousZoomStatus = byId("continuousZoomStatus");
    this.continuousZoomResetBtn = byId("continuousZoomResetBtn");
    this.autoOrbitRow = byId("autoOrbitRow");
    this.autoOrbitSpeedSlider = byId("autoOrbitSpeedSlider");
    this.autoOrbitSpeedNumeric = enhanceRangeWithNumber(
      this.autoOrbitSpeedSlider,
      {
        min: 0.1,
        max: 3,
        step: 0.1,
        ariaLabel: "Orbit speed exact value",
        formatValue: (value) => value.toFixed(1),
        onInput: (value, source) => {
          if (source !== "number") return;
          this.autoOrbitSpeedLabel.textContent = `${value.toFixed(1)}×`;
          this.handlers?.onAutoOrbitSpeedInput(value);
        },
      },
    );
    this.autoOrbitSpeedLabel = byId("autoOrbitSpeedLabel");
    this.fourDSliceToggle = byId("fourDSliceToggle");
    this.fourDSliceToggleRow = byId("fourDSliceToggleRow");
    this.fourDSliceRow = byId("fourDSliceRow");
    this.fourDSliceSlider = byId("fourDSliceSlider");
    this.fourDSliceNumeric = enhanceRangeWithNumber(this.fourDSliceSlider, {
      min: -1,
      max: 1,
      step: 0.01,
      ariaLabel: "Slice position exact value",
      formatValue: (value) => value.toFixed(2),
      onInput: (value, source) => {
        if (source !== "number") return;
        this.fourDSliceLabel.textContent = value.toFixed(2);
        this.handlers?.onFourDSliceInput(value);
      },
      onCommit: () => this.handlers?.onFourDSliceCommit(),
    });
    this.fourDSliceLabel = byId("fourDSliceLabel");
    this.fourDSliceThicknessRow = byId("fourDSliceThicknessRow");
    this.fourDSliceThicknessUnavailableNote = byId(
      "fourDSliceThicknessUnavailableNote",
    );
    this.fourDSliceThicknessSlider = byId("fourDSliceThicknessSlider");
    this.fourDSliceThicknessNumeric = enhanceRangeWithNumber(
      this.fourDSliceThicknessSlider,
      {
        min: 0,
        max: 0.5,
        step: 0.01,
        ariaLabel: "Slice thickness exact value",
        formatValue: (value) => value.toFixed(2),
        onInput: (value, source) => {
          if (source !== "number") return;
          this.fourDSliceThicknessLabel.textContent = value.toFixed(2);
          this.handlers?.onFourDSliceThicknessInput(value);
        },
      },
    );
    this.fourDSliceThicknessLabel = byId("fourDSliceThicknessLabel");
    this.fourDSliceRelColorToggle = byId("fourDSliceRelColorToggle");
    this.fourDSliceRelColorRow = byId("fourDSliceRelColorRow");
    this.fourDTumbleRow = byId("fourDTumbleRow");
    this.automaticMotionParkedHint = byId("automaticMotionParkedHint");
    this.fourDTumbleSpeedSlider = byId("fourDTumbleSpeedSlider");
    this.fourDTumbleSpeedNumeric = enhanceRangeWithNumber(
      this.fourDTumbleSpeedSlider,
      {
        min: 0.1,
        max: 3,
        step: 0.1,
        ariaLabel: "Tumble speed exact value",
        formatValue: (value) => value.toFixed(1),
        onInput: (value, source) => {
          if (source !== "number") return;
          this.fourDTumbleSpeedLabel.textContent = `${value.toFixed(1)}×`;
          this.handlers?.onFourDTumbleSpeedInput(value);
        },
      },
    );
    this.fourDTumbleSpeedLabel = byId("fourDTumbleSpeedLabel");
  }

  bind(handlers: ViewRowsHandlers): void {
    this.handlers = handlers;
    for (const layout of ["single", "four"] as const) {
      this.pointsLayoutButtons[layout].addEventListener("click", () => {
        this.setPointsViewLayout(layout);
        handlers.onPointsViewLayout(layout);
      });
    }
    this.pointsParallelViewsToggle.addEventListener("change", () => {
      const projection: PointsAxisProjection = this.pointsParallelViewsToggle
        .checked
        ? "parallel"
        : "perspective";
      this.setPointsAxisProjection(projection);
      handlers.onPointsAxisProjection(projection);
    });
    this.autoMotionToggle.addEventListener("change", () => {
      const on = this.autoMotionToggle.checked;
      // One control owns the browser preference in both dimensions. The
      // contextual speed reveal and help text still describe the mechanism
      // currently visible on canvas.
      this.syncViewRows();
      if (this.viewIsNonFlat && !this.automaticMotionParked) {
        this.fourDTumbleActive = on;
      }
      handlers.onAutoMotionToggle(on);
    });
    this.continuousZoomToggle.addEventListener("change", () => {
      const on = this.continuousZoomToggle.checked;
      this.continuousZoomControls.classList.toggle("hidden", !on);
      this.syncContinuousZoomAvailability();
      handlers.onContinuousZoomToggle(on);
    });
    this.continuousZoomResetBtn.addEventListener("click", () => {
      handlers.onContinuousZoomReset();
    });
    this.autoOrbitSpeedSlider.addEventListener("input", () => {
      const value = Number(this.autoOrbitSpeedSlider.value);
      this.autoOrbitSpeedLabel.textContent = `${value.toFixed(1)}×`;
      handlers.onAutoOrbitSpeedInput(value);
    });
    this.fourDTumbleSpeedSlider.addEventListener("input", () => {
      const value = Number(this.fourDTumbleSpeedSlider.value);
      this.fourDTumbleSpeedLabel.textContent = `${value.toFixed(1)}×`;
      handlers.onFourDTumbleSpeedInput(value);
    });
    this.fourDSliceToggle.addEventListener("change", () => {
      const on = this.fourDSliceToggle.checked;
      // The position slider only means anything while the slice is on — a
      // pure view reveal, so the UI owns it. Slice state never enters AppState,
      // though a FourDPose snapshot carries it as Saved view framing.
      this.syncViewRows();
      handlers.onFourDSliceToggle(on);
    });
    this.fourDSliceSlider.addEventListener("input", () => {
      const value = Number(this.fourDSliceSlider.value);
      this.fourDSliceLabel.textContent = value.toFixed(2);
      handlers.onFourDSliceInput(value);
    });
    this.fourDSliceSlider.addEventListener("change", () => {
      handlers.onFourDSliceCommit();
    });
    this.fourDSliceThicknessSlider.addEventListener("input", () => {
      const value = Number(this.fourDSliceThicknessSlider.value);
      this.fourDSliceThicknessLabel.textContent = value.toFixed(2);
      handlers.onFourDSliceThicknessInput(value);
    });
    this.fourDSliceRelColorToggle.addEventListener("change", () =>
      handlers.onFourDSliceRelColorToggle(
        this.fourDSliceRelColorToggle.checked,
      ),
    );
  }

  /** What the help box reads from the view. */
  get helpView(): {
    pointsViewLayout: PointsViewLayout;
    pointsAxisProjection: PointsAxisProjection;
    tumbling: boolean;
  } {
    return {
      pointsViewLayout: this.pointsViewLayout,
      pointsAxisProjection: this.pointsAxisProjection,
      tumbling: this.fourDTumbleActive && !this.automaticMotionHeld,
    };
  }

  /** Everything the view rows take from the document and renderer. */
  sync(state: AppState, nonFlat: boolean, glass: PanelContext["glass"]): void {
    this.viewIsNonFlat = nonFlat;
    const rendering = state.renderMode !== "points";
    this.pointsLayoutRow.classList.toggle("hidden", rendering);

    // "4D" is a DERIVED property of the system (see affine4.ts's systemIsFlat
    // via state-view.ts's systemIsNonFlat), NOT a fourth render mode — so this is a
    // VIEW gate, orthogonal to the segmented control above. The presets block,
    // transform list, and editor all STAY VISIBLE and live for a non-flat
    // system exactly as for a flat one — only the controls that are genuinely
    // meaningless while viewing the 4D shader path (color mode/contrast, depth
    // style — neither reaches the 4D projection or its own w-driven coloring;
    // symmetry, by contrast, stays put — the 4D chaos game has a kaleidoscope
    // stage of its own) hide; their 4D look siblings (the 4D Color and
    // depth-fade rows) replace them in the corresponding Color and Depth
    // sections, and the 4D View section's tumble/slice block replaces the 3D
    // View block. All four render
    // modes stay available while non-flat: the flame/solid renders snapshot
    // the entry 4D view and restart on settled manual edits, and the surface
    // tracer poses the 4D attractor live. Flame and Solid accept settled
    // manual rotor/slice edits by restarting their active worker; Surface
    // re-poses and re-marches every frame.
    this.pointsParallelViewsNote.textContent = nonFlat
      ? "When on, X, Y, and Z use parallel views of the projected 4D scene. Current, 4D rotation, and the W slice are unchanged."
      : "When on, X, Y, and Z keep the same size at every depth. Current stays perspective.";
    this.automaticMotionParked =
      state.renderMode === "surface" ||
      state.renderMode === "glass" ||
      (nonFlat &&
        (state.renderMode === "flame" || state.renderMode === "solid"));
    this.automaticMotionParkedHint.textContent =
      state.renderMode === "glass"
        ? "Glass pauses automatic motion for refinement and keeps manual turns live."
        : state.renderMode === "surface"
          ? "Surface pauses automatic motion while rendering settles; your setting resumes in Points or Solid."
          : this.automaticMotionParked
            ? "Automatic motion pauses for this 4D render. Manual 4D turns and W-slice changes restart it."
            : "Paused to keep the view you opened. Move it to start.";
    // A non-flat system in Surface mode is always the 4D tracer: the session
    // routes on this same predicate (surface-eligibility.ts asks it too),
    // ahead of the flat-only escape-time and fold/affine paths.
    // Exact glass runs that same session.
    this.fourDSurfaceLive =
      nonFlat && (state.renderMode === "surface" || glass?.subject === "exact");

    this.syncPointsViewLayout();
    // One stable View section follows every live-camera renderer. Flat Solid
    // keeps its automatic turntable; Surface keeps manual camera/rotor/slice
    // controls but visibly parks continuous motion so refinement can settle.
    // syncContinuousZoomAvailability owns flat Flame's exception so toggling
    // an armed mode off can hide this shell immediately. A non-flat
    // Flame/Solid keeps manual rotor/slice controls through restart-on-settle.
    this.syncViewRows();
    // The slice-relative option only touches the w-ramp palettes, so its row
    // hides under the baked 4D color modes — the same single source of truth
    // (color.ts) the shader's bake-vs-uniform dispatch keys on — and under a
    // live surface session, whose tracer has no w ramp at all (its color
    // sources are by-transform / palette / height / 4D radius / rings /
    // sheets, none of which the remap touches).
    this.fourDSliceRelColorRow.classList.toggle(
      "hidden",
      this.fourDSurfaceLive ||
        state.renderMode === "glass" ||
        fourDColorNeedsAttribute(state.fourDColor),
    );
  }

  /** Reflect the session-only Points workspace choice in its control and
   * inert on-canvas labels. Programmatic boot/mode restores dispatch no DOM
   * event and therefore cannot loop back into the app handler. */
  setPointsViewLayout(layout: PointsViewLayout): void {
    this.pointsViewLayout = layout;
    this.syncPointsViewLayout();
  }

  /** Reflect the session-only fixed-pane projection choice. */
  setPointsAxisProjection(projection: PointsAxisProjection): void {
    this.pointsAxisProjection = projection;
    this.pointsParallelViewsToggle.checked = projection === "parallel";
  }

  private syncPointsViewLayout(): void {
    for (const layout of ["single", "four"] as const) {
      const active = layout === this.pointsViewLayout;
      const button = this.pointsLayoutButtons[layout];
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    }
    const visible =
      this.pointsViewLayout === "four" &&
      this.host.panelContext().renderMode === "points";
    this.pointsViewGrid.classList.toggle("hidden", !visible);
    this.doc.body.classList.toggle("points-four-view", visible);
    this.pointsParallelViewsControls.classList.toggle("hidden", !visible);
  }

  /** Reflect the single browser-owned automatic-motion choice. Used at boot
   * and by the canvas Space key; programmatic writes do not dispatch the DOM
   * change handler or persist the preference themselves. */
  setAutoMotionToggle(on: boolean): void {
    this.autoMotionToggle.checked = on;
    this.syncViewRows();
    if (this.viewIsNonFlat && !this.automaticMotionParked) {
      this.fourDTumbleActive = on;
    }
  }

  /** Whether automatic motion waits for somebody to move the view a link
   * brought. Wording and rows: callers follow with {@link updateLabels}. */
  setMotionHeld(held: boolean): void {
    this.automaticMotionHeld = held;
  }

  /** Mirror a tumble on/off that did NOT come from the panel control — today
   * only the build replay's showcase, which forces the projection to tumble
   * for the replay and puts the prior flag back afterwards without ever
   * touching the user's checkbox (see {@link fourDTumbleActive}).
   * Wording-only: callers refresh the help box with the {@link updateLabels}
   * they already run. */
  setFourDTumbleActive(on: boolean): void {
    this.fourDTumbleActive = on;
  }

  /** Reset only the contextual 4D speed and mirror the mechanism's actual
   * activity for help text. The shared preference checkbox is not reset. */
  resetFourDTumbleSpeed(on: boolean): void {
    this.fourDTumbleSpeedNumeric.setValue(1, { force: true });
    this.fourDTumbleSpeedLabel.textContent = "1.0×";
    this.fourDTumbleActive = on;
  }

  /** Reset only the contextual 3D speed on a fresh flat-view visit. The
   * browser-owned on/off choice is shared with 4D and must survive the
   * dimension transition untouched. */
  resetAutoOrbitSpeed(): void {
    this.autoOrbitSpeedNumeric.setValue(1, { force: true });
    this.autoOrbitSpeedLabel.textContent = "1.0×";
  }

  /** Reset the 4D slice controls to off/centered — called on every 4D entry so
   * a slice left behind by the previous visit never silently applies. The
   * slice-relative color option resets with it: it's slice view state, and the
   * fresh-visit default is the faithful whole-cloud ramp. So does the slab
   * thickness, whose fresh-visit default is the zero-thickness
   * cross-section. */
  resetFourDSlice(): void {
    this.setFourDSlice(false, 0, false, 0);
  }

  /** Reflect a 4D slice state in the panel controls — how a restored
   * document's saved 4D pose, applied to the view out from under the UI
   * (main.ts's applyFourDPose), keeps the panel truthful. The position row
   * shows/hides with the toggle exactly as its change handler does;
   * `thickness` rides along, since a saved pose carries one whether or not
   * the session it lands in is showing that row. */
  setFourDSlice(
    on: boolean,
    center: number,
    relColor: boolean,
    thickness: number,
  ): void {
    this.fourDSliceToggle.checked = on;
    this.syncViewRows();
    this.fourDSliceNumeric.setValue(center, { force: true });
    this.fourDSliceLabel.textContent = center.toFixed(2);
    this.fourDSliceThicknessNumeric.setValue(thickness, { force: true });
    this.fourDSliceThicknessLabel.textContent = thickness.toFixed(2);
    this.fourDSliceRelColorToggle.checked = relColor;
  }

  /**
   * Show or hide the 4D View rows for the mode the panel is in, reading the
   * toggles' own live `checked` state. Normally the position slider rides
   * the W-slice toggle and the speed slider rides the tumble toggle — pure
   * view reveals the UI owns. Neither enters AppState: a FourDPose snapshots
   * slice framing, auto-motion is browser-owned, and speed is session-only.
   *
   * A LIVE 4D surface session has no slice choice to offer. That
   * tracer marches a `w = w0` cross-section unconditionally — `sliceOn`
   * never reaches it (main.ts pushes only `sliceCenter`/`sliceThickness`
   * into `setSurface4View`) — so the toggle would be a lie, while the
   * position slider is the mode's defining parameter and the one control
   * that makes its continuous family of 3D fractals reachable. Hide the
   * toggle, show the slider regardless.
   *
   * The thickness slider is that toggle's exact complement: the
   * slab it widens is a property of the tracer's own distance estimator, so
   * it shows ONLY in a live surface session. The point cloud's slice has a
   * fixed Gaussian width of its own that this control does not touch.
   *
   * The contextual tumble-speed row hides in that session: ambient motion
   * PARKS there — every tick would invalidate the frame and pin the tier
   * scheduler in preview, so the settle could never arm. The one preference
   * checkbox stays visible beside its parked/next-Points disclosure. A view a
   * link brought makes motion wait the same way, wherever it could run.
   */
  private syncViewRows(): void {
    const sliceOn = this.fourDSliceToggle.checked;
    const motionOn = this.autoMotionToggle.checked;
    const motionWaits = this.automaticMotionParked || this.automaticMotionHeld;
    this.syncContinuousZoomAvailability();
    this.threeDSavedViewScope.classList.toggle("hidden", this.viewIsNonFlat);
    this.fourDSavedViewScope.classList.toggle("hidden", !this.viewIsNonFlat);
    this.autoOrbitRow.classList.toggle(
      "hidden",
      this.viewIsNonFlat || motionWaits || !motionOn,
    );
    this.automaticMotionParkedHint.classList.toggle(
      "hidden",
      !this.automaticMotionParked && !(this.automaticMotionHeld && motionOn),
    );
    this.fourDTumbleRow.classList.toggle(
      "hidden",
      !this.viewIsNonFlat || motionWaits || !motionOn,
    );
    this.fourDSliceToggleRow.classList.toggle(
      "hidden",
      !this.viewIsNonFlat ||
        this.fourDSurfaceLive ||
        this.host.panelContext().renderMode === "glass",
    );
    this.fourDSliceRow.classList.toggle(
      "hidden",
      !this.viewIsNonFlat ||
        (!this.fourDSurfaceLive &&
          this.host.panelContext().renderMode !== "glass" &&
          !sliceOn),
    );
    // The thickness row stays VISIBLE in every live 4D surface session
    // and DISABLES with the reason when the session's fold set refuses
    // the slab — a silently vanishing control reads as "impossible, no
    // idea why", where the truth is a per-fold-family soundness rule the
    // user can act on (boxfold keeps the slab).
    this.fourDSliceThicknessRow.classList.toggle(
      "hidden",
      !this.fourDSurfaceLive,
    );
    const slabRefused = this.fourDSurfaceLive && !this.fourDSlabAvailable;
    this.fourDSliceThicknessNumeric.setDisabled(slabRefused);
    if (slabRefused) {
      // The session clamps the slab to 0 whatever the thumb says — show
      // the clamped truth rather than a lying nonzero thumb. (Thickness
      // is session view state; resetFourDSlice zeroes it on every 4D
      // entry anyway, so no user-authored value is being discarded.)
      this.fourDSliceThicknessNumeric.setValue(0, { force: true });
      this.fourDSliceThicknessLabel.textContent = "0.00";
    }
    // TWO SESSIONS REFUSE THE SLAB AND THEY OWE DIFFERENT REASONS, each
    // named by the branch that refused it: a swirl final (its inverse
    // curves the segment with no point cover), a condensation shape (the
    // carried solid's set distance needs its own segment evaluator), and
    // the LATTICE Space tiling arm (its walls need their own crossing
    // enumeration). A 4D escape-time session refuses it at every fold
    // family, because a forward orbit has no branch enumeration at all:
    // the box fold that the IFS descent's cover handles is exactly the one
    // that turns a segment into a bent polyline here. Spherefold/mandelbox
    // IFS sessions no longer appear here at all — their slab is answered
    // by the bounded midpoint cover, a segment-exact fold set under a
    // FINITE group by the wall split, and a nonlinear one by the
    // split-plus-cover composition (each folded piece covered at its own
    // midpoints).
    this.fourDSliceThicknessRow.title = !slabRefused
      ? ""
      : this.fourDSlabRefusal === "swirl"
        ? "A swirl final transform curves a thick slice. Surface currently " +
          "supports its zero-thickness slices."
        : this.fourDSlabRefusal === "sphereInversion"
          ? `Slab thickness is unavailable in a sphere-inversion scene: ${SPHERE_INVERSION_SLAB_REFUSAL}. A zero-thickness slice remains available.`
          : this.fourDSlabRefusal === "menger"
            ? `Slab thickness is unavailable in a Menger-carve scene: ${MENGER_SLAB_REFUSAL}. A zero-thickness slice remains available.`
            : this.fourDSlabRefusal === "sphairahedron"
              ? `Slab thickness is unavailable in a sphairahedron scene: ${SPHAIRAHEDRON_SLAB_REFUSAL}. A zero-thickness slice remains available.`
              : this.fourDSlabRefusal === "condensation"
                ? "Slab thickness is unavailable with a condensation shape: its " +
                  "carried solid needs its own set-distance evaluator for a " +
                  "segment. A zero-thickness slice remains available."
                : this.fourDSlabRefusal === "tiling"
                  ? "Slab thickness is unavailable with lattice Space tiling: its " +
                    "mirror walls need their own segment enumeration. A " +
                    "zero-thickness slice remains available."
                  : this.host.surfaceSessionKind() === "escape"
                    ? "Slab thickness is unavailable in the escape-time render: its " +
                      "orbit runs the maps FORWARD, with no branches to thread a " +
                      "segment through, so a slab has no certificate at any fold " +
                      "family. The IFS surface render keeps it."
                    : "";
    this.fourDSliceThicknessUnavailableNote.textContent =
      this.fourDSliceThicknessRow.title;
    this.fourDSliceThicknessUnavailableNote.classList.toggle(
      "hidden",
      !slabRefused,
    );
  }

  /** Camera motion is frozen in Flame. An already-active saved deep view keeps
   * its toggle enabled there so it can always be exited/reset; a fresh mode
   * cannot be started until the user returns to a live-camera renderer. */
  private syncContinuousZoomAvailability(): void {
    const frozen = this.host.panelContext().renderMode === "flame";
    const active = this.continuousZoomToggle.checked;
    // Flat Flame normally hides its frozen View section, but an armed mode
    // keeps the shell reachable until the user exits or resets it.
    this.viewControls.classList.toggle(
      "hidden",
      frozen && this.host.panelContext().dimension === "flat" && !active,
    );
    this.continuousZoomToggle.disabled = frozen && !active;
    this.continuousZoomRow.title = frozen
      ? active
        ? "Flame freezes the camera; Continuous zoom can still be reset or exited."
        : "Continuous zoom cannot start while Flame freezes the camera."
      : "";
    this.continuousZoomUnavailableNote.classList.toggle("hidden", !frozen);
  }

  /** Reflect Saved-view zoom state and its runtime renderer/detail disclosure.
   * The output is intentionally not aria-live: wheel ticks may be rapid; the
   * app announces only discrete precision/work caps through its toast. */
  setContinuousZoom(enabled: boolean, status: string): void {
    this.continuousZoomToggle.checked = enabled;
    this.continuousZoomControls.classList.toggle("hidden", !enabled);
    if (this.continuousZoomStatus.textContent !== status) {
      this.continuousZoomStatus.textContent = status;
    }
    this.syncContinuousZoomAvailability();
  }

  /** Whether the live 4D surface session can take a slab at all (see
   * {@link fourDSlabAvailable}) — surface-plan.ts derives it from the system's
   * `slabSupported4` (a nonlinear fold set is answered by the bounded
   * midpoint cover, under a finite tiling through the split-plus-cover
   * composition; only swirl/condensation/lattice refuse), and the session
   * resets it to true as it ends. */
  setFourDSlabAvailable(
    available: boolean,
    reason:
      | "swirl"
      | "tiling"
      | "condensation"
      | "sphereInversion"
      | "menger"
      | "sphairahedron"
      | null = null,
  ): void {
    if (
      this.fourDSlabAvailable === available &&
      this.fourDSlabRefusal === reason
    )
      return;
    this.fourDSlabAvailable = available;
    this.fourDSlabRefusal = reason;
    this.syncViewRows();
  }
}
