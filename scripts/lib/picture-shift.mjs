/**
 * How far sideways the subject of one picture sits from where it sits in
 * another picture of the same view: the gates' one answer to "is this saved
 * picture centred, or shifted for the side panel".
 *
 * Both pictures are scaled to the same height and lined up on their MIDDLES,
 * so a picture cropped at its sides (a thumbnail of the part beside the
 * panel) compares with a full one. What is compared is how the brightness
 * CHANGES sideways, not the brightness: the backdrop is a vertical gradient
 * and must not count as a match, and a level taken from the row itself (its
 * median) moves with the crop once the subject fills most of it. One picture
 * is slid over the other, and the slide with the smallest mean difference is
 * the answer. A subject that turned a few degrees between the two (a clip's
 * first frame) still lines up best where it stands.
 */

/** Rows both pictures are compared at. One row is 3.3 px of a 600 px frame. */
const ROWS = 180;
/** A change is read across this many columns to either side: wide enough to
 * keep a turned subject's edges overlapping their old places. */
const SPAN = 3;
/** Below this mean change there is nothing to line up. An empty backdrop
 * reads up to 0.22, a dim pentatope on 2% of the frame 0.45. */
const MIN_CONTRAST = 0.3;

/**
 * The shift from picture `a` to picture `b` (PNG or JPEG Buffers), decoded in
 * `page`. `shift` is a fraction of the picture's HEIGHT, positive when the
 * subject sits further right in `b`. `diff` is what still differs at that
 * shift and `contrast` what there was to match, both in mean levels of
 * change. Throws when either picture has no subject.
 */
export async function sidewaysShift(page, a, b) {
  const result = await page.evaluate(
    async ([pictures, rows, span]) => {
      const [a, b] = await Promise.all(
        pictures.map(async (base64) => {
          const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
          const bitmap = await createImageBitmap(new Blob([bytes]));
          const full = Math.round((bitmap.width / bitmap.height) * rows);
          const g = new OffscreenCanvas(full, rows).getContext("2d");
          g.imageSmoothingQuality = "high";
          g.drawImage(bitmap, 0, 0, full, rows);
          const d = g.getImageData(0, 0, full, rows).data;
          const luma = (x, y) => {
            const i = (y * full + x) * 4;
            return 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
          };
          const width = full - 2 * span;
          const change = new Float32Array(width * rows);
          let contrast = 0;
          for (let y = 0; y < rows; y++) {
            for (let x = 0; x < width; x++) {
              const value = luma(x + 2 * span, y) - luma(x, y);
              change[y * width + x] = value;
              contrast += Math.abs(value);
            }
          }
          return { width, change, contrast: contrast / change.length };
        }),
      );
      const reach = Math.floor(Math.min(a.width, b.width) * 0.4);
      let best = { shift: 0, diff: Infinity };
      for (let shift = -reach; shift <= reach; shift++) {
        // Columns u from both middles: a at u, b at u + shift.
        const midA = a.width / 2;
        const midB = b.width / 2 + shift;
        const from = Math.ceil(-Math.min(midA, midB));
        const to = Math.floor(Math.min(a.width - midA, b.width - midB));
        let sum = 0;
        for (let y = 0; y < rows; y++) {
          const rowA = y * a.width + Math.floor(midA);
          const rowB = y * b.width + Math.floor(midB);
          for (let u = from; u < to; u++) {
            sum += Math.abs(a.change[rowA + u] - b.change[rowB + u]);
          }
        }
        const diff = sum / ((to - from) * rows);
        if (diff < best.diff) best = { shift, diff };
      }
      return {
        shift: best.shift / rows,
        diff: best.diff,
        contrast: Math.min(a.contrast, b.contrast),
      };
    },
    [[a, b].map((buffer) => buffer.toString("base64")), ROWS, SPAN],
  );
  if (result.contrast < MIN_CONTRAST) {
    throw new Error(
      `nothing to line up: ${result.contrast.toFixed(2)} levels of contrast`,
    );
  }
  return result;
}
