#!/usr/bin/env node
/**
 * CPU noise calibration for exact finite-tiling GPU-bench scenarios.
 *
 * Run: node scripts/flame-tiling-symmetry-noise.probe.mjs
 * Optional: --url=https://localhost:5173 --chrome=/path/to/chrome --out=DIR
 * --scenario=tiling-balloon-3d|tiling-balloon-4d selects a Balloon fixture;
 * the default remains tiling-symmetry-4d. --controls=NAME,NAME selects from
 * that fixture's supported missing-feature controls (all by default).
 * --seeds=4 adds two fixed independent seeds and reports all six pairs;
 * the default remains the original two seeds. Every run has the scenario's own N.
 *
 * A private Vite server and headless browser load Flame's page without autorun.
 * The browser's response for gpu-bench/flame-runs.ts receives a diagnostic
 * closure over its existing buildEngines/cpuChunk/downsample/tonemap/diff/TV
 * functions. No source file, framing formula, renderer math or threshold is
 * modified. navigator.gpu is disabled before loading, so this never creates
 * a GPU backend or runs a GPU workload.
 *
 * The default invocation makes three exact 50,331,648-iteration CPU runs
 * using the benchmark's 2M chunks:
 * seeds 0xc0ffee and 0xbadcafe, then an order-1 negative control at 0xc0ffee.
 * The negative control changes ONLY prepare4D's prepared orbit symmetry
 * (gpu-bench/flame-engines.ts);
 * its explorer cloud, camera, rotor, palette, slice and tiling plan still
 * derive from the untouched scenario. The hook fails closed if that precise
 * constructor call is no longer recognizable. Output records both modules'
 * digests, the scenario and benchmark constants, per-run counters, ordinary
 * noise and dropped-symmetry metrics, plus PNGs from the real tone mapper.
 *
 * One seed pair measures a noise floor; it is not a confidence interval and
 * does not on its own authorize changing a production acceptance threshold.
 * Balloon controls keep the original camera, rotor, bounds, palette and
 * orbit. echo-disabled sets only the echo weight to zero, preserving the
 * split rotor/camera path; tiling-disabled removes only the image plan.
 * Raw mass and RGB totals expose the visible echo's branch contribution.
 *
 * MEASURED default symmetry fixture, 2026-09-08, complete N and 960x540:
 * - CPU seed pair: RGB MAE 2.1311670525, density TV 0.0528759543,
 *   signed RGB bias [-0.0067766, -0.0136921, -0.0167438].
 * - Same-camera symmetry-disabled control: MAE 12.8491628086,
 *   TV 0.3107128496, bias [4.1965837, 8.3945139, 10.5080845].
 * - The preceding AMD CPU/GPU agreement row measured MAE 2.13077 and
 *   TV 0.0528124: its failure against the historic default MAE 1.0 matched
 *   this independently measured CPU noise, rather than dropped symmetry.
 * The owning scenario subsequently chose MAE 4.5 (the next half-unit above
 * twice this floor) and TV 0.12, keeping global bias 0.3. Both controls are
 * well separated by those bars. This instrument does not set those bars,
 * does not qualify other defects, and its one seed pair remains one pair.
 *
 * MEASURED finite Balloon fixtures, 2026-09-08, same complete N and display:
 * - 3D --seeds=4: six CPU pairs span MAE 1.788562886–1.794555041 and
 *   TV 0.019130075–0.019262639; max signed bias magnitude is 0.027139275.
 *   Missing echo / tiling: MAE 12.190796682 / 8.651343236, TV
 *   0.131799819 / 0.180161414. The initial CPU/GPU MAE 1.858919753 and
 *   TV 0.020664887 track sampling noise; the new row calibrated MAE 4 and
 *   TV 0.04 against these CPU measurements, retaining global bias 0.3.
 * - 4D --seeds=2: CPU MAE 0.006802984, TV 0.002836588. Missing echo /
 *   tiling: MAE 2.776145190 / 4.780133745, TV 0.485980002 / 0.999438158.
 *   Both missing features fail the unchanged MAE 1 and signed-bias bars.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { chromium } from "./lib/browser.mjs";
import { createServer } from "vite";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = new Map(
  process.argv.slice(2).map((arg) => {
    const at = arg.indexOf("=");
    if (!arg.startsWith("--") || at < 0)
      throw new Error(`Expected --name=value, got ${arg}`);
    return [arg.slice(2, at), arg.slice(at + 1)];
  }),
);
for (const name of args.keys()) {
  if (!["url", "chrome", "out", "scenario", "controls", "seeds"].includes(name))
    throw new Error(`Unknown option --${name}`);
}
const supportedControls = {
  "tiling-symmetry-4d": ["symmetry-disabled"],
  "tiling-balloon-3d": ["echo-disabled", "tiling-disabled"],
  "tiling-balloon-4d": ["echo-disabled", "tiling-disabled"],
};
const scenarioName = args.get("scenario") ?? "tiling-symmetry-4d";
if (!Object.hasOwn(supportedControls, scenarioName))
  throw new Error(`Unsupported scenario ${scenarioName}`);
const controls = args.has("controls")
  ? args.get("controls").split(",")
  : supportedControls[scenarioName];
if (
  controls.length === 0 ||
  new Set(controls).size !== controls.length ||
  controls.some((name) => !supportedControls[scenarioName].includes(name))
) {
  throw new Error(`Unsupported or repeated control for ${scenarioName}`);
}
const seedCount = Number(args.get("seeds") ?? 2);
if (seedCount !== 2 && seedCount !== 4)
  throw new Error("--seeds must be 2 or 4");
const seeds = [0xc0ffee, 0xbadcafe, 0x12345678, 0x9e3779b9].slice(0, seedCount);
const out = path.resolve(
  ROOT,
  args.get("out") ??
    (scenarioName === "tiling-symmetry-4d"
      ? "scripts/out/flame-tiling-symmetry-noise"
      : `scripts/out/${scenarioName}-noise`),
);
const digest = (text) => createHash("sha256").update(text).digest("hex");
const source = {};
let vite;
let browser;

const diagnostic = String.raw`
window.__FLAME_SYMMETRY_NOISE_RUN__ = async function () {
  const scenarioName = ${JSON.stringify(scenarioName)};
  const controls = ${JSON.stringify(controls)};
  const seeds = ${JSON.stringify(seeds)};
  const def = SCENARIOS.find((scenario) => scenario.name === scenarioName);
  if (!def) throw new Error("Exact finite-tiling scenario missing");
  if (scenarioName === "tiling-symmetry-4d" && def.kind !== "4d") throw new Error("Exact 4D symmetry scenario changed dimension");
  if (scenarioName.startsWith("tiling-balloon-") && (!def.balloonEcho || !def.pointTilingPlan)) throw new Error("Exact Balloon fixture lost a required feature");
  if (CPU_CHUNK_ITERATIONS !== 2000000 || DISPLAY_WIDTH !== 960 || DISPLAY_HEIGHT !== 540) {
    throw new Error("Benchmark resolution changed; requalify this calibration");
  }
  const wanted = resolveEqualNCalls(def.equalNCalls, null) * EQUAL_N_CALL_ITERATIONS;
  const results = [];
  const runs = [
    ...seeds.map((seed) => ({ name: "cpu-" + seed.toString(16), seed, control: null })),
    ...controls.map((control) => ({ name: control, seed: 0xc0ffee, control })),
  ];
  for (const run of runs) {
    window.__FLAME_SYMMETRY_NOISE_DISABLE__ = run.control === "symmetry-disabled";
    const runDef = run.control === "echo-disabled"
      ? { ...def, balloonEcho: { ...def.balloonEcho, weight: 0 } }
      : run.control === "tiling-disabled"
        ? { ...def, pointTilingPlan: undefined }
        : def;
    const engines = buildEngines(runDef);
    window.__FLAME_SYMMETRY_NOISE_DISABLE__ = false;
    const rng = mulberry32(run.seed);
    let histogram;
    let iterations = 0;
    const start = performance.now();
    console.log("[symmetry-noise] starting " + run.name);
    while (iterations < wanted) {
      const n = Math.min(CPU_CHUNK_ITERATIONS, wanted - iterations);
      histogram = engines.cpuChunk(n, histogram, rng);
      iterations += n;
      console.log("[symmetry-noise] " + run.name + " " + iterations + "/" + wanted);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    const display = downsampleFlame(histogram, DISPLAY_WIDTH, DISPLAY_HEIGHT, FLAME_FILTER_RADIUS);
    const image = tonemapFlame(display, TONEMAP_PARAMS);
    const canvas = document.createElement("canvas");
    canvas.width = DISPLAY_WIDTH;
    canvas.height = DISPLAY_HEIGHT;
    drawImage(canvas, image);
    const sumRGB = [0, 0, 0];
    for (let i = 0; i < histogram.sumRGB.length; i += 3) {
      sumRGB[0] += histogram.sumRGB[i];
      sumRGB[1] += histogram.sumRGB[i + 1];
      sumRGB[2] += histogram.sumRGB[i + 2];
    }
    results.push({
      ...run, disableSymmetry: run.control === "symmetry-disabled",
      iterations, elapsedMs: performance.now() - start,
      hitMass: histogram.hitMass, maxHits: histogram.maxHits,
      sumRGB, meanRGB: sumRGB.map((sum) => sum / histogram.hitMass),
      tiling: histogram.pointTiling ?? null,
      display, image, dataUrl: canvas.toDataURL("image/png"),
    });
    console.log("[symmetry-noise] completed " + run.name);
    if (results.length === 2) {
      console.log("[symmetry-noise] first CPU pair " + JSON.stringify(compare(results[0], results[1])));
    }
  }
  function compare(a, b) {
    const diff = buildDiffImage(a.image, b.image, DISPLAY_WIDTH, DISPLAY_HEIGHT);
    return {
      maeRGB: diff.maeRGB, biasRGB: diff.biasRGB, maxAbs: diff.maxAbs,
      densityTv: hitDensityTotalVariation(a.display, b.display),
    };
  }
  const controlMetrics = Object.fromEntries(results.filter((run) => run.control !== null).map((run) => [run.control, compare(results[0], run)]));
  const pairwiseNoise = [];
  for (let i = 0; i < seeds.length; i++) {
    for (let j = i + 1; j < seeds.length; j++) {
      pairwiseNoise.push({ a: results[i].name, b: results[j].name, ...compare(results[i], results[j]) });
    }
  }
  const source = results.find((run) => run.control === "echo-disabled");
  const echoMass = source ? results[0].hitMass - source.hitMass : null;
  const echoRGB = source ? results[0].sumRGB.map((sum, channel) => sum - source.sumRGB[channel]) : null;
  return {
    scenario: { ...def, ...(def.kind === "4d" ? { system: def.system() } : {}), pointTilingPlan: {
      kind: def.pointTilingPlan.kind,
      dimension: def.pointTilingPlan.dimension,
      tiling: def.pointTilingPlan.tiling,
    } },
    constants: { DISPLAY_WIDTH, DISPLAY_HEIGHT, CPU_CHUNK_ITERATIONS, iterations: wanted, FLAME_FILTER_RADIUS, TONEMAP_PARAMS },
    noise: compare(results[0], results[1]),
    pairwiseNoise,
    controls: controlMetrics,
    ...(controlMetrics["symmetry-disabled"] ? { droppedSymmetry: controlMetrics["symmetry-disabled"] } : {}),
    ...(source ? { branches: {
      sourceMass: source.hitMass, echoMass,
      echoToSourceMass: echoMass / source.hitMass,
      sourceRGB: source.sumRGB, echoRGB,
      echoMeanRGB: echoRGB.map((sum) => sum / echoMass),
    } } : {}),
    runs: results.map(({ display, image, ...run }) => run),
    gpuAvailable: navigator.gpu !== undefined,
  };
};
`;

function withSymmetrySwitch(code) {
  const start = code.indexOf("function prepare4D(def");
  const call = code.indexOf("const prepared4 = prepareChaosGame4(", start);
  const end = code.indexOf(");", call);
  if (start < 0 || call < start || end < call)
    throw new Error("Cannot locate exact prepare4D orbit constructor");
  const original = code.slice(call, end);
  if (original.split("def.symmetry").length !== 2)
    throw new Error(
      "prepare4D orbit symmetry no longer has one isolated argument",
    );
  const replacement = original.replace(
    "def.symmetry",
    "window.__FLAME_SYMMETRY_NOISE_DISABLE__ ? { ...def.symmetry, order: 1, twist: 0 } : def.symmetry",
  );
  return code.slice(0, call) + replacement + code.slice(end);
}
/** What the browser gets instead of these two modules. */
const instrumented = {
  "flame-engines.ts": withSymmetrySwitch,
  "flame-runs.ts": (code) => `${code}\n${diagnostic}`,
};

try {
  await mkdir(out, { recursive: true });
  let baseUrl = args.get("url");
  if (!baseUrl) {
    process.chdir(ROOT);
    vite = await createServer({
      configFile: path.join(ROOT, "vite.config.ts"),
      server: { host: "127.0.0.1", port: 5199, strictPort: true },
    });
    await vite.listen();
    baseUrl = vite.resolvedUrls.local[0];
  }
  browser = await chromium.launch({
    executablePath:
      args.get("chrome") ?? process.env.CHROME_PATH ?? "/usr/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
  });
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "gpu", {
      configurable: false,
      value: undefined,
    });
  });
  for (const [file, instrument] of Object.entries(instrumented)) {
    const sourcePath = path.join(ROOT, "src/app/gpu-bench", file);
    const sourceHash = digest(await readFile(sourcePath));
    await context.route(`**/gpu-bench/${file}*`, async (route) => {
      const response = await route.fetch();
      const code = await response.text();
      if (source[file]) throw new Error(`${file} was loaded twice`);
      source[file] = { sourceHash, transformedHash: digest(code) };
      await route.fulfill({
        response,
        body: instrument(code),
        contentType: "text/javascript",
      });
    });
  }
  const page = await context.newPage();
  page.on("console", (message) => {
    if (message.text().startsWith("[symmetry-noise]"))
      console.log(message.text());
  });
  page.on("pageerror", (error) =>
    console.error("[symmetry-noise] browser error:", error.message),
  );
  const url = new URL(
    "gpu-bench/flame.html",
    baseUrl.endsWith("/") ? baseUrl : baseUrl + "/",
  );
  url.searchParams.set("scenarios", scenarioName);
  await page.goto(url.href, { waitUntil: "networkidle", timeout: 60_000 });
  await page.waitForFunction(
    () => typeof window.__FLAME_SYMMETRY_NOISE_RUN__ === "function",
    undefined,
    { timeout: 60_000 },
  );
  if (Object.keys(source).length !== 2)
    throw new Error(`Only ${Object.keys(source)} was instrumented`);
  console.log("[symmetry-noise] CPU CALIBRATION START; GPU disabled");
  const result = await page.evaluate(() =>
    window.__FLAME_SYMMETRY_NOISE_RUN__(),
  );
  if (result.gpuAvailable)
    throw new Error("GPU was available in the CPU-only diagnostic");
  for (const run of result.runs) {
    const file = `${run.name}.png`;
    await writeFile(
      path.join(out, file),
      Buffer.from(run.dataUrl.split(",")[1], "base64"),
    );
    delete run.dataUrl;
    run.image = file;
  }
  result.source = source;
  result.finishedAt = new Date().toISOString();
  result.method =
    "Existing benchmark buildEngines/cpuChunk in 2M chunks, exact budget, own mulberry32 seeds, existing downsample/tonemap/diff/TV; controls preserve original camera/rotor/bounds and change only prepared orbit symmetry, echo weight, or the image plan as explicitly selected.";
  await writeFile(
    path.join(out, "results.json"),
    JSON.stringify(result, null, 2) + "\n",
  );
  console.log(
    JSON.stringify(
      {
        noise: result.noise,
        pairwiseNoise: result.pairwiseNoise,
        droppedSymmetry: result.droppedSymmetry,
        controls: result.controls,
        branches: result.branches,
        runs: result.runs.map(({ tiling, ...run }) => run),
        output: out,
      },
      null,
      2,
    ),
  );
  console.log("[symmetry-noise] CPU CALIBRATION END");
} finally {
  await browser?.close();
  await vite?.close();
}
