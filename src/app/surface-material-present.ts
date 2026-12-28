/**
 * What draws a traced frame: the fullscreen vertex shader, the blit (depth
 * of field, lighting exposure, live backdrop) and opacity-state mix
 * materials, and the per-map opacity states a material carries.
 */
import {
  SURFACE_OPACITY_PREVIEW_STATES,
  type SurfaceOpacityState,
  type SurfaceOpacitySystem,
  surfaceOpacityStates,
} from "../fractal/surface-opacity";
import * as THREE from "three";
import { surfaceExposureGlsl } from "../fractal/surface-exposure";

export const SURFACE_VERTEX = /* glsl */ `
  out vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const BLIT_FRAGMENT = /* glsl */ `
  precision highp float;
  uniform sampler2D uSrc;
  uniform sampler2D uLayer;
  uniform int uHasSource;
  uniform int uHasLayer;
  uniform int uComposite;
  /** Final-presentation-only depth of field. The expensive tracers always
   * retain CoC; this runtime branch decides whether a blit filters it. */
  uniform int uDepthOfField;
  /** How much of it a picture still gets that has some of a lens's blur. */
  uniform float uDepthOfFieldShare;
  /** Tiled compute capture flattens RGB+background on the CPU and carries
   * the sidecar's CoC byte in source alpha. Ordinary live/GLSL paths keep
   * it in uLayer.a. Both modes still force final output alpha to one. */
  uniform int uDofMetadataInSourceAlpha;
  /** What uSrc holds: 0 finished bytes; 1 linear light; 2 a lit WebGL trace,
   * gamma-encoded but unclipped. Nonzero only where a lit picture meets the
   * canvas under a camera exposure. */
  uniform int uLightSource;
  /** Its gain, and the curve's share against the classic clip. */
  uniform vec2 uExposure;
  uniform sampler2D uTraceBgImage;
  uniform int uTraceBgKind;
  uniform vec3 uTraceBgTop;
  uniform vec3 uTraceBgBottom;
  uniform int uTraceBgShape;
  uniform vec2 uTraceBgCenter;
  uniform vec2 uTraceBgScale;
  uniform sampler2D uLiveBgImage;
  uniform int uLiveBgKind;
  uniform vec3 uLiveBgTop;
  uniform vec3 uLiveBgBottom;
  uniform int uLiveBgShape;
  uniform vec2 uLiveBgCenter;
  uniform vec2 uLiveBgScale;
  in vec2 vUv;
  layout(location = 0) out vec4 outColor;
  layout(location = 1) out vec4 outLayer;

  vec3 blitDecodeLight(vec3 rgb) {
    return pow(max(rgb, vec3(0.0)), vec3(2.2));
  }

  vec3 blitEncodeLight(vec3 rgb) {
    return pow(max(rgb, vec3(0.0)), vec3(1.0 / 2.2));
  }
${surfaceExposureGlsl()}
  float blitBackgroundShapeT(
    vec2 p,
    int shape,
    vec2 center,
    vec2 scale
  ) {
    if (shape == 1) {
      float r = clamp(length((p - center) * scale), 0.0, 1.0);
      return r * r * (3.0 - 2.0 * r);
    }
    return clamp(p.y, 0.0, 1.0);
  }

  vec3 blitBackground(
    sampler2D image,
    int kind,
    vec3 bottom,
    vec3 top,
    int shape,
    vec2 center,
    vec2 scale,
    vec2 p
  ) {
    if (kind == 1) {
      return texture(image, p).rgb;
    }
    return mix(bottom, top, blitBackgroundShapeT(p, shape, center, scale));
  }

  /** Fetch one sample and apply the live-background delta BEFORE it enters
   * the optical gather. This order is load-bearing for background-only
   * edits: every color participating in the blur sees the same live
   * backdrop, so a recolor never needs a retrace and cannot leave a halo
   * baked against the reference backdrop. */
  vec3 blitCompositeSample(vec2 p, out vec4 source, out vec4 layer) {
    source = texture(uSrc, p);
    layer = uHasLayer == 1
      ? texture(uLayer, p)
      : vec4(0.0, 0.0, 1.0, 1.0);
    if (uDepthOfField == 1) {
      // Color and beta retain the targets' linear filtering, especially when
      // a low-resolution preview is stretched. Coverage and signed depth are
      // classifications: fetch their nearest stored texel so interpolation
      // cannot invent a false focal layer between foreground and backdrop.
      ivec2 sourceSize = textureSize(uSrc, 0);
      ivec2 sourcePixel = clamp(
        ivec2(p * vec2(sourceSize)),
        ivec2(0),
        sourceSize - ivec2(1)
      );
      if (uDofMetadataInSourceAlpha == 1) {
        source.a = texelFetch(uSrc, sourcePixel, 0).a;
      } else if (uHasLayer == 1) {
        ivec2 layerSize = textureSize(uLayer, 0);
        ivec2 layerPixel = clamp(
          ivec2(p * vec2(layerSize)),
          ivec2(0),
          layerSize - ivec2(1)
        );
        vec4 nearestLayer = texelFetch(uLayer, layerPixel, 0);
        layer.r = nearestLayer.r;
        layer.a = nearestLayer.a;
      }
    }
    vec3 rgb = source.rgb;
    // Before the gather, because a capture develops its picture on the CPU
    // and gathers the result here.
    if (uLightSource != 0) {
      rgb = surfaceExpose(
        uLightSource == 1 ? rgb : blitDecodeLight(rgb),
        uExposure.x,
        uExposure.y
      );
    }
    if (uComposite == 1) {
      vec3 liveBg = blitBackground(
        uLiveBgImage,
        uLiveBgKind,
        uLiveBgBottom,
        uLiveBgTop,
        uLiveBgShape,
        uLiveBgCenter,
        uLiveBgScale,
        p
      );
      vec3 traceBg = blitBackground(
        uTraceBgImage,
        uTraceBgKind,
        uTraceBgBottom,
        uTraceBgTop,
        uTraceBgShape,
        uTraceBgCenter,
        uTraceBgScale,
        p
      );
      rgb += layer.b * (liveBg - traceBg);
    }
    return rgb;
  }

  /** Decode the tracer's exact byte-domain map. Source-alpha capture reserves
   * byte 255 for uncovered and caps covered far geometry at 254, retaining a
   * one-byte coverage distinction without another full-image attachment. */
  float blitSignedCoc(vec4 source, vec4 layer, out float coverage) {
    float encoded;
    if (uDofMetadataInSourceAlpha == 1) {
      encoded = source.a;
      coverage = encoded < (254.5 / 255.0) ? 1.0 : 0.0;
    } else {
      encoded = layer.a;
      coverage = layer.r;
    }
    return clamp((encoded * 255.0 - 128.0) / 127.0, -1.0, 1.0);
  }

  /** Eight deterministic Poisson-ish offsets plus the separately sampled
   * center below: fixed work, no resolution- or blur-dependent loop count. */
  const vec2 DOF_TAPS[8] = vec2[8](
    vec2( 0.314,  0.125),
    vec2(-0.236,  0.352),
    vec2(-0.421, -0.146),
    vec2( 0.181, -0.487),
    vec2( 0.658,  0.326),
    vec2(-0.611,  0.513),
    vec2(-0.704, -0.458),
    vec2( 0.529, -0.733)
  );

  void main() {
    // ALPHA IS FORCED TO 1 HERE, and this is load-bearing: the tracers'
    // alpha channel is a terminal-status flag (1 = covered, 0.5 =
    // exhausted, 0 = miss), a private side-channel of the render targets — and three
    // r163+ creates the canvas WebGL context with alpha:true
    // unconditionally (the WebGLRenderer \`alpha\` param only picks the
    // default CLEAR alpha), so a verbatim copy handed the compositor
    // coverage-0 pixels over a nonzero RGB, which premultiplied
    // compositing reads as "add the page background". Measured: every miss
    // pixel of a WebGL surface settle gained exactly the page's own --bg
    // #0f1018 — +(15, 16, 24)/255 — which is what drove the two 4D arms'
    // object-mask IoU to 0.24/0.35. The canvas present (and the capture
    // path's present-then-toBlob) is where the coverage channel must stop;
    // the settle-target readbacks that COUNT it read the trace target,
    // never a blit destination.
    if (uHasSource == 0) {
      // Composite-layer prefill: unresolved pixels are uncovered live
      // backdrop, not stale target memory.
      vec3 liveBg = blitBackground(
        uLiveBgImage,
        uLiveBgKind,
        uLiveBgBottom,
        uLiveBgTop,
        uLiveBgShape,
        uLiveBgCenter,
        uLiveBgScale,
        vUv
      );
      outColor = vec4(liveBg, 1.0);
      outLayer = vec4(0.0, 0.0, 1.0, 1.0);
      return;
    }
    vec4 centerSource;
    vec4 centerLayer;
    vec3 centerRgb = blitCompositeSample(
      vUv,
      centerSource,
      centerLayer
    );
    // Exact legacy presentation when disabled: one source/layer read, the
    // same optional beta delta, and forced opaque alpha. No CoC decode or
    // neighboring sample can perturb this branch.
    if (uDepthOfField == 0) {
      outColor = vec4(centerRgb, 1.0);
      outLayer = centerLayer;
      return;
    }

    float centerCoverage;
    float centerCoc = blitSignedCoc(
      centerSource,
      centerLayer,
      centerCoverage
    );
    // The quantized focal byte and its immediate neighbor stay perfectly
    // crisp on covered geometry. Uncovered backdrop carries +1, so it never
    // takes this shortcut and can receive the splat of defocused geometry.
    if (centerCoverage > 0.5 && abs(centerCoc) <= (1.5 / 127.0)) {
      outColor = vec4(centerRgb, 1.0);
      outLayer = centerLayer;
      return;
    }

    vec2 sourceSize = vec2(textureSize(uSrc, 0));
    float maxRadiusPx = uDepthOfFieldShare * max(
      1.0,
      min(sourceSize.x, sourceSize.y) * 0.012
    );
    vec2 maxRadiusUv = vec2(maxRadiusPx) / max(sourceSize, vec2(1.0));
    float centerRadius = max(abs(centerCoc), 1.0 / 127.0);
    vec3 sum = blitDecodeLight(centerRgb) * 1.5;
    float sumWeight = 1.5;
    for (int i = 0; i < 8; i++) {
      vec2 tap = DOF_TAPS[i];
      float tapDistance = length(tap) * centerRadius;
      vec2 tapUv = clamp(
        vUv + tap * maxRadiusUv * centerRadius,
        vec2(0.0),
        vec2(1.0)
      );
      vec4 tapSource;
      vec4 tapLayer;
      vec3 tapRgb = blitCompositeSample(tapUv, tapSource, tapLayer);
      float tapCoverage;
      float tapCoc = blitSignedCoc(tapSource, tapLayer, tapCoverage);

      // A source contributes only where its own blur disc reaches this
      // destination. The small feather hides the nine-tap boundary without
      // widening the bounded radius.
      float reach = smoothstep(
        tapDistance - 0.06,
        tapDistance + 0.06,
        abs(tapCoc)
      );
      // Covered near geometry rejects materially farther samples (especially
      // uncovered +1 backdrop), preventing the classic bright/dark halo.
      // The reverse is allowed: a nearer defocused source may reach a farther
      // or uncovered center, approximating foreground scatter in one gather.
      float coveredCenter = smoothstep(0.01, 0.25, centerCoverage);
      float farther = smoothstep(
        2.0 / 127.0,
        8.0 / 127.0,
        tapCoc - centerCoc
      );
      float depthWeight = 1.0 - coveredCenter * farther;
      // Fractional edge coverage tempers a foreground splat into uncovered
      // backdrop while full-coverage geometry retains its full authority.
      float nearer = step(tapCoc, centerCoc - 2.0 / 127.0);
      float edgeWeight = mix(
        1.0,
        max(tapCoverage, 0.08),
        nearer * (1.0 - coveredCenter)
      );
      float kernel = 1.0 - 0.35 * dot(tap, tap);
      float weight = max(kernel, 0.0) * reach * depthWeight * edgeWeight;
      sum += blitDecodeLight(tapRgb) * weight;
      sumWeight += weight;
    }
    outColor = vec4(
      blitEncodeLight(sum / max(sumWeight, 1.0e-6)),
      1.0
    );
    outLayer = centerLayer;
  }
`;

/**
 * Upscale blit for every surface present: stretches a traced target (or
 * the compute frame's DataTexture) over the canvas. Hand-rolled rather
 * than MeshBasicMaterial so no color-space chunk can ever transform the
 * tracer's authored-sRGB output (ColorManagement is off app-wide, and this
 * module keeps all surface GLSL in one place). RGB is copied verbatim;
 * ALPHA IS FORCED TO 1 (see BLIT_FRAGMENT's comment: the tracers' alpha is
 * the terminal-status flag, and letting it reach the always-alpha:true canvas
 * composited the page background into every miss pixel). `src` is the
 * preview target's texture — bound once here by object identity, which
 * `WebGLRenderTarget.setSize` preserves across reallocations.
 */
interface SurfaceOpacityUserData {
  surfaceOpacityStates?: {
    full: readonly SurfaceOpacityState[];
    preview: readonly SurfaceOpacityState[];
  };
}

const SOLID_STATES: readonly SurfaceOpacityState[] = [
  { weight: 1, hidden: [], leads: true },
];

/** Remember the frames `de`'s faded maps need (`surface-opacity.ts`) on its
 * material, and return the records the first of them hides. Shared with the
 * 4D tracer, whose install calls it too. */
export function installSurfaceOpacityStates(
  material: THREE.ShaderMaterial,
  de: SurfaceOpacitySystem,
): readonly boolean[] {
  const full = surfaceOpacityStates(de);
  (material.userData as SurfaceOpacityUserData).surfaceOpacityStates = {
    full,
    preview: surfaceOpacityStates(de, SURFACE_OPACITY_PREVIEW_STATES),
  };
  return full[0].hidden;
}

/** The frames whose weighted mean draws what `material` holds at `tier`, in
 * either tracer. A material off the descent arm has no map to fade: whatever system
 * it last held, it draws one frame. */
export function surfaceOpacityStatesOf(
  material: THREE.ShaderMaterial,
  tier: "full" | "preview" = "full",
): readonly SurfaceOpacityState[] {
  const gated =
    material.defines.SURFACE_HIDDEN === 1 ||
    material.defines.SURFACE4_HIDDEN === 1;
  return (
    (gated &&
      (material.userData as SurfaceOpacityUserData).surfaceOpacityStates?.[
        tier
      ]) ||
    SOLID_STATES
  );
}

/** Which physical slots the next 3D frame hides at the root. */
export function setSurfaceRootHidden(
  material: THREE.ShaderMaterial,
  hidden: readonly boolean[],
): void {
  const lanes = material.uniforms.uRootHidden.value as THREE.Vector4[];
  for (const lane of lanes) lane.set(0, 0, 0, 0);
  hidden.forEach((hides, slot) => {
    if (hides) lanes[slot >> 2].setComponent(slot & 3, 1);
  });
}

/** Both tracers' output gamma, undone before light is averaged. */
const OPACITY_MIX_FRAGMENT = /* glsl */ `
  precision highp float;
  uniform sampler2D uMean;
  uniform sampler2D uMeanLayer;
  uniform sampler2D uPass;
  uniform sampler2D uPassLayer;
  uniform float uShare;
  uniform int uTakeDepth;
  layout(location = 0) out vec4 outColor;
  layout(location = 1) out vec4 outLayer;
  void main() {
    ivec2 p = ivec2(gl_FragCoord.xy);
    vec4 pass = texelFetch(uPass, p, 0);
    vec4 passLayer = texelFetch(uPassLayer, p, 0);
    if (uShare >= 1.0) {
      outColor = pass;
      outLayer = passLayer;
      return;
    }
    vec4 mean = texelFetch(uMean, p, 0);
    vec4 meanLayer = texelFetch(uMeanLayer, p, 0);
    vec3 lit = mix(
      pow(max(mean.rgb, 0.0), vec3(2.2)),
      pow(max(pass.rgb, 0.0), vec3(2.2)),
      uShare
    );
    outColor = vec4(pow(lit, vec3(1.0 / 2.2)), mean.a);
    outLayer = vec4(
      mix(meanLayer.rgb, passLayer.rgb, uShare),
      uTakeDepth == 1 ? passLayer.a : meanLayer.a
    );
  }
`;

/** Blends one opacity state's traced frame into the mean of those before it,
 * on the GPU and in linear light: what keeps a preview with faded maps free
 * of readbacks. `uShare` is the frame's share of the mean so far, and 1
 * copies it. The status alpha stays the first frame's. */
export function createSurfaceOpacityMixMaterial(
  placeholder: THREE.Texture,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uMean: { value: placeholder },
      uMeanLayer: { value: placeholder },
      uPass: { value: placeholder },
      uPassLayer: { value: placeholder },
      uShare: { value: 1 },
      uTakeDepth: { value: 1 },
    },
    vertexShader: SURFACE_VERTEX,
    fragmentShader: OPACITY_MIX_FRAGMENT,
    depthTest: false,
    depthWrite: false,
  });
}

export function createSurfaceBlitMaterial(
  src: THREE.Texture,
  layer: THREE.Texture = src,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uSrc: { value: src },
      uLayer: { value: layer },
      uHasSource: { value: 1 },
      uHasLayer: { value: 0 },
      uComposite: { value: 0 },
      // Runtime final-presentation switches. Scene wiring enables the first
      // only for a canvas/capture present, never for an offscreen seed; the
      // second selects tiled compute capture's packed source alpha.
      uDepthOfField: { value: 0 },
      uDepthOfFieldShare: { value: 1 },
      uDofMetadataInSourceAlpha: { value: 0 },
      uLightSource: { value: 0 },
      uExposure: { value: new THREE.Vector2(1, 1) },
      // Both image samplers always have a complete fallback texture bound;
      // kind 0 keeps the shipping analytic-gradient path active.
      uTraceBgImage: { value: src },
      uTraceBgKind: { value: 0 },
      uTraceBgTop: { value: new THREE.Vector3() },
      uTraceBgBottom: { value: new THREE.Vector3() },
      uTraceBgShape: { value: 0 },
      uTraceBgCenter: { value: new THREE.Vector2(0.5, 0.5) },
      uTraceBgScale: { value: new THREE.Vector2(1, 1) },
      uLiveBgImage: { value: src },
      uLiveBgKind: { value: 0 },
      uLiveBgTop: { value: new THREE.Vector3() },
      uLiveBgBottom: { value: new THREE.Vector3() },
      uLiveBgShape: { value: 0 },
      uLiveBgCenter: { value: new THREE.Vector2(0.5, 0.5) },
      uLiveBgScale: { value: new THREE.Vector2(1, 1) },
    },
    vertexShader: SURFACE_VERTEX,
    fragmentShader: BLIT_FRAGMENT,
    depthTest: false,
    depthWrite: false,
  });
}
