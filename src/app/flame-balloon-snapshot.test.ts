import { createBalloonSnapshots } from "./flame-balloon-snapshot";
import type { AppState } from "./state-model";
import { initialState } from "./state-initial";

const BALL = { center: [0, 0, 0], radius: 2 } as never;

function harness(patch: Partial<AppState>, ball: unknown = BALL) {
  const state: AppState = { ...initialState(true), ...patch };
  const pushed: unknown[] = [];
  const snapshots = createBalloonSnapshots({
    state: () => state,
    scene: {
      flameBalloon: () => ball as never,
      setBalloonPalette: (lut) => pushed.push(lut),
    },
    cloudIs4D: () => false,
  });
  return { snapshots, pushed };
}

describe("createBalloonSnapshots", () => {
  it("adds nothing to a Flame render while the balloon is off", () => {
    const { snapshots } = harness({ balloonEcho: false });
    expect(snapshots.echo()).toBeUndefined();
    expect(snapshots.palette()).toBeUndefined();
  });

  it("splats the ball the Points echo inverts through", () => {
    const { snapshots } = harness({ balloonEcho: true });
    expect(snapshots.echo()?.balloon).toBe(BALL);
  });

  it("splats nothing when there is no ball to find", () => {
    const { snapshots } = harness({ balloonEcho: true }, null);
    expect(snapshots.echo()).toBeUndefined();
  });

  it("finds a finite tiling's ball while the cloud is empty", () => {
    const { snapshots } = harness(
      {
        balloonEcho: true,
        tiling: { group: "a3", window: 1 } as never,
      },
      null,
    );
    expect(snapshots.echo()).toBeDefined();
  });

  it("hands the other renderers no gradient of its own to inherit", () => {
    const { snapshots, pushed } = harness({ balloonEcho: true });
    snapshots.syncPalette();
    expect(pushed).toEqual([null]);
  });
});
