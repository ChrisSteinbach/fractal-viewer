import { decodeScene, encodeScene } from "./persist";
import type { SceneSnapshot } from "./scene-snapshot";
import {
  DEFAULT_COLOR_SPEED,
  MAX_TRANSFORMS,
} from "../chaos/chaos-game-prepare";
import { woodGrain } from "../examples/presets-surface";
import type { Transform } from "../shape/types";
import { MAX_W_ANGLE, MAX_W_SCALE, MAX_W_SHEAR } from "./state-params";

import { b64url, decodePayload, baseSnapshot } from "./persist.fixture";

// ---------------------------------------------------------------------------
// Per-transform weight (optional field)
// ---------------------------------------------------------------------------

describe("decodeScene transform weight", () => {
  it("round-trips a non-default weight", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          weight: 0.85,
        },
      ],
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.transforms[0].weight).toBeCloseTo(0.85, 4);
  });

  it("leaves weight undefined when the payload never carried the field", () => {
    // baseSnapshot() has no weight.
    const result = decodeScene(encodeScene(baseSnapshot()));
    expect(result!.transforms[0].weight).toBeUndefined();
  });

  it("does not persist a weight of 1, decoding it back as undefined", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          weight: 1,
        },
      ],
    };
    expect(decodeScene(encodeScene(s))!.transforms[0].weight).toBeUndefined();
  });

  it("returns null for a non-finite weight", () => {
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          weight: "heavy",
        },
      ],
    };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("clamps a non-positive weight up to a positive value", () => {
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          weight: -3,
        },
      ],
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.transforms[0].weight).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// Per-transform shear (optional field)
// ---------------------------------------------------------------------------

describe("decodeScene transform shear", () => {
  it("round-trips a post-affine through the 12-number wire shape, rounding to 4 decimals", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          post: {
            m: [0.4, 0.12345678, 0, 0, 0.35, 0.05, 0, 0, 0.4],
            t: [0.02, -0.03, 0.01],
          },
        },
      ],
    };
    const result = decodeScene(encodeScene(s));
    // round4(0.12345678) = 0.1235 — the wire rounds like every float.
    expect(result!.transforms[0].post).toEqual({
      m: [0.4, 0.1235, 0, 0, 0.35, 0.05, 0, 0, 0.4],
      t: [0.02, -0.03, 0.01],
    });
  });

  it("omits a structurally-identity post, decoding it back as undefined", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          post: { m: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] },
        },
      ],
    };
    expect(decodeScene(encodeScene(s))!.transforms[0].post).toBeUndefined();
  });

  it("rejects a present-but-malformed post (the whole transform, per the strict decoder's contract)", () => {
    const base: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          post: {
            m: [0.4, 0.1, 0, 0, 0.35, 0.05, 0, 0, 0.4],
            t: [0.02, -0.03, 0.01],
          },
        },
      ],
    };
    // Round-trip through the same v1 wire the decoder reads: base64url
    // (URL-safe alphabet, no padding) of the JSON payload.
    const encoded = encodeScene(base);
    const payload = JSON.parse(
      new TextDecoder().decode(
        Uint8Array.from(
          atob(
            encoded.replace(/^v1=/, "").replace(/-/g, "+").replace(/_/g, "/"),
          ),
          (c) => c.charCodeAt(0),
        ),
      ),
    );
    const rewire = (p: unknown): string =>
      `v1=${btoa(
        String.fromCharCode(...new TextEncoder().encode(JSON.stringify(p))),
      )
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "")}`;
    // 11 numbers: the wire shape is exactly 12.
    payload.transforms[0].post.pop();
    expect(decodeScene(rewire(payload))).toBeNull();
    // A numeric string is malformed — no Number() coercion at this leaf.
    payload.transforms[0].post = [
      0.4,
      0.1,
      0,
      0,
      0.35,
      0.05,
      0,
      0,
      0.4,
      0.02,
      -0.03,
      "0.01",
    ];
    expect(decodeScene(rewire(payload))).toBeNull();
  });

  it("round-trips a shear vector", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          shear: [0.2, -0.1, 0.3],
        },
      ],
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.transforms[0].shear).toEqual([0.2, -0.1, 0.3]);
  });

  it("does not persist a zero shear, decoding it back as undefined", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          shear: [0, 0, 0],
        },
      ],
    };
    expect(decodeScene(encodeScene(s))!.transforms[0].shear).toBeUndefined();
  });

  it("leaves shear undefined when the payload never carried the field", () => {
    expect(
      decodeScene(encodeScene(baseSnapshot()))!.transforms[0].shear,
    ).toBeUndefined();
  });

  it("returns null for a malformed shear (not a Vec3)", () => {
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          shear: [1, 2],
        },
      ],
    };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });
});

describe("decodeScene transform finish", () => {
  it("round-trips a transform with a full finish", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          finish: {
            specular: 0.8,
            shininess: 64,
            metalness: 0.5,
            reflect: 0.3,
            transmit: 0.1,
            reflectionTint: 0.2,
          },
        },
      ],
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.transforms[0].finish).toEqual({
      specular: 0.8,
      shininess: 64,
      metalness: 0.5,
      reflect: 0.3,
      transmit: 0.1,
      reflectionTint: 0.2,
    });
  });

  it("round-trips a transform with only one finish field set, leaving the others absent", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          finish: { metalness: 0.6 },
        },
      ],
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.transforms[0].finish).toEqual({ metalness: 0.6 });
  });

  it("leaves finish absent when the payload never carried it", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
        },
      ],
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.transforms[0].finish).toBeUndefined();
  });

  it("leaves finish absent when decoding a document with no finish key at all", () => {
    // A hand-built payload, not one round-tripped through encodeScene — the
    // shape of a document written before this field existed.
    const raw = {
      ...baseSnapshot(),
      transforms: [
        { position: [0, 0, 0], rotation: [0, 0, 0], scale: [0.5, 0.5, 0.5] },
      ],
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.transforms[0].finish).toBeUndefined();
  });

  it("encodes with no finish key at all when the transform carries none", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
        },
      ],
    };
    const payload = decodePayload(encodeScene(s));
    const transforms = payload.transforms as Record<string, unknown>[];
    expect("finish" in transforms[0]).toBe(false);
  });

  it("encodes byte-identically whether finish is omitted or every field is explicitly undefined", () => {
    const withoutField: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
        },
      ],
    };
    const withUndefinedFields: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          finish: {
            specular: undefined,
            shininess: undefined,
            metalness: undefined,
            reflect: undefined,
            transmit: undefined,
          },
        },
      ],
    };
    expect(encodeScene(withUndefinedFields)).toBe(encodeScene(withoutField));
  });

  it("leaves the whole finish absent for a non-object raw value — string, array, or null", () => {
    const buildRaw = (finish: unknown) => ({
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          finish,
        },
      ],
    });
    for (const finish of ["shiny", [0.4, 32, 0, 0, 0], null]) {
      const result = decodeScene(
        "v1=" + b64url(JSON.stringify(buildRaw(finish))),
      );
      expect(result, `finish = ${JSON.stringify(finish)}`).not.toBeNull();
      expect(
        result!.transforms[0].finish,
        `finish = ${JSON.stringify(finish)}`,
      ).toBeUndefined();
    }
  });

  it("leaves finish fields absent for non-numeric garbage, without rejecting the scene", () => {
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          finish: {
            specular: "bright",
            shininess: "big",
            metalness: "half",
            reflect: "some",
            transmit: "none",
          },
        },
      ],
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.transforms[0].finish).toBeUndefined();
  });

  it("leaves finish fields absent for an explicit null, rather than decoding Number(null)'s 0", () => {
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          finish: {
            specular: null,
            shininess: null,
            metalness: null,
            reflect: null,
            transmit: null,
          },
        },
      ],
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.transforms[0].finish).toBeUndefined();
  });

  it("leaves finish fields absent for a boolean, without coercing true to 1", () => {
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          finish: {
            specular: true,
            shininess: false,
            metalness: true,
            reflect: false,
            transmit: true,
          },
        },
      ],
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.transforms[0].finish).toBeUndefined();
  });

  it("leaves finish fields absent for an array/object value, without rejecting the scene", () => {
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          finish: {
            specular: [0.8],
            shininess: { value: 64 },
            metalness: [0.5],
            reflect: { value: 0.3 },
            transmit: [0.1],
          },
        },
      ],
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.transforms[0].finish).toBeUndefined();
  });

  it("keeps a sibling field intact when only some fields in an otherwise-valid finish are malformed", () => {
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          finish: { specular: 0.9, shininess: "big", metalness: true },
        },
      ],
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.transforms[0].finish).toEqual({ specular: 0.9 });
  });

  it("keeps an out-of-domain but finite finish field through decode untouched, without clamping", () => {
    // resolveSurfaceFinish (surface-finish.ts) owns the domain, not persist —
    // so a negative specular and an out-of-range metalness survive the
    // decode exactly as authored rather than being clamped or rejected.
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          finish: { specular: -5, metalness: 3 },
        },
      ],
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.transforms[0].finish).toEqual({
      specular: -5,
      metalness: 3,
    });
  });

  it("an all-fields-invalid finish encodes to no finish key at all", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          finish: {
            specular: NaN,
            shininess: Infinity,
            metalness: NaN,
            reflect: -Infinity,
            transmit: NaN,
          },
        },
      ],
    };
    const payload = decodePayload(encodeScene(s));
    const transforms = payload.transforms as Record<string, unknown>[];
    expect("finish" in transforms[0]).toBe(false);
  });
});

describe("decodeScene transform surface pattern", () => {
  it("round-trips every stable family/axis and sparse numeric leaves", () => {
    for (const kind of ["wood", "marble", "strata"] as const) {
      for (const axis of ["x", "y", "z"] as const) {
        const s: SceneSnapshot = {
          ...baseSnapshot(),
          transforms: [
            {
              id: 0,
              position: [0, 0, 0],
              rotation: [0, 0, 0],
              scale: [0.5, 0.5, 0.5],
              surfacePattern: { kind, axis, scale: 3.1256, strength: 0.625 },
            },
          ],
        };
        expect(
          decodeScene(encodeScene(s))!.transforms[0].surfacePattern,
        ).toEqual({ kind, axis, scale: 3.1256, strength: 0.625 });
      }
    }
    const sparse: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          surfacePattern: { kind: "marble", axis: "y" },
        },
      ],
    };
    expect(
      decodeScene(encodeScene(sparse))!.transforms[0].surfacePattern,
    ).toEqual({ kind: "marble", axis: "y" });
  });

  it("keeps absence byte-identical within the current wire and old payloads patternless", () => {
    const omitted: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
        },
      ],
    };
    const explicit = structuredClone(omitted);
    explicit.transforms[0].surfacePattern = undefined;
    const legacyGolden =
      "v1=eyJ0cmFuc2Zvcm1zIjpbeyJwb3NpdGlvbiI6WzAsMCwwXSwicm90YXRpb24iOlswLDAsMF0sInNjYWxlIjpbMC41LDAuNSwwLjVdfV0sIm51bVBvaW50cyI6MTAwMDAwLCJwb2ludFNpemUiOjEsImNvbG9yTW9kZSI6InRyYW5zZm9ybSIsImNvbG9yR2FtbWEiOjEsInJhbXBQYWxldHRlSWQiOiJsZWdhY3kiLCJmb3VyRENvbG9yIjoid0JsdWVPcmFuZ2UiLCJmb3VyRERlcHRoRmFkZSI6ZmFsc2UsInJlbmRlclN0eWxlIjoiZGVwdGhGYWRlIiwic2hvd0d1aWRlcyI6dHJ1ZSwiZmxhbWUiOnsiZXhwb3N1cmUiOjEsIml0ZXJhdGlvbnMiOjIwMDAwMDAwLCJnYW1tYSI6Mi40LCJ2aWJyYW5jeSI6MSwic3VwZXJzYW1wbGUiOjIsImVzdGltYXRvclJhZGl1cyI6NiwiZXN0aW1hdG9yTWluaW11bVJhZGl1cyI6MCwiZXN0aW1hdG9yQ3VydmUiOjAuNCwicGFsZXR0ZUlkIjoic3BlY3RydW0ifSwic29saWQiOnsicmVzb2x1dGlvbiI6MTkyLCJpdGVyYXRpb25zIjoyMDAwMDAwMCwidGhyZXNob2xkIjowLjMsImxpZ2h0QXppbXV0aCI6MTM1LCJsaWdodEVsZXZhdGlvbiI6NTAsImFtYmllbnQiOjAuMjUsInBhbGV0dGVJZCI6InNwZWN0cnVtIn0sInN1cmZhY2UiOnsibGlnaHRBemltdXRoIjoxMzUsImxpZ2h0RWxldmF0aW9uIjo1MCwiYW1iaWVudCI6MC4yNSwiY29sb3JTb3VyY2UiOiJ0cmFuc2Zvcm0iLCJwYWxldHRlSWQiOiJzcGVjdHJ1bSIsImNvbG9yU3BlZWQiOjAuNSwiZW52TGlnaHQiOjAuMzUsImZsb29yUGF0dGVybiI6InNvbGlkIiwiZmxvb3JUaWxlU2NhbGUiOjAuNjQsImZsb29yRW1pc3Npb24iOjB9LCJzeW1tZXRyeSI6eyJvcmRlciI6MSwicGxhbmUiOiJ4eiJ9LCJnbG93QnJpZ2h0bmVzcyI6MSwiYmFsbG9vbkVjaG8iOmZhbHNlLCJiYWxsb29uUmFkaXVzIjoxLjYsImJhbGxvb25UaW50IjoiIzAwMDAwMCIsImJhbGxvb25UaW50U3RyZW5ndGgiOjAsImZvZ0RlbnNpdHkiOjEsImZvZ1RpbnQiOiIjZmZmZmZmIiwiZm9nVGludFN0cmVuZ3RoIjowLCJncm91bmRQbGFuZSI6ZmFsc2V9";
    expect(encodeScene(explicit)).toBe(encodeScene(omitted));
    expect(
      decodeScene(encodeScene(omitted))!.transforms[0].surfacePattern,
    ).toBeUndefined();
    const payload = decodePayload(encodeScene(omitted));
    expect(
      "surfacePattern" in (payload.transforms as Record<string, unknown>[])[0],
    ).toBe(false);
    expect(
      decodeScene(legacyGolden)!.transforms[0].surfacePattern,
    ).toBeUndefined();
  });

  it("quietly drops malformed blocks and required discriminators", () => {
    const build = (surfacePattern: unknown) => ({
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          surfacePattern,
        },
      ],
    });
    for (const value of [
      null,
      "wood",
      ["wood", "y"],
      {},
      { kind: "plain", axis: "y" },
      { kind: "wood" },
      { kind: "wood", axis: "q" },
    ]) {
      const decoded = decodeScene("v1=" + b64url(JSON.stringify(build(value))));
      expect(decoded).not.toBeNull();
      expect(decoded!.transforms[0].surfacePattern).toBeUndefined();
    }
  });

  it("drops malformed optional leaves independently but preserves finite authored values", () => {
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          surfacePattern: {
            kind: "strata",
            axis: "z",
            scale: -7,
            strength: "strong",
          },
        },
      ],
    };
    const decoded = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(decoded).not.toBeNull();
    expect(decoded!.transforms[0].surfacePattern).toEqual({
      kind: "strata",
      axis: "z",
      scale: -7,
    });
  });

  it("omits non-finite numeric leaves on encode while retaining the valid family", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          surfacePattern: {
            kind: "wood",
            axis: "x",
            scale: NaN,
            strength: Infinity,
          },
        },
      ],
    };
    const payload = decodePayload(encodeScene(s));
    expect(
      (payload.transforms as Record<string, unknown>[])[0].surfacePattern,
    ).toEqual({ kind: "wood", axis: "x" });
  });

  it("uses the same codec for a final transform", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      finalTransform: {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        surfacePattern: {
          kind: "marble",
          axis: "z",
          scale: 1.35,
          strength: 0.8,
        },
      },
    };
    expect(decodeScene(encodeScene(s))!.finalTransform!.surfacePattern).toEqual(
      s.finalTransform!.surfacePattern,
    );
  });

  it("stores only values for a material-starting-point document, never a preset name", () => {
    // Exactly what the panel's Wood starting point writes (editor-material-values.ts's
    // MATERIAL_PRESETS): the satin finish's three non-classic fields plus
    // the wood pattern at its own defaults. The wire has a `finish` block
    // and a `surfacePattern` block and NOTHING naming the preset — the
    // name is UI vocabulary, so retuning a preset later repaints no saved
    // scene.
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          finish: { specular: 0.25, shininess: 8, reflect: 0.08 },
          surfacePattern: { kind: "wood", axis: "y" },
        },
      ],
    };
    const payload = decodePayload(encodeScene(s));
    const transform = (payload.transforms as Record<string, unknown>[])[0];
    expect(transform.finish).toEqual({
      specular: 0.25,
      shininess: 8,
      reflect: 0.08,
    });
    expect(transform.surfacePattern).toEqual({ kind: "wood", axis: "y" });
    expect("material" in transform).toBe(false);
    expect("preset" in transform).toBe(false);
    // And the round trip is identity: values in, values out.
    expect(decodeScene(encodeScene(s))!.transforms[0]).toMatchObject({
      finish: { specular: 0.25, shininess: 8, reflect: 0.08 },
      surfacePattern: { kind: "wood", axis: "y" },
    });
  });

  it("persists the Wood Grain showcase as accepted values, never its menu name", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: woodGrain(),
    };
    const encoded = encodeScene(s);
    const payload = decodePayload(encoded);
    const transforms = payload.transforms as Record<string, unknown>[];

    expect(transforms).toHaveLength(6);
    expect(transforms.map((transform) => transform.surfacePattern)).toEqual(
      (["y", "z", "x", "y", "z", "x"] as const).map((axis) => ({
        kind: "wood",
        axis,
        scale: 3,
        strength: 1,
      })),
    );
    for (const transform of transforms) {
      expect("finish" in transform).toBe(false);
      expect("material" in transform).toBe(false);
      expect("preset" in transform).toBe(false);
    }
    expect(decodeScene(encoded)!.transforms).toEqual(woodGrain());
  });
});

// ---------------------------------------------------------------------------
// Final transform (optional field)
// ---------------------------------------------------------------------------

describe("decodeScene final transform", () => {
  it("round-trips a final transform with its own variation lens", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      finalTransform: {
        id: 0,
        position: [0.5, 0, -0.5],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [{ type: "spherical", weight: 1 }],
      },
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.finalTransform).toEqual({
      id: 0,
      position: [0.5, 0, -0.5],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      variations: [{ type: "spherical", weight: 1 }],
    });
  });

  it("persists an enabled but unedited (identity) lens so it survives a reload", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      finalTransform: {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
      },
    };
    expect(decodeScene(encodeScene(s))!.finalTransform).toEqual({
      id: 0,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    });
  });

  it("round-trips a lens's color speed of 0.5, a base map's omitted default", () => {
    // A lens's absent speed means 0 (no recolor), so 0.5 must be written.
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      finalTransform: {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        colorIndex: 0.3,
        colorSpeed: 0.5,
      },
    };
    const decoded = decodeScene(encodeScene(s))!.finalTransform;
    expect(decoded?.colorIndex).toBe(0.3);
    expect(decoded?.colorSpeed).toBe(0.5);
  });

  it("omits a lens's color speed of 0, its no-recolor default", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      finalTransform: {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        colorSpeed: 0,
      },
    };
    expect(encodeScene(s)).toBe(
      encodeScene({
        ...s,
        finalTransform: {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
        },
      }),
    );
  });

  it("leaves finalTransform undefined when the payload never carried one", () => {
    expect(
      decodeScene(encodeScene(baseSnapshot()))!.finalTransform,
    ).toBeUndefined();
  });

  it("returns null for a malformed final transform", () => {
    const raw = {
      ...baseSnapshot(),
      finalTransform: {
        position: [0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
      },
    };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("returns null for a final transform carrying an unknown variation", () => {
    const raw = {
      ...baseSnapshot(),
      finalTransform: {
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [{ type: "wormhole", weight: 1 }],
      },
    };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Per-transform w (optional 4D extension — see shape/types.ts's
// WExtension). Follows the weight/shear/variations discipline: absent stays
// quietly flat, present-but-malformed rejects the whole scene, finite values
// clamp into range, and an all-identity block is canonicalized away on encode
// (isFlatTransform-driven) so a flat system's bytes never change.
// ---------------------------------------------------------------------------

describe("decodeScene transform w (4D extension)", () => {
  it("round-trips all four w field kinds losslessly, including sparse absence", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          w: { position: 0.3 },
        },
        {
          id: 1,
          position: [1, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          w: { rotation: { zw: -0.75 } },
        },
        {
          id: 2,
          position: [0, 1, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          w: { scale: 1.25, shear: { xw: 0.6 } },
        },
        {
          id: 3,
          position: [0, 0, 1],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
        },
      ],
    };
    const result = decodeScene(encodeScene(s));

    expect(result!.transforms[0].w).toStrictEqual({ position: 0.3 });
    expect(result!.transforms[1].w).toStrictEqual({
      rotation: { zw: -0.75 },
    });
    expect(result!.transforms[2].w).toStrictEqual({
      scale: 1.25,
      shear: { xw: 0.6 },
    });
    expect(result!.transforms[3]).not.toHaveProperty("w");
  });

  it("round-trips the post's w-plane block and drops an identity one", () => {
    const map = (w: Transform["w"]): Transform => ({
      id: 0,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [0.5, 0.5, 0.5],
      w,
    });
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        map({ post: { position: 0.2, scale: -0.6, shear: { zw: 0.4 } } }),
        { ...map({ post: { scale: 1, rotation: { xw: 0 } } }), id: 1 },
      ],
    };
    const result = decodeScene(encodeScene(s));

    expect(result!.transforms[0].w).toStrictEqual({
      post: { position: 0.2, scale: -0.6, shear: { zw: 0.4 } },
    });
    expect(result!.transforms[1]).not.toHaveProperty("w");
  });

  it("decodes a pre-4D payload (no w on any transform) with no w key at all", () => {
    // baseSnapshot() has no `w` on its transform — exactly today's wire
    // format, predating this feature entirely.
    const result = decodeScene(encodeScene(baseSnapshot()));
    expect(result!.transforms[0]).not.toHaveProperty("w");
  });

  it("returns null when w is present but not an object", () => {
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          w: 5,
        },
      ],
    };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("returns null when w is present but null", () => {
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          w: null,
        },
      ],
    };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("returns null when w.rotation is present but not an object", () => {
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          w: { rotation: 3 },
        },
      ],
    };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("returns null when w.position is present but non-numeric (Number → NaN)", () => {
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          w: { position: "abc" },
        },
      ],
    };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("returns null when w.scale is present but null", () => {
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          w: { scale: null },
        },
      ],
    };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it.each([99, -99])(
    "keeps w.position %d, past the slider's span, like the 3D position",
    (position) => {
      const raw = {
        ...baseSnapshot(),
        transforms: [
          {
            position: [0, 0, 0],
            rotation: [0, 0, 0],
            scale: [0.5, 0.5, 0.5],
            w: { position },
          },
        ],
      };
      const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
      expect(result!.transforms[0].w).toStrictEqual({ position });
    },
  );

  it("clamps an out-of-range w.scale above the maximum down to the max", () => {
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          w: { scale: 9 },
        },
      ],
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.transforms[0].w).toStrictEqual({ scale: MAX_W_SCALE });
  });

  it.each([0, 0.001, -0.001])(
    "keeps w.scale %d, below the slider's floor: a flat or nearly flat axis",
    (scale) => {
      const raw = {
        ...baseSnapshot(),
        transforms: [
          {
            position: [0, 0, 0],
            rotation: [0, 0, 0],
            scale: [0.5, 0.5, 0.5],
            w: { scale },
          },
        ],
      };
      const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
      expect(result!.transforms[0].w).toStrictEqual({ scale });
    },
  );

  it("round-trips a negative w.scale (a 4D reflection) through encode/decode", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          ...baseSnapshot().transforms[0],
          w: { scale: -0.5 },
        },
      ],
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.transforms[0].w).toStrictEqual({ scale: -0.5 });
  });

  it("clamps an oversized negative w.scale to the max magnitude, preserving the sign", () => {
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          w: { scale: -9 },
        },
      ],
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.transforms[0].w).toStrictEqual({ scale: -MAX_W_SCALE });
  });

  it("clamps an out-of-range w.rotation.zw down to the max angle", () => {
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          w: { rotation: { zw: 7 } },
        },
      ],
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.transforms[0].w).toStrictEqual({
      rotation: { zw: MAX_W_ANGLE },
    });
  });

  it("clamps an out-of-range w.shear.xw down to the max shear", () => {
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          w: { shear: { xw: 5 } },
        },
      ],
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.transforms[0].w).toStrictEqual({
      shear: { xw: MAX_W_SHEAR },
    });
  });

  it("encodes an all-identity w block exactly like no w block at all (byte-identical)", () => {
    const flat = baseSnapshot();
    const withIdentityW: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          ...baseSnapshot().transforms[0],
          w: { position: 0, rotation: {} },
        },
      ],
    };
    expect(encodeScene(withIdentityW)).toBe(encodeScene(flat));
  });

  it("round-trips a final transform carrying a w block (4D lens support comes free)", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      finalTransform: {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        w: { position: 0.3, shear: { yw: -0.75 } },
      },
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.finalTransform!.w).toStrictEqual({
      position: 0.3,
      shear: { yw: -0.75 },
    });
  });
});

// ---------------------------------------------------------------------------
// Per-transform colorIndex / colorSpeed (flam3 xform color parity;
// see shape/types.ts's Transform.colorIndex/colorSpeed doc comments and
// chaos/chaos-game-prepare.ts's DEFAULT_COLOR_SPEED/derivedColorIndex). colorSpeed
// follows the weight/shear discipline (omit-the-default on encode); colorIndex
// deliberately does NOT omit a default on encode — see encodeTransform's own
// doc comment for why there is nothing to compare against. Both fields diverge
// from weight/shear/variations/w on decode in one way: a malformed value never
// rejects the whole scene, it just leaves the field absent (see
// decodeTransform's colorIndex/colorSpeed block).
// ---------------------------------------------------------------------------

describe("decodeScene transform opacity", () => {
  function withOpacity(opacity: unknown): SceneSnapshot {
    return {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          opacity: opacity as number,
        },
      ],
    };
  }

  it("round-trips a fractional opacity and a hidden map's 0", () => {
    expect(
      decodeScene(encodeScene(withOpacity(0.35)))!.transforms[0].opacity,
    ).toBeCloseTo(0.35, 4);
    expect(
      decodeScene(encodeScene(withOpacity(0)))!.transforms[0].opacity,
    ).toBe(0);
  });

  it("never writes an opacity of 1 or an absent one, so the link is unchanged", () => {
    expect(encodeScene(withOpacity(1))).toBe(encodeScene(baseSnapshot()));
    const encoded = decodePayload(encodeScene(baseSnapshot()))
      .transforms as Record<string, unknown>[];
    expect("opacity" in encoded[0]).toBe(false);
  });

  it("clamps a negative opacity to 0 and leaves garbage absent without rejecting the scene", () => {
    const raw = (opacity: unknown) =>
      "v1=" +
      b64url(
        JSON.stringify({
          ...baseSnapshot(),
          transforms: [
            {
              position: [0, 0, 0],
              rotation: [0, 0, 0],
              scale: [0.5, 0.5, 0.5],
              opacity,
            },
          ],
        }),
      );
    expect(decodeScene(raw(-2))!.transforms[0].opacity).toBe(0);
    expect(decodeScene(raw("ghost"))!.transforms[0].opacity).toBeUndefined();
    expect(decodeScene(raw(4))!.transforms[0].opacity).toBeUndefined();
  });
});

describe("decodeScene transform colorIndex / colorSpeed", () => {
  it("round-trips both fields with their exact authored values", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          colorIndex: 0.75,
          colorSpeed: 0.9,
        },
      ],
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.transforms[0].colorIndex).toBeCloseTo(0.75, 4);
    expect(result!.transforms[0].colorSpeed).toBeCloseTo(0.9, 4);
  });

  it("leaves both fields undefined when the payload never carried them", () => {
    // baseSnapshot() has neither field.
    const result = decodeScene(encodeScene(baseSnapshot()));
    expect(result!.transforms[0].colorIndex).toBeUndefined();
    expect(result!.transforms[0].colorSpeed).toBeUndefined();
  });

  it("does not persist a colorSpeed at the default, decoding it back as undefined", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          colorSpeed: DEFAULT_COLOR_SPEED,
        },
      ],
    };
    expect(
      decodeScene(encodeScene(s))!.transforms[0].colorSpeed,
    ).toBeUndefined();
  });

  it("emits a colorIndex of 0 in the wire payload — a meaningful authored value, not a falsy no-op", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          colorIndex: 0,
        },
      ],
    };
    const encoded = encodeScene(s);
    const encodedTransforms = decodePayload(encoded).transforms as Record<
      string,
      unknown
    >[];
    expect(encodedTransforms[0].colorIndex).toBe(0);
    expect(decodeScene(encoded)!.transforms[0].colorIndex).toBe(0);
  });

  it("clamps an out-of-range colorIndex/colorSpeed into [0, 1]", () => {
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          colorIndex: -3,
          colorSpeed: 7,
        },
      ],
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.transforms[0].colorIndex).toBe(0);
    expect(result!.transforms[0].colorSpeed).toBe(1);
  });

  it("leaves colorIndex/colorSpeed absent for non-numeric garbage, without rejecting the scene", () => {
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          colorIndex: "blue",
          colorSpeed: "blue",
        },
      ],
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.transforms[0].colorIndex).toBeUndefined();
    expect(result!.transforms[0].colorSpeed).toBeUndefined();
  });

  it("leaves colorIndex/colorSpeed absent for an explicit null, rather than decoding Number(null)'s 0", () => {
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          colorIndex: null,
          colorSpeed: null,
        },
      ],
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.transforms[0].colorIndex).toBeUndefined();
    expect(result!.transforms[0].colorSpeed).toBeUndefined();
  });

  it("round-trips both fields on the final transform too", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      finalTransform: {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        colorIndex: 0.25,
        colorSpeed: 0.1,
      },
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.finalTransform!.colorIndex).toBeCloseTo(0.25, 4);
    expect(result!.finalTransform!.colorSpeed).toBeCloseTo(0.1, 4);
  });
});

describe("decodeScene transform chaos rows", () => {
  function chiTransforms(): SceneSnapshot["transforms"] {
    return [0, 1, 2].map((id) => ({
      id,
      position: [0.2 * id, 0, 0] as [number, number, number],
      rotation: [0, 0, 0] as [number, number, number],
      scale: [0.5, 0.5, 0.5] as [number, number, number],
    }));
  }

  /** Encode a valid 3-map scene, splice `chaos` RAW into transform 0's wire
   * form, and decode — the untrusted-input door the quiet-drop rules guard. */
  function decodeWithRawChaos(chaos: unknown): SceneSnapshot | null {
    const s: SceneSnapshot = { ...baseSnapshot(), transforms: chiTransforms() };
    const encoded = encodeScene(s);
    const b64 = encoded
      .slice("v1=".length)
      .replace(/-/g, "+")
      .replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const json = JSON.parse(atob(padded)) as {
      transforms: Record<string, unknown>[];
    };
    json.transforms[0].chaos = chaos;
    return decodeScene("v1=" + b64url(JSON.stringify(json)));
  }

  it("round-trips a non-trivial row verbatim — zeros, >1 scales, and out-of-domain negatives included", () => {
    const transforms = chiTransforms();
    transforms[0] = { ...transforms[0], chaos: [1, 0, 2.5] };
    const s: SceneSnapshot = { ...baseSnapshot(), transforms };
    const result = decodeScene(encodeScene(s));
    expect(result!.transforms[0].chaos).toEqual([1, 0, 2.5]);
    expect(result!.transforms[1].chaos).toBeUndefined();
  });

  it("drops trivial rows at encode — explicit all-1s, and all-1s-by-padding/truncation", () => {
    const transforms = chiTransforms();
    transforms[0] = { ...transforms[0], chaos: [1, 1, 1] };
    transforms[1] = { ...transforms[1], chaos: [1, 1] };
    // Trivial at the base count 3 — the deviation sits past it (truncated).
    transforms[2] = { ...transforms[2], chaos: [1, 1, 1, 9] };
    const s: SceneSnapshot = { ...baseSnapshot(), transforms };
    const result = decodeScene(encodeScene(s));
    expect(result!.transforms[0].chaos).toBeUndefined();
    expect(result!.transforms[1].chaos).toBeUndefined();
    expect(result!.transforms[2].chaos).toBeUndefined();
    // And byte-identity: the encoded string equals a never-authored scene's.
    expect(encodeScene(s)).toBe(
      encodeScene({ ...baseSnapshot(), transforms: chiTransforms() }),
    );
  });

  it("never encodes a chaos row on the final transform (a lens sits outside selection)", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: chiTransforms(),
      finalTransform: {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        chaos: [0, 2, 0],
      },
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.finalTransform!.chaos).toBeUndefined();
  });

  it("decodes only whole well-formed rows — a malformed entry or shape quietly drops the row, never the scene", () => {
    // A numeric string must NOT coerce (the fold-length rule), and one bad
    // entry drops the WHOLE row — a row is one distribution.
    expect(
      decodeWithRawChaos([1, "0.5", 1])!.transforms[0].chaos,
    ).toBeUndefined();
    expect(
      decodeWithRawChaos([1, null, 1])!.transforms[0].chaos,
    ).toBeUndefined();
    expect(
      decodeWithRawChaos([1, true, 1])!.transforms[0].chaos,
    ).toBeUndefined();
    expect(decodeWithRawChaos({ 0: 1 })!.transforms[0].chaos).toBeUndefined();
    expect(decodeWithRawChaos("1 1 1")!.transforms[0].chaos).toBeUndefined();
    // An untrusted array longer than MAX_TRANSFORMS can never mean anything
    // — dropped whole rather than carried verbatim.
    expect(
      decodeWithRawChaos(new Array(MAX_TRANSFORMS + 1).fill(1.5))!.transforms[0]
        .chaos,
    ).toBeUndefined();
    // A well-formed but out-of-domain row survives untouched — no clamp,
    // fidelity at the leaf (the domain lives in resolveChaosEntry).
    expect(decodeWithRawChaos([-1, 1, 1])!.transforms[0].chaos).toEqual([
      -1, 1, 1,
    ]);
  });
});
