import { DEFAULT_FLAME_PALETTE } from "../flame/flame-params";
import { decodeScene, encodeScene } from "./persist";
import { fromSnapshot, toSnapshot } from "./scene-snapshot";
import type { SceneSnapshot } from "./scene-snapshot";
import {
  MAX_CUSTOM_PALETTE_STOPS,
  MIN_CUSTOM_PALETTE_STOPS,
} from "../look/palette";
import {
  BALLOON_PALETTE_INHERIT,
  DEFAULT_BALLOON_PALETTE,
} from "./state-model";
import {
  DEFAULT_BALLOON_RADIUS,
  DEFAULT_BALLOON_TINT,
  DEFAULT_BALLOON_TINT_STRENGTH,
  DEFAULT_COLOR_GAMMA,
  DEFAULT_FOG_DENSITY,
  DEFAULT_FOG_TINT,
  DEFAULT_FOG_TINT_STRENGTH,
  DEFAULT_FOUR_D_COLOR,
  DEFAULT_GLOW_BRIGHTNESS,
  DEFAULT_SOLID_PALETTE,
  DEFAULT_SYMMETRY_PLANE,
  DEFAULT_SYMMETRY_ORDER,
  MAX_BALLOON_RADIUS,
  MAX_BALLOON_TINT_STRENGTH,
  MAX_COLOR_GAMMA,
  MAX_FOG_DENSITY,
  MAX_FOG_TINT_STRENGTH,
  MAX_GLOW_BRIGHTNESS,
  MAX_SYMMETRY_ORDER,
  MIN_BALLOON_RADIUS,
  MIN_BALLOON_TINT_STRENGTH,
  MIN_COLOR_GAMMA,
  MIN_FOG_DENSITY,
  MIN_FOG_TINT_STRENGTH,
  MIN_GLOW_BRIGHTNESS,
  MIN_SYMMETRY_ORDER,
} from "./state-params";
import { initialState } from "./state-initial";
import { setSymmetryOrder, setSymmetryTwist } from "./state-composition";
import type { AppState } from "./state-model";

import { b64url, decodePayload, baseSnapshot } from "./persist.fixture";

// ---------------------------------------------------------------------------
// Custom palette — the one user-authored gradient slot. Absent,
// malformed, or an out-of-range stop count all quietly decode to `undefined`
// rather than rejecting the scene; all five primary palette selections accept
// "custom" only when a valid payload decoded alongside it. Balloon has its
// own independent slot (see decodeCustomPalette).
// ---------------------------------------------------------------------------

describe("decodeScene customPalette", () => {
  it("round-trips one shared payload backing all five primary Custom selections", () => {
    const base = baseSnapshot();
    const snapshot: SceneSnapshot = {
      ...base,
      rampPaletteId: "custom",
      background: { mode: "flame", flamePaletteId: "custom" },
      flame: { ...base.flame, paletteId: "custom" },
      solid: { ...base.solid, paletteId: "custom" },
      surface: { ...base.surface, paletteId: "custom" },
      customPalette: {
        stops: [
          [1, 0, 0],
          [0, 0, 1],
        ],
      },
    };

    const encoded = encodeScene(snapshot);
    const payload = decodePayload(encoded);
    const result = decodeScene(encoded)!;

    expect(payload.customPalette).toEqual({
      stops: ["#ff0000", "#0000ff"],
    });
    expect(payload).not.toHaveProperty("rampCustomPalette");
    expect(payload).not.toHaveProperty("flameCustomPalette");
    expect(payload).not.toHaveProperty("solidCustomPalette");
    expect(payload).not.toHaveProperty("surfaceCustomPalette");
    expect(payload).not.toHaveProperty("backgroundCustomPalette");
    expect(result.customPalette).toEqual(snapshot.customPalette);
    expect(result.rampPaletteId).toBe("custom");
    expect(result.flame.paletteId).toBe("custom");
    expect(result.solid.paletteId).toBe("custom");
    expect(result.surface.paletteId).toBe("custom");
    expect(result.background.flamePaletteId).toBe("custom");
    expect(result.balloonCustomPalette).toBeUndefined();
  });

  it("round-trips custom palette stops and a custom flame paletteId selection", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      flame: { ...baseSnapshot().flame, paletteId: "custom" },
      customPalette: {
        stops: [
          [0.2, 0.4, 0.6],
          [0.8, 0.4, 0.2],
        ],
      },
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.customPalette).toEqual({
      stops: [
        [0.2, 0.4, 0.6],
        [0.8, 0.4, 0.2],
      ],
    });
    expect(result!.flame.paletteId).toBe("custom");
  });

  it("round-trips a custom solid paletteId selection alongside the same payload", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      solid: { ...baseSnapshot().solid, paletteId: "custom" },
      customPalette: {
        stops: [
          [0.2, 0.4, 0.6],
          [0.8, 0.4, 0.2],
        ],
      },
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.customPalette).toEqual({
      stops: [
        [0.2, 0.4, 0.6],
        [0.8, 0.4, 0.2],
      ],
    });
    expect(result!.solid.paletteId).toBe("custom");
  });

  it("omits customPalette from the encoded payload when the snapshot has none", () => {
    const payload = decodePayload(encodeScene(baseSnapshot()));
    expect("customPalette" in payload).toBe(false);
  });

  it("decodes back to an undefined customPalette when the snapshot has none", () => {
    const result = decodeScene(encodeScene(baseSnapshot()));
    expect(result!.customPalette).toBeUndefined();
  });

  it("falls back to the default for a custom flame paletteId with no customPalette payload", () => {
    const raw = {
      ...baseSnapshot(),
      flame: { ...baseSnapshot().flame, paletteId: "custom" },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.flame.paletteId).toBe(DEFAULT_FLAME_PALETTE);
    expect(result!.customPalette).toBeUndefined();
  });

  it("falls back to the default for a custom solid paletteId with no customPalette payload", () => {
    const raw = {
      ...baseSnapshot(),
      solid: { ...baseSnapshot().solid, paletteId: "custom" },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.solid.paletteId).toBe(DEFAULT_SOLID_PALETTE);
    expect(result!.customPalette).toBeUndefined();
  });

  it("round-trips a custom surface paletteId selection alongside the same payload", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      surface: { ...baseSnapshot().surface, paletteId: "custom" },
      customPalette: {
        stops: [
          [0.2, 0.4, 0.6],
          [0.8, 0.4, 0.2],
        ],
      },
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.customPalette).toEqual({
      stops: [
        [0.2, 0.4, 0.6],
        [0.8, 0.4, 0.2],
      ],
    });
    expect(result!.surface.paletteId).toBe("custom");
  });

  it("falls back to the default for a custom surface paletteId with no customPalette payload", () => {
    const raw = {
      ...baseSnapshot(),
      surface: { ...baseSnapshot().surface, paletteId: "custom" },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.surface.paletteId).toBe(DEFAULT_SOLID_PALETTE);
    expect(result!.customPalette).toBeUndefined();
  });

  it("drops the payload and demotes a custom paletteId when stops is not an array", () => {
    const raw = {
      ...baseSnapshot(),
      flame: { ...baseSnapshot().flame, paletteId: "custom" },
      customPalette: { stops: "not-an-array" },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.customPalette).toBeUndefined();
    expect(result!.flame.paletteId).toBe(DEFAULT_FLAME_PALETTE);
    // The rest of the scene survives — this is a quiet fallback, not a
    // whole-scene rejection.
    expect(result!.transforms).toHaveLength(1);
  });

  it("drops the payload and demotes a custom paletteId when there are too few stops", () => {
    const tooFew = Array.from(
      { length: MIN_CUSTOM_PALETTE_STOPS - 1 },
      () => "#ff0000",
    );
    const raw = {
      ...baseSnapshot(),
      flame: { ...baseSnapshot().flame, paletteId: "custom" },
      customPalette: { stops: tooFew },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.customPalette).toBeUndefined();
    expect(result!.flame.paletteId).toBe(DEFAULT_FLAME_PALETTE);
  });

  it("drops the payload and demotes a custom paletteId when there are too many stops", () => {
    const tooMany = Array.from(
      { length: MAX_CUSTOM_PALETTE_STOPS + 1 },
      () => "#ff0000",
    );
    const raw = {
      ...baseSnapshot(),
      flame: { ...baseSnapshot().flame, paletteId: "custom" },
      customPalette: { stops: tooMany },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.customPalette).toBeUndefined();
    expect(result!.flame.paletteId).toBe(DEFAULT_FLAME_PALETTE);
  });

  it("drops the payload when a stop entry is a short hex shorthand", () => {
    const raw = {
      ...baseSnapshot(),
      flame: { ...baseSnapshot().flame, paletteId: "custom" },
      customPalette: { stops: ["#ff00", "#00ff00"] },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.customPalette).toBeUndefined();
    expect(result!.flame.paletteId).toBe(DEFAULT_FLAME_PALETTE);
  });

  it("drops the payload when a stop entry is not a string", () => {
    const raw = {
      ...baseSnapshot(),
      flame: { ...baseSnapshot().flame, paletteId: "custom" },
      customPalette: { stops: [123, "#00ff00"] },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.customPalette).toBeUndefined();
    expect(result!.flame.paletteId).toBe(DEFAULT_FLAME_PALETTE);
  });

  it("drops the payload when it is not a plain object", () => {
    const raw = { ...baseSnapshot(), customPalette: "gradient" };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.customPalette).toBeUndefined();
  });

  it("drops a null customPalette payload", () => {
    const raw = { ...baseSnapshot(), customPalette: null };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.customPalette).toBeUndefined();
  });

  it("accepts uppercase hex digits in stop entries", () => {
    const raw = {
      ...baseSnapshot(),
      flame: { ...baseSnapshot().flame, paletteId: "custom" },
      customPalette: { stops: ["#FF0000", "#00FF00"] },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.customPalette).toEqual({
      stops: [
        [1, 0, 0],
        [0, 1, 0],
      ],
    });
    expect(result!.flame.paletteId).toBe("custom");
  });
});

// ---------------------------------------------------------------------------
// Ramp palettes — the full-resolution payload an imported `.flame` gradient
// rides in both palette slots. The `{ ramp }` wire form is one concatenated
// lowercase-hex string, 6 chars per entry; the decode contract is the same
// quiet-drop-never-repair rule as the stops form. See decodeRampPalette.
// ---------------------------------------------------------------------------

describe("decodeScene ramp palettes", () => {
  it("round-trips a ramp in the shared slot with entries intact", () => {
    // Channel values of the form k/255 are byte-exact through the hex form.
    const ramp = { kind: "ramp" as const, entries: byteRamp(64) };
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      rampPaletteId: "custom",
      customPalette: ramp,
    };
    const encoded = encodeScene(s);
    const payload = decodePayload(encoded);
    const result = decodeScene(encoded)!;

    expect(payload.customPalette).toEqual({
      ramp: byteRampHex(64),
    });
    expect(result.customPalette).toEqual(ramp);
    expect(result.rampPaletteId).toBe("custom");
  });

  it("round-trips a linear blend and writes the key only for it", () => {
    const linear = {
      kind: "ramp" as const,
      entries: byteRamp(4),
      blend: "linear" as const,
    };
    const encoded = encodeScene({ ...baseSnapshot(), customPalette: linear });
    expect(decodePayload(encoded).customPalette).toEqual({
      ramp: byteRampHex(4),
      blend: "linear",
    });
    expect(decodeScene(encoded)!.customPalette).toEqual(linear);
  });

  it("quietly drops a ramp whose blend is not a known value", () => {
    const raw = {
      ...baseSnapshot(),
      customPalette: { ramp: byteRampHex(2), blend: "cubic" },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.customPalette).toBeUndefined();
  });

  it("round-trips a ramp in the balloon's independent slot", () => {
    const ramp = { kind: "ramp" as const, entries: byteRamp(3) };
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      balloonPaletteId: "custom",
      balloonCustomPalette: ramp,
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.balloonCustomPalette).toEqual(ramp);
    expect(result!.balloonPaletteId).toBe("custom");
  });

  it("does not quantize an already byte-aligned ramp's channels", () => {
    const ramp = { kind: "ramp" as const, entries: byteRamp(5) };
    const result = decodeScene(
      encodeScene({ ...baseSnapshot(), customPalette: ramp }),
    );
    expect(result!.customPalette).toEqual(ramp);
  });

  it.each([
    ["a non-string ramp", 42],
    ["a null ramp", null],
    ["a length that is not a multiple of 6", "ff0000f"],
    ["an empty ramp", ""],
    ["one entry (below the minimum)", "ff0000"],
    ["bad hex characters", "ff00zz000000"],
  ])("quietly drops %s", (_name, rampValue) => {
    const raw = { ...baseSnapshot(), customPalette: { ramp: rampValue } };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.customPalette).toBeUndefined();
  });

  it("quietly drops a ramp past MAX_RAMP_ENTRIES instead of truncating it", () => {
    const hex = byteRampHex(4097);
    const raw = { ...baseSnapshot(), customPalette: { ramp: hex } };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.customPalette).toBeUndefined();
  });

  it("accepts a ramp at exactly MAX_RAMP_ENTRIES", () => {
    const ramp = { kind: "ramp" as const, entries: byteRamp(4096) };
    const result = decodeScene(
      encodeScene({ ...baseSnapshot(), customPalette: ramp }),
    );
    expect(result!.customPalette).toEqual(ramp);
  });

  it("accepts uppercase hex digits in a hand-crafted ramp", () => {
    const raw = { ...baseSnapshot(), customPalette: { ramp: "FF00000000FF" } };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.customPalette).toEqual({
      kind: "ramp",
      entries: [
        [1, 0, 0],
        [0, 0, 1],
      ],
    });
  });

  it("reads a payload carrying both keys as the stops form it predates", () => {
    const raw = {
      ...baseSnapshot(),
      customPalette: { stops: ["#ff0000", "#0000ff"], ramp: "ffff00" },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.customPalette).toEqual({
      stops: [
        [1, 0, 0],
        [0, 0, 1],
      ],
    });
  });
});

/** An `n`-entry ramp whose channels are all exact k/255 byte values, so the
 * wire round-trip is byte-exact (the real flam3 import case). */
function byteRamp(n: number): [number, number, number][] {
  return Array.from({ length: n }, (_, i) => [
    (i % 256) / 255,
    (255 - (i % 256)) / 255,
    i % 2 === 0 ? 64 / 255 : 191 / 255,
  ]);
}

/** The concatenated hex wire form of {@link byteRamp}, 6 chars per entry. */
function byteRampHex(n: number): string {
  return byteRamp(n)
    .map((stop) =>
      stop
        .map((v) =>
          Math.round(Math.min(1, Math.max(0, v)) * 255)
            .toString(16)
            .padStart(2, "0"),
        )
        .join(""),
    )
    .join("");
}

// ---------------------------------------------------------------------------
// Position axis colors — the "by position" color mode's three
// user-picked axis colors. Optional like customPalette, and shares its
// quiet-fallback decode contract; see color.ts's PositionAxisColors.
// ---------------------------------------------------------------------------

describe("decodeScene positionAxisColors", () => {
  it("round-trips the three axis colors", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      positionAxisColors: {
        x: [0.2, 0.4, 0.6],
        y: [1, 0, 0],
        z: [0, 0.4, 1],
      },
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.positionAxisColors).toEqual({
      x: [0.2, 0.4, 0.6],
      y: [1, 0, 0],
      z: [0, 0.4, 1],
    });
  });

  it("omits positionAxisColors from the encoded payload when the snapshot has none", () => {
    const payload = decodePayload(encodeScene(baseSnapshot()));
    expect("positionAxisColors" in payload).toBe(false);
  });

  it("decodes back to undefined when the snapshot has none", () => {
    const result = decodeScene(encodeScene(baseSnapshot()));
    expect(result!.positionAxisColors).toBeUndefined();
  });

  it("quietly drops a malformed positionAxisColors instead of rejecting the scene", () => {
    const raw = {
      ...baseSnapshot(),
      positionAxisColors: { x: "#ff00", y: "#00ff00", z: "#0000ff" },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.positionAxisColors).toBeUndefined();
    // The rest of the scene survives — this is a quiet fallback, not a
    // whole-scene rejection.
    expect(result!.transforms).toHaveLength(1);
  });

  it("quietly drops a positionAxisColors payload missing an axis", () => {
    const raw = {
      ...baseSnapshot(),
      positionAxisColors: { x: "#ff0000", y: "#00ff00" },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.positionAxisColors).toBeUndefined();
  });

  it("quietly drops a non-object positionAxisColors", () => {
    const raw = { ...baseSnapshot(), positionAxisColors: "red" };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.positionAxisColors).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Ramp palette — the height/radius color-mode ramps' gradient
// selection. A top-level sibling of colorGamma, not nested under flame/solid,
// but sharing their exact quiet-fallback contract and the one customPalette
// slot (see decodeFlameParams / decodeCustomPalette).
// ---------------------------------------------------------------------------

describe("decodeScene rampPaletteId", () => {
  it("round-trips a non-default rampPaletteId", () => {
    const s: SceneSnapshot = { ...baseSnapshot(), rampPaletteId: "ember" };
    expect(decodeScene(encodeScene(s))!.rampPaletteId).toBe("ember");
  });

  it("defaults quietly to legacy when rampPaletteId is absent", () => {
    // A hand-built payload with no `rampPaletteId` key at all.
    const raw = {
      transforms: baseSnapshot().transforms,
      numPoints: 100_000,
      pointSize: 1,
      colorMode: "transform",
      colorGamma: DEFAULT_COLOR_GAMMA,
      fourDColor: "wBlueOrange",
      fourDDepthFade: false,
      renderStyle: "depthFade",
      showGuides: true,
      flame: baseSnapshot().flame,
      solid: baseSnapshot().solid,
      symmetry: baseSnapshot().symmetry,
      glowBrightness: baseSnapshot().glowBrightness,
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.rampPaletteId).toBe("legacy");
  });

  it("falls back to legacy for an unknown rampPaletteId instead of rejecting the scene", () => {
    // Unlike every other top-level field, an unknown ramp palette does NOT
    // nuke the whole scene — mirrors flame.paletteId's fallback behavior.
    const raw = { ...baseSnapshot(), rampPaletteId: "chartreuse" };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.rampPaletteId).toBe("legacy");
  });

  it("falls back to legacy for a custom rampPaletteId with no customPalette payload", () => {
    const raw = { ...baseSnapshot(), rampPaletteId: "custom" };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.rampPaletteId).toBe("legacy");
    expect(result!.customPalette).toBeUndefined();
  });

  it("round-trips a custom rampPaletteId selection alongside its customPalette payload", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      rampPaletteId: "custom",
      customPalette: {
        stops: [
          [0.2, 0.4, 0.6],
          [0.8, 0.4, 0.2],
        ],
      },
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.customPalette).toEqual({
      stops: [
        [0.2, 0.4, 0.6],
        [0.8, 0.4, 0.2],
      ],
    });
    expect(result!.rampPaletteId).toBe("custom");
  });
});

// ---------------------------------------------------------------------------
// toSnapshot / fromSnapshot — customPalette carry/clear. These two
// projection functions had no direct tests before this field; the second
// test pins the spread-overwrite behavior undo (edit-session.ts) relies on.
// ---------------------------------------------------------------------------

describe("toSnapshot / fromSnapshot customPalette", () => {
  it("toSnapshot carries the customPalette slot", () => {
    const state: AppState = {
      ...initialState(true),
      customPalette: {
        stops: [
          [0.2, 0.4, 0.6],
          [0.8, 0.4, 0.2],
        ],
      },
    };
    expect(toSnapshot(state).customPalette).toEqual({
      stops: [
        [0.2, 0.4, 0.6],
        [0.8, 0.4, 0.2],
      ],
    });
  });

  it("fromSnapshot clears a base state's customPalette when the snapshot carries none", () => {
    const base: AppState = {
      ...initialState(true),
      customPalette: {
        stops: [
          [0.2, 0.4, 0.6],
          [0.8, 0.4, 0.2],
        ],
      },
    };
    // toSnapshot always emits the `customPalette` key (possibly undefined) —
    // unlike an object that never mentions the field at all, this is what
    // makes the spread in fromSnapshot actually overwrite base's slot rather
    // than leave it untouched.
    const snapshot = toSnapshot(initialState(true));
    expect(fromSnapshot(snapshot, base).customPalette).toBeUndefined();
  });

  it("toSnapshot carries a ramp payload through untouched — no 8-stop trim intercepts it", () => {
    // The regression this feature exists to stop: a ramp entering any
    // `stops.slice(0, MAX_CUSTOM_PALETTE_STOPS)` path would silently render
    // a flattened import. Neither the state projection nor the encode path
    // may repair, trim or convert the payload.
    const ramp = { kind: "ramp" as const, entries: byteRamp(256) };
    const state: AppState = {
      ...initialState(true),
      rampPaletteId: "custom",
      customPalette: ramp,
    };
    const snapshot = toSnapshot(state);
    expect(snapshot.customPalette).toBe(ramp);
    const result = decodeScene(encodeScene(snapshot));
    expect(result!.customPalette).toEqual(ramp);
    expect(result!.rampPaletteId).toBe("custom");
  });
});

// ---------------------------------------------------------------------------
// toSnapshot / fromSnapshot — positionAxisColors carry/clear, the
// same pairing as the customPalette block above. Unlike that block's
// "clears" test, this one builds the incoming snapshot from the bare
// baseSnapshot() helper rather than routing it through toSnapshot, so it
// also pins that fromSnapshot clears the field even when the snapshot
// object never declares the key at all (see fromSnapshot's own doc comment).
// ---------------------------------------------------------------------------

describe("toSnapshot / fromSnapshot positionAxisColors", () => {
  it("toSnapshot carries the positionAxisColors slot", () => {
    const state: AppState = {
      ...initialState(true),
      positionAxisColors: {
        x: [0.2, 0.4, 0.6],
        y: [1, 0, 0],
        z: [0, 0.4, 1],
      },
    };
    expect(toSnapshot(state).positionAxisColors).toEqual({
      x: [0.2, 0.4, 0.6],
      y: [1, 0, 0],
      z: [0, 0.4, 1],
    });
  });

  it("fromSnapshot clears positionAxisColors when the snapshot lacks it", () => {
    const base: AppState = {
      ...initialState(true),
      positionAxisColors: {
        x: [0.2, 0.4, 0.6],
        y: [1, 0, 0],
        z: [0, 0.4, 1],
      },
    };
    expect(
      fromSnapshot(baseSnapshot(), base).positionAxisColors,
    ).toBeUndefined();
  });

  it("fromSnapshot lands positionAxisColors on the state when the snapshot carries it", () => {
    const snapshot: SceneSnapshot = {
      ...baseSnapshot(),
      positionAxisColors: {
        x: [0.2, 0.4, 0.6],
        y: [1, 0, 0],
        z: [0, 0.4, 1],
      },
    };
    const next = fromSnapshot(snapshot, initialState(true));
    expect(next.positionAxisColors).toEqual({
      x: [0.2, 0.4, 0.6],
      y: [1, 0, 0],
      z: [0, 0.4, 1],
    });
  });
});

// ---------------------------------------------------------------------------
// Symmetry params — deliberately MORE lenient than flame/solid: a
// malformed field never rejects the scene, it just falls back to a default.
// ---------------------------------------------------------------------------

describe("decodeScene symmetry", () => {
  it("round-trips a non-default order and axis", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      symmetry: { order: 6, plane: "xy" },
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.symmetry).toEqual({ order: 6, plane: "xy" });
  });

  it("defaults quietly when the symmetry block is absent entirely", () => {
    // A hand-built payload with no `symmetry` key at all.
    const raw = {
      transforms: baseSnapshot().transforms,
      numPoints: 100_000,
      pointSize: 1,
      colorMode: "transform",
      renderStyle: "depthFade",
      showGuides: true,
      flame: baseSnapshot().flame,
      solid: baseSnapshot().solid,
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.symmetry).toEqual({
      order: DEFAULT_SYMMETRY_ORDER,
      plane: DEFAULT_SYMMETRY_PLANE,
    });
  });

  it("does not reject the scene for a non-finite order, defaulting it instead", () => {
    // Unlike flame/solid's numeric fields, a malformed order is cosmetic
    // geometry, not corruption — the scene survives.
    const raw = {
      ...baseSnapshot(),
      symmetry: { order: "nonsense", plane: "xz" },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.symmetry.order).toBe(DEFAULT_SYMMETRY_ORDER);
  });

  it("clamps an out-of-range order above the maximum down to the max", () => {
    const raw = { ...baseSnapshot(), symmetry: { order: 999, plane: "xz" } };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.symmetry.order).toBe(MAX_SYMMETRY_ORDER);
  });

  it("clamps an out-of-range order below the minimum up to the min", () => {
    const raw = { ...baseSnapshot(), symmetry: { order: -5, plane: "xz" } };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.symmetry.order).toBe(MIN_SYMMETRY_ORDER);
  });

  it("rounds a fractional order to the nearest integer", () => {
    const raw = { ...baseSnapshot(), symmetry: { order: 4.6, plane: "xz" } };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.symmetry.order).toBe(5);
  });

  it("falls back to xz for an unrecognized legacy axis instead of rejecting the scene", () => {
    // Unlike every other block, an unknown axis does NOT nuke the whole
    // scene — mirrors flame.paletteId's fallback behavior.
    const raw = { ...baseSnapshot(), symmetry: { order: 3, axis: "w" } };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.symmetry.plane).toBe("xz");
    expect(result!.transforms).toHaveLength(1);
  });

  // ——— the axis -> plane migration ———

  it("reads a legacy axis: y document as the xz plane", () => {
    const raw = { ...baseSnapshot(), symmetry: { order: 3, axis: "y" } };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.symmetry).toEqual({ order: 3, plane: "xz" });
  });

  it("reads the other two legacy axes as the planes they named", () => {
    for (const [axis, plane] of [
      ["x", "yz"],
      ["z", "xy"],
    ] as const) {
      const raw = { ...baseSnapshot(), symmetry: { order: 4, axis } };
      const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
      expect(result!.symmetry.plane).toBe(plane);
    }
  });

  it("prefers a modern plane over a legacy axis when both are present", () => {
    const raw = {
      ...baseSnapshot(),
      symmetry: { order: 3, plane: "yz", axis: "z" },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.symmetry.plane).toBe("yz");
  });

  it("falls back to xz for an unrecognized plane", () => {
    const raw = { ...baseSnapshot(), symmetry: { order: 3, plane: "qq" } };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.symmetry.plane).toBe("xz");
  });

  it("defaults a document carrying no symmetry block at all", () => {
    const raw = { ...baseSnapshot() };
    delete (raw as Record<string, unknown>).symmetry;
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.symmetry).toEqual({
      order: DEFAULT_SYMMETRY_ORDER,
      plane: DEFAULT_SYMMETRY_PLANE,
    });
  });

  it("round-trips a nonzero twist", () => {
    const decoded = decodeScene(
      encodeScene({
        ...baseSnapshot(),
        symmetry: { order: 5, plane: "yz", twist: 2 },
      }),
    );
    expect(decoded!.symmetry).toEqual({ order: 5, plane: "yz", twist: 2 });
  });

  it("round-trips the symmetry an order drop leaves behind", () => {
    // Reached through the REAL reducers, not a hand-built payload —
    // order 12, twist 7, then order 3. The decoder caps a twist at `order - 1`,
    // so if `setSymmetryOrder` let the stale 7 stand, the reloaded scene would
    // draw a different attractor than the live one.
    const live = setSymmetryOrder(
      setSymmetryTwist(setSymmetryOrder(initialState(true), 12), 7),
      3,
    );
    expect(live.symmetry.twist).toBe(2);
    expect(decodeScene(encodeScene(toSnapshot(live)))!.symmetry).toEqual(
      live.symmetry,
    );
  });

  it("writes plane, and omits twist from the encoded form when it is zero", () => {
    const payload = decodePayload(
      encodeScene({ ...baseSnapshot(), symmetry: { order: 5, plane: "yz" } }),
    );
    expect(payload.symmetry).toEqual({ order: 5, plane: "yz" });
  });

  it("clamps a twist into [0, order) and coerces it to an integer", () => {
    const raw = {
      ...baseSnapshot(),
      symmetry: { order: 4, plane: "xz", twist: 9.6 },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.symmetry.twist).toBe(3);
  });

  it("drops a malformed twist to a simple rotation", () => {
    const raw = {
      ...baseSnapshot(),
      symmetry: { order: 4, plane: "xz", twist: "nope" },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect("twist" in result!.symmetry).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Glow brightness — same lenient, never-rejects contract as
// symmetry above: a malformed value falls back to the default instead of
// nuking the whole scene.
// ---------------------------------------------------------------------------

describe("decodeScene glow brightness", () => {
  it("round-trips a non-default glow brightness", () => {
    const s: SceneSnapshot = { ...baseSnapshot(), glowBrightness: 2.25 };
    const result = decodeScene(encodeScene(s));
    expect(result!.glowBrightness).toBeCloseTo(2.25, 4);
  });

  it("defaults quietly when glowBrightness is absent", () => {
    // A hand-built payload with no `glowBrightness` key at all.
    const raw = {
      transforms: baseSnapshot().transforms,
      numPoints: 100_000,
      pointSize: 1,
      colorMode: "transform",
      renderStyle: "depthFade",
      showGuides: true,
      flame: baseSnapshot().flame,
      solid: baseSnapshot().solid,
      symmetry: baseSnapshot().symmetry,
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.glowBrightness).toBe(DEFAULT_GLOW_BRIGHTNESS);
  });

  it("does not reject the scene for a non-finite value, defaulting it instead", () => {
    // Unlike flame/solid's numeric fields, a malformed glowBrightness is a
    // cosmetic override, not corruption — the scene survives.
    const raw = { ...baseSnapshot(), glowBrightness: "bright" };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.glowBrightness).toBe(DEFAULT_GLOW_BRIGHTNESS);
  });

  it("clamps an out-of-range value above the maximum down to the max", () => {
    const s: SceneSnapshot = { ...baseSnapshot(), glowBrightness: 999 };
    expect(decodeScene(encodeScene(s))!.glowBrightness).toBe(
      MAX_GLOW_BRIGHTNESS,
    );
  });

  it("clamps an out-of-range value below the minimum up to the min", () => {
    const s: SceneSnapshot = { ...baseSnapshot(), glowBrightness: -5 };
    expect(decodeScene(encodeScene(s))!.glowBrightness).toBe(
      MIN_GLOW_BRIGHTNESS,
    );
  });
});

// ---------------------------------------------------------------------------
// Color contrast — same lenient, never-rejects contract as
// glowBrightness above: a malformed value falls back to the default instead
// of nuking the whole scene.
// ---------------------------------------------------------------------------

describe("decodeScene color contrast", () => {
  it("round-trips a non-default color gamma", () => {
    const s: SceneSnapshot = { ...baseSnapshot(), colorGamma: 2.5 };
    const result = decodeScene(encodeScene(s));
    expect(result!.colorGamma).toBeCloseTo(2.5, 4);
  });

  it("defaults quietly when colorGamma is absent", () => {
    // A hand-built payload with no `colorGamma` key at all.
    const raw = {
      transforms: baseSnapshot().transforms,
      numPoints: 100_000,
      pointSize: 1,
      colorMode: "transform",
      renderStyle: "depthFade",
      showGuides: true,
      flame: baseSnapshot().flame,
      solid: baseSnapshot().solid,
      symmetry: baseSnapshot().symmetry,
      glowBrightness: baseSnapshot().glowBrightness,
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.colorGamma).toBe(DEFAULT_COLOR_GAMMA);
  });

  it("does not reject the scene for a non-finite value, defaulting it instead", () => {
    // Like glowBrightness's numeric field, a malformed colorGamma is a
    // cosmetic tweak, not corruption — the scene survives.
    const raw = { ...baseSnapshot(), colorGamma: "contrasty" };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.colorGamma).toBe(DEFAULT_COLOR_GAMMA);
  });

  it("clamps an out-of-range value above the maximum down to the max", () => {
    const s: SceneSnapshot = { ...baseSnapshot(), colorGamma: 999 };
    expect(decodeScene(encodeScene(s))!.colorGamma).toBe(MAX_COLOR_GAMMA);
  });

  it("clamps an out-of-range value below the minimum up to the min", () => {
    const s: SceneSnapshot = { ...baseSnapshot(), colorGamma: -5 };
    expect(decodeScene(encodeScene(s))!.colorGamma).toBe(MIN_COLOR_GAMMA);
  });
});

// ---------------------------------------------------------------------------
// 4D projection color mode
// ---------------------------------------------------------------------------

describe("decodeScene fourDColor", () => {
  it("round-trips a non-default fourDColor", () => {
    const s: SceneSnapshot = { ...baseSnapshot(), fourDColor: "wCyanMagenta" };
    const result = decodeScene(encodeScene(s));
    expect(result!.fourDColor).toBe("wCyanMagenta");
  });

  it.each(["height", "position", "uniform"] as const)(
    "round-trips the lifted 4D %s color mode",
    (fourDColor) => {
      const s: SceneSnapshot = { ...baseSnapshot(), fourDColor };
      expect(decodeScene(encodeScene(s))!.fourDColor).toBe(fourDColor);
    },
  );

  it("defaults quietly when fourDColor is absent", () => {
    // A hand-built payload with no `fourDColor` key at all.
    const raw = {
      transforms: baseSnapshot().transforms,
      numPoints: 100_000,
      pointSize: 1,
      colorMode: "transform",
      colorGamma: DEFAULT_COLOR_GAMMA,
      renderStyle: "depthFade",
      showGuides: true,
      flame: baseSnapshot().flame,
      solid: baseSnapshot().solid,
      symmetry: baseSnapshot().symmetry,
      glowBrightness: baseSnapshot().glowBrightness,
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.fourDColor).toBe(DEFAULT_FOUR_D_COLOR);
  });

  it("falls back to wBlueOrange for an unrecognized fourDColor instead of rejecting the scene", () => {
    // Like symmetry.plane / flame.paletteId, an unrecognized value does NOT
    // nuke the whole scene — a 4D palette choice is cosmetic, not worth
    // losing an otherwise-valid shared link over.
    const raw = { ...baseSnapshot(), fourDColor: "neon" };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.fourDColor).toBe(DEFAULT_FOUR_D_COLOR);
  });
});

describe("decodeScene fourDDepthFade", () => {
  it("round-trips an enabled 4D camera-depth fade", () => {
    const s: SceneSnapshot = { ...baseSnapshot(), fourDDepthFade: true };
    const result = decodeScene(encodeScene(s));
    expect(result).not.toBeNull();
    expect(result!.fourDDepthFade).toBe(true);
  });

  it("defaults to off when fourDDepthFade is absent", () => {
    // A hand-built payload with no `fourDDepthFade` key at all. Boolean
    // coercion (showGuides's contract) turns the absent key into the off
    // default, never a rejection.
    const raw: Partial<SceneSnapshot> = { ...baseSnapshot() };
    delete raw.fourDDepthFade;
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.fourDDepthFade).toBe(false);
  });

  it("coerces a non-boolean fourDDepthFade by truthiness instead of rejecting the scene", () => {
    // Same spirit as the other cosmetic fields: a hand-crafted payload's
    // sloppy value must not nuke an otherwise-valid shared link.
    const raw = { ...baseSnapshot(), fourDDepthFade: 1 };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.fourDDepthFade).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Background — the scene backdrop. Omitted from the wire payload
// while pristine (dark, nothing authored) EXCEPT under the aerial render
// style, where an absent field is what a document predating the field looks
// like, and decodes through the legacy migration (aerial forced haze). See
// background.ts / decodeBackground's own doc comments.
// ---------------------------------------------------------------------------

describe("decodeScene background", () => {
  it("round-trips the haze mode", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      background: { mode: "haze" },
    };
    expect(decodeScene(encodeScene(s))!.background).toEqual({ mode: "haze" });
  });

  it("round-trips custom colors exactly, with no float rounding", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      background: {
        mode: "custom",
        custom: { top: [0.2, 0.4, 0.6], bottom: [0.8, 1, 0] },
      },
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.background).toEqual({
      mode: "custom",
      custom: { top: [0.2, 0.4, 0.6], bottom: [0.8, 1, 0] },
    });
  });

  it("keeps the authored custom payload even while haze is selected", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      background: {
        mode: "haze",
        custom: { top: [0.2, 0.4, 0.6], bottom: [0.8, 1, 0] },
      },
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.background).toEqual({
      mode: "haze",
      custom: { top: [0.2, 0.4, 0.6], bottom: [0.8, 1, 0] },
    });
  });

  it("round-trips the auto mode with no baked colors in the wire form", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      background: { mode: "auto" },
    };
    const payload = decodePayload(encodeScene(s));
    expect(payload.background).toEqual({ mode: "auto" });
    expect(decodeScene(encodeScene(s))!.background).toEqual({ mode: "auto" });
  });

  it("round-trips flame as the bare mode with no generated image state", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      background: { mode: "flame" },
    };

    const payload = decodePayload(encodeScene(s));

    expect(payload.background).toEqual({ mode: "flame" });
    expect(decodeScene(encodeScene(s))!.background).toEqual({ mode: "flame" });
  });

  it("round-trips a backdrop-owned Flame palette", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      background: { mode: "flame", flamePaletteId: "aurora" },
    };

    const encoded = encodeScene(s);

    expect(decodePayload(encoded).background).toEqual({
      mode: "flame",
      flamePaletteId: "aurora",
    });
    expect(decodeScene(encoded)!.background).toEqual(s.background);
  });

  it("keeps a non-default Flame palette dormant outside Flame backdrop mode", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      background: { mode: "haze", flamePaletteId: "ember" },
    };

    expect(decodeScene(encodeScene(s))!.background).toEqual(s.background);
  });

  it("omits the default Spectrum Flame palette from the background wire form", () => {
    const withExplicitDefault: SceneSnapshot = {
      ...baseSnapshot(),
      background: { mode: "flame", flamePaletteId: "spectrum" },
    };
    const withAbsentDefault: SceneSnapshot = {
      ...baseSnapshot(),
      background: { mode: "flame" },
    };

    expect(encodeScene(withExplicitDefault)).toBe(
      encodeScene(withAbsentDefault),
    );
    expect(decodePayload(encodeScene(withExplicitDefault)).background).toEqual({
      mode: "flame",
    });
  });

  it("round-trips a Custom Flame backdrop palette with its shared stops", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      background: { mode: "flame", flamePaletteId: "custom" },
      customPalette: {
        stops: [
          [0.2, 0.4, 0.6],
          [0.8, 1, 0],
        ],
      },
    };

    const result = decodeScene(encodeScene(s));

    expect(result!.background).toEqual(s.background);
    expect(result!.customPalette).toEqual(s.customPalette);
  });

  it("falls back to Spectrum shorthand for an unknown or payload-less Custom Flame backdrop palette", () => {
    for (const flamePaletteId of ["future-palette", "custom"]) {
      const raw = {
        ...baseSnapshot(),
        background: { mode: "flame", flamePaletteId },
      };

      const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));

      expect(result).not.toBeNull();
      expect(result!.background).toEqual({ mode: "flame" });
    }
  });

  it("keeps authored gradient slots dormant while flame is selected", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      background: {
        mode: "flame",
        custom: { top: [0.2, 0.4, 0.6], bottom: [0.8, 1, 0] },
        shape: "radial",
      },
    };

    const once = encodeScene(s);

    expect(decodePayload(once).background).toEqual({
      mode: "flame",
      top: "#336699",
      bottom: "#ccff00",
      shape: "radial",
    });
    expect(decodeScene(once)!.background).toEqual(s.background);
  });

  it("keeps the authored custom payload even while auto is selected", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      background: {
        mode: "auto",
        custom: { top: [1, 0, 0], bottom: [0, 0, 1] },
      },
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.background).toEqual({
      mode: "auto",
      custom: { top: [1, 0, 0], bottom: [0, 0, 1] },
    });
  });

  it("omits the background key from the encoded payload for the pristine default", () => {
    const payload = decodePayload(encodeScene(baseSnapshot()));
    expect("background" in payload).toBe(false);
  });

  it("writes the pristine default explicitly under the aerial style, and round-trips it", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      renderStyle: "aerial",
      background: { mode: "dark" },
    };
    const payload = decodePayload(encodeScene(s));
    expect(payload.background).toEqual({ mode: "dark" });
    expect(decodeScene(encodeScene(s))!.background).toEqual({ mode: "dark" });
  });

  // ——— the pre-existing-document legacy migration ———

  it("decodes a document with no background key as dark under a non-aerial style", () => {
    const raw = { ...baseSnapshot() };
    delete (raw as Record<string, unknown>).background;
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.background).toEqual({ mode: "dark" });
  });

  it("decodes a document with no background key as haze under the aerial style", () => {
    const raw = { ...baseSnapshot(), renderStyle: "aerial" };
    delete (raw as Record<string, unknown>).background;
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.background).toEqual({ mode: "haze" });
  });

  it("falls back to dark for an unrecognized mode under a non-aerial style", () => {
    const raw = { ...baseSnapshot(), background: { mode: "nebula" } };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.background).toEqual({ mode: "dark" });
  });

  it("falls back to haze for an unrecognized mode under the aerial style", () => {
    const raw = {
      ...baseSnapshot(),
      renderStyle: "aerial",
      background: { mode: "nebula" },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.background).toEqual({ mode: "haze" });
  });

  it('decodes a wire-form "auto" mode with no payload as auto, not the legacy fallback', () => {
    const raw = { ...baseSnapshot(), background: { mode: "auto" } };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.background).toEqual({ mode: "auto" });
  });

  it("falls back to the legacy resolution for custom mode with no surviving payload", () => {
    const raw = { ...baseSnapshot(), background: { mode: "custom" } };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.background).toEqual({ mode: "dark" });
  });

  it("drops a malformed hex custom payload without rejecting the scene", () => {
    const raw = {
      ...baseSnapshot(),
      background: { mode: "haze", top: "#12", bottom: "#336699" },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.background).toEqual({ mode: "haze" });
  });

  it("drops a non-string hex value the same way", () => {
    const raw = {
      ...baseSnapshot(),
      background: { mode: "haze", top: 123, bottom: "#336699" },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.background).toEqual({ mode: "haze" });
  });

  it("falls back entirely for custom mode with a malformed hex payload", () => {
    const raw = {
      ...baseSnapshot(),
      background: { mode: "custom", top: "#12", bottom: "#336699" },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.background).toEqual({ mode: "dark" });
  });

  it("falls back without rejecting the scene when background is entirely the wrong type", () => {
    const raw = { ...baseSnapshot(), background: 42 };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.background).toEqual({ mode: "dark" });
    expect(result!.transforms).toHaveLength(1);
  });

  it("re-encodes to the identical string for a haze document", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      background: { mode: "haze" },
    };
    const once = encodeScene(s);
    expect(encodeScene(decodeScene(once)!)).toBe(once);
  });

  it("re-encodes to the identical string for a custom document", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      background: {
        mode: "custom",
        custom: { top: [0.2, 0.4, 0.6], bottom: [0.8, 1, 0] },
      },
    };
    const once = encodeScene(s);
    expect(encodeScene(decodeScene(once)!)).toBe(once);
  });
});

// ---------------------------------------------------------------------------
// Background shape: orthogonal to mode, absent means "linear".
// ---------------------------------------------------------------------------

describe("decodeScene background shape", () => {
  it("encodes byte-identically to a document predating the shape field when the shape is the default linear", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      background: { mode: "haze", shape: "linear" },
    };
    const withoutShape: SceneSnapshot = {
      ...baseSnapshot(),
      background: { mode: "haze" },
    };
    expect(encodeScene(s)).toBe(encodeScene(withoutShape));
  });

  it("round-trips the radial shape", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      background: { mode: "haze", shape: "radial" },
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.background).toEqual({ mode: "haze", shape: "radial" });
  });

  it("writes the shape key alongside mode/custom", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      background: {
        mode: "custom",
        custom: { top: [0.2, 0.4, 0.6], bottom: [0.8, 1, 0] },
        shape: "radial",
      },
    };
    const payload = decodePayload(encodeScene(s));
    expect(payload.background).toEqual({
      mode: "custom",
      top: "#336699",
      bottom: "#ccff00",
      shape: "radial",
    });
  });

  it("omits shape from the encoded payload when it is the pristine linear default", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      background: { mode: "haze", shape: "linear" },
    };
    const payload = decodePayload(encodeScene(s));
    expect(payload.background).toEqual({ mode: "haze" });
  });

  it("falls back to linear for an unrecognized shape id", () => {
    const raw = {
      ...baseSnapshot(),
      background: { mode: "haze", shape: "swirl" },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.background).toEqual({ mode: "haze" });
  });

  it("falls back to linear when shape is entirely the wrong type", () => {
    const raw = {
      ...baseSnapshot(),
      background: { mode: "haze", shape: 42 },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.background).toEqual({ mode: "haze" });
  });

  it("decodes a document with no shape key as linear (the legacy migration)", () => {
    const raw = { ...baseSnapshot(), background: { mode: "haze" } };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.background).toEqual({ mode: "haze" });
  });
});

// ---------------------------------------------------------------------------
// Balloon palette — an independent document slot whose compact default is
// Inherit. Its Custom payload remains persisted even when dormant.
// ---------------------------------------------------------------------------

describe("decodeScene balloon palette", () => {
  it("omits the default selection from the wire and decodes absence to Inherit", () => {
    const payload = decodePayload(
      encodeScene({
        ...baseSnapshot(),
        balloonPaletteId: DEFAULT_BALLOON_PALETTE,
      }),
    );
    expect(payload).not.toHaveProperty("balloonPaletteId");

    const result = decodeScene("v1=" + b64url(JSON.stringify(baseSnapshot())));
    expect(result).not.toBeNull();
    expect(result!.balloonPaletteId).toBe(BALLOON_PALETTE_INHERIT);
  });

  it("round-trips a built-in balloon palette", () => {
    const result = decodeScene(
      encodeScene({ ...baseSnapshot(), balloonPaletteId: "aurora" }),
    );
    expect(result!.balloonPaletteId).toBe("aurora");
  });

  it("round-trips Custom only with its independent payload", () => {
    const snapshot: SceneSnapshot = {
      ...baseSnapshot(),
      balloonPaletteId: "custom",
      balloonCustomPalette: {
        stops: [
          [1, 0, 0],
          [0, 0, 1],
        ],
      },
    };
    const payload = decodePayload(encodeScene(snapshot));
    expect(payload.balloonPaletteId).toBe("custom");
    expect(payload.balloonCustomPalette).toEqual({
      stops: ["#ff0000", "#0000ff"],
    });

    const result = decodeScene(encodeScene(snapshot));
    expect(result!.balloonPaletteId).toBe("custom");
    expect(result!.balloonCustomPalette).toEqual(snapshot.balloonCustomPalette);
  });

  it("round-trips primary and balloon Custom payloads independently", () => {
    const snapshot: SceneSnapshot = {
      ...baseSnapshot(),
      customPalette: {
        stops: [
          [1, 1, 0],
          [0, 1, 0],
        ],
      },
      balloonPaletteId: "custom",
      balloonCustomPalette: {
        stops: [
          [1, 0, 1],
          [0, 1, 1],
        ],
      },
    };
    const result = decodeScene(encodeScene(snapshot));
    expect(result!.customPalette).toEqual(snapshot.customPalette);
    expect(result!.balloonCustomPalette).toEqual(snapshot.balloonCustomPalette);
  });

  it("preserves valid dormant balloon stops while omitting Inherit", () => {
    const snapshot: SceneSnapshot = {
      ...baseSnapshot(),
      balloonPaletteId: BALLOON_PALETTE_INHERIT,
      balloonCustomPalette: {
        stops: [
          [1, 0, 0],
          [0, 1, 0],
        ],
      },
    };
    const encoded = encodeScene(snapshot);
    const payload = decodePayload(encoded);
    expect(payload).not.toHaveProperty("balloonPaletteId");
    expect(payload.balloonCustomPalette).toEqual({
      stops: ["#ff0000", "#00ff00"],
    });

    const result = decodeScene(encoded);
    expect(result!.balloonPaletteId).toBe(BALLOON_PALETTE_INHERIT);
    expect(result!.balloonCustomPalette).toEqual(snapshot.balloonCustomPalette);
  });

  it.each([
    ["missing", undefined],
    ["null", null],
    ["non-string", 42],
    ["unknown", "chartreuse"],
    ["primary legacy sentinel", "legacy"],
  ])("falls back to Inherit for a %s selection", (_label, selection) => {
    const raw = { ...baseSnapshot(), balloonPaletteId: selection };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.balloonPaletteId).toBe(BALLOON_PALETTE_INHERIT);
  });

  it("falls back to Inherit for Custom without a payload", () => {
    const raw = { ...baseSnapshot(), balloonPaletteId: "custom" };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.balloonPaletteId).toBe(BALLOON_PALETTE_INHERIT);
    expect(result!.balloonCustomPalette).toBeUndefined();
  });

  it("falls back to Inherit for Custom with a malformed payload", () => {
    const raw = {
      ...baseSnapshot(),
      balloonPaletteId: "custom",
      balloonCustomPalette: { stops: ["#ff0000", "not-a-color"] },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.balloonPaletteId).toBe(BALLOON_PALETTE_INHERIT);
    expect(result!.balloonCustomPalette).toBeUndefined();
  });

  it("keeps a valid built-in while quietly dropping a malformed dormant payload", () => {
    const raw = {
      ...baseSnapshot(),
      balloonPaletteId: "moss",
      balloonCustomPalette: { stops: ["#ff0000"] },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.balloonPaletteId).toBe("moss");
    expect(result!.balloonCustomPalette).toBeUndefined();
  });
});

describe("toSnapshot / fromSnapshot balloon palette", () => {
  it("toSnapshot carries both the selection and independent payload", () => {
    const balloonCustomPalette = {
      stops: [
        [1, 0, 0],
        [0, 0, 1],
      ],
    } as const;
    const snapshot = toSnapshot({
      ...initialState(true),
      balloonPaletteId: "custom",
      balloonCustomPalette,
    });
    expect(snapshot.balloonPaletteId).toBe("custom");
    expect(snapshot.balloonCustomPalette).toBe(balloonCustomPalette);
  });

  it("legacy restore defaults to Inherit and clears a stale base payload", () => {
    const base: AppState = {
      ...initialState(true),
      balloonPaletteId: "custom",
      balloonCustomPalette: {
        stops: [
          [1, 0, 0],
          [0, 0, 1],
        ],
      },
    };
    const result = fromSnapshot(baseSnapshot(), base);
    expect(result.balloonPaletteId).toBe(BALLOON_PALETTE_INHERIT);
    expect(result.balloonCustomPalette).toBeUndefined();
  });

  it("lands both fields when the restored snapshot carries them", () => {
    const balloonCustomPalette = {
      stops: [
        [1, 0, 0],
        [0, 1, 0],
      ],
    } as const;
    const result = fromSnapshot(
      {
        ...baseSnapshot(),
        balloonPaletteId: "custom",
        balloonCustomPalette,
      },
      initialState(true),
    );
    expect(result.balloonPaletteId).toBe("custom");
    expect(result.balloonCustomPalette).toBe(balloonCustomPalette);
  });
});

// ---------------------------------------------------------------------------
// Balloon pair — the balloon echo/surface-balloon on-flag and its
// normalized radius, persisted since the balloon epic's "mode persists"
// acceptance. decodeScene follows camera/fourD's exact quiet-drop contract
// (malformed or absent drops ONLY the field to undefined, never the whole
// scene), but — unlike camera/fourD, which have no AppState counterpart at
// all — both fields DO have one, so fromSnapshot supplies a real default
// (false / DEFAULT_BALLOON_RADIUS) instead of merely clearing to undefined.
// ---------------------------------------------------------------------------

describe("decodeScene balloon", () => {
  it("round-trips the balloon pair, rounding the radius to 4 decimal places", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      balloonEcho: true,
      balloonRadius: 1.23456,
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.balloonEcho).toBe(true);
    expect(result!.balloonRadius).toBeCloseTo(1.2346, 4);
  });

  it("round-trips balloonEcho false alongside the default radius", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      balloonEcho: false,
      balloonRadius: DEFAULT_BALLOON_RADIUS,
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.balloonEcho).toBe(false);
    expect(result!.balloonRadius).toBe(DEFAULT_BALLOON_RADIUS);
  });

  it("keeps decoding a scene with no balloon fields at all as a valid, non-null scene", () => {
    // A hand-built payload with no balloonEcho/balloonRadius keys — what
    // every link predating the pair looks like.
    const raw = {
      transforms: baseSnapshot().transforms,
      numPoints: 100_000,
      pointSize: 1,
      colorMode: "transform",
      renderStyle: "depthFade",
      showGuides: true,
      flame: baseSnapshot().flame,
      solid: baseSnapshot().solid,
      symmetry: baseSnapshot().symmetry,
      glowBrightness: baseSnapshot().glowBrightness,
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.balloonEcho).toBeUndefined();
    expect(result!.balloonRadius).toBeUndefined();
  });

  it("drops balloonEcho when it is not a real boolean", () => {
    // Unlike showGuides/fourDDepthFade, balloonEcho does NOT coerce with
    // Boolean(x) — a truthy non-boolean must not silently turn it on.
    const raw = { ...baseSnapshot(), balloonEcho: "true" };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.balloonEcho).toBeUndefined();
  });

  it("drops balloonEcho when it is null", () => {
    const raw = { ...baseSnapshot(), balloonEcho: null };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.balloonEcho).toBeUndefined();
  });

  it("drops balloonRadius when it is non-finite", () => {
    const raw = { ...baseSnapshot(), balloonRadius: "not a number" };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.balloonRadius).toBeUndefined();
  });

  it("clamps balloonRadius below the minimum up to MIN_BALLOON_RADIUS", () => {
    const raw = { ...baseSnapshot(), balloonEcho: true, balloonRadius: -5 };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.balloonRadius).toBe(MIN_BALLOON_RADIUS);
  });

  it("clamps balloonRadius above the maximum down to MAX_BALLOON_RADIUS", () => {
    const raw = { ...baseSnapshot(), balloonEcho: true, balloonRadius: 50 };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.balloonRadius).toBe(MAX_BALLOON_RADIUS);
  });

  it("does not reject the whole scene over a malformed balloon pair", () => {
    const raw = { ...baseSnapshot(), balloonEcho: 42, balloonRadius: "nope" };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.transforms).toHaveLength(1);
    expect(result!.balloonEcho).toBeUndefined();
    expect(result!.balloonRadius).toBeUndefined();
  });
});

describe("toSnapshot / fromSnapshot balloon", () => {
  it("toSnapshot carries the balloon pair", () => {
    const state: AppState = {
      ...initialState(true),
      balloonEcho: true,
      balloonRadius: 2,
    };
    expect(toSnapshot(state).balloonEcho).toBe(true);
    expect(toSnapshot(state).balloonRadius).toBe(2);
  });

  it("fromSnapshot defaults balloonEcho/balloonRadius when the snapshot lacks them", () => {
    // baseSnapshot() carries neither key at all — what a snapshot predating
    // the pair (or a decode of one) looks like — so this also pins that
    // fromSnapshot supplies the real default rather than merely clearing.
    const base: AppState = {
      ...initialState(true),
      balloonEcho: true,
      balloonRadius: 2,
    };
    const result = fromSnapshot(baseSnapshot(), base);
    expect(result.balloonEcho).toBe(false);
    expect(result.balloonRadius).toBe(DEFAULT_BALLOON_RADIUS);
  });

  it("fromSnapshot lands the balloon pair on the state when the snapshot carries it", () => {
    const snapshot: SceneSnapshot = {
      ...baseSnapshot(),
      balloonEcho: true,
      balloonRadius: 2,
    };
    const result = fromSnapshot(snapshot, initialState(true));
    expect(result.balloonEcho).toBe(true);
    expect(result.balloonRadius).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Balloon tint — persisted alongside the balloon pair the
// identical way: optional on SceneSnapshot, always written by
// toSnapshot/encodeScene, quiet-drop/clamp on decode, with fromSnapshot
// supplying the real defaults.
// ---------------------------------------------------------------------------

describe("decodeScene balloon tint", () => {
  it("round-trips balloonTint and rounds balloonTintStrength to 4 decimal places", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      balloonTint: "#336699",
      balloonTintStrength: 0.123456,
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.balloonTint).toBe("#336699");
    expect(result!.balloonTintStrength).toBeCloseTo(0.1235, 4);
  });

  it("keeps decoding a scene with no balloon tint fields at all as a valid, non-null scene", () => {
    // A hand-built payload with no balloonTint/balloonTintStrength keys —
    // what every link predating the tint pair looks like.
    const raw = {
      transforms: baseSnapshot().transforms,
      numPoints: 100_000,
      pointSize: 1,
      colorMode: "transform",
      renderStyle: "depthFade",
      showGuides: true,
      flame: baseSnapshot().flame,
      solid: baseSnapshot().solid,
      symmetry: baseSnapshot().symmetry,
      glowBrightness: baseSnapshot().glowBrightness,
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.balloonTint).toBeUndefined();
    expect(result!.balloonTintStrength).toBeUndefined();
  });

  it("drops balloonTint when it is not a string", () => {
    const raw = { ...baseSnapshot(), balloonTint: 12345 };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.balloonTint).toBeUndefined();
  });

  it("drops balloonTint when it does not match the #rrggbb hex pattern", () => {
    const raw = { ...baseSnapshot(), balloonTint: "not-a-color" };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.balloonTint).toBeUndefined();
  });

  it("accepts an uppercase hex balloonTint verbatim (decode does not normalize case)", () => {
    const raw = { ...baseSnapshot(), balloonTint: "#AABBCC" };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.balloonTint).toBe("#AABBCC");
  });

  it("drops balloonTintStrength when it is non-finite", () => {
    const raw = { ...baseSnapshot(), balloonTintStrength: "not a number" };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.balloonTintStrength).toBeUndefined();
  });

  it("clamps balloonTintStrength below the minimum up to MIN_BALLOON_TINT_STRENGTH", () => {
    const raw = { ...baseSnapshot(), balloonTintStrength: -5 };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.balloonTintStrength).toBe(MIN_BALLOON_TINT_STRENGTH);
  });

  it("clamps balloonTintStrength above the maximum down to MAX_BALLOON_TINT_STRENGTH", () => {
    const raw = { ...baseSnapshot(), balloonTintStrength: 50 };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.balloonTintStrength).toBe(MAX_BALLOON_TINT_STRENGTH);
  });

  it("does not reject the whole scene over a malformed balloon tint pair", () => {
    const raw = {
      ...baseSnapshot(),
      balloonTint: "nope",
      balloonTintStrength: "nope",
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.transforms).toHaveLength(1);
    expect(result!.balloonTint).toBeUndefined();
    expect(result!.balloonTintStrength).toBeUndefined();
  });
});

describe("toSnapshot / fromSnapshot balloon tint", () => {
  it("toSnapshot carries balloonTint and balloonTintStrength", () => {
    const state: AppState = {
      ...initialState(true),
      balloonTint: "#336699",
      balloonTintStrength: 0.5,
    };
    expect(toSnapshot(state).balloonTint).toBe("#336699");
    expect(toSnapshot(state).balloonTintStrength).toBe(0.5);
  });

  it("fromSnapshot defaults the balloon tint pair when the snapshot lacks it", () => {
    // baseSnapshot() carries no balloonTint/balloonTintStrength keys at
    // all — what a snapshot predating the tint pair (or a decode of one)
    // looks like.
    const base: AppState = {
      ...initialState(true),
      balloonTint: "#336699",
      balloonTintStrength: 0.5,
    };
    const result = fromSnapshot(baseSnapshot(), base);
    expect(result.balloonTint).toBe(DEFAULT_BALLOON_TINT);
    expect(result.balloonTintStrength).toBe(DEFAULT_BALLOON_TINT_STRENGTH);
  });

  it("fromSnapshot lands the balloon tint pair on the state when the snapshot carries it", () => {
    const snapshot: SceneSnapshot = {
      ...baseSnapshot(),
      balloonTint: "#336699",
      balloonTintStrength: 0.5,
    };
    const result = fromSnapshot(snapshot, initialState(true));
    expect(result.balloonTint).toBe("#336699");
    expect(result.balloonTintStrength).toBe(0.5);
  });
});

// ---------------------------------------------------------------------------
// Fog density — persisted alongside the balloon pair the identical
// way: optional on SceneSnapshot, always written by toSnapshot/encodeScene,
// quiet-drop/clamp on decode, with fromSnapshot supplying the real default.
// ---------------------------------------------------------------------------

describe("decodeScene fog", () => {
  it("round-trips fogDensity, rounding to 4 decimal places", () => {
    const s: SceneSnapshot = { ...baseSnapshot(), fogDensity: 1.23456 };
    const result = decodeScene(encodeScene(s));
    expect(result!.fogDensity).toBeCloseTo(1.2346, 4);
  });

  it("keeps decoding a scene with no fogDensity field at all as a valid, non-null scene", () => {
    // A hand-built payload with no fogDensity key — what every link
    // predating the fog controls looks like.
    const raw = {
      transforms: baseSnapshot().transforms,
      numPoints: 100_000,
      pointSize: 1,
      colorMode: "transform",
      renderStyle: "depthFade",
      showGuides: true,
      flame: baseSnapshot().flame,
      solid: baseSnapshot().solid,
      symmetry: baseSnapshot().symmetry,
      glowBrightness: baseSnapshot().glowBrightness,
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.fogDensity).toBeUndefined();
  });

  it("drops fogDensity when it is non-finite", () => {
    const raw = { ...baseSnapshot(), fogDensity: "not a number" };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.fogDensity).toBeUndefined();
  });

  it("clamps fogDensity below the minimum up to MIN_FOG_DENSITY", () => {
    const raw = { ...baseSnapshot(), fogDensity: -5 };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.fogDensity).toBe(MIN_FOG_DENSITY);
  });

  it("clamps fogDensity above the maximum down to MAX_FOG_DENSITY", () => {
    const raw = { ...baseSnapshot(), fogDensity: 50 };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.fogDensity).toBe(MAX_FOG_DENSITY);
  });

  it("does not reject the whole scene over a malformed fogDensity", () => {
    const raw = { ...baseSnapshot(), fogDensity: "nope" };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.transforms).toHaveLength(1);
    expect(result!.fogDensity).toBeUndefined();
  });
});

describe("toSnapshot / fromSnapshot fog", () => {
  it("toSnapshot carries fogDensity", () => {
    const state: AppState = { ...initialState(true), fogDensity: 0.5 };
    expect(toSnapshot(state).fogDensity).toBe(0.5);
  });

  it("fromSnapshot defaults fogDensity when the snapshot lacks it", () => {
    // baseSnapshot() carries no fogDensity key at all — what a snapshot
    // predating the fog controls (or a decode of one) looks like — so this
    // also pins that fromSnapshot supplies the real default rather than
    // merely clearing.
    const base: AppState = { ...initialState(true), fogDensity: 0.5 };
    const result = fromSnapshot(baseSnapshot(), base);
    expect(result.fogDensity).toBe(DEFAULT_FOG_DENSITY);
  });

  it("fromSnapshot lands fogDensity on the state when the snapshot carries it", () => {
    const snapshot: SceneSnapshot = { ...baseSnapshot(), fogDensity: 0.5 };
    const result = fromSnapshot(snapshot, initialState(true));
    expect(result.fogDensity).toBe(0.5);
  });
});

// ---------------------------------------------------------------------------
// Fog tint — persisted alongside fogDensity the identical way:
// optional on SceneSnapshot, always written by toSnapshot/encodeScene,
// quiet-drop/clamp on decode, with fromSnapshot supplying the real defaults.
// ---------------------------------------------------------------------------

describe("decodeScene fog tint", () => {
  it("round-trips fogTint and rounds fogTintStrength to 4 decimal places", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      fogTint: "#336699",
      fogTintStrength: 0.123456,
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.fogTint).toBe("#336699");
    expect(result!.fogTintStrength).toBeCloseTo(0.1235, 4);
  });

  it("keeps decoding a scene with no fog tint fields at all as a valid, non-null scene", () => {
    // A hand-built payload with no fogTint/fogTintStrength keys — what
    // every link predating the fog controls looks like.
    const raw = {
      transforms: baseSnapshot().transforms,
      numPoints: 100_000,
      pointSize: 1,
      colorMode: "transform",
      renderStyle: "depthFade",
      showGuides: true,
      flame: baseSnapshot().flame,
      solid: baseSnapshot().solid,
      symmetry: baseSnapshot().symmetry,
      glowBrightness: baseSnapshot().glowBrightness,
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.fogTint).toBeUndefined();
    expect(result!.fogTintStrength).toBeUndefined();
  });

  it("drops fogTint when it is not a string", () => {
    const raw = { ...baseSnapshot(), fogTint: 12345 };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.fogTint).toBeUndefined();
  });

  it("drops fogTint when it does not match the #rrggbb hex pattern", () => {
    const raw = { ...baseSnapshot(), fogTint: "not-a-color" };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.fogTint).toBeUndefined();
  });

  it("accepts an uppercase hex fogTint verbatim (decode does not normalize case)", () => {
    const raw = { ...baseSnapshot(), fogTint: "#AABBCC" };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.fogTint).toBe("#AABBCC");
  });

  it("drops fogTintStrength when it is non-finite", () => {
    const raw = { ...baseSnapshot(), fogTintStrength: "not a number" };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.fogTintStrength).toBeUndefined();
  });

  it("clamps fogTintStrength below the minimum up to MIN_FOG_TINT_STRENGTH", () => {
    const raw = { ...baseSnapshot(), fogTintStrength: -5 };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.fogTintStrength).toBe(MIN_FOG_TINT_STRENGTH);
  });

  it("clamps fogTintStrength above the maximum down to MAX_FOG_TINT_STRENGTH", () => {
    const raw = { ...baseSnapshot(), fogTintStrength: 50 };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.fogTintStrength).toBe(MAX_FOG_TINT_STRENGTH);
  });

  it("does not reject the whole scene over a malformed fog tint pair", () => {
    const raw = {
      ...baseSnapshot(),
      fogTint: "nope",
      fogTintStrength: "nope",
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.transforms).toHaveLength(1);
    expect(result!.fogTint).toBeUndefined();
    expect(result!.fogTintStrength).toBeUndefined();
  });
});

describe("toSnapshot / fromSnapshot fog tint", () => {
  it("toSnapshot carries fogTint and fogTintStrength", () => {
    const state: AppState = {
      ...initialState(true),
      fogTint: "#336699",
      fogTintStrength: 0.5,
    };
    expect(toSnapshot(state).fogTint).toBe("#336699");
    expect(toSnapshot(state).fogTintStrength).toBe(0.5);
  });

  it("fromSnapshot defaults the fog tint pair when the snapshot lacks it", () => {
    // baseSnapshot() carries no fogTint/fogTintStrength keys at all — what
    // a snapshot predating the fog controls (or a decode of one) looks like.
    const base: AppState = {
      ...initialState(true),
      fogTint: "#336699",
      fogTintStrength: 0.5,
    };
    const result = fromSnapshot(baseSnapshot(), base);
    expect(result.fogTint).toBe(DEFAULT_FOG_TINT);
    expect(result.fogTintStrength).toBe(DEFAULT_FOG_TINT_STRENGTH);
  });

  it("fromSnapshot lands the fog tint pair on the state when the snapshot carries it", () => {
    const snapshot: SceneSnapshot = {
      ...baseSnapshot(),
      fogTint: "#336699",
      fogTintStrength: 0.5,
    };
    const result = fromSnapshot(snapshot, initialState(true));
    expect(result.fogTint).toBe("#336699");
    expect(result.fogTintStrength).toBe(0.5);
  });
});

describe("a ready-made scene's look", () => {
  it("round-trips through the link and onto the state", () => {
    const s: SceneSnapshot = { ...baseSnapshot(), composedLook: true };

    const result = decodeScene(encodeScene(s))!;

    expect(result.composedLook).toBe(true);
    const state = fromSnapshot(result, initialState(true));
    expect(toSnapshot(state).composedLook).toBe(true);
  });

  it("leaves no trace in any other scene", () => {
    const result = decodeScene(encodeScene(baseSnapshot()))!;

    expect(result).not.toHaveProperty("composedLook");
    expect(toSnapshot(initialState(true))).not.toHaveProperty("composedLook");
  });

  it.each([false, 1, "true", {}])("reads %j as absent", (value) => {
    const raw = { ...baseSnapshot(), composedLook: value };

    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));

    expect(result).not.toBeNull();
    expect(result).not.toHaveProperty("composedLook");
  });

  it("ends when an ordinary scene is loaded over it", () => {
    const base: AppState = { ...initialState(true), composedLook: true };

    expect(fromSnapshot(baseSnapshot(), base).composedLook).toBeUndefined();
  });
});
