import { StripCostEvidence } from "./strip-evidence";
import {
  newStripJob,
  SETTLE_PACE,
  stripJobCoverage,
  stripJobSnapshot,
} from "./strip-job";
import { stripPrices } from "./strip-prices";
import { CardStandIn } from "./strip-queue.fixture";

it("coverage discounts only this job's own unretired submissions", () => {
  expect(
    stripJobCoverage({
      planner: { plannedPx: 60, totalPx: 100 },
      inFlightPx: 80,
      inheritedPx: 70,
    }),
  ).toBe(0.5);
});

describe("the snapshot for ?stripdiag", () => {
  const SIZE = { width: 120, height: 90 };
  const pumped = () => {
    const work = { foldClass: true, fourD: false, measuredMsPerPx: 2 };
    const prices = stripPrices(work, new StripCostEvidence());
    const job = newStripJob(SIZE, prices, SETTLE_PACE);
    const card = new CardStandIn(SIZE, () => 2);
    card.queue.pump(job, null);
    return { job, prices };
  };

  it("says what waits on the card, and what that may cost", () => {
    const { job, prices } = pumped();
    const px = job.inFlightPx;

    const shot = stripJobSnapshot(job, SIZE, 100)!;

    expect(px).toBeGreaterThan(0);
    expect(shot).toMatchObject({
      ...SIZE,
      queue: {
        inFlightPx: px,
        estimatedMs: px * 2,
        worstMs: px * prices.queueWorstMsPerPx,
        pricesFinite: true,
      },
      presentInMs: SETTLE_PACE.presentIntervalMs - 100,
    });
    expect(shot.diagnostic.fencesCreated).toBe(shot.queue.inFlightCount);
  });

  it("shows a price that would let nothing or everything through", () => {
    const { job } = pumped();

    const shot = stripJobSnapshot({ ...job, queueWorstMsPerPx: NaN }, SIZE, 0);

    expect(shot?.queue.pricesFinite).toBe(false);
  });

  it("is nothing where no picture is being traced", () => {
    expect(stripJobSnapshot(null, SIZE, 0)).toBeNull();
  });
});
