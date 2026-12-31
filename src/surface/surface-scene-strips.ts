/** The strip queue's graphics card and web page: WebGL, Three.js and the browser. The
 * rules are in `strip-queue.ts`, which knows none of them. */
import type * as THREE from "three";
import type { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import type { StripMark } from "./strip-job";
import type { Strip } from "./strip-planner";
import { StripQueue, type StripCard } from "./strip-queue";
import { SURFPERF } from "./surface-scene-common";

/** The queue of one canvas. What a strip draws is up to the quad's material. */
export function surfaceStripQueue(
  host: { readonly renderer: THREE.WebGLRenderer },
  quad: FullScreenQuad,
): StripQueue<THREE.WebGLRenderTarget> {
  return new StripQueue(new WebGLStripCard(host, quad), {
    now: () => performance.now(),
    turn: nextDrainTick,
    schedulePoll: (delayMs, poll) => {
      const timer = setTimeout(poll, delayMs);
      return () => clearTimeout(timer);
    },
    log: SURFPERF ? (line) => console.log(line) : undefined,
  });
}

class WebGLStripCard implements StripCard<THREE.WebGLRenderTarget> {
  private readonly pixel = new Uint8Array(4);

  constructor(
    private readonly host: { readonly renderer: THREE.WebGLRenderer },
    private readonly quad: FullScreenQuad,
  ) {}

  private get gl(): WebGL2RenderingContext {
    return this.host.renderer.getContext() as WebGL2RenderingContext;
  }

  get lost(): boolean {
    return this.gl.isContextLost();
  }

  /** A strip is up to three rectangles and ONE submission: what is bounded is the
   * number of its pixels, which the planner chose. */
  draw(target: THREE.WebGLRenderTarget, { rects }: Strip): void {
    target.scissorTest = true;
    for (const { x, y, w, h } of rects) {
      target.scissor.set(x, y, w, h);
      // Binding the target is what puts its scissor into force.
      this.host.renderer.setRenderTarget(target);
      this.quad.render(this.host.renderer);
    }
  }

  submit(): void {
    this.gl.flush();
  }

  mark(): StripMark | null {
    const { gl } = this;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    return (
      sync && {
        state: () => {
          const state = gl.clientWaitSync(sync, 0, 0);
          if (state === gl.TIMEOUT_EXPIRED) return "waiting";
          return state === gl.WAIT_FAILED ? "failed" : "reached";
        },
        release: () => gl.deleteSync(sync),
      }
    );
  }

  /** A pixel of the target is the one thing that no driver can hand out before it is
   * drawn: `gl.finish()` returns earlier than that on some of them. */
  waitFor(strip?: Strip): void {
    const { gl } = this;
    const { x, y } = strip?.rects.at(-1) ?? { x: 0, y: 0 };
    gl.readBuffer(gl.COLOR_ATTACHMENT1);
    gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.pixel);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
  }

  release(target: THREE.WebGLRenderTarget): void {
    target.scissorTest = false;
    target.scissor.set(0, 0, target.width, target.height);
    this.host.renderer.setRenderTarget(null);
  }

  join(target: THREE.WebGLRenderTarget): void {
    this.host.renderer.setRenderTarget(target);
    this.waitFor();
    this.host.renderer.setRenderTarget(null);
  }
}

/** Pacing floor (ms) for the yielding capture drain's hand-back when the
 * page is HIDDEN — see {@link nextDrainTick}. A visible page
 * paces on rAF, which leaves the main thread genuinely idle between polls;
 * a hidden one has no frame clock and cannot use timers either (throttled
 * to 1s, and to a minute past five minutes hidden), so it spins the
 * un-throttleable macrotask yield instead. That spin holds a core for the
 * length of the export — no worse than the per-strip drain, which blocked
 * the thread outright in every tab, but worth naming rather than calling
 * the cycles free: it buys a backgrounded export full speed instead of a
 * throttled crawl. This bound is what keeps the GL fence polling behind it
 * at ~125/s rather than the ~20k/s a bare yield loop would reach — a rate
 * at which the poll's own driver round trip competes with the tracing it is
 * waiting for. Far tighter than the ~600ms queue needs either way. */
const SURFACE_CAPTURE_TICK_MS = 8;
/** Timer backstop (ms) behind the visible page's rAF pacing: a
 * frame, so the drain polls at a frame's cadence whether or not this page
 * is actually being ASKED for frames. Both halves of that matter. A page
 * that never gets a frame callback would otherwise hang the export
 * outright; and a page whose frame clock merely runs SLOW starves the GPU
 * between polls, which is not hypothetical — headless SwiftShader serves
 * rAF at ~10Hz, where a 100ms backstop measured a 504k-px export at 6.5s
 * against the same frame's 2.7s settle, all of the difference idle queue.
 * A timer is the right instrument for that: unlike the hidden-page spin it
 * leaves the main thread genuinely idle between polls, and a visible page's
 * timers are not throttled. */
const SURFACE_CAPTURE_TICK_BACKSTOP_MS = 16;

/** Hand the main thread back for one macrotask. A `MessageChannel` rather
 * than `setTimeout(0)`: no 4ms clamp, no background-tab throttling, and
 * the browser gets a genuine rendering opportunity between turns — the
 * same primitive main.ts's offline-export driver yields with. */
function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = (): void => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(null);
  });
}

/**
 * One tick of the yielding capture drain: hand the main thread
 * back and give the submitted queue time to advance before the next pump.
 *
 * A visible page paces on rAF — the live pump's own clock. 60Hz is ~40x
 * more often than a 600 ms queue needs to stay fed,
 * and between callbacks the main thread is genuinely IDLE: the export modal
 * paints, its Cancel button responds, and nothing spins. A frame callback
 * is not a GUARANTEE though (a page can be "visible" and still not be asked
 * to produce frames), and a tick that never resolves is an export that
 * hangs with a Cancel button that cannot even be observed — so a plain
 * timer backstops it at {@link SURFACE_CAPTURE_TICK_BACKSTOP_MS}, whichever
 * arrives first.
 *
 * A hidden page stops firing rAF altogether, and there timers are the one
 * primitive that must NOT be reached for (throttled to 1s hidden, to a
 * minute past five minutes hidden — a backgrounded export would crawl), so
 * it falls back to spinning the un-throttleable macrotask yield for
 * {@link SURFACE_CAPTURE_TICK_MS}. Re-checked every tick, so a tab switch
 * mid-export lands on the right clock immediately.
 */
function nextDrainTick(): Promise<void> {
  if (
    typeof requestAnimationFrame === "function" &&
    typeof document !== "undefined" &&
    document.visibilityState === "visible"
  ) {
    return new Promise((resolve) => {
      let settled = false;
      const tick = (): void => {
        if (settled) return;
        settled = true;
        resolve();
      };
      requestAnimationFrame(tick);
      setTimeout(tick, SURFACE_CAPTURE_TICK_BACKSTOP_MS);
    });
  }
  return spinYieldToEventLoop(SURFACE_CAPTURE_TICK_MS);
}

/** {@link yieldToEventLoop} until `ms` of wall has passed — the hidden-tab
 * pacing floor. Each turn is a macrotask, so the page stays responsive
 * throughout; what the spin costs is main-thread cycles that are otherwise
 * idle while the GPU traces. */
async function spinYieldToEventLoop(ms: number): Promise<void> {
  const until = performance.now() + ms;
  do {
    await yieldToEventLoop();
  } while (performance.now() < until);
}
