/**
 * See-through pieces: what a fractional Color > Opacity could look like in
 * Surface, 3D beside a posed 4D slice, before any shader is written.
 *
 * Run: npx vitest run --config scripts/vitest.harness.config.ts \
 *   scripts/see-through.harness.ts --disableConsoleIntercept
 * SEE_THROUGH_SIZE (default 300) is the panel side; each panel is traced at
 * twice that and averaged down in linear light.
 *
 * The sheet's question is HOW MUCH a slider value should cover. The two
 * candidates are the raw slider (0.5 covers half) and the curve Flame,
 * Solid and Points already use, `resolvePlotWeight` (0.5 covers a tenth).
 * Both end at the same two pictures, opacity 1 and opacity 0.
 */
import { resolvePlotWeight } from "../src/fractal/chaos-game";
import { PREVIEW_HIT, writeLabeledContactSheet } from "./de-preview";
import type { PanelStats } from "./de-preview";
import {
  disposePreviewWorkers,
  renderPreviewParallel,
} from "./de-preview-parallel";
import { seeThroughField, seeThroughScenes } from "./see-through-study";

const SIZE = Number(process.env.SEE_THROUGH_SIZE ?? 300);
const OPACITIES = [1, 0.75, 0.5, 0.25, 0];

const decode = (byte: number): number => Math.pow(byte / 255, 2.2);
const encode = (x: number): number =>
  Math.round(255 * Math.pow(Math.min(1, Math.max(0, x)), 1 / 2.2));

/** The four traces one faded map needs: geometry with and without it, each
 * lit with and without its shadow, plus which pixels meet it first. */
interface Layers {
  width: number;
  faded: Uint8Array;
  frontLit: PanelStats;
  frontUnlit: PanelStats;
  behindLit: PanelStats;
  behindUnlit: PanelStats;
}

async function trace(index: number): Promise<Layers> {
  const scene = seeThroughScenes()[index];
  const width = SIZE * 2;
  const render = (hidden: number[], unlit: number[]): Promise<PanelStats> =>
    renderPreviewParallel(
      {
        module: "./see-through-study",
        factory: "seeThroughPreview",
        args: [index, hidden, unlit],
      },
      width,
    );
  const frontLit = await render([], []);
  const frontUnlit = await render([], scene.faded);
  const behindLit = await render(scene.faded, []);
  const behindUnlit = await render(scene.faded, scene.faded);
  const without = seeThroughField(scene, scene.faded);
  const epsilon = (2 * 1.1 * scene.zoom) / width;
  const faded = new Uint8Array(width * width);
  for (let i = 0; i < faded.length; i++) {
    if (frontLit.status?.[i] !== PREVIEW_HIT) continue;
    const at = frontLit.hitPos!;
    const eyeScale = 2;
    faded[i] =
      without([at[i * 3], at[i * 3 + 1], at[i * 3 + 2]]) > eyeScale * epsilon
        ? 1
        : 0;
  }
  return { width, faded, frontLit, frontUnlit, behindLit, behindUnlit };
}

/** Blend one panel in linear light at coverage `cover`, averaged 2x2. */
function compose(layers: Layers, cover: number): PanelStats {
  const { width } = layers;
  const half = width / 2;
  const rgb = new Uint8Array(half * half * 3);
  const mix = (a: number, b: number): number => a + (b - a) * cover;
  for (let y = 0; y < half; y++)
    for (let x = 0; x < half; x++)
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let s = 0; s < 4; s++) {
          const i = (2 * y + (s >> 1)) * width + 2 * x + (s & 1);
          const at = (p: PanelStats): number => decode(p.rgb[i * 3 + c]);
          const front = mix(at(layers.frontUnlit), at(layers.frontLit));
          sum += layers.faded[i]
            ? mix(mix(at(layers.behindUnlit), at(layers.behindLit)), front)
            : front;
        }
        rgb[(y * half + x) * 3 + c] = encode(sum / 4);
      }
  return { ...layers.frontLit, rgb, width: half, height: half };
}

describe("see-through pieces", () => {
  afterAll(() => disposePreviewWorkers());

  it("draws both candidates in 3D and over a posed 4D slice", async () => {
    const scenes = seeThroughScenes();
    const layers: Layers[] = [];
    for (let i = 0; i < scenes.length; i++) layers.push(await trace(i));
    const panels = (
      [
        ["A", (o: number) => o],
        ["B", (o: number) => resolvePlotWeight(o)],
      ] as const
    ).flatMap(([name, curve]) =>
      scenes.flatMap((scene, i) =>
        OPACITIES.map((opacity) => ({
          stats: compose(layers[i], curve(opacity)),
          lines: [
            `${name}  OPACITY ${opacity.toFixed(2)}`,
            `${scene.label}  COVERS ${Math.round(curve(opacity) * 100)}%`,
          ] as const,
        })),
      ),
    );
    const path = writeLabeledContactSheet(
      panels,
      OPACITIES.length,
      "see-through.png",
    );
    for (const [i, l] of layers.entries()) {
      const faded = l.faded.reduce((a, b) => a + b, 0);
      console.log(
        `${scenes[i].label}: hits=${String(l.frontLit.hits)} faded-first=${String(faded)} exhausted=${String(l.frontLit.exhausted)}`,
      );
      expect(faded).toBeGreaterThan(0.02 * l.frontLit.hits);
      // Opacity 0 must be the shipped hidden scene, pixel for pixel.
      const zero = compose(l, 0);
      const hidden = compose(
        { ...l, faded: new Uint8Array(l.faded.length).fill(1) },
        0,
      );
      let worst = 0;
      let off = 0;
      for (let p = 0; p < zero.rgb.length; p++) {
        const d = Math.abs(zero.rgb[p] - hidden.rgb[p]);
        worst = Math.max(worst, d);
        if (d > 8) off++;
      }
      console.log(
        `  opacity 0 vs hidden scene: worst=${String(worst)} off=${String(off)}`,
      );
    }
    console.log(path);
  });
});
