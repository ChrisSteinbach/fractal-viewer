// @vitest-environment jsdom
/**
 * The flam3 brightness → exposure calibration: which `flame.exposure` makes
 * our tone-map render a genome as bright as flam3 renders it at a given
 * `brightness` and `gamma`?
 *
 * WHY THE FORM. flam3's rect.c puts brightness INSIDE the log-density
 * alpha, before gamma:
 *
 *   k1 = contrast · brightness · PREFILTER_WHITE · 268/256
 *   alpha = (k1 · log(1 + c[3]·k2) / PREFILTER_WHITE) ^ (1/gamma)
 *   pixel = vibrancy · 256 · alpha · avgColor + …
 *
 * while our `tonemapFlame` multiplies exposure in AFTER gamma:
 *
 *   pixel = vibrancy · 255 · avgColor · exposure · (log1p(h/mean)/log1p(32)) ^ (1/gamma)
 *
 * Equal pixels need exposure^gamma = κ · brightness, with κ the ratio of the
 * two log-density anchors (flam3's k2 = 1/(area · sample_density) against
 * our mean deposited density) times 268/256 · log1p(32). So the mapping is
 * exposure = (κ · brightness)^(1/gamma), and the open number is κ. This
 * sheet MEASURES it rather than deriving it, because the anchor ratio
 * depends on the genome's in-frame fraction and world-unit area.
 *
 * THE MEASUREMENT. Clean genomes (import with an empty warning set) from the
 * Electric Sheep corpus, each rendered by flam3-render at a GRID of
 * brightness × gamma, with `highlight_power` forced to -1 (flam3's plain
 * per-channel clip, which is what our tone-map does — the hue-preserving
 * highlight path is a separate question) and `gamma_threshold` forced to our
 * DEFAULT_GAMMA_THRESHOLD. Our side renders the SAME CAMERA: flam3's
 * center, scale (rescaled to the sheet's width) and rotate, built into the
 * projection matrix directly — NOT the importer's probe re-fit, which would
 * change the in-frame density the comparison is about. One histogram per
 * genome, tone-mapped at every grid cell over an exposure sweep; the best
 * exposure E* minimizes the L1 distance between the two images' SORTED
 * luminance (a quantile match — framing-sign and RNG-insensitive, and what
 * "as bright as" means). Implied κ = E*^gamma / brightness.
 *
 * READ: per-genome κ spread across the grid (is the form right? κ should
 * not drift with brightness or gamma), the corpus medians of κ·area (the
 * importer's FLAM3_BRIGHTNESS_AREA_GAIN) and κ (its fallback when a genome
 * has no usable size/scale), and the quantile error at the old
 * `brightness / 4` mapping against the shipped one. Density estimation and
 * supersampling are OFF on both sides (see rewriteForCell), so the sheet
 * calibrates the tone curve alone; an eyeball pair (ours at E* | flam3) is
 * written per genome at brightness 4, gamma 3.5.
 *
 * PROVISIONING: flam3-render from the distro (`apt install flam3`, default
 * paths below) and an Electric Sheep corpus directory of one-genome files.
 * Env overrides: FLAME_BRIGHT_CORPUS, FLAME_BRIGHT_GENOMES (count),
 * FLAME_BRIGHT_FLAM3_BIN, FLAME_BRIGHT_FLAM3_LIBDIR,
 * FLAME_BRIGHT_FLAM3_PALETTES, FLAME_BRIGHT_OUT, FLAME_BRIGHT_DE (1 = density
 * estimation on both sides), FLAME_BRIGHT_HIGHLIGHT (1 = run the
 * highlight_power leg, the second `it`). Absent inputs SKIP with a
 * note.
 *
 * HIGHLIGHT VERDICT (2026-12-01, DE on, 20 genomes, 14 with enough hot
 * pixels): our hue-preserving clip is closer to flam3's hot pixels than
 * the per-channel clip in 21/28 cells at each of highlight_power 0 and 1.
 * Record: docs/flame-interop.md "Highlight power".
 *
 * DE-ON VERDICT (2026-12-01, FLAME_BRIGHT_GENOMES=20, beside a DE-off
 * control on the same cohort): paired over the 17 genomes fitted both ways,
 * density estimation ON moves κ·area by a median ×0.953 (0.83-1.02), about
 * -1.2% exposure at gamma 4 — the shipped constants stand. The record is in
 * docs/harness-sheets.md (flame-brightness).
 *
 * Run: npx vitest run --config scripts/vitest.harness.config.ts \
 *        scripts/flame-brightness.harness.ts
 * Writes: scripts/out/flame-brightness-<date>/ (manifest.json and each
 *   flam3 run's genome + PNG)
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { prepareChaosGame } from "../src/fractal/chaos-game-prepare";
import { transformColors } from "../src/fractal/color";
import {
  DEFAULT_GAMMA_THRESHOLD,
  tonemapFlame,
} from "../src/fractal/flame-tonemap";
import { accumulateFlame } from "../src/fractal/flame";
import { adaptiveDownsampleFlame } from "../src/fractal/flame-adaptive";
import type { FlameHistogram } from "../src/fractal/flame-histogram";
import type { Mat4, Vec3 } from "../src/fractal/vec";
import { buildPaletteLUT, resolvePalette } from "../src/fractal/palette";
import { mulberry32 } from "../src/fractal/rng";
import { decodeFlameFile } from "../src/app/flame-file-import";
import {
  flam3ExposureFromBrightness,
  flam3FrameArea,
} from "../src/app/flame-file-framing";
import { decodeScene } from "../src/app/persist";
import { encodePng } from "./de-preview";
import type { SceneSnapshot } from "../src/app/scene-snapshot";
import {
  decodeFlam3Png,
  extractFlame,
  flam3Available,
  runFlam3,
  SYSTEM_FLAM3_INSTALL,
} from "./flam3-cli";
import type { Flam3Install } from "./flam3-cli";

const WIDTH = 320;
const HEIGHT = 180;
/** Samples per pixel on both sides (flam3 `quality`; ours × W × H). */
const QUALITY = 40;
const OUR_SEED = 0xb1a5;
const SHUFFLE_SEED = 0xb127;
const BRIGHTNESSES = [1, 4, 15, 40] as const;
const GAMMAS = [2, 3.5, 5] as const;
/** Exposure sweep: log-spaced over [EXP_LO, EXP_HI]. */
const EXP_LO = 0.05;
const EXP_HI = 20;
const EXP_STEPS = 161;
/** flam3 lit fraction below which a cell is too dark to constrain a fit. */
const LIT_MIN = 0.05;

const envStr = (key: string, fallback: string): string => {
  const value = process.env[key];
  return value !== undefined && value !== "" ? value : fallback;
};
const CORPUS_DIR = envStr(
  "FLAME_BRIGHT_CORPUS",
  join(homedir(), "src/electric_sheep_genomes/ES_gen_247"),
);
const GENOME_COUNT = Number.parseInt(envStr("FLAME_BRIGHT_GENOMES", "8"), 10);
/** FLAME_BRIGHT_DE=1: density estimation ON on both sides — flam3 at the
 * genome's own estimator attributes, ours through `adaptiveDownsampleFlame`
 * at the imported params — instead of the calibration's DE-off default. */
const DE_ON = envStr("FLAME_BRIGHT_DE", "0") === "1";
/** FLAME_BRIGHT_HIGHLIGHT=1 runs the highlight_power leg (see its own
 * `it`) instead of skipping it. */
const HIGHLIGHT_LEG = envStr("FLAME_BRIGHT_HIGHLIGHT", "0") === "1";
/** The highlight leg's flam3 `highlight_power` values and brightnesses: 1 is
 * the corpus's common value, 0 the pure hue-preserving rescale; brightness
 * 15 and 40 push enough buckets past full scale to measure. */
const HIGHLIGHT_POWERS = [0, 1] as const;
const HIGHLIGHT_BRIGHTNESSES = [15, 40] as const;
/** A flam3 pixel is HOT when a channel reaches this (0..255): the clip
 * region the two clip rules disagree on. */
const HOT_CHANNEL = 250;
/** Cells with fewer hot pixels than this constrain nothing. */
const HOT_MIN = 200;
const FLAM3: Flam3Install = {
  bin: envStr("FLAME_BRIGHT_FLAM3_BIN", SYSTEM_FLAM3_INSTALL.bin),
  libdir: envStr("FLAME_BRIGHT_FLAM3_LIBDIR", SYSTEM_FLAM3_INSTALL.libdir),
  palettes: envStr(
    "FLAME_BRIGHT_FLAM3_PALETTES",
    SYSTEM_FLAM3_INSTALL.palettes,
  ),
};
const OUT_DIR = envStr(
  "FLAME_BRIGHT_OUT",
  join(
    dirname(fileURLToPath(import.meta.url)),
    "out",
    `flame-brightness-${new Date().toISOString().slice(0, 10)}`,
  ),
);

interface Genome {
  file: string;
  xml: string;
  snapshot: SceneSnapshot;
  centerX: number;
  centerY: number;
  /** Pixels per unit at the sheet's width. */
  ppu: number;
  rotateDeg: number;
}

function attr(el: Element, name: string): number[] | null {
  const raw = el.getAttribute(name);
  if (raw === null) return null;
  const parts = raw.trim().split(/\s+/).map(Number.parseFloat);
  return parts.every(Number.isFinite) ? parts : null;
}

function loadGenome(file: string): Genome | null {
  const { xml, flameCount } = extractFlame(readFileSync(file, "utf8"));
  if (flameCount !== 1 || xml === "") return null;
  const result = decodeFlameFile(xml);
  if (result === null || result.scenes.length !== 1) return null;
  if (result.warnings.length > 0) return null;
  const snapshot = decodeScene(result.scenes[0].encoded);
  if (snapshot === null) return null;
  const el = new DOMParser()
    .parseFromString(xml, "text/xml")
    .getElementsByTagName("flame")[0];
  const size = attr(el, "size");
  const center = attr(el, "center");
  const scale = attr(el, "scale");
  if (size === null || center === null || scale === null) return null;
  if (size[0] <= 0 || scale[0] <= 0) return null;
  const rotate = attr(el, "rotate");
  return {
    file,
    xml,
    snapshot,
    centerX: center[0],
    centerY: center[1],
    ppu: scale[0] * (WIDTH / size[0]),
    rotateDeg: rotate === null ? 0 : rotate[0],
  };
}

/** Seeded Fisher–Yates over the corpus listing. */
function shuffled(names: string[]): string[] {
  const rng = mulberry32(SHUFFLE_SEED);
  const out = [...names];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * flam3's camera as our projection matrix: rect.c rotates the point about
 * the center by `rotate` degrees (rot = [[c, -s], [s, c]]), then maps it
 * through `ppu` with image rows running DOWN in world y.
 */
function flam3Projection(g: Genome): Mat4 {
  const a = (g.rotateDeg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const sx = (2 * g.ppu) / WIDTH;
  const sy = (-2 * g.ppu) / HEIGHT;
  const tx = -(c * g.centerX - s * g.centerY);
  const ty = -(s * g.centerX + c * g.centerY);
  return [
    sx * c,
    -sx * s,
    0,
    sx * tx,
    sy * s,
    sy * c,
    0,
    sy * ty,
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

function ourHistogram(g: Genome): FlameHistogram {
  const snap = g.snapshot;
  const prepared = prepareChaosGame(
    snap.transforms,
    snap.finalTransform ?? null,
    snap.symmetry,
  );
  const lut = buildPaletteLUT(
    resolvePalette(snap.flame.paletteId, snap.customPalette),
  );
  const palette: Vec3[] =
    lut === null
      ? transformColors(
          snap.transforms.length,
          snap.transforms.map((t) => t.colorIndex),
        )
      : [];
  const hist = accumulateFlame(
    prepared,
    flam3Projection(g),
    WIDTH,
    HEIGHT,
    QUALITY * WIDTH * HEIGHT,
    mulberry32(OUR_SEED),
    palette,
    undefined,
    lut ?? undefined,
  );
  if (!DE_ON) return hist;
  return adaptiveDownsampleFlame(hist, WIDTH, HEIGHT, {
    estimatorRadius: snap.flame.estimatorRadius,
    estimatorMinimumRadius: snap.flame.estimatorMinimumRadius,
    estimatorCurve: snap.flame.estimatorCurve,
  });
}

function rewriteForCell(
  raw: string,
  brightness: number,
  gamma: number,
  highlightPower = -1,
): string {
  const doc = new DOMParser().parseFromString(raw, "text/xml");
  const flame = doc.getElementsByTagName("flame")[0];
  const size = (flame.getAttribute("size") ?? `${WIDTH} ${HEIGHT}`)
    .trim()
    .split(/\s+/)
    .map(Number.parseFloat);
  const ratio = size[0] > 0 ? WIDTH / size[0] : 1;
  flame.setAttribute("size", `${WIDTH} ${HEIGHT}`);
  const scale = Number.parseFloat(flame.getAttribute("scale") ?? "240");
  flame.setAttribute("scale", String(scale * ratio));
  flame.setAttribute("quality", String(QUALITY));
  flame.setAttribute("brightness", String(brightness));
  flame.setAttribute("gamma", String(gamma));
  flame.setAttribute("highlight_power", String(highlightPower));
  flame.setAttribute("gamma_threshold", String(DEFAULT_GAMMA_THRESHOLD));
  // Supersampling OFF on both sides. Density estimation OFF too by default
  // (the shipped calibration measured the tone curve alone, because the old
  // gather's haze biased the fit); FLAME_BRIGHT_DE=1 keeps the genome's own
  // estimator attributes, which our side imports and applies.
  if (!DE_ON) flame.setAttribute("estimator_radius", "0");
  flame.setAttribute("supersample", "1");
  flame.setAttribute("filter", "0.5");
  return new XMLSerializer().serializeToString(doc);
}

/** Sorted per-pixel luminance, 0..255. */
function sortedLuminance(rgb: ArrayLike<number>, stride: number): Float64Array {
  const n = WIDTH * HEIGHT;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * stride;
    out[i] = 0.299 * rgb[o] + 0.587 * rgb[o + 1] + 0.114 * rgb[o + 2];
  }
  return out.sort();
}

function quantileL1(a: Float64Array, b: Float64Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
}

function ourLuminance(
  hist: FlameHistogram,
  exposure: number,
  gamma: number,
  vibrancy: number,
): Float64Array {
  const rgba = tonemapFlame(hist, {
    exposure,
    gamma,
    gammaThreshold: DEFAULT_GAMMA_THRESHOLD,
    vibrancy,
  });
  return sortedLuminance(rgba, 4);
}

function median(xs: number[]): number {
  const s = [...xs].sort((p, q) => p - q);
  const m = s.length >> 1;
  return s.length % 2 === 1 ? s[m] : (s[m - 1] + s[m]) / 2;
}

interface Cell {
  brightness: number;
  gamma: number;
  bestExposure: number;
  bestErr: number;
  kappa: number;
  oldErr: number;
  newErr: number;
  /** flam3's lit fraction — a nearly-black cell constrains nothing. */
  flam3Lit: number;
}

/**
 * Mean |RGB| (0..255) between our RGBA render and flam3's RGB one over the
 * pixels `mask` selects — a paired, per-position comparison (same camera
 * on both sides; the RNGs differ, which a converged hot pixel shrugs off).
 */
function maskedMad(
  ours: Uint8ClampedArray,
  ref: Uint8Array,
  mask: Uint8Array,
): number {
  let sum = 0;
  let n = 0;
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] === 0) continue;
    for (let ch = 0; ch < 3; ch++) {
      sum += Math.abs(ours[i * 4 + ch] - ref[i * 3 + ch]);
    }
    n += 3;
  }
  return n > 0 ? sum / n : Number.NaN;
}

describe("flam3 brightness → exposure calibration", () => {
  it("measures κ in exposure = (κ·brightness)^(1/gamma)", () => {
    if (!flam3Available(FLAM3)) {
      console.log(`SKIP: flam3-render not found at ${FLAM3.bin}`);
      return;
    }
    let names: string[];
    try {
      names = readdirSync(CORPUS_DIR).filter((n) => n.endsWith(".flam3"));
    } catch {
      console.log(`SKIP: corpus not found at ${CORPUS_DIR}`);
      return;
    }
    mkdirSync(OUT_DIR, { recursive: true });

    const genomes: Genome[] = [];
    let scanned = 0;
    for (const name of shuffled(names)) {
      if (genomes.length >= GENOME_COUNT) break;
      scanned++;
      const g = loadGenome(join(CORPUS_DIR, name));
      if (g !== null) genomes.push(g);
    }
    console.log(
      `corpus ${CORPUS_DIR}: ${genomes.length} clean genomes from ${scanned} scanned; ` +
        `density estimation ${DE_ON ? "ON" : "OFF"} on both sides`,
    );
    expect(genomes.length).toBeGreaterThan(0);

    const exposures = Array.from(
      { length: EXP_STEPS },
      (_, i) => EXP_LO * (EXP_HI / EXP_LO) ** (i / (EXP_STEPS - 1)),
    );
    const report: { genome: string; area: number; cells: Cell[] }[] = [];
    for (const [gi, g] of genomes.entries()) {
      const hist = ourHistogram(g);
      const vibrancy = g.snapshot.flame.vibrancy;
      const cells: Cell[] = [];
      for (const gamma of GAMMAS) {
        const sweep = exposures.map((e) =>
          ourLuminance(hist, e, gamma, vibrancy),
        );
        for (const brightness of BRIGHTNESSES) {
          const prefix = `g${gi}_b${brightness}_y${gamma}_`.replace(".", "p");
          const run = runFlam3(
            FLAM3,
            rewriteForCell(g.xml, brightness, gamma),
            OUT_DIR,
            prefix,
            QUALITY,
          );
          if (!run.ok) {
            console.log(`  ${g.file} B${brightness} γ${gamma}: ${run.log}`);
            continue;
          }
          const img = decodeFlam3Png(run.file);
          const ref = sortedLuminance(img.rgb, 3);
          let lit = 0;
          for (const v of ref) if (v > 2) lit++;
          let best = 0;
          let bestErr = Infinity;
          for (let i = 0; i < sweep.length; i++) {
            const err = quantileL1(sweep[i], ref);
            if (err < bestErr) {
              bestErr = err;
              best = i;
            }
          }
          const bestExposure = exposures[best];
          if (brightness === 4 && gamma === 3.5) {
            // The eyeball pair: ours at E* | flam3, one PNG per genome.
            const ours = tonemapFlame(hist, {
              exposure: bestExposure,
              gamma,
              gammaThreshold: DEFAULT_GAMMA_THRESHOLD,
              vibrancy,
            });
            const pair = new Uint8Array(WIDTH * 2 * HEIGHT * 3);
            for (let y = 0; y < HEIGHT; y++) {
              for (let x = 0; x < WIDTH; x++) {
                for (let ch = 0; ch < 3; ch++) {
                  pair[(y * WIDTH * 2 + x) * 3 + ch] =
                    ours[(y * WIDTH + x) * 4 + ch];
                  pair[(y * WIDTH * 2 + WIDTH + x) * 3 + ch] =
                    img.rgb[(y * WIDTH + x) * 3 + ch];
                }
              }
            }
            writeFileSync(
              join(OUT_DIR, `pair_g${gi}.png`),
              encodePng(WIDTH * 2, HEIGHT, pair),
            );
          }
          cells.push({
            brightness,
            gamma,
            bestExposure,
            bestErr,
            kappa: bestExposure ** gamma / brightness,
            oldErr: quantileL1(
              ourLuminance(hist, brightness / 4, gamma, vibrancy),
              ref,
            ),
            newErr: quantileL1(
              ourLuminance(
                hist,
                flam3ExposureFromBrightness(
                  brightness,
                  gamma,
                  flam3FrameArea(WIDTH, HEIGHT, g.ppu),
                ),
                gamma,
                vibrancy,
              ),
              ref,
            ),
            flam3Lit: lit / ref.length,
          });
        }
      }
      const area = flam3FrameArea(WIDTH, HEIGHT, g.ppu) ?? Number.NaN;
      report.push({ genome: g.file, area, cells });
      const ks = cells.filter((c) => c.flam3Lit > LIT_MIN).map((c) => c.kappa);
      const kText =
        ks.length > 0
          ? `κ median ${median(ks).toFixed(3)} range ` +
            `${Math.min(...ks).toFixed(3)}–${Math.max(...ks).toFixed(3)}, ` +
            `κ·area ${(median(ks) * area).toFixed(3)}`
          : "too dark to fit";
      console.log(
        `${g.file.split("/").pop()}: area ${area.toFixed(3)}, ${kText}`,
      );
      for (const c of cells) {
        console.log(
          `  B${String(c.brightness).padStart(2)} γ${c.gamma.toFixed(1)}  ` +
            `E*=${c.bestExposure.toFixed(3)} κ=${c.kappa.toFixed(3)} ` +
            `err*=${c.bestErr.toFixed(2)} old(B/4)=${c.oldErr.toFixed(2)} ` +
            `new=${c.newErr.toFixed(2)} lit=${(100 * c.flam3Lit).toFixed(1)}%`,
        );
      }
    }

    const fitted = report
      .map((r) => ({
        area: r.area,
        cells: r.cells.filter((c) => c.flam3Lit > LIT_MIN),
      }))
      .filter((r) => r.cells.length > 0);
    const all = fitted.flatMap((r) => r.cells);
    const kappas = fitted.map((r) => median(r.cells.map((c) => c.kappa)));
    const gains = fitted.map(
      (r) => median(r.cells.map((c) => c.kappa)) * r.area,
    );
    const spread = (xs: number[]): string =>
      `${(Math.max(...xs) / Math.min(...xs)).toFixed(1)}×`;
    console.log(
      `\n${fitted.length} fitted genomes. κ median ${median(kappas).toFixed(3)} ` +
        `(spread ${spread(kappas)}); κ·area median ${median(gains).toFixed(3)} ` +
        `(spread ${spread(gains)}) — FLAM3_BRIGHTNESS_KAPPA_FALLBACK and ` +
        `FLAM3_BRIGHTNESS_AREA_GAIN respectively`,
    );
    console.log(
      `quantile L1 (0..255, medians over ${all.length} cells): ` +
        `best ${median(all.map((c) => c.bestErr)).toFixed(2)}, ` +
        `old B/4 ${median(all.map((c) => c.oldErr)).toFixed(2)}, ` +
        `shipped mapping ${median(all.map((c) => c.newErr)).toFixed(2)}`,
    );
    writeFileSync(
      join(OUT_DIR, "manifest.json"),
      JSON.stringify(
        { quality: QUALITY, width: WIDTH, height: HEIGHT, de: DE_ON, report },
        null,
        2,
      ),
    );
  });

  /**
   * HIGHLIGHT POWER LEG (FLAME_BRIGHT_HIGHLIGHT=1). Does our port of
   * flam3's hue-preserving clip (`TonemapParams.highlightPower`) draw the
   * hot buckets flam3 draws? Per genome, at its own gamma and vibrancy and
   * at each brightness × highlight_power cell: flam3 renders the genome
   * with that highlight_power (and a -1 control, its plain clip); ours
   * renders the same histogram twice — classic clip and highlightPower —
   * each at ITS OWN best exposure (the quantile fit above), so neither
   * mode is judged at an exposure tuned for the other. Metric: mean |RGB|
   * over flam3's HOT pixels (a channel >= HOT_CHANNEL), the region the two
   * clip rules disagree on. The control row (flam3 hp vs flam3 -1) says how
   * much the setting changes flam3's own image there.
   */
  it("highlight_power: the hue-preserving clip against flam3's", () => {
    if (!HIGHLIGHT_LEG) {
      console.log("SKIP: set FLAME_BRIGHT_HIGHLIGHT=1 for the highlight leg");
      return;
    }
    if (!flam3Available(FLAM3)) {
      console.log(`SKIP: flam3-render not found at ${FLAM3.bin}`);
      return;
    }
    let names: string[];
    try {
      names = readdirSync(CORPUS_DIR).filter((n) => n.endsWith(".flam3"));
    } catch {
      console.log(`SKIP: corpus not found at ${CORPUS_DIR}`);
      return;
    }
    mkdirSync(OUT_DIR, { recursive: true });
    const genomes: Genome[] = [];
    for (const name of shuffled(names)) {
      if (genomes.length >= GENOME_COUNT) break;
      const g = loadGenome(join(CORPUS_DIR, name));
      if (g !== null) genomes.push(g);
    }
    console.log(
      `highlight leg: ${genomes.length} clean genomes; density estimation ` +
        `${DE_ON ? "ON" : "OFF"} on both sides`,
    );
    const exposures = Array.from(
      { length: EXP_STEPS },
      (_, i) => EXP_LO * (EXP_HI / EXP_LO) ** (i / (EXP_STEPS - 1)),
    );
    const bestFit = (
      hist: FlameHistogram,
      gamma: number,
      vibrancy: number,
      ref: Float64Array,
      highlightPower?: number,
    ): Uint8ClampedArray => {
      let best: Uint8ClampedArray | null = null;
      let bestErr = Infinity;
      for (const exposure of exposures) {
        const rgba = tonemapFlame(hist, {
          exposure,
          gamma,
          gammaThreshold: DEFAULT_GAMMA_THRESHOLD,
          vibrancy,
          ...(highlightPower !== undefined ? { highlightPower } : {}),
        });
        const err = quantileL1(sortedLuminance(rgba, 4), ref);
        if (err < bestErr) {
          bestErr = err;
          best = rgba;
        }
      }
      return best!;
    };
    interface HotCell {
      genome: string;
      brightness: number;
      power: number;
      hot: number;
      classic: number;
      highlight: number;
      control: number;
    }
    const rows: HotCell[] = [];
    for (const [gi, g] of genomes.entries()) {
      const hist = ourHistogram(g);
      const { gamma, vibrancy } = g.snapshot.flame;
      for (const brightness of HIGHLIGHT_BRIGHTNESSES) {
        const render = (power: number): Uint8Array | null => {
          const prefix = `h${gi}_b${brightness}_p${power}_`.replace("-", "m");
          const run = runFlam3(
            FLAM3,
            rewriteForCell(g.xml, brightness, gamma, power),
            OUT_DIR,
            prefix,
            QUALITY,
          );
          return run.ok ? decodeFlam3Png(run.file).rgb : null;
        };
        const plain = render(-1);
        if (plain === null) continue;
        for (const power of HIGHLIGHT_POWERS) {
          const img = render(power);
          if (img === null) continue;
          const mask = new Uint8Array(WIDTH * HEIGHT);
          let hot = 0;
          for (let i = 0; i < mask.length; i++) {
            const peak = Math.max(img[i * 3], img[i * 3 + 1], img[i * 3 + 2]);
            if (peak >= HOT_CHANNEL) {
              mask[i] = 1;
              hot++;
            }
          }
          if (hot < HOT_MIN) continue;
          const ref = sortedLuminance(img, 3);
          const classic = bestFit(hist, gamma, vibrancy, ref);
          const highlit = bestFit(hist, gamma, vibrancy, ref, power);
          let control = 0;
          for (let i = 0; i < mask.length; i++) {
            if (mask[i] === 0) continue;
            for (let ch = 0; ch < 3; ch++) {
              control += Math.abs(img[i * 3 + ch] - plain[i * 3 + ch]);
            }
          }
          rows.push({
            genome: g.file.split("/").pop() ?? g.file,
            brightness,
            power,
            hot,
            classic: maskedMad(classic, img, mask),
            highlight: maskedMad(highlit, img, mask),
            control: control / (hot * 3),
          });
        }
      }
    }
    for (const r of rows) {
      console.log(
        `${r.genome} B${r.brightness} hp${r.power}: hot ${r.hot} px, ` +
          `hot MAD classic ${r.classic.toFixed(2)} highlight ` +
          `${r.highlight.toFixed(2)} (flam3 hp vs -1: ${r.control.toFixed(2)})`,
      );
    }
    for (const power of HIGHLIGHT_POWERS) {
      const cells = rows.filter((r) => r.power === power);
      if (cells.length === 0) continue;
      const better = cells.filter((r) => r.highlight < r.classic).length;
      console.log(
        `hp ${power}: ${cells.length} cells; hot-pixel MAD median classic ` +
          `${median(cells.map((r) => r.classic)).toFixed(2)}, highlight ` +
          `${median(cells.map((r) => r.highlight)).toFixed(2)}, flam3's own ` +
          `hp-vs-clip ${median(cells.map((r) => r.control)).toFixed(2)}; ` +
          `highlight closer in ${better}/${cells.length}`,
      );
    }
    writeFileSync(
      join(OUT_DIR, "highlight-manifest.json"),
      JSON.stringify({ quality: QUALITY, de: DE_ON, rows }, null, 2),
    );
  });
});
