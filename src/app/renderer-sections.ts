/**
 * What each renderer shows of the panel: its own sections, quality controls
 * and status block, and which section of the accordion stays open.
 */
import type { AppState, RenderMode } from "./state-model";
import {
  resolvePanelApplicability,
  type PanelContext,
} from "./panel-applicability";

export class RendererSections {
  /** Renderer-contextual top-level sections whose current behavior is
   * mode-specific. Shared authoring sections such as Transforms and Symmetry
   * deliberately stay out of these lists so their open editor survives
   * renderer changes.
   * All are direct siblings in index.html's one #panelSections strip: each
   * section, rather than a layout wrapper, owns its visibility. This preserves
   * the pre-migration control placement while the panel-ia work rehomes
   * features by conceptual family. */
  private readonly pointsSections: readonly HTMLDetailsElement[];
  private readonly flameSections: readonly HTMLDetailsElement[];
  private readonly solidSections: readonly HTMLDetailsElement[];
  /** Shape copies need an emitter on an IFS route. */
  private readonly surfaceCondensationSection: HTMLDetailsElement;
  /** Condensation level-band detail, visible only for an emitter-backed IFS
   * Surface session whose Shape copies section is applicable. */
  private readonly surfaceCondensationCustom: HTMLElement;
  // The render-mode blocks that are NOT part of any accordion section. They
  // sit above ALL the sections in index.html: floating content wedged between
  // two collapsed headers reads as the open content of the header above it.
  // Undo/Redo is also in that fixed strip, but needs no reference here because
  // it remains available in every mode, matching the always-live shortcuts.
  private readonly flameStatus: HTMLElement;
  private readonly solidStatus: HTMLElement;
  // The surface render's mode-gated status block contains its trace progress
  // (see setSurfaceProgress). The document-derived eligibility verdict rides
  // the mode button's own title tooltip: the strip between the mode switch
  // and Undo/Redo carries no prose (the owner's red line).
  private readonly surfaceStatus: HTMLElement;
  private readonly lightMarkersRow: HTMLElement;
  /** One stable Quality accordion with one contextual control group per
   * renderer. The section itself never moves or closes on a mode switch. */
  private readonly rendererQualityControls: Record<
    Exclude<RenderMode, "glass">,
    HTMLElement
  >;
  /** Adaptive resolution currently has implementations in Points and Solid. */
  private readonly adaptiveResolutionRow: HTMLElement;
  /** Per-mode fallback for the accordion when the previously open section is
   * no longer applicable after a renderer switch. A still-visible open
   * section wins and survives the switch; otherwise this restores the mode's
   * last contextual choice/default. `""` = the user deliberately collapsed
   * everything in that mode. Session-only, like `renderMode` itself. */
  private readonly openSectionByMode: Record<RenderMode, string> = {
    points: "presetSection",
    flame: "flameToneSection",
    solid: "solidColorSection",
    surface: "surfaceColorSection",
    glass: "glassSection",
  };
  /** The render mode {@link updateLabels} last saw — its change is what
   * triggers the accordion restore above. */
  private sectionMode: RenderMode = "points";
  private readonly surfaceColorSection: HTMLElement;

  constructor(
    private readonly doc: Document,
    byId: <T extends HTMLElement>(id: string) => T,
    private readonly panel: HTMLElement,
  ) {
    this.pointsSections = [
      byId<HTMLDetailsElement>("cloudSection"),
      byId<HTMLDetailsElement>("colorSection"),
      byId<HTMLDetailsElement>("pointsDepthSection"),
    ];
    this.flameSections = [
      byId<HTMLDetailsElement>("flameToneSection"),
      byId<HTMLDetailsElement>("flameBlurSection"),
    ];
    this.solidSections = [
      byId<HTMLDetailsElement>("solidColorSection"),
      byId<HTMLDetailsElement>("solidSurfaceSection"),
      byId<HTMLDetailsElement>("solidLightingSection"),
    ];
    this.surfaceCondensationSection = byId<HTMLDetailsElement>(
      "surfaceCondensationSection",
    );
    this.surfaceCondensationCustom = byId("surfaceCondensationCustom");
    this.flameStatus = byId("flameStatus");
    this.solidStatus = byId("solidStatus");
    this.surfaceStatus = byId("surfaceStatus");
    this.lightMarkersRow = byId("lightMarkersRow");
    this.rendererQualityControls = {
      points: byId("pointsQualityControls"),
      flame: byId("flameQualityControls"),
      solid: byId("solidQualityControls"),
      surface: byId("surfaceQualityControls"),
    };
    this.adaptiveResolutionRow = byId("adaptiveResolutionRow");
    this.surfaceColorSection = byId("surfaceColorSection");
    // Panel accordion: the sections are exclusive-open <details
    // name="panel-section"> groups, so the browser owns which one is open
    // (plus the keyboard/AT semantics). Ui adds just two things on top: the
    // per-render-mode memory of the open section (recorded here, restored in
    // updateLabels), and a scroll re-anchor, because when the section that
    // just auto-closed sat ABOVE the tapped one, the collapse shifts the
    // tapped summary up — on a phone, clean out of view.
    for (const section of Array.from(
      this.panel.querySelectorAll<HTMLDetailsElement>("details.panel-section"),
    )) {
      section.addEventListener("toggle", () => {
        if (!section.open) {
          // A deliberate collapse (nothing left open) clears the mode's
          // memory; the auto-close half of an exclusive switch does not,
          // because the newly-opened section is already open in the DOM by
          // the time either element's toggle event fires. Nor does an
          // applicability close: updateLabels leaves .hidden on the section,
          // preserving its contextual memory for when that mode returns.
          if (
            !section.classList.contains("hidden") &&
            this.openSectionByMode[this.sectionMode] === section.id &&
            !this.panel.querySelector("details.panel-section[open]")
          ) {
            this.openSectionByMode[this.sectionMode] = "";
          }
          return;
        }
        this.openSectionByMode[this.sectionMode] = section.id;
        const summary = section.querySelector("summary");
        // jsdom implements neither requestAnimationFrame (without
        // pretendToBeVisual) nor scrollIntoView — and this is polish, not
        // correctness, so skip it quietly where it's unavailable.
        if (typeof summary?.scrollIntoView !== "function") return;
        this.doc.defaultView?.requestAnimationFrame?.(() => {
          // Re-anchor only while the panel is actually on screen. This
          // toggle also fires for PROGRAMMATIC opens — updateLabels'
          // per-mode accordion restore — which the drift show triggers on
          // every flame/solid leg with the panel closed, i.e. parked
          // off-screen at translateX(100%). scrollIntoView would then ask
          // the browser to reveal an off-screen-right element, and phone
          // browsers oblige by panning the viewport toward it (~86vw, the
          // panel's mobile width) — shoving the whole app off-screen until
          // a reload. A tap on a summary, the case this anchor exists for,
          // can only ever happen with the panel open. Checked at rAF time,
          // not toggle time: the panel could close in between.
          if (!this.panel.classList.contains("open")) return;
          summary.scrollIntoView({ block: "nearest" });
        });
      });
    }
  }

  sync(state: AppState, panelContext: PanelContext): void {
    const rendering = state.renderMode !== "points";
    for (const section of this.pointsSections) {
      section.classList.toggle("hidden", rendering);
    }
    for (const section of this.flameSections) {
      section.classList.toggle("hidden", state.renderMode !== "flame");
    }
    for (const section of this.solidSections) {
      section.classList.toggle("hidden", state.renderMode !== "solid");
    }
    // Glass has Surface's group, with samples of its own for the rounded skin.
    const quality = state.renderMode === "glass" ? "surface" : state.renderMode;
    for (const [mode, controls] of Object.entries(
      this.rendererQualityControls,
    )) {
      controls.classList.toggle("hidden", mode !== quality);
    }
    this.adaptiveResolutionRow.classList.toggle(
      "hidden",
      state.renderMode !== "points" && state.renderMode !== "solid",
    );
    this.surfaceColorSection.classList.toggle(
      "hidden",
      resolvePanelApplicability("surfaceColor", panelContext).kind !==
        "enabled",
    );
    // View / Device, browser lifetime: only Surface and Solid read it. Points
    // shows its guides while the Lighting section is open; Flame is unlit.
    this.lightMarkersRow.classList.toggle(
      "hidden",
      state.renderMode !== "surface" && state.renderMode !== "solid",
    );
    const condensationApplicability = resolvePanelApplicability(
      "surfaceCondensation",
      panelContext,
    );
    const condensationLive =
      condensationApplicability.kind === "enabled" &&
      state.transforms.some(
        (transform) =>
          (transform.weight ?? 1) > 0 && transform.emitter !== undefined,
      );
    this.surfaceCondensationSection.classList.toggle(
      "hidden",
      !condensationLive,
    );
    this.surfaceCondensationCustom.classList.toggle(
      "hidden",
      !condensationLive ||
        state.condensationDepthBand?.maxDepth === 0 ||
        state.condensationDepthBand === undefined,
    );
    // …including each render's status block above the accordion. Undo/Redo
    // remains visible in the shared strip because both the buttons and their
    // keyboard shortcuts time-travel the document in every mode.
    this.flameStatus.classList.toggle("hidden", state.renderMode !== "flame");
    this.solidStatus.classList.toggle("hidden", state.renderMode !== "solid");
    this.surfaceStatus.classList.toggle(
      "hidden",
      state.renderMode !== "surface",
    );
  }

  /** Run after every section's own gate: close what is hidden, and restore
   * the destination mode's section when the renderer changes. */
  settle(renderMode: RenderMode): void {
    // Accordion applicability/restore runs after every section-level gate
    // above. Close anything now hidden, even when applicability changed
    // without a mode switch; a hidden section must never remain open. On a
    // mode switch, an open section that remains visible survives — sharedness
    // is derived from current applicability, not a hardcoded family/id list.
    // Only when none survives do we restore the destination mode's remembered
    // contextual section/default (see openSectionByMode). A remembered `""`
    // leaves the destination deliberately all-collapsed.
    const openSections = Array.from(
      this.panel.querySelectorAll<HTMLDetailsElement>(
        "details.panel-section[open]",
      ),
    );
    const stillApplicable = openSections.find(
      (section) => !section.classList.contains("hidden"),
    );
    for (const open of openSections) {
      if (open.classList.contains("hidden")) open.open = false;
    }

    if (renderMode !== this.sectionMode) {
      this.sectionMode = renderMode;
      if (stillApplicable) {
        // It is now the destination mode's active section too. Recording it
        // keeps a later deliberate collapse meaningful: collapsed-all must
        // clear this mode instead of resurrecting its older fallback.
        this.openSectionByMode[renderMode] = stillApplicable.id;
      } else {
        const remembered = this.openSectionByMode[renderMode];
        const target = remembered ? this.doc.getElementById(remembered) : null;
        if (
          target instanceof HTMLDetailsElement &&
          !target.classList.contains("hidden")
        ) {
          target.open = true;
        }
      }
    }
  }
}
