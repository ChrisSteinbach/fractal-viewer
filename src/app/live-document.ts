/**
 * The document as it stands on screen: the scene, and the view it is being
 * looked at with.
 */
import { cloudIsNonFlat } from "./cloud-request";
import type { FourDPose } from "../view/four-d-view";
import type { CameraPose } from "../view/orbit";
import type { ViewPose } from "./history";
import type { PendingLoadHints } from "./load-hints";
import { toSnapshot } from "./scene-snapshot";
import type { SceneSnapshot } from "./scene-snapshot";
import type { AppState } from "./state-model";

export interface LiveDocumentDeps {
  state: () => AppState;
  // Built after this is, so asked for.
  cameraPose: () => CameraPose;
  cloudIs4D: () => boolean;
  fourDPose: () => FourDPose;
  loadHints: () => Pick<
    PendingLoadHints,
    "framesOnLanding" | "poseForDocument"
  >;
}

export function createLiveDocument(deps: LiveDocumentDeps) {
  /**
   * The live view framing — the orbit camera plus, while the displayed
   * system is non-flat, the 4D rotor/slice pose. The ONE definition of "how
   * this scene is being looked at right now", shared by the persisted
   * document ({@link currentDocument}, whose `camera`/`fourD` fields this
   * deliberately mirrors) and the out-of-band capture onto each
   * undo-history entry (the EditSession `pose` dep). While the document's
   * cloud is on its way, both halves are the document's, not the outgoing
   * picture's: no camera if the landing will frame it, and a flat one has no
   * 4D half.
   */
  function viewPose(): ViewPose {
    const hints = deps.loadHints();
    return {
      camera: hints.framesOnLanding ? undefined : deps.cameraPose(),
      fourD: cloudIsNonFlat(deps.state())
        ? hints.poseForDocument(deps.cloudIs4D() ? deps.fourDPose() : undefined)
        : undefined,
    };
  }

  /**
   * The full persistable document: the scene ({@link toSnapshot}) plus the
   * live view framing ({@link viewPose}: the camera pose and the 4D view
   * pose), so a saved/shared scene (and, crucially, a timeline keyframe,
   * which freezes this exact document) reproduces its tumble orientation
   * and w-slice, not just its 3D framing. Used for the autosave/hash, the
   * collection, share links, and timeline keyframes. Undo-history snapshots
   * deliberately stay camera-less AND pose-less (see
   * SceneSnapshot.camera's/ fourD's docs) — that's why their snapshot does
   * NOT use this; history carries the same framing OUT OF BAND instead.
   */
  function currentDocument(): SceneSnapshot {
    return { ...toSnapshot(deps.state()), ...viewPose() };
  }

  return { viewPose, currentDocument };
}
