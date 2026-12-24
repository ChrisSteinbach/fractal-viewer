/**
 * Blurs what is out of focus in a picture of real light, with the passes of
 * `fractal/real-light-lens.ts`. Each camera position's light is put away as soon
 * as it is there, and when all are done the picture is put together from it.
 */
import type { RealLightBlur } from "../fractal/real-light";
import {
  REAL_LIGHT_BINDING as B,
  REAL_LIGHT_TILE,
} from "../fractal/real-light-gpu";
import {
  REAL_LIGHT_LENS_BINDING as L,
  REAL_LIGHT_LENS_FIRST,
  realLightLensBytes,
  realLightLensWgsl,
} from "../fractal/real-light-lens";
import type { RealLightCopies } from "./real-light-copy";
import type { RealLightJobs } from "./real-light-jobs";

/** Kinds of job, in their order. */
export const REAL_LIGHT_BLUR_JOBS = [
  "sort",
  "reach",
  "smooth",
  "behind",
  "blend",
] as const;
type Pass = (typeof REAL_LIGHT_BLUR_JOBS)[number];
type BlurPipelines = Record<Pass, GPUComputePipeline>;
const ENTRIES: Record<Pass, string> = {
  sort: "realLightSort",
  reach: "realLightReach",
  smooth: "realLightSmooth",
  behind: "realLightBehind",
  blend: "realLightBlend",
};
/** Tiles that one workgroup of the pass "reach" looks around. */
const REACH_GROUP = 64;

export class RealLightBlurs {
  private readonly layout: GPUBindGroupLayout;
  /** For pictures in half floats, and for the others. */
  private readonly made = new Map<boolean, Promise<BlurPipelines>>();

  constructor(
    private readonly jobs: RealLightJobs,
    private readonly copies: RealLightCopies,
  ) {
    const buffer = (
      binding: number,
      type: GPUBufferBindingType = "storage",
    ): GPUBindGroupLayoutEntry => ({
      binding,
      visibility: GPUShaderStage.COMPUTE,
      buffer: { type },
    });
    this.layout = jobs.device.createBindGroupLayout({
      label: "real-light blur",
      entries: [
        buffer(B.frame, "uniform"),
        buffer(B.job, "uniform"),
        buffer(B.pixels),
        ...Object.values(L).map((binding) => buffer(binding)),
      ],
    });
  }

  private prepare(halves: boolean): Promise<BlurPipelines> {
    let made = this.made.get(halves);
    if (!made) {
      made = (async (): Promise<BlurPipelines> => {
        const { jobs, copies, layout } = this;
        const module = await jobs.module("blur", realLightLensWgsl(halves));
        const all = await Promise.all(
          REAL_LIGHT_BLUR_JOBS.map(async (pass) => [
            pass,
            await jobs.pipeline(
              module,
              ENTRIES[pass],
              copies.emptyLayout,
              layout,
            ),
          ]),
        );
        return Object.fromEntries(all) as BlurPipelines;
      })();
      this.made.set(halves, made);
      made.catch(() => this.made.delete(halves));
    }
    return made;
  }

  /** Make room for a picture of this size. Its light is in the buffer "light",
   * or in half floats in "lit picture". */
  async open(
    { width, height }: { width: number; height: number },
    { cell }: RealLightBlur,
    halves = false,
  ): Promise<PictureBlur> {
    const { jobs, copies, layout } = this;
    const pipelines = await this.prepare(halves);
    const entry = (binding: number, name: string): GPUBindGroupEntry => ({
      binding,
      resource: jobs.bound(name),
    });
    const kept = Object.entries(realLightLensBytes(width, height, cell)) as [
      Exclude<keyof typeof L, "picture">,
      number,
    ][];
    for (const [name, bytes] of kept) jobs.buffer(`blur ${name}`, bytes);
    const group = jobs.device.createBindGroup({
      layout,
      entries: [
        entry(B.frame, "frame"),
        entry(B.job, "job"),
        entry(B.pixels, "pixels"),
        entry(L.picture, halves ? "lit picture" : "light"),
        ...kept.map(([name]) => entry(L[name], `blur ${name}`)),
      ],
    });
    /** Work through a grid of so many pixels or cells in tiles. */
    const over = (
      pass: Pass,
      size: number,
      { flags = 0, group: tilesAGroup = 1 } = {},
    ): Promise<boolean> => {
      const across = Math.ceil(width / size / REAL_LIGHT_TILE);
      const down = Math.ceil(height / size / REAL_LIGHT_TILE);
      const total = Math.ceil((across * down) / tilesAGroup);
      return jobs.paced(pass, total, (first, count) => {
        jobs.setJob({ first, total, across, flags });
        jobs.submit(pipelines[pass], copies.emptyGroup, group, count);
      });
    };
    return {
      sort: (first) =>
        over("sort", 1, { flags: first ? REAL_LIGHT_LENS_FIRST : 0 }),
      blend: async () =>
        (await over("reach", 1, { group: REACH_GROUP })) &&
        (await over("smooth", cell)) &&
        (await over("behind", 2 * cell)) &&
        over("blend", 1),
    };
  }
}

/** How far a pixel's blur reaches, in pixels: a tile looks this far around, and
 * a pixel at the cells beside its own. */
export const reachOfBlur = ({ largest, cell }: RealLightBlur): number =>
  Math.ceil(largest) + cell + 2 * REAL_LIGHT_TILE;

/** The rows of a picture that a band of it has to have for its blur: more on
 * either side, up to the picture's edges. They start on a tile's edge, and on
 * that of a cell of any size, so every band is as the whole picture would be. */
export function rowsForBlur(
  blur: RealLightBlur,
  band: { bottom: number; height: number },
  full: number,
): { bottom: number; height: number } {
  if (band.height >= full) return band;
  const reach = reachOfBlur(blur);
  const step = 2 * REAL_LIGHT_TILE;
  const bottom = Math.max(0, Math.floor((band.bottom - reach) / step) * step);
  const top = Math.min(full, band.bottom + band.height + reach);
  return { bottom, height: top - bottom };
}

/** The blur of one picture. Both return false when told to stop. */
export interface PictureBlur {
  /** Put away what a camera position saw, the `first` of a picture or not. */
  sort: (first: boolean) => Promise<boolean>;
  /** Put the picture together. */
  blend: () => Promise<boolean>;
}
