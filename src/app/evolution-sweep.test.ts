import {
  EvolutionSweep,
  type EvolutionSweepPresentation,
} from "./evolution-sweep";
import type { EvolutionPictures } from "./evolution-pictures";
import { SWEEP_CENTER } from "./evolution-parameter-sweep";
import { toSnapshot } from "./scene-snapshot";
import { initialState } from "./state-initial";

function setup() {
  const scene = toSnapshot(initialState(false));
  const panel = {
    render: vi.fn<EvolutionSweepPresentation["render"]>(),
    paint: vi.fn<EvolutionSweepPresentation["paint"]>(),
    applying: vi.fn<EvolutionSweepPresentation["applying"]>(),
  };
  const load = vi.fn().mockResolvedValue(true);
  const cancelLoad = vi.fn();
  const pictures = {
    show: vi.fn<EvolutionPictures["show"]>(),
    rendererFor: () => "points" as const,
    snapshotView: vi.fn(() => ({ width: 900, height: 850 })),
    clear: vi.fn(),
    forget: vi.fn(),
  };
  return {
    scene,
    sweep: new EvolutionSweep({ panel, pictures, load, cancelLoad }),
    panel,
    pictures,
    load,
    cancelLoad,
  };
}

it("draws the exact center first and keeps edits off the document while comparing", () => {
  const { sweep, scene, pictures, load } = setup();
  const original = structuredClone(scene);
  sweep.open(scene, 0);
  expect(pictures.show.mock.calls[0][1]).toEqual(original);
  pictures.snapshotView.mockReturnValue({ width: 390, height: 844 });
  sweep.parameter("horizontal", "position-x");
  sweep.step("vertical", 0.1);
  expect(pictures.show.mock.calls.map((call) => call[3])).toEqual(
    Array(75).fill({ width: 900, height: 850 }),
  );
  expect(scene).toEqual(original);
  expect(load).not.toHaveBeenCalled();
});

it("adopts the chosen combination once and recenters on that exact scene", async () => {
  const { sweep, scene, panel, load } = setup();
  sweep.open(scene, 0);
  const choice = panel.render.mock.lastCall?.[0]?.cells[6].scene;
  await sweep.adopt(6);
  expect(load).toHaveBeenCalledExactlyOnceWith(choice, "points");
  expect(panel.render.mock.lastCall?.[0]?.cells[SWEEP_CENTER].scene).toEqual(
    choice,
  );
  expect(sweep.owns(choice!)).toBe(true);
});

it("cancels a pending adoption and ignores its late completion after closing", async () => {
  const { sweep, scene, panel, load, cancelLoad } = setup();
  let finish!: (ok: boolean) => void;
  load.mockReturnValue(
    new Promise<boolean>((resolve) => {
      finish = resolve;
    }),
  );
  sweep.open(scene, 0);
  const adoption = sweep.adopt(6);
  sweep.close();
  finish(true);
  await adoption;
  expect(cancelLoad).toHaveBeenCalledOnce();
  expect(panel.render.mock.lastCall?.[0]).toBeNull();
  expect(sweep.active).toBe(false);
});
