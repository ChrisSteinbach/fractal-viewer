// @vitest-environment jsdom
import type { Transform, Variation } from "../fractal/types";
import { Ui } from "./ui";
import {
  editorNumber,
  editorSlider,
  noopHandlers,
  usePanelMarkup,
} from "./ui-panel.fixture";

usePanelMarkup();

function map(variation: Variation): Transform {
  return {
    id: 0,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [0.5, 0.5, 0.5],
    variations: [variation],
  };
}

function edit(input: HTMLInputElement, value: number, event = "input"): void {
  input.value = String(value);
  input.dispatchEvent(new Event(event, { bubbles: true }));
}

it("moves the minimum radius with the fixed ceiling in a single committed edit", () => {
  const ui = new Ui(document);
  const handlers = noopHandlers();
  ui.bind(handlers);
  ui.renderTransformEditor(map({ type: "mandelbox", weight: -1.5 }), 0, 1);
  const fixed = editorSlider("Mandelbox fixed radius");
  edit(fixed, 0.3);
  expect(editorNumber("Mandelbox min radius").valueAsNumber).toBe(0.3);
  expect(editorSlider("Mandelbox min radius").max).toBe("0.3");
  expect(handlers.onTransformGeometry).toHaveBeenLastCalledWith(
    0,
    expect.objectContaining({
      variations: [
        { type: "mandelbox", weight: -1.5, minRadius: 0.3, fixedRadius: 0.3 },
      ],
    }),
  );
  expect(handlers.onTransformCommit).not.toHaveBeenCalled();
  edit(fixed, 0.3, "change");
  expect(handlers.onTransformCommit).toHaveBeenCalledExactlyOnceWith(0);
});

it("removes a formula parameter at classic without authoring adjacent defaults", () => {
  const ui = new Ui(document);
  const handlers = noopHandlers();
  ui.bind(handlers);
  ui.renderTransformEditor(
    map({ type: "julian", weight: 1, julianPower: 4 }),
    0,
    1,
  );
  edit(editorNumber("Julian power"), 1, "change");
  expect(handlers.onTransformGeometry).toHaveBeenLastCalledWith(
    0,
    expect.objectContaining({ variations: [{ type: "julian", weight: 1 }] }),
  );
});

it("retains a widened imported value through a weight refresh and publishes the latest draft", () => {
  const ui = new Ui(document);
  const handlers = noopHandlers();
  ui.bind(handlers);
  ui.renderTransformEditor(map({ type: "julian", weight: 1 }), 0, 1);
  ui.renderTransformEditor(
    map({ type: "julian", weight: 1, julianPower: 20 }),
    0,
    1,
  );
  const power = editorSlider("Julian power");
  expect(power.max).toBe("20");
  ui.renderTransformEditor(
    map({ type: "julian", weight: 7, julianPower: 20 }),
    0,
    1,
  );
  expect(editorSlider("Julian power")).toBe(power);
  edit(editorSlider("Julian dist"), 2);
  expect(handlers.onTransformGeometry).toHaveBeenLastCalledWith(
    0,
    expect.objectContaining({
      variations: [
        { type: "julian", weight: 7, julianPower: 20, julianDist: 2 },
      ],
    }),
  );
});

it("leaves a refused draft behind when the selection changes", () => {
  const ui = new Ui(document);
  const handlers = noopHandlers();
  ui.bind(handlers);
  ui.renderTransformEditor(map({ type: "boxfold", weight: 1 }), 0, 2);
  const weight = editorNumber("Variation boxfold");
  edit(weight, 101, "change");
  expect(weight.getAttribute("aria-invalid")).toBe("true");
  expect(handlers.onTransformGeometry).not.toHaveBeenCalled();
  ui.renderTransformEditor(map({ type: "boxfold", weight: 3 }), 1, 2);
  const next = editorNumber("Variation boxfold");
  expect(next.valueAsNumber).toBe(3);
  edit(next, -4, "change");
  expect(handlers.onTransformGeometry).toHaveBeenLastCalledWith(
    1,
    expect.objectContaining({ variations: [{ type: "boxfold", weight: -4 }] }),
  );
});

it("ignores an input queued on a detached row after selection changes", () => {
  const ui = new Ui(document);
  const handlers = noopHandlers();
  ui.bind(handlers);
  ui.renderTransformEditor(map({ type: "julian", weight: 1 }), 0, 2);
  const previous = editorSlider("Julian power");
  ui.renderTransformEditor(map({ type: "swirl", weight: 2 }), 1, 2);
  edit(previous, 2);
  expect(handlers.onTransformGeometry).not.toHaveBeenCalled();
});
