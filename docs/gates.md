# Browser gates and harness sheets

The hand-run browser gates (not npm scripts: they drive a real build or dev
server in a real browser) and the harness-sheet conventions. These paragraphs
moved word for word out of `AGENTS.md`'s Commands section when the file was
split to fit smaller context windows. `AGENTS.md` keeps the npm commands, the
X-cookie and quiet-machine rules, and a one-line index of these gates.
Arguments are `--key=value`. The gates that read theirs through
`scripts/lib/gate-args.mjs` stop at one they do not know: an address without its
`--url=` used to be passed over, and the gate tested another build on its default
port.

The escape-time family's in-app gate (not an npm script — it drives a
real build in a real browser): `npm run build && npm run preview &` then
`node scripts/escape-family.verify.mjs --mode=x11::0`. It loads every preset in
the Escape-time menu group FROM THE MENU, enters Surface, waits on the
`?surfacestate` settle latch and checks four things no unit test reaches: that
each preset enters unaided; that the members of each trio render DIFFERENT
objects; that `PRESET_FINALS` installs and clears in both directions, read out
of the `#v1=` document hash rather than the panel; and WHICH ENGINE each
session takes — measured compute for all nine, which is what keeps the
`core:"bulb"` WGSL kernel from being dead code. It also gates the empty-set
toast, the `antialiasing pass k/8` disclosure, and that a TRUSTED CLICK lands
mid-settle. `--mode=sw` runs everything
but the engine question without a display.

The 4D lifts' gate and the nonlinear slab's reload/capture gate:
`node scripts/surface-4d-lift.verify.mjs --display=:0` and
`node scripts/surface-slab-4d.verify.mjs --display=:0`. Both drive real
builds in real browsers, enter Surface FROM THE UI, and gate the session
latch, DRAW and the compute engine; the lift gate's four cover-class
thickness phases must reproduce zero thickness BYTE FOR BYTE (the fourth is
the Hyperbox KIFS at 0.25, which used to take the GPU down), and the slab
gate pins the share link's carried thickness, a real reload's byte-exact
frame and the thick export. Fixtures, measured rows and history:
`docs/4d-exploration.md`, `docs/surface-slice-thickness.md`.

The 4D explorer balloon gate is self-contained:
`node scripts/explorer-balloon-4d.verify.mjs --mode=sw`. It disables hardware
acceleration and checks the WebGL renderer on a blank page before opening
the app. Only SwiftShader qualifies. It drives Pentatope through
Points, parks the tumble, enables the echo, reloads the app's own copied link,
then compares real SwiftShader canvas frames with the restored echo on/off.
That one path gates the non-flat controls, boot-time ball-uniform sync and the
project-then-invert shader compile/render together. IT COMPARES THE SCENE
REGION, NOT THE FRAME, at a radius the DOCUMENT carries and where the echo is
on screen. It still does NOT separate project-then-invert from
invert-then-project; that needs a rotor pose where they visibly disagree. The
wrong-radius correction and measured record live in the script header.

Sphere-inversion gates (built, `npm run preview`):
`node scripts/sphere-inversion-family.verify.mjs --mode=x11::0` (`--mode=sw`
subset): each preset FROM THE MENU through compute settle, distinct objects,
`#v1=` block, byte-exact link reload, tiled export, `?surfacegl` IoU,
Flame/Solid/4D refusals; `-glass.verify.mjs` the Glass starters + glass
backend, opaque Surface control, 4D slice scrub. Pass `--baseline=<dir>`
to compare against the original Pearls PNGs. The transport invalidation
gate interrupts exact Glass in both dimensions and checks deterministic
re-entry. The export-tile gate checks the boxfold and both exact Glass
presets. Record: the family doc.

Rounded Glass (built app, `npm run build` then `npm run preview`):
`node scripts/glass.verify.mjs --mode=x11::0 --hd`. The gate covers the
WebGPU refusal, all three looks, every control, undo and redo, Sealed 4D
rotation, slice movement, Sealed close-up and zoom-limit notice, link
reload, timeline keyframe load, and PNG agreement at
1× and 2×. `--hd` makes the 2× PNG 1920 × 1080. `--all` walks the full preset menu. Use `--mode=sw` for SwiftShader behavior. The launcher reports the
GPU quiet baseline and the gate prints moving and settled timings. Record:
`docs/rounded-glass.md`.

The shared controls in Glass (built app): `node
scripts/glass-controls.verify.mjs --mode=x11::0 [--only=<check>,…]`. Every
check opens its own page, in 3D and 4D, so any one runs alone. `lamps`: Glass
Pearls and Glass Cross Pearls (4D) with placed lights enter Glass without a
warning, on WebGPU, as the same picture as without them. `light`: Light Angle,
Light Height, Ambient and Environment each change the picture and come back, last
through a reload, and rest beside a reason in the studio and once no floor
catches them. `backdrop`: the studio's sky and the scene's own, and Auto, which
takes the palette that colors the glass, as Surface does. `fog`: Fog and Tint on
the scene's own floor and glass, resting in the studio. `focus`: Depth of Field,
sharp where a click picked and blurred elsewhere, a click on the backdrop, Esc,
the distance and the way back. `quality`: Refinement for the rounded skin and
Antialiasing for exact spheres. `formula`: the chain twist, a shape trap as
color (one with a formula, one from a mesh) and as geometry on Mandelbox,
Mandelbox Brick (4D) and Mandelbulb, still drawn from the formula, each resting
beside the other. `lift`: the Depth lift moves a skin that is grown on points,
and rests on a formula and on exact spheres with its value kept. `previews`: a
drag with and without Quick previews. `fog`, `focus`, `quality` and `formula`
also compare Save PNG, a turn in Surface and a page that loads the scene anew
with the picture on screen. Record: `docs/rounded-glass.md`.

The scene floor (built app): `node scripts/scene-floor.verify.mjs
--mode=x11::0` (`--mode=sw` for SwiftShader behavior). In 3D (Menger Sponge)
and native 4D (Hyper-Menger Sponge) it authors a Penrose floor in Solid and
reads the floor Solid, Surface and Glass are each handed off the renderers'
own inputs (`?surfacestate`'s `floors`, `?glassstate`'s `room`), not the
panel. It checks Glass's studio default with the Floor section disabled, a
switch to Sealed that keeps the surroundings and floor, an edit from Glass
reaching both document blocks, and link reload into all three views. A
hand-made link with two different saved floors keeps each view's own,
shows the note, and joins on the next edit. Frames land in
`scripts/out/scene-floor/`. Record: `docs/modules/app-document-ui.md`'s
`state` entry.

The flame background (built app): `node
scripts/flame-backdrop-view.verify.mjs --mode=x11::0` (`--mode=sw` for
SwiftShader behavior). In 3D (Menger Sponge) and native 4D (Hyper-Menger
Sponge) it turns and zooms by hand, turns the fourth axis in 4D, toggles the
panel, and saves 1× and 2× PNGs, one straight after a drag. It reads
`?backdropstate`, not pixels: the delivered background must be drawn from
the live view and placed for the live projection, and at the moment a PNG is
encoded that projection must be the centered one. It then turns the view and
saves a PNG in Solid, Surface, Glass and Flame. In every mode, Points too, with
the panel open, pixels then say where the subject sits
(`scripts/lib/picture-shift.mjs`): a Collection thumbnail where the PNG has it,
the pane half a panel to the left. `--mode=sw` skips the Surface, Glass
and Flame PNGs, which only the real driver settles in time. Frames land in
`scripts/out/flame-backdrop-view/`. Record: `docs/modules/app-runtime.md`'s
`flame-backdrop-generator` entry.

A dying graphics process (built app): `node scripts/graphics-loss.verify.mjs`
(`--mode=x11::0` for the real driver). It ends the test browser's own graphics
process, as a driver fault does, and the picture must come back as it was: the
backdrop, a flame background, glow and disc points, a lamp's label, a finished
flame and finished glass, in 3D and 4D. Without the repainting every one of them
fails, 54 to 100 % of the picture changed. SwiftShader is too slow for the glass, but
slow enough to be ended while Surface draws the first pixel of a new program: there
the page must be back in Points, and not build that program again. Each case has a
browser of its own. 45 seconds on an RX 7900 XTX, a minute on SwiftShader. Frames
land in `scripts/out/graphics-loss/`. Record: `docs/modules/app-runtime.md`'s
`scene.ts` entry.

The panel's exact-numeric-companion gate (not an npm script — it needs
layout and TRUSTED touch, neither of which jsdom has):
`npm run build && npm run preview &` then
`node scripts/panel-numeric-control.verify.mjs [--viewport=WxH]`. It walks
the states that MINT sliders — eleven families are hand-built at render
time, where the spec table's jsdom pin cannot see them — and gates
completeness, availability parity, 44px targets over unclipped domains,
trusted tap/scroll, and Tab/Arrow/Escape/refusal read out of the `#v1=`
hash rather than the panel, which can disagree with the document. The figures
and caught refusal defect live in the script header. Not verified on WebKit or
Firefox Android.

**Harness sheets** (`scripts/*.harness.ts`, run with
`npx vitest run --config scripts/vitest.harness.config.ts scripts/<name>`)
are this project's executable measurement records — the argument for a
decision, kept runnable rather than summarized. Two shared instruments
carry the rules. `scripts/de-preview.ts` is the SHARED renderer eight of
them import (`renderPreview`, `writeContactSheet`, `encodePng`, and the
`DistanceEstimator`/`PanelStats` vocabulary): a CPU sphere-marcher with
AO/shadow switches, a settable step budget and an always-counted
`exhausted`, so a new sheet writes its estimator and its panel list, NEVER
a ninth marcher. `de-preview-parallel.ts` schedules that SAME marcher
across worker threads behind a data factory — byte-identical tiles pinned
per adoption, 4.1x measured on chain-speckle (`docs/gate-velocity.md`) —
still not a marcher. `scripts/set-extent.ts` is the other: the ONE
definition of "how much of a ball does this set fill, and how far out does
it reach", against a MEMBERSHIP oracle the caller supplies and never a
threshold on a distance — the fill/reach mechanics and the five-copies
story they corrected are `docs/harness-sheets.md`'s. Output lands under
`scripts/out/`, which is gitignored —
regenerate rather than commit megabytes of PNG.

The catalogue of sheets and what each one's verdict was is in
`docs/harness-sheets.md`.

Reproduce the COOP/COEP first-visit reload locally:
`node scripts/isolation-reload.verify.mjs` —
serves the production build over a plain static server with no COOP/COEP
and a deliberately delayed `sw.js`, widening the reload window on demand; a
scene picked inside it, 3D or 4D, must stand in the end as when it is picked
after the reload (`--mode=x11::0` for that part on a real card);
`npm run preview` can trigger the same dance, but only at real localhost timing.

The post-deploy live-site gate: `node scripts/live-site.verify.mjs [url]`
boots the deployed origin (default https://fractal-4d.com) in headless
SwiftShader Chromium and asserts HTTP OK, app boot (`#pointCount` > 0,
`#error` empty), COOP/COEP (`crossOriginIsolated` true post-reload), a
controlling SW, no console errors; exit 2 is a CHECKING failure
(browser/network), not a verdict — rerun. `deploy.yml` runs it
automatically as `verify-live`; hand-run it for another origin, or outside
a deploy (DNS/Pages changes, diagnosing a report against production).

The post-deploy live 4D preset sweep: `node scripts/live-4d-presets.verify.mjs
--mode=sw --tier=fast` (deploy.yml's `verify-live-presets`) drives the six 4D
presets FROM THE MENU on the deployed origin and asserts entered-compute +
first frame; the settle is asserted on the real-driver arm
(`--mode=x11:<display>`) and disclosed on SwiftShader, whose wall is past any
CI window. Record: the script header.

The WebGPU compute-surface and flame teardown gates (not npm scripts — they
need a real Firefox build with WebGPU enabled on a display, and they gate
renderer LIFECYCLE rather than built output, so the dev server hosts them):
`npm run dev &` then `node scripts/surface-teardown.verify.mjs --lens
--toggleId=__modeExit --toggles=20` and `node
scripts/flame-teardown.verify.mjs --toggles=12` — each restarts or exits a
live session while a frame is still parked on submitted GPU work, which used
to take down the whole Firefox process rather than the tab. Exit codes, the
flame gate's INCONCLUSIVE channel, and the measured verdicts (regression
gates, not reproductions, on this stack) in
`docs/surface-compute-renderer.md`.

The flame Save-PNG gate (not an npm script — it asserts what a
downloaded IMAGE contains, which no unit test reaches):
`npm run build && npm run preview &` then
`node scripts/flame-export.verify.mjs https://localhost:4173`. Every saved
PNG is asked only which pinned reference it is closer to (the POINTS cloud
or the converged FLAME; SOLID's phase, the TRACE) and whether it landed only
once the accumulation FINISHED. In 3D and 4D, at 1× and 2×, a PNG saved with
the panel open must also line up with one from a session without the panel.
Record and figures: `docs/architecture.md`.

The forward-Surface camera gate (not an npm script — it asserts where the
camera sits when a Surface session enters, in the whole app): `npm
run dev &` then `node scripts/surface-camera-keep.verify.mjs`
(SwiftShader; the URL is a positional argument). Loads the Classic Mandelbox,
asserts the fresh load FITS the bailout ball, that a wheel zoom survives a
Points round trip, and that a two-keyframe timeline lands each keyframe's own
saved pose in Surface on playback. The camera is read from the persisted
document after a `pagehide` flush. Fails 3 of 9 checks on the build where the
fit ran on every entry (`SurfaceSession.fitOwed`,
`docs/modules/app-runtime.md`).

The Evolve dialog (built app): `npm run build && npm run preview &` then
`node scripts/evolution-lab.verify.mjs`. It works the dialog through its own
controls, in 3D and 4D side by side: opening leaves the scene alone and fills all
eight tiles, and the option for children that morph says that it needs a
keyframe; a picked tile, Parent and Forward bring exactly the scenes they name;
A shows on the canvas and leaving it restores the selection; two pinned scenes
breed a child that is neither of them; a branch is pruned; saving adds just the
scene; a locked trait stays, and with all of them locked the tiles say why they
stay empty; Undo after closing is recognized; another scene detaches the dialog until a new root is
made; closing half-way stops the tiles. It passed on the code inside `main()`
before that became `src/app/evolution-lab.ts`, and on the module after. Beside
that it holds the previews against the live view: the tile in the middle shows
what is on screen, and a tile that is picked showed what then comes on screen,
in Points, in Surface, for a shape that only Surface can show and for one that is
not made of maps (a sphairahedron, a 4D Menger carve), 3D and 4D; and after a
drag with the dialog closed it knows the scene and shows it turned. Seen
from some distance (44 pixels across), the two are 0.05 to 0.09 apart where
another variation, or the same scene in the other renderer, is 0.15 to 1.3; the
limit is 0.16, and a Surface preview must also be nearer than the one of Points.
With a keyframe it asks for children that morph from it, of a warped scene in 3D
and one in 4D: all eight tiles fill, and once the wild one is picked the
Timeline's own line says that it morphs; from a tiled scene nothing does, and the
dialog says why. Fifty seconds with `--mode=x11::0`. SwiftShader takes half as long, but there one
Surface preview takes most of a minute, so only those of Points are compared and
nothing morphs.

The guides around the cloud in Points (built app): `npm run build && npm run
preview &` then `node scripts/guides.verify.mjs`. It reads the line drawings of a
frame off the WebGL calls. In 3D a box for each map, in 4D the wireframe of each
of the five polytopes, for a sphairahedron the lines of its spheres, and nothing
of the kind for other 4D presets. Both stay through a small edit, its Undo and
Redo, another scene and its Undo, a visit to Flame and a link; Show guides
switches them off and on with the grid; a kaleidoscope takes the wireframe away
and its Undo brings it back. The cloud reaches the wireframe on all four sides of
the picture and stays inside, as it comes and after turning it by hand in three
dimensions and in the fourth. It fails on the build from before
`src/app/guides.ts`, which drew no wireframe at all, and on one whose lines do not
turn with the cloud. Six seconds with `--mode=x11::0`, eight on SwiftShader.

What brings a scene back (built app): `npm run build && npm run preview &` then
`node scripts/scene-restore.verify.mjs`. With automatic motion on, in 3D and 4D:
Undo and Redo of an edit leave the camera, the 4D turn and slice and the speed
alone in all four renderers; two quick ones stay in the renderer; across a
replaced scene each comes back as it was left, and so does a 4D scene that was
made flat, by one step or by two quick ones; a scene from the collection opens as
it was saved, also when an edit is made and undone while it is still on its way;
and the same once more without the background worker. Then links, between
3D and 4D, by the browser's own navigation: a pasted one shows its scene without
a reload, on screen and in the address, and so does the same one again; Back and
Forward show each scene as it was left, in the renderer it was left in; of three
at once the last stays; an address without a scene changes nothing; an edit adds
no history entry. With `--mode=x11::0` 35 seconds, on SwiftShader about a minute
and a half. Policy: `src/app/load-hints.ts` and `src/app/address-scenes.ts`.

What a link does for whoever opens it (built app): `npm run build && npm run
preview &` then `node scripts/shared-link.verify.mjs`, with automatic motion on,
in 3D and 4D. Copy link writes the bytes it always wrote until **Link opens in
…** is ticked, and then asks for the renderer on screen, in a description too.
Such a link opens in Flame, Solid, Surface and Glass, once, from where it was
sent, and again after a reload until another renderer is chosen; links from
before and unknown requests open in Points. The view of any link stands still
for ten seconds, to the pixel, and is the one Flame renders; a drag or Space
starts the motion and writes no preference. A close-up of each of nine shapes
that Surface frames anew stays one, and is framed anew without the request. The
same on a first visit, which reloads itself, also when that comes before the
browser has said whether it has WebGPU; in the same tab, with Back; and without
WebGPU, where Points and the reason stay. The first visits run on a server of
the check's own that sends no isolation headers, as GitHub Pages does
(`scripts/lib/unisolated-server.mjs`, shared with the isolation-reload gate).
About 50 seconds on the real card, and two and a half minutes on SwiftShader
in two halves side by side (`--only=open,close` and
`--only=copy,still,first,tab,refused`). Policy: `src/app/opened-link.ts`.

The continuous-motion timeline gate (not an npm script — it asserts what the
frame-exact export hands the worker and the encoder): `npm run build && npm run
preview &` then `node scripts/timeline-motion-block.verify.mjs`. Builds a
flagged two-Flame-keyframe block through the panel in 3D (geometry + palette
leg) and 4D (Pentatope -> 16-cell under the tumble), exports it, and asserts
the authored frame count, ONE flame session start, exactly one `setSystem` per
block frame with one reseed value, a pose that moves every frame, a camera that
glides from the first keyframe's saved distance to the second's (saved zoomed
out) and lands on it, the look/map blend, a live run stopped in mid-leg landing
on the arriving keyframe, and that THE FILE PLAYS: SPS colour BT.709 limited range and a decode,
on a plain origin that answers byte ranges, lasting the authored 3 s (the first
keyframe is a cut, so its morph adds none), whose
three sampled times each land where asked and show a picture standing off its
backdrop (`cover`, the pixels off their row's median), not one flat colour.
Without byte ranges Chrome cannot seek, and every sample had read frame 0. Each
sample also reports `shown`, the frame the video actually presented
(`scripts/lib/clip-decode.mjs`, shared with the motion-export gate):
`seeked` alone fired before the new frame on a busy SwiftShader browser. The
3D timeline is then re-exported at 15 and at 60 fps through
the Timeline section's own Clip rate: 45 and 180 frames and samples over the
same 3 s, and every block frame's pose equal (to 1e-6) to the 30 fps export's
at the same virtual time. It must be the SAME authored timeline: a fresh
authoring saves the keyframes' camera wherever the turntable had got to, so two
authorings never share poses. The SURFACE rows author three flagged Surface
keyframes per case through the panel (the preset; Transform 1's Position X
moved and the map count changed, 3D removing a map and 4D adding one; the
balloon echo turned on) and read the `?surfacestate` probe at every encode:
one Surface session on the expected engine holds the whole first block, one
in-place swap per leg frame plus the landing, a blend that climbs through
intermediates to exactly 1 on the swap that installs the arrival document's
own system (and on no earlier one), the map count changing in place on the
set path (the leg's first swap installs the departure's maps, its landing
the arrival's, every swap between the larger count), a pose that moves every
frame, a camera at every frame between the two saved ones at exactly the blend
its swap sampled and at rest on the second's saved view,
and the balloon leg refused with its reason, played classically, the block
restarting in a new session. Each case runs in a browser context of its own:
a preset load keeps the saved document's balloon echo, so a shared page
carried one case's balloon into the next. `--mode=sw` (the default) runs the
Flame rows and, in a browser of their own, Surface 3D and 4D on the WebGL arms
(SwiftShader has no WebGPU adapter) at 160x100 in 3D and 128x80 in 4D.
The full-quality 4D balloon trace originally hit the 60 s capture ceiling at
320x200. At 160x100 a run saved just 66 of 75 frames after the next trace
took 62 s. The smaller viewport keeps the full clip and timing assertions. With no
adapter every stale Surface door re-probes, so this mode is also where the
authored-length row catches an export that encodes during that wait. A failed
export ends the gate's wait at the app's status card, which the clip row then
quotes. `--mode=x11::0` (Xwayland cookie exported) runs only Surface: the
routing's own engines plus the `?surfacecompute`/`?surfacegl` mirrors, so all
four swap paths export, the 4D WebGL mirror only with `--unsafe-4d-webgl`. On
the RX 7900 XTX that tracer has page-faulted the GPU on swirlPentatope, the
balloon echo on or off, and the kernel's ring reset reaches every GPU client
on the desktop: a radeonsi driver defect, not pursued
(`docs/surface-glsl-tracers.md`). SwiftShader's 4D case covers that swap path. Both modes export the Surface cases at 30 fps: at 15 fps the
timeline export itself runs over the authored length, on both devices alike:
an accepted limit, since a render keyframe whose timing is not a whole number
of frames can add up to one frame. THE FOLD rows author two flagged Surface keyframes (a
preset, then the same maps each box-folded, opened as a `#v1=` link) and
export the fold-appearing leg: where compute is available it ENTERS its
session once on the set path's departure end, so ONE entered session holds
the whole leg and the arrival's hold (one swap per leg frame plus the
landing, the blend to exactly 1, the pose moving across the entry, one
entry counted); without it, the leg is refused with the WebGL fold tracer's
reason and plays classically. 3D on both modes, 4D (compute only) on the
real driver. THE CARVE rows author two flagged Menger-carve keyframes with
different twists the same way (the second saved zoomed out, once the entry's
fit has come to rest) and export the leg: ONE session holds both holds and the
leg, one swap per leg frame plus the landing, and every angle and offset the
swaps install climbs from the first keyframe's to the second's. 3D on both
modes (compute and `?surfacegl` on the real driver), 4D on the real driver.
THE LIGHT rows author two flagged keyframes of one scene, the second with Real
light on, and export the leg on the real driver alone: a 3D preset starts on
WebGL, so its leg enters WebGPU once and morphs in place from there, and a 4D
one swaps in the session it has; the share of the picture in real light is 0
through the first hold, each swap's own blend along the leg, and 1 through the
second hold. `--only=flame|surface|fold|carve|light` narrows either. Its header records
the measured runs and the non-vacuity cases. Record: `docs/modules/app-runtime.md`
(`offline-export`, `block-motion`).

The authored-Surface-lighting gate (not an npm script — it drives the
production build's lighting controls, reloads and exports): `npm run build &&
npm run preview &` then `node scripts/cinematic-lighting.verify.mjs
--display=:0` (or `npm run verify -- --mode=x11::0 cinematic-lighting`).
Defaults run cathedral, balloon-cavern and slice4 on both engines with every
check and both exports; `--scene`, `--engine`, `--export`, `--checks` and
`--size` narrow a run, and any narrowing marks the report's qualification
"partial matrix". On a real driver the slice4 x webgl case is skipped with a
printed reason unless `--unsafe-4d-webgl` is passed: the 4D WebGL tracer has
page-faulted the RX 7900 XTX, and the ring reset reaches every GPU client on
the desktop (`docs/surface-glsl-tracers.md`). The skip also marks the matrix
partial. Without `--display` it runs on SwiftShader, which runs that case.
Header: the script; record: `docs/cinematic-surface-lighting.md`.

The camera exposure (built app): `node scripts/surface-exposure.verify.mjs
--mode=x11::0`. In 3D (Menger cathedral, both engines) and 4D (a lit
Pentatope, WebGPU) it switches the exposure on, drags it, switches it off,
reloads its link and saves it whole and in bands. Moving the exposure must
trace nothing, off must return the classic bytes, a PNG must match the pane
to two levels (the CPU curve against the shader's), and an exported clip must
hold the pane's brightness. 4D WebGL runs on SwiftShader only, about four
minutes: `--mode=sw --only=4d-webgl`. Record:
`docs/cinematic-surface-lighting.md`.

Real light (built app): `node scripts/surface-real-light.verify.mjs
--mode=x11::0`. In 3D (Menger sponge), in 4D (Hyper-Menger sponge) and on that
sponge in metal, chrome and matt side by side it clicks the switch on and off
again, which must restore the ordinary picture byte for byte, moves the exposure
without a trace, reloads the link, and saves the picture whole and in bands.
Then it drags the view, in 4D turning the shape: pictures must keep coming, and
the last of them must show the finished picture's light. A motion clip must say
beforehand how long it takes, start with that light and move. Without WebGPU the
switch must rest beside its reason. The Menger sponge, a lamp-lit 4D Pentatope
and a Mandelbulb are also compared with exact light (`?reallightreference`).
The sponge and the Pentatope then do it all once more in mist, which must leave
no trace when its slider is back at 0. Both sponges do it once more through a
lens: the place that was clicked must look as it does without one and the rest
must not, and switching Depth of Field off must restore the picture byte for byte.
About six minutes on an RX 7900 XTX, of which mist takes one
and a half and the lens two. `--mode=sw` checks the resting switch alone, in
3D and 4D, in one: pictures in real light take minutes on SwiftShader. Record:
`docs/surface-real-light.md`.

Ready-made scenes (built app): `node scripts/ready-made-scenes.verify.mjs
--mode=x11::0`. It chooses every scene of the menu's Real light group, 3D and 4D.
The document must be the authored one, its camera and 4D turn included; the
picture must finish, not be blank, and hold still. The preset chosen next must
arrive as on a fresh visit, in the document and in the backdrop on screen, Undo
must bring the scene back, and a tall screen must get its own view. A scene with a
tip must say it once, and another slice of the snow crystal must be another picture.
Three minutes. `--mode=sw` leaves the pictures out and checks that without WebGPU
the scenes open in the ordinary light or say why they stay in Points, that a slow one
starts when Surface is pressed, and that a link to one says the same. Record:
`docs/surface-real-light.md`.

Depth of Field in the ordinary light (built app): `node
scripts/surface-dof.verify.mjs --display=:0`. In 3D on WebGL the checkbox and a new
backdrop must act without a trace. There and in 4D (Pentatope, WebGPU) it picks two
places by clicking them: each must be sharp when it was picked and blurred when the
other was, a click beside the shape must go on waiting, Esc must stop that, and
"Use centre" must bring the first picture back byte for byte. 25 seconds.
