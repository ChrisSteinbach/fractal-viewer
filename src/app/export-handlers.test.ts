import { createExportHandlers } from "./export-handlers";
import type { SceneSnapshot } from "./scene-snapshot";
import { toSnapshot } from "./scene-snapshot";
import { initialState } from "./state-initial";

function harness(document: SceneSnapshot = toSnapshot(initialState(true))) {
  const calls: string[] = [];
  const files: string[] = [];
  let release: () => void = () => {};
  const motionClip = {
    seconds: 4,
    rate: 30,
    giveWay: () =>
      new Promise<void>((resolve) => {
        release = resolve;
      }),
    toggle: async () => {},
  };
  const handlers = createExportHandlers({
    document: () => document,
    aspect: () => 1.5,
    ui: {
      flashToast: (message) => calls.push(message),
      setMotionClipDuration: () => {},
      setMotionClipFps: () => {},
    },
    download: (_blob, name) => files.push(name),
    now: () => 42,
    still: { save: async () => {} },
    recorder: { toggle: () => calls.push("record") },
    motionClip,
    clipNotes: { refresh: () => calls.push("notes") },
    clips: { stop: () => {} },
    exportProgress: {
      requestCancel: () => {},
      requestDeliverEarly: () => {},
    },
  });
  return { handlers, calls, files, motionClip, release: () => release() };
}

describe("createExportHandlers", () => {
  it("saves the flame file under the time it was saved", () => {
    const { handlers, files, calls } = harness();
    handlers.onSaveFlameFile();
    expect(files).toEqual(["fractal-42.flame"]);
    expect(calls[0]).toContain("Flame file saved");
  });

  it("records only after a running motion clip has given way", async () => {
    const { handlers, calls, release } = harness();
    handlers.onRecordVideoToggle();
    expect(calls).toEqual([]);
    release();
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toEqual(["record"]);
  });

  it("keeps the clip settings it is given and says what they make", () => {
    const { handlers, motionClip, calls } = harness();
    handlers.onMotionClipDurationInput(8);
    handlers.onMotionClipFpsInput(60);
    expect([motionClip.seconds, motionClip.rate]).toEqual([8, 60]);
    expect(calls).toEqual(["notes", "notes"]);
  });
});
