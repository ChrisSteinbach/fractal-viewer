# Controls

Fractal Explorer keeps one selection in the shared **Transforms** section
(its **Select to edit** list): choose **🎥 Camera View** for camera mode, or a
specific **Transform N** to edit that map. The selection and editor stay put
while switching renderers. Canvas guide-box gestures are available only in the
flat **∴ Points** view; Flame, Solid, Surface, and the 4D Points projection keep
the editor selection but route canvas gestures to their own camera/view behavior.
The help box (top-left) always shows the active mode and its gestures, adapting
the wording to the device: mouse verbs
("Drag", "Right-drag", "Scroll") on pointer devices, finger gestures on touch.

## Camera mode

Orbit around the fractal without changing it. While the system is flat, the
camera also orbits by itself — a slow turntable, paused whenever your hand is
on the canvas; see **View** below.

| Input            | Action                           |
| ---------------- | -------------------------------- |
| Left-drag        | Orbit (rotate around the target) |
| Right-drag       | Pan (shift the target)           |
| Mouse wheel      | Zoom in / out                    |
| One finger drag  | Orbit                            |
| Two finger drag  | Pan                              |
| Two finger pinch | Zoom                             |

Phi (vertical orbit) is clamped just shy of the poles and ordinary zoom keeps
the orbit radius within `[1, 100]` — see `src/view/orbit.ts`. Turn on
**Continuous zoom** in **View** to continue inward after radius 1: the camera
stays one unit from its maintained target and the lens narrows instead of
crossing through that focus. Right-drag or two-finger drag first to place the
target on the region you want to follow.

### Keyboard

The canvas is a focus target: **Tab** to it (or click it) and the viewpoint is
fully drivable without a pointer — for some users this is the primary path,
not a shortcut layer. Keys act only while the canvas has focus, so they never
fight the panel's own sliders; held keys repeat for continuous motion.

| Key        | Action                                                                                                                                                                                                    |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Arrow keys | Orbit (the plain drag, one nudge at a time)                                                                                                                                                               |
| `+` / `-`  | Zoom in / out (one wheel notch each)                                                                                                                                                                      |
| Space      | Pause / resume Automatic motion — 3D auto-orbit or 4D auto-tumble, the same single choice as the panel checkbox (see **View** below). On a view a link has just opened, start the motion that waits there |

Panning stays pointer-only (right-drag / two-finger drag); the orbit + zoom
pair reaches every framing the auto-fit starts from. The key vocabulary lives
in `src/app/keyboard-camera.ts`.

## 4D projection

While the current system is non-flat (see **View** below), the point cloud
renders as a 4D projection; plain gestures still orbit/pan/zoom it exactly as
above. Holding **Shift** retargets the left-drag and the wheel to turn the two
hidden rotation planes instead — Hanson's "rolling ball" scheme, restricted to
coordinate planes:

| Input               | Action                          |
| ------------------- | ------------------------------- |
| Shift + left-drag   | Turn the XW (↔) / YW (↕) planes |
| Shift + mouse wheel | Turn the ZW plane               |

Touch devices have no Shift key, so touch always orbits; turn a map's own
w-planes instead from its **4D** editor group, or sweep **View**'s **W
slice** slider.

With the canvas focused, the same Shift convention carries to the keyboard —
the 4D viewpoint is as pointer-free as the 3D one:

| Key                     | Action                                                         |
| ----------------------- | -------------------------------------------------------------- |
| Shift + ← / →           | Turn the XW plane                                              |
| Shift + ↑ / ↓           | Turn the YW plane                                              |
| Shift + PageUp / PageDn | Turn the ZW plane (the Shift-wheel's job)                      |
| `[` / `]`               | Nudge the **W slice** center (only while the slice is enabled) |

Space toggles the auto-tumble here, exactly as it toggles the auto-orbit on a
flat scene — one shared preference either way.

During a non-flat **Flame** render, the ordinary camera and transform gestures
remain frozen, but the 4D view vocabulary stays available: a Shift-started
rotor drag remains latched even if Shift is released, Shift-wheel and the
rotor/slice keys update the view, and Space can change the visible Automatic
motion preference. A pointer or slice-slider gesture restarts the active
accumulation once on release; wheel and keyboard bursts restart it once after
150 ms of quiet. **Solid** uses the same settled rotor/slice restart, while its
ordinary inspection camera remains live.

## Transform mode

With a transform selected in flat Points, its **guide box** is highlighted in
white and the same gestures now edit that map. Edits regenerate the fractal live
when **Auto-update on change** is on (otherwise press **Regenerate Points**).
The selection remains in the panel in every other renderer and in 4D Points,
but no canvas guide is shown or hit-tested there.

| Input            | Action                                  |
| ---------------- | --------------------------------------- |
| Left-drag        | Move the box on the camera-facing plane |
| Right-drag       | Rotate the box                          |
| Mouse wheel      | Scale the box                           |
| One finger drag  | Move                                    |
| Two finger pinch | Scale (clamped to `[0.05, 2]`)          |
| Two finger twist | Rotate around the vertical axis         |

These gestures are quick but can't reach every degree of freedom (right-drag
rotates only two axes, twist only one, and pinch scales uniformly). For precise,
all-axis control — roll included, plus non-uniform scale — use the **Edit
Transform** sliders that appear in the panel while a transform is selected.

## Panel controls

The panel's active editing categories — including **Transforms**, **Xaos**,
**Hybrid schedule**, **Depth lift**, **Cloud**, **Scene color**, **Balloon**, **Atmosphere**, **Symmetry**, **Space tiling**, and the
contextual renderer inspector — come before the shared contextual **Quality**
section, then **Performance** and **View**, then the always-available
workflow sections **Systems**, **Collection**, **Timeline**, **Capture**, and **Share**.
These are collapsible sections, and opening one closes the previous. The collapsed ones
pack into rows of chips rather than stacking, because nine stacked
headers cost 473px of a 727px phone screen before any control was visible.
Measured, that keeps the panel between one and two phone screens rather than
the one it used to claim: 727px with **Scene color** open, 1336px with
**Transforms** open and a transform selected. The Flame, Solid, Surface, and Glass render
modes have contextual controls — **Scene color** / **Depth** for Points,
**Scene color** / **Blur** for Flame, **Scene color** / **Level** /
**Lighting** / **Floor** for Solid, and **Scene color** / **Shape copies** or **Shape
trap** / **Lighting** / **Depth** / **Floor** for Surface itself (see
**✺
Flame**, **◆ Solid**, **◈ Surface**, and **◇ Glass** below). One **Quality** section follows
those inspectors and swaps its Points, Flame, Solid or Surface controls in
place rather than creating several homes. Each renderer keeps its status block
pinned above the sections (a progress readout for Flame/Solid, an instant
hint for Surface), and the panel remembers which contextual section was open
in each mode, so switching Points ↔ Flame ↔ Solid ↔ Surface restores where you
were. **Transforms**, **Xaos**, and **Hybrid schedule** are shared rather than
contextual: their top-level and nested open state, selected map, and authored
values survive every renderer switch.
Most controls author the scene document. Compact scope markers call out the
exceptions in place: **Saved view** is the camera or 4D rotor/slice framing
captured with a link, scene file, Collection entry or Timeline keyframe;
**This session** resets with the app session; and **This browser** is remembered
locally but never shared. These lifetimes do not change a control's section or
whether an edit is live, restarts a render, or waits for the next entry.
Scroll swipes that happen to land on a slider scroll the panel without
editing its value; horizontal drags still adjust it as usual. A tap alone
sets nothing — tap-to-set is deliberately absent on touch, since
on a panel of full-width sliders a tap that lands on one is a scroll that
hasn't moved yet far more often than it's an edit, and a drag still reaches
any value the tap could have.

Every slider is paired with an editable number beside it, so a value can be
set exactly rather than aimed at: the slider stays the fast, coarse gesture
and the number field is where precision lives. The two are one control —
moving either moves the other, and both reach the same document. Typing alone
changes nothing; the value applies when the field is committed (Enter, or
moving focus away), and ↑/↓ step it by the slider's own increment. Direct
entry may land BETWEEN the slider's stops — Fog steps by 0.05 but accepts
1.73, and the thumb simply parks at the nearest stop while the document keeps
1.73 — but not with more decimals than that increment declares, since that is
the precision the readout and the document round to. A value the control
cannot take is refused in place rather than silently corrected: the field
turns red, keeps what was typed so it can be corrected, and states the reason
("Enter a value from 0 to 2.5.", "Use at most 2 decimal places.") as an
announced alert; Escape puts the last accepted value back. Where a formatted
readout already exists — the editor's "0.50 (auto)", "0°", "1.00×" — it stays,
because it carries units and derived state a bare number cannot. On touch the
number is a tap target rather than a drag surface: a tap focuses it for
typing, and a scroll that happens to start on it scrolls the panel and leaves
the value alone, exactly as one starting on a slider does.

Colour swatches open your browser's own colour picker on a mouse click. A tap
with a finger or pen — and any tap on Android, whose stock chooser offers only
a handful of presets — opens the panel's own picker instead, a sheet along the
panel's bottom edge: drag in the large square for saturation and brightness,
along the rainbow strip for hue, or type a hex value. The scene follows as you
drag, and dragging in the square or strip never scrolls the panel. **Done**
keeps the colour; **Cancel**, Escape or Android's back gesture puts back the
one you opened with. The two chips at the top show that colour beside the
current one.

MEASURED on a real production build at 393×727 and 320×568 (the narrowest
phone the panel is designed against), driving it through 80 states — every
visible section in every reachable render mode, every transform-editor group,
a mandelbox for the fold-length rows, an emitter shape for the part editor, a
xaos-carrying preset for the leak dials: 86 distinct sliders, every one paired
with exactly one companion, and every pair available or unavailable as one
control across the ten the app actually disables; smallest companion 61×44px (a mandelbox
fold-length row at 320px, the deepest-nested row the panel has), no horizontal
overflow at either width, and no value at either end of any control's own
domain clipped by its field. Under trusted CDP-level touch a tap focuses the
field, a swipe starting on it scrolls the panel −165px and moves neither the
value nor the document, and a drag on the retained slider still edits with the
field following it exactly — 784 samples through that drag never caught the
slider guard's one-frame `disabled` flip landing on the companion.

THAT RUN FOUND ONE DEFECT, and it is why the gate reads committed values out
of the `#v1=` document hash rather than off the panel. ↑/↓ stepped from
whatever the field was SHOWING and committed without re-validating, so a draft
the control had just refused stepped into a value the same control rejects
when typed: Position X (step 0.01), draft "0.375" refused for precision, then
↑ wrote 0.385 into the document while the field, the slider and the readout
all read 0.39. The table-driven half did the same (Fog, step 0.05: "1.234"
refused, ↑ wrote 1.284 and showed 1.28). The panel and the document disagreed
about the number, which is the one thing an exact-value control must not do.
Both the base and the result of a step now pass through the control's own
domain — bounds, the enforced increment where one exists, then precision — so
a step commits exactly what it shows. The gate reproduces the defect against
the pre-fix build (those two legs fail with those figures, every other verdict
still green), so it is a real detector rather than one that passes by
construction. Not verified on WebKit or Firefox Android.

Loading a whole new system — a preset, Surprise Me, or a gallery load —
morphs into place instead of snapping (see **Presets** below).

- **ⓘ What is this?** — right under the panel title: a short
  plain-language explanation of what an iterated function system is and how
  the chaos game draws its attractor (warm-up, escape-reseed and all), with
  further-reading links (Wikipedia's IFS / chaos game / fractal flame
  articles, plus Barnsley's _Fractals Everywhere_) and its own
  **▶ Watch it build** button (below). Escape, the backdrop, or the header ✕
  close it.
- **Render mode** — the segmented switch directly below picks what draws the
  current system: **∴ Points** (the live, interactive cloud), **✺ Flame**,
  **◆ Solid**, or **◈ Surface**. Each of the three renders brings its own
  accordion sections and a status block, all described below. The mode itself
  is **This session**. A scene file always opens in Points, and so does a link,
  unless whoever copied it ticked **Link opens in …** (see **Share**). A
  **Collection** entry or a timeline keyframe is _tagged_ with the mode it was
  saved from, which is what re-enters the renderer on load (see those
  sections). If the browser turns out to be
  rasterizing WebGL in software instead of on the GPU, a warning at the top of
  the panel names the renderer in every mode: everything still works, but
  renders run 10–50× slower, and the fix is usually a browser GPU setting
  rather than anything in the app.
- **Sphere inversion** — an optional authored subject that REPLACES the
  transforms: mirror spheres invert a seed shape again and again, nesting ever
  smaller copies in the gaps between them. It sits right after **Transforms**
  because it is the scene's subject. Points samples the result exactly, Surface
  traces it, and Flame and Solid refuse the family. With no scene
  present, the section's controls are disabled in Flame and Solid, with that
  reason beside them.

  - **Sphere inversion** (checkbox) adds a scene and removes it. Adding seeds a
    shipped showcase in the scene's current dimension: Kissing Pearls in a 3D
    scene, 600-Cell Medallions in a 4D one. Removing it restores the
    transforms, which stay in the document throughout.
  - **Arrangement** picks the mirror spheres, which decides the dimension. The
    3D group holds Octahedron (6), Cube (8) and Icosahedron (12). The 4D group
    holds 16-cell (8), Tesseract (16), 24-cell (24) and 600-cell (120). Moving
    to 3D drops a 4D cut direction's w, which 3D cannot read.
  - **Sphere radius** runs 0.6 to 0.99 of the kissing radius. **Depth** runs 0
    to 12 inversions, in both dimensions.
  - **Seed** is Ball, Shell or Cut shell, with the lengths that kind reads:
    - **Ball radius** runs 0.15 to 0.8. **Shell radius** runs 0.7 to 1.3.
      Switching between a ball and a shell resets this length to the new
      kind's default.
    - **Shell half-thickness** runs 0.01 to 0.1.
    - **Cut radius** runs 2 to 50. **Cut offset** runs −0.5 to 0.8 in 3D and
      −0.4 to 0.8 in 4D.

  These spans are the measured public ranges; a document may carry more. A
  field is written only once its control moves, and moving it back onto its
  default removes it again.

  An imported value outside a span stays as written: the slider widens to it
  and says it was kept. A value the construction refuses keeps its place too,
  with the refusal and its repair beside the row naming it. Some refusals
  name no single row; a shell sphere through a generator centre, for one, is
  flagged below the seed lengths.

  Edits regenerate Points, following Auto-update — and a discrete edit (the
  checkbox, the Arrangement or Seed select) also frames the camera on the new
  object, since the subject is replaced wholesale (the preset-load rule). A
  live Surface restarts without resetting the view: selects restart it at
  once, sliders on release.

  While Sphere inversion is present, the replaced system's settings are kept
  in the document but nothing draws them, so they are disabled, each with a
  note saying to turn off Sphere inversion to edit:
  - **Transforms** (everything but **Auto-update**), **Xaos**, **Symmetry** and
    **Hybrid schedule**.
  - The final-transform lens and per-transform finishes, which also carry their
    own notes.
  - **Background** stays usable, but its **Flame backdrop** choice is disabled,
    because the backdrop draws the transforms. A scene already set to it shows
    the plain gradient.

  Turning Sphere inversion off re-enables all of them, with the transforms as
  they were.

  The colour legend follows the subject too: **By Transform** keys the block's
  generations (**seed**, **gen 1** … ), one hue per inversion depth, in both
  Points and Surface.

- **Xaos** — edits the transition graph of systems already composed without
  making every map act on every object. Add a block under **Systems → Combine
  systems**, then use this shared Scene editor for its links. Each detected
  block pair gets a leak dial:
  0% keeps the objects isolated, 1% allows occasional cross-infection, and
  100% merges them. Block structure is derived from the transition matrix;
  if hand edits make a pair non-uniform, the dial says **Customized** rather
  than overwriting or inventing a value. **Advanced: chaos matrix** exposes
  the exact rows-FROM, columns-TO numeric cells with transform color chips,
  an all-zero-row warning, and horizontal scrolling for large systems.
  Editing a row back to all 1s removes it from the document. Points, Solid,
  and both Flame backends honor the same base-map transitions; the Flame GPU
  path carries the previous base map across dispatches and consumes exactly
  one selection draw on xaos, fallback, and ordinary paths alike. Surface
  follows the same support graph in reverse: the outer map chosen by a beam
  chain determines which predecessor maps or emitter shapes may occur next.
  Xaos magnitudes above zero change density but not Surface geometry, while an
  all-zero effective row uses the same global fallback as the point engine.
  The editor remains available while any renderer is showing. A cell commits
  as one edit; a leak dial updates its document value and Points cache while
  dragging, then settles once on release. Flat, Balloon-off Flame and Solid
  restart with the active seed at settlement. A 4D or Balloon accumulation
  stages the change for its next entry because its bounds come from Points.
  Surface re-enters in place with the inspection camera preserved, or exits to
  Points with the analyzer's refusal rather than tracing a graph-blind object.
- **✺ Flame** — the classic fractal-flame exposure: millions of chaos-game
  samples accumulated into a histogram, then tone-mapped into a soft, glowing
  image. The camera _freezes_ on entry — the render converges through the view
  you left — so switch back to **∴ Points** to keep exploring. A status block
  above the sections counts progress ("12.4M / 20.0M iterations (62%)"), shows
  the finished frame's density-estimate pass as a determinate percentage on
  the same bar ("applying density estimate… 42%") once that pass reports its
  first work number — a quick pass finishes before one arrives and keeps the
  pulse only — and names the
  engine doing the accumulating: the GPU (with the adapter's name where the
  browser reports one) or the CPU, saying which way it fell back when the GPU
  was tried and refused. The finished-frame density estimate runs on that
  same engine where it can — the GPU gather over the resident histogram, the
  CPU job otherwise — and the percentage above is the one bar for both.
  - **Scene color** — **Exposure** (0.2×–4×), **Gamma** (1–6, default 2.4) and
    **Vibrancy** (0–100%) all re-map the histogram that is already
    accumulated, so each applies instantly and none costs a restart. Gamma
    reshapes the density curve: 1 is the raw curve, and raising it — 2.4 by
    default — lifts faint structure toward the brightest buckets, the punchy
    flame look. Exposure then multiplies the color that curve produced, so it
    brightens or dims the finished image. Vibrancy fades between
    the density-scaled color at 100% and a flat, density-blind one at 0. The
    very lowest densities ride a straight line instead of the curve, so a
    single stray early sample can't flare into a bright speckle on an
    unconverged frame. **Keep hue in highlights** is flam3's
    `highlight_power`: off (the default), a color brighter than full scale
    clips channel by channel and drifts toward yellow or white; on, it is
    scaled back along its own hue and then faded toward white. **Highlight
    power** (0–4, shown only while it is on; switching on starts at 1, the
    usual Electric Sheep value) sets how fast that fade goes — 0 keeps the
    brightest areas fully colored. Both are live. An imported genome with a
    non-negative `highlight_power` arrives with it on. **Palette (restarts
    render)** picks the gradient
    (see **Color → Custom** for the shared editor), and it does mean the
    restart: the accumulated color sums have the old palette baked into them.
  - **Blur** — flam3's _density estimation_, which smooths sparse regions
    while leaving converged ones sharp. Every output cell picks its own blur
    radius from how many samples landed there: **Blur Radius** (1–15px,
    default 6) is the widest, used where almost nothing landed; **Sharp
    Radius** (0–15px, default 0) is the floor it narrows to once a cell is
    well sampled; and **Blur Falloff** (0.1–3, default 0.4) is how fast it
    travels between the two as the count climbs — below 1 leaves some
    smoothing on middling cells, above 1 snaps to the floor after a handful
    of hits. All three re-run only that one pass over the existing histogram,
    never a re-accumulation, and a change made while a render is still
    converging takes effect when it finishes. (Sharp Radius may be dragged
    above Blur Radius, but nothing comes of it — the render caps it there.)
  - **Quality** — **Iterations** steps a 1-2-5 ladder of iteration
    budgets from 1M to 2B (default 20.0M). Raising it _extends_ the run in
    place instead of starting over, so a converged flame can always be pushed
    further; lowering it below what has already accumulated finishes the
    render where it stands. **Supersample (restarts render)** (1×–3×, default
    2×) accumulates into a correspondingly larger histogram and downfilters it
    for every displayed frame, trading memory and time for smoother edges —
    and when the requested factor doesn't fit in memory a note under the
    slider says what it was reduced to.
- **◆ Solid** — the attractor as a lit, shadowed solid: the chaos game fills a
  cubic density grid and a raymarcher lifts a surface out of it, colored by
  its **Color Mode** or by a gradient. Unlike the flame's frozen
  still the camera stays live while it converges, and the surface and lighting
  controls react at full frame rate. Its status block counts the same way
  ("12.3M / 20.0M iterations (61%)"); until the worker's first grid lands there
  is nothing in the volume for rays to hit, so the point cloud deliberately
  stays on screen rather than flashing an empty frame at you.
  - **Scene color** — begins with the same current-dimensional **Color Mode** /
    **4D Color** selector as Points: By Transform, Height, Radius, Position,
    Uniform Cyan, and the three W-depth choices in 4D. Solid adds one choice,
    **Orbit palette**, which reveals **Palette (restarts render)** with the
    same gradients as Flame. Height/Radius instead reveal their ramp palette
    and contrast; Position reveals Axis Colors and contrast. Restarts are
    needed because each voxel's running mean color already has the old choice
    in it.
  - **Level** — **Surface Level** (0.02–0.95, default 0.30) is where the
    surface is cut through the density, measured on a log scale so that a
    given level lines up with what reads as "bright" in a Flame of the same
    system. Lower values wrap the shape around fainter, sparser hits —
    bulkier, noisier, diffuse edges included; higher values keep only the
    densest core, crisper but liable to thin fine structure away entirely.
    The shared top-level **Balloon** section carries **Balloon echo**,
    **Balloon palette**, **Balloon size**, **Inflate**, and **Tint** into this
    render without moving or duplicating the editor. Solid remaps each ray
    query through the existing density volume, so these apply live and never
    build or enlarge a second voxel grid. If the current
    density already fills its enclosing-ball centre, the checkbox stays
    checked but disables with an explanatory note: inverting that interior
    would put the camera inside an unbounded solid. A later eligible system
    restores the authored setting automatically.
  - **Lighting** — **Light Angle** (−180°–180°, default 135°) swings a single
    directional light around the shape; **Light Height** (5°–85°, default
    50°) raises it from the horizon — the 5° floor is deliberate, since a
    light at grazing height puts the whole volume in its own shadow; and
    **Ambient** (0–80%, default 25%) sets how bright fully shadowed faces
    stay, topping out below 100% because a full ambient floor would erase
    every shading cue at once. **Environment** (0–100%, default 0%) tints the
    light toward the backdrop along the shading normal; zero retains the
    original neutral-light image exactly. This is Solid's independently persisted voxel-
    material look: these controls redraw only Solid,
    live, without changing Surface's Lighting state or
    re-accumulating the grid.
  - **Floor** — the scene's one floor. Solid, Surface and Glass (with
    **This scene’s own** surroundings) all show it, and one **Floor** section,
    listed last among each of those views' own settings, edits it: a floor
    set in Solid is the floor Surface and Glass draw, and the other way
    round. A scene saved before the floors were joined may carry a different
    floor in Solid from the one Surface and Glass show; each view keeps
    drawing its own, the section says so, and the next floor edit gives all
    three the floor of the view being edited. The floor adds a neutral-gray
    world-space floor below the sampled volume, with **Solid**,
    **Checkerboard**, or **Penrose** pattern, **Tile size** (0.10×–2.00× the
    radius the view frames the object with — here the cloud's — default
    0.64×), and emitted **Floor light** (0–4, default 0). The floor uses the
    cloud's stable enclosing sphere: in
    4D it remains at the origin with the full 4D radius while the rotor and W
    slice move. Changes are live presentation work and never rebuild the voxel
    grid. **Backdrop tint** opts the floor into the scene-palette tie: with it
    checked, the floor's own grey tints toward what the backdrop actually
    renders — the palette's echo for **Auto** and a delivered **Flame**
    echo, the authored stops of **Dark**, **Haze** and **Custom** (a subtle
    cool cast for the built-in pairs) — at the grey's own brightness (the
    backdrop's derivation, floor-side), so floor and backdrop read as one
    lighting environment. Off by default, so a document that never checked
    the box renders the neutral grey byte-identically; the tie itself is a live uniform rewrite
    that re-derives from the document's palette ids on every load, never a
    persisted color. The Penrose color rules
    that paint their own palette are untouched, and the grout edge stays
    neutral. Balloon has no horizon, so an effective Balloon temporarily hides
    the floor while preserving the authored checkbox and appearance settings;
    turning Balloon off restores it. The **Penrose** pattern (a de Bruijn
    pentagrid's Penrose-rhombus dual) reveals its own detail rows: five
    **Phason** shifts — the unforeseeable knob, a nudge re-tiles the whole
    floor — **Rotation** in whole degrees across the grid's own 72° period,
    a **Color rule** (grey two-tone, orientation, height, pair), one of four
    cosine **Palettes** (sunset, marine, dusk, moss), and **Grout** edge
    width. Each field lands in the document only once its own control moves
    and drops again when dragged back to its default, so a pattern that was
    never authored keeps its short link byte-identical; every edit is a live
    uniform rewrite, never a restart.
  - **Quality** — **Iterations** steps a 1-2-5 ladder from 1M–100M
    (default 20M) and behaves like the flame's: raise it and accumulation continues past what already looked
    done, lower it and the render finishes where it stands. **Resolution
    (restarts render)** (64³–512³ in steps of 32, default 192³) is the grid's
    voxels per axis, and its restart is the heaviest kind: the whole render
    session is torn down and begun again, because a grid's dimensions are
    fixed when it is allocated and nothing can be reused. Cost grows with the _cube_ of that
    number, which is why 192³ is the shipped detail-vs-memory compromise and
    256³ already costs about 2.4× the memory; when the requested size doesn't
    fit, a note under the slider says what was built instead.
- **◈ Surface** — a fourth render alongside Flame and Solid: the
  attractor as a true implicit surface, sphere-traced live against an
  analytic distance estimator instead of accumulated from chaos-game
  samples. It needs no chaos-game or voxel worker; its traced first pass and
  later antialiasing passes develop progressively. Unlike the flame's frozen
  still the camera stays live exactly like the
  solid render — orbit, pan, and zoom the tracer from any angle. Detail is
  view-dependent rather than sample-dependent: zoom in and the surface keeps
  resolving finer instead of showing the grain a still would at the same
  zoom. Not every system has a valid distance estimator, so the button
  disables itself whenever any active A
  map (or the final-transform lens) uses variations, is nearly flat
  (scale ≈ 0), or does not contract (scale ≥ 1), and also when the map
  count exceeds the tracer's fixed uniform budget. The complete refusal is
  carried on the disabled Surface button's own tooltip for keyboard and
  assistive technology, with the touch toast as a supplement. An ordinary document
  counts its bare active maps; a **Hybrid schedule** counts the physical
  `A | B | emitter` records together against the same limit, for flat and
  4D systems alike — 24 slots on the WebGL tracers (the 4D limit was raised
  from 16 by moving that tracer's per-map arrays into a
  std140 uniform block — the 24-map **24-cell** presets
  surface now), and 48 on the compute route, which is therefore
  **compute-only** past the WebGL tracer's 24: a 25..48-record system
  renders on WebGPU compute and refuses without it with that reason, the
  same disclosure every fold-shaped 4D system rides. A **chain** past 24
  links prices the same split one gate over. **Symmetry** no
  longer counts against that budget: the flat
  tracer used to expand each kaleidoscope copy into a map slot of its own,
  so a 4-map system was capped at 6-fold and higher orders disabled the
  button, but the distance estimator now sweeps the symmetry
  sectors around the base maps instead — any order is admissible now, at a
  proportional cost in trace time rather than in slots. High orders do
  soften the estimate (more branches per level than the tracer's beam can
  follow), which can show as faint membranes across the shape's voids.
  A transform with a samplable **shape emitter** is the other supported map
  kind: Surface marches the condensation set `C0 union f_j(A)`, so the
  shipped **Gearworks** and **Star Foundry** presets render the master shape
  and every recursive copy instead of refusing the document. **Levels** chooses all depths,
  root only, or a custom inclusive min/max word-depth band (root is 0).
  A finite band draws exactly its levels' shapes on the affine maps: the
  limit attractor the unbounded default accumulates onto is not part of it
  (fold maps still draw it; that port is owed).
  Emitters do not recurse and their variations are skipped; ordinary maps
  remain the recursive alphabet. In a schedule-free document the record
  gate therefore counts ordinary maps plus symmetry-expanded emitter
  records; with a schedule, B's supported affine maps sit between those two
  groups. Symmetry copies share the emitter's one color/material slot.
  A scene containing only emitters renders their finite union when **Levels**
  includes 0. An edit excluding that root is refused without changing the
  scene; a loaded empty band offers **Use root shapes** beside the Surface
  button. A wide, deep **Hybrid schedule** may also be refused for these
  finite scenes: reduce its depth or number of active B maps as the adjacent
  reason explains. A **First shape-copy level** of 3 or higher can likewise
  be refused with more maps than the march can cover before the band opens —
  the band's earlier levels cannot be covered soundly then — and the reason
  says so; lower the first level or take **All levels**. Changing levels
  restarts Surface. SDF-only intersections
  are supported; nearly-flat emitter poses and an emitter on the final
  transform remain refused. The [qualification record](emitter-only-surface.md)
  covers scheduled words, Xaos and the zero-child descent. In a 4D Surface
  session the 3D emitter solid is embedded at local
  w=0, so **Slice thickness** is clamped to 0 for condensation geometry.
  A non-trivial **Xaos** matrix adds no map slots: each inverse chain carries
  its current logical-map state and admits only graph predecessors. The root
  is unconstrained, as is a Hybrid schedule's finite B prefix; the first A
  inverse establishes the graph state. Symmetry copies share one state, and
  emitter terminals use that same mask. A zero xaos entry removes geometry
  support for that transition; any positive value restores it regardless of
  magnitude. If the inverse analyzer refuses a xaos document, Surface does
  not fall through to an escape-time tracer that would ignore the graph.
  **Pure-fold maps** are no longer an automatic disqualifier either: a
  map whose variation list is exactly one fold-family entry
  (`boxfold`/`spherefold`/`mandelbox`) is a composition the tracer can
  sweep the inverse branches of, so it stays eligible — a blend (the
  shipped **Fold Lattice** preset pairs `mandelbox` with `linear`) still
  trips the uses-variations reason, since a weighted sum has no
  per-branch inverse. A **pure-fold final transform** is eligible too:
  the lens applies once to each query, so its fold expands
  into one round of branch root descents around the untouched estimator
  — Surprise Me's boxfold-final rolls now surface-render, and a fold
  lens over an affine base costs only a few times an ordinary trace
  (the branch prunes carry the rest), far below an iterated fold
  system's frontier. No contraction requirement applies to the lens
  (an un-iterated map needs none), but blended final lists stay out.
  For iterated fold maps the contraction check changes shape too: the
  whole weighted fold must contract, not just
  its affine part, so a fold map can look tame in the editor yet still
  trip the does-not-contract reason — and, the other way, a small enough
  weight can rescue an affine part that would otherwise read as expanding.
  A single pure-fold map that does NOT contract — the canonical Mandelbox
  parameterization, weight ~2 — keeps the Surface button enabled
  anyway: such a map has no IFS attractor at all, so Surface marches
  its **escape-time set** instead — the classic ray-marched Mandelbox
  object, in the Mandelbrot form every published render uses,
  disclosed before entry on the Surface button's tooltip. The transform's own offset is not
  the escape constant; it shifts the fold's centre, so it deforms the
  object rather than replacing it, and an offset of zero gives the
  textbook Mandelbox at whatever weight the fold carries. This render is cheap —
  ~30 branchless fold iterations per ray step, no branch frontier — and
  the session opens with the camera pulled out to frame the bailout ball
  (the chaos-game cloud such a map produces is escape-reset debris, so
  the explorer camera would otherwise start inside the solid) — once per
  loaded system: later entries, a Points round trip and a timeline
  keyframe's saved pose keep the camera you set. A **blend** or
  a **final transform** still has no escape-time reading; those keep the
  ordinary eligibility reasons. (A fold that extends into **4D** does have
  one — see the 4D paragraph further down.)
  SEVERAL pure-fold maps do have one, though, and this is where
  the mode stops being a one-map renderer: **the transform list becomes a
  formula chain.** Orbit step `i` applies link `i mod n` — the maps take
  turns, one per step, rather than composing into a single step — with the
  query offset added and the bailout tested after each one. A **pass** is
  one full cycle, so the iteration budget still reads "how many times is
  each link applied": adding a link lengthens the orbit, it does not shorten
  each map's share of it. The tracer carries at most 24 links, the same
  budget the descent's maps ride.

  Every link keeps its **own** map: its own affine part, its own fold weight,
  its own fold kind, and its own fold radii. A chain can therefore mix kinds
  — a mandelbox link beside a box fold — and mix signs, which is what the
  shipped chains do. The **weight** stays the family's real knob at every
  link.

  Three things worth knowing before you build one. Chaining **improves** the
  render rather than straining it: cycling re-floors the estimator's
  derivative at every link, so more links means a tighter bound, and the
  measured bound-violation rate falls from 13.4% for the single map to 4.3%
  at two links and 1.5% at six — the shipped single Mandelbox is the worst
  case in the family, not the safest. It costs far less than the budget
  implies, because every extra link is another chance for the orbit to leave
  the bailout ball: a six-link chain measures 2.4× the single map's cost per
  estimate, not 6×. And a long chain is **less** sensitive per link — moving
  one link's fold displaces the object 3.8-6.4× less than moving the same
  map alone, so per-link edits get finer as the chain grows rather
  than wilder.

  A **kaleidoscope** rides along, and it is a different mechanism here from
  the one the explorer gives you: the query is folded into a single wedge
  once, before the orbit runs, so the result is **dihedral** — mirrors as
  well as rotations — and costs nothing per orbit step. (The chaos game's is
  cyclic, rotations only.) A 3D chain takes a 3D plane; a 4D chain takes any
  of the six, `w`-planes included. Expect little to see from those last
  three, though: a w-plane wedge turns in a plane the rendered slice does not
  lie in, so there is no rosette, and at EVEN order it is a measured no-op —
  1 point in 262144 moved at orders 2/4/6/8, against ~3700 at 3/5 — so a
  w-plane wedge at order 4 is simply the same object without it.

  **A chain need not stay in 3D**. A non-contracting fold — or a
  chain of them — that reaches out of the `w = 0` hyperplane is marched as
  the **W slice** of its 4D escape-time set, the same way a contracting 4D
  system is marched as the slice of its attractor, and the Surface
  button's tooltip says which of the two you will enter ("Escape-time render: these
  N maps reach out of the w = 0 hyperplane and do not all contract, so
  Surface marches the w-slice of the escape-time set of the chain they form
  — one link per orbit step — rather than an IFS attractor"). Everything
  above holds one dimension up: same cycling, same per-link offset and
  bailout, same weights and fold lengths. The link budget is the 4D
  compute tracer's 48 — the WebGL 4D tracer carries no forward-orbit path
  at all, so the 3D tracer's 24 never bounds a 4D chain. The
  **Quaternion square** becomes the whole quaternion square it is named
  after rather than the 3D restriction of one, four coordinates being its
  home dimension. The differences are three refusals and one
  requirement. A **Mandelbulb power 8** link is not admitted in 4D (the
  triplex power has no fourth coordinate to act on, so a chain holding one
  stays on the 3D escape-time render, which is the better one for it
  anyway); the kaleidoscope's **Twist** is not admitted (a double rotation
  has no wedge to fold the query into, where a plain w-plane wedge is fine);
  and **Slice thickness** stays at 0, because a forward orbit has no
  branches to enumerate and so cannot thread a segment through the fold the
  way the IFS descent can. The requirement is **WebGPU compute** — the 4D
  tracer that runs without it has no forward-orbit path at all — so on a
  machine with no adapter the mode disables itself with that as the reason
  rather than drawing the wrong object, and losing the adapter mid-session
  leaves the mode with a toast saying so.

  **A link need not be a fold.** Two more variations can be a link: the
  **Mandelbulb power 8** (the triplex 8th power, the map the Mandelbulb
  presets iterate) and the **Quaternion square**. So a chain can hold a
  Mandelbox and a Mandelbulb at once, and the objects that come out are not
  variants of either — they are the composition, which is what this mode was
  built toward. The two shipped examples that make the point best are a
  Mandelbox Cube whose faces have grown Mandelbulb skin, and the same two
  maps **in the other order**, which is a pitted sphere covered in
  bulb-shaped craters: link order is a real knob, not a formality.

  A power map alone is not a chain — a lone triplex power is the Mandelbulb
  presets' object and gets their (better) renderer, and a lone quaternion
  square is a smooth, detail-free thing this build deliberately does not
  march. Give either one a fold to work with and it becomes worth marching.

  The one thing to expect: a power map is **steep**. It raises its input to
  the 8th (or the 2nd), so an eighth power fed a radius of 4 returns 65536,
  far outside the bailout ball. That makes a power link's **scale** its
  loudest knob by a long way — much louder than its weight — and the shipped
  hybrids all pre-scale theirs. It is not fragile, though: the orbit adds
  the query point back after _every_ link, which keeps a power link from
  ever seeing a compounded input, and dropping a Mandelbulb next to a
  Mandelbox at scale 1 renders perfectly well (it comes out as a
  constellation of bulb nodules arranged in the fold's symmetry). Scale it
  down and the constellation closes into a crust; scale it far down and the
  set inflates toward the bailout ball and goes featureless, which is the
  same failure a fold weight has at its own extremes.

  The three **Fold Chain** presets in the same menu group are the showcase,
  and they are deliberately a lesson each. **Fold Chain** is a Mandelbox at
  the canonical 2 followed by a box fold at 1.6 through a 20° turn about `y`
  — and the turn is the whole point: axis-aligned, both folds share the
  cube's symmetry group and the second's creases land on the first's, so the
  chain would just be a longer Mandelbox. Turned, the box fold cuts across
  them, and the single map's flanged, ring-eyed body becomes a wider,
  flatter-topped mass carved by coarse voids that run right through it, at
  essentially unchanged density (6.7% of the bailout ball against 7.8%) —
  composition changing the _shape_, not the amount. **Fold Chain Boulder**
  adds a middle link at −1.5, a Mandelbox turned inside out, so the orbit
  re-enters the positive fold's output through an orientation-reversing map
  every pass; it is the densest and roundest of the three, a near-spherical
  mass finely pitted all over. **Fold Chain Flower** is the most instructive:
  it is **the same two links as Fold Chain**, and the only difference is a
  five-fold wedge that ships as part of the composition rather than as a
  setting you found. Five specifically — both links' folds are odd axis by
  axis, so a wedge at order 2 or 4 is a no-op and the preset would silently
  be Fold Chain again. Down its own axis it is a five-petalled flower around
  a ring; obliquely, which is where the session opens, radial fluting on a
  drum — so it is the one of the three that rewards orbiting to the pole.
  The Presets menu's **Escape-time** group — Mandelbox, Mandelbox Rings,
  Mandelbox Cube — are that mode's showcase, and they load
  straight into it. All three are the same single map at three fold
  weights — 2 (the classic knobbly ball), 3 (small lobes in a shell around
  a hollow centre) and −1.5 (a cube with fractal faces). The weight is the
  family's real knob and small moves along it give wholly different
  objects, so the fastest way to see what this mode does is to load one
  and drag the fold weight. Their
  position slider moves the fold's centre, which deforms rather than
  translates.
  The same group's **Mandelbulb**, **Mandelbulb Offset** and **Mandelbulb
  Rotated** are the escape-time family's second object: a single
  map whose only variation is the triplex 8th power, marched the same
  forward way and disclosed before entry on the Surface button's tooltip
  ("Mandelbulb render").
  Its two knobs are the map's own — the position slider is a PRE-power
  offset that bites into the bulbs rather than sliding them (zero gives the
  textbook object), and the rotation is a genuinely different family rather
  than a different camera angle, because a rotation applied before the
  power does not commute with it. The power is fixed at 8. The balloon is
  unavailable in a Mandelbulb session for the same measured reason as in a
  Mandelbox one — a filled solid's sphere-inverted echo contains the camera
  — but the ground plane works, and a Mandelbulb on a floor is the mode's
  classic look.
  The group's last three, **Hybrid Chain Cube**, **Hybrid Chain Craters**
  and **Hybrid Chain Quaternion**, are the cross-family chains, and each is
  a different point. _Cube_ is the Mandelbox Cube's own fold weight followed
  by a pre-scaled triplex power: the cube silhouette survives, and its faces
  grow a Mandelbulb's cauliflower skin with circular pits bored into them —
  two named objects, visibly both at once. _Craters_ is the same pair **the
  other way round**, power first, and it is a different object entirely: a
  sphere whose whole surface is bulb-shaped craters. It is also the thinnest
  thing the mode ships — it occupies essentially no volume and still fills a
  fifth of the frame, which is a useful thing to have seen before you judge
  a fractal by how solid it looks. _Quaternion_ is the only place in the app
  a quaternion square is rendered at all; alone the map is smooth and
  featureless, and a fold in front of it is what gives it something to
  resolve. The menu's **Fold Lattice** (formerly labelled Mandelbox)
  is an unrelated eight-map IFS that merely uses the same fold variation.
  **Mandelbox KIFS** in the Presets menu is the pure-fold showcase for the
  IFS-side fold descent and loads straight into Surface mode. Orbiting or tumbling one also starts
  its live preview at the preview ladder's floor rung rather than the
  usual mid-ladder entry — sized so the first frame costs about what a
  fold-free system's does, since a fold descent runs orders of magnitude
  pricier per pixel. Previews are traced as the same bounded scissor
  strips as the settle/capture tiers: a frame too heavy to
  finish inside its per-frame budget presents its partial progress and
  continues across frames instead of handing the GPU one unbounded
  submission — on a device far too slow for the system (a phone on a fold
  preset, software GL) the image fills in progressively and the page
  stays responsive, where it used to wedge the GPU process outright.
  On an especially heavy view, the preview and the full-detail pass can both
  take a long time; a progress row under the Surface hint shows
  how far along each one is ("Preview 43%", "Full detail 0.4%") so you can
  judge whether to wait it out or move the camera on — the render never
  gives up on its own. The preview tier itself is yours to control
  (and deliberately never a patience guess): **Quick previews** in the
  contextual **Quality** section turns it off wholesale — the view then
  holds its last frame while you move and the full render starts the
  moment you stop, developing progressively over the held image (worth
  trying on machines whose previews come out coarse, like a slow WebGPU
  stack; flipping it off mid-grind takes effect immediately). It is a
  **This browser**, remembered on this device and never carried by a shared
  link. Glass follows it too. Beside it, **Antialiasing** selects 1, 2, 4, 8, or
  16 samples per
  pixel (default 8), in Surface and in exact sphere-inversion Glass. This is a
  saved Surface render setting: changing it
  cancels and restarts the parked view's refinement, and Save PNG uses the
  same count. Moving previews and offline video frames remain one sample so
  the interactive and frame-sequence costs do not multiply. The diagnostic
  `?surfacesamples=N` override accepts 1–64, wins over the saved choice for
  that page load, is disclosed beside Antialiasing in **Quality**, and drives
  WebGPU and WebGL identically. With previews on, a grinding preview shows a one-shot
  **Skip preview — full detail now** button under the progress row that
  abandons just that preview and starts the full render at once — the next
  move previews as usual. **Save PNG** refuses nothing and guesses at no
  patience of yours: its modal discloses how much of the frame is
  resolved and its **Cancel** stops the work within a tick, however long
  the capture would otherwise take. The
  first fold surface entry of a session also compiles the fold tracer
  program — a one-off measured at ~25s on Mesa/Iris (the browser caches
  the compiled program afterwards) — which now happens while the explorer
  stays on screen, compiled in the driver's background threads where it
  offers them (`KHR_parallel_shader_compile`); on drivers without the
  extension the stall still exists but lands before the mode's first
  frame rather than inside it. A system extending into 4D is not a blocker but a different
  tracer: the mode marches the
  **W slice** cross-section of the rotor-posed 4D attractor — or, where the
  maps do not contract, of the 4D escape-time set they form instead (above)
  — and the 4D
  pose stays live inside the mode — Shift-drag keeps rotating the hidden
  planes, and the **W slice** slider sweeps the cut through the shape in real
  time. Ambient auto-tumble parks while Surface is open so its repeated frame
  invalidations cannot prevent the progressive render from settling; the
  existing on/off choice takes effect again when you return to Points. (The
  slice toggle's ghosting is a point-cloud affair; the surface mode always
  marches the current slice position.) A **Slice thickness** slider sits under
  it, giving that cut some depth — see the 4D section below. Anisotropic
  (non-uniformly scaled) maps are a
  softer case: the button stays enabled, but its tooltip
  warns before entry that those maps are marched conservatively — a smaller step size
  that trades some speed to stay a safe, non-overshooting bound. Its contextual
  inspector splits independent concerns into separate sections. **Surface
  color** holds a **Color source**
  select — By Transform, the orbit-trap Palette, a Height ramp, a Radius
  ramp, Orbit rings, Orbit sheets, or Shape trap — with a **Palette** select underneath
  (the same named gradients as Flame/Solid, the shared **Custom** gradient
  included — see **Scene color**) that appears for the orbit-trap,
  rings, sheets, and Shape trap sources, plus a **Color speed** slider — orbit-trap
  source only, fading how quickly deeper descent levels blend into the trap
  color. The shared **Lighting** section lets you enable **Authored
  lights** and place the Key and Rim lights in **Points**. While that section
  is open, labeled disks show each light's position and radius, and arrows
  show its emitting direction. Adjust the position and aim controls while
  orbiting the cloud, or inspect the rig in the four Points views. This works
  for 3D and 4D scenes; 4D lights stay in displayed 3D space as the fractal
  rotates or slices. Points remains unlit, and edits take effect on the next
  Surface render. Editing in Surface restarts convergence. Closing the section
  hides the guides; saved PNGs and Collection thumbnails omit them.
  A scene with authored lights also offers a **Camera exposure** switch. On, it
  shows the scene the way a camera would. **Exposure** starts at +1, or where
  the scene set it, and brightens or darkens the whole picture in stops, one
  stop doubling the light.
  Bright spots fade out softly instead of burning out, and strong colors pale a
  little beside a lamp. Moving it recolors the finished picture at once,
  without rendering again. Off is the original picture. Saved PNGs, clips,
  thumbnails and links keep the setting, and a continuous-motion Timeline block
  fades between two exposures.
  The **Real light** switch at the top of the section lights the picture the
  way a photograph is lit: a warm sun, a soft sky, and light that
  bounces from wall to wall and fills the shadows. It works in 3D and 4D and
  needs WebGPU. **Light Angle** and **Light Height** turn the sun, and
  **Exposure** brightens or darkens the picture at once. A scene with authored
  lights is lit by those lamps instead of the sun, and its Backdrop stays.
  **Mist** fills the air: lamps get halos, light falls in beams through openings
  and past edges, and far parts of the shape fade. A little goes a long way on a
  whole shape seen from outside; inside one it can take more. Moving it draws the
  picture again.
  While you move the view, or turn a 4D shape, you see the same light a little
  more roughly; when you stop, the finished picture takes its place. Motion
  clips and Timeline exports are lit the same way, and the panel says how long
  one will take before you start it. A continuous-motion Timeline block fades
  between the ordinary light and real light, and from clear air to mist. Fog,
  Ambient and Environment rest while it is on: Mist takes Fog's place.
  Sphere-inversion glass keeps its own light.
  The contextual **Lighting** section holds **Light Angle**, **Light Height**, **Ambient**, and
  **Environment**. Before you place lights, the same rows also show in
  **Points**, where a sun marker with an arrow shows which side the light comes
  from; edits there take effect on the next Surface render. ◇ Glass takes the
  same light in the scene's own surroundings, in 3D and 4D: it falls on the floor
  and on what **Sealed** encloses, and it throws the shadow. The studio has a
  light of its own, so the rows rest there beside the reason, as they do in Glass
  where nothing would catch the light. Real light and authored lights are for
  Surface, and Glass draws a scene that has them in the ordinary light.
  In Surface and Glass a separate **Depth** section has a **Depth of Field**
  checkbox, off by
  default. It keeps one place sharp and blurs what is nearer or further, like a
  camera. At first that is the centre of the shape. **Pick focus** waits for a
  click or a tap on the picture and makes that place sharp; the view can still be
  turned and zoomed first, and Esc stops waiting. **Focus distance** moves the
  sharp place nearer or further, and **Use centre** goes back to the centre. The
  place stays where it is while the camera moves. In 4D the shape turns through it.
  With **Real light** on, the picture is seen through a real lens: soft edges show
  what is behind them, and **Blur** sets how strong it is. 1.2% is as much as
  without Real light, and from 3% on it looks like a close-up of something small.
  Glass is seen through such a lens too, so what shows in and through it blurs by
  its own distance, and it takes the **Blur** of a scene that has Real light. Exact
  sphere-inversion Glass blurs like Surface's ordinary light. A
  continuous-motion Timeline block moves the focus from one keyframe's place to the
  next one's. In the ordinary light the checkbox acts at once, because it blurs the
  finished picture; a new focus, and every change in Real light, draws the picture
  again. Links, scene files, saved PNGs, clips and thumbnails keep all of it. It
  is independent of Points' **Depth Style**.
  The Lighting fields form Surface's independently persisted analytic-material
  look: each is a plain shader input that updates only Surface, live, without
  changing Solid's lighting. **Environment**, which Solid does not have, tints
  the light itself, from 0–100% (default 35%), toward the **Background**
  gradient, sampled along each point's own shading normal — a two-stop
  sky-above/ground-below environment, so the render sits IN its backdrop
  instead of floating in front of it (a surface facing up over the default
  dark backdrop's blue-ish top stop reads cooler; one facing down reads
  toward the bottom stop). It multiplies the WHOLE light — the **Ambient**
  term and the diffuse-times-shadow term together — not the **Ambient**
  term alone: an earlier cut tinted **Ambient** only and was MEASURED
  indistinguishable from off even at 100%, on both built-in backdrops,
  because **Ambient** is a small share of the light by default and this
  app's dark and haze backdrops sit close enough in hue that a directional
  sample between their two stops barely moves (`docs/surface-glsl-tracers.md`
  carries the numbers). The specular highlight stays untinted at every
  strength, which is what keeps a strongly tinted render from reading
  monochrome instead of lit. The sample is normalized to
  its own brightest channel before blending, so the slider moves HUE only
  and never brightness — it reads on every backdrop, including the
  near-black default where a plain additive light would vanish. It is a
  DIFFERENT knob from **Tint** below in both what it reads and how: **Tint**
  retargets the _fog_ by DEPTH — what distant geometry blends toward as it
  recedes — while **Environment** tints the light itself by shading
  NORMAL, independent of distance. By construction the two compose
  additively, so pushing both to their extremes together is worth checking
  by eye before calling a look finished, rather than assuming
  "backdrop-tinted fog" and "backdrop-lit light" always read as
  complementary. 0% is a bit-exact identity — the pre-Environment neutral
  light — so a link saved before this control existed renders unchanged at
  that setting; the shipped default is deliberately non-zero, so an
  existing shared link now renders with a subtle environment tint, which
  is intended. It does not reach the ◆ Solid render — that raymarcher's
  own module doc records the gap as accepted rather than an oversight.
  The orbit-trap Palette source
  also takes each map's ramp slot from its authored **Color → Index** (see
  **Edit Transform N**) where one is set, spreading maps evenly across the
  gradient otherwise — that one is document data rather than a live shader
  input, so author it in the explorer and then enter the mode. A map's
  per-transform **Speed** does nothing here, and is not the **Color speed**
  slider above, which fades descent levels rather than picks.
  An emitter-backed inverse-descent session gets a **Shape copies** section for
  the **Levels** band described above. Forward-orbit sessions replace it
  with a **Shape trap** section and a matching **Shape
  trap** color source. Choose any bundled trap shape, **Custom shape**, or
  **None**, then set its orbit-space size, X/Y/Z position and X/Y/Z rotation
  in degrees. The shared flat
  composer authors up to eight sphere, box, torus, capsule, or parameterized
  gear parts, each with its own offset, rotation, and uniform scale. Parts fold
  left-to-right as unions or intersections; the first is always a union. It
  uses the same shared vocabulary and validation as **Shape → Emitter** below.
  **Closest approach** shades by the
  nearest pass over the whole orbit; **First crossing** enables the
  **Crossing bar** and colors the first dip below it. **Trap fade** biases
  toward earlier, larger stamps. The shape choice and custom-shape sliders
  re-enter the surface session once on selection or slider release because they
  change generated shader structure; mode also re-enters by policy so both
  engines switch coherently. The outer trap pose, size, crossing bar and fade
  remain live. The row appears only for the escape-time and Mandelbulb
  families, in Surface and in Glass, where every edit grows a new skin. A trap
  shows as the **Shape trap** color or as geometry; until one of them is chosen
  the section says so. **Use as geometry** additionally unions the posed shape into the
  marched object on conformal fold-only escape chains; power-link and
  Mandelbulb sessions keep the color controls but do not offer this geometry
  switch, and inverse-descent Surface routes refuse an authored geometry flag
  rather than ignore it. When that flag is the disclosed refusal, a recovery
  button under the mode switch offers **Turn trap geometry off**. The recovery
  uses the same authored edit as the checkbox and
  preserves the trap's color state. **Geometry levels** selects **All**, **Root only**, or **Custom**
  inclusive post-link levels; custom exposes the minimum and maximum sliders
  and stores them as one sorted interval. Toggling geometry or changing its
  band restarts Surface because it changes the distance field. `Mandelbox
Peace` is the color example; `Fold Chain Gear` is the geometry example.
  The same formulas have an **Escape chain twist** section, in Surface and in
  Glass: a rotation and an offset that join every step of the orbit, with three
  turns through W and a W offset where the scene is 4D. A scene has either a
  twist or a trap. While one is in use, the other's controls rest beside the
  reason: set the twist to zero, or choose **None** as the trap shape.
  The shared top-level **Balloon** section carries the same authored object
  into Surface, here traced as real geometry rather than echoed
  points: the scene becomes the union of the attractor and its
  sphere-inverted copy, so the fractal sits at the center of an enclosing
  cave whose wall is itself, turned inside out — with its own shadows
  falling onto that wall. The wall receives shadows but never casts them:
  an enclosing shell that cast shadows would occlude the light and black
  out the whole scene. Rays that clear both surfaces still show the
  ordinary **Background**. Ticking the box re-enters the render session
  (a recompile-class change, not the look sliders' instant response), but
  the size slider stays live per frame exactly like the 4D rotor —
  dragging it, or pressing **Inflate**, renders as the interaction tier's
  previews and settles once parked. The full-size poses settle within the
  render's ordinary budgets; a slider parked mid-inflation (well below
  1×) on a heavy lens system may settle with its deepest creases soft — a
  disclosed budget trade, never a hang. A 4D session traces it too, off
  the same setting: what the tracer inverts there is the
  **W slice** it has just marched, not the 4D set, so the echo is the
  inversion of exactly what is drawn and the two scrub together as you move
  the slice. In a FORWARD-ORBIT session in either dimension — escape-time or
  Mandelbulb — the one authored editor remains in place but disables beside
  its reason, retaining every value for recovery. Those solids are filled all
  the way to the ball's center, so an inverted echo would swallow the camera.
  That gate is about the object, not the dimension. The **Floor** section puts an infinite neutral-gray floor just
  below the shape to catch its shadow — the classic ray-marched-fractal
  grounding, and the scale reference fold monsters otherwise lack. The
  floor is matte-lit by the same **Light Angle** / **Light Height** /
  **Ambient** / **Environment** as the surface (its shading normal is
  straight up, so it takes the **Background**'s top stop), takes a soft
  penumbra shadow plus contact
  occlusion where the shape nears it, is fogged by distance like any hit
  (see **Fog** below), and fades radially into the backdrop so no disc
  edge ever shows; it is one-sided, so a camera below it looks straight
  through. Floor has no object-family refusal: it survives the escape-time
  and Mandelbulb sessions — those solids cast their shadows on it happily —
  and a 4D session drops it under the marched
  **W slice**, where it is an ordinary 3D plane like any other. (An
  off-centre slice shows a smaller shape floating above it, which is
  honest — it _is_ a smaller slice.) It is likewise a recompile-class
  toggle: the section says that turning the floor on or off restarts
  Surface. It is the scene's one floor (see Solid's **Floor**, above), so
  the same rows edit the floor Solid and Glass show. The pattern select
  offers **Penrose**, the de Bruijn pentagrid floor, with its detail rows
  (five **Phason** shifts, **Rotation**, **Color rule**, **Palette**,
  **Grout**), authored sparsely and rewritten live: the details wait on the
  pattern itself, while the plane toggle above stays the recompile-class
  change. The Balloon and Floor flags compose one way only: while
  Balloon is applicable and on in Surface, the **Floor** checkbox stays
  visible but disables beside “Floor unavailable while Balloon encloses this
  Surface.” Its saved check and settings are retained, and return when Balloon
  goes off. A refused escape-time/Mandelbulb Balloon does not gate Floor; the
  floor remains editable and visible there. The floor's grey ties to the
  backdrop exactly as in Solid (above), through the same **Backdrop tint**
  checkbox, off by default. Expect the floor to
  cost something on heavy fold systems — every pixel of floor used to be
  a cheap background miss and now pays a shadow march against the fractal
  — absorbed by the same bounded-progress machinery as every other
  expensive surface frame. **Save PNG**
  captures it at the chosen **Capture size** exactly like the solid render — a fresh,
  higher-resolution trace, not an upscale — and ★ Save to collection /
  📍 Add keyframe tag the saved
  entry with the Surface mode exactly like Flame/Solid, so loading it, or a
  timeline leg reaching it, re-enters the tracer. A Surface keyframe still
  HOLDS the timeline's schedule at launch like a Flame/Solid one, but
  because the render is instant rather than accumulating, the hold resolves
  the moment the tracer lands — there's no convergence wait to sit through.

- **Edit Transform N** — appears under **Transforms → Select to edit** while a
  transform is selected and remains there in Points, Flame, Solid, and Surface:
  sliders for its position (X/Y/Z), rotation (X/Y/Z, in degrees), scale
  (X/Y/Z), and shear (XY/XZ/YZ — the affine group's remaining degree of
  freedom, no gesture above reaches it) give exact per-axis control on every
  device. Their exact-value boxes take flam3 precision, not the slider's step:
  four decimals for position, scale, shear and weight (what a link keeps) and
  two for degrees, the 4D group's W rows alike, so an imported genome's
  0.3705 or 79.01° can be typed back. Some rows take a typed value past the
  slider's span and stretch the slider to reach it: any **Weight** above 20,
  any **Position** (W included), a variation weight up to ±100, and a
  **Scale** (W included) down to 0, a flat axis such as a Julia sheet or a
  fern stem. Resizing a guide box leaves a flat axis flat. In flat Points the sliders track the guide box live and stay in sync
  with the drag gestures above. Elsewhere the same editor authors the document
  without exposing a stale guide box. Points geometry follows **Auto-update on
  change**. A flat, Balloon-off Flame or Solid restarts once when a slider,
  pointer gesture, or discrete action settles; the restart uses the edited
  document rather than rebuilding on every input tick. Their 4D and Balloon
  routes keep the current accumulation and use geometry on the next entry
  (regenerate Points first when Auto-update is off). Surface re-enters once at
  the same boundary because it derives its own distance estimator directly
  from the document; it preserves the inspection camera, and an edit that
  makes the document unsupported returns to Points with the analyzer reason.
  - **Shape → Emitter shape** — turns the selected transform into any bundled
    emitter shape or a **Custom shape**, or returns it to an ordinary transform
    with **None**. The composer authors the same five analytic primitives and
    per-part poses as Shape trap, up to eight parts, with add/remove/reorder
    controls. Emitters are union-only because intersections do not have a
    general sampler; Shape trap may use both union and intersection. The editor
    reports Points/Flame/Solid sampler capability separately from Surface/trap
    distance-field capability, keeps invalid or zero-measure geometry out of
    the document, and commits slider edits only on release. Imported mesh specs
    remain read-only **Authored shape** values until explicitly replaced. An
    imported intersection emitter is preserved and marked **Surface only**:
    Surface can use its distance shape, while Points, Flame, and Solid apply
    that map as an ordinary transform because no exact sampler exists.
    The shared **Shape catalog** is **Cog**, **Star**, **Orbit Ring**, **Faceted
    Crystal**, **Heart Prism**, **Trefoil Knot**, **Crescent Moon**,
    **Snowflake Prism**, and **Peace sign**; every entry is also available to
    the shape trap.
    When this map is picked it stamps a fresh point from the chosen shape;
    Position, Rotation, Scale and Shear pose the stamp, while **Weight** sets
    how often it is picked. The transform list names the active shape. For a
    one-step shortcut, **Transforms → Add emitter shape** creates and selects
    a new shaped map with this group already open. The final-transform
    lens has no Shape group because it is never picked.
  - **Post** — the map's post-affine (flam3's `post=`), applied after the
    variation sum and before symmetry, through the same Position / Rotation
    / Scale (with Mirror) / Shear rows as the pre-affine. An imported post
    shows as its exact decomposition (`affine.ts`'s `decomposeAffine`), and
    **Reset post** returns it to the identity, which removes it from the
    document. The rows keep the values you typed across your own edits; they
    are re-derived only when the post changes from outside (selection, undo,
    import). A map with no variations still applies a post, but it only
    composes into the affine above, which the group's note says; shape
    emitters skip it. The final lens has the group too. Its 4D terms are the
    **Post Position / Scale / Rotation / Shear W** rows in the **4D** group.
  - **Color → Index / Speed** — the flam3 per-xform color pair, one
    group below **Weight**. **Index** sets this map's **By Transform** hue in
    Points, Flame, Solid, and Surface. It also sets the gradient coordinate
    used by Flame, Solid, and an IFS Surface's orbit-trap **Palette** source.
    **Speed** changes only the Flame/Solid gradient walk (`0` keeps the incoming
    color — flam3's "symmetry" xform, which shades without recoloring — and `1`
    snaps straight to the slot); the surface descends a map rather than picking
    one, so there's no per-pick travel there for Speed to control. An Index
    edit recolors a displayed flat or 4D Points cloud immediately only when
    that view's source is **By Transform**. A consuming Flame or Solid restarts
    once after the edit settles and reuses its current seed, so a color
    comparison does not silently resample the geometry. An applicable Surface
    re-enters for a consumed Index: **By Transform** on any supported route,
    or **Palette** on an IFS route; forward-route Palette and live Shape Trap
    use their own coordinates. Speed restarts only a Flame/Solid render using
    a structural gradient palette. Every other context stores the edit for its
    next applicable entry. Both controls start on the value the renderer
    already uses — maps
    spread evenly across the ramp in list order, at speed `0.50` — and stay
    unset until you actually move a slider, so a scene saved before you touch
    them is byte-identical to one saved after. Importing a `.flame`
    (see [flame-interop.md](flame-interop.md)) fills them in from the file's
    own `color` / `color_speed` attributes, which is what makes an imported
    flame keep its authored color structure. The final transform's Color
    group reads differently: the lens is never _picked_, so it never moves
    the orbit's coordinate, but it recolors each point it plots (flam3's
    `<finalxform>` `color` / `color_speed`). Its **Speed** starts at `0` —
    no recolor — and `1` paints every plotted point at its **Index**. Flame
    and Solid use it with a gradient palette; Points and Surface ignore it.
    Returning Speed to `0` removes the field.
  - **Color → Opacity** — a base map's plot opacity (flam3's per-xform
    `opacity`), the third row of the same group. It dims what this map
    plots in Flame and Solid, through flam3's own curve (`0.5` deposits a
    tenth as strongly), under every color mode, not just a gradient palette.
    It never moves the orbit: at `0` the map still shapes the fractal but
    none of its own points show, which is how flam3 authors build helper
    maps. **Points** draws that fraction of the map's dots instead (a hidden
    map's dots vanish; `0.5` keeps a tenth), and an edit regenerates the
    cloud when auto-update is on. **Surface** draws the map's piece
    see-through: the value is the share of what is behind that it covers, so
    `0.5` covers half and `0` hides the piece, as the other views do. Its
    shadow fades with it. Light passes straight through; bending it is
    **Finish → Transmit**'s job. Up to three faded maps also show through
    one another, and every edit restarts the Surface render, keeping the
    camera. With every map at `0` Surface has nothing to draw and says so.
    Escape-time
    renders, the Mandelbulb draw one shape from all the
    maps together, so they ignore Opacity and their note says so. An edit
    restarts a Flame or Solid render once it settles, reusing the seed. The row shows `1.00` for a map
    that authors none, stays unset until it moves, and returning it to `1`
    removes the field. The final transform has no Opacity row: flam3's final
    `opacity` means the chance of applying the lens, which this document
    does not model.
  - **Finish** — one group below **Color**: how this map's part of the
    surface catches light in a **◈ Surface** render, and nowhere else (the
    cloud, the flame and the solid never read it). Six sliders:
    **Specular** (`0–2`, the highlight's brightness; classic `0.40`),
    **Shininess** (`1–256`, the highlight's tightness — higher is smaller
    and sharper; classic `32`), **Metalness** (`0–1`, the highlight takes on
    the surface's own color; classic `0`), **Reflect** (`0–1`, how much of
    the surroundings the surface mirrors; classic `0`), **Transmit**
    (`0–1`, how much light passes through it as a thin shell; classic `0`)
    and **Metal tint** (`0–1`, how much a metal inherits the transform
    color; classic `1` — Chrome uses `0` for neutral reflections).
    The _classic_ values are exactly the fixed lighting formula every
    Surface render used before the group existed, so a scene that never
    touches it renders byte-for-byte as it always did. At the top of the
    group a **Material** menu offers whole-material starting points —
    **Wood**, **Marble**, **Strata** — each setting the finish AND a
    pattern family together (see the **Pattern** group below); it reads
    **None** when nothing is set (pickable, to clear both) and **Custom**
    (shown, never pickable) when the finish and pattern match no starting
    point. Below it a **bundle** menu offers finish-only named starting
    points — **Classic**, **Matte**, **Satin**, **Plastic**, **Metal**,
    **Chrome**, **Translucent** — and picking one sets all six sliders at
    once; the scene stores the numbers, never the name, so a bundle can be
    retuned in a later version without repainting anything you saved, and
    sliders that match no bundle read **Custom** (shown, never pickable).
    **A metal reads as its surroundings**: raising **Metalness** damps the
    surface's own diffuse colour away and lights it from the backdrop alone,
    so **Metal** and **Chrome** need a bright backdrop to look like metal —
    against the near-black default they render very nearly black, which is
    what a mirror does in an unlit room rather than a fault (the panel's own
    hint says so). Pair them with the **haze** backdrop, or a bright custom
    one. With **Real light** on they need neither: **Metal** looks nearly
    polished in the map's own color, **Chrome** looks like steel, and their
    holes glow with the light that goes from wall to wall. They do not show a
    sharp mirror image there, and a note beside such a finish says so.
    Like the Color pair above and the fold lengths below, each field
    stays **unset** until you move its own slider, and dragging one back to
    its classic value clears it again — the whole finish with it once the
    last field goes, which is also exactly what **Classic** does — so a
    scene you explored and returned from is byte-identical to one that never
    carried a finish, and a bundle stores only the fields that differ from
    classic (**Matte** is a lone `specular: 0`). Every active map's finish
    reaches an IFS surface, 3D or 4D, a kaleidoscope copy or a balloon echo
    included (each shades as the map that produced it). A Weight-0 map is not
    visited, so its controls disable beside a reason while preserving their
    authored values. The **escape-time** and
    **Mandelbulb** surfaces are the exception: they shade the whole object
    with the FIRST active transform's finish, so on a system the Surface
    gate would route there the other transforms' Finish rows are disabled,
    with a note saying why — the rows come back the moment the system routes
    to an IFS surface again, or that transform becomes the head. If Surface is
    wholly ineligible, every map's Finish controls disable beside the full gate
    reason; values remain authored for a later eligible document. The final
    transform has no Finish group: the tracers shade a hit by the map that
    produced it, and the lens is not one. A Finish edit is saved in every
    renderer. When its slot is consumed by the active Surface, that renderer
    re-enters once after the edit settles without resetting the camera;
    elsewhere it shows on the next **◈ Surface** entry. The transform list
    names an authored finish on its row (`Chrome` becomes `Finish: Chrome`) and
    uses `Finish: custom` otherwise.
  - **Pattern** — one group below **Finish**: how this map's part of the
    surface is patterned in a **◈ Surface** render, and nowhere else — the
    albedo texture the lighting then responds to. A **family** menu picks
    the pattern — **None** (no pattern), **Wood** (cylindrical growth
    rings), **Marble** (warped stone veins) or **Strata** (laminar bands) —
    plus an **Axis** menu (X/Y/Z, default Y: the object-space axis the
    pattern's structure runs along), a **Scale** slider and a **Strength**
    slider. Scale is logarithmic over the resolver's whole `0.5–32` span
    (periods across one normalized object-space unit) and defaults per
    family — Wood `3`, Marble `1.35`, Strata `2.6`, each exactly reachable
    on the slider's grid; Strength runs `0–1` and defaults to `1` (the full
    pattern). Like the Finish fields, nothing is stored until you move a
    control: picking a family writes `kind` and `axis` with the defaults
    left unset, a slider dragged back to its default clears it again, and
    returning the family to **None** removes the pattern entirely — so a
    scene you explored and returned from is byte-identical to one that
    never carried a pattern. A pattern family is a DIFFERENT concept from
    the material presets: the **Material** menu in the Finish group sets a
    finish and a pattern family together, but once picked the two are
    independent — any family can pair with any finish, and a pair that
    matches no starting point reads **Custom** in the Material menu while
    the family menu still names it. The same forward-orbit disclosure as
    Finish applies: escape-time and Mandelbulb surfaces pattern the whole
    object with the first active transform's pattern, so on such a system
    the other transforms' Pattern rows are disabled with a note saying why.
    The same whole-Surface and Weight-0 refusals as Finish apply, always beside
    an accessible reason and without clearing authored pattern state. Pattern
    edits are saved in every renderer. A consumed edit re-enters the active
    Surface once after it settles, preserving the inspection camera; otherwise
    it appears on the next Surface entry. The final transform has no Pattern
    group, and the transform list names an authored pattern on its row
    (`Pattern: Wood` at the family's defaults, `Pattern: custom` once tuned
    away from them).
  - **Variations → Add variation…** — opens a picker under the button
    instead of a dropdown: a **Filter variations** box, the variations in
    seven groups (Folds & 3D, Bends & grids, Inversions & lenses, Polar &
    radial, Swirls & waves, Blurs & scatter, Complex functions — flam3's
    exp … coth, labeled "Complex …") and a thumbnail on every tile.
    A thumbnail is the variation applied to a test pattern (a ±2 grid and
    the unit circle) colored by where each point **started**, so a fold, a
    tear, an inversion or a scatter shows as scrambled color. It is drawn
    from the same function the renderers run, at weight 1. A few warps do
    nothing visible at their flam3 defaults, so their thumbnails use example
    parameters (or, for `rings`, `waves`, `fan` and `popcorn`, an example
    offset in place of the map's own affine); the tile's tooltip says so,
    and the variation is still added at its defaults. The Mandelbulb power
    shows its xz slice, because it flattens the xy plane onto an axis.
    Hovering or focusing a tile names it and says what it does under the
    grid; clicking it (or Enter) adds it at weight 1 and closes the picker.
    A variation already on the map stays in place, dimmed and inert.
    Arrow keys move between tiles, Enter in the filter adds a lone match,
    and Escape closes. Applied rows carry a small copy of their thumbnail.

    **Keeps Surface.** Whether a variation leaves Surface available depends
    on the map it lands on, not on the variation: a lone fold on an
    iterated map only while the map still contracts, a fold or a swirl on
    the final transform, and never a blend. So the picker asks the Surface
    button's own check about each candidate added to **this** map, and a
    ◆ marks the ones that pass as added. A ◇ marks the ones that pass
    after one change the tile names: **◇ 0.45** is a fold that keeps
    Surface only at that weight or lower (its bound is weight × 4 × the
    map's scale, so a sphere fold on a half-scale map needs < 0.5), and the
    picker adds it at that weight; **◇ fit** is a swirl on the final
    transform, which keeps Surface once **Fit for Surface** on its Radius
    row brings the pre-swirl radius to 0.5. A tile's tooltip spells out its
    mark, and the **Keeps Surface** checkbox, alone on its row, filters to
    both. Everything else in the flam3 set is refused by Surface outright,
    since it has no inverse the tracer can descend. When
    nothing would pass (the map already holds a variation, say) the picker
    says once that any addition turns Surface off; when Surface is already
    off for the scene it says that instead, with the reason on hover. A 4D
    scene gets the 4D check's answer.

  - **Variations → a fold's own lengths** — a `boxfold`,
    `spherefold` or `mandelbox` row carries the Mandelbox apparatus's three
    lengths nested under its weight slider: **Min radius** and **Fixed
    radius**, the ball fold's inner and outer shell, and **Box limit**, the
    plane each axis reflects off. Only the ones that fold actually reads
    appear — a box fold has no sphere and a sphere fold has no wall — so
    `boxfold` shows one row, `spherefold` two, `mandelbox` all three.
    Defaults are the classic Mandelbox `0.5 / 1 / 1`; the radii run
    `0.01–3` and the wall `0–3`, in steps of `0.005`. A wall of `0` is a
    real fold rather than a broken one: it point-reflects the axis.
    Like the Color pair above, each length stays **unset** until you move
    its own slider, and dragging one back to its default clears it again —
    so a scene saved before you touch them is byte-identical to one saved
    after, and one you explored and returned from is byte-identical to one
    that never carried them. **Min radius** cannot exceed **Fixed radius**
    (past that the ball fold is exactly the identity), so its slider's own
    ceiling is wherever **Fixed radius** currently sits, and pulling
    **Fixed radius** down below it carries it along rather than leaving a
    number on screen the renderer would not use. They bite on every render:
    the cloud, the flame, the solid and the surface trace all read the same
    three lengths. One thing to expect on **Mandelbox KIFS**: the ball
    fold's magnification `fixedRadius² / minRadius²` is exactly what the
    **Surface** gate measures, and that preset sits close enough to the
    line that dropping **Min radius** from `0.500` to below `0.478` hands
    it to the escape-time renderer instead — a different object, which the
    mode's own note says when you enter it. No other shipped system can
    reach that line at all.
  - **Variations → flam3 parameters** — parameter rows likewise live directly
    below the variation that reads them: **Power / Dist** for `julian` and
    `juliascope`, **C1 / C2** for `curl`, **Shift** for `bipolar`, and
    **A / B / C / D** for `pdj`. Defaults are flam3's own 1/1, 1/0, 0,
    and four zeros; returning a row to its default clears the optional field.
    Bipolar Shift spans `−1–1`, one complete period and flam3's own generator
    range; PDJ and the other coefficients span `−3–3`. The exact companion
    accepts any finite imported value without clamping. `diamond`, `ex`, and
    `rings` have no nested parameters: legacy rings reads the transform's live
    **Position X** exactly as flam3 reads its pre-affine x translation.
- **+ Add / − Remove** — add or remove a transform (at least one always remains).
- **Systems → Replace with preset** — a dropdown that replaces the whole system with a named fractal,
  from the Sierpinski tetrahedron and Menger sponge to the 12-map icosahedron
  and 20-map dodecahedron flakes, plus dedicated **Flame** and **4D** groups.
  This Workflow section stays reachable from every renderer. A load replaces
  the composition too: the final lens, kaleidoscope, hybrid schedule, shape
  trap, tiling, escape chain twist, Menger carve, sphere inversion
  and sphairahedron are cleared unless the preset installs its own. Surprise Me
  and Drift clear the same set. Loading one —
  like Surprise Me or choosing a mutation — first returns to Points and morphs
  the attractor smoothly from the current shape into the new one instead of
  snapping; the OS's reduced-motion preference opts out to the instant snap.
  A renderer-authored preset enters Flame, Solid, or Surface only after that
  new cloud lands, so even two consecutive Surface presets rebuild the second
  session from its own document rather than leaving the old trace on screen.
  When the timeline's last keyframe is a flagged (↻) Surface one, the menu
  marks the entries that would morph from it in place: “Menger Sponge ·
  morphs” means that loading it and adding it as the next flagged keyframe
  gives a leg the Timeline would call “Morphs in Surface.” A hint under the
  menu counts them. The marks are the Timeline's own verdict, asked of each
  entry as its load would author it over the current scene (the balloon,
  floor and lighting it keeps included), 3D and 4D entries alike. They are
  judged only while Systems is open, off the page, after the Timeline's own
  lines; an unmarked entry still loads, and its leg just re-renders or
  fades out and in.
  The first group, **Real light**, holds ten complete scenes made for that
  light, four of them in 4D, each with its own camera, colors and backdrop.
  The next preset after one starts from the ordinary look again. A tall screen
  gets a view of its own. Without WebGPU the 3D ones open in the ordinary
  light, and the 4D ones stay in Points. So do the Mandelbox Citadel and the
  Christmas Tree, which take many minutes there: press **Surface** to start
  them. In the Snow Crystal
  every **Slice position** is another snowflake. The **Glass** group opens
  Colored Glass Swirl, Sealed Glass Menger, and Clear Glass Hyper-Menger
  (4D). Glass Pearls and Glass Cross Pearls (4D) use exact Clear transport
  with their authored studio. WebGPU is required for Glass.
- **Systems → + Add isolated block** — preserves the current system, copies a
  chosen preset, saved scene, or the current system, measures both x extents,
  seats the copy beyond the old with a gap, and writes block-diagonal Xaos rows
  automatically. **Balance weights so blocks render equally dense** is on by
  default. The explicit button is intentional: unlike preset replacement or a
  Hybrid source choice, this action has a balance option, may hit the transform
  cap, and changes the scene extent. It rebuilds through Points and camera-fits;
  the picker is a one-time copy, never a live source link. Tune the result in
  the shared **Xaos** editor.
- **Surprise Me** — rolls a whole new random system rather than a named one:
  two to four maps, a kaleidoscope about 30% of the time, a final-transform
  lens about 25% of the time, and about 25% of rolls 4D (which
  may be 4D kaleidoscopes). Rolls are quality-gated — each candidate is probed
  with a short chaos game and rejected if it collapses to a point, escapes, or
  otherwise fills too little of its own bounds, and the roll retries up to
  forty times. Exhausting all forty is a backstop that measurement says
  effectively never fires; when it does, the best-scoring candidate is used
  rather than nothing. Like a preset it morphs in and is a single undo step.
- **🧬 Evolve** — opens the session-local **Evolution Lab**, the middle ground
  between precise sliders and a total reroll. Its 3×3 neighborhood keeps the
  selected node in the center and progressively admits eight children around it;
  the last slot uses the bolder **wild** profile. A child is judged by the
  picture it gets: by how much its points fill, or, for a shape that only Surface
  can show, by whether it still is one. One that looks like its parent is rolled
  again. The wild child gets another warp, but where a fold or a power is the
  shape itself, one of its maps is turned instead. Of a **Menger carve** and a
  **sphairahedron**, which hide their maps, the shape itself varies: how the
  carve is turned and offset, or the heights of the sphairahedron and where its
  sphere is centred. Its size, its family and how deep a carve goes stay. A
  preview stays empty only when eight tries gave nothing, and says why. A node owns the exact full scene and saved view that was scored and
  previewed. Clicking a child uses the ordinary undoable, custom-mesh-aware
  replace-load and retains its parent and siblings instead of discarding the
  path. **Parent**, **Forward**, and **Branch** revisit retained alternatives;
  branches can be pruned, and **New root from displayed scene** deliberately
  starts over. The graph is capped at 64 nodes, with no silent eviction;
  per-node generation/navigation metadata and previews are swept with prune,
  and A/B owns at most two external authorities. **Generate 8 variations** can
  add another retained set until that cap is reached.

  **A preview shows what picking it opens**: the scene in its own colors,
  palette, depth style, fog, backdrop, balloon, tiling and special shape, from
  its saved camera and 4D view. In Surface that is a Surface picture, and the
  pick stays in Surface. The shapes that only Surface can show (the Mandelbulb
  and the escape-time chains) get one wherever the app is, and open there.
  Every other pick opens in Points and is shown so, also from Flame, Solid and
  Glass, whose own looks appear once you switch back. Surface previews are
  drawn one after another, the selected scene first, and can take some seconds
  each; until then a scene's points stand in for it, dimmed. They need WebGPU:
  without it the points stay, and a shape without any says **No preview**.

  **Explore two settings** shows 25 combinations around the selected
  transform, or the first transform if none is selected. Choose the horizontal
  and vertical settings and their step sizes. Values beyond a setting’s range
  stay visible as unavailable tiles. Pick a preview to apply its exact values
  in one undo step and explore around the new center. Browse or close the grid
  with the displayed scene intact. The 4D choices include W translation and
  W-plane rotation.

  **Keep traits unchanged** exposes independent locks for spatial geometry,
  nonlinear variations, the final lens, 4D extension fields, map selection or
  Xaos, and appearance. Locks affect only children generated next; they never
  rewrite retained nodes, and one lock does not shift the deterministic random
  streams of unrelated domains.

  Two options look at Surface. **Surface-compatible children only** applies
  the same document-level Surface analysis before a child is retained. Eligible
  and degraded routes pass, including compute-only 4D routes regardless of the
  current device; an ineligible root disables the option with the renderer's
  shared refusal reason. **Only children that morph from the last keyframe** is
  for building a Timeline: every new child, the wild one and a bred one included,
  is then a scene that the Timeline's last keyframe would morph into in Surface,
  by the verdict that also writes the line under **Add keyframe** and marks the
  presets that morph. It needs a Surface keyframe with continuous motion at the
  end of the Timeline and stays off until you switch it on. Where nothing morphs,
  as from a tiled scene or a sphairahedron, the tiles say so and the line above
  them gives the Timeline's reason. Rejected attempts stay inside their child's
  reserved seeded lane, so they cannot shift later siblings.

  Automatic orbit and tumble
  pause while the Lab is open without changing the saved motion preference.
  Undo, redo, Collection loads, or editor changes reattach when the displayed
  document matches a retained node by its exact semantic digest; otherwise the
  Lab visibly detaches and offers a new root. The view does not count: a scene
  that was turned, zoomed or moved by automatic motion is still the same one.
  Opening the Lab again moves the family onto the view then on screen, so its
  previews are drawn anew and a pick does not turn back; only a scene that was
  bred from a Collection scene keeps the view it brought. Undo/redo carries a page-local
  retained-node token beside its ordinary rounded history wire, so revisiting
  an unpruned node restores the unrounded scene and saved view without keeping
  pruned node assets alive.

  **Compare and breed** keeps two session-local references, A and B.
  **Pin selected as A/B** replaces that pin with the graph-selected node;
  empty pins and pins removed by prune or root reset are identified directly.
  The Collection picker can instead acquire one saved scene as an exact,
  immutable A or B authority without loading it onto the canvas. Its custom
  meshes are staged before the pin changes. That authority survives later
  Collection deletion and lineage reset until it is replaced or cleared.
  **Show A/B** loads the endpoint's exact unrounded scene and saved camera/4D
  view full-canvas without moving lineage selection or changing its navigation
  history. While an endpoint is displayed, the compact comparison controller
  remains visible and names both the displayed pin and the still-selected
  node. **Animate switches** reuses the ordinary system morph strictly as
  comparison feedback—not as the crossover algorithm—and the operating
  system's reduced-motion preference still snaps. The existing morph handles
  3D↔3D, 3D↔4D, 4D↔4D, unequal map counts, and structurally incompatible shape
  blocks; its endpoints remain exact. Rapid switches are latest-wins, and
  custom-mesh residency is checked by the same load path before the canvas
  changes. **Exit comparison**, Close, Escape, or the backdrop first restores
  the exact selected node. A failed restore or an outside edit ends the
  override and visibly detaches instead of pretending the canvas still matches
  selection.

  **Ordered parents** makes primary and secondary ownership explicit before
  **Breed child** runs the versioned `crossover-v2` policy. Certified relatives
  pair by their session-only topology keys; unrelated roots and Collection
  scenes require equal map and emitter-role counts and pair in stable role
  order. Whole authored blocks are inherited independently, both Xaos axes are
  remapped, and fresh map IDs are assigned. A shape of a single map inherits its
  position, turn and size one by one, so that two Mandelbulbs have something to
  mix. Two Menger carves, or two sphairahedra of one family, mix their settings
  one by one. Different kinds of shape do not breed, and neither do sphere
  inversions; the dialog says so. The result is judged as a varied child is, against both parents, and a
  copy of either is rolled again; it must also pass the custom-mesh budget
  and—when enabled—the neutral Surface gate before it can become a node. Parent order, content digests, seed,
  ordinal, accepted attempt, pairing kind, and resulting topology are retained
  as session provenance. A two-Collection child returns through its visibly
  named **Workspace anchor**; that navigation edge is not presented as genetic
  ancestry.

  Nothing is added to Collection implicitly. **Save current to Collection** is
  the only promotion action, and lineage/provenance never enters autosave,
  links, scene files, or Collection data.

- **▶ Drift** — next to **Surprise Me**: an ambient, ever-evolving
  show for leaving the explorer running (a TV via the PWA, a second screen).
  While drifting, the explorer dwells on the current attractor for about five
  seconds, then glides over about five more into a fresh quality-gated
  Surprise-Me roll, dwells on that, and repeats; the panel closes when the
  show starts so the stage is clear. Starting it from another renderer first
  returns to Points, and every landing is a normal, undoable
  replace-load — the same "replace" checkpoint and camera auto-fit as
  pressing Surprise Me, so undo walks back through the show. It STOPS (never
  pauses) the moment you reach in: any edit to the system or its settings,
  undo/redo, a manual preset / Surprise Me / gallery load, switching to a
  Flame/Solid/Surface render, or starting **▶ Watch it build** — while camera drags
  and the auto-orbit / auto-tumble / W-slice view controls leave it running
  (the camera stays independent, as ever). Drift is **This session** only —
  never persisted or shared — while the automatic-motion switches it leaves
  alone are **This browser**. Drift is unavailable while the OS
  asks for reduced motion (the persistent status above the accordion says
  why, and is associated with the disabled button): no motion means no drift.
  Between legs the show is fully idle, so it sips battery while
  dwelling; recording a video of a drifting session works as usual.
- **▶ Drift collection** — in the gallery modal's header: the same
  ambient show, but its legs walk YOUR saved collection in gallery order
  (newest first), morphing from one saved system to the next and looping
  back to the first — a slideshow of keepers instead of random rolls. Legs
  are the same undoable replace-loads as clicking a gallery card, except the
  camera auto-fits and follows the morph rather than snapping to each
  entry's saved pose (a manual card click still restores the pose exactly).
  Every entry plays in the mode it was **saved from**: a
  ✺ flame / ◆ solid entry glides through the point-cloud morph, re-renders
  in its own mode with its own saved render settings, waits for the render
  to complete, lingers a second on the finished image, and moves on — while
  plain (points) entries dwell as the classic morphing cloud, so a mixed
  collection plays as a mixed show. Switching renderers mid-show is a
  look-around, not a stop: the show holds until the entering render
  completes, and the next leg reasserts its own entry's mode; pressing Back
  mid-render resumes after a fresh dwell. Deleting entries mid-show is
  honored on the next leg (an emptied collection ends the show). Everything
  else matches **▶ Drift**: the same stop-on-edit rules, the same **■ Stop
  drifting** toggle, the same reduced-motion unavailability (the button also
  disables while the collection is empty), with either refusal written beside
  the gallery button, and it is never persisted.
- **Collection** — a persistent, multi-slot library of saved systems,
  layered over the same encoded-scene format as the single autosaved scene
  (see **Sharing & persistence** below). Available in every render mode,
  like Capture and Share. **★ Save to collection** saves the current system
  with a thumbnail of what's actually showing — the live cloud, or the
  flame/solid frame while one of those renders is up — and confirms with a
  toast. A save made from a Flame/Solid render also **tags the entry with
  that mode** (shown as a ✺/◆ glyph on its card): loading it re-enters that
  renderer once the restored cloud lands, and the drift slideshow plays it
  there. The tag lives only in your local collection: a link names a renderer
  only when you ask it to (see **Share**). **▦ Gallery (N)** (N tracks the live
  count) opens a modal grid of saved thumbnails; clicking one loads it as a
  whole-system replacement (the same undoable treatment as a preset load or
  Surprise Me) — so you can save a keeper, keep tweaking, and still load it
  back exactly as saved. Like a preset load, it morphs smoothly into the new
  shape rather than snapping. Each card has a ✕ to delete it; Escape, the
  backdrop, or the header ✕ close the modal, and the header's **▶ Drift
  collection** starts the looping slideshow described above.
  **⬇ Back up collection** downloads the whole gallery — encoded
  scenes, mode tags, thumbnails — as one JSON backup file (disabled while
  the collection is empty). Restoring goes through **Share**'s **⬆ Import
  file**: merged entries slot into their saved chronological order, ones
  already present are skipped, and the gallery opens to show the result.
  The collection otherwise lives only in this browser profile's
  localStorage — back it up before clearing site data or when moving
  devices.
- **Share** — the current scene as a portable document, plus the
  app's one import door. **🔗 Copy link** copies a shareable `#v1=…` link
  built fresh from the current state, not the (debounced) address bar.
  Everywhere but in Points a checkbox below it, **Link opens in Surface** (or
  whichever renderer is on screen), lets the link open the way you see the
  scene: in that renderer, from exactly where you are looking, close-ups
  included. Without it a link opens in Points, as links always have, and
  Surface frames the whole object when it is first entered. The choice is
  remembered in **This browser** and applies to the link in a description too.
  Where the browser cannot show that renderer, the scene opens in Points and a
  message says why.
  **✍️ Describe** composes a short, post-sized description of the scene —
  the subject (sphere inversion, a Menger carve, a chain of folding maps,
  …), the map count and variation mix, and the active render's colors and
  atmosphere — into a copyable, freely editable textarea, with 🎲 Reroll
  re-wording the same facts and an optional scene link appended —
  shortened via da.gd when the service answers (the app's one
  off-origin fetch), the full link kept on any failure.
  **⤓ Save scene file** is the link's file counterpart (see below);
  **⤓ Export .flame** writes the system's flat XY shadow as a
  flam3/Apophysis `.flame` file other flame tools can open (see
  [flame-interop.md](flame-interop.md)). **⬆ Import file or OBJ** — or dropping a
  file anywhere on the page — imports a bounded triangle-only `.obj` as the
  selected transform's local mesh emitter, loads a scene file, imports a `.flame` file,
  merges a collection backup into the gallery, or restores a timeline
  backup (replacing the authored timeline — with an Undo toast
  when one was there). Local mesh source and its conservative Surface bake
  live in this browser profile's IndexedDB. They reload locally and work in
  Points, Flame, Solid, and Surface. Compact links and `.flame` files cannot
  carry local geometry, so those exports remain unavailable with an explanation.
  JSON scene, collection, and timeline backups do carry each referenced
  canonical mesh once in a content-addressed portable bundle; importing on a
  different profile verifies and stores every source before changing the scene
  or saved sequence. One file is bounded to four unique custom meshes, matching
  the saved-sequence working-set limit. Derived Surface bakes are rebuilt
  locally rather than bloating the file.
- **Timeline** — an authored animation: an ordered sequence of
  keyframes played back as a chain of morphs, the drift show's directed
  counterpart — you decide what plays, in what order, at what pace. Like the
  Collection it is available in every render mode, and it persists in this
  browser profile's localStorage (file backup below). **📍 Add keyframe**
  captures the current view — the system AND the camera pose, plus the 4D
  rotor/slice view for a non-flat system, so a 4D shot is framed exactly as
  authored — as the next step, with a thumbnail of what's actually showing.
  Each step is a frozen, independent copy, not a reference into the
  collection: deleting a gallery entry (or editing onward) can never break a
  saved timeline. The timeline holds 20 keyframes at most, and adding to a
  full one refuses with a toast rather than silently evicting part of an
  authored sequence. Each row shows its thumbnail, two seconds inputs —
  **morph** (how long the glide INTO this keyframe takes, up to 30 s) and
  **hold** (how long to linger on it) — and ↑/↓/✕ to reorder or remove it
  (with an Undo toast: a removed keyframe may be the only copy of its scene
  anywhere); the status line above the rows totals the authored duration
  ("3 keyframes · 0:18"). Click a row's picture to load that keyframe into
  the editor. It is the same undoable load as a gallery entry, so Undo
  brings back the scene you were editing, framed by the keyframe's saved
  camera and 4D view, and its renderer re-enters. The loaded row is
  outlined and offers **⇄ Replace with current scene**. Replace writes what
  the editor now holds (system, view and renderer, captured as Add would)
  back into that keyframe. The keyframe keeps its place, morph/hold seconds
  and ↻ flag, except that ↻ drops, with a toast saying so, when the keyframe
  moves to Points or Solid. The toast's Undo hands the old scene back. The
  outline stays until you load another keyframe, so a preset or gallery
  entry loaded on top can be written in too. **▶ Play timeline** cuts
  straight to keyframe 1, holds, and moves on — each later keyframe
  landing as the same undoable replace-load a drift leg is, so undo walks
  back through the run. Keyframe 1 is a cut because a morph into it could
  only start from whatever the editor held, a lead-in nobody authored
  that an exported clip would record; its morph field is disabled, and the
  duration total and the clip leave it out. The panel
  closes when playback starts, and starting it ends a running Drift (and
  vice versa — at most one show ever runs). The camera GLIDES to each step's
  saved pose over that step's morph seconds — the author's framing is the
  shot — while a step saved without a pose auto-fits and chases like a drift
  leg, and a 4D step's rotor/slice glides into place the same way. Every
  leg's morph seed derives from the timeline's own stored seed, so the same
  timeline plays the same content stream every time — the deterministic half
  of the export below. Like Drift it STOPS (never pauses) when you reach in:
  any edit, undo/redo, a preset / Surprise Me / gallery load, a manual
  switch to a Flame/Solid render (outside a render keyframe's own hold), or
  starting another show — and every timeline edit (add / remove / reorder /
  retime / replace / import) stops a running playback first, while camera
  and 4D-view drags leave it running (grabbing the camera simply takes over
  from the pose glide). Playback and clip export are unavailable under reduced motion
  (the disabled buttons say why); authoring and backup stay available —
  adding keyframes isn't motion.
  A keyframe added while a Flame/Solid render is showing becomes a **render
  keyframe**, wearing the gallery's ✺/◆ glyph: on playback its leg
  morphs in as the point cloud, re-enters that renderer on arrival (with the
  render settings it was saved with), and HOLDS the schedule until the
  render converges — the step's hold seconds then dwell on the converged
  image before the next leg departs. Convergence time is content- and
  device-dependent, so once any step is a render keyframe the authored total
  is only a floor — the status line says so with a "+" ("0:18+"). The
  render's accumulator seed is pinned per leg too, so the
  converged still is identical run to run, residual noise included.
  A Flame or Surface row's **↻** flag puts its keyframe in a
  continuous-motion block: neighbouring flagged keyframes of one renderer
  play with the orbit or tumble running and morph in place. The view eases
  from each keyframe's saved one to the next as they morph: distance, target,
  tilt, zoom and the 4D slice arrive exactly as saved, while the angle is the
  saved one plus however far the orbit or tumble has turned since the block
  began. Dragging or zooming a Surface render mid-morph takes the camera over.
  Each flagged
  Surface row after another says what its leg will do, judged as you author
  by the player's own verdict (`surface-leg-verdict.ts`): "Morphs in
  Surface.", a brief re-render, or "Fades out and in:" with the reason and
  the change that lets it morph (a map whose scale changes sign flattens
  mid-morph, so keep each sign). A leg that cannot morph fades out and in:
  the previous keyframe's picture fades to the empty backdrop over the first
  half of the morph time, and the next keyframe's render fades in over the
  second half, its orbit or tumble starting once it is fully shown. Flame
  keyframes that cannot morph (a change of dimension, tiling, balloon or
  mesh) do the same. A live line under **📍 Add keyframe** says the same of
  the leg this scene would add after a flagged Surface keyframe.
  **⏺ Export clip** plays the timeline and downloads the result as a video.
  Whenever the browser can encode H.264 (WebCodecs), the export runs OFFLINE
  and frame-exact: the whole pipeline steps on a virtual clock —
  each frame's morph sample generated at its exact time, at the scene's full
  point count (no need to touch **Morph Detail**), rendered, and encoded to
  an MP4 at the section's own **Clip rate** (1–60 fps, 30 by default,
  session-only, used by the next export) — so a hitch can't drop a frame, the
  same timeline exports the same clip on the same device, and a background
  tab keeps exporting. The rate changes how many frames sample the clip,
  never its length or motion: holds, morphs and a continuous-motion block's
  speed are all clock time.
  Render keyframes PARK the virtual clock while their render converges (no
  convergence footage), then dwell the authored hold on the converged still,
  so the clip comes out exactly the authored length. The button
  turns into the progress readout and the cancel affordance ("⏳ Exporting
  42%") — cancelling (or resizing the window mid-run) still saves the
  partial clip. Without WebCodecs H.264 — or when a manual ● Record video is
  already rolling, which the export adopts — the clip records LIVE off the
  canvas instead: content still seed-deterministic, but frame timing is
  realtime and render keyframes honestly record however long convergence
  took. Either way clips cap at 2:00, and a toast warns up front when the
  authored total exceeds that. **⬇ Back up timeline** downloads
  the whole thing — keyframes, timings, mode tags, and the playback seed, so
  a restored timeline replays (and exports) the very same morphs — as one
  JSON file; restore it with **Share**'s **⬆ Import file** (or drop it onto
  the page), which REPLACES the authored timeline, with an Undo toast when
  there was one.
- **Point count** — in **Quality**, a 1-2-5 ladder for the point count from 1k–5M;
  it takes effect on **Regenerate Points** (or immediately on other edits when
  auto-update is on). A link made before the ladder may hold an in-between
  count: its exact value remains in the label and document until the slider is
  moved, while the thumb rests at the nearest logarithmic detent.
- **▶ Watch it build** — replays how the chaos game drew the cloud
  that's on screen right now: the same buffer is revealed in generation order
  (no re-roll), one hop at a time at first — a bright spark riding each
  landing — then accelerating through an exponential accretion ramp back to
  the full count, narrated by a caption pill. Ends on its own; any
  regenerate, edit, or render-mode switch cancels it. Works in the 4D
  projection too (the spark rides the tumble). Also reachable from the
  **ⓘ What is this?** dialog. While it plays, the view temporarily switches
  to **By Transform** coloring, shows the guides (transform boxes, grid, and
  axes), and runs the auto-orbit (or, in the 4D projection, the auto-tumble)
  so the drawing is easy to follow — your actual settings are untouched
  underneath and come back exactly as they were when the replay ends or is
  cancelled.
  Reduced motion keeps that extra spin off. Opening the control panel
  mid-replay cancels the replay too, restoring everything immediately.
- **Morph Detail** — in **Performance**, how many points the cloud keeps while a system
  morph is in flight (a preset load, Surprise Me, a gallery load, or a Drift
  leg). **Adaptive** (default) sizes each in-between cloud to what this device
  can regenerate in one animation frame — the smoothest motion, but on a big
  scene the morph runs at a small fraction of the settled count, which a
  video recording can crush to near-black. **Dense** asks for several frames'
  worth per update (~8× the light, shape updates ~9×/s), and **Full** runs
  every in-between cloud at the scene's own point count, updating as fast as
  full generations complete — the one to pick when recording a clip of a
  morphing or drifting session. The settled attractor is always full-count
  regardless. **This session**, like Auto-update — never persisted.
- **Point Size** — slider scaling the rendered point size from 0.25× to 4× the
  authored size; applies live (no regenerate) and carries across depth styles.
- **Show guides** — toggle the grid, the axes, the transform boxes and a 4D
  polytope's wireframe.
- **Adaptive resolution** — in **Performance** while Points or Solid is
  active, on by default: when frames get slow the explorer
  quietly draws at a lower internal resolution and scales it up, stepping down
  a five-rung ladder to half linear resolution at worst. Recovery is
  deliberately unhurried — one rung back only after frames have been
  comfortably fast for a few seconds, so the picture can't flap between
  sharpness levels — which means climbing back from the floor takes on the
  order of ten seconds of easy frames. Untick it to pin full resolution and
  accept the frame rate, e.g. while judging fine detail. It never scales
  exports, a rolling video capture, or the Flame render (whose accumulation
  buffer is sized separately), and the Surface render ignores it entirely —
  that mode has its own preview/settle ladder. The Solid render's raymarch
  _is_ governed, so a slow solid trace goes soft before it goes choppy; its
  voxel grid is unaffected either way (see **Resolution**). **This session**: it
  describes this device's current rendering budget, but never rides in a link
  or scene file.
- **Scene color** — one renderer-owned section occupies this conceptual slot.
  Switching renderers hides the outgoing section and shows the controls that
  color the selected view:
  - Points: **Color Mode** (or **4D Color**), applicable ramp and contrast,
    and Position Axis Colors. Changes recolor the cached cloud immediately.
  - Flame: Exposure, Gamma, Vibrancy, Keep hue in highlights (with Highlight
    power), and its Palette. Tone-map controls are
    live; palette changes restart accumulation.
  - Solid: the same current-dimensional **Color Mode** / **4D Color** pattern
    and applicable ramp, contrast, and Axis Color controls as Points. Its one
    additional **Orbit palette** mode reveals a renderer-specific Palette and
    Custom-gradient editor. Color changes restart voxel accumulation.
  - Surface: Color source, an applicable Palette, and Color speed. Its Height
    and Radius sources reuse the stored ramp and contrast definition.

  The four sections deliberately share one name because each answers the same
  question for the current view. Renderer-specific values persist while their
  section is hidden. Worker color restarts retain geometry, bounds, projection,
  and view; they are not a regenerate or full render-session re-entry.

- **Color ramp palette** — appears while **Color Mode** is **By Height** or
  **By Radius**, the two modes that _are_ a 1-D ramp — and, in the 4D
  projection, while **4D Color** is **By Height** or **By 4D Radius** — naming the
  gradient those ramps sample. The editor is shown in Points and Solid for
  Height/Radius; a Surface **Height** or **Radius** source reuses the stored
  definition. **Classic**
  (the default) keeps the
  original hand-tuned formulas (height's blue→green→red, radius's warm→cool);
  the seven named gradients — **Spectrum**, **Sunset**, **Dusk**, **Lagoon**,
  **Ember**, **Aurora**, **Moss** — swap in a cosine gradient read at the same
  **Color Contrast**-mapped coordinate, and **Custom** selects your own
  (below). Every applicable consumer resolves this one selection, so their
  ramps cannot drift apart.
  Persists in the link and scene file, and the row simply hides again under a
  color mode with no ramp (By Transform, By Position, Uniform Cyan), holding
  your choice for the next time one is active.
- **Custom** — the ramp editor, which opens under whichever palette select
  you set to **Custom**. The gradient is a ramp of colors (256 when authored
  here; an imported `.flame` palette keeps its own count), and you edit it
  with operations rather than by placing stops:
  - The **strip** shows every entry as its own band. Press on it to pick an
    entry, drag to pick a range; that fills **From** / **To**.
  - **Start from** replaces the ramp with a named palette, sampled at full
    resolution.
  - **Blend** chooses how colors read between entries: **Step** takes the
    nearest entry (flam3's `palette_mode="step"`, and how every gradient here
    always rendered), **Linear** blends neighbours (flam3's
    `palette_mode="linear"`, which most Electric Sheep genomes use).
  - **Hue**, **Saturation**, **Brightness** and **Offset** shift the whole
    ramp. A drag previews live, applies on release, then the slider returns
    to zero for the next adjustment. Offset rotates the ramp, wrapping.
    Each has an exact-amount box: a typed amount applies once (+180 flips
    the hue), Arrow keys adjust live, and the box returns to zero too.
  - **From** / **To** with two colors and **Fill range** blends that range
    from the first color to the second (From = To edits a single entry).
    **Reverse** runs the gradient the other way.
  - Paste an Apophysis hex palette or a flam3 `<color index rgb>` list and
    press **Load pasted**.
  - **Sample an image** loads a picture and samples a path across it,
    left to right along the middle at first; drag across the picture to draw
    another path.

  A document saved before the ramp editor carries an 8-stop gradient. It
  still renders exactly as before; the editor names it, and the first edit
  turns it into a 256-color ramp. Nothing turns a ramp back into stops.
  A scene has exactly ONE shared primary custom gradient, and all six selects
  offering it edit that same one: **Color ramp palette** in Points and Solid,
  Flame's **Palette**, Solid's **Orbit palette → Palette**, **Palette** in
  Surface **Scene color**, and **Backdrop flame palette** for the generated
  Flame background in **Atmosphere**. The renderer rules above
  still apply: the same shared Custom edit may be live, staged, or
  re-accumulating rather than acquiring a different cost from the editor copy
  used to make it. Each editor says this directly:
  every non-Balloon palette set to Custom uses that ramp. Balloon's Custom
  gradient is explicitly Balloon-only and never changes this shared primary
  gradient. A look authored in one render is therefore one select away in the
  others. The first
  select to reach **Custom** seeds the ramp by sampling the palette it just
  replaced, so Custom always opens as a tweakable copy of what was on screen
  rather than a blank ramp; it then survives switching back to a named palette,
  and persists in the link and scene file, so an authored gradient is never
  lost. Their legacy-valued choices opt out of gradients altogether: **Color
  ramp palette** uses the original hand-tuned ramp, Flame's palette and
  **Backdrop flame palette** use a flat per-map hue, while choosing an ordinary
  Solid Color Mode instead of **Orbit palette** uses the shared authored mode
  colors.
  Surface's palette
  has no Classic option — it only appears for the color sources that need a
  gradient, and its **By Transform** source is a sibling choice in **Color
  source** above it.

- **Axis Colors** — appears in Points or Solid when the active flat **Color
  Mode** or non-flat **4D Color**
  is **By Position**: three pickers naming the color each axis contributes, blended by
  the point's normalized X/Y/Z (so a point near the far X corner reads mostly
  as the X color, one in the middle as the mix). **Reset** restores the classic
  X→red, Y→green, Z→blue mapping, which is also the default. A dark-gray floor
  keeps the near corner of the bounds from fading to black, and colors sharing
  a channel deliberately wash toward their sum near the far corner rather than
  being renormalized. The live cloud, the panel legend's swatches, and the
  Solid render all read the same three colors in either dimension. Points
  updates live; Classic Flame and Solid paths may consume the saved colors.
  The colors travel in the link and scene file.
- **Color Contrast** — visible in Points, or in mode-driven Solid, for the
  active flat or 4D Height/Radius/Position color modes; a
  log-scale gamma on the normalized coordinate. Left (<1) spreads detail in
  the dense low end, right (>1) in the high end, center = linear. Its stored
  value also shapes a Surface Height/Radius source in either dimension.
- **Depth Style** — in Points' **Depth** section, how the cloud conveys depth:
  Depth Fade (default), Aerial
  Haze, Glow + Bloom, Depth of Field, or Eye-Dome Lighting. The backdrop color
  itself is a separate choice — see **Background**, below; Aerial Haze only
  picks the fog treatment now. Non-flat Points supports Glow + Bloom and Depth
  of Field through its dedicated additive 4D material. Aerial Haze is disabled
  there because colored fog would be added once per translucent W layer, and
  Eye-Dome Lighting is disabled because one depth sample cannot represent the
  stacked projection. The separate non-flat **Depth fade** toggle remains
  available with any supported style.
- **Glow Brightness** — appears only while **Depth Style** is **Glow +
  Bloom**: a 0.1×–3× manual multiplier on top of that style's automatic
  exposure, which already dims dense clouds and lifts sparse ones so additive
  points don't blow out to white. Reach for it when the automatic choice reads
  too hot or too dim for a particular scene — 1.00× (the default) leaves the
  automatic exposure alone. Applies live in both dimensions, with no
  regenerate, and persists in the link and scene file.
- **Balloon** (shared Scene / Look section) — one canonical editor remains in
  the same accordion position across Points, Flame, Solid, Surface, and 3D/4D
  changes. **Balloon palette** can be selected — including editing its one
  Custom stop list — before the echo is turned on; **Balloon size**,
  **Inflate**, and **Tint** appear only once it is on. Active Points and Solid
  changes are live. Flame on/off and active edits restart/re-accumulate because
  the echo color is baked into its histogram. Surface on/off and active palette
  changes re-enter the render, while size and tint remain live. Dormant palette
  authoring changes only the document. Escape-time/Mandelbulb Surface
  sessions and a Solid whose centre-density probe fails keep authored values
  but disable the editor beside an accessible reason until an eligible session
  returns.

  **Balloon echo** is a second copy of the point cloud,
  sphere-inverted through a balloon centered on the attractor, enclosing the
  whole scene: the fractal you're orbiting sits inside a cave whose wall is
  itself, turned inside out. Every renderer uses the same balloon, so the
  echo keeps its shape and size as you switch between them. The **Balloon size** slider and **Inflate**
  button appear once the echo is on. **Balloon size** is the balloon's
  radius in multiples of the attractor's own extent — at 1.00× it just
  touches the shape, the default 1.60× rests past it (the enclosing-cave
  pose), and small values crumple the echo into a dense ball at the center;
  sweeping the slider plays the whole inversion continuously, the copies
  exchanging sides as it passes through the shape. **Inflate** replays that
  as an animation — from a crumpled 0.05× ball out to the 1.60× rest pose
  over about nine seconds (turning the echo on first if it was off; under
  reduced motion it lands on the rest pose immediately), and grabbing the
  slider mid-sweep stops the animation where it is. The sweep itself
  is session-only view motion — never an undo step — but the toggle and the
  size are scene content: they persist in the link and scene file. The
  ◆ Solid render samples its one density texture at both the ordinary and
  inverted query, while the ◈ Surface render traces the same balloon as real
  geometry with the fractal's shadows on the cave wall (see their sections
  above — one balloon across every renderer). Echo points fade out as the
  inversion throws them far away — the same horizon the Solid and Surface
  marches cap at, so the renderers agree on where the balloon ends — and the whole thing is a
  re-projection of the cloud already on screen, applied live with no
  regenerate. In a 4D view, each source point takes the same rotor,
  w-ramp and soft-slice path as the main cloud, then its displayed 3D
  projection is inverted. This project-then-invert order makes the cave an
  echo of exactly what is on screen; the full rotation-invariant 4D enclosing
  ball keeps its normalized size stable while the view tumbles. The 4D
  ◆ Solid and ◈ Surface renders follow the matching rule one mode over:
  slice first, then invert the marched 3D query. Solid freezes that slice in
  its voxel grid, but keeps the inversion ball at the 4D origin with the full
  pre-slice cloud radius, so scrubbing the slice never resizes the shell.

- **Background** — the two-stop gradient every render shows behind
  the attractor: **Dark** (the original ground, and the default), **Haze**
  (the cooler, lighter atmosphere Aerial Haze used to force before this
  control existed), **Auto**, which derives a darkened gradient
  from the active render's own palette — the flame/solid/surface palette
  while that render is showing, the color-ramp palette in the Points
  explorer, and in Glass whichever of those two its **Color source** draws on
  — so the backdrop always harmonizes with the fractal and follows
  palette edits, gradient-editor drags, and render-mode switches live
  (palettes with no gradient, like Classic, keep the Dark ground; the
  derived stops are clamped dark enough that the attractor keeps contrast),
  **Flame backdrop**, a dark, defocused one-million-sample flame of the same
  system
  projected through the current view, with its own **Backdrop flame palette**
  (Spectrum by default, or any preset/Custom gradient),
  or **Custom**, which reveals **Top**/**Bottom** color pickers for an
  authored gradient (landing on Custom from Auto seeds the pickers with the
  derived stops you were just looking at). While auto-orbit or 4D tumble is
  running, the Flame image follows at a bounded cadence: each off-thread
  render must finish, then rests briefly before snapshotting the latest pose,
  so continuous motion cannot starve the worker's debounce or turn it into a
  per-frame job. One backdrop for the whole app —
  Points, Flame, Solid, and Surface all show it, and so does Glass in the
  scene's own surroundings (its studio has a sky of its own, and the controls
  rest there); Save PNG / video
  captures render exactly what's on screen. Depth Fade and Aerial Haze's fog
  also tints toward it, so switching the backdrop re-tints the fog to match
  (the **Fog** and **Tint** controls below set how thick that atmosphere is
  and shift what it fades toward). The presentation floor's grey ties to the
  same palette while Auto or a delivered Flame echo is the backdrop — see
  **Floor**, above.
  Persists in the link and scene file — Auto persists as the choice, not as
  baked colors, and Flame persists its own palette but not generated image
  bytes, so a shared link keeps tracking its scene and view; a link saved
  before this control existed still renders exactly as it always did — Haze
  if its Depth Style was Aerial, Dark otherwise.
- **Gradient shape** — the backdrop's gradient shape, orthogonal to
  **Background** above: **Vertical** (the default — the original top-to-
  bottom ramp) or **Radial**, a soft vignette centered behind the
  attractor, darkened corners fading toward a lighter glow at the middle.
  Every gradient **Background** choice — Dark, Haze, Auto, or Custom — can be
  either shape, since on all four the derived/authored top stop is the darker one
  and the bottom stop the lighter one, which is exactly what a vignette
  needs; nothing about **Background** itself changes when you switch
  shapes. Reaches the same renders **Background** does (Points, Flame,
  Solid, Surface, and every capture), stays circular as the window resizes
  or an export scales up, and persists in the link and scene file — absent
  (every link saved before this control existed) means Vertical.
- **Fog** — the depth fog's density, 0×–2.50×: how much atmosphere
  sits between you and the shape. 1.00× (the default) is exactly the fixed
  fog the app always had — links and scene files saved before the control
  existed render unchanged — and the slider scales the fog's distance unit
  around that: higher packs the fog tighter around the camera into a thicker
  haze, lower stretches it thin, and 0 turns the renderers' depth fog off
  outright. The Points Balloon's separate safety fade never disappears: it
  stops stretching below 0.15× because it also bounds the sphere inversion's
  otherwise infinite far field. One
  slider reaches every render with depth to convey — the explorer's
  fog-bearing depth styles (Depth Fade and Aerial Haze), the ◆ Solid render
  (which grew true depth fog with this control, so solids read a touch
  hazier than they once did), every ◈ Surface tracer (the 4D slice
  included), ◇ Glass with **This scene’s own** surroundings, where it lies on the
  floor and over the glass, and the balloon echo's fade horizon above. Glass's
  studio has its own sky and no fog. The ✺ Flame render
  is a 2D exposure with no depth to fog, and the 4D projection's **Depth
  fade** option is a brightness fade rather than fog, so those main render
  paths stay untouched. When Balloon is on in Points, **Fog** remains live
  for that echo's horizon even under a non-fog depth style or a 4D projection;
  the adjacent scope note makes that partial effect explicit. There is
  deliberately no separate falloff slider: the point
  cloud's fog is a linear near/far band while the solid and surface fogs
  are exponential in the shape's own scale, so no single falloff number
  could mean the same thing across them — density alone covers the useful
  thin-to-thick range. The authored slider stays visible in every renderer:
  it applies live for the consumers above, and otherwise disables beside a
  reason while retaining its saved value. It never restarts a renderer and
  persists in the link and scene file.
- **Tint** — the color half of the atmosphere pair: what the fog
  fades things toward. Fog normally fades toward a color derived from the
  **Background**, which is what keeps fogged geometry looking
  veiled by what's actually behind it; the tint pulls that derived target
  toward your chosen color by the strength percentage — 0% (the default)
  leaves the derivation alone, 100% fades fully to the tint, so a red tint
  at depth reads as warm murk no matter the backdrop. Because the tint
  applies _after_ the backdrop derivation, editing **Background** keeps a
  tinted atmosphere meaningful rather than silently overriding it. It
  reaches the same renders as **Fog** above, minus the two brightness fades
  that have no color to shift (the balloon echo's horizon and the 4D
  projection's Depth fade dim points rather than blend them). It therefore
  disables even when Balloon alone keeps **Fog** density live, with the same
  adjacent scope note explaining the difference. Like density, it remains
  visible with its saved value in a non-consuming renderer and is live and
  persisted where consumed. A different knob from ◈ Surface's
  **Environment** slider above in both axis and target: **Tint**
  retargets what depth _fog_ blends toward, by distance; **Environment**
  tints the _light_ itself, by shading normal — the two compose
  additively, so both pushed hard together is worth a by-eye check.
- **Auto-update on change** — regenerate the cloud on every edit vs. on demand.
  **This session**; it never becomes authored scene content.
- **Capture size** — in the **Capture** section, the resolution **Save PNG**
  renders at, as a multiple of the screen: **1× (screen)**, **2×**, or **4×
  (print)**. It is a real re-render at that size, not an upscale — the Solid
  and Surface renders re-trace, and changing it while a Flame is up restarts
  that render so it accumulates at the new size and its grain matches the
  output — and a **Save PNG** pressed right after that restart waits for
  the fresh accumulation rather than capturing the explorer.
  Large sizes get clamped: the long side never exceeds 8192px, the
  device's own texture limit can cut it further, and a live flame is capped
  again by its accumulation memory. A Surface render on the WebGPU tracer
  is not clamped by GPU memory, though: a big export traces in horizontal
  bands sized to what the device can hold and assembles them, so 4× is a
  matter of waiting (the modal's percentage counts the bands) rather than
  of what fits. While a video recording is rolling, Save
  PNG is pinned to 1× whatever this says — resizing the shared canvas
  mid-stream would break the capture. The visible timing note summarizes the
  split before the control: the next Points, Solid, or Surface capture reads
  the choice, while changing it during an active Flame restarts accumulation.
  Capture size is **This session** and is not carried to another device with
  the scene.
- **Save PNG** — download the current frame as a PNG. The image is the bare
  render (fractal and backdrop) without the panel, help box, or vignette, so it
  captures whatever depth style and color mode are active. On screen the
  picture moves aside for an open panel; the PNG has it in the middle of the
  frame either way. The PNG is
  always the finished render of whatever mode you're in, never a
  stand-in caught from the explorer mid-startup. In the ✺ Flame render
  that means it waits for the accumulation to finish converging,
  disclosing progress and a **Cancel** in its own modal — a flame that
  has already converged still saves instantly, with no modal ever
  showing. **Cancel** abandons the export and saves nothing; the
  accumulation itself carries on, so pressing **Save PNG** again later
  picks up where the render has got to.
- **🎞 Record motion** — a frame-exact clip of the active Flame, Solid or
  Surface render's own automatic motion: the 4D tumble in a 4D session, the
  auto-orbit turntable in a flat one. Unlike **● Record video**, whose
  timing is whatever the machine delivers, every frame here is fully
  converged at its own pose before it is encoded — slower machines just
  take longer, never choppier. **Clip length** (2–60 s) and **Clip rate**
  (1–60 fps) are session-only knobs; **Capture size** sizes every frame,
  so a 2× or 4× clip renders at that multiple — and costs that many more
  pixels per frame. The clip has the picture in the middle of the frame, so
  with the panel open it moves there, partly behind the panel, and back when
  the clip is done. While rolling the button shows the progress and a
  second click ends the run early; the partial clip still saves. A hand on
  the scene, a mode switch, or a window resize stops it the same way.
  Points mode has no render session to record and refuses. A flat Solid
  clip is the cheapest there is — its world-space volume just repaints at
  each camera pose — while a 4D Solid's tumble bakes every pose into its
  density volume, so each frame pays one full voxel rebuild (watch the
  render row converge per frame); the same per-frame re-render cost the
  Flame tumble clip has always carried, cancellable frame by frame.
- **● Record video** — records the canvas as you drive it: orbit, drag sliders,
  run a Drift or a timeline, and press the button again to finish. It records
  what the screen shows, so close the panel first to have the picture in the
  middle. While
  rolling it becomes **■ Stop** with the elapsed time, and it stops itself at
  the 2:00 cap. The clip downloads as MP4 where the browser can encode it and
  WebM otherwise, with its duration metadata patched in so players scrub it
  properly. For an authored clip that is frame-exact rather than realtime, use
  **Timeline → ⏺ Export clip** instead.
- **⤓ Save scene file** — download the current scene as a small JSON
  file: the same document bytes as 🔗 Copy link (camera and non-flat FourDPose
  framing included),
  wrapped in a file envelope instead of a URL, for keeping scenes where a
  link doesn't fit — archives, email attachments, version control. Load one
  back with **⬆ Import file** (see **Share**) or by dropping it anywhere
  on the page. A scene with local OBJ meshes uses the version-2 bundle and
  packages each canonical source once; an asset-free scene keeps the original
  version-1 envelope.
- **Final-transform lens** — the _(warps the whole cloud)_ checkbox in the
  **Transforms** section turns on a **final transform**: one more affine +
  variation map applied to every point as it is plotted, bending the whole
  attractor at once (the fractal-flame _final xform_;
  see [architecture.md](architecture.md#final-transform)). It appears as a
  **✦ Final Transform** row under **Select to edit** with the usual
  position/rotation/scale/shear/variation sliders — but no selection weight, which
  is meaningless for a map applied to every point. Untick to remove it.
  For **Swirl**, open **Variations → Swirl → Radius**. The slider and exact
  number field adjust the bend while compensating the output size; **Fit for
  Surface** brings an oversized swirl to Surface's supported radius of **0.5**.
  This works in both 3D and 4D. Radius is calculated from the fractal and the
  final transform's Scale and Position, which remain available for individual
  adjustments. Swirl's weight alone only resizes the result. If another active
  variation is blended with Swirl, or the fractal has no supported enclosing
  bound, Radius stays disabled with an adjacent reason. Radius edits follow the
  Transforms section's timing notice and travel through undo and shared links.
- **Symmetry · 4D** — kaleidoscope replication of the whole attractor. This is
  the shortest route from a flat system into 4D without replacing it: set
  **Order** to 2-fold or more, then choose **XW (4D)**, **YW (4D)** or
  **ZW (4D)**, or raise **Twist (4D)** above 0.
  **Order** draws every chaos-game point up to 12 times (1 = off), the
  copies rotated evenly in the chosen **Plane** — any of the six coordinate
  planes. XY / XZ / YZ turn in ordinary 3-space; picking XW / YW /
  ZW turns the copies through the fourth axis, which by itself makes the
  system 4D and hands the view to **View**'s tumbling projection.
  **Twist** adds the second angle of a 4D double rotation: copy `k` also
  turns `k · twist` sectors in the plane's orthogonal complement, so 0 is a
  simple rotation, any nonzero value is 4D the same way a w-plane is, and 1
  and order−1 are the left/right isoclinic cases. Only `order` distinct
  twists exist, so the value caps itself at order−1 — as you drag, and
  equally when a shared link carries a larger number (the link decoder
  applies the same cap the order itself gets). If
  order × transform count would exceed the 256-transform budget, the persistent
  document status above the accordion names the reduced order that actually
  renders in every mode. The
  whole setting persists in the link, and every render mode — Points,
  Flame, Solid, Surface — renders the same kaleidoscope. The one **Symmetry**
  editor remains reachable while any of those four renderers is inspected.
  In Points, an edit regenerates immediately when **Auto-update on change** is
  on (otherwise use **Regenerate Points**). An active Flame or Solid render
  restarts its accumulation immediately for an edit that stays in the same
  dimension. If an edit switches the system between 3D and 4D, return to
  Points, regenerate, then re-enter the renderer so its fixed dimensional
  snapshot can change. In Surface, the edit applies on the next entry, while
  the Surface button and its adjacent eligibility explanation update
  immediately if the new order, plane, or twist changes what the tracer can
  render.
- **Space tiling** — repeated space authored as shared Scene / Look state and
  rendered by every mode. Turn it on, then use **Tiling kind** to choose
  either arm:

  - **Reflection group** folds space into one fixed fundamental chamber and
    repeats that chamber's fractal piece. Its arm-specific row offers **A3 ·
    tetrahedral**, **B3 · octahedral**, or **H3 · icosahedral** for a flat
    system, and **A4 · pentatope**, **B4 · 16-cell**, or **F4 · 24-cell** for
    a genuinely 4D system.
  - **Mirrored lattice** repeats the piece across x and z, plus w in 4D,
    while leaving y vertical, across a bounded presentation window that
    fades to the backdrop. Its **Cell scale** runs from 1.25× to 4× in
    0.05 steps and defaults to 1.5×. Smaller cells pack more mirrored copies
    into the view and can read as dense or noisy; larger cells show fewer
    repetitions and approach a sparse, single-cell view.

  **Optional content clip** is shared by both arms and only trims the repeated
  piece; it never replaces or reshapes the chamber. **None** therefore means
  “use the whole piece,” not “turn tiling off.” The picker offers only the
  analytic **Cog**, **Orbit Ring**, and **Peace sign** shapes. An imported clip
  outside those offered choices remains intact as **Authored clip** instead of
  being rewritten; an authored clip containing a mesh is preserved but every
  renderer refuses it with an adjacent reason until tiling supports mesh
  clips.

  When every part of a clip is unposed, each render session fits it to the
  current folded content for that session, so an origin-centred catalog shape
  visibly intersects the piece. This automatic pose changes only the session's
  resolved copy and never mutates the document. If any clip part has an
  authored offset, rotation, or scale, the whole authored composition is used
  untouched instead. The fit is derived again on each entry, including after
  a morph or randomization.

  Every render mode draws the tiled object; no mode falls back to the
  untiled attractor while a valid block is authored. Each discloses its own
  edit timing beside the controls:

  - **Points** follows the Auto-update / **Regenerate Points** contract and
    reports its fill verdict — `complete`, `underfilled`, or `empty` — beside
    the point count, so a valid clip that admits nothing reads as an
    intentionally empty result, never an error.
  - **Flame** restarts its accumulation from the same source seed and frozen
    view (CPU or WebGPU alike); the panel shows Preparing/Applying until the
    replacement lands. The generated Flame backdrop re-renders with every
    tiling edit, even while Points' Auto-update is off.
  - **3D Solid** applies edits live: the canonical density volume is
    untouched and the material re-folds every query per frame, so an edit
    only recompiles the material.
  - **4D Solid** bakes bounded pre-projection images into its density, so a
    tiling edit replaces the worker and restarts accumulation from the entry
    seed. Because that volume spans the same lattice presentation window the
    other renderers draw, each mirrored copy resolves coarser there than in
    Points, Flame or Surface (measured 19.2 voxels per copy diameter at the
    default 192³ grid against the untiled volume's 205); the panel note
    discloses this.
  - **Surface** restarts on tiling kind, group, or clip edits without
    resetting its inspection view, and applies lattice cell scale live per
    frame.

  Kaleidoscope **Symmetry** combines with either tiling kind in 3D and 4D.
  It shapes the source fractal before tiling selects and repeats the content;
  changing Order can therefore change what appears inside each tile. Each
  renderer keeps the edit timing disclosed by its Symmetry controls.

  **Balloon echo** combines with finite reflections: tile first, then slice or
  project in 4D, then invert the displayed set. The shared certified origin
  ball keeps its size stable through view edits. Infinite lattice Balloon
  remains unavailable because the repeated set has no finite enclosing ball;
  the kind selector stays usable to choose finite reflections.

  Refusals are scoped and named adjacent to the editor: a finite group with
  the wrong dimension, a clip containing a mesh, lattice Balloon echo, a
  4D slab under Surface's tiling arm, and forward escape-time or Mandelbulb
  content in the point-family renderers (their clouds and volumes are reset
  debris, not samples of the tiled set — Surface's own tiled escape-time and
  Mandelbulb estimators do render them). Valid empty content is reported as
  such — zero Points geometry, a transparent Flame histogram, a dark composed
  backdrop, a zero-density Solid, or Surface's own empty-set notice — and is
  never replaced by the untiled attractor. Tiled 4D uses the zero-thickness
  W slice; slab thickness is unavailable while tiled. The empty-space grid
  stays off for the unbounded lattice.

  The Systems menu includes five tiling showcases: **Tiled Octahedron · B3**
  (3D), **Tiled Pentatope · A4** and **Tiled 24-Cell · F4** (both genuinely
  4D), plus the landscape presets **Mirrored Lattice** (Sierpinski
  Tetrahedron) and **Mirrored Lattice 4D** (Pentatope). A preset is a whole
  document replacement: those five install their tiling arm, while every
  preset without a tiling entry clears any previous tiling block.

- **Depth lift** — pops a flat (for example imported `.flame`) system into 3D
  and 4D without changing its straight-on image. **Relief (z)** moves every
  plotted point along z by its flam3 color coordinate, so the palette's
  bands become layers; **4D sheets (w)** moves each point along w by the map
  that produced it, splitting the fractal into one copy per map and making
  the scene 4D. Both sliders run −3 to 3 world units with exact-value
  fields; both at 0 removes the block. Points updates immediately; Flame and
  Solid restart after editing stops, and a change that crosses between 3D
  and 4D regenerates. Glass grows a new skin for a scene that it draws from
  points. Surface traces the estimator rather than plotted points, and Glass
  does so for a formula, so the section is disabled there with its reason and
  keeps its values. The lift rides
  scene files and shared links; a `.flame` export drops it with a warning.
  **Inflate (z)** and **Inflate 4D (w)** (−1.57 to 1.57 radians) are
  different: they tilt each map's output out of the plane, folding the
  fractal into a genuinely 3D (or 4D) object, so they change the
  straight-on image too. A nonzero **Inflate 4D** makes the scene 4D.
- **Hybrid schedule** — builds a finite arrangement of one attractor from a
  second transform list: choose a preset or saved scene under **System B**,
  or press **Use current system as B**, then set **Depth** from 1 to 5. Each
  plotted point from the current system A is passed through that many
  independently selected B maps and only then through the final-transform
  lens. B is stored affine-only — position, rotation, scale, shear and
  selection weight; its variations, 4D block, chaos rows and material/color
  fields are deliberately stripped. Depth 0 or **None** removes the entire
  block and restores the classic path without extra random draws. The block
  persists in scene files and shared links; because it stores a snapshot of
  B rather than a live source reference, a reloaded picker says **System B
  (N maps)** instead of claiming it still follows the preset or saved scene
  it came from. The document status above the accordion describes the active
  post-word and remains readable while any renderer is being inspected.
  Source selection applies immediately because it edits persistent Schedule
  state; the snapshot button is the separate explicit route for the current
  system. This differs from Xaos Add's configured, fallible construction
  action and from a preset's whole-system replacement.

  Points, Flame and Solid apply the finite post-word directly. Surface
  renders the same object by reversing it: the first `k` global descent
  levels use only B's affine inverse maps with symmetry disabled, then the
  ordinary A inverse maps and A's authored symmetry take over. The final
  lens remains outside those levels. Surface accepts an expanding B map — B
  is finite, so it has no contraction requirement — but still requires every
  B map that selection can reach to be invertible (and flat for the 3D
  tracer). A weighted B ignores zero-probability maps; the all-zero-weight
  fallback is the point engine's uniform path and therefore includes every
  B map. An inverse-analysis refusal is terminal for a scheduled Surface
  document: it never falls through to an A-only escape renderer and silently
  drops the composition.

  The one editor stays available in every renderer. Source/snapshot choices
  settle as one edit; Depth updates the document and Points cache while it is
  dragged, then settles once on release. Flat, Balloon-off Flame and Solid
  restart with their active seed. A 4D or Balloon accumulation stages the
  schedule for next entry because its bounds come from Points. Surface
  re-enters with the inspection camera preserved, or exits to Points with the
  analyzer's refusal.

  **Sponge of Ferns** is the shipped showcase: A is Barnsley's fern and B is
  a spread Menger sponge at depth 2. Barnsley's canonical stem has exactly
  zero x scale and cannot be inverted, so this composition alone widens that
  stem to `0.001`; the standalone Barnsley preset remains exact. The widened
  stem is still about 160:1 anisotropic, so Surface reports the showcase as
  degraded and marches at its conservative step-scale floor; point modes do
  not need that approximation for the standalone fern.

- **View** — one stable View / Device home follows the current dimension.
  **Continuous zoom** is **Saved view** framing. Once ordinary dolly reaches
  radius 1, further wheel, pinch, or keyboard zoom narrows the lens while the
  camera stays on the same side of its orbit target. Its live readout reports
  magnification and the current renderer's detail contract: **Surface**
  re-traces at the new scale, lowers its full-detail hit floor, and raises its
  contraction-aware descent/iteration depth up to a bounded 256-step work
  cap; **Points** and **Solid** honestly magnify their existing point sample or
  voxel grid. The lens stops at 0.02° (about 3,300× beyond the ordinary 60°
  view) before adjacent pixel rays approach the numeric precision of the
  current GPU paths, and the readout/toast names that limit. **Reset view**
  restores the ordinary lens and fits the current attractor; unchecking the
  mode exits it. Flame freezes the camera, so a fresh Continuous zoom cannot
  start there, while an already-active mode remains reachable to exit.

  In **Surface** and **Solid**, **Show light markers** draws the lights over
  the render: the placed Key and Rim lights in Surface, otherwise the sun
  marker for the ordinary light (Solid always uses its own Light Angle and
  Height). It is off unless you choose it, is remembered in **This browser**,
  and stays out of saved PNGs, thumbnails and video clips.

  **Automatic motion** is one **This browser** preference and one checkbox:
  it drives the 3D camera turntable for a flat system and the 4D XY+ZW rotor
  tumble for a non-flat one. The associated note states both mechanisms, so a
  choice made in either dimension is never a hidden change to another control.
  **A view that came with a link stands still** when the page opens, in every
  renderer, and Flame renders exactly that view. The motion waits, and the note
  says so, until you move the view, press Space or use the checkbox. Your
  preference stays as it was, and a visit without a link starts turning at once.
  The 4D tumble deliberately replaces automatic camera orbit: rotating hidden
  planes reveals the extra axis, while spinning only the already-projected 3D
  result would add motion without exposing more of the 4D structure. Manual
  camera orbit remains available in both dimensions.
  **Orbit speed** and **Tumble speed** remain distinct contextual controls and
  are each **This session** only.

  In a flat view, automatic motion slowly circles the camera around the cloud — one revolution
  every ~52 s at 1× — pausing while any canvas drag is in progress and
  resuming when you let go, and **Orbit speed** scales its rate from 0.1× to
  3×. Motion starts on by default
  (paused when the OS asks for reduced motion, until an explicit opt-in) and
  resets to that preference only when the system flips from non-flat to flat
  or a whole new flat system replaces it — never on a later edit, so a paused
  or re-sped orbit survives ordinary parameter tweaks and undoing them. The
  camera angle itself is **Saved view** framing: it is captured with links,
  scene files, Collection entries and Timeline keyframes, without turning camera
  motion into undoable scene edits.

  The flat turntable also stays live in **Solid**: its world-space voxel
  accumulation is independent of the inspection camera. **Surface** keeps the
  View section and manual camera live but parks continuous automatic motion so
  its progressive render can settle, with the reason shown beside the retained
  preference. A flat **Flame** freezes the camera and hides View. A non-flat
  Flame retains View for manual rotor/slice edits, parks automatic tumble, and
  restarts its accumulation once after the edit settles.

  Once the current system is _non-flat_ (see
  [architecture.md](architecture.md#the-4d-extension)): the point cloud
  becomes an orthographic projection of a slow double rotation (XY+ZW),
  colored per the **4D Color** select, spelled out right in the
  panel: three diverging palettes on the rotated 4th coordinate — **W Depth
  (blue / orange)** (the default), purple / green, or cyan / magenta, cool
  toward −w and warm toward +w — or five colors attached to the fractal:
  **By Transform**, **By Height**, **By 4D Radius**, **By Position**, and
  **Uniform Cyan**. The coordinate modes share the same ramp, Contrast, and
  Axis Colors described above. Every choice still dims toward gray as |w| →
  0 so the fourth dimension stays legible; the legend
  keys whichever choice is active, and — unlike the automatic-motion settings
  below — the choice is authored scene content. Rendered either way
  with additive translucency so the w-layers a projection folds together
  stay _visible_ and sum toward white where they cross. Load any entry in the
  Presets dropdown's **4D** group to see one immediately — **Pentatope
  Gasket**, **16-Cell Flake**, **Duoprism (3×3)**, **Tesseract Dust**,
  **24-Cell Flake**, **Double-Rotation Spiral**, or **Hyperfern** (Barnsley's
  fern curling through w instead of z); with **Show guides** on, the polytope
  presets tumble their own wireframe (5-cell, 16-cell, duoprism, tesseract,
  24-cell edges) through the same rotation. It stays through a small edit, an
  Undo, a reload and a link, and goes once a lens, a kaleidoscope, a tiling, a
  schedule or a depth lift gives the cloud another form. The group is keyed to
  where its
  systems _live_ — outside the `w = 0` hyperplane — rather than to how they
  render, so it is not an IFS-attractor group by definition: a 4D
  escape-time chain, which ◈ Surface marches as the **W slice** of an
  escape-time set rather than as an attractor (see **◈ Surface** above),
  belongs to it just as much. To keep the current system, the visible
  **Symmetry · 4D** route above is the quickest entry; for precise per-map
  authorship, every
  transform's (and the final lens's) editor ends with a collapsed **4D**
  group, with **Position W**, **Scale W** (tracks the map's live mean 3D
  contraction with an "(auto)" marker until set explicitly), and the
  **Rotation XW/YW/ZW** and **Shear XW/YW/ZW** planes editable exactly like
  the 3D sliders, then the same four as **Post … W** rows for the post-affine's
  own w-plane terms (Post Scale W reads 1 while unset, the post's identity) —
  zero every field in the group and the system drops back to
  the 3D path live. **Auto-tumble (XY+ZW)** pauses/resumes the rotation
  (starting paused when the OS asks for reduced motion, though the
  Shift-drag/Shift-wheel gestures above always work regardless) and **Tumble
  speed** scales its rate from 0.1× to 3×. **W slice** carves a soft Gaussian
  cross-section out of the cloud (the rest stays as ghost context), its
  position slider sweeping along w — each position is a genuinely different
  3D fractal. That's the point cloud's picture specifically: a Surface
  session keeps the same slider live but positions a hard,
  zero-thickness cross-section instead — the tracer marches exactly that w,
  with no ghost context and no soft window around it. The slider lands on
  the same physical hyperplane in both views, normalized to
  the cloud's rotated-w support at the current rotation rather than a raw
  world-w value. **Slice thickness** (Surface sessions only) gives
  that razor-thin cut some depth: at 0 — where it starts — the render is
  the pure cross-section described above, everything exactly at one w;
  raise it and the tracer instead renders everything lying within that much
  of the slice plane on either side, all of it projected down into the same
  3D view. Thin-to-medium settings are where the interesting shapes live —
  a hair of thickness thickens a wispy cross-section into something solid
  and reveals how the structure leans through w, while the top of the range
  (0.5 = half the shape's w-extent to each side, so the whole thing when
  centered) piles so much of the object into one image that the detail
  fills in. It is not free: a thicker slab is more surface for the marcher
  to find, so expect the preview and the full-detail pass to take longer as
  you widen it. Some sessions refuse the slab outright, and there the slider
  stays visible but sits disabled at 0 rather than showing a thickness the
  tracer would ignore: a
  `spherefold` or `mandelbox` branch bends a segment into an arc, so the
  thickened query would no longer be a safe bound (box-fold-only systems keep
  it), and a 4D escape-time chain (see **◈ Surface**) has no branches to
  enumerate at all, so its forward orbit cannot thread a segment in the first
  place. **Slice-relative color** (shown while the slice is on
  and a W-Depth palette is active) recenters the diverging ramp on the slice
  window: inside the slice everything sits near one w, so the faithful
  whole-cloud ramp renders a slice at 0 almost entirely in the palette's
  dim-gray notch — this option spreads the full palette across the visible
  cross-section instead (±2 slice-widths; ghost context beyond that clamps
  to the side colors), changing color only, never the slice's opacity
  window, and carries into the flame/solid renders of that view. **Depth
  fade (dim far points)** attenuates each
  point's contribution with _camera_ distance — the one 3D depth style whose
  mechanism survives the additive blending (fade-to-black is attenuation;
  fading toward a haze color would sum across the stacked w-layers and blow
  out), restoring the camera-z cue the projection otherwise lacks. It is off
  by default because brightness already encodes |w| (dim gray = near our
  3-space), and earns its keep in stills — Save PNG, paused video — where
  motion parallax can't disambiguate depth; unlike the automatic-motion
  settings it is authored scene content, exactly like **4D
  Color**. The camera orbits the projection as usual, and Points / Point
  Size / Regenerate / guides / Save PNG stay live, as do the transform list
  and every transform's editor — and so does the render-mode switch: Flame,
  Solid, and Surface all render a non-flat system on their own 4D paths
  (their own 4D accumulators for Flame and Solid, their own 4D tracer for
  Surface; the Surface button still gates on distance-estimator eligibility
  exactly as it does for a flat system, see **◈ Surface** above). Flame and
  Solid retain the spatial view they start from as the worker's current
  endpoint, but the View section stays visible for manual rotor and W-slice
  edits. Automatic tumble parks so accumulation can converge. Pointer and
  slice-slider gestures update the explorer's live FourDView while moving, then
  send one settled endpoint and restart the active worker on release;
  Shift-wheel and rotor/slice key bursts do the same once after 150 ms of
  quiet. The worker retains its entry geometry, center, and support across that
  restart. Flame still refuses ordinary camera/transform motion; Solid's camera
  remains live because its voxel volume is world-space. Each renderer shows
  its own **Scene color** section; Solid follows the Points selector pattern
  locally, with one additional Orbit palette choice, without exposing the
  Points section.
  Surface
  instead keeps the rotor and W slice live per
  frame, so the Shift-drag / Shift-wheel gestures above still steer it and
  the **W slice** position slider stays live and shown unconditionally,
  since the tracer marches a cross-section every frame regardless of any
  toggle — joined there by **Slice thickness**, which is that tracer's
  control alone and appears nowhere else. Ambient auto-tumble is deliberately
  parked: continuous motion would invalidate every frame, hold the progressive
  renderer in preview, and prevent it from settling. Its **Auto-tumble
  speed** row hides while Surface is open; the one Automatic motion preference
  stays visible with an associated in-panel note explaining why it is parked
  and that the choice takes effect again on return to Points.
  The **W slice** on/off checkbox hides
  anyway — there's no off state left for it to mean — and so does
  **Slice-relative color**, since the tracer has no w-ramp palette for it to
  remap. The dormant flat **Color Mode** remains visible-disabled while **4D
  Color** is active, and its stored value returns unchanged when the system
  becomes flat. The active 4D Height/Radius/Position choices expose the same
  ramp, Color Contrast, and Axis Colors as their flat counterparts. **Depth
  Style** remains editable: Glow/Bloom and Depth of Field are live in 4D,
  while its Aerial Haze and Eye-Dome Lighting options are disabled beside the
  accessible additive-layer/single-depth reasons above. Glow Brightness is
  live in both dimensions. A non-flat Surface using **Height** or **Radius**
  independently keeps its shared ramp and Color Contrast live.
  **Symmetry** stays put: the 4D chaos game runs its own
  kaleidoscope stage, so Order, Plane, and Twist keep editing the live
  projection — and the current Flame/Solid worker endpoints and live Surface
  tracer render the same kaleidoscope (see **Symmetry** above). The
  live 4D view object stays outside AppState, so motion and slice gestures do
  not create undo steps or schedule a save on every frame. Its rotor and slice
  fields are nevertheless **Saved view** framing: a FourDPose snapshot travels
  with links, scene files, Collection entries and Timeline keyframes, then is
  restored on load. Auto-tumble on/off is the shared **This browser** motion
  preference, while Tumble speed is **This session** only. A pose-less fresh
  view resets when the system flips from flat to non-flat, or a preset /
  Surprise Me replaces it; a loaded Saved view restores its pose over that
  baseline. A later parameter edit never resets it, so an in-progress
  tumble/slice survives ordinary tweaks and undoing them. See
  [4d-exploration.md](4d-exploration.md) for the design.

### ◇ Glass

Glass grows a smooth skin around the fractal's points in 3D and 4D. It
requires WebGPU and works with 54 map-based presets, including Barnsley
Fern, Swirl, and Julia Set. The Glass button explains when a scene requires
Surface or a map exceeds the generator's variation capacity.

- **Look** offers Clear, Colored, and Sealed. Colored tints the coating
  with the scene colors. **Color strength** appears for Colored and starts
  at 70%. Sealed shows the matte fractal, in the scene colors, through a
  clear coating.
- **Scene color** decides those colors. Map scenes offer By Transform (each
  map's Color Index, the default), By Height and By Radius, with the same
  ramp palette and Color Contrast as Points and Solid, and Surface's
  Palette (orbit trap), Orbit rings and Orbit sheets, which color each point
  by the orbit that reached it and share Surface's Palette (and, for the
  trap, Color speed). Formula scenes show
  Surface's Scene color section and share its source and palette; Color
  speed is hidden because Glass does not use it, and Shape trap is
  available only for escape-time chains and Mandelbulbs. Clear has no color,
  so the controls are disabled. Exact sphere-inversion Glass is always
  Clear. The legend shows the colors in use and hides for Clear.
- **Escape chain twist** and **Shape trap** work on escape-time chains and
  Mandelbulbs, and **Depth lift** on scenes made of points, as described for
  Surface and Points above.
- **Thickness** starts at 8% of the fitted radius, or 9% for Sealed. **Smoothness** starts at
  45%. At 100%, the blur has a standard deviation of one tenth of the fitted radius.
- **Surroundings** starts with a checkered studio floor and sky. **This
  scene’s own** uses the authored backdrop with its **Fog** and **Tint**, the
  light of the **Lighting** section and the scene's one floor, which
  the **Floor** section after Glass's own edits: the same floor Solid and
  Surface show. With the studio, those controls stay visible but disabled
  beside the reason, and changing the look never changes either choice.
  Exact sphere-inversion Glass always uses the scene's floor, and turning it
  on or off restarts that glass.
- Drag, pan, or zoom to inspect the coating. In 4D, use Shift-drag to turn,
  or enable **One-finger drag turns in 4D** in View on touch. The W slider
  cuts through the coating at the same plane as Surface. Glass has its own
  thickness in all four dimensions.
- **Depth of Field** in the **Depth** section keeps one place sharp, the one that
  **Pick focus** and a click on the picture choose: on the glass, or on the floor.
  It works in the studio as well.
- **Refinement** in the **Quality** section sets how finely a picture at rest is
  drawn: 16, 32, 64 (the usual), 128 or 256 samples per pixel. More take longer
  and leave less grain in the glass. The picture shows while it refines, and Save
  PNG uses the same number. Without **Quick previews** the last picture stays until
  the view stands still. Exact sphere-inversion Glass has Surface's
  **Antialiasing** there instead.
- Sealed adds detail around the visible fractal after a close-up settles.
  The Glass section shows a notice when zoom passes its 8× detail limit.
- Automatic motion pauses in Glass so the view can refine after a move.
  Balloon and Space tiling are unavailable in Glass. Tiled systems draw one
  copy.
- **Save PNG** renders the selected capture size. Copy Link and scene files
  save the Glass settings. Timeline keyframes and Collection entries also
  remember the mode. Timeline transitions between Glass keyframes play in
  Points and enter Glass on arrival.

## Sharing & persistence

The scene — transforms, the optional final transform, point count and size,
color mode, depth style, backdrop and atmosphere (fog, balloon, and floor
included), and guide visibility — plus its optional **Saved view** camera or 4D
rotor/slice framing is encoded into the page URL (`#v1=…`) and mirrored to
`localStorage`: a moment after you edit, and a moment after the view has come to
rest where you, or a newly chosen scene, moved it. Automatic motion alone writes
nothing. Explicit saves capture the view as it looks at that moment. So:

- **Copy the address bar to share a fractal.** Opening that link recreates the
  exact system, in the view you last gave it, which stands still until somebody
  moves it. A pasted link takes priority over any locally saved scene.
- **Let a link open in the renderer you are using.** 🔗 Copy link does that when
  you tick **Link opens in …** below it (see **Share** above).
- **Paste a link into a tab that already shows a scene.** The new scene and its
  view arrive without a reload, one Undo away from what was there, in Points or
  in the renderer the link asks for. Back and Forward return to each scene as it
  was left, in the renderer it was left in. An address that names no scene
  changes nothing, and a damaged link says so.
- **Reloads restore your last scene** even without a link, from `localStorage`.
  A page that a link opened in a renderer opens there again until you choose
  another.
- **Keep more than one with the Collection.** ★ Save to collection stores any
  number of systems in a persistent gallery; reload one from ▦ Gallery — the
  multi-slot counterpart to this single autosaved scene (see **Collection**
  above). 🔗 Copy link (in **Share**) copies a fresh link for the current
  scene, not the (debounced) address bar.
- **Take scenes off this device with files**. ⤓ Save scene file
  exports the current scene as JSON; ⬇ Back up collection backs up the whole
  gallery; ⬇ Back up timeline backs up the authored animation
  timeline, playback seed included. ⬆ Import file (or dropping a file onto
  the page) loads a scene file, merges a collection backup, or restores a
  timeline — all the localStorage stores above are trapped in one browser
  profile, and these files are how a library survives clearing site data or
  moving devices.

Camera angle and 4D rotor/slice framing travel as **Saved view**, while
selection and panel state stay local UI state. Render mode, Auto-update, Morph
Detail, Adaptive resolution, Capture size and motion speed are **This session**;
Quick previews, Show light markers, **Link opens in …** and the shared
auto-motion choice are **This browser**. Neither lifetime rides in the shared
scene. A renderer can travel beside it: Collection and Timeline tag their
entries with one so those workflows can re-enter it, and a link asks for one
when its sender wants that. See
`src/app/persist.ts` (the codec rejects malformed links rather than throwing).
