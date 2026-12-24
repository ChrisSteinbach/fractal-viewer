import { OpenedLink } from "./opened-link";
import type { CameraPose } from "./orbit";

const VIEW: CameraPose = {
  target: [0.1, -0.2, 0.3],
  radius: 1.4,
  theta: 0.6,
  phi: 1.1,
};

describe("OpenedLink's view", () => {
  it("is held from the moment the link is opened", () => {
    const link = new OpenedLink(() => {});

    link.open(VIEW);

    expect(link.holdsView).toBe(true);
  });

  it("is free where the link brought none", () => {
    const link = new OpenedLink(() => {});

    link.open(null);

    expect(link.holdsView).toBe(false);
  });

  it("stays held while the camera does not move", () => {
    const link = new OpenedLink(() => {});
    link.open(VIEW);

    link.look({ ...VIEW, target: [...VIEW.target] });

    expect(link.holdsView).toBe(true);
  });

  it.each<[string, Partial<CameraPose>]>([
    ["turned", { theta: 0.61 }],
    ["tilted", { phi: 1.11 }],
    ["zoomed", { radius: 1.39 }],
    ["zoomed by its lens", { fov: 20 }],
    ["rolled", { roll: 0.1 }],
    ["shifted", { target: [0.1, -0.2, 0.31] }],
  ])("is let go once the camera is %s", (_how, change) => {
    const link = new OpenedLink(() => {});
    link.open(VIEW);

    link.look({ ...VIEW, ...change });

    expect(link.holdsView).toBe(false);
  });

  it("does not come back when the camera does", () => {
    const link = new OpenedLink(() => {});
    link.open(VIEW);
    link.look({ ...VIEW, theta: 2 });

    link.look(VIEW);

    expect(link.holdsView).toBe(false);
  });

  it("tells of each change, once", () => {
    const told: boolean[] = [];
    const link: OpenedLink = new OpenedLink(() => told.push(link.holdsView));

    link.letGo();
    link.open(VIEW);
    link.open(VIEW);
    link.look(VIEW);
    link.letGo();
    link.letGo();

    expect(told).toEqual([true, false]);
  });
});
