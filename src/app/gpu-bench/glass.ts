import { backgroundRadialScale } from "../../look/background-shape";
import { sampleTraceBackground } from "../../look/background-sample";
/**
 * Rounded glass against its CPU reference, stage by stage, so a failure names
 * where it is: the fixed-point grid, the integer passes, the distances and
 * blur, the light along fixed rays, the two whole chains from independent
 * random points, and a whole picture. Limits and how they were measured:
 * docs/rounded-glass.md.
 */
import {
  depositGlass,
  GLASS_EMPTY,
  GLASS_LABEL_BITS,
  GLASS_LABEL_MASK,
  glassCloud,
  glassGrid,
  glassNearest,
  glassOrbitCoordinates,
  glassPalette,
  glassRampLabel,
  glassSeeds,
  glassTableLabel,
  glassVolume,
  GLASS_ORBIT_STEPS_MAX,
} from "../../glass/glass";
import type { GlassGrid, GlassOrbit, GlassRamp } from "../../glass/glass";
import {
  glassFormulaSeeds,
  glassNormalFootprint,
} from "../../glass/glass-formula";
import {
  depositCore,
  glassCore,
  glassCoreColor,
  glassCoreHit,
} from "../../glass/glass-core";
import {
  GLASS_BLUR,
  GLASS_CLEAR,
  GLASS_CORE_RAYS,
  GLASS_FIELD,
  GLASS_FIXED_SEEDS,
  GLASS_FIXED_CORE,
  GLASS_FIXED_LABELS,
  GLASS_FIXED_ORBIT,
  GLASS_ORBIT_TRACK,
  GLASS_NEAREST,
  GLASS_SHADOW,
  GLASS_TEXTURE,
  packGlassParams,
  type GlassFrame,
} from "../../glass/glass-gpu";
import {
  GLASS_LIGHT,
  glassAdvance,
  glassCameraRay,
  glassCrossing,
  glassFogged,
  glassInterval,
  glassLighting,
  glassNormal,
  glassPlace,
  glassRear,
  glassShadow,
  glassSplit,
  glassUnit,
  traceGlass,
  type GlassTrace,
} from "../../glass/glass-optics";
import type { GlassColorSource, GlassLook } from "../../look/glass-settings";
import type { Preset } from "../../examples/presets-catalog";
import { mulberry32 } from "../../shape/rng";
import type { Vec3, Vec4 } from "../../shape/vec";
import {
  GlassCompute,
  fillGlassFormula,
  glassFormulaBindings,
  glassColorBuffer,
  glassGridGroups,
  type GlassPicture,
  type GlassResult,
} from "../../glass/glass-compute";
import type { GlassDevice } from "../../glass/glass-device";
import { unpackHalves } from "./page";

/** Measured before it was set: see docs/rounded-glass.md's Scene color. */
const SOURCE_COLOR_RATIO = 1.25;
const RAYS = 64;
/** Two bends per ray at three vec4 each, then the light at one floor spot. */
const ANSWER = 7;

/** Limits per stage. Each is at least three times the worst error seen on an
 * RX 7900 XTX and on SwiftShader; the figures are in docs/rounded-glass.md. */
const LIMIT = {
  /** Cost steps between the f32 and f64 offers. */
  offer: 1,
  /** Colors, and distances in cells: four rounds of half-float rounding. */
  volume: 0.02,
  /** Cells along the ray. */
  hit: 0.06,
  /** Unit vectors, for nine rays in ten. A card filters textures with 8-bit
   * weights, and a bend near the critical angle magnifies that. */
  direction: 0.02,
  directionWorst: 0.4,
  fresnel: 0.03,
  light: 0.03,
  /** Cells between the places of a click, and clicks that graze the outline
   * and go past it in one of the two. */
  place: 0.06,
  placeEdge: 1,
  /** Cells between two skins grown from unrelated points. */
  chainMiddle: 0.08,
  chainWorst: 0.6,
  /** Display units of 255: the whole picture, then its worst 4x4 block. */
  pictureMean: 0.9,
  pictureBlock: 18,
  /** Outdoors a light 10 degrees off is 9 to 11, and a right one 4 to 5. */
  outdoorsBlock: 8,
  /** Ramp table entries between the f32 and f64 labels of one point. */
  rampLabel: 1,
  /** Near the skin, the GPU's colors against the reference's, over the
   * reference against itself from a second seed. Two unrelated clouds
   * differ in color by the source's own grain, which is ten times larger
   * for orbit rings than for a ramp, so the bar is that grain. */
  sourceColor: SOURCE_COLOR_RATIO,
  /** The part of a formula's seeds that a shape trap colors otherwise than
   * the reference. A 4D site inside the object also has a cost, so its
   * chaotic orbit counts. A trap that is off by a little gives at least 0.05
   * and 0.24. */
  trapColor: 0.01,
  trapColor4: 0.15,
} as const;

function within(value: number, limit: number, stage: string): number {
  if (!(value <= limit))
    throw new Error(
      `Glass agreement failed at ${stage}: ${String(value)} exceeds ${String(limit)}`,
    );
  return value;
}

/** Rays from a ring of directions, aimed off the middle so that they enter
 * at a spread of angles. The seed is fixed: each run checks the same rays. */
function fixedRays(grid: GlassGrid): { o: Vec3; r: Vec3; floor: Vec3 }[] {
  const rng = mulberry32(7);
  const point = (size: number): Vec3 =>
    glassAdvance(
      grid.center,
      glassUnit([rng() - 0.5, rng() - 0.5, rng() - 0.5]),
      size,
    );
  return Array.from({ length: RAYS }, () => {
    const o = point(2.2 * grid.radius);
    const aim = point(0.45 * grid.radius * rng());
    return {
      o,
      r: glassUnit(glassAdvance(aim, o, -1)),
      floor: glassAdvance(
        point(0.8 * grid.radius * rng()),
        GLASS_LIGHT,
        -2.5 * grid.radius,
      ),
    };
  });
}

const PROBE =
  GLASS_SHADOW +
  /* wgsl */ `
struct FixedRay { o: vec4f, r: vec4f, floor: vec4f }
@group(0) @binding(4) var<storage, read> rays: array<FixedRay>;
@group(0) @binding(5) var<storage, read_write> answers: array<vec4f>;
@compute @workgroup_size(1) fn measure(@builtin(global_invocation_id) id: vec3u) {
  var o = rays[id.x].o.xyz;
  var r = rays[id.x].r.xyz;
  let base = id.x * ${String(ANSWER)}u;
  for (var i = 0u; i < ${String(ANSWER)}u; i++) { answers[base + i] = vec4f(-1.0); }
  var ins = false;
  for (var k = 0u; k < 2u; k++) {
    let b = ballHit(o, r);
    let travel = select(max(b.x, 0.0), 0.0, ins);
    o += r * travel;
    let t = crossing(o, r, ins, b.y - travel);
    if (t < 0.0) { break; }
    let p = o + r * t;
    let n = normalAt(p);
    let ei = select(1.0, IOR, ins);
    let et = select(IOR, 1.0, ins);
    let f = dielectricFresnel(min(1.0, abs(dot(n, r))), ei, et);
    answers[base + 3u*k] = vec4f(n, t);
    answers[base + 3u*k + 1u] = vec4f(normalize(reflect(r, n)), f);
    if (f >= 1.0) { break; }
    let next = dielectricRefract(r.x, r.y, r.z, n.x, n.y, n.z, ei, et).xyz;
    answers[base + 3u*k + 2u] = vec4f(next, 0.0);
    o = p - n * select(0.02, -0.02, ins) * P0.h;
    r = next;
    ins = !ins;
  }
  answers[base + 6u] = vec4f(visibility(rays[id.x].floor.xyz), 1.0);
}`;

/** The same fixed points and rays on both sides. 4D enters the shared grid
 * only as each point's distance from the slice, so a few points carry one. */
async function fixedStages(gpu: GlassDevice, frame: GlassFrame) {
  const n = 48,
    count = n ** 3;
  const grid = glassGrid(
    { center: [0, 0, 0, 0], radius: 1, extent: 1 },
    null,
    { thickness: 18 },
    n,
  );
  const groups = glassGridGroups(n);
  const palette: Vec3[] = [
    [0.3, 0.8, 0.1],
    [0.5, 0.4, 0.9],
    [0.9, 0.5, 0.2],
  ];
  const uniform = gpu.upload(
    "fixed params",
    packGlassParams(grid, frame, 16),
    true,
  );
  const a = gpu.buffer("fixed A", count * 8),
    b = gpu.buffer("fixed B", count * 8);

  const rng = mulberry32(3);
  const points = new Float32Array(256 * 8);
  const labels = new Uint32Array(points.buffer);
  const cpu = new Uint32Array(count).fill(GLASS_EMPTY);
  for (let i = 0; i < 256; i++) {
    const at = i * 8;
    // The last four lie outside the ball and must leave no glass.
    const size = i < 252 ? 0.75 * Math.cbrt(rng()) : 1.1;
    const p = glassAdvance(
      [0, 0, 0],
      glassUnit([rng() - 0.5, rng() - 0.5, rng() - 0.5]),
      size,
    );
    points.set([...p, i % 5 ? 0 : 0.04 * rng()], at);
    labels[at + 4] = i % 3;
    depositGlass(
      grid,
      cpu,
      points[at],
      points[at + 1],
      points[at + 2],
      points[at + 3],
      i % 3,
    );
  }
  const clear = await gpu.pipeline("clear", () => GLASS_CLEAR);
  gpu.dispatch(gpu.bind(clear, { 0: uniform, 1: a }), groups);
  const seed = await gpu.pipeline("fixed seeds", () => GLASS_FIXED_SEEDS);
  gpu.dispatch(
    gpu.bind(seed, { 0: uniform, 1: gpu.upload("fixed points", points), 2: a }),
    [4],
  );
  const seeds = new Uint32Array(await gpu.read(a, count * 4));
  let offers = 0,
    offerSteps = 0;
  for (let i = 0; i < count; i++) {
    if (cpu[i] === GLASS_EMPTY && seeds[i] === GLASS_EMPTY) continue;
    offers++;
    const steps = Math.abs(
      (cpu[i] >>> GLASS_LABEL_BITS) - (seeds[i] >>> GLASS_LABEL_BITS),
    );
    offerSteps = Math.max(offerSteps, steps);
    if ((cpu[i] & GLASS_LABEL_MASK) !== (seeds[i] & GLASS_LABEL_MASK))
      throw new Error(`Glass agreement failed at label of cell ${String(i)}`);
  }
  within(offerSteps, LIMIT.offer, "offers");
  if (offers < 500) throw new Error("Glass agreement saw too few offers");

  let nearest = seeds;
  for (let k = 0; k < 3; k++) {
    const pass = await gpu.pipeline(
      "nearest" + String(k),
      () => GLASS_NEAREST,
      {
        AX: k,
      },
    );
    gpu.dispatch(
      gpu.bind(pass, { 0: uniform, 1: k % 2 ? b : a, 2: k % 2 ? a : b }),
      groups,
    );
    nearest = glassNearest(grid, nearest, k) as Uint32Array<ArrayBuffer>;
    const actual = new Uint32Array(await gpu.read(k % 2 ? a : b, count * 4));
    const wrong = actual.findIndex((x, i) => x !== nearest[i]);
    if (wrong >= 0)
      throw new Error(
        `Glass agreement failed at nearest pass ${String(k)}, cell ${String(wrong)}`,
      );
  }

  const field = await gpu.pipeline("field", () => GLASS_FIELD);
  gpu.dispatch(
    gpu.bind(field, {
      0: uniform,
      1: b,
      2: a,
      3: gpu.upload("fixed colors", glassColorBuffer(palette)),
    }),
    groups,
  );
  for (let k = 0; k < 3; k++) {
    const pass = await gpu.pipeline("blur" + String(k), () => GLASS_BLUR, {
      AX: k,
    });
    gpu.dispatch(
      gpu.bind(pass, { 0: uniform, 1: k % 2 ? b : a, 2: k % 2 ? a : b }),
      groups,
    );
  }
  const actual = unpackHalves(await gpu.read(b, count * 8));
  const expected = glassVolume(grid, seeds, palette).volume;
  let volume = 0;
  for (let i = 0; i < actual.length; i++)
    volume = Math.max(
      volume,
      Math.abs(actual[i] - expected[i]) *
        (i % 4 === 3 ? grid.radius / grid.h : 1),
    );
  within(volume, LIMIT.volume, "distance and blur");

  const texture = gpu.texture("fixed texture", n, true);
  const copy = await gpu.pipeline("volume", () => GLASS_TEXTURE);
  gpu.dispatch(gpu.bind(copy, { 0: uniform, 1: b, 2: texture }), groups);
  const rays = fixedRays(grid);
  const probe = await gpu.pipeline("fixed rays", () => PROBE, {}, "measure");
  const answers = gpu.buffer("answers", RAYS * ANSWER * 16);
  gpu.dispatch(
    gpu.bind(probe, {
      0: uniform,
      1: texture,
      2: gpu.device.createSampler({ magFilter: "linear", minFilter: "linear" }),
      4: gpu.upload(
        "fixed rays",
        Float32Array.from(
          rays.flatMap(({ o, r, floor }) => [...o, 0, ...r, 0, ...floor, 0]),
        ),
      ),
      5: answers,
    }),
    [RAYS],
  );
  const got = new Float32Array(await gpu.read(answers, RAYS * ANSWER * 16));
  const worst = { hit: 0, fresnel: 0, light: 0 };
  const directions: number[] = [];
  let bends = 0,
    shaded = 0;
  rays.forEach((ray, index) => {
    const answer = (i: number) =>
      Array.from(got.subarray((index * ANSWER + i) * 4).subarray(0, 4));
    const apart = (i: number, v: Vec3) =>
      Math.max(...v.map((x, k) => Math.abs(x - answer(i)[k])));
    let { o, r } = ray,
      inside = false;
    for (let k = 0; k < 2; k++) {
      const [start, end] = glassInterval(grid, o, r);
      const travel = inside ? 0 : Math.max(0, start);
      o = glassAdvance(o, r, travel);
      const t = glassCrossing(grid, expected, o, r, inside, end - travel);
      if (t < 0 !== answer(3 * k)[3] < 0)
        throw new Error(
          `Glass agreement failed at ray ${String(index)}: only one side hits`,
        );
      if (t < 0) break;
      bends++;
      const p = glassAdvance(o, r, t),
        normal = glassNormal(grid, expected, p),
        split = glassSplit(r, normal, inside);
      worst.hit = Math.max(worst.hit, Math.abs(t - answer(3 * k)[3]) / grid.h);
      worst.fresnel = Math.max(
        worst.fresnel,
        Math.abs(split.reflectance - answer(3 * k + 1)[3]),
      );
      directions.push(apart(3 * k, normal), apart(3 * k + 1, split.reflected));
      if (split.reflectance >= 1) break;
      directions.push(apart(3 * k + 2, split.transmitted));
      o = glassAdvance(p, normal, (inside ? 0.02 : -0.02) * grid.h);
      r = split.transmitted;
      inside = !inside;
    }
    const light = glassShadow(grid, expected, ray.floor, frame.tint);
    if (light[0] < 1) shaded++;
    worst.light = Math.max(worst.light, apart(6, light));
  });
  if (bends < RAYS || shaded < RAYS / 2)
    throw new Error(
      `Glass agreement is empty: ${String(bends)} bends, ${String(shaded)} shaded spots`,
    );
  for (const key of ["hit", "fresnel", "light"] as const)
    within(worst[key], LIMIT[key], key);
  directions.sort((x, y) => x - y);
  const direction = within(
    directions[Math.floor(directions.length * 0.9)],
    LIMIT.direction,
    "direction",
  );
  const directionWorst = within(
    directions[directions.length - 1],
    LIMIT.directionWorst,
    "direction, worst ray",
  );
  return {
    offers,
    offerSteps,
    volume,
    bends,
    shaded,
    ...worst,
    direction,
    directionWorst,
  };
}

/** The app's generator against independently seeded CPU points or the
 * projected formula lattice. Compare the skin to a fraction of a cell. */
/** The place that a click finds, all over the picture and more often in its
 * middle, where the glass is. */
async function clickedPlaces(
  engine: GlassCompute,
  picture: GlassPicture,
  optics: Omit<GlassTrace, "rear">,
) {
  const { width, height, camera, room } = picture.frame;
  const places: number[] = [];
  const on = { glass: 0, floor: 0, sky: 0, edge: 0 };
  const [, floor] = glassAdvance(room.center, [0, -1.02, 0], room.radius);
  const middle = (q: number, size: number) => Math.abs(q / size - 0.5) < 0.25;
  for (let y = 0; y < height; y += 2)
    for (let x = 0; x < width; x += 2) {
      if (!(middle(x, width) && middle(y, height)) && (x % 4 || y % 4))
        continue;
      const { o, r } = glassCameraRay(
        camera,
        [((x + 0.5) / width) * 2 - 1, ((y + 0.5) / height) * 2 - 1],
        width / height,
        [0, 0],
      );
      const rear = (): Vec3 => [0, 0, 0];
      const reference = glassPlace({ ...optics, rear }, room, o, r);
      const found = await engine.placeAt(picture, [x, y]);
      if (reference && found) {
        const off = glassAdvance(found, reference, -1);
        places.push(Math.hypot(...off) / optics.grid.h);
        on[Math.abs(reference[1] - floor) < 1e-9 ? "floor" : "glass"]++;
      } else on[reference || found ? "edge" : "sky"]++;
    }
  if (on.glass < 5 || on.floor < 5 || on.sky < 5)
    throw new Error(`Glass places are one-sided: ${JSON.stringify(on)}`);
  return {
    ...on,
    edge: within(on.edge, LIMIT.placeEdge, "places at an edge"),
    worst: within(Math.max(...places), LIMIT.place, "place"),
  };
}

async function wholeChain(
  engine: GlassCompute,
  picture: GlassPicture,
  pictureBlock: number = LIMIT.pictureBlock,
) {
  const { system, ball, pose, settings, quality, formula } = picture;
  const result = await engine.render(picture, { samples: 64 });
  const cells = quality.size ** 3;
  const packed = await engine.gpu.job(() =>
    engine.gpu.read(engine.gpu.buffer("grid B", cells * 8), cells * 8),
  );
  const ours = unpackHalves(packed);
  const grid = glassGrid(ball, pose, settings, quality.size);
  const core =
    settings.look === "sealed"
      ? glassCore(grid, quality.coreSize!, grid.center, 1)
      : undefined;
  const inclusion =
    core &&
    (await engine.gpu.job(async () => ({
      cells: new Uint32Array(
        await engine.gpu.read(
          engine.gpu.buffer("core", core.words * 4),
          core.words * 4,
        ),
      ),
      raw: unpackHalves(await engine.gpu.readVolume("raw", grid.size)),
    })));
  let coreRays = 0;
  const { pointColor } = picture;
  const reference = (seed: number) =>
    glassVolume(
      grid,
      formula
        ? glassFormulaSeeds(grid, formula.oracle(pose))
        : glassSeeds(
            grid,
            glassCloud(
              system,
              quality.points,
              seed,
              !!pointColor && "steps" in pointColor.source,
            ),
            pose,
            pointColor?.source,
          ),
      formula?.palette ?? pointColor?.palette ?? glassPalette(system),
    ).volume;
  const theirs = reference(99);
  const gaps: number[] = [];
  const unit = grid.radius / grid.h;
  const nearSkin = (i: number) => Math.abs(theirs[i]) * unit < 1;
  const colorGap = (a: Float32Array) => {
    let sum = 0;
    let cells = 0;
    for (let i = 3; i < a.length; i += 4)
      if (nearSkin(i)) {
        cells++;
        for (let k = 1; k <= 3; k++)
          sum += Math.abs(a[i - k] - theirs[i - k]) / 3;
      }
    return sum / cells;
  };
  for (let i = 3; i < ours.length; i += 4)
    if (nearSkin(i)) gaps.push(Math.abs(ours[i] - theirs[i]) * unit);
  if (gaps.length < 200)
    throw new Error("Glass agreement found almost no skin");
  // Two skins grown from unrelated points must agree in color as well as in
  // shape, as closely as the reference agrees with itself from another seed.
  let sourceColor: { gpu: number; reference: number; ratio: number } | null =
    null;
  if (pointColor) {
    const gpu = colorGap(ours);
    const floor = colorGap(reference(7));
    sourceColor = {
      gpu,
      reference: floor,
      ratio: within(gpu / floor, LIMIT.sourceColor, "color near skin"),
    };
  }
  gaps.sort((x, y) => x - y);

  // The picture stage starts from the GPU's own skin: it judges the light.
  const { frame } = picture;
  const { width, height, camera, room } = frame;
  const background = {
    stops: room.background,
    shape: { kind: room.shape, scale: backgroundRadialScale(width, height) },
    image: frame.backgroundImage,
  };
  const pixelAngle = (2 * camera.tanHalfFov) / height;
  const random = mulberry32(5);
  const optics = {
    grid,
    volume: ours,
    tint: frame.tint,
    secondaryFootprint: glassNormalFootprint(formula?.family, settings.look),
    random,
    core:
      core && inclusion
        ? (o: Vec3, r: Vec3, limit: number) => {
            const hit = glassCoreHit(
              grid,
              core,
              inclusion.cells,
              inclusion.raw,
              o,
              r,
              limit,
            );
            if (!hit) return null;
            coreRays++;
            return {
              t: hit.t,
              color: glassCoreColor(
                grid,
                inclusion.raw,
                glassAdvance(o, r, hit.t),
                hit.normal,
                room,
              ),
            };
          }
        : undefined,
  };
  const blocks = new Map<number, number>();
  let mean = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const v = 1 - (y + 0.5) / height;
      const sky = sampleTraceBackground(background, (x + 0.5) / width, v);
      let sum: Vec3 = [0, 0, 0];
      const samples = 64;
      for (let s = 0; s < samples; s++) {
        const ndc = (q: number, size: number) =>
          ((q + random()) / size) * 2 - 1;
        const across = ndc(x, width);
        const down = ndc(y, height);
        const out = Math.sqrt(random());
        const turn = 2 * Math.PI * random();
        const ray = glassCameraRay(camera, [across, down], width / height, [
          out * Math.cos(turn),
          out * Math.sin(turn),
        ]);
        let met = -1;
        const light = traceGlass(
          {
            ...optics,
            rear: (o, r) =>
              glassRear(
                room,
                o,
                r,
                sky,
                (p) =>
                  glassShadow(
                    grid,
                    ours,
                    p,
                    frame.tint,
                    glassLighting(room).direction,
                  ),
                pixelAngle,
              ),
            met: (depth) => {
              met = depth;
            },
          },
          ray.o,
          ray.r,
        ).map((c) => Math.min(c, 4)) as Vec3;
        sum = glassAdvance(
          sum,
          met < 0 ? light : glassFogged(room, light, met, sky),
          1 / samples,
        );
      }
      for (let k = 0; k < 3; k++) {
        const error =
          255 * Math.min(1, sum[k]) ** (1 / 2.2) -
          result.pixels[(y * width + x) * 4 + k];
        mean += error / (width * height * 3);
        const block = ((y >> 2) * (width >> 2) + (x >> 2)) * 3 + k;
        blocks.set(block, (blocks.get(block) ?? 0) + error / 16);
      }
    }
  if (core && coreRays < 64)
    throw new Error("Sealed reference saw too few core hits");

  return {
    cells: gaps.length,
    coreRays,
    // A color source leaves the shape as it is.
    places: pointColor ? null : await clickedPlaces(engine, picture, optics),
    sourceColor,
    chainMiddle: within(
      gaps[gaps.length >> 1],
      LIMIT.chainMiddle,
      "whole chain",
    ),
    chainWorst: within(
      gaps[gaps.length - 1],
      LIMIT.chainWorst,
      "whole chain, worst cell",
    ),
    pictureMean: within(Math.abs(mean), LIMIT.pictureMean, "picture"),
    pictureBlock: within(
      Math.max(...Array.from(blocks.values(), Math.abs)),
      pictureBlock,
      "picture, worst block",
    ),
  };
}

/** The point labels under each ramp, on fixed intrinsic points: map
 * indices without a ramp, then Height, Radius from the origin as in 3D, and
 * Radius from an off-origin 4D centre. */
async function fixedLabels(gpu: GlassDevice, frame: GlassFrame) {
  const grid = glassGrid(
    { center: [0, 0, 0, 0], radius: 1, extent: 1 },
    null,
    {},
    16,
  );
  const count = 1024;
  const rng = mulberry32(11);
  const points = new Float32Array(count * 8);
  const maps = new Uint32Array(points.buffer);
  for (let i = 0; i < count; i++) {
    // Every fourth point keeps w at zero, as a 3D cloud does.
    const w = i % 4 ? 4 * rng() - 2 : 0;
    points.set([4 * rng() - 2, 4 * rng() - 2, 4 * rng() - 2, w], i * 8);
    maps[i * 8 + 4] = i % 7;
  }
  const ramps: (GlassRamp | null)[] = [
    null,
    { mode: "height", center: [0, 0, 0, 0], lo: -1.5, scale: 1 / 3 },
    { mode: "radius", center: [0, 0, 0, 0], lo: 0.2, scale: 1 / 2.5 },
    { mode: "radius", center: [0.3, -0.2, 0.1, 0.4], lo: 0.1, scale: 1 / 2.8 },
  ];
  const pipeline = await gpu.pipeline("fixed labels", () => GLASS_FIXED_LABELS);
  const input = gpu.upload("label points", points);
  const output = gpu.buffer("labels", count * 4);
  let worst = 0;
  let off = 0;
  const seen = new Set<number>();
  for (const ramp of ramps) {
    const uniform = gpu.upload(
      "label params",
      packGlassParams(grid, frame, 16, undefined, ramp),
      true,
    );
    gpu.dispatch(gpu.bind(pipeline, { 0: uniform, 1: input, 2: output }), [
      count / 64,
    ]);
    const labels = new Uint32Array(await gpu.read(output, count * 4));
    for (let i = 0; i < count; i++) {
      const p = points.subarray(i * 8, i * 8 + 4);
      const cpu = ramp
        ? glassRampLabel(ramp, p[0], p[1], p[2], p[3])
        : maps[i * 8 + 4];
      const difference = Math.abs(cpu - labels[i]);
      if (!ramp && difference)
        throw new Error(`Glass map label ${String(i)} changed`);
      if (difference) off++;
      worst = Math.max(worst, difference);
      if (ramp) seen.add(cpu);
    }
  }
  // The points must reach both ends of the tables and most of the middle.
  if (!seen.has(0) || !seen.has(255) || seen.size < 200)
    throw new Error("Glass ramp labels covered too little of the table");
  return {
    points: count * ramps.length,
    off,
    worst: within(worst, LIMIT.rampLabel, "ramp labels"),
  };
}

/** Orbit labels along fixed tracks: each track is a run of orbit points and
 * maps, and every step after the window fills must label as
 * glassOrbitCoordinates does. Three sources, two window lengths, two Color
 * speeds, and tracks in 3D (w = 0) and 4D. */
async function fixedOrbit(gpu: GlassDevice, frame: GlassFrame) {
  const grid = glassGrid(
    { center: [0, 0, 0, 0], radius: 1, extent: 1 },
    null,
    {},
    16,
  );
  const tracks = 64;
  const count = tracks * GLASS_ORBIT_TRACK;
  const rng = mulberry32(17);
  const positions = new Float32Array(count * 4);
  const maps = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const fourD = Math.floor(i / GLASS_ORBIT_TRACK) % 2 === 1;
    positions.set(
      [4 * rng() - 2, 4 * rng() - 2, 4 * rng() - 2, fourD ? 4 * rng() - 2 : 0],
      i * 4,
    );
    maps[i] = Math.floor(rng() * 5);
  }
  const values = [0, 0.25, 0.6, 0.9, 1];
  // Step s starts from point s - 1 of its own track; the first step of a
  // track starts from its own point, which no compared label reaches.
  const steps = new Float32Array(count * 8);
  for (let i = 0; i < count; i++) {
    const from = i % GLASS_ORBIT_TRACK ? i - 1 : i;
    steps.set(positions.subarray(from * 4, from * 4 + 4), i * 8);
    steps[i * 8 + 4] = values[maps[i]];
  }
  const pipeline = await gpu.pipeline("fixed orbit", () => GLASS_FIXED_ORBIT);
  const input = gpu.upload("orbit steps", steps);
  const output = gpu.buffer("orbit labels", count * 4);
  let worst = 0;
  let compared = 0;
  const seen = new Set<number>();
  for (const mode of ["palette", "rings", "sheets"] as const)
    for (const [windowSteps, decay] of [
      [9, 0.5],
      [GLASS_ORBIT_STEPS_MAX, 1],
    ]) {
      const orbit: GlassOrbit = {
        mode,
        center: [0.3, -0.2, 0.1, 0.4],
        scale: 1 / 2.2,
        decay,
        steps: windowSteps,
        values,
      };
      const uniform = gpu.upload(
        "orbit params",
        packGlassParams(grid, frame, 16, undefined, orbit),
        true,
      );
      gpu.dispatch(
        gpu.bind(pipeline, { 0: uniform, 1: input, 2: output }),
        [1],
      );
      const labels = new Uint32Array(await gpu.read(output, count * 4));
      for (let t = 0; t < tracks; t++) {
        const at = t * GLASS_ORBIT_TRACK;
        const cpu = glassOrbitCoordinates(
          orbit,
          positions.subarray(at * 4, (at + GLASS_ORBIT_TRACK) * 4),
          4,
          maps.subarray(at, at + GLASS_ORBIT_TRACK),
        );
        for (let k = windowSteps; k < GLASS_ORBIT_TRACK; k++) {
          const label = glassTableLabel(cpu[k]);
          worst = Math.max(worst, Math.abs(label - labels[at + k]));
          seen.add(label);
          compared++;
        }
      }
    }
  if (seen.size < 100)
    throw new Error("Glass orbit labels covered too little of the table");
  return {
    labels: compared,
    worst: within(worst, LIMIT.rampLabel, "orbit labels"),
  };
}

/** A slice through the same list of weighted points, with rays both inside
 * and outside the focused volume. Raw colors are supplied independently. */
async function fixedCore(gpu: GlassDevice, frame: GlassFrame) {
  const size = 32;
  const grid = glassGrid(
    { center: [0, 0, 0, 0], radius: 1, extent: 1 },
    null,
    { look: "sealed" },
    size,
  );
  const core = glassCore(grid, 64, [0.35, 0, 0], 5);
  const points: Vec4[] = [];
  for (let x = -24; x <= 24; x++)
    for (let y = -8; y <= 8; y++)
      points.push([x * 0.035, y * 0.034, 0, (((x + y) % 4) * core.eps) / 3]);
  // This point is inside the focus AABB but beyond the admitted 4D distance.
  points.push([0.96, 0.24, 0.24, 0]);
  const expected = new Uint32Array(core.words);
  for (const point of points) depositCore(grid, core, expected, point);
  const uniform = gpu.upload(
    "core params",
    packGlassParams(grid, frame, 16, core),
    true,
  );
  const cells = gpu.buffer("fixed core", core.words * 4);
  gpu.clear(cells);
  const offer = await gpu.pipeline("fixed core offers", () => GLASS_FIXED_CORE);
  gpu.dispatch(
    gpu.bind(offer, {
      0: uniform,
      1: gpu.upload("core points", Float32Array.from(points.flat())),
      10: cells,
    }),
    [Math.ceil(points.length / 64)],
  );
  const actual = new Uint32Array(await gpu.read(cells, core.words * 4));
  let coverage = 0,
    rounded = 0,
    words = 0;
  for (let i = 0; i < actual.length; i++) {
    if (expected[i] !== 0) words++;
    if (actual[i] === expected[i]) continue;
    for (let shift = 0; shift < 32; shift += 4) {
      const gap = Math.abs(
        ((actual[i] >>> shift) & 15) - ((expected[i] >>> shift) & 15),
      );
      coverage = Math.max(coverage, gap);
      if (gap) rounded++;
    }
  }
  within(coverage, 1, "Sealed coverage quantization");
  within(rounded, words * 0.025, "Sealed coverage rounding frequency");

  const raw = new Float32Array(size ** 3 * 4);
  const encoded = new Uint16Array(raw.length);
  // Colors and alpha exactly representable in half precision.
  for (let i = 0; i < raw.length; i += 4) {
    raw.set([0.25, 0.5, 0.75, 0], i);
    encoded.set([0x3400, 0x3800, 0x3a00, 0], i);
  }
  const texture = gpu.texture("core oracle raw", size, true);
  const copy = await gpu.pipeline("volume", () => GLASS_TEXTURE);
  gpu.dispatch(
    gpu.bind(copy, {
      0: uniform,
      1: gpu.upload("core oracle field", encoded.buffer),
      2: texture,
    }),
    glassGridGroups(size),
  );
  const rays = Array.from({ length: 41 }, (_, i): Vec3 => [
    (i - 20) / 22,
    0.006,
    -0.5,
  ]);
  const direction: Vec3 = [0, 0, 1];
  const answers = gpu.buffer("core ray answers", rays.length * 16);
  const trace = await gpu.pipeline("fixed core rays", () => GLASS_CORE_RAYS);
  gpu.dispatch(
    gpu.bind(trace, {
      0: uniform,
      2: gpu.device.createSampler({ magFilter: "linear", minFilter: "linear" }),
      3: gpu.upload(
        "core rays",
        Float32Array.from(
          rays.flatMap((o, i) => [...o, i % 4 ? 1 : 0.3, ...direction, 0]),
        ),
      ),
      4: answers,
      6: texture,
      7: cells,
    }),
    [rays.length],
  );
  const hits = new Float32Array(await gpu.read(answers, rays.length * 16));
  let hit = 0,
    color = 0,
    count = 0;
  rays.forEach((o, i) => {
    const ref = glassCoreHit(
      grid,
      core,
      expected,
      raw,
      o,
      direction,
      i % 4 ? 1 : 0.3,
    );
    const t = hits[4 * i + 3];
    if (!!ref !== t >= 0)
      throw new Error(`Sealed ray ${String(i)} hit on only one device`);
    if (!ref) return;
    count++;
    hit = Math.max(hit, Math.abs(t - ref.t) / core.h);
    const rgb = glassCoreColor(
      grid,
      raw,
      glassAdvance(o, direction, ref.t),
      ref.normal,
      frame.room,
    );
    color = Math.max(
      color,
      ...rgb.map((v, k) => Math.abs(v - hits[4 * i + k])),
    );
  });
  if (count < 15 || count === rays.length)
    throw new Error("Sealed rays must exercise both hits and misses");
  return {
    words,
    rounded,
    hits: count,
    hit: within(hit, 0.06, "Sealed inclusion hit"),
    color: within(color, 0.025, "Sealed matte color"),
  };
}

async function bandSeams(engine: GlassCompute, picture: GlassPicture) {
  const whole = await engine.render(picture, { samples: 2 });
  const bands = new Uint8ClampedArray(whole.pixels.length);
  let count = 0;
  await engine.capture(
    picture,
    (band, y) => {
      bands.set(band.pixels, 4 * band.width * y);
      count++;
    },
    { samples: 2 },
    picture.frame.width * 8,
  );
  if (count < 2) throw new Error("Glass agreement rendered a single band");
  const wrong = bands.findIndex((x, i) => x !== whole.pixels[i]);
  if (wrong >= 0)
    throw new Error(
      `Glass agreement failed at a band seam, byte ${String(wrong)}`,
    );
  return count;
}

/** A finished picture is shown on its way, and with more samples it goes on
 * from the ones it has: the same picture as in one go. */
async function refinement(engine: GlassCompute, picture: GlassPicture) {
  const shown: number[] = [];
  const refined = ({ samples }: GlassResult) => {
    shown.push(samples);
  };
  const once = await engine.render(picture, { samples: 40, refined });
  await engine.render(picture, { samples: 16 });
  const more = await engine.render(picture, {
    samples: 40,
    resume: true,
    refined,
  });
  if (shown.join() !== "8,32,32")
    throw new Error(`Glass was shown at ${shown.join()} samples on its way`);
  if (more.pixels.some((x, i) => x !== once.pixels[i]))
    throw new Error("Glass changed when its samples went on");
  return shown;
}

async function checkFormulaSeeds(gpu: GlassDevice, picture: GlassPicture) {
  const { formula, ball, pose, settings, frame } = picture;
  if (!formula) throw new Error("Missing Glass formula fixture");
  const size = 32;
  const bytes = size ** 3 * Uint32Array.BYTES_PER_ELEMENT;
  const grid = glassGrid(ball, pose, settings, size);
  const oracle = formula.oracle(pose);
  const { trap } = oracle;
  const label = trap && ((p: Vec3) => glassTableLabel(trap(p)));
  const expected = glassFormulaSeeds(grid, oracle, label, false);
  const skipped = glassFormulaSeeds(grid, oracle, label);
  if (skipped.some((key, i) => key !== expected[i]))
    throw new Error(`${oracle.family}: block skipping lost a CPU seed`);

  const uniform = gpu.upload(
    "formula check params",
    packGlassParams(grid, frame, 16),
    true,
  );
  const buffer = gpu.buffer("formula check seeds", bytes);
  const { skin } = glassFormulaBindings(gpu, formula, pose);
  await fillGlassFormula(
    gpu,
    formula,
    uniform,
    buffer,
    skin,
    size,
    undefined,
    false,
  );
  const full = new Uint32Array(await gpu.read(buffer, bytes));
  await fillGlassFormula(gpu, formula, uniform, buffer, skin, size);
  const sampled = new Uint32Array(await gpu.read(buffer, bytes));
  if (sampled.some((key, i) => key !== full[i]))
    throw new Error(`${oracle.family}: block skipping lost a GPU seed`);

  let seeds = 0;
  let different = 0;
  let sum = 0;
  let labels = 0;
  let mislabeled = 0;
  for (let i = 0; i < full.length; i++) {
    const cpu = expected[i];
    const gpu = full[i];
    if (cpu === GLASS_EMPTY && gpu === GLASS_EMPTY) continue;
    seeds++;
    if ((cpu === GLASS_EMPTY) !== (gpu === GLASS_EMPTY)) different++;
    const limit = grid.reach ** 2 * grid.costScale;
    const cost = (word: number) =>
      word === GLASS_EMPTY ? limit : word >>> GLASS_LABEL_BITS;
    sum += Math.abs(cost(cpu) - cost(gpu)) / limit;
    // Inside the object an orbit goes on for as long as it is followed, and a
    // chain makes much of the last bit of a float on the way.
    if (!trap || cpu === GLASS_EMPTY || gpu === GLASS_EMPTY) continue;
    if (cost(cpu) === 0) continue;
    labels++;
    const off = (cpu & GLASS_LABEL_MASK) - (gpu & GLASS_LABEL_MASK);
    if (Math.abs(off) > 1) mislabeled++;
  }
  if (seeds === 0)
    throw new Error(`${oracle.family}: formula produced no seeds`);
  return {
    family: oracle.family,
    seeds,
    different,
    meanCost: within(sum / seeds, 0.0001, `${oracle.family} formula seed cost`),
    ...(trap && {
      mislabeled: within(
        mislabeled / labels,
        oracle.lattice ? LIMIT.trapColor4 : LIMIT.trapColor,
        `${oracle.family} trap color`,
      ),
    }),
  };
}

const CHAIN_SCENES: readonly Preset[] = [
  "menger",
  "swirl",
  "tesseract",
  "hopfBloom",
];

interface GlassComparisonScenes {
  readonly glassScene: (
    key: Preset,
    look: GlassLook,
    width: number,
    height: number,
    software: boolean,
  ) => GlassPicture;
  readonly glassColorScene: (
    key: Preset,
    source: Exclude<GlassColorSource, "transform">,
    width: number,
    height: number,
    software: boolean,
  ) => GlassPicture;
  readonly glassOutdoors: (picture: GlassPicture) => GlassPicture;
  readonly formulas: readonly (readonly [string, Preset])[];
  readonly forward: readonly (readonly [
    string,
    (width: number, height: number, software: boolean) => GlassPicture,
  ])[];
}

export async function checkGlass({
  glassScene,
  glassColorScene,
  glassOutdoors,
  formulas: formulaFixtures,
  forward,
}: GlassComparisonScenes) {
  const start = performance.now();
  const engine = await GlassCompute.create();
  try {
    const small = (key: Preset): GlassPicture => ({
      ...glassScene(key, "colored", 32, 24, true),
      quality: { size: 64, points: 524288, light: 96 },
    });
    const fixed = await engine.gpu.job(() =>
      fixedStages(engine.gpu, small("menger").frame),
    );
    const sealed = [];
    for (const { frame } of [small("menger"), glassOutdoors(small("menger"))])
      sealed.push(await engine.gpu.job(() => fixedCore(engine.gpu, frame)));
    const labels = await engine.gpu.job(() =>
      fixedLabels(engine.gpu, small("menger").frame),
    );
    const orbitLabels = await engine.gpu.job(() =>
      fixedOrbit(engine.gpu, small("menger").frame),
    );
    const chains = [];
    for (const key of CHAIN_SCENES) {
      const picture = small(key);
      chains.push({
        key,
        ...(await wholeChain(engine, picture)),
        bands: await bandSeams(engine, picture),
        shownAt: await refinement(engine, picture),
      });
    }
    for (const key of ["menger", "tesseract"] as const) {
      const picture = glassScene(key, "sealed", 32, 24, true);
      picture.quality = {
        ...small(key).quality,
        coreSize: 64,
        corePoints: 1048576,
      };
      chains.push({
        key: `${key} sealed`,
        ...(await wholeChain(engine, picture)),
        bands: await bandSeams(engine, picture),
      });
    }
    // The scene's own light, fog and lens. The kernel draws the displayed 3D
    // object, so the 4D row proves the same arithmetic on a slice.
    const outdoors: [string, GlassPicture][] = [
      ["menger outdoors", glassOutdoors(small("menger"))],
      [
        "tesseract sealed outdoors",
        glassOutdoors({
          ...glassScene("tesseract", "sealed", 32, 24, true),
          quality: {
            ...small("tesseract").quality,
            coreSize: 64,
            corePoints: 1048576,
          },
        }),
      ],
    ];
    for (const [key, picture] of outdoors)
      chains.push({
        key,
        ...(await wholeChain(engine, picture, LIMIT.outdoorsBlock)),
        bands: await bandSeams(engine, picture),
      });
    // Orbit sources over Surface's own window, then over a single step: a
    // long window hides which orbit point a step records (the nearest of
    // ten is rarely the one that moved), and one step makes it the color.
    for (const [key, mode, steps] of [
      ["swirl", "height", 0],
      ["tesseract", "radius", 0],
      ["menger", "rings", 0],
      ["tesseract", "palette", 0],
      ["menger", "rings", 1],
      ["tesseract", "rings", 1],
    ] as const) {
      const picture = {
        ...glassColorScene(key, mode, 32, 24, true),
        quality: small(key).quality,
      };
      const source = picture.pointColor!.source;
      if (steps && "steps" in source)
        picture.pointColor = {
          ...picture.pointColor!,
          source: { ...source, steps },
        };
      chains.push({
        key: `${key} ${mode}${steps ? ` ${String(steps)} step` : ""}`,
        ...(await wholeChain(engine, picture)),
        bands: await bandSeams(engine, picture),
      });
    }
    const formulas = [];
    // The usual fixture scans W. Exercise a nonzero cut scanned along X
    // and trace through the filtered secondary normal at capture seams.
    const brick = glassScene("mandelboxBrick", "clear", 32, 24, true);
    brick.quality = { ...brick.quality, size: 32, light: 96 };
    brick.pose = {
      rotor: [0.6, 0, 0, -0.8, 0, 1, 0, 0, 0, 0, 1, 0, 0.8, 0, 0, 0.6],
      slice: 0.2,
    };
    chains.push({
      key: "mandelboxBrick",
      ...(await wholeChain(engine, brick)),
      bands: await bandSeams(engine, brick),
    });
    for (const [family, key] of formulaFixtures) {
      const state = small(key);
      const measured = await engine.gpu.job(() =>
        checkFormulaSeeds(engine.gpu, state),
      );
      if (measured.family !== family)
        throw new Error(`${key} reached ${measured.family}`);
      formulas.push({ key, ...measured });
    }
    for (const [key, scene] of forward) {
      const picture = scene(32, 24, true);
      const measured = await engine.gpu.job(() =>
        checkFormulaSeeds(engine.gpu, picture),
      );
      formulas.push({ key, ...measured });
    }
    return {
      pass: true as const,
      software: engine.gpu.software,
      wallMs: performance.now() - start,
      fixed,
      sealed,
      labels,
      orbitLabels,
      chains,
      formulas,
    };
  } finally {
    engine.destroy();
  }
}
