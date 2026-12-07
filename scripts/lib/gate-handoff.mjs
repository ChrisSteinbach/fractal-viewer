/**
 * THE gate:affected HAND-OFF — PURE. Splits an affected roster into what
 * the warm runner (`npm run verify --`) can drive and what it cannot.
 *
 * The runner resolves bare names only through its registry
 * (scripts/lib/gate-registry.mjs), and it cannot forward a mode to a gate
 * the registry does not know (scripts/lib/verify-plan.mjs gateInvocation).
 * So the hand-off line carries REGISTERED names only. Every other affected
 * gate is printed as its own standalone command, which runs on that
 * gate's own defaults in its own browser. This used to be one line of
 * every affected name, which died at its first unregistered one.
 * scripts/gate-verify.test.ts checks that every hand-off token resolves.
 */

import { GATES } from "./gate-registry.mjs";

/**
 * @param {{ name: string, kind: "gate" | "sheet" }[]} affected
 * @param {Map<string, { path: string }>} roster on-disk name → script path
 * @returns {{ verifyGates: string[], standalone: string[], sheets: string[] }}
 */
export function handoffCommands(affected, roster) {
  const verifyGates = [];
  const standalone = [];
  const sheets = [];
  for (const entry of affected) {
    const path = roster.get(entry.name)?.path;
    if (entry.kind === "gate") {
      if (Object.hasOwn(GATES, entry.name)) verifyGates.push(entry.name);
      else if (path) standalone.push(`node ${path}`);
    } else if (path) {
      sheets.push(
        `npx vitest run --config scripts/vitest.harness.config.ts ${path}`,
      );
    }
  }
  return { verifyGates, standalone, sheets };
}
