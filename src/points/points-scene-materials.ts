import { repaintWhenEmptied } from "../browser/scene-image";
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import {
  W_RAMP_BRIGHTNESS_FLOOR,
  W_RAMP_EXPONENT,
  W_RAMP_GRAY,
  W_SIDE_PALETTES,
} from "../look/color";
import { SLICE_GHOST_FLOOR } from "../shape/project4";

import {
  BALLOON_ECHO_DIM,
  BALLOON_ECHO_POINT_SIZE,
  BASE_POINT_SIZE,
  BLOOM,
  DISC_POINT_SIZE,
  DOF_APERTURE,
  DOF_MAX_BLUR,
  DOF_POINT_SIZE,
  EDL,
  FOUR_D_BASE_INTENSITY,
  FOUR_D_SLICE_WIDTH,
  GLOW_BASE_OPACITY,
  GLOW_POINT_SIZE,
} from "./points-look";

// The "Watch it build" replay cursor: the bright spark pinned to the
// newest revealed point. Sized well above every per-style point size so the
// current chaos-game landing reads as THE point even over a dense cloud (or
// against a translucent guide-box face).
const REPLAY_CURSOR_SIZE = 0.14;
/** A round sprite: opaque disc in the centre, feathered to nothing at the rim. */
function discTexture(): THREE.Texture {
  return sprite((ctx, c) => {
    const g = ctx.createRadialGradient(c, c, 0, c, c, c);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.7, "rgba(255,255,255,1)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, c * 2, c * 2);
  });
}

/** A soft sprite: bright core falling off to a wide, faint halo (for glow). */
function glowTexture(): THREE.Texture {
  return sprite((ctx, c) => {
    const g = ctx.createRadialGradient(c, c, 0, c, c, c);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.25, "rgba(255,255,255,0.5)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, c * 2, c * 2);
  });
}

function sprite(
  draw: (ctx: CanvasRenderingContext2D, c: number) => void,
): THREE.Texture {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  const tex = new THREE.CanvasTexture(canvas);
  const paint = (): void => {
    if (ctx) draw(ctx, size / 2);
    tex.needsUpdate = true;
  };
  paint();
  repaintWhenEmptied(canvas, paint);
  return tex;
}

// Out-of-focus points are spread wider and faded; in-focus points stay crisp.
// A cheap circle-of-confusion stand-in for true bokeh that works on points.
const DOF_VERTEX = /* glsl */ `
  uniform float uSize;
  uniform float uHalfHeight;
  uniform float uOrthographic;
  uniform float uParallelPointScale;
  uniform float uFocus;
  uniform float uAperture;
  uniform float uMaxBlur;
  attribute vec3 color;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vColor = color;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float dist = -mv.z;
    float coc = min(uMaxBlur, 1.0 + uAperture * abs(dist - uFocus));
    float pointScale = mix(uHalfHeight / dist, uParallelPointScale, uOrthographic);
    gl_PointSize = uSize * pointScale * coc;
    vAlpha = 1.0 / (coc * coc);
    gl_Position = projectionMatrix * mv;
  }
`;

const DOF_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float r = length(2.0 * gl_PointCoord - 1.0);
    float a = smoothstep(1.0, 0.25, r) * vAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor, a);
  }
`;

// 4D projection point shader. A 4D IFS cloud is rotated in 4D
// about its own center, then orthographically projected to 3D (drop the rotated
// w), and colored in-shader by that rotated w. Modeled on DOF_VERTEX's raw
// ShaderMaterial pipeline (there is deliberately no onBeforeCompile in this
// codebase). The color MUST live in the shader, not a CPU-baked `color` buffer:
// it depends on the LIVE uRot4 uniform, so a baked buffer would go stale the
// moment the rotation advances a frame.
//
// Two choices here exist to make the FOURTH dimension legible rather than
// looking like one more 3D coordinate ramp:
//
// - A DIVERGING palette on the SIGNED rotated w — a cool side color on the −w
//   side of our 3-space, a warm one on the +w side (uSideNeg/uSidePos, fed
//   from color.ts's W_SIDE_PALETTES — blue/orange by default), dim
//   desaturated gray near w = 0 — instead of the height/radius-style rainbow,
//   which a still image cannot distinguish from the 3D "height" mode. Color
//   answers "how far OUT of the visible hyperplane, and to which side".
// - Additive translucency (see the material setup): an orthographic projection
//   folds several w-layers onto the same xyz spot, and opaque depth-tested
//   points would let the front layer win — hiding exactly the self-overlap
//   that makes a projection read as 4D. Additive blending superposes the
//   layers, and where −w and +w sheets cross, the cool + warm sides sum toward
//   white: color mixtures that exist nowhere in the palette flag genuine 4D
//   overlap.
//
// The baked 4D color modes ("by transform" / "by 4D radius", both
// rotation-invariant) swap only WHERE the side color comes from: uUseAttrColor
// selects a per-point `color` attribute (color.ts's buildColors4) over the
// sign-picked pair. The gray-notch magnitude modulation below applies either
// way, so the fourth dimension stays legible in brightness while hue carries
// the structural information.
//
// The soft w-slice rides the same alpha path: a Gaussian opacity
// window in the signed rotated w, swept by a slider — depth-of-field in the
// fourth dimension. Points outside the slice keep a floor of visibility so the
// full projection stays as ghost context around the vivid cross-section.
//
// Glow and depth-of-field stay inside this same material rather than swapping
// to the flat Points materials. Glow changes the projected sprite's size/soft
// radial envelope and then sends this additive HDR result through the existing
// bloom composer. DOF computes its circle of confusion from the PROJECTED
// point's camera-space depth and divides alpha by coc squared, so spreading a
// point does not manufacture energy; all of its w-layers still superpose under
// the one additive blend. Aerial haze and EDL intentionally have no shader
// modes here: adding a non-black fog colour once per stacked layer blows out,
// while one depth-buffer sample cannot represent several projected w-layers.
//
// The opt-in camera-depth fade rides it too: attenuating each point's
// contribution with CAMERA distance is the one 3D depth style whose mechanism
// survives additive blending — fading toward black IS attenuation, which
// composes under addition, whereas fading toward any brighter fog color would
// add that color once per stacked layer and blow out. It restores the
// camera-z cue the projection otherwise lacks (Glow's optional bloom pass has
// no depth representation of its own), which matters most in stills, where
// motion parallax can't help. Off by default: brightness already encodes |w|,
// with dim gray marking proximity to our 3-space, so the fade deliberately
// trades some of that legibility for
// camera depth. The near/far band re-brackets the projected cloud every
// rendered frame (updateFourDFade), mirroring updateFog's band for the 3D
// styles.
// The 4D point transform/color/slice shared by the main projection and the
// balloon echo. Keeping the dimensional-reduction step in ONE GLSL
// block is the semantic guard: the echo inverts the exact projected point the
// main cloud draws, with the same signed-w color and soft-slice weight, rather
// than projecting a separately inverted 4D point.
const FOUR_D_PROJECT_POINT_GLSL = /* glsl */ `
  uniform mat4 uRot4;
  uniform vec4 uCenter4;
  uniform vec4 uBoxCenter4;
  uniform float uInvWAmp4;
  uniform float uIntensity;
  uniform float uSliceOn;
  uniform float uSliceCenter;
  uniform float uSliceWidth;
  uniform float uSliceColorShift;
  uniform float uSliceColorInvScale;
  uniform vec3 uSideNeg;
  uniform vec3 uSidePos;
  uniform float uUseAttrColor;
  attribute float w;
  attribute vec3 color;

  void projectPoint4(
    out vec3 projected,
    out vec3 projectedColor,
    out float slice
  ) {
    // Rotate about the cloud's 4D pivot so the projection tumbles in place,
    // then project orthographically to 3D by dropping the rotated w.
    vec4 v = vec4(position, w);
    projected = (uRot4 * (v - uCenter4)).xyz + uCenter4.xyz;

    // Signed rotated w, measured from the bounds box's own midpoint (the
    // pivot ignores strays and can sit elsewhere, see project4.ts) and
    // normalized by the LARGEST |rotated w| the cloud's 4D
    // bounds box allows at THIS rotation (its support function in the
    // rotated-w direction — recomputed CPU-side whenever the tumble advances,
    // see updateWAmp4). Dividing by the rotation-INVARIANT 4D radius instead
    // would never need updating, but anisotropic clouds (w-spread far below
    // xyz-spread) would hug s = 0 at most tumble angles and wash out to
    // gray; the support bound keeps the full diverging ramp in play at
    // every angle. The clamp only swallows Float32 rounding dust — the
    // support function bounds every stored point.
    float s = clamp((uRot4 * (v - uBoxCenter4)).w * uInvWAmp4, -1.0, 1.0);

    // Diverging palette: sign picks the side (or, for the baked attribute
    // modes, uUseAttrColor swaps in the per-point attribute), magnitude drives
    // saturation AND brightness (the 0.6 exponent lifts the mid-range, where
    // heavy-tailed w-distributions still cluster even after the support
    // normalization spreads the cloud over the full [-1, 1]). Near-zero w —
    // the part of the cloud passing through our own 3-space — stays dim gray
    // and recedes. (The side pair comes from color.ts's W_SIDE_PALETTES via
    // uniforms; the ramp SHAPE constants — the exponent, gray notch, and
    // brightness floor — are interpolated from color.ts's W_RAMP_* exports,
    // so neither can drift from the CPU twin or the legend.)
    // Optional slice-relative recolor: the w-ramp path evaluates the
    // ramp at an affine remap of s — recentered on the slice window, see
    // project4.ts's sliceColorRemap, whose (shift, invScale) these two
    // uniforms carry (identity 0/1 when off, making sc == s exactly). The
    // baked attribute modes keep the raw s: their hue is the
    // attribute, and their gray-notch brightness stays faithful to the
    // actual |w|. The slice WEIGHT below always uses the raw s — the remap
    // changes color only.
    float sc = mix(
      clamp((s - uSliceColorShift) * uSliceColorInvScale, -1.0, 1.0),
      s,
      uUseAttrColor
    );
    float m = pow(abs(sc), ${W_RAMP_EXPONENT});
    vec3 side = mix(sc < 0.0 ? uSideNeg : uSidePos, color, uUseAttrColor);
    projectedColor = mix(vec3(${W_RAMP_GRAY}), side, m) * (${W_RAMP_BRIGHTNESS_FLOOR} + ${1 - W_RAMP_BRIGHTNESS_FLOOR} * m);

    // Soft w-slice: a Gaussian window in s around uSliceCenter, with a floor so
    // the rest of the projection stays visible as ghost context.
    slice = 1.0;
    if (uSliceOn > 0.5) {
      float d = (s - uSliceCenter) / uSliceWidth;
      slice = ${SLICE_GHOST_FLOOR} + ${1 - SLICE_GHOST_FLOOR} * exp(-0.5 * d * d);
    }
  }
`;

export const FOUR_D_VERTEX = /* glsl */ `
  ${FOUR_D_PROJECT_POINT_GLSL}
  uniform float uSize;
  uniform float uGlowSize;
  uniform float uHalfHeight;
  uniform float uOrthographic;
  uniform float uParallelPointScale;
  uniform float uDepthStyle;
  uniform float uGlowExposure;
  uniform float uFocus;
  uniform float uAperture;
  uniform float uMaxBlur;
  uniform float uFadeOn;
  uniform float uFadeNear;
  uniform float uFadeFar;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec3 projected;
    float slice;
    projectPoint4(projected, vColor, slice);
    vAlpha = uIntensity * slice;

    // The exact modelView/projection/gl_PointSize pipeline DOF_VERTEX uses,
    // minus its circle-of-confusion term: the same size-attenuation formula.
    vec4 mv = modelViewMatrix * vec4(projected, 1.0);
    float dist = -mv.z;

    // Opt-in camera-depth fade (see the header comment): attenuate
    // the contribution toward zero across the [uFadeNear, uFadeFar] band —
    // fade-to-black is the additive-blending-safe analog of the 3D depthFade
    // style's fog. smoothstep rather than fog's linear ramp so the band's
    // edges land softly; the band brackets the cloud with the same margin.
    if (uFadeOn > 0.5) vAlpha *= 1.0 - smoothstep(uFadeNear, uFadeFar, dist);

    float pointSize = uSize;
    if (uDepthStyle > 0.5 && uDepthStyle < 1.5) {
      pointSize = uGlowSize;
      vAlpha *= uGlowExposure;
    } else if (uDepthStyle > 1.5) {
      // Same camera-space circle of confusion as the flat DOF shader, after
      // 4D rotation/projection. The alpha correction preserves one projected
      // layer's integrated additive contribution as its sprite spreads.
      float coc = min(uMaxBlur, 1.0 + uAperture * abs(dist - uFocus));
      pointSize *= coc;
      vAlpha /= coc * coc;
    }

    float pointScale = mix(uHalfHeight / dist, uParallelPointScale, uOrthographic);
    gl_PointSize = pointSize * pointScale;
    gl_Position = projectionMatrix * mv;
  }
`;

// Additive points (square in the plain mode, soft radial sprites for Glow/DOF):
// with THREE.AdditiveBlending the source factor is the fragment's alpha, so
// vAlpha scales each point's contribution and overlapping w-layers sum — no
// sorting needed (addition commutes), hence depthWrite off.
export const FOUR_D_FRAGMENT = /* glsl */ `
  uniform float uDepthStyle;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float a = vAlpha;
    if (uDepthStyle > 0.5) {
      float r = length(2.0 * gl_PointCoord - 1.0);
      if (r > 1.0) discard;
      if (uDepthStyle < 1.5) {
        // GLSL twin of glowTexture's 1.0 -> 0.5 -> 0 radial stops. Keeping
        // the softness in alpha preserves AdditiveBlending's layer sum.
        float glow = r < 0.25
          ? mix(1.0, 0.5, r / 0.25)
          : mix(0.5, 0.0, (r - 0.25) / 0.75);
        a *= glow;
      } else {
        // The flat DOF shader's circular sprite envelope; vAlpha already
        // carries the circle-of-confusion energy correction from the vertex.
        a *= smoothstep(1.0, 0.25, r);
      }
    }
    if (a < 0.0001) discard;
    gl_FragColor = vec4(vColor, a);
  }
`;

// The balloon echo, the sphere-inverted "cave" twin of the explorer cloud. In
// 3D each vertex inverts the shared position buffer directly. In 4D
// projectPoint4 first produces the SAME rotor-posed, w-colored, soft-sliced
// 3D point the main cloud draws, and the echo inverts that projected point:
// PROJECT THEN INVERT. That preserves the feature's promise — an echo of
// exactly what is on screen — rather than projecting a 4D inversion, which is
// a different object.
//
// Both paths invert about the cloud's enclosing ball,
// `I(p) = c + R²(p−c)/|p−c|²` (shape/balloon.ts; distance/balloon-de.ts has
// the distance-bound math, of which the render mirrors nothing — this is a plain
// per-vertex position remap, not a distance estimator). Point-size attenuation
// is DOF_VERTEX's formula verbatim; blending is the additive, non-depth-writing
// recipe fourDMaterial uses below, so overlapping echo points glow together
// instead of z-fighting — appropriate for a cloud that is, by construction,
// always "behind" (renderOrder -1) the main one.
export const BALLOON_ECHO_VERTEX = /* glsl */ `
  ${FOUR_D_PROJECT_POINT_GLSL}
  uniform float uFourDActive;
  uniform vec3 uEchoCenter;
  uniform float uEchoR;
  uniform float uEchoRho;
  uniform float uEchoFloor2;
  uniform float uEchoFadeStart;
  uniform float uEchoFadeEnd;
  uniform float uEchoDim;
  // The independent balloon palette is echo-only. Inherit keeps this flag at
  // zero and therefore leaves sourceColor on the exact path it followed before
  // the palette existed. A non-inherit selection samples the shared 256-entry
  // LUT at balloon-de.ts's renderer-neutral pre-inversion radius coordinate.
  uniform float uEchoUsePalette;
  uniform sampler2D uEchoPalette;
  // Independent balloon color: the echo's own base-albedo tint —
  // see the mix at vColor's assignment below. Default black at strength 0
  // is the untinted identity.
  uniform vec3 uEchoTint;
  uniform float uEchoTintStrength;
  uniform float uSize;
  uniform float uHalfHeight;
  uniform float uOrthographic;
  uniform float uParallelPointScale;
  varying vec3 vColor;
  varying float vFade;
  void main() {
    // The flat path stays byte-for-expression identical to the original
    // 3D-only echo. A live 4D view replaces only the inversion's
    // source/color/weight with the main shader's shared projection result.
    // uIntensity belongs in RGB rather than vFade: putting 0.055 in alpha
    // would make the fragment's a < 0.01 discard erase the soft slice's
    // 0.06 ghost floor completely.
    vec3 source = position;
    vec3 sourceColor = color;
    float slice = 1.0;
    float sourceIntensity = 1.0;
    if (uFourDActive > 0.5) {
      projectPoint4(source, sourceColor, slice);
      sourceIntensity = uIntensity;
    }

    vec3 d = source - uEchoCenter;
    if (uEchoUsePalette > 0.5) {
      float paletteT = clamp(length(d) / uEchoRho, 0.0, 1.0);
      // Match palette.ts/flame.ts's 256-bucket lookup exactly rather than
      // letting texture filtering invent a renderer-specific interpolation.
      float paletteIndex = min(floor(paletteT * 256.0), 255.0);
      float paletteU = (paletteIndex + 0.5) / 256.0;
      sourceColor = texture2D(uEchoPalette, vec2(paletteU, 0.5)).rgb;
    }
    float r2 = max(dot(d, d), uEchoFloor2);
    vec3 inv = uEchoCenter + (uEchoR * uEchoR / r2) * d;

    // Radial fade to nothing well before uEchoFadeEnd (the same
    // BALLOON_FAR_CAP_RHO horizon the DE march caps rays at, see
    // syncBalloonEchoUniforms): an unbounded inversion would otherwise
    // scatter near-center points arbitrarily far away as R sweeps through
    // them. vFade carries the fade into the fragment alpha; multiplying it
    // into vColor too means a fully-faded point is cheap even before the
    // fragment's own discard — additive blending contributes exactly zero.
    float rr = length(inv - uEchoCenter);
    float fade = 1.0 - smoothstep(uEchoFadeStart, uEchoFadeEnd, rr);

    // The inversion's own local conformal magnification at the image,
    // rr²/R²: the cave wall's copy of an arm is that arm magnified, so its
    // points must scale with it or the resting shell (image area grows as
    // the magnification squared) dissolves into unreadable dust. Clamped:
    // shrunken images (early inflation's crumpled ball) keep a visible
    // floor, and images racing toward the fade horizon can't become
    // screen-filling monsters. Brightness divides by the same factor
    // (floored at 1 — never brightened): a magnified copy spreads its
    // light, and without the dilution the additive wall blows out to
    // white where its enlarged points overlap.
    float mag = clamp(rr * rr / (uEchoR * uEchoR), 0.35, 8.0);
    // Independent balloon color: tint the echo's own base albedo
    // toward uEchoTint before the dim/fade/magnification terms apply. This
    // sits AFTER the 3D/4D branch above, on sourceColor both paths have
    // already produced — uFourDActive is a uniform branch inside this ONE
    // material rather than a second program, so this one edit serves both
    // dimensions for free: no 4D-specific echo-tint code exists or is
    // needed. uEchoTintStrength 0 (the default) makes
    // mix(sourceColor, uEchoTint, 0.0) exactly sourceColor — today's frame
    // byte for byte, in both dimensions.
    vColor = mix(sourceColor, uEchoTint, uEchoTintStrength) *
      (sourceIntensity * uEchoDim / max(mag, 1.0)) * fade;
    // Slice once, in source alpha. Radial fade deliberately remains in both
    // RGB and alpha, preserving the original echo horizon's soft fade squared.
    vFade = fade * slice;

    // DOF_VERTEX's size-attenuation formula, minus its circle-of-confusion
    // term — the echo has no focal plane of its own — times the conformal
    // magnification above.
    vec4 mv = modelViewMatrix * vec4(inv, 1.0);
    float dist = -mv.z;
    float pointScale = mix(uHalfHeight / dist, uParallelPointScale, uOrthographic);
    gl_PointSize = uSize * mag * pointScale;
    gl_Position = projectionMatrix * mv;
  }
`;

// DOF_FRAGMENT's circular-sprite alpha shaping (a soft dot, not a hard
// square point), with the vertex shader's radial fade multiplied in on top
// of it.
const BALLOON_ECHO_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vFade;
  void main() {
    float r = length(2.0 * gl_PointCoord - 1.0);
    float a = smoothstep(1.0, 0.25, r) * vFade;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor, a);
  }
`;

// Eye-dome lighting: a screen-space pass that darkens each pixel in proportion
// to how much its neighbours sit *in front* of it, carving silhouettes and
// creases so the cloud reads as solid without any lights. (Potree's technique.)
const EDL_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const EDL_FRAGMENT = /* glsl */ `
  #include <packing>
  uniform sampler2D tColor;
  uniform sampler2D tDepth;
  uniform vec2 uResolution;
  uniform float uStrength;
  uniform float uRadius;
  uniform float uCap;
  uniform float uFloor;
  uniform float cameraNear;
  uniform float cameraFar;
  varying vec2 vUv;

  float eyeDist(vec2 uv) {
    float frag = texture2D(tDepth, uv).x;
    return -perspectiveDepthToViewZ(frag, cameraNear, cameraFar);
  }

  void main() {
    vec3 col = texture2D(tColor, vUv).rgb;
    float d0 = eyeDist(vUv);
    vec2 px = uRadius / uResolution;
    vec2 offs[8];
    offs[0] = vec2(1.0, 0.0); offs[1] = vec2(-1.0, 0.0);
    offs[2] = vec2(0.0, 1.0); offs[3] = vec2(0.0, -1.0);
    offs[4] = vec2(0.7, 0.7); offs[5] = vec2(-0.7, 0.7);
    offs[6] = vec2(0.7, -0.7); offs[7] = vec2(-0.7, -0.7);
    float sum = 0.0;
    for (int i = 0; i < 8; i++) {
      float di = eyeDist(vUv + offs[i] * px);
      sum += min(uCap, max(0.0, (d0 - di) / d0));
    }
    float shade = clamp(exp(-uStrength * (sum / 8.0)), uFloor, 1.0);
    gl_FragColor = vec4(col * shade, 1.0);
  }
`;

/** The live geometry, its materials and post-processing targets. Both the
 * main cloud and its echo share the same position and color attributes. */
export class PointsSceneMaterials {
  readonly pointGeometry: THREE.BufferGeometry;
  readonly pointCloud: THREE.Points;
  // The "Watch it build" replay cursor: one bright sprite riding the
  // newest revealed point (see setReplayCursor). Hidden whenever no replay is
  // running.
  readonly replayCursor: THREE.Points;
  // The balloon echo: a second Points object SHARING
  // pointGeometry by reference (see BALLOON_ECHO_VERTEX's header) — setPoints
  // replacing its attributes updates both clouds for free. Created once,
  // toggled with `.visible` (see syncBalloonEchoVisibility), exactly like
  // replayCursor above. `balloonEchoEnabled`/`balloonEchoRadius` are the raw
  // checkbox/slider state the two public setters record; the derived
  // uEcho* uniforms live on balloonEchoMaterial and are re-derived by
  // syncBalloonEchoUniforms whenever either one — or the cloud's own
  // enclosing ball — changes.
  readonly balloonEchoPoints: THREE.Points;
  // Per-style materials; the active one is swapped onto the single point cloud.
  readonly baseMaterial: THREE.PointsMaterial; // depthFade + aerial
  readonly discMaterial: THREE.PointsMaterial; // edl
  readonly glowMaterial: THREE.PointsMaterial; // glow
  readonly dofMaterial: THREE.ShaderMaterial; // dof
  readonly fourDMaterial: THREE.ShaderMaterial; // 4D projection
  readonly balloonEchoMaterial: THREE.ShaderMaterial; // balloon echo
  readonly fog: THREE.Fog;
  // Glow uses bloom post-processing; EDL renders to a depth target then shades.
  readonly composer: EffectComposer;
  readonly edlTarget: THREE.WebGLRenderTarget;
  readonly edlMaterial: THREE.ShaderMaterial;
  readonly edlResolution: THREE.Vector2;
  readonly edlQuad: FullScreenQuad;

  constructor(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    renderer: THREE.WebGLRenderer,
    width: number,
    height: number,
    mean: readonly [number, number, number],
  ) {
    this.fog = new THREE.Fog(new THREE.Color(...mean), 1, 10);
    scene.fog = this.fog;
    const buffer = renderer.getDrawingBufferSize(new THREE.Vector2());

    this.baseMaterial = new THREE.PointsMaterial({
      size: BASE_POINT_SIZE,
      vertexColors: true,
      sizeAttenuation: true,
      fog: true,
    });
    this.discMaterial = new THREE.PointsMaterial({
      size: DISC_POINT_SIZE,
      map: discTexture(),
      alphaTest: 0.5,
      vertexColors: true,
      sizeAttenuation: true,
      fog: false,
    });
    this.glowMaterial = new THREE.PointsMaterial({
      // Additive: each point adds only a little, so colour survives in sparse
      // regions and only genuinely dense overlaps build up to a hot, bloom-able
      // core. Pitched so a lone point still reads as a saturated spark while
      // overlaps push past 1.0 (HDR buffer) into the bloom — too much per-point
      // alpha would blow the whole cloud out to white.
      size: GLOW_POINT_SIZE,
      map: glowTexture(),
      transparent: true,
      opacity: GLOW_BASE_OPACITY,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexColors: true,
      sizeAttenuation: true,
      fog: false,
    });
    this.dofMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uSize: { value: DOF_POINT_SIZE },
        uHalfHeight: { value: buffer.y * 0.5 },
        uOrthographic: { value: 0 },
        uParallelPointScale: { value: 1 },
        uFocus: { value: 9 },
        uAperture: { value: DOF_APERTURE },
        uMaxBlur: { value: DOF_MAX_BLUR },
      },
      vertexShader: DOF_VERTEX,
      fragmentShader: DOF_FRAGMENT,
      transparent: true,
      depthWrite: false,
    });
    this.fourDMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uRot4: { value: new THREE.Matrix4() },
        uCenter4: { value: new THREE.Vector4() },
        uBoxCenter4: { value: new THREE.Vector4() },
        uInvWAmp4: { value: 1 },
        uSize: { value: DOF_POINT_SIZE },
        uGlowSize: { value: GLOW_POINT_SIZE },
        uHalfHeight: { value: buffer.y * 0.5 },
        uOrthographic: { value: 0 },
        uParallelPointScale: { value: 1 },
        // 0 = plain projection, 1 = glow sprite + bloom, 2 = projected-depth
        // DOF. Aerial and EDL deliberately resolve to 0; see FOUR_D_VERTEX.
        uDepthStyle: { value: 0 },
        uGlowExposure: { value: 1 },
        uFocus: { value: 9 },
        uAperture: { value: DOF_APERTURE },
        uMaxBlur: { value: DOF_MAX_BLUR },
        uIntensity: { value: FOUR_D_BASE_INTENSITY },
        uSliceOn: { value: 0 },
        uSliceCenter: { value: 0 },
        uSliceWidth: { value: FOUR_D_SLICE_WIDTH },
        uSliceColorShift: { value: 0 },
        uSliceColorInvScale: { value: 1 },
        uFadeOn: { value: 0 },
        uFadeNear: { value: 1 },
        uFadeFar: { value: 10 },
        uSideNeg: {
          value: new THREE.Vector3(...W_SIDE_PALETTES.wBlueOrange.neg),
        },
        uSidePos: {
          value: new THREE.Vector3(...W_SIDE_PALETTES.wBlueOrange.pos),
        },
        uUseAttrColor: { value: 0 },
      },
      vertexShader: FOUR_D_VERTEX,
      fragmentShader: FOUR_D_FRAGMENT,
      // Additive, unsorted, no depth write — the glowMaterial recipe. See the
      // FOUR_D_VERTEX comment: superposing w-layers instead of depth-testing
      // them away is what makes the projection read as 4D.
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    // The balloon echo: uEchoCenter/uEchoR/uEchoFloor2/
    // uEchoFadeStart/uEchoFadeEnd are all derived from the live cloud's
    // enclosing ball — placeholder zeros until the first setPoints call
    // (syncBalloonEchoUniforms) fills them in. Same additive, non-depth-
    // writing recipe as fourDMaterial above, for the same reason: overlapping
    // echo points should glow together, not depth-fight.
    this.balloonEchoMaterial = new THREE.ShaderMaterial({
      uniforms: {
        // Alias the main 4D material's uniform OBJECTS, not merely their
        // current values: rotor ticks, a fresh center/support, color
        // changes, and slice sweeps then reach both shaders through the one
        // existing write path and cannot drift a frame apart.
        uRot4: this.fourDMaterial.uniforms.uRot4,
        uCenter4: this.fourDMaterial.uniforms.uCenter4,
        uBoxCenter4: this.fourDMaterial.uniforms.uBoxCenter4,
        uInvWAmp4: this.fourDMaterial.uniforms.uInvWAmp4,
        uIntensity: this.fourDMaterial.uniforms.uIntensity,
        uSliceOn: this.fourDMaterial.uniforms.uSliceOn,
        uSliceCenter: this.fourDMaterial.uniforms.uSliceCenter,
        uSliceWidth: this.fourDMaterial.uniforms.uSliceWidth,
        uSliceColorShift: this.fourDMaterial.uniforms.uSliceColorShift,
        uSliceColorInvScale: this.fourDMaterial.uniforms.uSliceColorInvScale,
        uSideNeg: this.fourDMaterial.uniforms.uSideNeg,
        uSidePos: this.fourDMaterial.uniforms.uSidePos,
        uUseAttrColor: this.fourDMaterial.uniforms.uUseAttrColor,
        uFourDActive: { value: 0 },
        uEchoCenter: { value: new THREE.Vector3() },
        uEchoR: { value: 0 },
        uEchoRho: { value: 1 },
        uEchoFloor2: { value: 1e-8 },
        uEchoFadeStart: { value: 0 },
        uEchoFadeEnd: { value: 0 },
        uEchoDim: { value: BALLOON_ECHO_DIM },
        // Explicit inherit: no texture is allocated until a real independent
        // palette arrives, and the shader retains sourceColor unchanged.
        uEchoUsePalette: { value: 0 },
        uEchoPalette: { value: null },
        // Balloon tint: NOT aliased to fourDMaterial's uniforms
        // above — every entry above IS an alias (the main cloud and its
        // echo must track the same rotor/slice/color state), but tint is
        // echo-only BY DEFINITION: the whole feature is the echo diverging
        // from the main cloud's own color, so these stay this material's
        // own uniform objects, written by setBalloonTint.
        uEchoTint: { value: new THREE.Vector3() }, // DEFAULT_BALLOON_TINT is #000000
        uEchoTintStrength: { value: 0 },
        uSize: { value: BALLOON_ECHO_POINT_SIZE },
        uHalfHeight: { value: buffer.y * 0.5 },
        uOrthographic: { value: 0 },
        uParallelPointScale: { value: 1 },
      },
      vertexShader: BALLOON_ECHO_VERTEX,
      fragmentShader: BALLOON_ECHO_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    // setPoints deliberately deletes a stale 4D w buffer. The shared echo
    // shader still declares `w`, so give its 3D branch the constant zero Three
    // does not provide for custom attributes (it defaults only color/uv/uv1).
    Object.assign(this.balloonEchoMaterial.defaultAttributeValues, { w: [0] });

    this.pointGeometry = new THREE.BufferGeometry();
    this.pointCloud = new THREE.Points(this.pointGeometry, this.baseMaterial);
    scene.add(this.pointCloud);

    // The balloon echo: SHARES pointGeometry by reference (its
    // header comment) rather than cloning it, so a fresh setPoints upload —
    // regen, morph tick, draw-range change — updates both clouds for free.
    // frustumCulled off: inverted points can land far outside the shared
    // geometry's own bounding sphere. renderOrder -1 draws it before (i.e.
    // behind) the main cloud, which never writes depth for the styles that
    // are themselves depthWrite:false, but DOES for the opaque ones
    // (baseMaterial/discMaterial) — either way the echo, which never writes
    // depth itself, can't occlude what draws after it.
    this.balloonEchoPoints = new THREE.Points(
      this.pointGeometry,
      this.balloonEchoMaterial,
    );
    this.balloonEchoPoints.visible = false;
    this.balloonEchoPoints.frustumCulled = false;
    this.balloonEchoPoints.renderOrder = -1;
    scene.add(this.balloonEchoPoints);

    // One vertex at the object's origin; setReplayCursor moves the OBJECT to
    // the highlighted point. No depth test (a landing inside a dense region
    // must still read), no fog (stays bright at any camera distance), additive
    // so it glows over whatever it lands on. frustumCulled off: a 1-point
    // geometry's bounding sphere has radius 0 and would cull at the edge.
    const cursorGeometry = new THREE.BufferGeometry();
    cursorGeometry.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array(3), 3),
    );
    this.replayCursor = new THREE.Points(
      cursorGeometry,
      new THREE.PointsMaterial({
        size: REPLAY_CURSOR_SIZE,
        map: glowTexture(),
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
        sizeAttenuation: true,
        fog: false,
      }),
    );
    this.replayCursor.visible = false;
    this.replayCursor.frustumCulled = false;
    this.replayCursor.renderOrder = 1;
    scene.add(this.replayCursor);

    // Bloom for the glow style. EffectComposer's default render target is
    // half-float, letting dense, overlapping additive points exceed 1.0 so
    // only true hot-spots bloom. Constructed WITHOUT an explicit target on
    // purpose: handing one over pins the composer's internal pixel ratio to
    // 1, after which the first resize() silently drops the whole glow chain
    // to CSS resolution on hi-DPI displays. Sizing itself from the renderer
    // keeps that bookkeeping right, and setResolutionScale keeps
    // it in step with every adaptive ratio change from then on.
    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(scene, camera));
    this.composer.addPass(
      new UnrealBloomPass(
        new THREE.Vector2(width, height),
        BLOOM.strength,
        BLOOM.radius,
        BLOOM.threshold,
      ),
    );

    const depthTexture = new THREE.DepthTexture(buffer.x, buffer.y);
    depthTexture.type = THREE.UnsignedIntType;
    this.edlTarget = new THREE.WebGLRenderTarget(buffer.x, buffer.y, {
      depthTexture,
      depthBuffer: true,
    });
    this.edlResolution = new THREE.Vector2(buffer.x, buffer.y);
    this.edlMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tColor: { value: null },
        tDepth: { value: null },
        uResolution: { value: this.edlResolution },
        uStrength: { value: EDL.strength },
        uRadius: { value: EDL.radius },
        uCap: { value: EDL.cap },
        uFloor: { value: EDL.floor },
        cameraNear: { value: camera.near },
        cameraFar: { value: camera.far },
      },
      vertexShader: EDL_VERTEX,
      fragmentShader: EDL_FRAGMENT,
    });
    this.edlQuad = new FullScreenQuad(this.edlMaterial);
  }
  /**
   * Re-derive everything sized from the PHYSICAL drawing buffer — the EDL
   * target/resolution and the three shader-point half-height uniforms —
   * after anything that changes that buffer: a viewport resize or an
   * adaptive pixel-ratio change ({@link setResolutionScale}).
   */
  syncBufferDependents(buffer: THREE.Vector2): void {
    this.edlTarget.setSize(buffer.x, buffer.y);
    this.edlResolution.set(buffer.x, buffer.y);
    this.dofMaterial.uniforms.uHalfHeight.value = buffer.y * 0.5;
    this.fourDMaterial.uniforms.uHalfHeight.value = buffer.y * 0.5;
    this.balloonEchoMaterial.uniforms.uHalfHeight.value = buffer.y * 0.5;
  }
}
