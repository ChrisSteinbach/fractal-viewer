/**
 * What a gesture on the canvas means to the renderer on screen: which box it
 * may edit, whether it turns the 4D view, and what Space does to the motion.
 * interactions.ts reads the pointer; this answers its questions.
 */
import type { createFlameSession } from "./flame-session";
import type { FourDView } from "../view/four-d-view";
import type { InteractionCallbacks } from "./interactions";
import type { OpenedLink } from "./opened-link";
import type { createSolidSession } from "./solid-session";
import type { AppState } from "./state-model";
import type { SurfaceSession } from "./surface-session";

type Flame = ReturnType<typeof createFlameSession>;
type Solid = ReturnType<typeof createSolidSession>;

export interface CanvasGesturesDeps extends Pick<
  InteractionCallbacks,
  | "selectedTransform"
  | "onTransformChange"
  | "onTransformCommit"
  | "onFourDViewCommit"
  | "onFourDSliceNudge"
  | "onCameraZoom"
> {
  state: () => AppState;
  cloudIs4D: () => boolean;
  flame: Pick<Flame, "nonFlat">;
  solid: Pick<Solid, "nonFlat">;
  surfaceSession: { readonly facts: Pick<SurfaceSession["facts"], "is4D"> };
  surfaceActive: () => boolean;
  roundedGlassActive: () => boolean;
  glassIsNonFlat: () => boolean;
  touchTurnsFourD: () => boolean;
  releaseFourDPoseControl: () => void;
  fourDView: Pick<FourDView, "rotate" | "sliceOn">;
  openedLink: Pick<OpenedLink, "holdsView" | "letGo">;
  autoMotionEnabled: () => boolean;
  setAutoMotionToggle: (on: boolean) => void;
  applyAutoMotionToggle: (on: boolean) => void;
}

export function createCanvasGestures(
  deps: CanvasGesturesDeps,
): InteractionCallbacks {
  const { flame, solid, surfaceSession } = deps;
  const inMode = (mode: AppState["renderMode"]) =>
    deps.state().renderMode === mode;
  const turningGlass = () => deps.roundedGlassActive() && deps.glassIsNonFlat();

  return {
    selectedTransform: deps.selectedTransform,
    frozen: () => inMode("flame"),
    onTransformChange: deps.onTransformChange,
    onTransformCommit: deps.onTransformCommit,
    fourDView: () =>
      deps.cloudIs4D() ||
      flame.nonFlat ||
      solid.nonFlat ||
      surfaceSession.facts.is4D ||
      turningGlass(),
    touchTurnsFourD: () => inMode("glass") && deps.touchTurnsFourD(),
    onFourDRotate: ({ xw, yw, zw }) => {
      const acceptsRotor =
        inMode("points") ||
        (inMode("flame") && flame.nonFlat) ||
        (inMode("solid") && solid.nonFlat) ||
        (deps.surfaceActive() && surfaceSession.facts.is4D) ||
        turningGlass();
      if (!acceptsRotor) return;
      // Grabbing the rotor cancels a pose glide / pending pose — the user's
      // hand wins, same as a camera grab cancelling cameraTween.
      deps.releaseFourDPoseControl();
      deps.fourDView.rotate(xw, yw, zw);
      // Points/Surface push next frame; Flame/Solid commit once on settle.
    },
    onFourDViewCommit: deps.onFourDViewCommit,
    // The [ / ] keys' gate: the points-mode cross-section checkbox OR a live
    // 4D surface session, where the slice is intrinsic — the tracer renders
    // the w = w0 slice/slab regardless of the checkbox, the panel shows the
    // slider unconditionally there, and gating on the checkbox alone left the
    // keys dead in the one mode where the slice always means something.
    fourDSliceOn: () =>
      deps.fourDView.sliceOn ||
      flame.nonFlat ||
      solid.nonFlat ||
      surfaceSession.facts.is4D ||
      turningGlass(),
    onFourDSliceNudge: deps.onFourDSliceNudge,
    // Space: the same toggle logic as the panel checkbox — never a bare flag
    // flip — with setAutoMotionToggle standing in for the DOM-side recording
    // the checkbox change listener does before its handler fires (checkbox,
    // row visibility, help-box flag; deliberately NOT the fresh-visit reset
    // methods, which would stomp a chosen speed).
    onToggleAutoMotion: () => {
      // Parked renderers keep the visible browser preference editable even
      // though continuous motion cannot run during their accumulation.
      if (
        !inMode("points") &&
        !deps.surfaceActive() &&
        !inMode("glass") &&
        !(inMode("solid") && !deps.cloudIs4D()) &&
        !flame.nonFlat &&
        !solid.nonFlat
      )
        return;
      if (deps.openedLink.holdsView && deps.autoMotionEnabled()) {
        // Motion is on and only waits: this starts it, the choice stands.
        deps.openedLink.letGo();
        return;
      }
      const on = !deps.autoMotionEnabled();
      deps.setAutoMotionToggle(on);
      deps.applyAutoMotionToggle(on);
    },
    onCameraZoom: deps.onCameraZoom,
  };
}
