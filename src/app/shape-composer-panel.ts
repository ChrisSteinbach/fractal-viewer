/** Shared analytic composer for map emitters and the Surface shape trap.
 * Drafts and coupled numeric bounds belong to the controls until commit. */
import { MAX_SHAPE_PARTS } from "../fractal/shapes";
import type { ShapeSpec } from "../fractal/types";
import type { RangeNumberControl } from "./range-number-control";
import {
  AUTHORED_SHAPE_KINDS,
  addAuthoredShapePart,
  authoredShapeComposerFromDraft,
  authoredShapeComposerStatus,
  authoredShapeComposerValidation,
  authoredShapeDraft,
  authoredShapeFromDraft,
  authoredShapeValidation,
  defaultAuthoredShape,
  removeAuthoredShapePart,
  reorderAuthoredShapePart,
  type AuthoredShapeComposerDraft,
  type AuthoredShapeDraft,
  type AuthoredShapeKind,
  type ShapeComposerRole,
} from "./authored-shape";

export const AUTHORED_SHAPE_LABELS: Record<AuthoredShapeKind, string> = {
  sphere: "Sphere",
  box: "Box",
  torus: "Torus",
  capsule: "Capsule",
  gear: "Gear",
};

export class ShapeComposerPanel {
  constructor(
    private readonly doc: Document,
    private readonly pairDynamicRange: (options: {
      slider: HTMLInputElement;
      readout: HTMLElement;
      min: number;
      max: number;
      step: number;
      value: number;
      ariaLabel: string;
      onNumberInput(value: number): void;
      onNumberCommit(): void;
    }) => RangeNumberControl,
  ) {}
  /** Keep the role-aware flat composer synchronized to one document shape. */
  sync(
    host: HTMLElement,
    shape: ShapeSpec | undefined,
    choice: string,
    role: ShapeComposerRole,
    onCommit: (shape: ShapeSpec) => void,
  ): void {
    const key = `${role}:${choice}:${shape ? JSON.stringify(shape) : ""}`;
    if (host.dataset.shapeKey === key) return;
    host.dataset.shapeKey = key;
    host.replaceChildren();

    if (!shape || (choice !== "custom" && choice !== "authored")) {
      host.classList.add("hidden");
      return;
    }
    host.classList.remove("hidden");

    const status = authoredShapeComposerStatus(shape, role);
    const capability = this.doc.createElement("p");
    capability.className =
      "flame-note-info shape-authored-note shape-capability-note";
    capability.setAttribute("role", "status");
    if (role === "emitter") {
      if (
        !status.capabilities.modes.emitter.eligible &&
        status.capabilities.modes.trap.eligible
      ) {
        capability.textContent =
          "Surface can use this shape; other renderers use the transform normally.";
      } else if (
        status.capabilities.modes.emitter.eligible &&
        status.capabilities.modes.trap.eligible
      ) {
        capability.textContent = "Available as an emitter and a Surface shape.";
      } else if (status.capabilities.modes.emitter.eligible) {
        capability.textContent = `Surface unavailable: ${status.capabilities.modes.trap.reason ?? status.message}`;
      } else {
        capability.textContent = `This remains an ordinary transform. Surface unavailable: ${status.capabilities.modes.trap.reason ?? status.capabilities.modes.emitter.reason ?? status.message}`;
      }
    } else if (status.capabilities.modes.trap.eligible) {
      capability.textContent = status.capabilities.modes.emitter.eligible
        ? "Available here and as an emitter."
        : `Available here; no emitter sampler. ${status.capabilities.modes.emitter.reason ?? ""}`;
    } else {
      capability.textContent = status.capabilities.modes.emitter.eligible
        ? `Unavailable here: ${status.capabilities.modes.trap.reason ?? status.message} Available as an emitter.`
        : `Unavailable here: ${status.capabilities.modes.trap.reason ?? status.message} No emitter sampler.`;
    }
    host.appendChild(capability);

    if (status.status === "opaque" || choice === "authored") {
      const note = this.doc.createElement("p");
      note.className = "flame-note-info shape-authored-note";
      note.textContent = `${status.message} The imported shape is preserved; choose Custom shape to replace it.`;
      host.appendChild(note);
      return;
    }
    const draft: AuthoredShapeComposerDraft = status.draft;

    const timing = this.doc.createElement("p");
    timing.className = "flame-hint shape-editor-timing";
    timing.textContent = "Shape edits apply once after release.";
    host.appendChild(timing);

    const composerValidation = this.doc.createElement("p");
    composerValidation.className = "shape-validation hidden";
    composerValidation.setAttribute("role", "status");
    host.appendChild(composerValidation);

    const commitDraft = (next: AuthoredShapeComposerDraft): void => {
      const message = authoredShapeComposerValidation(next, role);
      composerValidation.classList.toggle("hidden", message === null);
      composerValidation.textContent = message ?? "";
      if (message !== null) return;
      onCommit(authoredShapeComposerFromDraft(next, role));
    };

    draft.parts.forEach((part, index) => {
      const card = this.doc.createElement("section");
      card.className = "shape-part-card";
      card.setAttribute("role", "group");
      card.setAttribute("aria-label", `Shape part ${index + 1}`);

      const header = this.doc.createElement("div");
      header.className = "shape-part-header";
      const title = this.doc.createElement("span");
      title.className = "shape-part-title";
      title.textContent = `Part ${index + 1}`;
      const partActions = this.doc.createElement("span");
      partActions.className = "shape-part-actions";

      const addAction = (
        label: string,
        text: string,
        disabled: boolean,
        action: () => AuthoredShapeComposerDraft,
      ): void => {
        const button = this.doc.createElement("button");
        button.type = "button";
        button.className = "btn btn-ghost shape-action-btn";
        button.textContent = text;
        button.setAttribute("aria-label", label);
        button.disabled = disabled;
        button.addEventListener("click", () => commitDraft(action()));
        partActions.appendChild(button);
      };
      addAction(`Move shape part ${index + 1} up`, "↑", index === 0, () =>
        reorderAuthoredShapePart(draft, index, index - 1),
      );
      addAction(
        `Move shape part ${index + 1} down`,
        "↓",
        index === draft.parts.length - 1,
        () => reorderAuthoredShapePart(draft, index, index + 1),
      );
      addAction(
        `Remove shape part ${index + 1}`,
        "Remove",
        draft.parts.length === 1,
        () => removeAuthoredShapePart(draft, index),
      );
      header.append(title, partActions);
      card.appendChild(header);

      if (index === 0) {
        const operation = this.doc.createElement("p");
        operation.className = "flame-hint shape-part-operation";
        operation.textContent = "Base part · Union";
        card.appendChild(operation);
      } else {
        const combineLabel = this.doc.createElement("label");
        combineLabel.className = "select-label shape-combine-label";
        combineLabel.append("Combine");
        const combine = this.doc.createElement("select");
        combine.setAttribute("aria-label", `Shape part ${index + 1} operation`);
        const operations: readonly (readonly [
          "union" | "intersect",
          string,
        ])[] =
          role === "emitter"
            ? [["union", "Union"]]
            : [
                ["union", "Union"],
                ["intersect", "Intersect"],
              ];
        for (const [value, label] of operations) {
          const option = this.doc.createElement("option");
          option.value = value;
          option.textContent = label;
          combine.appendChild(option);
        }
        combine.value = part.combine;
        combine.addEventListener("change", () => {
          const value = combine.value;
          if (value !== "union" && value !== "intersect") return;
          commitDraft({
            parts: draft.parts.map((candidate, partIndex) =>
              partIndex === index
                ? { ...candidate, combine: value }
                : candidate,
            ),
          });
        });
        combineLabel.appendChild(combine);
        card.appendChild(combineLabel);
      }

      const partEditor = this.doc.createElement("div");
      partEditor.className = "shape-part-editor";
      card.appendChild(partEditor);
      this.syncAuthoredShapePartEditor(
        partEditor,
        authoredShapeFromDraft(part),
        (nextShape) => {
          const replacement = authoredShapeDraft(nextShape);
          if (!replacement) return;
          commitDraft({
            parts: draft.parts.map((candidate, partIndex) =>
              partIndex === index
                ? { ...replacement, combine: candidate.combine }
                : candidate,
            ),
          });
        },
      );
      host.appendChild(card);
    });

    const composerActions = this.doc.createElement("div");
    composerActions.className = "shape-composer-actions";
    const add = this.doc.createElement("button");
    add.type = "button";
    add.className = "btn btn-ghost shape-action-btn";
    add.textContent = `+ Add part (${draft.parts.length}/${MAX_SHAPE_PARTS})`;
    add.setAttribute("aria-label", "Add shape part");
    add.disabled = draft.parts.length >= MAX_SHAPE_PARTS;
    add.addEventListener("click", () =>
      commitDraft(addAuthoredShapePart(draft)),
    );
    composerActions.appendChild(add);
    host.appendChild(composerActions);
  }

  /** Render one analytic part inside a composer card. */
  private syncAuthoredShapePartEditor(
    host: HTMLElement,
    shape: ShapeSpec,
    onCommit: (shape: ShapeSpec) => void,
  ): void {
    const initialDraft = authoredShapeDraft(shape);
    if (!initialDraft) return;
    const draft: AuthoredShapeDraft = initialDraft;

    const kindLabel = this.doc.createElement("label");
    kindLabel.className = "select-label shape-kind-label";
    kindLabel.append("Primitive");
    const kindSelect = this.doc.createElement("select");
    kindSelect.setAttribute("aria-label", "Shape part primitive kind");
    for (const kind of AUTHORED_SHAPE_KINDS) {
      const option = this.doc.createElement("option");
      option.value = kind;
      option.textContent = AUTHORED_SHAPE_LABELS[kind];
      kindSelect.appendChild(option);
    }
    kindSelect.value = draft.primitive.kind;
    kindSelect.addEventListener("change", () => {
      const kind = kindSelect.value as AuthoredShapeKind;
      if (!AUTHORED_SHAPE_KINDS.includes(kind)) return;
      const replacement = authoredShapeDraft(defaultAuthoredShape(kind));
      if (!replacement) return;
      replacement.offset = [...draft.offset];
      replacement.rotate = [...draft.rotate];
      replacement.scale = draft.scale;
      const next = authoredShapeFromDraft(replacement);
      // Update the local widget first. The real app callback synchronously
      // refreshes from document state; letting an after-callback local write
      // win could resurrect the editor beneath a catalog-classified select.
      host.replaceChildren();
      this.syncAuthoredShapePartEditor(host, next, onCommit);
      onCommit(next);
    });
    kindLabel.appendChild(kindSelect);
    host.appendChild(kindLabel);

    const validation = this.doc.createElement("p");
    validation.className = "shape-validation hidden";
    validation.setAttribute("role", "status");

    type RangeBinding = {
      slider: HTMLInputElement;
      readout: HTMLElement;
      numeric: RangeNumberControl;
      input(value: number): void;
    };
    const addHeading = (text: string): void => {
      const heading = this.doc.createElement("div");
      heading.className = "shape-editor-heading";
      heading.textContent = text;
      host.appendChild(heading);
    };
    const addRange = (options: {
      label: string;
      aria: string;
      min: number;
      max: number;
      step: number;
      value: number;
      format?: (value: number) => string;
      write: (value: number) => void;
    }): RangeBinding => {
      const row = this.doc.createElement("div");
      row.className = "editor-row shape-parameter-row";
      const name = this.doc.createElement("span");
      name.className = "axis";
      name.textContent = options.label;
      const slider = this.doc.createElement("input");
      slider.type = "range";
      // Imported analytic specs remain editable even when an old/future
      // author chose a value beyond today's convenience span. Expand the
      // range to the document instead of letting the browser clamp its thumb
      // and making the first interaction jump to unrelated geometry.
      slider.min = String(Math.min(options.min, options.value));
      slider.max = String(Math.max(options.max, options.value));
      slider.step = String(options.step);
      slider.value = String(options.value);
      slider.setAttribute("aria-label", options.aria);
      const readout = this.doc.createElement("span");
      readout.className = "value";
      const format = options.format ?? ((value: number) => value.toFixed(2));
      readout.textContent = format(options.value);
      slider.addEventListener("input", () => {
        const value = Number(slider.value);
        options.write(value);
        readout.textContent = format(value);
        syncCoupledDomains();
        refreshValidation();
      });
      slider.addEventListener("change", () => {
        if (authoredShapeValidation(draft) === null) {
          onCommit(authoredShapeFromDraft(draft));
        }
      });
      row.append(name, slider, readout);
      host.appendChild(row);
      const numeric = this.pairDynamicRange({
        slider,
        readout,
        min: Number(slider.min),
        max: Number(slider.max),
        step: options.step,
        value: options.value,
        ariaLabel: options.aria,
        onNumberInput: (value) => {
          options.write(value);
          readout.textContent = format(value);
          syncCoupledDomains();
          refreshValidation();
        },
        onNumberCommit: () => {
          if (authoredShapeValidation(draft) === null) {
            onCommit(authoredShapeFromDraft(draft));
          }
        },
      });
      const input = (value: number): void => {
        slider.value = String(value);
        readout.textContent = format(value);
        numeric.setValue(value);
      };
      return { slider, readout, numeric, input };
    };

    const ranges = new Map<string, RangeBinding>();
    const remember = (key: string, binding: RangeBinding): void => {
      ranges.set(key, binding);
    };

    addHeading("Primitive parameters");
    switch (draft.primitive.kind) {
      case "sphere":
        remember(
          "radius",
          addRange({
            label: "Radius",
            aria: "Shape sphere radius",
            min: 0.01,
            max: 3,
            step: 0.01,
            value: draft.primitive.radius,
            write: (value) => {
              if (draft.primitive.kind === "sphere")
                draft.primitive.radius = value;
            },
          }),
        );
        break;
      case "box":
        (["X", "Y", "Z"] as const).forEach((axis, index) =>
          remember(
            `half${String(index)}`,
            addRange({
              label: `Half ${axis}`,
              aria: `Shape box half ${axis}`,
              min: 0.01,
              max: 3,
              step: 0.01,
              value:
                draft.primitive.kind === "box"
                  ? draft.primitive.half[index]
                  : 1,
              write: (value) => {
                if (draft.primitive.kind === "box")
                  draft.primitive.half[index] = value;
              },
            }),
          ),
        );
        break;
      case "torus":
        remember(
          "major",
          addRange({
            label: "Major",
            aria: "Shape torus major radius",
            min: 0.01,
            max: 3,
            step: 0.01,
            value: draft.primitive.major,
            write: (value) => {
              if (draft.primitive.kind === "torus")
                draft.primitive.major = value;
            },
          }),
        );
        remember(
          "minor",
          addRange({
            label: "Minor",
            aria: "Shape torus minor radius",
            min: 0.01,
            max: draft.primitive.major,
            step: 0.01,
            value: draft.primitive.minor,
            write: (value) => {
              if (draft.primitive.kind === "torus")
                draft.primitive.minor = value;
            },
          }),
        );
        break;
      case "capsule":
        for (const endpoint of ["a", "b"] as const) {
          (["X", "Y", "Z"] as const).forEach((axis, index) =>
            remember(
              `${endpoint}${String(index)}`,
              addRange({
                label: `${endpoint.toUpperCase()} ${axis}`,
                aria: `Shape capsule ${endpoint.toUpperCase()} ${axis}`,
                min: -3,
                max: 3,
                step: 0.05,
                value:
                  draft.primitive.kind === "capsule"
                    ? draft.primitive[endpoint][index]
                    : 0,
                write: (value) => {
                  if (draft.primitive.kind === "capsule") {
                    draft.primitive[endpoint][index] = value;
                  }
                },
              }),
            ),
          );
        }
        remember(
          "radius",
          addRange({
            label: "Radius",
            aria: "Shape capsule radius",
            min: 0.01,
            max: 3,
            step: 0.01,
            value: draft.primitive.radius,
            write: (value) => {
              if (draft.primitive.kind === "capsule")
                draft.primitive.radius = value;
            },
          }),
        );
        break;
      case "gear":
        remember(
          "teeth",
          addRange({
            label: "Teeth",
            aria: "Shape gear teeth",
            min: 3,
            max: 64,
            step: 1,
            value: draft.primitive.teeth,
            format: (value) => String(Math.round(value)),
            write: (value) => {
              if (draft.primitive.kind === "gear")
                draft.primitive.teeth = Math.round(value);
            },
          }),
        );
        remember(
          "radius",
          addRange({
            label: "Body",
            aria: "Shape gear body radius",
            min: 0.05,
            max: 3,
            step: 0.01,
            value: draft.primitive.radius,
            write: (value) => {
              if (draft.primitive.kind === "gear")
                draft.primitive.radius = value;
            },
          }),
        );
        remember(
          "toothRadial",
          addRange({
            label: "Tooth R",
            aria: "Shape gear radial tooth half size",
            min: 0.01,
            max: 1,
            step: 0.01,
            value: draft.primitive.tooth[0],
            write: (value) => {
              if (draft.primitive.kind === "gear")
                draft.primitive.tooth[0] = value;
            },
          }),
        );
        remember(
          "toothTangential",
          addRange({
            label: "Tooth T",
            aria: "Shape gear tangential tooth half size",
            min: 0.001,
            max:
              draft.primitive.radius *
              Math.sin(Math.PI / draft.primitive.teeth),
            step: 0.001,
            value: draft.primitive.tooth[1],
            format: (value) => value.toFixed(3),
            write: (value) => {
              if (draft.primitive.kind === "gear")
                draft.primitive.tooth[1] = value;
            },
          }),
        );
        remember(
          "hole",
          addRange({
            label: "Hole",
            aria: "Shape gear hole radius",
            min: 0,
            max: Math.max(0, draft.primitive.radius - 0.01),
            step: 0.01,
            value: draft.primitive.hole,
            write: (value) => {
              if (draft.primitive.kind === "gear") draft.primitive.hole = value;
            },
          }),
        );
        remember(
          "halfHeight",
          addRange({
            label: "Half Z",
            aria: "Shape gear half height",
            min: 0.01,
            max: 2,
            step: 0.01,
            value: draft.primitive.halfHeight,
            write: (value) => {
              if (draft.primitive.kind === "gear")
                draft.primitive.halfHeight = value;
            },
          }),
        );
        break;
    }

    addHeading("Part pose");
    (["X", "Y", "Z"] as const).forEach((axis, index) =>
      remember(
        `offset${String(index)}`,
        addRange({
          label: `Offset ${axis}`,
          aria: `Shape part offset ${axis}`,
          min: -3,
          max: 3,
          step: 0.05,
          value: draft.offset[index],
          write: (value) => {
            draft.offset[index] = value;
          },
        }),
      ),
    );
    (["X", "Y", "Z"] as const).forEach((axis, index) =>
      remember(
        `rotate${String(index)}`,
        addRange({
          label: `Rotate ${axis}`,
          aria: `Shape part rotation ${axis}`,
          min: -180,
          max: 180,
          step: 1,
          value: (draft.rotate[index] * 180) / Math.PI,
          format: (value) => `${Math.round(value)}°`,
          write: (value) => {
            draft.rotate[index] = (value * Math.PI) / 180;
          },
        }),
      ),
    );
    remember(
      "scale",
      addRange({
        label: "Scale",
        aria: "Shape part scale",
        min: 0.1,
        max: 3,
        step: 0.05,
        value: draft.scale,
        format: (value) => `${value.toFixed(2)}×`,
        write: (value) => {
          draft.scale = value;
        },
      }),
    );

    function syncCoupledDomains(): void {
      if (draft.primitive.kind === "torus") {
        const minor = ranges.get("minor");
        if (minor) {
          minor.slider.max = String(draft.primitive.major);
          minor.numeric.setBounds({
            min: Number(minor.slider.min),
            max: draft.primitive.major,
            step: Number(minor.slider.step),
          });
          if (draft.primitive.minor > draft.primitive.major) {
            draft.primitive.minor = draft.primitive.major;
            minor.input(draft.primitive.minor);
          }
        }
      }
      if (draft.primitive.kind === "gear") {
        const tangential = ranges.get("toothTangential");
        const limit =
          draft.primitive.radius * Math.sin(Math.PI / draft.primitive.teeth);
        if (tangential) {
          tangential.slider.max = String(limit);
          tangential.numeric.setBounds({
            min: Number(tangential.slider.min),
            max: limit,
            step: Number(tangential.slider.step),
          });
          if (draft.primitive.tooth[1] > limit) {
            draft.primitive.tooth[1] = limit;
            tangential.input(limit);
          }
        }
        const hole = ranges.get("hole");
        const holeMax = Math.max(0, draft.primitive.radius - 0.01);
        if (hole) {
          hole.slider.max = String(holeMax);
          hole.numeric.setBounds({
            min: Number(hole.slider.min),
            max: holeMax,
            step: Number(hole.slider.step),
          });
          if (draft.primitive.hole > holeMax) {
            draft.primitive.hole = holeMax;
            hole.input(holeMax);
          }
        }
      }
    }

    function refreshValidation(): void {
      const message = authoredShapeValidation(draft);
      validation.classList.toggle("hidden", message === null);
      validation.textContent = message ?? "";
    }

    syncCoupledDomains();
    refreshValidation();
    host.appendChild(validation);
  }
}
