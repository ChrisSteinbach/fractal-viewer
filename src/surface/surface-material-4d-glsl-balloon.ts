/**
 * The 4D balloon, slice then invert: its uniforms and DE rename, and the
 * union wrapper over the 4D DE, around the 3D twin's inversion.
 */
import { SURFACE_BALLOON_INVERT_GLSL } from "./surface-material-glsl-balloon";

export const SURFACE4_BALLOON_DECLS_GLSL = /* glsl */ `\
#if SURFACE_BALLOON
// The balloon inverted-union scene, one dimension up (the 3D arm wraps the
// same CPU oracle). The wrapper past the descent bodies composes
// fractal/balloon-de.ts's estimateBalloonDistance over this tracer's
// public DE — this rename points the descent's three definitions at
// surfaceDEFractal so the wrapper can own the public names, the
// SURFACE_FOLD_LENS idiom the 3D file borrowed it from.
//
// SLICE THEN INVERT is the whole 4D decision. I(p) is a PLAIN 3D inversion
// of the MARCHED point, applied BEFORE the descent's
// uInvRotor * vec4(p, uW0) lift, so the echo is the 3D inversion of exactly
// the slice being drawn rather than a 4D inversion sliced afterwards — the
// explorer echo's precedent (scene.ts's shared-geometry echo Points). The
// arm is therefore textually the 3D one: it wraps the vec3 overloads and
// never touches w. This module's doc carries the argument in full.
//
// uBalloon* are packed by setSurface4Balloon from buildBalloon's
// convention: center + MARGINED rho (the bound's divisor), R in world
// units, uBalloonFar = BALLOON_FAR_CAP_RHO * raw ball radius. The ball is
// the ORIGIN and the FULL 4D visible radius, which is the host's decision
// and not this arm's — see the module doc.
uniform vec3 uBalloonCenter;
uniform float uBalloonR;
uniform float uBalloonRho;
uniform float uBalloonFar;
// The echo's own tint, the 3D arm's uBalloonTint/ uBalloonTintStrength
// verbatim, packed by the SAME packSurfaceBalloonTint (surface-material.ts
// — both materials declare these names). Mixed into the BASE COLOUR of a
// shell hit, before lighting; strength 0 is the default and mix(x, y, 0.0)
// == x exactly, so an unset tint is today's frame byte for byte.
uniform vec3 uBalloonTint;
uniform float uBalloonTintStrength;
// Independent balloon gradient, with the same explicit-inherit gate and
// source-radius coordinate as the 3D tracer.
uniform sampler2D uBalloonColorLUT;
uniform float uBalloonPaletteEnabled;
#define surfaceDE surfaceDEFractal
#endif`;

export const SURFACE4_BALLOON_UNION_GLSL = /* glsl */ `\
#if SURFACE_BALLOON
#undef surfaceDE
  // The balloon union: fractal/balloon-de.ts's estimateBalloonDistance
  // mirrored term for term over the descent's public DE. min(DE(p),
  // (|p-c|/rho)*DE(I(p))) is conservative at every R — a min of two
  // conservative bounds — and the shell term's cutoff scales by the inverse
  // of its value factor, so the cutoff early-exit contract survives
  // verbatim (the oracle's module doc carries both arguments; nothing about
  // either is dimension-specific, which is why this arm is the 3D one
  // textually).
${SURFACE_BALLOON_INVERT_GLSL}
  // NO balloonInnerDE here, and that is a real difference from the 3D arm
  // rather than an omission. The union requires its inner estimator to be
  // far-field SOUND — a true lower bound outside the ball — because the
  // balloon march is the one marcher that evaluates it out there. 3D needs
  // a clamp because two of its cores are FORWARD ORBITS whose far value is
  // not a distance to anything (escape's |q|/dr, the bulb's Boettcher
  // form). This tracer has exactly ONE core, the certified beam descent,
  // whose far field IS the value-exact depth-0 sphere floor
  // max(best, sphereBound) * uFinalSigmaMin. So the union composes over
  // surfaceDEFractal directly — and a future 4D forward-orbit core would
  // have to bring the clamp with it.
  float surfaceDE(vec3 p, float cutoff) {
    float dF = surfaceDEFractal(p, cutoff);
    float scale;
    vec3 q = balloonInvert(p, scale);
    float dS =
      scale * surfaceDEFractal(q, cutoff > 0.0 ? cutoff / scale : 0.0);
    return min(dS, dF);
  }
  float surfaceDE(vec3 p) {
    float dF = surfaceDEFractal(p);
    float scale;
    vec3 q = balloonInvert(p, scale);
    float dS = scale * surfaceDEFractal(q);
    return min(dS, dF);
  }
  // Hit-info with argmin routing (the oracle's attribution convention: ties
  // -> fractal). The descent runs at the WINNING term's own query point,
  // and colorPos reports that point so the height/radius color sources read
  // the shell's SOURCE geometry instead of clamping at the far wall. sStar
  // rides out with the rest and is the winning descent's own segment
  // parameter, so a shell hit's radius color lifts through the w its source
  // point sits at rather than the slab's centre plane — the one output the
  // 3D wrapper has no counterpart for. shell mirrors the same argmin as a
  // 0/1 flag — 1.0 when the inverted echo term won, 0.0 on the fractal term
  // or a tie — so the caller can restrict the tint mix to shell hits alone;
  // kept right after colorPos, with sStar staying the trailing output.
  float surfaceDEBalloonHitInfo(
    vec3 p,
    out vec3 colorPos,
    out float shell,
    out int firstChoice,
    out float trap,
    out float rings,
    out float sheets,
    out float sStar
  ) {
    float dF = surfaceDEFractal(p);
    float scale;
    vec3 q = balloonInvert(p, scale);
    float dS = scale * surfaceDEFractal(q);
    if (dS < dF) {
      colorPos = q;
      shell = 1.0;
      return scale *
        surfaceDEFractal(q, firstChoice, trap, rings, sheets, sStar);
    }
    colorPos = p;
    shell = 0.0;
    return surfaceDEFractal(p, firstChoice, trap, rings, sheets, sStar);
  }

#endif`;
