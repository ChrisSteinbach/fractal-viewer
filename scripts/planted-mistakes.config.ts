/**
 * The unit tests, with the small mistakes in the sources that
 * `planted-mistakes.ts` asks for. They are put in while vitest loads a file, and
 * nothing is written to the disk.
 */
import { relative } from "node:path";
import { defineConfig } from "vitest/config";
import type { Reporter } from "vitest/node";
import base from "../vitest.config.ts";
import { type Mistake, plant } from "./planted-mistakes.ts";

const mistakes = JSON.parse(process.env.PLANTED_MISTAKES ?? "[]") as Mistake[];

/** Says at once which test file begins and which one has passed, so that it is
 * known of a run that hangs as well. `notPassed` reads it. */
const say = (word: "began" | "passed" | "broke", path: string): void => {
  process.stdout.write(`${word} ${relative(process.cwd(), path)}\n`);
};
const reporter: Reporter = {
  onTestModuleQueued: ({ moduleId }) => {
    say("began", moduleId);
  },
  onTestModuleEnd: (module) => {
    if (module.ok()) say("passed", module.moduleId);
  },
  // Errors outside of any test, after which vitest fails the whole run.
  onTestRunEnd: (_, errors) => {
    for (const { VITEST_TEST_PATH: path } of errors)
      if (typeof path === "string") say("broke", path);
  },
};

export default defineConfig({
  test: {
    ...base.test,
    include: ["src/**/*.test.ts"],
    // A slow test is no failed one, and several runs go on side by side.
    testTimeout: 30_000,
    reporters: [reporter],
  },
  plugins: [
    {
      name: "planted-mistakes",
      enforce: "pre",
      transform(code, id) {
        const here = mistakes.filter(({ path }) =>
          id.split("?")[0].endsWith(`/${path}`),
        );
        return here.length > 0 ? { code: plant(code, here), map: null } : null;
      },
    },
  ],
});
