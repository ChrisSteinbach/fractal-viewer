/** Rounded glass: every stage of the GPU's picture against the CPU's, 3D and 4D. */
import { checkGlass } from "./glass";
import { runCheckPage } from "./page";

await runCheckPage("glass", checkGlass);
