/**
 * The Edit Transform panel's variation picker: an inline, expandable grid
 * of thumbnails with a filter box and group headings, replacing the native
 * "Add variation…" select once the list outgrew a dropdown.
 *
 * Each tile's thumbnail is the variation applied to a fixed test pattern
 * (`variation-preview.ts`), computed when the tile first scrolls into view
 * from the real registry functions and cached for the session — so a variation added to
 * `VARIATION_TYPES` gets a tile with no asset to make. Groups, descriptions
 * and example parameters come from `variation-catalog.ts`.
 *
 * The Surface badge asks the host for a {@link VariationSurfaceOutlook}
 * (`variation-surface-probe.ts`), which runs the Surface button's own
 * derivation over one trial document per candidate. The picker only
 * presents it.
 *
 * Panel record (docs/panel-ia.md's four properties):
 * 1. Conceptual home — Scene / Look (Edit Transform → Variations): it
 *    authors the map's variation list, whichever renderer is showing.
 * 2. Consumers — the variation list it writes is read by Points, Flame and
 *    Solid in 3D and 4D, and by Surface only where the Surface derivation
 *    admits it; the badge states which candidates keep that admission.
 * 3. Lifetime — document (the added `{ type, weight }` entry); the filter
 *    text, the Keeps Surface toggle and open/closed state are transient UI.
 * 4. Edit behavior — the add is one discrete transform edit, so it follows
 *    the transform editor's own timing note; the picker adds no new timing.
 *
 * Inline rather than a floating popover: the panel is already a scrolling
 * side sheet (a bottom sheet on phones), and an in-flow region needs no
 * positioning, no focus trap and no outside-click bookkeeping. Keyboard:
 * the filter box takes focus on open; arrows move between tiles; Enter or
 * Space adds; Escape closes and returns focus to the toggle.
 */

import type { VariationType } from "../fractal/types";
import { VARIATION_TYPES } from "../fractal/types";
import {
  VARIATION_CATALOG,
  VARIATION_GROUPS,
  previewCoupling,
  previewFrameQuantile,
  previewPlane,
  previewUsesExample,
  previewVariations,
} from "../fractal/variation-catalog";
import {
  framePreview,
  rasterizeVariationPreview,
  sampleVariationPreview,
} from "../fractal/variation-preview";
import type {
  SurfaceKeep,
  VariationSurfaceOutlook,
} from "./variation-surface-probe";

/** Thumbnail raster size in device pixels (shown at half that in CSS px). */
export const VARIATION_THUMB_SIZE = 128;

/** The symbol a tile wears when adding it keeps Surface available. */
export const SURFACE_KEEP_MARK = "◆";
/** The symbol a tile wears when it keeps Surface after one named change:
 * a lower weight (the tile shows it, and adds at it) or a Radius fit. */
export const SURFACE_ADJUST_MARK = "◇";

const thumbCache = new Map<VariationType, Uint8ClampedArray<ArrayBuffer>>();

/** The cached thumbnail raster for `type`, computing it on first use. */
export function variationThumbnail(
  type: VariationType,
): Uint8ClampedArray<ArrayBuffer> {
  let pixels = thumbCache.get(type);
  if (!pixels) {
    const samples = sampleVariationPreview(
      previewVariations(type),
      previewCoupling(type),
      previewPlane(type),
    );
    pixels = rasterizeVariationPreview(
      samples,
      framePreview(samples, previewFrameQuantile(type)),
      VARIATION_THUMB_SIZE,
    );
    thumbCache.set(type, pixels);
  }
  return pixels;
}

/** Paint a thumbnail into a canvas now. */
function paintNow(canvas: HTMLCanvasElement, type: VariationType): void {
  canvas.width = VARIATION_THUMB_SIZE;
  canvas.height = VARIATION_THUMB_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.putImageData(
    new ImageData(
      variationThumbnail(type),
      VARIATION_THUMB_SIZE,
      VARIATION_THUMB_SIZE,
    ),
    0,
    0,
  );
}

const pending = new WeakMap<Element, VariationType>();
const observers = new WeakMap<Window, IntersectionObserver>();

/**
 * Paint `type`'s thumbnail into `canvas` once it scrolls into view. Sampling
 * is ~1 ms a tile and the catalog is ~100 tiles, so painting only what is
 * seen keeps the picker's opening click cheap. Where there is no
 * IntersectionObserver (jsdom, the DOM test environment, which has no 2d
 * context either) nothing is painted and the canvas stays blank.
 */
export function paintVariationThumbnail(
  canvas: HTMLCanvasElement,
  type: VariationType,
): void {
  const win = canvas.ownerDocument.defaultView;
  if (!win || typeof win.IntersectionObserver !== "function") return;
  let observer = observers.get(win);
  if (!observer) {
    const created = new win.IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const t = pending.get(entry.target);
        created.unobserve(entry.target);
        pending.delete(entry.target);
        if (t) paintNow(entry.target as HTMLCanvasElement, t);
      }
    });
    observer = created;
    observers.set(win, observer);
  }
  pending.set(canvas, type);
  observer.observe(canvas);
}

export interface VariationPickerHost {
  doc: Document;
  /** Display name for a type (the panel's own label table). */
  label(type: VariationType): string;
  /** The types already on the edited map. */
  used(): ReadonlySet<VariationType>;
  /** The Surface outlook for every candidate, or null when unknown. */
  surfaceOutlook(): VariationSurfaceOutlook | null;
  /** Add `type` to the edited map, at `weight` when the Surface probe found
   * a lower weight that keeps Surface (otherwise the default). */
  pick(type: VariationType, weight?: number): void;
}

export interface VariationPicker {
  /** The toggle and its region, for the caller to append. */
  root: HTMLElement;
  /** Re-read `used` and the Surface outlook (after an add or an edit). */
  refresh(): void;
  isOpen(): boolean;
}

interface Tile {
  type: VariationType;
  button: HTMLButtonElement;
}

function tileText(
  label: string,
  type: VariationType,
  keep: SurfaceKeep | undefined,
  used: boolean,
): string {
  const parts = [`${label}: ${VARIATION_CATALOG[type].description}`];
  const example = VARIATION_CATALOG[type].example;
  if (example?.coupling) {
    parts.push(
      "Thumbnail uses an example offset; the added one reads this map's own.",
    );
  } else if (previewUsesExample(type)) {
    parts.push(
      "Thumbnail uses example parameters; the added one starts at defaults.",
    );
  }
  if (VARIATION_CATALOG[type].example?.plane === "xz") {
    parts.push("Thumbnail shows the xz slice.");
  }
  if (keep?.kind === "asAdded") parts.push("Keeps Surface available.");
  else if (keep?.kind === "atWeight") {
    parts.push(
      `Keeps Surface at weight ${keep.weight.toFixed(2)} or less; added at ${keep.weight.toFixed(2)}.`,
    );
  } else if (keep?.kind === "afterRadiusFit") {
    parts.push("Keeps Surface after Fit for Surface on its Radius row.");
  }
  if (used) parts.push("Already on this map.");
  return parts.join(" ");
}

export function buildVariationPicker(
  host: VariationPickerHost,
): VariationPicker {
  const { doc } = host;
  const root = doc.createElement("div");
  root.className = "variation-picker";

  const toggle = doc.createElement("button");
  toggle.type = "button";
  toggle.className = "btn btn-ghost variation-add";
  toggle.textContent = "Add variation…";
  toggle.setAttribute("aria-expanded", "false");
  root.appendChild(toggle);

  const region = doc.createElement("div");
  region.className = "variation-picker-panel hidden";
  region.setAttribute("role", "group");
  region.setAttribute("aria-label", "Variation picker");
  root.appendChild(region);

  const filter = doc.createElement("input");
  filter.type = "search";
  filter.className = "variation-filter";
  filter.placeholder = "Filter variations";
  filter.setAttribute("aria-label", "Filter variations");
  filter.autocomplete = "off";
  region.appendChild(filter);

  const surfaceRow = doc.createElement("div");
  surfaceRow.className = "variation-surface-row";
  const surfaceStatus = doc.createElement("p");
  surfaceStatus.className = "flame-hint variation-surface-status";
  const surfaceFilterLabel = doc.createElement("label");
  surfaceFilterLabel.className = "variation-surface-filter";
  const surfaceFilter = doc.createElement("input");
  surfaceFilter.type = "checkbox";
  surfaceFilterLabel.append(surfaceFilter, " Keeps Surface");
  surfaceRow.append(surfaceStatus, surfaceFilterLabel);
  region.appendChild(surfaceRow);

  const scroller = doc.createElement("div");
  scroller.className = "variation-grid-scroll";
  region.appendChild(scroller);

  const empty = doc.createElement("p");
  empty.className = "flame-hint variation-picker-empty hidden";
  empty.textContent = "No variations match.";
  region.appendChild(empty);

  const detail = doc.createElement("p");
  detail.className = "flame-hint variation-picker-detail";
  detail.setAttribute("aria-live", "polite");
  region.appendChild(detail);

  const tiles: Tile[] = [];
  const groupSections: { section: HTMLElement; tiles: Tile[] }[] = [];
  for (const group of VARIATION_GROUPS) {
    const types = VARIATION_TYPES.filter(
      (t) => VARIATION_CATALOG[t].group === group,
    );
    if (types.length === 0) continue;
    const section = doc.createElement("section");
    section.className = "variation-group";
    const heading = doc.createElement("h4");
    heading.className = "variation-group-title";
    heading.textContent = group;
    const grid = doc.createElement("div");
    grid.className = "variation-grid";
    section.append(heading, grid);
    const sectionTiles: Tile[] = [];
    for (const type of types) {
      const button = doc.createElement("button");
      button.type = "button";
      button.className = "variation-tile";
      button.dataset.variation = type;
      button.tabIndex = -1;
      const canvas = doc.createElement("canvas");
      canvas.className = "variation-thumb";
      canvas.setAttribute("aria-hidden", "true");
      const name = doc.createElement("span");
      name.className = "variation-tile-name";
      name.textContent = host.label(type);
      const mark = doc.createElement("span");
      mark.className = "variation-surface-mark hidden";
      mark.textContent = SURFACE_KEEP_MARK;
      mark.setAttribute("aria-hidden", "true");
      button.append(canvas, name, mark);
      grid.appendChild(button);
      paintVariationThumbnail(canvas, type);
      const tile: Tile = { type, button };
      tiles.push(tile);
      sectionTiles.push(tile);
    }
    scroller.appendChild(section);
    groupSections.push({ section, tiles: sectionTiles });
  }

  let open = false;
  let outlook: VariationSurfaceOutlook | null = null;
  let used: ReadonlySet<VariationType> = new Set();
  function visibleTiles(): Tile[] {
    return tiles.filter((t) => !t.button.classList.contains("hidden"));
  }

  function applyFilter(): void {
    const query = filter.value.trim().toLowerCase();
    const surfaceOnly =
      surfaceFilter.checked && !surfaceFilterLabel.classList.contains("hidden");
    for (const tile of tiles) {
      const label = host.label(tile.type).toLowerCase();
      const entry = VARIATION_CATALOG[tile.type];
      const textMatch =
        query === "" ||
        label.includes(query) ||
        tile.type.includes(query) ||
        entry.description.toLowerCase().includes(query) ||
        entry.group.toLowerCase().includes(query);
      const surfaceMatch =
        !surfaceOnly || (outlook?.keeps.has(tile.type) ?? false);
      tile.button.classList.toggle("hidden", !(textMatch && surfaceMatch));
    }
    for (const { section, tiles: sectionTiles } of groupSections) {
      section.classList.toggle(
        "hidden",
        sectionTiles.every((t) => t.button.classList.contains("hidden")),
      );
    }
    const shown = visibleTiles();
    empty.classList.toggle("hidden", shown.length > 0);
    // Keep exactly one tile in the tab order (roving tabindex).
    const current = tiles.find((t) => t.button.tabIndex === 0);
    if (!current || current.button.classList.contains("hidden")) {
      for (const t of tiles) t.button.tabIndex = -1;
      if (shown[0]) shown[0].button.tabIndex = 0;
    }
  }

  function applyState(): void {
    used = host.used();
    outlook = open ? host.surfaceOutlook() : null;
    for (const tile of tiles) {
      const isUsed = used.has(tile.type);
      const keep = outlook?.keeps.get(tile.type);
      tile.button.classList.toggle("variation-tile-used", isUsed);
      tile.button.setAttribute("aria-disabled", String(isUsed));
      const mark = tile.button.querySelector(".variation-surface-mark");
      if (mark) {
        mark.classList.toggle("hidden", keep === undefined);
        mark.classList.toggle(
          "variation-surface-mark-adjust",
          keep !== undefined && keep.kind !== "asAdded",
        );
        mark.textContent =
          keep?.kind === "atWeight"
            ? `${SURFACE_ADJUST_MARK} ${keep.weight.toFixed(2)}`
            : keep?.kind === "afterRadiusFit"
              ? `${SURFACE_ADJUST_MARK} fit`
              : SURFACE_KEEP_MARK;
      }
      const text = tileText(host.label(tile.type), tile.type, keep, isUsed);
      tile.button.title = text;
      tile.button.setAttribute("aria-label", text);
    }
    if (outlook === null) {
      surfaceRow.classList.add("hidden");
    } else {
      surfaceRow.classList.remove("hidden");
      const anyKeeps = outlook.keeps.size > 0;
      const anyAdjust = [...outlook.keeps.values()].some(
        (k) => k.kind !== "asAdded",
      );
      if (outlook.eligibleNow) {
        surfaceStatus.textContent = !anyKeeps
          ? "Any variation added to this map turns Surface off."
          : anyAdjust
            ? `${SURFACE_KEEP_MARK} keeps Surface as added; ${SURFACE_ADJUST_MARK} keeps it after the change its tile shows.`
            : `${SURFACE_KEEP_MARK} marks variations that keep Surface available on this map.`;
        surfaceStatus.title = "";
      } else {
        surfaceStatus.textContent = anyKeeps
          ? `Surface is off; ${SURFACE_KEEP_MARK} marks variations that turn it on.`
          : "Surface is already off for this scene.";
        surfaceStatus.title = outlook.reason ?? "";
      }
      surfaceFilterLabel.classList.toggle("hidden", !anyKeeps);
      if (!anyKeeps) surfaceFilter.checked = false;
    }
    applyFilter();
  }

  function showDetail(type: VariationType | null): void {
    detail.textContent =
      type === null
        ? ""
        : `${host.label(type)} — ${VARIATION_CATALOG[type].description}`;
  }

  function setOpen(next: boolean): void {
    open = next;
    toggle.setAttribute("aria-expanded", String(open));
    region.classList.toggle("hidden", !open);
    if (open) {
      applyState();
      filter.focus();
    } else {
      showDetail(null);
    }
  }

  function choose(tile: Tile): void {
    if (used.has(tile.type)) return;
    const keep = outlook?.keeps.get(tile.type);
    host.pick(tile.type, keep?.kind === "atWeight" ? keep.weight : undefined);
    setOpen(false);
    filter.value = "";
    toggle.focus();
  }

  toggle.addEventListener("click", () => setOpen(!open));
  filter.addEventListener("input", applyFilter);
  surfaceFilter.addEventListener("change", applyFilter);

  for (const tile of tiles) {
    tile.button.addEventListener("click", () => choose(tile));
    tile.button.addEventListener("focus", () => {
      for (const t of tiles) t.button.tabIndex = t === tile ? 0 : -1;
      showDetail(tile.type);
    });
    tile.button.addEventListener("pointerenter", () => showDetail(tile.type));
  }

  function columns(): number {
    const shown = visibleTiles();
    if (shown.length < 2) return 1;
    const top = shown[0].button.offsetTop;
    const sameRow = shown.findIndex((t) => t.button.offsetTop !== top);
    return sameRow <= 0 ? shown.length : sameRow;
  }

  region.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      toggle.focus();
      return;
    }
    const shown = visibleTiles();
    if (shown.length === 0) return;
    const target = event.target as HTMLElement;
    const index = shown.findIndex((t) => t.button === target);
    if (target === filter) {
      if (event.key === "ArrowDown" || event.key === "Enter") {
        event.preventDefault();
        // Enter in the filter adds the single remaining match; otherwise
        // both keys step into the grid.
        if (event.key === "Enter" && shown.length === 1) choose(shown[0]);
        else shown[0].button.focus();
      }
      return;
    }
    if (index < 0) return;
    let next: number;
    if (event.key === "ArrowRight") next = index + 1;
    else if (event.key === "ArrowLeft") next = index - 1;
    else if (event.key === "ArrowDown") next = index + columns();
    else if (event.key === "ArrowUp") {
      if (index - columns() < 0) {
        event.preventDefault();
        filter.focus();
        return;
      }
      next = index - columns();
    } else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = shown.length - 1;
    else return;
    event.preventDefault();
    shown[Math.max(0, Math.min(shown.length - 1, next))].button.focus();
  });

  return {
    root,
    refresh: () => applyState(),
    isOpen: () => open,
  };
}
