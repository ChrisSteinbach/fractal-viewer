// @vitest-environment jsdom
import { installColorPicker } from "./color-picker";

// One panel for the file: the picker installs one listener on the document.
const panel = document.createElement("div");
panel.id = "panel";
panel.className = "open";
document.body.appendChild(panel);
installColorPicker(document);

interface Fired {
  type: string;
  value: string;
}

/** A swatch in a row of the panel, and what it has fired. */
function swatch(value = "#ff0000", name = "Fog tint color") {
  const row = document.createElement("div");
  const input = document.createElement("input");
  input.type = "color";
  input.value = value;
  input.setAttribute("aria-label", name);
  row.appendChild(input);
  panel.appendChild(row);
  const fired: Fired[] = [];
  for (const type of ["input", "change"]) {
    row.addEventListener(type, () => fired.push({ type, value: input.value }));
  }
  return { row, input, fired };
}

/** False when the native chooser was suppressed. */
function tap(target: HTMLElement, pointerType = "touch"): boolean {
  return target.dispatchEvent(
    new PointerEvent("click", {
      bubbles: true,
      cancelable: true,
      pointerType,
    }),
  );
}

const sheet = (): HTMLElement | null => panel.querySelector(".color-picker");

function part(selector: string): HTMLElement {
  const el = panel.querySelector<HTMLElement>(`.color-picker ${selector}`);
  if (!el) throw new Error(`no ${selector} in an open picker`);
  return el;
}

const field = () => part(".color-picker-field");
const hue = () => part(".color-picker-hue");
const hexBox = () => part("input.color-picker-hex") as HTMLInputElement;

function button(label: string): HTMLButtonElement {
  const found = [...panel.querySelectorAll("button")].find(
    (b) => b.textContent === label,
  );
  if (!found) throw new Error(`no ${label} button`);
  return found;
}

/** Press at fractions of the surface's box (jsdom has no layout). */
function press(el: HTMLElement, x: number, y = 0.5): void {
  el.getBoundingClientRect = () => new DOMRect(0, 0, 200, 100);
  const at = {
    bubbles: true,
    pointerId: 1,
    clientX: x * 200,
    clientY: y * 100,
  };
  el.dispatchEvent(new PointerEvent("pointerdown", at));
}

function drag(el: HTMLElement, x: number, y = 0.5): void {
  el.dispatchEvent(
    new PointerEvent("pointermove", {
      bubbles: true,
      pointerId: 1,
      clientX: x * 200,
      clientY: y * 100,
    }),
  );
}

function lift(el: HTMLElement): void {
  el.dispatchEvent(
    new PointerEvent("pointerup", { bubbles: true, pointerId: 1 }),
  );
}

function type(text: string): void {
  hexBox().value = text;
  hexBox().dispatchEvent(new Event("input", { bubbles: true }));
}

function key(el: HTMLElement, name: string, shiftKey = false): void {
  el.dispatchEvent(
    new KeyboardEvent("keydown", { key: name, shiftKey, bubbles: true }),
  );
}

/** MutationObserver callbacks run as microtasks. */
const observed = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(async () => {
  if (sheet()) button("Done").click();
  panel.className = "open";
  panel.replaceChildren();
  await observed();
});

describe("color picker", () => {
  describe("opening", () => {
    it.each(["touch", "pen"])(
      "stands in for the native chooser on a %s tap",
      (pointerType) => {
        const { input } = swatch();
        expect(tap(input, pointerType)).toBe(false);
        expect(sheet()).not.toBeNull();
      },
    );

    it("leaves a mouse click to the native popup", () => {
      const { input } = swatch();
      expect(tap(input, "mouse")).toBe(true);
      expect(sheet()).toBeNull();
    });

    it("stands in on Android whatever the pointer", () => {
      const userAgent = vi
        .spyOn(navigator, "userAgent", "get")
        .mockReturnValue("Mozilla/5.0 (Linux; Android 13) Chrome/158.0.0.0");
      try {
        expect(tap(swatch().input, "mouse")).toBe(false);
      } finally {
        userAgent.mockRestore();
      }
    });

    it("is named for the swatch it edits", () => {
      tap(swatch("#ff0000", "Balloon echo tint color").input);
      expect(sheet()?.getAttribute("aria-label")).toBe(
        "Balloon echo tint color",
      );
    });

    it("names a row swatch by its row title and its own label", () => {
      const { row, input } = swatch();
      input.removeAttribute("aria-label");
      row.className = "position-axis-row";
      const title = document.createElement("span");
      title.className = "position-axis-title";
      title.textContent = "Axis Colors";
      const label = document.createElement("label");
      label.append("X ", input);
      row.append(title, label);
      tap(input);
      expect(part(".color-picker-title").textContent).toBe("Axis Colors X");
    });

    it("shows the swatch's colour in the hex box", () => {
      tap(swatch("#336699").input);
      expect(hexBox().value).toBe("#336699");
    });
  });

  describe("picking", () => {
    it("writes the field's saturation and brightness as input", () => {
      const { input, fired } = swatch("#ff0000");
      tap(input);
      press(field(), 0.5, 0);
      expect(fired).toEqual([{ type: "input", value: "#ff8080" }]);
    });

    it("follows a drag", () => {
      const { input, fired } = swatch("#ff0000");
      tap(input);
      press(field(), 1, 0);
      drag(field(), 1, 0.5);
      drag(field(), 1, 1);
      expect(fired.map((e) => e.value)).toEqual(["#800000", "#000000"]);
    });

    it("stops following once the finger lifts", () => {
      const { input } = swatch("#ff0000");
      tap(input);
      press(field(), 1, 0);
      lift(field());
      drag(field(), 0, 0);
      expect(input.value).toBe("#ff0000");
    });

    it("turns the hue from the strip", () => {
      const { input } = swatch("#ff0000");
      tap(input);
      press(hue(), 1 / 3);
      expect(input.value).toBe("#00ff00");
    });

    it("keeps the chosen hue through black", () => {
      const { input } = swatch("#00ff00");
      tap(input);
      press(field(), 1, 1);
      lift(field());
      press(field(), 1, 0);
      expect(input.value).toBe("#00ff00");
    });

    it("keeps a hue chosen while the colour is grey", () => {
      const { input } = swatch("#ffffff");
      tap(input);
      press(hue(), 2 / 3);
      lift(hue());
      press(field(), 1, 0);
      expect(input.value).toBe("#0000ff");
    });

    it("moves the field by arrow keys", () => {
      const { input } = swatch("#ff0000");
      tap(input);
      key(field(), "ArrowDown", true);
      expect(input.value).toBe("#e60000");
    });

    it("moves the hue by arrow keys", () => {
      const { input } = swatch("#ff0000");
      tap(input);
      key(hue(), "ArrowRight", true);
      expect(input.value).toBe("#ff2a00");
    });

    it("applies a typed colour", () => {
      const { input, fired } = swatch();
      tap(input);
      type("1A2B3C");
      expect(fired).toEqual([{ type: "input", value: "#1a2b3c" }]);
    });

    it("waits for all six digits before applying", () => {
      const { input, fired } = swatch();
      tap(input);
      type("#1a2");
      expect(fired).toEqual([]);
    });

    it("expands the short form on commit", () => {
      const { input } = swatch();
      tap(input);
      type("#abc");
      hexBox().dispatchEvent(new Event("change", { bubbles: true }));
      expect(input.value).toBe("#aabbcc");
    });

    it("puts the colour in force back over text that is not one", () => {
      tap(swatch("#336699").input);
      hexBox().focus();
      type("blue");
      hexBox().dispatchEvent(new Event("change", { bubbles: true }));
      expect(hexBox().value).toBe("#336699");
    });

    it("keeps the hex box's own events off the panel", () => {
      tap(swatch().input);
      const heard = vi.fn();
      panel.addEventListener("input", heard);
      try {
        type("#1a2");
        expect(heard).not.toHaveBeenCalled();
      } finally {
        panel.removeEventListener("input", heard);
      }
    });
  });

  describe("closing", () => {
    it("commits once on Done, however much was picked", () => {
      const { input, fired } = swatch();
      tap(input);
      press(field(), 0.2, 0.2);
      drag(field(), 0.8, 0.6);
      lift(field());
      button("Done").click();
      expect(fired.filter((e) => e.type === "change")).toHaveLength(1);
      expect(sheet()).toBeNull();
    });

    it("fires nothing when nothing was picked", () => {
      const { input, fired } = swatch();
      tap(input);
      button("Done").click();
      expect(fired).toEqual([]);
    });

    it("restores the opening colour on Cancel, then commits it", () => {
      const { input, fired } = swatch("#336699");
      tap(input);
      press(hue(), 0);
      button("Cancel").click();
      expect(fired.slice(1)).toEqual([
        { type: "input", value: "#336699" },
        { type: "change", value: "#336699" },
      ]);
    });

    it("cancels on Escape", () => {
      const { input } = swatch("#336699");
      tap(input);
      press(hue(), 0);
      key(field(), "Escape");
      expect(input.value).toBe("#336699");
      expect(sheet()).toBeNull();
    });

    it("cancels on the back gesture where the browser reports one", () => {
      let watcher: { onclose: (() => void) | null } | undefined;
      class Watcher {
        onclose: (() => void) | null = null;
        destroy = vi.fn();
        constructor() {
          // eslint-disable-next-line @typescript-eslint/no-this-alias
          watcher = this;
        }
      }
      vi.stubGlobal("CloseWatcher", Watcher);
      try {
        const { input } = swatch("#336699");
        tap(input);
        press(hue(), 0);
        watcher?.onclose?.();
        expect(input.value).toBe("#336699");
        expect(sheet()).toBeNull();
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it("commits the first swatch when another is tapped", () => {
      const first = swatch("#ff0000");
      const second = swatch("#0000ff");
      tap(first.input);
      press(hue(), 1 / 3);
      tap(second.input);
      expect(first.fired.at(-1)).toEqual({
        type: "change",
        value: "#00ff00",
      });
      expect(hexBox().value).toBe("#0000ff");
      expect(panel.querySelectorAll(".color-picker")).toHaveLength(1);
    });

    it.each([
      ["its row is hidden", (row: HTMLElement) => row.classList.add("hidden")],
      ["the panel closes", () => panel.classList.remove("open")],
      ["the swatch leaves the panel", (row: HTMLElement) => row.remove()],
      [
        "the swatch is disabled",
        (row: HTMLElement) => (row.querySelector("input")!.disabled = true),
      ],
    ])("closes when %s", async (_case, change) => {
      const { row, input, fired } = swatch();
      tap(input);
      press(hue(), 0.5);
      change(row);
      await observed();
      expect(sheet()).toBeNull();
      expect(fired.map((e) => e.type)).toEqual(["input", "change"]);
    });

    it("closes when its section is folded", async () => {
      const section = document.createElement("details");
      section.open = true;
      panel.appendChild(section);
      const { row, input } = swatch();
      section.appendChild(row);
      tap(input);
      section.open = false;
      await observed();
      expect(sheet()).toBeNull();
    });
  });

  describe("a value written from outside", () => {
    it("is shown in the open picker", async () => {
      const { input } = swatch("#ff0000");
      tap(input);
      input.value = "#336699";
      panel.appendChild(document.createTextNode("synced"));
      await observed();
      expect(hexBox().value).toBe("#336699");
    });

    it("is not reverted by Cancel", () => {
      const { input, fired } = swatch("#ff0000");
      tap(input);
      press(hue(), 1 / 3);
      input.value = "#336699";
      button("Cancel").click();
      expect(input.value).toBe("#336699");
      expect(fired).toHaveLength(1);
    });

    it("becomes what Cancel goes back to after a further pick", () => {
      const { input } = swatch("#ff0000");
      tap(input);
      input.value = "#336699";
      press(hue(), 0);
      button("Cancel").click();
      expect(input.value).toBe("#336699");
    });
  });
});
