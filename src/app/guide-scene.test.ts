import * as THREE from "three";
import { GuideScene } from "./guide-scene";

function setup() {
  const host = {
    scene: new THREE.Scene(),
    renderer: {} as THREE.WebGLRenderer,
    center: new THREE.Vector4(1, 2, 3, 4),
    rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    invalidate: vi.fn(),
    repaintOverlay: vi.fn(),
  };
  return { host, guides: new GuideScene(host) };
}

it("projects scaffold edges about the displayed pivot on each rotor change", () => {
  const { host, guides } = setup();
  guides.setFourDScaffold([
    [
      [1, 2, 3, 5],
      [2, 3, 4, 6],
    ],
  ]);
  const wire = host.scene.children.at(-1) as THREE.LineSegments;
  expect([...wire.geometry.getAttribute("position").array]).toEqual([
    1, 2, 3, 2, 3, 4,
  ]);
  host.rotor = [0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, -1, 0, 0, 0];
  guides.updateFourDScaffoldPositions();
  expect([...wire.geometry.getAttribute("position").array]).toEqual([
    2, 2, 3, 3, 3, 4,
  ]);
});

it("replacing a hidden scaffold keeps it hidden and releases the previous geometry", () => {
  const { host, guides } = setup();
  guides.setFourDScaffold([
    [
      [1, 2, 3, 5],
      [2, 3, 4, 6],
    ],
  ]);
  const old = host.scene.children.at(-1) as THREE.LineSegments;
  const disposed = vi.fn();
  old.geometry.addEventListener("dispose", disposed);
  guides.setGuidesVisible(false);
  guides.setFourDScaffold([
    [
      [0, 0, 0, 0],
      [1, 1, 1, 1],
    ],
  ]);
  expect(disposed).toHaveBeenCalledOnce();
  expect(host.scene.children).not.toContain(old);
  expect(host.scene.children.at(-1)?.visible).toBe(false);
  guides.setGuidesVisible(true);
  expect(host.scene.children.at(-1)?.visible).toBe(true);
});
