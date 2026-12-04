import { depthLiftIsNonFlat } from "./depth-lift";
import type {
  Affine,
  DepthLift,
  Rotation4,
  Shear4,
  SymmetryParams,
  SymmetryPlane,
  Transform,
  Transform4,
  Vec3,
  Vec4,
  WPostExtension,
} from "./types";

/**
 * A composed 4D affine map, stored as a row-major 4x4 linear part
 * (rotation scaled per column) plus a translation. Applying it to a point `p`
 * computes `m · p + t`. Mirrors {@link import("./affine").Affine}, one dimension
 * up: `m` has 16 entries instead of 9, `t` has 4 instead of 3.
 */
export interface Affine4 {
  /** Row-major 4x4 = R · diag(scale). */
  m: number[];
  /** Translation (the transform's position). */
  t: Vec4;
}

/**
 * # 4D rotation convention (documented verbatim so callers can rely on it)
 *
 * A plane rotation `R_ab(θ)` maps
 *
 *     a' = a·cosθ − b·sinθ
 *     b' = a·sinθ + b·cosθ
 *
 * i.e. it rotates the `+a` axis toward the `+b` axis and leaves the other two
 * coordinates fixed. Matrices are row-major 4x4 `number[]` (length 16), applied
 * as `m · p` with the point a column on the right — exactly the convention of
 * `affine.ts` (its 3x3 `applyAffine`), one dimension up.
 *
 * With coordinate indices `x=0, y=1, z=2, w=3`, `R_ab(θ)` is the identity with
 * four entries overwritten: `(a,a)=cosθ`, `(a,b)=−sinθ`, `(b,a)=sinθ`,
 * `(b,b)=cosθ` at row-major offsets `a*4+a`, `a*4+b`, `b*4+a`, `b*4+b`.
 */
const PLANES: Readonly<Record<keyof Rotation4, readonly [number, number]>> = {
  xy: [0, 1],
  xz: [0, 2],
  yz: [1, 2],
  xw: [0, 3],
  yw: [1, 3],
  zw: [2, 3],
};

/** A fresh row-major 4x4 identity (fresh so callers may scale it in place). */
function identity4(): number[] {
  // prettier-ignore
  return [
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1,
  ];
}

/**
 * The single-plane rotation `R_ab(θ)` for axis indices `a < b` — an identity
 * with the four in-plane entries overwritten per the convention above. The
 * untouched entries stay exactly `0`/`1`, which is what lets
 * {@link rotationMatrix4} keep the `w` row/column bit-exact when no `w`-plane
 * angle is set.
 */
function planeRotation4(a: number, b: number, angle: number): number[] {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const m = identity4();
  m[a * 4 + a] = c;
  m[a * 4 + b] = -s;
  m[b * 4 + a] = s;
  m[b * 4 + b] = c;
  return m;
}

/** Row-major 4x4 matrix product `a · b`. Called once per compose, not in the
 * hot loop, so a plain triple loop (not a 64-term unroll) is clearest here. */
function multiply4(a: number[], b: number[]): number[] {
  const out = new Array<number>(16);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        sum += a[r * 4 + k] * b[k * 4 + c];
      }
      out[r * 4 + c] = sum;
    }
  }
  return out;
}

/**
 * The composed 4D rotation matrix (row-major 4x4) for a {@link Rotation4}, the
 * product
 *
 *     R = R_yz(yz) · R_xz(xz) · R_xy(xy) · R_xw(xw) · R_yw(yw) · R_zw(zw)
 *
 * leftmost factor applied last. The three 3D-plane factors (`yz`, `xz`, `xy`)
 * deliberately come first and in that order so the 3D embedding
 * ({@link embedTransform3}) is EXACT: their upper-left 3x3 reproduces
 * {@link import("./affine").rotationMatrixXYZ} entry-for-entry.
 *
 * Implementation detail that matters: factors whose angle is exactly `0` are
 * SKIPPED (never multiplied in as identities). Each 3D-plane factor has its `w`
 * row and column already exactly `[0,0,0,1]`, and a product of such matrices
 * keeps them bit-exact (the `w` terms are `1·x` and `+0`), so a 3D system
 * embedded at `w = 0` stays at `w = 0` to the last bit. With every angle absent
 * this returns the exact identity (`===` `0`/`1`, not a rounded product).
 */
export function rotationMatrix4(rotation: Rotation4): number[] {
  // Product order (leftmost applied last). The 3D planes lead so the embedded
  // upper-left 3x3 matches rotationMatrixXYZ exactly; the w-planes trail.
  const order: (keyof Rotation4)[] = ["yz", "xz", "xy", "xw", "yw", "zw"];
  let result: number[] | null = null;
  for (const plane of order) {
    const angle = rotation[plane];
    // Skip exact-zero (or absent) factors: multiplying by an identity is a
    // no-op mathematically but would round the untouched w row/column, so
    // skipping keeps a pure-3D rotation's w entries bit-exact.
    if (angle === undefined || angle === 0) continue;
    const [a, b] = PLANES[plane];
    const factor = planeRotation4(a, b, angle);
    result = result === null ? factor : multiply4(result, factor);
  }
  return result ?? identity4();
}

/**
 * The coordinate plane ORTHOGONAL to each {@link SymmetryPlane} — the plane a
 * {@link SymmetryParams.twist} turns in, implied by the choice of plane rather
 * than authored (see the type's doc). The three pairs are the only way to split
 * four coordinates into two disjoint planes: `xy`↔`zw`, `xz`↔`yw`, `xw`↔`yz`.
 */
const COMPLEMENT_PLANE: Readonly<Record<SymmetryPlane, SymmetryPlane>> = {
  xy: "zw",
  zw: "xy",
  xz: "yw",
  yw: "xz",
  xw: "yz",
  yz: "xw",
};

/**
 * The sign each symmetry plane's angle carries into {@link rotationMatrix4} —
 * `+1` everywhere except `xz`, which is `−1`.
 *
 * NOT arbitrary, and the one thing in this module most worth getting right:
 * `chaos-game.ts`'s 3D `symmetryRotation` builds its kaleidoscope out of
 * {@link import("./affine").rotationMatrixXYZ}, whose `RY` is the rotation
 * ABOUT the `+y` axis — right-handed, so it carries `+z` toward `+x`, i.e.
 * `R_zx(θ) = R_xz(−θ)`. `R_ab` here rotates `+a` toward `+b`, so the `xz`
 * plane (and only it) needs the negated angle to name the same rotation. This
 * is exactly the `xz: -ry` {@link embedTransform3} already writes, for exactly
 * this reason — one convention in the codebase, not two.
 *
 * Load-bearing beyond bookkeeping: a cyclic group `{R^k}` is sign-agnostic on
 * its own (`{R^-k}` is the same set, so a SIMPLE rotation plots the same
 * attractor either way), but a twist PAIRS two planes' angles, so their
 * relative sign changes the group — and a flat system's 3D↔4D slot
 * correspondence depends on the absolute one. Get it wrong and a flat
 * system's kaleidoscope MIRRORS the moment a `w` block routes it through the
 * 4D path.
 */
const PLANE_SIGN: Readonly<Record<SymmetryPlane, number>> = {
  xy: 1,
  xz: -1,
  yz: 1,
  xw: 1,
  yw: 1,
  zw: 1,
};

/**
 * Row-major 4x4 rotation for kaleidoscope copy `k` of a
 * {@link SymmetryParams}: `angle` in the chosen `plane`, plus `angle · twist`
 * in the plane orthogonal to it — the second angle of a 4D DOUBLE rotation,
 * which has no 3D counterpart. The 4D twin of `chaos-game.ts`'s
 * `symmetryRotation`, and what `chaos-game-4d.ts`'s `prepareChaosGame4`
 * rotates its expanded copies by.
 *
 * Both angles go through {@link PLANE_SIGN}, so on the three `w`-free planes
 * this reproduces the 3D `symmetryRotation`'s 3x3 ENTRY FOR ENTRY (pinned by
 * `chaos-game-4d.test.ts`) with the `w` row and column left exactly
 * `[0, 0, 0, 1]` — a flat system's kaleidoscope is the same kaleidoscope on
 * either path, which is the whole point of the vocabulary being shared.
 *
 * `twist = 0` — the default, every document predating the 4D kaleidoscope,
 * and everything the 3D paths can express — emits a SINGLE factor: the
 * complement's angle is exactly `0`, which {@link rotationMatrix4} skips
 * rather than multiplying in as an identity, so the untouched rows stay
 * bit-exact.
 */
export function symmetryRotation4(
  plane: SymmetryPlane,
  angle: number,
  twist = 0,
): number[] {
  const other = COMPLEMENT_PLANE[plane];
  const rotation: Rotation4 = {};
  rotation[plane] = PLANE_SIGN[plane] * angle;
  rotation[other] = PLANE_SIGN[other] * angle * twist;
  return rotationMatrix4(rotation);
}

/**
 * Compose a {@link Transform4} into an {@link Affine4}
 * (`M = R · diag(scale) · U`). Each column `c` of the rotation is scaled by
 * `scale[c]` — the exact column-scaling pattern of `affine.ts`'s `composeAffine`
 * (`m[r*4+c] *= scale[c]`), one dimension up — then the unit upper-triangular
 * {@link Shear4} factor `U` is folded in by column operations, exactly as the 3D
 * `composeAffine` does (see {@link foldShear4}). Skipped entirely when `shear` is
 * absent or all-zero, so an unsheared system composes bit-identically to
 * before 4D shear existed.
 */
export function composeAffine4(transform: Transform4): Affine4 {
  // rotationMatrix4 returns a fresh array, so scaling it in place is safe.
  const m = rotationMatrix4(transform.rotation ?? {});
  const s = transform.scale;
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      m[r * 4 + c] *= s[c];
    }
  }
  if (transform.shear) foldShear4(m, transform.shear);
  return { m, t: [...transform.position] };
}

/**
 * Right-multiply a row-major 4x4 `B = R · diag(scale)` (in place) by the unit
 * upper-triangular {@link Shear4} factor `U`, giving `M = B · U`. With `U` as
 * documented on {@link Shear4}, column `j` of `M` is `B · (column j of U)`:
 *
 *     col0 = b0                              (unchanged)
 *     col1 = b1 + xy·b0
 *     col2 = b2 + xz·b0 + yz·b1
 *     col3 = b3 + xw·b0 + yw·b1 + zw·b2
 *
 * — every mix uses the ORIGINAL earlier columns. Updating columns in DESCENDING
 * order (3, then 2, then 1; col0 is never touched) is what makes that hold in
 * place: when col3 reads col1/col2 they are still original, and when col2 reads
 * col1 it is still original. This is the direct 4D extension of `affine.ts`'s
 * `composeAffine` shear fold (whose 3D `U` uses `[xy, xz, yz]` in exactly these
 * slots), and the whole point of the {@link Transform4} affine parameterization:
 * the remaining six degrees of freedom that let a 4D map express ANY affine map.
 */
function foldShear4(m: number[], shear: Shear4): void {
  const xy = shear.xy ?? 0;
  const xz = shear.xz ?? 0;
  const yz = shear.yz ?? 0;
  const xw = shear.xw ?? 0;
  const yw = shear.yw ?? 0;
  const zw = shear.zw ?? 0;
  if (xy === 0 && xz === 0 && yz === 0 && xw === 0 && yw === 0 && zw === 0) {
    return;
  }
  for (let r = 0; r < 4; r++) {
    const c0 = m[r * 4];
    const c1 = m[r * 4 + 1];
    const c2 = m[r * 4 + 2];
    // Descending order: col3 first (mixes original col0/1/2), then col2
    // (original col0/1), then col1 (original col0). Reading the saved c0/c1/c2
    // makes the "original earlier column" requirement explicit.
    m[r * 4 + 3] += xw * c0 + yw * c1 + zw * c2;
    m[r * 4 + 2] += xz * c0 + yz * c1;
    m[r * 4 + 1] += xy * c0;
  }
}

/** Apply a 4D affine map to a point: returns `m · (x, y, z, w) + t`. Hand-
 * unrolled (16 mults) — this is the chaos game's inner loop. */
export function applyAffine4(
  a: Affine4,
  x: number,
  y: number,
  z: number,
  w: number,
): Vec4 {
  const { m, t } = a;
  return [
    m[0] * x + m[1] * y + m[2] * z + m[3] * w + t[0],
    m[4] * x + m[5] * y + m[6] * z + m[7] * w + t[1],
    m[8] * x + m[9] * y + m[10] * z + m[11] * w + t[2],
    m[12] * x + m[13] * y + m[14] * z + m[15] * w + t[3],
  ];
}

/** Row-major 4x4 matrix product `a · b`, exported for the post-affine's
 * packers and descent construction (`surface-de-4d.ts` composes the lifted
 * post into the kaleidoscope copy rotations and inverts it per map). The
 * module-internal {@link multiply4} stays private for the rotation builder;
 * this is the same arithmetic under a public name. */
export function multiply4x4(
  a: readonly number[],
  b: readonly number[],
): number[] {
  return multiply4([...a], [...b]);
}

/**
 * A 3D post-affine's 4D LIFT — the embedding decision for
 * {@link Transform4.post4}, stated once: the 3D post's 3x3 rides the
 * upper-left block, the `w` row and column stay the identity and the `w`
 * translation stays 0, so the lifted post acts on the visible `(x, y, z)`
 * exactly as the 3D post does and carries `w` through untouched.
 *
 * WHY W-IDENTITY (and not, say, the map's derived `scale_w`): the whole
 * point of the 3D → 4D embed is that the `w = 0` slice of the lifted system
 * IS the source 3D fractal. A flat system's orbit has `w ≡ 0`; a post with
 * an identity `w` row keeps `w ≡ 0` through the post stage, so the lifted
 * system's slice renders the same object the 3D system does — post, kernel
 * and all. Deriving the `w` row from `scale_w` would contract a nonzero
 * `w` coordinate at a rate the post has no authored reason to know about,
 * and would make the post's meaning depend on fields it never reads.
 * A NATIVE-4D `post4` (authored directly, not lifted) may of course carry
 * any `w` structure its 16 entries express — this function only fixes what
 * the 3D → 4D LIFT writes.
 */
export function liftPostToPost4(post: Affine): Affine4 {
  const m = identity4();
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      m[r * 4 + c] = post.m[r * 3 + c];
    }
  }
  return { m, t: [post.t[0], post.t[1], post.t[2], 0] };
}

/**
 * Whether a post's w-plane block ({@link WPostExtension}) is the identity:
 * every present field at its identity (position 0, scale 1, every plane 0).
 * The one test the lift and the flatness rule share.
 */
export function wPostIsIdentity(p: WPostExtension | undefined): boolean {
  if (!p) return true;
  if (p.position !== undefined && p.position !== 0) return false;
  if (p.scale !== undefined && p.scale !== 1) return false;
  for (const planes of [p.rotation, p.shear]) {
    if (!planes) continue;
    for (const key of ["xw", "yw", "zw"] as const) {
      const v = planes[key];
      if (v !== undefined && v !== 0) return false;
    }
  }
  return true;
}

/**
 * The 4D post a lifted map carries: `W · lift(post)`, with `W` the
 * post's w-plane block composed exactly as `composeAffine4` composes a
 * pre-affine whose only terms are those (see {@link WPostExtension} for
 * the order and why scale defaults to 1). An identity block returns the
 * plain w-identity lift ({@link liftPostToPost4}) untouched, and an
 * absent 3D post lifts as the identity, so a map may author a post's w
 * terms with no 3D post at all.
 */
export function composePost4(
  post: Affine | undefined,
  wPost: WPostExtension | undefined,
): Affine4 | undefined {
  const lifted = post !== undefined ? liftPostToPost4(post) : undefined;
  if (wPostIsIdentity(wPost)) return lifted;
  const p = wPost as WPostExtension;
  const w = composeAffine4({
    position: [0, 0, 0, p.position ?? 0],
    scale: [1, 1, 1, p.scale ?? 1],
    rotation: { ...p.rotation },
    shear: { ...p.shear },
  });
  if (lifted === undefined) return w;
  const composed = composeLinearAffine4(w.m, lifted);
  return {
    m: composed.m,
    t: [
      composed.t[0] + w.t[0],
      composed.t[1] + w.t[1],
      composed.t[2] + w.t[2],
      composed.t[3] + w.t[3],
    ],
  };
}

/**
 * The 4D forward POST stage of one kaleidoscope copy: a linear-only 4x4
 * (the copy's rotation, applied AFTER the post) composed with a general
 * {@link Affine4} — the one-dimension-up twin of `affine.ts`'s
 * `composeLinearAffine`, the ONE composition the WGSL packers and the 4D
 * descent construction share.
 */
export function composeLinearAffine4(
  linear: readonly number[],
  post: Affine4,
): Affine4 {
  return {
    m: multiply4x4(linear, post.m),
    t: [
      linear[0] * post.t[0] +
        linear[1] * post.t[1] +
        linear[2] * post.t[2] +
        linear[3] * post.t[3],
      linear[4] * post.t[0] +
        linear[5] * post.t[1] +
        linear[6] * post.t[2] +
        linear[7] * post.t[3],
      linear[8] * post.t[0] +
        linear[9] * post.t[1] +
        linear[10] * post.t[2] +
        linear[11] * post.t[3],
      linear[12] * post.t[0] +
        linear[13] * post.t[1] +
        linear[14] * post.t[2] +
        linear[15] * post.t[3],
    ],
  };
}

/**
 * A 3D scale's mean contraction magnitude `(|sx| + |sy| + |sz|) / 3` — the
 * derived `scale_w` a lifted map gets while `w.scale` is unset (see
 * {@link embedTransform3}'s JSDoc for why the mean contraction, not `1`).
 * Exported so every place that previews or materialises that derived value —
 * the editor's Scale W "(auto)" readout and Mirror W toggle, the random
 * generator's w-mirror roll — shares this one formula and
 * can never drift from what the lift actually derives.
 */
export function meanContraction(scale: Vec3): number {
  return (Math.abs(scale[0]) + Math.abs(scale[1]) + Math.abs(scale[2])) / 3;
}

/**
 * # The 3D → 4D bridge
 *
 * Embed a 3D {@link Transform} as a {@link Transform4} living in the `w = 0`
 * slice: position gains a `0` fourth coordinate, scale gains the map's MEAN
 * spatial contraction `(|sx|+|sy|+|sz|)/3` (below), the Euler-XYZ rotation is
 * rewritten as three plane angles, and — once the {@link Transform4}
 * parameterization was completed with shear and variations — those carry
 * across verbatim. The embed is TOTAL: every 3D {@link Transform} is
 * representable, so there is no reject condition and no throw.
 *
 * ## Why `scale_w` is the mean contraction, not `1`
 *
 * `scale_w = 1` looks like the natural "leave w alone" choice, but it makes the
 * embedded system an ISOMETRY in w — no attractor in that direction. Untouched,
 * that merely leaves the cloud parked in whatever slice the seed landed in; the
 * moment a 4D edit gives the map a w-translation, `w' = w + t_w` has
 * no fixed point, w ratchets off to the escape limit, and the cloud "vanishes"
 * into constant reseeds. Contracting w at the map's mean spatial rate keeps ANY
 * 4D parameter edit a contraction, and makes the pure embed genuinely attract
 * to `w = 0` (the true 3D slice) rather than float wherever it was seeded. An
 * isotropic map embeds exactly like its native-4D counterpart — a ½-scale
 * flake map gets `scale_w = ½`, precisely the pentatope gasket's maps.
 *
 * The mapping of the 3D rotation is the subtle part. `affine.ts`'s
 * `rotationMatrixXYZ` is `RX(x) · RY(y) · RZ(z)`. In plane terms
 *
 *     RX(θ) = R_yz(θ)        (rotate y toward z)
 *     RZ(θ) = R_xy(θ)        (rotate x toward y)
 *     RY(θ) = R_xz(−θ)       ← SIGN FLIP
 *
 * **The `RY` sign flip is deliberate and load-bearing.** A rotation *about* the
 * `+y` axis turns `+z` toward `+x` (right-hand rule), which is the OPPOSITE
 * orientation to `R_xz`'s "rotate `+x` toward `+z`". So `RY(θ) = R_xz(−θ)`, and
 * the embedded rotation is `{ yz: rx, xz: −ry, xy: rz }`. Because
 * {@link rotationMatrix4} multiplies its `yz·xz·xy` factors in exactly that
 * order, the composed 4x4's upper-left 3x3 equals `rotationMatrixXYZ(rx,ry,rz)`
 * to within floating-point rounding (the generic 4x4 products associate
 * differently than `rotationMatrixXYZ`'s hand-factored terms, so agreement is
 * ulp-level, not bitwise — the tests pin 1e-12), and its `w` row/column stay
 * exactly `[0,0,0,1]`.
 *
 * Shear and variations carry across into the identical-meaning
 * {@link Transform4} fields: the 3D shear `[xy, xz, yz]` becomes `{ xy, xz, yz }`
 * (the three `w`-column entries `xw`/`yw`/`zw` absent, i.e. 0 — the embedded map
 * shears only within the `w = 0` slice), and the variation list is copied as-is
 * (its 4D lift reproduces the 3D warp bit-for-bit on the `w = 0` slice — see
 * `variations4.ts`). The per-transform post-affine carries as `post4` through
 * {@link liftPostToPost4} (w-identity; its own doc carries the choice). So the
 * `w = 0` slice of the embedded 4D system is exactly
 * the source 3D fractal, shear, variations and all.
 */
export function embedTransform3(t: Transform): Transform4 {
  const [rx, ry, rz] = t.rotation;
  const [px, py, pz] = t.position;
  const [sx, sy, sz] = t.scale;
  const embedded: Transform4 = {
    position: [px, py, pz, 0],
    scale: [sx, sy, sz, meanContraction(t.scale)],
    // yz = rx, xz = −ry (the RY sign flip above), xy = rz.
    rotation: { yz: rx, xz: -ry, xy: rz },
  };
  // Carry the 3D shear into the w = 0 slice: [xy, xz, yz] → { xy, xz, yz },
  // leaving the w-column entries absent. Only when present (unsheared maps stay
  // a shearless Transform4 so composeAffine4 keeps its fast path).
  const { shear } = t;
  if (shear && (shear[0] !== 0 || shear[1] !== 0 || shear[2] !== 0)) {
    embedded.shear = { xy: shear[0], xz: shear[1], yz: shear[2] };
  }
  // Copy the variation list verbatim (its 4D lift is w = 0-exact). A fresh array
  // so later edits to either transform can't alias through.
  if (t.variations && t.variations.length > 0) {
    embedded.variations = t.variations.map((v) => ({ ...v }));
  }
  if (t.weight !== undefined) embedded.weight = t.weight;
  // The per-transform POST-AFFINE rides the lift as `post4` (see
  // liftPostToPost4 for the w-identity embedding choice): a 3D map that
  // authors one keeps it in every 4D render, rather than being silently
  // dropped there — the dimensional-parity rule this module's lift exists
  // to enforce. Absent stays absent, so an unauthored document lifts to
  // exactly the Transform4 it always did.
  if (t.post !== undefined) embedded.post4 = liftPostToPost4(t.post);
  // The flame color-authoring pair rides along untouched: absent
  // stays absent, so a 4D render derives the same slot the 3D one does.
  if (t.colorIndex !== undefined) embedded.colorIndex = t.colorIndex;
  if (t.colorSpeed !== undefined) embedded.colorSpeed = t.colorSpeed;
  // Plot opacity rides the same way: a hidden helper map stays hidden in 4D.
  if (t.opacity !== undefined) embedded.opacity = t.opacity;
  // The chaos row rides the lift verbatim (selection is dimension-agnostic —
  // see Transform4.chaos): a fresh array, like `variations`, so later edits
  // to either transform can't alias through.
  if (t.chaos !== undefined) embedded.chaos = [...t.chaos];
  // The shape emitter rides verbatim too (the vocabulary is 3D; the 4D step
  // samples at w = 0 — see Transform4.emitter). By REFERENCE, deliberately:
  // a ShapeSpec is treated as immutable everywhere (mutate-system preserves
  // it by reference for the same reason), and a deep copy here would buy
  // nothing but allocation in the chaos game's prepare path.
  if (t.emitter !== undefined) embedded.emitter = t.emitter;
  return embedded;
}

/**
 * Lift a 3D {@link Transform} to a {@link Transform4}: start from its flat
 * {@link embedTransform3} embedding, then splice in whatever `w` overrides the
 * transform carries (its optional `w` block). This is the general 3D → 4D
 * bridge for a system where "4D" is a per-transform, DERIVED property (see
 * {@link isFlatTransform}/{@link systemIsFlat}) rather than a separate mode —
 * every transform lifts through here, whether or not it actually carries any
 * `w` overrides.
 *
 * The splice is SPARSE: only fields actually present on `t.w` are touched, so
 * a transform with no `w` block returns EXACTLY `embedTransform3(t)` — same
 * object shape, same absent fields. In particular, `w.scale` absent leaves the
 * embed's derived mean spatial contraction untouched, which is the whole point
 * of leaving it derivable rather than materialised: it keeps tracking the
 * map's CURRENT scale-X/Y/Z (recomputed by `embedTransform3` on every call)
 * instead of freezing whatever the mean was when `w` was first added — see
 * `embedTransform3`'s JSDoc for why that derived contraction, not `1`, is what
 * keeps a later 4D edit contractive.
 */
export function toTransform4(t: Transform): Transform4 {
  const embedded = embedTransform3(t);
  const { w } = t;
  if (!w) return embedded;

  if (w.position !== undefined) embedded.position[3] = w.position;
  if (w.scale !== undefined) embedded.scale[3] = w.scale;

  if (w.rotation) {
    const { xw, yw, zw } = w.rotation;
    // embedTransform3 always sets `rotation` (even with every angle at its
    // default), so there is always an object here to splice the w-planes onto.
    const rotation = embedded.rotation;
    if (rotation) {
      if (xw !== undefined) rotation.xw = xw;
      if (yw !== undefined) rotation.yw = yw;
      if (zw !== undefined) rotation.zw = zw;
    }
  }

  // The post's own w-plane terms compose after the 3D post's lift
  // (composePost4); an identity block leaves the lift's post4 as it was.
  if (!wPostIsIdentity(w.post)) {
    embedded.post4 = composePost4(t.post, w.post);
  }

  if (w.shear) {
    const { xw, yw, zw } = w.shear;
    if (xw !== undefined || yw !== undefined || zw !== undefined) {
      // embedTransform3 only sets `shear` for a non-zero 3D shear, so an
      // unsheared base needs a fresh object to hold the w-only entries.
      const shear = embedded.shear ?? {};
      if (xw !== undefined) shear.xw = xw;
      if (yw !== undefined) shear.yw = yw;
      if (zw !== undefined) shear.zw = zw;
      embedded.shear = shear;
    }
  }

  return embedded;
}

/**
 * Whether a transform's optional `w` block ({@link Transform.w}) is absent or
 * trivial, i.e. the map has no 4D degrees of freedom in play and lives flat in
 * the `w = 0` slice. Mirrors {@link rotationMatrix4}'s skip-zero-factors
 * discipline: a field only disqualifies flatness when it is PRESENT and
 * non-zero — `w: {}` and `w: { scale: 0 }` are both flat, `w: { scale: 0.5 }`
 * is not — so a system round-tripped through explicit-zero `w` fields stays
 * exactly as flat as one with no `w` block at all.
 */
export function isFlatTransform(t: Transform): boolean {
  const { w } = t;
  if (!w) return true;
  if (w.position !== undefined && w.position !== 0) return false;
  if (w.scale !== undefined && w.scale !== 0) return false;
  if (w.rotation) {
    const { xw, yw, zw } = w.rotation;
    if (xw !== undefined && xw !== 0) return false;
    if (yw !== undefined && yw !== 0) return false;
    if (zw !== undefined && zw !== 0) return false;
  }
  if (w.shear) {
    const { xw, yw, zw } = w.shear;
    if (xw !== undefined && xw !== 0) return false;
    if (yw !== undefined && yw !== 0) return false;
    if (zw !== undefined && zw !== 0) return false;
  }
  // The post's w-plane block is non-flat once any term leaves its identity
  // (scale's identity is 1 there, not 0 — see WPostExtension).
  if (!wPostIsIdentity(w.post)) return false;
  return true;
}

/**
 * Whether every transform in a system is flat (see {@link isFlatTransform}) —
 * the derived condition that lets the app treat "4D" as a property of a
 * system (do any of its maps have 4D degrees of freedom in play?) rather than
 * a separate mode the whole system opts into.
 */
export function systemIsFlat(transforms: readonly Transform[]): boolean {
  return transforms.every(isFlatTransform);
}

/**
 * THE formula for whether a system takes the 4D path: non-flat when any
 * numbered transform is (see {@link systemIsFlat}), or when an ENABLED
 * final-transform lens is — checked exactly like any numbered transform. A
 * disabled lens (`finalTransform` `null`, matching `MorphSystem`/
 * `CloudRequest`'s vocabulary) is not part of the system, so it never makes
 * an otherwise-flat system read as non-flat.
 *
 * The one formula every caller shares, so the routing decision, the panel's
 * gating, and the legend can never drift apart: `state.ts`'s
 * `systemIsNonFlat` is its `AppState` front door; `main.ts`'s `cloudParams`
 * stamps the result onto every generation request; `ui.ts`'s `updateLabels`
 * gates the panel on it (then hands the one result on to `updateLegend`);
 * and a morph SAMPLE's own flatness — not the live document's — is derived
 * from `lerpSystem`'s finished parts + symmetry by the same `cloudParams`
 * stamp, so a flat↔4D pair takes the 4D path exactly when the interpolated
 * maps (or the crossfading kaleidoscope) first carry live 4D structure.
 *
 * The `symmetry` is a THIRD input, on the same footing as the
 * transforms: a kaleidoscope turning in a `w`-plane (or with a twist) is 4D
 * structure just as surely as a map's `w` block is — see
 * {@link symmetryIsNonFlat}. Required, not optional, precisely so a caller
 * that holds a symmetry cannot silently drop it; the identity
 * (`{ order: 1, … }`) contributes nothing, which is what makes passing one
 * safe where a call site deliberately means "the parts alone".
 *
 * The `depthLift` is a FOURTH input on the same footing (`depth-lift.ts`):
 * a nonzero `w` amount spreads the plotted cloud over per-map w sheets, so
 * the scene is 4D content even when every map is flat. Required for the
 * symmetry's reason; `null` is the deliberate "the parts alone".
 */
export function systemPartsAreNonFlat(
  transforms: readonly Transform[],
  finalTransform: Transform | null,
  symmetry: SymmetryParams,
  depthLift: DepthLift | null | undefined,
): boolean {
  return (
    !systemIsFlat(transforms) ||
    (finalTransform !== null && !isFlatTransform(finalTransform)) ||
    symmetryIsNonFlat(symmetry) ||
    depthLiftIsNonFlat(depthLift)
  );
}

/** Whether a {@link SymmetryPlane} mixes the fourth coordinate — the three
 * planes that have no 3x3 and so cannot be handed to a 3D dispatch.
 * `xy`/`xz`/`yz` are w-free; `xw`/`yw`/`zw` are not. */
export function planeHasW(plane: SymmetryPlane): boolean {
  return plane === "xw" || plane === "yw" || plane === "zw";
}

/**
 * Whether a kaleidoscope by itself makes a system 4D: a `w`-plane
 * rotation, or a nonzero {@link SymmetryParams.twist} (the second angle of a
 * double rotation, taken in the plane orthogonal to the chosen one — always a
 * `w`-plane when the chosen one is w-free), moves the copies OUT of the
 * `w = 0` hyperplane, so such a system genuinely is 4D.
 *
 * ORDER 1 IS THE IDENTITY for any plane and any twist — one unrotated copy,
 * nothing turning — so it can never force 4D however the other fields are
 * set. That is what keeps a document that merely REMEMBERS a plane/twist
 * while its kaleidoscope is off exactly as flat as it was.
 */
export function symmetryIsNonFlat(symmetry: SymmetryParams): boolean {
  return (
    symmetry.order > 1 &&
    (planeHasW(symmetry.plane) || (symmetry.twist ?? 0) !== 0)
  );
}
