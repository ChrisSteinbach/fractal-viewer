/**
 * MEASUREMENT PROBE — which engine should a continuous-motion Surface block
 * prefer for a FOLD-FREE, UNLIT 3D system when a WebGPU adapter exists?
 *
 * Today's routing sends that shape to the WebGL tracer (main.ts's
 * `surfaceComputeEligible`: no folds, no fold final, no lighting rig, at most
 * SURFACE_MAX_MAPS records), and that arm's speed leans on the empty-space
 * grid. A block cannot have the grid: its floors bound the DE they were built
 * from, so the in-place retarget drops it and refuses late builds — a block
 * leg marches GRIDLESS for its whole life. So the question is not "WebGL or
 * compute" in general but "WebGL WITHOUT its grid, or compute", with today's
 * gridded WebGL as the reference row.
 *
 * Three arms per scene, each FORCED, one fresh session per cell (the
 * slice-cliff probe's shape): `gl` = `?surfacegl` (WebGL, grid on — today),
 * `glNoGrid` = `?surfacegl&surfacegrid=0` (WebGL, grid refused — a block
 * leg), `compute` = `?surfacecompute` (compute, gridless by design). Each cell
 * enters Surface mode and waits for the entry settle (on `gl`, a settle traced
 * after the grid landed), then times `--nudges` discrete keyboard orbit steps
 * from keypress to the completed preview and to the completed full-quality
 * settle, reading the `?surfacestate` latch. A nudge is a fresh full render
 * of a moved scene — what every block frame is: the settle is the price
 * class of an EXPORT frame (drawn at full quality), the preview that of a
 * LIVE one. The medians print.
 *
 * Usage (needs a real display and a served production build; check the
 * renderer line first — see AGENTS.md on the X cookie):
 *   npm run build && npm run preview &
 *   node scripts/surface-block-route.probe.mjs [url] [--display=:0]
 *     [--arms=gl,glNoGrid,compute] [--scenes=default,sierpinski,menger]
 *     [--repeat=2] [--nudges=5] [--timeout=120]
 *
 * Prints one line per cell. Exit 0 always — an instrument, not a gate.
 *
 * MEASURED (RX 7900 XTX, six fold-free presets of 4-20 maps, two cells
 * each): dropping the grid moved the WebGL settle -16% to +16% (gridless
 * faster on four), and compute's settle cost 1.09-1.69x the gridless WebGL
 * one, so a block on these shapes stays on WebGL. Read the settle column
 * only: preview pairs swung up to 27% and entry pairs up to 2.5x. The table
 * and the reasoning live in docs/surface-compute-renderer.md.
 */
import process from "node:process";
import { chromium } from "playwright-core";
import { guardFreshDist } from "./lib/dist-freshness.mjs";
import { contendedReason, quietBaseline } from "./lib/machine-quiet.mjs";

const args = process.argv.slice(2);
const BASE = (
  args.find((a) => !a.startsWith("--")) ?? "https://localhost:4173"
).replace(/\/+$/, "");
const flag = (name, fallback) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const DISPLAY = flag("display", ":0");
const ARMS = flag("arms", "gl,glNoGrid,compute").split(",");
const SCENES = flag("scenes", "default,sierpinski,menger").split(",");
const REPEAT = Number(flag("repeat", "2"));
const TIMEOUT_MS = Number(flag("timeout", "120")) * 1000;
const NUDGES = Number(flag("nudges", "5"));
await guardFreshDist({ url: BASE });

const QUERY = {
  gl: "?surfacestate&surfacegl",
  glNoGrid: "?surfacestate&surfacegl&surfacegrid=0",
  compute: "?surfacestate&surfacecompute",
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Choose a preset from the panel's menu (escape-family.verify.mjs's path):
 * the document hash changing is the only reliable "it landed" signal. */
async function loadPreset(page, key) {
  await page.evaluate(() => {
    const sel = document.getElementById("presetSelect");
    const details = sel?.closest("details");
    if (details && !details.open) details.open = true;
  });
  const before = await page.evaluate(() => location.hash);
  await page.selectOption("#presetSelect", key);
  await page.waitForFunction(
    (h) => location.hash !== h && location.hash !== "",
    before,
    { timeout: 15_000 },
  );
}

/** Poll the `?surfacestate` latch until `done(state)` holds or `ms` pass. */
async function until(page, ms, done) {
  const deadline = Date.now() + ms;
  for (;;) {
    const st = await page.evaluate(() =>
      window.__surfaceState ? window.__surfaceState() : null,
    );
    if (st && done(st)) return st;
    if (Date.now() > deadline) return null;
    await sleep(40);
  }
}

const median = (xs) => {
  const s = xs.filter((x) => x !== null).sort((a, b) => a - b);
  return s.length === 0 ? null : s[Math.floor(s.length / 2)];
};

async function cell(browser, scene, arm) {
  const ctx = await browser.newContext({
    viewport: { width: 1024, height: 640 },
    ignoreHTTPSErrors: true,
    // Auto-motion boots off, so no orbit drift re-arms the frame and the
    // settle latch can close.
    reducedMotion: "reduce",
  });
  const page = await ctx.newPage();
  const out = {
    scene,
    arm,
    engine: null,
    grid: null,
    entrySettleMs: null,
    nudgePreviewMs: null,
    nudgeSettleMs: null,
    note: "",
  };
  try {
    await page.goto(`${BASE}/${QUERY[arm]}`, {
      waitUntil: "domcontentloaded",
      timeout: 60_000,
    });
    await page.waitForSelector("#modeSurfaceBtn", { timeout: 30_000 });
    if (scene !== "default") await loadPreset(page, scene);
    await sleep(1500);
    const disabled = await page.getAttribute("#modeSurfaceBtn", "disabled");
    if (disabled !== null) {
      out.note = "Surface refused";
      return out;
    }
    const t0 = Date.now();
    await page.click("#modeSurfaceBtn");
    // Entry: settle, and on the gridded arm settle WITH the grid — its
    // arrival invalidates, so "settled and a grid installed" can only be a
    // settle traced after the grid landed.
    const entry = await until(
      page,
      TIMEOUT_MS,
      (st) => st.settled && (arm !== "gl" || st.grid !== null),
    );
    if (entry === null) {
      out.note = "ENTRY TIMEOUT";
      return out;
    }
    out.entrySettleMs = Date.now() - t0;
    out.engine = entry.engine;
    out.grid = entry.grid ? "on" : "off";
    // The steady-state price of a fresh full render of a moved scene — what
    // every block frame is: one discrete keyboard orbit step (no inertia),
    // timed from the keypress to the completed preview and to the settle.
    const previews = [];
    const settles = [];
    for (let n = 0; n < NUDGES; n++) {
      await page.evaluate(() =>
        document.querySelector("#container canvas")?.focus(),
      );
      const k0 = Date.now();
      await page.keyboard.press(n % 2 === 0 ? "ArrowLeft" : "ArrowRight");
      const dropped = await until(page, 3000, (st) => !st.settled);
      if (dropped === null) {
        out.note = `${out.note} NO-INVALIDATION`.trim();
        break;
      }
      let previewAt = null;
      const settled = await until(page, TIMEOUT_MS, (st) => {
        if (previewAt === null && !st.previewActive) previewAt = Date.now();
        return st.settled;
      });
      if (settled === null) {
        out.note = `${out.note} NUDGE TIMEOUT`.trim();
        break;
      }
      previews.push(previewAt === null ? null : previewAt - k0);
      settles.push(Date.now() - k0);
    }
    out.nudgePreviewMs = median(previews);
    out.nudgeSettleMs = median(settles);
  } catch (err) {
    out.note = `${out.note} ERR ${String(err).slice(0, 120)}`.trim();
  } finally {
    await ctx.close();
  }
  return out;
}

const quiet = await quietBaseline(console.error);
const contended = contendedReason(quiet);
if (contended) {
  console.error(
    `UNCERTIFIED: another process was already on the GPU — ${contended};` +
      " do not read this run's cost rows.",
  );
}
const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  headless: false,
  env: { ...process.env, DISPLAY },
  args: [
    "--ignore-certificate-errors",
    "--enable-unsafe-webgpu",
    "--enable-features=Vulkan",
  ],
});
const probe = await browser.newPage();
await probe.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
const renderer = await probe.evaluate(() => {
  const gl = document.createElement("canvas").getContext("webgl2");
  const ext = gl?.getExtension("WEBGL_debug_renderer_info");
  return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : String(!!gl);
});
const adapter = await probe.evaluate(async () => {
  const a = await navigator.gpu?.requestAdapter();
  if (!a) return null;
  const info = a.info ?? {};
  return [info.vendor, info.architecture, info.description]
    .filter(Boolean)
    .join(" ");
});
await probe.close();
console.log(`WebGL renderer: ${renderer}`);
console.log(`WebGPU adapter: ${String(adapter)}`);

for (const scene of SCENES) {
  for (const arm of ARMS) {
    for (let i = 0; i < REPEAT; i++) {
      const r = await cell(browser, scene, arm);
      console.log(
        `${scene.padEnd(11)} ${arm.padEnd(9)} #${String(i + 1)}` +
          `  engine ${String(r.engine).padEnd(8)} grid ${String(r.grid).padEnd(4)}` +
          `  entry ${String(r.entrySettleMs ?? "-").padStart(6)}ms` +
          `  nudge preview ${String(r.nudgePreviewMs ?? "-").padStart(6)}ms` +
          `  settle ${String(r.nudgeSettleMs ?? "-").padStart(6)}ms  ${r.note}`,
      );
    }
  }
}
await browser.close();
