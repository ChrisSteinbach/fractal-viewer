import { flameAccumBudgetBuckets } from "./flame-accum-budget";
import { clampSupersampleToBudget } from "./flame-histogram";

// ---------------------------------------------------------------------------
// Device-aware accumulation budget policy
// ---------------------------------------------------------------------------

describe("flameAccumBudgetBuckets", () => {
  /** MiB → buckets, restating the contract: one bucket = 32 bytes (one
   * Float64 hit + three Float64 color channels). */
  const buckets = (mib: number) => Math.floor((mib * 1024 * 1024) / 32);

  it("keeps the flat 300 MiB phone floor on coarse-pointer devices, ignoring reported memory", () => {
    // Flagship phones report the capped deviceMemory maximum of 8 — exactly
    // the devices the conservative floor exists for, so the report is ignored.
    expect(flameAccumBudgetBuckets(8, true)).toBe(buckets(300));
  });

  it("scales the desktop budget with reported device memory", () => {
    expect(flameAccumBudgetBuckets(4, false)).toBe(buckets(1280));
  });

  it("assumes a desktop-class budget when deviceMemory is unavailable (Firefox/Safari)", () => {
    expect(flameAccumBudgetBuckets(undefined, false)).toBe(buckets(2560));
  });

  it("never drops below the phone-safe floor on tiny-memory desktops", () => {
    expect(flameAccumBudgetBuckets(0.25, false)).toBe(buckets(300));
  });

  it("caps the budget even if a future UA reports more than 8 GiB", () => {
    expect(flameAccumBudgetBuckets(64, false)).toBe(buckets(2560));
  });

  it("lets a desktop run 3x supersample on a full 4K drawing buffer", () => {
    // The original complaint: under the old flat 300 MiB budget a
    // 64 GB desktop with a big monitor couldn't even get 2x.
    const budget = flameAccumBudgetBuckets(8, false);
    expect(clampSupersampleToBudget(3840, 2160, 3, budget)).toBe(3);
  });

  it("still pins a hi-DPI phone to 1x, unchanged from the flat-budget behavior", () => {
    const budget = flameAccumBudgetBuckets(8, true);
    expect(clampSupersampleToBudget(1080, 2340, 3, budget)).toBe(1);
  });
});
