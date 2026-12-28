/**
 * `npm run gate:affected`'s module-to-gate side table (the seventh
 * gate-velocity child): WHICH gates and harness sheets a changed file
 * EXERCISES, beyond what the import graph can see.
 *
 * WHY A HAND TABLE AT ALL: the verify gates drive the BUILT APP end-to-end —
 * a browser gate imports none of `src/`, so its import closure sees only its
 * own script-side helpers, while its verdict lives or dies on modules the
 * app loads at runtime. The import closure (computed per entry by the tool
 * over both trees) carries the scripts-side half automatically; this table
 * carries the app-side half, one entry per gate/sheet.
 *
 * THE UPDATE RULE — the preset side tables' discipline: **adding a gate or
 * sheet means adding its entry in the SAME change.** An unlisted script is
 * not silently skipped — the tool reports every unlisted gate/sheet it finds
 * on disk as an `unmapped` warning and, because unmapped could mean
 * anything, treats every changed `src/` module as affecting it
 * (conservative by construction; see `affectedForChanged`). Editing what a
 * gate exercises — wiring it to a new subsystem, moving its scenario —
 * updates the entry's `modules` in the same commit. The cost class moves
 * with the gate: a gate wired to the frame cache or given a fast tier
 * graduates to `cache-eligible` in the wiring commit.
 *
 * THE COVERAGE SEMANTICS, stated so an entry can be judged: `modules` maps
 * what the gate's VERDICT exercises — the subsystems whose change can flip
 * the gate's answer (its drives, its asserts, the renderers its scenarios
 * run) — NOT everything the app happens to load. It errs INCLUSIVE within
 * that: when a gate's verdict could plausibly move, the module belongs here.
 * Boot-spine modules (`APP_SPINE_MODULES` — the app's entry, scene, state,
 * persistence, the SW bootstrap) sit OUTSIDE the per-entry lists: they are
 * every browser gate's substrate, and one change there marks every gate,
 * which a per-entry `src/app/` prefix would otherwise state sixty-five
 * times. What the roster does NOT claim: because the frame cache keys on
 * bundle bytes, every `src/` edit re-renders every gate's frames — that is
 * the cache's invalidation cadence, not this roster's question. The roster
 * answers "whose VERDICT can my tree flip", the cache answers "what will
 * re-render", and the two are different questions on purpose.
 *
 * Pure and DOM-free (`legend-spec.ts`'s pattern), so matching is tested
 * without spawning anything; the closures are the tool's job.
 */

export interface GateMapEntry {
  /** The script's roster name: `scripts/<name>.verify.mjs` for gates,
   * `scripts/<name>.harness.ts` for sheets. */
  name: string;
  kind: "gate" | "sheet";
  /** The cost class the runner conventions consume: `cache-eligible` —
   * wired to the frame cache and/or a `--tier=fast` mode, the class a
   * background pre-warm could legally take (CPU/SwiftShader-class work
   * only); `full-render` — renders fully, never cached today; `lifecycle` —
   * measures the SESSION (timings, teardown, trusted interaction, a live
   * deployment): never cached, never backgrounded, the machine-quiet rule's
   * own class. */
  cost: "cache-eligible" | "full-render" | "lifecycle";
  /** Repo paths (exact) or prefixes ending in `/` or `*` whose change can
   * flip this entry's verdict. The entry's own import closure rides beside
   * this — list only what the closure cannot see. */
  modules: string[];
}

/** The control panel: `ui.ts` and the views it composes. */
const PANEL_VIEWS = [
  "src/app/color-rows.ts",
  "src/app/help-box.ts",
  "src/app/legend-view.ts",
  "src/app/mode-switch.ts",
  "src/app/output-panel.ts",
  "src/app/panel-dialogs.ts",
  "src/app/preset-menu.ts",
  "src/app/progress-view.ts",
  "src/app/renderer-sections.ts",
  "src/app/scalar-controls.ts",
  "src/app/scene-file-actions.ts",
  "src/app/scene-rows.ts",
  "src/app/subject-sections.ts",
  "src/app/tiling-section.ts",
  "src/app/timeline-view.ts",
  "src/app/toast.ts",
  "src/app/transform-list.ts",
  "src/app/ui-handlers.ts",
  "src/app/view-rows.ts",
  "src/app/ui.ts",
] as const;

const COMPUTE_RENDERER = [
  "src/app/surface-compute.ts",
  "src/app/surface-compute-batches.ts",
  "src/app/surface-compute-bindings.ts",
  "src/app/surface-compute-clock.ts",
  "src/app/surface-compute-commands.ts",
  "src/app/surface-compute-frame-buffers.ts",
  "src/app/surface-compute-frame-choices.ts",
  "src/app/surface-compute-frame-transport.ts",
  "src/app/surface-compute-layouts.ts",
  "src/app/surface-compute-pins.ts",
  "src/app/surface-compute-plan.ts",
  "src/app/surface-compute-raster.ts",
  "src/app/surface-compute-readback.ts",
  "src/app/surface-compute-real-light.ts",
  "src/app/surface-compute-results.ts",
  "src/app/surface-compute-sample-job.ts",
  "src/app/surface-compute-samples.ts",
  "src/app/surface-compute-setup.ts",
  "src/app/surface-compute-submissions.ts",
  "src/app/surface-compute-system.ts",
  "src/app/surface-compute-tables.ts",
  "src/app/surface-compute-target.ts",
  "src/app/surface-compute-timing.ts",
  "src/app/surface-compute-types.ts",
  "src/app/surface-compute-schedule.ts",
  "src/app/surface-compute-sweep.ts",
  "src/app/surface-compute-transport.ts",
  "src/app/surface-compute-uniforms.ts",
];

/** The Flame render worker's session and its parts. */
const FLAME_WORKER = [
  "src/app/flame-worker-core.ts",
  "src/app/flame-worker-protocol.ts",
  "src/app/flame-worker-scene.ts",
  "src/app/flame-worker-display.ts",
  "src/app/flame-backend-selection.ts",
  "src/app/flame-accum-backend.ts",
  "src/app/flame-accum-budget.ts",
] as const;

/** The Flame worker's WebGPU backend and its parts. */
const FLAME_GPU_BACKEND = [
  "src/app/flame-gpu-backend.ts",
  "src/app/flame-gpu-program.ts",
  "src/app/flame-gpu-resources.ts",
  "src/app/flame-gpu-adaptive-pass.ts",
] as const;

/** The CPU flame: the accumulator, its histogram and the display stages. */
const FLAME_CPU = [
  "src/fractal/flame.ts",
  "src/fractal/flame-adaptive.ts",
  "src/fractal/flame-downsample.ts",
  "src/fractal/flame-histogram.ts",
  "src/fractal/flame-tonemap.ts",
] as const;

/** The 3D Surface estimator: the import path and the modules it re-exports
 * or dispatches to. */
const SURFACE_DE = [
  "src/fractal/surface-de.ts",
  "src/fractal/surface-de-bounds.ts",
  "src/fractal/surface-de-build.ts",
  "src/fractal/surface-de-carriers.ts",
  "src/fractal/surface-de-certificate.ts",
  "src/fractal/surface-de-descent.ts",
  "src/fractal/surface-de-fold.ts",
  "src/fractal/surface-de-inverses.ts",
  "src/fractal/surface-de-lens.ts",
  "src/fractal/surface-de-query.ts",
  "src/fractal/surface-de-stamps.ts",
  "src/fractal/surface-de-state.ts",
  "src/fractal/surface-de-transforms.ts",
];

/** Its 4D twin. */
const SURFACE_DE_4D = [
  "src/fractal/surface-de-4d.ts",
  "src/fractal/surface-de-bounds-4d.ts",
  "src/fractal/surface-de-build-4d.ts",
  "src/fractal/surface-de-carriers-4d.ts",
  "src/fractal/surface-de-certificate-4d.ts",
  "src/fractal/surface-de-descent-4d.ts",
  "src/fractal/surface-de-fold-4d.ts",
  "src/fractal/surface-de-inverses-4d.ts",
  "src/fractal/surface-de-lens-4d.ts",
  "src/fractal/surface-de-query-4d.ts",
  "src/fractal/surface-de-refined-4d.ts",
  "src/fractal/surface-de-stamps-4d.ts",
  "src/fractal/surface-de-state-4d.ts",
  "src/fractal/surface-de-transforms-4d.ts",
];

/** The WebGL Surface tracers, 3D and 4D: the two import paths and the
 * surface-material-*.ts modules they re-export (GLSL, variant assembly,
 * materials and installs). */
const SURFACE_GL = ["src/app/surface-material*"] as const;

const TRANSFORM_EDITOR = [
  "src/app/transform-editor.ts",
  "src/app/shape-composer-panel.ts",
  "src/app/surface-slots.ts",
  "src/app/editor-*",
  "src/app/map-editor.ts",
  "src/app/transform-edits.ts",
] as const;

const VARIATION_EDITOR = [
  ...TRANSFORM_EDITOR,
  "src/app/variation-fields.ts",
  "src/app/variation-rows.ts",
  "src/app/variation-picker.ts",
  "src/app/variation-surface-probe.ts",
  "src/fractal/variation-catalog.ts",
] as const;

/** Every browser gate's substrate: the app boots through these, so a change
 * to one marks every gate. Sheets (CPU harnesses) are immune — they import
 * what they run, and their closures say so. */
export const APP_SPINE_MODULES: readonly string[] = [
  "src/app/main.ts",
  // Parts of the application that main.ts held until they got their own module.
  "src/app/balloon-inflate.ts",
  "src/app/cloud-arrival.ts",
  "src/app/compose-shows.ts",
  "src/app/describe-session.ts",
  "src/app/export-handlers.ts",
  "src/app/flame-balloon-snapshot.ts",
  "src/app/picture-scene-veil.ts",
  "src/app/surface-diagnostics.ts",
  "src/app/subject-edits.ts",
  "src/app/view-handlers.ts",
  "src/app/browser-queries.ts",
  "src/app/canvas-gestures.ts",
  "src/app/compose-editing.ts",
  "src/app/compose-panel.ts",
  "src/app/compose-renderers.ts",
  "src/app/compose-surface.ts",
  "src/app/control-effects.ts",
  "src/app/document-edits.ts",
  "src/app/live-document.ts",
  "src/app/page-events.ts",
  "src/app/page-notices.ts",
  "src/app/panel-refresh.ts",
  "src/app/software-renderer-note.ts",
  "src/app/startup.ts",
  "src/app/frame-loop.ts",
  "src/app/renderer-eligibility.ts",
  "src/app/scalar-edit.ts",
  "src/app/state-probes.ts",
  "src/app/surface-focus-control.ts",
  "src/app/surface-lighting-handlers.ts",
  "src/app/scene.ts",
  "src/app/solid-scene.ts",
  "src/app/solid-placement.ts",
  // Every gate boots a scene, restores its document and runs the frame loop.
  "src/app/app-clock.ts",
  "src/app/build-showcase.ts",
  "src/app/points-cloud.ts",
  "src/app/points-generation.ts",
  "src/app/live-camera.ts",
  "src/app/live-view.ts",
  "src/app/panel-inset.ts",
  "src/app/render-progress.ts",
  "src/app/scene-assets.ts",
  "src/app/scene-backdrop.ts",
  "src/app/scene-navigation.ts",
  "src/app/scene-restore.ts",
  "src/app/surface-scene.ts",
  "src/app/state.ts",
  "src/app/state-composition.ts",
  "src/app/state-floor.ts",
  "src/app/state-initial.ts",
  "src/app/state-look.ts",
  "src/app/state-model.ts",
  "src/app/state-params.ts",
  "src/app/state-renderers.ts",
  "src/app/state-subjects.ts",
  "src/app/state-view.ts",
  "src/app/state-xaos.ts",
  "src/app/persist*",
  "src/app/scene-snapshot.ts",
  "src/app/register-sw.ts",
  "src/app/render-backend.ts",
  "src/app/constants.ts",
  "src/app/render-session.ts",
  "src/app/renderer-switch.ts",
  "src/app/interactions.ts",
  "src/app/sw/sw.ts",
  "src/app/index.html",
  "src/app/style.css",
];

/** The map's own machinery and the runner's: a change here can move every
 * answer at once, so it marks everything (the CI selector's
 * SELECTION_MACHINERY precedent — a commit that edits what may be skipped
 * should not also be the commit that skips). */
export const GATE_MAP_MACHINERY: readonly string[] = [
  "scripts/gate-map.ts",
  "scripts/gate-affected.mjs",
  "scripts/verify.mjs",
  "scripts/lib/verify-plan.mjs",
  "scripts/lib/gate-registry.mjs",
  "scripts/lib/gate-handoff.mjs",
];

/** The table. Grouped by family; the per-entry comment carries the one-line
 * WHY for any non-obvious module list. */
export const GATE_MAP: GateMapEntry[] = [
  {
    name: "glass",
    kind: "gate",
    cost: "lifecycle",
    modules: [
      "src/app/progress-view.ts",
      "src/app/download.ts",
      "src/app/flame-session.ts",
      "src/app/glass-session.ts",
      "src/app/still-export.ts",
      "src/app/worker-host.ts",
      "src/app/glass-compute.ts",
      "src/app/glass-device.ts",
      "src/app/glass-source.ts",
      "src/app/glass-view.ts",
      "src/app/control-spec*",
      "src/app/panel-applicability.ts",
      "src/app/preset-load.ts",
      "src/app/preset-background.ts",
      "src/app/timeline.ts",
      ...PANEL_VIEWS,
      "src/fractal/flame-gpu*",
      "src/fractal/glass.ts",
      "src/fractal/glass-core.ts",
      "src/fractal/glass-formula.ts",
      "src/fractal/glass-gpu.ts",
      "src/fractal/glass-optics.ts",
      "src/fractal/pentagrid-floor.ts",
      "src/fractal/presets*",
    ],
  },
  {
    // The controls Glass shares with the other renderers, in exact and
    // rounded Glass (3D and 4D): placed lights left out of exact glass.
    name: "glass-controls",
    kind: "gate",
    cost: "lifecycle",
    modules: [
      "src/app/progress-view.ts",
      "src/app/download.ts",
      "src/app/glass-session.ts",
      "src/app/still-export.ts",
      "src/app/surface-scene*",
      "src/app/control-spec*",
      "src/app/glass-compute.ts",
      "src/app/glass-device.ts",
      "src/app/glass-source.ts",
      "src/app/glass-view.ts",
      "src/app/panel-applicability.ts",
      "src/app/state*",
      ...COMPUTE_RENDERER,
      "src/app/surface-optics-backend.ts",
      ...PANEL_VIEWS,
      "src/fractal/glass-core.ts",
      "src/fractal/glass-formula.ts",
      "src/fractal/glass-gpu.ts",
      "src/fractal/glass-optics.ts",
    ],
  },
  {
    // The scene's one floor: authored in Solid, read off what Solid,
    // Surface and Glass are each handed, Sealed, edited from Glass, link
    // reload, and a saved pair of floors kept and joined (3D and 4D).
    name: "scene-floor",
    kind: "gate",
    cost: "lifecycle",
    modules: [
      "src/app/progress-view.ts",
      "src/app/download.ts",
      "src/app/glass-session.ts",
      "src/app/scene-library.ts",
      "src/app/solid-session.ts",
      "src/app/still-export.ts",
      "src/app/surface-scene*",
      "src/app/thumbnail-patch.ts",
      "src/app/worker-host.ts",
      "src/app/state*",
      "src/app/persist*",
      "src/app/scene-snapshot.ts",
      "src/app/control-spec*",
      "src/app/panel-applicability.ts",
      "src/app/preset-load.ts",
      "src/app/scene-rows.ts",
      ...PANEL_VIEWS,
      "src/app/glass-view.ts",
      "src/app/scene.ts",
      "src/app/voxel-material.ts",
      "src/app/voxel-shader*",
      ...SURFACE_GL,
      "src/fractal/glass-optics.ts",
      "src/fractal/glass-gpu.ts",
      "src/fractal/pentagrid-floor.ts",
      "src/fractal/presentation-floor.ts",
    ],
  },
  {
    // The flame background against the live view, the panel and the
    // saved PNG (3D and 4D).
    name: "flame-backdrop-view",
    kind: "gate",
    cost: "lifecycle",
    modules: [
      "src/app/picture-scene.ts",
      "src/app/download.ts",
      "src/app/flame-session.ts",
      "src/app/still-export.ts",
      "src/app/worker-host.ts",
      "src/app/flame-backdrop-generator.ts",
      "src/app/scene.ts",
    ],
  },
  {
    // What is left of the picture when the browser's graphics process dies:
    // Points, Flame and Glass, 3D and 4D.
    name: "graphics-loss",
    kind: "gate",
    cost: "lifecycle",
    modules: [
      "src/app/points-scene*",
      "src/app/guide-scene.ts",
      "src/app/picture-scene.ts",
      "src/app/flame-session.ts",
      "src/app/glass-session.ts",
      "src/app/solid-session.ts",
      "src/app/surface-scene*",
      "src/app/worker-host.ts",
      ...FLAME_WORKER,
      "src/app/glass-compute.ts",
      "src/app/glass-device.ts",
      "src/app/scene.ts",
      ...SURFACE_GL,
    ],
  },
  // ---- The frame cache's wired gates (the third child) --------------------
  {
    name: "surface-repro",
    kind: "gate",
    cost: "cache-eligible",
    modules: [
      "src/app/surface-scene*",
      ...SURFACE_DE,
      "src/fractal/surface-de-gpu*",
      ...COMPUTE_RENDERER,
      "src/app/surface-grid.ts",
      "src/app/resolution-governor.ts",
      ...SURFACE_GL,
    ],
  },
  {
    name: "finish",
    kind: "gate",
    cost: "cache-eligible",
    modules: [
      "src/app/surface-scene*",
      ...SURFACE_DE,
      "src/fractal/surface-de-gpu*",
      "src/fractal/surface-finish.ts",
      "src/fractal/surface-pattern.ts",
      "src/app/surface-slots.ts",
      ...COMPUTE_RENDERER,
      ...SURFACE_GL,
    ],
  },
  {
    name: "sphere-inversion-family",
    kind: "gate",
    cost: "cache-eligible",
    modules: [
      "src/app/progress-view.ts",
      "src/app/download.ts",
      "src/app/still-export.ts",
      "src/app/surface-scene*",
      "src/fractal/sphere-inversion.ts",
      "src/fractal/sphere-inversion-de.ts",
      "src/fractal/sphere-inversion-de-4d.ts",
      "src/fractal/surface-de-gpu*",
      ...COMPUTE_RENDERER,
      "src/app/sphere-inversion-controls.ts",
      "src/app/subject-sections.ts",
      ...PANEL_VIEWS,
      ...SURFACE_GL,
    ],
  },
  {
    name: "sphairahedron-family",
    kind: "gate",
    cost: "cache-eligible",
    modules: [
      "src/app/progress-view.ts",
      "src/app/surface-scene*",
      "src/fractal/sphairahedron*",
      "src/fractal/surface-de-gpu*",
      ...COMPUTE_RENDERER,
      "src/app/sphairahedron-controls.ts",
      "src/fractal/presets*",
      "src/app/subject-sections.ts",
      ...PANEL_VIEWS,
      ...SURFACE_GL,
    ],
  },
  {
    name: "surface-4d-lift",
    kind: "gate",
    cost: "cache-eligible",
    modules: [
      "src/app/surface-scene*",
      ...SURFACE_DE_4D,
      "src/fractal/surface-de-gpu*",
      ...COMPUTE_RENDERER,
      "src/app/four-d-view.ts",
    ],
  },
  {
    name: "surface-slab-4d",
    kind: "gate",
    cost: "cache-eligible",
    modules: [
      "src/app/download.ts",
      "src/app/still-export.ts",
      "src/app/surface-scene*",
      ...SURFACE_DE_4D,
      "src/fractal/surface-de-gpu*",
      ...COMPUTE_RENDERER,
      "src/app/four-d-view.ts",
    ],
  },
  // The live-deployment gate class: never cached, never backgrounded —
  // its default target is the deployed origin and its engine question is
  // a measurement.
  {
    name: "live-4d-presets",
    kind: "gate",
    cost: "lifecycle",
    modules: [
      "src/app/surface-scene*",
      "src/fractal/presets*",
      ...COMPUTE_RENDERER,
      "src/app/surface-eligibility*",
    ],
  },
  // ---- The fast tier's other gates ----------------------------------------
  {
    name: "surface-4d",
    kind: "gate",
    cost: "cache-eligible",
    modules: [
      "src/app/surface-scene*",
      ...SURFACE_DE_4D,
      "src/fractal/surface-material-4d.ts",
      ...SURFACE_GL,
      ...COMPUTE_RENDERER,
      "src/app/four-d-view.ts",
    ],
  },
  // ---- Surface descent family (3D) ----------------------------------------
  {
    name: "surface-fold",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/surface-scene*",
      ...SURFACE_DE,
      "src/fractal/surface-de-gpu*",
      ...COMPUTE_RENDERER,
      ...SURFACE_GL,
    ],
  },
  {
    name: "surface-swirl",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/surface-scene*",
      ...SURFACE_DE,
      "src/fractal/swirl-lens.ts",
      "src/fractal/surface-de-gpu*",
      ...COMPUTE_RENDERER,
    ],
  },
  {
    name: "surface-swirl-stride-control",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/surface-scene*",
      ...SURFACE_DE,
      "src/fractal/swirl-lens.ts",
      ...COMPUTE_RENDERER,
    ],
  },
  {
    name: "final-swirl-radius",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/progress-view.ts",
      "src/app/surface-scene*",
      ...SURFACE_DE,
      "src/fractal/swirl-lens.ts",
      ...VARIATION_EDITOR,
      ...PANEL_VIEWS,
      ...COMPUTE_RENDERER,
    ],
  },
  {
    name: "surface-chaos",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/surface-scene*",
      "src/fractal/chaos-game*",
      ...SURFACE_DE,
      "src/fractal/surface-de-gpu*",
      ...COMPUTE_RENDERER,
      ...SURFACE_GL,
    ],
  },
  {
    name: "surface-schedule",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/composition-source.ts",
      "src/app/schedule-editor.ts",
      "src/app/schedule-panel.ts",
      "src/app/surface-scene*",
      "src/fractal/chaos-game*",
      ...SURFACE_DE,
      "src/fractal/surface-de-gpu*",
      ...COMPUTE_RENDERER,
      ...SURFACE_GL,
    ],
  },
  {
    name: "surface-emitter-only",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/surface-scene*",
      "src/fractal/chaos-game*",
      "src/fractal/shapes.ts",
      ...SURFACE_DE,
      ...COMPUTE_RENDERER,
      ...SURFACE_GL,
    ],
  },
  {
    name: "surface-balloon-tint",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/surface-scene*",
      "src/fractal/balloon-de.ts",
      ...SURFACE_DE,
      "src/fractal/surface-de-gpu*",
      ...COMPUTE_RENDERER,
      ...SURFACE_GL,
    ],
  },
  {
    name: "surface-dof",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/progress-view.ts",
      "src/app/download.ts",
      "src/app/still-export.ts",
      "src/app/surface-scene*",
      "src/fractal/surface-de-gpu*",
      ...COMPUTE_RENDERER,
      ...PANEL_VIEWS,
      ...SURFACE_GL,
    ],
  },
  {
    name: "surface-export-tile",
    kind: "gate",
    cost: "cache-eligible",
    modules: [
      "src/app/output-panel.ts",
      "src/app/download.ts",
      "src/app/still-export.ts",
      "src/app/surface-scene*",
      "src/fractal/surface-de-gpu*",
      ...COMPUTE_RENDERER,
      "src/app/capture-cost.ts",
      "src/app/export-progress.ts",
      ...SURFACE_GL,
    ],
  },
  {
    name: "surface-preview-completion",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/surface-scene*",
      "src/app/render-tier.ts",
      "src/app/strip-planner.ts",
      ...COMPUTE_RENDERER,
      "src/app/viewer-prefs.ts",
    ],
  },
  {
    name: "surface-tier",
    kind: "gate",
    cost: "lifecycle",
    modules: [
      "src/app/surface-scene*",
      "src/app/render-tier.ts",
      "src/app/strip-planner.ts",
      "src/app/viewer-prefs.ts",
    ],
  },
  {
    name: "surface-fallback",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/progress-view.ts",
      "src/app/surface-scene*",
      ...SURFACE_GL,
      ...COMPUTE_RENDERER,
      "src/app/scene-rows.ts",
      ...PANEL_VIEWS,
    ],
  },
  {
    name: "surface-post",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/surface-scene*",
      ...SURFACE_DE,
      ...SURFACE_GL,
      "src/fractal/surface-de-gpu*",
    ],
  },
  {
    name: "surface-light-guides",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/points-scene*",
      "src/app/guide-scene.ts",
      "src/app/surface-scene*",
      "src/fractal/surface-lighting.ts",
      "src/fractal/surface-de-gpu*",
      "src/app/light-guides.ts",
      ...COMPUTE_RENDERER,
      ...SURFACE_GL,
    ],
  },
  {
    // Where the camera sits at each forward Surface session entry: SESSION
    // behaviour (the entry's fit, a Points round trip, a timeline leg's pose
    // glide), not frames, so it is never cached. The fit radius reads the
    // escape estimator's bounding ball.
    name: "surface-camera-keep",
    kind: "gate",
    cost: "lifecycle",
    modules: [
      "src/app/surface-scene*",
      "src/app/camera-tween.ts",
      "src/app/orbit.ts",
      "src/app/load-hints.ts",
      "src/app/timeline.ts",
      "src/app/timeline-player.ts",
      "src/fractal/escape-de.ts",
    ],
  },
  {
    name: "surface-lighting-ui",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/progress-view.ts",
      ...TRANSFORM_EDITOR,
      "src/app/surface-scene*",
      "src/fractal/surface-lighting.ts",
      ...PANEL_VIEWS,
      ...COMPUTE_RENDERER,
      ...SURFACE_GL,
    ],
  },
  {
    name: "cinematic-lighting",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/download.ts",
      "src/app/still-export.ts",
      "src/app/surface-scene*",
      "src/fractal/surface-lighting.ts",
      "src/fractal/surface-de-gpu*",
      ...COMPUTE_RENDERER,
      ...SURFACE_GL,
    ],
  },
  {
    // The camera exposure, a present-time step: recolor without a trace, the
    // shader's curve against the CPU's (Save PNG), bands, a clip, both
    // engines (3D and 4D).
    name: "surface-exposure",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/download.ts",
      "src/app/still-export.ts",
      "src/app/surface-scene*",
      "src/fractal/surface-exposure.ts",
      "src/fractal/surface-lighting.ts",
      ...COMPUTE_RENDERER,
      "src/app/surface-lighting-controls.ts",
      ...SURFACE_GL,
    ],
  },
  {
    // Real light: on and off, exposure, reload, saved pictures, a moving view,
    // a clip, the refusal without WebGPU, and the distance to exact light (3D
    // and 4D).
    name: "surface-real-light",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/output-panel.ts",
      "src/app/download.ts",
      "src/app/still-export.ts",
      "src/app/surface-scene*",
      "src/fractal/block-de.ts",
      "src/fractal/real-light.ts",
      "src/fractal/real-light-gpu*",
      "src/fractal/real-light-cells.ts",
      "src/fractal/surface-de-gpu*",
      "src/fractal/surface-exposure.ts",
      "src/app/real-light-*",
      "src/app/render-tier.ts",
      "src/app/motion-export.ts",
      "src/app/job-pacer.ts",
      "src/app/gpu-wait.ts",
      ...COMPUTE_RENDERER,
      "src/app/surface-lighting-controls.ts",
      ...SURFACE_GL,
    ],
  },
  {
    // The preset menu's ready-made scenes: opened as authored, finished, the
    // preset after one, Undo, a tall screen and no WebGPU (3D and 4D).
    name: "ready-made-scenes",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/progress-view.ts",
      "src/app/surface-scene*",
      "src/app/background.ts",
      "src/app/load-hints.ts",
      "src/app/preset-load.ts",
      "src/app/preset-view.ts",
      "src/app/real-light-compute.ts",
      "src/app/rotor4.ts",
      ...COMPUTE_RENDERER,
      "src/app/surface-eligibility*",
      "src/app/surface-lighting-starters.ts",
      ...PANEL_VIEWS,
      "src/fractal/presets*",
      "src/fractal/real-light.ts",
      "src/fractal/real-light-gpu*",
      ...SURFACE_GL,
    ],
  },
  {
    // The Evolve dialog through its own controls (3D and 4D).
    name: "evolution-lab",
    kind: "gate",
    cost: "lifecycle",
    modules: [
      "src/app/progress-view.ts",
      "src/app/dialog-focus.ts",
      "src/app/gallery-panel.ts",
      ...PANEL_VIEWS,
      "src/app/scene-library.ts",
      "src/app/surface-scene*",
      "src/app/thumbnail-patch.ts",
      "src/app/collection.ts",
      "src/app/cloud-request.ts",
      "src/app/evolution-*",
      "src/app/history.ts",
      "src/app/picture-view.ts",
      "src/app/point-raster.ts",
      "src/app/points-look.ts",
      "src/app/points-picture.ts",
      "src/app/surface-picture*",
      "src/fractal/mutate-*",
    ],
  },
  {
    // The boxes and lines around the cloud in Points, and what they stay
    // through (3D and 4D).
    name: "guides",
    kind: "gate",
    cost: "lifecycle",
    modules: [
      ...TRANSFORM_EDITOR,
      "src/app/points-scene*",
      "src/app/guide-scene.ts",
      "src/app/four-d-view.ts",
      "src/app/guides.ts",
      "src/app/history.ts",
      "src/app/rotor4.ts",
      "src/app/subject-guides.ts",
      "src/fractal/polytopes.ts",
      "src/fractal/presets*",
      "src/fractal/project4.ts",
      "src/fractal/sphairahedron*",
    ],
  },
  {
    // Undo, Redo, the collection and a changed address: the scene and the view
    // each brings back (3D and 4D).
    name: "scene-restore",
    kind: "gate",
    cost: "lifecycle",
    modules: [
      "src/app/progress-view.ts",
      "src/app/gallery-panel.ts",
      "src/app/dialog-focus.ts",
      ...TRANSFORM_EDITOR,
      "src/app/flame-session.ts",
      "src/app/scene-library.ts",
      "src/app/surface-scene*",
      "src/app/thumbnail-patch.ts",
      "src/app/worker-host.ts",
      "src/app/address-scenes.ts",
      "src/app/cloud-generator.ts",
      "src/app/collection.ts",
      "src/app/edit-session.ts",
      "src/app/four-d-view.ts",
      "src/app/history.ts",
      "src/app/load-hints.ts",
      "src/app/orbit.ts",
      "src/app/regen-scheduler.ts",
      "src/app/rotor4.ts",
      "src/app/transform-edit-effects.ts",
      "src/app/legend-view.ts",
      "src/app/toast.ts",
      "src/app/transform-list.ts",
      ...PANEL_VIEWS,
    ],
  },
  {
    // What a link does for whoever opens it: the renderer it asks for, the view
    // that stands still, a close-up that stays one (3D and 4D).
    name: "shared-link",
    kind: "gate",
    cost: "lifecycle",
    modules: [
      "src/app/progress-view.ts",
      "src/app/flame-session.ts",
      "src/app/glass-session.ts",
      "src/app/scene-library.ts",
      "src/app/solid-session.ts",
      "src/app/surface-scene*",
      "src/app/thumbnail-patch.ts",
      "src/app/worker-host.ts",
      "src/app/address-scenes.ts",
      "src/app/four-d-view.ts",
      "src/app/isolation-handoff.ts",
      "src/app/load-hints.ts",
      "src/app/opened-link.ts",
      "src/app/orbit.ts",
      "src/app/persist*",
      "src/app/scene-snapshot.ts",
      "src/app/register-sw.ts",
      "src/app/surface-compute-reprobe.ts",
      "src/app/legend-view.ts",
      "src/app/toast.ts",
      "src/app/transform-list.ts",
      ...PANEL_VIEWS,
      "src/app/viewer-prefs.ts",
    ],
  },
  {
    name: "surface-transport-invalidation",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/surface-scene*",
      "src/fractal/surface-de-gpu*",
      "src/fractal/finite-transport-work.ts",
      ...COMPUTE_RENDERER,
    ],
  },
  {
    name: "swirl-glsl",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/surface-scene*",
      ...SURFACE_DE,
      "src/fractal/swirl-lens.ts",
      ...SURFACE_GL,
    ],
  },
  {
    name: "ground-plane",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/progress-view.ts",
      "src/app/surface-scene*",
      "src/fractal/surface-de-gpu*",
      ...SURFACE_GL,
      ...COMPUTE_RENDERER,
      "src/app/scene-rows.ts",
      ...PANEL_VIEWS,
    ],
  },
  {
    name: "surface-lattice",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/surface-scene*",
      "src/fractal/tiling.ts",
      "src/fractal/tiling-de.ts",
      "src/fractal/surface-de-gpu*",
      ...COMPUTE_RENDERER,
      ...SURFACE_GL,
    ],
  },
  {
    name: "surface-tiled-slab",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/surface-scene*",
      ...SURFACE_DE_4D,
      "src/fractal/tiling.ts",
      "src/fractal/surface-de-gpu*",
      ...COMPUTE_RENDERER,
    ],
  },
  // ---- Escape-time / bulb family ------------------------------------------
  {
    name: "escape-family",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/progress-view.ts",
      "src/app/surface-scene*",
      "src/fractal/escape-de.ts",
      "src/fractal/escape-de-4d.ts",
      "src/fractal/bulb-de.ts",
      "src/fractal/qjulia-de.ts",
      "src/fractal/surface-de-gpu*",
      ...COMPUTE_RENDERER,
      "src/app/subject-sections.ts",
      ...PANEL_VIEWS,
      ...SURFACE_GL,
    ],
  },
  // ---- Tiling family -------------------------------------------------------
  {
    name: "tiling-symmetry",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/fractal/tiling.ts",
      "src/fractal/tiling-de.ts",
      "src/fractal/chaos-game*",
    ],
  },
  {
    name: "tiling-ui",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/progress-view.ts",
      "src/fractal/tiling.ts",
      "src/app/subject-sections.ts",
      "src/app/tiling-section.ts",
      ...PANEL_VIEWS,
      "src/app/control-spec*",
    ],
  },
  {
    name: "tiling-balloon",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/surface-scene*",
      "src/fractal/tiling.ts",
      "src/fractal/balloon-de.ts",
      ...COMPUTE_RENDERER,
      ...SURFACE_GL,
    ],
  },
  {
    name: "lattice-presentation",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/surface-scene*",
      "src/fractal/tiling.ts",
      "src/fractal/lattice-march.ts",
      ...COMPUTE_RENDERER,
      ...SURFACE_GL,
    ],
  },
  // ---- Sphere-inversion extras ---------------------------------------------
  {
    name: "sphere-inversion-glass",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/glass-session.ts",
      "src/app/surface-scene*",
      "src/app/surface-optics-backend.ts",
      "src/fractal/sphere-inversion.ts",
      "src/fractal/surface-optics.ts",
      "src/fractal/surface-de-gpu*",
      ...COMPUTE_RENDERER,
    ],
  },
  {
    name: "sphere-inversion-presets",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/progress-view.ts",
      "src/fractal/sphere-inversion.ts",
      "src/fractal/sphere-inversion-de.ts",
      "src/fractal/sphere-inversion-de-4d.ts",
      "src/fractal/presets*",
      "src/app/subject-sections.ts",
      ...PANEL_VIEWS,
    ],
  },
  // ---- Flame family ----------------------------------------------------------
  {
    name: "flame-adaptive",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/flame-session.ts",
      "src/app/worker-host.ts",
      ...FLAME_CPU,
      ...FLAME_WORKER,
      ...FLAME_GPU_BACKEND,
    ],
  },
  {
    name: "flame-tiling-symmetry-noise",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/flame-session.ts",
      "src/app/worker-host.ts",
      "src/fractal/chaos-game*",
      ...FLAME_CPU,
      "src/fractal/point-tiling*",
      ...FLAME_WORKER,
    ],
  },
  {
    name: "flame-export",
    kind: "gate",
    cost: "lifecycle",
    modules: [
      "src/app/output-panel.ts",
      "src/app/picture-scene.ts",
      "src/app/download.ts",
      "src/app/flame-session.ts",
      "src/app/still-export.ts",
      "src/app/worker-host.ts",
      "src/app/capture-cost.ts",
      "src/app/export-progress.ts",
      ...FLAME_WORKER,
      "src/app/main.ts",
    ],
  },
  {
    name: "motion-export",
    kind: "gate",
    cost: "lifecycle",
    modules: [
      "src/app/output-panel.ts",
      "src/app/timeline-view.ts",
      "src/app/block-views.ts",
      "src/app/clip-notes.ts",
      "src/app/download.ts",
      "src/app/drift-playback.ts",
      "src/app/flame-motion-block.ts",
      "src/app/flame-session.ts",
      "src/app/leg-forecasts.ts",
      "src/app/solid-session.ts",
      "src/app/still-export.ts",
      "src/app/surface-scene*",
      "src/app/timeline-clip.ts",
      "src/app/timeline-editor.ts",
      "src/app/timeline-playback.ts",
      "src/app/worker-host.ts",
      "src/app/motion-export.ts",
      "src/app/four-d-view.ts",
      "src/app/four-d-worker-view.ts",
      ...FLAME_WORKER,
      "src/app/main.ts",
      ...SURFACE_GL,
    ],
  },
  {
    name: "timeline-motion-block",
    kind: "gate",
    cost: "lifecycle",
    modules: [
      "src/app/output-panel.ts",
      "src/app/timeline-view.ts",
      "src/app/picture-scene-veil.ts",
      "src/app/progress-view.ts",
      "src/app/block-views.ts",
      "src/app/clip-notes.ts",
      "src/app/download.ts",
      "src/app/drift-playback.ts",
      "src/app/flame-motion-block.ts",
      "src/app/flame-session.ts",
      "src/app/leg-forecasts.ts",
      "src/app/scene-library.ts",
      "src/app/surface-scene*",
      "src/app/thumbnail-patch.ts",
      "src/app/timeline-clip.ts",
      "src/app/timeline-editor.ts",
      "src/app/timeline-playback.ts",
      "src/app/worker-host.ts",
      "src/app/timeline.ts",
      "src/app/timeline-player.ts",
      "src/app/block-motion.ts",
      "src/app/block-view.ts",
      "src/app/camera-tween.ts",
      "src/app/offline-export.ts",
      "src/app/video-encode.ts",
      "src/app/mp4-mux.ts",
      "src/app/motion-export.ts",
      "src/app/four-d-view.ts",
      ...FLAME_WORKER,
      "src/fractal/flame-look-morph.ts",
      "src/fractal/menger-twist.ts",
      "src/fractal/morph.ts",
      "src/fractal/morph-*",
      "src/app/surface-block-frame.ts",
      "src/app/surface-block-leg.ts",
      "src/app/surface-leg-verdict.ts",
      "src/app/surface-look-morph.ts",
      "src/app/surface-force-frame-key.ts",
      ...COMPUTE_RENDERER,
      "src/app/real-light-*",
      ...PANEL_VIEWS,
      "src/app/main.ts",
      ...SURFACE_GL,
    ],
  },
  {
    name: "flame-teardown",
    kind: "gate",
    cost: "lifecycle",
    modules: [
      "src/app/flame-session.ts",
      "src/app/worker-host.ts",
      ...FLAME_GPU_BACKEND,
      ...FLAME_WORKER,
    ],
  },
  // ---- Solid / glass family --------------------------------------------------
  {
    name: "solid-hierarchy",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/solid-session.ts",
      "src/app/worker-host.ts",
      "src/fractal/voxel.ts",
      "src/app/voxel-worker-core.ts",
      "src/app/voxel-material.ts",
      "src/app/voxel-shader*",
    ],
  },
  // ---- Balloon explorer family -------------------------------------------------
  {
    name: "balloon-engine-ab",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/surface-scene*",
      "src/fractal/balloon-de.ts",
      ...COMPUTE_RENDERER,
      ...SURFACE_GL,
    ],
  },
  {
    name: "balloon-real-driver",
    kind: "gate",
    cost: "lifecycle",
    modules: [
      "src/app/surface-scene*",
      "src/fractal/balloon-de.ts",
      ...COMPUTE_RENDERER,
      ...SURFACE_GL,
    ],
  },
  {
    name: "explorer-balloon-4d",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/points-scene*",
      "src/fractal/balloon-de.ts",
      "src/fractal/project4.ts",
      "src/app/four-d-view.ts",
    ],
  },
  // ---- Panel / UI family --------------------------------------------------------
  {
    name: "panel-contrast",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/output-panel.ts",
      "src/app/timeline-view.ts",
      "src/app/progress-view.ts",
      "src/app/gallery-panel.ts",
      "src/app/evolution-panel.ts",
      "src/app/dialog-focus.ts",
      ...VARIATION_EDITOR,
      "src/app/subject-sections.ts",
      "src/app/tiling-section.ts",
      "src/app/legend-view.ts",
      "src/app/toast.ts",
      "src/app/transform-list.ts",
      "src/app/scene-rows.ts",
      ...PANEL_VIEWS,
      "src/app/control-spec*",
      "src/app/color-editor.ts",
      "src/app/color-panel.ts",
      "src/app/color-picker.ts",
      "src/app/style.css",
    ],
  },
  {
    name: "panel-numeric-control",
    kind: "gate",
    cost: "lifecycle",
    modules: [
      "src/app/output-panel.ts",
      "src/app/timeline-view.ts",
      "src/app/progress-view.ts",
      "src/app/composition-source.ts",
      "src/app/schedule-editor.ts",
      "src/app/schedule-panel.ts",
      "src/app/color-editor.ts",
      "src/app/color-panel.ts",
      "src/app/xaos-editor.ts",
      "src/app/xaos-panel.ts",
      ...VARIATION_EDITOR,
      "src/app/subject-sections.ts",
      "src/app/tiling-section.ts",
      "src/app/legend-view.ts",
      "src/app/toast.ts",
      "src/app/transform-list.ts",
      "src/app/scene-rows.ts",
      ...PANEL_VIEWS,
      "src/app/control-spec*",
      "src/app/range-number-control.ts",
      "src/app/slider-scroll-guard.ts",
    ],
  },
  {
    name: "panel-touch-scroll",
    kind: "gate",
    cost: "lifecycle",
    modules: [
      "src/app/progress-view.ts",
      "src/app/slider-scroll-guard.ts",
      ...VARIATION_EDITOR,
      "src/app/subject-sections.ts",
      "src/app/tiling-section.ts",
      "src/app/legend-view.ts",
      "src/app/toast.ts",
      "src/app/transform-list.ts",
      "src/app/scene-rows.ts",
      ...PANEL_VIEWS,
    ],
  },
  {
    name: "pattern",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/surface-scene*",
      "src/fractal/surface-pattern.ts",
      ...SURFACE_GL,
      "src/app/surface-slots.ts",
    ],
  },
  {
    name: "pattern.compute",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/surface-scene*",
      "src/fractal/surface-pattern.ts",
      "src/fractal/surface-de-gpu*",
      ...COMPUTE_RENDERER,
    ],
  },
  {
    name: "pattern-ui",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/progress-view.ts",
      ...TRANSFORM_EDITOR,
      "src/app/surface-scene*",
      "src/fractal/surface-pattern.ts",
      ...PANEL_VIEWS,
      ...SURFACE_GL,
    ],
  },
  {
    name: "pattern-release",
    kind: "gate",
    cost: "lifecycle",
    modules: [
      "src/app/progress-view.ts",
      ...TRANSFORM_EDITOR,
      "src/app/surface-scene*",
      "src/fractal/surface-pattern.ts",
      ...COMPUTE_RENDERER,
      ...PANEL_VIEWS,
    ],
  },
  // ---- Capture / lifecycle / measurement -----------------------------------------
  {
    name: "capture-drain",
    kind: "gate",
    cost: "lifecycle",
    modules: [
      "src/app/download.ts",
      "src/app/still-export.ts",
      "src/app/strip-planner.ts",
      "src/app/capture-cost.ts",
      ...SURFACE_GL,
    ],
  },
  {
    name: "capture-export",
    kind: "gate",
    cost: "lifecycle",
    modules: [
      "src/app/download.ts",
      "src/app/flame-session.ts",
      "src/app/glass-session.ts",
      "src/app/solid-session.ts",
      "src/app/still-export.ts",
      "src/app/surface-scene*",
      "src/app/worker-host.ts",
      "src/app/strip-planner.ts",
      "src/app/capture-cost.ts",
      "src/app/export-progress.ts",
      ...SURFACE_GL,
    ],
  },
  {
    name: "isolation-reload",
    kind: "gate",
    cost: "lifecycle",
    modules: ["src/app/register-sw.ts", "src/app/isolation-handoff.ts"],
  },
  {
    name: "gpu-bench-diagnostics",
    kind: "gate",
    cost: "lifecycle",
    modules: ["scripts/gpu-bench-diagnostics.ts"],
  },
  {
    name: "native-gl-trace",
    kind: "gate",
    cost: "lifecycle",
    modules: ["scripts/native-gl-trace.build.mjs"],
  },
  {
    name: "native-gl-trace.analyze",
    kind: "gate",
    cost: "lifecycle",
    modules: ["scripts/native-gl-trace.analyze.mjs"],
  },
  {
    name: "live-site",
    kind: "gate",
    cost: "lifecycle",
    // Its subject is the DEPLOYED origin, not this tree: no local module
    // flips its verdict (a deploy rebuilds everything it drives). Listed so
    // the roster never calls it unmapped; it simply never matches a local
    // edit.
    modules: [],
  },
  {
    name: "surface-tiling",
    kind: "gate",
    cost: "full-render",
    modules: [
      "src/app/surface-scene*",
      "src/fractal/tiling.ts",
      "src/fractal/tiling-de.ts",
      ...SURFACE_DE,
      "src/fractal/surface-de-gpu*",
      ...COMPUTE_RENDERER,
      ...SURFACE_GL,
    ],
  },
  // ---- Lifecycle: the renderer's own session, never the frame -------------
  {
    name: "surface-teardown",
    kind: "gate",
    cost: "lifecycle",
    modules: [
      "src/app/surface-scene*",
      ...COMPUTE_RENDERER,
      "src/app/gpu-wait.ts",
      "src/fractal/surface-de-gpu*",
      ...SURFACE_GL,
    ],
  },
  {
    name: "surface-fence-cost",
    kind: "gate",
    cost: "lifecycle",
    modules: [
      "src/app/surface-scene*",
      ...COMPUTE_RENDERER,
      "src/app/gpu-wait.ts",
    ],
  },
  // ---- Harness sheets (84) ---------------------------------------------------------
  // The sheets' exercised modules ride their OWN import closures (every sheet
  // imports the shared de-preview/set-extent machinery, which imports
  // src/fractal/*), so their entries carry only app-side extras — and the
  // table's maintenance cost stays at the gates. A sheet that starts driving
  // the app gains an entry here in the same change.
  ...(
    [
      "aff4-order-cpu",
      "balloon-inversion",
      "bulb-preview",
      "chain-speckle",
      "cinematic-lighting",
      "condensation-surface",
      "erosion-repro",
      "escape-4d",
      "escape-chain",
      "escape-estimate-form",
      "escape-family-preview",
      "escape-form-sweep",
      "escape-trap-geometry",
      "finish-pattern",
      "finish-pattern-model",
      "finish-pattern-review-score",
      "finish-reflection",
      "finish-transmission",
      "floor-examples",
      "sphairahedron",
      "flam3-corpus-census",
      "flame-balloon",
      "flame-brightness",
      "flame-density-estimate",
      "flame-depth-lift",
      "flame-inflate",
      "flame-differential",
      "flame-estimate-progress",
      "flame-tiling-4d",
      "fold-cost-split",
      "fold-phantom",
      "fold-radii-seam",
      "glass-orbit-window",
      "hybrid-chain",
      "julia-flame",
      "lattice-tiling",
      "lens-branch-cost",
      "point-tiling",
      "preset-4d-showcase",
      "qjulia-beauty",
      "qjulia-preview",
      "shapes",
      "slab-adaptive",
      "slab-ball-slack",
      "slice-cost",
      "sphaira-infinite-points",
      "solid-balloon",
      "solid-hierarchy-verify-helpers",
      "solid-tiling-4d",
      "spherefold-radius-sweep",
      "sphere-inversion-4d-search",
      "sphere-inversion-authored-sets",
      "sphere-inversion-gencount",
      "sphere-inversion-glass-cost",
      "sphere-inversion-glass",
      "sphere-inversion",
      "sphere-inversion-oracle",
      "sphere-inversion-sample",
      "surface-beam",
      "surface-grid-cost",
      "surface-lighting-agreement",
      "surface-morph-path",
      "surprise-residual",
      "swirl-lens",
      "tiling",
      "twisted-menger",
      "tiling-symmetry",
      "see-through",
      "voxel-hierarchy-traversal",
      "voxel-max-hierarchy",
    ] as const
  ).map((name): GateMapEntry => ({
    name,
    kind: "sheet",
    cost: "full-render",
    modules: [],
  })),
];

/** Does one changed repo path match one entry pattern? Exact, or a prefix
 * (patterns end in `/`), or a suffix wildcard (patterns end in `*`). */
export function gateMapMatches(file: string, pattern: string): boolean {
  if (file === pattern) return true;
  if (pattern.endsWith("*")) return file.startsWith(pattern.slice(0, -1));
  if (pattern.endsWith("/")) return file.startsWith(pattern);
  return false;
}

/** Files whose change is not code: the roster never matches them (the CI
 * selector's inert() set, stated here for the local tool). */
export function isInertPath(file: string): boolean {
  return (
    file.startsWith("docs/") ||
    file.endsWith(".md") ||
    file.startsWith(".beads/")
  );
}

/** One entry's affected answer: the changed files it sees (through the table
 * or its own import closure), or null. `closure === null` means the closure
 * could not be computed and the table ALONE decides — an unparseable helper
 * must never read as "no script-side dependency". */
export interface AffectedEntry {
  name: string;
  kind: GateMapEntry["kind"];
  cost: GateMapEntry["cost"];
  /** The matched files, capped — a reason list, not a dump. */
  reasons: string[];
}

export function affectedForEntry(
  entry: GateMapEntry,
  changed: ReadonlySet<string>,
  closure: ReadonlySet<string> | null,
  opts: { maxReasons?: number } = {},
): AffectedEntry | null {
  const maxReasons = opts.maxReasons ?? 4;
  const reasons: string[] = [];
  for (const file of [...changed].sort()) {
    if (
      entry.modules.some((pattern) => gateMapMatches(file, pattern)) ||
      closure?.has(file)
    ) {
      reasons.push(file);
      if (reasons.length >= maxReasons) break;
    }
  }
  if (reasons.length === 0) return null;
  return { name: entry.name, kind: entry.kind, cost: entry.cost, reasons };
}

/** The full roster answer — the rules the CLI prints. Everything here is
 * conservative in the direction of MORE affected, never less:
 *
 * - machinery: a change to the map's or runner's own machinery marks every
 *   entry (SELECTION_MACHINERY's precedent);
 * - spine: a change to `APP_SPINE_MODULES` marks every GATE (sheets are
 *   immune — they import what they run);
 * - unmapped: an on-disk script without a table entry is reported, and —
 *   because unmapped could mean anything — counts as affected whenever any
 *   module-shaped file changed. It is a WARNING the update rule fixes, not
 *   a silent skip.
 * - inert (docs/, *.md, .beads/) never matches anything.
 */
export function affectedRoster(params: {
  entries: readonly GateMapEntry[];
  /** Roster names found on disk, with their kinds. */
  onDisk: ReadonlyMap<string, "gate" | "sheet">;
  /** Changed repo paths — base diff plus untracked, INERT FILES REMOVED. */
  changed: ReadonlySet<string>;
  /** Per-entry import closure over the tree the diff names (worktree for a
   * dirty tree, the head commit for --base/--head); null = unavailable. */
  closures: ReadonlyMap<string, ReadonlySet<string> | null>;
  maxReasons?: number;
}): {
  affected: AffectedEntry[];
  unmapped: string[];
  spineFiles: string[];
  machineryFiles: string[];
} {
  const { entries, onDisk, changed, closures } = params;
  const spineFiles = [...changed].filter((f) => APP_SPINE_MODULES.includes(f));
  const machineryFiles = [...changed].filter((f) =>
    GATE_MAP_MACHINERY.includes(f),
  );
  const spine = spineFiles.length > 0;
  const machinery = machineryFiles.length > 0;
  // Module-shaped = could execute or be executed: a change outside this set
  // (an inert path never gets here; images/fonts/config the walker cannot
  // classify) still counts for UNMAPPED conservatism but not for a table
  // match, which is exactly the table's own semantics.
  const codeChanged = [...changed].filter(
    (f) => /\.(?:[cm]?[jt]sx?)$/.test(f) || f.startsWith("scripts/"),
  );
  const byKindName = new Map(entries.map((e) => [`${e.kind}:${e.name}`, e]));
  const unmapped = [...onDisk]
    .filter(([name, kind]) => !byKindName.has(`${kind}:${name}`))
    .map(([name]) => name)
    .sort();
  const affected: AffectedEntry[] = [];
  for (const entry of entries) {
    if (machinery) {
      affected.push({
        ...entry,
        reasons: [...machineryFiles].slice(0, params.maxReasons ?? 4),
      });
      continue;
    }
    const closure = closures.get(entry.name) ?? null;
    const direct = affectedForEntry(entry, changed, closure, {
      maxReasons: params.maxReasons,
    });
    if (direct) {
      affected.push(
        spine
          ? {
              ...entry,
              reasons: [
                ...direct.reasons,
                ...spineFiles.slice(0, params.maxReasons ?? 4),
              ].slice(0, params.maxReasons ?? 4),
            }
          : direct,
      );
      continue;
    }
    // Spine-only: the gate boots the app, the spine moved, the table did
    // not match this entry on its own.
    if (spine && entry.kind === "gate") {
      affected.push({
        ...entry,
        reasons: [...spineFiles].slice(0, params.maxReasons ?? 4),
      });
    }
  }
  // Unmapped on-disk scripts: conservative affected when any code changed.
  if (codeChanged.length > 0) {
    for (const name of unmapped) {
      affected.push({
        name,
        kind: onDisk.get(name) ?? "gate",
        cost: "full-render",
        reasons: ["unmapped entry — add it to GATE_MAP in the same change"],
      });
    }
  }
  const order: Record<GateMapEntry["cost"], number> = {
    "cache-eligible": 0,
    "full-render": 1,
    lifecycle: 2,
  };
  affected.sort(
    (a, b) => order[a.cost] - order[b.cost] || a.name.localeCompare(b.name),
  );
  return { affected, unmapped, spineFiles, machineryFiles };
}
