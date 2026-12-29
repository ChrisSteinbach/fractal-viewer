import { announcedPort, startDevServer } from "./lib/dev-server.ts";

/** A program that prints this and then runs on, like a server. */
const saying = (text: string) => [
  process.execPath,
  "-e",
  `console.log(${JSON.stringify(text)}); setInterval(() => {}, 1000)`,
];

describe("where the dev server serves", () => {
  it.each([
    ["plain", "  ➜  Local:   https://localhost:5174/\n"],
    [
      "coloured, as on GitHub",
      "  \u001b[32m➜\u001b[39m  \u001b[1mLocal\u001b[22m:   " +
        "\u001b[36mhttps://localhost:\u001b[1m5174\u001b[22m/\u001b[39m\n",
    ],
  ])("is read from what it prints, %s", (_, text) => {
    expect(announcedPort(text)).toBe(5174);
  });

  it("is not known from its other lines", () => {
    expect(announcedPort("VITE v8.0.0  ready in 312 ms\n")).toBeNull();
  });
});

describe("starting the dev server", () => {
  it("gives its address as soon as it has said it", async () => {
    const server = await startDevServer(
      saying("Local: https://localhost:5199/"),
    );

    server.stop();

    expect(server.base).toBe("https://localhost:5199");
  });

  it("fails when the server ends without having said it", async () => {
    await expect(
      startDevServer([process.execPath, "-e", "process.exit(3)"]),
    ).rejects.toThrow("the dev server ended (3)");
  });
});
