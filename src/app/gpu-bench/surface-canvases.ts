/**
 * Where Surface's section puts its text and its pictures.
 */

/** The leg B presentation canvas, created once under the surface section
 * root (inside a labeled `.canvases` row so the headless runner's existing
 * per-scenario canvas screenshot loop picks it up) and reused on re-runs. */
export function surfaceFrameCanvas(
  dom: SurfaceSectionDom,
  width: number,
  height: number,
): HTMLCanvasElement {
  let canvas = dom.root.querySelector<HTMLCanvasElement>(
    "canvas[data-surface-frame]",
  );
  if (!canvas) {
    const rowDiv = document.createElement("div");
    rowDiv.className = "canvases";
    const block = document.createElement("div");
    block.className = "canvas-block";
    canvas = document.createElement("canvas");
    canvas.dataset.surfaceFrame = "1";
    block.appendChild(canvas);
    const span = document.createElement("span");
    span.textContent = "SurfaceComputeRenderer frame (march + shade)";
    block.appendChild(span);
    rowDiv.appendChild(block);
    dom.root.insertBefore(rowDiv, dom.pre);
  }
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/** Present a compute frame's RGBA8 pixels — row 0 is the BOTTOM row
 * (surface-de-gpu.ts's ndcY convention), so rows flip into ImageData's
 * top-first order. */
export function drawSurfaceComputeFrame(
  canvas: HTMLCanvasElement,
  pixels: Uint8Array,
  width: number,
  height: number,
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const img = new ImageData(width, height);
  for (let y = 0; y < height; y++) {
    const src = (height - 1 - y) * width * 4;
    img.data.set(pixels.subarray(src, src + width * 4), y * width * 4);
  }
  ctx.putImageData(img, 0, 0);
}

/** Create (or reuse — same lookup-before-create idiom as
 * {@link surfaceFrameCanvas}, so re-running the section doesn't pile up
 * duplicate canvases) a labeled canvas block under the section root.
 * `data-bench-label` is the headless runner's PNG filename suffix (see
 * gpu-flame-bench.mjs's per-canvas screenshot loop) — the shade-ab leg
 * needs many of these (base/cheap/diff per pose × probe width), unlike leg
 * B's one fixed canvas. */
export function surfaceLabeledCanvas(
  dom: SurfaceSectionDom,
  label: string,
  caption: string,
  width: number,
  height: number,
): HTMLCanvasElement {
  let canvas = dom.root.querySelector<HTMLCanvasElement>(
    `canvas[data-bench-label="${label}"]`,
  );
  if (!canvas) {
    const rowDiv = document.createElement("div");
    rowDiv.className = "canvases";
    const block = document.createElement("div");
    block.className = "canvas-block";
    canvas = document.createElement("canvas");
    canvas.dataset.benchLabel = label;
    block.appendChild(canvas);
    const span = document.createElement("span");
    span.textContent = caption;
    block.appendChild(span);
    rowDiv.appendChild(block);
    dom.root.insertBefore(rowDiv, dom.pre);
  }
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export interface SurfaceSectionDom {
  root: HTMLElement;
  status: HTMLElement;
  pre: HTMLPreElement;
}

export function buildSurfaceSectionDom(
  container: HTMLElement,
): SurfaceSectionDom {
  const root = document.createElement("div");
  root.className = "scenario";
  const heading = document.createElement("h2");
  heading.textContent = "surface-de compute kernel — ";
  const status = document.createElement("span");
  status.className = "status";
  status.textContent = "idle";
  heading.appendChild(status);
  root.appendChild(heading);
  const pre = document.createElement("pre");
  root.appendChild(pre);
  container.appendChild(root);
  return { root, status, pre };
}
