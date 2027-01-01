# `src/flame/` — the renderer that counts points per pixel

The accumulator, its worker and what it makes of the counts. The kernels that land the
points on the graphics card are in [chaos.md](chaos.md).

- `flame-params.ts` defines authored Flame settings and their defaults and
  ranges for both dimensions. The app and the graphics comparison import them.
- `flame-look-morph.ts` — the non-geometry half of a continuous-motion
  timeline leg: palette + tonemap/estimator blend beside `lerpSystem`
  (which leaves colour to the app). Palettes blend as their shared 256×3
  LUTs, handed on as a 256-entry classic ramp (whose LUT is its entries);
  `"legacy"` (per-transform hue, no gradient) and `highlightPower`
  absent-vs-present are different code paths, so they SWITCH at t = 0.5
  rather than lerp. Endpoints by reference. Shared by 3D and 4D. Pure,
  tested.
- `flame.ts` — CPU fractal-flame: `accumulateFlame` (2D histogram). The display
  stages that the 3D and 4D renders share are `flame-histogram.ts` (the one histogram layout, what a deposit weight means
  in it, and the supersample budget), `flame-downsample.ts` (the preview's
  fixed-radius filter), `flame-adaptive.ts` (density estimation) and
  `flame-tonemap.ts`. `tonemapFlame` (exposure/gamma/vibrancy, and flam3's optional
  `highlightPower`: absent is the per-channel clip, `>= 0` the
  hue-preserving one — `docs/flame-interop.md` "Highlight power"; the
  tone-map is CPU-only, so it has no WGSL mirror and serves 3D and 4D
  alike). CPU oracle for `chaos-gpu.ts`.
  The tone-map anchor is the MEAN deposited density (`hitMass`/buckets,
  `log1p(h/mean)/log1p(32)`), never the hottest bucket — a ratio, so
  exposure is invariant under budget, pooling and deposit weights;
  `maxHits` is an instrument. `flame-differential.harness.ts` is the
  fidelity sheet; the finished adaptive pass is the banded
  `createAdaptiveDownsampleJob` (plan fixes the total; bands yield through
  the scheduler, `estimateProgress` drives the determinate bar, quick
  passes emit none). It is flam3's density estimation as a SCATTER: each
  source spreads with flam3's kernel (`exp(-4.5 d²/h²)`, cut at
  `ceil(h) - 1`) at the width its own home-block count selects
  (`h = (radius·ss + 1) / count^curve`), box-summed into output cells,
  edge sources renormalized so no mass leaves the frame. NEVER A
  PER-OUTPUT-CELL GATHER: that pulled every filament into a halo of the
  widest kernel (leg B lit coverage 59.5% vs flam3's 41.6%; the scatter
  42.5%) — record in `docs/flame-interop.md`. The class map
  (`adaptiveClassMap`) is the one definition both engines use; the GPU
  computes the same sum as a gather weighted by each SOURCE's class.
  Cost: `flame-density-estimate.harness.ts`.
  Its optional balloon echo deposits one full-weight, tint-only splat into
  that SAME histogram — no separate compositing, conformal magnification
  or radial fade (`scripts/flame-balloon.harness.ts`).
- `flame-4d.ts` — 4D twin (`accumulateFlame4`), CPU oracle for
  `chaos-gpu-4d.ts`; slices with `0.06` ghost floor (not solid's `0`). Its
  balloon path reduces through the worker's current settled rotor first,
  inverts the visible
  3D point, then applies the camera — never a 4D inversion. The worker
  re-derives the balloon sphere on a live system edit and re-poses its
  centre on a view edit (`balloon-ball.ts`).
- `flame-gpu-backend.ts` — drives flame WGSL kernels inside the flame worker
  behind `FlameAccumBackend` seam. It owns the device, every live submission,
  the operation count and the teardown; the other three build or run on what
  it holds and destroy nothing. `destroy()` defers the real `device.destroy()`
  until every in-flight op unwinds (`surface-compute.ts`'s
  deferred-teardown idiom one module over, counting OPS rather than
  frames, with the same `destroyed` = teardown REQUESTED /
  `deviceDestroyed` = device GONE split and the same inline teardown
  whenever nothing is in flight, which is what keeps the seam's
  `void destroy()` and gpu-bench's one-device-at-a-time invariant
  untouched).
  The hazard is routine here rather than exotic: every
  palette/supersample/symmetry edit reaches `startAccumulation`, which
  destroys the outgoing backend ON PURPOSE while a superseded `runChunk`
  can still be parked on `mapAsync` over a submitted copy. The ELEVEN
  explicit `GPUBuffer.destroy()` calls that ran AHEAD of the device are
  gone rather than reordered — two of them are the staging buffers a
  parked map holds a pending mapping on, an independent crash vector,
  and `device.destroy()` reclaims all eleven anyway — so the backend now
  holds only the buffers it TOUCHES (params, hist + staging, display +
  staging) and the rest live on their bind groups. `beginOp` refuses new
  work once teardown is requested, which is what bounds the drain to the
  ops already started; the only caller that can reach that refusal is a
  stale `runChunk` whose next generation check discards the result
  regardless. Lifecycle pinned by `flame-gpu-backend.test.ts` over a
  fake device (the class is exported for it); browser gate
  `scripts/flame-teardown.verify.mjs`. Its fences and the two snapshot maps
  use the shared `gpuDone` wait, as do the warmup and adaptive gather.
- `flame-gpu-program.ts` — what one accumulation is per dimension: kernel
  text (point-tiled or not), packed buffers, chain count, readback
  converters. The only one of the four that knows 3D from 4D.
- `flame-gpu-resources.ts` — size refusals, then every buffer, bind group and
  pipeline and the warmup dispatch under one `out-of-memory` + `validation`
  scope pair: `createBuffer` never throws, so this is what turns a refused
  allocation into a retryable `FlameGpuSizeError`. A failed build leaves its
  cleanup to the backend's `device.destroy()`.
- `flame-gpu-adaptive-pass.ts` — the finished frame's adaptive gather: its
  lazily allocated buffers, measured row bands, abort check and readback. The
  backend serializes passes and counts each.
- `flame-worker.ts` / `flame-worker-core.ts` — flame render worker:
  `FlameWorkerSession` driving CPU or WebGPU accumulation; SAB fast path,
  transfer fallback. A non-flat session retains entry geometry/support but
  accepts a settled `setFourDView` rotor/slice endpoint and restarts its
  accumulation. `setSystem` swaps the system (maps, symmetry and a morph
  sample's crossfade `blend`, schedule, depth lift, 4D lifted maps),
  optionally the look, and optionally RESEEDS
  the orbit stream, then restarts in place — one continuous-motion leg
  frame, never a new worker. Same dimension only (refused, logged,
  otherwise); view, size, tiling and mesh assets stay. Pinned: a swap
  converges to the image a fresh `start` of that system and seed gives
  (3D and 4D), and a blend-0 sample renders exactly like order 1. A live
  `setSymmetry` is the document's own kaleidoscope, so it clears any
  sample's `blend`. GPU failure recovery ladder: retry smaller -> fresh
  device -> CPU fallback.
  OWNERSHIP. `flame-worker-core.ts` owns the commands, the ONE active
  accumulation (generation, engine, progress) and the chunk loop: only it
  starts, replaces or reschedules. `flame-worker-scene.ts` holds what is
  rendered (orbit, view, colors, balloon, tiling, random stream), builds the
  engines' inputs, and each live edit answers whether the histogram is now
  wrong. `flame-backend-selection.ts` holds engine, size and recovery
  (budget, learned ceilings, adapter vetting, the ladder) and ASKS the
  session to restart. `flame-worker-display.ts` owns every frame published
  (snapshot, display slots, tone and estimator settings, the adaptive pass,
  `progress`/`sharedFrame`) and reads the run without changing it.
  `flame-accum-backend.ts` is the engine seam, its failure classes and the
  two CPU engines; `flame-worker-protocol.ts` the commands and events;
  `flame-accum-budget.ts` the memory budget the main thread sends. The
  public names still import from `flame-worker-core.ts`.
- `flame-perf.ts` — opt-in flame throughput diagnostics (`?flameperf`).
