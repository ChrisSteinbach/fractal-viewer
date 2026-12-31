/** One transport body for the two GLSL tracers and all WGSL Surface cores.
 * The caller supplies cinematicDE(p, workIndex), cinematicPlaneBlocked(a,b),
 * cinematicVisibilityInterval(a,b), cinematicStepScale(),
 * and cinematicEnvironment(pos,n,rd,baseEncoded,fa,fb). DE queries must see
 * the public displayed-space object, including its posed 4D slice/Balloon.
 * The environment callback returns linear reflection only: existing finish
 * shading with shadow/AO/transmission zero, decoded without clamping.
 *
 * Every output is linear HDR. Visibility is conservative on exhaustion and
 * nonfinite DE, and counts those refusals per invocation. The transport is
 * surface-only: the participating medium this body once carried was removed
 * on its measured cost (see surface-lighting.ts).
 *
 * THE TRANSPORT IS DETERMINISTIC: a disk light is shaded from its centre,
 * with its size entering analytically, never by sampling points on it. The
 * shipped estimator sampled one random disk point per light per pass, so a
 * penumbra was the average of eight 0-or-1 visibility answers, which reads
 * as grain. Brightening a light only widened the gap between the lit and
 * shadowed sides of that grain. The record is in
 * docs/cinematic-surface-lighting.md, "Smooth authored lights". Size now
 * enters three ways, all from the same angular extent:
 *  - shadow softness: the DE penumbra along the centre ray, measured in
 *    units of the disk's angular radius, so a larger or nearer disk casts
 *    a wider penumbra;
 *  - irradiance: flux / (PI * (d^2 + r^2)), the disk's exact on-axis value,
 *    finite as the shading point approaches the emitter;
 *  - highlight: the Phong lobe widened by the disk's angular extent, so
 *    a larger disk gives a broader and dimmer highlight.
 * The caller's occlusion factor scales only the ambient fill. That is the
 * classic tracers' ambient * ao term, and their own probe supplies it.
 */
import { SURFACE_LIGHTING_MAX_SHADOW_STEPS } from "../look/surface-lighting";

export interface SurfaceLightingShaderDialect {
  language: "glsl" | "wgsl";
  /** One of the nine frozen vec4 lanes; expressions may index a light. */
  field: (index: number | string) => string;
}

export function surfaceLightingShaderSource(
  dialect: SurfaceLightingShaderDialect,
): string {
  const wg = dialect.language === "wgsl";
  const v3 = wg ? "vec3f" : "vec3";
  const v4 = wg ? "vec4f" : "vec4";
  const it = wg ? "i32" : "int";
  const ft = wg ? "f32" : "float";
  const f = wg ? "let" : "float";
  const mv = wg ? "var" : "float";
  const mi = wg ? "var" : "int";
  const c2 = wg ? "let" : "vec2";
  const c3 = wg ? "let" : v3;
  const m3 = wg ? "var" : v3;
  const c4 = wg ? "let" : v4;
  const b = wg ? "let" : "bool";
  const lane = dialect.field;
  const fn = (
    name: string,
    args: [string, string][],
    result: string,
    body: string,
  ): string =>
    (wg
      ? `fn ${name}(${args.map(([n, t]) => `${n}: ${t}`).join(", ")}) -> ${result}`
      : `${result} ${name}(${args.map(([n, t]) => `${t} ${n}`).join(", ")})`) +
    ` {\n${body}\n}\n`;
  const choose = (no: string, yes: string, test: string): string =>
    wg ? `select(${no}, ${yes}, ${test})` : `(${test} ? ${yes} : ${no})`;
  const def = wg
    ? "var<private> cinematicVisibilityExhausted: f32 = 0.0;\nvar<private> cinematicVisibilityInvalid: f32 = 0.0;\n"
    : "float cinematicVisibilityExhausted = 0.0;\nfloat cinematicVisibilityInvalid = 0.0;\n";
  // The visible fraction of a disk of the given radius centred at endP, seen
  // from startP. The DE penumbra estimate: the narrowest angular clearance
  // any surface leaves the centre ray, in units of the disk's own angular
  // radius (so softness = distance / radius). On approach, triangulate
  // the closest miss between samples so a thin ridge can narrow clearance.
  // When the bound rises, use its own angular clearance. A jump between
  // lower bounds can make the triangulation report a false contact.
  // The segment's last radius is never scored: a DE cannot tell
  // a wall behind the emitter from one in front, so a light mounted against
  // a wall would otherwise dim itself. Reaching the emitter is tested
  // before surface contact for the same reason. Contact within the world
  // epsilon is a full shadow, as are an exhausted budget and a nonfinite
  // DE: unresolved visibility stays dark.
  const visibility = fn(
    "cinematicVisibility",
    [
      ["startP", v3],
      ["endP", v3],
      ["radius", ft],
      ["workIndex", it],
    ],
    ft,
    `
  if (cinematicPlaneBlocked(startP, endP)) { return 0.0; }
  ${c3} delta = endP - startP;
  ${f} distance = length(delta);
  if (distance == 0.0) { return 1.0; }
  ${c3} direction = delta / distance;
  ${c2} interval = cinematicVisibilityInterval(startP, endP);
  ${f} end = min(distance, interval.y);
  ${mv} t = max(0.0, interval.x);
  if (t >= end) { return 1.0; }
  ${f} epsilon = ${lane(7)}.z;
  ${f} softness = distance / radius;
  ${mv} clearance = 1.0;
  ${mv} previous = 1.0e20;
  ${mi} reached = 0;
  for (${mi} step = 0; step < ${SURFACE_LIGHTING_MAX_SHADOW_STEPS}; step++) {
    if (step >= ${it}(${lane(8)}.y)) { break; }
    ${f} d = cinematicDE(startP + direction * t, workIndex);
    if (!(d >= 0.0) || d > 1.0e30) {
      if (!(d < 0.0)) { cinematicVisibilityInvalid += 1.0; }
      return 0.0;
    }
    ${f} stride = d * cinematicStepScale();
    if (stride >= end - t) { reached = 1; break; }
    if (d <= epsilon) { return 0.0; }
    if (distance - t > radius) {
      ${f} y = ${choose("0.0", "d * d / (2.0 * previous)", "d < previous")};
      ${f} closest = sqrt(max(d * d - y * y, 0.0));
      clearance = min(clearance, softness * closest / max(t - y, epsilon));
      if (clearance <= 0.001) { return 0.0; }
    }
    if (!(t + stride > t)) { cinematicVisibilityInvalid += 1.0; return 0.0; }
    previous = d;
    t += stride;
  }
  if (reached == 0) {
    cinematicVisibilityExhausted += 1.0;
    return 0.0;
  }
  ${f} v = clamp(clearance, 0.0, 1.0);
  return v * v * (3.0 - 2.0 * v);`,
  );
  const surface = fn(
    "cinematicSurface",
    [
      ["pos", v3],
      ["n", v3],
      ["rd", v3],
      ["baseEncoded", v3],
      ["fa", v4],
      ["fb", v4],
      ["backgroundLinear", v3],
      ["occlusion", ft],
      ["workIndex", it],
    ],
    v3,
    `
  ${c3} base = pow(max(baseEncoded, ${v3}(0.0)), ${v3}(2.2));
  ${b} classic = fa.x == 0.4 && fa.y == 32.0 && fa.z == 0.0 &&
    fa.w == 0.0 && fb.x == 0.0 && fb.y == 1.0;
  ${f} specular = ${choose("fa.x", `${lane(6)}.w`, "classic")};
  ${f} exponent = ${choose("fa.y", `2.0 / (${lane(7)}.x * ${lane(7)}.x) - 2.0`, "classic")};
  ${f} diffuseWeight = ${choose("1.0", "1.0 - specular", "classic")};
  ${c3} metalTint = mix(${v3}(1.0), base, fa.z * fb.y);
  ${m3} color = base * ${lane(6)}.xyz * (1.0 - fa.z) * occlusion;
  ${c3} origin = pos + n * (${lane(7)}.z * 4.0);
  for (${mi} light = 0; light < 2; light++) {
    if (light >= ${it}(${lane(7)}.y)) { break; }
    ${c4} emitter = ${lane("light * 3 + 1")};
    if (emitter.w == 0.0) { continue; }
    ${c4} disk = ${lane("light * 3")};
    ${c3} delta = disk.xyz - pos;
    ${f} distance2 = dot(delta, delta);
    if (distance2 <= 1.0e-20) { continue; }
    ${f} distance = sqrt(distance2);
    ${c3} wi = delta / distance;
    ${f} cosine = max(0.0, dot(n, wi));
    ${f} emitterCosine = max(0.0, -dot(emitter.xyz, wi));
    if (cosine == 0.0 || emitterCosine == 0.0) { continue; }
    ${f} visible = cinematicVisibility(origin, disk.xyz, disk.w, workIndex);
    if (visible == 0.0) { continue; }
    ${f} spread = disk.w * disk.w / (distance2 + disk.w * disk.w);
    ${f} lobe = exponent / (1.0 + 0.25 * exponent * spread);
    ${f} highlight = specular * (lobe + 2.0) *
      pow(max(0.0, -dot(reflect(-wi, n), rd)), lobe) / 6.283185307179586;
    ${f} weight = emitter.w * emitterCosine * cosine * visible /
      (3.141592653589793 * (distance2 + disk.w * disk.w));
    color += ${lane("light * 3 + 2")}.xyz * weight *
      (base * (diffuseWeight * (1.0 - fa.z) / 3.141592653589793) + metalTint * highlight);
  }
  color += cinematicEnvironment(pos, n, rd, baseEncoded, fa, fb);
  ${f} f0 = mix(0.04, 1.0, fa.z);
  ${f} fresnel = f0 + (1.0 - f0) * pow(1.0 - clamp(dot(n, -rd), 0.0, 1.0), 5.0);
  return mix(color, backgroundLinear, fb.x * (1.0 - fresnel));`,
  );
  // Every math body above is shared; only declarations, casts and field
  // access differ between the two emitted shader dialects.
  return def + visibility + surface;
}
