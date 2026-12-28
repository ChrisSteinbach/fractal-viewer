import { createSoftwareRendererNote } from "./software-renderer-note";

const SOFTWARE = "ANGLE (Google, SwiftShader driver)";
const CARD = "ANGLE (AMD, AMD Radeon RX 7900 XTX)";

function setup(
  webglLabel: string | null,
  compute: { software: boolean; adapterLabel?: string } | null = null,
) {
  const ui = {
    setSoftwareRendererNote: vi.fn<(text: string | null) => void>(),
  };
  const note = createSoftwareRendererNote({
    ui,
    webglLabel,
    compute: () => compute,
  });
  return { ui, note };
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

it("says at the start that WebGL is running on the CPU", () => {
  const { ui, note } = setup(SOFTWARE);
  note.announce();
  expect(ui.setSoftwareRendererNote).toHaveBeenCalledWith(
    expect.stringContaining("SwiftShader"),
  );
});

it("says nothing at the start on a graphics card", () => {
  const { ui, note } = setup(CARD);
  note.announce();
  expect(ui.setSoftwareRendererNote).not.toHaveBeenCalled();
});

it("does not ask for the compute renderer while the app starts", () => {
  const compute = vi.fn(() => null);
  const note = createSoftwareRendererNote({
    ui: { setSoftwareRendererNote: vi.fn() },
    webglLabel: CARD,
    compute,
  });
  note.announce();
  expect(compute).not.toHaveBeenCalled();
});

it("warns of a software compute adapter", () => {
  const { ui, note } = setup(CARD, {
    software: true,
    adapterLabel: "lavapipe",
  });
  note.update();
  expect(ui.setSoftwareRendererNote).toHaveBeenLastCalledWith(
    expect.stringContaining("lavapipe"),
  );
});

it("withdraws the warning once the software session is gone", () => {
  const { ui, note } = setup(CARD);
  note.update();
  expect(ui.setSoftwareRendererNote).toHaveBeenLastCalledWith(null);
});

it("keeps the WebGL fact over a session's", () => {
  const { ui, note } = setup(SOFTWARE, null);
  note.update();
  expect(ui.setSoftwareRendererNote).toHaveBeenLastCalledWith(
    expect.stringContaining("SwiftShader"),
  );
});
