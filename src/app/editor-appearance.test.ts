// @vitest-environment jsdom
import type { Transform } from "../fractal/types";
import { Ui } from "./ui";
import { editorNumber, noopHandlers, usePanelMarkup } from "./ui-panel.fixture";

usePanelMarkup();

const map: Transform = {
  id: 1,
  position: [0, 0, 0],
  rotation: [0, 0, 0],
  scale: [0.5, 0.5, 0.5],
};

it("ignores an emitter choice from the previous selection", () => {
  const ui = new Ui(document);
  const handlers = noopHandlers();
  ui.bind(handlers);
  ui.renderTransformEditor(map, 0, 2);
  const previous = document.querySelector<HTMLSelectElement>(
    '#transformEditor [aria-label="Emitter shape"]',
  )!;
  ui.renderTransformEditor({ ...map, id: 2, w: { position: 1 } }, 1, 2);
  previous.value = "custom";
  previous.dispatchEvent(new Event("change", { bubbles: true }));
  expect(handlers.onTransformEmitter).not.toHaveBeenCalled();
});

it("keeps the active opacity field focused at zero on a 4D map refresh", () => {
  const ui = new Ui(document);
  ui.bind(noopHandlers());
  const selected = { ...map, w: { position: 1 } };
  ui.renderTransformEditor(selected, 0, 1);
  const input = editorNumber("Plot opacity");
  input.focus();
  ui.renderTransformEditor({ ...selected, opacity: 0 }, 0, 1);
  expect(document.activeElement).toBe(input);
  expect(input.valueAsNumber).toBe(0);
});
