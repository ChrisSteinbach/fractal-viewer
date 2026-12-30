/** Compose isolated systems and drive the document's transition weights.
 * History and renderer timing belong to the shared transform edit path. */
import type { Transform } from "../fractal/types";
import type { CustomMeshAssetId } from "../fractal/mesh-asset";
import type { pinCustomMeshAssets } from "../fractal/mesh-registry";
import type { CompositionSources } from "./composition-source";
import { encodeScene } from "./persist";
import { toSnapshot } from "./scene-snapshot";
import {
  assertSceneCustomMeshBudget,
  sceneCustomMeshIds,
} from "./scene-mesh-assets";
import {
  appendXaosBlock,
  computeXaosBlockOffset,
  setChaosCell,
  setChaosLeak,
} from "./state-xaos";
import { setTransforms } from "./state-composition";
import type { AppState } from "./state-model";

export interface XaosHandlers {
  onXaosAddBlock(source: string, balanceWeights: boolean): void;
  onXaosCell(from: number, to: number, value: number): void;
  onXaosLeak(
    a: number[],
    b: number[],
    value: number,
    phase: "input" | "commit",
  ): void;
}

export interface XaosEditorDeps extends CompositionSources {
  state(): AppState;
  replace(next: AppState): void;
  pin: typeof pinCustomMeshAssets;
  hydrate(ids: CustomMeshAssetId[]): Promise<void>;
  points(): void;
  applyEdit(change: () => void, effect: "always"): void;
  applyDiscreteTransformEdit(
    change: () => void,
    reuseGeometrySeed: boolean,
  ): void;
  applyTransformInput(
    target: "xaos",
    change: () => void,
    sync: () => void,
  ): void;
  commitTransformEdit(target: "xaos"): void;
  ui: {
    flashToast(text: string): void;
    renderXaosSection(transforms: Transform[]): void;
  };
}

export function createXaosEditor(app: XaosEditorDeps) {
  const { ui } = app;
  let pending: (() => void) | null = null;
  function cancel() {
    const release = pending;
    pending = null;
    release?.();
  }
  function append(incoming: Transform[] | null, balance: boolean) {
    if (!incoming?.length) {
      ui.flashToast(
        "That source could not be read as a system to add — nothing appended.",
      );
      return;
    }
    const state = app.state();
    const offset = computeXaosBlockOffset(state.transforms, incoming);
    const result = appendXaosBlock(state.transforms, incoming, offset, balance);
    if ("refused" in result) {
      ui.flashToast(result.refused);
      return;
    }
    try {
      assertSceneCustomMeshBudget(
        toSnapshot(setTransforms(state, result.transforms)),
      );
    } catch (error) {
      ui.flashToast(
        error instanceof Error
          ? error.message
          : "The combined system exceeds the local mesh limit",
      );
      return;
    }
    app.points();
    // Exiting may have changed the mode and other session state. Carry only
    // the validated transform list across that transition.
    app.applyEdit(
      () => app.replace(setTransforms(app.state(), result.transforms)),
      "always",
    );
  }

  async function addBlock(source: string, balance: boolean): Promise<void> {
    cancel();
    if (!source) {
      ui.flashToast("Choose a system to add first.");
      return;
    }
    if (!source.startsWith("saved:")) {
      append(
        source === "__duplicate" ? app.state().transforms : app.preset(source),
        balance,
      );
      return;
    }
    const snapshot = app.saved(source.slice("saved:".length));
    if (!snapshot) return append(null, balance);
    // Only the incoming maps survive composition. Do not fetch a mesh
    // used solely by the other document's lens, schedule, trap or tiling.
    const ids = sceneCustomMeshIds({
      ...snapshot,
      finalTransform: undefined,
      schedule: undefined,
      shapeTrap: undefined,
      tiling: undefined,
    });
    if (!ids.length) return append(snapshot.transforms, balance);
    const baseline = encodeScene(toSnapshot(app.state()));
    let release: () => void;
    try {
      release = app.pin(ids);
    } catch (error) {
      ui.flashToast(
        `System not appended: ${error instanceof Error ? error.message : "asset cache is busy"}`,
      );
      return;
    }
    // A unique closure identifies this request even when two picks share
    // the same mesh or the cache hands back the same release function.
    const mine = () => release();
    pending = mine;
    try {
      try {
        await app.hydrate(ids);
      } catch (error) {
        if (pending === mine)
          ui.flashToast(
            `System not appended: ${error instanceof Error ? error.message : "local mesh asset failed"}`,
          );
        return;
      }
      if (pending !== mine) return;
      if (encodeScene(toSnapshot(app.state())) !== baseline) {
        ui.flashToast("Scene changed while the saved system was loading");
        return;
      }
      append(snapshot.transforms, balance);
    } finally {
      if (pending === mine) cancel();
    }
  }

  function valid(index: number) {
    return (
      Number.isInteger(index) &&
      index >= 0 &&
      index < app.state().transforms.length
    );
  }
  const handlers: XaosHandlers = {
    onXaosAddBlock: (source, balance) => {
      void addBlock(source, balance);
    },
    onXaosCell: (from, to, value) => {
      if (!valid(from) || !valid(to) || !Number.isFinite(value) || value < 0)
        return;
      app.applyDiscreteTransformEdit(
        () => app.replace(setChaosCell(app.state(), from, to, value)),
        true,
      );
    },
    onXaosLeak: (a, b, value, phase) => {
      if (
        !Number.isFinite(value) ||
        value < 0 ||
        value > 1 ||
        !a.length ||
        !b.length ||
        !a.every(valid) ||
        !b.every(valid) ||
        a.some((index) => b.includes(index))
      )
        return;
      if (phase === "commit") {
        app.commitTransformEdit("xaos");
        ui.renderXaosSection(app.state().transforms);
      } else {
        // Rebuilding here would remove the control under the pointer.
        app.applyTransformInput(
          "xaos",
          () => app.replace(setChaosLeak(app.state(), a, b, value)),
          () => {},
        );
      }
    },
  };
  return { handlers, addBlock };
}
