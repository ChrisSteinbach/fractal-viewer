import { surfaceComputeForceFrameKey } from "./surface-force-frame-key";
import type { SurfaceComputeFrameSpec } from "./surface-compute-types";
import { CLASSIC_SURFACE_FINISH } from "../fractal/surface-finish";
import { resolveShapeTrap } from "../fractal/shape-trap";
import { resolveFloorPentagrid } from "../fractal/pentagrid-floor";
import { PEACE_SIGN_SHAPE } from "../fractal/shapes";
import { resolveSphairahedron } from "../fractal/sphairahedron";
import type { SphairahedronAuthored } from "../fractal/sphairahedron";
import type { SphairahedronConstruction } from "../fractal/sphairahedron-geometry";
import { resolveSphereInversion } from "../fractal/sphere-inversion";
import type { SurfaceMaterialSlots } from "../fractal/surface-material-wire";
import type {
  SphereInversionAuthored,
  SphereInversionConstruction,
} from "../fractal/sphere-inversion";
import {
  cloneSurfaceLighting,
  DEFAULT_SURFACE_LIGHTING,
  surfaceLightingRuntime,
  type SurfaceLighting,
} from "../fractal/surface-lighting";
import type {
  ResolvedSurfacePattern,
  SurfaceNativeCalibration,
} from "../fractal/surface-pattern";

/** The smallest spec the key function reads every unconditional field from;
 * mirrors surface-compute.test.ts's own `frameSpec()` fixture. Every
 * optional field (fog/env/bgShape/view4/balloon/groundPlane) is absent
 * unless a test's `overrides` adds it. */
function baseSpec(
  overrides: Partial<SurfaceComputeFrameSpec> = {},
): SurfaceComputeFrameSpec {
  return {
    width: 4,
    height: 4,
    invProjView: new Float32Array(16),
    camPos: [0, 0, 3],
    camForward: [0, 0, -1],
    focusDepth: 3,
    acceptPixelEps: 1e-3,
    tracePixelEps: 1e-3,
    maxDepth: 8,
    marchSteps: 32,
    shadowSteps: 0,
    aoTaps: 0,
    hitFloor: 1e-4,
    lightDir: [0, 1, 0],
    ambient: 0.2,
    bgTop: [0, 0, 0],
    bgBottom: [0, 0, 0],
    colorSource: 0,
    colorSpeed: 0.5,
    lut: null,
    lutVersion: 0,
    dither: false,
    ...overrides,
  };
}

describe("surfaceComputeForceFrameKey", () => {
  it("tells a picture in real light from one in the ordinary light", () => {
    expect(surfaceComputeForceFrameKey(baseSpec({ realLight: 1 }))).not.toBe(
      surfaceComputeForceFrameKey(baseSpec()),
    );
  });

  it("tells mist from clear air, and takes none at all for clear", () => {
    const key = (mist?: number): string =>
      surfaceComputeForceFrameKey(baseSpec({ realLight: 1, mist }));

    expect(key(0.3)).not.toBe(key());
    expect(key(0.3)).not.toBe(key(0.31));
    expect(key(0)).toBe(key());
  });

  it("tells a stronger lens from a weaker one, and takes none as sharp", () => {
    const key = (lensBlur?: number): string =>
      surfaceComputeForceFrameKey(baseSpec({ realLight: 1, lensBlur }));

    expect(key(0.012)).not.toBe(key());
    expect(key(0.012)).not.toBe(key(0.04));
    expect(key(0)).toBe(key());
  });

  it("tells a mixed picture whose ordinary half is blurred from a sharp one", () => {
    const key = (blurOwed: number): string =>
      surfaceComputeForceFrameKey(baseSpec({ realLight: 0.5, blurOwed }));

    expect(key(0.5)).not.toBe(key(0));
  });

  it("invalidates every authored lighting edit under a parked camera", () => {
    const lighting = cloneSurfaceLighting(DEFAULT_SURFACE_LIGHTING);
    const original = surfaceComputeForceFrameKey(baseSpec({ lighting }));
    const edits: ((value: SurfaceLighting) => void)[] = [
      (value) => {
        value.lights[0].position[0] += 1;
      },
      (value) => {
        value.lights[0].normal[0] += 1;
      },
      (value) => {
        value.lights[0].radius += 1;
      },
      (value) => {
        value.lights[0].intensity += 1;
      },
      (value) => {
        value.lights[1].color[1] += 1;
      },
      (value) => {
        value.lights.pop();
      },
      (value) => {
        value.ambient[1] += 1;
      },
      (value) => {
        value.specular += 0.1;
      },
      (value) => {
        value.roughness += 0.1;
      },
    ];
    for (const edit of edits) {
      const changed = cloneSurfaceLighting(lighting);
      edit(changed);
      expect(
        surfaceComputeForceFrameKey(baseSpec({ lighting: changed })),
      ).not.toBe(original);
    }
    expect(
      surfaceComputeForceFrameKey(
        baseSpec({ lighting: cloneSurfaceLighting(lighting) }),
      ),
    ).toBe(original);
    expect(surfaceComputeForceFrameKey(baseSpec())).not.toBe(original);
  });

  it("leaves the camera exposure out: a forced frame is developed again, not traced", () => {
    const lighting = cloneSurfaceLighting(DEFAULT_SURFACE_LIGHTING);
    expect(
      surfaceComputeForceFrameKey(
        baseSpec({ lighting: { ...lighting, exposure: 2 } }),
      ),
    ).toBe(surfaceComputeForceFrameKey(baseSpec({ lighting })));
  });

  it("keys quality, image revisions and capture coordinates", () => {
    const lighting = cloneSurfaceLighting(DEFAULT_SURFACE_LIGHTING);
    const runtime = surfaceLightingRuntime({
      dimension: 4,
      boundingRadius: 3,
    });
    const spec = baseSpec({
      lighting,
      lightingRuntime: runtime,
      lightingBackground: {
        width: 1,
        height: 1,
        rgba: new Uint8Array([255, 0, 0, 255]),
        revision: 1,
      },
    });
    const key = surfaceComputeForceFrameKey(spec);
    for (const field of ["surfaceSamples", "sampleIndex", "epsilon"] as const) {
      expect(
        surfaceComputeForceFrameKey({
          ...spec,
          lightingRuntime: { ...runtime, [field]: runtime[field] + 1 },
        }),
      ).not.toBe(key);
    }
    expect(
      surfaceComputeForceFrameKey({
        ...spec,
        lightingRuntime: { ...runtime, shadowSteps: 128 },
      }),
    ).not.toBe(key);
    expect(
      surfaceComputeForceFrameKey({
        ...spec,
        lightingBackground: { ...spec.lightingBackground!, revision: 2 },
      }),
    ).not.toBe(key);
    expect(
      surfaceComputeForceFrameKey({ ...spec, lightingBackground: undefined }),
    ).not.toBe(key);
    expect(surfaceComputeForceFrameKey({ ...spec, bgOffset: [0, 2] })).not.toBe(
      key,
    );
    expect(surfaceComputeForceFrameKey({ ...spec, bgExtent: [4, 8] })).not.toBe(
      key,
    );
    // A dormant stray runtime/image does not alter classic memo identity.
    expect(
      surfaceComputeForceFrameKey({
        ...baseSpec(),
        lightingRuntime: runtime,
        lightingBackground: spec.lightingBackground,
      }),
    ).toBe(surfaceComputeForceFrameKey(baseSpec()));
  });

  it("keys two value-equal specs identically, even built as separate objects", () => {
    // Every optional field this fix adds, plus the pre-existing view4 and
    // groundPlane blocks, populated in full — two independently-built specs
    // (fresh arrays throughout, no shared references) must still key alike.
    const a = baseSpec({
      fogDensity: 1.25,
      fogTint: [1, 0.9, 0.8],
      fogTintStrength: 0.3,
      envLight: 0.6,
      bgShape: { kind: "radial", center: [0.4, 0.6], scale: [1.1, 0.9] },
      view4: { rotor: [1, 0, 0, 0, 1, 0, 0, 0], w0: 0.25, sliceHalfW: 0.1 },
      groundPlane: {
        y: -2,
        fadeStart: 4,
        fadeEnd: 10,
        ballCenter: [0, 1, 0],
        ballRadius: 5,
        albedo: [0.2, 0.2, 0.2],
        pattern: 1,
        tileScale: 0.64,
        emission: 1.4,
      },
    });
    const b = baseSpec({
      fogDensity: 1.25,
      fogTint: [1, 0.9, 0.8],
      fogTintStrength: 0.3,
      envLight: 0.6,
      bgShape: { kind: "radial", center: [0.4, 0.6], scale: [1.1, 0.9] },
      view4: { rotor: [1, 0, 0, 0, 1, 0, 0, 0], w0: 0.25, sliceHalfW: 0.1 },
      groundPlane: {
        y: -2,
        fadeStart: 4,
        fadeEnd: 10,
        ballCenter: [0, 1, 0],
        ballRadius: 5,
        albedo: [0.2, 0.2, 0.2],
        pattern: 1,
        tileScale: 0.64,
        emission: 1.4,
      },
    });
    expect(surfaceComputeForceFrameKey(a)).toBe(surfaceComputeForceFrameKey(b));
  });

  it("changes the key when fogDensity differs", () => {
    const low = surfaceComputeForceFrameKey(baseSpec({ fogDensity: 1 }));
    const high = surfaceComputeForceFrameKey(baseSpec({ fogDensity: 2 }));
    expect(low).not.toBe(high);
  });

  it("changes the key when fogTint differs", () => {
    const white = surfaceComputeForceFrameKey(baseSpec({ fogTint: [1, 1, 1] }));
    const red = surfaceComputeForceFrameKey(baseSpec({ fogTint: [1, 0, 0] }));
    expect(white).not.toBe(red);
  });

  it("changes the key when fogTintStrength differs", () => {
    const off = surfaceComputeForceFrameKey(baseSpec({ fogTintStrength: 0 }));
    const half = surfaceComputeForceFrameKey(
      baseSpec({ fogTintStrength: 0.5 }),
    );
    expect(off).not.toBe(half);
  });

  it("changes the key when envLight differs", () => {
    const off = surfaceComputeForceFrameKey(baseSpec({ envLight: 0 }));
    const on = surfaceComputeForceFrameKey(baseSpec({ envLight: 0.4 }));
    expect(off).not.toBe(on);
  });

  it("changes the key when only the session's target revision differs: an in-place swap under a parked camera", () => {
    const before = surfaceComputeForceFrameKey(baseSpec(), null, null, 7);
    const after = surfaceComputeForceFrameKey(baseSpec(), null, null, 8);
    expect(before).not.toBe(after);
  });

  it("keys the pentagrid floor block inside the groundPlane block — the resolved block, never a sibling", () => {
    const block = resolveFloorPentagrid({ colorRule: "pair" });
    // A pentagrid edit under a parked camera must re-trace; the block is
    // INSIDE groundPlane (without the plane arm the kernel emits no floor
    // at all), and the key is the RESOLVED block's fields.
    const groundPlane = {
      y: -2,
      fadeStart: 4,
      fadeEnd: 10,
      ballCenter: [0, 1, 0] as [number, number, number],
      ballRadius: 5,
      albedo: [0.2, 0.2, 0.2] as [number, number, number],
      pattern: 2 as const,
      tileScale: 0.64,
      emission: 1.4,
    };
    const key = surfaceComputeForceFrameKey(
      baseSpec({ groundPlane: { ...groundPlane, pentagrid: block } }),
    );
    const block2 = { ...block, shifts: [0.2, 0.4, 0.6, 0.8, 0.1] as const };
    expect(
      surfaceComputeForceFrameKey(
        baseSpec({ groundPlane: { ...groundPlane, pentagrid: block2 } }),
      ),
    ).not.toBe(key);
    expect(
      surfaceComputeForceFrameKey(
        baseSpec({
          groundPlane: { ...groundPlane, pentagrid: { ...block, grout: 3 } },
        }),
      ),
    ).not.toBe(key);
    expect(
      surfaceComputeForceFrameKey(
        baseSpec({
          groundPlane: {
            ...groundPlane,
            pentagrid: { ...block, colorRule: "orientation" as const },
          },
        }),
      ),
    ).not.toBe(key);
    expect(
      surfaceComputeForceFrameKey(
        baseSpec({
          groundPlane: {
            ...groundPlane,
            pentagrid: { ...block, palette: "marine" as const },
          },
        }),
      ),
    ).not.toBe(key);
    expect(
      surfaceComputeForceFrameKey(
        baseSpec({
          groundPlane: {
            ...groundPlane,
            pentagrid: { ...block, rotationDeg: 36 },
          },
        }),
      ),
    ).not.toBe(key);
    // Absent and explicit-default key identically — the resolver's total
    // resolution is what the packer sees.
    expect(surfaceComputeForceFrameKey(baseSpec({ groundPlane }))).toBe(
      surfaceComputeForceFrameKey(
        baseSpec({
          groundPlane: {
            ...groundPlane,
            pentagrid: resolveFloorPentagrid(undefined),
          },
        }),
      ),
    );
  });

  it("keys the camera-aligned autofocus plane metadata", () => {
    const base = surfaceComputeForceFrameKey(baseSpec());
    expect(
      surfaceComputeForceFrameKey(baseSpec({ camForward: [0.1, 0, -0.995] })),
    ).not.toBe(base);
    expect(surfaceComputeForceFrameKey(baseSpec({ focusDepth: 4 }))).not.toBe(
      base,
    );
  });

  it("changes the key when the background shape's kind differs", () => {
    const linear = surfaceComputeForceFrameKey(
      baseSpec({ bgShape: { kind: "linear" } }),
    );
    const radial = surfaceComputeForceFrameKey(
      baseSpec({ bgShape: { kind: "radial" } }),
    );
    expect(linear).not.toBe(radial);
  });

  it("changes the key when the background shape's center differs", () => {
    const centered = surfaceComputeForceFrameKey(
      baseSpec({ bgShape: { kind: "radial", center: [0.5, 0.5] } }),
    );
    const offCenter = surfaceComputeForceFrameKey(
      baseSpec({ bgShape: { kind: "radial", center: [0.25, 0.75] } }),
    );
    expect(centered).not.toBe(offCenter);
  });

  it("changes the key when the background shape's scale differs", () => {
    const square = surfaceComputeForceFrameKey(
      baseSpec({ bgShape: { kind: "radial", scale: [1, 1] } }),
    );
    const stretched = surfaceComputeForceFrameKey(
      baseSpec({ bgShape: { kind: "radial", scale: [2, 1] } }),
    );
    expect(square).not.toBe(stretched);
  });

  // The collision hazard (named in the module doc): the key is a plain array
  // `.join("|")`, so a naive append could let two DIFFERENT optional-block
  // combinations read as the same string. bgShape (new) and view4
  // (pre-existing) are the closest-sized neighbors — bgShape contributes 4
  // elements tagged, view4 contributes 3 untagged — so they are exactly the
  // pairing a miscount would first collide on.
  it("does not collide when bgShape alone is present versus when view4 alone is present", () => {
    const withBgShape = surfaceComputeForceFrameKey(
      baseSpec({
        bgShape: { kind: "radial", center: [0.5, 0.5], scale: [1, 1] },
      }),
    );
    const withView4 = surfaceComputeForceFrameKey(
      baseSpec({
        view4: { rotor: [1, 0, 0, 0, 1, 0, 0, 0], w0: 0.5, sliceHalfW: 1 },
      }),
    );
    expect(withBgShape).not.toBe(withView4);
  });

  it("does not collide when bgShape joins an already-present groundPlane block", () => {
    const groundPlane = {
      y: -1,
      fadeStart: 2,
      fadeEnd: 6,
      ballCenter: [0, 0, 0] as [number, number, number],
      ballRadius: 3,
      albedo: [0.5, 0.5, 0.5] as [number, number, number],
    };
    const groundPlaneOnly = surfaceComputeForceFrameKey(
      baseSpec({ groundPlane }),
    );
    const bothPresent = surfaceComputeForceFrameKey(
      baseSpec({ bgShape: { kind: "linear" }, groundPlane }),
    );
    expect(groundPlaneOnly).not.toBe(bothPresent);
  });

  it("keys every authorable floor-appearance value", () => {
    const groundPlane = {
      y: -1,
      fadeStart: 2,
      fadeEnd: 6,
      ballCenter: [0, 0, 0] as [number, number, number],
      ballRadius: 3,
      albedo: [0.5, 0.5, 0.5] as [number, number, number],
      pattern: 1 as const,
      tileScale: 0.64,
      emission: 1.4,
    };
    const key = surfaceComputeForceFrameKey(baseSpec({ groundPlane }));
    for (const changed of [
      { ...groundPlane, pattern: 0 as const },
      { ...groundPlane, tileScale: 0.8 },
      { ...groundPlane, emission: 2 },
    ]) {
      expect(
        surfaceComputeForceFrameKey(baseSpec({ groundPlane: changed })),
      ).not.toBe(key);
    }
  });

  it("keys a balloon palette by its independent revision while null and absent both mean inherit", () => {
    const balloon = {
      center: [1, 2, 3] as [number, number, number],
      rho: 4,
      R: 5,
      far: 6,
    };
    const absent = surfaceComputeForceFrameKey(baseSpec({ balloon }));
    const explicitInherit = surfaceComputeForceFrameKey(
      baseSpec({ balloon, balloonLut: null, balloonLutVersion: 91 }),
    );
    expect(explicitInherit).toBe(absent);

    const lut = new Uint8Array(256 * 4).fill(127);
    const version7 = surfaceComputeForceFrameKey(
      baseSpec({ balloon, balloonLut: lut, balloonLutVersion: 7 }),
    );
    const version8 = surfaceComputeForceFrameKey(
      baseSpec({ balloon, balloonLut: lut, balloonLutVersion: 8 }),
    );
    expect(version7).not.toBe(absent);
    expect(version8).not.toBe(version7);
    // The revision is the upload/cache contract; the memo key deliberately
    // does not serialize a kilobyte of LUT bytes.
    expect(
      surfaceComputeForceFrameKey(
        baseSpec({
          balloon,
          balloonLut: new Uint8Array(256 * 4).fill(255),
          balloonLutVersion: 7,
        }),
      ),
    ).toBe(version7);
  });
});

describe("surfaceComputeForceFrameKey finishes block", () => {
  const chrome = {
    specular: 1,
    shininess: 128,
    metalness: 1,
    reflect: 0.8,
    transmit: 0,
    reflectionTint: 0,
  };
  const matte = {
    specular: 0,
    shininess: 32,
    metalness: 0,
    reflect: 0,
    transmit: 0,
    reflectionTint: 1,
  };
  const finishMaterials = (
    finishes: readonly (typeof chrome)[],
  ): SurfaceMaterialSlots => ({
    slots: finishes.map((finish) => ({
      finish,
      pattern: { kind: "none", axis: "y", scale: 1, strength: 0 },
    })),
    finish: true,
    pattern: false,
    optics: false,
  });

  it("keys a finish change — a timeline leg re-authoring one slot under a parked camera must re-trace", () => {
    const a = surfaceComputeForceFrameKey(
      baseSpec({ materials: finishMaterials([chrome, matte]) }),
    );
    const b = surfaceComputeForceFrameKey(
      baseSpec({
        materials: finishMaterials([chrome, { ...matte, transmit: 0.5 }]),
      }),
    );
    expect(a).not.toBe(b);
  });

  it("keys Chrome's neutral reflection separately from colored Metal", () => {
    const neutral = surfaceComputeForceFrameKey(
      baseSpec({ materials: finishMaterials([chrome]) }),
    );
    const tinted = surfaceComputeForceFrameKey(
      baseSpec({
        materials: finishMaterials([{ ...chrome, reflectionTint: 1 }]),
      }),
    );
    expect(neutral).not.toBe(tinted);
  });

  it("keys presence itself: an authored session never collides with a classic one", () => {
    const classic = surfaceComputeForceFrameKey(baseSpec());
    const authored = surfaceComputeForceFrameKey(
      baseSpec({ materials: finishMaterials([matte]) }),
    );
    expect(classic).not.toBe(authored);
  });

  it("absent materials keys byte-identically to a spec predating the field — the packer's own absent default", () => {
    expect(
      surfaceComputeForceFrameKey(baseSpec({ materials: undefined })),
    ).toBe(surfaceComputeForceFrameKey(baseSpec()));
  });

  it("cannot be re-partitioned into its neighbor blocks: the slot count delimits it ahead of bgShape's tag", () => {
    // One slot of finishes followed by a bgShape block, against two slots
    // where the second slot's tuple could otherwise masquerade as the
    // shape block's opening fields — the tag + count prefix keeps the two
    // parses distinct.
    const a = surfaceComputeForceFrameKey(
      baseSpec({
        materials: finishMaterials([chrome]),
        bgShape: { kind: "radial", center: [0.5, 0.5], scale: [1, 1] },
      }),
    );
    const b = surfaceComputeForceFrameKey(
      baseSpec({ materials: finishMaterials([chrome, matte]) }),
    );
    expect(a).not.toBe(b);
  });

  it("keys slot ORDER — two sessions swapping the same two finishes differ", () => {
    const a = surfaceComputeForceFrameKey(
      baseSpec({ materials: finishMaterials([chrome, matte]) }),
    );
    const b = surfaceComputeForceFrameKey(
      baseSpec({ materials: finishMaterials([matte, chrome]) }),
    );
    expect(a).not.toBe(b);
  });

  it("keys the optics block — a scale edit under a parked camera re-traces, and the block never collides with finish or pattern", () => {
    const opticsSlot = (
      scale: number | undefined,
      distortion?: number,
    ): SurfaceMaterialSlots => ({
      slots: [
        {
          finish: { ...CLASSIC_SURFACE_FINISH },
          pattern: { kind: "none", axis: "y", scale: 1, strength: 0 },
          ...(scale === undefined
            ? {}
            : {
                optics: {
                  ior: 1.45,
                  absorption: [0.17, 0.055, 0.025] as [number, number, number],
                  radius: scale,
                  distortion: distortion ?? 0,
                },
              }),
        },
      ],
      finish: false,
      pattern: false,
      optics: true,
    });
    const a = surfaceComputeForceFrameKey(
      baseSpec({ materials: opticsSlot(3) }),
    );
    const b = surfaceComputeForceFrameKey(
      baseSpec({ materials: opticsSlot(4) }),
    );
    expect(a).not.toBe(b);
    // Same key when the resolved six numbers are identical — the
    // resolution's own total-ness, not the authored field's identity.
    expect(a).toBe(
      surfaceComputeForceFrameKey(baseSpec({ materials: opticsSlot(3) })),
    );
  });

  it("keys the distortion word — a distortion edit under a parked camera re-traces, and the resolved zero never differs from the absent field", () => {
    const opticsSlot = (
      distortion: number | undefined,
    ): SurfaceMaterialSlots => ({
      slots: [
        {
          finish: { ...CLASSIC_SURFACE_FINISH },
          pattern: { kind: "none", axis: "y", scale: 1, strength: 0 },
          optics: {
            ior: 1.45,
            absorption: [0.17, 0.055, 0.025] as [number, number, number],
            radius: 3,
            distortion: distortion ?? 0,
          },
        },
      ],
      finish: false,
      pattern: false,
      optics: true,
    });
    const straight = surfaceComputeForceFrameKey(
      baseSpec({ materials: opticsSlot(0) }),
    );
    const bent = surfaceComputeForceFrameKey(
      baseSpec({ materials: opticsSlot(0.08) }),
    );
    expect(straight).not.toBe(bent);
    // The resolver's totality: an authored zero and the absent field key
    // the same — they render the same frame byte for byte.
    const absent = surfaceComputeForceFrameKey(
      baseSpec({ materials: opticsSlot(undefined) }),
    );
    expect(absent).toBe(straight);
  });

  it("keeps the legacy key byte-identical when no session carries optics — absent gate, absent block", () => {
    const legacy = surfaceComputeForceFrameKey(
      baseSpec({ materials: finishMaterials([chrome]) }),
    );
    // A spec predating the field has no optics member anywhere; the key
    // never grew a third material block for it.
    expect(legacy).not.toContain("|optics|");
  });
});

describe("surfaceComputeForceFrameKey pattern blocks", () => {
  const pattern: ResolvedSurfacePattern = {
    kind: "wood",
    axis: "y",
    scale: 3,
    strength: 0.5,
  };
  const calibration: SurfaceNativeCalibration = {
    ringsLow: 0.1,
    ringsInvSpan: 2,
    sheetsLow: 0.2,
    sheetsInvSpan: 3,
  };
  const materials = (
    value: ResolvedSurfacePattern = pattern,
    native: SurfaceNativeCalibration = calibration,
  ): SurfaceMaterialSlots => ({
    slots: [{ finish: { ...CLASSIC_SURFACE_FINISH }, pattern: { ...value } }],
    finish: false,
    pattern: true,
    optics: false,
    patternCalibration: { ...native },
  });

  it("keys value-equal pattern sessions identically across fresh objects", () => {
    expect(
      surfaceComputeForceFrameKey(baseSpec({ materials: materials() })),
    ).toBe(surfaceComputeForceFrameKey(baseSpec({ materials: materials() })));
  });

  it("invalidates on every resolved pattern field and the pixel footprint", () => {
    const key = surfaceComputeForceFrameKey(
      baseSpec({ materials: materials(), tracePixelEps: 0.001 }),
    );
    for (const changed of [
      { ...pattern, kind: "marble" as const },
      { ...pattern, axis: "z" as const },
      { ...pattern, strength: 0.51 },
      { ...pattern, scale: 4 },
    ]) {
      expect(
        surfaceComputeForceFrameKey(
          baseSpec({ materials: materials(changed), tracePixelEps: 0.001 }),
        ),
      ).not.toBe(key);
    }
    expect(
      surfaceComputeForceFrameKey(
        baseSpec({ materials: materials(), tracePixelEps: 0.002 }),
      ),
    ).not.toBe(key);
  });

  it("invalidates on every per-DE native calibration lane", () => {
    const key = surfaceComputeForceFrameKey(
      baseSpec({ materials: materials() }),
    );
    for (const changed of [
      { ...calibration, ringsLow: 0.11 },
      { ...calibration, ringsInvSpan: 2.1 },
      { ...calibration, sheetsLow: 0.21 },
      { ...calibration, sheetsInvSpan: 3.1 },
    ]) {
      expect(
        surfaceComputeForceFrameKey(
          baseSpec({ materials: materials(pattern, changed) }),
        ),
      ).not.toBe(key);
    }
  });

  it("keys pattern presence even at strength zero, without perturbing the absent-material legacy key", () => {
    const absent = surfaceComputeForceFrameKey(baseSpec());
    const zero = surfaceComputeForceFrameKey(
      baseSpec({ materials: materials({ ...pattern, strength: 0 }) }),
    );
    expect(zero).not.toBe(absent);
    expect(
      surfaceComputeForceFrameKey(baseSpec({ materials: undefined })),
    ).toBe(absent);
  });
});

describe("the shapeTrap block", () => {
  it("keys every trap quantity — shape identity, pose, mode, threshold, fade — so a parked-camera trap edit re-traces", () => {
    const spec = baseSpec();
    const trapped = {
      ...spec,
      shapeTrap: { shape: PEACE_SIGN_SHAPE, scale: 0.5 },
    };
    expect(surfaceComputeForceFrameKey(trapped)).not.toBe(
      surfaceComputeForceFrameKey(spec),
    );
    // Each field moves the key on its own.
    for (const patch of [
      { scale: 0.6 },
      { position: [0.1, 0, 0] as [number, number, number] },
      { rotation: [0, 0.2, 0] as [number, number, number] },
      { mode: "threshold" as const },
      { mode: "threshold" as const, threshold: 0.4 },
      { fade: 0.1 },
    ]) {
      expect(
        surfaceComputeForceFrameKey({
          ...spec,
          shapeTrap: { shape: PEACE_SIGN_SHAPE, scale: 0.5, ...patch },
        }),
      ).not.toBe(surfaceComputeForceFrameKey(trapped));
    }
    // A SHAPE swap at an identical pose keys differently too.
    expect(
      surfaceComputeForceFrameKey({
        ...spec,
        shapeTrap: {
          shape: {
            parts: [
              { primitive: { kind: "sphere", radius: 1 }, combine: "union" },
            ],
          },
          scale: 0.5,
        },
      }),
    ).not.toBe(surfaceComputeForceFrameKey(trapped));
  });

  it("defaults match the packers' own resolver: an absent optional field keys identically to its explicit classic value", () => {
    const spec = baseSpec();
    const bare = surfaceComputeForceFrameKey({
      ...spec,
      shapeTrap: { shape: PEACE_SIGN_SHAPE },
    });
    // resolveShapeTrap is the key's own resolver, so these MUST collide —
    // the packers pack the same bytes for both.
    const explicit = surfaceComputeForceFrameKey({
      ...spec,
      shapeTrap: {
        shape: PEACE_SIGN_SHAPE,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: 1,
        fade: 0,
      },
    });
    expect(explicit).toBe(bare);
    // Sanity: the resolver itself agrees about what "classic" means.
    expect(resolveShapeTrap({ shape: PEACE_SIGN_SHAPE }).invScale).toBe(1);
  });

  it("cannot be re-partitioned into its neighbor blocks — the JSON element is pipe-free and the tag leads", () => {
    const spec = baseSpec();
    const key = surfaceComputeForceFrameKey({
      ...spec,
      shapeTrap: { shape: PEACE_SIGN_SHAPE },
    });
    const parts = key.split("|");
    const at = parts.indexOf("shapeTrap");
    expect(at).toBeGreaterThan(-1);
    // Fixed length behind the tag: JSON, invRot, position, invScale, mode,
    // threshold, fade — then the key ends (no trailing blocks here).
    expect(parts.length - at).toBe(8);
    expect(parts[at + 1].includes("|")).toBe(false);
  });
});

describe("surfaceComputeForceFrameKey's sphere-inversion construction", () => {
  function construction(
    block: SphereInversionAuthored,
  ): SphereInversionConstruction {
    const resolution = resolveSphereInversion(block);
    if (!resolution.ok) throw new Error(resolution.reasons.join("; "));
    return resolution.construction;
  }

  it("leaves a key without a construction byte-identical to the one-argument key", () => {
    const spec = baseSpec();
    expect(surfaceComputeForceFrameKey(spec, null)).toBe(
      surfaceComputeForceFrameKey(spec),
    );
  });

  it("changes when the block changes under a parked camera", () => {
    const spec = baseSpec();
    const pearls = surfaceComputeForceFrameKey(
      spec,
      construction({ arrangement: "oct6", seed: { size: 0.28 }, depth: 8 }),
    );
    for (const edited of [
      { arrangement: "oct6", seed: { size: 0.3 }, depth: 8 },
      { arrangement: "oct6", seed: { size: 0.28 }, depth: 7 },
      {
        arrangement: "oct6",
        radiusFraction: 0.9,
        seed: { size: 0.28 },
        depth: 8,
      },
      { arrangement: "cube8", seed: { size: 0.28 }, depth: 8 },
      { arrangement: "oct6", seed: { kind: "shell" }, depth: 8 },
    ]) {
      expect(
        surfaceComputeForceFrameKey(spec, construction(edited)),
        JSON.stringify(edited),
      ).not.toBe(pearls);
    }
  });

  it("keys an absent default and its explicit value identically", () => {
    const spec = baseSpec();
    expect(
      surfaceComputeForceFrameKey(spec, construction({ arrangement: "oct6" })),
    ).toBe(
      surfaceComputeForceFrameKey(
        spec,
        construction({ arrangement: "oct6", depth: 8, radiusFraction: 0.99 }),
      ),
    );
  });

  it("tells a 3D construction from a native 4D one", () => {
    const spec = baseSpec();
    expect(
      surfaceComputeForceFrameKey(spec, construction({ arrangement: "oct6" })),
    ).not.toBe(
      surfaceComputeForceFrameKey(
        spec,
        construction({ arrangement: "cross8" }),
      ),
    );
  });
});

describe("the sphairahedron construction block", () => {
  function construction(
    block: SphairahedronAuthored,
  ): SphairahedronConstruction {
    const resolution = resolveSphairahedron(block);
    if (!resolution.ok) throw new Error(resolution.reasons.join("; "));
    return resolution.construction;
  }

  it("leaves a key without a construction byte-identical to the one-argument key", () => {
    const spec = baseSpec();
    expect(surfaceComputeForceFrameKey(spec, null, null)).toBe(
      surfaceComputeForceFrameKey(spec),
    );
  });

  it("changes whenever the resolved construction changes, and not otherwise", () => {
    const spec = baseSpec();
    const plain = surfaceComputeForceFrameKey(spec, null, null);
    const key = surfaceComputeForceFrameKey(
      spec,
      null,
      construction({ family: "cube1", za: 0.5, zb: 1.0 }),
    );
    expect(key).not.toBe(plain);
    // An absent-default modulus and its explicit value key IDENTICALLY
    // (the defaults-must-match rule — the packer's own absent reading).
    expect(
      surfaceComputeForceFrameKey(
        spec,
        null,
        construction({ family: "cube1" }),
      ),
    ).toBe(key);
    // A modulus edit repaints every hit.
    expect(
      surfaceComputeForceFrameKey(
        spec,
        null,
        construction({ family: "cube1", za: 0.55, zb: 1.0 }),
      ),
    ).not.toBe(key);
    // A sphere (finite) edit repaints every hit.
    expect(
      surfaceComputeForceFrameKey(
        spec,
        null,
        construction({
          family: "cube1",
          za: 0.5,
          zb: 1.0,
          inversion: { cx: 0.1, cy: -1, cz: 0, r: 0.8 },
        }),
      ),
    ).not.toBe(key);
  });

  it("tells a 3D construction from the native 4D one", () => {
    const spec = baseSpec();
    expect(
      surfaceComputeForceFrameKey(
        spec,
        null,
        construction({ family: "tetra333" }),
      ),
    ).not.toBe(
      surfaceComputeForceFrameKey(
        spec,
        null,
        construction({ family: "tetra4" }),
      ),
    );
  });
});
