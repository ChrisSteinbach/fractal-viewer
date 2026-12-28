/** Where the floor under a shape goes, and its color. */
import { REAL_LIGHT_MARGIN_CELLS } from "../fractal/real-light";
import type { RealLightGrid } from "../fractal/real-light";
import { REAL_LIGHT_TALLY as TALLY } from "../fractal/real-light-gpu";
import type { Vec3 } from "../fractal/types";
import type { RealLightJobs } from "./real-light-jobs";
import type {
  RealLightView,
  RealLightCopyPipelines,
  ShapeCopy,
} from "./real-light-view";
import { SURVEY_PASS } from "./real-light-view";
import { FLOOR_NAMES, floorBuffers } from "./real-light-rays";
import type { RealLightBindings, RealLightRays } from "./real-light-rays";

/** The floor stays under a piece that is at least this much there. */
const FLOOR_SHARE = 0.25;

/** The one floor of several shapes that a picture is the mean of: under them
 * all. As a map fades out of sight it comes up past its piece, to be where the
 * others stand once that is gone. */
export function sharedFloor(
  floors: readonly { weight: number; y: number }[],
): number {
  let left = FLOOR_SHARE;
  let sum = 0;
  for (const { weight, y } of [...floors].sort((a, b) => a.y - b.y)) {
    const share = Math.min(weight, left);
    sum += share * y;
    left -= share;
  }
  return sum / (FLOOR_SHARE - left);
}

/** The height of the floor, after {@link RealLightRays.sendFloorRays}. */
export function floorUnder(level: RealLightGrid, tally: Uint32Array): number {
  const bits = tally.slice(TALLY.floor, TALLY.floor + 1);
  const shortest =
    bits[0] === 0xffffffff
      ? REAL_LIGHT_MARGIN_CELLS * level.h
      : new Float32Array(bits.buffer)[0];
  return level.lo[1] + 0.5 * level.h + shortest;
}

export class RealLightFloors {
  /** The last floor under several shapes, by {@link RealLightFloor.shapes}. */
  private shared: { key: string; y: number } | null = null;

  constructor(
    private readonly jobs: RealLightJobs,
    private readonly bound: RealLightBindings,
    private readonly rays: RealLightRays,
  ) {}

  /** The height of the floor under the shape, or under all those that share
   * it. The copy is of the first of them, so no ray misses anything. */
  private async findFloor(
    group0: GPUBindGroup,
    pipelines: RealLightCopyPipelines,
    view: RealLightView,
    copy: ShapeCopy,
    moving: boolean,
  ): Promise<number | null> {
    const { jobs } = this;
    const one = { weight: 1, choose: () => undefined };
    const floors: { weight: number; y: number }[] = [];
    // The first shape comes last, for the picture goes on with it.
    for (const { weight, choose } of [
      ...(view.floor?.shapes?.of ?? [one]),
    ].reverse()) {
      // The next scene's maps may be where this one's were.
      if (!jobs.alive()) return null;
      choose();
      jobs.setTally(TALLY.floor, new Uint32Array([0xffffffff]));
      if (
        !(await this.rays.sendFloorRays(group0, pipelines, view, copy, moving))
      )
        return null;
      const tally = await jobs.readTally();
      floors.push({ weight, y: floorUnder(copy.levels[0], tally) });
    }
    return sharedFloor(floors);
  }

  /** Where the shape touches its floor, and the floor's mean color. */
  async placeFloor(
    group0: GPUBindGroup,
    pipelines: RealLightCopyPipelines,
    view: RealLightView,
    copy: ShapeCopy,
    moving = false,
  ): Promise<boolean> {
    const { floor } = view;
    if (!floor || copy.levels.length === 0) return true;
    const { jobs, shared } = this;
    const { shapes } = floor;
    if (shapes || copy.floorY === null) {
      const y =
        shapes && shared?.key === shapes.key
          ? shared.y
          : await this.findFloor(group0, pipelines, view, copy, moving);
      if (y === null) return false;
      copy.floorY = y;
      this.shared = shapes ? { key: shapes.key, y } : null;
    }
    if (copy.floorKey !== floor.key) {
      jobs.setTally(TALLY.floorColor, new Uint32Array(4));
      floorBuffers(this.jobs);
      this.bound.frameUniform("floor frame", view, copy, SURVEY_PASS);
      jobs.setJob({ first: 0 });
      jobs.submit(
        pipelines.floorMean,
        group0,
        this.bound.viewGroup(FLOOR_NAMES),
        64,
      );
      const tally = await jobs.readTally();
      const count = Math.max(1, tally[TALLY.floorColor + 3]) * 4096;
      copy.floorColor = [0, 1, 2].map(
        (c) => tally[TALLY.floorColor + c] / count,
      ) as Vec3;
      copy.floorKey = floor.key;
    }
    return jobs.alive();
  }
}
