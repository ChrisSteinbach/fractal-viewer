/**
 * THE PARTS OF THE PROJECT: which files belong to each, and which other parts
 * each may use. `docs/architecture.md` ("The parts") says what each of them is
 * and why they are cut this way. `parts.test.ts` holds it.
 *
 * A renderer never uses another renderer, nor the app around it. What two of them
 * need belongs to neither: it is a part of its own, named for what it is. So a
 * part can be split off with its tests, without copying code.
 *
 * Until each part has a folder, a file's name says where it belongs. The first
 * row that fits it counts.
 */

export type Part =
  | "shape"
  | "look"
  | "view"
  | "chaos"
  | "bounds"
  | "distance"
  | "browser"
  | "examples"
  | "remix"
  | "points"
  | "flame"
  | "solid"
  | "glass"
  | "surface"
  | "app";

/** What every renderer may use. */
const SHARED: Part[] = [
  "shape",
  "look",
  "view",
  "chaos",
  "bounds",
  "distance",
  "browser",
];
const RENDERERS: Part[] = ["points", "flame", "solid", "glass", "surface"];

/** What each part may use besides itself. */
export const USES: Record<Part, readonly Part[]> = {
  shape: [],
  look: ["shape"],
  view: ["shape"],
  chaos: ["shape", "look"],
  bounds: ["shape", "look", "chaos"],
  distance: ["shape", "look", "chaos", "bounds"],
  browser: [],
  examples: ["shape", "look"],
  remix: ["shape", "look", "chaos", "bounds", "examples"],
  points: SHARED,
  flame: SHARED,
  solid: SHARED,
  glass: SHARED,
  surface: SHARED,
  app: [...SHARED, ...RENDERERS, "examples", "remix"],
};

const names = (list: string): RegExp =>
  new RegExp(`^(${list.trim().replace(/\s+/g, "|").replaceAll("*", ".*")})$`);

/** By name, without folder and ending. `*` stands for anything. */
const FILES: [Part, RegExp][] = [
  // What carries a renderer's name and ties it to this app.
  [
    "app",
    names(`flame-session flame-motion-block flame-balloon-snapshot
      flame-backdrop-generator flame-file* solid-session solid-render-status
      glass-session glass-panel glass-room glass-view glass-color glass-source
      points-generation points-picture points-cloud cloud-arrival cloud-request
      surface-session* surface-door surface-focus-control* surface-frames
      surface-grid-requests surface-lighting-controls surface-lighting-handlers
      surface-lighting-starters surface-look-morph surface-motion-block
      surface-block-* surface-leg-verdict* surface-picture* surface-plan
      surface-eligibility* surface-optics-backend
      surface-focus-state surface-lighting-state surface-real-light-state`),
  ],
  [
    "view",
    names(`orbit rotor4 four-d-view four-d-worker-view framing-bounds
      camera-tween picture-view surface-focus`),
  ],
  [
    "look",
    names(`color palette palette-ramp background background-shape
      presentation-floor pentagrid-floor surface-finish surface-pattern
      surface-pattern-frame surface-lighting surface-opacity surface-optics
      surface-dielectric finite-transport-work glass-settings`),
  ],
  [
    "bounds",
    names(`surface-de-bounds* surface-de-inverses* surface-de-prepare*
      surface-de-state* surface-de-transforms* balloon-ball bulb-system
      swirl-lens-edit
      point-tiling-session solid-tiling-session`),
  ],
  [
    "distance",
    names(`surface-de surface-de-* surface-grid surface-grid-worker*
      surface-slots surface-material-wire mesh-sdf-texture surface-pattern-shade
      surface-lighting-shader surface-sphere-inversion-gpu tiling-de escape-de*
      balloon-de bulb-de qjulia-de sphairahedron-de* sphere-inversion-de*
      sphere-inversion-oracle block-de swirl-lens-shader mesh-sdf-atlas-cache
      swirl-march custom-mesh-parity`),
  ],
  [
    "chaos",
    names(`chaos-game* chamber-content point-tiling* menger-sample
      sphere-inversion-sample sphairahedron-sample flame-gpu flame-gpu-pack
      flame-gpu-wire flame-gpu-wgsl-* flame-gpu-emitters flame-gpu-lanes
      flame-gpu-4d*`),
  ],
  [
    "browser",
    names(`webgpu-access webgpu-reprobe render-backend browser-queries gpu-wait
      job-pacer lru-map scene-image export-progress capture-*`),
  ],
  ["glass", names("glass glass-*")],
  ["flame", names("flame flame-*")],
  ["solid", names("solid-* voxel voxel-* nonlinear-solid")],
  ["points", names("points-* cloud-* point-raster")],
  ["surface", names("surface-* real-light real-light-* strip-* render-tier")],
  ["examples", names("presets presets-*")],
  [
    "remix",
    names(
      "morph morph-* mutate-* mutation-needs random-system pattern-effect-*",
    ),
  ],
];

/** The part that a source file belongs to. In `src/app` that is the app unless a
 * row says otherwise. In `src/fractal` it is the shape: what is not about shape
 * has a row. */
export function partOf(path: string): Part {
  const name = path
    .replace(/^.*\//, "")
    .replace(/(\.(test|fixture))*\.ts$/, "");
  const row = FILES.find(([, fits]) => fits.test(name));
  return row?.[0] ?? (path.startsWith("src/fractal/") ? "shape" : "app");
}

/** A file's name without folder and ending, `.test` left on. Names are unique. */
const nameOf = (path: string): string =>
  path.replace(/^.*\//, "").replace(/\.ts$/, "");

/** What each file uses that its part may not, as `file <- other, other`. A test
 * belongs to the part of the file it tests, and may use the ready-made scenes as
 * examples. */
export function crossings(
  links: ReadonlyMap<string, ReadonlySet<string>>,
): string[] {
  const inside = (path: string) =>
    /^src\/(app|fractal)\//.test(path) &&
    !/\/(gpu-bench|sw)\/|\.d\.ts$/.test(path);
  return [...links]
    .filter(([path]) => inside(path))
    .flatMap(([path, from]) => {
      const part = partOf(path);
      const may = [part, ...USES[part]];
      if (/\.(test|fixture)\.ts$/.test(path)) may.push("examples");
      const others = [...from]
        .filter((other) => inside(other) && !may.includes(partOf(other)))
        .map(nameOf)
        .sort();
      return others.length > 0
        ? [`${nameOf(path)} <- ${others.join(", ")}`]
        : [];
    })
    .sort();
}
