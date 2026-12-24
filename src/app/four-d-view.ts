import {
  identityRotorPair,
  normalizeRotorPair,
  rotateInPlane,
  rotorMatrix,
  slerpRotorPair,
} from "./rotor4";
import type { RotorPair } from "./rotor4";
import { smoothstep } from "./orbit";
import type { Vec4 } from "../fractal/types";

/**
 * Live 4D projection VIEW state — the accumulated rotor (tumble ticks and
 * Shift-drag/Shift-wheel gestures all compose into it, see rotor4.ts), the
 * tumble pause/speed, and the soft w-slice — plus the pure decision table for
 * when a regenerate() must reset it (`viewTransition`). The instance is owned
 * by this session, while {@link FourDPose} snapshots its rotor/slice as Saved
 * view framing; auto-motion is browser-owned and speed is session-only. Kept separate from
 * main.ts's closure so the state machine is unit-tested without a browser,
 * the same way `orbit.ts` is for the 3D camera.
 *
 * `FourDView` never touches Three.js, the DOM, or the chaos game: it only
 * accumulates the view rotation and the slice window that `main.ts` pushes to
 * `scene.setRot4`/`scene.setFourDSlice` once per frame, and that the flame/
 * voxel render snapshot (main.ts's `fourDRenderSnapshot`) seeds a worker;
 * settled manual edits can restart that worker. The rotor pair itself stays
 * PRIVATE: rotor4.ts's renormalization
 * invariant (see its module doc comment) only holds if every mutation goes
 * through `rotateInPlane` — or through rotor4.ts's `normalizeRotorPair` —
 * so this class exposes the pair only indirectly, via `matrix()`,
 * `reset()`, `tick()`, `rotate()`, `pose()` / `applyPose()` — unlike
 * `tumbleOn`/`tumbleSpeed`/`sliceOn`/`sliceCenter`/`sliceThickness`/
 * `sliceRelColor`, which are plain live fields with no invariant to protect,
 * so the animate loop and UI handlers read and write them directly. One
 * The shared browser-owned automatic-motion choice lives in main.ts; reset()
 * receives its already-resolved value and this class owns only the current
 * mechanism state.
 *
 * `viewTransition` is a free function, not a method, because it never touches
 * the rotor or the slice at all — it is main.ts's `regenerate()` deciding
 * whether THIS visit to the 4D (or 3D) view is "fresh" (a flat/non-flat flip,
 * or a whole-system replacement landing on either side) or merely a
 * continuation of the one already on screen (an in-place geometry edit to an
 * already-4D system, which must NOT reset a tumble/slice the user may be
 * mid-gesture on). Keeping it pure and separate from `FourDView` lets every
 * branch of that decision be asserted directly, without constructing a view
 * (or a scene) at all.
 */

// Auto-tumble BASE rates for the 4D projection: XY- and ZW-plane angular
// speeds in rad/s at the default 1x tumble speed. Slow and deliberately
// incommensurate-ish (~48 s and ~30 s per revolution at 1x) so the double
// rotation never visibly loops.
const FOUR_D_XY_RATE = 0.13;
const FOUR_D_ZW_RATE = 0.21;

/**
 * The tumble's two-plane composition for a DISTANCE travelled — seconds ×
 * speed multiplier — the one definition {@link FourDView.step} and the
 * timeline's continuous-motion clock (`block-motion.ts`) share. The XY and
 * ZW planes are disjoint, so the two rotations commute and any speed
 * history reaches the same rotor as one composition of its integral:
 * that is what lets an export frame be computed in closed form from the
 * block's start instead of summed frame by frame.
 */
export function tumbleRotor(pair: RotorPair, distance: number): RotorPair {
  const xy = rotateInPlane(pair, "xy", distance * FOUR_D_XY_RATE);
  return rotateInPlane(xy, "zw", distance * FOUR_D_ZW_RATE);
}

/** Result of the reset-trigger decision (see viewTransition). */
export interface ViewTransition {
  /** Reset the 4D view to its "fresh visit" baseline (FourDView.reset). */
  resetFourD: boolean;
  /** Reset the 3D auto-orbit to its "fresh visit" baseline. */
  resetAutoOrbit: boolean;
  /** Clear the tumbling 4D scaffold left over from the previous 4D view. */
  clearScaffold: boolean;
}

/**
 * Pure decision table for what a regenerate() must reset when the system's
 * flatness and/or whole-system-replacement status changes. `nonFlat` is the
 * system that is about to be shown; `wasNonFlat` is the one currently shown;
 * `replaced` marks a whole-system replacement (preset load / Surprise Me) as
 * opposed to a mere geometry edit or explicit regenerate.
 */
export function viewTransition(
  nonFlat: boolean,
  wasNonFlat: boolean,
  replaced: boolean,
): ViewTransition {
  return {
    resetFourD: nonFlat && (replaced || !wasNonFlat),
    resetAutoOrbit: !nonFlat && (replaced || wasNonFlat),
    // wasNonFlat alone already makes the outer `!nonFlat && (replaced ||
    // wasNonFlat)` branch true, so this simplifies to `!nonFlat &&
    // wasNonFlat` — `replaced` is redundant once `wasNonFlat` is known.
    clearScaffold: !nonFlat && wasNonFlat,
  };
}

/**
 * The persistable 4D VIEW pose — the 4D sibling of orbit.ts's
 * `CameraPose`: the accumulated view rotor plus the soft w-slice
 * window, everything needed to reproduce a saved 4D framing. Deliberately
 * EXCLUDES `tumbleOn`/`tumbleSpeed`: on/off is the combined browser-owned
 * auto-motion preference, while speed is session-only; neither is document
 * state.
 */
export interface FourDPose {
  pair: RotorPair;
  sliceOn: boolean;
  sliceCenter: number;
  /**
   * The WORLD rotated-w hyperplane this pose names, when it knows it, as a
   * signed distance from {@link sliceAnchor}: `sliceCenter` multiplied by the
   * landed cloud's own w-support at the moment the pose was captured
   * (`scene.ts`'s `setSurface4View` does that multiplication every frame).
   *
   * `sliceCenter` alone cannot reproduce a framing: it is a FRACTION of the
   * landed cloud's 4D half-extents, and the cloud is a seeded sample whose
   * seed is rolled per generation (main.ts's `rollSeed`), so the same
   * document resolves to a different world w0 in every session — measured as
   * a 4D share link that reloaded close to, but never exactly, the sender's
   * frame. A pose must name the hyperplane, not a fraction of a random
   * cloud. The 4D tracer's module record already intends one slider position to be one
   * hyperplane across every mode; this is that intent made reproducible.
   *
   * Optional, and ABSENT MEANS TODAY: a document written before this field
   * (or one whose pose was captured before any cloud landed) carries only
   * `sliceCenter` and is restored from it exactly as it always was. The
   * normalized value is still written beside this one, so a reader that
   * knows nothing of this field loses nothing.
   */
  sliceW?: number;
  /**
   * The 4D point Surface measures the slice from: the middle of the cloud
   * the pose was captured on ({@link sliceMiddle}), where Points, Flame and
   * Solid have always put the slider's zero. Saved, rather than read off the
   * receiver's cloud, because that cloud's middle moves with its seed.
   *
   * Absent means the 4D ORIGIN: what Surface measured from before this field
   * existed, so an older document keeps its exact Surface picture, and what
   * a centred shape's middle is anyway. Only Surface reads it.
   */
  sliceAnchor?: Vec4;
  /** Slab half-thickness in the same normalized rotated-w units as
   * {@link FourDView.sliceThickness}; 0 for every pose saved
   * before the control existed, which is exactly the cross-section those
   * documents were framed with. */
  sliceThickness: number;
  sliceRelColor: boolean;
}

/** The normalized slice centre a WORLD rotated-w plane sits at for a cloud
 * with this w-support, clamped to the slider's own [-1, 1] domain. The ONE
 * definition of that conversion, shared by the live view, the presets' landed
 * view (`preset-view.ts`) and their tests — `scene.ts`'s `setSurface4View`
 * performs the inverse, and the two must not drift. */
export function normalizedSliceCenter(world: number, support: number): number {
  return Math.max(-1, Math.min(1, world / support));
}

const ORIGIN4: Vec4 = [0, 0, 0, 0];

/** How far off the 4D origin a cloud's middle must sit, as a share of its
 * box's half-diagonal, before it counts as off-centre. The middle is a pair
 * of sampled extremes, so a centred shape's lands a little off it: at most
 * 0.96% over six seeds on the built-in centred 4D presets without heavy
 * tails. On a cubic box it is at most 2% of the slider, a sixth of the
 * Points slice window, so the renderers never visibly disagree over it, and
 * a centred shape keeps one Surface cut in every session. */
const SLICE_MIDDLE_DEADBAND = 0.01;

/** The point a cloud's slice slider has its zero on ({@link
 * FourDPose.sliceAnchor}): its bounds box's midpoint, with each coordinate
 * inside {@link SLICE_MIDDLE_DEADBAND} read as 0. `inUse`, the middle the
 * view measures from already, is kept within the same band: every cloud
 * samples its shape anew, and an Undo must not move Surface's cut. Rounded to
 * 1e-6 here, at the one source, so a saved pose and the live view it was
 * captured from name the same plane and a save can't repaint a settled
 * render. */
export function sliceMiddle(
  boxCenter: Vec4,
  halfExtents: Vec4,
  inUse: Vec4 = ORIGIN4,
): Vec4 {
  const deadband = SLICE_MIDDLE_DEADBAND * Math.hypot(...halfExtents);
  return boxCenter.map((v, i) => {
    if (Math.abs(v - inUse[i]) <= deadband) return inUse[i];
    return Math.abs(v) <= deadband ? 0 : Math.round(v * 1e6) / 1e6;
  }) as Vec4;
}

/**
 * Session-owned live 4D projection VIEW container: the accumulated rotor
 * (tumble + Shift-drag/wheel all compose into it), the tumble pause/speed, and
 * the soft w-slice. The live instance itself is never persisted, never part of
 * AppState/undo — but a `pose()` snapshot ({@link FourDPose})
 * IS persisted via the document (a saved/shared scene, a timeline keyframe),
 * restored on load through `applyPose()`, and the same snapshot
 * rides undo-history entries OUT OF BAND (history.ts's `ViewPose`), so
 * undo/redo across a whole-system replace restores the rotor/slice like the
 * orbit camera. main.ts owns pushing matrix()/slice
 * fields to the scene; this class owns the state + the math.
 */
export class FourDView {
  private pair: RotorPair = identityRotorPair();

  /** Tumble running? Paused (false) under reduced motion after reset(). */
  tumbleOn: boolean = true;
  /** Tumble speed multiplier (user slider); 1 = base rate. */
  tumbleSpeed: number = 1;
  /** Soft w-slice enabled? */
  sliceOn: boolean = false;
  private sliceCenterValue: number = 0;
  private sliceWValue: number | undefined = undefined;
  /** The landed cloud's {@link sliceMiddle}; the origin before one lands. */
  private landedMiddle: Vec4 = [0, 0, 0, 0];
  /** The restored pose's own anchor, or null while the view follows the
   * landed cloud's middle. */
  private restoredAnchor: Vec4 | null = null;
  /** Slab half-thickness in the same normalized rotated-w units as
   * {@link sliceCenter}; 0 is the zero-thickness cross-section every 4D
   * surface render was before the thickness control. */
  sliceThickness: number = 0;
  /** Recolor the w-ramp modes relative to the slice window? */
  sliceRelColor: boolean = false;

  /** Slice window center in w, NORMALIZED to the landed cloud's w-support —
   * the units the slider spans and every consumer reads. Assigning it is
   * what a user edit does, so the assignment DROPS the retained world
   * hyperplane ({@link sliceW}): the document may no longer claim a plane
   * the slider has since moved off. It drops a restored anchor with it, so
   * the slider's zero is the landed cloud's middle in every renderer. */
  get sliceCenter(): number {
    return this.sliceCenterValue;
  }

  set sliceCenter(value: number) {
    this.sliceCenterValue = value;
    this.sliceWValue = undefined;
    this.restoredAnchor = null;
  }

  /** The WORLD rotated-w plane this view is parked on, when it is known —
   * see {@link FourDPose.sliceW}. `undefined` whenever the slider has moved
   * since the last time a world value was established, which is exactly when
   * the normalized value is the only truth the view has. */
  get sliceW(): number | undefined {
    return this.sliceWValue;
  }

  /** The 4D point Surface measures the slice from, see {@link
   * FourDPose.sliceAnchor}. */
  get sliceAnchor(): Vec4 {
    return this.restoredAnchor ?? this.landedMiddle;
  }

  /** A 4D cloud landed. `reshaped` says an edit changed its shape since the
   * last one: a restored anchor then names the middle of a shape that is
   * gone, so the view goes back to following the cloud. A landing of the
   * same shape (a new seed or density) keeps the document's own. */
  landMiddle(middle: Vec4, reshaped: boolean): void {
    this.landedMiddle = middle;
    if (reshaped) this.restoredAnchor = null;
  }

  /** The normalized centre every renderer should actually slice at for a
   * cloud with this `support`: the WORLD plane's reading on THIS cloud when
   * the view names one, and the stored normalized value otherwise.
   *
   * Deliberately a DERIVATION rather than a write back into
   * {@link sliceCenter}: the stored value is what the document carries, and a
   * receiving session that rewrote it would copy back a DIFFERENT document
   * than it was sent — a share link must be a fixed point (the family gate
   * checks exactly that). So the document keeps the sender's fraction, and
   * only what is drawn follows the plane.
   *
   * `bounded` false reads the plane without the slider's [-1, 1] clamp,
   * for a renderer whose system has outgrown the cloud `support` was
   * measured on (a continuous-motion Surface leg into a larger system):
   * there the clamp would move the slice to a plane nobody saved. */
  effectiveSliceCenter(support: number, bounded = true): number {
    if (this.sliceWValue === undefined || !(support > 0)) {
      return this.sliceCenter;
    }
    return bounded
      ? normalizedSliceCenter(this.sliceWValue, support)
      : this.sliceWValue / support;
  }

  /** Record the world plane the CURRENT normalized centre sits on, for a
   * pose about to be captured into a document. Only ever called with the
   * value derived from the live cloud's support. */
  retainSliceWorld(world: number): void {
    if (Number.isFinite(world)) this.sliceWValue = world;
  }

  /** Reset to the "fresh visit" baseline: rotor to identity, tumble running
   * according to the browser choice already resolved by main, speed at
   * default, and slice off/centered. Whenever the reset leaves the tumble
   * paused, the rotor is pre-seeded on one
   * generic orientation, because a paused projection sitting exactly on the
   * identity view would look indistinguishable from the flat 3D embed. */
  reset(autoMotion: boolean): void {
    this.pair = identityRotorPair();
    this.tumbleOn = autoMotion;
    this.tumbleSpeed = 1;
    if (!this.tumbleOn) {
      // pre-seed one generic orientation so a paused projection still reads as 4D
      this.pair = rotateInPlane(this.pair, "xy", 0.6);
      this.pair = rotateInPlane(this.pair, "zw", 0.9);
    }
    this.sliceOn = false;
    this.sliceCenter = 0;
    this.sliceThickness = 0;
    this.sliceRelColor = false;
  }

  /** Advance the tumble by dt seconds (no-op when paused): compose the XY- and
   * ZW-plane base rates * tumbleSpeed into the rotor. */
  tick(dt: number): void {
    if (this.tumbleOn) {
      this.step(dt);
    }
  }

  /** The tumble's two-plane composition WITHOUT the pause gate — the motion
   * clip export's advance. An explicitly requested clip animates
   * deliberately (the build-replay stance: an explicitly requested animation
   * is exactly the motion a reduced-motion preference preserves), so the
   * driver composes the same XY+ZW base rates × tumbleSpeed whether or not
   * the ambient tumble is paused; the speed slider remains the motion's own
   * rate knob. */
  step(dt: number): void {
    this.pair = tumbleRotor(this.pair, dt * this.tumbleSpeed);
  }

  /** Compose the given w-plane drag/wheel deltas (radians) onto the rotor;
   * each zero delta is skipped. */
  rotate(xw: number, yw: number, zw: number): void {
    if (xw !== 0) this.pair = rotateInPlane(this.pair, "xw", xw);
    if (yw !== 0) this.pair = rotateInPlane(this.pair, "yw", yw);
    if (zw !== 0) this.pair = rotateInPlane(this.pair, "zw", zw);
  }

  /** Row-major 4x4 view rotation for the uRot4 shader uniform (rotorMatrix). */
  matrix(): number[] {
    return rotorMatrix(this.pair);
  }

  /** Snapshot the current view as a persistable {@link FourDPose}:
   * the rotor pair plus the four slice fields (thickness included) —
   * everything `applyPose` needs to reproduce this exact framing later (a
   * save, a share link, a timeline keyframe). The quaternions are
   * deep-copied into fresh arrays: the private `pair` must never leak by
   * reference, or a caller mutating the snapshot (or a later
   * `rotateInPlane`/`applyPose` call on THIS view) could corrupt it. */
  pose(): FourDPose {
    const anchor = this.sliceAnchor;
    return {
      pair: {
        p: [this.pair.p[0], this.pair.p[1], this.pair.p[2], this.pair.p[3]],
        q: [this.pair.q[0], this.pair.q[1], this.pair.q[2], this.pair.q[3]],
      },
      sliceOn: this.sliceOn,
      sliceCenter: this.sliceCenter,
      ...(this.sliceWValue !== undefined ? { sliceW: this.sliceWValue } : {}),
      ...(anchor.some((v) => v !== 0)
        ? { sliceAnchor: [...anchor] as Vec4 }
        : {}),
      sliceThickness: this.sliceThickness,
      sliceRelColor: this.sliceRelColor,
    };
  }

  /** Restore a {@link FourDPose} — the ONE sanctioned way to set
   * the rotor pair directly rather than composing it via `rotateInPlane`:
   * `pose.pair`'s halves are run through rotor4.ts's `normalizeRotorPair`,
   * which re-establishes the same unit-length invariant a `rotateInPlane`
   * chain maintains incrementally (see the class doc comment), so the pair
   * stays valid however the pose arrived (a JSON round trip, a hand-authored
   * timeline). If normalization fails — defensive only; a decoded pose has
   * already passed this same check once, in persist.ts — the current pair is
   * left untouched rather than clobbered with garbage. The four slice
   * fields are set from `pose` UNCONDITIONALLY, independent of whether the
   * pair validated. Never touches `tumbleOn`/`tumbleSpeed` — auto-motion is
   * excluded from `FourDPose` by design
   * (see its doc comment). */
  applyPose(pose: FourDPose): void {
    const normalized = normalizeRotorPair(pose.pair.p, pose.pair.q);
    if (normalized) this.pair = normalized;
    this.sliceOn = pose.sliceOn;
    // The normalized value first (its setter drops any retained plane), then
    // the pose's own world plane if it names one: main.ts re-resolves it
    // against the landed cloud's support, which this class cannot see.
    this.sliceCenter = pose.sliceCenter;
    if (pose.sliceW !== undefined) this.retainSliceWorld(pose.sliceW);
    this.restoredAnchor = [...(pose.sliceAnchor ?? ORIGIN4)] as Vec4;
    this.sliceThickness = pose.sliceThickness;
    this.sliceRelColor = pose.sliceRelColor;
  }
}

/**
 * The view between two saved poses at eased parameter `t`: the rotor
 * slerps, and the slice's centre and thickness lerp. `sliceOn` and
 * `sliceRelColor` are the arrival's throughout, since a binary can't fade.
 * The world plane lerps too when BOTH ends name one, and is absent
 * otherwise: half a plane names nothing. The anchor always lerps, an absent
 * one being the origin. A glide's last frame should apply
 * the arrival itself, the one pose that carries its own plane verbatim.
 */
export function lerpFourDPose(
  from: FourDPose,
  to: FourDPose,
  t: number,
): FourDPose {
  const mix = (a: number, b: number): number => a + (b - a) * t;
  const fromAnchor = from.sliceAnchor ?? ORIGIN4;
  const toAnchor = to.sliceAnchor ?? ORIGIN4;
  return {
    pair: slerpRotorPair(from.pair, to.pair, t),
    sliceOn: to.sliceOn,
    sliceRelColor: to.sliceRelColor,
    sliceCenter: mix(from.sliceCenter, to.sliceCenter),
    sliceThickness: mix(from.sliceThickness, to.sliceThickness),
    ...(from.sliceW !== undefined && to.sliceW !== undefined
      ? { sliceW: mix(from.sliceW, to.sliceW) }
      : {}),
    ...(from.sliceAnchor !== undefined || to.sliceAnchor !== undefined
      ? { sliceAnchor: fromAnchor.map((v, i) => mix(v, toAnchor[i])) as Vec4 }
      : {}),
  };
}

/** In-flight rotor/slice glide: a directed smoothstep to a SAVED
 * {@link FourDPose} — the 4D sibling of `camera-tween.ts`'s `PoseTween`. Only
 * the rotor and the two continuous slice scalars — CENTER and
 * THICKNESS — are interpolated over the glide; `sliceOn`/
 * `sliceRelColor` apply from the target immediately (see
 * `FourDTween.advance`) since a binary can't fade partway. */
interface FourDGlide {
  startMs: number;
  durationMs: number;
  from: FourDPose;
  to: FourDPose;
}

/**
 * The directed rotor/slice glide a timeline leg drives — the 4D
 * sibling of `camera-tween.ts`'s `CameraTween.glideToPose`: a self-timed
 * smoothstep from the view's current rotor/slice to a SAVED {@link
 * FourDPose}, mutating an injected {@link FourDView} in place via {@link
 * FourDView.applyPose}. While a glide is active, main.ts suspends the
 * auto-tumble (`FourDView.tick`) — the glide owns the rotor for its
 * duration; the tumble resumes for the leg's hold once the glide lands.
 *
 * Like `CameraTween`, this owns no Three.js/DOM and takes its clock (`now`)
 * and the reduced-motion probe (`reducedMotion`) as injected capabilities, so
 * tests drive it with a fake clock and no browser.
 */
export class FourDTween {
  private glide: FourDGlide | null = null;

  /**
   * @param view The `FourDView` this glide mutates in place (via `applyPose`).
   * @param now Monotonic clock in ms (`() => performance.now()` in the app);
   *   both the start timestamp and the per-frame progress read the SAME clock.
   * @param reducedMotion True when the user asked to minimize motion — the
   *   glide is skipped and the pose is applied in a single snap.
   */
  constructor(
    private readonly view: FourDView,
    private readonly now: () => number,
    private readonly reducedMotion: () => boolean,
  ) {}

  /** Whether a glide is currently in flight. */
  get active(): boolean {
    return this.glide !== null;
  }

  /**
   * Glide the view to a SAVED {@link FourDPose} — a timeline leg's
   * 4D camera move — over `durationMs`, the leg's own morph length (not a
   * fixed constant, mirroring `CameraTween.glideToPose`). Under reduced
   * motion, or a non-positive `durationMs` (a zero-length glide's first
   * {@link advance} would otherwise divide by zero), snaps straight to the
   * pose via `view.applyPose` instead of animating, clearing any in-flight
   * glide. Starting a new glide replaces one already in flight — the
   * freshest request is the live intent.
   */
  glideToPose(pose: FourDPose, durationMs: number): void {
    if (this.reducedMotion() || durationMs <= 0) {
      this.view.applyPose(pose);
      this.glide = null;
      return;
    }
    // Plane-less (see `advance`): this glide flies over a cloud that is
    // itself morphing, so there is no one support to read a world plane on.
    const { sliceW: _plane, ...from } = this.view.pose();
    this.glide = { startMs: this.now(), durationMs, from, to: pose };
  }

  /**
   * Advance the in-flight glide (a no-op when idle). Interpolates the rotor
   * by `slerpRotorPair` and the slice CENTER and THICKNESS by linear lerp,
   * all under the smoothstep of elapsed/durationMs; `sliceOn`/
   * `sliceRelColor` are taken from the TARGET from the very first frame — a
   * binary can't fade, so the arriving keyframe's slice on/off and
   * relative-color state establish immediately while only its continuous
   * scalars and the rotor's orientation glide. Clears itself once it reaches
   * the target (`t >= 1`: the final `applyPose` call has already landed the
   * exact target). Called once per animation frame by main.ts — like
   * `CameraTween.advance` — only while the 4D view is showing.
   */
  advance(): void {
    if (!this.glide) return;
    const { startMs, durationMs, from, to } = this.glide;
    const t = smoothstep((this.now() - startMs) / durationMs);
    // The landing frame applies the TARGET itself rather than its own t=1
    // interpolation: the two agree on every number, but only the target
    // carries the world hyperplane the keyframe named, and an interpolated
    // slice centre is deliberately plane-less while it is still moving.
    if (t >= 1) {
      this.view.applyPose(to);
      this.glide = null;
      return;
    }
    this.view.applyPose(lerpFourDPose(from, to, t));
  }

  /** Cancel any in-flight glide outright, without moving the view — a user
   * Shift-drag grabbing the rotor mid-glide wins. */
  cancel(): void {
    this.glide = null;
  }

  /**
   * Complete an in-flight glide instantly: snap the view to the target pose
   * and clear it. A no-op when idle. Mirrors `CameraTween.finish`: a
   * flame/solid render freezes the rotor into its worker snapshot at enter,
   * so an in-flight glide must have LANDED by then, not still be gliding
   * toward its target.
   */
  finish(): void {
    if (!this.glide) return;
    this.view.applyPose(this.glide.to);
    this.glide = null;
  }
}
