import { OpenedLink } from "./opened-link";
import type { CameraPose } from "../view/orbit";

const VIEW: CameraPose = {
  target: [0.1, -0.2, 0.3],
  radius: 1.4,
  theta: 0.6,
  phi: 1.1,
};

describe("OpenedLink's view", () => {
  it("is held from the moment the link is opened", () => {
    const link = new OpenedLink(() => {});

    link.open("points", VIEW);

    expect(link.holdsView).toBe(true);
  });

  it("is free where the link brought none", () => {
    const link = new OpenedLink(() => {});

    link.open("surface", null);

    expect(link.holdsView).toBe(false);
  });

  it("stays held while the camera does not move", () => {
    const link = new OpenedLink(() => {});
    link.open("points", VIEW);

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
    link.open("points", VIEW);

    link.look({ ...VIEW, ...change });

    expect(link.holdsView).toBe(false);
  });

  it("does not come back when the camera does", () => {
    const link = new OpenedLink(() => {});
    link.open("points", VIEW);
    link.look({ ...VIEW, theta: 2 });

    link.look(VIEW);

    expect(link.holdsView).toBe(false);
  });

  it("stands still while a renderer is chosen", () => {
    const link = new OpenedLink(() => {});
    link.open("surface", VIEW);

    link.rendererChosen("flame");

    expect(link.holdsView).toBe(true);
  });

  it("tells of each change, once", () => {
    const told: boolean[] = [];
    const link: OpenedLink = new OpenedLink(() => told.push(link.holdsView));

    link.letGo();
    link.open("points", VIEW);
    link.open("points", VIEW);
    link.look(VIEW);
    link.letGo();
    link.letGo();

    expect(told).toEqual([true, false]);
  });
});

describe("OpenedLink's renderer", () => {
  it("is asked for until another is chosen", () => {
    const link = new OpenedLink(() => {});
    link.open("surface", VIEW);
    expect(link.asksFor).toBe("surface");

    expect(link.rendererChosen("flame")).toBe(true);

    expect(link.asksFor).toBe("points");
  });

  it("is still asked for when it is the one chosen", () => {
    const link = new OpenedLink(() => {});
    link.open("surface", VIEW);

    expect(link.rendererChosen("surface")).toBe(false);

    expect(link.asksFor).toBe("surface");
  });

  it("leaves the address alone where none was asked for", () => {
    const link = new OpenedLink(() => {});
    link.open("points", VIEW);

    expect(link.rendererChosen("flame")).toBe(false);
  });

  it("is still asked for after the view has moved", () => {
    const link = new OpenedLink(() => {});
    link.open("surface", VIEW);

    link.look({ ...VIEW, theta: 2 });

    expect(link.asksFor).toBe("surface");
  });
});

it("leaves nothing of an OpenedLink once another scene takes its place", () => {
  const link = new OpenedLink(() => {});
  link.open("glass", VIEW);

  link.close();

  expect(link.asksFor).toBe("points");
  expect(link.holdsView).toBe(false);
});
