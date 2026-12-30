/**
 * A finished still export: the encoded PNG plus its actual pixel
 * size — which the device ceilings in {@link FractalScene.captureFrame}'s
 * clamp may have held below the requested multiple, so callers report the
 * real dimensions rather than the asked-for ones.
 */
export interface ExportImage {
  blob: Blob;
  width: number;
  height: number;
}
/**
 * Encode a canvas as a PNG {@link ExportImage}. `toBlob` snapshots
 * the bitmap synchronously at call time (only the encode runs async — see
 * `captureFrame`'s doc for why that timing matters against the
 * non-`preserveDrawingBuffer` renderer), and a Blob download skips the
 * ~hundred-MB base64 string a `toDataURL` of an 8K frame would build.
 * Resolves `null` when the browser refuses the encode.
 */
export function exportImageFrom(
  src: HTMLCanvasElement,
): Promise<ExportImage | null> {
  const { width, height } = src;
  return new Promise((resolve) =>
    src.toBlob(
      (blob) => resolve(blob ? { blob, width, height } : null),
      "image/png",
    ),
  );
}

/** Have `repaint` fill a 2D canvas again when the browser hands it back empty.
 * When the browser's graphics process dies, every 2D canvas loses its picture,
 * and with the returning WebGL context three uploads its textures from them. */
export function repaintWhenEmptied(
  canvas: HTMLCanvasElement,
  repaint: () => void,
): void {
  canvas.addEventListener("contextrestored", repaint);
}
