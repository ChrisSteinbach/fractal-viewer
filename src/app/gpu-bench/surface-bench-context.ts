/** Shared device and reporter of Surface's agreement legs. */
import type { ActivityBadge } from "./page";
import type { SurfaceSectionDom } from "./surface-canvases";
import type { SurfaceDeviceHandle } from "./surface-device";
import type { SurfaceSectionConfig } from "./surface-config";
import type { SurfaceDeResults, SurfaceKernelConfig } from "./surface-rows";

export interface SurfaceAgreementFailures {
  compileFailed: boolean;
  // Set when the escape eval leg's f32-stability gate excludes too
  // large a fraction of a system's 700 queries (SURFACE_ESCAPE_EXCLUDED_CAP)
  // — separate from `anyAgreementFail` (computed at verdict time from
  // `results.agreement`) because an over-wide exclusion is a red flag even
  // when the surviving `failures` count itself is 0.
  escapeGateFail: boolean;
  // The bulb eval leg's analog of escapeGateFail — same two
  // caps (SURFACE_BULB_EXCLUDED_CAP for the pre-hoc ensemble exclusions,
  // SURFACE_BULB_FLIP_CAP for the post-hoc verified shadow flips).
  bulbGateFail: boolean;
  // The escape4 eval leg's analog, reading the ESCAPE leg's own
  // two caps rather than a pair of its own — it is the same orbit one
  // dimension up, the same ensemble classifier and the same 700-query mix,
  // so a separate number would be an unearned degree of freedom (and the
  // measured exclusion census, 44-78 of 700, sits inside the 3D band).
  escape4GateFail: boolean;
  // M3: the affine4 leg's analog — set when the oracle-continuity
  // gate excludes more than SURFACE_AFFINE4_EXCLUDED_CAP of a system's
  // queries, for exactly the reason above.
  affine4GateFail: boolean;
  // M4: the fold4 leg's analog of affine4GateFail, per-system cap
  // (fold4ExcludedCap).
  fold4GateFail: boolean;
  // M4: the fold4 leg's slabExt A/B on fold4Boxfold — set when the
  // slabExt:true/false kernels disagree beyond SURFACE_FOLD4_SLABEXT_TOL_FACTOR
  // at sliceHalfW 0, where surface-de-gpu.ts's slabExt doc says they must
  // be mathematically bit-identical (runSurfaceAff4SweepLeg's own gate,
  // one estimator class over).
  fold4SlabExtFailed: boolean;
  // The M5 lens4 leg's analog of affine4GateFail/
  // fold4GateFail — per-system cap (lens4ExcludedCap), checked on every
  // GATING lens4 row (the three affine4-cored rows always gate; the one
  // fold4-cored row only at its production width, mirroring M4).
  lens4GateFail: boolean;
  // The pack-guard pin (CPU-only, no GPU dispatch) —
  // `packSurface4GpuParams` must THROW for a swirl-final DE queried
  // through a nonzero sliceHalfW (the slabSupported4 refusal,
  // surface-de-gpu.ts). Set when it does NOT throw, or throws for an
  // unrelated reason.
  lens4PackGuardFailed: boolean;
  // M5b: the cover leg's analog of lens4GateFail — per-system cap
  // (cover4ExcludedCap), checked on every gating cover row.
  cover4GateFail: boolean;
  // M5b: the cover h=0 identity A/B — set when the covered kernel's
  // `sliceHalfW <= 0` branch disagrees with the `slabExt: false` point
  // kernel beyond SURFACE_FOLD4_SLABEXT_TOL_FACTOR.
  cover4IdentityFailed: boolean;
  mengerGateFail: boolean;
  menger4GateFail: boolean;
  sphairaGateFail: boolean;
  sphaira4GateFail: boolean;
}

export interface SurfaceBenchReporter {
  activity: ActivityBadge;
  results: SurfaceDeResults;
  render: () => void;
  status: (text: string) => void;
}

export interface SurfaceAgreementContext extends SurfaceBenchReporter {
  config: SurfaceSectionConfig;
  device: GPUDevice;
  bindGroupLayout: GPUBindGroupLayout;
  pipelineLayout: GPUPipelineLayout;
  configLabel: (config: SurfaceKernelConfig) => string;
  workgroupBytesFor: (config: SurfaceKernelConfig) => number;
  canaryCheck: (boundary: string) => Promise<void>;
  failures: SurfaceAgreementFailures;
}

export interface SurfaceBenchmarkContext extends SurfaceAgreementContext {
  acquired: SurfaceDeviceHandle;
  dom: SurfaceSectionDom;
}
