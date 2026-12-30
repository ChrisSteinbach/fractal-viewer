import type { KernelContext, KernelCore } from "./surface-de-gpu-context";
import { sphereInvSource } from "./surface-de-gpu-sphere-inv";

export function buildSphereInv4(context: KernelContext): KernelCore {
  return sphereInvSource(
    context,
    `
// The view lift, escape4's liftEscape4 under this core's name (that helper is
// emitted inside the escape4 body only). A slice's distance is at least the
// 4D distance, so the certified 4D bound is a certified in-slice bound.
fn liftSphereInv4(pIn: vec3f) -> vec4f {
  let pv = vec4f(pIn, params.w0);
  return vec4f(
    dot(params.rotorInvR0, pv),
    dot(params.rotorInvR1, pv),
    dot(params.rotorInvR2, pv),
    dot(params.rotorInvR3, pv),
  );
}
`,
  );
}
