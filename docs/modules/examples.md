# `src/examples/` — the ready-made scenes

What the preset menu offers.

- `presets-*.ts` — default + named systems (`fourFinishes` is the FINISH
  showcase: four corner maps under a boxfold lens, three finishes and
  one deliberately UNAUTHORED control, since a showcase that authors
  every map cannot show what absence renders), plus
  `christmasTree` and `snowCrystal`, which are no `Preset` keys: they are the
  shapes of two ready-made scenes (`surface-lighting-starters.ts`), plus
  `Partial<Record<Preset, …>>` SIDE TABLES main.ts's preset handler
  consumes: `PRESET_RENDER_HINTS`
  (the renderer a preset was authored for), and `PRESET_FINALS`
  (the plot-time lens a composition is built around;
  ABSENT MEANS CLEAR, so no lens survives a preset load into a system
  whose gate refuses one) and `PRESET_PALETTES` (the flame palette a
  composition was chosen with — built-in ids only, flame-hinted presets
  only); and `PRESET_SYMMETRIES` (the kaleidoscope a
  composition IS — today only `foldChainFlower`, whose subject is the
  five-fold query fold — on `PRESET_FINALS`'s ABSENT-MEANS-OFF rule,
  load-bearing in both directions since `analyzeBulbSystem` refuses any
  order above 1 and `analyzeEscapeSystem` refuses one that rotates into
  4D; main.ts also clears the twist, and no entry may carry one),
  `PRESET_TRAPS` (absent means CLEAR), `PRESET_SURFACE_PALETTES`
  (set-never-clear), `PRESET_SPHERE_INVERSIONS` (absent means CLEAR),
  `PRESET_GLASS` (sparse look settings, absent means Clear) and
  `PRESET_VIEWS` (saved camera + 4D rotor/slice landed with the cloud;
  absent means AUTO-FIT). Side tables rather than a wider `PRESETS` signature
  keep every preset from declaring what it does not carry.
  WHERE IT LIVES: the ordered `PRESETS` catalog and the `Preset` type it defines
  are `presets-catalog.ts`. Constructors:
  `presets-flakes.ts` (gaskets, 3D and 4D), `-fern.ts`, `-compositions.ts`
  (xaos, schedule, condensation), `-flame.ts`, `-escape.ts`, `-surface.ts`
  (lenses, finishes, pattern, fold systems) and `-scenes.ts` (the two
  scene-only factories). Side tables and view types: `presets-tables.ts`.
