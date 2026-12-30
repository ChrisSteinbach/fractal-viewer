/**
 * The list of edit targets: the camera, each map and the final lens.
 */
import { transformColors } from "../fractal/color";
import type { Transform } from "../fractal/types";
import type { Vec3 } from "../fractal/vec";
import { to255 } from "../fractal/vec";
import { emitterSummary, colorSummary } from "./editor-appearance";
import { finishSummary, patternSummary } from "./editor-material-values";
import { variationSummary } from "./variation-fields";

/** The current edit target: a transform index, the final transform, or none. */
export type EditTarget = number | "final" | null;

interface TransformButtonOptions {
  selected: boolean;
  accent: string;
  title: string;
  lines: string[];
  onClick: () => void;
}

/** The list row's scale line: one number while uniform, the full triple
 * once any axis differs — an anisotropic or mirrored scale would
 * otherwise masquerade as a plain uniform contraction. */
function scaleSummary(scale: Vec3): string {
  const [x, y, z] = scale;
  if (x === y && y === z) return x.toFixed(2);
  return `[${scale.map((v) => v.toFixed(2)).join(", ")}]`;
}

export class TransformList {
  constructor(
    private readonly doc: Document,
    private readonly transformList: HTMLElement,
    private readonly mouse: boolean,
  ) {}

  render(
    transforms: Transform[],
    selected: EditTarget,
    finalTransform: Transform | null,
    onSelect: (target: EditTarget) => void,
  ): void {
    this.transformList.replaceChildren();
    this.transformList.appendChild(
      this.transformButton({
        selected: selected === null,
        accent: "#60a5fa",
        title: "🎥 Camera View",
        lines: [
          this.mouse
            ? "Drag to orbit · scroll to zoom"
            : "Drag to orbit · pinch to zoom",
        ],
        onClick: () => onSelect(null),
      }),
    );

    const palette = transformColors(
      transforms.length,
      transforms.map((t) => t.colorIndex),
    );
    transforms.forEach((t, i) => {
      const [r, g, b] = palette[i];
      const accent = `rgb(${to255(r)}, ${to255(g)}, ${to255(b)})`;
      this.transformList.appendChild(
        this.transformButton({
          selected: selected === i,
          accent,
          title: `Transform ${i + 1}`,
          lines: [
            `Pos: [${t.position.map((v) => v.toFixed(2)).join(", ")}]`,
            `Scale: ${scaleSummary(t.scale)}`,
            ...(t.weight !== undefined && t.weight !== 1
              ? [`Weight: ${t.weight.toFixed(2)}`]
              : []),
            ...emitterSummary(t),
            ...colorSummary(t),
            ...finishSummary(t),
            ...patternSummary(t),
            ...variationSummary(t),
          ],
          onClick: () => onSelect(i),
        }),
      );
    });

    // The lens is a global effect with no palette slot, so it gets its own
    // distinct accent and sits apart from the numbered maps.
    if (finalTransform) {
      this.transformList.appendChild(
        this.transformButton({
          selected: selected === "final",
          accent: "#c084fc",
          title: "✦ Final Transform",
          lines: [
            "Lens over the whole cloud",
            ...variationSummary(finalTransform),
          ],
          onClick: () => onSelect("final"),
        }),
      );
    }
  }

  private transformButton(options: TransformButtonOptions): HTMLButtonElement {
    const button = this.doc.createElement("button");
    button.className = options.selected
      ? "transform-btn selected"
      : "transform-btn";
    // The selection state, exposed to assistive tech — the render-mode
    // switch's aria-pressed pattern. Kept live for free: the list is
    // rebuilt from scratch on every selection change.
    button.setAttribute("aria-pressed", String(options.selected));
    button.style.borderLeftColor = options.accent;

    const name = this.doc.createElement("div");
    name.className = "name";
    name.textContent = options.title;
    button.appendChild(name);

    for (const line of options.lines) {
      const div = this.doc.createElement("div");
      div.textContent = line;
      button.appendChild(div);
    }

    button.addEventListener("click", options.onClick);
    return button;
  }
}
