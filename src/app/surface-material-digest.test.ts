/**
 * THE WEBGL TRACERS' EMITTED GLSL, REFUSALS AND MATERIAL STATE, PINNED BY
 * DIGEST.
 *
 * Both tracers are mostly GLSL text, and the source Mesa is asked to link is
 * what every variant arm, textual substitution and size rule adds up to, so
 * this pins that text (digest and length, resolved and emitted) across a
 * matrix of variants of the 3D and 4D tracers, every refusal message, and
 * the material each install leaves behind. It reaches the tracers only
 * through their public exports, so moving code between modules leaves it
 * untouched.
 *
 * The matrix is each family alone, each option alone, each pair of options,
 * each tiling choice with every option that composes with it, and that
 * combination with one option removed.
 *
 * A failure here means a shader, a refusal or a material changed. That is
 * never an incidental change for a refactor; for a deliberate tracer change
 * re-record with `SURFACE_GLSL_DIGEST_RECORD=1 npx vitest run
 * src/app/surface-material-digest.test.ts` IN ITS OWN COMMIT, saying why.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { buildBulbDE } from "../fractal/bulb-de";
import { buildEscapeDE } from "../fractal/escape-de";
import { buildMengerDE } from "../fractal/menger-de";
import { resolveMengerTwist } from "../fractal/menger-twist";
import { twentyFourCellFlake } from "../fractal/presets";
import type { ShapeSpec } from "../fractal/shapes";
import { PEACE_SIGN_SHAPE } from "../fractal/shapes";
import {
  resolveSphereInversion,
  sphereInversionGenerationSlots,
} from "../fractal/sphere-inversion";
import { buildSphereInversionDE } from "../fractal/sphere-inversion-de";
import { buildSphereInversionDE4 } from "../fractal/sphere-inversion-de-4d";
import { resolveSphairahedron } from "../fractal/sphairahedron";
import { buildSphairahedronDE } from "../fractal/sphairahedron-de";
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
import { resolveSurfaceFinish } from "../fractal/surface-finish";
import { DEFAULT_SURFACE_LIGHTING } from "../fractal/surface-lighting";
import {
  CLASSIC_SURFACE_MATERIAL,
  resolveSurfaceMaterial,
  type SurfaceMaterialSlots,
} from "../fractal/surface-material-wire";
import { resolveTiling, type ResolvedTiling } from "../fractal/tiling";
import type { ShapeTrap, Transform, Vec3 } from "../fractal/types";
import * as surface3 from "./surface-material";
import * as surface4 from "./surface-material-4d";

const FIXTURE = fileURLToPath(
  new URL("./surface-material-digest.json", import.meta.url),
);

function sha(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

function describeError(err: unknown): string {
  const e = err as Error;
  return `throw:${e.name}:${e.message}`;
}

function textDigest(text: string): string {
  return `${text.length}:${sha(text)}`;
}

function attempt(build: () => string): string {
  try {
    return build();
  } catch (err) {
    return describeError(err);
  }
}

// --- shapes and tilings ---------------------------------------------------

const SPHERE: ShapeSpec = {
  parts: [{ primitive: { kind: "sphere", radius: 0.4 }, combine: "union" }],
};
const BOX: ShapeSpec = {
  parts: [
    { primitive: { kind: "box", half: [0.2, 0.3, 0.4] }, combine: "union" },
  ],
};
const MESH: ShapeSpec = {
  parts: [
    {
      primitive: { kind: "mesh", meshId: "star-prism-v1" },
      combine: "union",
    },
  ],
};

const A3 = resolveTiling({ group: "a3" })!;
const A4 = resolveTiling({ group: "a4" })!;
const LATTICE = resolveTiling({ kind: "lattice", cellScale: 1.5 }, 1);

const TILINGS3: Record<string, ResolvedTiling> = {
  a3: A3,
  b3: resolveTiling({ group: "b3" })!,
  h3: resolveTiling({ group: "h3" })!,
  a3clip: resolveTiling({ group: "a3", clip: SPHERE })!,
  lattice: LATTICE,
  latticeClip: resolveTiling({ kind: "lattice", cellScale: 1.5, clip: BOX }, 2),
};
const TILINGS4: Record<string, ResolvedTiling> = {
  a4: A4,
  b4: resolveTiling({ group: "b4" })!,
  f4: resolveTiling({ group: "f4" })!,
  a4clip: resolveTiling({ group: "a4", clip: SPHERE })!,
  lattice: LATTICE,
  latticeClip: resolveTiling({ kind: "lattice", cellScale: 1.5, clip: BOX }, 2),
};

// --- the variant matrix ---------------------------------------------------

interface Variant3 {
  escape?: number;
  lens?: number;
  balloon?: number;
  plane?: number;
  bulb?: number;
  finish?: number;
  pattern?: number;
  source?: string;
  trap?: ShapeSpec | null;
  condensation?: readonly ShapeSpec[] | null;
  condensation4?: boolean;
  trapGeometry?: number;
  schedule?: number;
  chaos?: number;
  tiling?: ResolvedTiling | null;
  post?: number;
  lighting?: number;
  sphereInversion?: number;
  slabCapable?: boolean;
  menger?: number;
  sphaira?: number;
  hidden?: number;
}

function args3(
  v: Variant3,
): Parameters<typeof surface3.surfaceFragmentResolvedFor> {
  return [
    v.escape ?? 0,
    v.lens ?? 0,
    v.balloon ?? 0,
    v.plane ?? 0,
    v.bulb ?? 0,
    v.finish ?? 0,
    v.pattern ?? 0,
    v.source,
    v.trap ?? null,
    v.condensation ?? null,
    v.condensation4 ?? false,
    v.trapGeometry ?? 0,
    v.schedule ?? 0,
    v.chaos ?? 0,
    v.tiling ?? null,
    v.post ?? 0,
    v.lighting ?? 0,
    v.sphereInversion ?? 0,
    v.slabCapable ?? false,
    v.menger ?? 0,
    v.sphaira ?? 0,
    v.hidden ?? 0,
  ];
}

interface Variant4 {
  balloon?: number;
  plane?: number;
  finish?: number;
  pattern?: number;
  condensation?: readonly ShapeSpec[] | null;
  schedule?: number;
  chaos?: number;
  tiling?: ResolvedTiling | null;
  swirlLens?: number;
  lighting?: number;
  slabCapable?: boolean;
  hidden?: number;
}

function args4(
  v: Variant4,
): Parameters<typeof surface4.surface4FragmentResolvedFor> {
  return [
    v.balloon ?? 0,
    v.plane ?? 0,
    v.finish ?? 0,
    v.pattern ?? 0,
    v.condensation ?? null,
    v.schedule ?? 0,
    v.chaos ?? 0,
    v.tiling ?? null,
    v.swirlLens ?? 0,
    v.lighting ?? 0,
    v.slabCapable ?? false,
    v.hidden ?? 0,
  ];
}

/** Resolved and emitted text, digest and length each, or the refusal. */
function pin3(v: Variant3): string {
  return attempt(
    () =>
      `${textDigest(surface3.surfaceFragmentResolvedFor(...args3(v)))} ${textDigest(surface3.surfaceFragmentFor(...args3(v)))}`,
  );
}

function pin4(v: Variant4): string {
  return attempt(
    () =>
      `${textDigest(surface4.surface4FragmentResolvedFor(...args4(v)))} ${textDigest(surface4.surface4FragmentFor(...args4(v)))}`,
  );
}

function on<V>(patch: V): Record<string, V> {
  return { on: patch };
}

type Axes<V> = Record<string, Record<string, V>>;

const AXES3: Axes<Variant3> = {
  lens: on({ lens: 1 }),
  balloon: on({ balloon: 1 }),
  plane: on({ plane: 1 }),
  finish: on({ finish: 1 }),
  pattern: on({ pattern: 1 }),
  trap: {
    analytic: { trap: PEACE_SIGN_SHAPE },
    mesh: { trap: MESH },
    geometry: { trap: PEACE_SIGN_SHAPE, trapGeometry: 1 },
  },
  condensation: {
    analytic: { condensation: [SPHERE, BOX, SPHERE] },
    mesh: { condensation: [MESH, SPHERE] },
  },
  schedule: on({ schedule: 1 }),
  chaos: on({ chaos: 1 }),
  tiling: Object.fromEntries(
    Object.entries(TILINGS3).map(([key, tiling]) => [key, { tiling }]),
  ),
  post: on({ post: 1 }),
  lighting: on({ lighting: 1 }),
  hidden: on({ hidden: 1 }),
};

const AXES4: Axes<Variant4> = {
  balloon: on({ balloon: 1 }),
  plane: on({ plane: 1 }),
  finish: on({ finish: 1 }),
  pattern: on({ pattern: 1 }),
  condensation: {
    analytic: { condensation: [SPHERE, BOX, SPHERE] },
    mesh: { condensation: [MESH, SPHERE] },
  },
  schedule: on({ schedule: 1 }),
  chaos: on({ chaos: 1 }),
  tiling: Object.fromEntries(
    Object.entries(TILINGS4).map(([key, tiling]) => [key, { tiling }]),
  ),
  swirlLens: on({ swirlLens: 1 }),
  lighting: on({ lighting: 1 }),
  slabCapable: on({ slabCapable: true }),
  hidden: on({ hidden: 1 }),
};

const FAMILIES3: Record<string, Variant3> = {
  descent: {},
  escape: { escape: 1 },
  bulb: { bulb: 1 },
  menger: { menger: 1 },
  sphaira: { sphaira: 1 },
  sphereInversion: { sphereInversion: 1 },
};

/** Base, every single option, every pair of options from two axes. */
function pairs<V>(base: V, axes: Axes<V>): [string, V][] {
  const flat = Object.entries(axes).flatMap(([axis, values]) =>
    Object.entries(values).map(([value, patch]) => ({
      axis,
      label: `${axis}=${value}`,
      patch,
    })),
  );
  const rows: [string, V][] = [["base", base]];
  flat.forEach((a, i) => {
    rows.push([a.label, { ...base, ...a.patch }]);
    for (const b of flat.slice(i + 1)) {
      if (a.axis === b.axis) continue;
      rows.push([`${a.label}+${b.label}`, { ...base, ...a.patch, ...b.patch }]);
    }
  });
  return rows;
}

/** Every option that composes with one tiling choice (taken in axis order,
 * first value that does not refuse), and that combination less one. */
function maximal<V>(
  base: V,
  seed: string,
  axes: Axes<V>,
  legal: (v: V) => boolean,
): [string, V][] {
  const taken: V[] = [];
  const names: string[] = [];
  const merge = (patches: V[]): V =>
    patches.reduce((acc, patch) => ({ ...acc, ...patch }), base);
  const seedPatch = seed === "none" ? null : axes.tiling[seed];
  if (seedPatch) {
    if (!legal(merge([seedPatch]))) return [];
    taken.push(seedPatch);
    names.push(`tiling=${seed}`);
  }
  for (const [axis, values] of Object.entries(axes)) {
    if (axis === "tiling") continue;
    for (const [value, patch] of Object.entries(values)) {
      if (legal(merge([...taken, patch]))) {
        taken.push(patch);
        names.push(`${axis}=${value}`);
        break;
      }
    }
  }
  const label = `all[${seed === "none" ? "no tiling" : seed}]`;
  const rows: [string, V][] = [[label, merge(taken)]];
  taken.forEach((_, i) => {
    rows.push([
      `${label} less ${names[i]}`,
      merge(taken.filter((__, k) => k !== i)),
    ]);
  });
  return rows;
}

function matrix3(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [family, base] of Object.entries(FAMILIES3)) {
    const rows = pairs(base, AXES3);
    for (const seed of ["none", ...Object.keys(AXES3.tiling)]) {
      rows.push(
        ...maximal(base, seed, AXES3, (v) => !pin3(v).startsWith("throw:")),
      );
    }
    for (const [label, v] of rows) out[`3d|${family}|${label}`] = pin3(v);
  }
  out["3d|escape+bulb"] = pin3({ escape: 1, bulb: 1 });
  return out;
}

function matrix4(): Record<string, string> {
  const out: Record<string, string> = {};
  const rows = pairs<Variant4>({}, AXES4);
  for (const seed of ["none", ...Object.keys(AXES4.tiling)]) {
    rows.push(
      ...maximal<Variant4>(
        {},
        seed,
        AXES4,
        (v) => !pin4(v).startsWith("throw:"),
      ),
    );
  }
  for (const [label, v] of rows) out[`4d|${label}`] = pin4(v);
  return out;
}

/** The refusals the flag matrix cannot reach: bad tiling inputs and a
 * source the textual transforms cannot find their anchors in. */
function transformRefusals(): Record<string, string> {
  const clipped3 = resolveTiling({ group: "a3", clip: MESH })!;
  const clippedLattice = resolveTiling(
    { kind: "lattice", cellScale: 1.5, clip: MESH },
    1,
  );
  const marker = "\n#if SURFACE_GROUND_PLANE\n  /** Ground plane";
  const noPrecision =
    "vec4 q = uInvRotor * vec4(p, uW0);\nvec4 q = uInvRotor * vec4(p, uW0);";
  const foreignExt =
    "precision highp float;\nvec4 q = uInvRotor * vec4(p, uW0);\nvec4 q = uInvRotor * vec4(p, uW0);\nuInvRotor[3] * uSliceHalfW";
  const balloonMarker = "\n#if SURFACE_BALLOON\n#undef surfaceDE";
  const inputs: Record<string, Variant3> = {
    "finite: non-canonical info": {
      tiling: { ...A3, info: { ...A3.info } },
    },
    "lattice: non-canonical geometry": {
      tiling: { ...LATTICE, h: 9 },
    },
    "finite: 4D group in 3D": { tiling: A4 },
    "finite: 3D group in 4D": { tiling: A3, condensation4: true },
    "finite: mesh clip": { tiling: clipped3 },
    "lattice: mesh clip": { tiling: clippedLattice },
    "finite: no split point": { tiling: A3, source: "precision highp float;" },
    "finite balloon: no split point": {
      tiling: A3,
      balloon: 1,
      source: "precision highp float;",
    },
    "lattice: no split point": {
      tiling: LATTICE,
      source: "precision highp float;",
    },
    "finite 4D: own slab extent": {
      tiling: A4,
      condensation4: true,
      slabCapable: true,
      source: `${foreignExt}${marker}`,
    },
    "finite 4D: prologue count": {
      tiling: A4,
      condensation4: true,
      source: `precision highp float;${marker}`,
    },
    "finite 4D: precision anchor": {
      tiling: A4,
      condensation4: true,
      source: `${noPrecision}${marker}`,
    },
    "lattice 4D: prologue count": {
      tiling: LATTICE,
      condensation4: true,
      source: `precision highp float;${marker}`,
    },
    "lattice 4D: precision anchor": {
      tiling: LATTICE,
      condensation4: true,
      source: `${noPrecision}${marker}`,
    },
    "finite: attribution site": {
      tiling: A3,
      source: `precision highp float;${marker}`,
    },
    "finite balloon: attribution site": {
      tiling: A3,
      balloon: 1,
      source: `precision highp float;${balloonMarker}`,
    },
    "lattice: attribution site": {
      tiling: LATTICE,
      source: `precision highp float;${marker}`,
    },
    "trap: non-finite constant": {
      escape: 1,
      trap: {
        parts: [
          {
            primitive: { kind: "sphere", radius: Infinity },
            combine: "union",
          },
        ],
      },
    },
  };
  return Object.fromEntries(
    Object.entries(inputs).map(([label, v]) => [
      `3d|refusal|${label}`,
      pin3(v),
    ]),
  );
}

function sourceBuilds(): Record<string, string> {
  return Object.fromEntries(
    [null, 1, 2, 3, 4].map((width) => [
      `3d|source|width=${width}`,
      textDigest(surface3.buildSurfaceFragment(width)),
    ]),
  );
}

// --- material state -------------------------------------------------------

function round(value: number): number | string {
  if (!Number.isFinite(value)) return String(value);
  return Number(value.toPrecision(12));
}

function plain(value: unknown): unknown {
  if (typeof value === "number") return round(value);
  if (value === null || typeof value !== "object") return value;
  if ((value as { isTexture?: boolean }).isTexture) {
    const t = value as THREE.Texture;
    const image = t.image as {
      width?: number;
      height?: number;
      depth?: number;
      data?: ArrayBufferView;
    } | null;
    const data = image?.data;
    return {
      texture: [
        t.format,
        t.type,
        t.minFilter,
        t.magFilter,
        t.wrapS,
        t.wrapT,
        t.generateMipmaps,
        t.flipY,
        t.unpackAlignment,
        t.colorSpace,
        image?.width,
        image?.height,
        image?.depth,
        data
          ? sha(
              Buffer.from(
                data.buffer,
                data.byteOffset,
                data.byteLength,
              ).toString("base64"),
            )
          : null,
      ],
    };
  }
  if (ArrayBuffer.isView(value)) {
    return Array.from(value as unknown as ArrayLike<number>, round);
  }
  if (Array.isArray(value)) return value.map(plain);
  const toArray = (value as { toArray?: () => number[] }).toArray;
  if (typeof toArray === "function") return toArray.call(value).map(round);
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [key, plain(inner)]),
  );
}

/** The variant key: what decides which program a driver compiles. */
function variantKey(material: THREE.ShaderMaterial): string {
  return sha(
    JSON.stringify({
      defines: Object.entries(material.defines),
      uniforms: Object.keys(material.uniforms),
      groups: material.uniformsGroups.map((group) => group.uniforms.length),
      vertex: textDigest(material.vertexShader),
      fragment: textDigest(material.fragmentShader),
      version: material.version,
      userData: plain(material.userData),
      settings: [
        material.glslVersion,
        material.depthTest,
        material.depthWrite,
        material.blending,
        material.transparent,
      ],
    }),
  );
}

/** Every uniform value, block included. */
function payload(material: THREE.ShaderMaterial): string {
  return sha(
    JSON.stringify({
      uniforms: Object.entries(material.uniforms).map(([key, u]) => [
        key,
        plain(u.value),
      ]),
      groups: material.uniformsGroups.map((group) => plain(group.uniforms)),
    }),
  );
}

function state(material: THREE.ShaderMaterial): string {
  return `${variantKey(material)} ${payload(material)}`;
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

function systems3(): Record<string, System3> {
  const two = [map3(), map3({ invT: [0.5, 0, 0] })];
  const flat = de3(two);
  const withTiling = (tiling: ResolvedTiling): System3 => ({
    de: flat,
    tiling,
  });
  return {
    plain: { de: flat, tiling: null },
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
        ...flat,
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
        ...flat,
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
        ...flat,
        condensation: {
          emitters: [emitter3(SPHERE)],
          depthBand: { minDepth: 0, maxDepth: 8 },
        },
      },
      tiling: null,
    },
    meshEmitter: {
      de: {
        ...flat,
        condensation: {
          emitters: [emitter3(MESH)],
          depthBand: { minDepth: 1, maxDepth: 3 },
        },
      },
      tiling: null,
    },
    tiled: withTiling(A3),
    tiledClip: withTiling(TILINGS3.a3clip),
    lattice: withTiling(resolveTiling({ kind: "lattice", cellScale: 1.5 }, 1)),
  };
}

const colors3: Vec3[] = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];

function pack3(material: THREE.ShaderMaterial, system: System3): void {
  surface3.setSurfaceSystem(
    material,
    system.de,
    colors3,
    undefined,
    system.tiling,
  );
}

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

interface System4 {
  de: SurfaceDE4;
  tiling: ResolvedTiling | null;
}

function systems4(): Record<string, System4> {
  const flat = de4([map4(), map4({ invT: [0.5, 0, 0, 0] })]);
  const emitting = (shape: ShapeSpec): System4 => ({
    de: {
      ...flat,
      condensation: {
        emitters: [emitter4(shape)],
        depthBand: { minDepth: 0, maxDepth: 8 },
      },
    },
    tiling: null,
  });
  return {
    plain: { de: flat, tiling: null },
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
        ...flat,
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
    sphereEmitter: emitting(SPHERE),
    meshEmitter: emitting(MESH),
    tiledExact: { de: flat, tiling: A4 },
    tiledFolded: {
      de: de4([map4({ foldKind: SURFACE_FOLD_SPHEREFOLD }), map4()]),
      tiling: A4,
    },
    lattice: {
      de: flat,
      tiling: resolveTiling({ kind: "lattice", cellScale: 1.5 }, 1),
    },
  };
}

function colors4(system: System4): Vec3[] {
  return Array.from(
    { length: Math.max(3, system.de.maps.length) },
    (_, i) => [i % 2, 0.5, 1 - (i % 2)] as Vec3,
  );
}

function pack4(material: THREE.ShaderMaterial, system: System4): void {
  surface4.setSurfaceSystem4(
    material,
    system.de,
    colors4(system),
    undefined,
    system.tiling,
  );
}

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

function mengerDE() {
  const r = resolveMengerTwist({});
  if (!r.ok) throw new Error(r.reasons.join("; "));
  return buildMengerDE(r.construction);
}

function sphairaDE() {
  const r = resolveSphairahedron({ family: "tetra333" });
  if (!r.ok) throw new Error(r.reasons.join("; "));
  return buildSphairahedronDE(r.construction);
}

function sphereInversionDE() {
  const r = resolveSphereInversion({
    arrangement: "ico12",
    seed: { kind: "cutShell" },
    depth: 5,
  });
  if (!r.ok) throw new Error(r.reasons.join("; "));
  return buildSphereInversionDE(r.construction);
}

function sphereInversionColors(depth: number): Vec3[] {
  return Array.from(
    { length: sphereInversionGenerationSlots(depth) },
    (_, g) => [g / 40, 0.5, 1 - g / 40] as Vec3,
  );
}

type ForwardSystem = (material: THREE.ShaderMaterial) => void;

function forwardSystems(): Record<string, ForwardSystem> {
  const red: Vec3 = [1, 0, 0];
  const chain = () => buildEscapeDE([mandelbox([0.4, 0.3, 0.2])]);
  return {
    escape: (m) => surface3.setEscapeSystem(m, chain(), red),
    escapePosts: (m) =>
      surface3.setEscapeSystem(
        m,
        buildEscapeDE([mandelbox([0.4, 0.3, 0.2], true)]),
        red,
      ),
    escapeTrap: (m) => surface3.setEscapeSystem(m, chain(), red, TRAP),
    escapeGeometryTrap: (m) =>
      surface3.setEscapeSystem(m, chain(), red, { ...TRAP, geometry: true }),
    escapeMeshTrap: (m) =>
      surface3.setEscapeSystem(m, chain(), red, { ...TRAP, shape: MESH }),
    escapeTiled: (m) => surface3.setEscapeSystem(m, chain(), red, null, A3),
    bulb: (m) => surface3.setBulbSystem(m, buildBulbDE([bulbTransform]), red),
    bulbTrap: (m) =>
      surface3.setBulbSystem(m, buildBulbDE([bulbTransform]), red, TRAP),
    menger: (m) => surface3.setMengerSystem(m, mengerDE(), red),
    sphaira: (m) =>
      surface3.setSphairahedronSystem(m, sphairaDE(), [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
        [1, 1, 0],
      ]),
    sphereInversion: (m) => {
      const de = sphereInversionDE();
      surface3.setSphereInversionSystem(m, de, sphereInversionColors(de.depth));
    },
    ifs: (m) => pack3(m, systems3().plain),
  };
}

function refusalOrNull(run: () => string | null): string {
  return attempt(() => String(run()));
}

/** Variant key and payload after each install, and after each pair. */
function installs(): Record<string, string> {
  const out: Record<string, string> = {};
  const s3 = systems3();
  for (const [from, a] of Object.entries(s3)) {
    for (const [to, b] of Object.entries(s3)) {
      const material = surface3.createSurfaceMaterial();
      pack3(material, a);
      pack3(material, b);
      out[`state|3d|${from}>${to}`] = state(material);
      out[`rebuild|3d|${from}>${to}`] = refusalOrNull(
        () => surface3.surfaceSystemVariant(material, a.de, a.tiling).rebuild,
      );
    }
    const base = surface3.createSurfaceMaterial();
    pack3(base, s3.plain);
    out[`retarget|3d|plain>${from}`] = refusalOrNull(() =>
      surface3.retargetSurfaceSystem(base, a.de, colors3, undefined, a.tiling),
    );
    out[`retargetState|3d|plain>${from}`] = state(base);
  }
  const s4 = systems4();
  for (const [from, a] of Object.entries(s4)) {
    for (const [to, b] of Object.entries(s4)) {
      const material = surface4.createSurfaceMaterial4();
      pack4(material, a);
      pack4(material, b);
      out[`state|4d|${from}>${to}`] = state(material);
      out[`rebuild|4d|${from}>${to}`] = refusalOrNull(
        () => surface4.surface4SystemVariant(material, a.de, a.tiling).rebuild,
      );
    }
    const base = surface4.createSurfaceMaterial4();
    pack4(base, s4.plain);
    out[`retarget|4d|plain>${from}`] = refusalOrNull(() =>
      surface4.retargetSurfaceSystem4(
        base,
        a.de,
        colors4(a),
        undefined,
        a.tiling,
      ),
    );
    out[`retargetState|4d|plain>${from}`] = state(base);
  }
  const swirl = surface4.createSurfaceMaterial4();
  pack4(swirl, { de: swirlDE4(), tiling: null });
  out["state|4d|swirl"] = variantKey(swirl);

  // Builder-made systems pin the variant key only: their numbers belong to
  // the estimator builders' own tests.
  const forward = forwardSystems();
  for (const [from, a] of Object.entries(forward)) {
    for (const [to, b] of Object.entries(forward)) {
      const material = surface3.createSurfaceMaterial();
      a(material);
      b(material);
      out[`state|forward|${from}>${to}`] = variantKey(material);
    }
    for (const [arm, retarget] of Object.entries(FORWARD_RETARGETS)) {
      const m = surface3.createSurfaceMaterial();
      a(m);
      out[`retarget|forward|${from}|${arm}`] = refusalOrNull(() => retarget(m));
      out[`retargetKey|forward|${from}|${arm}`] = variantKey(m);
    }
  }
  return out;
}

const FORWARD_RETARGETS: Record<
  string,
  (material: THREE.ShaderMaterial) => string | null
> = {
  escape: (m) =>
    surface3.retargetEscapeSystem(
      m,
      buildEscapeDE([mandelbox([0.1, -0.2, 0.6])]),
      [0, 1, 0],
    ),
  escapeTrap: (m) =>
    surface3.retargetEscapeSystem(
      m,
      buildEscapeDE([mandelbox([0.1, -0.2, 0.6])]),
      [0, 1, 0],
      TRAP,
    ),
  bulb: (m) =>
    surface3.retargetBulbSystem(m, buildBulbDE([bulbTransform]), [0, 0, 1]),
  menger: (m) => surface3.retargetMengerSystem(m, mengerDE(), [0, 1, 0]),
};

function gridTexture(fill: number): THREE.Data3DTexture {
  const texture = new THREE.Data3DTexture(
    Uint8Array.from({ length: 8 }, () => fill),
    2,
    2,
    2,
  );
  texture.format = THREE.RedFormat;
  return texture;
}

function lutTexture(): THREE.DataTexture {
  const texture = new THREE.DataTexture(
    Uint8Array.from({ length: 16 }, (_, i) => i * 16),
    4,
    1,
  );
  surface3.configureSurfaceLUTTexture(texture);
  return texture;
}

const GROUND = {
  y: -1.1,
  fadeStart: 4,
  fadeEnd: 10,
  ballCenter: [0, 0, 0] as Vec3,
  ballRadius: 1,
  albedo: [0.5, 0.6, 0.7] as Vec3,
  pattern: 2 as const,
};

const BALLOON = {
  center: [0.1, 0.2, 0.3] as Vec3,
  R: 2,
  rho: 1.5,
  far: 4,
};

function finishSlots(pattern: boolean): SurfaceMaterialSlots {
  const patterned = resolveSurfaceMaterial(undefined, {
    kind: "wood",
    axis: "z",
    scale: 4,
    strength: 0.75,
  });
  const finish = resolveSurfaceFinish({ metalness: 1 });
  return pattern
    ? {
        slots: [{ ...patterned, finish }],
        finish: true,
        pattern: true,
        optics: false,
        patternCalibration: {
          ringsLow: 0.1,
          ringsInvSpan: 2,
          sheetsLow: 0.2,
          sheetsInvSpan: 3,
        },
      }
    : {
        slots: [{ finish, pattern: CLASSIC_SURFACE_MATERIAL.pattern }],
        finish: true,
        pattern: false,
        optics: false,
      };
}

/** Texture replacement, the scene arms, and a lost-context recovery (three.js
 * rebuilds the program from the material's own fields, so the state after
 * `dispose` and a reinstall is what a restored context compiles). */
function lifecycle(): Record<string, string> {
  const out: Record<string, string> = {};
  const run = (
    label: string,
    material: THREE.ShaderMaterial,
    steps: [string, () => void][],
  ): void => {
    for (const [step, apply] of steps) {
      const key = `life|${label}|${step}`;
      try {
        apply();
        out[key] = state(material);
      } catch (err) {
        out[key] = `${describeError(err)} ${state(material)}`;
      }
    }
  };
  const m3 = surface3.createSurfaceMaterial();
  const s3 = systems3();
  run("3d", m3, [
    ["install", () => pack3(m3, s3.plain)],
    ["grid", () => surface3.setSurfaceGrid(m3, gridTexture(1), 2)],
    ["grid again", () => surface3.setSurfaceGrid(m3, gridTexture(2), 3)],
    ["grid off", () => surface3.setSurfaceGridEnabled(m3, false)],
    ["grid none", () => surface3.setSurfaceGrid(m3, null)],
    ["mesh sdf", () => surface3.setSurfaceShapeMeshSdf(m3, [MESH])],
    ["mesh sdf gone", () => surface3.setSurfaceShapeMeshSdf(m3, [])],
    [
      "lighting",
      () => surface3.setSurfaceLighting(m3, DEFAULT_SURFACE_LIGHTING),
    ],
    ["lighting off", () => surface3.setSurfaceLighting(m3, undefined)],
    ["finish", () => surface3.setSurfaceMaterials(m3, finishSlots(false))],
    ["pattern", () => surface3.setSurfaceMaterials(m3, finishSlots(true))],
    ["materials off", () => surface3.setSurfaceMaterials(m3, null)],
    ["ground", () => surface3.setSurfaceGroundPlane(m3, GROUND)],
    ["ground off", () => surface3.setSurfaceGroundPlane(m3, null)],
    ["balloon", () => surface3.setSurfaceBalloon(m3, BALLOON)],
    [
      "balloon tint",
      () => surface3.packSurfaceBalloonTint(m3, [1, 0.5, 0], 0.5),
    ],
    [
      "balloon palette",
      () => surface3.packSurfaceBalloonPalette(m3, lutTexture()),
    ],
    ["ground over balloon", () => surface3.setSurfaceGroundPlane(m3, GROUND)],
    ["balloon palette off", () => surface3.packSurfaceBalloonPalette(m3, null)],
    ["balloon off", () => surface3.setSurfaceBalloon(m3, null)],
    ["dispose", () => m3.dispose()],
    ["reinstall", () => pack3(m3, s3.plain)],
  ]);
  const lattice3 = surface3.createSurfaceMaterial();
  run("3d lattice", lattice3, [
    ["install", () => pack3(lattice3, s3.lattice)],
    ["balloon", () => surface3.setSurfaceBalloon(lattice3, BALLOON)],
  ]);
  const scheduled = surface3.createSurfaceMaterial();
  run("3d arms", scheduled, [
    ["install", () => pack3(scheduled, s3.schedule)],
    ["ground", () => surface3.setSurfaceGroundPlane(scheduled, GROUND)],
    [
      "lighting",
      () => surface3.setSurfaceLighting(scheduled, DEFAULT_SURFACE_LIGHTING),
    ],
    [
      "materials",
      () => surface3.setSurfaceMaterials(scheduled, finishSlots(true)),
    ],
    ["emitter", () => pack3(scheduled, s3.meshEmitter)],
    ["balloon", () => surface3.setSurfaceBalloon(scheduled, BALLOON)],
  ]);
  const forward = forwardSystems();
  for (const name of ["menger", "sphaira", "escapeTrap", "bulb"]) {
    const material = surface3.createSurfaceMaterial();
    run(`3d ${name}`, material, [
      ["install", () => forward[name](material)],
      [
        "materials",
        () => surface3.setSurfaceMaterials(material, finishSlots(false)),
      ],
      ["ground", () => surface3.setSurfaceGroundPlane(material, GROUND)],
      [
        "lighting",
        () => surface3.setSurfaceLighting(material, DEFAULT_SURFACE_LIGHTING),
      ],
      ["balloon", () => surface3.setSurfaceBalloon(material, BALLOON)],
    ]);
  }
  const m4 = surface4.createSurfaceMaterial4();
  const s4 = systems4();
  const rotor = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0.6, 0.8, 0, 0, -0.8, 0.6];
  run("4d", m4, [
    ["install", () => pack4(m4, s4.plain)],
    ["view", () => surface4.setSurfaceView4(m4, rotor, 0.25, 0.1)],
    ["mesh sdf", () => surface3.setSurfaceShapeMeshSdf(m4, [MESH])],
    [
      "lighting",
      () => surface4.setSurface4Lighting(m4, DEFAULT_SURFACE_LIGHTING),
    ],
    ["lighting off", () => surface4.setSurface4Lighting(m4, undefined)],
    ["finish", () => surface4.setSurface4Materials(m4, finishSlots(false))],
    ["pattern", () => surface4.setSurface4Materials(m4, finishSlots(true))],
    ["materials off", () => surface4.setSurface4Materials(m4, null)],
    ["ground", () => surface4.setSurface4GroundPlane(m4, GROUND)],
    ["balloon", () => surface4.setSurface4Balloon(m4, BALLOON)],
    ["ground over balloon", () => surface4.setSurface4GroundPlane(m4, GROUND)],
    ["balloon off", () => surface4.setSurface4Balloon(m4, null)],
    ["ground off", () => surface4.setSurface4GroundPlane(m4, null)],
    ["dispose", () => m4.dispose()],
    ["reinstall", () => pack4(m4, s4.plain)],
  ]);
  for (const name of [
    "sphereEmitter",
    "tiledExact",
    "tiledFolded",
    "lattice",
  ]) {
    const material = surface4.createSurfaceMaterial4();
    run(`4d ${name}`, material, [
      ["install", () => pack4(material, s4[name])],
      ["slab", () => surface4.setSurfaceView4(material, rotor, 0.25, 0.1)],
      [
        "materials",
        () => surface4.setSurface4Materials(material, finishSlots(true)),
      ],
      ["ground", () => surface4.setSurface4GroundPlane(material, GROUND)],
      ["balloon", () => surface4.setSurface4Balloon(material, BALLOON)],
      [
        "lighting",
        () => surface4.setSurface4Lighting(material, DEFAULT_SURFACE_LIGHTING),
      ],
    ]);
  }
  const swirl = surface4.createSurfaceMaterial4();
  run("4d swirl", swirl, [
    ["install", () => pack4(swirl, { de: swirlDE4(), tiling: null })],
    ["slab", () => surface4.setSurfaceView4(swirl, rotor, 0.25, 0.1)],
    ["ground", () => surface4.setSurface4GroundPlane(swirl, GROUND)],
  ]);
  const blit = surface3.createSurfaceBlitMaterial(lutTexture());
  out["life|blit"] = state(blit);
  const mix = surface3.createSurfaceOpacityMixMaterial(lutTexture());
  out["life|opacity mix"] = state(mix);
  out["life|fresh 3d"] = state(surface3.createSurfaceMaterial());
  out["life|fresh 4d"] = state(surface4.createSurfaceMaterial4());
  return out;
}

/** The setters' own refusals: each leaves a message a caller can read. */
function setterRefusals(): Record<string, string> {
  const s3 = systems3();
  const s4 = systems4();
  const message = (run: () => void): string =>
    attempt(() => {
      run();
      return "accepted";
    });
  const many = (n: number): SurfaceDE =>
    de3(Array.from({ length: n }, (_, i) => map3({ baseIndex: i })));
  const many4 = (n: number): SurfaceDE4 =>
    de4(Array.from({ length: n }, (_, i) => map4({ baseIndex: i })));
  const tooManyShades: SurfaceDE = de3([map3({ baseIndex: 0 })]);
  tooManyShades.condensation = {
    emitters: [{ ...emitter3(SPHERE), shadeIndex: 40 }],
    depthBand: { minDepth: 0, maxDepth: 2 },
  };
  const tooManyShades4: SurfaceDE4 = de4([map4()]);
  tooManyShades4.condensation = {
    emitters: [{ ...emitter4(SPHERE), shadeIndex: 40 }],
    depthBand: { minDepth: 0, maxDepth: 2 },
  };
  const badWire: SurfaceDE = {
    ...s3.xaos.de,
    maps: [map3({ stateIndex: 40 }), map3({ stateIndex: 1 })],
  };
  const badWire4: SurfaceDE4 = {
    ...s4.xaos.de,
    maps: [map4({ stateIndex: 40 }), map4({ stateIndex: 1 })],
  };
  const bare = () =>
    new THREE.ShaderMaterial({
      uniforms: surface3.createSurfaceMaterial().uniforms,
    });
  const bare4 = () =>
    new THREE.ShaderMaterial({
      uniforms: surface4.createSurfaceMaterial4().uniforms,
    });
  const chain = buildEscapeDE([mandelbox([0.4, 0.3, 0.2])]);
  const sphaira = sphairaDE();
  const inversion = sphereInversionDE();
  const vault = resolveSphereInversion({ arrangement: "cross8", depth: 3 });
  if (!vault.ok) throw new Error(vault.reasons.join("; "));
  const fresh3 = () => surface3.createSurfaceMaterial();
  const fresh4 = () => surface4.createSurfaceMaterial4();
  const lattice = TILINGS3.lattice;
  const clippedMesh = resolveTiling({ group: "a3", clip: MESH })!;
  const overflowSlots: SurfaceMaterialSlots = {
    slots: Array.from({ length: 30 }, () => finishSlots(false).slots[0]),
    finish: true,
    pattern: false,
    optics: false,
  };
  const cases: Record<string, () => void> = {
    "3d too many records": () =>
      surface3.setSurfaceSystem(fresh3(), many(30), colors3),
    "3d too many shade slots": () =>
      surface3.setSurfaceSystem(fresh3(), tooManyShades, colors3),
    "3d too few colors": () =>
      surface3.setSurfaceSystem(fresh3(), s3.plain.de, []),
    "3d no post block": () =>
      surface3.setSurfaceSystem(bare(), s3.posts.de, colors3),
    "3d bad state wire": () =>
      surface3.setSurfaceSystem(fresh3(), badWire, colors3),
    "3d tiling non-canonical info": () =>
      surface3.setSurfaceSystem(fresh3(), s3.plain.de, colors3, undefined, {
        ...A3,
        info: { ...A3.info },
      }),
    "3d tiling 4D group": () =>
      surface3.setSurfaceSystem(fresh3(), s3.plain.de, colors3, undefined, A4),
    "3d tiling mesh clip": () =>
      surface3.setSurfaceSystem(
        fresh3(),
        s3.plain.de,
        colors3,
        undefined,
        clippedMesh,
      ),
    "3d lattice non-canonical": () =>
      surface3.setSurfaceSystem(fresh3(), s3.plain.de, colors3, undefined, {
        ...lattice,
        h: 9,
      }),
    "3d lattice radius": () =>
      surface3.setSurfaceSystem(
        fresh3(),
        s3.plain.de,
        colors3,
        undefined,
        TILINGS3.latticeClip,
      ),
    "3d lattice over balloon": () => {
      const m = fresh3();
      surface3.setSurfaceBalloon(m, BALLOON);
      surface3.setSurfaceSystem(m, s3.plain.de, colors3, undefined, lattice);
    },
    "3d escape too many links": () =>
      surface3.setEscapeSystem(
        fresh3(),
        { ...chain, links: Array.from({ length: 30 }, () => chain.links[0]) },
        [1, 0, 0],
      ),
    "3d escape no post block": () =>
      surface3.setEscapeSystem(bare(), chain, [1, 0, 0]),
    "3d sphaira too big": () =>
      surface3.setSphairahedronSystem(
        fresh3(),
        { ...sphaira, faceCount: 999 },
        [[1, 0, 0]],
      ),
    "3d sphaira too few colors": () =>
      surface3.setSphairahedronSystem(fresh3(), sphaira, [[1, 0, 0]]),
    "3d sphere inversion 4D tables": () =>
      surface3.setSphereInversionSystem(
        fresh3(),
        buildSphereInversionDE4(vault.construction),
        sphereInversionColors(3),
      ),
    "3d sphere inversion too few colors": () =>
      surface3.setSphereInversionSystem(fresh3(), inversion, []),
    "3d sphere inversion no block": () =>
      surface3.setSphereInversionSystem(
        bare(),
        inversion,
        sphereInversionColors(inversion.depth),
      ),
    "3d too many materials": () =>
      surface3.setSurfaceMaterials(fresh3(), overflowSlots),
    "4d fold final": () =>
      surface4.setSurfaceSystem4(
        fresh4(),
        {
          ...s4.plain.de,
          foldFinal: {
            foldKind: SURFACE_FOLD_BOXFOLD,
          } as SurfaceDE4["foldFinal"],
        },
        colors4(s4.plain),
      ),
    "4d too many records": () =>
      surface4.setSurfaceSystem4(fresh4(), many4(60), colors3),
    "4d too many shade slots": () =>
      surface4.setSurfaceSystem4(fresh4(), tooManyShades4, colors3),
    "4d too few colors": () =>
      surface4.setSurfaceSystem4(fresh4(), s4.plain.de, []),
    "4d no map block": () =>
      surface4.setSurfaceSystem4(bare4(), s4.plain.de, colors3),
    "4d bad state wire": () =>
      surface4.setSurfaceSystem4(fresh4(), badWire4, colors3),
    "4d too many materials": () =>
      surface4.setSurface4Materials(fresh4(), {
        ...overflowSlots,
        slots: Array.from({ length: 70 }, () => finishSlots(false).slots[0]),
      }),
    "4d materials no map block": () =>
      surface4.setSurface4Materials(bare4(), null),
    "4d plane over balloon": () => {
      const m = fresh4();
      surface4.setSurface4Balloon(m, BALLOON);
      surface4.setSurface4GroundPlane(m, GROUND);
    },
  };
  return Object.fromEntries(
    Object.entries(cases).map(([label, run]) => [
      `setter|${label}`,
      message(run),
    ]),
  );
}

/** The two facades' export lists and the value of every plain export. */
function exportsOf(): Record<string, string> {
  const describeModule = (module: Record<string, unknown>): string =>
    JSON.stringify(
      Object.keys(module)
        .sort()
        .map((name) => {
          const value = module[name];
          return typeof value === "function"
            ? [name, "function", value.length]
            : [name, typeof value, value];
        }),
    );
  return {
    "exports|surface-material": sha(describeModule(surface3)),
    "exports|surface-material-4d": sha(describeModule(surface4)),
  };
}

const GROUPS: Record<string, () => Record<string, string>> = {
  exports: exportsOf,
  sources: sourceBuilds,
  "3D variants": matrix3,
  "4D variants": matrix4,
  "transform refusals": transformRefusals,
  "setter refusals": setterRefusals,
  "installed material state": installs,
  "material lifecycle": lifecycle,
};

type Recorded = Record<string, Record<string, string>>;

describe("surface tracer digest pin", () => {
  if (process.env.SURFACE_GLSL_DIGEST_RECORD === "1") {
    it("records the fixture", () => {
      const current: Recorded = Object.fromEntries(
        Object.entries(GROUPS).map(([name, build]) => [name, build()]),
      );
      writeFileSync(FIXTURE, `${JSON.stringify(current, null, 2)}\n`);
      expect(Object.keys(current)).toEqual(Object.keys(GROUPS));
    }, 600_000);
    return;
  }

  const recorded = JSON.parse(readFileSync(FIXTURE, "utf8")) as Recorded;

  it("pins both supported variants and refusals", () => {
    const values = Object.values(recorded["3D variants"]);
    expect(values.some((v) => v.startsWith("throw:"))).toBe(true);
    expect(
      values.filter((v) => !v.startsWith("throw:")).length,
    ).toBeGreaterThan(200);
  });

  for (const [name, build] of Object.entries(GROUPS)) {
    it(`keeps ${name} byte for byte`, () => {
      const current = build();
      expect(Object.keys(current).sort()).toEqual(
        Object.keys(recorded[name]).sort(),
      );
      const moved = Object.keys(current).filter(
        (key) => current[key] !== recorded[name][key],
      );
      expect(moved).toEqual([]);
    }, 300_000);
  }
});
