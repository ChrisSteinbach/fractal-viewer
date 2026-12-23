import { gateArgs } from "./lib/gate-args.mjs";

describe("gateArgs", () => {
  it("reads values, whatever they contain, and switches", () => {
    const args = gateArgs(
      ["url", "mode", "hd"],
      ["--url=https://localhost:4176/?a=b", "--hd"],
    );
    expect(args.get("url")).toBe("https://localhost:4176/?a=b");
    expect(args.get("hd")).toBe(true);
    expect(args.has("mode")).toBe(false);
  });

  it("refuses an address without its key", () => {
    expect(() => gateArgs(["url", "mode"], ["https://localhost:4176"])).toThrow(
      'Unknown argument "https://localhost:4176". This gate takes --url, --mode.',
    );
  });

  it("refuses a key the gate does not read", () => {
    expect(() => gateArgs(["url"], ["--urls=https://localhost"])).toThrow(
      "--urls",
    );
  });
});
