/**
 * The 4D surface render's GPU sphere-tracer — the 4D twin of
 * `surface-material.ts`: a full-screen-quad ShaderMaterial that marches
 * camera rays against an analytic distance estimator for the `w = w0`
 * SLICE of a 4D IFS attractor — width-4 beam inverse-map descent with
 * REFINED sibling certificates, precomputed by `buildSurfaceDE4`
 * (`src/distance/surface-de-4d.ts`) and packed here into the fixed-size
 * arrays of a std140 uniform BLOCK (that block is what lets the cap match
 * 3D's 24 maps). The refined certificate — one extra Hutchinson level
 * applied to every escaped, non-descended sibling before it freezes into
 * the running min — was the 4D surface spike's measured ghost-eliminator
 * (0.0% ghost-of-hits on every slice measured, down from a 4.7-84.6% range
 * unrefined); beam width 4 is hardcoded here exactly as in the 3D shader.
 * The rank-3/4 validity slots ride along too — extra chains that stay live
 * only while their image is in-sphere. Kaleidoscope sectors are SWEPT from
 * two default-block uniforms (`uSymOrder` + the backward-step
 * `uSymStepBack`) rather than expanded into slots — the 3D tracer's
 * sector-sweep shape one dimension up, with the whole `mat4` standing in
 * for 3D's `(cos, sin)` pair because a 4D double rotation carries two
 * angles; the slab query's half-extent rotates through the same matrix (an
 * isometry maps segments to segments).
 *
 * The rotor and w-slice arrive as VIEW uniforms rather than baked into the
 * packed maps: every query lifts `q = uInvRotor * vec4(p, uW0)` into the
 * attractor frame before the DE runs, which is valid because a rotation is
 * an isometry — distances, march steps, and gradients all survive the lift
 * unchanged.
 *
 * The slice has a THICKNESS. With `uSliceHalfW > 0` the query stops being
 * the point `(p, uW0)` and becomes the SEGMENT spanning `|w - uW0| <=
 * uSliceHalfW` over `p`, so what the tracer marches is a SLAB's projected
 * shadow rather than a single cross-section — thin structure that a
 * zero-thickness plane can only ever catch edge-on reads as solid. Affine
 * maps take segments to segments, which is why the whole descent
 * generalizes term for term: one extra `vec4` beside every chain's and
 * candidate's point (moved by each inverse map's LINEAR part alone —
 * translations slide a segment's centre, never its extent),
 * {@link segmentRadius} wherever the point path took `length`, and a
 * visible-ball gate widened to the slab's most generous `|w|`. The bound
 * only loosens, by at most `uSliceHalfW`, and its zero set is exactly the
 * shadow being marched; the validity argument in full is the SLAB QUERIES
 * section of `surface-de-4d.ts`'s module doc, whose `halfExtent` parameter
 * this mirrors. `uSliceHalfW == 0` — the shipped default — renders today's
 * frame value for value: `segmentRadius` degenerates to `length`, and a
 * zero extent stays zero through any linear map. Cost, honestly: the
 * `segment` flag each body hoists is dynamically uniform across a draw, so
 * the propagation branches are free when the slab is off, but the extra
 * `vec4` per slot is live register pressure either way.
 *
 * Hits are shaded in the same vocabulary as the 3D surface tracer and the
 * solid raymarcher — DE-gradient normals, Lambert diffuse + Blinn-Phong
 * specular, a soft penumbra shadow ray toward the light, DE-probed ambient
 * occlusion — with the same four base-color sources (by-transform,
 * orbit-trap palette, height ramp, radius ramp; the ramps sample a 256x1
 * LUT built CPU-side by color.ts's ONE ramp definition) and exponential
 * depth fog toward the backdrop. Rays that miss paint the same dark
 * gradient backdrop as the explorer, so the mode reads as the same scene,
 * surfaced.
 *
 * The GLSL `surfaceDE` mirrors `estimateDistance4Refined` in
 * `surface-de-4d.ts` line for line — the tested CPU oracle, the same
 * discipline `surface-material.ts` keeps with `surface-de.ts`. This module
 * builds the material: placeholder uniforms, the std140 per-map block and the
 * classic variant's source. The GLSL, the variant assembler, uniform updates,
 * rebuild decisions and system installs are the `surface-material-4d-*.ts`
 * modules (docs/modules/app-surface-webgl.md lists them). Everything
 * camera/frame/rotor is in `scene.ts`, which sets `uCamPos`, `uInvProjView`
 * and `uPixelEps` per frame, plus the view uniforms `uInvRotor`/`uW0`
 * whenever the 4D view changes. GLSL3 for the
 * same reason as the 3D shader: the DE needs dynamic loop bounds and
 * non-constant uniform-array indexing.
 *
 * TWO ORTHOGONAL SCENE ARMS ride the tracer's source, the 4D halves of
 * capabilities that had shipped 3D-only: the BALLOON inverted union and
 * the GROUND PLANE floor, each lifting its 3D arm. Both are `#if` arms
 * resolved JS-side by {@link surface4FragmentFor}, so a session that wants
 * neither hands the driver the byte-identical source it always did;
 * `material.defines` carries the pair for change detection and as a
 * program-cache key, never as driver-parsed text. They are mutually
 * exclusive for the 3D reason, unchanged in 4D: there is no horizon inside
 * an enclosing shell. Independent per-transform FINISH and PATTERN arms
 * (`SURFACE_FINISH`/`SURFACE_PATTERN`, {@link setSurface4Materials}) share
 * the fixed A/B wire. Finish contributes the 3D tracer's `finishShade` body
 * and pattern the shading body of `surface-pattern-shade.ts`, the 3D tracer's
 * too. Both compose with the scene arms. Their 4D-specific decision is that the material lanes remain UNCONDITIONAL members of the
 * `SurfaceMaps4` std140 block, so the layout never moves when either gate
 * flips.
 *
 * THE BALLOON IS SLICE-THEN-INVERT, and that single sentence is the whole
 * 4D content of the lift. `I(p) = c + R²(p−c)/|p−c|²` is a plain 3D
 * inversion of the MARCHED point, applied BEFORE the descent's
 * `uInvRotor * vec4(p, uW0)` lift — so the echo is the 3D inversion of
 * exactly the slice being drawn, the explorer echo's own convention
 * (`scene.ts`'s shared-geometry echo Points), and the arm is textually the
 * 3D one: it wraps the `vec3` overloads and never touches `w`. The
 * alternative — inverting in the attractor frame and slicing afterwards —
 * would put `R`, `rho` and the center in a frame the rotor spins, so the
 * shell would swim every time the user tumbled the view, which is the
 * opposite of what a single continuous radius parameter means.
 *
 * THE BALLOON BALL IS THE ORIGIN AND THE FULL 4D VISIBLE RADIUS, decided
 * host-side (this shader only reads `uBalloon*`). `SurfaceDE4` is
 * origin-anchored by construction — there is no `boundCenter` in 4D, and
 * `buildSurfaceDE4` records why a centred fit must not be copied down from
 * 3D blindly — and the FULL radius, rather than `main()`'s slice-adjusted
 * `sliceVisR`, keeps the shell stable while the slice slider scrubs. It
 * stays conservative either way: the slice lies inside `ball(0, R4)`,
 * since `|q| <= |(q, w0)| <= R4`.
 *
 * The union's one structural difference from 3D is an ABSENCE: no
 * `balloonInnerDE` far-field clamp. That clamp exists in 3D for its two
 * FORWARD-ORBIT cores, whose far value is not a distance to anything; this
 * tracer has exactly one core, the certified beam descent, whose far field
 * IS its value-exact depth-0 sphere floor. The wrapper composes over
 * `surfaceDEFractal` directly, and a future 4D forward core would owe the
 * clamp.
 *
 * THE GROUND PLANE IS THE 3D PLANE VERBATIM. The floor lives in the sliced
 * 3D world space the camera orbits, so its geometry, its radial fade and
 * both analytic ball certificates are dimension-free; the only 4D content
 * sits inside `surfaceDE`, which lifts every shading tap through
 * `uInvRotor` and therefore lights the floor with the slice actually being
 * drawn. One thing the 4D `main()` had to GROW rather than copy: the
 * post-march miss now splits sphere-exit (`t > tFar`, may plane) from
 * budget EXHAUSTION (background, always) — 3D splits it because it has a
 * floor to split it for, and before the floor's 4D lift both outcomes here
 * painted the same backdrop so nothing distinguished them.
 */
import {
  CLASSIC_SURFACE_MATERIAL,
  surfaceMaterialLanes,
} from "../distance/surface-material-wire";
import { DARK_BACKDROP } from "../look/background";
import { hexToRgb01 } from "../look/color";
import { LATTICE_PRESENTATION_RADIUS_MULT } from "../shape/lattice-march";
import { SURFACE4_MAX_MAPS } from "./surface-system-program-4d";
import { SURFACE4_MAX_SCHEDULE_DEPTH } from "./surface-material-limits";
import {
  SURFACE_FULL_AO_TAPS,
  SURFACE_FULL_HIT_FLOOR,
  SURFACE_FULL_MARCH_STEPS,
  SURFACE_FULL_SHADOW_STEPS,
} from "./surface-material-limits";
import * as THREE from "three";
import {
  configureSurfaceLUTTexture,
  surfaceShapeMeshSdfUniform,
} from "./surface-material-textures";
import { lightDirection } from "../shape/vec";
import { surface4FragmentFor } from "./surface-material-4d-assembler";
import { surfaceLightingUniforms } from "./surface-lighting-material";

/** Screen-space gradient the tracer paints on a miss — the same authored
 * sRGB stops as `scene.ts`'s `darkBackground` (both read `DARK_BACKDROP`), so
 * entering the mode doesn't visibly swap backdrops. Parsed with the pure
 * helper, not `new THREE.Color(hex)`: this module evaluates before scene.ts
 * disables ColorManagement, and the string constructor would linearize. */
const BG_TOP = new THREE.Vector3(...hexToRgb01(DARK_BACKDROP.top));

const BG_BOTTOM = new THREE.Vector3(...hexToRgb01(DARK_BACKDROP.bottom));

const SURFACE4_VERTEX = /* glsl */ `
  out vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/** CPU mirror of the `SurfaceMaps4` std140 block — the six Float32Arrays
 * the renderer uploads verbatim, in the SAME ORDER as the block's members
 * in `SURFACE4_FRAGMENT`. Held per material rather than
 * module-wide so a second tracer would get its own buffer. */
interface Surface4MapBuffers {
  /** MAX_MAPS * 16 floats: `inv(M_i)` COLUMN-major, std140's mat4 layout. */
  readonly invM: Float32Array;
  /** MAX_MAPS * 4 floats: `-inv(M_i) . t_i`. */
  readonly invT: Float32Array;
  /** MAX_MAPS * 16 floats: the POST-AFFINE inverse, COLUMN-major —
   * identity until a map authors one. */
  readonly invPostM: Float32Array;
  /** MAX_MAPS * 4 floats: the post's inverse translation (zero until). */
  readonly invPostT: Float32Array;
  /** MAX_MAPS * 4 floats: (r, g, b, sigmaMin). */
  readonly colorSigma: Float32Array;
  /** MAX_MAPS * 4 floats: (trapIndex, hidden at the root, unused,
   * unused). */
  readonly trap: Float32Array;
  /** MAX_MAPS * 4 floats: material lane A (specular, shininess,
   * metalness, reflect) — `surfaceMaterialLanes`' order, written by
   * {@link setSurface4Materials}; classic until it runs. */
  readonly finishA: Float32Array;
  /** MAX_MAPS * 4 floats: material lane B (transmit, reflectionTint,
   * patternConfig, scale). */
  readonly finishB: Float32Array;
}

/** Row-major 4x4 identity — the no-post inverse placeholder, exactly the
 * test-side IDENTITY4 constant's shape. */
export const IDENTITY4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** The classic+none material's two lanes, derived through `surfaceMaterialLanes`
 * rather than retyped — the 3D material's own constant, restated here
 * because it is module-private there and the two files are twins by
 * convention, not by import of each other's privates. */
export const CLASSIC_MATERIAL_LANES = surfaceMaterialLanes(
  CLASSIC_SURFACE_MATERIAL,
);

/** Which buffers back which material's map block. A WeakMap rather than
 * `material.uniforms` entries because block members must NOT appear as
 * default-block uniforms, and rather than `userData` because nothing outside
 * this module has any business reaching them: {@link setSurfaceSystem4} is
 * the only writer, and it only ever sees materials this module built. */
export const mapBuffers = new WeakMap<
  THREE.ShaderMaterial,
  Surface4MapBuffers
>();

/** Build the surface material with placeholder uniforms (zero maps, unit
 * hypersphere): complete and compilable before the first system arrives,
 * painting only the backdrop until {@link setSurfaceSystem4} and
 * {@link setSurfaceView4} run. The per-map block and the remaining uniform
 * values are allocated ONCE at the compile-time cap and mutated in place —
 * Three binds uniform values by object identity, so replacing them would
 * orphan the binding. */
export function createSurfaceMaterial4(): THREE.ShaderMaterial {
  // A 1x1 white placeholder LUT so the material is complete (and compiled)
  // before the scene uploads a real 256x1 ramp — the ramps themselves are
  // built CPU-side by color.ts's ONE ramp definition, never here.
  const placeholderLUT = new THREE.DataTexture(
    new Uint8Array([255, 255, 255, 255]),
    1,
    1,
  );
  configureSurfaceLUTTexture(placeholderLUT);
  const buffers: Surface4MapBuffers = {
    invM: new Float32Array(SURFACE4_MAX_MAPS * 16),
    invT: new Float32Array(SURFACE4_MAX_MAPS * 4),
    invPostM: new Float32Array(SURFACE4_MAX_MAPS * 16),
    invPostT: new Float32Array(SURFACE4_MAX_MAPS * 4),
    colorSigma: new Float32Array(SURFACE4_MAX_MAPS * 4),
    trap: new Float32Array(SURFACE4_MAX_MAPS * 4),
    finishA: new Float32Array(SURFACE4_MAX_MAPS * 4),
    finishB: new Float32Array(SURFACE4_MAX_MAPS * 4),
  };
  // Placeholder slots: identity inverse, unit contraction — the same "no
  // system yet" values the pre-block uniform arrays held. Nothing reads them
  // (uMapCount is 0), but a stray zero matrix / zero sigma is the kind of
  // thing that turns a wiring bug into a silent black frame. The finish
  // lanes take the CLASSIC finish for the same reason: a stray
  // SURFACE_FINISH read of an unwritten slot renders the fixed formula's
  // own highlight rather than a matte black one (finishB's zeros ARE the
  // classic B lane).
  for (let j = 0; j < SURFACE4_MAX_MAPS; j++) {
    for (let d = 0; d < 4; d++) buffers.invM[j * 16 + d * 4 + d] = 1;
    // The post-inverse placeholders are identity/zero — the value-exact
    // "no post" apply — so a stray read of an unwritten slot is inert.
    for (let d = 0; d < 4; d++) buffers.invPostM[j * 16 + d * 4 + d] = 1;
    buffers.colorSigma[j * 4 + 3] = 1;
    buffers.finishA.set(CLASSIC_MATERIAL_LANES.a, j * 4);
    buffers.finishB.set(CLASSIC_MATERIAL_LANES.b, j * 4);
  }
  const maps = new THREE.UniformsGroup();
  // The name is how the renderer finds the block in the linked program
  // (gl.getUniformBlockIndex), so it must match the GLSL block name exactly.
  maps.setName("SurfaceMaps4");
  // Rewritten whole on every system change, and three re-uploads typed-array
  // uniforms every frame it draws with them (it cannot diff them cheaply).
  maps.setUsage(THREE.DynamicDrawUsage);
  // ORDER IS THE LAYOUT: three walks this list to compute std140 offsets, so
  // it must match the block's member order in SURFACE4_FRAGMENT exactly.
  maps.add(new THREE.Uniform(buffers.invM));
  maps.add(new THREE.Uniform(buffers.invT));
  maps.add(new THREE.Uniform(buffers.colorSigma));
  maps.add(new THREE.Uniform(buffers.trap));
  // The finish pair is a member of this group UNCONDITIONALLY — added here
  // whether or not SURFACE4_FINISH is on, exactly as the block declares it
  // whether or not SURFACE_FINISH is on. A member that came and went with
  // the define would change the std140 offsets three derives from this
  // list on every finish toggle, and a group built for one layout bound to
  // a program compiled for the other is silent offset corruption, not an
  // error. Two dead declarations in the unfinished program and 768 B of
  // the block are the price; the unfinished program's VALUES are untouched.
  maps.add(new THREE.Uniform(buffers.finishA));
  maps.add(new THREE.Uniform(buffers.finishB));
  // The post-inverse pair rides UNCONDITIONALLY (the finish pair's rule)
  // and APPENDED LAST (the finish pair's own append discipline): the block
  // declares it whether or not any gate reads it, so the std140 offsets of
  // every pre-post member can never move on a toggle — or on this
  // feature's own arrival.
  maps.add(new THREE.Uniform(buffers.invPostM));
  maps.add(new THREE.Uniform(buffers.invPostT));
  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      ...surfaceLightingUniforms(),
      uShapeMeshSdf: surfaceShapeMeshSdfUniform(),
      uMapCount: { value: 0 },
      uScheduleCount: { value: 0 },
      uScheduleDepth: { value: 0 },
      uScheduleBounds: {
        value: Array.from(
          { length: SURFACE4_MAX_SCHEDULE_DEPTH },
          () => new THREE.Vector2(1, 2),
        ),
      },
      uCondCount: { value: 0 },
      uCondMapCount: { value: 0 },
      uShadeCount: { value: 0 },
      uCondMinDepth: { value: 0 },
      uCondMaxDepth: { value: 0 },
      uCondShape: { value: new Array<number>(SURFACE4_MAX_MAPS).fill(0) },
      uCondShade: { value: new Array<number>(SURFACE4_MAX_MAPS).fill(0) },
      uCondState: { value: new Array<number>(SURFACE4_MAX_MAPS).fill(0) },
      uChaosPredecessorMasks: {
        value: Array.from({ length: 6 }, () => new THREE.Vector4()),
      },
      uStateCenter: {
        value: Array.from(
          { length: SURFACE4_MAX_MAPS },
          () => new THREE.Vector4(),
        ),
      },
      uStateRadius: {
        value: new Array<number>(SURFACE4_MAX_MAPS).fill(1),
      },
      // No kaleidoscope until a system says otherwise: order 1 + identity
      // is the "no symmetry" encoding, and the sweep never reads the
      // matrix at order 1.
      uSymOrder: { value: 1 },
      uSymStepBack: { value: new THREE.Matrix4() },
      uBoundingRadius: { value: 1 },
      uEscapeRadius: { value: 2 },
      uMaxDepth: { value: 0 },
      uStepScale: { value: 1 },
      uVisibleRadius: { value: 1 },
      uRadiusCenter4: { value: new THREE.Vector4() },
      uRadiusMinD: { value: 0 },
      uRadiusInvRange: { value: 1 },
      uFinalInvM: { value: new THREE.Matrix4() },
      uLensParams: { value: new THREE.Vector4(0, 1, 1, 1) },
      uLensRadius: { value: 0 },
      uLensLipschitz: { value: 1 },
      uLensInvM: { value: new THREE.Matrix4() },
      uLensInvT: { value: new THREE.Vector4(0, 0, 0, 0) },
      uLensPostInvM: { value: new THREE.Matrix4() },
      uLensPostInvT: { value: new THREE.Vector4(0, 0, 0, 0) },
      uFinalInvT: { value: new THREE.Vector4() },
      uFinalSigmaMin: { value: 1 },
      uInvRotor: { value: new THREE.Matrix4() },
      uW0: { value: 0 },
      uSliceHalfW: { value: 0 },
      // Balloon inverted-union: inert defaults; alive only under the
      // SURFACE_BALLOON arm (rho 1 so a stray enabled read could never
      // divide by zero). Three.js ignores entries the compiled program
      // does not use, so these stay unconditional.
      uBalloonCenter: { value: new THREE.Vector3() },
      uBalloonR: { value: 0 },
      uBalloonRho: { value: 1 },
      uBalloonFar: { value: 0 },
      // The echo's independent tint: inert default (strength 0) is a
      // bit-exact identity, matching the 3D twin. Packed by the SHARED
      // packSurfaceBalloonTint (surface-material.ts) — this material
      // declares the same uniform names, so no 4D-local pack helper is
      // needed.
      uBalloonTint: { value: new THREE.Vector3() },
      uBalloonTintStrength: { value: 0 },
      uBalloonColorLUT: { value: placeholderLUT },
      uBalloonPaletteEnabled: { value: 0 },
      // Ground plane: inert defaults; alive only under the
      // SURFACE_GROUND_PLANE arm (ball radius 1 so a stray enabled read
      // could never divide by zero, albedo white so a stray enabled floor
      // is visible rather than a black band).
      uGroundY: { value: 0 },
      uGroundFadeStart: { value: 0 },
      uGroundFadeEnd: { value: 0 },
      uGroundBallR: { value: 1 },
      uGroundBallC: { value: new THREE.Vector3() },
      uGroundAlbedo: { value: new THREE.Vector3(1, 1, 1) },
      uGroundPattern: { value: 0 },
      uGroundTileScale: { value: 0.64 },
      uGroundEmission: { value: 0 },
      // The pentagrid floor's 32-float wire — the 3D twin's inert default
      // (zeroed until packSurfacePentagridUniforms writes it, mutated in
      // place; the reading branch dispatches on uGroundPattern).
      uPentagridData: { value: new Float32Array(32) },
      // Same live selector/half-cell wire as the 3D material. Finite roots
      // and either arm's optional clip remain source-baked; the
      // presentation radius default is the frozen window multiplier.
      uTilingGroup: { value: 0 },
      uTilingH: { value: 1 },
      uTilingPresentationR: { value: LATTICE_PRESENTATION_RADIUS_MULT },
      uColorSource: { value: 0 },
      uColorSpeed: { value: 0.5 },
      uColorLUT: { value: placeholderLUT },
      uLightDir: { value: new THREE.Vector3(...lightDirection(135, 50)) },
      uAmbient: { value: 0.25 },
      uCamPos: { value: new THREE.Vector3() },
      uInvProjView: { value: new THREE.Matrix4() },
      // Automatic Surface focal plane; overwritten by scene frame wiring.
      uFocusPlane: { value: new THREE.Vector4(0, 0, -1, 1) },
      uBgTop: { value: BG_TOP.clone() },
      uBgBottom: { value: BG_BOTTOM.clone() },
      // Background shape: linear defaults, matching the 3D twin.
      uBgShape: { value: 0 },
      uBgCenter: { value: new THREE.Vector2(0.5, 0.5) },
      uBgScale: { value: new THREE.Vector2(1, 1) },
      uFogDensity: { value: 1 },
      uFogTint: { value: new THREE.Vector3(1, 1, 1) },
      uFogTintStrength: { value: 0 },
      // Environment light: matches state-params.ts's DEFAULT_SURFACE_ENV_LIGHT.
      uEnvLight: { value: 0.35 },
      // Placeholder; the scene overwrites it per frame with the camera's
      // true angular pixel size.
      uPixelEps: { value: 0.002 },
      uAcceptPixelEps: { value: 0.002 },
      // The pixel CENTRE, the 3D tracer's default: zero here is what
      // makes a single-pass trace value-identical to the
      // pre-supersampling one, and setSurfaceFrameUniforms rewrites it
      // per armed job so no abandoned settle leaks a jitter forward. All
      // four spelled out: THREE.Vector4 defaults w to 1, and w is the
      // dither's y offset in pixels (the 3D tracer's note).
      uPixelJitter: { value: new THREE.Vector4(0, 0, 0, 0) },
      // Full-tier defaults; the scene overwrites all four per tier, same
      // knobs as the 3D tracer.
      uMarchSteps: { value: SURFACE_FULL_MARCH_STEPS },
      uShadowSteps: { value: SURFACE_FULL_SHADOW_STEPS },
      uAoTaps: { value: SURFACE_FULL_AO_TAPS },
      uHitFloor: { value: SURFACE_FULL_HIT_FLOOR },
      uPatternCalibration: { value: new THREE.Vector4() },
    },
    // Which scene arms are compiled in. Like the 3D tracer's variant names
    // these are resolved JS-side ({@link surface4FragmentFor}), so the
    // entries here are change detection and a program-cache key, never
    // driver-parsed text — {@link setSurface4Balloon} and
    // {@link setSurface4GroundPlane} flip them and reassemble the source.
    // Both off is the shipped tracer, byte for byte.
    //
    // THE KEYS DELIBERATELY DO NOT MATCH THE GLSL DIRECTIVES. The `#if`
    // names in SURFACE4_FRAGMENT are the 3D ones (`SURFACE_BALLOON`,
    // `SURFACE_GROUND_PLANE`) because the 3D resolver is what reads them
    // (see surface4FragmentFor: reuse, so there is one definition of what
    // an arm directive means); these SURFACE4_-prefixed keys are this
    // material's own state, and three.js prepends them as inert defines
    // over a source whose arms are already resolved. Renaming the
    // directives to match would break the resolution. SURFACE4_FINISH is
    // the third key under the same rule (its directive is the 3D
    // `SURFACE_FINISH`; setSurface4Materials flips it). SURFACE4_PATTERN is
    // added only while live so the legacy define set stays exact.
    defines: {
      SURFACE4_BALLOON: 0,
      SURFACE4_GROUND_PLANE: 0,
      SURFACE4_FINISH: 0,
      SURFACE4_CONDENSATION: 0,
    },
    vertexShader: SURFACE4_VERTEX,
    // All arms off resolves to SURFACE4_FRAGMENT verbatim (62765 B, under
    // the 64KB strip threshold), so a plain 4D session hands the driver
    // exactly the source it did before the balloon and floor lifts (plus
    // the envTint term, the shared backgroundShapeT splice, and the finish
    // lanes' two unconditional block members).
    fragmentShader: surface4FragmentFor(),
    depthTest: false,
    depthWrite: false,
  });
  material.uniformsGroups = [maps];
  // The group owns a GL buffer of its own, which the renderer frees only when
  // the group is disposed — so freeing the material has to free the block too.
  material.addEventListener("dispose", () => maps.dispose());
  mapBuffers.set(material, buffers);
  return material;
}
