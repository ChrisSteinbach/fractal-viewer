import { createSurfaceMaterial } from "../src/surface/surface-material";
import { createSurfaceMaterial4 } from "../src/surface/surface-material-4d";
import { MARK_OF_4D_WEBGL } from "./lib/browser.mjs";
import { readSources } from "./source-measures.ts";

/** What `lib/browser.mjs` rests on: every script asks it for a browser, and it
 * knows the program it has to refuse. The refusal itself needs a page. */
it("lets no script take a browser from playwright-core itself", () => {
  const direct = [...readSources({ folders: ["scripts"] })]
    .filter(
      ([path, source]) =>
        path !== "scripts/lib/browser.mjs" &&
        !path.endsWith(".test.ts") &&
        /^import \{[^}]*\} from "playwright|import\("playwright[^)]*\)(?!\.)/m.test(
          source,
        ),
    )
    .map(([path]) => path);
  expect(
    direct,
    "Take chromium and firefox from scripts/lib/browser.mjs: it keeps the 4D " +
      "WebGL program off a real graphics card, where it can reset the desktop.",
  ).toEqual([]);
});

it("knows the 4D WebGL program by its source, and not the 3D one", () => {
  expect(createSurfaceMaterial4().fragmentShader).toContain(MARK_OF_4D_WEBGL);
  expect(createSurfaceMaterial().fragmentShader).not.toContain(
    MARK_OF_4D_WEBGL,
  );
});
