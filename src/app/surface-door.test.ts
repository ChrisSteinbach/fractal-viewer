import type { RenderMode } from "./state-model";
import { SurfaceDoor, type SurfaceEntry } from "./surface-door";

const PRESSED: SurfaceEntry = {
  mode: "surface",
  opener: null,
  keepCamera: false,
};

function setUp(worthAsking: boolean) {
  const did: string[] = [];
  const asked: ((answers: boolean) => void)[] = [];
  let mode: RenderMode = "points";
  const door = new SurfaceDoor({
    webgpu: {
      worthAsking,
      askOnce: () => new Promise((resolve) => void asked.push(resolve)),
      heard: (answers) => did.push(`heard ${String(answers)}`),
    },
    renderMode: () => mode,
    start: ({ opener }) => did.push(`start ${opener?.by ?? "pressed"}`),
    onWaitOver: () => did.push("over"),
  });
  return {
    did,
    door,
    choose: (next: RenderMode) => {
      mode = next;
    },
    /** To every question so far. */
    answer: async (answers: boolean) => {
      for (const hear of asked.splice(0)) hear(answers);
      await new Promise((resolve) => setTimeout(resolve));
    },
  };
}

describe("the door of a Surface session", () => {
  it("is open where nothing has to be asked", () => {
    const { door, did } = setUp(false);
    door.enter(PRESSED);
    expect(did).toEqual(["start pressed"]);
    expect(door.waiting).toBe(false);
  });

  it("asks the graphics card first and enters whatever it says", async () => {
    const { door, did, answer } = setUp(true);
    door.enter({ ...PRESSED, opener: { by: "link", tip: null } });
    expect(door.waiting).toBe(true);
    expect(did).toEqual([]);
    await answer(false);
    expect(did).toEqual(["heard false", "start link", "over"]);
    expect(door.waiting).toBe(false);
  });

  it("lets the last of two entries in", async () => {
    const { door, did, answer } = setUp(true);
    door.enter(PRESSED);
    door.enter({ ...PRESSED, opener: { by: "readyMade", tip: null } });
    await answer(true);
    expect(did.filter((what) => what !== "over")).toEqual([
      "heard true",
      "start readyMade",
    ]);
  });

  it("stays shut when another renderer was chosen meanwhile", async () => {
    const { door, did, answer } = setUp(true);
    door.enter(PRESSED);
    door.supersede();
    expect(door.waiting).toBe(false);
    await answer(true);
    expect(did).toEqual(["over"]);
  });

  it("stays shut when the renderer that it was pressed in is gone", async () => {
    const { door, did, answer, choose } = setUp(true);
    choose("surface");
    door.enter(PRESSED);
    choose("points");
    await answer(true);
    expect(did).toEqual(["over"]);
  });
});

it("keeps the requested button during reprobe and clears it on cancellation or completion", async () => {
  const { door, answer } = setUp(true);
  door.enter({ ...PRESSED, mode: "glass" });
  expect(door.pendingMode).toBe("glass");
  door.supersede();
  expect(door.pendingMode).toBeNull();
  door.enter(PRESSED);
  expect(door.pendingMode).toBe("surface");
  await answer(true);
  expect(door.pendingMode).toBeNull();
});
