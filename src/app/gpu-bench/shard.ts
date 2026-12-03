/**
 * Splitting the GPU-agreement scenario sweep across CI jobs.
 *
 * The workflow selector reads the page's own roster and emits this same
 * partition. Its tests compare the complete union and each shard with this
 * function, including roster growth. Impact selection is conservative across
 * both dimensions; uncertainty selects all scenarios. Policy, measured costs
 * and the partition history live in docs/gpu-agreement-ci.md.
 *
 * ROUND-ROBIN (`index % n`), not contiguous blocks: the scenarios differ
 * several-fold in cost (a parameterized fold zoo against `sierpinski`), and
 * blocks would gather the expensive neighbours into one shard and leave the
 * wall-clock roughly where it started.
 *
 * A shard that selects NOTHING is not a silent pass — `computeAgreement`
 * returns "skipped" when no comparison ran, and the headless runner exits 2
 * on that. An unparsable or out-of-range spec THROWS rather than falling
 * back to the full list: a typo that quietly ran everything would hide the
 * very drift this is built to prevent, and one that quietly ran nothing
 * would be worse.
 */
export function applyScenarioShard<T>(
  scenarios: T[],
  spec: string | null,
): T[] {
  if (spec === null) return scenarios;
  const { index, count } = parseShardSpec(spec);
  return scenarios.filter((_, i) => i % count === index - 1);
}

/**
 * Whether this run owns the sweep's standalone checks (the ss=1 display
 * downsample and both adaptive-display arms). They do not depend on which
 * scenarios a shard carries, so a sharded sweep runs them ONCE, in shard 1,
 * and every other shard records them as delegated. Shard 1 exists at every
 * count, so the union still runs them exactly once; an unsharded run owns
 * them itself. Measured cost on SwiftShader, and why it mattered:
 * docs/gpu-agreement-ci.md, "The standalone checks run once per sweep".
 */
export function shardOwnsStandaloneChecks(spec: string | null): boolean {
  return spec === null || parseShardSpec(spec).index === 1;
}

function parseShardSpec(spec: string): { index: number; count: number } {
  const match = /^(\d+)\/(\d+)$/.exec(spec.trim());
  if (!match) {
    throw new Error(
      `bad shard spec ${JSON.stringify(spec)} — expected "i/n", e.g. "1/4"`,
    );
  }
  const index = Number(match[1]);
  const count = Number(match[2]);
  if (count < 1 || index < 1 || index > count) {
    throw new Error(
      `bad shard spec ${JSON.stringify(spec)} — need 1 <= i <= n and n >= 1`,
    );
  }
  return { index, count };
}
