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
  MAX_ESTIMATOR_CURVE,
  MAX_ESTIMATOR_RADIUS,
  MAX_FLAME_EXPOSURE,
  MAX_FLAME_GAMMA,
  MAX_FLAME_ITERATIONS,
  MAX_FLAME_SUPERSAMPLE,
  MIN_ESTIMATOR_MINIMUM_RADIUS,
  MIN_FLAME_EXPOSURE,
  MIN_FLAME_ITERATIONS,
  MIN_FLAME_VIBRANCY,
} from "../flame/flame-params";
import { decodeScene, encodeScene } from "./persist";
import { fromSnapshot, toSnapshot } from "./scene-snapshot";
import type { SceneSnapshot } from "./scene-snapshot";
import { VOXEL_RESOLUTION_STEP } from "../solid/voxel";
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
  MAX_SOLID_LIGHT_AZIMUTH,
  MAX_SOLID_LIGHT_ELEVATION,
  MAX_SOLID_RESOLUTION,
  MAX_SOLID_THRESHOLD,
  MAX_SURFACE_COLOR_SPEED,
  MIN_SOLID_AMBIENT,
  MIN_SOLID_ITERATIONS,
  MIN_SOLID_RESOLUTION,
  PARAM,
} from "./state-params";
import { DEFAULT_SURFACE_ANTIALIAS_SAMPLES } from "../surface/surface-sampling";
import { initialState } from "./state-initial";
import type { AppState } from "./state-model";

import { b64url, decodePayload, baseSnapshot } from "./persist.fixture";

// ---------------------------------------------------------------------------
// Flame render params — same "absent defaults quietly, malformed rejects"
// contract as finalTransform/weight/shear
// ---------------------------------------------------------------------------

describe("decodeScene flame params", () => {
  it("round-trips a non-default exposure and iteration budget", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      flame: {
        ...baseSnapshot().flame,
        exposure: 2.25,
        iterations: 42_000_000,
      },
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.flame.exposure).toBeCloseTo(2.25, 4);
    expect(result!.flame.iterations).toBe(42_000_000);
  });

  it("defaults quietly when the flame block is absent entirely", () => {
    // A hand-built payload with no `flame` key at all.
    const raw = {
      transforms: baseSnapshot().transforms,
      numPoints: 100_000,
      pointSize: 1,
      colorMode: "transform",
      renderStyle: "depthFade",
      showGuides: true,
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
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
  });

  it("returns null when flame is present but not an object", () => {
    const raw = { ...baseSnapshot(), flame: "bright" };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("returns null when flame is present but exposure is non-finite", () => {
    const raw = {
      ...baseSnapshot(),
      flame: { exposure: "lots", iterations: 20_000_000 },
    };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("returns null when flame is present but iterations is non-finite", () => {
    const raw = {
      ...baseSnapshot(),
      flame: { exposure: 1, iterations: "lots" },
    };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("clamps an out-of-range exposure into the allowed band", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      flame: {
        ...baseSnapshot().flame,
        exposure: 999,
        iterations: DEFAULT_FLAME_ITERATIONS,
      },
    };
    expect(decodeScene(encodeScene(s))!.flame.exposure).toBe(
      MAX_FLAME_EXPOSURE,
    );
  });

  it("clamps an out-of-range iteration budget into the allowed band", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      flame: { ...baseSnapshot().flame, exposure: 1, iterations: 1 },
    };
    expect(decodeScene(encodeScene(s))!.flame.iterations).toBe(
      MIN_FLAME_ITERATIONS,
    );
  });

  it("never rejects the scene for an exposure at the extreme but finite ends", () => {
    const raw = {
      ...baseSnapshot(),
      flame: { exposure: -1e9, iterations: 1e12 },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.flame.exposure).toBe(MIN_FLAME_EXPOSURE);
    expect(result!.flame.iterations).toBe(MAX_FLAME_ITERATIONS);
  });

  it("round-trips a non-default gamma, vibrancy, and supersample", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      flame: {
        ...baseSnapshot().flame,
        gamma: 3.5,
        vibrancy: 0.6,
        supersample: 3,
      },
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.flame.gamma).toBeCloseTo(3.5, 4);
    expect(result!.flame.vibrancy).toBeCloseTo(0.6, 4);
    expect(result!.flame.supersample).toBe(3);
  });

  it("round-trips a flame highlightPower", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      flame: { ...baseSnapshot().flame, highlightPower: 1 },
    };
    expect(decodeScene(encodeScene(s))!.flame.highlightPower).toBe(1);
  });

  it("keeps an absent highlightPower out of the encoded link", () => {
    const encoded = encodeScene(baseSnapshot());
    expect(decodeScene(encoded)!.flame).not.toHaveProperty("highlightPower");
    expect(encoded).toBe(encodeScene(decodeScene(encoded)!));
  });

  it("decodes a negative highlightPower as absent (flam3's off value)", () => {
    const raw = {
      ...baseSnapshot(),
      flame: { ...baseSnapshot().flame, highlightPower: -1 },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.flame).not.toHaveProperty("highlightPower");
  });

  it("returns null when highlightPower is present but non-finite", () => {
    const raw = {
      ...baseSnapshot(),
      flame: { ...baseSnapshot().flame, highlightPower: "hot" },
    };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("defaults gamma/vibrancy/supersample when the flame block omits them", () => {
    // A hand-built flame block carrying only exposure/iterations.
    const raw = {
      ...baseSnapshot(),
      flame: { exposure: 1.5, iterations: 30_000_000 },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.flame.exposure).toBeCloseTo(1.5, 4);
    expect(result!.flame.iterations).toBe(30_000_000);
    expect(result!.flame.gamma).toBe(DEFAULT_FLAME_GAMMA);
    expect(result!.flame.vibrancy).toBe(DEFAULT_FLAME_VIBRANCY);
    expect(result!.flame.supersample).toBe(DEFAULT_FLAME_SUPERSAMPLE);
  });

  it("returns null when gamma is present but non-finite", () => {
    const raw = {
      ...baseSnapshot(),
      flame: { ...baseSnapshot().flame, gamma: "bright" },
    };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("returns null when vibrancy is present but non-finite", () => {
    const raw = {
      ...baseSnapshot(),
      flame: { ...baseSnapshot().flame, vibrancy: "lots" },
    };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("returns null when supersample is present but non-finite", () => {
    const raw = {
      ...baseSnapshot(),
      flame: { ...baseSnapshot().flame, supersample: "big" },
    };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("clamps an out-of-range gamma and vibrancy into their allowed bands", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      flame: { ...baseSnapshot().flame, gamma: 999, vibrancy: -5 },
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.flame.gamma).toBe(MAX_FLAME_GAMMA);
    expect(result!.flame.vibrancy).toBe(MIN_FLAME_VIBRANCY);
  });

  it("clamps an out-of-range supersample into its allowed band", () => {
    const raw = {
      ...baseSnapshot(),
      flame: { ...baseSnapshot().flame, supersample: 99 },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.flame.supersample).toBe(MAX_FLAME_SUPERSAMPLE);
  });

  it("rounds a fractional supersample to the nearest integer", () => {
    const raw = {
      ...baseSnapshot(),
      flame: { ...baseSnapshot().flame, supersample: 2.6 },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.flame.supersample).toBe(3);
  });

  it("round-trips non-default estimator params", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      flame: {
        ...baseSnapshot().flame,
        estimatorRadius: 9,
        estimatorMinimumRadius: 1.5,
        estimatorCurve: 1.2,
      },
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.flame.estimatorRadius).toBeCloseTo(9, 4);
    expect(result!.flame.estimatorMinimumRadius).toBeCloseTo(1.5, 4);
    expect(result!.flame.estimatorCurve).toBeCloseTo(1.2, 4);
  });

  it("defaults estimator params when the flame block omits them", () => {
    // A hand-built flame block carrying only exposure/iterations/gamma/
    // vibrancy/supersample.
    const raw = {
      ...baseSnapshot(),
      flame: {
        exposure: 1.5,
        iterations: 30_000_000,
        gamma: 3,
        vibrancy: 0.5,
        supersample: 2,
      },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.flame.estimatorRadius).toBe(DEFAULT_ESTIMATOR_RADIUS);
    expect(result!.flame.estimatorMinimumRadius).toBe(
      DEFAULT_ESTIMATOR_MINIMUM_RADIUS,
    );
    expect(result!.flame.estimatorCurve).toBe(DEFAULT_ESTIMATOR_CURVE);
  });

  it("returns null when estimatorRadius is present but non-finite", () => {
    const raw = {
      ...baseSnapshot(),
      flame: { ...baseSnapshot().flame, estimatorRadius: "wide" },
    };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("returns null when estimatorMinimumRadius is present but non-finite", () => {
    const raw = {
      ...baseSnapshot(),
      flame: { ...baseSnapshot().flame, estimatorMinimumRadius: "sharp" },
    };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("returns null when estimatorCurve is present but non-finite", () => {
    const raw = {
      ...baseSnapshot(),
      flame: { ...baseSnapshot().flame, estimatorCurve: "steep" },
    };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("clamps out-of-range estimator params into their allowed bands", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      flame: {
        ...baseSnapshot().flame,
        estimatorRadius: 999,
        estimatorMinimumRadius: -5,
        estimatorCurve: 999,
      },
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.flame.estimatorRadius).toBe(MAX_ESTIMATOR_RADIUS);
    expect(result!.flame.estimatorMinimumRadius).toBe(
      MIN_ESTIMATOR_MINIMUM_RADIUS,
    );
    expect(result!.flame.estimatorCurve).toBe(MAX_ESTIMATOR_CURVE);
  });

  it("round-trips a non-default paletteId", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      flame: { ...baseSnapshot().flame, paletteId: "spectrum" },
    };
    expect(decodeScene(encodeScene(s))!.flame.paletteId).toBe("spectrum");
  });

  it("falls back to the default for an unknown paletteId instead of rejecting the scene", () => {
    // Unlike every other flame field, an unknown palette does NOT nuke the
    // whole scene — a link carrying a palette this build doesn't know still
    // restores, just with the default coloring.
    const raw = {
      ...baseSnapshot(),
      flame: { ...baseSnapshot().flame, paletteId: "chartreuse" },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.flame.paletteId).toBe(DEFAULT_FLAME_PALETTE);
  });

  it("defaults paletteId when the flame block omits it", () => {
    // A flame block carrying every field except paletteId.
    const raw = {
      ...baseSnapshot(),
      flame: {
        exposure: 1.5,
        iterations: 30_000_000,
        gamma: 3,
        vibrancy: 0.5,
        supersample: 2,
      },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.flame.paletteId).toBe(DEFAULT_FLAME_PALETTE);
  });
});

// ---------------------------------------------------------------------------
// Solid render params (same "absent defaults quietly, malformed
// rejects" contract as the flame block above)
// ---------------------------------------------------------------------------

describe("decodeScene solid params", () => {
  it("round-trips a fully customized solid block", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      solid: {
        resolution: 224,
        iterations: 42_000_000,
        threshold: 0.6,
        lightAzimuth: -45,
        lightElevation: 70,
        ambient: 0.5,
        envLight: 0.7,
        floorEnabled: true,
        floorPattern: "checker",
        floorTileScale: 1.2,
        floorEmission: 1.5,
        paletteId: "spectrum",
      },
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.solid).toEqual({
      resolution: 224,
      iterations: 42_000_000,
      threshold: 0.6,
      lightAzimuth: -45,
      lightElevation: 70,
      ambient: 0.5,
      envLight: 0.7,
      floorEnabled: true,
      floorPattern: "checker",
      floorTileScale: 1.2,
      floorEmission: 1.5,
      paletteId: "spectrum",
    });
  });

  it("defaults quietly when the solid block is absent entirely", () => {
    // A hand-built payload with no `solid` key at all.
    const raw = {
      transforms: baseSnapshot().transforms,
      numPoints: 100_000,
      pointSize: 1,
      colorMode: "transform",
      renderStyle: "depthFade",
      showGuides: true,
      flame: baseSnapshot().flame,
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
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
  });

  it("decodes a legacy Solid block with no presentation fields to compatibility defaults", () => {
    const raw = {
      ...baseSnapshot(),
      solid: {
        resolution: 224,
        iterations: 42_000_000,
        threshold: 0.6,
        lightAzimuth: -45,
        lightElevation: 70,
        ambient: 0.5,
        paletteId: "aurora",
      },
    };

    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))!.solid).toEqual({
      ...raw.solid,
      envLight: DEFAULT_SOLID_ENV_LIGHT,
      floorEnabled: DEFAULT_SOLID_FLOOR_ENABLED,
      floorPattern: DEFAULT_SOLID_FLOOR_PATTERN,
      floorTileScale: DEFAULT_SOLID_FLOOR_TILE_SCALE,
      floorEmission: DEFAULT_SOLID_FLOOR_EMISSION,
    });
  });

  it("quietly defaults malformed Solid floor bool and enum fields", () => {
    const raw = {
      ...baseSnapshot(),
      solid: {
        ...baseSnapshot().solid,
        floorEnabled: "yes",
        floorPattern: "stripes",
      },
    };
    const solid = decodeScene("v1=" + b64url(JSON.stringify(raw)))!.solid;

    expect(solid.floorEnabled).toBe(DEFAULT_SOLID_FLOOR_ENABLED);
    expect(solid.floorPattern).toBe(DEFAULT_SOLID_FLOOR_PATTERN);
  });

  it("coerces, clamps, and rejects Solid presentation numerics like the existing block", () => {
    const raw = {
      ...baseSnapshot(),
      solid: {
        ...baseSnapshot().solid,
        envLight: "0.8",
        floorTileScale: -99,
        floorEmission: 99,
      },
    };
    const solid = decodeScene("v1=" + b64url(JSON.stringify(raw)))!.solid;
    expect(solid.envLight).toBe(0.8);
    expect(solid.floorTileScale).toBe(PARAM.solidFloorTileScale.min);
    expect(solid.floorEmission).toBe(PARAM.solidFloorEmission.max);

    raw.solid.envLight = "bright";
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("returns null when solid is present but not an object", () => {
    const raw = { ...baseSnapshot(), solid: "bright" };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("returns null when threshold is present but non-finite", () => {
    const raw = {
      ...baseSnapshot(),
      solid: { ...baseSnapshot().solid, threshold: "x" },
    };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("returns null when iterations is present but non-finite", () => {
    const raw = {
      ...baseSnapshot(),
      solid: { ...baseSnapshot().solid, iterations: "lots" },
    };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("clamps an out-of-range threshold and ambient into their allowed bands", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      solid: { ...baseSnapshot().solid, threshold: 999, ambient: -5 },
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.solid.threshold).toBe(MAX_SOLID_THRESHOLD);
    expect(result!.solid.ambient).toBe(MIN_SOLID_AMBIENT);
  });

  it("clamps an out-of-range iteration budget into the allowed band", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      solid: { ...baseSnapshot().solid, iterations: 1 },
    };
    expect(decodeScene(encodeScene(s))!.solid.iterations).toBe(
      MIN_SOLID_ITERATIONS,
    );
  });

  it("snaps an off-step resolution to the nearest multiple of the voxel step", () => {
    const raw = {
      ...baseSnapshot(),
      solid: { ...baseSnapshot().solid, resolution: 100 },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.solid.resolution % VOXEL_RESOLUTION_STEP).toBe(0);
    expect(result!.solid.resolution).toBe(96);
  });

  it("clamps resolution above the maximum down to the max", () => {
    const raw = {
      ...baseSnapshot(),
      solid: { ...baseSnapshot().solid, resolution: 9999 },
    };
    expect(
      decodeScene("v1=" + b64url(JSON.stringify(raw)))!.solid.resolution,
    ).toBe(MAX_SOLID_RESOLUTION);
  });

  it("round-trips the full 512 resolution ceiling", () => {
    // 512 is within MAX_SOLID_RESOLUTION, so it survives decode unclamped.
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      solid: { ...baseSnapshot().solid, resolution: 512 },
    };
    expect(decodeScene(encodeScene(s))!.solid.resolution).toBe(512);
  });

  it("clamps resolution below the minimum up to the min", () => {
    const raw = {
      ...baseSnapshot(),
      solid: { ...baseSnapshot().solid, resolution: 1 },
    };
    expect(
      decodeScene("v1=" + b64url(JSON.stringify(raw)))!.solid.resolution,
    ).toBe(MIN_SOLID_RESOLUTION);
  });

  it("round-trips a non-default paletteId", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      solid: { ...baseSnapshot().solid, paletteId: "spectrum" },
    };
    expect(decodeScene(encodeScene(s))!.solid.paletteId).toBe("spectrum");
  });

  it("falls back to the default for an unknown paletteId instead of rejecting the scene", () => {
    // Unlike every other solid field, an unknown palette does NOT nuke the
    // whole scene — mirrors flame.paletteId's fallback behavior.
    const raw = {
      ...baseSnapshot(),
      solid: { ...baseSnapshot().solid, paletteId: "chartreuse" },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.solid.paletteId).toBe(DEFAULT_SOLID_PALETTE);
  });

  it("defaults paletteId when the solid block omits it", () => {
    // A solid block carrying every field except paletteId.
    const raw = {
      ...baseSnapshot(),
      solid: {
        resolution: 192,
        iterations: 30_000_000,
        threshold: 0.4,
        lightAzimuth: 100,
        lightElevation: 60,
        ambient: 0.3,
      },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.solid.paletteId).toBe(DEFAULT_SOLID_PALETTE);
  });
});

// ---------------------------------------------------------------------------
// Surface render params (same "absent defaults quietly, malformed
// numeric field rejects" contract as the flame/solid blocks above; unlike
// those numeric fields, `colorSource` is a QUIET-fallback enum, like
// symmetry.plane, not a reject-the-scene field)
// ---------------------------------------------------------------------------

describe("decodeScene surface params", () => {
  it("round-trips a fully customized surface block", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      surface: {
        antialiasSamples: 16,
        depthOfField: true,
        lightAzimuth: -45,
        lightElevation: 70,
        ambient: 0.5,
        colorSource: "radius",
        paletteId: "spectrum",
        colorSpeed: 0.8,
        envLight: 0.6,
        floorPattern: "checker",
        floorTileScale: 0.8,
        floorEmission: 1.5,
      },
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.surface).toEqual({
      antialiasSamples: 16,
      depthOfField: true,
      lightAzimuth: -45,
      lightElevation: 70,
      ambient: 0.5,
      colorSource: "radius",
      paletteId: "spectrum",
      colorSpeed: 0.8,
      envLight: 0.6,
      floorPattern: "checker",
      floorTileScale: 0.8,
      floorEmission: 1.5,
    });
  });

  it("defaults quietly when the surface block is absent entirely", () => {
    // A hand-built payload with no `surface` key at all.
    const raw = {
      transforms: baseSnapshot().transforms,
      numPoints: 100_000,
      pointSize: 1,
      colorMode: "transform",
      renderStyle: "depthFade",
      showGuides: true,
      flame: baseSnapshot().flame,
      solid: baseSnapshot().solid,
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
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

  it("defaults a legacy surface block that omits antialiasSamples to 8", () => {
    const base = baseSnapshot().surface;
    const raw = {
      ...baseSnapshot(),
      surface: {
        lightAzimuth: base.lightAzimuth,
        lightElevation: base.lightElevation,
        ambient: base.ambient,
        colorSource: base.colorSource,
        paletteId: base.paletteId,
        colorSpeed: base.colorSpeed,
        envLight: base.envLight,
        floorPattern: base.floorPattern,
        floorTileScale: base.floorTileScale,
        floorEmission: base.floorEmission,
      },
    };

    expect(
      decodeScene("v1=" + b64url(JSON.stringify(raw)))!.surface
        .antialiasSamples,
    ).toBe(DEFAULT_SURFACE_ANTIALIAS_SAMPLES);
  });

  it("defaults a legacy surface block that omits depthOfField to off", () => {
    const { depthOfField: _depthOfField, ...legacySurface } =
      baseSnapshot().surface;
    const raw = { ...baseSnapshot(), surface: legacySurface };

    expect(
      decodeScene("v1=" + b64url(JSON.stringify(raw)))!.surface.depthOfField,
    ).toBe(DEFAULT_SURFACE_DEPTH_OF_FIELD);
  });

  it("quietly defaults malformed depthOfField to off", () => {
    const raw = {
      ...baseSnapshot(),
      surface: { ...baseSnapshot().surface, depthOfField: "yes" },
    };

    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.surface.depthOfField).toBe(DEFAULT_SURFACE_DEPTH_OF_FIELD);
  });

  it("omits default-off depthOfField from the wire and writes enabled explicitly", () => {
    const defaultPayload = decodePayload(encodeScene(baseSnapshot()));
    expect(
      "depthOfField" in (defaultPayload.surface as Record<string, unknown>),
    ).toBe(false);

    const enabled = baseSnapshot();
    enabled.surface = { ...enabled.surface, depthOfField: true };
    const enabledPayload = decodePayload(encodeScene(enabled));
    expect(
      (enabledPayload.surface as Record<string, unknown>).depthOfField,
    ).toBe(true);
  });

  it("snaps a finite off-detent antialias sample count to the nearest supported choice", () => {
    const raw = {
      ...baseSnapshot(),
      surface: { ...baseSnapshot().surface, antialiasSamples: 7 },
    };

    expect(
      decodeScene("v1=" + b64url(JSON.stringify(raw)))!.surface
        .antialiasSamples,
    ).toBe(8);
  });

  it("rejects a non-finite antialias sample count", () => {
    const raw = {
      ...baseSnapshot(),
      surface: { ...baseSnapshot().surface, antialiasSamples: "many" },
    };

    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("returns null when surface is present but not an object", () => {
    const raw = { ...baseSnapshot(), surface: "bright" };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("returns null when lightAzimuth is present but non-finite", () => {
    const raw = {
      ...baseSnapshot(),
      surface: { ...baseSnapshot().surface, lightAzimuth: "x" },
    };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("returns null when ambient is present but non-finite", () => {
    const raw = {
      ...baseSnapshot(),
      surface: { ...baseSnapshot().surface, ambient: "murky" },
    };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("clamps out-of-range lightAzimuth/lightElevation/ambient into their allowed bands", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      surface: {
        ...baseSnapshot().surface,
        lightAzimuth: 999,
        lightElevation: 999,
        ambient: -5,
      },
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.surface.lightAzimuth).toBe(MAX_SOLID_LIGHT_AZIMUTH);
    expect(result!.surface.lightElevation).toBe(MAX_SOLID_LIGHT_ELEVATION);
    expect(result!.surface.ambient).toBe(MIN_SOLID_AMBIENT);
  });

  it("clamps an out-of-range colorSpeed into its allowed band", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      surface: { ...baseSnapshot().surface, colorSpeed: 7 },
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.surface.colorSpeed).toBe(MAX_SURFACE_COLOR_SPEED);
  });

  it("round-trips a non-default colorSource", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      surface: { ...baseSnapshot().surface, colorSource: "height" },
    };
    expect(decodeScene(encodeScene(s))!.surface.colorSource).toBe("height");
  });

  it('round-trips the "rings" colorSource', () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      surface: { ...baseSnapshot().surface, colorSource: "rings" },
    };
    expect(decodeScene(encodeScene(s))!.surface.colorSource).toBe("rings");
  });

  it('round-trips the "sheets" colorSource', () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      surface: { ...baseSnapshot().surface, colorSource: "sheets" },
    };
    expect(decodeScene(encodeScene(s))!.surface.colorSource).toBe("sheets");
  });

  it('falls back to "transform" for an unrecognized colorSource instead of rejecting the scene', () => {
    const raw = {
      ...baseSnapshot(),
      surface: { ...baseSnapshot().surface, colorSource: "psychedelic" },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.surface.colorSource).toBe("transform");
  });

  it("defaults colorSource when the surface block omits it", () => {
    const raw = {
      ...baseSnapshot(),
      surface: {
        lightAzimuth: 100,
        lightElevation: 60,
        ambient: 0.3,
        paletteId: "spectrum",
      },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.surface.colorSource).toBe("transform");
  });

  it("round-trips a non-default paletteId", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      surface: { ...baseSnapshot().surface, paletteId: "aurora" },
    };
    expect(decodeScene(encodeScene(s))!.surface.paletteId).toBe("aurora");
  });

  it("falls back to the default for an unknown paletteId instead of rejecting the scene", () => {
    // Unlike lightAzimuth/lightElevation/ambient, an unknown palette does
    // NOT nuke the whole scene — mirrors flame.paletteId/solid.paletteId's
    // fallback behavior.
    const raw = {
      ...baseSnapshot(),
      surface: { ...baseSnapshot().surface, paletteId: "chartreuse" },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.surface.paletteId).toBe(DEFAULT_SOLID_PALETTE);
  });

  it("defaults paletteId when the surface block omits it", () => {
    // A surface block carrying every field except paletteId.
    const raw = {
      ...baseSnapshot(),
      surface: {
        lightAzimuth: 100,
        lightElevation: 60,
        ambient: 0.3,
        colorSource: "radius",
      },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.surface.paletteId).toBe(DEFAULT_SOLID_PALETTE);
  });

  it("defaults colorSpeed when the surface block omits it", () => {
    // A surface block carrying every field except colorSpeed.
    const raw = {
      ...baseSnapshot(),
      surface: {
        lightAzimuth: 100,
        lightElevation: 60,
        ambient: 0.3,
        colorSource: "radius",
        paletteId: "spectrum",
      },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.surface.colorSpeed).toBe(DEFAULT_SURFACE_COLOR_SPEED);
  });
});

// ---------------------------------------------------------------------------
// Ground plane — persisted alongside the balloon pair the
// identical way: optional on SceneSnapshot, always written by
// toSnapshot/encodeScene, quiet-drop on decode (no clamping — a plain
// boolean, not a PARAM-backed numeric like balloonRadius), with
// fromSnapshot supplying the real default (`false`).
// ---------------------------------------------------------------------------

describe("decodeScene ground plane", () => {
  it.each([
    [false, false],
    [false, true],
    [true, false],
    [true, true],
  ] as const)(
    "round-trips Balloon=%s and Floor=%s as independent flags",
    (balloonEcho, groundPlane) => {
      const result = decodeScene(
        encodeScene({
          ...baseSnapshot(),
          balloonEcho,
          groundPlane,
        }),
      );
      expect(result!.balloonEcho).toBe(balloonEcho);
      expect(result!.groundPlane).toBe(groundPlane);
    },
  );

  it("round-trips groundPlane true", () => {
    const s: SceneSnapshot = { ...baseSnapshot(), groundPlane: true };
    const result = decodeScene(encodeScene(s));
    expect(result!.groundPlane).toBe(true);
  });

  it("round-trips groundPlane false", () => {
    const s: SceneSnapshot = { ...baseSnapshot(), groundPlane: false };
    const result = decodeScene(encodeScene(s));
    expect(result!.groundPlane).toBe(false);
  });

  it("keeps decoding a scene with no groundPlane field at all as a valid, non-null scene", () => {
    // A hand-built payload with no groundPlane key — what every link
    // predating the ground plane looks like.
    const raw = {
      transforms: baseSnapshot().transforms,
      numPoints: 100_000,
      pointSize: 1,
      colorMode: "transform",
      renderStyle: "depthFade",
      showGuides: true,
      flame: baseSnapshot().flame,
      solid: baseSnapshot().solid,
      symmetry: baseSnapshot().symmetry,
      glowBrightness: baseSnapshot().glowBrightness,
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.groundPlane).toBeUndefined();
  });

  it("drops groundPlane when it is not a real boolean", () => {
    // Unlike showGuides/fourDDepthFade, groundPlane does NOT coerce with
    // Boolean(x) — a truthy non-boolean must not silently turn it on.
    const raw = { ...baseSnapshot(), groundPlane: "true" };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.groundPlane).toBeUndefined();
  });

  it("does not reject the whole scene over a malformed groundPlane", () => {
    const raw = { ...baseSnapshot(), groundPlane: 42 };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.transforms).toHaveLength(1);
    expect(result!.groundPlane).toBeUndefined();
  });
});

describe("toSnapshot / fromSnapshot ground plane", () => {
  it("toSnapshot carries groundPlane", () => {
    const state: AppState = { ...initialState(true), groundPlane: true };
    expect(toSnapshot(state).groundPlane).toBe(true);
  });

  it("fromSnapshot defaults groundPlane to false when the snapshot lacks it", () => {
    // baseSnapshot() carries no groundPlane key at all — what a snapshot
    // predating the ground plane (or a decode of one) looks like.
    const base: AppState = { ...initialState(true), groundPlane: true };
    const result = fromSnapshot(baseSnapshot(), base);
    expect(result.groundPlane).toBe(false);
  });

  it("fromSnapshot lands groundPlane on the state when the snapshot carries it", () => {
    const snapshot: SceneSnapshot = { ...baseSnapshot(), groundPlane: true };
    const result = fromSnapshot(snapshot, initialState(true));
    expect(result.groundPlane).toBe(true);
  });
});

describe("pentagrid-floor codec (the floor's pentagrid block)", () => {
  it("encodes a scene without the block byte-identically to one predating the field", () => {
    const s = baseSnapshot();
    const jsonBody = JSON.parse(
      atob(
        encodeScene(s).slice(3).replace(/-/g, "+").replace(/_/g, "/") +
          "=".repeat((4 - (encodeScene(s).slice(3).length % 4)) % 4),
      ),
    ) as Record<string, unknown>;
    const solidJson = jsonBody.solid as Record<string, unknown>;
    const surfaceJson = jsonBody.surface as Record<string, unknown>;
    expect(solidJson.floorPentagrid).toBeUndefined();
    expect(surfaceJson.floorPentagrid).toBeUndefined();
    expect(decodeScene(encodeScene(s))!.solid.floorPentagrid).toBeUndefined();
    expect(decodeScene(encodeScene(s))!.surface.floorPentagrid).toBeUndefined();
    // And re-encoding the decoded scene keeps the same string.
    expect(encodeScene(decodeScene(encodeScene(s))!)).toBe(encodeScene(s));
  });

  it("round-trips a live authored block verbatim through the sparse form", () => {
    const block = {
      shifts: [0.11, 0.22, 0.33, 0.44, 0.55],
      rotationDeg: 18,
      colorRule: "orientation",
      palette: "marine",
      grout: 1.4,
    } as const;
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      solid: { ...baseSnapshot().solid, floorPentagrid: block },
      surface: { ...baseSnapshot().surface, floorPentagrid: block },
    };
    const hash = encodeScene(s);
    const decoded = decodeScene(hash)!;
    expect(decoded.solid.floorPentagrid).toEqual(block);
    expect(decoded.surface.floorPentagrid).toEqual(block);
    // The decoded scene re-encodes to the same string (a fixed point).
    expect(encodeScene(decoded)).toBe(hash);
  });

  it("writes only authored leaves, rounding numeric ones like every other float", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      surface: {
        ...baseSnapshot().surface,
        floorPentagrid: { grout: 1 / 3 },
      },
    };
    const jsonBody = JSON.parse(
      atob(
        encodeScene(s).slice(3).replace(/-/g, "+").replace(/_/g, "/") +
          "=".repeat((4 - (encodeScene(s).slice(3).length % 4)) % 4),
      ),
    ) as Record<string, unknown>;
    const surfaceJson = jsonBody.surface as Record<string, unknown>;
    expect(surfaceJson.floorPentagrid).toEqual({ grout: 0.3333 });
    // Decoding then re-encoding stays a fixed point.
    const hash = encodeScene(s);
    expect(encodeScene(decodeScene(hash)!)).toBe(hash);
  });

  it("drops malformed leaves and unknown ids to absent without rejecting the scene", () => {
    const raw = {
      ...JSON.parse(
        atob(
          encodeScene(baseSnapshot())
            .slice(3)
            .replace(/-/g, "+")
            .replace(/_/g, "/") +
            "=".repeat(
              (4 - (encodeScene(baseSnapshot()).slice(3).length % 4)) % 4,
            ),
        ),
      ),
      surface: {
        ...baseSnapshot().surface,
        floorPentagrid: {
          shifts: [0.1, 0.2],
          rotationDeg: "x",
          colorRule: "stripes",
          palette: "neon",
          grout: null,
        },
      },
    };
    const hash =
      "v1=" +
      btoa(JSON.stringify(raw))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");
    const decoded = decodeScene(hash);
    expect(decoded).not.toBeNull();
    expect(decoded!.surface.floorPentagrid).toBeUndefined();
  });

  it("drops a value that cannot be a block (array, scalar) to absent without rejecting the scene", () => {
    for (const raw of [[1, 2], "grid", 7]) {
      const jsonBody = JSON.parse(
        atob(
          encodeScene(baseSnapshot())
            .slice(3)
            .replace(/-/g, "+")
            .replace(/_/g, "/") +
            "=".repeat(
              (4 - (encodeScene(baseSnapshot()).slice(3).length % 4)) % 4,
            ),
        ),
      );
      (jsonBody.surface as Record<string, unknown>).floorPentagrid = raw;
      const hash =
        "v1=" +
        btoa(JSON.stringify(jsonBody))
          .replace(/\+/g, "-")
          .replace(/\//g, "_")
          .replace(/=+$/, "");
      const decoded = decodeScene(hash);
      expect(decoded, JSON.stringify(raw)).not.toBeNull();
      expect(decoded!.surface.floorPentagrid).toBeUndefined();
    }
  });

  it("round-trips through fromSnapshot and clears when the snapshot lacks the block", () => {
    const base = initialState(true);
    const block = { rotationDeg: 36, palette: "moss" } as const;
    const withBlock = fromSnapshot(
      {
        ...baseSnapshot(),
        surface: { ...baseSnapshot().surface, floorPentagrid: block },
      },
      base,
    );
    expect(withBlock.surface.floorPentagrid).toEqual(block);
    const cleared = fromSnapshot(baseSnapshot(), base);
    expect(cleared.surface.floorPentagrid).toBeUndefined();
    // And the cleared state re-encodes to the pristine string.
    expect(encodeScene(toSnapshot(cleared))).toBe(encodeScene(baseSnapshot()));
  });
});

describe("floor palette-tie codec (the floors' opt-in intent)", () => {
  it("encodes a scene without the tie byte-identically to one predating the field", () => {
    const s = baseSnapshot();
    const hash = encodeScene(s);
    const jsonBody = JSON.parse(
      atob(
        hash.slice(3).replace(/-/g, "+").replace(/_/g, "/") +
          "=".repeat((4 - (hash.slice(3).length % 4)) % 4),
      ),
    ) as Record<string, unknown>;
    expect(
      (jsonBody.solid as Record<string, unknown>).floorPaletteTie,
    ).toBeUndefined();
    expect(
      (jsonBody.surface as Record<string, unknown>).floorPaletteTie,
    ).toBeUndefined();
    expect(decodeScene(hash)!.solid.floorPaletteTie).toBeUndefined();
    expect(decodeScene(hash)!.surface.floorPaletteTie).toBeUndefined();
    expect(encodeScene(decodeScene(hash)!)).toBe(hash);
  });

  it("round-trips an authored tie per floor and re-encodes to a fixed point", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      solid: { ...baseSnapshot().solid, floorPaletteTie: true },
      surface: { ...baseSnapshot().surface, floorPaletteTie: true },
    };
    const hash = encodeScene(s);
    const decoded = decodeScene(hash)!;
    expect(decoded.solid.floorPaletteTie).toBe(true);
    expect(decoded.surface.floorPaletteTie).toBe(true);
    expect(encodeScene(decoded)).toBe(hash);
  });

  it("drops a non-boolean tie to absent without rejecting the scene", () => {
    for (const bad of ["yes", 1, null]) {
      const jsonBody = JSON.parse(
        atob(
          encodeScene(baseSnapshot())
            .slice(3)
            .replace(/-/g, "+")
            .replace(/_/g, "/") +
            "=".repeat(
              (4 - (encodeScene(baseSnapshot()).slice(3).length % 4)) % 4,
            ),
        ),
      ) as Record<string, unknown>;
      (jsonBody.solid as Record<string, unknown>).floorPaletteTie = bad;
      (jsonBody.surface as Record<string, unknown>).floorPaletteTie = bad;
      const reencoded = btoa(JSON.stringify(jsonBody))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");
      const decoded = decodeScene("v1=" + reencoded);
      expect(decoded, JSON.stringify(bad)).not.toBeNull();
      expect(decoded!.solid.floorPaletteTie).toBeUndefined();
      expect(decoded!.surface.floorPaletteTie).toBeUndefined();
    }
  });
});
