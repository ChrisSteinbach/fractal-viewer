#!/usr/bin/env node
/**
 * Draws and measures the rounded-glass engine off screen. An instrument, not
 * a gate: it exits nonzero only when a render fails. `npm run bench:gpu --
 * --glass-only` is the check against the CPU reference.
 *
 *   node scripts/glass-engine.probe.mjs [--mode=x11::0|sw]
 *     [--only=sheet,shimmer,speed,fill] [--scenes=menger,swirl] [--samples=64]
 *     [--looks=clear,colored,sealed] [--zoom=1] [--out=scripts/out/glass-engine]
 *
 * sheet    the ten reference scenes in Clear and Colored, one PNG each and
 *          one contact sheet
 * shimmer  a 4D turn against a camera move by the same angle, at 800x660
 * speed    skin rebuild, moving frame and finished picture at 1920x1080
 *
 * It serves the page itself. x11 needs the X cookie from AGENTS.md. Figures
 * of record are in docs/rounded-glass.md.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { launchSurfaceBrowser } from "./lib/surface-browser-runner.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const args = new Map(
  process.argv.slice(2).map((arg) => {
    const match =
      /^--(mode|only|scenes|samples|looks|zoom|out|sizes|moving|smoothness|thickness)=(.+)$/.exec(
        arg,
      );
    if (!match) throw new Error(`Unknown argument: ${arg}`);
    return [match[1], match[2]];
  }),
);
const mode = args.get("mode") ?? "x11::0";
const only = (args.get("only") ?? "sheet,shimmer,speed").split(",");
const samples = Number(args.get("samples") ?? 64);
const looks = (args.get("looks") ?? "clear,colored,sealed").split(",");
const zoom = Number(args.get("zoom") ?? 1);
const out = path.resolve(ROOT, args.get("out") ?? "scripts/out/glass-engine");
const round = (v) => Math.round(v * 100) / 100;

process.chdir(ROOT);
await mkdir(out, { recursive: true });
const vite = await createServer({
  configFile: path.join(ROOT, "vite.config.ts"),
  server: { host: "127.0.0.1", port: 5198 },
  logLevel: "error",
});
let browser;
try {
  await vite.listen();
  browser = await launchSurfaceBrowser(mode);
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await context.newPage();
  page.on("pageerror", (error) => console.error("page:", error.message));
  await page.goto(`${vite.resolvedUrls.local[0]}gpu-bench/index.html`);
  const boot = await page.evaluate(async () => {
    const scenes = await import("/gpu-bench/glass-scenes.ts");
    window.glass = { ...scenes, engine: await scenes.GlassCompute.create() };
    const { label, software } = window.glass.engine.gpu;
    return {
      label,
      software,
      sheet: scenes.GLASS_SHEET,
      formulas: scenes.GLASS_FORMULA_FIXTURES,
    };
  });
  console.log(`${boot.label ?? "unknown adapter"} software=${boot.software}`);
  if (mode !== "sw" && boot.software)
    throw new Error("Expected a hardware adapter; see the X cookie note");
  const scenes = args.get("scenes")?.split(",") ?? boot.sheet;

  if (only.includes("sheet")) {
    for (const key of scenes)
      for (const look of looks) {
        const shot = await page.evaluate(
          async ({ key, look, samples, zoom }) => {
            const { glassScene, glassCloseup, glassPng, engine } = window.glass;
            const size = [640, 580];
            const scene = glassCloseup(
              glassScene(key, look, ...size, engine.gpu.software),
              zoom,
            );
            const result = await engine.render(scene, { samples });
            window.glassTiles ??= [];
            window.glassTiles.push({ label: `${key} ${look}`, result });
            return {
              png: await glassPng(result),
              build: result.buildMs,
              total: result.totalMs,
            };
          },
          { key, look, samples, zoom },
        );
        await writeFile(
          path.join(out, `${key}-${look}.png`),
          Buffer.from(shot.png, "base64"),
        );
        console.log(
          `sheet ${key} ${look}: skin ${round(shot.build)} ms, picture ${round(shot.total)} ms`,
        );
      }
    const sheet = await page.evaluate(async () => {
      const tiles = window.glassTiles;
      const [w, h, bar, across] = [640, 580, 34, 4];
      const canvas = new OffscreenCanvas(
        w * across,
        (h + bar) * Math.ceil(tiles.length / across),
      );
      const g = canvas.getContext("2d");
      g.fillStyle = "#16181e";
      g.fillRect(0, 0, canvas.width, canvas.height);
      g.fillStyle = "#fff";
      g.font = "22px sans-serif";
      tiles.forEach(({ label, result }, i) => {
        const x = (i % across) * w,
          y = Math.floor(i / across) * (h + bar);
        g.fillText(label, x + 8, y + 24);
        g.putImageData(new ImageData(result.pixels, w, h), x, y + bar);
      });
      const blob = await canvas.convertToBlob({ type: "image/png" });
      return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(",")[1]);
        reader.readAsDataURL(blob);
      });
    });
    await writeFile(path.join(out, "sheet.png"), Buffer.from(sheet, "base64"));
  }

  if (only.includes("fill")) {
    const sizes = (args.get("sizes") ?? "72,160").split(",").map(Number);
    const keys = args.has("scenes")
      ? scenes
      : boot.formulas.map(([, key]) => key);
    for (const key of keys) {
      for (const size of sizes) {
        const { family, skippedMs, fullMs } = await page.evaluate(
          ({ key, size }) =>
            window.glass.glassFillTimes(window.glass.engine, key, size),
          { key, size },
        );
        console.log(
          `fill ${family} ${key} ${size}³: ${round(skippedMs)} ms skipped, ${round(fullMs)} ms full`,
        );
      }
    }
  }

  if (only.includes("shimmer")) {
    const rows = args.has("scenes")
      ? scenes.flatMap((key) => looks.map((look) => [key, look]))
      : [
          ["tesseract", "colored"],
          ["hyperMenger", "clear"],
          ["hyperMenger", "sealed"],
          ["tesseract", "sealed"],
        ];
    for (const [key, look] of rows) {
      const { turn, control } = await page.evaluate(
        ({ key, look, moving, smoothness, thickness }) => {
          const { glassScene, glassShimmer, engine } = window.glass;
          const scene = glassScene(key, look, 800, 660, engine.gpu.software);
          if (moving) {
            scene.preview = true;
            scene.quality.size = Number(moving);
          }
          if (smoothness !== undefined)
            scene.settings.smoothness = Number(smoothness);
          if (thickness !== undefined)
            scene.settings.thickness = Number(thickness);
          return glassShimmer(engine, scene);
        },
        {
          key,
          look,
          moving: args.get("moving"),
          smoothness: args.get("smoothness"),
          thickness: args.get("thickness"),
        },
      );
      console.log(
        `shimmer ${key} ${look}: 4D turn ${round(turn)}, camera only ${round(control)}, ratio ${(turn / control).toFixed(4)}`,
      );
    }
  }

  if (only.includes("speed"))
    for (const [key, look] of [
      ["default", "clear"],
      ["menger", "colored"],
      ["swirl", "colored"],
      ["tesseract", "colored"],
      ["hyperMenger", "clear"],
      ["hopfBloom", "colored"],
    ]) {
      const speed = await page.evaluate(
        ({ key, look }) => {
          const { glassScene, glassSpeed, engine } = window.glass;
          const scene = glassScene(key, look, 1920, 1080, engine.gpu.software);
          return glassSpeed(engine, scene);
        },
        { key, look },
      );
      console.log(
        `speed ${key} ${look}: skin ${round(speed.buildMs)} ms, moving ${round(speed.movingMs)} ms (worst ${round(speed.movingWorstMs)}), finished picture ${round(speed.settledMs)} ms`,
      );
    }
  await page.evaluate(() => window.glass.engine.destroy());
} finally {
  await browser?.close();
  await vite.close();
}
