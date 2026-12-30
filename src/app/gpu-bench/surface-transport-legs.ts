/**
 * Light through glass, step by step against the CPU's tracer
 * (`surface-transport-fixture.ts`).
 */
import { mulberry32 } from "../../fractal/rng";
import { resolveSphereInversion } from "../../fractal/sphere-inversion";
import type { SphereInversionAuthored } from "../../fractal/sphere-inversion";
import {
  buildSphereInversionDE,
  sphereInversionContains,
  sphereInversionSignedDistance,
} from "../../fractal/sphere-inversion-de";
import {
  buildSphereInversionDE4,
  sphereInversionContains4,
  sphereInversionSignedDistance4,
} from "../../fractal/sphere-inversion-de-4d";
import {
  SURFACE_GPU_TRANSPORT_COMPLETE,
  SURFACE_GPU_TRANSPORT_INVALID,
  SURFACE_GPU_TRANSPORT_PENDING,
  SURFACE_GPU_TRANSPORT_RESIDUAL,
  SURFACE_GPU_TRANSPORT_UNRESOLVED,
} from "../../fractal/surface-de-gpu-layout";
import {
  packSphereInversion4GpuParams,
  packSphereInversionGpuParams,
} from "../../fractal/surface-de-gpu-pack4";
import { packSurfaceGpuOpticsMaps } from "../../fractal/surface-de-gpu-shade";
import { surfaceDeKernelWgsl } from "../../fractal/surface-de-gpu";
import type { SurfaceGpu4View } from "../../fractal/surface-de-gpu-pack4";
import type { SurfaceGpuKernelOptions } from "../../fractal/surface-de-gpu-options";
import {
  DIELECTRIC_ABSORPTION,
  DIELECTRIC_CROSSING_EPS_REL,
  DIELECTRIC_DISTORTION_NORMAL_REL,
  DIELECTRIC_INITIAL_BRANCH_THETA,
  DIELECTRIC_IOR,
} from "../../fractal/surface-dielectric";
import { resolveSurfaceFinish } from "../../fractal/surface-finish";
import { resolveSurfacePattern } from "../../fractal/surface-pattern";
import {
  SPHERE_INVERSION_GPU_SLACK,
  packSphereInversionGpuTables,
} from "../../fractal/surface-sphere-inversion-gpu";
import type { Vec3 } from "../../fractal/vec";
import type { ActivityBadge } from "./page";
import { buildSurfacePipeline, createSurfaceBuffer } from "./surface-device";
import type {
  SurfaceTransportAgreementRow,
  SurfaceTransportLegBackend,
} from "./surface-rows";
import {
  transportOpticalNormal,
  transportShadowVisibilityCPU,
  transportSolidBoundaryQueryCPU,
  transportTerminalDisplacementCPU,
  transportTraceCPU,
} from "./surface-transport-fixture";
import type {
  TransportBoundaryKind,
  TransportBoundaryResult,
  TransportFixtureSystem,
  TransportQueryFn,
  TransportTraceStatus,
} from "./surface-transport-fixture";

/**
 * The transport agreement legs' control entry, appended to an optics
 * shade-mode module (`surfaceDeKernelWgsl({ mode: "shade", optics: true, … })`)
 * — one dispatchable probe per control query against the kernel's OWN
 * emitted transport: mode 1 runs the leg backend's boundary query, mode 0
 * runs `transportTrace` against the fixed backdrop the CPU twin's
 * `bgLinear` mirrors (`SURFACE_TRANSPORT_CONTROL_BG`). Read through
 * `layout: "auto"`: the pipeline is created for this entry alone, so its
 * derived bind-group layout carries only the bindings the control
 * transitively uses — params, sphere tables, optics and the two control buffers. The
 * shade entry's texture/shadeMaps/transport tail bindings stay out of the
 * derived layout and are never created. The bounds discipline is the
 * caller's: queries are padded to a workgroup multiple so `gid.x` never
 * indexes past the array.
 */
export function surfaceTransportControlWgsl(
  /** The entry's workgroup size — MUST match the leg kernel's
   * `workgroupSize` option: one module, and under the shared frontier the
   * workgroup arrays are sized `width * workgroupSize`, so a control entry
   * at 64 lanes over a 32-lane frontier writes past every slot's rows. */
  wg = SURFACE_TRANSPORT_WG,
): string {
  return `
struct ControlQuery {
  origin: vec3f,
  dir: vec3f,
  anchorPoint: vec3f,
  eps: f32,
  ior: f32,
  radius: f32,
  absorb: vec3f,
  theta: f32,
  anchorPresent: u32,
  mode: u32,
  inside: u32,
  // Shadow corridor and stride clamp.
  ballC: vec3f,
  ballR: f32,
  visR: f32,
  // The optical distortion's authored word (lane 1.y) — the trace probes
  // pass it through; zero on every probe that pins the straight terminal.
  // Fills the 128-byte stride's last word (offset 116); the stride does
  // not move.
  distortion: f32,
}
struct ControlResult {
  a: vec4f,
  b: vec4f,
  c: vec4f,
  d: vec4f,
}
@group(0) @binding(16) var<storage, read> controlQueries: array<ControlQuery>;
@group(0) @binding(17) var<storage, read_write> controlResults: array<ControlResult>;
@compute @workgroup_size(${wg})
fn controlTransport(
  @builtin(global_invocation_id) gid: vec3u,
  @builtin(local_invocation_index) li: u32,
) {
  let q = controlQueries[gid.x];
  var r: ControlResult;
  if (q.mode == 1u) {
    let hit = transportNextBoundary(q.origin, q.dir, q.anchorPresent, q.anchorPoint, q.inside, q.eps, li);
    r.a = vec4f(f32(hit.kind), f32(hit.reason), hit.t, 0.0);
    r.b = vec4f(hit.normal, 0.0);
    r.c = vec4f(0.0);
    r.d = vec4f(0.0);
  } else if (q.mode == 2u) {
    // The shadow query reads the trace material from slot zero.
    let vis = transportShadowVisibility(q.origin, q.dir, q.ballC, q.ballR, q.visR);
    r.a = vec4f(0.0);
    r.b = vec4f(vis, 0.0);
    r.c = vec4f(0.0);
    r.d = vec4f(0.0);
  } else if (q.mode == 3u) {
    // A fixed backdrop hides terminal displacement, so probe the offset directly.
    let nS = transportSmoothedNormal(q.origin, ${DIELECTRIC_DISTORTION_NORMAL_REL} * q.radius, li);
    let disp = dielectricSlabDisplacement(q.dir[0], q.dir[1], q.dir[2], nS[0], nS[1], nS[2], q.ior, q.distortion * q.radius, q.distortion * q.radius);
    r.a = vec4f(disp[0], disp[1], disp[2], disp[3]);
    r.b = vec4f(nS, 0.0);
    r.c = vec4f(0.0);
    r.d = vec4f(0.0);
  } else if (q.mode == 4u) {
    // The sphere-inversion field probe:
    // the SIGNED field the query marches and the membership bit, at
    // q.origin — the real-driver half of each field's f32 argument.
    r.a = vec4f(transportSolidField(q.origin), select(0.0, 1.0, transportSolidContains(q.origin)), 0.0, 0.0);
    r.b = vec4f(0.0);
    r.c = vec4f(0.0);
    r.d = vec4f(0.0);
  } else {
    // The control probes anchor at the fixture's TRUE boundary, so the
    // trace's primary anchor skip is zero (the CPU twin's default).
    let traced = transportTrace(q.origin, q.dir, q.theta, q.ior, q.radius, q.absorb, vec3f(0.25, 0.35, 0.45), li, q.distortion);
    r.a = vec4f(f32(traced.status), f32(traced.failure), f32(traced.reason), traced.residual);
    r.b = vec4f(traced.radiance, 0.0);
    r.c = vec4f(0.0);
    r.d = vec4f(0.0);
  }
  controlResults[gid.x] = r;
}
`;
}

/** Control-entry workgroup size — also the control entry's own
 * `@workgroup_size` and the dispatch granularity the query padding
 * rounds to, so `gid.x` never indexes past the padded array. */
const SURFACE_TRANSPORT_WG = 64;

/** The shared-frontier transport arm's workgroup size: the LDS budget at
 * the fold width is 14 arrays × width × WG × 4 B (fcX..fnCert), so WG 32
 * spends 21,504 B of the 32,768 B default `maxComputeWorkgroupStorageSize`
 * where WG 64 (43,008 B) would fail creation. */
/** One `ControlQuery`'s wire stride: three vec3f at their 16-byte
 * alignment, then eps/ior/radius at 44/48/52, absorb at its aligned 64,
 * theta/anchorPresent/mode/inside at 76/80/84/88, the mode-2 corridor's
 * ballC/ballR/visR at 96/108/112, the trace probes' distortion word at
 * 116, rounded up to the struct's 16-byte alignment. */
const SURFACE_TRANSPORT_QUERY_STRIDE_BYTES = 128;

/** The distortion trace probes' authored slab (the resolved material's
 * multiplier of the probe material's radius) — the qualified panels'
 * working value, mirrored by the twin's own displacement. */
const SURFACE_TRANSPORT_DISTORTION_PROBE = 0.08;

/** The trace probe's fixed backdrop, DISPLAY space — MUST stay equal to
 * the control WGSL's literal `vec3f(0.25, 0.35, 0.45)` byte for byte: the
 * kernel's `transportRearRadiance` linearizes it internally (pow 2.2) and
 * the CPU twin's `bgLinear` is derived from THIS definition, so the host
 * side has one place the two agree from. */
const SURFACE_TRANSPORT_CONTROL_BG: Vec3 = [0.25, 0.35, 0.45];

/** {@link SURFACE_TRANSPORT_CONTROL_BG} linearized per channel (the file's
 * 2.2 convention) — the fixture trace's `bgLinear`. */
const SURFACE_TRANSPORT_CONTROL_BG_LINEAR: Vec3 = [
  Math.pow(SURFACE_TRANSPORT_CONTROL_BG[0], 2.2),
  Math.pow(SURFACE_TRANSPORT_CONTROL_BG[1], 2.2),
  Math.pow(SURFACE_TRANSPORT_CONTROL_BG[2], 2.2),
];

/** The probe camera's ndc grid — spanning the object disc, which
 * subtends roughly ±0.6 of tangent from the canonical 2·R camera. The
 * dense second sweep covers sparse canonical poses (a 4D system's w = 0
 * slice can present a thin or empty disc from any one camera). */
const SURFACE_TRANSPORT_PROBE_NDC = [-0.6, -0.2, 0.2, 0.6];

const SURFACE_TRANSPORT_PROBE_NDC_DENSE = [
  -0.9, -0.675, -0.45, -0.225, 0, 0.225, 0.45, 0.675, 0.9,
];

/** Cap on kept hit rays (each becomes one trace + two boundary probes). */
const SURFACE_TRANSPORT_PROBE_RAYS = 8;

/** The legs' bounded per-sample path budget — both engines run the SAME
 * number, so the agreement is of the arithmetic, not of the shipped
 * production budget. The heavy fold fixture's 2048-path traces cost
 * seconds per probe even on the GPU, and one dispatch past the kernel
 * driver's job timeout loses the device (measured: two runs died exactly
 * here) — the runtime's own caps knob exists for precisely this bound. */
const SURFACE_TRANSPORT_LEG_MAX_PATHS = 128;

/** The sphere-inversion legs' chain-replay arm: at most this many of the
 * twin's own boundary queries per probe are replayed on the GPU — the leg's
 * whole path budget, so a trace that spends its cap is replayed entire. */
const SURFACE_TRANSPORT_CHAIN_REPLAY_CAP = SURFACE_TRANSPORT_LEG_MAX_PATHS;

/** The sphere-inversion legs' field arm: member points sampled per leg (each
 * also seeds a bisected pair toward the boundary). */
const SURFACE_TRANSPORT_FIELD_PROBES = 600;

/** Cap exclusions per sphere-inversion leg before the agreement check fails. */
const SURFACE_TRANSPORT_FLIP_CAP = 8;

/** One ULP-scale perturbation of a probe point, per axis — the
 * {@link forwardQueryStable} neighbor construction verbatim. */
function surfaceTransportUlpNeighbors(p: Vec3): Vec3[] {
  const out: Vec3[] = [];
  for (let axis = 0; axis < 3; axis++) {
    for (const dir of [1, -1]) {
      const q: Vec3 = [p[0], p[1], p[2]];
      const base = Math.fround(q[axis]);
      const step = Math.max(Math.abs(base) * 1.2e-7, 1e-38);
      q[axis] = Math.fround(base + dir * step);
      out.push(q);
    }
  }
  return out;
}

/** The CPU probe-selection march's step budget — a grazing ray takes many
 * shrinking steps; past it the ray simply counts as a miss (never a
 * hang). Pure probe selection: both engines trace from the SAME CPU
 * hit point, so the cap only ever trims the probe list. */
const SURFACE_TRANSPORT_HIT_MARCH_STEPS = 4096;

/** The trace status codes read off the control result's `.a.x`, mapped
 * from the fixture's own status vocabulary — the runtime's exported
 * SURFACE_GPU_TRANSPORT_* constants, never restated literals. */
const TRANSPORT_TRACE_STATUS_CODES: Record<TransportTraceStatus, number> = {
  pending: SURFACE_GPU_TRANSPORT_PENDING,
  complete: SURFACE_GPU_TRANSPORT_COMPLETE,
  residual: SURFACE_GPU_TRANSPORT_RESIDUAL,
  unresolved: SURFACE_GPU_TRANSPORT_UNRESOLVED,
  invalid: SURFACE_GPU_TRANSPORT_INVALID,
};

/** The emitted `TransportBoundary` struct's kind codes (1 boundary, 2
 * miss, 3 refused — surface-de-gpu.ts's optics-block comment), mapped
 * from the fixture's kind vocabulary. */
const TRANSPORT_BOUNDARY_KIND_CODES: Record<TransportBoundaryKind, number> = {
  boundary: 1,
  miss: 2,
  refused: 3,
};

interface SurfaceTransportLegSpec {
  core: "sphereInv" | "sphereInv4";
  systemName: string;
  /** Exact membership and the signed field under the same rotor. */
  backend: SurfaceTransportLegBackend;
  options: SurfaceGpuKernelOptions;
  /** The kind's own params packer — the run params' `visibleRadius`/
   * `stepScale` come from the real DE (the packer's offsets 20/24), so the
   * control's domain gate and march scale are exactly the fixture's. */
  packParams: (itemCount: number) => ArrayBuffer;
  packMaps: () => Float32Array;
  /** Diameter of the depth-zero seed ball at normal incidence. */
  analyticChord?: number;
  shadowXZ: readonly [number, number];
  /** Extra camera rays beyond the canonical grid, each CPU-marched to its
   * own primary hit and then run through every arm like a grid probe —
   * the family-specific geometry (a pole, a tangency cusp, a graze) the
   * grid cannot aim at. A ray that finds no primary hit THROWS: an extra
   * probe exists to exercise one named case, never to vanish. */
  extraProbes?: readonly { label: string; ro: Vec3; dir: Vec3 }[];
  fixture: TransportFixtureSystem;
}

/**
 * The transport legs' deterministic probe set (no RNG — the fixture
 * vocabulary's own discipline): a canonical camera at
 * `visibleRadius·(0.9, 0.55, 1.7)` looking at the origin, a 4x4 ndc grid
 * over the object, each direction CPU-marched by the fixture system's own
 * estimator to its first primary hit (`estimate < visibleRadius·1e-3` —
 * the transport's own eps scale) or out past `3·visibleRadius`. Returns
 * the first {@link SURFACE_TRANSPORT_PROBE_RAYS} hit rays in grid order.
 */
function surfaceTransportProbes(
  fixture: TransportFixtureSystem,
  grid: readonly number[] = SURFACE_TRANSPORT_PROBE_NDC,
): { hitPos: Vec3; dir: Vec3 }[] {
  const visR = fixture.visibleRadius;
  const ro: Vec3 = [0.9 * visR, 0.55 * visR, 1.7 * visR];
  const roLen = Math.hypot(ro[0], ro[1], ro[2]);
  const fwd: Vec3 = [-ro[0] / roLen, -ro[1] / roLen, -ro[2] / roLen];
  // right = normalize(cross(fwd, worldUp)), up = cross(right, fwd) — a
  // right-handed look-at basis; fwd is never parallel to worldUp here.
  const rightLen = Math.hypot(-fwd[2], 0, fwd[0]);
  const right: Vec3 = [-fwd[2] / rightLen, 0, fwd[0] / rightLen];
  const up: Vec3 = [
    right[1] * fwd[2] - right[2] * fwd[1],
    right[2] * fwd[0] - right[0] * fwd[2],
    right[0] * fwd[1] - right[1] * fwd[0],
  ];
  const probes: { hitPos: Vec3; dir: Vec3 }[] = [];
  for (const ny of grid) {
    for (const nx of grid) {
      if (probes.length >= SURFACE_TRANSPORT_PROBE_RAYS) return probes;
      const spread: Vec3 = [
        fwd[0] + right[0] * nx + up[0] * ny,
        fwd[1] + right[1] * nx + up[1] * ny,
        fwd[2] + right[2] * nx + up[2] * ny,
      ];
      const dLen = Math.hypot(spread[0], spread[1], spread[2]);
      const dir: Vec3 = [spread[0] / dLen, spread[1] / dLen, spread[2] / dLen];
      let t = 0;
      let hitPos: Vec3 | null = null;
      for (let step = 0; step < SURFACE_TRANSPORT_HIT_MARCH_STEPS; step++) {
        const p: Vec3 = [
          ro[0] + dir[0] * t,
          ro[1] + dir[1] * t,
          ro[2] + dir[2] * t,
        ];
        const d = fixture.estimate(p);
        if (d < visR * 1e-3) {
          hitPos = p;
          break;
        }
        t += d * fixture.stepScale;
        if (t > 3 * visR) break;
      }
      if (hitPos) probes.push({ hitPos, dir });
    }
  }
  return probes;
}

/** One named extra probe's primary hit: the grid's own march (the
 * fixture's estimator, the `visibleRadius·1e-3` hit test, the fixture's
 * step scale) from an arbitrary eye, bounded by the eye's distance plus
 * three visible radii. `null` when the ray finds nothing. */
function surfaceTransportMarchProbe(
  fixture: TransportFixtureSystem,
  ro: Vec3,
  dir: Vec3,
): { hitPos: Vec3; dir: Vec3 } | null {
  const visR = fixture.visibleRadius;
  const len = Math.hypot(dir[0], dir[1], dir[2]);
  const d: Vec3 = [dir[0] / len, dir[1] / len, dir[2] / len];
  const tMax = Math.hypot(ro[0], ro[1], ro[2]) + 3 * visR;
  let t = 0;
  for (let step = 0; step < SURFACE_TRANSPORT_HIT_MARCH_STEPS; step++) {
    const p: Vec3 = [ro[0] + d[0] * t, ro[1] + d[1] * t, ro[2] + d[2] * t];
    const e = fixture.estimate(p);
    if (e < visR * 1e-3) return { hitPos: p, dir: d };
    t += Math.max(e, 0) * fixture.stepScale;
    if (t > tMax) return null;
  }
  return null;
}

/** Is a TRACE probe chaos-stable at f32 scale? The CPU twin re-traces the
 * probe from its origin and from six ULP neighbors: stable iff all seven
 * agree on status, residual (5e-3) and radiance (3e-3). */
function surfaceTransportTraceProbeStable(
  fixture: TransportFixtureSystem,
  origin: Vec3,
  dir: Vec3,
  caps: { maxProcessedPaths: number; maxInterfaces: number },
  query: TransportQueryFn,
): boolean {
  const material = {
    ior: DIELECTRIC_IOR,
    absorption: DIELECTRIC_ABSORPTION,
    radius: fixture.visibleRadius,
  };
  const base = transportTraceCPU(
    fixture,
    origin,
    dir,
    DIELECTRIC_INITIAL_BRANCH_THETA,
    material,
    SURFACE_TRANSPORT_CONTROL_BG_LINEAR,
    caps,
    query,
  );
  const agrees = (r: ReturnType<typeof transportTraceCPU>): boolean =>
    r.status === base.status &&
    Math.abs(r.residual - base.residual) <= 5e-3 &&
    r.radiance.every((c, i) => Math.abs(c - base.radiance[i]) <= 3e-3);
  for (const q of surfaceTransportUlpNeighbors(origin)) {
    if (
      !agrees(
        transportTraceCPU(
          fixture,
          q,
          dir,
          DIELECTRIC_INITIAL_BRANCH_THETA,
          material,
          SURFACE_TRANSPORT_CONTROL_BG_LINEAR,
          caps,
          query,
        ),
      )
    ) {
      return false;
    }
  }
  return true;
}

/** Is a BOUNDARY probe chaos-stable at f32 scale? Same ensemble, on the
 * twin boundary query: kind, reason, t (1e-3 of the radius) and normal
 * (3e-2) must agree across the origin's ULP neighbors. */
function surfaceTransportBoundaryProbeStable(
  fixture: TransportFixtureSystem,
  origin: Vec3,
  twin: (origin: Vec3) => TransportBoundaryResult,
): boolean {
  const base = twin(origin);
  const agrees = (r: TransportBoundaryResult): boolean =>
    r.kind === base.kind &&
    r.reason === base.reason &&
    Math.abs(r.t - base.t) <= 1e-3 * fixture.visibleRadius &&
    r.normal.every((c, i) => Math.abs(c - base.normal[i]) <= 3e-2);
  for (const q of surfaceTransportUlpNeighbors(origin)) {
    if (!agrees(twin(q))) {
      return false;
    }
  }
  return true;
}

/** A sparse canonical pose's fallback probe: a SEEDED UNIFORM SAMPLE of
 * the visible ball (mulberry32, fixed seed — deterministic run to run),
 * keeping the first points the estimator puts on the surface — the
 * escape-family instrument rule (a seeded sample, never a grid: a grid
 * aliases against a fold's walls, and a sparse w = 0 slice's surface
 * fragments are exactly the kind of target a camera grid misses). Each
 * kept surface point carries one direction from a small fixed set, so
 * the traces exercise different approaches. */
function surfaceTransportProbesSeeded(
  fixture: TransportFixtureSystem,
): { hitPos: Vec3; dir: Vec3 }[] {
  const visR = fixture.visibleRadius;
  const rng = mulberry32(0x5e1d70);
  const directions: Vec3[] = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    [0.5773502691896258, 0.5773502691896258, 0.5773502691896258],
    [-0.5773502691896258, 0.5773502691896258, -0.5773502691896258],
    [0.7071067811865476, 0, -0.7071067811865476],
  ];
  // Keep the sample's SMALLEST-DE points: a razor-thin w = 0 slice may
  // put no sampled point inside the epsHit threshold at all, and the
  // nearest-to-surface ones still pin the arithmetic (both engines run
  // the same origin — the trace treats it as the entry boundary either
  // way). The caller discloses when the threshold was not met.
  const candidates: { p: Vec3; d: number }[] = [];
  const samples = 40000;
  for (let i = 0; i < samples; i++) {
    // Uniform in the ball: rejection on the unit cube.
    const x = rng() * 2 - 1;
    const y = rng() * 2 - 1;
    const z = rng() * 2 - 1;
    if (x * x + y * y + z * z > 0.81) continue;
    const p: Vec3 = [x * visR * 0.9, y * visR * 0.9, z * visR * 0.9];
    candidates.push({ p, d: fixture.estimate(p) });
  }
  candidates.sort((a, b) => a.d - b.d);
  return candidates.slice(0, SURFACE_TRANSPORT_PROBE_RAYS).map((c, i) => ({
    hitPos: c.p,
    dir: directions[i % directions.length],
  }));
}

/** The seeded probe's on-surface threshold, exported for the leg's
 * disclosure: how many kept origins actually sat within the transport's
 * own crossing scale of the surface. */
function surfaceTransportProbeOnSurface(
  fixture: TransportFixtureSystem,
  probes: { hitPos: Vec3 }[],
): number {
  const epsHit = fixture.visibleRadius * 1e-3;
  return probes.filter((p) => fixture.estimate(p.hitPos) < epsHit).length;
}

export async function runSurfaceTransportAgreementLegs(
  device: GPUDevice,
  status: (text: string) => void,
  activity: ActivityBadge,
  /** Live notes, wired straight into the result's notes so a leg that
   * THROWS (or loses the device mid-dispatch) leaves its progress trail
   * in the record — the failure reports survive the throw. */
  onNote: (text: string) => void = () => {},
): Promise<{
  rows: SurfaceTransportAgreementRow[];
  notes: string[];
}> {
  const notes: string[] = [];
  const note = (text: string): void => {
    notes.push(text);
    onNote(text);
  };
  const legs: SurfaceTransportLegSpec[] = [];
  // The canonical identity pose every 4D leg packs and evaluates through
  // (surface-transport-fixture.ts's frozen pose).
  const canonicalView4: SurfaceGpu4View = {
    rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    w0: 0,
    sliceHalfW: 0,
  };

  // The sphere-inversion GLASS backend's legs (both dimensions): the
  // family's signed field under the closed-solid query, with the exact
  // membership gate the twin carries through the fixture's `contains`. Two
  // constructions per dimension. The ORBIT is the look gate's own subject —
  // a near-kissing arrangement (radius fraction 0.99) at depth 3, where the
  // look is clean glass and the bound still dips into the band at every
  // tangency — with three named rays the canonical grid cannot aim at: one
  // straight down a generator's axis onto its POLE (the fold's refused
  // centre; the creep must end in a refusal, never a silent background
  // hit), one through the near-CUSP where two generators almost touch
  // (the bound reaches ~0 with no membership; the unanchored arm marches
  // back through it), and one seed-tangent WINDOW ray between the
  // generators (a graze along the seed's silhouette in 3D). The ANALYTIC
  // control is the depth-0 construction whose orbit IS the seed ball
  // (generators reach in to 0.3, the seed is 0.28), so the through-origin
  // shadow probe pays exactly (1-F0)²·Beer over the 0.56 chord —
  // independent of the kernel and the twin. 4D uses cross8 (its w = 0
  // slice is oct6's picture) at the canonical identity pose, reading the
  // 4D field at frozen w = 0 exactly as the kernel's lift does there.
  const pushSphereInversionGlassLeg = (
    fourD: boolean,
    variant: "orbit" | "analytic",
  ): void => {
    const authored: SphereInversionAuthored =
      variant === "analytic"
        ? {
            arrangement: fourD ? "cross8" : "oct6",
            seed: { kind: "ball", size: 0.28 },
            depth: 0,
          }
        : {
            arrangement: fourD ? "cross8" : "oct6",
            radiusFraction: 0.99,
            seed: { kind: "ball", size: fourD ? 0.42 : 0.28 },
            depth: 3,
          };
    const resolution = resolveSphereInversion(authored);
    if (!resolution.ok) {
      throw new Error(
        `transport sphere-inversion: ${resolution.reasons.join("; ")}`,
      );
    }
    const construction = resolution.construction;
    const de = fourD
      ? buildSphereInversionDE4(construction)
      : buildSphereInversionDE(construction);
    const gpu = packSphereInversionGpuTables(de);
    const window = Math.sqrt(1 / 3);
    const tangent = fourD ? 0.4195 : 0.2795;
    legs.push({
      core: fourD ? "sphereInv4" : "sphereInv",
      systemName: `sphereInversionGlass${variant === "analytic" ? "Ball" : "Orbit"}${fourD ? "4" : "3"}`,
      backend: "sphereInversion",
      ...(variant === "analytic"
        ? { analyticChord: 0.56, shadowXZ: [0, 0] as const }
        : {
            shadowXZ: [0, 0] as const,
            extraProbes: [
              {
                label: "pole (down a generator's axis)",
                ro: [1, 0, 2.5],
                dir: [0, 0, -1],
              },
              {
                label: "near-cusp (between two generators)",
                ro: [3 * window, 3 * window, 3 * window],
                dir: [0.5 - 3 * window, 0.5 - 3 * window, -3 * window],
              },
              {
                label: "seed-tangent window ray",
                ro: [
                  3 * window + tangent * Math.SQRT1_2,
                  3 * window - tangent * Math.SQRT1_2,
                  3 * window,
                ],
                dir: [-window, -window, -window],
              },
            ],
          }),
      options: {
        mode: "shade",
        core: fourD ? "sphereInv4" : "sphereInv",
        width: 4,
        workgroupSize: SURFACE_TRANSPORT_WG,
        sharedFrontier: false,
        bnbStage2: false,
        optics: true,
        opticsBackend: "sphereInversion",
        transportMaxPaths: SURFACE_TRANSPORT_LEG_MAX_PATHS,
      },
      packParams: (n) =>
        fourD
          ? packSphereInversion4GpuParams(gpu, canonicalView4, {
              itemCount: n,
              cutoff: 0,
            })
          : packSphereInversionGpuParams(gpu, { itemCount: n, cutoff: 0 }),
      packMaps: () => gpu.data,
      fixture: {
        estimate: (p) =>
          fourD
            ? sphereInversionSignedDistance4(de, [p[0], p[1], p[2], 0])
            : sphereInversionSignedDistance(de, p),
        contains: (p) =>
          fourD
            ? sphereInversionContains4(de, [p[0], p[1], p[2], 0])
            : sphereInversionContains(de, p),
        stepScale: 1,
        visibleRadius: de.boundingRadius,
        // Start at the display hit and test for a real crossing, so a
        // silhouette near-miss sees the background. The owned-primary chain
        // visits mid-trace anchored restarts beside the near-kissing
        // tangencies, where the twin's OWN answers bifurcate across one
        // f32 ulp of the origin (measured on the orbit leg's near-cusp
        // chain: three neighbours at t 2·eps, three at t 7·eps) — the
        // realization-split class the ensemble excludes and counts, never
        // a kernel defect to gate.
        ownsPrimary: true,
      },
    });
  };
  pushSphereInversionGlassLeg(false, "analytic");
  pushSphereInversionGlassLeg(true, "analytic");
  pushSphereInversionGlassLeg(false, "orbit");
  pushSphereInversionGlassLeg(true, "orbit");

  const rows: SurfaceTransportAgreementRow[] = [];
  for (const leg of legs) {
    note(`transport: leg ${leg.core} (${leg.systemName}) begin`);
    status(`transport agreement: compiling ${leg.core} × ${leg.systemName}…`);
    activity.setState("gpu", `Surface transport agreement — ${leg.core}`);
    const { pipeline, compileMs } = await buildSurfacePipeline(
      device,
      "auto",
      `${surfaceDeKernelWgsl(leg.options)}\n${surfaceTransportControlWgsl(leg.options.workgroupSize ?? SURFACE_TRANSPORT_WG)}`,
      "controlTransport",
      `surface-de transport ${leg.core}`,
    );
    const visR = leg.fixture.visibleRadius;
    const legCap =
      leg.options.transportMaxPaths ?? SURFACE_TRANSPORT_LEG_MAX_PATHS;
    const legCaps = {
      maxProcessedPaths: legCap,
      maxInterfaces: legCap,
    };
    let probes = surfaceTransportProbes(leg.fixture);

    if (probes.length === 0) {
      // Sparse canonical pose (a 4D slice can present no disc at all from
      // this camera): one denser sweep, then the seeded ball sample, then
      // SKIP with a note — an agreement leg never certifies vacuously,
      // and a system that presents no surface has nothing to certify.
      probes = surfaceTransportProbes(
        leg.fixture,
        SURFACE_TRANSPORT_PROBE_NDC_DENSE,
      );
    }
    if (probes.length === 0) {
      probes = surfaceTransportProbesSeeded(leg.fixture);
      const onSurface = surfaceTransportProbeOnSurface(leg.fixture, probes);
      notes.push(
        `transport ${leg.core} (${leg.systemName}): the seeded ball ` +
          `sample keeps the ${String(SURFACE_TRANSPORT_PROBE_RAYS)} ` +
          `nearest-to-surface points (${String(onSurface)} of them within ` +
          "the 1e-3 threshold) — a razor-thin canonical slice; both " +
          "engines run the same origins, so the arithmetic agreement " +
          "is unchanged",
      );
    }
    // The leg's named extra probes (the family-specific geometry the grid
    // cannot aim at), appended after the grid so the grid's indices keep
    // their meaning in every failure message.
    for (const extra of leg.extraProbes ?? []) {
      const hit = surfaceTransportMarchProbe(leg.fixture, extra.ro, extra.dir);
      if (!hit) {
        throw new Error(
          `transport ${leg.core} (${leg.systemName}): extra probe "${extra.label}" found no primary hit`,
        );
      }
      notes.push(
        `transport ${leg.core} (${leg.systemName}): extra probe ${String(probes.length)} = ${extra.label}`,
      );
      probes = [...probes, hit];
    }
    // One 64-byte result per padded 128-byte query.
    const queryStride = SURFACE_TRANSPORT_QUERY_STRIDE_BYTES;
    const resultStride = 64;
    const resultFloats = resultStride / 4;
    // The control entry's workgroup size — the leg kernel's own option
    // (surfaceTransportControlWgsl's doc): the shared-frontier arms run
    // 32 lanes and the dispatch/padding math follows them.
    const controlWg = leg.options.workgroupSize ?? SURFACE_TRANSPORT_WG;
    // The control wire, TWO dispatches per leg so a fault names its half:
    // first the boundary queries (mode 1) — unanchored then anchored per
    // probe — read back and compared, THEN the trace queries (mode 0).
    // Both padded with zero-estimator lanes (mode 1, origin far outside
    // the domain sphere — the boundary query's own tFar check misses them
    // on the first loop test) so the padded dispatch reads no lane past
    // the array.
    type ControlQueryRec = {
      origin: Vec3;
      dir: Vec3;
      anchorPoint: Vec3;
      eps: number;
      ior: number;
      radius: number;
      absorb: Vec3;
      theta: number;
      anchorPresent: number;
      mode: number;
      /** The incident medium at the query origin. */
      inside: number;
      /** Shadow corridor bounding ball and stride clamp. */
      ballC: Vec3;
      ballR: number;
      visR: number;
      /** The trace probes' authored distortion word (lane 1.y); zero on
       * every probe that pins the straight terminal. */
      distortion: number;
    };
    const boundaryQueries: ControlQueryRec[] = [];
    const traceQueries: ControlQueryRec[] = [];
    // Two boundary probes plus the CPU trace's own query chain per hit.
    const boundaryCounts: number[] = [];
    for (const probe of probes) {
      const boundaryStart = boundaryQueries.length;
      // Restart inside at the hit, then test the reverse ray from outside.
      boundaryQueries.push({
        origin: probe.hitPos,
        dir: [probe.dir[0], probe.dir[1], probe.dir[2]],
        anchorPoint: probe.hitPos,
        eps: DIELECTRIC_CROSSING_EPS_REL * visR,
        ior: DIELECTRIC_IOR,
        radius: visR,
        absorb: DIELECTRIC_ABSORPTION,
        theta: DIELECTRIC_INITIAL_BRANCH_THETA,
        anchorPresent: 1,
        mode: 1,
        inside: 1,
        ballC: [0, 0, 0],
        ballR: visR,
        visR,
        distortion: 0,
      });
      boundaryQueries.push({
        origin: [
          probe.hitPos[0] + probe.dir[0] * visR * 0.01,
          probe.hitPos[1] + probe.dir[1] * visR * 0.01,
          probe.hitPos[2] + probe.dir[2] * visR * 0.01,
        ],
        dir: [-probe.dir[0], -probe.dir[1], -probe.dir[2]],
        anchorPoint: [0, 0, 0],
        eps: DIELECTRIC_CROSSING_EPS_REL * visR,
        ior: DIELECTRIC_IOR,
        radius: visR,
        absorb: DIELECTRIC_ABSORPTION,
        theta: DIELECTRIC_INITIAL_BRANCH_THETA,
        anchorPresent: 0,
        mode: 1,
        inside: 0,
        ballC: [0, 0, 0],
        ballR: visR,
        visR,
        distortion: 0,
      });
      {
        // THE CHAIN-REPLAY ARM: the twin's OWN boundary-query chain while
        // it traces this probe, replayed on the GPU query by query. A
        // trace chains dozens of queries, so a trace-level disagreement
        // names nothing; the first chain query whose answers differ
        // names the divergence exactly. Capped per probe so a long
        // trace cannot swamp the dispatch.
        const chain: ControlQueryRec[] = [];
        transportTraceCPU(
          leg.fixture,
          probe.hitPos,
          probe.dir,
          DIELECTRIC_INITIAL_BRANCH_THETA,
          {
            ior: DIELECTRIC_IOR,
            absorption: DIELECTRIC_ABSORPTION,
            radius: visR,
          },
          SURFACE_TRANSPORT_CONTROL_BG_LINEAR,
          {
            maxProcessedPaths:
              leg.options.transportMaxPaths ?? SURFACE_TRANSPORT_LEG_MAX_PATHS,
            maxInterfaces:
              leg.options.transportMaxPaths ?? SURFACE_TRANSPORT_LEG_MAX_PATHS,
          },
          (origin, dir, anchorPresent, anchorPoint, inside, eps) => {
            if (chain.length < SURFACE_TRANSPORT_CHAIN_REPLAY_CAP) {
              chain.push({
                origin: [...origin] as Vec3,
                dir: [...dir] as Vec3,
                anchorPoint: [...anchorPoint] as Vec3,
                eps,
                ior: DIELECTRIC_IOR,
                radius: visR,
                absorb: DIELECTRIC_ABSORPTION,
                theta: DIELECTRIC_INITIAL_BRANCH_THETA,
                anchorPresent: anchorPresent ? 1 : 0,
                mode: 1,
                inside: inside ? 1 : 0,
                ballC: [0, 0, 0],
                ballR: visR,
                visR,
                distortion: 0,
              });
            }
            return transportSolidBoundaryQueryCPU(
              leg.fixture,
              origin,
              dir,
              anchorPresent,
              anchorPoint,
              inside,
              eps,
            );
          },
        );
        boundaryQueries.push(...chain);
      }
      boundaryCounts.push(boundaryQueries.length - boundaryStart);
      traceQueries.push({
        // The signed query owns the primary crossing at the display hit.
        origin: probe.hitPos,
        dir: probe.dir,
        anchorPoint: [0, 0, 0],
        eps: 0,
        ior: DIELECTRIC_IOR,
        radius: visR,
        absorb: DIELECTRIC_ABSORPTION,
        theta: DIELECTRIC_INITIAL_BRANCH_THETA,
        anchorPresent: 0,
        mode: 0,
        inside: 0,
        ballC: [0, 0, 0],
        ballR: visR,
        visR,
        distortion: 0,
      });
    }
    // The closed-solid legs' shadow probes (mode 2): the floor corridor's
    // straight shadow visibility through the session's optical solid —
    // the rear-scene task's corridor fix. Deterministic floor points
    // below the certified ball, light-ish directions through it, plus
    // the two gate exits (ball-behind, corridor-clearing) that must
    // return exactly 1 with zero field evals. The through-lobe probe's
    // expected value is the ANALYTIC control (checked below): one
    // crossing pair through the fixture's emitter at normal incidence —
    // (1-F0)² · Beer(chord) — the chord the leg authors from its own
    // fixture's geometry (0.7 the separated sphere, 1.0 the abutting
    // through-box).
    const shadowQueries: ControlQueryRec[] = [];
    const [shadowX, shadowZ] = leg.shadowXZ;
    const floorY = -1.2 * visR;
    const norm3 = (v: Vec3): Vec3 => {
      const l = Math.hypot(v[0], v[1], v[2]);
      return [v[0] / l, v[1] / l, v[2] / l];
    };
    const probeShadow = (origin: Vec3, dir: Vec3): void => {
      shadowQueries.push({
        origin,
        dir,
        anchorPoint: [0, 0, 0],
        eps: DIELECTRIC_CROSSING_EPS_REL * visR,
        ior: DIELECTRIC_IOR,
        radius: visR,
        absorb: DIELECTRIC_ABSORPTION,
        theta: DIELECTRIC_INITIAL_BRANCH_THETA,
        anchorPresent: 0,
        mode: 2,
        inside: 0,
        ballC: [0, 0, 0],
        ballR: visR,
        visR,
        distortion: 0,
      });
    };
    probeShadow([shadowX, floorY, shadowZ], [0, 1, 0]);
    probeShadow([shadowX, floorY, shadowZ], norm3([0.4, 1, 0.2]));
    probeShadow([-0.4, floorY, -0.05], norm3([-0.5, 1, -0.3]));
    // Gate exits: ball-behind (along <= 0) and a closest approach
    // clearing 1.05 R + 0.3 * along — transmittance exactly 1.
    probeShadow([2 * visR, 0, 0], [1, 0, 0]);
    probeShadow([0, floorY, 0], norm3([1, 0.05, 0]));
    // The closed-solid legs' DISTORTION trace probes: the same probe rays
    // re-traced with the authored slab live — the exit-transmitted
    // terminal's rear query displaces through the virtual parallel slab
    // (the accepted bounded model). The twin's rear scene is the fixed
    // backdrop, so the displaced ORIGIN cannot change either side's
    // radiance — what these probes pin is that the kernel's terminal
    // branch and exit flag leave the status/residual agreement intact
    // with the slab live; the displacement itself is the mode-3 probes'
    // axis, below. Zero stays on every other probe, so the
    // straight-terminal pins are unchanged.
    const terminalQueries: ControlQueryRec[] = [];
    for (const probe of probes) {
      traceQueries.push({
        origin: probe.hitPos,
        dir: probe.dir,
        anchorPoint: [0, 0, 0],
        eps: 0,
        ior: DIELECTRIC_IOR,
        radius: visR,
        absorb: DIELECTRIC_ABSORPTION,
        theta: DIELECTRIC_INITIAL_BRANCH_THETA,
        anchorPresent: 0,
        mode: 0,
        inside: 0,
        ballC: [0, 0, 0],
        ballR: visR,
        visR,
        distortion: SURFACE_TRANSPORT_DISTORTION_PROBE,
      });
    }
    // The terminal-displacement probes (mode 3): the same probe rays as
    // EXIT points — the smoothed normal taps and the slab displacement
    // the trace's terminal applies, pinned against
    // transportTerminalDisplacementCPU (the ORACLE's own helpers over
    // this fixture's field), origin for origin and component for
    // component.
    for (const probe of probes) {
      terminalQueries.push({
        origin: probe.hitPos,
        dir: probe.dir,
        anchorPoint: [0, 0, 0],
        eps: DIELECTRIC_CROSSING_EPS_REL * visR,
        ior: DIELECTRIC_IOR,
        radius: visR,
        absorb: DIELECTRIC_ABSORPTION,
        theta: DIELECTRIC_INITIAL_BRANCH_THETA,
        anchorPresent: 0,
        mode: 3,
        inside: 0,
        ballC: [0, 0, 0],
        ballR: visR,
        visR,
        distortion: SURFACE_TRANSPORT_DISTORTION_PROBE,
      });
    }
    // The probes' boundary-query bases — each probe's start offset in the
    // flat list — computed once so the comparison walk indexes the list
    // through them (identical to the `pi * 2` arithmetic it replaces on
    // the two-probe backends).
    const boundaryBases: number[] = [];
    let boundaryWalk = 0;
    for (const c of boundaryCounts) {
      boundaryBases.push(boundaryWalk);
      boundaryWalk += c;
    }
    const count = boundaryQueries.length + traceQueries.length;
    // Pack one query list into its wire buffer, padding to the workgroup
    // multiple with zero-estimator lanes (mode 1, origin far outside the
    // domain sphere along +x — the boundary query's own tFar check misses
    // them on the first loop test) so the padded dispatch reads no lane
    // past the array.
    const packQueries = (list: ControlQueryRec[]): ArrayBuffer => {
      const padded = Math.ceil(list.length / controlWg) * controlWg;
      const data = new ArrayBuffer(padded * queryStride);
      const view = new DataView(data);
      const write = (q: ControlQueryRec, i: number): void => {
        const base = i * queryStride;
        view.setFloat32(base, q.origin[0], true);
        view.setFloat32(base + 4, q.origin[1], true);
        view.setFloat32(base + 8, q.origin[2], true);
        view.setFloat32(base + 16, q.dir[0], true);
        view.setFloat32(base + 20, q.dir[1], true);
        view.setFloat32(base + 24, q.dir[2], true);
        view.setFloat32(base + 32, q.anchorPoint[0], true);
        view.setFloat32(base + 36, q.anchorPoint[1], true);
        view.setFloat32(base + 40, q.anchorPoint[2], true);
        view.setFloat32(base + 44, q.eps, true);
        view.setFloat32(base + 48, q.ior, true);
        view.setFloat32(base + 52, q.radius, true);
        view.setFloat32(base + 64, q.absorb[0], true);
        view.setFloat32(base + 68, q.absorb[1], true);
        view.setFloat32(base + 72, q.absorb[2], true);
        view.setFloat32(base + 76, q.theta, true);
        view.setUint32(base + 80, q.anchorPresent, true);
        view.setUint32(base + 84, q.mode, true);
        view.setUint32(base + 88, q.inside, true);
        view.setFloat32(base + 96, q.ballC[0], true);
        view.setFloat32(base + 100, q.ballC[1], true);
        view.setFloat32(base + 104, q.ballC[2], true);
        view.setFloat32(base + 108, q.ballR, true);
        view.setFloat32(base + 112, q.visR, true);
        view.setFloat32(base + 116, q.distortion, true);
      };
      list.forEach(write);
      for (let i = list.length; i < padded; i++) {
        write(
          {
            origin: [visR * 10, 0, 0],
            dir: [1, 0, 0],
            anchorPoint: [0, 0, 0],
            eps: 0,
            ior: DIELECTRIC_IOR,
            radius: visR,
            absorb: DIELECTRIC_ABSORPTION,
            theta: DIELECTRIC_INITIAL_BRANCH_THETA,
            anchorPresent: 0,
            mode: 1,
            inside: 0,
            ballC: [0, 0, 0],
            ballR: 0,
            visR,
            distortion: 0,
          },
          i,
        );
      }
      return data;
    };

    const paramsData = leg.packParams(
      Math.max(
        boundaryQueries.length,
        traceQueries.length,
        shadowQueries.length,
        terminalQueries.length,
      ),
    );
    // Re-wrapped copy — see ensureSurfaceEvalBuffers' mapsData note.
    const mapsData = leg.packMaps();
    const params = await createSurfaceBuffer(
      device,
      `surface-de transport params ${leg.core}`,
      paramsData.byteLength,
      GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    );
    device.queue.writeBuffer(params, 0, paramsData);
    const maps = await createSurfaceBuffer(
      device,
      `surface-de transport maps ${leg.core}`,
      mapsData.byteLength,
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    );
    // Re-wrapped copy — see ensureSurfaceEvalBuffers' mapsData note.
    device.queue.writeBuffer(maps, 0, new Float32Array(mapsData));
    // Shadow visibility reads the same material as the trace from slot zero.
    const legOpticsMaps = await createSurfaceBuffer(
      device,
      `surface-de transport optics maps ${leg.core}`,
      8 * 4,
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    );
    device.queue.writeBuffer(
      legOpticsMaps,
      0,
      new Float32Array(
        packSurfaceGpuOpticsMaps([
          {
            finish: resolveSurfaceFinish(undefined),
            pattern: resolveSurfacePattern(undefined),
            optics: {
              ior: DIELECTRIC_IOR,
              absorption: [...DIELECTRIC_ABSORPTION] as Vec3,
              radius: visR,
              distortion: 0,
            },
          },
        ]),
      ),
    );
    // One dispatch per query list (boundary first, then trace) so a fault
    // names its half; layout "auto" — the bind group derives from the
    // control entry's own transitively-used bindings — never the
    // section's shared layouts. The results buffer is sized from the
    // query buffer: one ControlResult per padded query lane.
    const runControl = async (
      list: ControlQueryRec[],
    ): Promise<Float32Array> => {
      const queryData = packQueries(list);
      const queriesBuf = await createSurfaceBuffer(
        device,
        `surface-de transport queries ${leg.core}`,
        queryData.byteLength,
        GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      );
      device.queue.writeBuffer(queriesBuf, 0, queryData);
      const resultsBuf = await createSurfaceBuffer(
        device,
        `surface-de transport results ${leg.core}`,
        queryData.byteLength,
        GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
      );
      const staging = await createSurfaceBuffer(
        device,
        `surface-de transport staging ${leg.core}`,
        queryData.byteLength,
        GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
      );
      const bindGroup = device.createBindGroup({
        label: `surface-de transport bind group ${leg.core}`,
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: params } },
          { binding: 1, resource: { buffer: maps } },
          { binding: 13, resource: { buffer: legOpticsMaps } },
          { binding: 16, resource: { buffer: queriesBuf } },
          { binding: 17, resource: { buffer: resultsBuf } },
        ],
      });
      try {
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bindGroup);
        pass.dispatchWorkgroups(queryData.byteLength / controlWg / queryStride);
        pass.end();
        encoder.copyBufferToBuffer(
          resultsBuf,
          0,
          staging,
          0,
          queryData.byteLength,
        );
        device.queue.submit([encoder.finish()]);
        await device.queue.onSubmittedWorkDone();
        await staging.mapAsync(GPUMapMode.READ);
        const out = new Float32Array(staging.getMappedRange().slice(0));
        staging.unmap();
        return out;
      } finally {
        queriesBuf.destroy();
        resultsBuf.destroy();
        staging.destroy();
      }
    };
    let boundaryOut: Float32Array;
    let traceOut: Float32Array;
    // A holder, not a bare let: the assignment happens inside the
    // forEach callback, which TS's control flow does not see — a bare
    // let narrows to null and the post-loop read collapses to never.
    const deferredReplay: { value: { pi: number; message: string } | null } = {
      value: null,
    };
    let shadowOut: Float32Array | null = null;
    let terminalOut: Float32Array | null = null;
    // The sphere-inversion legs' FIELD probes (mode 4): member points of
    // the displayed set — rejection samples in the domain ball, then pairs
    // bisected toward the boundary from both sides — where the GPU's signed
    // field is read against the f64 authority. The deterministic RNG keeps
    // the set identical run to run.
    const fieldQueries: ControlQueryRec[] = [];
    const fieldContains = leg.fixture.contains;
    if (fieldContains) {
      const contains = fieldContains;
      const rng = mulberry32(0x9ea55);
      const members: Vec3[] = [];
      const others: Vec3[] = [];
      for (
        let i = 0;
        i < 400_000 && members.length < SURFACE_TRANSPORT_FIELD_PROBES;
        i++
      ) {
        const p: Vec3 = [
          (2 * rng() - 1) * visR,
          (2 * rng() - 1) * visR,
          (2 * rng() - 1) * visR,
        ];
        if (Math.hypot(p[0], p[1], p[2]) > visR) continue;
        if (contains(p)) members.push(p);
        else if (others.length < SURFACE_TRANSPORT_FIELD_PROBES) others.push(p);
      }
      const points: Vec3[] = [...members];
      for (let i = 0; i < members.length && others.length > 0; i++) {
        let a = members[i];
        let b = others[i % others.length];
        const steps = 8 + Math.floor(rng() * 24);
        for (let k = 0; k < steps; k++) {
          const mid: Vec3 = [
            0.5 * (a[0] + b[0]),
            0.5 * (a[1] + b[1]),
            0.5 * (a[2] + b[2]),
          ];
          if (contains(mid)) a = mid;
          else b = mid;
        }
        points.push(a, b);
      }
      for (const origin of points) {
        fieldQueries.push({
          origin: origin.map(Math.fround) as Vec3,
          dir: [0, 0, 1],
          anchorPoint: [0, 0, 0],
          eps: DIELECTRIC_CROSSING_EPS_REL * visR,
          ior: DIELECTRIC_IOR,
          radius: visR,
          absorb: DIELECTRIC_ABSORPTION,
          theta: DIELECTRIC_INITIAL_BRANCH_THETA,
          anchorPresent: 0,
          mode: 4,
          inside: 0,
          ballC: [0, 0, 0],
          ballR: visR,
          visR,
          distortion: 0,
        });
      }
    }
    let fieldOut: Float32Array | null = null;
    const dispatchWall = async (
      label: string,
      run: () => Promise<Float32Array>,
    ): Promise<Float32Array> => {
      const t0 = performance.now();
      const out = await run();
      note(
        `transport: ${leg.core} ${label} dispatch ok (${(performance.now() - t0).toFixed(0)} ms)`,
      );
      return out;
    };
    try {
      boundaryOut = await dispatchWall("boundary", () =>
        runControl(boundaryQueries),
      );
      traceOut = await dispatchWall("trace", () => runControl(traceQueries));
      if (shadowQueries.length > 0) {
        shadowOut = await dispatchWall("shadow", () =>
          runControl(shadowQueries),
        );
      }
      if (terminalQueries.length > 0) {
        terminalOut = await dispatchWall("terminal", () =>
          runControl(terminalQueries),
        );
      }
      if (fieldQueries.length > 0) {
        fieldOut = await dispatchWall("field", () => runControl(fieldQueries));
      }
    } finally {
      params.destroy();
      maps.destroy();
      legOpticsMaps.destroy();
    }

    let maxRadianceDelta = 0;
    let maxResidualDelta = 0;
    let maxNormalDelta = 0;
    let flipped = 0;

    const fail = (probe: number, kind: string, detail: string): never => {
      throw new Error(
        `transport ${leg.core} (${leg.systemName}) probe ${probe} ${kind}: ${detail}`,
      );
    };
    probes.forEach((probe, pi) => {
      // The BOUNDARY probes run FIRST: a trace chains dozens of queries,
      // so a trace mismatch names nothing — the narrowest disagreement
      // (one query, the chain-replay arm's included) is reported first.
      // --- the BOUNDARY probes (mode 1), backend's own arms ---
      // The replay includes both anchored and unanchored restarts.
      const boundaryBase = boundaryBases[pi];
      // Per-probe worst boundary deltas (the chain-replay arm's disclosure).
      let probeTDelta = 0;
      let probeNormalDelta = 0;
      for (let b = 0; b < boundaryCounts[pi]; b++) {
        const query = boundaryQueries[boundaryBase + b];
        const anchoredArm = query.anchorPresent === 1;
        const armName = anchoredArm
          ? "boundary-anchored"
          : "boundary-unanchored";
        const cpuHit = transportSolidBoundaryQueryCPU(
          leg.fixture,
          query.origin,
          query.dir,
          query.anchorPresent === 1,
          query.anchorPoint,
          query.inside === 1,
          query.eps,
        );
        const base = (boundaryBase + b) * resultFloats;
        const gpuKind = boundaryOut[base];
        const gpuT = boundaryOut[base + 2];
        const gpuNormal = [0, 1, 2].map((c) => boundaryOut[base + 4 + c]);
        // Reject corrupt results before a ULP exclusion can skip comparisons.
        if (
          ![gpuKind, boundaryOut[base + 1], gpuT, ...gpuNormal].every(
            Number.isFinite,
          )
        ) {
          fail(
            pi,
            armName,
            `non-finite GPU boundary result — kind ${String(gpuKind)} reason ${String(boundaryOut[base + 1])} t ${String(gpuT)} normal ${gpuNormal.map(String).join(",")}`,
          );
          continue;
        }
        const boundaryStable = surfaceTransportBoundaryProbeStable(
          leg.fixture,
          query.origin,
          (o: Vec3) =>
            transportSolidBoundaryQueryCPU(
              leg.fixture,
              o,
              query.dir,
              query.anchorPresent === 1,
              query.anchorPoint,
              query.inside === 1,
              query.eps,
            ),
        );
        if (!boundaryStable) flipped++;
        if (!boundaryStable) continue;
        // THE MEMBERSHIP INVARIANT (sphere-inversion legs): the field is a
        // certified BOUND whose band also fires where the bound is merely
        // loose, so a reported boundary is real only where exact
        // membership flips across the landing — the kernel's own gate,
        // re-asked here of the f64 predicate over the GPU's OWN t, so a
        // kernel that dropped the gate fails even where the twin happened
        // to agree with it.
        if (gpuKind === 1 && leg.fixture.contains) {
          const reach = gpuT + 2 * query.eps;
          const beyond: Vec3 = [
            query.origin[0] + query.dir[0] * reach,
            query.origin[1] + query.dir[1] * reach,
            query.origin[2] + query.dir[2] * reach,
          ];
          if (leg.fixture.contains(beyond) === (query.inside === 1)) {
            fail(
              pi,
              armName,
              `a boundary membership does not flip across — t ${String(gpuT)}, inside ${String(query.inside)}`,
            );
          }
        }
        // Both arms pin the GPU/CPU AGREEMENT (kind, reason, t, normal).
        // The camera-marched probes' unanchored arm does usually report a
        // boundary (it starts 1% of the radius past a real hit and
        // marches back through the same sheet), and the anchored arm's
        // legitimate outcome is mostly `miss` — the anchor's
        // same-boundary suppression exists precisely so it does NOT
        // re-report that boundary (measured: 11 of 12 CPU arms across
        // the 3D fixtures). The seeded 4D probes' origins are
        // nearest-to-surface samples, not camera hits, so a hard
        // expected-kind assertion would pin the fixture, not the kernel;
        // the anchored arm keeps its own t > 0 pin below (the skip-
        // baseline backends only): a kernel that dropped the anchor
        // reports kind 1 at t ≈ 2·eps where the twin reports miss, and
        // the pair fails there.
        if (gpuKind !== TRANSPORT_BOUNDARY_KIND_CODES[cpuHit.kind]) {
          fail(
            pi,
            armName,
            `kind — gpu ${String(gpuKind)} vs cpu "${cpuHit.kind}"` +
              (cpuHit.kind === "refused" ? String(cpuHit.reason) : ""),
          );
        }

        const gpuReason = boundaryOut[base + 1];
        if (gpuReason !== cpuHit.reason) {
          fail(
            pi,
            armName,
            `reason — gpu ${String(gpuReason)} vs cpu ${String(cpuHit.reason)}`,
          );
        }
        // An anchored march must clear its own boundary by 2·eps.
        // A chain-replay query (past the signed backends' two canonical
        // arms) is the twin's own mid-trace query, whose honest answer can
        // be an anchored miss at t 0 on both engines; the pin is the
        // canonical arm's, or a chain query the twin says is a boundary.
        const chainReplay = b >= 2;
        if (
          anchoredArm &&
          !(gpuT > 0) &&
          (!chainReplay || cpuHit.kind === "boundary")
        ) {
          fail(
            pi,
            armName,
            `t ${String(gpuT)} — the anchored query must clear its own anchor`,
          );
        }
        const tDelta = Math.abs(gpuT - cpuHit.t);
        if (gpuKind === 1) probeTDelta = Math.max(probeTDelta, tDelta);
        // The closed-solid anchored arm's t is QUANTIZED by the anchored
        // restart's same-boundary suppression: each suppression step
        // advances 2·eps, and a f32-vs-f64 field rounding near the
        // crossing band's edge moves the band exit by one step. The
        // extra 4·eps is that declared-resolution granularity — the
        // qualified fixture's own "CPU f64 and GPU f32 can order
        // near-corner crossings differently" rule — disclosed, not an
        // absorbed mismatch (the anchored arm still pins t > 0 and the
        // kind/reason/normal agreement at the base tolerances).
        const tTol = anchoredArm
          ? 1e-3 * visR + 4 * DIELECTRIC_CROSSING_EPS_REL * visR
          : 1e-3 * visR;
        // A sphere-inversion MISS's t is not a location: it is wherever the
        // march first stood past the domain edge, and this field reads ~1
        // there, so an f32 sample landing a hair short of the edge takes one
        // more ~1-wide stride the f64 one did not (measured: 2.87 vs 1.88 on
        // the orbit leg's chain, both misses). What a miss must pin is that
        // it happened AT OR PAST the domain exit, on both engines.
        const missPair = gpuKind === 2 && cpuHit.kind === "miss";
        if (missPair) {
          const radius = visR * 1.02;
          const o = query.origin;
          const d = query.dir;
          const bq = o[0] * d[0] + o[1] * d[1] + o[2] * d[2];
          const disc =
            bq * bq -
            (o[0] * o[0] + o[1] * o[1] + o[2] * o[2] - radius * radius);
          const tFar = disc < 0 ? 0 : -bq + Math.sqrt(disc);
          for (const [side, value] of [
            ["gpu", gpuT],
            ["cpu", cpuHit.t],
          ] as const) {
            if (!(value >= tFar - tTol)) {
              fail(
                pi,
                armName,
                `miss t — ${side} ${String(value)} short of the domain exit ${String(tFar)}`,
              );
            }
          }
        } else if (tDelta > tTol) {
          fail(
            pi,
            armName,
            `t — gpu ${String(gpuT)} vs cpu ${String(cpuHit.t)} ` +
              `(delta ${String(tDelta)} > ${String(tTol)})`,
          );
        }
        // A sphere-inversion boundary's normal is pinned as a FUNCTION: the
        // twin's taps at the GPU's own landing. Near a seam of this
        // union-of-pieces field the normal turns fast along the ray
        // (measured ~4e-3 per 1e-4 of t on the orbit leg's graze), so a
        // landing inside the t tolerance still taps a visibly different
        // normal; the landing itself stays pinned by the t check above.
        const refNormal: readonly number[] =
          gpuKind === 1
            ? transportOpticalNormal(
                leg.fixture,
                [
                  query.origin[0] + query.dir[0] * gpuT,
                  query.origin[1] + query.dir[1] * gpuT,
                  query.origin[2] + query.dir[2] * gpuT,
                ],
                query.dir,
                query.eps,
              )
            : cpuHit.normal;
        for (let c = 0; c < 3; c++) {
          const delta = Math.abs(gpuNormal[c] - refNormal[c]);
          maxNormalDelta = Math.max(maxNormalDelta, delta);
          probeNormalDelta = Math.max(probeNormalDelta, delta);
          if (delta > 3e-2) {
            fail(
              pi,
              armName,
              `normal[${String(c)}] — gpu ${String(boundaryOut[base + 4 + c])} vs cpu ${String(refNormal[c])}`,
            );
          }
        }
      }
      note(
        `transport ${leg.core} (${leg.systemName}) probe ${String(pi)}: ` +
          `${String(boundaryCounts[pi])} boundary queries agree, worst ` +
          `boundary t delta ${probeTDelta.toExponential(2)}, worst normal ` +
          `delta ${probeNormalDelta.toExponential(2)}`,
      );
      // --- the TRACE probe (mode 0): the replay trace from the hit ---
      const solidQuery: TransportQueryFn = (
        origin,
        dir,
        anchorPresent,
        anchorPoint,
        inside,
        eps,
      ) =>
        transportSolidBoundaryQueryCPU(
          leg.fixture,
          origin,
          dir,
          anchorPresent,
          anchorPoint,
          inside,
          eps,
        );
      const cpuTrace = transportTraceCPU(
        leg.fixture,
        traceQueries[pi].origin,
        probe.dir,
        DIELECTRIC_INITIAL_BRANCH_THETA,
        {
          ior: DIELECTRIC_IOR,
          absorption: DIELECTRIC_ABSORPTION,
          radius: visR,
        },
        SURFACE_TRANSPORT_CONTROL_BG_LINEAR,
        legCaps,
        solidQuery,
      );
      const traceStable = surfaceTransportTraceProbeStable(
        leg.fixture,
        traceQueries[pi].origin,
        probe.dir,
        legCaps,
        solidQuery,
      );
      if (!traceStable) flipped++;
      const traceBase = pi * resultFloats;
      const gpuStatus = traceOut[traceBase];
      // Even excluded probes must return valid, finite results.
      const gpuRadiance = [0, 1, 2].map((c) => traceOut[traceBase + 4 + c]);
      if (
        !Number.isFinite(gpuStatus) ||
        !gpuRadiance.every(Number.isFinite) ||
        !Number.isFinite(traceOut[traceBase + 3]) ||
        gpuStatus === SURFACE_GPU_TRANSPORT_INVALID
      ) {
        fail(
          pi,
          "trace",
          `invalid/non-finite GPU result (cpu "${cpuTrace.status}")`,
        );
      }
      if (
        traceStable &&
        gpuStatus !== TRANSPORT_TRACE_STATUS_CODES[cpuTrace.status]
      ) {
        const message =
          `status — gpu ${String(gpuStatus)} vs cpu "${cpuTrace.status}" ` +
          `(gpu residual ${String(traceOut[traceBase + 3])} radiance ` +
          `${gpuRadiance.map((v) => v.toFixed(4)).join(",")} lanes ` +
          `${String(traceOut[traceBase + 1])}/${String(traceOut[traceBase + 2])}; ` +
          `cpu residual ${cpuTrace.residual.toFixed(4)} radiance ` +
          `${cpuTrace.radiance.map((v) => v.toFixed(4)).join(",")} failure ` +
          `${String(cpuTrace.failure)} reason ${String(cpuTrace.reason)})`;
        fail(pi, "trace", message);
      }
      if (deferredReplay.value !== null) {
        return;
      }
      for (let c = 0; c < 3; c++) {
        const gpu = gpuRadiance[c];
        const cpu = cpuTrace.radiance[c];
        const delta = Math.abs(gpu - cpu);
        if (!traceStable) continue;
        maxRadianceDelta = Math.max(maxRadianceDelta, delta);
        if (!(delta <= 3e-3 || delta <= 1e-2 * Math.abs(cpu))) {
          fail(
            pi,
            "trace",
            `radiance[${String(c)}] — gpu ${String(gpu)} vs cpu ${String(cpu)}`,
          );
        }
      }
      const residualDelta = Math.abs(
        traceOut[traceBase + 3] - cpuTrace.residual,
      );
      if (traceStable) {
        maxResidualDelta = Math.max(maxResidualDelta, residualDelta);
        if (!(residualDelta <= 5e-3)) {
          fail(
            pi,
            "trace",
            `residual — gpu ${String(traceOut[traceBase + 3])} vs cpu ${String(cpuTrace.residual)}`,
          );
        }
      }
    });
    if (flipped > SURFACE_TRANSPORT_FLIP_CAP) {
      throw new Error(
        `transport ${leg.core} (${leg.systemName}): ${String(flipped)} of ` +
          `${String(boundaryQueries.length + probes.length)} probes flipped under the ULP ` +
          "ensemble — past the exclusion cap, the fixture certifies nothing",
      );
    }
    if (flipped > 0) {
      notes.push(
        `transport ${leg.core}: ${String(flipped)} probe(s) excluded by the ULP ensemble`,
      );
    }
    // Compare shadow visibility with the CPU trace and, at normal incidence
    // through the seed ball, with the independent (1-F0)²·Beer(chord) value.
    let maxShadowDelta = 0;
    const material = {
      ior: DIELECTRIC_IOR,
      absorption: DIELECTRIC_ABSORPTION,
      radius: visR,
    };
    const chord = leg.analyticChord;
    const f0 = ((material.ior - 1) / (material.ior + 1)) ** 2;
    const analytic =
      chord === undefined
        ? null
        : [0, 1, 2].map(
            (c) =>
              (1 - f0) ** 2 *
              Math.exp((-DIELECTRIC_ABSORPTION[c] * chord) / visR),
          );
    shadowQueries.forEach((q, si) => {
      const cpu = transportShadowVisibilityCPU(
        leg.fixture,
        q.origin,
        q.dir,
        material,
        q.ballC,
        q.ballR,
        q.visR,
      );
      const base = si * resultFloats;
      const gpuVals = [0, 1, 2].map((c) => shadowOut![base + 4 + c]);
      for (let c = 0; c < 3; c++) {
        const gpu = gpuVals[c];
        const twinDelta = Math.abs(gpu - cpu[c]);
        maxShadowDelta = Math.max(maxShadowDelta, twinDelta);
        if (!(twinDelta <= 3e-3)) {
          fail(
            si,
            "shadow",
            `twin[${String(c)}] — gpu ${String(gpu)} vs cpu ${String(cpu[c])}`,
          );
        }
        if (
          analytic !== null &&
          q.dir[1] > 0.99 &&
          Math.abs(q.origin[0] - shadowX) < 1e-9
        ) {
          // The analytic control: one crossing pair through the
          // fixture's emitter, normal incidence, the leg's own
          // chord — the independent control the criterion asks the
          // transmitted shading to match. It is calibrated to the
          // through-lobe probe's geometry; the condition above
          // selects exactly that probe.
          const analyticDelta = Math.abs(gpu - analytic[c]);
          maxShadowDelta = Math.max(maxShadowDelta, analyticDelta);
          if (!(analyticDelta <= 6e-3)) {
            fail(
              si,
              "shadow",
              `analytic[${String(c)}] — gpu ${String(gpu)} vs expected ${String(analytic[c])}`,
            );
          }
        }
      }
      if (
        (q.dir[0] > 0.99 || (q.dir[1] > 0.04 && q.dir[1] < 0.06)) &&
        gpuVals.some((value) => Math.abs(value - 1) > 1e-6)
      ) {
        fail(si, "shadow", `gate exit — gpu ${String(gpuVals)} vs expected 1`);
      }
    });
    // --- the FIELD probes (mode 4, sphere-inversion legs): the real-driver
    // half of the interior f32 argument. Hard gates: membership agrees
    // with the f64 predicate outside the slack's band, and the GPU never
    // claims more interior clearance than f64. Disclosed: the worst
    // PRE-SLACK interior excess, `gpu clearance + slack − f64 clearance`,
    // the number the slack exists to cover (CPU emulation: <= 1.39e-7).
    if (fieldOut) {
      const band = 4 * SPHERE_INVERSION_GPU_SLACK;
      let interior = 0;
      let worstExcess = -Infinity;
      fieldQueries.forEach((q, fi) => {
        const base = fi * resultFloats;
        const gpuField = fieldOut[base];
        const gpuMember = fieldOut[base + 1] > 0.5;
        const f64 = leg.fixture.estimate(q.origin);
        const member = leg.fixture.contains!(q.origin);
        if (!Number.isFinite(gpuField)) {
          fail(fi, "field", `non-finite GPU field ${String(gpuField)}`);
        }
        if (Math.abs(f64) > band && gpuMember !== member) {
          fail(
            fi,
            "field",
            `membership — gpu ${String(gpuMember)} vs cpu ${String(member)} (f64 field ${String(f64)})`,
          );
        }
        if (gpuMember && member && f64 < 0) {
          interior++;
          const gpuClear = -gpuField;
          if (gpuClear > -f64) {
            fail(
              fi,
              "field",
              `interior clearance — gpu ${String(gpuClear)} exceeds f64 ${String(-f64)}`,
            );
          }
          if (gpuClear > 0) {
            worstExcess = Math.max(
              worstExcess,
              gpuClear + SPHERE_INVERSION_GPU_SLACK + f64,
            );
          }
        }
      });
      if (interior < 50) {
        fail(0, "field", `only ${String(interior)} interior samples read`);
      }
      note(
        `transport ${leg.core} (${leg.systemName}) field: ${String(fieldQueries.length)} ` +
          `probes, ${String(interior)} interior, worst pre-slack interior excess ` +
          `${worstExcess.toExponential(2)} (slack ${SPHERE_INVERSION_GPU_SLACK.toExponential(0)})`,
      );
    }
    // --- the TERMINAL-displacement probes (mode 3, closed-solid legs):
    // the smoothed optical normal and the virtual parallel slab's lateral
    // offset the trace's terminal applies, against the ORACLE's own
    // helpers (transportTerminalDisplacementCPU) — origin for origin,
    // normal component for component, applied flag exact. The constant-bg
    // trace probes cannot see an origin displacement, so this axis is
    // pinned here.
    let maxDisplacementDelta = 0;
    const terminalMaterial = {
      ...material,
      distortion: SURFACE_TRANSPORT_DISTORTION_PROBE,
    };
    terminalQueries.forEach((q, ti) => {
      const cpu = transportTerminalDisplacementCPU(
        leg.fixture,
        q.origin,
        q.dir,
        terminalMaterial,
      );
      const base = ti * resultFloats;
      const gpuDelta = [0, 1, 2].map((c) => terminalOut![base + c]);
      const gpuNormal = [0, 1, 2].map((c) => terminalOut![base + 4 + c]);
      const gpuApplied = terminalOut![base + 3];
      const expectedApplied = cpu.applied ? 1 : 0;
      if (Math.abs(gpuApplied - expectedApplied) > 0.5) {
        fail(
          ti,
          "terminal",
          `applied — gpu ${String(gpuApplied)} vs cpu ${String(expectedApplied)}`,
        );
      }
      const displacedOrigin: Vec3 = cpu.applied
        ? cpu.origin
        : [q.origin[0], q.origin[1], q.origin[2]];
      for (let c = 0; c < 3; c++) {
        const cpuDelta = displacedOrigin[c] - q.origin[c];
        const delta = Math.abs(gpuDelta[c] - cpuDelta);
        maxDisplacementDelta = Math.max(maxDisplacementDelta, delta);
        if (!(delta <= 3e-3)) {
          fail(
            ti,
            "terminal",
            `delta[${String(c)}] — gpu ${String(gpuDelta[c])} vs cpu ${String(cpuDelta)}`,
          );
        }
        const normalDelta = Math.abs(gpuNormal[c] - cpu.normal[c]);
        maxDisplacementDelta = Math.max(maxDisplacementDelta, normalDelta);
        if (normalDelta > 3e-2) {
          fail(
            ti,
            "terminal",
            `normal[${String(c)}] — gpu ${String(gpuNormal[c])} vs cpu ${String(cpu.normal[c])}`,
          );
        }
      }
    });
    rows.push({
      core: leg.core,
      system: leg.systemName,
      backend: leg.backend,
      opticsSoundness: "resolving",
      compileMs,
      queries: count,
      boundaryAgree: true,
      traceAgree: true,
      maxRadianceDelta,
      maxResidualDelta,
      maxNormalDelta,
      maxShadowDelta,
      maxDisplacementDelta,
      flipsExcluded: flipped,
    });
    await new Promise<void>((resolve) => setTimeout(resolve));
  }
  if (rows.length !== 4)
    throw new Error("Missing signed sphere transport agreement rows");
  return { rows, notes };
}
