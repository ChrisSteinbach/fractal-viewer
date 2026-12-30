/**
 * The 3D kernel's variation evaluation: `applyVariation`'s signature and
 * dispatch with cases 0 to 63. The switch stays open here and
 * `chaos-gpu-wgsl-warps.ts` carries its later cases and closes it, so the two
 * are only ever emitted together and in that order. Case numbers are
 * `chaos-gpu-wire.ts`'s `KERNEL_VARIATION_INDEX`.
 */
import { BIPOLAR_SAFE_TERM } from "../shape/variation-params";

export const CHAOS_GPU_VARIATIONS_WGSL = /* wgsl */ `\
// The variation registry (variations.ts's VARIATIONS), case-indexed by
// KERNEL_VARIATION_INDEX. Same 3-D generalization: radial warps use the
// full 3-D radius, angular warps act in the xy-plane and carry z through.
// A parameterized case reads its own lane's tuple from the slot's pool at
// po (variationLaneParams' order — fr for the fold family, vp for the
// julia/curl family); every other case reads nothing.
fn applyVariation(
  t: u32,
  p: vec3f,
  rng: ptr<function, vec2u>,
  slotIdx: u32,
  po: u32,
  ringsDx: f32,
  laneWeight: f32,
) -> vec3f {
  switch t {
    case 0u: { // linear
      return p;
    }
    case 1u: { // sinusoidal
      return sin(p);
    }
    case 2u: { // spherical
      let c = 1.0 / (dot(p, p) + EPS);
      return p * c;
    }
    case 3u: { // swirl
      let r2 = dot(p, p);
      let s = sin(r2);
      let c = cos(r2);
      return vec3f(p.x * s - p.y * c, p.x * c + p.y * s, p.z);
    }
    case 4u: { // horseshoe
      let c = 1.0 / (length(p.xy) + EPS);
      return vec3f(c * (p.x - p.y) * (p.x + p.y), c * 2.0 * p.x * p.y, p.z);
    }
    case 5u: { // polar
      let rp = length(p.xy);
      return vec3f(atan2(p.y, p.x) / PI, rp - 1.0, p.z);
    }
    case 6u: { // handkerchief
      let rp = length(p.xy);
      let th = atan2(p.y, p.x);
      return vec3f(rp * sin(th + rp), rp * cos(th - rp), p.z);
    }
    case 7u: { // heart
      let rp = length(p.xy);
      let th = atan2(p.y, p.x);
      return vec3f(rp * sin(th * rp), -rp * cos(th * rp), p.z);
    }
    case 8u: { // disc
      let rp = length(p.xy);
      let th = atan2(p.y, p.x) / PI;
      let pr = PI * rp;
      return vec3f(th * sin(pr), th * cos(pr), p.z);
    }
    case 9u: { // spiral
      let rp = length(p.xy);
      let c = 1.0 / (rp + EPS);
      let th = atan2(p.y, p.x);
      return vec3f(c * (cos(th) + sin(rp)), c * (sin(th) - cos(rp)), p.z);
    }
    case 10u: { // bubble
      let c = 4.0 / (dot(p, p) + 4.0);
      return p * c;
    }
    case 11u: { // julia — draws one bit, like the CPU's rng() < 0.5.
      let rq = sqrt(length(p.xy));
      var th = atan2(p.y, p.x) / 2.0;
      if (rand01(rng) >= 0.5) {
        th += PI;
      }
      return vec3f(rq * cos(th), rq * sin(th), p.z);
    }
    case 12u: { // boxfold — per-axis reflection off the |t| = fr.z planes.
      let fr = vec3f(slotParam(slotIdx, po), slotParam(slotIdx, po + 1u), slotParam(slotIdx, po + 2u));
      return 2.0 * clamp(p, vec3f(-fr.z), vec3f(fr.z)) - p;
    }
    case 13u: { // spherefold — ball fold, fr = (mR2, fR2, wall).
      let fr = vec3f(slotParam(slotIdx, po), slotParam(slotIdx, po + 1u), slotParam(slotIdx, po + 2u));
      return p * (fr.y / clamp(dot(p, p), fr.x, fr.y));
    }
    case 14u: { // mandelbox — spherefold after boxfold, one variation.
      let fr = vec3f(slotParam(slotIdx, po), slotParam(slotIdx, po + 1u), slotParam(slotIdx, po + 2u));
      let b = 2.0 * clamp(p, vec3f(-fr.z), vec3f(fr.z)) - p;
      return b * (fr.y / clamp(dot(b, b), fr.x, fr.y));
    }
    case 15u: { // qsquare — quaternion square on w = 0; p.x is the real part.
      return vec3f(p.x * p.x - p.y * p.y - p.z * p.z, 2.0 * p.x * p.y, 2.0 * p.x * p.z);
    }
    case 16u: { // bulb — White/Nylander triplex 8th power, z the polar axis.
      // variations.ts's triplexPow8 term for term: Chebyshev T8/U7 in z/r
      // (homogenised) for the polar angle, three complex squarings for the
      // azimuth. No trig, so no acos/atan2 in the inner loop.
      let a = p.x * p.x + p.y * p.y;
      let r2 = a + p.z * p.z;
      let z2 = p.z * p.z;
      let r4 = r2 * r2;
      let zOut = 128.0 * z2 * z2 * z2 * z2 - 256.0 * z2 * z2 * z2 * r2 + 160.0 * z2 * z2 * r4 - 32.0 * z2 * r4 * r2 + r4 * r4;
      let s = 128.0 * z2 * z2 * z2 * p.z - 192.0 * z2 * z2 * p.z * r2 + 80.0 * z2 * p.z * r4 - 8.0 * p.z * r4 * r2;
      let rho = sqrt(a);
      let inv = select(0.0, 1.0 / rho, rho > 0.0);
      let u1 = p.x * inv;
      let v1 = p.y * inv;
      let u2 = u1 * u1 - v1 * v1;
      let v2 = 2.0 * u1 * v1;
      let u4 = u2 * u2 - v2 * v2;
      let v4 = 2.0 * u2 * v2;
      let u8 = u4 * u4 - v4 * v4;
      let v8 = 2.0 * u4 * v4;
      return vec3f(rho * s * u8, rho * s * v8, zOut);
    }
    case 17u: { // julian — flam3 var31: a log-spiral sector sweep.
      // vp = (power, dist). Exactly ONE rand01 draw per application — the
      // branch pick, matching the CPU closure's single rng() call, so the
      // two stay draw-compatible (the bench pins statistical agreement over
      // the same stream shape, not the same draws). The angle divides by
      // the signed power and the radius exponent by twice it; both are
      // guarded by the resolver's |power| >= 1e-6 floor, so there is no
      // zero divisor to floor here — no EPS, flam3-verbatim.
      let vp = vec2f(slotParam(slotIdx, po), slotParam(slotIdx, po + 1u));
      let t = trunc(abs(vp.x) * rand01(rng));
      let theta = (atan2(p.y, p.x) + 2.0 * PI * t) / vp.x;
      let r = pow(p.x * p.x + p.y * p.y, vp.y / (2.0 * vp.x));
      return vec3f(r * cos(theta), r * sin(theta), p.z);
    }
    case 18u: { // juliascope — julian's machinery, angle sign flipped by
      // branch parity (flam3 var33): even branches keep +atan2, odd ones
      // flip to −atan2, both divided by power. One rand01 draw, like julian.
      let vp = vec2f(slotParam(slotIdx, po), slotParam(slotIdx, po + 1u));
      let t = u32(trunc(abs(vp.x) * rand01(rng)));
      let a = atan2(p.y, p.x);
      let theta = (2.0 * PI * f32(t) + select(a, -a, (t & 1u) == 1u)) / vp.x;
      let r = pow(p.x * p.x + p.y * p.y, vp.y / (2.0 * vp.x));
      return vec3f(r * cos(theta), r * sin(theta), p.z);
    }
    case 19u: { // curl — the complex reciprocal (x+iy) / (1 + c1·z + c2·z²).
      // flam3 var46 term for term; the divisor carries the kernel's own EPS
      // floor (the spherical/horseshoe convention), taking over from flam3's
      // own 1/0 at the exact (−1, 0) the classic c1 = 1, c2 = 0 map sends
      // the divisor to zero at. No RNG.
      let vp = vec2f(slotParam(slotIdx, po), slotParam(slotIdx, po + 1u));
      let re = 1.0 + vp.x * p.x + vp.y * (p.x * p.x - p.y * p.y);
      let im = vp.x * p.y + 2.0 * vp.y * p.x * p.y;
      let r = 1.0 / (re * re + im * im + EPS);
      return vec3f((p.x * re + p.y * im) * r, (p.y * re - p.x * im) * r, p.z);
    }
    case 20u: { // bipolar — flam3 var55; shift is the lane's bipolar_shift.
      let shift = slotParam(slotIdx, po);
      let r2 = dot(p.xy, p.xy);
      let t = r2 + 1.0;
      var y = 0.5 * atan2(2.0 * p.y, r2 - 1.0) - 0.5 * PI * shift;
      if (y > 0.5 * PI) {
        let d = y + 0.5 * PI;
        y = -0.5 * PI + d - trunc(d / PI) * PI;
      } else if (y < -0.5 * PI) {
        let d = 0.5 * PI - y;
        y = 0.5 * PI - (d - trunc(d / PI) * PI);
      }
      let numerator = t + 2.0 * p.x;
      let denominator = t - 2.0 * p.x;
      var logRatio: f32;
      if (numerator > 0.0 && denominator > 0.0) {
        logRatio = log(numerator / denominator);
      } else {
        // Shared CPU/GPU exact-focus extension. 1e-30 stays normal on f32
        // devices, avoiding implementation-dependent subnormal flushing.
        logRatio = log(max(numerator, ${BIPOLAR_SAFE_TERM})) - log(max(denominator, ${BIPOLAR_SAFE_TERM}));
      }
      return vec3f(
        (0.5 / PI) * logRatio,
        (2.0 / PI) * y,
        p.z,
      );
    }
    case 21u: { // diamond — flam3 var11, xy-plane with z carried.
      let r = length(p.xy);
      let invR = select(0.0, 1.0 / r, r > 0.0);
      return vec3f(p.x * invR * cos(r), p.y * invR * sin(r), p.z);
    }
    case 22u: { // ex — flam3 var12, xy-plane with z carried.
      let r = length(p.xy);
      let a = atan2(p.x, p.y);
      let n0 = sin(a + r);
      let n1 = cos(a - r);
      let m0 = n0 * n0 * n0 * r;
      let m1 = n1 * n1 * n1 * r;
      return vec3f(m0 + m1, m0 - m1, p.z);
    }
    case 23u: { // pdj — flam3 var24; pdj.xzw = a/b/c, pdj.w = d.
      let pdj = vec4f(
        slotParam(slotIdx, po),
        slotParam(slotIdx, po + 1u),
        slotParam(slotIdx, po + 2u),
        slotParam(slotIdx, po + 3u),
      );
      return vec3f(
        sin(pdj.x * p.y) - cos(pdj.y * p.x),
        sin(pdj.z * p.x) - cos(pdj.w * p.y),
        p.z,
      );
    }
    case 24u: { // rings — flam3 var21; ringsDx = rowX.w² + EPS.
      let radius = length(p.xy);
      let d = radius + ringsDx;
      let ringRadius = d - trunc(d / (2.0 * ringsDx)) * (2.0 * ringsDx) - ringsDx + radius * (1.0 - ringsDx);
      let invR = select(0.0, 1.0 / radius, radius > 0.0);
      return vec3f(p.y * invR * ringRadius, p.x * invR * ringRadius, p.z);
    }
    case 25u: { // fisheye — flam3 var16, written (y, x) exactly as flam3 does.
      let r = 2.0 / (length(p.xy) + 1.0);
      return vec3f(r * p.y, r * p.x, p.z);
    }
    case 26u: { // waves — flam3 var15 on the slot's own pre-affine: c10 =
      // rowX.y, c11 = rowY.y, c20 = rowX.w, c21 = rowY.w (rings' live-read
      // coupling, widened to the y column and both translations).
      let c10 = slots[slotIdx].rowX.y;
      let c11 = slots[slotIdx].rowY.y;
      let c20 = slots[slotIdx].rowX.w;
      let c21 = slots[slotIdx].rowY.w;
      let dx2 = 1.0 / (c20 * c20 + FLAM3_EPS);
      let dy2 = 1.0 / (c21 * c21 + FLAM3_EPS);
      return vec3f(p.x + c10 * sin(p.y * dx2), p.y + c11 * sin(p.x * dy2), p.z);
    }
    case 27u: { // gaussian_blur — flam3 var35: FIVE draws, angle first.
      let ang = rand01(rng) * 2.0 * PI;
      let r = rand01(rng) + rand01(rng) + rand01(rng) + rand01(rng) - 2.0;
      return vec3f(r * cos(ang), r * sin(ang), p.z);
    }
    case 28u: { // rectangles — flam3 var40; pool (x, y), 0 passes an axis.
      let rx = slotParam(slotIdx, po);
      let ry = slotParam(slotIdx, po + 1u);
      var ox = p.x;
      var oy = p.y;
      if (rx != 0.0) {
        ox = (2.0 * floor(p.x / rx) + 1.0) * rx - p.x;
      }
      if (ry != 0.0) {
        oy = (2.0 * floor(p.y / ry) + 1.0) * ry - p.y;
      }
      return vec3f(ox, oy, p.z);
    }
    case 29u: { // blur — flam3 var34: TWO draws, angle then radius.
      let ang = rand01(rng) * 2.0 * PI;
      let r = rand01(rng);
      return vec3f(r * cos(ang), r * sin(ang), p.z);
    }
    case 30u: { // cylinder — flam3 var29.
      return vec3f(sin(p.x), p.y, p.z);
    }
    case 31u: { // hyperbolic — flam3 var10; planar zero at the origin.
      let r = length(p.xy);
      if (r == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      let d = r + FLAM3_EPS;
      return vec3f(p.x / r / d, p.y / r * d, p.z);
    }
    case 32u: { // rings2 — flam3 var26; pool (dx = val² + EPS). flam3's
      // (int) cast is x86's: out of range (or NaN) is INT_MIN, which WGSL's
      // saturating f32→i32 would not give, so it is spelled out.
      let dx = slotParam(slotIdx, po);
      let r = length(p.xy);
      if (r == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      let q = (r + dx) / (2.0 * dx);
      let n = select(-2147483648.0, trunc(q), q < 2147483648.0 && q >= -2147483648.0);
      let R = r - 2.0 * dx * n + r * (1.0 - dx);
      return vec3f(p.x / r * R, p.y / r * R, p.z);
    }
    case 33u: { // eyefish — flam3 var27, unswapped (x, y).
      let r = 2.0 / (length(p.xy) + 1.0);
      return vec3f(r * p.x, r * p.y, p.z);
    }
    case 34u: { // radial_blur — flam3 var36; pool (spin, zoom). FOUR draws.
      // flam3 scales the pseudo-gaussian by the weight and never the output,
      // so the lane returns its contribution over laneWeight (the loop
      // multiplies it back).
      let spin = slotParam(slotIdx, po);
      let zoom = slotParam(slotIdx, po + 1u);
      let rndG = laneWeight * (rand01(rng) + rand01(rng) + rand01(rng) + rand01(rng) - 2.0);
      let ra = length(p.xy);
      let a = select(atan2(p.y, p.x), 0.0, ra == 0.0) + spin * rndG;
      let rz = zoom * rndG - 1.0;
      return vec3f((ra * cos(a) + rz * p.x) / laneWeight, (ra * sin(a) + rz * p.y) / laneWeight, p.z);
    }
    case 35u: { // perspective — flam3 var30; pool (dist, vsin, vfcos); the
      // pole dist = y·vsin takes planar zero.
      let dist = slotParam(slotIdx, po);
      let vsin = slotParam(slotIdx, po + 1u);
      let vfcos = slotParam(slotIdx, po + 2u);
      let d = dist - p.y * vsin;
      if (d == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      let t = 1.0 / d;
      return vec3f(dist * p.x * t, vfcos * p.y * t, p.z);
    }
    case 36u: { // exponential — flam3 var18.
      let ex = exp(p.x - 1.0);
      let ey = PI * p.y;
      return vec3f(ex * cos(ey), ex * sin(ey), p.z);
    }
    case 37u: { // noise — flam3 var31: TWO draws, angle then radius.
      let ang = rand01(rng) * 2.0 * PI;
      let r = rand01(rng);
      return vec3f(p.x * r * cos(ang), p.y * r * sin(ang), p.z);
    }
    case 38u: { // super_shape — flam3 var50; pool (pm_4, n2, n3, rnd, holes,
      // pneg1_n1), flam3's precalc run once on the CPU. ONE draw, taken even
      // at rnd 0 and at the origin; the / r pole takes planar zero.
      let pm4 = slotParam(slotIdx, po);
      let n2 = slotParam(slotIdx, po + 1u);
      let n3 = slotParam(slotIdx, po + 2u);
      let rnd = slotParam(slotIdx, po + 3u);
      let holes = slotParam(slotIdx, po + 4u);
      let pneg1N1 = slotParam(slotIdx, po + 5u);
      let u = rand01(rng);
      let r = length(p.xy);
      if (r == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      let theta = pm4 * atan2(p.y, p.x) + 0.25 * PI;
      let t1 = flam3Pow(abs(cos(theta)), n2);
      let t2 = flam3Pow(abs(sin(theta)), n3);
      let k = (rnd * u + (1.0 - rnd) * r - holes) * flam3Pow(t1 + t2, pneg1N1) / r;
      return vec3f(k * p.x, k * p.y, p.z);
    }
    case 39u: { // fan — flam3 var22 on the slot's own pre-affine translation:
      // c20 = rowX.w, c21 = rowY.w. a = atan2(x, y), flam3's
      // swapped precalc_atan; C's fmod (sign of the dividend) spelled out.
      let c20 = slots[slotIdx].rowX.w;
      let dy = slots[slotIdx].rowY.w;
      let dx = PI * (c20 * c20 + FLAM3_EPS);
      let dx2 = 0.5 * dx;
      let r = length(p.xy);
      if (r == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      var a = atan2(p.x, p.y);
      let q = a + dy;
      let m = q - trunc(q / dx) * dx;
      a += select(dx2, -dx2, m > dx2);
      return vec3f(r * cos(a), r * sin(a), p.z);
    }
    case 40u: { // power — flam3 var19: r^sina·(cosa, sina), sina = x/r,
      // cosa = y/r; planar zero at the origin.
      let r = length(p.xy);
      if (r == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      let sina = p.x / r;
      let rr = flam3Pow(r, sina);
      return vec3f(rr * (p.y / r), rr * sina, p.z);
    }
    case 41u: { // bent — flam3 var14: negative x doubles, negative y halves.
      return vec3f(select(p.x, p.x * 2.0, p.x < 0.0), select(p.y, p.y / 2.0, p.y < 0.0), p.z);
    }
    case 42u: { // cross — flam3 var48; flam3's EPS keeps the diagonals finite.
      let s = p.x * p.x - p.y * p.y;
      let r = sqrt(1.0 / (s * s + FLAM3_EPS));
      return vec3f(p.x * r, p.y * r, p.z);
    }
    case 43u: { // cosine — flam3 var20.
      let a = p.x * PI;
      return vec3f(cos(a) * cosh(p.y), -sin(a) * sinh(p.y), p.z);
    }
    case 44u: { // popcorn — flam3 var17 on the slot's own pre-affine translation:
      // c20 = rowX.w, c21 = rowY.w.
      let c20 = slots[slotIdx].rowX.w;
      let c21 = slots[slotIdx].rowY.w;
      return vec3f(p.x + c20 * sin(tan(3.0 * p.y)), p.y + c21 * sin(tan(3.0 * p.x)), p.z);
    }
    case 45u: { // parabola — flam3 var53; pool (height, width). TWO draws,
      // height's first.
      let h = slotParam(slotIdx, po);
      let wd = slotParam(slotIdx, po + 1u);
      let r = length(p.xy);
      let sr = sin(r);
      let ox = h * sr * sr * rand01(rng);
      let oy = wd * cos(r) * rand01(rng);
      return vec3f(ox, oy, p.z);
    }
    case 46u: { // waves2 — flam3 var81; pool (scalex, scaley, freqx, freqy).
      let sx = slotParam(slotIdx, po);
      let sy = slotParam(slotIdx, po + 1u);
      let fx = slotParam(slotIdx, po + 2u);
      let fy = slotParam(slotIdx, po + 3u);
      return vec3f(p.x + sx * sin(p.y * fx), p.y + sy * sin(p.x * fy), p.z);
    }
    case 47u: { // disc2 — flam3 var49; pool (timespi, sinadd, cosadd), the
      // resolver's precalc. a = atan2(x, y), flam3's swapped precalc_atan;
      // C's atan2(0, 0) = 0 is spelled out (WGSL leaves it undefined).
      let timespi = slotParam(slotIdx, po);
      let sinadd = slotParam(slotIdx, po + 1u);
      let cosadd = slotParam(slotIdx, po + 2u);
      let t = timespi * (p.x + p.y);
      let r = select(atan2(p.x, p.y), 0.0, p.x == 0.0 && p.y == 0.0) / PI;
      return vec3f((sin(t) + cosadd) * r, (cos(t) + sinadd) * r, p.z);
    }
    case 48u: { // secant2 — flam3 var46; the lane weight sits INSIDE the
      // cosine, and the loop multiplies the returned (x, 1/cos ± 1) back.
      let cr = cos(laneWeight * length(p.xy));
      let icr = 1.0 / cr;
      return vec3f(p.x, select(icr - 1.0, icr + 1.0, cr < 0.0), p.z);
    }
    case 49u: { // arch — flam3 var41; ONE draw scaled by the lane weight,
      // which the loop multiplies back onto (sin a, sin²a / cos a).
      let a = rand01(rng) * laneWeight * PI;
      let s = sin(a);
      return vec3f(s, s * s / cos(a), p.z);
    }
    case 50u: { // flower — flam3 var51; pool (petals, holes). ONE draw, taken
      // at the pole too; the / r pole takes planar zero.
      let petals = slotParam(slotIdx, po);
      let holes = slotParam(slotIdx, po + 1u);
      let u = rand01(rng);
      let r = length(p.xy);
      if (r == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      let k = (u - holes) * cos(petals * atan2(p.y, p.x)) / r;
      return vec3f(k * p.x, k * p.y, p.z);
    }
    case 51u: { // blob — flam3 var23; pool (low, high, waves). a = atan2(x, y),
      // flam3's swapped precalc_atan; planar zero at the origin.
      let low = slotParam(slotIdx, po);
      let high = slotParam(slotIdx, po + 1u);
      let waves = slotParam(slotIdx, po + 2u);
      let r = length(p.xy);
      if (r == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      let R = r * (low + (high - low) * (0.5 + 0.5 * sin(waves * atan2(p.x, p.y))));
      return vec3f(p.x / r * R, p.y / r * R, p.z);
    }
    case 52u: { // pre_blur — never a lane: the packer lifts it into the slot's
      // preBlurWeight stage (applySlot). Unreachable; the zero sum term.
      return vec3f(0.0, 0.0, p.z);
    }
    case 53u: { // ngon — flam3 var38; pool (sides, power, corners, circle).
      // C's atan2(0, 0) = 0 spelled out; flam3Pow for r² = 0.
      let sides = slotParam(slotIdx, po);
      let power = slotParam(slotIdx, po + 1u);
      let corners = slotParam(slotIdx, po + 2u);
      let circle = slotParam(slotIdx, po + 3u);
      let rf = flam3Pow(dot(p.xy, p.xy), power / 2.0);
      let theta = select(atan2(p.y, p.x), 0.0, p.x == 0.0 && p.y == 0.0);
      let b = 2.0 * PI / sides;
      var phi = theta - b * floor(theta / b);
      if (phi > b / 2.0) {
        phi -= b;
      }
      let amp = (corners * (1.0 / (cos(phi) + FLAM3_EPS) - 1.0) + circle) / (rf + FLAM3_EPS);
      return vec3f(p.x * amp, p.y * amp, p.z);
    }
    case 54u: { // fan2 — flam3 var25; pool (dx = π(x² + EPS), y). a =
      // atan2(x, y) (swapped); flam3's x86 (int) cast spelled out (it
      // overflows at the default x = 0); output sine first, unlike fan.
      let dx = slotParam(slotIdx, po);
      let dy = slotParam(slotIdx, po + 1u);
      let dx2 = 0.5 * dx;
      let r = length(p.xy);
      if (r == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      var a = atan2(p.x, p.y);
      let q = (a + dy) / dx;
      let n = select(-2147483648.0, trunc(q), q < 2147483648.0 && q >= -2147483648.0);
      let t = a + dy - dx * n;
      a += select(dx2, -dx2, t > dx2);
      return vec3f(r * sin(a), r * cos(a), p.z);
    }
    case 55u: { // pie — flam3 var37; pool (slices, rotation, thickness).
      // THREE draws (slice, thickness, radius); flam3's (int) cast spelled
      // out; the input point is not read.
      let slices = slotParam(slotIdx, po);
      let rotation = slotParam(slotIdx, po + 1u);
      let thickness = slotParam(slotIdx, po + 2u);
      let q = rand01(rng) * slices + 0.5;
      let sl = select(-2147483648.0, trunc(q), q < 2147483648.0 && q >= -2147483648.0);
      let a = rotation + 2.0 * PI * (sl + rand01(rng) * thickness) / slices;
      let r = rand01(rng);
      return vec3f(r * cos(a), r * sin(a), p.z);
    }
    case 56u: { // rays — flam3 var44; ONE draw, the lane weight sits inside
      // the angle AND the radius, and the loop multiplies one more back.
      let ang = laneWeight * rand01(rng) * PI;
      let r = laneWeight / (dot(p.xy, p.xy) + FLAM3_EPS);
      let tanr = tan(ang) * r;
      return vec3f(tanr * cos(p.x), tanr * sin(p.y), p.z);
    }
    case 57u: { // tangent — flam3 var42.
      return vec3f(sin(p.x) / cos(p.y), tan(p.y), p.z);
    }
    case 58u: { // blade — flam3 var45; ONE draw scaled by the lane weight;
      // both outputs read x, flam3's quirk.
      let r = rand01(rng) * laneWeight * length(p.xy);
      let s = sin(r);
      let c = cos(r);
      return vec3f(p.x * (c + s), p.x * (c - s), p.z);
    }
    case 59u: { // conic — flam3 var52; pool (eccentricity, holes). ONE draw,
      // taken even at the pole, which is planar zero.
      let e = slotParam(slotIdx, po);
      let holes = slotParam(slotIdx, po + 1u);
      let u = rand01(rng);
      let r = length(p.xy);
      if (r == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      let k = (u - holes) * e / (1.0 + e * p.x / r) / r;
      return vec3f(k * p.x, k * p.y, p.z);
    }
    case 60u: { // split — flam3 var74; pool (xsize, ysize).
      let xs = slotParam(slotIdx, po);
      let ys = slotParam(slotIdx, po + 1u);
      let ox = select(-p.x, p.x, cos(p.y * ys * PI) >= 0.0);
      let oy = select(-p.y, p.y, cos(p.x * xs * PI) >= 0.0);
      return vec3f(ox, oy, p.z);
    }
    case 61u: { // twintrian — flam3 var47; ONE draw scaled by the lane
      // weight. log10(sin²r) + cos r, flam3's badvalue (the -inf of
      // sin r = 0, or a NaN) replaced by -30 — spelled out on sin² > 0,
      // since WGSL's log of 0 is not guaranteed -inf.
      let r = rand01(rng) * laneWeight * length(p.xy);
      let s = sin(r);
      let s2 = s * s;
      let diff = select(-30.0, log2(s2) * LOG10_2 + cos(r), s2 > 0.0);
      return vec3f(p.x * diff, p.x * (diff - s * PI), p.z);
    }
    case 62u: { // bent2 — flam3 var54; pool (x, y), the negative-half factors.
      let bx = slotParam(slotIdx, po);
      let by = slotParam(slotIdx, po + 1u);
      return vec3f(select(p.x, p.x * bx, p.x < 0.0), select(p.y, p.y * by, p.y < 0.0), p.z);
    }
    case 63u: { // wedge_sph — flam3 var79; pool (angle, hole, count, swirl).
      // C's atan2(0, 0) = 0 spelled out; flam3's EPS keeps r finite.
      let angle = slotParam(slotIdx, po);
      let hole = slotParam(slotIdx, po + 1u);
      let count = slotParam(slotIdx, po + 2u);
      let swirl = slotParam(slotIdx, po + 3u);
      let r = 1.0 / (length(p.xy) + FLAM3_EPS);
      var a = select(atan2(p.y, p.x), 0.0, p.x == 0.0 && p.y == 0.0) + swirl * r;
      let c = floor((count * a + PI) / PI * 0.5);
      a = a * (1.0 - angle * count / PI * 0.5) + c * angle;
      let rr = r + hole;
      return vec3f(rr * cos(a), rr * sin(a), p.z);
    }
`;
