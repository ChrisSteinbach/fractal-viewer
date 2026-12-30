/** Wire form of the saved framing: camera and 4D view. */

import type { Vec4 } from "../shape/vec";
import {
  DEFAULT_CAMERA_FOV,
  clampCameraFov,
  clampPhi,
  normalizeRoll,
  clampRadius,
  type CameraPose,
} from "../view/orbit";
import type { FourDPose } from "../view/four-d-view";
import { normalizeRotorPair } from "../view/rotor4";
import { clamp } from "../shape/vec";

import { isVec3 } from "./persist-wire";

/**
 * Sanity bound on each component of an untrusted `camera.target`:
 * real attractor targets sit within a few units of the origin, and
 * `orbit.ts`'s own {@link MAX_RADIUS} (the orbit-distance ceiling) is only
 * 100 — so 1000 is generous headroom while still rejecting a wildly
 * hand-crafted value. See {@link decodeCameraPose}.
 */
export const CAMERA_TARGET_LIMIT = 1000;

/**
 * Validate the untrusted `camera` scene field: the orbit-camera
 * pose a save/share/collection document was written with (see
 * {@link CameraPose}). Its validation policy is deliberately DIFFERENT from
 * the core fields above (`transforms`/`colorMode`/`renderStyle`/...): those
 * reject the WHOLE scene on anything malformed, but a camera pose is a view,
 * not structural data — an optional field must never cost the user their
 * scene, and a hash lacking this field (or an undo-history snapshot, which
 * never carries one at all — see {@link SceneSnapshot.camera}'s doc) has to
 * keep decoding. So this returns `undefined` (drop only the camera) rather
 * than `null` (reject the scene) for anything malformed:
 *
 * - not a non-null object;
 * - `target` not exactly 3 finite numbers (via {@link isVec3}), or any
 *   component's absolute value exceeds {@link CAMERA_TARGET_LIMIT};
 * - `radius` / `theta` / `phi` not literally typeof `"number"` and finite —
 *   deliberately NOT the `Number(x)` coercion most other fields in this file
 *   use, so a string like `"7"` is rejected rather than silently accepted.
 *
 * A validated pose clamps `radius` to `orbit.ts`'s [{@link MIN_RADIUS},
 * {@link MAX_RADIUS}] and `phi` to its [{@link MIN_PHI}, {@link MAX_PHI}];
 * `theta` (azimuth) is stored as-is, unbounded, matching `OrbitCamera`'s own
 * contract.
 */
export function decodeCameraPose(raw: unknown): CameraPose | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const c = raw as Record<string, unknown>;

  if (!isVec3(c.target)) return undefined;
  if (c.target.some((n) => Math.abs(n) > CAMERA_TARGET_LIMIT)) {
    return undefined;
  }

  const { radius, theta, phi } = c;
  if (typeof radius !== "number" || !Number.isFinite(radius)) return undefined;
  if (typeof theta !== "number" || !Number.isFinite(theta)) return undefined;
  if (typeof phi !== "number" || !Number.isFinite(phi)) return undefined;

  const fov = c.fov;
  if (fov !== undefined && (typeof fov !== "number" || !Number.isFinite(fov))) {
    return undefined;
  }
  const infiniteZoom = c.infiniteZoom;
  if (infiniteZoom !== undefined && typeof infiniteZoom !== "boolean") {
    return undefined;
  }
  const roll = c.roll;
  if (
    roll !== undefined &&
    (typeof roll !== "number" || !Number.isFinite(roll))
  ) {
    return undefined;
  }
  const decodedRoll = roll === undefined ? 0 : normalizeRoll(roll);

  const decodedFov = clampCameraFov(fov ?? DEFAULT_CAMERA_FOV);
  return {
    target: c.target,
    radius: clampRadius(radius),
    theta,
    phi: clampPhi(phi),
    ...(decodedFov !== DEFAULT_CAMERA_FOV ? { fov: decodedFov } : {}),
    ...(infiniteZoom === true || decodedFov < DEFAULT_CAMERA_FOV
      ? { infiniteZoom: true }
      : {}),
    // Absent means upright; a zero roll is never written back.
    ...(decodedRoll !== 0 ? { roll: decodedRoll } : {}),
  };
}

/**
 * Validate the untrusted `fourD` scene field: the 4D view pose a
 * save/share/collection document was written with (see {@link FourDPose}) —
 * the 4D sibling of `camera`/{@link decodeCameraPose} just above, and its
 * validation policy is identical in spirit: a 4D pose is view state, not
 * structural data, so anything malformed drops ONLY the pose — returns
 * `undefined` — rather than rejecting the whole scene (`null`):
 *
 * - not a non-null object;
 * - `p` / `q` not both arrays — once narrowed, they're handed to
 *   `rotor4.ts`'s {@link normalizeRotorPair}, which is the actual trust
 *   boundary: it requires exactly 4 finite `typeof "number"` entries per
 *   half (deliberately NOT the `Number(x)` coercion most other fields in
 *   this file use — the same strictness rationale as `decodeCameraPose`'s
 *   `radius`/`theta`/`phi`) with a norm large enough to normalize, and
 *   returns a fresh unit-normalized pair or `null` — relayed here as
 *   `undefined` without duplicating any of that per-entry logic;
 * - `sliceCenter` not literally typeof `"number"` and finite — same
 *   all-or-nothing stance as `decodeCameraPose`'s scalar fields: the whole
 *   pose drops rather than defaulting just this one field.
 *
 * A validated pose clamps `sliceCenter` to `[-1, 1]` (the slice-position
 * slider's own range — see index.html's `fourDSliceSlider`); `sliceOn` /
 * `sliceRelColor` coerce with `Boolean(...)`, the same contract
 * `showGuides`/`fourDDepthFade` use elsewhere in this file — absent
 * coerces to off.
 *
 * `sliceThickness` is the one field here that DOESN'T follow
 * `sliceCenter`'s all-or-nothing rule, and deliberately so: every document
 * written before that slider existed carries no such key at all, and those
 * poses must keep decoding. So it takes the TOLERANT contract
 * `glowBrightness`/`colorGamma` use — coerce, and fall back to 0 (the
 * zero-thickness cross-section those documents were framed with) for
 * anything absent or non-finite — then clamps to `[0, 0.5]`, the
 * thickness slider's own range (see index.html's
 * `fourDSliceThicknessSlider`).
 */
export function decodeFourDPose(raw: unknown): FourDPose | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const f = raw as Record<string, unknown>;

  if (!Array.isArray(f.p) || !Array.isArray(f.q)) return undefined;
  const pair = normalizeRotorPair(f.p, f.q);
  if (pair === null) return undefined;

  const { sliceCenter } = f;
  if (typeof sliceCenter !== "number" || !Number.isFinite(sliceCenter))
    return undefined;

  const rawThickness = Number(f.sliceThickness);
  const sliceThickness = Number.isFinite(rawThickness)
    ? clamp(rawThickness, 0, 0.5)
    : 0;

  // The optional WORLD hyperplane. Its own all-or-nothing rule is narrower
  // than sliceCenter's: a malformed value drops only THIS field, leaving the
  // normalized fallback to frame the scene, because a document predating the
  // field looks exactly like one whose value failed to validate and both must
  // land on the normalized reading. No coercion, matching sliceCenter.
  const { sliceW } = f;
  // The point that plane is measured from, under the same narrow rule: absent
  // or malformed is the 4D origin, what every document meant before it.
  const rawAnchor: unknown[] = Array.isArray(f.sliceAnchor)
    ? f.sliceAnchor
    : [];
  const sliceAnchor = rawAnchor.filter(
    (v): v is number => typeof v === "number" && Number.isFinite(v),
  );
  const anchored = rawAnchor.length === 4 && sliceAnchor.length === 4;
  return {
    pair,
    sliceOn: Boolean(f.sliceOn),
    sliceCenter: clamp(sliceCenter, -1, 1),
    ...(typeof sliceW === "number" && Number.isFinite(sliceW)
      ? { sliceW }
      : {}),
    ...(anchored ? { sliceAnchor: sliceAnchor as Vec4 } : {}),
    sliceThickness,
    sliceRelColor: Boolean(f.sliceRelColor),
  };
}

// Written only when present, like finalTransform/customPalette above — an
// undo-history snapshot (which never carries a camera — see
// SceneSnapshot.camera's doc) stays byte-identical.
//
// Every field is written UNROUNDED, as JSON's shortest round-trip form,
// like the fourD pose below and unlike the round4 floats elsewhere in this
// file. A pose rounded here moved the f32 view matrix the frame is traced
// with, and a 4D preset loaded from the menu then rendered different
// pixels from its own share link — the two sessions carrying byte-
// identical documents. The decoder's clamps are idempotent, so
// decode→encode is a fixed point. Old rounded links still decode.
export function encodeCameraPose(camera: CameraPose) {
  const fov = camera.fov ?? DEFAULT_CAMERA_FOV;
  const deep = camera.infiniteZoom === true || fov < DEFAULT_CAMERA_FOV;
  const authoredLens = deep || fov !== DEFAULT_CAMERA_FOV;
  return {
    target: [...camera.target],
    radius: camera.radius,
    theta: camera.theta,
    phi: camera.phi,
    ...(authoredLens
      ? {
          fov,
          ...(deep ? { infiniteZoom: true } : {}),
        }
      : {}),
    // Written only when the view is actually rolled, so every upright
    // document keeps its exact pre-roll bytes.
    ...(camera.roll !== undefined && normalizeRoll(camera.roll) !== 0
      ? { roll: normalizeRoll(camera.roll) }
      : {}),
  };
}

// Written only when present, like camera above — an undo-history
// snapshot (which never carries a 4D pose either — see SceneSnapshot.fourD's
// doc) stays byte-identical. Wire form flattens the rotor pair to p/q (URL
// compactness — no nested `pair` object). Quaternion components +
// sliceCenter/sliceThickness are written UNROUNDED, as JSON's shortest
// round-trip form, unlike the round4 floats elsewhere in this file: the
// 4D Surface tracer reads the rotor matrix and the slice's world w0
// directly, and 4-decimal rounding moved them by up to ~8e-5, enough to
// change a reloaded 4D frame's pixels (a 3D link reloaded byte-exact).
// With the decoder's rotor restore copying an already-unit half bit for
// bit (rotor4.ts's normalizeRotorPair), decode→encode is a fixed point.
// Old 4-decimal links still decode: their halves are renormalized.
// sliceThickness is written unconditionally, like the two booleans beside
// it — its absence is what a document predating the slab looks like, and
// the decoder already reads that as 0.
export function encodeFourDPose(fourD: FourDPose) {
  return {
    p: [...fourD.pair.p],
    q: [...fourD.pair.q],
    sliceOn: fourD.sliceOn,
    sliceCenter: fourD.sliceCenter,
    // The WORLD hyperplane, written only when the pose names one, beside
    // the normalized value rather than instead of it: a document that
    // predates the field keeps decoding, and one that carries it resolves
    // to the same plane whatever cloud the receiver samples. See
    // FourDPose.sliceW.
    ...(fourD.sliceW !== undefined && Number.isFinite(fourD.sliceW)
      ? { sliceW: fourD.sliceW }
      : {}),
    // The point Surface measures that plane from; absent is the origin.
    ...(fourD.sliceAnchor?.every(Number.isFinite)
      ? { sliceAnchor: [...fourD.sliceAnchor] }
      : {}),
    sliceThickness: fourD.sliceThickness,
    sliceRelColor: fourD.sliceRelColor,
  };
}
