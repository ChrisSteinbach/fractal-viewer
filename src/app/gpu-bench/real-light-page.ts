/** Surface's Real light: the GPU's light against the CPU's, 3D and 4D. */
import { runCheckPage } from "./page";
import { checkRealLight } from "./real-light";

await runCheckPage("realLight", checkRealLight);
