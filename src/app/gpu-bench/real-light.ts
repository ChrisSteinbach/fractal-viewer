/**
 * Real light against its CPU reference (`fractal/real-light-reference.ts`),
 * part by part, so a failure names where it is: the grid, the copy's distances
 * and colors, the camera's hits, and the light on them. Then the light that is
 * kept in cells, on the same copy (`real-light-cells.ts`).
 *
 * The shape is a made-up one (`real-light-shape.ts`). That leaves out the
 * scenes' own distance searches, which `real-light-search.ts` checks, and makes
 * this part cheap enough for a software GPU. Limits and how they were measured:
 * docs/surface-real-light.md.
 */
import {
  realLightGloss,
  resolveRealLightRig,
  type RealLightRig,
} from "../../fractal/real-light";
import {
  REAL_LIGHT_BEHIND,
  REAL_LIGHT_TILE,
} from "../../fractal/real-light-gpu";
import {
  makeRealLightCopy,
  realLightFloorCoverage,
  realLightPass,
  realLightPathsOf,
  realLightSky,
  scanRealLight,
  type RealLightCopy,
  type RealLightScene,
  type RealLightSolid,
} from "../../fractal/real-light-reference";
import { DEFAULT_SURFACE_LIGHTING } from "../../fractal/surface-lighting";
import type { Vec3 } from "../../fractal/types";
import { RealLightCompute, type RealLightPicture } from "../real-light-compute";
import type { RealLightShape } from "../real-light-copy";
import { webgpuAdapterStatus } from "../render-backend";
import { checkRealLightCells, type CellsCase } from "./real-light-cells";
import { checkRealLightMist } from "./real-light-mist";
import { checkRealLightSearches } from "./real-light-search";
import {
  BLOCK,
  FLOOR_COLOR,
  HEIGHT,
  LIBRARY,
  normalOf,
  paramsOf,
  PIXEL_ANGLE,
  readBuffer,
  readLevel,
  REGION,
  shapeOf,
  SHINE,
  TOLERANCE,
  towardEye,
  unprojected,
  WIDTH,
  within,
  type Inside,
} from "./real-light-shape";

const PATHS = 16;
const PASSES = 2;
/** Every so many pixels the reference draws one as well. */
const STRIDE = 5;
/** Of up to so many tiles a scene that get some more paths in the second pass,
 * it also works out how many. */
const GRAINY_TILES = 3;

/** Limits per part. Each but `landed` is at least twice the worst seen on an RX
 * 7900 XTX and on SwiftShader; the figures are in docs/surface-real-light.md. */
const LIMIT = {
  /** World units, on a grid about 2 across. */
  grid: 1e-5,
  /** Cells whose distance is off by a twentieth of a cell. */
  cells: 1e-3,
  /** Less than one 8-bit step. */
  color: 2e-3,
  /** The floor's height in cells, and its color in linear light. */
  floor: 0.04,
  floorColor: 1e-3,
  /** World units along a camera ray, and the share of pixels that see
   * something else or further off than that: grazing rays. */
  hit: 0.02,
  apart: 0.02,
  /** The picture's mean light, as a share of it, and a pixel's. */
  mean: 6e-4,
  pixel: 1.2e-3,
  /** The paths of a grainy tile, as a share of them. */
  more: 0.03,
  /** Cells: their light, as a share of it, one by one and all together, how
   * much they see of the sun and the lamps, and how far apart their light is
   * gathered, in their sides. */
  lit: 0.05,
  bright: 0.015,
  shown: 2e-3,
  moved: 0.015,
  /** The share of them that only one side has inside the shape, and that hold
   * another number of light paths. */
  buried: 0.01,
  paths: 0.05,
  /** and that a picture needs but nobody asked for. */
  missing: 7e-3,
  /** The mean light of a picture read from them, and a pixel's. */
  litMean: 1.7e-3,
  litPixel: 3e-3,
  /** Where a moving view's camera rays land: how many cells from the surface,
   * and the share of pixels that miss it. */
  landed: 1,
  strayed: 0.02,
  /** And on average, where the copy's cells look too large to decide it, in
   * world units. */
  closely: 0.025,
  /** The places of a picture's mist that no cell of the air is there for, the
   * light of all the mist, and a pixel's, and the share of pixels that are off
   * by 2%. */
  unasked: 0.065,
  mist: 1.5e-3,
  mistPixel: 4e-3,
  mistEdge: 0.01,
  /** A search's distance, as a share of it. Through a swirl it is only as
   * good as the device's sine, which WebGPU lets be off by 2^-11. */
  search: 1e-4,
  swirl: 0.02,
} as const;

interface Case {
  name: string;
  rig: RealLightRig;
  /** The estimate's share of the true distance. */
  share: number;
  /** Searches that make up one distance. */
  pieces: number;
  eye: Vec3;
  cells: number;
}

const KIND = { open: 0, shape: 1, floor: 2 } as const;
interface Seen {
  kind: number;
  t: number;
}

/** The first thing a camera ray meets, by the exact shape alone. */
function firstSeen(solid: RealLightSolid, eye: Vec3, v: Vec3): Seen {
  const floor = v[1] > 0 ? (eye[1] + BLOCK[1]) / v[1] : Infinity;
  for (let t = 0; t < Math.min(floor, 20);) {
    const d = solid.distance(eye.map((e, a) => e - v[a] * t) as Vec3);
    if (d < TOLERANCE * t) return { kind: KIND.shape, t };
    t += d;
  }
  return floor < Infinity
    ? { kind: KIND.floor, t: floor }
    : { kind: KIND.open, t: 0 };
}

/** What the reference makes of a pixel in one pass, with colors kept in 8 bits
 * a channel as the GPU keeps them. */
function lightSeen(
  scene: RealLightScene,
  depth: (p: Vec3) => number,
  seen: Seen,
  eye: Vec3,
  v: Vec3,
  pixel: number,
  pass: Parameters<typeof realLightPass>[3],
): ReturnType<typeof realLightPass> {
  const { solid, floor, rig } = scene;
  if (seen.kind === KIND.open)
    return { light: realLightSky(rig, v.map((x) => -x) as Vec3), grain: 0 };
  const p = eye.map((e, a) => e - v[a] * seen.t) as Vec3;
  const kept = (c: number): number => (Math.round(c * 255) / 255) ** 2.2;
  if (seen.kind === KIND.floor) {
    const color = FLOOR_COLOR.map((c) => kept(c ** (1 / 2.2))) as Vec3;
    const coverage = realLightFloorCoverage(floor!, p);
    const { light, grain } = realLightPass(
      scene,
      {
        p,
        n: [0, 1, 0],
        v,
        material: { color, f0: [0, 0, 0], a: 1, metal: 0 },
        lift: 1e-3 * scene.radius,
      },
      pixel,
      pass,
    );
    return {
      light: light.map(
        (l, a) =>
          rig.horizon[a] * (1 - coverage) +
          (l + color[a] * floor!.glow) * coverage,
      ) as Vec3,
      grain,
    };
  }
  const look = solid.look(p);
  const color = [0, 1, 2].map((c) => Math.min(kept(look[c]), 0.9)) as Vec3;
  const metal = look[3];
  return realLightPass(
    scene,
    {
      p,
      n: normalOf(depth, p),
      v,
      material: {
        color,
        f0: color.map((c) => 0.04 * (1 - metal) + c * metal) as Vec3,
        a: realLightGloss(metal ? SHINE.metal : SHINE.matt, metal),
        metal,
      },
    },
    pixel,
    pass,
  );
}

async function checkCase(
  device: GPUDevice,
  shared: Pick<
    RealLightShape,
    "maps" | "blocks" | "shadeMaps" | "lut" | "sampler"
  >,
  test: Case,
): Promise<Record<string, number>> {
  const { eye, rig, cells } = test;
  const { solid, depth } = shapeOf(test.share, test.pieces);
  const params = paramsOf(eye, test.share, test.pieces);
  const shape: RealLightShape = {
    ...shared,
    code: LIBRARY,
    balloonLut: null,
    mesh: null,
    backdrop: null,
    params,
    copyParams: () => params,
    shade: new ArrayBuffer(16),
    radius: REGION,
    leaps: solid.leaps,
    pieces: test.pieces,
    key: test.name,
    kin: test.name,
    cells,
  };
  const picture: RealLightPicture = {
    width: WIDTH,
    height: HEIGHT,
    imageOffset: [0, 0],
    imageExtent: [WIDTH, HEIGHT],
    invProjView: unprojected(eye),
    eye,
    pixelAngle: PIXEL_ANGLE,
    rig,
    behind: REAL_LIGHT_BEHIND.sky,
    floor: {
      fadeStart: 6,
      fadeEnd: 9,
      center: [0, 0],
      glow: 0.1,
      key: "floor",
    },
    radius: REGION,
    views: 1,
    jitter: () => [0.5, 0.5],
    passesPerView: PASSES,
    paths: PATHS,
  };
  const engine = new RealLightCompute(device, { balloon: false, mesh: false });
  try {
    const frame = await engine.render(shape, picture, { alive: () => true });
    if (!frame) throw new Error("Real light drew no picture");
    const { copies, jobs } = engine as unknown as Inside;
    const at = (part: string): string => `${test.name}, ${part}`;

    const scan = scanRealLight(solid, [0, 0, 0], REGION, cells);
    if (!scan.grid) throw new Error("The reference found no shape");
    const made = copies.copy;
    if (!made) throw new Error("The GPU found no shape");
    const [first] = made.levels;
    const gridOff = Math.max(
      ...[0, 1, 2].map((a) => Math.abs(first.lo[a] - scan.grid!.lo[a])),
      ...[0, 1, 2].map((a) => Math.abs(first.dim[a] - scan.grid!.dim[a])),
      Math.abs(first.h - scan.grid.h),
    );
    within(gridOff, LIMIT.grid, at("the grid"));

    const levels: RealLightCopy[] = [];
    let cellsOff = 0;
    let colorOff = 0;
    for (const level of made.levels) {
      const mine = makeRealLightCopy(solid, scan, level, levels.at(-1));
      const theirs = await readLevel(device, copies, level);
      let off = 0;
      mine.distance.forEach((d, i) => {
        if (Math.abs(d - theirs.distance[i]) > 0.05) off++;
        else
          for (let c = 0; c < 4; c++)
            colorOff = Math.max(
              colorOff,
              Math.abs(mine.look[i * 4 + c] - theirs.look[i * 4 + c]),
            );
      });
      cellsOff = Math.max(cellsOff, off / mine.distance.length);
      levels.push(mine);
    }
    within(cellsOff, LIMIT.cells, at("the copy's distances"));
    within(colorOff, LIMIT.color, at("the copy's colors"));

    const { floorY, floorColor } = made;
    const floorOff = Math.abs((floorY ?? Infinity) + BLOCK[1]) / first.h;
    within(floorOff, LIMIT.floor, at("the floor's height"));
    const floorColorOff = Math.max(
      ...FLOOR_COLOR.map((c, a) => Math.abs(floorColor[a] - c)),
    );
    within(floorColorOff, LIMIT.floorColor, at("the floor's color"));

    const pixels = new Uint32Array(
      await readBuffer(device, WIDTH * HEIGHT * 16, (encoder, to) => {
        encoder.copyBufferToBuffer(
          jobs.buffers.get("pixels")!,
          0,
          to,
          0,
          WIDTH * HEIGHT * 16,
        );
      }),
    );
    const ts = new Float32Array(pixels.buffer);
    const across = Math.ceil(WIDTH / REAL_LIGHT_TILE);
    const tiles = across * Math.ceil(HEIGHT / REAL_LIGHT_TILE);
    const noise = new Uint32Array(
      await readBuffer(device, tiles * 8, (encoder, to) => {
        const from = jobs.buffers.get("noise")!;
        encoder.copyBufferToBuffer(from, 0, to, 0, tiles * 8);
      }),
    );
    // The paths each tile got in the second pass.
    const more = Array.from(
      { length: tiles },
      (_, i) => noise[i * 2 + 1] - PATHS,
    );
    const scene: RealLightScene = {
      levels,
      solid,
      rig,
      floor: { ...picture.floor!, y: -BLOCK[1], color: FLOOR_COLOR },
      radius: REGION,
    };
    const firstPass = { had: 0, straight: PATHS, paths: PATHS };
    const grainy = more.flatMap((paths, i) =>
      paths > PATHS * 1.2 && paths < PATHS * 3.6 ? [i] : [],
    );
    let moreOff = 0;
    const some = Math.min(grainy.length, GRAINY_TILES);
    for (let k = 0; k < some; k++) {
      const tile = grainy[Math.floor((k * grainy.length) / some)];
      let grain = 0;
      let count = 0;
      for (let j = 0; j < REAL_LIGHT_TILE ** 2; j++) {
        const x = (tile % across) * REAL_LIGHT_TILE + (j % REAL_LIGHT_TILE);
        const y =
          Math.floor(tile / across) * REAL_LIGHT_TILE +
          Math.floor(j / REAL_LIGHT_TILE);
        const i = y * WIDTH + x;
        const kind = pixels[i * 4 + 3] >>> 30;
        if (kind === KIND.open) continue;
        const seen = { kind, t: ts[i * 4] };
        const v = towardEye(eye, i);
        grain += lightSeen(scene, depth, seen, eye, v, i, firstPass).grain;
        count++;
      }
      const paths = realLightPathsOf(grain / count, {
        pass: 1,
        passes: PASSES,
        least: PATHS,
      });
      // The counts are rounded.
      moreOff = Math.max(moreOff, (Math.abs(more[tile] - paths) - 1) / paths);
    }
    let gpuSum = 0;
    let cpuSum = 0;
    let pixelOff = 0;
    let shapes = 0;
    let drawn = 0;
    let apart = 0;
    for (let i = 0; i < WIDTH * HEIGHT; i += STRIDE) {
      const v = towardEye(eye, i);
      const seen = firstSeen(solid, eye, v);
      const kind = pixels[i * 4 + 3] >>> 30;
      // Past its fade the floor is there no more, but still hides the sky.
      const gone =
        seen.kind === KIND.floor &&
        realLightFloorCoverage(
          scene.floor!,
          eye.map((e, a) => e - v[a] * seen.t) as Vec3,
        ) === 0;
      drawn++;
      if (
        kind !== (gone ? KIND.open : seen.kind) ||
        Math.abs(seen.t - ts[i * 4]) > LIMIT.hit
      ) {
        apart++;
        continue;
      }
      if (kind === KIND.shape) shapes++;
      // The light of the GPU's own point. The two marches stop up to a
      // hundredth of a unit apart on a leaping estimate, and light that sets
      // out from the surface itself would show that instead of its own faults.
      const t = kind === KIND.open ? seen.t : ts[i * 4];
      const tile =
        Math.floor(i / WIDTH / REAL_LIGHT_TILE) * across +
        Math.floor((i % WIDTH) / REAL_LIGHT_TILE);
      const [one, two] = [
        firstPass,
        { had: PATHS, straight: PATHS, paths: more[tile] },
      ].map(
        (pass) =>
          lightSeen(scene, depth, { kind: seen.kind, t }, eye, v, i, pass)
            .light,
      );
      let off = 0;
      for (let c = 0; c < 3; c++) {
        const mine = (one[c] + two[c]) / PASSES;
        cpuSum += mine;
        gpuSum += frame.light[i * 4 + c];
        off += Math.abs(mine - frame.light[i * 4 + c]);
      }
      pixelOff += off;
    }
    if (shapes < 50) throw new Error(`${test.name} shows too little shape`);
    const cellsCase: CellsCase = {
      engine,
      device,
      shape,
      picture,
      scene,
      eye,
      depth,
      polished: paramsOf(eye, test.share, test.pieces, SHINE.chrome),
      name: test.name,
    };
    const lit = await checkRealLightCells(cellsCase);
    const mist = await checkRealLightMist(cellsCase);
    return {
      levels: levels.length,
      cellsOff,
      colorOff,
      floorOff,
      floorColorOff,
      apart: within(apart / drawn, LIMIT.apart, at("what the camera sees")),
      meanOff: within(
        Math.abs(gpuSum / cpuSum - 1),
        LIMIT.mean,
        at("the picture's light"),
      ),
      pixelOff: within(
        pixelOff / cpuSum,
        LIMIT.pixel,
        at("the light of single pixels"),
      ),
      moreOff: within(moreOff, LIMIT.more, at("the paths of grainy tiles")),
      grainy: some,
      light: cpuSum / drawn / 3,
      litOff: within(lit.cells, LIMIT.lit, at("the light in cells")),
      brightOff: within(lit.bright, LIMIT.bright, at("all cells' light")),
      shownOff: within(lit.shown, LIMIT.shown, at("the lights cells see")),
      movedOff: within(lit.moved, LIMIT.moved, at("where cells get light")),
      buriedOff: within(lit.buried, LIMIT.buried, at("cells in the shape")),
      pathsOff: within(lit.paths, LIMIT.paths, at("the paths cells have")),
      missing: within(lit.missing, LIMIT.missing, at("the cells asked for")),
      litMeanOff: within(lit.mean, LIMIT.litMean, at("a picture from cells")),
      litPixelOff: within(
        lit.pixels,
        LIMIT.litPixel,
        at("the pixels of a picture from cells"),
      ),
      landedOff: within(
        lit.landed,
        LIMIT.landed,
        at("where a moving view's rays land"),
      ),
      strayed: within(
        lit.strayed,
        LIMIT.strayed,
        at("the pixels a moving view misses"),
      ),
      closelyOff: within(
        lit.closely,
        LIMIT.closely,
        at("where a moving view's rays land close up"),
      ),
      airOff: within(mist.cells, LIMIT.lit, at("the light in the air")),
      airBrightOff: within(
        mist.bright,
        LIMIT.bright,
        at("all the air's light"),
      ),
      airBuriedOff: within(mist.buried, LIMIT.buried, at("air in the shape")),
      unasked: within(mist.unasked, LIMIT.unasked, at("mist without light")),
      mistOff: within(mist.mist, LIMIT.mist, at("a picture's mist")),
      mistPixelOff: within(
        mist.mistPixels,
        LIMIT.mistPixel,
        at("the mist of single pixels"),
      ),
      mistEdgeOff: within(
        mist.mistEdges,
        LIMIT.mistEdge,
        at("the pixels whose mist is off"),
      ),
      worstMs: engine.timings.worstMs,
    };
  } finally {
    engine.destroy();
  }
}

/** Every part of real light against the CPU, on this browser's GPU. */
export async function checkRealLight(): Promise<{
  pass: true;
  software: boolean;
  wallMs: number;
  cases: Record<string, Record<string, number>>;
  searches: Record<string, Record<string, number>>;
}> {
  const start = performance.now();
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error("no WebGPU adapter");
  const device = await adapter.requestDevice();
  const failures: string[] = [];
  device.onuncapturederror = (event) => {
    failures.push(event.error.message);
  };
  const buffer = (): GPUBuffer =>
    device.createBuffer({ size: 256, usage: GPUBufferUsage.STORAGE });
  const lut = device.createTexture({
    size: [1, 1],
    format: "rgba8unorm",
    usage: GPUTextureUsage.TEXTURE_BINDING,
  });
  const shared = {
    maps: buffer(),
    blocks: new ArrayBuffer(16),
    shadeMaps: buffer(),
    lut,
    sampler: device.createSampler({ magFilter: "linear", minFilter: "linear" }),
  };
  const sun = resolveRealLightRig([0.5, 0.8, 0.6], undefined);
  const cases: Case[] = [
    // A copy fine enough for cells of two sizes.
    {
      name: "sun",
      rig: sun,
      share: 1,
      pieces: 1,
      eye: [2.2, 1.6, 2.4],
      cells: 72,
    },
    // A coarse copy, so that what its light asks of the shape itself shows.
    {
      name: "lamps on a leaping estimate",
      rig: resolveRealLightRig([0, 1, 0], {
        ...DEFAULT_SURFACE_LIGHTING,
        lights: [
          {
            position: [1.6, 1.5, 1],
            normal: [-1, -0.8, -0.6],
            color: [1, 0.8, 0.6],
            radius: 0.2,
            intensity: 40,
          },
          {
            position: [-1.8, 1, 0.5],
            normal: [1, -0.4, -0.2],
            color: [0.4, 0.6, 1],
            radius: 0.3,
            intensity: 30,
          },
        ],
      }),
      share: 0.4,
      pieces: 1,
      eye: [2.2, 1.6, 2.4],
      cells: 16,
    },
    // One bounce, so that one more or less shows.
    {
      name: "close-up in pieces",
      rig: { ...sun, bounces: 1 },
      share: 1,
      pieces: 3,
      eye: [0.5, 0.65, 0.75],
      cells: 24,
    },
  ];
  try {
    const out: Record<string, Record<string, number>> = {};
    for (const test of cases)
      out[test.name] = await checkCase(device, shared, test);
    if (out["close-up in pieces"].levels < 2)
      throw new Error("The close-up asked for no finer copy");
    if (Object.values(out).reduce((sum, row) => sum + row.grainy, 0) < 5)
      throw new Error("The scenes have too few grainy places");
    const searches = await checkRealLightSearches(device);
    if (failures.length > 0) throw new Error(failures[0]);
    for (const [name, row] of Object.entries(searches)) {
      const { worst, placeOff, colorsOff } = row;
      const limit = name === "final swirl" ? LIMIT.swirl : LIMIT.search;
      within(worst, limit, `${name}, the searches`);
      within(placeOff, LIMIT.search, `${name}, the place in the slice`);
      within(colorsOff, 0, `${name}, the colors looked up`);
    }
    return {
      pass: true,
      software: webgpuAdapterStatus(
        adapter.info,
        (adapter as { isFallbackAdapter?: boolean }).isFallbackAdapter,
      ).software,
      wallMs: performance.now() - start,
      cases: out,
      searches,
    };
  } finally {
    device.destroy();
  }
}
