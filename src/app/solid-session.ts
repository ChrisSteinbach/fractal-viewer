/** Sampled Solid owns its grid revision, capture gate and 4D geometry frame. */
import {
  fourDWorkerViewNeedsRebuild,
  sameFourDWorkerView,
  type FourDWorkerView,
} from "./four-d-worker-view";
import { fourDColorNeedsAttribute } from "../fractal/color";
import { isResolvedLatticeTiling } from "../fractal/tiling";
import {
  resolveSolidTilingSession,
  type SolidTilingSessionResolution,
} from "../fractal/solid-tiling-session";
import { voxelAccumBudgetBytes } from "./voxel-worker-core";
import type { VoxelWorkerCommand, VoxelWorkerEvent } from "./voxel-worker-core";
import { resolvePalette } from "../fractal/palette";
import type { FractalScene } from "./scene";
import type { Ui } from "./ui";
import {
  beginSampledSolidStatus,
  endSampledSolidStatus,
  progressSampledSolidStatus,
  resolveSampledSolidResolution,
  restartSampledSolidStatus,
  sampledSolidStatusText,
  type SampledSolidStatus,
} from "./solid-render-status";
import { RenderSession } from "./render-session";

import type { TimelineClip } from "./timeline-clip";
import { setRenderMode, systemIsNonFlat } from "./state";
import type { Vec4 } from "../fractal/types";
import {
  leaveSampledSession,
  createWorkerHost,
  type SampledHost,
} from "./worker-host";

export interface SolidSessionDeps extends SampledHost {
  ui: Pick<
    Ui,
    | "setSampledSolidStatus"
    | "setSolidBalloonAvailable"
    | "setSolidTilingStatus"
  >;
  scene: Pick<
    FractalScene,
    "invalidate" | "setVoxelGrid" | "setVoxelTiling" | "solidBalloonAvailable"
  >;
  fourDWorkerView: () => FourDWorkerView;
  timelineClip: Pick<TimelineClip, "solidWorks">;
}
export function createSolidSession(app: SolidSessionDeps) {
  const {
    ui,
    scene,
    fourDWorkerView,
    timelineClip,
    nextRenderSeed,
    showRenderError,
    createWorker,
    coarsePointer,
    deviceMemory,
    customMeshWires,
    currentDocument,
    fourDRenderSnapshot,
    refreshUi,
    guides,
    thumbnails,
    renderProgress,
    noteRenderProgress,
    trackAutoBackground,
  } = app;
  // Transform Color edits re-enter Flame/Solid to rebuild only the consumed
  // palette lanes. These one-shot overrides keep the stochastic orbit fixed,
  // so a color comparison does not silently become a new sampled object.
  let solidSeedOverride: number | null = null;
  let activeSolidSeed: number | null = null;
  let activeSolidNonFlat = false;
  /** The last settled 4D endpoint posted to the active Solid worker. The session
   * keeps this tiny mirror so it can close the capture/display gate BEFORE a
   * changed endpoint crosses the asynchronous worker boundary, while an
   * unchanged commit remains a true no-op and cannot strand that gate shut. */
  let activeSolidWorkerView: FourDWorkerView | null = null;
  /** Geometry frame actually seeded into the active 4D Solid worker. A
   * tiling-only replacement retains it when the new block is off/refused, so
   * the visible rotor/slice cannot jump back to a stale canonical subset. */
  let activeSolidGeometryFrame: {
    center: Vec4;
    halfExtents: Vec4;
    boxCenter: Vec4;
    invWAmp: number;
    carrierRadius: number | null;
  } | null = null;
  let retainSolidGeometryFrameOnNextEntry = false;
  /** Revision expected on generation-bearing events from the active Solid
   * worker. Undefined is the entry view; settled endpoint posts increment it. */
  let activeSolidViewRevision: number | undefined;
  // Runtime-only sampled Solid identity/resolution/convergence. Every UI,
  // capture, collection and timeline disclosure reads snapshots of this one
  // model rather than rebuilding labels from worker events independently.
  let sampledSolidStatus: SampledSolidStatus = beginSampledSolidStatus(
    app.state.solid.resolution,
    app.state.solid.iterations,
  );

  function publishSampledSolidStatus(next: SampledSolidStatus): void {
    sampledSolidStatus = next;
    ui.setSampledSolidStatus(next);
    timelineClip.solidWorks();
  }
  function commitView(view: FourDWorkerView) {
    if (
      activeSolidNonFlat &&
      (activeSolidWorkerView === null ||
        !sameFourDWorkerView(activeSolidWorkerView, view))
    ) {
      const needsRebuild =
        activeSolidWorkerView === null ||
        fourDWorkerViewNeedsRebuild(
          activeSolidWorkerView,
          view,
          app.state.solid.paletteId === "legacy" &&
            !fourDColorNeedsAttribute(app.state.fourDColor),
        );
      activeSolidWorkerView = { ...view, rotor: [...view.rotor] };
      if (needsRebuild) {
        activeSolidViewRevision = (activeSolidViewRevision ?? 0) + 1;
        // Close synchronously, not only when the worker's `restarted` reply
        // returns: Save PNG can be pressed in that round-trip gap and must
        // wait for this endpoint's atomic density/hierarchy pair. Color-only
        // endpoints whose active path does not consume W-ramp remapping keep
        // the current frame valid and deliberately do not close this gate.
        solidSession.invalidateFirstFrame();
        publishSampledSolidStatus(
          restartSampledSolidStatus(
            sampledSolidStatus,
            app.state.solid.iterations,
          ),
        );
      }
      solidSession.post({
        type: "setFourDView",
        view,
        // An inert color-only endpoint stages over the current valid frame,
        // so it deliberately retains that frame's revision. Advancing here
        // would make an in-flight valid grid look stale without promising a
        // replacement.
        viewRevision: activeSolidViewRevision,
      });
    }
  }
  // The solid voxel render's worker-event handler: "grid" is this session's
  // first-frame signal (see RenderSession.hasFirstFrame), "error" falls back to
  // the explorer. The session itself — its start payload + enter/exit — is the
  // const solidSession below.
  function handleSolidEvent(event: VoxelWorkerEvent): void {
    switch (event.type) {
      case "grid":
        // A worker may finish an old chunk before it dequeues a newly posted
        // 4D endpoint. Its queued payload remains atomically self-consistent,
        // but it is not the endpoint main is waiting to display/capture.
        if (event.viewRevision !== activeSolidViewRevision) break;
        scene.setVoxelGrid(
          event.texture,
          event.size,
          event.boundsMin,
          event.boundsMax,
          event.hierarchy.status === "present" ? event.hierarchy : null,
          event.origin4 ?? null,
        );
        ui.setSolidBalloonAvailable(scene.solidBalloonAvailable());
        publishSampledSolidStatus(
          progressSampledSolidStatus(
            sampledSolidStatus,
            event.iterationsDone,
            event.iterationsBudget,
            event.size,
          ),
        );
        noteRenderProgress(
          "solid",
          event.iterationsDone,
          event.iterationsBudget,
        );
        solidSession.markFirstFrame();
        break;
      case "progress":
        if (event.viewRevision !== activeSolidViewRevision) break;
        // Counters-only label refresh (the displayed texture is already
        // final) — e.g. the budget slider moved on a finished render.
        publishSampledSolidStatus(
          progressSampledSolidStatus(
            sampledSolidStatus,
            event.iterationsDone,
            event.iterationsBudget,
          ),
        );
        noteRenderProgress(
          "solid",
          event.iterationsDone,
          event.iterationsBudget,
        );
        break;
      case "restarted":
        if (event.viewRevision !== activeSolidViewRevision) break;
        // Same contract as the flame's "restarted" case: zero the readout
        // the moment the worker discards its accumulation. Close the
        // first-frame gate too: the scene may still HOLD the preceding
        // density/hierarchy pair while this generation builds, but a capture
        // (and the Solid display branch) must not mistake that stale pair for
        // the settled rotor/slice/color/symmetry endpoint just requested.
        // The next atomic grid event installs matching density + hierarchy
        // and opens the gate again.
        solidSession.invalidateFirstFrame();
        publishSampledSolidStatus(
          restartSampledSolidStatus(sampledSolidStatus, event.iterationsBudget),
        );
        noteRenderProgress("solid", 0, event.iterationsBudget);
        break;
      case "resolutionNote":
        publishSampledSolidStatus(
          resolveSampledSolidResolution(
            sampledSolidStatus,
            event.effective,
            event.requested,
          ),
        );
        break;
      case "error":
        publishSampledSolidStatus(
          endSampledSolidStatus(sampledSolidStatus, "failed"),
        );
        console.error(
          "Solid render failed to accumulate; returning to explorer.",
          event.message,
        );
        showRenderError(
          `${sampledSolidStatusText(sampledSolidStatus)} — returning to the explorer.`,
        );
        solidSession.exit();
        break;
    }
  }

  // Resolve Solid's dimension-specific application arm. Flat sessions install
  // the live query fold over the canonical volume. 4D sessions ALWAYS clear
  // material tiling: their raw images are baked before projection in the
  // worker, and leaving a material block here would both draw the rejected
  // post-projection object and suspend the valid max-density hierarchy.
  function syncSolidTiling(): SolidTilingSessionResolution {
    const resolution = resolveSolidTilingSession(
      app.state.transforms,
      app.state.finalTransform ?? null,
      app.state.symmetry,
      app.state.schedule ?? null,
      app.state.tiling ?? null,
      app.state.balloonEcho,
      systemIsNonFlat(app.state),
    );
    scene.setVoxelTiling(
      resolution.status === "active" &&
        resolution.application === "material-live"
        ? resolution.resolved
        : null,
      resolution.status === "active" &&
        !isResolvedLatticeTiling(resolution.resolved)
        ? resolution.originVisibleRadius
        : null,
    );
    ui.setSolidTilingStatus(resolution);
    return resolution;
  }

  // The solid voxel render session: accumulate a world-space density
  // volume of the current system in a fresh worker. Its enter/exit/terminate +
  // first-frame-gate choreography is shared with the Flame session
  // through RenderSession (render-session.ts); its genuine difference is that
  // the volume is world-space — so, unlike the frozen flame view, the camera
  // stays LIVE while it converges (see animate()). Canvas guide targeting is
  // gated independently of the panel's preserved transform selection. The
  // defensive double-entry terminate lives in RenderSession.enter, so `start`
  // only builds and kicks off.
  const solidSession = new RenderSession<VoxelWorkerCommand>({
    start: () => {
      const tilingResolution = syncSolidTiling();
      let fourD = fourDRenderSnapshot();
      if (fourD) {
        let geometry = {
          center: [...fourD.center] as Vec4,
          halfExtents: [...fourD.halfExtents] as Vec4,
          boxCenter: [...(fourD.boxCenter ?? fourD.center)] as Vec4,
          invWAmp: fourD.invWAmp,
          carrierRadius: null as number | null,
        };
        if (
          tilingResolution.status === "active" &&
          tilingResolution.application === "worker-baked"
        ) {
          const radius = isResolvedLatticeTiling(tilingResolution.resolved)
            ? tilingResolution.resolved.presentation.outerRadius
            : tilingResolution.originVisibleRadius;
          geometry = {
            center: [0, 0, 0, 0],
            halfExtents: [radius, radius, radius, radius],
            boxCenter: [0, 0, 0, 0],
            invWAmp: 1 / Math.max(radius, 1e-6),
            carrierRadius: radius,
          };
        } else if (
          retainSolidGeometryFrameOnNextEntry &&
          activeSolidGeometryFrame !== null
        ) {
          geometry = {
            center: [...activeSolidGeometryFrame.center],
            halfExtents: [...activeSolidGeometryFrame.halfExtents],
            boxCenter: [...activeSolidGeometryFrame.boxCenter],
            invWAmp: activeSolidGeometryFrame.invWAmp,
            carrierRadius: activeSolidGeometryFrame.carrierRadius,
          };
        }
        fourD = {
          ...fourD,
          center: geometry.center,
          halfExtents: geometry.halfExtents,
          boxCenter: geometry.boxCenter,
          invWAmp: geometry.invWAmp,
          ...(geometry.carrierRadius === null
            ? {}
            : { entryCarrierRadius: geometry.carrierRadius }),
        };
        activeSolidGeometryFrame = geometry;
      }
      retainSolidGeometryFrameOnNextEntry = false;
      const seed = solidSeedOverride ?? nextRenderSeed();
      solidSeedOverride = null;
      activeSolidSeed = seed;
      activeSolidNonFlat = fourD !== undefined;
      activeSolidWorkerView = fourD ? fourDWorkerView() : null;
      activeSolidViewRevision = undefined;
      const worker = createWorker();
      const handle = createWorkerHost<VoxelWorkerCommand, VoxelWorkerEvent>(
        worker,
        handleSolidEvent,
        (e) => {
          publishSampledSolidStatus(
            endSampledSolidStatus(sampledSolidStatus, "failed"),
          );
          console.error("Solid worker crashed; returning to explorer.", e);
          showRenderError(
            `${sampledSolidStatusText(sampledSolidStatus)} — returning to the explorer; try reloading.`,
          );
          solidSession.exit();
        },
      );

      // Post the `start` via the fresh handle — typed, so the payload is
      // checked — NOT solidSession.post: RenderSession.enter only stores this
      // returned handle afterwards, so solidSession.post can't reach it yet.
      const meshAssets = customMeshWires(currentDocument());
      handle.post({
        type: "start",
        ...(meshAssets.length > 0 ? { meshAssets } : {}),
        transforms: app.state.transforms,
        finalTransform: app.state.finalTransform ?? null,
        resolution: app.state.solid.resolution,
        // The authored Color Mode selected through Points or Solid carries
        // into the voxel colors; entry seeds it and atomic commands keep it live.
        colorMode: app.state.colorMode,
        // Seeded alongside colorMode so the solid render's baked-in
        // LUT/position coloring matches the explorer's contrast.
        colorGamma: app.state.colorGamma,
        palette: resolvePalette(
          app.state.solid.paletteId,
          app.state.customPalette,
        ),
        // The height/radius ramps' gradient palette, snapshotted at
        // entry exactly like colorMode/colorGamma above — it only matters
        // while `palette` is "legacy" (the colorMode-driven path), and the
        // shared Color editor's atomic command keeps it current in-session.
        rampPalette: resolvePalette(
          app.state.rampPaletteId,
          app.state.customPalette,
        ),
        // Seeded at entry, then kept live by the atomic Color command.
        positionAxisColors: app.state.positionAxisColors,
        iterationsBudget: app.state.solid.iterations,
        // Rolled through the shared helper so a timeline render keyframe
        // can pin it — see nextRenderSeed's doc.
        seed,
        // Device-aware exact peak budget for the retained grid, packed
        // texture, and matching hierarchy — the same two main-thread-only
        // signals, for the same reasons, as Flame’s maxAccumBuckets.
        maxBytes: voxelAccumBudgetBytes(deviceMemory(), coarsePointer()),
        order: app.state.symmetry.order,
        plane: app.state.symmetry.plane,
        twist: app.state.symmetry.twist ?? 0,
        // The scheduled-hybrid post-word, snapshotted at entry like the
        // transform set — the flame start's field, verbatim.
        schedule: app.state.schedule ?? null,
        // The depth lift, snapshotted at entry like the schedule; a nonzero
        // w already routed this session 4D through systemIsNonFlat.
        depthLift: app.state.depthLift ?? null,
        // Raw document block: only a 4D worker consumes it, resolving its
        // typed-array plan in-realm before constructing the seeded orbit.
        // Flat Solid keeps today's material-only fold.
        ...(app.state.tiling ? { tiling: app.state.tiling } : {}),
        ...(app.state.balloonEcho ? { balloonEchoEnabled: true } : {}),
        // The entry 4D view, or undefined for the unchanged 3D path. Settled
        // manual edits later arrive through setFourDView.
        fourD,
      });
      return handle;
    },
    clearNotes: () => {
      // The fresh status model clears the previous memory fallback before the
      // worker reports its effective grid.
      // The arriving grid will replace this optimistic placeholder with its
      // measured centre-density verdict. Do not carry a previous system's
      // refusal through the first-frame gap.
      ui.setSolidBalloonAvailable(true);
    },
    resetProgress: () => {
      publishSampledSolidStatus(
        beginSampledSolidStatus(
          app.state.solid.resolution,
          app.state.solid.iterations,
        ),
      );
      renderProgress.restart("solid");
    },
    activate: () => {
      app.state = setRenderMode(app.state, "solid");
      timelineClip.solidWorks();
      trackAutoBackground(); // see the flame session's activate
      guides.refresh();
      refreshUi();
    },
    deactivate: () => {
      if (sampledSolidStatus.phase === "active") {
        publishSampledSolidStatus(
          endSampledSolidStatus(sampledSolidStatus, "cancelled"),
        );
      }
      activeSolidSeed = null;
      activeSolidNonFlat = false;
      activeSolidWorkerView = null;
      activeSolidGeometryFrame = null;
      retainSolidGeometryFrameOnNextEntry = false;
      activeSolidViewRevision = undefined;
      solidSeedOverride = null;
      leaveSampledSession(app, "solid", () => {
        scene.invalidate();
      });
    },
    // The first accumulated grid: the solid twin of the flame session's own
    // late-thumbnail correction.
    onFirstFrame: () => thumbnails.firstFrame("solid"),
  });
  function applySolidTilingEdit() {
    if (app.state.renderMode !== "solid") return;
    // Symmetry may have authored a dimensional transition while the active
    // session deliberately keeps its entry worker/frame. A later tiling or
    // Balloon edit cannot retarget that worker; keep the same adjacent
    // re-entry contract until regenerated Points establishes the new view.
    if (activeSolidNonFlat !== systemIsNonFlat(app.state)) return;
    if (activeSolidNonFlat) {
      if (activeSolidSeed !== null) solidSeedOverride = activeSolidSeed;
      retainSolidGeometryFrameOnNextEntry = true;
      solidSession.enter();
    } else {
      syncSolidTiling();
    }
  }

  function restart(reuseSeed: boolean) {
    if (reuseSeed && activeSolidSeed !== null)
      solidSeedOverride = activeSolidSeed;
    solidSession.enter();
  }
  return {
    solidSession,
    restart,
    applySolidTilingEdit,
    syncSolidTiling,
    commitView,
    get seed() {
      return activeSolidSeed;
    },
    get nonFlat() {
      return activeSolidNonFlat;
    },
    get status() {
      return sampledSolidStatus;
    },
  };
}
