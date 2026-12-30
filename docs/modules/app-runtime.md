# `src/app/` — scene, motion, workers, sessions and export

The Three.js scene, camera and morph motion, shows, the generation/render workers and their clients, render sessions, 4D view, and image/video export.

These entries moved word for word out of `AGENTS.md`'s Architecture section
when the file was split to fit smaller context windows. `AGENTS.md` keeps the
rules and a one-line index pointing here; the per-module verdicts, invariants
and measured records live in this file and the module's own header.
Each module's header comment and its subsystem doc remain authoritative where
they say more.

- `solid-placement.ts` chooses the floor and echo balls. The floor uses
  the landed sphere in 3D and full origin radius in 4D. A finite tiling
  supplies its certified radius. The 4D echo follows the installed grid's
  projected origin until the grid changes.
- `solid-scene.ts` owns the installed grid and matching hierarchy, voxel
  uniforms, tiling, center density check, floor, drawing and capture price.
  The host supplies the live camera and renderer, projection and scale
  overrides, shared sphere and overlays. A grid or threshold change clears
  the price. Camera movement keeps it.
- `scene-image.ts` snapshots a canvas as PNG, reports its dimensions and
  registers canvas repaints on graphics restoration.
- `capture-tiles.ts` — how a large saved picture is cut into bands (`tileRows`):
  even ones, none above `MAX_TILE_PIXELS` or the card's own limit, on the edges of
  a block where a renderer needs that. Surface and Glass both save by it. Pure,
  tested.
- `picture-scene-veil.ts` — the timeline dip's veil and its held frame
  (tested). Callers reach it as `scene.veil`.
- `picture-scene.ts` owns the backdrop texture, gradient or generated source,
  placement cache, Flame and Glass canvas, GPU textures and thumbnails.
  The live host supplies projection and renderer, and centers captures.
  Restoring an inset reuses the same placement so a capture leaves the live
  Surface compositor undisturbed. Returning to a gradient drops the source
  and all placements. The Flame and Glass sessions still own regeneration.
- `points-scene.ts` owns the installed cloud, replay cursor, display style,
  slice, depth fog and project-then-invert echo. Its landed bounds and rotor
  drive the guide projection and the sphere shared with Flame and Solid.
  The fog and echo tint and palette are also inputs to both Surface engines.
  `points-scene-materials.ts` creates the shared geometry, shaders, bloom and
  EDL resources. `points-scene-views.ts` keeps axis cameras and computes the
  same panes for drawing and picking. An export uses the current camera alone.
- `scene.ts` coordinates the Three.js renderer, camera and export projection.
  `scene.surface` (`SurfaceScene`) owns the tracer, strip jobs, retained
  pictures and capture state for both dimensions; callers speak to it
  directly, and a narrowed dependency names those calls with `SurfaceCalls`.
  `scene.ts` adds no method that only passes a call on to it. See
  `app-surface-webgl.md`.
  Three.js stays in this file, `solid-scene.ts`, `picture-scene*.ts`, `guide-scene.ts`, `points-scene*.ts`, `surface-scene*.ts`, `interactions.ts`,
  `voxel-material.ts`, and the `surface-material*.ts` tracer modules that build
  materials and textures.
  Captures:
  `captureFrame`/`captureSolidFrame`/`surface.captureSurfaceFrame` render at export
  scale (clamped to device limits + 8192px); flame accumulates at export size so
  `captureFlameFrame` reads native. Renders on demand via `needsRender` flag.
  `setRightInset` aims the projection clear of the desktop panel, FOR THE
  SCREEN ONLY: every saved picture is centered in the whole frame, panel open
  or not. What is drawn for a save is drawn for the centered view
  (`withCenteredProjection`). A Flame is ALWAYS accumulated for it
  (`flameProjectionMatrix`), because its canvas is the export; `renderFlame`
  slides the finished picture clear of the panel by whole device pixels, so a
  panel toggle in Flame renders nothing. A thumbnail of the frame already on
  screen (Glass, a finished Surface) keeps the part beside the panel. A
  frame-exact clip, motion or timeline, holds the inset lifted
  (`panel-inset.ts`). A Surface save beside an
  open panel traces another view than the live one, so the live picture steps
  aside whole and is back on the canvas in the task that painted the capture
  (`liftSurfaceComputeFrame`, `liftSettledSurface`): left there, the capture
  once stayed on the pane 150 px too far right, and the next thumbnail reused
  it. With nothing inset the capture stays as the live picture. Record video
  is the exception by design: it records the screen as it is.
  Every canvas a texture is made of (backdrop, a flame background's source, point
  sprites, light-guide labels, Flame's and Glass's picture) paints itself again on
  `contextrestored` (`repaintWhenEmptied`). When the browser's graphics process
  dies, 2D canvases come back empty half a second before the WebGL context does,
  and three uploads what it finds: every scene lost its backdrop, glow points
  vanished, finished flames and glass went black. No copy of those is kept
  (`onFlameImageLost`): Flame's session delivers its picture again, and Glass,
  whose WebGPU device died too, starts over. `willReadFrequently` is no way out:
  Chrome's software mode empties those canvases too. The panel's own small
  previews are not covered.
  A WebGL Surface program counts as working only when the one pixel it is asked
  for arrives (`probeSurfaceProgram`, 3D and 4D). A context lost on that draw is
  reported a moment too late to be an error, and building the program again at
  once ended the graphics process a second time, after which Chrome refuses the
  page WebGL. MEASURED on SwiftShader: the Christmas Tree's program (68 KB) is not
  through its first draw after 12 s, when Chrome ends the process; the Mandelbox
  Citadel's (41 KB) needs 4 s. Tests: `scene-panel-placement.test.ts`. Gates:
  `scripts/graphics-loss.verify.mjs`, `scripts/flame-export.verify.mjs`,
  `scripts/motion-export.verify.mjs`, `scripts/flame-backdrop-view.verify.mjs`.
  A WebGL Surface system can be RETARGETED IN PLACE for a continuous-motion
  block (`retargetSurfaceSystem`, `-4`, `retargetEscapeSystem`,
  `retargetBulbSystem`, `retargetMengerSystem`; null, or why not with
  nothing changed): the
  material refuses whatever would relink, and the system is placed by the
  install's own helpers (`placeSurfaceSystem`, `placeSurfaceSystem4`,
  `placeForwardSystem` — balls, lighting bound, depth budget, fold class),
  so an install and a retarget can never place one system differently.
  Every WebGL install makes its own tracer active BEFORE placing, because
  the balloon and floor applies dispatch on the active tracer: a 3D install
  that followed a 4D session once packed its floor onto the 4D material,
  and only the session's later re-assertion hid it.
  It deliberately KEEPS the preview governor, the preview cost, the strip
  evidence chain and the fence backlog: consecutive block systems are as
  close as consecutive drag poses, and the invalidation it raises takes the
  motion path (settle abandoned and pooled, preview superseded under the
  evidence chain's superseded rule), where an install's flush would drop
  the backlog every frame — the mispriced-probe stacking the pool exists to
  stop. It drops the empty-space grid and CLOSES THE GRID DOOR
  (`surfaceRetargetedSinceInstall`): `setSurfaceGrid` refuses any build
  until the next 3D install, because the only grid a session ever requests
  is the install's, and its floors would skip through a retargeted
  surface. A compute session retargets through
  `SurfaceComputeRenderer.setSystem` instead (refused here), and the scene
  keeps its own half in step with `retargetSurfaceComputeSystem`: the
  placement the compute entries derive from a DE, through the SAME private
  helpers they call (`placeSurfaceComputeSystem`, `-4`,
  `placeSurfaceComputeForward`), and none of their resets. It refuses off
  the compute route and across dimensions. The compute placements differ
  from the WebGL ones in one way, so they are not shared with them: a
  floorless compute 4D or forward session keeps a NULL floor ball, which
  the frame spec reads as "no floor block". `setSurfaceLegPlacement(ball)`
  then overrides one frame's placement with a block leg's glided ball
  (`surface-block-leg.ts`): the focus, and the balloon and floor balls only
  where the session carries them, never turning one on. Both engines read
  it: the compute frame spec at assembly, and the tracers through the
  balloon and floor re-applies a placement itself makes. Pinned by
  `scene-surface-retarget.test.ts`, each guarantee mutation-checked.
- `guide-scene.ts` owns the grid, axes, map boxes, subject guides, replay
  highlights and the projected scaffold. Each scaffold reads the cloud's
  center and rotor on a pose change. Light markers draw in a separate pass
  and stay out of captures. Changing one reuses the traced Surface frame.
- `guides.ts` — what Points draws around the cloud while Show guides is on: the
  grid and axes, a box for each map in the flat view, a sphairahedron's spheres
  and walls (`subject-guides.ts`), and the wireframe of a 4D polytope
  (`polytopes.ts`). All of it is worked out from the scene, the renderer and the
  dimension of the cloud on screen, with nothing remembered from how the scene was
  opened. While the presets' wireframes were handed over at the menu and cleared
  in three other places, one of those cleared them again as the cloud arrived, and
  they were never seen. The wireframe is left out wherever the maps alone do
  not make the cloud (a lens, a kaleidoscope, a tiling, a schedule, a depth lift,
  a subject block): in pictures of the presets that have one of these on a
  polytope's maps the lines stood beside the cloud. `refresh` draws everything
  again; `refreshChanged`, for an edit in place and a landed cloud, only what
  changed. Browser gate: `scripts/guides.verify.mjs`.
- `light-guides.ts` — when the light's markers show (in Points while the lights'
  section is open, over Surface and Solid while Show light markers is on, never
  in a clip) and the ball the sun stands outside of.
- `orbit.ts` — spherical orbit-camera math (pure, tested). `CameraPose.roll`
  (optional, `(−π, π]`, absent = upright and never written for 0) turns the
  view about its line of sight through `cameraUpVector` → Three's
  `camera.up`; only an imported flam3 genome authors one
  (`docs/flame-interop.md` "Camera"). Drags are un-rolled before orbiting.
- `camera-tween.ts` — three mutually exclusive camera motions (pure, tested,
  injected clock): smoothstep GLIDE (auto-frame on load; also eases roll
  back to upright, the one exit from a rolled view), exponential CHASE
  (follow morphing bounds; leaves roll alone), directed POSE GLIDE to a saved
  `CameraPose` (moves theta/phi/roll, nearest-turn). All honor reduced
  motion.
- `framing-bounds.ts` — trimmed-quantile bounds (`frameBounds`/`frameRadius`)
  and the 4D tumble `pivot`, computed worker-side so nonlinear outliers
  neither inflate fits nor drag the pivot out of the shape. Raw `bounds`
  still used where every point matters (color normalization, culling), and
  its midpoint (`center`) stays the zero of the 4D signed-w signal, so the
  pivot never moves a slice. Surface's slice has the same zero: it marches
  about the 4D origin, so `four-d-view.ts`'s `sliceMiddle` hands it that
  midpoint. Before, one slider position cut Surface elsewhere on any shape
  off the origin: on the Pentatope Gasket at the identity rotor, by 0.6 of
  the slider's half-range, with nothing drawn below -0.4. Samples are read at a moving position inside
  each stride, never every k-th point: a large Mandelbox map alternates sides
  per step and an even stride sees only one. Pure, tested.
- `morph-tween.ts` — replace-load morph driver: per-frame `lerpSystem`
  sampler with pinned seed. `points-generation.ts` streams intermediates sized by
  `morph-budget.ts`, sends real request on terminal sample. Configurable
  duration. Pure, tested.
- `morph-budget.ts` — adaptive intermediate point budget: EMA of per-point
  cost sizes each intermediate to ~one frame's chaos game, clamped
  `[MIN, MAX]`. The session-owned Performance → Morph Detail select trades
  smoothness for density. Pure, tested.
- `live-camera.ts` — an arrival uses a preset view, fits the cloud or an
  empty construction’s subject ball, or tracks a morph. A camera grab
  cancels the glide. While held, a late arrival cannot re-arm it. Saved
  poses restore the lens and roll. The zoom disclosure follows the actual
  renderer and Surface depth cap.
- `live-view.ts` — one browser motion preference for 3D orbit and 4D
  tumble, independent session speeds. Owns the live slice, Surface capture
  hold, and worker entry and settled snapshots. Entry reads the displayed
  cloud for support and its canonical color source for normalization.
  Manual input releases an armed pose and its glide before editing.
- `points-generation.ts` owns the requested system, seeds, coalesced edits,
  fit intent and morph budget. A replacement or restore starts a document
  in `cloud-generator.ts`: discard pending requests and fit flags and drain
  any old worker reply without displaying it, even on fallback. Only requests
  within one document coalesce. A mesh-budget snap to the prior endpoint is
  an intermediate of the new morph and cannot consume the new preset hint.
- `balloon-inflate.ts` — the balloon's "Inflate" sweep on absolute time
  (tested): session-only motion that bypasses the control pipeline, so it
  cuts no undo checkpoint and cannot cancel itself. Flame lands at rest.
- `frame-loop.ts` — one animation frame (tested): the logic phase that
  advances every tween and show, then the render phase that paints whichever
  renderer is up. Offline export calls the two at virtual times; a timeline
  clip takes the loop over while it is made.
- `cloud-arrival.ts` — what a generated cloud owes when it lands (tested): the
  upload, a fresh or saved view on a change of dimension, the framing, the
  renderer a load asked for and the flame backdrop.
- `points-cloud.ts` owns the landed sample. Its request is the support
  snapshot including Depth lift. Dimension, bounds and support change
  together when the cloud lands. An edit with Auto-update off leaves the
  old cloud visible and marks it stale. Live color inputs and the replay
  override can still recolor that sample.
- `points-picture.ts` — a small square Points picture of a scene that is not
  on screen, for the tiles of the Evolve dialog: the middle of the canvas it
  would open on, without the guides and grids over it. It asks for the live
  view's own cloud (`cloud-request.ts`: the one place that reads a
  `CloudParams` off a document), takes the scene's saved camera
  (`picture-view.ts`) and 4D view, and draws with `points-look.ts`'s sizes,
  fog, echo and bloom, which `scene.ts` imports too. 40,000 points on the CPU
  (`point-raster.ts`, at three times the size) in 30 to 80 ms; each stands for
  several of the scene's own, so a tile is as bright as the view. The
  shaders' arithmetic is repeated by hand: a change to a Points shader in
  `scene.ts` belongs here too, and `scripts/evolution-lab.verify.mjs` compares
  tiles with the live canvas in 3D and 4D. Pure, tested.
- `app-clock.ts` — the time that the timeline, the glides and the morphs run
  by: real, or standing at the frame of a clip that is made one by one. Tested.
- `render-progress.ts` — how far each renderer is with its picture, for the
  export that waits and for its percent, and one call to whoever waits:
  progress, a session's end, a playback's stop, an export's Cancel. A wake is
  no answer: each waiter looks for itself and waits again. Pure, tested.
- `drift.ts` — ambient "Drift" show: dwell/advance state machine (injected
  clock), fires Surprise-Me rolls or saved-scene legs. Can HOLD awaiting an
  external signal (render convergence). Session-only, stops on user edits.
- `block-motion.ts` — the timeline's continuous-motion clock: a block's
  motion as segments (each flagged step's hold, each inside morph with its
  speed lerping linearly), reported as DISTANCE (seconds × speed) in closed
  form so live playback and the offline export land every frame on one
  pose. Owns `AUTO_ORBIT_RATE` (explorer orbit, motion clip and block
  clock read it here); the 4D tumble is `four-d-view.ts`'s `tumbleRotor`,
  whose XY/ZW planes commute so one composition of the distance equals
  any stepped history. Pure, tested.
- `block-view.ts` — where a continuous-motion block's view sits, one class
  for the Flame and the Surface player, 3D and 4D. The BASE rests on a
  keyframe's saved view through its hold and eases to the next across the
  leg, on the leg's own blend, so framing and system arrive together; the
  clock's orbit or tumble rides on top. So a saved distance, target, tilt,
  roll, lens and slice are reached exactly, and a saved azimuth (3D) or
  rotor (4D) is reached turned by the motion so far. Steering to it exactly
  was refused: two keyframes saved from one angle would make the orbit run
  backwards across the leg. In 4D the camera has no turntable and its
  azimuth glides like the rest. Both 4D ends are put on their WORLD slice
  plane (`FourDPose.sliceW`, or the fraction read on the block's cloud),
  which Surface measures from an anchor that sweeps between theirs, and
  `block-views.ts` parks the scene's rotor on the base so that plane keeps
  meaning one fraction while the tumble runs, as a hold's always did. No cloud lands
  inside a block, so a larger arrival's plane can lie past the entry cloud's
  w-support: Surface reads it unclamped (`BlockViews.sliceOutgrewCloud`), Flame clamps
  it, its signed w being normalized to the entry keyframe for the whole
  block. The slab thickness is a fraction of that same support on both, an
  accepted limit. A hand on the camera, rotor or slice mid-glide takes over
  from it and the running motion goes on. A step saved without a pose holds
  the block's view. The geometry of a glide is `camera-tween.ts`'s
  `cameraPoseGlide` and `four-d-view.ts`'s `lerpFourDPose`, which a classic
  leg's glides share. Pure, tested. MEASURED before it, on Menger Sponge to
  Twisted Sponge Burst (saved distances 2.8 and 11.5): the camera held 2.8
  and finished inside the arrival, in both renderers, 3D and 4D.
- `block-views.ts` — that view put on screen for both players: the camera, the
  zoom readout when the lens moves, and in 4D the turn and the slice's
  readout when a leg lands. Tested.
- `flame-motion-block.ts` — continuous motion in Flame, 3D and 4D, the twin of
  `surface-motion-block.ts` (`app-surface-compute.md`): which leg can morph in
  the running render (same dimension, tiling, balloon and mesh assets), and
  the one command per step that hands it system, look and view with the seed
  of the block's first picture. Live playback steps at most every 150 ms, an
  export steps for every frame and waits for each. A stop in mid-leg steps to
  the arrival, whose document the leg adopted at its launch; before it did,
  the flame went on converging the half-morphed system. Pure, tested.
- `leg-dip.ts` — how a continuous-motion block leg that cannot morph in
  place crosses (Surface or Flame, 3D and 4D): the OWNER'S CHOSEN LOOK,
  picked on 2026-12-21 from three sample clips of one export (Sierpinski
  tetrahedron to Chiral Lace, a mirror flip): the Points morph the leg used
  to play, a dip through the backdrop, and a crossfade. The dip won. Over
  the first half of the leg's morph the departure's last frame, held as a
  still, fades to the empty backdrop; the backdrop holds while the arrival's
  render is not ready; over the second half the backdrop fades away over
  the arrival's render. Smoothstep both ways. The pure clock is here;
  `scene.ts` lays the veil (the backdrop texture, the held still mixed over
  it, then the whole at an opacity) at the end of EVERY canvas paint
  (`paintVeil`: the explorer, Flame, Solid, Glass and every Surface
  present), so a frame any engine presents, at any time, carries it, and
  `finishVeilFrame` lays an opaque veil alone on a frame nothing painted.
  The still is copied off the drawing buffer right after re-presenting the
  departure in the same task (`captureVeilStill`; the renderer has no
  `preserveDrawingBuffer`). `timeline-playback.ts` cuts the leg behind the
  veil (the document, backdrop and pose land at once) and takes the arrival's
  finished picture as its readiness. An export spends no WebGL full trace under an opaque veil,
  and under a fading one it re-presents the arrival's one finished trace
  (the arrival holds still until the dip ends), where every fade-in frame
  once traced again: MEASURED on SwiftShader's 4D tracer, about 36 s a
  frame.
  MEASURED at introduction (RX 7900 XTX, 960x540, the owner's mirror-flip
  timeline, morph 2 s, hold 1.5 s, 30 fps): 151 frames as authored, the
  departure's 30 frames fading out and the arrival's 30 fading in, no
  Points frame in the clip. The backdrop texture and Surface's own miss
  colour differ by at most 2 levels mid-gradient, invisible under a fade.
  Pure, tested; `scripts/timeline-motion-block.verify.mjs` gates it.
- `drift-policy.ts` — show stop/advance conductor: guarded `stop()` (no-op
  during own leg or while idle) + `advance(launchLeg)` with own-leg guard.
  `ConductableShow` surface shared by drift and timeline player. Pure, tested.
- `drift-playback.ts` — the shows on top of those two, 3D and 4D: Drift, which
  ends when a renderer opens, and the collection's, which waits there for the
  picture. Saved scenes play in the renderer they were saved from. A scene
  that cannot be read keeps the show from starting, and a change to the
  collection ends it: its scenes were checked, and their meshes loaded, as
  they were. Tested.
- `build-replay.ts` — "Watch it build" replay: timing/phase state machine
  (hop -> accrete -> spotlight -> done) revealing the cloud in generation
  order. Spotlight tours base maps one at a time. Pure, tested, injected clock.
- `build-showcase.ts` owns the temporary colors, guides, panel and motion
  during Watch it build. Restart keeps the first panel state. An edit or
  the last caption restores the view that started the replay, including
  any new motion choice. Reduced motion skips the automatic orbit or tumble.
  Tested in 3D and 4D.
- `panel-inset.ts` — how far the view gives way to the open panel on a wide
  screen, and the glide there and back, as long on every computer. Nothing while
  a frame-exact clip is made, which is a saved picture; it gets there and back
  in one step (eased, it cost a dozen Surface previews of a view nobody asked to
  see move). Pure, tested.
- `exposure.ts` — `glowExposure`: density-adaptive brightness for the
  `"glow"` render style (not the flame tone-map). Pure, tested.
- `resolution-governor.ts` — adaptive resolution: frame-time ladder (EMA +
  hysteresis) trades pixels for frame rate; a parked still restores to full
  after ~2s quiet (render-on-demand starves the sample stream).
  `AdaptiveResolution` puts it to work, in Points and Solid only: Flame, Surface
  and Glass see to their own cost, and their finished pictures are for the whole
  resolution. It rests while the canvas is recorded or made into a clip, whose
  encoder takes one size only, and by the session-only `adaptiveResolution`
  opt-out. Pure, tested.
- `capture-cost.ts` — a capture's cost memory out of `scene.ts`
  (`solidCaptureMsPerPx`, `predictCaptureMs`), tested without WebGL. It
  decides only whether the solid Save-PNG skips the modal's grace period;
  a missing reading flashes the modal while an under-prediction costs one
  grace period, so the reading survives everything but the voxel grid and
  solid params (never the pose). The measured flash: its module doc; the
  invalidation rule: `scene.ts`'s `solidCapturePxCostMs`. Also
  `SurfaceCaptureCostError`, a picture that WebGL will not draw in one go.
- `export-progress.ts` — the Save-PNG progress modal's DOM-free policy:
  a run earns a blocking modal only past a slow `predictedMs`
  or `EXPORT_MODAL_GRACE_MS` (never-flash, `render-tier.ts`'s
  discipline), and its two stops stay apart on `ExportRun.stop` —
  `"cancel"` means DISCARD, the optional `"deliver"` means stop and
  keep. Cancellation is a REQUEST, never an instant stop. `aboutTime` words
  a guess at how long something takes. Pure, tested.
- `main.ts` — entry point: builds the parts in the order they depend on one
  another and hands each what it needs. A part declared later is passed as a
  function, so nothing is read before it exists. Nothing in it decides,
  remembers or times anything on its own, apart from holding `state`.
- `startup.ts` — opening the page (the renderer, the saved scene and its
  meshes, the first state, or why not) and the order the app comes up in: the
  capped first cloud from the pinned boot seed, the saved framing, the panel,
  the full cloud, the address's renderer (tested).
- `compose-surface.ts`, `compose-renderers.ts`, `compose-editing.ts`,
  `compose-panel.ts` — wiring only, as `compose-shows.ts` is: the Surface
  renderer; the other renderers beside Points; editing and moving between
  documents; the panel's handlers.
- `document-edits.ts` — the one choreography every edit goes through, the look
  a replaced document owes the scene, and the selection and mesh pins that must
  not outlive their maps (tested). `live-document.ts` is the document as it
  stands on screen, camera and 4D view included (tested).
- `panel-refresh.ts` — redrawing the panel after a change, and why Real light
  is off (tested). `software-renderer-note.ts` — the one CPU-rendering warning;
  the WebGL fact wins over a session's (tested).
- `control-effects.ts` — what the panel's simple controls do to whatever is
  drawing (tested).
- `page-events.ts` — undo keys, dropped files, resizes, address changes, page
  hide and reduced motion (tested). `page-notices.ts` — the error, update and
  render-failure banners and crash reporting (tested). `browser-queries.ts` —
  WebGL support, clipboard, reduced motion and the flame perf flag (tested).
- `canvas-gestures.ts` — which renderer a canvas gesture reaches: the frozen
  camera, 4D turns, the slice keys and Space (tested).
- `scalar-edit.ts` — the pipeline every panel slider, select and checkbox goes
  through (tested): view guard, undo checkpoint, reducer, declared effects.
- `surface-lighting-handlers.ts` — the panel's Surface lighting edits (tested):
  which edit develops, relights or starts a session over.
- `surface-focus-control.ts` — Depth of Field's sharp plane as the app moves
  it (tested): which picture has one, the undoable edit, picking a place.
- `compose-shows.ts` — wiring only: builds the drift, timeline playback and
  its motion blocks and clips, the motion clip, leg forecasts, thumbnails and
  timeline editor, in dependency order. What main.ts declares later arrives as
  a function, so nothing is read before it exists.
- `export-handlers.ts`, `view-handlers.ts`, `subject-edits.ts` — the panel's
  output, view and subject-block buttons, apart from main.ts (tested).
- `flame-balloon-snapshot.ts` — the one balloon as each renderer is told of
  it (tested): the Flame splat and gradient, and the gradient pushed to the
  others.
- `surface-diagnostics.ts` — `?surfacetrace` and the compute frame loop's
  sizing pins.
- `state-probes.ts` — the diagnostics a verification script reads
  (`?surfacestate`, `?glassstate`).
  `?surfacestate` publishes `window.__surfaceState()`, the
  read-only settle latch `scripts/surface-repro.probe.mjs` — and any
  future visual-regression script — waits on: the surface renderer is
  bit-reproducible run to run once truly settled, PROVIDED the scene
  document pins its camera (a pose-less scene deterministically auto-fits,
  but does not reproduce the reporter's inspection framing).
  THE SURFACE BAILOUT-BALL FIT IS OWED ONCE PER CLOUD FRAMING, NOT ONCE PER
  ENTRY (`SurfaceSession.fitOwed`): the forward arms (escape, bulb, 4D chain,
  Menger, the lattice cell) glide out to frame their ball because the
  explorer camera was framed on escape-reset debris inside the solid. A
  fit-intent cloud landing sets the debt and the first entry that fits
  settles it, so a Points round trip, a device-loss re-entry, a lighting
  variant change or Restart keep the camera the user composed. A landing
  that did NOT fit the camera carries its own (a timeline keyframe's saved
  pose, a gallery entry's, a restored document's): its Surface-hinted
  entry (`enterLoadedRenderMode`'s `authoredCamera`) settles the debt
  without fitting. Before this the fit ran on every entry, so a zoom
  vanished on the next mode switch and a keyframe's pose lost to the fit
  on every playback; a scaled system looked unscaled for the same reason.
  A boot-restored camera does NOT settle it (its provenance is unknown;
  the reloaded doc opens in Points over a cloud framing), unless the address
  asks for a renderer: whoever made that link was looking at the object, so
  its close-up stays one. In the browser: `scripts/surface-camera-keep.verify.mjs`.
  A LINK'S RENDERER WAITS FOR THE BOOT PROBE, in Points. On a fresh page Chrome
  often has no graphics process yet and answers that there is no adapter, so
  an entry at once would trace Surface on the slower engine and refuse Glass.
  A renderer that does not open says why for as long as an Undo offer stands
  (`refuseRenderer`), and names the link when that is what asked: its visitor
  pressed nothing. In the browser: `scripts/shared-link.verify.mjs`.
- `still-export.ts` owns Save PNG in 3D and 4D. A single save reserves
  the button while a stopped motion clip finishes writing and releases the
  canvas and Surface tracer. The tracer can draw during the first-frame wait.
  A recorder keeps the view moving and pins the capture scale at 1×.
  Tests cover this handoff, the mode choices and cleanup on failure.
  SAVE-PNG'S ARM IS THE RENDER MODE'S, FULL STOP: a render that has not
  produced its picture yet is WAITED for behind the export
  modal (`planPngExport`'s `awaitReady`, disclosed and cancellable), never
  swapped for the explorer's — `scene.captureFrame` is reached by being in
  points mode and by nothing else, through one shared `planRenderWait` all
  three arms spread so no arm can restate (or misstate) the rule.
  Flame's wait is not merely a startup gap — it waits for the
  accumulation to MEET ITS BUDGET (`render-progress.ts`; the
  flame canvas IS the export, so a mid-accumulation PNG is a
  categorically coarser picture, not an early one). Solid and Surface
  wait only for their first frame — both produce the export at capture
  time by re-tracing.
  THE FLAME WAIT HAS A SECOND EXIT: "Save now (rough)" beside Cancel,
  offered only where the wait is longest (the budget scales with
  export AREA, so 4x multiplies it by sixteen). FLAME ONLY — solid's
  wait is the voxel grid with no partial
  to deliver. The press LATCHES and is honoured only once
  `hasFirstFrame`, which makes the feature "wait for the FIRST FRAME
  instead of the whole BUDGET".
  Ties go to the BUDGET (the wait loop re-checks readiness before any
  stop check), so a press the finished render beat to the line gets an
  ordinary toast rather than one labelled rough. `cancelled` survives as
  `stop === "cancel"`, so callers predating the action are unmoved;
  Escape stays CANCEL-ONLY; and the button is ABSENT rather than hidden
  when not on offer, so nothing can Tab to it or query it.
  The fall-through bug this replaced, and why the Export-size restart
  gap could re-open it through the rough-save latch, are recorded in
  `docs/architecture.md`.
- `regen-scheduler.ts` — rAF coalescer: one generation request per frame.
- `cloud-worker.ts` / `cloud-worker-core.ts` — point cloud generation worker:
  one-shot request/response, seeded chaos game, colors + 4D transforms
  baked worker-side. `cullHiddenPoints` applies `Transform.opacity` to
  every IFS cloud (3D, 4D, tiled) before colors and framing: per-point
  arrays compact together, while bounds, centre and radii stay the whole
  orbit's (4D Flame/Solid support reads them), and a tiling's fill
  disclosure reads the pre-cull count. With the echo on, the result carries
  the balloon sphere (`cloudResultBalloonBall`, over `balloon-ball.ts`); a
  cloud that landed with it off resolves one when the echo is enabled.
- `cloud-generator.ts` — main-thread cloud worker client: at most one request
  in flight, latest wins, OR-merges coalesced flags. Without a worker (its
  script is gone, it crashed) it computes on the main thread, each time in a
  task of its own: A CLOUD NEVER LANDS INSIDE THE CALL THAT ASKED FOR IT, since
  a load arms what its landing brings (renderer, view) just after its request
  went out. `settle()` for offline export. Pure, tested.
- `flame-backdrop-generator.ts` — optional backdrop worker controller over
  the existing flame protocol: one persistent CPU/transfer worker, fixed
  256px-class/1M-iteration blurred policy, 300ms trailing debounce, at most
  one request in flight plus one latest pending snapshot, and no synchronous
  fallback. Morphs `suspend()` it and keep the currently displayed source;
  the terminal cloud `resume()`s one fresh request. It screen-composites the
  worker image over dark off-thread output, publishes immutable opaque RGBA
  plus its mean fog color, and exposes `settle()` to frame-exact export.
  Its snapshot carries the schedule/tiling/balloon-legality inputs the
  frozen plot order needs (tiling.ts's bullet). Pure controller, tested.
  THE IMAGE IS ALWAYS DRAWN FOR THE CENTERED FULL-CANVAS PROJECTION
  (`scene.flameProjectionMatrix`, as the Flame render itself is), never the
  panel's. The panel inset
  is a sideways slide of that image and a four-up pane is a crop of it
  (`flameBackdropWindow`), both exact, so `scene.syncProjection` re-places
  the one image and the panel ease, Save PNG at any scale and thumbnails all
  line up with no render of their own. With the panel open the image runs out
  half the inset from the right edge; its edge column is held there, behind
  the panel. `FlameBackdropViewRefresh` holds the ONE refresh rule: the view
  of the last request (camera, canvas size, 4D rotor and slice) must equal
  the live view, whatever moved it. Moving, it redraws at the motion cadence;
  held still for 150ms, it requests the final view at once. Every render mode
  runs it (`frame-loop.ts`). Points, 3D Solid and unlit Surface only repaint a
  new image, so they follow a move; Glass and a lit Surface trace the image
  and would restart on each one, and Flame and 4D Solid bake their pose, so
  those four redraw only at rest (`flameBackdropRestOnly`). Every Save PNG
  first waits for the background to match the view, holding the automatic
  orbit/tumble meanwhile (not while recording). The timeline and motion clip
  exports run the same follower on their virtual clock. Gate: `scripts/flame-backdrop-view.verify.mjs`.
- `flame-gpu-backend.ts` — drives flame WGSL kernels inside the flame worker
  behind `FlameAccumBackend` seam. It owns the device, every live submission,
  the operation count and the teardown; the other three build or run on what
  it holds and destroy nothing. `destroy()` defers the real `device.destroy()`
  until every in-flight op unwinds (`surface-compute.ts`'s
  deferred-teardown idiom one module over, counting OPS rather than
  frames, with the same `destroyed` = teardown REQUESTED /
  `deviceDestroyed` = device GONE split and the same inline teardown
  whenever nothing is in flight, which is what keeps the seam's
  `void destroy()` and gpu-bench's one-device-at-a-time invariant
  untouched).
  The hazard is routine here rather than exotic: every
  palette/supersample/symmetry edit reaches `startAccumulation`, which
  destroys the outgoing backend ON PURPOSE while a superseded `runChunk`
  can still be parked on `mapAsync` over a submitted copy. The ELEVEN
  explicit `GPUBuffer.destroy()` calls that ran AHEAD of the device are
  gone rather than reordered — two of them are the staging buffers a
  parked map holds a pending mapping on, an independent crash vector,
  and `device.destroy()` reclaims all eleven anyway — so the backend now
  holds only the buffers it TOUCHES (params, hist + staging, display +
  staging) and the rest live on their bind groups. `beginOp` refuses new
  work once teardown is requested, which is what bounds the drain to the
  ops already started; the only caller that can reach that refusal is a
  stale `runChunk` whose next generation check discards the result
  regardless. Lifecycle pinned by `flame-gpu-backend.test.ts` over a
  fake device (the class is exported for it); browser gate
  `scripts/flame-teardown.verify.mjs`.
- `flame-gpu-program.ts` — what one accumulation is per dimension: kernel
  text (point-tiled or not), packed buffers, chain count, readback
  converters. The only one of the four that knows 3D from 4D.
- `flame-gpu-resources.ts` — size refusals, then every buffer, bind group and
  pipeline and the warmup dispatch under one `out-of-memory` + `validation`
  scope pair: `createBuffer` never throws, so this is what turns a refused
  allocation into a retryable `FlameGpuSizeError`. A failed build leaves its
  cleanup to the backend's `device.destroy()`.
- `flame-gpu-adaptive-pass.ts` — the finished frame's adaptive gather: its
  lazily allocated buffers, measured row bands, abort check and readback. The
  backend serializes passes and counts each.
- `glass-device.ts` — one Glass session's device, its named buffers and
  textures and compiled pipelines. It runs one job at a time and defers
  `device.destroy()` until that job unwinds.
- `glass-compute.ts` — the rounded-glass engine's passes
  (`docs/rounded-glass.md`), over a `GlassDevice`.
  `GlassCompute` keeps skin, floor light and picture under separate keys, so a
  camera move reuses the skin outside a settled Sealed close-up. The
  focused inclusion's descriptor participates in the shape key. Strips
  follow the measured pace, and
  `SUBMISSION_PIXELS` applies last (`glassStripRows`).
  The 4D escape fill clears the atomic grid and dispatches bounded
  groups of lattice columns. The trace pipeline key distinguishes
  secondary normal footprints. A finished picture can go on to more samples
  (`resume`) and is shown on its way (`refined`); `placeAt` tells which place a
  pixel shows, by the same trace kernel. A trap with a mesh shape brings its
  baked distances (`meshView`), in one texture until another shape is chosen.
- `glass-view.ts` — admission, fit cache and picture inputs for
  both dimensions. The fit ignores camera, rotor and color-only edits.
  The fit cache also holds both point ramps, measured on the fit cloud, so
  a ramp choice never refits, and, once an orbit source asks,
  `glassOrbitFrame` (Surface's bound and walk depth). `glassPointColor`
  builds a map scene's source: Surface's per-map trap values
  (`surfaceTrapIndices`) and Color speed for the orbit sources.
  `glass-session.ts` owns the current session, moving preview, cancellable settle,
  and GPU capture. The 4D slice uses Surface's world plane and shared
  anchor. The thumbnail reads the last Glass image. A captured keyframe
  stores Glass on its workflow entry and arrives through Points.
- `glass-room.ts` — what stands around rounded Glass (the studio, or the
  scene's own floor, backdrop, light and fog) and the lens it is seen
  through, from the settings that Surface reads. It also tells the panel how far
  off the sharp place is, and moves it. Tested.
- `glass-schedule.ts` — which picture rounded Glass draws next, a quick one or the
  finished one, and how coarse the next quick one is. Pure and tested. `glass-session.ts`
  asks it every frame. Exact glass has Surface's `render-tier.ts`.
- `glass-source.ts` — shares Surface's subject precedence, formula CPU
  builders, GPU packers, bounds and color sources in both dimensions. A
  sphairahedron's bound is measured instead (`sphairahedronObjectBall`).
  Runtime pose lives outside the formula descriptor and participates in the
  skin rebuild key. Exact sphere inversion enters the Surface compute
  session under the Glass mode. `glassColorRoute` names what a Glass scene
  colors by (exact, formula or points); the panel and the legend read it.
  `glassFamily` throws the reason where a chain twist or a shape trap leaves a
  forward formula without an estimator, as it does for a broken block: grown
  on points the scene would be another object.
- `glass-color.ts` — ONE DEFINITION of a Glass scene's colors, read by the
  picture's palette and by the legend, so the two cannot drift. Formula
  scenes take Surface's source and tables: one forward slot for the
  escape-time, bulb and Menger families, faces for sphairahedra,
  generations for the Vaults, the shared LUT for the orbit and ramp
  sources. Shape trap falls back to By Transform outside the forward
  families. Map scenes take map colors, the Points ramp, or Surface's
  palette for the orbit sources, all through `surfaceColorLUTFor`.
- `flame-worker.ts` / `flame-worker-core.ts` — flame render worker:
  `FlameWorkerSession` driving CPU or WebGPU accumulation; SAB fast path,
  transfer fallback. A non-flat session retains entry geometry/support but
  accepts a settled `setFourDView` rotor/slice endpoint and restarts its
  accumulation. `setSystem` swaps the system (maps, symmetry and a morph
  sample's crossfade `blend`, schedule, depth lift, 4D lifted maps),
  optionally the look, and optionally RESEEDS
  the orbit stream, then restarts in place — one continuous-motion leg
  frame, never a new worker. Same dimension only (refused, logged,
  otherwise); view, size, tiling and mesh assets stay. Pinned: a swap
  converges to the image a fresh `start` of that system and seed gives
  (3D and 4D), and a blend-0 sample renders exactly like order 1. A live
  `setSymmetry` is the document's own kaleidoscope, so it clears any
  sample's `blend`. GPU failure recovery ladder: retry smaller -> fresh
  device -> CPU fallback.
  OWNERSHIP. `flame-worker-core.ts` owns the commands, the ONE active
  accumulation (generation, engine, progress) and the chunk loop: only it
  starts, replaces or reschedules. `flame-worker-scene.ts` holds what is
  rendered (orbit, view, colors, balloon, tiling, random stream), builds the
  engines' inputs, and each live edit answers whether the histogram is now
  wrong. `flame-backend-selection.ts` holds engine, size and recovery
  (budget, learned ceilings, adapter vetting, the ladder) and ASKS the
  session to restart. `flame-worker-display.ts` owns every frame published
  (snapshot, display slots, tone and estimator settings, the adaptive pass,
  `progress`/`sharedFrame`) and reads the run without changing it.
  `flame-accum-backend.ts` is the engine seam, its failure classes and the
  two CPU engines; `flame-worker-protocol.ts` the commands and events;
  `flame-accum-budget.ts` the memory budget the main thread sends. The
  public names still import from `flame-worker-core.ts`.
- `flame-perf.ts` — opt-in flame throughput diagnostics (`?flameperf`).
- `voxel-worker.ts` / `voxel-worker-core.ts` — solid render worker (transfer
  only). Its non-flat session shares Flame's retained-geometry,
  restart-on-settled-`setFourDView` contract.
- `voxel-material.ts` — the Solid raymarcher's Three.js side: material,
  uniforms, volume and hierarchy textures, floor, tiling and balloon setters.
- `voxel-shader.ts` — the one authority over the Solid program matrix, its
  refusals and cache. Balloon, hierarchy, tiling and floor/environment are
  built by their `voxel-shader-*` module out of `voxel-shader-base.ts`'s exact
  seams; no Three.js. Every program's text is pinned by digest
  (`voxel-shader-digest.test.ts`): a moved byte is deliberate or a bug.
- `worker-host.ts` — disconnects queued events before terminating a worker.
  If the initial post fails, the host releases the worker before throwing.
  A departing Flame or Solid worker wakes a parked export, but only the
  active mode may return to Points.
- `flame-session.ts` — starts the 3D or 4D worker, owns its seed, backend
  fallback, tiling disclosure and shared frame pair. A live tone edit reads
  the last announced slot. With transferred images the worker does that job.
- `solid-session.ts` — owns sampled progress, tiling and the retained entry
  geometry. A changed 4D endpoint closes capture before the worker reply.
  Only a grid with the expected revision opens it again.
- `glass-session.ts` — owns the device from entry through its final draw.
  Focus picking and saving PNG hold the device. An adapter that arrives
  after exit is released without touching the next session.
- `scene-backdrop.ts` — follows the active palette and view, keeps the floor
  tied to the visible source and suspends the generator during morphs. The
  4D view key includes the rotor and the active slice.
- `renderer-eligibility.ts` — tells the panel which renderers the document
  can use (tested): Surface's verdict after Glass's gate, the subject blocks'
  Flame and Solid refusals, and the session changes a new block owes. A
  refused Flame or Solid is left for Points after the refresh returns.
- `renderer-switch.ts` — coordinates mode requests and routes exact sphere
  Glass through Surface. Returning to Points cancels a pending entry even
  when the previous document still shows Points. A click on a running
  tracer leaves any pending restart alone. The target layout is installed
  between the old session’s exit and the new projection snapshot.
  `RendererLayout` keeps the Points preference dormant while a renderer is
  pending or active. `createRendererModes` owns the mode write and tracks
  which controller can return to Points. A controller sees a read-only
  document and its own mode operations. Its worker, flight or tracer serial
  still rejects stale generations within that controller.
- `render-session.ts` — `enter`/`exit`/`terminate` + first-frame-gate for
  Flame, Solid, Surface and Glass controllers. `renderMode` is session-only, never
  persisted. Entry detaches the old handle before termination. If startup
  throws, the gate stays closed and the session deactivates, including on
  restart. An optional `onFirstFrame` fires on the false→true
  TRANSITION alone (the flame marks per progress event, so the
  gate absorbs the repeats), which is one wiring per session rather than
  five call sites that could each forget one.
- `thumbnail-patch.ts` — the pending late thumbnail corrections, pure
  and session-only. A ★ Save to collection or 📍 Add
  keyframe taken during a renderer's STARTUP GAP files an
  entry tagged with that render mode carrying a POINT-CLOUD picture; the
  entry is right (it re-enters the tracer on load), only its picture
  disagrees with its glyph. A thumbnail must be INSTANT — blocking the
  save on a flame convergence would be far worse, and the export modal
  is not available to a save — so the fall-through STAYS and a later
  correction is armed beside it, applied when the session marks its
  first frame. THE INVALIDATION RULE IS THE LOAD-BEARING PART: a saved
  entry froze a DOCUMENT, so a patch applies only while the live
  document still encodes to the string the entry was saved with AND the
  mode is unchanged; otherwise it is dropped, because a stale-but-honest
  picture beats a confident wrong one. Camera + non-flat FourDPose framing
  ride the encoded document, so a manual orbit or rotor/slice change
  invalidates too — the conservative direction. Flat Solid's live
  auto-orbit can invalidate such a correction exactly like a manual camera
  turn. Frozen Flame and parked Surface do not advance it. The two stores
  share one capture per first frame. Glass drawn by Surface reads Surface's
  image and keeps the Glass tag. Tested with the timeline editor.
- `four-d-view.ts` — the session-owned live 4D view container. `FourDPose`
  snapshots rotor + slice as Saved-view framing; auto-motion on/off is a
  browser preference and speed is session-only. During non-flat Flame/Solid,
  manual endpoints are sent to the active worker once on release or after the
  interaction quiet period; automatic tumble stays parked. `FourDTween` is
  the directed pose glide (rotor slerp + slice lerp). `sliceMiddle` keeps the
  middle in use while a new cloud agrees with it to within sampling noise:
  every cloud samples its shape anew, and an Undo would move Surface's cut.
- `rotor4.ts` — SO(4) rotation as renormalizable unit-quaternion pair
  (`RotorPair`); `slerpRotorPair` + `normalizeRotorPair`.
- `recorder.ts` / `mp4-duration.ts` / `webm-duration.ts` — video capture:
  `MediaRecorder` -> MP4 (preferred) or WebM; binary patchers fix missing
  duration metadata. `download.ts` saves every file the app makes.
- `offline-export.ts` / `video-encode.ts` / `mp4-mux.ts` — clips made frame by
  frame on a VIRTUAL clock (`app-clock.ts`). `ClipMaker` is what the two kinds
  share, the timeline's (`timeline-clip.ts`) and a turn of the view
  (`motion-export.ts`): it holds the canvas's size BEFORE it opens an encoder for
  it, says on the button and the status card how far the clip is, saves what
  there is of one that is broken off, and puts the size, the view and the time
  back. ONE AT A TIME: the next waits until the file of the one before is
  written. Before that rule a timeline's clip could begin while a stopped turn
  still held the clock and the size. A FRAME THAT A STOP KEPT FROM BEING DRAWN IS
  NO PART OF THE CLIP: every clip that was stopped in Flame or Solid, or by
  leaving Surface, used to end with a black frame. A frame that WebGL refuses for
  its cost ends the clip and spoils none before it. Tested.
  `video-encode.ts` = WebCodecs H.264 adapter, which first round-trips a
  half-dark, half-light test pattern through a throwaway encoder: a hook on
  `VideoEncoder` sees that frame, the clip never holds it (the
  timeline-motion-block gate's opening row reads the file). `mp4-mux.ts` =
  dependency-free faststart muxer (handles B-frame reordering).
  THE ENCODER NEVER SEES THE CANVAS: each frame is read back through a 2D
  canvas, converted to I420 BT.709 limited range (`rgbaToI420`) and handed
  over as a buffer frame declaring that colour space; `mp4-mux.ts` writes
  the matching `colr` nclx box. Two field failures forced it: a canvas
  frame's sRGB colour space reached the SPS as transfer 13, which players
  reject or mishandle, and on the owner's machine a hardware encoder fed
  the GPU-backed canvas frame encoded ZERO planes (every frame decoded to
  RGB 0,77,0). A session opens only on a config that round-trips a probe
  pattern through `VideoDecoder` (`encoderRoundTrips`), trying the default
  acceleration then `prefer-software`; none passing = no frame-exact
  encoder. Both video exports show a status card (frame N of M, a bar,
  Stop) that stays up after the run naming the saved file. Gated by
  `scripts/timeline-motion-block.verify.mjs`'s playability rows.
  THE RATE AND THE KEYFRAMES ARE THE EXPORT'S OWN (`offlineExportPlan`): a
  keyframe every second frame at 0.45 bits per pixel per frame, or, when
  the planned clip (its authored length, capped at `MAX_RECORDING_SECONDS`)
  could pass 450 MB that way, one every 2 s at 0.35 and no more than keeps
  it inside 450 MB; at least 8 Mbps. `h264CodecCandidates` takes each
  profile's first level whose MaxBR carries that rate. THE 0.35: the
  export used to borrow `recorder.ts`'s realtime rule (~0.08), and a field
  clip of a Surface timeline (1852x960, 60 fps) showed blocks and smears.
  Its P-frames sat at a median QP of 29 and reached 42, the software
  encoder's ceiling: such a frame has no bits left and keeps old content
  in skipped blocks.
  `scripts/video-export-quality.probe.mjs` re-encodes one capture's own
  encoder input under a settings matrix and scores each result against
  that lossless input. MEASURED (RX 7900 XTX box; Chrome 159's software
  OpenH264; a chrome Mandelbulb on a checker floor at 1852x960, which was
  the canvas's device-pixel size, so no upscale): 0.15 scored 29.4 dB
  PSNR-Y with P-frames on the ceiling, 0.25 34.2 dB and still reaching it,
  0.35 39.0 dB with the worst P-frame at QP 35, and 0.5 45.4 dB. The need
  is per frame (60 fps at 0.35 scored 39.5 dB). The rate is a ceiling, not
  a spend: a 4D tumble coded at 4.3 Mbps under every ask. Settled with it:
  constant mode codes as variable does; Chrome refuses quantizer mode and
  Firefox ignores its value; Chrome's Linux hardware encoder failed its first
  frame; VP9 undershot and lost; AV1 gained only 0.7-1.7 dB, not worth giving up
  H.264's player reach. Firefox's encoder (x264, QP floor 10) reaches
  47.0 dB at 0.35. Firefox also hands back a malformed avcC record (every SPS/PPS
  header byte doubled), which `repairAvcC` (`video-encode.ts`) rewrites
  before the muxer sees it. THE KEYFRAMES take away coloured specks that
  stayed beside moving edges until the next keyframe. Chrome's OpenH264
  leaves a 16x16 block as it was in the last frame when its summed
  difference is below what its skipped neighbours, or the block itself,
  were last skipped at, whatever the rate; a few pixels that changed a lot
  stay under that sum. MEASURED on the same clip, samples of a frame off by
  more than 50 levels of 255, and the largest error: 38 and 183 with
  keyframes 2 s apart at 0.35 (18.6 Mbps, 39.0 dB); 28 and 182 at 0.5, so
  more bits do not help (26.5 Mbps, 45.4 dB); 9 and 180 with every second
  frame a keyframe, each for one frame only (29.1 Mbps, 44.5 dB); 13 and 57
  with every frame one (37.0 Mbps, 46.7 dB). On clips of real light at
  1280x720, the Menger Sponge from a moving camera and the 600-Cell Vault
  turning in 4D, a sample that far off was in up to 37% and in 48% of the
  frames; with every third frame a keyframe in 8%, with every second in
  none, for about half as much file again. Firefox's x264 leaves no
  specks (largest error 57 either way) and pays the same half for
  nothing seen: no test tells the two encoders apart yet. The rows, the
  field clip's read-back and the Firefox findings: the probe's header.
- `timeline-clip.ts` — the timeline's clip, 3D and 4D: frame by frame, or filmed
  as it plays where no encoder takes the canvas or a recording runs already. It
  awaits `CloudGenerator.settle()` per frame for determinism.
  The rate is the caller's: the timeline export reads its own session Clip
  rate (`clip-rate.ts`'s 1–60 band and 30 default) once per run, so the
  encoder and the frame clock agree; clip timing is authored milliseconds,
  so frame count = duration x fps and poses at equal times match across
  rates. The duration is `timeline.ts`'s `timelineDurationMs`, which leaves
  out the first step's morph: that step is entered by a CUT, so the clip's
  first frame is the first keyframe in its own renderer (a render keyframe
  parks until it converges and encodes the converged still), never a Points
  morph from whatever the editor showed. One limit is accepted: a render keyframe whose timing is not a whole
  number of frames can add up to one frame, so a Surface-keyframe timeline at
  15 fps runs over its authored length, on every device alike.
  Render keyframes PARK the clock while the render converges, then dwell the
  step's hold on the converged still — authored clip length. A Surface entry
  deferred behind the session door's adapter re-probe parks too
  (`SurfaceSession.opening`): the mode still reads Points until the probe
  lands, and before this park every frame of that wait was encoded against the
  held player clock. The timeline-motion-block gate measured two or three such
  frames per Surface entry on SwiftShader, where no adapter exists and every
  stale door re-probes. Inside a continuous-motion block (`timeline.ts`'s
  `motionLegKind`) every frame instead commits the block's view
  (`block-view.ts`; in 4D the rotor, the slice and the orbit camera together)
  plus the leg's `lerpSystem`/`flameLookMorph` sample as ONE `setSystem`
  restart (pose staged in, reseeded to the entry keyframe's flame seed) and
  awaits its convergence (`RenderProgress.redrawn`) before encoding. The
  block's motion starts at its entry keyframe's resume; an inside leg adopts
  the arriving document at launch and never leaves Flame. A leg that changes
  dimension, tiling, balloon or mesh assets dips through the backdrop instead
  (`leg-dip.ts`), re-entering the render on its arrival behind the veil, and
  restarts the block's motion at the dip's end. 4D entry normalization
  (w-support, colour bounds) stays the entry keyframe's for the whole block,
  and a kaleidoscope change crossfades through `lerpSymmetry`'s `blend` exactly
  as the Points morph does (`setSystem` carries it; both GPU packers thin
  rotated copies through `chaos-game-prepare.ts`'s shared `expandedSlotWeights`, the
  CPU oracle's table).
  A SURFACE block runs the same clock inside the live session:
  `surface-motion-block.ts` (`docs/modules/app-surface-compute.md`). The
  panel's verdicts are judged as the timeline or the scene changes, on
  `surface-leg-verdict-client.ts`'s worker: a kept verdict (by line, compute
  availability, the hatch and the two encoded keyframes) shows at once, the
  rest one leg at a time, the live line before rows and rows before the
  preset marks. A playing show or an offline export postpones them, since a
  verdict's DE builds would compete with its frames. The live line re-judges
  after the edit session's persist and on a render-mode change, keeping its
  words while it does. The PRESET MARKS pass asks the live line's question
  of every preset menu entry, only while Systems is open after a flagged
  Surface keyframe: it authors each entry's arrival (`presetMenuArrival`) in
  8 ms slices, marks the kept verdicts at once and queues the rest, and a
  newer pass (a timeline change, a settled edit, the section toggling, a
  compute availability change) supersedes it. Tested.
- `motion-export.ts` — `MotionClip`, the session's
  automatic motion recorded frame-exactly (4D → tumble, flat → orbit;
  Points refuses; Solid rides BOTH — flat orbit one paint (world-space
  camera), tumble commit the settled-edit path and ONE FULL VOXEL REBUILD
  per frame, the flame clip's cost class, waited off
  Solid's revisions). The flame/solid frame waits TWO PHASES (`restarted`
  takes the picture back to unfinished, then its budget is met), and not at all
  for a view that did not change, which starts nothing over. Flame 3D
  rides a `setProjection` worker command; `FourDView.step` is the
  tumble's UNconditional composition; pose edits/mode switches/gestures/
  exports/resize stop it, also before its encoder is there; offline frames freeze
  the solid turntable's
  ambient advance. Record video waits until a stopped one has given back the
  canvas's size (`giveWay`): the canvas once shrank under the running recorder.
  Length/rate are session sliders; Capture size rides
  `scene.beginExportFrames`; `?motionfps=N` (gate-only) WINS over the
  rate slider. The WebGL arm's clip frames are synchronous drains the
  tier clock never sees; the unwind re-invalidates or the settled latch
  sticks false. Tested. Gate:
  `scripts/motion-export.verify.mjs` (surface legs
  need `--mode=x11::0`). Its motion row
  judges the DECODED FILE's first and last frames, never the live canvas
  mid-record: canvas sampling raced fast clips on a fast GPU. With the panel
  open, the last frame must line up with a PNG saved straight after the clip,
  and the pane must be back beside the panel.
- `clip-rate.ts` — the frame rate of both kinds of clip: its band, its default,
  what a slider's value stands for and what `?motionfps=N` asks for. The panel's
  rate sliders take their ends from here. Tested.
- `clip-notes.ts` — how long a clip or a Timeline with real light in it will
  take, said before it is asked for: from the last finished picture, and what a
  clip's frame takes of one (`REAL_LIGHT_CLIP_SHARE`). A camera move also
  accounts for lighting it can reuse (`docs/surface-real-light.md`). Every
  export says how much is left. Pure, tested.
- `isolation-handoff.ts` — the session-only sessionStorage bridge
  carrying `renderMode`, whether Surface still has to frame the object, and
  whether a link's view was still untouched, across the cross-origin-isolation
  reload (`register-sw.ts`'s `onBeforeIsolationReload`). One that says Points
  leaves the renderer to the address: a link's may still have been on its way.
- `register-sw.ts` — service-worker registration + COOP/COEP bootstrap.
  Takes an `onBeforeIsolationReload` hook, which the isolation reload —
  never the update reload — waits for, so a scene still on its way arrives
  first and the app can snapshot session state the reload is about to destroy
  (any throw swallowed; isolation matters more). A page bound for that reload
  registers immediately instead of waiting for `load`.
- `sw/sw.ts` — Workbox precache + COOP/COEP headers (own TS program).
