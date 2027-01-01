import type {
  GpuBackendRequest,
  GpuBackendRequest4,
  FlameAccumBackend,
} from "./flame-accum-backend";
import { createFlameHistogram } from "./flame-histogram";
import {
  harness,
  BALLOON_ECHO,
  startCommand,
  defaultFourD,
  XW_QUARTER_TURN,
  drainAsync,
  tilingOutcomeEvents,
  progressEvents,
  backendEvents,
} from "./flame-worker-core.fixture";
import { pentatope, sierpinskiTetrahedron } from "../examples/presets-flakes";
import { type FlameBalloonEcho, accumulateFlame } from "./flame";
import { toTransform4 } from "../shape/affine4";
import { buildSurfaceDE4 } from "../distance/surface-de-build-4d";
import { buildSurfaceDE } from "../distance/surface-de-build";
import { surfaceOriginVisibleRadius } from "../bounds/surface-de-state";
import { BALLOON_RHO_MARGIN } from "../shape/balloon";
import { buildPaletteLUT } from "../look/palette";
import { composeRotorProjection4 } from "../shape/project4";

describe("FlameWorkerSession point-space tiling", () => {
  it.each([false, true])(
    "replaces a stale finite Balloon ball with the certified origin ball across restarts (4D=%s)",
    async (fourD) => {
      const captures: Array<GpuBackendRequest | GpuBackendRequest4> = [];
      const factory = async (
        request: GpuBackendRequest | GpuBackendRequest4,
      ): Promise<FlameAccumBackend> => {
        captures.push(request);
        return {
          kind: "gpu",
          accumulate: async (n) => n,
          snapshot: async () =>
            createFlameHistogram(request.width, request.height),
          destroy: () => {},
        };
      };
      const { session, events, scheduler } = harness({
        createGpuBackend: factory,
        createGpuBackend4: factory,
      });
      const transforms = fourD ? pentatope() : sierpinskiTetrahedron();
      const entry: FlameBalloonEcho = {
        ...BALLOON_ECHO,
        balloon: { center: [8, -3, 5], rho: 2, R: 1.5 },
      };
      session.handle(
        startCommand({
          transforms,
          tiling: { group: fourD ? "a4" : "a3" },
          balloonEcho: entry,
          balloonEchoEnabled: true,
          balloonPalette: "aurora",
          gpuPreference: "auto",
          iterationsBudget: 40,
          ...(fourD
            ? {
                fourD: {
                  ...defaultFourD(),
                  transforms4: transforms.map(toTransform4),
                  rotor: XW_QUARTER_TURN,
                  center: [4, 2, -1, 3],
                },
              }
            : {}),
        }),
      );
      await drainAsync(scheduler);
      const de = fourD
        ? buildSurfaceDE4(transforms)
        : buildSurfaceDE(transforms);
      const radius = surfaceOriginVisibleRadius(de);
      const initial = captures[0];
      expect(initial.pointTilingPlan).toMatchObject({
        kind: "finite",
        dimension: fourD ? 4 : 3,
      });
      expect(initial.echo).toEqual({
        ...entry,
        balloon: {
          center: [0, 0, 0],
          rho: radius * BALLOON_RHO_MARGIN,
          R:
            radius *
            (entry.balloon.R / (entry.balloon.rho / BALLOON_RHO_MARGIN)),
        },
      });
      expect(initial.echoColorLUT).toEqual(buildPaletteLUT("aurora"));
      if (fourD) {
        const request = initial as GpuBackendRequest4;
        expect(request.rotorProjection).toEqual(
          composeRotorProjection4(XW_QUARTER_TURN, [0, 0, 0, 0]),
        );
        expect(request.view.invWAmp).toBe(1 / radius);
      }
      session.handle({ type: "setSymmetry", order: 3, plane: "xz" });
      await drainAsync(scheduler);
      session.handle({ type: "setSymmetry", order: 1, plane: "xz" });
      await drainAsync(scheduler);
      expect(captures).toHaveLength(3);
      expect(captures[2].echo).toEqual(initial.echo);
      expect(entry.balloon.center).toEqual([8, -3, 5]);
      expect(
        tilingOutcomeEvents(events).every(
          (e) => e.outcome.availability === "active",
        ),
      ).toBe(true);
      expect(progressEvents(events).at(-1)?.iterationsDone).toBe(40);
    },
  );

  it("keeps the finite tiled generated backdrop's absent echo payload omitted", () => {
    const seen: Array<{ echo: unknown; plan: unknown }> = [];
    const { session, events, scheduler } = harness({
      accumulate: (...args) => {
        seen.push({ echo: args[9], plan: args[11] });
        return accumulateFlame(...args);
      },
    });
    session.handle(
      startCommand({
        tiling: { group: "a3" },
        balloonEchoEnabled: true,
        iterationsBudget: 40,
      }),
    );
    scheduler.drain();
    expect(seen.length).toBeGreaterThan(0);
    expect(
      seen.every(({ echo, plan }) => echo === undefined && plan !== undefined),
    ).toBe(true);
    expect(tilingOutcomeEvents(events).at(-1)?.outcome).toEqual({
      availability: "active",
      kind: "finite",
    });
  });

  it("resolves a 3D plan before accumulation and forwards it to the GPU backend", async () => {
    let captured: GpuBackendRequest | undefined;
    const createGpuBackend = vi.fn(
      async (request: GpuBackendRequest): Promise<FlameAccumBackend> => {
        captured = request;
        return {
          kind: "gpu",
          accumulate: async (n) => n,
          snapshot: async () =>
            createFlameHistogram(request.width, request.height),
          destroy: () => {},
        };
      },
    );
    const { session, events, scheduler } = harness({ createGpuBackend });

    session.handle(
      startCommand({
        tiling: { group: "a3" },
        gpuPreference: "auto",
        iterationsBudget: 80,
      }),
    );
    await drainAsync(scheduler);

    expect(createGpuBackend).toHaveBeenCalledOnce();
    expect(captured?.pointTilingPlan).toMatchObject({ dimension: 3 });
    expect(tilingOutcomeEvents(events)).toEqual([
      {
        type: "tilingOutcome",
        outcome: { availability: "active", kind: "finite" },
      },
    ]);
    expect(backendEvents(events)).toEqual([
      {
        type: "backend",
        backend: "gpu",
        adapter: undefined,
      },
    ]);
    expect(progressEvents(events).at(-1)?.iterationsDone).toBe(80);

    session.handle({ type: "setSymmetry", order: 3, plane: "xz" });
    await drainAsync(scheduler);
    expect(captured).toMatchObject({ order: 3, plane: "xz" });
    expect(captured?.pointTilingPlan?.dimension).toBe(3);

    // A synthetic dimensionality-changing command retains the entry's 3D
    // source in BOTH the GPU factory and the tiling resolver, just as the
    // CPU preparer does until the user regenerates Points and re-enters.
    session.handle({ type: "setSymmetry", order: 3, plane: "xw", twist: 1 });
    await drainAsync(scheduler);
    expect(captured).toMatchObject({ order: 1, plane: "xw" });
    expect(captured?.pointTilingPlan?.dimension).toBe(3);
    expect(tilingOutcomeEvents(events).at(-1)?.outcome).toEqual({
      availability: "active",
      kind: "finite",
    });
    expect(progressEvents(events).at(-1)?.iterationsDone).toBe(80);
  });

  it("keeps the absent document path event- and object-shape exact", () => {
    const { session, events, scheduler } = harness();
    session.handle(startCommand({ iterationsBudget: 40 }));
    scheduler.drain();

    expect(tilingOutcomeEvents(events)).toHaveLength(0);
    expect(backendEvents(events)).toHaveLength(1);
    expect(backendEvents(events)[0]).not.toHaveProperty("forcedBy");
  });

  it("refuses authored lattice with Balloon even when no enclosing-ball payload was available", () => {
    const seenPlans: unknown[] = [];
    const { session, events, scheduler } = harness({
      accumulate: (...args) => {
        seenPlans.push(args[11]);
        return accumulateFlame(...args);
      },
    });
    session.handle(
      startCommand({
        tiling: { kind: "lattice", cellScale: 1.5 },
        balloonEchoEnabled: true,
        balloonEcho: undefined,
        iterationsBudget: 40,
      }),
    );
    scheduler.drain();

    expect(tilingOutcomeEvents(events)).toEqual([
      {
        type: "tilingOutcome",
        outcome: {
          availability: "refused",
          note: expect.stringMatching(/unavailable with Balloon/),
        },
      },
    ]);
    expect(seenPlans.every((plan) => plan === undefined)).toBe(true);
    expect(backendEvents(events)[0]).not.toHaveProperty("forcedBy");
  });

  it("resolves and forwards the 4D twin to its GPU backend", async () => {
    let captured: GpuBackendRequest4 | undefined;
    const createGpuBackend4 = vi.fn(
      async (request: GpuBackendRequest4): Promise<FlameAccumBackend> => {
        captured = request;
        return {
          kind: "gpu",
          accumulate: async (n) => n,
          snapshot: async () =>
            createFlameHistogram(request.width, request.height),
          destroy: () => {},
        };
      },
    );
    const { session, events, scheduler } = harness({ createGpuBackend4 });
    session.handle(
      startCommand({
        tiling: { group: "a4" },
        fourD: defaultFourD(),
        order: 3,
        plane: "xw",
        twist: 1,
        gpuPreference: "auto",
        iterationsBudget: 80,
      }),
    );
    await drainAsync(scheduler);

    expect(createGpuBackend4).toHaveBeenCalledOnce();
    expect(captured?.pointTilingPlan).toMatchObject({ dimension: 4 });
    expect(captured).toMatchObject({ order: 3, plane: "xw", twist: 1 });
    expect(tilingOutcomeEvents(events)).toEqual([
      {
        type: "tilingOutcome",
        outcome: { availability: "active", kind: "finite" },
      },
    ]);
    expect(backendEvents(events)[0]).toMatchObject({
      backend: "gpu",
    });
    expect(progressEvents(events).at(-1)?.iterationsDone).toBe(80);
  });

  it("keeps tiling active and completes the restarted accumulation after a live symmetry edit", () => {
    const { session, events, scheduler } = harness();
    session.handle(
      startCommand({ tiling: { group: "a3" }, iterationsBudget: 40 }),
    );
    scheduler.drain();

    session.handle({ type: "setSymmetry", order: 2, plane: "xz" });
    scheduler.drain();

    expect(tilingOutcomeEvents(events).at(-1)?.outcome).toEqual({
      availability: "active",
      kind: "finite",
    });
    expect(backendEvents(events).at(-1)).not.toHaveProperty("forcedBy");
    expect(progressEvents(events).at(-1)?.iterationsDone).toBe(40);
  });

  it("finishes an active but empty clipped accumulation with a transparent frame", () => {
    const { session, events, scheduler } = harness();
    session.handle(
      startCommand({
        tiling: {
          group: "a3",
          clip: {
            parts: [
              {
                primitive: { kind: "sphere", radius: 1e-9 },
                combine: "union",
                pose: { offset: [100, 100, 100] },
              },
            ],
          },
        },
        iterationsBudget: 80,
      }),
    );
    scheduler.drain();

    expect(tilingOutcomeEvents(events).at(-1)?.outcome.availability).toBe(
      "active",
    );
    const terminal = progressEvents(events).at(-1)!;
    expect(terminal.iterationsDone).toBe(80);
    expect(terminal.image.every((channel) => channel === 0)).toBe(true);
  });
});
