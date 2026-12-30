/**
 * The VIEW of a timeline continuous-motion block: where the camera, the 4D
 * rotor and the w-slice sit at any moment of it, in one place for the Flame
 * and the Surface player, 3D and 4D.
 *
 * Two motions add up. The BASE moves between the keyframes' saved views: it
 * rests on one through that keyframe's hold and eases to the next across
 * the leg between them, on the leg's own blend, so the framing and the
 * system it frames arrive together. The RUNNING motion rides on top for
 * the whole block: the 3D orbit's azimuth, or the 4D tumble composed onto
 * the rotor, from the distance `block-motion.ts` reports. A saved distance,
 * target, tilt, lens, roll and slice are therefore reached exactly; a saved
 * azimuth (3D) or rotor (4D) is reached turned by the motion so far, which
 * is what a motion that never stops or runs backwards means.
 *
 * In 4D the orbit camera has no turntable, so its azimuth glides with the
 * rest of the pose.
 *
 * Every placement is closed-form in (distance, t), so live playback and the
 * offline export land a moment on one view whatever frames came before it.
 * Between glides only the running motion is written: a hand on the camera
 * during a hold keeps the distance, target and tilt it set, and the next
 * glide leaves from there. A hand during a glide takes over from it
 * ({@link BlockView.releaseCamera}, {@link BlockView.releaseFourD}), the
 * running motion going on, as a camera grab does on a classic leg.
 *
 * No Three.js and no clock: the orbit and the 4D view are injected and
 * mutated in place, and the caller passes the times.
 */
import { orbitThetaOffset } from "./block-motion";
import { applyCameraPoseGlide, cameraPoseGlide } from "../view/camera-tween";
import type { CameraPoseGlide } from "../view/camera-tween";
import { lerpFourDPose, tumbleRotor } from "../view/four-d-view";
import type { FourDPose, FourDView } from "../view/four-d-view";
import type { CameraPose, OrbitCamera } from "../view/orbit";
import type { RotorPair } from "../view/rotor4";

/** A keyframe's saved view. A document saved without one half keeps the
 * block's view there. */
export interface SavedBlockView {
  camera?: CameraPose;
  fourD?: FourDPose;
}

/** A 4D block's live view, and its cloud's w-support under a rotor: what
 * turns a saved slice fraction into the world plane it names. */
export interface BlockFourD {
  view: FourDView;
  support: (pair: RotorPair) => number;
}

export class BlockView {
  /** The azimuth under the 3D turntable. */
  private baseTheta: number;
  /** The rotor under the 4D tumble; null in a 3D block. */
  private basePair: RotorPair | null;
  private camera: CameraPoseGlide | null = null;
  /** The 4D glide: between two poses that both name their world plane, to
   * the `saved` one its landing applies verbatim. */
  private pose: { from: FourDPose; to: FourDPose; saved: FourDPose } | null =
    null;

  /** Starts at rest on the view as it stands: the block's entry keyframe's,
   * which the entry leg glided to. `fourD` is null in a 3D block. */
  constructor(
    private readonly orbit: OrbitCamera,
    private readonly fourD: BlockFourD | null,
  ) {
    this.baseTheta = orbit.spherical.theta;
    this.basePair = fourD === null ? null : fourD.view.pose().pair;
  }

  /** The rotor without the tumble, or null in a 3D block. */
  get baseRotor(): RotorPair | null {
    return this.basePair;
  }

  /** Start a leg's glide to the arriving keyframe's saved view. One still
   * in flight (a keyframe held for no time) lands first. */
  glideTo(saved: SavedBlockView): void {
    if (this.camera !== null) {
      const turned = this.orbit.spherical.theta - this.baseTheta;
      this.placeCamera(this.camera, 1);
      if (this.fourD === null) this.orbit.spherical.theta += turned;
    }
    this.camera =
      saved.camera === undefined
        ? null
        : cameraPoseGlide(
            this.orbit,
            saved.camera,
            this.fourD === null ? this.baseTheta : undefined,
          );

    if (this.fourD === null || this.basePair === null) return;
    const { view, support } = this.fourD;
    if (this.pose !== null) {
      const { saved: landed } = this.pose;
      view.applyPose({ ...landed, pair: view.pose().pair });
      this.basePair = landed.pair;
      this.pose = null;
    }
    if (saved.fourD === undefined) return;
    // Both ends name their world plane, so the slice sweeps straight from
    // one saved plane to the other while the rotor under it turns. The
    // anchor Surface measures it from sweeps with it (lerpFourDPose).
    const onPlane = (pose: FourDPose): FourDPose => ({
      ...pose,
      sliceW: pose.sliceW ?? pose.sliceCenter * support(pose.pair),
    });
    this.pose = {
      from: onPlane({ ...view.pose(), pair: this.basePair }),
      to: onPlane(saved.fourD),
      saved: saved.fourD,
    };
  }

  /**
   * Place the view `distance` into the block's motion, with the leg's glide
   * at eased `t` (ignored between glides; 1 lands it). Returns whether a 4D
   * glide landed on this call.
   */
  advance(distance: number, t: number): boolean {
    if (this.camera !== null) {
      this.placeCamera(this.camera, t);
      if (t >= 1) this.camera = null;
    }
    if (this.fourD === null || this.basePair === null) {
      this.orbit.spherical.theta = this.baseTheta + orbitThetaOffset(distance);
      return false;
    }
    const { view } = this.fourD;
    let pose = view.pose();
    let landed = false;
    if (this.pose !== null) {
      landed = t >= 1;
      pose = landed
        ? this.pose.saved
        : lerpFourDPose(this.pose.from, this.pose.to, t);
      this.basePair = pose.pair;
      if (landed) this.pose = null;
    }
    view.applyPose({ ...pose, pair: tumbleRotor(this.basePair, distance) });
    return landed;
  }

  /** A hand on the camera: drop its glide where it is. */
  releaseCamera(): void {
    this.camera = null;
  }

  /** A hand on the rotor or the slice: drop the 4D glide where it is. */
  releaseFourD(): void {
    this.pose = null;
  }

  private placeCamera(glide: CameraPoseGlide, t: number): void {
    applyCameraPoseGlide(this.orbit, glide, t);
    // The 3D turntable's offset goes back on in `advance`.
    if (this.fourD === null) this.baseTheta = this.orbit.spherical.theta;
  }
}
