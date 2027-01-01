import type { SurfaceKernelConfig } from "./surface-rows";
import { SURFACE_FOLD_BEAM_WIDTH } from "../../bounds/surface-de-state";
import { surfaceWgFor } from "./surface-config";
import {
  surfaceForwardBindGroupLayout,
  buildSurfacePipeline,
  ensureSurfaceForwardEvalBuffers,
  runSurfaceEvalDispatch,
  type SurfaceEscape4SystemState,
} from "./surface-device";
import { surfaceDeKernelWgsl } from "../../distance/surface-de-gpu";
import { describeError } from "./page";
import {
  packEscape4GpuParams,
  packEscape4GpuMaps,
  type SurfaceGpu4View,
} from "../../distance/surface-de-gpu-pack4";
import {
  compareSurfaceForwardAgreement,
  SURFACE_ESCAPE_FLIP_CAP,
  surfaceEvalTol,
} from "./surface-compare";
import {
  estimateEscapeDistance4F32,
  liftEscape4F32,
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
import {
  type EscapeDE4,
  analyzeEscapeSystem4,
  buildEscapeDE4,
} from "../../distance/escape-de-4d";
import { withSurfaceBenchPost } from "./surface-systems";
import { symmetryRotation4 } from "../../shape/affine4";
import { escape4Queries, estimateEscape4Composed } from "./surface-queries";
import type { Vec3 } from "../../shape/vec";
import { ESCAPE_LINK_SPHEREFOLD } from "../../distance/escape-de";

export async function prepareEscape4Fixtures(reporter: SurfaceBenchReporter) {
  const { activity, results, render, status } = reporter;

  // ----- Escape4 systems: the escape gate's 4D HALF -----------
  // `analyzeEscapeSystem4` is `analyzeEscapeSystem` with the flatness
  // clause removed and a `bulb` refusal added, so these systems are
  // refused by BOTH 3D gates above (each carries a map that reaches out of
  // the `w = 0` slice) and by `analyzeSurfaceSystem4` (they do not all
  // contract) — a fourth separate gate, and therefore a fourth defs list,
  // query generator, state array and leg. They sit here rather than beside
  // the affine4/fold4 fixtures because what they share is the ORBIT, not
  // the dimension: the whole file's forward-orbit machinery
  // (`forwardQueryStable`, `forwardShadowFlipVerified`,
  // `compareSurfaceForwardAgreement`, `ensureSurfaceForwardEvalBuffers`)
  // serves them unchanged.
  //
  // Each def freezes its own view (rotor + `w0`; `sliceHalfW` is always 0
  // — `packEscape4GpuParams` throws otherwise, because a forward orbit
  // cannot thread a segment). SIX systems, each carrying exactly one thing
  // the others cannot see:
  //
  //   esc4ChainWRot          the headline shape — a two-link fold chain
  //                          whose tail link ROTATES into `w` (`xw` 0.35).
  //                          Identity view, so the orbit is the only 4D
  //                          thing in the row.
  //   esc4SpherefoldPost     a single radial fold with the live post plus a
  //                          small xw rotation, so this row pins the forward
  //                          post wire on a genuinely 4D orbit without the
  //                          Mandelbox's f32-chaotic box seams.
  //   esc4ChainQsquare       the FULL quaternion square beside a fold, at a
  //                          nonzero `w` TRANSLATION (the quaternion `k`
  //                          component), under a NON-IDENTITY rotor. The
  //                          only row with `logEstimate` true, so it is
  //                          also the one that pins `esc4Params.x`.
  //   esc4ChainKaleido       an order-5 kaleidoscope in the `xw` PLANE —
  //                          the one thing the 3D leg structurally cannot
  //                          reach (`analyzeEscapeSystem` refuses a
  //                          kaleidoscope that rotates into 4D), and the
  //                          only user of `SYM_PLANE_CODE4`'s six-plane
  //                          code.
  //   esc4ChainSlice         a nonzero `w0` at the IDENTITY rotor.
  //   esc4ChainSliceRot      the same system at a nonzero `w0` AND a
  //                          non-identity rotor — the CROSS term, and not
  //                          redundant: a kernel that added `w0` to the
  //                          lifted `w` component after the rotor instead
  //                          of inside it passes both single-term rows and
  //                          fails only this one (measured, on
  //                          `liftEscape4F32`'s doc).
  //
  // THE FIXTURE PARAMETERS ARE MEASURED, by the cross-family rows' method:
  // `excluded` is a pure function of the fixture and costs NO GPU (the
  // ensemble classifier compares this file's f32 twin against the f64
  // oracle and nothing else), so the budget was swept on the CPU first and
  // the fixtures picked out of it. Bailout-ball fill (`probeEscapeFill4`,
  // the 4-ball) / ensemble exclusions of 700 / queries landing in the
  // mix's own `DE < 0.02` boundary shell, against the 3D controls for
  // scale:
  //
  //   escMandelbox        (3D control)  fill 3.42%  excl  58  nearBnd 283
  //   escChainPair        (3D control)  fill 1.56%  excl  71  nearBnd 281
  //   esc4ChainWRot                     fill 0.66%  excl  78  nearBnd 176
  //   esc4ChainQsquare                  fill 1.73%  excl  58  nearBnd 163
  //   esc4ChainKaleido                  fill 0.68%  excl  69  nearBnd 174
  //   esc4ChainSlice                    fill 0.46%  excl  44  nearBnd 171
  //   esc4ChainSliceRot                 fill 0.46%  excl  70  nearBnd 178
  //
  // — every measured row inside `SURFACE_ESCAPE_EXCLUDED_CAP` (140) with
  // room to spare, and in the same band as the 3D controls. The new posted
  // spherefold replaces a posted parameterized Mandelbox chain that excluded
  // 250/700 even with a smaller post; changing field class preserves the
  // classifier rather than weakening it. Like its 3D twin it is deliberately
  // a POST-WIRE row rather than a boundary-shape datum (0/700 samples below
  // DE 0.02). Omitting its post from the f32 twin produced 290 base-orbit
  // exclusions (117 uniform + 73 bisection + all 100 origin-cluster); applying
  // the post returns it to 0/700 without a special comparator. The existing
  // f64-oracle gate therefore stays unchanged. `esc4ChainQsquare`'s 0.4
  // pre-scale is `escChainQsquare`'s own, re-measured here rather than inherited
  // (0.5 reads fill 0.29%/nearBnd 151, 0.3 reads 8.50%/nearBnd 158 at excl 61).
  const escape4SystemDefs: {
    name: string;
    transforms: Transform[];
    seed: number;
    symmetry?: SymmetryParams;
    /** The chain twist (`twist.ts`'s authored block, SO(4) rows on the
     * 4D wire) — absent on every row that predates the field. */
    twist?: TwistAuthored;
    view4: (de: EscapeDE4) => SurfaceGpu4View;
  }[] = [
    {
      name: "esc4ChainWRot",
      seed: 801,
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
          // The 4D degree of freedom this whole module exists for: the
          // tail link rotates x toward w, so the orbit leaves the `w = 0`
          // hyperplane even though the query never does.
          w: { rotation: { xw: 0.35 } },
          variations: [{ type: "boxfold", weight: 1.6 }],
        },
      ],
      view4: () => ({
        rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        w0: 0,
        sliceHalfW: 0,
      }),
    },
    {
      name: "esc4SpherefoldPost",
      seed: 802,
      transforms: withSurfaceBenchPost([
        {
          id: 0,
          position: [0.4, 0.3, 0.2],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          w: { rotation: { xw: 0.12 } },
          variations: [{ type: "spherefold", weight: 2 }],
        },
      ]),
      view4: () => ({
        rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        w0: 0,
        sliceHalfW: 0,
      }),
    },
    {
      name: "esc4ChainQsquare",
      seed: 803,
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
          // The pre-scale IS the parameter for a power link (escape-de.ts's
          // POWER LINKS ARE STIFF table); the `w` translation is the `k`
          // component the k-sweep measured, and it is what makes this FULL
          // quaternion square rather than its `w = 0` restriction — the
          // orbit's `w` lane is nonzero from the first step.
          scale: [0.4, 0.4, 0.4],
          w: { position: 0.35 },
          variations: [{ type: "qsquare", weight: 1 }],
        },
      ],
      // The non-identity rotor lives on this row because it is the one
      // whose orbit already exercises every `w` lane — a rotor that
      // scrambles the lifted query cannot hide behind a `w`-inert map here.
      view4: () => ({
        rotor: symmetryRotation4("xw", 0.6),
        w0: 0,
        sliceHalfW: 0,
      }),
    },
    {
      name: "esc4ChainKaleido",
      seed: 804,
      // A `w`-PLANE wedge fold: `analyzeEscapeSystem` refuses this outright
      // ("the kaleidoscope rotates into 4D"), so no 3D row can reach
      // `SYM_PLANE_CODE4`'s codes 3..5 or the fold's `w` axis.
      symmetry: { order: 5, plane: "xw" },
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
          w: { rotation: { xw: 0.3 } },
          variations: [{ type: "boxfold", weight: 1.6 }],
        },
      ],
      view4: () => ({
        rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        w0: 0,
        sliceHalfW: 0,
      }),
    },
    {
      name: "esc4ChainSlice",
      seed: 805,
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
          w: { rotation: { yw: 0.4 }, position: 0.2 },
          variations: [{ type: "boxfold", weight: 1.6 }],
        },
      ],
      // `w0` alone, at the identity rotor — the prologue's other term, on
      // its own so a failure names it.
      view4: (de) => ({
        rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        w0: 0.2 * de.boundingRadius,
        sliceHalfW: 0,
      }),
    },
    {
      name: "esc4ChainSliceRot",
      seed: 806,
      // Deliberately `esc4ChainSlice`'s system verbatim: the two rows
      // differ in the VIEW alone, which is what makes the pair a
      // controlled A/B on the prologue rather than two unrelated fixtures.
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
          w: { rotation: { yw: 0.4 }, position: 0.2 },
          variations: [{ type: "boxfold", weight: 1.6 }],
        },
      ],
      view4: (de) => ({
        rotor: symmetryRotation4("zw", 0.5),
        w0: 0.15 * de.boundingRadius,
        sliceHalfW: 0,
      }),
    },
    {
      // The chain twist one dimension up: the embedded Euler rotation plus
      // a w-plane angle and a fourth offset component, so every lane of
      // the SO(4) wire is live (rows 480..543, offset 544..559, flag
      // esc4Params.y). The offset grows the marching ball exactly as in
      // 3D, and the value body's bailout test reads the repurposed
      // escapeRadius lane.
      name: "esc4ChainTwisted",
      seed: 807,
      twist: {
        rotation: [0.2, -0.4, 0],
        offset: [0.6, 0.6, 0.6],
        w: { rotation: { zw: 0.5 }, offset: 0.2 },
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
          w: { rotation: { xw: 0.3 } },
          variations: [{ type: "boxfold", weight: 1.6 }],
        },
      ],
      view4: () => ({
        rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        w0: 0,
        sliceHalfW: 0,
      }),
    },
    {
      // The twist under the 4D kaleidoscope — the wedge fold composes with
      // the per-step isometry, and this row pins their order on the
      // SYM_PLANE_CODE4 wire.
      name: "esc4ChainTwistKaleido",
      seed: 808,
      symmetry: { order: 3, plane: "yw" },
      twist: { rotation: [0, 0.5, 0], w: { rotation: { yw: 0.3 } } },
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
          w: { rotation: { xw: 0.3 } },
          variations: [{ type: "boxfold", weight: 1.6 }],
        },
      ],
      view4: () => ({
        rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        w0: 0,
        sliceHalfW: 0,
      }),
    },
  ];
  const escape4Systems: SurfaceEscape4SystemState[] = [];
  for (const def of escape4SystemDefs) {
    status(`cpu oracle: ${def.name}…`);
    activity.setState("cpu", `Surface escape4 CPU oracle — ${def.name}`);
    await new Promise<void>((resolve) => setTimeout(resolve));
    try {
      const symmetry = def.symmetry;
      const eligibility = analyzeEscapeSystem4(def.transforms, null, symmetry);
      if (eligibility.status === "ineligible") {
        results.notes.push(
          `${def.name}: skipped — ${eligibility.reasons.join("; ")}`,
        );
      } else {
        const de = buildEscapeDE4(
          def.transforms,
          null,
          symmetry,
          def.twist ?? null,
        );
        const view4 = def.view4(de);
        const queries = escape4Queries(de, view4, def.seed);
        // Both oracles see the query through the SAME view lift the kernel
        // applies — f64 here, f32 in the twin (estimateEscape4Composed's
        // doc). The lift rides INSIDE the f32 closure because the
        // classifier's ULP walks perturb the 3D marched point.
        const cpu64 = queries.map((q) => estimateEscape4Composed(de, view4, q));
        const evalF32 = (q: Vec3): number =>
          estimateEscapeDistance4F32(de, liftEscape4F32(view4, q));
        const cpu32 = queries.map(evalF32);
        const R = de.boundingRadius;
        // The identical ensemble gate the 3D escape leg uses, plus the
        // boundary rings the run that exposed the class demanded
        // (boundaryRingUnstable's doc) — the 4D rows' own outliers read
        // the same bisection-parked shape.
        const ensembleStable = cpu64.map((c64, i) =>
          forwardQueryStable(evalF32, queries[i], c64, surfaceEvalTol(c64, R)),
        );
        const boundaryUnstable = cpu64.map(
          (c64, i) =>
            ensembleStable[i] &&
            boundaryRingUnstable(
              evalF32,
              queries[i],
              c64,
              surfaceEvalTol(c64, R),
            ),
        );
        const stable = ensembleStable.map((s, i) => s && !boundaryUnstable[i]);
        escape4Systems.push({
          name: def.name,
          de,
          view4,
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
  const escape4PostSystem = escape4Systems.find(
    (system) => system.name === "esc4SpherefoldPost",
  );
  if (
    escape4PostSystem?.de.links.length !== 1 ||
    escape4PostSystem.de.links[0].kind !== ESCAPE_LINK_SPHEREFOLD ||
    escape4PostSystem.de.links[0].postM === null ||
    ![3, 7, 11, 12, 13, 14].some(
      (i) => escape4PostSystem.de.links[0].m[i] !== 0,
    )
  ) {
    throw new Error(
      "required post-affine escape4 fixture esc4SpherefoldPost did not build live",
    );
  }
  return escape4Systems;
}

export async function runEscape4Agreement(
  context: SurfaceAgreementContext,
  escape4Systems: SurfaceEscape4SystemState[],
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

  // ----- M7: the ESCAPE4 core's agreement leg — GATING -----
  // The forward escape-time orbit ONE DIMENSION UP, behind the 4D cores'
  // view lift — `escape-de-4d.ts`'s `estimateEscapeDistance4` as the
  // `core: "escape4"` kernel mirrors it — pinned against the COMPOSED
  // f64 oracle (`estimateEscape4Composed`: the kernel's own
  // `rotorInv · vec4f(p, w0)` lift in f64, then the estimator). Without
  // this leg that kernel is unverified code, which is the whole reason
  // the oracle-discipline pattern exists (`flame.ts` <-> `chaos-gpu.ts`,
  // one render mode over).
  //
  // Structurally it is M2's leg exactly — one pipeline for every system
  // (no width/variant/stage2 sweep: all three are inert on a forward
  // core), the escape leg's own 4-binding forward layout and buffers
  // helper, and the SAME two-layer chaotic-orbit gate at the SAME two
  // constants: pre-hoc, only ensemble-stable queries enter
  // (`forwardQueryStable`, capped by SURFACE_ESCAPE_EXCLUDED_CAP);
  // post-hoc, a residual failure is absolved only if some 1..4-ULP
  // neighbor orbit reproduces the GPU's value (`forwardShadowFlipVerified`,
  // capped by SURFACE_ESCAPE_FLIP_CAP). Reusing those caps rather than
  // minting escape4 twins is deliberate — it is the same recurrence, the
  // same query mix and the same classifier, and the measured exclusion
  // census (44-78 of 700) sits inside the 3D leg's own band.
  //
  // TWO THINGS DIFFER FROM M2, both of them the 4D tail's:
  //   - the params buffer is `packEscape4GpuParams(de, view4, …)`, which
  //     needs the system's frozen VIEW (rotor + w0), so the state
  //     carries one and the CPU oracle applies the identical lift;
  //   - the maps buffer is `packEscape4GpuMaps` in the `GpuMap4` layout
  //     (`SURFACE_GPU_MAP4_VEC4` vec4f per link, carrying a FORWARD 4x4)
  //     rather than the 3D `GpuMap`. This core DOES declare binding 1,
  //     exactly like `core: "escape"` — bulb is the one bindingless core
  //     left.
  //
  // Judge these rows on `--display=:0`, not SwiftShader alone: the escape
  // core's own lesson (a classifier that passed SwiftShader clean, then
  // real Iris flipped six "stable" rows) is a property of forward orbits,
  // not of the ambient dimension. The standing SwiftShader false failure
  // is on `escChainKaleido`, a 3D row; no escape4 row is implicated by
  // it, and any escape4 row that fails on a software rasteriser and
  // passes on a real driver should be reported with both columns rather
  // than absolved by analogy.
  if (escape4Systems.length > 0) {
    const escape4EvalConfig: SurfaceKernelConfig = {
      core: "escape4",
      variant: "private",
      width: SURFACE_FOLD_BEAM_WIDTH,
      stage2: false,
      wg: surfaceWgFor(config, "private"),
    };
    const label = configLabel(escape4EvalConfig);
    status(`agreement: compiling ${label}…`);
    activity.setState("gpu", `Surface DE agreement — ${label}`);
    const escape4Layout = surfaceForwardBindGroupLayout(device);
    const escape4PipelineLayout = device.createPipelineLayout({
      label: "surface-de escape4 pipeline layout",
      bindGroupLayouts: [escape4Layout],
    });
    let escape4Pipeline: GPUComputePipeline | null = null;
    let escape4CompileMs = 0;
    try {
      const code = surfaceDeKernelWgsl({
        mode: "eval",
        core: "escape4",
        width: escape4EvalConfig.width,
        workgroupSize: escape4EvalConfig.wg,
        sharedFrontier: false,
        bnbStage2: false,
      });
      ({ pipeline: escape4Pipeline, compileMs: escape4CompileMs } =
        await buildSurfacePipeline(
          device,
          escape4PipelineLayout,
          code,
          "evalQueries",
          `surface-de eval ${label}`,
        ));
    } catch (e) {
      failures.compileFailed = true;
      results.notes.push(`agreement ${label}: ${describeError(e)}`);
    }
    if (escape4Pipeline !== null) {
      const pipeline = escape4Pipeline;
      for (const sys of escape4Systems) {
        status(`agreement: ${label} × ${sys.name}…`);
        await ensureSurfaceForwardEvalBuffers(
          device,
          escape4Layout,
          sys,
          packEscape4GpuParams(sys.de, sys.view4, {
            itemCount: sys.queries.length,
            cutoff: 0,
          }),
          // The chain the kernel cycles through, in the 4D map layout.
          packEscape4GpuMaps(sys.de),
        );
        const t0 = performance.now();
        const gpu = await runSurfaceEvalDispatch(
          device,
          pipeline,
          sys,
          escape4EvalConfig.wg,
        );
        const gpuMs = performance.now() - t0;
        const row = compareSurfaceForwardAgreement(
          sys,
          sys.de.boundingRadius,
          // The comparator hands this closure 3D MARCHED points, so the
          // lift belongs inside it — the same f32 lift the kernel's
          // prologue performs (liftEscape4F32's doc).
          (q) =>
            estimateEscapeDistance4F32(sys.de, liftEscape4F32(sys.view4, q)),
          escape4EvalConfig,
          gpu,
          escape4CompileMs,
          gpuMs,
        );
        results.agreement.push(row);
        for (const note of forwardExclusionBudgetNotes(row, "escape4")) {
          failures.escape4GateFail = true;
          results.notes.push(note);
        }
        const flips = row.chaoticFlips ?? 0;
        if (flips > SURFACE_ESCAPE_FLIP_CAP) {
          failures.escape4GateFail = true;
          results.notes.push(
            `escape4 agreement ${sys.name}: ${flips} verified chaotic ` +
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

  await canaryCheck("the M7 escape4 agreement leg");
}
