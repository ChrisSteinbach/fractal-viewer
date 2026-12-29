/**
 * What `npm run verify` was asked to run, and how each check is started: the part
 * of scripts/verify.mjs that needs no browser (tested in scripts/gate-verify.test.ts).
 * Which checks there are is lib/gate-registry.mjs, when each runs docs/gates.md.
 */
import { checksThatRun, GATES } from "./gate-registry.mjs";

export const USAGE = `usage: npm run verify -- [--mode=x11::0|sw] [--preview-port=N] [--fresh] [--watch] check [check ...]
       npm run verify -- --merge | --card

Runs browser checks one after another against ONE build, ONE preview server and
ONE warm Chromium.

  --merge        every check that runs after a merge, on SwiftShader.
  --card         every check that needs a real graphics card, on display :0.
  --mode=x11::0  the display whose graphics card is used (default), or sw for
                 SwiftShader.
  --preview-port=4173  port for the preview server. A preview of this very build
                 that already runs there is used; anything else is refused.
  --fresh        build even when dist/ is up to date.
  --watch        keep a vite build --watch running and run the checks again on
                 every rebuild.

The checks are the names in scripts/lib/gate-registry.mjs.`;

export function formatUsageError(message) {
  return `${message}\n\n${USAGE}`;
}

const SETS = { "--merge": "sw", "--card": "x11::0" };

/** The runner's own arguments. Throws on anything it does not know. */
export function parseVerifyArgs(argv) {
  const parsed = {
    mode: "x11::0",
    previewPort: 4173,
    fresh: false,
    watch: false,
    targets: [],
  };
  for (const raw of argv) {
    const [, key, value] = /^([^=]*)(?:=(.*))?$/s.exec(raw);
    if (key in SETS && value === undefined) {
      parsed.mode = SETS[key];
      parsed.targets.push(...checksThatRun(key.slice(2)));
    } else if (key === "--mode") {
      if (!/^(sw|x11:.+)$/.test(value ?? ""))
        throw new Error(
          `--mode must be sw or x11:<display> (got ${value ?? "nothing"})`,
        );
      parsed.mode = value;
    } else if (key === "--preview-port") {
      const port = Number(value);
      if (!Number.isInteger(port) || port <= 0 || port > 65535)
        throw new Error(`--preview-port must be a TCP port (got ${value})`);
      parsed.previewPort = port;
    } else if (key === "--fresh" && value === undefined) {
      parsed.fresh = true;
    } else if (key === "--watch" && value === undefined) {
      parsed.watch = true;
    } else if (raw.startsWith("--") || value !== undefined) {
      throw new Error(`unknown flag ${raw}`);
    } else if (!Object.hasOwn(GATES, raw)) {
      throw new Error(
        `unknown check "${raw}"; there are ${Object.keys(GATES).join(", ")}`,
      );
    } else {
      parsed.targets.push(raw);
    }
  }
  return parsed;
}

/** How one check is started, or why it is left out of this run. */
export function gateInvocation(target, mode, previewUrl) {
  const {
    modeFlag = "--mode",
    only,
    url = "--url",
    args = [],
    swArgs = [],
  } = GATES[target];
  const step = {
    target,
    script: `scripts/${target}.verify.mjs`,
    args: [],
    skipped: null,
  };
  if (only !== undefined && (only === "sw") !== (mode === "sw"))
    return {
      ...step,
      skipped: `runs only ${only === "sw" ? "on SwiftShader (--mode=sw)" : "on a real graphics card"}`,
    };
  if (modeFlag === "--mode") step.args.push(`--mode=${mode}`);
  if (modeFlag === "--display" && mode !== "sw")
    step.args.push(`--display=${mode.slice("x11:".length)}`);
  if (url === "--url") step.args.push(`--url=${previewUrl}`);
  if (url === "positional") step.args.push(previewUrl);
  step.args.push(...args, ...(mode === "sw" ? swArgs : []));
  return step;
}

/** One line for each check: the verdict first, then its time. */
export function formatGateResult(result) {
  if (result.skipped !== null)
    return `SKIP  ${result.target}: ${result.skipped}`;
  const verdict = result.exit === 0 ? "PASS" : `FAIL (exit ${result.exit})`;
  return `${verdict}  ${result.target}  ${(result.wallMs / 1000).toFixed(1)}s`;
}

/** Does this line of vite's output say that a build has FINISHED? `--watch` runs
 * the checks again on it. */
export function lineMarksBuildCompletion(line) {
  return /^(✓ )?built in /.test(line.trim());
}
