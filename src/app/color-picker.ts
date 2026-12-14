/**
 * The in-app colour picker: a saturation/brightness field, a hue strip and a
 * hex box, standing in for the platform chooser where that one is a dialog.
 * Android Chrome's offers about seven presets and no shade control (reported on
 * Chrome 158, Android 13), and nothing a page can set widens it. A mouse click
 * on a desktop browser keeps the native popup (color-picker-anchor.ts).
 *
 * It edits the `<input type="color">` that was tapped and speaks that input's
 * own language — `value`, then `input` while picking and one `change` when it
 * closes — so every listener already bound to a swatch works unchanged. One
 * delegated listener covers swatches built at runtime. The sheet is the last
 * child of the panel, stuck to its bottom edge, so it needs no place in any
 * row's markup and leaves the swatch above it in view.
 *
 * Panel IA (docs/panel-ia.md): it is an input method for controls that already
 * exist, not a control. Conceptual home, consumers, lifetime and edit timing
 * are the tapped swatch's own.
 */

import { hsvToRgb, rgbToHsv } from "../fractal/palette-ramp";
import { hexToRgb, rgbToHex } from "../fractal/palette";

/** Arrow-key increments, as fractions: fine, and coarse with Shift. */
const KEY_STEP = 0.01;
const KEY_STEP_COARSE = 0.1;
const HUE_KEY_STEP = 1 / 360;
const HUE_KEY_STEP_COARSE = 10 / 360;

/** Gap kept between the swatch and the sheet that slid up under it. */
const SWATCH_CLEARANCE = 8;

/**
 * True when `click` should open the in-app picker: a touch or pen tap, or any
 * click on Android. The anchor stands down on exactly these.
 */
export function tapGetsInAppPicker(
  click: Event,
  view: Window & typeof globalThis,
): boolean {
  const pointerType = (click as Partial<PointerEvent>).pointerType;
  if (pointerType === "touch" || pointerType === "pen") return true;
  const nav = view.navigator as Navigator & {
    userAgentData?: { mobile?: boolean; platform?: string };
  };
  if (nav.userAgentData?.mobile) return true;
  if (nav.userAgentData?.platform === "Android") return true;
  return /Android/i.test(nav.userAgent);
}

/** Android's back gesture and Escape, where the browser has `CloseWatcher`. */
interface CloseWatcherLike {
  onclose: (() => void) | null;
  destroy(): void;
}

interface Session {
  swatch: HTMLInputElement;
  /** What Cancel goes back to. */
  opened: string;
  /** What the swatch held after our own last read or write. */
  written: string;
  /** An `input` has gone out, so a `change` is owed. */
  edited: boolean;
  /** Hue (a fraction of a turn), saturation and value. Kept rather than
   * re-read from the hex, which forgets the hue of a grey and of black. */
  h: number;
  s: number;
  v: number;
  watcher: CloseWatcherLike | null;
  observer: MutationObserver;
}

const clamp01 = (v: number): number => Math.min(Math.max(v, 0), 1);

/** `#rrggbb` from what was typed; `#` optional, `#rgb` only when `short`. */
function parseHex(text: string, short: boolean): string | null {
  let digits = text.trim().replace(/^#/, "");
  if (short && digits.length === 3) digits = digits.replace(/./g, "$&$&");
  const hex = `#${digits.toLowerCase()}`;
  return hexToRgb(hex) ? hex : null;
}

/** What the swatch is called on screen or to a screen reader. */
function swatchName(swatch: HTMLInputElement): string {
  const own = swatch.getAttribute("aria-label");
  if (own) return own;
  const row = swatch
    .closest(".position-axis-row")
    ?.querySelector(".position-axis-title")
    ?.textContent.trim();
  const label = swatch.closest("label")?.textContent.trim();
  return [row, label].filter(Boolean).join(" ") || "Color";
}

/** Whether `swatch` is still on screen as far as the DOM says. */
function isShown(swatch: HTMLElement, panel: HTMLElement): boolean {
  if (!panel.contains(swatch) || !panel.classList.contains("open"))
    return false;
  for (
    let el: HTMLElement | null = swatch;
    el && el !== panel;
    el = el.parentElement
  ) {
    if (el.hidden || el.classList.contains("hidden")) return false;
    const parent = el.parentElement;
    if (
      parent instanceof swatch.ownerDocument.defaultView!.HTMLDetailsElement &&
      !parent.open &&
      el.tagName !== "SUMMARY"
    )
      return false;
  }
  return true;
}

/** Report the pointer's place on `el`, as fractions of its box, from the press
 * to the lift. `touch-action: none` (style.css) keeps the panel from scrolling
 * under the drag, so the press itself can pick. Returns a release for a sheet
 * closed mid-drag: an element leaving the document hears no lift. */
function trackPointer(
  el: HTMLElement,
  at: (x: number, y: number) => void,
): () => void {
  let pointer: number | null = null;
  const report = (e: PointerEvent): void => {
    const rect = el.getBoundingClientRect();
    if (!(rect.width > 0) || !(rect.height > 0)) return;
    at(
      clamp01((e.clientX - rect.left) / rect.width),
      clamp01((e.clientY - rect.top) / rect.height),
    );
  };
  const end = (e: PointerEvent): void => {
    if (e.pointerId === pointer) pointer = null;
  };
  el.addEventListener("pointerdown", (e) => {
    if (pointer !== null || e.button !== 0) return;
    pointer = e.pointerId;
    el.setPointerCapture?.(e.pointerId);
    // No text selection; the focus it also cancels is restated, so a hex box
    // left focused gives up its on-screen keyboard.
    e.preventDefault();
    el.focus({ preventScroll: true });
    report(e);
  });
  el.addEventListener("pointermove", (e) => {
    if (e.pointerId === pointer) report(e);
  });
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);
  el.addEventListener("lostpointercapture", end);
  return () => {
    pointer = null;
  };
}

export function installColorPicker(doc: Document): void {
  const view = doc.defaultView;
  const panel = doc.getElementById("panel");
  if (!view || !panel) return;

  const make = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className: string,
    parent: HTMLElement,
  ): HTMLElementTagNameMap[K] => {
    const el = doc.createElement(tag);
    el.className = className;
    parent.appendChild(el);
    return el;
  };

  const sheet = doc.createElement("div");
  sheet.className = "color-picker";
  sheet.setAttribute("role", "dialog");
  sheet.tabIndex = -1;

  const head = make("div", "color-picker-head", sheet);
  const title = make("span", "color-picker-title", head);
  const chips = make("span", "color-picker-chips", head);
  chips.setAttribute("aria-hidden", "true");
  const before = make("span", "color-picker-chip", chips);
  const after = make("span", "color-picker-chip", chips);

  const surface = (className: string, name: string, max: number) => {
    const el = make("div", className, sheet);
    el.setAttribute("role", "slider");
    el.tabIndex = 0;
    el.setAttribute("aria-label", name);
    el.setAttribute("aria-valuemin", "0");
    el.setAttribute("aria-valuemax", String(max));
    return { el, thumb: make("span", "color-picker-thumb", el) };
  };
  const field = surface("color-picker-field", "Saturation and brightness", 100);
  const hue = surface("color-picker-hue", "Hue", 360);

  const foot = make("div", "color-picker-foot", sheet);
  // No visible caption: it would clip the value on a 320px phone, and the
  // leading # says what the box holds.
  const hex = make("input", "color-picker-hex", foot);
  hex.setAttribute("aria-label", "Hex color");
  hex.type = "text";
  hex.maxLength = 7;
  hex.spellcheck = false;
  hex.autocomplete = "off";
  hex.setAttribute("autocapitalize", "off");
  const cancel = make("button", "btn btn-ghost color-picker-button", foot);
  cancel.type = "button";
  cancel.textContent = "Cancel";
  const done = make("button", "btn btn-blue color-picker-button", foot);
  done.type = "button";
  done.textContent = "Done";

  let session: Session | null = null;

  const render = (s: Session): void => {
    const pure = rgbToHex(hsvToRgb(s.h, 1, 1));
    field.el.style.setProperty("--picker-hue", pure);
    field.thumb.style.left = `${s.s * 100}%`;
    field.thumb.style.top = `${(1 - s.v) * 100}%`;
    field.thumb.style.background = s.written;
    const saturation = Math.round(s.s * 100);
    const brightness = Math.round(s.v * 100);
    field.el.setAttribute("aria-valuenow", String(saturation));
    field.el.setAttribute(
      "aria-valuetext",
      `Saturation ${saturation}%, brightness ${brightness}%`,
    );
    hue.thumb.style.left = `${s.h * 100}%`;
    hue.thumb.style.background = pure;
    hue.el.setAttribute("aria-valuenow", String(Math.round(s.h * 360)));
    before.style.background = s.opened;
    after.style.background = s.written;
    // Never rewrite the box someone is typing in.
    if (doc.activeElement !== hex) hex.value = s.written;
  };

  const readInto = (s: Session, value: string): void => {
    const [h, sat, v] = rgbToHsv(hexToRgb(value) ?? [0, 0, 0]);
    if (v > 0) {
      s.s = sat;
      if (sat > 0) s.h = h;
    }
    s.v = v;
  };

  /** Take up a value someone else wrote (undo, a preset, playback) as the new
   * starting point: Cancel must not undo their change. */
  const adopt = (s: Session): void => {
    if (s.swatch.value === s.written) return;
    s.opened = s.written = s.swatch.value;
    s.edited = false;
    readInto(s, s.written);
    render(s);
  };

  const fire = (s: Session, type: "input" | "change"): void => {
    s.swatch.dispatchEvent(new view.Event(type, { bubbles: true }));
  };

  const write = (s: Session, value: string): void => {
    if (value === s.written) return;
    s.swatch.value = s.written = value;
    s.edited = true;
    fire(s, "input");
  };

  /** One pick from the field, the hue strip or the arrow keys. */
  const pick = (change: (s: Session) => void): void => {
    const s = session;
    if (!s) return;
    adopt(s);
    change(s);
    write(s, rgbToHex(hsvToRgb(s.h, s.s, s.v)));
    render(s);
  };

  const close = (revert: boolean): void => {
    const s = session;
    if (!s) return;
    session = null;
    s.observer.disconnect();
    s.watcher?.destroy();
    releaseField();
    releaseHue();
    const hadFocus = sheet.contains(doc.activeElement);
    sheet.remove();
    // A value rewritten since our last pick is not ours to revert or commit.
    if (s.edited && s.swatch.value === s.written) {
      if (revert) write(s, s.opened);
      fire(s, "change");
    }
    if (hadFocus) s.swatch.focus({ preventScroll: true });
  };

  const open = (swatch: HTMLInputElement): void => {
    if (session?.swatch === swatch) return;
    close(false);
    const s: Session = {
      swatch,
      opened: swatch.value,
      written: swatch.value,
      edited: false,
      h: 0,
      s: 0,
      v: 0,
      watcher: null,
      observer: new view.MutationObserver(() => {
        if (swatch.disabled || !isShown(swatch, panel)) close(false);
        else adopt(s);
      }),
    };
    session = s;
    readInto(s, s.written);

    const name = swatchName(swatch);
    title.textContent = name;
    sheet.setAttribute("aria-label", name);
    const describedBy = swatch.getAttribute("aria-describedby");
    if (describedBy) sheet.setAttribute("aria-describedby", describedBy);
    else sheet.removeAttribute("aria-describedby");

    panel.appendChild(sheet);
    hex.value = s.written;
    render(s);
    const overlap =
      swatch.getBoundingClientRect().bottom +
      SWATCH_CLEARANCE -
      sheet.getBoundingClientRect().top;
    if (overlap > 0) panel.scrollTop += overlap;
    // The sheet, not a field in it: a focused hex box raises the keyboard.
    sheet.focus({ preventScroll: true });

    s.observer.observe(panel, {
      subtree: true,
      childList: true,
      attributeFilter: ["class", "open", "disabled", "hidden"],
    });
    const Watcher = (
      view as unknown as { CloseWatcher?: new () => CloseWatcherLike }
    ).CloseWatcher;
    if (Watcher) {
      s.watcher = new Watcher();
      s.watcher.onclose = () => close(true);
    }
  };

  const releaseField = trackPointer(field.el, (x, y) =>
    pick((s) => {
      s.s = x;
      s.v = 1 - y;
    }),
  );
  const releaseHue = trackPointer(hue.el, (x) =>
    pick((s) => {
      s.h = x;
    }),
  );

  field.el.addEventListener("keydown", (e) => {
    const step = e.shiftKey ? KEY_STEP_COARSE : KEY_STEP;
    const move: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowDown: [0, -step],
      ArrowUp: [0, step],
    };
    if (!(e.key in move)) return;
    e.preventDefault();
    const [ds, dv] = move[e.key];
    pick((s) => {
      s.s = clamp01(s.s + ds);
      s.v = clamp01(s.v + dv);
    });
  });
  hue.el.addEventListener("keydown", (e) => {
    const step = e.shiftKey ? HUE_KEY_STEP_COARSE : HUE_KEY_STEP;
    let to: (h: number) => number;
    if (e.key === "ArrowLeft" || e.key === "ArrowDown") to = (h) => h - step;
    else if (e.key === "ArrowRight" || e.key === "ArrowUp")
      to = (h) => h + step;
    else if (e.key === "Home") to = () => 0;
    else if (e.key === "End") to = () => 1;
    else return;
    e.preventDefault();
    pick((s) => {
      s.h = clamp01(to(s.h));
    });
  });

  const typeHex = (short: boolean): void => {
    const s = session;
    if (!s) return;
    const value = parseHex(hex.value, short);
    if (value === null) return;
    adopt(s);
    readInto(s, value);
    write(s, value);
    render(s);
  };
  hex.addEventListener("input", () => typeHex(false));
  // Enter or leaving the box: take the short form, then show what is in force.
  hex.addEventListener("change", () => {
    typeHex(true);
    if (session) hex.value = session.written;
  });

  cancel.addEventListener("click", () => close(true));
  done.addEventListener("click", () => close(false));
  sheet.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    close(true);
  });
  // The hex box's own events are the picker's business, not the panel's.
  for (const type of ["input", "change"]) {
    sheet.addEventListener(type, (e) => e.stopPropagation());
  }

  doc.addEventListener(
    "click",
    (event) => {
      const target = event.target;
      if (!(target instanceof view.HTMLInputElement)) return;
      if (target.type !== "color" || target.disabled) return;
      if (!panel.contains(target) || !tapGetsInAppPicker(event, view)) return;
      event.preventDefault();
      open(target);
    },
    true,
  );
}
