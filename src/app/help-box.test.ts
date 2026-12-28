// @vitest-environment jsdom
import { HelpBox } from "./help-box";
import { initialState } from "./state-initial";

/** The box needs its two elements and nothing else of the panel. */
function box(mouse: boolean): { help: HelpBox; text: () => string[] } {
  const title = document.createElement("h2");
  title.id = "helpTitle";
  const text = document.createElement("div");
  text.id = "helpText";
  document.body.replaceChildren(title, text);
  const byId = <T extends HTMLElement>(id: string): T =>
    document.getElementById(id) as T;
  return {
    help: new HelpBox(document, byId, mouse),
    text: () => [
      byId("helpTitle").textContent ?? "",
      ...Array.from(
        byId("helpText").children,
        (line) => line.textContent ?? "",
      ),
    ],
  };
}

const still = {
  nonFlat: false,
  pointsViewLayout: "single",
  pointsAxisProjection: "perspective",
  tumbling: false,
} as const;

describe("HelpBox", () => {
  it("lists the camera gestures for the pointer in use", () => {
    const { help, text } = box(false);
    help.sync(initialState(true), still);
    expect(text()).toEqual([
      "Camera Mode",
      "1 finger: Rotate",
      "2 fingers: Pan/Zoom",
    ]);
  });

  it("says whether a 4D cloud is turning", () => {
    const { help, text } = box(true);
    help.sync(initialState(true), { ...still, nonFlat: true });
    expect(text()).toContain("4D IFS (tumble paused)");
  });

  it("replaces the old lines when the selection changes", () => {
    const { help, text } = box(true);
    help.sync(initialState(true), still);
    help.sync({ ...initialState(true), selectedTransform: 0 }, still);
    expect(text()).toEqual([
      "Transform 1",
      "Drag: Move",
      "Right-drag: Rotate",
      "Scroll: Scale",
    ]);
  });
});
