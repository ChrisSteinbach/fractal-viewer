import { exitCodeOf, judgePage, pagesToVisit, pageWait } from "./runner-pages";
import type { BenchAsk } from "./runner-pages";

const nothing: BenchAsk = {
  only: [],
  surface: false,
  backendSmoke: false,
  surfaceHeavyLeg: false,
};
const MINUTE = 60_000;

describe("the pages that a run visits", () => {
  it.each<[string, Partial<BenchAsk>, string[]]>([
    ["nothing in particular", {}, ["flame", "glass", "real-light"]],
    [
      "Surface too",
      { surface: true },
      ["flame", "glass", "real-light", "surface"],
    ],
    ["one renderer", { only: ["glass"] }, ["glass"]],
    ["one share of Flame's list", { shard: "3/63" }, ["flame"]],
    ["some of Flame's systems", { scenarios: "fern" }, ["flame"]],
    ["Flame's four programs", { backendSmoke: true }, ["flame"]],
    ["a share of Flame, by name", { only: ["flame"], shard: "1/2" }, ["flame"]],
  ])("asked for %s", (_, ask, pages) => {
    expect(pagesToVisit({ ...nothing, ...ask })).toEqual(pages);
  });

  it.each<[string, Partial<BenchAsk>]>([
    ["two renderers alone", { only: ["glass", "surface"] }],
    ["one alone and Surface too", { only: ["glass"], surface: true }],
    ["a share of a page that has no list", { only: ["glass"], shard: "1/2" }],
    ["some systems and Surface too", { scenarios: "fern", surface: true }],
    ["a share of the four programs", { backendSmoke: true, shard: "1/2" }],
  ])("refuses %s, rather than leave a part out", (_, ask) => {
    expect(() => pagesToVisit({ ...nothing, ...ask })).toThrow();
  });
});

describe("how long a page may take", () => {
  it.each<[string, Parameters<typeof pageWait>, number, boolean]>([
    ["each system of Flame's list", ["flame", nothing], 20, true],
    ["one share of it", ["flame", { ...nothing, shard: "8/63" }], 45, false],
    [
      "the four programs",
      ["flame", { ...nothing, backendSmoke: true }],
      5,
      false,
    ],
    ["Glass", ["glass", nothing], 20, false],
    ["Real light", ["real-light", nothing], 20, false],
    ["Surface", ["surface", nothing], 30, false],
    [
      "Surface with an hour's leg",
      ["surface", { ...nothing, surfaceHeavyLeg: true }],
      60,
      false,
    ],
  ])("%s", (_, asked, minutes, perScenario) => {
    expect(pageWait(...asked)).toEqual({
      timeoutMs: minutes * MINUTE,
      perScenario,
    });
  });
});

describe("what a page's results are worth", () => {
  it.each<[string, Parameters<typeof judgePage>, string]>([
    ["Flame agrees", ["flame", { agreement: "pass" }, nothing], "passed"],
    ["Flame does not", ["flame", { agreement: "fail" }, nothing], "failed"],
    [
      "Flame had no GPU",
      ["flame", { agreement: "skipped" }, nothing],
      "nothing",
    ],
    ["Flame published nothing", ["flame", {}, nothing], "nothing"],
    ["Glass agrees", ["glass", { glass: { pass: true } }, nothing], "passed"],
    [
      "Glass does not",
      ["glass", { glass: { pass: false } }, nothing],
      "failed",
    ],
    [
      "Real light had no GPU",
      ["real-light", { realLight: { skipped: "no WebGPU" } }, nothing],
      "nothing",
    ],
    [
      "Surface agrees",
      ["surface", { surfaceDe: { verdict: "pass" } }, nothing],
      "passed",
    ],
    [
      "Surface's device went wrong",
      ["surface", { surfaceDe: { verdict: "device-unreliable" } }, nothing],
      "nothing",
    ],
  ])("%s", (_, asked, judgement) => {
    expect(judgePage(...asked)).toBe(judgement);
  });

  it.each([
    [{ pass: true, scenarios: ["a", "b", "c", "d"] }, "passed"],
    [{ pass: true, scenarios: ["a", "b", "c"] }, "failed"],
    [{ pass: false, scenarios: ["a", "b", "c", "d"] }, "failed"],
    [undefined, "failed"],
  ])("the smoke needs all four programs: %j", (backendSmoke, judgement) => {
    const ask = { ...nothing, backendSmoke: true };
    expect(judgePage("flame", { backendSmoke }, ask)).toBe(judgement);
  });

  it("another page's success does not count for this one", () => {
    expect(judgePage("glass", { agreement: "pass" }, nothing)).toBe("nothing");
  });
});

describe("the exit code", () => {
  it.each([
    [["passed", "passed"], 0],
    [["passed", "nothing"], 2],
    [["nothing", "failed", "passed"], 1],
  ] as const)("%j: %i", (judgements, code) => {
    expect(exitCodeOf(judgements)).toBe(code);
  });
});
