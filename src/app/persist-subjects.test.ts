import { decodeScene, encodeScene } from "./persist";
import { fromSnapshot, toSnapshot } from "./scene-snapshot";
import type { SceneSnapshot } from "./scene-snapshot";
import { MAX_SCHEDULE_DEPTH } from "../chaos/chaos-game-prepare";
import { PEACE_SIGN_SHAPE } from "../shape/shapes";
import type { ShapeSpec } from "../shape/types";
import type { Vec3 } from "../shape/vec";
import { initialState } from "./state-initial";

import { decodePayload, baseSnapshot } from "./persist.fixture";

describe("decodeScene / encodeScene schedule (scheduled-hybrid block)", () => {
  function scheduled(): SceneSnapshot {
    return {
      ...baseSnapshot(),
      schedule: {
        transforms: [
          {
            id: 0,
            position: [-0.5, 0, 0],
            rotation: [0, 0, 0],
            scale: [0.5, 0.5, 0.5],
          },
          {
            id: 1,
            position: [0.5, 0.25, 0],
            rotation: [0, 0, 0.4],
            scale: [0.5, 0.5, 0.5],
            shear: [0.1, 0, 0],
            weight: 3,
          },
        ],
        depth: 3,
      },
    };
  }

  it("round-trips a live block both ways (affine fields, weight, shear, depth)", () => {
    const result = decodeScene(encodeScene(scheduled()));
    expect(result).not.toBeNull();
    const schedule = result!.schedule!;
    expect(schedule.depth).toBe(3);
    expect(schedule.transforms).toHaveLength(2);
    expect(schedule.transforms[0]).toEqual({
      id: 0,
      position: [-0.5, 0, 0],
      rotation: [0, 0, 0],
      scale: [0.5, 0.5, 0.5],
    });
    expect(schedule.transforms[1]).toEqual({
      id: 1,
      position: [0.5, 0.25, 0],
      rotation: [0, 0, 0.4],
      scale: [0.5, 0.5, 0.5],
      shear: [0.1, 0, 0],
      weight: 3,
    });
    // A second trip is a fixed point (round4 already applied).
    expect(encodeScene(result!)).toBe(encodeScene(scheduled()));
  });

  it("an unauthored scene's encoding is byte-identical to one predating the field", () => {
    const withoutKey = encodeScene(baseSnapshot());
    expect(encodeScene({ ...baseSnapshot(), schedule: undefined })).toBe(
      withoutKey,
    );
    // A dead block (depth 0) never reaches the wire either.
    expect(
      encodeScene({
        ...baseSnapshot(),
        schedule: { transforms: scheduled().schedule!.transforms, depth: 0 },
      }),
    ).toBe(withoutKey);
    // And a decoded unauthored scene carries no block.
    expect(decodeScene(withoutKey)!.schedule).toBeUndefined();
  });

  it("drops the WHOLE block (never the scene) on malformed input — no coercion anywhere", () => {
    const base = JSON.parse(
      Buffer.from(
        encodeScene(scheduled()).slice(3).replace(/-/g, "+").replace(/_/g, "/"),
        "base64",
      ).toString(),
    ) as Record<string, unknown>;
    const rehash = (payload: unknown): string =>
      "v1=" +
      Buffer.from(JSON.stringify(payload))
        .toString("base64")
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=/g, "");
    const withSchedule = (schedule: unknown): string =>
      rehash({ ...base, schedule });

    const good = base.schedule as {
      transforms: Record<string, unknown>[];
      depth: number;
    };

    // Malformed shapes: block dropped, scene survives.
    for (const bad of [
      "3-deep",
      [good],
      { ...good, depth: "3" },
      { ...good, depth: Number.NaN },
      { ...good, depth: 0 },
      { ...good, transforms: [] },
      { ...good, transforms: "sponge" },
      {
        ...good,
        transforms: [{ ...good.transforms[0], position: [1, 2] }],
      },
      {
        ...good,
        transforms: [{ ...good.transforms[0], weight: "3" }],
      },
      {
        ...good,
        transforms: [{ ...good.transforms[0], shear: [1, "0", 0] }],
      },
    ]) {
      const result = decodeScene(withSchedule(bad));
      expect(result).not.toBeNull();
      expect(result!.schedule).toBeUndefined();
    }
  });

  it("clamps depth into 1..MAX_SCHEDULE_DEPTH and weight into the main list's band; ignores non-affine fields", () => {
    const base = JSON.parse(
      Buffer.from(
        encodeScene(scheduled()).slice(3).replace(/-/g, "+").replace(/_/g, "/"),
        "base64",
      ).toString(),
    ) as Record<string, unknown>;
    const rehash = (payload: unknown): string =>
      "v1=" +
      Buffer.from(JSON.stringify(payload))
        .toString("base64")
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=/g, "");
    const good = base.schedule as {
      transforms: Record<string, unknown>[];
      depth: number;
    };

    const clamped = decodeScene(
      rehash({ ...base, schedule: { ...good, depth: 99 } }),
    )!.schedule!;
    expect(clamped.depth).toBe(MAX_SCHEDULE_DEPTH);
    expect(
      decodeScene(rehash({ ...base, schedule: { ...good, depth: 2.9 } }))!
        .schedule!.depth,
    ).toBe(2);

    const smuggled = decodeScene(
      rehash({
        ...base,
        schedule: {
          depth: 2,
          transforms: [
            {
              position: [0, 0, 0],
              rotation: [0, 0, 0],
              scale: [0.5, 0.5, 0.5],
              weight: 1e9,
              variations: [{ type: "julia", weight: 1 }],
              w: { position: 0.5 },
              chaos: [0, 1],
            },
          ],
        },
      }),
    )!.schedule!;
    // The affine-only leg REBUILDS entries: nothing but the admitted
    // fields survives, and the weight clamps like the main list's.
    expect(smuggled.transforms[0]).toEqual({
      id: 0,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [0.5, 0.5, 0.5],
      weight: 10000,
    });
  });
});

describe("condensationDepthBand codec", () => {
  it("round-trips a normalized inclusive band and keeps the classic range byte-identically absent", () => {
    const base = encodeScene(baseSnapshot());
    const encoded = encodeScene({
      ...baseSnapshot(),
      condensationDepthBand: { minDepth: 5.9, maxDepth: 2.2 },
    });
    expect(decodeScene(encoded)!.condensationDepthBand).toEqual({
      minDepth: 2,
      maxDepth: 5,
    });
    expect(
      encodeScene({
        ...baseSnapshot(),
        condensationDepthBand: { minDepth: 0 },
      }),
    ).toBe(base);
    expect(decodeScene(base)!.condensationDepthBand).toBeUndefined();
  });

  it("quietly drops malformed endpoint leaves without rejecting the scene", () => {
    const raw = JSON.parse(
      Buffer.from(
        encodeScene(baseSnapshot())
          .slice(3)
          .replace(/-/g, "+")
          .replace(/_/g, "/"),
        "base64",
      ).toString(),
    ) as Record<string, unknown>;
    raw.condensationDepthBand = { minDepth: "2", maxDepth: 5 };
    const encoded =
      "v1=" +
      Buffer.from(JSON.stringify(raw))
        .toString("base64")
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=/g, "");
    const decoded = decodeScene(encoded);
    expect(decoded).not.toBeNull();
    expect(decoded!.condensationDepthBand).toBeUndefined();
  });
});

describe("shapeTrap codec (the shape-trap color/geometry block)", () => {
  it("round-trips the composer's maximum eight analytic parts, poses, and flat boolean fold", () => {
    const shape: ShapeSpec = {
      parts: [
        {
          primitive: { kind: "sphere", radius: 0.75 },
          combine: "union",
          pose: { offset: [-1, 0, 0] },
        },
        {
          primitive: { kind: "box", half: [0.4, 0.5, 0.6] },
          combine: "intersect",
          pose: { rotate: [0, 0, 0.25] },
        },
        {
          primitive: { kind: "torus", major: 0.8, minor: 0.2 },
          combine: "union",
          pose: { scale: 1.2 },
        },
        {
          primitive: {
            kind: "capsule",
            a: [0, -0.5, 0],
            b: [0, 0.5, 0],
            radius: 0.15,
          },
          combine: "intersect",
          pose: { offset: [0.2, 0, 0], rotate: [0.1, 0.2, 0.3] },
        },
        {
          primitive: {
            kind: "gear",
            teeth: 8,
            radius: 0.7,
            tooth: [0.12, 0.1],
            hole: 0.2,
            halfHeight: 0.18,
          },
          combine: "union",
        },
        {
          primitive: { kind: "sphere", radius: 0.3 },
          combine: "intersect",
          pose: { offset: [0, 0.4, 0], scale: 0.8 },
        },
        {
          primitive: { kind: "box", half: [0.2, 0.25, 0.3] },
          combine: "union",
          pose: { offset: [0, 0, 0.5] },
        },
        {
          primitive: { kind: "torus", major: 0.4, minor: 0.1 },
          combine: "intersect",
          pose: { rotate: [0.5, 0, 0], scale: 0.6 },
        },
      ],
    };

    const encoded = encodeScene({
      ...baseSnapshot(),
      shapeTrap: { shape },
    });
    const wire = decodePayload(encoded).shapeTrap as Record<string, unknown>;

    expect(Array.isArray(wire.shape)).toBe(false);
    expect((wire.shape as ShapeSpec).parts).toHaveLength(8);
    expect(decodeScene(encoded)!.shapeTrap?.shape).toEqual(shape);
  });

  it("uses the shared compact shape tuple while keeping the trap's outer pose separate", () => {
    const shape: ShapeSpec = {
      parts: [
        {
          primitive: { kind: "box", half: [0.7, 0.5, 0.3] },
          combine: "union",
          pose: { offset: [0.1, 0.2, 0.3], scale: 0.8 },
        },
      ],
    };
    const encoded = encodeScene({
      ...baseSnapshot(),
      shapeTrap: { shape, position: [-0.25, 0, 0.5], scale: 1.5 },
    });
    const wire = decodePayload(encoded).shapeTrap as Record<string, unknown>;

    expect(wire.shape).toEqual([
      "b",
      0.7,
      0.5,
      0.3,
      { o: [0.1, 0.2, 0.3], s: 0.8 },
    ]);
    expect(wire.position).toEqual([-0.25, 0, 0.5]);
    expect(wire.scale).toBe(1.5);
    expect(decodeScene(encoded)!.shapeTrap).toEqual({
      shape,
      position: [-0.25, 0, 0.5],
      scale: 1.5,
    });
  });

  it("round-trips a known built-in mesh id through the shared shape codec", () => {
    const mesh: ShapeSpec = {
      parts: [
        {
          primitive: { kind: "mesh", meshId: "star-prism-v1" },
          combine: "union",
        },
      ],
    };
    const result = decodeScene(
      encodeScene({ ...baseSnapshot(), shapeTrap: { shape: mesh } }),
    );
    expect(result!.shapeTrap).toEqual({ shape: mesh });
  });

  it("round-trips a full block, round4'd, and drops nothing authored", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      shapeTrap: {
        shape: PEACE_SIGN_SHAPE,
        position: [0.31234567, -0.2, 0.5],
        rotation: [0.2, 0, 0.4],
        scale: 0.5,
        mode: "threshold",
        threshold: 0.3,
        fade: 0.05,
        geometry: true,
        geometryLevelMin: 7.9,
        geometryLevelMax: 2.1,
      },
    };
    const result = decodeScene(encodeScene(s));
    expect(result).not.toBeNull();
    expect(result!.shapeTrap).toBeDefined();
    expect(result!.shapeTrap!.position).toEqual([0.3123, -0.2, 0.5]);
    expect(result!.shapeTrap!.rotation).toEqual([0.2, 0, 0.4]);
    expect(result!.shapeTrap!.scale).toBe(0.5);
    expect(result!.shapeTrap!.mode).toBe("threshold");
    expect(result!.shapeTrap!.threshold).toBe(0.3);
    expect(result!.shapeTrap!.fade).toBe(0.05);
    expect(result!.shapeTrap!.geometry).toBe(true);
    expect(result!.shapeTrap!.geometryLevelMin).toBe(2);
    expect(result!.shapeTrap!.geometryLevelMax).toBe(7);
    // The shape survives through the emitter spec codec — one vocabulary,
    // one codec.
    expect(result!.shapeTrap!.shape.parts).toHaveLength(4);
    expect(result!.shapeTrap!.shape.parts[0].primitive.kind).toBe("torus");
  });

  it("writes nothing without a block — an unauthored scene stays byte-identical to one predating the field", () => {
    const plain = encodeScene(baseSnapshot());
    const payload = JSON.parse(
      Buffer.from(
        plain.slice("v1=".length).replace(/-/g, "+").replace(/_/g, "/"),
        "base64",
      ).toString("utf8"),
    ) as Record<string, unknown>;
    expect("shapeTrap" in payload).toBe(false);
    const decoded = decodeScene(plain);
    expect(decoded!.shapeTrap).toBeUndefined();
  });

  it("writes each optional field only when present — a shape-only block carries the shape alone", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      shapeTrap: { shape: PEACE_SIGN_SHAPE },
    };
    const decoded = decodeScene(encodeScene(s));
    expect(decoded!.shapeTrap).toBeDefined();
    expect(decoded!.shapeTrap!.position).toBeUndefined();
    expect(decoded!.shapeTrap!.rotation).toBeUndefined();
    expect(decoded!.shapeTrap!.scale).toBeUndefined();
    expect(decoded!.shapeTrap!.mode).toBeUndefined();
    expect(decoded!.shapeTrap!.threshold).toBeUndefined();
    expect(decoded!.shapeTrap!.fade).toBeUndefined();
    expect(decoded!.shapeTrap!.geometry).toBeUndefined();
    expect(decoded!.shapeTrap!.geometryLevelMin).toBeUndefined();
    expect(decoded!.shapeTrap!.geometryLevelMax).toBeUndefined();
    expect(Object.keys(decoded!.shapeTrap!)).toEqual(["shape"]);
  });

  it("keeps geometry-off wire output byte-identical and omits dormant level fields", () => {
    const plain = encodeScene({
      ...baseSnapshot(),
      shapeTrap: { shape: PEACE_SIGN_SHAPE, fade: 0.2 },
    });
    const explicitlyOff = encodeScene({
      ...baseSnapshot(),
      shapeTrap: {
        shape: PEACE_SIGN_SHAPE,
        fade: 0.2,
        geometry: false,
        geometryLevelMin: 9,
        geometryLevelMax: 3,
      },
    });
    expect(explicitlyOff).toBe(plain);
  });

  it("round-trips geometry with a canonical inclusive band and keeps all-level defaults absent", () => {
    const bounded = decodeScene(
      encodeScene({
        ...baseSnapshot(),
        shapeTrap: {
          shape: PEACE_SIGN_SHAPE,
          geometry: true,
          geometryLevelMin: 6.8,
          geometryLevelMax: 1.2,
        },
      }),
    )!.shapeTrap;
    expect(bounded).toMatchObject({
      geometry: true,
      geometryLevelMin: 1,
      geometryLevelMax: 6,
    });

    const allLevels = decodeScene(
      encodeScene({
        ...baseSnapshot(),
        shapeTrap: {
          shape: PEACE_SIGN_SHAPE,
          geometry: true,
          geometryLevelMin: -2,
          geometryLevelMax: Number.POSITIVE_INFINITY,
        },
      }),
    )!.shapeTrap;
    expect(allLevels?.geometry).toBe(true);
    expect(allLevels?.geometryLevelMin).toBeUndefined();
    expect(allLevels?.geometryLevelMax).toBeUndefined();
  });

  it("drops a malformed block WHOLE — never rejecting the scene, never salvaging leaves", () => {
    const mangle = (patch: object): SceneSnapshot | null => {
      const raw = JSON.parse(
        Buffer.from(
          encodeScene({
            ...baseSnapshot(),
            shapeTrap: { shape: PEACE_SIGN_SHAPE, scale: 0.5 },
          })
            .slice("v1=".length)
            .replace(/-/g, "+")
            .replace(/_/g, "/"),
          "base64",
        ).toString("utf8"),
      ) as Record<string, unknown>;
      raw.shapeTrap = { ...(raw.shapeTrap as object), ...patch };
      const b64 = Buffer.from(JSON.stringify(raw), "utf8")
        .toString("base64")
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");
      return decodeScene(`v1=${b64}`);
    };
    // A numeric-string scale (no coercion), an unknown mode, a non-Vec3
    // position, a corrupt shape: each drops the ENTIRE block and keeps the
    // scene.
    for (const patch of [
      { scale: "2" },
      { mode: "nearest" },
      { position: [1, 2] },
      { shape: { parts: "x" } },
      { shape: ["s", 1, { r: [0, 1] }] },
      { geometry: 1 },
      { geometryLevelMin: "2" },
      { geometryLevelMax: Number.POSITIVE_INFINITY },
    ]) {
      const decoded = mangle(patch);
      expect(decoded).not.toBeNull();
      expect(decoded!.shapeTrap).toBeUndefined();
    }
  });

  it("fromSnapshot clears a base session's block when the snapshot has none (the schedule's explicit-read rule)", () => {
    const withTrap = fromSnapshot(
      { ...baseSnapshot(), shapeTrap: { shape: PEACE_SIGN_SHAPE } },
      initialState(false),
    );
    expect(withTrap.shapeTrap).toBeDefined();
    const cleared = fromSnapshot(baseSnapshot(), withTrap);
    expect(cleared.shapeTrap).toBeUndefined();
  });
});

describe("tiling codec (the space-tiling block)", () => {
  it("round-trips a group + clip block through the shared shape codec", () => {
    const clip: ShapeSpec = {
      parts: [
        {
          primitive: { kind: "box", half: [0.7, 0.5, 0.3] },
          combine: "union",
          pose: { offset: [0.1, 0.2, 0.3], scale: 0.8 },
        },
      ],
    };
    const result = decodeScene(
      encodeScene({ ...baseSnapshot(), tiling: { group: "b3", clip } }),
    );
    expect(result).not.toBeNull();
    expect(result!.tiling).toEqual({ group: "b3", clip });
  });

  it("round-trips a multi-part clip through the same object wire the trap's shape uses", () => {
    const clip: ShapeSpec = {
      parts: [
        {
          primitive: { kind: "sphere", radius: 0.75 },
          combine: "union",
          pose: { offset: [-1, 0, 0] },
        },
        {
          primitive: { kind: "box", half: [0.4, 0.5, 0.6] },
          combine: "intersect",
          pose: { rotate: [0, 0, 0.25] },
        },
      ],
    };
    const result = decodeScene(
      encodeScene({ ...baseSnapshot(), tiling: { group: "f4", clip } }),
    );
    expect(result!.tiling).toEqual({ group: "f4", clip });
  });

  it("round-trips the lattice arm with required cellScale and the shared clip codec", () => {
    const clip: ShapeSpec = {
      parts: [
        {
          primitive: { kind: "sphere", radius: 0.75 },
          combine: "union",
          pose: { offset: [0.2, 0, -0.1] },
        },
      ],
    };
    for (const cellScale of [1, 1.375, 8, Number.MAX_VALUE]) {
      const tiling = { kind: "lattice" as const, cellScale, clip };
      expect(
        decodeScene(encodeScene({ ...baseSnapshot(), tiling }))!.tiling,
      ).toEqual(tiling);
    }
  });

  it("writes the lattice discriminator and explicit scale only — no default or provisional range", () => {
    const wire = decodePayload(
      encodeScene({
        ...baseSnapshot(),
        tiling: { kind: "lattice", cellScale: 12.5 },
      }),
    ).tiling as Record<string, unknown>;
    expect(wire).toEqual({ kind: "lattice", cellScale: 12.5 });
    expect(Object.keys(wire).sort()).toEqual(["cellScale", "kind"]);
  });

  it("writes nothing without a block — an unauthored scene stays byte-identical to one predating the field", () => {
    const plain = encodeScene(baseSnapshot());
    const payload = decodePayload(plain);
    expect("tiling" in payload).toBe(false);
    const decoded = decodeScene(plain);
    expect(decoded!.tiling).toBeUndefined();
  });

  it("writes a group-only block carrying the group alone", () => {
    const decoded = decodeScene(
      encodeScene({ ...baseSnapshot(), tiling: { group: "a4" } }),
    );
    expect(decoded!.tiling).toEqual({ group: "a4" });
    expect(decoded!.tiling!.clip).toBeUndefined();
    const wire = decodePayload(
      encodeScene({ ...baseSnapshot(), tiling: { group: "a4" } }),
    ).tiling as Record<string, unknown>;
    expect(Object.keys(wire).sort()).toEqual(["group"]);
  });

  it("drops a malformed block WHOLE — never rejecting the scene, never salvaging leaves", () => {
    const mangle = (patch: unknown): SceneSnapshot | null => {
      const raw = JSON.parse(
        Buffer.from(
          encodeScene({
            ...baseSnapshot(),
            tiling: { group: "a3", clip: PEACE_SIGN_SHAPE },
          })
            .slice("v1=".length)
            .replace(/-/g, "+")
            .replace(/_/g, "/"),
          "base64",
        ).toString("utf8"),
      ) as Record<string, unknown>;
      raw.tiling = patch;
      const b64 = Buffer.from(JSON.stringify(raw), "utf8")
        .toString("base64")
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");
      return decodeScene(`v1=${b64}`);
    };
    // An unknown group, a non-string group, a missing group, a garbage
    // block, and each way a clip can be malformed: each drops the ENTIRE
    // block and keeps the scene — the group decodes by exact string match
    // only, the clip through the shape decoder's own strictness.
    for (const patch of [
      { group: "g3" },
      { group: 3 },
      {},
      "garbage",
      [1, 2, 3],
      { group: "a3", clip: { parts: "x" } },
      { group: "a3", clip: ["s", "1"] },
      { group: "a3", clip: { parts: [{ primitive: { kind: "wobble" } }] } },
      { kind: "translation", cellScale: 2 },
      { kind: "lattice" },
      { kind: "lattice", cellScale: "2" },
      { kind: "lattice", cellScale: null },
      { kind: "lattice", cellScale: 0.999 },
      { kind: "lattice", cellScale: Infinity },
      { kind: "lattice", cellScale: NaN },
      { kind: "lattice", cellScale: 2, group: "a3" },
      { group: "a3", cellScale: 2 },
      { kind: "lattice", cellScale: 2, clip: { parts: "x" } },
    ]) {
      const decoded = mangle(patch);
      expect(decoded).not.toBeNull();
      expect(decoded!.tiling).toBeUndefined();
    }
  });

  it("fromSnapshot clears a base session's block when the snapshot has none (the schedule's explicit-read rule)", () => {
    const withTiling = fromSnapshot(
      { ...baseSnapshot(), tiling: { group: "h3" } },
      initialState(false),
    );
    expect(withTiling.tiling).toEqual({ group: "h3" });
    const cleared = fromSnapshot(baseSnapshot(), withTiling);
    expect(cleared.tiling).toBeUndefined();
    // A cleared block encodes byte-identically to an untiled scene — the
    // wire never carries the field once the reducer removed it.
    expect(encodeScene(toSnapshot(cleared))).toBe(encodeScene(baseSnapshot()));
  });
});

describe("sphere-inversion codec (the scene's sphere-inversion block)", () => {
  it("encodes a scene without the block byte-identically to one predating the field", () => {
    const s = baseSnapshot();
    const withUndefined = { ...s, sphereInversion: undefined };
    expect(encodeScene(withUndefined)).toBe(encodeScene(s));
    expect(decodeScene(encodeScene(s))!.sphereInversion).toBeUndefined();
  });

  it("round-trips an eligible block without rounding its lengths", () => {
    const block = {
      arrangement: "cell600",
      radiusFraction: 0.98765432,
      seed: { kind: "cutShell", size: 0.9, thickness: 0.04 },
      depth: 5,
    };
    expect(
      decodeScene(encodeScene({ ...baseSnapshot(), sphereInversion: block }))!
        .sphereInversion,
    ).toEqual(block);
  });

  it("preserves a refused block verbatim through decode then encode: unknown arrangement, out-of-domain value and a future field", () => {
    const block = {
      arrangement: "dodeca20",
      depth: 99,
      radiusFraction: "0.9",
      seed: { kind: "torus", size: -1, future: [1, { nested: null }] },
      generators: [{ center: [1, 0, 0], radius: 0.4 }],
    } as unknown as SceneSnapshot["sphereInversion"];
    const hash = encodeScene({ ...baseSnapshot(), sphereInversion: block });
    const decoded = decodeScene(hash)!;
    expect(decoded.sphereInversion).toEqual(block);
    expect(encodeScene(decoded)).toBe(hash);
  });

  it("keeps the authored key order, so a re-encoded hash is byte-identical", () => {
    const hash = encodeScene({
      ...baseSnapshot(),
      sphereInversion: { depth: 5, seed: { size: 0.2 }, arrangement: "oct6" },
    });
    expect(encodeScene(decodeScene(hash)!)).toBe(hash);
    expect(Object.keys(decodeScene(hash)!.sphereInversion!)).toEqual([
      "depth",
      "seed",
      "arrangement",
    ]);
  });

  it("drops a value that cannot be a block (array, scalar, null) to absent without rejecting the scene", () => {
    for (const raw of [[1, 2], 5, "oct6", null]) {
      const body = encodeScene(baseSnapshot())
        .slice(3)
        .replace(/-/g, "+")
        .replace(/_/g, "/");
      const json = JSON.parse(
        atob(body + "=".repeat((4 - (body.length % 4)) % 4)),
      ) as Record<string, unknown>;
      json.sphereInversion = raw;
      const hash =
        "v1=" +
        btoa(JSON.stringify(json))
          .replace(/\+/g, "-")
          .replace(/\//g, "_")
          .replace(/=+$/, "");
      const decoded = decodeScene(hash);
      expect(decoded).not.toBeNull();
      expect(decoded!.sphereInversion).toBeUndefined();
    }
  });

  it("carries the block through toSnapshot and fromSnapshot, and a block-less snapshot clears a base session's block", () => {
    const block = { arrangement: "tess16", seed: { kind: "shell" } };
    const state = fromSnapshot(
      { ...baseSnapshot(), sphereInversion: block },
      initialState(true),
    );
    expect(state.sphereInversion).toEqual(block);
    expect(toSnapshot(state).sphereInversion).toEqual(block);
    const cleared = fromSnapshot(baseSnapshot(), state);
    expect(cleared.sphereInversion).toBeUndefined();
  });
});

describe("chain-twist codec (the escape chain's twist block)", () => {
  it("encodes a scene without the block byte-identically to one predating the field", () => {
    const s = baseSnapshot();
    const withUndefined = { ...s, chainTwist: undefined };
    expect(encodeScene(withUndefined)).toBe(encodeScene(s));
    expect(decodeScene(encodeScene(s))!.chainTwist).toBeUndefined();
  });

  it("round-trips a live block verbatim, w extension included", () => {
    const block = {
      rotation: [0.1, -0.9272952180016122, 0.3] as Vec3,
      offset: [0.4, 0.5, 0.6] as Vec3,
      w: { rotation: { yw: 0.7 }, offset: -0.25 },
    };
    const hash = encodeScene({ ...baseSnapshot(), chainTwist: block });
    expect(decodeScene(hash)!.chainTwist).toEqual(block);
    expect(encodeScene(decodeScene(hash)!)).toBe(hash);
  });

  it("preserves a refused block verbatim through decode then encode (unknown key, non-finite, future field)", () => {
    const block = {
      rotation: [0.1, "nope", 0.3],
      bogus: 1,
      w: { future: [1, { nested: null }] },
    } as unknown as SceneSnapshot["chainTwist"];
    const hash = encodeScene({ ...baseSnapshot(), chainTwist: block });
    const decoded = decodeScene(hash)!;
    expect(decoded.chainTwist).toEqual(block);
    expect(encodeScene(decoded)).toBe(hash);
  });

  it("drops a value that cannot be a block (array, scalar, null) to absent without rejecting the scene", () => {
    for (const raw of [[1, 2], 5, "twist", null]) {
      const body = encodeScene(baseSnapshot())
        .slice(3)
        .replace(/-/g, "+")
        .replace(/_/g, "/");
      const json = JSON.parse(
        atob(body + "=".repeat((4 - (body.length % 4)) % 4)),
      ) as Record<string, unknown>;
      json.chainTwist = raw;
      const hash =
        "v1=" +
        btoa(JSON.stringify(json))
          .replace(/\+/g, "-")
          .replace(/\//g, "_")
          .replace(/=+$/, "");
      const decoded = decodeScene(hash);
      expect(decoded, JSON.stringify(raw)).not.toBeNull();
      expect(decoded!.chainTwist).toBeUndefined();
    }
  });

  it("clears the block when restoring a legacy snapshot without one", () => {
    const base = initialState(true);
    const withBlock = fromSnapshot(
      {
        ...baseSnapshot(),
        chainTwist: { rotation: [0.3, 0, 0] as Vec3 },
      },
      base,
    );
    expect(withBlock.chainTwist).toEqual({ rotation: [0.3, 0, 0] });
    const cleared = fromSnapshot(baseSnapshot(), base);
    expect(cleared.chainTwist).toBeUndefined();
    expect(encodeScene(toSnapshot(cleared))).toBe(encodeScene(baseSnapshot()));
  });
});

describe("menger-twist codec (the carve family's block)", () => {
  it("encodes a scene without the block byte-identically to one predating the field", () => {
    const s = baseSnapshot();
    const withUndefined = { ...s, mengerTwist: undefined };
    expect(encodeScene(withUndefined)).toBe(encodeScene(s));
    expect(decodeScene(encodeScene(s))!.mengerTwist).toBeUndefined();
  });

  it("round-trips a live block verbatim, w extension included", () => {
    const block = {
      levels: 6,
      rotation: [0.1, -0.9272952180016122, 0.3] as Vec3,
      offset: [0.4, 0.5, 0.6] as Vec3,
      w: { rotation: { yw: 0.7 }, offset: -0.25 },
    };
    const hash = encodeScene({ ...baseSnapshot(), mengerTwist: block });
    expect(decodeScene(hash)!.mengerTwist).toEqual(block);
    expect(encodeScene(decodeScene(hash)!)).toBe(hash);
  });

  it("preserves a refused block verbatim through decode then encode (unknown key, bad level, future field)", () => {
    const block = {
      levels: 99,
      rotation: [0.1, "nope", 0.3],
      bogus: 1,
      w: { future: [1, { nested: null }] },
    } as unknown as SceneSnapshot["mengerTwist"];
    const hash = encodeScene({ ...baseSnapshot(), mengerTwist: block });
    const decoded = decodeScene(hash)!;
    expect(decoded.mengerTwist).toEqual(block);
    expect(encodeScene(decoded)).toBe(hash);
  });

  it("drops a value that cannot be a block (array, scalar, null) to absent without rejecting the scene", () => {
    for (const raw of [[1, 2], 5, "carve", null]) {
      const body = encodeScene(baseSnapshot())
        .slice(3)
        .replace(/-/g, "+")
        .replace(/_/g, "/");
      const json = JSON.parse(
        atob(body + "=".repeat((4 - (body.length % 4)) % 4)),
      ) as Record<string, unknown>;
      json.mengerTwist = raw;
      const hash =
        "v1=" +
        btoa(JSON.stringify(json))
          .replace(/\+/g, "-")
          .replace(/\//g, "_")
          .replace(/=+$/, "");
      const decoded = decodeScene(hash);
      expect(decoded, JSON.stringify(raw)).not.toBeNull();
      expect(decoded!.mengerTwist).toBeUndefined();
    }
  });

  it("clears the block when restoring a legacy snapshot without one", () => {
    const base = initialState(true);
    const withBlock = fromSnapshot(
      {
        ...baseSnapshot(),
        mengerTwist: { levels: 4, rotation: [0.3, 0, 0] as Vec3 },
      },
      base,
    );
    expect(withBlock.mengerTwist).toEqual({ levels: 4, rotation: [0.3, 0, 0] });
    const cleared = fromSnapshot(baseSnapshot(), base);
    expect(cleared.mengerTwist).toBeUndefined();
    expect(encodeScene(toSnapshot(cleared))).toBe(encodeScene(baseSnapshot()));
  });
});

describe("sphairahedron codec (the sphairahedron family's block)", () => {
  it("encodes a scene without the block byte-identically to one predating the field", () => {
    const s = baseSnapshot();
    const withUndefined = { ...s, sphairahedron: undefined };
    expect(encodeScene(withUndefined)).toBe(encodeScene(s));
    expect(decodeScene(encodeScene(s))!.sphairahedron).toBeUndefined();
  });

  it("round-trips a live block verbatim, the inversion sphere included", () => {
    const block = {
      family: "cube1",
      za: 0.5,
      zb: 1.0,
      inversion: { cx: 0.1, cy: 0.2, cz: -0.3, r: 0.7 },
    };
    const hash = encodeScene({ ...baseSnapshot(), sphairahedron: block });
    const decoded = decodeScene(hash)!;
    expect(decoded.sphairahedron).toEqual(block);
    expect(encodeScene(decoded)).toBe(hash);
  });

  it("round-trips the per-face finishes verbatim (null entries included)", () => {
    const block = {
      family: "cube1",
      za: 0.5,
      zb: 1.0,
      finishes: [{ metalness: 1 }, null, { specular: 0.9 }],
    };
    const hash = encodeScene({ ...baseSnapshot(), sphairahedron: block });
    const decoded = decodeScene(hash)!;
    expect(decoded.sphairahedron).toEqual(block);
    expect(encodeScene(decoded)).toBe(hash);
  });

  it("preserves a refused block verbatim through decode then encode (unknown family, unknown key, future field)", () => {
    const block = {
      family: "cube99",
      za: -1,
      bogus: 1,
      inversion: { future: [1, { nested: null }] },
    } as unknown as SceneSnapshot["sphairahedron"];
    const hash = encodeScene({ ...baseSnapshot(), sphairahedron: block });
    const decoded = decodeScene(hash)!;
    expect(decoded.sphairahedron).toEqual(block);
    expect(encodeScene(decoded)).toBe(hash);
  });

  it("drops a value that cannot be a block (array, scalar, null) to absent without rejecting the scene", () => {
    for (const raw of [[1, 2], 5, "sphere", null]) {
      const body = encodeScene(baseSnapshot())
        .slice(3)
        .replace(/-/g, "+")
        .replace(/_/g, "/");
      const json = JSON.parse(
        atob(body + "=".repeat((4 - (body.length % 4)) % 4)),
      ) as Record<string, unknown>;
      json.sphairahedron = raw;
      const hash =
        "v1=" +
        btoa(JSON.stringify(json))
          .replace(/\+/g, "-")
          .replace(/\//g, "_")
          .replace(/=+$/, "");
      const decoded = decodeScene(hash);
      expect(decoded, JSON.stringify(raw)).not.toBeNull();
      expect(decoded!.sphairahedron).toBeUndefined();
    }
  });

  it("clears the block when restoring a legacy snapshot without one", () => {
    const base = initialState(true);
    const withBlock = fromSnapshot(
      {
        ...baseSnapshot(),
        sphairahedron: { family: "tetra333" },
      },
      base,
    );
    expect(withBlock.sphairahedron).toEqual({ family: "tetra333" });
    const cleared = fromSnapshot(baseSnapshot(), base);
    expect(cleared.sphairahedron).toBeUndefined();
    expect(encodeScene(toSnapshot(cleared))).toBe(encodeScene(baseSnapshot()));
  });
});
