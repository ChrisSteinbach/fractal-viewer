/** What every Surface kernel core is built from, and what it hands back to the
 * assembly. */
import type { SettingsSource } from "./surface-de-gpu-settings";
import type { CondensationSource } from "./surface-de-gpu-condensation";
import type { VariantsSource } from "./surface-de-gpu-variants";
import type { SharedSource } from "./surface-de-gpu-shared";

export type KernelContext = {
  settings: SettingsSource;
  condensation: CondensationSource;
  variants: VariantsSource;
  shared: SharedSource;
};

export interface KernelCore {
  rawCoreHitInfoText: string;
  rawDescentBlock: string;
}
