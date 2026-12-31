import { StripCostEvidence } from "./strip-evidence";
import { STRIP_WORST_CASE_CAP_MS } from "./strip-planner";
import {
  CAPTURE_PACE,
  newStripJob,
  PREVIEW_PACE,
  SETTLE_PACE,
  SURFACE_STRIP_QUEUE_WORST_MS,
  type StripJob,
  type StripPace,
} from "./strip-job";
import { stripPrices } from "./strip-prices";
import { CardStandIn } from "./strip-queue.fixture";

const SIZE = { width: 120, height: 90 };
const ALL = SIZE.width * SIZE.height;
/** The stand-in draws into its own picture, whatever it is given. */
const TARGET = null;
/** Mostly cheap, with a few rows in which a pixel takes a thousand times as long. */
const withDearRows = (row: number) => (row > 40 && row < 46 ? 20 : 0.02);

/** A picture of a kind that folds or one that does not, and that nobody has measured
 * yet if nothing is said. */
function picture(
  kind: "fold" | "plain",
  pace: StripPace = PREVIEW_PACE,
  measuredMsPerPx: number | null = null,
) {
  const work = { foldClass: kind === "fold", fourD: false, measuredMsPerPx };
  return newStripJob(SIZE, stripPrices(work, new StripCostEvidence()), pace);
}

/** A call a frame until the picture is through, or `most` calls. */
function live(
  card: CardStandIn,
  job: StripJob,
  { turnMs = 16, most = 20_000 } = {},
) {
  const calls = [];
  while (calls.length < most) {
    const call = card.queue.pump(job, TARGET);
    calls.push(call);
    if (call.done) break;
    card.turn(turnMs);
  }
  return calls;
}

const drawn = (card: CardStandIn) => card.drawn.filter((n) => n > 0).length;
const everyPixelOnce = (card: CardStandIn) => card.drawn.every((n) => n === 1);

describe("a live picture", () => {
  it.each([
    { name: "a cheap one", kind: "plain", msPerPx: () => 0.00001 },
    { name: "a folded one", kind: "fold", msPerPx: () => 0.05 },
    { name: "one with dear rows", kind: "fold", msPerPx: withDearRows },
  ] as const)("draws every pixel once: $name", ({ kind, msPerPx }) => {
    const card = new CardStandIn(SIZE, msPerPx);

    const last = live(card, picture(kind)).at(-1);

    expect(last).toMatchObject({ done: true, lost: false });
    expect(everyPixelOnce(card)).toBe(true);
    expect(card.waitingMs).toBe(0);
    expect(card.marks.size).toBe(0);
  });

  it("is shown within the first call if it is cheap", () => {
    const card = new CardStandIn(SIZE, () => 0.00001);

    const calls = live(card, picture("plain"));

    expect(calls).toEqual([{ done: true, present: true, lost: false }]);
  });

  it("holds the page up for one strip if it only looked cheap", () => {
    const card = new CardStandIn(SIZE, () => 0.2, {
      waitMs: 20,
      turnMs: 16,
    });
    const job = picture("plain");

    card.queue.pump(job, TARGET);
    const firstCallMs = card.now();
    const calls = live(card, job);

    expect(firstCallMs).toBeLessThan(50);
    expect(card.now()).toBe(firstCallMs + (calls.length - 1) * 16);
    expect(everyPixelOnce(card)).toBe(true);
  });

  it("yields when several individually cheap sync strips spend the first turn", () => {
    const card = new CardStandIn(SIZE, () => 0.00001, {
      waitMs: 20,
      turnMs: 16,
    });
    const job = picture("plain");

    const first = card.queue.pump(job, TARGET);

    expect(first.done).toBe(false);
    expect(card.now()).toBeLessThan(75);
    expect(job.msPerPxEstimate).not.toBeNull();
    expect(live(card, job).at(-1)?.done).toBe(true);
    expect(everyPixelOnce(card)).toBe(true);
  });

  it("never holds the page up if it is known to be heavy", () => {
    const card = new CardStandIn(SIZE, withDearRows, {
      waitMs: 20,
      turnMs: 16,
    });

    const calls = live(card, picture("fold"));

    expect(card.now()).toBe((calls.length - 1) * 16);
  });

  it("is shown now and then while it grows", () => {
    const card = new CardStandIn(SIZE, () => 0.05);

    const calls = live(card, picture("fold"));

    const pictures = calls.filter((call) => call.present).length;
    expect(pictures).toBeGreaterThan(1);
    expect(pictures).toBeLessThan(card.now() / PREVIEW_PACE.presentIntervalMs);
  });

  it("is cut into longer strips once it proves cheap", () => {
    const card = new CardStandIn(SIZE, () => 0.05);
    const job = picture("fold");

    live(card, job);

    expect(job.stat.strips).toBeLessThan(ALL / 50);
  });

  it.each([
    { kind: "plain", msPerPx: 0.00001 },
    { kind: "fold", msPerPx: 0.5 },
  ] as const)(
    "leaves the target open for whoever draws into it next: $kind",
    ({ kind, msPerPx }) => {
      const card = new CardStandIn(SIZE, () => msPerPx);

      card.queue.pump(picture(kind), TARGET);

      expect(card.clipped).toBe(false);
    },
  );
});

describe("what is learned of a picture", () => {
  it.each([
    { name: "traced on the spot", kind: "plain", msPerPx: () => 0.00001 },
    { name: "handed over in groups", kind: "fold", msPerPx: () => 5 },
  ] as const)("is what it has cost: $name", ({ kind, msPerPx }) => {
    const card = new CardStandIn(SIZE, msPerPx);
    const job = picture(kind);

    live(card, job);

    expect(job.spentMs / card.workMs).toBeGreaterThan(0.99);
    expect(job.spentMs / card.workMs).toBeLessThan(1.1);
    expect(job.planner.observedWorstMsPerPx).toBeLessThan(msPerPx() * 1.01);
  });

  it("does not count a pause in which the card had nothing to do", () => {
    const card = new CardStandIn(SIZE, () => 0.5);
    const job = picture("fold");
    while (!card.queue.pump(job, TARGET).present) card.turn();

    card.turn(60_000);
    live(card, job);

    expect(job.spentMs).toBeLessThan(card.workMs * 1.1);
  });

  it.each([
    { kind: "plain", msPerPx: 0.00001 },
    { kind: "fold", msPerPx: 0.05 },
  ] as const)(
    "includes its last strip, which is often the dearest: $kind",
    ({ kind, msPerPx }) => {
      const card = new CardStandIn(SIZE, (row) => (row < 89 ? msPerPx : 2));
      const job = picture(kind);

      live(card, job);

      expect(job.planner.observedWorstMsPerPx).toBeGreaterThan(msPerPx * 10);
    },
  );
});

describe("what goes to the card", () => {
  it("is never more in one piece than the driver has patience for", () => {
    const card = new CardStandIn(SIZE, (row) =>
      row > 40 && row < 46 ? 50 : 0.02,
    );

    live(card, picture("fold"));

    expect(card.longestSubmissionMs).toBeLessThanOrEqual(
      STRIP_WORST_CASE_CAP_MS,
    );
  });

  it("never waits there for much longer than its worst price allows", () => {
    const card = new CardStandIn(SIZE, () => 10);

    live(card, picture("fold"), { most: 1000 });

    expect(card.longestQueueMs).toBeLessThanOrEqual(
      SURFACE_STRIP_QUEUE_WORST_MS + card.longestSubmissionMs,
    );
  });

  it("is watched in groups of strips, as every look has its price", () => {
    const card = new CardStandIn(SIZE, () => 0.05);
    const job = picture("fold");

    live(card, job);

    expect(card.marksMade).toBeLessThan(job.stat.strips / 2);
    expect(card.marksMade).toBeGreaterThanOrEqual(job.stat.strips / 8);
  });

  it("is watched strip by strip where each of them is dear", () => {
    const card = new CardStandIn(SIZE, () => 5);
    const job = picture("fold", SETTLE_PACE);

    live(card, job);

    expect(card.marksMade).toBeGreaterThan(job.stat.strips * 0.8);
  });
});

describe("a page that draws one frame a second", () => {
  it.each([PREVIEW_PACE, SETTLE_PACE])(
    "gets on with the picture between showing it, every $presentIntervalMs ms",
    (pace) => {
      const card = new CardStandIn(SIZE, () => 0.05);
      const job = picture("fold", pace);

      const calls = live(card, job, { turnMs: 1000 });

      expect(calls.at(-1)?.done).toBe(true);
      expect(calls.length).toBeLessThan(75);
      expect(job.spentMs).toBeLessThan(10_000);
      expect(everyPixelOnce(card)).toBe(true);
      expect(calls.some((call) => call.present)).toBe(true);
      expect(calls.some((c, i) => c.present && calls[i - 1]?.present)).toBe(
        false,
      );
    },
  );

  it("keeps the existing price when the page cannot look before completion", () => {
    const card = new CardStandIn(SIZE, () => 0.05);
    const job = picture("fold", SETTLE_PACE, 0.05);
    card.queue.pump(job, TARGET);

    card.turn(1000, false);
    card.queue.pump(job, TARGET);

    expect(job.msPerPxEstimate).toBe(0.05);
    expect(job.planner.observedWorstMsPerPx).toBe(0);
    expect(job.spentMs).toBe(0);
    expect(job.timingIncomplete).toBe(true);
  });

  it("raises the price for time confirmed busy before an interrupted poll", () => {
    const card = new CardStandIn({ width: 8, height: 1 }, () => 600);
    const job = newStripJob(
      { width: 8, height: 1 },
      stripPrices(
        { foldClass: true, fourD: false, measuredMsPerPx: null },
        new StripCostEvidence(),
      ),
      PREVIEW_PACE,
    );
    card.queue.pump(job, TARGET);
    card.turn(1000, false);
    expect(card.queue.pump(job, TARGET).done).toBe(false);

    card.turn(5000, false);
    expect(card.queue.pump(job, TARGET).done).toBe(true);
    expect(job.msPerPxEstimate).toBeGreaterThan(10);
    expect(job.spentMs).toBe(1000);
    expect(job.timingIncomplete).toBe(true);
  });
});

describe("a picture that takes over the strips of a dropped one", () => {
  it("does not pay for them, but learns from them what a pixel costs", () => {
    const card = new CardStandIn(SIZE, () => 5);
    const dropped = picture("fold");
    card.queue.pump(dropped, TARGET);
    card.queue.poolBacklog(dropped);
    const next = picture("fold");

    card.queue.adoptBacklog(next);
    card.queue.pump(next, TARGET);
    card.turn(card.waitingMs);
    card.queue.pump(next, TARGET);

    expect(next.spentMs).toBe(0);
    expect(next.msPerPxEstimate).toBeGreaterThan(2.5);
    expect(next.msPerPxEstimate).toBeLessThanOrEqual(5);
  });

  it("pays its share of a batch in which both were finished", () => {
    const card = new CardStandIn(SIZE, () => 5);
    const dropped = picture("fold");
    card.queue.pump(dropped, TARGET);
    card.queue.poolBacklog(dropped);
    const droppedMs = card.workMs;
    const next = picture("fold", PREVIEW_PACE, 5);

    card.queue.adoptBacklog(next);
    card.queue.pump(next, TARGET);
    const ownMs = card.workMs - droppedMs;
    card.turn(card.waitingMs);
    card.queue.pump(next, TARGET);

    expect(ownMs).toBeGreaterThan(0);
    expect(next.spentMs).toBeCloseTo(ownMs);
  });

  it("does not let a drag pile up work on the card", () => {
    const card = new CardStandIn(SIZE, () => 5);

    for (let view = 0; view < 40; view++) {
      const job = picture("fold");
      card.queue.adoptBacklog(job);
      card.queue.pump(job, TARGET);
      card.turn();
      card.queue.poolBacklog(job);
    }

    expect(card.longestQueueMs).toBeLessThan(SURFACE_STRIP_QUEUE_WORST_MS);
  });

  it("does not take the minutes in which nobody looked for work", () => {
    const card = new CardStandIn(SIZE, () => 0.5);
    const dropped = picture("fold");
    live(card, dropped, { most: 6 });
    card.queue.poolBacklog(dropped);
    card.turn(180_000);
    const next = picture("fold");

    card.queue.adoptBacklog(next);
    card.queue.pump(next, TARGET);

    expect(card.queue.backlogSnapshot).toBeNull();
    expect(next.planner.observedWorstMsPerPx).toBeLessThan(0.5);
  });

  it("lets them finish first if nothing else says what a pixel costs", () => {
    let msPerPx = 5;
    const card = new CardStandIn(SIZE, () => msPerPx, {
      waitMs: 20,
      turnMs: 16,
    });
    const dropped = picture("fold");
    card.queue.pump(dropped, TARGET);
    card.queue.poolBacklog(dropped);
    const droppedMs = card.workMs;
    msPerPx = 0.02;
    const next = picture("plain");

    card.queue.adoptBacklog(next);
    const call = card.queue.pump(next, TARGET);

    expect(call).toEqual({ done: false, present: false, lost: false });
    expect(card.now()).toBe(0);
    expect(card.workMs).toBe(droppedMs);
    expect(live(card, next).at(-1)?.done).toBe(true);
  });

  it("does not take them for free after a picture that never learned their price", () => {
    const card = new CardStandIn(SIZE, () => 5);
    const dropped = picture("fold");
    card.queue.pump(dropped, TARGET);
    card.queue.poolBacklog(dropped);
    const unpriced = picture("plain");
    card.queue.adoptBacklog(unpriced);
    card.queue.pump(unpriced, TARGET);
    card.turn(card.waitingMs - 10);
    card.queue.poolBacklog(unpriced);
    const next = picture("fold");

    card.queue.adoptBacklog(next);
    card.turn(10);
    card.queue.pump(next, TARGET);

    expect(next.msPerPxEstimate).toBeGreaterThan(1);
  });

  it("takes over nothing that was forgotten on purpose", () => {
    const card = new CardStandIn(SIZE, () => 5);
    const dropped = picture("fold");
    card.queue.pump(dropped, TARGET);
    card.queue.poolBacklog(dropped);
    const next = picture("fold");

    card.queue.flushBacklog();
    card.queue.adoptBacklog(next);

    expect(next.inFlight).toEqual([]);
    expect(card.marks.size).toBe(0);
  });

  it("finds the card idle where that was asked for", () => {
    const card = new CardStandIn(SIZE, () => 5);
    const dropped = picture("fold");
    card.queue.pump(dropped, TARGET);
    card.queue.poolBacklog(dropped);

    card.queue.clear(TARGET);

    expect(card.waitingMs).toBe(0);
    expect(card.queue.backlogSnapshot).toBeNull();
  });

  it("finds nothing after one that had nothing on the card", () => {
    const card = new CardStandIn(SIZE, () => 0.05);
    const finished = picture("fold");
    live(card, finished);

    card.queue.poolBacklog(finished);
    card.queue.poolBacklog(null);

    expect(card.queue.backlogSnapshot).toBeNull();
  });
});

describe("a card in trouble", () => {
  it("that never reports gets one queueful, and the picture is never called done", () => {
    const card = new CardStandIn(SIZE, () => 0.05);
    card.hangs = true;
    const job = picture("fold");

    live(card, job, { most: 1 });
    const firstQueueful = drawn(card);
    const calls = live(card, job, { most: 1000 });

    expect(firstQueueful).toBeLessThan(100);
    expect(drawn(card)).toBe(firstQueueful);
    expect(calls.some((call) => call.done || call.present)).toBe(false);
  });

  it.each(["fold", "plain"] as const)(
    "that is dead already draws nothing, and says so: %s",
    async (kind) => {
      const card = new CardStandIn(SIZE, () => 0.05);
      card.lost = true;
      const lost = { done: true, present: false, lost: true };

      expect(card.queue.pump(picture(kind), TARGET)).toEqual(lost);
      expect(card.queue.drainSync(picture(kind), TARGET, 60_000)).toBe(
        "context-lost",
      );
      expect(await card.queue.drainAsync(picture(kind), TARGET, {})).toBe(
        "context-lost",
      );
    },
  );

  it.each([
    { kind: "plain", msPerPx: 0.00001 },
    { kind: "fold", msPerPx: 0.05 },
  ] as const)(
    "that dies in the middle does not leave a finished picture: $kind",
    async ({ kind, msPerPx }) => {
      const dying = () => {
        const card = new CardStandIn(SIZE, () => msPerPx);
        card.onDraw = () => {
          card.lost ||= drawn(card) > ALL / 2;
        };
        return card;
      };
      const [shown, exported, saved] = [dying(), dying(), dying()];

      expect(live(shown, picture(kind)).at(-1)).toEqual({
        done: true,
        present: false,
        lost: true,
      });
      expect(exported.queue.drainSync(picture(kind), TARGET, 60_000)).toBe(
        "context-lost",
      );
      expect(await saved.queue.drainAsync(picture(kind), TARGET, {})).toBe(
        "context-lost",
      );
    },
  );

  it("that hands out no marks is waited for instead", () => {
    const card = new CardStandIn(SIZE, () => 5);
    card.refusesMarks = true;
    const job = picture("fold");

    const last = live(card, job).at(-1);

    expect(last).toMatchObject({ done: true, lost: false });
    expect(everyPixelOnce(card)).toBe(true);
    expect(card.waitingMs).toBe(0);
    expect(job.msPerPxEstimate).toBeCloseTo(5);
    expect(job.stat.strips).toBeLessThan(ALL / 20);
  });
});

describe("a picture traced in one go", () => {
  it("is finished although the page's event loop never turns", () => {
    const card = new CardStandIn(SIZE, withDearRows);
    const job = picture("fold", CAPTURE_PACE);

    expect(card.queue.drainSync(job, TARGET, 60_000)).toBe("done");
    expect(everyPixelOnce(card)).toBe(true);
    expect(card.waitingMs).toBe(0);
  });

  it("waits for the card once a queueful, not once a strip", () => {
    const waitMs = 80;
    const card = new CardStandIn(SIZE, () => 0.5, { waitMs, turnMs: 16 });
    const job = picture("fold", CAPTURE_PACE);

    card.queue.drainSync(job, TARGET, 60_000);

    const waits = (card.now() - card.workMs) / waitMs;
    expect(waits).toBeLessThan(job.stat.strips / 3);
  });

  it("is given up once it has cost too much, with nothing left on the card", () => {
    const card = new CardStandIn(SIZE, () => 0.5);
    const job = picture("fold", CAPTURE_PACE);

    expect(card.queue.drainSync(job, TARGET, 1000)).toBe("ceiling");
    expect(card.now()).toBeGreaterThan(1000);
    expect(card.now()).toBeLessThan(2000);
    expect(card.waitingMs).toBe(0);
    expect(card.marks.size).toBe(0);
  });
});

describe("a picture that is saved", () => {
  it("says how far it is, and is not shown before it is through", async () => {
    const card = new CardStandIn(SIZE, () => 0.5);
    const progress: number[] = [];
    const pump = vi.spyOn(card.queue, "pump");

    const outcome = await card.queue.drainAsync(
      picture("fold", CAPTURE_PACE),
      TARGET,
      { onProgress: (fraction) => progress.push(fraction) },
    );

    expect(outcome).toBe("done");
    expect(everyPixelOnce(card)).toBe(true);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
    expect(progress[0]).toBe(0);
    expect(progress.at(-1)).toBeGreaterThan(0.9);
    expect(progress.at(-1)).toBeLessThan(1);
    expect(pump.mock.results.some(({ value }) => value.present)).toBe(false);
  });

  it("stops at the next look when it is cancelled, once the card is through", async () => {
    const card = new CardStandIn(SIZE, () => 5);
    let looks = 0;

    const outcome = await card.queue.drainAsync(
      picture("fold", CAPTURE_PACE),
      TARGET,
      { cancelled: () => ++looks === 3 },
    );

    expect(outcome).toBe("cancelled");
    expect(looks).toBe(3);
    expect(drawn(card)).toBeLessThan(ALL / 10);
    expect(card.waitingMs).toBe(0);
    expect(card.marks.size).toBe(0);
  });

  it("returns after a cancelled card stops reporting and preserves the pending fences", async () => {
    const card = new CardStandIn(SIZE, () => 1);
    const job = picture("fold", CAPTURE_PACE);
    card.hangs = true;
    let activeMarks = 0;

    const outcome = await card.queue.drainAsync(job, TARGET, {
      cancelled: () => {
        activeMarks = card.marksMade;
        return activeMarks > 0;
      },
    });

    expect(outcome).toBe("cancel-timeout");
    expect(card.now()).toBeLessThan(5100);
    expect(card.marksMade).toBe(activeMarks);
    expect(card.queue.backlogSnapshot?.count).toBe(activeMarks);
    expect(job.inFlight).toHaveLength(0);

    const next = picture("fold");
    card.queue.adoptBacklog(next);
    expect(next.inFlight).toHaveLength(activeMarks);
    card.hangs = false;
    expect(live(card, next).at(-1)?.done).toBe(true);
    expect(card.marks.size).toBe(0);
  });

  it("does not submit any strips for a save cancelled before tracing", async () => {
    const card = new CardStandIn(SIZE, () => 1);
    const outcome = await card.queue.drainAsync(
      picture("fold", CAPTURE_PACE),
      TARGET,
      {
        cancelled: () => true,
      },
    );

    expect(outcome).toBe("cancelled");
    expect(drawn(card)).toBe(0);
  });

  it("can be cancelled on a card that dies meanwhile", async () => {
    const card = new CardStandIn(SIZE, () => 5);
    let looks = 0;

    const outcome = await card.queue.drainAsync(
      picture("fold", CAPTURE_PACE),
      TARGET,
      { cancelled: () => ++looks === 2 && (card.lost = true) },
    );

    expect(outcome).toBe("cancelled");
  });
});
