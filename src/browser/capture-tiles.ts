/**
 * How a large saved picture is cut into bands. A graphics card holds only so much
 * at once, whatever it says it has.
 */

/**
 * Pixels that one band may have, however much the card would allow. The figure
 * comes from Surface: its frames take 44 bytes of buffers a pixel and another 28
 * or so on the host, so a 4x export of a 1920x1057 pane (32.5M pixels) in one
 * piece would commit about 1.43 GB on the card and read back up to 130 MB of ray
 * status per march sweep. A card that reports gigabytes of `maxBufferSize` still
 * refuses or thrashes then. At this cap a band is about 176 MB of buffers, well
 * above what the same code draws all session (a 1920x1057 pane is 2.0M pixels),
 * so bands cost an export nothing that it was not already paying per frame.
 */
export const MAX_TILE_PIXELS = 4_000_000;

/**
 * Rows of one band: as many as {@link MAX_TILE_PIXELS} and the card's own limit
 * allow, spread evenly over the bands it takes, so that the last one is never a
 * single row and the progress moves evenly. A band is as wide as the picture on
 * purpose: rows are the raster's own contiguous unit, so its pixels land in the
 * whole with one `set`. At least one row, which no real card can refuse: a row of
 * an export is at most EXPORT_MAX_LONG_SIDE pixels, about 131 KB of ray state,
 * and the smallest `maxStorageBufferBindingSize` the standard allows is 128 MiB.
 *
 * Real light works in square blocks of pixels: given their side, every band
 * starts on one's edge, as they lie in the whole image. A band that is drawn with
 * rows `beyond` its own (`surfaceComputeLensRows`) leaves room for them, but has
 * no fewer of its own, or the export would hardly get on.
 */
export function tileRows(
  width: number,
  height: number,
  maxPixels: number,
  block = 1,
  beyond = 0,
): number {
  const cap = Math.max(1, Math.min(maxPixels, MAX_TILE_PIXELS));
  const fits = Math.max(1, Math.floor(cap / Math.max(1, width)));
  if (fits >= height) return height;
  const perTile = Math.max(1, fits - 2 * beyond, Math.min(fits, beyond));
  const rows = Math.ceil(height / Math.ceil(height / perTile));
  const up = Math.ceil(rows / block) * block;
  return up <= perTile ? up : Math.floor(rows / block) * block || rows;
}
