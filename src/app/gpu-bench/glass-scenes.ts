/**
 * Glass scenes for the off-screen engine: the agreement check, the picture
 * sheet, and the shimmer and speed measurements of `glass-engine.probe.mjs`.
 * The first five carry the camera and 4D pose of the approved pictures.
 */
import {
  glassFit,
  glassGrid,
  glassMeasure,
  glassOrbitFrame,
} from "../../glass/glass";
import { glassTint } from "../../look/glass-settings";
import type { GlassPose, GlassSystem } from "../../glass/glass";
import type { GlassColorSource, GlassLook } from "../../look/glass-settings";
import {
  GLASS_STUDIO,
  glassAdvance,
  glassCamera,
} from "../../glass/glass-optics";
import { PRESET_VIEWS } from "../../examples/presets-tables";
import type { Preset } from "../../examples/presets-catalog";
import { ORBIT_RING_SHAPE, STAR_PRISM_SHAPE } from "../../shape/shapes";
import type { ShapeSpec } from "../../shape/types";
import type { Vec3 } from "../../shape/vec";
import { lightFrom } from "../../shape/vec";
import {
  GlassCompute,
  fillGlassFormula,
  glassFormulaBindings,
  glassQuality,
  type GlassPicture,
  type GlassResult,
} from "../../glass/glass-compute";
import { glassFamily, glassFormula } from "../glass-source";
import { packGlassParams } from "../../glass/glass-gpu";
import { createGlassStudioBackground } from "../preset-background";
import { presetLoadState } from "../preset-load";
import {
  identityRotorPair,
  rotateInPlane,
  rotorMatrix,
} from "../../view/rotor4";
import { initialState } from "../state-initial";
import { setChainTwist, setShapeTrap } from "../state-subjects";
import { setGlass } from "../state-renderers";
import { systemIsNonFlat } from "../state-view";
import type { AppState } from "../state-model";
import { glassPointColor } from "../glass-view";

interface View {
  eye: Vec3;
  target: Vec3;
  fov: number;
  pose?: GlassPose;
}

const APPROVED: Partial<Record<Preset, View>> = {
  default: {
    eye: [2.4652, 1.9094, 2.4387],
    target: [-0.0027, -0.0648, -0.0292],
    fov: 60,
  },
  sierpinski: {
    eye: [2.8876, 2.3401, 2.5734],
    target: [0.3219, 0.2876, 0.0077],
    fov: 60,
  },
  menger: { eye: [2.1, 1.4, 3.2], target: [0, 0, 0], fov: 42.6116 },
  hyperMenger: {
    eye: [2.1, 1.4, 3.2],
    target: [0, 0, 0],
    fov: 42.6116,
    pose: {
      rotor: [
        0.84190098, 0, 0, 0.53963205, 0.16461942, 0.95233357, 0, -0.25682916, 0,
        0, 1, 0, -0.51390972, 0.30505864, 0, 0.80177056,
      ],
      slice: 0.18,
    },
  },
  tesseract: {
    eye: [1.6339, 1.3071, 1.6339],
    target: [0, 0, 0],
    fov: 60,
    pose: {
      rotor: [
        0.82533561, -0.56464247, 0, 0, 0.56464247, 0.82533561, 0, 0, 0, 0,
        0.62160997, -0.78332691, 0, 0, 0.78332691, 0.62160997,
      ],
      slice: 0,
    },
  },
};

/** The five plain scenes of the approved pictures, then the curved ones. */
export const GLASS_SHEET: readonly Preset[] = [
  "default",
  "sierpinski",
  "menger",
  "hyperMenger",
  "tesseract",
  "swirl",
  "julia",
  "radiolarian",
  "hyperfern",
  "hopfBloom",
];

export function glassPresetSystem(key: Preset): GlassSystem {
  const state = presetLoadState(initialState(true), key);
  return {
    transforms: state.transforms,
    finalTransform: state.finalTransform ?? null,
    symmetry: state.symmetry,
    schedule: state.schedule,
    depthLift: state.depthLift,
    fourD: systemIsNonFlat(state),
  };
}

function presetPose(key: Preset): GlassPose {
  const view = PRESET_VIEWS[key]?.fourD;
  let pair = identityRotorPair();
  for (const [plane, angle] of view?.rotation ??
    ([
      ["xw", 0.35],
      ["yw", 0.2],
    ] as const))
    pair = rotateInPlane(pair, plane, angle);
  return { rotor: rotorMatrix(pair), slice: view?.w0 ?? 0 };
}

export function glassScene(
  key: Preset,
  look: GlassLook,
  width: number,
  height: number,
  software: boolean,
  edit = (state: AppState): AppState => state,
): GlassPicture {
  const state = edit(presetLoadState(initialState(true), key));
  const family = glassFamily(state);
  const formula = family ? glassFormula(state, family) : undefined;
  const system = glassPresetSystem(key);
  const authoredCamera = formula ? PRESET_VIEWS[key]?.camera : undefined;
  const view: View | undefined = APPROVED[key] ?? authoredCamera;
  const pose =
    (formula?.fourD ?? system.fourD) ? (view?.pose ?? presetPose(key)) : null;
  const ball = formula?.ball ?? glassFit(system);
  const { center, extent } = glassGrid(ball, pose);
  const fov = view?.fov ?? 34;
  const target = view?.target ?? center;
  const eye =
    view?.eye ??
    glassAdvance(
      center,
      [0.5683, 0.344, 0.7478],
      (1.02 * extent) / Math.sin((fov * Math.PI) / 360),
    );
  const settings = { look };
  return {
    system,
    formula,
    ball,
    pose,
    settings,
    quality: glassQuality(system.fourD, software),
    frame: {
      width,
      height,
      tint: glassTint(settings),
      camera: glassCamera(eye, target, [0, 1, 0], fov),
      room: {
        center,
        radius: extent,
        background: createGlassStudioBackground().custom!,
        ...GLASS_STUDIO,
      },
    },
  };
}

/** A Colored scene made of maps, colored by Height, Radius or an orbit
 * source exactly as GlassView colors it. */
export function glassColorScene(
  key: Preset,
  source: Exclude<GlassColorSource, "transform">,
  width: number,
  height: number,
  software: boolean,
): GlassPicture {
  const picture = glassScene(key, "colored", width, height, software);
  if (picture.formula) throw new Error(`${key} is not made of maps`);
  const state = setGlass(presetLoadState(initialState(true), key), {
    look: "colored",
    colorSource: source,
  });
  const fit = glassMeasure(picture.system);
  return {
    ...picture,
    pointColor: glassPointColor(state, picture.system, fit, () =>
      glassOrbitFrame(picture.system, fit.ball),
    ),
  };
}

/** The same scene out of the studio: a low light that throws the shadow into
 * view and draws its square out, a backdrop that colors it, tinted fog over
 * the glass as well, and a lens wide enough to blur a small picture. */
export function glassOutdoors(picture: GlassPicture): GlassPicture {
  const { frame } = picture;
  const { room, camera } = frame;
  const away = glassAdvance(room.center, camera.eye, -1);
  return {
    ...picture,
    frame: {
      ...frame,
      camera: {
        ...camera,
        lens: { radius: room.radius, focus: Math.hypot(...away) },
      },
      room: {
        ...room,
        background: { top: [0.25, 0.4, 0.8], bottom: [0.9, 0.6, 0.35] },
        emission: 0,
        light: {
          direction: lightFrom(105, 20),
          ambient: 0.08,
          environment: 0.8,
        },
        fog: { density: 0.8, tint: [0.3, 0.75, 0.4], strength: 0.9 },
      },
    },
  };
}

/** A close inspection keeps the viewing direction and narrows the lens. */
export function glassCloseup(
  picture: GlassPicture,
  zoom: number,
): GlassPicture {
  const { frame } = picture;
  return {
    ...picture,
    frame: {
      ...frame,
      camera: { ...frame.camera, tanHalfFov: frame.camera.tanHalfFov / zoom },
    },
  };
}

/** A further turn of the object in the x-w plane. */
function turned(p: GlassPicture, angle: number): GlassPicture {
  if (!p.pose) throw new Error("A 4D turn needs a 4D scene");
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const m = p.pose.rotor;
  const rotor = m.map((v, i) =>
    i < 4 ? c * v - s * m[12 + i] : i >= 12 ? s * m[i - 12] + c * v : v,
  );
  return { ...p, pose: { ...p.pose, rotor } };
}

/** The camera walks around the object by the same angle. */
function orbited(p: GlassPicture, angle: number): GlassPicture {
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const { center } = p.frame.room;
  const spin = (v: Vec3): Vec3 => [
    c * v[0] - s * v[2],
    v[1],
    s * v[0] + c * v[2],
  ];
  const { camera } = p.frame;
  return {
    ...p,
    frame: {
      ...p.frame,
      camera: {
        ...camera,
        eye: glassAdvance(
          center,
          spin(glassAdvance(camera.eye, center, -1)),
          1,
        ),
        forward: spin(camera.forward),
        right: spin(camera.right),
        up: spin(camera.up),
      },
    },
  };
}

/** Mean |a - 2b + c| over three equal steps, on a scale of 255. Glass
 * glitters whenever the view moves, so the camera-only figure is the control
 * that a 4D turn is judged against. */
export async function glassShimmer(
  engine: GlassCompute,
  picture: GlassPicture,
  step = 0.002,
  samples = 24,
): Promise<{ turn: number; control: number }> {
  const score = async (at: (angle: number) => GlassPicture) => {
    const shots: Uint8ClampedArray[] = [];
    for (let i = 1; i < 4; i++)
      shots.push((await engine.render(at(i * step), { samples })).pixels);
    const [a, b, c] = shots;
    let sum = 0;
    for (let i = 0; i < a.length; i++)
      if (i % 4 !== 3) sum += Math.abs(a[i] - 2 * b[i] + c[i]);
    return sum / (a.length * 0.75);
  };
  return {
    turn: await score((angle) => turned(picture, angle)),
    control: await score((angle) => orbited(picture, angle)),
  };
}

function middle(values: number[]): number {
  return [...values].sort((a, b) => a - b)[values.length >> 1];
}

/** Wall-clock milliseconds, the copy back to the page included. */
export async function glassSpeed(engine: GlassCompute, picture: GlassPicture) {
  // Compile everything and settle the allocations first.
  await engine.render(picture, { samples: 1 });
  const { fourD } = picture.system;
  const settled: number[] = [];
  for (let i = 0; i < 5; i++)
    settled.push((await engine.render(picture)).totalMs);
  const builds: number[] = [],
    frames: number[] = [];
  for (let i = 1; i <= 60; i++) {
    const moved = fourD
      ? turned(picture, 0.01 * i)
      : orbited(picture, 0.01 * i);
    const result = await engine.render(moved, { samples: 1 });
    frames.push(result.totalMs);
    if (fourD) builds.push(result.buildMs);
  }
  // A 3D skin survives a camera move. Nudge the coat to rebuild it.
  for (let i = 1; !fourD && i <= 15; i++) {
    const settings = { ...picture.settings, thickness: 8 + 0.01 * i };
    builds.push(
      (await engine.render({ ...picture, settings }, { samples: 1 })).buildMs,
    );
  }
  return {
    buildMs: middle(builds),
    movingMs: middle(frames),
    movingWorstMs: Math.max(...frames),
    settledMs: middle(settled),
  };
}

/** One fixture per formula core. The full preset sweep uses the same
 * classification and includes the exact sphere-inversion sessions. */
export const GLASS_FORMULA_FIXTURES = [
  ["escape", "mandelboxClassic"],
  ["escape4", "mandelboxBrick"],
  ["bulb", "mandelbulbClassic"],
  ["menger", "mengerCarve"],
  ["menger4", "mengerCarve4"],
  ["sphaira", "sphairaQuasisphere"],
  ["sphaira4", "sphairaOrb4"],
  ["sphereInv", "inversionVault"],
  ["sphereInv4", "inversionVault4"],
] as const satisfies readonly [string, Preset][];

const trapped =
  (shape: ShapeSpec, geometry: boolean) =>
  (state: AppState): AppState => ({
    ...setShapeTrap(state, { shape, scale: 0.8, geometry }),
    surface: {
      ...state.surface,
      colorSource: geometry ? "transform" : "shapeTrap",
    },
  });

/** Forward formulas with what a scene may give them: a twist between the
 * links, or a trap that is part of the object or only its color. The ring is
 * analytic, and the star a mesh, whose distances come out of a texture. */
export const GLASS_FORWARD_FIXTURES: readonly (readonly [
  string,
  Preset,
  (state: AppState) => AppState,
])[] = [
  [
    "twist",
    "mandelboxClassic",
    (state) =>
      setChainTwist(state, { rotation: [0.2, 0.1, 0], offset: [0.05, 0, 0] }),
  ],
  [
    "twist in W",
    "mandelboxBrick",
    (state) =>
      setChainTwist(state, {
        rotation: [0.1, 0, 0],
        w: { rotation: { xw: 0.2 }, offset: 0.05 },
      }),
  ],
  [
    "twist",
    "mandelbulbClassic",
    (state) => setChainTwist(state, { rotation: [0.2, 0.1, 0] }),
  ],
  ["ring geometry", "mandelboxClassic", trapped(ORBIT_RING_SHAPE, true)],
  ["star geometry", "mandelboxBrick", trapped(STAR_PRISM_SHAPE, true)],
  ["star color", "mandelboxClassic", trapped(STAR_PRISM_SHAPE, false)],
  ["ring color", "mandelboxBrick", trapped(ORBIT_RING_SHAPE, false)],
  ["star color", "mandelbulbClassic", trapped(STAR_PRISM_SHAPE, false)],
];

export async function glassFillTimes(
  engine: GlassCompute,
  key: Preset,
  size: number,
) {
  const picture = glassScene(key, "colored", 800, 660, engine.gpu.software);
  const formula = picture.formula;
  if (!formula) throw new Error(`${key} has no Glass formula`);
  const gpu = engine.gpu;
  return gpu.job(async () => {
    const grid = glassGrid(picture.ball, picture.pose, picture.settings, size);
    const uniform = gpu.upload(
      "formula probe params",
      packGlassParams(grid, picture.frame, 16),
      true,
    );
    const cells = gpu.buffer("formula probe cells", size ** 3 * 4);
    const { skin } = glassFormulaBindings(gpu, formula, picture.pose);
    await fillGlassFormula(gpu, formula, uniform, cells, skin, size);
    await gpu.device.queue.onSubmittedWorkDone();
    const times = [];
    for (const skip of [true, false]) {
      const trials = [];
      for (let i = 0; i < 3; i++) {
        const start = performance.now();
        await fillGlassFormula(
          gpu,
          formula,
          uniform,
          cells,
          skin,
          size,
          undefined,
          skip,
        );
        await gpu.device.queue.onSubmittedWorkDone();
        trials.push(performance.now() - start);
      }
      times.push(middle(trials));
    }
    return { family: formula.family, skippedMs: times[0], fullMs: times[1] };
  });
}

export async function glassPng(result: GlassResult): Promise<string> {
  const canvas = new OffscreenCanvas(result.width, result.height);
  canvas
    .getContext("2d")!
    .putImageData(
      new ImageData(result.pixels, result.width, result.height),
      0,
      0,
    );
  const blob = await canvas.convertToBlob({ type: "image/png" });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 32768)
    binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(binary);
}

/** For `scripts/glass-engine.probe.mjs`, whose page knows only this file. */
export const createGlassEngine = () => GlassCompute.create();
