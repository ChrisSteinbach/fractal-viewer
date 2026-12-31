import { decodeScene, encodeScene } from "./persist";
import {
  CRESCENT_MOON_SHAPE,
  FACETED_CRYSTAL_SHAPE,
  HEART_PRISM_SHAPE,
  ORBIT_RING_SHAPE,
  PEACE_SIGN_SHAPE,
  SNOWFLAKE_PRISM_SHAPE,
  STAR_PRISM_SHAPE,
  TREFOIL_KNOT_SHAPE,
} from "../shape/shapes";
import type { ShapeSpec } from "../shape/types";
import { bundledEmitterForShape } from "./bundled-shapes";

import { b64url, decodePayload, baseSnapshot } from "./persist.fixture";

describe("decodeScene transform shape emitters", () => {
  const GEAR: ShapeSpec = {
    parts: [
      {
        primitive: {
          kind: "gear",
          teeth: 8,
          radius: 1,
          tooth: [0.22, 0.16],
          hole: 0.35,
          halfHeight: 0.25,
        },
        combine: "union",
        pose: { offset: [0.1, -0.2, 0], rotate: [0.5, 0, 0.25], scale: 0.5 },
      },
      { primitive: { kind: "sphere", radius: 0.4 }, combine: "union" },
    ],
  };
  const BUNDLED_MESHES = [
    ["star", "star-prism-v1", STAR_PRISM_SHAPE],
    ["faceted-crystal", "faceted-crystal-v1", FACETED_CRYSTAL_SHAPE],
    ["heart-prism", "heart-prism-v1", HEART_PRISM_SHAPE],
    ["crescent-moon", "crescent-moon-v1", CRESCENT_MOON_SHAPE],
    ["snowflake-prism", "snowflake-prism-v1", SNOWFLAKE_PRISM_SHAPE],
    ["trefoil-knot", "trefoil-knot-v1", TREFOIL_KNOT_SHAPE],
  ] as const;
  const COMPACT_ANALYTIC_SHAPES: [string, ShapeSpec, unknown][] = [
    [
      "sphere",
      {
        parts: [
          {
            primitive: { kind: "sphere", radius: 0.7312 },
            combine: "union",
          },
        ],
      },
      ["s", 0.7312],
    ],
    [
      "box",
      {
        parts: [
          {
            primitive: { kind: "box", half: [0.7, 0.5, 0.3] },
            combine: "union",
          },
        ],
      },
      ["b", 0.7, 0.5, 0.3],
    ],
    [
      "torus",
      {
        parts: [
          {
            primitive: { kind: "torus", major: 0.78, minor: 0.26 },
            combine: "union",
          },
        ],
      },
      ["t", 0.78, 0.26],
    ],
    [
      "capsule",
      {
        parts: [
          {
            primitive: {
              kind: "capsule",
              a: [-0.5, 0, 0],
              b: [0.5, 0, 0],
              radius: 0.2,
            },
            combine: "union",
          },
        ],
      },
      ["c", -0.5, 0, 0, 0.5, 0, 0, 0.2],
    ],
    [
      "gear",
      {
        parts: [
          {
            primitive: {
              kind: "gear",
              teeth: 8,
              radius: 1,
              tooth: [0.22, 0.16],
              hole: 0.35,
              halfHeight: 0.25,
            },
            combine: "union",
          },
        ],
      },
      ["g", 8, 1, 0.22, 0.16, 0.35, 0.25],
    ],
  ];

  it("round-trips an authored emitter spec exactly (4-decimal values)", () => {
    const s = baseSnapshot();
    s.transforms[0] = { ...s.transforms[0], emitter: GEAR };
    const result = decodeScene(encodeScene(s));
    expect(result!.transforms[0].emitter).toEqual(GEAR);
    const wire = (
      decodePayload(encodeScene(s)).transforms as Record<string, unknown>[]
    )[0].emitter;
    expect(wire).toEqual(GEAR);
    expect(Array.isArray(wire)).toBe(false);
  });

  it.each(COMPACT_ANALYTIC_SHAPES)(
    "encodes and round-trips a single %s union as its compact tuple",
    (_kind, shape, expectedWire) => {
      const s = baseSnapshot();
      s.transforms[0] = { ...s.transforms[0], emitter: shape };
      const encoded = encodeScene(s);
      const wire = (
        decodePayload(encoded).transforms as Record<string, unknown>[]
      )[0].emitter;

      expect(wire).toEqual(expectedWire);
      expect(decodeScene(encoded)!.transforms[0].emitter).toEqual(shape);
    },
  );

  it("keeps a valid gear sector boundary valid after compact round4", () => {
    const radius = 1.00004;
    const teeth = 8;
    const tangential = radius * Math.sin(Math.PI / teeth);
    const s = baseSnapshot();
    s.transforms[0] = {
      ...s.transforms[0],
      emitter: {
        parts: [
          {
            primitive: {
              kind: "gear",
              teeth,
              radius,
              tooth: [0.22, tangential],
              hole: 0.35,
              halfHeight: 0.25,
            },
            combine: "union",
          },
        ],
      },
    };

    const encoded = encodeScene(s);
    const wire = (
      decodePayload(encoded).transforms as Record<string, unknown>[]
    )[0].emitter;
    expect(wire).toEqual(["g", 8, 1, 0.22, 0.3826, 0.35, 0.25]);

    const primitive =
      decodeScene(encoded)!.transforms[0].emitter!.parts[0].primitive;
    if (primitive.kind !== "gear") throw new Error("expected gear");
    expect(primitive.tooth[1]).toBeLessThanOrEqual(
      primitive.radius * Math.sin(Math.PI / primitive.teeth),
    );
  });

  it("does not sector-clamp an already-invalid imported gear", () => {
    const radius = 1.00004;
    const teeth = 8;
    const tangential = radius * Math.sin(Math.PI / teeth) + 0.00001;
    const s = baseSnapshot();
    s.transforms[0] = {
      ...s.transforms[0],
      emitter: {
        parts: [
          {
            primitive: {
              kind: "gear",
              teeth,
              radius,
              tooth: [0.22, tangential],
              hole: 0.35,
              halfHeight: 0.25,
            },
            combine: "union",
          },
        ],
      },
    };

    const encoded = encodeScene(s);
    const wire = (
      decodePayload(encoded).transforms as Record<string, unknown>[]
    )[0].emitter;
    expect(wire).toEqual(["g", 8, 1, 0.22, 0.3827, 0.35, 0.25]);
  });

  it("rounds and round-trips the compact part pose without materializing absent keys", () => {
    const s = baseSnapshot();
    s.transforms[0] = {
      ...s.transforms[0],
      emitter: {
        parts: [
          {
            primitive: { kind: "sphere", radius: 0.123456 },
            combine: "union",
            pose: {
              offset: [0.123456, -0.2, 0],
              rotate: [0.5, 0, 0.250067],
              scale: 0.500067,
            },
          },
        ],
      },
    };

    const encoded = encodeScene(s);
    const wire = (
      decodePayload(encoded).transforms as Record<string, unknown>[]
    )[0].emitter;
    expect(wire).toEqual([
      "s",
      0.1235,
      { o: [0.1235, -0.2, 0], r: [0.5, 0, 0.2501], s: 0.5001 },
    ]);
    expect(decodeScene(encoded)!.transforms[0].emitter).toEqual({
      parts: [
        {
          primitive: { kind: "sphere", radius: 0.1235 },
          combine: "union",
          pose: {
            offset: [0.1235, -0.2, 0],
            rotate: [0.5, 0, 0.2501],
            scale: 0.5001,
          },
        },
      ],
    });
  });

  it("decodes a legacy single-part object and preserves its authored spec when canonicalizing compactly", () => {
    const authored: ShapeSpec = {
      parts: [
        {
          primitive: { kind: "sphere", radius: 0.7312 },
          combine: "union",
          pose: { scale: 0.8 },
        },
      ],
    };
    const raw = JSON.parse(JSON.stringify(baseSnapshot())) as Record<
      string,
      unknown
    >;
    (raw.transforms as Record<string, unknown>[])[0].emitter = authored;

    const decoded = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(decoded!.transforms[0].emitter).toEqual(authored);
    const canonical = (
      decodePayload(encodeScene(decoded!)).transforms as Record<
        string,
        unknown
      >[]
    )[0].emitter;
    expect(canonical).toEqual(["s", 0.7312, { s: 0.8 }]);
  });

  it("shares Orbit Ring and Peace without persisting catalog kinds", () => {
    for (const [kind, shape] of [
      ["orbit-ring", ORBIT_RING_SHAPE],
      ["peace", PEACE_SIGN_SHAPE],
    ] as const) {
      const s = baseSnapshot();
      s.transforms[0] = { ...s.transforms[0], emitter: shape };
      const encoded = encodeScene(s);
      const decoded = decodeScene(encoded)!.transforms[0].emitter!;
      expect(bundledEmitterForShape(decoded)?.kind).toBe(kind);

      const wireEmitter = (
        decodePayload(encoded).transforms as Record<string, unknown>[]
      )[0].emitter;
      const wireText = JSON.stringify(wireEmitter);
      expect(wireText).not.toContain("orbit-ring");
      expect(wireText).not.toContain('"kind":"peace"');
      if (kind === "orbit-ring") {
        expect(wireEmitter).toEqual(["t", 0.78, 0.26]);
      } else {
        expect(decoded.parts[2].primitive).toMatchObject({
          kind: "capsule",
          b: [-0.7071, -0.7071, 0],
        });
      }
    }
  });

  it.each(BUNDLED_MESHES)(
    "round-trips the %s mesh by stable id without asset data on the v1 wire",
    (kind, meshId, shape) => {
      const s = baseSnapshot();
      s.transforms[0] = { ...s.transforms[0], emitter: shape };
      const encoded = encodeScene(s);
      const decoded = decodeScene(encoded)!.transforms[0].emitter!;
      expect(decoded).toEqual(shape);
      expect(bundledEmitterForShape(decoded)?.kind).toBe(kind);

      const payload = decodePayload(encoded);
      const wireEmitter = (payload.transforms as Record<string, unknown>[])[0]
        .emitter;
      expect(wireEmitter).toEqual(shape);
      // Exact wire bytes remain one catalog id, never triangles, a sampling
      // table, a catalog index, or the baked SDF texture.
      expect(JSON.stringify(wireEmitter)).toBe(
        `{"parts":[{"primitive":{"kind":"mesh","meshId":"${meshId}"},"combine":"union"}]}`,
      );
    },
  );

  it("omits a live mesh emitter carrying an unknown catalog id", () => {
    const s = baseSnapshot();
    s.transforms[0] = {
      ...s.transforms[0],
      emitter: {
        parts: [
          {
            primitive: {
              kind: "mesh",
              meshId: "not-in-this-build",
            },
            combine: "union",
          },
        ],
      } as unknown as ShapeSpec,
    };
    const encoded = encodeScene(s);
    expect(
      "emitter" in
        (decodePayload(encoded).transforms as Record<string, unknown>[])[0],
    ).toBe(false);
    expect(decodeScene(encoded)!.transforms[0].emitter).toBeUndefined();
  });

  it("omits a foreign live primitive kind without throwing", () => {
    const s = baseSnapshot();
    s.transforms[0] = {
      ...s.transforms[0],
      emitter: {
        parts: [
          {
            primitive: { kind: "cone", radius: 1 },
            combine: "union",
          },
        ],
      } as unknown as ShapeSpec,
    };

    let encoded = "";
    expect(() => {
      encoded = encodeScene(s);
    }).not.toThrow();
    expect(
      "emitter" in
        (decodePayload(encoded).transforms as Record<string, unknown>[])[0],
    ).toBe(false);
    expect(decodeScene(encoded)!.transforms[0].emitter).toBeUndefined();
  });

  it("writes NO emitter key for an unauthored document (absent byte-identity)", () => {
    const encoded = encodeScene(baseSnapshot());
    const payload = decodePayload(encoded);
    expect(JSON.stringify(payload).includes("emitter")).toBe(false);
    const transforms = payload.transforms as Record<string, unknown>[];
    expect("emitter" in transforms[0]).toBe(false);
  });

  it("rounds numeric leaves to 4 decimals on the wire, fold-length style", () => {
    const s = baseSnapshot();
    s.transforms[0] = {
      ...s.transforms[0],
      emitter: {
        parts: [
          {
            primitive: { kind: "sphere", radius: 0.123456789 },
            combine: "union",
          },
        ],
      },
    };
    const result = decodeScene(encodeScene(s));
    const prim = result!.transforms[0].emitter!.parts[0].primitive;
    expect(prim.kind).toBe("sphere");
    expect((prim as { radius: number }).radius).toBe(0.1235);
  });

  it("rebuilds parts from admitted fields only — foreign keys never reach the document", () => {
    const raw = JSON.parse(JSON.stringify(baseSnapshot())) as Record<
      string,
      unknown
    >;
    (raw.transforms as Record<string, unknown>[])[0].emitter = {
      parts: [
        {
          primitive: { kind: "sphere", radius: 0.5, smuggled: 1 },
          combine: "union",
          pose: { scale: 2, contraband: true },
          extra: "nope",
        },
      ],
      alien: 42,
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    const emitter = result!.transforms[0].emitter!;
    expect(emitter).toEqual({
      parts: [
        {
          primitive: { kind: "sphere", radius: 0.5 },
          combine: "union",
          pose: { scale: 2 },
        },
      ],
    });
  });

  it("drops the WHOLE field quietly on any malformation, keeping the scene", () => {
    const malformed: unknown[] = [
      "not an object",
      { parts: "nope" },
      { parts: [] },
      {
        parts: Array.from({ length: 9 }, () => ({
          primitive: { kind: "sphere", radius: 1 },
          combine: "union",
        })),
      },
      { parts: [{ primitive: { kind: "cone", radius: 1 }, combine: "union" }] },
      {
        parts: [
          { primitive: { kind: "sphere", radius: "1" }, combine: "union" },
        ],
      },
      {
        parts: [
          { primitive: { kind: "sphere", radius: Infinity }, combine: "union" },
        ],
      },
      {
        parts: [
          { primitive: { kind: "sphere", radius: 1 }, combine: "subtract" },
        ],
      },
      {
        parts: [
          {
            primitive: {
              kind: "gear",
              teeth: 8,
              radius: 1,
              tooth: [0.2],
              hole: 0,
              halfHeight: 0.2,
            },
            combine: "union",
          },
        ],
      },
      {
        parts: [
          {
            primitive: { kind: "mesh", meshId: "not-in-this-build" },
            combine: "union",
          },
        ],
      },
      {
        parts: [
          {
            primitive: { kind: "mesh", meshId: 17 },
            combine: "union",
          },
        ],
      },
      {
        parts: [{ primitive: { kind: "box", half: [1, 1] }, combine: "union" }],
      },
      {
        parts: [
          {
            primitive: { kind: "sphere", radius: 1 },
            combine: "union",
            pose: { scale: null },
          },
        ],
      },
      [],
      ["future", 1],
      ["s"],
      ["s", "1"],
      ["s", 1, null],
      ["s", 1, { o: [1, 2] }],
      ["s", 1, {}, "extra"],
      ["b", 1, 2, Infinity],
    ];
    for (const emitter of malformed) {
      const raw = JSON.parse(JSON.stringify(baseSnapshot())) as Record<
        string,
        unknown
      >;
      (raw.transforms as Record<string, unknown>[])[0].emitter = emitter;
      const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
      expect(result).not.toBeNull();
      expect(result!.transforms[0].emitter).toBeUndefined();
    }
  });

  it("keeps fidelity at out-of-domain but finite numbers (no clamp — the domain lives in shapes.ts)", () => {
    const s = baseSnapshot();
    s.transforms[0] = {
      ...s.transforms[0],
      emitter: {
        parts: [
          {
            primitive: { kind: "sphere", radius: -2 },
            combine: "union",
            pose: { scale: -1 },
          },
        ],
      },
    };
    const result = decodeScene(encodeScene(s));
    const part = result!.transforms[0].emitter!.parts[0];
    expect((part.primitive as { radius: number }).radius).toBe(-2);
    expect(part.pose!.scale).toBe(-1);
  });
});
