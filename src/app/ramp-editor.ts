/**
 * The palette ramp editor: ONE widget, mounted into each Custom palette row
 * (the five primary selects plus Solid's ramp row share the document's
 * `customPalette`; Balloon mounts its own instance over
 * `balloonCustomPalette`). It authors a full-resolution {@link RampPalette}
 * by operations (`look/palette-ramp.ts`) instead of placing 2–8 stops:
 *
 * - **Start from** a named palette (a 256-entry seed of its LUT).
 * - **Paste** an Apophysis hex block or a flam3 `<color index rgb>` list.
 * - **Image**: pick a file and drag a path across it; the ramp samples the
 *   path by arc length.
 * - **Adjust**: hue / saturation / brightness / offset sliders applied to
 *   the ramp captured when a drag began, committed on release, then
 *   returned to zero — so a drag out and back is exactly the base. Each
 *   slider carries the panel's exact-value companion: a typed amount is
 *   one adjustment of the current ramp, then the pair returns to zero like
 *   a release; Arrow keys adjust live and settle on keyup.
 * - **Reverse**, and **Range**: fill entries From–To with a blend from one
 *   color to another (a single entry when From = To). Dragging on the strip
 *   picks the range.
 * - **Blend**: Step (the classic nearest-entry lookup, flam3's
 *   `palette_mode="step"`) or Linear (flam3's `palette_mode="linear"`).
 *
 * The widget owns no document state: {@link RampEditor.sync} reflects the
 * payload, and every operation reports a whole new ramp through
 * `onChange`. A legacy stops payload is shown as its own 256-entry ramp
 * and converted only by an edit ({@link editableRamp}); an imported ramp
 * keeps its entry count and blend through every edit.
 */

import { repaintWhenEmptied } from "../browser/scene-image";
import {
  enhanceRangeWithNumber,
  type RangeNumberControl,
} from "./range-number-control";
import {
  buildPaletteLUT,
  FLAME_PALETTE_IDS,
  hexToRgb,
  rgbToHex,
  type CustomPalette,
  type FlamePaletteId,
  type RampPalette,
} from "../look/palette";
import {
  adjustRamp,
  editableRamp,
  fillRampRange,
  NO_RAMP_ADJUST,
  parsePaletteText,
  reverseRamp,
  sampleRampFromPixels,
  seedRamp,
  setRampBlend,
  type RampAdjust,
} from "../look/palette-ramp";

/** Visible names for the "Start from" options, matching the palette
 * selects' own option text. `"legacy"` has no gradient and is not offered. */
const SEED_LABELS: Partial<Record<FlamePaletteId, string>> = {
  spectrum: "Spectrum",
  sunset: "Sunset",
  dusk: "Dusk",
  lagoon: "Lagoon",
  ember: "Ember",
  aurora: "Aurora",
  moss: "Moss",
};

/** Longest side the image sampler works at: a picked photo is drawn down to
 * this before its pixels are read, which bounds the read and the preview. */
const IMAGE_SAMPLE_MAX_SIDE = 512;

/**
 * A CSS gradient showing every LUT entry as its own hard-edged band, so the
 * strip shows a ramp's narrow bands and hard jumps (the legend's 16-stop
 * `lutGradient` would blur exactly those away). Adjacent equal
 * entries merge into one band to keep the string short.
 */
export function rampStripGradient(lut: Float32Array): string {
  const n = lut.length / 3;
  const parts: string[] = [];
  const css = (i: number) =>
    `rgb(${Math.round(lut[i * 3] * 255)}, ${Math.round(lut[i * 3 + 1] * 255)}, ${Math.round(lut[i * 3 + 2] * 255)})`;
  let start = 0;
  for (let i = 1; i <= n; i++) {
    if (i < n && css(i) === css(start)) continue;
    const a = +((start / n) * 100).toFixed(3);
    const b = +((i / n) * 100).toFixed(3);
    parts.push(`${css(start)} ${a}%`, `${css(start)} ${b}%`);
    start = i;
  }
  return `linear-gradient(to right, ${parts.join(", ")})`;
}

export interface RampEditorOptions {
  readonly doc: Document;
  /** Where the controls are built. */
  readonly mount: HTMLElement;
  /** The row's strip element: shows the ramp and picks a range by drag. */
  readonly strip: HTMLElement;
  /** Prefix for every generated id (e.g. `flameCustomPalette`). */
  readonly idPrefix: string;
  /** `aria-describedby` for every control: the row's scope disclosure plus
   * any timing hint the row's section already carries. */
  readonly describedBy: string;
  /** Prefix for accessible names ("Balloon " for the Balloon instance). */
  readonly labelPrefix?: string;
  readonly onChange: (ramp: RampPalette) => void;
}

interface Slider {
  readonly input: HTMLInputElement;
  readonly value: HTMLSpanElement;
  readonly format: (v: number) => string;
  readonly numeric: RangeNumberControl;
}

export class RampEditor {
  private readonly doc: Document;
  private readonly opts: RampEditorOptions;
  /** The ramp the last {@link sync} showed, as an edit would see it. */
  private current: RampPalette | null = null;
  /** The ramp captured when an Adjust drag began; null between drags. */
  private adjustBase: RampPalette | null = null;
  /** The image picked for sampling, read once at load. */
  private image: ImageData | null = null;
  /** The path being drawn on the image preview, normalized coordinates. */
  private path: [number, number][] = [];
  private drawing = false;
  private stripDragFrom: number | null = null;
  private disabled = false;

  readonly info: HTMLElement;
  readonly seed: HTMLSelectElement;
  readonly blend: HTMLSelectElement;
  readonly sliders: Record<keyof RampAdjust, Slider>;
  readonly reverse: HTMLButtonElement;
  readonly from: HTMLInputElement;
  readonly to: HTMLInputElement;
  readonly colorA: HTMLInputElement;
  readonly colorB: HTMLInputElement;
  readonly fill: HTMLButtonElement;
  readonly paste: HTMLTextAreaElement;
  readonly load: HTMLButtonElement;
  readonly pasteNote: HTMLElement;
  readonly file: HTMLInputElement;
  readonly canvas: HTMLCanvasElement;

  constructor(opts: RampEditorOptions) {
    this.doc = opts.doc;
    this.opts = opts;
    const p = opts.idPrefix;
    const name = opts.labelPrefix ?? "";
    const mount = opts.mount;
    mount.replaceChildren();
    mount.classList.add("ramp-editor");

    this.info = this.el("p", { id: `${p}Info`, className: "ramp-editor-info" });
    mount.append(this.info);

    // Start from + Blend share one row.
    const top = this.el("div", { className: "ramp-editor-pair" });
    this.seed = this.el("select", { id: `${p}Seed` });
    this.seed.append(new Option("Choose…", ""));
    for (const id of FLAME_PALETTE_IDS) {
      const label = SEED_LABELS[id];
      if (label !== undefined) this.seed.append(new Option(label, id));
    }
    this.blend = this.el("select", { id: `${p}Blend` });
    this.blend.append(
      new Option("Step", "step"),
      new Option("Linear", "linear"),
    );
    top.append(
      this.labelled("Start from", this.seed),
      this.labelled("Blend", this.blend),
    );
    mount.append(top);

    // Adjust sliders.
    const deg = (v: number) => `${v > 0 ? "+" : ""}${v}°`;
    const signed = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(2)}`;
    const ints = (v: number) => `${v > 0 ? "+" : ""}${v}`;
    this.sliders = {
      hue: this.slider(mount, `${p}Hue`, name, "Hue", -180, 180, 1, deg),
      saturation: this.slider(
        mount,
        `${p}Saturation`,
        name,
        "Saturation",
        -1,
        1,
        0.01,
        signed,
      ),
      brightness: this.slider(
        mount,
        `${p}Brightness`,
        name,
        "Brightness",
        -1,
        1,
        0.01,
        signed,
      ),
      offset: this.slider(
        mount,
        `${p}Offset`,
        name,
        "Offset",
        -128,
        128,
        1,
        ints,
      ),
    };
    const hint = this.el("p", {
      id: `${p}AdjustHint`,
      className: "flame-hint",
    });
    hint.textContent = "Sliders apply on release, then return to zero.";
    mount.append(hint);

    // Range fill.
    const range = this.el("div", { className: "ramp-editor-range" });
    this.from = this.number(`${p}From`);
    this.to = this.number(`${p}To`);
    this.colorA = this.el("input", { id: `${p}ColorA` });
    this.colorA.type = "color";
    this.colorB = this.el("input", { id: `${p}ColorB` });
    this.colorB.type = "color";
    this.colorA.setAttribute("aria-label", `${name}Range start color`);
    this.colorB.setAttribute("aria-label", `${name}Range end color`);
    range.append(
      this.labelled("From", this.from),
      this.colorA,
      this.labelled("To", this.to),
      this.colorB,
    );
    mount.append(range);

    const actions = this.el("div", { className: "custom-palette-actions" });
    this.fill = this.button(`${p}Fill`, "Fill range");
    this.fill.title = "Blend the range from its start color to its end color";
    this.reverse = this.button(`${p}Reverse`, "Reverse");
    this.reverse.title = "Run the gradient the other way";
    actions.append(this.fill, this.reverse);
    mount.append(actions);

    // Paste.
    this.paste = this.el("textarea", { id: `${p}Paste` });
    this.paste.rows = 2;
    this.paste.placeholder = "Paste a hex palette or <color> list";
    this.paste.setAttribute("aria-label", `${name}Palette text`);
    this.paste.spellcheck = false;
    this.load = this.button(`${p}Load`, "Load pasted");
    this.pasteNote = this.el("p", {
      id: `${p}PasteNote`,
      className: "flame-note hidden",
    });
    this.pasteNote.setAttribute("aria-live", "polite");
    mount.append(this.paste, this.load, this.pasteNote);

    // Image sampling.
    this.file = this.el("input", { id: `${p}Image` });
    this.file.type = "file";
    this.file.accept = "image/*";
    mount.append(this.labelled("Sample an image", this.file));
    this.canvas = this.el("canvas", {
      id: `${p}ImageCanvas`,
      className: "ramp-editor-image hidden",
    });
    this.canvas.setAttribute(
      "aria-label",
      `${name}Image: drag a path to sample colors along it`,
    );
    repaintWhenEmptied(this.canvas, () => this.drawPreview());
    mount.append(this.canvas);

    for (const control of mount.querySelectorAll(
      "select, input, button, textarea, canvas",
    )) {
      // Append, never replace: an Adjust companion already names its own
      // validation message here.
      const ids = (control.getAttribute("aria-describedby") ?? "")
        .split(/\s+/)
        .filter(Boolean);
      for (const id of opts.describedBy.split(/\s+/).filter(Boolean)) {
        if (!ids.includes(id)) ids.push(id);
      }
      control.setAttribute("aria-describedby", ids.join(" "));
    }
    this.wire();
  }

  /** Reflect the slot's payload. Never touches a control mid-interaction:
   * the Adjust sliders keep their position during a drag, and the range
   * inputs keep whatever the user typed. */
  sync(palette: CustomPalette | RampPalette): void {
    const ramp = editableRamp(palette);
    this.current = ramp;
    const n = ramp.entries.length;
    this.opts.strip.style.background = rampStripGradient(
      buildPaletteLUT(ramp)!,
    );
    const legacy = !("kind" in palette);
    this.info.textContent = legacy
      ? `${palette.stops.length}-stop gradient; an edit makes it a ${n}-color ramp`
      : `${n} colors`;
    this.blend.value = ramp.blend === "linear" ? "linear" : "step";
    for (const input of [this.from, this.to]) {
      input.max = String(n - 1);
      if (Number(input.value) > n - 1) input.value = String(n - 1);
    }
    if (this.colorA.dataset.touched !== "1")
      this.colorA.value = rgbToHex(ramp.entries[this.index(this.from)]);
    if (this.colorB.dataset.touched !== "1")
      this.colorB.value = rgbToHex(ramp.entries[this.index(this.to)]);
  }

  /** Disable (or re-enable) every control and the strip's range drag —
   * the Balloon row while its section is refused. */
  setDisabled(disabled: boolean): void {
    this.disabled = disabled;
    for (const control of this.opts.mount.querySelectorAll<
      | HTMLInputElement
      | HTMLSelectElement
      | HTMLButtonElement
      | HTMLTextAreaElement
    >("select, input, button, textarea")) {
      control.disabled = disabled;
    }
  }

  /** Report one operation's ramp. Every operation clears the last
   * paste/image status line; Load sets its own after emitting. */
  private readonly emitOperation = (ramp: RampPalette): void => {
    this.setStatus(null);
    this.opts.onChange(ramp);
  };

  private wire(): void {
    const emit = this.emitOperation;
    const cur = () => this.current;

    this.seed.addEventListener("change", () => {
      const ramp = cur();
      const id = this.seed.value as FlamePaletteId | "";
      this.seed.value = "";
      if (ramp === null || id === "") return;
      emit(setRampBlend(seedRamp(id), ramp.blend ?? null));
    });
    this.blend.addEventListener("change", () => {
      const ramp = cur();
      if (ramp === null) return;
      emit(setRampBlend(ramp, this.blend.value === "linear" ? "linear" : null));
    });

    for (const slider of Object.values(this.sliders)) {
      slider.input.addEventListener("input", () => this.adjustLive(emit));
      slider.input.addEventListener("change", () => this.settleAdjust());
    }

    this.reverse.addEventListener("click", () => {
      const ramp = cur();
      if (ramp !== null) emit(reverseRamp(ramp));
    });

    const followEntry = (input: HTMLInputElement, color: HTMLInputElement) =>
      input.addEventListener("input", () => {
        const ramp = cur();
        if (ramp === null) return;
        delete color.dataset.touched;
        color.value = rgbToHex(ramp.entries[this.index(input)]);
      });
    followEntry(this.from, this.colorA);
    followEntry(this.to, this.colorB);
    for (const color of [this.colorA, this.colorB]) {
      color.addEventListener("input", () => (color.dataset.touched = "1"));
    }
    this.fill.addEventListener("click", () => {
      const ramp = cur();
      const a = hexToRgb(this.colorA.value);
      const b = hexToRgb(this.colorB.value);
      if (ramp === null || a === null || b === null) return;
      emit(
        fillRampRange(ramp, this.index(this.from), this.index(this.to), a, b),
      );
    });

    this.load.addEventListener("click", () => {
      const ramp = cur();
      const parsed = parsePaletteText(this.paste.value);
      if (parsed === null) {
        this.setStatus(
          "Not a palette: paste six-digit hex colors or flam3 <color> entries.",
          true,
        );
        return;
      }
      emit(setRampBlend(parsed, ramp?.blend ?? null));
      this.setStatus(`Loaded ${parsed.entries.length} colors.`, false);
    });

    this.file.addEventListener("change", () => {
      const picked = this.file.files?.[0];
      if (picked !== undefined) void this.loadImage(picked);
    });
    this.canvas.addEventListener("pointerdown", (e) => {
      if (this.image === null || this.disabled) return;
      this.drawing = true;
      this.canvas.setPointerCapture?.(e.pointerId);
      this.path = [this.canvasPoint(e)];
      this.drawPreview();
    });
    this.canvas.addEventListener("pointermove", (e) => {
      if (!this.drawing) return;
      this.path.push(this.canvasPoint(e));
      this.drawPreview();
    });
    const finish = () => {
      if (!this.drawing) return;
      this.drawing = false;
      this.sampleImage();
    };
    this.canvas.addEventListener("pointerup", finish);
    this.canvas.addEventListener("pointercancel", finish);

    // Strip drag picks the range: press sets From, drag sets To.
    const strip = this.opts.strip;
    const entryAt = (e: PointerEvent): number | null => {
      const ramp = cur();
      const rect = strip.getBoundingClientRect();
      if (ramp === null || rect.width <= 0) return null;
      const f = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
      return Math.min(
        ramp.entries.length - 1,
        Math.floor(f * ramp.entries.length),
      );
    };
    strip.addEventListener("pointerdown", (e) => {
      if (this.disabled) return;
      const i = entryAt(e);
      if (i === null) return;
      strip.setPointerCapture?.(e.pointerId);
      this.stripDragFrom = i;
      this.setRange(i, i);
    });
    strip.addEventListener("pointermove", (e) => {
      if (this.stripDragFrom === null) return;
      const i = entryAt(e);
      if (i !== null) this.setRange(this.stripDragFrom, i);
    });
    const endStrip = () => (this.stripDragFrom = null);
    strip.addEventListener("pointerup", endStrip);
    strip.addEventListener("pointercancel", endStrip);
  }

  /** The paste/image status line: a failure reads as a warning note, a
   * success as a neutral hint; `null` hides it. */
  private setStatus(text: string | null, failure = false): void {
    this.pasteNote.classList.toggle("hidden", text === null);
    this.pasteNote.classList.toggle("flame-note", failure);
    this.pasteNote.classList.toggle("flame-hint", !failure);
    this.pasteNote.textContent = text ?? "";
  }

  private setRange(from: number, to: number): void {
    const ramp = this.current;
    if (ramp === null) return;
    const lo = Math.min(from, to);
    const hi = Math.max(from, to);
    this.from.value = String(lo);
    this.to.value = String(hi);
    delete this.colorA.dataset.touched;
    delete this.colorB.dataset.touched;
    this.colorA.value = rgbToHex(ramp.entries[lo]);
    this.colorB.value = rgbToHex(ramp.entries[hi]);
  }

  private async loadImage(file: Blob): Promise<void> {
    let bitmap: ImageBitmap;
    try {
      bitmap = await createImageBitmap(file);
    } catch {
      this.setStatus("That file could not be read as an image.", true);
      return;
    }
    const scale = Math.min(
      1,
      IMAGE_SAMPLE_MAX_SIDE / Math.max(bitmap.width, bitmap.height),
    );
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    this.canvas.width = w;
    this.canvas.height = h;
    const ctx = this.canvas.getContext("2d", { willReadFrequently: true });
    if (ctx === null) return;
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    this.image = ctx.getImageData(0, 0, w, h);
    this.canvas.classList.remove("hidden");
    // Default path: the horizontal midline, left to right.
    this.path = [
      [0, 0.5],
      [1, 0.5],
    ];
    this.drawPreview();
    this.sampleImage();
  }

  private sampleImage(): void {
    const ramp = this.current;
    if (this.image === null || this.path.length === 0) return;
    const sampled = sampleRampFromPixels(this.image, this.path);
    if (sampled !== null) {
      this.setStatus(null);
      this.opts.onChange(setRampBlend(sampled, ramp?.blend ?? null));
    }
  }

  private drawPreview(): void {
    const ctx = this.canvas.getContext("2d");
    if (ctx === null || this.image === null) return;
    ctx.putImageData(this.image, 0, 0);
    if (this.path.length === 0) return;
    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.lineWidth = Math.max(2, w / 160);
    ctx.lineJoin = "round";
    for (const [style, width] of [
      ["rgba(0,0,0,0.8)", ctx.lineWidth + 2],
      ["rgba(255,255,255,0.95)", ctx.lineWidth],
    ] as const) {
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      ctx.beginPath();
      this.path.forEach(([x, y], i) =>
        i === 0 ? ctx.moveTo(x * w, y * h) : ctx.lineTo(x * w, y * h),
      );
      ctx.stroke();
    }
  }

  private canvasPoint(e: PointerEvent): [number, number] {
    const rect = this.canvas.getBoundingClientRect();
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    return [
      clamp((e.clientX - rect.left) / Math.max(1, rect.width)),
      clamp((e.clientY - rect.top) / Math.max(1, rect.height)),
    ];
  }

  /** One live Adjust tick, from a drag, a typed amount or an Arrow step:
   * the slider values are read against the ramp captured at the first
   * tick, so the gesture never compounds. */
  private adjustLive(emit: (ramp: RampPalette) => void): void {
    if (this.adjustBase === null) this.adjustBase = this.current;
    if (this.adjustBase === null) return;
    this.showSliderValues();
    emit(adjustRamp(this.adjustBase, this.readAdjust()));
  }

  /** End an Adjust gesture: forget the base and return every slider and
   * its companion to zero. */
  private settleAdjust(): void {
    this.adjustBase = null;
    for (const s of Object.values(this.sliders)) {
      s.input.value = "0";
      s.numeric.setValue(0, { force: true });
    }
    this.showSliderValues();
  }

  private readAdjust(): RampAdjust {
    const v = (key: keyof RampAdjust) =>
      Number(this.sliders[key].input.value) || 0;
    return {
      hue: v("hue"),
      saturation: v("saturation"),
      brightness: v("brightness"),
      offset: v("offset"),
    };
  }

  private showSliderValues(): void {
    const adjust = this.readAdjust();
    for (const key of Object.keys(NO_RAMP_ADJUST) as (keyof RampAdjust)[]) {
      const slider = this.sliders[key];
      slider.value.textContent = slider.format(adjust[key]);
    }
  }

  /** A range input's entry index, clamped to the current ramp. */
  private index(input: HTMLInputElement): number {
    const n = this.current?.entries.length ?? 1;
    const v = Math.round(Number(input.value));
    return Number.isFinite(v) ? Math.min(n - 1, Math.max(0, v)) : 0;
  }

  private el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    props: { id?: string; className?: string } = {},
  ): HTMLElementTagNameMap[K] {
    const el = this.doc.createElement(tag);
    if (props.id !== undefined) el.id = props.id;
    if (props.className !== undefined) el.className = props.className;
    return el;
  }

  private labelled(text: string, control: HTMLElement): HTMLLabelElement {
    const label = this.el("label", { className: "select-label" });
    label.append(`${text} `, control);
    return label;
  }

  private button(id: string, text: string): HTMLButtonElement {
    const b = this.el("button", { id, className: "btn btn-ghost" });
    b.type = "button";
    b.textContent = text;
    return b;
  }

  private number(id: string): HTMLInputElement {
    const input = this.el("input", { id });
    input.type = "number";
    input.min = "0";
    input.max = "255";
    input.step = "1";
    input.value = "0";
    return input;
  }

  private slider(
    mount: HTMLElement,
    id: string,
    namePrefix: string,
    text: string,
    min: number,
    max: number,
    step: number,
    format: (v: number) => string,
  ): Slider {
    const label = this.el("label", { className: "select-label" });
    const value = this.el("span", { id: `${id}Label` });
    const input = this.el("input", { id });
    input.type = "range";
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = "0";
    value.textContent = format(0);
    label.append(`${text}: `, value, input);
    mount.append(label);
    // The companion edits the SAME relative amount the slider does. Its
    // live edits ride the slider's position (the control moves the range
    // before calling back), so one path computes every Adjust tick; a
    // commit settles exactly like the slider's release.
    const numeric = enhanceRangeWithNumber(input, {
      min,
      max,
      step,
      ariaLabel: `${namePrefix}${text} exact amount`,
      onInput: (_value, source) => {
        if (source === "number") this.adjustLive(this.emitOperation);
      },
      onCommit: () => this.settleAdjust(),
    });
    return { input, value, format, numeric };
  }
}
