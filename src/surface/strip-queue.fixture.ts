/**
 * A GRAPHICS CARD FOR TESTS, and the page that waits for it. The card takes the strips
 * it is handed in their order, and works them off on a clock that only the test moves.
 * So a test can ask what the queue does with a slow card, a dying one or one that
 * never reports, and what of the picture has been drawn.
 *
 * What it stands for is measured behaviour (docs/surface-strip-pipeline.md):
 * - waiting for a strip waits for everything before it;
 * - a mark is only seen to be reached after the page's event loop has turned;
 * - a dead context draws nothing, and has nothing to wait for.
 * It is not a driver, and proves nothing about one.
 */
import type { StripMark, StripMarkState } from "./strip-job";
import type { Strip } from "./strip-planner";
import { StripQueue, type StripCard, type StripPage } from "./strip-queue";

/** More looks at the card without a turn of the event loop, and more turns, than any
 * picture here needs. A test that waits for ever would otherwise stop them all. */
const PATIENCE = 200_000;

export class CardStandIn implements StripCard<unknown>, StripPage {
  /** How often each pixel of the picture was drawn, row by row. */
  readonly drawn: Uint8Array;
  /** What the card spent on strips (ms), whether the queue has seen it or not. */
  workMs = 0;
  /** The most work (ms) that ever went out as one submission: what a watchdog sees. */
  longestSubmissionMs = 0;
  /** The most work (ms) that ever waited on the card. */
  longestQueueMs = 0;
  /** The marks that nobody has released yet, and when the card reaches each. */
  readonly marks = new Map<StripMark, number>();
  marksMade = 0;
  /** Whether the target is still clipped to a strip. */
  clipped = false;

  /** The context has died. */
  lost = false;
  /** The context is dying: it hands out no more marks. */
  refusesMarks = false;
  /** The card has stopped, and nothing says so. */
  hangs = false;
  /** Called before each strip is drawn. */
  onDraw: () => void = () => {};

  readonly queue = new StripQueue<unknown>(this, this);

  private clock = 0;
  private idleAt = 0;
  private submissionMs = 0;
  private turnedAt = 0;
  private looks = 0;
  private turns = 0;
  private readonly scheduled = new Map<() => void, number>();

  constructor(
    private readonly size: { width: number; height: number },
    /** What a pixel costs in ms, by its row. */
    private readonly msPerPx: (row: number) => number,
    /** What a wait for the card and one turn of the event loop take. */
    private readonly pace = { waitMs: 0, turnMs: 16 },
  ) {
    this.drawn = new Uint8Array(size.width * size.height);
  }

  /** The work (ms) that the card has still to do. */
  get waitingMs(): number {
    return Math.max(0, this.idleAt - this.clock);
  }

  now(): number {
    return this.clock;
  }

  /** Let the page's event loop turn once: the only moment at which a mark can be seen
   * to be reached. */
  turn(ms = this.pace.turnMs, runPolls = true): Promise<void> {
    const end = this.clock + ms;
    if (runPolls) {
      // These timers all use the same delay, so they run in registration order.
      for (const [poll, at] of this.scheduled) {
        if (at > end) break;
        this.scheduled.delete(poll);
        this.clock = Math.max(this.clock, at);
        this.turnedAt = this.clock;
        this.looks = 0;
        poll();
      }
    }
    this.clock = end;
    this.turnedAt = this.clock;
    this.looks = 0;
    if (++this.turns > PATIENCE) throw new Error("Nobody stops waiting.");
    return Promise.resolve();
  }

  schedulePoll(delayMs: number, poll: () => void): () => void {
    this.scheduled.set(poll, this.clock + delayMs);
    return () => void this.scheduled.delete(poll);
  }

  draw(_target: unknown, { rects }: Strip): void {
    this.onDraw();
    this.clipped = true;
    if (this.lost) return;
    let ms = 0;
    for (const { x, y, w, h } of rects)
      for (let row = y; row < y + h; row++) {
        ms += w * this.msPerPx(row);
        for (let px = x; px < x + w; px++)
          this.drawn[row * this.size.width + px] += 1;
      }
    this.workMs += ms;
    this.idleAt = Math.max(this.idleAt, this.clock) + ms;
    this.submissionMs += ms;
    this.longestSubmissionMs = Math.max(
      this.longestSubmissionMs,
      this.submissionMs,
    );
    this.longestQueueMs = Math.max(this.longestQueueMs, this.waitingMs);
  }

  submit(): void {
    this.submissionMs = 0;
  }

  mark(): StripMark | null {
    if (this.lost || this.refusesMarks) return null;
    const mark: StripMark = {
      state: () => this.look(mark),
      release: () => this.marks.delete(mark),
    };
    this.marks.set(mark, this.idleAt);
    this.marksMade += 1;
    return mark;
  }

  private look(mark: StripMark): StripMarkState {
    if (++this.looks > PATIENCE)
      throw new Error("The page hangs: it waits and lets nothing else turn.");
    if (this.lost) return "failed";
    return !this.hangs && this.marks.get(mark)! <= this.turnedAt
      ? "reached"
      : "waiting";
  }

  waitFor(): void {
    if (this.lost) return;
    if (this.hangs) throw new Error("The page hangs: it waits for the card.");
    this.clock = Math.max(this.clock, this.idleAt) + this.pace.waitMs;
    this.submissionMs = 0;
  }

  release(): void {
    this.clipped = false;
  }

  join(): void {
    this.waitFor();
  }
}
