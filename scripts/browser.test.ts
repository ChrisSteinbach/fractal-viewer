import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createSurfaceMaterial } from "../src/surface/surface-material";
import { createSurfaceMaterial4 } from "../src/surface/surface-material-4d";
import { MARK_OF_4D_WEBGL } from "./lib/browser.mjs";

/** What `lib/browser.mjs` rests on: every script asks it for a browser, and it
 * knows the program it has to refuse. The refusal itself needs a page. */
it("lets no script take a browser from playwright-core itself", () => {
  const own = join("lib", "browser.mjs");
  const direct = readdirSync(import.meta.dirname, {
    encoding: "utf8",
    recursive: true,
  })
    .filter((path) => /\.(mjs|ts)$/.test(path) && !path.startsWith("out"))
    .filter((path) => path !== own && !path.endsWith(".test.ts"))
    .filter((path) =>
      /^import \{[^}]*\} from "playwright|import\("playwright[^)]*\)(?!\.)/m.test(
        readFileSync(join(import.meta.dirname, path), "utf8"),
      ),
    );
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
