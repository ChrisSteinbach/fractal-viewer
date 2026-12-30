import { defaultTransforms } from "../examples/presets-flakes";
import { buildSurfaceDE } from "../distance/surface-de-build";
import type { SurfaceGrid } from "../distance/surface-grid";
import {
  surfaceGridHolds,
  SurfaceGridRequests,
  type SurfaceGridRequestsDeps,
} from "./surface-grid-requests";
import type { SurfaceGridRequest } from "../surface/surface-grid-worker-core";

const PLAIN = { tiled: false, balloon: null };
const system = () =>
  buildSurfaceDE(defaultTransforms(), null, { order: 1, plane: "xz" });

/** A scene whose tracer holds one system, and a worker that answers when told
 * to. */
function setUp(over: Partial<SurfaceGridRequestsDeps> = {}) {
  const asked: SurfaceGridRequest[] = [];
  let deliver: (id: number) => void = () => {};
  const installed: SurfaceGrid[] = [];
  const scene = {
    invalidate: vi.fn(),
    surface: {
      surfaceGridTicket: 1,
      surfaceCaptureBusy: false,
      setSurfaceGrid: (grid: SurfaceGrid | null, ticket?: number) => {
        if (grid === null || ticket !== scene.surface.surfaceGridTicket)
          return false;
        installed.push(grid);
        return true;
      },
    },
  };
  const grid = new SurfaceGridRequests({
    scene,
    createWorker: (onResult) => {
      deliver = (id) =>
        onResult({
          id,
          resolution: 2,
          halfExtent: 1,
          values: new Float32Array(8),
          buildMs: 1,
        } as never);
      return { post: (request) => asked.push(request), terminate: () => {} };
    },
    meshes: () => ({ assets: [], bakes: [] }),
    override: { refuse: false, resolution: null },
    ...over,
  });
  return {
    grid,
    scene,
    asked,
    installed,
    /** The worker is done with the latest request. */
    deliver: () => deliver(asked.at(-1)!.id),
  };
}

describe("the empty-space grid of a session on WebGL", () => {
  it("is asked for the system on screen, and draws it again when it comes", () => {
    const { grid, asked, installed, scene, deliver } = setUp();
    const de = system();
    grid.request(de, PLAIN);
    expect(asked).toMatchObject([{ de }]);
    deliver();
    expect(installed).toHaveLength(1);
    expect(scene.invalidate).toHaveBeenCalledTimes(1);
  });

  it("waits while a picture is being saved", () => {
    const { grid, installed, scene, deliver } = setUp();
    grid.request(system(), PLAIN);
    scene.surface.surfaceCaptureBusy = true;
    deliver();
    expect(installed).toHaveLength(0);
    scene.surface.surfaceCaptureBusy = false;
    grid.release();
    grid.release();
    expect(installed).toHaveLength(1);
  });

  it("is forgotten with its session, even one that waited", () => {
    const { grid, installed, scene, deliver } = setUp();
    grid.request(system(), PLAIN);
    scene.surface.surfaceCaptureBusy = true;
    deliver();
    grid.cancel();
    grid.release();
    grid.request(system(), PLAIN);
    grid.cancel();
    scene.surface.surfaceCaptureBusy = false;
    deliver();
    expect(installed).toHaveLength(0);
  });

  it("changes nothing once the tracer holds another system", () => {
    const { grid, scene, deliver } = setUp();
    grid.request(system(), PLAIN);
    scene.surface.surfaceGridTicket++;
    deliver();
    expect(scene.invalidate).not.toHaveBeenCalled();
  });

  it("is not asked for where the address refuses it", () => {
    const { grid, asked } = setUp({
      override: { refuse: true, resolution: null },
    });
    grid.request(system(), PLAIN);
    expect(asked).toHaveLength(0);
  });

  it("is built exactly as large as the address says", () => {
    const { grid, asked } = setUp({
      override: { refuse: false, resolution: 48 },
    });
    grid.request(system(), PLAIN);
    expect(asked).toMatchObject([{ resolution: 48, explicit: true }]);
  });
});

describe("whether a grid holds", () => {
  it("does for the fractal alone, and not where it repeats", () => {
    expect(surfaceGridHolds(system(), PLAIN)).toBe(true);
    expect(surfaceGridHolds(system(), { ...PLAIN, tiled: true })).toBe(false);
  });

  it("does with a balloon only while its shell stays outside the grid", () => {
    const holds = (balloon: number) =>
      surfaceGridHolds(system(), { ...PLAIN, balloon });
    expect(holds(3)).toBe(true);
    expect(holds(0.2)).toBe(false);
  });
});
