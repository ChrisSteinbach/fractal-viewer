/**
 * The one shared balloon as each renderer is told of it: the Flame render's
 * second splat and its gradient, and the gradient the other renderers draw it
 * with. All read one state decision.
 */
import { symmetryIsNonFlat } from "../fractal/affine4";
import { buildBalloonFromBall } from "../fractal/balloon";
import { DEFAULT_FLAME_BALLOON_ECHO_WEIGHT } from "../fractal/flame";
import type { FlameBalloonEcho } from "../fractal/flame";
import { buildPaletteLUT } from "../fractal/palette";
import { resolvePointTilingSession } from "../fractal/point-tiling-session";
import { isLatticeTilingSpec } from "../fractal/tiling";
import { hexToRgb01 } from "../fractal/color";
import type { FractalScene } from "./scene";
import { resolveBalloonPalette } from "./state-look";
import type { AppState } from "./state-model";

export interface BalloonSnapshotDeps {
  state: () => AppState;
  scene: Pick<FractalScene, "flameBalloon" | "setBalloonPalette">;
  cloudIs4D: () => boolean;
}

export function createBalloonSnapshots(deps: BalloonSnapshotDeps) {
  const { scene } = deps;

  /**
   * The Flame payload. The sphere is the one the Points echo inverts through,
   * while the shared document supplies radius and tint. `undefined` for off or
   * missing geometry preserves the accumulator's original one-splat path.
   */
  function echo(): FlameBalloonEcho | undefined {
    const state = deps.state();
    if (!state.balloonEcho) return undefined;
    let balloon = scene.flameBalloon(state.balloonRadius);
    if (!balloon && state.tiling && !isLatticeTilingSpec(state.tiling)) {
      // A held empty Points result has no sampled ball, but a current finite
      // Flame source can still be nonempty. Resolve its certified ball using
      // the same retained entry dimension/symmetry as the worker, so the echo
      // payload keeps the authored radius/tint across that empty-cloud gap.
      const fourD = deps.cloudIs4D();
      const symmetry =
        !fourD && symmetryIsNonFlat(state.symmetry)
          ? { order: 1, plane: state.symmetry.plane }
          : state.symmetry;
      const resolution = resolvePointTilingSession(
        state.transforms,
        state.finalTransform ?? null,
        symmetry,
        state.schedule ?? null,
        state.tiling,
        true,
        fourD,
      );
      if (resolution.status === "active") {
        balloon = buildBalloonFromBall(
          { center: [0, 0, 0], radius: resolution.originVisibleRadius },
          state.balloonRadius,
        );
      }
    }
    if (!balloon) return undefined;
    return {
      balloon,
      tint: hexToRgb01(state.balloonTint),
      tintStrength: state.balloonTintStrength,
      weight: DEFAULT_FLAME_BALLOON_ECHO_WEIGHT,
    };
  }

  /** The balloon's own gradient for the Flame render, while it is on. */
  function palette() {
    const state = deps.state();
    return state.balloonEcho
      ? (resolveBalloonPalette(state) ?? undefined)
      : undefined;
  }

  /** Resolve and push that gradient to the Points, Solid and Surface scene
   * renderers. Null is explicit inherit. */
  function syncPalette(): void {
    const palette = resolveBalloonPalette(deps.state());
    scene.setBalloonPalette(palette ? buildPaletteLUT(palette) : null);
  }

  return { echo, palette, syncPalette };
}
