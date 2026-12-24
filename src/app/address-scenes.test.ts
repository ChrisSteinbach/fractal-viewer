import { AddressScenes } from "./address-scenes";
import { encodeScene, toSnapshot } from "./persist";
import { presetLoadState } from "./preset-load";
import { initialState } from "./state";
import type { Preset } from "../fractal/presets";

/** An encoded scene, seen from `theta`. */
function scene(preset: Preset, theta: number): string {
  return encodeScene({
    ...toSnapshot(presetLoadState(initialState(false), preset)),
    camera: { target: [0, 0, 0], radius: 3, theta, phi: 1 },
  });
}

describe("AddressScenes", () => {
  const MENGER = scene("menger", 0.5);
  const PENTATOPE = scene("pentatope", 1);

  it("opens the scene a pasted link names", () => {
    let entry = "first";
    const scenes = new AddressScenes(() => entry);

    entry = "second";
    const next = scenes.follow("#" + PENTATOPE, MENGER);

    expect(next && encodeScene(next)).toBe(PENTATOPE);
  });

  it("goes back to a scene as it was left, not as its address has it", () => {
    let entry = "first";
    const scenes = new AddressScenes(() => entry);
    const turnedByHand = scene("menger", 2.25);
    entry = "second";
    scenes.follow("#" + PENTATOPE, turnedByHand);

    entry = "first";
    const back = scenes.follow("#" + MENGER, PENTATOPE);

    expect(back?.camera?.theta).toBe(2.25);
  });

  it("goes back to a scene its address does not name", () => {
    let entry = "first";
    const scenes = new AddressScenes(() => entry);
    entry = "second";
    scenes.follow("#" + PENTATOPE, MENGER);

    entry = "first";
    const back = scenes.follow("", PENTATOPE);

    expect(back && encodeScene(back)).toBe(MENGER);
  });

  it("goes forward again to the scene that was left by going back", () => {
    let entry = "first";
    const scenes = new AddressScenes(() => entry);
    entry = "second";
    scenes.follow("#" + PENTATOPE, MENGER);
    entry = "first";
    scenes.follow("#" + MENGER, scene("pentatope", 0.25));

    entry = "second";
    const forward = scenes.follow("#" + PENTATOPE, MENGER);

    expect(forward?.camera?.theta).toBe(0.25);
  });

  it("opens a link pasted a second time as the link says", () => {
    let entry = "first";
    const scenes = new AddressScenes(() => entry);
    entry = "second";
    scenes.follow("#" + PENTATOPE, MENGER);

    entry = "third";
    const again = scenes.follow("#" + PENTATOPE, scene("pentatope", 0.25));

    expect(again?.camera?.theta).toBe(1);
  });

  it("opens the link of the scene on screen as the link says", () => {
    const scenes = new AddressScenes(() => "only");

    const again = scenes.follow("#" + MENGER, scene("menger", 2.25));

    expect(again?.camera?.theta).toBe(0.5);
  });

  it.each(["#v1=eyJ0cmFuc2Zvcm1z", "#about", "#", ""])(
    "leaves the scene alone when a new address holds none (%j)",
    (hash) => {
      let entry = "first";
      const scenes = new AddressScenes(() => entry);

      entry = "second";

      expect(scenes.follow(hash, MENGER)).toBeNull();
    },
  );

  it("goes by the address where the browser does not tell entries apart", () => {
    const scenes = new AddressScenes(() => undefined);
    scenes.follow("#" + PENTATOPE, scene("menger", 2.25));

    const back = scenes.follow("#" + MENGER, PENTATOPE);

    expect(back?.camera?.theta).toBe(0.5);
  });
});
