/**
 * THE SOLID RAYMARCHER'S GENERATED GLSL, PINNED BY DIGEST.
 *
 * One digest per resolved program and per refusal message, recorded before the
 * shader builders moved out of voxel-material.ts.
 *
 * A failure here means a shipped program's text moved. That is never an
 * incidental change: fix the builder, or — for a deliberate change to a shipped
 * program — re-record with `VOXEL_SHADER_DIGEST_RECORD=1 npx vitest run
 * src/solid/voxel-shader-digest.test.ts` IN ITS OWN COMMIT, saying why.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolveTiling, type ResolvedTiling } from "../shape/tiling";
import { createVoxelMaterial, emptyVoxelTexture } from "./voxel-material";
import { voxelFragmentFor } from "./voxel-shader";

const FIXTURE = fileURLToPath(
  new URL("./voxel-shader-digest.json", import.meta.url),
);

const clip = {
  parts: [
    {
      primitive: { kind: "sphere" as const, radius: 0.4 },
      combine: "union" as const,
    },
  ],
};
const TILINGS: Record<string, ResolvedTiling | null> = {
  untiled: null,
  a3: resolveTiling({ group: "a3" }),
  b3: resolveTiling({ group: "b3" }),
  a3clip: resolveTiling({ group: "a3", clip }),
  lattice: resolveTiling({ kind: "lattice", cellScale: 1.5 }, 2),
  latticeClip: resolveTiling({ kind: "lattice", cellScale: 2, clip }, 2),
};

function digest(source: () => string): string {
  let text: string;
  try {
    text = source();
  } catch (error) {
    return `refused: ${(error as Error).message}`;
  }
  return `${text.length} ${createHash("sha256").update(text).digest("hex")}`;
}

function digests(): Record<string, string> {
  const out: Record<string, string> = {
    vertex: digest(() => createVoxelMaterial(emptyVoxelTexture()).vertexShader),
    initialFragment: digest(
      () => createVoxelMaterial(emptyVoxelTexture()).fragmentShader,
    ),
  };
  const flags = [false, true];
  for (const [name, tiling] of Object.entries(TILINGS)) {
    for (const balloon of flags) {
      for (const accelerated of flags) {
        for (const environment of flags) {
          for (const floor of flags) {
            const key = [
              name,
              balloon && "balloon",
              accelerated && "accelerated",
              environment && "environment",
              floor && "floor",
            ]
              .filter(Boolean)
              .join(" ");
            out[key] = digest(() =>
              voxelFragmentFor(
                balloon,
                accelerated,
                environment,
                floor,
                tiling,
              ),
            );
          }
        }
      }
    }
  }
  return out;
}

it("emits every Solid program byte for byte", () => {
  const actual = digests();
  if (process.env.VOXEL_SHADER_DIGEST_RECORD) {
    writeFileSync(FIXTURE, `${JSON.stringify(actual, null, 2)}\n`);
  }
  const recorded = JSON.parse(readFileSync(FIXTURE, "utf8")) as Record<
    string,
    string
  >;
  expect(actual).toEqual(recorded);
});
