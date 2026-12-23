/**
 * How much work to put in the next GPU job, from how long the last ones took.
 *
 * Every job is its own submission, so it must be short: a long one freezes
 * the desktop, and a very long one resets the graphics card. But the time of a
 * small job hardly depends on its size. It is that of its slowest part (a few
 * rays that take 60 ms on their own), or of the wait for another program.
 * Making such jobs still smaller makes them no shorter, and hundreds of them
 * take a minute while most of the card stands idle.
 *
 * So the pacer learns the time of each size it uses, sizes being powers of
 * two, and settles on the largest that is short enough, or that a smaller one
 * would hardly shorten. Only a smaller job that really ran can show that: a
 * long one of which nothing else is known is cut in half to find out.
 */

/** What a job aims to take, in ms. */
export const JOB_TARGET_MS = 30;

/** The most a job may take, over its target, to keep the card busy. */
const LONGEST = 2;
/** and over the shortest of the smaller jobs. */
const OVER_SHORTEST = 1.3;
/** Twice the size must do this many times the work a second to be worth a
 * job longer than the target. */
const WORTH = 1.15;
/** How much the latest job counts in the time of its size. */
const LATEST = 0.35;
/** A size that was too long is tried again after this many jobs. */
const PATIENCE = 40;
/** The most doublings at once while jobs are quick. */
const LEAP = 2;

interface Size {
  ms: number;
  /** The job that last used it. */
  at: number;
  /** Known from an earlier round. The next job of this size replaces it. */
  old: boolean;
}

interface Pace {
  /** Jobs hold 2 ** power units. */
  power: number;
  jobs: number;
  sizes: Map<number, Size>;
}

export class JobPacer {
  private readonly kinds = new Map<string, Pace>();

  constructor(private readonly targetMs = JOB_TARGET_MS) {}

  private pace(kind: string): Pace {
    let p = this.kinds.get(kind);
    if (!p) {
      p = { power: 0, jobs: 0, sizes: new Map() };
      this.kinds.set(kind, p);
    }
    return p;
  }

  /** How many units the next job of this kind should hold. */
  size(kind: string): number {
    return 2 ** this.pace(kind).power;
  }

  /** About how long a job of so many units will take in ms, or null when
   * nothing close to its size has run. */
  expects(kind: string, count: number): number | null {
    const sizes = this.kinds.get(kind)?.sizes;
    if (!sizes || sizes.size === 0) return null;
    const power = Math.ceil(Math.log2(Math.max(1, count)));
    let nearest = -Infinity;
    for (const size of sizes.keys())
      if (Math.abs(size - power) < Math.abs(nearest - power)) nearest = size;
    const { ms } = sizes.get(nearest)!;
    // Twice as much takes at most twice as long. A smaller job than any that
    // ran may take as long as they did.
    if (power > nearest) return power === nearest + 1 ? 2 * ms : null;
    return ms;
  }

  /** Tell what a job took that held as much as its size, or all there was to
   * do. A last job that held what was left over says little about any size. */
  took(kind: string, count: number, ms: number): void {
    const p = this.pace(kind);
    p.jobs++;
    const power = Math.ceil(Math.log2(count));
    const size = p.sizes.get(power);
    if (size && !size.old) {
      size.ms += LATEST * (ms - size.ms);
      size.at = p.jobs;
    } else {
      p.sizes.set(power, { ms, at: p.jobs, old: false });
    }
    const next = this.next(p, power);
    // More than there is to do may be asked for. If all there is takes long,
    // that is what the size must come down from.
    if (power === p.power || (power < p.power && next <= power)) p.power = next;
  }

  /** The size to use after what is known about this one. */
  private next({ sizes, jobs }: Pace, power: number): number {
    const target = this.targetMs;
    const now = sizes.get(power)!.ms;
    let shortest = Infinity;
    for (const [size, { ms }] of sizes)
      if (size < power) shortest = Math.min(shortest, ms);

    const larger = sizes.get(power + 1);
    if (larger && !larger.old && jobs - larger.at < PATIENCE) {
      const most = Math.max(
        LONGEST * target,
        OVER_SHORTEST * Math.min(shortest, now),
      );
      const more = (2 * now) / larger.ms;
      if (larger.ms <= target || (larger.ms <= most && more >= WORTH))
        return power + 1;
      if (now <= target) return power;
    } else if (now <= target) {
      // Twice the size takes at most twice as long.
      const doublings = Math.floor(Math.log2(target / Math.max(now, 0.1)));
      return power + Math.min(LEAP, Math.max(1, doublings));
    }

    // As long as a smaller job: the time is that of its slowest part.
    const known = shortest < Infinity;
    if (power === 0 || (known && now <= OVER_SHORTEST * shortest))
      return larger && !larger.old ? power : power + 1;
    if (now > LONGEST * target) return power - 1;
    // Half the size, if that loses little work a second or nobody knows.
    const smaller = sizes.get(power - 1);
    return !smaller || (2 * smaller.ms) / now < WORTH ? power - 1 : power;
  }

  /** What is to come may cost more than what has been: start again from at
   * most `count` units. */
  hold(kind: string, count: number): void {
    const p = this.pace(kind);
    p.power = Math.min(p.power, Math.max(0, Math.floor(Math.log2(count))));
    p.sizes.clear();
  }

  /** A round is done, and the next does the same work again or goes on with
   * it. Its units held `before` steps and will hold `after`. `as` hands on to
   * another kind and leaves this one alone. */
  goOn(kind: string, before: number, after: number, as = kind): void {
    const p = this.pace(kind);
    const sizes = new Map<number, Size>();
    let { power } = p;
    if (before === after) {
      // What is known stands until there is something newer.
      for (const [size, { ms }] of p.sizes)
        sizes.set(size, { ms, at: 0, old: true });
    } else if (p.sizes.size > 0) {
      // Other steps are other times, but so many times the work takes at most
      // so many times as long.
      const largest = Math.max(...p.sizes.keys());
      const room = this.targetMs / Math.max(p.sizes.get(largest)!.ms, 0.1);
      power = largest + Math.floor(Math.log2((room * before) / after));
    }
    this.kinds.set(as, { power: Math.max(0, power), jobs: 0, sizes });
  }

  /** A kind that has not run yet is like another that has, but a unit of it
   * may take up to so many `times` as long. */
  like(kind: string, other: string, times: number): void {
    if (this.kinds.has(kind) || !this.kinds.has(other)) return;
    this.goOn(other, 1, times, kind);
  }

  /** Start this kind over. */
  forget(kind: string): void {
    this.kinds.delete(kind);
  }
}
