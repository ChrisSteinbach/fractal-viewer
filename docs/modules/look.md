# `src/look/` — how a scene looks

Colours, palettes, finishes, patterns, light and backdrop.

- `color.ts` — HSL→RGB and five color-mode palettes.
  `buildColorModeLUT`/`writePaletteRampColor` is the ONE ramp definition the
  explorer, solid render, and legend share (4D radius mode included).
  `writePositionColor` is the ONE custom-position definition `buildColors`
  and `accumulateVoxels` share. `fourDRenderColor` is the ONE dispatch from a
  Flame or Solid worker's palette and 4D color mode to its render color.
- `palette.ts` — Iq cosine-gradient palettes (`buildPaletteLUT` → 256×3 LUT)
  - full-resolution `RampPalette` (`{kind:"ramp"}`, up to `MAX_RAMP_ENTRIES`),
    the authored AND imported form of Custom, plus the legacy 2–8-stop
    `CustomPalette` that older documents carry (decodes and renders
    unchanged; converted to a ramp only by an edit). `RampPalette.blend`:
    absent = classic nearest-entry (= flam3 step at 256 entries), `"linear"`
    = flam3 linear, baked into the LUT as each bin's exact mean
    (`buildLinearRampLUT`; verdict in `docs/flame-interop.md`).
    `PaletteSelection` = UI/state, `PaletteSpec` = worker/GPU wire,
    `resolvePalette` = bridge.
- `palette-ramp.ts` — the ramp editor's operations, pure: `seedRamp` (any
  named palette → 256 entries), `editableRamp` (legacy stops → ramp, at edit
  time only), adjust (hue/saturation/brightness/offset against a captured
  base), reverse, range fill, blend, `parsePaletteText` (Apophysis hex /
  flam3 `<color>` list), `sampleRampFromPixels` (arc-length path across an
  RGBA buffer). `rampEntriesFromHex` / `rampEntriesFromIndexed` are the ONE
  entry parsers; `.flame` import calls them. Every output is byte-quantized
  and keeps the blend flag absent when it was absent.
- `glass-settings.ts` — what a scene says about its glass, for the editor and the
  saved scene: `resolveGlass` fills in the defaults, `compactGlass` leaves them
  out again. Absent `colorSource` is By Transform. `samples` is one of
  `GLASS_SAMPLE_CHOICES`, absent at the usual 64. It stands apart from `glass.ts`
  so that a file that only reads a setting does not load the skin, and with it
  the chaos games and Surface's bounds.
- `background-sample.ts` evaluates the analytic gradient or samples the
  top-origin RGBA image at bottom-origin UVs. Glass's comparison and
  Surface's retained-layer compositor share the CPU sampling rules.
- `background-shape.ts` — the backdrop gradient's SHAPE: "given
  a pixel, what is the mix parameter between the two stops", as against
  `background.ts`'s "given a mode, what are the two stops". The ONE
  definition six mirrors used to hold independently — a canvas 2D
  gradient, three byte-identical GLSL `mix(uBgBottom, uBgTop,
clamp(vUv.y, 0, 1))` lines, the WGSL row form, its obliged-byte-exact
  TS prefill mirror, and `surfaceComputeBandStops`, the shape's AFFINE
  INVERSE. Emits `backgroundShapeT` from ONE body TEMPLATE in two shader
  dialects (dialect-parameterized — see below — but still
  ONE shared math text), and mirrors it in TS for the canvas and for
  `backgroundMeanColor` (the shape INTEGRATED AWAY — THREE.Fog carries
  one scalar colour). THE COORDINATE CONTRACT IS THE LOAD-BEARING PART:
  every mirror evaluates at FULL-IMAGE coordinates
  `(pixel + 0.5 + bgOffset) / bgExtent`, a DIVISION by the full extent
  and never a multiply by a precomputed reciprocal, so a capture BAND
  reports where it sits instead of remapping its stops — which is what
  retired `surfaceComputeBandStops` (a linear ramp restricted to a
  sub-rectangle is still a two-stop ramp; nothing else is) and what lets
  a non-linear shape exist at all. THE CONTRACT IS THE WHOLE FRAME'S
  NOW: the compute kernels derive the ray's NDC and the march-start
  DITHER from that same full-image pixel (the cinematic pixel SEED did
  too until the lit transport became deterministic), and a
  capture band traces the WHOLE image's projection rather than a
  sub-frustum, so a banded export is BIT-EXACT and not merely close —
  the dither's per-raster hash phase cost a LIT export 0.408/255 mean;
  both tile gates assert byte equality. `"radial"` is the second
  entry in `BACKGROUND_SHAPES`: a smoothstep vignette reading a
  host-computed `center`/`scale` (`backgroundRadialScale`, per-axis so
  the shape stays circular in real pixels) through the SAME dialect
  `field` accessor (`uBgCenter`/`shade.bgCenter`) both shader mirrors
  and the WGSL `ShadeParams` tail carry — a SHAPE
  orthogonal to `background.ts`'s GRADIENT modes, so every gradient mode can
  be linear or radial and `BackgroundGradient` stays the two-stop pair it
  always was. The per-pixel `"flame"` mode keeps the authored shape dormant
  until a gradient mode is selected again.
  Full measurement record (byte sizes, the two-token dialect divergence,
  the viewport-vs-canvas scale distinction) in
  `docs/surface-glsl-tracers.md`.
- `surface-opacity.ts` — what `Transform.opacity` means to the renderers
  that descend the maps, 3D and 4D alike: the share of what lies behind
  that the map's top-level piece covers, the RAW value
  (`resolveSurfaceOpacity`), by the owner's choice from pictures of it
  beside flam3's deposit curve (`scripts/see-through.harness.ts`).
  THE PICTURE IS A MEAN OF WHOLE FRAMES in linear light. Each frame has a
  faded map fully there or fully gone (`surfaceRootHides`), weighted by its
  opacity, so shadows, floor, reflections and fog fade with the piece, the
  two ends are exactly the solid and the hidden scene, and no kernel or
  tracer carries text for it. `surfaceOpacityStates` lists the frames:
  every there-or-gone combination while `2^n` fits the cap (8, so up to
  three faded maps show through one another), else one shared threshold,
  where each map still covers its own share and equal opacities share a
  frame. A drag's preview caps at 3. Antialiasing carries the states
  (`surfaceOpacityPasses`): whole rounds, so a settle at 8 samples costs
  what it did. State 0 hides the least and its estimates bound every other
  state's, which is what keeps the empty-space grid valid for all of them.
  The compile gate (`surfaceHasRootOpacity`) follows the AUTHORED field,
  an explicit 1 included, so a fading timeline leg keeps one program.
- `surface-finish.ts` owns the finish domain, absent-means-classic
  (the fixed formula's values; shininess floor 0.01), the compile
  predicate, ONE both-dialect shader body; classic bytes pinned.
  Finish persists/morphs/mutates like fold lengths; random-system
  never rolls it. For exact sphere transport, see
  `docs/surface-dielectric-transport.md` and `surface-dielectric.ts`.
  Cinematic rigs (`surface-lighting.ts`): ONE both-dialect emitter,
  unresolved rays dark;
  NO PARTICIPATING MEDIUM (measured cost; a look call). DETERMINISTIC
  DISKS: a centre-ray penumbra and exact on-axis irradiance, because
  per-pass disk sampling read as grain (owner look gate, 2026-12-08); the
  classic tracers' own AO and fog apply under a rig. Record:
  `docs/cinematic-surface-lighting.md`.
- `background.ts` — the scene backdrop: `BACKGROUND_MODES` vocabulary
  (dark/haze/auto/flame/custom, extensible for curated presets);
  `resolveBackground` is the ONE mode→(top, bottom) definition every
  renderer/capture/compute-spec path shares. `"auto"` is
  the palette-linked backdrop: `autoBackground` darkens two
  `buildPaletteLUT` samples into disjoint luminance bands
  (`AUTO_BACKGROUND_TUNING` pins the curve; legacy/no-gradient palettes
  keep dark), `on-screen.ts`'s `activeScenePalette`/`resolveSceneBackground`
  pick the tracked palette per render mode (coarse on purpose), and
  scene-backdrop.ts's `trackAutoBackground` re-derives on palette edits and
  render-mode landings — persisted as the MODE alone, never baked colors.
  `"flame"` selects a transient, low-budget 2D echo generated from the
  current system; only that mode id persists, never its bitmap, seed, blur,
  or budget. `lerpBackground` + `BackgroundTween` are the gradient-only
  replace-load crossfade, a fourth motion beside the system morph/camera/4D rotor
  glides — the SHAPE below is deliberately not part of it (no meaningful
  midpoint between linear and radial; it pops to the target's at the
  leg's first push). Persists via `persist.ts`, whose decoder doubles as
  the legacy migration (absent field + aerial style → haze). Pure,
  tested. `BackgroundParams.shape` is ORTHOGONAL to the gradient modes —
  the gradient SHAPE (`look/background-shape.ts`'s vocabulary) their
  two stops paint through, absent means `"linear"` byte-identical
  to every document predating it. `scene.ts`'s Shape select
  (`setBackgroundShape`) and `pushBackground` read it the same way the
  Background select reads `mode`.
