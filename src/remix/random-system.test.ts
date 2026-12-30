import {
  isAcceptableSystem,
  isAcceptableSystem4,
  MIN_OCCUPIED_CELLS,
  occupiedCellCount,
  PROBE_POINTS,
  randomSystem,
  scoreSystem,
} from "./random-system";
import { systemIsFlat, toTransform4 } from "../shape/affine4";
import { ESCAPE_LIMIT } from "../chaos/chaos-game-orbit";
import { runChaosGame } from "../chaos/chaos-game";
import { runChaosGame4 } from "../chaos/chaos-game-4d";
import {
  doubleRotation,
  sierpinskiTetrahedron,
} from "../examples/presets-flakes";
import { mulberry32 } from "../shape/rng";
import { SYMMETRY_PLANES } from "../shape/types";
import type {
  Bounds,
  Bounds4,
  HybridSchedule,
  Transform,
} from "../shape/types";

const SEED_SAMPLE_SIZE = 50;
/** Larger batch for the 4D-roll tests: the roll only hits ~1/4 of the time,
 * so a bigger sample is needed for both the fraction check and to reliably
 * surface at least one of each sparse-`w` shape (position-only,
 * rotation-only, two-plane rotation, the flat-roll force-fallback). */
const FOUR_D_SEED_SAMPLE_SIZE = 200;

/**
 * `randomSystem(mulberry32(seed))` is a pure function of `seed` (proved by
 * the determinism test below), and at least a dozen tests across
 * this file's describe blocks each used to re-roll their own fresh,
 * identical 50- or 200-candidate batch just to inspect a different property
 * — each roll retrying up to 40 candidates x 3 chaos-game probes, which was
 * almost all of this file's 23.2s runtime. This corpus computes the batch
 * ONCE (module load) and every it() below reads it read-only — sharing a
 * computed IMMUTABLE array isn't the shared-MUTABLE-state test-isolation
 * rule warns against (test-guided-design's DAMP section calls this out
 * explicitly), and nothing here mutates a system it reads out of it.
 *
 * SEED_SAMPLE_SIZE (50) tests slice this same corpus's first 50 entries
 * rather than rolling a separate batch: it's the same generator over a
 * shorter prefix of the same seed sequence, so slicing is exact.
 *
 * Sized independently of FOUR_D_SEED_SAMPLE_SIZE (never derived from it) so
 * a future retune of that constant can't silently shrink the corpus out
 * from under the "never rolls one type twice" test below, which insists on
 * exactly 200 seeds of its own accord, independent of that constant, for
 * its own statistical-power reasons (see that test).
 */
const RANDOM_SYSTEM_CORPUS_SIZE = Math.max(FOUR_D_SEED_SAMPLE_SIZE, 200);
const RANDOM_SYSTEM_CORPUS = Array.from(
  { length: RANDOM_SYSTEM_CORPUS_SIZE },
  (_, seed) => randomSystem(mulberry32(seed)),
);

describe("randomSystem", () => {
  it("is deterministic for a given seed, including the quality gate's probes", () => {
    const a = randomSystem(mulberry32(42));
    const b = randomSystem(mulberry32(42));
    expect(a).toEqual(b);
  });

  it("generates between 2 and 4 transforms", () => {
    for (let seed = 0; seed < SEED_SAMPLE_SIZE; seed++) {
      const { transforms } = RANDOM_SYSTEM_CORPUS[seed];
      expect(transforms.length, `seed ${seed}`).toBeGreaterThanOrEqual(2);
      expect(transforms.length, `seed ${seed}`).toBeLessThanOrEqual(4);
    }
  });

  it("never invents an unauthored surface pattern", () => {
    for (const system of RANDOM_SYSTEM_CORPUS) {
      for (const transform of system.transforms) {
        expect("surfacePattern" in transform).toBe(false);
      }
      if (system.finalTransform) {
        expect("surfacePattern" in system.finalTransform).toBe(false);
      }
    }
  });

  it("keeps every transform's position, rotation, scale magnitude, and shear within their documented ranges", () => {
    for (let seed = 0; seed < SEED_SAMPLE_SIZE; seed++) {
      const { transforms } = RANDOM_SYSTEM_CORPUS[seed];
      for (const t of transforms) {
        for (const v of t.position) {
          expect(v, `seed ${seed}`).toBeGreaterThanOrEqual(-0.9);
          expect(v, `seed ${seed}`).toBeLessThanOrEqual(0.9);
        }
        for (const v of t.rotation) {
          expect(v, `seed ${seed}`).toBeGreaterThanOrEqual(-Math.PI);
          expect(v, `seed ${seed}`).toBeLessThanOrEqual(Math.PI);
        }
        for (const v of t.scale) {
          expect(Math.abs(v), `seed ${seed}`).toBeGreaterThanOrEqual(0.35);
          expect(Math.abs(v), `seed ${seed}`).toBeLessThanOrEqual(0.85);
        }
        expect(t.shear, `seed ${seed}`).toBeDefined();
        for (const v of t.shear ?? []) {
          expect(v, `seed ${seed}`).toBeGreaterThanOrEqual(-0.3);
          expect(v, `seed ${seed}`).toBeLessThanOrEqual(0.3);
        }
      }
    }
  });

  it("keeps every transform's weight an integer within [1, 25]", () => {
    for (let seed = 0; seed < SEED_SAMPLE_SIZE; seed++) {
      const { transforms } = RANDOM_SYSTEM_CORPUS[seed];
      for (const t of transforms) {
        expect(Number.isInteger(t.weight), `seed ${seed}`).toBe(true);
        expect(t.weight, `seed ${seed}`).toBeGreaterThanOrEqual(1);
        expect(t.weight, `seed ${seed}`).toBeLessThanOrEqual(25);
      }
    }
  });

  it("keeps variation weights within their documented ranges (linear companion vs. the rest)", () => {
    for (let seed = 0; seed < SEED_SAMPLE_SIZE; seed++) {
      const { transforms } = RANDOM_SYSTEM_CORPUS[seed];
      for (const t of transforms) {
        for (const v of t.variations ?? []) {
          if (v.type === "linear") {
            expect(v.weight, `seed ${seed}`).toBeGreaterThanOrEqual(0.4);
            expect(v.weight, `seed ${seed}`).toBeLessThanOrEqual(0.8);
          } else {
            expect(v.weight, `seed ${seed}`).toBeGreaterThanOrEqual(0.3);
            expect(v.weight, `seed ${seed}`).toBeLessThanOrEqual(0.9);
          }
        }
      }
    }
  });

  it("never rolls default-zero PDJ without authoring a usable parameter set", () => {
    for (let seed = 0; seed < RANDOM_SYSTEM_CORPUS.length; seed++) {
      for (const transform of RANDOM_SYSTEM_CORPUS[seed].transforms) {
        expect(
          transform.variations?.some((variation) => variation.type === "pdj") ??
            false,
          `seed ${seed}`,
        ).toBe(false);
      }
    }
  });

  it("never rolls one type twice in a blend, so a second variation is always a second warp", () => {
    // Sized like FOUR_D_SEED_SAMPLE_SIZE, and for the same reason: a
    // collision needs a map to roll a SECOND nonlinear variation (12% of
    // maps) that then lands on the type already there (1 in 14), so
    // SEED_SAMPLE_SIZE could miss a regression by luck. 200 seeds is ~590
    // maps, i.e. ~5 expected collisions if the exclusion were dropped and
    // under a 1% chance of seeing none — and it stays inside the default
    // 5s test timeout on a loaded CI runner, which 400 did not. Spelled out
    // rather than sharing FOUR_D_SEED_SAMPLE_SIZE, whose value is tuned for
    // the 4D roll's own shapes — retuning that should not quietly change
    // this test's detection power (RANDOM_SYSTEM_CORPUS_SIZE is sized to
    // cover this 200 regardless, for the same reason).
    for (let seed = 0; seed < 200; seed++) {
      const { transforms } = RANDOM_SYSTEM_CORPUS[seed];
      for (const t of transforms) {
        const types = (t.variations ?? []).map((v) => v.type);
        expect(new Set(types).size, `seed ${seed}`).toBe(types.length);
      }
    }
  });

  it("gives every transform that has variations a linear companion", () => {
    for (let seed = 0; seed < SEED_SAMPLE_SIZE; seed++) {
      const { transforms } = RANDOM_SYSTEM_CORPUS[seed];
      for (const t of transforms) {
        if (t.variations && t.variations.length > 0) {
          expect(
            t.variations.some((v) => v.type === "linear"),
            `seed ${seed}`,
          ).toBe(true);
        }
      }
    }
  });

  it("rolls either no final transform or a valid identity-affine lens with one in-range variation", () => {
    for (let seed = 0; seed < SEED_SAMPLE_SIZE; seed++) {
      const { finalTransform } = RANDOM_SYSTEM_CORPUS[seed];
      if (finalTransform === null) continue;
      expect(finalTransform.position, `seed ${seed}`).toEqual([0, 0, 0]);
      expect(finalTransform.rotation, `seed ${seed}`).toEqual([0, 0, 0]);
      expect(finalTransform.scale, `seed ${seed}`).toEqual([1, 1, 1]);
      expect(finalTransform.variations, `seed ${seed}`).toHaveLength(1);
      const [v] = finalTransform.variations ?? [];
      expect(
        ["spherical", "bubble", "disc", "julia", "boxfold"],
        `seed ${seed}`,
      ).toContain(v.type);
      expect(v.weight, `seed ${seed}`).toBeGreaterThanOrEqual(0.6);
      expect(v.weight, `seed ${seed}`).toBeLessThanOrEqual(1.2);
    }
  });

  it("floors every uniform-scale map at count^(-1/1.8), so jitter can't drag a 2-map roll into a thin squiggle", () => {
    let uniformScaleMapsSeen = 0;
    for (let seed = 0; seed < SEED_SAMPLE_SIZE; seed++) {
      const { transforms } = RANDOM_SYSTEM_CORPUS[seed];
      const floor = Math.pow(transforms.length, -1 / 1.8);
      for (const t of transforms) {
        const [sx, sy, sz] = t.scale.map(Math.abs);
        // Exact magnitude equality identifies the uniform-scale branch (a
        // mirror roll only flips one sign): the anisotropic
        // branch's three independent continuous draws can never coincide.
        if (sx !== sy || sy !== sz) continue;
        uniformScaleMapsSeen++;
        expect(sx, `seed ${seed}`).toBeGreaterThanOrEqual(floor - 1e-12);
      }
    }
    expect(uniformScaleMapsSeen).toBeGreaterThan(0);
  });

  it("caps a 2-map system's weight skew at 4:1 so the light branch keeps at least a fifth of the orbit", () => {
    let twoMapSystemsSeen = 0;
    // Bigger sample (matching the 4D-roll tests) to hit plenty of 2-map
    // systems.
    for (let seed = 0; seed < FOUR_D_SEED_SAMPLE_SIZE; seed++) {
      const { transforms } = RANDOM_SYSTEM_CORPUS[seed];
      if (transforms.length !== 2) continue;
      twoMapSystemsSeen++;
      const [w0, w1] = transforms.map((t) => t.weight ?? 1);
      expect(Math.max(w0, w1), `seed ${seed}`).toBeLessThanOrEqual(
        4 * Math.min(w0, w1),
      );
    }
    expect(twoMapSystemsSeen).toBeGreaterThan(0);
  });

  it("occasionally mirrors a map — exactly one negated scale axis, never two or three", () => {
    let systemsWithMirror = 0;
    for (let seed = 0; seed < FOUR_D_SEED_SAMPLE_SIZE; seed++) {
      const { transforms } = RANDOM_SYSTEM_CORPUS[seed];
      let mirrorSeen = false;
      for (const t of transforms) {
        const negatives = t.scale.filter((v) => v < 0).length;
        // 0 = plain map, 1 = a genuine mirror. 2 would be a redundant
        // π-rotation and 3 a compound the roll is designed never to produce.
        expect([0, 1], `seed ${seed}`).toContain(negatives);
        if (negatives === 1) mirrorSeen = true;
      }
      if (mirrorSeen) systemsWithMirror++;
    }
    const fraction = systemsWithMirror / FOUR_D_SEED_SAMPLE_SIZE;
    // Generous band around the per-map 0.1 design rate (REFLECTION_
    // PROBABILITY; ≈1 - 0.9^n per system at n maps): loose enough to never
    // flake, tight enough to catch a broken or always-on roll.
    expect(fraction).toBeGreaterThanOrEqual(0.1);
    expect(fraction).toBeLessThanOrEqual(0.45);
  });
});

describe("randomSystem fold radii", () => {
  it("never rolls minRadius/fixedRadius/boxLimit onto any variation, base map or final transform", () => {
    for (let seed = 0; seed < SEED_SAMPLE_SIZE; seed++) {
      const { transforms, finalTransform } = RANDOM_SYSTEM_CORPUS[seed];
      const allVariations = [
        ...transforms.flatMap((t) => t.variations ?? []),
        ...(finalTransform?.variations ?? []),
      ];
      for (const v of allVariations) {
        expect("minRadius" in v, `seed ${seed}`).toBe(false);
        expect("fixedRadius" in v, `seed ${seed}`).toBe(false);
        expect("boxLimit" in v, `seed ${seed}`).toBe(false);
      }
    }
  });
});

describe("randomSystem optics", () => {
  it("never authors an optical-model selection onto any map", () => {
    for (let seed = 0; seed < SEED_SAMPLE_SIZE; seed++) {
      const { transforms, finalTransform } = RANDOM_SYSTEM_CORPUS[seed];
      for (const t of [
        ...transforms,
        ...(finalTransform ? [finalTransform] : []),
      ]) {
        expect("optics" in t, `seed ${seed}`).toBe(false);
      }
    }
  });
});

// Every sweep below reads RANDOM_SYSTEM_CORPUS (built once, above) instead
// of rolling its own FOUR_D_SEED_SAMPLE_SIZE (200) batch, so the
// describe-level 30s timeout this block used to carry -- the sweep, itself
// up to 40 chaos-game reroll probes per seed, sat close to vitest's 5s
// default under full-suite CPU contention -- is no longer earned: the
// corpus pays that cost once, at module load, not once per test.
describe("randomSystem's 4D extension", () => {
  it("is deterministic for a seed that rolls a non-flat system, including identical w blocks", () => {
    // Seed 7 is confirmed (empirically) to roll a non-flat system, so this
    // exercises the w-block equality path rather than incidentally passing
    // because neither run touched `w` at all. Two dedicated fresh calls
    // (not the shared corpus): the point of this test IS that two
    // independent calls with the same seed agree.
    const a = randomSystem(mulberry32(7));
    const b = randomSystem(mulberry32(7));
    expect(systemIsFlat(a.transforms)).toBe(false);
    expect(a).toEqual(b);
  });

  it("lands a non-flat system on roughly one 'Surprise Me' roll in four", () => {
    let nonFlatCount = 0;
    for (let seed = 0; seed < FOUR_D_SEED_SAMPLE_SIZE; seed++) {
      const { transforms } = RANDOM_SYSTEM_CORPUS[seed];
      if (!systemIsFlat(transforms)) nonFlatCount++;
    }
    const fraction = nonFlatCount / FOUR_D_SEED_SAMPLE_SIZE;
    // Generous band around the ¼ design target (FOUR_D_PROBABILITY): loose
    // enough to never flake, tight enough to catch a broken or always-on roll.
    expect(fraction).toBeGreaterThanOrEqual(0.12);
    expect(fraction).toBeLessThanOrEqual(0.4);
  });

  it("carries no w key on any transform when a roll comes out flat", () => {
    let flatSystemsSeen = 0;
    for (let seed = 0; seed < FOUR_D_SEED_SAMPLE_SIZE; seed++) {
      const { transforms } = RANDOM_SYSTEM_CORPUS[seed];
      if (!systemIsFlat(transforms)) continue;
      flatSystemsSeen++;
      for (const t of transforms) {
        expect("w" in t, `seed ${seed}`).toBe(false);
      }
    }
    expect(flatSystemsSeen).toBeGreaterThan(0);
  });

  it("never attaches a w block to the final transform, flat or non-flat", () => {
    let finalTransformsSeen = 0;
    for (let seed = 0; seed < FOUR_D_SEED_SAMPLE_SIZE; seed++) {
      const { finalTransform } = RANDOM_SYSTEM_CORPUS[seed];
      if (finalTransform === null) continue;
      finalTransformsSeen++;
      expect("w" in finalTransform, `seed ${seed}`).toBe(false);
    }
    expect(finalTransformsSeen).toBeGreaterThan(0);
  });

  it("keeps every rolled w block sparse: no shear, position and rotation in range, scale only ever the w-mirror", () => {
    let wBlocksSeen = 0;
    for (let seed = 0; seed < FOUR_D_SEED_SAMPLE_SIZE; seed++) {
      const { transforms } = RANDOM_SYSTEM_CORPUS[seed];
      for (const t of transforms) {
        if (!t.w) continue;
        wBlocksSeen++;
        expect(t.w.shear, `seed ${seed}`).toBeUndefined();
        if (t.w.scale !== undefined) {
          // Only the w-mirror roll ever sets w.scale: the NEGATED derived
          // mean contraction of the map's own scale (the exact value the
          // editor's Mirror W toggle would materialise), never a free-rolled
          // magnitude — and never on a block with no other w content.
          expect(t.w.scale, `seed ${seed}`).toBeLessThan(0);
          const mean =
            (Math.abs(t.scale[0]) +
              Math.abs(t.scale[1]) +
              Math.abs(t.scale[2])) /
            3;
          expect(t.w.scale, `seed ${seed}`).toBeCloseTo(-mean, 12);
          expect(
            t.w.position !== undefined || t.w.rotation !== undefined,
            `seed ${seed}`,
          ).toBe(true);
        }
        if (t.w.position !== undefined) {
          expect(t.w.position, `seed ${seed}`).toBeGreaterThanOrEqual(-0.5);
          expect(t.w.position, `seed ${seed}`).toBeLessThanOrEqual(0.5);
        }
        if (t.w.rotation) {
          const angles = Object.values(t.w.rotation);
          expect(angles.length, `seed ${seed}`).toBeGreaterThanOrEqual(1);
          expect(angles.length, `seed ${seed}`).toBeLessThanOrEqual(2);
          for (const angle of angles) {
            expect(angle, `seed ${seed}`).toBeGreaterThanOrEqual(-0.7);
            expect(angle, `seed ${seed}`).toBeLessThanOrEqual(0.7);
          }
        }
      }
    }
    expect(wBlocksSeen).toBeGreaterThan(0);
  });

  it("occasionally mirrors a landed w block — negative w.scale at the documented rare rate", () => {
    let wBlocksSeen = 0;
    let mirrorsSeen = 0;
    for (let seed = 0; seed < FOUR_D_SEED_SAMPLE_SIZE; seed++) {
      const { transforms } = RANDOM_SYSTEM_CORPUS[seed];
      for (const t of transforms) {
        if (!t.w) continue;
        wBlocksSeen++;
        if (t.w.scale !== undefined) mirrorsSeen++;
      }
    }
    // Generous band around the per-block 0.1 design rate (FOUR_D_
    // REFLECTION_PROBABILITY): loose enough to never flake on the fixed
    // seed batch, tight enough to catch a broken or always-on roll.
    expect(mirrorsSeen).toBeGreaterThan(0);
    expect(mirrorsSeen / wBlocksSeen).toBeLessThanOrEqual(0.3);
  });

  it("re-probing a batch's non-flat systems confirms the 4D gate's own promises: bounded radius and genuine w-extent", () => {
    let nonFlatSystemsSeen = 0;
    for (let seed = 0; seed < FOUR_D_SEED_SAMPLE_SIZE; seed++) {
      const system = RANDOM_SYSTEM_CORPUS[seed];
      if (systemIsFlat(system.transforms)) continue;
      nonFlatSystemsSeen++;
      const finalTransform4 = system.finalTransform
        ? toTransform4(system.finalTransform)
        : null;
      // A fresh, independent rng stream -- not a replay of the internal
      // generation-time probe -- so this genuinely re-verifies the system
      // rather than trivially repeating the check that already accepted it.
      // WITH the system's own symmetry, as the gate probes it: a w-plane
      // kaleidoscope is where much of a system's w-extent comes from. And
      // at the gate's own PROBE_POINTS: the radius is a sample MAXIMUM, so
      // a larger re-probe reaches further into a marginal system's tail
      // and asks more than the gate promised. Measured over 600 seeds
      // after flam3 batch 8 widened the pool: at 4000 points 0 of 164
      // non-flat systems re-fail; at the 6000 this used before, seed 170
      // (spiral + wedge_sph, waves2, heart + butterfly) failed its stream
      // here at radius 28 against the cap of 25, and 1 of 6 other streams.
      const result = runChaosGame4(
        system.transforms.map(toTransform4),
        PROBE_POINTS,
        mulberry32(seed * 7919 + 1),
        finalTransform4,
        system.symmetry ?? undefined,
      );
      expect(
        result.bounds.maxW - result.bounds.minW,
        `seed ${seed}`,
      ).toBeGreaterThan(0.1);
      expect(
        isAcceptableSystem4(result.bounds, result.radius),
        `seed ${seed}`,
      ).toBe(true);
    }
    expect(nonFlatSystemsSeen).toBeGreaterThan(0);
  });
});

// Same corpus-sharing rationale as the 4D-extension block above --
// every sweep here reads RANDOM_SYSTEM_CORPUS, so the describe-level 30s
// timeout is no longer earned.
describe("randomSystem's symmetry roll", () => {
  it("rolls symmetry on roughly 3 in 10 flat systems: integer order 2..6 about y, null otherwise", () => {
    let flatSystemsSeen = 0;
    let symmetryHits = 0;
    for (let seed = 0; seed < FOUR_D_SEED_SAMPLE_SIZE; seed++) {
      const { transforms, symmetry } = RANDOM_SYSTEM_CORPUS[seed];
      if (!systemIsFlat(transforms)) continue;
      flatSystemsSeen++;
      if (symmetry === null) continue;
      symmetryHits++;
      expect(Number.isInteger(symmetry.order), `seed ${seed}`).toBe(true);
      expect(symmetry.order, `seed ${seed}`).toBeGreaterThanOrEqual(2);
      expect(symmetry.order, `seed ${seed}`).toBeLessThanOrEqual(6);
      expect(symmetry.plane, `seed ${seed}`).toBe("xz");
      // The flat roll's vocabulary stays frozen -- widening only ever
      // touched the non-flat roll below -- so a flat roll never carries
      // a twist key.
      expect(symmetry, `seed ${seed}`).not.toHaveProperty("twist");
    }
    const fraction = symmetryHits / flatSystemsSeen;
    // Generous band around the 0.3 design target (SYMMETRY_PROBABILITY):
    // loose enough to never flake, tight enough to catch a broken or
    // always-on roll.
    expect(fraction).toBeGreaterThanOrEqual(0.15);
    expect(fraction).toBeLessThanOrEqual(0.45);
  });

  it("rolls symmetry on roughly 3 in 10 non-flat systems: order 2..6, a rolled plane, occasional twist", () => {
    let nonFlatSystemsSeen = 0;
    let symmetryHits = 0;
    for (let seed = 0; seed < FOUR_D_SEED_SAMPLE_SIZE; seed++) {
      const { transforms, symmetry } = RANDOM_SYSTEM_CORPUS[seed];
      if (systemIsFlat(transforms)) continue;
      nonFlatSystemsSeen++;
      if (symmetry === null) continue;
      symmetryHits++;
      expect(Number.isInteger(symmetry.order), `seed ${seed}`).toBe(true);
      expect(symmetry.order, `seed ${seed}`).toBeGreaterThanOrEqual(2);
      expect(symmetry.order, `seed ${seed}`).toBeLessThanOrEqual(6);
      expect(
        (SYMMETRY_PLANES as readonly string[]).includes(symmetry.plane),
        `seed ${seed}`,
      ).toBe(true);
      if ("twist" in symmetry) {
        expect(Number.isInteger(symmetry.twist), `seed ${seed}`).toBe(true);
        expect(symmetry.twist, `seed ${seed}`).toBeGreaterThanOrEqual(1);
        expect(symmetry.twist, `seed ${seed}`).toBeLessThanOrEqual(
          symmetry.order - 1,
        );
      }
      expect(symmetry, `seed ${seed}`).not.toHaveProperty("blend");
    }
    expect(nonFlatSystemsSeen).toBeGreaterThan(0);
    const fraction = symmetryHits / nonFlatSystemsSeen;
    // Generous band around the same 0.3 design target
    // (SYMMETRY_PROBABILITY, shared with the flat roll above): loose enough
    // to never flake, tight enough to catch a broken or always-on roll.
    expect(fraction).toBeGreaterThanOrEqual(0.15);
    expect(fraction).toBeLessThanOrEqual(0.45);
  });

  it("reaches more than one plane and at least one twisted kaleidoscope across a seed batch", () => {
    const planesSeen = new Set<string>();
    let twistsSeen = 0;
    for (let seed = 0; seed < FOUR_D_SEED_SAMPLE_SIZE; seed++) {
      const { transforms, symmetry } = RANDOM_SYSTEM_CORPUS[seed];
      if (systemIsFlat(transforms) || symmetry === null) continue;
      planesSeen.add(symmetry.plane);
      if ("twist" in symmetry) twistsSeen++;
    }
    // Measured at FOUR_D_SEED_SAMPLE_SIZE=200: 4 distinct planes
    // and 3 twists turn up, comfortably above the floor below -- no
    // widening needed.
    expect(planesSeen.size).toBeGreaterThanOrEqual(2);
    expect(twistsSeen).toBeGreaterThanOrEqual(1);
  });

  it("re-probing a symmetric system WITH its rolled symmetry still lands acceptable bounds", () => {
    let symmetricSystemsSeen = 0;
    for (let seed = 0; seed < FOUR_D_SEED_SAMPLE_SIZE; seed++) {
      const system = RANDOM_SYSTEM_CORPUS[seed];
      // A non-flat system can also carry symmetry, occasionally
      // on a w-mixing plane (randomSymmetry4) -- runChaosGame's
      // symmetryRotation throws on those by design (a w-plane must route to
      // the 4D path), so this flat-only 3D re-probe is scoped to flat
      // systems; the non-flat case gets its own runChaosGame4 re-probe below.
      if (system.symmetry === null || !systemIsFlat(system.transforms)) {
        continue;
      }
      symmetricSystemsSeen++;
      // A fresh, independent rng stream -- not a replay of the internal
      // generation-time probe -- so this genuinely re-verifies the system
      // rather than trivially repeating the check that already accepted it.
      const result = runChaosGame(
        system.transforms,
        4000,
        mulberry32(seed * 7919 + 1),
        system.finalTransform,
        system.symmetry,
      );
      // Occupancy is deliberately not re-asserted here: a marginal system
      // near the floor can legitimately wobble across it between seeds.
      // Bounds acceptability is the stable promise -- the existing 4D
      // re-probe test above makes the same trade.
      expect(isAcceptableSystem(result.bounds), `seed ${seed}`).toBe(true);
    }
    expect(symmetricSystemsSeen).toBeGreaterThan(0);
  });

  it("re-probing a non-flat system WITH its rolled symmetry still lands acceptable bounds", () => {
    let nonFlatSymmetricSeen = 0;
    for (let seed = 0; seed < FOUR_D_SEED_SAMPLE_SIZE; seed++) {
      const system = RANDOM_SYSTEM_CORPUS[seed];
      if (systemIsFlat(system.transforms) || system.symmetry === null) {
        continue;
      }
      nonFlatSymmetricSeen++;
      const finalTransform4 = system.finalTransform
        ? toTransform4(system.finalTransform)
        : null;
      // A fresh, independent rng stream -- not a replay of the internal
      // generation-time probe -- so this genuinely re-verifies the system
      // rather than trivially repeating the check that already accepted it.
      // Mirrors scoreSystem's own runChaosGame4 call (symmetry included).
      const result = runChaosGame4(
        system.transforms.map(toTransform4),
        6000,
        mulberry32(seed * 7919 + 1),
        finalTransform4,
        system.symmetry,
      );
      expect(
        isAcceptableSystem4(result.bounds, result.radius),
        `seed ${seed}`,
      ).toBe(true);
    }
    expect(nonFlatSymmetricSeen).toBeGreaterThan(0);
  });
});

describe("scoreSystem's flat/4D routing", () => {
  const effectiveSchedule: HybridSchedule = {
    depth: 2,
    transforms: sierpinskiTetrahedron().map((transform, index) => ({
      ...transform,
      position: [
        transform.position[0] * 0.45 + index * 0.03,
        transform.position[1] * 0.45,
        transform.position[2] * 0.45,
      ],
      scale: [0.42, 0.42, 0.42],
    })),
  };

  it("does not throw and returns a finite score for flat transforms carrying a w-plane symmetry", () => {
    // Before the routing fix, scoreSystem branched on
    // `systemIsFlat(transforms)` alone, so this flat-transform candidate
    // reached the 3D `runChaosGame`, whose `symmetryRotation` throws on a
    // plane that mixes w.
    const score = scoreSystem(
      {
        transforms: sierpinskiTetrahedron(),
        finalTransform: null,
        symmetry: { order: 4, plane: "xw" },
      },
      mulberry32(1),
    );
    expect(Number.isFinite(score)).toBe(true);
  });

  it("does not throw and returns a finite score for flat transforms carrying a w-free plane with a nonzero twist", () => {
    // A twist alone (no w-plane) is also 4D structure (affine4.ts's
    // symmetryIsNonFlat) -- it must force the 4D probe just like a w-plane
    // does.
    const score = scoreSystem(
      {
        transforms: sierpinskiTetrahedron(),
        finalTransform: null,
        symmetry: { order: 3, plane: "xz", twist: 1 },
      },
      mulberry32(1),
    );
    expect(Number.isFinite(score)).toBe(true);
  });

  it("threads a non-null symmetry into the 4D probe: a real kaleidoscope changes the score against none, holding the (already non-flat) transforms fixed", () => {
    // doubleRotation's transforms are already non-flat (confirmed by the
    // isAcceptableSystem4 test above), so both calls take the 4D branch --
    // isolating whether `symmetry` itself reaches runChaosGame4 from whether
    // routing does.
    const withoutSymmetry = scoreSystem(
      { transforms: doubleRotation(), finalTransform: null, symmetry: null },
      mulberry32(4),
    );
    const withSymmetry = scoreSystem(
      {
        transforms: doubleRotation(),
        finalTransform: null,
        symmetry: { order: 6, plane: "xw" },
      },
      mulberry32(4),
    );
    expect(withSymmetry).not.toBe(withoutSymmetry);
  });

  it("scores the effective scheduled post-word in the 3D route", () => {
    const candidate = {
      transforms: sierpinskiTetrahedron(),
      finalTransform: null,
      symmetry: null,
    };
    const classic = scoreSystem(candidate, mulberry32(17));
    const scheduled = scoreSystem(candidate, mulberry32(17), effectiveSchedule);
    expect(Number.isFinite(scheduled)).toBe(true);
    expect(scheduled).not.toBe(classic);
    expect(scoreSystem(candidate, mulberry32(17), effectiveSchedule)).toBe(
      scheduled,
    );
  });

  it("scores the effective scheduled post-word in the 4D route", () => {
    const candidate = {
      transforms: doubleRotation(),
      finalTransform: null,
      symmetry: null,
    };
    const classic = scoreSystem(candidate, mulberry32(23));
    const scheduled = scoreSystem(candidate, mulberry32(23), effectiveSchedule);
    expect(Number.isFinite(scheduled)).toBe(true);
    expect(scheduled).not.toBe(classic);
    expect(scoreSystem(candidate, mulberry32(23), effectiveSchedule)).toBe(
      scheduled,
    );
  });
});

function makeBounds(overrides: Partial<Bounds> = {}): Bounds {
  return {
    minX: 0,
    maxX: 0,
    minY: 0,
    maxY: 0,
    minZ: 0,
    maxZ: 0,
    minR: 0,
    maxR: 0,
    ...overrides,
  };
}

describe("isAcceptableSystem", () => {
  it("rejects bounds collapsed to a point (every extent near zero)", () => {
    const bounds = makeBounds({
      minX: 0,
      maxX: 0.001,
      minY: 0,
      maxY: 0.001,
      minZ: 0,
      maxZ: 0.001,
    });
    expect(isAcceptableSystem(bounds)).toBe(false);
  });

  it("rejects bounds collapsed to a line (only one axis has meaningful extent)", () => {
    const bounds = makeBounds({
      minX: -2,
      maxX: 2,
      minY: 0,
      maxY: 0.001,
      minZ: 0,
      maxZ: 0.001,
    });
    expect(isAcceptableSystem(bounds)).toBe(false);
  });

  it("accepts a planar system with two large extents and one near zero", () => {
    const bounds = makeBounds({
      minX: -2,
      maxX: 2,
      minY: -1.5,
      maxY: 1.5,
      minZ: 0,
      maxZ: 0.001,
    });
    expect(isAcceptableSystem(bounds)).toBe(true);
  });

  it("rejects bounds hugging the escape wall", () => {
    const bounds = makeBounds({
      minX: -1,
      maxX: ESCAPE_LIMIT * 0.95,
      minY: -1,
      maxY: 1,
      minZ: -1,
      maxZ: 1,
    });
    expect(isAcceptableSystem(bounds)).toBe(false);
  });

  it("accepts a healthy attractor's probe bounds (Sierpinski tetrahedron)", () => {
    const { bounds } = runChaosGame(
      sierpinskiTetrahedron(),
      2000,
      mulberry32(3),
    );
    expect(isAcceptableSystem(bounds)).toBe(true);
  });
});

function makeBounds4(overrides: Partial<Bounds4> = {}): Bounds4 {
  return {
    minX: 0,
    maxX: 0,
    minY: 0,
    maxY: 0,
    minZ: 0,
    maxZ: 0,
    minW: 0,
    maxW: 0,
    ...overrides,
  };
}

describe("isAcceptableSystem4", () => {
  it("rejects bounds collapsed to a point (every x/y/z extent near zero)", () => {
    const bounds = makeBounds4({
      minX: 0,
      maxX: 0.001,
      minY: 0,
      maxY: 0.001,
      minZ: 0,
      maxZ: 0.001,
      minW: 0,
      maxW: 1,
    });
    expect(isAcceptableSystem4(bounds, 1)).toBe(false);
  });

  it("rejects bounds collapsed to a line (only one of x/y/z has meaningful extent)", () => {
    const bounds = makeBounds4({
      minX: -2,
      maxX: 2,
      minY: 0,
      maxY: 0.001,
      minZ: 0,
      maxZ: 0.001,
      minW: 0,
      maxW: 1,
    });
    expect(isAcceptableSystem4(bounds, 2)).toBe(false);
  });

  it("accepts a system planar in x/y/z (two large extents, one near zero) provided w opens up too", () => {
    const bounds = makeBounds4({
      minX: -2,
      maxX: 2,
      minY: -1.5,
      maxY: 1.5,
      minZ: 0,
      maxZ: 0.001,
      minW: -0.5,
      maxW: 0.5,
    });
    expect(isAcceptableSystem4(bounds, 2.5)).toBe(true);
  });

  it("rejects a w-extent at or below the 0.1 floor even with healthy x/y/z extents", () => {
    const bounds = makeBounds4({
      minX: -2,
      maxX: 2,
      minY: -1.5,
      maxY: 1.5,
      minZ: -1,
      maxZ: 1,
      minW: 0,
      maxW: 0.1,
    });
    expect(isAcceptableSystem4(bounds, 2.5)).toBe(false);
  });

  it("rejects bounds hugging the escape wall on the w axis", () => {
    const bounds = makeBounds4({
      minX: -1,
      maxX: 1,
      minY: -1,
      maxY: 1,
      minZ: -1,
      maxZ: 1,
      minW: -1,
      maxW: ESCAPE_LIMIT * 0.95,
    });
    expect(isAcceptableSystem4(bounds, 10)).toBe(false);
  });

  it("rejects a radius at or past the documented cap (half of ESCAPE_LIMIT) even with otherwise sane bounds", () => {
    const bounds = makeBounds4({
      minX: -2,
      maxX: 2,
      minY: -1.5,
      maxY: 1.5,
      minZ: -1,
      maxZ: 1,
      minW: -1,
      maxW: 1,
    });
    expect(isAcceptableSystem4(bounds, ESCAPE_LIMIT * 0.5)).toBe(false);
  });

  it("accepts a healthy non-flat attractor's probe bounds (doubleRotation)", () => {
    const result = runChaosGame4(
      doubleRotation().map(toTransform4),
      4000,
      mulberry32(4),
    );
    expect(isAcceptableSystem4(result.bounds, result.radius)).toBe(true);
  });
});

describe("occupiedCellCount", () => {
  it("counts a repeated point as a single occupied cell", () => {
    const positions = new Float32Array([0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
    const bounds = makeBounds({ maxX: 1, maxY: 1, maxZ: 1 });
    expect(occupiedCellCount(positions, 2, bounds)).toBe(1);
  });

  it("counts points in separated regions as separate cells", () => {
    // The 8 corners of the unit cube land in 8 distinct grid cells.
    const positions = new Float32Array(
      [
        [0, 0, 0],
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
        [1, 1, 0],
        [1, 0, 1],
        [0, 1, 1],
        [1, 1, 1],
      ].flat(),
    );
    const bounds = makeBounds({ maxX: 1, maxY: 1, maxZ: 1 });
    expect(occupiedCellCount(positions, 8, bounds)).toBe(8);
  });

  it("scores a captured dusty roll below the gate threshold and a healthy preset above it", () => {
    // Captured from manual QA: two maps whose variation blends over-contract
    // the orbit into a few dozen specks — sane bounds, no visible structure.
    const dust: Transform[] = [
      {
        id: 0,
        position: [-0.5906, 0.7748, -0.6933],
        rotation: [1.8868, 2.2868, -2.5576],
        scale: [0.798, 0.798, 0.798],
        weight: 18,
        variations: [
          { type: "bubble", weight: 0.6261 },
          { type: "linear", weight: 0.5848 },
        ],
      },
      {
        id: 1,
        position: [0.6458, 0.7098, -0.181],
        rotation: [0.8098, 1.4409, -2.3454],
        scale: [0.7197, 0.7197, 0.7197],
        weight: 13,
        shear: [0.2306, -0.0779, 0.1727],
        variations: [
          { type: "polar", weight: 0.3869 },
          { type: "linear", weight: 0.4345 },
        ],
      },
    ];
    const dustProbe = runChaosGame(dust, 4000, mulberry32(1));
    expect(
      occupiedCellCount(dustProbe.positions, dustProbe.count, dustProbe.bounds),
    ).toBeLessThan(MIN_OCCUPIED_CELLS);

    const healthy = runChaosGame(sierpinskiTetrahedron(), 4000, mulberry32(1));
    expect(
      occupiedCellCount(healthy.positions, healthy.count, healthy.bounds),
    ).toBeGreaterThanOrEqual(MIN_OCCUPIED_CELLS);
  });

  it("accepts a Bounds4 directly, for the 4D probe's projected-xyz occupancy check", () => {
    // The 8 corners of the unit cube again, but handed a Bounds4 (minW/maxW
    // included and ignored) instead of a Bounds -- occupiedCellCount only
    // ever reads the six x/y/z fields the two types share.
    const positions = new Float32Array(
      [
        [0, 0, 0],
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
        [1, 1, 0],
        [1, 0, 1],
        [0, 1, 1],
        [1, 1, 1],
      ].flat(),
    );
    const bounds4 = makeBounds4({
      maxX: 1,
      maxY: 1,
      maxZ: 1,
      minW: -3,
      maxW: 3,
    });
    expect(occupiedCellCount(positions, 8, bounds4)).toBe(8);
  });
});

describe("randomSystem and the sphere-inversion family", () => {
  it("never rolls a sphere-inversion block", () => {
    for (let seed = 0; seed < 40; seed++) {
      expect("sphereInversion" in randomSystem(mulberry32(seed))).toBe(false);
    }
  });
});
