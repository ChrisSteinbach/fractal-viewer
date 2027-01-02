import type { Transform } from "../shape/types";
import {
  type PaletteResourceHarness,
  systemOf,
  frameSpec,
  createPaletteResourceHarness,
  captureParamsWrite,
  type Vec3,
  framesOf,
  createHarness,
} from "./surface-compute.fixture";
import type { SurfaceComputeFrameSpec } from "./surface-compute-types";
import { rotorMatrix, identityRotorPair } from "../view/rotor4";
import { buildSurfaceDE4 } from "../distance/surface-de-build-4d";
import {
  foldChain,
  mandelboxBrick,
  mandelbulbClassic,
} from "../examples/presets-escape";
import { buildEscapeDE } from "../distance/escape-de";
import { buildEscapeDE4 } from "../distance/escape-de-4d";
import { buildBulbDE } from "../distance/bulb-de";
import { buildMengerDE } from "../shape/menger-de";
import { buildMengerDE4 } from "../shape/menger-de-4d";
import {
  type MengerTwistAuthored,
  type MengerTwistConstruction,
  resolveMengerTwist,
} from "../shape/menger-twist";
import { resolveSphairahedron } from "../shape/sphairahedron";
import { buildSphairahedronDE } from "../distance/sphairahedron-de";
import type { SurfaceComputeRenderer } from "./surface-compute";
import { RealLightCompute } from "./real-light-compute";
import { defaultTransforms } from "../examples/presets-flakes";
import { presetTransforms } from "../examples/presets-catalog";
import { buildSurfaceDE } from "../distance/surface-de-build";
import { resolveTiling } from "../shape/tiling";
import {
  surfaceComputeMapsKey,
  surfaceComputeSessionPlan,
  surfaceComputeSessionShape,
  type SurfaceComputeSessionSettings,
  type SurfaceComputeSessionSystem,
} from "./surface-compute-plan";
import {
  createSurfaceComputeSystemBuffers,
  SurfaceComputeSystem,
} from "./surface-compute-system";
import type { SurfaceComputeAnyTarget } from "./surface-compute-target";

const settings: SurfaceComputeSessionSettings = {
  shadeDeWidth: undefined,
  lighting: false,
  opticsBackend: undefined,
  transportMaxPaths: undefined,
  sphereInversionTransportChunkPaths: undefined,
  sphereInversionExactNormal: false,
  transportLogOff: false,
};
const limits = { maxComputeWorkgroupStorageSize: 16384 };

interface FakeBuffer {
  size: number;
  destroy: ReturnType<typeof vi.fn>;
}

function fakeDevice() {
  const log: string[] = [];
  const buffers: FakeBuffer[] = [];
  const device = {
    queue: {
      writeBuffer: (buffer: FakeBuffer) => {
        log.push(`write ${String(buffers.indexOf(buffer))}`);
      },
    },
    createBuffer: (descriptor: GPUBufferDescriptor) => {
      const buffer = { size: descriptor.size, destroy: vi.fn() };
      buffers.push(buffer);
      return buffer;
    },
  };
  return { device: device as unknown as GPUDevice, buffers, log };
}

const ifs = (maps: number): SurfaceComputeAnyTarget => {
  const four = defaultTransforms();
  return {
    kind: "ifs",
    de: buildSurfaceDE(
      maps <= four.length
        ? four.slice(0, maps)
        : [...four, { ...four[0], id: 99, position: [0.1, 0, 0] }],
    ),
  };
};

/** A descent shades each of its maps. */
const slots = (target: SurfaceComputeAnyTarget): number =>
  target.kind === "ifs" ? target.de.maps.length : 1;

const system = (
  target: SurfaceComputeAnyTarget,
): SurfaceComputeSessionSystem => ({
  target,
  colors: Array.from({ length: slots(target) }, () => [1, 1, 1]),
  trapIndices: Array.from({ length: slots(target) }, (_, i) => i / 8),
  materials: null,
});

/** A live system over `target`, as setup makes it. */
function live(target: SurfaceComputeAnyTarget) {
  const fake = fakeDevice();
  const plan = surfaceComputeSessionPlan(system(target), settings, limits);
  const owner = new SurfaceComputeSystem(fake.device, {
    target,
    shape: surfaceComputeSessionShape(plan),
    mapsData: plan.mapsData,
    mapsKey: surfaceComputeMapsKey(plan),
    ...createSurfaceComputeSystemBuffers(fake.device, plan),
  });
  fake.log.length = 0;
  return { ...fake, owner };
}

describe("SurfaceComputeSystem.install", () => {
  it("writes over the live buffers when the sizes hold, and moves the revision", () => {
    const { owner, buffers, log } = live(ifs(4));
    const before = owner.revision;
    const next = ifs(4);
    const rebind = vi.fn();
    owner.install(
      system(next),
      surfaceComputeSessionPlan(system(next), settings, limits),
      rebind,
    );
    expect(owner.target).toBe(next);
    expect(owner.revision).toBeGreaterThan(before);
    expect(buffers).toHaveLength(2);
    expect(buffers.map((b) => b.destroy.mock.calls.length)).toEqual([0, 0]);
    expect(rebind).not.toHaveBeenCalled();
    expect(log).toEqual(["write 0", "write 1"]);
  });

  it("updates the packed box tree in a reused affine session", () => {
    const maps = presetTransforms("menger");
    const start: SurfaceComputeAnyTarget = {
      kind: "ifs",
      de: buildSurfaceDE(maps),
    };
    const { owner, buffers, log } = live(start);
    const tree = owner.blockTreeBuf;
    const shifted = maps.map(({ position: [x, y, z], ...map }): Transform => ({
      ...map,
      position: [x + 0.1, y, z],
    }));
    const target: SurfaceComputeAnyTarget = {
      kind: "ifs",
      de: buildSurfaceDE(shifted),
    };
    const plan = surfaceComputeSessionPlan(system(target), settings, limits);
    const rebind = vi.fn();

    owner.install(system(target), plan, rebind);

    expect(tree).toBe(buffers[0]);
    expect(owner.blockTreeBuf).toBe(tree);
    expect(log).toEqual(["write 1", "write 2", "write 0"]);
    expect(rebind).not.toHaveBeenCalled();
  });

  it("replaces a buffer of a new size, and rebinds before writing", () => {
    const { owner, buffers, log } = live(ifs(4));
    const next = ifs(5);
    const plan = surfaceComputeSessionPlan(system(next), settings, limits);
    owner.install(system(next), plan, () => log.push("rebind"));
    expect(buffers).toHaveLength(4);
    expect(buffers.map((b) => b.destroy.mock.calls.length)).toEqual([
      1, 1, 0, 0,
    ]);
    expect(buffers[2].size).toBe(plan.mapsData.byteLength);
    expect(owner.mapsBuf).toBe(buffers[2]);
    expect(log).toEqual(["rebind", "write 2", "write 3"]);
    expect(owner.mapsKey).toBe(surfaceComputeMapsKey(plan));
  });
});

describe("SurfaceComputeSystem.setLatticeScale", () => {
  const lattice = (): SurfaceComputeAnyTarget => ({
    kind: "ifs",
    de: buildSurfaceDE(defaultTransforms()),
    tiling: resolveTiling({ kind: "lattice", cellScale: 2 }, 1),
  });

  it("cancels the frames before changing the cell, and moves the revision", () => {
    const { owner } = live(lattice());
    const before = owner.revision;
    const old = owner.target.tiling;
    const cancel = vi.fn(() => expect(owner.target.tiling).toBe(old));
    owner.setLatticeScale(3, cancel);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(owner.target.tiling).not.toBe(old);
    expect(owner.revision).toBeGreaterThan(before);
  });

  it("changes nothing for the scale it already has", () => {
    const { owner } = live(lattice());
    const before = owner.revision;
    const cancel = vi.fn();
    owner.setLatticeScale(2, cancel);
    expect(cancel).not.toHaveBeenCalled();
    expect(owner.revision).toBe(before);
  });

  it("is inert for a target that is not tiled by a lattice", () => {
    const { owner } = live(ifs(4));
    const cancel = vi.fn();
    owner.setLatticeScale(3, cancel);
    expect(cancel).not.toHaveBeenCalled();
  });
});

describe("a new session's revision", () => {
  it("is never one an earlier session used", () => {
    const first = live(ifs(4)).owner.revision;
    expect(live(ifs(4)).owner.revision).toBeGreaterThan(first);
  });
});

describe("SurfaceComputeRenderer in-place system swap", () => {
  /** The same system with every map moved a little: one session shape,
   * different buffer contents — a continuous-motion leg's next sample. */
  function nudged(transforms: Transform[]): Transform[] {
    return transforms.map((t) => ({
      ...t,
      position: [t.position[0] + 0.05, t.position[1] - 0.03, t.position[2]],
      rotation: [t.rotation[0] + 0.1, t.rotation[1], t.rotation[2] - 0.05],
    }));
  }

  /** One distinct color and trap coordinate per shade slot: a descent
   * shades each of its maps, a forward orbit its one slot. */
  function slotsFor(
    target: SurfaceComputeAnyTarget,
    shift: number,
  ): { colors: [number, number, number][]; trapIndices: number[] } {
    const count =
      target.kind === "ifs" || target.kind === "ifs4"
        ? target.de.maps.length
        : 1;
    return {
      colors: Array.from({ length: count }, (_, i) => [
        (i + shift) / (count + 2),
        0.5,
        1 - shift / 4,
      ]),
      trapIndices: Array.from({ length: count }, (_, i) => (i + shift) / 8),
    };
  }

  /** Every byte the harness wrote into the renderer's buffer `field`. */
  function bytesWritten(
    harness: PaletteResourceHarness,
    field: "mapsBuf" | "shadeMapsBuf",
  ): number[][] {
    const buffer = systemOf(harness.renderer)[field];
    return harness.bufferWrites.mock.calls
      .filter((call) => call[0] === buffer)
      .map((call) => {
        const data = call[2] as ArrayBufferView;
        return Array.from(
          new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
        );
      });
  }

  function specFor(dimension: 3 | 4): SurfaceComputeFrameSpec {
    const spec = frameSpec();
    if (dimension === 4) {
      spec.view4 = {
        rotor: rotorMatrix(identityRotorPair()),
        w0: 0,
        sliceHalfW: 0,
      };
    }
    return spec;
  }

  const cases: {
    label: string;
    dimension: 3 | 4;
    transforms: () => Transform[];
    target: (transforms: Transform[]) => SurfaceComputeAnyTarget;
  }[] = [
    {
      label: "ifs",
      dimension: 3,
      transforms: defaultTransforms,
      target: (t) => ({
        kind: "ifs",
        de: buildSurfaceDE(t, null, { order: 1, plane: "xz" }),
      }),
    },
    {
      label: "ifs4",
      dimension: 4,
      transforms: defaultTransforms,
      target: (t) => ({
        kind: "ifs4",
        de: buildSurfaceDE4(t, null, { order: 1, plane: "xz" }),
      }),
    },
    {
      label: "escape",
      dimension: 3,
      transforms: foldChain,
      target: (t) => ({ kind: "escape", de: buildEscapeDE(t) }),
    },
    {
      label: "escape4",
      dimension: 4,
      transforms: mandelboxBrick,
      target: (t) => ({ kind: "escape4", de: buildEscapeDE4(t) }),
    },
    {
      label: "bulb",
      dimension: 3,
      transforms: mandelbulbClassic,
      target: (t) => ({ kind: "bulb", de: buildBulbDE(t) }),
    },
    // A carve has no maps of its own: the first map's pose stands in for
    // its twist, so the nudge winds it.
    {
      label: "menger",
      dimension: 3,
      transforms: defaultTransforms,
      target: ([t]) => ({
        kind: "menger",
        de: buildMengerDE(
          carveOf({ rotation: t.rotation, offset: t.position }),
        ),
      }),
    },
    {
      label: "menger4",
      dimension: 4,
      transforms: defaultTransforms,
      target: ([t]) => ({
        kind: "menger4",
        de: buildMengerDE4(
          carveOf({
            rotation: t.rotation,
            w: { rotation: { xw: 0.3 + t.rotation[0] }, offset: t.position[0] },
          }),
        ),
      }),
    },
  ];

  function carveOf(block: MengerTwistAuthored): MengerTwistConstruction {
    const r = resolveMengerTwist(block);
    if (!r.ok) throw new Error(r.reasons.join("; "));
    return r.construction;
  }

  it("leaves every per-system buffer and the next params upload exactly as a fresh create of the new system writes them, 3D and 4D", async () => {
    for (const c of cases) {
      const from = c.target(c.transforms());
      const to = c.target(nudged(c.transforms()));
      const live = await createPaletteResourceHarness(
        false,
        from,
        false,
        [],
        undefined,
        undefined,
        slotsFor(from, 0),
      );
      const fresh = await createPaletteResourceHarness(
        false,
        to,
        false,
        [],
        undefined,
        undefined,
        slotsFor(to, 1),
      );
      const spec = specFor(c.dimension);
      const mapsBefore = bytesWritten(live, "mapsBuf");
      const paramsBefore = new Uint8Array(await captureParamsWrite(live, spec));
      live.bufferWrites.mockClear();
      live.bufferWrites.mockImplementation(() => {});

      expect(
        live.renderer.setSystem({
          target: to,
          ...slotsFor(to, 1),
          materials: null,
        }),
        c.label,
      ).toBeNull();

      const mapsAfter = bytesWritten(live, "mapsBuf");
      expect(mapsAfter, c.label).toEqual(bytesWritten(fresh, "mapsBuf"));
      expect(bytesWritten(live, "shadeMapsBuf"), c.label).toEqual(
        bytesWritten(fresh, "shadeMapsBuf"),
      );
      const paramsAfter = new Uint8Array(await captureParamsWrite(live, spec));
      expect(paramsAfter, c.label).toEqual(
        new Uint8Array(await captureParamsWrite(fresh, spec)),
      );
      // The nudge moved the system — a chain's links ride the maps buffer,
      // a descent's bounds the params — so "equal" is not vacuous.
      const moved =
        JSON.stringify(mapsAfter) !== JSON.stringify(mapsBefore) ||
        JSON.stringify(Array.from(paramsAfter)) !==
          JSON.stringify(Array.from(paramsBefore));
      expect(moved, c.label).toBe(true);
      live.renderer.destroy();
      fresh.renderer.destroy();
    }
  });

  it("supersedes a frame begun before the swap: it resolves null without uploading params", async () => {
    const live = await createPaletteResourceHarness(false, {
      kind: "ifs",
      de: buildSurfaceDE(defaultTransforms(), null, { order: 1, plane: "xz" }),
    });
    const stale = Reflect.get(live.renderer, "frameToken") as number;
    expect(
      live.renderer.setSystem({
        target: {
          kind: "ifs",
          de: buildSurfaceDE(nudged(defaultTransforms()), null, {
            order: 1,
            plane: "xz",
          }),
        },
        colors: [[1, 1, 1]],
        trapIndices: [0],
        materials: null,
      }),
    ).toBeNull();
    live.bufferWrites.mockClear();
    const run = Reflect.get(live.renderer, "runFrame") as (
      token: number,
      frame: SurfaceComputeFrameSpec,
      opts: Record<string, never>,
    ) => Promise<unknown>;

    await expect(
      run.call(live.renderer, stale, frameSpec(), {}),
    ).resolves.toBeNull();
    expect(
      live.bufferWrites.mock.calls.filter(
        (call) => call[0] === live.paramsBuffer,
      ),
    ).toHaveLength(0);
    live.renderer.destroy();
  });

  it("reallocates the map buffers at a fresh create's exact sizes when the map count changes, 3D and 4D", async () => {
    for (const c of cases.filter(
      (k) => k.label === "ifs" || k.label === "ifs4",
    )) {
      const four = c.transforms();
      const five = [
        ...four,
        { ...four[0], id: 99, position: [0.1, 0, 0] as Vec3 },
      ];
      const from = c.target(four);
      const to = c.target(five);
      const live = await createPaletteResourceHarness(
        false,
        from,
        false,
        [],
        undefined,
        undefined,
        slotsFor(from, 0),
      );
      const fresh = await createPaletteResourceHarness(
        false,
        to,
        false,
        [],
        undefined,
        undefined,
        slotsFor(to, 1),
      );
      const spec = specFor(c.dimension);
      // Frame buffers first, so the session holds bind groups over the
      // map buffers the swap replaces.
      framesOf(live.renderer).ensure(16);
      const oldMaps = systemOf(live.renderer).mapsBuf;
      const oldShadeMaps = systemOf(live.renderer).shadeMapsBuf;
      const groupsBefore = live.bindGroups.length;
      const descriptorsBefore = live.bufferDescriptors.length;
      live.bufferWrites.mockClear();
      live.bufferWrites.mockImplementation(() => {});

      expect(
        live.renderer.setSystem({
          target: to,
          ...slotsFor(to, 1),
          materials: null,
        }),
        c.label,
      ).toBeNull();

      const maps = systemOf(live.renderer).mapsBuf;
      const shadeMaps = systemOf(live.renderer).shadeMapsBuf;
      expect(maps, c.label).not.toBe(oldMaps);
      expect(shadeMaps, c.label).not.toBe(oldShadeMaps);
      expect(oldMaps.destroy, c.label).toHaveBeenCalled();
      expect(oldShadeMaps.destroy, c.label).toHaveBeenCalled();
      // Exactly a fresh create's bytes, in buffers of exactly their size.
      expect(bytesWritten(live, "mapsBuf"), c.label).toEqual(
        bytesWritten(fresh, "mapsBuf"),
      );
      expect(bytesWritten(live, "shadeMapsBuf"), c.label).toEqual(
        bytesWritten(fresh, "shadeMapsBuf"),
      );
      expect(
        live.bufferDescriptors.slice(descriptorsBefore).map((d) => d.size),
        c.label,
      ).toEqual([
        bytesWritten(fresh, "mapsBuf")[0].length,
        bytesWritten(fresh, "shadeMapsBuf")[0].length,
      ]);
      // The rebuilt groups bind the new buffers.
      const rebuilt = live.bindGroups.slice(groupsBefore);
      const binds = (b: GPUBuffer): boolean =>
        rebuilt.some((g) =>
          [...g.entries].some(
            (e) => (e.resource as GPUBufferBinding).buffer === b,
          ),
        );
      expect(binds(maps), c.label).toBe(true);
      expect(binds(shadeMaps), c.label).toBe(true);
      expect(
        new Uint8Array(await captureParamsWrite(live, spec)),
        c.label,
      ).toEqual(new Uint8Array(await captureParamsWrite(fresh, spec)));
      live.renderer.destroy();
      fresh.renderer.destroy();
    }
  });

  it("refuses a system on another descent core: its kernel source differs", async () => {
    const live = await createPaletteResourceHarness(false, {
      kind: "ifs",
      de: buildSurfaceDE(defaultTransforms(), null, { order: 1, plane: "xz" }),
    });
    const folded = defaultTransforms().map((t) => ({
      ...t,
      variations: [{ type: "boxfold" as const, weight: 1 }],
    }));
    const target: SurfaceComputeAnyTarget = {
      kind: "ifs",
      de: buildSurfaceDE(folded, null, { order: 1, plane: "xz" }),
    };

    expect(
      live.renderer.setSystem({
        target,
        colors: [[1, 1, 1]],
        trapIndices: [0],
        materials: null,
      }),
    ).toMatch(/kernel's source changes/);
    live.renderer.destroy();
  });

  it("refuses a subject-block session even for its own system", async () => {
    const r = resolveSphairahedron({ family: "tetra333" });
    if (!r.ok) throw new Error(r.reasons.join("; "));
    const target: SurfaceComputeAnyTarget = {
      kind: "sphairahedron",
      de: buildSphairahedronDE(r.construction),
    };
    const live = await createPaletteResourceHarness(false, target);

    expect(
      live.renderer.setSystem({
        target,
        colors: [[1, 1, 1]],
        trapIndices: [0],
        materials: null,
      }),
    ).toMatch(/never retargeted in place/);
    live.renderer.destroy();
  });

  it("answers the swap's own predicate without touching the session", async () => {
    const live = await createPaletteResourceHarness(false, {
      kind: "ifs",
      de: buildSurfaceDE(defaultTransforms(), null, { order: 1, plane: "xz" }),
    });
    const spec = frameSpec();
    const paramsBefore = new Uint8Array(await captureParamsWrite(live, spec));
    live.bufferWrites.mockClear();
    live.bufferWrites.mockImplementation(() => {});

    expect(
      live.renderer.systemMismatch({
        target: {
          kind: "ifs",
          de: buildSurfaceDE(nudged(defaultTransforms()), null, {
            order: 1,
            plane: "xz",
          }),
        },
        colors: [[1, 1, 1]],
        trapIndices: [0],
        materials: null,
      }),
    ).toBeNull();
    expect(live.bufferWrites).not.toHaveBeenCalled();
    expect(new Uint8Array(await captureParamsWrite(live, spec))).toEqual(
      paramsBefore,
    );
    live.renderer.destroy();
  });

  it("refuses every swap on a session built without a plan", () => {
    const { renderer } = createHarness();

    expect(
      renderer.setSystem({
        target: {
          kind: "ifs",
          de: buildSurfaceDE(defaultTransforms(), null, {
            order: 1,
            plane: "xz",
          }),
        },
        colors: [[1, 1, 1]],
        trapIndices: [0],
        materials: null,
      }),
    ).toMatch(/without a plan/);
  });

  it("bumps the target revision on an accepted swap", async () => {
    const live = await createPaletteResourceHarness(false, {
      kind: "ifs",
      de: buildSurfaceDE(defaultTransforms(), null, { order: 1, plane: "xz" }),
    });
    const created = live.renderer.targetRevision;

    expect(
      live.renderer.setSystem({
        target: {
          kind: "ifs",
          de: buildSurfaceDE(nudged(defaultTransforms()), null, {
            order: 1,
            plane: "xz",
          }),
        },
        colors: [[1, 1, 1]],
        trapIndices: [0],
        materials: null,
      }),
    ).toBeNull();
    expect(live.renderer.targetRevision).not.toBe(created);
    live.renderer.destroy();
  });

  it("keeps the target revision when it refuses a swap", async () => {
    const live = await createPaletteResourceHarness(false, {
      kind: "ifs",
      de: buildSurfaceDE(defaultTransforms(), null, { order: 1, plane: "xz" }),
    });
    const created = live.renderer.targetRevision;
    const folded = defaultTransforms().map((t) => ({
      ...t,
      variations: [{ type: "boxfold" as const, weight: 1 }],
    }));

    expect(
      live.renderer.setSystem({
        target: {
          kind: "ifs",
          de: buildSurfaceDE(folded, null, { order: 1, plane: "xz" }),
        },
        colors: [[1, 1, 1]],
        trapIndices: [0],
        materials: null,
      }),
    ).toMatch(/kernel's source changes/);
    expect(live.renderer.targetRevision).toBe(created);
    live.renderer.destroy();
  });

  describe("in real light", () => {
    const system = (
      transforms: Transform[],
      colors: [number, number, number][] = [[1, 1, 1]],
    ) => ({
      target: {
        kind: "ifs" as const,
        de: buildSurfaceDE(transforms, null, { order: 1, plane: "xz" }),
      },
      colors,
      trapIndices: [0],
      materials: null,
    });

    /** The shapes whose copies the next picture asks for. */
    async function shapesOf(
      renderer: SurfaceComputeRenderer,
    ): Promise<{ key: string; kin: string }[]> {
      const move = vi
        .spyOn(RealLightCompute.prototype, "move")
        .mockResolvedValue({
          light: new Uint16Array(16),
          layers: new Uint8Array(16),
          floorY: null,
        });
      await renderer.renderFrame(
        { ...frameSpec(), realLight: 1 },
        { motion: "live" },
      );
      const shapes = move.mock.calls.map(([{ key, kin }]) => ({ key, kin }));
      move.mockRestore();
      return shapes;
    }

    it("keeps the copy of a shape while a swap leaves its maps alone", async () => {
      const { target } = system(defaultTransforms());
      const { renderer } = await createPaletteResourceHarness(false, target);
      const [before] = await shapesOf(renderer);
      const revision = renderer.targetRevision;

      expect(renderer.setSystem(system(defaultTransforms()))).toBeNull();

      expect(renderer.targetRevision).not.toBe(revision);
      expect(await shapesOf(renderer)).toEqual([before]);
      renderer.destroy();
    });

    it("copies the next step of a morph anew, as kin to the last", async () => {
      const { target } = system(defaultTransforms());
      const { renderer } = await createPaletteResourceHarness(false, target);
      const [before] = await shapesOf(renderer);

      expect(
        renderer.setSystem(system(nudged(defaultTransforms()))),
      ).toBeNull();
      const [moved] = await shapesOf(renderer);
      expect(moved.key).not.toBe(before.key);
      expect(moved.kin).toBe(before.kin);

      expect(
        renderer.setSystem(system(nudged(defaultTransforms()), [[1, 0, 0]])),
      ).toBeNull();
      const [colored] = await shapesOf(renderer);
      expect(colored.key).not.toBe(moved.key);
      renderer.destroy();
    });

    it("tells the pieces apart that a faded map hides", async () => {
      const faded = (which: number): Transform[] =>
        defaultTransforms().map((t, i) =>
          i === which ? { ...t, opacity: 0.5 } : t,
        );
      const { target } = system(faded(0));
      const { renderer } = await createPaletteResourceHarness(false, target);
      const first = await shapesOf(renderer);

      expect(renderer.setSystem(system(faded(1)))).toBeNull();
      const second = await shapesOf(renderer);

      expect(first).toHaveLength(2);
      expect(second).toHaveLength(2);
      const keys = new Set([...first, ...second].map(({ key }) => key));
      // The one with everything there is the same shape in both.
      expect(keys.size).toBe(3);
      renderer.destroy();
    });
  });

  it("never hands a later session a revision an earlier one used, swaps included", async () => {
    const first = await createPaletteResourceHarness(false, {
      kind: "ifs",
      de: buildSurfaceDE(defaultTransforms(), null, { order: 1, plane: "xz" }),
    });
    const created = first.renderer.targetRevision;
    expect(
      first.renderer.setSystem({
        target: {
          kind: "ifs",
          de: buildSurfaceDE(nudged(defaultTransforms()), null, {
            order: 1,
            plane: "xz",
          }),
        },
        colors: [[1, 1, 1]],
        trapIndices: [0],
        materials: null,
      }),
    ).toBeNull();
    const swapped = first.renderer.targetRevision;
    first.renderer.destroy();

    const second = await createPaletteResourceHarness(false, {
      kind: "ifs",
      de: buildSurfaceDE(defaultTransforms(), null, { order: 1, plane: "xz" }),
    });

    expect(
      new Set([created, swapped, second.renderer.targetRevision]).size,
    ).toBe(3);
    second.renderer.destroy();
  });
});
