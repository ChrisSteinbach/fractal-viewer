/**
 * Real light over a compute session (`real-light-compute.ts` is the engine):
 * the lens and view arithmetic, what of the session an engine picture is made
 * from, and the pictures themselves. It submits no work of its own; the
 * engine does.
 */

import { blockTree, packBlocks } from "../fractal/block-de";
import {
  REAL_LIGHT_CELLS,
  REAL_LIGHT_LENS_VIEWS,
  REAL_LIGHT_PASSES,
  REAL_LIGHT_PATHS,
  realLightBlur,
  type RealLightLens,
  realLightMistDensity,
  resolveRealLightRig,
} from "../fractal/real-light";
import { REAL_LIGHT_BEHIND } from "../fractal/real-light-gpu";
import { FOOTPRINT_DEPTH_FLOOR } from "../fractal/surface-de-state";
import { packSurfaceGpuShade } from "../fractal/surface-de-gpu-shade";
import {
  type SurfaceLight,
  surfaceLightFloats,
} from "../fractal/surface-exposure";
import {
  surfaceOpacityPasses,
  type SurfaceOpacityState,
} from "../fractal/surface-opacity";
import type { Vec3 } from "../fractal/vec";
import { reachOfBlur, rowsForBlur } from "./real-light-blur";
import {
  REAL_LIGHT_CLIP_VIEWS,
  RealLightCompute,
  type RealLightWatch,
} from "./real-light-compute";
import type { RealLightShape, RealLightView } from "./real-light-view";
import {
  encodeSurfaceComputeHdr,
  NO_PIXELS,
  subPixelSample,
} from "./surface-compute-samples";
import type { SurfaceComputeSystem } from "./surface-compute-system";
import type { SurfaceComputeTables } from "./surface-compute-tables";
import {
  isDescentTarget,
  isForwardTarget,
  type SurfaceComputeAnyTarget,
} from "./surface-compute-target";
import type {
  SurfaceComputeFrame,
  SurfaceComputeFrameOptions,
  SurfaceComputeFrameSpec,
} from "./surface-compute-types";
import {
  surfaceComputeParamsPacker,
  surfaceComputeRunParams,
  surfaceComputeShadeParams,
  type SurfaceComputeShadeSession,
} from "./surface-compute-uniforms";

/** Camera positions of a finished picture in real light: the scene's own
 * samples. A lens takes more, and at least as many as a clip has, or single
 * ones would show. */
function realLightStillViews(samples: number, lens: boolean): number {
  const views = Math.max(1, Math.floor(samples));
  return lens
    ? Math.max(REAL_LIGHT_CLIP_VIEWS, views * REAL_LIGHT_LENS_VIEWS)
    : views;
}

/** The lens that real light looks through, or null for none. */
function realLightLensOf(spec: SurfaceComputeFrameSpec): RealLightLens | null {
  const { camForward: ahead, focusDepth: focus, lensBlur: blur = 0 } = spec;
  return blur > 0 ? { ahead, focus, blur } : null;
}

/** Rows that a band of a saved picture may be traced with on either side of its
 * own, for the blur of what is in them ({@link rowsForBlur}). The fewest camera
 * positions reach farthest. */
export function surfaceComputeLensRows(spec: SurfaceComputeFrameSpec): number {
  const lens = realLightLensOf(spec);
  const picture = {
    height: spec.bgExtent?.[1] ?? spec.height,
    pixelAngle: spec.tracePixelEps,
  };
  const blur = lens && realLightBlur(lens, picture, REAL_LIGHT_CLIP_VIEWS);
  return blur ? reachOfBlur(blur) : 0;
}

/** How the light paths of a finished picture in real light are shared out over
 * its camera positions, of which it needs so many or as many passes. A lens
 * takes more positions, but no more paths. */
export function realLightPasses(
  views: number,
  least: number,
  lens: boolean,
): { passesPerView: number; paths: number } {
  const passesPerView = Math.ceil(least / views);
  const paths = REAL_LIGHT_PATHS / REAL_LIGHT_PASSES;
  if (!lens) return { passesPerView, paths };
  const without = views / REAL_LIGHT_LENS_VIEWS;
  const usual = without * Math.ceil(least / without);
  return {
    passesPerView,
    paths: Math.ceil((paths * usual) / (views * passesPerView)),
  };
}

/** How many pixels of a picture in real light are covered. */
function coveredCounts(layers: Uint8Array): SurfaceComputeFrame["counts"] {
  let hit = 0;
  for (let p = 0; p < layers.length; p += 4) if (layers[p] > 0) hit++;
  const miss = layers.length / 4 - hit;
  return { hit, miss, exhausted: 0, active: 0, plane: 0 };
}

/** `?reallightreference[=paths]`: a diagnostic that sends real light through
 * the exact shape, one path a pass so no job runs long. How many paths a
 * pixel gets, or 0 for the usual light. */
const realLightReference = (): number => {
  if (typeof location === "undefined") return 0;
  const asked = new URLSearchParams(location.search).get("reallightreference");
  return asked === null ? 0 : Math.max(0, Number(asked)) || REAL_LIGHT_PATHS;
};

/**
 * How deep real light's copy descends for cells of this side: to pieces half
 * a cell wide, which is as fine as such cells can show. The full depth is for
 * the picture; on a Mandelbox KIFS it costs a copy 400 times as much and
 * changes no cell. A shape with emitters or a schedule keeps its full depth,
 * because its levels are not all alike.
 */
export function realLightCopyDepth(
  target: SurfaceComputeAnyTarget,
  maxDepth: number,
  cell: number,
): number {
  if (!isDescentTarget(target)) return maxDepth;
  const { de } = target;
  if (de.schedule || de.condensation || de.maps.length === 0) return maxDepth;
  const levels = Math.ceil(
    Math.log(cell / (4 * de.boundingRadius)) / Math.log(de.slowestSigma),
  );
  return Math.min(maxDepth, Math.max(FOOTPRINT_DEPTH_FLOOR, levels));
}

/** What of a live session a real-light picture is drawn from. */
export interface SurfaceComputeRealLightSession {
  readonly device: GPUDevice;
  readonly system: SurfaceComputeSystem;
  readonly tables: SurfaceComputeTables;
  readonly shade: SurfaceComputeShadeSession;
  /** Make the frame's bind groups again after a backdrop texture was
   * replaced. */
  readonly rebind: () => void;
}

/**
 * A session's real light: the engine that the first picture asking for it
 * makes, what the engine is told of a frame, and the pictures it draws. The
 * caller's `alive` is the cancellation boundary; this class never decides it.
 */
export class SurfaceComputeRealLight {
  private made: RealLightCompute | null = null;

  constructor(private readonly session: SurfaceComputeRealLightSession) {}

  private engine(): RealLightCompute {
    const { device, tables } = this.session;
    return (this.made ??= new RealLightCompute(device, {
      balloon: tables.balloonLutTex !== null,
      mesh: tables.meshSdfTex !== null,
    }));
  }

  /** Compile real light while the first previews are drawn, so the first
   * finished picture need not wait for it. `thick` is whether the 4D slice
   * has a thickness. */
  prepare(thick: boolean): void {
    const { realLightSource, target } = this.session.system;
    if (realLightSource === null) return;
    this.engine()
      .prepare(realLightSource(thick).code, isForwardTarget(target))
      // The picture itself meets the same failure and reports it.
      .catch(() => undefined);
  }

  /** Real light was switched off, and what it keeps is of no more use. */
  release(): void {
    this.made?.release();
  }

  /** Destroy the engine, if one was made. */
  destroy(): void {
    this.made?.destroy();
  }

  /** Destroy an engine that failed; a later picture makes a fresh one. */
  discard(): void {
    this.made?.destroy();
    this.made = null;
  }

  /**
   * A picture drawn with real light: the branch that leaves the classic
   * frame loop out altogether. A finished one has `opts.samples`
   * camera positions; the light paths of a pixel are spread over them, so more
   * of them cost little. One of many (`opts.motion`) reads its light from
   * cells. The light is always linear, and a camera exposure develops it like
   * any lit picture. With `spec.realLight` below 1 it is the real part of a
   * mixed one.
   */
  async picture(
    spec: SurfaceComputeFrameSpec,
    opts: SurfaceComputeFrameOptions,
    /** False once the caller's frame was superseded, lost or destroyed. */
    alive: () => boolean,
  ): Promise<SurfaceComputeFrame | null> {
    const { motion, samples = 1 } = opts;
    const { height, bgOffset: [x, bottom] = [0, 0] } = spec;
    const states =
      motion === "live"
        ? this.session.system.opacityStates.preview
        : this.session.system.opacityStates.full;
    const lens = realLightLensOf(spec);
    const still = realLightStillViews(samples, lens !== null);
    const views = surfaceOpacityPasses(
      states.length,
      motion === "live"
        ? 1
        : motion === "clip"
          ? REAL_LIGHT_CLIP_VIEWS
          : // A lens in exact light: every path from a place of its own on it.
            lens
            ? Math.max(realLightReference(), still)
            : still,
    );
    const full = spec.bgExtent?.[1] ?? height;
    const picture = { height: full, pixelAngle: spec.tracePixelEps };
    const blur = lens && realLightBlur(lens, picture, views / states.length);
    const rows = blur
      ? rowsForBlur(blur, { bottom, height }, full)
      : { bottom, height };
    const wide: SurfaceComputeFrameSpec =
      rows.height === height
        ? spec
        : { ...spec, height: rows.height, bgOffset: [x, rows.bottom] };
    const frame = await this.draw(wide, opts, alive, { states, views, lens });
    if (!frame || wide === spec) return frame;
    const from = spec.width * (bottom - rows.bottom) * 4;
    const to = from + spec.width * height * 4;
    const layers = frame.layers.slice(from, to);
    return {
      ...frame,
      pixels: frame.pixels.slice(from, to),
      light: frame.light?.slice(from, to),
      layers,
      height,
      counts: coveredCounts(layers),
    };
  }

  /** The place that the one-pixel picture `one` shows, in exact light: null
   * for the backdrop. Only for a session that has a real-light source. */
  async place(
    one: SurfaceComputeFrameSpec,
    alive: () => boolean,
  ): Promise<Vec3 | null> {
    const { system } = this.session;
    const states = system.opacityStates.preview;
    const state = states.find(({ leads }) => leads)!;
    if (states.length > 1) system.writeOpacityState(state);
    const { view, shapeOf } = this.scene(one, states, null);
    return this.engine().look(shapeOf(state), view, alive);
  }

  /** What the engine is told of a frame: the view, and the shape in each state
   * of its faded maps. */
  private scene(
    spec: SurfaceComputeFrameSpec,
    states: readonly SurfaceOpacityState[],
    lens: RealLightLens | null,
  ): {
    view: RealLightView;
    shapeOf: (state: SurfaceOpacityState) => RealLightShape;
  } {
    const { system, tables, shade: session, rebind } = this.session;
    tables.uploadLightingBackground(spec.lightingBackground, rebind);
    tables.uploadRamps(spec);
    const { target } = system;
    const { width, height, realLight: share = 1 } = spec;
    const thick = (spec.view4?.sliceHalfW ?? 0) > 0;
    const pack = surfaceComputeParamsPacker(target, spec);
    const run = surfaceComputeRunParams(spec, 0, 0);
    // The copy is of the shape alone, so its numbers name no camera and no
    // tier: a view that starts to move keeps the finished picture's.
    const copyParams = (cell: number): ArrayBuffer =>
      pack({
        ...run,
        marchSteps: 0,
        maxDepth: realLightCopyDepth(target, spec.maxDepth, cell),
        hitFloor: 0,
        focusDepth: 0,
        pose: {
          ...run.pose!,
          ro: [0, 0, 0],
          fwd: [0, 0, -1],
          aspect: 1,
          rasterWidth: 1,
          rasterHeight: 1,
          pixelEps: 1e-3,
        },
      });
    const params = pack(run);
    // Offset 24, which every core packs from its own idea of the radius.
    const visibleRadius = new Float32Array(params)[6];
    const shade = surfaceComputeShadeParams(
      session,
      spec,
      [0.5, 0.5],
      undefined,
      undefined,
    );
    const floor = spec.groundPlane;
    const rig = resolveRealLightRig(spec.lightDir, spec.lighting);
    const { code, pieces } = system.realLightSource!(thick);
    const key = [
      system.mapsKey,
      thick,
      ...new Uint32Array(copyParams((2 * visibleRadius) / REAL_LIGHT_CELLS)),
      shade.colorSource,
      shade.colorSpeed,
      shade.balloonPalette,
      spec.balloonTint,
      spec.balloonTintStrength,
      shade.patternCalibration,
      spec.lutVersion,
      spec.balloonLutVersion,
    ].join("|");
    const view: RealLightView = {
      width,
      height,
      imageOffset: spec.bgOffset ?? [0, 0],
      imageExtent: spec.bgExtent ?? [width, height],
      invProjView: spec.invProjView,
      eye: spec.camPos,
      pixelAngle: spec.tracePixelEps,
      rig,
      behind: rig.sky
        ? REAL_LIGHT_BEHIND.sky
        : spec.lightingBackground
          ? REAL_LIGHT_BEHIND.image
          : REAL_LIGHT_BEHIND.gradient,
      floor: floor
        ? {
            fadeStart: floor.fadeStart,
            fadeEnd: floor.fadeEnd,
            center: [floor.ballCenter[0], floor.ballCenter[2]],
            glow: floor.emission ?? 0,
            key: [
              floor.albedo,
              floor.pattern,
              floor.tileScale,
              floor.pentagridWire,
            ].join("|"),
            // The same few shapes, moving or not, or the floor would jump.
            ...(states.length > 1
              ? {
                  shapes: {
                    key: JSON.stringify([key, system.opacityStates.preview]),
                    of: system.opacityStates.preview.map((state) => ({
                      weight: state.weight,
                      choose: () => system.writeOpacityState(state),
                    })),
                  },
                }
              : {}),
            ...(share < 1 ? { rising: { from: floor.y, share } } : {}),
          }
        : null,
      radius: visibleRadius,
      mist: realLightMistDensity(spec.mist, visibleRadius),
      lens,
    };
    const shapeOf = (state: SurfaceOpacityState): RealLightShape => ({
      code,
      maps: system.mapsBuf,
      blocks: packBlocks(isDescentTarget(target) ? blockTree(target.de) : null),
      shadeMaps: system.shadeMapsBuf,
      lut: tables.lutTex,
      sampler: tables.lutSamp,
      balloonLut: tables.balloonLutTex,
      mesh: tables.meshSdfTex,
      backdrop: spec.lightingBackground ? tables.lightingBackgroundTex : null,
      params,
      copyParams,
      shade: packSurfaceGpuShade(shade),
      radius: visibleRadius,
      leaps: isForwardTarget(target),
      pieces,
      key: `${state.hidden.map(Number).join("")}|${key}`,
      // One session draws one shape, or on a Timeline leg its next step.
      kin: String(thick),
    });
    return { view, shapeOf };
  }

  private async draw(
    spec: SurfaceComputeFrameSpec,
    opts: SurfaceComputeFrameOptions,
    alive: () => boolean,
    {
      states,
      views,
      lens,
    }: {
      states: readonly SurfaceOpacityState[];
      views: number;
      lens: RealLightLens | null;
    },
  ): Promise<SurfaceComputeFrame | null> {
    const { system } = this.session;
    if (system.realLightSource === null || !alive()) return null;
    const start = performance.now();
    const engine = this.engine();
    const { view, shapeOf } = this.scene(spec, states, lens);
    const { motion } = opts;
    const viewsPerState = views / states.length;
    const exact = realLightReference();
    const { width, height } = spec;
    const rays = width * height;
    /** The mean over the opacity states, or the one state's own light. */
    let light: SurfaceLight | null = null;
    let layers: Uint8Array | null = null;
    let jobs = 0;
    let done = 0;
    const spent: NonNullable<SurfaceComputeFrame["realLight"]> = {
      copyMs: 0,
      viewMs: 0,
      lightMs: 0,
      worstMs: 0,
      worstJob: "",
      fixedMs: 0,
      floorY: null,
    };
    for (let s = 0; s < states.length; s++) {
      const state = states[s];
      if (states.length > 1) system.writeOpacityState(state);
      const shape = shapeOf(state);
      const watch: RealLightWatch = {
        alive,
        onWork: (fraction) => {
          done = ((s + fraction) / states.length) * rays;
          opts.onHeldProgress?.(done, rays);
        },
      };
      const frame =
        motion === "live"
          ? await engine.move(shape, view, watch, {
              index: s,
              count: states.length,
            })
          : motion === "clip"
            ? await engine.film(
                shape,
                view,
                { views: viewsPerState, jitter: subPixelSample },
                alive,
              )
            : await engine.render(
                shape,
                {
                  ...view,
                  views: viewsPerState,
                  jitter: subPixelSample,
                  ...(exact
                    ? { passesPerView: Math.ceil(exact / views), paths: 1 }
                    : realLightPasses(
                        viewsPerState,
                        Math.max(4, REAL_LIGHT_PASSES / states.length),
                        lens !== null,
                      )),
                  exact: exact > 0,
                },
                {
                  ...watch,
                  // One state alone is a picture with a faded map solid or
                  // gone, and a capture shows nothing before its end.
                  ...(opts.onProgress && !opts.capture && states.length === 1
                    ? {
                        onSharp: ({ light, layers }) =>
                          opts.onProgress?.(
                            opts.lightOnly
                              ? NO_PIXELS
                              : encodeSurfaceComputeHdr(light),
                            layers,
                            done,
                            rays,
                            light,
                          ),
                      }
                    : {}),
                },
              );
      if (!frame) return null;
      const { timings } = engine;
      spent.copyMs += timings.copyMs;
      spent.viewMs += timings.viewMs;
      spent.lightMs += timings.lightMs;
      spent.fixedMs += timings.fixedMs;
      spent.floorY ??= frame.floorY;
      if (timings.worstMs > spent.worstMs) {
        spent.worstMs = timings.worstMs;
        spent.worstJob = timings.worstJob;
      }
      for (const job of Object.values(timings.jobs)) jobs += job.count;
      if (states.length === 1) {
        light = frame.light;
      } else {
        const one = surfaceLightFloats(frame.light);
        const mean: SurfaceLight = (light ??= new Float32Array(rays * 4));
        for (let p = 0; p < mean.length; p++) mean[p] += state.weight * one[p];
      }
      if (layers === null) layers = frame.layers;
      else if (state.leads) layers.set(frame.layers);
    }
    if (light === null || layers === null) return null;
    return {
      pixels: opts.lightOnly ? NO_PIXELS : encodeSurfaceComputeHdr(light),
      light,
      layers,
      width,
      height,
      wallMs: performance.now() - start,
      gpuMs: spent.copyMs + spent.viewMs + spent.lightMs,
      marchMs: spent.copyMs + spent.viewMs,
      shadeMs: spent.lightMs,
      realLight: spent,
      passes: jobs,
      truncated: false,
      ...(states.length > 1 ? { opacityStates: states.length } : {}),
      counts: coveredCounts(layers),
      exhaustedIndices: [],
    };
  }
}
