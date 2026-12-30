/** How a view and renderer travel with a scene through a link, Back,
 * preset choice or the reload for cross-origin isolation. */
import type { Ui } from "./ui";
import type { UiHandlers } from "./ui-handlers";
import type { AppState, RenderMode } from "./state-model";
import type { SceneSnapshot } from "./scene-snapshot";
import type { PendingLoadHints } from "./load-hints";
import type { OpenedLink } from "./opened-link";
import type { CameraPose } from "../view/orbit";
import type { FourDPose } from "../view/four-d-view";
import type { SurfaceSession } from "./surface-session";
import type { EditSession } from "./edit-session";

import { AddressScenes } from "./address-scenes";
import { encodeLink, type OpenedScene } from "./persist";
import type { IsolationHandoff } from "./isolation-handoff";
import { sceneHasCustomMeshes } from "./scene-mesh-assets";
import { RENDERER_NAMES } from "./state-model";
import type { Opener } from "./surface-door";
import {
  PRESET_RENDER_HINTS,
  PRESET_VIEWS,
  type PresetView,
} from "../examples/presets-tables";
import { presetCameraPose, presetFourDPose } from "./preset-view";
import type { RandomSystem } from "../remix/random-system";
import { presetLoadState, rolledSystemState } from "./preset-load";
export interface NavigationDeps {
  state: () => AppState;
  replace: (next: AppState) => void;
  ui: Pick<Ui, "flashToast">;
  loadHints: PendingLoadHints;
  openedLink: OpenedLink;
  surfaceSession: Pick<SurfaceSession, "opening" | "fitOwed">;
  currentDocument: () => SceneSnapshot;
  rendererShown: () => RenderMode;
  cameraPose: () => CameraPose;
  applyCameraPose: (p: CameraPose) => void;
  applyFourDPose: (p: FourDPose) => void;
  bounds4: () => Parameters<typeof presetFourDPose>[1] | null;
  middle: () => Parameters<typeof presetFourDPose>[2];
  finishCamera: () => void;
  pushCamera: () => void;
  switchRenderMode: (mode: RenderMode, opener?: Opener | null) => void;
  goOnWithoutPicture: () => void;
  stopShows: (opts: { notify: boolean }) => void;
  editSession: Pick<EditSession, "flush" | "undo" | "redo">;
  random: () => RandomSystem;
  applyEdit: (fn: () => void, how: "always", morphMs?: number) => void;
  loadSceneSnapshot: (scene: SceneSnapshot) => Promise<boolean>;
  copyToClipboard: (text: string) => Promise<boolean>;
  baseUrl: () => string;
  addressKey: () => string | undefined;
  linkRenderer: boolean;
  savePreference: (on: boolean) => void;
  wait: () => Promise<void>;
  saveHandoff: (handoff: IsolationHandoff) => void;
}
export function createSceneNavigation(app: NavigationDeps) {
  const {
    ui,
    loadHints,
    openedLink,
    surfaceSession,
    currentDocument,
    rendererShown,
    cameraPose,
    applyCameraPose,
    applyFourDPose,
    switchRenderMode,
    goOnWithoutPicture,
    stopShows,
    editSession,
    applyEdit,
    loadSceneSnapshot,
    copyToClipboard,
  } = app;
  let linkRenderer = app.linkRenderer;
  /**
   * Land a preset's authored view (PRESET_VIEWS) on its cloud's arrival:
   * the camera, and for a 4D scene the rotor and slice, normalized against
   * the landed cloud's own bounds (preset-view.ts) — the bounds the Surface
   * tracer multiplies the slice back out by. A view whose scene landed flat
   * keeps only its camera.
   */
  function applyPresetView(view: PresetView): void {
    applyCameraPose(presetCameraPose(view));
    const bounds = app.bounds4();
    if (view.fourD && bounds) {
      applyFourDPose(presetFourDPose(view.fourD, bounds, app.middle()));
    }
    // The replace edit's debounce may have saved before its cloud arrived.
    // Persist the landed framing now so reload and Copy Link carry the same
    // camera and world slice; flushing adds no second undo checkpoint.
    editSession.flush();
  }
  /**
   * Enter `target` on behalf of a LOAD rather than the mode control: the
   * flame render freezes the camera into its projection snapshot at enter, so
   * complete any just-started fit glide instantly and push it to the scene
   * camera first; the solid and surface renders keep their camera live and
   * can keep gliding. Its callers are loads that already know which renderer
   * they want — a render-mode hint landing with its cloud (applyCloudResult),
   * and at boot the isolation-reload handoff restoring the pre-reload mode or
   * a link asking for one — which is why the camera discipline lives here
   * once instead of at each site.
   */
  function enterLoadedRenderMode(
    target: RenderMode,
    authoredCamera = false,
    readyMade: { tip: string | null } | null = null,
  ): void {
    if (target === "flame") {
      app.finishCamera();
      app.pushCamera();
    }
    if ((target === "surface" || target === "glass") && authoredCamera) {
      // The load's own camera is the framing: this entry keeps it, and so
      // does every later one until another whole-system load re-frames the
      // cloud. Only a Surface hint settles the debt — a load that lands in
      // Points leaves it alone, so a manual entry afterwards still gets
      // the fit over a camera nothing authored for the object.
      surfaceSession.fitOwed = false;
    }
    let opener: Opener | null = null;
    if (readyMade) opener = { by: "readyMade", tip: readyMade.tip };
    else if (target === openedLink.asksFor && !loadHints.isStep)
      opener = { by: "link", tip: null };
    switchRenderMode(target, opener);
    if (target === "glass" && app.state().renderMode !== "glass") {
      goOnWithoutPicture();
    }
  }
  // A link pasted into this tab, Back and Forward: the same undoable load as a
  // scene from the collection, the view with it. See address-scenes.ts.
  const addressScenes = new AddressScenes(app.addressKey);
  function follow(hash: string): void {
    const link = addressScenes.follow(hash, {
      scene: currentDocument(),
      renderMode: rendererShown(),
    });
    if (link) {
      // Before any local mesh is read: a running show would change the scene
      // under the load, which then refuses.
      stopShows({ notify: true });
      void loadSceneSnapshot(link.scene).then((loaded) => {
        if (!loaded) return;
        addressScenes.arrived();
        if (link.renderMode !== "points") loadHints.armMode(link.renderMode);
        openedLink.open(
          link.renderMode,
          link.scene.camera ? cameraPose() : null,
        );
      });
    } else if (hash.startsWith("#v1=")) {
      ui.flashToast("That link is damaged. The scene stays as it was.");
    }
  }
  /**
   * A link to what is on screen. Built from CURRENT state rather than read off
   * location.hash, which the autosave only writes on its 300ms debounce (so it
   * can lag a just-made edit). origin + pathname drops any existing hash/query.
   * currentDocument() includes camera + non-flat FourDPose: the link opens
   * framed exactly as the sender sees it. It asks for the renderer on screen
   * when the user wants that, and otherwise opens in Points.
   */
  const linkToScreen = (): { url: string; renderMode: RenderMode } => {
    const renderMode = linkRenderer ? rendererShown() : "points";
    const link = encodeLink({ scene: currentDocument(), renderMode });
    return {
      url: `${app.baseUrl()}#${link}`,
      renderMode,
    };
  };

  function boot(
    opened: OpenedScene | null,
    isolationHandoff: IsolationHandoff | null,
    bootProbe: Promise<unknown>,
  ): void {
    if (opened?.fromAddress) {
      openedLink.open(
        opened.renderMode,
        opened.scene.camera && isolationHandoff?.viewHeld !== false
          ? cameraPose()
          : null,
      );
    }
    const asksFor = openedLink.asksFor;
    if (isolationHandoff)
      ({ surfaceFitOwed: surfaceSession.fitOwed } = isolationHandoff);
    if (isolationHandoff && isolationHandoff.renderMode !== "points") {
      enterLoadedRenderMode(isolationHandoff.renderMode);
    } else if (asksFor !== "points") {
      void bootProbe.then(() => {
        if (openedLink.asksFor === asksFor) {
          enterLoadedRenderMode(asksFor, opened?.scene.camera !== undefined);
        }
      });
    }
  }
  async function beforeReload(): Promise<void> {
    while (loadHints.owed || surfaceSession.opening) {
      await app.wait();
    }
    app.finishCamera();
    editSession.flush();
    app.saveHandoff({
      renderMode: app.state().renderMode,
      surfaceFitOwed: surfaceSession.fitOwed,
      viewHeld: openedLink.holdsView,
    });
  }

  /** Surprise Me and Drift share a replacement checkpoint. Drift supplies
   * the duration for its own leg, while manual replacement ends the show. */
  function roll(morphMs?: number) {
    switchRenderMode("points");
    applyEdit(
      () => app.replace(rolledSystemState(app.state(), app.random())),
      "always",
      morphMs,
    );
  }

  const handlers: Pick<
    UiHandlers,
    | "onCopyLink"
    | "onLinkRendererToggle"
    | "onPreset"
    | "onSurprise"
    | "onRedo"
    | "onUndo"
  > = {
    onUndo: () => editSession.undo(),
    onRedo: () => editSession.redo(),
    onSurprise: () => roll(),
    onPreset: (preset) => {
      switchRenderMode("points");
      applyEdit(() => {
        // The whole document edit is presetLoadState's (preset-load.ts):
        // the one definition the preset menu's morph marks judge too.
        app.replace(presetLoadState(app.state(), preset));
      }, "always");
      // A preset authored for a specific renderer (the Flame optgroup)
      // arms its render-mode hint AFTER applyEdit (which clears it); the
      // arriving cloud consumes it — see applyCloudResult — so the showcase
      // preset actually shows up in the renderer its menu group promises.
      loadHints.armMode(PRESET_RENDER_HINTS[preset] ?? null);
      // The saved view a preset is composed at (PRESET_VIEWS) replaces the
      // arrival's auto-fit, and lands with the cloud for the same reason the
      // mode hint does: its 4D slice normalizes against that cloud's bounds.
      loadHints.armView(PRESET_VIEWS[preset] ?? null);
    },
    onCopyLink: () => {
      if (sceneHasCustomMeshes(currentDocument())) {
        ui.flashToast("Local mesh scenes cannot be copied as links yet");
        return;
      }
      const { url, renderMode } = linkToScreen();
      const copied =
        renderMode === "points"
          ? "Link copied"
          : `Link copied. It opens in ${RENDERER_NAMES[renderMode]}.`;
      void copyToClipboard(url).then((ok) =>
        ui.flashToast(ok ? copied : "Couldn't copy the link"),
      );
    },
    onLinkRendererToggle: (checked) => {
      linkRenderer = checked;
      app.savePreference(checked);
    },
  };
  return {
    handlers,
    /** Whether the address is another scene's, which is still to come. */
    addressIsAhead: () => addressScenes.isAheadOf(currentDocument()),
    roll,
    applyPresetView,
    enterLoadedRenderMode,
    follow,
    linkToScreen,
    boot,
    beforeReload,
  };
}
