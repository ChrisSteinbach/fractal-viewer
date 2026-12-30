import { initialState } from "./state-initial";
import { toSnapshot } from "./scene-snapshot";
import { runTilePass, type TilePass } from "./evolution-tile-pass";

/** A pass whose frames run only when asked. */
function harness(change: Partial<TilePass> = {}) {
  const frames: (() => void)[] = [];
  const kept: number[] = [];
  const refused: number[] = [];
  const ended: string[] = [];
  let current = true;
  runTilePass({
    tiles: 8,
    attemptsPerTile: 8,
    parent: { snapshot: toSnapshot(initialState(true)), seed: 7 },
    base: 0,
    lockedDomains: new Set(),
    surfaceOnly: false,
    nextFrame: (step) => void frames.push(step),
    current: () => current,
    whyNoMorph: null,
    keep: (tile) => (kept.push(tile), null),
    unavailable: (tile) => void refused.push(tile),
    finish: (status) => void ended.push(status),
    ...change,
  });
  const run = async (limit = 200) => {
    for (let i = 0; i < limit && frames.length > 0; i++) {
      frames.shift()!();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  };
  return {
    run,
    kept,
    refused,
    ended,
    frames,
    leave: () => (current = false),
  };
}

describe("runTilePass", () => {
  it("fills the eight tiles a frame at a time and says when it is done", async () => {
    const pass = harness();
    await pass.run(1);
    expect(pass.kept.length).toBeLessThanOrEqual(1);
    await pass.run();
    expect(pass.kept).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(pass.ended).toEqual(["Eight-child generation pass complete."]);
  });

  it("does no more once it is no longer the Lab's work", async () => {
    const pass = harness();
    await pass.run(2);
    const before = pass.kept.length;
    pass.leave();
    await pass.run();
    expect(pass.kept).toHaveLength(before);
    expect(pass.ended).toEqual([]);
  });

  it("stops with the reason when no further child can be kept", async () => {
    const pass = harness({ keep: () => "full" });
    await pass.run();
    expect(pass.ended).toEqual(["full"]);
    expect(pass.frames).toHaveLength(0);
  });

  it("leaves every tile empty and says why when nothing morphs", async () => {
    const pass = harness({ whyNoMorph: () => Promise.resolve("too far") });
    await pass.run();
    expect(pass.kept).toEqual([]);
    expect(pass.refused).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(pass.ended).toEqual(["too far"]);
  });
});
