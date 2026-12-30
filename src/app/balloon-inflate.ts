/**
 * The balloon's "Inflate" replay: the radius eases from a crumpled
 * near-centre ball out to its rest size, on absolute time.
 *
 * It is session-only motion, not an edit. It writes the document and the
 * scene directly rather than going through the control pipeline: no undo
 * checkpoint, no save, and it can never reach the control effects that cancel
 * a sweep, or it would cancel itself every frame. Both scene radii are pushed
 * every time; each setter is inert for the renderer that is not on screen.
 *
 * The Surface march needs no tier change for it. A sweeping frame is a
 * preview, and a settle only arms once the view and the radius are parked.
 * The rest pose fits the full-tier budget (measured mandelbox-lens p95 131
 * steps under the 160-step cap); only a slider parked early in the inflation
 * of a heavy lens system (p95 215 steps at R = 0.35 rho) can settle with
 * softer creases, and the bounded strip pump keeps that safe.
 */
import type { SurfaceCalls } from "../surface/surface-scene";
import { BALLOON_SWEEP_MS } from "./constants";
import { DEFAULT_BALLOON_RADIUS, MIN_BALLOON_RADIUS } from "./state-params";
import { setBalloonEcho, setBalloonRadius } from "./state-look";
import type { AppState } from "./state-model";
import type { FractalScene } from "./scene";

export interface BalloonInflateDeps {
  state: () => AppState;
  replace: (next: AppState) => void;
  now: () => number;
  reducedMotion: () => boolean;
  scene: Pick<
    FractalScene,
    "setBalloonEchoEnabled" | "setBalloonEchoRadius"
  > & { readonly surface: SurfaceCalls<"setSurfaceBalloonRadius"> };
  updateLabels: (state: AppState) => void;
  syncPalette: () => void;
  surfaceActive: () => boolean;
  restartSurface: () => void;
  restartFlame: () => void;
}

export function createBalloonInflate(deps: BalloonInflateDeps) {
  const { scene } = deps;
  /** When the running sweep began, or null. */
  let startMs: number | null = null;

  function radius(next: number): void {
    deps.replace(setBalloonRadius(deps.state(), next));
  }

  function pushRadius(): void {
    scene.setBalloonEchoRadius(deps.state().balloonRadius);
    scene.surface.setSurfaceBalloonRadius(deps.state().balloonRadius);
    deps.updateLabels(deps.state());
  }

  function rest(): void {
    startMs = null;
    radius(DEFAULT_BALLOON_RADIUS);
  }

  /** The user's click. It turns the balloon on first if it was off, so the
   * whole sweep plays rather than jumping to rest. */
  function start(): void {
    // A histogram cannot animate the radius in place: every radius is a
    // different set of deposited buckets, and restarting once per frame would
    // never converge. In Flame the balloon lands at rest and starts one new
    // exposure.
    if (deps.state().renderMode === "flame") {
      deps.replace(setBalloonEcho(deps.state(), true));
      rest();
      deps.syncPalette();
      scene.setBalloonEchoEnabled(true);
      pushRadius();
      deps.restartFlame();
      return;
    }
    if (!deps.state().balloonEcho) {
      deps.replace(setBalloonEcho(deps.state(), true));
      if (deps.surfaceActive()) {
        // A variant-level change, like the Balloon checkbox
        // (control-spec.ts): the session re-enters to compile or route with
        // the balloon on.
        deps.restartSurface();
      } else {
        deps.syncPalette();
        scene.setBalloonEchoEnabled(true);
        scene.setBalloonEchoRadius(deps.state().balloonRadius);
      }
      deps.updateLabels(deps.state());
    }
    if (deps.reducedMotion()) {
      rest();
      pushRadius();
      return;
    }
    startMs = deps.now();
  }

  /** A real edit of the checkbox or slider, or a restored document, takes the
   * radius back. */
  function cancel(): void {
    startMs = null;
  }

  /** Once a frame, in every mode. */
  function tick(now: number): void {
    if (startMs === null) return;
    const t = (now - startMs) / BALLOON_SWEEP_MS;
    if (t >= 1) {
      rest();
    } else {
      const u = t * t * (3 - 2 * t); // smoothstep easing
      radius(
        MIN_BALLOON_RADIUS + (DEFAULT_BALLOON_RADIUS - MIN_BALLOON_RADIUS) * u,
      );
    }
    pushRadius();
  }

  return { start, cancel, tick };
}
