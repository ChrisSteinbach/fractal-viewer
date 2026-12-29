import { readCoverage } from "./coverage-report.ts";
import { minutesWaited, sourceNumbers, withColumn } from "./health.ts";
import { measureProject } from "./source-measures.ts";

describe("withColumn", () => {
  it("puts the new numbers beside the old, and asks for what it cannot know", () => {
    expect(
      withColumn(
        {
          checks: ["1 Dec 2026 `aaaaaaaa`"],
          rows: new Map([
            ["Circles", ["1"]],
            ["Browser checks", ["39 of 39"]],
          ]),
        },
        "9 Dec 2026 `bbbbbbbb`",
        new Map([
          ["Circles", "0"],
          ["Exports", "5"],
        ]),
      ),
    ).toBe(
      [
        "| What was counted | 1 Dec 2026 `aaaaaaaa` | 9 Dec 2026 `bbbbbbbb` |",
        "| --- | ---: | ---: |",
        "| Circles | 1 | 0 |",
        "| Browser checks | 39 of 39 | ? |",
        "| Exports |  | 5 |",
      ].join("\n"),
    );
  });
});

describe("sourceNumbers", () => {
  const sources = new Map([
    ["src/app/scene.ts", 'import "three";\nexport const a = 1;'],
    ["src/fractal/b.ts", "export const b = 1;"],
    ["src/app/gpu-bench/c.ts", "const c = 1;"],
  ]);
  const numbers = (report: string) =>
    Object.fromEntries(
      sourceNumbers(sources, measureProject(sources), readCoverage(report)),
    );

  it("says how much of each part the unit tests run", () => {
    const { "Of the app": app, ...rest } = numbers(
      "SF:src/app/scene.ts\nDA:1,0\nDA:2,0\nDA:3,1\n" +
        "SF:src/fractal/b.ts\nDA:1,1\n" +
        "SF:src/app/gpu-bench/c.ts\nDA:1,1\nDA:2,1\n",
    );
    expect(app).toBe("33%");
    expect(rest).toMatchObject({
      "Of the fractal core, the unit tests run": "100%",
    });
  });

  it("does not take a missing report for no tests", () => {
    expect(numbers("")).toMatchObject({ "Of the app": "?" });
  });
});

describe("minutesWaited", () => {
  const run = (
    headSha: string,
    from: number,
    to: number,
    conclusion = "success",
  ) => ({
    event: "pull_request",
    headSha,
    createdAt: new Date(from * 60_000).toISOString(),
    updatedAt: new Date(to * 60_000).toISOString(),
    conclusion,
  });

  it("goes from the first run's start to the last one's end", () => {
    expect(minutesWaited([run("a", 1, 9), run("a", 0, 30)])).toBe(30);
  });

  it("takes the middle one, and passes over what failed or still runs", () => {
    expect(
      minutesWaited([
        run("a", 0, 5),
        run("b", 0, 200, "failure"),
        run("c", 0, 100, ""),
        run("d", 0, 30),
        run("e", 0, 40),
      ]),
    ).toBe(30);
  });
});
