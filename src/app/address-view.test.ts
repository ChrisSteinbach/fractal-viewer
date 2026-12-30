import { AddressView } from "./address-view";
import { SAVE_DEBOUNCE_MS } from "./edit-session";
import type { CameraPose } from "../view/orbit";

const FRAME = 16;

/** A page whose view a test moves, frame by frame. */
function page() {
  let camera: CameraPose = { target: [0, 0, 0], radius: 4, theta: 0, phi: 1 };
  let arriving = false;
  let refused = false;
  let now = 0;
  let asked = 0;
  const written: CameraPose[] = [];
  const address = new AddressView({
    camera: () => camera,
    arriving: () => arriving,
    write: () => {
      asked++;
      if (refused) return;
      written.push(camera);
      address.written();
    },
  });
  const frames = (ms: number, each: () => void = () => {}) => {
    for (let passed = 0; passed < ms; passed += FRAME) {
      now += FRAME;
      each();
      address.tick(now);
    }
  };
  frames(FRAME);
  return {
    address,
    written,
    frames,
    look: (view: Partial<CameraPose>) => {
      camera = { ...camera, ...view };
    },
    closer: () => {
      camera = { ...camera, radius: camera.radius * 0.99 };
    },
    arrive: (on: boolean) => {
      arriving = on;
    },
    refuse: (on: boolean) => {
      refused = on;
    },
    asked: () => asked,
    camera: () => camera,
  };
}

const REST = SAVE_DEBOUNCE_MS + FRAME;

describe("the view in the address", () => {
  it("leaves the address of a page alone that was only opened", () => {
    const { frames, written } = page();
    frames(5_000);
    expect(written).toEqual([]);
  });

  it("is written once the view has come to rest, and only once", () => {
    const { camera, frames, closer, written } = page();
    frames(600, closer);
    expect(written).toEqual([]);
    frames(5_000);
    expect(written).toEqual([camera()]);
  });

  it.each<[string, Partial<CameraPose>]>([
    ["distance", { radius: 3 }],
    ["middle", { target: [0, 0.5, 0] }],
    ["angle around", { theta: 0.01 }],
    ["angle above", { phi: 1.2 }],
    ["lens", { fov: 30 }],
    ["roll", { roll: 0.2 }],
    ["endless zoom", { infiniteZoom: true }],
  ])("follows the camera's %s", (_part, view) => {
    const { camera, frames, look, written } = page();
    look(view);
    frames(REST);
    expect(written).toEqual([camera()]);
  });

  it("takes no notice of what adding up the automatic motion leaves over", () => {
    const { frames, look, written } = page();
    let turned = 0;
    frames(5_000, () => {
      turned += 1e-15;
      look({ theta: turned });
    });
    expect(written).toEqual([]);
  });

  it("is written after a hand on the 4D view, which the camera does not show", () => {
    const { address, frames, written } = page();
    frames(600, () => address.moved());
    expect(written).toEqual([]);
    frames(REST);
    expect(written).toHaveLength(1);
  });

  it("waits for a scene to land, though the camera stands still", () => {
    const { arrive, frames, written } = page();
    arrive(true);
    frames(2_000);
    expect(written).toEqual([]);
    arrive(false);
    frames(REST);
    expect(written).toHaveLength(1);
  });

  it("is not written again where an edit has just written it", () => {
    const { address, frames, closer, written } = page();
    frames(100, closer);
    address.written();
    frames(5_000);
    expect(written).toEqual([]);
  });

  it("is written after a flight that an edit's save came in the middle of", () => {
    const { address, camera, frames, closer, written } = page();
    frames(300, closer);
    address.written();
    frames(300, closer);
    frames(REST);
    expect(written).toEqual([camera()]);
  });

  it("asks again now and then while the address cannot be written", () => {
    const app = page();
    app.refuse(true);
    app.look({ radius: 2 });
    app.frames(10 * SAVE_DEBOUNCE_MS);
    expect(app.written).toEqual([]);
    expect(app.asked()).toBeGreaterThan(5);
    expect(app.asked()).toBeLessThanOrEqual(10);
    app.refuse(false);
    app.frames(REST);
    expect(app.written).toEqual([app.camera()]);
  });
});
