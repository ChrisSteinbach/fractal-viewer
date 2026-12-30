import type { Affine, SymmetryPlane, Transform } from "./types";
import type { Vec3 } from "./vec";

/**
 * # One affine vocabulary, and where the post-affine does NOT live
 *
 * `composeAffine` composes a {@link Transform}'s OWN affine part
 * (`M = T · R · S · U`) and nothing else. VERDICT, settled when the
 * per-transform post-affine ({@link Transform.post}, flam3's `post=`) was
 * added: it STAYS PRE-POST. Its 16 non-test call sites mean "the map's own
 * affine part" — the chaos game's prepared rows, the inverse descents'
 * base inverses, the eligibility sigmas' pre-post linear part, the
 * guide-cell visualisation — and silently redefining that to include the
 * post would change the meaning of all of them at once. The post is
 * composed at the ENGINE sites that apply it (the step's post stage, the
 * descent's per-map post inverse, the WGSL packers' composed slot rows),
 * each reading `transform.post` directly; nothing here pre-composes it.
 *
 * Shared arithmetic this module owns so the consumers cannot drift:
 * {@link multiply3x3} (row-major product), {@link inverse3x3} (the adjugate
 * form the inverse descents price their base inverses with) and
 * {@link composeLinearAffine} (a linear-only matrix — a kaleidoscope copy
 * rotation — composed with a general affine, the forward post stage
 * `Rot_k ∘ P` the WGSL packers and the descent construction both build).
 */
/**
 * Row-major rotation matrix for intrinsic Euler angles in XYZ order. This
 * reproduces `THREE.Matrix4.makeRotationFromEuler(euler)` with `order = "XYZ"`
 * exactly, so fractals render identically to the original viewer.
 */
export function rotationMatrixXYZ(x: number, y: number, z: number): number[] {
  const a = Math.cos(x);
  const b = Math.sin(x);
  const c = Math.cos(y);
  const d = Math.sin(y);
  const e = Math.cos(z);
  const f = Math.sin(z);

  const ae = a * e;
  const af = a * f;
  const be = b * e;
  const bf = b * f;

  return [
    c * e,
    -c * f,
    d,
    af + be * d,
    ae - bf * d,
    -b * c,
    bf - ae * d,
    be + af * d,
    a * c,
  ];
}

/**
 * Row-major 3x3 rotation by `angle` radians in one of the three w-free
 * coordinate planes — one nonzero Euler angle into {@link rotationMatrixXYZ}
 * gives exactly that, since the other two axes' sin/cos terms all collapse to
 * 0/1. The chaos game rotates a kaleidoscope's copies by it, `surface-de.ts`
 * sweeps the sectors against it and the flame file writes the copies out with
 * it, so that all three mean the same copies. `affine4.ts`'s
 * `symmetryRotation4` is its 4D twin.
 *
 * ## The axis → plane migration, entry for entry
 *
 * `SymmetryParams` named an AXIS before the kaleidoscope went 4D. A simple
 * rotation fixes the orthogonal complement — an axis in 3D, a plane in 4D —
 * so the same three rotations renamed to the planes they turn IN, and each
 * is the SAME matrix it always was:
 *
 *     legacy axis "x"  →  plane "yz"  =  rotationMatrixXYZ(angle, 0, 0)
 *     legacy axis "y"  →  plane "xz"  =  rotationMatrixXYZ(0, angle, 0)
 *     legacy axis "z"  →  plane "xy"  =  rotationMatrixXYZ(0, 0, angle)
 *
 * so every document predating the migration renders bit-identically (pinned
 * by `affine.test.ts`, entry for entry).
 *
 * ## One sign that is NOT `affine4.ts`'s `R_ab`
 *
 * Worth stating outright, because it is a live trap for the 4D generator this
 * vocabulary exists for: `Rotation4`/`rotationMatrix4` define `R_ab(θ)` as
 * rotating `+a` TOWARD `+b`, and "rotation about the `+y` axis" is the
 * right-handed rotation that carries `+z` toward `+x` — i.e. `R_zx(θ)`, which
 * is `R_xz(−θ)`. So of the three:
 *
 *     symmetryRotation("yz", θ) === upper-3x3 of rotationMatrix4({ yz:  θ })
 *     symmetryRotation("xy", θ) === upper-3x3 of rotationMatrix4({ xy:  θ })
 *     symmetryRotation("xz", θ) === upper-3x3 of rotationMatrix4({ xz: −θ })
 *
 * — exactly the `xz: -ry` that `affine4.ts`'s `embedTransform3` already
 * writes when it lifts a 3D Euler triple, for exactly this reason. This
 * function keeps the LEGACY sign in all three planes, because the migration's
 * first phase must not move a single rendered point; a 4D generator built on
 * `rotationMatrix4` has to negate the `xz` angle to agree with it (or adopt
 * this sign), and the tests pin both relations so the choice cannot be made
 * by accident.
 *
 * Throws on a `w`-plane: the 3D chaos game only ever sees w-free planes with
 * twist 0 (`affine4.ts`'s `symmetryIsNonFlat` routes anything else to the 4D
 * path), so reaching here with one is a bug, not a case to degrade.
 */
export function symmetryRotation(
  plane: SymmetryPlane,
  angle: number,
): number[] {
  switch (plane) {
    case "yz":
      return rotationMatrixXYZ(angle, 0, 0);
    case "xz":
      return rotationMatrixXYZ(0, angle, 0);
    case "xy":
      return rotationMatrixXYZ(0, 0, angle);
    default:
      throw new Error(
        `symmetryRotation: "${plane}" mixes w and has no 3x3 — a 4D ` +
          `symmetry plane must route to the 4D path (symmetryIsNonFlat)`,
      );
  }
}

/** Compose a {@link Transform} into an {@link Affine} (`M = T · R · S`). */
export function composeAffine(
  transform: Pick<Transform, "position" | "rotation" | "scale" | "shear">,
): Affine {
  const r = rotationMatrixXYZ(
    transform.rotation[0],
    transform.rotation[1],
    transform.rotation[2],
  );
  const [sx, sy, sz] = transform.scale;
  // Scale each column of R: column c is scaled by scale[c].
  const m = [
    r[0] * sx,
    r[1] * sy,
    r[2] * sz,
    r[3] * sx,
    r[4] * sy,
    r[5] * sz,
    r[6] * sx,
    r[7] * sy,
    r[8] * sz,
  ];
  // Shear: right-multiply by the unit upper-triangular U(shear), giving the
  // full map M = R · diag(scale) · U. With shear [a, b, c]: column 1 gains
  // a·column 0, and column 2 gains b·column 0 + c·column 1 (the *original*
  // column 1, so column 2 is updated before column 1). This is the missing
  // degree of freedom that lets a Transform express any affine map.
  const { shear } = transform;
  if (shear && (shear[0] !== 0 || shear[1] !== 0 || shear[2] !== 0)) {
    const [a, b, c] = shear;
    const c1x = m[1];
    const c1y = m[4];
    const c1z = m[7];
    m[2] += b * m[0] + c * c1x;
    m[5] += b * m[3] + c * c1y;
    m[8] += b * m[6] + c * c1z;
    m[1] += a * m[0];
    m[4] += a * m[3];
    m[7] += a * m[6];
  }
  return { m, t: [...transform.position] };
}

/** The pre-affine channels {@link composeAffine} reads, as plain values —
 * what {@link decomposeAffine} recovers from a general {@link Affine}. */
export interface AffineParts {
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
  shear: Vec3;
}

/** Below this length a Gram-Schmidt column carries no direction, so the
 * decomposition picks an orthogonal one instead (the scale it pairs with
 * is then ~0, so the choice cannot move the recomposed matrix). */
const DEGENERATE_LENGTH = 1e-12;

function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function unit3(v: Vec3): Vec3 | null {
  const len = Math.hypot(v[0], v[1], v[2]);
  return len < DEGENERATE_LENGTH ? null : [v[0] / len, v[1] / len, v[2] / len];
}

/** A unit vector orthogonal to `v` (unit), for the degenerate fallbacks. */
function anyPerpendicular(v: Vec3): Vec3 {
  const axis: Vec3 = Math.abs(v[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  return unit3(cross3(v, axis)) as Vec3;
}

/** `-0` reads as `0`: an identity decomposes to plain zeros. */
function plain(v: number): number {
  return v === 0 ? 0 : v;
}

/**
 * The exact inverse of {@link composeAffine}: QR-decompose a general affine
 * into `T · R · diag(scale) · U`, so a matrix-stored affine (a
 * {@link Transform.post}) can be shown and edited through the very
 * Position / Rotation / Scale / Shear channels the pre-affine uses, and
 * `composeAffine(decomposeAffine(a))` reproduces `a` to rounding.
 *
 * Gram-Schmidt on the columns gives the rotation and the upper-triangular
 * remainder; `scale` is that remainder's diagonal and `shear` its
 * off-diagonal over the diagonal (`[xy, xz, yz]`, {@link shearMatrix}'s
 * layout). The rotation is kept proper: a reflection rides the sign of
 * `scale[1]` (the Mirror Y toggle), never `scale[2]`, so the 3D lift of a
 * flam3 2D post decomposes exactly as `flame-file-coefs.ts`'s `decomposeCoefs`
 * does its pre-affine — rotation about Z only, `scale[0] = |col0|`,
 * `scale[1] = det/|col0|`, `shear = [k, 0, 0]`, `scale[2] = 1`. Euler
 * angles are recovered in `rotationMatrixXYZ`'s XYZ order (Three.js's
 * `setFromRotationMatrix`), with Z zeroed at gimbal lock.
 */
export function decomposeAffine(a: Affine): AffineParts {
  const { m } = a;
  const c0: Vec3 = [m[0], m[3], m[6]];
  const c1: Vec3 = [m[1], m[4], m[7]];
  const c2: Vec3 = [m[2], m[5], m[8]];

  // q0: column 0's direction, or (degenerate) a direction orthogonal to
  // both other columns, so s0 = 0 leaves them representable.
  const q0 =
    unit3(c0) ??
    unit3(cross3(c1, c2)) ??
    (unit3(c1) ? anyPerpendicular(unit3(c1) as Vec3) : null) ??
    (unit3(c2) ? anyPerpendicular(unit3(c2) as Vec3) : null) ??
    ([1, 0, 0] as Vec3);
  const s0 = dot3(q0, c0);
  const r01 = dot3(q0, c1);
  const r02 = dot3(q0, c2);

  // q1: column 1 minus its q0 part, or (degenerate) the direction
  // orthogonal to q0 and to column 2's residual.
  const v1: Vec3 = [
    c1[0] - r01 * q0[0],
    c1[1] - r01 * q0[1],
    c1[2] - r01 * q0[2],
  ];
  const res2: Vec3 = [
    c2[0] - r02 * q0[0],
    c2[1] - r02 * q0[1],
    c2[2] - r02 * q0[2],
  ];
  let q1 = unit3(v1) ?? unit3(cross3(q0, res2)) ?? anyPerpendicular(q0);
  // Keep the rotation proper with the reflection on Y: flip q1 when
  // q0 × q1 points away from column 2's residual (det < 0).
  let q2 = cross3(q0, q1);
  if (dot3(q2, c2) < 0) {
    q1 = [-q1[0], -q1[1], -q1[2]];
    q2 = cross3(q0, q1);
  }
  const s1 = dot3(q1, c1);
  const r12 = dot3(q1, c2);
  const s2 = dot3(q2, c2);

  // Euler XYZ from the proper rotation Q = [q0 q1 q2] (row r, column c is
  // q_c[r]) — Three.js's setFromRotationMatrix, order "XYZ".
  const m11 = q0[0];
  const m12 = q1[0];
  const m13 = q2[0];
  const m22 = q1[1];
  const m23 = q2[1];
  const m32 = q1[2];
  const m33 = q2[2];
  const ry = Math.asin(Math.min(1, Math.max(-1, m13)));
  let rx: number;
  let rz: number;
  if (Math.abs(m13) < 0.9999999) {
    rx = Math.atan2(-m23, m33);
    rz = Math.atan2(-m12, m11);
  } else {
    rx = Math.atan2(m32, m22);
    rz = 0;
  }

  return {
    position: [plain(a.t[0]), plain(a.t[1]), plain(a.t[2])],
    rotation: [plain(rx), plain(ry), plain(rz)],
    scale: [plain(s0), plain(s1), plain(s2)],
    shear: [
      plain(s0 === 0 ? 0 : r01 / s0),
      plain(s0 === 0 ? 0 : r02 / s0),
      plain(s1 === 0 ? 0 : r12 / s1),
    ],
  };
}

/**
 * The shear factor `U` as a row-major 3x3 matrix: the unit upper-triangular
 * matrix whose above-diagonal entries are `shear = [xy, xz, yz]`,
 *
 *     U = | 1  xy  xz |
 *         | 0   1  yz |
 *         | 0   0   1 |
 *
 * This is the exact `U` that {@link composeAffine} right-multiplies into
 * `R · diag(scale)` (there it is folded in by column operations rather than
 * materialised). Anything that needs the shear on its own — e.g. drawing a
 * guide cell as the parallelepiped the map sends the unit cube to — builds it
 * here, so the visualisation can never drift from how the fractal is generated.
 */
export function shearMatrix(shear: Vec3): number[] {
  const [xy, xz, yz] = shear;
  // prettier-ignore
  return [
    1, xy, xz,
    0, 1,  yz,
    0, 0,  1,
  ];
}

/** Apply an affine map to a point: returns `m · (x, y, z) + t`. */
export function applyAffine(a: Affine, x: number, y: number, z: number): Vec3 {
  const { m, t } = a;
  return [
    m[0] * x + m[1] * y + m[2] * z + t[0],
    m[3] * x + m[4] * y + m[5] * z + t[1],
    m[6] * x + m[7] * y + m[8] * z + t[2],
  ];
}

/**
 * Whether a post-affine IS the identity — the ONE "structurally identity"
 * test every seam shares (persist's omit-on-encode, the prepares'
 * identity-skip, the eligibility gates' absent-equivalence). EXACT
 * comparison, `shear`'s all-zero pattern: a matrix that is the identity
 * only up to rounding is a real (if nearly trivial) post and encodes —
 * a document that authored one keeps it, and nothing downstream has to
 * guess at a tolerance.
 */
export function isIdentityAffine(a: Affine): boolean {
  const { m, t } = a;
  return (
    m.length === 9 &&
    m[0] === 1 &&
    m[1] === 0 &&
    m[2] === 0 &&
    m[3] === 0 &&
    m[4] === 1 &&
    m[5] === 0 &&
    m[6] === 0 &&
    m[7] === 0 &&
    m[8] === 1 &&
    t[0] === 0 &&
    t[1] === 0 &&
    t[2] === 0
  );
}

/** Row-major 3x3 matrix product `a · b` — the composition's linear part when
 * `a` is applied after `b`. Consumers: the forward post stage's `Rot_k · P`
 * (`composeLinearAffine`) and `transformSigmas`' post-priced composite
 * `post.m · composeAffine(t).m` (`surface-de.ts`). */
export function multiply3x3(
  a: readonly number[],
  b: readonly number[],
): number[] {
  const out = new Array<number>(9);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      out[r * 3 + c] =
        a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
    }
  }
  return out;
}

/**
 * Row-major 3x3 inverse via adjugate/determinant — the ONE definition every
 * inverse consumer shares (`surface-de.ts`'s base inverses, the per-map
 * post inverses, the eligibility gates' invertibility pricing). The
 * eligibility gates guarantee `|det| >= sigma_min^3 > 0` for every map this
 * is called on; a singular matrix returns non-finite entries by contract,
 * never a throw (the gates refuse before the descent could divide).
 */
export function inverse3x3(m: readonly number[]): number[] {
  const det =
    m[0] * (m[4] * m[8] - m[5] * m[7]) -
    m[1] * (m[3] * m[8] - m[5] * m[6]) +
    m[2] * (m[3] * m[7] - m[4] * m[6]);
  const inv = 1 / det;
  return [
    (m[4] * m[8] - m[5] * m[7]) * inv,
    (m[2] * m[7] - m[1] * m[8]) * inv,
    (m[1] * m[5] - m[2] * m[4]) * inv,
    (m[5] * m[6] - m[3] * m[8]) * inv,
    (m[0] * m[8] - m[2] * m[6]) * inv,
    (m[2] * m[3] - m[0] * m[5]) * inv,
    (m[3] * m[7] - m[4] * m[6]) * inv,
    (m[1] * m[6] - m[0] * m[7]) * inv,
    (m[0] * m[4] - m[1] * m[3]) * inv,
  ];
}

/**
 * The forward POST stage of one kaleidoscope copy: a linear-only matrix
 * (the copy's rotation, applied AFTER the post) composed with a general
 * affine — `(L ∘ P)(p) = L·(P.m·p + P.t) = (L·P.m)·p + L·P.t`. This is the
 * ONE composition the WGSL packers and the descent construction share, so
 * the packed slot rows and the CPU's sequential apply (`P` then `L`) can
 * never disagree about what a copy's post stage is.
 */
export function composeLinearAffine(
  linear: readonly number[],
  post: Affine,
): Affine {
  return {
    m: multiply3x3(linear, post.m),
    t: [
      linear[0] * post.t[0] + linear[1] * post.t[1] + linear[2] * post.t[2],
      linear[3] * post.t[0] + linear[4] * post.t[1] + linear[5] * post.t[2],
      linear[6] * post.t[0] + linear[7] * post.t[1] + linear[8] * post.t[2],
    ],
  };
}
