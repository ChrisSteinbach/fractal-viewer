import { decodeScene, encodeScene } from "./persist";
import { fromSnapshot } from "./scene-snapshot";
import type { SceneSnapshot } from "./scene-snapshot";
import { PRESET_VIEWS } from "../examples/presets-tables";
import { presetFourDPose } from "./preset-view";
import { MAX_PHI, MAX_RADIUS, MIN_PHI, MIN_RADIUS } from "../view/orbit";
import type { CameraPose } from "../view/orbit";
import { initialState } from "./state-initial";

import { b64url, decodePayload, baseSnapshot } from "./persist.fixture";

// ---------------------------------------------------------------------------
// Camera pose — the optional orbit-camera view a saved/shared/
// collection document was framed with. Deliberately absent from undo-history
// snapshots (see SceneSnapshot.camera's doc), so `fromSnapshot` must strip it
// rather than let it leak into AppState. Its decode policy is even more
// lenient than customPalette's: a malformed camera drops ONLY the camera —
// never the whole scene — because an optional view must never cost the user
// their scene.
// ---------------------------------------------------------------------------

describe("decodeScene camera", () => {
  it("restores a camera pose exactly, so a link carrying one is a fixed point", () => {
    // Rounding here was worth ~4e-11 on an authored lens and 5e-5 without
    // one, and both moved the f32 view matrix a reloaded frame is traced
    // with: a menu-loaded 4D preset and its own link rendered different
    // pixels from the same document.
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      camera: {
        target: [1.234567890123, -2, 0.5],
        radius: 6.246190123456,
        theta: 0.306710123456,
        phi: 1.055990123456,
      },
    };
    const encoded = encodeScene(s);

    const result = decodeScene(encoded)!;

    expect(result.camera).toEqual(s.camera);
    expect(encodeScene(result)).toBe(encoded);
  });

  it("still decodes a link whose camera was written at 4 decimals", () => {
    const raw = {
      ...baseSnapshot(),
      camera: {
        target: [1.2346, -2, 0.5],
        radius: 6.2462,
        theta: 0.3067,
        phi: 1.056,
      },
    };

    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));

    expect(result!.camera!.target).toEqual([1.2346, -2, 0.5]);
    expect(result!.camera!.radius).toBe(6.2462);
    expect(result!.camera!.theta).toBe(0.3067);
    expect(result!.camera!.phi).toBe(1.056);
  });

  it("round-trips continuous zoom with high-precision focus coordinates", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      camera: {
        target: [1.23456789012, -0.00001234567, 0.5],
        radius: 1,
        theta: 0.30671012345,
        phi: 1.05599012345,
        fov: 0.02345678901,
        infiniteZoom: true,
      },
    };
    const result = decodeScene(encodeScene(s));

    // Exactly, not to ten decimals: the wire carries the authored digits.
    expect(result!.camera!.target).toEqual([
      1.23456789012, -0.00001234567, 0.5,
    ]);
    expect(result!.camera!.theta).toBe(0.30671012345);
    expect(result!.camera!.phi).toBe(1.05599012345);
    expect(result!.camera!.fov).toBe(0.02345678901);
    expect(result!.camera!.infiniteZoom).toBe(true);
  });

  it("infers continuous mode for a deep-FOV camera and rejects malformed fields without rejecting the scene", () => {
    const deepRaw = {
      ...baseSnapshot(),
      camera: {
        target: [1, 2, 3],
        radius: 1,
        theta: 0.5,
        phi: 1,
        fov: 0.01,
      },
    };
    expect(
      decodeScene("v1=" + b64url(JSON.stringify(deepRaw)))!.camera
        ?.infiniteZoom,
    ).toBe(true);

    const malformed = {
      ...deepRaw,
      camera: { ...deepRaw.camera, infiniteZoom: "yes" },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(malformed)));
    expect(result).not.toBeNull();
    expect(result!.camera).toBeUndefined();
  });

  it("round-trips a rolled camera exactly", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      camera: {
        target: [0.3, -0.1, 0],
        radius: 2.5,
        theta: Math.PI,
        phi: Math.PI / 2,
        roll: -2.443460952792061,
      },
    };
    const encoded = encodeScene(s);
    const result = decodeScene(encoded)!;
    expect(result.camera).toEqual(s.camera);
    expect(encodeScene(result)).toBe(encoded);
  });

  it("writes no roll for an upright camera, so pre-roll documents keep their bytes", () => {
    const camera: CameraPose = {
      target: [0, 0, 0],
      radius: 4,
      theta: 0.2,
      phi: 1.1,
    };
    const upright = decodePayload(
      encodeScene({ ...baseSnapshot(), camera: { ...camera, roll: 0 } }),
    ) as { camera: Record<string, unknown> };
    expect("roll" in upright.camera).toBe(false);
    const full = decodePayload(
      encodeScene({
        ...baseSnapshot(),
        camera: { ...camera, roll: 2 * Math.PI },
      }),
    ) as { camera: Record<string, unknown> };
    expect("roll" in full.camera).toBe(false);
  });

  it("drops only the camera for a malformed roll", () => {
    const raw = {
      ...baseSnapshot(),
      camera: { target: [0, 0, 0], radius: 4, theta: 0, phi: 1, roll: "1" },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.camera).toBeUndefined();
  });

  it("omits camera from the encoded payload and decodes back to undefined when the snapshot has none", () => {
    const payload = decodePayload(encodeScene(baseSnapshot()));
    expect("camera" in payload).toBe(false);
    expect(decodeScene(encodeScene(baseSnapshot()))!.camera).toBeUndefined();
  });

  it("keeps decoding a scene with no camera field at all as a valid, non-null scene", () => {
    // A hand-built payload with no `camera` key at all.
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
    expect(result!.camera).toBeUndefined();
  });

  it("drops the camera when the field is not an object", () => {
    const raw = { ...baseSnapshot(), camera: 5 };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.camera).toBeUndefined();
  });

  it("drops the camera when target does not have exactly 3 components", () => {
    const raw = {
      ...baseSnapshot(),
      camera: { target: [1, 2], radius: 5, theta: 0.5, phi: 1 },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.camera).toBeUndefined();
  });

  it("drops the camera when a target component is non-finite", () => {
    const raw = {
      ...baseSnapshot(),
      camera: { target: [0, NaN, 0], radius: 5, theta: 0.5, phi: 1 },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.camera).toBeUndefined();
  });

  it("drops the camera when radius is a numeric string instead of a number", () => {
    // Unlike most other fields in this file, camera does NOT coerce with
    // Number(x) — a string like "7" must not sneak past as a valid radius.
    const raw = {
      ...baseSnapshot(),
      camera: { target: [1, 2, 3], radius: "7", theta: 0.5, phi: 1 },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.camera).toBeUndefined();
  });

  it("drops the camera when phi is infinite", () => {
    const raw = {
      ...baseSnapshot(),
      camera: { target: [1, 2, 3], radius: 5, theta: 0.5, phi: Infinity },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.camera).toBeUndefined();
  });

  it("drops the camera when a target component exceeds the sanity bound", () => {
    const raw = {
      ...baseSnapshot(),
      camera: { target: [2000, 0, 0], radius: 5, theta: 0.5, phi: 1 },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.camera).toBeUndefined();
  });

  it("clamps radius below the minimum up to MIN_RADIUS", () => {
    const raw = {
      ...baseSnapshot(),
      camera: { target: [1, 2, 3], radius: 0.5, theta: 0.5, phi: 1 },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.camera!.radius).toBe(MIN_RADIUS);
  });

  it("clamps radius above the maximum down to MAX_RADIUS", () => {
    const raw = {
      ...baseSnapshot(),
      camera: { target: [1, 2, 3], radius: 500, theta: 0.5, phi: 1 },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.camera!.radius).toBe(MAX_RADIUS);
  });

  it("clamps phi below the minimum up to MIN_PHI", () => {
    const raw = {
      ...baseSnapshot(),
      camera: { target: [1, 2, 3], radius: 5, theta: 0.5, phi: -1 },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.camera!.phi).toBe(MIN_PHI);
  });

  it("clamps phi above the maximum down to MAX_PHI", () => {
    const raw = {
      ...baseSnapshot(),
      camera: { target: [1, 2, 3], radius: 5, theta: 0.5, phi: 9 },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.camera!.phi).toBe(MAX_PHI);
  });
});

describe("fromSnapshot camera", () => {
  it("does not leak a camera key into the returned AppState", () => {
    const snapshot: SceneSnapshot = {
      ...baseSnapshot(),
      camera: { target: [1, 2, 3], radius: 5, theta: 0.5, phi: 1 },
    };
    const result = fromSnapshot(snapshot, initialState(true));
    expect("camera" in result).toBe(false);
  });

  it("preserves session and local UI fields while restoring the authored snapshot", () => {
    const base = {
      ...initialState(true),
      renderMode: "solid" as const,
      autoUpdate: false,
      morphDetail: "full" as const,
      adaptiveResolution: false,
      exportScale: 4 as const,
      selectedTransform: 2,
      panelOpen: true,
    };

    const result = fromSnapshot(baseSnapshot(), base);

    expect(result.renderMode).toBe("solid");
    expect(result.autoUpdate).toBe(false);
    expect(result.morphDetail).toBe("full");
    expect(result.adaptiveResolution).toBe(false);
    expect(result.exportScale).toBe(4);
    expect(result.selectedTransform).toBe(2);
    expect(result.panelOpen).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 4D view pose — the optional tumble rotor + soft w-slice window a
// saved/shared/collection document was framed with (see SceneSnapshot.fourD's
// doc): the 4D sibling of the camera-pose block above. Same quiet-fallback
// decode policy as camera: anything malformed drops ONLY the pose, never the
// whole scene, and the numeric fields don't coerce from strings either. The
// rotor pair goes one step further than camera's plain clamp — a valid but
// non-unit pair is renormalized (rotor4.ts's normalizeRotorPair), so the
// decoded pair is always directly usable as a view rotation.
// ---------------------------------------------------------------------------

describe("decodeScene fourD", () => {
  it("round-trips a 4D view pose, keeping the rotor unit-length and near the original components", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      fourD: {
        pair: {
          p: [0.9689, 0.2474, 0, 0],
          q: [0.9689, 0, 0, 0.2474],
        },
        sliceOn: true,
        sliceCenter: 0.35,
        sliceThickness: 0,
        sliceRelColor: true,
      },
    };
    const result = decodeScene(encodeScene(s));

    expect(result!.fourD).not.toBeUndefined();
    expect(result!.fourD!.sliceOn).toBe(true);
    expect(result!.fourD!.sliceCenter).toBeCloseTo(0.35, 4);
    expect(result!.fourD!.sliceRelColor).toBe(true);

    const { p, q } = result!.fourD!.pair;
    expect(Math.hypot(...p)).toBeCloseTo(1, 6);
    expect(Math.hypot(...q)).toBeCloseTo(1, 6);
    expect(p[0]).toBeCloseTo(0.9689, 3);
    expect(p[1]).toBeCloseTo(0.2474, 3);
    expect(p[2]).toBeCloseTo(0, 3);
    expect(p[3]).toBeCloseTo(0, 3);
    expect(q[0]).toBeCloseTo(0.9689, 3);
    expect(q[1]).toBeCloseTo(0, 3);
    expect(q[2]).toBeCloseTo(0, 3);
    expect(q[3]).toBeCloseTo(0.2474, 3);
  });

  it.each(["inversionVault4", "inversionMedallions4"] as const)(
    "restores %s's authored 4D pose exactly, so its share link is a fixed point",
    (preset) => {
      // The pose the preset lands with: an irrational rotor and a slice
      // normalized against an asymmetric cloud's bounds. 4-decimal rounding
      // moved its rotor matrix by ~8e-5 and its world w0 by ~6e-5.
      const fourD = presetFourDPose(
        PRESET_VIEWS[preset]!.fourD!,
        {
          minX: -1.23,
          maxX: 1.17,
          minY: -1.09,
          maxY: 1.31,
          minZ: -0.97,
          maxZ: 1.02,
          minW: -0.88,
          maxW: 0.93,
        },
        [0, 0, 0, 0],
      );
      const encoded = encodeScene({ ...baseSnapshot(), fourD });

      const decoded = decodeScene(encoded)!;

      expect(decoded.fourD).toEqual(fourD);
      expect(encodeScene(decoded)).toBe(encoded);
    },
  );

  it("still decodes a link whose rotor was written at 4 decimals, renormalizing each half", () => {
    const raw = {
      ...baseSnapshot(),
      fourD: {
        p: [0.9689, 0.2474, 0, 0],
        q: [0.9689, 0, 0, 0.2474],
        sliceOn: true,
        sliceCenter: 0.0823,
        sliceThickness: 0,
        sliceRelColor: false,
      },
    };

    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));

    const pose = result!.fourD!;
    const norm = Math.hypot(0.9689, 0.2474);
    expect(pose.pair.p).toEqual([0.9689 / norm, 0.2474 / norm, 0, 0]);
    expect(pose.pair.q).toEqual([0.9689 / norm, 0, 0, 0.2474 / norm]);
    expect(pose.sliceCenter).toBe(0.0823);
  });

  it("omits fourD from the encoded payload and decodes back to undefined when the snapshot has none", () => {
    const payload = decodePayload(encodeScene(baseSnapshot()));
    expect("fourD" in payload).toBe(false);
    expect(decodeScene(encodeScene(baseSnapshot()))!.fourD).toBeUndefined();
  });

  it("encodes byte-identically whether fourD is left absent or explicitly set to undefined", () => {
    const without = baseSnapshot();
    expect(encodeScene(without)).toBe(
      encodeScene({ ...without, fourD: undefined }),
    );
  });

  it("keeps decoding a scene with no fourD field at all as a valid, non-null scene", () => {
    // A hand-built payload with no `fourD` key at all.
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
    expect(result!.fourD).toBeUndefined();
  });

  it("drops the pose when fourD is not an object", () => {
    const raw = { ...baseSnapshot(), fourD: "tumbling" };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.fourD).toBeUndefined();
    // The rest of the scene survives — this is a quiet fallback, not a
    // whole-scene rejection.
    expect(result!.transforms).toHaveLength(1);
  });

  it("drops the pose when fourD is null", () => {
    const raw = { ...baseSnapshot(), fourD: null };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.fourD).toBeUndefined();
  });

  it("drops the pose when p is a string instead of an array", () => {
    const raw = {
      ...baseSnapshot(),
      fourD: {
        p: "not-an-array",
        q: [1, 0, 0, 0],
        sliceOn: false,
        sliceCenter: 0,
        sliceRelColor: false,
      },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.fourD).toBeUndefined();
  });

  it("drops the pose when p has fewer than 4 components", () => {
    const raw = {
      ...baseSnapshot(),
      fourD: {
        p: [1, 0, 0],
        q: [1, 0, 0, 0],
        sliceOn: false,
        sliceCenter: 0,
        sliceRelColor: false,
      },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.fourD).toBeUndefined();
  });

  it("drops the pose when p contains a string entry instead of a number", () => {
    const raw = {
      ...baseSnapshot(),
      fourD: {
        p: ["1", 0, 0, 0],
        q: [1, 0, 0, 0],
        sliceOn: false,
        sliceCenter: 0,
        sliceRelColor: false,
      },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.fourD).toBeUndefined();
  });

  it("drops the pose when p contains a non-finite entry (NaN serializes to null)", () => {
    const raw = {
      ...baseSnapshot(),
      fourD: {
        p: [NaN, 0, 0, 0],
        q: [1, 0, 0, 0],
        sliceOn: false,
        sliceCenter: 0,
        sliceRelColor: false,
      },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.fourD).toBeUndefined();
  });

  it("drops the pose when a rotor half is all-zero (norm below the normalizable threshold)", () => {
    const raw = {
      ...baseSnapshot(),
      fourD: {
        p: [0, 0, 0, 0],
        q: [1, 0, 0, 0],
        sliceOn: false,
        sliceCenter: 0,
        sliceRelColor: false,
      },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.fourD).toBeUndefined();
  });

  it("drops the pose when sliceCenter is a numeric string instead of a number", () => {
    // Unlike most other fields in this file, fourD does NOT coerce with
    // Number(x) — a string like "0.5" must not sneak past as a valid center.
    const raw = {
      ...baseSnapshot(),
      fourD: {
        p: [1, 0, 0, 0],
        q: [1, 0, 0, 0],
        sliceOn: false,
        sliceCenter: "0.5",
        sliceRelColor: false,
      },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.fourD).toBeUndefined();
  });

  it("drops the pose when sliceCenter is not finite (Infinity serializes to null)", () => {
    const raw = {
      ...baseSnapshot(),
      fourD: {
        p: [1, 0, 0, 0],
        q: [1, 0, 0, 0],
        sliceOn: false,
        sliceCenter: null,
        sliceRelColor: false,
      },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.fourD).toBeUndefined();
  });

  it("clamps an out-of-range sliceCenter above the maximum down to 1", () => {
    const raw = {
      ...baseSnapshot(),
      fourD: {
        p: [1, 0, 0, 0],
        q: [1, 0, 0, 0],
        sliceOn: true,
        sliceCenter: 5,
        sliceRelColor: false,
      },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.fourD).not.toBeUndefined();
    expect(result!.fourD!.sliceCenter).toBe(1);
  });

  it("clamps an out-of-range sliceCenter below the minimum up to -1", () => {
    const raw = {
      ...baseSnapshot(),
      fourD: {
        p: [1, 0, 0, 0],
        q: [1, 0, 0, 0],
        sliceOn: true,
        sliceCenter: -5,
        sliceRelColor: false,
      },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.fourD).not.toBeUndefined();
    expect(result!.fourD!.sliceCenter).toBe(-1);
  });

  it("coerces absent sliceOn/sliceRelColor to false while still keeping the pose", () => {
    const raw = {
      ...baseSnapshot(),
      fourD: {
        p: [1, 0, 0, 0],
        q: [1, 0, 0, 0],
        sliceCenter: 0.2,
      },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.fourD).not.toBeUndefined();
    expect(result!.fourD!.sliceOn).toBe(false);
    expect(result!.fourD!.sliceRelColor).toBe(false);
    expect(result!.fourD!.sliceCenter).toBeCloseTo(0.2, 4);
  });

  // Slab thickness is the one field in this block that does NOT
  // follow sliceCenter's all-or-nothing rule: every document written before
  // the slider existed carries no such key, so absent/malformed defaults to
  // 0 — the zero-thickness cross-section those documents were framed with —
  // instead of dropping the whole pose.
  it("round-trips the slice slab's thickness", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      fourD: {
        pair: { p: [1, 0, 0, 0], q: [1, 0, 0, 0] },
        sliceOn: false,
        sliceCenter: 0,
        sliceThickness: 0.28,
        sliceRelColor: false,
      },
    };
    const result = decodeScene(encodeScene(s));

    expect(result!.fourD!.sliceThickness).toBeCloseTo(0.28, 4);
  });

  it("keeps a pose saved before the thickness slider existed, reading it as a zero-thickness slice", () => {
    // The regression that matters: a hand-built payload with every 4D-pose
    // field but no `sliceThickness` key at all — exactly what every shared
    // link and saved scene from before that slider existed looks like.
    const raw = {
      ...baseSnapshot(),
      fourD: {
        p: [1, 0, 0, 0],
        q: [1, 0, 0, 0],
        sliceOn: true,
        sliceCenter: 0.4,
        sliceRelColor: true,
      },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));

    expect(result!.fourD).not.toBeUndefined();
    expect(result!.fourD!.sliceThickness).toBe(0);
    expect(result!.fourD!.sliceCenter).toBeCloseTo(0.4, 4);
  });

  it("defaults a non-numeric sliceThickness to 0 rather than dropping the pose", () => {
    const raw = {
      ...baseSnapshot(),
      fourD: {
        p: [1, 0, 0, 0],
        q: [1, 0, 0, 0],
        sliceOn: false,
        sliceCenter: 0,
        sliceThickness: "thick",
        sliceRelColor: false,
      },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));

    expect(result!.fourD).not.toBeUndefined();
    expect(result!.fourD!.sliceThickness).toBe(0);
  });

  it("clamps an out-of-range sliceThickness down to the slider's 0.5 maximum", () => {
    const raw = {
      ...baseSnapshot(),
      fourD: {
        p: [1, 0, 0, 0],
        q: [1, 0, 0, 0],
        sliceOn: false,
        sliceCenter: 0,
        sliceThickness: 9,
        sliceRelColor: false,
      },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));

    expect(result!.fourD!.sliceThickness).toBe(0.5);
  });

  it("clamps a negative sliceThickness up to 0 — a slab has no negative half-width", () => {
    const raw = {
      ...baseSnapshot(),
      fourD: {
        p: [1, 0, 0, 0],
        q: [1, 0, 0, 0],
        sliceOn: false,
        sliceCenter: 0,
        sliceThickness: -3,
        sliceRelColor: false,
      },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));

    expect(result!.fourD!.sliceThickness).toBe(0);
  });

  it("renormalizes a non-unit rotor pair to unit length", () => {
    const raw = {
      ...baseSnapshot(),
      fourD: {
        p: [2, 0, 0, 0],
        q: [0, 0, 2, 0],
        sliceOn: false,
        sliceCenter: 0,
        sliceRelColor: false,
      },
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.fourD).not.toBeUndefined();
    const { p, q } = result!.fourD!.pair;
    expect(p).toEqual([1, 0, 0, 0]);
    expect(q).toEqual([0, 0, 1, 0]);
  });
});

describe("fromSnapshot fourD", () => {
  it("does not leak a fourD key into the returned AppState", () => {
    const snapshot: SceneSnapshot = {
      ...baseSnapshot(),
      fourD: {
        pair: { p: [1, 0, 0, 0], q: [1, 0, 0, 0] },
        sliceOn: true,
        sliceCenter: 0.2,
        sliceThickness: 0,
        sliceRelColor: false,
      },
    };
    const result = fromSnapshot(snapshot, initialState(true));
    expect("fourD" in result).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// The 4D pose's optional WORLD hyperplane (FourDPose.sliceW). Written beside
// the normalized sliceCenter, never instead of it: a reader that predates the
// field loses nothing, and a reader that has it resolves the same plane
// whatever cloud it samples.
// ---------------------------------------------------------------------------

describe("decodeScene fourD world slice", () => {
  const posed = (sliceW?: number): SceneSnapshot => ({
    ...baseSnapshot(),
    fourD: {
      pair: { p: [1, 0, 0, 0], q: [1, 0, 0, 0] },
      sliceOn: true,
      sliceCenter: 0.07378780497850285,
      ...(sliceW === undefined ? {} : { sliceW }),
      sliceThickness: 0,
      sliceRelColor: false,
    },
  });

  it("round-trips the world plane exactly and stays a fixed point", () => {
    const encoded = encodeScene(posed(0.1));

    const decoded = decodeScene(encoded)!;

    expect(decoded.fourD!.sliceW).toBe(0.1);
    expect(decoded.fourD!.sliceCenter).toBe(0.07378780497850285);
    expect(encodeScene(decoded)).toBe(encoded);
  });

  it("keeps a pose that names no plane byte-identical to one predating the field", () => {
    const encoded = encodeScene(posed());

    const wire = decodePayload(encoded).fourD as Record<string, unknown>;
    expect("sliceW" in wire).toBe(false);
    expect(decodeScene(encoded)!.fourD!.sliceW).toBeUndefined();
  });

  it("drops only the plane when it is malformed, keeping the normalized framing", () => {
    const raw = {
      ...baseSnapshot(),
      fourD: {
        p: [1, 0, 0, 0],
        q: [1, 0, 0, 0],
        sliceOn: true,
        sliceCenter: 0.25,
        sliceW: "0.1",
        sliceThickness: 0,
        sliceRelColor: false,
      },
    };

    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));

    expect(result!.fourD!.sliceW).toBeUndefined();
    expect(result!.fourD!.sliceCenter).toBe(0.25);
  });

  it("round-trips the point the plane is measured from", () => {
    const snapshot = posed(0.1);
    snapshot.fourD!.sliceAnchor = [0.014, 0, -0.002, 0.374917];
    const encoded = encodeScene(snapshot);

    const decoded = decodeScene(encoded)!;

    expect(decoded.fourD!.sliceAnchor).toEqual([0.014, 0, -0.002, 0.374917]);
    expect(encodeScene(decoded)).toBe(encoded);
  });

  it("writes no anchor for a pose measured from the origin", () => {
    const wire = decodePayload(encodeScene(posed(0.1))).fourD as Record<
      string,
      unknown
    >;

    expect("sliceAnchor" in wire).toBe(false);
  });

  it.each([[[0, 0, 0]], [[0, 0, 0, "1"]], ["0,0,0,1"]])(
    "drops only a malformed anchor (%j), keeping the plane",
    (sliceAnchor) => {
      const payload = decodePayload(encodeScene(posed(0.1)));
      const raw = {
        ...payload,
        fourD: { ...(payload.fourD as object), sliceAnchor },
      };

      const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));

      expect(result!.fourD!.sliceAnchor).toBeUndefined();
      expect(result!.fourD!.sliceW).toBe(0.1);
    },
  );
});
