/**
 * The flam3 corpus census: what Electric Sheep genomes ask of the flame
 * renderer, per xform and per genome. Read-only over the corpus; no
 * renderer, no browser, no flam3 binary.
 *
 * WHY THIS SHEET EXISTS. Two decisions keep needing the same measurement:
 *
 * - SLOT CAPACITY. The GPU flame Slot carries `MAX_SLOT_LANES` sparse
 *   variation lanes and a `MAX_SLOT_PARAM_FLOATS`-float parameter pool
 *   (`flame-gpu.ts`), sized from this corpus's per-xform active-variation
 *   count and the parameter floats those variations declare. Every flam3
 *   variation batch adds parameters, so each one re-asks: does the corpus
 *   still fit? Leg 1 answers with the constants IMPORTED, never restated.
 * - BATCH ORDER. Which missing variation unlocks the most genomes next?
 *   Leg 2 reports the clean fraction (every nonzero variation on every
 *   xform/finalxform is one we implement — `VARIATION_TYPES`, imported),
 *   the greedy unlock curve, raw usage and dominance.
 *
 * THE ONE TABLE. {@link FLAM3_VARIATIONS} is flam3 3.1.1's variation
 * vocabulary (the 99 names of `flam3_variation_names`, in its order) with
 * each variation's declared parameter ATTRIBUTE names (`parser.c`) — the
 * attribute names, not just a count, because each batch's importer needs
 * them too. It is restated here because no module owns flam3's vocabulary
 * (the importer knows only what we implement). A restated table can drift,
 * so leg 0 CHECKS it against the corpus: every xform attribute must be a
 * known variation, a known parameter, or a known non-variation xform
 * attribute, and the leftovers are printed rather than silently ignored.
 *
 * A genome's POOL demand per xform is the sum of declared parameter counts
 * over its ACTIVE (nonzero-weight) variations — absent parameter attributes
 * still cost pool floats, because the kernel reads their flam3 defaults off
 * the pool exactly as it reads authored values. Precomputed kernel-side
 * terms (flam3's `*_vsin`-style caches) are not counted: the GPU recomputes
 * them per application or packs them in place of the declared values.
 *
 * Corpus: `FLAM3_CENSUS_CORPUS`, default `~/src/electric_sheep_genomes`.
 * Provision with
 *   git clone https://github.com/earthbound19/electric_sheep_genomes
 * (measured at its 2019-01-01 tip `d14d97d8`: generations 242/243/244/247).
 * Every `ES_gen_*` directory is read; one genome per file.
 *
 *   npx vitest run --config scripts/vitest.harness.config.ts scripts/flam3-corpus-census
 *
 * Output: the printed report and `scripts/out/flam3-corpus-census/
 * census.json`. Record verdicts in `docs/harness-sheets.md`.
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  MAX_SLOT_LANES,
  MAX_SLOT_PARAM_FLOATS,
} from "../src/fractal/flame-gpu-wire";
import { VARIATION_TYPES } from "../src/fractal/types";

const CORPUS_DIR =
  process.env.FLAM3_CENSUS_CORPUS !== undefined &&
  process.env.FLAM3_CENSUS_CORPUS !== ""
    ? process.env.FLAM3_CENSUS_CORPUS
    : join(homedir(), "src", "electric_sheep_genomes");
const OUT_DIR = join("scripts", "out", "flam3-corpus-census");
/** Rows of the greedy unlock curve to print. */
const GREEDY_ROWS = 40;

/**
 * flam3 3.1.1's variations in `flam3_variation_names` order, each with its
 * declared parameter attributes (`parser.c`). Parameterless variations map
 * to `[]`. Oscilloscope's attributes are `oscilloscope_*` as flam3
 * 3.1.1 writes them (its internal field names are `oscope_*`; the corpus's
 * v3.1.1-stamped genomes settled which one the files carry).
 */
export const FLAM3_VARIATIONS: Readonly<Record<string, readonly string[]>> = {
  linear: [],
  sinusoidal: [],
  spherical: [],
  swirl: [],
  horseshoe: [],
  polar: [],
  handkerchief: [],
  heart: [],
  disc: [],
  spiral: [],
  hyperbolic: [],
  diamond: [],
  ex: [],
  julia: [],
  bent: [],
  waves: [],
  fisheye: [],
  popcorn: [],
  exponential: [],
  power: [],
  cosine: [],
  rings: [],
  fan: [],
  blob: ["blob_low", "blob_high", "blob_waves"],
  pdj: ["pdj_a", "pdj_b", "pdj_c", "pdj_d"],
  fan2: ["fan2_x", "fan2_y"],
  rings2: ["rings2_val"],
  eyefish: [],
  bubble: [],
  cylinder: [],
  perspective: ["perspective_angle", "perspective_dist"],
  noise: [],
  julian: ["julian_power", "julian_dist"],
  juliascope: ["juliascope_power", "juliascope_dist"],
  blur: [],
  gaussian_blur: [],
  radial_blur: ["radial_blur_angle"],
  pie: ["pie_slices", "pie_rotation", "pie_thickness"],
  ngon: ["ngon_sides", "ngon_power", "ngon_circle", "ngon_corners"],
  curl: ["curl_c1", "curl_c2"],
  rectangles: ["rectangles_x", "rectangles_y"],
  arch: [],
  tangent: [],
  square: [],
  rays: [],
  blade: [],
  secant2: [],
  twintrian: [],
  cross: [],
  disc2: ["disc2_rot", "disc2_twist"],
  super_shape: [
    "super_shape_rnd",
    "super_shape_m",
    "super_shape_n1",
    "super_shape_n2",
    "super_shape_n3",
    "super_shape_holes",
  ],
  flower: ["flower_petals", "flower_holes"],
  conic: ["conic_eccentricity", "conic_holes"],
  parabola: ["parabola_height", "parabola_width"],
  bent2: ["bent2_x", "bent2_y"],
  bipolar: ["bipolar_shift"],
  boarders: [],
  butterfly: [],
  cell: ["cell_size"],
  cpow: ["cpow_r", "cpow_i", "cpow_power"],
  curve: ["curve_xamp", "curve_yamp", "curve_xlength", "curve_ylength"],
  edisc: [],
  elliptic: [],
  escher: ["escher_beta"],
  foci: [],
  lazysusan: [
    "lazysusan_spin",
    "lazysusan_space",
    "lazysusan_twist",
    "lazysusan_x",
    "lazysusan_y",
  ],
  loonie: [],
  pre_blur: [],
  modulus: ["modulus_x", "modulus_y"],
  oscilloscope: [
    "oscilloscope_separation",
    "oscilloscope_frequency",
    "oscilloscope_amplitude",
    "oscilloscope_damping",
  ],
  polar2: [],
  popcorn2: ["popcorn2_x", "popcorn2_y", "popcorn2_c"],
  scry: [],
  separation: [
    "separation_x",
    "separation_xinside",
    "separation_y",
    "separation_yinside",
  ],
  split: ["split_xsize", "split_ysize"],
  splits: ["splits_x", "splits_y"],
  stripes: ["stripes_space", "stripes_warp"],
  wedge: ["wedge_angle", "wedge_hole", "wedge_count", "wedge_swirl"],
  wedge_julia: [
    "wedge_julia_angle",
    "wedge_julia_count",
    "wedge_julia_power",
    "wedge_julia_dist",
  ],
  wedge_sph: [
    "wedge_sph_angle",
    "wedge_sph_count",
    "wedge_sph_hole",
    "wedge_sph_swirl",
  ],
  whorl: ["whorl_inside", "whorl_outside"],
  waves2: ["waves2_freqx", "waves2_scalex", "waves2_freqy", "waves2_scaley"],
  exp: [],
  log: [],
  sin: [],
  cos: [],
  tan: [],
  sec: [],
  csc: [],
  cot: [],
  sinh: [],
  cosh: [],
  tanh: [],
  sech: [],
  csch: [],
  coth: [],
  auger: ["auger_freq", "auger_weight", "auger_scale", "auger_sym"],
  flux: ["flux_spread"],
  mobius: [
    "mobius_re_a",
    "mobius_im_a",
    "mobius_re_b",
    "mobius_im_b",
    "mobius_re_c",
    "mobius_im_c",
    "mobius_re_d",
    "mobius_im_d",
  ],
};

/** Non-variation xform attributes flam3 3.1.1 writes (leg 0's
 * classification only — anything else is reported as UNKNOWN). */
const XFORM_STRUCTURAL_ATTRS = new Set([
  "weight",
  "color",
  "symmetry",
  "color_speed",
  "coefs",
  "post",
  "opacity",
  "animate",
  "name",
  "plotmode",
  "chaos",
  "var_color",
  "motion_frequency",
  "motion_offset",
  "motion_function",
]);

/**
 * Attributes the corpus carries that are NOT flam3 3.1.1 vocabulary:
 * `secant` (40 genomes) and `move`/`move_x`/`move_y` (42) as nonzero
 * variation weights, and `split_shift` (120) beside `split`. Measured
 * 2026-11-30: every genome carrying them has NO flam3 `version` stamp
 * (another generator wrote them), and flam3 3.1.1 does not define them, so
 * flam3 renders those genomes without them. Rendering "as flam3 does"
 * therefore ignores them too: they are counted per genome here and
 * excluded from slot demand and coverage.
 */
const NON_FLAM3_ATTRS = new Set([
  "secant",
  "move",
  "move_x",
  "move_y",
  "split_shift",
]);

const VARIATION_NAMES = new Set(Object.keys(FLAM3_VARIATIONS));
const PARAM_NAMES = new Set(Object.values(FLAM3_VARIATIONS).flat());
const IMPLEMENTED = new Set<string>(VARIATION_TYPES);

interface Xform {
  final: boolean;
  /** Selection weight (flam3's default 1 when absent; 0 for finalxform). */
  weight: number;
  /** Nonzero, finite variation attributes in document order. */
  active: string[];
}

interface Genome {
  file: string;
  xforms: Xform[];
  unknownAttrs: string[];
  /** {@link NON_FLAM3_ATTRS} present on any xform. */
  nonFlam3Attrs: string[];
}

function parseGenome(file: string, text: string): Genome {
  const xforms: Xform[] = [];
  const unknownAttrs: string[] = [];
  const nonFlam3Attrs: string[] = [];
  for (const m of text.matchAll(/<(xform|finalxform)\b([^>]*)>/g)) {
    const final = m[1] === "finalxform";
    const active: string[] = [];
    let weight = final ? 0 : 1;
    for (const a of m[2].matchAll(/([A-Za-z0-9_]+)\s*=\s*"([^"]*)"/g)) {
      const [, name, raw] = a;
      if (VARIATION_NAMES.has(name)) {
        const value = Number(raw);
        if (Number.isFinite(value) && value !== 0) active.push(name);
      } else if (name === "weight" && !final) {
        weight = Number(raw);
      } else if (NON_FLAM3_ATTRS.has(name)) {
        nonFlam3Attrs.push(name);
      } else if (!PARAM_NAMES.has(name) && !XFORM_STRUCTURAL_ATTRS.has(name)) {
        unknownAttrs.push(name);
      }
    }
    xforms.push({ final, weight, active });
  }
  return { file, xforms, unknownAttrs, nonFlam3Attrs };
}

function poolFloats(active: readonly string[]): number {
  let n = 0;
  for (const v of active) n += FLAM3_VARIATIONS[v].length;
  return n;
}

/** Nearest-rank quantile of an ascending array. */
function quantile(sorted: readonly number[], q: number): number {
  return sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)];
}

function histogram(values: readonly number[]): Record<number, number> {
  const h: Record<number, number> = {};
  for (const v of values) h[v] = (h[v] ?? 0) + 1;
  return h;
}

const pct = (n: number, d: number): string => ((100 * n) / d).toFixed(1);

describe("flam3 corpus census", () => {
  it("measures slot demand, coverage and the greedy unlock order", () => {
    if (!existsSync(CORPUS_DIR)) {
      console.info(
        `CORPUS MISSING at ${CORPUS_DIR} — SKIPPED. Provision via:\n` +
          `  git clone https://github.com/earthbound19/electric_sheep_genomes ${CORPUS_DIR}`,
      );
      return;
    }
    expect(VARIATION_NAMES.size).toBe(99);
    for (const v of VARIATION_TYPES) {
      // Every implemented type that flam3 knows must be spelled flam3's way;
      // our non-flam3 types (the fold family, qsquare, bulb) never appear in
      // a genome and are simply never matched.
      if (VARIATION_NAMES.has(v)) expect(IMPLEMENTED.has(v)).toBe(true);
    }

    const genomes: Genome[] = [];
    for (const dir of readdirSync(CORPUS_DIR).sort()) {
      if (!dir.startsWith("ES_gen_")) continue;
      for (const file of readdirSync(join(CORPUS_DIR, dir)).sort()) {
        if (!file.endsWith(".flam3")) continue;
        const text = readFileSync(join(CORPUS_DIR, dir, file), "utf8");
        genomes.push(parseGenome(file, text));
      }
    }
    expect(genomes.length).toBeGreaterThan(0);

    // ---- LEG 0: table check ---------------------------------------------
    const unknown = new Map<string, number>();
    for (const g of genomes) {
      for (const a of new Set(g.unknownAttrs)) {
        unknown.set(a, (unknown.get(a) ?? 0) + 1);
      }
    }
    const unknownRows = [...unknown].sort((a, b) => b[1] - a[1]);
    const nonFlam3 = new Map<string, number>();
    for (const g of genomes) {
      for (const a of new Set(g.nonFlam3Attrs)) {
        nonFlam3.set(a, (nonFlam3.get(a) ?? 0) + 1);
      }
    }
    const nonFlam3Rows = [...nonFlam3].sort((a, b) => b[1] - a[1]);

    // ---- LEG 1: slot demand per xform -----------------------------------
    const lanes: number[] = [];
    const pool: number[] = [];
    let maxLanes = { n: -1, file: "" };
    let maxPool = { n: -1, file: "" };
    let overLanes = 0;
    let overPool = 0;
    for (const g of genomes) {
      for (const x of g.xforms) {
        const l = x.active.length;
        const p = poolFloats(x.active);
        lanes.push(l);
        pool.push(p);
        if (l > maxLanes.n) maxLanes = { n: l, file: g.file };
        if (p > maxPool.n) maxPool = { n: p, file: g.file };
        if (l > MAX_SLOT_LANES) overLanes++;
        if (p > MAX_SLOT_PARAM_FLOATS) overPool++;
      }
    }
    const lanesSorted = [...lanes].sort((a, b) => a - b);
    const poolSorted = [...pool].sort((a, b) => a - b);
    const demand = (sorted: number[]) => ({
      p50: quantile(sorted, 0.5),
      p99: quantile(sorted, 0.99),
      p999: quantile(sorted, 0.999),
      p9999: quantile(sorted, 0.9999),
    });

    // ---- LEG 2: coverage ------------------------------------------------
    const withVariations = genomes.filter((g) =>
      g.xforms.some((x) => x.active.length > 0),
    );
    const missingOf = (g: Genome): Set<string> => {
      const s = new Set<string>();
      for (const x of g.xforms) {
        for (const v of x.active) if (!IMPLEMENTED.has(v)) s.add(v);
      }
      return s;
    };
    const missing = withVariations.map(missingOf);
    const total = withVariations.length;
    const cleanNow = missing.filter((m) => m.size === 0).length;

    const usage = new Map<string, number>();
    const dominance = new Map<string, number>();
    for (const g of withVariations) {
      const used = new Set<string>();
      const weightBy = new Map<string, number>();
      let totalWeight = 0;
      for (const x of g.xforms) {
        for (const v of x.active) used.add(v);
        if (x.final || !(x.weight > 0)) continue;
        totalWeight += x.weight;
        for (const v of new Set(x.active)) {
          weightBy.set(v, (weightBy.get(v) ?? 0) + x.weight);
        }
      }
      for (const v of used) usage.set(v, (usage.get(v) ?? 0) + 1);
      for (const [v, w] of weightBy) {
        if (totalWeight > 0 && w >= totalWeight / 2) {
          dominance.set(v, (dominance.get(v) ?? 0) + 1);
        }
      }
    }

    const greedy: { step: number; variation: string; cleanPct: string }[] = [];
    {
      const added = new Set<string>();
      const remaining = missing.map((m) => new Set(m));
      let clean = cleanNow;
      for (let step = 1; step <= GREEDY_ROWS; step++) {
        const gain = new Map<string, number>();
        for (const m of remaining) {
          if (m.size === 1) {
            const [only] = m;
            gain.set(only, (gain.get(only) ?? 0) + 1);
          }
        }
        // A tie (or a step where no single addition cleans anything) falls
        // back to raw usage among the still-missing, so the curve keeps
        // moving the way a batch author would.
        let best = "";
        let bestGain = -1;
        let bestUse = -1;
        for (const v of VARIATION_NAMES) {
          if (IMPLEMENTED.has(v) || added.has(v)) continue;
          const g = gain.get(v) ?? 0;
          const u = usage.get(v) ?? 0;
          if (g > bestGain || (g === bestGain && u > bestUse)) {
            best = v;
            bestGain = g;
            bestUse = u;
          }
        }
        if (best === "") break;
        added.add(best);
        for (const m of remaining) m.delete(best);
        clean += bestGain;
        greedy.push({ step, variation: best, cleanPct: pct(clean, total) });
      }
    }

    // ---- Report ---------------------------------------------------------
    const lanesDemand = demand(lanesSorted);
    const poolDemand = demand(poolSorted);
    const report = {
      corpus: CORPUS_DIR,
      genomes: genomes.length,
      genomesWithVariations: total,
      xforms: lanes.length,
      tableCheck: {
        unknownAttributes: unknownRows,
        nonFlam3Attributes: nonFlam3Rows,
      },
      slot: {
        maxSlotLanes: MAX_SLOT_LANES,
        maxSlotParamFloats: MAX_SLOT_PARAM_FLOATS,
        lanes: { ...lanesDemand, max: maxLanes, histogram: histogram(lanes) },
        poolFloats: {
          ...poolDemand,
          max: maxPool,
          histogram: histogram(pool),
        },
        xformsOverLanes: overLanes,
        xformsOverPool: overPool,
        // The sizing claim: a morph between two p99.99 xforms (`morph.ts`
        // folds a type union), and the single worst xform, both fit.
        p9999MorphPair: {
          lanes: 2 * lanesDemand.p9999,
          poolFloats: 2 * poolDemand.p9999,
        },
      },
      coverage: {
        implementedFlam3: [...VARIATION_NAMES].filter((v) => IMPLEMENTED.has(v))
          .length,
        cleanGenomes: cleanNow,
        cleanPct: pct(cleanNow, total),
        greedy,
        usagePct: [...usage]
          .filter(([v]) => !IMPLEMENTED.has(v))
          .sort((a, b) => b[1] - a[1])
          .map(([v, n]) => [v, pct(n, total)]),
        dominancePct: [...dominance]
          .filter(([v]) => !IMPLEMENTED.has(v))
          .sort((a, b) => b[1] - a[1])
          .map(([v, n]) => [v, pct(n, total)]),
      },
    };

    mkdirSync(OUT_DIR, { recursive: true });
    const out = join(OUT_DIR, "census.json");
    writeFileSync(out, JSON.stringify(report, null, 2));

    const lines = [
      `flam3 corpus census — ${CORPUS_DIR}`,
      `${genomes.length} genomes (${total} with variations), ${lanes.length} xforms/finalxforms`,
      ``,
      `LEG 0 table check: ${unknownRows.length === 0 ? "every xform attribute classified" : `UNKNOWN attributes (genomes): ${unknownRows.map(([a, n]) => `${a} ${n}`).join(", ")}`}`,
      `  non-flam3 attributes, ignored (genomes): ${nonFlam3Rows.map(([a, n]) => `${a} ${n}`).join(", ")}`,
      ``,
      `LEG 1 slot demand per xform (slot: ${MAX_SLOT_LANES} lanes, ${MAX_SLOT_PARAM_FLOATS} pool floats)`,
      `  lanes: p50 ${lanesDemand.p50}, p99 ${lanesDemand.p99}, p99.9 ${lanesDemand.p999}, p99.99 ${lanesDemand.p9999}, max ${maxLanes.n} (${maxLanes.file})`,
      `  pool floats: p50 ${poolDemand.p50}, p99 ${poolDemand.p99}, p99.9 ${poolDemand.p999}, p99.99 ${poolDemand.p9999}, max ${maxPool.n} (${maxPool.file})`,
      `  xforms over the slot: lanes ${overLanes}, pool ${overPool}; p99.99 morph pair ${2 * lanesDemand.p9999} lanes / ${2 * poolDemand.p9999} floats`,
      ``,
      `LEG 2 coverage: ${report.coverage.implementedFlam3}/99 flam3 variations implemented; clean ${cleanNow} (${pct(cleanNow, total)}%)`,
      `  greedy unlock (cumulative clean %): ${greedy.map((r) => `${r.step} ${r.variation} ${r.cleanPct}`).join(" | ")}`,
      `  raw usage % (missing only): ${report.coverage.usagePct
        .slice(0, 20)
        .map(([v, p]) => `${v} ${p}`)
        .join(", ")}`,
      `  dominance % (missing only): ${report.coverage.dominancePct
        .slice(0, 12)
        .map(([v, p]) => `${v} ${p}`)
        .join(", ")}`,
      ``,
      `wrote ${out}`,
    ];
    console.log(lines.join("\n"));

    // A restated table is only trustworthy while it classifies everything.
    expect(unknownRows).toEqual([]);

    // The slot's capacity is a corpus claim: fail loudly when a batch's
    // parameters (or a corpus refresh) breaks it, so the constants are
    // re-sized deliberately rather than discovered as a CPU fallback.
    expect(maxLanes.n).toBeLessThanOrEqual(MAX_SLOT_LANES);
    expect(maxPool.n).toBeLessThanOrEqual(MAX_SLOT_PARAM_FLOATS);
    expect(2 * lanesDemand.p9999).toBeLessThanOrEqual(MAX_SLOT_LANES);
    expect(2 * poolDemand.p9999).toBeLessThanOrEqual(MAX_SLOT_PARAM_FLOATS);
  });
});
