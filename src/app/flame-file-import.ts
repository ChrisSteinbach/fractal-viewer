/**
 * Import: `.flame` XML to encoded scenes, a second file format beside
 * `scene-file.ts`'s JSON. The mapping onto our vocabulary, exact where the two
 * coincide and warned about where they do not, is in `docs/flame-interop.md`.
 *
 * A never-throwing trust boundary, like `scene-file.ts`'s `decodeImportFile`:
 * anything unusable becomes `null` (not a flame file at all) or a dropped flame
 * with a warning, never an exception. Every `encoded` string that
 * {@link decodeFlameFile} returns has been through `decodeScene` and found
 * loadable. What flam3 has and we do not degrades with a readable warning
 * instead of rejecting the file. Several complete `<flame>` roots back to back,
 * the shape Electric Sheep's genome servers served, are wrapped in `<flames>`,
 * so every flame in the file imports instead of none.
 *
 * It reads with `DOMParser`, so unlike `scene-file.ts` it needs a browser (its
 * tests run under jsdom).
 */
import {
  DEFAULT_COLOR_SPEED,
  MAX_TRANSFORMS,
  chaosRowIsNonTrivial,
  resolveChaosEntry,
} from "../fractal/chaos-game-prepare";
import { resolveHighlightPower } from "../fractal/flame-tonemap";
import { CUSTOM_PALETTE_ID } from "../fractal/palette";
import type { RampPalette, RgbStop } from "../fractal/palette";
import {
  rampEntriesFromHex,
  rampEntriesFromIndexed,
} from "../fractal/palette-ramp";
import type { Transform, Variation, VariationType } from "../fractal/types";
import { COLLECTION_CAP } from "./collection";
import { decodeScene, encodeScene } from "./persist";
import { toSnapshot } from "./scene-snapshot";
import type { SceneSnapshot } from "./scene-snapshot";
import { PARAM, clampToSpec } from "./state-params";
import { initialState } from "./state-initial";
import {
  IDENTITY_COEFS,
  composeCoefs,
  decomposeCoefs,
  isIdentityCoefs,
  parseCoefs,
  type Coefs2D,
} from "./flame-file-coefs";
import {
  flam3CameraPose,
  flam3ExposureFromBrightness,
  flam3FrameArea,
  readFlam3Camera,
} from "./flame-file-framing";
import {
  KNOWN_XFORM_ATTRS,
  VARIATION_NAMES,
  attachVariationParams,
} from "./flame-file-vocabulary";
import { attrNumber, clampUnit } from "./flame-file-xml";

/** One flame successfully decoded from a `.flame` file. */
export interface DecodedFlameScene {
  /** The flame's `name` attribute, or a positional fallback. */
  name: string;
  /**
   * A `persist.ts` wire string, verified loadable (`decodeScene` accepted
   * it) — ready for the exact load/merge paths JSON imports use.
   */
  encoded: string;
}

/** `decodeFlameFile`'s success shape. `scenes` may be empty (the file IS a
 * flame file, but nothing in it was usable — see the per-flame warnings). */
export interface DecodedFlameFile {
  scenes: DecodedFlameScene[];
  /** Human-readable notes on anything skipped or approximated, deduplicated. */
  warnings: string[];
}

/** Mirror of `persist.ts`'s variation-weight clamp, applied at build time so
 * the snapshot we encode is exactly what `decodeScene` would keep. */
const MAX_VARIATION_WEIGHT = 100;

/** Mirror of `persist.ts`'s transform-weight clamp. */
const MIN_XFORM_WEIGHT = 0.0001;
const MAX_XFORM_WEIGHT = 10000;

/**
 * One xform's color speed, in whichever spelling the file uses: flam3's
 * modern `color_speed`, else the deprecated `symmetry` it superseded
 * (`speed = (1 - symmetry) / 2` — flam3's own conversion). `undefined` when
 * neither attribute is present or parseable, which leaves
 * `Transform.colorSpeed` absent so `chaos-game-prepare.ts`'s
 * {@link DEFAULT_COLOR_SPEED} applies.
 *
 * The conversion checks out on its fixed point: flam3's default
 * `symmetry="0"` is speed `0.5` — exactly {@link DEFAULT_COLOR_SPEED}, and
 * exactly the halfway blend every flame render hard-coded before the
 * per-xform color trio landed. Its other landmark agrees too: a flam3
 * "symmetry xform" (`symmetry="1"`, which shades without recoloring) is
 * speed `0`, our pinned coordinate.
 *
 * `color_speed` WINS when both are present. That is a choice, not a copy of
 * flam3: its parser walks the attribute list in DOCUMENT ORDER
 * (`parser.c`'s `for (cur_att = att_ptr; cur_att; cur_att = cur_att->next)`,
 * with `symmetry` assigning `color_speed = (1 - value) / 2` and `color_speed`
 * assigning it directly), so whichever attribute comes LAST wins there and
 * there is no name precedence to mirror. What flam3 does have is writers that
 * emit the two consistently — its own `flam3_print_xform` writes one or the
 * other, never a disagreeing pair, and so do we — so the question only arises
 * for a hand-edited file, where preferring the attribute that superseded the
 * other is the reading attribute order can't flip.
 */
function xformColorSpeed(el: Element): number | undefined {
  const modern = attrNumber(el, "color_speed");
  if (modern !== undefined) return clampUnit(modern);
  const legacy = attrNumber(el, "symmetry");
  if (legacy !== undefined) return clampUnit((1 - legacy) / 2);
  return undefined;
}

/** One xform's imported pieces, before system-level weight normalization. */
interface ImportedXform {
  transform: Transform;
  weight: number;
  /**
   * The xform's raw `chaos` row, if it carried one: whitespace-separated
   * entries parsed and sanitized through {@link resolveChaosEntry} (a
   * non-finite entry reads as 1, a negative one clamps to 0) but NOT YET
   * reindexed onto the surviving transforms' columns — still keyed by this
   * xform's position among the file's raw `<xform>` elements. `flameToScene`
   * does that reindex once every xform in the file has been processed and it
   * knows which raw positions survived (see its ordering-hazard comment).
   * Always `undefined` for a final xform: it sits outside selection.
   */
  chaosRow?: number[];
}

/**
 * Convert one `<xform>`/`<finalxform>` element to a {@link Transform}, or
 * `null` to skip it (malformed coefs; non-positive weight on a base xform).
 * Feature losses are reported into `warnings`/`ignoredAttrs` rather than
 * failing the xform.
 */
function xformToTransform(
  el: Element,
  id: number,
  isFinal: boolean,
  warnings: Set<string>,
  ignoredAttrs: Set<string>,
): ImportedXform | null {
  const rawCoefs = el.getAttribute("coefs");
  let coefs = rawCoefs === null ? IDENTITY_COEFS : parseCoefs(rawCoefs);
  if (coefs === null) {
    warnings.add("Skipped a transform with malformed coefficients");
    return null;
  }

  let weight = 1;
  if (!isFinal) {
    const w = attrNumber(el, "weight");
    if (w !== undefined) weight = w;
    if (!Number.isFinite(weight) || weight <= 0) {
      warnings.add("Skipped a transform with non-positive weight");
      return null;
    }
  }

  // Variation weights, in attribute order (evaluation order only matters for
  // the RNG stream, never the attractor's distribution). Unknown attributes
  // are collected for one aggregated warning — they are either variations we
  // don't implement or their parameters.
  let variations: Variation[] = [];
  let chaosRow: number[] | undefined;
  for (const name of el.getAttributeNames()) {
    if (VARIATION_NAMES.has(name)) {
      const w = attrNumber(el, name);
      if (w === undefined || w === 0) continue;
      const variation: Variation = {
        type: name as VariationType,
        weight: Math.max(
          -MAX_VARIATION_WEIGHT,
          Math.min(MAX_VARIATION_WEIGHT, w),
        ),
      };
      // Parameterized flam3 variations carry separate attributes beside the
      // weight — read by name here, so attribute order never matters.
      attachVariationParams(el, variation);
      variations.push(variation);
      continue;
    }
    if (KNOWN_XFORM_ATTRS.has(name)) {
      if (name === "chaos" && !isFinal) {
        // Whitespace-separated scalars TOWARD each standard xform, in
        // document order (flam3's row-is-FROM, entry-is-TOWARD convention —
        // see `types.ts`'s `Transform.chaos`). Sanitized per entry through
        // the ONE consumption-domain definition — non-finite reads as 1,
        // negative clamps to 0 — right here at the trust boundary, both
        // because that IS `resolveChaosEntry`'s domain and because a raw
        // NaN/Infinity would silently drop the whole row on the next
        // persist.ts decode (JSON has no non-finite numbers). Still in RAW
        // file-column order; the caller reindexes once it knows which
        // xforms in the file survive (see flameToScene's ordering-hazard
        // handling) — a short row's missing tail and a long row's surplus
        // both fall out of that same resolve, so pad/truncate needs no
        // separate code here.
        const raw = el.getAttribute("chaos");
        if (raw !== null) {
          chaosRow = raw
            .trim()
            .split(/\s+/)
            .map((tok) => resolveChaosEntry(Number.parseFloat(tok)));
        }
      }
      if (name === "opacity" && isFinal) {
        // flam3 applies a final xform with probability `opacity` (flam3.c's
        // flam3_iterate); our lens always applies, so a partial one is lost.
        const o = attrNumber(el, "opacity");
        if (o !== undefined && o < 1) {
          warnings.add("A final transform's partial opacity was ignored");
        }
      }
      continue;
    }
    ignoredAttrs.add(name);
  }

  // A pure `linear` blend is the affine map scaled by its total weight —
  // fold that scale into the coefficients exactly and drop the list, so the
  // common linear-only xform imports as a plain affine map.
  if (variations.length > 0 && variations.every((v) => v.type === "linear")) {
    const total = variations.reduce((sum, v) => sum + v.weight, 0);
    coefs = {
      a: coefs.a * total,
      b: coefs.b * total,
      c: coefs.c * total,
      d: coefs.d * total,
      e: coefs.e * total,
      f: coefs.f * total,
    };
    variations = [];
  }

  // `post` applies AFTER the variation sum. On a purely affine xform the
  // composition post∘affine is itself affine — fold it in exactly, so a
  // plain map imports as one affine with no second matrix to carry (the
  // round-trip stays exact: export writes the same composition back into
  // post=, where a re-import folds it again). On a nonlinear xform the post
  // is the engine's own per-map post stage — `Transform.post` — which every
  // renderer realizes; it is no longer dropped with a shape warning.
  let importedPost: Coefs2D | null = null;
  const rawPost = el.getAttribute("post");
  if (rawPost !== null) {
    const post = parseCoefs(rawPost);
    if (post === null) {
      warnings.add("Ignored a malformed post transform");
    } else if (!isIdentityCoefs(post)) {
      if (variations.length === 0) {
        coefs = composeCoefs(post, coefs);
      } else {
        importedPost = post;
      }
    }
  }

  const { rotation, scaleX, scaleY, shear } = decomposeCoefs(coefs);
  const transform: Transform = {
    id,
    position: [coefs.e, coefs.f, 0],
    rotation: [0, 0, rotation],
    // scale.z = 0 pins the orbit to the z = 0 plane, where our 3D variation
    // lifts agree with flam3's planar formulas exactly (`docs/flame-interop.md`).
    scale: [scaleX, scaleY, 0],
  };
  if (Math.abs(shear) > 1e-9) transform.shear = [shear, 0, 0];
  if (variations.length > 0) transform.variations = variations;
  if (importedPost !== null) {
    // flam3's post is PLANAR ("a b c d e f"): x' = a·x + c·y + e,
    // y' = b·x + d·y + f, z untouched. The lift is the faithful reading on
    // our 3D engine: the 2x2 rides the upper-left block, the z row and
    // column stay the identity and the z translation 0 — so z passes
    // through exactly as flam3's own 3D mode passes it through.
    transform.post = {
      m: [
        importedPost.a,
        importedPost.c,
        0,
        importedPost.b,
        importedPost.d,
        0,
        0,
        0,
        1,
      ],
      t: [importedPost.e, importedPost.f, 0],
    };
  }

  // Per-xform color: `color` is the palette slot and
  // `color_speed`/`symmetry` the blend rate — our `colorIndex`/`colorSpeed`
  // outright (`docs/flame-interop.md`, fact 4). Store only what the file
  // actually says: an absent or malformed attribute leaves the key OFF, so the
  // chaos game's derived even spread / DEFAULT_COLOR_SPEED apply and the import
  // renders exactly as it did before this module read the attributes at all.
  const colorIndex = attrNumber(el, "color");
  if (colorIndex !== undefined) transform.colorIndex = clampUnit(colorIndex);
  const colorSpeed = xformColorSpeed(el);
  if (colorSpeed !== undefined) {
    transform.colorSpeed = colorSpeed;
  } else if (isFinal) {
    // A lens's ABSENT speed means 0 here (`resolveFinalColor`, no recolor),
    // but flam3 initializes every xform, its final one included, at
    // color_speed 0.5 (`initialize_xforms`). Write flam3's default out so the
    // file renders as flam3 draws it. (Its absent `color` is the xform
    // index's parity there; ours reads 0. No corpus final omits either
    // attribute, so that case is left unmatched.)
    transform.colorSpeed = DEFAULT_COLOR_SPEED;
  }

  // Per-xform opacity: `Transform.opacity` outright (flam3's deposit weight
  // through the same adjust_percentage curve, `chaos-game-prepare.ts`'s
  // resolvePlotWeight). Stored only below 1, so a fully visible map stays
  // absent and renders exactly as before the attribute was read. A final
  // xform's opacity means something else in flam3 (see the loop above).
  const opacity = isFinal ? undefined : attrNumber(el, "opacity");
  if (opacity !== undefined && Number.isFinite(opacity) && opacity < 1) {
    transform.opacity = clampUnit(opacity);
  }

  return { transform, weight, chaosRow };
}

/**
 * Parse a flame's palette: the compact `<palette count format="RGB">hex…`
 * block (Apophysis style) or `<color index rgb="R G B"/>` entries (flam3
 * style), preserved at its FULL native entry count as a {@link RampPalette}
 * — a 256-entry flam3 gradient keeps its narrow bright bands, hard hue jumps
 * and dark gaps, which the 8-stop point-sample this module used to take
 * flattened away (the ramp rides the scene's usual Custom palette slots;
 * see `palette.ts`'s "Ramp palettes"). Entries past `MAX_RAMP_ENTRIES`
 * truncate, silently — a palette is cosmetic and never worth a warning that
 * would drown the structural ones. `null` when absent or unusable — the
 * scene simply keeps the default palette.
 */
function parseFlamePalette(flameEl: Element): RampPalette | null {
  let entries: RgbStop[];

  const paletteEl = flameEl.getElementsByTagName("palette")[0];
  if (paletteEl?.textContent) {
    entries =
      rampEntriesFromHex(paletteEl.textContent.replace(/\s+/g, "")) ?? [];
  } else {
    entries = rampEntriesFromIndexed(
      Array.from(flameEl.getElementsByTagName("color")).flatMap((el) => {
        const index = attrNumber(el, "index");
        const rgb = el
          .getAttribute("rgb")
          ?.trim()
          .split(/\s+/)
          .map(Number.parseFloat);
        return index === undefined || rgb === undefined ? [] : [{ index, rgb }];
      }),
    );
  }

  if (entries.length < 2) return null;
  // flam3's palette_mode (rect.c): "linear" blends neighbouring entries and
  // rides the ramp's blend flag; "step" — and flam3's default when the
  // attribute is absent — is the classic nearest-entry lookup, so the flag
  // stays absent.
  return flameEl.getAttribute("palette_mode")?.trim() === "linear"
    ? { kind: "ramp", entries, blend: "linear" }
    : { kind: "ramp", entries };
}

/**
 * Convert one `<flame>` element to a loadable encoded scene, or `null` when
 * nothing usable remains (which lands a warning naming the flame).
 */
function flameToScene(
  flameEl: Element,
  fallbackName: string,
  warnings: Set<string>,
  ignoredAttrs: Set<string>,
): DecodedFlameScene | null {
  const name = flameEl.getAttribute("name") || fallbackName;

  let xformEls = Array.from(flameEl.getElementsByTagName("xform"));
  if (xformEls.length > MAX_TRANSFORMS) {
    warnings.add(
      `Only the first ${MAX_TRANSFORMS} transforms of "${name}" were imported`,
    );
    xformEls = xformEls.slice(0, MAX_TRANSFORMS);
  }

  // `keptRawIndices[newIndex]` is the RAW position (among `xformEls`) of the
  // xform that landed at `newIndex` in `imported`. An xform this loop drops
  // (`xf === null` — malformed coefs, non-positive weight) never enters
  // either array, which is what loses its own chaos row AND its column in
  // every surviving row in one stroke; everything that survives keeps
  // document order, so the surviving columns close back up around the gap
  // below.
  const imported: ImportedXform[] = [];
  const keptRawIndices: number[] = [];
  xformEls.forEach((el, rawIndex) => {
    const xf = xformToTransform(
      el,
      imported.length,
      false,
      warnings,
      ignoredAttrs,
    );
    if (xf !== null) {
      imported.push(xf);
      keptRawIndices.push(rawIndex);
    }
  });
  if (imported.length === 0) {
    warnings.add(`Flame "${name}" has no usable transforms — skipped`);
    return null;
  }

  // Weights: flam3 weights are relative, exactly like ours. When every
  // xform carries the same weight the system is uniform — omit the field
  // entirely so the chaos game keeps its unweighted fast path.
  const transforms = imported.map((xf) => xf.transform);
  const allEqual = imported.every((xf) => xf.weight === imported[0].weight);
  if (!allEqual) {
    for (let i = 0; i < imported.length; i++) {
      transforms[i].weight = Math.min(
        MAX_XFORM_WEIGHT,
        Math.max(MIN_XFORM_WEIGHT, imported[i].weight),
      );
    }
  }

  // Chi rows: reindex each surviving xform's row from RAW file-column space
  // (`ImportedXform.chaosRow`) onto the surviving transforms' own columns,
  // now that `keptRawIndices` names exactly which raw positions made it
  // through. A raw column past what the row's author wrote — or past
  // `keptRawIndices` altogether, i.e. one that pointed at a dropped xform —
  // resolves through `resolveChaosEntry`'s own absent-means-1 rule, so pad,
  // truncate and the column-drop all fall out of the one definition. A row
  // that resolves to all-1s is trivial (`chaosRowIsNonTrivial`, the ONE
  // definition) and is left off the transform entirely, same as no row at
  // all — absent-means-classic, one level up.
  for (let i = 0; i < imported.length; i++) {
    const rawRow = imported[i].chaosRow;
    if (rawRow === undefined) continue;
    const row = keptRawIndices.map((rawJ) => resolveChaosEntry(rawRow[rawJ]));
    if (chaosRowIsNonTrivial(row, imported.length)) transforms[i].chaos = row;
  }

  let finalTransform: Transform | undefined;
  const finalEl = flameEl.getElementsByTagName("finalxform")[0];
  if (finalEl !== undefined) {
    const final = xformToTransform(finalEl, 0, true, warnings, ignoredAttrs);
    if (final !== null) finalTransform = final.transform;
  }

  const base = toSnapshot(initialState(false));
  // The genome's own camera rides the document's `camera` field — the
  // saved-view pose every share link and collection entry already carries —
  // so a batch's collection entries keep their framing too. No usable
  // size/scale: no pose, and the app auto-fits the attractor as before.
  const flam3Camera = readFlam3Camera(flameEl);
  const snapshot: SceneSnapshot = {
    ...base,
    transforms,
    finalTransform,
    flame: { ...base.flame },
    ...(flam3Camera !== null ? { camera: flam3CameraPose(flam3Camera) } : {}),
  };

  // Tone-map header: flam3's gamma/vibrancy are the same knobs our flame
  // render exposes (its tone-map is modeled on flam3's); brightness maps
  // through the gamma it sits inside (flam3ExposureFromBrightness), so gamma
  // is read first and the exposure derives against the gamma this document
  // will render with (export inverts against the same one). Absent
  // attributes keep OUR defaults.
  const gamma = attrNumber(flameEl, "gamma");
  if (gamma !== undefined) {
    snapshot.flame.gamma = clampToSpec(PARAM.flameGamma, gamma);
  }
  const brightness = attrNumber(flameEl, "brightness");
  if (brightness !== undefined) {
    snapshot.flame.exposure = clampToSpec(
      PARAM.flameExposure,
      flam3ExposureFromBrightness(
        brightness,
        snapshot.flame.gamma,
        flam3Camera === null
          ? null
          : flam3FrameArea(
              flam3Camera.width,
              flam3Camera.height,
              flam3Camera.pixelsPerUnit,
            ),
      ),
    );
  }
  const vibrancy = attrNumber(flameEl, "vibrancy");
  if (vibrancy !== undefined) {
    snapshot.flame.vibrancy = clampToSpec(PARAM.flameVibrancy, vibrancy);
  }
  // flam3's hue-preserving highlight (flame-tonemap.ts's TonemapParams.highlightPower).
  // Absent or negative is flam3's per-channel clip, which is ours, so the
  // field stays absent; base.flame never carries one into an import that
  // lacks it.
  delete snapshot.flame.highlightPower;
  const highlightPower = resolveHighlightPower(
    attrNumber(flameEl, "highlight_power"),
  );
  if (highlightPower !== undefined) {
    snapshot.flame.highlightPower = highlightPower;
  }
  const supersample =
    attrNumber(flameEl, "supersample") ?? attrNumber(flameEl, "oversample");
  if (supersample !== undefined) {
    snapshot.flame.supersample = clampToSpec(
      PARAM.flameSupersample,
      supersample,
    );
  }
  const estimatorRadius = attrNumber(flameEl, "estimator_radius");
  if (estimatorRadius !== undefined) {
    snapshot.flame.estimatorRadius = clampToSpec(
      PARAM.estimatorRadius,
      estimatorRadius,
    );
  }
  const estimatorMinimum = attrNumber(flameEl, "estimator_minimum");
  if (estimatorMinimum !== undefined) {
    snapshot.flame.estimatorMinimumRadius = clampToSpec(
      PARAM.estimatorMinimumRadius,
      estimatorMinimum,
    );
  }
  const estimatorCurve = attrNumber(flameEl, "estimator_curve");
  if (estimatorCurve !== undefined) {
    snapshot.flame.estimatorCurve = clampToSpec(
      PARAM.estimatorCurve,
      estimatorCurve,
    );
  }

  const palette = parseFlamePalette(flameEl);
  if (palette !== null) {
    snapshot.customPalette = palette;
    snapshot.flame.paletteId = CUSTOM_PALETTE_ID;
    snapshot.rampPaletteId = CUSTOM_PALETTE_ID;
  }

  const encoded = encodeScene(snapshot);
  // By construction this can't miss — but the module's contract is that
  // every returned scene is PROVEN loadable, so verify rather than trust.
  if (decodeScene(encoded) === null) {
    warnings.add(`Flame "${name}" could not be converted — skipped`);
    return null;
  }
  return { name, encoded };
}

/**
 * Parse `.flame` text into an XML document, repairing the concatenated
 * multi-flame variant Electric Sheep's genome servers served: several
 * complete `<flame>` roots back to back with no enclosing element. XML
 * permits one root, so those files fail a direct parse ("documents may
 * contain only one root") even though every flame in them is well-formed;
 * the repair wraps the whole text in the `<flames>` element the app already
 * accepts for Apophysis batches, where those same flames parse unchanged.
 * A leading XML declaration is dropped for the repair — legal only at the
 * very top of a document, the wrapper would put it inside one. `null` when
 * neither parse yields a flame document (a single malformed root stays
 * rejected: the repair is attempted only when the text really does carry at
 * least two `<flame>` roots).
 */
function parseFlameDocument(text: string): Document | null {
  const parser = new DOMParser();
  const direct = parser.parseFromString(text, "text/xml");
  if (direct.getElementsByTagName("parsererror").length === 0) return direct;

  const roots = text.match(/<flame(?:\s|>|\/)/g);
  if (roots === null || roots.length < 2) return null;
  const stripped = text.replace(/^\uFEFF?\s*<\?xml[\s\S]*?\?>\s*/, "");
  const repaired = parser.parseFromString(
    `<flames>${stripped}</flames>`,
    "text/xml",
  );
  return repaired.getElementsByTagName("parsererror").length === 0
    ? repaired
    : null;
}

/**
 * Parse `.flame` file text into loadable scenes — the never-throwing trust
 * boundary for untrusted flame files, mirroring `scene-file.ts`'s
 * `decodeImportFile` contract. Returns `null` when the text is not a flame
 * file at all (not XML, no `<flame>` elements); otherwise a
 * {@link DecodedFlameFile} whose `scenes` may be empty (nothing usable —
 * the warnings say why). At most {@link COLLECTION_CAP} flames are read, so
 * a hostile file with thousands of `<flame>` elements can't force unbounded
 * work — the merge path caps at the collection size anyway.
 */
export function decodeFlameFile(text: string): DecodedFlameFile | null {
  try {
    // Cheap sniff before invoking a whole XML parse on arbitrary text.
    if (!/<flames?[\s>]/.test(text)) return null;
    const doc = parseFlameDocument(text);
    if (doc === null) return null;

    const flameEls = Array.from(doc.getElementsByTagName("flame"));
    if (flameEls.length === 0) return null;

    const warnings = new Set<string>();
    const ignoredAttrs = new Set<string>();
    if (flameEls.length > COLLECTION_CAP) {
      warnings.add(
        `Only the first ${COLLECTION_CAP} flames in the file were imported`,
      );
    }

    const scenes: DecodedFlameScene[] = [];
    for (const [i, flameEl] of flameEls.slice(0, COLLECTION_CAP).entries()) {
      const scene = flameToScene(
        flameEl,
        `Flame ${i + 1}`,
        warnings,
        ignoredAttrs,
      );
      if (scene !== null) scenes.push(scene);
    }

    if (ignoredAttrs.size > 0) {
      const names = [...ignoredAttrs];
      const shown = names.slice(0, 8).join(", ");
      const more = names.length > 8 ? `, +${names.length - 8} more` : "";
      warnings.add(`Unsupported flame features ignored: ${shown}${more}`);
    }
    return { scenes, warnings: [...warnings] };
  } catch {
    return null;
  }
}
