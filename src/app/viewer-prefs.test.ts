import {
  loadViewerPrefs,
  resolveAutoMotion,
  saveViewerPrefs,
  updateViewerPrefs,
} from "./viewer-prefs";

describe("resolveAutoMotion", () => {
  it.each([
    [undefined, false, true],
    [undefined, true, false],
    [true, true, true],
    [false, false, false],
  ] as const)(
    "resolves choice %s with reduced motion %s to %s",
    (choice, reduced, expected) => {
      expect(resolveAutoMotion(choice, reduced)).toBe(expected);
    },
  );
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Plain in-memory Storage double — no real window/jsdom involved. Mirrors
 * collection.test.ts's fake of the same shape. */
function fakeStorage(initial: Record<string, string> = {}) {
  const store: Record<string, string> = { ...initial };
  return {
    store,
    getItem: (k: string) => (k in store ? store[k] : null),
    setItem: (k: string, v: string) => {
      store[k] = v;
    },
  };
}

// ---------------------------------------------------------------------------
// loadViewerPrefs — absence, malformed input, and strict validation
// ---------------------------------------------------------------------------

describe("loadViewerPrefs", () => {
  it("returns {} when the key is absent", () => {
    const storage = fakeStorage();
    expect(loadViewerPrefs({ storage })).toEqual({});
  });

  it("returns {} for malformed JSON stored under the key", () => {
    const storage = fakeStorage({ "fractal-viewer:prefs": "not json{" });
    expect(loadViewerPrefs({ storage })).toEqual({});
  });

  it("returns {} when the stored JSON is a quoted string, not an object", () => {
    const storage = fakeStorage({ "fractal-viewer:prefs": '"hi"' });
    expect(loadViewerPrefs({ storage })).toEqual({});
  });

  it("returns {} when the stored JSON is a bare number, not an object", () => {
    const storage = fakeStorage({ "fractal-viewer:prefs": "5" });
    expect(loadViewerPrefs({ storage })).toEqual({});
  });

  it("returns {} when the stored JSON is null", () => {
    const storage = fakeStorage({ "fractal-viewer:prefs": "null" });
    expect(loadViewerPrefs({ storage })).toEqual({});
  });

  it("returns {} when the stored JSON is an array", () => {
    const storage = fakeStorage({ "fractal-viewer:prefs": "[1,2]" });
    expect(loadViewerPrefs({ storage })).toEqual({});
  });

  it("drops a non-boolean autoMotion (a string), leaving it undefined", () => {
    const storage = fakeStorage({
      "fractal-viewer:prefs": '{"autoMotion":"yes"}',
    });
    expect(loadViewerPrefs({ storage }).autoMotion).toBeUndefined();
  });

  it("drops a non-boolean autoMotion (a number), leaving it undefined", () => {
    const storage = fakeStorage({ "fractal-viewer:prefs": '{"autoMotion":1}' });
    expect(loadViewerPrefs({ storage }).autoMotion).toBeUndefined();
  });

  it("drops a non-boolean surfacePreview, leaving it undefined", () => {
    const storage = fakeStorage({
      "fractal-viewer:prefs": '{"surfacePreview":"off"}',
    });
    expect(loadViewerPrefs({ storage }).surfacePreview).toBeUndefined();
  });

  it("keeps a stored light marker choice and drops a non-boolean one", () => {
    const stored = fakeStorage({
      "fractal-viewer:prefs": '{"lightMarkers":true}',
    });
    expect(loadViewerPrefs({ storage: stored }).lightMarkers).toBe(true);

    const junk = fakeStorage({
      "fractal-viewer:prefs": '{"lightMarkers":"yes"}',
    });
    expect(loadViewerPrefs({ storage: junk }).lightMarkers).toBeUndefined();
  });

  it("keeps a stored choice about links and drops a non-boolean one", () => {
    const stored = fakeStorage({
      "fractal-viewer:prefs": '{"linkRenderer":true}',
    });
    expect(loadViewerPrefs({ storage: stored }).linkRenderer).toBe(true);

    const junk = fakeStorage({
      "fractal-viewer:prefs": '{"linkRenderer":"surface"}',
    });
    expect(loadViewerPrefs({ storage: junk }).linkRenderer).toBeUndefined();
  });

  it("returns {} when getItem throws instead of propagating", () => {
    const storage = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {},
    };
    expect(loadViewerPrefs({ storage })).toEqual({});
  });
});

// ---------------------------------------------------------------------------
// saveViewerPrefs — key, encoding, and write-failure handling
// ---------------------------------------------------------------------------

describe("saveViewerPrefs", () => {
  it("writes to the fractal-viewer:prefs key with the prefs JSON-encoded", () => {
    const setItem = vi.fn();
    const storage = { getItem: () => null, setItem };

    saveViewerPrefs({ autoMotion: true }, { storage });

    expect(setItem).toHaveBeenCalledWith(
      "fractal-viewer:prefs",
      JSON.stringify({ autoMotion: true }),
    );
  });

  it("swallows a throwing setItem instead of propagating", () => {
    const storage = {
      getItem: () => null,
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    expect(() =>
      saveViewerPrefs({ autoMotion: true }, { storage }),
    ).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// Round-trip — save then load through one shared fake storage
// ---------------------------------------------------------------------------

describe("saveViewerPrefs / loadViewerPrefs round-trip", () => {
  it("round-trips { autoMotion: true }", () => {
    const storage = fakeStorage();
    saveViewerPrefs({ autoMotion: true }, { storage });
    expect(loadViewerPrefs({ storage })).toEqual({ autoMotion: true });
  });

  it("round-trips { autoMotion: false }, preserving false rather than treating it as absent", () => {
    const storage = fakeStorage();
    saveViewerPrefs({ autoMotion: false }, { storage });
    expect(loadViewerPrefs({ storage }).autoMotion).toBe(false);
  });

  it("round-trips { surfacePreview: false }, preserving false rather than treating it as absent", () => {
    const storage = fakeStorage();
    saveViewerPrefs({ surfacePreview: false }, { storage });
    expect(loadViewerPrefs({ storage }).surfacePreview).toBe(false);
  });

  it("round-trips an empty prefs object", () => {
    const storage = fakeStorage();
    saveViewerPrefs({}, { storage });
    expect(loadViewerPrefs({ storage })).toEqual({});
  });
});

// ---------------------------------------------------------------------------
// updateViewerPrefs — the merge write path
// ---------------------------------------------------------------------------

describe("updateViewerPrefs", () => {
  it("writes one pref without erasing the others already stored", () => {
    const storage = fakeStorage({
      "fractal-viewer:prefs": '{"autoMotion":false}',
    });

    updateViewerPrefs({ surfacePreview: false }, { storage });

    expect(loadViewerPrefs({ storage })).toEqual({
      autoMotion: false,
      surfacePreview: false,
    });
  });

  it("overwrites the patched pref's previous value", () => {
    const storage = fakeStorage({
      "fractal-viewer:prefs": '{"surfacePreview":false,"autoMotion":true}',
    });

    updateViewerPrefs({ surfacePreview: true }, { storage });

    expect(loadViewerPrefs({ storage })).toEqual({
      autoMotion: true,
      surfacePreview: true,
    });
  });

  it("starts from {} when the stored document is malformed, still saving the patch", () => {
    const storage = fakeStorage({ "fractal-viewer:prefs": "not json{" });

    updateViewerPrefs({ autoMotion: true }, { storage });

    expect(loadViewerPrefs({ storage })).toEqual({ autoMotion: true });
  });
});
