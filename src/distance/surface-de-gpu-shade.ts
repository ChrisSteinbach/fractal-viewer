import { PENTAGRID_UNIFORM_FLOATS } from "../look/pentagrid-floor";
import {
  surfaceLightingLanes,
  type SurfaceLighting,
  type SurfaceLightingRuntime,
} from "../look/surface-lighting";
import {
  surfaceMaterialLanes,
  surfaceMaterialOpticsLanes,
  type ResolvedSurfaceMaterial,
} from "./surface-material-wire";
import type { Vec3 } from "../shape/vec";

import {
  SURFACE_GPU_SHADE_PATTERN_BYTES,
  SURFACE_GPU_SHADE_LIGHTING_BYTES,
  SURFACE_GPU_SHADE_FLOOR_TAIL_BYTES,
} from "./surface-de-gpu-layout";
import { writeVec3 } from "./surface-de-gpu-wire";

/** The GLSL tracer's shading uniforms — bound whole by mode "shade" and,
 * for the ray/dither inputs only (invProjView, tracePixelEps, dither), by
 * march "unproject". `invProjView` is column-major (THREE.Matrix4.elements
 * order), the exact matrix scene.ts uploads as uInvProjView. */
export interface SurfaceGpuShadeParams {
  lighting?: SurfaceLighting;
  lightingRuntime?: SurfaceLightingRuntime;
  lightingBackground?: boolean;
  invProjView: ArrayLike<number>; // 16 floats, column-major
  lightDir: Vec3; // unit, toward the light (uLightDir)
  ambient: number; // uAmbient
  bgTop: Vec3; // uBgTop
  bgBottom: Vec3; // uBgBottom
  colorSpeed: number; // uColorSpeed (hit-info per-level decay)
  /** TRACE-resolution cone slope: dither + normal h (uPixelEps analog) —
   * distinct from the pose's pixelEps, which is the ACCEPTANCE slope
   * (uAcceptPixelEps semantics). */
  tracePixelEps: number;
  /** 0 transform, 1 palette/trap, 2 height, 3 radius, 4 rings, 5 sheets. */
  colorSource: number;
  shadowSteps: number; // uShadowSteps (per tier)
  aoTaps: number; // uAoTaps (per tier)
  dither: boolean; // march-start hash dither (off for bench agreement)
  /** Whether a balloon shade kernel samples its independent LUT. Packed in
   * flags bit1; false/absent is explicit inherit and preserves the existing
   * base-colour path. Ignored by non-balloon kernels. */
  balloonPalette?: boolean;
  /** Fog tint color, packed at offset 128 (module doc): what
   * the shade entry's fog blends toward is mix(bg, fogTint,
   * fogTintStrength). Default [1, 1, 1] when omitted, matching the GLSL
   * tracers' uFogTint default; inert while fogTintStrength is 0. */
  fogTint?: Vec3;
  /** Fog tint strength, packed at offset 140 (module doc).
   * Default 0 — the identity, fog toward the pixel's own backdrop color
   * alone — when omitted, matching the GLSL tracers' uFogTintStrength
   * default; misses never read it. */
  fogTintStrength?: number;
  /**
   * Sub-pixel sample position, packed at offset 144 — where
   * inside pixel `(px, py)` this frame's ray is aimed. The DEFAULT
   * `[0.5, 0.5]` is the pixel centre, i.e. every ray derivation's former
   * literal, so an omitted jitter resolves the pre-supersampling kernel
   * value for value and every bench agreement leg is unmoved.
   *
   * Supersampling is N FRAMES at N offsets averaged by the host, not N
   * rays inside one frame: a frame's raster is bounded by the device's
   * own buffer limits, and multiplying the ray count would hit
   * that ceiling N times sooner for an image the compute path already
   * renders progressively. The march-start dither reads the jittered
   * coordinate too, so the samples do not share a `t` offset.
   */
  pixelJitter?: [number, number];
  /**
   * Environment-light strength, packed at offset 152 — the
   * former ShadeParams alignment pad, so {@link SURFACE_GPU_SHADE_BYTES}
   * is unchanged. How far the shade entry's AMBIENT term is tinted
   * toward the backdrop sampled along the shading normal, hue only
   * (`envTint` normalizes the sampled backdrop to its own max channel).
   * Default/absent 0 is the bit-exact pre-environment-light identity: the tint
   * resolves to `vec3f(1.0)` and `lit` reduces to the old scalar formula
   * replicated per component.
   */
  envStrength?: number;
  /**
   * The traced raster's pixel offset within the FULL image, packed at
   * offset 160 — `background-shape.ts`'s coordinate contract.
   * REQUIRED, not defaulted: there is no safe fallback, since an absent
   * offset would silently shift every non-full-frame trace's backdrop.
   * `[0, 0]` for an ordinary frame; `[0, bandBottom]` for a capture band.
   */
  bgOffset: [number, number];
  /**
   * The FULL image's pixel size, packed at offset 168 — the
   * divisor in `background-shape.ts`'s `imageUv`. REQUIRED: an absent
   * extent divides by zero (or, defaulted to 1, silently renders the
   * wrong shape) rather than failing loudly, and a caller mid-band-trace
   * is exactly the caller most likely to already have this value. Equal
   * to the raster's own size for an ordinary frame; the full image's size
   * for a capture band.
   */
  bgExtent: [number, number];
  /**
   * The shared background shape's normalized-image centre, packed at
   * offset 176 — `background-shape.ts`'s `BackgroundShapeSpec.
   * center`. REQUIRED, same precedent as `bgOffset`/`bgExtent`: unread by
   * `bgShape === 0` ("linear") but there is no universally-safe default
   * for a field whose meaning depends on a sibling field's value.
   */
  bgCenter: [number, number];
  /**
   * The shared background shape's per-axis scale, packed at
   * offset 184 — `background-shape.ts`'s `backgroundRadialScale` of
   * whatever full image `bgExtent` names. REQUIRED for the same reason as
   * `bgCenter`; unread by `bgShape === 0`.
   */
  bgScale: [number, number];
  /**
   * The shared background shape's numeric kind, packed at
   * offset 192 — `background-shape.ts`'s `backgroundShapeCode` (0 =
   * "linear", 1 = "radial"). REQUIRED, no safe default: an absent shape
   * is not "linear" by convention here the way an absent `envStrength` is
   * 0 — the host always knows which shape it resolved.
   */
  bgShape: number;
  /** The balloon echo's tint colour, packed at offset 208
   * (module doc): what a SHELL hit's base albedo mixes toward, before
   * lighting. Default `[0, 0, 0]` when omitted — the document's own
   * `DEFAULT_BALLOON_TINT`, black, which makes the strength slider alone
   * a dimmer (`mix(base, black, s)` is `base * (1 - s)`); inert while
   * balloonTintStrength is 0, and read by no kernel compiled without a
   * balloon. */
  balloonTint?: Vec3;
  /** The balloon echo's tint strength, 0..1, packed at offset
   * 220 (module doc). Default 0 when omitted — the identity, `mix(x, y,
   * 0)` = x, so an unset pair renders the pre-tint frame byte for
   * byte. It is gated per-ray by the union argmin's `hi.shell`, so a
   * FRACTAL-term hit is untouched at any strength. */
  balloonTintStrength?: number;
  /** The pattern calibration quartet `(ringsLow, ringsInvSpan,
   * sheetsLow, sheetsInvSpan)`, packed at offset 224 — the pattern arm's
   * native-carrier clamp (GLSL `uPatternCalibration` order). Present
   * EXACTLY when the shade kernel was generated with the pattern gate:
   * the buffer becomes {@link SURFACE_GPU_SHADE_PATTERN_BYTES} bytes and
   * the host binds it to both pipelines of the patterned session. Absent —
   * every caller predating the pattern bead — keeps the 224-byte buffer
   * byte for byte. */
  patternCalibration?: [number, number, number, number];
  /**
   * The optical transport's replay-pass word, packed as a vec4f at the
   * offset the calibration quartet would take — 240 under pattern+optics,
   * 224 under optics alone (`SURFACE_GPU_SHADE_OPTICS_BYTES` doc). Present
   * EXACTLY when the shade kernel was generated with the optics gate.
   * `[0]` is the replay-pass index; `[1]` is the pass count. The last two lanes stay zero.
   * Refuses to combine with the lighting tail (the codegen refuses that
   * pair too — both own the hit path's output). Absent — every caller
   * predating the transport — keeps the buffer byte for byte.
   */
  transport?: [number, number];
  /**
   * The pentagrid floor's 32-float wire (`packFloorPentagridUniforms`'s
   * output, the spec's once-per-build `pentagridWire`), packed as the
   * shade struct's `floorPentagrid` tail — EIGHT vec4f appended LAST in
   * the conditional chain, so no earlier member's offset ever moves.
   * Present EXACTLY when the shade kernel was generated with the
   * `floorPattern` gate (the codegen throws for a shade struct without the
   * kernel to read it). Absent — every caller predating the floor pattern
   * — keeps the buffer byte for byte.
   */
  floorPentagrid?: Float32Array;
}

/** Pack the ShadeParams uniform (march "unproject" + mode "shade";
 * layout contract in the module doc). flags bit0 is dither and bit1 enables
 * the independent balloon LUT. A present
 * `patternCalibration` grows the buffer to
 * {@link SURFACE_GPU_SHADE_PATTERN_BYTES} with the quartet at 224;
 * absent, the 224-byte buffer is byte for byte what it was. A present
 * `floorPentagrid` appends the pentagrid tail LAST — after whatever
 * conditional members precede it — the struct's own conditional order. */
export function packSurfaceGpuShade(shade: SurfaceGpuShadeParams): ArrayBuffer {
  const calibration = shade.patternCalibration;
  const transport = shade.transport;
  const floor = shade.floorPentagrid;
  if (floor !== undefined && floor.length !== PENTAGRID_UNIFORM_FLOATS) {
    throw new RangeError(
      `packSurfaceGpuShade: the floor pentagrid wire needs exactly ${PENTAGRID_UNIFORM_FLOATS} floats, got ${String(floor.length)}`,
    );
  }
  if (transport && shade.lighting) {
    throw new Error(
      "packSurfaceGpuShade: the optical transport member cannot combine with the lighting tail",
    );
  }
  const conditionalBytes = (calibration ? 16 : 0) + (transport ? 16 : 0);
  const buf = new ArrayBuffer(
    (shade.lighting
      ? SURFACE_GPU_SHADE_LIGHTING_BYTES
      : 224 + conditionalBytes) +
      (floor ? SURFACE_GPU_SHADE_FLOOR_TAIL_BYTES : 0),
  );
  const view = new DataView(buf);
  for (let k = 0; k < 16; k++) {
    view.setFloat32(k * 4, shade.invProjView[k], true);
  }
  writeVec3(view, 64, shade.lightDir);
  view.setFloat32(76, shade.ambient, true);
  writeVec3(view, 80, shade.bgTop);
  view.setFloat32(92, shade.colorSpeed, true);
  writeVec3(view, 96, shade.bgBottom);
  view.setFloat32(108, shade.tracePixelEps, true);
  view.setUint32(112, shade.colorSource, true);
  view.setUint32(116, shade.shadowSteps, true);
  view.setUint32(120, shade.aoTaps, true);
  view.setUint32(
    124,
    (shade.dither ? 1 : 0) |
      (shade.balloonPalette ? 2 : 0) |
      (shade.lighting && shade.lightingBackground ? 4 : 0),
    true,
  );
  writeVec3(view, 128, shade.fogTint ?? [1, 1, 1]);
  view.setFloat32(140, shade.fogTintStrength ?? 0, true);
  const jitter = shade.pixelJitter ?? [0.5, 0.5];
  view.setFloat32(144, jitter[0], true);
  view.setFloat32(148, jitter[1], true);
  view.setFloat32(152, shade.envStrength ?? 0, true);
  view.setFloat32(160, shade.bgOffset[0], true);
  view.setFloat32(164, shade.bgOffset[1], true);
  view.setFloat32(168, shade.bgExtent[0], true);
  view.setFloat32(172, shade.bgExtent[1], true);
  view.setFloat32(176, shade.bgCenter[0], true);
  view.setFloat32(180, shade.bgCenter[1], true);
  view.setFloat32(184, shade.bgScale[0], true);
  view.setFloat32(188, shade.bgScale[1], true);
  view.setUint32(192, shade.bgShape, true);
  // The balloon echo's tint pair, at the next 16-aligned offset
  // past bgShape's 196 tail (a vec3f cannot sit in that pad). Defaults —
  // black at zero strength — are the identity the mix reduces to, so a
  // host that never heard of the tint packs the pre-tint uniform.
  writeVec3(view, 208, shade.balloonTint ?? [0, 0, 0]);
  view.setFloat32(220, shade.balloonTintStrength ?? 0, true);
  // The pattern calibration quartet at the frozen 224 — present exactly
  // when the kernel was generated with the pattern gate (the struct's own
  // conditional member), growing the buffer to 240.
  if (calibration) {
    view.setFloat32(224, calibration[0], true);
    view.setFloat32(228, calibration[1], true);
    view.setFloat32(232, calibration[2], true);
    view.setFloat32(236, calibration[3], true);
  }
  // The optical transport's replay-pass word, at the next 16-aligned
  // offset after whatever conditional members precede it (240 under
  // pattern, 224 without) — the struct's own conditional order.
  if (transport) {
    const transportOffset = 224 + (calibration ? 16 : 0);
    view.setFloat32(transportOffset, transport[0], true);
    view.setFloat32(transportOffset + 4, transport[1], true);
    view.setFloat32(transportOffset + 8, 0, true);
    view.setFloat32(transportOffset + 12, 0, true);
  }
  if (shade.lighting) {
    new Float32Array(buf, SURFACE_GPU_SHADE_PATTERN_BYTES).set(
      surfaceLightingLanes(shade.lighting, shade.lightingRuntime),
    );
  }
  // The pentagrid floor's wire, appended LAST — after whatever conditional
  // members precede it (the transport word, or the lighting tail), so no
  // earlier member's offset ever moves.
  if (floor) {
    const floorOffset = shade.lighting
      ? SURFACE_GPU_SHADE_LIGHTING_BYTES
      : 224 + conditionalBytes;
    new Float32Array(buf, floorOffset, PENTAGRID_UNIFORM_FLOATS).set(floor);
  }
  return buf;
}

/** Per-map shading storage for mode "shade": one vec4f per map slot,
 * (color.r, color.g, color.b, trapIndex) — uMapColor + the uFoldParams .w
 * trap component, which GpuMap does not carry. Pads to one zero stride
 * when empty, like packSurfaceGpuMaps.
 *
 * `materials` — present exactly when the kernel was generated with finish OR
 * pattern true — grows the stride to THREE vec4f per slot: the vec4 above
 * unchanged at `[0]`, then the slot's two lanes in `surfaceMaterialLanes`'
 * order — `[1]` = (specular, shininess, metalness, reflect), `[2]` =
 * (transmit, reflectionTint, patternConfig, scale). Absent — every caller
 * predating the material wire — returns the 1-vec4-stride buffer byte for
 * byte. Empty colors
 * still pad one zero stride (12 floats here); the shader's slot clamp
 * keeps reads inside real slots, so zero-filled padding is safe. Throws
 * `RangeError` when `materials` is present but does not cover every color
 * slot — a caller bug, like the module's other pack throws. */
export function packSurfaceGpuShadeMaps(
  colors: Vec3[],
  trapIndices: number[],
  materials?: readonly ResolvedSurfaceMaterial[],
): Float32Array {
  if (!materials) {
    const out = new Float32Array(Math.max(colors.length, 1) * 4);
    colors.forEach((c, j) => {
      out[j * 4 + 0] = c[0];
      out[j * 4 + 1] = c[1];
      out[j * 4 + 2] = c[2];
      out[j * 4 + 3] = trapIndices[j] ?? 0;
    });
    return out;
  }
  if (materials.length !== colors.length) {
    throw new RangeError(
      `surface-de-gpu: ${materials.length} materials for ${colors.length} ` +
        "map colors — a material list must cover every slot",
    );
  }
  const out = new Float32Array(Math.max(colors.length, 1) * 12);
  colors.forEach((c, j) => {
    out[j * 12 + 0] = c[0];
    out[j * 12 + 1] = c[1];
    out[j * 12 + 2] = c[2];
    out[j * 12 + 3] = trapIndices[j] ?? 0;
    const lanes = surfaceMaterialLanes(materials[j]);
    out.set(lanes.a, j * 12 + 4);
    out.set(lanes.b, j * 12 + 8);
  });
  return out;
}

/**
 * The optical transport storage for mode "shade": ONE vec4f pair per map
 * slot, laid out by `surface-material-wire.ts`'s
 * `surfaceMaterialOpticsLanes` — `[i*2]` = (ior, radius, absorption.r,
 * absorption.g), `[i*2+1]` = (absorption.b, distortion, reserved,
 * reserved). A slot that resolves no optics packs the zero lanes — ior 0
 * is the kernel's per-hit route-around (transportRays skips the hit and
 * shadeRays owns the pixel), which is what makes per-transform MIXED
 * opaque/transmissive wires the supported shape. Pads to zero strides
 * when no slot resolves optics (the classic route's exact bytes); the
 * buffer's length is always the slot count's, so a kernel indexing any
 * real slot stays in bounds.
 */
export function packSurfaceGpuOpticsMaps(
  materials: readonly ResolvedSurfaceMaterial[],
): Float32Array {
  if (materials.length === 0) {
    return new Float32Array(8);
  }
  // MIXED WIRES PACK: a slot that resolves no optics pads the zero lanes,
  // and ior 0 is exactly the kernel's per-hit route-around
  // (transportRays skips a hit whose slot's lanes read ior <= 0 and hands
  // the pixel back to shadeRays) — per-transform mixed
  // opaque/transmissive materials are the wire's supported shape, not a
  // caller bug. The uniformity throw this loop used to raise predates the
  // per-hit routing being reachable and made every mixed document a
  // failed session build.
  const out = new Float32Array(materials.length * 8);
  materials.forEach((material, j) => {
    const lanes = surfaceMaterialOpticsLanes(material);
    if (!lanes) {
      return;
    }
    out.set(lanes[0], j * 8);
    out.set(lanes[1], j * 8 + 4);
  });
  return out;
}
