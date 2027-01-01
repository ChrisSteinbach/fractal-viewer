# `src/browser/` — what a renderer gets from the browser

The graphics card, pauses, pictures and queries in the address.

- `webgpu-access.ts` — whether this page may draw on WebGPU: for Surface (never
  after a card died or with `?surfacegl`, again when a card answers that did not
  before) and for Glass (whether a card answered).
- `webgpu-reprobe.ts` — how often and how soon a card that did not answer is asked
  again, and when an answer is too old to refuse an entry by (`reprobeDue`). Pure,
  tested. `webgpu-access.ts` asks by it, for every renderer.
- `job-pacer.ts` — how much work the next GPU job gets, from how long the last
  ones took. A small job takes as long as its slowest ray, so it learns the
  time of each size instead of assuming time follows size. A kind of work that
  has not run yet starts with one unit, or where another it is known to be
  `like` allows it to. Real light only.
- `gpu-wait.ts` — waits for the GPU without waiting for the browser. Firefox
  notices finished work every 100 ms or when something is submitted, so while
  one of its queues is awaited it gets an empty submission every 4 ms. Each
  queue is asked once whether it needs that (`gpuUnnoticed`); Chrome's do not.
  The same answer picks Surface's clock: a browser that must be made to look
  times its groups of jobs by the wall clock, the other by the GPU's own.
  Surface, Flame accumulation and rounded Glass use
  `gpuDone` for their submitted-work fences and mapped readbacks. Each
  renderer keeps its own deferred device teardown.
- `render-backend.ts` — the "which engine, and is it software?"
  vocabulary: ONE `SOFTWARE_RENDERER_RE`, adapter-status derivation,
  unmasked-renderer read and warning-string pair, so every site deciding
  whether the app is silently on a CPU rasterizer agrees on the answer
  AND the wording (`gpuprobe.html`'s inline copy is deliberately
  byte-identical — it runs before the bundle can be trusted). Tested.
- `scene-image.ts` snapshots a canvas as PNG, reports its dimensions and
  registers canvas repaints on graphics restoration.
- `capture-tiles.ts` — how a large saved picture is cut into bands (`tileRows`):
  even ones, none above `MAX_TILE_PIXELS` or the card's own limit, on the edges of
  a block where a renderer needs that. Surface and Glass both save by it. Pure,
  tested.
- `capture-cost.ts` — a capture's cost memory out of `scene.ts`
  (`solidCaptureMsPerPx`, `predictCaptureMs`), tested without WebGL. It
  decides only whether the solid Save-PNG skips the modal's grace period;
  a missing reading flashes the modal while an under-prediction costs one
  grace period, so the reading survives everything but the voxel grid and
  solid params (never the pose). The measured flash: its module doc; the
  invalidation rule: `scene.ts`'s `solidCapturePxCostMs`. Also
  `SurfaceCaptureCostError`, a WebGL capture refusal or a timeout after Cancel.
- `export-progress.ts` — the Save-PNG progress modal's DOM-free policy:
  a run earns a blocking modal only past a slow `predictedMs`
  or `EXPORT_MODAL_GRACE_MS` (never-flash, `render-tier.ts`'s
  discipline), and its two stops stay apart on `ExportRun.stop` —
  `"cancel"` means DISCARD, the optional `"deliver"` means stop and
  keep. Cancellation is a REQUEST, never an instant stop. `aboutTime` words
  a guess at how long something takes. Pure, tested.
