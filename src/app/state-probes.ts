/**
 * The read-only disclosures a verification script can ask the app for:
 * `?surfacestate` publishes `window.__surfaceState()`, `?glassstate`
 * `window.__glassState()` and `?backdropstate` `window.__backdropState()`. The query survives the isolation reload
 * with the rest of the URL, so a script that asked for one keeps it.
 */

import type { SurfaceScene } from "../surface/surface-scene";
import { glassCoreZoom } from "../glass/glass-core";
import type { ResolvedLatticePresentation } from "../shape/lattice-march";
import type { FloorPentagrid } from "../look/pentagrid-floor";
import type { FourDView } from "../view/four-d-view";
import type { createGlassSession } from "./glass-session";
import type { createSceneBackdrop } from "./scene-backdrop";
import type { OrbitCamera } from "../view/orbit";
import type { FractalScene } from "./scene";
import type { AppState, RenderMode } from "./state-model";
import type { SurfaceFrames } from "./surface-frames";
import type { SurfaceMotionBlock } from "./surface-motion-block";
import type { SurfaceRayCensus } from "../surface/surface-ray-census";
import type { SurfaceSession } from "./surface-session";

/**
 * The shape `?surfacestate` publishes as `window.__surfaceState()` — a
 * read-only snapshot of the surface render's settle machinery, so a
 * verification script can wait for the TRUE settled state instead of
 * inferring it from the canvas.
 *
 * "Pixels stopped changing" is NOT that state: strip pacing (the
 * strip-planner evidence chain) and the compute path's pass sizing are both
 * MEASURED, so a poll cadence can freeze a timing-dependent MIX of preview
 * and settle pixels — the reason a naive run-to-run A/B of this renderer
 * measured 2.9% differing pixels and carried no signal. Nor is the
 * `#surfaceProgress` row: it hides both BEFORE a job arms and after one
 * finishes. `settled` below is the latch main.ts already keeps for the
 * recorder's parked repaints — the settle target holds a COMPLETED
 * full-quality frame for the CURRENT, uninvalidated view — so a script that
 * polls it cannot miss the edge, whichever engine owns the session.
 *
 * Diagnostics only, absent unless the URL asks (the `?flameperf` /
 * `?surfperf` convention), and it only READS live state: nothing here can
 * change what gets drawn.
 */
/** One floor as a renderer receives it, for the state probes. A field
 * the renderer's payload leaves out reads null. */
interface FloorProbe {
  pattern: number | null;
  tileScale: number | null;
  emission: number | null;
  albedo: number[] | null;
  pentagrid: FloorPentagrid | null;
}

function floorProbe(
  floor: {
    pattern?: number;
    tileScale?: number;
    emission?: number;
    albedo?: readonly number[];
    pentagrid?: FloorPentagrid;
  } | null,
): FloorProbe | null {
  return floor
    ? {
        pattern: floor.pattern ?? null,
        tileScale: floor.tileScale ?? null,
        emission: floor.emission ?? null,
        albedo: floor.albedo ? [...floor.albedo] : null,
        pentagrid: floor.pentagrid ?? null,
      }
    : null;
}

interface SurfaceStateProbe {
  /** The live render mode; "surface" exactly while a session runs. */
  mode: RenderMode;
  /** Which engine owns the session — null outside surface mode. */
  engine: "compute" | "webgl" | null;
  /** Only exact sphere inversion uses an optical boundary query. */
  opticsBackend: "sphereInversion" | null;
  /** The renderer actually executing this surface session. */
  backend: { label: string | null; software: boolean } | null;
  /** Exact terminal statuses for the current completed settle pass. */
  census: SurfaceRayCensus | null;
  lightingVisibility?: { exhausted: number; invalid: number } | null;
  /** The session has presented a frame a thumbnail can reuse. */
  firstFrame: boolean;
  /** The live session's identity: every session entry bumps it. */
  session: number;
  /** The continuous-motion block running in the session, or null:
   * `session` is the one it swaps into, `swappable` whether its kind swaps
   * in place, `leg` whether an inside leg is in flight. `pose` is what the
   * block clock turns: the 3D orbit's theta, or the 4D rotor pair's eight
   * components (p then q). `camera` is the rest of the orbit camera, which
   * only a leg's glide moves, and `sliceW` the world plane the 4D tracer
   * draws (null in 3D). `blend` is the last accepted swap's leg
   * parameter, `onDocument` whether that swap installed the document's
   * own system, and `maps` how many active maps it installed (each null
   * before the block's first swap). */
  motionBlock: {
    session: number;
    swappable: boolean;
    leg: boolean;
    pose: number[];
    camera: {
      target: number[];
      radius: number;
      phi: number;
      fov: number;
      roll: number;
    };
    sliceW: number | null;
    blend: number | null;
    onDocument: boolean | null;
    maps: number | null;
  } | null;
  /** Block swaps accepted over the page's life. */
  motionBlockSwaps: number;
  /** Block session entries over the page's life. */
  motionBlockEntries: number;
  /** The veil a dipping leg lays over the canvas, or null. */
  veil: FractalScene["veil"]["shown"];
  /** How much of the session's picture is in real light, 0 to 1. */
  realLight: number;
  /** The floors Solid and Surface are handed right now (scene.ts's
   * `presentationFloors`), in any mode: null where that renderer draws
   * none. Pattern is the numeric code (0 plain, 1 checker, 2 Penrose). */
  floors: {
    solid: FloorProbe | null;
    surface: FloorProbe | null;
  };
  /** A COMPLETED full-quality frame is on screen for the current view.
   * Any invalidation clears it. */
  settled: boolean;
  /** A settle verdict the tier clock fired while a preview was still in
   * flight, waiting for that preview to finish. */
  settlePending: boolean;
  /** The installed empty-space grid, or null while marching without one. */
  grid: SurfaceScene["surfaceGridInfo"] | null;
  /** A preview frame (compute) or preview strip job (WebGL) is in flight. */
  previewActive: boolean;
  /** The full-quality frame (compute) or settle strip job (WebGL) is in
   * flight. */
  settleActive: boolean;
  /** Renderer-only lattice presentation resolved for this session. Null for
   * untiled/finite sessions; never persisted in the scene hash. */
  latticePresentation: ResolvedLatticePresentation | null;
  /** `?stripdiag` adds host-only pump/cap/fence observations, including the
   * outer scheduler gates that can leave rAF live without pumping a job. */
  strips?:
    | (NonNullable<ReturnType<SurfaceScene["surfaceStripDiagnostics"]>> & {
        scheduler: {
          offlineExport: boolean;
          captureFlight: boolean;
          needsRender: boolean;
          previewPending: boolean;
        };
      })
    | null;
}

declare global {
  interface Window {
    __surfaceState?: () => SurfaceStateProbe;
  }
}

type GlassSession = ReturnType<typeof createGlassSession>;
type SceneBackdrop = ReturnType<typeof createSceneBackdrop>;

export interface StateProbeDeps {
  state: () => AppState;
  orbit: OrbitCamera;
  scene: FractalScene;
  glass: Pick<GlassSession, "flight">;
  glassSession: Pick<GlassSession["glassSession"], "hasFirstFrame">;
  surfaceActive: () => boolean;
  surfaceSession: Pick<SurfaceSession, "facts" | "hasFirstFrame" | "serial">;
  surfaceFrames: Pick<
    SurfaceFrames,
    "compute" | "settle" | "captureHeld" | "firstPreviewDue"
  >;
  surfaceMotion: Pick<SurfaceMotionBlock, "report" | "swaps" | "entries">;
  fourDView: Pick<FourDView, "pose">;
  timelineClip: { drives: boolean };
  webgl: { label: string | null; software: boolean };
  backdrop: Pick<
    SceneBackdrop,
    "busy" | "source" | "flameBackdropView" | "delivered"
  >;
  points: { fourD: boolean };
}

/** Install whichever disclosures the query string asks for. */
export function installStateProbes(search: string, deps: StateProbeDeps): void {
  const query = new URLSearchParams(search);
  if (query.has("backdropstate")) {
    Object.assign(window, {
      __backdropState: () => ({
        busy: deps.backdrop.busy,
        shown: deps.backdrop.source === "flame",
        fourD: deps.points.fourD,
        view: deps.backdrop.flameBackdropView(),
        delivered: deps.backdrop.delivered,
        ...deps.scene.flameBackdropPlacement(),
      }),
    });
  }
  if (query.has("glassstate")) {
    Object.assign(window, {
      __glassState: () => glassState(deps),
    });
  }
  if (query.has("surfacestate")) {
    const stripDiagnostics = query.has("stripdiag");
    window.__surfaceState = () => surfaceState(deps, stripDiagnostics);
  }
}

function glassState(deps: StateProbeDeps) {
  const flight = deps.glass.flight;
  return {
    mode: deps.state().renderMode,
    firstFrame: deps.glassSession.hasFirstFrame,
    settled: !!flight?.settled && flight.settled === flight.input?.goal,
    formula: !!flight?.input?.picture.formula,
    dimension: flight?.input?.picture.pose ? 4 : 3,
    pose: flight?.input?.picture.pose ?? null,
    camera: flight?.input?.picture.frame.camera ?? null,
    zoom:
      flight?.input &&
      glassCoreZoom(
        flight.input.picture.ball.extent,
        deps.orbit.target,
        flight.input.picture.frame.camera,
      ),
    revision: flight?.revision ?? 0,
    // The look, surroundings and room the current picture was built
    // with: the room's pattern is -1 for no floor.
    look: flight?.input?.picture.settings.look ?? null,
    surroundings: flight?.input?.picture.settings.surroundings ?? null,
    room: (() => {
      const room = flight?.input?.picture.frame.room;
      return room
        ? floorProbe({
            pattern: room.pattern,
            tileScale: room.tileScale,
            emission: room.emission,
            albedo: room.floorAlbedo,
            pentagrid: room.pentagrid?.block,
          })
        : null;
    })(),
    previewCount: flight?.previewCount ?? 0,
    timing: flight?.timing,
    software: flight?.device?.gpu.software,
    adapter: flight?.device?.gpu.label,
  };
}

function surfaceState(
  deps: StateProbeDeps,
  stripDiagnostics: boolean,
): SurfaceStateProbe {
  const inSurface = deps.surfaceActive();
  const compute = inSurface ? deps.surfaceFrames.compute.renderer : null;
  // A synchronous edit invalidates the current picture before the next
  // animation frame consumes the trace dirty bit.
  const completed = deps.surfaceFrames.settle.done && !deps.scene.needsRender;
  const census =
    !inSurface || !completed
      ? null
      : compute !== null
        ? deps.surfaceFrames.settle.census
        : deps.scene.surface.surfaceRayCensus;
  const strips =
    stripDiagnostics && inSurface && compute === null
      ? deps.scene.surface.surfaceStripDiagnostics()
      : null;
  return {
    mode: deps.state().renderMode,
    engine: !inSurface ? null : compute !== null ? "compute" : "webgl",
    // The session's decided boundary backend (the stamp the GLSL
    // fallback's material carries and the compute spec packs) — the
    // lane-live signal the transport gates read: a transmission
    // fixture is live only where the routing ADMITTED the session.
    opticsBackend: !inSurface
      ? null
      : (deps.surfaceSession.facts.opticsBackend ?? null),
    backend: !inSurface
      ? null
      : compute !== null
        ? {
            label: compute.adapterLabel ?? null,
            software: compute.software,
          }
        : { label: deps.webgl.label, software: deps.webgl.software },
    // Return a fresh object so a diagnostics consumer cannot mutate the
    // retained evidence for the live session.
    census: census === null ? null : { ...census },
    ...(deps.state().surface.lighting
      ? {
          lightingVisibility:
            compute !== null &&
            completed &&
            deps.surfaceFrames.settle.lightingVisibility !== null
              ? { ...deps.surfaceFrames.settle.lightingVisibility }
              : null,
        }
      : {}),
    firstFrame: deps.surfaceSession.hasFirstFrame,
    // Which session is live (every entry bumps it) and the
    // continuous-motion block running in it: a block leg that morphs in
    // place adds swaps without moving the session.
    session: deps.surfaceSession.serial,
    motionBlock: (() => {
      const block = deps.surfaceMotion.report();
      const { p, q } = deps.fourDView.pose().pair;
      return (
        block && {
          ...block,
          pose: block.fourD ? [...p, ...q] : [deps.orbit.spherical.theta],
          camera: {
            target: [...deps.orbit.target],
            radius: deps.orbit.spherical.radius,
            phi: deps.orbit.spherical.phi,
            fov: deps.orbit.fov,
            roll: deps.orbit.roll,
          },
          sliceW: deps.surfaceSession.facts.is4D
            ? deps.scene.surface.surfaceSliceW
            : null,
        }
      );
    })(),
    motionBlockSwaps: deps.surfaceMotion.swaps,
    realLight: inSurface ? deps.scene.surface.surfaceRealLightShown : 0,
    motionBlockEntries: deps.surfaceMotion.entries,
    // The veil a dipping leg lays over the canvas (leg-dip.ts), as the
    // next paint draws it, or null.
    veil: deps.scene.veil.shown,
    floors: (() => {
      const floors = deps.scene.presentationFloors();
      return {
        solid: floorProbe(floors.solid),
        surface: floorProbe(floors.surface),
      };
    })(),
    settled: completed,
    settlePending: deps.surfaceFrames.settle.due,
    // The installed empty-space grid's identity (resolution, halfExtent,
    // live enabled flag) — which grid was actually built is the fact a
    // boot-to-boot determinism investigation reads, and the worker's
    // pilot may deliver a resolution the request only named as a
    // ceiling. Null while none is installed (gridless marching).
    grid: inSurface ? deps.scene.surface.surfaceGridInfo : null,
    previewActive:
      compute !== null
        ? deps.surfaceFrames.compute.previewActive
        : deps.scene.surface.surfacePreviewActive,
    settleActive:
      compute !== null
        ? deps.surfaceFrames.compute.finishInFlight
        : deps.scene.surface.surfaceSettleActive,
    latticePresentation: inSurface
      ? deps.surfaceSession.facts.latticePresentation === null
        ? null
        : { ...deps.surfaceSession.facts.latticePresentation }
      : null,
    ...(stripDiagnostics
      ? {
          strips: strips
            ? {
                ...strips,
                scheduler: {
                  offlineExport: deps.timelineClip.drives,
                  captureFlight: deps.surfaceFrames.captureHeld,
                  needsRender: deps.scene.needsRender,
                  previewPending: deps.surfaceFrames.firstPreviewDue,
                },
              }
            : null,
        }
      : {}),
  };
}
