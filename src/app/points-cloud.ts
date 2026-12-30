/** The one displayed cloud. Its dimension, support and bounds change together
 * on arrival. The live document can move ahead while a worker is busy or
 * Auto-update is off. Palette and replay changes recolor the landed sample. */
import {
  buildColors,
  buildColors4,
  fourDColorNeedsAttribute,
  W_SIDE_PALETTES,
} from "../look/color";
import { resolvePalette } from "../look/palette";
import { isLatticeTilingSpec } from "../shape/tiling";
import type { Bounds } from "../shape/types";
import { fourDFramingBounds } from "../view/camera-tween";
import {
  cloudColorSlots,
  type CloudResult,
  type CloudRequest,
} from "../points/cloud-worker-core";
import { cloudShapeEdited } from "./transform-edit-effects";
import type { Ui } from "./ui";
import type { FractalScene } from "./scene";
import type { AppState } from "./state-model";

interface PointsCloudDeps {
  state(): AppState;
  ui: Pick<Ui, "setPointCount" | "updateLabels">;
  scene: Pick<FractalScene, "setColors" | "setFourDColorSource">;
  byTransform(): boolean;
}

// Document fields are immutable. Changes to live color inputs are handled
// separately. The echo changes placement only under a lattice.
function matchesDocument(request: CloudRequest, state: AppState) {
  return (
    request.transforms === state.transforms &&
    request.finalTransform === (state.finalTransform ?? null) &&
    request.schedule === (state.schedule ?? null) &&
    request.symmetry === state.symmetry &&
    (request.depthLift ?? null) === (state.depthLift ?? null) &&
    (request.sphereInversion ?? null) === (state.sphereInversion ?? null) &&
    (request.mengerTwist ?? null) === (state.mengerTwist ?? null) &&
    (request.sphairahedron ?? null) === (state.sphairahedron ?? null) &&
    (request.tiling ?? null) === (state.tiling ?? null) &&
    (!(state.tiling && isLatticeTilingSpec(state.tiling)) ||
      (request.balloonEcho ?? false) === state.balloonEcho) &&
    request.numPoints === state.numPoints
  );
}

export function createPointsCloud(app: PointsCloudDeps) {
  const { ui, scene } = app;
  let current: { request: CloudRequest; result: CloudResult } | null = null;
  let matchesAuthored = true;
  function flat() {
    return current && !current.result.fourD ? current.result : null;
  }
  function projected() {
    return current?.result.fourD ? current.result : null;
  }

  function markLandedPointCloudStale() {
    if (!matchesAuthored) return;
    matchesAuthored = false;
    const result = current?.result;
    if (result) ui.setPointCount(result.count, result.pointTiling, false);
    ui.updateLabels(app.state());
  }

  function land(request: CloudRequest, result: CloudResult) {
    const wasNonFlat = current?.result.fourD ?? false;
    const reshaped =
      current !== null && cloudShapeEdited(current.request, request);
    const pointTilingDisclosureWasStale = !matchesAuthored;
    current = { request, result };
    matchesAuthored = matchesDocument(request, app.state());
    return { wasNonFlat, reshaped, pointTilingDisclosureWasStale };
  }

  function refreshStaleColors(request: CloudRequest) {
    const state = app.state();
    if (
      request.colorMode !== state.colorMode ||
      request.colorGamma !== state.colorGamma ||
      request.rampPalette !==
        resolvePalette(state.rampPaletteId, state.customPalette) ||
      request.positionAxisColors !== state.positionAxisColors
    )
      recolor();
  }
  // Rebuild only the color buffer over the cached cloud and push it to the
  // scene. Leaves positions (and thus the RNG) untouched, so switching color
  // mode recolors the same shape instantly. No-op before the first generation.
  function recolor(): void {
    // In 4D the point color is owned by the 4D shader path (see
    // applyFourDColor below), not colorMode's CPU buffer.
    const lastResult = flat();
    const state = app.state();
    if (!lastResult) return;
    const colors = buildColors(
      lastResult,
      cloudColorSlots(lastResult, state.transforms),
      // The replay showcase presents by-transform coloring without ever
      // writing the document — folded here, the one place the displayed 3D
      // mode is derived.
      app.byTransform() ? "transform" : state.colorMode,
      state.colorGamma,
      resolvePalette(state.rampPaletteId, state.customPalette),
      state.positionAxisColors,
      lastResult.canonicalColorSource,
    );
    scene.setColors(colors);
  }

  // Point the 4D shader's color at the current fourDColor mode's source — the
  // w-depth modes are pure shader work (a side-color uniform pair from
  // W_SIDE_PALETTES), while the baked modes build a view-rotation-independent
  // per-point attribute from the cached 4D result — the 4D sibling of
  // recolor(), and like it never re-runs the chaos game. No-op before the
  // first 4D generation.
  function applyFourDColor(): void {
    const fourDResult = projected();
    const state = app.state();
    if (!fourDResult) return;
    // The replay showcase's by-transform override — the 4D sibling of
    // recolor()'s fold, same display-only rationale.
    const mode = app.byTransform() ? "transform" : state.fourDColor;
    if (fourDColorNeedsAttribute(mode)) {
      scene.setFourDColorSource({
        // Height/Radius follow the shared ramp palette and contrast;
        // Position follows the shared contrast and Axis Colors. Modes without
        // those inputs ignore them.
        colors: buildColors4(
          fourDResult,
          cloudColorSlots(fourDResult, state.transforms).length,
          mode,
          resolvePalette(state.rampPaletteId, state.customPalette),
          cloudColorSlots(fourDResult, state.transforms).map(
            (t) => t.colorIndex,
          ),
          state.colorGamma,
          state.positionAxisColors,
          fourDResult.canonicalColorSource,
        ),
      });
    } else {
      scene.setFourDColorSource({ sides: W_SIDE_PALETTES[mode] });
    }
  }

  // The bounds a camera fit of the current view should frame: the 4D branch
  // synthesizes a rotation-invariant box (fourDFramingBounds — the framing
  // radius is a distance-from-pivot quantile, so one framing holds at every
  // tumble angle); the 3D branch is the latest run's trimmed-quantile box.
  // Both are the result's outlier-robust frame fields, NOT the raw
  // min/max bounds — a nonlinear variation's sparse flung points used to
  // inflate those until the attractor fit several times too small. Null
  // until a run exists.
  function attractorFramingBounds(): Bounds | null {
    const result = current?.result;
    return result?.fourD
      ? fourDFramingBounds(result.pivot, result.frameRadius)
      : (result?.frameBounds ?? null);
  }

  return {
    land,
    markLandedPointCloudStale,
    refreshStaleColors,
    recolor,
    applyFourDColor,
    attractorFramingBounds,
    get matchesAuthored() {
      return matchesAuthored;
    },
    get support() {
      return current?.request ?? null;
    },
    get fourD() {
      return current?.result.fourD ?? false;
    },
    get flat() {
      return flat();
    },
    get projected() {
      return projected();
    },
  };
}
