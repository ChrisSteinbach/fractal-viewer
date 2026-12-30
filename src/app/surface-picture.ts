/**
 * Small square Surface pictures of scenes (`surface-picture-frame.ts` says of
 * what), drawn one after the other by one WebGPU renderer of its own. It does
 * not touch the live view's, and is let go of when no more are wanted.
 *
 * There is no WebGL twin: pictures that are only a help are not worth a
 * program that may take a minute to compile.
 */
import { surfaceExposureStops } from "../surface/real-light";
import {
  encodeExposedSurface,
  resolveSurfaceExposure,
  SURFACE_BYTE_TO_LIGHT,
  SURFACE_OUTPUT_GAMMA,
  surfaceLightFloats,
} from "../surface/surface-exposure";
import { fromSnapshot, type SceneSnapshot } from "./scene-snapshot";
import type { PictureView } from "../view/picture-view";
import { initialState } from "./state-initial";
import type { AppState } from "./state-model";
import { SurfaceComputeRenderer } from "../surface/surface-compute";
import type { SurfaceComputeFrame } from "../surface/surface-compute-types";
import type { SurfaceComputeSessionSystem } from "../surface/surface-compute-plan";
import { surfacePictureFrame } from "./surface-picture-frame";

/** The picture is traced so many times larger than it comes out. Fine dust needs
 * that, and a larger picture takes far less time than more samples of a small
 * one do: most of that time is waiting for the graphics card to answer. */
const SUPERSAMPLE = 3;

export interface SurfacePictureOptions {
  /** Pixels along each edge. */
  size: number;
  view: PictureView;
}

type CreateRenderer = typeof SurfaceComputeRenderer.create;
type Renderer = Pick<
  SurfaceComputeRenderer,
  "cancel" | "destroy" | "lost" | "renderFrame" | "setSystem"
>;

export class SurfacePictures {
  private renderer: Renderer | null = null;
  /** Whether it was made for a scene with lamps, which is compiled in. */
  private lamps = false;
  /** The graphics card gave up. Until the next {@link release} nothing more is
   * asked of it. */
  private broken = false;
  /** Moves on with every {@link skip}: what was under way is dropped. */
  private turn = 0;
  /** The picture being drawn. The next one waits: it would end this one. */
  private last: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly available: () => boolean,
    private readonly create: (
      ...args: Parameters<CreateRenderer>
    ) => Promise<Renderer> = (...args) =>
      SurfaceComputeRenderer.create(...args),
  ) {}

  /** The picture, from the top row down. Null when it was let go of, or cannot
   * be made: a scene Surface does not draw, no WebGPU, or a failure. */
  draw(
    scene: SceneSnapshot,
    options: SurfacePictureOptions,
  ): Promise<Uint8ClampedArray<ArrayBuffer> | null> {
    const { turn } = this;
    const picture = this.last.then(() =>
      turn === this.turn && !this.broken && this.available()
        ? this.trace(scene, options, turn)
        : null,
    );
    this.last = picture;
    return picture;
  }

  /** Nobody wants the picture under way any more. */
  skip(): void {
    this.turn += 1;
    this.renderer?.cancel();
  }

  /** Give the graphics card back. The next picture starts over. */
  release(): void {
    this.skip();
    this.renderer?.destroy();
    this.renderer = null;
    this.broken = false;
  }

  private async trace(
    scene: SceneSnapshot,
    { size, view }: SurfacePictureOptions,
    turn: number,
  ): Promise<Uint8ClampedArray<ArrayBuffer> | null> {
    try {
      const state = fromSnapshot(scene, initialState(false));
      const wanted = surfacePictureFrame(state, scene, {
        pixels: size * SUPERSAMPLE,
        view,
      });
      if (!wanted) return null;
      const lamps = state.surface.lighting !== undefined;
      const renderer = await this.rendererFor(wanted.system, lamps, turn);
      if (!renderer) return null;
      const { spec } = wanted;
      const how = { capture: true, motion: "clip" } as const;
      let frame = await renderer.renderFrame(spec, how);
      if (!frame && spec.realLight && turn === this.turn && !renderer.lost) {
        // Real light can fail where the ordinary light does not.
        frame = await renderer.renderFrame({ ...spec, realLight: 0 }, how);
      }
      if (turn !== this.turn) return null;
      this.broken = renderer.lost;
      return frame && developed(frame, state, size);
    } catch (error) {
      if (turn === this.turn) console.warn("No Surface picture.", error);
      return null;
    }
  }

  private async rendererFor(
    system: SurfaceComputeSessionSystem,
    lamps: boolean,
    turn: number,
  ): Promise<Renderer | null> {
    const kept = this.renderer;
    if (
      kept &&
      !kept.lost &&
      lamps === this.lamps &&
      kept.setSystem(system) === null
    ) {
      return kept;
    }
    kept?.destroy();
    this.renderer = null;
    const { target, colors, trapIndices, materials } = system;
    let made: Renderer;
    try {
      made = await this.create(target, colors, trapIndices, {
        materials,
        lighting: lamps,
      });
    } catch (error) {
      this.broken = turn === this.turn;
      throw error;
    }
    if (turn !== this.turn) {
      made.destroy();
      return null;
    }
    this.renderer = made;
    this.lamps = lamps;
    return made;
  }
}

/** The picture that comes out, from the top row down: the renderer's rows start
 * at the bottom. Pixels are averaged as light, the way its samples are. */
function developed(
  frame: SurfaceComputeFrame,
  { surface }: AppState,
  size: number,
): Uint8ClampedArray<ArrayBuffer> {
  const exposure = resolveSurfaceExposure(
    surfaceExposureStops(surface, frame.realLight !== undefined),
  );
  const { width, height, pixels } = frame;
  const light = exposure && frame.light && surfaceLightFloats(frame.light);
  const ratio = width / size;
  const mean = new Float32Array(size * size * 4);
  for (let y = 0, from = 0; y < height; y++) {
    const row = (size - 1 - Math.floor(y / ratio)) * size;
    for (let x = 0; x < width; x++, from += 4) {
      const to = (row + Math.floor(x / ratio)) * 4;
      for (let c = 0; c < 3; c++) {
        mean[to + c] += light
          ? light[from + c]
          : SURFACE_BYTE_TO_LIGHT[pixels[from + c]];
      }
    }
  }
  const out = new Uint8ClampedArray(mean.length).fill(255);
  const share = 1 / (ratio * ratio);
  if (light) {
    encodeExposedSurface(mean, 4, share, exposure, new Uint8Array(out.buffer));
  } else {
    for (let at = 0; at < out.length; at++) {
      if (at % 4 === 3) continue;
      out[at] = 255 * Math.pow(mean[at] * share, 1 / SURFACE_OUTPUT_GAMMA);
    }
  }
  return out;
}
