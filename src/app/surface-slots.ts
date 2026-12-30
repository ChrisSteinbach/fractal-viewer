import { transformColors } from "../fractal/color";
import {
  resolveSurfaceMaterial,
  surfaceMaterialUsesFinish,
  surfaceMaterialUsesOptics,
  surfaceMaterialUsesPattern,
  type SurfaceMaterialSlots,
} from "../fractal/surface-material-wire";
import { sphereInversionMaterialFor } from "../fractal/sphere-inversion";
import type { SphereInversionAuthored } from "../fractal/sphere-inversion";
import {
  sphairahedronFinishFor,
  type SphairahedronAuthored,
} from "../fractal/sphairahedron";
import type { SurfaceNativeCalibration } from "../fractal/surface-pattern";
import type { Transform } from "../fractal/types";
import type { Vec3 } from "../fractal/vec";

/**
 * The two per-slot shading inputs every surface tracer takes alongside its
 * distance estimator: a color per slot for the "By Transform" source, and a
 * palette coordinate per slot for the orbit-trap "Palette" source. Both are
 * pure functions of the document's transforms and the DE's slot list, so
 * `surface-plan.ts` computes them once at session enter and `gpu-bench/`'s surface
 * section — which drives the production `SurfaceComputeRenderer` — shares the
 * exact same keying rather than re-deriving it.
 *
 * One pair serves all three tracers (`surface-material.ts`,
 * `surface-material-4d.ts`, `surface-compute.ts`) and both DE shapes: 3D and
 * 4D slots differ in everything except the one field the coloring reads, so
 * the parameter is the structural {@link SurfaceSlot} rather than either
 * concrete map type. (The escape-time variant takes a single flat color and
 * no slots at all — it has no per-map descent to key on.)
 */

/**
 * The one field of a surface DE's slot that the coloring reads: which input
 * transform this slot inverts. It indexes the DOCUMENT's `transforms` array,
 * NOT the slot list — weight-0 maps contribute no slot, so `baseIndex` can be
 * sparse (`[0, 2]` for a middle map at weight 0) and `maps.length` is the
 * wrong denominator for anything keyed on it. Slots are base maps 1:1 in
 * both dimensions — 4D has no kaleidoscope at all, and 3D sweeps its sectors
 * from scalar uniforms rather than expanding them into slots — so
 * a kaleidoscope copy is shaded by the base map it sweeps around, for free.
 */
export interface SurfaceSlot {
  readonly baseIndex: number;
}

/** The synthetic one-slot wire used by every forward-orbit surface core
 * (escape, bulb and escape4): the first positive-weight transform, falling
 * back to head index 0 for hostile/all-zero input. Color and material callers
 * share this selector so their slot-0 meanings cannot drift. */
export function surfaceForwardSlot(
  transforms: readonly Transform[],
): SurfaceSlot {
  return {
    baseIndex: Math.max(
      0,
      transforms.findIndex((transform) => (transform.weight ?? 1) > 0),
    ),
  };
}

/**
 * Per-slot "By Transform" colors: each slot takes its base map's hue from
 * `color.ts`'s {@link transformColors}, the same palette — keyed on the same
 * authored transform count — that colors the explorer's point cloud and the
 * legend, so a map is the same color in the tracer as in the cloud it was
 * framed from. This palette honors each map's authored
 * {@link Transform.colorIndex} over the even hue spread, exactly like
 * {@link surfaceTrapIndices} below already lets an authored `colorIndex` win
 * over its own derived spread — By Transform and the orbit-trap coordinate
 * now share the same authored-wins rule.
 */
export function surfaceSlotColors(
  transforms: readonly Transform[],
  maps: readonly SurfaceSlot[],
): Vec3[] {
  const palette = transformColors(
    transforms.length,
    transforms.map((t) => t.colorIndex),
  );
  return maps.map((m) => palette[m.baseIndex]);
}

/**
 * Per-slot orbit-trap palette coordinates: where on the gradient each slot
 * pulls a hit's trap color. The tracer weights these down the winning descent
 * chain (top level dominates, decayed per level by the Surface Color "Color
 * speed" slider) and uses the normalized result as the LUT coordinate — but
 * only under the "Palette" color source; every other source ignores them.
 *
 * A map's authored {@link Transform.colorIndex} wins, so the flam3
 * per-xform `color` that already steers the flame and solid renders steers
 * this one too, imported `.flame` files included. Absent — the documented
 * meaning of the optional field — the slot falls back to the even spread over
 * the authored maps that the surface has always used, leaving every existing
 * scene byte-identical.
 *
 * That fallback is written here rather than delegating to `chaos-game-prepare.ts`'s
 * `derivedColorIndex` on purpose: the two agree for every `n > 1` and diverge
 * at `n === 1`, where the flame's convention parks a lone map mid-ramp (`0.5`)
 * and the surface's parks it at the ramp start (`0`). Adopting the flame's
 * would repaint every existing single-map surface scene — and a single map is
 * exactly the fold shape this mode exists for. Authoring a `colorIndex` is now
 * the way to move such a system off slot 0, which is the point of the
 * authored-wins rule.
 *
 * There is deliberately no `colorSpeed` twin. That field is how far a PICK
 * moves the structural color coordinate, and the surface never picks a map —
 * it descends one. The Surface Color panel's own "Color speed" slider is a
 * different quantity entirely (per-descent-level trap decay).
 */
export function surfaceTrapIndices(
  transforms: readonly Transform[],
  maps: readonly SurfaceSlot[],
): number[] {
  const denom = Math.max(1, transforms.length - 1);
  return maps.map(
    (m) => transforms[m.baseIndex].colorIndex ?? m.baseIndex / denom,
  );
}

/**
 * An IFS session's shade slots in the estimator's wire order, 3D or 4D:
 * recursive maps first, then one slot per BASE emitter. Condensation stores
 * symmetry-expanded C0 records, so deduplicate through the explicit
 * shadeIndex rather than treating emitters.length as a palette count. The
 * slot list {@link surfaceSlotColors} and {@link surfaceTrapIndices} key on
 * for every IFS tracer, so a plain `de.maps` undercounts a condensation
 * system by its emitters.
 */
export function ifsShadeSlots(de: {
  maps: readonly SurfaceSlot[];
  condensation?: {
    emitters: readonly { shadeIndex: number; baseIndex: number }[];
  };
}): readonly SurfaceSlot[] {
  const condensation = de.condensation;
  if (!condensation) return de.maps;
  const slots: Array<SurfaceSlot | undefined> = de.maps.map((map) => map);
  for (const emitter of condensation.emitters) {
    slots[emitter.shadeIndex] ??= { baseIndex: emitter.baseIndex };
  }
  // `includes` visits holes, where `some` would skip exactly the gap an
  // emitter assigned past the end leaves.
  if (slots.includes(undefined)) {
    throw new Error("Surface condensation shade slots are not contiguous");
  }
  return slots as SurfaceSlot[];
}

/** A sphere-inversion session's whole per-slot shading wire. */
export interface SphereInversionShadeSlots {
  colors: Vec3[];
  trapIndices: number[];
  materials: SurfaceMaterialSlots | null;
}

/**
 * The sphere-inversion kernels' slot wire: one slot per GENERATION
 * (`sphereInversionGenerationSlots(D) = D + 3`, the hit-info's
 * `firstChoice` range 0..D+2), so "By Transform" wears one hue per word
 * length exactly as the Points sample does — the same `transformColors`
 * spread over the same count, with no authored `colorIndex` to honour
 * because the block has no transforms. Each slot's trap coordinate is its
 * generation over `D + 2`, the value the kernel's own trap reports.
 *
 * MATERIALS RIDE THE SAME ATTRIBUTION: slot `g` wears the block's material
 * for generation `g` (`sphereInversionMaterialFor` — the last authored entry
 * covers every deeper generation, the kernels' own slot clamp), resolved by
 * the transform system's one material resolver. `admitOptics` is the
 * routing answer (`surface-optics-backend.ts`'s sphere-inversion admission):
 * off, an authored glass block is dropped from the wire and the session
 * shades opaque — never a transport over a backend that was not selected.
 * `opticsRadius` is the session's derived optical radius, required when
 * optics is admitted. No authored material returns `null`: the classic
 * kernels, byte-identical shade source.
 */
export function sphereInversionShadeSlots(
  generationSlots: number,
  authored?: SphereInversionAuthored,
  opticsRadius?: number,
  admitOptics = false,
): SphereInversionShadeSlots {
  const colors = transformColors(generationSlots);
  const denom = Math.max(1, generationSlots - 1);
  const trapIndices = Array.from(
    { length: generationSlots },
    (_, generation) => generation / denom,
  );
  let finish = false;
  let optics = false;
  const slots = Array.from({ length: generationSlots }, (_, generation) => {
    const m = authored
      ? sphereInversionMaterialFor(authored, generation)
      : undefined;
    const material = resolveSurfaceMaterial(
      m?.finish,
      undefined,
      admitOptics ? m?.optics : undefined,
      opticsRadius,
    );
    finish ||= surfaceMaterialUsesFinish(material);
    optics ||= surfaceMaterialUsesOptics(material);
    return material;
  });
  const materials: SurfaceMaterialSlots | null = finish
    ? { slots, finish: true, pattern: false, optics }
    : optics
      ? { slots, finish: false, pattern: false, optics: true }
      : null;
  return { colors, trapIndices, materials };
}

/** A sphairahedron session's whole per-slot shading wire. */
export interface SphairahedronShadeSlots {
  colors: Vec3[];
  trapIndices: number[];
  materials: SurfaceMaterialSlots | null;
}

/**
 * The sphairahedron kernels' slot wire: one slot per FACE in the
 * construction's scan order — the hit-info's `firstChoice` is the fold's
 * last-move face, so "By Transform" wears one hue per face exactly as the
 * sphere-inversion route wears one per generation (the same
 * `transformColors` spread, no authored `colorIndex` to honour — the block
 * has no transforms). Each slot's trap coordinate is its face index over
 * faceCount − 1, the kernel trap ramp's own normalization shape.
 *
 * MATERIALS RIDE THE SAME ATTRIBUTION: slot `f` wears the block's finish
 * for face `f` (`sphairahedronFinishFor` — dense, no clamp, an absent entry
 * shades classic), resolved by the transform system's one material
 * resolver with pattern and optics never passed: the family refuses both
 * (the routing matrix), so the wire cannot smuggle them in. No authored
 * finish returns `null`: the classic kernels, byte-identical shade source.
 * The finish-only gate means a face authored at the classic values — or a
 * list of them — still resolves `null` and keeps today's shader bytes.
 */
export function sphairahedronShadeSlots(
  faceCount: number,
  authored?: SphairahedronAuthored,
): SphairahedronShadeSlots {
  const colors = transformColors(faceCount);
  const denom = Math.max(1, faceCount - 1);
  const trapIndices = Array.from(
    { length: faceCount },
    (_, face) => face / denom,
  );
  let finish = false;
  const slots = Array.from({ length: faceCount }, (_, face) => {
    const material = resolveSurfaceMaterial(
      authored ? sphairahedronFinishFor(authored, face) : undefined,
      undefined,
    );
    finish ||= surfaceMaterialUsesFinish(material);
    return material;
  });
  return {
    colors,
    trapIndices,
    materials: finish
      ? { slots, finish: true, pattern: false, optics: false }
      : null,
  };
}

/** Resolve only active slots. A classic surface keeps the original
 * stride-one map buffer. Optics belong to sphere-inversion generations. */
export function surfaceSlotMaterials(
  transforms: readonly Transform[],
  maps: readonly SurfaceSlot[],
  patternCalibration?: SurfaceNativeCalibration,
): SurfaceMaterialSlots | null {
  let finish = false;
  let pattern = false;
  const slots = maps.map((m) => {
    const transform = transforms[m.baseIndex];
    const material = resolveSurfaceMaterial(
      transform.finish,
      transform.surfacePattern,
    );
    finish ||= surfaceMaterialUsesFinish(material);
    pattern ||= surfaceMaterialUsesPattern(material);
    return material;
  });
  if (pattern) {
    if (!patternCalibration) {
      throw new TypeError(
        "patterned surface slots require their built DE's native calibration",
      );
    }
    return { slots, finish, pattern: true, optics: false, patternCalibration };
  }
  return finish ? { slots, finish: true, pattern: false, optics: false } : null;
}

/**
 * The materials a WebGL tracer with room for `cap` slots installs: all of
 * them, or `null` when they do not fit. Longer lists belong to WebGPU
 * sessions (`surface-eligibility.ts` refuses WebGL past the same cap). The
 * WebGL material draws nothing there, so it stays classic.
 */
export function surfaceMaterialsWithin(
  materials: SurfaceMaterialSlots | null,
  cap: number,
): SurfaceMaterialSlots | null {
  return materials !== null && materials.slots.length <= cap ? materials : null;
}
