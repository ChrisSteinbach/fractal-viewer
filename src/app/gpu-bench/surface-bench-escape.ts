import type { SurfaceKernelConfig } from "./surface-rows";
import { SURFACE_FOLD_BEAM_WIDTH } from "../../bounds/surface-de-state";
import { surfaceWgFor } from "./surface-config";
import {
  surfaceForwardBindGroupLayout,
  buildSurfacePipeline,
  ensureSurfaceForwardEvalBuffers,
  runSurfaceEvalDispatch,
  type SurfaceEscapeSystemState,
} from "./surface-device";
import { surfaceDeKernelWgsl } from "../../distance/surface-de-gpu";
import { describeError } from "./page";
import {
  packEscapeGpuParams,
  packEscapeGpuMaps,
} from "../../distance/surface-de-gpu-pack";
import {
  compareSurfaceForwardAgreement,
  SURFACE_ESCAPE_FLIP_CAP,
  surfaceEvalTol,
} from "./surface-compare";
import {
  estimateEscapeDistanceF32,
  forwardQueryStable,
  boundaryRingUnstable,
} from "./surface-mirrors";
import { forwardExclusionBudgetNotes } from "./surface-caps";
import type {
  SurfaceAgreementContext,
  SurfaceBenchReporter,
} from "./surface-bench-context";
import type { Transform, SymmetryParams } from "../../shape/types";
import type { TwistAuthored } from "../../shape/twist";
import { withSurfaceBenchPost } from "./surface-systems";
import {
  analyzeEscapeSystem,
  buildEscapeDE,
  estimateEscapeDistance,
  ESCAPE_LINK_SPHEREFOLD,
} from "../../distance/escape-de";
import { escapeQueries } from "./surface-queries";
import type { Vec3 } from "../../shape/vec";

export async function prepareEscapeFixtures(reporter: SurfaceBenchReporter) {
  const { activity, results, render, status } = reporter;

  // ----- Escape-time systems: a SEPARATE gate + CPU oracle -----
  // `buildSurfaceDE` refuses these shapes by design (single non-contracting
  // pure-fold map — `analyzeEscapeSystem` is its deliberate complement), so
  // they never enter `systemDefs`/`systems` above and never touch
  // `deHasFolds`/fold/affine routing. Five SINGLE-MAP systems: both fold arms
  // gated solo (boxfold, spherefold), both together (mandelbox), an off-axis
  // rotated/scaled matrix with a negative fold weight, and a second
  // spherefold carrying the live post-affine. The radial-only spherefold is
  // deliberate: the replaced posted Mandelbox fixture put 242/700 queries
  // outside the existing f32-stability gate even after reducing the post.
  // This replacement is a POST-WIRE row, not a second shape census: none of
  // its 700 f64 samples reaches the nominal DE < 0.02 shell. Its first run's
  // 286 exclusions were instead the stale f32 twin documented above; after
  // that twin applies the post, all 700 queries are stable and still compare
  // the GPU's posted result against the independent f64 oracle.
  //
  // THREE MORE SINCE THE CHAIN LANDED, and they are the load-bearing ones
  // for the chain: the orbit CYCLES through the document's transform list,
  // so on any single-map fixture the whole inner step is a no-op and every
  // mutation of it passes (the bulb leg's sigma_max lesson, one level up).
  // So `escChainPair` runs two links whose FOLD KIND, weight and matrix
  // all differ (a kernel that read slot 0 every step, or applied the
  // links in the wrong order, gets a different orbit); `escChainTriple`
  // adds the third fold kind, so both `kind` dispatches are exercised
  // per-link rather than per-system; and `escChainKaleido` is the same
  // pair under a 5-fold kaleidoscope, because the query-space wedge fold
  // is equally a no-op on every unsymmetrised row.
  //
  // AND FOUR CROSS-FAMILY ROWS SINCE THE POWER LINKS (their own block at
  // the end of the list, with the measured exclusion budget that picked
  // their pre-scales): every row above is fold-only, so none of them
  // reaches the two POWER link kinds, the `kind < 4` guard that keeps them
  // out of the fold pair, or the chain-level `logEstimate` flag.
  const escapeSystemDefs: {
    name: string;
    transforms: Transform[];
    seed: number;
    symmetry?: SymmetryParams;
    /** The chain twist (`twist.ts`'s authored block) the DE builds with —
     * absent on every row that predates the field, so the untwisted rows
     * remain the twist legs' controls. */
    twist?: TwistAuthored;
  }[] = [
    {
      name: "escMandelbox",
      seed: 401,
      transforms: [
        {
          id: 0,
          position: [0.4, 0.3, 0.2],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "mandelbox", weight: 2 }],
        },
      ],
    },
    {
      name: "escBoxfold",
      seed: 402,
      transforms: [
        {
          id: 0,
          position: [0.4, 0.3, 0.2],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "boxfold", weight: 2 }],
        },
      ],
    },
    {
      name: "escSpherefold",
      seed: 403,
      transforms: [
        {
          id: 0,
          position: [0.4, 0.3, 0.2],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "spherefold", weight: 2 }],
        },
      ],
    },
    {
      name: "escSpherefoldPost",
      seed: 405,
      transforms: withSurfaceBenchPost([
        {
          id: 0,
          position: [0.4, 0.3, 0.2],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "spherefold", weight: 2 }],
        },
      ]),
    },
    {
      name: "escMandelboxRot",
      seed: 404,
      transforms: [
        {
          id: 0,
          position: [0.2, -0.3, 0.35],
          rotation: [0.3, 0.2, 0.5],
          scale: [1.1, 0.9, 1.2],
          variations: [{ type: "mandelbox", weight: -2.2 }],
        },
      ],
    },
    // The chain rows — escape-chain.harness.ts's own fixtures,
    // which is where their measured bound/step-violation and fill numbers
    // come from.
    {
      name: "escChainPair",
      seed: 406,
      transforms: [
        {
          id: 0,
          position: [0.4, 0.3, 0.2],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "mandelbox", weight: 2 }],
        },
        {
          id: 1,
          position: [0, 0, 0],
          rotation: [0, (20 * Math.PI) / 180, 0],
          scale: [1, 1, 1],
          variations: [{ type: "boxfold", weight: 1.6 }],
        },
      ],
    },
    {
      name: "escChainTriple",
      seed: 407,
      transforms: [
        {
          id: 0,
          position: [0.4, 0.3, 0.2],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "mandelbox", weight: 2 }],
        },
        {
          id: 1,
          position: [0, 0, 0],
          rotation: [0, (20 * Math.PI) / 180, 0],
          scale: [1, 1, 1],
          variations: [{ type: "boxfold", weight: 1.6 }],
        },
        {
          id: 2,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "spherefold", weight: 1.2 }],
        },
      ],
    },
    {
      name: "escChainKaleido",
      seed: 408,
      symmetry: { order: 5, plane: "xz" },
      transforms: [
        {
          id: 0,
          position: [0.4, 0.3, 0.2],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "mandelbox", weight: 2 }],
        },
        {
          id: 1,
          position: [0, 0, 0],
          rotation: [0, (20 * Math.PI) / 180, 0],
          scale: [1, 1, 1],
          variations: [{ type: "boxfold", weight: 1.6 }],
        },
      ],
    },
    // The chain whose links carry DIFFERENT fold apparatus from
    // each other. `EscapeLink` holds its own `boxLimit`/`minRadius2`/
    // `fixedRadius2` resolved at build, and the two shader mirrors pack one
    // slot per link — so the case a per-DOCUMENT wire would pass and a
    // per-LINK one must not is exactly this: link 0 a mandelbox at
    // (0.375, 0.5, 0.75), link 1 a boxfold at wall 3. A kernel that read
    // link 0's radii for every step, or hoisted one set out of the cycle,
    // agrees with its oracle on every other escape row here, where the
    // links either share the classic set or there is only one link.
    //
    // Link 1's sphere pair is ABSENT on purpose, and it is the half of the
    // fixture that pins "absent means classic" ACROSS THE WIRE: a boxfold
    // reads no sphere radii, but the link still packs some, and they must
    // arrive as 0.5/1 (0.25/1 squared) rather than as zeros or as link 0's
    // 0.25/0.5. A per-link wire that zero-filled the fields its own fold
    // kind ignores would look correct until a chain mixed kinds.
    {
      name: "escChainParameterized",
      seed: 409,
      transforms: [
        {
          id: 0,
          position: [0.4, 0.3, 0.2],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [
            {
              type: "mandelbox",
              weight: 2,
              minRadius: 0.375,
              fixedRadius: 0.5,
              boxLimit: 0.75,
            },
          ],
        },
        {
          id: 1,
          position: [-0.1, 0.2, 0],
          rotation: [0.2, 0, 0.1],
          scale: [1, 1, 1],
          variations: [{ type: "boxfold", weight: 1.5, boxLimit: 3 }],
        },
      ],
    },
    // The CROSS-FAMILY rows. A link may now be one of two POWER
    // maps (`ESCAPE_LINK_BULB` 4, `ESCAPE_LINK_QSQUARE` 5) beside the three
    // folds, and every row above is fold-only — so all four of the
    // feature's moving parts are invisible to them: the kernels' `kind < 4`
    // GUARD (a power kind reaching the fold pair satisfies BOTH `!= 2` and
    // `!= 1` and silently runs both folds — escape-de.ts's EscapeLinkKind
    // doc names that hazard), the two power bodies and their local factors
    // (`8·|y|⁷`, `2·|y|`), and `EscapeDE.logEstimate` on the wire
    // (`escParams.w`, offset 268), which swaps the whole chain's estimate
    // from `r / dr` to the Böttcher form `0.5·r·ln r / dr`. A fold-only
    // chain packs 0 there, so the nine rows above ALSO pin that the flag
    // leaves them bit-identical.
    //
    // The four cover the power kinds in every chain POSITION, which is
    // what a `kind` read from the wrong slot would survive otherwise: the
    // first two put one in the TAIL (a kernel reading the params block's
    // frozen HEAD link for every step runs mandelbox twice and fails),
    // `escChainPowerMid` puts one BETWEEN two folds of different kinds in a
    // 3-cycle (so the guard is exercised per-link rather than per-system,
    // and the fold links' own radii lanes must still arrive intact past a
    // link that reads none), and `escChainBulbPair` is the two-power chain
    // the module doc calls "a genuinely new set" — the only row where a
    // power map is link 0, i.e. the one the head-link ballast agrees with.
    //
    // PRE-SCALES ARE MEASURED, not tuned by eye: a power link is stiff
    // (`escapeLinkStiffnessLimit`), so its `scale` is what keeps the object
    // off both walls — empty on one side, near-solid on the other. Measured
    // on the CPU oracle at these exact parameters (bailout-ball fill /
    // queries the ENSEMBLE classifier excludes of 700 / queries landing in
    // the mix's own `DE < 0.02` boundary shell), against the two fold-only
    // controls:
    //
    //   escMandelbox     (control)  fill 3.42%  excl  58  nearBnd 283
    //   escChainPair     (control)  fill 1.56%  excl  71  nearBnd 281
    //   escChainBulb                fill 7.71%  excl  72  nearBnd 106
    //   escChainQsquare             fill 6.18%  excl  57  nearBnd 285
    //   escChainPowerMid            fill 7.62%  excl   1  nearBnd 144
    //   escChainBulbPair            fill 9.57%  excl  22  nearBnd 300
    //
    // — every row inside `SURFACE_ESCAPE_EXCLUDED_CAP` (140) with room to
    // spare, and three of the four BELOW the fold controls. That is not
    // luck and it is worth writing down: a power orbit escapes
    // super-exponentially, so its membership decision is made in one or two
    // steps and there is far less of the marginal population the ensemble
    // classifier exists to bracket. The prediction going in was the
    // opposite (`8·r⁷` at r ~ 1.2 is ~27x per link against the folds' ~8x),
    // and it is wrong about the CLASSIFIER for the same reason cycling
    // rescued the stiff chains: the query re-enters after every link.
    //
    // HOW THAT TABLE WAS OBTAINED IS THE REUSABLE PART, and the next
    // person adding an escape fixture should start here rather than
    // guessing a parameter and running the GPU six times. The `excluded`
    // column costs NO GPU: `forwardQueryStable` compares this file's f32
    // twin against the f64 oracle and nothing else, so a candidate's
    // exclusion budget — the one number a new forward-orbit row can
    // plausibly fail its cap on — is a pure function of the fixture,
    // computable in about a second per candidate. Sweep the parameter on
    // the CPU, pick, and spend the bench run on the question only a real
    // driver can answer (`failures`, `chaoticFlips`, `maxAbsErr`). The
    // measured runs then confirmed the method rather than merely using
    // it: every `excluded` above came back IDENTICAL from both adapters.
    //
    // AND PICK FOR WHAT THE ROW TESTS, not for the smallest number. The
    // instructive rejection is `mbox2 -> bulb` at pre-scale 0.5: excl 10
    // — the cheapest candidate measured, five rows better than the one
    // shipped — but its object is small enough (fill 3.00%) that the
    // query mix's chord bisection lands only 16 of 700 queries in the
    // `DE < 0.02` shell, against 106 at 0.4. A nearly-free row that
    // samples the far field is worth less than a slightly dearer one that
    // samples the boundary, which is where a distance estimator is
    // actually hard. Pre-scale 0.3 was rejected from the other side (excl
    // 96, fill 25.77% — legal, and a richer object, but 96 of the 140
    // budget spent for it). The same two-sided read picked the others:
    // qsquare 0.4 over 0.5 (fill 6.18% vs 1.30%, nearBnd 285 vs 269, for
    // excl 57 vs 42) and the mid-chain bulb at 0.3 over 0.4 (fill 7.62%
    // vs 2.42% at excl 1 vs 40).
    //
    // AND THE ROWS THEMSELVES, MEASURED ON BOTH ADAPTERS (private w12
    // s2=off wg64, n=700 each; `--display=:0` real Iris Xe / gen-12lp
    // first, the default SwiftShader run second). fail / maxAbs / p99Abs /
    // excluded / verified chaotic flips:
    //
    //   escChainBulb      0  2.98e-6  8.52e-7  72  1  |  0  3.91e-6  9.54e-7  72  0
    //   escChainQsquare   0  7.70e-6  7.42e-7  57  0  |  0  7.70e-6  7.38e-7  57  0
    //   escChainPowerMid  0  2.51e-6  1.00e-6   1  0  |  0  7.43e-6  9.18e-7   1  0
    //   escChainBulbPair  0  1.53e-5  5.27e-6  22  3  |  0  1.74e-5  6.98e-6  22  0
    //
    // Both adapters gate CLEAN on all four, worst flip count 3 against
    // `SURFACE_ESCAPE_FLIP_CAP`'s 7 and worst exclusion 72 against 140, so
    // NO cap moved and none needed to (the cross-family work went in
    // expecting to have to argue for one). `excluded` is
    // adapter-INDEPENDENT by construction — the ensemble classifier is
    // CPU-only — and it duly reads identical in both columns, which is the
    // same cross-adapter identity the escChainKaleido false-failure
    // diagnosis leaned on. The real-Iris run is the one that judges these
    // rows (this file's standing advice for every forward-orbit leg); the
    // SwiftShader run's only failure is the pre-existing, known
    // SwiftShader-only `escChainKaleido` false failure (fail=5, flips=21,
    // maxAbs 1.333), reproduced here bit for bit and untouched by these
    // fixtures.
    {
      name: "escChainBulb",
      seed: 410,
      transforms: [
        {
          id: 0,
          position: [0.4, 0.3, 0.2],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "mandelbox", weight: 2 }],
        },
        {
          id: 1,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          // The pre-scale IS the parameter here (escape-de.ts's POWER LINKS
          // ARE STIFF table): 0.4 sits mid-range of the measured 0.2-1.0
          // span where this chain renders, at 7.71% ball fill.
          scale: [0.4, 0.4, 0.4],
          variations: [{ type: "bulb", weight: 1 }],
        },
      ],
    },
    {
      name: "escChainQsquare",
      seed: 411,
      transforms: [
        {
          id: 0,
          position: [0.4, 0.3, 0.2],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "mandelbox", weight: 2 }],
        },
        {
          id: 1,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.4, 0.4, 0.4],
          variations: [{ type: "qsquare", weight: 1 }],
        },
      ],
    },
    {
      name: "escChainPowerMid",
      seed: 412,
      transforms: [
        {
          id: 0,
          position: [0.4, 0.3, 0.2],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "boxfold", weight: 1.6 }],
        },
        {
          id: 1,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.3, 0.3, 0.3],
          variations: [{ type: "bulb", weight: 1 }],
        },
        {
          id: 2,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "spherefold", weight: 1.2 }],
        },
      ],
    },
    {
      name: "escChainBulbPair",
      seed: 413,
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          variations: [{ type: "bulb", weight: 1 }],
        },
        {
          id: 1,
          position: [0, 0, 0],
          // Rotated, or the two links would be the same map and the row
          // could not tell a cycle from a single map re-applied.
          rotation: [0, (20 * Math.PI) / 180, 0],
          scale: [0.5, 0.5, 0.5],
          variations: [{ type: "bulb", weight: 1 }],
        },
      ],
    },
    {
      // The reference construction's twist on a two-link chain — the
      // offset is load-bearing (the marching ball grows to 4 + |b|, the
      // set shifts), and this row is what a twisted preset would ride.
      name: "escChainTwisted",
      seed: 413,
      twist: {
        rotation: [0, -0.9272952180016122, 0],
        offset: [1.4, 1.4, 1.4],
      },
      transforms: [
        {
          id: 0,
          position: [0.4, 0.3, 0.2],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "mandelbox", weight: 2 }],
        },
        {
          id: 1,
          position: [0, 0, 0],
          rotation: [0, (20 * Math.PI) / 180, 0],
          scale: [1, 1, 1],
          variations: [{ type: "boxfold", weight: 1.6 }],
        },
      ],
    },
    {
      // Rotation-only — isolates the twist's rotation from its offset, so
      // a flag or lane mixup between them names itself.
      name: "escChainTwistedRotation",
      seed: 414,
      twist: { rotation: [0.5, -0.3, 0.9] },
      transforms: [
        {
          id: 0,
          position: [0.4, 0.3, 0.2],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "mandelbox", weight: 2 }],
        },
        {
          id: 1,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "spherefold", weight: 1.2 }],
        },
        {
          id: 2,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "boxfold", weight: -1.5 }],
        },
      ],
    },
    {
      // The COMMUTING control: origin-centred box folds under a 90-degree
      // z twist — the one twist that reproduces the untwisted estimates
      // on-axis (escape-de.test.ts's certification), so this row reads
      // against escMandelbox-class rows as a no-op-on-the-axis check while
      // staying load-bearing off it.
      name: "escChainTwistedCommuting",
      seed: 415,
      twist: { rotation: [0, 0, Math.PI / 2] },
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "boxfold", weight: 3 }],
        },
        {
          id: 1,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "mandelbox", weight: 2 }],
        },
      ],
    },
    {
      // Twist under the kaleidoscope: the query wedge fold composes with
      // the per-step twist (the doc's E = g^-1(M) argument holds verbatim),
      // and this row pins the two isometries' order on the wire.
      name: "escChainTwistKaleido",
      seed: 416,
      symmetry: { order: 3, plane: "xz" },
      twist: { rotation: [0.4, 0, 0] },
      transforms: [
        {
          id: 0,
          position: [0.4, 0.3, 0.2],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "mandelbox", weight: 2 }],
        },
        {
          id: 1,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "boxfold", weight: 1.6 }],
        },
      ],
    },
  ];
  const escapeSystems: SurfaceEscapeSystemState[] = [];
  for (const def of escapeSystemDefs) {
    status(`cpu oracle: ${def.name}…`);
    activity.setState("cpu", `Surface escape CPU oracle — ${def.name}`);
    await new Promise<void>((resolve) => setTimeout(resolve));
    try {
      // The kaleidoscope row carries a symmetry, so both gate
      // and build take the def's own (the others default to order 1,
      // exactly as before).
      const symmetry = def.symmetry;
      const eligibility = analyzeEscapeSystem(def.transforms, null, symmetry);
      if (eligibility.status === "ineligible") {
        results.notes.push(
          `${def.name}: skipped — ${eligibility.reasons.join("; ")}`,
        );
      } else {
        const de = buildEscapeDE(
          def.transforms,
          null,
          symmetry,
          def.twist ?? null,
        );
        const queries = escapeQueries(de, def.seed);
        const cpu64 = queries.map((q) => estimateEscapeDistance(de, q));
        const cpu32 = queries.map((q) => estimateEscapeDistanceF32(de, q));
        const R = de.boundingRadius;
        // The f32-stability gate (compareSurfaceForwardAgreement's doc):
        // only queries the ENSEMBLE classifier (forwardQueryStable — the
        // fround twin at the query plus its six one-ULP neighbors, all
        // agreeing with the f64 oracle) enter the GPU comparison below —
        // MINUS the boundary rings' widening (boundaryRingUnstable's doc):
        // a query whose twin value at 2..8 ULP has already left the f64
        // oracle's tolerance is parked on the estimate's own
        // discontinuity, where every realization coin-flips.
        const escapeEvalF32 = (q: Vec3): number =>
          estimateEscapeDistanceF32(de, q);
        const ensembleStable = cpu64.map((c64, i) =>
          forwardQueryStable(
            escapeEvalF32,
            queries[i],
            c64,
            surfaceEvalTol(c64, R),
          ),
        );
        const boundaryUnstable = cpu64.map(
          (c64, i) =>
            ensembleStable[i] &&
            boundaryRingUnstable(
              escapeEvalF32,
              queries[i],
              c64,
              surfaceEvalTol(c64, R),
            ),
        );
        const stable = ensembleStable.map((s, i) => s && !boundaryUnstable[i]);
        escapeSystems.push({
          name: def.name,
          de,
          queries,
          cpu64,
          cpu32,
          stable,
          stabilityExcluded: ensembleStable.filter((s) => !s).length,
          boundaryExcluded: boundaryUnstable.filter((b) => b).length,
        });
      }
    } catch (e) {
      results.notes.push(`${def.name}: skipped — ${describeError(e)}`);
    }
    render();
  }
  const escapePostSystem = escapeSystems.find(
    (system) => system.name === "escSpherefoldPost",
  );
  if (
    escapePostSystem?.de.links.length !== 1 ||
    escapePostSystem.de.links[0].kind !== ESCAPE_LINK_SPHEREFOLD ||
    escapePostSystem.de.links[0].postM === null
  ) {
    throw new Error(
      "required post-affine escape fixture escSpherefoldPost did not build live",
    );
  }
  return escapeSystems;
}

export async function runEscapeAgreement(
  context: SurfaceAgreementContext,
  escapeSystems: SurfaceEscapeSystemState[],
): Promise<void> {
  const {
    config,
    activity,
    results,
    render,
    status,
    device,
    configLabel,
    canaryCheck,
    failures,
  } = context;

  // ----- M2: the ESCAPE core's agreement leg — GATING -----
  // Forward escape-time systems never enter `systems` above — `buildSurfaceDE`
  // refuses their shape by design — so `escapeSystems` (built right after
  // the systemDefs CPU-oracle loop) is the only source for this leg. One
  // pipeline for every system: the escape core takes no width/variant/
  // stage2 sweep (inert, like the affine ladder), and its maps binding
  // carries the formula CHAIN rather than inverse descent maps
  // (one `GpuMap` per link, `packEscapeGpuMaps`), so this leg
  // gets its own bind group layout and buffers helper rather than
  // `ensureSurfaceEvalBuffers`'s descent-shaped one.
  if (escapeSystems.length > 0) {
    const escapeEvalConfig: SurfaceKernelConfig = {
      core: "escape",
      variant: "private",
      width: SURFACE_FOLD_BEAM_WIDTH,
      stage2: false,
      wg: surfaceWgFor(config, "private"),
    };
    const label = configLabel(escapeEvalConfig);
    status(`agreement: compiling ${label}…`);
    activity.setState("gpu", `Surface DE agreement — ${label}`);
    const escapeLayout = surfaceForwardBindGroupLayout(device);
    const escapePipelineLayout = device.createPipelineLayout({
      label: "surface-de escape pipeline layout",
      bindGroupLayouts: [escapeLayout],
    });
    let escapePipeline: GPUComputePipeline | null = null;
    let escapeCompileMs = 0;
    try {
      const code = surfaceDeKernelWgsl({
        mode: "eval",
        core: "escape",
        width: escapeEvalConfig.width,
        workgroupSize: escapeEvalConfig.wg,
        sharedFrontier: false,
        bnbStage2: false,
      });
      ({ pipeline: escapePipeline, compileMs: escapeCompileMs } =
        await buildSurfacePipeline(
          device,
          escapePipelineLayout,
          code,
          "evalQueries",
          `surface-de eval ${label}`,
        ));
    } catch (e) {
      failures.compileFailed = true;
      results.notes.push(`agreement ${label}: ${describeError(e)}`);
    }
    if (escapePipeline !== null) {
      const pipeline = escapePipeline;
      for (const sys of escapeSystems) {
        status(`agreement: ${label} × ${sys.name}…`);
        await ensureSurfaceForwardEvalBuffers(
          device,
          escapeLayout,
          sys,
          packEscapeGpuParams(sys.de, {
            itemCount: sys.queries.length,
            cutoff: 0,
          }),
          // The chain the kernel cycles through.
          packEscapeGpuMaps(sys.de),
        );
        const t0 = performance.now();
        const gpu = await runSurfaceEvalDispatch(
          device,
          pipeline,
          sys,
          escapeEvalConfig.wg,
        );
        const gpuMs = performance.now() - t0;
        const row = compareSurfaceForwardAgreement(
          sys,
          sys.de.boundingRadius,
          (q) => estimateEscapeDistanceF32(sys.de, q),
          escapeEvalConfig,
          gpu,
          escapeCompileMs,
          gpuMs,
        );
        results.agreement.push(row);
        for (const note of forwardExclusionBudgetNotes(row, "escape")) {
          failures.escapeGateFail = true;
          results.notes.push(note);
        }
        const flips = row.chaoticFlips ?? 0;
        if (flips > SURFACE_ESCAPE_FLIP_CAP) {
          failures.escapeGateFail = true;
          results.notes.push(
            `escape agreement ${sys.name}: ${flips} verified chaotic ` +
              `flips (> ${SURFACE_ESCAPE_FLIP_CAP}) — a systematic ` +
              "disagreement is wearing chaos's costume; failing the leg",
          );
        }
        render();
        await new Promise<void>((resolve) => setTimeout(resolve));
      }
    }
    render();
  }

  await canaryCheck("the M2 escape agreement leg");
}
