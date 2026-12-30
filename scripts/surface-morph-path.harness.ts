/**
 * SURFACE MORPH PATH: the measurement behind continuous-motion Surface block
 * legs (`src/app/surface-block-leg.ts`). Over the shipped presets, how many
 * leg paths can a live Surface session draw in place, why do the rest
 * refuse, and what does the pre-flight cost?
 *
 * The pool is every preset with no subject block, hybrid schedule, tiling
 * or shape trap, which leaves the transform system as the only thing that
 * moves. Its Surface-eligible members (compute available) are paired two
 * ways:
 *
 *   PRESET PAIRS: every unordered pair, departing from the earlier name.
 *   EDIT PAIRS: each preset against nudged copies of itself (positions,
 *     rotations, scales and fold lengths jittered at 10%, 25% and 50% of
 *     the edit scale, two seeds each): the realistic authoring case, a
 *     keyframe that is an edit of the one before it.
 *
 * Each leg is judged once per engine, under that engine's machine fact:
 *
 *   COMPUTE: `admitSurfaceBlockLeg` with compute available, then the
 *     compute session's plan shape at every sample against the departure's
 *     (`surfaceComputeSessionShapeMismatch`, the in-place swap's own test).
 *   WEBGL: the same admission WITHOUT compute (what a WebGL arm can draw at
 *     all), then a dry run of playback: ONE material installed on the
 *     departure and retargeted in place onto each sample in path order
 *     through the tracers' `retarget*` calls, the ones the scene's own
 *     retargets pack through before placing. The first refusal, or a packer
 *     throw, is the leg's verdict.
 *
 * With a WebGPU adapter, compute serves every fold-shaped, escape, bulb and
 * 4D session, and WebGL the fold-free 3D IFS ones; without one, WebGL
 * serves everything that routes (docs/modules/app-surface-compute.md). The
 * targets are the classic ones a plain preset enters with: no balloon,
 * floor, lighting, finishes or tiling. The two columns share each sample's
 * DE build. COSTS times the pieces of one pre-flight.
 *
 * PLACEMENTS: over the legs compute draws in place, the ball the floor and
 * balloon sit under at each sample. BEFORE is the per-frame ball a session
 * install would place from the frame's DE alone; AFTER is
 * `surfaceLegPlacementBall` over the frame's certified ball about the
 * lerped centre (a plain 3D IFS frame is rebuilt with that
 * `enclosureCenter`; every other kind's ball is origin-centred, as are its
 * legs). A JUMP is an adjacent-sample step in the ball's bottom (the
 * floor's height) over 1% of the radius AND over four times the
 * straight-lerp step. GROWTH is how far the placement had to exceed the
 * lerped radius to stay an enclosing ball, and ENCLOSED checks that every
 * placed ball contains its frame's certified ball: exactly in between, and
 * to the probe's float32 storage (1e-6 R) at the endpoints, which are the
 * keyframes' own balls. BEFORE reuses the program check's DE builds.
 *
 * Run:
 *   npx vitest run --config scripts/vitest.harness.config.ts scripts/surface-morph-path
 * Report: scripts/out/surface-morph-path/report.txt, rewritten as each
 * section lands. The verdict is recorded in docs/harness-sheets.md
 * (surface-morph-path).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  admitSurfaceBlockLeg,
  SURFACE_BLOCK_LEG_SAMPLES,
  surfaceBlockLegEntryEnd,
  surfaceBlockLegPath,
  surfaceBlockLegSamples,
  surfaceLegPlacementBall,
  surfaceLegPlacementCenter,
} from "../src/app/surface-block-leg";
import type {
  SurfaceBlockLegAdmission,
  SurfaceBlockLegEnd,
  SurfaceBlockLegProgram,
} from "../src/app/surface-block-leg";
import {
  surfaceComputeSessionPlan,
  surfaceComputeSessionShape,
  surfaceComputeSessionShapeMismatch,
} from "../src/surface/surface-compute-plan";
import type { SurfaceComputeAnyTarget } from "../src/surface/surface-compute-target";
import type {
  SurfaceComputeSessionSettings,
  SurfaceComputeSessionShape,
} from "../src/surface/surface-compute-plan";
import { deriveSurfaceEligibility } from "../src/app/surface-eligibility";
import type { SurfaceRouteKind } from "../src/app/surface-eligibility-types";
import { createSurfaceMaterial } from "../src/surface/surface-material";
import {
  retargetBulbSystem,
  retargetEscapeSystem,
  setBulbSystem,
  setEscapeSystem,
} from "../src/surface/surface-material-escape-system";
import {
  retargetSurfaceSystem,
  setSurfaceSystem,
} from "../src/surface/surface-material-ifs-system";
import { createSurfaceMaterial4 } from "../src/surface/surface-material-4d";
import {
  retargetSurfaceSystem4,
  setSurfaceSystem4,
} from "../src/surface/surface-material-4d-system";
import {
  ifsShadeSlots,
  surfaceSlotColors,
  surfaceTrapIndices,
} from "../src/distance/surface-slots";
import { buildBulbDE } from "../src/distance/bulb-de";
import type { BulbDE } from "../src/distance/bulb-de";
import { buildEscapeDE } from "../src/distance/escape-de";
import type { EscapeDE } from "../src/distance/escape-de";
import { buildEscapeDE4 } from "../src/distance/escape-de-4d";
import type { EscapeDE4 } from "../src/distance/escape-de-4d";
import type { SetAdmissibleEnds } from "../src/remix/morph-set-path";
import {
  PRESET_FINALS,
  PRESET_MENGER_TWISTS,
  PRESET_SCHEDULES,
  PRESET_SPHAIRAHEDRONS,
  PRESET_SPHERE_INVERSIONS,
  PRESET_SYMMETRIES,
  PRESET_TILINGS,
  PRESET_TRAPS,
} from "../src/examples/presets-tables";
import {
  PRESET_NAMES,
  presetTransforms,
} from "../src/examples/presets-catalog";
import type { Preset } from "../src/examples/presets-catalog";
import { mulberry32 } from "../src/shape/rng";
import {
  balloonBall,
  balloonBall4,
  balloonEnclosure,
} from "../src/bounds/balloon-ball";
import { buildSurfaceDE } from "../src/distance/surface-de-build";
import type { SurfaceDE } from "../src/bounds/surface-de-state";
import type { Ball, Transform } from "../src/shape/types";
import { buildSurfaceDE4 } from "../src/distance/surface-de-build-4d";
import type { SurfaceDE4 } from "../src/bounds/surface-de-state-4d";
import type { Vec3 } from "../src/shape/vec";

const OUT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "out",
  "surface-morph-path",
);

const SETTINGS: SurfaceComputeSessionSettings = {
  shadeDeWidth: undefined,
  lighting: false,
  opticsBackend: undefined,
  transportMaxPaths: undefined,
  sphereInversionTransportChunkPaths: undefined,
  sphereInversionExactNormal: false,
  transportLogOff: false,
};
const LIMITS = { maxComputeWorkgroupStorageSize: 16384 };
const WHITE: Vec3 = [1, 1, 1];

const EDIT_AMOUNTS = [0.1, 0.25, 0.5];
const EDIT_SEEDS = 2;

function presetEnd(p: Preset): SurfaceBlockLegEnd {
  return {
    transforms: presetTransforms(p),
    finalTransform: PRESET_FINALS[p]?.() ?? null,
    symmetry: PRESET_SYMMETRIES[p] ?? { order: 1, plane: "xy" },
    balloonEcho: false,
    groundPlane: false,
  };
}

function inPool(p: Preset): boolean {
  return (
    !PRESET_SCHEDULES[p] &&
    !PRESET_TILINGS[p] &&
    !PRESET_TRAPS[p] &&
    !PRESET_SPHERE_INVERSIONS[p] &&
    !PRESET_MENGER_TWISTS[p] &&
    !PRESET_SPHAIRAHEDRONS[p]
  );
}

function routeOf(
  end: SurfaceBlockLegEnd,
  computeAvailable = true,
): SurfaceRouteKind | null {
  const r = deriveSurfaceEligibility(
    end.transforms,
    end.finalTransform,
    end.symmetry,
    { computeAvailable },
  );
  return r.status === "ineligible" ? null : r.kind;
}

/** An edit of `t`: every pose and fold length jittered by `amount` of the
 * edit scale (positions 0.3, rotations 1 rad, scales and fold lengths 30%
 * relative). */
function nudge(t: Transform, rnd: () => number, amount: number): Transform {
  const j = (span: number): number => (rnd() * 2 - 1) * span;
  const rel = (v: number): number => v * (1 + j(amount * 0.3));
  return {
    ...t,
    position: t.position.map((v) => v + j(amount * 0.3)) as Vec3,
    rotation: t.rotation.map((v) => v + j(amount)) as Vec3,
    scale: t.scale.map(rel) as Vec3,
    ...(t.variations
      ? {
          variations: t.variations.map((v) => ({
            ...v,
            ...(v.minRadius !== undefined
              ? { minRadius: rel(v.minRadius) }
              : {}),
            ...(v.fixedRadius !== undefined
              ? { fixedRadius: rel(v.fixedRadius) }
              : {}),
            ...(v.boxLimit !== undefined ? { boxLimit: rel(v.boxLimit) } : {}),
          })),
        }
      : {}),
  };
}

type BuiltDE =
  | { kind: "ifs"; de: SurfaceDE }
  | { kind: "ifs4"; de: SurfaceDE4 }
  | { kind: "escape"; de: EscapeDE }
  | { kind: "escape4"; de: EscapeDE4 }
  | { kind: "bulb"; de: BulbDE };

/** The DE a classic session of `kind` builds for `sample`; a 3D IFS build
 * also certifies its enclosure about `enclosureCenter` when one is given. */
function buildDE(
  sample: SurfaceBlockLegEnd,
  kind: SurfaceRouteKind,
  enclosureCenter?: Vec3,
): BuiltDE {
  const { transforms: t, finalTransform: f, symmetry: s } = sample;
  switch (kind) {
    case "ifs":
      return {
        kind,
        de: enclosureCenter
          ? buildSurfaceDE(t, f, s, { enclosureCenter })
          : buildSurfaceDE(t, f, s),
      };
    case "ifs4":
      return { kind, de: buildSurfaceDE4(t, f, s) };
    case "escape":
      return { kind, de: buildEscapeDE(t, f, s) };
    case "escape4":
      return { kind, de: buildEscapeDE4(t, f, s) };
    case "bulb":
      return { kind, de: buildBulbDE(t, f, s) };
    default:
      throw new Error(`the ${kind} route is outside the swap kinds`);
  }
}

/** One leg's DE builds, shared by both engines' program checks: they sample
 * the same path, so the same sample text is the same DE. */
class LegBuilds {
  private readonly built = new Map<string, BuiltDE>();
  of(sample: SurfaceBlockLegEnd, kind: SurfaceRouteKind): BuiltDE {
    const key = `${kind}|${JSON.stringify([
      sample.transforms,
      sample.finalTransform,
      sample.symmetry,
    ])}`;
    let built = this.built.get(key);
    if (built === undefined) {
      built = buildDE(sample, kind);
      this.built.set(key, built);
    }
    return built;
  }
}

/** The IFS shade wire a session packs, keyed on its own slot list. */
function ifsShade(
  transforms: Transform[],
  de: SurfaceDE | SurfaceDE4,
): { colors: Vec3[]; trapIndices: number[] } {
  const slots = ifsShadeSlots(de);
  return {
    colors: surfaceSlotColors(transforms, slots),
    trapIndices: surfaceTrapIndices(transforms, slots),
  };
}

function computeShapeOf(
  built: BuiltDE,
  transforms: Transform[],
): SurfaceComputeSessionShape {
  let target: SurfaceComputeAnyTarget;
  let shade = { colors: [WHITE], trapIndices: [0] };
  if (built.kind === "ifs") {
    target = { kind: "ifs", de: built.de, balloon: false, groundPlane: false };
    shade = ifsShade(transforms, built.de);
  } else if (built.kind === "ifs4") {
    target = { kind: "ifs4", de: built.de, balloon: false, groundPlane: false };
    shade = ifsShade(transforms, built.de);
  } else if (built.kind === "escape") {
    target = { kind: "escape", de: built.de, groundPlane: false };
  } else if (built.kind === "escape4") {
    target = { kind: "escape4", de: built.de, groundPlane: false };
  } else {
    target = { kind: "bulb", de: built.de, groundPlane: false };
  }
  return surfaceComputeSessionShape(
    surfaceComputeSessionPlan(
      { target, ...shade, materials: null },
      SETTINGS,
      LIMITS,
    ),
  );
}

/** The compute engine's program check: the session plan shape. */
function computeProgram(
  builds: LegBuilds,
): SurfaceBlockLegProgram<SurfaceComputeSessionShape> {
  return {
    of: (sample, kind) =>
      computeShapeOf(builds.of(sample, kind), sample.transforms),
    mismatch: surfaceComputeSessionShapeMismatch,
  };
}

interface WebglSample {
  built: BuiltDE;
  transforms: Transform[];
}

/**
 * A WebGL tracer installed on `live` as a session installs it, returned as
 * its in-place retarget onto a later sample: the tracer's `retarget*` call
 * (variant predicate, then pack) on ONE material, as the scene makes it. Called in path
 * order, every sample is judged against the program the departure
 * compiled, because a retarget that refuses leaves the material untouched
 * and one that lands relinks nothing. A packer throw is a refusal too.
 */
function webglSession(live: WebglSample): (next: WebglSample) => string | null {
  const flip = (next: WebglSample): string =>
    `the route kind changes (${live.built.kind} to ${next.built.kind})`;
  const guard = (retarget: () => string | null): string | null => {
    try {
      return retarget();
    } catch (err) {
      return `the WebGL packer throws: ${String(err).slice(0, 100)}`;
    }
  };
  const b = live.built;
  try {
    if (b.kind === "ifs") {
      const material = createSurfaceMaterial();
      const shade = ifsShade(live.transforms, b.de);
      setSurfaceSystem(material, b.de, shade.colors, shade.trapIndices);
      return (next) =>
        guard(() => {
          if (next.built.kind !== "ifs") return flip(next);
          const s = ifsShade(next.transforms, next.built.de);
          return retargetSurfaceSystem(
            material,
            next.built.de,
            s.colors,
            s.trapIndices,
          );
        });
    }
    if (b.kind === "ifs4") {
      const material = createSurfaceMaterial4();
      const shade = ifsShade(live.transforms, b.de);
      setSurfaceSystem4(material, b.de, shade.colors, shade.trapIndices);
      return (next) =>
        guard(() => {
          if (next.built.kind !== "ifs4") return flip(next);
          const s = ifsShade(next.transforms, next.built.de);
          return retargetSurfaceSystem4(
            material,
            next.built.de,
            s.colors,
            s.trapIndices,
          );
        });
    }
    if (b.kind === "escape") {
      const material = createSurfaceMaterial();
      setEscapeSystem(material, b.de, WHITE);
      return (next) =>
        guard(() =>
          next.built.kind === "escape"
            ? retargetEscapeSystem(material, next.built.de, WHITE)
            : flip(next),
        );
    }
    if (b.kind === "bulb") {
      const material = createSurfaceMaterial();
      setBulbSystem(material, b.de, WHITE);
      return (next) =>
        guard(() =>
          next.built.kind === "bulb"
            ? retargetBulbSystem(material, next.built.de, WHITE)
            : flip(next),
        );
    }
    const why = `no WebGL arm draws the ${b.kind} route`;
    return () => why;
  } catch (err) {
    const why = `the departure does not install on WebGL: ${String(err).slice(0, 100)}`;
    return () => why;
  }
}

/** The WebGL arms' program check: a dry run of playback's retargets. */
function webglProgram(builds: LegBuilds): SurfaceBlockLegProgram<WebglSample> {
  let retarget: ((next: WebglSample) => string | null) | null = null;
  return {
    of: (sample, kind) => ({
      built: builds.of(sample, kind),
      transforms: sample.transforms,
    }),
    mismatch(live, next) {
      retarget ??= webglSession(live);
      return retarget(next);
    },
  };
}

/** One engine's verdict on a leg: its cheap rules, then (when those admit)
 * the same admission with its program check. */
interface EngineVerdict {
  cheap: SurfaceBlockLegAdmission;
  full: SurfaceBlockLegAdmission | null;
}

function judge<P>(
  from: SurfaceBlockLegEnd,
  to: SurfaceBlockLegEnd,
  computeAvailable: boolean,
  program: SurfaceBlockLegProgram<P>,
  path: SetAdmissibleEnds | null = null,
): EngineVerdict {
  const cheap = admitSurfaceBlockLeg(from, to, { computeAvailable, path });
  const full = cheap.admitted
    ? admitSurfaceBlockLeg(from, to, { computeAvailable, program, path })
    : null;
  return { cheap, full };
}

/** A built end's attractor bound about the ORIGIN (`SetPathBounds`): a 3D
 * IFS bound's centre offset plus its radius; a 4D one is origin-centred. */
function originBound(built: BuiltDE): number {
  if (built.kind === "ifs") {
    return Math.hypot(...built.de.boundCenter) + built.de.boundingRadius;
  }
  return built.de.boundingRadius;
}

/** The leg's set-admissible path on one engine's routing, its fold walls
 * priced from the ends' own estimators (what the block player does). */
function setPathOf(
  from: SurfaceBlockLegEnd,
  to: SurfaceBlockLegEnd,
  computeAvailable: boolean,
  kind: SurfaceRouteKind,
  builds: LegBuilds,
): SetAdmissibleEnds | null {
  return surfaceBlockLegPath(from, to, computeAvailable, () => ({
    from: originBound(builds.of(from, kind)),
    to: originBound(builds.of(to, kind)),
  }));
}

interface LegVerdicts {
  compute: EngineVerdict;
  webgl: EngineVerdict;
  /** The set path's verdicts, or null where the leg's path is classic
   * (then the classic verdict is the leg's on that path too). */
  setCompute: EngineVerdict | null;
  setWebgl: EngineVerdict | null;
  /** The ENTERED leg's verdicts (`surfaceBlockLegEntryEnd`), where the set
   * path's cheap rules admit and its program refuses: the session entered
   * once on the path's departure end, then the path drawn in place. */
  enteredCompute: EngineVerdict | null;
  enteredWebgl: EngineVerdict | null;
  computePath: SetAdmissibleEnds | null;
  builds: LegBuilds;
}

function judgeLeg(
  from: SurfaceBlockLegEnd,
  to: SurfaceBlockLegEnd,
  kind: SurfaceRouteKind,
): LegVerdicts {
  const builds = new LegBuilds();
  const computePath = setPathOf(from, to, true, kind, builds);
  const webglPath = setPathOf(from, to, false, kind, builds);
  const setCompute =
    computePath === null
      ? null
      : judge(from, to, true, computeProgram(builds), computePath);
  const setWebgl =
    webglPath === null
      ? null
      : judge(from, to, false, webglProgram(builds), webglPath);
  // What the block player does when the live program refuses the path:
  // enter once on the path's departure end and judge the path from there.
  // Only an INTERIOR refusal enters: the player prices the program on a
  // between-sample. A refusal at the landing alone (a fold retiring: the
  // fold-free arrival keyframe itself) is the mid-leg fallback's, which
  // re-enters on the arrival where the leg ends anyway.
  const enters = (
    set: EngineVerdict | null,
    setPath: SetAdmissibleEnds | null,
  ): setPath is SetAdmissibleEnds =>
    set !== null &&
    setPath !== null &&
    set.full?.admitted === false &&
    (set.full.sample ?? 0) > 0 &&
    (set.full.sample ?? 0) < SURFACE_BLOCK_LEG_SAMPLES;
  const enteredCompute = enters(setCompute, computePath)
    ? judge(
        surfaceBlockLegEntryEnd(from, computePath),
        to,
        true,
        computeProgram(builds),
        computePath,
      )
    : null;
  const enteredWebgl = enters(setWebgl, webglPath)
    ? judge(
        surfaceBlockLegEntryEnd(from, webglPath),
        to,
        false,
        webglProgram(builds),
        webglPath,
      )
    : null;
  return {
    compute: judge(from, to, true, computeProgram(builds)),
    webgl: judge(from, to, false, webglProgram(builds)),
    setCompute,
    setWebgl,
    enteredCompute,
    enteredWebgl,
    computePath,
    builds,
  };
}

/** The ball a session install places for a frame, from its DE alone. */
function sessionBall(built: BuiltDE): Ball {
  switch (built.kind) {
    case "ifs":
      return balloonBall(built.de);
    case "ifs4":
      return balloonBall4(built.de);
    default:
      return { center: [0, 0, 0], radius: built.de.boundingRadius };
  }
}

/** The frame's certified ball about the leg's centre: a plain 3D IFS
 * frame rebuilt with that enclosure centre, any other frame its own
 * origin-centred ball, which is already exact there. */
function frameBall(
  sample: SurfaceBlockLegEnd,
  kind: SurfaceRouteKind,
  built: BuiltDE,
  center: Vec3,
): Ball {
  if (
    built.kind === "ifs" &&
    built.de.final === null &&
    built.de.foldFinal === null
  ) {
    const rebuilt = buildDE(sample, kind, center);
    if (rebuilt.kind === "ifs") return balloonEnclosure(rebuilt.de);
  }
  return sessionBall(built);
}

interface PlacementStat {
  scale: number;
  lerpStep: number;
  before: number;
  after: number;
  growth: number;
  enclosed: boolean;
}

/** BEFORE and AFTER placement balls along one admitted leg (header). */
function placementStat(
  from: SurfaceBlockLegEnd,
  to: SurfaceBlockLegEnd,
  kind: SurfaceRouteKind,
  builds: LegBuilds,
  path: SetAdmissibleEnds | null = null,
): PlacementStat {
  const n = SURFACE_BLOCK_LEG_SAMPLES;
  const samples = surfaceBlockLegSamples(from, to, n, path);
  const builts = samples.map((sample) => builds.of(sample, kind));
  const chosen = builts.map(sessionBall);
  const departure = chosen[0];
  const arrival = chosen[n];
  const frames = samples.map((sample, k) =>
    frameBall(
      sample,
      kind,
      builts[k],
      surfaceLegPlacementCenter(departure, arrival, k / n),
    ),
  );
  const placed = frames.map((frame, k) =>
    surfaceLegPlacementBall(departure, arrival, frame, k / n),
  );
  const bottom = (b: Ball): number => b.center[1] - b.radius;
  const maxStep = (balls: Ball[]): number => {
    let step = 0;
    for (let k = 1; k <= n; k++) {
      step = Math.max(step, Math.abs(bottom(balls[k]) - bottom(balls[k - 1])));
    }
    return step;
  };
  let growth = 0;
  let enclosed = true;
  for (let k = 0; k <= n; k++) {
    const lerped =
      departure.radius + (arrival.radius - departure.radius) * (k / n);
    const p = placed[k];
    growth = Math.max(growth, p.radius - lerped);
    const b = frames[k];
    // Interior samples enclose by construction. The endpoints are the
    // keyframes' own balls, certified from the float64 orbit, while the
    // enclosure reads the probe's float32 storage: about 1e-8 R apart.
    const slack =
      k === 0 || k === n ? p.radius * 1e-6 : p.radius * 1e-12 + 1e-12;
    const contains =
      Math.hypot(
        b.center[0] - p.center[0],
        b.center[1] - p.center[1],
        b.center[2] - p.center[2],
      ) +
        b.radius <=
      p.radius + slack;
    if (!contains) enclosed = false;
  }
  return {
    scale: Math.max(departure.radius, arrival.radius),
    lerpStep: Math.abs(bottom(arrival) - bottom(departure)) / n,
    before: maxStep(chosen),
    after: maxStep(placed),
    growth,
    enclosed,
  };
}

/** PLACEMENTS tallies over a set of legs, by route kind. */
class Placements {
  private readonly stats = new Map<string, PlacementStat[]>();
  private readonly worst: { name: string; stat: PlacementStat }[] = [];
  add(kind: string, name: string, stat: PlacementStat): void {
    this.stats.set(kind, [...(this.stats.get(kind) ?? []), stat]);
    this.worst.push({ name: `${name} [${kind}]`, stat });
  }
  lines(indent: string): string[] {
    const pct = (v: number): string => `${(100 * v).toFixed(2)}%`;
    const jumpy = (step: number, s: PlacementStat): boolean =>
      step > Math.max(0.01 * s.scale, 4 * s.lerpStep);
    const out = [
      `${indent}PLACEMENTS over the legs drawn in place on compute (floor height = the ball's bottom; % of R):`,
    ];
    for (const [kind, ss] of this.stats) {
      out.push(
        `${indent}  ${kind.padEnd(8)} legs ${String(ss.length).padStart(3)}` +
          `  jumps before ${String(ss.filter((s) => jumpy(s.before, s)).length).padStart(3)}` +
          ` after ${String(ss.filter((s) => jumpy(s.after, s)).length).padStart(3)}` +
          `  worst step before ${pct(Math.max(...ss.map((s) => s.before / s.scale)))}` +
          ` after ${pct(Math.max(...ss.map((s) => s.after / s.scale)))}` +
          `  worst growth ${pct(Math.max(...ss.map((s) => s.growth / s.scale)))}` +
          `  enclosed ${ss.every((s) => s.enclosed) ? "all" : "NOT ALL"}`,
      );
    }
    const worst = this.worst
      .slice()
      .sort((a, b) => b.stat.after / b.stat.scale - a.stat.after / a.stat.scale)
      .slice(0, 3);
    for (const { name, stat } of worst) {
      out.push(
        `${indent}  worst after: ${name} step ${pct(stat.after / stat.scale)} (before ${pct(stat.before / stat.scale)}, lerp ${pct(stat.lerpStep / stat.scale)}, growth ${pct(stat.growth / stat.scale)})`,
      );
    }
    return out;
  }
}

/** A refusal reason with its numbers masked, for tallies. */
function reasonClass(reason: string): string {
  return reason.replace(/-?\d+(\.\d+)?/g, "#").slice(0, 150);
}

class Tally {
  private readonly counts = new Map<string, number>();
  private readonly examples = new Map<string, string>();
  add(key: string, example: string): void {
    this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
    if (!this.examples.has(key)) this.examples.set(key, example);
  }
  lines(indent: string): string[] {
    return [...this.counts]
      .sort((a, b) => b[1] - a[1])
      .map(
        ([key, n]) =>
          `${indent}${String(n).padStart(5)}  ${key}   e.g. ${this.examples.get(key) ?? ""}`,
      );
  }
}

/** One engine's tallies over a set of legs. */
class Column {
  private readonly cheap = new Tally();
  private readonly program = new Tally();
  readonly inPlace: string[] = [];
  constructor(private readonly title: string) {}
  add(kind: string, v: EngineVerdict, name: string): void {
    this.cheap.add(
      `${kind}: ${v.cheap.admitted ? "admitted" : reasonClass(v.cheap.reason)}`,
      name,
    );
    if (v.full === null) return;
    if (v.full.admitted) {
      this.program.add(`${kind}: ONE program`, name);
      this.inPlace.push(`${name} [${kind}]`);
    } else {
      this.program.add(
        `${kind}: ${reasonClass(v.full.reason)}`,
        `${name} @k=${String(v.full.sample)}`,
      );
    }
  }
  lines(indent: string): string[] {
    return [
      `${indent}${this.title}, cheap rules:`,
      ...this.cheap.lines(`${indent}  `),
      `${indent}${this.title}, program along the paths the cheap rules admit:`,
      ...this.program.lines(`${indent}  `),
    ];
  }
}

/** Why a verdict refused, or "admitted". */
function verdictReason(v: EngineVerdict): string {
  if (!v.cheap.admitted) return v.cheap.reason;
  if (v.full !== null && !v.full.admitted) return v.full.reason;
  return "admitted";
}

/** What the set path changes over a set of legs, per engine: the legs it
 * lifts into place (by why the classic path refused), the legs it loses
 * (none expected: a leg whose path is classic keeps its verdict), and why
 * the rest still refuse. Legs whose path is classic are not counted. */
class Lift {
  private readonly lifted = new Tally();
  private readonly lost = new Tally();
  private readonly still = new Tally();
  private readonly enteredIn = new Tally();
  private readonly enteredStill = new Tally();
  readonly inPlace = { compute: 0, webgl: 0 };
  readonly classicInPlace = { compute: 0, webgl: 0 };
  /** Set-path legs the live program refuses that draw in place after one
   * entry on the path's departure end. */
  readonly enteredInPlace = { compute: 0, webgl: 0 };
  add(
    engine: "compute" | "webgl",
    kind: string,
    classic: EngineVerdict,
    set: EngineVerdict | null,
    name: string,
    entered: EngineVerdict | null = null,
  ): void {
    const before = classic.full?.admitted === true;
    const after = (set ?? classic).full?.admitted === true;
    if (before) this.classicInPlace[engine]++;
    if (after) this.inPlace[engine]++;
    if (entered !== null) {
      if (entered.full?.admitted === true) {
        this.enteredInPlace[engine]++;
        this.enteredIn.add(
          `${engine} ${kind}: was ${reasonClass(verdictReason(set!))}`,
          name,
        );
      } else {
        this.enteredStill.add(
          `${engine} ${kind}: ${reasonClass(verdictReason(entered))}`,
          name,
        );
      }
    }
    if (set === null) return;
    if (!before && after) {
      this.lifted.add(
        `${engine} ${kind}: was ${reasonClass(verdictReason(classic))}`,
        name,
      );
    } else if (before && !after) {
      this.lost.add(
        `${engine} ${kind}: now ${reasonClass(verdictReason(set))}`,
        name,
      );
    } else if (!after) {
      this.still.add(
        `${engine} ${kind}: ${reasonClass(verdictReason(set))}`,
        name,
      );
    }
  }
  lines(indent: string): string[] {
    return [
      `${indent}SET PATH (ifs and ifs4 legs; escape, bulb and an unchanged map structure stay classic): in place on compute ${String(this.classicInPlace.compute)} -> ${String(this.inPlace.compute)}, on WebGL ${String(this.classicInPlace.webgl)} -> ${String(this.inPlace.webgl)}`,
      `${indent}  lifted into place, by the classic path's refusal:`,
      ...this.lifted.lines(`${indent}    `),
      `${indent}  lost (admitted classically, refused on the set path):`,
      ...this.lost.lines(`${indent}    `),
      `${indent}  still refused on the set path, by its refusal:`,
      ...this.still.lines(`${indent}    `),
      `${indent}ENTERED (the set path's program refusals, the session entered once on the path's departure end): in place on compute ${String(this.enteredInPlace.compute)}, on WebGL ${String(this.enteredInPlace.webgl)}`,
      `${indent}  drawn in place after the entry, by the live program's refusal:`,
      ...this.enteredIn.lines(`${indent}    `),
      `${indent}  still refused after the entry:`,
      ...this.enteredStill.lines(`${indent}    `),
    ];
  }
}

function time(fn: () => void, n: number): number {
  const t0 = performance.now();
  for (let i = 0; i < n; i++) fn();
  return (performance.now() - t0) / n;
}

it("surface morph path: preset pairs, edit pairs, both engines' programs, costs", () => {
  const report: string[] = [];
  const say = (line = ""): void => {
    report.push(line);
  };
  // Each section lands on disk (and its name on stderr) as it finishes, so
  // a long run shows where it is and a stopped one keeps what it measured.
  mkdirSync(OUT_DIR, { recursive: true });
  const t0 = performance.now();
  const flush = (section: string): void => {
    writeFileSync(path.join(OUT_DIR, "report.txt"), `${report.join("\n")}\n`);
    process.stderr.write(
      `[surface-morph-path] ${section} done at ${((performance.now() - t0) / 1000).toFixed(0)} s\n`,
    );
  };

  const pool = PRESET_NAMES.filter(inPool);
  const ends = pool
    .map((p) => ({ p, end: presetEnd(p) }))
    .map((e) => ({ ...e, kind: routeOf(e.end) }))
    .filter((e): e is typeof e & { kind: SurfaceRouteKind } => e.kind !== null);
  const byKind = new Map<string, string[]>();
  for (const e of ends) {
    byKind.set(e.kind, [...(byKind.get(e.kind) ?? []), e.p]);
  }
  const computeOnly = ends.filter((e) => routeOf(e.end, false) === null);
  say(
    `SURFACE MORPH PATH — ${String(SURFACE_BLOCK_LEG_SAMPLES)} steps per leg`,
  );
  say(
    `pool: ${String(pool.length)} presets with no subject block, schedule, tiling or trap; Surface-eligible with compute: ${String(ends.length)}, of which compute-only: ${String(computeOnly.length)} (${computeOnly.map((e) => e.p).join(", ")})`,
  );
  for (const [kind, ps] of byKind) {
    say(
      `  ${kind.padEnd(8)} ${String(ps.length).padStart(3)}  ${ps.join(", ")}`,
    );
  }

  // PRESET PAIRS
  const presetCompute = new Column("COMPUTE (compute available)");
  const presetWebgl = new Column("WEBGL ARMS (no compute)");
  const presetPlacements = new Placements();
  const presetLift = new Lift();
  const presetSetPlacements = new Placements();
  let pairs = 0;
  let sameKind = 0;
  for (let i = 0; i < ends.length; i++) {
    for (let j = i + 1; j < ends.length; j++) {
      const A = ends[i];
      const B = ends[j];
      pairs++;
      if (A.kind !== B.kind) continue;
      sameKind++;
      const name = `${A.p} -> ${B.p}`;
      const v = judgeLeg(A.end, B.end, A.kind);
      presetCompute.add(A.kind, v.compute, name);
      presetWebgl.add(A.kind, v.webgl, name);
      presetLift.add(
        "compute",
        A.kind,
        v.compute,
        v.setCompute,
        name,
        v.enteredCompute,
      );
      presetLift.add(
        "webgl",
        A.kind,
        v.webgl,
        v.setWebgl,
        name,
        v.enteredWebgl,
      );
      if (v.compute.full?.admitted) {
        presetPlacements.add(
          A.kind,
          name,
          placementStat(A.end, B.end, A.kind, v.builds),
        );
      } else if (v.setCompute?.full?.admitted) {
        presetSetPlacements.add(
          A.kind,
          name,
          placementStat(A.end, B.end, A.kind, v.builds, v.computePath),
        );
      }
    }
  }
  say();
  say(
    `PRESET PAIRS: ${String(pairs)} unordered pairs; ${String(pairs - sameKind)} change route kind at the ends (refused); ${String(sameKind)} same-kind pairs:`,
  );
  report.push(...presetCompute.lines("  "));
  report.push(...presetWebgl.lines("  "));
  say(`  drawn in place on compute (${String(presetCompute.inPlace.length)}):`);
  for (const c of presetCompute.inPlace) say(`    ${c}`);
  say(`  drawn in place on WebGL (${String(presetWebgl.inPlace.length)}):`);
  for (const c of presetWebgl.inPlace) say(`    ${c}`);
  report.push(...presetPlacements.lines("  "));
  report.push(...presetLift.lines("  "));
  say("  the set path's lifted compute legs:");
  report.push(...presetSetPlacements.lines("  "));
  flush("preset pairs");

  // EDIT PAIRS
  say();
  say(
    `EDIT PAIRS: each eligible preset against ${String(EDIT_SEEDS)} nudged copies per edit amount`,
  );
  for (const amount of EDIT_AMOUNTS) {
    const editCompute = new Column("COMPUTE (compute available)");
    const editWebgl = new Column("WEBGL ARMS (no compute)");
    const editPlacements = new Placements();
    const editLift = new Lift();
    let legs = 0;
    for (const A of ends) {
      for (let seed = 0; seed < EDIT_SEEDS; seed++) {
        const rnd = mulberry32(
          9001 * (seed + 1) + A.p.length * 31 + Math.round(amount * 1000),
        );
        const B: SurfaceBlockLegEnd = {
          ...A.end,
          transforms: A.end.transforms.map((t) => nudge(t, rnd, amount)),
        };
        if (routeOf(B) !== A.kind) continue; // the edit itself left the route
        legs++;
        const name = `${A.p} #${String(seed)}`;
        const v = judgeLeg(A.end, B, A.kind);
        editCompute.add(A.kind, v.compute, name);
        editWebgl.add(A.kind, v.webgl, name);
        editLift.add(
          "compute",
          A.kind,
          v.compute,
          v.setCompute,
          name,
          v.enteredCompute,
        );
        editLift.add(
          "webgl",
          A.kind,
          v.webgl,
          v.setWebgl,
          name,
          v.enteredWebgl,
        );
        if (v.compute.full?.admitted) {
          editPlacements.add(
            A.kind,
            name,
            placementStat(A.end, B, A.kind, v.builds),
          );
        }
      }
    }
    say(
      `  amount ${String(amount)}: ${String(legs)} legs whose ends share a route kind; in place on compute ${String(editCompute.inPlace.length)}, on WebGL ${String(editWebgl.inPlace.length)}`,
    );
    report.push(...editCompute.lines("    "));
    report.push(...editWebgl.lines("    "));
    report.push(...editPlacements.lines("    "));
    report.push(...editLift.lines("    "));
    flush(`edit pairs at ${String(amount)}`);
  }

  // COSTS
  say();
  say("COSTS (ms, mean per call on this machine):");
  const representative: Preset[] = [
    "default",
    "gearworks",
    "mandelboxKifs",
    "pentatope",
    "mandelboxClassic",
    "mandelbulbClassic",
    "mandelboxBrick",
  ];
  for (const p of representative) {
    if (!PRESET_NAMES.includes(p)) continue;
    const end = presetEnd(p);
    const kind = routeOf(end);
    if (kind === null) {
      say(`  ${p}: not Surface-eligible`);
      continue;
    }
    const n = 10;
    const eligibility = time(() => routeOf(end), n);
    const de = time(() => buildDE(end, kind), n);
    const built = buildDE(end, kind);
    const plan = time(() => computeShapeOf(built, end.transforms), n);
    const nudged: SurfaceBlockLegEnd = {
      ...end,
      transforms: end.transforms.map((t) => nudge(t, mulberry32(7), 0.1)),
    };
    const cheapLeg = time(
      () => admitSurfaceBlockLeg(end, nudged, { computeAvailable: true }),
      3,
    );
    // The whole pre-flight on each engine, fresh builds every time: what a
    // caller pays to price one leg before playing it.
    const fullCompute = time(
      () =>
        admitSurfaceBlockLeg(end, nudged, {
          computeAvailable: true,
          program: computeProgram(new LegBuilds()),
        }),
      2,
    );
    let webglCells = "WebGL: compute-only document";
    if (routeOf(end, false) !== null) {
      const live: WebglSample = { built, transforms: end.transforms };
      const install = time(() => webglSession(live), 5);
      const retarget = webglSession(live);
      const perFrame = time(() => retarget(live), n);
      const fullWebgl = time(
        () =>
          admitSurfaceBlockLeg(end, nudged, {
            computeAvailable: false,
            program: webglProgram(new LegBuilds()),
          }),
        2,
      );
      webglCells = `WebGL install ${install.toFixed(2)} · WebGL retarget ${perFrame.toFixed(3)} · full WebGL pre-flight ${fullWebgl.toFixed(1)}`;
    }
    say(
      `  ${p.padEnd(18)} ${kind.padEnd(8)} eligibility ${eligibility.toFixed(2)} · DE build ${de.toFixed(2)} · compute plan ${plan.toFixed(2)} · cheap pre-flight ${cheapLeg.toFixed(1)} · full compute pre-flight ${fullCompute.toFixed(1)} · ${webglCells}`,
    );
  }
  say(
    `  (a pre-flight judges ${String(SURFACE_BLOCK_LEG_SAMPLES + 1)} samples; a full one also builds a DE and prices a program per sample)`,
  );
  flush("costs");
  console.log(report.join("\n"));
}, 3_600_000);
