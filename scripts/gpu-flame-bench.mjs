#!/usr/bin/env node
/**
 * Runs the graphics comparison: visits its pages (src/app/gpu-bench/, one for each
 * renderer) in a real Chrome, waits until each has compared the GPU with the CPU,
 * and saves results.json and pictures. Exit code 0 only when every page says that
 * the two agree; 1 when one says that they do not; 2 when one compared nothing (no
 * WebGPU, or a device that was not to be trusted), which is no success either.
 *
 * Usage:
 *   node scripts/gpu-flame-bench.mjs
 *     [--flame-only | --glass-only | --real-light-only | --surface-only]
 *     [--surface]
 *     [--duration=4] [--scenarios=a,b] [--shard=i/n] [--backend-smoke]
 *     [--equal-n-calls=k] [--seed=s]   (noise-floor measurement only)
 *     [--url=https://host:port] [--headed] [--display=:0]
 *     [--chrome=/path/to/chrome] [--swiftshader]
 *     [--out=bench-results] [--diagnostics]
 *     [--surface-widths=12,4] [--surface-timing-widths=12,8,6,4]
 *     [--surface-variants=shared,private] [--surface-wg=32]
 *     [--surface-size=320x180] [--surface-cap-ms=120000]
 *     [--surface-systems=all|synthetic] [--surface-timing=0|1]
 *     [--surface-force=1] [--surface-shade-width=1,4]
 *     [--surface-aff4-sweep=1] [--surface-plane-frame=1]
 *     [--surface-canary-trip=N] [--surface-sphere-inversion-only=1]
 *     [--surface-transport-only=sphereInversion]
 *
 * Without a choice it visits Flame's, Glass's and Real light's page, and with
 * `--surface` Surface's too. `--scenarios`, `--shard` and `--backend-smoke` ask for
 * a part of Flame's and visit nothing else; what they leave out:
 * src/app/gpu-bench/flame-page.ts. The backend smoke never stands in for the
 * comparison. The `--surface-*` options go to Surface's page as they are (defaults
 * and meanings: src/app/gpu-bench/surface-config.ts).
 *
 * `--display=<d>` launches HEADED Chrome against a real X display (the
 * fold-width-sweep.mjs x11 recipe: DISPLAY in the env, no --headless=new,
 * --ozone-platform=x11, --no-sandbox) so the WebGPU adapter is the real driver
 * instead of SwiftShader — the mode the surface timing sweep is meant to run in. The
 * WebGL --use-gl/--use-angle flags are deliberately NOT added: WebGPU goes
 * through Vulkan independently of ANGLE.
 * Hardware runs create an unfocused, minimized window; add --headed to keep
 * it visible. Screenshots and the benchmark's viewport still work minimized.
 *
 * `--chrome=bundled` launches the Playwright-BUNDLED Chromium (the same
 * hermetic browser the WebGL smoke test uses) instead of a system Chrome —
 * the right choice on CI, where /usr/bin/google-chrome may not exist and the
 * bundled chrome-linux64 is the build known to ship libvk_swiftshader.so.
 * `--swiftshader` forces the WebGPU adapter onto SwiftShader (Chrome's
 * bundled software Vulkan), so a GPU-less runner still executes the REAL
 * WGSL kernels — slowly, but bit-faithfully — instead of skipping the
 * agreement check. Together they are the CI invocation (see the
 * gpu-agreement workflow, .github/workflows/gpu-agreement.yml).
 *
 * `--diagnostics` additionally saves partial-results.json once per second,
 * browser-events.jsonl (including exit code/signal and page crashes), and
 * browser-stderr.log. For launch-time stderr, repeat without --diagnostics
 * using DEBUG=pw:browser (Playwright server launch does not stream it).
 * Diagnostics use a loopback-only Playwright browser server to expose the
 * child process. A partial result is evidence, never a completed gate.
 *
 * Without --url, this spawns `npm run dev` itself and tears it down when
 * done (including on error) — the whole point being a one-shot
 * `node scripts/gpu-flame-bench.mjs` with no other setup.
 */
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { chromium } from "./lib/browser.mjs";
import { startDevServer } from "./lib/dev-server.ts";
import { startBenchDiagnostics } from "./gpu-bench-diagnostics.ts";
import { contendedReason, quietBaseline } from "./lib/machine-quiet.mjs";
import {
  exitCodeOf,
  judgePage,
  pagesToVisit,
  pageWait,
} from "../src/app/gpu-bench/runner-pages.ts";
import { waitForBenchCompletion } from "../src/app/gpu-bench/runner-wait.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

const DEFAULT_CHROME = "/usr/bin/google-chrome";

/** `--surface-*` passthrough flags → the page's URL params (defaults and
 * semantics live in src/app/gpu-bench/surface-config.ts's parseSurfaceConfig). */
const SURFACE_PASSTHROUGH_FLAGS = {
  "surface-widths": "surfaceWidths",
  "surface-timing-widths": "surfaceTimingWidths",
  "surface-variants": "surfaceVariants",
  "surface-size": "surfaceSize",
  "surface-cap-ms": "surfaceCapMs",
  "surface-systems": "surfaceSystems",
  "surface-timing": "surfaceTiming",
  "surface-wg": "surfaceWg",
  "surface-force": "surfaceForce",
  // Shade A/B leg: comma list of cheap shade-probe widths to
  // measure against the shipped full-width baseline (e.g. "1,4"); absent =
  // the leg is skipped (see parseSurfaceConfig's doc).
  "surface-shade-width": "surfaceShadeWidth",
  // 4D kernel-cost opt-in leg: "1" times the affine4 eval kernel per
  // kaleidoscope order (1,2,3,4,6), slab vs no-slab; absent/anything else
  // = the leg is skipped (see runSurfaceAff4SweepLeg's doc).
  "surface-aff4-sweep": "surfaceAff4Sweep",
  // Opt-in leg: "1" renders one extra end-to-end frame through a
  // groundPlane:true kernel and checks it against a strided CPU
  // sanity march in hit- AND plane-rate terms; absent/anything else = the
  // leg is skipped (see runSurfaceComputeFramePlaneLeg's doc).
  // Deliberately NOT in the `surfaceHeavyLeg` timeout list below: it is one
  // cheap affine frame, and listing it there would claim a cost it does not
  // have.
  "surface-plane-frame": "surfacePlaneFrame",
  // Synthetic device-sanity trip at the Nth canary check — a
  // rehearsal of the "device-unreliable" verdict path; absent = the canary
  // runs for real (see createSurfaceCanary's doc).
  "surface-canary-trip": "surfaceCanaryTrip",
  // Run only the sphere-inversion legs (iteration and cost sweeps); the
  // section verdict is then "fail" or "skipped", never "pass".
  "surface-sphere-inversion-only": "surfaceSphereInversionOnly",
  // Exact sphere agreement only. A partial sweep cannot certify the full section.
  "surface-transport-only": "surfaceTransportOnly",
  // With --surface-sphere-inversion-only: the curved-glass starters'
  // renderer envelope and depth curve (measured, not gated; minutes of
  // settles, so it rides the heavy-leg wait cap below).
  "surface-si-glass-envelope": "surfaceSiGlassEnvelope",
  // With --surface-si-glass-envelope: the exact Möbius normal arm (the
  // look A/B's cost half; not the shipped normal).
  "surface-si-exact-normal": "surfaceSiExactNormal",
  // With --surface-si-glass-envelope: the joint pool OFF (one pool per
  // supersample, the schedule before it; a schedule A/B, no pixel moves).
  "surface-si-joint-off": "surfaceSiJointOff",
  // With --surface-si-glass-envelope: the estimator's private arrays at the
  // registry maxima (the session-shaped kernel's codegen A/B).
  "surface-si-shape-off": "surfaceSiShapeOff",
  // With --surface-si-glass-envelope: no speculative replay passes (the
  // pool's schedule A/B; no pixel moves).
  "surface-si-spec-off": "surfaceSiSpecOff",
  // With --surface-si-glass-envelope: the pending chain's replay log OFF
  // (pass k+1 re-marches pass k's queries; a pending ray's next pass
  // queues FIFO instead of pinning). The log's A/B arm; no pixel moves.
  "surface-si-log-off": "surfaceSiLogOff",
};

function parseArgs(argv) {
  const args = {
    duration: "4",
    scenarios: undefined,
    shard: undefined,
    equalNCalls: undefined,
    seed: undefined,
    only: [],
    surface: false,
    backendSmoke: false,
    diagnostics: false,
    url: undefined,
    headed: false,
    chrome: DEFAULT_CHROME,
    swiftshader: false,
    out: "bench-results",
    display: undefined,
    surfaceParams: {},
  };
  for (const raw of argv) {
    if (!raw.startsWith("--")) {
      throw new Error(
        `Unrecognized argument: ${raw} (flags must start with --)`,
      );
    }
    const eq = raw.indexOf("=");
    const key = eq === -1 ? raw.slice(2) : raw.slice(2, eq);
    const value = eq === -1 ? "" : raw.slice(eq + 1);
    switch (key) {
      case "duration":
        args.duration = value;
        break;
      case "scenarios":
        args.scenarios = value;
        break;
      case "shard":
        args.shard = value;
        break;
      case "equal-n-calls":
        args.equalNCalls = value;
        break;
      case "seed":
        args.seed = value;
        break;
      case "backend-smoke":
        args.backendSmoke = true;
        break;
      case "flame-only":
      case "glass-only":
      case "real-light-only":
      case "surface-only":
        args.only.push(key.slice(0, -"-only".length));
        break;
      case "diagnostics":
        args.diagnostics = true;
        break;
      case "url":
        args.url = value.replace(/\/+$/, "");
        break;
      case "headed":
        args.headed = true;
        break;
      case "chrome":
        args.chrome = value;
        break;
      case "swiftshader":
        args.swiftshader = true;
        break;
      case "out":
        args.out = value;
        break;
      case "surface":
        args.surface = true;
        break;
      case "display":
        args.display = value;
        break;
      default:
        if (key in SURFACE_PASSTHROUGH_FLAGS) {
          args.surfaceParams[SURFACE_PASSTHROUGH_FLAGS[key]] = value;
          break;
        }
        throw new Error(`Unknown flag: --${key}`);
    }
  }
  // The 4D kernel-cost sweep is the same shape as the shade A/B leg here: an extra
  // heavy pass on top of the section, which may run long on a real driver.
  args.surfaceHeavyLeg = Boolean(
    args.surfaceParams.surfaceShadeWidth ||
    args.surfaceParams.surfaceAff4Sweep ||
    args.surfaceParams.surfaceSiGlassEnvelope,
  );
  return args;
}

/** One `unproj`/`unproj-lens` row (compute leg A / the lens port's stage C),
 * formatted for stdout — shared by both legs in printSurfaceSummary below,
 * which differ only in which system built and which label prefixes the
 * line. */
function formatSurfaceUnprojectRow(label, row) {
  return (
    `  ${label} ${row.system} w${row.width} wg${row.wg} ${row.rasterWidth}x${row.rasterHeight}: ` +
    `rays=${row.rays} statusMm=${row.statusMismatches} boundary=${row.boundaryFlips} ` +
    `silhouette=${row.silhouetteFlips} ` +
    `corridor=${row.hitTCorridorMatches}/${row.hitTCorridorCap} hitTFail=${row.hitTFailures} ` +
    `maxAbsT=${row.maxAbsT.toExponential(2)} ` +
    `fail=${row.failures} hits=${row.gpuHits}/${row.cpuHits}(gpu/cpu) ` +
    `gpu=${row.gpuMs.toFixed(0)}ms passes=${row.passes}` +
    (row.truncated ? " TRUNCATED" : "")
  );
}

/** One line per agreement row and per timing config — the compact stdout
 * view of results.surfaceDe (the full JSON still lands in results.json). */
function printSurfaceSummary(surfaceDe) {
  if (!surfaceDe) {
    console.log("surfaceDe: (no results — section never published)");
    return;
  }
  const reason = surfaceDe.reason ? ` reason="${surfaceDe.reason}"` : "";
  console.log(`surfaceDe: verdict=${surfaceDe.verdict}${reason}`);
  // Device-sanity canary state, printed as early as possible — a
  // TRIPPED canary means every row below is suspect, not kernel evidence.
  const ds = surfaceDe.deviceSanity;
  if (ds) {
    if (ds.trippedAt) {
      console.log(
        `  deviceSanity: checks=${ds.checks} n=${ds.n} TRIPPED after ${ds.trippedAt}: ${ds.detail}`,
      );
    } else {
      console.log(`  deviceSanity: checks=${ds.checks} n=${ds.n}`);
    }
  }
  for (const r of surfaceDe.agreement ?? []) {
    const cls = r.failuresByClass;
    const failureDetail =
      r.failures > 0 && cls
        ? ` over=${r.failuresOver} cls=j${cls.jittered}/u${cls.uniform}/e${cls.exact}`
        : "";
    // Non-gating rows (width ≠ the CPU oracle's fixed frontier width)
    // measure expected narrow-width erosion — labeled so a nonzero
    // "fail=" count there is not misread as kernel disagreement.
    const tag = r.gating === false ? "info " : "agree";
    // Escape rows: the marginal-orbit exclusion count and any
    // verified chaotic flips must be VISIBLE (a silently shrinking
    // stable set would read as clean).
    const excluded =
      (r.excluded !== undefined ? ` excluded=${r.excluded}` : "") +
      (r.chaoticFlips ? ` flips=${r.chaoticFlips}` : "");
    console.log(
      `  ${tag} ${r.system} ${r.variant} w${r.width} s2=${r.stage2 ? "on" : "off"} wg${r.wg}: ` +
        `n=${r.n} fail=${r.failures} maxAbs=${r.maxAbsErr.toExponential(2)} ` +
        `maxRel=${r.maxRelErr.toExponential(2)} p99Abs=${r.p99AbsErr.toExponential(2)} ` +
        `signed=[${r.minGpuMinusCpu.toExponential(2)}, ${r.maxGpuMinusCpu.toExponential(2)}]` +
        excluded +
        failureDetail,
    );
  }
  for (const c of surfaceDe.crossChecks ?? []) {
    console.log(
      `  cross ${c.kind} ${c.system} w${c.width}: mismatches=${c.mismatches} ` +
        `maxDelta=${c.maxDelta.toExponential(2)} (${c.note})`,
    );
  }
  for (const t of surfaceDe.timing ?? []) {
    const truncated = t.truncated
      ? ` TRUNCATED active=${t.activeRemaining}` +
        (t.completedFraction !== undefined
          ? ` done=${(t.completedFraction * 100).toFixed(1)}%`
          : "") +
        (t.extrapolatedMs !== undefined
          ? ` extrapolated≈${t.extrapolatedMs.toFixed(0)}ms`
          : "")
      : "";
    console.log(
      `  time ${t.variant} w${t.width} s2=${t.stage2 ? "on" : "off"} wg${t.wg}: ` +
        `compile=${t.compileMs.toFixed(0)}ms gpu=${t.gpuMs.toFixed(0)}ms ` +
        `wall=${t.wallMs.toFixed(0)}ms passes=${t.passes} hits=${t.hits} ` +
        `miss=${t.miss} exh=${t.exhausted} meanSteps=${t.meanSteps.toFixed(1)}` +
        (t.sanity ? ` sanity=${t.sanity}` : "") +
        truncated,
    );
  }
  // Leg A: the march-unproject agreement gate (app ray path).
  const mu = surfaceDe.marchUnproject;
  if (mu) {
    if (mu.skipped) {
      console.log(`  unproj: skipped — ${mu.skipped}`);
    } else {
      console.log(formatSurfaceUnprojectRow("unproj", mu));
    }
  }
  // The lens port's stage C: leg A over the lens field class.
  const mul = surfaceDe.marchUnprojectLens;
  if (mul) {
    if (mul.skipped) {
      console.log(`  unproj-lens: skipped — ${mul.skipped}`);
    } else {
      console.log(formatSurfaceUnprojectRow("unproj-lens", mul));
    }
  }
  // Leg A through the balloon inverted-union wrapper.
  const mub = surfaceDe.marchUnprojectBalloon;
  if (mub) {
    if (mub.skipped) {
      console.log(`  unproj-balloon: skipped — ${mub.skipped}`);
    } else {
      console.log(formatSurfaceUnprojectRow("unproj-balloon", mub));
    }
  }
  // Leg A through the code-generated condensation shape term.
  const muc = surfaceDe.marchUnprojectCondensation;
  if (muc) {
    if (muc.skipped) {
      console.log(`  unproj-condensation: skipped — ${muc.skipped}`);
    } else {
      console.log(formatSurfaceUnprojectRow("unproj-condensation", muc));
    }
  }
  // Leg B: the end-to-end SurfaceComputeRenderer frame.
  const cf = surfaceDe.computeFrame;
  if (cf) {
    if (cf.skipped) {
      console.log(`  frame: skipped — ${cf.skipped}`);
    } else {
      console.log(
        `  frame ${cf.width}x${cf.height}: wall=${cf.wallMs.toFixed(0)}ms ` +
          `gpu=${cf.gpuMs.toFixed(0)}ms passes=${cf.passes} ` +
          `hit=${cf.counts.hit} miss=${cf.counts.miss} exh=${cf.counts.exhausted} ` +
          `active=${cf.counts.active}${cf.truncated ? " TRUNCATED" : ""}`,
      );
    }
  }
  // Tier-3 mesh atlas: production march+shade plus CPU Surface hit-rate
  // sanity. The verdict already gates this row through frameFailed; print it
  // explicitly so CI stdout does not require opening results.json.
  const cfm = surfaceDe.computeFrameMesh;
  if (cfm) {
    if (cfm.skipped) {
      console.log(`  frame-mesh: skipped — ${cfm.skipped}`);
    } else {
      const sanity =
        cfm.sanityGpuHitRate !== undefined
          ? ` rate gpu=${cfm.sanityGpuHitRate.toFixed(3)} cpu=${(cfm.sanityCpuHitRate ?? 0).toFixed(3)}` +
            ` sampleMismatch=${(cfm.sanityMismatchRate ?? 0).toFixed(3)}`
          : "";
      console.log(
        `  frame-mesh ${cfm.width}x${cfm.height}: wall=${cfm.wallMs.toFixed(0)}ms ` +
          `gpu=${cfm.gpuMs.toFixed(0)}ms passes=${cfm.passes} ` +
          `hit=${cfm.counts.hit} miss=${cfm.counts.miss} exh=${cfm.counts.exhausted} ` +
          `active=${cfm.counts.active}${sanity} adapter=${cfm.adapterLabel ?? "unknown"} ` +
          `software=${String(cfm.software ?? false)}${cfm.truncated ? " TRUNCATED" : ""}`,
      );
    }
  }
  // The lens port's stage C: leg B over the lens field class (production
  // SurfaceComputeRenderer on lensMandelboxOverAffine).
  const cfl = surfaceDe.computeFrameLens;
  if (cfl) {
    if (cfl.skipped) {
      console.log(`  frame-lens: skipped — ${cfl.skipped}`);
    } else {
      console.log(
        `  frame-lens ${cfl.width}x${cfl.height}: wall=${cfl.wallMs.toFixed(0)}ms ` +
          `gpu=${cfl.gpuMs.toFixed(0)}ms passes=${cfl.passes} ` +
          `hit=${cfl.counts.hit} miss=${cfl.counts.miss} exh=${cfl.counts.exhausted} ` +
          `active=${cfl.counts.active}${cfl.truncated ? " TRUNCATED" : ""}`,
      );
    }
  }
  // Leg B over the escape class (production renderer on
  // escMandelbox, forward-orbit core) + its CPU sanity-march rate band.
  const cfe = surfaceDe.computeFrameEscape;
  if (cfe) {
    if (cfe.skipped) {
      console.log(`  frame-escape: skipped — ${cfe.skipped}`);
    } else {
      const sanity =
        cfe.sanityGpuHitRate !== undefined
          ? ` rate gpu=${cfe.sanityGpuHitRate.toFixed(3)} cpu=${(cfe.sanityCpuHitRate ?? 0).toFixed(3)}`
          : "";
      console.log(
        `  frame-escape ${cfe.width}x${cfe.height}: wall=${cfe.wallMs.toFixed(0)}ms ` +
          `gpu=${cfe.gpuMs.toFixed(0)}ms passes=${cfe.passes} ` +
          `hit=${cfe.counts.hit} miss=${cfe.counts.miss} exh=${cfe.counts.exhausted} ` +
          `active=${cfe.counts.active}${sanity}${cfe.truncated ? " TRUNCATED" : ""}`,
      );
    }
  }
  // Shade A/B leg: cheap shading-probe-width vs the shipped
  // full-width baseline — informational, never gates surfaceDe.verdict.
  for (const r of surfaceDe.shadeAb ?? []) {
    const ratio =
      r.cheap.shadeMs > 0 ? r.baseline.shadeMs / r.cheap.shadeMs : Infinity;
    const flags =
      (r.hitMismatch ? " HIT MISMATCH" : "") +
      (r.suspect ? ` SUSPECT(${r.reason ?? "?"})` : "");
    console.log(
      `  shade-ab ${r.pose} w${r.probeWidth}: shade ${r.baseline.shadeMs.toFixed(0)}ms -> ` +
        `${r.cheap.shadeMs.toFixed(0)}ms (${ratio.toFixed(1)}x), ` +
        `march ${r.baseline.marchMs.toFixed(0)}ms/${r.cheap.marchMs.toFixed(0)}ms, ` +
        `diff ${r.diff.pctPixelsOver8.toFixed(1)}% px >8, mean ${r.diff.meanAbsDeltaDiffPixels.toFixed(1)} ` +
        `max ${r.diff.maxAbsDelta}, hits ${r.baseline.counts.hit}/${r.cheap.counts.hit}${flags}`,
    );
  }
  // The sphere-inversion cores' legs (sphere-inversion-legs.ts): compile
  // matrix, eval agreement with its one-sided f32 margin and anti-vacuity
  // census, march agreement, production frames and eval timing.
  const si = surfaceDe.sphereInversion;
  if (si) {
    console.log(`  sphere-inversion: failed=${si.failed}`);
    for (const c of si.compile ?? []) {
      console.log(
        `    compile ${c.core} ${c.config}: ${c.error ? `ERROR ${c.error}` : `${c.compileMs.toFixed(0)}ms`}`,
      );
    }
    for (const r of si.eval ?? []) {
      const k = r.census;
      console.log(
        `    si-eval ${r.system} ${r.core}: n=${r.n} fail=${r.failures} maxAbs=${r.maxAbsErr.toExponential(2)} ` +
          `p99=${r.p99AbsErr.toExponential(2)} signed=[${r.minGpuMinusCpu.toExponential(2)}, ${r.maxGpuMinusCpu.toExponential(2)}] ` +
          `excess+=${r.maxPositiveExcess.toExponential(2)} margin=${r.oneSidedMargin.toExponential(2)} raw=${r.maxRawExcess.toExponential(2)}/${r.rawExcessQueries} oneSidedFail=${r.oneSidedFailures} ` +
          `signFlips=${r.memberSignFlips} k3=${k.foldK3}/${r.floors.foldK3} copy=${k.copyWins}/${r.floors.copyWins} ` +
          `gap=${k.gapWins}/${r.floors.gapWins} wall=${k.wallProximity} attr=${r.attributionCompared ?? "?"} ` +
          `genMis=${r.generationMismatches ?? "?"} seedMis=${r.seedMemberMismatches ?? "?"}${r.pass ? "" : " FAIL"}`,
      );
    }
    if (si.flat) {
      console.log(
        `    si-flat: n=${si.flat.n} maxDelta=${si.flat.maxDelta.toExponential(2)} mismatches=${si.flat.mismatches}`,
      );
    }
    for (const m of si.march ?? []) {
      console.log(
        `    si-march ${m.system} ${m.rasterWidth}x${m.rasterHeight}: fail=${m.failures} hits gpu=${m.gpuHits} cpu=${m.cpuHits} ` +
          `exh gpu=${m.gpuExhausted} cpu=${m.cpuExhausted} flips=${m.boundaryFlips}+${m.silhouetteFlips}/${m.flipCap} ` +
          `maxAbsT=${m.maxAbsT.toExponential(2)} passes=${m.passes} gpu=${m.gpuMs.toFixed(0)}ms ` +
          `(${((m.gpuMs * 1000) / m.rays).toFixed(1)}us/ray) compile=${m.compileMs.toFixed(0)}ms` +
          `${m.truncated ? " TRUNCATED" : ""}${m.pass ? "" : " FAIL"}`,
      );
    }
    for (const f of si.frames ?? []) {
      console.log(
        `    si-frame ${f.label} ${f.system} ${f.width}x${f.height}: wall=${f.wallMs.toFixed(0)}ms gpu=${f.gpuMs.toFixed(0)}ms ` +
          `passes=${f.passes} hit=${f.counts.hit} miss=${f.counts.miss} plane=${f.counts.plane} exh=${f.counts.exhausted} ` +
          `active=${f.counts.active} rate gpu=${f.gpuHitRate.toFixed(3)} cpu=${f.cpuHitRate.toFixed(3)}` +
          `${f.truncated ? " TRUNCATED" : ""}${f.pass ? "" : ` FAIL(${f.reason})`}`,
      );
    }
    for (const t of si.timing ?? []) {
      console.log(
        `    si-time ${t.name} ${t.core}: ${t.usPerQuery.toFixed(3)}us/query over ${t.queries} (submissions of ${t.submission})`,
      );
    }
  }
  for (const note of surfaceDe.notes ?? []) {
    console.log(`  note: ${note}`);
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// The growing surface report can exceed 700 million pixels. Asking Skia
// for that full-page bitmap can terminate the browser, even after all
// numeric results have been persisted. Bound allocation before capture.
const SCREENSHOT_MAX_EDGE = 8192;
const SCREENSHOT_MAX_PIXELS = 16 * 1024 * 1024;
/** A minimized window often draws no frame at all, and then none comes later. */
const SCREENSHOT_MS = 10_000;

/** Diagnostic images never determine the benchmark verdict. Both progress
 * and final page captures use the viewport when the full report is too big;
 * the per-canvas artifacts retain the benchmark images at full resolution. */
async function screenshotBestEffort(page, filePath) {
  try {
    const dimensions = await page.evaluate(() => ({
      width: Math.max(
        window.innerWidth,
        document.documentElement.scrollWidth,
        document.body?.scrollWidth ?? 0,
      ),
      height: Math.max(
        window.innerHeight,
        document.documentElement.scrollHeight,
        document.body?.scrollHeight ?? 0,
      ),
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      scale: Math.max(1, window.devicePixelRatio),
    }));
    const fits = (width, height) =>
      width * dimensions.scale <= SCREENSHOT_MAX_EDGE &&
      height * dimensions.scale <= SCREENSHOT_MAX_EDGE &&
      width * height * dimensions.scale ** 2 <= SCREENSHOT_MAX_PIXELS;
    const fullPage = fits(dimensions.width, dimensions.height);
    if (!fullPage) {
      console.error(
        `[gpu-flame-bench] page screenshot ${dimensions.width}x${dimensions.height} at DPR ${dimensions.scale} exceeds the ${SCREENSHOT_MAX_PIXELS}-pixel/${SCREENSHOT_MAX_EDGE}-edge budget; using ${dimensions.viewportWidth}x${dimensions.viewportHeight} viewport for ${filePath}`,
      );
      if (!fits(dimensions.viewportWidth, dimensions.viewportHeight)) {
        console.error(
          `[gpu-flame-bench] viewport also exceeds the screenshot budget; skipping ${filePath}`,
        );
        return;
      }
    }
    await page.screenshot({
      path: filePath,
      fullPage,
      scale: "css",
      timeout: SCREENSHOT_MS,
    });
    console.error(
      `[gpu-flame-bench] ${fullPage ? "full-page" : "viewport"} screenshot written to ${filePath}`,
    );
  } catch (err) {
    console.error(
      `[gpu-flame-bench] screenshot to ${filePath} failed (diagnostic only): ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

/** The browser, launched so that its pages get a WebGPU adapter of the kind that was
 * asked for. */
async function launchBrowser(args) {
  // `--chrome=bundled` resolves to the Playwright-bundled Chromium — same
  // hermetic-browser convention as scripts/webgl-smoke.mjs (see this
  // script's usage doc for when that matters).
  const executablePath =
    args.chrome === "bundled" ? chromium.executablePath() : args.chrome;
  // `--display` wins over `--headed`: it launches HEADED on that X
  // display (below), so reporting `headless=true` there — as this line
  // did — contradicts the run it is announcing, on exactly the
  // real-driver runs the surface section insists on.
  console.error(
    `[gpu-flame-bench] launching ${executablePath} (${
      args.display !== undefined
        ? `headed on DISPLAY=${args.display}`
        : args.headed
          ? "headed"
          : "headless=new"
    })`,
  );
  // Playwright's `headless: true` launches Chrome's OLD headless mode,
  // which has no GPU stack at all — navigator.gpu never exists there, so
  // the agreement check could only ever report "skipped" (same
  // trap scripts/webgl-smoke.mjs documents). NEW headless mode must be
  // requested explicitly: `headless: false` stops Playwright injecting
  // the old flag, and `--headless=new` opts into the mode that keeps the
  // GPU process.
  const launchFlags = [
    "--enable-unsafe-webgpu",
    "--enable-features=Vulkan",
    "--ignore-gpu-blocklist",
  ];
  if (args.swiftshader) {
    // Force BOTH knobs onto SwiftShader: `--use-webgpu-adapter` pins
    // Dawn's adapter selection, and `--use-vulkan=swiftshader` points the
    // Vulkan feature (enabled above) at the bundled software ICD instead
    // of probing for real hardware a CI box doesn't have.
    launchFlags.push(
      "--use-webgpu-adapter=swiftshader",
      "--use-vulkan=swiftshader",
    );
  }
  if (args.display !== undefined) {
    // Real-driver mode (the fold-width-sweep.mjs x11 recipe): headed
    // against the given X display, --no-sandbox, and NO --headless=new.
    // The three WebGPU flags above stay as-is — WebGPU reaches the real
    // GPU through Vulkan, independent of the ANGLE/WebGL flags the WebGL
    // sweeps need.
    // DISPLAY alone does not select X11 on a Wayland desktop. Chromium
    // otherwise auto-selects Wayland and reports it incompatible with the
    // Vulkan feature above, despite this runner promising an X launch.
    launchFlags.push("--ozone-platform=x11", "--no-sandbox");
  } else if (!args.headed) {
    launchFlags.push("--headless=new");
  }
  const launchOptions = {
    executablePath,
    headless: false,
    args: launchFlags,
    ...(args.display !== undefined
      ? { env: { ...process.env, DISPLAY: args.display } }
      : {}),
  };
  if (!args.diagnostics)
    return { browser: await chromium.launch(launchOptions), server: null };
  const server = await chromium.launchServer({
    ...launchOptions,
    host: "127.0.0.1",
  });
  return { browser: await chromium.connect(server.wsEndpoint()), server };
}

/** The one tab, in which the pages are visited one after the other. */
async function openTab(browser, args) {
  // Wide enough that a scenario's three 960px canvases sit un-clipped in
  // one row — the picture of the page would otherwise cut off the GPU/diff
  // canvases.
  const pageOptions = {
    ignoreHTTPSErrors: true,
    viewport: { width: 3040, height: 1000 },
  };
  if (args.display === undefined || args.headed)
    return browser.newPage(pageOptions);
  // Playwright's newPage focuses its new window; --start-minimized does
  // not override that. Create an unfocused, minimized X11 target instead.
  // A Playwright viewport would restore the window while initializing it,
  // so apply identical viewport metrics directly through CDP afterwards.
  const context = await browser.newContext({ ...pageOptions, viewport: null });
  const cdp = await browser.newBrowserCDPSession();
  const { browserContextIds } = await cdp.send("Target.getBrowserContexts");
  if (browserContextIds.length !== 1)
    throw new Error("Expected one bench context");
  const [page] = await Promise.all([
    context.waitForEvent("page"),
    cdp.send("Target.createTarget", {
      url: "about:blank",
      browserContextId: browserContextIds[0],
      newWindow: true,
      background: true,
      focus: false,
      windowState: "minimized",
    }),
  ]);
  const target = await context.newCDPSession(page);
  await target.send("Emulation.setDeviceMetricsOverride", {
    ...pageOptions.viewport,
    deviceScaleFactor: 1,
    mobile: false,
  });
  // Keep the emulation session attached for the lifetime of this page.
  await cdp.detach();
  return page;
}

/** What this page is asked for, in its address. */
function pageQuery(name, args) {
  const query = new URLSearchParams({ autorun: "1" });
  if (name === "flame") {
    query.set("duration", args.duration);
    if (args.scenarios) query.set("scenarios", args.scenarios);
    if (args.shard) query.set("shard", args.shard);
    // Measurement-only overrides (noise-floor sweeps); CI passes neither.
    if (args.equalNCalls) query.set("equalNCalls", args.equalNCalls);
    if (args.seed) query.set("seed", args.seed);
    if (args.backendSmoke) query.set("backendSmoke", "1");
  }
  if (name === "surface")
    for (const [param, value] of Object.entries(args.surfaceParams))
      query.set(param, value);
  return query;
}

/** Has one page compare what is its own, and gives back what it published. */
async function visit(page, name, base, args, outDir) {
  const url = new URL(`${base}/gpu-bench/${name}.html?${pageQuery(name, args)}`)
    .href;
  console.error(`[gpu-flame-bench] navigating to ${url}`);
  await page.goto(url, { waitUntil: "load" });

  if (name === "flame" || name === "surface") {
    // Timing-based evidence that the activity badge actually engages: ~2s
    // should land inside the CPU-timed phase, ~8s (on the default 4s
    // duration) inside the GPU-timed phase that follows it. Best-effort —
    // there's no page hook to wait on instead, so a screenshot racing page
    // state (or a scenario finishing unusually fast/slow) must never fail
    // the run; it just means a less useful PNG.
    await sleep(2_000);
    await screenshotBestEffort(page, path.join(outDir, `${name}-early.png`));
    await sleep(6_000);
    await screenshotBestEffort(page, path.join(outDir, `${name}-later.png`));
  }

  const { timeoutMs, perScenario } = pageWait(name, args);
  console.error(
    `[gpu-flame-bench] waiting up to ${timeoutMs}ms ${perScenario ? "for each scenario" : "for the page"}...`,
  );
  await waitForBenchCompletion(page, {
    expectedUrl: url,
    timeoutMs,
    resetOnScenarioCompletion: perScenario,
    onScenarioCompleted: (state) => {
      const last = state.completedScenarios.at(-1) ?? "unknown";
      console.error(
        `[gpu-flame-bench] completed scenario ${String(state.completedScenarios.length)} (${last}); re-arming ${String(timeoutMs)}ms stall deadline`,
      );
    },
  });
  return page.evaluate(() => ({
    results: window.__BENCH_RESULTS__ ?? {},
    error: window.__BENCH_ERROR__ ?? null,
  }));
}

/** The page's pictures one by one, in full resolution and whatever its layout: the
 * CPU's, the GPU's and their difference for every scenario of Flame, and those of
 * Surface, which name themselves (`data-bench-label`). */
async function saveCanvases(page, args, outDir) {
  try {
    for (const scenario of await page.locator(".scenario").all()) {
      const name = (await scenario.locator("h2").innerText())
        .split("—")[0]
        .trim();
      const canvases = await scenario.locator("canvas").all();
      const labels = ["cpu", "gpu", "diff"];
      for (let i = 0; i < canvases.length; i++) {
        const benchLabel = await canvases[i].getAttribute("data-bench-label");
        const suffix = benchLabel ?? labels[i] ?? String(i);
        const canvasPath = path.join(outDir, `${name}-${suffix}.png`);
        if (args.display !== undefined && !args.headed) {
          // These are completed 2D benchmark canvases. Serialize their native
          // pixels without asking a minimized compositor for another frame.
          // The page's own picture retains the surrounding layout and borders.
          const png = await canvases[i].evaluate((canvas) =>
            canvas.toDataURL("image/png"),
          );
          await writeFile(canvasPath, Buffer.from(png.split(",")[1], "base64"));
        } else {
          await canvases[i].screenshot({ path: canvasPath });
        }
      }
    }
  } catch (err) {
    console.error(
      `[gpu-flame-bench] per-canvas screenshots failed (diagnostic only): ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

const JUDGED = {
  passed: "GPU and CPU agree",
  failed: "GPU and CPU DISAGREE, see results.json",
  nothing:
    "NOTHING WAS COMPARED (no WebGPU adapter?), and that is not reported as success",
};

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const pages = pagesToVisit(args);
  const outDir = path.resolve(REPO_ROOT, args.out);
  await mkdir(outDir, { recursive: true });
  // Reusing an output directory must not leave a previous success beside a
  // new run that never reached completion.
  const resultsPath = path.join(outDir, "results.json");
  await rm(resultsPath, { force: true });

  const server = args.url ? null : await startDevServer();
  const base = args.url ?? server.base;
  console.error(`[gpu-flame-bench] the pages are served at ${base}`);

  let launched = null;
  let diagnostics = null;
  try {
    // The machine's conditions, taken BEFORE this runner puts anything on
    // the GPU — the only moment the baseline measures the machine and not
    // the benchmark. Every verdict this script publishes is a measurement,
    // so the run carries its own conditions instead of asserting "a quiet
    // machine" in prose: a contended run says so in its output and its
    // results.json, and an unmeasurable machine says UNKNOWN rather than
    // reading as quiet.
    const quiet = await quietBaseline((line) =>
      console.error(`[gpu-flame-bench] ${line}`),
    );
    const contended = contendedReason(quiet);
    if (contended) {
      console.error(
        `[gpu-flame-bench] UNCERTIFIED: another process was already on the GPU — ${contended}.` +
          " Numbers measured beside one are bounded by that workload too;" +
          " quiesce it and re-run for a certified row.",
      );
    }
    launched = await launchBrowser(args);
    const page = await openTab(launched.browser, args);
    if (launched.server) {
      diagnostics = startBenchDiagnostics(
        launched.server,
        launched.browser,
        page,
        outDir,
      );
    }
    page.on("console", (msg) => {
      process.stderr.write(`[page:${msg.type()}] ${msg.text()}\n`);
    });
    page.on("pageerror", (err) => {
      process.stderr.write(`[page:uncaught] ${err.stack ?? err.message}\n`);
    });

    const results = {
      quiet: {
        contended: quiet.contended,
        competing: quiet.competing,
        unknownReason: quiet.unknownReason,
        gpuBusyPercent: quiet.gpuBusyPercent,
        loadavg1: quiet.loadavg1,
      },
    };
    const judgements = {};
    for (const name of pages) {
      const visited = await visit(page, name, base, args, outDir);
      Object.assign(results, visited.results);
      judgements[name] = visited.error
        ? "failed"
        : judgePage(name, results, args);
      // Persist numeric evidence before screenshots: image capture can fail
      // independently after the benchmark has already completed.
      await writeFile(resultsPath, JSON.stringify(results, null, 2));
      if (visited.error)
        console.error(
          `[gpu-flame-bench] ${name}.html reported a fatal error:\n${visited.error}`,
        );
      await screenshotBestEffort(page, path.join(outDir, `${name}-page.png`));
      await saveCanvases(page, args, outDir);
    }

    console.log(JSON.stringify(results, null, 2));
    if (pages.includes("surface")) {
      printSurfaceSummary(results.surfaceDe);
      if (contended) {
        console.error(
          "[gpu-flame-bench] surface timing rows are UNCERTIFIED — the baseline found another process on the GPU; do not read budgets off them",
        );
      }
      if (results.surfaceDe?.verdict === "device-unreliable") {
        // The device-sanity canary tripped mid-run — numeric rows
        // above are not kernel evidence (see results.surfaceDe.deviceSanity).
        console.error(
          "[gpu-flame-bench] surface DE device UNRELIABLE mid-run — rerun on a quiet machine (idle CPU); this run's numeric failures are NOT evidence of a kernel defect, do not bisect on them (see results.surfaceDe.deviceSanity)",
        );
      }
    }
    for (const name of pages)
      console.error(`[gpu-flame-bench] ${name}: ${JUDGED[judgements[name]]}`);
    process.exitCode = exitCodeOf(Object.values(judgements));
  } catch (error) {
    diagnostics?.event("runner-error", {
      error: error instanceof Error ? error.stack : String(error),
    });
    throw error;
  } finally {
    diagnostics?.stop();
    try {
      await (launched?.server ?? launched?.browser)?.close();
    } finally {
      server?.stop();
      await diagnostics?.drain();
    }
  }
}

main().catch((err) => {
  console.error("[gpu-flame-bench] fatal:", err);
  process.exitCode = 1;
});
