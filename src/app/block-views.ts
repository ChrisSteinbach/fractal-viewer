/**
 * A block's view (block-view.ts) put on screen, for the Flame and the Surface
 * player alike: the camera with its zoom readout, and in 4D the turn and the
 * slice.
 */
import { BlockView, type SavedBlockView } from "./block-view";
import type { CameraTween } from "../view/camera-tween";
import type { FourDTween, FourDView } from "../view/four-d-view";
import type { OrbitCamera } from "../view/orbit";
import { rotorMatrix } from "../view/rotor4";
import type { FractalScene } from "./scene";

export interface BlockViewsDeps {
  readonly orbit: OrbitCamera;
  readonly fourDView: FourDView;
  readonly scene: Pick<
    FractalScene,
    "applyCamera" | "fourDWSupport" | "setRot4"
  >;
  /** The glides of the legs outside a block. */
  readonly cameraTween: Pick<CameraTween, "cancel">;
  readonly fourDTween: Pick<FourDTween, "cancel">;
  /** The lens has moved. */
  readonly onZoom: () => void;
  /** A leg's 4D glide has arrived. */
  readonly onFourDArrived: () => void;
}

export class BlockViews {
  /** Whether the view may lie on a slice that the cloud does not reach. The
   * cloud is the one of the block's first keyframe, until another lands. */
  sliceOutgrewCloud = false;

  constructor(private readonly app: BlockViewsDeps) {}

  /** The view of a block that starts now, at rest where its first keyframe has
   * left it. */
  create(fourD: boolean): BlockView {
    const { fourDView, orbit, scene } = this.app;
    return new BlockView(
      orbit,
      fourD
        ? {
            view: fourDView,
            support: (pair) => scene.fourDWSupport(rotorMatrix(pair)),
          }
        : null,
    );
  }

  /** A leg starts: the view eases to the saved one, and any other glide gives
   * way to it. */
  glide(view: BlockView, saved: SavedBlockView): void {
    this.app.cameraTween.cancel();
    this.app.fourDTween.cancel();
    view.glideTo(saved);
    if (view.baseRotor !== null) this.sliceOutgrewCloud = true;
  }

  /** Put the view where it is `distance` into the block's motion, eased `t` of
   * the way through its leg. A saved slice is a fraction of the cloud, which is
   * read without the tumble, so it means the same all the time that this runs. */
  advance(view: BlockView, distance: number, t: number): void {
    const { orbit, scene } = this.app;
    const { fov, infiniteZoom } = orbit;
    const arrived = view.advance(distance, t);
    if (orbit.fov !== fov || orbit.infiniteZoom !== infiniteZoom)
      this.app.onZoom();
    if (view.baseRotor !== null) scene.setRot4(rotorMatrix(view.baseRotor));
    scene.applyCamera(orbit);
    if (arrived) this.app.onFourDArrived();
  }
}
