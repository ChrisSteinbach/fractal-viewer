// @vitest-environment jsdom
import { waitForPick } from "./canvas-pick";

/** A picture 200 by 100 pixels, 10 from the left and 20 from the top. */
function picture(): HTMLElement {
  const canvas = document.createElement("canvas");
  canvas.getBoundingClientRect = () => new DOMRect(10, 20, 200, 100);
  document.body.replaceChildren(canvas);
  return canvas;
}

function pointer(
  target: EventTarget,
  type: string,
  init: PointerEventInit & { pointerType?: string },
): void {
  const event = new MouseEvent(type, { bubbles: true, ...init });
  Object.assign(event, {
    pointerId: init.pointerId ?? 1,
    pointerType: init.pointerType ?? "mouse",
  });
  target.dispatchEvent(event);
}

describe("waitForPick", () => {
  it("tells where the picture was clicked, across and up", () => {
    const canvas = picture();
    const onPick = vi.fn();
    const stop = waitForPick(canvas, { onPick, onCancel: vi.fn() });

    pointer(canvas, "pointerdown", { clientX: 60, clientY: 45 });
    pointer(canvas, "pointerup", { clientX: 60, clientY: 45 });
    stop();

    expect(onPick).toHaveBeenCalledExactlyOnceWith(0.25, 0.75);
  });

  it("leaves a drag to the camera, wherever it ends", () => {
    const canvas = picture();
    const onPick = vi.fn();
    const stop = waitForPick(canvas, { onPick, onCancel: vi.fn() });

    pointer(canvas, "pointerdown", { clientX: 60, clientY: 45 });
    pointer(document, "pointerup", { clientX: 90, clientY: 45 });
    stop();

    expect(onPick).not.toHaveBeenCalled();
  });

  it("takes a tap of a finger that slips a little", () => {
    const canvas = picture();
    const onPick = vi.fn();
    const stop = waitForPick(canvas, { onPick, onCancel: vi.fn() });
    const pointerType = "touch";

    pointer(canvas, "pointerdown", { clientX: 60, clientY: 45, pointerType });
    pointer(canvas, "pointerup", { clientX: 68, clientY: 50, pointerType });
    stop();

    expect(onPick).toHaveBeenCalledOnce();
  });

  it("does not take a pinch for a tap", () => {
    const canvas = picture();
    const onPick = vi.fn();
    const stop = waitForPick(canvas, { onPick, onCancel: vi.fn() });
    const at = { clientX: 60, clientY: 45, pointerType: "touch" };

    pointer(canvas, "pointerdown", { ...at, pointerId: 1 });
    pointer(canvas, "pointerdown", { ...at, pointerId: 2 });
    pointer(canvas, "pointerup", { ...at, pointerId: 2 });
    pointer(canvas, "pointerup", { ...at, pointerId: 1 });
    stop();

    expect(onPick).not.toHaveBeenCalled();
  });

  it("leaves the right button to the camera", () => {
    const canvas = picture();
    const onPick = vi.fn();
    const stop = waitForPick(canvas, { onPick, onCancel: vi.fn() });

    pointer(canvas, "pointerdown", { clientX: 60, clientY: 45, button: 2 });
    pointer(canvas, "pointerup", { clientX: 60, clientY: 45, button: 2 });
    stop();

    expect(onPick).not.toHaveBeenCalled();
  });

  it("is given up with Esc", () => {
    const onCancel = vi.fn();
    const stop = waitForPick(picture(), { onPick: vi.fn(), onCancel });

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    stop();

    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("shows a crosshair only while it waits, and hears nothing afterwards", () => {
    const canvas = picture();
    const onPick = vi.fn();
    const stop = waitForPick(canvas, { onPick, onCancel: vi.fn() });
    expect(canvas.classList.contains("picking")).toBe(true);

    stop();
    pointer(canvas, "pointerdown", { clientX: 60, clientY: 45 });
    pointer(canvas, "pointerup", { clientX: 60, clientY: 45 });

    expect(canvas.classList.contains("picking")).toBe(false);
    expect(onPick).not.toHaveBeenCalled();
  });
});
