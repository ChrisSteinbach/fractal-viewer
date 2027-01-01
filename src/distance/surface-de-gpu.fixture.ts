import type { Transform, ShapeSpec } from "../shape/types";
import type { SurfaceGpuKernelOptions } from "./surface-de-gpu-options";
import type { SurfaceDE } from "../bounds/surface-de-state";
import type { SurfaceDE4 } from "../bounds/surface-de-state-4d";
import type { SurfaceGpuShadeParams } from "./surface-de-gpu-shade";
import type { SurfaceGpu4View } from "./surface-de-gpu-pack4";

/** A proper quarter-turn plus translation whose forward and inverse rows are
 * deliberately different. The exact 0/1 coefficients make the storage
 * orientation assertions readable while the translation distinguishes
 * forward escape links from inverse descent records. */
export const POST_WIRE_AFFINE: NonNullable<Transform["post"]> = {
  m: [0, 1, 0, -1, 0, 0, 0, 0, 1],
  t: [0.25, -0.5, 0.75],
};

export const POST_WIRE_INVERSE_3 = [
  0, -1, 0, -0.5, 1, 0, 0, -0.25, 0, 0, 1, -0.75,
];

export const POST_WIRE_FORWARD_3 = [
  0, 1, 0, 0.25, -1, 0, 0, -0.5, 0, 0, 1, 0.75,
];

export const POST_WIRE_INVERSE_4 = [
  0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, -0.5, -0.25, -0.75, 0,
];

export const POST_WIRE_FORWARD_4 = [
  0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0.25, -0.5, 0.75, 0,
];

/** Powers-of-two anisotropic post: its sigmaMin 0.5 makes the fold region
 * floor's spare-lane scale distinguishable from the absent-post identity. */
export const POST_WIRE_SCALED: NonNullable<Transform["post"]> = {
  m: [0.5, 0, 0, 0, 1, 0, 0, 0, 2],
  t: [0.25, -0.5, 0.75],
};

export function normalizeSignedZero(values: Float32Array): number[] {
  return Array.from(values, (value) => (value === 0 ? 0 : value));
}

/** Two-map pure-boxfold system (the pure-fold shape used throughout
 * surface-de.test.ts and scripts/harness-profiles.ts's foldBoxfoldPair) — a
 * minimal ELIGIBLE fold system, so buildSurfaceDE gives a real SurfaceDE with
 * non-trivial per-map fold fields to pin the packer's byte layout against. */
export function foldSystemTransforms(): Transform[] {
  return [
    {
      id: 0,
      position: [0.4, 0.1, 0],
      rotation: [0.3, 0.2, 0],
      scale: [0.45, 0.45, 0.45],
      variations: [{ type: "boxfold", weight: 1 }],
    },
    {
      id: 1,
      position: [-0.35, -0.2, 0.3],
      rotation: [0, 0.5, 0.1],
      scale: [0.5, 0.5, 0.5],
      variations: [{ type: "boxfold", weight: 0.9 }],
    },
  ];
}

/** Pure-spherefold FINAL transform (rotated/offset affine part, non-unit
 * weight) — gives `SurfaceDE.foldFinal` a real, BUILT lens, so the packer's
 * identity-final-under-the-lens contract and the 208+ block are pinned
 * against `buildSurfaceDE`'s own output rather than a hand-crafted object
 * (the fold-lens port's stage B). */
export function spherefoldFinalTransform(withPost = false): Transform {
  return {
    id: 98,
    position: [0.12, -0.05, 0.08],
    rotation: [0.3, 0.1, -0.2],
    scale: [0.9, 0.9, 0.9],
    variations: [{ type: "spherefold", weight: 0.9 }],
    ...(withPost ? { post: POST_WIRE_SCALED } : {}),
  };
}

/** The canonical single-map Mandelbox shape (escape-de.test.ts's fixture) —
 * a minimal ELIGIBLE escape system, so buildEscapeDE gives a real EscapeDE
 * to pin the ESCAPE core packer/generator against. */
export function canonicalMandelbox(): Transform {
  return {
    id: 0,
    position: [0.4, 0.3, 0.2],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    variations: [{ type: "mandelbox", weight: 2 }],
  };
}

/** A second, DIFFERENT link for the chain fixtures: a rotated
 * boxfold at weight 1.6 — a different fold kind, weight and matrix from
 * {@link canonicalMandelbox}, so a packer that wrote the head link n times
 * (or read slot 0 every step) could not pass. */
export function rotatedBoxfold(): Transform {
  return {
    id: 1,
    position: [0, 0, 0],
    rotation: [0, 0.35, 0],
    scale: [1, 1, 1],
    variations: [{ type: "boxfold", weight: 1.6 }],
  };
}

/** Default kernel-generator options, overridable per test — mirrors
 * chaos-gpu.test.ts's baseSpec() convention. */
export function kernelOpts(
  overrides: Partial<SurfaceGpuKernelOptions> = {},
): SurfaceGpuKernelOptions {
  return {
    mode: "eval",
    width: 4,
    workgroupSize: 32,
    sharedFrontier: false,
    bnbStage2: false,
    ...overrides,
  };
}

export function withSchedule3(
  de: SurfaceDE,
  scheduleMapCount = 2,
  depth = 2,
): SurfaceDE {
  return {
    ...de,
    schedule: {
      maps: Array.from({ length: scheduleMapCount }, () => ({ ...de.maps[0] })),
      depth,
      bounds: [
        {
          center: [4, 5, 6] as [number, number, number],
          radius: 11,
          escapeRadius: 22,
        },
        {
          center: [1, 2, 3] as [number, number, number],
          radius: 7,
          escapeRadius: 14,
        },
        {
          center: de.boundCenter,
          radius: de.boundingRadius,
          escapeRadius: de.escapeRadius,
        },
      ].slice(0, depth + 1),
    },
  };
}

export function withSchedule4(
  de: SurfaceDE4,
  scheduleMapCount = 2,
  depth = 2,
): SurfaceDE4 {
  return {
    ...de,
    schedule: {
      maps: Array.from({ length: scheduleMapCount }, () => ({ ...de.maps[0] })),
      depth,
      bounds: [
        { radius: 11, escapeRadius: 22 },
        { radius: 7, escapeRadius: 14 },
        { radius: de.boundingRadius, escapeRadius: de.escapeRadius },
      ].slice(0, depth + 1),
    },
  };
}

export const CONDENSATION_SPHERE: ShapeSpec = {
  parts: [
    {
      primitive: { kind: "sphere", radius: 0.5 },
      combine: "union",
    },
  ],
};

export const CONDENSATION_BOX: ShapeSpec = {
  parts: [
    {
      primitive: { kind: "box", half: [0.2, 0.3, 0.4] },
      combine: "union",
    },
  ],
};

export const MESH_SHAPE: ShapeSpec = {
  parts: [
    {
      primitive: { kind: "mesh", meshId: "star-prism-v1" },
      combine: "union",
    },
  ],
};

/** One recursive map plus two base emitters. Order 3 expands only the
 * emitter records (six total) while preserving two unique shade slots. */
export function condensationTransforms(): Transform[] {
  return [
    {
      id: 0,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [0.45, 0.45, 0.45],
      variations: [],
    },
    {
      id: 1,
      position: [0.5, 0, 0],
      rotation: [0, 0, 0.2],
      scale: [0.25, 0.25, 0.25],
      variations: [],
      emitter: CONDENSATION_SPHERE,
    },
    {
      id: 2,
      position: [-0.35, 0.2, 0],
      rotation: [0.1, 0.2, 0],
      scale: [0.2, 0.2, 0.2],
      variations: [],
      emitter: CONDENSATION_BOX,
    },
  ];
}

/** Full ShadeParams inputs (march "unproject" + mode "shade"),
 * overridable per test — distinct exactly-representable values per field
 * so any offset mixup shows up as the wrong value, not a coincidental
 * match. */
export function shadeParams(
  overrides: Partial<SurfaceGpuShadeParams> = {},
): SurfaceGpuShadeParams {
  return {
    invProjView: Array.from({ length: 16 }, (_, k) => k + 0.5),
    lightDir: [0.25, 0.5, -0.75],
    ambient: 0.22,
    bgTop: [0.05, 0.075, 0.125],
    bgBottom: [0.01, 0.02, 0.03],
    colorSpeed: 0.5,
    tracePixelEps: 0.0019,
    colorSource: 3,
    shadowSteps: 24,
    aoTaps: 5,
    dither: true,
    bgOffset: [12, 34],
    bgExtent: [640, 480],
    bgCenter: [0.5, 0.5],
    bgScale: [1.25, 0.8],
    bgShape: 1,
    ...overrides,
  };
}

/** Two-map 4D system, the second map's w block making the system genuinely
 * 4D (not a flat 3D lift) — a minimal ELIGIBLE system for buildSurfaceDE4,
 * so the affine4 packer's byte layout is pinned against a real SurfaceDE4
 * (mirrors surface-de-4d.test.ts's map4 idiom, lifted to two maps). */
export function fourDSystemTransforms(): Transform[] {
  return [
    {
      id: 0,
      position: [0.3, 0.1, -0.2],
      rotation: [0.2, 0.1, 0],
      scale: [0.5, 0.5, 0.5],
    },
    {
      id: 1,
      position: [-0.25, 0.2, 0.1],
      rotation: [0, 0.3, 0.1],
      scale: [0.45, 0.45, 0.45],
      w: { position: 0.4, rotation: { xw: 0.3 } },
    },
  ];
}

/** Two-map 4D system whose BASE maps FOLD — the 3D
 * foldSystemTransforms() shape with a genuine w block, and deliberately
 * non-unit boxfold weights so `foldInvW` (1/w) and `foldSigma` (|w|·sigmaMin)
 * land away from the affine defaults 1 / sigmaMin that would let a lane
 * swap hide. The routing key `deHasFolds4` sends this system to
 * `descendFold4` on the CPU and to `core: "fold4"` on the GPU. */
export function fourDFoldSystemTransforms(): Transform[] {
  return [
    {
      id: 0,
      position: [0.4, 0.1, 0],
      rotation: [0.3, 0.2, 0],
      scale: [0.45, 0.45, 0.45],
      variations: [{ type: "boxfold", weight: 1.25 }],
    },
    {
      id: 1,
      position: [-0.35, -0.2, 0.3],
      rotation: [0, 0.5, 0.1],
      scale: [0.5, 0.5, 0.5],
      variations: [{ type: "boxfold", weight: 0.9 }],
      w: { position: 0.4, rotation: { xw: 0.3 } },
    },
  ];
}

/** Two-map 4D system whose base maps SPHEREFOLD — the fold family whose
 * mid branch is an inversion, so `slabExact4` refuses it and a slab query
 * is unsound (surface-de-4d.ts). Mirrors that module's own
 * pureSpherefoldPair4 fixture; used here to pin the packer's slab guard. */
export function fourDSpherefoldSystemTransforms(): Transform[] {
  return [
    {
      id: 0,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [0.2, 0.2, 0.2],
      variations: [{ type: "spherefold", weight: 1 }],
      w: { position: 0.2, rotation: { yw: 0.2 } },
    },
    {
      id: 1,
      position: [-0.1, 0.1, -0.05],
      rotation: [0, 0, 0],
      scale: [0.22, 0.22, 0.22],
      variations: [{ type: "spherefold", weight: 0.9 }],
      w: { position: -0.2, rotation: { yw: 0.2 } },
    },
  ];
}

/** A boxfold FINAL lens over a 4D base — the 4D lens archetype,
 * mirroring surface-de-4d.test.ts's boxfoldFinal4(). The SMALL weight
 * matters: `u = p/w` reaches past the fold planes, so the non-identity
 * branches carry real geometry instead of degenerating to the affine part,
 * and boxfold is the ONE fold family a slab query survives (slabExact4). */
export function fourDBoxfoldFinalTransform(withPost = false): Transform {
  return {
    id: 99,
    position: [0.15, -0.1, 0.05],
    rotation: [0.2, 0.3, 0.1],
    scale: [0.9, 0.9, 0.9],
    variations: [{ type: "boxfold", weight: 0.55 }],
    ...(withPost ? { post: POST_WIRE_SCALED } : {}),
    w: { position: 0.1, rotation: { yw: 0.2 } },
  };
}

/** Default SurfaceGpu4View, overridable per test — mirrors kernelOpts()'s
 * convention. Identity rotor, zero-thickness slice (the shipped default,
 * point-query value for value). */
export function view4(
  overrides: Partial<SurfaceGpu4View> = {},
): SurfaceGpu4View {
  return {
    rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    w0: 0,
    sliceHalfW: 0,
    ...overrides,
  };
}

/** The textbook Mandelbulb map — a lone pure triplex power at the
 * identity affine part, which is what `analyzeBulbSystem` admits and what
 * a preset would ship. */
export function canonicalBulb(): Transform {
  return {
    id: 0,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    variations: [{ type: "bulb", weight: 1 }],
  };
}

// -----------------------------------------------------------------------
// The ESCAPE4 core's packers -- packEscape4GpuParams/
// packEscape4GpuMaps, `core: "escape4"`'s wire one dimension up from the
// 3D escape packers above. Fixtures mirror escape-de-4d.test.ts's own
// (duplicated per this file's DAMP convention -- test files stay isolated
// from one another).
// -----------------------------------------------------------------------

/** The 4D escape-time family's canonical single-map Mandelbox
 * (escape-de-4d.test.ts's own canonicalMandelbox() shape) -- non-contracting
 * at the classic weight, so it is this render mode's on every gate it
 * reaches. */
export function escape4Mandelbox(
  overrides: Partial<Transform> = {},
): Transform {
  return {
    id: 0,
    position: [0.4, 0.3, 0.2],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    variations: [{ type: "mandelbox", weight: 2 }],
    ...overrides,
  };
}

/** A second, DIFFERENT link for the escape4 chain fixtures: a rotated
 * boxfold carrying a genuine w-mixing rotation, so the chain reaches out of
 * the w = 0 hyperplane (the point of this render mode) and a packer that
 * wrote the head link n times (or read slot 0 every step) could not pass. */
export function escape4RotatedBoxfold(): Transform {
  return {
    id: 1,
    position: [0, 0, 0],
    rotation: [0, 0.35, 0],
    scale: [1, 1, 1],
    variations: [{ type: "boxfold", weight: 1.6 }],
    w: { position: 0.2, rotation: { xw: 0.25 } },
  };
}
