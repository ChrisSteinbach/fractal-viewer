import * as THREE from "three";
import { SceneVeil } from "./picture-scene-veil";

function harness() {
  const painted: number[] = [];
  let repaints = 0;
  const renderer = {
    autoClear: true,
    getDrawingBufferSize: (size: THREE.Vector2) => size.set(40, 20),
    setRenderTarget: () => {},
    copyFramebufferToTexture: () => {},
    render: (mesh: THREE.Mesh) => {
      painted.push((mesh.material as THREE.MeshBasicMaterial).opacity);
    },
  };
  const veil = new SceneVeil(
    renderer as unknown as THREE.WebGLRenderer,
    new THREE.Texture(),
    () => repaints++,
  );
  return { veil, painted, repaints: () => repaints, renderer };
}

describe("SceneVeil", () => {
  it("paints nothing while no dip runs", () => {
    const h = harness();
    h.veil.paint();
    expect(h.painted).toEqual([]);
  });

  it("lays the held frame over the backdrop, both at the veil's strength", () => {
    const h = harness();
    h.veil.set({ alpha: 1, still: 0.5 });
    expect(h.veil.captureStill()).toBe(true);
    h.veil.paint();
    expect(h.painted).toEqual([1, 0.5]);
    expect(h.renderer.autoClear).toBe(true);
  });

  it("asks for the frame underneath only when the veil shows it", () => {
    const h = harness();
    h.veil.set({ alpha: 1, still: 0 });
    expect(h.repaints()).toBe(0);
    h.veil.set({ alpha: 0.5, still: 0 });
    h.veil.set(null);
    expect(h.repaints()).toBe(2);
  });

  it("lays an opaque veil on a frame that painted nothing", () => {
    const h = harness();
    h.veil.set({ alpha: 1, still: 0 });
    h.veil.finishFrame();
    expect(h.painted).toEqual([1]);
  });

  it("does not lay it twice on a frame that already carried it", () => {
    const h = harness();
    h.veil.set({ alpha: 1, still: 0 });
    h.veil.paint();
    h.veil.finishFrame();
    expect(h.painted).toEqual([1]);
  });

  it("drops the held frame when the dip lifts", () => {
    const h = harness();
    h.veil.set({ alpha: 1, still: 1 });
    h.veil.captureStill();
    h.veil.set(null);
    h.veil.set({ alpha: 1, still: 1 });
    h.veil.paint();
    expect(h.painted).toEqual([1]);
    expect(h.veil.shown).toEqual({ alpha: 1, still: 1 });
    expect(h.veil.opaque).toBe(true);
  });
});
