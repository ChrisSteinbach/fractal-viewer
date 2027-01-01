/** Rounded glass: every stage of the GPU's picture against the CPU's, 3D and 4D. */
import { checkGlass } from "./glass";
import {
  GLASS_FORMULA_FIXTURES,
  GLASS_FORWARD_FIXTURES,
  glassColorScene,
  glassOutdoors,
  glassScene,
} from "./glass-scenes";
import { runCheckPage } from "./page";

await runCheckPage("glass", () =>
  checkGlass({
    glassScene,
    glassColorScene,
    glassOutdoors,
    formulas: GLASS_FORMULA_FIXTURES,
    forward: GLASS_FORWARD_FIXTURES.map(([name, key, edit]) => [
      `${key}, ${name}`,
      (width, height, software) =>
        glassScene(key, "colored", width, height, software, edit),
    ]),
  }),
);
