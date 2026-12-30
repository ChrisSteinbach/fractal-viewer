import { createCloudArrival, type CloudArrivalDeps } from "./cloud-arrival";
import type { CloudRequest, CloudResult } from "../points/cloud-worker-core";
import { PendingLoadHints } from "./load-hints";
import { initialState } from "./state-initial";

/** An arrival handler over fakes that record what the landing asked for. */
function harness(
  options: {
    wasNonFlat?: boolean;
    tweening?: boolean;
    held?: boolean;
    backdropHeld?: boolean;
    flameBackdrop?: boolean;
  } = {},
) {
  const calls: string[] = [];
  const note = (call: string) => () => void calls.push(call);
  const loadHints = new PendingLoadHints(() => 1);
  const base = initialState(true);
  const state = options.flameBackdrop
    ? { ...base, background: { ...base.background, mode: "flame" as const } }
    : base;
  const deps: CloudArrivalDeps = {
    state: () => state,
    points: {
      land: () => ({
        wasNonFlat: options.wasNonFlat ?? false,
        reshaped: false,
        pointTilingDisclosureWasStale: false,
      }),
      refreshStaleColors: () => {},
      matchesAuthored: true,
    },
    scene: {
      setFourDActive: (on) => calls.push(`4D ${on}`),
      setPoints4: note("upload 4D"),
      setPoints: note("upload 3D"),
      fourDSliceMiddle: () => [0, 0, 0, 0],
      setLandedSphereInversionCloud: () => {},
      setBalloonEchoEnabled: () => {},
    },
    ui: { updateLabels: () => {}, setPointCount: () => {} },
    guides: {
      refresh: () => {},
      refreshChanged: () => {},
      subjectBall: () => null,
    },
    lightGuides: { refresh: () => {} },
    loadHints,
    fourDView: { landMiddle: () => {}, sliceAnchor: [0, 0, 0, 0] },
    fourDTween: { active: options.tweening ?? false },
    camera: {
      frameArrival: ({ fit, held }) =>
        calls.push(`frame fit=${fit} held=${held}`),
    },
    cancelShowcase: () => {},
    applyFourDPose: note("saved pose"),
    resetFourDView: note("fresh 4D view"),
    resetAutoOrbitView: note("fresh 3D view"),
    applyFourDColor: () => {},
    sliceFitsCloud: () => {},
    gestureActive: () => options.held ?? false,
    fitMorphing: () => false,
    oweSurfaceFit: note("surface owes a fit"),
    applyPresetView: note("preset view"),
    enterLoadedRenderMode: (mode, keepCamera) =>
      calls.push(`enter ${mode} keepCamera=${keepCamera}`),
    backdropHeld: () => options.backdropHeld ?? false,
    finishBackgroundMorphHold: note("finish backdrop fade"),
    requestFlameBackdrop: note("request backdrop"),
  };
  return { arrive: createCloudArrival(deps), calls, loadHints };
}

const flatCloud = { fourD: false, count: 10 } as unknown as CloudResult;
const fourDCloud = {
  fourD: true,
  count: 10,
  bounds: {
    minX: 0,
    maxX: 1,
    minY: 0,
    maxY: 1,
    minZ: 0,
    maxZ: 1,
    minW: 0,
    maxW: 1,
  },
  center: [0, 0, 0, 0],
} as unknown as CloudResult;
const request = (patch: Partial<CloudRequest> = {}) =>
  ({ id: 1, replaced: false, fit: false, ...patch }) as CloudRequest;

describe("createCloudArrival", () => {
  it("gives a first 4D cloud a fresh view", () => {
    const { arrive, calls } = harness();
    arrive(fourDCloud, request());
    expect(calls).toContain("4D true");
    expect(calls).toContain("fresh 4D view");
  });

  it("lands the loaded document's own 4D pose instead of a fresh view", () => {
    const { arrive, calls, loadHints } = harness();
    loadHints.clearAll();
    loadHints.armPose({} as never);
    arrive(fourDCloud, request({ replaced: true }));
    expect(calls).toContain("saved pose");
    expect(calls).not.toContain("fresh 4D view");
  });

  it("leaves the view to a timeline glide that is in flight", () => {
    const { arrive, calls } = harness({ tweening: true });
    arrive(fourDCloud, request());
    expect(calls).not.toContain("fresh 4D view");
  });

  it("enters the renderer a load asked for, keeping a camera it brought", () => {
    const { arrive, calls, loadHints } = harness();
    loadHints.clearAll();
    loadHints.willLand("load", false);
    loadHints.armMode("surface");
    arrive(flatCloud, request({ replaced: true }));
    expect(calls).toContain("enter surface keepCamera=true");
  });

  it("leaves the camera to a hand that is holding it", () => {
    const { arrive, calls } = harness({ held: true });
    arrive(flatCloud, request({ fit: true }));
    expect(calls).toContain("frame fit=false held=true");
    expect(calls).not.toContain("surface owes a fit");
  });

  it("finishes a held backdrop fade on the replacement it waited for", () => {
    const { arrive, calls } = harness({
      backdropHeld: true,
      flameBackdrop: true,
    });
    arrive(flatCloud, request({ replaced: true }));
    expect(calls).toContain("finish backdrop fade");
    expect(calls).not.toContain("request backdrop");
  });

  it("asks for a new flame backdrop once the edited cloud has landed", () => {
    const { arrive, calls } = harness({ flameBackdrop: true });
    arrive(flatCloud, request());
    expect(calls).toContain("request backdrop");
  });
});
