/** Map and final lens editing without DOM or selection ownership. */

import type {
  SurfacePattern,
  SurfaceFinish,
  Variation,
  Transform,
  WExtension,
  WPostExtension,
  Affine,
} from "../fractal/types";
import type { Vec3 } from "../fractal/vec";
import { clone3 } from "../fractal/vec";

/** The geometry (and weight/variations) a transform editor edits. `w` is the
 * optional 4D extension (see `types.ts`'s `WExtension`) — included here so
 * the single editor can be the one UI that creates/edits it, but see
 * `publishTransform` for why it's only ever present on the emitted
 * object when the working copy actually has one. */
export type Geometry = Pick<
  Transform,
  | "position"
  | "rotation"
  | "scale"
  | "weight"
  | "shear"
  | "variations"
  | "w"
  | "colorIndex"
  | "colorSpeed"
  | "opacity"
  | "finish"
  | "surfacePattern"
  | "post"
>;

/** The final transform's geometry — the same, minus the fields that only mean
 * something for a map the chaos game PICKS: the selection weight. A lens
 * applied to every plotted point has none — nor a surface finish: the
 * tracers shade a hit by the SLOT that produced it, and a lens is not a slot
 * (it is applied over every slot's output), so nothing would ever read one
 * authored there. The color pair DOES belong here: it recolors the plotted
 * point (flam3's `<finalxform>` `color`/`color_speed`, `chaos-game-prepare.ts`'s
 * `resolveFinalColor`), sparse — present only once authored. */
export type FinalGeometry = Omit<
  Geometry,
  "weight" | "finish" | "surfacePattern" | "opacity"
>;
/**
 * Deep-copy a transform's optional `w` extension (see `types.ts`'s
 * `WExtension`) so the editor's mutable working copy and the transform's own
 * stored one never alias — the `w`-shaped counterpart to `clone3` for the
 * plain Vec3 channels (position/rotation/scale/shear). `undefined` in,
 * `undefined` out; only fields actually present are copied, so a sparse block
 * stays exactly as sparse in the copy.
 */
function cloneW(w: WExtension | undefined): WExtension | undefined {
  if (!w) return undefined;
  const clone: WExtension = {};
  if (w.position !== undefined) clone.position = w.position;
  if (w.scale !== undefined) clone.scale = w.scale;
  if (w.rotation) clone.rotation = { ...w.rotation };
  if (w.shear) clone.shear = { ...w.shear };
  if (w.post) {
    const post: WPostExtension = { ...w.post };
    if (w.post.rotation) post.rotation = { ...w.post.rotation };
    if (w.post.shear) post.shear = { ...w.post.shear };
    clone.post = post;
  }
  return clone;
}

/** Sparse clone of a transform's optional finish — {@link cloneW}'s
 * shape: `undefined` stays `undefined`, and only the fields actually
 * present are copied (the object is flat, so a spread is exact). */
function cloneFinish(
  finish: SurfaceFinish | undefined,
): SurfaceFinish | undefined {
  return finish === undefined ? undefined : { ...finish };
}

/** Sparse clone of a transform's optional surface pattern —
 * {@link cloneFinish}'s twin (the object is flat, so a spread is exact). */
function cloneSurfacePattern(
  pattern: SurfacePattern | undefined,
): SurfacePattern | undefined {
  return pattern === undefined ? undefined : { ...pattern };
}

/** The live geometry and the removal flags required by a merging reducer.
 * The variation list has its own draft and joins at publication. */
export interface TransformDraft {
  geometry: {
    position: Vec3;
    rotation: Vec3;
    scale: Vec3;
    shear: Vec3;
    weight: number;
    /** Working copy of the transform's optional 4D extension; `undefined`
     * exactly when the transform has none AND the user hasn't touched the 4D
     * group yet — see `mutateW`/`emitGeometry`. */
    w: WExtension | undefined;
    /** Working copy of the transform's optional palette slot; `undefined`
     * exactly when the transform authors none AND the user hasn't moved the
     * Index slider yet — the same sparse discipline as `w` above, and for the
     * same reason (see `emitGeometry`). The rows still DISPLAY the
     * derived fallback meanwhile; only this working copy is empty. */
    colorIndex: number | undefined;
    /** Working copy of the transform's optional color speed —
     * {@link colorIndex}'s twin in every respect. */
    colorSpeed: number | undefined;
    /** Working copy of the transform's optional plot opacity — the same
     * sparse discipline; `undefined` also once the row returns to 1. */
    opacity: number | undefined;
    /** Working copy of the transform's optional surface finish — a CLONE
     * of the document's object (the finish rows mutate it in place, and
     * the document's transform must never be), `undefined` exactly when
     * the transform authors no field. The same sparse discipline as
     * `colorIndex`, applied per FIELD: a field exists here only once its
     * own slider moved off classic, and leaves again when it returns
     * there (see `writeFinishField`). */
    finish: SurfaceFinish | undefined;
    /** Working copy of the transform's optional surface pattern — a CLONE
     * of the document's object, `undefined` exactly when the transform
     * authors none AND the user hasn't picked a family yet. The sparse
     * discipline as `finish`, applied at the object level: the object
     * materializes when a family is picked (its `kind` and `axis` leaves
     * are required by the document model) and vanishes again when the
     * family returns to none, while `scale`/`strength` ride the finish
     * fields' per-field rule (see `writePatternFamily`). */
    surfacePattern: SurfacePattern | undefined;
    /** Working copy of the transform's optional POST-AFFINE (flam3's
     * `post=`) — a CLONE of the document's object, `undefined` exactly
     * when the map authors none (or the Post rows have returned it to the
     * identity). An untouched post rides every emitted edit verbatim; the
     * Post rows recompose it from `postParts`. */
    post: Affine | undefined;
  };
  /**
   * The post counterpart of {@link finishTouched}: once a Post row moves,
   * an identity post is emitted as an explicit `post: undefined`, the only
   * way `state-composition.ts`'s merging `updateTransform` can REMOVE the document's
   * key. Reset on sync.
   */
  postTouched: boolean;
  postEmitter: boolean;
  /**
   * Has the user moved a finish slider or picked a bundle since this
   * editor was built or last synced? Until then the emitted geometry
   * carries NO `finish` key at all, so `state-composition.ts`'s merging
   * `updateTransform` leaves the document's own finish alone through any
   * other edit. Once touched, the working copy is emitted even when EMPTY
   * — as an explicit `finish: undefined`, the `setFinalTransform` clearing
   * idiom — because that merge is the only route by which dragging the last
   * field back to classic can REMOVE the document's key. Reset on sync:
   * after one, the working copy IS the document again.
   */
  finishTouched: boolean;
  /**
   * The pattern counterpart of {@link finishTouched}: until the user picks
   * a family (or a material starting point), the emitted geometry carries
   * NO `surfacePattern` key at all, and once touched the working copy is
   * emitted even when EMPTY — as an explicit `surfacePattern: undefined`
   * — because returning the family to none has to REMOVE the document's
   * own key through the same merge. Reset on sync, exactly like
   * `finishTouched`.
   */
  patternTouched: boolean;
  /**
   * The opacity counterpart of {@link finishTouched}: once the Opacity row
   * moves, a return to 1 (fully visible, the classic) is emitted as an
   * explicit `opacity: undefined`, the only way the merging
   * `updateTransform` can REMOVE the document's key. Reset on sync.
   */
  opacityTouched: boolean;
}

export function transformDraft(transform: Transform): TransformDraft {
  return {
    geometry: {
      position: clone3(transform.position),
      rotation: clone3(transform.rotation),
      scale: clone3(transform.scale),
      shear: clone3(transform.shear ?? [0, 0, 0]),
      weight: transform.weight ?? 1,
      w: cloneW(transform.w),
      // Copied RAW, unresolved: `undefined` here is the transform's real
      // state — "authors none, so the renderers derive it" — and keeping it
      // that way is what lets an unrelated edit round-trip a map without
      // materializing either key. The rows resolve for DISPLAY only; see
      // buildColorControls.
      colorIndex: transform.colorIndex,
      colorSpeed: transform.colorSpeed,
      opacity: transform.opacity,
      // Raw presence like the color pair, but CLONED: the finish rows edit
      // this object in place, and the document's own must stay untouched
      // until the edit is emitted through the handler.
      finish: cloneFinish(transform.finish),
      // The pattern's own clone — see {@link cloneSurfacePattern}.
      surfacePattern: cloneSurfacePattern(transform.surfacePattern),
      // The per-transform POST-AFFINE (flam3's post=): cloned deep and
      // RAW-presence like the color pair, so an imported post SURVIVES an
      // editing session — every emitted edit carries it back — while a map
      // that authors none emits geometry with no `post` key at all until a
      // Post row moves.
      post: transform.post
        ? { m: [...transform.post.m], t: clone3(transform.post.t) }
        : undefined,
    },
    postEmitter: transform.emitter !== undefined,
    postTouched: false,
    opacityTouched: false,
    finishTouched: false,
    patternTouched: false,
  };
}

type Publication =
  | { target: "final"; geometry: FinalGeometry }
  | { target: number; geometry: Geometry };

/** Build a detached patch. Omission preserves a map field, explicit
 * undefined removes it. A final lens has its own narrower vocabulary. */
export function publishTransform(
  editor: TransformDraft,
  target: number | "final",
  variations: readonly Readonly<Variation>[],
): Publication {
  const { geometry } = editor;
  const base = {
    position: clone3(geometry.position),
    rotation: clone3(geometry.rotation),
    scale: clone3(geometry.scale),
    shear: clone3(geometry.shear),
    variations: variations.map((v) => ({ ...v })),
    // Sparse by construction: only include `w` when the working copy
    // actually has one, so a transform the user never touched the 4D group
    // on emits geometry with NO `w` key at all — not `undefined`, not `{}`
    // — keeping it byte-identical through an unrelated edit (see
    // WExtension's docs: absence is the flat/identity state). Cloned again
    // here (like the plain Vec3 channels above) so the emitted object never
    // aliases the editor's own live-mutated working copy.
    ...(geometry.w !== undefined ? { w: cloneW(geometry.w) } : {}),
    // The post, sparse exactly like `w`: present-only, cloned, so an
    // imported post rides every edit and an unauthored one emits no key
    // (state-composition.ts's updateTransform merges — absence preserves absence).
    // Once a Post row has moved, an identity post is emitted as an
    // explicit `post: undefined` — the finish idiom: omission would
    // leave the document's old post in place under the merge.
    ...(geometry.post !== undefined
      ? {
          post: {
            m: [...geometry.post.m],
            t: clone3(geometry.post.t),
          },
        }
      : editor.postTouched
        ? { post: undefined }
        : {}),
  };
  if (target === "final") {
    // The lens's color pair, sparse like the base map's below: absent until
    // a Color slider moves. Speed returning to 0 — the lens's classic, no
    // recolor (`resolveFinalColor`) — REMOVES the key, since
    // setFinalTransform replaces the lens and omission is removal there.
    const finalSpeed = geometry.colorSpeed;
    return {
      target,
      geometry: {
        ...base,
        ...(geometry.colorIndex !== undefined
          ? { colorIndex: geometry.colorIndex }
          : {}),
        ...(finalSpeed !== undefined && finalSpeed !== 0
          ? { colorSpeed: finalSpeed }
          : {}),
      },
    };
  } else {
    return {
      target,
      geometry: {
        ...base,
        weight: geometry.weight,
        // Sparse exactly like `w` above, and load-bearing for the same
        // reason: these keys are emitted ONLY once the user has moved their
        // slider. Selecting a map, dragging its guide box, or editing any
        // other row leaves an unauthored map with NO colorIndex / colorSpeed
        // key — `state-composition.ts`'s updateTransform merges, so an absent key
        // preserves absence, and absence is what keeps the derived slot (and
        // every scene saved before this field existed) byte-identical
        // through the round trip. See `types.ts`'s field docs.
        ...(geometry.colorIndex !== undefined
          ? { colorIndex: geometry.colorIndex }
          : {}),
        ...(geometry.colorSpeed !== undefined
          ? { colorSpeed: geometry.colorSpeed }
          : {}),
        // Opacity, sparse like the pair, plus the finish idiom's explicit
        // removal once touched: the row back at 1 must DELETE the key.
        ...(geometry.opacity !== undefined
          ? { opacity: geometry.opacity }
          : editor.opacityTouched
            ? { opacity: undefined }
            : {}),
        // Sparse like the pair above while the group is untouched. Once a
        // finish slider or the bundle select has fired, the working copy is
        // the truth — and an EMPTY one is emitted as an explicit
        // `finish: undefined` rather than omitted, because omission would
        // leave the document's old finish in place under updateTransform's
        // merge, and dragging the last field back to classic has to REMOVE
        // the key (persist writes nothing for an undefined finish, so the
        // saved scene is byte-identical to one that never authored it).
        // See EditorState.finishTouched.
        ...(geometry.finish !== undefined
          ? { finish: cloneFinish(geometry.finish) }
          : editor.finishTouched
            ? { finish: undefined }
            : {}),
        // The pattern's twin: the object materializes only once a family
        // (or a material starting point) is picked, and once touched an
        // EMPTY working copy is emitted as an explicit
        // `surfacePattern: undefined` so returning the family to none
        // REMOVES the document's own key through the same merge. See
        // EditorState.patternTouched.
        ...(geometry.surfacePattern !== undefined
          ? {
              surfacePattern: cloneSurfacePattern(geometry.surfacePattern),
            }
          : editor.patternTouched
            ? { surfacePattern: undefined }
            : {}),
      },
    };
  }
}
