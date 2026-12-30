/**
 * What a Glass skin is colored by: one definition for the renderer's
 * palette, the legend and the panel, in 3D and 4D. Point subjects color by
 * map, by the shared Points/Solid Height and Radius ramps, or by Surface's
 * orbit sources through Surface's palette. Formula subjects use Surface's
 * color source and tables. See docs/rounded-glass.md.
 */
import { transformColors } from "../look/color";
import { resolveGlass } from "../look/glass-settings";
import type { GlassFamily } from "../glass/glass-formula";
import { resolveShapeTrap } from "../shape/shape-trap";
import { resolveSphairahedron } from "../shape/sphairahedron";
import {
  resolveSphereInversion,
  sphereInversionGenerationSlots,
} from "../shape/sphere-inversion";
import type { Vec3 } from "../shape/vec";
import { surfaceColorLUTFor } from "./control-spec-color";
import type { AppState } from "./state-model";
import type { SurfaceColorSource } from "../surface/surface-params";
import {
  sphairahedronShadeSlots,
  sphereInversionShadeSlots,
  surfaceForwardSlot,
  surfaceSlotColors,
} from "../distance/surface-slots";

/** One label per slot: a map, a sphairahedron face or a sphere-inversion
 * generation. A forward formula has a single slot, its first weighted map. */
export interface GlassSlotColoring {
  kind: "slots";
  slots: "transform" | "face" | "generation";
  colors: Vec3[];
}

/** Labels quantize a coordinate into a 256-entry table. Height and Radius
 * use the shared ramp; the orbit sources use Surface's palette. */
export interface GlassLutColoring {
  kind: "lut";
  source: Exclude<SurfaceColorSource, "transform">;
  lut: Float32Array;
}

export type GlassColoring = GlassSlotColoring | GlassLutColoring;

/** The shape trap a formula fill evaluates: escape chains and the bulb
 * with an authored trap. Every other subject colors it By Transform. */
export function glassShapeTrap(state: AppState, family: GlassFamily) {
  const forward =
    family === "escape" || family === "escape4" || family === "bulb";
  return forward && state.shapeTrap ? resolveShapeTrap(state.shapeTrap) : null;
}

/** The Surface color source a formula fill actually evaluates. */
export function glassFormulaColorSource(
  state: AppState,
  family: GlassFamily,
): SurfaceColorSource {
  const source = state.surface.colorSource;
  return source === "shapeTrap" && !glassShapeTrap(state, family)
    ? "transform"
    : source;
}

function lutColoring(
  source: GlassLutColoring["source"],
  lut: Float32Array | null,
): GlassLutColoring {
  if (!lut) throw new Error(`Missing Glass color table for ${source}`);
  return { kind: "lut", source, lut };
}

export function glassFormulaColoring(
  state: AppState,
  family: GlassFamily,
): GlassColoring {
  const source = glassFormulaColorSource(state, family);
  if (source !== "transform") {
    return lutColoring(source, surfaceColorLUTFor(state, source));
  }
  if (family === "sphaira" || family === "sphaira4") {
    const res =
      state.sphairahedron && resolveSphairahedron(state.sphairahedron);
    if (!res?.ok) throw new Error("Invalid sphairahedron construction.");
    const { colors } = sphairahedronShadeSlots(
      res.construction.foldFaces.length,
    );
    return { kind: "slots", slots: "face", colors };
  }
  if (family === "sphereInv" || family === "sphereInv4") {
    const res =
      state.sphereInversion && resolveSphereInversion(state.sphereInversion);
    if (!res?.ok) throw new Error("Invalid sphere inversion construction.");
    const { colors } = sphereInversionShadeSlots(
      sphereInversionGenerationSlots(res.construction.depth),
    );
    return { kind: "slots", slots: "generation", colors };
  }
  return {
    kind: "slots",
    slots: "transform",
    colors: surfaceSlotColors(state.transforms, [
      surfaceForwardSlot(state.transforms),
    ]),
  };
}

export function glassPointColoring(state: AppState): GlassColoring {
  const source = resolveGlass(state.glass).colorSource;
  if (source === "transform") {
    const colors = transformColors(
      state.transforms.length,
      state.transforms.map((map) => map.colorIndex),
    );
    return { kind: "slots", slots: "transform", colors };
  }
  // Height and Radius are the Points/Solid ramps; the orbit sources sample
  // Surface's palette. Surface's table builder already says which is which.
  return lutColoring(source, surfaceColorLUTFor(state, source));
}

/** The palette a label indexes. */
export function glassColoringPalette(coloring: GlassColoring): Vec3[] {
  if (coloring.kind === "slots") return coloring.colors;
  const { lut } = coloring;
  return Array.from({ length: lut.length / 3 }, (_, i) => [
    lut[i * 3],
    lut[i * 3 + 1],
    lut[i * 3 + 2],
  ]);
}
