/** Watch the displayed cloud grow in generation order. Everything this
 * changes is temporary, including the motion of the view that started it. */
import { BuildReplay, SPOTLIGHT_DIM } from "./build-replay";
import type { FractalScene } from "./scene";
import type { Ui } from "./ui";
import type { AppState } from "./state-model";
import {
  cloudColorSlots,
  type CloudResult3D,
  type CloudResult4D,
} from "../points/cloud-worker-core";
import { buildColors, buildColors4, dimColorsExcept } from "../look/color";
import { resolvePalette } from "../look/palette";
export function createBuildShowcase(app: {
  now: () => number;
  state: () => AppState;
  scene: Pick<
    FractalScene,
    | "setDrawCount"
    | "setReplayCursor"
    | "setGuideHighlight"
    | "setColors"
    | "setFourDColorSource"
  >;
  ui: Pick<
    Ui,
    | "setReplayCaption"
    | "setPointCount"
    | "setFourDTumbleActive"
    | "setReplayShowcaseLegend"
    | "updateLabels"
    | "setReplayPointCount"
    | "flashToast"
    | "closeAbout"
  >;
  fourDView: { tumbleOn: boolean };
  fourD: () => boolean;
  cloud3: () => CloudResult3D | null;
  cloud4: () => CloudResult4D | null;
  tilingMatches: () => boolean;
  orbitOn: () => boolean;
  orbit: (on: boolean) => void;
  panel: (open: boolean) => void;
  wide: () => boolean;
  points: () => void;
  stopShows: (opts: { notify: boolean }) => void;
  snapMorph: () => void;
  prefersReducedMotion: () => boolean;
  refreshGuides: () => void;
  applyFourDColor: () => void;
  recolor: () => void;
}) {
  const {
    scene,
    ui,
    fourDView,
    stopShows,
    snapMorph,
    prefersReducedMotion,
    applyFourDColor,
    recolor,
  } = app;
  const cloud = () => (app.fourD() ? app.cloud4() : app.cloud3());
  // The "Watch it build" replay: reveals the displayed cloud in
  // chaos-game generation order — the buffers arrive in exactly the order
  // the orbit plotted them — so the app can SHOW what the About dialog
  // explains: one point hopping between random transforms, its landings
  // accreting into the attractor. Session-only view state (never in
  // AppState/undo, like the tumble); animate()'s explorer branch polls it
  // once per frame. Deliberately not gated on prefers-reduced-motion: it
  // only ever plays as the direct result of a "▶ Watch it build" click, and
  // an explicitly requested animation is exactly the motion that setting
  // preserves.
  const buildReplay = new BuildReplay(app.now);
  // The narration line the replay pill currently shows, so the per-frame
  // poll touches the DOM only when the phase actually flips — and doubles as
  // the "display is still dirty" flag after the replay goes idle on its own.
  let replayCaption: string | null = null;
  // The map index whose spotlight colors are currently painted over the point
  // buffer, or null while the cloud wears its ordinary colors. Compared
  // against the frame's `spotlight` each poll so the color re-bake runs once
  // per step, not once per frame; endReplayDisplay reads it to know a repaint
  // is owed even when the showcase's own color override never armed (the
  // user's mode already was "transform").
  let replaySpotlight: number | null = null;
  // Whether the panel was open the moment "Watch it build" closed it, so
  // endReplayDisplay can restore it once the replay ends — null while no
  // replay's close is pending restoration. Set once, in onWatchBuild, right
  // before the panel is forced shut; consumed (and reset to null) the first
  // time endReplayDisplay runs afterward, whichever of natural completion or
  // cancellation gets there first.
  let panelOpenBeforeReplay: boolean | null = null;
  // The replay's showcase overrides: while a replay plays, the display
  // presents its most didactic view regardless of the user's current settings
  // — by-transform coloring (each landing's parent map is legible), guide
  // boxes visible (the point visibly hops BETWEEN the transforms), and the
  // view's automatic motion running (auto-orbit in 3D, tumble in 4D; not
  // forced under reduced motion — unlike the replay itself, ambient spin is
  // not what the click asked for). Armed by onWatchBuild, disarmed exactly
  // once in endReplayDisplay, panelOpenBeforeReplay's lifecycle exactly.
  //
  // DISPLAY-LAYER ONLY, like the replay: AppState.colorMode/fourDColor/
  // showGuides are never touched — recolor()/applyFourDColor()/guides.ts
  // fold this flag into what they derive instead — so undo
  // snapshots, the debounced save, share links, and the pagehide flush can
  // never capture the temporary values, by construction. The motion flags
  // (autoOrbitOn / fourDView.tumbleOn) ARE session state, so their priors are
  // remembered here; the sticky user choice stays untouched — a showcase is a
  // programmatic write, not a user toggle.
  let replayShowcase: {
    /** Bake by-transform colors while set (skipped — and no re-bake owed —
     * when the user's own mode already was "transform"). */
    color: boolean;
    /** Prior motion flag to restore: autoOrbitOn (3D) or fourDView.tumbleOn
     * (4D); null = motion left untouched (reduced motion). */
    motionWasOn: boolean | null;
    /** Which view armed the showcase. Frozen: a flatness flip only ever
     * arrives with a landing generation, which cancels the replay first. */
    fourD: boolean;
  } | null = null;

  // Restore the normal display after a replay: full cloud, no cursor, no
  // caption, true point count. Reads lastResult/fourDResult for the count —
  // a replay can only have started over an arrived cloud, so one exists.
  function endReplayDisplay(): void {
    scene.setDrawCount(null);
    scene.setReplayCursor(null);
    scene.setGuideHighlight(null);
    ui.setReplayCaption(null);
    replayCaption = null;
    // The spotlight phase paints dimmed colors straight over the point
    // buffer; if one was showing, a repaint is owed below even when the
    // showcase's color override never armed (the user's own mode already was
    // "transform", so `showcase.color` alone wouldn't re-bake).
    const spotlightWasShowing = replaySpotlight !== null;
    replaySpotlight = null;
    const result = cloud();
    if (result) {
      ui.setPointCount(result.count, result.pointTiling, app.tilingMatches());
    }
    // Disarm the showcase overrides: put the motion flag back and
    // re-derive guides/colors from the (never-touched) document. Cleared
    // BEFORE the refreshers run so they fold the user's own settings again.
    if (replayShowcase !== null) {
      const showcase = replayShowcase;
      replayShowcase = null;
      if (showcase.motionWasOn !== null) {
        if (showcase.fourD) {
          fourDView.tumbleOn = showcase.motionWasOn;
          // Put the help box's motion wording back with it — the
          // showcase forced it on without the user's checkbox knowing.
          ui.setFourDTumbleActive(showcase.motionWasOn);
        } else app.orbit(showcase.motionWasOn);
      }
      app.refreshGuides();
      if (showcase.color || spotlightWasShowing) {
        if (showcase.fourD) applyFourDColor();
        else recolor();
      }
      ui.setReplayShowcaseLegend(false);
      ui.updateLabels(app.state());
    }
    // Reopen the panel "Watch it build" closed to clear the stage — but only
    // above the mobile breakpoint, where the panel is the primary always-open
    // surface; a phone genuinely wants it gone over the small canvas, so it
    // stays closed there even once the replay ends. Covers BOTH exits:
    // natural completion (this runs from animate()'s own idle transition) and
    // cancellation (a regeneration landing, or a render-mode switch, both via
    // cancelReplay) — endReplayDisplay is the one chokepoint all three
    // already share.
    if (panelOpenBeforeReplay !== null) {
      if (app.wide()) {
        app.panel(panelOpenBeforeReplay);
        ui.updateLabels(app.state());
      }
      panelOpenBeforeReplay = null;
    }
  }

  // Stop any replay and clean the display. Safe to call when idle; the
  // caption check covers the one-frame window where the replay has already
  // gone idle by itself but animate() hasn't cleaned up yet (e.g. a render-
  // mode switch landing in that same frame).
  function cancelReplay(): void {
    if (!buildReplay.active && replayCaption === null) return;
    buildReplay.cancel();
    endReplayDisplay();
  }
  // Paint the replay's spotlight step: by-transform colors with every map
  // EXCEPT `spotlight` dimmed to a ghost, so that one map's landings — a
  // shrunken copy of the whole attractor — read alone. Bakes "transform" mode
  // explicitly rather than through recolor()'s showcase fold: the fold is a
  // no-op override when the user's own mode already is "transform", but the
  // spotlight's dim must apply either way. `null` restores the showcase's
  // ordinary colors (the showcase refreshers, which are what the natural
  // spotlight→done transition wears into the finale). Display-layer only,
  // like everything else the replay touches: the baked buffer goes straight
  // to the scene, never through AppState.
  function applyReplaySpotlight(spotlight: number | null): void {
    replaySpotlight = spotlight;
    if (spotlight === null) {
      if (app.fourD()) applyFourDColor();
      else recolor();
      return;
    }
    if (app.fourD()) {
      const fourDResult = app.cloud4();
      if (!fourDResult) return;
      scene.setFourDColorSource({
        colors: dimColorsExcept(
          buildColors4(
            fourDResult,
            cloudColorSlots(fourDResult, app.state().transforms).length,
            "transform",
            resolvePalette(
              app.state().rampPaletteId,
              app.state().customPalette,
            ),
            cloudColorSlots(fourDResult, app.state().transforms).map(
              (t) => t.colorIndex,
            ),
            1,
            undefined,
            fourDResult.canonicalColorSource,
          ),
          fourDResult.transformIndices,
          fourDResult.count,
          spotlight,
          SPOTLIGHT_DIM,
        ),
      });
    } else {
      const lastResult = app.cloud3();
      if (!lastResult) return;
      scene.setColors(
        dimColorsExcept(
          buildColors(
            lastResult,
            cloudColorSlots(lastResult, app.state().transforms),
            "transform",
            app.state().colorGamma,
            resolvePalette(
              app.state().rampPaletteId,
              app.state().customPalette,
            ),
            app.state().positionAxisColors,
            lastResult.canonicalColorSource,
          ),
          lastResult.transformIndices,
          lastResult.count,
          spotlight,
          SPOTLIGHT_DIM,
        ),
      );
    }
  }

  // The base map whose landing the replay's hop cursor is sitting on, read
  // off the displayed result's per-point transformIndices — base-map indexed
  // on both paths (each folds its kaleidoscope copies back to their base
  // map), exactly like by-transform coloring, so the index lines up with the
  // guide boxes. Null when the buffer isn't there to ask (a replay can only
  // have started over an arrived cloud, but the poll shares frames with
  // landings — stay defensive, not clever).
  function replayLandingMap(cursor: number | null): number | null {
    if (cursor === null) return null;
    const indices = cloud()?.transformIndices;
    return indices?.[cursor] ?? null;
  }

  function motionChosen(checked: boolean): void {
    // A build replay may be temporarily forcing the active mechanism on. A
    // user choice made during that override becomes the value restored at the
    // end, while the finite showcase remains explicit and uninterrupted.
    if (replayShowcase !== null && replayShowcase.motionWasOn !== null) {
      replayShowcase.motionWasOn = checked;
      if (replayShowcase.fourD) {
        fourDView.tumbleOn = true;
        ui.setFourDTumbleActive(true);
      } else {
        app.orbit(true);
      }
    }
  }
  function watch(): void {
    // The replay reveals the chaos game's generation order. A
    // sphere-inversion cloud is an independent boundary sample with no
    // order to reveal, so the replay is refused rather than faked.
    if (app.state().sphereInversion) {
      ui.flashToast(
        "Watch it build replays the chaos game; a sphere-inversion scene is sampled, not iterated",
      );
      return;
    }
    app.points();
    // A replay and the drift show can't share the stage: a drift leg's
    // regeneration would kill the replay a few seconds in. Notify:
    // "Watch it build" is its own action, not the drift control — the
    // drift show ending is a side effect the user didn't ask for, as with an
    // edit, a step back in time or a scene loaded.
    stopShows({ notify: true });
    // Snap any in-flight morph before replaying: the replay reveals the
    // displayed buffer, which should be the settled target, not a mid-morph
    // intermediate. (Morph landings cancel a replay naturally via
    // applyCloudResult, so an unsnapped morph would kill the replay a frame
    // in anyway.)
    snapMorph();
    ui.closeAbout();
    // Remember whether the panel was open so endReplayDisplay can restore
    // it once the replay ends — closed here unconditionally so the stage is
    // watchable, same as ever. ??= so a restart mid-replay (the About
    // dialog's button is still reachable) keeps the FIRST start's memory
    // instead of overwriting it with the forced-closed state (the showcase
    // guard below is its twin).
    panelOpenBeforeReplay ??= app.state().panelOpen;
    app.panel(false);
    ui.updateLabels(app.state());
    const count = cloud()?.count;
    // The map count sizes the spotlight tour: one step per base
    // transform, skipped entirely by BuildReplay for single-map systems.
    buildReplay.start(count ?? 0, app.state().transforms.length);
    // Arm the showcase overrides (see replayShowcase's doc): by-
    // transform colors, guides on, and the view's auto-motion running for
    // the duration of the replay, restored by endReplayDisplay. Only when
    // the replay actually started (a 0-point cloud leaves it idle, and an
    // armed showcase would then never be disarmed), and only when not
    // already armed (a restart must keep the FIRST start's priors — the
    // current motion flag is the showcase's own forced value by then).
    if (buildReplay.active && replayShowcase === null) {
      const fourD = app.fourD();
      const color =
        (fourD ? app.state().fourDColor : app.state().colorMode) !==
        "transform";
      // Motion is a showcase EXTRA, not what the click asked for, so unlike
      // the replay itself it stays off under reduced motion. The sticky
      // auto-motion choice is deliberately not consulted or written: this
      // is a programmatic write, not a user toggle, and the prior flag
      // comes back verbatim on disarm.
      let motionWasOn: boolean | null = null;
      if (!prefersReducedMotion()) {
        if (fourD) {
          motionWasOn = fourDView.tumbleOn;
          fourDView.tumbleOn = true;
          // A showcase write never touches the user's checkbox, so the help
          // box's motion wording is told separately — the
          // updateLabels below repaints it.
          ui.setFourDTumbleActive(true);
        } else {
          motionWasOn = app.orbitOn();
          app.orbit(true);
        }
      }
      replayShowcase = { color, motionWasOn, fourD };
      app.refreshGuides();
      if (color) {
        if (fourD) applyFourDColor();
        else recolor();
      }
      // The legend must narrate the showcase's by-transform colors, not
      // the document's mode (ui.ts folds the flag into updateLegend); the
      // extra sync repaints it now.
      ui.setReplayShowcaseLegend(true);
      ui.updateLabels(app.state());
    }
  }
  function tick(): void {
    // The "Watch it build" replay: while one is active, draw only the
    // buffer's first `revealed` points (generation order — see
    // scene.setDrawCount), ride the cursor on the newest landing (re-posed
    // every frame, so in 4D it follows the tumble), tick the visible point
    // count, and narrate the current phase. Once the replay's done-linger
    // expires it goes idle by itself; the still-set caption marks the display
    // as needing that one final cleanup.
    const replayFrame = buildReplay.frame();
    if (replayFrame !== null) {
      scene.setDrawCount(
        replayFrame.phase === "done" ? null : replayFrame.revealed,
      );
      scene.setReplayCursor(replayFrame.cursor);
      ui.setReplayPointCount(replayFrame.revealed);
      // The spotlight tour: re-bake the dimmed colors only when the
      // spotlighted map changes (once per step, and once more for the null
      // that restores the finale's full colors — never per frame).
      if (replayFrame.spotlight !== replaySpotlight) {
        applyReplaySpotlight(replayFrame.spotlight);
      }
      // Guide-box emphasis rides the story: the hop phase flashes the box of
      // the map the cursor point just landed in, the spotlight phase pins it
      // on the spotlighted map; every other phase clears it.
      // setGuideHighlight compares first, so the per-frame repeats are free.
      scene.setGuideHighlight(
        replayFrame.phase === "hop"
          ? replayLandingMap(replayFrame.cursor)
          : replayFrame.spotlight,
      );
      if (replayFrame.caption !== replayCaption) {
        ui.setReplayCaption(replayFrame.caption);
        replayCaption = replayFrame.caption;
      }
    } else if (replayCaption !== null) {
      endReplayDisplay();
    }
  }
  function openingPanel(): void {
    panelOpenBeforeReplay = null;
    cancelReplay();
  }
  return {
    watch,
    tick,
    motionChosen,
    cancel: cancelReplay,
    openingPanel,
    get active() {
      return replayShowcase !== null;
    },
    get byTransform() {
      return replayShowcase?.color ?? false;
    },
  };
}
