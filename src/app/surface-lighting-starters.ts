/** Complete editable compositions, all opening in real light. These are
 * ordinary scene documents: no preset-only renderer overrides.
 *
 * Every one sets `composedLook`: its camera, light, colors and backdrop were
 * chosen for that one shape, so the next preset does not inherit them
 * (`preset-load.ts`). In a browser without WebGPU, which real light needs, the
 * 3D documents open in the ordinary light. The 4D ones, a sphere inversion and
 * three of 48 maps, need WebGPU in any light: they stay in Points and say why.
 * So do the Mandelbox and the Christmas tree, over which WebGL takes many
 * minutes (`surfaceTakesMinutesOnWebgl`).
 *
 * The two interiors were composed around a participating medium that was later
 * removed on its measured cost (see surface-lighting.ts), then judged again by
 * the owner on settled compute renders: the cathedral stayed as it was, and
 * the cavern, lit along one tower and nearly black elsewhere, had its two
 * lights and ambient retuned to a cool cavern around a warm tower. Their
 * camera exposure (surface-exposure.ts) is the owner's pick too: 1.8 stops for
 * the dim cathedral, 1 for the brighter cavern. The strength of the mist in
 * real light is the owner's pick from three. */
import { christmasTree, snowCrystal } from "../examples/presets-scenes";
import {
  hyperMengerSpongeTransforms,
  mengerSponge,
} from "../examples/presets-flakes";
import { mandelboxKifs } from "../examples/presets-surface";
import { mandelbulbClassic } from "../examples/presets-escape";
import type { SurfaceDiskLight } from "../look/surface-lighting";
import type { SurfaceFinish, Transform } from "../shape/types";
import type { Vec3 } from "../shape/vec";
import type { BackgroundParams } from "../look/background";
import { sphericalFromCartesian, type CameraPose } from "../view/orbit";
import { toSnapshot, type SceneSnapshot } from "./scene-snapshot";
import { presetLoadState } from "./preset-load";
import { presetCameraPose, presetRotorPair } from "./preset-view";
import {
  identityRotorPair,
  normalizeRotorPair,
  type RotorPair,
} from "../view/rotor4";
import { initialState } from "./state-initial";
import type { AppState } from "./state-model";

export const SURFACE_LIGHTING_STARTERS = [
  { id: "porcelain-lace", label: "Porcelain Lace" },
  { id: "metal-studio", label: "Metal Studio" },
  { id: "mandelbox-citadel", label: "Mandelbox Citadel" },
  { id: "cathedral", label: "Menger Cathedral" },
  { id: "balloon-cavern", label: "Balloon Cavern" },
  { id: "christmas-tree", label: "Christmas Tree" },
  { id: "porcelain-bowl", label: "Porcelain Bowl (4D)" },
  { id: "copper-stars", label: "Copper Stars (4D)" },
  { id: "sunlit-spire", label: "Sunlit Spire (4D)" },
  {
    id: "snow-crystal",
    label: "Snow Crystal (4D)",
    tip: "Every slice is another snowflake. Try Slice position in View.",
  },
] as const;

export type SurfaceLightingStarterId =
  (typeof SURFACE_LIGHTING_STARTERS)[number]["id"];

/** These entries share the preset menu's one "Replace with preset" door, but
 * they are NOT `Preset` keys: a preset resolves to a transform system plus its
 * side tables and auto-fits the camera, while a starter is a whole
 * `SceneSnapshot` whose authored camera, backdrop, palette and rig ARE the
 * composition. The value prefix is what keeps the two apart inside one
 * `<select>` — the composition pickers' `preset:`/`saved:` sources already
 * read that way — so the menu stays one door and the load paths stay two. */
export const SURFACE_LIGHTING_STARTER_PREFIX = "starter:";

export function surfaceLightingStarterValue(
  id: SurfaceLightingStarterId,
): string {
  return `${SURFACE_LIGHTING_STARTER_PREFIX}${id}`;
}

/** What to try in the scene, told once it has opened, or null for one that
 * needs no word. */
export function surfaceLightingStarterTip(
  id: SurfaceLightingStarterId,
): string | null {
  const entry = SURFACE_LIGHTING_STARTERS.find((starter) => starter.id === id)!;
  return "tip" in entry ? entry.tip : null;
}

/** The menu value back to a starter id, or `undefined` for anything else —
 * an unprefixed preset key included, so a caller can branch on one call. */
export function surfaceLightingStarterFromValue(
  value: string,
): SurfaceLightingStarterId | undefined {
  return SURFACE_LIGHTING_STARTERS.find(
    (entry) => surfaceLightingStarterValue(entry.id) === value,
  )?.id;
}

interface Composition {
  state: AppState;
  camera: CameraPose;
  /** Where to stand on a screen taller than wide, for a subject the wide
   * view would cut off at the sides. Absent keeps `camera`. */
  portrait?: CameraPose;
  /** How the 4D shape is turned, and the world `w` of the slice shown. Surface
   * draws that slice alone. `whole` lets Points and Flame show all of it. */
  fourD?: { pair: RotorPair; w0: number; whole?: true };
}

function light(
  position: Vec3,
  target: Vec3,
  radius: number,
  color: Vec3,
  intensity: number,
): SurfaceDiskLight {
  const offset: Vec3 = [
    target[0] - position[0],
    target[1] - position[1],
    target[2] - position[2],
  ];
  const length = Math.hypot(...offset);
  return {
    position,
    normal: [offset[0] / length, offset[1] / length, offset[2] / length],
    radius,
    color,
    intensity,
  };
}

function interiorCamera(eye: Vec3, target: Vec3, zoom: number): CameraPose {
  const offset: Vec3 = [
    eye[0] - target[0],
    eye[1] - target[1],
    eye[2] - target[2],
  ];
  return {
    target,
    ...sphericalFromCartesian(...offset),
    // The reference's zoom is tan(vertical FOV / 2), not a dolly multiplier.
    fov: (360 * Math.atan(zoom)) / Math.PI,
  };
}

const view = (eye: Vec3, target: Vec3, fov: number): CameraPose =>
  presetCameraPose({ camera: { eye, target, fov } });

const encoded = (linear: Vec3): Vec3 => [
  Math.pow(linear[0], 1 / 2.2),
  Math.pow(linear[1], 1 / 2.2),
  Math.pow(linear[2], 1 / 2.2),
];

const backdrop = (top: Vec3, bottom: Vec3): BackgroundParams => ({
  mode: "custom",
  shape: "linear",
  custom: { top, bottom },
});

/** What the ordinary light shows in place of real light's sky, and near it in
 * color: pale enough to light the shadows too. */
const studioBackdrop = (): BackgroundParams =>
  backdrop([0.58, 0.61, 0.66], [0.435, 0.425, 0.415]);

const FIR_GREEN: Vec3 = [0.07, 0.2, 0.13];

/** Fir green, lighter toward the top, and gold from the star up. Entries, for
 * the stops of a palette would blend the one into the other. */
const firRamp = (): Vec3[] =>
  Array.from({ length: 256 }, (_, i) => {
    const height = i / 255;
    if (height >= 0.773) return [0.98, 0.76, 0.34];
    const lighter = Math.min(1, Math.max(0, (height - 0.1) / 0.75));
    return [0.16, 0.37, 0.21].map(
      (top, c) => FIR_GREEN[c] + (top - FIR_GREEN[c]) * lighter,
    ) as Vec3;
  });

const NAVY: Vec3 = [0.24, 0.33, 0.47];
const PORCELAIN: Vec3 = [0.9, 0.88, 0.84];

/** A fresh visit's look without guides or fog, painted along `from`..`to`. */
function painted(state: AppState, from: Vec3, to: Vec3 = from): AppState {
  return {
    ...state,
    showGuides: false,
    fogDensity: 0,
    customPalette: { stops: [[...from], [...to]] },
    surface: { ...state.surface, colorSource: "palette", paletteId: "custom" },
  };
}

/** `painted` in every renderer, by height or by distance from the middle. The
 * other scenes are chosen for Surface and keep the ordinary colors outside it;
 * a tree has to be green and snow white. */
const paintedThroughout = (
  state: AppState,
  by: "height" | "radius",
): AppState => ({
  ...state,
  colorMode: by,
  fourDColor: by,
  rampPaletteId: "custom",
  flame: { ...state.flame, paletteId: "custom" },
  solid: { ...state.solid, paletteId: "custom" },
  surface: { ...state.surface, colorSource: by },
});

const finished = (
  transforms: Transform[],
  finish: SurfaceFinish,
): Transform[] =>
  transforms.map((transform) => ({ ...transform, finish: { ...finish } }));

function interior(id: "cathedral" | "balloon-cavern"): Composition {
  const cathedral = id === "cathedral";
  const state = painted(
    { ...initialState(true), transforms: mengerSponge() },
    cathedral ? [0.76, 0.69, 0.56] : [0.61, 0.68, 0.7],
  );
  state.background = backdrop(
    encoded([0.011, 0.017, 0.028]),
    encoded([0.003, 0.004, 0.008]),
  );
  state.surface.antialiasSamples = 8;
  if (cathedral) {
    state.surface.realLight = { mist: 0.24 };
    state.surface.lighting = {
      lights: [
        light([0, 0.2, -1.05], [0.08, -0.1, 0.7], 0.07, [1, 0.56, 0.22], 7),
        light([-0.95, 0, 0], [0, 0, 0], 0.14, [0.16, 0.46, 1], 4),
      ],
      ambient: [0.065, 0.055, 0.05],
      specular: 0.12,
      roughness: 0.52,
      exposure: 1.8,
    };
    return {
      state,
      camera: interiorCamera([0.065, -0.17, 0.72], [-0.035, 0.13, -0.5], 0.6),
    };
  }
  state.balloonEcho = true;
  state.balloonRadius = 1.65;
  // Thinner than the cathedral's: at that strength the far wall fades out.
  state.surface.realLight = { mist: 0.1 };
  state.surface.lighting = {
    lights: [
      light([1.7, 0.7, 0.3], [2.4, 0, -2], 0.2, [0.18, 0.58, 1], 80),
      light([1.6, -0.3, -0.9], [0.2, 0.2, -0.2], 0.2, [1, 0.34, 0.1], 24),
    ],
    ambient: [0.05, 0.11, 0.16],
    specular: 0.22,
    roughness: 0.42,
    exposure: 1,
  };
  return {
    state,
    camera: interiorCamera([1.05, -0.2, 0.95], [1.4, 0.4, -1.55], 0.65),
    // Turned toward the warm tower, which a tall view would cut off.
    portrait: view([1.05, -0.2, 0.95], [0.55, 0.5, -1.55], 72),
  };
}

/** Every call owns its transforms, colors, camera and nested rig. */
const COMPOSITIONS: Record<SurfaceLightingStarterId, () => Composition> = {
  cathedral: () => interior("cathedral"),
  "balloon-cavern": () => interior("balloon-cavern"),

  "porcelain-lace": () => {
    const state = painted(
      presetLoadState(initialState(true), "inversionRhombiLace"),
      NAVY,
      PORCELAIN,
    );
    state.background = studioBackdrop();
    state.groundPlane = true;
    state.surface.lightAzimuth = 130;
    state.surface.lightElevation = 25;
    state.surface.depthOfField = true;
    state.surface.focus = [0.3, 0.42, 0.85];
    state.surface.realLight = { blur: 0.03 };
    return {
      state,
      camera: view([0.75, 0.62, 1.7], [0.12, 0.12, 0], 36),
      portrait: view([0.9, 0.7, 2.35], [0.06, 0.2, 0], 46),
    };
  },

  "metal-studio": () => {
    const state = painted(
      {
        ...initialState(true),
        transforms: finished(mandelbulbClassic(), {
          specular: 1,
          shininess: 96,
          metalness: 1,
          reflect: 0.9,
          reflectionTint: 0,
        }),
      },
      [0.77, 0.776, 0.78],
    );
    state.background = studioBackdrop();
    state.groundPlane = true;
    state.surface.lightAzimuth = 110;
    state.surface.lightElevation = 18;
    state.surface.realLight = {};
    return {
      state,
      camera: view([2.1, 0.55, 2.3], [0, 0, 0], 42),
      portrait: view([3.4, 0.95, 3.75], [0, 0, 0], 50),
    };
  },

  // From near and low down its corners read as towers, and the small copies
  // beside them as blocks that float.
  "mandelbox-citadel": () => {
    const state = painted(
      { ...initialState(true), transforms: mandelboxKifs() },
      [0.7, 0.635, 0.55],
    );
    state.background = studioBackdrop();
    state.groundPlane = true;
    state.surface.lightAzimuth = 155;
    state.surface.lightElevation = 21;
    state.surface.realLight = { exposure: 0.25 };
    return {
      state,
      camera: view([2.5, -0.8, 2.8], [0.05, 0.3, 0], 56),
      portrait: view([3.2, -0.8, 3.6], [0.05, 0.4, 0], 72),
    };
  },

  // By night. The star does not shine: a small warm lamp hangs just in front
  // of it, a large cool one is the moon, and the mist shows the light of both.
  "christmas-tree": () => {
    const state = paintedThroughout(
      painted(
        { ...initialState(true), transforms: christmasTree() },
        FIR_GREEN,
      ),
      "height",
    );
    state.customPalette = { kind: "ramp", entries: firRamp() };
    state.background = backdrop(
      encoded([0.01, 0.022, 0.075]),
      encoded([0.1, 0.075, 0.105]),
    );
    state.groundPlane = true;
    state.surface.realLight = { mist: 0.16 };
    state.surface.lighting = {
      lights: [
        light([0.04, 1.14, 0.38], [0.04, 0.5, -0.2], 0.09, [1, 0.68, 0.34], 17),
        light([-2.74, 2.3, -0.11], [0, 0, 0], 0.7, [0.45, 0.62, 1], 190),
      ],
      ambient: [0.02, 0.03, 0.05],
      specular: 0.12,
      roughness: 0.5,
      exposure: 1.35,
    };
    return {
      state,
      camera: view([1.22, -0.35, 3.66], [0, 0.05, 0], 41),
      portrait: view([1.88, -0.5, 5.65], [0, 0.12, 0], 41),
    };
  },

  "porcelain-bowl": () => {
    const state = painted(
      presetLoadState(initialState(true), "inversionVault4"),
      PORCELAIN,
      NAVY,
    );
    state.background = studioBackdrop();
    state.groundPlane = true;
    state.surface.lightAzimuth = 60;
    state.surface.lightElevation = 30;
    state.surface.realLight = {};
    return {
      state,
      camera: view([1.9, 1.3, 0.2], [0, 0, 0], 45),
      portrait: view([1.9, 1.3, 0.2], [0, 0, 0], 60),
      fourD: {
        pair: normalizeRotorPair(
          [0.9797, -0.15591, -0.08687, -0.09126],
          [0.93549, 0.10864, 0.1416, 0.30496],
        )!,
        w0: 0.1,
      },
    };
  },

  // The slice square to the sponge's (1, 1, 1) direction in x, y and w cuts
  // its holes into six-pointed stars, on a prism no 3D sponge contains.
  "copper-stars": () => {
    const state = painted(
      {
        ...initialState(true),
        transforms: finished(hyperMengerSpongeTransforms(), {
          specular: 0.8,
          shininess: 24,
          metalness: 1,
          reflect: 0.45,
          reflectionTint: 1,
        }),
      },
      [0.918, 0.69, 0.561],
    );
    state.background = studioBackdrop();
    state.groundPlane = true;
    state.surface.lightAzimuth = 110;
    state.surface.lightElevation = 18;
    state.surface.realLight = {};
    return {
      state,
      camera: view([1.2, 0.35, 2.3], [0, -0.02, 0], 42),
      portrait: view([1.35, 0.42, 2.75], [0.05, 0, 0], 60),
      fourD: {
        pair: presetRotorPair({
          rotation: [
            ["xw", Math.PI / 4],
            ["yw", Math.atan(Math.SQRT1_2)],
          ],
          w0: 0,
        }),
        w0: 0,
      },
    };
  },

  "sunlit-spire": () => {
    const state = painted(
      {
        ...initialState(true),
        transforms: hyperMengerSpongeTransforms(),
      },
      [0.76, 0.69, 0.56],
    );
    state.background = backdrop([0.13, 0.157, 0.196], [0.07, 0.082, 0.11]);
    state.surface.lightAzimuth = 25.1;
    state.surface.lightElevation = 8.4;
    state.surface.realLight = { exposure: 0.5, mist: 0.24 };
    return {
      state,
      camera: {
        target: [-0.32116, 0.0464, 0.13192],
        radius: 1,
        theta: -2.23842,
        phi: 1.75974,
        fov: 50,
      },
      portrait: {
        target: [-0.32116, 0.0464, 0.13192],
        radius: 1,
        theta: -2.3,
        phi: 1.8,
        fov: 62,
      },
      fourD: {
        pair: normalizeRotorPair(
          [0.47167, 0.5101, -0.17565, -0.69747],
          [0.3868, -0.4766, -0.01986, 0.78921],
        )!,
        w0: 0,
      },
    };
  },

  // White on a dark ground and lit from the side, as Wilson Bentley
  // photographed snowflakes. The slice picks which one it is.
  "snow-crystal": () => {
    const state = paintedThroughout(
      painted(
        { ...initialState(true), transforms: snowCrystal() },
        [0.8, 0.88, 0.96],
        [0.93, 0.96, 0.99],
      ),
      "radius",
    );
    state.background = {
      ...backdrop(
        encoded([0.0025, 0.005, 0.016]),
        encoded([0.0065, 0.014, 0.042]),
      ),
      shape: "radial",
    };
    state.surface.realLight = {};
    state.surface.lighting = {
      lights: [
        light([-2.6, 2.3, 1.5], [0, 0, 0], 0.4, [0.92, 0.96, 1], 120),
        light([2.8, -1.6, 1.3], [0, 0, 0], 0.7, [0.42, 0.6, 1], 26),
      ],
      ambient: [0.03, 0.04, 0.06],
      specular: 0.12,
      roughness: 0.5,
      exposure: 1.2,
    };
    return {
      state,
      camera: view([0.42, 0.24, 2.75], [0, 0, 0], 45),
      portrait: view([0.89, 0.51, 5.81], [0, 0, 0], 45),
      fourD: { pair: identityRotorPair(), w0: -0.2, whole: true },
    };
  },
};

/** A starter's whole document. `portrait` asks for the framing of a screen
 * taller than wide. Callers load it through the normal scene-replacement path,
 * then enter Surface; render mode is session state and deliberately absent
 * from SceneSnapshot. */
export function createSurfaceLightingStarter(
  id: SurfaceLightingStarterId,
  portrait = false,
): SceneSnapshot {
  const composition = COMPOSITIONS[id]();
  return {
    ...toSnapshot({ ...composition.state, composedLook: true }),
    camera: (portrait ? composition.portrait : undefined) ?? composition.camera,
    ...(composition.fourD
      ? {
          fourD: {
            pair: composition.fourD.pair,
            sliceOn: !composition.fourD.whole,
            sliceCenter: 0,
            sliceW: composition.fourD.w0,
            sliceThickness: 0,
            sliceRelColor: false,
          },
        }
      : {}),
  };
}
