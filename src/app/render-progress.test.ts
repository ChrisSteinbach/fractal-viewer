import { RenderProgress } from "./render-progress";

describe("a picture's progress", () => {
  it("is nothing before anything was drawn", () => {
    const progress = new RenderProgress();
    expect(progress.finished("flame")).toBe(false);
    expect(progress.share("flame")).toBe(0);
  });

  it("grows to finished, each renderer on its own", () => {
    const progress = new RenderProgress();
    progress.report("flame", 25, 100);
    expect(progress.share("flame")).toBe(0.25);
    expect(progress.finished("flame")).toBe(false);

    progress.report("flame", 100, 100);

    expect(progress.finished("flame")).toBe(true);
    expect(progress.finished("solid")).toBe(false);
    expect(progress.share("solid")).toBe(0);
  });

  it("never reads as more than all of it", () => {
    const progress = new RenderProgress();
    progress.report("flame", 150, 100);
    expect(progress.share("flame")).toBe(1);
  });

  it("goes back when the user asks for more of a finished one", () => {
    const progress = new RenderProgress();
    progress.report("solid", 100, 100);
    progress.report("solid", 100, 400);
    expect(progress.finished("solid")).toBe(false);
    expect(progress.share("solid")).toBe(0.25);
  });

  it("is nothing again when a new picture starts", () => {
    const progress = new RenderProgress();
    progress.report("glass", 1, 1);
    progress.restart("glass");
    expect(progress.finished("glass")).toBe(false);
    expect(progress.share("glass")).toBe(0);
  });

  it("has no share where there is nothing to do", () => {
    const progress = new RenderProgress();
    progress.report("surface", 0, 0);
    expect(progress.share("surface")).toBe(0);
    expect(progress.finished("surface")).toBe(true);
  });
});

describe("waiting for a picture", () => {
  /** Notes when `progress` calls. */
  const listen = (progress: RenderProgress) => {
    const heard = vi.fn();
    void progress.next().then(heard);
    return heard;
  };
  const settled = () => new Promise((resolve) => setTimeout(resolve));

  it("calls everybody who waits, once", async () => {
    const progress = new RenderProgress();
    const [one, two] = [listen(progress), listen(progress)];
    await settled();
    expect(one).not.toHaveBeenCalled();

    progress.changed();
    progress.changed();
    await settled();

    expect(one).toHaveBeenCalledTimes(1);
    expect(two).toHaveBeenCalledTimes(1);
  });

  it("does not call for what came before", async () => {
    const progress = new RenderProgress();
    progress.changed();
    const heard = listen(progress);
    await settled();
    expect(heard).not.toHaveBeenCalled();
  });

  it("can wait again for the one after", async () => {
    const progress = new RenderProgress();
    const heard = vi.fn();
    const twice = async () => {
      await progress.next();
      heard(1);
      await progress.next();
      heard(2);
    };
    void twice();

    progress.changed();
    await settled();
    expect(heard.mock.calls).toEqual([[1]]);
    progress.changed();
    await settled();

    expect(heard.mock.calls).toEqual([[1], [2]]);
  });
});

describe("waiting for a picture that starts over", () => {
  const settled = () => new Promise((resolve) => setTimeout(resolve));
  function setUp() {
    const progress = new RenderProgress();
    const app = { gone: false, answer: null as boolean | null };
    return {
      app,
      progress,
      /** Something happens, and whoever waits has heard of it. */
      after: async (what: () => void) => {
        what();
        progress.changed();
        await settled();
        return app.answer;
      },
      wait: () =>
        void progress
          .redrawn("flame", () => app.gone)
          .then((answer) => (app.answer = answer)),
    };
  }

  it("does not take the last word on the old one for the new one", async () => {
    const { after, progress, wait } = setUp();
    progress.report("flame", 100, 100);
    wait();
    expect(await after(() => progress.report("flame", 100, 100))).toBeNull();
    expect(await after(() => progress.restart("flame"))).toBeNull();
    expect(await after(() => progress.report("flame", 60, 100))).toBeNull();
    expect(await after(() => progress.report("flame", 100, 100))).toBe(true);
  });

  it("is over with the next one where the old one never was finished", async () => {
    const { after, progress, wait } = setUp();
    progress.report("flame", 60, 100);
    wait();
    // It may start over more than once.
    expect(await after(() => progress.restart("flame"))).toBeNull();
    expect(await after(() => progress.report("flame", 100, 100))).toBe(true);
  });

  it("is over when none will come", async () => {
    for (const drawn of [60, 100]) {
      const { after, app, progress, wait } = setUp();
      progress.report("flame", drawn, 100);
      wait();
      expect(await after(() => undefined)).toBeNull();
      expect(await after(() => (app.gone = true))).toBe(false);
    }
  });
});
