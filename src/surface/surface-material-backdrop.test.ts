import {
  type SurfaceDE,
  CLASSIC_SURFACE_FOLD_RADII,
} from "../bounds/surface-de-state";
import {
  type SurfaceBalloonSpec,
  setSurfaceBalloon,
  packSurfaceBalloonTint,
  packSurfaceBalloonPalette,
  type SurfaceGroundPlaneSpec,
  setSurfaceGroundPlane,
} from "./surface-material-scene";
import { balloonBall, buildBalloon } from "../bounds/balloon-ball";
import { BALLOON_RHO_MARGIN, BALLOON_FAR_CAP_RHO } from "../shape/balloon";
import {
  surfaceFragmentFor,
  surfaceFragmentResolvedFor,
} from "./surface-material-assembler";
import { countOccurrences, de3, map3, black } from "./surface-material.fixture";
import { buildSurfaceDE } from "../distance/surface-de-build";
import { defaultTransforms } from "../examples/presets-flakes";
import { createSurfaceMaterial } from "./surface-material";
import { setSurfaceSystem } from "./surface-material-ifs-system";
import type { Vec3 } from "../shape/vec";
import type * as THREE from "three";
import { DataTexture, Data3DTexture } from "three";
import {
  pentagridFloorAlbedoSource,
  PENTAGRID_FLOOR_GLSL,
  resolveFloorPentagrid,
  packFloorPentagridUniforms,
  pentagridDerived,
} from "../look/pentagrid-floor";
import {
  setSurfaceGrid,
  setSurfaceGridEnabled,
} from "./surface-material-textures";

describe("SURFACE_BALLOON variant", () => {
  /** The spec scene.ts builds — bounds/balloon-ball.ts's buildBalloon
   * convention (margined rho, world-unit R) plus the oracle's far cap. */
  function specFor(de: SurfaceDE, rMult: number): SurfaceBalloonSpec {
    const ball = balloonBall(de);
    return {
      center: ball.center,
      rho: ball.radius * BALLOON_RHO_MARGIN,
      R: rMult * ball.radius,
      far: BALLOON_FAR_CAP_RHO * ball.radius,
    };
  }

  it("strips every balloon token from every variant while the flag is off — the byte-identity mechanism", () => {
    // With balloon 0 the resolved source must be byte-identical to the
    // pre-balloon build: every added line lives in a resolver-owned
    // SURFACE_BALLOON arm, so no "Balloon"/"uBalloon" token may survive
    // (the shipped shader's own lowercase "balloon ghost" commentary
    // predates the feature and stays).
    for (const [escape, lens] of [
      [0, 0],
      [0, 1],
      [1, 0],
    ] as const) {
      const resolved = surfaceFragmentFor(escape, lens, 0);
      expect(resolved).not.toContain("Balloon");
      expect(resolved).not.toContain("uBalloon");
    }
  });

  it("compiles the wrapper over every variant with the flag on, leaving no unresolved variant conditionals", () => {
    for (const [escape, lens] of [
      [0, 0],
      [0, 1],
      [1, 0],
    ] as const) {
      const resolved = surfaceFragmentFor(escape, lens, 1);
      // The wrapper and its rename are in.
      expect(resolved).toContain("#define surfaceDE surfaceDEFractal");
      expect(resolved).toContain("vec3 balloonInvert(vec3 p, out float scale)");
      expect(resolved).toContain("surfaceDEBalloonHitInfo");
      // All three JS-resolved names are gone; only the driver-side
      // SURFACE_FOLDS conditionals may remain.
      expect(resolved).not.toContain("#if SURFACE_BALLOON");
      expect(resolved).not.toContain("#if SURFACE_ESCAPE");
      expect(resolved).not.toContain("#if SURFACE_FOLD_LENS");
    }
    // The affine/folds split stays a driver-side conditional under the
    // balloon, exactly as without it.
    expect(surfaceFragmentFor(0, 0, 1)).toContain("#if SURFACE_FOLDS");
  });

  it("balances the rename chain per variant: one #undef plain/escape, three under the lens", () => {
    // Under balloon+lens the surfaceDEFractal rename is #undef'd before
    // the core rename (a bare re-#define would be a redefinition error),
    // re-established at the lens wrapper head, and #undef'd once more
    // where the balloon wrapper takes the public name.
    expect(
      countOccurrences(surfaceFragmentFor(0, 0, 1), "#undef surfaceDE\n"),
    ).toBe(1);
    expect(
      countOccurrences(surfaceFragmentFor(1, 0, 1), "#undef surfaceDE\n"),
    ).toBe(1);
    expect(
      countOccurrences(surfaceFragmentFor(0, 1, 1), "#undef surfaceDE\n"),
    ).toBe(3);
    // Without the balloon the lens keeps its single shipped #undef.
    expect(
      countOccurrences(surfaceFragmentFor(0, 1, 0), "#undef surfaceDE\n"),
    ).toBe(1);
    // The core rename survives the balloon exactly once.
    expect(
      countOccurrences(
        surfaceFragmentFor(0, 1, 1),
        "#define surfaceDE surfaceDECore",
      ),
    ).toBe(1);
  });

  it("packs uniforms matching buildBalloon's numbers for a real DE, margined rho and far cap included", () => {
    const de = buildSurfaceDE(defaultTransforms(), null, {
      order: 1,
      plane: "xz",
    });
    const ball = balloonBall(de);
    const oracle = buildBalloon(de, 1.6);
    const spec = specFor(de, 1.6);
    // The spec-building convention IS the oracle's: same center, same
    // margined divisor, same world-unit R.
    expect(spec.center).toEqual(oracle.center);
    expect(spec.rho).toBe(oracle.rho);
    expect(spec.R).toBe(oracle.R);
    expect(spec.far).toBe(BALLOON_FAR_CAP_RHO * ball.radius);

    const material = createSurfaceMaterial();
    setSurfaceSystem(
      material,
      de,
      de.maps.map((): Vec3 => [0, 0, 0]),
    );
    setSurfaceBalloon(material, spec);
    expect(material.defines.SURFACE_BALLOON).toBe(1);
    expect(material.fragmentShader).toContain("balloonInvert");
    const u = material.uniforms;
    const center = u.uBalloonCenter.value as THREE.Vector3;
    expect([center.x, center.y, center.z]).toEqual([...oracle.center]);
    expect(u.uBalloonRho.value).toBe(oracle.rho);
    expect(u.uBalloonR.value).toBe(oracle.R);
    expect(u.uBalloonFar.value).toBe(BALLOON_FAR_CAP_RHO * ball.radius);
  });

  it("rewrites uniforms without touching the shader on an R-only change", () => {
    const de = buildSurfaceDE(defaultTransforms(), null, {
      order: 1,
      plane: "xz",
    });
    const material = createSurfaceMaterial();
    setSurfaceSystem(
      material,
      de,
      de.maps.map((): Vec3 => [0, 0, 0]),
    );
    const spec = specFor(de, 1.6);
    setSurfaceBalloon(material, spec);
    const shader = material.fragmentShader;

    setSurfaceBalloon(material, { ...spec, R: spec.R * 0.5 });

    // Same string identity — the radius slider's per-drag-tick guarantee.
    expect(material.fragmentShader).toBe(shader);
    expect(material.uniforms.uBalloonR.value).toBe(spec.R * 0.5);
    expect(material.defines.SURFACE_BALLOON).toBe(1);
  });

  it("survives a system swap: the define-comparison blocks preserve the current balloon flag", () => {
    const de = buildSurfaceDE(defaultTransforms(), null, {
      order: 1,
      plane: "xz",
    });
    const material = createSurfaceMaterial();
    setSurfaceSystem(
      material,
      de,
      de.maps.map((): Vec3 => [0, 0, 0]),
    );
    setSurfaceBalloon(material, specFor(de, 1.6));

    // A lens system forces a variant rebuild — the balloon must ride it.
    const withLens = de3([map3()]);
    withLens.foldFinal = {
      invM: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      invT: [0, 0, 0],
      sigmaMin: 1,
      foldKind: 1,
      invW: 1,
      absW: 1,
      postInvM: null,
      postInvT: null,
      postSigmaMin: 1,
      foldRadii: CLASSIC_SURFACE_FOLD_RADII,
    };
    setSurfaceSystem(material, withLens, [black]);
    expect(material.defines.SURFACE_BALLOON).toBe(1);
    expect(material.fragmentShader).toContain("balloonInvert");
    expect(material.fragmentShader).toContain("surfaceDECore");

    // And null clears it back to the byte-identical pre-balloon source.
    setSurfaceBalloon(material, null);
    expect(material.defines.SURFACE_BALLOON).toBe(0);
    expect(material.fragmentShader).not.toContain("uBalloon");
  });

  it("packs the echo tint's uniforms and the shell-gated base-albedo mix into every variant the balloon composes with", () => {
    for (const [escape, lens] of [
      [0, 0],
      [0, 1],
      [1, 0],
    ] as const) {
      const resolved = surfaceFragmentFor(escape, lens, 1);
      expect(resolved).toContain("uniform vec3 uBalloonTint;");
      expect(resolved).toContain("uniform float uBalloonTintStrength;");
      // Gated on shell, and on the BASE ALBEDO — before the linear-light
      // lit/specular product a few lines below reads it.
      expect(resolved).toContain(
        "base = mix(base, uBalloonTint, uBalloonTintStrength * shell);",
      );
    }
  });

  it("gates an independent shell-only palette lookup on explicit non-inherit, using the exact renderer-neutral source coordinate before tint", () => {
    for (const [escape, lens] of [
      [0, 0],
      [0, 1],
      [1, 0],
    ] as const) {
      const resolved = surfaceFragmentResolvedFor(escape, lens, 1);
      const guard = "if (uBalloonPaletteEnabled > 0.5 && shell > 0.5) {";
      const radial = `float balloonU = clamp(
        length(cpos - uBalloonCenter) / uBalloonRho,
        0.0,
        1.0
      );`;
      const bucket =
        "float balloonIndex = min(floor(balloonU * 256.0), 255.0);";
      const lookup = `base = texture(
        uBalloonColorLUT,
        vec2((balloonIndex + 0.5) / 256.0, 0.5)
      ).rgb;`;
      const tint =
        "base = mix(base, uBalloonTint, uBalloonTintStrength * shell);";

      expect(resolved).toContain("uniform sampler2D uBalloonColorLUT;");
      expect(resolved).toContain("uniform float uBalloonPaletteEnabled;");
      expect(resolved).toContain(guard);
      expect(resolved).toContain(radial);
      expect(resolved).toContain(bucket);
      expect(resolved).toContain(lookup);
      expect(resolved.indexOf(lookup)).toBeLessThan(resolved.indexOf(tint));
      // Exactly one palette read, and it lives inside the shell + enabled
      // guard. The ordinary source path above remains the inherit branch.
      expect(countOccurrences(resolved, "uBalloonColorLUT,")).toBe(1);
      expect(resolved.indexOf(guard)).toBeLessThan(resolved.indexOf(lookup));
    }
  });

  it("pays nothing for the echo tint while the balloon is off", () => {
    // uBalloonTint/uBalloonTintStrength both carry the uBalloon prefix the
    // byte-identity test above already nets, but pinning the tint's own
    // tokens independently means a future narrowing of that wider check
    // cannot silently stop covering this one.
    for (const [escape, lens] of [
      [0, 0],
      [0, 1],
      [1, 0],
    ] as const) {
      const resolved = surfaceFragmentFor(escape, lens, 0);
      expect(resolved).not.toContain("uBalloonTint");
      expect(resolved).not.toContain("uBalloonTintStrength");
      expect(resolved).not.toContain("uBalloonColorLUT");
      expect(resolved).not.toContain("uBalloonPaletteEnabled");
      expect(resolved).not.toContain("balloonIndex");
      expect(resolved).not.toContain("* shell");
    }
  });

  it("surfaceDEBalloonHitInfo reports shell 1.0 on the inverted term and 0.0 on the fractal term/tie, right after colorPos", () => {
    // Palette support moved escape+balloon over the emission strip
    // threshold. Read the resolver-owned source directly so this exact
    // semantic pin keeps its indentation independent of emission policy.
    const resolved = surfaceFragmentResolvedFor(1, 0, 1);
    expect(resolved).toContain(
      "    vec3 p,\n    out vec3 colorPos,\n    out float shell,\n    out int firstChoice,",
    );
    expect(resolved).toContain(
      "    if (dS < dF) {\n      colorPos = q;\n      shell = 1.0;\n      return scale * surfaceDEFractal(q, firstChoice, trap, rings, sheets);\n    }\n    colorPos = p;\n    shell = 0.0;\n    return surfaceDEFractal(p, firstChoice, trap, rings, sheets);",
    );
  });

  it("packSurfaceBalloonTint writes the tint's three components and the strength onto a material's uniforms", () => {
    const material = createSurfaceMaterial();
    packSurfaceBalloonTint(material, [0.2, 0.4, 0.6], 0.75);
    const tint = material.uniforms.uBalloonTint.value as THREE.Vector3;
    expect([tint.x, tint.y, tint.z]).toEqual([0.2, 0.4, 0.6]);
    expect(material.uniforms.uBalloonTintStrength.value).toBe(0.75);
  });

  it("packSurfaceBalloonTint never touches the shader — a value-only path like the radius slider's", () => {
    const material = createSurfaceMaterial();
    setSurfaceBalloon(material, specFor(de3([map3()]), 1.6));
    const shader = material.fragmentShader;
    const version = material.version;

    packSurfaceBalloonTint(material, [1, 0, 0], 0.5);

    expect(material.fragmentShader).toBe(shader);
    expect(material.version).toBe(version);
  });

  it("packSurfaceBalloonPalette treats null as explicit inherit and swaps only palette uniforms", () => {
    const material = createSurfaceMaterial();
    const primary = material.uniforms.uColorLUT.value;
    const inherited = material.uniforms.uBalloonColorLUT.value;
    const texture = new DataTexture(new Uint8Array(4), 1, 1);
    const shader = material.fragmentShader;
    const version = material.version;

    packSurfaceBalloonPalette(material, texture);
    expect(material.uniforms.uBalloonColorLUT.value).toBe(texture);
    expect(material.uniforms.uBalloonPaletteEnabled.value).toBe(1);
    expect(material.uniforms.uColorLUT.value).toBe(primary);

    packSurfaceBalloonPalette(material, null);
    expect(material.uniforms.uBalloonPaletteEnabled.value).toBe(0);
    // Inherit disables the lookup rather than replacing the valid sampler.
    expect(material.uniforms.uBalloonColorLUT.value).toBe(texture);
    expect(material.uniforms.uBalloonColorLUT.value).not.toBe(inherited);
    expect(material.fragmentShader).toBe(shader);
    expect(material.version).toBe(version);
  });
});

describe("SURFACE_GROUND_PLANE variant", () => {
  it("strips every ground-plane token from every variant while the flag is off — the byte-identity mechanism", () => {
    for (const [escape, lens, balloon] of [
      [0, 0, 0],
      [0, 1, 0],
      [1, 0, 0],
      [0, 0, 1],
      [0, 1, 1],
      [1, 0, 1],
    ] as const) {
      const withPlaneOff = surfaceFragmentFor(escape, lens, balloon, 0);
      expect(withPlaneOff).not.toContain("uGround");
      expect(withPlaneOff).not.toContain("shadeGroundPlane");
      expect(withPlaneOff).not.toContain("SURFACE_GROUND_PLANE");
      // The pentagrid floor is plane-arm text: its body, uniform and
      // dispatch branch resolve away with the plane.
      expect(withPlaneOff).not.toContain("uPentagridData");
      expect(withPlaneOff).not.toContain("floorPentagridAlbedo");
      // The plane arg omitted must resolve to the same explicit-0 source.
      expect(surfaceFragmentFor(escape, lens, balloon)).toBe(withPlaneOff);
    }
  });

  it("splices the pentagrid floor beside the checker under the same define — one body, one uniform, one dispatch", () => {
    const resolved = surfaceFragmentFor(0, 0, 0, 1);
    // The checker text stays inline, untouched; the pentagrid branch sits
    // BESIDE it, dispatching on the same uGroundPattern uniform.
    expect(resolved).toContain("if (uGroundPattern == 1) {");
    expect(resolved).toContain("floorAlbedo *= mix(0.035, 1.0, checker);");
    expect(resolved).toContain("} else if (uGroundPattern == 2) {");
    expect(resolved).toContain(
      "floorAlbedo = floorPentagridAlbedo(rel, uAcceptPixelEps * tp);",
    );
    // The 32-float wire declared exactly once.
    expect(
      countOccurrences(resolved, "uniform float uPentagridData[32];"),
    ).toBe(1);
    // The body's ONE definition — the finish room body may call it, never
    // re-define it.
    expect(
      countOccurrences(
        resolved,
        "vec3 floorPentagridAlbedo(vec2 rel, float px) {",
      ),
    ).toBe(1);
    // The emitted body is the module's own GLSL dialect emission, verbatim
    // in the RESOLVED source (the emitted program is comment-stripped —
    // the plane arm's size rule).
    expect(surfaceFragmentResolvedFor(0, 0, 0, 1)).toContain(
      pentagridFloorAlbedoSource(PENTAGRID_FLOOR_GLSL),
    );
  });

  it("composes the pentagrid reflection with the finish arm — the room body reads the same uniforms", () => {
    const resolved = surfaceFragmentResolvedFor(0, 0, 0, 1, 0, 1);
    // The room body's branch: the reflected floor samples the pentagrid
    // through the acceptance-epsilon parameter, only at pattern >= 1.5.
    expect(resolved).toContain(
      "floorBase = floorPentagridAlbedo(floorP.xz - uGroundBallC.xz, acceptEps * floorT);",
    );
    // Plane-off finish-on stays free of the branch: it resolves away with
    // the plane guard it sits inside.
    const noPlane = surfaceFragmentResolvedFor(0, 0, 0, 0, 0, 1);
    expect(noPlane).not.toContain("floorPentagridAlbedo");
  });

  it("compiles the floor arm with the flag on — comment-stripped whole-source, and far under the fold source's Mesa-cliff budget", () => {
    const resolved = surfaceFragmentFor(0, 0, 0, 1);
    expect(resolved).toContain("vec3 shadeGroundPlane(");
    expect(resolved).toContain("uniform float uGroundY;");
    // The driver-side SURFACE_FOLDS conditional survives the strip.
    expect(resolved).toContain("#if SURFACE_FOLDS");
    // Plane programs are comment-stripped whole-source — raw size is what
    // Mesa prices — so no comment marker of either style survives.
    expect(resolved).not.toContain("//");
    expect(resolved).not.toContain("/*");
    // The per-map POST-AFFINE stage added ~250 resolved bytes (one
    // un-post line per descent site + the two uniforms) — still half
    // the ~80KB Mesa cliff the margin guards.
    expect(resolved.length).toBeLessThan(41 * 1024);
  });

  it("composes under the lens and escape variants, both staying far under the Mesa-cliff budget", () => {
    const lensed = surfaceFragmentFor(0, 1, 0, 1);
    expect(lensed).toContain("surfaceDECore");
    expect(lensed).toContain("shadeGroundPlane");
    expect(lensed.length).toBeLessThan(40 * 1024);

    const escaped = surfaceFragmentFor(1, 0, 0, 1);
    expect(escaped).toContain("shadeGroundPlane");
  });

  it("refuses to compile into the balloon variant — no horizon inside the shell", () => {
    expect(() => surfaceFragmentFor(0, 0, 1, 1)).toThrow(RangeError);
  });

  it("setSurfaceGroundPlane packs the spec into uniforms and flips the define; null resets both to the inert byte-identical off state", () => {
    const material = createSurfaceMaterial();
    const block = resolveFloorPentagrid({ colorRule: "pair", grout: 2 });
    const spec: SurfaceGroundPlaneSpec = {
      y: -1.2,
      fadeStart: 4,
      fadeEnd: 10,
      ballCenter: [0, 0, 0],
      ballRadius: 1,
      albedo: [0.62, 0.62, 0.62],
      pattern: 2,
      tileScale: 0.64,
      emission: 1.4,
      pentagrid: block,
    };
    setSurfaceGroundPlane(material, spec);
    expect(material.defines.SURFACE_GROUND_PLANE).toBe(1);
    const u = material.uniforms;
    expect(u.uGroundY.value).toBe(-1.2);
    expect(u.uGroundFadeStart.value).toBe(4);
    expect(u.uGroundFadeEnd.value).toBe(10);
    expect(u.uGroundBallR.value).toBe(1);
    const ballC = u.uGroundBallC.value as THREE.Vector3;
    expect([ballC.x, ballC.y, ballC.z]).toEqual([0, 0, 0]);
    const albedo = u.uGroundAlbedo.value as THREE.Vector3;
    expect([albedo.x, albedo.y, albedo.z]).toEqual([0.62, 0.62, 0.62]);
    expect(u.uGroundPattern.value).toBe(2);
    expect(u.uGroundTileScale.value).toBe(0.64);
    expect(u.uGroundEmission.value).toBe(1.4);
    // The pentagrid wire lands f32-packed from the resolved block at this
    // ball's scale, and the uniform's backing array is mutated IN PLACE
    // (Three binds uniform values by object identity).
    const data = u.uPentagridData.value as Float32Array;
    expect(data).toHaveLength(32);
    expect(Array.from(data)).toEqual(
      Array.from(
        packFloorPentagridUniforms(pentagridDerived(block, 1, 0.64), block),
      ),
    );
    expect(material.fragmentShader).toContain("shadeGroundPlane");
    // A pattern-1 spec zeroes the wire — the branch never reads it.
    setSurfaceGroundPlane(material, { ...spec, pattern: 1 });
    expect(u.uGroundPattern.value).toBe(1);
    expect(Array.from(u.uPentagridData.value as Float32Array)).toEqual(
      Array.from(new Float32Array(32)),
    );

    setSurfaceGroundPlane(material, null);
    expect(material.defines.SURFACE_GROUND_PLANE).toBe(0);
    expect(u.uGroundY.value).toBe(0);
    expect(u.uGroundFadeStart.value).toBe(0);
    expect(u.uGroundFadeEnd.value).toBe(0);
    expect(u.uGroundBallR.value).toBe(1);
    expect([ballC.x, ballC.y, ballC.z]).toEqual([0, 0, 0]);
    expect([albedo.x, albedo.y, albedo.z]).toEqual([1, 1, 1]);
    expect(u.uGroundPattern.value).toBe(0);
    expect(u.uGroundTileScale.value).toBe(0.64);
    expect(u.uGroundEmission.value).toBe(0);
    expect(material.fragmentShader).not.toContain("uGround");
  });

  it("survives a system swap into the lens variant: the define-comparison block preserves the current ground-plane flag", () => {
    const material = createSurfaceMaterial();
    setSurfaceGroundPlane(material, {
      y: -1.2,
      fadeStart: 4,
      fadeEnd: 10,
      ballCenter: [0, 0, 0],
      ballRadius: 1,
      albedo: [0.62, 0.62, 0.62],
    });
    expect(material.defines.SURFACE_GROUND_PLANE).toBe(1);

    const withLens = de3([map3()]);
    withLens.foldFinal = {
      invM: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      invT: [0, 0, 0],
      sigmaMin: 1,
      foldKind: 1,
      invW: 1,
      absW: 1,
      postInvM: null,
      postInvT: null,
      postSigmaMin: 1,
      foldRadii: CLASSIC_SURFACE_FOLD_RADII,
    };
    setSurfaceSystem(material, withLens, [black]);
    expect(material.defines.SURFACE_GROUND_PLANE).toBe(1);
    expect(material.fragmentShader).toContain("surfaceDECore");
    expect(material.fragmentShader).toContain("shadeGroundPlane");
  });

  it("yields seniority to the balloon: enabling the balloon drops the ground plane, and re-enabling the plane over the balloon throws", () => {
    const material = createSurfaceMaterial();
    const spec: SurfaceGroundPlaneSpec = {
      y: -1.2,
      fadeStart: 4,
      fadeEnd: 10,
      ballCenter: [0, 0, 0],
      ballRadius: 1,
      albedo: [0.62, 0.62, 0.62],
    };
    setSurfaceGroundPlane(material, spec);
    expect(material.defines.SURFACE_GROUND_PLANE).toBe(1);

    // The spec-building convention IS the SURFACE_BALLOON describe's
    // specFor helper, inlined: buildBalloon's margined rho, world-unit R.
    const de = de3([map3()]);
    const ball = balloonBall(de);
    const balloonSpec: SurfaceBalloonSpec = {
      center: ball.center,
      rho: ball.radius * BALLOON_RHO_MARGIN,
      R: 1.6 * ball.radius,
      far: BALLOON_FAR_CAP_RHO * ball.radius,
    };
    setSurfaceBalloon(material, balloonSpec);
    expect(material.defines.SURFACE_GROUND_PLANE).toBe(0);
    expect(material.fragmentShader).toContain("uBalloon");
    expect(material.fragmentShader).not.toContain("shadeGroundPlane");

    // The balloon is senior: the plane cannot compile back in over it.
    expect(() => setSurfaceGroundPlane(material, spec)).toThrow(RangeError);
  });
});

describe("the balloon's empty-space-grid gate", () => {
  it("keeps the out-of-box refusal inside the balloon arm, so every other variant's source is untouched", () => {
    // The guard exists because a balloon ray marches from the camera to
    // the far cap and leaves the grid cube, where an edge-clamped read
    // returns a border cell's fractal-only floor. Non-balloon marches are
    // confined to the traced sphere inside the cube and never meet it —
    // so the text lives in a resolver-owned SURFACE_BALLOON arm and the
    // shipped fold/affine/escape programs are byte-identical to their
    // pre-gate selves.
    for (const [escape, lens] of [
      [0, 0],
      [0, 1],
      [1, 0],
    ] as const) {
      expect(surfaceFragmentFor(escape, lens, 0)).not.toContain("gridUv");
    }
    expect(surfaceFragmentFor(0, 0, 1)).toContain("gridUv");
  });

  it("refuses the skip outside the cube rather than clamping to a border cell's floor", () => {
    // The texture coordinate is p * uGridInvSpan + 0.5, so [0,1]^3 IS the
    // cube: outside it the loop breaks and the sample pays the analytic
    // union DE instead of stepping by a floor that bounds only the
    // fractal.
    const balloon = surfaceFragmentFor(0, 0, 1);
    expect(balloon).toContain("any(lessThan(gridUv, vec3(0.0)))");
    expect(balloon).toContain("any(greaterThan(gridUv, vec3(1.0)))");
    // Still one grid fetch per skip iteration, gated ahead of it.
    expect(countOccurrences(balloon, "texture(uGridTex")).toBe(1);
  });

  it("setSurfaceGridEnabled flips the march's reads without disturbing the installed grid", () => {
    // The radius slider's path: the predicate is re-answered per frame
    // while the cube, its floors and its span stay exactly as built.
    const material = createSurfaceMaterial();
    const texture = new Data3DTexture(new Float32Array(8), 2, 2, 2);
    setSurfaceGrid(material, texture, 4);
    expect(material.uniforms.uGridEnabled.value).toBe(1);

    setSurfaceGridEnabled(material, false);
    expect(material.uniforms.uGridEnabled.value).toBe(0);
    expect(material.uniforms.uGridTex.value).toBe(texture);
    expect(material.uniforms.uGridInvSpan.value).toBe(1 / 8);

    setSurfaceGridEnabled(material, true);
    expect(material.uniforms.uGridEnabled.value).toBe(1);
    expect(material.uniforms.uGridTex.value).toBe(texture);
    expect(material.uniforms.uGridInvSpan.value).toBe(1 / 8);
  });
});
