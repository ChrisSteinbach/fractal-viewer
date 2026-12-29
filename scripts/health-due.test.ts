import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  countMerges,
  DUE,
  lastCommit,
  readResults,
  REFUSED,
} from "./health-due.mjs";

describe("the table of results", () => {
  const document = [
    "# Health check",
    "",
    "| When | Who |",
    "| ---- | --- |",
    "| now  | you |",
    "",
    "| What was counted | 1 Dec 2026 `aaaaaaaa` | 9 Dec 2026 `bbbbbbbb` |",
    "| ---------------- | --------------------: | --------------------: |",
    "| Circles          |                     1 |                     0 |",
    "",
    "| Another | table |",
  ].join("\n");

  it("gives every number under its health check", () => {
    expect(readResults(document)).toEqual({
      checks: ["1 Dec 2026 `aaaaaaaa`", "9 Dec 2026 `bbbbbbbb`"],
      rows: new Map([["Circles", ["1", "0"]]]),
    });
  });

  it("says which commit the last one looked at", () => {
    expect(lastCommit(readResults(document).checks)).toBe("bbbbbbbb");
  });

  it("can be read in the project's own document", () => {
    const own = readFileSync(
      join(import.meta.dirname, "../docs/health-check.md"),
      "utf8",
    );
    expect(lastCommit(readResults(own).checks)).toMatch(/^[0-9a-f]{8}$/);
  });
});

describe("countMerges", () => {
  it("takes commits made within three seconds for one merge", () => {
    expect(countMerges([100, 101, 104, 200, 260, 260])).toBe(3);
  });

  it("counts none where nothing was merged", () => {
    expect(countMerges([])).toBe(0);
  });
});

describe("the script", () => {
  /** What it says in a project with so many merges since its health check. */
  function after(
    merges: number,
    { refuse = false, commit = "", env = {} } = {},
  ): { code: number | null; text: string } {
    const cwd = mkdtempSync(join(tmpdir(), "health-"));
    const git = (at: number, ...args: string[]) =>
      execFileSync("git", args, {
        cwd,
        encoding: "utf8",
        env: {
          PATH: process.env.PATH,
          GIT_AUTHOR_NAME: "a",
          GIT_AUTHOR_EMAIL: "a@example.com",
          GIT_COMMITTER_NAME: "a",
          GIT_COMMITTER_EMAIL: "a@example.com",
          GIT_COMMITTER_DATE: `@${String(at)} +0000`,
        },
      }).trim();
    git(0, "init", "-q");
    const tree = git(0, "write-tree");
    let tip = git(1_000_000, "commit-tree", tree, "-m", "looked at");
    const looked = commit || tip.slice(0, 8);
    for (let i = 1; i <= merges; i++)
      tip = git(1_000_000 + 60 * i, "commit-tree", tree, "-p", tip, "-m", "x");
    git(0, "update-ref", "HEAD", tip);
    mkdirSync(join(cwd, "docs"));
    writeFileSync(
      join(cwd, "docs/health-check.md"),
      `| What was counted | 1 Dec 2026 \`${looked}\` |\n| --- | --- |\n| a | 1 |\n`,
    );
    const { status, stdout } = spawnSync(
      process.execPath,
      [
        join(import.meta.dirname, "health-due.mjs"),
        ...(refuse ? ["--refuse"] : []),
      ],
      { cwd, encoding: "utf8", env: { PATH: process.env.PATH, ...env } },
    );
    return { code: status, text: stdout };
  }

  it("only counts while none is due", () => {
    expect(after(DUE - 1)).toEqual({
      code: 0,
      text: `24 pull requests merged since the last health check. The next one is due at 25.\n`,
    });
  });

  it("says so when one is due, and a deploy still goes ahead", () => {
    const { code, text } = after(DUE, { refuse: true });
    expect(text).toMatch(/^A health check is due: 25 /);
    expect(code).toBe(0);
  });

  it("stops a deploy when it is overdue, and nothing else", () => {
    expect(after(REFUSED, { refuse: true }).code).toBe(1);
    expect(after(REFUSED).code).toBe(0);
  });

  it("stops a deploy when it cannot count", () => {
    const { code, text } = after(1, { refuse: true, commit: "abcdef12" });
    expect(text).toMatch(/^Cannot tell .* abcdef12 is not on HEAD\.$/m);
    expect(code).toBe(1);
  });

  it("puts a warning on GitHub's page of the pull request", () => {
    const { text } = after(REFUSED, { env: { GITHUB_ACTIONS: "true" } });
    expect(text).toMatch(/^::warning title=Health check::/);
  });
});
