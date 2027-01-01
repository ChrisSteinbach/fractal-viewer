import {
  DEFAULT_ESTIMATOR_CURVE,
  DEFAULT_ESTIMATOR_MINIMUM_RADIUS,
  DEFAULT_ESTIMATOR_RADIUS,
  DEFAULT_FLAME_EXPOSURE,
  DEFAULT_FLAME_GAMMA,
  DEFAULT_FLAME_ITERATIONS,
  DEFAULT_FLAME_PALETTE,
  DEFAULT_FLAME_SUPERSAMPLE,
  DEFAULT_FLAME_VIBRANCY,
} from "../flame/flame-params";
import {
  decodeLink,
  decodeScene,
  encodeLink,
  encodeScene,
  loadScene,
  saveScene,
} from "./persist";
import type { SceneSnapshot } from "./scene-snapshot";
import { MAX_TRANSFORMS } from "../chaos/chaos-game-prepare";
import {
  DEFAULT_SOLID_AMBIENT,
  DEFAULT_SOLID_ENV_LIGHT,
  DEFAULT_SOLID_FLOOR_EMISSION,
  DEFAULT_SOLID_FLOOR_ENABLED,
  DEFAULT_SOLID_FLOOR_PATTERN,
  DEFAULT_SOLID_FLOOR_TILE_SCALE,
  DEFAULT_SOLID_ITERATIONS,
  DEFAULT_SOLID_LIGHT_AZIMUTH,
  DEFAULT_SOLID_LIGHT_ELEVATION,
  DEFAULT_SOLID_PALETTE,
  DEFAULT_SOLID_RESOLUTION,
  DEFAULT_SOLID_THRESHOLD,
  DEFAULT_SURFACE_COLOR_SPEED,
  DEFAULT_SURFACE_DEPTH_OF_FIELD,
  DEFAULT_SURFACE_ENV_LIGHT,
  MIN_NUM_POINTS,
} from "./state-params";
import { DEFAULT_SURFACE_ANTIALIAS_SAMPLES } from "../surface/surface-sampling";

import { b64url, decodePayload, baseSnapshot } from "./persist.fixture";

// ---------------------------------------------------------------------------
// Round-trip
// ---------------------------------------------------------------------------

describe("links from before the rounded Glass renderer", () => {
  it("loads the old Menger glass block as the plain fractal", () => {
    const plain = baseSnapshot();
    plain.transforms[0].scale = [0.3333, 0.3333, 0.3333];
    const raw = {
      ...decodePayload(encodeScene(plain)),
      ...decodePayload(
        "eyJmaW5pdGVTb2xpZCI6eyJzaGFwZSI6Im1lbmdlciIsImxldmVsIjoyfX0=",
      ),
    };
    const link = "v1=" + b64url(JSON.stringify(raw));
    expect(decodeScene(link)).toEqual(decodeScene(encodeScene(plain)));
  });

  it("loads the old per-map Glass finish as the plain fractal", () => {
    const plain = baseSnapshot();
    const raw = {
      ...decodePayload(encodeScene(plain)),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          optics: { model: "dielectric", ior: 1.65 },
        },
      ],
    };
    const link = "v1=" + b64url(JSON.stringify(raw));
    expect(decodeScene(link)).toEqual(decodeScene(encodeScene(plain)));
  });
});

describe("encodeScene / decodeScene round-trip", () => {
  it("recovers all snapshot fields after encode → decode", () => {
    const s = baseSnapshot();
    const result = decodeScene(encodeScene(s));

    expect(result).not.toBeNull();
    expect(result!.transforms).toHaveLength(1);
    expect(result!.transforms[0].position).toEqual([0, 0, 0]);
    expect(result!.transforms[0].rotation).toEqual([0, 0, 0]);
    expect(result!.transforms[0].scale).toEqual([0.5, 0.5, 0.5]);
    expect(result!.numPoints).toBe(100_000);
    expect(result!.pointSize).toBe(1);
    expect(result!.colorMode).toBe("transform");
    expect(result!.renderStyle).toBe("depthFade");
    expect(result!.showGuides).toBe(true);
    expect(result!.flame).toEqual({
      exposure: DEFAULT_FLAME_EXPOSURE,
      iterations: DEFAULT_FLAME_ITERATIONS,
      gamma: DEFAULT_FLAME_GAMMA,
      vibrancy: DEFAULT_FLAME_VIBRANCY,
      supersample: DEFAULT_FLAME_SUPERSAMPLE,
      estimatorRadius: DEFAULT_ESTIMATOR_RADIUS,
      estimatorMinimumRadius: DEFAULT_ESTIMATOR_MINIMUM_RADIUS,
      estimatorCurve: DEFAULT_ESTIMATOR_CURVE,
      paletteId: DEFAULT_FLAME_PALETTE,
    });
    expect(result!.solid).toEqual({
      resolution: DEFAULT_SOLID_RESOLUTION,
      iterations: DEFAULT_SOLID_ITERATIONS,
      threshold: DEFAULT_SOLID_THRESHOLD,
      lightAzimuth: DEFAULT_SOLID_LIGHT_AZIMUTH,
      lightElevation: DEFAULT_SOLID_LIGHT_ELEVATION,
      ambient: DEFAULT_SOLID_AMBIENT,
      envLight: DEFAULT_SOLID_ENV_LIGHT,
      floorEnabled: DEFAULT_SOLID_FLOOR_ENABLED,
      floorPattern: DEFAULT_SOLID_FLOOR_PATTERN,
      floorTileScale: DEFAULT_SOLID_FLOOR_TILE_SCALE,
      floorEmission: DEFAULT_SOLID_FLOOR_EMISSION,
      paletteId: DEFAULT_SOLID_PALETTE,
    });
    expect(result!.surface).toEqual({
      antialiasSamples: DEFAULT_SURFACE_ANTIALIAS_SAMPLES,
      depthOfField: DEFAULT_SURFACE_DEPTH_OF_FIELD,
      lightAzimuth: DEFAULT_SOLID_LIGHT_AZIMUTH,
      lightElevation: DEFAULT_SOLID_LIGHT_ELEVATION,
      ambient: DEFAULT_SOLID_AMBIENT,
      colorSource: "transform",
      paletteId: DEFAULT_SOLID_PALETTE,
      colorSpeed: DEFAULT_SURFACE_COLOR_SPEED,
      envLight: DEFAULT_SURFACE_ENV_LIGHT,
      floorPattern: "solid",
      floorTileScale: 0.64,
      floorEmission: 0,
    });
  });

  it("round-trips divergent Solid and Surface lighting independently", () => {
    const base = baseSnapshot();
    const result = decodeScene(
      encodeScene({
        ...base,
        solid: {
          ...base.solid,
          lightAzimuth: -45,
          lightElevation: 70,
          ambient: 0.2,
        },
        surface: {
          ...base.surface,
          lightAzimuth: 95,
          lightElevation: 30,
          ambient: 0.65,
          envLight: 0.8,
        },
      }),
    );

    expect(result?.solid).toMatchObject({
      lightAzimuth: -45,
      lightElevation: 70,
      ambient: 0.2,
    });
    expect(result?.surface).toMatchObject({
      lightAzimuth: 95,
      lightElevation: 30,
      ambient: 0.65,
      envLight: 0.8,
    });
  });

  it("reassigns transform ids from the array index, ignoring stored ids", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 99,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
        },
        {
          id: 42,
          position: [1, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
        },
      ],
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.transforms[0].id).toBe(0);
    expect(result!.transforms[1].id).toBe(1);
  });

  it("rounds floats to 4 decimal places in both transforms and pointSize", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [1.23456789, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
        },
      ],
      pointSize: 1.23456789,
    };
    const result = decodeScene(encodeScene(s));
    // 1.23456789 rounds to 1.2346 at 4 dp.
    expect(result!.transforms[0].position[0]).toBeCloseTo(1.2346, 4);
    expect(result!.pointSize).toBeCloseTo(1.2346, 4);
  });

  // history.ts dedupes undo checkpoints by comparing encoded strings with
  // `===` (see its checkpoint/undo), which only holds if encoding a snapshot,
  // decoding it, and re-encoding the result always reproduces the identical
  // string. Exercises every optional field in one snapshot — a transform with
  // weight, shear, variations, and a full w block, plus a finalTransform — so
  // this is pinned for more than just the empty-snapshot case.
  it("re-encodes to the identical string after a decode round-trip", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0.1, 0.2, 0.3],
          rotation: [0.4, 0.5, 0.6],
          scale: [0.7, 0.8, 0.9],
          weight: 2.5,
          shear: [0.1, -0.2, 0.3],
          variations: [
            { type: "spherical", weight: 1 },
            { type: "swirl", weight: 0.4 },
          ],
          w: {
            position: 0.3,
            scale: 0.6,
            rotation: { zw: -0.75 },
            shear: { xw: 0.5 },
          },
        },
      ],
      finalTransform: {
        id: 0,
        position: [0.5, 0, -0.5],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [{ type: "bubble", weight: 0.8 }],
      },
    };
    const once = encodeScene(s);
    const twice = encodeScene(decodeScene(once)!);
    expect(twice).toBe(once);
  });
});

// ---------------------------------------------------------------------------
// Rejection of malformed input
// ---------------------------------------------------------------------------

describe("decodeScene rejects malformed input", () => {
  it("returns null for an empty string", () => {
    expect(decodeScene("")).toBeNull();
  });

  it("returns null for a non-v1 version prefix", () => {
    expect(decodeScene("v2=abc")).toBeNull();
  });

  it("returns null for a bare payload with no version prefix", () => {
    expect(decodeScene(b64url(JSON.stringify(baseSnapshot())))).toBeNull();
  });

  it("returns null for non-base64 garbage after the version prefix", () => {
    expect(decodeScene("v1=!!!")).toBeNull();
  });

  it("returns null for valid base64 that decodes to non-JSON", () => {
    expect(decodeScene("v1=" + b64url("not json at all"))).toBeNull();
  });

  it("returns null for JSON with 0 transforms", () => {
    const raw = { ...baseSnapshot(), transforms: [] };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("returns null when a transform position is not length-3", () => {
    const raw = {
      ...baseSnapshot(),
      transforms: [
        { position: [0, 0], rotation: [0, 0, 0], scale: [0.5, 0.5, 0.5] },
      ],
    };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("returns null for an unknown colorMode", () => {
    const raw = { ...baseSnapshot(), colorMode: "rainbow" };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("returns null for an unknown renderStyle", () => {
    const raw = { ...baseSnapshot(), renderStyle: "plasma" };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("returns null for more than the maximum number of transforms", () => {
    const tooMany = Array.from({ length: MAX_TRANSFORMS + 1 }, () => ({
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [0.5, 0.5, 0.5],
    }));
    const raw = { ...baseSnapshot(), transforms: tooMany };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("returns null when transforms is not an array", () => {
    const raw = { ...baseSnapshot(), transforms: "nope" };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("returns null when a transform entry is not an object", () => {
    const raw = { ...baseSnapshot(), transforms: [42] };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("returns null for a non-finite numPoints", () => {
    const raw = { ...baseSnapshot(), numPoints: "lots" };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("returns null for a non-finite pointSize", () => {
    const raw = { ...baseSnapshot(), pointSize: "big" };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Clamping
// ---------------------------------------------------------------------------

describe("decodeScene clamping", () => {
  it("clamps numPoints above 5 000 000 down to 5 000 000", () => {
    const result = decodeScene(
      encodeScene({ ...baseSnapshot(), numPoints: 10_000_000 }),
    );
    expect(result!.numPoints).toBe(5_000_000);
  });

  it("clamps numPoints below 0 up to 0", () => {
    const result = decodeScene(
      encodeScene({ ...baseSnapshot(), numPoints: -100 }),
    );
    expect(result!.numPoints).toBe(0);
  });

  it("clamps pointSize above 4 down to 4", () => {
    const result = decodeScene(
      encodeScene({ ...baseSnapshot(), pointSize: 10 }),
    );
    expect(result!.pointSize).toBe(4);
  });

  it("clamps pointSize below 0.25 up to 0.25", () => {
    const result = decodeScene(
      encodeScene({ ...baseSnapshot(), pointSize: 0.1 }),
    );
    expect(result!.pointSize).toBe(0.25);
  });

  // The decode boundary is deliberately WIDER than the UI slider: a crafted
  // payload may carry a count below MIN_NUM_POINTS (the slider's floor), and
  // it must survive decode unchanged rather than being snapped up — the
  // same way an off-detent flame iteration count survives. Only < 0 clamps (to
  // 0) and > 5M clamps (to 5M), pinned by the two tests above.
  it("keeps a numPoints below the UI slider floor unchanged", () => {
    expect(500).toBeLessThan(MIN_NUM_POINTS);
    const result = decodeScene(
      encodeScene({ ...baseSnapshot(), numPoints: 500 }),
    );
    expect(result!.numPoints).toBe(500);
  });
});

// ---------------------------------------------------------------------------
// loadScene — source priority and fallback
// ---------------------------------------------------------------------------

describe("loadScene", () => {
  it("prefers the URL hash over localStorage", () => {
    const hashSnapshot = { ...baseSnapshot(), colorMode: "height" as const };
    const storageSnapshot = { ...baseSnapshot(), colorMode: "radius" as const };
    const storage = {
      getItem: vi.fn().mockReturnValue(encodeScene(storageSnapshot)),
      setItem: vi.fn(),
    };

    const result = loadScene({
      location: { hash: "#" + encodeScene(hashSnapshot) },
      storage,
    });

    expect(result?.scene.colorMode).toBe("height");
    expect(result?.fromAddress).toBe(true);
    // Storage should not have been consulted when the hash was valid.
    expect(storage.getItem).not.toHaveBeenCalled();
  });

  it("falls back to localStorage when the hash is absent", () => {
    const storage = {
      getItem: vi.fn().mockReturnValue(encodeScene(baseSnapshot())),
      setItem: vi.fn(),
    };

    const result = loadScene({ location: { hash: "" }, storage });

    expect(result?.scene.colorMode).toBe("transform");
    expect(result?.fromAddress).toBe(false);
    expect(storage.getItem).toHaveBeenCalledWith("fractal-viewer:scene");
  });

  it("falls back to localStorage when the hash holds an invalid scene", () => {
    const storage = {
      getItem: vi.fn().mockReturnValue(encodeScene(baseSnapshot())),
      setItem: vi.fn(),
    };

    const result = loadScene({ location: { hash: "#v1=invalid!!!" }, storage });

    expect(result?.scene.colorMode).toBe("transform");
  });

  it("returns null when both the hash and localStorage have nothing", () => {
    const storage = {
      getItem: vi.fn().mockReturnValue(null),
      setItem: vi.fn(),
    };

    const result = loadScene({ location: { hash: "" }, storage });

    expect(result).toBeNull();
  });

  it("opens in the renderer the address asks for", () => {
    const link = encodeLink({ scene: baseSnapshot(), renderMode: "surface" });

    const result = loadScene({
      location: { hash: "#" + link },
      storage: { getItem: () => null, setItem: vi.fn() },
    });

    expect(result?.renderMode).toBe("surface");
  });

  it("opens the browser's own last scene in Points", () => {
    const link = encodeLink({ scene: baseSnapshot(), renderMode: "surface" });

    const result = loadScene({
      location: { hash: "" },
      storage: { getItem: () => link, setItem: vi.fn() },
    });

    expect(result?.renderMode).toBe("points");
  });
});

// ---------------------------------------------------------------------------
// Links — a scene plus the renderer its sender asks for
// ---------------------------------------------------------------------------

describe("encodeLink / decodeLink", () => {
  const RENDERERS = ["flame", "solid", "surface", "glass"] as const;

  it.each(RENDERERS)("carries a request for %s and the whole scene", (mode) => {
    const scene = baseSnapshot();

    const link = decodeLink(encodeLink({ scene, renderMode: mode }));

    expect(link?.renderMode).toBe(mode);
    expect(link && encodeScene(link.scene)).toBe(encodeScene(scene));
  });

  it("is the plain scene, byte for byte, when it asks for Points", () => {
    const scene = baseSnapshot();

    expect(encodeLink({ scene, renderMode: "points" })).toBe(
      encodeScene(scene),
    );
  });

  it.each(RENDERERS)(
    "still opens as the same scene in versions that never heard of %s requests",
    (mode) => {
      const scene = baseSnapshot();

      const result = decodeScene(encodeLink({ scene, renderMode: mode }));

      expect(result && encodeScene(result)).toBe(encodeScene(scene));
    },
  );

  it("opens a link from before renderers could be asked for in Points", () => {
    expect(decodeLink(encodeScene(baseSnapshot()))?.renderMode).toBe("points");
  });

  it.each(["points", "wireframe", "", 3, null, ["surface"], { mode: "flame" }])(
    "opens in Points when the request is not one it knows (%j)",
    (openIn) => {
      const payload = { ...baseSnapshot(), openIn };

      const link = decodeLink("v1=" + b64url(JSON.stringify(payload)));

      expect(link?.renderMode).toBe("points");
    },
  );

  it.each(["", "v1=", "v1=invalid!!!", "v1=" + "bnVsbA", "v2=e30"])(
    "is null for what is no scene (%j)",
    (raw) => {
      expect(decodeLink(raw)).toBeNull();
    },
  );
});

// ---------------------------------------------------------------------------
// saveScene — history + storage writes (history is injectable via
// PersistDeps, mirroring location/storage)
// ---------------------------------------------------------------------------

describe("saveScene", () => {
  it("writes the encoded scene to storage under the module's key", () => {
    const setItem = vi.fn();
    const storage = { getItem: () => null, setItem };
    const history = { replaceState: vi.fn() };
    const s = baseSnapshot();

    saveScene({ scene: s, renderMode: "points" }, { history, storage });

    expect(setItem).toHaveBeenCalledWith(
      "fractal-viewer:scene",
      encodeScene(s),
    );
  });

  it("calls history.replaceState with '#' + encoded", () => {
    const replaceState = vi.fn();
    const history = { replaceState };
    const storage = { getItem: () => null, setItem: vi.fn() };
    const s = baseSnapshot();

    saveScene({ scene: s, renderMode: "points" }, { history, storage });

    expect(replaceState).toHaveBeenCalledWith(null, "", "#" + encodeScene(s));
  });

  it("goes on asking for a renderer in the address, never in storage", () => {
    const setItem = vi.fn();
    const replaceState = vi.fn();
    const link = { scene: baseSnapshot(), renderMode: "glass" as const };

    saveScene(link, {
      history: { replaceState },
      storage: { getItem: () => null, setItem },
    });

    expect(replaceState).toHaveBeenCalledWith(null, "", "#" + encodeLink(link));
    expect(setItem).toHaveBeenCalledWith(
      "fractal-viewer:scene",
      encodeScene(link.scene),
    );
  });

  it("keeps Evolution workspace metadata out of autosave and shared scene payloads", () => {
    const sessionAugmentedScene = {
      ...baseSnapshot(),
      lineage: { nodes: ["lineage-0", "lineage-1"] },
      profile: { algorithm: "crossover-v1" },
      geneticParents: [{ kind: "lineage", nodeId: "lineage-0" }],
      topologyToken: "session-only-topology",
      topologySlotKeys: ["session-only-slot"],
    };
    const encoded = encodeScene(sessionAugmentedScene);
    const payload = decodePayload(encoded);
    const setItem = vi.fn();
    const replaceState = vi.fn();

    saveScene(
      { scene: sessionAugmentedScene, renderMode: "points" },
      {
        history: { replaceState },
        storage: { getItem: () => null, setItem },
      },
    );

    for (const field of [
      "lineage",
      "profile",
      "geneticParents",
      "topologyToken",
      "topologySlotKeys",
    ]) {
      expect(payload).not.toHaveProperty(field);
    }
    expect(setItem).toHaveBeenCalledWith("fractal-viewer:scene", encoded);
    expect(replaceState).toHaveBeenCalledWith(null, "", `#${encoded}`);
    expect(decodeScene(encoded)).not.toMatchObject({
      lineage: expect.anything(),
    });
  });

  it("swallows a throwing replaceState and still writes storage", () => {
    const setItem = vi.fn();
    const storage = { getItem: () => null, setItem };
    const history = {
      replaceState: () => {
        throw new Error("SecurityError");
      },
    };

    const link = { scene: baseSnapshot(), renderMode: "points" as const };
    expect(() => saveScene(link, { history, storage })).not.toThrow();
    expect(setItem).toHaveBeenCalled();
  });

  it("swallows a throwing setItem without throwing", () => {
    const history = { replaceState: vi.fn() };
    const storage = {
      getItem: () => null,
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };

    const link = { scene: baseSnapshot(), renderMode: "points" as const };
    expect(() => saveScene(link, { history, storage })).not.toThrow();
  });
});
