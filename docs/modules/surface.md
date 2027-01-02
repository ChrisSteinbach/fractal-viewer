# `src/surface/` — the renderer that traces rays to the shape

Its path on WebGPU, and Real light. The path on WebGL is in
[surface-webgl.md](surface-webgl.md), and how the app chooses between them in
[app-surface.md](app-surface.md).

- `surface-exposure.ts` owns a rig's optional CAMERA EXPOSURE: stops to
  gain, the AgX curve as TypeScript and as the GLSL generated from the same
  constants, the blend between two exposures, and the gamma and decode table
  both renderers average with. ABSENT IS CLASSIC, and resolves to null; 0
  stops is not classic. A PRESENTATION STEP on finished averaged light: no
  tracer, kernel, lane or frame key carries it (`surfaceLightingEqual`
  ignores it for the same reason), so an edit recolors and never traces. The
  pane develops in `BLIT_FRAGMENT`, captures on the CPU;
  `scripts/surface-exposure.verify.mjs` holds the halves to each other.
  Record: `docs/cinematic-surface-lighting.md`.
- `real-light.ts` owns the recipe of Surface's REAL LIGHT: the sun and sky,
  what lights a scene (`resolveRealLightRig`), the exposure it is developed
  under (`surfaceExposureStops`), the copy's grid and every constant the
  shaders and the CPU version share. It also says how a finish is read there:
  `realLightGloss` makes a metal ten times as tight as its number, so that Metal
  comes out nearly polished, and `surface-finish.ts`'s `CHROME_COLOR` is what one
  without a color reflects. The ordinary light asks neither. `realLightMistDensity` turns
  the Mist slider into what a unit of the way takes, by the size of the shape.
  And `realLightBlur` makes Depth of Field and its Blur slider into the lens
  of one picture: how large, how far a point is spread, and in which cells.
  ABSENT IS THE ORDINARY LIGHT, and mist that is absent clear air. A document
  stores the switch, an exposure and the two sliders, never the look.
  `real-light-reference.ts` is the plain CPU version of every GPU pass,
  `real-light-cells-reference.ts` of the passes for a moving view,
  `real-light-mist-reference.ts` of the mist, and `real-light-lens-reference.ts`
  of the lens. Their tests and the bench alone
  call them: change a pass on both sides. One light for both dimensions, because
  the copy of a 4D slice is a 3D grid. Record: `docs/surface-real-light.md`.
- `real-light-gpu.ts` — the wire of real light: binding numbers, the tally,
  the frame and level structs with their packers. Its passes are in
  `real-light-gpu-shape.ts`, `-flood.ts` and `-paths.ts`, appended to a scene's
  `realLight` entry library (`surface-de-gpu.ts`: the shape's distance, color,
  normal, floor and backdrop as functions, their text cut out of the classic
  shading entry), with every program and packed buffer pinned by digest
  (`real-light-gpu-digest.test.ts`). `REAL_LIGHT_SHAPE_PASSES_WGSL` asks the
  exact shape: scan, copy, camera rays, floor. `REAL_LIGHT_FLOOD_WGSL` and the light passes need the
  copy only and compile once for all scenes, except an escape-time shape's
  (`REAL_LIGHT_CLOSE_PATHS_WGSL`), whose rays start on the exact shape. Own
  bind group 1; the frozen Surface params wire is untouched. Held to
  `real-light-reference.ts` by `npm run bench:gpu -- --real-light-only`.
  A TILE CHOOSES ITS OWN NUMBER OF PATHS after the first pass: up to four times
  as many where its light is grainy, as shiny metal's is (`rlNoise`, and
  `realLightPathsOf` on the CPU). A path's number picks its random directions,
  so a tile goes on from the ones it has had.
  THIS LIBRARY'S SEARCHES LOOK ONLY SO FAR. `realLightReach` is an argument
  kept in a variable: set it before every search, in that search's units. The
  classic kernels never see it. `surface-de-gpu-real-light.test.ts` follows every call,
  and the bench compares the answers with the CPU estimators.
  A SHAPE MADE OF BLOCKS IS SEARCHED BY ITS BOXES (`block-de.ts`). The
  `affine` and `affine4` libraries of Real light branch on the `blockTree`
  uniform at the head of `surfaceDE`. An all-zero tree selects the search by
  balls. The ordinary WebGPU plan derives the same tree and compiles the box
  search only for admitted shapes. The uniform uses group 0, binding 13
  (`SURFACE_GPU_BLOCKS_BINDING`), beside the frozen params wire. Optical
  transport uses the same slot for `opticsMaps` and keeps the original query.
  The fixed-size box buffer follows an in-place system swap. A system with a
  schedule, chaos, condensation or state bounds emits no branch, and a thick
  slice takes the search by balls.
- `real-light-cells.ts` — real light for pictures that are one of many: the
  passes `realLightAsk`, `realLightFill` and `realLightGather`, their bindings
  (16 on, after `real-light-gpu.ts`'s) and packers. They need the copy only and
  compile twice for all scenes, once for estimates that leap. A CELL BELONGS TO
  THE WORLD: its key is its place on a ladder of doubling sizes and names no
  copy and no view. Every cell sends its paths out the same way, so what is
  missing shows as a tone and not as grain. A PIXEL CHECKS WHAT ITS CELLS SAY
  ABOUT A LAMP OR THE SUN: in half shadow it sends its own rays, and where they
  agree on full light or none it sends one, for a shadow or a spot of sun can
  be smaller than a cell. Those rays leave from the exact surface, as in a
  finished picture. Eight storage buffers is the limit
  of a pass; ask, fill and gather bind seven each. Held to
  `real-light-cells-reference.ts` by the same bench.
- `real-light-mist.ts` — mist in real light: what a camera ray gets of the sun,
  the lamps and the soft light around on its way, from a few places on it. The
  soft light comes from lit cells of the air, in a finished picture too. THE
  PLACES OF 4 x 4 PIXELS ARE ONE EVENLY SPREAD SET, and each pixel reads those
  of the 4 x 4 around it, so there is no grain to average away. What it works out
  for itself is how much mist there is and how bright each lamp makes it: edges
  and halos are as sharp as the picture. LIGHT ON ITS WAY TO A WALL IS NOT
  WEAKENED, so lit cells hold whatever the slider says, and no pass outside this
  file and the frame's `mist` lanes knows of it. Exact light has a pass of its own
  (`realLightMist`). Held to `real-light-mist-reference.ts` by the same bench.
- `real-light-lens.ts` — focus blur in real light. The camera's rays through a
  lens are `rlCamera`'s (`real-light-gpu.ts`), which every pass asks, so light,
  mist and cells know of no lens. This file has the five passes that make few
  camera positions enough: sort each one's light into five layers by its blur,
  spread the layers, put them together from front to back. NO SHAPE IS ASKED, so
  they compile twice in all, for light in floats and in half floats. Bindings 26
  to 32 of group 1. HALF FLOATS ARE ROUNDED BEFORE THEY ARE PACKED (`rlPack`): an
  AMD card cuts off what does not fit, and pictures came out 0.4 to 0.8% too dark.
  Held to `real-light-lens-reference.ts` by the same bench.
- `surface-grid-worker.ts` / `surface-grid-worker-core.ts` /
  `surface-grid-client.ts` — empty-space-grid build worker:
  one-shot `buildSurfaceGrid` request/response (transfer), latest-wins-by-id
  client with `settle()` for the offline exporter. One request per 3D
  surface-session enter (the session freezes its DE), NO sync fallback — a
  lost worker degrades to gridless (correct, slower) marching. Request
  `resolution` is a ceiling: the worker times a measured pilot slab
  and downshifts through a 64/48/32 ladder to stay under a 3s budget, floored
  at 32, never skipped; the result's own `resolution`/`halfExtent` are what
  was actually built.
- `surface-compute-batches.ts` defines the pure work estimates, batch sizes,
  presentation cadence and watchdog bounds shared by both dimensions.
- `surface-compute-shade-width.ts` tries wider hit batches when measured
  throughput improves. Lit and unlit frames use the same trial rule. Device,
  dispatch-time and band bounds still limit the requested width.
- `surface-compute-schedule.ts` prices each fenced group and decides when
  to close the next one. Only the hit sizer survives into the next sample.
  The device reports the wall interval and optional GPU timestamps.
- `surface-compute-sweep.ts` owns the active list, terminal counts, progress
  and separate hit and free queues. It issues work through a small executor
  and treats cancellation and a partial picture as distinct results.
- `surface-compute-transport.ts` plans fixed replay batches and the adaptive
  sphere pool. It consumes status words, keeps speculative passes isolated,
  and returns a prediction only after a successful or budget-cut pool run.
- `surface-compute-target.ts` — what a session traces: the target union, the
  questions about its kind (4D, forward orbit, descent, carve, sphere
  inversion), the one packed sphere-inversion table per built construction,
  the mesh assets a target reads, and the width of the shading taps.
- `surface-compute-types.ts` — the frame spec, the render options, the
  finished frame and the two records a supersampled job shares between its
  samples. Types only.
- `surface-compute-plan.ts` — the session plan, the shape a live session is
  frozen to and the in-place swap's admission (`planSurfaceComputeSwap`).
  Device-free: the renderer, the leg verdict worker and the morph-path sheet
  ask the same questions.
- `surface-compute-raster.ts` — memory arithmetic: what a ray costs, the
  device's frame cap, raster fitting and tiling, the frame seed's dispatches,
  the joint arena's size rules and `surfaceComputeFrameLayout`, the ONE list
  of a frame's buffers. The per-ray totals and the allocation read one table,
  so the cap and the buffers cannot disagree.
- `surface-compute-layouts.ts` — the march, shade and seed bind group layouts
  from the gates that decide their bindings. A binding exists here exactly
  when the session's kernel text declares it.
- `surface-compute-timing.ts` — the calibrated fence round trip and the
  stamped pass durations.
- `surface-compute-pins.ts` — the page-wide trace sink and `?surface...`
  schedule pins. Each is read at the moment the renderer names, never cached.
- `surface-compute-setup.ts` — a session's device and its setup: whether
  WebGPU is there at all, the limits and features a session asks its adapter
  for, then the plan, the pipelines and every session resource inside one pair
  of error scopes, returned as the renderer's init object. Everything it makes
  belongs to the device until it returns; on a throw `create()` destroys the
  device, once. It submits nothing.
- `surface-compute-system.ts` — the live system: the target, its per-map
  storage buffers, what follows the target (opacity states, real light's
  source, the revision) and the one in-place replacement, which rebinds before
  it writes.
- `surface-compute-frame-buffers.ts` — the per-frame buffers and their one
  owner: kept while they fit, replaced whole, released exactly once, a
  half-made set disposed of where it failed, and the device's allocation
  errors turned into `SurfaceComputeFrameSizeError`. Both error scopes pop
  before yielding, including when a buffer or bind group creation throws.
- `surface-compute-bindings.ts` — every bind group over a frame's buffers, a
  joint frame's per-sample arena ranges included; the sources are read at each
  call, since a swap and a new backdrop replace them.
- `surface-compute-tables.ts` — the color ramps, mesh distances (also Glass's,
  `meshSdfTexture`), lit backdrop and sampler, and what of them each frame
  uploads.
- `surface-compute-uniforms.ts` — the host fields of the params and shade
  blocks from a frame spec and the session's gates; the wire packers are
  `surface-de-gpu-pack*.ts`.
- `surface-compute-samples.ts` — from samples to a picture: the sub-pixel
  sequence, the linear and layer means, the mix of ordinary and real light,
  HDR encoding and the resample that seeds a new raster. Pure.
- `surface-compute-real-light.ts` — real light over a session: the lens and
  view arithmetic, what of the session an engine picture is made from, the
  engine's one instance and the pictures it draws. The caller's `alive` is the
  cancellation boundary.
- `surface-compute-frame-choices.ts` — what a frame settles before it submits
  anything: its resolved lighting and that sample's runtime, whether it takes
  the thick slab kernels, what one hit batch may cost and the prior its first
  march slice is sized from. Pure.
- `surface-compute-commands.ts` — what each submission records: the seed, a
  dispatch with its timestamp pair and the copies behind it, the timestamp
  resolve and plain copies. It submits nothing.
- `surface-compute-clock.ts` — the session's measurement currency: the fence
  round trip calibrated once, whether the GPU's pass clock is read, and the
  latch a failed readback of it sets.
- `surface-compute-submissions.ts` — a frame's way to the queue: the bytes
  staged since the last fence, one submission per dispatch, and the fence
  group whose one measurement goes to the schedule. It asks whether the frame
  is cancelled after each wait and does not decide it.
- `surface-compute-readback.ts` — bytes back from the device: the aligned
  color and layer pair, staged statuses, pass durations, and a one-off read
  that destroys its staging however it ends. The caller checks cancellation
  after every read.
- `surface-compute-frame-transport.ts` — a session's transport gates, what
  its transport carries between frames (the continuation generation and the
  replay prediction) and the replay lane's GPU side. A lane that returns null
  was cancelled. The scheduling is `surface-compute-transport.ts`'s.
- `surface-compute-results.ts` — publication: a readback decoded, the
  progressive presenter, and the finished, deferred and joint samples. No
  command encoding.
- `surface-compute-sample-job.ts` — one supersampled job: each pass's options,
  the linear-light mean, rounds of faded maps, what a truncated pass ends, and
  when the samples share one joint transport pool. No GPU; the renderer traces
  the passes.
- `surface-compute.ts` — WebGPU compute renderer; the ROUTING is the part
  to get right. PREFERRED whenever an adapter exists: fold-shaped 3D
  sessions (`deHasFolds(de) || foldFinal`), escape-time sessions (the
  non-contracting fold map/CHAIN the IFS gate refuses), bulb sessions,
  and EVERY 4D session (no order split) — none compiles fold GLSL, none requests a grid (gridless by
  decision).
  COMPUTE-ONLY, entry REFUSED without compute and a mid-session loss
  exiting with a toast: fold-shaped 4D at any symmetry order and
  escape-shaped 4D (no fold or forward-orbit GLSL exists). The 4D kernels' cost is superlinear in ORDER
  regardless of routing. `?surfacecompute`/`?surfacegl` keep this
  re-measurable (`?surfacegl` wins if both given). `create()`'s opts
  also carry the session's gated finishes (null = classic kernels,
  non-null compiles `finish: true` at create time;
  the spec discloses the list so the force-frame memo re-traces a
  finish-only leg).
  `create()` takes a `SurfaceComputeTarget` union
  (`{kind:"ifs"|"escape"|"bulb"|"escape4"|"ifs4"}`) picking the kernel
  core (ifs4 → affine4/fold4 off `deHasFolds4`), the params packer and the maps buffer's
  layout; the march/shade host loop, presents and failure ladder stay
  shared. `isForwardTarget` names the THREE forward kinds, `isFourDTarget`
  the two needing `view4`.
  BALLOON and FLOOR ride `ifs`/`ifs4` targets with the same precedence
  (never compile together, balloon wins); NO FORWARD KIND EVER BALLOONS,
  either dimension. `ifs4`'s rotor/slice view is PER-FRAME SPEC STATE
  (`spec.view4`, re-read per spec assembly and repacked per pass; a
  missing view4 THROWS), and
  `surfaceComputeForceFrameKey` includes the pose.
  Owns the device, the frame loop and the ONE cancellation boundary (the
  frame token, the loss latch and teardown): every module it hands a part of
  a frame to asks it and decides nothing, and it checks again after each of
  their waits. Shade batches are sized in HIT units,
  never ray units — misses drain the FREE queue WHOLE per sweep, and hits (plus
  ground-plane PLANE terminals) are FLOORED AT ONE WORKGROUP, NEVER ONE
  HIT. The sizer carries a two-term model,
  `cost(n) = intercept + n·marginal` (`ShadeHitCost`): sizing
  reads the MARGINAL alone, its FALL is rate-limited to a halving
  (`SURFACE_COMPUTE_SHADE_MARGINAL_DECAY`), ONE sizer is shared across a
  supersampling job's passes, and a partial hit batch is HELD for the
  next sweep. NO SIZING RULE HERE MAY BE WRITTEN IN TERMS OF `intercept`
  ALONE — the model only ever
  fixes the RATIO of its two terms — so `K`
  (`SURFACE_COMPUTE_SHADE_WORK_PER_FIXED_COST`) sets the cold fallback.
  Filled batches can justify a larger width through a throughput trial.
  `SURFACE_COMPUTE_SHADE_DISPATCH_CEILING_MS` sits outside the range
  real scenes measure in; that PLACEMENT is the measurement. THE HIT CAP
  IS BAND-CLAMPED, NOT FLAT: `SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH` is
  65536 and `shadeBandHitCap` clamps the width's ceiling by the frame's
  own worst measured per-eval march rate, so an unmeasured expensive
  band's width×marginal stays under the shade ceiling at any width; the
  4096 floor keeps every recorded scene's width — the immersed regime
  (a pane whose every ray hits) was submission-bound at 4096,
  ~507 dispatches × ~1.2 ms each against 0.3 ms of GPU work, the
  sphaira owner report's mechanism and the finite control's alike
  (A/B + byte-identity rows in docs/surface-compute-renderer.md).
  THE STEP COUNT IS PACED BY THE LAST SWEEP'S COSTLIEST DISPATCH
  (`nextStepsPerPass`), never by a constant: a small active list costs its
  slowest workgroup whatever its width, and both march sizers discard
  readings that small. Doubling blind took the GPU down on a thick Hyperbox
  KIFS. A slab-COVER frame also caps hit batches at 500 ms. Scattering its
  dispatch order was built, measured 5-33% slower and refuted.
  THE LIT QUEUE IS SIZED THE SAME WAY (`nextLightingRayCap`): an
  inert cost lane is a pinned width, not a safe default. It takes
  `shadeHitAllowanceUs` at its own 50 ms target and 500 ms ceiling, the
  fixed-cost branch INCLUDED, and its ladder judges each dispatch against
  the budget it was sized for. With the target branch alone, a lit scene
  whose slowest ray nears 50 ms shaded one workgroup per dispatch on an
  idle GPU (docs/surface-compute-renderer.md, "The lit lane's fixed-cost
  branch"). AND NO SIZING MODEL OR LADDER MAY READ A
  RAW DISPATCH TIME: the session calibrates its own fence round-trip once
  (five probes) and every model, ladder and EMA reads the
  GPU-side pass-duration instrument wherever the session's own fence is
  cheap enough for its after-fence resolve to be free
  (`SURFACE_COMPUTE_TS_FENCE_COST_MS`), wall MINUS that fence otherwise;
  the tally alone always reads wall. The resolve rides its own submission
  after the fence — same-submission is measured-broken on Chrome/Dawn.
  THE FENCE IS PAID PER GROUP, NOT PER DISPATCH: a dispatch is still its
  own SUBMISSION (the preemption boundary) but several queue behind ONE
  `onSubmittedWorkDone`, closing at `SURFACE_COMPUTE_FENCE_GROUP_MS`
  against TWICE the lane's worst MEASURED per-dispatch work this frame,
  `SURFACE_COMPUTE_FENCE_GROUP_MAX` dispatches, or the next
  present/budget deadline — whichever first — each lane's first group
  PILOTED at one. NEVER SIZE A GROUP OFF A MODEL PREDICTION (a
  dispatch's predicted cost IS the target by construction).
  `SURFACE_COMPUTE_FENCE_GROUP_MAX` IS A MEASURED CEILING, NOT A DIAL
  (8 — the repro settled staged VOLUME behind a fence, not a count;
  groups also close at
  `SURFACE_COMPUTE_FENCE_GROUP_STAGED_BYTES`); a killed device never
  returns, so the loss latch is
  one-way by measurement (`scripts/webgpu-staging-ceiling.repro.mjs`).
  THE WATCHDOG'S UNIT IS THE SUBMISSION: submissions ARE separate driver
  JOBS (a backlog is not one — REFUTED), ONE job is cut at ~2.0 s on the
  AMD box (not its nominal 10 s), and K command buffers in ONE
  `submit()` ARE one job. NO SUBMISSION MAY OUTRUN A WATCHDOG, and an
  instrument read at the FENCE cannot see the dispatch that killed the
  device (`scripts/webgpu-job-watchdog.repro.mjs`). A GROUP MEASURES ONCE
  FOR N PIECES, so its attribution is FIXED per lane and no reader may
  invent another. `?surfacefencegroup=1` is that old loop.
  Gate: `scripts/surface-fence-cost.probe.mjs`. Presents are
  progressive; shading probes ride
  `surfaceComputeShadeDeWidth` (4 on sparse fold systems, 1 on dense, part
  of the session's plan and so of its shape); unresolved rays keep that seed.
  SUPERSAMPLING rides the loop as `opts.samples`: N FRAMES at N sub-pixel
  offsets (`subPixelSample`), averaged in LINEAR light (averaging bytes
  is the edge-darkening bug) — N frames not N rays, so every per-ray
  buffer/watchdog bound stays as measured. PROGRESSIVE; the persisted
  `surface.antialiasSamples` choice (1/2/4/8/16, default 8) goes to the live
  SETTLE and Save-PNG, never a preview or offline VIDEO frame; the
  progress row discloses a trailing `antialiasing pass k/N`, silent
  through pass 1. `?surfacesamples=N` (1–64) is a page-load override
  supplied to BOTH engines — the WebGL strip arm imports
  `subPixelSample` (`surface-compute-samples.ts`), so "N samples" has ONE
  meaning on every machine.
  A FRAME'S RASTER IS BOUNDED BY THE DEVICE, NOT THE CALLER:
  `maxFrameRays = min(maxBufferSize, maxStorageBufferBindingSize)/16`,
  and a frame past it THROWS `SurfaceComputeFrameSizeError` UP FRONT
  rather than reaching the kernels, because WEBGPU REFUSES SILENTLY
  HERE. The live pane FITS (`fitSurfaceComputeRaster`); a capture TILES
  (`capture-tiles.ts`'s `tileRows`, capped at `MAX_TILE_PIXELS`).
  `?surfacemaxrays=N` pretends a device ceiling;
  `scripts/surface-export-tile.verify.mjs` is the gate.
  `destroy()` defers the real `device.destroy()` until every in-flight
  frame unwinds — the fence calibration included. `destroyed`
  means teardown REQUESTED, `deviceDestroyed` means device GONE — NEVER
  call `device.destroy()` twice. Same shape as `flame-gpu-backend.ts`
  (OPS there, frames here); pinned by `surface-compute.test.ts` over a
  fake device and by `scripts/surface-teardown.verify.mjs` on real
  Firefox. A session that starts while the last one's preview loop
  (`surface-compute-frames.ts`) still unwinds finds that loop taken, so the loop
  starts the waiting one as it ends. Without that, 11 of 72 fast switches
  between Surface and exact Glass showed nothing until the finished picture
  (RX 7900 XTX, December 25, 2026).
  THE SESSION IS ONE PLAN, AND THE ONE LIVE RETARGET STAYS INSIDE IT.
  `surfaceComputeSessionPlan(system, settings, limits)`
  (`surface-compute-plan.ts`) is the pure
  derivation `create()` builds from: the generated WGSL of every entry
  (march, shade, an ifs4's slab-free twins), the uniform sizes, the
  maps/shadeMaps/opticsMaps contents. `setSystem` — a continuous-motion
  block's in-place morph — plans the new system under the session's own
  settings and admits it only at a shape the session can take
  (`surfaceComputeSessionShapeMismatch` over `surfaceComputeSessionShape`:
  kind, all four sources, the uniform sizes, whether an opticsMaps lane
  exists, mesh ids), so the codegen decides fit, never a hand-kept gate
  list: core, lens, balloon, floor, tiling kind/clip,
  condensation/schedule/chaos structure, trap geometry and material gates
  all reach the sources. An active-map-count change reaches only the
  per-map storage sizes, which the swap reallocates
  (`SurfaceComputeSystem.install`): each buffer whose size changed is recreated at
  EXACTLY the plan's size, since the opticsMaps kernels find their jitter
  table at `arrayLength`, and the frame's bind groups are rebuilt in place.
  Admitted, it cancels in-flight and queued frames (they resolve null, so
  no frame presents two systems), rewrites the three per-system storage
  buffers and swaps the target; fence calibration and cost models
  survive, and `targetRevision` moves on (below). Refused, the session is
  untouched and the caller re-enters;
  `systemMismatch` is the same predicate, dry. Kinds ifs, ifs4, escape,
  escape4, bulb, menger and menger4 only: the carve is the one subject kind
  whose whole construction is per-frame params, and another subject kind
  refuses until it is pinned the same way. Pinned over the fake device: after a swap the storage
  buffers and the next params upload are BYTE-EQUAL to a fresh create of
  the new system, all seven kinds. Exported end to end by
  `scripts/timeline-motion-block.verify.mjs`'s Surface rows on the real
  driver (SwiftShader has no adapter), 3D and 4D: one session per block,
  one swap per leg frame, the landing on the arrival's own system. A
  system EDIT still re-enters.
  surface-scene-capture.ts presents frames as a DataTexture through the shared surface
  blit; `surface-session.ts` routes it. Where a fragment arm exists,
  fallback is one-way — create failure or device loss re-enters the
  untouched WebGL path (`?surfacegl` forces it); compute-only routes exit
  with the disclosed toast instead. Full record in
  `docs/surface-compute-renderer.md`.
- `surface-query.ts` — what the address asks of Surface: `?surfacegl`,
  `?surfacecompute`, `?surfacemaxrays=N`, `?latticewindow=` and `?latticefade=`.
- `surface-compute-frames.ts` — the order of a session's pictures on WebGPU,
  whose renderer draws one at a time and answers later: previews coalesce to
  the newest view, one that did not fit its 2 s is drawn again smaller, and at
  the smallest size once more WITHOUT a limit
  (`docs/surface-strip-pipeline.md` has what that costs). What is measured and
  what is not decides the next preview's size: a cut in glass's slowest rays
  says nothing about the size, and the unlimited one is never sampled. Every
  answer is checked against the renderer it came from, for sessions end while
  one is on its way. Also a clip's frames (one sample, kept while
  `surface-force-frame-key.ts` stays the same) and a PNG's bands.
- `surface-settle.ts` — whether the finished picture is due, on screen, and
  what its rays say, one object for both engines; with
  `SURFACE_BLANK_HIT_FRACTION`, below which a session says that its formula
  drew next to nothing, and the measurement behind it. AS SHIPPED the message
  comes at every rest of a view that shows nothing, not only the first: `clear`
  makes the next picture a first one again.
- `surface-progress.ts` — the text of the progress row, for WebGPU, Glass and
  WebGL. Pure.
- `real-light-compute.ts` — draws pictures in real light
  (`surface/real-light.ts`): a finished one (`render`), which has the scene's
  copy made and then alternates camera and light passes; one of a view that
  moves (`move`); one of a clip (`film`). All hand back linear light with the
  same layers a classic frame has, the last two in half floats.
  `surface-compute.ts` calls it for every frame whose spec says `realLight` and
  names the kind in its `motion` option. A view that has come to rest is shown
  from lit cells at full size first (`onSharp`). A WebGPU error drops the
  engine, and the scene is drawn again in the ordinary light with the reason in
  the panel. A picture in the ordinary light gives real light's memory back.
  A share under 1, on a Timeline leg to or from the ordinary light, draws both
  and mixes them as light (`runMixedLight`), the real one first: it knows where
  the floor is.
- `real-light-copy.ts` — makes and keeps the scene's copy, the first part of
  every pass of real light that asks the exact shape. Its camera rays, which
  also look up colors and normals, are `real-light-rays.ts`; where the floor
  goes is `real-light-floor.ts`; the words the three share are
  `real-light-view.ts`. The copy is keyed by the maps themselves,
  the slice and the colors, so a new camera or lamp reuses it, and so does a
  Timeline step that only changes the light. A PICTURE HAS ONE FLOOR
  (`floorHeight`). The shapes that a faded map's picture is the mean of share
  theirs: under every piece that is at least a quarter there, and up past one
  that fades out of sight (`sharedFloor`). Between the ordinary light, whose
  floor hangs lower, and real light it rises for both halves. A tiled floor at
  two heights shows its tiles twice. A shape that turns gets a rough
  copy every picture in the place where the last one was, and nothing is read
  back in between; a finished picture never uses a rough one. New room for a
  copy is filled whole at once (`makeRoom`): a texture written to in parts is
  first cleared by the browser, which made a picture 50 to 70 ms late whenever
  a moving view got a finer copy. A picture waits
  for its slowest thread, however small it is. So each of a normal's four probes
  has a thread of its own, and the camera rays of a moving view (`glance`) go in
  rounds that learn how many searches a ray should make in one. `survey` looks
  around with a few of them, to see where finer copies are needed.
- `real-light-levels.ts` — the arithmetic of the copies: the shape's box from
  the scan, and the finer copies a close view needs. A moving view keeps its
  finer copies until others would do much better (`keepLevels`), or they would
  change back and forth. Pure and unit-tested.
- `real-light-lit.ts` — lights a picture from cells that keep their light
  (`surface/real-light-cells.ts`): the table and when it starts over, the work
  handed over for new cells before their number is known, more light for old
  ones in the time left. A clip has a table of its own, so that nothing drawn
  before it shows in it. Its frames see a place from several camera positions,
  and one that needed more cells than expected is drawn once more, FROM THE SAME
  TABLE however full that is: a new one would fill up the same way, and nearly
  polished metal made such a clip run forever. A finished picture in mist lights
  its air once (`air`), from its first camera position, in the table that the
  moving view is not using.
- `real-light-blur.ts` — runs the passes of the lens
  (`surface/real-light-lens.ts`) for one picture: `sort` after every camera
  position, `blend` at the end. `rowsForBlur` says which more rows a band of a
  saved picture has to be traced with, so that it comes out as in one piece, and
  `tileRows` leaves room for them. PICTURES IN EXACT LIGHT DO NOT
  USE IT: they are the plain mean of as many positions as light paths.
- `real-light-motion.ts` — a moving view's pictures: which copies they go by
  and how much light they can afford. `Effort` sets a copy's size, a cell's
  light paths and how often a camera ray may ask the exact shape: up a step
  after six pictures that agree, down to what fits, sooner where pictures are
  slow. So a slow card gets coarser light and not a slower view. The size of the
  picture itself is `render-tier.ts`'s to choose, which finds out how much time
  a smaller one saves. Finer copies go around what the last picture saw, of
  whatever kind it was (`rested`), or what a look around finds once the camera
  has STRAYED from that: behind a wall, a copy planned from what lay before it
  lets light leak through. Inside the coarsest grid, a moving view uses two
  thirds as many cells across the image height and twice the paths per cell,
  within the existing path ceiling and cell-count floor. Both dimensions use
  the same policy.
- `real-light-jobs.ts` — hands real light's work to the GPU in short jobs, one
  running while the next waits, keeps their times and the buffers they share.
  Where the browser lets it read the GPU's own clock, that clock's times
  replace the measured ones of a picture that is read back.
- `surface-force-frame-key.ts` — the offline-export force-frame memo key
  (`SurfaceComputeFrames.drawClipFrame` re-PRESENTS instead of re-tracing when
  it is unchanged). It came out of main.ts's closure to test at all, which is
  what let the stale-frame bug get a regression test. It must key EVERY spec field that
  repaints a HIT, and missing one fails SILENTLY: fog, envLight and the
  backdrop SHAPE triple all landed after the key and none were
  added, so an atmosphere-only timeline leg under a parked camera exported
  the PREVIOUS leg's frame for its whole dwell. EACH ABSENT FIELD MUST
  DEFAULT TO WHAT `packSurfaceGpuShade` DEFAULTS TO — a key that defaults
  differently re-creates the bug from the other side, keying two specs the
  same that pack differently. PRESENTATION STAYS OUT: depth of field and
  the camera exposure are applied each time the frame is shown, so neither
  is keyed. But what is sharp is (`focusDepth`), because the frame's layer bytes
  tell how far a pixel is from it, and so is the lens of real light (`lensBlur`). The string is a plain `join("|")`, so every
  optional block is tagged and fixed-length when present; the module doc
  carries the collision argument. STATE THE SPEC DOES NOT CARRY IS KEYED
  TOO. The geometry a session traces changes in place without any spec
  field moving: a continuous-motion block's `setSystem`, a live lattice
  scale's `setLatticeScale`. So the key leads with the renderer's
  `targetRevision`. That number comes from one counter for the whole page:
  it is set fresh for every session and bumped by each in-place change to
  the target (an accepted swap; a scale that moves `h`), never by a
  refusal. Without it, a swap under a parked camera re-presents the
  previous system's frame. The sphere-inversion and sphairahedron
  constructions reach the key as arguments for the same reason. Pinned
  over the fake device: a swap bumps, a refusal keeps, and a later session
  never repeats an earlier revision. Each guarantee is mutation-checked.
- `surface-diagnostics.ts` — `?surfacetrace` and the compute frame loop's
  sizing pins.
