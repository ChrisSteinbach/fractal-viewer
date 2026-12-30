/**
 * WHERE EVERY SCRIPT GETS ITS BROWSER, so that none can start Surface's 4D WebGL
 * program on a real graphics card. That program page-faults the RX 7900 XTX while
 * the view moves, and the driver's reset takes every window of the desktop with it
 * (docs/surface-glsl-tracers.md, "The radeonsi page fault"). A check used to have
 * to know that by itself. Here the page refuses the program instead: the check
 * says REFUSAL and fails, and the desktop stays up.
 *
 * SwiftShader runs it, and that is where 4D on WebGL is checked.
 * `--unsafe-4d-webgl` lifts the refusal for one run: ask the owner first, who may
 * be working on that desktop from afar.
 *
 * `browser.test.ts` holds that no script takes a browser from playwright-core
 * itself.
 */
import { chromium as chrome, firefox as fox } from "playwright-core";
import { SOFTWARE_RENDERER_RE } from "../../src/browser/render-backend.ts";

export const UNSAFE_FLAG = "--unsafe-4d-webgl";
export const REFUSAL =
  "Surface's 4D WebGL program does not run on a real graphics card: it can " +
  "reset the desktop. Check it on SwiftShader (--mode=sw).";

/** What only that program's source says: the block with a 4D scene's maps. */
export const MARK_OF_4D_WEBGL = "uniform SurfaceMaps4";

const unsafe = () => process.argv.includes(UNSAFE_FLAG);

/** The Surface engines a check can look at in this mode ("sw" or "x11:<display>"),
 * for a scene in 3D or in 4D. */
export const surfaceEngines = (mode, fourD) =>
  fourD && mode !== "sw" && !unsafe() ? ["compute"] : ["compute", "webgl"];

/** Runs in the page, before the page's own scripts. */
function refuse4dWebgl({ mark, software, refusal }) {
  const { prototype } = WebGL2RenderingContext;
  const { shaderSource } = prototype;
  prototype.shaderSource = function (shader, source) {
    if (source.includes(mark)) {
      const names = this.getExtension("WEBGL_debug_renderer_info");
      const renderer = String(
        this.getParameter(names?.UNMASKED_RENDERER_WEBGL ?? this.RENDERER),
      );
      if (!new RegExp(software, "i").test(renderer)) {
        console.error(refusal);
        throw new Error(refusal);
      }
    }
    return shaderSource.call(this, shader, source);
  };
}

async function guardContext(context) {
  if (!unsafe()) {
    // Closed, so that a check fails at once and not when its patience ends.
    context.on("console", (message) => {
      if (message.text() !== REFUSAL) return;
      console.error(REFUSAL);
      void context.close();
    });
    await context.addInitScript(refuse4dWebgl, {
      mark: MARK_OF_4D_WEBGL,
      software: SOFTWARE_RENDERER_RE.source,
      refusal: REFUSAL,
    });
  }
  return context;
}

/** `browser.newPage()` makes its context through `newContext`, so it is covered
 * as well. */
async function guardBrowser(browser) {
  await Promise.all(browser.contexts().map(guardContext));
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (options) =>
    guardContext(await newContext(options));
  return browser;
}

/** The local servers sign their own certificate. A page may be told to accept it,
 * its service worker not, and that is an error in the console of a built app. */
const accepting = (args) => (options) => ({
  ...options,
  args: [...(options?.args ?? []), ...args],
});

const guarded = (type, withOptions) => ({
  name: () => type.name(),
  executablePath: () => type.executablePath(),
  launch: async (options) =>
    guardBrowser(await type.launch(withOptions(options))),
  launchPersistentContext: async (folder, options) =>
    guardContext(
      await type.launchPersistentContext(folder, withOptions(options)),
    ),
  launchServer: (options) => type.launchServer(withOptions(options)),
  connect: async (...args) => guardBrowser(await type.connect(...args)),
  connectOverCDP: async (...args) =>
    guardBrowser(await type.connectOverCDP(...args)),
});

export const chromium = guarded(
  chrome,
  accepting(["--ignore-certificate-errors"]),
);
export const firefox = guarded(fox, accepting([]));
