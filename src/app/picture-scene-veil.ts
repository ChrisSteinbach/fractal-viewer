/**
 * The timeline dip's veil (leg-dip.ts): while a leg that cannot morph plays,
 * every canvas paint ends by laying the backdrop, with the departure's held
 * frame mixed over it, across the whole canvas. The quads share the backdrop
 * texture and the held frame; both blend, so one draw path serves the opaque
 * and the translucent phases.
 */
import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import type { LegDipVeil } from "./leg-dip";

export class SceneVeil {
  private veil: LegDipVeil | null = null;
  private still: THREE.FramebufferTexture | null = null;
  private readonly backdropQuad: FullScreenQuad;
  private readonly stillQuad: FullScreenQuad;
  /** A paint laid the veil since the last {@link finishFrame}. */
  private painted = false;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    backdrop: THREE.Texture,
    /** Repaint the canvas for a change of the veil alone. */
    private readonly repaint: () => void,
  ) {
    this.backdropQuad = new FullScreenQuad(
      new THREE.MeshBasicMaterial({
        map: backdrop,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.stillQuad = new FullScreenQuad(
      new THREE.MeshBasicMaterial({
        transparent: true,
        depthTest: false,
        depthWrite: false,
      }),
    );
  }

  /**
   * Lay `veil` over every canvas paint from now on, or lift it (`null`, which
   * also frees the held frame). Takes effect on the next paint.
   */
  set(veil: LegDipVeil | null): void {
    const was = this.veil;
    this.veil = veil;
    // A translucent veil shows the frame under it, so each new mix needs
    // that frame presented again; an opaque one is laid on its own
    // ({@link finishFrame}). Lifting it repaints what it covered.
    if ((veil !== null && veil.alpha < 1) || (veil === null && was !== null)) {
      this.repaint();
    }
    if (veil === null) {
      this.still?.dispose();
      this.still = null;
      (this.stillQuad.material as THREE.MeshBasicMaterial).map = null;
    }
  }

  /** The dip's veil the next paint lays, or null (the gate's probe). */
  get shown(): LegDipVeil | null {
    return this.veil === null ? null : { ...this.veil };
  }

  /** Whether a dip's veil hides the whole canvas: nothing under it shows. */
  get opaque(): boolean {
    return this.veil !== null && this.veil.alpha >= 1;
  }

  /**
   * Hold what the canvas shows now as the dip's still. The caller has just
   * re-presented the departure's frame in this same task: the renderer runs
   * without `preserveDrawingBuffer`, so only a paint made in this task is
   * still there to copy. False when the copy could not be sized.
   */
  captureStill(): boolean {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const width = Math.floor(size.x);
    const height = Math.floor(size.y);
    if (width < 1 || height < 1) return false;
    const material = this.stillQuad.material as THREE.MeshBasicMaterial;
    let still = this.still;
    if (
      still === null ||
      still.image.width !== width ||
      still.image.height !== height
    ) {
      still?.dispose();
      still = new THREE.FramebufferTexture(width, height);
      // A buffer the resolution governor resizes mid-dip stretches the
      // still; linear keeps that smooth.
      still.minFilter = THREE.LinearFilter;
      still.magFilter = THREE.LinearFilter;
      this.still = still;
      material.map = still;
      material.needsUpdate = true;
    }
    this.renderer.setRenderTarget(null);
    this.renderer.copyFramebufferToTexture(still);
    return true;
  }

  /**
   * The end of a frame's paints. A frame that painted nothing leaves the
   * canvas as it was, so an OPAQUE veil (fading out, or waiting) is laid
   * here on its own: the frame shows its new mix whatever is underneath.
   * A translucent veil (fading in) needs the frame under it repainted, so
   * it waits for the next paint rather than darkening a cleared buffer.
   */
  finishFrame(): void {
    if (this.veil && !this.painted && this.veil.alpha >= 1) this.paint();
    this.painted = false;
  }

  /** Lay the veil over what the canvas holds now. Every canvas paint ends
   * here, so a frame presented by any engine, at any time, carries it. */
  paint(): void {
    const veil = this.veil;
    if (veil === null) return;
    const renderer = this.renderer;
    renderer.setRenderTarget(null);
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    try {
      (this.backdropQuad.material as THREE.MeshBasicMaterial).opacity =
        veil.alpha;
      this.backdropQuad.render(renderer);
      // The still only ever mixes in while the veil is opaque (leg-dip.ts).
      if (veil.still > 0 && this.still !== null) {
        (this.stillQuad.material as THREE.MeshBasicMaterial).opacity =
          veil.still * veil.alpha;
        this.stillQuad.render(renderer);
      }
    } finally {
      renderer.autoClear = autoClear;
    }
    this.painted = true;
  }
}
