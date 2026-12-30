import { createTimelineEditor } from "./timeline-editor";
import { TimelineStore } from "./timeline";
import { createThumbnails } from "./thumbnail-patch";
import { beginSampledSolidStatus } from "./solid-render-status";
import type { RenderMode } from "./state-model";

function setup() {
  const timeline = new TimelineStore({
    storage: { getItem: () => null, setItem: vi.fn() },
  });
  const state = {
    mode: "surface" as RenderMode,
    encoded: "v1=a",
    ready: false,
  };
  const capture = vi.fn((mode: RenderMode) => mode);
  const collection = { setThumbnail: vi.fn(() => true) };
  const refreshGallery = vi.fn();
  const ui = {
    flashToast: vi.fn(),
    renderTimeline: vi.fn(),
    setTimelineLoaded: vi.fn(),
    setTimelineExportFps: vi.fn(),
  };
  const mode = () => state.mode;
  const encoded = () => state.encoded;
  const thumbnails = createThumbnails({
    mode,
    encoded,
    hasFirstFrame: () => state.ready,
    surfaceActive: () => true,
    capture,
    collection,
    timeline,
    refreshGallery,
    refreshTimeline: () => editor.refresh(),
  });
  const legForecasts = { timelineChanged: vi.fn() };
  const clipNotes = { timelineChanged: vi.fn(), refresh: vi.fn() };
  const timelinePlayback = { stop: vi.fn(), toggle: vi.fn() };
  const loadEncodedScene = vi.fn(async () => true);
  const armMode = vi.fn();
  const stopShows = vi.fn();
  const editor = createTimelineEditor({
    timeline,
    timelinePlayback,
    timelineClip: { rate: 30, toggle: vi.fn() },
    motionClip: { stop: vi.fn() },
    ui,
    clipNotes,
    legForecasts,
    thumbnails,
    encoded,
    mode,
    solidStatus: () => beginSampledSolidStatus(64, 1000),
    stopShows,
    loadEncodedScene,
    armMode,
  });
  return {
    state,
    handlers: editor.handlers,
    timeline,
    ui,
    thumbnails,
    capture,
    collection,
    refreshGallery,
    legForecasts,
    clipNotes,
    timelinePlayback,
    loadEncodedScene,
    armMode,
    stopShows,
  };
}
it("tags a waiting render immediately and corrects every matching entry with one photograph", () => {
  const {
    state,
    handlers,
    timeline,
    thumbnails,
    capture,
    collection,
    refreshGallery,
  } = setup();
  state.mode = "glass";
  handlers.onTimelineAddKeyframe();
  handlers.onTimelineAddKeyframe();
  expect(timeline.all()[0]).toMatchObject({
    mode: "glass",
    thumbnail: "points",
  });
  thumbnails.note("collection", "one", "glass", state.encoded);
  state.ready = true;
  capture.mockClear();
  thumbnails.firstFrame("glass");
  expect(capture).toHaveBeenCalledOnce();
  expect(timeline.all().map((s) => s.thumbnail)).toEqual([
    "surface",
    "surface",
  ]);
  expect(collection.setThumbnail).toHaveBeenCalledWith("one", "surface");
  expect(refreshGallery).toHaveBeenCalledOnce();
});
it("a late picture cannot overwrite a replacement or be applied to its Undo", () => {
  const { state, handlers, timeline, thumbnails, ui } = setup();
  handlers.onTimelineAddKeyframe();
  const [first] = timeline.all();
  state.encoded = "v1=b";
  handlers.onTimelineReplaceStep(first.id);
  const action = ui.flashToast.mock.calls.at(-1)?.[1] as {
    onAction: () => void;
  };
  action.onAction();
  thumbnails.firstFrame("surface");
  expect(timeline.all()[0]).toMatchObject({
    encoded: "v1=a",
    thumbnail: "points",
  });
});
it("stops playback before taking a keyframe and refreshes both estimates", () => {
  const { handlers, timelinePlayback, capture, legForecasts, clipNotes, ui } =
    setup();
  handlers.onTimelineAddKeyframe();
  expect(timelinePlayback.stop).toHaveBeenCalledBefore(capture);
  expect(legForecasts.timelineChanged).toHaveBeenCalledOnce();
  expect(clipNotes.timelineChanged).toHaveBeenCalledOnce();
  expect(ui.renderTimeline).toHaveBeenCalledWith(
    expect.anything(),
    expect.stringMatching(/\+$/),
  );
});
it.each([true, false])(
  "marks only a row whose scene loaded (loaded %s)",
  async (loaded) => {
    const { handlers, loadEncodedScene, armMode, ui, timeline, stopShows } =
      setup();
    handlers.onTimelineAddKeyframe();
    loadEncodedScene.mockResolvedValue(loaded);
    const id = timeline.all()[0].id;
    handlers.onTimelineLoadStep(id);
    await Promise.resolve();
    expect(stopShows).toHaveBeenCalledBefore(loadEncodedScene);
    if (loaded) {
      expect(armMode).toHaveBeenCalledWith("surface");
      expect(ui.setTimelineLoaded).toHaveBeenCalledWith(id);
    } else {
      expect(armMode).not.toHaveBeenCalled();
      expect(ui.setTimelineLoaded).not.toHaveBeenCalled();
    }
  },
);
it("removing then undoing keeps the step in place and preserves its timing", () => {
  const { handlers, timeline, ui } = setup();
  handlers.onTimelineAddKeyframe();
  handlers.onTimelineAddKeyframe();
  const id = timeline.all()[0].id;
  handlers.onTimelineStepTiming(id, { holdMs: 1600 });
  handlers.onTimelineRemoveStep(id);
  const action = ui.flashToast.mock.calls.at(-1)?.[1] as {
    onAction: () => void;
  };
  action.onAction();
  expect(timeline.all()[0]).toMatchObject({ id, holdMs: 1600 });
});
