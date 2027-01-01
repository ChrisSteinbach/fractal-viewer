# `src/app/` — document, persistence and panel UI

App state, the scene document's persistence and libraries, timelines, import/export file formats, the control panel and its controls, and input handling.

- `state-*` are the state modules. `state-model.ts` owns `AppState` and the
  renderer vocabulary. `state-params.ts` supplies the
  same defaults, ranges and detents to reducers, editors and persistence.
  What the settings of a renderer ARE stands with the renderer, so that it can be
  used without the rest of the scene: `points-style.ts` (how the points show
  depth), `solid-params.ts`, `surface-params.ts` (with the sources of its base
  color, and `sessionLight`, which takes the placed lights from a glass session) and
  `glass-settings.ts`. `state-initial.ts` assembles a fresh scene.
- `state-composition.ts` edits maps, schedules, symmetry and morphs.
  `append-transform.ts` is one more map: its id and where "+ Add" puts it.
  `state-subjects.ts` edits optional subject blocks. `state-look.ts` owns
  color, background and palette changes, including the shared primary
  ramp and independent balloon ramp. `state-renderers.ts` edits renderer
  settings.
- `state-xaos.ts` owns block and matrix edits. Mutual-1 chi connectivity
  defines blocks. The isolated-block gesture writes structure, leak dials
  summarize uniform cross-weights and the matrix supports fine edits.
- `state-view.ts` owns selection, display preferences and the dimension of the
  transforms and of the scene.
- `on-screen.ts` says what the renderer in front shows of the document: its
  palette, its backdrop, the floor's tint, and whether the picture is 4D. It stands
  above the settings, because the answer depends on what a renderer can draw: Glass takes Surface's palette and dimension for a
  scene that it draws from its formula. When these stood among the settings, every
  file that read a setting loaded Surface's eligibility and the distance estimate
  with it. Glass takes the dimension from the scene subject, including native 4D
  subject blocks carried over flat placeholder maps. `setBackgroundMode` stands
  here too: Custom starts as a copy of what the screen shows.
- `state-floor.ts` gives Solid, Surface and Glass one scene floor
  (`SceneFloor`): on/off, pattern, tile size, floor light, the Penrose
  details and Backdrop tint. The document keeps the two blocks it always
  carried, Solid's `solid.floor*` and Surface's `groundPlane` +
  `surface.floor*`, so every old link decodes unchanged, and the wire did
  not move. Only `setSceneFloor` edits a floor. It starts from the floor
  the current view draws (`sceneFloor`: Solid's block in Solid, Surface's
  everywhere else, which is what Glass and the exact sphere-inversion glass
  read) and writes the result into both blocks, each with its own copy of
  the Penrose details. A link saved before the floors were joined may carry
  two different floors: each view keeps drawing its own, so the link keeps
  its resolved floors; `sceneFloorsDiffer` (which ignores what a floor
  cannot show) lets the panel say so; the next floor edit makes them one,
  taking the viewed floor. There are no per-renderer floor setters, so no
  path can split the floors again. Composed preset rooms author the scene
  floor too, so a Glass Pearls room is now the floor Solid shows.
  Tile size stays a fraction of the radius each renderer frames the object
  with (Solid's cloud sphere, Surface's session ball, Glass's fitted
  extent); the floor sits 1.02 of that radius below its center in all three.
- `state-model.ts` defines `composedLook` to mark a document whose
  look belongs to the fractal on screen, as the ready-made scenes' does. The
  next replacement of the system drops that look, and the mark with it
  (`preset-load.ts` below). Nothing else reads it, and no control writes it.
- `preset-load.ts` — `presetLoadState`, the whole document edit a preset
  load makes, as one pure reducer: the transforms and every side table
  (finals, symmetry, schedule, trap, tiling, the subject blocks, palette,
  room, backdrop, Glass look). Some tables apply both ways and clear what the preset
  lacks; the room and palette tables only ever set. That clear is
  `clearCompositionBlocks`. `rolledSystemState` applies it for Surprise Me and
  Drift before installing the new lens and symmetry. The chain twist and the depth lift have no preset table and are
  always cleared (a leftover 4D lift would turn a flat arrival into a 4D
  scene). A new composition block belongs there. After a scene with
  `composedLook` it first puts the look of a fresh visit in place of the
  whole look, whatever fields that comes to have, and keeps only the point
  count and what is not in a document. `document-edits.ts` hands every replaced document
  to the scene's materials whole (`pushDocumentLook`). `scene-navigation.ts`'s menu
  handler calls it inside its edit, and the preset menu's morph marks
  judge the documents it returns, so a mark cannot describe a load the
  menu does not make. What the load does besides the edit (the return to
  Points, the renderer hint) belongs to that same handler.
- `preset-morph-marks.ts` — the preset menu's morph marks, the words and
  the documents. `presetMenuArrival` is the document a menu entry's load
  authors over a scene: `presetLoadState` for a preset, and for a ready-made
  scene its own document, applied over the
  current one as a scene load applies it. The camera is no part of it (a
  snapshot carries no pose), so a mark is kept per keyframe and arrival,
  never per orbit. `presetMorphMarkLabel` appends
  “· morphs” to a marked entry's name, and `presetMorphHintCopy` words the
  hint under the menu (checking; none; one; a count), each within the
  16-word hint budget at any count.
- `leg-forecasts.ts` — when the panel's words about a leg are judged, 3D and 4D:
  the rows of the timeline, the line under Add keyframe and the preset menu's
  marks (`surface-leg-verdict.ts` judges, `ui.ts` shows). It asks again after
  each change that can alter an answer: the timeline, the scene at rest, the
  renderer, and WebGPU coming or going, since the engine can decide how a leg
  plays. What something newer has overtaken is dropped. A show or a clip needs
  the computer, so everything waits for its end. The line keeps its last words
  while new ones are on their way: a settled edit must not blank it.
- `surface-lighting-starters.ts` — the ready-made scenes, the preset menu's
  first group: ten whole documents with camera, colors, light and, in 4D,
  the turn and the slice. All open in real light and carry `composedLook`. A
  second view serves screens taller than wide. A scene may have a `tip`, said once
  with its first picture and never over a refusal; `load-hints.ts` carries it to
  the landing. The record is "Ready-made scenes" in
  `docs/surface-real-light.md`.
- `scene-snapshot.ts` — `SceneSnapshot` and the projection between an authored
  scene and live `AppState`. One typed list covers every field except the two
  saved poses. Restore reads only those fields, so a missing lens or dormant
  palette clears the previous one and extra keys cannot change the session.
  Save compacts Glass and preserves the historical distinction between an
  omitted block and an own key set to `undefined` for exact Evolution digests.
  `ImmutableSceneSnapshot` is one that nobody may change, as the Evolution Lab
  keeps them. The public imports through `persist.ts` still work. The field
  policies and
  their tests are described in [Scene persistence](../architecture.md#scene-persistence).
- `persist-*.ts` — the scene wire by document domain, each block's decoder
  beside its encoder: `-wire` (shared number rules), `-variations`,
  `-emitters` (shape specs), `-transforms` (one map), `-subjects` (schedule,
  depth, trap, tiling, subject blocks), `-look` (palettes, background,
  symmetry), `-renderers` (Flame, Solid, Surface and lighting), `-view`
  (camera and 4D pose). They repair portable input; exact crossover parents
  are checked separately, in `evolution-snapshot-validation.ts`. `persist.ts`
  keeps the payload's key order (part of the bytes), the top-level decode,
  the link wrapper and where a scene is loaded from and saved to.
- `persist.ts` — encode/decode scene to `#v1=<base64url>` hash + localStorage.
  Strict never-throwing decoder. Document carries optional `CameraPose` and
  optional `FourDPose` (rotor pair + w-slice; malformed quietly drops to
  `undefined`). THE POSE NAMES THE HYPERPLANE: `sliceW` is the WORLD
  rotated-w plane, PREFERRED on decode over the normalized centre, which is
  a fraction of a cloud whose seed is random per generation. Surface
  measures it from `sliceAnchor`, the cloud's slice middle at the moment of
  saving; ABSENT IS THE 4D ORIGIN, what every document meant before the field,
  so an older link keeps its exact Surface cut until its slice slider or its
  shape is edited. RESTORE MUST
  NOT REWRITE that centre: the document keeps the sender's fraction and
  only RENDERING derives the effective one, or a reload copies a DIFFERENT
  document and the link stops being a fixed point. Undo snapshots stay
  camera/pose-less. Optional fold,
  julian/curl, bipolar and PDJ params encode
  only when present/finite and decode without coercion; family resolvers own
  defaults/domain. A post encodes only when present and non-identity as the
  strict 12-number `[m0..m8,tx,ty,tz]` wire. Absence stays byte-identical.
  A LINK MAY ASK FOR A RENDERER, BESIDE THE SCENE: `encodeLink` adds `openIn` to
  the same JSON, `decodeLink` reads it back, and `encodeScene`, `SceneSnapshot`
  and every other home of a scene know nothing of it. Points is spelled by
  leaving it out, so those links are the bytes they always were; an older build
  ignores the key, and a value nobody knows opens in Points. The address of an
  opened link goes on asking (`opened-link.ts`); this browser's own copy never
  does.
- `opened-link.ts` — what a link asks of the page that opened it, until its
  visitor decides otherwise. THE VIEW STANDS STILL UNTIL SOMEBODY MOVES IT:
  automatic motion waits (`compose-renderers.ts`'s `viewWaits`, in Points, flat Solid and
  "Watch it build") and the stored preference is never written. The camera is
  compared, not its inputs, so every way of moving it counts; a hand on the 4D
  turn or slice says so itself. Any address with a camera holds its view, asking
  or not. THE RENDERER IS ASKED FOR UNTIL ANOTHER IS CHOSEN, reloads and
  dropped tabs included. Both end when another scene arrives. Pure, tested; in
  the browser: `scripts/shared-link.verify.mjs`.
- `address-scenes.ts` — the scene to show after the address changed in the same
  tab: a pasted link, Back and Forward. The browser reloads nothing then, and the
  page used to go on showing the old scene under the new address. A NEW ENTRY IS
  WHAT ITS LINK SAYS, AN ENTRY GONE BACK TO IS WHAT IT SHOWED WHEN IT WAS LEFT,
  in the renderer it was left in:
  the address of the latter lacks whatever was not saved (what automatic motion
  has turned, or a hand in the last moment), and that of a first visit or of a
  scene with local meshes names no scene at all. The entry on screen again is its own link, opened once more, and gets
  what that says. The memory is per page and keyed by the browser's own key for
  the entry (Navigation API); without one, and after a reload, the address
  decides. `popstate` and not `hashchange`: it runs in the task that changes the
  address, before a save on its timer could write the old scene over the new one.
  Our own saves replace the address in silence, so nothing loops. A damaged link
  leaves the scene and says so. A scene with local meshes arrives only once they
  are read: an entry left before that, or whose meshes could not be read, keeps
  the scene it had, and not the one that was still on screen. Pure, tested; in
  the browser:
  `scripts/scene-restore.verify.mjs`.
- `address-view.ts` — the address has the view on screen, for whoever shares a
  scene by copying it. ONCE THE VIEW HAS RESTED SOMEWHERE ELSE FOR 300 MS IT IS
  WRITTEN AGAIN, however it got there: the flight to a chosen scene, a turn or a
  zoom by hand, the 4D turn or slice. Only edits used to write it. A copy showed a
  chosen scene as the one before had been seen (the pentatope from 4.00 away and
  not from 2.23, so at little more than half its size; Sierpinski beside the
  middle), and every move by hand was lost. AUTOMATIC MOTION IS NO MOVE: it never
  rests, so the camera is compared less what that has turned it (`live-view.ts`'s
  `circled`), and a page that was only opened writes nothing. A document whose
  scene has not landed has no camera and no 4D view but what the scene brought
  (`load-hints.ts`), so no address names one scene in the view of another. One
  that is already another scene's, whose local meshes are still being read, is
  left alone (`address-scenes.ts`'s `isAheadOf`). It is no edit and cuts no undo
  step. Pure, tested; in the browser: `scripts/scene-restore.verify.mjs`.
- `viewer-prefs.ts` — per-browser preferences under their own
  `fractal-viewer:prefs` localStorage key, deliberately OUTSIDE the scene
  document: a pref belongs to the person at this browser, so it
  must never ride the `#v1=` hash a shared link carries. localStorage only,
  never the URL/hash/`history`. Never-throwing load with strict validation
  (`false` is a real choice and survives); writes go through
  `updateViewerPrefs` (merge over stored — a bare save of one field would
  drop the others). Four prefs: `lightMarkers` — the light guides over
  Surface and Solid renders, off unless chosen; `linkRenderer` — whether a
  copied link asks for the renderer on screen, off unless chosen; `autoMotion` — one visible Automatic motion
  checkbox and shared 3D auto-orbit / 4D auto-tumble choice, `undefined` =
  never chosen, so boot follows
  prefers-reduced-motion — and `surfacePreview` — the surface
  quick-preview tier on/off; `false` freezes the pane during motion and
  settles straight to full detail on park (both engines), the
  no-patience-guessing line applied to the preview tier,
  with the progress row's one-shot Skip button as the in-the-moment
  escape (both engines). Pure, tested.
- `history.ts` — session-only undo/redo stacks (pure, tested).
- `dialog-focus.ts` keeps a stack of dialogs, each with its opener and
  Escape action. Tab follows the newest dialog and recalculates its stops
  as previews arrive. Escape goes to the oldest so closing a dialog under an
  export leaves the job running. The export inherits the underlying opener
  if its own focus target would disappear. When a gallery refresh replaces
  the focused card during export, the still-open gallery gets focus back
  on its close button.
- `gallery-panel.ts` renders collection cards, routes load and delete by
  saved id, and combines collection size with reduced motion to explain
  when the slideshow is unavailable.
- `evolution-panel.ts` presents workspace actions, comparisons, locks and
  the nine preview cells. It forwards user actions to the lab and retains
  focus and native controls while preview and status updates arrive.
  Rough and final tiles restore from the pixels they already painted.
- `timeline-view.ts` builds the keyframe rows with their timing and motion
  inputs, the loaded mark and Replace, the Surface leg verdicts, and the
  Play, Export clip and Back up buttons. It keeps verdicts and the mark by
  step id so they survive a rebuild. `TimelineEditor` owns the document and
  playback owns the run.
  The Timeline's leg verdicts are judged elsewhere (`leg-forecasts.ts`) and only
  shown here: a row's line is keyed by its step id, so it survives the row
  rebuild every timeline change makes, and the live line under Add
  keyframe is a polite live region whose text changes only with the
  verdict, so an edit that leaves the verdict alone announces nothing.
  A row's picture is its load button (the gallery card's idiom), and the
  keyframe last loaded into the editor (`setTimelineLoaded`, also kept by
  step id across rebuilds) is the one row with an outline, `aria-current`
  and the Replace line. Replace sits on that row because it writes into
  that row: Add keyframe never turns into Replace, so load, change and Add
  still files a variation, and a stray click cannot overwrite a keyframe
  nobody opened. The mark is session state that moves only with the next
  keyframe load. Edits, other loads, undo and shows leave it, so a scene
  loaded over the keyframe can still be written into it. Loading takes the
  gallery load's path: one Undo brings back the scene being edited.
  Replace leaves the scene document alone and offers its own Undo toast.
  A Replace click hands keyboard focus to the rebuilt row's Replace.
- `output-panel.ts` covers what leaves as a file: Save PNG, video and motion
  recording, the clip rates and time notes, the clip-export status card and
  the export progress dialog. Escape on that dialog only ever cancels.
- `progress-view.ts` draws the Flame, Solid and Surface progress rows and
  speaks their quartiles through one hidden live region, comparing before it
  writes because a settled Surface frame re-sends its state every tick.
- `subject-sections.ts` paints the Menger carve, Sphairahedron and Sphere
  inversion sections.
- `replaced-sections.ts` rests the sections that only the maps read while one of
  those blocks stands in for the maps (tested, in every pair of blocks). One
  pass serves all three. `Ui` calls `release` before the owners of those
  controls paint and `rest` after them and after each part it builds anew. When
  each block had a pass of its own, two of the three ran in the middle of a
  paint, and a later owner turned the controls on again.
- `tiling-section.ts` paints the space tiling rows and their per-renderer
  disclosure. It owns the point count and the landed tiling results, which
  the balloon rows read through `landedLatticeCloud`.
- `toast.ts` times the bottom-center toast, holds it while hovered or
  focused and carries its one optional action.
- `legend-view.ts` paints what `legend-spec.ts` decides.
- `transform-list.ts` lists the camera, the maps and the final lens.
- `ui-handlers.ts` declares everything the panel asks of the application,
  composed from each section's own handlers.
- `scene-rows.ts` sets the availability of Fog and Tint, the balloon echo,
  the scene floor and Flame's highlight power across renderers.
- `renderer-sections.ts` shows each renderer's sections, quality controls,
  status block and Surface's condensation section, and remembers the open
  section per render mode. `settle` runs after every section's own gate.
- `mode-switch.ts` owns the render-mode segmented control: the active segment,
  refusals in the buttons' titles and Surface's one-press recovery.
- `view-rows.ts` covers automatic orbit and tumble, continuous zoom, the saved
  view's scope, the 4D slice with its slab refusals and the four-view layout.
- `color-rows.ts` picks the flat, 4D, Solid, Surface colour and backdrop rows
  that apply.
- `scalar-controls.ts` binds the `control-spec.ts` table: exact numeric
  companions, listeners, sync from state and availability.
- `help-box.ts` lists the canvas gestures for the renderer and selection.
- `panel-dialogs.ts` opens About and Describe. Each Describe opening clears the
  scene-link checkbox to match the new session's opt-in.
- `scene-file-actions.ts` covers the file and collection buttons, Copy link
  and the renderer its link opens in.
- `preset-menu.ts` is the "Replace with preset" menu and the Real light scenes
  in it.
  `setPresetMorphMarks`
  relabels the options it is given from their names as the HTML wrote
  them (whitespace collapsed), so clearing the marks restores every name
  exactly, and shows the hint the select is described by.
  `presetSectionOpen` and `presetMenuValues` are what is asked first:
  marks are judged only while Systems is open.
- `evolution-lab.ts` — the Evolution Lab, the dialog behind "Evolve": what
  happens and in which order. It holds the family, the tickets that drop late
  loads, and nothing of the page: `main.ts` hands it the scene on screen, a
  loader and a few more (`EvolutionLabDeps`) and binds its `handlers`, so
  `evolution-lab.test.ts` drives the whole dialog without a browser. The app
  tells it of every other change with `reconcile()`, and holds that off with
  `pauseReconciling()` while a scene arrives in several steps. The rules are pure
  modules beside it: `evolution-candidate.ts` (what counts as a variation:
  A CHILD IS JUDGED BY THE PICTURE IT GETS, below), `evolution-identity.ts` (when
  two scenes are the same one, and when they look the same),
  `evolution-surface-constraint.ts`, `evolution-generation.ts` (which number a
  child gets), `evolution-tile-pass.ts` (one generation pass: a try per frame
  until it goes stale), `evolution-lineage.ts` (the family tree and its limits),
  `evolution-provenance.ts` (how each scene was made), `evolution-workspace.ts`
  (the selection), `evolution-history.ts` (exact scenes for Undo),
  `evolution-comparison.ts` and `evolution-collection-parent.ts` (A and B),
  `evolution-breeding.ts`, `evolution-crossover.ts` and
  `evolution-crossover-candidate.ts` (breeding), `evolution-seed.ts` (the one
  seed derivation they share) and `evolution-lab-view.ts` (what the dialog says).
  `evolution-parameter-sweep.ts` builds the five-by-five grid from one exact
  transform and view. `evolution-sweep.ts` owns its browsing session and
  cancellable adoption. Both dimensions share the spatial controls, and a
  4D scene also exposes W translation and the XW, YW and ZW angles. Every
  preview goes through `EvolutionPictures` with the same seed and framing.
  An out-of-range value leaves the combination unavailable. Adopting a tile
  takes the ordinary exact undoable load and recenters the grid on it.
  THE VIEW IS NO PART OF WHICH SCENE IT IS: the digest leaves out the camera and
  the 4D pose, because automatic motion, which is on by default, moves them all
  the time. With them in, every second opening said that the scene was none of
  the family's. On opening, `followView()` moves the family onto the view on
  screen (`EvolutionLineage.reframe`), but for a scene bred from the collection
  that has its own.
  `judgeEvolutionChild` decides for mutated and bred children alike. A cloud is
  scored by how much of its bounds it fills, but a shape that only Surface can
  show has none worth the name: there Surface decides, and a child has to be such
  a shape again, as one of a cloud has to have a cloud. Of a Menger carve and a
  sphairahedron the shape has to be there (`subjectIsWhole`). A child that looks
  like a parent of its own is none; the view, the ids, how likely a map is picked
  where none is picked, and what a carve or a sphairahedron hides do not count.
  `prepareEvolutionCrossover` refuses two different kinds of shape and sphere
  inversions, whose child was the first parent once more. BEFORE: seven of eight tiles of the
  Mandelbulbs stayed empty, after a pick also those of Hybrid Chain Cube; two
  Mandelboxes bred a copy of one of them in 104 of 137 tries, two Mandelbulbs
  never bred at all.
  THE MORPH OPTION ASKS THE TIMELINE, and has no rule of its own: `morphKeyframe`
  is `timeline.ts`'s `surfaceMotionKeyframe`, `morphVerdict` the verdict client
  that also judges the live line and the preset marks. The answer takes its time,
  so a tile and a bred child wait for it with their ticket in hand; with the
  option off nothing waits. `evolutionCrossoverCandidates` offers one good child
  after another until one is taken. MEASURED with one preset as the last keyframe
  and another on screen: where the scene on screen itself morphs (280 pairs), all
  2,240 tiles filled at the first try; where it does not (441 pairs), none of
  3,528 did in eight. So it does not try longer, it says the Timeline's reason. A
  pass takes a few tenths of a second more, for Swirl Tetrahedron 3 s in all and
  for the 4D one 10 (2 without), where one verdict takes a quarter of a second.
- `evolution-snapshot-validation.ts` — the exact, rejecting check of a crossover
  parent. It never repairs, clamps, rounds or copies: repair is the portable
  codec's job (`persist-*.ts`), and must never become a crossover step. This
  file keeps what only the whole document can answer: the scene's field list,
  map ids and counts, a palette one block needs from another, and the mesh
  budget. The field lists and checks are grouped by domain:
  `evolution-exact-wire.ts` (the primitives), `-variations`, `-shapes`,
  `-transforms` (one map and its 4D extension), `-subjects`, `-look`
  (palettes, background, tints, symmetry), `-renderers` (Flame, Solid,
  Surface, Glass) and `-view` (camera and 4D pose). Every field list
  `satisfies Fields<T>`, so a new document field fails compilation until it is
  given a policy. The order of the calls is behaviour: it decides which refusal
  a scene with several faults gets.
- `evolution-pictures.ts` — the dialog's pictures. ONE RULE: A TILE SHOWS ITS
  SCENE THE WAY A PICK OPENS IT, and `rendererFor` is what both ask. That is
  Surface while Surface is on screen and, wherever the user is, for the shapes
  that Points has only stray dots of (escape-time chains, the Mandelbulb);
  otherwise Points, also for a scene that Surface refuses. A pick made in
  Flame, Solid or Glass lands in Points, as every other load does. Points
  pictures (`points-picture.ts`) come one a frame; Surface pictures
  (`surface-picture.ts`) one after another, the current tile first, with the
  dimmed points in their place until then. Pictures are kept by scene for as
  long as the family keeps it. Closing the dialog gives the graphics card
  back. Without WebGPU the points stay, or the tile says that there is no
  preview. Pure but for its injected painters, tested.
- `edit-session.ts` — burst-coalescing over `history.ts`: one undo checkpoint
  per slider drag + debounced save. All effects injected; pure, tested.
  AN UNDO OR REDO OF AN EDIT LEAVES THE VIEW ALONE: the camera, the 4D turn and
  slice, the speed of the motion, and the renderer. Its cloud lands as an edit
  does and not as a replaced scene, because a replaced landing is a fresh visit,
  which used to switch a 4D slice off, turn the shape and reset the speed. Only
  a step over a replaced scene puts back the view that scene was left with, or
  frames it if it was left before it had landed, and one over the edit that made
  a 4D scene flat puts back its 4D view. Every load says how it
  will land through `load-hints.ts`. A step that comes before that supersedes the
  landing and takes over all it still owed: the renderer, the 4D view, the
  framing. So two quick steps end where two slow ones do, and an edit undone
  while its scene is still morphing in does not leave that scene in the last
  one's view. The hints also hold automatic motion while a renderer is on its
  way, so a saved camera arrives as it was saved; `compose-renderers.ts`'s `viewWaits` holds
  it on while a Surface entry still asks for a WebGPU adapter, in which time a
  scene used to turn by up to 0.12 radians a second. Verified in a browser
  (`scripts/scene-restore.verify.mjs`, `scripts/isolation-reload.verify.mjs`).
- `collection.ts` — persistent multi-slot scene library (localStorage).
  `after(id)` is the drift slideshow's loop cursor. Entries carry optional
  `SavedSceneMode` (on the ENTRY, never inside `encoded`). `importScenes`
  merges backups with dedup + fresh ids. `setThumbnail(id, …)` (and its
  `timeline.ts` twin) replaces ONLY the picture — not `add`,
  which would mint a fresh id and re-bump the entry to the front: a
  correction is not a new save, and the gallery must not reshuffle under
  a user who is only waiting for a render. Pure, tested.
- `timeline.ts` — animation timeline document: ordered keyframe steps (frozen
  encoded scene + thumbnail + `morphMs`/`holdMs` + optional render mode).
  20-step cap (refuses, never evicts). `legSeed(seed, i)` for deterministic
  playback. Not references into the collection. THE FIRST STEP IS ENTERED BY
  A CUT, live and exported alike: `playbackTimings` plays its `morphMs` as
  zero and is the one definition the player's schedule, the duration label
  (`timelineDurationMs`), the export's frame count and file budget, and each
  leg's launch read. A morph into step 0 could only start from whatever the
  editor held when Play or Export was pressed, shown in the editor's
  renderer (Points) and, exported, recorded: a lead-in nobody authored. The
  stored `morphMs` is kept (a reorder that puts another step first brings it
  back; the first row's field is disabled beside that reason). A step with
  no saved camera still fits its attractor on landing, which glides in from
  the editor's camera: every authored keyframe carries a pose, so only an
  imported legacy file reaches it. Optional `motionSpeed`
  (Flame and Surface steps — `isMotionBlockMode`; absent = classic; one
  sanitizer for storage, replace and file import) flags a continuous-motion
  block: a run of flagged steps of ONE render mode. `surfaceMotionKeyframe` is
  the last step when it is a flagged Surface one: what the live line, the preset
  marks and the Evolve dialog's morph option judge from. `motionLegKind` reads a
  leg as classic / enter / inside / leave from its two ends' flags — a leg
  between flagged steps of different modes is a block boundary, read as
  enter — and `inheritedMotionSpeed` gives a newly flagged step the nearest
  earlier flagged speed. `replace(id, content)` writes a scene
  (`TimelineStepContent`: document, picture, mode, Solid status) into an
  existing step: a loaded row's Replace. Id, place, timings and the
  motion speed stay; the speed drops where the new mode cannot carry it.
  It returns the detached old step, and `revertReplace` (its toast's
  Undo) puts that scene and speed back but keeps timings edited since.
  Because a keyframe's document can now change under its id,
  `setThumbnail(id, picture, holding)` patches only a step that still
  holds the document a late correction was taken of. Pure, tested.
- `timeline-editor.ts` handles panel edits and captures the document,
  camera, 4D pose, renderer and current thumbnail for Add and Replace.
  A row gains Replace only after a successful load. Changes stop playback
  before editing and refresh the duration, forecasts and clip notes together.
  Late thumbnail corrections use `thumbnail-patch.ts`. Tested.
- `timeline-player.ts` — timeline playback clock: ABSOLUTE schedule against
  start, catch-up fires only LATEST due leg, but always the first leg first (a
  first keyframe without a hold used to be skipped). `hold()`/`resume()` suspend for
  render keyframes (content-dependent realtime clip length). Pure, tested.
- `timeline-playback.ts` — a run of the timeline, 3D and 4D, in every
  renderer: what each leg does, what waits for a picture, and what the end of
  a run lets go of. A second `DriftPolicy` conducts it. A leg is a load of the
  keyframe's scene with the camera's and the 4D view's glides beside it (a
  zero-length morph lands at once under the leg's own seed:
  `regenerateReplaced`'s cut branch, the background and both glides snap). An
  export is the same run with the recorder rolling, or the offline path.
  Continuous-motion blocks: the entry leg holds like any render keyframe (a
  Surface entry until its session's first frame); inside legs never hold: they
  go, by the arriving step's mode, to an in-place morph of the running session
  (`flame-motion-block.ts`, or `surface-motion-block.ts`) — except a Surface
  leg that must ENTER its path's program first, which holds until the entered
  session's first frame and resumes with `resume(leadMs)`, its morph as the
  lead, so the morph and then its hold keep their authored lengths. An inside
  leg that is refused dips (`leg-dip.ts`): its ready picture resumes the
  schedule with the rest of the dip as the lead, and the motion starts at the
  dip's exact end, whichever frame notices it, so a clip keeps its authored
  length. A picture only counts while its renderer is on screen: one that was
  just left can still have its last word on the way. Pure, tested.
- `scene-restore.ts` applies a decoded scene to the live app. A new load
  releases the previous target's mesh pins. A slow load must still own its
  request and find the same document before it can create a checkpoint.
  Undo and Redo carry any pending landing forward and apply the document
  without taking a new checkpoint. The evolution history authority travels
  with prepared mesh pins. Tested with both delayed and immediate arrivals.
- `scene-navigation.ts` handles presets, Surprise Me and Drift rolls, shared links, Back, Forward and
  the first visit's isolation reload. It applies the camera before Flame
  takes its projection, waits for the landed cloud to place a 4D slice and
  keeps an authored close-up across Surface entries. A pending link waits
  for the graphics probe and yields to another choice. Tested.
- `scene-assets.ts` opens local storage on first use and retains bounded
  caches of the source and distance grids for worker requests. A scene
  without local meshes never opens the store. Tested.
- `scene-library.ts` manages the collection, file imports, backups and
  the mesh checks before playing a sequence. Scene, timeline and collection
  exports use one manifest builder. A later selection supersedes an earlier
  read before trying the flame decoder too. The live document and timeline
  are checked again after storing bundled meshes. Tested.
- `scene-file.ts` — JSON import/export: single-scene + collection backup +
  timeline backup sharing `{app, kind, version}` envelope. `decodeImportFile`
  is the never-throwing trust boundary (entries keep ORIGINAL encoded
  strings). Pure, tested.
- `flame-file-*` — flam3/Apophysis `.flame` XML codec (see
  `docs/flame-interop.md`). Import QR-decomposes 2D coefs onto our
  `Transform`, folds pure-linear blends/posts, degrades unsupported features
  to warnings; palette becomes a full-resolution `RampPalette` (preserved
  whole — see `docs/flame-interop.md`). Export writes XY
  shadow with kaleidoscope baked into explicit xforms. Xaos rows parse and
  export in raw xform order, reindex around dropped maps, and omit at unity.
  `flame-file-vocabulary.ts` is the one owner of the attribute names both
  directions use (a new variation parameter is added there),
  `flame-file-coefs.ts` the 2D affine reading and its decomposition,
  `flame-file-framing.ts` the camera, brightness and export framing,
  `flame-file-xml.ts` how a value is written and read, and
  `flame-file-import.ts` / `flame-file-export.ts` the two directions. Import
  accepts more spellings than export writes, on purpose.
  The genome's `size`/`center`/`scale`/`zoom`/`rotate` import as the
  document's `camera` pose (seen from −z, rolled — flam3's image is a mirror
  of a front view); export writes back the camera shown when it is such a
  view, else re-fits with a note (`docs/flame-interop.md` "Camera").
  Bipolar/PDJ fields round-trip as `bipolar_shift` and `pdj_a..d`; rings has
  no parameter attribute and reads imported/exported `coefs` translation.
  `brightness` maps to exposure INSIDE gamma and scaled by the genome's
  frame area (`flam3ExposureFromBrightness`; calibration in
  `docs/flame-interop.md` "Brightness"); export inverts it at the exported
  frame.
  DOMParser-tied (jsdom tests). Pure, tested.
- `panel-applicability.ts` — which shared control does something in which
  renderer, dimension, Surface session and Glass scene, and the reason the
  panel shows where it does nothing. A table and a matcher, pure and tested;
  the contract is in `docs/panel-ia.md`.
- `glass-panel.ts` — Glass's part of the panel, handed to `ui.ts` as
  `ui.glass`: its section, its Scene color (its own rows for a skin grown on
  points, Surface's section for a formula's skin), the mode button's refusal,
  the status line and one-finger 4D turning. `glassContext` is the one answer
  to what Glass draws and what stands around it; everything else in the panel
  asks the rule table with it.
- `formula-panel.ts` — Chain twist and Shape trap, for Surface and Glass: which
  rows show, that each rests beside its reason while the other is in use
  (`chainTwistGate`; no estimator has both), and where an authored trap would
  show when nothing shows it. Rows through W stay on a formula that refuses
  them, because clearing them is the way out. A twist slider's range is ±3.14,
  not ±π: a range input counts its steps from the minimum, so from −π the middle
  was −0.0016 and no slider could end a twist.
- `edit-hints.ts` — the short line in each section, and in a map's editor, that
  says what a change does in the renderer that draws now. One table, pure and
  tested; `ui.ts` only writes it.
- `composition-source.ts` — resolves the two pickers’ preset and saved
  system keys against current data. Saved scenes are decoded on selection.
- `schedule-editor.ts` — applies System B sources through the affine-only
  reducer, preserves depth on replacement and discloses discarded geometry.
  Depth and lift edits publish on input and settle on release, even when
  zero removed the schedule. The automatic backdrop tracks both.
- `schedule-panel.ts` — owns the System B and Depth lift controls. Restored
  schedules show the installed map count because the source is transient.
- `xaos-editor.ts` — validates edits before history opens. Each saved
  source holds only its incoming maps’ mesh pins through publication. A
  newer choice releases them immediately, and old replies cannot edit the
  document, release newer pins or report an obsolete failure. Only the
  validated transforms cross the switch to Points.
- `xaos-panel.ts` — isolated-block picker, leak rows and matrix. It restores
  invalid cell text, preserves the active drag through input, and reads row
  fallback warnings from the same chaos-game preparation as the renderer.
- `transform-edits.ts` — one gesture baseline per map, final lens, Xaos,
  schedule or Depth lift target. Inputs update Points and eligibility. The
  first commit consumes the baseline before any renderer can re-enter. The
  planner in `transform-edit-effects.ts` compares the whole document with
  both the baseline and landed support. Selection, renderer and document
  changes invalidate pending gestures. `EditSession` owns undo coalescing.
- `map-editor.ts` — selection, map edits, emitter installation and final lens
  commands. Guide drags refresh the panel, slider drags move guides. Only
  the former may rebuild the editor under a live gesture. Mesh imports and
  the emitter picker use the same discrete edit.
- `shape-composer-panel.ts` — shared part controls for a custom emitter or
  Surface trap. Keep incomplete drafts local, synchronize coupled numeric
  bounds and commit only valid shapes on release.
- `ui.ts` — composes the control panel. It builds each view, binds the app's
  handlers to it, refreshes them all from the document in `updateLabels` and
  forwards the public methods. The undo row, the transform editors and the
  edit hints stay here. The undo row pins to the top of the scrolling panel:
  sticky in CSS, and `trackUndoRedoPin` sets `.pinned` from the row's position
  on each panel scroll, the one state CSS cannot see (record:
  `docs/panel-ia.md`). The accordion of `<details name="panel-section">`
  sections belongs to `renderer-sections.ts`.
  What a paint shows may not depend on the paint before it:
  `ui-repaint.test.ts` compares a used panel with a fresh one, element by
  element, after every kind of scene and in every renderer.
- `transform-editor.ts` composes one map or final lens form. It remembers
  the open group across selections and owns the trailing change or arrow
  key commit. A discrete edit commits the target that published it, even
  when a synchronous refresh changes selection.
- `editor-appearance.ts` uses the shared shape composer for emitters and
  resolves the display color on every refresh. A derived palette slot
  moves with map count without writing the document. The final lens has
  color controls and omits the emitter and map opacity.
- `editor-material-values.ts` owns the finish bundles shared with the
  sphairahedron face editor, material presets, pattern scale mapping and
  transform list descriptions. `editor-material.ts` edits Finish and
  Pattern together. Eligibility follows the document route, including
  `surfaceForwardSlot` for routes that read only the first active map.
  A transform's FINISH group carries the same two rules one level up
  (to within half a slider step — a value round-trips through the
  slider's string and persist's rounding), plus a bundle select that is
  UI VOCABULARY ONLY: it SETS the sliders through that same per-field
  write, so Classic clears a finish outright and no bundle stores a
  classic-valued field (detection reads RESOLVED values, so
  `{specular: 0}` alone reads "Matte"). The forward-orbit disclosure
  reads the DOCUMENT's routing kind (`deriveSurfaceEligibility`'s
  `kind`) — NOT the session kind, unobservable here because the editor
  hides for the whole of a surface session. AND METALS READ AS THEIR
  SURROUNDINGS — nearly BLACK against the dark stops, since metalness
  damps the diffuse away
  and the backdrop is the only reflection source. Physically right, a
  mirror in an unlit room, so the hint and `docs/controls.md` DISCLOSE it
  rather than the BRDF fudging it.
- `editor-draft.ts` creates a detached transform draft on selection and
  refresh. `publishTransform` returns a map or final lens edit. Missing
  fields stay absent unless a removal needs to cross the merging reducer.
  A lens has no selection weight, opacity, finish or pattern.
- `editor-axis.ts` builds paired numeric rows and mirror buttons and owns
  degree conversion and input precision. `editor-affine.ts` shares one
  channel implementation across the pre-affine and Post groups. It keeps
  the current decomposition when the document echoes the same post matrix,
  preserving the chosen mirror axis and Euler angles during a drag.
- `editor-w.ts` edits W and Post W. The pre-affine scale follows XYZ until
  explicitly authored. The post scale defaults to one. An unshareable
  automatic value remains visible and the row explains refused edits.
- `editor-range.ts` defines the paired slider and exact input used by the
  transform editor. It keeps both bounds in sync on external edits.
- `variation-fields.ts` defines row order, display labels and edit ranges.
  It imports classic values from `variation-params.ts`. The parameter and fold
  keys also drive draft comparisons, including values hidden on a formula.
  Its test asks for every setting whether a morph, a mutation and a saved scene
  carry it, each of which has a line of its own for it.
- `variation-rows.ts` owns one transform's variation draft, picker and
  controls. The form reads a fresh copy for each geometry edit and owns
  gesture completion. A change to weights alone keeps the existing rows
  and focus, including during compensated Swirl radius edits in 3D and 4D.
  A changed field or formula rebuilds rows from the incoming scene.
  A FOLD variation's weight row carries the lengths that fold actually
  reads nested under it (box limit for a box fold, the sphere pair for a
  sphere fold, all three for a mandelbox — a box fold's `mR`/`fR`
  measured inert). Two rules keep `types.ts`'s "absent means classic
  BYTE-IDENTICALLY" true through an editing session:
  a length is written only once its own slider moves, and
  dragging one back to its classic value REMOVES it. The min-radius
  slider's ceiling IS the fixed radius and moves with it — the fold's
  domain `0 < mR <= fR` enforced in the row, so the readout is never a
  length `resolveFoldRadii` would silently clamp.
- `variation-picker.ts` — Edit Transform's "Add variation…" picker,
  replacing the native select once the catalog outgrew a dropdown: inline
  region (no popover), filter box, catalog groups, roving-tabindex tiles.
  Thumbnails paint when a tile scrolls into view (IntersectionObserver) and
  are cached per session. The first paint also registers recovery from the
  cached pixels, including the icons in applied rows. Without an observer
  (jsdom) nothing paints. Its panel-ia record is in the header.
- `variation-surface-probe.ts` — the picker's Surface badge. Compatibility
  is CONTEXTUAL (lone fold while the map still contracts, fold/swirl on the
  final, chain links, never a blend), so there is no static per-variation
  flag: `compose-editing.ts` hands it `surfaceEligibilityWith` — the Surface button's
  own `deriveSurfaceEligibility` call with only transforms/final swapped —
  and it derives one trial document per candidate. The badge therefore
  cannot disagree with the button, 4D documents get the 4D answer, and a
  future lift shows up with no change here. A candidate refused at the
  default weight is retried at the slider's smallest step; if that passes
  (the fold gate is a contraction bound, monotone in `|w|`), a bisection
  over the 0.05 grid finds the largest admitted weight, which the picker
  shows (◇ 0.45) and adds at. On the final transform the host also offers
  one structured repair, the swirl Radius fit (`prepareFinalSwirlRadiusEdit`
  to `SWIRL_LENS_MAX_RADIUS`); the fitted document is re-derived before it
  is advertised (◇ fit). The first release marked Boxfold alone on every
  shipped half-scale preset because it asked only "as added at weight 1".
- `color-editor.ts` — whole-ramp, axis triple, backdrop pair and tint
  edits share a checkpoint and label refresh path. The scalar and ramp
  controls use the same worker commands from `control-spec.ts`. The
  Balloon ramp is dormant when disabled or unselected. Its live Surface
  restart follows the active session, including exact Glass.
- `color-panel.ts` — picker inputs and ramp mounts. Only update changed
  swatches so a refresh preserves the drag. Points and Solid edit the
  same axis triple. Reset removes the authored override.
- `ramp-editor.ts` — the Custom palette ramp editor, ONE widget mounted into
  the eight shared-palette rows and Balloon's own row (`color-panel.ts`'s
  `mountRampEditor`). Owns no document state: `sync` reflects the payload,
  every operation reports a whole `RampPalette` (`onCustomPalette` /
  `onBalloonCustomPalette`). Adjust sliders apply to the ramp captured when
  a drag began, so a drag out and back is the exact base. Each carries the
  panel's exact-value companion editing the SAME relative amount: number
  edits ride the slider's position into one `adjustLive` path, and a
  commit settles exactly like a release (base forgotten, pair to zero).
  The mount's shared `describedBy` is APPENDED, so the companion keeps its
  own validation message. The strip draws
  every entry as its own band (`rampStripGradient`) and picks the range.
  Image sampling reads pixels through a canvas (browser-verified; jsdom has
  no canvas) and hands them to `palette-ramp.ts`. After a context restore,
  the current image and path repaint without changing the ramp.
- `control-spec.ts` assembles one ordered `SCALAR_CONTROLS` registry for
  lookup, binding and refresh. The order preserves interleaved controls
  such as the two quality selectors and the shared Floor section. Place
  each new scalar in its owning family and add the corresponding HTML row.
  [Panel IA](../panel-ia.md) governs placement and visibility.
- `control-spec-core.ts` owns the spec and effects contracts, exact numeric
  adapters, shared iteration labels and input dispatch. A range's live
  effect and release commit remain separate. `control-spec-color.ts` owns
  shared palette resolution and color effects for scalar and whole-value edits.
- `control-spec-look.ts` owns color, backdrop, fog and Balloon bindings.
  `control-spec-view.ts` groups Points sampling and display, view options
  and the session's export scale. `control-spec-composition.ts` owns symmetry
  and tiling, including the clip selector.
- `control-spec-subjects.ts` owns sphere inversion and sphairahedron inputs.
  `control-spec-twist.ts` builds the same axis and W controls for chain and
  Menger twists. The chain collapses at identity. Menger's default rotation
  and explicit enable switch belong to the carve.
- `control-spec-flame.ts`, `control-spec-solid.ts`, `control-spec-glass.ts`
  and `control-spec-surface.ts` own their renderer bindings and edit timing.
  `control-spec-floor.ts` owns the one floor shared by Solid, Surface and
  Glass, including sparse pentagrid fields. `control-spec-trap.ts` owns
  Surface condensation bands and shape trap geometry and color.
- `range-number-control.ts` — the exact-value companion every panel
  slider is paired with. `enhanceRangeWithNumber` MOVES the live range
  rather than cloning it, and never observes `range.disabled`:
  availability moves through `setDisabled`, so `slider-scroll-guard.ts`'s
  one-frame flip cannot leak onto the field. PRECISION IS THE DOMAIN, not
  the step — `step` is only the Arrow increment, and direct entry may be
  off-step but never off-precision. EVERY ARROW STEP GOES THROUGH
  `quantize`, base AND result, because stepping commits without
  re-validating: otherwise a REFUSED draft steps into a value the control
  rejects typed and is then displayed rounded, panel and document
  disagreeing. `widenToDraft` widens the RANGE in the adapter's space
  (the transform weight's is logarithmic), never to the raw number, and
  `widenLimit` stops it where the saved file would change the value (a
  variation weight's ±100, `w.scale`'s 1.5 ceiling, a Scale below 0). The
  transform editor passes explicit precision (`editor-axis.ts`'s
  `EXACT_LINEAR_PRECISION` 4, matching `persist-wire.ts`'s `round4`;
  `EXACT_DEGREE_PRECISION` 2) to its channel, weight and W rows, and its
  weight row widens past the 20 convenience span on load, sync and typed
  entry.
  PRESETS AGAINST HAND ENTRY (every preset's values set against the
  panel's grids): linear rows equal the wire, so 1/3 and irrational vertices
  type to the same document, except where the document is written at full
  precision (a pure swirl final). Degrees are coarser
  than the wire, and the swirl Radius (3 decimals) with the variation weight
  (2) cannot land the swirl showcases' exact lens — their 0.27/0.47 are the
  final's Scale, not its Radius. The coarser degrees are an accepted limit. The shape trap's rotation
  rows take 3 decimals of a degree, so every stored angle types back.
  Slider spans are not domains: positions, variation weights and flat scales
  past them are typed through `widenToDraft` (post Scale keeps its floor).
  Nothing is missing for the preset backdrops, the
  bundled trap and emitter shapes, trap scale/position/fade or the lattice
  cell scale. The sphairahedron presets' full-precision inversion spheres
  are what Choose sphere writes, bit for bit. Cameras and 4D poses are set
  by hand; reading `PRESET_VIEWS` found no picture that depends on an exact
  one, though an FOV above 60° comes only from a preset or a link.
- `legend-spec.ts` — the color legend as DATA: `deriveLegend`
  returns a plain `LegendSpec` (hidden / gradient bar + three labels /
  swatch strip of labels and color chips) and `ui.ts`'s `paintLegend` only
  paints it. Every family choice — the showcase override, the render-mode
  branches ahead of the document's 4D-ness, the palette-driven renders,
  the colorMode key — lives here, so it is tested without jsdom the way
  `control-spec.ts` is. The one thing it cannot derive is a palette's
  DISPLAY name (index.html's `<option>` labels are the app's single source
  of those), so the caller injects a `paletteName` lookup keyed by which
  `<select>` picked it.
- `describe.ts` + `shorten-url.ts` — the scene description as PROSE:
  `describeScene` composes a post-sized description to copy, edit and
  post; its optional scene link shortens via da.gd (`shorten-url.ts`,
  never-throw, any failure keeps the full link). The module doc owns the
  prose policies and mode dormancy; the subject precedence copies
  `scene-dimension.ts`'s and the family comes from the SAME analyzers
  the renderers route through.
- `describe-session.ts` — the Describe dialog while it is open (tested): the
  seed, whether the link is included, and one link held per session. A short
  link that arrives late replaces only text the user has not edited.
- `surface-focus-controls.ts` — what Depth of Field keeps sharp, in the Depth
  section of Surface and Glass: Pick focus, Use centre and the distance (tested).
  THE DOCUMENT
  KEEPS A PLACE AND THE PANEL SHOWS A DISTANCE, which changes with the camera, so
  `follow` is told of it every frame. The slider goes by the shape's radius, from
  0.02 to 10 of them in equal ratios, and a place beyond an end becomes the end.
  The ends stay put during a drag, or the thumb would slip away from the pointer.
  The hint is a live region: its text is only written when it changes.
- `focus-picker.ts` — Pick focus from the click to the place (tested): it waits
  (`canvas-pick.ts`), asks the picture on screen, and drops the answer when Esc
  came first or the picture went away. SURFACE AND GLASS EACH ANSWER FOR THEIR OWN
  PICTURE through one `FocusView`, which `main.ts` makes for the renderer that is
  on; the panel's distance goes the same way.
- `canvas-pick.ts` — waits for one click or tap on the picture (tested). Drags,
  pinches, the wheel and the right button stay the camera's meanwhile, so the view
  can be turned before picking. Esc stops it. A press that moves more than 5 px by
  mouse or 14 by finger is a drag.
- `color-picker.ts` — the in-app picker (saturation/value field, hue strip,
  hex box) that replaces the platform colour chooser for a touch or pen tap
  and on Android (tested; `tapGetsInAppPicker` is that one predicate, which
  the anchor imports to stand down). Android Chrome's chooser offers about
  seven presets and no page setting widens it (owner report, Chrome 158 /
  Android 13). It edits the tapped `<input type="color">` itself — `value`,
  `input` while picking, ONE `change` on close — so swatch listeners know
  nothing about it, and one delegated listener covers swatches built at
  runtime. The sheet is the panel's LAST CHILD, `position: sticky` at its
  bottom edge: no row's markup hosts it, and its flow space lets every swatch
  scroll clear above it. Both surfaces are `touch-action: none`, so the press
  itself picks; they are not range inputs, so `slider-scroll-guard.ts` never
  sees them. Cancel, Escape and the back gesture (`CloseWatcher`) restore the
  opening value; anything that hides, disables or removes the swatch commits
  and closes. A value written by someone else (undo, a preset, playback) is
  adopted as the new baseline and never reverted or re-committed. Panel IA: an
  input method, not a control — home, consumers, lifetime and timing are the
  swatch's own.
- `color-picker-anchor.ts` — keeps Chrome's native color popup in the
  window (tested). The popup hangs from the input's bottom-left corner and
  only that anchor can be moved: a swatch too near the right or bottom edge
  opens through an invisible stand-in's `showPicker()`, which relays
  `input`/`change` to the real swatch. One delegated capture listener, so
  inputs created at runtime are covered. It STANDS DOWN for a touch or pen
  tap and on Android (UA or `userAgentData`), where `color-picker.ts` takes
  over: Android Chrome's chooser is an
  unanchored dialog, a phone-width window sent nearly every swatch through
  the stand-in, and there a tap opened no dialog at all (owner report,
  Chrome 158 / Android 13). jsdom cannot show the popup's placement.
- `constants.ts` — shared UI/interaction magic numbers.
- `interactions.ts` — pointer/touch/wheel handling (Three.js raycasting).
  Flame's frozen gate is action-specific: it refuses ordinary camera and
  transform motion but admits a Shift-started, release-latched 4D rotor drag,
  Shift-wheel, rotor/slice keys, and the visible Automatic motion preference.
  Pointer rotor edits commit once on release; wheel/keyboard view bursts
  commit once after 150 ms of quiet.
- `slider-scroll-guard.ts` — PREVENTS the panel sliders' tap-jump on
  touch, where an earlier pass repaired it after the fact (tested). The
  jump is the TOUCHSTART default action, not pointerdown's, so the one
  suppression that kills it AND keeps the pan is flipping `disabled` for
  that single handler — on in the pointerdown listener, off in a
  `requestAnimationFrame` callback, before paint, so the disabled look
  never reaches the screen. That kills the native drag too, so the guard
  DRIVES it: past `SLIDE_SLOP_PX` of horizontal travel it maps x onto the
  track, quantizes to the slider's own `step`, and fires `input` per
  change plus the trailing `change` the commit-on-release sliders hang
  off (`numPointsSlider` defers its whole regeneration to it, and a
  programmatic `value` assignment fires nothing). TAP-TO-SET IS GONE ON
  TOUCH by design — on a panel of full-width sliders a tap that lands on
  one is a scroll that has not moved yet far more often than it is an
  edit — and desktop click-to-jump is untouched. The four measured
  suppressions, the repair's doubled `input`, and the refuted
  "`preventDefault()` on pointerdown" claim are in the module's own
  header; verified on real Chromium via
  `scripts/panel-touch-scroll.probe.mjs`. Not verified on WebKit or
  Firefox Android.
