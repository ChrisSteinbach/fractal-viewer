/**
 * The panel's output buttons: Save PNG, the screen recording, the motion clip
 * and its settings, the flam3 file, and the running export's Cancel, Stop and
 * Deliver now.
 */
import { encodeFlameFile } from "./flame-file-export";
import { sceneHasCustomMeshes } from "./scene-mesh-assets";
import type { SceneSnapshot } from "./scene-snapshot";
import { flameNotesSuffix } from "./scene-library";
import type { Ui } from "./ui";
import type { UiHandlers } from "./ui-handlers";

export interface ExportHandlersDeps {
  document: () => SceneSnapshot;
  /** The canvas's width over its height. */
  aspect: () => number;
  ui: Pick<Ui, "flashToast" | "setMotionClipDuration" | "setMotionClipFps">;
  download: (blob: Blob, fileName: string) => void;
  now: () => number;
  still: { save(): Promise<unknown> };
  recorder: { toggle(): void };
  motionClip: {
    seconds: number;
    rate: number;
    giveWay(): Promise<unknown>;
    toggle(): Promise<unknown>;
  };
  clipNotes: { refresh(): void };
  clips: { stop(): void };
  exportProgress: { requestCancel(): void; requestDeliverEarly(): void };
}

export function createExportHandlers(deps: ExportHandlersDeps) {
  const { ui, motionClip, clipNotes, exportProgress } = deps;
  return {
    onSavePng: () => void deps.still.save(),
    onRecordVideoToggle: () => {
      // That clip may be of another size, and the recorder films one size only.
      void motionClip.giveWay().then(() => deps.recorder.toggle());
    },
    onRecordMotionToggle: () => void motionClip.toggle(),
    onMotionClipDurationInput: (seconds) => {
      motionClip.seconds = seconds;
      ui.setMotionClipDuration(seconds);
      clipNotes.refresh();
    },
    onMotionClipFpsInput: (rate) => {
      motionClip.rate = rate;
      ui.setMotionClipFps(motionClip.rate);
      clipNotes.refresh();
    },
    // flam3/Apophysis interop: the system's XY shadow as a .flame file
    // (flame-file-export.ts; docs/flame-interop.md). Projection compromises — 3D/4D
    // structure, x/y-axis kaleidoscopes — surface exactly like the import
    // path's notes: a toast suffix + the console list.
    onSaveFlameFile: () => {
      const document = deps.document();
      if (sceneHasCustomMeshes(document)) {
        ui.flashToast(
          "Local mesh scenes cannot be exported as portable .flame files",
        );
        return;
      }
      const stamp = deps.now();
      // The canvas aspect sizes the header's frame, so the flam3 crop is the
      // one on screen (the camera itself rides the document).
      const { xml, warnings } = encodeFlameFile(
        document,
        `fractal-${stamp}`,
        deps.aspect(),
      );
      deps.download(
        new Blob([xml], { type: "application/xml" }),
        `fractal-${stamp}.flame`,
      );
      ui.flashToast(`Flame file saved${flameNotesSuffix("export", warnings)}`);
    },
    onExportCancel: () => exportProgress.requestCancel(),
    onClipExportStop: () => deps.clips.stop(),
    onExportDeliverEarly: () => exportProgress.requestDeliverEarly(),
  } satisfies Partial<UiHandlers>;
}
