/** Surface condensation and shape trap geometry, placement and color. */
import type { ShapeTrapMode } from "../fractal/types";
import { DEFAULT_SHAPE_TRAP_THRESHOLD } from "../fractal/shape-trap";
import {
  authoredShapeComposerDraft,
  defaultAuthoredShape,
} from "./authored-shape";
import {
  bundledShapeEntry,
  bundledTrapForShape,
  type BundledTrapKind,
} from "./bundled-shapes";
import { setCondensationDepthBand } from "./state-composition";
import { setShapeTrap, updateShapeTrap } from "./state-subjects";
import type { AppState } from "./state-model";
import {
  type ControlEffect,
  type ScalarControlSpec,
  numericControl,
} from "./control-spec-core";

/** The trap's live-half push (scale/position/threshold/fade): rewrite the
 * scene's stored block — uniforms on the GLSL arm, the next frame spec on
 * compute — with no recompile (the shared Balloon radius's cheap path). */
const shapeTrapLiveEffect: ControlEffect = (state, fx) => {
  fx.scene.surface.setSurfaceShapeTrap(state.shapeTrap ?? null);
};

/** Patch one component of the trap's position through the block's one
 * normalization domain (state-subjects.ts's updateShapeTrap). */
function updateShapeTrapPosition(
  state: AppState,
  axis: 0 | 1 | 2,
  value: number,
): AppState {
  if (!state.shapeTrap) return state;
  const position: [number, number, number] = [
    state.shapeTrap.position?.[0] ?? 0,
    state.shapeTrap.position?.[1] ?? 0,
    state.shapeTrap.position?.[2] ?? 0,
  ];
  position[axis] = value;
  return updateShapeTrap(state, { position });
}

/** One of the trap's rotation angles as the panel shows it, in degrees. */
function shapeTrapRotationDeg(state: AppState, axis: 0 | 1 | 2): number {
  return ((state.shapeTrap?.rotation?.[axis] ?? 0) * 180) / Math.PI;
}

/** The rotation twin of {@link updateShapeTrapPosition}: degrees in, the
 * document's radians out. */
function updateShapeTrapRotation(
  state: AppState,
  axis: 0 | 1 | 2,
  degrees: number,
): AppState {
  if (!state.shapeTrap) return state;
  const rotation: [number, number, number] = [
    state.shapeTrap.rotation?.[0] ?? 0,
    state.shapeTrap.rotation?.[1] ?? 0,
    state.shapeTrap.rotation?.[2] ?? 0,
  ];
  rotation[axis] = (degrees * Math.PI) / 180;
  return updateShapeTrap(state, { rotation });
}

/** A trap rotation row. Three decimals of a degree, finer than the transform
 * editor's two: the wire keeps 4 decimals of a radian, and Fold Chain Gear's
 * -0.15 rad has no 2-decimal degree that saves as itself. */
function shapeTrapRotationControl(
  axis: 0 | 1 | 2,
  name: "X" | "Y" | "Z",
): ScalarControlSpec {
  return {
    kind: "range",
    id: `surfaceTrapRot${name}Slider`,
    label: {
      id: `surfaceTrapRot${name}Label`,
      text: (s) => `${Number(shapeTrapRotationDeg(s, axis).toFixed(1))}°`,
    },
    numeric: numericControl(
      `Shape trap rotation ${name}`,
      -180,
      180,
      1,
      (s) => shapeTrapRotationDeg(s, axis),
      (s, value) => updateShapeTrapRotation(s, axis, value),
      { precision: 3 },
    ),
    read: (s) => String(shapeTrapRotationDeg(s, axis)),
    apply: (s, raw) => updateShapeTrapRotation(s, axis, Number(raw)),
    effect: shapeTrapLiveEffect,
  };
}

/**
 * The trap shape select's display value — which built-in the document's
 * block IS, by deep spec equality ("" without a block, the hidden
 * "(authored)" sentinel for anything else). Exported for `ui.ts`'s row
 * gating and the spec tests.
 */
export function shapeTrapSelectValue(
  state: AppState,
): "" | BundledTrapKind | "custom" | "authored" {
  const trap = state.shapeTrap;
  if (!trap) return "";
  return (
    bundledTrapForShape(trap.shape)?.kind ??
    (authoredShapeComposerDraft(trap.shape, "trap") ? "custom" : "authored")
  );
}

export function condensationBandMode(
  state: AppState,
): "all" | "root" | "custom" {
  const band = state.condensationDepthBand;
  if (!band) return "all";
  return band.minDepth === undefined && band.maxDepth === 0 ? "root" : "custom";
}

/** Normalization omits a zero first level inside a present custom band. */
function condensationFirstLevel(state: AppState): number {
  return state.condensationDepthBand
    ? (state.condensationDepthBand.minDepth ?? 0)
    : 1;
}

/** Display mode for trap geometry's inclusive post-link level band. The
 * all-level default is absent on the normalized wire; 0..0 is the root-only
 * shortcut; every other finite pair uses the endpoint controls. */
export function shapeTrapGeometryBandMode(
  state: AppState,
): "all" | "root" | "custom" {
  const trap = state.shapeTrap;
  if (!trap?.geometry) return "all";
  if (
    trap.geometryLevelMin === undefined &&
    trap.geometryLevelMax === undefined
  ) {
    return "all";
  }
  return (trap.geometryLevelMin ?? 0) === 0 && trap.geometryLevelMax === 0
    ? "root"
    : "custom";
}

export const SURFACE_SHAPE_CONTROLS: readonly ScalarControlSpec[] = [
  {
    // Condensation geometry is a Surface-only interpretation of emitter
    // documents. The preset's default is every word depth (absent on the
    // wire); root-only is the useful one-scale shortcut, and Custom exposes
    // the inclusive endpoints. Renderer family, document lifetime, 3D/4D
    // inverse Surface consumer; changes restart the frozen DE/session.
    // main.ts refuses edits that exclude an emitter-only scene's root before
    // changing the document. See docs/panel-ia.md.
    kind: "select",
    id: "surfaceCondensationBandMode",
    read: (s) => condensationBandMode(s),
    apply: (s, raw) =>
      raw === "all"
        ? setCondensationDepthBand(s, null)
        : raw === "root"
          ? setCondensationDepthBand(s, { maxDepth: 0 })
          : setCondensationDepthBand(
              s,
              s.condensationDepthBand?.maxDepth === 0
                ? { minDepth: 1, maxDepth: 1 }
                : (s.condensationDepthBand ?? {
                    minDepth: 1,
                    maxDepth: 1,
                  }),
            ),
    effect: (_s, fx) => {
      fx.refreshSurfaceEligibility();
      fx.restartSurfaceRender();
    },
  },
  {
    kind: "range",
    id: "surfaceCondensationMinSlider",
    label: {
      id: "surfaceCondensationMinLabel",
      text: (s) => String(condensationFirstLevel(s)),
    },
    numeric: numericControl(
      "First shape-copy level",
      0,
      24,
      1,
      condensationFirstLevel,
      (s, value) =>
        setCondensationDepthBand(s, {
          ...(s.condensationDepthBand ?? { maxDepth: 1 }),
          minDepth: value,
        }),
    ),
    read: (s) => String(condensationFirstLevel(s)),
    apply: (s, raw) =>
      setCondensationDepthBand(s, {
        ...(s.condensationDepthBand ?? { maxDepth: 1 }),
        minDepth: Number(raw),
      }),
    effect: (_s, fx) => {
      fx.refreshSurfaceEligibility();
      fx.restartSurfaceRender();
    },
  },
  {
    kind: "range",
    id: "surfaceCondensationMaxSlider",
    label: {
      id: "surfaceCondensationMaxLabel",
      text: (s) => String(s.condensationDepthBand?.maxDepth ?? 1),
    },
    numeric: numericControl(
      "Last shape-copy level",
      0,
      24,
      1,
      (s) => s.condensationDepthBand?.maxDepth ?? 1,
      (s, value) =>
        setCondensationDepthBand(s, {
          ...(s.condensationDepthBand ?? { minDepth: 1 }),
          maxDepth: value,
        }),
    ),
    read: (s) => String(s.condensationDepthBand?.maxDepth ?? 1),
    apply: (s, raw) =>
      setCondensationDepthBand(s, {
        ...(s.condensationDepthBand ?? { minDepth: 1 }),
        maxDepth: Number(raw),
      }),
    effect: (_s, fx) => {
      fx.refreshSurfaceEligibility();
      fx.restartSurfaceRender();
    },
  },
  {
    // The shape trap's SHAPE — the built-ins by name, "" = no trap (the
    // classic-removal value: the block leaves the document outright). A
    // block whose spec matches no built-in — a preset's authored pose, a
    // shared link — reads as the hidden "(authored)" sentinel, and
    // re-picking it is a no-op so a sync can never destroy an authored
    // spec. VARIANT-LEVEL: the shape bakes into both engines' programs
    // (surfaceFragmentFor's splice, the kernels' codegen), so the effect
    // re-enters the session, the shared Balloon checkbox's discipline.
    kind: "select",
    id: "surfaceTrapShape",
    read: (s) => shapeTrapSelectValue(s),
    apply: (s, raw) => {
      if (raw === "authored") return s;
      const bundled = bundledShapeEntry(raw);
      const shape =
        raw === "custom"
          ? defaultAuthoredShape()
          : bundled?.trap
            ? bundled.shape
            : null;
      return setShapeTrap(s, shape ? { ...s.shapeTrap, shape } : null);
    },
    effect: (s, fx) => {
      fx.scene.surface.setSurfaceShapeTrap(s.shapeTrap ?? null);
      fx.restartSurfaceRender();
    },
  },
  {
    // Geometry is a second use of the SAME posed shape. Shape and enable flag
    // select the compiled march term; WGSL also bakes the inclusive band,
    // while GLSL uploads it. Pose stays live on both paths, and every topology
    // edit restarts the session. Routing eligibility changes with the flag:
    // only conformal fold chains can use the distance union.
    kind: "checkbox",
    id: "surfaceTrapGeometryCheckbox",
    read: (s) => s.shapeTrap?.geometry === true,
    apply: (s, checked) =>
      s.shapeTrap ? setShapeTrap(s, { ...s.shapeTrap, geometry: checked }) : s,
    effect: (s, fx) => {
      fx.scene.surface.setSurfaceShapeTrap(s.shapeTrap ?? null);
      fx.refreshSurfaceEligibility();
      fx.restartSurfaceRender();
    },
  },
  {
    kind: "select",
    id: "surfaceTrapGeometryBandMode",
    read: (s) => shapeTrapGeometryBandMode(s),
    apply: (s, raw) => {
      if (!s.shapeTrap) return s;
      return raw === "all"
        ? setShapeTrap(s, {
            ...s.shapeTrap,
            geometry: true,
            geometryLevelMin: undefined,
            geometryLevelMax: undefined,
          })
        : raw === "root"
          ? setShapeTrap(s, {
              ...s.shapeTrap,
              geometry: true,
              geometryLevelMin: 0,
              geometryLevelMax: 0,
            })
          : setShapeTrap(s, {
              ...s.shapeTrap,
              geometry: true,
              ...(shapeTrapGeometryBandMode(s) === "root" ||
              (s.shapeTrap.geometryLevelMin === undefined &&
                s.shapeTrap.geometryLevelMax === undefined)
                ? { geometryLevelMin: 1, geometryLevelMax: 1 }
                : {}),
            });
    },
    effect: (s, fx) => {
      fx.scene.surface.setSurfaceShapeTrap(s.shapeTrap ?? null);
      fx.restartSurfaceRender();
    },
  },
  {
    kind: "range",
    id: "surfaceTrapGeometryMinSlider",
    label: {
      id: "surfaceTrapGeometryMinLabel",
      text: (s) => String(s.shapeTrap?.geometryLevelMin ?? 1),
    },
    numeric: numericControl(
      "First trap geometry level",
      0,
      24,
      1,
      (s) => s.shapeTrap?.geometryLevelMin ?? 1,
      (s, value) =>
        s.shapeTrap
          ? setShapeTrap(s, {
              ...s.shapeTrap,
              geometry: true,
              geometryLevelMin: value,
              geometryLevelMax: s.shapeTrap.geometryLevelMax ?? 1,
            })
          : s,
    ),
    read: (s) => String(s.shapeTrap?.geometryLevelMin ?? 1),
    apply: (s, raw) =>
      s.shapeTrap
        ? setShapeTrap(s, {
            ...s.shapeTrap,
            geometry: true,
            geometryLevelMin: Number(raw),
            geometryLevelMax: s.shapeTrap.geometryLevelMax ?? 1,
          })
        : s,
    effect: (s, fx) => {
      fx.scene.surface.setSurfaceShapeTrap(s.shapeTrap ?? null);
      fx.restartSurfaceRender();
    },
  },
  {
    kind: "range",
    id: "surfaceTrapGeometryMaxSlider",
    label: {
      id: "surfaceTrapGeometryMaxLabel",
      text: (s) => String(s.shapeTrap?.geometryLevelMax ?? 1),
    },
    numeric: numericControl(
      "Last trap geometry level",
      0,
      24,
      1,
      (s) => s.shapeTrap?.geometryLevelMax ?? 1,
      (s, value) =>
        s.shapeTrap
          ? setShapeTrap(s, {
              ...s.shapeTrap,
              geometry: true,
              geometryLevelMin: s.shapeTrap.geometryLevelMin ?? 1,
              geometryLevelMax: value,
            })
          : s,
    ),
    read: (s) => String(s.shapeTrap?.geometryLevelMax ?? 1),
    apply: (s, raw) =>
      s.shapeTrap
        ? setShapeTrap(s, {
            ...s.shapeTrap,
            geometry: true,
            geometryLevelMin: s.shapeTrap.geometryLevelMin ?? 1,
            geometryLevelMax: Number(raw),
          })
        : s,
    effect: (s, fx) => {
      fx.scene.surface.setSurfaceShapeTrap(s.shapeTrap ?? null);
      fx.restartSurfaceRender();
    },
  },
  {
    // The trap's live pose half: scale/position/threshold/fade rewrite
    // uniforms (GLSL) or ride the next frame spec (compute) with no
    // recompile — the shared Balloon radius's cheap path.
    kind: "range",
    id: "surfaceTrapScaleSlider",
    label: {
      id: "surfaceTrapScaleLabel",
      text: (s) => `${(s.shapeTrap?.scale ?? 1).toFixed(2)}×`,
    },
    numeric: numericControl(
      "Shape trap size",
      0.1,
      3,
      0.05,
      (s) => s.shapeTrap?.scale ?? 1,
      (s, value) => updateShapeTrap(s, { scale: value }),
    ),
    read: (s) => String(s.shapeTrap?.scale ?? 1),
    apply: (s, raw) => updateShapeTrap(s, { scale: Number(raw) }),
    effect: shapeTrapLiveEffect,
  },
  {
    kind: "range",
    id: "surfaceTrapXSlider",
    label: {
      id: "surfaceTrapXLabel",
      text: (s) => (s.shapeTrap?.position?.[0] ?? 0).toFixed(2),
    },
    numeric: numericControl(
      "Shape trap X",
      -3,
      3,
      0.05,
      (s) => s.shapeTrap?.position?.[0] ?? 0,
      (s, value) => updateShapeTrapPosition(s, 0, value),
    ),
    read: (s) => String(s.shapeTrap?.position?.[0] ?? 0),
    apply: (s, raw) => updateShapeTrapPosition(s, 0, Number(raw)),
    effect: shapeTrapLiveEffect,
  },
  {
    kind: "range",
    id: "surfaceTrapYSlider",
    label: {
      id: "surfaceTrapYLabel",
      text: (s) => (s.shapeTrap?.position?.[1] ?? 0).toFixed(2),
    },
    numeric: numericControl(
      "Shape trap Y",
      -3,
      3,
      0.05,
      (s) => s.shapeTrap?.position?.[1] ?? 0,
      (s, value) => updateShapeTrapPosition(s, 1, value),
    ),
    read: (s) => String(s.shapeTrap?.position?.[1] ?? 0),
    apply: (s, raw) => updateShapeTrapPosition(s, 1, Number(raw)),
    effect: shapeTrapLiveEffect,
  },
  {
    kind: "range",
    id: "surfaceTrapZSlider",
    label: {
      id: "surfaceTrapZLabel",
      text: (s) => (s.shapeTrap?.position?.[2] ?? 0).toFixed(2),
    },
    numeric: numericControl(
      "Shape trap Z",
      -3,
      3,
      0.05,
      (s) => s.shapeTrap?.position?.[2] ?? 0,
      (s, value) => updateShapeTrapPosition(s, 2, value),
    ),
    read: (s) => String(s.shapeTrap?.position?.[2] ?? 0),
    apply: (s, raw) => updateShapeTrapPosition(s, 2, Number(raw)),
    effect: shapeTrapLiveEffect,
  },
  shapeTrapRotationControl(0, "X"),
  shapeTrapRotationControl(1, "Y"),
  shapeTrapRotationControl(2, "Z"),
  {
    // Min vs first-crossing. On the wire it is a live flag, but the mode
    // re-enters the session by decision (the create-time treatment the
    // shape gets), so the two-mode split never depends on which engine's
    // uniform push happened to land first.
    kind: "select",
    id: "surfaceTrapMode",
    read: (s) => (s.shapeTrap?.mode === "threshold" ? "threshold" : "min"),
    apply: (s, raw) => updateShapeTrap(s, { mode: raw as ShapeTrapMode }),
    effect: (s, fx) => {
      fx.scene.surface.setSurfaceShapeTrap(s.shapeTrap ?? null);
      fx.restartSurfaceRender();
    },
  },
  {
    kind: "range",
    id: "surfaceTrapThresholdSlider",
    label: {
      id: "surfaceTrapThresholdLabel",
      text: (s) =>
        `${Math.round((s.shapeTrap?.threshold ?? DEFAULT_SHAPE_TRAP_THRESHOLD) * 100)}%`,
    },
    numeric: numericControl(
      "Shape trap crossing bar",
      0.02,
      1,
      0.01,
      (s) => s.shapeTrap?.threshold ?? DEFAULT_SHAPE_TRAP_THRESHOLD,
      (s, value) => updateShapeTrap(s, { threshold: value }),
    ),
    read: (s) => String(s.shapeTrap?.threshold ?? DEFAULT_SHAPE_TRAP_THRESHOLD),
    apply: (s, raw) => updateShapeTrap(s, { threshold: Number(raw) }),
    effect: shapeTrapLiveEffect,
  },
  {
    kind: "range",
    id: "surfaceTrapFadeSlider",
    label: {
      id: "surfaceTrapFadeLabel",
      text: (s) => `${Math.round((s.shapeTrap?.fade ?? 0) * 100)}%`,
    },
    numeric: numericControl(
      "Shape trap fade",
      0,
      0.3,
      0.01,
      (s) => s.shapeTrap?.fade ?? 0,
      (s, value) => updateShapeTrap(s, { fade: value }),
    ),
    read: (s) => String(s.shapeTrap?.fade ?? 0),
    apply: (s, raw) => updateShapeTrap(s, { fade: Number(raw) }),
    effect: shapeTrapLiveEffect,
  },
];
