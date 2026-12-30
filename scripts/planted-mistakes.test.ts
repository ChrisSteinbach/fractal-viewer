import {
  notPassed,
  ownTests,
  placesIn,
  plant,
  sample,
} from "./planted-mistakes.ts";

/** The source with each of its possible mistakes in turn. */
const versions = (text: string) =>
  placesIn("src/app/a.ts", text).map((mistake) => plant(text, [mistake]));

describe("placesIn", () => {
  it("turns each comparison and each sum around, one at a time", () => {
    expect(versions("const f = (a, b) => a < b && a * 2;")).toEqual([
      "const f = (a, b) => a < b || a * 2;",
      "const f = (a, b) => a <= b && a * 2;",
      "const f = (a, b) => a < b && a / 2;",
    ]);
  });

  it("reverses a condition or an answer, and leaves a call out", () => {
    expect(versions("function f() { if (a) g(1); return true; }")).toEqual([
      "function f() { if (!(a)) g(1); return true; }",
      "function f() { if (a) void 0; return true; }",
      "function f() { if (a) g(1); return false; }",
    ]);
  });

  it("passes over what is no arithmetic, and what runs once on loading", () => {
    expect(versions("const n = 1 + 2; const f = () => `a` + n;")).toEqual([]);
  });

  it("says where the mistake is", () => {
    const [{ line, column, was, now }] = placesIn(
      "src/app/a.ts",
      "const f = (a) =>\n  a > 0;",
    );
    expect({ line, column, was, now }).toEqual({
      line: 2,
      column: 5,
      was: ">",
      now: ">=",
    });
  });
});

describe("plant", () => {
  const text = "const f = (a, b) => a < b && a > 0;";

  it("puts several mistakes into one file", () => {
    expect(plant(text, placesIn("src/app/a.ts", text))).toBe(
      "const f = (a, b) => a <= b || a >= 0;",
    );
  });

  it("refuses a file that has changed since", () => {
    expect(() =>
      plant(`// new\n${text}`, placesIn("src/app/a.ts", text)),
    ).toThrow("src/app/a.ts:1 is not what it was");
  });
});

describe("sample", () => {
  const places = ["src/app/a.ts", "src/shape/b.ts"].flatMap((path) =>
    placesIn(path, "const f = (a, b) => a < b && a > 0 && a === b;"),
  );
  const names = (seed: number) =>
    sample(places, 6, seed).map(
      ({ path, column }) => `${path}:${String(column)}`,
    );

  it("takes half from the app and half from the rest, none of them twice", () => {
    expect(names(1).filter((name) => name.startsWith("src/app/"))).toHaveLength(
      3,
    );
    expect(new Set(names(1)).size).toBe(6);
  });

  it("gives the same places for the same seed, and others for another", () => {
    expect(names(1)).toEqual(names(1));
    expect(names(1)).not.toEqual(names(2));
  });
});

describe("ownTests", () => {
  const tests = [
    "src/app/ui.test.ts",
    "src/distance/surface-de.test.ts",
    "src/distance/surface-de-4d.test.ts",
    "src/distance/surface-density.test.ts",
    "src/distance/toast.test.ts",
  ];

  it("takes the tests that carry the file's name", () => {
    expect(ownTests("src/distance/surface-de-4d.ts", tests)).toEqual([
      "src/distance/surface-de-4d.test.ts",
    ]);
  });

  it("takes those of the nearest family where a file has none", () => {
    expect(ownTests("src/distance/surface-de-stamps.ts", tests)).toEqual([
      "src/distance/surface-de.test.ts",
      "src/distance/surface-de-4d.test.ts",
    ]);
  });

  it("knows none for a file without any relative", () => {
    expect(ownTests("src/app/toast.ts", tests)).toEqual([]);
  });
});

describe("notPassed", () => {
  it("names the files that failed, hang or lost their process", () => {
    expect(
      notPassed(
        "began src/a.test.ts\nbegan src/b.test.ts\npassed src/a.test.ts\n",
      ),
    ).toEqual(["src/b.test.ts"]);
  });

  it("names a file with an error outside of its tests, once", () => {
    expect(
      notPassed(
        "began src/a.test.ts\nbegan src/b.test.ts\npassed src/a.test.ts\n" +
          "broke src/a.test.ts\nbroke src/b.test.ts\n",
      ),
    ).toEqual(["src/b.test.ts", "src/a.test.ts"]);
  });

  it("suspects every file when an error names none", () => {
    expect(notPassed("began src/a.test.ts\npassed src/a.test.ts\n")).toEqual([
      "src/a.test.ts",
    ]);
  });
});
