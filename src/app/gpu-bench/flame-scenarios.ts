/**
 * The systems that Flame's kernels are compared on, and how each is seen: the
 * roster, its fixtures and what a scenario may set.
 *
 * The 4D scenarios cover all four kinds of colour a 4D flame has and both states
 * of the soft slice along w, whose weight is the one thing that the 4D kernel
 * adds to the accumulation. `scripts/gpu-ci-impact.ts` reads the names and
 * dimensions out of {@link SCENARIOS} as it is written here, so they are literals.
 */
import { buildBalloonFromBall } from "../../fractal/balloon";
import type { Balloon } from "../../fractal/balloon";
import type { PositionAxisColors } from "../../fractal/color";
import type { FlameBalloonEcho } from "../../fractal/flame";
import type { FlamePaletteId } from "../../fractal/palette";
import { resolvePointTilingPlan } from "../../fractal/point-tiling-plan";
import type { PointTilingPlan } from "../../fractal/point-tiling-plan";
import { barnsleyFern, hyperfern } from "../../fractal/presets-fern";
import {
  doubleRotation,
  mengerSponge,
  pentatope,
  sierpinskiTetrahedron,
} from "../../fractal/presets-flakes";
import {
  fernSpongeIsolated,
  fernSpongeLeak,
  gearworks,
} from "../../fractal/presets-compositions";
import { swirlFlame } from "../../fractal/presets-flame";
import { prepareSurface } from "../../fractal/surface-de-prepare";
import { prepareSurface4 } from "../../fractal/surface-de-prepare-4d";
import { surfaceOriginVisibleRadius } from "../../fractal/surface-de-state";
import { resolveTiling } from "../../fractal/tiling";
import type {
  DepthLift,
  FourDColorMode,
  HybridSchedule,
  Rotation4,
  SymmetryParams,
  Transform,
} from "../../fractal/types";
import type { Vec3, Vec4 } from "../../fractal/vec";

export interface ScenarioDef3D {
  kind: "3d";
  name: string;
  transforms: Transform[];
  finalTransform: Transform | null;
  symmetry: SymmetryParams;
  paletteId: FlamePaletteId;
  cameraPos: [number, number, number];
  lookAt: [number, number, number];
  /** Optional production balloon payload. One scenario carries it so the
   * equal-N CPU/GPU image agreement gate covers the weighted second splat,
   * tint, and f32 inversion floor instead of only compiling that branch. */
  balloonEcho?: FlameBalloonEcho;
  /** Independent echo gradient. Present on the balloon scenario so the
   * agreement gate also pins source-radius lookup before tint/weight. */
  balloonPaletteId?: Exclude<FlamePaletteId, "legacy">;
  /**
   * Optional scheduled-hybrid post-word block (`types.ts`'s
   * `HybridSchedule`): B's affine maps + depth, fed identically to the CPU
   * oracle's `prepareChaosGame` and the GPU packer, so the agreement gate
   * pins the kernel's plot-time schedule stage — its per-level draw, the
   * post-word -> lens order, and the appended B slots.
   */
  schedule?: HybridSchedule;
  /** Optional depth lift (`depth-lift.ts`), shared by the CPU oracle's
   * prepare and the GPU packer — pins the kernel's color walk without a
   * LUT and its plot-time z offset. */
  depthLift?: DepthLift;
  /** Optional plot-time image plan, shared by the CPU oracle and production
   * backend. Finite images compose with symmetry and Balloon. */
  pointTilingPlan?: PointTilingPlan;
  /**
   * Per-scenario override of `AGREEMENT_MAE_THRESHOLD`. The equal-N MAE
   * between two INDEPENDENT samplings of the same attractor never reaches 0
   * — it has a Monte-Carlo noise floor that is a property of the SCENARIO
   * (how much of the frame is sparse, few-hits-per-bucket haze, where one
   * hit of shot noise is a large tone-mapped delta), not of the kernels.
   * The compact-filament presets floor around ~0.3 (measured in the GPU
   * flame-accumulation spike), which is what the default threshold's 1.0
   * was calibrated against; a diffuse scenario with a higher measured floor
   * documents it and overrides here rather than loosening the bar for
   * everyone.
   */
  maeThreshold?: number;
  /** Optional normalized-hit-field total-variation bar. See
   * {@link ComparisonMetrics.densityTv}: intended for a scenario whose defect
   * is a local density redistribution that the tone-map can compress away. */
  densityTvThreshold?: number;
  /** Equal-N budget in `EQUAL_N_CALL_ITERATIONS` calls, 1..3 (absent: the
   * calibrated 3, 50,331,648 iterations). Fewer calls only with this
   * scenario's noise floor re-measured at the smaller budget
   * (`resolveEqualNCalls`, docs/gpu-agreement-ci.md "Per-scenario equal-N
   * budgets"). */
  equalNCalls?: number;
}

/**
 * A 4D scenario: a 3D-authored preset lifted per-map through
 * `toTransform4` (exactly how the app's own 4D mode builds its Transform4
 * set — see main.ts's `fourDRenderSnapshot`), viewed through a frozen
 * `rotationMatrix4(rotation)` tumble. `paletteId` and `colorMode` reproduce
 * the session's `buildFourDColor` precedence: a non-`"legacy"` palette wins
 * (structural coloring); `"legacy"` dispatches on `colorMode`. The camera is
 * derived from the scenario's own explorer cloud (see {@link prepare4D})
 * rather than authored per scenario — a fixed offset direction at a
 * radius-proportional distance frames any system at any tumble.
 */
export interface ScenarioDef4D {
  kind: "4d";
  name: string;
  system: () => Transform[];
  finalTransform: Transform | null;
  /** Kaleidoscope symmetry (the 4D kaleidoscope lit this path) — spelled
   * out per scenario exactly like {@link ScenarioDef3D.symmetry}, so an
   * order-1 leg says so rather than defaulting silently. */
  symmetry: SymmetryParams;
  rotation: Rotation4;
  paletteId: FlamePaletteId;
  colorMode: FourDColorMode;
  /** Shared Height/Radius/Position contrast exponent. */
  colorGamma?: number;
  /** Position mode's custom XYZ axis colors. */
  positionAxisColors?: PositionAxisColors;
  /** The "radius" color mode's ramp palette — the `fourD` start block's
   * `rampPalette`, minus the custom-payload arm the bench doesn't author.
   * Omitted = `"legacy"` (the built-in warm→cool ramp); only the radius
   * mode reads it. */
  rampPalette?: FlamePaletteId;
  sliceOn: boolean;
  sliceCenter: number;
  sliceWidth: number;
  sliceRelativeColor: boolean;
  /** Add the production echo around the explorer cloud's exact 4D enclosing
   * ball after rotor projection. The ball itself is derived in prepare4D,
   * where the cloud and its centre/radius are available. */
  balloonEcho?: Omit<FlameBalloonEcho, "balloon"> & {
    radiusMultiple: number;
  };
  /** Independent echo gradient; same contract as the 3D field. */
  balloonPaletteId?: Exclude<FlamePaletteId, "legacy">;
  /** See {@link ScenarioDef3D.schedule} — same block, one dimension up:
   * the flat 3D form both the 4D prepare and the 4D packer lift through
   * `toTransform4`. */
  schedule?: HybridSchedule;
  /** See {@link ScenarioDef3D.depthLift}; both amounts — pins the 4D
   * kernel's z offset, its per-map w sheet and the w pin's slot rows. */
  depthLift?: DepthLift;
  /** True raw-xyzw point images before the frozen bench tumble/slice. */
  pointTilingPlan?: PointTilingPlan;
  /** Certified origin ball for finite Balloon agreement. This also pins the
   * production tiled rotor pivot and signed-w amplitude independently of the
   * sampled explorer cloud used by historical scenarios. */
  pointTilingOriginRadius?: number;
  /** See {@link ScenarioDef3D.maeThreshold} — same scenario-owned noise
   * floor override, one dimension up. */
  maeThreshold?: number;
  /** See {@link ScenarioDef3D.densityTvThreshold}. */
  densityTvThreshold?: number;
  /** See {@link ScenarioDef3D.equalNCalls}. */
  equalNCalls?: number;
}

export type ScenarioDef = ScenarioDef3D | ScenarioDef4D;

const SIERPINSKI_CAMERA: Pick<ScenarioDef3D, "cameraPos" | "lookAt"> = {
  cameraPos: [2.5, 1.8, 2.5],
  lookAt: [0, 0.4, 0],
};

/** The preset re-centers Barnsley's coordinates (FERN_SCALE 0.3 around
 * FERN_CENTER — see presets-fern.ts), so the fern spans roughly ±0.75 x ±1.5
 * around the origin; a straight-on close camera frames it fully. Shared by
 * the two fern scenarios (`fern` and `xform-color`), which differ
 * only in their color authoring — the same framing keeps them visually
 * comparable in the bench's own screenshots. */
const FERN_CAMERA: Pick<ScenarioDef3D, "cameraPos" | "lookAt"> = {
  cameraPos: [0, 0, 4.2],
  lookAt: [0, 0, 0],
};

function benchPointTilingPlan(
  dimension: 3 | 4,
  kind: "finite" | "lattice",
  opts: { cellScale?: number; empty?: boolean } = {},
): PointTilingPlan {
  // Every active agreement leg carries a packed analytic clip. The ordinary
  // fixture uses a deliberately generous ball so the clip branch is live
  // without changing the carrier under test; the empty leg moves that same
  // ball away from the whole attractor.
  const clip = {
    parts: [
      {
        primitive: { kind: "sphere" as const, radius: opts.empty ? 0.25 : 4 },
        combine: "union" as const,
        ...(opts.empty ? { pose: { offset: [100, 100, 100] as Vec3 } } : {}),
      },
    ],
  };
  const resolved =
    kind === "finite"
      ? resolveTiling({ group: dimension === 3 ? "a3" : "f4", clip })
      : resolveTiling(
          { kind: "lattice", cellScale: opts.cellScale ?? 1, clip },
          2,
        );
  const plan = resolvePointTilingPlan(resolved, dimension);
  if (!plan) throw new Error("GPU bench point-tiling plan did not resolve");
  return plan;
}

/** Two contractive 4D maps whose whole attractor sits strictly inside the
 * frozen F4 chamber. That makes the maximal-order bench leg concentrated
 * rather than waiting roughly 1/1152 attempts for an unrelated preset to
 * wander into canonical content. The two fixed points differ in every axis,
 * including w, so the replicated images still exercise the true F4 action. */
function f4ChamberDust(): Transform[] {
  const scale = 0.16;
  const fixedPoints: Vec4[] = [
    [0.085, 0.16, 0.395, 0.89],
    [0.1, 0.175, 0.41, 0.905],
  ];
  return fixedPoints.map((point, id) => ({
    id,
    position: [
      (1 - scale) * point[0],
      (1 - scale) * point[1],
      (1 - scale) * point[2],
    ],
    rotation: [0, 0, 0],
    scale: [scale, scale, scale],
    w: { position: (1 - scale) * point[3], scale },
    colorIndex: id,
  }));
}

/** The widest legal point-family composition: an emitter table (including a
 * catalog mesh), non-trivial xaos rows, a scheduled affine post-word, a final
 * lens, an analytic clip and finite image selection. Separate scenarios pin
 * the finite Balloon and kaleidoscope compositions. */
function tiledMultiSystem(): Transform[] {
  const chaosRows = [
    [1, 0.25, 0.05],
    [0.1, 1, 0.2],
    [0.3, 0.15, 1],
  ];
  return emitterMenagerie().map((transform, index) => ({
    ...transform,
    chaos: chaosRows[index],
  }));
}

const TILED_MULTI_SYSTEM_FINAL: Transform = {
  id: 90,
  position: [0.05, -0.04, 0.02],
  rotation: [0.08, -0.05, 0.12],
  scale: [0.92, 0.88, 0.9],
};

const TILED_MULTI_SYSTEM_SCHEDULE: HybridSchedule = {
  transforms: [
    {
      id: 91,
      position: [-0.12, 0.02, 0],
      rotation: [0, 0, 0.1],
      scale: [0.84, 0.8, 0.82],
    },
    {
      id: 92,
      position: [0.14, -0.03, 0.02],
      rotation: [0, 0, -0.08],
      scale: [0.8, 0.86, 0.83],
    },
  ],
  depth: 2,
};

/** A fixed w-mixing tumble shared by the 4D scenarios — three plane angles
 * chosen to genuinely rotate w into view (nonzero xw/yw/zw), so the
 * projected cloud, the signed-w signal, and therefore the wRamp/slice legs
 * all actually depend on the 4D machinery rather than degenerating to a
 * w-dropped 3D render. */
const BENCH_TUMBLE: Rotation4 = { xy: 0.35, xw: 0.65, yw: 0.4, zw: 0.55 };

/** The overlapping-emitter pair's direct density gate. Reduced 5M-iteration,
 * 480x270-display CPU controls read 0.0094-0.0097 in both dimensions; an
 * intentionally UNCORRECTED part mixture reads 0.078-0.080. The real equal-N
 * leg has ten times as many samples, so 0.03 keeps generous shot-noise margin
 * while still refusing the old unconditional sampler by more than 2.5x.
 * The corrected 50.3M equal-N SwiftShader run measured 0.005883 in 3D and
 * 0.005872 in 4D (2026-08-26), both comfortably below the control-derived
 * bar. */
const EMITTER_OVERLAP_DENSITY_TV_THRESHOLD = 0.03;

/**
 * The "variation zoo" — three contractive maps that between them
 * enable all 12 VariationTypes exactly once (4 lanes each), so one scenario
 * pins every hand-written WGSL variation formula against the CPU oracle's
 * variations.ts. Grouping is deliberate: the origin-divergent warps
 * (spherical, spiral) sit on one map, blended with bounded ones, so the
 * occasional origin-adjacent point escapes and reseeds (identically on both
 * sides) instead of the whole system blowing up. Non-1 weights exercise the
 * weighted binary-search pick, including the 3D kernel's.
 */
function variationZoo(): Transform[] {
  return [
    {
      id: 0,
      position: [0.4, 0.15, 0.2],
      rotation: [0.3, 0.2, 0.4],
      scale: [0.55, 0.55, 0.55],
      weight: 2,
      variations: [
        { type: "linear", weight: 0.35 },
        { type: "sinusoidal", weight: 0.55 },
        { type: "swirl", weight: 0.4 },
        { type: "bubble", weight: 0.6 },
      ],
    },
    {
      id: 1,
      position: [-0.35, 0.3, -0.15],
      rotation: [0.1, 0.5, 1.1],
      scale: [0.5, 0.5, 0.5],
      weight: 1,
      variations: [
        { type: "polar", weight: 0.6 },
        { type: "handkerchief", weight: 0.35 },
        { type: "heart", weight: 0.35 },
        { type: "disc", weight: 0.55 },
      ],
    },
    {
      id: 2,
      position: [0.1, -0.4, 0.3],
      rotation: [0.7, 0.15, 0.25],
      scale: [0.5, 0.5, 0.5],
      weight: 1.5,
      variations: [
        { type: "spherical", weight: 0.45 },
        { type: "horseshoe", weight: 0.4 },
        { type: "spiral", weight: 0.3 },
        { type: "julia", weight: 0.5 },
      ],
    },
  ];
}

/**
 * A gentle final-transform lens (small rotation, mild sinusoidal
 * fold) for the zoo scenarios — pins the kernels' hasFinal slot path
 * (applySlot on the lens slot, adopt-only-if-finite), which no other
 * scenario exercises in either dimension.
 */
function variationZooLens(): Transform {
  return {
    id: 99,
    position: [0.05, -0.05, 0.1],
    rotation: [0.15, 0.35, 0.1],
    scale: [0.85, 0.85, 0.85],
    variations: [
      { type: "linear", weight: 0.75 },
      { type: "sinusoidal", weight: 0.3 },
    ],
  };
}

/** A final lens that only RECOLORS: identity geometry, no variations, so the
 * scenario's framing and density are its lens-free ones, while every plotted
 * point's palette coordinate blends partway (default speed 0.4) toward a
 * slot (default 0.85) far from the orbit's own walk. Pins the kernels' plot-time final-color
 * blend — read off the lens slot's colorIndex/colorSpeed words — against
 * the CPU oracles' `pc` blend; no other scenario's lens authors the pair, so
 * a kernel that ignored it would otherwise pass the whole suite. Measured
 * on the RX 7900 XTX (`--display=:0`, quiet): with the blend, `xform-color`
 * maeRGB 0.07 and `hyperfern-structural` 0.32; with the kernels' blend
 * disabled, 6.25 and 2.70 — both well past the 1.0 cap. */
function recolorLens(colorIndex = 0.85, colorSpeed = 0.4): Transform {
  return {
    id: 98,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    colorIndex,
    colorSpeed,
  };
}

/** The zoo lifted to 4D — the same three maps with w-mixing blocks
 * (a w rotation, a w offset + rotation, an independent w scale), so the 4D
 * kernel's variations4 lanes run over genuinely 4D orbits. */
function variationZoo4(): Transform[] {
  const [t0, t1, t2] = variationZoo();
  return [
    { ...t0, w: { rotation: { xw: 0.45 } } },
    { ...t1, w: { position: 0.3, rotation: { yw: 0.3 } } },
    { ...t2, w: { scale: 0.6 } },
  ];
}

/** The measured five-family flam3 fidelity batch. Each map keeps a linear
 * contraction beside the new warp so the equal-N image comparison measures
 * formulas and packing rather than an escape-dominated cloud. Bipolar and
 * PDJ use non-classic parameters; the rings map has a nonzero pre-affine x
 * translation because flam3 var21 reads that transform coefficient. */
function exactFlam3Batch(): Transform[] {
  return [
    {
      id: 0,
      position: [0.38, 0.12, 0.16],
      rotation: [0.12, -0.08, 0.2],
      scale: [0.38, 0.34, 0.36],
      weight: 1.2,
      variations: [
        { type: "linear", weight: 0.55 },
        { type: "bipolar", weight: 0.16, bipolarShift: 0.37 },
        { type: "diamond", weight: 0.22 },
      ],
    },
    {
      id: 1,
      position: [-0.34, 0.28, -0.14],
      rotation: [-0.18, 0.11, -0.16],
      scale: [0.35, 0.39, 0.33],
      weight: 0.9,
      variations: [
        { type: "linear", weight: 0.5 },
        { type: "ex", weight: 0.18 },
        {
          type: "pdj",
          weight: 0.2,
          pdjA: 1.3,
          pdjB: -0.7,
          pdjC: 2.1,
          pdjD: -1.6,
        },
      ],
    },
    {
      id: 2,
      position: [0.27, -0.32, 0.2],
      rotation: [0.14, 0.2, -0.1],
      scale: [0.32, 0.36, 0.35],
      weight: 1.5,
      variations: [
        { type: "linear", weight: 0.58 },
        { type: "rings", weight: 0.28 },
      ],
    },
  ];
}

/** {@link exactFlam3Batch} one dimension up. Every map authors a distinct
 * w block and the frozen tumble also mixes w, so this is a genuine 4D
 * agreement leg rather than a w=0 replay of the 3D one. */
function exactFlam3Batch4(): Transform[] {
  const [t0, t1, t2] = exactFlam3Batch();
  return [
    { ...t0, w: { position: 0.18, scale: 0.72, rotation: { xw: 0.34 } } },
    { ...t1, w: { position: -0.22, scale: 0.64, rotation: { yw: -0.28 } } },
    { ...t2, w: { position: 0.12, scale: 0.58, rotation: { zw: 0.31 } } },
  ];
}

/** flam3 batch 1: fisheye, waves, gaussian_blur, rectangles, blur and
 * cylinder, two per map beside a linear contraction (the exact-flam3 leg's
 * shape). Every map sits off the origin in x AND y, so waves reads a live
 * nonzero c10/c11/c20/c21 off its own rows; rectangles authors non-unit
 * cells; the two blurs consume five and two draws inside the lane loop, so
 * the leg compares DENSITY (distributions), never points. */
function flam3Batch1(): Transform[] {
  return [
    {
      id: 0,
      position: [0.36, 0.22, 0.14],
      rotation: [0.12, -0.08, 0.35],
      scale: [0.38, 0.34, 0.36],
      weight: 1.2,
      variations: [
        { type: "linear", weight: 0.55 },
        { type: "fisheye", weight: 0.18 },
        { type: "waves", weight: 0.2 },
      ],
    },
    {
      id: 1,
      position: [-0.34, 0.28, -0.14],
      rotation: [-0.18, 0.11, -0.16],
      scale: [0.35, 0.39, 0.33],
      weight: 0.9,
      variations: [
        { type: "linear", weight: 0.5 },
        { type: "gaussian_blur", weight: 0.1 },
        {
          type: "rectangles",
          weight: 0.22,
          rectanglesX: 0.3,
          rectanglesY: 0.45,
        },
      ],
    },
    {
      id: 2,
      position: [0.27, -0.32, 0.2],
      rotation: [0.14, 0.2, -0.1],
      scale: [0.32, 0.36, 0.35],
      weight: 1.5,
      variations: [
        { type: "linear", weight: 0.58 },
        { type: "blur", weight: 0.14 },
        { type: "cylinder", weight: 0.25 },
      ],
    },
  ];
}

/** {@link flam3Batch1} one dimension up, with the exact-flam3 4D leg's w
 * blocks — genuinely w-mixing orbits, not a w=0 replay. */
function flam3Batch14(): Transform[] {
  const [t0, t1, t2] = flam3Batch1();
  return [
    { ...t0, w: { position: 0.18, scale: 0.72, rotation: { xw: 0.34 } } },
    { ...t1, w: { position: -0.22, scale: 0.64, rotation: { yw: -0.28 } } },
    { ...t2, w: { position: 0.12, scale: 0.58, rotation: { zw: 0.31 } } },
  ];
}

/** flam3 batch 2: hyperbolic, rings2, eyefish, radial_blur, perspective and
 * exponential, two per map beside a linear contraction (batch 1's shape).
 * rings2 and perspective author non-default params (pool floats, the
 * precalcs run on the CPU); radial_blur authors an angle AND reads its own
 * lane weight, the one case whose contribution is not weight-proportional;
 * its four in-lane draws make this a DENSITY leg, never points. */
function flam3Batch2(): Transform[] {
  return [
    {
      id: 0,
      position: [0.36, 0.22, 0.14],
      rotation: [0.12, -0.08, 0.35],
      scale: [0.38, 0.34, 0.36],
      weight: 1.2,
      variations: [
        { type: "linear", weight: 0.55 },
        { type: "hyperbolic", weight: 0.08 },
        { type: "eyefish", weight: 0.25 },
      ],
    },
    {
      id: 1,
      position: [-0.34, 0.28, -0.14],
      rotation: [-0.18, 0.11, -0.16],
      scale: [0.35, 0.39, 0.33],
      weight: 0.9,
      variations: [
        { type: "linear", weight: 0.5 },
        { type: "rings2", weight: 0.2, rings2Val: 0.6 },
        { type: "radial_blur", weight: 0.15, radialBlurAngle: 0.5 },
      ],
    },
    {
      id: 2,
      position: [0.27, -0.32, 0.2],
      rotation: [0.14, 0.2, -0.1],
      scale: [0.32, 0.36, 0.35],
      weight: 1.5,
      variations: [
        { type: "linear", weight: 0.58 },
        {
          type: "perspective",
          weight: 0.2,
          perspectiveAngle: 0.3,
          perspectiveDist: 2.2,
        },
        { type: "exponential", weight: 0.12 },
      ],
    },
  ];
}

/** {@link flam3Batch2} one dimension up, with batch 1's w blocks. */
function flam3Batch24(): Transform[] {
  const [t0, t1, t2] = flam3Batch2();
  return [
    { ...t0, w: { position: 0.18, scale: 0.72, rotation: { xw: 0.34 } } },
    { ...t1, w: { position: -0.22, scale: 0.64, rotation: { yw: -0.28 } } },
    { ...t2, w: { position: 0.12, scale: 0.58, rotation: { zw: 0.31 } } },
  ];
}

/** flam3 batch 3: noise, super_shape, fan, power, bent and cross, two per
 * map beside a linear contraction (batch 1's shape). super_shape authors
 * all six parameters (a six-float pool tuple, the largest yet, with rnd
 * > 0 so its in-lane draw shapes the radius); fan reads the slot's own
 * translation, so map 1 sits off the origin on both axes; power's map
 * straddles x = 0 so both of its sina branches land; noise's two draws
 * make this a DENSITY leg, never points. */
function flam3Batch3(): Transform[] {
  return [
    {
      id: 0,
      position: [0.36, 0.22, 0.14],
      rotation: [0.12, -0.08, 0.35],
      scale: [0.38, 0.34, 0.36],
      weight: 1.2,
      variations: [
        { type: "linear", weight: 0.55 },
        { type: "noise", weight: 0.2 },
        {
          type: "super_shape",
          weight: 0.18,
          superShapeRnd: 0.3,
          superShapeM: 5,
          superShapeN1: 2,
          superShapeN2: 0.3,
          superShapeN3: 0.7,
          superShapeHoles: 0.1,
        },
      ],
    },
    {
      id: 1,
      position: [-0.34, 0.28, -0.14],
      rotation: [-0.18, 0.11, -0.16],
      scale: [0.35, 0.39, 0.33],
      weight: 0.9,
      variations: [
        { type: "linear", weight: 0.5 },
        { type: "fan", weight: 0.22 },
        { type: "bent", weight: 0.15 },
      ],
    },
    {
      id: 2,
      position: [0.05, -0.32, 0.2],
      rotation: [0.14, 0.2, -0.1],
      scale: [0.32, 0.36, 0.35],
      weight: 1.5,
      variations: [
        { type: "linear", weight: 0.58 },
        { type: "power", weight: 0.16 },
        { type: "cross", weight: 0.04 },
      ],
    },
  ];
}

/** {@link flam3Batch3} one dimension up, with batch 1's w blocks. */
function flam3Batch34(): Transform[] {
  const [t0, t1, t2] = flam3Batch3();
  return [
    { ...t0, w: { position: 0.18, scale: 0.72, rotation: { xw: 0.34 } } },
    { ...t1, w: { position: -0.22, scale: 0.64, rotation: { yw: -0.28 } } },
    { ...t2, w: { position: 0.12, scale: 0.58, rotation: { zw: 0.31 } } },
  ];
}

/** flam3 batch 5: cosine, popcorn, parabola, waves2, disc2, secant2 and
 * arch beside linear contractions (batch 1's shape). parabola, waves2 and
 * disc2 author non-default params (pool floats; disc2's twist passes 2π so
 * the precalc's scaled branch lands); popcorn reads the slot's own
 * translation; secant2 and arch read their own lane weight inside the
 * formula; parabola's two draws and arch's one make this a DENSITY leg. */
function flam3Batch5(): Transform[] {
  return [
    {
      id: 0,
      position: [0.36, 0.22, 0.14],
      rotation: [0.12, -0.08, 0.35],
      scale: [0.38, 0.34, 0.36],
      weight: 1.2,
      variations: [
        { type: "linear", weight: 0.5 },
        { type: "cosine", weight: 0.12 },
        {
          type: "waves2",
          weight: 0.25,
          waves2ScaleX: 0.066,
          waves2ScaleY: 0.2,
          waves2FreqX: -2,
          waves2FreqY: 20,
        },
      ],
    },
    {
      id: 1,
      position: [-0.34, 0.28, -0.14],
      rotation: [-0.18, 0.11, -0.16],
      scale: [0.35, 0.39, 0.33],
      weight: 0.9,
      variations: [
        { type: "linear", weight: 0.5 },
        { type: "popcorn", weight: 0.2 },
        {
          type: "parabola",
          weight: 0.15,
          parabolaHeight: 1.2,
          parabolaWidth: 0.7,
        },
        { type: "arch", weight: 0.06 },
      ],
    },
    {
      id: 2,
      position: [0.05, -0.32, 0.2],
      rotation: [0.14, 0.2, -0.1],
      scale: [0.32, 0.36, 0.35],
      weight: 1.5,
      variations: [
        { type: "linear", weight: 0.55 },
        { type: "disc2", weight: 0.18, disc2Rot: 0.9, disc2Twist: 6.6 },
        { type: "secant2", weight: 0.1 },
      ],
    },
  ];
}

/** {@link flam3Batch5} one dimension up, with batch 1's w blocks. */
function flam3Batch54(): Transform[] {
  const [t0, t1, t2] = flam3Batch5();
  return [
    { ...t0, w: { position: 0.18, scale: 0.72, rotation: { xw: 0.34 } } },
    { ...t1, w: { position: -0.22, scale: 0.64, rotation: { yw: -0.28 } } },
    { ...t2, w: { position: 0.12, scale: 0.58, rotation: { zw: 0.31 } } },
  ];
}

/** flam3 batch 4: flower, blob, pre_blur, ngon, fan2 and pie beside
 * linear contractions (batch 1's shape). Every parameter family authors
 * non-default values (pool floats); pre_blur rides the slot's preBlurWeight
 * stage on map 1, jittering what its linear and fan2 lanes read; flower's
 * one draw, pie's three and pre_blur's five make this a DENSITY leg. */
function flam3Batch4(): Transform[] {
  return [
    {
      id: 0,
      position: [0.36, 0.22, 0.14],
      rotation: [0.12, -0.08, 0.35],
      scale: [0.38, 0.34, 0.36],
      weight: 1.2,
      variations: [
        { type: "linear", weight: 0.5 },
        { type: "flower", weight: 0.12, flowerPetals: 3, flowerHoles: 0.2 },
        {
          type: "blob",
          weight: 0.2,
          blobLow: 0.3,
          blobHigh: 1.1,
          // Odd on purpose: at an even count sin(n·(π/2 - a)) = ±sin(n·a)
          // and flam3's swapped atan2(x, y) is indistinguishable from
          // atan2(y, x) (measured: a swapped kernel passed at waves 6).
          blobWaves: 5,
        },
      ],
    },
    {
      id: 1,
      position: [-0.34, 0.28, -0.14],
      rotation: [-0.18, 0.11, -0.16],
      scale: [0.35, 0.39, 0.33],
      weight: 0.9,
      variations: [
        { type: "pre_blur", weight: 0.08 },
        { type: "linear", weight: 0.55 },
        { type: "fan2", weight: 0.25, fan2X: 0.5, fan2Y: 0.3 },
      ],
    },
    {
      id: 2,
      position: [0.05, -0.32, 0.2],
      rotation: [0.14, 0.2, -0.1],
      scale: [0.32, 0.36, 0.35],
      weight: 1.5,
      variations: [
        { type: "linear", weight: 0.55 },
        {
          type: "ngon",
          weight: 0.06,
          ngonSides: 5,
          ngonPower: 1,
          ngonCorners: 0.5,
          ngonCircle: 1,
        },
        {
          type: "pie",
          weight: 0.12,
          pieSlices: 5,
          pieRotation: 0.3,
          pieThickness: 0.4,
        },
      ],
    },
  ];
}

/** {@link flam3Batch4} one dimension up, with batch 1's w blocks. */
function flam3Batch44(): Transform[] {
  const [t0, t1, t2] = flam3Batch4();
  return [
    { ...t0, w: { position: 0.18, scale: 0.72, rotation: { xw: 0.34 } } },
    { ...t1, w: { position: -0.22, scale: 0.64, rotation: { yw: -0.28 } } },
    { ...t2, w: { position: 0.12, scale: 0.58, rotation: { zw: 0.31 } } },
  ];
}

/** flam3 batch 6: rays, tangent, blade, conic, split, twintrian, bent2 and
 * wedge_sph beside linear contractions (batch 1's shape). conic, split,
 * bent2 and wedge_sph author non-default params (pool floats; wedge_sph's
 * count 3 and swirl make the wedge floor step); rays, blade and twintrian
 * read their own lane weight inside the formula; the four draws (rays,
 * blade, conic, twintrian) make this a DENSITY leg. The heavy-tailed warps
 * (rays' 1/r², wedge_sph's 1/r) carry small weights so the cloud stays
 * inside the escape wall. */
function flam3Batch6(): Transform[] {
  return [
    {
      id: 0,
      position: [0.36, 0.22, 0.14],
      rotation: [0.12, -0.08, 0.35],
      scale: [0.38, 0.34, 0.36],
      weight: 1.2,
      variations: [
        { type: "linear", weight: 0.5 },
        { type: "rays", weight: 0.05 },
        { type: "tangent", weight: 0.12 },
        {
          type: "split",
          weight: 0.25,
          splitXSize: 0.8,
          splitYSize: 1.5,
        },
      ],
    },
    {
      id: 1,
      position: [-0.34, 0.28, -0.14],
      rotation: [-0.18, 0.11, -0.16],
      scale: [0.35, 0.39, 0.33],
      weight: 0.9,
      variations: [
        { type: "linear", weight: 0.5 },
        { type: "blade", weight: 0.2 },
        {
          type: "conic",
          weight: 0.2,
          conicEccentricity: 0.6,
          conicHoles: 0.2,
        },
        { type: "twintrian", weight: 0.04 },
      ],
    },
    {
      id: 2,
      position: [0.05, -0.32, 0.2],
      rotation: [0.14, 0.2, -0.1],
      scale: [0.32, 0.36, 0.35],
      weight: 1.5,
      variations: [
        { type: "linear", weight: 0.45 },
        { type: "bent2", weight: 0.2, bent2X: 2, bent2Y: -0.5 },
        {
          type: "wedge_sph",
          weight: 0.05,
          wedgeSphAngle: 0.7,
          wedgeSphHole: 0.1,
          wedgeSphCount: 3,
          wedgeSphSwirl: 0.2,
        },
      ],
    },
  ];
}

/** flam3 batch 7, the complex-function family: all fourteen beside linear
 * contractions (batch 6's shape), spread over three maps so each case is
 * live. Draw-free and parameterless, so the only things pinned are the
 * cases' own arithmetic and their pole guards: the pole-at-the-origin
 * quotients (csc, cot, csch, coth) and log carry the smallest weights, the
 * growing ones (exp, cosh, sinh) small ones, so the cloud stays inside the
 * escape wall and a near-pole point escapes on both backends alike. */
function flam3Batch7(): Transform[] {
  return [
    {
      id: 0,
      position: [0.36, 0.22, 0.14],
      rotation: [0.12, -0.08, 0.35],
      scale: [0.38, 0.34, 0.36],
      weight: 1.2,
      variations: [
        { type: "linear", weight: 0.5 },
        { type: "exp", weight: 0.06 },
        { type: "log", weight: 0.03 },
        { type: "sin", weight: 0.12 },
        { type: "cos", weight: 0.08 },
        { type: "tan", weight: 0.06 },
      ],
    },
    {
      id: 1,
      position: [-0.34, 0.28, -0.14],
      rotation: [-0.18, 0.11, -0.16],
      scale: [0.35, 0.39, 0.33],
      weight: 0.9,
      variations: [
        { type: "linear", weight: 0.5 },
        { type: "sec", weight: 0.06 },
        { type: "csc", weight: 0.02 },
        { type: "cot", weight: 0.02 },
        { type: "sinh", weight: 0.1 },
      ],
    },
    {
      id: 2,
      position: [0.05, -0.32, 0.2],
      rotation: [0.14, 0.2, -0.1],
      scale: [0.32, 0.36, 0.35],
      weight: 1.5,
      variations: [
        { type: "linear", weight: 0.45 },
        { type: "cosh", weight: 0.06 },
        { type: "tanh", weight: 0.1 },
        { type: "sech", weight: 0.06 },
        { type: "csch", weight: 0.02 },
        { type: "coth", weight: 0.02 },
      ],
    },
  ];
}

/** flam3 batch 8, the parameterless geometric warps: all nine beside
 * linear contractions, spread over three maps so each case is live.
 * square (two draws) and boarders (one draw, taken before its branch)
 * make this a DENSITY leg; loonie and scry read the lane weight, so they
 * carry weights where it shapes the map (loonie's circle radius 0.35,
 * scry's ring). foci (a pole at the origin) and polar2 (log there) carry
 * small weights, so a near-pole point escapes on both backends alike. */
function flam3Batch8(): Transform[] {
  return [
    {
      id: 0,
      position: [0.36, 0.22, 0.14],
      rotation: [0.12, -0.08, 0.35],
      scale: [0.38, 0.34, 0.36],
      weight: 1.2,
      variations: [
        { type: "linear", weight: 0.5 },
        { type: "square", weight: 0.08 },
        { type: "boarders", weight: 0.15 },
        { type: "butterfly", weight: 0.15 },
      ],
    },
    {
      id: 1,
      position: [-0.34, 0.28, -0.14],
      rotation: [-0.18, 0.11, -0.16],
      scale: [0.35, 0.39, 0.33],
      weight: 0.9,
      variations: [
        { type: "linear", weight: 0.5 },
        { type: "edisc", weight: 0.4 },
        { type: "elliptic", weight: 0.12 },
        { type: "foci", weight: 0.04 },
      ],
    },
    {
      id: 2,
      position: [0.05, -0.32, 0.2],
      rotation: [0.14, 0.2, -0.1],
      scale: [0.32, 0.36, 0.35],
      weight: 1.5,
      variations: [
        { type: "linear", weight: 0.45 },
        { type: "loonie", weight: 0.35 },
        { type: "polar2", weight: 0.05 },
        { type: "scry", weight: 0.12 },
      ],
    },
  ];
}

/** flam3 batch 9, the light-parameter warps: all seven beside linear
 * contractions with authored (non-default) parameters, so every pool tuple
 * is read: cell's size, escher's beta, modulus' and splits' pairs, stripes'
 * space/warp, whorl's twists and flux's spread. whorl and flux read the
 * lane weight (whorl's circle, flux's poles at ±w). Draw-free, but the
 * cell/modulus/splits/stripes seams make the cloud's fine structure
 * sensitive to f32, so this is judged as a DENSITY leg like the others. */
function flam3Batch9(): Transform[] {
  return [
    {
      id: 0,
      position: [0.36, 0.22, 0.14],
      rotation: [0.12, -0.08, 0.35],
      scale: [0.38, 0.34, 0.36],
      weight: 1.2,
      variations: [
        { type: "linear", weight: 0.5 },
        { type: "cell", weight: 0.12, cellSize: 0.7 },
        { type: "escher", weight: 0.15, escherBeta: 0.8 },
        { type: "modulus", weight: 0.2, modulusX: 0.6, modulusY: 0.45 },
      ],
    },
    {
      id: 1,
      position: [-0.34, 0.28, -0.14],
      rotation: [-0.18, 0.11, -0.16],
      scale: [0.35, 0.39, 0.33],
      weight: 0.9,
      variations: [
        { type: "linear", weight: 0.5 },
        { type: "splits", weight: 0.15, splitsX: 0.3, splitsY: -0.2 },
        { type: "stripes", weight: 0.2, stripesSpace: 0.4, stripesWarp: 1.5 },
      ],
    },
    {
      id: 2,
      position: [0.05, -0.32, 0.2],
      rotation: [0.14, 0.2, -0.1],
      scale: [0.32, 0.36, 0.35],
      weight: 1.5,
      variations: [
        { type: "linear", weight: 0.45 },
        { type: "whorl", weight: 0.35, whorlInside: 0.3, whorlOutside: 0.5 },
        { type: "flux", weight: 0.05, fluxSpread: 0.7 },
      ],
    },
  ];
}

/** {@link flam3Batch6} one dimension up, with batch 1's w blocks. */
/** The 3D depth-lift leg's planar flam3-import-shaped system: z pinned flat
 * (`scale.z = 0`, as every imported genome) and authored flam3 colors with
 * distinct speeds, so the LUT-less color walk is not the derived spread.
 * Sinusoidal, not spherical, on map 2: with spherical, the origin pile-up
 * (maxHits ~28k) set an equal-N maeRGB floor of 2.87 WITHOUT the lift
 * (RX 7900 XTX, 2026-12-01), past the legacy palette's MAE cap of 1 — a
 * fixture property, not a lift one, so the fixture changed, not the cap. */
function depthLiftPlanar(): Transform[] {
  return [
    {
      id: 0,
      position: [-0.42, -0.3, 0],
      rotation: [0, 0, 0.3],
      scale: [0.55, 0.5, 0],
      colorIndex: 0,
      colorSpeed: 0.7,
    },
    {
      id: 1,
      position: [0.4, -0.28, 0],
      rotation: [0, 0, -0.2],
      scale: [0.5, 0.55, 0],
      colorIndex: 1,
      colorSpeed: 0.35,
      variations: [
        { type: "linear", weight: 0.6 },
        { type: "julia", weight: 0.4 },
      ],
    },
    {
      id: 2,
      position: [0, 0.46, 0],
      rotation: [0, 0, 0.6],
      scale: [0.5, 0.5, 0],
      colorIndex: 0.3,
      variations: [
        { type: "linear", weight: 0.7 },
        { type: "sinusoidal", weight: 0.25 },
      ],
    },
  ];
}

/** The 4D pinned leg's system: planar, every map EXPANDING in xy (scale
 * ~1.6) and bounded by julia — flam3 genomes' own shape. `toTransform4`
 * gives each map a w scale of ~1.07 and julia carries w, so an UNPINNED w
 * grows to the escape wall. That is the case the depth lift's w pin
 * exists for: measured on the CPU oracle, pinned vs unpinned density TV
 * 0.43 (the unpinned run lost half its mass to escapes). A contracting
 * fixture measured 0.0002, and a kernel with the pin deleted PASSED it. */
function depthLiftExpanding(): Transform[] {
  return [
    {
      id: 0,
      position: [-0.42, -0.3, 0],
      rotation: [0, 0, 0.3],
      scale: [1.6, 1.44, 0],
      colorIndex: 0,
      colorSpeed: 0.7,
      variations: [{ type: "julia", weight: 1 }],
    },
    {
      id: 1,
      position: [0.4, -0.28, 0],
      rotation: [0, 0, -0.2],
      scale: [1.6, 1.6, 0],
      colorIndex: 1,
      colorSpeed: 0.35,
      variations: [{ type: "julia", weight: 1 }],
    },
    {
      id: 2,
      position: [0, 0.46, 0],
      rotation: [0, 0, 0.6],
      scale: [1.44, 1.6, 0],
      colorIndex: 0.3,
      variations: [
        { type: "linear", weight: 0.3 },
        { type: "julia", weight: 0.7 },
      ],
    },
  ];
}

/** The inflate legs' FLAT final lens (`scale.z = 0`, as `.flame` import
 * writes every lens): without `inflateFinal`'s pass-through it would press
 * every plotted point back onto z = 0, so a packer that skipped the lens
 * inflation draws a flat image against the oracle's 3D one. */
function inflateFlatLens(): Transform {
  return {
    id: 99,
    position: [0.05, -0.04, 0],
    rotation: [0, 0, 0.15],
    scale: [0.9, 0.9, 0],
    variations: [
      { type: "linear", weight: 0.8 },
      { type: "sinusoidal", weight: 0.4 },
    ],
  };
}

function flam3Batch64(): Transform[] {
  const [t0, t1, t2] = flam3Batch6();
  return [
    { ...t0, w: { position: 0.18, scale: 0.72, rotation: { xw: 0.34 } } },
    { ...t1, w: { position: -0.22, scale: 0.64, rotation: { yw: -0.28 } } },
    { ...t2, w: { position: 0.12, scale: 0.58, rotation: { zw: 0.31 } } },
  ];
}

/** {@link flam3Batch7} one dimension up, with batch 6's w blocks. */
function flam3Batch74(): Transform[] {
  const [t0, t1, t2] = flam3Batch7();
  return [
    { ...t0, w: { position: 0.18, scale: 0.72, rotation: { xw: 0.34 } } },
    { ...t1, w: { position: -0.22, scale: 0.64, rotation: { yw: -0.28 } } },
    { ...t2, w: { position: 0.12, scale: 0.58, rotation: { zw: 0.31 } } },
  ];
}

/** {@link flam3Batch8} one dimension up, with batch 6's w blocks. */
function flam3Batch84(): Transform[] {
  const [t0, t1, t2] = flam3Batch8();
  return [
    { ...t0, w: { position: 0.18, scale: 0.72, rotation: { xw: 0.34 } } },
    { ...t1, w: { position: -0.22, scale: 0.64, rotation: { yw: -0.28 } } },
    { ...t2, w: { position: 0.12, scale: 0.58, rotation: { zw: 0.31 } } },
  ];
}

/** flam3 batch 10, the heavy-parameter warps: all ten beside linear
 * contractions with authored (non-default) parameters, so every pool tuple
 * is read in full — mobius' eight floats included — and each map stays
 * under the slot's pool (12, 15 and 16 floats). cpow and wedge_julia draw
 * once per application; lazysusan reads the lane weight. Judged as a
 * DENSITY leg like the others. */
function flam3Batch10(): Transform[] {
  return [
    {
      id: 0,
      position: [0.36, 0.22, 0.14],
      rotation: [0.12, -0.08, 0.35],
      scale: [0.38, 0.34, 0.36],
      weight: 1.2,
      variations: [
        { type: "linear", weight: 0.5 },
        { type: "cpow", weight: 0.12, cpowR: 1.4, cpowI: 0.2, cpowPower: 2 },
        {
          type: "curve",
          weight: 0.12,
          curveXAmp: 0.8,
          curveYAmp: -0.6,
          curveXLength: 1.5,
          curveYLength: 1.2,
        },
        {
          type: "lazysusan",
          weight: 0.2,
          lazysusanSpace: 0.3,
          lazysusanTwist: 1.1,
          lazysusanSpin: 0.7,
          lazysusanX: 0.1,
          lazysusanY: -0.15,
        },
      ],
    },
    {
      id: 1,
      position: [-0.34, 0.28, -0.14],
      rotation: [-0.18, 0.11, -0.16],
      scale: [0.35, 0.39, 0.33],
      weight: 0.9,
      variations: [
        { type: "linear", weight: 0.4 },
        {
          type: "oscilloscope",
          weight: 0.15,
          oscilloscopeSeparation: 0.3,
          oscilloscopeFrequency: 1.7,
          oscilloscopeAmplitude: 0.8,
          oscilloscopeDamping: 0.6,
        },
        {
          type: "popcorn2",
          weight: 0.1,
          popcorn2X: 0.15,
          popcorn2Y: 0.1,
          popcorn2C: 2.5,
        },
        {
          type: "separation",
          weight: 0.1,
          separationX: 0.3,
          separationXInside: 0.2,
          separationY: 0.25,
          separationYInside: -0.3,
        },
        {
          type: "wedge",
          weight: 0.15,
          wedgeAngle: 1.2,
          wedgeHole: 0.1,
          wedgeCount: 3,
          wedgeSwirl: 0.4,
        },
      ],
    },
    {
      id: 2,
      position: [0.05, -0.32, 0.2],
      rotation: [0.14, 0.2, -0.1],
      scale: [0.32, 0.36, 0.35],
      weight: 1.5,
      variations: [
        { type: "linear", weight: 0.45 },
        {
          type: "wedge_julia",
          weight: 0.12,
          wedgeJuliaPower: 3,
          wedgeJuliaDist: 1,
          wedgeJuliaCount: 2,
          wedgeJuliaAngle: 1.3,
        },
        {
          type: "auger",
          weight: 0.15,
          augerFreq: 3,
          augerWeight: 0.8,
          augerSym: 0.4,
          augerScale: 0.5,
        },
        {
          type: "mobius",
          weight: 0.1,
          mobiusReA: 0.9,
          mobiusImA: 0.3,
          mobiusReB: 0.1,
          mobiusImB: -0.2,
          mobiusReC: 0.3,
          mobiusImC: -0.25,
          mobiusReD: 1.1,
          mobiusImD: 0.15,
        },
      ],
    },
  ];
}

/** {@link flam3Batch10} one dimension up, with batch 6's w blocks. */
function flam3Batch104(): Transform[] {
  const [t0, t1, t2] = flam3Batch10();
  return [
    { ...t0, w: { position: 0.18, scale: 0.72, rotation: { xw: 0.34 } } },
    { ...t1, w: { position: -0.22, scale: 0.64, rotation: { yw: -0.28 } } },
    { ...t2, w: { position: 0.12, scale: 0.58, rotation: { zw: 0.31 } } },
  ];
}

/** {@link flam3Batch9} one dimension up, with batch 6's w blocks. */
function flam3Batch94(): Transform[] {
  const [t0, t1, t2] = flam3Batch9();
  return [
    { ...t0, w: { position: 0.18, scale: 0.72, rotation: { xw: 0.34 } } },
    { ...t1, w: { position: -0.22, scale: 0.64, rotation: { yw: -0.28 } } },
    { ...t2, w: { position: 0.12, scale: 0.58, rotation: { zw: 0.31 } } },
  ];
}

/** The sparse-lane wire's round-trip fixture: every parameterized lane
 * reads its own tuple from the slot's parameter pool. Map 0 REPEATS julian
 * with two different (power, dist) tuples around a parameterless lane —
 * the case the old type-indexed wire held one tuple for — map 1 packs
 * pdj/curl/bipolar into one seven-float pool, and map 2 pairs an authored
 * mandelbox with an authored juliascope. A linear term in each keeps the
 * cloud bounded (400k-point probe: x [-0.45, 0.73], y [-0.95, 0.39],
 * z [-0.15, 0.58] at the 1%-99% percentiles). */
function variationPool(): Transform[] {
  return [
    {
      id: 0,
      position: [0.32, 0.14, 0.12],
      rotation: [0.1, -0.12, 0.18],
      scale: [0.4, 0.36, 0.38],
      weight: 1.2,
      variations: [
        { type: "julian", weight: 0.22, julianPower: 3, julianDist: 1.5 },
        { type: "linear", weight: 0.5 },
        { type: "julian", weight: 0.2, julianPower: -4, julianDist: 0.6 },
      ],
    },
    {
      id: 1,
      position: [-0.3, 0.26, -0.12],
      rotation: [-0.16, 0.1, -0.14],
      scale: [0.36, 0.38, 0.34],
      weight: 1,
      variations: [
        { type: "linear", weight: 0.5 },
        {
          type: "pdj",
          weight: 0.16,
          pdjA: 1.3,
          pdjB: -0.7,
          pdjC: 2.1,
          pdjD: -1.6,
        },
        { type: "curl", weight: 0.18, curlC1: 0.4, curlC2: -0.3 },
        { type: "bipolar", weight: 0.12, bipolarShift: 0.37 },
      ],
    },
    {
      id: 2,
      position: [0.24, -0.3, 0.18],
      rotation: [0.14, 0.2, -0.1],
      scale: [0.34, 0.36, 0.35],
      weight: 1.4,
      variations: [
        { type: "linear", weight: 0.55 },
        {
          type: "mandelbox",
          weight: 0.2,
          minRadius: 0.3,
          fixedRadius: 1.2,
          boxLimit: 0.8,
        },
        {
          type: "juliascope",
          weight: 0.18,
          juliascopePower: 5,
          juliascopeDist: 0.8,
        },
      ],
    },
  ];
}

/** {@link variationPool} one dimension up, each map with its own w block,
 * so Slot4's lane block runs over genuinely w-mixing orbits. */
function variationPool4(): Transform[] {
  const [t0, t1, t2] = variationPool();
  return [
    { ...t0, w: { position: 0.16, scale: 0.7, rotation: { xw: 0.3 } } },
    { ...t1, w: { position: -0.2, scale: 0.62, rotation: { yw: -0.26 } } },
    { ...t2, w: { position: 0.1, scale: 0.6, rotation: { zw: 0.28 } } },
  ];
}

/**
 * The "fold zoo" — three contractive maps, each pairing one of the
 * Mandelbox fold family (`boxfold`/`spherefold`/`mandelbox`) with a small
 * `linear` component, so this scenario pins the three hand-written WGSL fold
 * formulas against the CPU oracle's `variations.ts` — the same role
 * `variationZoo` plays for the original 12 types. Affine parts are
 * contractive (per-axis scales 0.45-0.55, translations within ±0.35, mild
 * rotations) so the folds compound into a bounded, non-degenerate attractor
 * rather than an escape-dominated haze (probed at 400k points: bounds roughly
 * x ∈ [-2.8, 2.9], y ∈ [-3.0, 2.9], z ∈ [-2.7, 3.1], well inside the 50
 * escape limit).
 */
function foldZoo(): Transform[] {
  return [
    {
      id: 0,
      position: [0.3, 0.2, -0.15],
      rotation: [0.2, 0.35, 0.1],
      scale: [0.55, 0.5, 0.45],
      variations: [
        { type: "boxfold", weight: 1.0 },
        { type: "linear", weight: 0.35 },
      ],
    },
    {
      id: 1,
      position: [-0.35, 0.15, 0.25],
      rotation: [0.4, 0.1, -0.25],
      scale: [0.5, 0.45, 0.55],
      variations: [
        { type: "spherefold", weight: 0.9 },
        { type: "linear", weight: 0.3 },
      ],
    },
    {
      id: 2,
      position: [0.1, -0.3, 0.2],
      rotation: [0.15, -0.2, 0.3],
      scale: [0.45, 0.55, 0.5],
      variations: [
        { type: "mandelbox", weight: 1.4 },
        { type: "linear", weight: 0.2 },
      ],
    },
  ];
}

/** The fold zoo lifted to 4D — the same three maps with w-mixing
 * blocks (a w rotation, a w offset + rotation, an independent w scale),
 * mirroring `variationZoo4`'s pattern exactly, so the 4D kernel's fold cases
 * run over genuinely 4D orbits (the full 4D radius/box, not a w = 0 slice). */
function foldZoo4(): Transform[] {
  const [t0, t1, t2] = foldZoo();
  return [
    { ...t0, w: { rotation: { xw: 0.4 } } },
    { ...t1, w: { position: 0.25, rotation: { yw: 0.3 } } },
    { ...t2, w: { scale: 0.55 } },
  ];
}

/**
 * {@link foldZoo}'s geometry with AUTHORED fold lengths — the
 * `fold-zoo` scenario's controlled pair, differing in the fold's radii and
 * nothing else (the same idiom `xformColorFern` plays against `fern`).
 * Both flame kernels reach the fold through `composeVariations`, which has
 * read these lengths since the authored-lengths CPU half landed, so without
 * a non-classic scenario the GPU arm could keep the classic constants and
 * agree with its oracle on every fixture here — while the app rendered one
 * object on a machine with a WebGPU adapter and another on a machine
 * without.
 *
 * One fold per map, each parameterized DIFFERENTLY, because the flame wire
 * is a per-TYPE lane (`foldRadii: array<vec4f, 3>`, indexed by variation
 * type minus 12): the boxfold map carries the wall alone, the spherefold
 * map the sphere pair alone, and the mandelbox map all three. A kernel
 * that indexed the wrong lane reads an untouched one — zeros, not the
 * classic set — and a kernel that read slot 0's lane for every slot gets
 * three maps' worth of one map's lengths. The `linear` blend partner on
 * each map is left exactly as `foldZoo` authored it: it takes no radii and
 * exists to keep the attractor bounded.
 */
function foldZooParameterized(): Transform[] {
  const radii = [
    { boxLimit: 0.75 },
    { minRadius: 0.375, fixedRadius: 0.8 },
    { minRadius: 0.25, fixedRadius: 0.6, boxLimit: 1.5 },
  ];
  return foldZoo().map((t, i) => ({
    ...t,
    variations: (t.variations ?? []).map((v) =>
      v.type === "linear" ? v : { ...v, ...radii[i] },
    ),
  }));
}

/** The parameterized fold zoo lifted to 4D, with `foldZoo4`'s own
 * w-mixing blocks verbatim — so the 4D kernel's per-type fold lanes are
 * read over genuinely 4D orbits (the full 4D radius/box, not a w = 0
 * slice), the same relationship `foldZoo4` has to `foldZoo`. */
function foldZooParameterized4(): Transform[] {
  const [t0, t1, t2] = foldZooParameterized();
  return [
    { ...t0, w: { rotation: { xw: 0.4 } } },
    { ...t1, w: { position: 0.25, rotation: { yw: 0.3 } } },
    { ...t2, w: { scale: 0.55 } },
  ];
}

/**
 * The authored flam3 color pairs, one per Barnsley map, in
 * `FERN_MAPS` order (stem, frond, left leaflet, right leaflet — see
 * presets-fern.ts). NONE of them is what the absent fields resolve to:
 * `derivedColorIndex` would spread four maps 0, 1/3, 2/3, 1 and
 * `DEFAULT_COLOR_SPEED` would put every speed at 0.5, so all eight numbers
 * here are off the fallback, and the speeds deliberately span the range the
 * walk supports — 0, 0.35, 0.85, 1.
 *
 * Assigned against Barnsley's weights (1 / 85 / 7 / 7) rather than
 * arbitrarily, so each one shows up in the render:
 * - the STEM is the rarest map (1%) and SLAMS the coordinate to the
 *   gradient's far end (speed 1), so the trunk keeps its own color despite
 *   how seldom it is picked;
 * - the FROND runs 85% of steps and relaxes toward the near end at 0.35 —
 *   a few steps of memory rather than a snap, which is the continuous
 *   gradient the flam3 walk exists for (and the arm most sensitive to the
 *   blend's exact shape, since it compounds);
 * - the LEFT leaflet PINS the coordinate (speed 0): geometry with no color
 *   contribution at all, the sharpest CPU/GPU divergence detector in the
 *   set — a kernel still blending at the old hard-coded 0.5 would drag the
 *   coordinate to 0.55 on every left-leaflet pick and visibly wash the
 *   gradient;
 * - the RIGHT leaflet sits near the top of the range (0.85).
 */
const XFORM_COLOR_PAIRS: ReadonlyArray<
  Required<Pick<Transform, "colorIndex" | "colorSpeed">>
> = [
  { colorIndex: 0.92, colorSpeed: 1 }, // f1 stem (weight 1)
  { colorIndex: 0.08, colorSpeed: 0.35 }, // f2 frond (weight 85)
  { colorIndex: 0.55, colorSpeed: 0 }, // f3 left leaflet (weight 7)
  { colorIndex: 0.74, colorSpeed: 0.85 }, // f4 right leaflet (weight 7)
];

/** Barnsley's fern with {@link XFORM_COLOR_PAIRS} authored onto every map —
 * the `xform-color` scenario's system. The geometry is the stock
 * preset, deliberately: keeping it identical to the `fern` scenario's makes
 * the two entries a controlled pair, differing in the color authoring and
 * nothing else. */
function xformColorFern(): Transform[] {
  return barnsleyFern().map((t, i) => ({
    ...t,
    ...XFORM_COLOR_PAIRS[i],
    ...FERN_OPACITY[i],
  }));
}

/**
 * Plot opacity on two of the fern's maps (`Transform.opacity`, flam3's
 * per-xform `opacity`), in {@link XFORM_COLOR_PAIRS}' order: the LEFT
 * leaflet hidden (0 — its top-level piece vanishes while its images under
 * the frond still plot) and the RIGHT leaflet at 0.5 (flam3's curve: a
 * tenth of the deposit). Pins the kernels' `plotHide` slot word and the
 * weighted deposit against the CPU oracles' `vis`; no other scenario
 * authors an opacity, so a kernel that ignored it would otherwise pass.
 * Shared by `xform-color` and, lifted, `hyperfern-structural`.
 */
const FERN_OPACITY: ReadonlyArray<Pick<Transform, "opacity">> = [
  {},
  {},
  { opacity: 0 },
  { opacity: 0.5 },
];

/** {@link hyperfern} with {@link FERN_OPACITY} on the same two maps — the
 * 4D kernel's plot-opacity leg. */
function hyperfernWithOpacity(): Transform[] {
  return hyperfern().map((t, i) => ({ ...t, ...FERN_OPACITY[i] }));
}

/**
 * The shape-emitter menagerie: two simple contractions (id 0/1, plain
 * affine, no variations) plus one multi-part emitter transform (id 2) whose
 * `ShapeSpec` carries the FIVE primitives {@link gearworks}'s GEAR_SHAPE
 * -only fixture never reaches — sphere, box, torus, capsule, and the
 * catalog star-prism mesh. The original five islands remain separated, but a
 * SECOND radius-0.25 sphere at x=0.65 overlaps the original x=0.55 sphere
 * strongly. Their centre distance is 0.10: the analytic lens occupies 70.4%
 * of either sphere and 54.32% of their union. Because the duplicate is part
 * 1, the CPU sampler rejects 70.4% of its proposals through min-index
 * acceptance. It owns 14.46% of this six-part spec's measure, making 10.18%
 * of emitter proposals (6.11% of all map picks) genuine overlap rejections —
 * material enough that the density-TV gate refuses an unconditional device
 * sampler while the other four primitive islands retain their original
 * coverage. The emitter transform's own weight
 * (3, against the two unit-weight contractions) keeps most plotted points a
 * recent emitter stamp, so a wrong sampler or a wrong part-pick weight
 * restructures the frame rather than hiding in a rarely-visited corner of it
 * — `emitter-gearworks`'s own reasoning, one primitive count wider.
 */
function emitterMenagerie(): Transform[] {
  return [
    {
      id: 0,
      position: [0.55, 0, 0],
      rotation: [0, 0, 0],
      scale: [0.5, 0.5, 0.5],
      // Ignored by the 3D preparation; makes this SAME controlled system's
      // 4D lift contract and rotate w instead of degenerating to a flat cloud.
      w: { position: 0.12, scale: 0.55, rotation: { xw: 0.25 } },
    },
    {
      id: 1,
      position: [-0.55, 0, 0],
      rotation: [0, 0, 0],
      scale: [0.5, 0.5, 0.5],
      w: { position: -0.12, scale: 0.5, rotation: { yw: -0.3 } },
    },
    {
      id: 2,
      position: [0, 0, 0],
      rotation: [0.3, 0.4, 0.15],
      scale: [0.6, 0.6, 0.6],
      weight: 3,
      w: { position: 0.05, scale: 0.6, rotation: { zw: 0.4 } },
      emitter: {
        parts: [
          {
            primitive: { kind: "sphere", radius: 0.25 },
            combine: "union",
            pose: { offset: [0.55, 0, 0] },
          },
          {
            // Same primitive measure as part 0, shifted by only 0.10: the
            // analytic overlap witness documented above.
            primitive: { kind: "sphere", radius: 0.25 },
            combine: "union",
            pose: { offset: [0.65, 0, 0] },
          },
          {
            primitive: { kind: "box", half: [0.2, 0.15, 0.1] },
            combine: "union",
            pose: { offset: [-0.55, 0, 0] },
          },
          {
            primitive: { kind: "torus", major: 0.35, minor: 0.1 },
            combine: "union",
            pose: { offset: [0, 0.55, 0], rotate: [Math.PI / 2, 0, 0] },
          },
          {
            primitive: {
              kind: "capsule",
              a: [0, -0.15, 0],
              b: [0, 0.15, 0],
              radius: 0.12,
            },
            combine: "union",
            pose: { offset: [0, -0.55, 0], rotate: [0, 0, Math.PI / 6] },
          },
          {
            primitive: { kind: "mesh", meshId: "star-prism-v1" },
            combine: "union",
            // The catalog asset's radius is ~1.04; this scale keeps its
            // +z island disjoint from all five solid parts while leaving
            // enough area-weighted picks to make kind 5 statistically live.
            pose: {
              offset: [0, 0, 0.55],
              rotate: [0.2, 0.35, 0.1],
              scale: 0.18,
            },
          },
        ],
      },
    },
  ];
}

function finiteTilingBalloon3DBall(): Balloon {
  const transforms = sierpinskiTetrahedron();
  const symmetry: SymmetryParams = { order: 3, plane: "xy" };
  const surface = prepareSurface(transforms, null, symmetry);
  return buildBalloonFromBall(
    { center: [0, 0, 0], radius: surfaceOriginVisibleRadius(surface) },
    0.55,
  );
}

export const SCENARIOS: ScenarioDef[] = [
  {
    ...SIERPINSKI_CAMERA,
    kind: "3d",
    name: "sierpinski",
    equalNCalls: 1,
    transforms: sierpinskiTetrahedron(),
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    paletteId: "legacy",
  },
  {
    ...SIERPINSKI_CAMERA,
    kind: "3d",
    name: "tiling-finite-3d",
    equalNCalls: 1,
    transforms: sierpinskiTetrahedron(),
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    paletteId: "spectrum",
    pointTilingPlan: benchPointTilingPlan(3, "finite"),
    // Pins chamber membership, credit banking, finite matrix images and
    // source-owned structural color through the active binding-8 kernel.
  },
  {
    ...SIERPINSKI_CAMERA,
    kind: "3d",
    name: "tiling-symmetry-3d",
    transforms: sierpinskiTetrahedron(),
    finalTransform: null,
    symmetry: { order: 3, plane: "xy" },
    paletteId: "spectrum",
    pointTilingPlan: benchPointTilingPlan(3, "finite"),
    // The ordinary orbit includes cyclic symmetry before canonical
    // membership. Moving symmetry after tiling changes the rendered set.
  },
  {
    ...SIERPINSKI_CAMERA,
    kind: "3d",
    name: "tiling-balloon-3d",
    transforms: sierpinskiTetrahedron(),
    finalTransform: null,
    symmetry: { order: 3, plane: "xy" },
    paletteId: "spectrum",
    pointTilingPlan: benchPointTilingPlan(3, "finite"),
    balloonEcho: {
      balloon: finiteTilingBalloon3DBall(),
      tint: [0.15, 0.75, 0.3],
      tintStrength: 0.35,
      weight: 1,
    },
    balloonPaletteId: "aurora",
    // Four full-budget CPU seeds give six noise pairs: MAE 1.78856–1.79456,
    // density TV 0.01913–0.01927. Both bars exceed twice that noise floor;
    // the shared signed-bias bar stays 0.3. Same-camera missing-echo and
    // missing-tiling controls measure MAE 12.19080 / 8.65134 and density TV
    // 0.13180 / 0.18016, so both features remain independently detectable.
    // Reproduce: flame-tiling-symmetry-noise.probe.mjs
    // --scenario=tiling-balloon-3d --seeds=4.
    maeThreshold: 4.0,
    densityTvThreshold: 0.04,
  },
  {
    ...SIERPINSKI_CAMERA,
    kind: "3d",
    name: "tiling-lattice-3d",
    transforms: sierpinskiTetrahedron(),
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    paletteId: "aurora",
    pointTilingPlan: benchPointTilingPlan(3, "lattice"),
    // Minimum cell scale: analytic x/z images, quantized proposal CDF and
    // 8R->10R coverage in the production kernel.
    // Measured Iris equal-N noise floor is 0.940 MAE: the wide repeated
    // carrier leaves many low-density colored pixels. Two is a little over
    // twice that floor while retaining a useful divergence bar.
    maeThreshold: 2,
  },
  {
    ...SIERPINSKI_CAMERA,
    kind: "3d",
    name: "tiling-lattice-max-3d",
    equalNCalls: 1,
    transforms: sierpinskiTetrahedron(),
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    paletteId: "aurora",
    pointTilingPlan: benchPointTilingPlan(3, "lattice", { cellScale: 4 }),
    // The opposite authored scale boundary from the minimum-scale leg. The
    // same active kernel reads a smaller packed cell/CDF table and a wider h.
    maeThreshold: 2,
  },
  {
    ...SIERPINSKI_CAMERA,
    kind: "3d",
    name: "tiling-empty-3d",
    equalNCalls: 1,
    transforms: sierpinskiTetrahedron(),
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    paletteId: "spectrum",
    pointTilingPlan: benchPointTilingPlan(3, "finite", { empty: true }),
    // A valid, packed analytic clip excludes the entire source. Both engines
    // must complete with a genuinely empty accumulation and never deposit the
    // untiled attractor as a fallback.
  },
  {
    kind: "3d",
    name: "tiling-multisystem-3d",
    equalNCalls: 1,
    transforms: tiledMultiSystem(),
    finalTransform: TILED_MULTI_SYSTEM_FINAL,
    symmetry: { order: 1, plane: "xz" },
    paletteId: "spectrum",
    schedule: TILED_MULTI_SYSTEM_SCHEDULE,
    cameraPos: [0, 0, 5],
    lookAt: [0, 0, 0],
    pointTilingPlan: benchPointTilingPlan(3, "finite"),
    // The maximum legal composition keeps binding 7's real emitter prefix
    // live while its appended tiling plan follows xaos, schedule and lens.
    maeThreshold: 2,
  },
  {
    ...FERN_CAMERA,
    kind: "3d",
    name: "fern",
    equalNCalls: 1,
    transforms: barnsleyFern(),
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    paletteId: "ember",
    // The controlled balloon leg for the 3D kernel. R = 0.9 rho keeps both
    // source and echo substantially on-screen under the source-fit camera.
    balloonEcho: {
      balloon: { center: [0, 0, 0], rho: 1.8, R: 1.62 },
      tint: [0.15, 0.7, 1],
      tintStrength: 0.4,
      weight: 1,
    },
    balloonPaletteId: "aurora",
  },
  {
    ...FERN_CAMERA,
    kind: "3d",
    name: "xform-color",
    equalNCalls: 1,
    transforms: xformColorFern(),
    // The recolor-only lens: also pins the final transform's plot-time
    // color blend (see recolorLens).
    finalTransform: recolorLens(),
    symmetry: { order: 1, plane: "xz" },
    // A gradient palette is load-bearing here: the color walk only runs on
    // the structural (colorLUT / colorMode 1) path, so under "legacy" both
    // engines would color per transform and the authored pairs would go
    // entirely unread. "spectrum" spreads hue widely across the gradient, so
    // a wrong slot reads as a hue shift rather than a shade of one hue.
    paletteId: "spectrum",
    // Uniquely pins: the per-transform colorIndex/colorSpeed pair
    // the kernels' structural walk reads off each Slot, and the walk formula
    // itself at speeds either side of the old hard-coded 0.5. Every OTHER
    // scenario here leaves both fields absent, so between them they only ever
    // exercise the DERIVED fallback — a kernel that packed the pair and then
    // ignored it (or kept dividing by a uniform colorDenom) would pass the
    // whole suite without this entry. See xformColorFern for the values and
    // why each was chosen.
  },
  {
    kind: "3d",
    name: "swirl",
    equalNCalls: 1,
    transforms: swirlFlame(),
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    paletteId: "spectrum",
    cameraPos: [2.6, 1.9, 2.6],
    lookAt: [0, 0, 0],
  },
  {
    ...SIERPINSKI_CAMERA,
    kind: "3d",
    name: "kaleido",
    transforms: sierpinskiTetrahedron(),
    finalTransform: null,
    symmetry: { order: 5, plane: "xz" },
    paletteId: "aurora",
  },
  {
    kind: "3d",
    name: "variation-zoo",
    equalNCalls: 1,
    transforms: variationZoo(),
    finalTransform: variationZooLens(),
    symmetry: { order: 1, plane: "xz" },
    paletteId: "legacy",
    // Frames the zoo's dense mass (probed at 400k points: x ∈ [0.06, 1.73],
    // y ∈ [-1.27, 1.27], z ∈ [-1.03, 1.10] at the 1%-99% percentiles, ~0.05%
    // escape-tail outliers beyond 2x that box).
    cameraPos: [3.4, 1.6, 3.3],
    lookAt: [0.9, 0, 0.05],
    // Measured equal-N noise floor (control experiment): the CPU
    // oracle against ITSELF at two seeds (0xc0ffee vs 0xbadcafe, 50.3M
    // iterations each, this exact camera/tonemap pipeline) gives maeRGB
    // 2.379 — the 12-warp blend renders as diffuse few-hits-per-bucket haze
    // over ~26% of the accumulation buckets, and single-hit shot noise
    // through the log-density tonemap dominates the mean. The measured
    // CPU-vs-GPU MAE was 2.391 (SwiftShader), i.e. the kernel adds ~0.01
    // over the floor. 4.0 = floor + ~1.6 detection margin: hundreds of
    // standard errors above run-to-run floor fluctuation, while a real
    // formula divergence (even one mislabeled case body at weight 0.35)
    // restructures whole filaments and measures in the tens.
    maeThreshold: 4,
    // Uniquely pins: all 12 VariationTypes in the 3D WGSL kernel
    // (see variationZoo's doc), the 3D kernel's WEIGHTED transform pick
    // (sierpinski/fern/swirl/kaleido above are all uniform-weight systems),
    // and the 3D final-transform lens slot — none of which any other 3D
    // scenario here exercises.
  },
  {
    kind: "3d",
    name: "exact-flam3-batch",
    equalNCalls: 1,
    transforms: exactFlam3Batch(),
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    paletteId: "spectrum",
    cameraPos: [0.95, 0.57, 1.1],
    lookAt: [0, 0, 0.08],
    // Authoritative Iris agreement measured density TV 0.000787. The image
    // is compact, so density — normalized independently of framing — is the
    // direct formula-divergence ruler; 0.02 leaves >25x noise margin while a
    // wrong map affecting one of three selected slots redistributes real mass.
    densityTvThreshold: 0.02,
    // Uniquely pins all five appended variation cases, both shared parameter
    // packs, split old/extra lane lookup, and rings' live rowX.w coefficient.
  },
  {
    kind: "3d",
    name: "flam3-batch-1",
    transforms: flam3Batch1(),
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    paletteId: "spectrum",
    cameraPos: [0.95, 0.57, 1.1],
    lookAt: [0, 0, 0.08],
    // Compact like exact-flam3-batch: density TV is the direct ruler, and
    // that leg's 0.02 redistribution bar applies.
    densityTvThreshold: 0.02,
    // Uniquely pins cases 25..30: fisheye's (y, x) write, waves' live
    // rowX.y/rowY.y/rowX.w/rowY.w read, rectangles' pool pair, and the two
    // in-lane RNG consumers (gaussian_blur's five draws, blur's two).
  },
  {
    kind: "3d",
    name: "flam3-batch-2",
    equalNCalls: 1,
    transforms: flam3Batch2(),
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    paletteId: "spectrum",
    cameraPos: [0.95, 0.57, 1.1],
    lookAt: [0, 0, 0.08],
    densityTvThreshold: 0.02,
    // Uniquely pins cases 31..36: rings2's pool dx and int-cast, radial_blur's
    // pool (spin, zoom) plus its own lane weight and four draws,
    // perspective's precalc'd pool triple, hyperbolic/eyefish/exponential.
  },
  {
    kind: "3d",
    name: "flam3-batch-3",
    equalNCalls: 1,
    transforms: flam3Batch3(),
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    paletteId: "spectrum",
    cameraPos: [0.95, 0.57, 1.1],
    lookAt: [0, 0, 0.08],
    densityTvThreshold: 0.02,
    // Uniquely pins cases 37..42: super_shape's six-float precalc'd pool
    // tuple and its one draw, noise's two draws, fan's live rowX.w/rowY.w
    // read, both power branches, bent's two halves, cross.
  },
  {
    kind: "3d",
    name: "flam3-batch-5",
    equalNCalls: 1,
    transforms: flam3Batch5(),
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    paletteId: "spectrum",
    cameraPos: [0.95, 0.57, 1.1],
    lookAt: [0, 0, 0.08],
    densityTvThreshold: 0.02,
    // Uniquely pins cases 43..49: waves2's four-float and disc2's
    // precalc'd pool tuples, parabola's pool pair and two draws, popcorn's
    // live rowX.w/rowY.w read, secant2's and arch's lane-weight reads.
  },
  {
    kind: "3d",
    name: "flam3-batch-4",
    equalNCalls: 2,
    transforms: flam3Batch4(),
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    paletteId: "spectrum",
    cameraPos: [0.95, 0.57, 1.1],
    lookAt: [0, 0, 0.08],
    densityTvThreshold: 0.02,
    // Uniquely pins cases 50..55 and the preBlurWeight stage: flower's and
    // pie's draws, blob's swapped atan2, ngon's fold, fan2's int cast,
    // pre_blur's five draws jittering the affine output before the lanes.
  },
  {
    kind: "3d",
    name: "flam3-batch-6",
    equalNCalls: 1,
    transforms: flam3Batch6(),
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    paletteId: "spectrum",
    cameraPos: [0.95, 0.57, 1.1],
    lookAt: [0, 0, 0.08],
    densityTvThreshold: 0.02,
    // Uniquely pins cases 56..63: rays', blade's and twintrian's lane-
    // weight reads and draws, conic's draw and pool pair, split's sign
    // bands, bent2's halves, wedge_sph's four-float tuple and wedge floor.
  },
  {
    kind: "3d",
    name: "flam3-batch-7",
    equalNCalls: 1,
    transforms: flam3Batch7(),
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    paletteId: "spectrum",
    cameraPos: [0.95, 0.57, 1.1],
    lookAt: [0, 0, 0.08],
    densityTvThreshold: 0.02,
    // Uniquely pins cases 64..77: the complex-function family's arithmetic
    // (coth's flam3 sign quirk included) and its pole guards.
  },
  {
    kind: "3d",
    name: "flam3-batch-8",
    equalNCalls: 1,
    transforms: flam3Batch8(),
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    paletteId: "spectrum",
    cameraPos: [0.95, 0.57, 1.1],
    lookAt: [0, 0, 0.08],
    densityTvThreshold: 0.02,
    // Uniquely pins cases 78..86: square's and boarders' draws (boarders'
    // ties-to-even snap), loonie's and scry's lane-weight reads, the
    // elliptic pair's clamps and foci's and polar2's pole guards.
  },
  {
    kind: "3d",
    name: "flam3-batch-9",
    equalNCalls: 1,
    transforms: flam3Batch9(),
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    paletteId: "spectrum",
    cameraPos: [0.95, 0.57, 1.1],
    lookAt: [0, 0, 0.08],
    densityTvThreshold: 0.02,
    // Uniquely pins cases 87..93: each pool tuple's read order (cell,
    // escher, modulus, splits, stripes, whorl, flux) and whorl's and
    // flux's lane-weight reads.
  },
  {
    kind: "3d",
    name: "flam3-batch-10",
    equalNCalls: 1,
    transforms: flam3Batch10(),
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    paletteId: "spectrum",
    cameraPos: [0.95, 0.57, 1.1],
    lookAt: [0, 0, 0.08],
    densityTvThreshold: 0.02,
    // Uniquely pins cases 94..103: each pool tuple's read order (mobius'
    // eight floats the widest), cpow's and wedge_julia's single draws and
    // lazysusan's lane-weight read.
  },
  {
    kind: "3d",
    name: "depth-lift",
    equalNCalls: 2,
    transforms: depthLiftPlanar(),
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    // The legacy per-map palette: the kernel must still walk the color
    // coordinate for the lift (colorMode 0 || depthZ != 0).
    paletteId: "legacy",
    cameraPos: [1.2, 0.5, 1.35],
    lookAt: [0, 0, 0],
    depthLift: { z: 0.8 },
    densityTvThreshold: 0.02,
    // Pins Params byte 156 (depthZ), the LUT-less color walk and the
    // plot-time z offset after the lens.
  },
  {
    kind: "3d",
    name: "inflate",
    equalNCalls: 2,
    transforms: depthLiftPlanar(),
    finalTransform: inflateFlatLens(),
    symmetry: { order: 1, plane: "xz" },
    paletteId: "spectrum",
    cameraPos: [1.2, 0.5, 1.35],
    lookAt: [0, 0, 0],
    depthLift: { inflateZ: 0.55 },
    densityTvThreshold: 0.02,
    // Pins packGpuSystem's inflation (depth-inflate.ts) against the CPU
    // preparer's: the tilt composed into each slot's post, the flat maps'
    // z contraction, and the flat lens's z pass-through. No kernel change
    // — the inflated maps ride the existing post/affine lanes.
  },
  {
    kind: "3d",
    name: "variation-pool",
    transforms: variationPool(),
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    paletteId: "spectrum",
    cameraPos: [1.35, 0.42, 1.62],
    lookAt: [0.14, -0.28, 0.22],
    // Compact like exact-flam3-batch, so density TV is the direct ruler and
    // that leg's 0.02 redistribution bar applies.
    densityTvThreshold: 0.02,
    // Uniquely pins the sparse lanes' per-LANE parameter pool: a repeated
    // type with two tuples, nonzero pool offsets, and a seven-float slice
    // run across one slot.
  },
  {
    kind: "3d",
    name: "fold-zoo",
    equalNCalls: 2,
    transforms: foldZoo(),
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    paletteId: "legacy",
    // Frames the fold zoo's mass (probed at 400k points: x ∈ [-1.23, 2.34],
    // y ∈ [-1.74, 1.83], z ∈ [-0.85, 2.04] at the 1%-99% percentiles).
    cameraPos: [4.3, 2.2, 5.0],
    lookAt: [0.6, 0, 0.6],
    // Measured equal-N noise floor: CPU-vs-GPU maeRGB on SwiftShader is
    // 1.469, stable bit-for-bit across repeated runs (integer atomic
    // accumulation has no run-to-run float-order variance). 3.0 = roughly 2x
    // that measured value, per the standing threshold procedure.
    maeThreshold: 3.0,
    // Uniquely pins: the three Mandelbox fold variations
    // (boxfold/spherefold/mandelbox) in the 3D WGSL kernel — see foldZoo's
    // doc — which no other 3D scenario here exercises.
  },
  {
    kind: "3d",
    name: "fold-zoo-parameterized",
    equalNCalls: 1,
    transforms: foldZooParameterized(),
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    paletteId: "legacy",
    // Frames this attractor's mass (probed at 400k points: x ∈ [-0.96,
    // 1.07], y ∈ [-1.78, 1.27], z ∈ [-0.67, 1.41] at the 1%-99%
    // percentiles). Its own camera, not fold-zoo's: authored lengths make
    // a DIFFERENT object, which is the whole point of the pair — the same
    // affine parts land a more compact, differently-centered cloud.
    cameraPos: [3.8, 1.9, 4.4],
    lookAt: [0.05, -0.25, 0.35],
    // Measured equal-N noise floor: 1.411, by the CONTROL-EXPERIMENT
    // procedure (the CPU oracle against ITSELF at two seeds, 0xc0ffee vs
    // 0xbadcafe, 50.3M iterations each through this exact
    // camera/downsample/tonemap pipeline) rather than the fold zoo's
    // CPU-vs-GPU reading — a fixture can be authored without an adapter,
    // and the two measure the same quantity for an agreeing kernel. The
    // procedure is calibrated on the sibling: the same control run on
    // `fold-zoo` reads 1.455 against the 1.469 its own comment records
    // CPU-vs-GPU. 3.0 = ~2x the floor, the same bar (and the same
    // doubling procedure) fold-zoo carries.
    maeThreshold: 3.0,
    // Uniquely pins: the fold family's AUTHORED lengths in the
    // 3D WGSL kernel — its per-type `foldRadii` lanes, packed and indexed
    // — see foldZooParameterized's doc. Every other fold scenario here
    // leaves all three absent, so between them they only ever exercise
    // the classic 0.5/1/1 the kernel could equally have kept hard-coded.
  },
  {
    kind: "3d",
    name: "schedule-sponge",
    equalNCalls: 2,
    transforms: barnsleyFern(),
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    paletteId: "moss",
    // The scheduled-hybrid post-word: the sponge-of-ferns composition —
    // every plotted fern point bent through 2 random sponge maps, one
    // cell weighted so the kernel's WEIGHTED schedule search (not just the
    // uniform fast path) is what agreement pins. Depth 2 keeps 400 ferns
    // at 1/9 scale — small enough to exercise the k-loop, large enough
    // that a wrong pick/order restructures the whole frame.
    schedule: {
      transforms: mengerSponge().map((t, i) =>
        i === 0 ? { ...t, weight: 3 } : t,
      ),
      depth: 2,
    },
    // The composed arrangement spans the sponge's own [-0.75, 0.75] box
    // (each fern copy ~0.17 tall at depth 2) — a straight-on camera at
    // z 3 frames it fully.
    cameraPos: [0, 0, 3],
    lookAt: [0, 0, 0],
    // Measured equal-N reading: CPU-vs-GPU maeRGB on SwiftShader is 0.334
    // (integer atomics, stable per seed). 2x that (0.67) is below the
    // default 1.0 floor, so the threshold stays at the default-equivalent
    // 1.0 rather than tightening below it — fold-zoo-4d's own convention,
    // spelled out for the same reason.
    maeThreshold: 1.0,
    // Uniquely pins: the 3D kernel's plot-time schedule stage — the
    // appended B slots, the per-level rand01 draw, the weighted lower-bound
    // search over B's own cumulative lane, and the post-word running
    // BEFORE the lens adopt (no other scenario carries a schedule).
  },
  {
    kind: "3d",
    name: "chi-isolated",
    equalNCalls: 1,
    transforms: fernSpongeIsolated(),
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    paletteId: "ember",
    // The xaos reachability preset itself (presets-compositions.ts): Barnsley's fern
    // and the Menger sponge conjugated apart into ONE 24-map system whose
    // BLOCK-DIAGONAL chi rows keep them two separate objects — a kernel
    // that ignored the rows would apply every map to everything (sponges
    // budding on fronds) and fail this gate wholesale. The weighted maps
    // (fern 1/85/7/7, sponge 5s) put the chi row draw over a genuinely
    // weighted expanded table, and every chi entry is 0 or 1, both
    // f32-exact — this leg is immune even to table narrowing at the
    // probability level (chi-leak carries the inexact entries).
    //
    // The camera is slightly OFF-AXIS on purpose: the sponge's
    // axis-aligned faces concentrate mass on exact planes, and a
    // straight-on camera maps those onto bucket boundaries, where f64 and
    // f32 convergence tails land in DIFFERENT pixels (the knife-edge
    // false-divergence this item's fixture probe measured: L1 0.35
    // boundary-straddling vs 0.009 mid-bucket); the tilt keeps plane mass
    // off pixel edges. Probed at 400k points: NDC x in [-0.43, 0.53],
    // y in [-0.46, 0.67], 100.0% in frame.
    cameraPos: [0.5, 0.4, 4.8],
    lookAt: [0, 0, 0],
    // Measured equal-N noise floor: 0.057 (the CPU oracle against ITSELF
    // at two seeds, 0xc0ffee vs 0xbadcafe, 50.3M iterations each through
    // this exact camera/downsample/tonemap pipeline — fold-zoo-param's
    // control procedure). 2x that is far below the default 1.0, so the
    // threshold stays at the default-equivalent 1.0 (schedule-sponge's
    // convention).
    maeThreshold: 1.0,
    // Uniquely pins (with chi-leak): the 3D kernel's graph-directed
    // selection — the chaosRows storage table (packChaosRowsTable's
    // transferred totals + cumulative rows), pickSlot's prevBase row draw,
    // and the per-chain selection state riding aux.z. One honest scope
    // note: the equal-N budget gives each of the backend's 65,536 chains
    // only 768 plotted points, so the kernel's 4096-point sub-orbit
    // RE-FUSE never fires inside this agreement leg (the CPU's fires
    // ~12k times; the entry-pick and per-block distributions coincide, so
    // the images still agree) — the re-fuse path runs live in the TIMED
    // leg, whose per-chain counts pass 4096, but its cadence is pinned by
    // unit tests and the CPU oracle, not by this MAE gate.
  },
  {
    kind: "3d",
    name: "chi-leak",
    equalNCalls: 2,
    transforms: fernSpongeLeak(),
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    paletteId: "legacy",
    // chi-isolated's sibling with 0.01 in every off-block entry: ~1% of
    // picks cross systems, so the frame carries the leak's transition
    // dust — the image region most sensitive to the row VALUES (a wrong
    // lookup changes P(switch) and restructures the dust wholesale).
    // Legacy palette on purpose: the isolated leg colors through the
    // structural LUT walk, this one through the per-BASE-map palette
    // fold, so between them chi composes with both color paths. The 0.01
    // entries are NOT f32-exact; the packed table's narrowing perturbs
    // each pick probability by ~1e-9 relative — orders of magnitude below
    // this scenario's own shot-noise floor, which is why the equal-N gate
    // needs no f32-exact authoring here (the bit-agreement question lives
    // in the packing unit tests, which pin the narrowed values exactly).
    cameraPos: [0.5, 0.4, 4.8],
    lookAt: [0, 0, 0],
    // Measured equal-N noise floor: 0.562 (the same two-seed CPU control
    // procedure as chi-isolated) — the leak dust is exactly the sparse
    // few-hits-per-bucket haze AGREEMENT_MAE_THRESHOLD's doc names as
    // what raises a scenario's floor. 1.2 = ~2x the floor, fold-zoo-
    // param's doubling convention.
    maeThreshold: 1.2,
  },
  {
    ...SIERPINSKI_CAMERA,
    kind: "3d",
    name: "emitter-gearworks",
    equalNCalls: 1,
    transforms: gearworks(),
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    paletteId: "legacy",
    // The shape-emitter (condensation) reachability preset itself
    // (presets-compositions.ts): four Sierpinski-tetrahedron corners plus a fifth
    // transform whose slot is a GEAR_SHAPE emitter (weight 1.4 against the
    // four unit corners), so this leg's picked slots hit applySlot's
    // emitter branch on every engine — the derived-stream draw, the
    // slot's OWN affine posing the sample, the gear kind's device
    // triangle-fan-CDF sampler (emitterDrawGear) against the CPU's
    // annulus-rejection one. Legacy palette: gearworks authors per-transform
    // colorIndex pairs (cog vs. structure hue), which only the legacy
    // per-BASE-map palette path reads.
    // Emitters are not chaotic forward orbits (no per-step feedback through
    // a nonlinear map) — plain equal-N agreement holds without the escape
    // legs' classifier machinery, chi-isolated's own reasoning one selection
    // layer over. Measured control floor: the CPU oracle against ITSELF at
    // two seeds (0xc0ffee vs 0xbadcafe) through this exact camera/downsample/
    // tonemap pipeline, at a REDUCED 5M iterations each (a throwaway
    // standalone script, not this file, since the equal-N harness below
    // needs a live backend) — mae 0.461. A smaller N is A NOISIER, so
    // CONSERVATIVELY OVER-ESTIMATED floor relative to this scenario's real
    // 50.3M-iteration equal-N run (shot noise falls with more samples), so
    // 2x it (0.92) is still a safe upper bound at the real scale, and it
    // sits below the default 1.0 — the threshold stays at the
    // default-equivalent 1.0 rather than tightening below it
    // (schedule-sponge's own convention for the identical case).
    maeThreshold: 1.0,
    // Uniquely pins: applySlot's whole emitter branch in BOTH kernels —
    // the derived mulberry32-restated stream (emitterNext), every
    // constant-draw primitive sampler that branch can reach through a
    // shipped preset (here: the gear's host-triangulated triangle-fan
    // CDF), the multi-part pick's degenerate partCount<=1 fast path, and
    // the shared emitterGearTable binding's real-buffer (not aliased) path.
  },
  {
    kind: "3d",
    name: "emitter-menagerie",
    equalNCalls: 1,
    transforms: emitterMenagerie(),
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    paletteId: "legacy",
    // emitter-gearworks's sibling: its single GEAR_SHAPE part never reaches
    // the sphere/box/torus/capsule/mesh device samplers, nor the multi-part
    // pick's weighted search (a partCount<=1 slot skips it outright). This
    // leg's emitter is one ShapeSpec holding all five kinds plus the strongly
    // overlapping second sphere — see emitterMenagerie's doc.
    // Probed via a 200k-point bounds pass (chaos-game's own `bounds`; this
    // system has no escape tail — every emitter sample is exactly bounded —
    // so a plain min/max is as tight a frame as a percentile one would be):
    // The extra sphere extends the old x maximum by only 0.06 after the
    // emitter transform, so the existing camera still frames every island.
    cameraPos: [2.15, 1.55, 2.2],
    lookAt: [0, 0, 0.05],
    // The reduced overlap probe's corrected CPU control reads image MAE 0.024
    // and its deliberately uncorrected mixture only 0.059: BOTH clear 1.0.
    // Keep the default image ruler for the primitive/color branches, and let
    // the direct density statistic below own overlap correctness.
    maeThreshold: 1.0,
    // Image MAE is intentionally NOT the overlap ruler: in the reduced
    // uncorrected control it reads only 0.059 and would clear the global 1.0
    // bar. Normalized hit-field TV reads 0.080 against a 0.0097 two-seed floor.
    densityTvThreshold: EMITTER_OVERLAP_DENSITY_TV_THRESHOLD,
    // Uniquely pins: applySlot's emitter branch over the sphere, box, torus,
    // capsule and mesh device samplers (including emitterDrawMesh's catalog
    // area CDF + 3D triangle record) —
    // none of which emitter-gearworks' single gear part reaches — and the
    // multi-part pick's weighted binary search and bounded min-index overlap
    // acceptance over a partCount > 1 slot (emitterSampleSlot).
  },
  // The 4D legs: between them, all four FourDRenderColor kinds and
  // both slice states; hyperfern/doubleRotation both carry non-1 weights,
  // exercising the 4D kernel's weighted binary-search pick (mirroring the 3D
  // zoo's weighted-pick coverage above). The variation-zoo-4d leg below
  // closes the remaining gap: every variations4 formula over a genuinely 4D
  // orbit, plus the 4D kernel's final-transform lens slot — neither
  // exercised by hyperfern/doubleRotation.
  {
    kind: "4d",
    name: "hyperfern-structural",
    equalNCalls: 2,
    // Two maps carry a plot opacity (FERN_OPACITY): the 4D kernel's
    // plotHide word and weighted deposit, against accumulateFlame4's vis.
    system: hyperfernWithOpacity,
    // The recolor-only lens: the 4D kernel's plot-time final color blend
    // (see recolorLens), here also feeding the balloon echo's base color.
    // Ember's dark end and a stronger speed: at the 3D defaults the recolor
    // sat too close to ember's own hues for a kernel that ignored it to fail
    // decisively (maeRGB 1.003 against the 1.0 cap, measured on the RX 7900
    // XTX).
    finalTransform: recolorLens(0.05, 0.7),
    symmetry: { order: 1, plane: "xz" },
    rotation: BENCH_TUMBLE,
    paletteId: "ember", // non-legacy => structural LUT coloring.
    colorMode: "wBlueOrange", // ignored under a non-legacy palette.
    sliceOn: false,
    sliceCenter: 0,
    sliceWidth: 0.35,
    sliceRelativeColor: false,
    // The 4D agreement leg: prepare4D derives the ball from this exact cloud
    // and supplies separate rotor/camera projections, pinning project-then-
    // invert rather than an accidental 4D inversion or composed projection.
    balloonEcho: {
      radiusMultiple: 0.9,
      tint: [1, 0.2, 0.55],
      tintStrength: 0.4,
      weight: 1,
    },
    balloonPaletteId: "spectrum",
  },
  {
    kind: "4d",
    name: "tiling-finite-4d",
    equalNCalls: 1,
    system: f4ChamberDust,
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    rotation: BENCH_TUMBLE,
    paletteId: "legacy",
    colorMode: "radius",
    rampPalette: "dusk",
    sliceOn: true,
    sliceCenter: 0.2,
    sliceWidth: 0.35,
    sliceRelativeColor: false,
    pointTilingPlan: benchPointTilingPlan(4, "finite"),
    // F4 matrices genuinely mix w before the tumble. Radius stays owned by
    // the canonical source while the soft-slice weight follows each image.
  },
  {
    kind: "4d",
    name: "tiling-balloon-4d",
    equalNCalls: 1,
    system: f4ChamberDust,
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    rotation: BENCH_TUMBLE,
    paletteId: "legacy",
    colorMode: "wBlueOrange",
    sliceOn: true,
    sliceCenter: 0.2,
    sliceWidth: 0.35,
    sliceRelativeColor: true,
    pointTilingPlan: benchPointTilingPlan(4, "finite"),
    pointTilingOriginRadius: surfaceOriginVisibleRadius(
      prepareSurface4(f4ChamberDust()),
    ),
    balloonEcho: {
      radiusMultiple: 0.55,
      tint: [0.2, 0.65, 0.9],
      tintStrength: 0.4,
      weight: 1,
    },
    balloonPaletteId: "dusk",
  },
  {
    kind: "4d",
    name: "tiling-lattice-4d",
    equalNCalls: 2,
    system: hyperfern,
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    rotation: BENCH_TUMBLE,
    paletteId: "legacy",
    colorMode: "wBlueOrange",
    sliceOn: true,
    sliceCenter: -0.15,
    sliceWidth: 0.3,
    sliceRelativeColor: true,
    pointTilingPlan: benchPointTilingPlan(4, "lattice"),
    // Minimum-scale x/z/w repetition before projection; wRamp and slice are
    // recomputed from every raw image rather than copied from the source.
    // Measured Iris equal-N MAE is 2.790 with essentially zero signed bias
    // and density TV 0.047: image-owned wRamp intentionally gives independent
    // samplings high per-hit color variance. Five keeps the established
    // roughly-2x noise-floor procedure without weakening other scenarios.
    maeThreshold: 5,
  },
  {
    kind: "4d",
    name: "tiling-symmetry-4d",
    system: pentatope,
    finalTransform: null,
    symmetry: { order: 3, plane: "xw", twist: 1 },
    rotation: BENCH_TUMBLE,
    paletteId: "legacy",
    colorMode: "uniform",
    sliceOn: true,
    sliceCenter: 0.2,
    sliceWidth: 0.35,
    sliceRelativeColor: false,
    pointTilingPlan: benchPointTilingPlan(4, "lattice", { cellScale: 1.5 }),
    // Double rotation inside the source orbit, then raw lattice images,
    // then the settled rotor/slice. Uniform colour isolates image density.
    // The exact two-seed CPU control measures MAE 2.131 / density TV
    // 0.05288; removing symmetry at the SAME camera measures 12.849 /
    // 0.31071. Both bars exceed twice the measured sampling noise while
    // rejecting that missing-geometry control. The global bias bar stays.
    // Reproduce: scripts/flame-tiling-symmetry-noise.probe.mjs.
    maeThreshold: 4.5,
    densityTvThreshold: 0.12,
  },
  {
    kind: "4d",
    name: "doublerot-wramp-slice",
    equalNCalls: 1,
    system: doubleRotation,
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    rotation: BENCH_TUMBLE,
    paletteId: "legacy",
    colorMode: "wBlueOrange", // wRamp, computed in-shader on the GPU side.
    // Slice ON: the fixed-point weight path, the 4D kernel's one genuinely
    // new accumulation mechanism, must run against the CPU oracle.
    sliceOn: true,
    sliceCenter: 0.25,
    sliceWidth: 0.3,
    // The slice-relative recolor rides this leg too: the remap is the
    // identity arithmetic with non-neutral (shift, invScale), so this pins
    // both kernels' wRamp path AND the remap in one scenario.
    sliceRelativeColor: true,
  },
  {
    kind: "4d",
    name: "emitter-menagerie-4d",
    equalNCalls: 1,
    system: emitterMenagerie,
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    rotation: BENCH_TUMBLE,
    paletteId: "legacy",
    colorMode: "transform",
    sliceOn: false,
    sliceCenter: 0,
    sliceWidth: 0.35,
    sliceRelativeColor: false,
    // The 3D menagerie lifted as a controlled pair: its w overrides make the
    // orbit genuinely 4D (the reduced explorer probe spans w [-0.245, 0.503])
    // while every fresh local shape sample still enters at w=0 before its
    // slot's 4D affine. Keeps transform-color and mesh-table coverage from the
    // former hyperfern-transform row, and adds the same strong sphere overlap
    // to the 4D kernel without growing the 50.3M-iteration scenario roster.
    // The reduced uncorrected control reads density TV 0.078 versus a 0.0094
    // two-seed floor; image MAE is only 0.061 and therefore cannot be its gate.
    densityTvThreshold: EMITTER_OVERLAP_DENSITY_TV_THRESHOLD,
  },
  {
    kind: "4d",
    name: "doublerot-radius",
    equalNCalls: 1,
    system: doubleRotation,
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    rotation: BENCH_TUMBLE,
    paletteId: "legacy",
    colorMode: "radius",
    // Non-legacy: the app's 4D radius LUT can now be palette-driven, and
    // the LUT crosses to the kernel as data — so the pinned scenario rides
    // a gradient-built LUT, proving the packing passes it through rather
    // than only ever agreeing on the built-in ramp's bytes.
    rampPalette: "dusk",
    sliceOn: false,
    sliceCenter: 0,
    sliceWidth: 0.35,
    sliceRelativeColor: false,
  },
  {
    kind: "4d",
    name: "variation-zoo-4d",
    equalNCalls: 1,
    system: variationZoo4,
    finalTransform: variationZooLens(),
    symmetry: { order: 1, plane: "xz" },
    rotation: BENCH_TUMBLE,
    paletteId: "legacy",
    colorMode: "wBlueOrange",
    sliceOn: false,
    sliceCenter: 0,
    sliceWidth: 0.35,
    sliceRelativeColor: false,
    // Uniquely pins: every variations4 formula in the 4D WGSL
    // kernel, run over genuinely 4D orbits via variationZoo4's w-mixing
    // blocks (see its doc), and the 4D kernel's final-transform lens slot —
    // neither exercised by the four 4D scenarios above.
  },
  {
    kind: "4d",
    name: "exact-flam3-batch-4d",
    equalNCalls: 1,
    system: exactFlam3Batch4,
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    rotation: BENCH_TUMBLE,
    paletteId: "spectrum",
    colorMode: "wBlueOrange",
    sliceOn: true,
    sliceCenter: 0.05,
    sliceWidth: 0.45,
    sliceRelativeColor: true,
    // Iris agreement measured 0.001196 density TV with the live soft slice;
    // share the 3D leg's direct 0.02 redistribution bar.
    densityTvThreshold: 0.02,
    // The 3D leg's five cases over genuinely w-mixing orbits, including
    // Slot4's appended lanes and rings' live trans.x coefficient.
  },
  {
    kind: "4d",
    name: "flam3-batch-1-4d",
    equalNCalls: 2,
    system: flam3Batch14,
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    rotation: BENCH_TUMBLE,
    paletteId: "spectrum",
    colorMode: "wBlueOrange",
    sliceOn: true,
    sliceCenter: 0.05,
    sliceWidth: 0.45,
    sliceRelativeColor: true,
    densityTvThreshold: 0.02,
    // The 3D leg's six cases over w-mixing orbits, including waves' live
    // rowX.y/rowY.y/trans.x/trans.y read off Slot4.
  },
  {
    kind: "4d",
    name: "flam3-batch-2-4d",
    equalNCalls: 1,
    system: flam3Batch24,
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    rotation: BENCH_TUMBLE,
    paletteId: "spectrum",
    colorMode: "wBlueOrange",
    sliceOn: true,
    sliceCenter: 0.05,
    sliceWidth: 0.45,
    sliceRelativeColor: true,
    densityTvThreshold: 0.02,
    // The 3D leg's six cases over w-mixing orbits, off Slot4's pool and
    // the 4D lane loop's weight argument.
  },
  {
    kind: "4d",
    name: "flam3-batch-3-4d",
    equalNCalls: 1,
    system: flam3Batch34,
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    rotation: BENCH_TUMBLE,
    paletteId: "spectrum",
    colorMode: "wBlueOrange",
    sliceOn: true,
    sliceCenter: 0.05,
    sliceWidth: 0.45,
    sliceRelativeColor: true,
    densityTvThreshold: 0.02,
    // The 3D leg's six cases over w-mixing orbits, including fan's live
    // trans.x/trans.y read off Slot4.
  },
  {
    kind: "4d",
    name: "flam3-batch-5-4d",
    equalNCalls: 1,
    system: flam3Batch54,
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    rotation: BENCH_TUMBLE,
    paletteId: "spectrum",
    colorMode: "wBlueOrange",
    sliceOn: true,
    sliceCenter: 0.05,
    sliceWidth: 0.45,
    sliceRelativeColor: true,
    densityTvThreshold: 0.02,
    // The 3D leg's seven cases over w-mixing orbits, including popcorn's
    // live trans.x/trans.y read off Slot4.
  },
  {
    kind: "4d",
    name: "flam3-batch-4-4d",
    equalNCalls: 1,
    system: flam3Batch44,
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    rotation: BENCH_TUMBLE,
    paletteId: "spectrum",
    colorMode: "wBlueOrange",
    sliceOn: true,
    sliceCenter: 0.05,
    sliceWidth: 0.45,
    sliceRelativeColor: true,
    densityTvThreshold: 0.02,
    // The 3D leg's cases over w-mixing orbits, off Slot4's pool and its
    // preBlurWeight word (byte 1300).
  },
  {
    kind: "4d",
    name: "flam3-batch-6-4d",
    equalNCalls: 1,
    system: flam3Batch64,
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    rotation: BENCH_TUMBLE,
    paletteId: "spectrum",
    colorMode: "wBlueOrange",
    sliceOn: true,
    sliceCenter: 0.05,
    sliceWidth: 0.45,
    sliceRelativeColor: true,
    densityTvThreshold: 0.02,
    // The 3D leg's eight cases over w-mixing orbits, off Slot4's pool.
  },
  {
    kind: "4d",
    name: "flam3-batch-7-4d",
    equalNCalls: 1,
    system: flam3Batch74,
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    rotation: BENCH_TUMBLE,
    paletteId: "spectrum",
    colorMode: "wBlueOrange",
    sliceOn: true,
    sliceCenter: 0.05,
    sliceWidth: 0.45,
    sliceRelativeColor: true,
    densityTvThreshold: 0.02,
    // The 3D leg's fourteen cases over w-mixing orbits.
  },
  {
    kind: "4d",
    name: "flam3-batch-8-4d",
    equalNCalls: 1,
    system: flam3Batch84,
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    rotation: BENCH_TUMBLE,
    paletteId: "spectrum",
    colorMode: "wBlueOrange",
    sliceOn: true,
    sliceCenter: 0.05,
    sliceWidth: 0.45,
    sliceRelativeColor: true,
    densityTvThreshold: 0.02,
    // The 3D leg's nine cases over w-mixing orbits.
  },
  {
    kind: "4d",
    name: "flam3-batch-9-4d",
    equalNCalls: 1,
    system: flam3Batch94,
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    rotation: BENCH_TUMBLE,
    paletteId: "spectrum",
    colorMode: "wBlueOrange",
    sliceOn: true,
    sliceCenter: 0.05,
    sliceWidth: 0.45,
    sliceRelativeColor: true,
    densityTvThreshold: 0.02,
    // The 3D leg's seven cases over w-mixing orbits, off Slot4's pool.
  },
  {
    kind: "4d",
    name: "flam3-batch-10-4d",
    equalNCalls: 1,
    system: flam3Batch104,
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    rotation: BENCH_TUMBLE,
    paletteId: "spectrum",
    colorMode: "wBlueOrange",
    sliceOn: true,
    sliceCenter: 0.05,
    sliceWidth: 0.45,
    sliceRelativeColor: true,
    densityTvThreshold: 0.02,
    // The 3D leg's ten cases over w-mixing orbits, off Slot4's pool.
  },
  {
    kind: "4d",
    name: "depth-lift-4d",
    system: depthLiftExpanding,
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    rotation: BENCH_TUMBLE,
    paletteId: "spectrum",
    colorMode: "wBlueOrange",
    sliceOn: false,
    sliceCenter: 0,
    sliceWidth: 1,
    sliceRelativeColor: false,
    depthLift: { z: 0.7, w: 0.9 },
    densityTvThreshold: 0.02,
    // A flat system on the 4D path only because of its lift: pins the w
    // pin's zeroed slot rows (packGpuSystem4 = prepareChaosGame4), the z
    // offset at byte 380, the per-map w sheet from colorMin.w (byte 396)
    // and the color walk a non-structural mode now runs.
  },
  {
    kind: "4d",
    name: "inflate-4d",
    system: depthLiftExpanding,
    finalTransform: inflateFlatLens(),
    symmetry: { order: 1, plane: "xz" },
    rotation: BENCH_TUMBLE,
    paletteId: "spectrum",
    colorMode: "wBlueOrange",
    sliceOn: false,
    sliceCenter: 0,
    sliceWidth: 1,
    sliceRelativeColor: false,
    depthLift: { inflateZ: 0.4, inflateW: 0.6 },
    densityTvThreshold: 0.02,
    // Pins packGpuSystem4's inflation against prepareChaosGame4's: the z
    // tilt and the (u, w) tilt composed into post4, the w contraction that
    // replaces toTransform4's expanding mean on these maps, and the lens's
    // z/w pass-through.
  },
  {
    kind: "4d",
    name: "depth-lift-4d-mixed",
    equalNCalls: 1,
    system: flam3Batch64,
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    rotation: BENCH_TUMBLE,
    paletteId: "spectrum",
    colorMode: "wBlueOrange",
    sliceOn: true,
    sliceCenter: 0.05,
    sliceWidth: 0.45,
    sliceRelativeColor: true,
    depthLift: { z: -0.5, w: 0.6 },
    densityTvThreshold: 0.02,
    // A genuinely 4D system: the sheets ride ON TOP of its own w (no pin).
  },
  {
    kind: "4d",
    name: "variation-pool-4d",
    equalNCalls: 2,
    system: variationPool4,
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    rotation: BENCH_TUMBLE,
    paletteId: "spectrum",
    colorMode: "wBlueOrange",
    sliceOn: false,
    sliceCenter: 0,
    sliceWidth: 0.45,
    sliceRelativeColor: false,
    densityTvThreshold: 0.02,
    // The 3D pool leg one dimension up: Slot4's lane block, written by the
    // same shared packer, read by the 4D kernel's own cases.
  },
  {
    kind: "4d",
    name: "fold-zoo-4d",
    equalNCalls: 1,
    system: foldZoo4,
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    rotation: BENCH_TUMBLE,
    paletteId: "legacy",
    colorMode: "wBlueOrange",
    sliceOn: false,
    sliceCenter: 0,
    sliceWidth: 0.35,
    sliceRelativeColor: false,
    // Measured equal-N noise floor: CPU-vs-GPU maeRGB on SwiftShader is
    // 0.225, stable bit-for-bit across repeated runs (see fold-zoo's own
    // comment for why). 2x that (0.45) is below the default 1.0 floor, so
    // maeThreshold stays at the default-equivalent 1.0 rather than tightening
    // below it.
    maeThreshold: 1.0,
    // Uniquely pins: the three Mandelbox fold variations in the 4D
    // WGSL kernel, run over genuinely 4D orbits via foldZoo4's w-mixing
    // blocks (see its doc) — the full 4D radius/box fold, not a w = 0 slice.
  },
  {
    kind: "4d",
    name: "fold-zoo-parameterized-4d",
    equalNCalls: 1,
    system: foldZooParameterized4,
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    rotation: BENCH_TUMBLE,
    paletteId: "legacy",
    colorMode: "wBlueOrange",
    sliceOn: false,
    sliceCenter: 0,
    sliceWidth: 0.35,
    sliceRelativeColor: false,
    // fold-zoo-4d's config verbatim (same tumble, palette, color mode, no
    // slice), so this is that scenario's controlled pair one dimension up
    // — the fold's authored lengths are the only difference between them.
    // Measured equal-N noise floor: 0.066 by the same control-experiment
    // procedure `fold-zoo-parameterized` documents above, and calibrated
    // the same way — the control run on `fold-zoo-4d` itself reads 0.225,
    // the very number its comment records CPU-vs-GPU. 2x that (0.13) is
    // far below the 1.0 default, so the threshold stays at the
    // default-equivalent 1.0 rather than tightening below it (fold-zoo-4d's
    // own reasoning, and it spells the value out for the same reason).
    maeThreshold: 1.0,
    // Uniquely pins: the fold family's AUTHORED lengths in the
    // 4D WGSL kernel — Slot4's per-type `foldRadii` lanes over genuinely
    // 4D orbits, where the fold reads the full 4D radius/box.
  },
  {
    kind: "4d",
    name: "kaleido-4d",
    equalNCalls: 1,
    system: hyperfern,
    finalTransform: null,
    // A genuinely 4D kaleidoscope: a w-plane AND a nonzero twist, so copy k
    // is a DOUBLE rotation (two orthogonal planes turning at once) — the
    // case that has no 3D counterpart at all. Order 4 with a 4-map system
    // packs 16 expanded slots, well inside MAX_TRANSFORMS.
    symmetry: { order: 4, plane: "zw", twist: 1 },
    rotation: BENCH_TUMBLE,
    // "transform" coloring is load-bearing here: it is the ONE color kind
    // that folds a picked slot back onto its base map, so a kernel that
    // dropped the fold would paint each copy a different hue while the CPU
    // oracle repeats the base palette around the kaleidoscope.
    paletteId: "legacy",
    colorMode: "transform",
    sliceOn: false,
    sliceCenter: 0,
    sliceWidth: 0.35,
    sliceRelativeColor: false,
    // Uniquely pins: the 4D kernel's symmetry expansion — Slot4's
    // four post-rotation rows and `hasPost`, the copy-major slot order and
    // its inherited weights/color pair, and Params4's `baseTransformCount`
    // fold. Every other 4D scenario here is order 1, where all of that is
    // zero-filled and inert.
  },
  {
    kind: "4d",
    name: "schedule-4d",
    equalNCalls: 1,
    system: hyperfern,
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    rotation: BENCH_TUMBLE,
    paletteId: "ember",
    colorMode: "wBlueOrange",
    sliceOn: false,
    sliceCenter: 0,
    sliceWidth: 0.35,
    sliceRelativeColor: false,
    // The schedule-sponge leg one dimension up: a genuinely 4D orbit
    // (hyperfern's w-mixing frond) bent through a flat two-map B — packed
    // through toTransform4 exactly as prepareSchedule4 lifts the CPU
    // oracle's. Uniform B weights on purpose: the 3D leg pins the WEIGHTED
    // schedule search, this one the uniform fast path, so between them
    // both branches of each kernel's textually-shared pick are exercised.
    schedule: {
      transforms: [
        {
          id: 0,
          position: [-0.6, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
        },
        {
          id: 1,
          position: [0.6, 0.3, 0],
          rotation: [0, 0, 0.5],
          scale: [0.5, 0.5, 0.5],
        },
      ],
      depth: 2,
    },
    // Measured equal-N reading: CPU-vs-GPU maeRGB on SwiftShader is 0.0034
    // — the composition concentrates mass into few bright cells, so the
    // per-pixel mean is tiny. 2x that is far below the default 1.0 floor,
    // so the threshold stays at the default-equivalent 1.0 (fold-zoo-4d's
    // convention).
    maeThreshold: 1.0,
    // Uniquely pins: the 4D kernel's plot-time schedule stage — the
    // lifted B slots after the lens slot, the per-level draw, and the
    // post-word bending the 4D plotted point before rotor projection.
  },
  {
    kind: "4d",
    name: "chi-kaleido-4d",
    equalNCalls: 1,
    system: () =>
      hyperfern().map((t, i): Transform => ({
        // Block-structured chi over the hyperfern's four maps — {stem,
        // frond} | {left leaflet, right leaflet} — with a 1% leak: the
        // fernSpongeLeak construction reduced onto a genuinely 4D
        // system (the frond map's yw curl carries the orbit out of
        // w = 0, so the chi selection state provably rides a real 4D
        // orbit; probed cloud w extent [-0.27, 0.63]).
        ...t,
        chaos: [0, 1, 2, 3].map((j) => (j < 2 === i < 2 ? 1 : 0.01)),
      })),
    finalTransform: null,
    // Order 3: the ONE chi leg whose expanded slot list is wider than its
    // base list (12 slots over 4 base rows), so the kernel's row indexing
    // (rowBase = baseTransformCount + row * transformCount) and the
    // copy-inherits-its-base's-chi-column rule are both live — the two 3D
    // chi legs are order 1, where transformCount == baseTransformCount
    // and conflating the two counts would cancel out invisibly.
    symmetry: { order: 3, plane: "xy" },
    rotation: BENCH_TUMBLE,
    paletteId: "aurora", // non-legacy => structural LUT coloring.
    colorMode: "wBlueOrange", // ignored under a non-legacy palette.
    sliceOn: false,
    sliceCenter: 0,
    sliceWidth: 0.35,
    sliceRelativeColor: false,
    // Measured equal-N noise floor: 0.183 (the two-seed CPU-vs-itself
    // control, 50.3M iterations each through prepare4D's own derived
    // camera/view — chi-isolated's procedure one dimension up). 2x that
    // is well below the default 1.0, so the threshold stays at the
    // default-equivalent 1.0.
    maeThreshold: 1.0,
    // Uniquely pins: the 4D kernel's chi lane — pickSlot's row draw over
    // packGpuSystem4's transferred table (flame-gpu.ts's shared
    // packChaosRowsTable), the selection state in the 4D chain's aux.w
    // (its one free lane), and chi COMPOSED with the kaleidoscope
    // expansion, which no other chi leg exercises.
  },
];
