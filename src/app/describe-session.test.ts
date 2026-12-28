import { createDescribeSession } from "./describe-session";
import type { ShortenOutcome } from "./shorten-url";
import { initialState } from "./state-initial";

/** A dialog that is only its text, and a shortener answered by hand. */
function session({ mesh = false, copied = true } = {}) {
  let text = "";
  let note: string | undefined;
  const toasts: string[] = [];
  const asked: ((outcome: ShortenOutcome) => void)[] = [];
  let links = 0;
  const { handlers } = createDescribeSession({
    state: () => initialState(true),
    meshScene: () => mesh,
    linkToScreen: () => ({
      url: `https://long/${++links}`,
      renderMode: "points",
    }),
    shorten: () => new Promise((resolve) => asked.push(resolve)),
    copy: () => Promise.resolve(copied),
    ui: {
      paletteNameFor: () => "Spectrum",
      openDescribe: () => {},
      setDescribeText: (value, linkNote) => {
        text = value;
        note = linkNote;
      },
      describeTextValue: () => text,
      setDescribeLinkAvailability: () => {},
      flashToast: (message) => toasts.push(message),
    },
  });
  return {
    handlers,
    asked,
    toasts,
    text: () => text,
    note: () => note,
    edit: (value: string) => (text = value),
    /** Answer the shortener's nth question and let the swap run. */
    answer: async (n: number) => {
      asked[n]({ ok: true, shortUrl: `https://short/${n + 1}` });
      await Promise.resolve();
    },
  };
}

describe("createDescribeSession", () => {
  it("swaps in the short link when it arrives", async () => {
    const dialog = session();
    dialog.handlers.onDescribeOpen();
    dialog.handlers.onDescribeLinkChange(true);
    await dialog.answer(0);
    expect(dialog.text()).toMatch(/https:\/\/short\/1$/);
    expect(dialog.note()).toBe("link shortened via da.gd");
  });

  it("keeps one link through rerolls", () => {
    const dialog = session();
    dialog.handlers.onDescribeOpen();
    dialog.handlers.onDescribeLinkChange(true);
    dialog.handlers.onDescribeReroll();
    expect(dialog.text()).toMatch(/https:\/\/long\/1$/);
    expect(dialog.asked).toHaveLength(1);
  });

  it("leaves text the user edited while the link was on its way", async () => {
    const dialog = session();
    dialog.handlers.onDescribeOpen();
    dialog.handlers.onDescribeLinkChange(true);
    dialog.edit("my own words");
    await dialog.answer(0);
    expect(dialog.text()).toBe("my own words");
  });

  it("ignores a short link asked for before the dialog was reopened", async () => {
    const dialog = session();
    dialog.handlers.onDescribeOpen();
    dialog.handlers.onDescribeLinkChange(true);
    dialog.handlers.onDescribeOpen();
    dialog.handlers.onDescribeLinkChange(true);
    await dialog.answer(0);
    expect(dialog.text()).toMatch(/https:\/\/long\/2$/);
  });

  it("drops the link when unticked, and takes a fresh one when ticked", () => {
    const dialog = session();
    dialog.handlers.onDescribeOpen();
    dialog.handlers.onDescribeLinkChange(true);
    dialog.handlers.onDescribeLinkChange(false);
    expect(dialog.text()).not.toContain("https://");
    dialog.handlers.onDescribeLinkChange(true);
    expect(dialog.text()).toMatch(/https:\/\/long\/2$/);
  });

  it("adds no link to a scene with a local mesh", () => {
    const dialog = session({ mesh: true });
    dialog.handlers.onDescribeOpen();
    dialog.handlers.onDescribeLinkChange(true);
    expect(dialog.text()).not.toContain("https://");
  });

  it("says when the clipboard refused", async () => {
    const dialog = session({ copied: false });
    dialog.handlers.onDescribeOpen();
    dialog.handlers.onDescribeCopy();
    await Promise.resolve();
    expect(dialog.toasts).toEqual(["Couldn't copy the description"]);
  });
});
