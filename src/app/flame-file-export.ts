/**
 * Export: a scene to `.flame` XML, its flat XY shadow with a warning for each
 * thing lost. The mapping is in `docs/flame-interop.md`.
 *
 * The shadow is exact for a z-flat system, including anything imported from a
 * `.flame` in the first place, and a warned flattening for a genuinely 3D or 4D
 * one. Per-xform colors are written RESOLVED, a map's authored
 * `colorIndex`/`colorSpeed` or the fallbacks the render itself resolves
 * through, so the file states what we draw rather than what we store.
 */
import { resolveDepthLift } from "../fractal/depth-lift";
import { composeAffine, symmetryRotation } from "../fractal/affine";
import { isFlatTransform, planeHasW } from "../fractal/affine4";
import {
  DEFAULT_COLOR_SPEED,
  derivedColorIndex,
  effectiveSymmetryOrder,
  resolveChaosEntry,
  resolveFinalColor,
  resolveScheduleDepth,
  systemHasChaos,
} from "../fractal/chaos-game-prepare";
import { systemHasEmitters } from "../fractal/chaos-game-emitters";
import { transformColors } from "../fractal/color";
import { buildPaletteLUT, resolvePalette } from "../fractal/palette";
import type { PaletteSpec, RampPalette } from "../fractal/palette";
import { RAMP_AUTHOR_ENTRIES } from "../fractal/palette-ramp";
import type { Variation, VariationType } from "../fractal/types";
import {
  isClassicFoldRadii,
  isFoldVariationType,
  resolveFoldRadii,
} from "../fractal/variation-folds";
import type { SceneSnapshot } from "./scene-snapshot";
import {
  affineToCoefs,
  coefsAttr,
  composeCoefs,
  mul3,
  type Coefs2D,
} from "./flame-file-coefs";
import {
  EXPORT_SIZE,
  flam3BrightnessFromExposure,
  flam3CameraFromPose,
  flam3FrameArea,
  probeFraming,
  type Flam3Camera,
} from "./flame-file-framing";
import { mergedVariations, variationAttrs } from "./flame-file-vocabulary";
import { escapeXml, fmt } from "./flame-file-xml";

/** `encodeFlameFile`'s result: the XML text plus fidelity warnings. */
export interface FlameFileExport {
  xml: string;
  /** Human-readable notes on anything the 2D projection loses, deduplicated. */
  warnings: string[];
}

/** Whether a merged variation list is pure `linear` — i.e. the map is affine
 * (possibly scaled), so a symmetry copy's rotation composes into `coefs`
 * exactly instead of needing a `post`. */
function isAffineBlend(merged: Map<VariationType, number>): boolean {
  for (const type of merged.keys()) if (type !== "linear") return false;
  return true;
}

/**
 * Whether `v`'s fold lengths (`variation-folds.ts`'s
 * `resolveFoldRadii`) are anything but the classic Mandelbox lengths, i.e.
 * whether writing it to flam3 XML — which has no per-variation radius
 * concept at all, just a bare `type="weight"` attribute — would lose real
 * authored shape rather than the classic default every fold already renders
 * as. Always `false` for a non-fold type: `minRadius`/`fixedRadius`/
 * `boxLimit` are inert there regardless of what a hand-edited document might
 * set. Resolved (not a raw field comparison) so an out-of-domain value that
 * `resolveFoldRadii` would clamp BACK to the classic length — e.g. a
 * `boxLimit` of `-1` — correctly reports no loss, matching what the export
 * actually renders.
 */
function hasNonClassicFoldRadii(v: Variation): boolean {
  return (
    isFoldVariationType(v.type) && !isClassicFoldRadii(resolveFoldRadii(v))
  );
}

/**
 * A resolved color speed written in BOTH of flam3's spellings: the modern
 * `color_speed` and the deprecated `symmetry = 1 - 2·speed` it superseded
 * (the exact inverse of the importer's `xformColorSpeed` conversion).
 *
 * Writing both is deliberate, and the formula is flam3's own: its
 * `flam3_print_xform` emits `symmetry="1 - 2·color_speed"` when writing the
 * legacy (pre-2.8) format and `color_speed` otherwise. Emitting BOTH is the
 * superset that satisfies either reader generation — flam3 and Fractorium
 * read `color_speed`, older Apophysis builds only ever knew `symmetry` — and
 * because the pair agrees by construction, flam3's document-ordered parser
 * (see `xformColorSpeed`) reaches the same speed whichever it sees
 * last. The one side effect is welcome: that parser also derives its animate
 * flag from `symmetry` (`animate = value > 0 ? 0 : 1`), so a
 * `color_speed="0"` map — flam3's own "symmetry xform", which shades without
 * recoloring — writes `symmetry="1"` and is correctly left out of rotational
 * animation, while every other speed keeps `animate` set.
 */
function colorSpeedAttrs(speed: number): string {
  return ` color_speed="${fmt(speed)}" symmetry="${fmt(1 - 2 * speed)}"`;
}

/** Whether the export writes this palette's entries verbatim: a 256-entry
 * ramp, which is a flam3 palette as it stands. */
function writesRampVerbatim(spec: PaletteSpec): spec is RampPalette {
  return (
    typeof spec !== "string" &&
    "kind" in spec &&
    spec.entries.length === RAMP_AUTHOR_ENTRIES
  );
}

/** The `palette_mode` attribute: `"linear"` only for a verbatim-written
 * linear ramp. Everything else is written as its own LUT, which every
 * renderer here reads nearest-entry — flam3's `"step"`. */
function exportPaletteMode(s: SceneSnapshot): "linear" | "step" {
  const spec = resolvePalette(s.flame.paletteId, s.customPalette);
  return writesRampVerbatim(spec) && spec.blend === "linear"
    ? "linear"
    : "step";
}

/** The 256-entry palette block: the scene's resolved gradient palette, or —
 * for the `"legacy"` per-transform mode, which has no gradient — the
 * per-transform hues laid out as equal blocks so each xform's `color` index
 * lands on its own hue. The block hues themselves come from `transformColors`,
 * so an authored `colorIndex` picks a block's hue exactly like it
 * does for the in-app legacy-palette render this file exports — independent
 * of the block BOUNDARIES below, which stay evenly spaced (they only need to
 * agree with the xform `color` attribute's own derived-spread fallback,
 * unchanged here). */
function paletteBlock(s: SceneSnapshot, transformCount: number): string {
  const spec = resolvePalette(s.flame.paletteId, s.customPalette);
  const byte = (v: number) =>
    Math.round(Math.min(1, Math.max(0, v)) * 255)
      .toString(16)
      .padStart(2, "0");

  // A 256-entry ramp IS a flam3 palette: write its entries verbatim (its
  // blend rides palette_mode, see exportPaletteMode) rather than the LUT,
  // which for a linear ramp holds the bin means, not the entries.
  const lut = writesRampVerbatim(spec)
    ? new Float32Array(spec.entries.flat())
    : buildPaletteLUT(spec);

  let hex = "";
  if (lut !== null) {
    for (let i = 0; i < 256; i++) {
      hex += byte(lut[i * 3]) + byte(lut[i * 3 + 1]) + byte(lut[i * 3 + 2]);
    }
  } else {
    const colors = transformColors(
      transformCount,
      s.transforms.map((t) => t.colorIndex),
    );
    for (let i = 0; i < 256; i++) {
      const c =
        colors[
          Math.min(transformCount - 1, Math.floor((i / 256) * transformCount))
        ];
      hex += byte(c[0]) + byte(c[1]) + byte(c[2]);
    }
  }

  const lines: string[] = [];
  for (let o = 0; o < hex.length; o += 96) {
    lines.push("      " + hex.slice(o, o + 96));
  }
  return `    <palette count="256" format="RGB">\n${lines.join("\n")}\n    </palette>`;
}

/**
 * Serialize a scene to flam3/Apophysis `.flame` XML — the system's XY shadow.
 * Kaleidoscope copies are baked into explicit xforms exactly the way flam3's
 * own symmetry macro would: composed into `coefs` for affine maps, a `post`
 * rotation for nonlinear ones (our post-rotation applies to the variation
 * output, which at `z = 0` is what flam3's `post` does too). Returns the XML plus warnings for anything the
 * projection genuinely loses (z structure, 4D extensions, out-of-XY-plane
 * kaleidoscopes' rotations, any kaleidoscope twist).
 */
export function encodeFlameFile(
  s: SceneSnapshot,
  name: string,
  aspect = 1,
): FlameFileExport {
  const warnings = new Set<string>();
  const transforms = s.transforms;
  const n = transforms.length;
  // The system-level xaos gate (flam3's own `flam3_check_unity_chaos`
  // disabling): a chaos attribute is written at all only once some row is
  // non-trivial — see the precomputed `chaosAttrs` below and the module doc's
  // Xaos section.
  const hasChaos = systemHasChaos(transforms);

  // A 4D kaleidoscope (a w-plane) has no 3x3 to compose into
  // `coefs`, so it DROPS here rather than throwing — this exporter's whole
  // contract is a lossy XY projection that warns about what it loses (see
  // the 3D/4D flattening warnings just below), and refusing the export would
  // be the one place in the module that treats loss as fatal.
  // The scheduled-hybrid post-word has no flam3 equivalent (a schedule is
  // not expressible as xforms — the closest chi encoding needs depth-many
  // layered B copies): the export writes system A alone and says so, this
  // exporter's standing lossy-with-warnings contract. Keyed on the ONE
  // consumption domain so a dead block warns exactly as it renders: not at
  // all.
  // The depth lift (depth-lift.ts) is plot-time z/w offsets; flam3 plots
  // the xy plane, which is exactly the lift's unchanged shadow, so the file
  // renders the same image head-on and only the depth is lost. Its INFLATE
  // tilts (depth-inflate.ts) change the orbit itself into a genuinely 3D/4D
  // one flam3 cannot iterate, so the file holds the uninflated genome.
  const lift = resolveDepthLift(s.depthLift);
  if (lift.z !== 0 || lift.w !== 0) {
    warnings.add(
      "The depth lift has no .flame equivalent and was dropped — the file holds the flat image it lifts",
    );
  }
  if (lift.inflateZ !== 0 || lift.inflateW !== 0) {
    warnings.add(
      "Inflate has no .flame equivalent and was dropped — the file holds the uninflated genome",
    );
  }
  if (resolveScheduleDepth(s.schedule ?? null) > 0) {
    warnings.add(
      "The hybrid schedule (system B) has no .flame equivalent and was dropped — the file holds system A alone",
    );
  }
  // The sphere-inversion block has no flam3 mapping at all: a flame is an
  // IFS of 2D xforms, and an iterated sphere-inversion seed orbit is neither
  // an xform list nor a variation. The export writes the PRESERVED transform
  // system the block replaces in Surface and says so; import never produces
  // a block.
  if (s.sphereInversion !== undefined) {
    warnings.add(
      "The sphere-inversion scene has no .flame equivalent and was dropped — the file holds the preserved transform system",
    );
  }
  // A shape emitter (condensation) has no faithful flam3 equivalent either —
  // the lossy disc-emitter ≈ gaussian_blur idea is recorded in the epic's
  // brief and deliberately deferred — so an emitter transform exports as its
  // plain affine map (weight/color/chaos row intact, the stamp lost) under
  // the same lossy-with-warnings contract. Keyed on the ONE presence
  // predicate the engine and gates key on.
  if (systemHasEmitters(transforms)) {
    warnings.add(
      "A shape emitter (condensation) has no .flame equivalent — its transform was exported as a plain map",
    );
  }
  const requestedOrder = effectiveSymmetryOrder(s.symmetry.order, n);
  const drops4D = requestedOrder > 1 && planeHasW(s.symmetry.plane);
  const order = drops4D ? 1 : requestedOrder;
  if (drops4D) {
    warnings.add("A 4D kaleidoscope cannot be projected and was dropped");
  } else if (order > 1 && s.symmetry.plane !== "xy") {
    warnings.add(
      "Kaleidoscope outside the XY plane exports as its flat 2D shadow",
    );
  }
  // A twist turns each copy in the plane's orthogonal complement too — for
  // every w-free plane that complement mixes w, so no 2D xform can carry it
  // The in-plane copies still export above; only the second
  // rotation is lost, and when the whole kaleidoscope drops (`drops4D`) the
  // twist rides that warning instead of adding a second one.
  if (!drops4D && order > 1 && (s.symmetry.twist ?? 0) !== 0) {
    warnings.add(
      "The kaleidoscope's twist (a 4D double rotation) cannot be projected and was dropped",
    );
  }

  const affines = transforms.map(composeAffine);
  const finalAffine = s.finalTransform ? composeAffine(s.finalTransform) : null;
  const allAffines = finalAffine === null ? affines : [...affines, finalAffine];
  if (allAffines.some((a) => a.m[6] !== 0 || a.m[7] !== 0 || a.t[2] !== 0)) {
    warnings.add("3D structure was flattened onto the XY plane");
  }
  if (
    transforms.some((t) => !isFlatTransform(t)) ||
    (s.finalTransform !== undefined && !isFlatTransform(s.finalTransform))
  ) {
    warnings.add("4D structure was flattened onto the XY plane");
  }

  // flam3 XML has no per-variation radius concept, so a fold's
  // minRadius/fixedRadius/boxLimit never gets a slot to write into (see
  // hasNonClassicFoldRadii and docs/flame-interop.md's "deliberate
  // deviation" section) — only worth a warning when the document's lengths
  // would actually render differently than the classic ones the file reads
  // back as.
  const transformsForFoldCheck =
    s.finalTransform !== undefined
      ? [...transforms, s.finalTransform]
      : transforms;
  if (
    transformsForFoldCheck.some((t) =>
      (t.variations ?? []).some(hasNonClassicFoldRadii),
    )
  ) {
    warnings.add(
      "A fold's custom minRadius/fixedRadius/boxLimit has no .flame equivalent and exports at the classic Mandelbox lengths",
    );
  }

  // Each base map's exported chaos ROW, computed ONCE and shared by every
  // kaleidoscope copy of that map: chi selection is over BASE maps (the
  // sector sweep that picks a copy is orthogonal to it), so a copy inherits
  // its base's row exactly as it inherits its weight. The row spans every
  // EMITTED xform in the same k-major/i-minor order they're pushed below, so
  // entry `k2*n + i2` is base map i2's resolved entry regardless of which
  // copy k2 it lands on — the column toward EVERY copy of base j carries base
  // j's entry verbatim, reproducing the base-level selection graph exactly
  // (sector choice already rides the split weights, same as the render).
  const chaosAttrs: string[] = hasChaos
    ? transforms.map((t) => {
        const row: number[] = [];
        for (let k2 = 0; k2 < order; k2++) {
          for (let i2 = 0; i2 < n; i2++) {
            row.push(resolveChaosEntry(t.chaos?.[i2]));
          }
        }
        return ` chaos="${row.map(fmt).join(" ")}"`;
      })
    : [];

  const xforms: string[] = [];
  for (let k = 0; k < order; k++) {
    const rot =
      k === 0
        ? null
        : symmetryRotation(s.symmetry.plane, (2 * Math.PI * k) / order);
    for (let i = 0; i < n; i++) {
      const t = transforms[i];
      const affine = affines[i];
      const merged = mergedVariations(t);
      const weight = t.weight ?? 1;
      // The map's RESOLVED palette slot and blend speed: what it
      // authors, else the same fallbacks the render resolves through
      // (`chaos-game-prepare.ts`'s `prepareChaosGame`), so the file always states
      // outright what we draw. Both key on the BASE map index `i`, never the
      // emitted xform count — every kaleidoscope copy below colors as the map
      // it copies, which is `flame.ts`'s `idx % baseTransformCount` invariant
      // expressed in flam3's vocabulary.
      const color = t.colorIndex ?? derivedColorIndex(i, n);
      const colorSpeed = t.colorSpeed ?? DEFAULT_COLOR_SPEED;
      // Plot opacity, flam3's own attribute and curve: written only below
      // 1 (flam3 reads an absent one as 1), and onto every copy of the map.
      const opacity =
        t.opacity !== undefined && t.opacity < 1
          ? ` opacity="${fmt(Math.max(0, t.opacity))}"`
          : "";

      let coefs: Coefs2D;
      let post = "";
      // The map's own post-affine (`Transform.post`, read back from a
      // nonlinear xform's post= on import), in flam3's spelling. An
      // affine-only map never carries one here: the import folded its post
      // into the coefficients exactly, and this loop's affine branch below
      // writes the rotation back the same way.
      const userPost: Coefs2D | null = t.post
        ? {
            a: t.post.m[0],
            b: t.post.m[3],
            c: t.post.m[1],
            d: t.post.m[4],
            e: t.post.t[0],
            f: t.post.t[1],
          }
        : null;
      // flam3 has ONE post= slot and ours must carry the copy's whole POST
      // stage — the copy rotation applied AFTER the user post, the engine
      // ordering (affine -> variations -> post -> rotation). Copy rotation
      // OUTER is what makes a flam3 render reproduce it: flam3 applies its
      // post after the variation sum, exactly where our stage sits.
      const rotCoefs: Coefs2D = {
        a: rot === null ? 1 : rot[0],
        b: rot === null ? 0 : rot[3],
        c: rot === null ? 0 : rot[1],
        d: rot === null ? 1 : rot[4],
        e: 0,
        f: 0,
      };
      if (rot === null) {
        coefs = affineToCoefs(affine.m, affine.t);
        if (userPost !== null) {
          // Copy 0: no rotation to compose — the map's own post is the
          // whole stage.
          post = ` post="${coefsAttr(userPost)}"`;
        }
      } else if (isAffineBlend(merged) && userPost === null) {
        // Affine map, no post: the copy's rotation composes into the
        // coefficients exactly (rotate the linear block and the
        // translation) — the cheapest spelling, unchanged.
        const m = mul3(rot, affine.m);
        const tx =
          rot[0] * affine.t[0] + rot[1] * affine.t[1] + rot[2] * affine.t[2];
        const ty =
          rot[3] * affine.t[0] + rot[4] * affine.t[1] + rot[5] * affine.t[2];
        coefs = affineToCoefs(m, [tx, ty]);
      } else {
        // Nonlinear map, or an affine map carrying a real post: the copy's
        // rotation can no longer fold into the coefficients (a post in the
        // way would flip the composition order), so the whole POST stage —
        // rotation composed over the user post — exports into flam3's one
        // post= slot.
        coefs = affineToCoefs(affine.m, affine.t);
        const stage =
          userPost !== null ? composeCoefs(rotCoefs, userPost) : rotCoefs;
        post = ` post="${coefsAttr(stage)}"`;
      }

      xforms.push(
        `    <xform weight="${fmt(weight)}" color="${fmt(color)}"` +
          `${colorSpeedAttrs(colorSpeed)}${opacity}` +
          `${hasChaos ? chaosAttrs[i] : ""}` +
          `${variationAttrs(t)} coefs="${coefsAttr(coefs)}"${post}/>`,
      );
    }
  }

  if (finalAffine !== null && s.finalTransform) {
    // The lens's color pair, RESOLVED (`resolveFinalColor`): an absent
    // speed is written as 0 — no recolor, what we draw — rather than left
    // off, which flam3 would read as its own default 0.5 and pull every
    // plotted point halfway toward this slot.
    const finalColor = resolveFinalColor(s.finalTransform);
    // The lens's own post-affine rides flam3's post= the same way a base
    // map's does (the lens never carries a copy rotation — symmetry does
    // not rotate the final transform — so its post is the whole stage).
    const lensPost: Coefs2D | null = s.finalTransform.post
      ? {
          a: s.finalTransform.post.m[0],
          b: s.finalTransform.post.m[3],
          c: s.finalTransform.post.m[1],
          d: s.finalTransform.post.m[4],
          e: s.finalTransform.post.t[0],
          f: s.finalTransform.post.t[1],
        }
      : null;
    xforms.push(
      `    <finalxform color="${fmt(finalColor.index)}"` +
        `${colorSpeedAttrs(finalColor.speed)}` +
        `${variationAttrs(s.finalTransform)}` +
        ` coefs="${coefsAttr(affineToCoefs(finalAffine.m, finalAffine.t))}"` +
        `${lensPost !== null ? ` post="${coefsAttr(lensPost)}"` : ""}/>`,
    );
  }

  // The header frames what the camera SHOWS when flam3 can show it (a
  // straight-on view of the z = 0 plane from −z — every imported genome's
  // pose, see flam3CameraFromPose); anything else re-fits the attractor from
  // the probe, as every export did before the camera was carried.
  const shown =
    s.camera !== undefined ? flam3CameraFromPose(s.camera, aspect) : null;
  if (s.camera !== undefined && shown === null) {
    warnings.add(
      "The view has no flam3 equivalent (flam3 draws the XY plane seen from −z) — framing re-fit",
    );
  }
  let header: Flam3Camera;
  if (shown !== null) {
    header = shown;
  } else {
    const framing = probeFraming(s, { ...s.symmetry, order });
    header = {
      width: EXPORT_SIZE,
      height: EXPORT_SIZE,
      centerX: framing.centerX,
      centerY: framing.centerY,
      pixelsPerUnit: Math.round(framing.scale * 100) / 100,
      rotateDeg: 0,
    };
  }
  const rotateAttr =
    fmt(header.rotateDeg) === "0" ? "" : `rotate="${fmt(header.rotateDeg)}" `;
  const flameAttrs =
    `name="${escapeXml(name)}" version="fractal-explorer" ` +
    `size="${header.width} ${header.height}" ` +
    `center="${fmt(header.centerX)} ${fmt(header.centerY)}" ` +
    `scale="${fmt(header.pixelsPerUnit)}" ` +
    rotateAttr +
    `background="0 0 0" ` +
    `brightness="${fmt(
      flam3BrightnessFromExposure(
        s.flame.exposure,
        s.flame.gamma,
        flam3FrameArea(header.width, header.height, header.pixelsPerUnit),
      ),
    )}" ` +
    `gamma="${fmt(s.flame.gamma)}" ` +
    `vibrancy="${fmt(s.flame.vibrancy)}" ` +
    // Always written: flam3 defaults an absent attribute to -1 (our classic
    // clip), but other renderers need not, so the file says which it is.
    `highlight_power="${fmt(s.flame.highlightPower ?? -1)}" ` +
    `supersample="${fmt(s.flame.supersample)}" ` +
    `estimator_radius="${fmt(s.flame.estimatorRadius)}" ` +
    `estimator_minimum="${fmt(s.flame.estimatorMinimumRadius)}" ` +
    `estimator_curve="${fmt(s.flame.estimatorCurve)}" ` +
    `palette_mode="${exportPaletteMode(s)}"`;

  const xml =
    `<flames name="${escapeXml(name)}">\n` +
    `  <flame ${flameAttrs}>\n` +
    `${xforms.join("\n")}\n` +
    `${paletteBlock(s, n)}\n` +
    `  </flame>\n` +
    `</flames>\n`;

  return { xml, warnings: [...warnings] };
}
