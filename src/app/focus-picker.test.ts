// @vitest-environment jsdom
import type { Vec3 } from "../fractal/types";
import { FocusPicker, type FocusView } from "./focus-picker";
import type { FocusPicking } from "./surface-focus-controls";

/** A picture 100 by 100 pixels, and what the picker makes of clicks on it. */
function picker(placeAt: FocusView["placeAt"]) {
  const canvas = document.createElement("canvas");
  canvas.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100);
  document.body.replaceChildren(canvas);
  const told: FocusPicking[] = [];
  const onPicked = vi.fn<(place: Vec3) => void>();
  const view: FocusView = {
    seen: null,
    movedTo: () => [0, 0, 0],
    placeAt,
  };
  const shown: { view: FocusView | null } = { view };
  const focus = new FocusPicker({
    canvas,
    view: () => shown.view,
    tell: (picking) => told.push(picking),
    onPicked,
  });
  const click = async (x: number, y: number) => {
    for (const type of ["pointerdown", "pointerup"])
      canvas.dispatchEvent(
        Object.assign(
          new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }),
          { pointerId: 1, pointerType: "mouse" },
        ),
      );
    await Promise.resolve();
    await Promise.resolve();
  };
  return { focus, click, told, onPicked, shown };
}

const escape = () =>
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));

describe("picking what is sharp", () => {
  it("asks the picture on screen for the clicked place, and ends the wait", async () => {
    const placeAt = vi.fn(() => Promise.resolve<Vec3>([1, 2, 3]));
    const { focus, click, told, onPicked } = picker(placeAt);
    focus.start();
    expect(focus.waiting).toBe(true);

    await click(20, 10);

    expect(placeAt).toHaveBeenCalledExactlyOnceWith(0.2, 0.9);
    expect(onPicked).toHaveBeenCalledExactlyOnceWith([1, 2, 3]);
    expect(focus.waiting).toBe(false);
    expect(told.at(-1)).toBe("off");
  });

  it("goes on waiting after a click on the backdrop", async () => {
    const { focus, click, told, onPicked } = picker(() =>
      Promise.resolve(null),
    );
    focus.start();
    await click(20, 10);
    expect(told.at(-1)).toBe("missed");
    expect(focus.waiting).toBe(true);
    expect(onPicked).not.toHaveBeenCalled();
    focus.stop();
  });

  it("drops the answer of a picture that went away", async () => {
    const { focus, click, told, onPicked } = picker(() =>
      Promise.resolve(undefined),
    );
    focus.start();
    await click(20, 10);
    expect(told.at(-1)).toBe("waiting");
    expect(onPicked).not.toHaveBeenCalled();
    focus.stop();
  });

  it("drops an answer that comes after Esc", async () => {
    let answer: (place: Vec3) => void = () => undefined;
    const { focus, click, told, onPicked } = picker(
      () => new Promise((resolve) => (answer = resolve)),
    );
    focus.start();
    await click(20, 10);
    escape();
    answer([1, 2, 3]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onPicked).not.toHaveBeenCalled();
    expect(told.at(-1)).toBe("off");
  });

  it("looks once at a time, and not without Depth of Field", async () => {
    const placeAt = vi.fn(() => new Promise<Vec3>(() => undefined));
    const { focus, click, shown } = picker(placeAt);
    const { view } = shown;
    focus.start();
    shown.view = null;
    await click(20, 10);
    expect(placeAt).not.toHaveBeenCalled();
    shown.view = view;
    await click(20, 10);
    await click(60, 60);
    expect(placeAt).toHaveBeenCalledOnce();
    focus.stop();
  });
});
