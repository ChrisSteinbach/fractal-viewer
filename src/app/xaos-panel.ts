/** Isolated-block picker, leak controls and the advanced transition matrix. */
import {
  prepareChaosGame,
  resolveChaosEntry,
} from "../fractal/chaos-game-prepare";
import { transformColors } from "../fractal/color";
import type { Transform } from "../fractal/types";
import type { Vec3 } from "../fractal/vec";
import { to255 } from "../fractal/vec";
import { detectXaosBlocks, detectXaosLeaks, type XaosLeak } from "./state-xaos";
import type { XaosHandlers } from "./xaos-editor";
import type { RangeNumberBounds } from "./range-number-control";

/** A Xaos leak dial's readout: a percentage, one decimal only where the
 * whole-percent rounding would hide it (so the fern|sponge presets' own
 * 1% leak reads as "1%", not "1.0%", while a 0.3% hand-tune still shows). */
function formatXaosLeak(value: number): string {
  const pct = value * 100;
  const rounded = Math.round(pct * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)}%`;
}

export class XaosPanel {
  private handlers: XaosHandlers | null = null;
  readonly presets: HTMLOptGroupElement;
  private readonly combineSystemsCheckbox: HTMLInputElement;
  private readonly combineSystemsGroup: HTMLElement;
  private readonly xaosAddSource: HTMLSelectElement;
  readonly saved: HTMLOptGroupElement;
  private readonly xaosBalanceWeights: HTMLInputElement;
  private readonly xaosLeakRows: HTMLElement;
  private readonly xaosMatrixNote: HTMLElement;
  private readonly xaosMatrixContainer: HTMLElement;

  constructor(
    private readonly doc: Document,
    byId: <T extends HTMLElement>(id: string) => T,
    private readonly pairDynamicRange: (
      options: RangeNumberBounds & {
        slider: HTMLInputElement;
        readout: HTMLElement;
        value: number;
        ariaLabel: string;
        onNumberInput(value: number): void;
        onNumberCommit(value: number): void;
      },
    ) => void,
  ) {
    this.presets = byId("xaosAddSourcePresets");
    this.combineSystemsCheckbox = byId("combineSystemsCheckbox");
    this.combineSystemsGroup = byId("combineSystemsGroup");
    this.xaosAddSource = byId("xaosAddSource");
    this.saved = byId("xaosAddSourceSaved");
    this.xaosBalanceWeights = byId("xaosBalanceWeights");
    this.xaosLeakRows = byId("xaosLeakRows");
    this.xaosMatrixNote = byId("xaosMatrixNote");
    this.xaosMatrixContainer = byId("xaosMatrixContainer");
  }

  resetSource(): void {
    this.xaosAddSource.value = "";
  }

  bind(handlers: XaosHandlers) {
    this.handlers = handlers;
    this.combineSystemsCheckbox.addEventListener("change", () => {
      this.combineSystemsGroup.classList.toggle(
        "hidden",
        !this.combineSystemsCheckbox.checked,
      );
    });
    this.xaosAddSource.addEventListener("change", () => {
      if (!this.xaosAddSource.value) return;
      handlers.onXaosAddBlock(
        this.xaosAddSource.value,
        this.xaosBalanceWeights.checked,
      );
      this.resetSource();
    });
  }

  render(transforms: Transform[]): void {
    const blocks = detectXaosBlocks(transforms);
    const leaks = detectXaosLeaks(transforms, blocks);
    const palette = transformColors(
      transforms.length,
      transforms.map((t) => t.colorIndex),
    );
    this.renderXaosLeakRows(blocks, leaks, palette);
    this.renderXaosMatrix(transforms, palette);
  }

  /** One small color-coded chip, `legend-spec.ts`'s swatch reused to key a
   * matrix row/column or a leak-row block against the transform list's own
   * accent colors ({@link transformColors}). */
  private xaosChip(rgb: Vec3): HTMLElement {
    const chip = this.doc.createElement("span");
    chip.className = "legend-swatch xaos-chip";
    chip.style.background = `rgb(${to255(rgb[0])}, ${to255(rgb[1])}, ${to255(rgb[2])})`;
    return chip;
  }

  /**
   * The leak-dial rows: one per block pair from {@link detectXaosLeaks}.
   * The design places the isolated → 1% → full-merge continuum as one
   * slider before anyone opens the matrix. Hidden entirely with fewer
   * than two blocks (an untouched, or fully merged, system) — there is no
   * pair to dial. A pair whose cross entries are not a single uniform
   * value (`XaosLeak.value === null`, a hand edit) reads as "Customized"
   * rather than guessing a slider position that isn't really there.
   */
  private renderXaosLeakRows(
    blocks: number[][],
    leaks: XaosLeak[],
    palette: Vec3[],
  ): void {
    this.xaosLeakRows.replaceChildren();
    if (blocks.length < 2) {
      this.xaosLeakRows.classList.add("hidden");
      return;
    }
    this.xaosLeakRows.classList.remove("hidden");
    for (const leak of leaks) {
      const row = this.doc.createElement("div");
      row.className = "editor-row xaos-leak-row";

      const label = this.doc.createElement("span");
      label.className = "xaos-leak-label";
      label.appendChild(this.xaosChip(palette[leak.blockA[0]]));
      label.appendChild(this.doc.createTextNode("↔"));
      label.appendChild(this.xaosChip(palette[leak.blockB[0]]));
      row.appendChild(label);

      if (leak.value === null) {
        const note = this.doc.createElement("span");
        note.className = "xaos-leak-note";
        note.textContent = "Customized — edit the matrix below";
        row.appendChild(note);
      } else {
        const slider = this.doc.createElement("input");
        slider.type = "range";
        slider.min = "0";
        slider.max = "1";
        slider.step = "0.01";
        slider.value = String(Math.min(1, Math.max(0, leak.value)));
        slider.setAttribute(
          "aria-label",
          `Leak between the block starting at transform ${leak.blockA[0] + 1} ` +
            `and the block starting at transform ${leak.blockB[0] + 1}`,
        );
        slider.setAttribute("aria-describedby", "xaosEditHint");
        const readout = this.doc.createElement("span");
        readout.className = "value";
        readout.textContent = formatXaosLeak(leak.value);
        slider.addEventListener("input", () => {
          const value = Number(slider.value);
          readout.textContent = formatXaosLeak(value);
          this.handlers?.onXaosLeak(leak.blockA, leak.blockB, value, "input");
        });
        slider.addEventListener("change", () => {
          this.handlers?.onXaosLeak(
            leak.blockA,
            leak.blockB,
            Number(slider.value),
            "commit",
          );
        });
        row.appendChild(slider);
        row.appendChild(readout);
        this.pairDynamicRange({
          slider,
          readout,
          min: 0,
          max: 1,
          step: 0.01,
          value: leak.value,
          ariaLabel: slider.getAttribute("aria-label") ?? "Xaos leak",
          onNumberInput: (value) => {
            readout.textContent = formatXaosLeak(value);
            this.handlers?.onXaosLeak(leak.blockA, leak.blockB, value, "input");
          },
          onNumberCommit: (value) =>
            this.handlers?.onXaosLeak(
              leak.blockA,
              leak.blockB,
              value,
              "commit",
            ),
        });
      }
      this.xaosLeakRows.appendChild(row);
    }
  }

  /**
   * The n×n chi matrix, behind the Advanced disclosure: rows = FROM map,
   * columns = TO map (`types.ts`'s `Transform.chaos` convention),
   * every cell a NUMERIC input rather than a slider — a grid of two dozen
   * or more tiny range thumbs is exactly the tap-jump/pan hazard
   * `slider-scroll-guard.ts` exists to police, and a plain number input
   * sidesteps the question outright.
   * Cells commit on `change` (blur/Enter), not `input`: the matrix rebuilds
   * itself on every commit (to refresh the leak rows and the degenerate-row
   * warnings, which a single cell edit can change), and rebuilding on
   * every keystroke would tear the focused input out from under the
   * user's cursor. The diagonal (a map re-selecting itself) is a normal,
   * editable cell — flam3 allows and uses self-transitions — with only a
   * faint background as a reading aid for a big grid.
   *
   * Wrapped in its own horizontal-scroll container: usable at 24+ maps
   * (the shipped fern|sponge presets' size) without pretending an n×n grid
   * scales to the 256-transform cap.
   */
  private renderXaosMatrix(transforms: Transform[], palette: Vec3[]): void {
    const n = transforms.length;
    this.xaosMatrixContainer.replaceChildren();
    if (n < 2) {
      this.xaosMatrixNote.textContent =
        "Add a second transform to author selection rows between maps.";
      this.xaosMatrixNote.classList.remove("hidden");
      return;
    }
    this.xaosMatrixNote.textContent = "";
    this.xaosMatrixNote.classList.add("hidden");

    // The engine's own degenerate-row table (chaosFallbackRows — an
    // all-zero-after-weighting row silently falls back to the global pick
    // table): read off a real prepareChaosGame rather than re-deriving the
    // weighting here, so this warning can never drift from what actually
    // renders.
    const fallbackRows = new Set(
      prepareChaosGame(transforms).chaosFallbackRows ?? [],
    );

    const scroll = this.doc.createElement("div");
    scroll.className = "xaos-matrix-scroll";

    const table = this.doc.createElement("table");
    table.className = "xaos-matrix-table";
    table.setAttribute(
      "aria-label",
      "Xaos matrix: rows are the map just applied, columns are the map picked next",
    );

    const thead = this.doc.createElement("thead");
    const headRow = this.doc.createElement("tr");
    headRow.appendChild(this.doc.createElement("th"));
    for (let j = 0; j < n; j++) {
      const th = this.doc.createElement("th");
      th.className = "xaos-matrix-col-head";
      th.appendChild(this.xaosChip(palette[j]));
      th.appendChild(this.doc.createTextNode(String(j + 1)));
      headRow.appendChild(th);
    }
    headRow.appendChild(this.doc.createElement("th"));
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = this.doc.createElement("tbody");
    for (let i = 0; i < n; i++) {
      const tr = this.doc.createElement("tr");
      const rowHead = this.doc.createElement("th");
      rowHead.className = "xaos-matrix-row-head";
      rowHead.appendChild(this.xaosChip(palette[i]));
      rowHead.appendChild(this.doc.createTextNode(String(i + 1)));
      tr.appendChild(rowHead);

      for (let j = 0; j < n; j++) {
        const td = this.doc.createElement("td");
        td.className =
          i === j ? "xaos-matrix-cell diagonal" : "xaos-matrix-cell";
        const input = this.doc.createElement("input");
        input.type = "number";
        input.className = "xaos-matrix-input";
        input.min = "0";
        input.max = "2";
        input.step = "0.01";
        const previous = resolveChaosEntry(transforms[i].chaos?.[j]);
        input.value = String(previous);
        input.setAttribute(
          "aria-label",
          `Chi from transform ${i + 1} to transform ${j + 1}`,
        );
        input.setAttribute("aria-describedby", "xaosEditHint");
        input.addEventListener("change", () => {
          const raw = Number(input.value);
          if (input.value === "" || !Number.isFinite(raw) || raw < 0) {
            input.value = String(previous);
            return;
          }
          this.handlers?.onXaosCell(i, j, raw);
        });
        td.appendChild(input);
        tr.appendChild(td);
      }

      const warn = this.doc.createElement("td");
      warn.className = "xaos-matrix-warn";
      if (fallbackRows.has(i)) {
        warn.textContent = "⚠ all-zero — falls back to the global table";
      }
      tr.appendChild(warn);
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    scroll.appendChild(table);
    this.xaosMatrixContainer.appendChild(scroll);
  }
}
