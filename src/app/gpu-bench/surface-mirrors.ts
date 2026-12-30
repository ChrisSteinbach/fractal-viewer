/**
 * The estimators once more in f32, term by term, to tell a query whose answer hangs on
 * rounding from one that the kernel gets wrong.
 */
import { BULB_ITERATIONS } from "../../fractal/bulb-de";
import type { BulbDE } from "../../fractal/bulb-de";
import {
  ESCAPE_TIME_ITERATIONS,
  ESCAPE_TIME_RADIUS,
} from "../../fractal/escape-de";
import type { EscapeDE } from "../../fractal/escape-de";
import { SYM_PLANE_CODE4 } from "../../fractal/escape-de-4d";
import type { EscapeDE4 } from "../../fractal/escape-de-4d";
import type { MengerDE } from "../../fractal/menger-de";
import type { MengerDE4 } from "../../fractal/menger-de-4d";
import { shapeTrapLocalSdf } from "../../fractal/shape-trap";
import type { ResolvedShapeTrap } from "../../fractal/shape-trap";
import { SHAPE_MARCH_SAFETY } from "../../fractal/shapes";
import { SPHAIRAHEDRON_FUDGE } from "../../fractal/sphairahedron";
import { SPHAIRAHEDRON_POLE_FLOOR } from "../../fractal/sphairahedron-fold";
import type { SphairahedronDE } from "../../fractal/sphairahedron-de";
import type { SphairahedronDE4 } from "../../fractal/sphairahedron-de-4d";
import { SYM_PLANE_CODE } from "../../fractal/surface-de-state";
import type { SurfaceGpu4View } from "../../fractal/surface-de-gpu-pack4";
import type { Vec3, Vec4 } from "../../fractal/vec";

/**
 * The bench's f32 twin of `estimateEscapeDistance` — every
 * intermediate `Math.fround`ed, the same duplicated-emulator discipline
 * this file's CPU march emulators already follow (`surfaceCpuMarch` et
 * al.). Comparing this against the f64 oracle in isolation, before either
 * touches the GPU, separates f32-vs-f64 ORBIT divergence (a forward
 * iteration is chaotic — a single clamp-boundary rounding flip early on can
 * send the whole trajectory somewhere else, and unlike the IFS beam
 * estimators there is no min-of-several-chains to absorb it) from actual
 * kernel arithmetic bugs. See `compareSurfaceForwardAgreement`'s doc for how
 * the gap between the two oracles is used.
 *
 * POST REGRESSION CENSUS (the first posted spherefold run): omitting the
 * forward post from this twin excluded 286/700 while the GPU had zero numeric
 * failures — 131/400 uniform, 55/200 bisection and 100/100 origin-cluster
 * queries, all rejected by the BASE twin before any one-ULP neighbor was
 * considered. Applying the authored post below returns that row to 0/700.
 * That class shape proves a stale oracle, not a chaotic spherefold field.
 */
function trapGeometryDistanceF32(
  trap: ResolvedShapeTrap,
  x: number,
  y: number,
  z: number,
  dr: number,
): number {
  const f = Math.fround;
  const localSdf = f(shapeTrapLocalSdf(trap, x, y, z));
  return f(f(f(SHAPE_MARCH_SAFETY) * localSdf) / f(f(trap.invScale) * dr));
}

export function estimateEscapeDistanceF32(
  de: EscapeDE,
  p: Vec3,
  trap: ResolvedShapeTrap | null = null,
): number {
  const f = Math.fround;
  const geometryTrap = trap?.geometry ? trap : null;
  let trapDistance = Infinity;
  // The whole CHAIN, in the kernel's own f32 lanes — one
  // pre-rounded link per slot, cycled `i mod n`.
  const links = de.links.map((link) => ({
    m: link.m.map(f),
    t: link.t.map(f),
    // The escape packer transfers the FORWARD post, unlike the descent
    // cores' inverse-post lanes. Keep it inside this f32 twin too: omitting
    // it makes the stability classifier compare a different authored
    // system against the f64 oracle, then misreport the resulting drift as
    // chaotic-orbit exclusions before the GPU is ever consulted.
    postM: link.postM?.map(f) ?? null,
    postT: link.postT?.map(f) ?? null,
    w: f(link.w),
    g: f(link.derivGrowth),
    kind: link.kind,
    // This LINK's own fold lengths, pre-rounded like everything
    // else here — the squares `EscapeLink` keeps and the kernels' `fold`
    // lane carries. A twin left at the classic 0.25/1/1 does not merely
    // disagree with the oracle on parameterized systems; it makes the
    // ENSEMBLE classifier exclude them, which reads as a chaotic fixture
    // rather than as a stale copy (measured: 251 of 700 queries excluded,
    // past the 20% cap, on a chain whose kernel rows agreed to 4.4e-7).
    wall: f(link.boxLimit),
    mR2: f(link.minRadius2),
    fR2: f(link.fixedRadius2),
  }));
  const n = links.length;
  // The kaleidoscope's query-space wedge fold, ONCE before the orbit —
  // the kernels' foldQuerySector, f32 throughout (its own trig included,
  // which is where this twin and the GPU can legitimately differ by a
  // rounding on a sector boundary; the ensemble classifier absorbs it
  // exactly as it absorbs the orbit's chaos).
  const q: Vec3 = [f(p[0]), f(p[1]), f(p[2])];
  if (de.symmetryOrder > 1) {
    const code = SYM_PLANE_CODE[de.symmetryPlane];
    const a = code === 0 ? q[1] : q[0];
    const b = code === 2 ? q[1] : q[2];
    const sector = f(f(2 * Math.PI) / de.symmetryOrder);
    const turn = f(Math.round(f(Math.atan2(b, a) / sector)) * sector);
    const c = f(Math.cos(turn));
    const s = f(Math.sin(turn));
    const fa = f(f(a * c) + f(b * s));
    const fb = Math.abs(f(f(b * c) - f(a * s)));
    if (code === 0) {
      q[1] = fa;
      q[2] = fb;
    } else if (code === 1) {
      q[0] = fa;
      q[2] = fb;
    } else {
      q[0] = fa;
      q[1] = fb;
    }
  }
  // The chain twist's pre-rounded rows + offset, and the per-eval anchor
  // R·(q + off) — the kernel's params lanes, f32 throughout. Null runs
  // the untwisted lines below verbatim.
  const tm = de.twistM?.map(f) ?? null;
  const tb = de.twistB?.map(f) ?? null;
  let ax = 0;
  let ay = 0;
  let az = 0;
  if (tm !== null && tb !== null) {
    ax = f(f(f(f(tm[0] * q[0]) + f(tm[1] * q[1])) + f(tm[2] * q[2])) + tb[0]);
    ay = f(f(f(f(tm[3] * q[0]) + f(tm[4] * q[1])) + f(tm[5] * q[2])) + tb[1]);
    az = f(f(f(f(tm[6] * q[0]) + f(tm[7] * q[1])) + f(tm[8] * q[2])) + tb[2]);
  }
  let vx = q[0];
  let vy = q[1];
  let vz = q[2];
  let dr = 1;
  let r = f(Math.sqrt(f(f(f(vx * vx) + f(vy * vy)) + f(vz * vz))));
  const fold = (x: number, wall: number): number =>
    f(f(2 * Math.max(-wall, Math.min(wall, x))) - x);
  // A PASS is one full cycle, so the budget is ESCAPE_TIME_ITERATIONS
  // applications OF EACH LINK (escape-de.ts's A PASS IS ONE FULL CYCLE).
  const steps = ESCAPE_TIME_ITERATIONS * n;
  // The ORBIT BAILOUT, not the marching ball: the chain twist grows
  // boundingRadius by its offset's length, and the set is defined
  // against the constant ESCAPE_TIME_RADIUS — the oracle's and the
  // kernel's own test (escape-de.ts's MARCHING BALL paragraph).
  for (let i = 0; i < steps && r <= ESCAPE_TIME_RADIUS; i++) {
    const link = links[i % n];
    const m = link.m;
    const t = link.t;
    let yx = f(f(f(f(m[0] * vx) + f(m[1] * vy)) + f(m[2] * vz)) + t[0]);
    let yy = f(f(f(f(m[3] * vx) + f(m[4] * vy)) + f(m[5] * vz)) + t[1]);
    let yz = f(f(f(f(m[6] * vx) + f(m[7] * vy)) + f(m[8] * vz)) + t[2]);
    let localL = 1;
    // The fold pair sits behind the kernels' own `kind < 4` guard
    // — the two NEGATIVE tests below are exhaustive by negation over
    // {1, 2, 3} alone, so a power link reaching them would run BOTH folds
    // (escape-de.ts's EscapeLinkKind doc names that hazard).
    if (link.kind < 4) {
      if (link.kind !== 2) {
        yx = fold(yx, link.wall);
        yy = fold(yy, link.wall);
        yz = fold(yz, link.wall);
      }
      if (link.kind !== 1) {
        const r2 = f(f(f(yx * yx) + f(yy * yy)) + f(yz * yz));
        const s = f(link.fR2 / Math.max(link.mR2, Math.min(link.fR2, r2)));
        yx = f(yx * s);
        yy = f(yy * s);
        yz = f(yz * s);
        localL = s;
      }
    } else if (link.kind === 4) {
      // The triplex 8th power, term for term against the oracle's own
      // inlined copy — which is `estimateBulbDistanceF32`'s below, since
      // escape-de.ts inlines `variations.ts`'s triplexPow8 character for
      // character the way bulb-de.ts does. Local factor `8·|y|⁷`.
      const a = f(f(yx * yx) + f(yy * yy));
      const z2 = f(yz * yz);
      const r2 = f(a + z2);
      const r4 = f(r2 * r2);
      const nz = f(
        f(
          f(
            f(
              f(f(f(f(128 * z2) * z2) * z2) * z2) -
                f(f(f(f(256 * z2) * z2) * z2) * r2),
            ) + f(f(f(160 * z2) * z2) * r4),
          ) - f(f(f(32 * z2) * r4) * r2),
        ) + f(r4 * r4),
      );
      const s = f(
        f(
          f(
            f(f(f(f(128 * z2) * z2) * z2) * yz) -
              f(f(f(f(192 * z2) * z2) * yz) * r2),
          ) + f(f(f(80 * z2) * yz) * r4),
        ) - f(f(f(8 * yz) * r4) * r2),
      );
      const rho = f(Math.sqrt(a));
      const inv = rho > 0 ? f(1 / rho) : 0;
      const u1 = f(yx * inv);
      const v1 = f(yy * inv);
      const u2 = f(f(u1 * u1) - f(v1 * v1));
      const v2 = f(f(2 * u1) * v1);
      const u4 = f(f(u2 * u2) - f(v2 * v2));
      const v4 = f(f(2 * u2) * v2);
      const u8 = f(f(u4 * u4) - f(v4 * v4));
      const v8 = f(f(2 * u4) * v4);
      yx = f(f(rho * s) * u8);
      yy = f(f(rho * s) * v8);
      yz = nz;
      localL = f(8 * f(f(f(r2 * r2) * r2) * f(Math.sqrt(r2))));
    } else {
      // The quaternion square on span{1, i, j} — local factor `2·|y|`,
      // EXACT rather than a bound (qjulia-de.ts).
      const nx = f(f(f(yx * yx) - f(yy * yy)) - f(yz * yz));
      const ny = f(f(2 * yx) * yy);
      const nz = f(f(2 * yx) * yz);
      localL = f(2 * f(Math.sqrt(f(f(f(yx * yx) + f(yy * yy)) + f(yz * yz)))));
      yx = nx;
      yy = ny;
      yz = nz;
    }
    // P ∘ (w·V) ∘ A, then the Mandelbrot +q offset — the production
    // WGSL's `linkPostForward(L, L.p0.y * y) + q`, term for term. The
    // absent-post arm stays the old value-exact weight fold-in. The
    // CHAIN TWIST wraps the whole sum — v <- R(f(v) + q + off) — the
    // kernel's conditional on escParams.x, f32 row terms throughout.
    let fx: number;
    let fy: number;
    let fz: number;
    if (link.postM !== null && link.postT !== null) {
      const pm = link.postM;
      const pt = link.postT;
      const wx = f(link.w * yx);
      const wy = f(link.w * yy);
      const wz = f(link.w * yz);
      fx = f(f(f(f(pm[0] * wx) + f(pm[1] * wy)) + f(pm[2] * wz)) + pt[0]);
      fy = f(f(f(f(pm[3] * wx) + f(pm[4] * wy)) + f(pm[5] * wz)) + pt[1]);
      fz = f(f(f(f(pm[6] * wx) + f(pm[7] * wy)) + f(pm[8] * wz)) + pt[2]);
    } else {
      fx = f(link.w * yx);
      fy = f(link.w * yy);
      fz = f(link.w * yz);
    }
    if (tm !== null) {
      vx = f(f(f(f(tm[0] * fx) + f(tm[1] * fy)) + f(tm[2] * fz)) + ax);
      vy = f(f(f(f(tm[3] * fx) + f(tm[4] * fy)) + f(tm[5] * fz)) + ay);
      vz = f(f(f(f(tm[6] * fx) + f(tm[7] * fy)) + f(tm[8] * fz)) + az);
    } else {
      vx = f(fx + q[0]);
      vy = f(fy + q[1]);
      vz = f(fz + q[2]);
    }
    dr = f(f(f(link.g * localL) * dr) + 1);
    r = f(Math.sqrt(f(f(f(vx * vx) + f(vy * vy)) + f(vz * vz))));
    if (
      geometryTrap &&
      i >= geometryTrap.geometryLevelMin &&
      i <= geometryTrap.geometryLevelMax
    ) {
      trapDistance = Math.min(
        trapDistance,
        trapGeometryDistanceF32(geometryTrap, vx, vy, vz, dr),
      );
    }
  }
  // The chain's escape law picks the form (escape-de.ts's ESTIMATE
  // FORM paragraph) — `EscapeDE.logEstimate` rides `escParams.w` on the
  // wire, so the twin must read the same flag the kernel does. A fold-only
  // chain keeps the linear quotient bit for bit.
  const escapeDistance = !de.logEstimate
    ? r / dr
    : r <= 1
      ? 0
      : f(f(f(0.5 * r) * f(Math.log(r))) / dr);
  return geometryTrap ? Math.min(escapeDistance, trapDistance) : escapeDistance;
}

/**
 * The two coordinate axes each {@link SYM_PLANE_CODE4} names —
 * `escape-de-4d.ts`'s own `PLANE_AXES`, indexed by the code that module
 * puts on the wire, so this table and the kernel's `foldQuerySector4`
 * decode read off the same list.
 *
 * It is NOT `SYM_PLANE_CODE`'s collapsed 3-value vocabulary, and that is
 * the whole point of the escape4 kaleidoscope fixture: the descents map
 * `xw`/`yw`/`zw` onto `0`/`1`/`2` (sound for them — their kaleidoscope is
 * a swept matrix), where this fold picks its two axes BY NAME and a
 * `w`-plane is exactly the case the 3D gate refuses. Measured: a twin
 * built on the collapsed table excludes 220 of `esc4ChainKaleido`'s 700
 * queries against the shipped 69, and moves NO other row.
 */
const ESCAPE4_PLANE_AXES: readonly (readonly [number, number])[] = [
  [0, 1],
  [0, 2],
  [1, 2],
  [0, 3],
  [1, 3],
  [2, 3],
];

/**
 * The `core: "escape4"` kernel's VIEW LIFT in f32 — the body's
 * `liftEscape4`, `vec4f(pIn, params.w0)` through the packed `rotorInv`
 * rows, where row `i` is `(rot[i], rot[4+i], rot[8+i], rot[12+i])` (the
 * one real transpose, performed by `packEscape4GpuParams`).
 *
 * It is a SEPARATE function from the twin below because the comparator's
 * ULP-neighbor walks ({@link forwardQueryStable},
 * {@link forwardShadowFlipVerified}) perturb the 3D MARCHED point, which
 * is what the kernel is handed — so the lift has to sit inside the
 * closure they call, not outside it, or the neighbourhood being explored
 * would be the wrong one.
 *
 * MEASURED, and each mutation moves exactly the fixture written for it
 * (700 queries per row, ensemble exclusions against the shipped count):
 * dropping the rotor moves `esc4ChainQsquare` 58 -> 276 and
 * `esc4ChainSliceRot` 70 -> 246 and nothing else; dropping `w0` moves
 * `esc4ChainSlice` 44 -> 511 and `esc4ChainSliceRot` 70 -> 535; and
 * adding `w0` to the lifted `w` component AFTER the rotor instead of
 * inside it — the plausible transcription slip that both single-term
 * fixtures survive — is caught by `esc4ChainSliceRot` ALONE, 70 -> 559.
 */
export function liftEscape4F32(view4: SurfaceGpu4View, q: Vec3): Vec4 {
  const f = Math.fround;
  // Rounded copy rather than `.map` — `SurfaceGpu4View.rotor` is an
  // `ArrayLike<number>` (the packer only ever indexes it).
  const rot: number[] = [];
  for (let i = 0; i < 16; i++) rot.push(f(view4.rotor[i]));
  const w0 = f(view4.w0);
  const x = f(q[0]);
  const y = f(q[1]);
  const z = f(q[2]);
  const out: Vec4 = [0, 0, 0, 0];
  for (let i = 0; i < 4; i++) {
    out[i] = f(
      f(f(f(rot[i] * x) + f(rot[4 + i] * y)) + f(rot[8 + i] * z)) +
        f(rot[12 + i] * w0),
    );
  }
  return out;
}

/**
 * The bench's f32 twin of `estimateEscapeDistance4` —
 * {@link estimateEscapeDistanceF32} one dimension up, term for term, with
 * every intermediate `Math.fround`ed. Its job is that twin's exactly:
 * comparing it against the f64 oracle in isolation, before either touches
 * the GPU, separates f32-vs-f64 ORBIT divergence (a forward iteration is
 * chaotic — one clamp-boundary rounding flip early on sends the whole
 * trajectory elsewhere) from actual kernel arithmetic bugs. See
 * `compareSurfaceForwardAgreement`'s doc for how the gap is used.
 *
 * A STALE TWIN DOES NOT DISAGREE — IT MAKES THE ENSEMBLE EXCLUDE
 * EVERYTHING, which reads as a chaotic fixture rather than as a stale
 * copy (the authored-lengths work measured 251 of 700 that way on the 3D
 * leg). So every branch below was mutation-tested against the fixture set,
 * and each
 * mutation moves exactly the row written for it and leaves the others at
 * their shipped count:
 *
 *   mutation                                     row that catches it
 *   omit the link's forward post                 esc4SpherefoldPost
 *                                                  0 -> 290
 *   `x² − y² − z²` for the quaternion square     esc4ChainQsquare
 *     (the 3D restriction, `w` dropped)            58 -> 203
 *   the box fold reflecting x/y/z only           ALL SIX rows
 *                                                  -> 321..407
 *   the descents' collapsed plane code           esc4ChainKaleido
 *                                                  69 -> 220
 *   the linear `r/dr` regardless of              esc4ChainQsquare
 *     `logEstimate`                                58 -> 538
 *
 * (the lift's own two mutations are on {@link liftEscape4F32}). The
 * fourth row is worth reading twice: EVERY fixture is genuinely 4D by
 * that measure, which is what "the escape-time family's 4D half" has to
 * mean before any of the rest is worth checking.
 *
 * There is no `bulb` branch and there cannot be one:
 * `analyzeEscapeSystem4` refuses a triplex power outright (it has no
 * fourth component — `escape-de-4d.ts`'s WHAT LIFTS section), so the
 * `kind < 4` guard's else-arm is the quaternion square alone.
 */
export function estimateEscapeDistance4F32(
  de: EscapeDE4,
  p: Vec4,
  trap: ResolvedShapeTrap | null = null,
): number {
  const f = Math.fround;
  const geometryTrap = trap?.geometry ? trap : null;
  let trapDistance = Infinity;
  // One pre-rounded link per slot, cycled `i mod n` — the 3D twin's own
  // shape, and the same per-LINK fold lengths (the SQUARES, which are the
  // form `EscapeLink4` keeps and the `fold` lane carries).
  const links = de.links.map((link) => ({
    m: link.m.map(f),
    t: link.t.map(f),
    // Forward post rows/translation, matching packSurfaceEscape4GpuMaps.
    // This is part of the orbit the classifier must model, not metadata:
    // dropping it compares an unposted twin with the posted f64 oracle.
    postM: link.postM?.map(f) ?? null,
    postT: link.postT?.map(f) ?? null,
    w: f(link.w),
    g: f(link.derivGrowth),
    kind: link.kind,
    wall: f(link.boxLimit),
    mR2: f(link.minRadius2),
    fR2: f(link.fixedRadius2),
  }));
  const n = links.length;
  // The kaleidoscope's query-space wedge fold, ONCE before the orbit —
  // the kernel's `foldQuerySector4`, f32 throughout (its own trig
  // included, which is where this twin and the GPU can legitimately
  // differ by a rounding on a sector boundary; the ensemble classifier
  // absorbs that exactly as it absorbs the orbit's chaos). The two
  // coordinates outside the plane ride through untouched, so unlike 3D
  // this is a write to two of four lanes rather than a three-way switch.
  const q: Vec4 = [f(p[0]), f(p[1]), f(p[2]), f(p[3])];
  if (de.symmetryOrder > 1) {
    const [ia, ib] = ESCAPE4_PLANE_AXES[SYM_PLANE_CODE4[de.symmetryPlane]];
    const a = q[ia];
    const b = q[ib];
    const sector = f(f(2 * Math.PI) / de.symmetryOrder);
    const turn = f(Math.round(f(Math.atan2(b, a) / sector)) * sector);
    const c = f(Math.cos(turn));
    const s = f(Math.sin(turn));
    q[ia] = f(f(a * c) + f(b * s));
    q[ib] = Math.abs(f(f(b * c) - f(a * s)));
  }
  // The chain twist's pre-rounded SO(4) rows + offset and the per-eval
  // anchor R·(q + off4) — the 3D twin's hoist over four axes, the
  // kernel's 480..559 lanes, f32 throughout. Null runs the untwisted
  // lines below verbatim.
  const tm = de.twistM?.map(f) ?? null;
  const tb = de.twistB?.map(f) ?? null;
  let ax = 0;
  let ay = 0;
  let az = 0;
  let aw = 0;
  if (tm !== null && tb !== null) {
    ax = f(
      f(
        f(f(f(tm[0] * q[0]) + f(tm[1] * q[1])) + f(tm[2] * q[2])) +
          f(tm[3] * q[3]),
      ) + tb[0],
    );
    ay = f(
      f(
        f(f(f(tm[4] * q[0]) + f(tm[5] * q[1])) + f(tm[6] * q[2])) +
          f(tm[7] * q[3]),
      ) + tb[1],
    );
    az = f(
      f(
        f(f(f(tm[8] * q[0]) + f(tm[9] * q[1])) + f(tm[10] * q[2])) +
          f(tm[11] * q[3]),
      ) + tb[2],
    );
    aw = f(
      f(
        f(f(f(tm[12] * q[0]) + f(tm[13] * q[1])) + f(tm[14] * q[2])) +
          f(tm[15] * q[3]),
      ) + tb[3],
    );
  }
  let vx = q[0];
  let vy = q[1];
  let vz = q[2];
  let vw = q[3];
  let dr = 1;
  let r = f(
    Math.sqrt(f(f(f(f(vx * vx) + f(vy * vy)) + f(vz * vz)) + f(vw * vw))),
  );
  const fold = (x: number, wall: number): number =>
    f(f(2 * Math.max(-wall, Math.min(wall, x))) - x);
  // A PASS is one full cycle, so the budget is ESCAPE_TIME_ITERATIONS
  // applications OF EACH LINK — dimension-free, like everything else
  // structural about this orbit (escape-de-4d.ts's THE ORBIT IS
  // DIMENSION-FREE paragraph).
  const steps = ESCAPE_TIME_ITERATIONS * n;
  // The ORBIT BAILOUT, not the marching ball — the 3D twin's rule, whose
  // reasoning is escape-de.ts's MARCHING BALL paragraph.
  for (let i = 0; i < steps && r <= ESCAPE_TIME_RADIUS; i++) {
    const link = links[i % n];
    const m = link.m;
    const t = link.t;
    let yx = f(
      f(f(f(f(m[0] * vx) + f(m[1] * vy)) + f(m[2] * vz)) + f(m[3] * vw)) + t[0],
    );
    let yy = f(
      f(f(f(f(m[4] * vx) + f(m[5] * vy)) + f(m[6] * vz)) + f(m[7] * vw)) + t[1],
    );
    let yz = f(
      f(f(f(f(m[8] * vx) + f(m[9] * vy)) + f(m[10] * vz)) + f(m[11] * vw)) +
        t[2],
    );
    let yw = f(
      f(f(f(f(m[12] * vx) + f(m[13] * vy)) + f(m[14] * vz)) + f(m[15] * vw)) +
        t[3],
    );
    let localL = 1;
    // The fold pair sits behind the kernel's own `kind < 4` guard — the
    // two NEGATIVE tests below are exhaustive by negation over {1, 2, 3}
    // alone, so the quaternion square has to be kept OUT of them rather
    // than added beside them (surface-de-gpu.ts's escape4 body cites the
    // same hazard).
    if (link.kind < 4) {
      if (link.kind !== 2) {
        // The box fold, reflecting the FOURTH axis too — `variations4.ts`
        // treats `w` exactly like a spatial axis.
        yx = fold(yx, link.wall);
        yy = fold(yy, link.wall);
        yz = fold(yz, link.wall);
        yw = fold(yw, link.wall);
      }
      if (link.kind !== 1) {
        // The sphere fold through the FULL 4-radius.
        const r2 = f(f(f(f(yx * yx) + f(yy * yy)) + f(yz * yz)) + f(yw * yw));
        const s = f(link.fR2 / Math.max(link.mR2, Math.min(link.fR2, r2)));
        yx = f(yx * s);
        yy = f(yy * s);
        yz = f(yz * s);
        yw = f(yw * s);
        localL = s;
      }
    } else {
      // The FULL quaternion square `(x²−y²−z²−w², 2xy, 2xz, 2xw)` — the
      // 4D form is the DEFINITION and the 3D one is its `w = 0`
      // restriction. `2·|y|` stays EXACT rather than a bound in either
      // dimension: quaternion norms multiply on the whole algebra, not
      // merely on span{1, i, j}. Computed BEFORE `y` is overwritten,
      // exactly as the kernel orders it.
      localL = f(
        2 *
          f(
            Math.sqrt(
              f(f(f(f(yx * yx) + f(yy * yy)) + f(yz * yz)) + f(yw * yw)),
            ),
          ),
      );
      const nx = f(f(f(f(yx * yx) - f(yy * yy)) - f(yz * yz)) - f(yw * yw));
      const ny = f(f(2 * yx) * yy);
      const nz = f(f(2 * yx) * yz);
      const nw = f(f(2 * yx) * yw);
      yx = nx;
      yy = ny;
      yz = nz;
      yw = nw;
    }
    // The production WGSL's `linkPostForward4(L, L.p0.y * y) + q`, with
    // the same row-major post and f32 operation boundaries. The no-post
    // arm remains the exact pre-existing weight fold-in. The CHAIN TWIST
    // wraps the whole sum — v <- R(f(v) + q + off4) — the kernel's
    // conditional on esc4Params.y, f32 row terms throughout.
    let fx: number;
    let fy: number;
    let fz: number;
    let fw: number;
    if (link.postM !== null && link.postT !== null) {
      const pm = link.postM;
      const pt = link.postT;
      const wx = f(link.w * yx);
      const wy = f(link.w * yy);
      const wz = f(link.w * yz);
      const ww = f(link.w * yw);
      fx = f(
        f(f(f(f(pm[0] * wx) + f(pm[1] * wy)) + f(pm[2] * wz)) + f(pm[3] * ww)) +
          pt[0],
      );
      fy = f(
        f(f(f(f(pm[4] * wx) + f(pm[5] * wy)) + f(pm[6] * wz)) + f(pm[7] * ww)) +
          pt[1],
      );
      fz = f(
        f(
          f(f(f(pm[8] * wx) + f(pm[9] * wy)) + f(pm[10] * wz)) + f(pm[11] * ww),
        ) + pt[2],
      );
      fw = f(
        f(
          f(f(f(pm[12] * wx) + f(pm[13] * wy)) + f(pm[14] * wz)) +
            f(pm[15] * ww),
        ) + pt[3],
      );
    } else {
      fx = f(link.w * yx);
      fy = f(link.w * yy);
      fz = f(link.w * yz);
      fw = f(link.w * yw);
    }
    if (tm !== null) {
      vx = f(
        f(f(f(f(tm[0] * fx) + f(tm[1] * fy)) + f(tm[2] * fz)) + f(tm[3] * fw)) +
          ax,
      );
      vy = f(
        f(f(f(f(tm[4] * fx) + f(tm[5] * fy)) + f(tm[6] * fz)) + f(tm[7] * fw)) +
          ay,
      );
      vz = f(
        f(
          f(f(f(tm[8] * fx) + f(tm[9] * fy)) + f(tm[10] * fz)) + f(tm[11] * fw),
        ) + az,
      );
      vw = f(
        f(
          f(f(f(tm[12] * fx) + f(tm[13] * fy)) + f(tm[14] * fz)) +
            f(tm[15] * fw),
        ) + aw,
      );
    } else {
      vx = f(fx + q[0]);
      vy = f(fy + q[1]);
      vz = f(fz + q[2]);
      vw = f(fw + q[3]);
    }
    dr = f(f(f(link.g * localL) * dr) + 1);
    r = f(
      Math.sqrt(f(f(f(f(vx * vx) + f(vy * vy)) + f(vz * vz)) + f(vw * vw))),
    );
    if (
      geometryTrap &&
      i >= geometryTrap.geometryLevelMin &&
      i <= geometryTrap.geometryLevelMax
    ) {
      // The 4D CPU oracle and kernel both apply the shared 3D trap
      // vocabulary to xyz. This is the signed distance to its w-extrusion,
      // hence remains 1-Lipschitz in the full orbit space.
      trapDistance = Math.min(
        trapDistance,
        trapGeometryDistanceF32(geometryTrap, vx, vy, vz, dr),
      );
    }
  }
  // The chain's escape law picks the form — `EscapeDE4.logEstimate` rides
  // `esc4Params.x` on this core's wire (the 3D core spells the same
  // number `escParams.w`), so the twin must read the flag the kernel
  // reads. In 4D `logEstimate` is true exactly when some link is a
  // quaternion square, the family's only surviving power map.
  const escapeDistance = !de.logEstimate
    ? r / dr
    : r <= 1
      ? 0
      : f(f(f(0.5 * r) * f(Math.log(r))) / dr);
  return geometryTrap ? Math.min(escapeDistance, trapDistance) : escapeDistance;
}

/**
 * The bench's f32 twin of `estimateBulbDistance` — the SIXTH
 * and last copy of that formula (oracle, GLSL value, GLSL hit, WGSL
 * value, WGSL hit, this), written term for term against the oracle with
 * every intermediate `Math.fround`ed and every association matched
 * (JS, WGSL and GLSL all evaluate `a * b * c` left to right, so
 * `128 * z2 * z2 * z2 * z2` is one shape in all four shader/CPU copies).
 * Its job is the escape twin's: comparing it against the f64 oracle in
 * isolation, before either touches the GPU, separates f32-vs-f64 ORBIT
 * divergence from actual kernel arithmetic bugs — and a power-8 orbit
 * multiplies a perturbation by `8r⁷` per step, so it diverges harder than
 * the folds' ~8x (bulb-de.ts's closing warning measured two f64
 * implementations of the SAME map disagreeing about membership on 0.22%
 * of the ball).
 */
export function estimateBulbDistanceF32(de: BulbDE, p: Vec3): number {
  const f = Math.fround;
  const m = de.m.map(f);
  const t = de.t.map(f);
  const sigma = f(de.sigmaMax);
  const bail = f(de.bailout);
  const px = f(p[0]);
  const py = f(p[1]);
  const pz = f(p[2]);
  // y_0 = M p + t.
  const cx = f(f(f(f(m[0] * px) + f(m[1] * py)) + f(m[2] * pz)) + t[0]);
  const cy = f(f(f(f(m[3] * px) + f(m[4] * py)) + f(m[5] * pz)) + t[1]);
  const cz = f(f(f(f(m[6] * px) + f(m[7] * py)) + f(m[8] * pz)) + t[2]);
  // The CHAIN TWIST's composed step affine (bulb-de.ts's CHAIN TWIST
  // paragraph): the packer composes m' = M·R and c0 = M·twistB + t in f64
  // and transfers them f32, so this twin frounds the same composed
  // values — the lanes the kernel reads. Null runs the shipped lines.
  const tsm = de.twistStepM;
  const tsc = de.twistStepC;
  const twisted = tsm !== null && tsc !== null;
  const stepM = twisted ? tsm.map(f) : m;
  const stepCx = twisted
    ? f(
        f(
          f(f(f(stepM[0] * px) + f(stepM[1] * py)) + f(stepM[2] * pz)) +
            f(tsc[0]),
        ),
      )
    : cx;
  const stepCy = twisted
    ? f(
        f(
          f(f(f(stepM[3] * px) + f(stepM[4] * py)) + f(stepM[5] * pz)) +
            f(tsc[1]),
        ),
      )
    : cy;
  const stepCz = twisted
    ? f(
        f(
          f(f(f(stepM[6] * px) + f(stepM[7] * py)) + f(stepM[8] * pz)) +
            f(tsc[2]),
        ),
      )
    : cz;
  let yx = cx;
  let yy = cy;
  let yz = cz;
  let dr = sigma;
  let r2 = f(f(f(yx * yx) + f(yy * yy)) + f(yz * yz));
  let r = f(Math.sqrt(r2));
  for (let i = 0; i < BULB_ITERATIONS && r <= bail; i++) {
    // 8 * (r2*r2*r2*r) * sigma * dr + sigma.
    const r7 = f(f(f(r2 * r2) * r2) * r);
    dr = f(f(f(f(8 * r7) * sigma) * dr) + sigma);
    // triplexPow8, inlined exactly as the oracle inlines it.
    const a = f(f(yx * yx) + f(yy * yy));
    const z2 = f(yz * yz);
    const r4 = f(r2 * r2);
    const vz = f(
      f(
        f(
          f(
            f(f(f(f(128 * z2) * z2) * z2) * z2) -
              f(f(f(f(256 * z2) * z2) * z2) * r2),
          ) + f(f(f(160 * z2) * z2) * r4),
        ) - f(f(f(32 * z2) * r4) * r2),
      ) + f(r4 * r4),
    );
    const s = f(
      f(
        f(
          f(f(f(f(128 * z2) * z2) * z2) * yz) -
            f(f(f(f(192 * z2) * z2) * yz) * r2),
        ) + f(f(f(80 * z2) * yz) * r4),
      ) - f(f(f(8 * yz) * r4) * r2),
    );
    const rho = f(Math.sqrt(a));
    const inv = rho > 0 ? f(1 / rho) : 0;
    const u1 = f(yx * inv);
    const v1 = f(yy * inv);
    const u2 = f(f(u1 * u1) - f(v1 * v1));
    const v2 = f(f(2 * u1) * v1);
    const u4 = f(f(u2 * u2) - f(v2 * v2));
    const v4 = f(f(2 * u2) * v2);
    const u8 = f(f(u4 * u4) - f(v4 * v4));
    const v8 = f(f(2 * u4) * v4);
    const vx = f(f(rho * s) * u8);
    const vy = f(f(rho * s) * v8);
    yx = f(
      f(f(f(f(stepM[0] * vx) + f(stepM[1] * vy)) + f(stepM[2] * vz)) + stepCx),
    );
    yy = f(
      f(f(f(f(stepM[3] * vx) + f(stepM[4] * vy)) + f(stepM[5] * vz)) + stepCy),
    );
    yz = f(
      f(f(f(f(stepM[6] * vx) + f(stepM[7] * vy)) + f(stepM[8] * vz)) + stepCz),
    );
    r2 = f(f(f(yx * yx) + f(yy * yy)) + f(yz * yz));
    r = f(Math.sqrt(r2));
  }
  // The ln|y| clamp below 1 — a converging orbit reaches it, and a
  // negative estimate would march the tracer backwards.
  return r <= 1 ? 0 : f(f(f(0.5 * r) * f(Math.log(r))) / dr);
}

/**
 * The bench's f32 twin of `estimateMengerDistance` — the carve chain's
 * fround mirror (the escape twin's discipline, no orbit to diverge: the
 * carve is bounded work, so this twin's job is isolating f32 realization
 * noise, not chaos). The twist flag mirrors the kernel's skip branch
 * (`packMengerGpuParams`'s trivialTwist lane): flag 0 skips the identity
 * mat-vec value-exactly.
 */
/**
 * The bench's f32 twin of `estimateMengerDistance` — the carve chain's
 * fround mirror (the escape twin's discipline, no orbit to diverge: the
 * carve is bounded work, so this twin's job is isolating f32 realization
 * noise, not chaos). The twist flag mirrors the kernel's skip branch
 * (`packMengerGpuParams`'s trivialTwist lane): flag 0 skips the identity
 * mat-vec value-exactly.
 */
function mengerTwistIsTrivialF64(m: number[], b: number[]): boolean {
  if (m.length === 16) {
    return (
      m[0] === 1 &&
      m[1] === 0 &&
      m[2] === 0 &&
      m[3] === 0 &&
      m[4] === 0 &&
      m[5] === 1 &&
      m[6] === 0 &&
      m[7] === 0 &&
      m[8] === 0 &&
      m[9] === 0 &&
      m[10] === 1 &&
      m[11] === 0 &&
      m[12] === 0 &&
      m[13] === 0 &&
      m[14] === 0 &&
      m[15] === 1 &&
      b[0] === 0 &&
      b[1] === 0 &&
      b[2] === 0 &&
      b[3] === 0
    );
  }
  return (
    m[0] === 1 &&
    m[1] === 0 &&
    m[2] === 0 &&
    m[3] === 0 &&
    m[4] === 1 &&
    m[5] === 0 &&
    m[6] === 0 &&
    m[7] === 0 &&
    m[8] === 1 &&
    b[0] === 0 &&
    b[1] === 0 &&
    b[2] === 0
  );
}

export function estimateMengerDistanceF32(de: MengerDE, p: Vec3): number {
  const f = Math.fround;
  const m = de.twistM.map(f);
  const b = de.twistB.map(f);
  const twist = !mengerTwistIsTrivialF64(m, b);
  const px = f(p[0]);
  const py = f(p[1]);
  const pz = f(p[2]);
  let d = mengerBoxDistanceF32(px, py, pz);
  let qx = px;
  let qy = py;
  let qz = pz;
  let s = 1;
  for (let i = 0; i < de.levels; i++) {
    if (twist) {
      const tx = qx;
      const ty = qy;
      const tz = qz;
      qx = f(f(f(f(m[0] * tx) + f(m[1] * ty)) + f(m[2] * tz)) + b[0]);
      qy = f(f(f(f(m[3] * tx) + f(m[4] * ty)) + f(m[5] * tz)) + b[1]);
      qz = f(f(f(f(m[6] * tx) + f(m[7] * ty)) + f(m[8] * tz)) + b[2]);
    }
    const ax = f(mengerSawtoothF32(f(f(qx * s)))) - 1;
    const ay = f(mengerSawtoothF32(f(f(qy * s)))) - 1;
    const az = f(mengerSawtoothF32(f(f(qz * s)))) - 1;
    s = f(s * 3);
    const rx = f(Math.abs(f(f(1 - f(3 * Math.abs(ax))))));
    const ry = f(Math.abs(f(f(1 - f(3 * Math.abs(ay))))));
    const rz = f(Math.abs(f(f(1 - f(3 * Math.abs(az))))));
    const da = f(Math.max(rx, ry));
    const db = f(Math.max(ry, rz));
    const dc = f(Math.max(rz, rx));
    const c = f(f(f(Math.min(da, Math.min(db, dc))) - 1) / s);
    if (c > d) {
      d = c;
    }
  }
  return d;
}

/**
 * The bench's f32 twin of `estimateMengerDistance`'s helpers, frounded
 * exactly as the twin calls them.
 */
function mengerSawtoothF32(x: number): number {
  return Math.fround(x - 2 * Math.floor(x / 2));
}

function mengerBoxDistanceF32(px: number, py: number, pz: number): number {
  const f = Math.fround;
  const qx = f(Math.abs(px) - 1);
  const qy = f(Math.abs(py) - 1);
  const qz = f(Math.abs(pz) - 1);
  const mx = f(Math.max(qx, 0));
  const my = f(Math.max(qy, 0));
  const mz = f(Math.max(qz, 0));
  return f(
    f(Math.sqrt(f(f(f(mx * mx) + f(my * my)) + f(mz * mz)))) +
      f(Math.min(Math.max(qx, Math.max(qy, qz)), 0)),
  );
}

/** sdBox(p, 1) in R4, frounded — the 4D twin's own box helper. */
function mengerBoxDistance4F32(
  qx: number,
  qy: number,
  qz: number,
  qw: number,
): number {
  const f = Math.fround;
  const ax = f(Math.abs(qx) - 1);
  const ay = f(Math.abs(qy) - 1);
  const az = f(Math.abs(qz) - 1);
  const aw = f(Math.abs(qw) - 1);
  const mx = f(Math.max(ax, 0));
  const my = f(Math.max(ay, 0));
  const mz = f(Math.max(az, 0));
  const mw = f(Math.max(aw, 0));
  return f(
    f(Math.sqrt(f(f(f(f(mx * mx) + f(my * my)) + f(mz * mz)) + f(mw * mw)))) +
      f(Math.min(Math.max(Math.max(ax, ay), Math.max(az, aw)), 0)),
  );
}

/**
 * The f32 twin one dimension up: the rotor lift (frounded rows, the
 * packer's transpose dance — the kernel's own `dot(row, v)` realization,
 * rows of the TRANSPOSED pose rotor) then the 4D carve chain, frounded
 * per op. `liftEscape4F32` is the escape twin's own lift; this inlines
 * the same product so the twin and the composed f64 oracle apply the
 * same matrix.
 */
export function estimateMengerDistance4F32(
  de: MengerDE4,
  p: Vec3,
  view4: SurfaceGpu4View,
): number {
  const f = Math.fround;
  const rot = view4.rotor;
  const w0 = f(view4.w0);
  const px = f(p[0]);
  const py = f(p[1]);
  const pz = f(p[2]);
  // The lift: the pose rotor's TRANSPOSE applied to vec4f(p, w0),
  // frounded per multiply-add — the kernel's dot(row, v) realization.
  const qx0 = f(
    f(f(f(rot[0] * px) + f(rot[4] * py)) + f(rot[8] * pz)) + f(rot[12] * w0),
  );
  const qy0 = f(
    f(f(f(rot[1] * px) + f(rot[5] * py)) + f(rot[9] * pz)) + f(rot[13] * w0),
  );
  const qz0 = f(
    f(f(f(rot[2] * px) + f(rot[6] * py)) + f(rot[10] * pz)) + f(rot[14] * w0),
  );
  const qw0 = f(
    f(f(f(rot[3] * px) + f(rot[7] * py)) + f(rot[11] * pz)) + f(rot[15] * w0),
  );
  const m = de.twistM.map(f);
  const b = de.twistB.map(f);
  const twist = !mengerTwistIsTrivialF64(m, b);
  let qx = qx0;
  let qy = qy0;
  let qz = qz0;
  let qw = qw0;
  let d = mengerBoxDistance4F32(qx, qy, qz, qw);
  let s = 1;
  for (let i = 0; i < de.levels; i++) {
    if (twist) {
      const tx = qx;
      const ty = qy;
      const tz = qz;
      const tw = qw;
      qx = f(
        f(
          f(f(f(f(m[0] * tx) + f(m[1] * ty)) + f(m[2] * tz)) + f(m[3] * tw)) +
            b[0],
        ),
      );
      qy = f(
        f(
          f(f(f(f(m[4] * tx) + f(m[5] * ty)) + f(m[6] * tz)) + f(m[7] * tw)) +
            b[1],
        ),
      );
      qz = f(
        f(
          f(f(f(f(m[8] * tx) + f(m[9] * ty)) + f(m[10] * tz)) + f(m[11] * tw)) +
            b[2],
        ),
      );
      qw = f(
        f(
          f(
            f(f(f(m[12] * tx) + f(m[13] * ty)) + f(m[14] * tz)) + f(m[15] * tw),
          ) + b[3],
        ),
      );
    }
    const ax = f(mengerSawtoothF32(f(f(qx * s)))) - 1;
    const ay = f(mengerSawtoothF32(f(f(qy * s)))) - 1;
    const az = f(mengerSawtoothF32(f(f(qz * s)))) - 1;
    const aw = f(mengerSawtoothF32(f(f(qw * s)))) - 1;
    s = f(s * 3);
    const rx = f(Math.abs(f(f(1 - f(3 * Math.abs(ax))))));
    const ry = f(Math.abs(f(f(1 - f(3 * Math.abs(ay))))));
    const rz = f(Math.abs(f(f(1 - f(3 * Math.abs(az))))));
    const rw = f(Math.abs(f(f(1 - f(3 * Math.abs(aw))))));
    const c = f(
      f(
        f(
          Math.max(
            f(Math.min(rx, ry)),
            Math.max(
              f(Math.min(rx, rz)),
              Math.max(
                f(Math.min(rx, rw)),
                Math.max(
                  f(Math.min(ry, rz)),
                  Math.max(f(Math.min(ry, rw)), f(Math.min(rz, rw))),
                ),
              ),
            ),
          ),
        ) - 1,
      ) / s,
    );
    if (c > d) {
      d = c;
    }
  }
  return d;
}

/**
 * The bench's f32 twin of `estimateSphairahedronDistance` — the scan
 * fold's realization-noise instrument, exactly the menger twin's job.
 * Every op frounds (the kernel is f32; the CPU oracle f64), so any gap
 * against the f64 oracle at the same points isolates f32 rounding from
 * kernel arithmetic. The fold is deterministic (a face scan, not an
 * orbit), so a twin row over tolerance is a discontinuity-sized
 * rounding event, not noise — the twin gate uses `surfaceEvalTol` like
 * the carve's, and the pole floor rides frounded relative squares.
 */
export function estimateSphairahedronDistanceF32(
  de: SphairahedronDE,
  p: Vec3,
): number {
  const f = Math.fround;
  const fd = de.faceData;
  const fk = de.faceKind;
  let x = f(p[0]);
  let y = f(p[1]);
  let z = f(p[2]);
  let lambda = 1;
  let passes = 0;
  let capped = false;
  let pole = false;
  const poleFloor2 = f(
    f(SPHAIRAHEDRON_POLE_FLOOR) * f(SPHAIRAHEDRON_POLE_FLOOR),
  );
  for (;;) {
    let moved = false;
    for (let fi = 0; fi < de.faceCount; fi++) {
      const o = fi * 5;
      if (fk[fi] === 0) {
        const dx = f(x - f(fd[o]));
        const dy = f(y - f(fd[o + 1]));
        const dz = f(z - f(fd[o + 2]));
        const d2 = f(f(f(dx * dx) + f(dy * dy)) + f(dz * dz));
        const r = f(fd[o + 3]);
        const r2 = f(r * r);
        const removed = fd[o + 4] === 1 ? d2 > r2 : d2 < r2;
        if (removed) {
          if (d2 < f(poleFloor2 * r2)) {
            pole = true;
            continue;
          }
          const k = f(r2 / d2);
          x = f(f(fd[o]) + f(k * dx));
          y = f(f(fd[o + 1]) + f(k * dy));
          z = f(f(fd[o + 2]) + f(k * dz));
          lambda = f(lambda * k);
          moved = true;
        }
      } else {
        const dd = f(
          f(f(f(f(fd[o]) * x) + f(f(fd[o + 1]) * y)) + f(f(fd[o + 2]) * z)) -
            f(fd[o + 3]),
        );
        if (dd > 0) {
          const twoD = f(2 * dd);
          x = f(x - f(twoD * f(fd[o])));
          y = f(y - f(twoD * f(fd[o + 1])));
          z = f(z - f(twoD * f(fd[o + 2])));
          moved = true;
        }
      }
    }
    passes++;
    if (!moved) break;
    if (passes >= de.foldCap) {
      capped = true;
      break;
    }
  }
  if (pole) return 0;
  void capped;
  // The tile SDF, frounded.
  let best = Infinity;
  for (let piece = 0; piece < de.pieceCount; piece++) {
    const start = de.pieceStart[piece];
    const end = start + de.pieceLength[piece];
    let d = -Infinity;
    for (let t = start; t < end; t++) {
      const o = t * 5;
      let v: number;
      if (de.termKind[t] === 0) {
        const dx = f(x - f(de.termData[o]));
        const dy = f(y - f(de.termData[o + 1]));
        const dz = f(z - f(de.termData[o + 2]));
        v = f(
          Math.sqrt(f(f(f(dx * dx) + f(dy * dy)) + f(dz * dz))) -
            f(de.termData[o + 3]),
        );
        if (de.termData[o + 4] === 0) v = -v;
      } else {
        v = f(
          f(
            f(f(f(de.termData[o]) * x) + f(f(de.termData[o + 1]) * y)) +
              f(f(de.termData[o + 2]) * z),
          ) - f(de.termData[o + 3]),
        );
        if (de.termData[o + 4] === 1) v = -v;
      }
      if (v > d) d = v;
    }
    if (d < best) best = d;
  }
  return f(f(best / Math.abs(lambda)) * f(SPHAIRAHEDRON_FUDGE));
}

/**
 * The bench's f32 twin of `estimateSphaira4Composed` — the 4D fold's
 * realization-noise instrument, the 3D twin behind the same lift the
 * kernel applies (the menger4 twin's discipline).
 */
export function estimateSphaira4ComposedF32(
  de: SphairahedronDE4,
  p: Vec3,
  view4: SurfaceGpu4View,
): number {
  const f = Math.fround;
  const rot = view4.rotor;
  const w0 = f(view4.w0);
  const px = f(p[0]);
  const py = f(p[1]);
  const pz = f(p[2]);
  const lifted: Vec4 = [
    f(f(f(f(rot[0] * px) + f(rot[4] * py)) + f(rot[8] * pz)) + f(rot[12] * w0)),
    f(f(f(f(rot[1] * px) + f(rot[5] * py)) + f(rot[9] * pz)) + f(rot[13] * w0)),
    f(
      f(f(f(rot[2] * px) + f(rot[6] * py)) + f(rot[10] * pz)) + f(rot[14] * w0),
    ),
    f(
      f(f(f(rot[3] * px) + f(rot[7] * py)) + f(rot[11] * pz)) + f(rot[15] * w0),
    ),
  ];
  const fd = de.faceData;
  const fk = de.faceKind;
  let x = lifted[0];
  let y = lifted[1];
  let z = lifted[2];
  let w = lifted[3];
  let lambda = 1;
  let passes = 0;
  let capped = false;
  let pole = false;
  const poleFloor2 = f(
    f(SPHAIRAHEDRON_POLE_FLOOR) * f(SPHAIRAHEDRON_POLE_FLOOR),
  );
  for (;;) {
    let moved = false;
    for (let fi = 0; fi < de.faceCount; fi++) {
      const o = fi * 6;
      if (fk[fi] === 0) {
        const dx = f(x - f(fd[o]));
        const dy = f(y - f(fd[o + 1]));
        const dz = f(z - f(fd[o + 2]));
        const dw = f(w - f(fd[o + 3]));
        const d2 = f(
          f(f(f(dx * dx) + f(dy * dy)) + f(f(dz * dz) + f(dw * dw))),
        );
        const r = f(fd[o + 4]);
        const r2 = f(r * r);
        const removed = fd[o + 5] === 1 ? d2 > r2 : d2 < r2;
        if (removed) {
          if (d2 < f(poleFloor2 * r2)) {
            pole = true;
            continue;
          }
          const k = f(r2 / d2);
          x = f(f(fd[o]) + f(k * dx));
          y = f(f(fd[o + 1]) + f(k * dy));
          z = f(f(fd[o + 2]) + f(k * dz));
          w = f(f(fd[o + 3]) + f(k * dw));
          lambda = f(lambda * k);
          moved = true;
        }
      } else {
        const dd = f(
          f(
            f(f(f(fd[o]) * x) + f(f(fd[o + 1]) * y) + f(f(fd[o + 2]) * z)) +
              f(f(fd[o + 3]) * w),
          ) - f(fd[o + 4]),
        );
        if (dd > 0) {
          const twoD = f(2 * dd);
          x = f(x - f(twoD * f(fd[o])));
          y = f(y - f(twoD * f(fd[o + 1])));
          z = f(z - f(twoD * f(fd[o + 2])));
          w = f(w - f(twoD * f(fd[o + 3])));
          moved = true;
        }
      }
    }
    passes++;
    if (!moved) break;
    if (passes >= de.foldCap) {
      capped = true;
      break;
    }
  }
  if (pole) return 0;
  void capped;
  let best = Infinity;
  for (let piece = 0; piece < de.pieceCount; piece++) {
    const start = de.pieceStart[piece];
    const end = start + de.pieceLength[piece];
    let d = -Infinity;
    for (let t = start; t < end; t++) {
      const o = t * 6;
      let v: number;
      if (de.termKind[t] === 0) {
        const dx = f(x - f(de.termData[o]));
        const dy = f(y - f(de.termData[o + 1]));
        const dz = f(z - f(de.termData[o + 2]));
        const dw = f(w - f(de.termData[o + 3]));
        v = f(
          Math.sqrt(
            f(f(f(dx * dx) + f(dy * dy)) + f(f(dz * dz) + f(dw * dw))),
          ) - f(de.termData[o + 4]),
        );
        if (de.termData[o + 5] === 0) v = -v;
      } else {
        v = f(
          f(
            f(
              f(
                f(f(de.termData[o]) * x) +
                  f(f(de.termData[o + 1]) * y) +
                  f(f(de.termData[o + 2]) * z),
              ) + f(f(de.termData[o + 3]) * w),
            ) - f(de.termData[o + 4]),
          ),
        );
        if (de.termData[o + 5] === 1) v = -v;
      }
      if (v > d) d = v;
    }
    if (d < best) best = d;
  }
  return f(f(best / Math.abs(lambda)) * f(SPHAIRAHEDRON_FUDGE));
}

/**
 * The ENSEMBLE half of the FORWARD-orbit stability classifier
 * (generalized from the escape leg's own by taking the f32
 * evaluator as an argument — the mechanism is formula-agnostic, so the
 * bulb leg reuses this one rather than growing a fourth copy of the
 * ULP-neighbor walk; every word below was measured on the escape orbit
 * and applies unchanged to the power orbit, whose noise growth is `8r⁷`
 * per step rather than the folds' ~8x). The
 * fround twin alone tests ONE f32 realization, and that is measurably
 * not enough: the first real-Iris `--display=:0` run flipped 6 queries
 * the fround-only classifier had called stable (maxAbs 4.1e-1 on
 * escMandelboxRot) while SwiftShader — whose rounding tracks fround
 * closely — flipped none. There is no boundary-proximity predictor to
 * reach for instead: every fold here is C0-CONTINUOUS at its branch
 * boundaries (foldAxis and sphereFoldFactor agree from both sides, only
 * derivatives flip), so passing near one injects only ULP-scale error —
 * a margin classifier built on that model measured 384-400/700
 * exclusions on systems whose GPU rows are ULP-perfect. The real
 * discontinuity is the ESCAPE-DECISION dichotomy: exponential noise
 * growth (~8x/iteration) can flip whether a marginal orbit ever crosses
 * the r > R bailout at all, and dr then differs by orders of magnitude.
 * Which seeds flip is realization-dependent, so the classifier BRACKETS
 * the marginal set empirically: perturb the query by one f32 ULP along
 * each axis in each direction (6 variants + the base) and demand every
 * fround orbit agree with the f64 oracle — an orbit that survives all
 * seven is far from the dichotomy under any faithful f32's noise.
 */
export function forwardQueryStable(
  evalF32: (p: Vec3) => number,
  q: Vec3,
  cpu64: number,
  tol: number,
): boolean {
  if (Math.abs(evalF32(q) - cpu64) > tol / 2) {
    return false;
  }
  for (let axis = 0; axis < 3; axis++) {
    for (const dir of [1, -1]) {
      const p: Vec3 = [q[0], q[1], q[2]];
      const base = Math.fround(p[axis]);
      const step = Math.max(Math.abs(base) * 1.2e-7, 1e-38);
      p[axis] = Math.fround(base + dir * step);
      if (Math.abs(evalF32(p) - cpu64) > tol / 2) {
        return false;
      }
    }
  }
  return true;
}

/**
 * The escape and escape4 legs' BOUNDARY rings — the widened continuation
 * of {@link forwardQueryStable}'s ensemble, added 2026-10-06 after the
 * first real-AMD `bench:surface` run gate-failed both twist-kaleido rows
 * on populations the one-ULP ensemble cannot see
 * (`docs/gpu-bench-surface.md`'s boundary-rings section).
 *
 * THE MEASURED SHAPE: every outlier query on the failing rows was a
 * BISECTION query parked on the DE≈0.02 contour, whose fround twin agreed
 * with the f64 oracle bit for bit AT the query and at ±1 ULP (that is why
 * the ensemble passed it), while the GPU's compiled realization — a
 * handful of fused multiply-adds' worth of arithmetic difference from the
 * twin — landed on the OTHER side of the estimate's own discontinuity.
 * The DE there jumps between "orbit stays bounded, DE ≈ 0" and "orbit
 * escapes at the boundary, DE ≈ 4/3"; which side a realization lands on
 * is a coin flip. The one-ULP ring models input sensitivity; the
 * realization difference is NOT an input perturbation, so the ensemble
 * was blind to it by construction. The rings ask the question at the
 * realization's own scale: does the twin's value at 2, 4 or 8 ULP —
 * the equivalent-input-perturbation size of a legal compiler
 * realization's divergence, measured off the verified flips — still
 * agree with the f64 oracle at full tolerance? A query whose 8-ULP
 * neighborhood has already left the oracle is parked on the
 * discontinuity and excluded BEFORE the GPU is consulted, exactly like
 * the affine4/fold4 legs' bisection-discontinuity exclusions
 * ({@link surface4QueryStable}); the excluded counts stay
 * adapter-independent (the rule is CPU-only), which is what kept the
 * SwiftShader false-failure diagnosis honest.
 *
 * The ladder {2,4,8,16} (not the full 1..16 walk): a discontinuity at j
 * ULP is crossed by the next ring past it, so the ladder catches every
 * boundary at or under 16 ULP at 24 evals per query. Measured against the
 * failing run's own outliers: the full walk and the ladder exclude
 * identical sets on the 3D fixtures, the ladder covers 22/22 of them at
 * K=8 where K=4 covers 20/22 — and the 4D row's three surviving failures
 * needed 16 (their basin boundary sits at 9..15 ULP of equivalent input
 * perturbation; the escape4 kernel's four-wide dots give a compiled
 * realization more contraction surface than the 3D one's, so its
 * divergence reaches further in this currency).
 *
 * The rule is applied to the escape and escape4 legs only, and only to
 * queries the one-ULP ensemble already called stable (a boundary-unstable
 * query is a SUBSET of the widened-unstable set, and the one-ULP count
 * keeps its own cap's semantics unchanged). The bulb leg keeps the
 * un-widened ensemble: its rows gate clean on this adapter class, its
 * exclusion budget is calibrated at the same structural 20% against the
 * un-widened population, and the twisted-bulb work (the bulb core's chain
 * twist) can turn the rings on for its own fixtures with the same
 * argument when it lands.
 */
const FORWARD_BOUNDARY_RINGS: readonly number[] = [2, 4, 8, 16];

/**
 * {@link FORWARD_BOUNDARY_RINGS}' verdict for one query: true when some
 * ring neighbor's fround twin value has left the f64 oracle's FULL
 * tolerance — the query is parked on the estimate's own discontinuity.
 * Full `tol`, not {@link forwardQueryStable}'s `tol / 2`: the rings are
 * modelling realization-scale divergence, and the discontinuity jumps it
 * exists to catch are O(1) against a tolerance of ~8e-4.
 */
export function boundaryRingUnstable(
  evalF32: (p: Vec3) => number,
  q: Vec3,
  cpu64: number,
  tol: number,
): boolean {
  for (const ulps of FORWARD_BOUNDARY_RINGS) {
    for (let axis = 0; axis < 3; axis++) {
      for (const dir of [1, -1]) {
        const p: Vec3 = [q[0], q[1], q[2]];
        const base = Math.fround(p[axis]);
        const step = Math.max(Math.abs(base) * 1.2e-7, 1e-38) * ulps;
        p[axis] = Math.fround(base + dir * step);
        if (Math.abs(evalF32(p) - cpu64) > tol) {
          return true;
        }
      }
    }
  }
  return false;
}
