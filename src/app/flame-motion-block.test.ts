import { toTransform4 } from "../shape/affine4";
import type { Preset } from "../examples/presets-catalog";
import type { ShapeSpec } from "../shape/types";
import { BlockView, type SavedBlockView } from "./block-view";
import { FlameMotionBlock, flameLookOf } from "./flame-motion-block";
import type { FlameWorkerCommand } from "../flame/flame-worker-protocol";
import { FourDView } from "../view/four-d-view";
import { OrbitCamera } from "../view/orbit";
import { presetLoadState } from "./preset-load";
import { initialState } from "./state-initial";
import { setRenderMode, systemIsNonFlat } from "./state-view";
import type { AppState } from "./state-model";
import type { TimelineStep } from "./timeline";

type Step = Extract<FlameWorkerCommand, { type: "setSystem" }>;

const inFlame = (preset: Preset, change: Partial<AppState> = {}): AppState => ({
  ...setRenderMode(presetLoadState(initialState(true), preset), "flame"),
  ...change,
});

/** The scene with its first map moved. */
const moved = (doc: AppState, change: Partial<AppState> = {}): AppState => ({
  ...doc,
  transforms: doc.transforms.map((t, i) =>
    i > 0 ? t : { ...t, position: [t.position[0] + 0.2, 0, 0] },
  ),
  ...change,
});

/** A block that has just begun, at 0 ms, with `from` as its first keyframe.
 * That is held for a second at speed 1, and the legs take one each, to
 * speed 2 and back. */
function setUp(
  from: AppState,
  {
    everyFrame = true,
    seed = 7,
  }: { everyFrame?: boolean; seed?: number | null } = {},
) {
  let state = from;
  let clock = 0;
  const steps: Step[] = [];
  const session = { seed, is4D: systemIsNonFlat(from) };
  const cloud = { is4D: session.is4D };
  const orbit = new OrbitCamera([0, 0, 5]);
  const fourD = new FourDView();
  const adopted: number[] = [];
  const onEnd = vi.fn();
  const refreshUi = vi.fn();
  const block = new FlameMotionBlock({
    doc: () => state,
    now: () => clock,
    session: {
      seed: () => session.seed,
      is4D: () => session.is4D,
      post: (command) => {
        if (command.type === "setSystem") steps.push(command);
      },
      view4: () => ({
        rotor: fourD.matrix(),
        sliceOn: fourD.sliceOn,
        sliceCenter: fourD.sliceCenter,
        sliceWidth: 0.1,
        sliceRelativeColor: false,
      }),
    },
    cloudIs4D: () => cloud.is4D,
    // Tells where the camera stands.
    scene: { flameProjectionMatrix: () => [orbit.spherical.radius] as never },
    views: {
      create: (is4D) =>
        new BlockView(orbit, is4D ? { view: fourD, support: () => 1 } : null),
      glide: (view, saved) => view.glideTo(saved),
      advance: (view, distance, t) => void view.advance(distance, t),
    },
    everyFrame: () => everyFrame,
    adopt: (next, ms) => {
      adopted.push(ms);
      state = next;
    },
    refreshUi,
    onEnd,
  });
  block.start(
    [1, 2, 1].map(
      (motionSpeed) =>
        ({
          mode: "flame",
          morphMs: 1000,
          holdMs: 1000,
          motionSpeed,
        }) as TimelineStep,
    ),
    0,
    0,
  );
  return {
    adopted,
    block,
    cloud,
    fourD,
    onEnd,
    orbit,
    refreshUi,
    session,
    steps,
    doc: () => state,
    setDoc: (next: AppState) => {
      state = next;
    },
    /** One frame of the page at `ms`: the step it took, if any. */
    at(ms: number) {
      clock = ms;
      const before = steps.length;
      block.tick(ms);
      return steps.length > before ? steps[steps.length - 1] : null;
    },
    launch: (next: AppState, saved: SavedBlockView = {}) =>
      block.launch(next, { saved, ms: 1000 }),
  };
}

const flat = inFlame("default");
const fourD = inFlame("pentatope");
/** Nine off, where every block here starts at five. */
const far: SavedBlockView = {
  camera: { target: [0, 0, 0], radius: 9, theta: 0, phi: 1 },
};

describe("a leg that morphs in the running flame", () => {
  it("goes from one system to the other, and ends on the arrival's own", () => {
    const next = moved(flat);
    const { at, launch } = setUp(flat);

    expect(launch(next)).toBeNull();

    const x = (ms: number) => at(ms)?.transforms[0].position[0];
    const [from, to] = [flat, next].map((d) => d.transforms[0].position[0]);
    expect(x(0)).toBe(from);
    // It eases out of the one and into the other.
    expect(x(250)).toBeCloseTo(from + (to - from) * 0.15625);
    expect(x(500)).toBeCloseTo((from + to) / 2);
    expect(at(1000)?.transforms).toEqual(next.transforms);
  });

  it("makes the document the arrival's at once", () => {
    const next = moved(flat);
    const { adopted, doc, launch, refreshUi } = setUp(flat);

    launch(next);

    expect(doc()).toBe(next);
    expect(adopted).toEqual([1000]);
    expect(refreshUi).toHaveBeenCalledTimes(1);
  });

  it("blends the look, which the picture on screen is developed with too", () => {
    const bright = moved(flat, { flame: { ...flat.flame, exposure: 9 } });
    const { at, block, launch } = setUp(flat);
    launch(bright);

    const half = (flat.flame.exposure + 9) / 2;
    expect(at(500)?.look?.exposure).toBeCloseTo(half);
    expect(block.look?.exposure).toBeCloseTo(half);

    // Then it is the document's.
    expect(at(1000)?.look).toEqual(flameLookOf(bright));
    expect(block.look).toBeNull();
  });

  it("changes half way what has nothing in between", () => {
    const lifted = moved(flat, { depthLift: { height: 0.5 } as never });
    const { at, launch } = setUp(flat);
    launch(lifted);

    expect(at(499)?.depthLift).toBeNull();
    expect(at(501)?.depthLift).toEqual(lifted.depthLift);
  });

  it("changes a schedule half way, too", () => {
    const schedule = { transforms: flat.transforms, steps: 2 } as never;
    const { at, launch } = setUp(moved(flat, { schedule }));
    launch(flat);

    expect(at(499)?.schedule).toEqual(schedule);
    expect(at(501)?.schedule).toBeNull();
  });

  it("fades a kaleidoscope in, with its twist", () => {
    const symmetry = { order: 6, plane: "xy", twist: 0.3 } as const;
    // A twist turns the copies through the fourth dimension.
    const { at, launch } = setUp(fourD);
    expect(launch(moved(fourD, { symmetry }))).toBeNull();

    const later = at(750);
    expect(later).toMatchObject(symmetry);
    expect(later?.blend).toBeGreaterThan(0);
    expect(later?.blend).toBeLessThan(1);
    // Then there is nothing to fade.
    const end = at(1000);
    expect(end).toMatchObject(symmetry);
    expect(end).not.toHaveProperty("blend");
  });

  it("keeps a flame's own highlights", () => {
    const flame = { ...flat.flame, highlightPower: 0.5 };
    expect(setUp({ ...flat, flame }).at(0)?.look?.highlightPower).toBe(0.5);
    expect(setUp(flat).at(0)?.look).not.toHaveProperty("highlightPower");
  });

  it("draws every step with the seed of the first picture", () => {
    const { at, launch } = setUp(flat, { seed: 42 });
    launch(moved(flat));

    expect([at(0), at(300), at(1000)].map((step) => step?.seed)).toEqual([
      42, 42, 42,
    ]);
  });

  it("eases the camera to the saved view, while the motion goes on", () => {
    const { at, launch, orbit } = setUp(flat);
    const { theta } = orbit.spherical;
    at(1000);
    launch(moved(flat), far);

    // The step is drawn from where the camera is by then.
    expect(at(1500)?.projection).toEqual([7]);
    at(2000);
    expect(orbit.spherical.radius).toBe(9);
    // A second at speed 1 and one from 1 to 2, at 0.12 for each.
    expect(orbit.spherical.theta).toBeCloseTo(theta - 0.12 * 2.5);
  });

  it("hands a 4D flame its maps and its view in 4D", () => {
    const next = moved(fourD);
    const { at, launch } = setUp(fourD);
    const start = at(0);
    launch(next);

    const end = at(1000);

    expect(end?.fourD).toEqual({
      transforms4: next.transforms.map(toTransform4),
      finalTransform4: null,
    });
    // It tumbles.
    expect(end?.fourDView?.rotor).not.toEqual(start?.fourDView?.rotor);
  });

  it("hands a 3D flame nothing 4D", () => {
    const step = setUp(flat).at(0);
    expect(step).not.toHaveProperty("fourD");
    expect(step).not.toHaveProperty("fourDView");
  });

  it("leaves the 4D view to a hand that takes it", () => {
    const { at, block, fourD: view, launch } = setUp(fourD);
    launch(moved(fourD), {
      fourD: { ...view.pose(), sliceOn: true, sliceCenter: 0.8 },
    });
    at(500);
    const there = view.sliceCenter;

    block.releaseFourD();
    at(1000);

    expect(view.sliceCenter).toBe(there);
  });
});

describe("a leg that cannot morph", () => {
  const mesh: ShapeSpec = {
    parts: [
      {
        primitive: { kind: "mesh", meshId: `mesh-sha256-${"a".repeat(64)}` },
        combine: "union",
      },
    ],
  };
  it.each<[string, AppState, AppState]>([
    ["another dimension", flat, fourD],
    [
      "a tiling",
      flat,
      moved(flat, { tiling: { mode: "mirror", period: 2 } as never }),
    ],
    ["a balloon", flat, moved(flat, { balloonEcho: true })],
    ["other meshes", flat, moved(flat, { shapeTrap: { shape: mesh } })],
  ])("is refused for %s, and changes nothing", (_, from, next) => {
    const { doc, launch } = setUp(from);

    expect(launch(next)).toMatch(/changed/);
    expect(doc()).toBe(from);
  });

  it("is refused while the cloud on screen has another dimension", () => {
    const { cloud, launch } = setUp(flat);
    cloud.is4D = true;
    expect(launch(moved(flat))).toMatch(/changed/);
  });

  it("is refused in another renderer", () => {
    const { doc, launch, setDoc } = setUp(flat);
    setDoc(setRenderMode(doc(), "points"));
    expect(launch(moved(flat))).toMatch(/changed/);
  });

  it("is refused once the block is over", () => {
    const { block, launch } = setUp(flat);
    block.end();
    expect(launch(moved(flat))).toMatch(/changed/);
  });
});

describe("live playback", () => {
  it("takes a step a few times a second, and the last one in time", () => {
    const { at, launch } = setUp(flat, { everyFrame: false });
    launch(moved(flat));

    const taken = Array.from({ length: 101 }, (_, i) => i * 10).filter((ms) =>
      at(ms),
    );

    expect(taken).toEqual([0, 150, 300, 450, 600, 750, 900, 1000]);
  });
});

describe("the picture an export waits for", () => {
  it("is a new one after each step, and only then", () => {
    const { at, block } = setUp(flat);
    expect(block.tookStep()).toBe(false);
    at(0);
    expect(block.tookStep()).toBe(true);
    expect(block.tookStep()).toBe(false);
  });
});

describe("the end of the playback", () => {
  it("lands a leg on its arrival", () => {
    const next = moved(flat);
    const { at, block, launch, orbit, steps } = setUp(flat);
    launch(next, far);
    at(300);

    block.land();

    expect(steps.at(-1)?.transforms).toEqual(next.transforms);
    expect(orbit.spherical.radius).toBe(9);
  });

  it("leaves a keyframe that is held as it is", () => {
    const { at, block, steps } = setUp(flat);
    at(500);

    block.land();

    expect(steps).toHaveLength(1);
  });

  it("only moves the camera where the flame is gone already", () => {
    const { at, block, launch, orbit, setDoc, steps, doc } = setUp(flat);
    launch(moved(flat), far);
    at(300);
    setDoc(setRenderMode(doc(), "points"));

    block.land();

    expect(steps).toHaveLength(1);
    expect(orbit.spherical.radius).toBe(9);
  });

  it("takes the look of the way back", () => {
    const { at, block, launch } = setUp(flat);
    launch(moved(flat));
    at(300);
    block.end();
    expect(block.look).toBeNull();
    expect(block.active).toBe(false);
  });
});

describe("a flame that goes away", () => {
  it("ends the block, on the arrival's view", () => {
    const { at, doc, launch, onEnd, orbit, setDoc } = setUp(flat);
    launch(moved(flat), far);
    setDoc(setRenderMode(doc(), "points"));

    expect(at(300)).toBeNull();

    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(orbit.spherical.radius).toBe(9);
  });

  it("ends it as well when a flame of another dimension follows", () => {
    const { at, onEnd, session } = setUp(flat);
    session.is4D = true;
    expect(at(300)).toBeNull();
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it("starts none where nothing is drawn", () => {
    const { at, block } = setUp(flat, { seed: null });
    expect(block.active).toBe(false);
    expect(at(0)).toBeNull();
  });
});
