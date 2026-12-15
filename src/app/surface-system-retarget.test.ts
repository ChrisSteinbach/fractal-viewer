import type * as THREE from "three";
import { buildBulbDE } from "../fractal/bulb-de";
import { buildMengerDE } from "../fractal/menger-de";
import type { MengerDE } from "../fractal/menger-de";
import { resolveMengerTwist } from "../fractal/menger-twist";
import type { MengerTwistAuthored } from "../fractal/menger-twist";
import { buildEscapeDE } from "../fractal/escape-de";
import { twentyFourCellFlake } from "../fractal/presets";
import { PEACE_SIGN_SHAPE, type ShapeSpec } from "../fractal/shapes";
import {
  CLASSIC_SURFACE_FOLD_RADII,
  SURFACE_FOLD_BOXFOLD,
  SURFACE_FOLD_SPHEREFOLD,
  type SurfaceDE,
  type SurfaceDEMap,
} from "../fractal/surface-de";
import {
  buildSurfaceDE4,
  type SurfaceDE4,
  type SurfaceDE4Map,
} from "../fractal/surface-de-4d";
import { resolveSurfaceMaterial } from "../fractal/surface-material-wire";
import { resolveTiling, type ResolvedTiling } from "../fractal/tiling";
import type { ShapeTrap, Transform, Vec3 } from "../fractal/types";
import {
  createSurfaceMaterial,
  retargetBulbSystem,
  retargetMengerSystem,
  retargetEscapeSystem,
  retargetSurfaceSystem,
  setBulbSystem,
  setMengerSystem,
  setEscapeSystem,
  setSurfaceMaterials,
  setSurfaceSystem,
  surfaceSystemVariant,
} from "./surface-material";
import {
  createSurfaceMaterial4,
  retargetSurfaceSystem4,
  setSurfaceSystem4,
  surface4SystemVariant,
} from "./surface-material-4d";

// A continuous-motion block retargets the installed GLSL system in place,
// and refuses whatever would regenerate the program. Two properties carry
// that: the variant predicate is COMPLETE (a pack over any predecessor
// compiles exactly what a fresh pack compiles — a missed flip would leave
// the predecessor's program behind), and the retarget either writes an
// install's uniforms without relinking or touches nothing at all.

/** Every observable byte of a material: uniforms, uniform blocks, defines,
 * the program source and its version. Textures compare by kind only —
 * placeholders are per-material objects. */
function snapshot(material: THREE.ShaderMaterial): unknown {
  const plain = (value: unknown): unknown => {
    if (value === null || typeof value !== "object") return value;
    if ((value as { isTexture?: boolean }).isTexture) return "texture";
    if (ArrayBuffer.isView(value)) {
      return Array.from(value as unknown as ArrayLike<number>);
    }
    if (Array.isArray(value)) return value.map(plain);
    const toArray = (value as { toArray?: () => number[] }).toArray;
    if (typeof toArray === "function") return toArray.call(value);
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [key, plain(inner)]),
    );
  };
  return {
    uniforms: Object.fromEntries(
      Object.entries(material.uniforms).map(([key, u]) => [
        key,
        plain(u.value),
      ]),
    ),
    groups: material.uniformsGroups.map((group) => plain(group.uniforms)),
    defines: { ...material.defines },
    fragmentShader: material.fragmentShader,
    version: material.version,
  };
}

/** The program a material compiles: three.js keys it by source + defines. */
function program(material: THREE.ShaderMaterial): unknown {
  return {
    source: material.fragmentShader,
    defines: { ...material.defines },
    blocks: material.uniformsGroups.length,
  };
}

function map3(overrides: Partial<SurfaceDEMap> = {}): SurfaceDEMap {
  return {
    invM: [2, 0, 0, 0, 2, 0, 0, 0, 2],
    invT: [0, 0, 0],
    postInvM: null,
    postInvT: null,
    postSigmaMin: 1,
    sigmaMin: 0.5,
    foldKind: 0,
    foldInvW: 1,
    foldSigma: 0.5,
    foldRadii: CLASSIC_SURFACE_FOLD_RADII,
    baseIndex: 0,
    invMSigmaMin: 2,
    invTNorm: 0,
    bnbDir: [0, 0, 0],
    ...overrides,
  };
}

function de3(maps: SurfaceDEMap[]): SurfaceDE {
  return {
    maps,
    symmetry: { order: 1, plane: "xz", stepCos: 1, stepSin: 0 },
    boundingRadius: 1,
    boundCenter: [0, 0, 0],
    visibleBoundingRadius: 1,
    escapeRadius: 2,
    maxDepth: 8,
    slowestSigma: 0.5,
    beamWidth: 4,
    stepScale: 1,
    patternCalibration: {
      ringsLow: 0,
      ringsInvSpan: 0,
      sheetsLow: 0,
      sheetsInvSpan: 0,
    },
    final: null,
    foldFinal: null,
  };
}

const SPHERE: ShapeSpec = {
  parts: [{ primitive: { kind: "sphere", radius: 0.4 }, combine: "union" }],
};
const BOX: ShapeSpec = {
  parts: [
    { primitive: { kind: "box", half: [0.2, 0.3, 0.4] }, combine: "union" },
  ],
};

function emitter3(shape: ShapeSpec) {
  return {
    shape,
    baseIndex: 2,
    shadeIndex: 2,
    sigmaMin: 0.25,
    invM: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    invT: [5, 0, 0] as Vec3,
    center: [0, 0, 0] as Vec3,
    radius: 1,
  };
}

interface System3 {
  de: SurfaceDE;
  tiling: ResolvedTiling | null;
}

/** One 3D system per compiled arm a block could cross, plus `moved` — the
 * plain arm with different numbers, the one pair a retarget admits. */
function systems3(): Record<string, System3> {
  const two = [map3(), map3({ invT: [0.5, 0, 0] })];
  const plain = de3(two);
  return {
    plain: { de: plain, tiling: null },
    moved: {
      de: de3([map3({ invT: [0.2, 0.1, 0] }), map3({ invT: [-0.4, 0, 0.3] })]),
      tiling: null,
    },
    grown: {
      de: de3([...two, map3({ invT: [0, 0.5, 0] })]),
      tiling: null,
    },
    schedule: {
      de: {
        ...plain,
        schedule: {
          maps: [map3()],
          depth: 2,
          bounds: [0, 1, 2].map((d) => ({
            center: [0, 0, 0] as Vec3,
            radius: 10 - d,
            escapeRadius: 20 - 2 * d,
          })),
        },
      },
      tiling: null,
    },
    xaos: {
      de: {
        ...de3([map3({ stateIndex: 0 }), map3({ stateIndex: 1 })]),
        chaos: {
          predecessorMasks: Uint32Array.from([0b11, 0b01]),
          emitterStateIndices: Uint8Array.from([]),
          activeStateCount: 2,
        },
      },
      tiling: null,
    },
    posts: {
      de: de3([
        map3({
          postInvM: [1, 0, 0, 0, 1, 0, 0, 0, 1],
          postInvT: [0.1, 0, 0],
        }),
        map3(),
      ]),
      tiling: null,
    },
    folds: {
      de: de3([map3({ foldKind: SURFACE_FOLD_BOXFOLD }), map3()]),
      tiling: null,
    },
    lens: {
      de: {
        ...plain,
        foldFinal: {
          invM: [1, 0, 0, 0, 1, 0, 0, 0, 1],
          invT: [0, 0, 0],
          sigmaMin: 1,
          foldKind: SURFACE_FOLD_BOXFOLD,
          invW: 1,
          absW: 1,
          foldRadii: CLASSIC_SURFACE_FOLD_RADII,
          postInvM: null,
          postInvT: null,
          postSigmaMin: 1,
        },
      },
      tiling: null,
    },
    sphereEmitter: {
      de: {
        ...plain,
        condensation: {
          emitters: [emitter3(SPHERE)],
          depthBand: { minDepth: 0, maxDepth: 8 },
        },
      },
      tiling: null,
    },
    boxEmitter: {
      de: {
        ...plain,
        condensation: {
          emitters: [emitter3(BOX)],
          depthBand: { minDepth: 0, maxDepth: 8 },
        },
      },
      tiling: null,
    },
    tiled: { de: plain, tiling: resolveTiling({ group: "a3" }) },
  };
}

const colors3: Vec3[] = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];

function pack3(material: THREE.ShaderMaterial, system: System3): void {
  setSurfaceSystem(material, system.de, colors3, undefined, system.tiling);
}

describe("3D GLSL system variant", () => {
  const systems = systems3();
  const names = Object.keys(systems);

  it.each(names.flatMap((from) => names.map((to) => [from, to])))(
    "a pack of %s then %s compiles exactly a fresh pack of the second",
    (from, to) => {
      const fresh = createSurfaceMaterial();
      pack3(fresh, systems[to]);
      const material = createSurfaceMaterial();
      pack3(material, systems[from]);
      pack3(material, systems[to]);
      expect(program(material)).toEqual(program(fresh));
    },
  );

  it("names no rebuild between two systems of one arm, and one across arms", () => {
    const material = createSurfaceMaterial();
    pack3(material, systems.plain);
    const { de, tiling } = systems.moved;
    expect(surfaceSystemVariant(material, de, tiling).rebuild).toBeNull();
    expect(
      surfaceSystemVariant(material, systems.schedule.de, null).rebuild,
    ).toMatch(/schedule/);
  });
});

describe("3D GLSL in-place retarget", () => {
  it("writes exactly what an install writes, without relinking", () => {
    const { plain, moved } = systems3();
    const installed = createSurfaceMaterial();
    pack3(installed, plain);
    pack3(installed, moved);
    const material = createSurfaceMaterial();
    pack3(material, plain);
    const version = material.version;
    const source = material.fragmentShader;

    expect(retargetSurfaceSystem(material, moved.de, colors3)).toBeNull();

    expect(material.version).toBe(version);
    expect(material.fragmentShader).toBe(source);
    expect(snapshot(material)).toEqual(snapshot(installed));
  });

  it.each([
    ["plain", "grown"],
    ["grown", "plain"],
  ])(
    "retargets a map-count change (%s to %s) without relinking, writing what an install writes",
    (from, to) => {
      const systems = systems3();
      const installed = createSurfaceMaterial();
      pack3(installed, systems[from]);
      pack3(installed, systems[to]);
      const material = createSurfaceMaterial();
      pack3(material, systems[from]);
      const version = material.version;
      const source = material.fragmentShader;

      expect(
        retargetSurfaceSystem(material, systems[to].de, colors3),
      ).toBeNull();

      expect(material.version).toBe(version);
      expect(material.fragmentShader).toBe(source);
      expect(snapshot(material)).toEqual(snapshot(installed));
    },
  );

  it.each(["schedule", "xaos", "posts", "folds", "lens", "tiled"])(
    "refuses a plain-to-%s retarget and leaves the material untouched",
    (name) => {
      const systems = systems3();
      const material = createSurfaceMaterial();
      pack3(material, systems.plain);
      const before = snapshot(material);
      const next = systems[name];

      const refused = retargetSurfaceSystem(
        material,
        next.de,
        colors3,
        undefined,
        next.tiling,
      );

      expect(refused).toEqual(expect.any(String));
      expect(snapshot(material)).toEqual(before);
    },
  );

  it("refuses an emitter shape swap the defines alone cannot see", () => {
    const { sphereEmitter, boxEmitter } = systems3();
    const material = createSurfaceMaterial();
    pack3(material, sphereEmitter);
    const before = snapshot(material);

    expect(retargetSurfaceSystem(material, boxEmitter.de, colors3)).toMatch(
      /condensation/,
    );
    expect(snapshot(material)).toEqual(before);
  });
});

const IDENTITY4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function map4(overrides: Partial<SurfaceDE4Map> = {}): SurfaceDE4Map {
  return {
    invM: [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2],
    invT: [0, 0, 0, 0],
    postInvM: null,
    postInvT: null,
    postSigmaMin: 1,
    sigmaMin: 0.5,
    baseIndex: 0,
    foldKind: 0,
    foldInvW: 1,
    foldSigma: 0.5,
    foldRadii: CLASSIC_SURFACE_FOLD_RADII,
    invMSigmaMin: 2,
    invTNorm: 0,
    bnbDir: [0, 0, 0, 0],
    ...overrides,
  };
}

function de4(maps: SurfaceDE4Map[]): SurfaceDE4 {
  return {
    maps,
    symmetry: { order: 1, stepBack: IDENTITY4 },
    boundingRadius: 1,
    visibleBoundingRadius: 1,
    radiusBand: { center: [0, 0, 0, 0], minD: 0, maxD: 1 },
    escapeRadius: 2,
    maxDepth: 8,
    slowestSigma: 0.5,
    beamWidth: 4,
    stepScale: 1,
    patternCalibration: {
      ringsLow: 0,
      ringsInvSpan: 0,
      sheetsLow: 0,
      sheetsInvSpan: 0,
    },
    final: null,
    foldFinal: null,
  };
}

function emitter4(shape: ShapeSpec) {
  return {
    shape,
    baseIndex: 2,
    shadeIndex: 2,
    sigmaMin: 0.2,
    invM: IDENTITY4,
    invT: [1, 0, 0, 0] as [number, number, number, number],
    center: [0, 0, 0, 0] as [number, number, number, number],
    radius: 1,
  };
}

interface System4 {
  de: SurfaceDE4;
  tiling: ResolvedTiling | null;
}

function swirlDE4(): SurfaceDE4 {
  const final: Transform = {
    id: 99,
    position: [0.02, -0.01, 0.03],
    rotation: [0.1, -0.2, 0.3],
    scale: [0.1, 0.1, 0.1],
    variations: [{ type: "swirl", weight: -2 }],
    w: { position: 0.01, scale: 0.1, rotation: { xw: 0.2 } },
  };
  return buildSurfaceDE4(twentyFourCellFlake(), final);
}

function systems4(): Record<string, System4> {
  const plain = de4([map4(), map4({ invT: [0.5, 0, 0, 0] })]);
  const a4 = resolveTiling({ group: "a4" });
  return {
    plain: { de: plain, tiling: null },
    moved: {
      de: de4([map4({ invT: [0.2, 0.1, 0, 0.3] }), map4()]),
      tiling: null,
    },
    grown: {
      de: de4([
        map4(),
        map4({ invT: [0.5, 0, 0, 0] }),
        map4({ invT: [0, 0, 0, 0.5] }),
      ]),
      tiling: null,
    },
    schedule: {
      de: {
        ...plain,
        schedule: {
          maps: [map4()],
          depth: 2,
          bounds: [0, 1, 2].map((d) => ({
            radius: 10 - d,
            escapeRadius: 20 - 2 * d,
          })),
        },
      },
      tiling: null,
    },
    xaos: {
      de: {
        ...de4([map4({ stateIndex: 0 }), map4({ stateIndex: 1 })]),
        chaos: {
          predecessorMasks: Uint32Array.from([0b11, 0b01]),
          emitterStateIndices: Uint8Array.from([]),
          activeStateCount: 2,
        },
      },
      tiling: null,
    },
    swirl: { de: swirlDE4(), tiling: null },
    sphereEmitter: {
      de: {
        ...plain,
        condensation: {
          emitters: [emitter4(SPHERE)],
          depthBand: { minDepth: 0, maxDepth: 8 },
        },
      },
      tiling: null,
    },
    boxEmitter: {
      de: {
        ...plain,
        condensation: {
          emitters: [emitter4(BOX)],
          depthBand: { minDepth: 0, maxDepth: 8 },
        },
      },
      tiling: null,
    },
    // The wall split's gate: one finite group, an exact system and one a
    // spherefold branch takes off the segment-exact path.
    tiledExact: { de: plain, tiling: a4 },
    tiledFolded: {
      de: de4([map4({ foldKind: SURFACE_FOLD_SPHEREFOLD }), map4()]),
      tiling: a4,
    },
  };
}

function pack4(material: THREE.ShaderMaterial, system: System4): void {
  const colors: Vec3[] = Array.from(
    { length: Math.max(3, system.de.maps.length) },
    (_, i) => [i % 2, 0.5, 1 - (i % 2)],
  );
  setSurfaceSystem4(material, system.de, colors, undefined, system.tiling);
}

describe("4D GLSL system variant", () => {
  const systems = systems4();
  const names = Object.keys(systems);

  it.each(names.flatMap((from) => names.map((to) => [from, to])))(
    "a pack of %s then %s compiles exactly a fresh pack of the second",
    (from, to) => {
      const fresh = createSurfaceMaterial4();
      pack4(fresh, systems[to]);
      const material = createSurfaceMaterial4();
      pack4(material, systems[from]);
      pack4(material, systems[to]);
      expect(program(material)).toEqual(program(fresh));
    },
  );

  it("names the wall split's exactness flip under one finite group", () => {
    const { tiledExact, tiledFolded } = systems4();
    const material = createSurfaceMaterial4();
    pack4(material, tiledExact);
    expect(
      surface4SystemVariant(material, tiledFolded.de, tiledFolded.tiling)
        .rebuild,
    ).toMatch(/exactness/);
  });
});

describe("4D GLSL in-place retarget", () => {
  it("writes exactly what an install writes, without relinking", () => {
    const { plain, moved } = systems4();
    const colors: Vec3[] = colors3;
    const installed = createSurfaceMaterial4();
    setSurfaceSystem4(installed, plain.de, colors);
    setSurfaceSystem4(installed, moved.de, colors);
    const material = createSurfaceMaterial4();
    setSurfaceSystem4(material, plain.de, colors);
    const version = material.version;

    expect(retargetSurfaceSystem4(material, moved.de, colors)).toBeNull();

    expect(material.version).toBe(version);
    expect(snapshot(material)).toEqual(snapshot(installed));
  });

  it.each([
    ["plain", "grown"],
    ["grown", "plain"],
  ])(
    "retargets a map-count change (%s to %s) without relinking, writing what an install writes",
    (from, to) => {
      const systems = systems4();
      const installed = createSurfaceMaterial4();
      pack4(installed, systems[from]);
      pack4(installed, systems[to]);
      const material = createSurfaceMaterial4();
      pack4(material, systems[from]);
      const version = material.version;
      const source = material.fragmentShader;
      const colors: Vec3[] = Array.from(
        { length: Math.max(3, systems[to].de.maps.length) },
        (_, i) => [i % 2, 0.5, 1 - (i % 2)],
      );

      expect(
        retargetSurfaceSystem4(material, systems[to].de, colors),
      ).toBeNull();

      expect(material.version).toBe(version);
      expect(material.fragmentShader).toBe(source);
      expect(snapshot(material)).toEqual(snapshot(installed));
    },
  );

  it.each(["schedule", "xaos", "swirl", "sphereEmitter", "tiledExact"])(
    "refuses a plain-to-%s retarget and leaves the material untouched",
    (name) => {
      const systems = systems4();
      const material = createSurfaceMaterial4();
      pack4(material, systems.plain);
      const before = snapshot(material);
      const next = systems[name];
      const colors: Vec3[] = Array.from(
        { length: Math.max(3, next.de.maps.length) },
        () => [1, 1, 1],
      );

      const refused = retargetSurfaceSystem4(
        material,
        next.de,
        colors,
        undefined,
        next.tiling,
      );

      expect(refused).toEqual(expect.any(String));
      expect(snapshot(material)).toEqual(before);
    },
  );
});

function mandelbox(position: Vec3, post = false): Transform {
  return {
    id: 0,
    position,
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    variations: [{ type: "mandelbox", weight: 2 }],
    ...(post
      ? { post: { m: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0.1, 0, 0] } }
      : {}),
  };
}

const bulbTransform: Transform = {
  id: 0,
  position: [0, 0, 0],
  rotation: [0, 0, 0],
  scale: [1, 1, 1],
  variations: [{ type: "bulb", weight: 1 }],
};

const TRAP: ShapeTrap = {
  shape: PEACE_SIGN_SHAPE,
  position: [0.3, -0.2, 0.5],
  scale: 0.5,
  mode: "threshold",
  threshold: 0.3,
  fade: 0.1,
};

function carve(block: MengerTwistAuthored): MengerDE {
  const r = resolveMengerTwist(block);
  if (!r.ok) throw new Error(r.reasons.join("; "));
  return buildMengerDE(r.construction);
}

type ForwardSystem = (material: THREE.ShaderMaterial) => void;

function forwardSystems(): Record<string, ForwardSystem> {
  const red: Vec3 = [1, 0, 0];
  const a3 = resolveTiling({ group: "a3" });
  return {
    escape: (m) =>
      setEscapeSystem(m, buildEscapeDE([mandelbox([0.4, 0.3, 0.2])]), red),
    escapePosts: (m) =>
      setEscapeSystem(
        m,
        buildEscapeDE([mandelbox([0.4, 0.3, 0.2], true)]),
        red,
      ),
    escapeTrap: (m) =>
      setEscapeSystem(
        m,
        buildEscapeDE([mandelbox([0.4, 0.3, 0.2])]),
        red,
        TRAP,
      ),
    escapeGeometryTrap: (m) =>
      setEscapeSystem(m, buildEscapeDE([mandelbox([0.4, 0.3, 0.2])]), red, {
        ...TRAP,
        geometry: true,
      }),
    escapeSphereTrap: (m) =>
      setEscapeSystem(m, buildEscapeDE([mandelbox([0.4, 0.3, 0.2])]), red, {
        ...TRAP,
        shape: SPHERE,
      }),
    escapeTiled: (m) =>
      setEscapeSystem(
        m,
        buildEscapeDE([mandelbox([0.4, 0.3, 0.2])]),
        red,
        null,
        a3,
      ),
    bulb: (m) => setBulbSystem(m, buildBulbDE([bulbTransform]), red),
    bulbTrap: (m) => setBulbSystem(m, buildBulbDE([bulbTransform]), red, TRAP),
    menger: (m) => setMengerSystem(m, carve({}), red),
    ifs: (m) => pack3(m, systems3().plain),
  };
}

describe("forward GLSL system rebuild rule", () => {
  const systems = forwardSystems();
  const names = Object.keys(systems);

  it.each(names.flatMap((from) => names.map((to) => [from, to])))(
    "a pack of %s then %s compiles exactly a fresh pack of the second",
    (from, to) => {
      const fresh = createSurfaceMaterial();
      systems[to](fresh);
      const material = createSurfaceMaterial();
      systems[from](material);
      systems[to](material);
      expect(program(material)).toEqual(program(fresh));
    },
  );
});

describe("forward GLSL in-place retarget", () => {
  it("retargets an escape chain without relinking, writing an install's uniforms", () => {
    const red: Vec3 = [1, 0, 0];
    const from = buildEscapeDE([mandelbox([0.4, 0.3, 0.2])]);
    const to = buildEscapeDE([mandelbox([0.1, -0.2, 0.6])]);
    const installed = createSurfaceMaterial();
    setEscapeSystem(installed, from, red, TRAP);
    setEscapeSystem(installed, to, [0, 1, 0], TRAP);
    const material = createSurfaceMaterial();
    setEscapeSystem(material, from, red, TRAP);
    const version = material.version;

    expect(retargetEscapeSystem(material, to, [0, 1, 0], TRAP)).toBeNull();

    expect(material.version).toBe(version);
    expect(snapshot(material)).toEqual(snapshot(installed));
  });

  it("refuses an escape trap shape swap and leaves the material untouched", () => {
    const de = buildEscapeDE([mandelbox([0.4, 0.3, 0.2])]);
    const material = createSurfaceMaterial();
    setEscapeSystem(material, de, [1, 0, 0], TRAP);
    const before = snapshot(material);

    expect(
      retargetEscapeSystem(material, de, [1, 0, 0], { ...TRAP, shape: SPHERE }),
    ).toMatch(/trap/);
    expect(snapshot(material)).toEqual(before);
  });

  it("refuses an escape chain gaining a post-affine", () => {
    const material = createSurfaceMaterial();
    setEscapeSystem(
      material,
      buildEscapeDE([mandelbox([0.4, 0.3, 0.2])]),
      [1, 0, 0],
    );
    const before = snapshot(material);

    expect(
      retargetEscapeSystem(
        material,
        buildEscapeDE([mandelbox([0.4, 0.3, 0.2], true)]),
        [1, 0, 0],
      ),
    ).toMatch(/post-affine/);
    expect(snapshot(material)).toEqual(before);
  });

  it("refuses while a refused optics flip leaves the gate stale, which an install clears", () => {
    const de = buildEscapeDE([mandelbox([0.4, 0.3, 0.2])]);
    const material = createSurfaceMaterial();
    setEscapeSystem(material, de, [1, 0, 0]);
    const dielectric = resolveSurfaceMaterial(
      undefined,
      undefined,
      { model: "dielectric" },
      2,
    );
    // The forward arms refuse the transport, but only after the gate flipped.
    expect(() =>
      setSurfaceMaterials(material, {
        slots: [dielectric],
        finish: false,
        pattern: false,
        optics: true,
      }),
    ).toThrow(/forward-orbit/);
    const before = snapshot(material);

    expect(retargetEscapeSystem(material, de, [1, 0, 0])).toMatch(/optics/);
    expect(snapshot(material)).toEqual(before);
    setEscapeSystem(material, de, [1, 0, 0]);
    expect(material.defines.SURFACE_OPTICS).toBeUndefined();
  });

  it("retargets a bulb without relinking, and refuses onto the escape arm", () => {
    const de = buildBulbDE([bulbTransform]);
    const moved = buildBulbDE([{ ...bulbTransform, position: [0.1, 0, 0] }]);
    const material = createSurfaceMaterial();
    setBulbSystem(material, de, [1, 0, 0]);
    const version = material.version;

    expect(retargetBulbSystem(material, moved, [0, 0, 1])).toBeNull();
    expect(material.version).toBe(version);

    const before = snapshot(material);
    expect(
      retargetEscapeSystem(
        material,
        buildEscapeDE([mandelbox([0.4, 0.3, 0.2])]),
        [1, 0, 0],
      ),
    ).toMatch(/not on the escape arm/);
    expect(snapshot(material)).toEqual(before);
  });

  it("retargets a Menger carve without relinking, writing an install's uniforms", () => {
    const from = carve({ rotation: [0, 0, 0] });
    const to = carve({ rotation: [0.2, -0.9, 0], offset: [0.1, 0, 0.3] });
    const installed = createSurfaceMaterial();
    setMengerSystem(installed, from, [1, 0, 0]);
    setMengerSystem(installed, to, [0, 1, 0]);
    const material = createSurfaceMaterial();
    setMengerSystem(material, from, [1, 0, 0]);
    const version = material.version;

    expect(retargetMengerSystem(material, to, [0, 1, 0])).toBeNull();

    expect(material.version).toBe(version);
    expect(snapshot(material)).toEqual(snapshot(installed));
  });

  it("refuses a Menger carve onto another arm and leaves the material untouched", () => {
    const material = createSurfaceMaterial();
    setBulbSystem(material, buildBulbDE([bulbTransform]), [1, 0, 0]);
    const before = snapshot(material);

    expect(retargetMengerSystem(material, carve({}), [1, 0, 0])).toMatch(
      /not on the Menger carve arm/,
    );
    expect(snapshot(material)).toEqual(before);
  });
});
