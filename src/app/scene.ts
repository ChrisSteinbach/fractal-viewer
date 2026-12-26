import { SurfaceScene } from "./surface-scene";
import { DRAW_SIZE } from "./surface-scene-job";
import { exportImageFrom, type ExportImage } from "./scene-image";
import * as THREE from "three";
import {
  resolveSurfaceLighting,
  type SurfaceDiskLight,
  type SurfaceLighting,
} from "../fractal/surface-lighting";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { shearMatrix } from "../fractal/affine";
import {
  backgroundColorAt,
  backgroundImageUv,
  backgroundMeanColor,
  backgroundRadialScale,
  backgroundShapeCode,
  DEFAULT_BACKGROUND_SHAPE_CENTER,
} from "../fractal/background-shape";
import type { BackgroundShapeSpec } from "../fractal/background-shape";
import { buildBalloonFromBall } from "../fractal/balloon-de";
import type { Balloon } from "../fractal/balloon-de";
import {
  transformColors,
  W_RAMP_BRIGHTNESS_FLOOR,
  W_RAMP_EXPONENT,
  W_RAMP_GRAY,
  W_SIDE_PALETTES,
} from "../fractal/color";
import {
  projectedOrigin4,
  sliceColorRemap,
  SLICE_GHOST_FLOOR,
} from "../fractal/project4";
import { clamp, clone3 } from "../fractal/vec";
import type { Transform, Vec3, Vec4 } from "../fractal/types";
import type { Mat4 } from "../fractal/flame";
import {
  presentationFloorSpec,
  type PresentationFloorSpec,
} from "../fractal/presentation-floor";
import type { SubjectGuideSpec } from "./subject-guides";
export { SURFACE_CAPTURE_PREDICT_CEILING_MS } from "./surface-scene-job";

import type { VoxelMaxHierarchy } from "../fractal/voxel-max-hierarchy";
import { DEFAULT_CAMERA_FOV, type OrbitCamera } from "./orbit";
import { wSupport } from "./rotor4";
import { sliceMiddle } from "./four-d-view";
import {
  BALLOON_ECHO_DIM,
  BALLOON_ECHO_POINT_SIZE,
  balloonEcho,
  BASE_POINT_SIZE,
  BLOOM,
  DISC_POINT_SIZE,
  DOF_APERTURE,
  DOF_MAX_BLUR,
  DOF_POINT_SIZE,
  EDL,
  fogBand,
  FOUR_D_BASE_INTENSITY,
  FOUR_D_SLICE_WIDTH,
  GLOW_BASE_OPACITY,
  GLOW_POINT_SIZE,
  pointsFogColor,
} from "./points-look";
import type { LegDipVeil } from "./leg-dip";
import { contextAntialias } from "./constants";
import {
  predictCaptureMs,
  solidCaptureMsPerPx,
  SurfaceCaptureCostError,
} from "./capture-cost";
import {
  backgroundGradientsEqual,
  DEFAULT_BACKGROUND,
  resolveBackground,
} from "./background";
import type { BackgroundGradient, BackgroundShape } from "./background";
import { rgbToHex } from "../fractal/palette";
import type { RenderStyle, SolidParams } from "./state";
import {
  fourPointsViewports,
  pointsViewportAt,
  type PointsAxisProjection,
  type PointsViewLayout,
  type PointsViewportKind,
  type PointsViewportRect,
} from "./points-view-layout";
import {
  configureVoxelTexture,
  createVoxelMaterial,
  emptyVoxelTexture,
  finiteTilingPresentationRadius,
  installVoxelTiling,
  lightDirection,
  marchStepsForGrid,
  materialVoxelTiling,
  packVoxelBalloonPalette,
  packVoxelBalloonTint,
  packVoxelPresentation,
  setVoxelBalloon,
  solidBalloonCenterIsEmpty,
  updateVoxelMaxHierarchyTexture,
} from "./voxel-material";
import {
  packSurfaceBalloonPalette,
  packSurfaceBalloonTint,
} from "./surface-material";
import type { SurfaceGroundPlaneSpec } from "./surface-material";
import type { SurfaceBall } from "../fractal/surface-de";
import type { SurfaceLight } from "../fractal/surface-exposure";
import { sampleSolidTiledVoxelAlpha } from "../fractal/solid-tiling-density";
import {
  isResolvedLatticeTiling,
  type ResolvedTiling,
} from "../fractal/tiling";
import { unmaskedWebglRenderer } from "./render-backend";
import { type TraceBackgroundImage } from "../fractal/surface-background-layer";
import { flameBackdropWindow } from "./flame-backdrop-generator";
import type {
  FlameBackdropImage,
  FlameBackdropWindow,
} from "./flame-backdrop-generator";

// Authored point/guide colors are already sRGB, so render them verbatim
// instead of running Three.js's sRGB<->linear conversions.
THREE.ColorManagement.enabled = false;

/** Midpoint of a backdrop's two stops — the single color that best stands in
 * for a vertical gradient across the whole frame. Numeric Color constructor
 * on purpose: it never applies color-space conversion.
 *
 * Kept as its own function (rather than inlining {@link backgroundMeanColor}
 * at its two call sites) so THREE.Fog's ONE scalar color has one derivation
 * to read, matching the module's shape wherever else a stop pair collapses
 * to a single value. The shape is the INTEGRATED-AWAY one:
 * `backgroundMeanColor`'s `"linear"` branch is the exact closed form
 * `(top + bottom) / 2`, byte-identical to what this function used to
 * compute inline; its `"radial"` branch is the area-weighted mean
 * over the current shape's own geometry, so the fog picks up a vignette's
 * darker edges rather than staying pinned to the linear midpoint. */
function backdropMidpoint(
  stops: BackgroundGradient,
  shape: BackgroundShapeSpec,
): THREE.Color {
  const [r, g, b] = backgroundMeanColor(stops, shape);
  return new THREE.Color(r, g, b);
}

// The fog color is derived from the ACTIVE backdrop gradient rather than
// authored separately, so fogged points always veil toward what's actually
// behind them and can't drift when the backdrop changes — including the
// live Background control: setBackground recomputes the midpoint on every
// backdrop change.
// The "Watch it build" replay cursor: the bright spark pinned to the
// newest revealed point. Sized well above every per-style point size so the
// current chaos-game landing reads as THE point even over a dense cloud (or
// against a translucent guide-box face).
const REPLAY_CURSOR_SIZE = 0.14;
// Guide-box wireframe/face opacity a box is built with (updateGuides'
// unselected branch) and the "Watch it build" replay's spotlight/hop
// emphasis on top of it (see setGuideHighlight): HIGHLIGHT marks the
// map currently landing points, DIMMED recedes every other map so the
// highlighted one reads clearly.
const GUIDE_LINE_OPACITY = 0.9;
const GUIDE_FACE_OPACITY = 0.15;
// The subject families' own guides (subject-guides.ts's spec): quieter than
// the boxes' 0.9 — the wireframe reads as annotation over the cloud, and
// the sheets as surfaces, not as geometry to orbit into.
const SUBJECT_GUIDE_LINE_OPACITY = 0.55;
const SUBJECT_GUIDE_SHEET_OPACITY = 0.1;
const GUIDE_HIGHLIGHT_LINE_OPACITY = 1.0;
const GUIDE_HIGHLIGHT_FACE_OPACITY = 0.3;
const GUIDE_DIMMED_LINE_OPACITY = 0.25;
const GUIDE_DIMMED_FACE_OPACITY = 0.04;
function color(rgb: Vec3): THREE.Color {
  return new THREE.Color().setRGB(rgb[0], rgb[1], rgb[2]);
}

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

/** Have `repaint` fill a 2D canvas again when the browser hands it back empty.
 * When the browser's graphics process dies, every 2D canvas loses its picture,
 * and with the returning WebGL context three uploads its textures from them. */
function repaintWhenEmptied(
  canvas: HTMLCanvasElement,
  repaint: () => void,
): void {
  canvas.addEventListener("contextrestored", repaint);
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

/**
 * Paint the backdrop gradient across a whole canvas — the one
 * gradient-drawing routine the backdrop texture, the flame capture underlay
 * and the thumbnail underlay share, so no capture path can render
 * a different shape than the live scene. Authored in sRGB and left
 * unconverted to match the rest of the pipeline (ColorManagement is off);
 * canvas gradients/pixels are written in the same space.
 *
 * `shape.kind === "linear"` (the default) takes the LINEAR FAST PATH: the
 * canvas 2D API has a vertical ramp natively, so painting it as one
 * `createLinearGradient` call is cheaper than looping `backgroundColorAt`
 * per pixel and produces the same result for a shape that ignores `u` and
 * is monotonic in `v`. DELIBERATE Y-FLIP: canvas row 0 is the TOP of the
 * frame, i.e. `t = 1` (`addColorStop(0, ...top)` below) — the opposite of
 * every GPU site's `imageUv.y`, where row 0 is `t = 0`. Both are correct
 * for their own coordinate system; this is the one place that has to
 * remember it flips.
 *
 * `"radial"` falls to a per-pixel `backgroundColorAt` loop
 * instead — the canvas 2D API's own `createRadialGradient` has
 * no `smoothstep` easing and no per-axis scale, so it can't express this
 * shape directly. The linear fast path's Y-flip does NOT need reproducing
 * here: a radial `t` depends only on distance from a `v = 0.5`-centered
 * `center`, which is exactly symmetric under `v -> 1 - v`, so the flipped
 * and unflipped canvas conventions evaluate to the identical `t` at every
 * pixel. `width`/`height` are THIS CANVAS's own pixel dimensions — not
 * necessarily the viewport's, since the live backdrop texture is a small
 * proxy stretched to fit (see {@link FractalScene.setBackground}) while a
 * capture/thumbnail underlay paints at its own final size directly; either
 * way `shape.scale` must already be `backgroundRadialScale` of whatever
 * FULL IMAGE this canvas represents, computed by the caller.
 */
function paintBackdropGradient(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  stops: BackgroundGradient,
  shape: BackgroundShapeSpec = { kind: "linear" },
): void {
  if (shape.kind === "linear") {
    const g = ctx.createLinearGradient(0, 0, 0, height);
    g.addColorStop(0, rgbToHex(stops.top));
    g.addColorStop(1, rgbToHex(stops.bottom));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
    return;
  }
  const image = ctx.createImageData(width, height);
  const data = image.data;
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      const [u, v] = backgroundImageUv(px, py, [0, 0], [width, height]);
      const [rf, gf, bf] = backgroundColorAt(u, v, stops, shape);
      const o = (py * width + px) * 4;
      data[o] = Math.round(clamp(rf, 0, 1) * 255);
      data[o + 1] = Math.round(clamp(gf, 0, 1) * 255);
      data[o + 2] = Math.round(clamp(bf, 0, 1) * 255);
      data[o + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
}

/**
 * The backdrop canvas's pixel size — ONE size for every shape,
 * and the "one" is the load-bearing word.
 *
 * The obvious design gives each shape the canvas it wants: linear keeps its
 * shipped 4x256 vertical-ramp trick, radial gets a square. THAT IS A BUG,
 * and a silent one. three.js allocates a CanvasTexture's GPU storage with
 * IMMUTABLE `texStorage2D` (`useTexStorage = texture.isVideoTexture !==
 * true`, WebGLTextures), so the very first upload fixes the texture's
 * dimensions for its lifetime. Resizing the source canvas afterwards
 * repaints the 2D context and sets `needsUpdate`, and the new pixels simply
 * never reach the GPU: the points explorer and the flame composite keep
 * rendering the FIRST shape's backdrop forever, with no error anywhere.
 * MEASURED before the fix: switching Shape to Radial moved the solid
 * tracer's four corner luminances to a single value (a vignette) while the
 * points and flame backdrops kept the vertical ramp's top-dark/bottom-light
 * split unchanged, 14.7/15.0 against 32.9/32.9. A second, independent run
 * caught the same breakage from the other end and named the symptom: every
 * flip to Radial logged `GL_INVALID_VALUE: glCopySubTextureCHROMIUM:
 * Offset overflows texture dimensions`, from exactly the renderers that go
 * through this canvas, and never from the two that read the shape as plain
 * uniforms. THAT ERROR IS THE IMMUTABLE ALLOCATION REFUSING THE NEW SIZE,
 * and it is worth knowing it is NOT adapter-specific: `useTexStorage` is a
 * three.js policy, not a driver behaviour, so this would have shipped
 * broken on every GPU rather than only on the software rasteriser it
 * happened to be caught on.
 *
 * So the canvas is 256x256 always. The cost is a 256 KB canvas instead of a
 * 4 KB one, once; the linear ramp is unchanged where it is sampled, since
 * `createLinearGradient` still runs down the same 256 rows and every column
 * of the result is identical — 4 identical columns and 256 identical
 * columns sample the same under any filtering.
 */
const BACKDROP_CANVAS_PX = 256;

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
// `I(p) = c + R²(p−c)/|p−c|²` (see fractal/balloon-de.ts's module doc for
// the distance-bound math the render mirrors nothing of — this is a plain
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

/**
 * Hard cap on an export's drawing-buffer long side, on top of the
 * device's own `maxTextureSize`: the glow composer chain re-allocates
 * half-float targets at the export size, so an unbounded multiple could
 * transiently demand gigabytes of GPU memory and lose the WebGL context.
 * 8192 px still covers a ~27-inch print at 300 dpi.
 */
const EXPORT_MAX_LONG_SIDE = 8192;

export type { ExportImage } from "./scene-image";

/** One live Points pane resolved for a pointer gesture. The rectangle is in
 * browser-client CSS pixels, matching MouseEvent/Touch coordinates. */
export interface PointsInteractionView {
  kind: PointsViewportKind;
  camera: THREE.Camera;
  rect: Omit<PointsViewportRect, "kind" | "adjustable">;
  adjustable: boolean;
}

/** One compute-export band. `layers` is Surface's retained background
 * sidecar; when present the scene composes it against the capture-frozen live
 * source before bands are assembled. */
export interface SurfaceComputeCaptureBand {
  pixels: Uint8Array;
  layers?: Uint8Array;
  /** A lit band's averaged light, which a camera exposure develops. */
  light?: SurfaceLight;
}

/**
 * Thin wrapper around the Three.js scene graph: a point cloud, a reference grid
 * and axes, and one wireframe "guide" box per transform. This is the main home
 * for Three.js (interactions.ts also uses it for raycasting); everything else
 * works with plain numbers and the pure `fractal/` core.
 *
 * The point cloud can be drawn in several {@link RenderStyle}s — see
 * {@link setRenderStyle} — to compare ways of conveying depth.
 */
export class FractalScene {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;

  /** Fixed positive-axis cameras used only by the optional Points 2×2
   * workspace. Both projection families stay allocated so toggling does not
   * disturb a latched interaction; the existing public camera remains the
   * adjustable perspective pane and is never temporarily re-posed. */
  private readonly perspectiveAxisCameras: Record<
    Exclude<PointsViewportKind, "current">,
    THREE.PerspectiveCamera
  >;
  private readonly parallelAxisCameras: Record<
    Exclude<PointsViewportKind, "current">,
    THREE.OrthographicCamera
  >;
  private pointsAxisProjection: PointsAxisProjection = "perspective";
  private pointsViewLayout: PointsViewLayout = "single";
  private readonly pointsViewGrid: HTMLElement | null;

  private readonly grid: THREE.GridHelper;
  private readonly axes: THREE.AxesHelper;
  private readonly pointGeometry: THREE.BufferGeometry;
  private readonly pointCloud: THREE.Points;
  // The "Watch it build" replay cursor: one bright sprite riding the
  // newest revealed point (see setReplayCursor). Hidden whenever no replay is
  // running.
  private readonly replayCursor: THREE.Points;
  // The balloon echo: a second Points object SHARING
  // pointGeometry by reference (see BALLOON_ECHO_VERTEX's header) — setPoints
  // replacing its attributes updates both clouds for free. Created once,
  // toggled with `.visible` (see syncBalloonEchoVisibility), exactly like
  // replayCursor above. `balloonEchoEnabled`/`balloonEchoRadius` are the raw
  // checkbox/slider state the two public setters record; the derived
  // uEcho* uniforms live on balloonEchoMaterial and are re-derived by
  // syncBalloonEchoUniforms whenever either one — or the cloud's own
  // enclosing ball — changes.
  private readonly balloonEchoPoints: THREE.Points;
  private balloonEchoEnabled = false;
  /** Lazily allocated echo-only palette ramp. The primary cloud never binds
   * this texture and continues to read pointGeometry's `color` attribute.
   * Null is the explicit inherit state and allocates/uploads nothing. */
  private balloonEchoPaletteTexture: THREE.DataTexture | null = null;
  /** Shared selection gate for Points and both Surface engines. */
  private balloonPaletteEnabled = false;
  /** Independent compute upload revision; never aliases surfaceLUTVersion. */
  private balloonPaletteLUTVersion = 0;
  // THE ONE BALLOON SPHERE (fractal/balloon-ball.ts): Surface's own ball for
  // the landed cloud's system, which Points, Flame and Solid all invert
  // through. The upload hands over a source rather than a ball because the
  // build is only worth paying for while an echo can draw: the worker bakes
  // the ball when the request had the echo on, and switching it on later
  // resolves it here, once. A 4D ball is centred on the 4D origin; see
  // balloonSphere for where that sits on screen.
  private balloonBallSource: (() => SurfaceBall | null) | null = null;
  private balloonBall: SurfaceBall | null = null;
  private balloonBallIs4D = false;
  private landedPointTilingKind: "finite" | "lattice" | undefined;
  /** Whether the landed cloud is a sphere-inversion boundary sample. Balloon
   * is refused for that family (`surface-eligibility.ts`'s combination
   * policy), so the echo stays hidden over it while the authored flag keeps
   * the user's intent. */
  private landedSphereInversionCloud = false;
  /** Solid's presentation ball, which its floor drops under: the cloud's
   * bounding sphere in 3D, the origin with the full, slice-independent 4D
   * radius in 4D. The balloon does not read it. */
  private readonly solidPresentationSphere = new THREE.Sphere(
    new THREE.Vector3(),
    0,
  );
  private solidPresentationSphereReady = false;
  /** Where the INSTALLED 4D grid displays the 4D origin. It arrives with the
   * grid, because the grid keeps the pose it was accumulated at while the
   * live rotor moves on. Null for a 3D grid. */
  private solidOrigin4: Vec3 | null = null;
  /** Finite Solid content keeps its certified origin ball across live clip
   * edits and 4D slice/rotor rebuilds, independently of the Points request. */
  private solidTilingOriginRadius: number | null = null;
  /** Latest authored Solid look. Null only before boot's first settings push;
   * cloud uploads re-derive presentation from it without consulting the
   * camera-independent voxel grid. */
  private solidParams: SolidParams | null = null;
  /** Latest trilinear packed-alpha sample at the Solid ball centre. A filled
   * centre makes the inverted isosurface unbounded and refuses the echo. */
  private solidBalloonCenterAlpha = 0;
  private solidThreshold = 0.3;
  // Normalized multiple of the cloud's enclosing-ball radius (see
  // fractal/balloon-de.ts's buildBalloon). Mirrors state.ts's
  // DEFAULT_BALLOON_RADIUS as a plain literal rather than an import — the
  // balloon echo is off by default (this value is inert until
  // setBalloonEchoEnabled(true)), and control-spec.ts's checkbox effect
  // pushes the real slider value the moment it turns on.
  private balloonEchoRadius = 1.6;
  // Depth-fog density multiplier: scales the fog distance unit
  // for this.fog (updateFog), the balloon echo's radial fade
  // (syncBalloonEchoUniforms), and both surface tracers' uFogDensity — see
  // setFogDensity. Mirrors state.ts's DEFAULT_FOG_DENSITY as a plain
  // literal rather than an import, exactly like balloonEchoRadius above;
  // main.ts pushes the real (possibly-restored) value at boot and on
  // every snapshot load regardless, so this default only matters for the
  // instant before that first push.
  private fogDensity = 1;
  // Fog tint: rgb01 color + 0..1 strength shifting what depth
  // fog blends toward, applied AFTER the backdrop-derived midpoint
  // (applyFogColor) and pushed to the three fog-bearing materials — see
  // setFogTint. Mirrors state.ts's defaults as plain literals exactly
  // like fogDensity above; strength 0 is the untinted identity.
  private fogTint: [number, number, number] = [1, 1, 1];
  private fogTintStrength = 0;
  // Balloon tint: rgb01 color + 0..1 strength blended onto the
  // shell's BASE ALBEDO — the explorer echo (BALLOON_ECHO_VERTEX's
  // uEchoTint/uEchoTintStrength) AND both surface tracers
  // (packSurfaceBalloonTint on surfaceMaterial/surfaceMaterial4) — ONE
  // setting across all three, see setBalloonTint. Mirrors state.ts's
  // defaults as plain literals exactly like fogTint above; strength 0 is
  // the untinted identity in every arm and both dimensions.
  private balloonTint: [number, number, number] = [0, 0, 0];
  private balloonTintStrength = 0;
  private guideCubes: THREE.Object3D[] = [];
  // The subject block's own guides (updateSubjectGuides): the wireframe
  // LineSegments plus the sheets' translucent mesh, rebuilt whole per push.
  private subjectGuideObjects: THREE.Object3D[] = [];
  /** Displayed-world aids shared by flat and non-flat Points. Kept out of
   * the cloud scene so bloom, fog and EDL cannot obscure the rig labels. */
  private readonly surfaceLightGuideScene = new THREE.Scene();
  private classicGuide: ReturnType<typeof classicLightGuide> | null = null;
  private readonly surfaceLightGuides: ReturnType<typeof surfaceLightGuide>[] =
    [];
  private surfaceLightGuidesVisible = false;
  /** A clip is being captured from the canvas (main.ts), so no guide draws. */
  private lightGuidesSuppressed = false;
  private surfaceLightGuideKey = "";
  // The shear currently baked into each guide cube's geometry, parallel to
  // guideCubes. Lets setGuideGeometry skip rebuilding the cell unless the shear
  // actually changed (position/rotation/scale ride the Object3D's TRS instead).
  private guideShears: Vec3[] = [];
  // The index setGuideHighlight last spotlighted, or null; compared against
  // on every call so render-on-demand keeps a replay's per-frame repeats
  // free.
  private guideHighlight: number | null = null;

  private renderStyle: RenderStyle = "depthFade";

  // Per-style materials; the active one is swapped onto the single point cloud.
  private readonly baseMaterial: THREE.PointsMaterial; // depthFade + aerial
  private readonly discMaterial: THREE.PointsMaterial; // edl
  private readonly glowMaterial: THREE.PointsMaterial; // glow
  private readonly dofMaterial: THREE.ShaderMaterial; // dof
  private readonly fourDMaterial: THREE.ShaderMaterial; // 4D projection
  private readonly balloonEchoMaterial: THREE.ShaderMaterial; // balloon echo
  // True while the 4D projection owns the point cloud, so setRenderStyle records
  // the requested style without clobbering fourDMaterial (see setFourDActive).
  private fourDActive = false;
  // The projected 4D wireframe scaffold (e.g. the pentatope's ten edges, the
  // rotating-tesseract-style legibility cue) and the state needed to re-pose it:
  // its 4D edge endpoints and the current row-major 4D rotation. Re-posed on the
  // CPU whenever the rotation uniform changes — a handful of vertices, not the
  // half-million-point cloud, so per-frame CPU projection costs nothing.
  private fourDScaffold: THREE.LineSegments | null = null;
  private fourDScaffoldEdges: [Vec4, Vec4][] = [];
  // prettier-ignore
  private fourDRot: number[] = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  // Half-extents of the current 4D cloud's bounds box, the other input (with
  // fourDRot) to the w-color amplitude — see updateWAmp4.
  private fourDHalfExtents: Vec4 = [0, 0, 0, 0];
  /** 4D distance between the tumble pivot and the midpoint of the box
   * {@link fourDHalfExtents} describes: what a ball around the pivot needs on
   * top of the box's own to cover the cloud at every tumble angle. */
  private fourDPivotOffset = 0;

  private readonly fog: THREE.Fog;
  // The scene backdrop: ONE mutable canvas-backed gradient texture,
  // repainted in place by setBackground — every render style shows it, and
  // the flame composite / capture underlays / compute frame spec all read the
  // same `backdrop` stops, so no path can disagree about what's behind the
  // attractor.
  private backdrop: BackgroundGradient = resolveBackground(DEFAULT_BACKGROUND);
  // The backdrop's gradient SHAPE — orthogonal to `backdrop`'s
  // colors, see setBackground. Kept alongside it for the same reason:
  // applyFogColor, resize and every GLSL push need to know the CURRENT
  // shape, not just the current stops.
  private backdropShape: BackgroundShape = "linear";
  /** The generated backdrop is transient render state. Its bytes are an
   * immutable 256x256 snapshot so Surface's host compositor and a capture
   * spanning multiple event turns can keep a stable source by reference. */
  private backdropImage: TraceBackgroundImage | null = null;
  private backdropImageMean: readonly [number, number, number] = [0, 0, 0];
  private backdropImageActive = false;
  /** The delivered flame image as drawn, for the centered projection. What
   * the canvas and {@link backdropImage} hold is this image PLACED for the
   * live projection ({@link placeFlameBackdrop}). */
  private backdropSource: HTMLCanvasElement | null = null;
  /** The image itself, to paint that canvas again if it is lost. */
  private backdropPixels: ImageData | null = null;
  /** The window {@link backdropCanvas} currently shows of the source. */
  private backdropWindow: FlameBackdropWindow | null = null;
  /** Recent placements of the current source. A capture lifts the panel
   * inset and puts it back; returning the SAME image object is what keeps
   * the Surface compositor from reading that round trip as an edit. */
  private readonly backdropPlacements = new Map<
    string,
    TraceBackgroundImage & { readonly rgba: Uint8ClampedArray<ArrayBuffer> }
  >();
  private backdropRevision = 0;
  private readonly backdropCanvas: HTMLCanvasElement;
  private readonly backdropCtx: CanvasRenderingContext2D | null;
  private readonly backdropTexture: THREE.CanvasTexture;
  // The flame mode's underlay quad — renderFlame draws it first, then the
  // screen-blended flame quad on top (see renderFlame's doc).
  private readonly backdropQuad: FullScreenQuad;
  // The timeline dip's veil (leg-dip.ts): while a leg that cannot morph
  // plays, every canvas paint ends by laying the backdrop, with the
  // departure's held frame mixed over it, across the whole canvas. Null
  // while no dip runs. The quads share the backdrop texture and the held
  // frame; both blend, so one draw path serves the opaque and the
  // translucent phases.
  private veil: LegDipVeil | null = null;
  private veilStill: THREE.FramebufferTexture | null = null;
  private readonly veilBackdropQuad: FullScreenQuad;
  private readonly veilStillQuad: FullScreenQuad;
  /** A paint laid the veil since the last {@link finishVeilFrame}. */
  private veilPainted = false;

  // Glow uses bloom post-processing; EDL renders to a depth target then shades.
  private readonly composer: EffectComposer;
  private readonly edlTarget: THREE.WebGLRenderTarget;
  private readonly edlMaterial: THREE.ShaderMaterial;
  private readonly edlResolution: THREE.Vector2;
  private readonly edlQuad: FullScreenQuad;

  // The flame render: a plain 2D canvas holds the tone-mapped RGBA
  // image (see `setFlameImage`) and doubles as both the CanvasTexture source
  // for on-screen display AND the Save-PNG export source (`captureFlameFrame`).
  // The 2D canvas retains true per-pixel alpha (transparent where the histogram
  // was never hit); captureFlameFrame composites it over the background color.
  private readonly flameCanvas: HTMLCanvasElement;
  /** The canvas, which Glass shares, came back empty and needs its picture once
   * more. A copy kept for that would cost as much memory as the largest export. */
  onFlameImageLost: (() => void) | null = null;
  private readonly flameCtx: CanvasRenderingContext2D;
  private flameTexture: THREE.CanvasTexture;
  private readonly flameMaterial: THREE.MeshBasicMaterial;
  private readonly flameQuad: FullScreenQuad;

  // The solid render: the chaos game's density volume raymarched on
  // the GPU with lighting/shadows/AO (see voxel-material.ts). The volume is
  // world-space and camera-independent, so — unlike the flame's frozen view —
  // renderSolid reads the LIVE camera every frame and the user keeps orbiting.
  private voxelTexture: THREE.Data3DTexture;
  // GPU-side half of the exact progressive snapshot that produced
  // `voxelTexture`. Null is an explicit unaccelerated fallback and,
  // importantly, clears the preceding grid's hierarchy rather than pairing
  // stale bounds with a newer density texture.
  private voxelMaxHierarchyTexture: THREE.Data3DTexture | null = null;
  private readonly voxelMaterial: THREE.ShaderMaterial;
  private readonly voxelQuad: FullScreenQuad;
  /**
   * Measured per-pixel cost (ms) of the last COMPLETED
   * {@link captureSolidFrame} — the solid twin of
   * {@link surfaceFullPxCostMs}, and the only evidence
   * {@link predictSolidCaptureMs} answers from. Null until an export has
   * run, and again the moment anything below makes the last one a lie.
   *
   * SIMPLER than the surface twin, not merely analogous, and a reader
   * should not go looking for the missing subtraction: a solid capture is
   * ONE synchronous raymarch, so its wall IS its cost — no batch
   * attribution over strips, no `SURFACE_STRIP_SYNC_TAX_MS` to take back
   * out, and nothing partial to discard, because the draw either happened
   * whole or the export produced no image at all. The wall covers the
   * WHOLE export — buffer resize, march, readback, PNG encode — which is
   * exactly the duration the export modal is deciding about.
   *
   * STALE WHEN THE MARCH'S OWN WORK CHANGES, which is two things and not
   * the solid render's whole settings surface:
   *  - {@link setVoxelGrid}: the grid's resolution sets `uMarchSteps`
   *    (the stride count deliberately scales with it) and its density
   *    field decides where each ray breaks out of that loop. A new volume
   *    is a new cost, in both factors at once.
   *  - {@link setSolidParams}: `uThreshold` IS the break condition of the
   *    primary march and the shadow march both — raise it and every ray
   *    travels further before anything stops it. Ambient and the light
   *    direction ride the same setter while changing no loop count;
   *    splitting them out would only buy a stale reading the right to
   *    survive an edit nobody makes on its own.
   *  - {@link setBalloonEchoEnabled}/{@link setBalloonEchoRadius}: the Solid
   *    balloon replaces the box interval with the ten-radius horizon and
   *    preserves the voxel stride by increasing the loop count. A toggle or
   *    radius therefore invalidates the old price without rebuilding a grid.
   * SURVIVES A POSE CHANGE, and that is the load-bearing decision here
   * rather than an omission. The pose genuinely re-prices a solid ray —
   * the span runs from "off screen, every ray a miss" to "filling the
   * frame, every ray running the full loop" — so clearing on
   * {@link applyCamera} is defensible on accuracy grounds, and was the
   * first thing tried. It is wrong anyway, for two reasons.
   *
   * First, it is accuracy this decision cannot spend. The reading feeds
   * ONE coarse question — is this export longer than the modal's grace
   * period — and the measured span between a 320x240 scale-2 export and a
   * 1920x1080 one is 3ms against 4482ms, about 1500x. A pose that
   * re-prices a ray by 2x or 5x still lands the same side of that
   * threshold nearly always.
   *
   * Second, clearing costs the very case this field exists for. Open a
   * scene, ORBIT to frame the shot, Save PNG — the ordinary sequence —
   * would then arrive with no evidence every single time, fall back to the
   * `scale > 1` heuristic, and flash the modal on a 274ms export exactly
   * as before.
   * The win would narrow to "two exports from a pixel-identical pose",
   * which is not how anyone uses it.
   *
   * The precedent agrees. The surface path keeps BOTH kinds and
   * distinguishes them by role: `surfacePreviewPxCostMs` is a PRIOR that
   * deliberately SURVIVES pose moves, while the strip evidence CHAIN
   * deliberately dies on them, because a superseded job means the pose
   * moved on. This field is a prior — there is no chain behind it — so it
   * survives.
   *
   * And the risk is far smaller than it looks, which is what turns this
   * from a gamble into the plainly right answer: AN UNDER-PREDICTION
   * CANNOT LOSE THE MODAL. `predictedMs` decides one thing — whether to
   * SKIP the grace period — and a value below the threshold, null
   * included, still arms `export-progress.ts`'s grace timer, which still
   * shows the modal {@link EXPORT_MODAL_GRACE_MS} in. So a pose change
   * into much heavier geometry costs exactly one grace period of extra
   * silence on an export that then discloses itself normally, and
   * self-corrects at the next capture. OVER-prediction is the direction
   * with teeth — a modal flashed over a 274ms export — and an absent
   * reading falling back to `scale > 1` produces it every time. The two
   * errors are not symmetric, so the field should survive everything it
   * plausibly can.
   *
   * MEASURED, on the sequence the argument is about — export, ORBIT,
   * export — at a 600x400 viewport sized so the export straddles the
   * grace period but stays under the skip threshold, which makes the
   * modal's show OFFSET the readout (~0ms = the scale heuristic answered,
   * several hundred = a measured prediction let the grace period run):
   *
   *                          this build      pose-clearing build
   *   first export here      +4ms            +3ms   (no evidence yet)
   *   same pose again        +679ms          +596ms (evidence)
   *   AFTER ORBITING         +645ms          +1ms   <- the whole point
   *   same new pose again    +678ms          +618ms
   *
   * At the reported 320x240 the same result reads as modal vs no modal:
   * the first export flashes at 273ms (the recorded 274ms, reproduced) and
   * every export after it is silent, ORBIT INCLUDED.
   *
   * {@link resize} survives for the same reason and a stronger one, which
   * is measured rather than argued: at one fixed pose the per-pixel cost
   * came out 7.5e-4 at 640x480 (4:3) and 7.2e-4 at 3840x2160 (16:9) — a
   * 27x change in pixel count and a change of aspect moving ms/px by ~4%.
   * The field is per-PIXEL, so the count is already the prediction's own
   * multiplier, and clearing here was discarding a predictor that
   * transfers across viewports almost exactly in order to dodge a 4%
   * error.
   *
   * Deliberately NOT cleared either by the adaptive resolution scale or the
   * panel inset — a capture overrides both ({@link withPixelRatio},
   * {@link withCenteredProjection}), so neither can reach it — nor by
   * fog, backdrop or lighting colour, which are per-pixel arithmetic at a
   * fixed instruction count. And deliberately not FED by
   * {@link captureThumbnail}'s solid arm: that marches at the live ratio
   * and spends most of its wall in the downscale and the JPEG encode, so
   * its ms/px is a different quantity wearing the same units.
   */
  private solidCapturePxCostMs: number | null = null;
  /** The scene-palette tie's pushed albedo for each presentation floor —
   * `resolveFloorPaletteAlbedo`'s value (null = untied neutral), gated by
   * each mode's own authored `floorPaletteTie` intent. Session state
   * derived from the document's own backdrop/palette fields, never
   * persisted; read at {@link applySolidPresentation}'s and
   * {@link surfaceGroundPlaneSpec}'s spec builds, so every consumer
   * (uGroundAlbedo, the WGSL `params.groundAlbedo`, the force-frame key's
   * albedo field) moves through the spec's one albedo. */
  private solidFloorPaletteAlbedo: Vec3 | null = null;

  /** Live viewport size, kept for {@link syncProjection}. */
  private viewportWidth: number;
  private viewportHeight: number;

  /**
   * Horizontal strip (CSS px) on the right edge covered by the control-panel
   * overlay. While non-zero, {@link syncProjection} designs the
   * projection for the UNCOVERED region — the camera's `aspect` (which the
   * fit math in orbit.ts/camera-tween.ts reads) describes that visible
   * region, and a `setViewOffset` extension keeps rendering the full canvas
   * so the strip under the panel still shows scene rather than a void. World
   * center then projects to the visible region's center, and every auto-fit
   * frames the attractor clear of the panel.
   */
  private rightInsetPx = 0;

  /**
   * Whether anything visible changed since the last render. Set by
   * every mutating method — the per-frame setters (applyCamera, setRot4,
   * setGlowExposure, setDrawCount, setReplayCursor) compare first, so a frame
   * where nothing moved marks nothing — and cleared by the render methods.
   * main.ts's animate loop skips rendering while this is false, dropping GPU
   * work to zero for a static scene.
   */
  private renderNeeded = true;

  /**
   * Last camera pose {@link applyCamera} applied (position then target), for
   * its no-change fast path. `null` until the first apply ever runs.
   */
  private lastCameraPose:
    | [number, number, number, number, number, number, number, number, number]
    | null = null;

  /**
   * Adaptive-resolution scale multiplied into the base pixel ratio:
   * 1 = native (capped) resolution, lower = fewer pixels for slow hardware.
   * Driven by main.ts's resolution governor via {@link setResolutionScale};
   * exports and the flame render target deliberately ignore it (see
   * {@link withFullResolution} / {@link flameRenderSize}).
   */
  private resolutionScale = 1;

  private readonly surface: SurfaceScene;
  constructor(container: HTMLElement) {
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    this.viewportWidth = width;
    this.viewportHeight = height;
    this.pointsViewGrid = container.querySelector("#pointsViewGrid");

    this.scene = new THREE.Scene();
    // A camera-independent vertical gradient as the scene backdrop, so the
    // cloud floats in a sense of depth instead of a flat fill. One texture,
    // repainted in place when the Background control moves.
    this.backdropCanvas = document.createElement("canvas");
    this.backdropCanvas.width = BACKDROP_CANVAS_PX;
    this.backdropCanvas.height = BACKDROP_CANVAS_PX;
    this.backdropCtx = this.backdropCanvas.getContext("2d");
    if (this.backdropCtx) {
      paintBackdropGradient(
        this.backdropCtx,
        BACKDROP_CANVAS_PX,
        BACKDROP_CANVAS_PX,
        this.backdrop,
      );
    }
    this.backdropTexture = new THREE.CanvasTexture(this.backdropCanvas);
    repaintWhenEmptied(this.backdropCanvas, () => this.repaintBackdrop());
    this.scene.background = this.backdropTexture;
    this.backdropQuad = new FullScreenQuad(
      new THREE.MeshBasicMaterial({
        map: this.backdropTexture,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.veilBackdropQuad = new FullScreenQuad(
      new THREE.MeshBasicMaterial({
        map: this.backdropTexture,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.veilStillQuad = new FullScreenQuad(
      new THREE.MeshBasicMaterial({
        transparent: true,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.fog = new THREE.Fog(
      backdropMidpoint(this.backdrop, { kind: "linear" }),
      1,
      10,
    );
    this.scene.fog = this.fog;

    this.camera = new THREE.PerspectiveCamera(
      DEFAULT_CAMERA_FOV,
      width / height,
      0.1,
      1000,
    );
    this.camera.position.set(5, 4, 5);
    this.camera.lookAt(0, 0, 0);
    this.perspectiveAxisCameras = {
      x: new THREE.PerspectiveCamera(DEFAULT_CAMERA_FOV, 1, 0.1, 1000),
      y: new THREE.PerspectiveCamera(DEFAULT_CAMERA_FOV, 1, 0.1, 1000),
      z: new THREE.PerspectiveCamera(DEFAULT_CAMERA_FOV, 1, 0.1, 1000),
    };
    this.parallelAxisCameras = {
      x: new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000),
      y: new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000),
      z: new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000),
    };
    // Looking down +Y needs an up vector that is not parallel to the view
    // direction. The sign makes the fixed Y pane read as a conventional top
    // view, with -Z toward the top of the screen.
    this.perspectiveAxisCameras.y.up.set(0, 0, -1);
    this.parallelAxisCameras.y.up.set(0, 0, -1);

    // MSAA is a context-creation-time choice: on at low DPR where
    // aliasing shows, off at DPR >= 2 where the buffer already oversamples
    // and the samples would quadruple fill/memory. `?msaa=0|1` overrides for
    // on-device profiling.
    this.renderer = new THREE.WebGLRenderer({
      antialias: contextAntialias(
        window.devicePixelRatio,
        new URLSearchParams(window.location.search).get("msaa"),
      ),
    });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(this.basePixelRatio());
    // Colors are authored as verbatim sRGB (ColorManagement is off), so the
    // output must pass through unconverted. Without this the post-processing
    // (glow) path re-applies an sRGB encode and lifts the blacks to grey.
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    container.appendChild(this.renderer.domElement);
    // The canvas is a focus target: interactions.ts binds the
    // camera keys to it, and element-scoped keydown is what keeps arrows/
    // Space from ever shadowing the panel's own controls. The accessible
    // identity lives HERE, on the widget — index.html's container div
    // carries no role since this feature (its old role="img"
    // would prune this focusable canvas from the accessibility tree) — and
    // the label doubles as the discoverability channel: a screen reader
    // teaches the keys on focus. role="application" is what makes those
    // keys REACHABLE for that audience at all (wave-5 review finding):
    // without a widget role, NVDA/JAWS stay in browse mode on focus and
    // the virtual cursor swallows the very arrows the label teaches. The
    // role is scoped to the leaf canvas — it contains no other content to
    // trap a browse-mode user inside. Sighted keyboard users get the focus
    // ring style.css draws on :focus-visible.
    this.renderer.domElement.tabIndex = 0;
    this.renderer.domElement.setAttribute("role", "application");
    this.syncPointsCanvasLabel();
    // A restored WebGL context comes back with an undefined drawing buffer;
    // make sure the render-on-demand gate repaints it even if the
    // scene is otherwise static.
    this.renderer.domElement.addEventListener("webglcontextrestored", () => {
      this.invalidate();
    });
    const buffer = this.renderer.getDrawingBufferSize(new THREE.Vector2());

    // A quiet ground reference, not a focal point: dim lines, held translucent
    // so the vignette can dissolve the grid's hard square edge into the backdrop.
    this.grid = new THREE.GridHelper(6, 12, 0x3a3a5c, 0x24243c);
    disableFog(this.grid.material);
    fadeLines(this.grid.material, 0.5);
    this.scene.add(this.grid);

    // A subtle orientation hint rather than RGB laser beams: short and faint.
    this.axes = new THREE.AxesHelper(1.4);
    disableFog(this.axes.material);
    fadeLines(this.axes.material, 0.32);
    this.scene.add(this.axes);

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
    this.scene.add(this.pointCloud);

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
    this.scene.add(this.balloonEchoPoints);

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
    this.scene.add(this.replayCursor);

    // Bloom for the glow style. EffectComposer's default render target is
    // half-float, letting dense, overlapping additive points exceed 1.0 so
    // only true hot-spots bloom. Constructed WITHOUT an explicit target on
    // purpose: handing one over pins the composer's internal pixel ratio to
    // 1, after which the first resize() silently drops the whole glow chain
    // to CSS resolution on hi-DPI displays. Sizing itself from the renderer
    // keeps that bookkeeping right, and setResolutionScale keeps
    // it in step with every adaptive ratio change from then on.
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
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
        cameraNear: { value: this.camera.near },
        cameraFar: { value: this.camera.far },
      },
      vertexShader: EDL_VERTEX,
      fragmentShader: EDL_FRAGMENT,
    });
    this.edlQuad = new FullScreenQuad(this.edlMaterial);

    // 1x1 until the first setFlameImage call sizes it to the actual render.
    this.flameCanvas = document.createElement("canvas");
    this.flameCanvas.width = 1;
    this.flameCanvas.height = 1;
    const flameCtx = this.flameCanvas.getContext("2d");
    if (!flameCtx) {
      throw new Error("2D canvas context unavailable for the flame renderer.");
    }
    this.flameCtx = flameCtx;
    repaintWhenEmptied(this.flameCanvas, () => this.onFlameImageLost?.());
    this.flameTexture = flameCanvasTexture(this.flameCanvas);
    this.flameMaterial = new THREE.MeshBasicMaterial({
      map: this.flameTexture,
      depthTest: false,
      depthWrite: false,
      // SCREEN-composite the flame over the backdrop quad renderFlame draws
      // first: out = flame + bg·(1 − flame), per channel. Over a black
      // backdrop this reduces to the flame bytes exactly (the look before the
      // backdrop was persisted), zero-hit pixels show pure backdrop, and
      // near-zero densities fade smoothly into it — no coverage/alpha needed,
      // which matters because tonemapFlame writes binary alpha (255 wherever
      // any density landed). The same composite is exactly expressible in the
      // 2D-canvas capture paths (globalCompositeOperation "screen" — see
      // captureFlameFrame/thumbnailFrom), so captures match the live view
      // byte for byte.
      transparent: true,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcColorFactor,
    });
    this.flameQuad = new FullScreenQuad(this.flameMaterial);

    // 1x1x1 transparent placeholder until the first setVoxelGrid call.
    this.voxelTexture = emptyVoxelTexture();
    this.voxelMaterial = createVoxelMaterial(
      this.voxelTexture,
      this.backdropTexture,
    );
    this.voxelQuad = new FullScreenQuad(this.voxelMaterial);

    this.surface = FractalScene.createSurface(this);
  }

  get canvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  /**
   * Whether the next animation frame must actually render — true
   * whenever something visible changed since the last render. main.ts's
   * animate loop is the consumer; the render methods clear it.
   */
  get needsRender(): boolean {
    return this.renderNeeded;
  }

  /**
   * Force the next animation frame to repaint even if none of the per-frame
   * setters detect a change. The public form of the internal dirty
   * flag, for the callers whose visible change is NOT expressed through one of
   * this scene's own mutators: returning to the live explorer from a
   * flame/solid render — all three modes paint the one canvas, so
   * the point cloud must repaint over the lingering render image, which with
   * auto-orbit off no camera motion would otherwise trigger — and a restored
   * WebGL context (below).
   */
  invalidate(): void {
    this.renderNeeded = true;
  }

  /** Upload a freshly generated point cloud (interleaved xyz + rgb buffers). */
  setPoints(
    positions: Float32Array,
    colors: Float32Array,
    tilingOriginRadius?: number,
    tilingKind?: "finite" | "lattice",
    balloonSource: (() => SurfaceBall | null) | null = null,
  ): void {
    this.renderNeeded = true;
    this.landedPointTilingKind = tilingKind;
    this.pointGeometry.setAttribute(
      "position",
      new THREE.BufferAttribute(positions, 3),
    );
    this.pointGeometry.setAttribute(
      "color",
      new THREE.BufferAttribute(colors, 3),
    );
    // Drop any 4D `w` attribute left over from the projection view, so a stale
    // (possibly shorter) w buffer never lingers on the 3D cloud.
    this.pointGeometry.deleteAttribute("w");
    // A fresh cloud always shows whole: clear any "Watch it build" prefix
    // limit a replay left on the shared geometry. main.ts cancels
    // the replay on arrival too — this keeps the upload self-consistent even
    // if a future caller forgets.
    this.setDrawCount(null);
    this.setReplayCursor(null);
    if (positions.length === 0) {
      // A legal tiled request may deterministically produce no accepted
      // images. Install that empty geometry as-is: Three's empty-position
      // warning is not an error condition here, and no stale source ball may
      // keep Balloon/Solid presentation alive over the vanished cloud.
      this.pointGeometry.boundingSphere = new THREE.Sphere(
        new THREE.Vector3(),
        0,
      );
    } else {
      this.pointGeometry.computeBoundingSphere();
    }
    const sphere = this.pointGeometry.boundingSphere;
    if (positions.length > 0 && sphere) {
      this.solidPresentationSphere.copy(sphere);
      if (tilingKind === "finite" && tilingOriginRadius !== undefined) {
        this.solidPresentationSphere.center.set(0, 0, 0);
        this.solidPresentationSphere.radius = tilingOriginRadius;
      }
      this.solidPresentationSphereReady = true;
    } else {
      this.solidPresentationSphereReady = false;
    }
    this.balloonBallSource = positions.length > 0 ? balloonSource : null;
    this.balloonBall = null;
    this.balloonBallIs4D = false;
    this.applySolidPresentation();
    // This ball belongs to a new cloud while the voxel texture still belongs
    // to the previous Solid session. Treat eligibility as unknown/safe until
    // setVoxelGrid samples the first matching progressive grid; carrying the
    // previous cloud's refusal into this session would disable unrelated art.
    this.solidBalloonCenterAlpha = 0;
    // The balloon echo's uEcho* uniforms are all derived from the balloon
    // sphere, which just moved. Off, this is a no-op: enabling re-derives
    // them before the echo becomes visible.
    this.syncBalloonEchoUniforms();
    this.syncSolidBalloonUniforms();
    this.syncBalloonEchoVisibility();
  }

  /**
   * Upload a freshly generated 4D cloud: the projected-to-3D
   * `xyz` positions plus the separate `w` coordinate the shader colors by, and
   * the 4D `pivot` the shader rotates about and the bounds box
   * (`halfExtents` around `boxCenter`) its signed-w signal is measured in.
   * `radius` is the exact rotation-invariant ball around `boxCenter` the
   * frustum-culling sphere is built from, while `originRadius` is Solid's
   * exact full-cloud origin-relative ball. Any
   * `color` attribute is dropped: it belonged to the previous cloud (possibly
   * a different length),
   * and main.ts re-points the color source — re-baking the attribute when the
   * current 4D color mode needs one — via {@link setFourDColorSource} right
   * after every upload.
   */
  setPoints4(
    positions: Float32Array,
    w: Float32Array,
    pivot: Vec4,
    radius: number,
    originRadius: number,
    halfExtents: Vec4,
    boxCenter: Vec4,
    tilingOriginRadius?: number,
    tilingKind?: "finite" | "lattice",
    balloonSource: (() => SurfaceBall | null) | null = null,
  ): void {
    this.renderNeeded = true;
    this.landedPointTilingKind = tilingKind;
    this.pointGeometry.setAttribute(
      "position",
      new THREE.BufferAttribute(positions, 3),
    );
    this.pointGeometry.setAttribute("w", new THREE.BufferAttribute(w, 1));
    this.pointGeometry.deleteAttribute("color");
    // Same replay-reset as setPoints: a fresh upload shows whole.
    this.setDrawCount(null);
    this.setReplayCursor(null);

    const u = this.fourDMaterial.uniforms;
    (u.uCenter4.value as THREE.Vector4).set(
      pivot[0],
      pivot[1],
      pivot[2],
      pivot[3],
    );
    (u.uBoxCenter4.value as THREE.Vector4).set(
      boxCenter[0],
      boxCenter[1],
      boxCenter[2],
      boxCenter[3],
    );
    this.fourDPivotOffset = Math.hypot(
      pivot[0] - boxCenter[0],
      pivot[1] - boxCenter[1],
      pivot[2] - boxCenter[2],
      pivot[3] - boxCenter[3],
    );
    this.fourDHalfExtents = halfExtents;
    this.updateWAmp4();

    // Set the bounding sphere MANUALLY rather than computeBoundingSphere(): the
    // raw xyz attribute only bounds the un-rotated projection and underestimates
    // where the shader moves points as the cloud tumbles. But a 4D ball around
    // the pivot is rotation-invariant, and its orthographic projection always
    // sits inside the SAME xyz sphere, so a sphere there bounds the projection
    // at EVERY tumble angle — frustum culling stays correct throughout. The
    // ball reaches every point once `radius`, measured from the box's midpoint,
    // is widened by how far the pivot sits from it. (1.001 is a hair of slack
    // against Float32 round.)
    this.pointGeometry.boundingSphere = new THREE.Sphere(
      new THREE.Vector3(pivot[0], pivot[1], pivot[2]),
      (radius + this.fourDPivotOffset) * 1.001,
    );

    this.balloonBallSource = positions.length > 0 ? balloonSource : null;
    this.balloonBall = null;
    this.balloonBallIs4D = true;
    // Solid's floor ball is the origin plus the full 4D radius, never the
    // slice-aware voxel AABB: `originRadius` is the exact full-cloud maximum
    // |p4| from chaos-game-4d.ts's existing radius pass and is invariant
    // under the frozen rotor/slice snapshot.
    this.solidPresentationSphere.center.set(0, 0, 0);
    this.solidPresentationSphere.radius =
      tilingKind === "finite" && tilingOriginRadius !== undefined
        ? tilingOriginRadius
        : originRadius;
    this.solidPresentationSphereReady = positions.length > 0;
    this.applySolidPresentation();
    this.solidBalloonCenterAlpha = 0;
    this.syncBalloonEchoUniforms();
    this.syncSolidBalloonUniforms();
    this.syncBalloonEchoVisibility();

    // The scaffold turns about the same pivot, which a fresh generation may
    // have moved — re-pose it.
    this.updateFourDScaffoldPositions();
  }

  /**
   * Replace only the per-point colors, leaving positions (and the bounding
   * sphere) untouched. Lets a color-mode switch recolor the existing cloud
   * without re-running the chaos game.
   */
  setColors(colors: Float32Array): void {
    this.renderNeeded = true;
    this.pointGeometry.setAttribute(
      "color",
      new THREE.BufferAttribute(colors, 3),
    );
  }

  /**
   * Draw only the first `count` points of the cloud — the "Watch it build"
   * replay. The buffers arrive in chaos-game generation order (one
   * point per orbit step, for the 3D and 4D paths alike), so the growing
   * prefix IS a faithful replay of how the attractor was drawn. `null`
   * restores the full cloud. Positions, colors, and the bounding sphere are
   * untouched: the full-cloud sphere is a superset of every prefix, so
   * frustum culling stays correct throughout.
   */
  setDrawCount(count: number | null): void {
    // Per-frame caller (the replay's done-linger repeats `null`): skip the
    // dirty mark when the range is already what's asked for.
    const target = count ?? Infinity;
    if (this.pointGeometry.drawRange.count === target) return;
    this.pointGeometry.setDrawRange(0, target);
    this.renderNeeded = true;
  }

  /**
   * Pin the replay cursor — a bright, depth-test-free spark — onto the cloud
   * point at `index`, or hide it with `null`. In the 4D projection the stored
   * xyz is the UN-rotated projection, so the cursor applies the same
   * rotate-about-center the vertex shader does (the CPU twin in
   * {@link updateFourDScaffoldPositions}); called once per frame during a
   * replay, it rides the tumble exactly like the points themselves.
   */
  setReplayCursor(index: number | null): void {
    const position = this.pointGeometry.getAttribute("position") as
      THREE.BufferAttribute | undefined;
    if (index === null || !position || index < 0 || index >= position.count) {
      if (this.replayCursor.visible) {
        this.replayCursor.visible = false;
        this.renderNeeded = true;
      }
      return;
    }
    let x = position.getX(index);
    let y = position.getY(index);
    let z = position.getZ(index);
    if (this.fourDActive) {
      const wAttr = this.pointGeometry.getAttribute("w") as
        THREE.BufferAttribute | undefined;
      const w = wAttr ? wAttr.getX(index) : 0;
      const m = this.fourDRot;
      const c = this.fourDMaterial.uniforms.uCenter4.value as THREE.Vector4;
      const dx = x - c.x;
      const dy = y - c.y;
      const dz = z - c.z;
      const dw = w - c.w;
      x = m[0] * dx + m[1] * dy + m[2] * dz + m[3] * dw + c.x;
      y = m[4] * dx + m[5] * dy + m[6] * dz + m[7] * dw + c.y;
      z = m[8] * dx + m[9] * dy + m[10] * dz + m[11] * dw + c.z;
    }
    // Per-frame caller: an idle replay (paused phase) re-pins the same spot —
    // don't mark the frame dirty for it.
    if (
      this.replayCursor.visible &&
      this.replayCursor.position.x === x &&
      this.replayCursor.position.y === y &&
      this.replayCursor.position.z === z
    ) {
      return;
    }
    this.replayCursor.position.set(x, y, z);
    this.replayCursor.visible = true;
    this.renderNeeded = true;
  }

  /**
   * Point the 4D shader's color at its source: either a diverging
   * side-color pair (the "w depth" modes — pure shader work on the signed
   * rotated w; see `color.ts`'s `W_SIDE_PALETTES`) or a baked per-point
   * attribute (`buildColors4`'s rotation-invariant transform / 4D-radius
   * modes). The gray-notch magnitude modulation applies either way — see
   * FOUR_D_VERTEX. Passing sides drops any baked attribute so a stale buffer
   * from a previous mode never lingers; the shader's `color` attribute then
   * falls back to ShaderMaterial's default (white), which `uUseAttrColor = 0`
   * multiplies out entirely.
   */
  setFourDColorSource(
    source: { sides: { neg: Vec3; pos: Vec3 } } | { colors: Float32Array },
  ): void {
    this.renderNeeded = true;
    const u = this.fourDMaterial.uniforms;
    if ("sides" in source) {
      (u.uSideNeg.value as THREE.Vector3).set(...source.sides.neg);
      (u.uSidePos.value as THREE.Vector3).set(...source.sides.pos);
      u.uUseAttrColor.value = 0;
      this.pointGeometry.deleteAttribute("color");
    } else {
      this.pointGeometry.setAttribute(
        "color",
        new THREE.BufferAttribute(source.colors, 3),
      );
      u.uUseAttrColor.value = 1;
    }
  }

  /** Rebuild the wireframe guide boxes from the current transform list. */
  updateGuides(
    transforms: Transform[],
    selected: number | null,
    showGuides: boolean,
  ): void {
    this.renderNeeded = true;
    // A rebuild disposes the cubes and constructs fresh ones at default
    // opacity: the stored index must not go on claiming a
    // highlight is showing once the boxes it pointed at are gone.
    this.guideHighlight = null;
    for (const cube of this.guideCubes) {
      this.scene.remove(cube);
      disposeTree(cube);
    }

    const palette = transformColors(
      transforms.length,
      transforms.map((t) => t.colorIndex),
    );
    this.guideShears = transforms.map((t) => clone3(t.shear ?? NO_SHEAR));
    this.guideCubes = transforms.map((t, i) => {
      const selectedHere = selected === i;
      const tint = selectedHere ? new THREE.Color(0xffffff) : color(palette[i]);

      // The box is the unit cell's affine image. Position/rotation/scale ride
      // the Object3D's TRS (so interactions.ts can drag them); shear, which a
      // TRS can't express, is baked into the geometry as a parallelepiped.
      const { edges, faces } = guideCellGeometry(t.shear);
      const cube = new THREE.LineSegments(
        edges,
        new THREE.LineBasicMaterial({
          color: tint,
          transparent: true,
          opacity: selectedHere ? 1.0 : GUIDE_LINE_OPACITY,
          fog: false,
        }),
      );
      cube.position.set(t.position[0], t.position[1], t.position[2]);
      cube.rotation.set(t.rotation[0], t.rotation[1], t.rotation[2]);
      cube.scale.set(t.scale[0], t.scale[1], t.scale[2]);
      cube.visible = showGuides;

      cube.add(
        new THREE.Mesh(
          faces,
          new THREE.MeshBasicMaterial({
            color: tint,
            transparent: true,
            opacity: selectedHere ? 0.25 : GUIDE_FACE_OPACITY,
            side: THREE.DoubleSide,
            fog: false,
          }),
        ),
      );

      this.scene.add(cube);
      return cube;
    });
  }

  /** Toggle visibility of the grid, axes, and guide boxes together. */
  setGuidesVisible(showGuides: boolean): void {
    this.renderNeeded = true;
    this.grid.visible = showGuides;
    this.axes.visible = showGuides;
    for (const cube of this.guideCubes) {
      cube.visible = showGuides;
    }
    if (this.fourDScaffold) this.fourDScaffold.visible = showGuides;
    for (const object of this.subjectGuideObjects) {
      object.visible = showGuides;
    }
  }

  /**
   * The subject block's OWN guides — `subject-guides.ts`'s spec drawn as
   * one vertex-colored LineSegments (the fold faces' great-circle
   * wireframes and the sheets' border loops) plus one translucent sheet
   * mesh (the walls and the divide). The transform boxes' role one subject
   * over: display-only (the boxes' drag/hit-test do not transfer to
   * spheres, and the J sphere's numbers are the J rows' sliders'), rebuilt
   * whole on every push like `updateGuides` rebuilds the boxes. `spec`
   * null clears — no subject block, a refused block (its disclosure owns
   * the why), or a view where the subject guides do not draw.
   */
  updateSubjectGuides(
    spec: SubjectGuideSpec | null,
    showGuides: boolean,
  ): void {
    this.renderNeeded = true;
    for (const object of this.subjectGuideObjects) {
      this.scene.remove(object);
      disposeTree(object);
    }
    this.subjectGuideObjects = [];
    if (!spec || spec.dim !== 3) return;
    const lineGeometry = new THREE.BufferGeometry();
    lineGeometry.setAttribute(
      "position",
      new THREE.BufferAttribute(spec.positions, 3),
    );
    lineGeometry.setAttribute(
      "color",
      new THREE.BufferAttribute(spec.colors, 3),
    );
    const lines = new THREE.LineSegments(
      lineGeometry,
      new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: SUBJECT_GUIDE_LINE_OPACITY,
        fog: false,
      }),
    );
    lines.visible = showGuides;
    lines.frustumCulled = false;
    this.scene.add(lines);
    this.subjectGuideObjects.push(lines);

    if (spec.sheets.length > 0) {
      // Each sheet is one quad drawn as two triangles (6 vertices, 3
      // components each), all sheets merged into one vertex-colored draw.
      const d = spec.dim;
      const sheetPositions = new Float32Array(spec.sheets.length * 6 * 3);
      const sheetColors = new Float32Array(spec.sheets.length * 6 * 3);
      let o = 0;
      for (const sheet of spec.sheets) {
        const c = Array.from(sheet.corners);
        const corner = (k: number): number[] => c.slice(k * d, k * d + d);
        for (const v of [
          corner(0),
          corner(1),
          corner(2),
          corner(0),
          corner(2),
          corner(3),
        ]) {
          sheetPositions[o * 3] = v[0];
          sheetPositions[o * 3 + 1] = v[1];
          sheetPositions[o * 3 + 2] = v[2];
          sheetColors[o * 3] = sheet.color[0];
          sheetColors[o * 3 + 1] = sheet.color[1];
          sheetColors[o * 3 + 2] = sheet.color[2];
          o++;
        }
      }
      const sheetGeometry = new THREE.BufferGeometry();
      sheetGeometry.setAttribute(
        "position",
        new THREE.BufferAttribute(sheetPositions, 3),
      );
      sheetGeometry.setAttribute(
        "color",
        new THREE.BufferAttribute(sheetColors, 3),
      );
      const mesh = new THREE.Mesh(
        sheetGeometry,
        new THREE.MeshBasicMaterial({
          vertexColors: true,
          transparent: true,
          opacity: SUBJECT_GUIDE_SHEET_OPACITY,
          side: THREE.DoubleSide,
          depthWrite: false,
          fog: false,
        }),
      );
      mesh.visible = showGuides;
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      this.subjectGuideObjects.push(mesh);
    }
  }

  /** View / Device, this session: the open lighting editor in Points owns
   * visibility, independently of the flat-only transform guides. Both the
   * rig and the classic light live AFTER 4D reduction, so rotor/slice
   * changes never move them. An authored rig overrides the classic light, so
   * only one of the two ever draws. Resolve exactly as Surface does, without
   * rewriting imported documents. */
  setSurfaceLightGuides(
    lighting: SurfaceLighting | undefined,
    visible: boolean,
    classic: ClassicLightGuideSpec,
  ): void {
    const lights = lighting && resolveSurfaceLighting(lighting).lights;
    const show = visible && (lights === undefined || lights.length > 0);
    if (show !== this.surfaceLightGuidesVisible) this.repaintOverlay();
    this.surfaceLightGuidesVisible = show;
    if (!show) return;
    const key = JSON.stringify(lights ?? classic);
    if (key === this.surfaceLightGuideKey) return;
    this.surfaceLightGuideKey = key;
    lights?.forEach((light, index) => {
      let guide = this.surfaceLightGuides[index];
      if (!guide) {
        guide = surfaceLightGuide(index);
        this.surfaceLightGuides.push(guide);
        this.surfaceLightGuideScene.add(guide.root);
      }
      guide.update(light);
    });
    this.surfaceLightGuides.forEach((guide, index) => {
      guide.root.visible = index < (lights?.length ?? 0);
    });
    if (lights === undefined) {
      if (!this.classicGuide) {
        this.classicGuide = classicLightGuide();
        this.surfaceLightGuideScene.add(this.classicGuide.root);
      }
      this.classicGuide.update(classic);
    }
    if (this.classicGuide) {
      this.classicGuide.root.visible = lights === undefined;
    }
    this.repaintOverlay();
  }

  /** A change to an overlay alone (the light guides, a dip's veil) repaints
   * the canvas. In a Surface session that is a re-present of the retained
   * frame, never a re-trace: `renderNeeded` is the trace's dirty bit there. */
  private repaintOverlay(): void {
    if (this.surface.surfaceDisplayActive)
      this.surface.surfaceCompositePending = true;
    else this.renderNeeded = true;
  }

  /** While a clip records or exports from the canvas, no editing aid may
   * land in it. */
  setLightGuidesSuppressed(suppressed: boolean): void {
    if (suppressed === this.lightGuidesSuppressed) return;
    this.lightGuidesSuppressed = suppressed;
    if (this.surfaceLightGuidesVisible) this.repaintOverlay();
  }

  /** Run a synchronous paint-and-read of the canvas with the guides off:
   * saved images never carry editing aids. The live frame gets them back on
   * the next repaint. */
  private withoutLightGuides<T>(readback: () => T): T {
    const shown = this.surfaceLightGuidesVisible;
    this.surfaceLightGuidesVisible = false;
    try {
      return readback();
    } finally {
      this.surfaceLightGuidesVisible = shown;
      if (shown) this.repaintOverlay();
    }
  }

  private renderSurfaceLightGuides(
    camera: THREE.Camera,
    cssHeight: number,
  ): void {
    if (!this.surfaceLightGuidesVisible || this.lightGuidesSuppressed) return;
    camera.updateMatrixWorld();
    // Labels and the sun glyph keep a readable CSS-pixel size in perspective
    // and parallel panes. Disks and arrows retain world size: neither changes
    // the authored light.
    const position = new THREE.Vector3();
    const guides = this.classicGuide
      ? [...this.surfaceLightGuides, this.classicGuide]
      : this.surfaceLightGuides;
    for (const { root, sprites } of guides) {
      if (!root.visible) continue;
      position.copy(root.position).applyMatrix4(camera.matrixWorldInverse);
      const depth =
        camera instanceof THREE.OrthographicCamera ? 1 : -position.z;
      const unitsPerPixel =
        (2 * Math.max(0, depth)) /
        (camera.projectionMatrix.elements[5] * Math.max(cssHeight, 1));
      for (const { sprite, width, height } of sprites) {
        sprite.visible = depth > 0;
        sprite.scale.set(width * unitsPerPixel, height * unitsPerPixel, 1);
      }
    }
    const autoClear = this.renderer.autoClear;
    this.renderer.autoClear = false;
    try {
      // Editing aids are visible through the cloud, including interior lights.
      this.renderer.clearDepth();
      this.renderer.render(this.surfaceLightGuideScene, camera);
    } finally {
      this.renderer.autoClear = autoClear;
    }
  }

  /**
   * Spotlight/dim the guide boxes for the "Watch it build" replay's
   * spotlight/hop guide-box emphasis: the hop phase flashes the
   * box of the map the point just landed in, the spotlight phase pins it on
   * the map whose landings are lit. `null` restores every box to its built
   * default. Deliberate simplification: restoring ignores updateGuides's
   * drag-selection tint, because no selection can coexist with a replay —
   * the panel is closed while one plays, and any edit rebuilds the guides,
   * which also cancels the replay upstream.
   */
  setGuideHighlight(index: number | null): void {
    // Per-frame caller (the hop phase repeats the same index): skip the
    // dirty mark when nothing changed.
    if (index === this.guideHighlight) return;
    this.guideHighlight = index;
    this.renderNeeded = true;
    for (let i = 0; i < this.guideCubes.length; i++) {
      const cube = this.guideCubes[i];
      const line = (cube as THREE.LineSegments)
        .material as THREE.LineBasicMaterial;
      const face = (cube.children[0] as THREE.Mesh)
        .material as THREE.MeshBasicMaterial;
      if (index === null) {
        line.opacity = GUIDE_LINE_OPACITY;
        face.opacity = GUIDE_FACE_OPACITY;
      } else if (i === index) {
        line.opacity = GUIDE_HIGHLIGHT_LINE_OPACITY;
        face.opacity = GUIDE_HIGHLIGHT_FACE_OPACITY;
      } else {
        line.opacity = GUIDE_DIMMED_LINE_OPACITY;
        face.opacity = GUIDE_DIMMED_FACE_OPACITY;
      }
    }
  }

  /** The live guide box for a transform, so drags can move it directly. */
  guideCube(index: number): THREE.Object3D | undefined {
    return this.guideCubes[index];
  }

  /**
   * Move one guide box to match an edited transform, without the dispose-and-
   * rebuild of {@link updateGuides}. Lets the panel sliders drive the box live.
   *
   * Position/rotation/scale ride the Object3D's TRS so the drag gizmos in
   * `interactions.ts` can keep reading and writing them. A change to `shear` —
   * which a TRS can't express — re-bakes just this cell's geometry into the
   * matching parallelepiped (see {@link reshapeGuide}).
   */
  setGuideGeometry(
    index: number,
    geometry: Pick<Transform, "position" | "rotation" | "scale" | "shear">,
  ): void {
    const cube = this.guideCubes[index];
    if (!cube) return;
    this.renderNeeded = true;
    cube.position.set(...geometry.position);
    cube.rotation.set(...geometry.rotation);
    cube.scale.set(...geometry.scale);
    this.reshapeGuide(index, cube, geometry.shear);
  }

  /**
   * Re-bake a guide cell's geometry when its shear changes, so the box stays the
   * parallelepiped the map actually sends the unit cube to. A no-op while the
   * shear is unchanged, so position/rotation/scale drags don't churn geometry.
   */
  private reshapeGuide(
    index: number,
    cube: THREE.Object3D,
    shear: Vec3 | undefined,
  ): void {
    const next = shear ?? NO_SHEAR;
    const prev = this.guideShears[index];
    if (
      prev &&
      prev[0] === next[0] &&
      prev[1] === next[1] &&
      prev[2] === next[2]
    ) {
      return;
    }
    this.guideShears[index] = clone3(next);

    const { edges, faces } = guideCellGeometry(next);
    const line = cube as THREE.LineSegments;
    line.geometry.dispose();
    line.geometry = edges;
    const mesh = cube.children[0] as THREE.Mesh | undefined;
    if (mesh) {
      mesh.geometry.dispose();
      mesh.geometry = faces;
    }
  }

  /** Place the camera from the orbit state. */
  applyCamera(orbit: OrbitCamera): void {
    const [x, y, z] = orbit.position();
    const tx = orbit.target[0];
    const ty = orbit.target[1];
    const tz = orbit.target[2];
    // Keep the near plane proportional to physical camera distance while
    // retaining a conservative floor. Continuous zoom narrows the lens at a
    // safe radius instead of driving through the focus, so this modest
    // 0.01..0.1 range is enough to avoid clipping foreground detail without
    // sacrificing the depth precision EDL and the raymarchers consume.
    const near = clamp(orbit.spherical.radius * 0.01, 0.01, 0.1);
    // Per-frame caller: a static orbit hands back the identical pose every
    // frame — don't mark the frame dirty for it. Every camera
    // motion source (gesture, wheel, tween, auto-orbit) mutates the orbit,
    // so this one compare covers them all.
    const last = this.lastCameraPose;
    if (
      last !== null &&
      last[0] === x &&
      last[1] === y &&
      last[2] === z &&
      last[3] === tx &&
      last[4] === ty &&
      last[5] === tz &&
      last[6] === orbit.fov &&
      last[7] === near &&
      last[8] === orbit.roll
    ) {
      return;
    }
    this.lastCameraPose = [x, y, z, tx, ty, tz, orbit.fov, near, orbit.roll];
    this.renderNeeded = true;
    // NOTE a pose change deliberately does NOT clear
    // {@link solidCapturePxCostMs} — the argument is at that field.
    this.camera.position.set(x, y, z);
    // The roll rides Three's own up vector through lookAt, so every
    // renderer that reads the camera's matrices (points, flame projection,
    // both Surface tracers, picking, pan) sees it with no per-path work.
    const [upX, upY, upZ] = orbit.up();
    this.camera.up.set(upX, upY, upZ);
    this.camera.lookAt(tx, ty, tz);
    if (this.camera.fov !== orbit.fov || this.camera.near !== near) {
      this.camera.fov = orbit.fov;
      this.camera.near = near;
      this.camera.updateProjectionMatrix();
    }
  }

  /**
   * Select how the point cloud conveys depth. Swaps the point material and
   * configures fog/background/post-processing for the chosen style.
   */
  setRenderStyle(style: RenderStyle): void {
    this.renderNeeded = true;
    this.renderStyle = style;
    // The 4D projection never swaps away from its dedicated additive
    // material. Only the two depth mechanisms whose representation survives
    // stacked w-layers select shader modes; Aerial's coloured fog and EDL's
    // single depth sample remain reasoned refusals and therefore resolve to
    // the plain projected-points path.
    this.fourDMaterial.uniforms.uDepthStyle.value =
      style === "glow" ? 1 : style === "dof" ? 2 : 0;
    // While the 4D projection owns the point cloud, record the requested style
    // (so exiting 4D can restore it) and configure that material's shader mode,
    // but don't overwrite fourDMaterial. The scene must not be corruptible
    // even if a caller changes style while the 4D view is live.
    if (this.fourDActive) return;
    // The backdrop itself no longer varies by style: every style
    // shows the one Background-control gradient (`this.backdropTexture`,
    // already installed as scene.background), and the fog color tracks its
    // midpoint via setBackground. A style only picks its material and
    // whether fog applies — "aerial" used to force the haze backdrop, and
    // documents predating the persisted backdrop still get it, via
    // persist.ts's decode migration rather than anything here.
    switch (style) {
      case "depthFade":
        this.pointCloud.material = this.baseMaterial;
        this.scene.fog = this.fog;
        break;
      case "aerial":
        this.pointCloud.material = this.baseMaterial;
        this.scene.fog = this.fog;
        break;
      case "glow":
        this.pointCloud.material = this.glowMaterial;
        this.scene.fog = null;
        break;
      case "dof":
        this.pointCloud.material = this.dofMaterial;
        this.scene.fog = null;
        break;
      case "edl":
        this.pointCloud.material = this.discMaterial;
        this.scene.fog = null;
        break;
    }
  }

  /**
   * The current backdrop shape as a {@link BackgroundShapeSpec} for a canvas
   * (or GLSL fragment shader viewport) whose own pixel dimensions ARE the
   * full image it represents — the live viewport, a flame capture canvas
   * at its own accumulation size, a downscaled thumbnail — so `scale`
   * comes from {@link backgroundRadialScale} of THAT `width`/`height`, not
   * some other buffer's. Linear ignores both and returns the bare kind.
   */
  private backgroundShapeSpecForImage(
    width: number,
    height: number,
  ): BackgroundShapeSpec {
    return this.backdropShape === "linear"
      ? { kind: "linear" }
      : {
          kind: "radial",
          center: DEFAULT_BACKGROUND_SHAPE_CENTER,
          scale: backgroundRadialScale(width, height),
        };
  }

  /**
   * Set the scene backdrop and its shape: repaint the gradient
   * texture in place, re-derive the fog color from the new midpoint
   * (surfaces must haze into what's actually behind them), and
   * push the miss-gradient uniforms to the three GLSL tracers. The flame
   * composite, the capture/thumbnail underlays and the WebGPU compute frame
   * spec all read `this.backdrop`/`this.backdropShape`, so one call moves
   * every renderer at once. Cheap and live-reactive (a uniform write + a
   * small canvas repaint) — safe to call per frame during a background
   * crossfade (which never changes `shape` mid-fade — see
   * `background.ts`'s `BackgroundTween` doc).
   *
   * `shape`'s SCALE is derived from the LIVE VIEWPORT, not the
   * small backdrop canvas's own resolution — see
   * {@link backgroundShapeSpecForImage} and {@link paintBackdropGradient}'s
   * doc for why that is what keeps the vignette circular in real pixels
   * once the canvas is stretched to fit. `resize` re-applies this same
   * geometry when the viewport's aspect moves without the stops/shape
   * changing.
   */
  setBackground(
    stops: BackgroundGradient,
    shape: BackgroundShape = "linear",
  ): void {
    if (
      backgroundGradientsEqual(this.backdrop, stops) &&
      this.backdropShape === shape &&
      !this.backdropImageActive
    ) {
      return;
    }
    this.backdrop = stops;
    this.backdropShape = shape;
    this.backdropImageActive = false;
    this.backdropSource = null;
    this.backdropPixels = null;
    this.surface.backgroundChanged();
    this.paintBackdrop();
    this.applyFogColor();
    const spec = this.backgroundShapeSpecForImage(
      this.viewportWidth,
      this.viewportHeight,
    );
    // Surface tracers snapshot their backdrop when a frame is ARMED. A live
    // edit must only move the compositor while that expensive frame remains
    // valid; mutating their uniforms here would tear a scissored frame across
    // old/new backgrounds. Solid still shades directly to the canvas.
    for (const material of [this.voxelMaterial]) {
      const u = material.uniforms;
      (u.uBgTop.value as THREE.Vector3).set(...stops.top);
      (u.uBgBottom.value as THREE.Vector3).set(...stops.bottom);
      u.uBgShape.value = backgroundShapeCode(shape);
      (u.uBgCenter.value as THREE.Vector2).set(
        ...(spec.center ?? DEFAULT_BACKGROUND_SHAPE_CENTER),
      );
      (u.uBgScale.value as THREE.Vector2).set(...(spec.scale ?? [1, 1]));
      u.uBgImageOn.value = 0;
    }
  }

  /**
   * Publish the latest low-budget flame render as the active scene backdrop.
   * The display canvas keeps its construction-time 256x256 dimensions: Three
   * allocates immutable texture storage for a CanvasTexture, so resizing that
   * canvas after first upload can silently leave the old GPU allocation bound.
   * A viewport-shaped worker image is therefore resampled into the fixed
   * canvas, and the exact resampled bytes become Surface's immutable source.
   *
   * The image must be drawn from {@link flameProjectionMatrix}; it is
   * then placed for whatever projection is live, so the panel, a capture and
   * a thumbnail all line up without a render of their own.
   */
  setFlameBackdropImage(image: FlameBackdropImage): void {
    const source = document.createElement("canvas");
    source.width = image.width;
    source.height = image.height;
    const sourceCtx = source.getContext("2d");
    if (!sourceCtx || !this.backdropCtx) return;
    this.backdropPixels = new ImageData(image.rgba, image.width, image.height);
    sourceCtx.putImageData(this.backdropPixels, 0, 0);
    repaintWhenEmptied(source, () => this.repaintBackdrop());
    this.backdropSource = source;
    this.backdropWindow = null;
    this.backdropPlacements.clear();
    this.placeFlameBackdrop();
    this.backdropImageMean = image.meanRgb;
    this.backdropImageActive = true;
    this.surface.backgroundChanged();
    this.applyFogColor();
    this.voxelMaterial.uniforms.uBgImageOn.value = 1;
  }

  /** The live projection's window on an image drawn for the centered view:
   * the generated backdrop and the Flame render. */
  private liveWindow(): FlameBackdropWindow {
    const e = this.camera.projectionMatrix.elements;
    return flameBackdropWindow(
      e[0],
      e[8],
      e[5],
      this.viewportWidth / this.viewportHeight,
    );
  }

  /** Diagnostics: the window painted, beside the one the camera needs. */
  flameBackdropPlacement(): {
    placed: FlameBackdropWindow | null;
    live: FlameBackdropWindow;
  } {
    return {
      placed: this.backdropImageActive ? this.backdropWindow : null,
      live: this.liveWindow(),
    };
  }

  /** Show the part of the generated image the live projection looks at.
   * Follows every projection change through {@link syncProjection}, and
   * leaves dirtying the frame to that change's own caller. */
  private placeFlameBackdrop(): void {
    const source = this.backdropSource;
    const ctx = this.backdropCtx;
    if (source === null || !ctx) return;
    const window = this.liveWindow();
    const { left, width } = window;
    if (
      this.backdropWindow?.left === left &&
      this.backdropWindow.width === width
    ) {
      return;
    }
    this.backdropWindow = window;
    const size = BACKDROP_CANVAS_PX;
    const key = `${String(left)}/${String(width)}`;
    let image = this.backdropPlacements.get(key);
    if (image) {
      ctx.putImageData(new ImageData(image.rgba, size, size), 0, 0);
      // Re-inserted, so the eviction below drops the least recently used.
      this.backdropPlacements.delete(key);
    } else {
      ctx.clearRect(0, 0, size, size);
      ctx.imageSmoothingEnabled = true;
      const { width: w, height: h } = source;
      // Past the image's sides, hold its edge columns. With the panel open
      // that is half the inset on the right, all of it behind the panel.
      if (left + width > 1)
        ctx.drawImage(source, w - 1, 0, 1, h, 0, 0, size, size);
      if (left < 0) {
        ctx.drawImage(source, 0, 0, 1, h, 0, 0, (-left / width) * size, size);
      }
      ctx.drawImage(source, (-left / width) * size, 0, size / width, size);
      image = {
        width: size,
        height: size,
        rgba: new Uint8ClampedArray(ctx.getImageData(0, 0, size, size).data),
        revision: ++this.backdropRevision,
      };
    }
    this.backdropPlacements.set(key, image);
    if (this.backdropPlacements.size > 3) {
      const [oldest] = this.backdropPlacements.keys();
      this.backdropPlacements.delete(oldest);
    }
    this.backdropImage = image;
    this.backdropTexture.needsUpdate = true;
  }

  /** Paint the gradient on the backdrop's canvas, for the live viewport. */
  private paintBackdrop(): void {
    if (!this.backdropCtx) return;
    paintBackdropGradient(
      this.backdropCtx,
      BACKDROP_CANVAS_PX,
      BACKDROP_CANVAS_PX,
      this.backdrop,
      this.backgroundShapeSpecForImage(this.viewportWidth, this.viewportHeight),
    );
    this.backdropTexture.needsUpdate = true;
  }

  /** The backdrop's canvases came back empty. A generated image has two, which
   * return in either order, so each return paints both. */
  private repaintBackdrop(): void {
    if (this.backdropImageActive && this.backdropPixels) {
      this.backdropSource
        ?.getContext("2d")
        ?.putImageData(this.backdropPixels, 0, 0);
      this.backdropWindow = null;
      this.backdropPlacements.clear();
      this.placeFlameBackdrop();
    } else this.paintBackdrop();
    this.invalidate();
  }

  /** Paint the active source at an arbitrary capture size. */
  private paintCurrentBackdrop(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
  ): void {
    if (this.backdropImageActive && this.backdropImage !== null) {
      ctx.drawImage(this.backdropCanvas, 0, 0, width, height);
      return;
    }
    paintBackdropGradient(
      ctx,
      width,
      height,
      this.backdrop,
      this.backgroundShapeSpecForImage(width, height),
    );
  }

  /**
   * Re-apply the CURRENT backdrop shape's geometry to the live viewport's
   * new aspect — called from {@link resize}. A no-op under
   * `"linear"`, whose shape has no notion of aspect at all; under
   * `"radial"` this repaints the backdrop canvas and re-pushes
   * `uBgCenter`/`uBgScale` with a freshly computed
   * {@link backgroundRadialScale}, so the vignette stays circular in real
   * pixels as the window/canvas resizes instead of stretching into an
   * ellipse between background pushes.
   */
  private refreshBackgroundShapeForViewport(): void {
    if (this.backdropImageActive || this.backdropShape !== "radial") return;
    const spec = this.backgroundShapeSpecForImage(
      this.viewportWidth,
      this.viewportHeight,
    );
    this.paintBackdrop();
    for (const material of [this.voxelMaterial]) {
      const u = material.uniforms;
      (u.uBgCenter.value as THREE.Vector2).set(
        ...(spec.center ?? DEFAULT_BACKGROUND_SHAPE_CENTER),
      );
      (u.uBgScale.value as THREE.Vector2).set(...(spec.scale ?? [1, 1]));
    }
  }

  /**
   * Enter or exit the 4D projection view. Swaps the point cloud
   * to fourDMaterial on entry; on exit, restores the current render style's
   * material by re-running {@link setRenderStyle} (which owns the style→material
   * mapping) rather than duplicating it here.
   */
  setFourDActive(active: boolean): void {
    this.renderNeeded = true;
    this.fourDActive = active;
    this.syncPointsCanvasLabel();
    // The echo remains visible across the dimensional flip. This uniform
    // chooses direct 3D inversion or project-then-invert inside its one shader.
    this.balloonEchoMaterial.uniforms.uFourDActive.value = active ? 1 : 0;
    if (active) {
      this.pointCloud.material = this.fourDMaterial;
    } else {
      // fourDActive is now false, so this restores the recorded style's
      // material (and its fog/background) instead of being guarded out.
      this.setRenderStyle(this.renderStyle);
    }
  }

  /**
   * Toggle the balloon echo: a second point cloud sharing the
   * explorer's own geometry, sphere-inverted about its enclosing ball — see
   * {@link syncBalloonEchoUniforms} and fractal/balloon-de.ts's module doc.
   * Visible when `on` and finite/ordinary geometry has landed; the shader
   * selects direct 3D inversion or 4D project-then-invert.
   */
  setBalloonEchoEnabled(on: boolean): void {
    if (this.balloonEchoEnabled === on) return;
    this.balloonEchoEnabled = on;
    this.renderNeeded = true;
    this.syncBalloonEchoUniforms();
    this.syncSolidBalloonUniforms();
    this.syncBalloonEchoVisibility();
    this.solidCapturePxCostMs = null;
  }

  /** Mark whether the landed cloud is a sphere-inversion boundary sample,
   * over which the Points echo stays hidden (the family refuses Balloon).
   * Keyed on LANDED geometry, like the lattice gate, so a delayed result
   * never shows an echo of a cloud that is not on screen. */
  setLandedSphereInversionCloud(on: boolean): void {
    if (this.landedSphereInversionCloud === on) return;
    this.landedSphereInversionCloud = on;
    this.syncBalloonEchoVisibility();
  }

  /**
   * Set the balloon echo's radius as a NORMALIZED multiple of the cloud's
   * own enclosing-ball radius (`rMult = 1` touches the attractor's extent —
   * see fractal/balloon-de.ts's `buildBalloon`, whose `rMult` carries the
   * same meaning). Live per-frame-updatable: the "Inflate" replay
   * (main.ts's `onBalloonInflate`) pushes it every tick of its sweep, and
   * this equality guard is what keeps that render-on-demand-correct.
   */
  setBalloonEchoRadius(rMult: number): void {
    if (this.balloonEchoRadius === rMult) return;
    this.balloonEchoRadius = rMult;
    this.renderNeeded = true;
    this.syncBalloonEchoUniforms();
    this.syncSolidBalloonUniforms();
    this.syncBalloonEchoVisibility();
    this.solidCapturePxCostMs = null;
  }

  /**
   * Set the Points echo's independent 256x3 palette LUT. `null` is explicit
   * inherit: the echo keeps the main point's sourceColor exactly, including
   * the shared 4D projection/color path. A real LUT is uploaded into one
   * echo-only RGBA8 texture and sampled in the vertex shader before the
   * existing tint/dim/fade/magnification operations. Nothing here mutates the
   * shared geometry or its primary `color` attribute.
   *
   * The echo Points object is absent from rendering while disabled, and a
   * palette edit in that state deliberately does not dirty the live frame.
   * Enabling it later already marks the frame dirty through
   * {@link setBalloonEchoEnabled}.
   */
  setBalloonPalette(lut: Float32Array | null): void {
    const u = this.balloonEchoMaterial.uniforms;
    if (lut === null) {
      if (!this.balloonPaletteEnabled) return;
      this.balloonPaletteEnabled = false;
      u.uEchoUsePalette.value = 0;
      packSurfaceBalloonPalette(this.surface.surfaceMaterial, null);
      packSurfaceBalloonPalette(this.surface.surfaceMaterial4, null);
      packVoxelBalloonPalette(this.voxelMaterial, null);
      if (this.balloonEchoEnabled || this.surface.surfaceBalloonOn) {
        this.renderNeeded = true;
      }
      return;
    }
    if (lut.length !== 256 * 3) {
      throw new RangeError(
        `Balloon palette LUT must contain 768 channels; received ${lut.length}`,
      );
    }

    if (!this.balloonEchoPaletteTexture) {
      this.balloonEchoPaletteTexture = new THREE.DataTexture(
        new Uint8Array(256 * 4),
        256,
        1,
      );
      // Lookups explicitly address texel centres after applying the shared
      // floor(t*256) bucketing rule, so nearest filtering is the honest state.
      this.balloonEchoPaletteTexture.minFilter = THREE.NearestFilter;
      this.balloonEchoPaletteTexture.magFilter = THREE.NearestFilter;
      this.balloonEchoPaletteTexture.wrapS = THREE.ClampToEdgeWrapping;
      this.balloonEchoPaletteTexture.wrapT = THREE.ClampToEdgeWrapping;
      u.uEchoPalette.value = this.balloonEchoPaletteTexture;
    }

    const data = this.balloonEchoPaletteTexture.image.data as Uint8Array;
    let changed = false;
    for (let i = 0; i < 256; i++) {
      const o = i * 4;
      const r = Math.round(clamp(lut[i * 3], 0, 1) * 255);
      const g = Math.round(clamp(lut[i * 3 + 1], 0, 1) * 255);
      const b = Math.round(clamp(lut[i * 3 + 2], 0, 1) * 255);
      if (
        data[o] !== r ||
        data[o + 1] !== g ||
        data[o + 2] !== b ||
        data[o + 3] !== 255
      ) {
        data[o] = r;
        data[o + 1] = g;
        data[o + 2] = b;
        data[o + 3] = 255;
        changed = true;
      }
    }
    if (changed) this.balloonEchoPaletteTexture.needsUpdate = true;
    const enabling = !this.balloonPaletteEnabled;
    this.balloonPaletteEnabled = true;
    u.uEchoUsePalette.value = 1;
    packSurfaceBalloonPalette(
      this.surface.surfaceMaterial,
      this.balloonEchoPaletteTexture,
    );
    packSurfaceBalloonPalette(
      this.surface.surfaceMaterial4,
      this.balloonEchoPaletteTexture,
    );
    packVoxelBalloonPalette(this.voxelMaterial, this.balloonEchoPaletteTexture);
    if (changed) this.balloonPaletteLUTVersion++;
    if (
      (changed || enabling) &&
      (this.balloonEchoEnabled || this.surface.surfaceBalloonOn)
    ) {
      this.renderNeeded = true;
    }
  }

  /**
   * The balloon sphere as the landed cloud DISPLAYS it, or null when no echo
   * can draw. A 4D ball is centred on the 4D origin, which the tumble's
   * pivot about the cloud's centre carries to `projectedOrigin4`; a 3D ball
   * is already in display space.
   */
  private balloonSphere(): SurfaceBall | null {
    if (this.balloonBallSource) {
      this.balloonBall = this.balloonBallSource();
      this.balloonBallSource = null;
    }
    const ball = this.balloonBall;
    if (!ball || !(ball.radius > 0)) return null;
    if (!this.balloonBallIs4D) return ball;
    const c = this.fourDMaterial.uniforms.uCenter4.value as THREE.Vector4;
    return {
      center: projectedOrigin4(this.fourDRot, [c.x, c.y, c.z, c.w]),
      radius: ball.radius,
    };
  }

  /**
   * Re-derive every uEcho* uniform from {@link balloonEchoRadius} and the
   * shared {@link balloonSphere}. A no-op while the echo is off or no sphere
   * exists. Called from both upload paths, both balloon-echo setters and the
   * 4D tumble, which carries the sphere's centre — cheap enough to re-run
   * unconditionally rather than tracking which input changed.
   */
  private syncBalloonEchoUniforms(): void {
    if (!this.balloonEchoEnabled) return;
    const sphere = this.balloonSphere();
    if (!sphere) return;
    const echo = balloonEcho(sphere, this.balloonEchoRadius, this.fogDensity);
    const u = this.balloonEchoMaterial.uniforms;
    (u.uEchoCenter.value as THREE.Vector3).set(...echo.center);
    u.uEchoR.value = echo.R;
    // The echo's own palette divides a point's distance from the centre by
    // this, as it was before the inversion. In 4D that point is
    // projectPoint4's result, so both dimensions meet at the same formula in
    // BALLOON_ECHO_VERTEX.
    u.uEchoRho.value = echo.rho;
    u.uEchoFloor2.value = echo.floor2;
    u.uEchoFadeStart.value = echo.fadeStart;
    u.uEchoFadeEnd.value = echo.fadeEnd;
  }

  /**
   * Re-resolve Solid's shader variant from the shared balloon state, the
   * shared sphere at the installed grid's pose, and the latest installed grid's centre-density
   * refusal. The density texture itself is never duplicated or enlarged:
   * {@link setVoxelBalloon} only changes the query program/uniforms.
   */
  private syncSolidBalloonUniforms(): void {
    const available = this.solidBalloonAvailable();
    const tiling = materialVoxelTiling(this.voxelMaterial);
    const ball = this.balloonEchoEnabled ? this.solidBalloonBall() : null;
    if (
      ball === null ||
      !available ||
      (tiling !== null && isResolvedLatticeTiling(tiling))
    ) {
      setVoxelBalloon(this.voxelMaterial, null);
      return;
    }
    const balloon = buildBalloonFromBall(ball, this.balloonEchoRadius);
    setVoxelBalloon(this.voxelMaterial, {
      center: balloon.center,
      radius: ball.radius,
      rho: balloon.rho,
      R: balloon.R,
    });
  }

  /** The sphere Solid inverts through: a live finite clip's own certified
   * origin ball, else the shared one placed where the grid displays it. */
  private solidBalloonBall(): SurfaceBall | null {
    const finiteRadius = this.solidTilingOriginRadius ?? null;
    if (finiteRadius !== null) {
      return { center: [0, 0, 0], radius: finiteRadius };
    }
    const sphere = this.balloonSphere();
    return sphere && this.balloonBallIs4D && this.solidOrigin4
      ? { center: this.solidOrigin4, radius: sphere.radius }
      : sphere;
  }

  /** Whether the installed Solid grid may be inverted without turning an
   * occupied centre neighbourhood into above-threshold density at infinity. */
  solidBalloonAvailable(): boolean {
    return solidBalloonCenterIsEmpty(
      this.solidBalloonCenterAlpha,
      this.solidThreshold,
    );
  }

  /**
   * Recompute {@link balloonEchoPoints}'s visibility from
   * {@link balloonEchoEnabled}, equality-guarded like every other per-frame
   * setter. Dimensionality changes the echo shader's source mapping,
   * not whether the authored echo exists.
   */
  private syncBalloonEchoVisibility(): void {
    const visible =
      this.balloonEchoEnabled &&
      this.landedPointTilingKind !== "lattice" &&
      !this.landedSphereInversionCloud &&
      this.balloonSphere() !== null;
    if (this.balloonEchoPoints.visible === visible) return;
    this.balloonEchoPoints.visible = visible;
    this.renderNeeded = true;
  }

  /**
   * Set the 4D rotation uniform. `m` is a row-major 16-entry
   * array — the format affine4.ts's `rotationMatrix4` produces.
   * `THREE.Matrix4.set()` takes its arguments in row-major order and stores them
   * column-major internally (exactly the WebGL layout the shader's `mat4 uRot4`
   * expects), so handing the row-major array straight to `set()` is the correct
   * pairing.
   */
  setRot4(m: number[]): void {
    // Per-frame caller (the 4D tumble tick): a paused tumble hands back the
    // same matrix — don't mark the frame dirty for it.
    const prev = this.fourDRot;
    let changed = false;
    for (let i = 0; i < 16; i++) {
      if (prev[i] !== m[i]) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    this.renderNeeded = true;
    const uRot4 = this.fourDMaterial.uniforms.uRot4.value as THREE.Matrix4;
    // prettier-ignore
    uRot4.set(
      m[0],  m[1],  m[2],  m[3],
      m[4],  m[5],  m[6],  m[7],
      m[8],  m[9],  m[10], m[11],
      m[12], m[13], m[14], m[15],
    );
    // The scaffold rides the exact same rotation, applied on the CPU (see the
    // field comment). `rotationMatrix4` hands us a fresh array every call, so
    // keeping the reference is safe.
    this.fourDRot = m;
    this.updateWAmp4();
    this.updateFourDScaffoldPositions();
    this.syncBalloonEchoUniforms();
  }

  /**
   * Show a 4D wireframe scaffold — line segments given by their 4D
   * endpoints, projected through the SAME rotation/center as the point cloud so
   * the two can never drift. A preset's tumbling edges (the pentatope's ten,
   * the tesseract's thirty-two) are what make the 4D rotation legible at a
   * glance, the way a rotating tesseract's frame does. Pass `null` (or `[]`)
   * to remove it. Follows the Show-guides toggle like the grid and axes.
   */
  setFourDScaffold(edges: [Vec4, Vec4][] | null, colors?: Float32Array): void {
    this.renderNeeded = true;
    if (this.fourDScaffold) {
      this.scene.remove(this.fourDScaffold);
      this.fourDScaffold.geometry.dispose();
      (this.fourDScaffold.material as THREE.Material).dispose();
      this.fourDScaffold = null;
    }
    this.fourDScaffoldEdges = edges ?? [];
    if (this.fourDScaffoldEdges.length === 0) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(
        new Float32Array(this.fourDScaffoldEdges.length * 6),
        3,
      ),
    );
    // Per-endpoint colors when provided (the subject guides' face hues —
    // updateFourDScaffoldPositions only re-poses positions, so the color
    // attribute rides the same rebuild); the preset scaffolds keep their
    // one neutral blue.
    const colored =
      colors !== undefined &&
      colors.length === this.fourDScaffoldEdges.length * 6;
    if (colored) {
      geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    }
    const material = new THREE.LineBasicMaterial({
      color: 0x93a4c8,
      vertexColors: colored,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
      // Additive like the cloud: the scaffold brightens dark background but
      // never darkens the glowing cloud into crack-like seams.
      blending: THREE.AdditiveBlending,
    });
    const lines = new THREE.LineSegments(geometry, material);
    // A handful of segments under a moving projection: culling isn't worth it.
    lines.frustumCulled = false;
    // Match the current Show-guides state (the grid is its source of truth).
    lines.visible = this.grid.visible;
    this.fourDScaffold = lines;
    this.scene.add(lines);
    this.updateFourDScaffoldPositions();
  }

  /** Re-pose the scaffold under the current 4D rotation: for each endpoint,
   * `projected = center.xyz + (R4 · (v − center)).xyz` — the CPU twin of the
   * vertex shader's transform. */
  private updateFourDScaffoldPositions(): void {
    const lines = this.fourDScaffold;
    if (!lines) return;
    const m = this.fourDRot;
    const c = this.fourDMaterial.uniforms.uCenter4.value as THREE.Vector4;
    const attr = lines.geometry.getAttribute(
      "position",
    ) as THREE.BufferAttribute;
    const out = attr.array as Float32Array;
    let o = 0;
    for (const edge of this.fourDScaffoldEdges) {
      for (const v of edge) {
        const x = v[0] - c.x;
        const y = v[1] - c.y;
        const z = v[2] - c.z;
        const w = v[3] - c.w;
        out[o++] = m[0] * x + m[1] * y + m[2] * z + m[3] * w + c.x;
        out[o++] = m[4] * x + m[5] * y + m[6] * z + m[7] * w + c.y;
        out[o++] = m[8] * x + m[9] * y + m[10] * z + m[11] * w + c.z;
      }
    }
    attr.needsUpdate = true;
  }

  /** Re-aim the w-color normalization at the current rotation: 1 / (the 4D
   * bounds box's support in the rotated-w direction) — the exact max
   * |rotated w| any stored point can reach at this tumble angle.
   * Called on every rotation change and cloud upload; four |m_wi|*h_i terms,
   * so the per-frame cost is noise next to the scaffold re-pose that shares
   * the trigger. The 1e-6 floor covers empty or w-flat clouds, whose q.w is
   * 0 anyway (s = 0, the palette's neutral gray). */
  private updateWAmp4(): void {
    this.fourDMaterial.uniforms.uInvWAmp4.value =
      1 / Math.max(wSupport(this.fourDRot, this.fourDHalfExtents), 1e-6);
  }

  /** The landed 4D cloud's slice zero (`four-d-view.ts`'s `sliceMiddle`),
   * read off the same box the cloud shader measures signed w in. A tiled
   * cloud's box is the origin's own. `inUse` is the zero to keep if the cloud
   * still agrees with it. */
  fourDSliceMiddle(inUse?: Vec4): Vec4 {
    const b = this.fourDMaterial.uniforms.uBoxCenter4.value as THREE.Vector4;
    return sliceMiddle([b.x, b.y, b.z, b.w], this.fourDHalfExtents, inUse);
  }

  /** The landed cloud's support in the rotated-w direction at the current
   * rotor — the factor {@link setSurface4View} multiplies a normalized slice
   * centre by to reach the tracer's world `uW0`. Exposed so main.ts can
   * convert a document's WORLD hyperplane (`FourDPose.sliceW`) into this
   * cloud's normalized reading and back, through the one definition both
   * directions share. 0 before any 4D cloud has landed, which the caller
   * reads as "no conversion available yet". `m` asks for another rotor's
   * support on the same cloud. */
  fourDWSupport(m: number[] = this.fourDRot): number {
    return wSupport(m, this.fourDHalfExtents);
  }

  /**
   * Configure the soft w-slice: a Gaussian opacity window around
   * `center` in SIGNED normalized rotated-w units (the [-1, 1] range the
   * shader's diverging palette uses), with a fixed width and a visibility floor
   * so the unsliced projection stays as ghost context. The normalization
   * tracks the cloud's w-amplitude at the current rotation, so
   * [-1, 1] always spans the occupied w-range — the slider has no dead zones
   * on anisotropic clouds. A handful of uniform writes, so sweeping the
   * slider costs nothing per frame.
   *
   * `relativeColor` recenters the w-ramp color modes' diverging
   * palette on the slice window — `sliceColorRemap` owns the gate and the
   * mapping (identity uniforms when the slice is off or the option unchosen),
   * so the shader's remap can't drift from the flame/solid renders'.
   */
  setFourDSlice(on: boolean, center: number, relativeColor: boolean): void {
    this.renderNeeded = true;
    this.fourDMaterial.uniforms.uSliceOn.value = on ? 1 : 0;
    this.fourDMaterial.uniforms.uSliceCenter.value = center;
    const { shift, invScale } = sliceColorRemap({
      sliceOn: on,
      sliceRelativeColor: relativeColor,
      sliceCenter: center,
      sliceWidth: FOUR_D_SLICE_WIDTH,
    });
    this.fourDMaterial.uniforms.uSliceColorShift.value = shift;
    this.fourDMaterial.uniforms.uSliceColorInvScale.value = invScale;
  }

  /**
   * Enable/disable the 4D projection's camera-depth fade: dim each
   * point's additive contribution with camera distance — see FOUR_D_VERTEX's
   * header for why fade-to-black is the only 3D depth style that survives
   * additive blending. One uniform write; the near/far band itself follows
   * the camera per rendered frame via {@link updateFourDFade}.
   */
  setFourDDepthFade(on: boolean): void {
    this.renderNeeded = true;
    this.fourDMaterial.uniforms.uFadeOn.value = on ? 1 : 0;
  }

  /**
   * Scale every render style's points by `multiplier` (1 = authored size).
   * Applied to all materials at once so switching styles preserves the choice.
   */
  setPointSize(multiplier: number): void {
    this.renderNeeded = true;
    this.baseMaterial.size = BASE_POINT_SIZE * multiplier;
    this.discMaterial.size = DISC_POINT_SIZE * multiplier;
    this.glowMaterial.size = GLOW_POINT_SIZE * multiplier;
    this.dofMaterial.uniforms.uSize.value = DOF_POINT_SIZE * multiplier;
    this.fourDMaterial.uniforms.uSize.value = DOF_POINT_SIZE * multiplier;
    this.fourDMaterial.uniforms.uGlowSize.value = GLOW_POINT_SIZE * multiplier;
  }

  /**
   * Scale the glow material's opacity by a density-adaptive exposure factor.
   * Called per frame while the glow style is active; pass 1 to reset.
   */
  setGlowExposure(factor: number): void {
    // Per-frame caller: static inputs produce the identical factor every
    // frame — don't mark the frame dirty for it.
    const opacity = GLOW_BASE_OPACITY * factor;
    const uGlowExposure = this.fourDMaterial.uniforms.uGlowExposure;
    if (
      this.glowMaterial.opacity === opacity &&
      uGlowExposure.value === factor
    ) {
      return;
    }
    this.glowMaterial.opacity = opacity;
    uGlowExposure.value = factor;
    this.renderNeeded = true;
  }

  /**
   * Set the depth-fog density multiplier — see state.ts's
   * `AppState.fogDensity` for what `0`/`1` mean. Pushes `uFogDensity` to
   * both surface tracers and the solid render's voxel raymarcher (the
   * {@link setSurfaceParams} push-to-both pattern: whichever the next
   * session activates is already current), then re-derives the two OTHER
   * fog-bearing renderers this one control reaches from the new value —
   * the points explorer's own fog band ({@link updateFog}) and the
   * balloon echo's radial fade ({@link syncBalloonEchoUniforms}).
   */
  setFogDensity(v: number): void {
    if (this.fogDensity === v) return;
    this.fogDensity = v;
    this.renderNeeded = true;
    for (const material of [
      this.surface.surfaceMaterial,
      this.surface.surfaceMaterial4,
      this.voxelMaterial,
    ]) {
      material.uniforms.uFogDensity.value = v;
    }
    this.updateFog();
    this.syncBalloonEchoUniforms();
  }

  /**
   * Set the fog tint — `tint` an rgb01 tuple, `strength` its
   * 0..1 blend weight; see state.ts's `AppState` fields for what they
   * mean. Pushes `uFogTint`/`uFogTintStrength` to both surface tracers
   * and the solid render's voxel raymarcher (the {@link setSurfaceParams}
   * push-to-both pattern, exactly like {@link setFogDensity}), then
   * re-derives the points explorer's fog color ({@link applyFogColor}) —
   * the tint applies AFTER the backdrop-midpoint derivation, so changing
   * background keeps the atmosphere setting meaningful. Strength 0 (the
   * default) is the bit-exact identity in every renderer; the WebGPU
   * compute path reads the stored pair at spec assembly instead.
   */
  setFogTint(tint: [number, number, number], strength: number): void {
    if (
      this.fogTintStrength === strength &&
      this.fogTint[0] === tint[0] &&
      this.fogTint[1] === tint[1] &&
      this.fogTint[2] === tint[2]
    ) {
      return;
    }
    this.fogTint = [tint[0], tint[1], tint[2]];
    this.fogTintStrength = strength;
    this.renderNeeded = true;
    for (const material of [
      this.surface.surfaceMaterial,
      this.surface.surfaceMaterial4,
      this.voxelMaterial,
    ]) {
      const u = material.uniforms;
      (u.uFogTint.value as THREE.Vector3).set(...tint);
      u.uFogTintStrength.value = strength;
    }
    this.applyFogColor();
  }

  /**
   * Re-derive the points explorer's fog color: the backdrop midpoint
   * (fogged points veil toward what's actually behind them),
   * then the fog tint lerped on top — the tint applies AFTER
   * the midpoint derivation, so changing background keeps the atmosphere
   * setting meaningful. Strength 0 leaves the midpoint untouched.
   */
  private applyFogColor(): void {
    const mean =
      this.backdropImageActive && this.backdropImage !== null
        ? this.backdropImageMean
        : backgroundMeanColor(
            this.backdrop,
            this.backgroundShapeSpecForImage(
              this.viewportWidth,
              this.viewportHeight,
            ),
          );
    this.fog.color.setRGB(
      ...pointsFogColor(mean, this.fogTint, this.fogTintStrength),
    );
  }

  /**
   * Set the balloon tint — `tint` an rgb01 tuple, `strength` its
   * 0..1 blend weight; see state.ts's `AppState` fields for what they mean.
   * ONE setter feeds every balloon renderer: the explorer echo
   * (balloonEchoMaterial's uEchoTint/uEchoTintStrength) and the surface
   * balloon (packSurfaceBalloonTint on BOTH surfaceMaterial and
   * surfaceMaterial4) plus Solid's query-space volume arm
   * (packVoxelBalloonTint), unconditionally — the uniform objects exist on
   * every material regardless of which arm is compiled —
   * the {@link setBalloonEchoRadius}/{@link setSurfaceBalloonRadius}
   * "one balloon, two renderers" precedent applied to color instead of
   * size. The compute path needs nothing beyond the field update +
   * renderNeeded: frame specs re-derive the pair from these stored fields
   * at every assembly, exactly {@link setSurfaceBalloonRadius}'s own
   * live-pose discipline ("frame specs re-derive the balloon block from
   * the stored rMult at every assembly"). Strength 0 (the default) is the
   * bit-exact identity in every renderer and both dimensions.
   */
  setBalloonTint(tint: [number, number, number], strength: number): void {
    if (
      this.balloonTintStrength === strength &&
      this.balloonTint[0] === tint[0] &&
      this.balloonTint[1] === tint[1] &&
      this.balloonTint[2] === tint[2]
    ) {
      return;
    }
    this.balloonTint = [tint[0], tint[1], tint[2]];
    this.balloonTintStrength = strength;
    this.renderNeeded = true;
    const u = this.balloonEchoMaterial.uniforms;
    (u.uEchoTint.value as THREE.Vector3).set(...tint);
    u.uEchoTintStrength.value = strength;
    packSurfaceBalloonTint(
      this.surface.surfaceMaterial,
      this.balloonTint,
      strength,
    );
    packSurfaceBalloonTint(
      this.surface.surfaceMaterial4,
      this.balloonTint,
      strength,
    );
    packVoxelBalloonTint(this.voxelMaterial, this.balloonTint, strength);
  }

  /**
   * Tighten the fog band to bracket the point cloud at the current distance.
   * No-op unless a depth-fading style (depthFade/aerial) is active.
   */
  updateFog(): void {
    this.updateFogFor(this.camera);
  }

  /** Camera-parameterized fog band used by each synchronized Points pane. */
  private updateFogFor(camera: THREE.Camera): void {
    const bounds = this.pointGeometry.boundingSphere;
    const fog = this.scene.fog;
    if (!bounds || bounds.radius === 0 || !(fog instanceof THREE.Fog)) return;

    const { near, far } = fogBand(
      camera.position.distanceTo(bounds.center),
      bounds.radius,
      this.fogDensity,
    );
    fog.near = near;
    fog.far = far;
  }

  /**
   * Re-bracket the camera-depth fade band around the projected 4D cloud — the
   * 4D sibling of {@link updateFog}, sharing its margin and minimum band.
   * Called from {@link render} on every 4D frame (the camera is final by
   * then), so the band is already current whenever the toggle switches the
   * fade on. The radius must be a 4D bounding ball's around uCenter4.xyz —
   * the length of the halfExtents 4-vector plus the pivot's distance from
   * that box's midpoint — because the stored xyz
   * attribute only bounds the UN-rotated projection: once w-extent rotates
   * into view the cloud projects wider, while the 4D ball bounds it at every
   * tumble angle (the same argument as setPoints4's bounding-sphere comment).
   */
  private updateFourDFade(camera: THREE.Camera = this.camera): void {
    const u = this.fourDMaterial.uniforms;
    if (u.uFadeOn.value === 0) return;
    const [hx, hy, hz, hw] = this.fourDHalfExtents;
    const radius = Math.hypot(hx, hy, hz, hw) + this.fourDPivotOffset;
    const c = u.uCenter4.value as THREE.Vector4;
    const camDist = Math.hypot(
      camera.position.x - c.x,
      camera.position.y - c.y,
      camera.position.z - c.z,
    );
    const { near, far } = fogBand(camDist, radius);
    u.uFadeNear.value = near;
    u.uFadeFar.value = far;
  }

  /**
   * Switch the live Points workspace between its original single camera and
   * the synchronized 2×2 placement workspace. This is display state only:
   * no orbit, selection, guide, or point buffer is replaced.
   */
  setPointsViewLayout(layout: PointsViewLayout): void {
    if (layout === this.pointsViewLayout) return;
    this.pointsViewLayout = layout;
    this.renderNeeded = true;
    this.syncProjection();
    this.syncPointsCanvasLabel();
  }

  /** Switch only the three fixed panes between perspective and parallel
   * projection. Current remains the authored perspective camera. */
  setPointsAxisProjection(projection: PointsAxisProjection): void {
    if (projection === this.pointsAxisProjection) return;
    this.pointsAxisProjection = projection;
    this.renderNeeded = true;
    this.syncAxisCameras();
    this.syncPointsCanvasLabel();
  }

  /** Keep the focusable canvas's interaction contract dimensionally honest. */
  private syncPointsCanvasLabel(): void {
    this.canvas.setAttribute(
      "aria-label",
      this.pointsViewLayout === "four"
        ? this.fourDActive
          ? `Four-view 4D fractal workspace. Fixed X, Y, and Z axis views use ${this.pointsAxisProjection} projection and are followed by the adjustable perspective Current view. Edit transforms in the controls panel; only Current accepts view gestures. Camera keys control Current. Shift with arrows or Page Up and Page Down turns the fourth-dimension view, and the bracket keys move the w slice.`
          : `Four-view fractal placement workspace. Fixed X, Y, and Z axis views use ${this.pointsAxisProjection} projection and are followed by the adjustable perspective Current view. Drag a selected transform in any view; camera keys and camera gestures control Current. Arrow keys orbit, plus and minus zoom, and Space pauses or resumes automatic motion.`
        : "Fractal viewpoint. Arrow keys orbit, plus and minus zoom, Space pauses or resumes the automatic motion. In a 4D scene, Shift with arrows or Page Up and Page Down turns the fourth-dimension view, and the bracket keys move the w slice.",
    );
  }

  /**
   * Resolve a browser pointer to the camera and local rectangle that own the
   * gesture. Axis cameras are synchronized here as well as at render time so
   * a press can never race the first repaint after a layout/zoom change.
   */
  pointsInteractionView(
    clientX: number,
    clientY: number,
  ): PointsInteractionView | null {
    const bounds = this.canvas.getBoundingClientRect();
    if (this.pointsViewLayout === "single") {
      return {
        kind: "current",
        camera: this.camera,
        rect: {
          left: bounds.left,
          top: bounds.top,
          width: bounds.width,
          height: bounds.height,
        },
        adjustable: true,
      };
    }

    const scaleX = bounds.width > 0 ? this.viewportWidth / bounds.width : 1;
    const scaleY = bounds.height > 0 ? this.viewportHeight / bounds.height : 1;
    const localX = (clientX - bounds.left) * scaleX;
    const localY = (clientY - bounds.top) * scaleY;
    const viewports = this.livePointsViewports();
    const view = pointsViewportAt(viewports, localX, localY);
    if (!view) return null;
    return this.pointsInteractionViewForKind(view.kind, bounds, viewports);
  }

  /** Re-resolve a latched pane after resize or the panel inset changes. */
  pointsInteractionViewForKind(
    kind: PointsViewportKind,
    bounds = this.canvas.getBoundingClientRect(),
    viewports = this.livePointsViewports(),
  ): PointsInteractionView | null {
    if (this.pointsViewLayout === "single") {
      if (kind !== "current") return null;
      return {
        kind,
        camera: this.camera,
        rect: {
          left: bounds.left,
          top: bounds.top,
          width: bounds.width,
          height: bounds.height,
        },
        adjustable: true,
      };
    }
    const view = viewports.find((candidate) => candidate.kind === kind);
    if (!view) return null;
    this.syncAxisCameras(viewports);
    const scaleX = bounds.width > 0 ? this.viewportWidth / bounds.width : 1;
    const scaleY = bounds.height > 0 ? this.viewportHeight / bounds.height : 1;
    const camera =
      view.kind === "current" ? this.camera : this.axisCamera(view.kind);
    return {
      kind: view.kind,
      camera,
      rect: {
        left: bounds.left + view.left / scaleX,
        top: bounds.top + view.top / scaleY,
        width: view.width / scaleX,
        height: view.height / scaleY,
      },
      adjustable: view.adjustable,
    };
  }

  private livePointsViewports(): readonly PointsViewportRect[] {
    return fourPointsViewports(
      this.viewportWidth,
      this.viewportHeight,
      this.rightInsetPx,
    );
  }

  private axisCamera(
    kind: Exclude<PointsViewportKind, "current">,
  ): THREE.PerspectiveCamera | THREE.OrthographicCamera {
    return this.pointsAxisProjection === "parallel"
      ? this.parallelAxisCameras[kind]
      : this.perspectiveAxisCameras[kind];
  }

  private pointsCameraDistanceToTarget(camera: THREE.Camera): number {
    const pose = this.lastCameraPose;
    return Math.max(
      Math.hypot(
        camera.position.x - (pose?.[3] ?? 0),
        camera.position.y - (pose?.[4] ?? 0),
        camera.position.z - (pose?.[5] ?? 0),
      ),
      1e-6,
    );
  }

  /** Keep fixed directions while sharing the live target, radius and target-
   * plane framing. Parallel uses the Current lens at the target plane, so
   * toggling projection changes convergence without a scale jump. */
  private syncAxisCameras(viewports = this.livePointsViewports()): void {
    const pose = this.lastCameraPose;
    const target = new THREE.Vector3(
      pose?.[3] ?? 0,
      pose?.[4] ?? 0,
      pose?.[5] ?? 0,
    );
    const radius = Math.max(this.camera.position.distanceTo(target), 1e-6);
    const zoom = Math.max(this.camera.zoom, 1e-6);
    const halfHeight =
      (radius * Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5))) /
      zoom;
    for (const kind of ["x", "y", "z"] as const) {
      const viewport = viewports.find((view) => view.kind === kind);
      const aspect = viewport
        ? viewport.width / Math.max(viewport.height, 1)
        : 1;
      const perspective = this.perspectiveAxisCameras[kind];
      perspective.fov = this.camera.fov;
      perspective.near = this.camera.near;
      perspective.far = this.camera.far;
      perspective.aspect = aspect;
      perspective.zoom = this.camera.zoom;
      perspective.clearViewOffset();

      const parallel = this.parallelAxisCameras[kind];
      parallel.left = -halfHeight * aspect;
      parallel.right = halfHeight * aspect;
      parallel.top = halfHeight;
      parallel.bottom = -halfHeight;
      parallel.near = this.camera.near;
      parallel.far = this.camera.far;
      parallel.zoom = 1;

      for (const camera of [perspective, parallel]) {
        camera.position.copy(target);
        if (kind === "x") camera.position.x += radius;
        else if (kind === "y") camera.position.y += radius;
        else camera.position.z += radius;
        camera.lookAt(target);
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
      }
    }
  }

  /**
   * Reserve `px` of the right edge for the panel overlay — see
   * {@link rightInsetPx}. Values are clamped so at least half the viewport
   * stays visible; 0 restores the plain full-canvas projection.
   */
  setRightInset(px: number): void {
    const clamped = Math.max(0, Math.min(px, this.viewportWidth * 0.5));
    if (clamped === this.rightInsetPx) return;
    this.rightInsetPx = clamped;
    if (this.pointsViewGrid) {
      this.pointsViewGrid.style.right = `${String(Math.floor(clamped))}px`;
    }
    this.renderNeeded = true;
    this.syncProjection();
  }

  /**
   * Point the projection at the visible (non-panel) region: `aspect` is the
   * visible region's, and the view offset extends the render across the full
   * canvas (a sub-view wider than the "full" image is exactly how Three.js
   * expresses that). With no inset this is the ordinary full-canvas
   * projection.
   */
  private syncProjection(): void {
    const width = this.viewportWidth;
    const height = this.viewportHeight;
    const visible = width - this.rightInsetPx;
    if (this.pointsViewLayout === "four") {
      const current = this.livePointsViewports().find(
        (view) => view.kind === "current",
      );
      this.camera.aspect = current
        ? current.width / Math.max(current.height, 1)
        : visible / height;
      this.camera.clearViewOffset();
    } else if (this.rightInsetPx > 0) {
      this.camera.aspect = visible / height;
      this.camera.setViewOffset(visible, height, 0, 0, width, height);
    } else {
      this.camera.aspect = visible / height;
      this.camera.clearViewOffset();
    }
    this.camera.updateProjectionMatrix();
    this.placeFlameBackdrop();
  }

  resize(width: number, height: number): void {
    this.renderNeeded = true;
    this.viewportWidth = width;
    this.viewportHeight = height;
    // A radial vignette's SCALE is derived from the viewport's own
    // aspect (backgroundRadialScale), so a resize that changes that aspect
    // must repaint the backdrop canvas and re-push uBgScale even though
    // neither the stops nor the shape KIND moved — linear has no such
    // dependency and this is a no-op for it.
    this.refreshBackgroundShapeForViewport();
    // A resize deliberately does NOT clear {@link solidCapturePxCostMs}:
    // the field is per-PIXEL, so the pixel count is already the
    // prediction's own multiplier, and the aspect's re-apportioning of
    // rays between the volume and the background is second order beside
    // it. Same argument as the pose site.
    this.syncProjection();
    this.renderer.setSize(width, height);
    this.composer.setSize(width, height);
    // Re-read the LIVE devicePixelRatio: browser zoom and a
    // monitor move change it and fire this resize, but three derives the
    // drawing buffer from its STORED ratio — without this the app renders
    // persistently soft on a denser display (or wastefully oversampled on
    // a sparser one) until a Save-PNG or governor rung change happens to
    // re-apply it. Equality-guarded: three's setPixelRatio
    // re-runs setSize unconditionally, so an unguarded re-apply paid the
    // whole renderer+composer resize path twice per event through every
    // ordinary drag-resize where the ratio never moved.
    const ratio = this.basePixelRatio() * this.resolutionScale;
    if (ratio !== this.renderer.getPixelRatio()) {
      this.applyPixelRatio(ratio);
    } else {
      this.syncBufferDependents();
    }
  }

  /**
   * Re-derive everything sized from the PHYSICAL drawing buffer — the EDL
   * target/resolution and the three shader-point half-height uniforms —
   * after anything that changes that buffer: a viewport resize or an
   * adaptive pixel-ratio change ({@link setResolutionScale}).
   */
  private syncBufferDependents(): void {
    const buffer = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.edlTarget.setSize(buffer.x, buffer.y);
    this.edlResolution.set(buffer.x, buffer.y);
    this.dofMaterial.uniforms.uHalfHeight.value = buffer.y * 0.5;
    this.fourDMaterial.uniforms.uHalfHeight.value = buffer.y * 0.5;
    this.balloonEchoMaterial.uniforms.uHalfHeight.value = buffer.y * 0.5;
  }

  /**
   * The pixel ratio before adaptive scaling: the device's, capped at 2 —
   * beyond that the extra pixels cost more than the sharpness they add.
   */
  private basePixelRatio(): number {
    return Math.min(window.devicePixelRatio, 2);
  }

  /**
   * Scale the rendering resolution: the effective pixel ratio
   * becomes `basePixelRatio() * scale`, shrinking the drawing buffer, the
   * glow composer chain, and the EDL target together — the point sizes'
   * buffer-height uniforms follow, so points keep their on-screen size and
   * the frame just softens. Clamped to [0.25, 1]; 1 restores native
   * resolution. Exports and the flame render target are NOT scaled — see
   * {@link withFullResolution} and {@link flameRenderSize}.
   */
  setResolutionScale(scale: number): void {
    const clamped = Math.max(0.25, Math.min(1, scale));
    if (clamped === this.resolutionScale) return;
    this.resolutionScale = clamped;
    this.applyPixelRatio(this.basePixelRatio() * clamped);
  }

  /**
   * Point the renderer, composer chain, and buffer-sized dependents (EDL
   * target, point-size uniforms) at a new effective pixel ratio — the shared
   * tail of {@link setResolutionScale} and {@link withPixelRatio}. Marks the
   * frame dirty so the next live frame repaints at whatever ratio is left in
   * effect.
   */
  private applyPixelRatio(ratio: number): void {
    this.renderNeeded = true;
    this.renderer.setPixelRatio(ratio);
    this.composer.setPixelRatio(ratio);
    this.syncBufferDependents();
  }

  /**
   * A multi-frame export's held ratio (the motion clip), or null while the
   * buffer runs at the live ratio. Only one holder exists at a time — a
   * motion clip and the synchronous captures cannot overlap (the clip
   * refuses while another export runs) — so one nullable scalar is the whole
   * state.
   */
  private exportFramesRatio: number | null = null;

  /**
   * Raise the drawing buffer to a still export's pixel ratio and HOLD it
   * there across a multi-frame capture (the motion-clip export), so every
   * frame the encoder reads is rendered at the chosen Capture size —
   * {@link withPixelRatio}'s export discipline stretched over a run instead
   * of one synchronous readback. The encoder is created from the canvas
   * AFTER this returns, so its dimensions are the elevated buffer's; the
   * ratio is the same one {@link exportSize} names, clamped to the device
   * ceilings. A run whose live ratio already matches is a no-op held at
   * null. End with {@link endExportFrames}; the live buffer must not stay
   * elevated past the run.
   */
  beginExportFrames(exportScale: number): void {
    if (this.exportFramesRatio !== null) return;
    const ratio = this.exportPixelRatio(exportScale);
    const live = this.basePixelRatio() * this.resolutionScale;
    if (ratio === live) return;
    this.exportFramesRatio = ratio;
    this.applyPixelRatio(ratio);
  }

  /**
   * Restore the live pixel ratio after {@link beginExportFrames}. Reads the
   * CURRENT resolution scale, so a run that ended through any exit path
   * (stop, error, the run's own finally) lands the buffer back where the
   * adaptive governor left it.
   */
  endExportFrames(): void {
    if (this.exportFramesRatio === null) return;
    this.exportFramesRatio = null;
    this.applyPixelRatio(this.basePixelRatio() * this.resolutionScale);
  }

  /**
   * Run a synchronous render-and-read at an explicit pixel ratio: exports
   * are keepsakes, and they shouldn't inherit whatever transient downscale
   * the adaptive governor happens to be at — and a hi-res export
   * renders ABOVE the live ratio the same way. No-op when the live
   * ratio already matches; the next live frame re-renders at the restored
   * ratio, so nothing soft (or giant) ever reaches the screen.
   */
  private withPixelRatio<T>(ratio: number, readback: () => T): T {
    return this.withoutLightGuides(() => {
      const live = this.basePixelRatio() * this.resolutionScale;
      if (ratio === live) return readback();
      this.applyPixelRatio(ratio);
      try {
        return readback();
      } finally {
        this.applyPixelRatio(live);
      }
    });
  }

  /**
   * The effective pixel ratio for a still export at `exportScale` × the
   * screen resolution: the base ratio times the requested
   * multiple, clamped so the resulting drawing buffer's long side fits both
   * the device's texture ceiling (the EDL/composer targets and the flame
   * display texture are all textures) and {@link EXPORT_MAX_LONG_SIDE} —
   * and never below the base ratio, so an export is never softer than the
   * screen.
   */
  private exportPixelRatio(exportScale: number): number {
    const base = this.basePixelRatio();
    const longSide = Math.max(this.viewportWidth, this.viewportHeight) * base;
    const maxSide = Math.min(
      this.renderer.capabilities.maxTextureSize,
      EXPORT_MAX_LONG_SIDE,
    );
    return base * Math.max(1, Math.min(exportScale, maxSide / longSide));
  }

  render(): void {
    this.renderExplorer();
    this.paintVeil();
  }

  private renderExplorer(): void {
    this.renderNeeded = false;
    if (this.pointsViewLayout === "four") {
      this.renderFourPointsViews();
      return;
    }
    // The 4D projection always keeps its dedicated additive material. Glow
    // adds the same bloom composer the flat glow uses after the material has
    // drawn its soft HDR sprites; DOF derives focus and camera-depth blur in
    // that material itself. Aerial and EDL intentionally fall through to a
    // plain render: coloured haze is not additive-layer-safe, and an EDL
    // depth target cannot retain several w-layers at one projected pixel.
    // The independent camera-depth fade is also part of the 4D material.
    if (this.fourDActive) {
      this.updateFourDFade();
      if (this.renderStyle === "glow") {
        this.composer.render();
      } else {
        if (this.renderStyle === "dof") this.focusDof(true);
        this.renderer.render(this.scene, this.camera);
      }
      this.renderSurfaceLightGuides(this.camera, this.viewportHeight);
      return;
    }
    switch (this.renderStyle) {
      case "glow":
        this.composer.render();
        break;
      case "dof":
        this.focusDof(false);
        this.renderer.render(this.scene, this.camera);
        break;
      case "edl":
        this.renderEdl();
        break;
      default:
        this.renderer.render(this.scene, this.camera);
    }
    this.renderSurfaceLightGuides(this.camera, this.viewportHeight);
  }

  /**
   * Render the shared scene graph through X/Y/Z fixed cameras and the normal
   * user camera. Full-screen post-processors (Bloom and EDL) intentionally do
   * not run here: their render targets and screen-space kernels span the
   * whole canvas and would bleed across pane boundaries. Their underlying
   * point materials remain active, yielding a stable placement preview; the
   * unchanged single view and saved-image captures retain the authored full
   * effect.
   */
  private renderFourPointsViews(): void {
    const viewports = this.livePointsViewports();
    this.syncAxisCameras(viewports);
    const renderer = this.renderer;

    // Paint the authored backdrop across the whole canvas first, including
    // the strip beneath the translucent desktop panel. Each subsequent
    // render clears only its own scissored cell with that same scene backdrop
    // before drawing the one shared set of points/guides.
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, this.viewportWidth, this.viewportHeight);
    this.backdropQuad.render(renderer);
    renderer.setScissorTest(true);
    const nativePointMaterials = [
      this.baseMaterial,
      this.discMaterial,
      this.glowMaterial,
      this.replayCursor.material as THREE.PointsMaterial,
    ];
    const nativePointSizes = nativePointMaterials.map(
      (material) => material.size,
    );
    try {
      for (const view of viewports) {
        if (view.width <= 0 || view.height <= 0) continue;
        const camera =
          view.kind === "current" ? this.camera : this.axisCamera(view.kind);
        const bottom = this.viewportHeight - view.top - view.height;
        renderer.setViewport(view.left, bottom, view.width, view.height);
        renderer.setScissor(view.left, bottom, view.width, view.height);
        // Three's built-in perspective attenuation uses the full render
        // target height, not the active viewport height. Counter-scale its
        // authored CSS-pixel size so half-height panes match Single exactly.
        // Orthographic projection skips Three's attenuation entirely, so its
        // separate factor reproduces that same target-plane pixel size.
        const pointScale =
          camera instanceof THREE.OrthographicCamera
            ? view.height / (2 * this.pointsCameraDistanceToTarget(camera))
            : view.height / Math.max(this.viewportHeight, 1);
        nativePointMaterials.forEach((material, index) => {
          material.size = nativePointSizes[index] * pointScale;
        });
        this.preparePointsCamera(camera, view.height);
        renderer.render(this.scene, camera);
        this.renderSurfaceLightGuides(camera, view.height);
      }
    } finally {
      nativePointMaterials.forEach((material, index) => {
        material.size = nativePointSizes[index];
      });
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, this.viewportWidth, this.viewportHeight);
      this.preparePointsCamera(this.camera, this.viewportHeight);
    }
  }

  /** Push the camera-dependent shared fog/point uniforms before one pane. */
  private preparePointsCamera(camera: THREE.Camera, cssHeight: number): void {
    this.updateFogFor(camera);
    if (this.fourDActive) this.updateFourDFade(camera);
    if (this.renderStyle === "dof") this.focusDof(this.fourDActive, camera);
    const halfHeight = cssHeight * this.renderer.getPixelRatio() * 0.5;
    const orthographic = camera instanceof THREE.OrthographicCamera ? 1 : 0;
    const parallelPointScale =
      halfHeight / this.pointsCameraDistanceToTarget(camera);
    for (const material of [
      this.dofMaterial,
      this.fourDMaterial,
      this.balloonEchoMaterial,
    ]) {
      material.uniforms.uHalfHeight.value = halfHeight;
      material.uniforms.uOrthographic.value = orthographic;
      material.uniforms.uParallelPointScale.value = parallelPointScale;
    }
  }

  /**
   * Render one frame at the export resolution (`exportScale` × the
   * screen buffer, device-clamped — see {@link exportPixelRatio}) and read it
   * back as an encoded PNG. Renders synchronously right before the read so
   * the drawing buffer is still intact (the renderer runs without
   * `preserveDrawingBuffer`, so a frame from the rAF loop would already be
   * gone); `canvas.toBlob` snapshots the bitmap synchronously at call time
   * and only ENCODES async, so neither the cleared buffer nor the restored
   * live ratio can race the result. Works for every render style since each
   * paints the canvas. Resolves `null` if the browser refuses the encode.
   */
  captureFrame(exportScale = 1): Promise<ExportImage | null> {
    return this.withPixelRatio(this.exportPixelRatio(exportScale), () =>
      this.withCenteredProjection(() => {
        this.render();
        return exportImageFrom(this.renderer.domElement);
      }),
    );
  }

  /**
   * Run a synchronous render-and-read with the panel inset lifted:
   * exports and thumbnails should compose the fractal centered in the full
   * frame, not shifted for an overlay the image doesn't contain. Restores
   * the inset projection afterwards AND, by default, marks the frame dirty:
   * the render paths clear {@link renderNeeded} before painting, so a
   * centered frame a readback painted onto the canvas would otherwise STAY
   * on screen for a parked camera — render-on-demand only repaints on an
   * invalidation, and a capture must supply its own. `invalidate: false` is
   * for readbacks that only ASSEMBLE capture state under the centered
   * camera and never paint the live canvas (the compute export's band
   * specs, the WebGL capture's job arm): for those the latch is a phantom
   * pose change that hands the surface tier a full re-settle for a
   * byte-identical canvas.
   */
  private withCenteredProjection<T>(readback: () => T, invalidate = true): T {
    const inset = this.rightInsetPx;
    const layout = this.pointsViewLayout;
    const lightGuides = this.surfaceLightGuidesVisible;
    if (inset === 0 && layout === "single" && !lightGuides) return readback();
    this.rightInsetPx = 0;
    // Four-up is editing workspace chrome. Captures/thumbnails keep their
    // established contract: the authored Current camera as one labeled-free
    // image, never an HTML-label-free mosaic.
    this.pointsViewLayout = "single";
    this.surfaceLightGuidesVisible = false;
    this.syncProjection();
    try {
      return readback();
    } finally {
      this.rightInsetPx = inset;
      this.pointsViewLayout = layout;
      this.surfaceLightGuidesVisible = lightGuides;
      this.syncProjection();
      if (invalidate) this.renderNeeded = true;
    }
  }

  /**
   * Read the current display back as a small JPEG data URL — the thumbnail
   * source for the saved-scene collection. `mode` picks the source
   * the way the Save-PNG export does: `"points"` renders the live
   * explorer scene, `"solid"` re-marches the voxel volume, both with the
   * same synchronous-render-then-read trick as {@link captureFrame} (the
   * renderer runs without `preserveDrawingBuffer`); `"flame"` reads the
   * flame canvas, whose zero-hit pixels are transparent — the unconditional
   * black underlay in the downscale is what {@link captureFlameFrame}'s
   * composite does, a no-op for the opaque WebGL canvas. Downsamples to at
   * most `maxDim` px on the long side and JPEG-compresses, so a whole
   * collection of thumbnails stays well within the localStorage budget.
   *
   * CENTERED IN EVERY MODE, whatever the panel covers. An arm that draws for
   * the thumbnail draws the centered view; one that keeps the frame already
   * on screen (Glass, a finished Surface) takes the part beside the panel,
   * which has the subject in its middle.
   * Returns `""` when a 2D context is unavailable — the collection treats an
   * empty thumbnail as "no image" and renders a placeholder card.
   */
  captureThumbnail(
    mode: "points" | "flame" | "solid" | "surface" | "glass" = "points",
    maxDim = 160,
  ): string {
    return this.withoutLightGuides(() => this.readThumbnail(mode, maxDim));
  }

  private readThumbnail(
    mode: "points" | "flame" | "solid" | "surface" | "glass",
    maxDim: number,
  ): string {
    if (mode === "flame") {
      // A flame canvas that never received an image is 0×0, and drawImage
      // would throw on it; "" is the collection's own "no image" value.
      // (main.ts prefers the explorer capture during the first-frame gap,
      // so this is belt-and-braces.) The wrapper places a generated backdrop,
      // as in captureFlameFrame.
      return this.flameCanvas.width > 0
        ? this.withCenteredProjection(
            () =>
              thumbnailFrom(
                this.flameCanvas,
                maxDim,
                this.backdrop,
                this.backdropShape,
                "screen",
                this.backdropImageActive ? this.backdropCanvas : null,
              ),
            false,
          )
        : "";
    }
    /** A frame drawn for the screen, without the part behind the panel. */
    const besidePanel = (frame: HTMLCanvasElement): string =>
      thumbnailFrom(
        frame,
        maxDim,
        this.backdrop,
        this.backdropShape,
        "source-over",
        null,
        1 - this.rightInsetPx / this.viewportWidth,
      );
    if (mode === "glass") return besidePanel(this.flameCanvas);
    if (mode === "surface" && this.surface.surfaceComputeActive) {
      // A compute session's thumbnail re-presents the last traced frame —
      // a projection-independent blit, so the centered wrapper has nothing
      // to lift and its capture invalidation would only hand
      // the surface tier a phantom pose change: a full preview plus
      // supersampled settle re-run for a byte-identical canvas after every
      // ★ save. Tracing here would be renderSurface's
      // fold-GLSL path, which a compute session deliberately never
      // compiles. Only the not-yet-presented fallback paints the
      // (projection-dependent) explorer cloud, and that path takes the
      // wrapper like every other painting arm.
      if (this.surface.representSurfaceComputeFrame()) {
        return besidePanel(this.renderer.domElement);
      }
      return this.withCenteredProjection(() => {
        this.render();
        return thumbnailFrom(
          this.renderer.domElement,
          maxDim,
          this.backdrop,
          this.backdropShape,
        );
      });
    }
    if (
      mode === "surface" &&
      !this.surface.surfaceCaptureBusy &&
      this.surface.surfaceRayCensus !== null
    ) {
      // A settled WebGL session's thumbnail is the SETTLED MEAN
      // re-presented, never a fresh one-pass drain. The synchronous
      // re-trace below predates the supersampled settle: it re-presents a
      // 1-sample frame over the pane's N-sample mean — visibly grainier,
      // with no invalidation to heal it when the centered wrapper is a
      // no-op (inset 0) — and its begin-frame abandon trio would kill an
      // in-flight settle outright. This is the compute arm's own
      // discipline one engine over (see its branch above): a
      // projection-independent blit of the frame the pane already shows,
      // so the canvas stays byte-identical across a ★ save and no phantom
      // re-settle is handed to the tier. The census is the currency gate:
      // non-null exactly while the pane's settled evidence is current
      // (every superseding invalidation lands in abandonSurfaceSettle),
      // so a stale mean — a save taken mid-preview or before pass 0 has
      // folded — falls through to the trace, which still draws the pose
      // the mean doesn't cover.
      this.surface.presentSettledSurface();
      return besidePanel(this.renderer.domElement);
    }
    return this.withCenteredProjection(() => {
      if (mode === "solid") this.renderSolid();
      else if (mode === "surface") {
        // Tracing is the WebGL session's own full-tier drain, blitted
        // centered onto the live canvas — a painting arm, so the wrapper's
        // invalidation is load-bearing here.
        try {
          this.surface.renderSurface();
        } catch (err) {
          // A save-to-collection must never freeze the tab for a
          // monster pose's full-tier trace: when the cost
          // ceiling refuses, the explorer render is the honest
          // fallback — the compute branch's own stance — and the
          // dirty flag makes the next live tick re-preview the
          // surface over it.
          if (!(err instanceof SurfaceCaptureCostError)) throw err;
          this.renderNeeded = true;
          this.render();
        }
      } else this.render();
      return thumbnailFrom(
        this.renderer.domElement,
        maxDim,
        this.backdrop,
        this.backdropShape,
      );
    });
  }

  /**
   * Physical pixel size of the drawing buffer (accounts for
   * `devicePixelRatio`) — the resolution a flame render should target so it
   * matches what is currently on screen 1:1. A hi-res export session passes
   * its `exportScale` so the WHOLE flame accumulation runs at the export
   * size (the converging on-screen image IS the export);
   * clamped like every export (see {@link exportPixelRatio}) so the display
   * texture stays under the device ceiling — main.ts additionally clamps
   * to the flame accumulation-memory budget.
   */
  flameRenderSize(exportScale = 1): { width: number; height: number } {
    // Deliberately NOT the live drawing buffer: the adaptive governor may
    // have that scaled down under load, but a flame render is a converging
    // still — its quality shouldn't inherit a transient live-cloud
    // slowdown. Floor matches how the renderer itself derives the buffer
    // from a pixel ratio.
    const ratio = this.exportPixelRatio(exportScale);
    return {
      width: Math.floor(this.viewportWidth * ratio),
      height: Math.floor(this.viewportHeight * ratio),
    };
  }

  /** Viewport-shaped worker raster for the decorative backdrop. The long
   * side is capped independently of DPR: the fixed 256px display texture is
   * intentionally low-detail and the worker must stay cheap on 4K screens. */
  flameBackdropRenderSize(maxSide = BACKDROP_CANVAS_PX): {
    width: number;
    height: number;
  } {
    const scale = Math.min(
      1,
      maxSide / Math.max(this.viewportWidth, this.viewportHeight, 1),
    );
    return {
      width: Math.max(1, Math.round(this.viewportWidth * scale)),
      height: Math.max(1, Math.round(this.viewportHeight * scale)),
    };
  }

  /**
   * The current camera's combined `projection * view` matrix, row-major and
   * flattened to plain numbers (see `flame.ts`'s `Mat4`) — the boundary
   * across which the camera crosses from the Three.js layer into the
   * dependency-free `src/fractal/` core. Snapshotting this once and not
   * calling {@link applyCamera} again is what "freezes the camera" for a
   * flame render.
   *
   * ALWAYS THE CENTERED FULL-CANVAS VIEW, never the panel's or a four-up
   * pane's: Save PNG, the Collection and a motion clip keep the very image
   * this draws. The panel only slides it on screen ({@link renderFlame}).
   * The generated backdrop is drawn from the same matrix and placed the same
   * way ({@link flameBackdropWindow}).
   *
   * `updateMatrixWorld` is called explicitly first so this is correct
   * regardless of whether a normal render has already happened this frame
   * (Three.js otherwise only refreshes a camera's world/inverse matrices as
   * a side effect of rendering).
   */
  flameProjectionMatrix(): Mat4 {
    const { fov, near, far, zoom } = this.camera;
    // Three's own arithmetic, so this equals the live projection to the last
    // bit whenever nothing is inset.
    const centered = new THREE.PerspectiveCamera(
      fov,
      this.viewportWidth / this.viewportHeight,
      near,
      far,
    );
    centered.zoom = zoom;
    centered.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    const combined = centered.projectionMatrix.multiply(
      this.camera.matrixWorldInverse,
    );
    // Matrix4.elements is column-major (WebGL convention); .transpose() before
    // reading it sequentially gives the row-major flattening flame.ts expects.
    return Array.from(combined.transpose().elements);
  }

  /**
   * Snapshot the Points balloon echo's sphere for a flame accumulation, at
   * the current 4D pose (the worker re-poses it as the rotor moves).
   * Returning the already-built {@link Balloon} keeps
   * the histogram backend on the same raw-radius / margined-rho convention
   * as every other balloon arm without exposing Three.js objects across the
   * worker boundary. `null` only before the first cloud has landed.
   */
  flameBalloon(radiusMultiple: number): Balloon | null {
    const sphere = this.balloonSphere();
    return sphere && buildBalloonFromBall(sphere, radiusMultiple);
  }

  /**
   * Upload a Flame or Glass image (RGBA bytes, row 0 = top). Glass changes
   * resolution between moving and settled frames. WebGL texture storage
   * keeps its allocated dimensions, so resize the canvas and replace its
   * texture together. The quad scales each new texture to fill the view.
   */
  setFlameImage(
    image: Uint8ClampedArray<ArrayBuffer>,
    width: number,
    height: number,
  ): void {
    this.renderNeeded = true;
    if (
      this.flameCanvas.width !== width ||
      this.flameCanvas.height !== height
    ) {
      this.flameTexture.dispose();
      this.flameCanvas.width = width;
      this.flameCanvas.height = height;
      this.flameTexture = flameCanvasTexture(this.flameCanvas);
      this.flameMaterial.map = this.flameTexture;
    }
    this.flameCtx.putImageData(new ImageData(image, width, height), 0, 0);
    this.flameTexture.needsUpdate = true;
  }

  /**
   * Render the backdrop quad, then the flame quad screen-blended over it
   * (see the flame material's blending doc in the constructor) —
   * used in place of {@link render} while a flame render is active, so the
   * (frozen) 3D scene never draws. autoClear is suspended for the second
   * draw: the flame quad renders through its own pass, which would
   * otherwise clear the backdrop it is meant to composite over.
   *
   * The image is the centered view ({@link flameProjectionMatrix}); an open
   * panel slides it, with the backdrop, clear of the panel. By whole device
   * pixels, so the picture is moved and never resampled.
   */
  renderFlame(): void {
    this.renderNeeded = false;
    this.renderer.setRenderTarget(null);
    this.backdropQuad.render(this.renderer);
    const { x: width } = this.renderer.getDrawingBufferSize(DRAW_SIZE);
    this.flameTexture.offset.x =
      Math.round(this.liveWindow().left * width) / width;
    const autoClear = this.renderer.autoClear;
    this.renderer.autoClear = false;
    this.flameQuad.render(this.renderer);
    this.renderer.autoClear = autoClear;
    this.paintVeil();
  }

  /** Present the opaque Glass frame with its own rendered surroundings. It
   * was traced for the live view, panel and all, so it is never slid. */
  renderGlass(): void {
    this.renderNeeded = false;
    this.renderer.setRenderTarget(null);
    this.flameTexture.offset.x = 0;
    const blending = this.flameMaterial.blending;
    this.flameMaterial.blending = THREE.NoBlending;
    try {
      this.flameQuad.render(this.renderer);
    } finally {
      this.flameMaterial.blending = blending;
    }
    this.paintVeil();
  }

  /**
   * Lay the timeline dip's veil ({@link LegDipVeil}, leg-dip.ts) over every
   * canvas paint from now on, or lift it (`null`, which also frees the held
   * frame). Takes effect on the next paint.
   */
  setVeil(veil: LegDipVeil | null): void {
    const was = this.veil;
    this.veil = veil;
    // A translucent veil shows the frame under it, so each new mix needs
    // that frame presented again; an opaque one is laid on its own
    // ({@link finishVeilFrame}). Lifting it repaints what it covered.
    if ((veil !== null && veil.alpha < 1) || (veil === null && was !== null)) {
      this.repaintOverlay();
    }
    if (veil === null) {
      this.veilStill?.dispose();
      this.veilStill = null;
      (this.veilStillQuad.material as THREE.MeshBasicMaterial).map = null;
    }
  }

  /** The dip's veil the next paint lays, or null (the gate's probe). */
  get veilShown(): LegDipVeil | null {
    return this.veil === null ? null : { ...this.veil };
  }

  /** Whether a dip's veil hides the whole canvas: nothing under it shows. */
  get veilOpaque(): boolean {
    return this.veil !== null && this.veil.alpha >= 1;
  }

  /**
   * Hold what the canvas shows now as the dip's still. The caller has just
   * re-presented the departure's frame in this same task
   * ({@link presentSurfaceComposite}, {@link renderFlame}): the renderer
   * runs without `preserveDrawingBuffer`, so only a paint made in this task
   * is still there to copy. False when the copy could not be sized.
   */
  captureVeilStill(): boolean {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const width = Math.floor(size.x);
    const height = Math.floor(size.y);
    if (width < 1 || height < 1) return false;
    const material = this.veilStillQuad.material as THREE.MeshBasicMaterial;
    let still = this.veilStill;
    if (
      still === null ||
      still.image.width !== width ||
      still.image.height !== height
    ) {
      still?.dispose();
      still = new THREE.FramebufferTexture(width, height);
      // A buffer the resolution governor resizes mid-dip stretches the
      // still; linear keeps that smooth.
      still.minFilter = THREE.LinearFilter;
      still.magFilter = THREE.LinearFilter;
      this.veilStill = still;
      material.map = still;
      material.needsUpdate = true;
    }
    this.renderer.setRenderTarget(null);
    this.renderer.copyFramebufferToTexture(still);
    return true;
  }

  /**
   * The end of a frame's paints. A frame that painted nothing leaves the
   * canvas as it was, so an OPAQUE veil (fading out, or waiting) is laid
   * here on its own: the frame shows its new mix whatever is underneath.
   * A translucent veil (fading in) needs the frame under it repainted, so
   * it waits for the next paint rather than darkening a cleared buffer.
   */
  finishVeilFrame(): void {
    const veil = this.veil;
    if (veil && !this.veilPainted && veil.alpha >= 1) {
      this.paintVeil();
    }
    this.veilPainted = false;
  }

  /** Lay the veil over what the canvas holds now. Every canvas paint ends
   * here, so a frame presented by any engine, at any time, carries it. */
  private paintVeil(): void {
    const veil = this.veil;
    // Falsy, not null: a scene some tests assemble without the constructor
    // has no veil field at all.
    if (!veil) return;
    const renderer = this.renderer;
    renderer.setRenderTarget(null);
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    try {
      (this.veilBackdropQuad.material as THREE.MeshBasicMaterial).opacity =
        veil.alpha;
      this.veilBackdropQuad.render(renderer);
      // The still only ever mixes in while the veil is opaque (leg-dip.ts).
      if (veil.still > 0 && this.veilStill !== null) {
        (this.veilStillQuad.material as THREE.MeshBasicMaterial).opacity =
          veil.still * veil.alpha;
        this.veilStillQuad.render(renderer);
      }
    } finally {
      renderer.autoClear = autoClear;
    }
    this.veilPainted = true;
  }

  /**
   * Save-PNG source while a flame render is active. Screen-composites the
   * flame canvas over the scene backdrop gradient — the same
   * `flame + bg·(1 − flame)` blend {@link renderFlame} draws (see the flame
   * material's constructor doc), via canvas 2D's own "screen" operation, so
   * the exported PNG matches the on-screen appearance for any Background
   * choice. No `exportScale` parameter on purpose: a
   * flame session ACCUMULATES at the export size (see
   * {@link flameRenderSize}), so its canvas already is the export —
   * re-scaling here would only interpolate. It is already centered too; the
   * wrapper is there to place a generated backdrop under it the same way.
   */
  captureFlameFrame(): Promise<ExportImage | null> {
    return this.withCenteredProjection(() => {
      const { width, height } = this.flameCanvas;
      const out = document.createElement("canvas");
      out.width = width;
      out.height = height;
      const ctx = out.getContext("2d");
      if (!ctx) return Promise.resolve(null);
      this.paintCurrentBackdrop(ctx, width, height);
      ctx.globalCompositeOperation = "screen";
      ctx.drawImage(this.flameCanvas, 0, 0);
      return exportImageFrom(out);
    }, false);
  }

  /**
   * Leave the flame render session (a mode switch away from "flame"):
   * shrink the accumulator canvas back to its 1x1 placeholder (see the
   * constructor) and drop the texture's uploaded GPU copy — a flame
   * session ACCUMULATES AT EXPORT SIZE (see {@link setFlameImage} and
   * {@link captureFlameFrame}'s doc), so a 4x export leaves ~132MB of
   * canvas + GPU texture resident for the rest of the page's life once
   * nothing shrinks it back down. Glass shares this presentation canvas.
   * The next {@link setFlameImage}
   * call allocates the texture for the incoming raster and binds it to the
   * quad's material.
   */
  exitFlameSession(): void {
    this.flameCanvas.width = 1;
    this.flameCanvas.height = 1;
    this.flameTexture.dispose();
  }

  /**
   * Upload a freshly packed density volume (RGBA8 bytes from
   * `voxelTextureData`, `size ** 3 * 4` long, x-fastest) so the next
   * {@link renderSolid} call marches it. Re-uses the existing 3D texture
   * when the resolution is unchanged (the common progressive-update case) and
   * rebuilds it otherwise — a `Data3DTexture`'s dimensions are fixed at
   * construction. `maxHierarchy` is transferred with these exact packed bytes;
   * installing both in this one synchronous call keeps progressive snapshots
   * matched. Null deliberately replaces, rather than preserves, an older
   * hierarchy when construction or allocation fell back in the worker.
   * `origin4` is where this grid's pose displays the 4D origin, null in 3D.
   */
  setVoxelGrid(
    data: Uint8Array<ArrayBuffer>,
    size: number,
    boundsMin: Vec3,
    boundsMax: Vec3,
    maxHierarchy: VoxelMaxHierarchy | null,
    origin4: Vec3 | null = null,
  ): void {
    this.renderNeeded = true;
    this.solidOrigin4 = origin4;
    if (this.voxelTexture.image.width !== size) {
      this.voxelTexture.dispose();
      this.voxelTexture = new THREE.Data3DTexture(data, size, size, size);
      configureVoxelTexture(this.voxelTexture);
      this.voxelMaterial.uniforms.uVolume.value = this.voxelTexture;
    } else {
      this.voxelTexture.image.data = data;
      this.voxelTexture.needsUpdate = true;
    }
    this.voxelMaxHierarchyTexture = updateVoxelMaxHierarchyTexture(
      this.voxelMaterial,
      this.voxelMaxHierarchyTexture,
      maxHierarchy?.sourceSize === size ? maxHierarchy : null,
    );
    const u = this.voxelMaterial.uniforms;
    (u.uBoundsMin.value as THREE.Vector3).set(...boundsMin);
    (u.uBoundsSize.value as THREE.Vector3).set(
      boundsMax[0] - boundsMin[0],
      boundsMax[1] - boundsMin[1],
      boundsMax[2] - boundsMin[2],
    );
    u.uTexel.value = 1 / size;
    u.uMarchSteps.value = marchStepsForGrid(size);
    // The finite arm's presentation carrier radius derives from THIS grid's
    // AABB; a grid event moves the bounds (and the reflected copies with
    // them), so re-derive it after every upload while a finite arm is live.
    this.syncVoxelTilingPresentationRadius();
    this.syncSolidBalloonCenterAlpha();
    // A progressive upload can cross (or clear) the centre-density refusal
    // as log normalization converges, so re-answer it on every grid event.
    this.syncSolidBalloonUniforms();
    // Both factors of a solid capture's per-pixel cost just moved: the
    // step count above, and the density that decides where a ray leaves
    // the loop. See {@link solidCapturePxCostMs}.
    this.solidCapturePxCostMs = null;
  }

  /**
   * Push the solid render's lighting/surface settings to the raymarcher.
   * Pure GPU uniforms — live-reactive at full frame rate, no worker restart
   * or re-accumulation for any of them (`resolution`/`iterations`, the
   * accumulation-side params, are the worker's business, not this one's).
   */
  setSolidParams(params: SolidParams): void {
    this.renderNeeded = true;
    this.solidParams = params;
    const u = this.voxelMaterial.uniforms;
    u.uThreshold.value = params.threshold;
    this.solidThreshold = params.threshold;
    u.uAmbient.value = params.ambient;
    (u.uLightDir.value as THREE.Vector3).copy(
      lightDirection(params.lightAzimuth, params.lightElevation),
    );
    this.applySolidPresentation();
    // Threshold is also the centre-density refusal boundary. Raising it can
    // make a previously filled-centre grid safe to invert, and lowering it
    // can refuse one, without any worker round-trip.
    this.syncSolidBalloonUniforms();
    // uThreshold is where both marches stop, so an edit here re-prices
    // every ray. See {@link solidCapturePxCostMs} for why the
    // whole setter clears rather than the threshold alone.
    this.solidCapturePxCostMs = null;
  }

  /** Derive Solid's environment/floor payload from authored look and the
   * neutral presentation sphere retained by the cloud upload. In 3D that is
   * the cloud sphere; in 4D it is the origin/full-radius sphere installed by
   * {@link setPoints4}, stable across rotor and slice edits. */
  private applySolidPresentation(): void {
    const params = this.solidParams;
    if (!params) return;
    packVoxelPresentation(this.voxelMaterial, {
      envLight: params.envLight,
      floor: this.solidFloorSpec(),
    });
  }

  /** Solid's floor payload, null while the floor is off or the cloud has
   * not yet installed its presentation sphere. */
  private solidFloorSpec(): PresentationFloorSpec | null {
    const params = this.solidParams;
    if (!params) return null;
    const sphere = this.solidPresentationSphere;
    const ball =
      params.floorEnabled &&
      this.solidPresentationSphereReady &&
      sphere.radius > 0
        ? {
            center: [sphere.center.x, sphere.center.y, sphere.center.z] as Vec3,
            radius: sphere.radius,
          }
        : null;
    return presentationFloorSpec(ball, {
      pattern: params.floorPattern,
      tileScale: params.floorTileScale,
      emission: params.floorEmission,
      pentagrid: params.floorPentagrid,
      ...(this.solidFloorPaletteAlbedo !== null
        ? { albedo: this.solidFloorPaletteAlbedo }
        : {}),
    });
  }

  /** The floors Solid and Surface are handed right now, for the
   * `?surfacestate` diagnostics probe only. Surface's is the compute
   * session's block while one is live and the WebGL arm's otherwise; null
   * where that renderer draws no floor (off, no ball yet, or a Balloon
   * variant). Solid's ignores Balloon, which hides the floor in-shader. */
  presentationFloors(): {
    solid: PresentationFloorSpec | null;
    surface: SurfaceGroundPlaneSpec | null;
  } {
    return {
      solid: this.solidFloorSpec(),
      surface: this.surface.surfaceComputeActive
        ? this.surface.surfaceComputeGroundPlane
          ? this.surface.surfaceGroundPlaneSpec()
          : null
        : this.surface.surfaceWebglFloorSpec(),
    };
  }

  /**
   * Install or clear the Solid query-space tiling arm. The density volume and
   * the worker are never touched: tiling is pure material state, so edits are
   * live. A finite origin radius also accompanies worker-baked 4D tiling,
   * whose material deliberately has no query fold. Infinite lattices retain
   * their Balloon refusal.
   */
  setVoxelTiling(
    tiling: ResolvedTiling | null,
    finiteOriginRadius: number | null = null,
  ): void {
    this.renderNeeded = true;
    if (tiling && isResolvedLatticeTiling(tiling)) {
      setVoxelBalloon(this.voxelMaterial, null);
    }
    this.solidTilingOriginRadius = finiteOriginRadius;
    installVoxelTiling(this.voxelMaterial, tiling);
    this.syncVoxelTilingPresentationRadius();
    this.syncSolidBalloonCenterAlpha();
    this.syncSolidBalloonUniforms();
  }

  /** Probe the same displayed density the material inverts. A live finite
   * clip can remove an occupied centre without rebuilding its source grid. */
  private syncSolidBalloonCenterAlpha(): void {
    // Resolved with the echo off too: a filled centre disables the checkbox
    // before it is ticked.
    const ball = this.solidBalloonBall();
    if (ball === null) {
      this.solidBalloonCenterAlpha = 0;
      return;
    }
    const u = this.voxelMaterial.uniforms;
    const min = u.uBoundsMin.value as THREE.Vector3;
    const size = u.uBoundsSize.value as THREE.Vector3;
    const tiling = materialVoxelTiling(this.voxelMaterial);
    const image = this.voxelTexture.image;
    this.solidBalloonCenterAlpha = sampleSolidTiledVoxelAlpha(
      image.data as Uint8Array,
      image.width,
      [min.x, min.y, min.z],
      [min.x + size.x, min.y + size.y, min.z + size.z],
      ball.center,
      tiling && !isResolvedLatticeTiling(tiling) ? tiling : null,
    );
  }

  /** Re-derive the finite arm's presentation carrier radius from the CURRENT
   * grid's AABB — the fold's isometry confines every reflected copy to the
   * ball of the farthest corner norm, and the AABB moves per grid event. */
  private syncVoxelTilingPresentationRadius(): void {
    const tiling = materialVoxelTiling(this.voxelMaterial);
    if (!tiling || isResolvedLatticeTiling(tiling)) return;
    const u = this.voxelMaterial.uniforms;
    const boundsMin = u.uBoundsMin.value as THREE.Vector3;
    const boundsSize = u.uBoundsSize.value as THREE.Vector3;
    u.uTilingPresentationR.value = finiteTilingPresentationRadius(
      [boundsMin.x, boundsMin.y, boundsMin.z],
      [boundsSize.x, boundsSize.y, boundsSize.z],
    );
  }

  /**
   * Raymarch the density volume from the CURRENT camera, filling the canvas —
   * used in place of {@link render} while the solid render is active. Reads
   * the live camera each call, so orbit/zoom keep working mid-render.
   */
  renderSolid(): void {
    this.renderNeeded = false;
    this.camera.updateMatrixWorld();
    const u = this.voxelMaterial.uniforms;
    (u.uCamPos.value as THREE.Vector3).copy(this.camera.position);
    (u.uInvProjView.value as THREE.Matrix4)
      .multiplyMatrices(
        this.camera.projectionMatrix,
        this.camera.matrixWorldInverse,
      )
      .invert();
    // The frame's angular pixel footprint at THIS render's buffer — the
    // Solid path has no tier, so the live buffer IS the full-resolution
    // frame and the pentagrid floor's grout reads this directly.
    const drawingBuffer = this.renderer.getDrawingBufferSize(
      new THREE.Vector2(),
    );
    u.uPixelEps.value =
      (2 * Math.tan((this.camera.fov * Math.PI) / 360)) /
      Math.max(drawingBuffer.y, 1);
    this.renderer.setRenderTarget(null);
    this.voxelQuad.render(this.renderer);
    this.renderSurfaceLightGuides(this.camera, this.viewportHeight);
    this.paintVeil();
  }

  /**
   * Save-PNG source while the solid render is active: render synchronously
   * right before the read so the drawing buffer is intact, exactly like
   * {@link captureFrame} (the renderer runs without `preserveDrawingBuffer`)
   * — including its export-resolution raymarch (the volume is
   * camera-independent, so one bigger frame is just more rays).
   *
   * Times itself into {@link solidCapturePxCostMs}, so the NEXT
   * export's modal decides from evidence instead of from export scale. The
   * clock spans the whole promise — a capture's wall is what the modal is
   * about, and the readback and PNG encode are part of the wait whether or
   * not they are part of the march. A capture that produced no image
   * teaches nothing and leaves the previous reading standing.
   */
  captureSolidFrame(exportScale = 1): Promise<ExportImage | null> {
    const started = performance.now();
    return this.withPixelRatio(this.exportPixelRatio(exportScale), () =>
      this.withCenteredProjection(() => {
        this.renderSolid();
        return exportImageFrom(this.renderer.domElement);
      }),
    ).then((image) => {
      if (image !== null) {
        // Null from a poisoned reading leaves the field null, which is
        // the "no evidence" state the fallback already handles — see
        // capture-cost.ts for why that beats keeping a defensible-looking
        // number nobody can defend.
        this.solidCapturePxCostMs = solidCaptureMsPerPx(
          performance.now() - started,
          image.width * image.height,
        );
      }
      return image;
    });
  }

  /**
   * Measured evidence for what a solid capture at `exportScale` would
   * cost, or null when none survives (nothing exported yet against this
   * volume and isosurface — the POSE is deliberately not an invalidator,
   * see {@link solidCapturePxCostMs}) — the solid twin of
   * {@link predictSurfaceCaptureMs}, feeding the same ONE
   * decision: whether the export modal skips its grace period and shows
   * at once. Never displayed, for the same reason its surface sibling
   * isn't — coverage and elapsed are measured, a predicted total is a
   * guess at the user's patience.
   *
   * Linear in the pixel count, which is what the march is: the same rays,
   * more of them. A capture's FIXED part — the drawing-buffer resize, the
   * encoder's own setup — rides inside the measured ms/px and is
   * therefore charged per pixel, so a 1x measurement predicting a 4x
   * export reads slightly high. Both directions are mild: reading high
   * opens a modal the grace period would have opened a third of a second
   * later anyway, and reading low merely declines to skip that grace
   * period, after which the modal appears on its own.
   */
  predictSolidCaptureMs(exportScale = 1): number | null {
    const { width, height } = this.exportSize(exportScale);
    return predictCaptureMs(this.solidCapturePxCostMs, width * height);
  }

  /** Push the scene-palette tie for ONE presentation floor — main.ts's
   * `syncFloorPaletteTie` beside every background push and re-derive, each
   * floor gated by its own authored `floorPaletteTie` intent. Value-guarded
   * (a no-op while the tuple is unchanged, so the per-frame crossfade pushes
   * cost nothing); a change re-asserts that floor's consumer — Solid's spec
   * is rebuilt, Surface's plane uniforms re-packed — and marks the frame
   * dirty so a parked still and the compute path's next spec assembly pick
   * the new albedo up. A mid-settle change is the same disclosed live-edit
   * class as a floor-pattern edit: the force-frame memo keys the albedo. */
  setFloorPaletteAlbedo(mode: "solid" | "surface", albedo: Vec3 | null): void {
    const current =
      mode === "solid"
        ? this.solidFloorPaletteAlbedo
        : this.surface.surfaceFloorPaletteAlbedo;
    const same =
      albedo === null
        ? current === null
        : current !== null &&
          current[0] === albedo[0] &&
          current[1] === albedo[1] &&
          current[2] === albedo[2];
    if (same) return;
    if (mode === "solid") {
      this.solidFloorPaletteAlbedo = albedo === null ? null : [...albedo];
    } else {
      this.surface.surfaceFloorPaletteAlbedo =
        albedo === null ? null : [...albedo];
    }
    this.renderNeeded = true;
    if (mode === "solid") {
      this.applySolidPresentation();
    } else {
      this.surface.applySurfaceGroundPlane();
    }
  }

  /** Consume the dirty flag when the compute path kicks a frame for it —
   * the role {@link renderSurface}'s own clear plays on the GLSL path. */
  clearRenderNeeded(): void {
    this.renderNeeded = false;
  }

  /** The unmasked WebGL renderer string: WEBGL_debug_renderer_info where the
   * browser exposes it, else the masked RENDERER. main.ts matches it against
   * the software-rasterizer tells ONCE at boot — the incident behind it was a
   * browser that silently blocklisted the GPU, so every mode rendered on
   * SwiftShader for a day with nothing on screen saying so. Lives here
   * because raw-GL access stays inside FractalScene. */
  unmaskedRendererLabel(): string | null {
    return unmaskedWebglRenderer(this.renderer.getContext());
  }

  /** Immutable generated backdrop pixels for a Glass preview or capture. */
  glassBackdropImage(): TraceBackgroundImage | undefined {
    return this.backdropImageActive
      ? (this.backdropImage ?? undefined)
      : undefined;
  }

  /** {@link glassBackdropImage} placed for a capture's centered camera. */
  centeredGlassBackdropImage(): TraceBackgroundImage | undefined {
    return this.withCenteredProjection(() => this.glassBackdropImage(), false);
  }

  /**
   * The pixel dimensions a still export at `exportScale` will produce —
   * what the export progress modal names so the user can see what they
   * asked for. Matches the arithmetic three.js applies when it
   * derives a drawing buffer from a pixel ratio.
   */
  exportSize(exportScale = 1): { width: number; height: number } {
    const ratio = this.exportPixelRatio(exportScale);
    return {
      width: Math.floor(this.viewportWidth * ratio),
      height: Math.floor(this.viewportHeight * ratio),
    };
  }

  /** Park either depth-of-field material's focal plane on the cloud centre. */
  private focusDof(fourD: boolean, camera: THREE.Camera = this.camera): void {
    const bounds = this.pointGeometry.boundingSphere;
    const center = bounds ? bounds.center : ZERO;
    const focus = camera.position.distanceTo(center);
    const material = fourD ? this.fourDMaterial : this.dofMaterial;
    material.uniforms.uFocus.value = focus;
  }

  private renderEdl(): void {
    this.renderer.setRenderTarget(this.edlTarget);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(null);

    const u = this.edlMaterial.uniforms;
    u.tColor.value = this.edlTarget.texture;
    u.tDepth.value = this.edlTarget.depthTexture;
    u.cameraNear.value = this.camera.near;
    u.cameraFar.value = this.camera.far;
    this.edlQuad.render(this.renderer);
  }

  private static createSurface(scene: FractalScene): SurfaceScene {
    return new SurfaceScene({
      get camera() {
        return scene.camera;
      },
      get renderer() {
        return scene.renderer;
      },
      get balloonPaletteEnabled() {
        return scene.balloonPaletteEnabled;
      },
      get balloonPaletteLUTVersion() {
        return scene.balloonPaletteLUTVersion;
      },
      get balloonEchoPaletteTexture() {
        return scene.balloonEchoPaletteTexture;
      },
      get balloonTint() {
        return scene.balloonTint;
      },
      get balloonTintStrength() {
        return scene.balloonTintStrength;
      },
      get fourDHalfExtents() {
        return scene.fourDHalfExtents;
      },
      get fogTint() {
        return scene.fogTint;
      },
      get fogTintStrength() {
        return scene.fogTintStrength;
      },
      get fogDensity() {
        return scene.fogDensity;
      },
      get renderNeeded() {
        return scene.renderNeeded;
      },
      get rightInsetPx() {
        return scene.rightInsetPx;
      },
      get viewportHeight() {
        return scene.viewportHeight;
      },
      get viewportWidth() {
        return scene.viewportWidth;
      },
      get backdrop() {
        return scene.backdrop;
      },
      get backdropImage() {
        return scene.backdropImage;
      },
      get backdropImageMean() {
        return scene.backdropImageMean;
      },
      get backdropTexture() {
        return scene.backdropTexture;
      },
      get backdropImageActive() {
        return scene.backdropImageActive;
      },
      set renderNeeded(value) {
        scene.renderNeeded = value;
      },
      paintVeil: (...args) => scene.paintVeil(...args),
      withCenteredProjection: (...args) =>
        scene.withCenteredProjection(...args),
      withPixelRatio: (...args) => scene.withPixelRatio(...args),
      exportPixelRatio: (...args) => scene.exportPixelRatio(...args),
      exportSize: (...args) => scene.exportSize(...args),
      backgroundShapeSpecForImage: (...args) =>
        scene.backgroundShapeSpecForImage(...args),
      renderSurfaceLightGuides: (...args) =>
        scene.renderSurfaceLightGuides(...args),
    });
  }

  // The scene API used by the app and renderer controllers.
  setSurfaceZoomMagnification(
    ...args: Parameters<SurfaceScene["setSurfaceZoomMagnification"]>
  ) {
    return this.surface.setSurfaceZoomMagnification(...args);
  }
  setSurfaceDisplayActive(
    ...args: Parameters<SurfaceScene["setSurfaceDisplayActive"]>
  ) {
    return this.surface.setSurfaceDisplayActive(...args);
  }
  get surfaceCompositeNeeded() {
    return this.surface.surfaceCompositeNeeded;
  }
  presentSurfaceComposite(
    ...args: Parameters<SurfaceScene["presentSurfaceComposite"]>
  ) {
    return this.surface.presentSurfaceComposite(...args);
  }
  setSurfaceSystem(...args: Parameters<SurfaceScene["setSurfaceSystem"]>) {
    return this.surface.setSurfaceSystem(...args);
  }
  retargetSurfaceSystem(
    ...args: Parameters<SurfaceScene["retargetSurfaceSystem"]>
  ) {
    return this.surface.retargetSurfaceSystem(...args);
  }
  retargetSurfaceSystem4(
    ...args: Parameters<SurfaceScene["retargetSurfaceSystem4"]>
  ) {
    return this.surface.retargetSurfaceSystem4(...args);
  }
  retargetEscapeSystem(
    ...args: Parameters<SurfaceScene["retargetEscapeSystem"]>
  ) {
    return this.surface.retargetEscapeSystem(...args);
  }
  retargetBulbSystem(...args: Parameters<SurfaceScene["retargetBulbSystem"]>) {
    return this.surface.retargetBulbSystem(...args);
  }
  retargetMengerSystem(
    ...args: Parameters<SurfaceScene["retargetMengerSystem"]>
  ) {
    return this.surface.retargetMengerSystem(...args);
  }
  surfaceRetargetMismatch(
    ...args: Parameters<SurfaceScene["surfaceRetargetMismatch"]>
  ) {
    return this.surface.surfaceRetargetMismatch(...args);
  }
  setSurfaceMaterials(
    ...args: Parameters<SurfaceScene["setSurfaceMaterials"]>
  ) {
    return this.surface.setSurfaceMaterials(...args);
  }
  setEscapeSystem(...args: Parameters<SurfaceScene["setEscapeSystem"]>) {
    return this.surface.setEscapeSystem(...args);
  }
  setSphereInversionSystem(
    ...args: Parameters<SurfaceScene["setSphereInversionSystem"]>
  ) {
    return this.surface.setSphereInversionSystem(...args);
  }
  setBulbSystem(...args: Parameters<SurfaceScene["setBulbSystem"]>) {
    return this.surface.setBulbSystem(...args);
  }
  setMengerSystem(...args: Parameters<SurfaceScene["setMengerSystem"]>) {
    return this.surface.setMengerSystem(...args);
  }
  setSphairahedronSystem(
    ...args: Parameters<SurfaceScene["setSphairahedronSystem"]>
  ) {
    return this.surface.setSphairahedronSystem(...args);
  }
  setSurfaceBalloon(...args: Parameters<SurfaceScene["setSurfaceBalloon"]>) {
    return this.surface.setSurfaceBalloon(...args);
  }
  setSurfaceBalloonRadius(
    ...args: Parameters<SurfaceScene["setSurfaceBalloonRadius"]>
  ) {
    return this.surface.setSurfaceBalloonRadius(...args);
  }
  setSurfaceShapeTrap(
    ...args: Parameters<SurfaceScene["setSurfaceShapeTrap"]>
  ) {
    return this.surface.setSurfaceShapeTrap(...args);
  }
  setSurfaceLatticeScale(
    ...args: Parameters<SurfaceScene["setSurfaceLatticeScale"]>
  ) {
    return this.surface.setSurfaceLatticeScale(...args);
  }
  setSurfaceGroundPlane(
    ...args: Parameters<SurfaceScene["setSurfaceGroundPlane"]>
  ) {
    return this.surface.setSurfaceGroundPlane(...args);
  }
  setSurfaceGrid(...args: Parameters<SurfaceScene["setSurfaceGrid"]>) {
    return this.surface.setSurfaceGrid(...args);
  }
  get surfaceGridTicket() {
    return this.surface.surfaceGridTicket;
  }
  get surfaceGridInfo() {
    return this.surface.surfaceGridInfo;
  }
  setSurfaceSystem4(...args: Parameters<SurfaceScene["setSurfaceSystem4"]>) {
    return this.surface.setSurfaceSystem4(...args);
  }
  setSurface4View(...args: Parameters<SurfaceScene["setSurface4View"]>) {
    return this.surface.setSurface4View(...args);
  }
  get surfaceSliceW() {
    return this.surface.surfaceSliceW;
  }
  setSurfaceParams(...args: Parameters<SurfaceScene["setSurfaceParams"]>) {
    return this.surface.setSurfaceParams(...args);
  }
  get surfaceRealLight() {
    return this.surface.surfaceRealLight;
  }
  setSurfaceRealLightShare(
    ...args: Parameters<SurfaceScene["setSurfaceRealLightShare"]>
  ) {
    return this.surface.setSurfaceRealLightShare(...args);
  }
  get surfaceRealLightShown() {
    return this.surface.surfaceRealLightShown;
  }
  failSurfaceRealLight(
    ...args: Parameters<SurfaceScene["failSurfaceRealLight"]>
  ) {
    return this.surface.failSurfaceRealLight(...args);
  }
  setSurfaceDepthOfField(
    ...args: Parameters<SurfaceScene["setSurfaceDepthOfField"]>
  ) {
    return this.surface.setSurfaceDepthOfField(...args);
  }
  setSurfaceExposure(...args: Parameters<SurfaceScene["setSurfaceExposure"]>) {
    return this.surface.setSurfaceExposure(...args);
  }
  get surfaceExposed() {
    return this.surface.surfaceExposed;
  }
  setSurfaceSettleSamples(
    ...args: Parameters<SurfaceScene["setSurfaceSettleSamples"]>
  ) {
    return this.surface.setSurfaceSettleSamples(...args);
  }
  setSurfaceColorLUT(...args: Parameters<SurfaceScene["setSurfaceColorLUT"]>) {
    return this.surface.setSurfaceColorLUT(...args);
  }
  enterSurfaceComputeSession(
    ...args: Parameters<SurfaceScene["enterSurfaceComputeSession"]>
  ) {
    return this.surface.enterSurfaceComputeSession(...args);
  }
  enterSurfaceComputeEscapeSession(
    ...args: Parameters<SurfaceScene["enterSurfaceComputeEscapeSession"]>
  ) {
    return this.surface.enterSurfaceComputeEscapeSession(...args);
  }
  enterSurfaceComputeBulbSession(
    ...args: Parameters<SurfaceScene["enterSurfaceComputeBulbSession"]>
  ) {
    return this.surface.enterSurfaceComputeBulbSession(...args);
  }
  enterSurfaceCompute4Session(
    ...args: Parameters<SurfaceScene["enterSurfaceCompute4Session"]>
  ) {
    return this.surface.enterSurfaceCompute4Session(...args);
  }
  enterSurfaceComputeEscape4Session(
    ...args: Parameters<SurfaceScene["enterSurfaceComputeEscape4Session"]>
  ) {
    return this.surface.enterSurfaceComputeEscape4Session(...args);
  }
  retargetSurfaceComputeSystem(
    ...args: Parameters<SurfaceScene["retargetSurfaceComputeSystem"]>
  ) {
    return this.surface.retargetSurfaceComputeSystem(...args);
  }
  setSurfaceLegPlacement(
    ...args: Parameters<SurfaceScene["setSurfaceLegPlacement"]>
  ) {
    return this.surface.setSurfaceLegPlacement(...args);
  }
  get surfaceSessionMaterials() {
    return this.surface.surfaceSessionMaterials;
  }
  enterSurfaceComputeSphereInversionSession(
    ...args: Parameters<
      SurfaceScene["enterSurfaceComputeSphereInversionSession"]
    >
  ) {
    return this.surface.enterSurfaceComputeSphereInversionSession(...args);
  }
  enterSurfaceComputeMengerSession(
    ...args: Parameters<SurfaceScene["enterSurfaceComputeMengerSession"]>
  ) {
    return this.surface.enterSurfaceComputeMengerSession(...args);
  }
  enterSurfaceComputeSphairahedronSession(
    ...args: Parameters<SurfaceScene["enterSurfaceComputeSphairahedronSession"]>
  ) {
    return this.surface.enterSurfaceComputeSphairahedronSession(...args);
  }
  setSurfaceComputeRayCap(
    ...args: Parameters<SurfaceScene["setSurfaceComputeRayCap"]>
  ) {
    return this.surface.setSurfaceComputeRayCap(...args);
  }
  exitSurfaceComputeSession(
    ...args: Parameters<SurfaceScene["exitSurfaceComputeSession"]>
  ) {
    return this.surface.exitSurfaceComputeSession(...args);
  }
  get surfaceComputeSessionActive() {
    return this.surface.surfaceComputeSessionActive;
  }
  surfaceComputeFrameSpec(
    ...args: Parameters<SurfaceScene["surfaceComputeFrameSpec"]>
  ) {
    return this.surface.surfaceComputeFrameSpec(...args);
  }
  get surfaceFocusInView() {
    return this.surface.surfaceFocusInView;
  }
  surfaceFocusMovedTo(
    ...args: Parameters<SurfaceScene["surfaceFocusMovedTo"]>
  ) {
    return this.surface.surfaceFocusMovedTo(...args);
  }
  surfacePlaceAt(...args: Parameters<SurfaceScene["surfacePlaceAt"]>) {
    return this.surface.surfacePlaceAt(...args);
  }
  presentSurfaceComputeFrame(
    ...args: Parameters<SurfaceScene["presentSurfaceComputeFrame"]>
  ) {
    return this.surface.presentSurfaceComputeFrame(...args);
  }
  representSurfaceComputeFrame(
    ...args: Parameters<SurfaceScene["representSurfaceComputeFrame"]>
  ) {
    return this.surface.representSurfaceComputeFrame(...args);
  }
  sampleSurfaceComputeCost(
    ...args: Parameters<SurfaceScene["sampleSurfaceComputeCost"]>
  ) {
    return this.surface.sampleSurfaceComputeCost(...args);
  }
  captureSurfaceComputeFrame(
    ...args: Parameters<SurfaceScene["captureSurfaceComputeFrame"]>
  ) {
    return this.surface.captureSurfaceComputeFrame(...args);
  }
  renderSurface(...args: Parameters<SurfaceScene["renderSurface"]>) {
    return this.surface.renderSurface(...args);
  }
  stepSurfacePreview(...args: Parameters<SurfaceScene["stepSurfacePreview"]>) {
    return this.surface.stepSurfacePreview(...args);
  }
  abandonSurfacePreview(
    ...args: Parameters<SurfaceScene["abandonSurfacePreview"]>
  ) {
    return this.surface.abandonSurfacePreview(...args);
  }
  get surfacePreviewActive() {
    return this.surface.surfacePreviewActive;
  }
  surfaceRenderProgress(
    ...args: Parameters<SurfaceScene["surfaceRenderProgress"]>
  ) {
    return this.surface.surfaceRenderProgress(...args);
  }
  surfaceStripDiagnostics(
    ...args: Parameters<SurfaceScene["surfaceStripDiagnostics"]>
  ) {
    return this.surface.surfaceStripDiagnostics(...args);
  }
  compileSurfaceMaterial(
    ...args: Parameters<SurfaceScene["compileSurfaceMaterial"]>
  ) {
    return this.surface.compileSurfaceMaterial(...args);
  }
  probeSurfaceProgram(
    ...args: Parameters<SurfaceScene["probeSurfaceProgram"]>
  ) {
    return this.surface.probeSurfaceProgram(...args);
  }
  get surfaceRayCensus() {
    return this.surface.surfaceRayCensus;
  }
  takeSurfaceSettleContextLost(
    ...args: Parameters<SurfaceScene["takeSurfaceSettleContextLost"]>
  ) {
    return this.surface.takeSurfaceSettleContextLost(...args);
  }
  get surfaceCoveredFraction() {
    return this.surface.surfaceCoveredFraction;
  }
  beginSurfaceSettle(...args: Parameters<SurfaceScene["beginSurfaceSettle"]>) {
    return this.surface.beginSurfaceSettle(...args);
  }
  stepSurfaceSettle(...args: Parameters<SurfaceScene["stepSurfaceSettle"]>) {
    return this.surface.stepSurfaceSettle(...args);
  }
  abandonSurfaceSettle(
    ...args: Parameters<SurfaceScene["abandonSurfaceSettle"]>
  ) {
    return this.surface.abandonSurfaceSettle(...args);
  }
  get surfaceSettleActive() {
    return this.surface.surfaceSettleActive;
  }
  presentSettledSurface(
    ...args: Parameters<SurfaceScene["presentSettledSurface"]>
  ) {
    return this.surface.presentSettledSurface(...args);
  }
  captureSurfaceFrame(
    ...args: Parameters<SurfaceScene["captureSurfaceFrame"]>
  ) {
    return this.surface.captureSurfaceFrame(...args);
  }
  predictSurfaceCaptureMs(
    ...args: Parameters<SurfaceScene["predictSurfaceCaptureMs"]>
  ) {
    return this.surface.predictSurfaceCaptureMs(...args);
  }
  get surfaceCaptureBusy() {
    return this.surface.surfaceCaptureBusy;
  }
}

const ZERO = new THREE.Vector3();
const NO_SHEAR: Vec3 = [0, 0, 0];

/** The classic light as {@link Scene.setSurfaceLightGuides} draws it: the two
 * angles the tracers read, and the ball the marker sits just outside. */
export interface ClassicLightGuideSpec {
  azimuth: number;
  elevation: number;
  center: Vec3;
  radius: number;
}

/** A sprite a guide keeps at a fixed CSS-pixel size. */
interface GuideSprite {
  sprite: THREE.Sprite;
  width: number;
  height: number;
}

/** A canvas-backed sprite drawn over everything, anchored `lift` heights
 * below its own bottom edge (0.5 centers it on the guide). */
function guideSprite(
  width: number,
  height: number,
  lift: number,
): {
  entry: GuideSprite;
  paint: (draw: (ctx: CanvasRenderingContext2D) => void) => void;
} {
  const canvas = document.createElement("canvas");
  canvas.width = width * 3;
  canvas.height = height * 3;
  const texture = new THREE.CanvasTexture(canvas);
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: texture,
      depthTest: false,
      depthWrite: false,
    }),
  );
  sprite.center.set(0.5, lift);
  sprite.renderOrder = 1;
  const ctx = canvas.getContext("2d");
  let drawn: ((ctx: CanvasRenderingContext2D) => void) | null = null;
  const repaint = (): void => {
    if (!ctx || !drawn) return;
    drawn(ctx);
    texture.needsUpdate = true;
  };
  repaintWhenEmptied(canvas, repaint);
  return {
    entry: { sprite, width, height },
    paint(draw) {
      drawn = draw;
      repaint();
    },
  };
}

/** Draw a guide's name plate, bordered in the light's tint. */
function drawGuideLabel(
  label: ReturnType<typeof guideSprite>,
  text: string,
  hex: string,
): void {
  label.paint((ctx) => {
    ctx.clearRect(0, 0, 216, 84);
    ctx.fillStyle = "rgba(10, 14, 25, 0.92)";
    ctx.beginPath();
    ctx.roundRect(3, 3, 210, 78, 15);
    ctx.fill();
    ctx.strokeStyle = `#${hex}`;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.font = "600 36px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 108, 43);
  });
}

/** A guide arrow along local +Z, one unit long. */
function guideArrow(
  lineMaterial: THREE.LineBasicMaterial,
  headMaterial: THREE.MeshBasicMaterial,
): THREE.Group {
  const arrow = new THREE.Group();
  arrow.add(
    new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, 0, 1),
      ]),
      lineMaterial,
    ),
  );
  const head = new THREE.Mesh(
    new THREE.ConeGeometry(0.065, 0.2, 12),
    headMaterial,
  );
  head.rotation.x = Math.PI / 2;
  head.position.z = 0.9;
  arrow.add(head);
  return arrow;
}

/** The classic (non-authored) light's marker: a sun glyph, an arrow toward
 * the subject and the word Light. A directional light has no position or
 * size, so a disk would lie: the glyph sits just outside the subject's ball
 * on the side the light comes from, by the same {@link lightDirection} the
 * Surface tracers read. */
function classicLightGuide(): {
  root: THREE.Group;
  sprites: GuideSprite[];
  update: (spec: ClassicLightGuideSpec) => void;
} {
  const tint = 0xffd45c;
  const arrow = guideArrow(
    new THREE.LineBasicMaterial({ color: tint }),
    new THREE.MeshBasicMaterial({ color: tint }),
  );
  const sun = guideSprite(34, 34, 0.5);
  sun.paint((ctx) => {
    ctx.translate(51, 51);
    ctx.lineCap = "round";
    const draw = (stroke: string, width: number, fill: string, r: number) => {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width;
      ctx.beginPath();
      for (let ray = 0; ray < 8; ray++) {
        const angle = (ray * Math.PI) / 4;
        ctx.moveTo(30 * Math.cos(angle), 30 * Math.sin(angle));
        ctx.lineTo(44 * Math.cos(angle), 44 * Math.sin(angle));
      }
      ctx.stroke();
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, 2 * Math.PI);
      ctx.fill();
    };
    // A dark rim under the glyph keeps it readable on a light backdrop.
    draw("#0a0e19", 14, "#0a0e19", 24);
    draw("#ffd45c", 7, "#ffd45c", 19);
  });
  const label = guideSprite(72, 28, -0.65);
  drawGuideLabel(label, "Light", "ffd45c");
  const root = new THREE.Group();
  root.add(arrow, sun.entry.sprite, label.entry.sprite);
  const zAxis = new THREE.Vector3(0, 0, 1);
  return {
    root,
    sprites: [sun.entry, label.entry],
    update({ azimuth, elevation, center, radius }) {
      const toLight = lightDirection(azimuth, elevation);
      root.position.fromArray(center).addScaledVector(toLight, radius * 1.1);
      arrow.quaternion.setFromUnitVectors(zAxis, toLight.negate());
      arrow.scale.setScalar(radius * 0.35);
    },
  };
}

/** A true-size disk and emitting-normal arrow in displayed world space.
 * The label marks even a very small or edge-on disk. These are editor aids,
 * not emitting geometry or an approximation of a beam's spread. At most two
 * live for the page lifetime; slider edits only update their pose/materials,
 * avoiding geometry uploads, texture churn and shader re-links per input. */
function surfaceLightGuide(index: number): {
  root: THREE.Group;
  sprites: GuideSprite[];
  update: (light: SurfaceDiskLight) => void;
} {
  const guide = new THREE.Group();
  const face = new THREE.Group();
  const disk = new THREE.Group();
  guide.add(face);
  const fillMaterial = new THREE.MeshBasicMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    fog: false,
  });
  const lineMaterial = new THREE.LineBasicMaterial({ transparent: true });
  const headMaterial = new THREE.MeshBasicMaterial({ transparent: true });
  disk.add(new THREE.Mesh(new THREE.CircleGeometry(1, 64), fillMaterial));
  const ring = Array.from({ length: 64 }, (_, i) => {
    const angle = (i * Math.PI) / 32;
    return new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0);
  });
  disk.add(
    new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(ring),
      lineMaterial,
    ),
    new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-1, 0, 0),
        new THREE.Vector3(1, 0, 0),
        new THREE.Vector3(0, -1, 0),
        new THREE.Vector3(0, 1, 0),
      ]),
      lineMaterial,
    ),
  );
  const arrow = guideArrow(lineMaterial, headMaterial);
  face.add(disk, arrow);
  const label = guideSprite(72, 28, -0.35);
  guide.add(label.entry.sprite);
  const zAxis = new THREE.Vector3(0, 0, 1);
  const normal = new THREE.Vector3();
  let labelKey = "";
  return {
    root: guide,
    sprites: [label.entry],
    update(light) {
      guide.position.fromArray(light.position);
      face.quaternion.setFromUnitVectors(zAxis, normal.fromArray(light.normal));
      disk.scale.setScalar(light.radius);
      arrow.scale.setScalar(Math.max(0.35, light.radius * 2.5));
      const peak = Math.max(1, ...light.color);
      const tint = color(
        light.color.map((channel) =>
          Math.max(0.2, Math.pow(channel / peak, 1 / 2.2)),
        ) as Vec3,
      );
      const opacity = light.intensity > 0 ? 0.95 : 0.4;
      for (const material of [fillMaterial, lineMaterial, headMaterial]) {
        material.color.copy(tint);
        material.opacity = material === fillMaterial ? opacity * 0.16 : opacity;
      }
      const hex = tint.getHexString();
      const key = `${hex}:${light.intensity === 0}`;
      if (key === labelKey) return;
      labelKey = key;
      drawGuideLabel(
        label,
        `${index === 0 ? "Key" : "Rim"}${light.intensity === 0 ? " · off" : ""}`,
        hex,
      );
    },
  };
}

/**
 * Build a guide cell's wireframe edges + translucent faces. Any shear is baked
 * into the vertices, so a sheared map's cell renders as the parallelepiped it
 * sends the unit cube to rather than an upright box. The edges are taken from
 * the pristine cube (a guaranteed 12) and then sheared, so the wireframe is
 * exact for any shear magnitude.
 */
function guideCellGeometry(shear: Vec3 | undefined): {
  edges: THREE.BufferGeometry;
  faces: THREE.BufferGeometry;
} {
  const faces: THREE.BufferGeometry = new THREE.BoxGeometry(1, 1, 1);
  const edges: THREE.BufferGeometry = new THREE.EdgesGeometry(faces);
  if (shear && (shear[0] !== 0 || shear[1] !== 0 || shear[2] !== 0)) {
    const u = shearMatrix4(shear);
    faces.applyMatrix4(u);
    edges.applyMatrix4(u);
  }
  return { edges, faces };
}

/**
 * The shear factor {@link shearMatrix} as a Three.js Matrix4. `Matrix4.set` and
 * `shearMatrix` are both row-major, so the 3x3 maps straight into the upper-left
 * block with an identity translation row/column.
 */
function shearMatrix4(shear: Vec3): THREE.Matrix4 {
  const u = shearMatrix(shear);
  // prettier-ignore
  return new THREE.Matrix4().set(
    u[0], u[1], u[2], 0,
    u[3], u[4], u[5], 0,
    u[6], u[7], u[8], 0,
    0,    0,    0,    1,
  );
}

/**
 * Downscale a source canvas to at most `maxDim` px on the long side and
 * JPEG-encode it over the scene backdrop gradient — the shared tail of every
 * `captureThumbnail` mode. The underlay + `composite` op are what
 * make the flame canvas match its on-screen appearance (`"screen"`, the same
 * blend `renderFlame` draws — see `captureFlameFrame`); for the
 * already-opaque WebGL canvas the underlay is fully covered and the default
 * `"source-over"` changes nothing. Returns `""` when a 2D context is
 * unavailable.
 *
 * `shape`'s scale is derived from THIS OUTPUT canvas's own `w`/`h`
 * — the downscale keeps `src`'s aspect ratio (both axes scale by the same
 * factor), so the vignette painted here stays circular in the thumbnail's
 * own pixels, matching what a full-resolution capture of the same frame
 * would show.
 *
 * `share` is how much of `src`'s width to keep, from its left edge.
 */
function thumbnailFrom(
  src: HTMLCanvasElement,
  maxDim: number,
  backdrop: BackgroundGradient,
  shape: BackgroundShape,
  composite: GlobalCompositeOperation = "source-over",
  backdropImage: HTMLCanvasElement | null = null,
  share = 1,
): string {
  const srcWidth = Math.round(src.width * share);
  const longSide = Math.max(srcWidth, src.height);
  const scale = longSide > maxDim ? maxDim / longSide : 1;
  const w = Math.max(1, Math.round(srcWidth * scale));
  const h = Math.max(1, Math.round(src.height * scale));
  const out = document.createElement("canvas");
  out.width = w;
  out.height = h;
  const ctx = out.getContext("2d");
  if (!ctx) return "";
  if (backdropImage) {
    ctx.drawImage(backdropImage, 0, 0, w, h);
  } else {
    paintBackdropGradient(
      ctx,
      w,
      h,
      backdrop,
      shape === "radial"
        ? {
            kind: "radial",
            center: DEFAULT_BACKGROUND_SHAPE_CENTER,
            scale: backgroundRadialScale(w, h),
          }
        : { kind: "linear" },
    );
  }
  ctx.globalCompositeOperation = composite;
  ctx.drawImage(src, 0, 0, srcWidth, src.height, 0, 0, w, h);
  return out.toDataURL("image/jpeg", 0.72);
}

/**
 * The texture on the canvas Flame and Glass share. MIRRORED sideways for the
 * Flame: slid clear of an open panel, its image ends half the panel's width
 * short of the right edge. All of that strip is behind the panel, but the
 * panel is translucent and a recording has no panel, and a reflection leaves
 * no seam where a held edge column or bare backdrop would.
 */
function flameCanvasTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.MirroredRepeatWrapping;
  return texture;
}

function disableFog(material: THREE.Material | THREE.Material[]): void {
  // `fog` lives on concrete material subclasses, not the base `Material` type.
  const list = Array.isArray(material) ? material : [material];
  for (const m of list) {
    (m as { fog?: boolean }).fog = false;
  }
}

/** Render a helper's lines translucent so they read as quiet reference, not UI. */
function fadeLines(
  material: THREE.Material | THREE.Material[],
  opacity: number,
): void {
  const list = Array.isArray(material) ? material : [material];
  for (const m of list) {
    m.transparent = true;
    m.opacity = opacity;
  }
}

function disposeTree(root: THREE.Object3D): void {
  root.traverse((child) => {
    const node = child as Partial<THREE.Mesh>;
    node.geometry?.dispose();
    if (node.material) disposeMaterial(node.material);
  });
}

function disposeMaterial(material: THREE.Material | THREE.Material[]): void {
  if (Array.isArray(material)) {
    for (const m of material) m.dispose();
  } else {
    material.dispose();
  }
}
