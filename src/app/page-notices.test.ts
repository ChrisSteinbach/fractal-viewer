// @vitest-environment jsdom
import {
  installCrashReporting,
  renderErrorRecovery,
  showError,
  showRenderError,
  showUpdateBanner,
} from "./page-notices";

beforeEach(() => {
  document.body.replaceChildren();
  const add = (tag: string, id: string, parent: Element = document.body) => {
    const element = parent.appendChild(document.createElement(tag));
    element.id = id;
    return element;
  };
  add("div", "loading").textContent = "Loading";
  add("div", "error").style.display = "none";
  const banner = add("div", "updateBanner");
  banner.className = "hidden";
  add("button", "updateReloadBtn", banner);
  add("button", "updateDismissBtn", banner);
  const notice = add("div", "renderError");
  notice.className = "hidden";
  notice.appendChild(document.createElement("span"));
  add("button", "renderErrorDismissBtn", notice);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

const byId = (id: string) => document.getElementById(id)!;

describe("the fatal error box", () => {
  it("replaces the loading screen with the message", () => {
    showError("No WebGL.");

    expect(byId("error").textContent).toBe("No WebGL.");
    expect(byId("error").style.display).toBe("block");
    expect(byId("loading").style.display).toBe("none");
  });
});

describe("the render-failed notice", () => {
  it("does not keep an earlier caller's message", () => {
    showRenderError("Glass failed.");

    showRenderError();

    expect(byId("renderError").textContent).toContain(
      "Render failed — try reloading.",
    );
  });

  it("goes away when dismissed", () => {
    showRenderError();

    byId("renderErrorDismissBtn").click();

    expect(byId("renderError").classList.contains("hidden")).toBe(true);
  });

  it("stays visible until the next render has a picture", () => {
    showRenderError("Surface lost its context.");
    const firstPicture = renderErrorRecovery();

    expect(byId("renderError").classList.contains("hidden")).toBe(false);
    firstPicture();

    expect(byId("renderError").classList.contains("hidden")).toBe(true);
  });

  it("keeps a failure that happened after the renderer started", () => {
    showRenderError("Surface lost its context.");
    const firstPicture = renderErrorRecovery();
    showRenderError("Solid stopped.");

    firstPicture();

    expect(byId("renderError").classList.contains("hidden")).toBe(false);
    expect(byId("renderError").textContent).toContain("Solid stopped.");
  });
});

describe("the update banner", () => {
  it("accepts the update once however often it was shown", () => {
    const accept = vi.fn();
    showUpdateBanner(accept);
    showUpdateBanner(accept);

    byId("updateReloadBtn").click();

    expect(accept).toHaveBeenCalledTimes(1);
  });

  it("goes away when dismissed, without accepting", () => {
    const accept = vi.fn();
    showUpdateBanner(accept);

    byId("updateDismissBtn").click();

    expect(byId("updateBanner").classList.contains("hidden")).toBe(true);
    expect(accept).not.toHaveBeenCalled();
  });
});

describe("crash reporting", () => {
  /** A window of its own, so one test's listeners never hear another's. */
  function crashing(): EventTarget {
    const target = new EventTarget();
    installCrashReporting(target as unknown as Window);
    return target;
  }
  const rejection = (reason: unknown) =>
    Object.assign(new Event("unhandledrejection"), { reason });

  it("shows the first error only", () => {
    const target = crashing();

    target.dispatchEvent(rejection(new Error("first")));
    target.dispatchEvent(rejection(new Error("second")));

    expect(byId("error").textContent).toBe("Something went wrong: first");
  });

  it("shows an uncaught error's message", () => {
    const target = crashing();

    target.dispatchEvent(
      Object.assign(new Event("error"), { message: "boom" }),
    );

    expect(byId("error").textContent).toBe("Something went wrong: boom");
  });

  it("cuts a long rejected object short", () => {
    const target = crashing();

    target.dispatchEvent(rejection({ text: "x".repeat(500) }));

    expect(byId("error").textContent.length).toBeLessThan(240);
    expect(byId("error").textContent).toMatch(/…$/);
  });

  it("says so when the value has no words", () => {
    const target = crashing();

    target.dispatchEvent(rejection(undefined));

    expect(byId("error").textContent).toBe(
      "Something went wrong: unknown error",
    );
  });
});
