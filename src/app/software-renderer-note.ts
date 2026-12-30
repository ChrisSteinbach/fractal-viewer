/**
 * The panel's warning that rendering runs on the CPU. ONE warning element,
 * two possible facts: the browser's WebGL renderer (device-level and
 * permanent, so it wins) and the live Surface compute session's adapter
 * (session-scoped; its row token also carries "(software)").
 */
import {
  isSoftwareRendererLabel,
  softwareWarningText,
} from "../browser/render-backend";
import type { Ui } from "./ui";

export interface SoftwareRendererNoteDeps {
  ui: Pick<Ui, "setSoftwareRendererNote">;
  /** The WebGL renderer string, read once: it is stable for the context. */
  webglLabel: string | null;
  /** The live Surface compute renderer. Not asked before the first
   * {@link update}: it does not exist while the app starts. */
  compute: () => { software: boolean; adapterLabel?: string | null } | null;
}

export function createSoftwareRendererNote(deps: SoftwareRendererNoteDeps) {
  const { ui, webglLabel } = deps;
  const software =
    webglLabel !== null && isSoftwareRendererLabel(webglLabel) === true;

  function showWebgl(): void {
    ui.setSoftwareRendererNote(
      softwareWarningText("webgl", webglLabel ?? "unknown renderer"),
    );
  }

  return {
    webgl: { label: webglLabel, software },
    /** Say so as the app starts. A browser that silently blocklisted the GPU
     * ran every mode on SwiftShader for a day with nothing on screen saying
     * so. */
    announce(): void {
      if (!software) return;
      console.warn(`WebGL renderer is a software rasterizer: ${webglLabel}`);
      showWebgl();
    },
    /** Recompose the warning: at every compute create and teardown. */
    update(): void {
      if (software) return showWebgl();
      const compute = deps.compute();
      ui.setSoftwareRendererNote(
        compute?.software
          ? softwareWarningText(
              "webgpu",
              compute.adapterLabel ?? "fallback adapter",
            )
          : null,
      );
    },
  };
}
