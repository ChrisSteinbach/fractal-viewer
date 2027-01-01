/**
 * The systems that only Surface's legs use.
 */
import { hyperkifs } from "../../examples/presets-surface";
import type { Transform } from "../../shape/types";
import type { Vec3 } from "../../shape/vec";

/** One small rigid post-affine shared by the surface agreement fixtures in
 * both dimensions. Its quarter-turn is not self-inverse and its translation
 * is nonzero, so the WGSL rows exercise matrix orientation, inverse descent,
 * and forward escape application without changing contraction or stiffness.
 * Every coefficient is exactly representable in f32: this gate is about the
 * post stage, not decimal-literal drift compounded by a chaotic orbit.
 * The 4D builders lift it with an identity w row/column, which exercises the
 * real document-to-GpuMap4 path rather than a hand-built kernel record. */
const SURFACE_BENCH_POST: NonNullable<Transform["post"]> = {
  m: [0, 1, 0, -1, 0, 0, 0, 0, 1],
  t: [0.03125, -0.015625, 0.0078125],
};

/** Add the post to one existing fixed fixture without adding another system
 * (and therefore another 700-query agreement row) to the already-long gate. */
export function withSurfaceBenchPost(
  transforms: Transform[],
  index = 0,
): Transform[] {
  return transforms.map((transform, j) =>
    j === index ? { ...transform, post: SURFACE_BENCH_POST } : transform,
  );
}

/** Both maps pure `spherefold` — the hardest void-false-hit profile in the
 * pure-fold set. Mirrors scripts/harness-profiles.ts — keep in sync
 * (importing from scripts/ into the Vite page is off-limits). */
export function surfaceFoldSpherefoldPair(): Transform[] {
  return [
    {
      id: 0,
      position: [0.5, 0.2, -0.1],
      rotation: [0.4, 0.1, 0.2],
      scale: [0.24, 0.24, 0.24],
      variations: [{ type: "spherefold", weight: 0.9 }],
    },
    {
      id: 1,
      position: [-0.3, -0.4, 0.25],
      rotation: [0, 0.6, 0.3],
      scale: [0.2, 0.2, 0.2],
      variations: [{ type: "spherefold", weight: 1.1 }],
    },
  ];
}

/** The ONE fold-core system here whose folds carry AUTHORED
 * lengths. Every other fold fixture in this file leaves
 * `minRadius`/`fixedRadius`/`boxLimit` absent, i.e. at the classic
 * 0.5/1/1 the branch algebra used to bake in as literals — so the whole
 * surface section would still pass with the new wire packed into the wrong
 * lane, dropped on the way to the kernel, or read back as those frozen
 * constants. The authored-lengths unit tests pin the PACKERS; this row is
 * what pins the kernel that consumes them.
 *
 * Two maps, non-classic in DIFFERENT ways, so one row separates several
 * failure modes at once. Map 0 is a mandelbox carrying all three lengths
 * (and a wall below 1, so the box preimages `±2·wall − u` move as well as
 * the sphere shell). Map 1 is a spherefold at HALF the classic lengths:
 * its magnification `fR²/mR²` is therefore exactly the classic 4, so a
 * wire that carried only that ratio — the one number both eligibility
 * gates read — would still render the wrong object here, while map 0's
 * 1.78 keeps the ratio itself genuinely per-map. Map 1's `boxLimit: 2` is
 * a length a spherefold never reads; it rides along so a lane whose
 * (mR, fR, wall) order slipped reads 2 where 0.5 belongs and diverges
 * loudly rather than subtly.
 *
 * Eligible, `deHasFolds` true, R 0.7405 — a plain fold-core system that
 * routes through the M0 leg exactly like its neighbours. */
export function surfaceFoldParameterizedPair(): Transform[] {
  return [
    {
      id: 0,
      position: [0.5, 0.2, -0.1],
      rotation: [0.4, 0.1, 0.2],
      scale: [0.45, 0.45, 0.45],
      variations: [
        {
          type: "mandelbox",
          weight: 1,
          minRadius: 0.375,
          fixedRadius: 0.5,
          boxLimit: 0.75,
        },
      ],
    },
    {
      id: 1,
      position: [-0.3, -0.4, 0.25],
      rotation: [0, 0.6, 0.3],
      scale: [0.2, 0.2, 0.2],
      variations: [
        {
          type: "spherefold",
          weight: 0.9,
          minRadius: 0.25,
          fixedRadius: 0.5,
          boxLimit: 2,
        },
      ],
    },
  ];
}

/** M0 (a): the sierpinski-shaped 4-map affine base
 * `scripts/surface-fold.probe.mjs`'s LENS_HASH is built on — no fold
 * anywhere, so `deHasFolds` routes it to the AFFINE core and its refined
 * oracle. Deliberately the lens archetype's BASE: stage B wraps this exact
 * system in a fold FINAL, and an M0 row that already agrees isolates the
 * lens wrapper as the only new thing there. */
export function surfaceAffineTetra(): Transform[] {
  return [
    {
      id: 0,
      position: [0.35, 0.35, 0.35],
      rotation: [0, 0, 0],
      scale: [0.5, 0.5, 0.5],
    },
    {
      id: 1,
      position: [-0.35, -0.35, 0.35],
      rotation: [0, 0, 0],
      scale: [0.5, 0.5, 0.5],
    },
    {
      id: 2,
      position: [0.35, -0.35, -0.35],
      rotation: [0, 0, 0],
      scale: [0.5, 0.5, 0.5],
    },
    {
      id: 3,
      position: [-0.35, 0.35, -0.35],
      rotation: [0, 0, 0],
      scale: [0.5, 0.5, 0.5],
    },
  ];
}

/** M0 (b): the affine core's RICH case — three rotated maps whose
 * per-axis scales differ, run under a kaleidoscope (order 3, `systemDefs`)
 * and an affine FINAL lens, so one row exercises the kaleidoscope sector
 * sweep, the packed final-lens prologue/epilogue and the value-exact
 * sphere-floor exit at once (that exit is live exactly on ANISOTROPIC maps,
 * whose
 * certificates lose a sigmaMin/sigmaMax factor per level; on isotropic
 * ones it provably never fires). The anisotropy is deliberately SMALL —
 * ratio 1.037 against `CONFORMAL_RATIO`'s 1.05 — because past that
 * `analyzeSurfaceSystem` reports "degraded" rather than "eligible", and an
 * agreement system should sit inside the mode's own eligible set. */
export function surfaceAffineTwist(): Transform[] {
  return [
    {
      id: 0,
      position: [0.32, 0.18, -0.12],
      rotation: [0.35, 0.2, 0.1],
      scale: [0.42, 0.405, 0.41],
    },
    {
      id: 1,
      position: [-0.28, 0.3, 0.22],
      rotation: [0.1, -0.45, 0.25],
      scale: [0.405, 0.42, 0.41],
    },
    {
      id: 2,
      position: [0.05, -0.34, 0.3],
      rotation: [-0.2, 0.15, 0.5],
      scale: [0.41, 0.405, 0.42],
    },
  ];
}

/** {@link surfaceAffineTwist}'s AFFINE final lens — rotated, offset and
 * isotropically shrunk, so `SurfaceDE.final` is non-identity and the
 * kernel's packed `finalM*`/`finalT*`/`finalSigmaMin` path carries real
 * work (an absent final packs the identity and proves nothing). */
export function surfaceAffineTwistFinal(): Transform {
  return {
    id: 99,
    position: [0.12, -0.08, 0.05],
    rotation: [0.25, 0.15, -0.3],
    scale: [0.85, 0.85, 0.85],
    post: SURFACE_BENCH_POST,
  };
}

/** Stage B (M1a): the LENS_HASH archetype's FINAL —
 * scripts/surface-fold.probe.mjs:52's pure-fold lens affine/fold fields
 * verbatim (boxfold weight 0.55 over a rotated, offset, shrunk affine part),
 * plus {@link SURFACE_BENCH_POST} to keep the final post stage live. Sits over
 * {@link surfaceAffineTetra}, so the M1 row pins the lens wrapper around
 * the SAME affine core M0's affineTetra row pins bare. */
export function surfaceLensBoxfoldFinal(): Transform {
  return {
    id: 90,
    position: [0.15, -0.1, 0.05],
    rotation: [0.2, 0.3, 0.1],
    scale: [0.9, 0.9, 0.9],
    variations: [{ type: "boxfold", weight: 0.55 }],
    post: SURFACE_BENCH_POST,
  };
}

/** One-to-one nonlinear lens: nonzero translation, unequal affine scales,
 * signed variation weight and a post stage exercise the exact inverse order.
 * The small pre-swirl radius stays inside the visually qualified range in
 * both dimensions; the output weight restores a useful visible extent. */
export function surfaceLensSwirlFinal(fourD = false): Transform {
  return {
    id: 98,
    position: [0.02, -0.01, 0.03],
    rotation: [0.15, -0.2, 0.25],
    scale: [0.35, 0.357, 0.343],
    variations: [{ type: "swirl", weight: fourD ? -2.25 : 2.25 }],
    post: SURFACE_BENCH_POST,
    ...(fourD
      ? { w: { position: 0.02, rotation: { xw: 0.3, yw: -0.15 } } }
      : {}),
  };
}

/** The production Balloon frame's explicitly milder swirl. The near-cap
 * final remains in every eval/plain-march row and in Balloon march agreement;
 * its slower certified stride can exhaust the fixed frame budget. Scaling
 * the pre-variation affine and translation together, then compensating the
 * output weight, reduces the twist while retaining the same framing scale. */
export function surfaceLensSwirlBalloonFinal(): Transform {
  const final = surfaceLensSwirlFinal();
  const strength = 0.4;
  return {
    ...final,
    position: final.position.map((value) => value * strength) as Vec3,
    scale: final.scale.map((value) => value * strength) as Vec3,
    variations: [{ type: "swirl", weight: 2.25 / strength }],
  };
}

/** Stage B (M1b): a mandelbox FINAL at weight 1 — the truncated-preview
 * regression's field class (4-map affine base under a mandelbox lens) and
 * the sweep's 81-branch worst case, so the agreement row covers the
 * spherefold shell guard, the `b += 26` box-expansion skip and the per-s
 * box re-triple in one system. */
export function surfaceLensMandelboxFinal(): Transform {
  return {
    id: 91,
    position: [0.1, 0.05, -0.1],
    rotation: [0.15, -0.2, 0.25],
    scale: [0.85, 0.85, 0.85],
    variations: [{ type: "mandelbox", weight: 1 }],
  };
}

/** Stage B (M1c)'s BASE: the pure-fold branch sweep's two-map boxfold pair
 * (scripts/surface-fold.probe.mjs's BOXFOLD_HASH shape, also
 * surface-de-gpu.fixture.ts's `foldSystemTransforms`) — a minimal eligible
 * FOLD base, so the lens leg pins the wrapper around the fold core too. */
export function surfaceFoldBoxfoldPair(): Transform[] {
  return [
    {
      id: 0,
      position: [0.4, 0.1, 0],
      rotation: [0.3, 0.2, 0],
      scale: [0.45, 0.45, 0.45],
      variations: [{ type: "boxfold", weight: 1 }],
    },
    {
      id: 1,
      position: [-0.35, -0.2, 0.3],
      rotation: [0, 0.5, 0.1],
      scale: [0.5, 0.5, 0.5],
      variations: [{ type: "boxfold", weight: 0.9 }],
    },
  ];
}

/** Stage B (M1c): a spherefold FINAL over the boxfold pair — the
 * 3-branch sweep (s0/s1/mid incl. the SPHEREFOLD_MID_MIN_R shell guard)
 * seeding FOLD-core descents, `descendLens`'s other inner route. */
export function surfaceLensSpherefoldFinal(): Transform {
  return {
    id: 92,
    position: [-0.05, 0.1, 0.08],
    rotation: [0.1, 0.2, -0.15],
    scale: [0.9, 0.9, 0.9],
    variations: [{ type: "spherefold", weight: 0.8 }],
  };
}

/** The authored-lengths LENS arm: a mandelbox final carrying all three
 * authored lengths, over {@link surfaceAffineTetra} — the same base M1a/M1b
 * wrap, so a disagreement here isolates the lens's own radii wire and
 * nothing else. The lens is a SECOND site that reads them: `descendLens`
 * carries its own `SurfaceFoldRadii` beside (never inside) the maps array,
 * and the GLSL/WGSL mirrors give it its own uniform/params slot — so a
 * kernel that wired the base maps correctly and left the lens block at the
 * frozen constants, or filled it from map 0, would agree on every other row
 * in this file.
 *
 * `minRadius` is deliberately AT the classic 0.5 while `fixedRadius` is
 * not: this row therefore fails when `fixedRadius` alone fails to arrive,
 * which a fixture that moved both lengths together could pass off as the
 * other one. The wall (0.6) is below 1, so the box half of the mandelbox
 * moves too. Eligible; the lens GROWS the attractor (R 1.2634, visR
 * 1.9734), so the query box sizes off the lensed ball exactly like M1b's. */
export function surfaceLensParameterizedFinal(): Transform {
  return {
    id: 90,
    position: [0.1, -0.05, 0.08],
    rotation: [0.3, 0.1, -0.2],
    scale: [0.9, 0.9, 0.9],
    variations: [
      {
        type: "mandelbox",
        weight: 1.2,
        minRadius: 0.5,
        fixedRadius: 0.8,
        boxLimit: 0.6,
      },
    ],
  };
}

/** A NEGATIVE-weight boxfold map beside a plain affine map: sign absorption
 * plus the mixed frontier where fold branches and affine children compete.
 * Mirrors scripts/harness-profiles.ts — keep in sync. */
export function surfaceFoldBoxfoldNegPlusAffine(): Transform[] {
  return [
    {
      id: 0,
      position: [0.3, 0, 0.2],
      rotation: [0.1, 0, 0.4],
      scale: [0.5, 0.5, 0.5],
      variations: [{ type: "boxfold", weight: -0.8 }],
    },
    {
      id: 1,
      position: [-0.4, 0.3, -0.1],
      rotation: [0.2, 0.3, 0],
      scale: [0.4, 0.4, 0.4],
    },
  ];
}

/** M3 (a): the affine4 core's pure-DE baseline — four contracting,
 * near-isotropic maps whose LIVE w blocks (positions straddling 0, three
 * w-mixing rotations, one explicitly pinned `w.scale`) push the attractor
 * genuinely off the `w = 0` slice, so the 4x4 inverse maps carry real w
 * arithmetic everywhere. Queried at the identity rotor / `w0 = 0` /
 * zero-thickness slice (the shipped default view). Also aff4Slab's base:
 * that def re-views these EXACT maps through a w-mixing rotor + thick
 * slab, so any disagreement there isolates the view/segment machinery. */
export function surfaceAff4Tetra(): Transform[] {
  return [
    {
      id: 0,
      position: [0.4, 0.35, 0.3],
      rotation: [0, 0, 0],
      scale: [0.52, 0.52, 0.52],
      w: { position: 0.12, rotation: { xw: 0.4 } },
    },
    {
      id: 1,
      position: [-0.45, 0.3, -0.25],
      rotation: [0.2, 0.1, 0],
      scale: [0.5, 0.5, 0.5],
      w: { position: -0.1, rotation: { yw: 0.3 } },
    },
    {
      id: 2,
      position: [0.3, -0.4, 0.2],
      rotation: [0, 0.3, 0.1],
      scale: [0.48, 0.48, 0.48],
      w: { position: 0.08, rotation: { zw: -0.35 } },
    },
    {
      id: 3,
      position: [-0.2, -0.3, -0.35],
      rotation: [0.1, 0, 0.25],
      scale: [0.5, 0.5, 0.5],
      w: { position: -0.14, scale: 0.48 },
    },
  ];
}

/** M3 (b): the 4D sector-sweep case — two 4D maps under a
 * TWISTED order-3 kaleidoscope (`plane: "xz", twist: 1`, a genuine double
 * rotation), so `stepSector4`'s one whole backward 4x4 (`stepBack4`, never
 * a (cos, sin) pair) carries real w mixing. Queried at a NONZERO `w0`
 * inside the attractor's w support (the def scales it from the probed
 * radius), identity rotor. */
export function surfaceAff4Kaleido(): Transform[] {
  return [
    {
      id: 0,
      position: [0.45, 0.1, 0.2],
      rotation: [0, 0.2, 0],
      scale: [0.55, 0.55, 0.55],
      w: { position: 0.3, rotation: { xw: 0.35 } },
    },
    {
      id: 1,
      position: [-0.2, 0.4, -0.3],
      rotation: [0.15, 0, 0.1],
      scale: [0.5, 0.5, 0.5],
      w: { position: -0.2, rotation: { zw: 0.25 } },
    },
  ];
}

/** M3 (c)'s BASE: three contracting maps with live w blocks — the
 * 4D final-lens system's inner attractor (see {@link surfaceAff4Final}). */
export function surfaceAff4FinalBase(): Transform[] {
  return [
    {
      id: 0,
      position: [0.35, 0.25, -0.3],
      rotation: [0.1, 0, 0.2],
      scale: [0.5, 0.5, 0.5],
      w: { position: 0.1, rotation: { yw: 0.3 } },
    },
    {
      id: 1,
      position: [-0.3, 0.35, 0.25],
      rotation: [0, 0.25, 0],
      scale: [0.52, 0.52, 0.52],
      w: { position: -0.12, rotation: { xw: -0.2 } },
    },
    {
      id: 2,
      position: [0.2, -0.35, -0.2],
      rotation: [0.3, 0.1, 0],
      scale: [0.48, 0.48, 0.48],
      w: { position: 0.06, scale: 0.5 },
    },
  ];
}

/** M3 (c): a 4D affine FINAL lens with a live w block (w offset +
 * yw rotation over a rotated, offset, isotropically shrunk affine part —
 * surface-de-gpu-pack4.test.ts's `fourDFinalTransform` shape with a smaller w
 * offset, so the posed slice still cuts the lensed set), exercising the
 * packed `final4M`/`final4T`/`final4SigmaMin` tail and the oracle's own
 * lens prologue. The def views it through a NON-identity `xw` pose rotor. */
export function surfaceAff4Final(): Transform {
  return {
    id: 99,
    position: [0.2, -0.1, 0.15],
    rotation: [0.3, -0.2, 0.1],
    scale: [0.7, 0.7, 0.7],
    w: { position: -0.05, rotation: { yw: 0.2 } },
    post: SURFACE_BENCH_POST,
  };
}

/** M4's boxfold base: `surface-de-4d.fixture.ts`'s `pureBoxfoldPair4`
 * verbatim (same numbers, same seed of live w blocks) — bench and CPU
 * tests pin the identical system on purpose. Isometric branches only
 * (sigma_c = 1 on every one of the 81), so `fold4Boxfold` is the fold4
 * leg's cheapest, cleanest-selection-boundary fixture; `fold4Kaleido` and
 * `fold4Slab` below reuse it under different views/symmetry. */
export function surfaceFold4Boxfold(): Transform[] {
  return [
    {
      id: 0,
      position: [0.4, 0.1, 0],
      rotation: [0.3, 0.2, 0],
      scale: [0.45, 0.45, 0.45],
      w: { position: 0.3, rotation: { xw: 0.3 } },
      variations: [{ type: "boxfold", weight: 1 }],
    },
    {
      id: 1,
      position: [-0.35, -0.2, 0.3],
      rotation: [0, 0.5, 0.1],
      scale: [0.5, 0.5, 0.5],
      w: { position: -0.3, rotation: { xw: 0.3 } },
      variations: [{ type: "boxfold", weight: 0.9 }],
    },
  ];
}

/** M4's mandelbox base: `surface-de-4d.fixture.ts`'s
 * `pureMandelboxPair4` verbatim — the RETUNED weights (1.3/1.2) and small
 * scales (0.12/0.13) the CPU suite settled on so the width-12 frontier
 * actually SATURATES at a shallow depth (~20): see that test file's doc
 * for why a naive weight/scale rescale of 3D's own pair spreads u-space
 * out too far and never saturates, which would defeat the point of a
 * 243-branch (mandelbox = boxfold × spherefold) fixture. Do NOT swap in a
 * deeper/heavier variant here — the CPU oracle at 243 branches × 700
 * queries × 7 classifier probes is already this leg's most expensive CPU
 * work. */
export function surfaceFold4Mandelbox(): Transform[] {
  return [
    {
      id: 0,
      position: [0.3, -0.15, 0.1],
      rotation: [0.2, 0.4, 0],
      scale: [0.12, 0.12, 0.12],
      w: { position: 0.15, rotation: { xw: 0.25 } },
      variations: [{ type: "mandelbox", weight: 1.3 }],
    },
    {
      id: 1,
      position: [-0.25, 0.2, -0.2],
      rotation: [0.1, 0, 0.3],
      scale: [0.13, 0.13, 0.13],
      w: { position: -0.15, rotation: { xw: 0.25 } },
      variations: [{ type: "mandelbox", weight: 1.2 }],
    },
  ];
}

/** M5b's RECURSIVE spherefold pair — `scripts/slab-adaptive.harness.ts`'s
 * own "SPHERE MAPS" fixture verbatim (the panel whose adaptive IoU the
 * cover's 16 pieces read 0.837 on), so the bench and the sheet that chose
 * {@link SLAB_COVER_PIECES} pin the identical system. Two spherefold maps
 * with live w blocks: every fold branch this fixture can take includes the
 * mid INVERSION, which is exactly the family `slabExact4` refuses and the
 * bounded midpoint cover exists for. */
export function surfaceCover4SpherefoldPair(): Transform[] {
  return [
    {
      id: 0,
      position: [0.3, 0.1, 0],
      rotation: [0.3, 0.2, 0],
      scale: [0.12, 0.12, 0.12],
      w: { rotation: { xw: 0.45 } },
      variations: [{ type: "spherefold", weight: 0.9 }],
    },
    {
      id: 1,
      position: [-0.25, -0.2, 0.2],
      rotation: [0, 0.5, 0.1],
      scale: [0.11, 0.11, 0.11],
      w: { rotation: { yw: 0.4 } },
      variations: [{ type: "spherefold", weight: 1.1 }],
    },
  ];
}

/** M5b's FAN-HEAVY fixture: two mandelbox corners and two boxfold binders
 * of {@link hyperkifs} — the preset whose thick slices outran the driver's
 * submission deadline — so the covered fold4 body walks both of its wide
 * fans (243 and 81 branches) with a full frontier at every level. That is
 * the shape the body's GROUP SKIP exists for, and the CPU oracle walks
 * every branch, so this row is what holds the skip to a value no-op. Four
 * maps of the sixteen and {@link COVER4_BOX_KIFS_SHARE} of the query mix
 * keep the oracle to seconds. */
export function surfaceCover4BoxKifs(): Transform[] {
  const maps = hyperkifs();
  return [maps[0], maps[3], maps[8], maps[13]].map((t, id) => ({ ...t, id }));
}

/** The share of `affine4Queries`' 700 the fan-heavy cover fixture runs. */
export const COVER4_BOX_KIFS_SHARE = 0.15;

/** The authored lengths one dimension up: {@link
 * surfaceFoldParameterizedPair}'s two maps (same affine parts, same
 * authored lengths) given live w blocks, so the fold4 core reads the fold's
 * radii at ALL THREE of its own branch
 * sites — including the FOURTH box axis, whose `pw0/pw1/pw2` preimages and
 * `4·wall²` visible-radius bound are the one genuinely new place a wall
 * that arrived as the frozen 1 would show up. `surface-de-4d.ts` SHARES
 * `SurfaceFoldRadii`/`surfaceFoldRadii` with 3D rather than redefining it,
 * and this row is what would catch that sharing coming apart: a 3D system
 * and its 4D lift resolving an absent field differently is exactly how the
 * two dimensions start rendering different objects.
 *
 * `Transform[]` with a `w` extension, not `Transform4[]` — the fold4
 * family's own convention (see {@link surfaceFold4Boxfold}). Eligible,
 * `deHasFolds4` true, R 0.8265. */
export function surfaceFold4Parameterized(): Transform[] {
  return [
    {
      id: 0,
      position: [0.4, 0.1, 0],
      rotation: [0.3, 0.2, 0],
      scale: [0.45, 0.45, 0.45],
      w: { position: 0.2, rotation: { xw: 0.3 } },
      variations: [
        {
          type: "mandelbox",
          weight: 1,
          minRadius: 0.375,
          fixedRadius: 0.5,
          boxLimit: 0.75,
        },
      ],
    },
    {
      id: 1,
      position: [-0.35, -0.2, 0.3],
      rotation: [0, 0.5, 0.1],
      scale: [0.2, 0.2, 0.2],
      w: { position: -0.1, rotation: { yw: 0.25 } },
      variations: [
        {
          type: "spherefold",
          weight: 0.9,
          minRadius: 0.25,
          fixedRadius: 0.5,
          boxLimit: 2,
        },
      ],
    },
  ];
}

/** The 4D lens leg's boxfold LENS final — `surface-de-4d.fixture.ts`'s
 * `boxfoldFinal4` verbatim (same numbers, same live w block): bench and
 * CPU tests pin the identical lens, the same discipline
 * `surfaceFold4Boxfold`'s `pureBoxfoldPair4` copy above already follows.
 * Reused over BOTH an affine base (`lens4BoxPostOverAffine`, and re-viewed
 * through `aff4Slab`'s own slab as `lens4Slab`) and a fold base
 * (`lens4BoxOverFold`, "the same boxfold final" over `fold4Boxfold`'s own
 * pair) rather than forking a second fixture per base — one lens, three
 * views/bases, mirroring how `fold4Kaleido`/`fold4Slab` reuse
 * `surfaceFold4Boxfold` above. */
export function surfaceLens4BoxfoldFinal(): Transform {
  return {
    id: 199,
    position: [0.15, -0.1, 0.05],
    rotation: [0.2, 0.3, 0.1],
    scale: [0.9, 0.9, 0.9],
    w: { position: 0.1, rotation: { yw: 0.2 } },
    variations: [{ type: "boxfold", weight: 0.55 }],
    post: SURFACE_BENCH_POST,
  };
}

/** The 4D lens leg's mandelbox LENS final over the affine (`pentatope`)
 * base — `lens4MandelboxOverAffine`, the 243-branch lens fan and this
 * leg's widest per-query branch count. A FRESH weight (~1.1, an
 * EXPANDING lens) rather than `surface-de-4d.fixture.ts`'s own
 * `mandelboxFinal4` (weight 0.6, shrinking): mirrors 3D's own M1b
 * decision (`surfaceLensMandelboxFinal`, weight 1 vs `surface-de-fold.test.ts`'s
 * own mandelbox-lens fixture) to retune the CPU test's fixture for this
 * leg's field-class/worst-case role rather than reuse it verbatim — a
 * growing lens is also the shape that most exercises the
 * `surface4ToleranceR` fix above (its `visibleBoundingRadius` clears its
 * `boundingRadius` by a wide margin). It carries the shared post so every
 * member of the one-pipeline lens4 family has the same compile-gated params
 * tail; 3D's separate boxfold row is the march-stable posted control. */
export function surfaceLens4MandelboxFinal(): Transform {
  return {
    id: 198,
    position: [0.1, 0.05, -0.1],
    rotation: [0.15, -0.2, 0.25],
    scale: [0.85, 0.85, 0.85],
    w: { position: -0.08, rotation: { yw: -0.2 } },
    variations: [{ type: "mandelbox", weight: 1.1 }],
    post: SURFACE_BENCH_POST,
  };
}

/** The A4-chamber-aligned pentatope — tiling.ts's own A4 chamber axes, so
 * the tiled legs' queries land on real content inside the cell (the
 * standard menu pentatope has a different orientation; an empty chamber
 * would be a vacuous success). Shared by the M5c wall-split leg and the
 * M5d split-plus-cover leg — the two tiled fixtures' common base. */
export function tiledAlignedPentatope(): Transform[] {
  return [
    [-0.6325, -0.3651, -0.2582, -0.2],
    [0.6325, -0.3651, -0.2582, -0.2],
    [0, 0.7303, -0.2582, -0.2],
    [0, 0, 0.7746, -0.2],
    [0, 0, 0, 0.8],
  ].map(([x, y, z, w], id) => ({
    id,
    position: [x, y, z],
    rotation: [0, 0, 0],
    scale: [0.5, 0.5, 0.5],
    w: { position: w },
  }));
}
