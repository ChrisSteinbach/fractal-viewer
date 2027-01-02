# `src/app/` — Surface in the app

How the app chooses an engine for Surface, and its session, progress and pictures.

- `surface-grid-requests.ts` — which session asks that worker for a grid, and
  when one that came goes into the scene: never while a picture is being saved
  (it changes how many steps a ray takes, so rows traced after it would not
  match those before), and never for a system that was swapped since.
  `surfaceGridHolds` refuses a tiled scene, and a balloon whose shell reaches
  into the grid's box at the radius the session starts with. A session on WebGPU
  cancels the one still on its way.
- `surface-session-facts.ts` — what one Surface session decides when it
  starts (4D or not, the block kind, its construction, the glass transport,
  why it is on WebGL, what to say when nothing is drawn) as ONE record, new
  at every start and empty after the end. They were thirteen variables of
  `main()` that each start cleared by hand, and a start that forgot one
  handed it on: from the evening of 25 December 2026 a scene of exact glass
  spheres left `opticsBackend` behind, the next compute session was compiled
  without its placed lights, and every frame was refused ("lighting presence
  must match the session compile gate"), so the scene stayed blank until a
  reload. The `lamps` check of `scripts/glass-controls.verify.mjs` holds it,
  3D and 4D. Add a session's new fact here, never as a variable beside it.
- `surface-session.ts` — how a session starts and ends, 3D and 4D, on either
  engine, for the Surface button and for Glass's exact spheres: asks
  `surface-plan.ts`, puts the object into the scene, then waits for the WebGPU
  renderer or for the link of the WebGL program with the points still on screen.
  `canDraw` unlocks frame scheduling, motion and captures, including clips
  that hold the live loop. `hasFirstFrame` opens separately when a picture
  can be reused. Only then can a saved thumbnail be corrected.
  Every start has its own number (`serial`), against which each late answer is
  checked: a renderer that comes for a session that is over is destroyed, a
  failure of one is ignored. Where WebGPU fails, at the start or later, it enters
  again without. A failed WebGL compile or first draw checks for a lost
  context before reporting the failure and returning to Points.
  The first sphere-inversion picture also reports when WebGL repeats the
  last of its 24 finish entries for deeper generations.
  `fitOwed` moves the camera once to an object that its cloud does
  not show (`docs/modules/app-runtime.md` has the rule and its history). What
  the rest of the app does then comes as events (`onEntered`, `onFirstPicture`,
  `onLeft`), so the class is tested without a browser.
- `surface-plan.ts` — what a session draws, decided before anything is touched,
  so all of it can be tested: document and browser in; estimator, engine,
  materials, camera framing and the panel's words out, or why nothing starts. It
  reads the gate's `kind` and never classifies again, and the kinds that a
  timeline leg can swap in place are built by the leg's own
  `surface-block-frame.ts`. Before, this was a thousand lines in `main()` with
  one arm for each kind; old and new were compared on 40,000 scenes (every
  preset, every ready-made scene and random mixtures, with failing and late
  answers in between), and everything they told the scene, the panel and the
  graphics card was the same.
- `surface-door.ts` — a session's way in. When no graphics card answered and
  that is a while ago, it asks once more before it enters, whatever the answer
  is. A newer entry or another choice of renderer supersedes one that waits.
  The pending button distinguishes exact Glass from Surface, so a link
  copied while the card answers still requests the intended mode.
- `surface-frames.ts` — what a running session draws in each frame of the page,
  3D and 4D, on either engine: previews while the view moves, the finished
  picture once it rests, then nothing. It holds the tier clock, the previews
  switch, the claim of a PNG or a clip on the tracer (`captureHeld`), and the
  whole of the WebGL side; the WebGPU side is `surface-compute-frames.ts`, one
  object it owns. `tick` is the Surface part of `tickRenderModes`; `main()`
  keeps what comes before it (camera, 4D pose, a parked grid, the repaint of a
  new backdrop). The first reusable picture is a presented compute frame
  (including a preview) or a completed WebGL mean. Repairing a thumbnail
  during WebGL preview would synchronously retrace and interrupt the strips.
  A lost context supplies no picture. The callback belongs to one session.
  New rules about when a picture is due go here, with a test.
- `surface-eligibility.ts` — the Surface gate as a pure derivation, and the
  ONE DOOR to it: this file holds the order the gates win in.
  `surface-eligibility-subjects.ts` is the three
  blocks that replace the transforms (their wordings, session and render-mode
  refusals), `-forward.ts` the escape-time and Mandelbulb routes tried when the
  attractor tracer refuses, `-capacity.ts` the authored source budget and the
  record, chain-link and xaos state ceilings, `-engine.ts` the compute-or-WebGL choice,
  `-twist.ts` the chain twist's gate, `-types.ts` the vocabulary. The gate is
  document in, `{status, note, kind}` out — the routing across
  the five analyzers TESTABLE instead of an untestable closure inside
  `main()`; `refreshSurfaceEligibility` is one call into this plus the ui
  write, every decision leaf pinned over the shipped presets. Callers go
  through `surfaceEligibilityOf`, which takes the parts of the document by
  name: a chain twist and a Menger carve have the same fields, and in a list of
  twelve arguments Glass once handed one over as the other. `kind` is
  what a session's plan goes by too, so the button and the session cannot
  disagree. A live xaos graph may have up to 24 active maps and emitters in
  either dimension on either engine. Each base transform contributes one
  state, and the gate uses the builder's limit before pricing engine records.
  `surface-block-leg.ts` reads the route
  per sample of a block leg. `surfaceComputePreferred` is the plain-IFS
  routing beside it: where WebGPU is up, a fold, a fold final, a lighting
  rig, the `?surfacecompute` hatch or a descent record count past the
  WebGL tracer's maps sends an IFS document to compute. A session's
  plan and the leg verdict's engine choice both call it, so the
  verdict worker, which has no session, routes a keyframe as the page
  would. `surfaceTakesMinutesOnWebgl` says whether WebGL takes many minutes
  over a shape of folds or one lit by lamps, in 3D and 4D: parts times levels
  of one distance query, over `SURFACE_WEBGL_QUERY_STEPS`. A scene that opens by
  itself (the menu's ready-made ones, a link that asks for Surface) then stays in
  Points and says so. It refuses nobody who presses Surface. The session keeps who
  opened it, because a page often learns only on the way in that WebGPU has no
  graphics card behind it, and may lose the card later. Opacity 0 on every map
  that would draw refuses the IFS routes with
  the reason, rather than entering a blank frame; the escape-time,
  and Mandelbulb notes disclose that Opacity is not read
  (`SURFACE_OPACITY_UNREAD`) once a map authors one.
- `surface-block-leg.ts` — whether one live Surface session draws a
  continuous-motion block's inside leg IN PLACE (the engines' system
  swaps) or the leg dips through the backdrop (`leg-dip.ts`) and re-enters
  the render at its arrival. Pure, and it re-derives nothing: `lerpSystem` draws the path at
  k / 32, `deriveSurfaceEligibility` routes each sample as the session door
  routes a document, `surfaceDescentRecordCount` prices it and
  `canonicalJson` (exported from `morph.ts` for it) compares blocks. The
  CHEAP rules run first, for every sample: no BAKED subject block at either
  end (sphere inversion and the sphairahedron bake their
  construction at create, and no engine swaps one); the
  schedule, balloon, floor and lighting-rig shape EQUAL at both ends
  (each compiles in or routes, and a leg has no midpoint for them). The
  chain twist is NOT one of them: both engines take it as per-frame
  numbers (uniforms, params wire), so `lerpSystem` carries it and it
  glides. The MENGER CARVE is the same case, a subject block that bakes
  nothing, so two carves with different twists morph in place, 3D and 4D.
  Its LEVELS must match: they are a number in the same params block, so no
  program or record count would see them change, and a whole level of holes
  would open between two frames. Under a carve the transform system is
  dormant, so its schedule and map count are not compared; a carve under the
  balloon never enters Surface (the session door's refusal, not the gate's),
  so it has no route here either. One route kind and one descent record count along the path. The
  count is what sees `lerpSystem`'s weight-0 pop: the shorter side's
  padded maps turn active at the FIRST intermediate sample. On the descent
  kinds (ifs, ifs4) one part of that is EXACT, not sampled: no map goes
  flat inside the leg (`surfaceBlockLegFlatCrossings`). The descent
  inverts each map and divides by a pure fold's weight, so a scale axis
  (W included), a post-affine's determinant, a post's W scale or a fold
  weight that changes sign between the path's ends crosses the analyzers'
  `NEAR_SINGULAR_SIGMA` / `NEAR_ZERO_FOLD_WEIGHT` floor somewhere inside
  it. Any continuous path from a mirrored map to an unmirrored one goes
  singular, so this is the mirror flip's verdict and no artifact of the
  lerp. The k / 32 samples saw that zero only when one landed within the
  floor: Y scale 0.5 -> -0.5 refused at k = 16, but 0.5 -> -0.6 and -0.45,
  a 4D W flip, a post's sign change or half turn, a final transform's flip
  and a fold weight's sign change were all ADMITTED, and the player drew
  the near-flat frames between two samples. Each factor is a `lerp` of the
  ends, so two interior readings of `lerpSystem` fix it (a post's
  determinant is a cubic, judged at its turning points too, where a half
  turn only touches zero). An emitter's step skips its post, as the
  analyzers price it. Forward kinds (escape, bulb) invert no map and keep
  the sampled rule alone. A MIRROR-FLIP BRIDGE was tried and REFUSED by
  the owner on 2026-12-21. It held a flipping scale axis (W included) at
  a tenth of its smaller end magnitude near the crossing, and jumped from
  plus to minus that floor in one frame, so the leg was admitted and drawn
  in place. Its cost was not the problem. MEASURED on the shared CPU
  marcher, at the crossing frame of Sierpinski tetrahedron -> Chiral Lace
  (every Y scale 0.5 -> -0.5): 16-19 steps a ray at floors 0.1-0.02,
  against 6-23 elsewhere on the leg. On the RX 7900 XTX, with another GPU
  client present, so uncertified, the leg's frames cost what its holds
  did: WebGL 19-62 ms against 24-58, and 4D compute (swirl pentatope with
  map 1's W mirrored) 253-356 ms against 228-268. The look was the
  problem. In 3D the tetrahedron squashed into plain, smooth coloured
  discs before the lace sharpened out of them. In 4D the mirrored map's
  pieces swelled into large smooth domes across the frame. The owner chose
  the dip for both, from side-by-side real exports. A flip therefore
  dips, and the lever left is a better near-flat render, not the bridge.
  THE SET PATH
  (`surfaceBlockLegPath`, the owner's accepted look) replaces that pop for
  the union kinds (ifs, ifs4): `morph-set-path.ts`'s `setAdmissibleEnds` grows an
  arriving map out of a duplicate of its nearest departing one, and holds
  a fold that appears from its neutral lengths. An escape chain composes
  its maps rather than uniting them, and a bulb has none, so they stay
  classic. `surfaceBlockLegSystem` is the one sampler, for the admission
  and the player alike: the keyframes themselves at t <= 0 and t >= 1, the
  path between. On a set path only the between-samples must agree on the
  record count, because a duplicate adds a record and nothing to the set.
  Measured (the sheet's SET PATH): in place over the preset pairs, compute
  20 -> 79 and WebGL 15 -> 67, every lift a count change. A fold appearing
  changes the program on both engines, so in place it lifts nothing; the
  player instead ENTERS such a leg once on `surfaceBlockLegEntryEnd` (the
  departure with the path's departure system), and taken as the leg's
  `from` it samples the entered leg: that system at the start, the same
  path between. Measured (the sheet's ENTERED): 36 of 39 compute ifs legs
  and 6 of 8 compute ifs4 legs whose program refuses mid-path then hold
  one program; the player enters on
  compute only (`surface-motion-block.ts`). The
  compiled-program check is INJECTED, because what a program is belongs
  to its engine (compute: the session plan shape and
  `surfaceComputeSessionShapeMismatch`; WebGL: the tracers' variant
  predicates), and pricing it costs a DE build per sample. It runs only
  once every cheap rule has passed, so a caller can pre-flight cheaply at
  leg launch and price programs at play start or in a worker. Each sample
  compares with the DEPARTURE's program, never the block entry's: either
  verdict leaves the session on the arrival. MEASURED
  (`scripts/surface-morph-path.harness.ts`, `docs/harness-sheets.md`):
  authoring edits hold ONE program on every engine that can draw the
  departure; the cheap pre-flight costs at most 2.8 ms, the full one up to
  1.86 s (mandelboxKifs), DE builds all of it.
  PLACEMENT (`surfaceLegPlacementCenter`, `surfaceLegPlacementBall`): a
  swap would re-derive the floor, balloon and focus balls from each
  frame's own DE. Those jump wherever adjacent frames' bounds choose
  differently: the 3D bound switches between its Ritter fit and the
  origin ball, and the fit itself jumps. A leg instead places them about
  the LERPED centre of its endpoint balls. The radius lerps too, grown
  just enough to enclose the frame's ball certified about that centre. On
  a plain 3D IFS that is `balloonEnclosure` of a frame built with its
  `enclosureCenter` there. Every other kind already has an exact ball,
  because its legs are centred on the origin: lens systems, every 4D IFS
  (whose global bound is the origin ball, its fit per-component only),
  escape and bulb. Validity stays the frame's own, and the glide is the
  endpoints'. MEASURED (the sheet's PLACEMENTS): the 3D floor jumped on 5
  of 7 preset legs and on 6/38, 12/37 and 17/36 edit legs, by up to 25%
  of R. Placed, it jumps on 0, 0, 1 and 1, by at most 1.8%, and every
  placement encloses. The residual steps, 4D's included (at most 1.9%,
  woodGrain), are the frame's own certified radius following the probe's
  extremes, not a choice between balls. The lighting bound only scales
  the shadow ray's offset, so each frame keeps its own. The focus ball
  only sets the depth-of-field focal plane, so it takes the placement, unless
  the scene names a place of its own to keep sharp (`surface.focus`). A
  4D block keeps its ENTRY keyframe's w-support, the Flame blocks'
  precedent: the world slice plane does not depend on it, but the slab
  half-width and the legacy normalized centres scale with it.
- `surface-block-frame.ts` — what one in-place swap of a continuous-motion
  Surface block installs: a leg sample's DE, its shade wire (slot colors
  and trap coordinates), its material wire, the compute create-target and
  the ball the frame certifies. Pure, and it derives nothing of its own:
  the DE builders, `surface-slots.ts` and `balloon-ball.ts` do it, called
  exactly as the session's entry calls them, so a swapped frame and a
  fresh entry of the same system cannot disagree. ONE THING IS LEFT OUT: a
  descent no map of which wears a surface pattern skips the native-pattern
  pilot, which nothing else reads and which is nearly all of a build
  (MEASURED in Node: 34 of 37 ms for the 48 maps of the hyper-Menger; in the
  browser a live leg of it stalled the page for up to 484 ms, now 67).
  ONE DEFINITION of the
  compute create-target for the seven swap kinds (`ifs`, `ifs4`, `escape`,
  `escape4`, `bulb`, `menger`, `menger4`): `surfaceComputeSwapTarget` builds a session's own
  target too (the shape trap's half is
  `surfaceComputeShapeTrapTarget`), so a block
  cannot plan a target the session was not created from. The session
  record (`surfaceBlockSessionOf`) is the session's own too:
  a descent's floor yields to its balloon, a forward orbit never
  balloons and keeps its floor, a live chain twist drops the trap (the
  twist itself is each frame's system's, never the session's), and the
  optical model is admitted exactly when the installed wire carries it.
  A carve frame shades its one slot from the dormant transforms' head map
  and reads no material off them (a null wire), as its entry does.
  BALLS: `surfaceBlockEntryBall` is the ball an entry places under
  (`balloonBall`, `balloonBall4`, or the forward kinds' and the carve's
  origin ball of their marching radius), what a leg's endpoints glide between;
  `surfaceBlockFrameBall` is the frame's certified one (a plain 3D IFS's
  `balloonEnclosure` about the leg's centre, else the entry ball, already
  exact about the origin). `surfaceBlockMaterialsRefusal` names a change
  of the wire's compile gates (finish, pattern, optics), which every engine
  compiles in. A lane-only change swaps for free on both. The playback
  that calls it (`surface-motion-block.ts`) refuses tiling before a leg
  launches: its resolution and the lattice camera are session-entry
  choreography. A SET-PATH frame
  passes its `SurfaceBlockShadeBlend`: each keyframe resolves its palette
  over its OWN map count, which one lerped system cannot reproduce, so the
  frame shades each slot from the two keyframes' own colours and trap
  coordinates, read through the path's `fromSource`/`toSource` and lerped
  at `t`. A duplicate wears its source map's colour at the departure, and
  no other map's hue shifts at the leg's first frame.
  `surfaceBlockOriginBound` is a built end's attractor bound about the
  ORIGIN (a 3D ball's centre distance plus its radius; a 4D ball is
  already origin-centred), which prices the set path's neutral fold
  walls.
- `surface-motion-block.ts` — the player of a timeline's Surface block, 3D and
  4D, on either engine: the clock of its motion, the legs that morph inside the
  running session, and the ones that start it anew. Every frame it places the
  block's view (the orbit camera, and in 4D the rotor and slice through
  `pushSurface4View`). Between two keyframes it swaps in step after step of the
  leg (`surfaceBlockLegSystem`) as `surface-block-frame.ts` builds it, through
  `setSystem` on compute and `scene.retargetSurface*` on WebGL, and with it the
  look (`surfaceLookMorph`) and the floor/balloon ball
  (`surfaceLegPlacementBall`): in an export for every frame (in the frame loop's logic phase, so
  before the frame's force frame), live at the pace below. A union-kind leg
  that adds or retires a map, or folds at one end only, draws the SET PATH
  (`surfaceBlockLegPath`): an arriving map grows out of a duplicate, each
  between-sample is shaded from both keyframes' own palettes, and the walls of a
  neutral fold are priced from the two end frames' origin bounds, built once and
  only when a fold needs them. Which leg can morph is `surfaceLegLaunch`'s
  answer, the one the Timeline panel's verdict gives, asked with this session,
  its installed wire and its engine; the end frames come from a small
  `SurfaceLegFrames`, so a leg's arrival is built once and serves as the next
  leg's departure. The document is the arrival's from the launch on. Before,
  this was thirty functions and variables of `main()`; old and new played 3,000
  random timelines the same.
  ENTERING. The launch prices the set path's program once (one between-sample,
  through the compute renderer's `systemMismatch` or
  `scene.surface.surfaceRetargetMismatch`, the tracers' variant predicate). A fold
  appearing changes it, and that leg ENTERS: the session starts anew ONCE on the
  path's departure end (`surfaceBlockLegEntryEnd`: the departure's maps carrying
  the fold at its neutral walls, so the departure's set drawn by the path's
  program), then swaps in place along the path. What a session draws that starts
  now is therefore `entryDocument`'s answer, not the document's, until that leg
  begins, the compute fallback's start included. The block keeps running: at the
  new session's first frame (`sessionDrew`) it moves onto that session, the
  leg's clock starts, the motion goes on from where it stood through the wait,
  the leg's t = 0 swap lands, and the schedule resumes with the leg's morph as
  its lead (`TimelinePlayer.resume(leadMs)`). An export parks through the
  hold, so the clip keeps its authored length. It enters only where compute is
  available, so the entered session traces on compute: the WebGL fold tracer
  draws the neutral walls far too slowly (MEASURED, RX 7900 XTX, 960x540:
  sierpinski's entry end settles in 51.5 s on WebGL against the box-folded
  arrival's 2.5 s, and an export aborts at its capture ceiling; compute 5.4 s
  against 2.2 s). Without compute the leg dips, logged with that reason: an
  accepted limit. A map fading from an opacity its keyframe never authored
  enters the same way (the path writes the solid 1), on WebGL too: it has no
  such walls. A fold retiring keeps the departure's program until the landing,
  which installs the fold-free arrival itself: the engine refuses that one swap,
  and the mid-leg fallback starts anew on the arrival. The block itself starts on
  its entry keyframe's FIRST FRAME rather than at its resume; the hold for that
  outlasts the session door's question for a card (`SurfaceSession.opening`).
  REFUSED. A leg that the launch refuses DIPS THROUGH THE BACKDROP (logged;
  `leg-dip.ts`, as Flame's does; the motion restarts at the dip's end). An
  engine refusal mid-leg still starts the session anew on the arrival directly,
  with no dip: it is rare, and the leg has already morphed partway in Surface.
  THE LIVE PACE. A swap cancels the picture in flight. So on compute one goes
  ahead once the last was drawn, no sooner and no later; WebGL waits for that no
  longer than 150 ms, Flame's throttle. Previews that outlast the throttle used
  to draw nothing until the leg ended. MEASURED (RX 7900 XTX, 960x540, 3 s legs
  in Real light): a step every 52 ms on the Menger sponge, where the throttle
  held it at 164, and 80 ms on the 48 maps of the hyper-Menger, from 207 with the
  pattern pilot of `surface-block-frame.ts` gone as well.
  THE GRID. A retarget drops the 3D distance grid; when playback stops with the
  session still live on the WebGL 3D arm, the block requests one for the system
  its last swap installed, under the scene's grid ticket (an install or a later
  retarget voids it, so a stale build never lands). MEASURED on an RX 7900 XTX,
  with auto-motion off so the camera holds: the settled end of a block against a
  fresh entry of its arrival keyframe is pixel-identical on compute (4D IFS,
  escape chain). On the 3D WebGL arm it was 0.35/255 mean while the block left
  the session gridless, a residual confined to the attractor's micro-detail. With
  the grid restored (2026-12-10, default preset, two flagged keyframes played
  live to their end, grid pinned at 64 via `?surfacegridres`), the end matches a
  same-view re-entry exactly (mean and max |dY| 0); the same run without the
  restore reads 0.214/255 mean, 0.64% of pixels off by more than 8 levels.
  `?surfacestate` publishes the block (`motionBlock`: its pose, the last swap's
  blend and whether that swap installed the document's own system;
  `motionBlockSwaps`; `motionBlockEntries`, the legs that entered) and the
  session's number, which `scripts/timeline-motion-block.verify.mjs`'s Surface
  rows read at every encode.
- `surface-leg-verdict.ts` — what an inside Surface leg does when it
  plays, decided ONCE for the block player and the Timeline panel, so the
  panel cannot promise a morph the player refuses. `surfaceLegLaunch` is
  the player's launch admission, in its order: no tiling, one shape trap,
  `surface-block-leg.ts`'s rules on the leg's path (the set path where it
  applies), a session that swaps in place on the path's route kind, both
  end frames (an estimator refusal), one material
  wire's gates, and on a set path the program check (a change ENTERS on
  compute and refuses on WebGL). A leg into real light also ENTERS when WebGL
  draws its departure, since only WebGPU has that light. What only a live
  session knows is
  INJECTED: `surface-motion-block.ts` passes its session, its installed wire
  and its engine's check; the panel passes the same three made from the departure
  keyframe's own frame (`surfaceLegSessionOf`). Every refusal carries a
  `code` with the fields a reader needs to act on it; `reason` stays the
  console's sentence. `surfaceLegForecast` adds what the player meets
  after the launch, judged by each engine's own comparison
  (`surfaceLegProgramMismatch`): compute plans both frames under the
  settings `surface-session.ts` creates a glass-free session with
  (`surfaceLegComputeSettings`) and the WebGPU default workgroup-storage
  limit, and compares the plan shapes `setSystem` compares; WebGL
  compares the tracers' system wants through the predicates their
  variants call (`app-surface-webgl.md`). The outcomes: `in-place`;
  `enters` (one re-render at the start, and a second on arrival when
  `landing` is set); `lands` (morphs, then re-renders on its arrival);
  `jumps` (its first frame needs another program, so it re-enters on its
  arrival with no morph); `points`. STEADY STATE is what lets the
  departure keyframe stand in for the live session: an in-place leg keeps
  its program to a landing that therefore shares it, and every other
  outcome re-enters on its arrival, which the next leg departs from. The
  midpoint answers for every between-sample (rule 3 gives them one route
  kind and one record count). The compute program holds its box-search
  variant between keyframes. Its tree becomes empty for a sample that needs
  the ball search, and the landing checks the arrived scene's own program.
  The midpoint omits the placement centre and the
  palette blend, which no program reads. `SurfaceLegFrames` memoizes
  frames by role, session and system: the player's next departure is its
  last arrival, and the panel's re-forecasts rebuild only edited
  keyframes. `surfaceLegForecastCopy` words a forecast for a timeline row
  or the live line under Add keyframe: every line within the panel's
  24-word note budget, each refusal with the change that lets the leg
  morph, pinned exhaustively by its test. `surfaceLegEngineOf` picks the
  engine a frame's session would run on (WebGL without WebGPU; compute for
  every kind but a plain IFS, which `surfaceComputePreferred` routes), the
  `engineOf` the panel's verdicts pass.
- `surface-leg-verdict-worker-core.ts`, `surface-leg-verdict-worker.ts`,
  `surface-leg-verdict-client.ts` — the panel's leg verdicts OFF the main
  thread: the Timeline rows, the live line under Add keyframe, the
  preset menu's morph marks and the Evolve dialog's morph option. A request
  is the two encoded keyframes, the line it is worded for, compute availability and the hatch;
  `judgeSurfaceLegVerdict` decodes both, forecasts over `initialState`'s
  base with `surfaceLegEngineOf`, and words it (null when a keyframe does
  not decode or the forecast throws). The worker keeps its own
  `SurfaceLegFrames`, so an unedited departure builds once. The client
  keeps one request in flight, serves the live line and Evolve before rows and
  rows before marks, drops a waiting request its asker has superseded, shares
  identical waiting requests, and keeps 512 verdicts by everything the
  judgment reads (`surfaceLegVerdictKey`). It judges INLINE, by the same
  function, when no worker can be made, after a crash (for good), and for
  a keyframe holding an imported mesh, whose assets live in the page's
  registry only. MEASURED (2026-12-08, CPU, the dev box): a 4D fold leg
  builds its arrival in about a second; Pentatope Gasket to Hyperbox KIFS
  on compute forecast in 3.2 s, one synchronous call, and a preset pass
  from a 4D keyframe took 3.8 s and 4.5 s in all (Pentatope Gasket,
  Hyper-Menger). Judged on the page, as the rows and the live line first
  were, such a leg froze it for seconds on every settled edit. THE
  WORKER'S WEIGHT: 890 KB raw, 258 KB gzip, about a sixth of the offline
  precache. A compute session's shape IS its generated kernel text
  (`surfaceComputeSessionShapeMismatch` compares sources), so judging
  "same session" without restating the codegen means carrying it. The
  GLSL tracers stay out: the WebGL programs are compared through
  `surface-system-program.ts` and its 4D twin (`app-surface-webgl.md`),
  which took the chunk from 1.2 MB. It is precached with every other
  asset: absent offline, verdicts would fall back to the page and stall it.
- `surface-look-morph.ts` — the Surface LOOK across a block leg, the
  sibling of `flame-look-morph.ts`: `surfaceLookOf(state)` projects a
  document into the scene setters' vocabulary (the SurfaceParams
  `setSurfaceParams` takes, `surfaceColorLUT`'s ramp, the fog and balloon
  pairs with their tints as sRGB triples, the balloon's own LUT), and
  `surfaceLookMorph(from, to)` blends two of them. Numbers lerp; periodic
  ones turn the nearest way through `morph-lerp.ts`'s `nearestAngle` (the light's
  azimuth, wrapped back into [-180, 180); the pentagrid's phases and its
  72° rotation, wrapped by the floor's resolver). A same-count rig blends on
  both RESOLVED ends, so a light's normal lerps as a unit direction. The
  color ramp blends as the LUT the tracer samples, not as palette specs:
  the Surface ramp depends on the color source and on gamma as well as the
  palette. It blends only while both ends share a source, and otherwise
  switches with it. An unchanged LUT stays `from`'s array, so the caller
  can skip the upload by identity. Everything else switches at t = 0.5 by
  spreading the midpoint's side, so a field added later still rides the
  switch. Compile-gated fields never differ in an admitted leg
  (`surface-block-leg.ts`), and the morph switches them anyway, so it
  stays total. Endpoints are returned by reference. One module serves both
  dimensions: both tracers and the compute frame spec read the one
  document. The backdrop is NOT here, because the background tween already
  crossfades it on morph legs. Every field it changes but one is one the
  force-frame memo key already keys (the LUTs through their version
  counters), so a look-only export frame re-traces. The one is the camera
  exposure, a field of its own beside the rig: it blends in stops, fades in
  or out against a classic end, and is presented rather than traced. REAL
  LIGHT is a field of its own too, a share from 0 to 1, for the same reason: a
  switch halfway would change the whole picture at once.
- `surface-picture.ts` — small square Surface pictures of scenes that are not
  on screen, for the tiles of the Evolve dialog: one after another, by one
  WebGPU renderer of their own, so the live session is not touched. Traced
  three times as large and averaged as light, then developed with the scene's
  exposure. Mostly 0.2 to 0.6 s each on the RX 7900 XTX; fold-heavy maps 3 to
  6 s, Real light 1.4 to 5.4 s. A larger trace costs far less than more
  samples of a small one, since most of the time is waiting for the card to
  answer. Real light falls back to the ordinary light where it fails, a lost
  card is not asked again until `release()`, and `skip()` ends the picture
  under way. No WebGL twin: a picture that is only a help is not worth a
  program that may compile for a minute, nor the 4D one that can take the
  driver down. Tested with a stand-in renderer.
- `surface-picture-frame.ts` — what that renderer is asked for: every route's
  system and one frame of it, 3D and 4D, from the document alone. What
  the app decides over a session's life (which ball is framed, how the clip
  shape is posed, where the slice lies, how deep to look) is decided here in
  one place out of the same parts: `surface-block-frame.ts`,
  `chamber-content.ts`, `balloonMarch`, `adaptiveSurfaceDetail`. The hit
  distance is the whole canvas's, not the small picture's, or fine threads
  would swell. `surfaceShows` says whether Surface has a picture at all, and
  where it is the only one that has. LEFT OUT: the ordinary light's Depth of
  Field (a blur over the finished picture) and the image of a Flame backdrop.
  Compared by eye with the settled live view on 31 scenes of every route, and
  by `scripts/evolution-lab.verify.mjs`. Tested.
