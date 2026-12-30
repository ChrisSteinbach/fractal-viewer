/** Symmetry and space tiling including the optional clipping shape. */
import type { SymmetryPlane } from "../fractal/types";
import {
  LATTICE_CELL_SCALE_DEFAULT,
  LATTICE_CELL_SCALE_MAX,
  LATTICE_CELL_SCALE_MIN,
} from "./constants";
import {
  BUNDLED_TILING_CLIP_SHAPES,
  bundledShapeEntry,
  bundledShapeForShape,
  type BundledShapeKind,
} from "./bundled-shapes";
import { isLatticeTilingSpec, TILING_GROUPS } from "../fractal/tiling";
import { clamp } from "../fractal/vec";
import { PARAM } from "./state-params";
import { setTiling } from "./state-subjects";
import { systemIsNonFlat } from "./state-view";
import {
  setSymmetryPlane,
  setSymmetryOrder,
  setSymmetryTwist,
} from "./state-composition";
import type { AppState } from "./state-model";
import {
  type ControlEffect,
  type SelectControlSpec,
  type ScalarControlSpec,
  numericControl,
} from "./control-spec-core";

/** Symmetry's panel-IA record (`docs/panel-ia.md`): Scene / Look; consumed by
 * Points, Flame, Solid and Surface in both dimensions; document lifetime;
 * Points regeneration under auto-update, Flame/Solid accumulation restart
 * within their fixed session dimension, and next-entry Surface with an
 * immediate eligibility refresh. A dimensionality-changing edit is authored
 * now but requires Points regeneration before render re-entry. Shared by
 * order, plane and twist. */
const symmetryEffect: ControlEffect = (state, fx, previous) => {
  fx.regenerateIfAutoUpdate();
  // The kaleidoscope moves the Surface gate: a w-plane or a twist makes
  // the document 4D, and any order above 1 closes the Mandelbulb arm —
  // and this pipeline deliberately never runs a full refreshUi, so the
  // button would otherwise go stale until the next unrelated edit.
  fx.refreshSurfaceEligibility();
  // Render workers snapshot their dimension at entry. A symmetry edit that
  // crosses 3D <-> 4D therefore cannot be represented by setSymmetry: a 3D
  // worker would deliberately fall back to identity, while an immediate full
  // restart would still snapshot the old, not-yet-regenerated Points view.
  // Keep the existing frame intact and let the adjacent panel hint direct the
  // user through Points regeneration before re-entry. Same-dimension edits
  // retain the cheap live accumulation restart below. The capability check
  // also catches every later edit after that first crossing: current and
  // previous documents then agree with each other, but not with the worker
  // dimension still on screen.
  if (systemIsNonFlat(state) !== systemIsNonFlat(previous)) return;
  if (!fx.activeRendererAcceptsSymmetryEdit()) return;
  // Symmetry changes the canonical content and its fitted clip/bound even
  // though tiling remains available. Refresh Solid's material-side plan.
  if (state.renderMode === "solid") fx.syncSolidTiling();
  const command = {
    type: "setSymmetry",
    order: state.symmetry.order,
    plane: state.symmetry.plane,
    // Only a 4D session can express a twist, but the command shape is
    // one wire — a 3D session simply prepares w-free copies from it.
    twist: state.symmetry.twist ?? 0,
  } as const;
  fx.postFlame(command);
  fx.postVoxel(command);
};

/** Space tiling's panel-IA record (`docs/panel-ia.md`): Scene / Look;
 * consumed by Points, Flame, Solid and Surface in the matching dimension;
 * document
 * lifetime. Points follows the existing Auto-update/manual-Regenerate
 * contract; Flame restarts its in-worker accumulation while preserving the
 * frozen view and fallback state; Surface restarts with its inspection view
 * preserved. Flat Solid updates its material live; 4D Solid replaces its
 * worker because images are baked into density. Eligibility refresh is
 * immediate because group dimension and lattice Balloon are refusals. The
 * generated Flame backdrop is invalidated like an authored edit too — a
 * tiled scene must not keep the untiled echo behind Points — via trackAutoBackground,
 * which fires even when Points' Auto-update is off (the pane shows the
 * stale cloud while the replacement backdrop renders). */
const tilingEffect: ControlEffect = (state, fx) => {
  fx.regenerateIfAutoUpdate();
  fx.refreshSurfaceEligibility();
  if (state.renderMode === "flame") fx.restartFlameTilingRender();
  if (state.renderMode === "surface") fx.restartSurfaceRender();
  if (state.renderMode === "solid") fx.applySolidTilingEdit();
  fx.trackAutoBackground();
};

/** The lattice scale is live inside Surface but changes which bounded raw
 * images Points and Flame contain. Points follows Auto-update, Flame restarts
 * from its source seed, Surface rewrites its params word without re-entry,
 * flat Solid re-folds per frame, 4D Solid replaces its baked worker, and the
 * generated Flame backdrop re-renders (trackAutoBackground). */
const tilingScaleEffect: ControlEffect = (state, fx) => {
  fx.regenerateIfAutoUpdate();
  if (state.renderMode === "flame") fx.restartFlameTilingRender();
  if (
    state.renderMode === "surface" &&
    state.tiling &&
    isLatticeTilingSpec(state.tiling)
  ) {
    fx.setSurfaceLatticeScale(state.tiling.cellScale);
  }
  if (state.renderMode === "solid") fx.applySolidTilingEdit();
  fx.trackAutoBackground();
};

/** Display the optional clip by canonical catalog identity. An imported
 * analytic ShapeSpec that is not a bundled choice stays on the authored
 * sentinel and is never rewritten merely by synchronizing the panel. A
 * MESH-backed bundled shape (the catalog entries the tiling clip select
 * does not offer) also reads as authored: it is preserved in the document
 * but is not a selectable panel choice. */
export function tilingClipSelectValue(
  state: AppState,
): "" | BundledShapeKind | "authored" {
  const clip = state.tiling ? state.tiling.clip : undefined;
  if (!clip) return "";
  const entry = bundledShapeForShape(clip);
  if (!entry) return "authored";
  return BUNDLED_TILING_CLIP_SHAPES.some(
    (offered) => offered.kind === entry.kind,
  )
    ? entry.kind
    : "authored";
}

export const COMPOSITION_CONTROLS: readonly ScalarControlSpec[] = [
  // ——— Symmetry (live in BOTH views: the 4D chaos game has a post-rotation
  // stage of its own, and a w-plane or nonzero twist makes the system itself
  // 4D, so no authored kaleidoscope is ever inert) ———
  {
    kind: "range",
    id: "symmetryOrderSlider",
    label: {
      id: "symmetryOrderLabel",
      text: (s) => `${s.symmetry.order}-fold`,
    },
    numeric: numericControl(
      "Symmetry order",
      PARAM.symmetryOrder.min,
      PARAM.symmetryOrder.max,
      1,
      (s) => s.symmetry.order,
      setSymmetryOrder,
    ),
    read: (s) => String(s.symmetry.order),
    apply: (s, raw) => setSymmetryOrder(s, Number(raw)),
    effect: symmetryEffect,
  },
  {
    // The plane the kaleidoscope turns in (renamed from the axis it turned
    // about) — all six coordinate planes; picking a w-plane is one of the
    // few edits that flips systemIsNonFlat without touching a transform
    // (`affine4.ts`'s `symmetryIsNonFlat`).
    kind: "select",
    id: "symmetryPlane",
    read: (s) => s.symmetry.plane,
    apply: (s, raw) => setSymmetryPlane(s, raw as SymmetryPlane),
    effect: symmetryEffect,
  },
  {
    // The kaleidoscope's twist: the second angle of a 4D double rotation,
    // in whole sectors — 0 is a simple rotation, anything else makes the
    // system 4D like a w-plane does. The slider's range is the STATIC `[0,
    // MAX_SYMMETRY_ORDER - 1]` span; `setSymmetryTwist` is the single
    // INTERACTIVE clamp (down to the CURRENT order's last distinct value,
    // `order - 1`); a loaded document meets the same `[0, order)` policy
    // in `persist.ts`'s decoder — the mirror of `order`'s own decode-time
    // clamp — so out-of-range values never reach state from either door.
    kind: "range",
    id: "symmetryTwistSlider",
    label: {
      id: "symmetryTwistLabel",
      text: (s) => String(s.symmetry.twist ?? 0),
    },
    numeric: numericControl(
      "Symmetry twist",
      PARAM.symmetryTwist.min,
      PARAM.symmetryTwist.max,
      1,
      (s) => s.symmetry.twist ?? 0,
      setSymmetryTwist,
    ),
    read: (s) => String(s.symmetry.twist ?? 0),
    apply: (s, raw) => setSymmetryTwist(s, Number(raw)),
    effect: symmetryEffect,
  },
  // ——— Space tiling: authored Scene geometry, not a Surface renderer
  // preference. The arm chooser picks the finite reflection vocabulary or
  // the mirrored lattice; the chamber comes from the group and the optional
  // ShapeSpec clip below only NARROWS the content (both arms).
  // Points and Flame consume the bounded image plan; Solid folds its material
  // (3D) or bakes pre-projection images (4D); Surface keeps its query-fold
  // implementation. ———
  {
    kind: "checkbox",
    id: "tilingEnabledCheckbox",
    read: (s) => s.tiling !== undefined,
    apply: (s, checked) =>
      checked
        ? s.tiling
          ? s
          : setTiling(s, { group: systemIsNonFlat(s) ? "a4" : "a3" })
        : setTiling(s, null),
    effect: tilingEffect,
  },
  {
    // The arm chooser: the finite reflection groups or the mirrored
    // lattice. The block's discriminator IS the kind, so converting in
    // either direction preserves the shared clip and loses only the other
    // arm's parameter (the group or the cell scale — the a3/a4 default
    // mirrors the checkbox's own on-default).
    kind: "select",
    id: "tilingKind",
    read: (s) =>
      s.tiling && isLatticeTilingSpec(s.tiling) ? "lattice" : "reflection",
    apply: (s, raw) => {
      if (!s.tiling) return s;
      const lattice = isLatticeTilingSpec(s.tiling);
      if (raw === "lattice" && lattice) return s;
      if (raw === "reflection" && !lattice) return s;
      if (raw === "lattice") {
        return setTiling(s, {
          kind: "lattice",
          cellScale: LATTICE_CELL_SCALE_DEFAULT,
          ...(s.tiling.clip ? { clip: s.tiling.clip } : {}),
        });
      }
      if (raw === "reflection") {
        if (!isLatticeTilingSpec(s.tiling)) return s;
        const { kind: _kind, cellScale: _scale, ...finite } = s.tiling;
        return setTiling(s, {
          group: systemIsNonFlat(s) ? "a4" : "a3",
          ...(finite.clip ? { clip: finite.clip } : {}),
        });
      }
      return s;
    },
    effect: tilingEffect,
  },
  {
    kind: "select",
    id: "tilingGroup",
    read: (s) =>
      s.tiling && !isLatticeTilingSpec(s.tiling)
        ? s.tiling.group
        : systemIsNonFlat(s)
          ? "a4"
          : "a3",
    apply: (s, raw) => {
      if (!s.tiling || isLatticeTilingSpec(s.tiling)) return s;
      const group = TILING_GROUPS.find((candidate) => candidate === raw);
      return group ? setTiling(s, { ...s.tiling, group }) : s;
    },
    effect: tilingEffect,
  },
  {
    // The mirrored lattice's one authored parameter: h = cellScale * R,
    // where R is the estimator's certified radius. Surface consumes it live
    // through the GLSL uniform / WGSL params tail; Points must regenerate
    // because the bounded raw image carrier changes with h.
    kind: "range",
    id: "tilingCellScaleSlider",
    label: {
      id: "tilingCellScaleLabel",
      text: (s) => {
        const cellScale =
          s.tiling && isLatticeTilingSpec(s.tiling)
            ? s.tiling.cellScale
            : LATTICE_CELL_SCALE_DEFAULT;
        return `${cellScale.toFixed(2)}×`;
      },
    },
    numeric: numericControl(
      "Lattice cell scale",
      LATTICE_CELL_SCALE_MIN,
      LATTICE_CELL_SCALE_MAX,
      0.05,
      (s) =>
        s.tiling && isLatticeTilingSpec(s.tiling)
          ? s.tiling.cellScale
          : LATTICE_CELL_SCALE_DEFAULT,
      (s, value) => {
        if (!s.tiling || !isLatticeTilingSpec(s.tiling)) return s;
        return setTiling(s, {
          ...s.tiling,
          cellScale: clamp(
            value,
            LATTICE_CELL_SCALE_MIN,
            LATTICE_CELL_SCALE_MAX,
          ),
        });
      },
      { precision: 2 },
    ),
    read: (s) =>
      String(
        s.tiling && isLatticeTilingSpec(s.tiling)
          ? s.tiling.cellScale
          : LATTICE_CELL_SCALE_DEFAULT,
      ),
    apply: (s, raw) => {
      if (!s.tiling || !isLatticeTilingSpec(s.tiling)) return s;
      const value = clamp(
        Number(raw),
        LATTICE_CELL_SCALE_MIN,
        LATTICE_CELL_SCALE_MAX,
      );
      if (!Number.isFinite(value)) return s;
      return setTiling(s, { ...s.tiling, cellScale: value });
    },
    effect: tilingScaleEffect,
  },
];

export const TILING_CLIP: SelectControlSpec = {
  kind: "select",
  id: "tilingClip",
  read: tilingClipSelectValue,
  apply: (s, raw) => {
    if (!s.tiling || raw === "authored") return s;
    if (raw === "") {
      const { clip: _clip, ...withoutClip } = s.tiling;
      return setTiling(s, withoutClip);
    }
    const clip = bundledShapeEntry(raw)?.shape;
    return clip ? setTiling(s, { ...s.tiling, clip }) : s;
  },
  effect: tilingEffect,
};
