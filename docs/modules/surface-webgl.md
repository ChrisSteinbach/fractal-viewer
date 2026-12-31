# `src/surface/` — the WebGL path

The WebGL Surface tracer: the interaction tier, the strip pump that bounds every trace, and the GLSL tracers (3D and 4D).

- `surface-scene.ts` — one Surface owner per canvas. The host supplies the
  renderer and camera, live viewport and scene inputs, centered capture
  and overlay drawing. The operations below use the same typed receiver.
  Only a background change with a retained layer, its trace background
  and no traced lighting can repaint without retracing.
- `surface-scene-systems.ts` installs and retargets the 3D and 4D materials.
  Grid tickets expire on replacement. Changing a live view and delivering a
  grid both respect the capture hold.
- `surface-scene-compute.ts` places the compute systems and builds the
  camera, focus and frame inputs. `surface-scene-core.ts` shares depth
  budgets, background snapshots and the final composite between engines.
- `strip-queue.ts` — every WebGL trace goes to the card through this one
  queue, in bounded submissions with one fence accounting. The two drains
  differ in how they wait. A present owes a refill even if the next tick misses
  another deadline. Context loss is checked before and after each batch,
  including a synchronous last strip. Unpriced work yields after its first
  turn budget. Cancellation bounds the wait and passes pending fences to the
  next job's backlog. Each caller retires its own job once.
  A timer observes the last fence when frames are slow. A delayed observation
  can raise the worst price with confirmed busy time and leaves earlier
  estimates in place.
  It knows the card and the page by two interfaces, and has no idea what a
  strip draws: 3D and 4D, every formula and every light are the same to it.
  Tested on a stand-in card with a clock of its own (`strip-queue.fixture.ts`),
  which proves the bookkeeping and no driver.
- `strip-job.ts` — a picture on its way through that queue: its plan, what has
  been measured of it, which strips the card still has, and how it is paced
  (preview, settle, save). `newStripJob` is the one place that opens a job.
  Its coverage counts only finished pixels of its own.
- `strip-prices.ts` — what a pixel may cost before any strip is measured, by
  the class of the system, its light and the evidence chain. A lit strip is
  also bounded in pixels, harder for folds and in 4D.
- `surface-scene-strips.ts` is that card and page in WebGL and the browser.
  `surface-scene-common.ts` holds what the scene's files share, and the trace
  costs: they keep the preview prior across pose changes and discard the
  full-frame cost when the pose changes. `surface-scene-policy.ts` says what a
  settle does after a round, and keeps a lost context from publishing a census.
- `surface-scene-preview.ts` owns preview passes and progress. `surface-scene-settle.ts` probes the program, accumulates
  complete passes and records the ray census in the sample sequence.
- `surface-scene-pictures.ts` holds the WebGL sample sequence, compute
  picture and last displayed source. A save beside an open panel gets its
  own picture. The WebGL sequence releases scratch arrays before the swap
  and retains its target, mean, light, sample position, dimensions, background
  and ray census as a unit. The compute picture includes both textures,
  blur, light and the obligation to encode classic bytes. Restoration runs
  even if setup or delivery throws, before the PNG promise settles. The
  shared display owns the uploaded exposure texture and repaint request.
- `surface-scene-capture.ts` presents compute frames and saves both engines.
  A centered capture lifts the live picture and restores it on exit, including
  cancellation. Existing scene tests use the real Surface owner with a test
  camera and renderer through `scene-surface.fixture.ts`.
- `render-tier.ts` — surface-mode interaction tier: invalidated
  frames trace a cheap preview into an offscreen target at an adaptive
  (scale, depth) rung picked from measured trace cost
  (`createPreviewGovernor`, EMA + hysteresis + a ≥250ms panic drop; starts
  at the shipped 0.3, climbs to full scale on capable GPUs — 4D
  auto-tumble sessions, which never settle, now sharpen instead of
  staying pinned soft; depth couples to scale via `previewMaxDepth`, the
  contraction-aware clamp, so finer rungs trace deeper and the
  core-ball bug cannot return in adaptive form). March/shadow/AO budgets +
  hit floor per tier — uniform writes only, shader bodies untouched; hit
  ACCEPTANCE is tier-independent (`uAcceptPixelEps`, the settle
  frame's pixel footprint, drives the hit test/grid proof/DE cutoff in
  every tier — a preview coarsens sampling, never acceptance; the
  buffer-scaled eps had rendered fold-DE plateau bands as phantom box
  faces at coarse rungs); after `TIER_SETTLE_MS` of quiet the full-quality
  frame renders as an interruptible strip job (see `strip-planner.ts`).
  The ladder's 0.1/0.07 emergency rungs exist for fold-frontier
  DEs — each buys ~2x fewer rays AND a shallower depth clamp.
  Capture/offline
  `force` frames stay full. Pure, tested, injected clock.
  Pictures in real light have a control of their own
  (`createLearningPreviewGovernor`), because their time does not follow their
  size: MEASURED on a 4D sponge (RX 7900 XTX), a ninth of the pixels took 90 ms
  where the whole picture took 110. It remembers what each rung took and goes
  coarser only as far as every rung on the way made pictures a fifth quicker. It
  used to judge that by a line through two rungs, to what a picture of no size
  would take. Quick first pictures set that too high, and a room stayed at 0.75
  of the size with 77 ms although 0.55 took 45 to 50. While only one rung is
  known and its pictures are not really slow, it tries a finer one first: going
  down first left a 4D turn small for a second although every size took 40 ms.
  If they are slow it goes down two rungs at most before it judges what size
  buys: straight to the smallest, the slowest 4D preset showed pictures 84
  pixels wide that were hardly quicker than those of 180.
  Its budget is 40 ms, a film's 25 pictures a second, and 80 ms from 0.22 of the
  size down, where a coarser picture would show little of the shape. It gives
  way at 1.3 times that. With 33 ms, a turning 4D room went down to 0.4 of the
  size.
  WHAT ELSE THE MACHINE DOES LOOKS LIKE A COST OF SIZE. MEASURED in a pane of
  240x150: pictures of 25 ms and then of 38 at every size, so a quick spell at
  one rung and a slow one at the next said that size buys time. Of 20 drags two
  ended at 0.3 of the size for nothing, 4.7 levels from the finished picture
  instead of 0.9, and one at 0.55. So it goes coarser only after 600 ms of slow
  pictures (at once if they take over 250 ms, or if the rung was only tried),
  leaves a coarse rung again as soon as it is hardly quicker than a finer one
  was, and tries a finer rung that it expects to be too slow after 1 s, or after
  4 once it knows three. Twice or half the time at a rung means another view,
  and all the rest is forgotten. In simulated drags of the same kind none ended
  coarse; 12 to 38% did before.
- `strip-planner.ts` — bounds every WebGL trace, previews included (closing
  the i915 preview-hang path); compute bounds its own submissions.
  Seeds unbind destination textures from all samplers: uniform branches
  cannot prevent feedback validation. A lost context ABORTS the job — a
  dead context's draws are silent no-ops and its cleared target reads as
  a false 100% miss (the SwiftShader balloon verdict's actual mechanism).
  Evidence: `docs/surface-strip-pipeline.md`.
  Units are PIXELS, not rows: a strip is a
  row-major pixel interval rendered as 1-3 scissor rects under ONE fence,
  so fold strips shrink below a row's cost. The probe is sized from a
  per-px cost prior — the measured preview cost when one exists, else a
  pessimistic fold-class prior, else the legacy rows fraction for affine
  (the unprimed 3-row probe at full resolution was the
  kernel-confirmed i915 preemption hang) — then strips scale toward a
  per-tier `targetMs` of measured GPU time each, measured by a
  forced-completion 1x1 readback and NOT `gl.finish()`, which some
  command-buffer paths return from before execution. Measurement scaling
  is blind to the fold+grid frames' cheap/expensive bimodality, so every
  strip is ALSO capped at `STRIP_WORST_CASE_CAP_MS` of worst-case
  predicted cost.
  THE EVIDENCE CHAIN: the price starts
  at a class-pessimistic ms/px, RATCHETS up as the job's own measurements
  reveal worse pixels, and chains across job re-arms via surface-scene-preview.ts. A
  COMPLETED job's whole-frame observation REPLACES the floor in BOTH
  directions (x10 tier-gap safety) — down matters, or a measured-cheap
  fold system stays pinned at class-floor micro-strips whose readback
  overhead dissolves its settle — while partial jobs only RAISE.
  Relaxation lives exactly ONE completed-preview->settle handoff (a
  superseded job = the pose moved = stale evidence dies).
  Measurements reach the ratchet through a measurement-time
  `observe(ms, px)` door as well as `next()`'s sizing-time one (a job's
  LAST measurement otherwise never reaches a sizing call at all).
  Capture observations are RAISE-ONLY and may never own the floor,
  with one exception: a COMPLETED capture may SEED an EMPTY
  chain, since offline export is the one caller that never fills it
  otherwise — seed, never replace, and safe in the direction it can be
  wrong, an export-scale trace reading HIGH.
  THE PUMP IS PIPELINED (a measured A/B verdict): every sync point on the
  Iris/ANGLE stack costs the same tax REGARDLESS of the work behind it
  (`SURFACE_STRIP_SYNC_TAX_MS`), so strips go out as individually FLUSHED
  draw groups (the watchdog's preemption boundaries) fenced only per
  ~`SURFACE_STRIP_FENCE_GROUP_MS` of predicted work; batch measurements
  SUBTRACT the tax to price MARGINAL trace work — and a FLAT subtraction
  alone ratchets one-way into a 1px absorbing state (the doc carries the
  measured collapse), which is why the planner carries the COMPUTE arm's
  two-term model (`surface-compute-batches.ts`'s `ShadeHitCost`):
  `interceptMs` + `px * marginalMsPerPx`, each measurement's
  surprise split BY WIDTH so a narrow batch charges the INTERCEPT,
  sizing off the marginal alone, the marginal's RISE rate-limited
  (deliberately the strip-shrinking direction), and a
  sane-unit floor `STRIP_MIN_PX` instead of one pixel. THE CLAMP ORDER
  IS SAFETY-CRITICAL: model, growth cap, floor, then
  `STRIP_WORST_CASE_CAP_MS` LAST — wherever floor and cap disagree the
  CAP WINS, because an unbounded strip draw is the kernel-confirmed
  i915 preemption hang. DO NOT tune the
  tax constant instead — that only moves where the same ratchet engages;
  strips of a row or more row-snap to a single scissor rect (a
  per-DRAW fixed cost tripled under 3-rect strips); and the canvas blit
  rides PRESENT-ON-DRAIN gaps (presents share the strips' GL queue). The
  pipelined refill bounds its in-flight queue at a queue price on
  TYPICAL-cost class floors (the fold PRIOR, not the fold WORST
  constant), raised live by the job's own ratchet and capped at one
  `STRIP_WORST_CASE_CAP_MS` of mispredicted work. No-prior jobs (affine)
  keep the legacy sync-collapse — serial joined strips completing whole
  light jobs in one call, escaping to the pipeline past
  `SURFACE_STRIP_SYNC_ESCAPE_MS`.
  Capture/offline export runs the SAME pump, differing only in
  how it WAITS between calls: the synchronous one (offline export,
  thumbnails) blocks on ONE whole-queue readback per queueful, the
  yielding one (the Save-PNG) hands the main thread back on rAF,
  timer-backstopped at a frame; a bounded macrotask spin when hidden. A capture job never presents (the export-scale target must not
  reach the canvas), ADOPTS the fence backlog like the live jobs, and
  winds its own queue down before returning from an abort (no export
  leftovers outlive the export). THE SYNCHRONOUS DRAIN RETIRES FENCES
  WITHOUT POLLING after its readback; WebGL forbids observing newly
  signaled fences within one task.
  COST CEILINGS ARE THE SYNCHRONOUS DRAIN'S ALONE — offline
  export and thumbnails, the callers that freeze the tab and offer no way
  to stop it. There, measured evidence predicts the frame up front (never
  the class prior, which would refuse every fold export sight unseen) and
  refuses past `SURFACE_CAPTURE_PREDICT_CEILING_MS` (120s); the drain
  itself aborts past `SURFACE_CAPTURE_SPEND_CEILING_MS` (60s) of real
  spend; both throw `SurfaceCaptureCostError` — the offline exporter
  fails the run, the thumbnail path falls back to the explorer render.
  THE INTERACTIVE SAVE-PNG IS REFUSED NOTHING: its modal discloses
  measured coverage, its Cancel works, and the drain yields, so a
  prediction deciding for the user is the patience-guessing the
  truncated-preview regression already reverted one tier over.
  THE STANDING VERDICT IS NO AUTOMATIC GIVE-UP (two reverted truncation
  attempts and the user's own call): the settle always ARMS however
  expensive the frame — bounded strips grind visibly and
  interruptibly — and the preview always runs to COMPLETION, with
  `surfaceRenderProgress()` and the surface progress row disclosing
  honest coverage (naming its engine) so the user decides. The
  unbudgeted completion pass carried the same line across the WebGPU
  seam.
  THE COALESCING RULE: `renderSurface("preview")` ARMS a fresh job, so
  the tick (`surface-frames.ts`) COALESCES like the compute loop instead of
  re-arming per invalidation — while a job is in flight an invalidation
  STEPS it, latched in `scene.needsRender` so the next arm takes the
  freshest camera. Pose coherence is free (`armSurfacePreview` snapshots
  the camera into uniforms, so a multi-frame job traces ONE pose).
  Fold surface sessions gate their first frame on `compileAsync` of the
  fold tracer program (long links off the critical path where the driver
  offers `KHR_parallel_shader_compile`); THE COMPILE MESH MUST
  MIRROR FullScreenQuad's position+uv triangle or the draw links a second
  program variant, and the gate defers activate()'s guide/selection
  refresh so no other re-link joins the driver's compile queue behind it.
  Gated by `scripts/capture-export.verify.mjs`,
  `scripts/capture-drain.probe.mjs` and `scripts/surface-tier.verify.mjs`
  (whose mid-drag softness check is that rule's);
  `scripts/fold-settle-park.repro.mjs` and `?surfacetrace` sit one module
  over.
  `tiling-balloon.verify.mjs` and `native-gl-trace.*.mjs` observe this without
  added GL calls. Pure, tested. Evidence and the remaining backend boundary
  are in `docs/surface-strip-pipeline.md`.
- `surface-material.ts` — the 3D tracer's material: placeholder uniforms and
  the classic variant's source. The rest of the tracer is the
  `surface-material-*.ts` modules listed below, whose shared record follows.
  GLSL3 full-screen-quad sphere tracer mirroring
  `surface-de.ts`'s `estimateDistanceRefined` line for line, the same
  oracle discipline as `chaos-gpu.ts`; BASE maps packed into fixed-size
  (24-slot) uniform arrays, with kaleidoscope sectors swept from three
  scalar uniforms, so symmetry
  order no longer counts against the cap. Callers gate eligibility on the
  bare active-map count first, so an over-cap count throws here rather
  than degrading silently — and since the 24/48 split a 25..48-record 3D
  system is compute-only, so only ≤24 records ever reach this arm.
  Live map/escape/lens posts share compile-gated 1600-B `SurfacePosts3`
  (inverse for descent/lens, forward for escape); absence stays byte-exact.
  Browser gate: `scripts/surface-post.verify.mjs --display=:0`.
  VARIANT ARMS, resolved by `surfaceFragmentFor`: `SURFACE_FINISH`
  (per-map authored finishes over `uMapFinishA/B`, composing with EVERY
  variant in both dimensions; the 4D pair rides the `SurfaceMaps4`
  std140 block as UNCONDITIONAL members so the layout never moves on a
  define flip, and every recompose site threads the define);
  `SURFACE_HIDDEN` (a map or emitter that authors an opacity, in both
  dimensions:
  six `vec4` lanes in 3D, the trap array's spare `y` in 4D, so no std140
  offset moves; absent is byte-identical, and WHICH map is hidden is a
  uniform, so only the first such map and the last relink. A faded map is
  drawn as several frames that differ in that uniform alone:
  `installSurfaceOpacityStates` keeps them on the material and
  `setSurfaceRootHidden`/`4` points the tracer at one. Settles, captures and
  forced frames fold them into the antialiasing mean and present nothing
  before every state has landed once; a preview blends them on the GPU,
  `createSurfaceOpacityMixMaterial`, into its own target);
  `SURFACE_FOLD_LENS`
  (the descent bodies rename to `surfaceDECore`, the wrapper
  owns the public `surfaceDE` overloads mirroring `descendLens`, and the
  cores' own `uFinal*` lens uniforms pack IDENTITY while the wrapper
  applies the real lens from `uLens*`); `SURFACE_ESCAPE`
  (`escape-de.ts`'s forward loop) and `SURFACE_BULB` (`bulb-de.ts`'s
  forward triplex-power loop), which each replace the
  descent bodies WHOLESALE and are therefore ALTERNATIVES —
  `surfaceFragmentFor` REFUSES the pair, and the bulb arm's `uBulb*`
  uniforms are declared INSIDE it so no other variant pays their bytes;
  `SURFACE_GROUND_PLANE` (an infinite one-sided floor below
  the session ball, its `shadeGroundPlane` entry mirroring the WGSL arm
  term for term, called from all three miss exits, composing with every
  variant except the balloon, which throws — no horizon inside the
  shell); and `SURFACE_BALLOON`. Since compute became the preferred
  tracer, the escape, bulb and fold-lens arms are the FALLBACK arms
  (`?surfacegl` / no adapter / device loss).
  The escape arm CYCLES the whole formula chain: one
  `uEscM`/`uEscT`/`uEscParams` slot per link declared INSIDE the arm,
  `uMapCount` the link count, `uMaxDepth * uMapCount` single-link steps
  so `uMaxDepth` keeps meaning PASSES, and `uSymOrder`/`uSymPlane`
  driving `foldQuerySector` once before the orbit. A link may be a POWER
  map, which cost three things and no layout change: the
  fold pair's `kind != 2` / `kind != 1` tests are exhaustive by NEGATION
  over {1, 2, 3}, so kinds 4 and 5 sit behind a `kind < 4` GUARD rather
  than beside them (unguarded, kind 4 satisfies both and runs both
  folds); `bulbPow8` is DUPLICATED from the `SURFACE_BULB`
  arm character for character, because neither alternative can see a
  definition emitted inside the other (a test diffs the two bodies so
  the copy cannot drift); and `uEscLogForm` is a SCALAR, not a params
  tail, because the estimate form is ONE number per CHAIN read after the
  orbit — per-link would put a step across every boundary between the
  two forms.
  THE STRIP IS A SIZE RULE, not the plane arm's private habit:
  `surfaceFragmentFor` strips any resolved source past
  `SURFACE_GLSL_STRIP_BYTES` (64KB) through `stripGlslSource`, a
  whole-source comment/indentation strip emitting the identical token
  stream. The cliff is real — Mesa crashes around 80KB — and a size
  threshold is the honest predicate for a size cliff, where a hand-kept
  list of which variants strip drifts the next time one grows a
  paragraph. MEASURE BEFORE ADDING THE NEXT PARAGRAPH — the strip
  threshold is on the RESOLVED source, the ~80KB cliff on what
  `surfaceFragmentFor` actually EMITS:
  `surfaceFragmentResolvedFor(escape, lens, balloon, plane, bulb).length`
  against `SURFACE_GLSL_STRIP_BYTES`, and `surfaceFragmentFor(...).length`
  against the cliff. The finish arm flips ONE strip status
  (escape+balloon, benign); the 2026-09-27 refinedCert-head restore
  crossed 4D PLAIN too — every arm strips, the benign event the watch
  predicted.
  Orbit-trap color blends descent choices TOP-DOWN (depth-0 copy
  dominates, flam3's convention); the per-level decay is the
  Color speed slider (default 0.5 = that original fixed behavior), and
  the rings/sheets sources ride the same hit-info descent. The
  march samples `surface-grid.ts`'s floors (NEAREST 3D texture) before
  paying a descent: a floor above `uAcceptPixelEps` — the
  tier-pinned acceptance eps, NOT the buffer-scaled
  `uPixelEps` — is both a no-hit proof and a safe stride, damped by the
  same `uStepScale` as analytic steps; gridless marching stays the
  always-correct fallback. Skips drain their own whole-ray cap
  (`SURFACE_GRID_SKIP_CAP`), never the analytic march budget, and the
  full-tier budget is 160 (raised from 96, which starved rays that
  thread gaps or graze faces into dropout speckle — measured + healed
  in `scripts/erosion-repro.harness.ts`). The three shading taps
  (normal/shadow/AO) ride the value form, which fold systems route to
  `surfaceDEProbe` — a narrower instantiation of the SAME fold-descent
  template (the probe-width verdict on the fragment path; one text
  two names, march/hit acceptance stay width 12). Its width is the driver
  define `SURFACE_SHADE_W`, the system's own (`surfaceShadeDeWidth`), so a
  swap that changes it relinks. The fold-lens variant
  deliberately carries no probe — the port was left undone when the
  surface-optimization seam closed.
  OUTPUT ALPHA IS THE COVERAGE FLAG AND MUST NEVER REACH THE
  CANVAS: three r163+ creates the canvas `alpha: true`
  unconditionally (the renderer's `alpha` param only picks the clear
  alpha), so a coverage-0 miss reaching the compositor ADDS the page's
  own `--bg` to the pane — the whole of the two 4D arms' measured IoU
  divergence, and an alpha hole in every WebGL surface Save-PNG. The
  present blit (`BLIT_FRAGMENT`) strips alpha to 1 as every surface
  present's last hop; coverage is read off the TRACE targets only.
  It is also where a lit picture meets its camera exposure
  (`uLightSource`, `uExposure`), from the averaged light of either engine
  or from the unclipped trace target, and only on the way to the canvas.
  WHETHER A PACK RELINKS HAS ONE PREDICATE PER ARM FAMILY:
  `surfaceSystemVariant` (the IFS descent: fold core, fold lens, schedule,
  xaos, posts, condensation shapes and tiling key) and
  `forwardSystemRebuild` behind `escapeSystemRebuild` /
  `bulbSystemRebuild` (arm, posts, trap spec and geometry, tiling), and `mengerSystemRebuild` (the same for the carve, which
  reads no DE: its twist and levels are uniforms). Each is READ-ONLY and taken BEFORE the installs that would
  overwrite what it reads — the tiling key, the post attachment, the trap
  key — and its first difference names why. The packers rebuild exactly
  when it is non-null, and the continuous-motion retargets
  (`retargetSurfaceSystem`, `retargetEscapeSystem`, `retargetBulbSystem`,
  `retargetMengerSystem`)
  REFUSE on a non-null answer with the material untouched, otherwise call
  the packer — so a retarget writes an install's uniforms and can never
  relink by surprise. Pinned by `surface-system-retarget.test.ts`: a pack
  over ANY predecessor compiles exactly what a fresh pack compiles, across
  every arm pair (a missed flip leaves the predecessor's program behind,
  and every flip rule was mutation-checked against it). A map-count change
  is uniform data on both tracers (`uMapCount` over arrays sized to
  `SURFACE_MAX_MAPS` and `SURFACE4_MAX_MAPS`), so it retargets in place,
  writing what an install writes, pinned both ways in 3D and 4D; the set
  path's legs rely on it. `scene.surface.surfaceRetargetMismatch` asks the same
  question as a retarget, touching nothing. The SYSTEM's part of each
  predicate is its own function, so a program can be compared between two
  frames that no material holds: `surfaceSystemWants` and
  `surfaceSystemProgramMismatch` (fold core, fold lens, schedule, xaos,
  a hidden map, posts, condensation shapes), their 4D twins, and `escapeSystemWantPost`
  (a bulb's and a Menger carve's programs read nothing of their system). The variants call them
  against the program read back from the installed defines, and the leg
  verdict (`surface-leg-verdict.ts`) against two frames' wants. They live,
  with the map caps (`SURFACE_MAX_MAPS`, `SURFACE_MAX_RECORDS`,
  `SURFACE4_MAX_MAPS`) and the condensation key, in
  `surface-system-program.ts` and `surface-system-program-4d.ts`, which
  hold no GLSL. Importing a tracer
  runs its fragment build at module load, and put about 400 KB of shader
  text into the leg verdict worker (`app-surface-compute.md`), which
  compares programs and draws none. A block's retargets are
  exported end to end, 3D and 4D, by
  `scripts/timeline-motion-block.verify.mjs`'s Surface rows: 4D on
  SwiftShader, and on a real driver only with `--unsafe-4d-webgl`. On the
  RX 7900 XTX (radeonsi) the 4D tracer has page-faulted the GPU on
  swirlPentatope at 960x540, three times in about nine runs, the balloon
  echo on in two and off in one. The kernel reset the gfx ring and the page
  lost its WebGL context. A radeonsi driver defect, not pursued; the
  evidence is in `docs/surface-glsl-tracers.md`.
  Full record — the variant KB sizes and their history, the Mesa link
  cliff, the probe-width A/B and the grid-budget measurement, and the
  coverage-alpha leak — in `docs/surface-glsl-tracers.md`.
- `surface-material-4d.ts` — the 4D tracer's material: placeholder uniforms
  and the std140 per-map block, beside the `surface-material-4d-*.ts` modules
  listed below. 4D twin: sphere-traces the
  `w = w0` slice of the rotor-posed 4D attractor, mirroring
  `surface-de-4d.ts`'s `estimateDistance4Refined` line for line (refined
  certificates + width-4 beam — the 4D spike's measured ghost eliminator
  plus the validity slots).
  Its `uInvPostM`/`uInvPostT` arrays append UNCONDITIONALLY to the
  `SurfaceMaps4` std140 block, growing its `UniformsGroup` from six to eight
  arrays so no pre-post offset moves.
  The slice has a THICKNESS: `uSliceHalfW > 0` makes every
  descent query the SEGMENT spanning `|w - uW0| <= h` instead of the
  point `(p, uW0)`, so the mode renders a SLAB's projected shadow rather
  than a cross-section (the oracle's `halfExtent`, mirrored line for line
  — one `vec4` per chain/candidate, `segmentRadius` for every `length`,
  and the visible-ball gate widened to `max(0, |uW0| - h)`). `segment` is
  a dynamically-uniform branch, so `h = 0` — the shipped default — costs
  nothing beyond the extra live registers and renders today's frame value
  for value.
  Rotor + w-slice are LIVE per-frame view uniforms (`setSurfaceView4`),
  unlike Flame/Solid's settled-restart worker contract — the slider is normalized
  rotated-w, and `surface-scene-systems.ts`'s `setSurface4View` converts it to the
  tracer's world `uW0` through `wSupport`, measured from the slice anchor's
  rotated w (`FourDView.sliceAnchor`), so one slider
  position is one hyperplane across every mode; 24-map cap matching 3D's —
  since the 24/48 lift the FALLBACK's cap alone (compute carries 48),
  the per-map arrays riding a std140 uniform BLOCK, and the
  kaleidoscope SWEEPING like 3D's (order costs no slots). Since the 4D cut
  this tracer is the fallback arm for EVERY 4D system (see
  `surface-compute.ts`'s bullet) — only `?surfacegl`, a missing adapter
  or a device loss.
  TWO VARIANT ARMS — the balloon inverted-union and
  the ground plane, each mirroring its 3D original term for term — and
  the MECHANISM is the one deviation, forced by measurement: one
  monolithic `#if` source would put EVERY 4D session in the band where
  the 3D fold program takes ~25s to link. So the arms resolve JS-side,
  through `surfaceFragmentFor` ITSELF rather than a second preprocessor
  (`surface4FragmentFor` is a two-line wrapper), and THE `defines` KEYS
  ARE `SURFACE4_*` WHILE THE GLSL DIRECTIVES STAY THE 3D NAMES —
  deliberate, called out at both sites, and renaming them would break
  resolution.
  Three things could not be copied: `balloonInnerDE`'s far-field clamp
  (it exists for 3D's FORWARD cores, whose zero-iteration far value is
  not a distance to anything; this tracer's core has a value-exact sphere
  floor that already IS the bound — the arm records that a future 4D
  forward core owes it), `shadeGroundPlane`'s normalizer (the FULL 4D
  radius, not `sliceVisR`, which collapses at the slab edges and would
  make the floor breathe as the slider scrubs), and the post-march miss's
  sphere-exit/exhaustion split, which had to be ADDED — 3D splits it
  because it has a floor to classify into, and EXHAUSTED never planes.
  `surface4SystemVariant` is the 3D predicate one dimension up
  (condensation shapes, schedule, xaos, swirl lens, the finite tiling wall
  split's `slabExact4` gate, the tiling key), shared the same way by
  `setSurfaceSystem4` and `retargetSurfaceSystem4`.
  Full record — the measured source sizes and the strip threshold
  arithmetic — in `docs/surface-glsl-tracers.md`.

The 3D tracer's modules. The 4D tracer imports the shared ones from here and
never restates them. Only `surface-material.ts` (and its 4D twin), `-present` and
`-textures` construct Three.js objects; the assembler, preprocessor, limits,
fragment and GLSL builders are plain string work that needs no browser. The
emitted text of every variant, every refusal and the installed material state
are pinned by `surface-material-digest.test.ts`; a deliberate change re-records
its fixture with `SURFACE_GLSL_DIGEST_RECORD=1`. The comments in that text are
pinned with it, so some still name files as they were called and placed before
30 December 2026 (`fractal/balloon-de.ts`): correcting them alone would send every
graphics card new text for nothing. A deliberate change of a shader corrects them.

- `surface-material-limits.ts` — the fixed capacities the GLSL bakes and the
  per-tier march, shadow, occlusion and hit-floor budgets both dimensions
  seed, with the 4D schedule cap.
- `surface-material-preprocess.ts` — resolves the variant arms' `#if` lines
  JS-side and strips a resolved source past `SURFACE_GLSL_STRIP_BYTES`.
- `surface-material-assembler.ts` — the 3D variant assembler: the legal arm
  combinations and their refusals, the tiling, lighting and baked-shape
  splices, then the size rule. The 4D assembler runs its source through it.
- `surface-material-fragment.ts` — the 3D fragment source every variant is
  resolved from: the order of the GLSL modules below and the conditional
  chain that chooses which of them a variant keeps. A chunk module's text
  is one template that opens with a line continuation, so the composed
  source is byte for byte what one template held.
- `surface-material-glsl-condensation.ts`, `-glsl-query.ts`,
  `-glsl-certificate.ts` — what the 3D descent bodies share: the C0 records
  and their helpers, the sector step and fold radii, and the certificates a
  frozen escaped candidate folds.
- `surface-material-glsl-affine.ts`, `-glsl-affine-hit.ts` — the affine
  descent's value body and its hit-shading overload.
- `surface-material-glsl-fold.ts`, `-glsl-fold-hit.ts` — the fold-frontier
  descent (instantiated for the march and the shading probe) and its hit
  overload.
- `surface-material-glsl-lens.ts` — the fold lens: the core rename and the
  wrapper that takes the public `surfaceDE` names.
- `surface-material-glsl-escape.ts`, `-glsl-bulb.ts`, `-glsl-menger.ts`,
  `-glsl-sphaira.ts`, `-glsl-sphere-inversion.ts` — one subject arm each,
  replacing the descent bodies wholesale.
- `surface-material-glsl-uniforms.ts` — the declarations every variant
  starts with: march budgets, per-map tables, scene uniforms and the
  per-frame sampling inputs.
- `surface-material-glsl-outputs.ts` — the outputs, the trace layer and the
  march-start dither. Identical in both dimensions, so the 4D source splices
  it too.
- `surface-material-glsl-balloon.ts`, `-glsl-ground.ts` — the balloon union
  (whose inversion the 4D arm shares) and the ground plane.
- `surface-material-glsl-march.ts`, `-glsl-shading.ts` — `main()` in two
  halves: camera, bounding gate, sphere trace and misses; then the hit's
  attribution, lighting, fog and output composition.
- `surface-material-shape-source.ts` — the GLSL emitted for authored shapes:
  condensation distance dispatch and the baked mesh-atlas sampler.
- `surface-material-tiling-glsl.ts` — the finite and lattice tiling wrappers
  applied to a composed source as text, for both dimensions.
- `surface-material-blocks.ts` — the uniform blocks beside the uniforms: post
  inverses and the sphere-inversion tables.
- `surface-material-textures.ts` — colour LUT, empty-space grid and mesh-atlas
  textures and the calls that replace them; the 4D material shares the LUT and
  mesh setters.
- `surface-material-present.ts` — what draws a traced frame: the vertex
  shader, the blit and opacity-mix materials and the per-map opacity states.
- `surface-material-rebuild.ts` — which installs regenerate the program: the
  system variant and each forward arm's rebuild reason, read-only.
- `surface-material-ifs-system.ts` — packs a `SurfaceDE` into a material,
  installs its variant, and retargets it in place.
- `surface-material-escape-system.ts` — the escape-time and Mandelbulb
  installs and retargets.
- `surface-material-subject-system.ts` — the Menger, sphairahedron and
  sphere-inversion installs.
- `surface-material-shape-install.ts` — the shape trap's live and baked state
  and the condensation shapes a rebuild reads back.
- `surface-material-tiling-install.ts` — the installed tiling: what it
  compiles, when it relinks and its live uniforms, both dimensions.
- `surface-material-scene.ts` — balloon, ground plane, materials and lighting
  over whatever system is installed; each reassembles only when its define
  flips. Sphere inversion sets the shared finish slot count from the packed
  generations. Its color uses its own table.

The 4D tracer's modules:

- `surface-material-4d-fragment.ts` — the 4D fragment source every variant is
  resolved from.
- `surface-material-4d-glsl-condensation.ts`, `-4d-glsl-query.ts`,
  `-4d-glsl-certificate.ts` — the 4D descent's shared C0 records, slab segment
  helpers, sector step and certificates.
- `surface-material-4d-glsl-descent.ts`, `-4d-glsl-hit.ts` — the 4D beam's
  value body (slab query included) and its hit-shading overload.
- `surface-material-4d-glsl-lens.ts` — the swirl lens text transform over the
  composed 4D source.
- `surface-material-4d-glsl-uniforms.ts`, `-4d-glsl-balloon.ts`,
  `-4d-glsl-ground.ts`, `-4d-glsl-march.ts`, `-4d-glsl-shading.ts` — the 4D
  twins of the 3D modules of the same names.
- `surface-material-4d-assembler.ts` — the 4D assembly through the 3D
  assembler.
- `surface-material-4d-rebuild.ts` — which installs regenerate the 4D program.
- `surface-material-4d-system.ts` — packs a `SurfaceDE4`, installs its
  variant and retargets it in place.
- `surface-material-4d-scene.ts` — the rotor and slice view and the scene arms.
