// @vitest-environment jsdom
import {
  acceptDroppedFiles,
  bindUndoKeys,
  cancelOnCanvasInput,
  flushOnPageHide,
  followAddressChanges,
  followReducedMotion,
  followWindowResize,
} from "./page-events";

/** Let the event loop turn, as a jsdom test file must. */
afterEach(() => new Promise((resolve) => setTimeout(resolve, 0)));

describe("undo keys", () => {
  function press(
    init: KeyboardEventInit,
    from: Element = document.body,
  ): { undo: number; redo: number; prevented: boolean } {
    const view = new EventTarget();
    const history = { undo: vi.fn(), redo: vi.fn() };
    bindUndoKeys(history, view);
    const event = new KeyboardEvent("keydown", { cancelable: true, ...init });
    Object.defineProperty(event, "target", { value: from });
    view.dispatchEvent(event);
    return {
      undo: history.undo.mock.calls.length,
      redo: history.redo.mock.calls.length,
      prevented: event.defaultPrevented,
    };
  }
  const input = (type: string) => {
    const element = document.createElement("input");
    element.type = type;
    return element;
  };

  it("undoes on Ctrl+Z and on Cmd+Z", () => {
    expect(press({ key: "z", ctrlKey: true }).undo).toBe(1);
    expect(press({ key: "z", metaKey: true }).undo).toBe(1);
  });

  it("redoes on Ctrl+Shift+Z and on Ctrl+Y", () => {
    expect(press({ key: "Z", ctrlKey: true, shiftKey: true }).redo).toBe(1);
    expect(press({ key: "y", ctrlKey: true }).redo).toBe(1);
  });

  it("leaves Cmd+Y to the browser", () => {
    expect(press({ key: "y", metaKey: true })).toEqual({
      undo: 0,
      redo: 0,
      prevented: false,
    });
  });

  it("leaves a text field its own undo", () => {
    for (const element of [
      input("text"),
      input("number"),
      document.createElement("textarea"),
    ]) {
      expect(press({ key: "z", ctrlKey: true }, element).undo).toBe(0);
    }
  });

  it("undoes from a focused slider or checkbox", () => {
    expect(press({ key: "z", ctrlKey: true }, input("range")).undo).toBe(1);
    expect(press({ key: "z", ctrlKey: true }, input("checkbox")).undo).toBe(1);
  });
});

describe("a dropped file", () => {
  function drag(type: "dragover" | "drop", types: string[], files: File[]) {
    const view = new EventTarget();
    const importFile = vi.fn(() => Promise.resolve());
    acceptDroppedFiles(importFile, view);
    const event = new Event(type, { cancelable: true });
    Object.defineProperty(event, "dataTransfer", {
      value: { types, files },
    });
    view.dispatchEvent(event);
    return { importFile, prevented: event.defaultPrevented };
  }
  const file = new File(["{}"], "scene.json");

  it("is imported instead of opened by the browser", () => {
    const { importFile, prevented } = drag("drop", ["Files"], [file]);
    expect(importFile).toHaveBeenCalledWith(file);
    expect(prevented).toBe(true);
  });

  it("may be dropped anywhere", () => {
    expect(drag("dragover", ["Files"], []).prevented).toBe(true);
  });

  it("is told apart from dragged text, which is left alone", () => {
    const { importFile, prevented } = drag("drop", ["text/plain"], []);
    expect(importFile).not.toHaveBeenCalled();
    expect(prevented).toBe(false);
  });
});

it("cancels a glide on each way of taking hold of the canvas", () => {
  const canvas = new EventTarget();
  const cancel = vi.fn();
  cancelOnCanvasInput(canvas, cancel);
  for (const type of ["pointerdown", "wheel", "touchstart"]) {
    canvas.dispatchEvent(new Event(type));
  }
  expect(cancel).toHaveBeenCalledTimes(3);
});

it("flushes when the page is left", () => {
  const view = new EventTarget();
  const flush = vi.fn();
  flushOnPageHide(flush, document, view);
  view.dispatchEvent(new Event("pagehide"));
  expect(flush).toHaveBeenCalledTimes(1);
});

it("flushes when the page is hidden, not when it is shown again", () => {
  const flush = vi.fn();
  const visibility = vi.spyOn(document, "visibilityState", "get");
  flushOnPageHide(flush, document, new EventTarget());
  visibility.mockReturnValue("visible");
  document.dispatchEvent(new Event("visibilitychange"));
  expect(flush).not.toHaveBeenCalled();
  visibility.mockReturnValue("hidden");
  document.dispatchEvent(new Event("visibilitychange"));
  expect(flush).toHaveBeenCalledTimes(1);
  visibility.mockRestore();
});

it("follows the address to its scene", () => {
  const follow = vi.fn();
  followAddressChanges(follow);
  window.location.hash = "#v1=abc";
  window.dispatchEvent(new PopStateEvent("popstate"));
  expect(follow).toHaveBeenCalledWith("#v1=abc");
});

it("passes the window's new size on", () => {
  const resize = vi.fn();
  followWindowResize(resize);
  window.dispatchEvent(new Event("resize"));
  expect(resize).toHaveBeenCalledWith(window.innerWidth, window.innerHeight);
});

describe("reduced motion", () => {
  function setup(reduced: boolean) {
    let now = reduced;
    let changed: (() => void) | undefined;
    const setAvailable = vi.fn();
    const stop = vi.fn();
    followReducedMotion({
      reduced: () => now,
      setAvailable,
      stop,
      query: {
        addEventListener: (_type: string, listener: unknown) => {
          changed = listener as () => void;
        },
      },
    });
    const flip = (to: boolean) => {
      now = to;
      changed!();
    };
    return { setAvailable, stop, flip };
  }

  it("offers the shows when motion is allowed", () => {
    const { setAvailable, stop } = setup(false);
    expect(setAvailable).toHaveBeenCalledWith(true);
    expect(stop).not.toHaveBeenCalled();
  });

  it("ends a running show when the preference turns on mid-session", () => {
    const { setAvailable, stop, flip } = setup(false);
    flip(true);
    expect(setAvailable).toHaveBeenLastCalledWith(false);
    expect(stop).toHaveBeenCalledTimes(1);
  });
});
