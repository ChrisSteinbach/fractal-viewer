/**
 * The 3D variant assembler: which arm combinations are legal, the tiling
 * and lighting transforms and the baked shape splices, then the size rule.
 * The 4D tracer assembles through it too, passing its own source.
 */
import {
  type ResolvedTiling,
  isResolvedLatticeTiling,
} from "../fractal/tiling";
import { SURFACE_FRAGMENT } from "./surface-material-fragment";
import {
  SURFACE_GLSL_STRIP_BYTES,
  glslFloatLit,
  resolveVariantArms,
  stripGlslSource,
} from "./surface-material-preprocess";
import type { ShapeSpec } from "../fractal/types";
import { shapeMeshIds, shapeSdfSource } from "../fractal/shapes";
import {
  condensationShapeDispatch,
  shapeMeshSdfGlsl,
} from "./surface-material-shape-source";
import { meshSdfAtlasShaderIndex } from "../fractal/mesh-sdf-atlas-cache";
import { shapeTrapInvNorm } from "../fractal/shape-trap";
import { withSurfaceLightingGlsl } from "./surface-lighting-material";
import { withTilingGlsl } from "./surface-material-tiling-glsl";

/**
 * Resolve the variant arms and return the raw composed source, before the
 * strip decision — the quantity {@link SURFACE_GLSL_STRIP_BYTES} is
 * compared against, and therefore the number the "measure before adding
 * the next paragraph" rule is about.
 *
 * Exported so that rule is executable rather than requiring a throwaway
 * copy of this module with `export` added to its privates, which is what
 * every previous measurement of these sizes actually did.
 * {@link buildSurfaceFragment} is the precedent for exporting a build for
 * tests.
 *
 * Both refusals — plane+balloon (no horizon inside the shell) and
 * escape+bulb (both would define surfaceDE twice) — live here rather than
 * in {@link surfaceFragmentFor}, so the two entry points cannot disagree
 * about which variant pairs are legal. `finish` refuses NOTHING: the
 * per-map finish arm replaces only the shading site's lighting lines and
 * composes with the forward-orbit arms, the lens, the balloon and the floor.
 */
export function surfaceFragmentResolvedFor(
  escape: number,
  lens: number,
  balloon = 0,
  plane = 0,
  bulb = 0,
  finish = 0,
  pattern = 0,
  // `trap` sits AFTER `source`, unlike every earlier arm flag: the 4D
  // wrapper (surface-material-4d.ts) passes its own source positionally
  // at this slot, and the trap can never reach that dimension anyway
  // (escape4 has no fragment mirror).
  source: string = SURFACE_FRAGMENT,
  trap: ShapeSpec | null = null,
  condensation: readonly ShapeSpec[] | null = null,
  condensation4 = false,
  trapGeometry = 0,
  schedule = 0,
  chaos = 0,
  tiling: ResolvedTiling | null = null,
  post = 0,
  lighting = 0,
  // The sphere-inversion seed orbit's arm, appended last so every
  // positional caller keeps its meaning.
  sphereInversion = 0,
  // The finite 4D tiling arm's slab-composition gate, appended last so
  // every positional caller keeps its meaning: true emits the composed
  // wall split beside the tiled estimator (the 4D affine descent's
  // segment exactness), false keeps the guard form and every existing
  // source byte-identical. Only the 4D tracer's own setters pass it.
  slabCapable = false,
  // The Menger carve's arm, appended last so every positional caller
  // keeps its meaning (the sphereInversion flag's own reason).
  menger = 0,
  // The sphairahedron fold's arm, appended last so every positional
  // caller keeps its meaning (the menger flag's own reason).
  sphaira = 0,
  // The root-visibility gate, appended last so every positional caller
  // keeps its meaning: 1 when some map or emitter is at opacity 0. Off
  // resolves byte-identically.
  hidden = 0,
): string {
  if (hidden !== 0) {
    // Only the inverse-map descents have a top-level piece to hide.
    const clashes = [
      escape !== 0 && "SURFACE_ESCAPE",
      bulb !== 0 && "SURFACE_BULB",
      menger !== 0 && "SURFACE_MENGER",
      sphaira !== 0 && "SURFACE_SPHAIRA",
      sphereInversion !== 0 && "SURFACE_SPHERE_INVERSION",
    ].filter((clash): clash is string => clash !== false);
    if (clashes.length > 0) {
      throw new RangeError(
        `SURFACE_HIDDEN cannot compile with ${clashes.join(", ")}`,
      );
    }
  }
  if (sphereInversion !== 0) {
    // The arm replaces the descent bodies wholesale (the escape/bulb
    // precedent) and has no wrapper, trap or tiling composition; the
    // WGSL core refuses the same set. Ground plane, finish and lighting
    // compose.
    const clashes = [
      escape !== 0 && "SURFACE_ESCAPE",
      bulb !== 0 && "SURFACE_BULB",
      lens !== 0 && "SURFACE_FOLD_LENS",
      balloon !== 0 && "SURFACE_BALLOON",
      pattern !== 0 && "SURFACE_PATTERN",
      trap !== null && "SURFACE_SHAPE_TRAP",
      condensation !== null && "SURFACE_CONDENSATION",
      condensation4 && "the 4D source",
      schedule !== 0 && "SURFACE_SCHEDULE",
      chaos !== 0 && "SURFACE_CHAOS",
      post !== 0 && "SURFACE_POST",
      tiling !== null && "SURFACE_TILING",
    ].filter((clash): clash is string => clash !== false);
    if (clashes.length > 0) {
      throw new RangeError(
        `SURFACE_SPHERE_INVERSION cannot compile with ${clashes.join(", ")}`,
      );
    }
  }
  if (menger !== 0) {
    // The carve arm replaces the descent bodies wholesale (the
    // escape/bulb precedent — it sits beside them in the alternatives
    // chain, so any of these flags on would resolve the menger's text
    // away or leave the session expecting machinery the arm deleted).
    // The WGSL menger core refuses the same set.
    const clashes = [
      escape !== 0 && "SURFACE_ESCAPE",
      bulb !== 0 && "SURFACE_BULB",
      lens !== 0 && "SURFACE_FOLD_LENS",
      balloon !== 0 && "SURFACE_BALLOON",
      trap !== null && "SURFACE_SHAPE_TRAP",
      condensation !== null && "SURFACE_CONDENSATION",
      schedule !== 0 && "SURFACE_SCHEDULE",
      chaos !== 0 && "SURFACE_CHAOS",
      post !== 0 && "SURFACE_POST",
      tiling !== null && "SURFACE_TILING",
    ].filter((clash): clash is string => clash !== false);
    if (clashes.length > 0) {
      throw new RangeError(
        `SURFACE_MENGER cannot compile with ${clashes.join(", ")}`,
      );
    }
  }
  if (sphaira !== 0) {
    // The fold arm replaces the descent bodies wholesale (the
    // escape/bulb/menger precedent — it sits beside them in the
    // alternatives chain, so any of these flags on would resolve the
    // sphaira's text away or leave the session expecting machinery the
    // arm deleted). The WGSL sphaira core refuses the same set.
    const clashes = [
      escape !== 0 && "SURFACE_ESCAPE",
      bulb !== 0 && "SURFACE_BULB",
      menger !== 0 && "SURFACE_MENGER",
      lens !== 0 && "SURFACE_FOLD_LENS",
      balloon !== 0 && "SURFACE_BALLOON",
      trap !== null && "SURFACE_SHAPE_TRAP",
      condensation !== null && "SURFACE_CONDENSATION",
      schedule !== 0 && "SURFACE_SCHEDULE",
      chaos !== 0 && "SURFACE_CHAOS",
      post !== 0 && "SURFACE_POST",
      tiling !== null && "SURFACE_TILING",
    ].filter((clash): clash is string => clash !== false);
    if (clashes.length > 0) {
      throw new RangeError(
        `SURFACE_SPHAIRA cannot compile with ${clashes.join(", ")}`,
      );
    }
  }
  if (plane !== 0 && balloon !== 0) {
    throw new RangeError(
      "SURFACE_GROUND_PLANE cannot compile into the balloon variant",
    );
  }
  if (escape !== 0 && bulb !== 0) {
    // The two forward-orbit variants are alternatives, not a composition:
    // each replaces the descent bodies wholesale, so both on would define
    // surfaceDE twice. Callers gate on the system's shape (a system is
    // either fold-shaped or bulb-shaped), so reaching this is a bug.
    throw new RangeError("SURFACE_BULB and SURFACE_ESCAPE are exclusive");
  }
  if (tiling && isResolvedLatticeTiling(tiling) && balloon !== 0) {
    throw new RangeError(
      "Lattice SURFACE_TILING cannot compile into the balloon variant: the infinite set has no finite enclosing ball for inversion",
    );
  }
  if (trap !== null && escape === 0 && bulb === 0) {
    // The shape trap is the escape FAMILY's color channel: only the two
    // forward arms carry the accumulator and the six-out overload the
    // shared call site names under the define. The WGSL codegen refuses
    // the same shapes (its descent cores throw).
    throw new RangeError(
      "SURFACE_SHAPE_TRAP compiles only into the escape/bulb arms",
    );
  }
  if (trap !== null && balloon !== 0) {
    // Structurally unreachable in production — no forward session ever
    // balloons — and refused rather than left source-valid: the balloon
    // hit-info wrapper's out-list does not carry the trap channel.
    throw new RangeError(
      "SURFACE_SHAPE_TRAP cannot compile into the balloon variant",
    );
  }
  if (condensation !== null && (escape !== 0 || bulb !== 0)) {
    throw new RangeError(
      "SURFACE_CONDENSATION compiles only into inverse-map descent arms",
    );
  }
  if (schedule !== 0 && (escape !== 0 || bulb !== 0)) {
    throw new RangeError(
      "SURFACE_SCHEDULE compiles only into inverse-map descent arms",
    );
  }
  if (chaos !== 0 && (escape !== 0 || bulb !== 0)) {
    throw new RangeError(
      "SURFACE_CHAOS compiles only into inverse-map descent arms",
    );
  }
  // Geometry belongs only to the fold-chain escape estimator. A direct
  // bulb call may still carry a document trap (the app normally refuses
  // that combination); keeping this arm off guarantees it remains color
  // only rather than silently changing the bulb distance.
  const resolvedTrapGeometry =
    trap !== null && escape !== 0 && trapGeometry !== 0 ? 1 : 0;
  const gatedSource = tiling
    ? withTilingGlsl(
        source,
        tiling,
        condensation4,
        trap,
        condensation4 ? source.includes("vec2 surfaceDEMarch(") : lens !== 0,
        balloon !== 0,
        // The finite 4D arm's slab-composition gate, decided by the
        // CALLER (the 4D tracer's setter, which reads the built DE's
        // `slabExact4` and its own lens/condensation gates): the swirl
        // lens's wrapper owns the lift and hard-disables the segment
        // flag, and the condensation shapes need their own segment
        // evaluator, so both keep the guard form here.
        condensation4 && slabCapable,
      )
    : source;
  const resolved = resolveVariantArms(gatedSource, {
    SURFACE_ESCAPE: escape,
    SURFACE_BULB: bulb,
    SURFACE_MENGER: menger,
    SURFACE_SPHAIRA: sphaira,
    SURFACE_FOLD_LENS: lens,
    SURFACE_BALLOON: balloon,
    SURFACE_GROUND_PLANE: plane,
    "SURFACE_FINISH || SURFACE_PATTERN": finish || pattern,
    SURFACE_FINISH: finish,
    SURFACE_PATTERN: pattern,
    SURFACE_SHAPE_TRAP: trap !== null ? 1 : 0,
    SURFACE_TRAP_GEOMETRY: resolvedTrapGeometry,
    SURFACE_CONDENSATION: condensation !== null ? 1 : 0,
    SURFACE_SCHEDULE: schedule,
    SURFACE_CHAOS: chaos,
    SURFACE_HIDDEN: hidden,
    SURFACE_POST: post,
    SURFACE_SPHERE_INVERSION: sphereInversion,
  });
  let baked = resolved;
  // The trap arm's two BAKED splices: the per-spec shape SDF
  // (`shapeSdfSource` — create-time geometry, the WGSL core's decision on
  // this engine) and the normalizer literal (`shapeTrapInvNorm`, the ONE
  // shared definition). Both placeholders live inside the
  // SURFACE_SHAPE_TRAP arms, so a trap-free resolve carries neither and
  // this replacement never runs — byte-identity by construction.
  if (trap !== null) {
    const meshIds = shapeMeshIds(trap);
    const meshHelper =
      meshIds.length > 0 ? `${shapeMeshSdfGlsl(meshIds)}\n` : "";
    baked = baked
      .replace(
        "//__SURFACE_TRAP_SDF__",
        meshHelper +
          shapeSdfSource(trap, "glsl", "surfaceTrapSdf", {
            meshIndex: (id) => meshSdfAtlasShaderIndex(meshIds, id),
          }),
      )
      .replace(
        "__SURFACE_TRAP_INV_NORM__",
        glslFloatLit(shapeTrapInvNorm(trap)),
      );
  }
  if (condensation !== null) {
    baked = baked.replace(
      "//__SURFACE_CONDENSATION_SDFS__",
      condensationShapeDispatch(condensation, condensation4),
    );
  }
  return lighting
    ? withSurfaceLightingGlsl(baked, {
        finish: finish !== 0,
        plane: plane !== 0,
        balloon: balloon !== 0,
        condensation: condensation !== null,
        lattice: tiling !== null && isResolvedLatticeTiling(tiling),
        fourD: condensation4,
      })
    : baked;
}

/** Compose the fragment source for a variant selection — the driver only
 * ever sees SURFACE_FOLDS conditionals (see resolveVariantArms). `balloon`
 * resolves the SURFACE_BALLOON wrapper arms the same JS-side way — with it
 * 0 the resolved source is byte-identical to the pre-balloon build.
 * `plane` is the ground-plane arm under the same contract — 0 resolves
 * byte-identical to the pre-plane build — except that 1 additionally
 * strips comments/indentation from the WHOLE resolved source
 * ({@link stripGlslSource}): same token stream, new program, and the size
 * Mesa prices drops to roughly a THIRD (measured: the affine/fold base
 * 83022 B resolved, 29194 B emitted), which is what lets every variant
 * carry the floor, the lens included. Only `balloon` refuses the pair (the enclosing shell has no horizon for a
 * floor to sit on; callers gate, so reaching the throw is a bug). `bulb`
 * is the SECOND forward-orbit variant under the same contract — 0 resolves
 * byte-identical to the pre-bulb build, and it refuses to compile
 * alongside `escape` (each replaces the descent bodies wholesale, so both
 * on would define surfaceDE twice). `finish` is the per-map surface
 * finish arm (setSurfaceMaterials): 0 resolves byte-identical to the
 * pre-finish build — the fixed lighting formula, which is what the
 * caller's `isClassicSurfaceFinish` gate buys an unauthored document — and
 * 1 compiles the `uMapFinishA`/`uMapFinishB` arrays and the shared
 * `finishShade` body in their place. It composes with every variant and
 * takes no strip rule of its own: its ~1.9KB of text rides the size rule
 * below like any other paragraph. `source` defaults to the module's
 * assembled fragment; tests pass their own width-parameterized builds.
 *
 * THE STRIP IS A SIZE RULE, not the plane arm's private habit: any
 * resolved source past {@link SURFACE_GLSL_STRIP_BYTES} gets the same
 * treatment. The rule was bought by a measurement — the fold's authored
 * radii cost this file ~2.2KB of uniforms, a derivation helper and longer
 * expressions, which took the BALLOON variant from 80.9KB to 83.1KB, past
 * the 82.2KB that crashed Mesa outright. A size threshold is the honest
 * predicate for a size cliff: a hand-kept list of which variants strip is
 * exactly what drifts the next time one of them grows a paragraph.
 *
 * Read the length THIS returns against the ~80KB cliff, and
 * {@link surfaceFragmentResolvedFor}'s against
 * {@link SURFACE_GLSL_STRIP_BYTES}. Reading this one against the
 * threshold proves nothing: the strip rule caps it there by construction,
 * so the comparison holds however far any arm grows. */
export function surfaceFragmentFor(
  escape: number,
  lens: number,
  balloon = 0,
  plane = 0,
  bulb = 0,
  finish = 0,
  pattern = 0,
  // After `source` for surfaceFragmentResolvedFor's stated reason.
  source: string = SURFACE_FRAGMENT,
  trap: ShapeSpec | null = null,
  condensation: readonly ShapeSpec[] | null = null,
  condensation4 = false,
  trapGeometry = 0,
  schedule = 0,
  chaos = 0,
  tiling: ResolvedTiling | null = null,
  post = 0,
  lighting = 0,
  sphereInversion = 0,
  slabCapable = false,
  menger = 0,
  sphaira = 0,
  hidden = 0,
): string {
  const resolved = surfaceFragmentResolvedFor(
    escape,
    lens,
    balloon,
    plane,
    bulb,
    finish,
    pattern,
    source,
    trap,
    condensation,
    condensation4,
    trapGeometry,
    schedule,
    chaos,
    tiling,
    post,
    lighting,
    sphereInversion,
    slabCapable,
    menger,
    sphaira,
    hidden,
  );
  return plane !== 0 || resolved.length > SURFACE_GLSL_STRIP_BYTES
    ? stripGlslSource(resolved)
    : resolved;
}
