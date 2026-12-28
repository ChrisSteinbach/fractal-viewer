/**
 * The rest of the 4D kernel's `applyVariation`: cases 64 and up, the default
 * and the function's close. It continues `flame-gpu-4d-wgsl-variations.ts`;
 * a new case goes here, beside its 3D twin in `flame-gpu-wgsl-warps.ts`.
 */

export const FLAME_GPU_WARPS_4D_WGSL = /* wgsl */ `\
    // flam3 batch 7, the complex-function family (var82..var95), spelled
    // as flam3 spells it. A denominator of exactly 0 (the isolated poles,
    // log's origin) takes the CPU's planar zero; WGSL's 1/0 and log(0) are
    // indeterminate, so the guard is required, not just matched.
    case 64u: { // exp — flam3 var82.
      let e = exp(p.x);
      return vec4f(e * cos(p.y), e * sin(p.y), p.z, p.w);
    }
    case 65u: { // log — flam3 var83; flam3's atan2(y, x).
      let r2 = dot(p.xy, p.xy);
      if (r2 == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      return vec4f(0.5 * log(r2), atan2(p.y, p.x), p.z, p.w);
    }
    case 66u: { // sin — flam3 var84.
      return vec4f(sin(p.x) * cosh(p.y), cos(p.x) * sinh(p.y), p.z, p.w);
    }
    case 67u: { // cos — flam3 var85.
      return vec4f(cos(p.x) * cosh(p.y), -(sin(p.x) * sinh(p.y)), p.z, p.w);
    }
    case 68u: { // tan — flam3 var86.
      let d = cos(2.0 * p.x) + cosh(2.0 * p.y);
      if (d == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let t = 1.0 / d;
      return vec4f(t * sin(2.0 * p.x), t * sinh(2.0 * p.y), p.z, p.w);
    }
    case 69u: { // sec — flam3 var87.
      let d = cos(2.0 * p.x) + cosh(2.0 * p.y);
      if (d == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let t = 2.0 / d;
      return vec4f(t * cos(p.x) * cosh(p.y), t * sin(p.x) * sinh(p.y), p.z, p.w);
    }
    case 70u: { // csc — flam3 var88.
      let d = cosh(2.0 * p.y) - cos(2.0 * p.x);
      if (d == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let t = 2.0 / d;
      return vec4f(t * sin(p.x) * cosh(p.y), -(t * cos(p.x) * sinh(p.y)), p.z, p.w);
    }
    case 71u: { // cot — flam3 var89.
      let d = cosh(2.0 * p.y) - cos(2.0 * p.x);
      if (d == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let t = 1.0 / d;
      return vec4f(t * sin(2.0 * p.x), -(t * sinh(2.0 * p.y)), p.z, p.w);
    }
    case 72u: { // sinh — flam3 var90.
      return vec4f(sinh(p.x) * cos(p.y), cosh(p.x) * sin(p.y), p.z, p.w);
    }
    case 73u: { // cosh — flam3 var91.
      return vec4f(cosh(p.x) * cos(p.y), sinh(p.x) * sin(p.y), p.z, p.w);
    }
    case 74u: { // tanh — flam3 var92.
      let d = cos(2.0 * p.y) + cosh(2.0 * p.x);
      if (d == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let t = 1.0 / d;
      return vec4f(t * sinh(2.0 * p.x), t * sin(2.0 * p.y), p.z, p.w);
    }
    case 75u: { // sech — flam3 var93.
      let d = cos(2.0 * p.y) + cosh(2.0 * p.x);
      if (d == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let t = 2.0 / d;
      return vec4f(t * cos(p.y) * cosh(p.x), -(t * sin(p.y) * sinh(p.x)), p.z, p.w);
    }
    case 76u: { // csch — flam3 var94.
      let d = cosh(2.0 * p.x) - cos(2.0 * p.y);
      if (d == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let t = 2.0 / d;
      return vec4f(t * sinh(p.x) * cos(p.y), -(t * cosh(p.x) * sin(p.y)), p.z, p.w);
    }
    case 77u: { // coth — flam3 var95; +sin 2y, flam3's quirk: coth(x − iy).
      let d = cosh(2.0 * p.x) - cos(2.0 * p.y);
      if (d == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let t = 1.0 / d;
      return vec4f(t * sinh(2.0 * p.x), t * sin(2.0 * p.y), p.z, p.w);
    }
    // flam3 batch 8, the parameterless geometric warps (var43, 56, 57, 61,
    // 62, 64, 66, 70, 72). Every exactly-zero divisor and log(0) takes the
    // CPU's planar zero, guarded because WGSL's 1/0 and log(0) are
    // indeterminate.
    case 78u: { // square — flam3 var43; TWO draws, the input unread.
      let u = rand01(rng) - 0.5;
      return vec4f(u, rand01(rng) - 0.5, p.z, p.w);
    }
    case 79u: { // boarders — flam3 var56; ONE draw, taken first. WGSL's
      // round() is C's rint (ties to even). A lattice point on the shear
      // branch (flam3's 0/0) is planar zero.
      let rnd = round(p.xy);
      let o = p.xy - rnd;
      let u = rand01(rng);
      if (u >= 0.75) {
        return vec4f(o * 0.5 + rnd, p.z, p.w);
      }
      if (abs(o.x) >= abs(o.y)) {
        if (o.x == 0.0) {
          return vec4f(0.0, 0.0, p.z, p.w);
        }
        let sx = select(-0.25, 0.25, o.x >= 0.0);
        return vec4f(o.x * 0.5 + rnd.x + sx, o.y * 0.5 + rnd.y + sx * o.y / o.x, p.z, p.w);
      }
      let sy = select(-0.25, 0.25, o.y >= 0.0);
      return vec4f(o.x * 0.5 + rnd.x + o.x / o.y * sy, o.y * 0.5 + rnd.y + sy, p.z, p.w);
    }
    case 80u: { // butterfly — flam3 var57; flam3's EPS keeps the origin finite.
      let y2 = p.y * 2.0;
      let r = 1.3029400317411197 * sqrt(abs(p.x * p.y) / (FLAM3_EPS + p.x * p.x + y2 * y2));
      return vec4f(r * p.x, r * y2, p.z, p.w);
    }
    case 81u: { // edisc — flam3 var61; the CPU's rounding clamps (sqrt and
      // acos are undefined outside their domains here, not merely NaN).
      let tmp = dot(p.xy, p.xy) + 1.0;
      let tmp2 = 2.0 * p.x;
      let xmax = (sqrt(max(0.0, tmp + tmp2)) + sqrt(max(0.0, tmp - tmp2))) * 0.5;
      let a1 = log(xmax + sqrt(max(0.0, xmax - 1.0)));
      let a2 = -acos(clamp(p.x / xmax, -1.0, 1.0));
      let snv = select(sin(a1), -sin(a1), p.y > 0.0);
      return vec4f(cosh(a2) * cos(a1) / 11.57034632, sinh(a2) * snv / 11.57034632, p.z, p.w);
    }
    case 82u: { // elliptic — flam3 var62; flam3's own radicand clamps, plus
      // the CPU's rounding clamps on the focal radicands.
      let tmp = dot(p.xy, p.xy) + 1.0;
      let x2 = 2.0 * p.x;
      let xmax = 0.5 * (sqrt(max(0.0, tmp + x2)) + sqrt(max(0.0, tmp - x2)));
      let a = p.x / xmax;
      let sb = sqrt(max(0.0, 1.0 - a * a));
      let sx = sqrt(max(0.0, xmax - 1.0));
      let l = log(xmax + sx) / (PI * 0.5);
      return vec4f(atan2(a, sb) / (PI * 0.5), select(-l, l, p.y > 0.0), p.z, p.w);
    }
    case 83u: { // foci — flam3 var64; poles (0, 2kπ) are planar zero.
      // flam3's denominator e^x/2 + e^-x/2 - cos y IS cosh x - cos y,
      // computed here as 2·sinh²(x/2) + 2·sin²(y/2): the same value with
      // no cancellation. Spelled flam3's way, near the pole it subtracts
      // two numbers within f32 rounding of 1, and SwiftShader's cos
      // (absolute error up to 2^-11, as Vulkan allows) moved bench density
      // TV from 0.007 to 0.029 by itself. The numerators flam3's way,
      // e^x/2 - e^-x/2 = sinh x. Past |x| = 40 the CPU's double value is
      // (sign x, 0) to far below f32's precision, written so directly
      // rather than through f32's sinh overflow near 89.
      if (abs(p.x) > 40.0) {
        return vec4f(sign(p.x), 0.0, p.z, p.w);
      }
      let sh = sinh(0.5 * p.x);
      let sn = sin(0.5 * p.y);
      let d = 2.0 * (sh * sh + sn * sn);
      if (d == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let t = 1.0 / d;
      return vec4f(t * sinh(p.x), t * sin(p.y), p.z, p.w);
    }
    case 84u: { // loonie — flam3 var66; the lane weight sets the circle,
      // and the contribution comes back over it.
      let r2 = dot(p.xy, p.xy);
      let w2 = laneWeight * laneWeight;
      if (r2 >= w2) {
        return p;
      }
      if (r2 == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let r = sqrt(w2 / r2 - 1.0);
      return vec4f(r * p.x, r * p.y, p.z, p.w);
    }
    case 85u: { // polar2 — flam3 var70; flam3's swapped atan2(x, y).
      let r2 = dot(p.xy, p.xy);
      if (r2 == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      return vec4f(atan2(p.x, p.y) / PI, log(r2) / (2.0 * PI), p.z, p.w);
    }
    case 86u: { // scry — flam3 var72; flam3 never multiplies by the weight,
      // so the lane returns its value over laneWeight.
      let t = dot(p.xy, p.xy);
      let d = sqrt(t) * (t + 1.0 / (laneWeight + FLAM3_EPS));
      if (d == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let r = 1.0 / d / laneWeight;
      return vec4f(p.x * r, p.y * r, p.z, p.w);
    }
    // flam3 batch 9, the light-parameter warps (var58, 63, 68, 75, 76, 80,
    // 97), each reading its own pool tuple; whorl and flux also read the
    // lane weight. Every exact-zero divisor and log(0) takes the CPU's
    // planar zero, and atan2(0, 0) (undefined in WGSL) is C's 0 spelled out.
    case 87u: { // cell — flam3 var58; pool (size). The cell index stays
      // f32 (flam3's int cast only differs past 2^31 cells); y negated, as
      // flam3 writes it.
      let size = slotParam(slotIdx, po);
      if (size == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      var c = floor(p.xy / size);
      let dxy = p.xy - c * size;
      c = select(-(2.0 * c + 1.0), c * 2.0, c >= vec2f(0.0));
      return vec4f(dxy.x + c.x * size, -(dxy.y + c.y * size), p.z, p.w);
    }
    case 88u: { // escher — flam3 var63; pool (beta). z^(vc + i·vd).
      let beta = slotParam(slotIdx, po);
      let vc = 0.5 * (1.0 + cos(beta));
      let vd = 0.5 * sin(beta);
      let r2 = dot(p.xy, p.xy);
      if (r2 == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let a = atan2(p.y, p.x);
      let lnr = 0.5 * log(r2);
      let m = exp(vc * lnr - vd * a);
      let n = vc * a + vd * lnr;
      return vec4f(m * cos(n), m * sin(n), p.z, p.w);
    }
    case 89u: { // modulus — flam3 var68; pool (x, y). WGSL's f32 % is C's
      // truncated fmod; a zero half-width is the CPU's 0.
      let m = vec2f(slotParam(slotIdx, po), slotParam(slotIdx, po + 1u));
      let r = 2.0 * m;
      let hi = select(-m + (p.xy + m) % r, vec2f(0.0), r == vec2f(0.0));
      let lo = select(m - (m - p.xy) % r, vec2f(0.0), r == vec2f(0.0));
      let q = select(select(p.xy, lo, p.xy < -m), hi, p.xy > m);
      return vec4f(q, p.z, p.w);
    }
    case 90u: { // splits — flam3 var75; pool (x, y).
      let s = vec2f(slotParam(slotIdx, po), slotParam(slotIdx, po + 1u));
      return vec4f(select(p.xy - s, p.xy + s, p.xy >= vec2f(0.0)), p.z, p.w);
    }
    case 91u: { // stripes — flam3 var76; pool (space, warp).
      let space = slotParam(slotIdx, po);
      let warp = slotParam(slotIdx, po + 1u);
      let roundx = floor(p.x + 0.5);
      let offsetx = p.x - roundx;
      return vec4f(offsetx * (1.0 - space) + roundx, p.y + offsetx * offsetx * warp, p.z, p.w);
    }
    case 92u: { // whorl — flam3 var80; pool (inside, outside); the lane
      // weight sets the circle and the contribution comes back over it.
      let inside = slotParam(slotIdx, po);
      let outside = slotParam(slotIdx, po + 1u);
      let r = length(p.xy);
      let d = laneWeight - r;
      if (d == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let a = select(atan2(p.y, p.x), 0.0, r == 0.0) + select(outside, inside, r < laneWeight) / d;
      return vec4f(r * cos(a), r * sin(a), p.z, p.w);
    }
    case 93u: { // flux — flam3 var97; pool (spread); bipolar about
      // (±laneWeight, 0), the contribution back over the lane weight.
      let k = 2.0 + slotParam(slotIdx, po);
      let xpw = p.x + laneWeight;
      let xmw = p.x - laneWeight;
      let den = sqrt(p.y * p.y + xmw * xmw);
      if (den == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let avgr = k * sqrt(sqrt(p.y * p.y + xpw * xpw) / den);
      let ap = select(atan2(p.y, xpw), 0.0, p.y == 0.0 && xpw == 0.0);
      let avga = (atan2(p.y, xmw) - ap) * 0.5;
      return vec4f(avgr * cos(avga), avgr * sin(avga), p.z, p.w);
    }
    // flam3 batch 10, the heavy-parameter warps (var59, 60, 65, 69, 71, 73,
    // 77, 78, 96, 98), each reading its own pool tuple; cpow and
    // wedge_julia take ONE rand01 draw before any pole (the CPU closure's
    // single rng() call), lazysusan reads the lane weight. A zero
    // denominator or log(0) takes the CPU's planar zero.
    case 94u: { // cpow — flam3 var59; pool (r, i, power).
      let cr = slotParam(slotIdx, po);
      let ci = slotParam(slotIdx, po + 1u);
      let power = slotParam(slotIdx, po + 2u);
      let u = rand01(rng);
      let sumsq = dot(p.xy, p.xy);
      if (power == 0.0 || sumsq == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let vc = cr / power;
      let vd = ci / power;
      let a = atan2(p.y, p.x);
      let lnr = 0.5 * log(sumsq);
      let ang = vc * a + vd * lnr + (2.0 * PI / power) * floor(power * u);
      let m = exp(vc * lnr - vd * a);
      return vec4f(m * cos(ang), m * sin(ang), p.z, p.w);
    }
    case 95u: { // curve — flam3 var60; pool (xamp, yamp, xlength, ylength).
      let xamp = slotParam(slotIdx, po);
      let yamp = slotParam(slotIdx, po + 1u);
      let xl = max(slotParam(slotIdx, po + 2u) * slotParam(slotIdx, po + 2u), 1e-20);
      let yl = max(slotParam(slotIdx, po + 3u) * slotParam(slotIdx, po + 3u), 1e-20);
      return vec4f(p.x + xamp * exp(-p.y * p.y / xl), p.y + yamp * exp(-p.x * p.x / yl), p.z, p.w);
    }
    case 96u: { // lazysusan — flam3 var65; pool (space, twist, spin, x, y);
      // the lane weight sets the disc, the value comes back over it.
      let space = slotParam(slotIdx, po);
      let twist = slotParam(slotIdx, po + 1u);
      let spin = slotParam(slotIdx, po + 2u);
      let lx = slotParam(slotIdx, po + 3u);
      let ly = slotParam(slotIdx, po + 4u);
      let px = p.x - lx;
      let py = p.y + ly;
      let r = sqrt(px * px + py * py);
      if (r < laneWeight) {
        let a = select(atan2(py, px), 0.0, r == 0.0) + spin + twist * (laneWeight - r);
        return vec4f(r * cos(a) + lx / laneWeight, r * sin(a) - ly / laneWeight, p.z, p.w);
      }
      if (r == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let k = 1.0 + space / r;
      return vec4f(k * px + lx / laneWeight, k * py - ly / laneWeight, p.z, p.w);
    }
    case 97u: { // oscilloscope — flam3 var69; pool (separation, frequency,
      // amplitude, damping); flam3 branches on damping == 0.
      let sep = slotParam(slotIdx, po);
      let tpf = 2.0 * PI * slotParam(slotIdx, po + 1u);
      let amp = slotParam(slotIdx, po + 2u);
      let damp = slotParam(slotIdx, po + 3u);
      let env = select(exp(-abs(p.x) * damp), 1.0, damp == 0.0);
      let t = amp * env * cos(tpf * p.x) + sep;
      return vec4f(p.x, select(p.y, -p.y, abs(p.y) <= t), p.z, p.w);
    }
    case 98u: { // popcorn2 — flam3 var71; pool (x, y, c).
      let px = slotParam(slotIdx, po);
      let py = slotParam(slotIdx, po + 1u);
      let c = slotParam(slotIdx, po + 2u);
      return vec4f(p.x + px * sin(tan(p.y * c)), p.y + py * sin(tan(p.x * c)), p.z, p.w);
    }
    case 99u: { // separation — flam3 var73; pool (x, xinside, y, yinside).
      let sx = slotParam(slotIdx, po);
      let xin = slotParam(slotIdx, po + 1u);
      let sy = slotParam(slotIdx, po + 2u);
      let yin = slotParam(slotIdx, po + 3u);
      let hx = sqrt(p.x * p.x + sx * sx);
      let hy = sqrt(p.y * p.y + sy * sy);
      return vec4f(
        select(-(hx + p.x * xin), hx - p.x * xin, p.x > 0.0),
        select(-(hy + p.y * yin), hy - p.y * yin, p.y > 0.0),
        p.z, p.w,
      );
    }
    case 100u: { // wedge — flam3 var77; pool (angle, hole, count, swirl);
      // C's atan2(0, 0) = 0 spelled out.
      let angle = slotParam(slotIdx, po);
      let hole = slotParam(slotIdx, po + 1u);
      let count = slotParam(slotIdx, po + 2u);
      let swirl = slotParam(slotIdx, po + 3u);
      let r = length(p.xy);
      var a = select(atan2(p.y, p.x), 0.0, p.x == 0.0 && p.y == 0.0) + swirl * r;
      let c = floor((count * a + PI) / PI * 0.5);
      a = a * (1.0 - angle * count / PI * 0.5) + c * angle;
      let rr = r + hole;
      return vec4f(rr * cos(a), rr * sin(a), p.z, p.w);
    }
    case 101u: { // wedge_julia — flam3 var78; pool (power, dist, count,
      // angle), flam3's precalcs derived here. pow(0, y) is spelled out:
      // WGSL leaves it undefined for y <= 0.
      let power = slotParam(slotIdx, po);
      let dist = slotParam(slotIdx, po + 1u);
      let count = slotParam(slotIdx, po + 2u);
      let angle = slotParam(slotIdx, po + 3u);
      let u = rand01(rng);
      if (power == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let cn = dist / power / 2.0;
      let sumsq = dot(p.xy, p.xy);
      if (sumsq == 0.0 && cn < 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let r = select(pow(sumsq, cn), select(0.0, 1.0, cn == 0.0), sumsq == 0.0);
      let t = trunc(abs(power) * u);
      var a = (select(atan2(p.y, p.x), 0.0, sumsq == 0.0) + 2.0 * PI * t) / power;
      let c = floor((count * a + PI) / PI * 0.5);
      a = a * (1.0 - angle * count / PI * 0.5) + c * angle;
      return vec4f(r * cos(a), r * sin(a), p.z, p.w);
    }
    case 102u: { // auger — flam3 var96; pool (freq, weight, sym, scale).
      let freq = slotParam(slotIdx, po);
      let aw = slotParam(slotIdx, po + 1u);
      let sym = slotParam(slotIdx, po + 2u);
      let scale = slotParam(slotIdx, po + 3u);
      let s = sin(freq * p.x);
      let t = sin(freq * p.y);
      let dy = p.y + aw * (scale * s / 2.0 + abs(p.y) * s);
      let dx = p.x + aw * (scale * t / 2.0 + abs(p.x) * t);
      return vec4f(p.x + sym * (dx - p.x), dy, p.z, p.w);
    }
    case 103u: { // mobius — flam3 var98; pool (re_a, im_a, re_b, im_b,
      // re_c, im_c, re_d, im_d).
      let a = vec2f(slotParam(slotIdx, po), slotParam(slotIdx, po + 1u));
      let b = vec2f(slotParam(slotIdx, po + 2u), slotParam(slotIdx, po + 3u));
      let c = vec2f(slotParam(slotIdx, po + 4u), slotParam(slotIdx, po + 5u));
      let d = vec2f(slotParam(slotIdx, po + 6u), slotParam(slotIdx, po + 7u));
      let reU = a.x * p.x - a.y * p.y + b.x;
      let imU = a.x * p.y + a.y * p.x + b.y;
      let reV = c.x * p.x - c.y * p.y + d.x;
      let imV = c.x * p.y + c.y * p.x + d.y;
      let den = reV * reV + imV * imV;
      if (den == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let radV = 1.0 / den;
      return vec4f(radV * (reU * reV + imU * imV), radV * (imU * reV - reU * imV), p.z, p.w);
    }
    default: {
      return p;
    }
  }
}

`;
