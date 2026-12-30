/** Points sampling and display, view preferences and the session capture scale. */
import {
  PARAM,
  POINT_COUNT_DETENTS,
  nearestLogDetentIndex,
} from "./state-params";
import {
  setAdaptiveResolution,
  setAutoUpdate,
  setExportScale,
  setMorphDetail,
  setShowGuides,
} from "./state-view";
import { setGlowBrightness } from "./state-look";
import { setNumPoints, setPointSize } from "./state-renderers";
import type { ExportScale } from "./state-model";
import type { MorphDetail } from "../remix/morph-budget";
import {
  detentValue,
  type SelectControlSpec,
  type ScalarControlSpec,
  numericControl,
} from "./control-spec-core";

export const POINTS_CONTROLS: readonly ScalarControlSpec[] = [
  // ——— Explorer: appearance ———
  {
    kind: "range",
    id: "numPointsSlider",
    label: { id: "numPointsLabel", text: (s) => s.numPoints.toLocaleString() },
    numeric: numericControl(
      "Point count",
      PARAM.numPoints.min,
      PARAM.numPoints.max,
      1,
      (s) => s.numPoints,
      setNumPoints,
      {
        rangeToNumber: (raw) => detentValue(String(raw), POINT_COUNT_DETENTS),
        numberToRange: (value) =>
          nearestLogDetentIndex(value, POINT_COUNT_DETENTS),
      },
    ),
    read: (s) =>
      String(nearestLogDetentIndex(s.numPoints, POINT_COUNT_DETENTS)),
    apply: (s, raw) => setNumPoints(s, detentValue(raw, POINT_COUNT_DETENTS)),
    // No live effect: regenerating on every "input" tick during the drag
    // would run a full chaos game per tick. Deferred to release instead
    // — see `commit`.
    commit: (s, fx) => fx.regenerateIfAutoUpdate(),
  },
  {
    // Morph detail: point density for a system morph's intermediate clouds
    // — see morph-budget.ts's MORPH_DETAILS for the vocabulary and morph-budget.ts
    // for the semantics. Session preference like autoUpdate (never enters
    // the scene document). No effect: the next morph intermediate's request
    // reads the settled state (main.ts's cloudParams).
    kind: "select",
    id: "morphDetail",
    persisted: false,
    read: (s) => s.morphDetail,
    apply: (s, raw) => setMorphDetail(s, raw as MorphDetail),
  },
  {
    kind: "range",
    id: "pointSizeSlider",
    label: { id: "pointSizeLabel", text: (s) => `${s.pointSize.toFixed(2)}×` },
    numeric: numericControl(
      "Point size",
      PARAM.pointSize.min,
      PARAM.pointSize.max,
      0.05,
      (s) => s.pointSize,
      setPointSize,
    ),
    read: (s) => String(s.pointSize),
    apply: (s, raw) => setPointSize(s, Number(raw)),
    effect: (s, fx) => fx.scene.setPointSize(s.pointSize),
  },
  {
    // The glow-brightness slider — a manual multiplier on top of the glow
    // render's per-frame auto-exposure. Only shown while `renderStyle ===
    // "glow"` (see ui.ts's glowBrightnessRow gating). No effect needed:
    // frame-loop.ts reads state.glowBrightness as a multiplier
    // every frame.
    kind: "range",
    id: "glowBrightnessSlider",
    label: {
      id: "glowBrightnessLabel",
      text: (s) => `${s.glowBrightness.toFixed(2)}×`,
    },
    numeric: numericControl(
      "Glow brightness",
      PARAM.glowBrightness.min,
      PARAM.glowBrightness.max,
      0.05,
      (s) => s.glowBrightness,
      setGlowBrightness,
    ),
    read: (s) => String(s.glowBrightness),
    apply: (s, raw) => setGlowBrightness(s, Number(raw)),
  },
];

export const VIEW_CONTROLS: readonly ScalarControlSpec[] = [
  {
    kind: "checkbox",
    id: "showGuides",
    read: (s) => s.showGuides,
    apply: (s, checked) => setShowGuides(s, checked),
    effect: (s, fx) => fx.scene.setGuidesVisible(s.showGuides),
  },
  {
    // Session preference: autoUpdate never enters the encoded scene document
    // (persist.ts keeps it from `base` on restore), so flipping it is not an
    // undoable/saved edit.
    kind: "checkbox",
    id: "autoUpdate",
    persisted: false,
    read: (s) => s.autoUpdate,
    apply: (s, checked) => setAutoUpdate(s, checked),
    effect: (s, fx) => {
      if (s.autoUpdate) fx.resumePointAutoUpdate();
    },
  },
  {
    // The adaptive-resolution governor's opt-out: like autoUpdate, a
    // session-only preference describing THIS device's headroom, not the
    // scene, so it never enters the encoded document. No effect: each frame
    // asks for it (resolution-governor.ts's AdaptiveResolution) — there is
    // nothing to forward or re-render here.
    kind: "checkbox",
    id: "adaptiveResolutionCheckbox",
    persisted: false,
    read: (s) => s.adaptiveResolution,
    apply: (s, checked) => setAdaptiveResolution(s, checked),
  },
];

// ——— Export ———
export const EXPORT_SCALE: SelectControlSpec = {
  // Save-PNG export size: a session preference like autoUpdate /
  // adaptiveResolution (never enters the scene document — and for flame it
  // sets the LIVE render's cost, which a shared link must not carry to
  // another machine). Points/solid read it at capture time (main.ts's
  // onSavePng), so no effect there; an ACTIVE flame render accumulates at
  // the export size and must re-accumulate at the new one — its
  // histogram/shared-frame dims are fixed at start, like the solid grid —
  // hence the restart on a real change, mirroring solidResolutionSlider.
  kind: "select",
  id: "exportScale",
  persisted: false,
  read: (s) => String(s.exportScale),
  apply: (s, raw) => setExportScale(s, Number(raw) as ExportScale),
  effect: (s, fx, previous) => {
    if (s.renderMode === "flame" && s.exportScale !== previous.exportScale) {
      fx.restartFlameRender();
    }
    fx.refreshClipNotes();
  },
};
