#!/usr/bin/env node
/**
 * The continuous-motion block gate: end-to-end PASS/FAIL verification, in a
 * real browser, that a timeline block of flagged Flame keyframes EXPORTS as
 * a moving, morphing flame — every frame a converged flame of the
 * interpolated system at the motion clock's pose — and that a block of
 * flagged Surface keyframes exports as ONE live Surface session swapped in
 * place every frame, in 3D AND in 4D.
 *
 * WHAT IT DRIVES, through the panel only (no app internals): two Flame
 * keyframes per dimension, both flagged with the row's ↻ toggle, the second
 * at speed 3, morph/hold 1 s each (the first keyframe's morph field is
 * disabled: it is entered by a CUT, so the gate leaves it at the 4 s
 * default), then ⏺ Export (the offline frame-exact path). 3D: Twisted Tetrahedron / spectrum -> Sierpinski / sunset, so the
 * leg blends geometry AND palette. 4D: Pentatope -> 16-cell, so the leg
 * blends lifted 4D maps of different counts under the rotor tumble.
 *
 * WHAT IT ASSERTS, on what the app handed the worker and the encoder (read
 * through pass-through hooks on Worker.postMessage, VideoEncoder.encode and
 * URL.createObjectURL — observers only, nothing can make a broken build
 * look fixed):
 *
 *   - the clip is the AUTHORED length: 3 s x 30 fps = 90 encoded frames,
 *     and the decoded file lasts 3 s. The first keyframe is entered by a
 *     CUT, so its morph (left at the 4 s default here) adds nothing, and
 *     its row's morph field is disabled; THE CUT ROW: the clip's first
 *     frame is encoded only after the flame session's start post, so no
 *     Points lead-in morph from the editor's scene is in the clip;
 *   - THE RATE ROWS: the same authored 3D timeline re-exported at 15 and
 *     at 60 fps through the Timeline section's own Clip rate is 45 / 180
 *     frames and samples over the same 3 s, and every block frame's pose
 *     equals (to 1e-6) the 30 fps export's at the same virtual time;
 *   - the export starts exactly ONE flame session (the entry keyframe's):
 *     the inside leg swaps the system in place, never re-enters the render;
 *   - every block frame carries exactly ONE setSystem — the pose rides the
 *     same restart, so the export's frame wait cannot be satisfied by a
 *     stale chunk of a separate pose restart;
 *   - one reseed value across the block (residual noise holds still);
 *   - the pose moves every frame (3D: the projection; 4D: the rotor, with
 *     the lifted maps and the orbit camera present on every commit);
 *   - THE VIEW ROWS: the second keyframe is saved zoomed out, and the
 *     camera glides from the first keyframe's saved distance to it across
 *     the leg, in 3D and 4D, landing on it;
 *   - THE STOP ROWS: live playback stopped in mid-leg leaves the worker on
 *     the arriving keyframe's system, look and saved distance;
 *   - 3D: the look passes spectrum -> blended ramp -> sunset;
 *   - 4D: the map count moves from the pentatope's 5 to the 16-cell's 8;
 *   - THE FILE PLAYS: the SPS colour description is BT.709 limited range
 *     (primaries/transfer/matrix 1/1/1, full_range 0), and the clip decodes
 *     in a <video> element to a PICTURE — frames with real luma spread,
 *     never the one flat colour a dead encoder yields;
 *   - no page errors.
 *
 * THE LIVE DIP rows hold the departing worker in its restart gap and sample
 * the canvas during a dimension change in both directions. The flame fades
 * to the bare backdrop, then the arriving flame fades in. On SwiftShader
 * the restart gap originally prevented the framebuffer copy. With the
 * retained image, the departure peaked at 242 and 249 in the two directions,
 * the backdrop at 57, and the arrival at 255 (8-bit RGB levels).
 *
 * THE PLAYABILITY ROWS exist because a clip passed every row above and
 * played as nothing. Its SPS carried transfer_characteristics 13 (sRGB,
 * copied from the canvas frame's colour space — Shotcut: "unknown (13)"),
 * and on the owner's machine every frame decoded to RGB (0, 77, 0): the
 * encoder had been fed all-zero planes. `video-encode.ts`'s header holds
 * the diagnosis; MEASURED on the pre-fix build here (SwiftShader), the SPS
 * row reads 1/13/1 full_range 1 and fails. The flat-picture row could not
 * be reproduced on SwiftShader (its encoder imported the canvas fine); it
 * is the check that would have caught the owner's clip, whose decode has
 * luma spread 0. On the fixed build, same box: SPS 1/1/1 full_range 0;
 * decoded luma spread 20 (3D) and 13 (4D); 120 samples each.
 *
 * NON-VACUITY, measured while building the feature: with the inside-leg
 * eligibility check still requiring the session's first-frame flag (which
 * every block commit clears), live playback posted a SECOND `start` and the
 * palette snapped straight to the target — exactly what the one-start and
 * blended-ramp rows fail on. The rate rows' own case, measured when they
 * were added (with the 15 fps row alone): a block clock that scales its
 * elapsed time by the export rate fails the pose row, worst |diff| 0.50,
 * and no other row. Their first cut authored a fresh timeline per rate and
 * differed by 1.13 on a correct build, hence one timeline, re-exported.
 *
 * MEASURED at introduction (SwiftShader, CPU flame backend, 1M-iteration
 * floor): 3D 120 frames in 23 s, 89 block frames at ~230 ms each; 4D 120
 * frames in 28 s, 89 block frames. The rate rows, same box: 15 fps 60
 * frames in 10 s (44 block frames compared, worst pose |diff| 1.5e-15),
 * 60 fps 240 frames in 37 s (89 compared, worst 1.5e-15).
 *
 * THE SURFACE ROWS drive three Surface keyframes per case through the
 * panel, all flagged, morph/hold 0.5 s each, each case in a browser context
 * of its own: K1 the preset as it enters Surface; K2 with Transform
 * 1's Position X moved by -0.15 and the map count changed through the
 * panel (3D removes its last map, which shrinks into a duplicate of its
 * nearest neighbour; 4D adds one, placed inward, which grows out of one), a
 * leg the block must morph IN PLACE on the set path; K3 with the balloon
 * echo turned on, a leg it must REFUSE (the balloon is the session entry's
 * choice) and play classically. They read `?surfacestate` at every encode
 * and assert:
 *
 *   - the authored length (2.5 s at 30 fps: three keyframes of a morph and
 *     a hold, less the first keyframe's morph, which is a cut), the MP4's
 *     sample count,
 *     BT.709 limited range, and a decode that is a picture at each of
 *     three sampled times, standing off its backdrop;
 *   - ONE Surface session, on the case's expected engine, holds the whole
 *     first block: the in-place leg never re-enters the render;
 *   - exactly one swap per leg frame, plus the landing swap;
 *   - the blend climbs through intermediates and lands EXACTLY on 1, on
 *     the one swap that installs the arrival document's own system;
 *   - the map count changes IN PLACE: the leg's first swap installs the
 *     departure's maps, its landing the arrival's, and every swap between
 *     the path's larger count (the duplicate the changed map grows out of
 *     or shrinks into). The classic path refuses this leg (the descent
 *     record count changes along it) and re-enters the render;
 *   - the pose moves every block frame (3D orbit theta; 4D rotor pair);
 *   - THE VIEW ROWS: K2 is saved zoomed out, and every block frame's camera
 *     distance sits between the two saved ones at exactly the blend the
 *     frame's swap sampled, landing on K2's saved distance, target and
 *     tilt. The fold cases assert the same across their entry;
 *   - the balloon leg is refused with its reason, plays classically, and
 *     the block restarts in a NEW session at its arrival.
 *
 * Its MODES: `--mode=sw` (the default) runs the Flame rows and both
 * Surface cases on headless SwiftShader, which has no WebGPU adapter, so
 * Surface traces on the WebGL arms (the 4D fragment tracer included), at
 * 160x100 in 3D and 128x80 in 4D. Full-quality balloon traces can hit the
 * 60 s capture ceiling even at 160x100 in 4D. Keep the 75-frame test
 * within budget on software. With no adapter, every stale
 * Surface door re-probes for one before entering, so this mode is where
 * the authored-length row catches an export that encodes during that
 * wait. `--mode=x11::0` (the Xwayland cookie exported, docs/gates.md)
 * runs the Surface rows alone on the shared real-driver launcher, at
 * 960x540: the routing's own engines (3D WebGL, 4D compute) and their
 * mirrors through `?surfacecompute` and `?surfacegl`, so every swap path
 * the block has is exported. The 4D WebGL mirror runs only with
 * `--unsafe-4d-webgl`: it has page-faulted this GPU (a radeonsi driver
 * defect, not pursued), and SwiftShader's 4D case covers that swap path. The Flame rows
 * are judged where they were measured, on SwiftShader. `--only=flame`,
 * `--only=surface` or `--only=fold` (the fold cases alone) narrows a run.
 *
 * MEASURED at introduction, the Surface rows, every one passing. The real
 * driver (RX 7900 XTX, radeonsi, quiet baseline certified), 960x540:
 * Surface 3D 17 s, 3D compute 27-31 s, 4D 29-31 s. The 4D WebGL mirror ran
 * clean in four of six runs (18-20 s) and page-faulted the GPU in two.
 * SwiftShader, 160x100: Surface 3D 253 s (its clip 229 s), 4D 486 s (431
 * s); the Flame rows there kept their introduction times (3D 19 s, 15 fps
 * 10 s, 60 fps 37 s, 4D 28 s). Every Surface case then: 90 frames, the block
 * from frame 15, 16 swaps over its 15 leg frames, the blend 0 -> 1 through
 * 14 intermediates, and 15 classic frames before the new session. With the
 * first keyframe a cut, the same cases are 75 frames and the block starts
 * at frame 0 (SwiftShader: Surface 3D 135 s, 4D 521 s); the leg, swap,
 * blend and classic-frame counts are unchanged.
 * NON-VACUITY, on the real driver across all four cases: deleting the
 * export guard on the block's live swap throttle (`offlineExport === null
 * &&`, so export frames wait out its 150 ms) fails the swap-count row
 * alone ("4 swaps over 15 leg frames"; that run's 4D WebGL clip also
 * decoded black, the GPU fault above); holding the swap's blend short of
 * 1 (`smoothstep(Math.min(t, 0.999))`) fails the blend and landing rows
 * alone.
 *
 * MEASURED with the set path, every row passing: K2's map-count change
 * plays IN PLACE on every engine, one session per block. The real driver,
 * quiet baseline certified: 3D 16 s and 3D compute 26 s, each retiring a
 * map (swaps install 4, then 4 between, landing on 3), and 4D 35 s,
 * growing one (5, then 6 between, landing on 6). SwiftShader: 3D 144 s
 * and 4D 540 s, the same counts. NON-VACUITY, on the real driver: with
 * the set path disabled (`surfaceBlockLegPath` returning null), every case
 * fails the session row (15 of 45 frames: the classic path refuses the
 * count change and ends the block after K1's hold), the swap, blend and
 * landing rows, and the set-path row, 15 rows in all.
 *
 * THE FOLD ROWS (`SURFACE_FOLD_CASES`) export a fold-APPEARING leg: K1 a
 * preset as it enters Surface, K2 the same maps each box-folded (boxLimit
 * 0.55), opened as a `#v1=` link. The fold changes the descent's program,
 * which no in-place swap relinks, so where compute is available the block
 * ENTERS its session once on the set path's departure end and morphs in
 * place from there. They assert the authored length (1.5 s, the entry's hold
 * encoding nothing), a decode that is a picture, the entry logged and
 * nothing re-entered, K1's hold in the block's first session, then ONE
 * entered session (compute) holding the whole leg and K2's hold, one swap
 * per leg frame plus the landing, the blend through intermediates to
 * exactly 1 on the arrival's own system, one entry counted
 * (`motionBlockEntries`) and a pose that moves on every block frame,
 * across the entry too. Without compute the leg is refused with the WebGL
 * fold tracer's reason and plays classically, the block restarting in a
 * new session.
 *
 * MEASURED at introduction, every fold row passing. The real driver (RX
 * 7900 XTX, quiet baseline certified), 960x540: 3D sierpinski 30 s, its
 * block on WebGL (15 frames) entering compute (30 frames, 16 swaps over 15
 * leg frames, the blend 0 -> 1); 3D under `?surfacegl` 42 s, refused and
 * classic (15 classic frames, then a new WebGL session); 4D swirlPentatope
 * 131 s, compute to compute, the same counts. SwiftShader, 160x100: 3D 155
 * s, refused and classic. Why WebGL refuses: the entry end's settle there
 * took 51.5 s against the folded arrival's 2.5 s, and both the real driver
 * and SwiftShader aborted that export at the 60 s capture ceiling.
 * NON-VACUITY, on the real driver: with every entry refused, the 3D and
 * the 4D case each fail the entry, first-session, entered-session,
 * entry-count, swap, blend, landing and pose rows (8 each), the block
 * holding 30 frames in its first session and 15 in the next; the WebGL
 * case passes, as it should. A first cut's pentatope
 * (K1 cover 1.22%, then 0.24%) failed the decode row: swirlPentatope's
 * slice is the larger picture.
 *
 * THE CARVE ROWS (`SURFACE_CARVE_CASES`) export a leg between two Menger
 * carves with different twists: K1 the carve preset, K2 the same document
 * with its block's rotation and offset changed (and, in 4D, its XW turn),
 * opened as a `#v1=` link and zoomed out three wheel notches. They assert the
 * authored length, a decode that is a picture, no entry and no re-entry,
 * ONE session on the expected engine holding both holds and the leg, the
 * swap, blend, landing, pose and view rows above, and THE WINDING ROWS:
 * every angle and offset the swaps install climbs from K1's to K2's through
 * values between them, read from the installed system itself
 * (`motionBlock.carve`). A keyframe is added only once the entry's camera
 * fit has come to rest: the first cut saved them mid-glide, and the two
 * saved distances were then as little as 2% apart.
 *
 * MEASURED at introduction, every carve row passing. The real driver (RX
 * 7900 XTX, quiet baseline certified), 960x540: 3D compute 34 s, 3D WebGL
 * 26 s, 4D compute 34 s. SwiftShader, 160x100: 3D WebGL 26 s. NON-VACUITY,
 * on the real driver: with the carve popping to its target instead of
 * gliding, the winding rows fail (3 in each 3D case, 4 in 4D) and no other.
 *
 * THE LIGHT ROWS (`SURFACE_LIGHT_CASES`, real driver alone: SwiftShader has
 * no WebGPU, and real light nothing else) export a leg from the ordinary
 * light to real light: K1 a preset as it enters Surface, K2 the same document
 * with Real light on, opened as a `#v1=` link. A 3D preset starts on WebGL, so
 * the leg ENTERS a compute session once and morphs in place from there; a 4D
 * one traces on compute already and swaps in the one session it has. They
 * assert the authored length, a decode that is a picture, those sessions, the
 * swap, blend, landing, pose and view rows above, and THE LIGHT ROW: K1's hold
 * is all in the ordinary light, every swap of the leg draws as much of the
 * picture in real light as its blend says, and K2's hold is all in real light.
 *
 * MEASURED at introduction, every light row passing. The real driver (RX 7900
 * XTX, quiet baseline certified), 960x540: 3D sierpinski 22 s, 4D
 * swirlPentatope 28 s. NON-VACUITY, on the real driver: with the light jumping
 * to real at the leg's second step, the light row fails in both cases, alone.
 *
 * THE DECODE, MEASURED when it was made to seek: before the origin
 * answered byte ranges, every clip's three samples were frame 0
 * (`seekable` [0, 0]; identical statistics at every time, every clip,
 * both modes). Seeking, every sample lands where asked; Flame pictures
 * cover 5.9-23.4% of the frame (SwiftShader) and Surface pictures
 * 2.3-10.7% (both modes), against 0.00% for the bare backdrop.
 * NON-VACUITY, on the real driver: a 4D fixture that removed the
 * pentatope's w apex, so that the slice misses the set, decoded at 1.17%,
 * 0.11% and 0.00% and failed the row, alone.
 *
 * THE OPENING ROW (`checkOpening`) reads the saved file's first two frames.
 * It answers a report that every Surface clip opened on a grey split frame
 * from the editor's old session. No clip did: that picture is the encoder
 * round trip's test pattern, on an encoder thrown away before the cut, and
 * the report's hook had pooled every VideoEncoder. MEASURED, every clip of
 * both modes (Surface on the RX 7900 XTX, Flame on SwiftShader, 3D and 4D):
 * frame 0 is the first keyframe, at most 0.24% of it changed by frame 1.
 * NON-VACUITY: with the pattern put in place of the clip's own frame 0, the
 * row fails.
 *
 * THE VIEW AND STOP ROWS, NON-VACUITY. On a build whose block legs start no
 * glide and whose stop commits nothing, those rows fail and no other does:
 * Flame on SwiftShader, 4 view rows (3D 3.999 -> 5.054 landing at 3.944, 4D
 * 2.342 -> 3.194 landing at 2.336, no frame between) and 2 stop rows (the
 * worker left on the leg's blended ramp); Surface on a real driver, all 5
 * view rows, off by the whole gap (0.48 to 1.24) at rest. With the glide
 * the same rows read 0.00e+0 off, frame for frame.
 *
 *   node scripts/timeline-motion-block.verify.mjs [--mode=sw|x11::0]
 *       [--only=flame|surface|fold|carve|light] [--unsafe-4d-webgl]
 *       [--url=<url> | <url>]   # default :4173
 *
 * Serve a production build first (`npm run build && npm run preview`); the
 * dev server works too. Exit 0 = every assertion held. Exit 1 = a failure.
 */
import { chromium } from "./lib/browser.mjs";
import { decodeClip as decodeClipIn } from "./lib/clip-decode.mjs";
import { guardFreshDist } from "./lib/dist-freshness.mjs";
import { launchSurfaceBrowser } from "./lib/surface-browser-runner.mjs";

let url = "https://localhost:4173";
let mode = "sw";
let only = null;
let unsafe4dWebgl = false;
for (const arg of process.argv.slice(2)) {
  if (arg.startsWith("--url=")) url = arg.slice(6);
  else if (arg.startsWith("--mode=")) mode = arg.slice(7);
  else if (arg.startsWith("--only=")) only = arg.slice(7);
  else if (arg === "--unsafe-4d-webgl") unsafe4dWebgl = true;
  else if (!arg.startsWith("--")) url = arg;
}
if (
  only !== null &&
  !["flame", "surface", "fold", "carve", "light"].includes(only)
) {
  console.error(
    `--only must be flame, surface, fold, carve or light (got ${only})`,
  );
  process.exit(2);
}
if (mode !== "sw" && !/^x11:.+/.test(mode)) {
  console.error(`--mode must be sw or x11:<display> (got ${mode})`);
  process.exit(2);
}
// The Flame rows are judged where they were measured: the headless
// SwiftShader browser's CPU flame backend. A real-driver run is for the
// Surface rows, whose engines the driver decides.
const runFlame = mode === "sw" && (only === null || only === "flame");
const runSurface = only !== "flame";
url = url.replace(/\/+$/, "");
await guardFreshDist({ url });

const log = (s) => console.log(`[timeline-motion-block] ${s}`);
let failed = 0;
const check = (cond, s) => {
  if (cond) log(`ok   ${s}`);
  else {
    failed++;
    log(`FAIL ${s}`);
  }
};

const browser = await chromium.launch({
  executablePath: chromium.executablePath(),
  headless: true,
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});

/** Each stored keyframe's saved orbit camera. */
const savedCameras = (page) =>
  page.evaluate(() =>
    JSON.parse(localStorage.getItem("fractal-viewer:timeline")).steps.map(
      (step) => {
        let b64 = step.encoded.slice(3).replace(/-/g, "+").replace(/_/g, "/");
        while (b64.length % 4) b64 += "=";
        return JSON.parse(decodeURIComponent(escape(atob(b64)))).camera;
      },
    ),
  );

/** The least the two keyframes' saved distances must differ (a ratio) for
 * a glide between them to be evidence. */
const VIEW_MIN_RATIO = 1.1;

/** Build a flagged two-keyframe block through the panel, install the
 * pass-through hooks, and export it at 30 fps. */
async function runCase(page, { first, second, secondPalette }) {
  await page.goto(`${url}/`);
  await page.evaluate(() => localStorage.removeItem("fractal-viewer:timeline"));
  await page.reload();
  await page.waitForFunction(() => document.getElementById("timelineAddBtn"));
  const authored = await page.evaluate(
    async ({ first, second, secondPalette }) => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const converge = async () => {
        const t0 = performance.now();
        while (performance.now() - t0 < 120000) {
          await wait(250);
          const text = document.getElementById("flameProgress").textContent;
          if (/\(100%\)/.test(text)) return true;
        }
        return false;
      };
      const fire = (el, type) =>
        el.dispatchEvent(new Event(type, { bubbles: true }));
      const loadPreset = async (value) => {
        const sel = document.getElementById("presetSelect");
        sel.value = value;
        fire(sel, "change");
        await wait(3000);
      };
      const floorIterations = () => {
        const s = document.getElementById("flameIterationsSlider");
        s.value = "0";
        fire(s, "input");
        fire(s, "change");
      };
      const addFlameKeyframe = async () => {
        floorIterations();
        document.getElementById("modeFlameBtn").click();
        const ok = await converge();
        document.getElementById("timelineAddBtn").click();
        await wait(500);
        return ok;
      };
      await wait(2000);
      await loadPreset(first);
      const pal = document.getElementById("flamePalette");
      pal.value = "spectrum";
      fire(pal, "change");
      const c1 = await addFlameKeyframe();
      await loadPreset(second);
      // Saved from further out, so the leg has a camera move to make.
      // Points takes the wheel; Flame freezes the camera.
      // Two wheel notches.
      for (let notch = 0; notch < 2; notch++) {
        document.querySelector("canvas[role='application']").dispatchEvent(
          new WheelEvent("wheel", {
            deltaY: 400,
            bubbles: true,
            cancelable: true,
          }),
        );
      }
      await wait(500);
      pal.value = secondPalette;
      fire(pal, "change");
      const c2 = await addFlameKeyframe();
      for (let i = 0; i < 2; i++) {
        document.querySelectorAll(".timeline-step-motion-toggle")[i].click();
        await wait(200);
      }
      const rows = () => document.querySelectorAll(".timeline-step");
      const speed = rows()[1].querySelectorAll("input[type='number']")[2];
      speed.value = "3";
      fire(speed, "change");
      await wait(200);
      // The first keyframe is a CUT: its morph field is disabled, so the
      // gate neither types into it nor needs to. It stays at the 4 s
      // default, which a build that still played it would show as a 4 s
      // lead-in in the clip.
      let cutDisabled = null;
      for (const field of [0, 1]) {
        for (let r = 0; r < 2; r++) {
          const input = rows()[r].querySelectorAll("input[type='number']")[
            field
          ];
          if (field === 0 && r === 0) {
            cutDisabled = input.disabled;
            continue;
          }
          input.value = "1";
          fire(input, "change");
          await wait(100);
        }
      }
      const flagged = Array.from(rows()).every((r) =>
        r.classList.contains("in-motion-block"),
      );

      // Pass-through observers, installed once per page load; exportClip
      // resets what they collect before each export.
      // Per encoder instance: the export's own round-trip probe encodes one
      // frame on a separate encoder first, so only the instance that
      // encoded the most frames (the clip's session) is the clip.
      window.__encodes = new Map();
      const encode = VideoEncoder.prototype.encode;
      VideoEncoder.prototype.encode = function (...a) {
        if (!window.__encodes.has(this)) window.__encodes.set(this, []);
        window.__encodes.get(this).push(window.__posts.length);
        return encode.apply(this, a);
      };
      const create = URL.createObjectURL;
      URL.createObjectURL = function (b) {
        if (b instanceof Blob && /video/.test(b.type)) {
          window.__clip = b.size;
          window.__clipBlob = b;
        }
        return create.call(this, b);
      };
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (m, ...rest) {
        if (m && (m.type === "start" || m.type === "setSystem")) {
          window.__posts.push({
            type: m.type,
            seed: m.seed,
            fourD: m.fourD !== undefined,
            maps: m.fourD ? m.fourD.transforms4.length : m.transforms?.length,
            pose: m.fourDView
              ? m.fourDView.rotor.join(",")
              : m.projection
                ? m.projection.join(",")
                : null,
            projection: m.projection ? [...m.projection] : null,
            palette: m.look
              ? typeof m.look.palette === "string"
                ? m.look.palette
                : "ramp"
              : null,
          });
        }
        return post.call(this, m, ...rest);
      };
      return { converged: c1 && c2, flagged, cutDisabled };
    },
    { first, second, secondPalette },
  );
  return {
    ...authored,
    cameras: await savedCameras(page),
    ...(await exportClip(page, 30)),
  };
}

/** THE FLAME DIP's timing: K1's hold, the refused leg and K2's hold, one
 * second each. */
const FLAME_DIP_SEGMENT_S = 1;

/**
 * Author a two-keyframe Flame block whose leg the block player must
 * refuse: the default 3D preset and the 4D pentatope in either order,
 * both converged in Flame and flagged, every morph and hold
 * FLAME_DIP_SEGMENT_S. A Flame leg that changes dimension cannot morph in
 * the live session (flame-motion-block.ts), so it DIPS THROUGH THE BACKDROP
 * (leg-dip.ts) as a refused Surface leg does. The hooks record the
 * `?surfacestate` probe's mode and veil at every encode, and count the
 * flame worker's session starts.
 */
async function authorFlameDip(page, reverse = false) {
  await page.goto(`${url}/?surfacestate`);
  await page.evaluate(() => localStorage.removeItem("fractal-viewer:timeline"));
  await page.reload();
  await page.waitForFunction(
    () =>
      document.getElementById("timelineAddBtn") &&
      typeof window.__surfaceState === "function",
  );
  const settings = { segmentS: FLAME_DIP_SEGMENT_S, reverse };
  return page.evaluate(async ({ segmentS, reverse }) => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const converge = async () => {
      const t0 = performance.now();
      while (performance.now() - t0 < 120000) {
        await wait(250);
        const text = document.getElementById("flameProgress").textContent;
        if (/\(100%\)/.test(text)) return true;
      }
      return false;
    };
    const fire = (el, type) =>
      el.dispatchEvent(new Event(type, { bubbles: true }));
    const loadPreset = async (value) => {
      const sel = document.getElementById("presetSelect");
      sel.value = value;
      fire(sel, "change");
      await wait(3000);
    };
    const addFlameKeyframe = async () => {
      const s = document.getElementById("flameIterationsSlider");
      s.value = "0";
      fire(s, "input");
      fire(s, "change");
      document.getElementById("modeFlameBtn").click();
      const ok = await converge();
      document.getElementById("timelineAddBtn").click();
      await wait(500);
      return ok;
    };
    await wait(2000);
    await loadPreset(reverse ? "pentatope" : "default");
    const c1 = await addFlameKeyframe();
    await loadPreset(reverse ? "default" : "pentatope");
    const c2 = await addFlameKeyframe();
    for (let i = 0; i < 2; i++) {
      document.querySelectorAll(".timeline-step-motion-toggle")[i].click();
      await wait(200);
    }
    const rows = () => document.querySelectorAll(".timeline-step");
    for (const field of [0, 1]) {
      for (let r = 0; r < 2; r++) {
        if (field === 0 && r === 0) continue;
        const input = rows()[r].querySelectorAll("input[type='number']")[field];
        input.value = String(segmentS);
        fire(input, "change");
        await wait(100);
      }
    }
    const flagged = Array.from(rows()).every((r) =>
      r.classList.contains("in-motion-block"),
    );
    window.__encodes = new Map();
    const encode = VideoEncoder.prototype.encode;
    VideoEncoder.prototype.encode = function (...a) {
      if (!window.__encodes.has(this)) window.__encodes.set(this, []);
      const s = window.__surfaceState();
      window.__encodes
        .get(this)
        .push({ mode: s.mode, veil: s.veil, starts: window.__starts });
      return encode.apply(this, a);
    };
    const create = URL.createObjectURL;
    URL.createObjectURL = function (b) {
      if (b instanceof Blob && /video/.test(b.type)) {
        window.__clip = b.size;
        window.__clipBlob = b;
      }
      return create.call(this, b);
    };
    window.__starts = 0;
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (m, ...rest) {
      if (m && m.type === "start") window.__starts++;
      return post.call(this, m, ...rest);
    };
    window.__infos = [];
    const info = console.info;
    console.info = function (...a) {
      window.__infos.push(String(a[0]));
      return info.apply(this, a);
    };
    return { converged: c1 && c2, flagged };
  }, settings);
}

async function runFlameDipCase(page) {
  const authored = await authorFlameDip(page);
  const clip = await exportClip(page, 30);
  const infos = await page.evaluate(() => window.__infos);
  return { ...authored, ...clip, infos };
}

/** Park replacement images from the departing worker after its motion
 * restart. The restart notification and the arrival worker run normally.
 * Read the drawing buffer in the paint task, before the browser clears it.
 */
function watchLiveFlameDip() {
  const restarting = new WeakSet();
  const post = Worker.prototype.postMessage;
  Worker.prototype.postMessage = function (message, ...args) {
    if (window.__liveFlameDip && message.type === "setSystem") {
      restarting.add(this);
    }
    return post.call(this, message, ...args);
  };
  const handler = Object.getOwnPropertyDescriptor(
    Worker.prototype,
    "onmessage",
  );
  Object.defineProperty(Worker.prototype, "onmessage", {
    ...handler,
    set(callback) {
      handler.set.call(
        this,
        callback &&
          function (event) {
            if (
              restarting.has(this) &&
              ["progress", "sharedFrame"].includes(event.data.type)
            )
              return;
            callback.call(this, event);
          },
      );
    },
  });

  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (frame) =>
    raf((time) => {
      frame(time);
      const dip = window.__liveFlameDip;
      const state = window.__surfaceState?.();
      if (!dip || !state) return;
      const { veil, mode } = state;
      let phase;
      if (veil?.still > 0.75 && veil.still < 0.98) phase = "departure";
      else if (veil?.alpha >= 0.96 && veil.still < 0.04) phase = "backdrop";
      else if (veil?.alpha > 0 && veil.alpha < 0.5) phase = "incoming";
      else if (veil === null && mode === "flame" && dip.incoming)
        phase = "arrival";
      if (!phase || dip[phase]) return;
      const gl = document
        .querySelector("canvas[tabindex]")
        ?.getContext("webgl2");
      if (!gl) return;
      const { drawingBufferWidth: width, drawingBufferHeight: height } = gl;
      const pixels = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      let peak = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        peak = Math.max(peak, pixels[i], pixels[i + 1], pixels[i + 2]);
      }
      // Other animation callbacks can run before the app paints this frame.
      if (peak > 0) dip[phase] = peak;
    });
}

async function playFlameDip(page, reverse) {
  const authored = await authorFlameDip(page, reverse);
  await page.evaluate(() => {
    // Give the live sampler time to see the fade and its midpoint even when
    // Chromium coalesces paints while opening the next renderer.
    const arrival = document.querySelectorAll(".timeline-step")[1];
    const morph = arrival.querySelector("input[type=number]");
    morph.value = "2";
    morph.dispatchEvent(new Event("change", { bubbles: true }));
    window.__liveFlameDip = {};
    document.getElementById("timelinePlayBtn").click();
  });
  await page.waitForFunction(() => window.__liveFlameDip.arrival);
  return { ...authored, ...(await page.evaluate(() => window.__liveFlameDip)) };
}

/** The rows the Flame dip's export must pass (runFlameDipCase). */
async function checkFlameDipClip(tag, r) {
  const fps = 30;
  check(
    r.converged && r.flagged,
    `${tag} both keyframes converged in Flame and show as a motion block`,
  );
  const seconds = 3 * FLAME_DIP_SEGMENT_S;
  const expected = Math.round(seconds * fps);
  check(
    r.clip !== null && r.frames.length === expected,
    `${tag} ${expected} frames encoded for the authored ${seconds} s (got ${r.frames.length}; ${r.failure ?? `${String(r.clip)} bytes`}, ${r.secs} s)`,
  );
  const refusal = r.infos.find((m) =>
    m.includes(
      "continuous-motion leg dips through the backdrop and re-enters the render",
    ),
  );
  check(
    refusal !== undefined,
    `${tag} the dimension-changing leg is refused, and says it dips (${refusal ?? r.infos.join(" | ")})`,
  );
  const f = r.frames;
  const holdFrames = Math.round(FLAME_DIP_SEGMENT_S * fps);
  const hold = f.slice(0, holdFrames);
  const legEnd = f.findIndex((s, i) => i >= holdFrames && s.veil === null);
  check(
    hold.every((s) => s.mode === "flame" && s.veil === null),
    `${tag} K1's hold is a bare Flame render (${hold.filter((s) => s.mode === "flame" && s.veil === null).length} of ${holdFrames} frames)`,
  );
  checkDip(
    tag,
    f.slice(holdFrames, legEnd < 0 ? f.length : legEnd),
    f[legEnd],
    {
      fps,
      legS: FLAME_DIP_SEGMENT_S,
      mode: "flame",
    },
  );
  const tail = legEnd < 0 ? [] : f.slice(legEnd);
  check(
    tail.length === holdFrames &&
      tail.every((s) => s.mode === "flame" && s.veil === null) &&
      tail[0].starts > hold.at(-1).starts,
    `${tag} K2's hold is a bare Flame render in a new session (${tail.length} frames, session starts ${String(hold.at(-1)?.starts)} -> ${String(tail[0]?.starts)})`,
  );
  const clip = Buffer.from(r.clipB64, "base64");
  await checkOpening(tag, clip, fps);
  const pb =
    clip.length > 0
      ? await decodeClip(clip, [
          FLAME_DIP_SEGMENT_S * 0.5,
          FLAME_DIP_SEGMENT_S * 1.5,
          FLAME_DIP_SEGMENT_S * 2.5,
        ])
      : { error: "no clip" };
  check(
    pb.error === undefined &&
      pb.frames.length === 3 &&
      pb.frames.every((fr) => fr.shown !== null) &&
      pb.frames[0].cover >= DECODE_MIN_COVER &&
      pb.frames[1].cover < DECODE_MIN_COVER &&
      pb.frames[2].cover >= DECODE_MIN_COVER,
    `${tag} the clip shows a flame, the bare backdrop at the dip's midpoint, then a flame (${JSON.stringify(pb)})`,
  );
}

/** How far in front of the camera a row-major projection*view matrix puts
 * a point: its clip-space w. At the orbit's own target, the orbit radius. */
const depthAt = (m, [x, y, z]) => m[12] * x + m[13] * y + m[14] * z + m[15];

/** Play the authored two-keyframe timeline live, stop it in mid-leg (a
 * commit wearing the leg's blended ramp), and return that commit and the
 * last one the worker was handed. */
async function stopMidLeg(page) {
  return page.evaluate(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    window.__posts = [];
    const play = document.getElementById("timelinePlayBtn");
    play.click();
    const t0 = performance.now();
    while (performance.now() - t0 < 120000) {
      await wait(20);
      const mid = window.__posts.at(-1);
      if (mid?.type !== "setSystem" || mid.palette !== "ramp") continue;
      play.click();
      await wait(1000);
      return { mid, last: window.__posts.at(-1) };
    }
    return { mid: null, last: null };
  });
}

/** Export the page's already-authored timeline at `fps`, set through the
 * Timeline section's own Clip rate slider as a user sets it, and collect
 * what the worker and the encoder were handed. */
async function exportClip(page, fps) {
  return page.evaluate(async (fps) => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    window.__posts = [];
    window.__clip = null;
    window.__clipBlob = null;
    window.__encodes.clear();
    const rate = document.getElementById("timelineExportFpsSlider");
    rate.value = String(fps);
    rate.dispatchEvent(new Event("input", { bubbles: true }));
    await wait(100);
    const t0 = performance.now();
    document.getElementById("timelineExportBtn").click();
    // The status card says when the app gave the export up (a frame past
    // its spend ceiling, an encoder death): stop waiting and report why.
    let failure = null;
    while (window.__clip === null && performance.now() - t0 < 900000) {
      const card =
        document.getElementById("clipExportText")?.textContent?.trim() ?? "";
      if (/^Export failed/.test(card)) {
        failure = card;
        break;
      }
      await wait(1000);
    }
    // The downloaded bytes, for the playability rows (decoded outside
    // this page: the app's isolated page refuses blob media).
    let clipB64 = "";
    if (window.__clipBlob) {
      const bytes = new Uint8Array(await window.__clipBlob.arrayBuffer());
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      clipB64 = btoa(bin);
    }
    return {
      clipB64,
      secs: Math.round((performance.now() - t0) / 1000),
      clip: window.__clip,
      frames: [...window.__encodes.values()].reduce(
        (a, b) => (b.length > a.length ? b : a),
        [],
      ),
      encoders: window.__encodes.size,
      posts: window.__posts,
      failure,
    };
  }, fps);
}

/** Each encoded frame's committed pose: the last setSystem posted before
 * that frame's encode (null before the block starts), parsed to numbers. */
function framePoses(r) {
  return r.frames.map((n) => {
    const sys = r.posts.slice(0, n).filter((p) => p.type === "setSystem");
    const pose = sys.at(-1)?.pose ?? null;
    return pose === null ? null : pose.split(",").map(Number);
  });
}

/** `decodeClip` (scripts/lib/clip-decode.mjs) in this gate's browser. */
const decodeClip = (clip, times) => decodeClipIn(browser, clip, times);

/** The least `cover` (percent) a decoded sample needs to count as a
 * picture. */
const DECODE_MIN_COVER = 0.5;

/** The most of the frame (percent) that may change between the file's first
 * two frames: one frame of motion, never a different picture. */
const OPENING_MAX_CHANGED = 10;

/**
 * THE OPENING ROW: the saved file's own first frame is a picture, and the
 * same one as its second but for a frame of motion. Read from the file, never
 * from a hook on every VideoEncoder: the export first encodes a test pattern
 * (left half dark grey, right half light grey; video-encode.ts's
 * encoderRoundTrips) on an encoder it then throws away, and a hook that pools
 * encoders takes that for the clip's first frame. `cover` alone would pass
 * the pattern, so the second frame is the reference. It is sampled first: a
 * seek to the frame a fresh <video> already shows presents nothing.
 */
async function checkOpening(tag, clip, fps) {
  const pb =
    clip.length > 0
      ? await decodeClip(clip, [1.5 / fps, 0.5 / fps])
      : { error: "no clip" };
  const opening = pb.frames?.[1];
  check(
    pb.error === undefined &&
      pb.frames.every((f) => f.cover >= DECODE_MIN_COVER && f.shown !== null) &&
      opening.shown < 0.5 / fps &&
      opening.changed <= OPENING_MAX_CHANGED,
    `${tag} the saved file opens on the first keyframe's picture (${JSON.stringify(pb)})`,
  );
}

/**
 * The colour description in the clip's SPS: walk the MP4 head to avcC, then
 * Exp-Golomb through the SPS to its VUI (the same fields ffprobe reports).
 */
function spsColour(buf) {
  const at = buf.indexOf(Buffer.from("avcC"));
  if (at < 0) return { error: "no avcC" };
  const spsLen = buf.readUInt16BE(at + 4 + 6);
  const nal = buf.subarray(at + 4 + 8, at + 4 + 8 + spsLen);
  const rbsp = [];
  let zeros = 0;
  for (const b of nal.subarray(1)) {
    if (zeros >= 2 && b === 3) {
      zeros = 0;
      continue;
    }
    rbsp.push(b);
    zeros = b === 0 ? zeros + 1 : 0;
  }
  let pos = 0;
  const bit = () => (rbsp[pos >> 3] >> (7 - (pos++ & 7))) & 1;
  const u = (n) => {
    let v = 0;
    for (let i = 0; i < n; i++) v = v * 2 + bit();
    return v;
  };
  const ue = () => {
    let lz = 0;
    while (bit() === 0) lz++;
    return 2 ** lz - 1 + u(lz);
  };
  const se = () => {
    const k = ue();
    return k % 2 ? (k + 1) / 2 : -(k / 2);
  };
  const profile = u(8);
  u(16);
  ue();
  if ([100, 110, 122, 244, 44, 83, 86, 118, 128].includes(profile)) {
    const cf = ue();
    if (cf === 3) u(1);
    ue();
    ue();
    u(1);
    if (u(1)) {
      for (let i = 0; i < (cf === 3 ? 12 : 8); i++) {
        if (!u(1)) continue;
        let last = 8;
        let next = 8;
        for (let j = 0; j < (i < 6 ? 16 : 64); j++) {
          if (next) next = (last + se() + 256) % 256;
          last = next || last;
        }
      }
    }
  }
  ue();
  const poc = ue();
  if (poc === 0) ue();
  else if (poc === 1) {
    u(1);
    se();
    se();
    for (let n = ue(); n > 0; n--) se();
  }
  ue();
  u(1);
  ue();
  ue();
  if (!u(1)) u(1);
  u(1);
  if (u(1)) {
    ue();
    ue();
    ue();
    ue();
  }
  if (!u(1)) return { error: "no VUI" };
  if (u(1) && u(8) === 255) u(32);
  if (u(1)) u(1);
  if (!u(1)) return { error: "no video_signal_type" };
  u(3);
  const fullRange = u(1);
  if (!u(1)) return { error: "no colour description" };
  return { primaries: u(8), transfer: u(8), matrix: u(8), fullRange };
}

// ── The Surface legs ──────────────────────────────────────────────────────

/** Every Surface keyframe's morph and hold, in seconds: six segments make
 * the clip (K1's arrival, its hold, the in-place leg, K2's hold, the
 * refused leg, K3's hold). */
const SURFACE_SEGMENT_S = 0.5;

/** The Surface cases' clip rate, in both modes. At 15 fps this timeline
 * exports 48 frames for an authored 45, identically on SwiftShader and on
 * the real driver: the timeline export's own overrun at that rate, not the
 * block's, and an accepted limit. At 30 fps it is exact. */
const SURFACE_FPS = 30;

/** Which cases each mode runs, and the engine each must be on. SwiftShader
 * has no WebGPU adapter here, so both of its cases trace on the WebGL arms
 * (the 4D fragment tracer included). The real driver runs the routing's own
 * choice (3D WebGL, 4D compute) AND its mirror through the routing hatches,
 * so every swap path the block has is exported (the 4D WebGL mirror only on
 * request: see its entry). `mapEdit` is K2's map-count change through the
 * panel, so the set path is exported both ways: 3D REMOVES its last map,
 * which shrinks into a duplicate of its nearest neighbour, and 4D ADDS one,
 * which grows out of one. The 4D add is placed inward, at (0.2, 0, -0.1):
 * where the panel puts it, a sixth map takes swirlPentatope's pre-swirl
 * radius to 0.573, past the 4D swirl lens's supported 0.5, and Surface
 * refuses the document. 4D cannot remove one either: the last pentatope
 * map is the w apex, and the four left lie in w = -1/4, which the Surface
 * slice misses, so the arrival renders an empty frame (MEASURED: its
 * decoded samples were the bare backdrop). */
const SURFACE_CASES = {
  sw: [
    {
      name: "Surface 3D",
      preset: "default",
      query: "",
      engine: "webgl",
      mapEdit: "remove",
    },
    {
      name: "Surface 4D",
      preset: "swirlPentatope",
      query: "",
      engine: "webgl",
      mapEdit: "add",
    },
  ],
  x11: [
    {
      name: "Surface 3D",
      preset: "default",
      query: "",
      engine: "webgl",
      mapEdit: "remove",
    },
    {
      name: "Surface 3D compute",
      preset: "default",
      query: "&surfacecompute",
      engine: "compute",
      mapEdit: "remove",
    },
    {
      name: "Surface 4D",
      preset: "swirlPentatope",
      query: "",
      engine: "compute",
      mapEdit: "add",
    },
    {
      name: "Surface 4D WebGL",
      preset: "swirlPentatope",
      query: "&surfacegl",
      engine: "webgl",
      mapEdit: "add",
      // On the RX 7900 XTX this tracer has page-faulted the GPU on this
      // preset, the balloon echo on or off: the kernel resets the ring, the
      // page loses its WebGL context, and every other GPU client on the
      // desktop takes the reset too. Run only on request: a radeonsi driver
      // defect, not pursued (docs/surface-glsl-tracers.md). SwiftShader's 4D
      // case covers this swap path, with no GPU to fault.
      gpuFault: true,
    },
  ],
};

/**
 * Author a three-keyframe Surface timeline through the panel and export it:
 * K1 the preset as it enters Surface; K2 the same with Transform 1's
 * Position X moved by -0.15 and the case's `mapEdit` (a map added or
 * removed), a leg the block must morph IN PLACE on the set path; K3 with
 * the balloon echo turned on, a leg the block must REFUSE (the balloon is
 * the session entry's choice) and play classically. All three rows are
 * flagged and every morph and hold set to SURFACE_SEGMENT_S. The hooks
 * record the `?surfacestate` probe at every encode.
 */
async function runSurfaceCase(page, { preset, query, fps, mapEdit }) {
  await page.goto(`${url}/?surfacestate${query}`);
  await page.waitForFunction(
    () =>
      document.getElementById("timelineAddBtn") &&
      typeof window.__surfaceState === "function",
  );
  const authored = await page.evaluate(
    async ({ preset, segmentS, mapEdit }) => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const fire = (el, type) =>
        el.dispatchEvent(new Event(type, { bubbles: true }));
      // A Surface frame, or false: after 900 s, or after a minute in
      // Points, which is Surface refusing the document (the session door's
      // own Points hold lasts about two seconds).
      const drawn = async () => {
        const t0 = performance.now();
        let pointsSince = null;
        while (performance.now() - t0 < 900000) {
          const s = window.__surfaceState();
          if (s.mode === "surface" && s.firstFrame) return true;
          if (s.mode !== "points") pointsSince = null;
          else if (pointsSince === null) pointsSince = performance.now();
          else if (performance.now() - pointsSince > 60000) return false;
          await wait(250);
        }
        return false;
      };
      const addKeyframe = async () => {
        await wait(500);
        const ok = await drawn();
        document.getElementById("timelineAddBtn").click();
        await wait(500);
        return ok;
      };
      await wait(2000);
      const sel = document.getElementById("presetSelect");
      sel.value = preset;
      fire(sel, "change");
      await wait(3000);
      if (window.__surfaceState().mode !== "surface") {
        document.getElementById("modeSurfaceBtn").click();
      }
      const k1 = await addKeyframe();
      Array.from(document.querySelectorAll("#transformList .transform-btn"))
        .find(
          (b) => b.querySelector(".name")?.textContent.trim() === "Transform 1",
        )
        ?.click();
      await wait(300);
      const posX = document.querySelector(
        'input[type="range"][aria-label="Position X"]',
      );
      if (posX) {
        posX.value = String(Number(posX.value) - 0.15);
        fire(posX, "input");
        fire(posX, "change");
      }
      // A map added or removed too, so the leg changes the map count: the
      // block draws it on the set path, through a duplicate. An added map
      // is selected and placed inward (the case table says why). Where the
      // panel first puts it, Surface may refuse the document and fall back
      // to Points; once placed, the Surface button enters it again.
      await wait(300);
      if (mapEdit === "add") {
        document.getElementById("addBtn").click();
        await wait(300);
        // The last MAP's button: the list also holds the camera view and,
        // after the maps, a final transform (swirlPentatope's lens).
        Array.from(document.querySelectorAll("#transformList .transform-btn"))
          .filter((b) =>
            /^Transform \d+$/.test(
              b.querySelector(".name")?.textContent.trim() ?? "",
            ),
          )
          .at(-1)
          ?.click();
        await wait(300);
        for (const [axis, value] of [
          ["X", 0.2],
          ["Y", 0],
          ["Z", -0.1],
        ]) {
          const slider = document.querySelector(
            `input[type="range"][aria-label="Position ${axis}"]`,
          );
          slider.value = String(value);
          fire(slider, "input");
          fire(slider, "change");
        }
        await wait(300);
        if (window.__surfaceState().mode !== "surface") {
          document.getElementById("modeSurfaceBtn").click();
        }
      } else {
        document.getElementById("removeBtn").click();
      }
      // Saved from further out, so the leg has a camera move to make.
      await drawn();
      // Two wheel notches.
      for (let notch = 0; notch < 2; notch++) {
        document.querySelector("canvas[role='application']").dispatchEvent(
          new WheelEvent("wheel", {
            deltaY: 400,
            bubbles: true,
            cancelable: true,
          }),
        );
      }
      const k2 = await addKeyframe();
      const balloon = document.getElementById("balloonEchoCheckbox");
      const balloonWas = balloon.checked;
      balloon.click();
      const balloonOn = !balloonWas && balloon.checked;
      const k3 = await addKeyframe();
      const rows = () => document.querySelectorAll(".timeline-step");
      for (let i = 0; i < rows().length; i++) {
        document.querySelectorAll(".timeline-step-motion-toggle")[i].click();
        await wait(200);
      }
      // The first keyframe is a CUT: its morph field is disabled and left
      // at the 4 s default (see runCase).
      let cutDisabled = null;
      for (const field of [0, 1]) {
        for (let r = 0; r < rows().length; r++) {
          const input = rows()[r].querySelectorAll("input[type='number']")[
            field
          ];
          if (field === 0 && r === 0) {
            cutDisabled = input.disabled;
            continue;
          }
          input.value = String(segmentS);
          fire(input, "change");
          await wait(100);
        }
      }
      const steps = JSON.parse(
        localStorage.getItem("fractal-viewer:timeline"),
      ).steps;
      // Each keyframe's stored document, and its active map count.
      const docOf = (encoded) => {
        let b64 = encoded.slice(3).replace(/-/g, "+").replace(/_/g, "/");
        while (b64.length % 4) b64 += "=";
        return JSON.parse(decodeURIComponent(escape(atob(b64))));
      };
      const mapsOf = (encoded) =>
        docOf(encoded).transforms.filter((t) => (t.weight ?? 1) > 0).length;

      // Pass-through observers (see runCase): the probe at every encode,
      // the clip's blob, and the app's console.info lines.
      window.__encodes = new Map();
      const encode = VideoEncoder.prototype.encode;
      VideoEncoder.prototype.encode = function (...a) {
        if (!window.__encodes.has(this)) window.__encodes.set(this, []);
        const s = window.__surfaceState();
        window.__encodes.get(this).push({
          mode: s.mode,
          engine: s.engine,
          session: s.session,
          swaps: s.motionBlockSwaps,
          block: s.motionBlock,
          veil: s.veil,
        });
        return encode.apply(this, a);
      };
      const create = URL.createObjectURL;
      URL.createObjectURL = function (b) {
        if (b instanceof Blob && /video/.test(b.type)) {
          window.__clip = b.size;
          window.__clipBlob = b;
        }
        return create.call(this, b);
      };
      window.__infos = [];
      const info = console.info;
      console.info = function (...a) {
        window.__infos.push(String(a[0]));
        return info.apply(this, a);
      };
      return {
        drawn: k1 && k2 && k3,
        cutDisabled,
        nudged: posX !== null,
        maps: steps.map((s) => mapsOf(s.encoded)),
        // Where K2's last map sits: an added map's placement.
        placed: docOf(steps[1].encoded).transforms.at(-1)?.position ?? null,
        balloonOn,
        steps: steps.map((s) => ({
          mode: s.mode,
          motionSpeed: s.motionSpeed,
        })),
        flagged: Array.from(rows()).every((r) =>
          r.classList.contains("in-motion-block"),
        ),
      };
    },
    { preset, segmentS: SURFACE_SEGMENT_S, mapEdit },
  );
  const clip = await exportClip(page, fps);
  const infos = await page.evaluate(() => window.__infos);
  // Evidence for a flat clip: whether the scene's WebGL context is lost.
  const contextLost = await page.evaluate(() => {
    const gl = document
      .querySelector("canvas[role='application']")
      ?.getContext("webgl2");
    return gl ? gl.isContextLost() : null;
  });
  const cameras = await savedCameras(page);
  return { ...authored, cameras, ...clip, infos, contextLost };
}

/** THE VIEW ROW of a Surface block: every frame's camera sits between the
 * two keyframes' saved ones at the blend its swap sampled (none yet: at the
 * first), so the framing and the system arrive together, and the arrival's
 * hold rests on the second's saved distance, target and tilt. `run` is the
 * block's frames, K1's hold through K2's. */
function checkSurfaceView(tag, run, [k1, k2]) {
  let worst = 0;
  for (const { block } of run) {
    const t = block?.blend ?? 0;
    const want = k1.radius + (k2.radius - k1.radius) * t;
    worst = Math.max(worst, Math.abs((block?.camera.radius ?? NaN) - want));
  }
  const last = run.at(-1)?.block?.camera;
  const off =
    last === undefined
      ? NaN
      : Math.max(
          Math.abs(last.radius - k2.radius),
          Math.abs(last.phi - k2.phi),
          ...last.target.map((v, i) => Math.abs(v - k2.target[i])),
        );
  check(
    k2.radius / k1.radius >= VIEW_MIN_RATIO && worst < 1e-9 && off < 1e-9,
    `${tag} the camera glides between the saved distances ${k1.radius.toFixed(3)} -> ${k2.radius.toFixed(3)} on the swaps' own blend, and rests on K2's saved view (worst |diff| ${worst.toExponential(2)}, at rest ${off.toExponential(2)})`,
  );
}

/** The rows a Surface block's export must pass (see the header). */
async function checkSurfaceClip(tag, r, { fps, engine, mapEdit }) {
  // Three keyframes of a morph and a hold each, less the first morph: the
  // first keyframe is a cut.
  const seconds = 5 * SURFACE_SEGMENT_S;
  check(r.drawn, `${tag} every keyframe was added on a drawn Surface frame`);
  check(
    r.cutDisabled === true,
    `${tag} the first row's morph field is disabled: the first keyframe is a cut`,
  );
  const counted =
    r.maps.length === 3 &&
    r.maps[1] === r.maps[0] + (mapEdit === "add" ? 1 : -1) &&
    r.maps[2] === r.maps[1];
  const placed =
    mapEdit !== "add" ||
    (Array.isArray(r.placed) &&
      [0.2, 0, -0.1].every((v, i) => Math.abs(r.placed[i] - v) < 1e-9));
  check(
    r.nudged && counted && placed && r.balloonOn,
    `${tag} through the panel, Transform 1's Position X moved and a map was ${mapEdit === "add" ? `added at ${JSON.stringify(r.placed)}` : "removed"} for the second keyframe (maps ${r.maps.join(" -> ")}), and the balloon echo turned on for the third only`,
  );
  check(
    r.steps.length === 3 &&
      r.steps.every((s) => s.mode === "surface" && s.motionSpeed !== undefined),
    `${tag} three flagged Surface keyframes in the store (${JSON.stringify(r.steps)})`,
  );
  check(r.flagged, `${tag} all three rows show as a motion block`);
  const expected = Math.round(seconds * fps);
  check(
    r.clip !== null && r.clip > 0,
    `${tag} a clip downloaded (${r.failure ?? `${String(r.clip)} bytes`}, ${r.secs} s)`,
  );
  check(
    r.frames.length === expected,
    `${tag} ${expected} frames encoded for the authored ${seconds} s at ${fps} fps (got ${r.frames.length})`,
  );
  const clip = Buffer.from(r.clipB64, "base64");
  await checkOpening(tag, clip, fps);
  const stsz = clip.indexOf(Buffer.from("stsz"));
  const samples = stsz < 0 ? -1 : clip.readUInt32BE(stsz + 12);
  check(
    samples === expected,
    `${tag} the MP4 holds ${expected} samples (got ${samples})`,
  );
  const colour = clip.length > 0 ? spsColour(clip) : { error: "no clip" };
  check(
    colour.primaries === 1 &&
      colour.transfer === 1 &&
      colour.matrix === 1 &&
      colour.fullRange === 0,
    `${tag} SPS colour is BT.709 limited range (${JSON.stringify(colour)})`,
  );
  const pb =
    clip.length > 0
      ? await decodeClip(clip, [seconds * 0.4, seconds * 0.6, seconds * 0.95])
      : { error: "no clip" };
  check(
    pb.error === undefined &&
      pb.frames.every(
        (f) =>
          f.cover >= DECODE_MIN_COVER &&
          Math.abs(f.at - f.t) <= 0.05 &&
          f.shown !== null,
      ),
    `${tag} the clip decodes to a picture at each sampled time, not a flat colour or a bare backdrop (${JSON.stringify(pb)}; WebGL context lost: ${String(r.contextLost)})`,
  );

  // THE FIRST BLOCK: from its first frame, the run of frames it holds.
  const f = r.frames;
  const first = f.findIndex((s) => s.block !== null);
  check(
    first === 0 && f[0].mode === "surface",
    `${tag} the clip opens on the block, the entry keyframe in Surface, with no lead-in from the editor's scene (first block frame ${first}, first frame in ${String(f[0]?.mode)})`,
  );
  if (first < 0) return;
  const session = f[first].session;
  let end = first;
  while (
    end + 1 < f.length &&
    f[end + 1].block !== null &&
    f[end + 1].session === session
  ) {
    end++;
  }
  const run = f.slice(first, end + 1);
  // The whole first block is K1's hold, the in-place leg and K2's hold. A
  // refused leg ends the block after K1's hold, which a session check
  // without the length passes (MEASURED, the set path disabled: 15 frames).
  const blockFrames = Math.round(3 * SURFACE_SEGMENT_S * fps);
  check(
    run.length === blockFrames &&
      run.every(
        (s) =>
          s.mode === "surface" &&
          s.engine === engine &&
          s.block.session === session &&
          s.block.swappable,
      ),
    `${tag} one ${engine} Surface session holds the whole block, K1's hold through K2's (${run.length} of ${blockFrames} frames in session ${session})`,
  );
  const deltas = run.map((s, i) => (i === 0 ? 0 : s.swaps - run[i - 1].swaps));
  const swapAt = deltas.flatMap((d, i) => (d > 0 ? [i] : []));
  const legFrames = run.filter((s) => s.block.leg).length;
  check(
    deltas.every((d) => d === 0 || d === 1) &&
      legFrames > 0 &&
      swapAt.length === legFrames + 1,
    `${tag} one in-place swap per leg frame, plus the landing (${swapAt.length} swaps over ${legFrames} leg frames)`,
  );
  const blends = swapAt.map((i) => run[i].block.blend);
  check(
    blends.length >= 3 &&
      blends.every((b, k) => k === 0 || b > blends[k - 1]) &&
      blends.slice(1, -1).every((b) => b > 0 && b < 1) &&
      blends.at(-1) === 1,
    `${tag} the blend climbs through intermediates and lands exactly on 1 (${blends.map((b) => b.toFixed(3)).join(" ")}; last ${String(blends.at(-1))})`,
  );
  check(
    run[swapAt.at(-1)]?.block.onDocument === true &&
      swapAt.slice(0, -1).every((i) => run[i].block.onDocument === false),
    `${tag} the landing swap installs the arrival document's own system, and no earlier swap does`,
  );
  // THE SET PATH: the leg's first swap installs the departure's own maps
  // and its landing the arrival's; every swap between draws the path, which
  // carries the larger count (a duplicate growing into an added map, or a
  // removed map shrinking into one), all in the one session.
  const swapMaps = swapAt.map((i) => run[i].block.maps);
  const between = Math.max(r.maps[0], r.maps[1]);
  check(
    swapMaps.length >= 3 &&
      swapMaps[0] === r.maps[0] &&
      swapMaps.at(-1) === r.maps[1] &&
      swapMaps.slice(1, -1).every((m) => m === between),
    `${tag} the leg ${mapEdit === "add" ? "grows" : "retires"} a map in place on the set path (swaps install ${swapMaps[0]}, then ${[...new Set(swapMaps.slice(1, -1))].join("/")} between, landing on ${String(swapMaps.at(-1))})`,
  );
  const poses = run.map((s) => s.block.pose.join(","));
  check(
    poses.every((p, i) => i === 0 || p !== poses[i - 1]),
    `${tag} the pose moves on every block frame (${poses.length} frames, ${run[0].block.pose.length === 1 ? "3D orbit" : "4D rotor"})`,
  );
  checkSurfaceView(tag, run, r.cameras);

  // THE REFUSED LEG: logged, it DIPS THROUGH THE BACKDROP (leg-dip.ts, the
  // owner's chosen look), and the block restarts in a fresh session on its
  // arrival once the dip ends.
  const reason = "the balloon is on at one keyframe only";
  const refusal = r.infos.find(
    (m) =>
      m.includes(
        "continuous-motion Surface leg dips through the backdrop and re-enters the render",
      ) && m.includes(reason),
  );
  check(
    refusal !== undefined,
    `${tag} the balloon leg is refused with its reason (${refusal ?? r.infos.join(" | ")})`,
  );
  const after = f.slice(end + 1);
  const restart = after.findIndex((s) => s.block !== null);
  check(
    restart > 0 &&
      after.slice(0, restart).every((s) => s.block === null) &&
      after[restart].session > session &&
      after[restart].block.session === after[restart].session,
    `${tag} the block restarts in a new session after the refused leg (${restart} leg frames, session ${session} -> ${String(after[restart]?.session)})`,
  );
  checkDip(tag, after.slice(0, Math.max(0, restart)), after[restart], {
    fps,
    legS: SURFACE_SEGMENT_S,
    mode: "surface",
  });
  // The dip's midpoint, decoded from the file: the bare backdrop, where a
  // leg played as Points or straight into the arrival shows a picture.
  const legStart = (end + 1) / fps;
  const mid =
    clip.length > 0
      ? await decodeClip(clip, [legStart + SURFACE_SEGMENT_S / 2])
      : { error: "no clip" };
  check(
    mid.error === undefined &&
      mid.frames.every(
        (fr) => fr.cover < DECODE_MIN_COVER && fr.shown !== null,
      ),
    `${tag} the clip shows the bare backdrop at the dip's midpoint (${JSON.stringify(mid)})`,
  );
}

/**
 * The rows a dipped leg's frames must pass (leg-dip.ts): `leg` is every
 * frame the leg spends, from its launch to the arrival's block restart, and
 * `arrival` that restart. The dip spends exactly the leg's authored morph
 * (`legS`), so the clip keeps its length; every frame of it carries the
 * veil; the departure's held frame fades out to the backdrop, opaque, over
 * the first half, and the backdrop then fades away over the arrival's
 * `mode` render; and the arrival's first block frame is bare.
 */
function checkDip(tag, leg, arrival, { fps, legS, mode }) {
  const legFrames = Math.round(legS * fps);
  check(
    leg.length === legFrames && leg.every((s) => s.veil !== null),
    `${tag} the dip spends the leg's ${legFrames} frames, every one under the veil (${leg.length} frames, ${leg.filter((s) => s.veil !== null).length} veiled)`,
  );
  if (leg.length === 0 || leg.some((s) => s.veil === null)) return;
  const outs = leg.filter((s) => s.veil.alpha === 1 && s.veil.still > 0);
  const ins = leg.filter((s) => s.veil.alpha < 1);
  const nonIncreasing = (xs) => xs.every((x, i) => i === 0 || x <= xs[i - 1]);
  check(
    leg[0].veil.still === 1 &&
      leg[0].veil.alpha === 1 &&
      outs.length >= legFrames / 2 - 1 &&
      nonIncreasing(outs.map((s) => s.veil.still)),
    `${tag} the departure's held frame fades out to the backdrop, opaque, over the first half (still ${leg
      .map((s) => s.veil.still.toFixed(2))
      .join(" ")})`,
  );
  check(
    ins.length >= legFrames / 2 - 1 &&
      ins.every((s) => s.veil.still === 0) &&
      nonIncreasing(ins.map((s) => s.veil.alpha)) &&
      ins.at(-1).veil.alpha < 0.05 &&
      ins.every((s) => s.mode === mode),
    `${tag} the backdrop fades away over the arrival's ${mode} render in the second half (alpha ${leg
      .map((s) => s.veil.alpha.toFixed(2))
      .join(" ")})`,
  );
  check(
    arrival !== undefined && arrival.veil === null,
    `${tag} the veil is gone when the arrival's block motion starts`,
  );
}

// ── The fold-appearing Surface leg ────────────────────────────────────────

/** The fold cases, by mode. K1 is the preset as it enters Surface, and K2
 * the same maps each box-folded (boxLimit `boxLimit`), a leg whose set path
 * grows the fold from its neutral walls. The fold changes the descent's
 * program, which no in-place retarget relinks, so where compute is
 * available the block ENTERS its session once on the path's departure end
 * and morphs in place from there (`enters`). `engines` is the engine of
 * the block's first session, then of the one it enters: a fold-free 3D IFS
 * traces on WebGL and a folded one on compute, so the 3D leg changes
 * engine where it enters. Without compute the leg plays classically: the
 * WebGL fold tracer draws the neutral walls far too slowly to enter on. A
 * 4D fold routes on compute only, so the 4D case runs on the real driver
 * alone. */
const SURFACE_FOLD_CASES = {
  sw: [
    {
      name: "Surface 3D fold",
      preset: "sierpinski",
      query: "",
      boxLimit: 0.55,
      enters: false,
      engines: ["webgl", "webgl"],
    },
  ],
  x11: [
    {
      name: "Surface 3D fold",
      preset: "sierpinski",
      query: "",
      boxLimit: 0.55,
      enters: true,
      engines: ["webgl", "compute"],
    },
    {
      name: "Surface 3D fold WebGL",
      preset: "sierpinski",
      query: "&surfacegl",
      boxLimit: 0.55,
      enters: false,
      engines: ["webgl", "webgl"],
    },
    {
      name: "Surface 4D fold",
      preset: "swirlPentatope",
      query: "",
      boxLimit: 0.55,
      // Toward the shape's broad end. Its middle slice is so sparse that the
      // decoded frames sit at DECODE_MIN_COVER.
      slice: -0.4,
      enters: true,
      engines: ["compute", "compute"],
    },
  ],
};

/** The Menger-carve cases, by mode. K1 is the carve preset as it enters
 * Surface, and K2 the same document with its block's twist replaced by
 * `carve`: a leg that winds IN PLACE, the twist being per-frame numbers on
 * both engines. A 4D carve routes on compute only, so it runs on the real
 * driver alone. */
const CARVE3 = { levels: 4, rotation: [0.5, -0.2, 0.3], offset: [0.2, 0, 0] };
const CARVE4 = {
  ...CARVE3,
  w: { rotation: { xw: 0.9 }, offset: 0.1 },
};
/** Longer than the entry's fit glide, with room for a slow software frame. */
const CARVE_FIT_MS = 4000;
const SURFACE_CARVE_CASES = {
  sw: [
    {
      name: "Surface 3D carve",
      preset: "mengerCarve",
      query: "",
      carve: CARVE3,
      engine: "webgl",
    },
  ],
  x11: [
    {
      name: "Surface 3D carve",
      preset: "mengerCarve",
      query: "",
      carve: CARVE3,
      engine: "compute",
    },
    {
      name: "Surface 3D carve WebGL",
      preset: "mengerCarve",
      query: "&surfacegl",
      carve: CARVE3,
      engine: "webgl",
    },
    {
      name: "Surface 4D carve",
      preset: "mengerCarve4",
      query: "",
      carve: CARVE4,
      engine: "compute",
    },
  ],
};

/** The light cases, for the real driver alone. K1 is the preset as it enters
 * Surface, and K2 the same document with Real light on. `engines` as in the
 * fold cases: WebGL cannot draw real light, so a 3D leg enters compute. */
const SURFACE_LIGHT_CASES = {
  sw: [],
  x11: [
    {
      name: "Surface 3D light",
      preset: "sierpinski",
      query: "",
      light: true,
      engines: ["webgl", "compute"],
    },
    {
      name: "Surface 4D light",
      preset: "swirlPentatope",
      query: "",
      // Toward the shape's broad end, as in the 4D fold case.
      slice: -0.4,
      light: true,
      engines: ["compute", "compute"],
    },
  ],
};

/**
 * Author a two-keyframe timeline whose second keyframe is an edit of the
 * first, and export it: K1 the preset as it enters Surface through the
 * panel; K2 the same document with every map box-folded (`boxLimit`), its
 * Menger block replaced (`carve`) or Real light on (`light`), opened as a
 * shared link (the `#v1=` hash a user pastes; the panel makes a map or block
 * edit one field at a time). Both
 * rows flagged, every morph and hold SURFACE_SEGMENT_S. The hooks record
 * the `?surfacestate` probe at every encode. `slice` sets the W slice slider
 * before K1 enters Surface.
 */
async function runSurfaceLinkCase(
  page,
  {
    preset,
    query,
    fps,
    boxLimit = null,
    carve = null,
    slice = null,
    light = false,
  },
) {
  const drawnIn = () =>
    page.evaluate(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const t0 = performance.now();
      let pointsSince = null;
      while (performance.now() - t0 < 900000) {
        const s = window.__surfaceState();
        if (s.mode === "surface" && s.firstFrame) return true;
        if (s.mode !== "points") pointsSince = null;
        else if (pointsSince === null) pointsSince = performance.now();
        else if (performance.now() - pointsSince > 60000) return false;
        await wait(250);
      }
      return false;
    });
  const booted = () =>
    page.waitForFunction(
      () =>
        document.getElementById("timelineAddBtn") &&
        typeof window.__surfaceState === "function",
    );
  const enterSurface = () =>
    page.evaluate(async () => {
      await new Promise((r) => setTimeout(r, 2000));
      if (window.__surfaceState().mode !== "surface") {
        document.getElementById("modeSurfaceBtn").click();
      }
    });
  // A carve's entry glides the camera to its object's own ball. A keyframe
  // added mid-glide saves wherever it had got to.
  const fitted = async () => {
    await drawnIn();
    await page.waitForTimeout(CARVE_FIT_MS);
  };
  const addKeyframe = async () => {
    await page.waitForTimeout(500);
    const ok = await drawnIn();
    await page.evaluate(() =>
      document.getElementById("timelineAddBtn").click(),
    );
    await page.waitForTimeout(500);
    return ok;
  };

  await page.goto(`${url}/?surfacestate${query}`);
  await booted();
  await page.evaluate(async (preset) => {
    await new Promise((r) => setTimeout(r, 2000));
    const sel = document.getElementById("presetSelect");
    sel.value = preset;
    sel.dispatchEvent(new Event("change", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 3000));
  }, preset);
  if (slice !== null) {
    await page.evaluate((slice) => {
      const slider = document.getElementById("fourDSliceSlider");
      slider.value = String(slice);
      slider.dispatchEvent(new Event("input", { bubbles: true }));
    }, slice);
  }
  await enterSurface();
  if (carve !== null) await fitted();
  const k1 = await addKeyframe();
  // K2: K1's stored document, edited.
  const k2Hash = await page.evaluate(
    ({ boxLimit, carve, light }) => {
      const steps = JSON.parse(
        localStorage.getItem("fractal-viewer:timeline"),
      ).steps;
      let b64 = steps[0].encoded.slice(3).replace(/-/g, "+").replace(/_/g, "/");
      while (b64.length % 4) b64 += "=";
      const doc = JSON.parse(decodeURIComponent(escape(atob(b64))));
      if (carve !== null) doc.mengerTwist = carve;
      if (light) doc.surface = { ...doc.surface, realLight: {} };
      if (boxLimit !== null) {
        doc.transforms = doc.transforms.map((t) => ({
          ...t,
          variations: [{ type: "boxfold", weight: 1, boxLimit }],
        }));
      }
      // Saved from further out, so the leg has a camera move to make.
      doc.camera.radius *= 1.3;
      const json = unescape(encodeURIComponent(JSON.stringify(doc)));
      return `v1=${btoa(json).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
    },
    { boxLimit, carve, light },
  );
  // A fresh load of the link: a hash-only goto would not reload the page.
  await page.goto("about:blank");
  await page.goto(`${url}/?surfacestate${query}#${k2Hash}`);
  await booted();
  await enterSurface();
  if (carve !== null) {
    // The entry's fit replaced the link's camera: zoom out again. Two wheel
    // notches gave a ratio of 1.091 on WebGL, short of VIEW_MIN_RATIO.
    await fitted();
    await page.evaluate(() => {
      for (let notch = 0; notch < 3; notch++) {
        document.querySelector("canvas[role='application']").dispatchEvent(
          new WheelEvent("wheel", {
            deltaY: 400,
            bubbles: true,
            cancelable: true,
          }),
        );
      }
    });
    await page.waitForTimeout(CARVE_FIT_MS);
  }
  const k2 = await addKeyframe();
  const authored = await page.evaluate(async (segmentS) => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const fire = (el, type) =>
      el.dispatchEvent(new Event(type, { bubbles: true }));
    const rows = () => document.querySelectorAll(".timeline-step");
    for (let i = 0; i < rows().length; i++) {
      document.querySelectorAll(".timeline-step-motion-toggle")[i].click();
      await wait(200);
    }
    // The first keyframe is a CUT: its morph field is disabled and left at
    // the 4 s default (see runCase).
    let cutDisabled = null;
    for (const field of [0, 1]) {
      for (let r = 0; r < rows().length; r++) {
        const input = rows()[r].querySelectorAll("input[type='number']")[field];
        if (field === 0 && r === 0) {
          cutDisabled = input.disabled;
          continue;
        }
        input.value = String(segmentS);
        fire(input, "change");
        await wait(100);
      }
    }
    const steps = JSON.parse(
      localStorage.getItem("fractal-viewer:timeline"),
    ).steps;
    const docOf = (encoded) => {
      let b64 = encoded.slice(3).replace(/-/g, "+").replace(/_/g, "/");
      while (b64.length % 4) b64 += "=";
      return JSON.parse(decodeURIComponent(escape(atob(b64))));
    };
    // Per keyframe: how many of its maps carry a box fold, of how many.
    const folds = steps.map((s) => {
      const ts = docOf(s.encoded).transforms;
      return {
        maps: ts.length,
        folded: ts.filter((t) =>
          (t.variations ?? []).some((v) => v.type === "boxfold"),
        ).length,
      };
    });

    window.__encodes = new Map();
    const encode = VideoEncoder.prototype.encode;
    VideoEncoder.prototype.encode = function (...a) {
      if (!window.__encodes.has(this)) window.__encodes.set(this, []);
      const s = window.__surfaceState();
      window.__encodes.get(this).push({
        mode: s.mode,
        engine: s.engine,
        session: s.session,
        swaps: s.motionBlockSwaps,
        entries: s.motionBlockEntries,
        block: s.motionBlock,
        realLight: s.realLight,
      });
      return encode.apply(this, a);
    };
    const create = URL.createObjectURL;
    URL.createObjectURL = function (b) {
      if (b instanceof Blob && /video/.test(b.type)) {
        window.__clip = b.size;
        window.__clipBlob = b;
      }
      return create.call(this, b);
    };
    window.__infos = [];
    const info = console.info;
    console.info = function (...a) {
      window.__infos.push(String(a[0]));
      return info.apply(this, a);
    };
    return {
      folds,
      lights: steps.map((s) => docOf(s.encoded).surface.realLight ?? null),
      carves: steps.map((s) => docOf(s.encoded).mengerTwist ?? null),
      cutDisabled,
      steps: steps.map((s) => ({ mode: s.mode, motionSpeed: s.motionSpeed })),
      flagged: Array.from(rows()).every((r) =>
        r.classList.contains("in-motion-block"),
      ),
    };
  }, SURFACE_SEGMENT_S);
  const clip = await exportClip(page, fps);
  const infos = await page.evaluate(() => window.__infos);
  const cameras = await savedCameras(page);
  return { drawn: k1 && k2, ...authored, cameras, ...clip, infos };
}

/** The rows a fold-appearing leg's export must pass (SURFACE_FOLD_CASES). */
async function checkSurfaceFoldClip(tag, r, { fps, engines, enters }) {
  // Two keyframes of a morph and a hold each, less the first morph: the
  // first keyframe is a cut.
  const seconds = 3 * SURFACE_SEGMENT_S;
  check(r.drawn, `${tag} both keyframes were added on a drawn Surface frame`);
  check(
    r.cutDisabled === true,
    `${tag} the first row's morph field is disabled: the first keyframe is a cut`,
  );
  check(
    r.folds.length === 2 &&
      r.folds[0].folded === 0 &&
      r.folds[1].folded === r.folds[1].maps &&
      r.folds[1].maps === r.folds[0].maps,
    `${tag} K1 is fold-free and K2 box-folds every one of the same maps (${JSON.stringify(r.folds)})`,
  );
  check(
    r.steps.length === 2 &&
      r.steps.every(
        (s) => s.mode === "surface" && s.motionSpeed !== undefined,
      ) &&
      r.flagged,
    `${tag} two flagged Surface keyframes, shown as a motion block (${JSON.stringify(r.steps)})`,
  );
  const expected = Math.round(seconds * fps);
  check(
    r.clip !== null && r.clip > 0,
    `${tag} a clip downloaded (${r.failure ?? `${String(r.clip)} bytes`}, ${r.secs} s)`,
  );
  check(
    r.frames.length === expected,
    `${tag} ${expected} frames encoded for the authored ${seconds} s at ${fps} fps: the entry's hold encodes nothing (got ${r.frames.length})`,
  );
  const clip = Buffer.from(r.clipB64, "base64");
  await checkOpening(tag, clip, fps);
  const pb =
    clip.length > 0
      ? await decodeClip(clip, [seconds * 0.4, seconds * 0.7, seconds * 0.95])
      : { error: "no clip" };
  check(
    pb.error === undefined &&
      pb.frames.every(
        (f) =>
          f.cover >= DECODE_MIN_COVER &&
          Math.abs(f.at - f.t) <= 0.05 &&
          f.shown !== null,
      ),
    `${tag} the clip decodes to a picture at each sampled time (${JSON.stringify(pb)})`,
  );
  const entered = r.infos.find((m) =>
    m.includes("continuous-motion Surface leg enters its path's program"),
  );
  const refused = r.infos.filter((m) => m.includes("re-enters the render"));
  if (!enters) {
    // Without compute: refused with its reason, played classically, and
    // the block restarts in a new session on K2's arrival.
    const reason = "too slow at the path's neutral walls";
    check(
      entered === undefined &&
        refused.length === 1 &&
        refused[0].includes(reason),
      `${tag} the fold leg is refused on WebGL with its reason, and nothing enters (${refused.join(" | ") || entered || "no log"})`,
    );
    const f = r.frames;
    const first = f.findIndex((s) => s.block !== null);
    const s1 = f[first]?.session;
    let end = first;
    while (end + 1 < f.length && f[end + 1].block !== null) end++;
    const segment = Math.round(SURFACE_SEGMENT_S * fps);
    check(
      first === 0 &&
        end - first + 1 === segment &&
        f.slice(first, end + 1).every((s) => s.engine === engines[0]),
      `${tag} K1's hold is the block's first ${engines[0]} session (${end - first + 1} of ${segment} frames in session ${String(s1)})`,
    );
    const after = f.slice(end + 1);
    const restart = after.findIndex((s) => s.block !== null);
    check(
      restart > 0 &&
        after.slice(0, restart).every((s) => s.block === null) &&
        after[restart].session > s1 &&
        after[restart].engine === engines[1],
      `${tag} the refused leg plays classically and the block restarts in a new ${engines[1]} session (${restart} classic frames, session ${String(s1)} -> ${String(after[restart]?.session)})`,
    );
    return;
  }
  check(
    entered !== undefined && refused.length === 0,
    `${tag} the fold leg enters its path's program, and nothing re-enters the render (${entered ?? "no entry"}${refused.length ? `; ${refused.join(" | ")}` : ""})`,
  );
  checkEnteredBlock(tag, r, { fps, engines });
}

/** THE BLOCK of a leg that entered a session of its own: K1's hold in the
 * block's first session, then the entered one holding the whole leg and K2's
 * hold, with no frame between. Returns the entered session's frames and which
 * of them swapped. */
function checkEnteredBlock(tag, r, { fps, engines, still }) {
  const f = r.frames;
  const first = f.findIndex((s) => s.block !== null);
  check(
    first === 0,
    `${tag} the clip opens on K1's arrival, with no lead-in from the editor's scene (first block frame ${first})`,
  );
  if (first < 0) return null;
  const run = f.slice(first);
  const s1 = run[0].session;
  const split = run.findIndex((s) => s.session !== s1);
  const one = split < 0 ? run : run.slice(0, split);
  const two = split < 0 ? [] : run.slice(split);
  const segment = Math.round(SURFACE_SEGMENT_S * fps);
  check(
    run.every((s) => s.mode === "surface" && s.block !== null) &&
      one.length === segment &&
      one.every((s) => s.engine === engines[0] && s.block?.session === s1),
    `${tag} K1's hold is the block's first ${engines[0]} session (${one.length} of ${segment} frames in session ${s1}), and every block frame is a Surface one`,
  );
  const s2 = two[0]?.session;
  check(
    two.length === 2 * segment &&
      s2 > s1 &&
      two.every(
        (s) =>
          s.session === s2 &&
          s.engine === engines[1] &&
          s.block?.session === s2 &&
          s.block.swappable,
      ),
    `${tag} ONE entered ${engines[1]} session holds the whole leg and K2's hold (${two.length} of ${2 * segment} frames, session ${s1} -> ${String(s2)})`,
  );
  check(
    two.length > 0 && two.at(-1).entries - one[0].entries === 1,
    `${tag} the block entered once (entries ${one[0]?.entries} -> ${two.at(-1)?.entries})`,
  );
  if (two.length === 0) return null;
  const swapAt = checkLegSwaps(tag, two, one.at(-1).swaps, still);
  const poses = run.map((s) => s.block?.pose.join(",") ?? null);
  check(
    poses.every((p, i) => p !== null && (i === 0 || p !== poses[i - 1])),
    `${tag} the pose moves on every block frame, across the entry too (${poses.length} frames)`,
  );
  checkSurfaceView(tag, run, r.cameras);
  return { frames: two, swapAt };
}

/** The swap rows of one leg drawn inside one session, whose frames are
 * `frames` (`before`: the swap count going in; `still`: both keyframes have
 * the same maps). Returns the indices of the frames that swapped. */
function checkLegSwaps(tag, frames, before, still = false) {
  const deltas = frames.map((s, i) =>
    i === 0 ? s.swaps - before : s.swaps - frames[i - 1].swaps,
  );
  const swapAt = deltas.flatMap((d, i) => (d > 0 ? [i] : []));
  const legFrames = frames.filter((s) => s.block?.leg).length;
  check(
    deltas.every((d) => d === 0 || d === 1) &&
      legFrames > 0 &&
      swapAt.length === legFrames + 1,
    `${tag} one in-place swap per leg frame in the session, plus the landing (${swapAt.length} swaps over ${legFrames} leg frames)`,
  );
  const blends = swapAt.map((i) => frames[i].block?.blend ?? NaN);
  check(
    blends.length >= 3 &&
      blends.every((b, k) => k === 0 || b > blends[k - 1]) &&
      blends.slice(1, -1).every((b) => b > 0 && b < 1) &&
      blends.at(-1) === 1,
    `${tag} the blend climbs through intermediates and lands exactly on 1 (${blends.map((b) => b.toFixed(3)).join(" ")})`,
  );
  check(
    frames[swapAt.at(-1)]?.block?.onDocument === true &&
      (still || swapAt.slice(0, -1).every((i) => !frames[i].block?.onDocument)),
    `${tag} the landing swap installs the arrival document's own system${still ? "" : ", and no earlier swap does"}`,
  );
  return swapAt;
}

/** The rows a Menger-carve leg's export must pass (SURFACE_CARVE_CASES). */
async function checkSurfaceCarveClip(tag, r, { fps, engine, carve }) {
  const seconds = 3 * SURFACE_SEGMENT_S;
  check(r.drawn, `${tag} both keyframes were added on a drawn Surface frame`);
  const [from, to] = r.carves;
  check(
    r.steps.length === 2 &&
      r.steps.every(
        (s) => s.mode === "surface" && s.motionSpeed !== undefined,
      ) &&
      r.flagged &&
      from !== null &&
      JSON.stringify(to) === JSON.stringify(carve) &&
      JSON.stringify(from) !== JSON.stringify(to),
    `${tag} two flagged Surface keyframes carve with different twists (${JSON.stringify(r.carves)})`,
  );
  check(
    r.clip !== null && r.clip > 0,
    `${tag} a clip downloaded (${r.failure ?? `${String(r.clip)} bytes`}, ${r.secs} s)`,
  );
  const expected = Math.round(seconds * fps);
  check(
    r.frames.length === expected,
    `${tag} ${expected} frames encoded for the authored ${seconds} s at ${fps} fps (got ${r.frames.length})`,
  );
  const clip = Buffer.from(r.clipB64, "base64");
  await checkOpening(tag, clip, fps);
  const pb =
    clip.length > 0
      ? await decodeClip(clip, [seconds * 0.2, seconds * 0.5, seconds * 0.9])
      : { error: "no clip" };
  check(
    pb.error === undefined &&
      pb.frames.every(
        (f) =>
          f.cover >= DECODE_MIN_COVER &&
          Math.abs(f.at - f.t) <= 0.05 &&
          f.shown !== null,
      ),
    `${tag} the clip decodes to a picture at each sampled time (${JSON.stringify(pb)})`,
  );
  const run = r.frames;
  const swapAt = checkOneSession(tag, r, engine);
  if (swapAt === null) return;
  // THE TWIST WINDS: every angle and offset the swaps install runs
  // monotonically from K1's to K2's, through values between them.
  const lanes = [
    ["rotation X", (c) => c?.rotation?.[0]],
    ["rotation Y", (c) => c?.rotation?.[1]],
    ["offset X", (c) => c?.offset?.[0]],
    ...(carve.w === undefined ? [] : [["XW turn", (c) => c?.w?.rotation?.xw]]),
  ];
  for (const [name, read] of lanes) {
    const a = read(from);
    const b = read(to);
    const at = swapAt.map((i) => (read(run[i].block?.carve) - a) / (b - a));
    check(
      at.length >= 3 &&
        at.every((v, k) => k === 0 || v > at[k - 1]) &&
        at.filter((v) => v > 0.05 && v < 0.95).length >= at.length / 2 &&
        Math.abs(at.at(-1) - 1) < 1e-9,
      `${tag} ${name} winds from ${a.toFixed(3)} to ${b.toFixed(3)} (${at.map((v) => v.toFixed(2)).join(" ")})`,
    );
  }
}

/** A block whose leg swaps in the session it already has: one of `engine`
 * holds both holds and the leg. Returns which frames swapped. */
function checkOneSession(tag, r, engine, still) {
  const refused = r.infos.filter((m) =>
    m.includes("continuous-motion Surface leg"),
  );
  check(
    refused.length === 0,
    `${tag} nothing enters or re-enters the render (${refused.join(" | ") || "no log"})`,
  );
  const run = r.frames;
  if (run.length === 0) return null;
  const session = run[0].session;
  check(
    run.every(
      (s) =>
        s.mode === "surface" &&
        s.session === session &&
        s.engine === engine &&
        s.block?.session === session &&
        s.block.swappable,
    ),
    `${tag} ONE ${engine} session holds both holds and the whole leg (${run.filter((s) => s.session === session && s.engine === engine && s.block !== null).length} of ${run.length} frames in session ${session})`,
  );
  const swapAt = checkLegSwaps(tag, run, run[0].swaps, still);
  const poses = run.map((s) => s.block?.pose.join(",") ?? null);
  check(
    poses.every((p, i) => p !== null && (i === 0 || p !== poses[i - 1])),
    `${tag} the pose moves on every block frame (${poses.length} frames)`,
  );
  checkSurfaceView(tag, run, r.cameras);
  return swapAt;
}

/** The rows a leg from the ordinary light to real light must pass
 * (SURFACE_LIGHT_CASES). */
async function checkSurfaceLightClip(tag, r, { fps, engines }) {
  const seconds = 3 * SURFACE_SEGMENT_S;
  check(r.drawn, `${tag} both keyframes were added on a drawn Surface frame`);
  check(
    r.steps.length === 2 &&
      r.steps.every(
        (s) => s.mode === "surface" && s.motionSpeed !== undefined,
      ) &&
      r.flagged &&
      r.lights[0] === null &&
      r.lights[1] !== null,
    `${tag} two flagged Surface keyframes, the second alone in real light (${JSON.stringify(r.lights)})`,
  );
  check(
    r.clip !== null && r.clip > 0,
    `${tag} a clip downloaded (${r.failure ?? `${String(r.clip)} bytes`}, ${r.secs} s)`,
  );
  const expected = Math.round(seconds * fps);
  check(
    r.frames.length === expected,
    `${tag} ${expected} frames encoded for the authored ${seconds} s at ${fps} fps (got ${r.frames.length})`,
  );
  const clip = Buffer.from(r.clipB64, "base64");
  await checkOpening(tag, clip, fps);
  const pb =
    clip.length > 0
      ? await decodeClip(clip, [seconds * 0.2, seconds * 0.5, seconds * 0.9])
      : { error: "no clip" };
  check(
    pb.error === undefined &&
      pb.frames.every(
        (f) =>
          f.cover >= DECODE_MIN_COVER &&
          Math.abs(f.at - f.t) <= 0.05 &&
          f.shown !== null,
      ),
    `${tag} the clip decodes to a picture at each sampled time (${JSON.stringify(pb)})`,
  );
  let block;
  if (engines[0] === engines[1]) {
    const swapAt = checkOneSession(tag, r, engines[0], true);
    block = swapAt && { frames: r.frames, swapAt };
  } else {
    const entered = r.infos.filter((m) =>
      m.includes("continuous-motion Surface leg"),
    );
    check(
      entered.length === 1 &&
        entered[0].includes("enters WebGPU") &&
        entered[0].includes("real light needs WebGPU"),
      `${tag} the leg enters WebGPU once and says why (${entered.join(" | ") || "no log"})`,
    );
    block = checkEnteredBlock(tag, r, { fps, engines, still: true });
  }
  if (block === null) return;
  const { frames, swapAt } = block;
  const before = r.frames.slice(0, r.frames.indexOf(frames[swapAt[0]]));
  check(
    before.length > 0 &&
      before.every((s) => s.realLight === 0) &&
      swapAt.every((i) => frames[i].realLight === frames[i].block.blend) &&
      frames.slice(swapAt.at(-1)).every((s) => s.realLight === 1),
    `${tag} the light turns real with the blend (${swapAt.map((i) => frames[i].realLight.toFixed(2)).join(" ")})`,
  );
}

try {
  const page = await browser.newPage({
    ignoreHTTPSErrors: true,
    viewport: { width: 960, height: 600 },
  });
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));

  /** The rows every exported clip must pass. */
  async function checkClip(tag, r, { fps, dim }) {
    const expected = 3 * fps;
    check(
      r.clip !== null && r.clip > 0,
      `${tag} a clip downloaded (${r.failure ?? `${String(r.clip)} bytes`}, ${r.secs} s)`,
    );
    check(
      r.frames.length === expected,
      `${tag} ${expected} frames encoded for the authored 3 s at ${fps} fps: the first keyframe's morph is a cut and adds none (got ${r.frames.length})`,
    );
    const clip = Buffer.from(r.clipB64, "base64");
    await checkOpening(tag, clip, fps);
    const stsz = clip.indexOf(Buffer.from("stsz"));
    const samples = stsz < 0 ? -1 : clip.readUInt32BE(stsz + 12);
    check(
      samples === expected,
      `${tag} the MP4 holds ${expected} samples (got ${samples})`,
    );
    const colour = clip.length > 0 ? spsColour(clip) : { error: "no clip" };
    check(
      colour.primaries === 1 &&
        colour.transfer === 1 &&
        colour.matrix === 1 &&
        colour.fullRange === 0,
      `${tag} SPS colour is BT.709 limited range (${JSON.stringify(colour)})`,
    );
    const pb =
      clip.length > 0
        ? await decodeClip(clip, [0.4, 1.5, 2.8])
        : { error: "no clip" };
    check(
      pb.error === undefined &&
        pb.frames.every(
          (f) =>
            f.cover >= DECODE_MIN_COVER &&
            Math.abs(f.at - f.t) <= 0.05 &&
            f.shown !== null,
        ),
      `${tag} the clip decodes to a picture at each sampled time, not a flat colour or a bare backdrop (${JSON.stringify(pb)})`,
    );
    check(
      pb.error === undefined && Math.abs(pb.duration - 3) <= 1 / fps + 1e-3,
      `${tag} the decoded clip lasts the authored 3 s (${String(pb.duration)} s)`,
    );
    const starts = r.posts.filter((p) => p.type === "start");
    check(
      starts.length === 1,
      `${tag} one flame session start (got ${starts.length})`,
    );
    // THE CUT: the clip opens on the first keyframe in its own renderer. A
    // lead-in morph from the editor's scene is Points frames, encoded
    // before the flame session posts its start.
    const firstStart = r.posts.findIndex((p) => p.type === "start");
    check(
      firstStart >= 0 && r.frames[0] > firstStart,
      `${tag} the clip opens on the first keyframe in Flame, with no Points lead-in (first start post ${firstStart}, first frame encoded after post ${r.frames[0]})`,
    );
    const sys = r.posts.filter((p) => p.type === "setSystem");
    // Per encoded frame: how many setSystem posts landed since the previous.
    const perFrame = r.frames.map(
      (n, i) =>
        r.posts
          .slice(i === 0 ? 0 : r.frames[i - 1], n)
          .filter((p) => p.type === "setSystem").length,
    );
    const firstBlock = perFrame.findIndex((n) => n > 0);
    const blockFrames = perFrame.slice(firstBlock);
    check(
      firstBlock > 0 && blockFrames.every((n) => n === 1),
      `${tag} exactly one setSystem per block frame (${blockFrames.length} block frames from frame ${firstBlock})`,
    );
    check(
      new Set(sys.map((p) => p.seed)).size === 1,
      `${tag} one reseed value across the block`,
    );
    const poses = sys.map((p) => p.pose);
    check(
      poses.every((p, i) => p !== null && (i === 0 || p !== poses[i - 1])),
      `${tag} the pose moves on every block frame`,
    );
    const [k1, k2] = r.cameras;
    const span = k2.radius - k1.radius;
    const depths = sys.map((p) =>
      p.projection === null ? NaN : depthAt(p.projection, k2.target),
    );
    const between = depths.filter(
      (d) => (d - k1.radius) / span > 0.05 && (d - k1.radius) / span < 0.95,
    ).length;
    const opens =
      sys[0]?.projection == null ? NaN : depthAt(sys[0].projection, k1.target);
    check(
      k2.radius / k1.radius >= VIEW_MIN_RATIO &&
        Math.abs(opens - k1.radius) < 1e-6 &&
        between >= fps / 3 &&
        Math.abs(depths.at(-1) - k2.radius) < 1e-6,
      `${tag} the camera glides between the saved distances ${k1.radius.toFixed(3)} -> ${k2.radius.toFixed(3)} (opens at ${opens.toFixed(3)}, ${between} frames between, lands at ${String(depths.at(-1)?.toFixed(3))})`,
    );
    if (dim === "3D") {
      check(
        sys.every((p) => !p.fourD && p.projection),
        `${tag} every commit carries a 3D projection`,
      );
      const palettes = [...new Set(sys.map((p) => p.palette))];
      check(
        palettes[0] === "spectrum" &&
          palettes.includes("ramp") &&
          palettes.at(-1) === "sunset",
        `${tag} look passes spectrum -> ramp -> sunset (${palettes.join(" -> ")})`,
      );
    } else {
      check(
        sys.every((p) => p.fourD && p.pose !== null && p.projection),
        `${tag} every commit carries the lifted 4D maps, a rotor and the orbit camera`,
      );
      check(
        sys[0]?.maps === 5 && sys.at(-1)?.maps === 8,
        `${tag} the map count moves 5 -> 8 (${sys[0]?.maps} -> ${sys.at(-1)?.maps})`,
      );
    }
  }

  if (!runFlame) {
    log(
      `skip   the Flame cases (${only !== null ? `--only=${only}` : "judged on SwiftShader: --mode=sw"})`,
    );
  }
  for (const c of !runFlame
    ? []
    : [
        {
          name: "3D",
          first: "default",
          second: "sierpinski",
          secondPalette: "sunset",
        },
        {
          name: "4D",
          first: "pentatope",
          second: "sixteenCell",
          secondPalette: "sunset",
        },
      ]) {
    const r = await runCase(page, c);
    const tag = `${c.name}:`;
    check(
      r.converged,
      `${tag} both keyframes converged in Flame before capture`,
    );
    check(r.flagged, `${tag} both rows show as a motion block`);
    check(
      r.cutDisabled === true,
      `${tag} the first row's morph field is disabled: the first keyframe is a cut`,
    );
    await checkClip(tag, r, { fps: 30, dim: c.name });

    // THE STOP: the document a leg adopts at launch is its arrival's, so
    // that is what a stop in mid-leg must leave the worker drawing.
    const stop = await stopMidLeg(page);
    const landsAt =
      stop.last?.projection == null
        ? NaN
        : depthAt(stop.last.projection, r.cameras[1].target);
    const arrivalMaps = r.posts.filter((p) => p.type === "setSystem").at(-1);
    check(
      stop.mid !== null &&
        stop.last.palette === c.secondPalette &&
        stop.last.maps === arrivalMaps?.maps &&
        Math.abs(landsAt - r.cameras[1].radius) < 1e-6,
      `${tag} stopped in mid-leg, the flame lands on the arriving keyframe (${String(stop.mid?.palette)} -> ${String(stop.last?.palette)}, ${String(stop.last?.maps)} maps, distance ${landsAt.toFixed(3)} of ${r.cameras[1].radius.toFixed(3)})`,
    );
    if (c.name !== "3D") continue;

    // The rate rows: the SAME authored 3D timeline re-exported through the
    // Timeline section's own Clip rate, at 15 and at 60 fps. (A fresh
    // authoring would not do: each one saves the keyframes' camera wherever
    // the turntable had got to.) Clip timing is authored milliseconds, so
    // every rate encodes 4 s, and frame j at `fps` sits at the virtual time
    // of 30 fps frame j*30/fps whenever that is a whole frame: 1000/15 and
    // 1000/60 are exactly twice and half 1000/30 in binary, so those times
    // are the same doubles up to the export's own origin, and the block
    // clock must give the same pose there. Only the exports' real-time
    // origins differ; the tolerance covers rounding at that magnitude.
    const at30 = framePoses(r);
    for (const fps of [15, 60]) {
      const tag = `3D@${fps}fps:`;
      const rf = { ...(await exportClip(page, fps)), cameras: r.cameras };
      await checkClip(tag, rf, { fps, dim: "3D" });
      let compared = 0;
      let worst = 0;
      framePoses(rf).forEach((pose, j) => {
        if ((j * 30) % fps !== 0) return;
        const other = at30[(j * 30) / fps];
        if (pose === null || other === undefined || other === null) return;
        compared++;
        for (let i = 0; i < pose.length; i++) {
          worst = Math.max(worst, Math.abs(pose[i] - other[i]));
        }
      });
      check(
        compared >= 30 && worst < 1e-6,
        `${tag} each block frame's pose matches the 30 fps export at the same time (${compared} frames, worst |diff| ${worst.toExponential(2)})`,
      );
    }
  }
  if (runFlame) {
    const r = await runFlameDipCase(page);
    await checkFlameDipClip("Flame dip:", r);
    for (const reverse of [false, true]) {
      const live = await browser.newPage({
        ignoreHTTPSErrors: true,
        viewport: { width: 420, height: 300 },
      });
      live.on("pageerror", (e) => pageErrors.push(e.message));
      try {
        await live.addInitScript(watchLiveFlameDip);
        const { converged, flagged, departure, backdrop, incoming, arrival } =
          await playFlameDip(live, reverse);
        check(
          converged &&
            flagged &&
            backdrop < 80 &&
            departure > backdrop + 80 &&
            incoming > backdrop + 40 &&
            arrival > incoming + 20,
          `live Flame dip ${reverse ? "4D to 3D" : "3D to 4D"} fades both pictures (peak levels ${departure}, ${backdrop}, ${incoming}, ${arrival})`,
        );
      } finally {
        await live.close();
      }
    }
  }
  if (runSurface) {
    // The Surface cases run in a browser of their own: the real driver's
    // through the shared launcher, SwiftShader's a fresh launch at the
    // small canvas its cases need (the header): the export encodes the
    // canvas, and every exported Surface frame is a full-quality trace.
    const real = mode !== "sw";
    const surfaceBrowser = real
      ? await launchSurfaceBrowser(mode)
      : await chromium.launch({
          executablePath: chromium.executablePath(),
          headless: true,
          args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
        });
    try {
      const fps = SURFACE_FPS;
      for (const c of ["fold", "carve", "light"].includes(only)
        ? []
        : SURFACE_CASES[real ? "x11" : "sw"]) {
        if (c.gpuFault && !unsafe4dWebgl) {
          log(
            `skip   ${c.name}: it has page-faulted this GPU (radeonsi driver defect); --unsafe-4d-webgl runs it`,
          );
          continue;
        }
        const t0 = Date.now();
        // A context per case, so each is a fresh visitor. The saved
        // document carries scene content a preset load keeps, in storage
        // and in the URL hash, which outranks storage. The balloon echo is
        // one such field: inherited, it rides the first two keyframes and
        // every block frame traces it.
        const context = await surfaceBrowser.newContext({
          ignoreHTTPSErrors: true,
          viewport: real
            ? { width: 960, height: 540 }
            : c.preset === "swirlPentatope"
              ? { width: 128, height: 80 }
              : { width: 160, height: 100 },
        });
        const sp = await context.newPage();
        sp.on("pageerror", (e) => pageErrors.push(e.message));
        // A heartbeat, so a slow software case shows where it is.
        const beat = setInterval(() => {
          sp.evaluate(() => {
            const s = window.__surfaceState?.();
            const n = window.__encodes
              ? Math.max(
                  0,
                  ...[...window.__encodes.values()].map((e) => e.length),
                )
              : 0;
            return s
              ? `${s.mode}/${s.engine} session ${s.session} encodes ${n} ` +
                  `swaps ${s.motionBlockSwaps} block ${s.motionBlock ? (s.motionBlock.leg ? "leg" : "hold") : "-"} ` +
                  `${document.getElementById("surfaceProgress")?.textContent?.trim() ?? ""}`
              : "booting";
          })
            .then((line) =>
              log(
                `  ${c.name} @${Math.round((Date.now() - t0) / 1000)} s: ${line}`,
              ),
            )
            .catch(() => {});
        }, 30000);
        try {
          const r = await runSurfaceCase(sp, { ...c, fps });
          await checkSurfaceClip(`${c.name}:`, r, {
            fps,
            engine: c.engine,
            mapEdit: c.mapEdit,
          });
        } finally {
          clearInterval(beat);
          await context.close();
        }
        log(`${c.name}: case took ${Math.round((Date.now() - t0) / 1000)} s`);
      }
      const key = real ? "x11" : "sw";
      const linkCases = [
        ...(only === "carve" || only === "light"
          ? []
          : SURFACE_FOLD_CASES[key]),
        ...(only === "fold" || only === "light"
          ? []
          : SURFACE_CARVE_CASES[key]),
        ...(only === "fold" || only === "carve"
          ? []
          : SURFACE_LIGHT_CASES[key]),
      ];
      for (const c of linkCases) {
        const t0 = Date.now();
        const context = await surfaceBrowser.newContext({
          ignoreHTTPSErrors: true,
          viewport: real
            ? { width: 960, height: 540 }
            : { width: 160, height: 100 },
        });
        const sp = await context.newPage();
        sp.on("pageerror", (e) => pageErrors.push(e.message));
        try {
          const r = await runSurfaceLinkCase(sp, { ...c, fps });
          if (c.carve !== undefined) {
            await checkSurfaceCarveClip(`${c.name}:`, r, { ...c, fps });
          } else if (c.light) {
            await checkSurfaceLightClip(`${c.name}:`, r, { ...c, fps });
          } else {
            await checkSurfaceFoldClip(`${c.name}:`, r, {
              fps,
              engines: c.engines,
              enters: c.enters,
            });
          }
        } finally {
          await context.close();
        }
        log(`${c.name}: case took ${Math.round((Date.now() - t0) / 1000)} s`);
      }
    } finally {
      await surfaceBrowser.close();
    }
  }
  check(
    pageErrors.length === 0,
    `no page errors${pageErrors.length ? `: ${pageErrors.join(" | ")}` : ""}`,
  );
} finally {
  await browser.close();
}

log(failed === 0 ? "PASS" : `${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
