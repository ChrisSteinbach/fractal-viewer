/**
 * The flam3/Apophysis `.flame` XML codec — file interop with the
 * wider fractal-flame ecosystem, sitting beside `scene-file.ts`'s JSON
 * envelope as a second import/export format.
 *
 * The mapping is exact where the vocabularies genuinely coincide, and an
 * explicit, warned approximation where they don't — see
 * `docs/flame-interop.md` for the full correspondence table. The load-bearing
 * facts:
 *
 *  - A flame xform's `coefs="a b c d e f"` applies `x' = a·x + c·y + e`,
 *    `y' = b·x + d·y + f` (column order, like an SVG matrix). Our
 *    {@link Transform} parameterizes the FULL 2D affine group through
 *    `M = R·diag(scale)·U` (rotation + per-axis scale + shear), so any coefs
 *    matrix imports EXACTLY via QR decomposition — θ from the first column,
 *    per-axis scales, and the one in-plane shear component. Imported maps pin
 *    `scale.z = 0` (and every z field to 0), so the orbit lives in the
 *    `z = 0` plane where our 3D variation lifts reproduce flam3's planar
 *    formulas bit-for-bit.
 *  - Ninety-nine of our one hundred and four {@link VARIATION_TYPES} — every
 *    variation flam3 3.1.1 defines — ARE flam3 variation
 *    names, with matching formulas at nonsingular `z = 0` points and the same
 *    unnormalized weighted-sum blend (`variations.ts`'s `composeVariations` ≡
 *    flam3's variation sum), so those pass through by name in both directions.
 *    Thirty-nine parameter-bearing families carry their values through flam3's own
 *    names (`julian_power`, `curl_c1`, `bipolar_shift`, `pdj_a`,
 *    `rectangles_x`, `rings2_val`, `radial_blur_angle`,
 *    `perspective_dist`, `super_shape_n1`, `waves2_freqx`, `disc2_rot`,
 *    `ngon_sides`, `pie_slices`, `wedge_sph_count`, …); `pre_blur` carries
 *    only its weight;
 *    `rings`, `waves`, `fan` and `popcorn` read the xform's own coefs, as
 *    flam3's do; isolated
 *    poles use `variations.ts`'s documented finite extensions. The
 *    other five — the Mandelbox fold family and the two escape-time power
 *    maps — are ours, not flam3's; see `docs/flame-interop.md` for the
 *    round-trip consequences (the folds' `minRadius`/`fixedRadius`/
 *    `boxLimit` have no XML slot at all and export with a warning whenever
 *    they're not the classic lengths; the flam3 parameter fields round-trip
 *    losslessly through their own attributes).
 *  - flam3's `<finalxform>` is a plot-time lens that never feeds back into
 *    the orbit — exactly our `finalTransform`, color included: its
 *    `color`/`color_speed` recolor the PLOTTED point only (`chaos-game.ts`'s
 *    `resolveFinalColor`). A lens with neither speed attribute imports at
 *    flam3's own default speed 0.5, since our absent final speed means 0.
 *  - An xform's `color` is a palette COORDINATE, not an RGB triple: the slot
 *    a flame's structural color coordinate is pulled toward whenever the map
 *    is picked, at the map's `color_speed` (deprecated spelling: `symmetry
 *    = 1 - 2·speed`). Those are exactly `Transform.colorIndex` /
 *    `Transform.colorSpeed` — same `[0, 1]` range, same blend
 *    `c ← c·(1 - speed) + color·speed` (`flame.ts`'s `accumulateFlame`) — so
 *    a file's authored color structure crosses in both directions.
 *  - An xform's `opacity` is `Transform.opacity`: the map still iterates,
 *    and only its deposit is weighted, through flam3's own
 *    `adjust_percentage` curve (`chaos-game.ts`'s `resolvePlotWeight`), so
 *    a helper map at 0 stays hidden and a half-visible one plots as dimly as
 *    flam3 draws it. A `<finalxform>`'s `opacity` is flam3's probability of
 *    applying the lens at all; ours always applies, so a partial one warns.
 *
 * Import (`decodeFlameFile`) is a never-throwing trust boundary in the same
 * mold as `scene-file.ts`'s `decodeImportFile`: anything unusable becomes
 * `null` (not a flame file at all) or a dropped flame with a warning, never
 * an exception. Every `encoded` string it returns has been round-tripped
 * through `decodeScene` and found loadable. Unsupported flam3 features
 * (xaos, post on a nonlinear xform, variations we don't implement) degrade
 * with human-readable warnings rather than rejecting the file, and a
 * concatenated multi-flame file — several complete `<flame>` roots back to
 * back, the shape Electric Sheep's genome servers served — is repaired by
 * wrapping the text in `<flames>`, so every flame in it imports instead of
 * the file being rejected for having more than one root.
 *
 * Export (`encodeFlameFile`) writes the system's XY shadow: exact for z-flat
 * systems — including anything imported from a `.flame` in the first place —
 * and a warned flattening for genuinely 3D/4D ones. Kaleidoscope copies are
 * baked into explicit xforms (composed into `coefs` for affine maps, a
 * `post` rotation for nonlinear ones), which is also how flam3's own
 * symmetry macro materializes. Per-xform colors are written RESOLVED — a
 * map's authored `colorIndex`/`colorSpeed` or the fallbacks the render itself
 * resolves through — so the file states what we draw rather than what we
 * store.
 *
 * This file is the codec's public door. The attribute vocabulary is in
 * `flame-file-vocabulary.ts`, the 2D coefs math in `-coefs`, the camera,
 * brightness and export framing in `-framing`, the XML values in `-xml`, and
 * the two directions in `-import` and `-export`.
 *
 * DOM note: the importer uses `DOMParser`, so unlike `scene-file.ts` it is
 * browser-tied (tests run under jsdom); that is why it lives in `src/app/`
 * and not the dependency-free `src/fractal/`.
 */
export {
  decodeFlameFile,
  type DecodedFlameFile,
  type DecodedFlameScene,
} from "./flame-file-import";
export { encodeFlameFile, type FlameFileExport } from "./flame-file-export";
export { KNOWN_XFORM_ATTRS } from "./flame-file-vocabulary";
export {
  FLAM3_BRIGHTNESS_AREA_GAIN,
  FLAM3_BRIGHTNESS_KAPPA_FALLBACK,
  flam3BrightnessFromExposure,
  flam3CameraFromPose,
  flam3CameraPose,
  flam3ExposureFromBrightness,
  flam3FrameArea,
  readFlam3Camera,
  type Flam3Camera,
} from "./flame-file-framing";
