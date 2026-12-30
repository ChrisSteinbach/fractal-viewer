# `src/points/` — the renderer that shows the points

The worker that lands them and the scene that draws them.

- `points-scene.ts` owns the installed cloud, replay cursor, display style,
  slice, depth fog and project-then-invert echo. Its landed bounds and rotor
  drive the guide projection and the sphere shared with Flame and Solid.
  The fog and echo tint and palette are also inputs to both Surface engines.
  `points-scene-materials.ts` creates the shared geometry, shaders, bloom and
  EDL resources. `points-scene-views.ts` keeps axis cameras and computes the
  same panes for drawing and picking. An export uses the current camera alone.
- `cloud-worker.ts` / `cloud-worker-core.ts` — point cloud generation worker:
  one-shot request/response, seeded chaos game, colors + 4D transforms
  baked worker-side. `cullHiddenPoints` applies `Transform.opacity` to
  every IFS cloud (3D, 4D, tiled) before colors and framing: per-point
  arrays compact together, while bounds, centre and radii stay the whole
  orbit's (4D Flame/Solid support reads them), and a tiling's fill
  disclosure reads the pre-cull count. With the echo on, the result carries
  the balloon sphere (`cloudResultBalloonBall`, over `balloon-ball.ts`); a
  cloud that landed with it off resolves one when the echo is enabled.
- `cloud-generator.ts` — main-thread cloud worker client: at most one request
  in flight, latest wins, OR-merges coalesced flags. Without a worker (its
  script is gone, it crashed) it computes on the main thread, each time in a
  task of its own: A CLOUD NEVER LANDS INSIDE THE CALL THAT ASKED FOR IT, since
  a load arms what its landing brings (renderer, view) just after its request
  went out. `settle()` for offline export. Pure, tested.
