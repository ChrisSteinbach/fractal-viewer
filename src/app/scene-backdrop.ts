/** Live gradient, morph hold and generated backdrop for every render mode. */
import type { SurfaceCalls } from "../surface/surface-scene";
import type { FourDView } from "../view/four-d-view";
import type {
  FlameWorkerCommand,
  FlameWorkerEvent,
} from "../flame/flame-worker-protocol";
import {
  FlameBackdropGenerator,
  FlameBackdropViewRefresh,
  type FlameBackdropImage,
} from "./flame-backdrop-generator";
import type { FractalScene } from "./scene";

import { resolveFlameBackdropPalette } from "./state-look";
import { resolveFloorPaletteAlbedo, resolveSceneBackground } from "./on-screen";
import type { AppState } from "./state-model";
import type { MorphTween } from "../remix/morph-tween";
import { MORPH_TWEEN_MS } from "../remix/morph-tween";
import {
  BackgroundTween,
  backgroundGradientsEqual,
  resolveBackground,
} from "../look/background";
import type { BackgroundGradient } from "../look/background";
import { createWorkerHost, type WorkerSnapshot } from "./worker-host";

export interface SceneBackdropDeps extends WorkerSnapshot {
  scene: Pick<
    FractalScene,
    | "flameBackdropRenderSize"
    | "flameProjectionMatrix"
    | "setBackground"
    | "setFlameBackdropImage"
    | "setFloorPaletteAlbedo"
  > & { readonly surface: SurfaceCalls<"surfaceRealLight"> };
  fourDView: Pick<FourDView, "matrix" | "sliceOn">;
  morphTween: Pick<MorphTween, "active">;
  state: AppState;
  viewIs4D: boolean;
  liveSliceCenter: () => number;
  prefersReducedMotion: () => boolean;
  nowMs: () => number;
}
export function createSceneBackdrop(app: SceneBackdropDeps) {
  const {
    scene,
    fourDView,
    morphTween,
    liveSliceCenter,
    prefersReducedMotion,
    nowMs,
    customMeshWires,
    currentDocument,
    fourDRenderSnapshot,
  } = app;
  // The backdrop's own replace-load crossfade — the fourth motion
  // beside the system morph, camera glide and 4D rotor glide, armed by
  // applyDecodedSnapshot's morph path and polled in the frame loop. Display-only,
  // like the morph above: the document becomes the target immediately; only
  // the scene's live backdrop interpolates.
  const backgroundTween = new BackgroundTween();
  // The backdrop currently ON SCREEN — the crossfade's `from` endpoint, so
  // every push must go through pushBackground (the one owner) or the next
  // leg's fade would start from a stale pair. Starts at the scene's own
  // construction default (dark); boot syncs it to the restored document.
  let liveBackground: BackgroundGradient = resolveBackground({ mode: "dark" });
  let liveBackgroundSource: "gradient" | "flame" = "gradient";
  // Whether the last refresh saw a sphere-inversion block, so a block's
  // arrival or removal re-applies a flame backdrop exactly once
  // (renderer-eligibility.ts's refreshSubjects).
  let backdropSphereInversionPresent = false;
  // A replace-load involving the generated source holds whatever is already
  // visible until the terminal cloud lands. The decorative worker is
  // suspended for that whole interval, so morph intermediates never spend a
  // million-iteration render or flash a source belonging to neither endpoint.
  let backgroundMorphHeld = false;
  function pushBackground(stops: BackgroundGradient): void {
    liveBackground = stops;
    liveBackgroundSource = "gradient";
    // The shape always reads the CURRENT document's — a crossfade
    // interpolates only the colors (background.ts's BackgroundTween doc), so
    // the shape pops to the target's at the leg's first pushBackground call,
    // exactly like every other caller.
    scene.setBackground(stops, app.state.background.shape ?? "linear");
    syncFloorPaletteTie();
  }
  /** The presentation floors' palette tie: push each floor's albedo — the
   * CURRENT backdrop's palette derives it for that floor's neutral grey,
   * and only while the floor's own `floorPaletteTie` intent is authored
   * (resolveFloorPaletteAlbedo reads liveBackgroundSource, so a delivered
   * Flame echo image ties to its own palette, an "auto" gradient to the
   * active render's, everything else unties). Value-guarded in the scene,
   * so calling it beside every push and re-derive costs nothing. */
  function syncFloorPaletteTie(): void {
    scene.setFloorPaletteAlbedo(
      "solid",
      resolveFloorPaletteAlbedo(app.state, liveBackgroundSource, "solid"),
    );
    scene.setFloorPaletteAlbedo(
      "surface",
      resolveFloorPaletteAlbedo(app.state, liveBackgroundSource, "surface"),
    );
  }
  /** Snap the scene to the CURRENT document's backdrop, discarding any
   * in-flight crossfade — control edits and non-morph loads land instantly.
   * Resolves through resolveSceneBackground so `"auto"` derives from the
   * active render's palette. */
  function applyBackgroundNow(): void {
    backgroundTween.cancel();
    backgroundMorphHeld = false;
    if (app.state.background.mode === "flame" && !app.state.sphereInversion) {
      flameBackdropGenerator.resume();
      // Keep a previously delivered flame image in place while its refresh is
      // off-thread. The first entry has no image, so it shows the explicit dark
      // placeholder until the worker lands.
      if (liveBackgroundSource !== "flame") {
        pushBackground(resolveSceneBackground(app.state));
      }
      requestFlameBackdrop();
      return;
    }
    flameBackdropGenerator.suspend();
    pushBackground(resolveSceneBackground(app.state));
  }
  /**
   * The `"auto"` backdrop's live tracking: re-derive and push when
   * the palette it follows may have moved — palette select edits, gradient
   * editor drags, render-mode switches. A no-op for the static modes, and
   * value-guarded so an edit to an INACTIVE render's palette (or one that
   * resolves to the same stops) touches nothing. While a replace-load
   * crossfade is in flight the tween owns the display — its final sample
   * re-enters here (the frame loop's logic phase), so a render-mode switch landing mid-fade
   * still settles on the right derivation.
   */
  function trackAutoBackground(): void {
    // The floor tie rides every re-derive BEFORE the mode early-returns —
    // a palette edit under a delivered Flame image (the mode's own palette
    // select, a custom-gradient drag), a render-mode switch under "auto",
    // and the auto→static clears all move it, though none of them may reach
    // a pushBackground below.
    syncFloorPaletteTie();
    if (app.state.background.mode === "flame") {
      if (!backgroundTween.active() && !backgroundMorphHeld) {
        requestFlameBackdrop();
      }
      return;
    }
    if (app.state.background.mode !== "auto") return;
    if (backgroundTween.active()) return;
    const target = resolveSceneBackground(app.state);
    if (!backgroundGradientsEqual(liveBackground, target)) {
      pushBackground(target);
    }
  }
  /** The decorative backdrop's own persistent worker. It uses the existing
   * flame protocol in transfer mode, but failures stay local: a backdrop is
   * optional and never falls back to synchronous work on the UI thread. */
  function createFlameBackdropWorker(
    onEvent: (event: FlameWorkerEvent) => void,
    onError: (error: unknown) => void,
  ) {
    if (typeof Worker === "undefined") return null;
    const worker = new Worker(
      new URL("../flame/flame-worker.ts", import.meta.url),
      {
        type: "module",
      },
    );
    return createWorkerHost<FlameWorkerCommand, FlameWorkerEvent>(
      worker,
      onEvent,
      onError,
      () =>
        onError(new Error("Flame backdrop worker reply failed to deserialize")),
    );
  }

  function applyFlameBackdropImage(image: FlameBackdropImage): void {
    if (
      app.state.background.mode !== "flame" ||
      app.state.sphereInversion ||
      app.state.sphairahedron ||
      backgroundMorphHeld
    ) {
      return;
    }
    scene.setFlameBackdropImage(image);
    // Only the newest request's image is ever delivered.
    flameBackdropDeliveredView = flameBackdropViewRefresh.requestedView;
    liveBackgroundSource = "flame";
    // The tie follows the delivered image's own palette (the source flips
    // gradient → flame exactly here; the placeholder push before it tied
    // nothing).
    syncFloorPaletteTie();
  }

  const flameBackdropGenerator = new FlameBackdropGenerator({
    createWorker: createFlameBackdropWorker,
    onImage: applyFlameBackdropImage,
    onError: (error) => {
      // Hold the last successful image (or the dark placeholder) and retry
      // lazily on the next authored change. Decorative failure is not a mode
      // failure and must not eject a full flame/solid/surface session.
      console.warn(
        "Flame backdrop generation failed; keeping prior source.",
        error,
      );
    },
  });

  /** The view the delivered image was drawn for (`?backdropstate`). */
  let flameBackdropDeliveredView: readonly number[] | null = null;

  /** Everything about the VIEW the backdrop is drawn from: the camera, the
   * canvas size and the 4D pose. Null while no backdrop should be drawn. The
   * panel inset is deliberately absent: the scene places the one centered
   * image for it. */
  function flameBackdropView(): readonly number[] | null {
    if (
      app.state.background.mode !== "flame" ||
      app.state.sphereInversion ||
      app.state.sphairahedron ||
      backgroundMorphHeld ||
      morphTween.active
    ) {
      return null;
    }
    const { width, height } = scene.flameBackdropRenderSize();
    const view = [...scene.flameProjectionMatrix(), width, height];
    if (app.viewIs4D) {
      view.push(...fourDView.matrix());
      if (fourDView.sliceOn) view.push(liveSliceCenter());
    }
    return view;
  }

  /** Snapshot only authored/current scene inputs. All quality and transport
   * knobs are fixed inside FlameBackdropGenerator's cheap CPU-only policy. */
  function requestFlameBackdrop(): void {
    const view = flameBackdropView();
    if (view === null) return;
    flameBackdropViewRefresh.noteRequested(view);
    const { width, height } = scene.flameBackdropRenderSize();
    const meshAssets = customMeshWires(currentDocument());
    flameBackdropGenerator.request({
      ...(meshAssets.length > 0 ? { meshAssets } : {}),
      transforms: app.state.transforms,
      finalTransform: app.state.finalTransform ?? null,
      projection: scene.flameProjectionMatrix(),
      width,
      height,
      // Fixed across refreshes: authored system/palette changes, not random
      // noise, decide how the echo changes.
      seed: 0x5f3759df,
      palette: resolveFlameBackdropPalette(app.state),
      order: app.state.symmetry.order,
      plane: app.state.symmetry.plane,
      twist: app.state.symmetry.twist ?? 0,
      // The scheduled-hybrid post-word, snapshotted like the full flame
      // session's start so the backdrop follows the same frozen plot order.
      schedule: app.state.schedule ?? null,
      // The depth lift, for the schedule's reason: the backdrop draws the
      // same plotted object the full flame session does.
      depthLift: app.state.depthLift ?? null,
      // Raw authored block: the worker resolves its typed-array plan in its
      // own realm before constructing the seeded stream. Absent preserves
      // the historical backdrop command and lifecycle shape.
      ...(app.state.tiling ? { tiling: app.state.tiling } : {}),
      // Only the legality bit: the backdrop deliberately omits the echo
      // payload itself while retaining finite tiling's ordinary image path.
      ...(app.state.balloonEcho ? { balloonEchoEnabled: true } : {}),
      fourD: fourDRenderSnapshot(),
    });
  }

  /** Keeps the backdrop drawn for the live view, whatever moved it. Motion
   * cannot call requestFlameBackdrop every frame: its trailing-edge debounce
   * would never elapse. */
  const flameBackdropViewRefresh = new FlameBackdropViewRefresh({
    busy: () => flameBackdropGenerator.busy,
    request: () => {
      requestFlameBackdrop();
      return flameBackdropGenerator.settle();
    },
    now: nowMs,
  });

  /** Whether a new backdrop waits for the view to hold still. Solid's and
   * plain Surface's compositors repaint one for free, so they follow a move
   * as Points does. Glass and a lit Surface trace the image itself, so each
   * one restarts their render; Flame and a 4D Solid bake their pose and take
   * a new one only where a turn ends. */
  function flameBackdropRestOnly(): boolean {
    return (
      app.state.renderMode === "glass" ||
      app.state.renderMode === "flame" ||
      (app.state.renderMode === "surface" &&
        (app.state.surface.lighting !== undefined ||
          scene.surface.surfaceRealLight)) ||
      (app.state.renderMode === "solid" && app.viewIs4D)
    );
  }

  /** One clip-export step of the live loop's follower, on the virtual clock:
   * a moving clip redraws its background at the same bounded cadence, and
   * the frame waits for it. */
  async function followFlameBackdropFrame(): Promise<void> {
    if (app.state.background.mode !== "flame") return;
    flameBackdropViewRefresh.tick(flameBackdropView());
    await flameBackdropGenerator.settle();
  }

  /** Wait until the backdrop is drawn for the view on screen. */
  async function settleFlameBackdropView(): Promise<void> {
    const view = flameBackdropView();
    if (view === null) return;
    if (flameBackdropViewRefresh.isStale(view)) requestFlameBackdrop();
    await flameBackdropGenerator.settle();
  }

  /** Release a replace-load hold only when its terminal cloud is actually on
   * screen. A gradient target snaps then; a flame target starts one debounced
   * render from the terminal system and keeps the held source until it lands. */
  function finishBackgroundMorphHold(): void {
    backgroundMorphHeld = false;
    backgroundTween.cancel();
    if (app.state.background.mode === "flame") {
      flameBackdropGenerator.resume();
      requestFlameBackdrop();
    } else {
      flameBackdropGenerator.suspend();
      pushBackground(resolveSceneBackground(app.state));
    }
  }
  /** Move the backdrop to the just-replaced document's over a morph's
   * duration: shared by a replace-load morph and a continuous-motion leg. */
  function startBackgroundMorph(morphMs: number | undefined): void {
    const target = resolveSceneBackground(app.state);
    if (
      backgroundMorphHeld ||
      liveBackgroundSource === "flame" ||
      app.state.background.mode === "flame"
    ) {
      backgroundTween.cancel();
      backgroundMorphHeld = true;
      flameBackdropGenerator.suspend();
    } else if (
      prefersReducedMotion() ||
      (morphMs !== undefined && morphMs <= 0) ||
      backgroundGradientsEqual(liveBackground, target)
    ) {
      applyBackgroundNow();
    } else {
      backgroundTween.start(
        liveBackground,
        target,
        morphMs ?? MORPH_TWEEN_MS,
        nowMs(),
      );
    }
  }

  function syncSphereInversion() {
    const present = app.state.sphereInversion !== undefined;
    if (present !== backdropSphereInversionPresent) {
      backdropSphereInversionPresent = present;
      if (app.state.background.mode === "flame") applyBackgroundNow();
    }
  }
  function tick(now: number) {
    // The backdrop crossfade: same once-per-frame poll as the morph sample
    // above, same clock (nowMs — so the offline export's virtual steps drive
    // it deterministically). The terminal sample lands exactly on the target
    // document's backdrop.
    const backgroundSample = backgroundTween.sample(now);
    if (backgroundSample) {
      pushBackground(backgroundSample.gradient);
      // An `"auto"` derivation can move while the crossfade flies — a
      // render-mode switch landing mid-fade re-points the palette it tracks
      // it tracks. trackAutoBackground skips while the tween is active, so
      // the landing sample re-checks here and settles any drift.
      if (backgroundSample.final) trackAutoBackground();
    }
  }
  function followView() {
    flameBackdropViewRefresh.tick(flameBackdropView(), flameBackdropRestOnly());
  }
  return {
    applyBackgroundNow,
    trackAutoBackground,
    requestFlameBackdrop,
    finishBackgroundMorphHold,
    startBackgroundMorph,
    followFlameBackdropFrame,
    settleFlameBackdropView,
    syncSphereInversion,
    tick,
    followView,
    flameBackdropView,
    get busy() {
      return flameBackdropGenerator.busy;
    },
    get delivered() {
      return flameBackdropDeliveredView;
    },
    get source() {
      return liveBackgroundSource;
    },
    get held() {
      return backgroundMorphHeld;
    },
  };
}
