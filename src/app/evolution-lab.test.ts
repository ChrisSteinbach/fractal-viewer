import { MUTATION_DOMAINS } from "../remix/mutate-streams";
import type { Preset } from "../examples/presets-catalog";
import type { SavedScene } from "./collection";
import { EvolutionLab } from "./evolution-lab";
import type { EvolutionPicture } from "./evolution-pictures";
import { decodeScene, encodeScene } from "./persist";
import { toSnapshot } from "./scene-snapshot";
import type { SceneSnapshot } from "./scene-snapshot";
import { presetLoadState } from "./preset-load";
import { initialState } from "./state-initial";
import {
  SurfaceLegFrames,
  type SurfaceLegForecastCopy,
} from "./surface-leg-verdict";
import { judgeSurfaceLegVerdict } from "./surface-leg-verdict-worker-core";
import type { EvolutionWorkspaceView } from "./evolution-panel";

/** Custom shapes held right now, so that a scene which leaves the family
 * without letting go of its own shows. */
const leases = vi.hoisted(() => ({ held: 0 }));
vi.mock("../shape/mesh-registry", async (original) => ({
  ...(await original<object>()),
  pinCustomMeshAssets: () => {
    let held = true;
    leases.held += 1;
    return () => {
      if (held) leases.held -= 1;
      held = false;
    };
  },
}));

const sceneOf = (preset: Preset): SceneSnapshot =>
  toSnapshot(presetLoadState(initialState(false), preset));

type Verdict = SurfaceLegForecastCopy | null;

const legFrames = new SurfaceLegFrames(16);
/** What the Timeline says of the way from one scene to another. */
const verdictOn = (from: string, to: string): Verdict =>
  judgeSurfaceLegVerdict(
    {
      id: 0,
      from,
      to,
      where: "next",
      computeAvailable: true,
      computeForced: false,
    },
    legFrames,
  ).verdict;

type Tile = {
  picture?: string;
  label?: string;
  wild?: boolean;
  reason?: string;
} | null;

/** Pictures that tell which renderer they are of. */
const PICTURES = {
  points: new Uint8ClampedArray([1, 1, 1, 255]),
  surface: new Uint8ClampedArray([2, 2, 2, 255]),
};
const nameOf = (picture: EvolutionPicture): string => {
  if (typeof picture === "string") return picture;
  return picture.pixels === PICTURES.points ? "points" : "surface";
};

/** The app as the Lab sees it: one scene on screen, a dialog that keeps what
 * it was told to show, and frames that pass when the test lets them. */
function openApp(screen: SceneSnapshot = sceneOf("sierpinski")) {
  leases.held = 0;
  const app = {
    screen,
    dialogOpen: false,
    /** Whether the user is in Surface. */
    surface: false,
    current: "",
    tiles: [] as Tile[],
    view: null as EvolutionWorkspaceView | null,
    toasts: [] as string[],
    saved: [] as string[],
    collection: [] as SavedScene[],
    arrivals: [] as string[],
    /** The renderers that scenes were opened in. */
    renderers: [] as string[],
    /** The scenes that a picture was drawn of. */
    pictures: [] as SceneSnapshot[],
    loadsCancelled: 0,
    /** The Timeline's last keyframe, while it is one to morph from. */
    keyframe: null as string | null,
    /** Every way that the Timeline was asked about, and what it said. */
    asked: [] as {
      from: string;
      to: string;
      current: () => boolean;
      tone?: "ok" | "warn";
    }[],
    /** What it says to that. */
    verdict: (from: string, to: string): Promise<Verdict> =>
      Promise.resolve(verdictOn(from, to)),
    /** How a load ends: at once by default, or when the test says so. */
    load: (scene: SceneSnapshot): Promise<boolean> => {
      bringOnScreen(scene);
      return Promise.resolve(true);
    },
  };
  /** As the app does it: drawing its panels in between, which reconciles. */
  const bringOnScreen = (scene: SceneSnapshot): void => {
    const resume = lab.pauseReconciling();
    app.screen = scene;
    lab.reconcile();
    resume();
  };
  const frames: (() => void)[] = [];
  let seed = 1;
  const lab: EvolutionLab = new EvolutionLab({
    ui: {
      evolutionSweep: {
        render: vi.fn(),
        paint: vi.fn(),
        applying: vi.fn(),
      },
      flashToast: (message) => app.toasts.push(message),
      mutationsOpen: () => app.dialogOpen,
      openMutations: () => {
        app.dialogOpen = true;
      },
      resetMutationCells: () => {
        app.tiles = Array.from({ length: 8 }, () => null);
      },
      setMutationCurrent: (picture) => {
        app.current = nameOf(picture);
      },
      setMutationCell: (index, picture, wild, label) => {
        app.tiles[index] = { picture: nameOf(picture), label, wild };
      },
      setMutationCellUnavailable: (index, reason) => {
        app.tiles[index] = { reason };
      },
      setEvolutionWorkspace: (view) => {
        app.view = view;
      },
    },
    currentDocument: () => app.screen,
    selectedTransform: () => 0,
    loadScene: (scene, arrival, renderer) => {
      app.arrivals.push(arrival);
      app.renderers.push(renderer);
      return app.load(scene);
    },
    cancelSceneLoad: () => {
      app.loadsCancelled += 1;
    },
    collection: { all: () => app.collection },
    saveToCollection: (encoded) => app.saved.push(encoded),
    hydrateMeshes: () => Promise.resolve(),
    settleView: () => {},
    morphKeyframe: () => app.keyframe,
    morphVerdict: async (from, to, current) => {
      const question: (typeof app.asked)[number] = { from, to, current };
      app.asked.push(question);
      const verdict = await app.verdict(from, to);
      question.tone = verdict?.tone;
      return verdict;
    },
    rollSeed: () => seed++,
    nextFrame: (run) => frames.push(run),
    surfaceShown: () => app.surface,
    pictureView: () => ({ width: 4, height: 3 }),
    pointsPicture: (scene) => {
      app.pictures.push(scene);
      return PICTURES.points;
    },
    surfacePictures: {
      draw: () => Promise.resolve(PICTURES.surface),
      skip: () => {},
      release: () => {},
    },
  });
  const frame = (): void => frames.splice(0).forEach((run) => run());
  /** Let everything that was started come to its end. */
  const settle = async (): Promise<void> => {
    do {
      while (frames.length > 0) frame();
      await new Promise((done) => setTimeout(done, 0));
    } while (frames.length > 0);
  };
  return {
    app,
    lab,
    dialog: lab.handlers,
    settle,
    frame,
    open: async () => {
      lab.handlers.onOpenMutations();
      await settle();
    },
  };
}

/** A load that waits for the test, as one that has to fetch its shapes. */
function heldLoads(app: ReturnType<typeof openApp>["app"]) {
  const waiting: { arrive: () => void; fail: () => void }[] = [];
  app.load = (scene) =>
    new Promise((resolve) => {
      waiting.push({
        arrive: () => {
          app.screen = scene;
          resolve(true);
        },
        fail: () => resolve(false),
      });
    });
  return waiting;
}

const saved = (id: string, scene: SceneSnapshot): SavedScene => ({
  id,
  encoded: encodeScene(scene),
  thumbnail: "",
  createdAt: 0,
});

describe("opening the Lab", () => {
  it.each(["sierpinski", "mengerCarve", "pentatope", "sphairaOrb4"] as const)(
    "puts eight variations of %s around the scene on screen",
    async (preset) => {
      const before = sceneOf(preset);
      const { app, open } = openApp(before);
      await open();
      expect(app.tiles.filter((tile) => tile?.label)).toHaveLength(8);
      expect(app.tiles.map((tile) => tile?.wild)).toEqual([
        ...Array.from({ length: 7 }, () => false),
        true,
      ]);
      expect(app.screen).toBe(before);
    },
  );

  it("comes back with the newest eight of the variations it has", async () => {
    const { app, dialog, settle, open } = openApp();
    await open();
    dialog.onMutateAgain();
    await settle();
    const newest = app.tiles;
    app.dialogOpen = false;
    dialog.onEvolutionClose();
    await open();
    expect(app.tiles).toEqual(newest);
    expect(app.view?.nodeCount).toBe(17);
  });

  it.each(["sierpinski", "pentatope"] as const)(
    "shows %s and its variations in the renderer that is on screen",
    async (preset) => {
      for (const renderer of ["points", "surface"]) {
        const { app, open } = openApp(sceneOf(preset));
        app.surface = renderer === "surface";
        await open();
        expect(app.current).toBe(renderer);
        expect(app.tiles.map((tile) => tile?.picture)).toEqual(
          Array.from({ length: 8 }, () => renderer),
        );
      }
    },
  );

  it("shows a scene that is none of the family's", async () => {
    const { app, lab, settle, open } = openApp();
    await open();
    app.current = "";
    app.screen = sceneOf("menger");
    lab.reconcile();
    await settle();
    expect(app.current).toBe("points");
  });

  it("refuses a sphere-inversion scene and says why", async () => {
    const { app, open } = openApp(sceneOf("inversionPearls"));
    await open();
    expect(app.dialogOpen).toBe(false);
    expect(app.toasts[0]).toMatch(/not available for a sphere-inversion scene/);
  });
});

describe("opening the Lab again after the view has moved", () => {
  /** What a drag, a zoom or automatic motion leaves behind. */
  const turned = (scene: SceneSnapshot): SceneSnapshot => ({
    ...scene,
    camera: { target: [0, 0, 0], radius: 7, theta: 1, phi: 1.2 },
    ...(scene.fourD && {
      fourD: { ...scene.fourD, sliceCenter: scene.fourD.sliceCenter + 0.3 },
    }),
  });
  const seen = ({ camera, fourD }: SceneSnapshot) => ({ camera, fourD });
  const withView = (preset: Preset): SceneSnapshot => ({
    ...sceneOf(preset),
    camera: { target: [0, 0, 0], radius: 4, theta: 0, phi: 1 },
    ...(preset === "pentatope" && {
      fourD: {
        pair: { p: [1, 0, 0, 0], q: [1, 0, 0, 0] },
        sliceOn: true,
        sliceCenter: 0,
        sliceThickness: 0.2,
        sliceRelColor: false,
      },
    }),
  });

  it.each(["sierpinski", "pentatope"] as const)(
    "keeps the family of %s and shows it the way it is seen now",
    async (preset) => {
      const { app, dialog, settle, open } = openApp(withView(preset));
      await open();
      dialog.onMutationPick(3);
      await settle();
      dialog.onEvolutionClose();
      app.screen = turned(app.screen);
      const view = seen(app.screen);
      const pictures = app.pictures.length;

      await open();
      expect(app.view?.detached).toBe(false);
      expect(app.view?.nodeCount).toBe(17);
      // The scene in the middle and the eight around it are drawn anew.
      const redrawn = app.pictures.slice(pictures);
      expect(redrawn).toHaveLength(9);
      expect(redrawn.map(seen)).toEqual(redrawn.map(() => view));

      for (const go of [
        () => dialog.onMutationPick(0),
        dialog.onEvolutionBack,
        dialog.onEvolutionBack,
      ]) {
        go();
        await settle();
        expect(seen(app.screen)).toEqual(view);
      }
    },
  );

  it("draws nothing anew when the view stayed as it was", async () => {
    const { app, dialog, open } = openApp(withView("sierpinski"));
    await open();
    dialog.onEvolutionClose();
    const pictures = app.pictures.length;
    await open();
    expect(app.pictures).toHaveLength(pictures);
  });

  it("finds the scene that Undo brought back and shows it as it is seen now", async () => {
    const { app, lab, dialog, settle, open } = openApp(withView("pentatope"));
    await open();
    const root = app.screen;
    dialog.onMutationPick(0);
    await settle();
    dialog.onEvolutionClose();
    app.screen = turned(root);
    lab.reconcile();
    await open();
    expect(app.view?.currentLabel).toBe("current root");
    dialog.onMutationPick(1);
    await settle();
    expect(seen(app.screen)).toEqual(seen(turned(root)));
  });

  it("leaves a scene that was bred out of the collection its own view", async () => {
    const { app, dialog, settle, open } = openApp(withView("sierpinski"));
    const kept = turned(withView("sierpinski"));
    kept.transforms = kept.transforms.map((map) => ({
      ...map,
      rotation: [0.3, 0, 0],
    }));
    app.collection = [saved("one", kept)];
    await open();
    dialog.onEvolutionCompareCollectionPin("A", "one");
    await settle();
    dialog.onEvolutionComparePin("B");
    dialog.onEvolutionBreed("A");
    await settle();
    expect(app.view?.breedStatus).toMatch(/^Created /);
    const bred = app.view!.currentLabel;
    dialog.onEvolutionBack();
    await settle();
    dialog.onEvolutionClose();
    app.screen = {
      ...app.screen,
      camera: { target: [1, 0, 0], radius: 5, theta: 2, phi: 1 },
    };
    await open();
    dialog.onEvolutionForward();
    await settle();
    expect(app.view?.currentLabel).toBe(bred);
    expect(app.screen.camera).toEqual(kept.camera);
  });

  it("does not take the view of a comparison for that of the family", async () => {
    const { app, dialog, settle, open } = openApp(withView("sierpinski"));
    await open();
    dialog.onMutationPick(0);
    await settle();
    dialog.onEvolutionComparePin("A");
    dialog.onEvolutionBack();
    await settle();
    dialog.onEvolutionCompareShow("A");
    await settle();
    dialog.onEvolutionClose();
    app.screen = turned(app.screen);
    await open();
    expect(app.view?.comparisonActive).toBe("A");
    expect(app.view?.detached).toBe(false);
    dialog.onEvolutionCompareExit();
    await settle();
    expect(app.view?.currentLabel).toBe("current root");
    expect(seen(app.screen)).toEqual(seen(withView("sierpinski")));
  });
});

describe("walking through the family", () => {
  it("brings a picked variation on screen and makes eight of it", async () => {
    const { app, dialog, settle, open } = openApp();
    await open();
    const root = app.screen;
    dialog.onMutationPick(2);
    await settle();
    expect(app.screen).not.toEqual(root);
    expect(app.view?.status).toMatch(/generation pass complete/);
    expect(app.view?.nodeCount).toBe(17);
    expect(app.tiles.every((tile) => tile?.label)).toBe(true);
  });

  it.each(["sierpinski", "pentatope"] as const)(
    "opens a variation of %s in the renderer that its picture shows",
    async (preset) => {
      const { app, dialog, settle, open } = openApp(sceneOf(preset));
      await open();
      dialog.onMutationPick(0);
      await settle();
      app.surface = true;
      dialog.onMutationPick(0);
      await settle();
      expect(app.renderers).toEqual(["points", "surface"]);
      expect(app.current).toBe("surface");
    },
  );

  it.each(["mandelboxClassic", "mandelboxBrick"] as const)(
    "opens variations of %s in Surface, which alone can show them",
    async (preset) => {
      const { app, dialog, settle, open } = openApp(sceneOf(preset));
      await open();
      const ready = app.tiles.findIndex((tile) => tile?.label);
      expect(app.tiles[ready]?.picture).toBe("surface");
      dialog.onMutationPick(ready);
      await settle();
      expect(app.renderers).toEqual(["surface"]);
    },
  );

  it("goes back to the parent and forward again to the same child", async () => {
    const { app, dialog, settle, open } = openApp();
    await open();
    const root = app.screen;
    dialog.onMutationPick(5);
    await settle();
    const child = app.screen;
    dialog.onEvolutionBack();
    await settle();
    expect(app.screen).toEqual(root);
    dialog.onEvolutionForward();
    await settle();
    expect(app.screen).toEqual(child);
    expect(app.view?.nodeCount).toBe(17);
  });

  it("follows the branch that was chosen last", async () => {
    const { app, dialog, settle, open } = openApp();
    await open();
    const branches = app.view!.branches;
    dialog.onEvolutionBranch(branches[6].id);
    expect(app.view?.selectedBranchId).toBe(branches[6].id);
    dialog.onEvolutionForward();
    await settle();
    expect(app.view?.currentLabel).toBe(`current ${branches[6].id}`);
  });

  it("stays where it is when a scene does not load", async () => {
    const { app, dialog, settle, open } = openApp();
    await open();
    const root = app.screen;
    app.load = () => Promise.resolve(false);
    dialog.onMutationPick(0);
    await settle();
    expect(app.screen).toBe(root);
    expect(app.view?.status).toMatch(/selection stayed unchanged/);
    expect(app.view?.busy).toBe(false);
    expect(app.view?.currentLabel).toBe("current root");
  });

  it("ends at the newer of two picks", async () => {
    const { app, dialog, settle, open } = openApp();
    await open();
    const [, , second] = app.view!.branches;
    const loads = heldLoads(app);
    dialog.onMutationPick(1);
    dialog.onMutationPick(2);
    loads[1].arrive();
    loads[0].arrive();
    await settle();
    expect(app.view?.currentLabel).toBe(`current ${second.id}`);
  });

  it("drops a pruned branch with everything under it", async () => {
    const { app, dialog, settle, open } = openApp();
    await open();
    dialog.onMutationPick(0);
    await settle();
    const pruned = app.view!.currentLabel.replace("current ", "");
    dialog.onEvolutionBack();
    await settle();
    dialog.onEvolutionPrune(pruned);
    expect(app.view?.nodeCount).toBe(8);
    expect(app.view?.branches.map(({ id }) => id)).not.toContain(pruned);
    expect(app.toasts.at(-1)).toBe("9 lineage nodes pruned");
  });

  it("holds the custom shapes of the scenes it keeps, and no others", async () => {
    const { app, dialog, settle, open } = openApp();
    await open();
    dialog.onMutationPick(0);
    await settle();
    expect(leases.held).toBe(17);
    dialog.onEvolutionBack();
    await settle();
    dialog.onEvolutionPrune(app.view!.branches[0].id);
    expect(leases.held).toBe(8);
    dialog.onEvolutionReset();
    await settle();
    expect(leases.held).toBe(9);
  });

  it("stops at the most scenes a family may hold", async () => {
    const { app, dialog, settle, open } = openApp();
    await open();
    for (let round = 0; round < 7; round++) {
      dialog.onMutateAgain();
      await settle();
    }
    expect(app.view?.nodeCount).toBe(64);
    expect(app.view?.status).toMatch(/^Lineage cap reached/);
    expect(app.view?.busy).toBe(false);
    const last = app.tiles;
    dialog.onMutateAgain();
    await settle();
    expect(app.tiles).toBe(last);
  });
});

describe("a scene that changes without the Lab", () => {
  it("is found again when Undo brings back one of the family", async () => {
    const { app, lab, dialog, settle, open } = openApp();
    await open();
    const root = app.screen;
    dialog.onMutationPick(0);
    await settle();
    app.screen = root;
    lab.reconcile();
    expect(app.view?.status).toMatch(/^Selected root/);
  });

  it("detaches the Lab until it becomes a new root", async () => {
    const { app, lab, dialog, settle, open } = openApp();
    await open();
    app.screen = sceneOf("menger");
    lab.reconcile();
    expect(app.view?.detached).toBe(true);
    dialog.onMutateAgain();
    await settle();
    expect(app.view?.nodeCount).toBe(9);
    dialog.onEvolutionReset();
    await settle();
    expect(app.view?.detached).toBe(false);
    expect(app.tiles.every((tile) => tile?.label)).toBe(true);
    expect(app.screen).toEqual(sceneOf("menger"));
  });

  it("ends a comparison and detaches the Lab", async () => {
    const { app, lab, dialog, settle, open } = openApp();
    await open();
    dialog.onEvolutionComparePin("A");
    dialog.onEvolutionCompareShow("A");
    await settle();
    app.screen = sceneOf("menger");
    lab.reconcile();
    expect(app.view?.comparisonActive).toBeNull();
    expect(app.view?.comparisonStatus).toMatch(/^Comparison ended because/);
    expect(app.view?.detached).toBe(true);
  });

  it("wins over a pinned scene that is still loading", async () => {
    const { app, lab, dialog, settle, open } = openApp();
    await open();
    dialog.onEvolutionComparePin("A");
    const loads = heldLoads(app);
    dialog.onEvolutionCompareShow("A");
    app.screen = sceneOf("menger");
    lab.reconcile();
    expect(app.loadsCancelled).toBe(1);
    loads[0].fail();
    await settle();
    expect(app.view?.comparisonActive).toBeNull();
    expect(app.view?.comparisonPending).toBe(false);
    expect(app.view?.detached).toBe(true);
  });
});

/** Surface opening is one: it does so a moment after a pick. */
describe("a panel that redraws while the scene stays the same", () => {
  it("lets the variations of a pick be made", async () => {
    const { app, lab, dialog, frame, settle, open } = openApp();
    await open();
    dialog.onMutationPick(0);
    await Promise.resolve();
    frame();
    lab.reconcile();
    await settle();
    expect(app.tiles.every((tile) => tile?.label)).toBe(true);
    expect(app.view?.busy).toBe(false);
  });

  it("lets a pinned scene finish loading", async () => {
    const { app, lab, dialog, settle, open } = openApp();
    await open();
    dialog.onEvolutionComparePin("A");
    const loads = heldLoads(app);
    dialog.onEvolutionCompareShow("A");
    lab.reconcile();
    loads[0].arrive();
    await settle();
    expect(app.loadsCancelled).toBe(0);
    expect(app.view?.comparisonActive).toBe("A");
  });

  it("goes on with a comparison", async () => {
    const { app, lab, dialog, settle, open } = openApp();
    await open();
    dialog.onEvolutionComparePin("A");
    dialog.onMutationPick(0);
    await settle();
    dialog.onEvolutionCompareShow("A");
    await settle();
    lab.reconcile();
    expect(app.view?.comparisonActive).toBe("A");
    expect(app.view?.detached).toBe(false);
  });
});

describe("the undo history", () => {
  it("gets the exact scene back that its text only rounds", async () => {
    const { app, lab, dialog, settle, open } = openApp();
    await open();
    dialog.onMutationPick(3);
    await settle();
    const exact = app.screen;
    expect(decodeScene(encodeScene(exact))).not.toEqual(exact);
    expect(lab.sceneForHistory(lab.historyAuthority())).toEqual(exact);
  });

  it("has only the text of a scene that was edited", async () => {
    const { app, lab, open } = openApp();
    await open();
    app.screen = { ...app.screen, pointSize: app.screen.pointSize + 1 };
    expect(lab.historyAuthority()).toBeUndefined();
    expect(lab.sceneForHistory(undefined)).toBeNull();
  });
});

describe("comparing A and B", () => {
  async function withPinnedChild() {
    const opened = openApp();
    const { app, dialog, settle, open } = opened;
    await open();
    const root = app.screen;
    dialog.onMutationPick(1);
    await settle();
    const child = app.screen;
    dialog.onEvolutionComparePin("A");
    dialog.onEvolutionBack();
    await settle();
    return { ...opened, root, child };
  }

  it("shows a pinned scene and gives the selected one back", async () => {
    const { app, dialog, settle, root, child } = await withPinnedChild();
    dialog.onEvolutionCompareShow("A");
    await settle();
    expect(app.screen).toEqual(child);
    expect(app.view?.comparisonStatus).toMatch(/lineage selection remains/);
    dialog.onEvolutionCompareExit();
    await settle();
    expect(app.screen).toEqual(root);
    expect(app.view?.comparisonActive).toBeNull();
    expect(app.view?.currentLabel).toBe("current root");
  });

  it("gives the selected one back before the shown pin goes", async () => {
    const { app, dialog, settle, root } = await withPinnedChild();
    dialog.onEvolutionCompareShow("A");
    await settle();
    dialog.onEvolutionCompareClear("A");
    await settle();
    expect(app.screen).toEqual(root);
    expect(app.view?.comparisonPins[0].state).toBe("empty");
  });

  it("switches at once when the animation is off", async () => {
    const { app, dialog, settle } = await withPinnedChild();
    dialog.onEvolutionCompareAnimate(false);
    dialog.onEvolutionCompareShow("A");
    await settle();
    expect(app.arrivals.at(-1)).toBe("snap");
  });

  it("keeps a pinned collection scene when the collection changes", async () => {
    const { app, dialog, settle, open } = openApp();
    const kept = sceneOf("menger");
    app.collection = [saved("one", kept)];
    await open();
    dialog.onEvolutionCompareCollectionPin("B", "one");
    await settle();
    app.collection = [];
    dialog.onEvolutionCompareShow("B");
    await settle();
    expect(encodeScene(app.screen)).toBe(encodeScene(kept));
  });

  it("says so when a collection scene cannot be read", async () => {
    const { app, dialog, settle, open } = openApp();
    app.collection = [{ ...saved("one", sceneOf("menger")), encoded: "?" }];
    await open();
    dialog.onEvolutionCompareCollectionPin("B", "one");
    await settle();
    expect(app.view?.comparisonPins[1].state).toBe("empty");
    expect(app.view?.comparisonStatus).toMatch(/B was not acquired/);
    expect(app.view?.busy).toBe(false);
    expect(leases.held).toBe(9);
  });
});

describe("breeding", () => {
  it.each(["sierpinski", "mengerCarve", "pentatope", "sphairaOrb4"] as const)(
    "brings a child of two variations of %s on screen",
    async (preset) => {
      const { app, dialog, settle, open } = openApp(sceneOf(preset));
      await open();
      const root = app.screen;
      dialog.onEvolutionComparePin("A");
      dialog.onMutationPick(1);
      await settle();
      const second = app.screen;
      dialog.onEvolutionComparePin("B");
      dialog.onEvolutionBreed("A");
      await settle();
      expect(app.view?.breedStatus).toMatch(/^Created .* ordered A\/B/);
      expect(app.screen).not.toEqual(root);
      expect(app.screen).not.toEqual(second);
      expect(app.view?.backLabel).toBe("← Retained parent");
    },
  );

  it.each([
    ["mengerCarve", "menger", "they are different kinds of shape"],
    ["sphairaOrb4", "inversionPearls", "a sphere inversion has no children"],
  ] as const)("says why %s and %s cannot breed", async (one, other, why) => {
    const { app, dialog, settle, open } = openApp(sceneOf(one));
    app.collection = [saved("other", sceneOf(other))];
    await open();
    dialog.onEvolutionComparePin("A");
    dialog.onEvolutionCompareCollectionPin("B", "other");
    await settle();
    expect(app.view?.breedReady).toBe(false);
    expect(app.view?.breedStatus).toBe(`A and B cannot breed: ${why}.`);
  });

  it("does not breed a scene with itself", async () => {
    const { app, dialog, settle, open } = openApp();
    await open();
    dialog.onEvolutionComparePin("A");
    dialog.onEvolutionComparePin("B");
    expect(app.view?.breedReady).toBe(false);
    dialog.onEvolutionBreed("A");
    await settle();
    expect(app.view?.nodeCount).toBe(9);
  });
});

describe("what the next variations may change", () => {
  it("leaves a locked trait as it is", async () => {
    const { app, dialog, settle, open } = openApp(sceneOf("pentatope"));
    await open();
    const root = app.screen;
    dialog.onEvolutionLock("spatialGeometry", true);
    dialog.onMutateAgain();
    await settle();
    dialog.onMutationPick(0);
    await settle();
    const places = (scene: SceneSnapshot) =>
      scene.transforms.map(({ position, rotation, scale }) => ({
        position,
        rotation,
        scale,
      }));
    expect(places(app.screen)).toEqual(places(root));
  });

  it("says in plain words why a tile stays empty", async () => {
    const { app, dialog, settle, open } = openApp();
    await open();
    for (const domain of MUTATION_DOMAINS) dialog.onEvolutionLock(domain, true);
    dialog.onMutateAgain();
    await settle();
    expect(app.tiles).toEqual(
      Array.from({ length: 8 }, () => ({
        reason: "Nothing left to change. Unlock a trait.",
      })),
    );
  });

  it("ends the tiles in the making when a lock changes", async () => {
    const { app, dialog, frame, settle, open } = openApp();
    await open();
    dialog.onMutateAgain();
    frame();
    dialog.onEvolutionLock("appearance", true);
    await settle();
    expect(app.view?.status).toMatch(/^Trait locks changed/);
    expect(app.view?.busy).toBe(false);
    expect(app.view?.nodeCount).toBe(10);
  });

  it("keeps saying that a scene loads when a lock changes", async () => {
    const { app, dialog, settle, open } = openApp();
    await open();
    const loads = heldLoads(app);
    dialog.onMutationPick(0);
    dialog.onEvolutionLock("appearance", true);
    expect(app.view?.busy).toBe(true);
    expect(app.view?.status).toMatch(/^Loading/);
    loads[0].arrive();
    await settle();
    expect(app.view?.busy).toBe(false);
  });
});

describe("asking for children that morph from the last keyframe", () => {
  const FADES = "Next leg fades out and in: keep one kind.";
  /** The text of every scene that got a picture since `from`. */
  const drawnSince = (app: ReturnType<typeof openApp>["app"], from: number) =>
    app.pictures.slice(from).map((scene) => encodeScene(scene));

  /** The Lab on a scene that is the last keyframe too, with the option on. */
  async function openAsking(preset: Preset = "sierpinski") {
    const opened = openApp(sceneOf(preset));
    opened.app.keyframe = encodeScene(opened.app.screen);
    await opened.open();
    opened.dialog.onEvolutionMorphConstraint(true);
    return opened;
  }

  it("is off at first, and then the Timeline is not asked", async () => {
    const { app, open } = openApp();
    app.keyframe = encodeScene(app.screen);
    await open();
    expect(app.view?.morphConstraintAvailable).toBe(true);
    expect(app.view?.morphConstraintChecked).toBe(false);
    expect(app.asked).toEqual([]);
  });

  it("says what it needs while there is no keyframe to morph from", async () => {
    const { app, dialog, settle, open } = openApp();
    await open();
    expect(app.view?.morphConstraintAvailable).toBe(false);
    expect(app.view?.morphConstraintNote).toMatch(
      /^Needs a Surface keyframe with continuous motion/,
    );
    dialog.onEvolutionMorphConstraint(true);
    dialog.onMutateAgain();
    await settle();
    expect(app.view?.morphConstraintChecked).toBe(false);
    expect(app.tiles.filter((tile) => tile?.label)).toHaveLength(8);
  });

  it.each(["sierpinski", "mengerCarve", "pentatope"] as const)(
    "fills all eight tiles of %s with scenes that do",
    async (preset) => {
      const { app, dialog, settle } = await openAsking(preset);
      const before = app.pictures.length;
      dialog.onMutateAgain();
      await settle();
      expect(app.tiles.map((tile) => tile?.wild)).toEqual([
        ...Array.from({ length: 7 }, () => false),
        true,
      ]);
      expect(drawnSince(app, before)).toEqual(
        app.asked.filter(({ tone }) => tone === "ok").map(({ to }) => to),
      );
    },
  );

  it.each(["tiledOctahedron", "sphairaOrb4"] as const)(
    "says so when nothing made of %s does, in the Timeline's words",
    async (preset) => {
      const { app, dialog, settle } = await openAsking(preset);
      dialog.onMutateAgain();
      await settle();
      expect(app.tiles).toEqual(
        Array.from({ length: 8 }, () => ({
          reason: "None of these morphs from the last keyframe.",
        })),
      );
      expect(app.view?.status).toBe(
        `No child morphs from the last keyframe. ${verdictOn(app.keyframe!, app.keyframe!)?.text}`,
      );
      expect(app.view?.busy).toBe(false);
    },
  );

  it("passes over the ones that do not, for a pick's children too", async () => {
    const { app, dialog, settle } = await openAsking();
    app.verdict = () =>
      Promise.resolve(
        app.asked.length % 3 === 0
          ? { tone: "ok", text: "" }
          : { tone: "warn", text: FADES },
      );
    dialog.onMutateAgain();
    await settle();
    dialog.onMutationPick(0);
    await settle();
    expect(app.tiles.filter((tile) => tile?.label)).toHaveLength(8);
    expect(app.view?.status).toMatch(/pass complete/);
    // Every third of them passes: eight for the root, and eight for the pick.
    expect(app.asked).toHaveLength(48);
    expect(app.asked.every(({ from }) => from === app.keyframe)).toBe(true);
    const drawn = new Set(drawnSince(app, 0));
    for (const { to, tone } of app.asked) {
      expect(drawn.has(to)).toBe(tone === "ok");
    }
  });

  it("offers no scene that the Timeline cannot judge", async () => {
    const { app, dialog, settle } = await openAsking();
    app.verdict = () => Promise.resolve(null);
    dialog.onMutateAgain();
    await settle();
    expect(app.tiles.filter((tile) => tile?.label)).toEqual([]);
    expect(app.view?.status).toBe("No child morphs from the last keyframe.");
  });

  /** A and B pinned in the root and one of its children. */
  async function openPair(preset: Preset) {
    const opened = await openAsking(preset);
    opened.dialog.onEvolutionComparePin("A");
    opened.dialog.onMutationPick(1);
    await opened.settle();
    opened.dialog.onEvolutionComparePin("B");
    opened.app.asked.length = 0;
    return opened;
  }

  it.each(["sierpinski", "pentatope"] as const)(
    "breeds two scenes of %s into one that does",
    async (preset) => {
      const { app, dialog, frame, settle } = await openPair(preset);
      app.verdict = () =>
        Promise.resolve(
          app.asked.length < 3
            ? { tone: "warn", text: FADES }
            : { tone: "ok", text: "" },
        );
      dialog.onEvolutionBreed("A");
      frame();
      await Promise.resolve();
      await settle();
      expect(app.view?.breedStatus).toMatch(/^Created /);
      expect(encodeScene(app.screen)).toBe(app.asked[2].to);
    },
  );

  it("breeds none, and says so, when no child of the two does", async () => {
    const { app, dialog, settle } = await openPair("sierpinski");
    app.verdict = () => Promise.resolve({ tone: "warn", text: FADES });
    const { screen } = app;
    const kept = app.view?.nodeCount;
    dialog.onEvolutionBreed("A");
    await settle();
    expect(app.view?.breedStatus).toBe(
      `No child morphs from the last keyframe. ${FADES}`,
    );
    expect(app.view?.nodeCount).toBe(kept);
    expect(app.screen).toBe(screen);
    expect(app.view?.busy).toBe(false);
  });

  /** The Timeline takes its time until the test lets it speak. */
  function heldVerdicts(app: ReturnType<typeof openApp>["app"]) {
    const waiting: ((verdict: Verdict) => void)[] = [];
    app.verdict = () => new Promise((resolve) => waiting.push(resolve));
    return waiting;
  }

  it.each([
    ["the dialog closes", "onEvolutionClose"],
    ["it is switched off", "onEvolutionMorphConstraint"],
  ] as const)("drops the tile it waits for when %s", async (_when, leave) => {
    const { app, dialog, settle } = await openAsking();
    const verdicts = heldVerdicts(app);
    const kept = app.view!.nodeCount;
    dialog.onMutateAgain();
    await settle();
    expect(app.view?.busy).toBe(true);
    expect(app.asked[0].current()).toBe(true);
    dialog[leave](false);
    expect(app.asked[0].current()).toBe(false);
    verdicts[0]({ tone: "ok", text: "" });
    await settle();
    app.dialogOpen = false;
    dialog.onOpenMutations();
    await settle();
    expect(app.view?.nodeCount).toBe(kept);
    expect(app.view?.busy).toBe(false);
  });

  it("drops the child it breeds when a pin goes in the meantime", async () => {
    const { app, dialog, settle } = await openPair("sierpinski");
    const verdicts = heldVerdicts(app);
    const kept = app.view?.nodeCount;
    dialog.onEvolutionBreed("A");
    await settle();
    dialog.onEvolutionCompareClear("B");
    verdicts[0]({ tone: "ok", text: "" });
    await settle();
    expect(app.view?.nodeCount).toBe(kept);
    expect(app.view?.busy).toBe(false);
  });

  it("stops breeding when it is switched, and says so", async () => {
    const { app, dialog, settle } = await openPair("sierpinski");
    const verdicts = heldVerdicts(app);
    dialog.onEvolutionBreed("A");
    await settle();
    dialog.onEvolutionMorphConstraint(false);
    expect(app.view?.breedStatus).toMatch(/^Breeding stopped/);
    expect(app.view?.busy).toBe(false);
    const kept = app.view?.nodeCount;
    verdicts[0]({ tone: "ok", text: "" });
    await settle();
    expect(app.view?.nodeCount).toBe(kept);
  });

  it("goes by the keyframe there is, and holds for the next root", async () => {
    const { app, lab, dialog, settle, open } = await openAsking();
    dialog.onEvolutionClose();
    app.keyframe = null;
    await open();
    expect(app.view?.morphConstraintChecked).toBe(false);
    dialog.onMutateAgain();
    await settle();
    expect(app.asked).toEqual([]);

    app.screen = sceneOf("menger");
    lab.reconcile();
    app.keyframe = encodeScene(app.screen);
    dialog.onEvolutionReset();
    await settle();
    expect(app.view?.morphConstraintChecked).toBe(true);
    expect(app.asked[0].from).toBe(app.keyframe);
  });
});

describe("closing the Lab", () => {
  it("ends the tiles in the making", async () => {
    const { app, dialog, frame, settle, open } = openApp();
    await open();
    dialog.onMutateAgain();
    frame();
    app.dialogOpen = false;
    dialog.onEvolutionClose();
    await settle();
    await open();
    expect(app.view?.nodeCount).toBe(10);
  });

  it("leaves the tiles of a pick that is still loading for the next time", async () => {
    const { app, dialog, settle, open } = openApp();
    await open();
    const loads = heldLoads(app);
    dialog.onMutationPick(2);
    app.dialogOpen = false;
    dialog.onEvolutionClose();
    const drawn = app.pictures.length;
    loads[0].arrive();
    await settle();
    expect(app.pictures).toHaveLength(drawn);
    expect(app.view?.nodeCount).toBe(9);
    await open();
    expect(app.view?.nodeCount).toBe(17);
    expect(app.tiles.filter((tile) => tile?.label)).toHaveLength(8);
  });

  it("drops a collection scene that is still being fetched", async () => {
    const { app, dialog, settle, open } = openApp();
    app.collection = [saved("one", sceneOf("menger"))];
    await open();
    dialog.onEvolutionCompareCollectionPin("A", "one");
    app.dialogOpen = false;
    dialog.onEvolutionClose();
    await settle();
    await open();
    expect(app.view?.comparisonPins[0].state).toBe("empty");
    expect(leases.held).toBe(9);
  });
});

it("saves the selected scene alone to the collection", async () => {
  const { app, dialog, settle, open } = openApp();
  await open();
  dialog.onMutationPick(4);
  await settle();
  dialog.onEvolutionSave();
  expect(app.saved).toEqual([encodeScene(app.screen)]);
});
