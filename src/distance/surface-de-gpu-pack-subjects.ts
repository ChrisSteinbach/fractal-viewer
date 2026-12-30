import type { ResolvedShapeTrap } from "../shape/shape-trap";
import { MENGER_STEP_SCALE, type MengerDE } from "../shape/menger-de";
import type { MengerDE4 } from "../shape/menger-de-4d";
import { SPHAIRAHEDRON_FOLD_CAP } from "../shape/sphairahedron-fold";
import { SPHAIRAHEDRON_STEP_SCALE } from "../shape/sphairahedron";
import type { SphairahedronDE } from "./sphairahedron-de";
import type { SphairahedronDE4 } from "./sphairahedron-de-4d";
import type { ResolvedTiling } from "../shape/tiling";
import type { Vec3 } from "../shape/vec";

import {
  SURFACE_GPU_HIT_FLOOR,
  SURFACE_GPU_PARAMS_BYTES,
  SURFACE_GPU_PARAMS_PLANE_BYTES,
  SURFACE_GPU_PARAMS4_ESCAPE_BYTES,
  SURFACE_GPU_PARAMS_SPHAIRA_BYTES,
  SURFACE_GPU_PARAMS4_SPHAIRA_BYTES,
  SURFACE_GPU_PARAMS4_PLANE_BYTES,
} from "./surface-de-gpu-layout";
import { writeVec3 } from "./surface-de-gpu-wire";
import type { SurfaceGpuRunParams } from "./surface-de-gpu-options";
import {
  type SurfaceGpuGroundPlane,
  writeGroundPlane,
} from "./surface-de-gpu-pack";
import {
  type SurfaceGpu4View,
  writeGroundPlane4,
} from "./surface-de-gpu-pack4";

/**
 * Pack the params uniform for the MENGER core — the twisted mod-Menger
 * carve's own kernel, structurally the bulb packer's sibling: bindingless
 * (the carve chain carries no maps), no orbit, no symmetry, and the whole
 * construction rides the 208..271 VARIANT block. `boundingRadius` is the
 * construction's own box ball sqrt(3) — TWIST-INDEPENDENT, unlike the
 * escape chains' grown ball, because the twist is an isometry that cannot
 * move a point out of the frame whose box bounds the set — so
 * `escapeRadius` (16) packs the GLSL's dead `2R` outer sphere (the wire
 * never carries an uninitialized word) and there is no per-step bailout
 * lane at all: the carve chain is bounded work by construction
 * (`maxDepth` levels, ~30 flops each). `maxDepth` is the LEVEL BUDGET
 * (preview-clamped by `run.maxDepth`); the FULL level count rides
 * `menParams.x` as f32, because the hit-info's trap normalizes the
 * winning level by the full count while the loop budget is clamped — the
 * two are different numbers under the preview tier, which is why the
 * variant word exists. The twist's on-flag rides `menParams.y`, a lane
 * packed 0 exactly when the resolved twist is trivial (identity rotation,
 * zero offset — the classic sponge): the flag-lane lesson's own rule, and
 * the body's skip branch, since applying the identity matrix is
 * value-exact to skipping it.
 *
 * `footprint` packs 0 and a nonzero one THROWS (the carve has no cone cap);
 * tiling and a shape trap THROW (the eligibility refuses both — no wrapper
 * or accumulator certificate covers the carve yet); the ground plane
 * appends at the frozen 288 exactly as every 3D core's does.
 */
export function packMengerGpuParams(
  de: MengerDE,
  run: SurfaceGpuRunParams,
  groundPlane: SurfaceGpuGroundPlane | null = null,
  shapeTrap: ResolvedShapeTrap | null = null,
  tiling: ResolvedTiling | null = null,
): ArrayBuffer {
  if (shapeTrap) {
    throw new Error(
      "surface-de-gpu: a shape trap is excluded from the menger core (no trap accumulator covers the carve)",
    );
  }
  if (tiling) {
    throw new Error(
      "surface-de-gpu: space tiling is excluded from the menger core (no tiling wrapper certifies a carve estimator yet)",
    );
  }
  if ((run.footprint ?? 0) !== 0) {
    throw new Error(
      "surface-de-gpu: the menger core takes no footprint cap (the carve chain is bounded work)",
    );
  }
  const baseBytes = groundPlane
    ? SURFACE_GPU_PARAMS_PLANE_BYTES
    : SURFACE_GPU_PARAMS_BYTES;
  const buf = new ArrayBuffer(baseBytes);
  const view = new DataView(buf);
  const R = de.boundingRadius;
  view.setFloat32(12, R, true);
  view.setFloat32(16, R * 2, true);
  view.setFloat32(20, MENGER_STEP_SCALE, true);
  view.setFloat32(24, de.visibleBoundingRadius, true);
  view.setFloat32(28, 1, true);
  view.setFloat32(32, 1, true);
  view.setUint32(40, 1, true);
  view.setUint32(44, 1, true);
  view.setUint32(48, 1, true);
  view.setUint32(52, run.maxDepth ?? de.levels, true);
  view.setUint32(56, run.itemCount, true);
  view.setUint32(60, run.stepsThisPass ?? 0, true);
  view.setFloat32(64, run.cutoff ?? 0, true);
  view.setUint32(72, run.marchSteps ?? 0, true);
  const pose = run.pose;
  view.setFloat32(76, pose?.pixelEps ?? 0, true);
  view.setFloat32(80, R * (run.hitFloor ?? SURFACE_GPU_HIT_FLOOR), true);
  view.setUint32(84, pose?.rasterWidth ?? 0, true);
  view.setUint32(88, pose?.rasterHeight ?? 0, true);
  view.setFloat32(92, run.focusDepth ?? 0, true);
  writeVec3(view, 96, [1, 0, 0]);
  writeVec3(view, 112, [0, 1, 0]);
  writeVec3(view, 128, [0, 0, 1]);
  writeVec3(view, 144, pose?.ro ?? [0, 0, 0]);
  view.setFloat32(156, 1, true);
  writeVec3(view, 160, pose?.right ?? [1, 0, 0]);
  view.setFloat32(172, pose?.tanHalf ?? 0, true);
  writeVec3(view, 176, pose?.up ?? [0, 1, 0]);
  view.setFloat32(188, pose?.aspect ?? 1, true);
  writeVec3(view, 192, pose?.fwd ?? [0, 0, 1]);
  view.setFloat32(204, run.fogDensity ?? 1, true);
  // The VARIANT block: the twist's rows in the escape interleave —
  // 208 vec3f row0 + 220 twistB.x, 224 row1 + 236 twistB.y, 240 row2 +
  // 252 twistB.z — and the (levels, on-flag, 0, 0) word at 256. The
  // rows ALWAYS pack (they are the construction), and the flag reads 0
  // exactly when the twist is the identity: the lane the packer leaves
  // zero when the twist is trivial, which the body skips value-exactly.
  const m = de.twistM;
  const b = de.twistB;
  writeVec3(view, 208, [m[0], m[1], m[2]]);
  view.setFloat32(220, b[0], true);
  writeVec3(view, 224, [m[3], m[4], m[5]]);
  view.setFloat32(236, b[1], true);
  writeVec3(view, 240, [m[6], m[7], m[8]]);
  view.setFloat32(252, b[2], true);
  const trivialTwist =
    m[0] === 1 &&
    m[1] === 0 &&
    m[2] === 0 &&
    m[3] === 0 &&
    m[4] === 1 &&
    m[5] === 0 &&
    m[6] === 0 &&
    m[7] === 0 &&
    m[8] === 1 &&
    b[0] === 0 &&
    b[1] === 0 &&
    b[2] === 0;
  view.setFloat32(256, de.levels, true);
  view.setFloat32(260, trivialTwist ? 0 : 1, true);
  if (groundPlane) {
    writeGroundPlane(view, groundPlane);
  }
  return buf;
}

/**
 * Pack the params uniform for the MENGER4 core — the 3D menger packer
 * and the 4D one crossed, which is what this core is.
 *
 * From the 4D packer: the rotor rows (the packer performs the one real
 * transpose — pose rotor → world-to-attractor — exactly
 * {@link packEscape4GpuParams}'s dance), `w0`, the slice-ADJUSTED
 * `visibleRadius` so the shared march entry's sphere gate is textually
 * unchanged, and `sliceHalfW` packing 0 with a nonzero one THROWS — the
 * carve estimator has no segment cover
 * ({@link MENGER_SLAB_REFUSAL}'s reason at the eligibility), so a slab
 * session is refused rather than bounded badly. `stepBack4` and
 * `final4M`/`final4T` pack IDENTITY (no sector sweep, no lens), and the
 * radius band packs `(0, 0, 1/R)` over the box ball — the carve has no
 * probe-fit band, exactly the escape chain's shape.
 *
 * The 464..575 VARIANT block holds the (levels, on-flag, 0, 0) word —
 * `men4Params.x` the FULL level count the trap normalizes by, `men4Params.y`
 * the twist on-flag — and the twist's SO(4) rows + offset at 480..559, the
 * lens4 block's region behind the word (560..575 stays pad). Sized to the
 * lens4 block ({@link SURFACE_GPU_PARAMS4_ESCAPE_BYTES}) so the shared
 * plane block below lands at 576 for every 4D core. The rows ALWAYS pack;
 * the flag reads 0 exactly when the twist is trivial, the 3D packer's own
 * rule one dimension up.
 */
export function packMenger4GpuParams(
  de: MengerDE4,
  view4: SurfaceGpu4View,
  run: SurfaceGpuRunParams,
  groundPlane: SurfaceGpuGroundPlane | null = null,
): ArrayBuffer {
  if (view4.sliceHalfW !== 0) {
    throw new Error(
      "surface-de-gpu: the menger4 core takes no slab — the carve estimator " +
        "has no segment cover; clamp sliceHalfW to 0 for this session",
    );
  }
  if ((run.footprint ?? 0) !== 0) {
    throw new Error(
      "surface-de-gpu: the menger4 core takes no footprint cap (the carve chain is bounded work)",
    );
  }
  const baseBytes = groundPlane
    ? SURFACE_GPU_PARAMS4_PLANE_BYTES
    : SURFACE_GPU_PARAMS4_ESCAPE_BYTES;
  const buf = new ArrayBuffer(baseBytes);
  const view = new DataView(buf);
  const R = de.boundingRadius;
  view.setFloat32(12, R, true);
  view.setFloat32(16, R * 2, true);
  view.setFloat32(20, MENGER_STEP_SCALE, true);
  // The slice-adjusted marching ball: |(p, w0)| <= R implies |p| <= this,
  // the affine4 packer's own line at sliceHalfW 0.
  const minW = Math.abs(view4.w0);
  const sliceR = Math.sqrt(Math.max(R * R - minW * minW, 0));
  view.setFloat32(24, sliceR, true);
  view.setFloat32(28, 1, true);
  view.setFloat32(32, 1, true);
  view.setUint32(40, 1, true);
  view.setUint32(44, 0, true);
  view.setUint32(48, 1, true);
  view.setUint32(52, run.maxDepth ?? de.levels, true);
  view.setUint32(56, run.itemCount, true);
  view.setUint32(60, run.stepsThisPass ?? 0, true);
  view.setFloat32(64, run.cutoff ?? 0, true);
  view.setUint32(72, run.marchSteps ?? 0, true);
  const pose = run.pose;
  view.setFloat32(76, pose?.pixelEps ?? 0, true);
  view.setFloat32(80, R * (run.hitFloor ?? SURFACE_GPU_HIT_FLOOR), true);
  view.setUint32(84, pose?.rasterWidth ?? 0, true);
  view.setUint32(88, pose?.rasterHeight ?? 0, true);
  view.setFloat32(92, run.focusDepth ?? 0, true);
  writeVec3(view, 96, [1, 0, 0]);
  writeVec3(view, 112, [0, 1, 0]);
  writeVec3(view, 128, [0, 0, 1]);
  writeVec3(view, 144, pose?.ro ?? [0, 0, 0]);
  view.setFloat32(156, 1, true);
  writeVec3(view, 160, pose?.right ?? [1, 0, 0]);
  view.setFloat32(172, pose?.tanHalf ?? 0, true);
  writeVec3(view, 176, pose?.up ?? [0, 1, 0]);
  view.setFloat32(188, pose?.aspect ?? 1, true);
  writeVec3(view, 192, pose?.fwd ?? [0, 0, 1]);
  view.setFloat32(204, run.fogDensity ?? 1, true);
  const rot = view4.rotor;
  for (let i = 0; i < 4; i++) {
    const at = 208 + i * 16;
    view.setFloat32(at, rot[i], true);
    view.setFloat32(at + 4, rot[4 + i], true);
    view.setFloat32(at + 8, rot[8 + i], true);
    view.setFloat32(at + 12, rot[12 + i], true);
  }
  // stepBack4 and final4M pack IDENTITY: this core sweeps no sectors and
  // carries no lens, and the packers' never-uninitialized convention says
  // a slot the body might read holds the value that makes it a no-op.
  for (let i = 0; i < 4; i++) {
    view.setFloat32(272 + i * 20, 1, true);
    view.setFloat32(336 + i * 20, 1, true);
  }
  view.setFloat32(416, view4.w0, true);
  view.setFloat32(424, 1, true);
  view.setFloat32(428, R, true);
  view.setFloat32(452, 1 / R, true);
  // The VARIANT word: (levels, on-flag, 0, 0) at 464, then the twist's
  // SO(4) rows + offset at 480..559 — ROW-MAJOR bytes of the matrix the
  // body applies (the DE's own twistM), applied per level as
  // q <- R q + b. 560..575 stays pad.
  const m = de.twistM;
  const b = de.twistB;
  const trivialTwist =
    m[0] === 1 &&
    m[1] === 0 &&
    m[2] === 0 &&
    m[3] === 0 &&
    m[4] === 0 &&
    m[5] === 1 &&
    m[6] === 0 &&
    m[7] === 0 &&
    m[8] === 0 &&
    m[9] === 0 &&
    m[10] === 1 &&
    m[11] === 0 &&
    m[12] === 0 &&
    m[13] === 0 &&
    m[14] === 0 &&
    m[15] === 1 &&
    b[0] === 0 &&
    b[1] === 0 &&
    b[2] === 0 &&
    b[3] === 0;
  view.setFloat32(464, de.levels, true);
  view.setFloat32(468, trivialTwist ? 0 : 1, true);
  for (let i = 0; i < 4; i++) {
    view.setFloat32(480 + i * 16, m[i * 4], true);
    view.setFloat32(484 + i * 16, m[i * 4 + 1], true);
    view.setFloat32(488 + i * 16, m[i * 4 + 2], true);
    view.setFloat32(492 + i * 16, m[i * 4 + 3], true);
  }
  for (let i = 0; i < 4; i++) {
    view.setFloat32(544 + i * 4, b[i], true);
  }
  if (groundPlane) {
    writeGroundPlane4(view, groundPlane);
  }
  return buf;
}

/**
 * Pack the params uniform for the SPHAIRA core — the sphairahedron fold's
 * own kernel, structurally the menger packer's sibling with the counts
 * word in place of the twist: the face/term/piece tables ride binding 1
 * ({@link packSphairaGpuTables}), so the 208..223 VARIANT slot is a single
 * counts vec4u and 224..287 stays pad, keeping the shared plane/balloon
 * block at its frozen 288. `boundingRadius`/`visibleRadius` are the
 * construction's own framing ball (both), `boundCenter` its centre — the
 * march sphere the caller frames on, unlike the carve's origin anchor.
 * `stepScale` packs {@link SPHAIRAHEDRON_STEP_SCALE} (1 — the fudge IS the
 * damping), `mapCount` the FACE count (the shared shade entry's slot clamp
 * — the hit-info's firstChoice is the fold's last-move face), and
 * `maxDepth` packs the full pass cap with the body never reading it (the
 * loop budget is the BAKED cap — clamping passes would make far queries
 * decision-unreliable, so the preview tier's knob is inert here, exactly
 * the carve's preview-clamped `maxDepth` inverted: there the clamp is
 * honest because fewer levels IS a coarser object; here fewer passes is a
 * wrong one). `escapeRadius` packs the dead `2R` (the wire never carries
 * an uninitialized word). `footprint` packs 0 and a nonzero one THROWS
 * (the scan is bounded work by the cap); tiling and a shape trap THROW
 * (the eligibility refuses both); the ground plane appends at the frozen
 * 288 exactly as every 3D core's does.
 */
export function packSphairaGpuParams(
  de: SphairahedronDE,
  run: SurfaceGpuRunParams,
  groundPlane: SurfaceGpuGroundPlane | null = null,
  shapeTrap: ResolvedShapeTrap | null = null,
  tiling: ResolvedTiling | null = null,
): ArrayBuffer {
  if (shapeTrap) {
    throw new Error(
      "surface-de-gpu: a shape trap is excluded from the sphaira core (no trap accumulator covers the fold scan)",
    );
  }
  if (tiling) {
    throw new Error(
      "surface-de-gpu: space tiling is excluded from the sphaira core (no tiling wrapper certifies a fold estimator yet)",
    );
  }
  if ((run.footprint ?? 0) !== 0) {
    throw new Error(
      "surface-de-gpu: the sphaira core takes no footprint cap (the face scan is bounded work)",
    );
  }
  const baseBytes = groundPlane
    ? SURFACE_GPU_PARAMS_PLANE_BYTES
    : SURFACE_GPU_PARAMS_SPHAIRA_BYTES;
  const buf = new ArrayBuffer(baseBytes);
  const view = new DataView(buf);
  const center3: Vec3 = [
    de.boundCenter[0],
    de.boundCenter[1],
    de.boundCenter[2],
  ];
  writeVec3(view, 0, center3);
  const R = de.boundingRadius;
  view.setFloat32(12, R, true);
  view.setFloat32(16, R * 2, true);
  view.setFloat32(20, SPHAIRAHEDRON_STEP_SCALE, true);
  view.setFloat32(24, de.visibleBoundingRadius, true);
  view.setFloat32(28, 1, true);
  view.setFloat32(32, 1, true);
  view.setUint32(40, 1, true);
  view.setUint32(44, 0, true);
  view.setUint32(48, de.faceCount, true);
  view.setUint32(52, SPHAIRAHEDRON_FOLD_CAP, true);
  view.setUint32(56, run.itemCount, true);
  view.setUint32(60, run.stepsThisPass ?? 0, true);
  view.setFloat32(64, run.cutoff ?? 0, true);
  view.setUint32(72, run.marchSteps ?? 0, true);
  const pose = run.pose;
  view.setFloat32(76, pose?.pixelEps ?? 0, true);
  view.setFloat32(80, R * (run.hitFloor ?? SURFACE_GPU_HIT_FLOOR), true);
  view.setUint32(84, pose?.rasterWidth ?? 0, true);
  view.setUint32(88, pose?.rasterHeight ?? 0, true);
  view.setFloat32(92, run.focusDepth ?? 0, true);
  writeVec3(view, 96, [1, 0, 0]);
  writeVec3(view, 112, [0, 1, 0]);
  writeVec3(view, 128, [0, 0, 1]);
  writeVec3(view, 144, pose?.ro ?? [0, 0, 0]);
  view.setFloat32(156, 1, true);
  writeVec3(view, 160, pose?.right ?? [1, 0, 0]);
  view.setFloat32(172, pose?.tanHalf ?? 0, true);
  writeVec3(view, 176, pose?.up ?? [0, 1, 0]);
  view.setFloat32(188, pose?.aspect ?? 1, true);
  writeVec3(view, 192, pose?.fwd ?? [0, 0, 1]);
  view.setFloat32(204, run.fogDensity ?? 1, true);
  // The VARIANT block: the counts vec4u at 208 — (faceCount, termCount,
  // pieceCount, 0); 224..287 stays pad (zero), which is the whole
  // construction wire in the params. The tables ride binding 1.
  view.setUint32(208, de.faceCount, true);
  view.setUint32(212, de.termData.length / 5, true);
  view.setUint32(216, de.pieceCount, true);
  view.setUint32(220, 0, true);
  if (groundPlane) {
    writeGroundPlane(view, groundPlane);
  }
  return buf;
}

/**
 * Pack the params uniform for the SPHAIRA4 core — the 3D sphaira packer
 * and the 4D one crossed, which is what this core is. From the 4D packer:
 * the rotor rows (the packer performs the one real transpose — pose rotor
 * → world-to-attractor — exactly {@link packMenger4GpuParams}'s dance),
 * `w0`, the slice-ADJUSTED `visibleRadius` so the shared march entry's
 * sphere gate is textually unchanged, and `sliceHalfW` packing 0 with a
 * nonzero one THROWS — a segment through an inversion bends, so a slab
 * session is refused rather than bounded badly. `boundCenter` packs the
 * construction's framing centre's xyz (the march ball's anchor; the
 * marching happens in the 3D query space). `stepBack4` and
 * `final4M`/`final4T` pack IDENTITY (no sector sweep, no lens), and the
 * radius band packs `(0, 0, 1/visRadius4)` over the framing ball — the
 * fold has no probe-fit band, exactly the carve's shape.
 *
 * The 464..575 VARIANT block holds ONLY the counts vec4u
 * (faceCount/termCount/pieceCount — the tables ride binding 1), padded to
 * the lens4 block's size ({@link SURFACE_GPU_PARAMS4_SPHAIRA_BYTES}) so the
 * shared plane block below lands at 576 for every 4D core.
 */
export function packSphaira4GpuParams(
  de: SphairahedronDE4,
  view4: SurfaceGpu4View,
  run: SurfaceGpuRunParams,
  groundPlane: SurfaceGpuGroundPlane | null = null,
): ArrayBuffer {
  if (view4.sliceHalfW !== 0) {
    throw new Error(
      "surface-de-gpu: the sphaira4 core takes no slab — a segment through an inversion bends, so " +
        "the scan fold has no segment certificate; clamp sliceHalfW to 0 for this session",
    );
  }
  if ((run.footprint ?? 0) !== 0) {
    throw new Error(
      "surface-de-gpu: the sphaira4 core takes no footprint cap (the face scan is bounded work)",
    );
  }
  const baseBytes = groundPlane
    ? SURFACE_GPU_PARAMS4_PLANE_BYTES
    : SURFACE_GPU_PARAMS4_SPHAIRA_BYTES;
  const buf = new ArrayBuffer(baseBytes);
  const view = new DataView(buf);
  const center3: Vec3 = [
    de.boundCenter[0],
    de.boundCenter[1],
    de.boundCenter[2],
  ];
  writeVec3(view, 0, center3);
  const R = de.boundingRadius;
  view.setFloat32(12, R, true);
  view.setFloat32(16, R * 2, true);
  view.setFloat32(20, SPHAIRAHEDRON_STEP_SCALE, true);
  // The slice-adjusted marching ball, over the ORIGIN-CENTERED covering
  // radius the shared march gate assumes (the DE's own contract; the
  // affine4 packer's line): |(p, w0)| <= visR implies |p| <= this.
  const visR = de.visibleBoundingRadius;
  const minW = Math.abs(view4.w0);
  const sliceR = Math.sqrt(Math.max(visR * visR - minW * minW, 0));
  view.setFloat32(24, sliceR, true);
  view.setFloat32(28, 1, true);
  view.setFloat32(32, 1, true);
  view.setUint32(40, 1, true);
  view.setUint32(44, 0, true);
  view.setUint32(48, de.faceCount, true);
  view.setUint32(52, SPHAIRAHEDRON_FOLD_CAP, true);
  view.setUint32(56, run.itemCount, true);
  view.setUint32(60, run.stepsThisPass ?? 0, true);
  view.setFloat32(64, run.cutoff ?? 0, true);
  view.setUint32(72, run.marchSteps ?? 0, true);
  const pose = run.pose;
  view.setFloat32(76, pose?.pixelEps ?? 0, true);
  view.setFloat32(80, R * (run.hitFloor ?? SURFACE_GPU_HIT_FLOOR), true);
  view.setUint32(84, pose?.rasterWidth ?? 0, true);
  view.setUint32(88, pose?.rasterHeight ?? 0, true);
  view.setFloat32(92, run.focusDepth ?? 0, true);
  writeVec3(view, 96, [1, 0, 0]);
  writeVec3(view, 112, [0, 1, 0]);
  writeVec3(view, 128, [0, 0, 1]);
  writeVec3(view, 144, pose?.ro ?? [0, 0, 0]);
  view.setFloat32(156, 1, true);
  writeVec3(view, 160, pose?.right ?? [1, 0, 0]);
  view.setFloat32(172, pose?.tanHalf ?? 0, true);
  writeVec3(view, 176, pose?.up ?? [0, 1, 0]);
  view.setFloat32(188, pose?.aspect ?? 1, true);
  writeVec3(view, 192, pose?.fwd ?? [0, 0, 1]);
  view.setFloat32(204, run.fogDensity ?? 1, true);
  const rot = view4.rotor;
  for (let i = 0; i < 4; i++) {
    const at = 208 + i * 16;
    view.setFloat32(at, rot[i], true);
    view.setFloat32(at + 4, rot[4 + i], true);
    view.setFloat32(at + 8, rot[8 + i], true);
    view.setFloat32(at + 12, rot[12 + i], true);
  }
  // stepBack4 and final4M pack IDENTITY: this core sweeps no sectors and
  // carries no lens, and the packers' never-uninitialized convention says
  // a slot the body might read holds the value that makes it a no-op.
  for (let i = 0; i < 4; i++) {
    view.setFloat32(272 + i * 20, 1, true);
    view.setFloat32(336 + i * 20, 1, true);
  }
  view.setFloat32(416, view4.w0, true);
  view.setFloat32(424, 1, true);
  // The radius ramp's normalizer: the ORIGIN-CENTERED covering radius,
  // so |q4| over the set spans the ramp instead of clamping past the
  // ball's own radius (the height source's visRadius4 the same way).
  view.setFloat32(428, visR, true);
  view.setFloat32(452, 1 / visR, true);
  // The VARIANT block: the counts vec4u at 464; 480..575 stays pad.
  view.setUint32(464, de.faceCount, true);
  view.setUint32(468, de.termData.length / 6, true);
  view.setUint32(472, de.pieceCount, true);
  view.setUint32(476, 0, true);
  if (groundPlane) {
    writeGroundPlane4(view, groundPlane);
  }
  return buf;
}

/**
 * Pack the SPHAIRA table wire — binding 1, `sphTable: array<vec4f>`, the
 * face/term/piece tables in one flat array. Per face (dim-generic lanes):
 * A = the face's coordinate vector (3D zero-pads the w; the walls lift
 * with n = (a0, 0, a1, 0), which is exactly the CPU twin's wall lift), B =
 * `[r_or_h, kind, sense, 0]` — kind 0.0 sphere / 1.0 plane, sense the
 * sphere's `solidInside` (planes carry 0; the CPU normalizes them so the
 * solid side is n·p < h). Per term: the same A/B shapes with sense the
 * sphere's `inside` / the plane's `above` (the negation flags the CPU's
 * pieceSDF branches on). Per piece: one `[start, length, 0, 0]` vec4.
 * The kernel's loops index face i at vec4 2i/2i+1, term t at
 * `termBase + 2t/2t+1` (termBase = 2·faceCount), piece pi at
 * `pieceBase + pi` (pieceBase = termBase + 2·termCount) — the packer and
 * the bodies agree by one layout contract, pinned by the bench legs'
 * value agreement and the unit packer tests.
 */
export function packSphairaGpuTables(
  de: SphairahedronDE | SphairahedronDE4,
): Float32Array {
  const dim = de.faceData.length === de.faceCount * 5 ? 3 : 4;
  const coords = dim === 3 ? 3 : 4;
  const stride = dim === 3 ? 5 : 6;
  // The CPU twins' rows are dim-strided: [c0..c(dim-1), r_or_h, sense] —
  // 3D stride 5 (r at lane 3, sense at 4), 4D stride 6 (r at lane 4,
  // sense at 5). The GPU B lanes are dim-GENERIC ([r_or_h, kind, sense,
  // 0]), so the packer reads the row's own tail lanes, never fixed
  // indices — the 4D rows' w coordinate lives at lane 3, exactly where a
  // fixed-index read would have taken the radius from.
  const valueLane = stride - 2;
  const senseLane = stride - 1;
  const vec4s =
    de.faceCount * 2 + (de.termData.length / stride) * 2 + de.pieceCount;
  const out = new Float32Array(vec4s * 4);
  let o = 0;
  for (let fi = 0; fi < de.faceCount; fi++) {
    for (let k = 0; k < coords; k++) out[o + k] = de.faceData[fi * stride + k];
    if (coords === 3) out[o + 3] = 0;
    const kind = de.faceKind[fi];
    out[o + 4] = de.faceData[fi * stride + valueLane];
    out[o + 5] = kind;
    out[o + 6] = kind === 0 ? de.faceData[fi * stride + senseLane] : 0;
    out[o + 7] = 0;
    o += 8;
  }
  const termCount = de.termData.length / stride;
  for (let t = 0; t < termCount; t++) {
    for (let k = 0; k < coords; k++) out[o + k] = de.termData[t * stride + k];
    if (coords === 3) out[o + 3] = 0;
    const kind = de.termKind[t];
    out[o + 4] = de.termData[t * stride + valueLane];
    out[o + 5] = kind;
    out[o + 6] = de.termData[t * stride + senseLane];
    out[o + 7] = 0;
    o += 8;
  }
  for (let pi = 0; pi < de.pieceCount; pi++) {
    out[o] = de.pieceStart[pi];
    out[o + 1] = de.pieceLength[pi];
    o += 4;
  }
  return out;
}
