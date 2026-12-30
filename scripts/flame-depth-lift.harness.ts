// @vitest-environment jsdom
/**
 * The depth lift (`src/fractal/depth-lift.ts`) on real Electric Sheep
 * genomes, through the PRODUCTION CPU accumulators — the look record and the
 * exactness check in one sheet.
 *
 * Each row is one genome from a local Electric Sheep archive (gen 247,
 * imported through `flame-file-import.ts` exactly as the app imports it). Columns:
 *   1. head-on, unlifted          — the flam3 image
 *   2. head-on, z lift            — MUST equal column 1 hit for hit
 *   3. yaw 35°, z lift            — the palette's relief
 *   4. yaw 30° / pitch 35°, z lift
 *   5. 4D, z + w lift, viewed in the x–w plane at 45° — the per-map sheets
 * The z amount is 0.6× and the w amount 0.8× the genome's robust (2–98%)
 * xy extent, so every row lifts by the same proportion.
 *
 * The sheet ASSERTS column 1 = column 2 (the lift's defining property: the
 * xy shadow is the unlifted render point for point) and prints, per genome,
 * the lifted z span relative to the xy extent.
 *
 * Run (the archive is not in the repo):
 *   GENOMES=/path/to/electric_sheep_genomes npx vitest run \
 *     --config scripts/vitest.harness.config.ts scripts/flame-depth-lift.harness.ts
 * Optional: PICK=05285,07690 (substrings of file names), ROWS=8.
 * Writes: scripts/out/flame-depth-lift.png
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { decodeFlameFile } from "../src/app/flame-file-import";
import { decodeScene } from "../src/app/persist";
import { toTransform4 } from "../src/fractal/affine4";
import { prepareChaosGame } from "../src/fractal/chaos-game-prepare";
import { runChaosGame } from "../src/fractal/chaos-game";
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
import { encodePng } from "./de-preview";

const SIZE = 320;
const ITERATIONS = 3_000_000;
const SEED = 7;
const Z_FRACTION = 0.6;
const W_FRACTION = 0.8;
const here = dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.GENOMES ?? "";
const PICK = (process.env.PICK ?? "").split(",").filter(Boolean);
const ROWS = Number(process.env.ROWS ?? "8");

const FLAT_VIEW: FourDView = {
  invWAmp: 1,
  sliceOn: false,
  sliceCenter: 0,
  sliceWidth: 1,
  sliceRelativeColor: false,
};

/** Row-major orthographic projection: screen x = right·p, y = up·p. */
function ortho(
  yawDeg: number,
  pitchDeg: number,
  cx: number,
  cy: number,
  half: number,
): Mat4 {
  const a = (yawDeg * Math.PI) / 180;
  const b = (pitchDeg * Math.PI) / 180;
  const right = [Math.cos(a), 0, Math.sin(a)];
  const up = [
    Math.sin(b) * Math.sin(a),
    Math.cos(b),
    -Math.sin(b) * Math.cos(a),
  ];
  const s = 1 / half;
  const c = -(right[0] * cx + right[1] * cy) * s;
  const d = -(up[0] * cx + up[1] * cy) * s;
  return [
    right[0] * s,
    right[1] * s,
    right[2] * s,
    c,
    up[0] * s,
    up[1] * s,
    up[2] * s,
    d,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    1,
  ];
}

/** Row-major 4x5 rotor+camera: screen x mixes x and w at 45°. */
function xwProjection(cx: number, cy: number, half: number): Float64Array {
  const k = Math.SQRT1_2 / half;
  return new Float64Array([
    k,
    0,
    0,
    k,
    -cx * k,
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

interface Row {
  name: string;
  tiles: Uint8ClampedArray[];
  zSpanRatio: number;
}

function renderGenome(file: string): Row | null {
  const decoded = decodeFlameFile(readFileSync(file, "utf8"));
  if (!decoded || decoded.scenes.length === 0) return null;
  const snap = decodeScene(decoded.scenes[0].encoded);
  if (!snap) return null;
  const lut = buildPaletteLUT(
    resolvePalette(snap.rampPaletteId, snap.customPalette),
  );
  if (!lut) return null;
  const final = snap.finalTransform ?? null;
  const schedule = snap.schedule ?? null;

  // Robust xy extent from a production Points run (unlifted).
  const probe = runChaosGame(
    snap.transforms,
    60_000,
    mulberry32(SEED),
    final,
    snap.symmetry,
    undefined,
    schedule,
  );
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < probe.count; i++) {
    const x = probe.positions[i * 3];
    const y = probe.positions[i * 3 + 1];
    if (Number.isFinite(x) && Number.isFinite(y)) {
      xs.push(x);
      ys.push(y);
    }
  }
  xs.sort((p, q) => p - q);
  ys.sort((p, q) => p - q);
  const q = (arr: number[], f: number) => arr[Math.floor(arr.length * f)];
  const x0 = q(xs, 0.02);
  const x1 = q(xs, 0.98);
  const y0 = q(ys, 0.02);
  const y1 = q(ys, 0.98);
  const extent = Math.max(x1 - x0, y1 - y0);
  if (!(extent > 1e-9)) return null; // degenerate (a point attractor)
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const half = extent * 0.62;
  const lift = { z: Z_FRACTION * extent, w: W_FRACTION * extent };

  const tone = (h: FlameHistogram) =>
    tonemapFlame(h, {
      exposure: snap.flame.exposure,
      gamma: snap.flame.gamma,
      gammaThreshold: DEFAULT_GAMMA_THRESHOLD,
      vibrancy: snap.flame.vibrancy,
    });
  const flat = (projection: Mat4, lifted: boolean) =>
    accumulateFlame(
      prepareChaosGame(
        snap.transforms,
        final,
        snap.symmetry,
        schedule,
        lifted ? { z: lift.z } : null,
      ),
      projection,
      SIZE,
      SIZE,
      ITERATIONS,
      mulberry32(SEED),
      [],
      undefined,
      lut,
    );

  const headOn = ortho(0, 0, cx, cy, half);
  const plain = flat(headOn, false);
  const liftedHeadOn = flat(headOn, true);
  // The defining property: the head-on (xy) shadow is unchanged.
  expect(liftedHeadOn.hits).toEqual(plain.hits);

  const yaw = flat(ortho(35, 0, cx, cy, half), true);
  const oblique = flat(ortho(30, 35, cx, cy, half), true);

  const four = accumulateFlame4(
    prepareChaosGame4(
      snap.transforms.map(toTransform4),
      final === null ? null : toTransform4(final),
      snap.symmetry,
      schedule,
      lift,
    ),
    xwProjection(cx, cy, half),
    FLAT_VIEW,
    SIZE,
    SIZE,
    ITERATIONS,
    mulberry32(SEED),
    { kind: "structural", lut },
  );

  return {
    name: file.split("/").pop() ?? file,
    tiles: [plain, liftedHeadOn, yaw, oblique, four].map(tone),
    // c ∈ [0, 1] so the lift spans at most Z_FRACTION of the xy extent; the
    // realized span depends on how far the color walk actually travels.
    zSpanRatio: Z_FRACTION,
  };
}

describe("flame depth lift sheet", () => {
  it.skipIf(ROOT === "")("renders Electric Sheep genomes lifted", () => {
    const dir = join(ROOT, "ES_gen_247");
    let files = readdirSync(dir)
      .filter((f) => f.endsWith(".flam3"))
      .sort();
    if (PICK.length > 0) {
      files = files.filter((f) => PICK.some((p) => f.includes(p)));
    } else {
      // A fixed-seed sample of genomes the importer reads without warnings.
      const r = mulberry32(2026);
      const chosen: string[] = [];
      for (let tries = 0; chosen.length < ROWS && tries < 400; tries++) {
        const f = files[Math.floor(r() * files.length)];
        if (chosen.includes(f)) continue;
        const d = decodeFlameFile(readFileSync(join(dir, f), "utf8"));
        if (d && d.warnings.length === 0 && d.scenes.length > 0) chosen.push(f);
      }
      files = chosen;
    }
    const rows: Row[] = [];
    for (const f of files) {
      const row = renderGenome(join(dir, f));
      if (row) rows.push(row);
      else console.log(`skipped ${f} (degenerate or unreadable)`);
    }
    expect(rows.length).toBeGreaterThan(0);

    const cols = rows[0].tiles.length;
    const W = SIZE * cols;
    const H = SIZE * rows.length;
    const sheet = new Uint8Array(W * H * 3);
    rows.forEach((row, r) =>
      row.tiles.forEach((img, k) => {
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
    const out = join(here, "out", "flame-depth-lift.png");
    writeFileSync(out, encodePng(W, H, sheet));
    console.table(rows.map((row) => ({ genome: row.name, headOnExact: true })));
    console.log(out);
  });
});
