/**
 * The clearance-band contract of the transmission feasibility study
 * (`transmission-study.ts`). It describes sampled clearance bands, not an
 * inside test: a ray gets one event when a DE sample crosses into `enter`,
 * remains in that run until a sample exceeds `leave`, and completes only
 * after its analytic bounding-sphere interval has been consumed.
 */

export const CLEARANCE_BAND_CONTRACT = Object.freeze({
  enterRadiusFraction: 0.002,
  leaveRadiusFraction: 0.003,
  sampleRadiusFraction: 0.001,
  throughput: 0.9,
  description:
    "fixed world-space samples through the full raw bounding ball; DE<=enter starts a run and DE>leave leaves it",
});
