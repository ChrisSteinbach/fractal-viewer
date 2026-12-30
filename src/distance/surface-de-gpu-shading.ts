import {
  SURFACE_FINISH_WGSL,
  surfaceFinishShadeSource,
} from "../look/surface-finish";
import { surfacePatternShadeSourceWgsl } from "./surface-pattern-shade";
import { LATTICE_TILING_CODE } from "../shape/tiling";

import { SURFACE_GPU_RAY_MISS } from "./surface-de-gpu-layout";
import type { SettingsSource } from "./surface-de-gpu-settings";
import type { VariantsSource } from "./surface-de-gpu-variants";

export type ShadingSource = ReturnType<typeof buildShading>;

export function buildShading({
  settings,
  variants,
}: {
  settings: SettingsSource;
  variants: VariantsSource;
}) {
  const {
    core,
    core4,
    tiling,
    latticeTiling,
    condensationShapes,
    balloon,
    statusOut,
    groundPlane,
    finish,
    pattern,
    floorPattern,
    material,
  } = settings;
  const { probeDe, marchDither, latticeCarrierArgs } = variants;

  // The two LUT color sources whose NORMALIZER is dimension-specific
  // (every other shade term reconciles under the packing contract).
  // The 3D cores read the visible radius straight —
  // for the 4D cores that slot carries the slice-adjusted march gate,
  // which is what the sphere gate/shadow clamp/fog want but would make
  // these two colorings SWIM as w0 slides — so the 4D arm mirrors
  // surface-material-4d-glsl-shading.ts instead: HEIGHT normalizes by the FULL 4D
  // visible radius (params.visRadius4), and RADIUS lifts the hit
  // through the rotor for the TRUE 4D radius, then normalizes its
  // center-relative distance over the visible set's own [minD, maxD]
  // band (params.radiusCenter4/radiusMinD/radiusInvRange —
  // buildColors4's radius convention; still rotor/slice-invariant, the
  // band is an attractor-frame constant) — at the slab hit's OWN w:
  // hit-info's sStar places the hit along the query
  // segment, and stays 0 wherever no slab is descended (h = 0, the
  // noslab kernels, every 3D core), which keeps hitW equal to w0 there
  // bit for bit.
  //
  // Under BALLOON both dimensions' sources read the winning term's SOURCE
  // point `hi.colorPos` instead of `pos`. The 4D radius source additionally
  // pairs that point with the same source descent's sStar before the rotor
  // lift, matching the GLSL arm's cpos routing.
  const shadeHeightU = core4
    ? tiling
      ? `let tiledViewY = dot(
        vec4f(
          params.rotorInvR0.y,
          params.rotorInvR1.y,
          params.rotorInvR2.y,
          params.rotorInvR3.y,
        ),
        hi.tilingPoint,
      );
      u = clamp(tiledViewY / params.visRadius4 * 0.5 + 0.5, 0.0, 1.0);`
      : `u = clamp(${balloon ? "hi.colorPos" : "pos"}.y / params.visRadius4 * 0.5 + 0.5, 0.0, 1.0);`
    : tiling
      ? `u = clamp(hi.tilingPoint.y / visR * 0.5 + 0.5, 0.0, 1.0);`
      : balloon
        ? `u = clamp(hi.colorPos.y / visR * 0.5 + 0.5, 0.0, 1.0);`
        : `u = clamp(pos.y / visR * 0.5 + 0.5, 0.0, 1.0);`;
  const shadeRadiusU =
    core === "escape4" ||
    core === "sphereInv4" ||
    core === "menger4" ||
    core === "sphaira4"
      ? // The same attractor-frame radius ramp, through this
        // core's own lift (it emits none of the descents' 4D helpers, and
        // its slab is pinned to 0 so there is no sStar term to add). The
        // packer fills the band with (0, 0, 1/visRadius4), so the ramp is
        // |q4| over the bounding ball — neither an escape chain nor the
        // carve has a probe-fit band to normalize against.
        tiling
        ? `let q4c = hi.tilingPoint;
      u = clamp(
        (length(q4c - params.radiusCenter4) - params.radiusMinD) *
          params.radiusInvRange,
        0.0, 1.0);`
        : `let q4c = ${
            core === "sphereInv4"
              ? "liftSphereInv4"
              : core === "menger4"
                ? "liftMenger4"
                : core === "sphaira4"
                  ? "liftSphaira4"
                  : "liftEscape4"
          }(pos);
      u = clamp(
        (length(q4c - params.radiusCenter4) - params.radiusMinD) *
          params.radiusInvRange,
        0.0, 1.0);`
      : core4
        ? tiling
          ? `let q4c = hi.tilingPoint;
      u = clamp(
        (length(q4c - params.radiusCenter4) - params.radiusMinD) *
          params.radiusInvRange,
        0.0, 1.0);`
          : `let hitW = params.w0 + hi.sStar * params.sliceHalfW;
      let q4c = rotorInvApply4(vec4f(${balloon ? "hi.colorPos" : "pos"}, hitW));
      u = clamp(
        (length(q4c - params.radiusCenter4) - params.radiusMinD) *
          params.radiusInvRange,
        0.0, 1.0);`
        : tiling
          ? `u = clamp(length(hi.tilingPoint.xyz) / visR, 0.0, 1.0);`
          : balloon
            ? `u = clamp(length(hi.colorPos) / visR, 0.0, 1.0);`
            : `u = clamp(length(pos) / visR, 0.0, 1.0);`;

  // Independent balloon palette first, then the orthogonal tint. The
  // coordinate is balloon-de.ts's renderer-neutral normalized radius of
  // the exact pre-inversion source query whose shell image won. flags bit1
  // is explicit non-inherit; fractal-term hits and inherit retain the
  // existing base path without a second sample.
  const shadeBalloonPalette = balloon
    ? `
  if ((shade.flags & 2u) != 0u && hi.shell > 0.5) {
    let balloonU = clamp(
      length(hi.colorPos - params.balloonCenter) / params.balloonRho,
      0.0,
      1.0,
    );
    let balloonIndex = min(floor(balloonU * 256.0), 255.0);
    base = textureSampleLevel(
      balloonLutTex,
      lutSamp,
      vec2f((balloonIndex + 0.5) / 256.0, 0.5),
      0.0,
    ).rgb;
  }`
    : "";

  // The echo's own tint (balloon only), at the BASE-ALBEDO site
  // — after the colour source resolves `base`, before the sRGB decode and
  // the lighting product — so the inverted copy reads as an echo rather
  // than as more of the same object, while the shell still shades as
  // geometry and the specular stays untinted (the `envTint` rule two
  // paragraphs down). `hi.shell` is the union argmin's attribution, so a
  // FRACTAL-term hit is untouched at ANY strength; and strength 0 — the
  // packer's default and the document's absent-field value — is
  // `mix(x, y, 0)` = x exactly, today's frame byte for byte. A
  // non-balloon kernel emits NOTHING here: it has no `shell` member to
  // read, and its shade text must stay the shipped one.
  const shadeBalloonTint = balloon
    ? `
  base = mix(base, shade.balloonTint, shade.balloonTintStrength * hi.shell);`
    : "";

  // The pattern arm's call, at the base-albedo site — AFTER the colour
  // source and the balloon palette/tint, BEFORE lighting and fog (the
  // document's order: color source -> balloon palette -> tint -> pattern ->
  // lighting -> fog).
  // The pattern is object-attached, so the albedo reads the RAW attractor
  // point the hit-info resolved into `hi.source4` (the frame oracle's
  // source4: visible hit -> balloon source query -> inverse 4D view ->
  // final inverse; a fold final is the winning branch's already-resolved
  // tuple). Normalization splits by dimension exactly like the height/
  // radius colour sources: 3D reuses the shared bound centre, 4D the raw
  // bounding radius with the implicit zero centre. The hit's own slot
  // picks its material from the shared B lane (already fetched as `fb`);
  // the footprint is the tier-INDEPENDENT acceptance epsilon at the hit
  // depth — params.pixelEps, the march's own acceptance slope the host
  // packs from the native-height acceptPixelEps — normalized by the raw
  // bounding radius, the GLSL `uAcceptPixelEps * t / uBoundingRadius`
  // twin, so preview and settle tiers cannot change the material detail.
  // Tiled Balloon inherits the winning descent's inverse-final frame,
  // matching both GLSL twins. Keep the older tiling-only source byte-exact;
  // its historical direct tilingPoint read remains outside this new arm.
  const shadePattern = pattern
    ? core4
      ? `
  let objectP = ${tiling && !balloon ? "hi.tilingPoint" : "hi.source4"}.xyz / params.boundingRadius;
  let patternFootprint = params.pixelEps * t / params.boundingRadius;
  base = patternShade(base, objectP, fb, shade.patternCalibration, hi.sheets, patternFootprint);`
      : `
  let objectP = (${tiling && !balloon ? "hi.tilingPoint" : "hi.source4"}.xyz - params.boundCenter) / params.boundingRadius;
  let patternFootprint = params.pixelEps * t / params.boundingRadius;
  base = patternShade(base, objectP, fb, shade.patternCalibration, hi.sheets, patternFootprint);`
    : "";

  // The march entry's gate: balloon mode drops the
  // visible-sphere gate (every ray can hit the enclosing shell) and caps
  // at the oracle's far horizon `|ro − c| + far`; capped rays keep the
  // same MISS path (background). The dither applies at t = 0, where its
  // max(t, 1.0) scale is exactly the GLSL arm's. The non-balloon arm is
  // the shipped text, byte for byte.
  // What a sphere-gate/sphere-exit MISS terminates as. With the
  // ground plane compiled in, the march classifies the miss against the
  // floor (PLANE inside the fade band, MISS past it — beyond fadeEnd the
  // shade would return pure background anyway, so those rays keep the
  // one-write miss path); without it, the literal MISS status — the
  // shipped text, byte for byte. Balloon never composes (throw above),
  // so the step loop's shared sphere-exit write — the balloon gate
  // itself has no early-outs — keeps the literal there too.
  const marchMissStatus = groundPlane
    ? "groundPlaneStatus(ro, rd)"
    : `${SURFACE_GPU_RAY_MISS}.0`;
  // The status side-channel write. Emitted at EVERY exit of
  // marchRays — both sphere-gate early-outs, the defensive non-ACTIVE
  // guard and the fall-through — so a slot's word is this pass's answer
  // and never a stale one; empty, and so byte-identical, without the flag.
  const statusStore = (indent: string): string =>
    statusOut ? `\n${indent}statusOut[slotI] = u32(st.y);` : "";
  const marchGate = balloon
    ? `  // No visible-sphere gate in balloon mode — the enclosing
  // shell can be hit from anywhere, so every ray marches from the
  // camera, capped at the oracle's far horizon.
  let tFar = length(ro - params.balloonCenter) + params.balloonFar;
  var t = st.x;
  if (t < 0.0) {
    t = 0.0;${marchDither}
  }`
    : latticeTiling
      ? `  // Lattice presentation gate: intersect the world observation
  // sphere with the attractor-y slab ONCE, then march only inside the
  // carrier — the finite presentation of an unbounded set (the GLSL
  // arm's entry, one text the host never has to explain). A ray that
  // never enters the carrier is a miss, exactly like the sphere gate.
  let carrier = latticePresentationInterval(${latticeCarrierArgs});
  if (!carrier.ok || params.tilingGroup != ${LATTICE_TILING_CODE}u${
    core4 ? " || params.sliceHalfW > 0.0" : ""
  }) {
    st.y = ${marchMissStatus};
    states[ray] = st;${statusStore("    ")}
    return;
  }
  let tFar = carrier.tFar;
  if (tFar <= 0.0) {
    st.y = ${marchMissStatus};
    states[ray] = st;${statusStore("    ")}
    return;
  }
  var t = st.x;
  if (t < 0.0) {
    t = carrier.tEnter;${marchDither}
  }`
      : `  // Sphere gate, origin-centered like the GLSL marcher (the emulator's
  // exact arithmetic; recomputed per pass — cheaper than persisting).
  let radius = params.visibleRadius * 1.02;
  let bq = dot(ro, rd);
  let cq = dot(ro, ro) - radius * radius;
  let disc = bq * bq - cq;
  if (disc < 0.0) {
    st.y = ${marchMissStatus};
    states[ray] = st;${statusStore("    ")}
    return;
  }
  let sq = sqrt(disc);
  let tFar = -bq + sq;
  if (tFar <= 0.0) {
    st.y = ${marchMissStatus};
    states[ray] = st;${statusStore("    ")}
    return;
  }
  var t = st.x;
  if (t < 0.0) {
    t = max(-bq - sq, 0.0);${marchDither}
  }`;
  // The shade entry's fog-origin gate: balloon mode keeps
  // the sphere-entry recompute but drops the defensive no-intersection
  // miss — a shell hit can sit entirely outside the visible sphere, and
  // that early-out would paint a real hit as background — and clamps
  // tEnter to t so the fog pow never sees a negative base (the GLSL
  // arm's guard); shell hits nearer than the entry read fog-free. The
  // non-balloon arm is the shipped text, byte for byte.
  const shadeGate = balloon
    ? `  // Sphere-gate recompute, only for tEnter (the fog origin) —
  // no defensive no-intersection miss (a shell hit can sit
  // entirely outside the visible sphere).
  let radius = params.visibleRadius * 1.02;
  let bq = dot(ro, rd);
  let cq = dot(ro, ro) - radius * radius;
  let disc = bq * bq - cq;
  let sq = sqrt(max(disc, 0.0));
  let t = st.x;
  // --- shade: surface-material.ts main()'s hit path, term for term ---
  let pos = ro + rd * t;
  // The sphere entry when one exists — and the closest-approach depth
  // max(-bq, 0) for rays that MISS the sphere, NOT 0: both forms meet at
  // the silhouette (disc -> 0 collapses the entry to -bq), so the fog
  // origin is CONTINUOUS across the frame (the GLSL arm's fix — seeding
  // misses from the camera painted the sphere's silhouette as a lighter
  // disc over the shell). Clamped to t: a shell hit can land NEARER than
  // the origin, and the fog pow below must never see a negative base —
  // such hits read fog-free.
  let tEnter = min(max(-bq - sq, 0.0), t);`
    : latticeTiling
      ? `  // Carrier recompute, only for tEnter (the fog origin) — the
  // lattice march's own interval, recomputed exactly as the GLSL arm
  // recomputes the sphere entry. Defensive: a HIT ray always intersected
  // the carrier; a non-ok interval (stale pack or a slab guard) reads
  // fog-free.
  let carrier = latticePresentationInterval(${latticeCarrierArgs});
  let t = st.x;
  // --- shade: surface-material.ts main()'s hit path, term for term ---
  let pos = ro + rd * t;
  // The pre-dither carrier entry — exactly main()'s tEnter fog origin.
  let tEnter = select(t, max(carrier.tEnter, 0.0), carrier.ok);`
      : `  // Sphere-gate recompute, only for tEnter (the fog origin) — cheaper
  // than persisting it in the march state.
  let radius = params.visibleRadius * 1.02;
  let bq = dot(ro, rd);
  let cq = dot(ro, ro) - radius * radius;
  let disc = bq * bq - cq;
  if (disc < 0.0) {
    // Defensive — a HIT ray always intersected the gate sphere.
    colorOut[ray] = pack4x8unorm(vec4f(bg, 1.0));
    layerOut[ray] = packSurfaceLayer(0.0, 0.0, 1.0);
    return;
  }
  let sq = sqrt(disc);
  let t = st.x;
  // --- shade: surface-material.ts main()'s hit path, term for term ---
  let pos = ro + rd * t;
  // The PRE-dither sphere entry — exactly main()'s tEnter fog origin.
  let tEnter = max(-bq - sq, 0.0);`;
  // The shadow tap: the balloon receives shadows, never
  // casts them — shadow rays test the FRACTAL alone, so the enclosing
  // shell cannot black out the scene it wraps. Normal + AO stay on the
  // public union names.
  const shadowDe = balloon ? `${probeDe}Fractal` : probeDe;

  // Per-slot finish lighting (option doc) — these splices stay
  // independent of the material-wire/pattern gate. ONE finishShade emission serves all seven cores: the
  // shade entry below is shared text, which is why the 4D half of this
  // feature costs no extra emission.
  const finishFnText = finish
    ? `
// Per-slot finish lighting — surface-finish.ts's surfaceFinishShadeSource,
// ONE emission shared by every core (the shade entry is shared text).
${surfaceFinishShadeSource(SURFACE_FINISH_WGSL, groundPlane, groundPlane && floorPattern)}`
    : "";
  // The pattern body (surface-pattern-shade.ts's WGSL twin), ONE emission
  // shared by every core — the GLSL tracers' SURFACE_PATTERN arm in the
  // shade kernel's dialect. Spliced into the shade entry alone, exactly
  // like finishFnText, so march/eval kernels stay byte-identical under
  // the flag. Every function reads only its parameters and builtins; the
  // call site supplies the frame reconstruction and the calibration.
  const patternFnText = pattern
    ? `
// Patterned albedo — surface-pattern-shade.ts's surfacePatternShadeSourceWgsl,
// ONE emission shared by every core (the shade entry is shared text).
${surfacePatternShadeSourceWgsl()}`
    : "";
  // The hit slot's two material lanes, hoisted ahead of the color-source
  // branch: the stride-3 slot index the base read used to spell inline,
  // now needed by three reads. The FORWARD cores' hit-info leaves
  // firstChoice at its constructed 0, so slot 0 — the host-selected first
  // positive-weight transform — is their wire (option doc); under balloon,
  // firstChoice comes from
  // the descent at the INVERTED point, so a shell hit inherits its
  // source map's finish for free.
  const shadeSlotCount = condensationShapes
    ? "params.condShadeCount"
    : "params.mapCount";
  const finishLanesFetch = material
    ? `
  // The hit slot's shared material lanes (surfaceMaterialLanes' a/b order).
  let fSlot = clamp(hi.firstChoice, 0, i32(${shadeSlotCount}) - 1);
  let fa = shadeMaps[fSlot * 3 + 1];
  let fb = shadeMaps[fSlot * 3 + 2];`
    : "";
  const shadeBaseRead = material
    ? `base = shadeMaps[fSlot * 3].rgb;`
    : `base = shadeMaps[clamp(hi.firstChoice, 0, i32(${shadeSlotCount}) - 1)].rgb;`;
  // The lighting composition: under finish, the emitted finishShade over
  // the hit slot's lanes (fa/fb fetched above; base already carries
  // shadeBalloonTint's albedo-side mix, so the echo tint's ordering is
  // unchanged); otherwise the fixed Blinn-Phong lines, byte for byte.
  // The fog lines after it are shared — they read col/t/tEnter/bg only.
  const shadeLighting = finish
    ? `  // Parametric finish lighting — surface-finish.ts's finishShade.
  var col = finishShade(base, ${groundPlane ? "pos, " : ""}n, rd, shadow, ao, bg, fa, fb${groundPlane && floorPattern ? ", params.pixelEps" : ""});`
    : `  let diffuse = max(dot(n, shade.lightDir), 0.0);
  let halfVec = normalize(shade.lightDir - rd);
  let specular = pow(max(dot(n, halfVec), 0.0), 32.0) * 0.4;
  // Environment tint: the whole light, toward the backdrop
  // sampled along the shading normal, hue-normalized so strength moves
  // color and never brightness; strength 0 is vec3f(1.0), the bit-exact
  // identity (surface-material.ts's envTint, inlined here rather than
  // as a helper). SPECULAR STAYS UNTINTED — the highlight is what keeps
  // a strongly-tinted render from reading monochrome.
  let envE = mix(shade.bgBottom, shade.bgTop, n.y * 0.5 + 0.5);
  let envTint =
    mix(vec3f(1.0), envE / max(max(envE.r, max(envE.g, envE.b)), 1.0e-4), shade.envStrength);
  let lit = (shade.ambient * ao + (1.0 - shade.ambient) * diffuse * shadow) * envTint;
  // Light in linear space: decode the sRGB base, apply the
  // light/specular product there, re-encode for the canvas.
  let linBase = pow(base, vec3f(2.2));
  var col = pow(linBase * lit + vec3f(specular * shadow), vec3f(1.0 / 2.2));`;
  return {
    shadeHeightU,
    shadeRadiusU,
    shadeBalloonPalette,
    shadeBalloonTint,
    shadePattern,
    marchMissStatus,
    statusStore,
    marchGate,
    shadeGate,
    shadowDe,
    finishFnText,
    patternFnText,
    shadeSlotCount,
    finishLanesFetch,
    shadeBaseRead,
    shadeLighting,
  };
}
