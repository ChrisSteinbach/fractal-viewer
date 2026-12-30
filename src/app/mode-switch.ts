/**
 * The render-mode segmented control: which segment is active, which are
 * refused and why, and the one-press recovery from a Surface refusal.
 */
import { type RenderMode, RENDER_MODES } from "./state-model";
import type {
  SurfaceEligibilityRecovery,
  SurfaceEligibilityResult,
  SurfaceRouteKind,
} from "./surface-eligibility-types";

export interface ModeSwitchHandlers {
  /**
   * A render-mode segment was clicked: switch which renderer displays the
   * attractor — `"points"` returns to the live explorer, `"flame"` freezes
   * the camera and starts a flame render, `"solid"` starts accumulating the
   * density volume (camera stays live). Fires for the already-active segment
   * too; the app treats that as a no-op.
   */
  onRenderMode: (mode: RenderMode) => void;
}

export interface ModeSwitchHost {
  select(id: string): HTMLSelectElement;
  input(id: string): HTMLInputElement | HTMLSelectElement;
  toast(message: string): void;
  /** The Surface verdict changed; a live transform editor re-reads it. */
  eligibilityChanged(): void;
}

export class ModeSwitch {
  /** The render-mode segmented control's three buttons, keyed by the mode
   * each one switches to — the single entry/exit surface that replaced the
   * flame/solid modal islands' four separate buttons. */
  private readonly modeButtons: Record<RenderMode, HTMLButtonElement>;
  /** Gate-level escape hatch shown only when the analyzer says disabling the
   * authored trap geometry resolves the refusal. Never part of the contextual
   * Surface inspector sections. */
  private readonly surfaceEligibilityRecoveryBtn: HTMLButtonElement;
  /** Full DOCUMENT-derived Surface gate result, pushed on every eligibility
   * refresh. The shared transform editor needs all three axes: `status` and
   * `note` disable with the exact full refusal, while `kind` distinguishes an
   * IFS map material from the head-only forward routes. This is deliberately
   * not {@link surfaceSessionKind}: selection and authoring stay reachable
   * before, during, and after a renderer session, and describe what the next
   * Surface entry can consume even while another renderer is active. */
  private surfaceEligibility: SurfaceEligibilityResult = {
    status: "eligible",
    note: null,
    kind: null,
  };

  constructor(
    byId: <T extends HTMLElement>(id: string) => T,
    private readonly host: ModeSwitchHost,
  ) {
    this.modeButtons = {
      points: byId("modePointsBtn"),
      flame: byId("modeFlameBtn"),
      solid: byId("modeSolidBtn"),
      surface: byId("modeSurfaceBtn"),
      glass: byId("modeGlassBtn"),
    };
    this.surfaceEligibilityRecoveryBtn = byId("surfaceEligibilityRecoveryBtn");
  }

  /** The last Surface verdict, which the transform editor also discloses. */
  get eligibility(): ModeSwitch["surfaceEligibility"] {
    return this.surfaceEligibility;
  }

  bind(handlers: ModeSwitchHandlers): void {
    // Recovery uses the SAME table-driven control path as a manual edit, so
    // reducer, undo/save, eligibility refresh and renderer effects cannot
    // drift. The app handler runs synchronously; once it re-enables Surface,
    // hand focus to the action's destination.
    this.surfaceEligibilityRecoveryBtn.addEventListener("click", () => {
      if (this.surfaceEligibility.recovery === "includeCondensationRoot") {
        const input = this.host.select("surfaceCondensationBandMode");
        input.value = "root";
        input.dispatchEvent(new Event("change", { bubbles: true }));
      } else if (
        this.surfaceEligibility.recovery === "disableShapeTrapGeometry"
      ) {
        const input = this.host.input("surfaceTrapGeometryCheckbox");
        if (!(input instanceof HTMLInputElement)) {
          throw new Error("Surface trap Geometry is not a checkbox");
        }
        if (input.checked) input.click();
      }
      this.modeButtons.surface.focus();
    });
    for (const mode of RENDER_MODES) {
      this.modeButtons[mode].addEventListener("click", () =>
        handlers.onRenderMode(mode),
      );
    }
    // The adjacent live-region note is the modality-independent refusal path.
    // A disabled segment still swallows clicks, while pointer events ARE
    // dispatched for disabled form controls, so touch also gets a transient
    // toast as a supplement to the persistent note and hover tooltip.
    this.modeButtons.surface.addEventListener("pointerdown", () => {
      const surface = this.modeButtons.surface;
      if (surface.disabled && surface.title) this.host.toast(surface.title);
    });
  }

  sync(renderMode: RenderMode): void {
    // The render-mode segmented control is the panel's one fixed switch
    // between the three sibling renderers; each mode's own params show
    // beneath it. Reflect the active segment…
    for (const mode of RENDER_MODES) {
      const active = renderMode === mode;
      this.modeButtons[mode].classList.toggle("active", active);
      this.modeButtons[mode].setAttribute("aria-pressed", String(active));
    }
  }

  /**
   * Reflect a subject families' composite Flame/Solid refusal —
   * `surface-eligibility-subjects.ts`'s `subjectRenderModeRefusal`, the first
   * subject family in the derivation's order that refuses the mode: a
   * non-null note disables both mode buttons and rides their `title`
   * tooltips; `null` restores the default affordance. ONE writer for the
   * SHARED buttons: the per-family setters used to each write them, and
   * the last writer's null note re-enabled what the first family's refusal
   * had disabled (the si gate's toast phase caught it). A block arriving
   * under a live Flame/Solid session is main.ts's toast, not panel copy.
   */
  setSubjectModeRefusal(note: string | null): void {
    const { flame, solid } = this.modeButtons;
    flame.disabled = note !== null;
    solid.disabled = note !== null;
    flame.title = note ?? "Fractal-flame exposure of the current view";
    solid.title =
      note ?? "Sampled voxel-density Solid; distinct from analytic Surface";
  }

  /**
   * Reflect the surface render's marchability (from `analyzeSurfaceSystem` +
   * the uniform-array cap): `ineligible` disables the mode button and rides
   * its complete reason on the button's own title tooltip; `degraded` keeps
   * it enabled with the analyzer's exact detail on the tooltip before entry
   * (which may describe an alternate valid object, not merely reduced
   * fidelity); `eligible` restores the default affordance. The strip between
   * the mode switch and Undo/Redo carries no prose (the owner's red line);
   * a refused door's toast (main.ts) names the reason for touch. main.ts
   * recomputes this on every document change, including drag ticks, so the
   * equality-guarded title never chatters when its text is unchanged.
   */
  setSurfaceEligibility(
    status: "eligible" | "degraded" | "ineligible",
    detail: string | null,
    kind: SurfaceRouteKind | null = null,
    recovery: SurfaceEligibilityRecovery | null = null,
  ): void {
    const button = this.modeButtons.surface;
    const blocked = status === "ineligible";
    const refusal = `Surface render unavailable: ${detail ?? "not marchable"}`;
    const tooltip = blocked
      ? refusal
      : status === "degraded" && detail
        ? detail
        : "Sphere-traced surface of the attractor";
    button.disabled = blocked;
    if (button.title !== tooltip) button.title = tooltip;
    this.surfaceEligibilityRecoveryBtn.classList.toggle(
      "hidden",
      !blocked || recovery === null,
    );
    this.surfaceEligibilityRecoveryBtn.textContent =
      recovery === "includeCondensationRoot"
        ? "Use root shapes"
        : "Turn trap geometry off";
    this.surfaceEligibilityRecoveryBtn.title = refusal;
    // The full verdict reaches the shared transform editor: re-applied to a
    // live editor here because the gate refresh runs AFTER the editor build
    // on every refresh path. Store it rather than only its route so a later
    // editor rebuild cannot lose an ineligibility reason.
    this.surfaceEligibility = { status, note: detail, kind };
    if (recovery !== null) this.surfaceEligibility.recovery = recovery;
    this.host.eligibilityChanged();
  }
}
