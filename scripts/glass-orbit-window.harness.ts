/**
 * How far back Glass's orbit sources should look. Surface colors a surface
 * point by walking it back through the maps (`evaluateSurfaceNativeCarriers`
 * and its 4D twin are the CPU record of that walk). A chaos-game point has
 * the same walk behind it: its own recent orbit. This sheet compares Glass's
 * rings and sheets over a window of the last D orbit points with Surface's
 * values at the same points, for map presets Surface can draw, and prints
 * the mean difference per D. Surface's own centre and radius are used for
 * both, so only the walk is compared; one more column shows Glass's fitted
 * ball in their place, and the last what Glass ships (`glassOrbitFrame`:
 * Surface's bound over Surface's depth, capped). Record:
 * docs/rounded-glass.md, Scene color.
 *
 *   npx vitest run --config scripts/vitest.harness.config.ts \
 *     scripts/glass-orbit-window.harness.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import {
  glassBall,
  glassCloud,
  glassOrbitCoordinates,
  glassOrbitFrame,
  type GlassOrbit,
} from "../src/glass/glass";
import { buildSurfaceDE } from "../src/distance/surface-de-build";
import { evaluateSurfaceNativeCarriers } from "../src/distance/surface-de-carriers";
import { buildSurfaceDE4 } from "../src/distance/surface-de-build-4d";
import { surfaceNativeCarriers4 } from "../src/distance/surface-de-carriers-4d";
import type { Preset } from "../src/examples/presets-catalog";
import type { Vec4 } from "../src/shape/vec";
import { presetLoadState } from "../src/app/preset-load";
import { glassSystem } from "../src/app/glass-view";
import { initialState } from "../src/app/state-initial";

const PRESETS: Preset[] = [
  "sierpinski",
  "menger",
  "barnsley",
  "pentatope",
  "tesseract",
  "hyperMenger",
];
const WINDOWS = [4, 8, 12, 16, 24, 32, 48];
const POINTS = 40_000;
const SAMPLE_EVERY = 40;

interface Row {
  preset: Preset;
  mode: "rings" | "sheets";
  surfaceDepth: number;
  /** Mean |Glass − Surface| per window length, Surface's centre and radius. */
  byWindow: Record<number, number>;
  /** The same at 16 steps, with Glass's fitted ball as centre and radius. */
  fittedBall16: number;
  /** What Glass ships: glassOrbitFrame's centre, radius and window. */
  shipped: number;
  shippedSteps: number;
  surfaceMean: number;
}

describe("Glass orbit window against Surface's walk", () => {
  it("prints the mean difference per window length", () => {
    const rows: Row[] = [];
    const skipped: string[] = [];
    for (const preset of PRESETS) {
      const state = presetLoadState(initialState(true), preset);
      // The system Glass itself draws.
      const system = glassSystem(state);
      const { fourD } = system;
      const cloud = glassCloud(system, POINTS, undefined, true);
      const orbit = cloud.orbit!;
      const stride = fourD ? 4 : 3;
      let surface;
      try {
        surface = fourD
          ? (() => {
              const de = buildSurfaceDE4(
                state.transforms,
                state.finalTransform,
                state.symmetry,
              );
              return {
                // The 4D descent measures from the origin.
                center: [0, 0, 0, 0] as Vec4,
                radius: de.boundingRadius,
                depth: de.maxDepth,
                at: (p: Vec4) => surfaceNativeCarriers4(de, p),
              };
            })()
          : (() => {
              const de = buildSurfaceDE(
                state.transforms,
                state.finalTransform,
                state.symmetry,
              );
              return {
                center: [...de.boundCenter, 0] as Vec4,
                radius: de.boundingRadius,
                depth: de.maxDepth,
                at: (p: Vec4) =>
                  evaluateSurfaceNativeCarriers(de, [p[0], p[1], p[2]]),
              };
            })();
      } catch (error) {
        skipped.push(`${preset}: ${(error as Error).message}`);
        continue;
      }
      const sampled: number[] = [];
      for (let i = 64; i < cloud.transformIndices.length; i += SAMPLE_EVERY)
        sampled.push(i);
      const reference = sampled.map((i) => {
        const p: Vec4 = [0, 0, 0, 0];
        for (let k = 0; k < stride; k++) p[k] = orbit[i * stride + k];
        return surface.at(p);
      });
      const ball = glassBall(cloud);
      for (const mode of ["rings", "sheets"] as const) {
        const meanDiff = (spec: GlassOrbit, steps: number) => {
          const values = glassOrbitCoordinates(
            spec,
            orbit,
            stride,
            cloud.transformIndices,
            steps,
          );
          let sum = 0;
          sampled.forEach((i, j) => {
            sum += Math.abs(values[i] - reference[j][mode]);
          });
          return sum / sampled.length;
        };
        const surfaceSpec: GlassOrbit = {
          mode,
          center: surface.center,
          scale: 1 / surface.radius,
          decay: 0.5,
          steps: 0,
          values: [],
        };
        const frame = glassOrbitFrame(system, ball);
        const byWindow: Record<number, number> = {};
        for (const steps of WINDOWS)
          byWindow[steps] = meanDiff(surfaceSpec, steps);
        rows.push({
          preset,
          mode,
          surfaceDepth: surface.depth,
          byWindow,
          fittedBall16: meanDiff(
            { ...surfaceSpec, center: ball.center, scale: 1 / ball.radius },
            16,
          ),
          shipped: meanDiff(
            {
              ...surfaceSpec,
              center: frame.center,
              scale: 1 / frame.radius,
            },
            frame.steps,
          ),
          shippedSteps: frame.steps,
          surfaceMean:
            reference.reduce((sum, r) => sum + r[mode], 0) / reference.length,
        });
      }
    }
    const header = [
      "preset",
      "source",
      "Surface depth",
      ...WINDOWS.map((d) => `D=${String(d)}`),
      "fitted ball, D=16",
      "shipped (D)",
      "Surface mean",
    ];
    const lines = [header.join(" | ")];
    for (const row of rows)
      lines.push(
        [
          row.preset,
          row.mode,
          String(row.surfaceDepth),
          ...WINDOWS.map((d) => row.byWindow[d].toFixed(4)),
          row.fittedBall16.toFixed(4),
          `${row.shipped.toFixed(4)} (${String(row.shippedSteps)})`,
          row.surfaceMean.toFixed(4),
        ].join(" | "),
      );
    console.log(lines.join("\n"));
    if (skipped.length) console.log("Surface refuses: " + skipped.join("; "));
    mkdirSync("scripts/out", { recursive: true });
    writeFileSync(
      "scripts/out/glass-orbit-window.json",
      JSON.stringify(rows, null, 2),
    );
    expect(rows.length).toBe((PRESETS.length - skipped.length) * 2);
  });
});
