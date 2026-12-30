import { buildSphereInv4 } from "./surface-de-gpu-sphere-inv4";
import { buildFold } from "./surface-de-gpu-fold";
import { buildAffine } from "./surface-de-gpu-affine";
import { buildAffine4 } from "./surface-de-gpu-affine4";
import { buildFold4 } from "./surface-de-gpu-fold4";
import { buildEscape } from "./surface-de-gpu-escape";
import { buildEscape4 } from "./surface-de-gpu-escape4";
import { buildBulb } from "./surface-de-gpu-bulb";
import { buildMenger } from "./surface-de-gpu-menger";
import { buildMenger4 } from "./surface-de-gpu-menger4";
import { buildSphaira } from "./surface-de-gpu-sphaira";
import { buildSphaira4 } from "./surface-de-gpu-sphaira4";
import { buildSphereInv } from "./surface-de-gpu-sphere-inv";
import type { KernelContext, KernelCore } from "./surface-de-gpu-context";

export function buildCore(context: KernelContext): KernelCore {
  switch (context.settings.core) {
    case "fold":
      return buildFold(context);
    case "affine":
      return buildAffine(context);
    case "affine4":
      return buildAffine4(context);
    case "fold4":
      return buildFold4(context);
    case "escape":
      return buildEscape(context);
    case "escape4":
      return buildEscape4(context);
    case "bulb":
      return buildBulb(context);
    case "menger":
      return buildMenger(context);
    case "menger4":
      return buildMenger4(context);
    case "sphaira":
      return buildSphaira(context);
    case "sphaira4":
      return buildSphaira4(context);
    case "sphereInv":
      return buildSphereInv(context);
    case "sphereInv4":
      return buildSphereInv4(context);
  }
}
