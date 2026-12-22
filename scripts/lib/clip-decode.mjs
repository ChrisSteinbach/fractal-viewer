/**
 * The one exported-clip decode the gates share: the timeline gate's
 * playability rows and the motion-export gate's motion row both judge the
 * RECORDED FILE through it, rather than the live canvas while it records.
 */
import http from "node:http";

/**
 * Decode `clip` (an MP4 Buffer) the way a player does: served from a plain
 * local HTTP origin into a fresh page of `browser`, played by a <video>,
 * one frame per entry of `times` drawn at 160x90 and measured
 * (mean and spread of luma, the corner pixel, where the seek landed, the
 * mean absolute luma difference from the previous sample, `changed`, and
 * `cover`).
 *
 * `changed` is the percentage of pixels more than 12 luma levels off the
 * previous sample's: the picture moving, on the same 12-level bar as
 * `cover`. Unlike `diff` it does not shrink with how little of the frame
 * the picture fills.
 *
 * `cover` is the percentage of pixels more than 12 luma levels off their
 * own row's median: the picture standing off its backdrop. It, not the
 * spread, tells a picture from a flat or bare frame, because the backdrop
 * is a vertical gradient whose spread alone is 5.6 (MEASURED, a frame with
 * nothing on it), while its rows are flat.
 *
 * `shown` is the media time of the frame the <video> PRESENTED for each
 * seek (a `requestVideoFrameCallback` armed before it), null when none
 * arrived within 3 s — a seek that stays on the frame already shown. The
 * `seeked` event alone is not that frame: MEASURED on SwiftShader, in the
 * motion-export gate's browser straight after a recording, a seek from
 * the first frame to the last fired `seeked` while the element still
 * showed the first, so the draw read the first frame twice (0% changed)
 * on a clip that, decoded again in a fresh browser, moved across 88% of
 * its picture. A row that compares frames must check `shown`.
 *
 * The origin answers byte ranges. Without them Chrome's `seekable` is
 * [0, 0] and every seek lands on the first frame: MEASURED, the rows that
 * sampled three times had read frame 0 three times, every clip, both
 * modes. The rows now require each sample to land where it was asked.
 *
 * With `pictures`, each frame also carries `picture`, the whole frame as a
 * PNG Buffer at the clip's own size (`picture-shift.mjs` lines it up).
 */
export async function decodeClip(
  browser,
  clip,
  times = [0.5, 2.0, 3.5],
  { pictures = false } = {},
) {
  const server = http.createServer((req, res) => {
    if (req.url === "/clip.mp4") {
      const size = clip.length;
      const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
      if (m !== null && (m[1] !== "" || m[2] !== "")) {
        const suffix = m[1] === "";
        const start = suffix ? Math.max(0, size - Number(m[2])) : Number(m[1]);
        const end =
          suffix || m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
        res.writeHead(206, {
          "content-type": "video/mp4",
          "accept-ranges": "bytes",
          "content-range": `bytes ${start}-${end}/${size}`,
          "content-length": end - start + 1,
        });
        res.end(clip.subarray(start, end + 1));
      } else {
        res.writeHead(200, {
          "content-type": "video/mp4",
          "accept-ranges": "bytes",
          "content-length": size,
        });
        res.end(clip);
      }
    } else {
      res.writeHead(200, { "content-type": "text/html" });
      res.end("<!DOCTYPE html><video id=v muted src=/clip.mp4></video>");
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const page = await browser.newPage();
  try {
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    const asked = { times, pictures };
    const decoded = await page.evaluate(async ({ times, pictures }) => {
      const PRESENT_TIMEOUT_MS = 3000;
      const video = document.getElementById("v");
      if (video.readyState < 2) {
        await new Promise((resolve, reject) => {
          video.onloadeddata = resolve;
          video.onerror = () =>
            reject(new Error(`video error ${video.error?.code}`));
        });
      }
      const c = document.createElement("canvas");
      c.width = 160;
      c.height = 90;
      const g = c.getContext("2d", { willReadFrequently: true });
      const frames = [];
      let previous = null;
      for (const t of times) {
        // `seeked` alone is not the new frame: on a busy browser it fired
        // while the element still showed the previous one (the module doc).
        // A frame callback armed BEFORE the seek reports the frame the
        // compositor actually presented; `shown` is its media time, null
        // when none arrived (the seek stayed on the frame already shown).
        let callback = 0;
        const presented = new Promise((resolve) => {
          callback = video.requestVideoFrameCallback((_now, meta) =>
            resolve(meta.mediaTime),
          );
          setTimeout(() => resolve(null), PRESENT_TIMEOUT_MS);
        });
        video.currentTime = t;
        await new Promise((resolve) => (video.onseeked = resolve));
        const shown = await presented;
        video.cancelVideoFrameCallback(callback);
        g.drawImage(video, 0, 0, 160, 90);
        const d = g.getImageData(0, 0, 160, 90).data;
        let sum = 0;
        let sq = 0;
        let moved = 0;
        let changed = 0;
        const n = d.length / 4;
        const luma = new Float32Array(n);
        for (let i = 0; i < d.length; i += 4) {
          const y = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
          luma[i / 4] = y;
          sum += y;
          sq += y * y;
          if (previous !== null) {
            const dy = Math.abs(y - previous[i / 4]);
            moved += dy;
            if (dy > 12) changed++;
          }
        }
        const mean = sum / n;
        let off = 0;
        for (let row = 0; row < 90; row++) {
          const line = Array.from(luma.subarray(row * 160, (row + 1) * 160));
          const sorted = [...line].sort((a, b) => a - b);
          const median = (sorted[79] + sorted[80]) / 2;
          for (const y of line) if (Math.abs(y - median) > 12) off++;
        }
        let picture = null;
        if (pictures) {
          const whole = new OffscreenCanvas(
            video.videoWidth,
            video.videoHeight,
          );
          whole.getContext("2d").drawImage(video, 0, 0);
          const blob = await whole.convertToBlob();
          const bytes = new Uint8Array(await blob.arrayBuffer());
          picture = "";
          for (let at = 0; at < bytes.length; at += 0x8000) {
            picture += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
          }
          picture = btoa(picture);
        }
        frames.push({
          ...(picture === null ? {} : { picture }),
          t,
          at: Math.round(video.currentTime * 1000) / 1000,
          shown: shown === null ? null : Math.round(shown * 1000) / 1000,
          cover: Math.round((off / n) * 10000) / 100,
          mean: Math.round(mean),
          spread: Math.round(Math.sqrt(Math.max(0, sq / n - mean * mean))),
          corner: [d[0], d[1], d[2]],
          diff: previous === null ? null : Math.round((moved / n) * 100) / 100,
          changed:
            previous === null ? null : Math.round((changed / n) * 10000) / 100,
        });
        previous = luma;
      }
      return { duration: video.duration, frames };
    }, asked);
    for (const frame of decoded.frames) {
      if (frame.picture) frame.picture = Buffer.from(frame.picture, "base64");
    }
    return decoded;
  } catch (e) {
    return { error: String(e) };
  } finally {
    await page.close();
    server.close();
  }
}
