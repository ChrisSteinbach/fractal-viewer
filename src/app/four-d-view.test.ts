import {
  FourDView,
  FourDTween,
  lerpFourDPose,
  sliceMiddle,
  tumbleRotor,
  viewTransition,
} from "./four-d-view";
import type { FourDPose } from "./four-d-view";
import { identityRotorPair, rotateInPlane, rotorMatrix } from "./rotor4";
import type { Vec4 } from "../fractal/types";

// prettier-ignore
const IDENTITY = [
  1, 0, 0, 0,
  0, 1, 0, 0,
  0, 0, 1, 0,
  0, 0, 0, 1,
];

function expectMatClose(actual: number[], expected: number[]): void {
  expect(actual).toHaveLength(16);
  expected.forEach((v, i) => expect(actual[i]).toBeCloseTo(v));
}

/** Largest deviation of any entry of `m` from the identity matrix. */
function maxDeviationFromIdentity(m: number[]): number {
  return Math.max(...m.map((v, i) => Math.abs(v - IDENTITY[i])));
}

describe("FourDView", () => {
  it("starts at the documented initial values before any reset", () => {
    const view = new FourDView();

    expect(view.tumbleOn).toBe(true);
    expect(view.tumbleSpeed).toBe(1);
    expect(view.sliceOn).toBe(false);
    expect(view.sliceCenter).toBe(0);
    expect(view.sliceRelColor).toBe(false);
    expectMatClose(view.matrix(), IDENTITY);
  });

  describe("reset", () => {
    it("leaves the rotor at identity and the fields at baseline when automatic motion is on", () => {
      const view = new FourDView();

      view.reset(true);

      expectMatClose(view.matrix(), IDENTITY);
      expect(view.tumbleOn).toBe(true);
      expect(view.tumbleSpeed).toBe(1);
      expect(view.sliceOn).toBe(false);
      expect(view.sliceCenter).toBe(0);
      expect(view.sliceRelColor).toBe(false);
    });

    it("pauses the tumble but seeds a non-identity rotor when automatic motion is off", () => {
      const view = new FourDView();

      view.reset(false);

      expect(view.tumbleOn).toBe(false);
      // A paused projection sitting exactly on the identity view would look
      // indistinguishable from the flat 3D embed, so reset(false) pre-seeds a
      // generic orientation instead of leaving the rotor untouched.
      expect(maxDeviationFromIdentity(view.matrix())).toBeGreaterThan(0.1);
    });

    it("clears prior slice and tumble edits back to baseline", () => {
      const view = new FourDView();
      view.sliceOn = true;
      view.sliceCenter = 5;
      view.sliceRelColor = true;
      view.tumbleOn = false;
      view.tumbleSpeed = 3;

      view.reset(true);

      expect(view.sliceOn).toBe(false);
      expect(view.sliceCenter).toBe(0);
      expect(view.sliceRelColor).toBe(false);
      expect(view.tumbleOn).toBe(true);
      expect(view.tumbleSpeed).toBe(1);
    });

    it("returns a widened slice slab to the zero-thickness cross-section", () => {
      const view = new FourDView();
      view.sliceThickness = 0.3;

      view.reset(true);

      expect(view.sliceThickness).toBe(0);
    });
  });

  describe("tick", () => {
    it("advances the rotor away from identity while the tumble is running", () => {
      const view = new FourDView();
      view.reset(true);

      view.tick(1);

      expect(maxDeviationFromIdentity(view.matrix())).toBeGreaterThan(0.01);
    });

    it("is a no-op while the tumble is paused", () => {
      const view = new FourDView();
      view.reset(true);
      view.tumbleOn = false;

      view.tick(10);

      expectMatClose(view.matrix(), IDENTITY);
    });

    it("rotates further at a higher tumbleSpeed", () => {
      const base = new FourDView();
      base.reset(true);
      base.tick(1);

      const fast = new FourDView();
      fast.reset(true);
      fast.tumbleSpeed = 2;
      fast.tick(1);

      // Same off-diagonal entry (row 0, col 1 — the xy-plane's sine term),
      // compared by its deviation from identity (0 there): the 2x-speed view
      // must have rotated further in the same one second of tick.
      const baseDeviation = Math.abs(base.matrix()[1] - IDENTITY[1]);
      const fastDeviation = Math.abs(fast.matrix()[1] - IDENTITY[1]);
      expect(fastDeviation).toBeGreaterThan(baseDeviation);
    });
  });

  describe("step", () => {
    it("composes exactly what tick() composes while the tumble is running", () => {
      const ticked = new FourDView();
      ticked.reset(true);
      ticked.tick(0.5);

      const stepped = new FourDView();
      stepped.reset(true);
      stepped.step(0.5);

      expect(stepped.matrix()).toEqual(ticked.matrix());
    });

    it("composes even while the tumble is paused — the motion clip's unconditional advance", () => {
      const view = new FourDView();
      view.reset(true);
      view.tumbleOn = false;

      // tick() is a no-op here; step() is the clip's advance and must move.
      view.tick(10);
      expectMatClose(view.matrix(), IDENTITY);
      view.step(10);

      expect(maxDeviationFromIdentity(view.matrix())).toBeGreaterThan(0.01);
    });

    it("carries the tumbleSpeed multiplier like tick does", () => {
      const base = new FourDView();
      base.reset(true);
      base.tumbleOn = false;
      base.step(1);

      const fast = new FourDView();
      fast.reset(true);
      fast.tumbleOn = false;
      fast.tumbleSpeed = 2;
      fast.step(1);

      const baseDeviation = Math.abs(base.matrix()[1] - IDENTITY[1]);
      const fastDeviation = Math.abs(fast.matrix()[1] - IDENTITY[1]);
      expect(fastDeviation).toBeGreaterThan(baseDeviation);
    });
  });

  describe("rotate", () => {
    it("changes the rotor when given a non-zero xw delta", () => {
      const view = new FourDView();
      view.reset(true);

      view.rotate(0.5, 0, 0);

      expect(maxDeviationFromIdentity(view.matrix())).toBeGreaterThan(0.01);
    });

    it("is a no-op when all three deltas are zero", () => {
      const view = new FourDView();
      view.reset(true);

      view.rotate(0, 0, 0);

      expectMatClose(view.matrix(), IDENTITY);
    });
  });

  describe("pose", () => {
    it("returns the current rotor pair and slice fields", () => {
      const view = new FourDView();
      view.reset(true);
      view.rotate(0.3, 0, 0);
      view.sliceOn = true;
      view.sliceCenter = 0.4;
      view.sliceRelColor = true;

      const pose = view.pose();

      expectMatClose(rotorMatrix(pose.pair), view.matrix());
      expect(pose.sliceOn).toBe(true);
      expect(pose.sliceCenter).toBe(0.4);
      expect(pose.sliceRelColor).toBe(true);
    });

    it("deep-copies the rotor: mutating the snapshot leaves the view unchanged", () => {
      const view = new FourDView();
      view.reset(true);
      view.rotate(0.3, 0, 0);
      const before = view.matrix();

      const pose = view.pose();
      pose.pair.p[0] = 999;
      pose.pair.q[1] = 999;

      expectMatClose(view.matrix(), before);
    });
  });

  describe("applyPose", () => {
    it("round-trips: applyPose(pose()) preserves the matrix and slice fields", () => {
      const view = new FourDView();
      view.reset(true);
      view.rotate(0.2, -0.4, 0.1);
      view.sliceOn = true;
      view.sliceCenter = -0.7;
      view.sliceRelColor = true;
      const before = view.matrix();
      const pose = view.pose();

      view.applyPose(pose);

      expectMatClose(view.matrix(), before);
      expect(view.sliceOn).toBe(true);
      expect(view.sliceCenter).toBe(-0.7);
      expect(view.sliceRelColor).toBe(true);
    });

    it("round-trips the slice slab's thickness through pose()/applyPose()", () => {
      const source = new FourDView();
      source.reset(true);
      source.sliceThickness = 0.32;

      const target = new FourDView();
      target.applyPose(source.pose());

      expect(target.sliceThickness).toBe(0.32);
    });

    it("restores a pose captured from a different view instance", () => {
      const source = new FourDView();
      source.reset(true);
      source.rotate(0.5, 0, 0.2);
      source.sliceCenter = 0.3;
      const pose = source.pose();

      const target = new FourDView();
      target.applyPose(pose);

      expectMatClose(target.matrix(), source.matrix());
      expect(target.sliceCenter).toBe(0.3);
    });

    it("normalizes a hand-scaled pair to match the unscaled rotation", () => {
      const view = new FourDView();
      view.reset(true);
      view.rotate(0.3, 0, 0);
      const unscaledMatrix = view.matrix();
      const pose = view.pose();
      const scaledPose: FourDPose = {
        ...pose,
        pair: {
          p: [
            pose.pair.p[0] * 3,
            pose.pair.p[1] * 3,
            pose.pair.p[2] * 3,
            pose.pair.p[3] * 3,
          ],
          q: [
            pose.pair.q[0] * 3,
            pose.pair.q[1] * 3,
            pose.pair.q[2] * 3,
            pose.pair.q[3] * 3,
          ],
        },
      };

      const target = new FourDView();
      target.applyPose(scaledPose);

      expectMatClose(target.matrix(), unscaledMatrix);
    });

    it("keeps the current rotor when the pose's pair is degenerate, but still applies the slice fields", () => {
      const view = new FourDView();
      view.reset(true);
      view.rotate(0.4, 0, 0);
      const before = view.matrix();
      const degeneratePose: FourDPose = {
        pair: { p: [0, 0, 0, 0], q: [0, 0, 0, 0] },
        sliceOn: true,
        sliceCenter: 0.9,
        sliceThickness: 0,
        sliceRelColor: true,
      };

      view.applyPose(degeneratePose);

      expectMatClose(view.matrix(), before);
      expect(view.sliceOn).toBe(true);
      expect(view.sliceCenter).toBe(0.9);
      expect(view.sliceRelColor).toBe(true);
    });

    it("never touches tumbleOn/tumbleSpeed", () => {
      const view = new FourDView();
      view.reset(true);
      view.tumbleOn = false;
      view.tumbleSpeed = 2.5;
      const pose = view.pose();

      view.applyPose(pose);

      expect(view.tumbleOn).toBe(false);
      expect(view.tumbleSpeed).toBe(2.5);
    });
  });
});

describe("FourDTween", () => {
  it("snaps immediately under reduced motion", () => {
    const view = new FourDView();
    view.reset(true);
    const clock = 0;
    const tween = new FourDTween(
      view,
      () => clock,
      () => true,
    );
    const targetPose: FourDPose = {
      pair: rotateInPlane(identityRotorPair(), "xy", 0.8),
      sliceOn: true,
      sliceCenter: 0.5,
      sliceThickness: 0,
      sliceRelColor: true,
    };

    tween.glideToPose(targetPose, 1000);

    expectMatClose(view.matrix(), rotorMatrix(targetPose.pair));
    expect(view.sliceOn).toBe(true);
    expect(view.sliceCenter).toBe(0.5);
    expect(view.sliceRelColor).toBe(true);
    expect(tween.active).toBe(false);
  });

  it("snaps immediately when durationMs is 0", () => {
    const view = new FourDView();
    view.reset(true);
    const clock = 0;
    const tween = new FourDTween(
      view,
      () => clock,
      () => false,
    );
    const targetPose: FourDPose = {
      pair: rotateInPlane(identityRotorPair(), "xy", 0.8),
      sliceOn: true,
      sliceCenter: 0.5,
      sliceThickness: 0,
      sliceRelColor: true,
    };

    tween.glideToPose(targetPose, 0);

    expectMatClose(view.matrix(), rotorMatrix(targetPose.pair));
    expect(tween.active).toBe(false);
  });

  it("interpolates the rotor and slice center partway through a normal glide", () => {
    const view = new FourDView();
    view.reset(true); // rotor at identity, sliceCenter 0
    let clock = 0;
    const tween = new FourDTween(
      view,
      () => clock,
      () => false,
    );
    const targetPose: FourDPose = {
      pair: rotateInPlane(identityRotorPair(), "xy", 0.8),
      sliceOn: true,
      sliceCenter: 0.5,
      sliceThickness: 0,
      sliceRelColor: true,
    };

    tween.glideToPose(targetPose, 1000);
    clock = 500;
    tween.advance();

    // smoothstep(0.5) = 0.5, so sliceCenter is halfway from 0 to 0.5.
    expect(view.sliceCenter).toBeCloseTo(0.25);
    // Booleans establish from the target immediately, not partway.
    expect(view.sliceOn).toBe(true);
    expect(view.sliceRelColor).toBe(true);
    // The rotor sits at the smoothstep midpoint: half of the xy rotation's
    // own half-angle.
    expectMatClose(
      view.matrix(),
      rotorMatrix(rotateInPlane(identityRotorPair(), "xy", 0.4)),
    );
    expect(tween.active).toBe(true);
  });

  it("interpolates the slice thickness partway through a normal glide", () => {
    const view = new FourDView();
    view.reset(true); // sliceThickness 0
    let clock = 0;
    const tween = new FourDTween(
      view,
      () => clock,
      () => false,
    );
    const targetPose: FourDPose = {
      pair: identityRotorPair(),
      sliceOn: false,
      sliceCenter: 0,
      sliceThickness: 0.4,
      sliceRelColor: false,
    };

    tween.glideToPose(targetPose, 1000);
    clock = 500;
    tween.advance();

    // smoothstep(0.5) = 0.5, so the slab is half as thick as its target —
    // the same continuous lerp sliceCenter gets, not a jump to the target.
    expect(view.sliceThickness).toBeCloseTo(0.2);
    expect(tween.active).toBe(true);
  });

  it("glides the slice thickness from a widened slab back down to a target cross-section", () => {
    const view = new FourDView();
    view.reset(true);
    view.sliceThickness = 0.5;
    let clock = 0;
    const tween = new FourDTween(
      view,
      () => clock,
      () => false,
    );
    const targetPose: FourDPose = {
      pair: identityRotorPair(),
      sliceOn: false,
      sliceCenter: 0,
      sliceThickness: 0,
      sliceRelColor: false,
    };

    tween.glideToPose(targetPose, 1000);
    clock = 500;
    tween.advance();

    // The glide starts from the LIVE thickness, not from zero: halfway down
    // from 0.5 is 0.25.
    expect(view.sliceThickness).toBeCloseTo(0.25);
  });

  it("lands exactly on the target at/after the glide's duration", () => {
    const view = new FourDView();
    view.reset(true);
    let clock = 0;
    const tween = new FourDTween(
      view,
      () => clock,
      () => false,
    );
    const targetPose: FourDPose = {
      pair: rotateInPlane(identityRotorPair(), "xy", 0.8),
      sliceOn: true,
      sliceCenter: 0.5,
      sliceThickness: 0,
      sliceRelColor: true,
    };

    tween.glideToPose(targetPose, 1000);
    clock = 1000;
    tween.advance();

    expectMatClose(view.matrix(), rotorMatrix(targetPose.pair));
    expect(view.sliceCenter).toBe(0.5);
    expect(tween.active).toBe(false);
  });

  it("cancel() stops the glide without moving the view further", () => {
    const view = new FourDView();
    view.reset(true);
    let clock = 0;
    const tween = new FourDTween(
      view,
      () => clock,
      () => false,
    );
    const targetPose: FourDPose = {
      pair: rotateInPlane(identityRotorPair(), "xy", 0.8),
      sliceOn: true,
      sliceCenter: 0.5,
      sliceThickness: 0,
      sliceRelColor: true,
    };
    tween.glideToPose(targetPose, 1000);
    clock = 500;
    tween.advance();
    const midMatrix = view.matrix();
    const midCenter = view.sliceCenter;

    tween.cancel();
    clock = 1000;
    tween.advance(); // now a no-op

    expectMatClose(view.matrix(), midMatrix);
    expect(view.sliceCenter).toBe(midCenter);
    expect(tween.active).toBe(false);
  });

  it("finish() snaps to the target and deactivates", () => {
    const view = new FourDView();
    view.reset(true);
    let clock = 0;
    const tween = new FourDTween(
      view,
      () => clock,
      () => false,
    );
    const targetPose: FourDPose = {
      pair: rotateInPlane(identityRotorPair(), "xy", 0.8),
      sliceOn: true,
      sliceCenter: 0.5,
      sliceThickness: 0,
      sliceRelColor: true,
    };
    tween.glideToPose(targetPose, 1000);
    clock = 300;
    tween.advance();

    tween.finish();

    expectMatClose(view.matrix(), rotorMatrix(targetPose.pair));
    expect(view.sliceCenter).toBe(0.5);
    expect(tween.active).toBe(false);
  });

  it("finish() is a no-op when idle", () => {
    const view = new FourDView();
    view.reset(true);
    const before = view.matrix();
    const tween = new FourDTween(
      view,
      () => 0,
      () => false,
    );

    tween.finish();

    expectMatClose(view.matrix(), before);
    expect(tween.active).toBe(false);
  });
});

describe("viewTransition", () => {
  it("resets nothing for a flat edit staying flat", () => {
    expect(viewTransition(false, false, false)).toEqual({
      resetFourD: false,
      resetAutoOrbit: false,
      clearScaffold: false,
    });
  });

  it("resets the auto-orbit for a flat-to-flat whole-system replacement", () => {
    expect(viewTransition(false, false, true)).toEqual({
      resetFourD: false,
      resetAutoOrbit: true,
      clearScaffold: false,
    });
  });

  it("resets the auto-orbit and clears the scaffold when a w-slider flattens a 4D system", () => {
    expect(viewTransition(false, true, false)).toEqual({
      resetFourD: false,
      resetAutoOrbit: true,
      clearScaffold: true,
    });
  });

  it("resets the auto-orbit and clears the scaffold for a 4D-to-flat whole-system replacement", () => {
    expect(viewTransition(false, true, true)).toEqual({
      resetFourD: false,
      resetAutoOrbit: true,
      clearScaffold: true,
    });
  });

  it("resets the 4D view when a w-slider lifts a flat system into 4D", () => {
    expect(viewTransition(true, false, false)).toEqual({
      resetFourD: true,
      resetAutoOrbit: false,
      clearScaffold: false,
    });
  });

  it("resets the 4D view for a flat-to-4D whole-system replacement", () => {
    expect(viewTransition(true, false, true)).toEqual({
      resetFourD: true,
      resetAutoOrbit: false,
      clearScaffold: false,
    });
  });

  it("resets nothing for a mere edit to an already-4D system, preserving an in-progress tumble/slice", () => {
    // The crucial case: a slider nudge on a system that was already 4D and
    // stays 4D must not throw away a tumble the user paused or a slice
    // window they dragged into place.
    expect(viewTransition(true, true, false)).toEqual({
      resetFourD: false,
      resetAutoOrbit: false,
      clearScaffold: false,
    });
  });

  it("resets the 4D view for a 4D-to-4D whole-system replacement (fresh-visit swap)", () => {
    // The crucial counterpart to the previous case: swapping straight from
    // one non-flat system to another (e.g. the double-rotation spiral to the
    // pentatope) still counts as a fresh visit and DOES reset the view, even
    // though both the old and the new system are 4D.
    expect(viewTransition(true, true, true)).toEqual({
      resetFourD: true,
      resetAutoOrbit: false,
      clearScaffold: false,
    });
  });
});

// ---------------------------------------------------------------------------
// The WORLD slice plane (FourDPose.sliceW). The normalized centre is a
// fraction of the landed cloud's w-support, and the cloud is a per-generation
// seeded sample, so the normalized value alone cannot name a hyperplane
// across sessions. The view carries the world value beside it and drops it
// the moment the slider moves.
// ---------------------------------------------------------------------------

describe("FourDView world slice plane", () => {
  const posed = (over: Partial<FourDPose> = {}): FourDPose => ({
    pair: identityRotorPair(),
    sliceOn: true,
    sliceCenter: 0.25,
    sliceThickness: 0,
    sliceRelColor: false,
    ...over,
  });

  it("carries a restored pose's world plane into the pose it captures", () => {
    const view = new FourDView();

    view.applyPose(posed({ sliceW: 0.1 }));

    expect(view.sliceW).toBe(0.1);
    expect(view.pose().sliceW).toBe(0.1);
  });

  it("captures no world plane for a pose that names none", () => {
    const view = new FourDView();

    view.applyPose(posed());

    expect(view.sliceW).toBeUndefined();
    expect("sliceW" in view.pose()).toBe(false);
  });

  it("drops the world plane when the slice slider moves", () => {
    const view = new FourDView();
    view.applyPose(posed({ sliceW: 0.1 }));

    view.sliceCenter = 0.4;

    expect(view.sliceW).toBeUndefined();
    expect(view.pose().sliceW).toBeUndefined();
  });

  it("draws the world plane read against this session's cloud, not the sender's fraction", () => {
    const view = new FourDView();
    view.applyPose(posed({ sliceCenter: 0.25, sliceW: 0.1 }));

    expect(view.effectiveSliceCenter(2)).toBe(0.05);
  });

  it("leaves the restored pose untouched, so the document it copies back is the one it was sent", () => {
    const view = new FourDView();
    view.applyPose(posed({ sliceCenter: 0.25, sliceW: 0.1 }));

    view.effectiveSliceCenter(2);

    expect(view.pose().sliceCenter).toBe(0.25);
    expect(view.pose().sliceW).toBe(0.1);
  });

  it("falls back to the stored fraction for a pose that names no plane", () => {
    const view = new FourDView();
    view.applyPose(posed({ sliceCenter: 0.25 }));

    expect(view.effectiveSliceCenter(2)).toBe(0.25);
  });

  it("falls back to the stored fraction before any cloud has landed to convert against", () => {
    const view = new FourDView();
    view.applyPose(posed({ sliceCenter: 0.25, sliceW: 0.1 }));

    expect(view.effectiveSliceCenter(0)).toBe(0.25);
  });

  it("clamps a world plane beyond the cloud to the slider's own domain", () => {
    const view = new FourDView();
    view.applyPose(posed({ sliceW: 5 }));

    expect(view.effectiveSliceCenter(2)).toBe(1);
  });

  it("reads a world plane beyond the cloud unclamped for a system that outgrew it", () => {
    const view = new FourDView();
    view.applyPose(posed({ sliceW: 5 }));

    expect(view.effectiveSliceCenter(2, false)).toBe(2.5);
  });

  it("forgets the world plane on a fresh-visit reset", () => {
    const view = new FourDView();
    view.applyPose(posed({ sliceW: 0.1 }));

    view.reset(false);

    expect(view.sliceW).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// The point Surface measures the slice from. Points, Flame and Solid put the
// slider's zero on the cloud's box midpoint; Surface reads it from here. A
// document that names none keeps the 4D origin it was drawn with.
// ---------------------------------------------------------------------------

describe("FourDView slice anchor", () => {
  const PENTATOPE: Vec4 = [0, 0, 0, 0.375];
  const posed = (over: Partial<FourDPose> = {}): FourDPose => ({
    pair: identityRotorPair(),
    sliceOn: true,
    sliceCenter: 0.25,
    sliceThickness: 0,
    sliceRelColor: false,
    ...over,
  });

  it("follows the landed cloud's middle on a fresh view", () => {
    const view = new FourDView();
    view.reset(false);

    view.landMiddle(PENTATOPE, false);

    expect(view.sliceAnchor).toEqual(PENTATOPE);
    expect(view.pose().sliceAnchor).toEqual(PENTATOPE);
  });

  it("keeps the origin for a document that names no anchor", () => {
    const view = new FourDView();
    view.landMiddle(PENTATOPE, false);

    view.applyPose(posed({ sliceW: 0.1 }));

    expect(view.sliceAnchor).toEqual([0, 0, 0, 0]);
    expect("sliceAnchor" in view.pose()).toBe(false);
  });

  it("keeps a document's own anchor when the same shape lands under another seed", () => {
    const view = new FourDView();
    view.applyPose(posed({ sliceAnchor: PENTATOPE }));

    view.landMiddle([0, 0, 0, 0.3741], false);

    expect(view.sliceAnchor).toEqual(PENTATOPE);
  });

  it("follows the cloud again once an edit reshapes it", () => {
    const view = new FourDView();
    view.applyPose(posed({ sliceAnchor: PENTATOPE }));

    view.landMiddle([0, 0, 0, 0.6], true);

    expect(view.sliceAnchor).toEqual([0, 0, 0, 0.6]);
  });

  it("follows the cloud again once the slice slider moves", () => {
    const view = new FourDView();
    view.landMiddle(PENTATOPE, false);
    view.applyPose(posed());

    view.sliceCenter = 0.3;

    expect(view.sliceAnchor).toEqual(PENTATOPE);
  });

  it("survives re-applying the view's own pose", () => {
    const view = new FourDView();
    view.landMiddle(PENTATOPE, false);

    view.applyPose(view.pose());

    expect(view.sliceAnchor).toEqual(PENTATOPE);
  });
});

describe("sliceMiddle", () => {
  it("keeps an off-centre shape's middle", () => {
    expect(sliceMiddle([0, 0, 0, 0.375], [0.9, 0.9, 0.9, 0.625])).toEqual([
      0, 0, 0, 0.375,
    ]);
  });

  it("reads a centred shape's sampling noise as the origin", () => {
    expect(
      sliceMiddle([-0.004, 0.002, 0.009, -0.01], [1.3, 1.3, 1.3, 1.3]),
    ).toEqual([0, 0, 0, 0]);
  });

  it("keeps the middle in use when the same shape is sampled anew", () => {
    expect(
      sliceMiddle(
        [0.003, 0, -0.002, 0.3668],
        [0.9, 0.9, 0.9, 0.625],
        [0, 0, 0, 0.373],
      ),
    ).toEqual([0, 0, 0, 0.373]);
  });

  it("leaves the middle in use once the shape has moved off it", () => {
    expect(
      sliceMiddle([0, 0, 0, 0.41], [0.9, 0.9, 0.9, 0.625], [0, 0, 0, 0.373]),
    ).toEqual([0, 0, 0, 0.41]);
  });
});

describe("tumbleRotor", () => {
  it("reaches the stepped tumble's rotor in one composition of the distance", () => {
    const view = new FourDView();
    view.rotate(0.4, 0, 0);
    const start = view.pose().pair;
    let distance = 0;
    for (let i = 0; i < 200; i++) {
      view.tumbleSpeed = 0.5 + (i % 7) * 0.3;
      view.step(1 / 30);
      distance += view.tumbleSpeed / 30;
    }

    const closed = rotorMatrix(tumbleRotor(start, distance));
    view.matrix().forEach((v, k) => expect(v).toBeCloseTo(closed[k], 9));
  });
});

describe("lerpFourDPose", () => {
  const pose = (over: Partial<FourDPose> = {}): FourDPose => ({
    pair: identityRotorPair(),
    sliceOn: false,
    sliceCenter: 0,
    sliceThickness: 0,
    sliceRelColor: false,
    ...over,
  });

  it("lerps the world plane between two poses that both name one", () => {
    const mid = lerpFourDPose(pose({ sliceW: 1 }), pose({ sliceW: 3 }), 0.25);

    expect(mid.sliceW).toBeCloseTo(1.5);
  });

  it("names no world plane when only one end does", () => {
    const mid = lerpFourDPose(pose({ sliceW: 1 }), pose(), 0.25);

    expect("sliceW" in mid).toBe(false);
  });

  it("moves the slice anchor from the origin when only the arrival names one", () => {
    const mid = lerpFourDPose(
      pose(),
      pose({ sliceAnchor: [0, 0, 0.4, 0.8] }),
      0.25,
    );

    expect(mid.sliceAnchor).toEqual([0, 0, 0.1, 0.2]);
  });

  it("names no anchor between two poses measured from the origin", () => {
    const mid = lerpFourDPose(pose(), pose(), 0.25);

    expect("sliceAnchor" in mid).toBe(false);
  });
});
