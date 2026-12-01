/**
 * The flam3-render CLI as the flame harness sheets drive it: one render
 * invocation, flam3's own PNG decoded without a dependency, and the
 * single-`<flame>` extraction the Electric Sheep corpus files need. Shared
 * by `flame-differential.harness.ts` and `flame-brightness.harness.ts` so
 * the two sheets read flam3 the same way.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";

/** Where a flam3 3.x install lives: binary, its library dir, palettes. */
export interface Flam3Install {
  bin: string;
  libdir: string;
  palettes: string;
}

/** The distro install (`apt install flam3-utils flam3-palette`), flam3
 * 3.1.1 on Debian/Ubuntu — the durable default every flame sheet tries
 * first, so a fresh session on a provisioned machine needs no setup. */
export const SYSTEM_FLAM3_INSTALL: Readonly<Flam3Install> = {
  bin: "/usr/bin/flam3-render",
  libdir: "/usr/lib/x86_64-linux-gnu",
  palettes: "/usr/share/flam3/flam3-palettes.xml",
};

/** The first available install among `candidates`, else the first one (so
 * the sheet's SKIP note names where it looked first). */
export function pickFlam3Install(
  candidates: readonly Flam3Install[],
): Flam3Install {
  return candidates.find(flam3Available) ?? candidates[0];
}

const FLAM3_SEED = "1";
const FLAM3_ISAAC_SEED = "abc";
const FLAM3_TIMEOUT_MS = 300_000;

export function flam3Available(install: Flam3Install): boolean {
  return (
    existsSync(install.bin) &&
    existsSync(install.libdir) &&
    existsSync(install.palettes)
  );
}

export interface RgbImage {
  width: number;
  height: number;
  /** Row-major, 3 bytes per pixel. */
  rgb: Uint8Array;
}

/**
 * Pull the single `<flame>` element out of a corpus file (root `<pick>`
 * wrapper in this corpus), counting `<flame>` start tags along the way so a
 * multi-genome file is visible rather than silently truncated.
 */
export function extractFlame(text: string): {
  xml: string;
  flameCount: number;
} {
  const opens = text.match(/<flame[\s>]/g);
  const flameCount = opens === null ? 0 : opens.length;
  const start = text.search(/<flame[\s>]/);
  if (start < 0) return { xml: "", flameCount };
  const end = text.indexOf("</flame>", start);
  if (end < 0) return { xml: "", flameCount };
  return { xml: text.slice(start, end + "</flame>".length), flameCount };
}

/**
 * One flam3-render invocation. Environment variables ARE the CLI (flam3 3.x
 * takes no flags); the genome rides an `in=` path and the PNG lands at
 * `<cwd>/<prefix>00000.png`. Prefixes may carry digits/underscores (verified:
 * `b00_` writes `b00_00000.png`), so unique per-genome prefixes are safe.
 */
export function runFlam3(
  install: Flam3Install,
  genomeText: string,
  cwd: string,
  prefix: string,
  quality: number,
): { ok: true; file: string } | { ok: false; log: string } {
  const genomeName = `${prefix}.flam3`;
  writeFileSync(join(cwd, genomeName), genomeText);
  const res = spawnSync(install.bin, [], {
    cwd,
    env: {
      ...process.env,
      LD_LIBRARY_PATH: install.libdir,
      flam3_palettes: install.palettes,
      in: genomeName,
      prefix,
      format: "png",
      quality: String(quality),
      ss: "1",
      seed: FLAM3_SEED,
      isaac_seed: FLAM3_ISAAC_SEED,
    },
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    timeout: FLAM3_TIMEOUT_MS,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const file = join(cwd, `${prefix}00000.png`);
  if (res.error !== undefined || res.status !== 0 || !existsSync(file)) {
    const why =
      res.error !== undefined
        ? String(res.error)
        : res.status === null
          ? "killed (timeout)"
          : `exit ${res.status}`;
    const tail = (res.stderr ?? "").split("\n").slice(-3).join(" | ");
    return { ok: false, log: `${why}: ${tail}` };
  }
  return { ok: true, file };
}

/**
 * Minimal PNG decoder for flam3's own output, verified on this corpus:
 * 8-bit, non-interlaced, color type 6 (RGBA) or 2 (RGB), MANY IDAT chunks
 * that must be concatenated before inflating, per-scanline filters 0-4.
 * Throws on anything else — the caller marks that pair skipped rather than
 * faking a number.
 */
export function decodeFlam3Png(path: string): RgbImage {
  const buf = readFileSync(path);
  if (buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47) {
    throw new Error("not a PNG (bad signature)");
  }
  let off = 8;
  const idats: Buffer[] = [];
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString("latin1", off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === "IDAT") {
      idats.push(Buffer.from(data));
    }
    off += 12 + len;
    if (type === "IEND") break;
  }
  if (
    bitDepth !== 8 ||
    (colorType !== 6 && colorType !== 2) ||
    interlace !== 0
  ) {
    throw new Error(
      `unsupported IHDR (bit depth ${bitDepth}, color type ${colorType}, interlace ${interlace})`,
    );
  }
  const channels = colorType === 6 ? 4 : 3;
  const stride = width * channels;
  const raw = inflateSync(Buffer.concat(idats));
  if (raw.length < height * (stride + 1)) {
    throw new Error(
      `inflated IDAT stream too short (${raw.length} < ${height * (stride + 1)})`,
    );
  }
  const pixels = Buffer.alloc(height * stride);
  let p = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[p];
    p += 1;
    const rowStart = y * stride;
    const cur = pixels.subarray(rowStart, rowStart + stride);
    cur.set(raw.subarray(p, p + stride));
    p += stride;
    const prevStart = rowStart - stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? pixels[rowStart + x - channels] : 0;
      const b = y > 0 ? pixels[prevStart + x] : 0;
      const c = y > 0 && x >= channels ? pixels[prevStart + x - channels] : 0;
      const v = cur[x];
      if (filter === 1) {
        cur[x] = (v + a) & 0xff;
      } else if (filter === 2) {
        cur[x] = (v + b) & 0xff;
      } else if (filter === 3) {
        cur[x] = (v + ((a + b) >> 1)) & 0xff;
      } else if (filter === 4) {
        const pp = a + b - c;
        const pa = Math.abs(pp - a);
        const pb = Math.abs(pp - b);
        const pc = Math.abs(pp - c);
        const pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        cur[x] = (v + pred) & 0xff;
      }
    }
  }
  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    rgb[i * 3] = pixels[i * channels];
    rgb[i * 3 + 1] = pixels[i * channels + 1];
    rgb[i * 3 + 2] = pixels[i * channels + 2];
  }
  return { width, height, rgb };
}
