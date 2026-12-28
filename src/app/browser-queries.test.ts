// @vitest-environment jsdom
import {
  copyToClipboard,
  flamePerfEnabled,
  prefersReducedMotion,
} from "./browser-queries";

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("copying to the clipboard", () => {
  it("says it copied", async () => {
    vi.stubGlobal("navigator", {
      clipboard: { writeText: () => Promise.resolve() },
    });

    expect(await copyToClipboard("link")).toBe(true);
  });

  it("says it did not where the browser has no clipboard", async () => {
    vi.stubGlobal("navigator", {});

    expect(await copyToClipboard("link")).toBe(false);
  });

  it("says it did not when the write is refused", async () => {
    vi.stubGlobal("navigator", {
      clipboard: { writeText: () => Promise.reject(new Error("no")) },
    });

    expect(await copyToClipboard("link")).toBe(false);
  });
});

describe("the reduced-motion preference", () => {
  it("follows the media query", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));

    expect(prefersReducedMotion()).toBe(true);
  });

  it("is off where the browser cannot say", () => {
    vi.stubGlobal("matchMedia", undefined);

    expect(prefersReducedMotion()).toBe(false);
  });
});

describe("?flameperf", () => {
  it("is on with no value", () => {
    window.history.replaceState(null, "", "/?flameperf");

    expect(flamePerfEnabled()).toBe(true);
  });

  it("is off unless the address asks", () => {
    expect(flamePerfEnabled()).toBe(false);
  });
});
