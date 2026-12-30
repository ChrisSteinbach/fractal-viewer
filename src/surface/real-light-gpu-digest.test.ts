/**
 * REAL LIGHT'S GENERATED WGSL AND PACKED UNIFORMS, PINNED BY DIGEST.
 *
 * One digest per program text and per sample buffer, recorded before the
 * shader passes moved out of real-light-gpu.ts.
 *
 * A failure here means a shipped kernel's text or wire moved. That is never
 * an incidental change: fix it, or — for a deliberate change — re-record with
 * `REAL_LIGHT_DIGEST_RECORD=1 npx vitest run
 * src/surface/real-light-gpu-digest.test.ts` IN ITS OWN COMMIT, saying why.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolveRealLightRig } from "./real-light";
import { realLightLitWgsl } from "./real-light-cells";
import {
  packRealLightFrame,
  packRealLightLevels,
  packRealLightMake,
  realLightRowWords,
  realLightStride,
} from "./real-light-gpu";
import {
  REAL_LIGHT_CLOSE_PATHS_WGSL,
  REAL_LIGHT_EXACT_PATHS_WGSL,
  REAL_LIGHT_FAR_RAYS_WGSL,
  REAL_LIGHT_PATHS_WGSL,
  realLightCopyRaysWgsl,
  realLightWgsl,
} from "./real-light-gpu-paths";
import { REAL_LIGHT_FLOOD_WGSL } from "./real-light-gpu-flood";
import {
  REAL_LIGHT_PICTURE_WGSL,
  REAL_LIGHT_SHAPE_PASSES_WGSL,
} from "./real-light-gpu-shape";
import { realLightLensWgsl } from "./real-light-lens";
import {
  REAL_LIGHT_AIR_PATHS_WGSL,
  REAL_LIGHT_EXACT_MIST_WGSL,
  REAL_LIGHT_MIST_WGSL,
  realLightAirCellsWgsl,
} from "./real-light-mist";

const FIXTURE = fileURLToPath(
  new URL("./real-light-gpu-digest.json", import.meta.url),
);

const digest = (value: string | ArrayBuffer | Float32Array): string =>
  createHash("sha256")
    .update(
      typeof value === "string"
        ? value
        : new Uint8Array(value instanceof Float32Array ? value.buffer : value),
    )
    .digest("hex");

const level = (z0: number) => ({
  lo: [-1.1, -1.2, -1.3] as [number, number, number],
  h: 0.01,
  dim: [224, 200, 180] as [number, number, number],
  z0,
});

const frame = {
  invProjView: Array.from({ length: 16 }, (_, i) => i / 7),
  eye: [1, 2, 3] as [number, number, number],
  levels: [level(0), level(180)],
  atlas: [224, 200, 360] as [number, number, number],
  width: 480,
  height: 300,
  paths: 3,
  imageOffset: [0, 100] as const,
  imageExtent: [480, 900] as const,
  jitter: [0.25, 0.75] as const,
  pass: 2,
  weight: 0.5,
  rig: resolveRealLightRig([0.3, 0.8, 0.5], undefined),
  behind: 1,
  floor: null,
  radius: 1.4,
};

function digests(): Record<string, string> {
  return {
    picture: digest(REAL_LIGHT_PICTURE_WGSL),
    shapePasses: digest(REAL_LIGHT_SHAPE_PASSES_WGSL),
    flood: digest(REAL_LIGHT_FLOOD_WGSL),
    paths: digest(REAL_LIGHT_PATHS_WGSL),
    closePaths: digest(REAL_LIGHT_CLOSE_PATHS_WGSL),
    exactPaths: digest(REAL_LIGHT_EXACT_PATHS_WGSL),
    farRays: digest(REAL_LIGHT_FAR_RAYS_WGSL),
    copyRays8: digest(realLightCopyRaysWgsl(8)),
    copyRays0: digest(realLightCopyRaysWgsl(0)),
    ownRays: digest(realLightWgsl("// rays")),
    litLeaping: digest(realLightLitWgsl(true)),
    litStepping: digest(realLightLitWgsl(false)),
    lensHalves: digest(realLightLensWgsl(true)),
    lensWhole: digest(realLightLensWgsl(false)),
    mist: digest(REAL_LIGHT_MIST_WGSL),
    airPaths: digest(REAL_LIGHT_AIR_PATHS_WGSL),
    exactMist: digest(REAL_LIGHT_EXACT_MIST_WGSL),
    airCells: digest(realLightAirCellsWgsl(0.25)),
    frame: digest(packRealLightFrame(frame)),
    frameFull: digest(
      packRealLightFrame({
        ...frame,
        floor: {
          y: -1,
          fadeStart: 2,
          fadeEnd: 3,
          center: [0.1, 0.2],
          color: [0.2, 0.3, 0.4],
          glow: 0.1,
        },
        mist: { density: 0.2, across: 3 },
        view: 4,
        blur: {
          ahead: [0, 0, -1],
          radius: 0.1,
          focus: 2,
          far: 3,
          spread: 0.01,
          largest: 4,
          cell: 8,
        },
      }),
    ),
    levels: digest(packRealLightLevels(frame.levels)),
    make: digest(
      packRealLightMake({
        level: level(180),
        leaps: true,
        rowWords: 128,
        cutoff: 0.5,
        parent: -1,
      }),
    ),
    stridesAndRows: digest(
      JSON.stringify(
        [1, 2, 7, 64, 1000, 4096, 65535, 1 << 20].map((n) => [
          realLightStride(n),
          realLightRowWords(n),
        ]),
      ),
    ),
  };
}

it("emits real light's programs and uniforms byte for byte", () => {
  const actual = digests();
  if (process.env.REAL_LIGHT_DIGEST_RECORD) {
    writeFileSync(FIXTURE, `${JSON.stringify(actual, null, 2)}\n`);
  }
  const recorded = JSON.parse(readFileSync(FIXTURE, "utf8")) as Record<
    string,
    string
  >;
  expect(actual).toEqual(recorded);
});
