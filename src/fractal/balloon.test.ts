import {
  BALLOON_FAR_CAP_RHO,
  BALLOON_RHO_MARGIN,
  balloonPaletteCoordinate,
  balloonMarch,
  buildBalloonFromBall,
  invertBalloon,
} from "./balloon";
import type { Balloon } from "./balloon";
import { mulberry32 } from "./rng";
import type { Vec3 } from "./types";

/** Uniform-random unit vector (RNG-to-sphere recipe ported from the spike
 * harness). */
function unitDir(rng: () => number): Vec3 {
  const z = 2 * rng() - 1;
  const t = 2 * Math.PI * rng();
  const r = Math.sqrt(Math.max(0, 1 - z * z));
  return [r * Math.cos(t), r * Math.sin(t), z];
}

describe("balloon palette coordinate", () => {
  const balloon: Balloon = { center: [1, -2, 3], rho: 4, R: 9 };

  it("normalizes the pre-inversion source radius by rho", () => {
    expect(balloonPaletteCoordinate(balloon, [1, -2, 3])).toBe(0);
    expect(balloonPaletteCoordinate(balloon, [3, -2, 3])).toBe(0.5);
    expect(balloonPaletteCoordinate(balloon, [1, 2, 3])).toBe(1);
  });

  it("clamps source-ball slack and is independent of the inversion radius", () => {
    const source: Vec3 = [7, -2, 3];
    expect(balloonPaletteCoordinate(balloon, source)).toBe(1);
    expect(
      balloonPaletteCoordinate({ ...balloon, R: balloon.R * 100 }, source),
    ).toBe(1);
  });
});

describe("inversion identity + involution", () => {
  it("writes into an optional caller-owned tuple without changing the inversion", () => {
    const b: Balloon = { center: [0.3, -0.2, 0.1], rho: 1.7, R: 2.3 };
    const p: Vec3 = [0.8, -0.4, 1.2];
    const expected = invertBalloon(b, p);
    const out: Vec3 = [99, 98, 97];

    expect(invertBalloon(b, p, out)).toBe(out);
    expect(out).toEqual(expected);
    expect(p).toEqual([0.8, -0.4, 1.2]);
  });

  it("holds the |p-I(s)| = |p-c|*|I(p)-s|/|s-c| identity and is self-inverse, to f64 roundoff", () => {
    // Ported from balloon-inversion.harness.ts's section (0), at reduced
    // scale (2000 pairs instead of 20000). The reference scan below
    // (nearestShell, identity form) and the wrapper under test
    // (estimateBalloonDistance, direct form) both reduce to a single
    // invertBalloon call — this pins THAT implementation against the
    // mathematical identity itself, so the two call sites cannot share a
    // bug in it.
    const b: Balloon = { center: [0.3, -0.2, 0.1], rho: 1.7, R: 2.3 };
    const rng = mulberry32(42);
    let worstIdentity = 0;
    let worstInvolution = 0;
    for (let i = 0; i < 2000; i++) {
      const dp = unitDir(rng);
      const ds = unitDir(rng);
      const rp = Math.pow(10, -4 + 5 * rng()) * b.rho;
      const rs = Math.pow(10, -4 + 5 * rng()) * b.rho;
      const p: Vec3 = [
        b.center[0] + dp[0] * rp,
        b.center[1] + dp[1] * rp,
        b.center[2] + dp[2] * rp,
      ];
      const s: Vec3 = [
        b.center[0] + ds[0] * rs,
        b.center[1] + ds[1] * rs,
        b.center[2] + ds[2] * rs,
      ];
      const is = invertBalloon(b, s);
      const direct = Math.hypot(p[0] - is[0], p[1] - is[1], p[2] - is[2]);
      const a = invertBalloon(b, p);
      const viaIdentity =
        (rp * Math.hypot(a[0] - s[0], a[1] - s[1], a[2] - s[2])) / rs;
      const scale = Math.max(direct, viaIdentity, 1e-300);
      worstIdentity = Math.max(
        worstIdentity,
        Math.abs(direct - viaIdentity) / scale,
      );
      const back = invertBalloon(b, invertBalloon(b, p));
      worstInvolution = Math.max(
        worstInvolution,
        Math.hypot(back[0] - p[0], back[1] - p[1], back[2] - p[2]) /
          Math.max(rp, 1e-300),
      );
    }
    expect(worstIdentity).toBeLessThan(1e-9);
    expect(worstInvolution).toBeLessThan(1e-9);
  });
});

describe("buildBalloonFromBall", () => {
  it("shares the DE arms' raw-radius and margined-rho convention without aliasing the source center", () => {
    const center: Vec3 = [1, -2, 3];
    const balloon = buildBalloonFromBall({ center, radius: 4 }, 1.6);
    expect(balloon).toEqual({
      center: [1, -2, 3],
      rho: 4 * BALLOON_RHO_MARGIN,
      R: 6.4,
    });
    center[0] = 99;
    expect(balloon.center).toEqual([1, -2, 3]);
  });

  it("is what both Surface tracers march, together with how far out", () => {
    const ball = { center: [1, -2, 3] as Vec3, radius: 4 };
    expect(balloonMarch(ball, 1.6)).toEqual({
      ...buildBalloonFromBall(ball, 1.6),
      far: 4 * BALLOON_FAR_CAP_RHO,
    });
  });
});
