import { sceneWithSurface } from "./scene-surface.fixture";
import * as THREE from "three";
import type { FractalScene } from "./scene";
import { BALLOON_ECHO_VERTEX } from "./scene";
import { BALLOON_RHO_MARGIN } from "../fractal/balloon-de";
import { projectedOrigin4 } from "../fractal/project4";
import type { SurfaceBall } from "../fractal/surface-de";
import type { Vec3, Vec4 } from "../fractal/types";
import { createVoxelMaterial, emptyVoxelTexture } from "./voxel-material";

type TestUniform = { value: unknown };

function sceneWithoutRenderer(
  enabled: boolean,
  usePalette = 0,
): {
  scene: FractalScene;
  uniforms: Record<string, TestUniform>;
  voxelUniforms: Record<string, TestUniform>;
  setAttribute: ReturnType<typeof vi.fn>;
} {
  const scene = sceneWithSurface();
  const uniforms: Record<string, TestUniform> = {
    uEchoUsePalette: { value: usePalette },
    uEchoPalette: { value: null },
  };
  const setAttribute = vi.fn();
  Reflect.set(scene, "balloonEchoMaterial", { uniforms });
  Reflect.set(scene, "balloonEchoPaletteTexture", null);
  Reflect.set(scene, "balloonPaletteEnabled", usePalette > 0);
  Reflect.set(scene, "balloonPaletteLUTVersion", 0);
  Reflect.set(scene, "balloonEchoEnabled", enabled);
  Reflect.set(scene["surface"], "surfaceBalloonOn", false);
  Reflect.set(scene, "renderNeeded", false);
  Reflect.set(scene, "pointGeometry", { setAttribute });
  const surfaceUniforms = {
    uBalloonColorLUT: { value: null },
    uBalloonPaletteEnabled: { value: 0 },
  };
  Reflect.set(scene["surface"], "surfaceMaterial", {
    uniforms: surfaceUniforms,
  });
  Reflect.set(scene["surface"], "surfaceMaterial4", {
    uniforms: {
      uBalloonColorLUT: { value: null },
      uBalloonPaletteEnabled: { value: 0 },
    },
  });
  const voxelUniforms = {
    uBalloonColorLUT: { value: null },
    uBalloonPaletteEnabled: { value: usePalette },
  };
  Reflect.set(scene, "voxelMaterial", { uniforms: voxelUniforms });
  return { scene, uniforms, voxelUniforms, setAttribute };
}

function ramp(): Float32Array {
  const lut = new Float32Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    lut[i * 3] = i / 255;
    lut[i * 3 + 1] = 0.5;
    lut[i * 3 + 2] = 1 - i / 255;
  }
  return lut;
}

describe("shared scene balloon palette upload", () => {
  it("uses null as explicit inherit without allocating or touching primary colors", () => {
    const { scene, uniforms, voxelUniforms, setAttribute } =
      sceneWithoutRenderer(true, 1);

    scene.setBalloonPalette(null);

    expect(uniforms.uEchoUsePalette.value).toBe(0);
    expect(voxelUniforms.uBalloonPaletteEnabled.value).toBe(0);
    expect(uniforms.uEchoPalette.value).toBeNull();
    expect(Reflect.get(scene, "balloonEchoPaletteTexture")).toBeNull();
    expect(setAttribute).not.toHaveBeenCalled();
    expect(Reflect.get(scene, "renderNeeded")).toBe(true);
  });

  it("uploads a balloon-only 256-entry texture and leaves primary geometry untouched", () => {
    const { scene, uniforms, voxelUniforms, setAttribute } =
      sceneWithoutRenderer(true);
    const lut = ramp();

    scene.setBalloonPalette(lut);

    expect(uniforms.uEchoUsePalette.value).toBe(1);
    const texture = uniforms.uEchoPalette.value as THREE.DataTexture;
    expect(texture).toBeInstanceOf(THREE.DataTexture);
    expect(texture.minFilter).toBe(THREE.NearestFilter);
    expect(texture.magFilter).toBe(THREE.NearestFilter);
    expect(voxelUniforms.uBalloonColorLUT.value).toBe(texture);
    expect(voxelUniforms.uBalloonPaletteEnabled.value).toBe(1);
    const bytes = texture.image.data as Uint8Array;
    expect(Array.from(bytes.slice(0, 4))).toEqual([0, 128, 255, 255]);
    expect(Array.from(bytes.slice(-4))).toEqual([255, 128, 0, 255]);
    expect(setAttribute).not.toHaveBeenCalled();
    expect(Reflect.get(scene, "renderNeeded")).toBe(true);
  });

  it("does not dirty a frame while the echo draw is disabled", () => {
    const { scene } = sceneWithoutRenderer(false);

    scene.setBalloonPalette(ramp());

    expect(Reflect.get(scene, "renderNeeded")).toBe(false);
  });

  it("rejects malformed LUT lengths before allocating", () => {
    const { scene, uniforms } = sceneWithoutRenderer(true);

    expect(() => scene.setBalloonPalette(new Float32Array(3))).toThrow(
      /768 channels/,
    );
    expect(uniforms.uEchoPalette.value).toBeNull();
  });
});

describe("Points balloon palette shader", () => {
  it("keeps inherit on the old sourceColor path and recolors only the echo-local source", () => {
    expect(BALLOON_ECHO_VERTEX).toContain("vec3 sourceColor = color;");
    expect(BALLOON_ECHO_VERTEX).toContain("if (uEchoUsePalette > 0.5) {");
    expect(BALLOON_ECHO_VERTEX).toContain(
      "sourceColor = texture2D(uEchoPalette, vec2(paletteU, 0.5)).rgb;",
    );
    expect(BALLOON_ECHO_VERTEX).toContain(
      "vColor = mix(sourceColor, uEchoTint, uEchoTintStrength) *",
    );
    expect(BALLOON_ECHO_VERTEX).not.toContain("attribute vec3 balloonColor");
  });

  it("uses the shared pre-inversion source/rho coordinate in 3D and after 4D projection", () => {
    const project = BALLOON_ECHO_VERTEX.indexOf(
      "projectPoint4(source, sourceColor, slice);",
    );
    const branchEnd = BALLOON_ECHO_VERTEX.indexOf(
      "vec3 d = source - uEchoCenter;",
    );
    const coordinate = BALLOON_ECHO_VERTEX.indexOf(
      "clamp(length(d) / uEchoRho, 0.0, 1.0)",
    );
    const invert = BALLOON_ECHO_VERTEX.indexOf(
      "vec3 inv = uEchoCenter + (uEchoR * uEchoR / r2) * d;",
    );

    expect(project).toBeGreaterThan(-1);
    expect(branchEnd).toBeGreaterThan(project);
    expect(coordinate).toBeGreaterThan(branchEnd);
    expect(invert).toBeGreaterThan(coordinate);
    expect(BALLOON_ECHO_VERTEX.match(/texture2D\(uEchoPalette/g)).toHaveLength(
      1,
    );
  });

  it("looks up the palette before tint and applies dim/fade/magnification afterward", () => {
    const lookup = BALLOON_ECHO_VERTEX.indexOf(
      "sourceColor = texture2D(uEchoPalette",
    );
    const tint = BALLOON_ECHO_VERTEX.indexOf(
      "mix(sourceColor, uEchoTint, uEchoTintStrength)",
    );
    const intensity = BALLOON_ECHO_VERTEX.indexOf(
      "sourceIntensity * uEchoDim / max(mag, 1.0)",
    );
    const fade = BALLOON_ECHO_VERTEX.indexOf("* fade;", intensity);

    expect(lookup).toBeGreaterThan(-1);
    expect(tint).toBeGreaterThan(lookup);
    expect(intensity).toBeGreaterThan(tint);
    expect(fade).toBeGreaterThan(intensity);
  });
});

describe("the one Balloon sphere over landed geometry", () => {
  const BALL: SurfaceBall = { center: [0.5, 0, -0.25], radius: 2 };
  const POSITIONS = new Float32Array([0.5, 0.3, 0.1, -0.2, 0.7, -0.1]);
  const XW_QUARTER_TURN = [0, 0, 0, -1, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0];
  const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

  function uploadScene(enabled = true) {
    const scene = sceneWithSurface();
    const uniforms = {
      uEchoCenter: { value: new THREE.Vector3() },
      uEchoR: { value: 0 },
      uEchoRho: { value: 0 },
      uEchoFloor2: { value: 0 },
      uEchoFadeEnd: { value: 0 },
      uEchoFadeStart: { value: 0 },
    };
    const echo = { visible: false };
    const texture = emptyVoxelTexture();
    const voxel = createVoxelMaterial(texture);
    Reflect.set(scene, "balloonEchoMaterial", { uniforms });
    Reflect.set(scene, "balloonEchoPoints", echo);
    Reflect.set(scene, "balloonEchoEnabled", enabled);
    Reflect.set(scene, "balloonEchoRadius", 0.7);
    Reflect.set(scene, "fogDensity", 1);
    Reflect.set(scene, "pointGeometry", new THREE.BufferGeometry());
    Reflect.set(scene, "solidPresentationSphere", new THREE.Sphere());
    Reflect.set(scene, "voxelMaterial", voxel);
    Reflect.set(scene, "voxelTexture", texture);
    Reflect.set(scene, "voxelMaxHierarchyTexture", null);
    Reflect.set(scene, "solidThreshold", 0.3);
    Reflect.set(scene, "fourDRot", IDENTITY);
    Reflect.set(scene, "fourDMaterial", {
      uniforms: {
        uCenter4: { value: new THREE.Vector4() },
        uBoxCenter4: { value: new THREE.Vector4() },
        uRot4: { value: new THREE.Matrix4() },
      },
    });
    for (const method of [
      "setDrawCount",
      "setReplayCursor",
      "applySolidPresentation",
      "updateWAmp4",
      "updateFourDScaffoldPositions",
    ]) {
      Reflect.set(scene, method, vi.fn());
    }
    return { scene, uniforms, echo, voxel };
  }

  function upload3(
    scene: FractalScene,
    ball: SurfaceBall | null,
    kind?: "finite" | "lattice",
    positions = POSITIONS,
  ) {
    scene.setPoints(
      positions,
      new Float32Array(positions.length),
      undefined,
      kind,
      () => ball,
    );
  }

  function upload4(scene: FractalScene, center: Vec4) {
    scene.setPoints4(
      POSITIONS,
      new Float32Array([0.1, -0.2]),
      center,
      0.8,
      0.9,
      [1, 1, 1, 1],
      center,
      undefined,
      undefined,
      () => ({ center: [0, 0, 0], radius: 2 }),
    );
  }

  function landGrid(scene: FractalScene, origin4?: Vec3) {
    scene.setVoxelGrid(
      new Uint8Array(4 ** 3 * 4),
      4,
      [-1, -1, -1],
      [1, 1, 1],
      null,
      origin4,
    );
  }

  it("inverts Points, Flame and Solid through the sphere it was handed, not the geometry's own", () => {
    const { scene, uniforms, echo, voxel } = uploadScene();
    upload3(scene, BALL);
    landGrid(scene);

    expect(uniforms.uEchoCenter.value.toArray()).toEqual(BALL.center);
    expect(uniforms.uEchoR.value).toBeCloseTo(1.4, 12);
    expect(uniforms.uEchoRho.value).toBe(2 * BALLOON_RHO_MARGIN);
    expect(scene.flameBalloon(0.7)).toEqual({
      center: BALL.center,
      R: uniforms.uEchoR.value,
      rho: uniforms.uEchoRho.value,
    });
    expect(voxel.uniforms.uBalloonCenter.value.toArray()).toEqual(BALL.center);
    expect(voxel.uniforms.uBalloonR.value).toBe(uniforms.uEchoR.value);
    expect(echo.visible).toBe(true);
  });

  it("carries a 4D sphere to where the tumble displays the 4D origin", () => {
    const { scene, uniforms } = uploadScene();
    const center: Vec4 = [0.2, 0.1, -0.3, 0.4];
    upload4(scene, center);
    expect(uniforms.uEchoCenter.value.toArray()).toEqual([0, 0, 0]);

    scene.setRot4(XW_QUARTER_TURN);

    const origin = projectedOrigin4(XW_QUARTER_TURN, center);
    expect(uniforms.uEchoCenter.value.toArray()).toEqual(origin);
    expect(scene.flameBalloon(0.7)?.center).toEqual(origin);
  });

  it("culls by a ball around the pivot that still reaches a stray off it", () => {
    const { scene } = uploadScene();
    const stray = [3, 0, 0];
    // The box spans x = -1..3, so its midpoint is x = 1; the pivot ignores
    // the stray and sits at the shape's own middle.
    scene.setPoints4(
      new Float32Array([-1, 0, 0, ...stray]),
      new Float32Array([0, 0]),
      [0, 0, 0, 0],
      2,
      3,
      [2, 0, 0, 0],
      [1, 0, 0, 0],
    );

    const sphere = (Reflect.get(scene, "pointGeometry") as THREE.BufferGeometry)
      .boundingSphere!;
    expect(sphere.center.toArray()).toEqual([0, 0, 0]);
    expect(sphere.containsPoint(new THREE.Vector3(...stray))).toBe(true);
  });

  it("keeps Solid's 4D sphere at the installed grid's pose while the rotor moves on", () => {
    const { scene, voxel } = uploadScene();
    upload4(scene, [0.2, 0.1, -0.3, 0.4]);
    landGrid(scene, [0.6, 0, 0]);

    scene.setRot4(XW_QUARTER_TURN);
    scene.setBalloonEchoRadius(0.9);

    expect(voxel.uniforms.uBalloonCenter.value.toArray()).toEqual([0.6, 0, 0]);
    expect(voxel.uniforms.uBalloonR.value).toBeCloseTo(1.8, 12);
  });

  it("resolves the sphere only once the echo is switched on", () => {
    const { scene, uniforms, echo } = uploadScene(false);
    const source = vi.fn(() => BALL);
    scene.setPoints(
      POSITIONS,
      new Float32Array(6),
      undefined,
      undefined,
      source,
    );
    expect(source).not.toHaveBeenCalled();

    scene.setBalloonEchoEnabled(true);

    expect(source).toHaveBeenCalledTimes(1);
    expect(uniforms.uEchoCenter.value.toArray()).toEqual(BALL.center);
    expect(echo.visible).toBe(true);
  });

  it("holds a landed lattice echo off until a finite replacement lands", () => {
    const { scene, uniforms, echo } = uploadScene();
    upload3(scene, null, "lattice");
    scene.setBalloonEchoRadius(0.9);
    expect(echo.visible).toBe(false);

    upload3(scene, { center: [0, 0, 0], radius: 3 }, "finite");

    expect(uniforms.uEchoR.value).toBe(2.7);
    expect(echo.visible).toBe(true);
  });

  it("draws no echo over an empty cloud", () => {
    const { scene, echo } = uploadScene();
    upload3(scene, BALL);
    upload3(scene, BALL, "finite", new Float32Array());
    expect(echo.visible).toBe(false);
    expect(scene.flameBalloon(0.9)).toBeNull();
  });
});
