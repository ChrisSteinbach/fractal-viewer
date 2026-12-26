import {
  BACKGROUND_SHAPE_WGSL,
  backgroundShapeSource,
} from "./background-shape";
import { activeMeshSdfAtlas } from "./mesh-sdf-atlas-cache";
import type { MeshAssetId } from "./mesh-shapes";

import { SURFACE_GPU_RAY_ACTIVE } from "./surface-de-gpu-layout";

/**
 * `variations.ts`'s `triplexPow8` in WGSL — ONE definition for the two
 * FORWARD cores that need it. It was the bulb core's private
 * text until an escape-time chain LINK could be a triplex power
 * (`ESCAPE_LINK_BULB`), and two copies of the map both cores' oracles
 * share is exactly the drift `renameToProbe` and the shared descent
 * prologue exist to prevent.
 *
 * Emitted for `core: "bulb"` and `core: "escape"` and for nothing else, so
 * every affine/fold kernel's source stays byte-identical. An escape kernel
 * whose chain holds no power link still emits it — dead code the compiler
 * drops, and DELIBERATELY not narrowed: the source is memoized on the
 * codegen config alone, so a maps-dependent term in the text would key
 * two different kernels to one cache entry. Do not "fix" it by reading
 * the link list here.
 */
export const bulbPow8Text = /* wgsl */ `// variations.ts's triplexPow8, the White/Nylander 8th power in its
// trig-free form: Chebyshev T8/U7 for the polar angle, three complex
// squarings (de Moivre) for the azimuth. The power is BAKED IN — triplex
// multiplication is not associative, so p^8 is not ((p^2)^2)^2 and every
// power needs its own closed form (bulb-de.ts's BULB_POWER doc). r2 is
// passed in because every caller already has it.
fn bulbPow8(y: vec3f, r2: f32) -> vec3f {
  let a = y.x * y.x + y.y * y.y;
  let z2 = y.z * y.z;
  let r4 = r2 * r2;
  let vz = 128.0 * z2 * z2 * z2 * z2 - 256.0 * z2 * z2 * z2 * r2 + 160.0 * z2 * z2 * r4 - 32.0 * z2 * r4 * r2 + r4 * r4;
  let s = 128.0 * z2 * z2 * z2 * y.z - 192.0 * z2 * z2 * y.z * r2 + 80.0 * z2 * y.z * r4 - 8.0 * y.z * r4 * r2;
  let rho = sqrt(a);
  var inv = 0.0;
  if (rho > 0.0) {
    inv = 1.0 / rho;
  }
  let u1 = y.x * inv;
  let v1 = y.y * inv;
  let u2 = u1 * u1 - v1 * v1;
  let v2 = 2.0 * u1 * v1;
  let u4 = u2 * u2 - v2 * v2;
  let v4 = 2.0 * u2 * v2;
  let u8 = u4 * u4 - v4 * v4;
  let v8 = 2.0 * u4 * v4;
  return vec3f(rho * s * u8, rho * s * v8, vz);
}`;

/**
 * Generate the WGSL source for one kernel configuration. The descent body
 * is `descendFold`'s refine=false path term for term (surface-de.ts) in
 * the GLSL mirror's f32 formulation (surface-material.ts `#if
 * SURFACE_FOLDS`): same enumeration order, same prunes, same unsorted
 * frontier with tracked-worst rescan, same early exits — so the CPU
 * estimator, the GLSL tracer and this kernel stay in lockstep term for
 * term, and any disagreement the bench finds is a bug, not a design gap.
 */
/** A finite number as a WGSL float literal — `shapes.ts`'s `lit` rule
 * (String round-trips f64 exactly; a bare integer gains `.0` so the token
 * reads as a float). Used for the trap's baked normalizer. */
export function wgslFloatLit(x: number): string {
  if (!Number.isFinite(x)) {
    throw new Error(`surface-de-gpu: non-finite baked constant (${x})`);
  }
  const s = String(x);
  return /[.e]/.test(s) ? s : `${s}.0`;
}

/**
 * One binding and one manual-trilinear sampler for the active mesh SDF atlas.
 * Shape bodies emitted by `shapeSdfSource` call `shapeMeshSdf` with the stable
 * CATALOG index, while each active entry's z offset addresses its compact
 * slab. Keeping the resource declaration here means a shader containing
 * several trap/condensation shapes still declares the texture exactly once.
 * `textureLoad` is deliberate: R32F is not guaranteed filterable, and the CPU
 * oracle's conservative proof is over these exact eight node loads.
 */
export function surfaceMeshSdfWgslSource(
  activeIds: readonly MeshAssetId[],
): string {
  const atlas = activeMeshSdfAtlas(activeIds);
  const bodies = atlas.entries
    .map((entry) => {
      const n = entry.resolution;
      const hi = n - 1;
      const fn = `shapeMeshSdf${entry.shaderIndex}`;
      return /* wgsl */ `fn ${fn}(p: vec3f) -> f32 {
  let lo = vec3f(${wgslFloatLit(entry.min[0])}, ${wgslFloatLit(entry.min[1])}, ${wgslFloatLit(entry.min[2])});
  let hi = vec3f(${wgslFloatLit(entry.max[0])}, ${wgslFloatLit(entry.max[1])}, ${wgslFloatLit(entry.max[2])});
  let g = clamp((p - lo) / ${wgslFloatLit(entry.cellSize)}, vec3f(0.0), vec3f(${hi}.0));
  let i0 = vec3i(floor(g));
  let i1 = min(i0 + vec3i(1), vec3i(${hi}));
  let f = fract(g);
  let z0 = ${entry.zOffset} + i0.z;
  let z1 = ${entry.zOffset} + i1.z;
  let x00 = mix(
    textureLoad(shapeMeshSdfTex, vec3i(i0.x, i0.y, z0), 0).x,
    textureLoad(shapeMeshSdfTex, vec3i(i1.x, i0.y, z0), 0).x,
    f.x,
  );
  let x10 = mix(
    textureLoad(shapeMeshSdfTex, vec3i(i0.x, i1.y, z0), 0).x,
    textureLoad(shapeMeshSdfTex, vec3i(i1.x, i1.y, z0), 0).x,
    f.x,
  );
  let x01 = mix(
    textureLoad(shapeMeshSdfTex, vec3i(i0.x, i0.y, z1), 0).x,
    textureLoad(shapeMeshSdfTex, vec3i(i1.x, i0.y, z1), 0).x,
    f.x,
  );
  let x11 = mix(
    textureLoad(shapeMeshSdfTex, vec3i(i0.x, i1.y, z1), 0).x,
    textureLoad(shapeMeshSdfTex, vec3i(i1.x, i1.y, z1), 0).x,
    f.x,
  );
  let interpolated = mix(mix(x00, x10, f.y), mix(x01, x11, f.y), f.z);
  let outside = max(max(lo - p, p - hi), vec3f(0.0));
  let boxDistance = length(outside);
  if (boxDistance > 0.0) {
    return max(interpolated, boxDistance);
  }
  return interpolated;
}`;
    })
    .join("\n\n");
  const choices = atlas.entries
    .map(
      (entry) => `    case ${entry.shaderIndex}u: {
      return shapeMeshSdf${entry.shaderIndex}(p);
    }`,
    )
    .join("\n");
  return /* wgsl */ `@group(0) @binding(11) var shapeMeshSdfTex: texture_3d<f32>;

${bodies}

fn shapeMeshSdf(meshIndex: u32, p: vec3f) -> f32 {
  switch meshIndex {
${choices}
    default: {
      return 1e30;
    }
  }
}
`;
}

/**
 * The `ShadeParams` uniform struct and its binding-4 declaration — ONE text
 * shared by march "unproject", shade and the frame seed
 * ({@link surfaceComputeSeedWgsl}). `patternMember` appends the shade-only
 * members after the frozen 224-byte base (the pattern calibration quartet
 * and the lighting lanes); every other caller passes `""`.
 */
export function shadeParamsWgsl(patternMember: string): string {
  return `

struct ShadeParams {
  invProjView: mat4x4f,
  lightDir: vec3f,
  ambient: f32,
  bgTop: vec3f,
  colorSpeed: f32,
  bgBottom: vec3f,
  tracePixelEps: f32,
  colorSource: u32,
  shadowSteps: u32,
  aoTaps: u32,
  flags: u32,
  fogTint: vec3f,
  fogTintStrength: f32,
  pixelJitter: vec2f,
  envStrength: f32,
  bgOffset: vec2f,
  bgExtent: vec2f,
  bgCenter: vec2f,
  bgScale: vec2f,
  bgShape: u32,
  // The balloon echo's tint pair, declared UNCONDITIONALLY — a
  // uniform struct is one layout across every kernel, and only a balloon
  // shade entry reads it. WGSL lands the vec3f at 208 (AlignOf 16 past
  // bgShape's 196), the f32 at 220, closing the struct at 224.
  balloonTint: vec3f,
  balloonTintStrength: f32,${patternMember}
}

@group(0) @binding(4) var<uniform> shade: ShadeParams;`;
}

/** The layer sidecar's packer (module doc, binding 9), shared by the shade
 * entry and the frame seed. Reads `shade.fogTintStrength`. */
export const PACK_SURFACE_LAYER_WGSL = `fn packSurfaceLayer(coverage: f32, fog: f32, coc: f32) -> u32 {
  let beta = 1.0 - coverage +
    coverage * fog * (1.0 - shade.fogTintStrength);
  return pack4x8unorm(vec4f(coverage, fog, beta, coc));
}`;

/** A pixel's FULL-IMAGE coordinate and normalized image uv —
 * `background-shape.ts`'s coordinate contract, reading `px`/`py` and
 * `shade.bgOffset`/`bgExtent`. `pixelName` is the local the caller keeps
 * for its own ray derivation. */
export function backdropImageUvWgsl(pixelName: string): string {
  return `  let ${pixelName} = vec2f(f32(px), f32(py)) + shade.bgOffset;
  let imageUv = (${pixelName} + vec2f(0.5)) / shade.bgExtent;`;
}

/** The backdrop gradient at `imageUv` — the unlit miss colour's expression. */
export const BACKDROP_GRADIENT_WGSL =
  "mix(shade.bgBottom, shade.bgTop, backgroundShapeT(imageUv))";

/** The lit arm's authored-image override of `bg` (flags bit 2): top-origin
 * image rows, sampled at the same full-image uv. */
export const BACKDROP_IMAGE_WGSL = `  if ((shade.flags & 4u) != 0u) {
    bg = textureSampleLevel(cinematicBackgroundTex, lutSamp,
      vec2f(imageUv.x, 1.0 - imageUv.y), 0.0).rgb;
  }`;

/** Workgroup edge of the frame seed's 2D dispatch: 16 x 16 = 256
 * invocations, WebGPU's spec-minimum `maxComputeInvocationsPerWorkgroup`. */
export const SURFACE_GPU_SEED_WORKGROUP_SIZE = 16;

/** The frame seed's own uniform: `(width, height, originX, originY)`, u32. */
export const SURFACE_GPU_SEED_PARAMS_BYTES = 16;

/** Pack {@link surfaceComputeSeedWgsl}'s `SeedParams`: the whole frame's
 * raster, and the pixel this dispatch's workgroup (0, 0) starts at. */
export function packSurfaceGpuSeed(
  width: number,
  height: number,
  originX = 0,
  originY = 0,
): ArrayBuffer {
  const buf = new ArrayBuffer(SURFACE_GPU_SEED_PARAMS_BYTES);
  new Uint32Array(buf).set([width, height, originX, originY]);
  return buf;
}

/** The floor shadow march's inline tetrahedron-tap normal, verbatim (the
 * exact-normal arm swaps each of its four copies for one call). */
export const SHADOW_TAP_NORMAL_WGSL = `        let e = vec2f(1.0, -1.0) * 0.5773;
        let grad = e.xyy * transportSolidField(sp + e.xyy * eps) +
          e.yyx * transportSolidField(sp + e.yyx * eps) +
          e.yxy * transportSolidField(sp + e.yxy * eps) +
          e.xxx * transportSolidField(sp + e.xxx * eps);
        let n = select(-dir, normalize(grad), dot(grad, grad) > 1.0e-12);
`;

/** Replace every occurrence of `find`, which must occur exactly `count`
 * times — a generator-time splice that fails loudly if the text drifts. */
export function replaceExactly(
  source: string,
  find: string,
  replacement: string,
  count: number,
): string {
  const parts = source.split(find);
  if (parts.length - 1 !== count)
    throw new Error(
      `surface-de-gpu: expected ${count} copies of a spliced block, found ${parts.length - 1}`,
    );
  return parts.join(replacement);
}

/** The exact-normal arm's displayed-space normal: the estimator's folded
 * normal at the displayed point, pulled back through the 4D lift's linear
 * part (the rows of its inverse rotor, transposed) in the 4D cores. */
export function siExactNormalWgsl(core4: boolean): string {
  return core4
    ? `

// The exact Möbius normal in the displayed slice: the 4D normal at the
// lifted point pulled back through the lift (component j is the 4D normal
// against column j of the lift's linear part). Zero where it has none.
fn transportSolidExactNormal(p: vec3f) -> vec3f {
  let g = siExactNormal(liftSphereInv4(p));
  return g.x * params.rotorInvR0.xyz + g.y * params.rotorInvR1.xyz +
    g.z * params.rotorInvR2.xyz + g.w * params.rotorInvR3.xyz;
}`
    : `

// The exact Möbius normal at the displayed point. Zero where it has none.
fn transportSolidExactNormal(p: vec3f) -> vec3f {
  return siExactNormal(p);
}`;
}

/**
 * How many pieces the FLOOR's shadow and contact taps cover a nonlinear slab
 * with. A floor point has no hit and so no winning sample, and the whole
 * segment as one piece fattens the shadow by the slab's half-extent in every
 * direction. Four pieces are within a soft edge of all sixteen on the
 * measured scenes (docs/surface-slice-thickness.md).
 */
export const SLAB_FLOOR_COVER_PIECES = 4;

/**
 * THE FRAME SEED: a standalone compute module, entry `seedFrame`, that
 * writes a compute frame's three per-ray starting values ON THE DEVICE —
 * the ray state `(-1, ACTIVE, 0, 0)` (march not started), the layer
 * sidecar `packSurfaceLayer(0, 0, 1)` (uncovered, unfogged, beta 1, far
 * CoC: bytes 0,0,255,255) and the colour reference as the pixel's own
 * backdrop.
 *
 * WHY IT EXISTS. The host used to stage those three buffers through
 * `queue.writeBuffer` once per frame and supersample pass — 24 B/ray unlit,
 * 36 B/ray lit, megabytes at any real raster — and that staging VOLUME is
 * what exhausts Firefox's WebGPU device (`docs/surface-compute-renderer.md`,
 * "It is a VOLUME, not a count"). A dispatch stages only its 16-byte
 * `SeedParams`. A one-time `mappedAtCreation`/`writeBuffer` upload of a
 * same-size seed buffer is NOT an alternative: wgpu stages that too, and a
 * single 32 MB staging dies on its own.
 *
 * WHAT IT CAN CHANGE: nothing in a completed frame. The shade entry
 * overwrites colour and layer for every TERMINAL ray, so the colour seed is
 * only ever visible on rays still ACTIVE at a budget cut and in mid-frame
 * progressive presents.
 *
 * SHARED TEXT, NOT RESTATED. The `ShadeParams` struct and binding — the
 * seed binds the session's own shade uniform, whose base struct is enough
 * (a struct declared shorter than its buffer is valid, and `flags` bit 2,
 * the lighting image, lives in the base) — the full-image coordinate lines,
 * `backgroundShapeT`, the gradient expression, `packSurfaceLayer` and, lit,
 * the image override are the shade entry's own emitted text. Unlit colour
 * is therefore the shade entry's MISS write exactly; lit colour is
 * `pow(clamp(bg, 0, 1), 2.2)` with w = 0 (the visibility-diagnostic lane,
 * not alpha), the lit miss's `bgLinear` for every in-range backdrop.
 *
 * Bindings reuse the shade kernel's numbers for every resource the two
 * share — 3 states, 4 shade, 6 colorOut, 9 layerOut, and lit 8 lutSamp and
 * 12 cinematicBackgroundTex — while 0, the params slot everywhere else,
 * carries `SeedParams`. `originX`/`originY` let a host split a raster past
 * `maxComputeWorkgroupsPerDimension` workgroups a side into tiles.
 */
export function surfaceComputeSeedWgsl({
  lighting,
  optics = false,
}: {
  lighting: boolean;
  /** The optical transport's per-frame reset: the seed zeroes BOTH record
   * words per ray (binding 14, the shade kernel's own number), so a fresh
   * frame starts every pixel pending with no stale radiance from the
   * previous frame. Absent — every caller predating the transport —
   * leaves the module byte for byte. */
  optics?: boolean;
}): string {
  const edge = SURFACE_GPU_SEED_WORKGROUP_SIZE;
  const colorWrite = lighting
    ? `  var bg = ${BACKDROP_GRADIENT_WGSL};
${BACKDROP_IMAGE_WGSL}
  colorOut[ray] = vec4f(pow(clamp(bg, vec3f(0.0), vec3f(1.0)), vec3f(2.2)), 0.0);`
    : `  let bg = ${BACKDROP_GRADIENT_WGSL};
  colorOut[ray] = pack4x8unorm(vec4f(bg, 1.0));`;
  return `
struct SeedParams {
  width: u32,
  height: u32,
  originX: u32,
  originY: u32,
}

@group(0) @binding(0) var<uniform> seed: SeedParams;
@group(0) @binding(3) var<storage, read_write> states: array<vec4f>;${shadeParamsWgsl("")}
@group(0) @binding(6) var<storage, read_write> colorOut: array<${lighting ? "vec4f" : "u32"}>;
@group(0) @binding(9) var<storage, read_write> layerOut: array<u32>;${
    optics
      ? `
@group(0) @binding(14) var<storage, read_write> transportState: array<vec4f>;`
      : ""
  }${
    lighting
      ? `
@group(0) @binding(8) var lutSamp: sampler;
@group(0) @binding(12) var cinematicBackgroundTex: texture_2d<f32>;`
      : ""
  }

${backgroundShapeSource(BACKGROUND_SHAPE_WGSL)}
${PACK_SURFACE_LAYER_WGSL}

@compute @workgroup_size(${edge}, ${edge})
fn seedFrame(@builtin(global_invocation_id) gid: vec3u) {
  let px = gid.x + seed.originX;
  let py = gid.y + seed.originY;
  if (px >= seed.width || py >= seed.height) {
    return;
  }
  let ray = py * seed.width + px;
  states[ray] = vec4f(-1.0, ${SURFACE_GPU_RAY_ACTIVE}.0, 0.0, 0.0);
  layerOut[ray] = packSurfaceLayer(0.0, 0.0, 1.0);
${backdropImageUvWgsl("full")}
${colorWrite}${
    optics
      ? `  transportState[ray * 2u] = vec4f(0.0);
  transportState[ray * 2u + 1u] = vec4f(0.0);`
      : ""
  }
}
`;
}

/** The continuation text is written once, in the finite backend's words;
 * the sphere-inversion glass emission renames its identifiers so its kernel
 * never claims a finite construction. Only the continuation machinery
 * carries these names (no finite query is spliced into a sphere-inversion
 * kernel), so a whole-block rename is exact. */
export function siTransportWorkNames(text: string): string {
  return text
    .replace(/\bFiniteTransport(Work|Batch)\b/g, "SiTransport$1")
    .replace(/\bfiniteWork(Reset|Reject)?\b/g, "siWork$1");
}
