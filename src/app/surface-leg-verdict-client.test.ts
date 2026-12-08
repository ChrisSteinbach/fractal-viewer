import {
  SURFACE_LEG_VERDICT_PRIORITY,
  SurfaceLegVerdictClient,
} from "./surface-leg-verdict-client";
import type {
  SurfaceLegVerdictAsk,
  SurfaceLegVerdictClientDeps,
} from "./surface-leg-verdict-client";
import type {
  SurfaceLegVerdictRequest,
  SurfaceLegVerdictResult,
} from "./surface-leg-verdict-worker-core";

const { live, row, mark } = SURFACE_LEG_VERDICT_PRIORITY;

/** A leg from one fixed keyframe to `to`. */
function ask(to: string): SurfaceLegVerdictAsk {
  return {
    from: "v1=departure",
    to,
    where: "next",
    computeAvailable: true,
    computeForced: false,
  };
}

/** A client over a fake worker that records what it is sent and replies
 * only when told; inline judgments word the leg's arrival. */
function harness(overrides: Partial<SurfaceLegVerdictClientDeps> = {}) {
  const posted: SurfaceLegVerdictRequest[] = [];
  const inline: SurfaceLegVerdictRequest[] = [];
  let onResult: ((result: SurfaceLegVerdictResult) => void) | null = null;
  let onError: ((error: unknown) => void) | null = null;
  const terminate = vi.fn();
  const client = new SurfaceLegVerdictClient({
    createWorker: (result, error) => {
      onResult = result;
      onError = error;
      return { post: (request) => posted.push(request), terminate };
    },
    judgeInline: (request) => {
      inline.push(request);
      return {
        id: request.id,
        verdict: { tone: "ok", text: `inline ${request.to}` },
      };
    },
    needsPage: () => false,
    defer: (run) => run(),
    ...overrides,
  });
  return {
    client,
    posted,
    inline,
    terminate,
    reply(request: SurfaceLegVerdictRequest, text = `worker ${request.to}`) {
      onResult?.({ id: request.id, verdict: { tone: "ok", text } });
    },
    crash() {
      onError?.(new Error("worker crashed"));
    },
  };
}

describe("SurfaceLegVerdictClient", () => {
  it("judges a leg on the worker and keeps its verdict", async () => {
    const h = harness();

    const verdict = h.client.judge(ask("v1=a"), row);
    h.reply(h.posted[0]);

    expect(await verdict).toEqual({ tone: "ok", text: "worker v1=a" });
    expect(h.client.kept(ask("v1=a"))).toEqual({
      tone: "ok",
      text: "worker v1=a",
    });
  });

  it("answers a kept leg without asking the worker again", async () => {
    const h = harness();
    const first = h.client.judge(ask("v1=a"), row);
    h.reply(h.posted[0]);
    await first;

    await h.client.judge(ask("v1=a"), mark);

    expect(h.posted).toHaveLength(1);
  });

  it("keeps one leg in flight at a time", () => {
    const h = harness();

    void h.client.judge(ask("v1=a"), mark);
    void h.client.judge(ask("v1=b"), mark);

    expect(h.posted.map((r) => r.to)).toEqual(["v1=a"]);
    h.reply(h.posted[0]);
    expect(h.posted.map((r) => r.to)).toEqual(["v1=a", "v1=b"]);
  });

  it("serves the live line before waiting marks", () => {
    const h = harness();
    void h.client.judge(ask("v1=mark-1"), mark);
    void h.client.judge(ask("v1=mark-2"), mark);
    void h.client.judge(ask("v1=live"), live);

    h.reply(h.posted[0]);

    expect(h.posted.map((r) => r.to)).toEqual(["v1=mark-1", "v1=live"]);
  });

  it("drops a waiting leg its asker no longer wants", async () => {
    const h = harness();
    void h.client.judge(ask("v1=a"), mark);
    let wanted = true;
    const dropped = h.client.judge(ask("v1=b"), mark, () => wanted);

    wanted = false;
    h.reply(h.posted[0]);

    expect(await dropped).toBeNull();
    expect(h.posted.map((r) => r.to)).toEqual(["v1=a"]);
  });

  it("shares one judgment between identical asks", async () => {
    const h = harness();

    const first = h.client.judge(ask("v1=a"), mark);
    const second = h.client.judge(ask("v1=a"), live);
    h.reply(h.posted[0]);

    expect(await first).toEqual(await second);
    expect(h.posted).toHaveLength(1);
  });

  it("judges on the page when no worker can be made", async () => {
    const h = harness({ createWorker: () => null });

    const verdict = await h.client.judge(ask("v1=a"), row);

    expect(verdict).toEqual({ tone: "ok", text: "inline v1=a" });
    expect(h.posted).toHaveLength(0);
  });

  it("judges the leg in flight on the page when the worker crashes", async () => {
    const h = harness();
    const verdict = h.client.judge(ask("v1=a"), row);

    h.crash();

    expect(await verdict).toEqual({ tone: "ok", text: "inline v1=a" });
    expect(h.terminate).toHaveBeenCalled();
  });

  it("stays on the page once the worker has crashed", async () => {
    const h = harness();
    const first = h.client.judge(ask("v1=a"), row);
    h.crash();
    await first;

    await h.client.judge(ask("v1=b"), row);

    expect(h.posted.map((r) => r.to)).toEqual(["v1=a"]);
    expect(h.inline.map((r) => r.to)).toEqual(["v1=a", "v1=b"]);
  });

  it("judges a keyframe holding an imported mesh on the page", async () => {
    const h = harness({ needsPage: (encoded) => encoded === "v1=mesh" });

    const verdict = await h.client.judge(ask("v1=mesh"), live);

    expect(verdict).toEqual({ tone: "ok", text: "inline v1=mesh" });
    expect(h.posted).toHaveLength(0);
  });

  it("ignores a reply for a leg no longer in flight", async () => {
    const h = harness();
    const verdict = h.client.judge(ask("v1=a"), row);
    const request = h.posted[0];

    h.reply({ ...request, id: request.id + 100 }, "stale");
    h.reply(request);

    expect(await verdict).toEqual({ tone: "ok", text: "worker v1=a" });
  });
});
