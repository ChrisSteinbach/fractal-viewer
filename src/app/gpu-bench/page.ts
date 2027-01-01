/**
 * What every page of the graphics comparison has: the badge that says what runs
 * now, the line about the graphics adapter, the results in the open, and the
 * `window` fields by which `scripts/gpu-flame-bench.mjs` follows the page.
 *
 * Each renderer has a page of its own, which loads what that renderer needs and
 * nothing else. `scripts/gpu-ci-impact.ts` reads from it which renderers a change
 * can reach, and CI compares those. So nothing here may import a renderer's code.
 */
import { SOFTWARE_RENDERER_RE } from "../../browser/render-backend";

export interface BenchAdapterInfo {
  vendor: string;
  architecture: string;
  device: string;
  description: string;
}

export interface SkippedResult {
  skipped: string;
}

/** What every page's results begin with. */
export interface PageResults {
  userAgent: string;
  timestamp: string;
  adapter: BenchAdapterInfo | null;
  /** The systems compared so far. Only Flame's page goes through a list. */
  scenarios?: readonly { name: string }[];
}

declare global {
  interface Window {
    __BENCH_RESULTS__?: PageResults;
    __BENCH_DONE__?: boolean;
    __BENCH_ERROR__?: string;
    /** The scenario or check that runs now, for the runner's messages. */
    __BENCH_ACTIVE__?: string | null;
  }
}

export function describeError(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Half floats as numbers. */
export function unpackHalves(packed: ArrayBuffer): Float32Array {
  return Float32Array.from(new Uint16Array(packed), (bits) => {
    const exponent = (bits >> 10) & 31,
      fraction = bits & 1023;
    const size = exponent
      ? (1 + fraction / 1024) * 2 ** (exponent - 15)
      : fraction * 2 ** -24;
    return bits >> 15 ? -size : size;
  });
}

export function requireElement<T extends Element>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`[gpu-bench] this page has no #${id}`);
  }
  return el as unknown as T;
}

/** Which kind of work — if any — is on the GPU/CPU right now. Drives the
 * fixed-position activity badge: idle/done are the same neutral gray state
 * (just different text), cpu is amber, gpu is green. */
type ActivityKind = "idle" | "cpu" | "gpu";

export interface ActivityBadge {
  setState(kind: ActivityKind, text: string): void;
}

/** Puts the badge on the page. */
export function addActivityBadge(): ActivityBadge {
  const badge = document.createElement("div");
  badge.id = "activityBadge";
  const dot = document.createElement("span");
  dot.className = "dot";
  const label = document.createElement("span");
  label.id = "activityLabel";
  badge.append(dot, label);
  document.body.prepend(badge);
  const activity: ActivityBadge = {
    setState(kind, text) {
      badge.className = kind;
      label.textContent = text;
    },
  };
  activity.setState("idle", "Idle");
  return activity;
}

async function probeAdapter(): Promise<BenchAdapterInfo | null> {
  if (!navigator.gpu) return null;
  try {
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) return null;
    const info = adapter.info;
    return {
      vendor: info.vendor,
      architecture: info.architecture,
      device: info.device,
      description: info.description,
    };
  } catch {
    return null;
  }
}

export function isSoftwareAdapter(adapter: BenchAdapterInfo): boolean {
  // Chrome's SwiftShader fallback (the common case in a headless/no-GPU CI
  // box — see scripts/gpu-flame-bench.mjs) reports the tell in `architecture`
  // ("swiftshader"), often leaving `description` empty — so all three fields
  // are checked, not just description/vendor. The regex is the app's ONE
  // software-tell definition (render-backend.ts).
  return (
    SOFTWARE_RENDERER_RE.test(adapter.description) ||
    SOFTWARE_RENDERER_RE.test(adapter.vendor) ||
    SOFTWARE_RENDERER_RE.test(adapter.architecture)
  );
}

function renderAdapterBanner(
  banner: HTMLElement,
  adapter: BenchAdapterInfo | null,
): void {
  if (!navigator.gpu) {
    banner.textContent =
      "WebGPU is not available in this browser (navigator.gpu is undefined).";
    banner.classList.add("warning");
    return;
  }
  if (!adapter) {
    banner.textContent =
      "navigator.gpu.requestAdapter() returned null — no compatible GPU adapter.";
    banner.classList.add("warning");
    return;
  }
  const line = `adapter: vendor="${adapter.vendor}" architecture="${adapter.architecture}" device="${adapter.device}" description="${adapter.description}"`;
  if (isSoftwareAdapter(adapter)) {
    banner.textContent = `WARNING: software/CPU WebGPU adapter detected — GPU numbers will not be representative of real hardware.\n${line}`;
    banner.classList.add("warning");
  } else {
    banner.textContent = line;
  }
}

export interface BenchPage<T> {
  /** What it has found out so far. After a change, `show` puts it in the open. */
  results: T & PageResults;
  show: () => void;
  activity: ActivityBadge;
  /** Adds a button that runs this, and gives back what the button does. While
   * one runs, the others do nothing. */
  addRun: (label: string, run: () => Promise<void>) => () => Promise<void>;
}

/** Shows the adapter and these results, and publishes them to the runner. Buttons
 * go into the page's `#controls`. */
export async function openPage<T extends object>(
  own: T,
): Promise<BenchPage<T>> {
  const activity = addActivityBadge();
  const controls = requireElement<HTMLElement>("controls");
  const banner = document.createElement("div");
  banner.id = "adapterBanner";
  banner.textContent = "Checking WebGPU availability…";
  controls.before(banner);
  const heading = document.createElement("h2");
  heading.textContent = "Full results";
  const pre = document.createElement("pre");
  document.body.append(heading, pre);

  const results = {
    userAgent: navigator.userAgent,
    timestamp: new Date().toISOString(),
    adapter: null as BenchAdapterInfo | null,
    ...own,
  };
  window.__BENCH_RESULTS__ = results;
  const show = (): void => {
    pre.textContent = JSON.stringify(results, null, 2);
  };

  const buttons: HTMLButtonElement[] = [];
  let running = false;
  const addRun = (label: string, run: () => Promise<void>) => {
    const once = async (): Promise<void> => {
      if (running) return;
      running = true;
      for (const button of buttons) button.disabled = true;
      try {
        await run();
      } finally {
        window.__BENCH_ACTIVE__ = null;
        running = false;
        for (const button of buttons) button.disabled = false;
      }
    };
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.addEventListener("click", () => void once());
    controls.append(button);
    buttons.push(button);
    return once;
  };

  results.adapter = await probeAdapter();
  renderAdapterBanner(banner, results.adapter);
  show();
  return { results, show, activity, addRun };
}

/** Opens a page, and has it run by itself when the runner asks for that
 * (`?autorun=1`). What it throws is shown and handed to the runner. */
export async function runPage(
  open: (params: URLSearchParams) => Promise<() => Promise<void>>,
): Promise<void> {
  try {
    const params = new URLSearchParams(window.location.search);
    const runAll = await open(params);
    if (params.get("autorun") !== "1") return;
    await runAll();
    window.__BENCH_DONE__ = true;
  } catch (error) {
    const message = describeError(error);
    window.__BENCH_ERROR__ = message;
    console.error("[gpu-bench] fatal:", error);
    const pre = document.createElement("pre");
    pre.textContent = `FATAL ERROR:\n${message}`;
    document.body.append(pre);
  }
}

/** The page of a renderer that has one check for everything. Its result stands
 * under `name`. */
export async function runCheckPage(
  name: string,
  check: () => Promise<{ pass: boolean }>,
): Promise<void> {
  await runPage(async () => {
    const { results, show, activity, addRun } = await openPage<
      Record<string, unknown>
    >({ [name]: { skipped: "not yet run" } });
    return addRun("Run", async () => {
      window.__BENCH_ACTIVE__ = name;
      activity.setState("gpu", "GPU check…");
      try {
        results[name] = navigator.gpu
          ? await check()
          : { skipped: "no WebGPU in this browser" };
      } catch (error) {
        results[name] = { pass: false, reason: describeError(error) };
      }
      activity.setState("idle", "Done");
      show();
    });
  });
}
