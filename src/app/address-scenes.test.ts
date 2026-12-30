import { AddressScenes } from "./address-scenes";
import { encodeLink, encodeScene } from "./persist";
import { toSnapshot, type SceneSnapshot } from "./scene-snapshot";
import { presetLoadState } from "./preset-load";
import { initialState } from "./state-initial";
import type { RenderMode } from "./state-model";
import type { Preset } from "../examples/presets-catalog";

/** A scene, seen from `theta`. */
function scene(preset: Preset, theta: number): SceneSnapshot {
  return {
    ...toSnapshot(presetLoadState(initialState(false), preset)),
    camera: { target: [0, 0, 0], radius: 3, theta, phi: 1 },
  };
}

const link = (shown: SceneSnapshot): string => "#" + encodeScene(shown);

const inPoints = (
  scene: SceneSnapshot,
): { scene: SceneSnapshot; renderMode: RenderMode } => ({
  scene,
  renderMode: "points",
});

describe("AddressScenes", () => {
  const MENGER = scene("menger", 0.5);
  const PENTATOPE = scene("pentatope", 1);
  const SPIRAL = scene("spiral", 1.5);

  /** Follow a new address whose scene, if any, is on screen at once. */
  function show(
    scenes: AddressScenes,
    hash: string,
    shown: SceneSnapshot,
  ): SceneSnapshot | null {
    const next = scenes.follow(hash, inPoints(shown));
    if (next) scenes.arrived();
    return next && next.scene;
  }

  it("opens the scene a pasted link names", () => {
    let entry = "first";
    const scenes = new AddressScenes(() => entry);

    entry = "second";
    const next = show(scenes, link(PENTATOPE), MENGER);

    expect(next && link(next)).toBe(link(PENTATOPE));
  });

  it("goes back to a scene as it was left, not as its address has it", () => {
    let entry = "first";
    const scenes = new AddressScenes(() => entry);
    const turnedByHand = scene("menger", 2.25);
    entry = "second";
    show(scenes, link(PENTATOPE), turnedByHand);

    entry = "first";
    const back = show(scenes, link(MENGER), PENTATOPE);

    expect(back?.camera?.theta).toBe(2.25);
  });

  it("goes back to a scene its address does not name", () => {
    let entry = "first";
    const scenes = new AddressScenes(() => entry);
    entry = "second";
    show(scenes, link(PENTATOPE), MENGER);

    entry = "first";
    const back = show(scenes, "", PENTATOPE);

    expect(back && link(back)).toBe(link(MENGER));
  });

  it("goes forward again to the scene that was left by going back", () => {
    let entry = "first";
    const scenes = new AddressScenes(() => entry);
    entry = "second";
    show(scenes, link(PENTATOPE), MENGER);
    entry = "first";
    show(scenes, link(MENGER), scene("pentatope", 0.25));

    entry = "second";
    const forward = show(scenes, link(PENTATOPE), MENGER);

    expect(forward?.camera?.theta).toBe(0.25);
  });

  it("opens a scene in the renderer its link asks for", () => {
    let entry = "first";
    const scenes = new AddressScenes(() => entry);
    const asking = encodeLink({ scene: PENTATOPE, renderMode: "surface" });

    entry = "second";
    const next = scenes.follow("#" + asking, inPoints(MENGER));

    expect(next?.renderMode).toBe("surface");
  });

  it("goes back to a scene in the renderer it was left in", () => {
    let entry = "first";
    const scenes = new AddressScenes(() => entry);
    entry = "second";
    scenes.follow(link(PENTATOPE), { scene: MENGER, renderMode: "flame" });
    scenes.arrived();

    entry = "first";
    const back = scenes.follow(link(MENGER), inPoints(PENTATOPE));

    expect(back?.renderMode).toBe("flame");
  });

  it("opens a link pasted a second time as the link says", () => {
    let entry = "first";
    const scenes = new AddressScenes(() => entry);
    entry = "second";
    show(scenes, link(PENTATOPE), MENGER);

    entry = "third";
    const again = show(scenes, link(PENTATOPE), scene("pentatope", 0.25));

    expect(again?.camera?.theta).toBe(1);
  });

  it("opens the link of the scene on screen as the link says", () => {
    const scenes = new AddressScenes(() => "only");

    const again = show(scenes, link(MENGER), scene("menger", 2.25));

    expect(again?.camera?.theta).toBe(0.5);
  });

  it.each(["#v1=eyJ0cmFuc2Zvcm1z", "#about", "#", ""])(
    "leaves the scene alone when a new address holds none (%j)",
    (hash) => {
      let entry = "first";
      const scenes = new AddressScenes(() => entry);

      entry = "second";

      expect(show(scenes, hash, MENGER)).toBeNull();
    },
  );

  it("goes by the address where the browser does not tell entries apart", () => {
    const scenes = new AddressScenes(() => undefined);
    show(scenes, link(PENTATOPE), scene("menger", 2.25));

    const back = show(scenes, link(MENGER), PENTATOPE);

    expect(back?.camera?.theta).toBe(0.5);
  });

  /** Three visits, the middle one to a scene its address cannot name, and one
   * step back to it: its scene has been asked for and has not arrived. */
  function backToOneStillLoading(): {
    scenes: AddressScenes;
    go: (entry: string, hash: string, shown: SceneSnapshot) => string | null;
  } {
    let entry = "first";
    const scenes = new AddressScenes(() => entry);
    const go = (
      to: string,
      hash: string,
      shown: SceneSnapshot,
    ): string | null => {
      entry = to;
      const next = scenes.follow(hash, inPoints(shown));
      return next && link(next.scene);
    };
    go("second", link(PENTATOPE), MENGER);
    scenes.arrived();
    go("third", link(SPIRAL), PENTATOPE);
    scenes.arrived();
    expect(go("second", "", SPIRAL)).toBe(link(PENTATOPE));
    return { scenes, go };
  }

  it("keeps the scene of a visit that is left again before it is there", () => {
    const { scenes, go } = backToOneStillLoading();

    // Automatic motion has turned the scene that is still on screen.
    go("first", link(MENGER), scene("spiral", 1.75));
    scenes.arrived();

    expect(go("second", "", MENGER)).toBe(link(PENTATOPE));
  });

  it("is ahead of the screen until its scene is there, or somebody goes on without it", () => {
    const { scenes } = backToOneStillLoading();
    expect(scenes.isAheadOf(SPIRAL)).toBe(true);
    // Whoever only looks at the old scene from elsewhere has not gone on.
    expect(scenes.isAheadOf(scene("spiral", 1.75))).toBe(true);
    expect(scenes.isAheadOf({ ...SPIRAL, pointSize: 2.5 })).toBe(false);

    scenes.arrived();
    expect(scenes.isAheadOf(SPIRAL)).toBe(false);
  });

  it("is not ahead of the screen in a visit whose scene has always been there", () => {
    const scenes = new AddressScenes(() => "first");
    expect(scenes.isAheadOf(MENGER)).toBe(false);
    show(scenes, "#about", MENGER);
    expect(scenes.isAheadOf(MENGER)).toBe(false);
  });

  it("keeps what was made of the scene on screen where its own never came", () => {
    const { scenes, go } = backToOneStillLoading();
    const edited = { ...SPIRAL, pointSize: 2.5 };

    go("first", link(MENGER), edited);
    scenes.arrived();

    expect(go("second", "", MENGER)).toBe(link(edited));
  });
});
