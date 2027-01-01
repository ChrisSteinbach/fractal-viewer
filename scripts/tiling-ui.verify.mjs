#!/usr/bin/env node
/**
 * Space-tiling AUTHORING, PRESET, POINTS, AND FLAME gate. This drives the production
 * app through the same panel controls and preset menu a person uses; it does
 * not construct a tiling block by editing the document hash.
 *
 * The five showcase presets are loaded FROM `#presetSelect`. Each must write
 * its authored finite group (B3, A4, F4) or mirrored-lattice scale (3D/4D),
 * enter Surface unaided through its
 * saved renderer hint, reach the requested completed rendering stage, draw a
 * non-backdrop share in a real canvas screenshot, and retain the group in the
 * persisted `#v1=` document. The gate then clears ONLY the tiling block through
 * its live checkbox, renders the same transforms at the preserved camera, and
 * requires a structural scene-region difference. That paired negative control
 * proves each showcase is visibly tiled rather than merely drawn with a dead
 * persisted block. At the default stage (8) the app's own settled
 * latch must hold; stages 1..7 are explicit quicker diagnostic runs that stop
 * only after that many full-detail antialiasing passes have completed. On a
 * real X11 display the natural production routing is also gated: the flat B3
 * showcase uses WebGL and the two genuinely 4D showcases use compute. The
 * SwiftShader run reports its engine but does not turn adapter availability
 * into a routing verdict.
 *
 * A same-page replacement walks finite -> lattice -> finite -> ordinary and
 * requires each arm to replace, rather than merge with, the prior block. The
 * authoring leg then proves the panel contract independently of the presets:
 *
 * - Space enables the finite block, ArrowDown changes the chamber group, and
 *   ArrowDown in the independent clip picker adds a bundled analytic content
 *   clip without changing that chamber;
 * - every checkbox/select has an unclipped 44x44 CSS-pixel activation target;
 *   the exact lattice numeric companion is keyboard-driven here while the
 *   phone-sized 44px/touch contract stays owned by the numeric-control gate;
 * - Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z restore the exact group-only and
 *   group-plus-clip tiling objects, and the app's own copied share link keeps
 *   the latter object exactly; the lattice copied link then re-enters Surface,
 *   exposes progress, settles, and draws on its natural production route;
 * - the kind selector replaces finite with lattice while retaining only the
 *   shared clip, ArrowRight edits the exact lattice cell scale, and the return
 *   to finite clears the lattice discriminator/scale;
 * - 3D lattice and 4D finite Points fixtures create and reply through the real
 *   cloud Worker, survive an app-copied link, land an active `complete`
 *   result, draw foreground, and differ from a same-view disabled result;
 * - the 3D Points fixture covers Auto-update-off/manual regeneration and a
 *   rapid superseding edit: the older reply must stay labeled stale and the
 *   final reply must match the latest authored tiling; the 4D fixture changes
 *   tumble/slice view state and pixels without posting another cloud request;
 * - 3D lattice and 4D finite Flame fixtures start a real worker from an
 *   app-copied document, run the active GPU tiling kernel (accepting a clearly
 *   disclosed software adapter), finish and draw, differ from the same-seed
 *   Off render, and keep only the latest of a rapid pair of 3D edits; the 4D
 *   fixture changes its settled rotor/slice in the same worker;
 * - 3D Solid applies tiling in its live material, while 4D Solid replaces
 *   the worker for authored tiling edits and bakes raw images into density
 *   before projection;
 * - Balloon leaves the authored checkbox available as a clear route while
 *   disabling dependent details with an adjacent reason; order>1 Symmetry
 *   keeps both tiling detail controls editable.
 *
 * Screenshots are read only after Playwright captures the canvas. The live
 * WebGL canvas is never read outside its renderer's animation frame. Overlay
 * elements are hidden before capture, and the downsampled image is compared
 * with its own four corners to estimate non-backdrop coverage.
 *
 * This gate deliberately does NOT compare the five presets with each other,
 * certify the fold algebra (the CPU/kernel tests and renderer gates own that),
 * force a costly near-empty/underfilled Points carrier (the deterministic
 * point-tiling, worker and UI tests own those terminal states), exercise
 * imported/custom clips, or test phone layout (the panel must be open at a
 * viewport wider than the 640px breakpoint).
 *
 * MEASURED 2026-08-31 on verified Mesa Intel Iris Xe, settled 8/8 at 800x640:
 * B3 routed WebGL and drew/differed from untiled by 40.22%/6.62%; A4 compute
 * 40.18%/5.23%; F4 compute 38.99%/8.39%; lattice-3D WebGL 46.85%/13.23%;
 * lattice-4D compute 37.42%/0.29% (its fixture-specific floor is 0.20%). All
 * five exposed progress before settling. Exact finite/lattice replacement,
 * the 2.4 numeric edit, both finite and lattice app-copied links, and the
 * lattice copied link's WebGL progress/settle/draw at 46.85% all passed. So
 * did three lattice-authored untiled-mode notices (the then-current
 * Points/Flame/Solid contract), Balloon/Symmetry dormancy, explicit clear
 * routes, and three malformed-block fallbacks, without page or console errors.
 *
 * MEASURED 2026-09-01 on SwiftShader with `--scope=points --settle=120000`:
 * both real cloud-Worker fixtures passed without page, console or app errors.
 * Mirrored Lattice completed in 11.0s; copied-link restore, Auto-update-off,
 * manual stale reply, rapid latest-wins reply and terminal static-Off labeling
 * all passed, and its tiled/untiled frames differed by 11.85%. Tiled Pentatope
 * completed in 14.5s; its copied link restored, all eight focused-canvas rotor
 * keys were accepted, persisted p/q and slice true/0.35 changed while Worker
 * requests/replies stayed 2->2, and its tiled/untiled frames differed by
 * 15.27% (rotor-only/view frame differences were 14.54%/13.37%).
 *
 * PRE-LIFT BASELINE MEASURED 2026-09-01 on SwiftShader with
 * `--scope=flame --settle=120000`: both 1M/1x CPU fixtures finished without
 * page, console or app errors.
 * Mirrored Lattice completed in 41.1s; the copied link restored, the worker
 * reported CPU as intentional, the retired rapid edit produced no terminal or
 * active relabel, the seed survived both the latest edit and Off, and the
 * tiled/Off frames differed by 27.75%. Tiled Pentatope completed in 35.3s;
 * the copied link restored, all eight rotor keys plus slice true/0.35 produced
 * three view commands and another terminal frame in the original worker, and
 * the posed tiled/Off frames differed by 48.41% (the view changed 21.72%).
 *
 * POST-LIFT MEASURED 2026-09-01 on verified Mesa Intel Iris Xe with
 * `--scope=flame --settle=120000`: both fixtures selected the active WebGPU
 * backend (`intel gen-12lp`) without page, console or app errors. Mirrored
 * Lattice completed in 6.6s, survived a rapid latest-wins edit, and differed
 * from the same-seed Off frame by 27.65%. Tiled Pentatope completed in 8.3s,
 * kept rotor/slice edits in the original Worker, and differed from Off by
 * 42.46% (the posed 4D view changed 19.69%).
 *
 * BACKDROP LIFT MEASURED 2026-09-01 (`--scope=backdrop --settle=120000`):
 * each fixture freezes the displayed Points cloud (Auto-update off) so a
 * tiling edit re-renders ONLY the generated backdrop between captures —
 * the frame difference is the backdrop's and nothing else's. On SwiftShader
 * the Mirrored Lattice backdrop drew 70.96% coverage and its untiled round
 * differed by 40.82%; Tiled Pentatope drew 50.52% and differed by 32.45%.
 * On verified Mesa Intel Iris Xe: 72.26% / 44.01% and 51.80% / 30.66%.
 * Both rounds in both engines ran the fixed backdrop seed (0x5f3759df)
 * through the CPU accumulator with the exact authored tiling block then
 * none, the cloud stayed frozen at 2->2 requests, and no page, console or
 * app error appeared. This is the pixel evidence the lift's acceptance
 * criteria demanded: the backdrop the pane shows is the tiled one, and a
 * tiling edit invalidates it even with Points' Auto-update off.
 *
 * SOLID LIFT MEASURED 2026-09-01 (`--scope=solid --settle=240000`): each
 * fixture drives the REAL 128³/1M voxel session to a converged budget,
 * captures the tiled frame, clears the tiling checkbox, and captures again —
 * the tiling edit is material-only (the voxel worker probe stays 1->1) and
 * the frame difference is the tiled geometry's and nothing else's. On
 * SwiftShader the Mirrored Lattice solid drew 43.93% and its untiled round
 * differed by 11.01%; Tiled Octahedron drew 47.99% and differed by 24.63%.
 * Both rounds disclosed "Active in Solid" on entry and the Off consumer list
 * after clearing, with no page, console or app error.
 *
 * SOLID4 LIFT MEASURED 2026-09-01 (`--scope=solid4 --settle=240000`): each
 * fixture enters 4D Solid on a REAL voxel worker whose start payload carries
 * the authored tiling and whose converged grid reports the hierarchy
 * present; an authored tiling edit (A4 -> B4, lattice scale 1.6 -> 1.7)
 * REPLACES the worker from the same seed (prior worker terminated true,
 * worker count +1) while settled rotor/slice endpoints stay inside the
 * replacement worker (three setFourDView commands, zero extra starts, the
 * last command's viewRevision equal to the terminal grid's); clearing the
 * checkbox replaces the worker once more, still on the entry seed, and the
 * same-seed tiled/Off frames differ structurally. On verified Mesa Intel
 * Iris Xe: Pentatope completed in 5.6s, drew 45.12%, its posed view frame
 * differed 27.54% and its untiled round 18.53%; Mirrored Lattice 4D
 * completed in 6.7s, drew 55.14%, view difference 99.99%, untiled round
 * 35.50%. On SwiftShader: 14.3s/43.14%/28.86%/19.50% and
 * 17.7s/54.09%/99.97%/35.47%. The 3D scope on the same build keeps its
 * material-only contract (worker 1->1; Iris diffs 11.11%/24.69%), the
 * intended contrast. Both solid scopes disclose the entry dimension
 * ("Active in 3D/4D Solid") and clear to the Off consumer list, with no
 * page, console or app error. Two harness corrections were made while
 * landing this leg: the view leg waits for the terminal grid of the LAST
 * view command's viewRevision — the worker may legitimately post an older
 * endpoint's converged grid in the same delivery window the newer command
 * is recorded in, and the app's revision guard drops it (probe sequence
 * alone ranked that stale reply first); and the 3D leg's note regex moved
 * to the dimension-explicit "Active in 3D Solid" this lift discloses.
 *
 * MATRIX SCOPE (`--scope=matrix`): the finite-group and extrema browser matrix,
 * Points renderer only. Six finite groups authored through the panel (A3, B3,
 * H3 on octahedron; A4, B4, F4 on pentatope), lattice scale extrema (3D 1.25,
 * 4D 4.0), and analytic clip leg (finite A3 with gear clip). Each leg asserts
 * document matches, worker round, non-backdrop coverage, structural difference
 * from disabled tiling (or from no-clip), and no errors. Includes cloud-worker
 * crash sub-leg testing the synchronous fallback contract.
 *
 * EXPORT SCOPE (`--scope=export`): Save-PNG readiness + tiled export
 * classification through the app's OWN export flow (what a person clicks),
 * one fixture per renderer, each leg an independent openApp context:
 * Points: preset `mirroredLattice`. Solid: preset `tiledOctahedron`.
 * Flame: preset `tiledPentatope`. Each leg loads preset, awaits tiled
 * completion, saves PNG at default export size (1x) to a completed download,
 * clears tiling through the live checkbox, saves PNG again, screenshots differ
 * ≥ args.diff, tiled export's non-backdrop coverage ≥ args.draw, no errors.
 *
 * FLAME-CPU SCOPE (`--scope=flame-cpu`): the Flame GPU→CPU ladder's terminal
 * arm with tiling, REAL browser with WebGPU disabled via launch flags.
 * One fixture: preset `mirroredLattice`, same flow as runFlamePresetLeg minus
 * GPU-specific asserts. Awaits CPU backend (`backend: "cpu"`), accumulation
 * completes, note Active, structural diff vs Off ≥ args.diff, tail error checks.
 *
 * QUALIFICATION MEASURED 2026-09-02 (`--scope=matrix`): all ten legs passed on
 * SwiftShader and on verified Mesa Intel Iris Xe. Same-viewport tiled/untiled
 * structural differences at the shared 1% floor — Iris: A3 5.97%, B3 6.07%,
 * H3 7.45%, A4 13.38%, B4 13.75%, F4 13.26%, lattice 1.25 (3D) 12.68%,
 * lattice 4.0 (4D) 11.06%, a3+gear-clip vs a3 2.21%; SwiftShader ran the same
 * rows at 7.5-16.5% (clip 2.17-2.21%). Every leg authored its tiling through
 * the live panel on an identical untiled base (`octahedron` 3D, `pentatope`
 * 4D), landed an exact worker request and an "Active in Points · complete"
 * note, and drew non-backdrop. The crash-fallback leg crashed the real cloud
 * worker through the proxy's error-event hook and the generator's PERMANENT
 * synchronous fallback re-rendered the same tiled object on the main thread
 * with worker requests 4->4 (broken mode posts none), draw 41.92% Iris /
 * 38.05% SwiftShader, and only the app's own expected fallback console
 * disclosure. (The panel cannot author a guaranteed-empty clip — clips are
 * content-fitted — so the empty/underfilled terminal states stay owned by
 * the deterministic point-tiling, worker and UI tests, as the header note
 * above records.)
 *
 * QUALIFICATION MEASURED 2026-09-02 (`--scope=export`): all three Save-PNG
 * legs passed on both engines through the app's own export flow at the
 * default 1x export size — Points mirroredLattice 5.62% Iris / 10.39%
 * SwiftShader, Solid tiledOctahedron 24.97% / 24.21%, Flame tiledPentatope
 * 20.01% / 20.76% between each leg's tiled and untiled downloads; every
 * download completed (readiness held through Solid's converged grid and
 * Flame's 1M budget) with coverage 36.4-41.8% and no page or console errors.
 *
 * QUALIFICATION MEASURED 2026-09-02 (`--scope=flame-cpu`): with WebGPU
 * disabled by launch flags on BOTH SwiftShader and the real Iris display the
 * worker reported `backend: "cpu"` for the tiled 1M/1x accumulation, the
 * terminal frame landed with the Active note, and the same-seed Off frame
 * differed by 32.35% Iris / 31.92% SwiftShader — the GPU→CPU ladder's
 * terminal arm carries the tiling plan intact.
 *
 * AUTHORING REQUALIFIED 2026-09-08 with `--scope=authoring --mode=x11::0`
 * on verified AMD Radeon RX 7900 XTX (Mesa 25.2.8): all 31 assertions passed.
 * Order>1 Symmetry kept tiling active and its details editable; clearing
 * tiling retained Symmetry. Keyboard, undo/redo, copied-link, exact numeric
 * edit and Balloon clear/recovery checks passed. The copied lattice link
 * re-entered WebGL Surface, settled and drew 46.78%, with no page or console
 * errors. This scope runs only `runAuthoringLeg`.
 *
 * Usage (build + `npm run preview` first):
 *   node scripts/tiling-ui.verify.mjs
 *   node scripts/tiling-ui.verify.mjs --mode=x11::0
 *   node scripts/tiling-ui.verify.mjs --stage=1
 *   node scripts/tiling-ui.verify.mjs --scope=authoring
 *   node scripts/tiling-ui.verify.mjs --scope=points
 *   node scripts/tiling-ui.verify.mjs --scope=flame
 *   node scripts/tiling-ui.verify.mjs --scope=backdrop
 *   node scripts/tiling-ui.verify.mjs --scope=solid
 *   node scripts/tiling-ui.verify.mjs --scope=matrix
 *   node scripts/tiling-ui.verify.mjs --scope=export
 *   node scripts/tiling-ui.verify.mjs --scope=flame-cpu
 *
 * Options:
 *   --url=URL        app origin (default https://localhost:4173)
 *   --mode=MODE      sw (default) or x11:<display>
 *   --scope=SCOPE    all (default), authoring, points, flame, backdrop, solid,
 *                    solid4, matrix, export, or flame-cpu
 *                    authoring runs only the authoring-control assertions
 *   --viewport=WxH   viewport, width must be >=641 (default 800x640)
 *   --settle=MS      per-preset Surface/Points/Flame target budget (default 300000)
 *   --stage=N        completed-pass target, 8 = settled latch (default 8)
 *   --dwell=MS       settled-latch hold time at stage 8 (default 1500)
 *   --draw=FRACTION  minimum non-backdrop screenshot share (default 0.005)
 *   --diff=FRACTION  minimum tiled/untiled structural difference (default 0.01)
 *   --outdir=PATH    PNG directory (default .playwright-mcp/tiling-ui)
 *
 * Exit 0 = every assertion in the selected scope passed.
 * Exit 1 = a scene/UI verdict failed.
 * Exit 2 = a CHECKING-side failure (bad arguments, browser/navigation/image
 *          decode, app boot, or missing instrumentation/control); rerun after
 *          correcting the checking environment.
 */

import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { chromium } from "./lib/browser.mjs";
import { guardFreshDist } from "./lib/dist-freshness.mjs";
import {
  runAuthoringLeg,
  runClearLeakLeg,
  runMalformedDecodeLeg,
} from "./lib/tiling-ui-authoring.mjs";
import { runBackdropPresetLeg } from "./lib/tiling-ui-backdrop.mjs";
import { runExportPresetLeg } from "./lib/tiling-ui-export.mjs";
import {
  runFlameCpuPresetLeg,
  runFlamePresetLeg,
} from "./lib/tiling-ui-flame.mjs";
import { runMatrixLeg } from "./lib/tiling-ui-matrix.mjs";
import { runPointsPresetLeg } from "./lib/tiling-ui-points.mjs";
import {
  runSolid4PresetLeg,
  runSolidPresetLeg,
} from "./lib/tiling-ui-solid.mjs";
import {
  CheckingError,
  SETTLE_SAMPLES,
  exact,
} from "./lib/tiling-ui-support.mjs";
import { runPresetLeg } from "./lib/tiling-ui-surface.mjs";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));

const DEFAULT_OUT_DIR = path.resolve(
  SCRIPT_DIR,
  "..",
  ".playwright-mcp",
  "tiling-ui",
);

const PRESETS = [
  {
    key: "tiledOctahedron",
    label: "Tiled Octahedron",
    tiling: { group: "b3" },
    x11Engine: "webgl",
  },
  {
    key: "tiledPentatope",
    label: "Tiled Pentatope",
    tiling: { group: "a4" },
    x11Engine: "compute",
  },
  {
    key: "tiledTwentyFourCell",
    label: "Tiled 24-Cell",
    tiling: { group: "f4" },
    x11Engine: "compute",
  },
  {
    key: "mirroredLattice",
    label: "Mirrored Lattice",
    tiling: { kind: "lattice", cellScale: 1.6 },
    x11Engine: "webgl",
  },
  {
    key: "mirroredLattice4",
    label: "Mirrored Lattice 4D",
    tiling: { kind: "lattice", cellScale: 1.6 },
    x11Engine: "compute",
    // The 4D fixture occupies nearly the same projected carrier without the
    // lattice; its repeated cells are a smaller but still robust difference.
    minDiff: 0.002,
  },
];

// Cross the two construction arms with the two dimensions without duplicating
// the algebra matrix already owned by the point-tiling harness and unit tests.
const POINTS_PRESETS = [
  { preset: PRESETS[3], fourD: false, lifecycle: true },
  { preset: PRESETS[1], fourD: true, lifecycle: false },
];

// The complementary accumulator leg crosses both construction arms and both
// dimensions without repeating the complete preset matrix.
const FLAME_PRESETS = [
  { preset: PRESETS[3], fourD: false, lifecycle: true },
  { preset: PRESETS[1], fourD: true, lifecycle: false },
];

// The generated Flame backdrop legs: one construction arm per dimension,
// same pairing as the flame fixtures. The gate freezes the Points cloud
// (Auto-update off) so a tiling edit re-renders ONLY the backdrop between
// captures — the isolated pixel evidence the backdrop lift's acceptance
// needs, where payloads alone would not prove what the pane shows.
const BACKDROP_PRESETS = [
  { preset: PRESETS[3], fourD: false },
  { preset: PRESETS[1], fourD: true },
];

// The Sampled Solid legs: one per 3D construction arm. The leg drives the
// REAL solid session to a converged budget, captures the
// tiled frame, flips the tiling checkbox, and captures again: a tiling
// edit must be material-only (the voxel worker probe shows no replacement)
// and the frame difference is the tiled geometry's and nothing else's —
// the isolated pixel evidence the Solid lift's acceptance needs.
const SOLID_PRESETS = [
  { preset: PRESETS[3], fourD: false },
  { preset: PRESETS[0], fourD: false },
];

// The worker-baked 4D Solid legs cross the finite and mirrored-lattice arms.
// Each proves replacement-worker/same-seed tiling edits, a same-worker
// settled rotor/slice rebuild, exact hierarchy publication, and a visible
// same-seed Off negative control.
const SOLID4_PRESETS = [
  { preset: PRESETS[1], nextTiling: { group: "b4" } },
  {
    preset: PRESETS[4],
    nextTiling: { kind: "lattice", cellScale: 1.7 },
  },
];

// Finite-group and extrema browser matrix: six finite groups, lattice extrema,
// and analytic clip leg. Each leg runs in independent openApp context.
const MATRIX_PRESETS = [
  {
    key: "octahedron",
    label: "Octahedron",
    tiling: { group: "a3" },
  },
  {
    key: "octahedron",
    label: "Octahedron",
    tiling: { group: "b3" },
  },
  {
    key: "octahedron",
    label: "Octahedron",
    tiling: { group: "h3" },
  },
  {
    key: "pentatope",
    label: "Pentatope",
    tiling: { group: "a4" },
  },
  {
    key: "pentatope",
    label: "Pentatope",
    tiling: { group: "b4" },
  },
  {
    key: "pentatope",
    label: "Pentatope",
    tiling: { group: "f4" },
  },
  {
    key: "octahedron",
    label: "Octahedron",
    tiling: { kind: "lattice", cellScale: 1.25 },
    latticeExtrema: { dimension: 3, scale: 1.25 },
  },
  {
    key: "pentatope",
    label: "Pentatope",
    tiling: { kind: "lattice", cellScale: 4.0 },
    latticeExtrema: { dimension: 4, scale: 4.0 },
  },
  {
    key: "octahedron",
    label: "Octahedron",
    tiling: { group: "a3", clip: "gear" },
    analyticClip: true,
  },
  {
    // The crash-fallback leg: the cloud worker dies while the tiled cloud is
    // live and the generator's PERMANENT synchronous fallback must re-render
    // the same tiled object on the main thread. It carries no negative
    // control — broken mode posts no further worker request, so the
    // worker-round clear below could never run after it.
    key: "octahedron",
    label: "Octahedron",
    tiling: { group: "b3" },
    crashFallback: true,
  },
];

// Export scope fixtures: Points, Solid, Flame
const EXPORT_PRESETS = [
  {
    preset: PRESETS[3], // mirroredLattice
    renderer: "points",
    minDiff: 0.0, // will be measured and calibrated
  },
  {
    preset: PRESETS[0], // tiledOctahedron
    renderer: "solid",
    minDiff: 0.0,
  },
  {
    preset: PRESETS[1], // tiledPentatope
    renderer: "flame",
    minDiff: 0.0,
  },
];

// Flame CPU fixture
const FLAME_CPU_PRESETS = [
  {
    preset: PRESETS[3], // mirroredLattice
  },
];

function parseArgs(argv) {
  const args = {
    url: "https://localhost:4173",
    mode: "sw",
    scope: "all",
    viewport: "800x640",
    settle: 300_000,
    stage: SETTLE_SAMPLES,
    dwell: 1_500,
    draw: 0.005,
    diff: 0.01,
    outdir: DEFAULT_OUT_DIR,
  };
  for (const raw of argv) {
    if (!raw.startsWith("--"))
      throw new CheckingError(`unknown argument ${raw}`);
    const eq = raw.indexOf("=");
    const key = raw.slice(2, eq === -1 ? undefined : eq);
    const value = eq === -1 ? "" : raw.slice(eq + 1);
    if (!(key in args)) throw new CheckingError(`unknown flag --${key}`);
    if (["settle", "stage", "dwell", "draw", "diff"].includes(key)) {
      args[key] = Number(value);
      if (!Number.isFinite(args[key])) {
        throw new CheckingError(`--${key} wants a finite number`);
      }
    } else if (key === "url") args.url = value.replace(/\/+$/, "");
    else args[key] = value;
  }
  if (args.mode !== "sw" && !args.mode.startsWith("x11:")) {
    throw new CheckingError(
      `--mode must be sw or x11:<display> (got ${args.mode})`,
    );
  }
  if (
    ![
      "all",
      "authoring",
      "points",
      "flame",
      "backdrop",
      "solid",
      "solid4",
      "matrix",
      "export",
      "flame-cpu",
    ].includes(args.scope)
  ) {
    throw new CheckingError(
      `--scope must be all, authoring, points, flame, backdrop, solid, solid4, matrix, export, or flame-cpu (got ${args.scope})`,
    );
  }
  const viewport = /^(\d+)x(\d+)$/.exec(args.viewport);
  if (!viewport) {
    throw new CheckingError(`--viewport wants WxH (got ${args.viewport})`);
  }
  args.width = Number(viewport[1]);
  args.height = Number(viewport[2]);
  if (args.width <= 640 || args.height < 320) {
    throw new CheckingError(
      "--viewport must be at least 641px wide and 320px high",
    );
  }
  if (
    !Number.isInteger(args.stage) ||
    args.stage < 1 ||
    args.stage > SETTLE_SAMPLES
  ) {
    throw new CheckingError(`--stage must be an integer 1..${SETTLE_SAMPLES}`);
  }
  if (args.settle <= 0 || args.dwell < 0 || args.draw < 0 || args.diff < 0) {
    throw new CheckingError(
      "--settle must be positive; --dwell, --draw and --diff must be nonnegative",
    );
  }
  if (!args.url) throw new CheckingError("--url must not be empty");
  return args;
}

function launchOptions(mode) {
  const env = { ...process.env };
  const flags = [
    "--ignore-certificate-errors",
    "--ignore-gpu-blocklist",
    "--no-sandbox",
  ];
  if (mode.startsWith("x11:")) {
    env.DISPLAY = mode.slice(4);
    flags.push("--enable-unsafe-webgpu", "--enable-features=Vulkan");
    return { env, args: flags, headless: false };
  }
  delete env.DISPLAY;
  flags.push(
    "--enable-unsafe-webgpu",
    "--enable-unsafe-swiftshader",
    "--enable-features=Vulkan",
    "--use-webgpu-adapter=swiftshader",
    "--use-vulkan=swiftshader",
  );
  return { env, args: flags, headless: true };
}

function printBackdropPreset(result) {
  process.stdout.write(
    `${result.ok ? "PASS" : "FAIL"}  ${`${result.preset.label} backdrop`.padEnd(30)} ` +
      `time=${((result.elapsedMs ?? 0) / 1000).toFixed(1)}s\n`,
  );
  for (const check of result.checks) {
    process.stdout.write(
      `  ${check.ok ? "PASS" : "FAIL"}  ${check.name} — ${check.detail}\n`,
    );
  }
}

function printSolidPreset(result) {
  process.stdout.write(
    `${result.ok ? "PASS" : "FAIL"}  ${`${result.preset.label} solid`.padEnd(30)} ` +
      `time=${((result.elapsedMs ?? 0) / 1000).toFixed(1)}s\n`,
  );
  for (const check of result.checks) {
    process.stdout.write(
      `  ${check.ok ? "PASS" : "FAIL"}  ${check.name} — ${check.detail}\n`,
    );
  }
}

function printExportPreset(result) {
  process.stdout.write(
    `${result.ok ? "PASS" : "FAIL"}  ${`${result.preset.label} export`.padEnd(30)} ` +
      `time=${((result.elapsedMs ?? 0) / 1000).toFixed(1)}s\n`,
  );
  for (const check of result.checks) {
    process.stdout.write(
      `  ${check.ok ? "PASS" : "FAIL"}  ${check.name} — ${check.detail}\n`,
    );
  }
}

function printPreset(result) {
  const coverage =
    result.coverage === null || result.coverage === undefined
      ? "n/a"
      : `${(result.coverage * 100).toFixed(2)}%`;
  const backend = result.backend
    ? `${result.backend.software ? "software" : "hardware"}:${result.backend.label ?? "?"}`
    : "n/a";
  const expected = result.expectedEngine ?? "reported-only";
  const difference = result.distinctness
    ? `${(result.distinctness.fraction * 100).toFixed(2)}%/${(
        result.minDiff * 100
      ).toFixed(2)}%`
    : "n/a";
  process.stdout.write(
    `${result.ok ? "PASS" : "FAIL"}  ${result.preset.label.padEnd(20)} ` +
      `tiling=${exact(result.preset.tiling)} ` +
      `engine=${result.engine ?? "none"}/${expected} ` +
      `progress=${String(Boolean(result.progressSeen))} ` +
      `drawn=${coverage} tiled/untiled=${difference} backend=${backend} ` +
      `time=${((result.elapsedMs ?? 0) / 1000).toFixed(1)}s` +
      `${result.reason ? ` — ${result.reason}` : ""}\n`,
  );
  for (const error of result.pageErrors ?? []) {
    process.stdout.write(`  page error: ${error}\n`);
  }
  for (const error of result.consoleErrors ?? []) {
    process.stdout.write(`  console error: ${error}\n`);
  }
  if (result.errorText)
    process.stdout.write(`  app error: ${result.errorText}\n`);
}

function printPointsPreset(result) {
  process.stdout.write(
    `${result.ok ? "PASS" : "FAIL"}  ${`${result.preset.label} Points`.padEnd(27)} ` +
      `tiling=${exact(result.preset.tiling)} ` +
      `time=${((result.elapsedMs ?? 0) / 1000).toFixed(1)}s\n`,
  );
  for (const check of result.checks) {
    process.stdout.write(
      `  ${check.ok ? "PASS" : "FAIL"}  ${check.name} — ${check.detail}\n`,
    );
  }
}

function printFlamePreset(result) {
  process.stdout.write(
    `${result.ok ? "PASS" : "FAIL"}  ${`${result.preset.label} Flame`.padEnd(27)} ` +
      `tiling=${exact(result.preset.tiling)} ` +
      `time=${((result.elapsedMs ?? 0) / 1000).toFixed(1)}s\n`,
  );
  for (const check of result.checks) {
    process.stdout.write(
      `  ${check.ok ? "PASS" : "FAIL"}  ${check.name} — ${check.detail}\n`,
    );
  }
}

function printMatrixLeg(result) {
  const fixture = result.fixture;
  let label = `${fixture.label}`;
  if (fixture.tiling.kind === "lattice") {
    label += ` Lattice ${fixture.tiling.cellScale}`;
  } else if (fixture.tiling.group) {
    label += ` ${fixture.tiling.group.toUpperCase()}`;
  }
  if (fixture.analyticClip) {
    label += ` + gear clip`;
  }
  if (fixture.crashFallback) {
    label += ` (crash fallback)`;
  }
  process.stdout.write(
    `${result.ok ? "PASS" : "FAIL"}  ${label.padEnd(27)} ` +
      `time=${((result.elapsedMs ?? 0) / 1000).toFixed(1)}s\n`,
  );
  for (const check of result.checks) {
    process.stdout.write(
      `  ${check.ok ? "PASS" : "FAIL"}  ${check.name} — ${check.detail}\n`,
    );
  }
}

async function run() {
  const args = parseArgs(process.argv.slice(2));
  await guardFreshDist({ url: args.url });
  const launch = launchOptions(args.mode);
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome",
    ...launch,
  });
  let failed = false;
  try {
    process.stdout.write(
      `[tiling-ui] mode=${args.mode}, viewport=${args.width}x${args.height}, ` +
        `scope=${args.scope}, target=${args.stage === SETTLE_SAMPLES ? "settled" : `${args.stage}/${SETTLE_SAMPLES} completed passes`}\n`,
    );
    if (args.scope === "all") {
      for (const preset of PRESETS) {
        const result = await runPresetLeg(browser, args, preset);
        printPreset(result);
        if (!result.ok) failed = true;
      }
    }

    if (args.scope === "all" || args.scope === "points") {
      for (const fixture of POINTS_PRESETS) {
        const result = await runPointsPresetLeg(browser, args, fixture);
        printPointsPreset(result);
        if (!result.ok) failed = true;
      }
    }

    if (args.scope === "all" || args.scope === "flame") {
      for (const fixture of FLAME_PRESETS) {
        const result = await runFlamePresetLeg(browser, args, fixture);
        printFlamePreset(result);
        if (!result.ok) failed = true;
      }
    }

    if (args.scope === "all" || args.scope === "backdrop") {
      for (const fixture of BACKDROP_PRESETS) {
        const result = await runBackdropPresetLeg(browser, args, fixture);
        printBackdropPreset(result);
        if (!result.ok) failed = true;
      }
    }

    if (args.scope === "all" || args.scope === "solid") {
      for (const fixture of SOLID_PRESETS) {
        const result = await runSolidPresetLeg(browser, args, fixture);
        printSolidPreset(result);
        if (!result.ok) failed = true;
      }
    }

    if (args.scope === "all" || args.scope === "solid4") {
      for (const fixture of SOLID4_PRESETS) {
        const result = await runSolid4PresetLeg(browser, args, fixture);
        printSolidPreset(result);
        if (!result.ok) failed = true;
      }
    }

    if (args.scope === "all" || args.scope === "matrix") {
      for (const fixture of MATRIX_PRESETS) {
        const result = await runMatrixLeg(browser, args, fixture);
        printMatrixLeg(result);
        if (!result.ok) failed = true;
      }
    }

    if (args.scope === "all" || args.scope === "export") {
      for (const fixture of EXPORT_PRESETS) {
        const result = await runExportPresetLeg(browser, args, fixture);
        printExportPreset(result);
        if (!result.ok) failed = true;
      }
    }

    if (args.scope === "all" || args.scope === "flame-cpu") {
      for (const fixture of FLAME_CPU_PRESETS) {
        const result = await runFlameCpuPresetLeg(browser, args, fixture);
        printFlamePreset(result);
        if (!result.ok) failed = true;
      }
    }

    if (args.scope === "all") {
      const clear = await runClearLeakLeg(browser, args);
      process.stdout.write(
        `${clear.ok ? "PASS" : "FAIL"}  absent-means-clear — ${clear.reason}\n`,
      );
      if (!clear.ok) failed = true;
    }

    if (args.scope === "all" || args.scope === "authoring") {
      const authoring = await runAuthoringLeg(browser, args);
      for (const result of authoring.checks) {
        process.stdout.write(
          `${result.ok ? "PASS" : "FAIL"}  ${result.name} — ${result.detail}\n`,
        );
      }
      if (!authoring.ok) failed = true;
    }

    if (args.scope === "all") {
      const malformed = await runMalformedDecodeLeg(browser, args);
      for (const result of malformed.checks) {
        process.stdout.write(
          `${result.ok ? "PASS" : "FAIL"}  malformed ${result.name} — ${result.detail}\n`,
        );
      }
      if (!malformed.ok) failed = true;
    }
  } finally {
    await browser.close().catch(() => {});
  }
  process.exit(failed ? 1 : 0);
}

run().catch((error) => {
  const message =
    error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.stderr.write(`[tiling-ui] ${message}\n`);
  process.exit(error instanceof CheckingError ? 2 : 2);
});
