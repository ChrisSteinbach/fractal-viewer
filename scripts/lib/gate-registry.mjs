/**
 * EVERY BROWSER CHECK, one entry each: when it runs, what it covers and how it is
 * started. `scripts/<name>.verify.mjs` is the check itself, and says at its top
 * what it holds. The rule for all of them is in docs/gates.md.
 *
 * `runs`
 *   "merge"  after every merge, on SwiftShader, .github/workflows/browser-checks.yml
 *   "card"   on a real graphics card, in the health check
 *   "ci"     in ci.yml or deploy.yml, by a step of its own
 *            Both "merge" and "card" where a check looks at other things on each.
 * `covers`   the files under src/ that it says something about, by the start of
 *            their path. `npm run gate:affected` chooses by it. Leave out what
 *            every check needs to start the app at all.
 * `modeFlag` "--mode" when left out; "--display" for a check that takes
 *            `--display=:0` for a real card and nothing for SwiftShader; null for
 *            one that takes neither.
 * `only`     "sw" or "x11" for a check that cannot run on the other.
 * `url`      "--url" when left out; "positional"; "none" for one that serves its
 *            own pages.
 * `args`     anything else it is started with.
 * `swArgs`   anything else it is started with on SwiftShader.
 *
 * What only measures is no check: `<name>.probe.mjs`, without an entry here.
 *
 * @typedef {object} BrowserCheck
 * @property {readonly ("merge" | "card" | "ci")[]} runs
 * @property {readonly string[]} covers
 * @property {"--mode" | "--display" | null} [modeFlag]
 * @property {"sw" | "x11"} [only]
 * @property {"--url" | "positional" | "none"} [url]
 * @property {readonly string[]} [args]
 * @property {readonly string[]} [swArgs]
 */

const EDITOR = ["app/editor-", "app/map-editor", "app/transform-"];
const PANEL = [
  ...EDITOR,
  "app/color-",
  "app/control-",
  "app/panel-",
  "app/renderer-sections",
  "app/scalar-controls",
  "app/scene-rows",
  "app/subject-sections",
  "app/ui",
  "app/view-rows",
];
/** What turns a Surface scene into a picture, on each engine. */
const COMPUTE = ["surface/surface-compute", "distance/surface-de-gpu"];
const WEBGL = [
  "surface/strip-",
  "surface/surface-material",
  "surface/surface-scene",
];
const TILING = [
  "distance/tiling",
  "shape/tiling",
  "chaos/point-tiling",
  "bounds/point-tiling",
  "shape/lattice-",
];

/** @type {Record<string, BrowserCheck>} */
export const GATES = {
  // ---- after every merge, on SwiftShader ------------------------------------
  "capture-export": {
    runs: ["merge"],
    covers: [
      "app/still-export",
      "surface/strip-",
      "surface/surface-scene-capture",
    ],
    modeFlag: null,
    only: "sw",
    url: "positional",
  },
  "evolution-lab": {
    runs: ["merge"],
    covers: ["app/evolution-", "app/thumbnail-patch", "remix/mutat"],
  },
  "explorer-balloon-4d": {
    runs: ["merge"],
    covers: [
      "points/points-scene-materials",
      "bounds/balloon-",
      "distance/balloon-",
      "shape/project4",
    ],
    only: "sw",
  },
  "flame-backdrop-view": {
    runs: ["merge"],
    covers: [
      "app/flame-backdrop",
      "app/panel-inset",
      "app/picture-",
      "view/picture-",
    ],
  },
  "flame-export": {
    runs: ["merge"],
    covers: [
      "browser/capture-cost",
      "app/download",
      "app/export-",
      "browser/export-",
      "app/flame-session",
      "app/still-export",
    ],
    modeFlag: null,
    only: "sw",
  },
  "gpu-bench-diagnostics": {
    runs: ["merge"],
    covers: ["app/gpu-bench/"],
    modeFlag: null,
    url: "none",
  },
  "graphics-loss": {
    runs: ["merge"],
    covers: [
      "app/evolution-panel",
      "app/guide-scene",
      "app/picture-scene",
      "app/ramp-editor",
      "app/variation-picker",
      "app/variation-rows",
      "points/points-scene",
      "app/worker-host",
    ],
  },
  guides: {
    runs: ["merge"],
    covers: [
      "view/four-d-view",
      "app/guide",
      "view/rotor4",
      "app/subject-guides",
      "shape/polytopes",
    ],
  },
  "isolation-reload": {
    runs: ["merge"],
    covers: ["app/isolation-handoff", "app/register-sw", "app/sw/"],
    url: "none",
  },
  "panel-numeric-control": {
    runs: ["merge"],
    covers: ["app/range-number-control", ...PANEL],
    modeFlag: null,
    only: "sw",
  },
  "ready-made-scenes": {
    runs: ["merge"],
    covers: [
      "app/preset-",
      "examples/presets-scenes",
      "examples/presets-tables",
    ],
  },
  "scene-restore": {
    runs: ["merge"],
    covers: [
      "app/address-scenes",
      "app/address-view",
      "app/cloud-",
      "points/cloud-",
      "app/collection",
      "app/edit-session",
      "app/gallery-panel",
      "app/history",
      "app/live-document",
      "app/scene-navigation",
      "app/scene-restore",
      "app/scene-snapshot",
    ],
  },
  "shared-link": {
    runs: ["merge"],
    covers: [
      "app/address-scenes",
      "app/describe",
      "app/isolation-handoff",
      "app/load-hints",
      "app/opened-link",
      "app/persist",
    ],
  },
  "surface-camera-keep": {
    runs: ["merge"],
    covers: [
      "view/camera-tween",
      "app/live-camera",
      "view/orbit",
      "app/surface-session",
      "app/timeline-play",
    ],
    modeFlag: null,
    only: "sw",
    url: "positional",
  },
  "surface-engines": {
    runs: ["merge"],
    covers: [...COMPUTE, ...WEBGL, "distance/surface-de", "bounds/surface-de"],
    modeFlag: null,
    only: "sw",
  },
  "surface-fallback": {
    runs: ["merge"],
    covers: [
      "browser/render-backend",
      "app/surface-door",
      "app/surface-eligibility",
      "app/surface-frames",
      "browser/webgpu-access",
    ],
    modeFlag: null,
    only: "sw",
    url: "positional",
  },
  "surface-light-guides": {
    runs: ["merge"],
    covers: [
      "app/light-guides",
      "app/surface-lighting-",
      "surface/surface-lighting-",
    ],
    modeFlag: null,
    only: "sw",
    url: "positional",
  },
  "surface-lighting-ui": {
    runs: ["merge"],
    covers: [
      "app/surface-lighting-",
      "surface/surface-lighting-",
      "distance/surface-lighting",
      "look/surface-lighting",
    ],
    modeFlag: "--display",
  },
  "surface-tier": {
    runs: ["merge"],
    covers: [
      "surface/render-tier",
      "surface/strip-",
      "surface/surface-scene-preview",
      "surface/surface-scene-strips",
      "surface/surface-scene-settle",
    ],
    modeFlag: null,
    only: "sw",
  },
  "swirl-glsl": {
    runs: ["merge"],
    covers: [
      "bounds/swirl-",
      "distance/swirl-",
      "shape/swirl-",
      "surface/surface-material",
    ],
    modeFlag: null,
    only: "sw",
    url: "none",
  },

  // ---- on a real graphics card, in the health check -------------------------
  "cinematic-lighting": {
    runs: ["card"],
    covers: [
      "app/surface-lighting-",
      "surface/surface-lighting-",
      "distance/surface-lighting",
      "look/surface-lighting",
    ],
    modeFlag: "--display",
  },
  "escape-family": {
    runs: ["card"],
    covers: [
      "app/formula-panel",
      "distance/bulb-de",
      "distance/escape-de",
      "examples/presets-escape",
      "distance/qjulia-de",
    ],
  },
  "final-swirl-radius": {
    runs: ["card"],
    covers: [
      "app/swirl-radius-control",
      "app/variation-",
      "bounds/swirl-",
      "distance/swirl-",
      "shape/swirl-",
    ],
    modeFlag: "--display",
  },
  finish: {
    runs: ["card"],
    covers: [
      "app/editor-material",
      "distance/surface-slots",
      "look/surface-finish",
    ],
  },
  "flame-adaptive": {
    runs: ["card"],
    covers: [
      "flame/flame-accum",
      "flame/flame-gpu",
      "flame/flame-worker",
      "flame/flame-adaptive",
      "flame/flame-gpu-adaptive",
    ],
    modeFlag: "--display",
  },
  "flame-teardown": {
    runs: ["card"],
    covers: ["flame/flame-gpu", "app/flame-session"],
    modeFlag: null,
    only: "x11",
    args: ["--toggles=12"],
  },
  glass: {
    runs: ["card"],
    covers: ["app/glass-", "glass/glass-", "glass/glass", "look/glass"],
  },
  "glass-controls": {
    runs: ["card"],
    covers: [
      "app/control-spec-glass",
      "app/glass-",
      "glass/glass-",
      "glass/glass",
      "look/glass",
    ],
  },
  "motion-export": {
    runs: ["card"],
    covers: [
      "app/clip-",
      "app/drift",
      "app/motion-export",
      "app/mp4-",
      "app/offline-export",
      "app/video-encode",
    ],
  },
  pattern: {
    runs: ["card"],
    covers: ["look/surface-pattern", "distance/surface-pattern", ...WEBGL],
  },
  "pattern.compute": {
    runs: ["card"],
    covers: ["look/surface-pattern", "distance/surface-pattern", ...COMPUTE],
  },
  "pattern-ui": {
    runs: ["card"],
    covers: [
      "app/editor-material",
      "look/surface-pattern",
      "distance/surface-pattern",
    ],
  },
  "scene-floor": {
    runs: ["card"],
    covers: [
      "app/control-spec-floor",
      "app/glass-room",
      "app/state-floor",
      "look/pentagrid-floor",
      "look/presentation-floor",
    ],
  },
  "solid-hierarchy": {
    runs: ["card"],
    covers: ["solid/solid-", "app/solid-", "solid/voxel-", "solid/voxel"],
    modeFlag: null,
    only: "x11",
    args: [
      "--driver=hardware",
      "--display=:0",
      "--fixtures=affine,nonlinear,stochastic,nonlinear4d",
    ],
  },
  "sphairahedron-family": {
    runs: ["card"],
    covers: [
      "app/sphairahedron-",
      "chaos/chamber-content",
      "shape/sphairahedron",
      "distance/sphairahedron",
      "chaos/sphairahedron",
    ],
  },
  "sphere-inversion-family": {
    runs: ["card"],
    covers: [
      "app/sphere-inversion-",
      "distance/sphere-inversion",
      "chaos/sphere-inversion",
      "shape/sphere-inversion",
    ],
  },
  "sphere-inversion-glass": {
    runs: ["card"],
    covers: [
      "look/finite-transport",
      "distance/sphere-inversion",
      "chaos/sphere-inversion",
      "shape/sphere-inversion",
      "look/surface-optics",
    ],
  },
  "sphere-inversion-presets": {
    runs: ["card"],
    covers: [
      "examples/presets-surface",
      "distance/sphere-inversion",
      "chaos/sphere-inversion",
      "shape/sphere-inversion",
    ],
  },
  "surface-4d-lift": {
    runs: ["card"],
    covers: ["view/four-d-", "distance/surface-de-4d", ...COMPUTE],
    modeFlag: "--display",
  },
  "surface-balloon-tint": {
    runs: ["card"],
    covers: ["bounds/balloon-", "distance/balloon-", ...COMPUTE, ...WEBGL],
    modeFlag: "--display",
  },
  "surface-chaos": {
    runs: ["card"],
    covers: ["app/xaos-", "chaos/chaos-game", ...COMPUTE, ...WEBGL],
  },
  "surface-dof": {
    runs: ["card"],
    covers: [
      "app/canvas-pick",
      "app/focus-picker",
      "app/surface-focus",
      "view/surface-focus",
    ],
    modeFlag: "--display",
  },
  "surface-emitter-only": {
    runs: ["card"],
    covers: [
      "app/shape-composer-panel",
      "chaos/chaos-game-emitters",
      "shape/condensation-de",
      "shape/shapes",
    ],
  },
  "surface-export-tile": {
    runs: ["card"],
    covers: ["browser/capture-cost", "app/still-export", "app/surface-picture"],
    modeFlag: "--display",
  },
  "surface-exposure": {
    runs: ["card"],
    covers: ["app/exposure", "app/surface-picture", "surface/surface-exposure"],
  },
  "surface-lattice": {
    runs: ["card"],
    covers: [...TILING, ...COMPUTE, ...WEBGL],
    modeFlag: "--display",
  },
  "surface-post": {
    runs: ["card"],
    covers: ["app/editor-affine", ...WEBGL],
    modeFlag: "--display",
  },
  "surface-real-light": {
    runs: ["card"],
    covers: [
      "browser/gpu-wait",
      "browser/job-pacer",
      "surface/real-light-",
      "surface/real-light",
    ],
  },
  "surface-schedule": {
    runs: ["card"],
    covers: ["app/composition-source", "app/schedule-", ...COMPUTE, ...WEBGL],
  },
  "surface-slab-4d": {
    runs: ["card"],
    covers: ["view/four-d-", "distance/surface-de-4d"],
    modeFlag: "--display",
  },
  "surface-swirl": {
    runs: ["card"],
    covers: [
      "bounds/swirl-",
      "distance/swirl-",
      "shape/swirl-",
      ...COMPUTE,
      ...WEBGL,
    ],
    modeFlag: "--display",
  },
  "surface-teardown": {
    runs: ["card"],
    covers: [
      "browser/gpu-wait",
      "surface/surface-compute",
      "app/surface-session",
    ],
    modeFlag: null,
    only: "x11",
    args: ["--lens", "--toggleId=__modeExit", "--toggles=20"],
  },
  "surface-tiled-slab": {
    runs: ["card"],
    covers: ["distance/surface-de-4d", ...TILING],
    modeFlag: "--display",
  },
  "surface-tiling": {
    runs: ["card"],
    covers: [...TILING, ...COMPUTE, ...WEBGL],
    modeFlag: "--display",
  },
  "surface-transport-invalidation": {
    runs: ["card"],
    covers: ["surface/surface-compute-transport", "look/finite-transport"],
    modeFlag: "--display",
  },
  "tiling-balloon": {
    runs: ["card"],
    covers: ["bounds/balloon-", "distance/balloon-", ...TILING],
    modeFlag: "--display",
  },
  "tiling-symmetry": {
    runs: ["card"],
    covers: [...TILING, "solid/solid-tiling-", "bounds/solid-tiling-"],
    modeFlag: "--display",
  },
  "tiling-ui": {
    runs: ["card"],
    covers: ["app/tiling-section", ...TILING],
  },
  // The Flame clips are judged on SwiftShader, where the Surface clips take a
  // quarter of an hour; those are the card's.
  "timeline-motion-block": {
    runs: ["merge", "card"],
    covers: [
      "app/block-",
      "app/flame-motion-block",
      "remix/morph-",
      "app/surface-block-",
      "app/surface-motion-block",
      "app/timeline",
      "remix/morph",
    ],
    swArgs: ["--only=flame"],
  },

  // ---- by a step of their own in ci.yml and deploy.yml ----------------------
  "live-4d-presets": {
    runs: ["ci"],
    covers: ["app/surface-eligibility", "examples/presets"],
  },
  "live-site": {
    runs: ["ci"],
    covers: ["app/register-sw", "app/sw/"],
    modeFlag: null,
    only: "sw",
    url: "positional",
  },
  "panel-contrast": {
    runs: ["ci"],
    covers: ["app/index.html", "app/style", ...PANEL],
    modeFlag: null,
  },
};

/** @param {BrowserCheck["runs"][number]} when */
export const checksThatRun = (when) =>
  Object.keys(GATES).filter((name) => GATES[name].runs.includes(when));
