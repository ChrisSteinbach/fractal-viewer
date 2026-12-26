/**
 * THE WARM-RUNNER GATE REGISTRY — which verify gates `npm run verify` can
 * drive, and what each one wants to be told.
 *
 * The orchestrator (scripts/verify.mjs) runs gates it can name here. Any
 * other `scripts/*.mjs` path gets NO forwarded flags, so it runs only under
 * `--mode=sw` (on its own default URL) and is skipped under any other mode
 * rather than silently swapping to its own SwiftShader browser. Entries are
 * keyed by the bare gate name (the script filename minus `.verify.mjs`).
 *
 * THE UPDATE RULE IS THE PRESET SIDE TABLES' RULE: adding a gate means
 * adding its entry in the SAME change. An unlisted gate is left out of
 * real-driver warm runs, and gate:affected prints it as a standalone
 * command instead of putting it on the hand-off line. The registry is
 * cheap, fill it in.
 *
 * FIELDS
 *   script     filename under `scripts/`.
 *   modeFlag   how the gate selects its browser mode:
 *                "--mode"    — append `--mode=<mode>`; the gate accepts
 *                              `sw` and `x11:<display>` directly.
 *                "--display" — append `--display=<display>` for an
 *                              `x11:<display>` mode and NOTHING for `sw`
 *                              (omitting the flag IS the gate's
 *                              SwiftShader default).
 *                null        — the gate pins its browser mode in source
 *                              (`pinnedMode`); the orchestrator skips it
 *                              under a contradicting `--mode` rather
 *                              than running it in a mode its author never
 *                              intended.
 *   urlFlag    how the gate learns the preview URL:
 *                "--url"      — append `--url=<previewUrl>`.
 *                "positional" — append `<previewUrl>` as a bare argument.
 *                "none"       — the gate never loads from the preview
 *                               server (self-contained pages); correct at
 *                               any preview URL.
 *                null         — the gate hardcodes the default URL; the
 *                               orchestrator only routes it when the
 *                               preview server IS that default.
 *
 * Whether a gate SHARES the orchestrator's warm browser is NOT decided
 * here: every gate gets the shared-session environment, and the runner's
 * browser-signature comparison (surface-browser-runner.mjs) is the single
 * gatekeeper — a gate with private launch options or a pinned mode that
 * differs from the orchestrator's simply launches its own browser.
 */

export const DEFAULT_PREVIEW_URL = "https://localhost:4173";

/**
 * @typedef {object} GateSpec
 * @property {string} script filename under `scripts/`.
 * @property {"--mode"|"--display"|null} modeFlag how the gate selects its
 *   browser mode (see the module doc's field table).
 * @property {"--url"|"positional"|"none"|null} urlFlag how the gate learns
 *   the preview URL.
 * @property {string} [pinnedMode] the gate's own mode when modeFlag is null.
 */

/** @type {Record<string, GateSpec>} */
export const GATES = {
  // --mode + --url gates ---------------------------------------------------
  glass: {
    script: "glass.verify.mjs",
    modeFlag: "--mode",
    urlFlag: "--url",
  },
  "glass-controls": {
    script: "glass-controls.verify.mjs",
    modeFlag: "--mode",
    urlFlag: "--url",
  },
  "scene-floor": {
    script: "scene-floor.verify.mjs",
    modeFlag: "--mode",
    urlFlag: "--url",
  },
  "flame-backdrop-view": {
    script: "flame-backdrop-view.verify.mjs",
    modeFlag: "--mode",
    urlFlag: "--url",
  },
  "graphics-loss": {
    script: "graphics-loss.verify.mjs",
    modeFlag: "--mode",
    urlFlag: "--url",
  },
  "evolution-lab": {
    script: "evolution-lab.verify.mjs",
    modeFlag: "--mode",
    urlFlag: "--url",
  },
  "surface-exposure": {
    script: "surface-exposure.verify.mjs",
    modeFlag: "--mode",
    urlFlag: "--url",
  },
  "surface-real-light": {
    script: "surface-real-light.verify.mjs",
    modeFlag: "--mode",
    urlFlag: "--url",
  },
  "ready-made-scenes": {
    script: "ready-made-scenes.verify.mjs",
    modeFlag: "--mode",
    urlFlag: "--url",
  },
  guides: {
    script: "guides.verify.mjs",
    modeFlag: "--mode",
    urlFlag: "--url",
  },
  "scene-restore": {
    script: "scene-restore.verify.mjs",
    modeFlag: "--mode",
    urlFlag: "--url",
  },
  "shared-link": {
    script: "shared-link.verify.mjs",
    modeFlag: "--mode",
    urlFlag: "--url",
  },
  "surface-chaos": {
    script: "surface-chaos.verify.mjs",
    modeFlag: "--mode",
    urlFlag: "--url",
  },
  "surface-schedule": {
    script: "surface-schedule.verify.mjs",
    modeFlag: "--mode",
    urlFlag: "--url",
  },
  "surface-emitter-only": {
    script: "surface-emitter-only.verify.mjs",
    modeFlag: "--mode",
    urlFlag: "--url",
  },
  "live-4d-presets": {
    script: "live-4d-presets.verify.mjs",
    modeFlag: "--mode",
    urlFlag: "--url",
  },
  // The Flame rows are judged on SwiftShader, so an x11 mode runs the
  // Surface rows alone (the gate says so in its own output).
  // Legs 6 and 8 (Surface) SKIP on sw; x11 certifies them.
  "motion-export": {
    script: "motion-export.verify.mjs",
    modeFlag: "--mode",
    urlFlag: "--url",
  },
  "timeline-motion-block": {
    script: "timeline-motion-block.verify.mjs",
    modeFlag: "--mode",
    urlFlag: "--url",
  },

  finish: {
    script: "finish.verify.mjs",
    modeFlag: "--mode",
    urlFlag: "--url",
  },
  "escape-family": {
    script: "escape-family.verify.mjs",
    modeFlag: "--mode",
    urlFlag: "--url",
  },
  "sphairahedron-family": {
    script: "sphairahedron-family.verify.mjs",
    modeFlag: "--mode",
    urlFlag: "--url",
  },
  "tiling-ui": {
    script: "tiling-ui.verify.mjs",
    modeFlag: "--mode",
    urlFlag: "--url",
  },
  // --mode gates that hardcode the default preview URL ----------------------
  "sphere-inversion-family": {
    script: "sphere-inversion-family.verify.mjs",
    modeFlag: "--mode",
    urlFlag: null,
  },
  "sphere-inversion-glass": {
    script: "sphere-inversion-glass.verify.mjs",
    modeFlag: "--mode",
    urlFlag: null,
  },
  "sphere-inversion-presets": {
    script: "sphere-inversion-presets.verify.mjs",
    modeFlag: "--mode",
    urlFlag: null,
  },

  // --display gates (omit the flag for SwiftShader) + --url -----------------
  "tiling-symmetry": {
    script: "tiling-symmetry.verify.mjs",
    modeFlag: "--display",
    urlFlag: "--url",
  },
  "tiling-balloon": {
    script: "tiling-balloon.verify.mjs",
    modeFlag: "--display",
    urlFlag: "--url",
  },
  "surface-swirl": {
    script: "surface-swirl.verify.mjs",
    modeFlag: "--display",
    urlFlag: "--url",
  },
  "final-swirl-radius": {
    script: "final-swirl-radius.verify.mjs",
    modeFlag: "--display",
    urlFlag: "--url",
  },
  "surface-lighting-ui": {
    script: "surface-lighting-ui.verify.mjs",
    modeFlag: "--display",
    urlFlag: "--url",
  },
  "cinematic-lighting": {
    script: "cinematic-lighting.verify.mjs",
    modeFlag: "--display",
    urlFlag: "--url",
  },
  "surface-swirl-stride-control": {
    script: "surface-swirl-stride-control.verify.mjs",
    modeFlag: "--display",
    urlFlag: "--url",
  },

  "surface-4d-lift": {
    script: "surface-4d-lift.verify.mjs",
    modeFlag: "--display",
    urlFlag: "--url",
  },
  "surface-slab-4d": {
    script: "surface-slab-4d.verify.mjs",
    modeFlag: "--display",
    urlFlag: "--url",
  },
  "surface-tiled-slab": {
    script: "surface-tiled-slab.verify.mjs",
    modeFlag: "--display",
    urlFlag: "--url",
  },
  "surface-balloon-tint": {
    script: "surface-balloon-tint.verify.mjs",
    modeFlag: "--display",
    urlFlag: "--url",
  },
  "balloon-engine-ab": {
    script: "balloon-engine-ab.verify.mjs",
    modeFlag: "--display",
    urlFlag: "--url",
  },
  "surface-post": {
    script: "surface-post.verify.mjs",
    modeFlag: "--display",
    urlFlag: "--url",
  },
  "surface-tiling": {
    script: "surface-tiling.verify.mjs",
    modeFlag: "--display",
    urlFlag: "--url",
  },
  "surface-lattice": {
    script: "surface-lattice.verify.mjs",
    modeFlag: "--display",
    urlFlag: "--url",
  },
  "lattice-presentation": {
    script: "lattice-presentation.verify.mjs",
    modeFlag: "--display",
    urlFlag: "--url",
  },
  "surface-transport-invalidation": {
    script: "surface-transport-invalidation.verify.mjs",
    modeFlag: "--display",
    urlFlag: "--url",
  },
  "flame-adaptive": {
    script: "flame-adaptive.verify.mjs",
    modeFlag: "--display",
    urlFlag: "--url",
  },
  // self-contained or pinned gates ------------------------------------------
  "surface-light-guides": {
    script: "surface-light-guides.verify.mjs",
    modeFlag: null,
    pinnedMode: "sw",
    urlFlag: "positional",
  },
  // The forward Surface camera: a zoom survives a Points round trip and a
  // timeline keyframe's pose survives playback. SwiftShader only: it asserts
  // where the camera sits at session entry, never what the trace draws.
  "surface-camera-keep": {
    script: "surface-camera-keep.verify.mjs",
    modeFlag: null,
    pinnedMode: "sw",
    urlFlag: "positional",
  },
  "swirl-glsl": {
    script: "swirl-glsl.verify.mjs",
    modeFlag: "--display",
    urlFlag: "none",
  },
};

/** PURE. Build one gate's CLI args for an orchestrator mode and preview
 * URL, or `{ args, skipped: null }` / `{ args: [], skipped: <reason> }`.
 * The skip reasons are user-facing: they name the registry field that
 * contradicts the requested run. */
export function gatePlanStep(spec, mode, previewUrl) {
  const args = [];
  if (spec.modeFlag === "--mode") {
    args.push(`--mode=${mode}`);
  } else if (spec.modeFlag === "--display") {
    if (mode !== "sw") {
      if (!/^x11:.+/.test(mode)) {
        return { args, skipped: `unsupported mode ${mode}` };
      }
      args.push(`--display=${mode.slice(4)}`);
    }
  } else if (spec.modeFlag === null) {
    if (spec.pinnedMode !== mode) {
      return {
        args,
        skipped: `pins its own mode (${spec.pinnedMode}); not run under --mode=${mode}`,
      };
    }
  }
  if (spec.urlFlag === "--url") {
    args.push(`--url=${previewUrl}`);
  } else if (spec.urlFlag === "positional") {
    args.push(previewUrl);
  } else if (spec.urlFlag === null && previewUrl !== DEFAULT_PREVIEW_URL) {
    return {
      args,
      skipped: `loads its hardcoded default URL; the preview server is ${previewUrl}`,
    };
  }
  return { args, skipped: null };
}
