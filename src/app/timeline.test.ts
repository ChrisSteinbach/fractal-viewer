import {
  DEFAULT_STEP_HOLD_MS,
  DEFAULT_STEP_MORPH_MS,
  MAX_STEP_MS,
  TIMELINE_CAP,
  TIMELINE_STORAGE_KEY,
  TimelineStore,
  DEFAULT_MOTION_SPEED,
  MOTION_SPEED_MAX,
  MOTION_SPEED_MIN,
  inheritedMotionSpeed,
  isMotionBlockMode,
  legSeed,
  motionLegKind,
  playbackTimings,
  replacedKeyframeCopy,
  surfaceMotionKeyframe,
  timelineDurationMs,
} from "./timeline";
import type { SampledSolidStatus } from "./solid-render-status";
import type { SavedSceneMode } from "./collection";
import { encodeScene } from "./persist";
import { toSnapshot } from "./scene-snapshot";
import { initialState } from "./state-initial";
import { MAX_IMPORT_THUMBNAIL_CHARS } from "./collection";
import { PEACE_SIGN_SHAPE } from "../fractal/shapes";

function memoryStorage(initial: Record<string, string> = {}) {
  const store: Record<string, string> = { ...initial };
  return {
    store,
    getItem: (k: string) => (k in store ? store[k] : null),
    setItem: (k: string, v: string) => {
      store[k] = v;
    },
  };
}

describe("TimelineStore construction", () => {
  it("starts empty when storage has no saved timeline", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    expect(timeline.size).toBe(0);
    expect(timeline.all()).toEqual([]);
  });

  it("rolls a fresh seed when storage has no saved timeline", () => {
    const timeline = new TimelineStore({
      storage: memoryStorage(),
      rollSeed: () => 777,
    });
    expect(timeline.seed).toBe(777);
  });
});

describe("TimelineStore add", () => {
  it("appends steps in playback order with default timings", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    timeline.add("v1=a", "thumb-a");
    timeline.add("v1=b", "thumb-b");

    expect(timeline.all().map((s) => s.encoded)).toEqual(["v1=a", "v1=b"]);
    expect(timeline.all()[0].morphMs).toBe(DEFAULT_STEP_MORPH_MS);
    expect(timeline.all()[0].holdMs).toBe(DEFAULT_STEP_HOLD_MS);
  });

  it("returns the created step carrying the given encoded and thumbnail", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    const step = timeline.add("v1=scene-a", "data:image/png;base64,aaa");

    expect(step).not.toBeNull();
    expect(step?.encoded).toBe("v1=scene-a");
    expect(step?.thumbnail).toBe("data:image/png;base64,aaa");
  });

  it("mints unique ids for successive adds", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    const a = timeline.add("v1=a", "");
    const b = timeline.add("v1=b", "");

    expect(a?.id).not.toBe(b?.id);
  });

  it("allows the same scene to be added more than once (no dedupe)", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    timeline.add("v1=a", "");
    timeline.add("v1=b", "");
    timeline.add("v1=a", "");

    expect(timeline.all().map((s) => s.encoded)).toEqual([
      "v1=a",
      "v1=b",
      "v1=a",
    ]);
    expect(timeline.size).toBe(3);
  });

  it("returns null and leaves the list unchanged once at TIMELINE_CAP", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    for (let i = 0; i < TIMELINE_CAP; i++) timeline.add(`v1=scene-${i}`, "");
    expect(timeline.size).toBe(TIMELINE_CAP);

    const result = timeline.add("v1=overflow", "");

    expect(result).toBeNull();
    expect(timeline.size).toBe(TIMELINE_CAP);
    expect(timeline.all().some((s) => s.encoded === "v1=overflow")).toBe(false);
  });
});

describe("TimelineStore remove", () => {
  it("drops the step with the given id", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    const a = timeline.add("v1=a", "");
    timeline.add("v1=b", "");

    timeline.remove(a?.id ?? "");

    expect(timeline.all().map((s) => s.encoded)).toEqual(["v1=b"]);
  });

  it("is a no-op when the id is not present", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    timeline.add("v1=a", "");

    expect(() => timeline.remove("does-not-exist")).not.toThrow();
    expect(timeline.size).toBe(1);
  });
});

describe("TimelineStore move", () => {
  it("swaps a step up with its predecessor", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    timeline.add("v1=a", "");
    timeline.add("v1=b", "");
    timeline.add("v1=c", "");
    const b = timeline.all()[1];

    timeline.move(b.id, -1);

    expect(timeline.all().map((s) => s.encoded)).toEqual([
      "v1=b",
      "v1=a",
      "v1=c",
    ]);
  });

  it("swaps a step down with its successor", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    timeline.add("v1=a", "");
    timeline.add("v1=b", "");
    timeline.add("v1=c", "");
    const b = timeline.all()[1];

    timeline.move(b.id, 1);

    expect(timeline.all().map((s) => s.encoded)).toEqual([
      "v1=a",
      "v1=c",
      "v1=b",
    ]);
  });

  it("is a no-op moving the first step up", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    timeline.add("v1=a", "");
    timeline.add("v1=b", "");
    const a = timeline.all()[0];

    timeline.move(a.id, -1);

    expect(timeline.all().map((s) => s.encoded)).toEqual(["v1=a", "v1=b"]);
  });

  it("is a no-op moving the last step down", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    timeline.add("v1=a", "");
    timeline.add("v1=b", "");
    const b = timeline.all()[1];

    timeline.move(b.id, 1);

    expect(timeline.all().map((s) => s.encoded)).toEqual(["v1=a", "v1=b"]);
  });

  it("is a no-op when the id is unknown", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    timeline.add("v1=a", "");
    timeline.add("v1=b", "");

    expect(() => timeline.move("does-not-exist", -1)).not.toThrow();
    expect(timeline.all().map((s) => s.encoded)).toEqual(["v1=a", "v1=b"]);
  });
});

describe("TimelineStore setThumbnail", () => {
  it("replaces the step's thumbnail and persists it", () => {
    const storage = memoryStorage();
    const timeline = new TimelineStore({ storage });
    timeline.add("v1=a", "data:image/png;base64,points");
    const id = timeline.all()[0].id;

    expect(timeline.setThumbnail(id, "data:image/png;base64,solid")).toBe(true);

    const reloaded = new TimelineStore({ storage });
    expect(reloaded.all()[0].thumbnail).toBe("data:image/png;base64,solid");
  });

  it("leaves the step's encoded, mode and timings alone", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    timeline.add("v1=a", "points-picture", "solid");
    const id = timeline.all()[0].id;
    timeline.setTiming(id, { morphMs: 1500, holdMs: 500 });

    timeline.setThumbnail(id, "solid-picture");

    expect(timeline.all()[0]).toEqual({
      id,
      encoded: "v1=a",
      thumbnail: "solid-picture",
      mode: "solid",
      morphMs: 1500,
      holdMs: 500,
    });
  });

  it("does not reorder the sequence: a corrected step keeps its place", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    timeline.add("v1=a", "");
    timeline.add("v1=b", "");

    timeline.setThumbnail(timeline.all()[0].id, "corrected");

    expect(timeline.all().map((s) => s.encoded)).toEqual(["v1=a", "v1=b"]);
    expect(timeline.size).toBe(2);
  });

  it("reports false and writes nothing when the id is unknown", () => {
    const storage = memoryStorage();
    const timeline = new TimelineStore({ storage });
    timeline.add("v1=a", "points-picture");
    const persisted = storage.store[TIMELINE_STORAGE_KEY];

    expect(timeline.setThumbnail("does-not-exist", "solid-picture")).toBe(
      false,
    );
    expect(timeline.all()[0].thumbnail).toBe("points-picture");
    expect(storage.store[TIMELINE_STORAGE_KEY]).toBe(persisted);
  });
});

describe("TimelineStore setThumbnail holding a document", () => {
  it("patches a step that still holds the document the picture was taken for", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    const step = timeline.add("v1=a", "points-picture", "flame");

    expect(timeline.setThumbnail(step!.id, "flame-picture", "v1=a")).toBe(true);
    expect(timeline.all()[0].thumbnail).toBe("flame-picture");
  });

  it("refuses a step whose document was replaced since, and writes nothing", () => {
    const storage = memoryStorage();
    const timeline = new TimelineStore({ storage });
    const step = timeline.add("v1=a", "points-picture", "flame");
    timeline.replace(step!.id, {
      encoded: "v1=b",
      thumbnail: "b-picture",
      mode: "flame",
    });
    const persisted = storage.store[TIMELINE_STORAGE_KEY];

    expect(timeline.setThumbnail(step!.id, "a-flame-picture", "v1=a")).toBe(
      false,
    );
    expect(timeline.all()[0].thumbnail).toBe("b-picture");
    expect(storage.store[TIMELINE_STORAGE_KEY]).toBe(persisted);
  });
});

describe("TimelineStore replace", () => {
  const solidStatus: SampledSolidStatus = {
    kind: "sampled-solid",
    phase: "complete",
    requestedResolution: 192,
    effectiveResolution: 160,
    iterationsDone: 10,
    iterationsBudget: 10,
  };

  it("writes the new scene, picture and renderer into the step", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    const step = timeline.add("v1=a", "a-picture", "flame");

    timeline.replace(step!.id, {
      encoded: "v1=b",
      thumbnail: "b-picture",
      mode: "surface",
    });

    const [replaced] = timeline.all();
    expect(replaced.encoded).toBe("v1=b");
    expect(replaced.thumbnail).toBe("b-picture");
    expect(replaced.mode).toBe("surface");
  });

  it("keeps the step's id, its place in the sequence and both timings", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    timeline.add("v1=a", "");
    const middle = timeline.add("v1=b", "");
    timeline.add("v1=c", "");
    timeline.setTiming(middle!.id, { morphMs: 1500, holdMs: 7000 });

    timeline.replace(middle!.id, { encoded: "v1=B", thumbnail: "" });

    const steps = timeline.all();
    expect(steps.map((s) => s.encoded)).toEqual(["v1=a", "v1=B", "v1=c"]);
    expect(steps[1].id).toBe(middle!.id);
    expect(steps[1].morphMs).toBe(1500);
    expect(steps[1].holdMs).toBe(7000);
  });

  it("keeps the continuous-motion speed when the new renderer can carry it", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    const step = timeline.add("v1=a", "", "flame");
    timeline.setMotion(step!.id, 1.7);

    timeline.replace(step!.id, {
      encoded: "v1=b",
      thumbnail: "",
      mode: "surface",
    });

    expect(timeline.all()[0].motionSpeed).toBe(1.7);
  });

  it("drops the continuous-motion speed when the new renderer cannot carry it", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    const step = timeline.add("v1=a", "", "surface");
    timeline.setMotion(step!.id, 1.7);

    timeline.replace(step!.id, { encoded: "v1=b", thumbnail: "" });

    expect("motionSpeed" in timeline.all()[0]).toBe(false);
  });

  it("keeps sampled Solid status for a Solid keyframe only", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    const a = timeline.add("v1=a", "");
    const b = timeline.add("v1=b", "");

    timeline.replace(a!.id, {
      encoded: "v1=A",
      thumbnail: "",
      mode: "solid",
      solidStatus,
    });
    timeline.replace(b!.id, {
      encoded: "v1=B",
      thumbnail: "",
      mode: "flame",
      solidStatus,
    });

    const [first, second] = timeline.all();
    expect(first.solidStatus).toEqual(solidStatus);
    expect("solidStatus" in second).toBe(false);
  });

  it("returns the step as it was, untouched by edits made after the replace", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    const step = timeline.add("v1=a", "a-picture", "flame");

    const before = timeline.replace(step!.id, {
      encoded: "v1=b",
      thumbnail: "b-picture",
      mode: "flame",
    });
    timeline.setTiming(step!.id, { holdMs: 9000 });
    timeline.setThumbnail(step!.id, "b-corrected");

    expect(before).toEqual({
      id: step!.id,
      encoded: "v1=a",
      thumbnail: "a-picture",
      mode: "flame",
      morphMs: DEFAULT_STEP_MORPH_MS,
      holdMs: DEFAULT_STEP_HOLD_MS,
    });
  });

  it("returns null and writes nothing when the id is unknown", () => {
    const storage = memoryStorage();
    const timeline = new TimelineStore({ storage });
    timeline.add("v1=a", "");
    const persisted = storage.store[TIMELINE_STORAGE_KEY];

    expect(
      timeline.replace("does-not-exist", { encoded: "v1=b", thumbnail: "" }),
    ).toBeNull();
    expect(timeline.all()[0].encoded).toBe("v1=a");
    expect(storage.store[TIMELINE_STORAGE_KEY]).toBe(persisted);
  });

  it("persists: a reload sees the replaced keyframe", () => {
    const storage = memoryStorage();
    const timeline = new TimelineStore({ storage });
    const step = timeline.add("v1=a", "", "flame");
    timeline.setMotion(step!.id, 2);

    timeline.replace(step!.id, {
      encoded: "v1=b",
      thumbnail: "data:image/png;base64,b",
      mode: "flame",
    });

    const [reloaded] = new TimelineStore({ storage }).all();
    expect(reloaded).toEqual({
      id: step!.id,
      encoded: "v1=b",
      thumbnail: "data:image/png;base64,b",
      mode: "flame",
      morphMs: DEFAULT_STEP_MORPH_MS,
      holdMs: DEFAULT_STEP_HOLD_MS,
      motionSpeed: 2,
    });
  });
});

describe("TimelineStore revertReplace", () => {
  it("puts the replaced scene back, under the same id and place", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    timeline.add("v1=a", "");
    const step = timeline.add("v1=b", "b-picture", "flame");
    timeline.add("v1=c", "");
    const original = timeline.all();

    const before = timeline.replace(step!.id, {
      encoded: "v1=B",
      thumbnail: "B-picture",
      mode: "surface",
    });
    expect(timeline.revertReplace(before!)).toBe(true);

    expect(timeline.all()).toEqual(original);
  });

  it("restores a continuous-motion speed the replace dropped", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    const step = timeline.add("v1=a", "", "surface");
    timeline.setMotion(step!.id, 0.6);

    const before = timeline.replace(step!.id, {
      encoded: "v1=b",
      thumbnail: "",
    });
    timeline.revertReplace(before!);

    expect(timeline.all()[0].mode).toBe("surface");
    expect(timeline.all()[0].motionSpeed).toBe(0.6);
  });

  it("keeps a timing edit made after the replace", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    const step = timeline.add("v1=a", "");

    const before = timeline.replace(step!.id, {
      encoded: "v1=b",
      thumbnail: "",
    });
    timeline.setTiming(step!.id, { morphMs: 500 });
    timeline.revertReplace(before!);

    expect(timeline.all()[0].encoded).toBe("v1=a");
    expect(timeline.all()[0].morphMs).toBe(500);
  });

  it("returns false and writes nothing when the step is gone", () => {
    const storage = memoryStorage();
    const timeline = new TimelineStore({ storage });
    const step = timeline.add("v1=a", "");
    const before = timeline.replace(step!.id, {
      encoded: "v1=b",
      thumbnail: "",
    });
    timeline.remove(step!.id);
    const persisted = storage.store[TIMELINE_STORAGE_KEY];

    expect(timeline.revertReplace(before!)).toBe(false);
    expect(timeline.size).toBe(0);
    expect(storage.store[TIMELINE_STORAGE_KEY]).toBe(persisted);
  });
});

describe("replacedKeyframeCopy", () => {
  it("names only the keyframe when the renderer is unchanged", () => {
    expect(replacedKeyframeCopy(3, { mode: "flame" }, "flame")).toBe(
      "Keyframe 3 replaced",
    );
  });

  it("says where a keyframe moved to another renderer now plays", () => {
    expect(replacedKeyframeCopy(2, { mode: "flame" }, "surface")).toBe(
      "Keyframe 2 replaced — now plays in Surface",
    );
  });

  it("calls the explorer Points", () => {
    expect(replacedKeyframeCopy(1, { mode: "solid" }, undefined)).toBe(
      "Keyframe 1 replaced — now plays in Points",
    );
  });

  it("says the continuous-motion flag is off when the new renderer cannot carry it", () => {
    expect(
      replacedKeyframeCopy(4, { mode: "surface", motionSpeed: 1 }, undefined),
    ).toBe("Keyframe 4 replaced — now plays in Points, continuous motion off");
  });

  it("keeps quiet about motion a Flame-to-Surface move carries over", () => {
    expect(
      replacedKeyframeCopy(4, { mode: "flame", motionSpeed: 1 }, "surface"),
    ).toBe("Keyframe 4 replaced — now plays in Surface");
  });
});

describe("TimelineStore setTiming", () => {
  it("clamps a provided morphMs/holdMs to [0, MAX_STEP_MS]", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    timeline.add("v1=a", "");
    const id = timeline.all()[0].id;

    timeline.setTiming(id, { morphMs: -500, holdMs: MAX_STEP_MS + 5000 });

    expect(timeline.all()[0].morphMs).toBe(0);
    expect(timeline.all()[0].holdMs).toBe(MAX_STEP_MS);
  });

  it("only changes the fields provided, leaving the other alone", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    timeline.add("v1=a", "");
    const id = timeline.all()[0].id;

    timeline.setTiming(id, { morphMs: 1234 });

    expect(timeline.all()[0].morphMs).toBe(1234);
    expect(timeline.all()[0].holdMs).toBe(DEFAULT_STEP_HOLD_MS);
  });

  it("leaves the old value when a provided value is non-finite", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    timeline.add("v1=a", "");
    const id = timeline.all()[0].id;

    timeline.setTiming(id, { morphMs: NaN, holdMs: Infinity });

    expect(timeline.all()[0].morphMs).toBe(DEFAULT_STEP_MORPH_MS);
    expect(timeline.all()[0].holdMs).toBe(DEFAULT_STEP_HOLD_MS);
  });

  it("is a no-op when the id is unknown", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    timeline.add("v1=a", "");

    expect(() =>
      timeline.setTiming("does-not-exist", { morphMs: 500 }),
    ).not.toThrow();
    expect(timeline.all()[0].morphMs).toBe(DEFAULT_STEP_MORPH_MS);
  });
});

describe("TimelineStore persistence", () => {
  it("round-trips steps and seed through storage", () => {
    const storage = memoryStorage();
    const first = new TimelineStore({ storage, rollSeed: () => 42 });
    first.add("v1=a", "thumb-a");
    first.add("v1=b", "thumb-b");

    const second = new TimelineStore({ storage });

    expect(second.all().map((s) => s.encoded)).toEqual(["v1=a", "v1=b"]);
    expect(second.seed).toBe(42);
  });

  it("never throws on garbage JSON and starts empty", () => {
    const storage = memoryStorage({ [TIMELINE_STORAGE_KEY]: "not json{" });
    const timeline = new TimelineStore({ storage });
    expect(timeline.size).toBe(0);
  });

  it("drops a malformed step while keeping the valid ones around it", () => {
    const storage = memoryStorage({
      [TIMELINE_STORAGE_KEY]: JSON.stringify({
        seed: 1,
        steps: [
          {
            id: "1",
            encoded: "v1=good-a",
            thumbnail: "",
            morphMs: 1000,
            holdMs: 500,
          },
          {
            id: "2",
            encoded: "v1=bad",
            thumbnail: "",
            morphMs: "oops",
            holdMs: 500,
          },
          {
            id: "3",
            encoded: "v1=good-b",
            thumbnail: "",
            morphMs: 1000,
            holdMs: 500,
          },
        ],
      }),
    });

    const timeline = new TimelineStore({ storage });

    expect(timeline.all().map((s) => s.encoded)).toEqual([
      "v1=good-a",
      "v1=good-b",
    ]);
  });

  it('loads a hostile (non-"data:image/") stored thumbnail as "" while keeping the step, and leaves storage as written', () => {
    const raw = JSON.stringify({
      seed: 1,
      steps: [
        {
          id: "1",
          encoded: "v1=a",
          thumbnail: "https://evil.example/x.png",
          morphMs: 1000,
          holdMs: 500,
        },
      ],
    });
    const storage = memoryStorage({ [TIMELINE_STORAGE_KEY]: raw });

    const timeline = new TimelineStore({ storage });

    expect(timeline.all()).toEqual([
      {
        id: "1",
        encoded: "v1=a",
        thumbnail: "",
        morphMs: 1000,
        holdMs: 500,
        mode: undefined,
      },
    ]);
    // Validation happens at DECODE time — storage keeps whatever was written.
    expect(storage.store[TIMELINE_STORAGE_KEY]).toBe(raw);
  });

  it('loads an over-long stored data: thumbnail as "" while keeping the step', () => {
    const storage = memoryStorage({
      [TIMELINE_STORAGE_KEY]: JSON.stringify({
        seed: 1,
        steps: [
          {
            id: "1",
            encoded: "v1=a",
            thumbnail:
              "data:image/png;base64," + "a".repeat(MAX_IMPORT_THUMBNAIL_CHARS),
            morphMs: 1000,
            holdMs: 500,
          },
        ],
      }),
    });

    const timeline = new TimelineStore({ storage });

    expect(timeline.all()).toEqual([
      {
        id: "1",
        encoded: "v1=a",
        thumbnail: "",
        morphMs: 1000,
        holdMs: 500,
        mode: undefined,
      },
    ]);
  });

  it("loads a valid stored data:image thumbnail unchanged", () => {
    const storage = memoryStorage({
      [TIMELINE_STORAGE_KEY]: JSON.stringify({
        seed: 1,
        steps: [
          {
            id: "1",
            encoded: "v1=a",
            thumbnail: "data:image/png;base64,aaa",
            morphMs: 1000,
            holdMs: 500,
          },
        ],
      }),
    });

    const timeline = new TimelineStore({ storage });

    expect(timeline.all()[0].thumbnail).toBe("data:image/png;base64,aaa");
  });

  it("clamps a non-finite stored timing rather than dropping the step", () => {
    const storage = memoryStorage({
      [TIMELINE_STORAGE_KEY]:
        '{"seed":1,"steps":[{"id":"1","encoded":"v1=a","thumbnail":"","morphMs":1e999,"holdMs":500}]}',
    });

    const timeline = new TimelineStore({ storage });

    expect(timeline.size).toBe(1);
    expect(timeline.all()[0].morphMs).toBe(MAX_STEP_MS);
  });

  it("re-rolls the seed when the stored seed is non-finite", () => {
    const storage = memoryStorage({
      [TIMELINE_STORAGE_KEY]: '{"seed":1e999,"steps":[]}',
    });

    const timeline = new TimelineStore({ storage, rollSeed: () => 999 });

    expect(timeline.seed).toBe(999);
  });

  it("re-rolls the seed when missing, while keeping valid steps", () => {
    const storage = memoryStorage({
      [TIMELINE_STORAGE_KEY]: JSON.stringify({
        steps: [
          {
            id: "1",
            encoded: "v1=a",
            thumbnail: "",
            morphMs: 1000,
            holdMs: 500,
          },
        ],
      }),
    });

    const timeline = new TimelineStore({ storage, rollSeed: () => 555 });

    expect(timeline.seed).toBe(555);
    expect(timeline.size).toBe(1);
  });

  it("truncates steps beyond TIMELINE_CAP to the first 20", () => {
    const steps = Array.from({ length: TIMELINE_CAP + 5 }, (_, i) => ({
      id: `${i}`,
      encoded: `v1=scene-${i}`,
      thumbnail: "",
      morphMs: 1000,
      holdMs: 500,
    }));
    const storage = memoryStorage({
      [TIMELINE_STORAGE_KEY]: JSON.stringify({ seed: 1, steps }),
    });

    const timeline = new TimelineStore({ storage });

    expect(timeline.size).toBe(TIMELINE_CAP);
    expect(timeline.all().map((s) => s.encoded)).toEqual(
      steps.slice(0, TIMELINE_CAP).map((s) => s.encoded),
    );
  });

  it("does not throw when storage.setItem throws (e.g. a full quota), and does not shorten the list", () => {
    const store: Record<string, string> = {};
    const storage = {
      getItem: (k: string) => (k in store ? store[k] : null),
      setItem: () => {
        throw new Error("quota exceeded");
      },
    };

    const timeline = new TimelineStore({ storage });

    expect(() => {
      timeline.add("v1=a", "");
      timeline.add("v1=b", "");
    }).not.toThrow();

    expect(timeline.all().map((s) => s.encoded)).toEqual(["v1=a", "v1=b"]);
    expect(store[TIMELINE_STORAGE_KEY]).toBeUndefined();
  });
});

describe("TimelineStore restore", () => {
  it("re-inserts a removed step at the index it was removed from", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    timeline.add("v1=a", "");
    const b = timeline.add("v1=b", "");
    timeline.add("v1=c", "");
    if (!b) throw new Error("add unexpectedly refused");
    timeline.remove(b.id);

    timeline.restore(b, 1);

    expect(timeline.all().map((s) => s.encoded)).toEqual([
      "v1=a",
      "v1=b",
      "v1=c",
    ]);
  });

  it("clamps a stale index past the end to the tail", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    timeline.add("v1=a", "");
    timeline.add("v1=b", "");
    const c = timeline.add("v1=c", "");
    if (!c) throw new Error("add unexpectedly refused");
    timeline.remove(c.id);
    const aStep = timeline.all()[0];
    timeline.remove(aStep.id);

    timeline.restore(c, 2);

    expect(timeline.all().map((s) => s.encoded)).toEqual(["v1=b", "v1=c"]);
  });

  it("is a no-op when a step with the same id is already present", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    const a = timeline.add("v1=a", "");
    if (!a) throw new Error("add unexpectedly refused");

    timeline.restore(a, 0);

    expect(timeline.size).toBe(1);
  });

  it("refuses (rather than evicts) when the timeline is back at TIMELINE_CAP", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    for (let i = 0; i < TIMELINE_CAP; i++) timeline.add(`v1=s${i}`, "");
    const first = timeline.all()[0];
    timeline.remove(first.id);
    timeline.add("v1=refill", "");

    timeline.restore(first, 0);

    expect(timeline.size).toBe(TIMELINE_CAP);
    expect(timeline.all().some((s) => s.id === first.id)).toBe(false);
  });

  it("persists the restored step", () => {
    const storage = memoryStorage();
    const timeline = new TimelineStore({ storage });
    const a = timeline.add("v1=a", "");
    if (!a) throw new Error("add unexpectedly refused");
    timeline.remove(a.id);

    timeline.restore(a, 0);

    const reloaded = new TimelineStore({ storage });
    expect(reloaded.all().map((s) => s.encoded)).toEqual(["v1=a"]);
  });
});

describe("TimelineStore mode", () => {
  const solidStatus: SampledSolidStatus = {
    kind: "sampled-solid",
    phase: "complete",
    requestedResolution: 192,
    effectiveResolution: 160,
    iterationsDone: 10,
    iterationsBudget: 10,
  };

  it("round-trips a mode tag through storage", () => {
    const storage = memoryStorage();
    new TimelineStore({ storage }).add("v1=a", "thumb-a", "flame");

    const reloaded = new TimelineStore({ storage });

    expect(reloaded.all()[0].mode).toBe("flame");
  });

  it("add without a mode leaves it undefined", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    const step = timeline.add("v1=a", "");

    expect(step?.mode).toBeUndefined();
  });

  it("round-trips optional sampled Solid status while old steps stay valid", () => {
    const storage = memoryStorage();
    new TimelineStore({ storage }).add(
      "v1=solid",
      "thumb",
      "solid",
      solidStatus,
    );
    expect(new TimelineStore({ storage }).all()[0].solidStatus).toEqual(
      solidStatus,
    );
  });

  it("loads a legacy step with no mode field at all, mode undefined and the step intact", () => {
    const storage = memoryStorage({
      [TIMELINE_STORAGE_KEY]: JSON.stringify({
        seed: 1,
        steps: [
          {
            id: "1",
            encoded: "v1=a",
            thumbnail: "data:image/png;base64,aaa",
            morphMs: 1000,
            holdMs: 500,
          },
        ],
      }),
    });

    const timeline = new TimelineStore({ storage });

    expect(timeline.size).toBe(1);
    expect(timeline.all()[0]).toEqual({
      id: "1",
      encoded: "v1=a",
      thumbnail: "data:image/png;base64,aaa",
      morphMs: 1000,
      holdMs: 500,
      mode: undefined,
    });
  });

  it("drops a garbage stored mode string to undefined while keeping the step", () => {
    const storage = memoryStorage({
      [TIMELINE_STORAGE_KEY]: JSON.stringify({
        seed: 1,
        steps: [
          {
            id: "1",
            encoded: "v1=a",
            thumbnail: "",
            morphMs: 1000,
            holdMs: 500,
            mode: "neon",
          },
        ],
      }),
    });

    const timeline = new TimelineStore({ storage });

    expect(timeline.size).toBe(1);
    expect(timeline.all()[0].mode).toBeUndefined();
    expect(timeline.all()[0].encoded).toBe("v1=a");
  });

  it("drops a garbage stored mode number to undefined while keeping the step", () => {
    const storage = memoryStorage({
      [TIMELINE_STORAGE_KEY]: JSON.stringify({
        seed: 1,
        steps: [
          {
            id: "1",
            encoded: "v1=a",
            thumbnail: "",
            morphMs: 1000,
            holdMs: 500,
            mode: 42,
          },
        ],
      }),
    });

    const timeline = new TimelineStore({ storage });

    expect(timeline.size).toBe(1);
    expect(timeline.all()[0].mode).toBeUndefined();
    expect(timeline.all()[0].encoded).toBe("v1=a");
  });

  it("restore after remove preserves the removed step's mode", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    const a = timeline.add("v1=a", "", "solid");
    if (!a) throw new Error("add unexpectedly refused");
    timeline.remove(a.id);

    timeline.restore(a, 0);

    expect(timeline.all()[0].mode).toBe("solid");
  });
});

describe("TimelineStore clear", () => {
  it("empties the steps and re-rolls the seed", () => {
    let rolls = 0;
    const timeline = new TimelineStore({
      storage: memoryStorage(),
      rollSeed: () => ++rolls * 1000,
    });
    timeline.add("v1=a", "");
    const seedBefore = timeline.seed;

    timeline.clear();

    expect(timeline.size).toBe(0);
    expect(timeline.all()).toEqual([]);
    expect(timeline.seed).not.toBe(seedBefore);
  });

  it("persists the cleared state: a second store over the same storage sees it empty with the new seed", () => {
    const storage = memoryStorage();
    const timeline = new TimelineStore({ storage, rollSeed: () => 42 });
    timeline.add("v1=a", "");

    timeline.clear();

    const reloaded = new TimelineStore({ storage });
    expect(reloaded.size).toBe(0);
    expect(reloaded.seed).toBe(timeline.seed);
  });
});

describe("TimelineStore replaceAll", () => {
  it("replaces the existing steps wholesale, in the given order", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    timeline.add("v1=old-a", "");
    timeline.add("v1=old-b", "");

    timeline.replaceAll([
      {
        encoded: "v1=new-a",
        thumbnail: "thumb-a",
        morphMs: 1000,
        holdMs: 500,
      },
      {
        encoded: "v1=new-b",
        thumbnail: "thumb-b",
        morphMs: 2000,
        holdMs: 1000,
      },
      {
        encoded: "v1=new-c",
        thumbnail: "thumb-c",
        morphMs: 3000,
        holdMs: 1500,
      },
    ]);

    expect(timeline.all().map((s) => s.encoded)).toEqual([
      "v1=new-a",
      "v1=new-b",
      "v1=new-c",
    ]);
  });

  it("stores the given seed", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });

    timeline.replaceAll([], 1234);

    expect(timeline.seed).toBe(1234);
  });

  it("rolls a fresh seed when none is given", () => {
    const seeds = [7, 99];
    let i = 0;
    const timeline = new TimelineStore({
      storage: memoryStorage(),
      rollSeed: () => seeds[i++],
    });
    expect(timeline.seed).toBe(7);

    timeline.replaceAll([
      { encoded: "v1=a", thumbnail: "", morphMs: 1000, holdMs: 500 },
    ]);

    expect(timeline.seed).toBe(99);
  });

  it("mints fresh ids for the imported steps", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });

    timeline.replaceAll([
      { encoded: "v1=a", thumbnail: "", morphMs: 1000, holdMs: 500 },
      { encoded: "v1=b", thumbnail: "", morphMs: 1000, holdMs: 500 },
    ]);

    const [a, b] = timeline.all();
    expect(a.id).toBeTruthy();
    expect(b.id).toBeTruthy();
    expect(a.id).not.toBe(b.id);
  });

  it("clamps timings to [0, MAX_STEP_MS]", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });

    timeline.replaceAll([
      { encoded: "v1=a", thumbnail: "", morphMs: Infinity, holdMs: -5 },
    ]);

    expect(timeline.all()[0].morphMs).toBe(MAX_STEP_MS);
    expect(timeline.all()[0].holdMs).toBe(0);
  });

  it("truncates beyond TIMELINE_CAP", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    const steps = Array.from({ length: TIMELINE_CAP + 3 }, (_, i) => ({
      encoded: `v1=scene-${i}`,
      thumbnail: "",
      morphMs: 1000,
      holdMs: 500,
    }));

    timeline.replaceAll(steps);

    expect(timeline.size).toBe(TIMELINE_CAP);
    expect(timeline.all().map((s) => s.encoded)).toEqual(
      steps.slice(0, TIMELINE_CAP).map((s) => s.encoded),
    );
  });

  it("persists: a second store over the same storage sees the imported steps and seed", () => {
    const storage = memoryStorage();
    const first = new TimelineStore({ storage });

    first.replaceAll(
      [
        { encoded: "v1=a", thumbnail: "thumb-a", morphMs: 1000, holdMs: 500 },
        {
          encoded: "v1=b",
          thumbnail: "thumb-b",
          morphMs: 2000,
          holdMs: 1000,
        },
      ],
      4242,
    );

    const second = new TimelineStore({ storage });

    expect(second.all().map((s) => s.encoded)).toEqual(["v1=a", "v1=b"]);
    expect(second.seed).toBe(4242);
  });

  it("keeps each step's mode tag", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });

    timeline.replaceAll([
      {
        encoded: "v1=a",
        thumbnail: "",
        morphMs: 1000,
        holdMs: 500,
        mode: "flame",
      },
    ]);

    expect(timeline.all()[0].mode).toBe("flame");
  });

  it("round-trips a previous all() snapshot — the undo path", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    timeline.add("v1=a", "thumb-a");
    timeline.add("v1=b", "thumb-b");
    const prev = timeline.all();
    const prevSeed = timeline.seed;

    timeline.replaceAll(
      [{ encoded: "v1=c", thumbnail: "", morphMs: 1000, holdMs: 500 }],
      9999,
    );
    timeline.replaceAll(prev, prevSeed);

    expect(timeline.all().map((s) => s.encoded)).toEqual(["v1=a", "v1=b"]);
    expect(timeline.seed).toBe(prevSeed);
  });
});

describe("legSeed", () => {
  it("maps (seed, index) to one fixed value — the leg a saved timeline replays", () => {
    // Playback determinism is a claim about WHICH seed leg i gets, so the
    // number is written down: calling the same pure function twice and
    // comparing could not fail. Recomputed from the shipped derivation
    // (mulberry32 of `seed ^ imul(index + 1, 0x9e3779b9)`, scaled to u32),
    // all integer/bit arithmetic and therefore exact on any engine — a
    // changed hash constant reshuffles every stored timeline's playback and
    // has to fail here.
    expect(legSeed(42, 0)).toBe(2067236868);
    expect(legSeed(42, 1)).toBe(3257649202);
  });

  it("differs across leg indices for the same seed", () => {
    expect(legSeed(42, 0)).not.toBe(legSeed(42, 1));
  });

  it("differs across seeds for the same leg index", () => {
    expect(legSeed(42, 0)).not.toBe(legSeed(43, 0));
  });

  it("returns an integer in [0, 2^32)", () => {
    const value = legSeed(123456789, 7);
    expect(Number.isInteger(value)).toBe(true);
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThan(0x100000000);
  });
});

describe("playbackTimings", () => {
  it("enters the first step by a cut: its morph plays as zero, its hold is kept", () => {
    expect(
      playbackTimings([
        { morphMs: 4000, holdMs: 2000 },
        { morphMs: 3000, holdMs: 1000 },
      ]),
    ).toEqual([
      { morphMs: 0, holdMs: 2000 },
      { morphMs: 3000, holdMs: 1000 },
    ]);
  });

  it("leaves the stored steps alone, so a reorder can bring the morph back", () => {
    const steps = [
      { morphMs: 4000, holdMs: 2000 },
      { morphMs: 3000, holdMs: 1000 },
    ];

    playbackTimings(steps);

    expect(steps[0].morphMs).toBe(4000);
    expect(playbackTimings([steps[1], steps[0]])[1].morphMs).toBe(4000);
  });

  it("is empty for an empty timeline", () => {
    expect(playbackTimings([])).toEqual([]);
  });
});

describe("timelineDurationMs", () => {
  it("sums every step's morph and hold except the first step's morph, which is a cut", () => {
    const total = timelineDurationMs([
      { morphMs: 1000, holdMs: 500 },
      { morphMs: 2000, holdMs: 1500 },
    ]);

    expect(total).toBe(4000);
  });

  it("does not depend on the first step's stored morph", () => {
    expect(
      timelineDurationMs([
        { morphMs: 0, holdMs: 500 },
        { morphMs: 2000, holdMs: 1500 },
      ]),
    ).toBe(
      timelineDurationMs([
        { morphMs: 30_000, holdMs: 500 },
        { morphMs: 2000, holdMs: 1500 },
      ]),
    );
  });

  it("is 0 for an empty list", () => {
    expect(timelineDurationMs([])).toBe(0);
  });
});

describe("TimelineStore with an encoded tiled scene", () => {
  it("carries the block through add and persistence byte-for-byte", () => {
    const encoded = encodeScene({
      ...toSnapshot(initialState(false)),
      tiling: { group: "f4", clip: PEACE_SIGN_SHAPE },
    });
    const storage = memoryStorage();
    const timeline = new TimelineStore({ storage, rollSeed: () => 42 });
    timeline.add(encoded, "thumb");

    expect(timeline.all()[0].encoded).toBe(encoded);
    // A fresh instance over the same storage still carries the string — the
    // timeline treats encoded opaquely, so the tiling block rides it.
    const reloaded = new TimelineStore({ storage, rollSeed: () => 43 });
    expect(reloaded.all()[0].encoded).toBe(encoded);
    expect(reloaded.all()[0].morphMs).toBe(DEFAULT_STEP_MORPH_MS);
  });
});

describe("TimelineStore setMotion", () => {
  it("flags a Flame step with the given speed", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    const step = timeline.add("v1=a", "", "flame");

    expect(timeline.setMotion(step!.id, 1.5)).toBe(true);
    expect(timeline.all()[0].motionSpeed).toBe(1.5);
  });

  it("flags a Surface step with the given speed", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    const step = timeline.add("v1=a", "", "surface");

    expect(timeline.setMotion(step!.id, 0.7)).toBe(true);
    expect(timeline.all()[0].motionSpeed).toBe(0.7);
  });

  it("refuses to flag a step that is not a Flame or Surface keyframe", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    const points = timeline.add("v1=a", "");
    const solid = timeline.add("v1=b", "", "solid");

    expect(timeline.setMotion(points!.id, 1)).toBe(false);
    expect(timeline.setMotion(solid!.id, 1)).toBe(false);
    expect(timeline.all().every((s) => !("motionSpeed" in s))).toBe(true);
  });

  it("clamps a speed into the speed sliders' domain", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    const a = timeline.add("v1=a", "", "flame");
    const b = timeline.add("v1=b", "", "flame");

    timeline.setMotion(a!.id, 99);
    timeline.setMotion(b!.id, 0);

    expect(timeline.all().map((s) => s.motionSpeed)).toEqual([
      MOTION_SPEED_MAX,
      MOTION_SPEED_MIN,
    ]);
  });

  it("leaves the speed alone on a non-finite value", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });
    const step = timeline.add("v1=a", "", "flame");
    timeline.setMotion(step!.id, 2);

    expect(timeline.setMotion(step!.id, Number.NaN)).toBe(false);
    expect(timeline.all()[0].motionSpeed).toBe(2);
  });

  it("unflagging removes the field so the stored step is classic again", () => {
    const storage = memoryStorage();
    const timeline = new TimelineStore({ storage });
    const step = timeline.add("v1=a", "", "flame");
    const classic = storage.store[TIMELINE_STORAGE_KEY];

    timeline.setMotion(step!.id, 2);
    timeline.setMotion(step!.id, undefined);

    expect(storage.store[TIMELINE_STORAGE_KEY]).toBe(classic);
  });

  it("survives a reload from storage", () => {
    const storage = memoryStorage();
    const timeline = new TimelineStore({ storage });
    const step = timeline.add("v1=a", "", "flame");
    timeline.setMotion(step!.id, 0.5);

    const reloaded = new TimelineStore({ storage });

    expect(reloaded.all()[0].motionSpeed).toBe(0.5);
  });
});

describe("TimelineStore motionSpeed load sanitizing", () => {
  it("drops a stored speed on a step that is not Flame", () => {
    const storage = memoryStorage({
      [TIMELINE_STORAGE_KEY]: JSON.stringify({
        seed: 1,
        steps: [
          {
            id: "a",
            encoded: "v1=a",
            thumbnail: "",
            morphMs: 1,
            holdMs: 1,
            mode: "solid",
            motionSpeed: 2,
          },
        ],
      }),
    });

    const timeline = new TimelineStore({ storage });

    expect("motionSpeed" in timeline.all()[0]).toBe(false);
  });

  it("keeps a stored speed on a Surface step", () => {
    const storage = memoryStorage({
      [TIMELINE_STORAGE_KEY]: JSON.stringify({
        seed: 1,
        steps: [
          {
            id: "a",
            encoded: "v1=a",
            thumbnail: "",
            morphMs: 1,
            holdMs: 1,
            mode: "surface",
            motionSpeed: 2,
          },
        ],
      }),
    });

    const timeline = new TimelineStore({ storage });

    expect(timeline.all()[0].motionSpeed).toBe(2);
  });

  it("drops a non-numeric stored speed but keeps the step", () => {
    const storage = memoryStorage({
      [TIMELINE_STORAGE_KEY]: JSON.stringify({
        seed: 1,
        steps: [
          {
            id: "a",
            encoded: "v1=a",
            thumbnail: "",
            morphMs: 1,
            holdMs: 1,
            mode: "flame",
            motionSpeed: "fast",
          },
        ],
      }),
    });

    const timeline = new TimelineStore({ storage });

    expect(timeline.size).toBe(1);
    expect("motionSpeed" in timeline.all()[0]).toBe(false);
  });

  it("clamps an out-of-range stored speed", () => {
    const storage = memoryStorage({
      [TIMELINE_STORAGE_KEY]: JSON.stringify({
        seed: 1,
        steps: [
          {
            id: "a",
            encoded: "v1=a",
            thumbnail: "",
            morphMs: 1,
            holdMs: 1,
            mode: "flame",
            motionSpeed: 40,
          },
        ],
      }),
    });

    const timeline = new TimelineStore({ storage });

    expect(timeline.all()[0].motionSpeed).toBe(MOTION_SPEED_MAX);
  });

  it("replaceAll keeps a Flame step's speed and drops a Points step's", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });

    timeline.replaceAll([
      {
        encoded: "v1=a",
        thumbnail: "",
        morphMs: 1,
        holdMs: 1,
        mode: "flame",
        motionSpeed: 2,
      },
      { encoded: "v1=b", thumbnail: "", morphMs: 1, holdMs: 1, motionSpeed: 2 },
    ]);

    expect(timeline.all().map((s) => s.motionSpeed)).toEqual([2, undefined]);
  });
});

describe("TimelineStore replaceAll motionSpeed", () => {
  it("keeps a Surface step's speed", () => {
    const timeline = new TimelineStore({ storage: memoryStorage() });

    timeline.replaceAll([
      {
        encoded: "v1=a",
        thumbnail: "",
        morphMs: 1,
        holdMs: 1,
        mode: "surface",
        motionSpeed: 1.5,
      },
    ]);

    expect(timeline.all()[0].motionSpeed).toBe(1.5);
  });
});

describe("isMotionBlockMode", () => {
  it("admits Flame and Surface keyframes only", () => {
    expect(
      [undefined, "flame", "solid", "surface"].map((mode) =>
        isMotionBlockMode(mode as SavedSceneMode | undefined),
      ),
    ).toEqual([false, true, false, true]);
  });
});

describe("motionLegKind", () => {
  const flagged = { motionSpeed: 1 };
  const plain = {};

  it("is classic when neither end of the leg is flagged", () => {
    expect(motionLegKind([plain, plain], 1)).toBe("classic");
  });

  it("enters a block on the leg into its first flagged step", () => {
    expect(motionLegKind([plain, flagged, flagged], 1)).toBe("enter");
  });

  it("treats the first step of the timeline as entering when flagged", () => {
    expect(motionLegKind([flagged, flagged], 0)).toBe("enter");
  });

  it("is inside when both ends are flagged", () => {
    expect(motionLegKind([plain, flagged, flagged], 2)).toBe("inside");
  });

  it("leaves the block at the first unflagged step", () => {
    expect(motionLegKind([flagged, flagged, plain], 2)).toBe("leave");
  });

  it("is inside when both flagged ends share a render mode", () => {
    const steps = [
      { mode: "surface" as const, motionSpeed: 1 },
      { mode: "surface" as const, motionSpeed: 2 },
    ];

    expect(motionLegKind(steps, 1)).toBe("inside");
  });

  it("enters a new block where two flagged runs change render mode", () => {
    const steps = [
      { mode: "flame" as const, motionSpeed: 1 },
      { mode: "flame" as const, motionSpeed: 1 },
      { mode: "surface" as const, motionSpeed: 1 },
      { mode: "surface" as const, motionSpeed: 1 },
    ];

    expect(steps.map((_, i) => motionLegKind(steps, i))).toEqual([
      "enter",
      "inside",
      "enter",
      "inside",
    ]);
  });

  it("starts a fresh block after an unflagged step splits two runs", () => {
    const steps = [flagged, plain, flagged, flagged];

    expect(steps.map((_, i) => motionLegKind(steps, i))).toEqual([
      "enter",
      "leave",
      "enter",
      "inside",
    ]);
  });
});

describe("surfaceMotionKeyframe", () => {
  const flagged = { mode: "surface" as const, motionSpeed: 1 };

  it("is the last keyframe when that is a flagged Surface one", () => {
    const last = { ...flagged, motionSpeed: 2 };
    expect(surfaceMotionKeyframe([flagged, last])).toBe(last);
  });

  it.each([
    ["the timeline is empty", []],
    ["the last keyframe is not flagged", [flagged, { mode: "surface" }]],
    ["it plays in Flame", [flagged, { mode: "flame", motionSpeed: 1 }]],
    ["it plays in Points", [flagged, {}]],
  ] as const)("is none when %s", (_when, steps) => {
    expect(surfaceMotionKeyframe(steps)).toBeNull();
  });
});

describe("inheritedMotionSpeed", () => {
  it("is the default when no earlier step is flagged", () => {
    expect(inheritedMotionSpeed([{}, {}], 1)).toBe(DEFAULT_MOTION_SPEED);
  });

  it("copies the nearest earlier flagged step's speed", () => {
    const steps = [{ motionSpeed: 0.5 }, { motionSpeed: 2 }, {}, {}];

    expect(inheritedMotionSpeed(steps, 3)).toBe(2);
  });

  it("ignores flagged steps after the index", () => {
    expect(inheritedMotionSpeed([{}, { motionSpeed: 2 }], 0)).toBe(
      DEFAULT_MOTION_SPEED,
    );
  });
});
