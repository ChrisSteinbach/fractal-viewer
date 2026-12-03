#!/usr/bin/env node
/** Read-only GitHub timing evidence. Usage: node scripts/gpu-ci-metrics.mjs RUN_ID.
 * Durations are elapsed runner allocation, not rounded billable minutes.
 *
 * `--minutes` instead prints the matrix-ordering table for
 * `scripts/gpu-ci-shard-minutes.json`: each successful shard's bench-step
 * minutes, keyed by the scenario that shard ran under the roster at the
 * run's own commit (which must be in the local clone). */
import { execFileSync } from "node:child_process";
import { scenarioRoster } from "./gpu-ci-impact.ts";
const runId = process.argv[2];
if (!/^\d+$/.test(runId ?? ""))
  throw new Error("Pass a numeric Actions run ID");
const minutesMode = process.argv.slice(3).includes("--minutes");
for (const arg of process.argv.slice(3))
  if (arg !== "--minutes") throw new Error(`Unknown argument: ${arg}`);
const api = (path, ...args) =>
  JSON.parse(
    execFileSync("gh", ["api", path, ...args], {
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    }),
  );
const repo = "repos/ChrisSteinbach/fractal-viewer";
const run = api(`${repo}/actions/runs/${runId}`);
const jobs = [];
for (let page = 1; ; page++) {
  const result = api(
    `${repo}/actions/runs/${runId}/jobs?per_page=100&page=${page}`,
  );
  jobs.push(...result.jobs);
  if (jobs.length >= result.total_count || result.jobs.length === 0) break;
}
if (run.status !== "completed")
  throw new Error("Wait for the run to complete before measuring");
const seconds = (start, end) => (Date.parse(end) - Date.parse(start)) / 1000;
const rows = jobs.map((job) => ({
  name: job.name,
  conclusion: job.conclusion,
  seconds:
    job.conclusion === "skipped"
      ? 0
      : seconds(job.started_at, job.completed_at),
  benchSeconds: job.steps
    .filter((step) => /GPU flame agreement/.test(step.name))
    .reduce(
      (sum, step) => sum + seconds(step.started_at, step.completed_at),
      0,
    ),
}));
if (minutesMode) {
  const roster = scenarioRoster(
    execFileSync("git", ["show", `${run.head_sha}:src/app/gpu-bench/main.ts`], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    }),
  );
  const minutes = {};
  for (const row of rows) {
    const shard = /\(shard (\d+)\)$/.exec(row.name);
    if (!shard || row.conclusion !== "success") continue;
    const scenario = roster[Number(shard[1]) - 1];
    if (!scenario) throw new Error(`${row.name} is outside the roster`);
    minutes[scenario.name] = Math.round(row.benchSeconds / 6) / 10;
  }
  if (Object.keys(minutes).length !== roster.length)
    throw new Error(
      `${Object.keys(minutes).length} successful shards for a ${roster.length}-scenario roster; measure a complete green sweep`,
    );
  const sorted = Object.fromEntries(
    Object.entries(minutes).sort((a, b) => b[1] - a[1]),
  );
  console.log(
    JSON.stringify(
      {
        source: `bench-step minutes from ${run.html_url} (${run.created_at.slice(0, 10)}, ${run.head_sha.slice(0, 7)})`,
        minutes: sorted,
      },
      null,
      2,
    ),
  );
  process.exit(0);
}
console.log(
  JSON.stringify(
    {
      url: run.html_url,
      sha: run.head_sha,
      conclusion: run.conclusion,
      wallSeconds: seconds(run.created_at, run.updated_at),
      runnerMinutes: rows.reduce((sum, row) => sum + row.seconds, 0) / 60,
      benchMinutes: rows.reduce((sum, row) => sum + row.benchSeconds, 0) / 60,
      jobs: rows,
    },
    null,
    2,
  ),
);
