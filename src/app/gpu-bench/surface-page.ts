/**
 * Surface's page: its one long section, whose legs, fixtures and verdict are in
 * docs/gpu-bench-surface.md. It runs by hand (`npm run bench:surface`), not in CI.
 */
import { openPage, requireElement, runPage } from "./page";
import { buildSurfaceSectionDom } from "./surface-canvases";
import { parseSurfaceConfig } from "./surface-config";
import type { SurfaceDeResults } from "./surface-rows";
import { surfaceEnvelopeInputs } from "./surface-page-scenes";
import { runSurfaceDeSection } from "./surface-section";

await runPage(async (params) => {
  const config = parseSurfaceConfig(params);
  const dom = buildSurfaceSectionDom(requireElement<HTMLElement>("scenarios"));
  const { results, show, activity, addRun } = await openPage<{
    surfaceDe?: SurfaceDeResults;
  }>({});
  return addRun("Run", async () => {
    window.__BENCH_ACTIVE__ = "surface-de";
    // It takes minutes, so what it has so far is in the open meanwhile.
    await runSurfaceDeSection(
      config,
      dom,
      activity,
      (soFar) => {
        results.surfaceDe = soFar;
        show();
      },
      surfaceEnvelopeInputs,
    );
  });
});
