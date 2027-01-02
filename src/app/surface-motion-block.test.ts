import type { Preset } from "../examples/presets-catalog";
import { BlockView, type SavedBlockView } from "./block-view";
import { FourDView } from "../view/four-d-view";
import { OrbitCamera } from "../view/orbit";
import { presetLoadState } from "./preset-load";
import { initialState } from "./state-initial";
import { morphSystemOf } from "./state-composition";
import { setRenderMode } from "./state-view";
import type { AppState } from "./state-model";
import {
  buildSurfaceBlockFrame,
  surfaceBlockEntryBall,
  surfaceBlockSessionOf,
  type SurfaceBlockBuiltDE,
} from "./surface-block-frame";
import { SurfaceMotionBlock } from "./surface-motion-block";
import { planSurface } from "./surface-plan";
import type { TimelineStep } from "./timeline";

const scene3D = (
  change: Partial<AppState> = {},
  preset: Preset = "default",
) => ({
  ...setRenderMode(presetLoadState(initialState(true), preset), "surface"),
  ...change,
});

/** The scene with its first map moved. */
const moved = (doc: AppState, by = 0.2): AppState => ({
  ...doc,
  transforms: doc.transforms.map((t, i) =>
    i > 0
      ? t
      : { ...t, position: [t.position[0] + by, t.position[1], t.position[2]] },
  ),
});

/** The scene with one map more. */
const grown = (doc: AppState): AppState => ({
  ...doc,
  transforms: [
    ...doc.transforms,
    { ...doc.transforms[0], id: 99, position: [0.1, 0.4, -0.2] },
  ],
});

/** What a session that starts on the scene draws. */
const ownFrame = (doc: AppState) =>
  buildSurfaceBlockFrame(surfaceBlockSessionOf("ifs", doc), morphSystemOf(doc));

interface Engine {
  /** WebGPU draws, instead of WebGL. */
  gpu?: boolean;
  /** WebGPU could draw. */
  gpuAnswers?: boolean;
  everyFrame?: boolean;
}

/** A block that has just begun, at 0 ms, with `from` as its first keyframe.
 * That is held for a second at speed 1, and the legs take one each, to
 * speed 2 and back. */
function setUp(
  from: AppState,
  { gpu = false, gpuAnswers = gpu, everyFrame = false }: Engine = {},
) {
  let state = from;
  let clock = 0;
  const calls: [name: string, ...args: unknown[]][] = [];
  /** Every call is written down. `known` answers those that must say something. */
  const writeDown = (where: string, known: Record<string, unknown> = {}) =>
    new Proxy(known, {
      get: (target, name: string) => {
        const answer = target[name];
        if (name in target && typeof answer !== "function") return answer;
        return (...args: unknown[]) => {
          calls.push([where + name, ...args]);
          return typeof answer === "function"
            ? (answer as (...args: unknown[]) => unknown)(...args)
            : undefined;
        };
      },
    });
  /** What the engine has against the next step, and against a leg's path. */
  const against = { step: null as string | null, path: null as string | null };
  const step = () => against.step;
  const plan = planSurface({
    doc: from,
    means: {
      compute: gpu,
      computeForced: false,
      computeSupported: gpu,
      computeRefusal: null,
    },
    glass: false,
    unasked: false,
  });
  if ("refusal" in plan) throw new Error(plan.refusal);
  const session = { facts: plan.facts, serial: 1, canDraw: true };
  const compute = {
    renderer: gpu
      ? writeDown("gpu ", {
          setSystem: step,
          systemMismatch: () => against.path,
        })
      : null,
    showsTarget: true,
    previewInFlight: false,
  };
  const tracer = { surfaceSessionMaterials: plan.materials };
  const orbit = new OrbitCamera([0, 0, 5]);
  const fourD = new FourDView();
  const started: { draws: AppState; keepCamera: boolean }[] = [];
  const app = {
    onEnd: vi.fn(() => motion.end()),
    onRestart: vi.fn(() => motion.end()),
    refreshUi: vi.fn(),
  };
  const motion: SurfaceMotionBlock = new SurfaceMotionBlock({
    ...app,
    doc: () => state,
    now: () => clock,
    webgpu: { available: gpuAnswers },
    session,
    compute: compute as never,
    grid: writeDown("grid ") as never,
    scene: writeDown("scene ", {
      surface: writeDown(
        "scene ",
        Object.assign(tracer, {
          surfaceRetargetMismatch: () => against.path,
          retargetSurfaceSystem: step,
          retargetSurfaceSystem4: step,
          retargetEscapeSystem: step,
          retargetSurfaceComputeSystem: () => null,
        }),
      ),
    }) as never,
    player: writeDown("player ") as never,
    everyFrame: () => everyFrame,
    adopt: (next, ms) => {
      calls.push(["adopt", ms]);
      state = next;
    },
    views: {
      create: (is4D) =>
        new BlockView(orbit, is4D ? { view: fourD, support: () => 1 } : null),
      glide: (view, saved) => view.glideTo(saved),
      advance: (view, distance, t) => void view.advance(distance, t),
    },
    pushSlice: () => void calls.push(["slice"]),
    enter: (keepCamera) => {
      session.serial++;
      session.canDraw = false;
      started.push({ draws: motion.entryDocument(), keepCamera });
    },
  });
  const begin = (now: number) =>
    motion.start(
      [1, 2, 1].map(
        (motionSpeed) =>
          ({
            mode: "surface",
            morphMs: 1000,
            holdMs: 1000,
            motionSpeed,
          }) as TimelineStep,
      ),
      0,
      now,
    );
  begin(0);
  return {
    motion,
    app,
    against,
    begin,
    compute,
    fourD,
    orbit,
    session,
    started,
    tracer,
    doc: () => state,
    leaveSurface: () => {
      state = setRenderMode(state, "points");
    },
    /** One frame of the page at `ms`. */
    at(ms: number) {
      clock = ms;
      motion.tick(ms);
    },
    launch: (next: AppState, saved: SavedBlockView = {}) =>
      motion.launch(next, { saved, ms: 1000, index: 1 }),
    /** The session that a leg has started draws its first picture. */
    draw(ms: number) {
      clock = ms;
      session.canDraw = true;
      return motion.sessionDrew(ms);
    },
    /** The arguments of every call of one name. */
    said: (name: string) =>
      calls.filter(([what]) => what === name).map(([, ...args]) => args),
  };
}

const flat = scene3D();
/** Nine off, where every block here starts at five. */
const far: SavedBlockView = {
  camera: { target: [0, 0, 0], radius: 9, theta: 0, phi: 1 },
};

describe("a leg that morphs in the running session", () => {
  it("puts its steps between the two systems, and the arrival's own last", () => {
    const block = setUp(flat);
    block.at(1000);
    expect(block.launch(moved(flat))).toBeNull();
    block.at(1250);
    // Eased.
    expect(block.motion.report()?.blend).toBeCloseTo(0.15625);
    block.at(2000);
    expect(block.motion.report()).toMatchObject({
      blend: 1,
      onDocument: true,
      leg: false,
    });
    expect(block.started).toEqual([]);
  });

  it("makes the document the arrival's at once", () => {
    const next = moved(flat);
    const block = setUp(flat);
    block.launch(next);
    expect(block.doc()).toBe(next);
    expect(block.said("adopt")).toEqual([[1000]]);
    expect(block.app.refreshUi).toHaveBeenCalledTimes(1);
  });

  it("gives up a grid that is still on its way", () => {
    const block = setUp(flat);
    block.launch(moved(flat));
    expect(block.said("grid cancel")).toHaveLength(1);
  });

  it("takes floor, balloon and focus from one shape's place to the other's", () => {
    const next = moved(flat, 0.6);
    const block = setUp(flat);
    const place = () => block.said("scene setSurfaceLegPlacement").at(-1)?.[0];
    block.launch(next);
    block.at(0);
    expect(place()).toEqual(surfaceBlockEntryBall(ownFrame(flat).built));
    block.at(1000);
    expect(place()).toEqual(surfaceBlockEntryBall(ownFrame(next).built));
  });

  it("grows a new map out of one that is there", () => {
    const next = grown(flat);
    const block = setUp(flat);
    block.launch(next);
    block.at(200);
    type Descent = Extract<SurfaceBlockBuiltDE, { kind: "ifs" }>["de"];
    const newest = (de: Descent) => de.maps[flat.transforms.length].invT;
    const [de] = block.said("scene retargetSurfaceSystem").at(-1) ?? [];
    // Not at its own place from the start.
    expect(newest(de as Descent)).not.toEqual(
      newest(ownFrame(next).built.de as Descent),
    );
  });

  it("eases the view to the saved one, while the motion goes on", () => {
    const block = setUp(flat);
    const { theta } = block.orbit.spherical;
    block.at(1000);
    block.launch(moved(flat), far);
    block.at(1500);
    expect(block.orbit.spherical.radius).toBeCloseTo(7);
    block.at(2000);
    expect(block.orbit.spherical.radius).toBe(9);
    // A second at speed 1 and one from 1 to 2, at 0.12 for each.
    expect(block.orbit.spherical.theta).toBeCloseTo(theta - 0.12 * 2.5);
  });

  it("lets go of the camera when a hand takes it", () => {
    const block = setUp(flat);
    block.launch(moved(flat), far);
    block.at(500);
    block.motion.releaseCamera();
    block.at(1000);
    expect(block.orbit.spherical.radius).toBeCloseTo(7);
  });

  it("wears the keyframes' own colors at both ends, and a blend between", () => {
    const few = { ...flat, transforms: flat.transforms.slice(1) };
    const block = setUp(few);
    const worn = () =>
      block.said("scene retargetSurfaceSystem").at(-1)?.[1] as number[][];
    const [a, b] = [ownFrame(few).colors, ownFrame(flat).colors];
    block.launch(flat);
    block.at(0);
    expect(worn()).toEqual(a);
    block.at(500);
    worn()[1].forEach((c, i) => expect(c).toBeCloseTo((a[1][i] + b[1][i]) / 2));
    block.at(1000);
    expect(worn()).toEqual(b);
  });

  it("uploads a ramp only when it changes, and the balloon's only with one", () => {
    const surface = { ...flat.surface, colorSource: "radius" as const };
    const from = { ...flat, surface };
    const [plain, balloon] = [from, { ...from, balloonEcho: true }].map(
      (doc) => {
        const block = setUp(doc);
        block.launch(moved(doc));
        for (const ms of [0, 200, 400, 600]) block.at(ms);
        return block;
      },
    );
    expect(plain.said("scene setSurfaceColorLUT")).toHaveLength(1);
    expect(plain.said("scene setBalloonPalette")).toHaveLength(0);
    expect(balloon.said("scene setBalloonPalette")).toHaveLength(1);
  });

  it("uploads the ramps anew for every leg, for a session may have come between", () => {
    const from = { ...flat, balloonEcho: true };
    const block = setUp(from);
    for (const start of [0, 2000]) {
      block.at(start);
      block.launch(moved(block.doc()));
      block.at(start + 1000);
    }
    expect(block.said("scene setBalloonPalette")).toHaveLength(2);
  });

  it("sharpens what lies between the shape's middle and a saved place", () => {
    const from = {
      ...flat,
      transforms: flat.transforms.map((t) => ({
        ...t,
        position: [t.position[0] + 2, t.position[1], t.position[2]],
      })),
      surface: { ...flat.surface, depthOfField: true },
    } as AppState;
    const middle = surfaceBlockEntryBall(ownFrame(from).built).center[0];
    const block = setUp(from);
    block.launch({ ...flat, surface: { ...from.surface, focus: [0, 0, 0] } });
    block.at(500);
    expect(block.said("scene setSurfaceParams").at(-1)?.[0]).toMatchObject({
      focus: [middle / 2, expect.any(Number), expect.any(Number)],
    });
    expect(middle).toBeGreaterThan(1);
  });

  it("gives WebGPU's renderer and the scene the same step", () => {
    const block = setUp(flat, { gpu: true });
    block.launch(moved(flat));
    block.at(500);
    const [[sent]] = block.said("gpu setSystem") as [
      { target: { de: unknown } },
    ][];
    const [[built]] = block.said("scene retargetSurfaceComputeSystem") as [
      { de: unknown },
    ][];
    expect(sent.target.de).toBe(built.de);
    expect(block.said("scene setSurfaceMaterials")).toHaveLength(1);
    expect(block.motion.swaps).toBe(1);
  });
});

describe("the pace of live playback", () => {
  it("waits with a step until the last has been seen", () => {
    const block = setUp(flat);
    block.launch(moved(flat));
    block.at(0);
    block.compute.showsTarget = false;
    block.at(100);
    expect(block.motion.swaps).toBe(1);
    expect(block.motion.swapDue).toBe(false);
    block.compute.showsTarget = true;
    expect(block.motion.swapDue).toBe(true);
    block.at(110);
    expect(block.motion.swaps).toBe(2);
  });

  it("waits no longer than 150 ms for WebGL", () => {
    const block = setUp(flat);
    block.launch(moved(flat));
    block.at(0);
    block.compute.showsTarget = false;
    block.at(149);
    expect(block.motion.swaps).toBe(1);
    block.at(150);
    expect(block.motion.swaps).toBe(2);
  });

  it("waits for a quick picture that WebGPU is drawing, but at the end", () => {
    const block = setUp(flat, { gpu: true });
    block.launch(moved(flat));
    block.at(0);
    Object.assign(block.compute, { showsTarget: false, previewInFlight: true });
    block.at(900);
    expect(block.motion.swaps).toBe(1);
    block.at(1000);
    expect(block.motion.report()?.blend).toBe(1);
  });

  it("puts in a step for every frame of an export", () => {
    const block = setUp(flat, { everyFrame: true });
    block.launch(moved(flat));
    block.compute.showsTarget = false;
    for (const ms of [0, 33, 67]) block.at(ms);
    expect(block.motion.swaps).toBe(3);
    block.compute.showsTarget = true;
    expect(block.motion.swapDue).toBe(false);
  });
});

describe("a leg that needs another program", () => {
  /** WebGPU, a map more at the arrival, and a program that cannot draw it. */
  const enterSession = () => {
    const block = setUp(flat, { gpu: true });
    block.against.path = "folds";
    block.at(1000);
    expect(block.launch(grown(flat))).toBeNull();
    return block;
  };

  it("starts a session at the path's beginning, and keeps the view", () => {
    const { started, doc, said } = enterSession();
    expect(started).toHaveLength(1);
    const [{ draws, keepCamera }] = started;
    expect(keepCamera).toBe(true);
    // Asked about was a step on the way, with the maps of both.
    expect(said("gpu systemMismatch")).toMatchObject([
      [
        { colors: { length: doc().transforms.length } },
        { holdBoxSearch: true },
      ],
    ]);
    // As many maps as the arrival has. The new one lies on an old one.
    expect(draws.transforms).toHaveLength(doc().transforms.length);
    const { position } = draws.transforms[flat.transforms.length];
    expect(flat.transforms.map((t) => t.position)).toContainEqual(position);
  });

  it("starts one on the departure itself for real light", () => {
    const from = {
      ...flat,
      finalTransform: { ...flat.transforms[0], id: 50 },
      condensationDepthBand: { maxDepth: 3 },
    };
    const block = setUp(from, { gpuAnswers: true });
    const { finalTransform: _, condensationDepthBand: __, ...rest } = from;
    expect(
      block.launch({
        ...moved(rest),
        surface: { ...flat.surface, realLight: {} },
      }),
    ).toBeNull();
    expect(morphSystemOf(block.started[0].draws)).toEqual(morphSystemOf(from));
  });

  it("asks the tracer of a 4D shape as well", () => {
    const from = scene3D({}, "tesseract");
    const block = setUp(from);
    block.against.path = "folds";
    block.launch(grown(from));
    expect(block.started).toHaveLength(1);
  });

  it("holds the schedule, and stands still until the session has drawn", () => {
    const block = enterSession();
    expect(block.said("player hold")).toHaveLength(1);
    const { theta } = block.orbit.spherical;
    block.at(4000);
    expect(block.orbit.spherical.theta).toBe(theta);
    expect(block.motion.swaps).toBe(0);
    expect(block.app.onEnd).not.toHaveBeenCalled();
  });

  it("puts in its first step before the first picture is shown", () => {
    const block = enterSession();
    expect(block.draw(4000)).toBe(true);
    expect(block.motion.report()).toMatchObject({
      blend: 0,
      maps: flat.transforms.length + 1,
    });
    expect(block.motion.entries).toBe(1);
    // The whole morph is still to come, and only then the hold.
    expect(block.said("player resume")).toEqual([[1000]]);
    block.at(4500);
    expect(block.motion.report()?.blend).toBeCloseTo(0.5);
  });

  it("goes on with the motion from where that stood", () => {
    const block = enterSession();
    const { theta } = block.orbit.spherical;
    block.draw(4000);
    block.at(5000);
    expect(block.orbit.spherical.theta).toBeCloseTo(theta - 0.12 * 1.5);
  });

  it("does not take the last session's picture for the new one's", () => {
    const block = enterSession();
    expect(block.motion.sessionDrew(1100)).toBe(false);
    expect(block.said("player resume")).toEqual([]);
  });

  it("leaves the next session to the document once it has drawn", () => {
    const block = enterSession();
    expect(block.motion.entryDocument()).not.toBe(block.doc());
    block.draw(4000);
    expect(block.motion.entryDocument()).toBe(block.doc());
  });

  it("does so too when Surface is left meanwhile", () => {
    const block = enterSession();
    block.leaveSurface();
    block.at(1100);
    expect(block.app.onEnd).toHaveBeenCalled();
    expect(block.motion.entryDocument()).toBe(block.doc());
  });

  it("starts anew on the arrival where its first step is refused", () => {
    const block = enterSession();
    block.against.step = "another program";
    expect(block.draw(4000)).toBe(false);
    expect(block.started.at(-1)?.draws).toBe(block.doc());
    expect(block.motion.entries).toBe(0);
  });

  it("starts anew on the arrival when playback stops meanwhile", () => {
    const block = enterSession();
    block.motion.land();
    expect(block.started).toHaveLength(2);
    expect(block.started[1]).toEqual({ draws: block.doc(), keepCamera: false });
  });
});

describe("a step that an engine refuses", () => {
  it("starts the session anew on the arrival, and the motion from there", () => {
    const next = { ...moved(flat), fogDensity: 0.7 };
    const block = setUp(flat);
    block.launch(next, far);
    block.at(0);
    block.against.step = "another program";
    block.at(500);
    expect(block.app.onRestart).toHaveBeenCalledWith(1);
    expect(block.said("player hold")).toHaveLength(1);
    expect(block.started).toEqual([{ draws: next, keepCamera: false }]);
    expect(block.orbit.spherical.radius).toBe(9);
    expect(block.said("scene setFogDensity").at(-1)).toEqual([0.7]);
  });

  it("does so where the tracer holds other materials", () => {
    const block = setUp(flat);
    block.launch(moved(flat));
    block.tracer.surfaceSessionMaterials = { optics: true } as never;
    block.at(500);
    expect(block.said("scene retargetSurfaceSystem")).toEqual([]);
    expect(block.started).toHaveLength(1);
  });
});

describe("a leg that cannot morph", () => {
  it("changes nothing and says why", () => {
    const block = setUp(flat);
    const tiled = { ...flat, tiling: { kind: "cubic" } as never };
    expect(block.launch(tiled)).toBe("a keyframe tiles space");
    expect(block.doc()).toBe(flat);
    expect(block.motion.report()?.leg).toBe(false);
  });

  it("leaves another's session alone", () => {
    const block = setUp(flat);
    block.session.serial++;
    expect(block.launch(moved(flat))).toMatch("re-entered");
  });

  it("stays out of the other renderers", () => {
    const block = setUp(flat);
    block.leaveSurface();
    expect(block.launch(moved(flat))).toMatch("no Surface block");
  });

  it("does not begin where the tracer holds other materials", () => {
    const block = setUp(flat);
    block.tracer.surfaceSessionMaterials = { optics: true } as never;
    expect(block.launch(moved(flat))).toEqual(expect.any(String));
  });
});

describe("the end of a block", () => {
  it("comes with another session, on the arrival's view", () => {
    const block = setUp(flat);
    block.launch(moved(flat), far);
    block.session.serial++;
    block.at(300);
    expect(block.app.onEnd).toHaveBeenCalled();
    expect(block.orbit.spherical.radius).toBe(9);
    expect(block.motion.swaps).toBe(0);
  });

  it("lands a leg on its way when playback stops", () => {
    const block = setUp(flat);
    block.launch(moved(flat), far);
    block.at(300);
    block.motion.land();
    expect(block.motion.report()).toMatchObject({ blend: 1, onDocument: true });
    expect(block.orbit.spherical.radius).toBe(9);
    expect(block.started).toEqual([]);
  });

  it("puts nothing into a session that is another's by then", () => {
    const block = setUp(flat);
    block.launch(moved(flat));
    block.at(300);
    block.session.serial++;
    block.motion.land();
    expect(block.motion.swaps).toBe(1);
    expect(block.said("grid request")).toEqual([]);
  });

  it("starts anew in the arrival's look where the landing is refused", () => {
    const block = setUp(flat);
    block.launch({ ...moved(flat), fogDensity: 0.7 });
    block.at(300);
    block.against.step = "another program";
    block.motion.land();
    expect(block.said("scene setFogDensity").at(-1)).toEqual([0.7]);
    expect(block.started).toHaveLength(1);
    expect(block.said("grid request")).toEqual([]);
  });

  it("asks for the grid that the steps dropped, of the system on screen", () => {
    const from = { ...flat, balloonEcho: true, balloonRadius: 1.5 };
    const block = setUp(from);
    block.launch(moved(from));
    block.at(300);
    block.motion.land();
    const [de] = block.said("scene retargetSurfaceSystem").at(-1) ?? [];
    expect(block.said("grid request")).toEqual([
      [de, { tiled: false, balloon: 1.5 }],
    ]);
  });

  it("asks for none on WebGPU, which has no grid, or once Surface is left", () => {
    const gpu = setUp(flat, { gpu: true });
    const left = setUp(flat);
    for (const block of [gpu, left]) {
      block.launch(moved(flat));
      block.at(1000);
    }
    left.leaveSurface();
    for (const block of [gpu, left]) {
      block.motion.land();
      expect(block.said("grid request")).toEqual([]);
    }
  });

  it("leaves nothing for the next block", () => {
    const block = setUp(flat);
    block.launch(moved(flat));
    block.at(500);
    block.motion.end();
    expect(block.motion.report()).toBeNull();
    block.begin(510);
    expect(block.motion.report()).toMatchObject({ blend: null, maps: null });
    block.motion.land();
    expect(block.said("grid request")).toEqual([]);
    // Nor does its first step wait for the last one's sake.
    block.launch(moved(flat, 0.4));
    block.compute.showsTarget = false;
    block.at(520);
    expect(block.motion.swaps).toBe(2);
  });
});

describe("the other kinds of session", () => {
  const fourD = scene3D({}, "tesseract");

  it("shows the tracer the 4D view of every frame", () => {
    const block = setUp(fourD, { gpu: true });
    block.at(16);
    block.at(33);
    expect(block.said("slice")).toHaveLength(2);
    expect(block.motion.report()?.fourD).toBe(true);
  });

  it("lets go of the 4D view when a hand takes it", () => {
    const block = setUp(fourD, { gpu: true });
    const saved = { ...block.fourD.pose(), sliceOn: true, sliceCenter: 0.8 };
    block.launch(moved(fourD), { fourD: saved });
    block.at(500);
    const { sliceCenter } = block.fourD;
    block.motion.releaseFourD();
    block.at(1000);
    expect(block.fourD.sliceCenter).toBe(sliceCenter);
  });

  it("keeps a formula's trap", () => {
    const peace = scene3D({}, "mandelboxPeace");
    const block = setUp(peace);
    block.launch(moved(peace, 0.01));
    block.at(500);
    expect(block.said("scene retargetEscapeSystem").at(-1)?.[2]).toEqual(
      peace.shapeTrap,
    );
  });

  it("moves the view of one that cannot morph, whose legs do not begin", () => {
    const pearls = scene3D({}, "inversionPearls");
    const block = setUp(pearls, { gpu: true });
    const { theta } = block.orbit.spherical;
    block.at(500);
    expect(block.orbit.spherical.theta).toBeLessThan(theta);
    expect(block.motion.report()?.swappable).toBe(false);
    expect(block.launch(pearls)).toEqual(expect.any(String));
  });
});
