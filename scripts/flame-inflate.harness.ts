// @vitest-environment jsdom
/**
 * The depth lift's INFLATE tilts (`src/fractal/depth-inflate.ts`) on real
 * Electric Sheep genomes, through the PRODUCTION CPU preparers and
 * accumulators — the look record and the escape measurement in one sheet.
 *
 * Each row is one genome from a local Electric Sheep archive (gen 247,
 * imported through `flame-file-import.ts` exactly as the app imports it). Columns:
 *   1. head-on, uninflated        — the flam3 image
 *   2. head-on, inflateZ 0.35     — inflate is NOT exact: this changes
 *   3. yaw 35° / pitch 25°, inflateZ 0.35
 *   4. yaw 35° / pitch 25°, inflateZ 0.7
 *   5. 4D, inflateZ 0.35 + inflateW 0.5, viewed in the x–w plane at 45°
 * Every tile frames its own robust (2–98%) extent, since inflation moves it.
 *
 * The table: over a larger fixed sample, the fraction of chaos-game steps
 * that escape (`ESCAPE_LIMIT`) at each tilt beside the SAME genomes
 * uninflated, and the z extent relative to the xy extent — the measured
 * answer to whether the contraction keeps carried-z variations bounded.
 *
 * Run (the archive is not in the repo):
 *   GENOMES=/path/to/electric_sheep_genomes npx vitest run \
 *     --config scripts/vitest.harness.config.ts scripts/flame-inflate.harness.ts
 * Optional: ROWS=8, SAMPLE=60.
 * Writes: scripts/out/flame-inflate.png
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { decodeFlameFile } from "../src/app/flame-file-import";
import { decodeScene } from "../src/app/persist";
import { toTransform4 } from "../src/fractal/affine4";
import { plotPoint, stepOrbit } from "../src/fractal/chaos-game-orbit";
import { prepareChaosGame } from "../src/fractal/chaos-game-prepare";
import type { PreparedChaosGame } from "../src/fractal/chaos-game-prepare";
import { prepareChaosGame4 } from "../src/fractal/chaos-game-prepare-4d";
import {
  DEFAULT_GAMMA_THRESHOLD,
  tonemapFlame,
} from "../src/fractal/flame-tonemap";
import { accumulateFlame } from "../src/fractal/flame";
import type { FlameHistogram } from "../src/fractal/flame-histogram";
import type { Mat4 } from "../src/fractal/vec";
import { accumulateFlame4 } from "../src/fractal/flame-4d";
import { buildPaletteLUT, resolvePalette } from "../src/fractal/palette";
import type { FourDView } from "../src/fractal/project4";
import { mulberry32 } from "../src/fractal/rng";
import type { DepthLift } from "../src/fractal/types";
import { encodePng } from "./de-preview";

const SIZE = 280;
const ITERATIONS = 2_500_000;
const SEED = 7;
const here = dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.GENOMES ?? "";
const ROWS = Number(process.env.ROWS ?? "8");
const SAMPLE = Number(process.env.SAMPLE ?? "60");
const TILTS = [0.15, 0.35, 0.7, 1.2];

const FLAT_VIEW: FourDView = {
  invWAmp: 1,
  sliceOn: false,
  sliceCenter: 0,
  sliceWidth: 1,
  sliceRelativeColor: false,
};

/** Row-major orthographic projection centred on `c`. */
function ortho(yawDeg: number, pitchDeg: number, c: number[], half: number) {
  const a = (yawDeg * Math.PI) / 180;
  const b = (pitchDeg * Math.PI) / 180;
  const right = [Math.cos(a), 0, Math.sin(a)];
  const up = [
    Math.sin(b) * Math.sin(a),
    Math.cos(b),
    -Math.sin(b) * Math.cos(a),
  ];
  const s = 1 / half;
  const dot = (v: number[]) => v[0] * c[0] + v[1] * c[1] + v[2] * c[2];
  return [
    right[0] * s,
    right[1] * s,
    right[2] * s,
    -dot(right) * s,
    up[0] * s,
    up[1] * s,
    up[2] * s,
    -dot(up) * s,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    1,
  ] as Mat4;
}

/** Row-major 4x5 rotor+camera: screen x mixes x and w at 45°. */
function xwProjection(cx: number, cw: number, cy: number, half: number) {
  const k = Math.SQRT1_2 / half;
  return new Float64Array([
    k,
    0,
    0,
    k,
    -(cx + cw) * k,
    0,
    1 / half,
    0,
    0,
    -cy / half,
    0,
    0,
    0,
    0,
    1,
    0,
    0,
    0,
    1,
    0,
  ]);
}

/** Escape fraction and robust 2–98% extents of a prepared 3D system. */
function probe(p: PreparedChaosGame, steps: number) {
  const rng = mulberry32(11);
  let x = 0.1;
  let y = 0.1;
  let z = 0;
  let escapes = 0;
  const axes: number[][] = [[], [], []];
  for (let i = 0; i < steps; i++) {
    const s = stepOrbit(p, x, y, z, rng);
    x = s.x;
    y = s.y;
    z = s.z;
    if (s.escaped) escapes++;
    if (i > 100 && i % 4 === 0) {
      const q = plotPoint(p, x, y, z, rng);
      if (q.every(Number.isFinite)) q.forEach((v, k) => axes[k].push(v));
    }
  }
  const lo: number[] = [];
  const hi: number[] = [];
  for (const arr of axes) {
    arr.sort((a, b) => a - b);
    lo.push(arr[Math.floor(arr.length * 0.02)] ?? 0);
    hi.push(arr[Math.floor(arr.length * 0.98)] ?? 0);
  }
  return { escapeFraction: escapes / steps, lo, hi };
}

function loadSample(dir: string): string[] {
  const all = readdirSync(dir)
    .filter((f) => f.endsWith(".flam3"))
    .sort();
  const r = mulberry32(2026);
  const out: string[] = [];
  for (let tries = 0; out.length < SAMPLE && tries < 4000; tries++) {
    const f = all[Math.floor(r() * all.length)];
    if (out.includes(f)) continue;
    const d = decodeFlameFile(readFileSync(join(dir, f), "utf8"));
    if (d && d.warnings.length === 0 && d.scenes.length > 0) out.push(f);
  }
  return out;
}

describe("flame inflate sheet", () => {
  it.skipIf(ROOT === "")(
    "inflates Electric Sheep genomes",
    () => {
      const dir = join(ROOT, "ES_gen_247");
      const sample = loadSample(dir);
      const escapes: Record<string, number[]> = { flat: [] };
      const zRatio: Record<string, number[]> = {};
      const rows: Uint8ClampedArray[][] = [];
      for (const [n, f] of sample.entries()) {
        const decoded = decodeFlameFile(readFileSync(join(dir, f), "utf8"))!;
        const snap = decodeScene(decoded.scenes[0].encoded)!;
        const final = snap.finalTransform ?? null;
        const schedule = snap.schedule ?? null;
        const prep = (lift: DepthLift | null) =>
          prepareChaosGame(
            snap.transforms,
            final,
            snap.symmetry,
            schedule,
            lift,
          );
        escapes.flat.push(probe(prep(null), 40_000).escapeFraction);
        for (const t of TILTS) {
          const e = probe(prep({ inflateZ: t }), 40_000);
          (escapes[`inflate ${t}`] ??= []).push(e.escapeFraction);
          const xy = Math.max(e.hi[0] - e.lo[0], e.hi[1] - e.lo[1]);
          if (xy > 1e-9) {
            (zRatio[`inflate ${t}`] ??= []).push((e.hi[2] - e.lo[2]) / xy);
          }
        }
        if (n >= ROWS) continue;

        const lut = buildPaletteLUT(
          resolvePalette(snap.rampPaletteId, snap.customPalette),
        );
        if (!lut) continue;
        const tone = (h: FlameHistogram) =>
          tonemapFlame(h, {
            exposure: snap.flame.exposure,
            gamma: snap.flame.gamma,
            gammaThreshold: DEFAULT_GAMMA_THRESHOLD,
            vibrancy: snap.flame.vibrancy,
          });
        const render = (lift: DepthLift | null, yaw: number, pitch: number) => {
          const p = prep(lift);
          const e = probe(p, 120_000);
          const c = e.lo.map((l, k) => (l + e.hi[k]) / 2);
          const half =
            0.62 *
            Math.max(
              e.hi[0] - e.lo[0],
              e.hi[1] - e.lo[1],
              e.hi[2] - e.lo[2],
              1e-6,
            );
          return tone(
            accumulateFlame(
              p,
              ortho(yaw, pitch, c, half),
              SIZE,
              SIZE,
              ITERATIONS,
              mulberry32(SEED),
              [],
              undefined,
              lut,
            ),
          );
        };
        const tiles = [
          render(null, 0, 0),
          render({ inflateZ: 0.35 }, 0, 0),
          render({ inflateZ: 0.35 }, 35, 25),
          render({ inflateZ: 0.7 }, 35, 25),
        ];
        // 4D: frame on the 3D-inflated extent, widened for the w spread.
        const e3 = probe(prep({ inflateZ: 0.35 }), 60_000);
        const half4 =
          0.8 * Math.max(e3.hi[0] - e3.lo[0], e3.hi[1] - e3.lo[1], 1e-6);
        tiles.push(
          tone(
            accumulateFlame4(
              prepareChaosGame4(
                snap.transforms.map(toTransform4),
                final === null ? null : toTransform4(final),
                snap.symmetry,
                schedule,
                { inflateZ: 0.35, inflateW: 0.5 },
              ),
              xwProjection(
                (e3.lo[0] + e3.hi[0]) / 2,
                0,
                (e3.lo[1] + e3.hi[1]) / 2,
                half4,
              ),
              FLAT_VIEW,
              SIZE,
              SIZE,
              ITERATIONS,
              mulberry32(SEED),
              { kind: "structural", lut },
            ),
          ),
        );
        rows.push(tiles);
        console.log("row", f);
      }

      const pct = (v: number) => `${(v * 100).toFixed(2)}%`;
      const summary = Object.entries(escapes).map(([k, v]) => {
        const sorted = [...v].sort((a, b) => a - b);
        const z = zRatio[k] ? [...zRatio[k]].sort((a, b) => a - b) : null;
        return {
          case: k,
          meanEscape: pct(v.reduce((a, b) => a + b, 0) / v.length),
          over1pct: `${v.filter((e) => e > 0.01).length}/${v.length}`,
          worse:
            k === "flat"
              ? ""
              : `${v.filter((e, i) => e > escapes.flat[i] + 0.01).length}/${v.length}`,
          medianZOverXY: z ? z[z.length >> 1].toFixed(3) : "",
          medianEscape: pct(sorted[sorted.length >> 1]),
        };
      });
      console.table(summary);

      const cols = rows[0].length;
      const W = SIZE * cols;
      const H = SIZE * rows.length;
      const sheet = new Uint8Array(W * H * 3);
      rows.forEach((row, r) =>
        row.forEach((img, k) => {
          for (let yy = 0; yy < SIZE; yy++) {
            for (let xx = 0; xx < SIZE; xx++) {
              const s = (yy * SIZE + xx) * 4;
              const d = ((r * SIZE + yy) * W + k * SIZE + xx) * 3;
              sheet[d] = img[s];
              sheet[d + 1] = img[s + 1];
              sheet[d + 2] = img[s + 2];
            }
          }
        }),
      );
      mkdirSync(join(here, "out"), { recursive: true });
      const out = join(here, "out", "flame-inflate.png");
      writeFileSync(out, encodePng(W, H, sheet));
      console.log(out);
    },
    1_800_000,
  );
});
