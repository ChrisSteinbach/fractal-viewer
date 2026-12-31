import { MIN_OCCUPIED_CELLS } from "../remix/random-system";
import { presetTransforms, type Preset } from "../examples/presets-catalog";
import { sierpinskiTetrahedron } from "../examples/presets-flakes";
import {
  MUTATION_DOMAINS,
  SEEDED_MUTATION_ALGORITHM_VERSION,
  type MutationDomain,
} from "../remix/mutate-streams";
import type { CustomMeshAssetId } from "../shape/mesh-asset";
import { mulberry32 } from "../shape/rng";
import { scenePartsAreNonFlat } from "../shape/scene-dimension";
import { initialState } from "./state-initial";
import { toSnapshot, type SceneSnapshot } from "./scene-snapshot";
import {
  EVOLUTION_CANDIDATE_QUALITY_PROBES,
  createEvolutionMutationCandidate,
  evaluateEvolutionCandidateQuality,
  judgeEvolutionChild,
  ownEvolutionSceneSnapshot,
  type EvolutionChildRefusal,
  type EvolutionMutationCandidate,
  type EvolutionMutationCandidateResult,
} from "./evolution-candidate";
import { evaluateEvolutionSurfaceAdmission } from "./evolution-surface-constraint";
import { evolutionChildOrdinal } from "./evolution-generation";
import { presetLoadState } from "./preset-load";
import { surfaceShows } from "./surface-picture-frame";

const REQUEST = {
  algorithmVersion: SEEDED_MUTATION_ALGORITHM_VERSION,
  nodeSeed: 0x51a7cafe,
  childOrdinal: 3,
  profile: {
    wildcard: true,
    lockedDomains: ["appearance" as const],
  },
} as const;

function scheduledParent(): SceneSnapshot {
  const snapshot = toSnapshot(initialState(false));
  snapshot.transforms = sierpinskiTetrahedron();
  snapshot.symmetry = { order: 1, plane: "xz" };
  snapshot.schedule = {
    depth: 1,
    transforms: sierpinskiTetrahedron().map((transform) => ({
      id: transform.id,
      position: [...transform.position],
      rotation: [...transform.rotation],
      scale: [0.43, 0.43, 0.43],
    })),
  };
  snapshot.condensationDepthBand = { minDepth: 1, maxDepth: 4 };
  snapshot.shapeTrap = {
    shape: {
      parts: [
        {
          primitive: { kind: "sphere", radius: 0.4 },
          combine: "union",
        },
      ],
    },
    position: [0.1, -0.2, 0.3],
    mode: "threshold",
    threshold: 0.25,
  };
  snapshot.camera = {
    target: [0.2, -0.1, 0.3],
    radius: 8,
    theta: 0.4,
    phi: 1.2,
  };
  snapshot.fourD = {
    pair: { p: [1, 0, 0, 0], q: [1, 0, 0, 0] },
    sliceOn: true,
    sliceCenter: 0.15,
    sliceThickness: 0.2,
    sliceRelColor: true,
  };
  snapshot.colorGamma = 1.7;
  snapshot.glowBrightness = 2.25;
  snapshot.background = {
    ...snapshot.background,
    mode: "custom",
    custom: {
      top: [0.07, 0.13, 0.2],
      bottom: [0.27, 0.33, 0.4],
    },
  };
  delete snapshot.finalTransform;
  return snapshot;
}

function accepted(
  result: EvolutionMutationCandidateResult,
): EvolutionMutationCandidate {
  if (!result.accepted) {
    throw new Error(
      `Unexpected ${result.rejection.reason} rejection at ordinal ${result.rejection.childOrdinal} (quality ${result.rejection.quality.minimum}).`,
    );
  }
  return result.candidate;
}

function withoutKernelFields(snapshot: SceneSnapshot): object {
  const {
    transforms: _transforms,
    finalTransform: _finalTransform,
    symmetry: _symmetry,
    ...carried
  } = snapshot;
  return carried;
}

describe("Evolution exact-document mutation candidates", () => {
  it("owns and deeply freezes the full candidate while carrying non-kernel document fields", () => {
    const parent = scheduledParent();
    const before = structuredClone(parent);
    const candidate = accepted(
      createEvolutionMutationCandidate(parent, REQUEST),
    );

    expect(candidate.snapshot.transforms).not.toEqual(parent.transforms);
    expect(
      withoutKernelFields(candidate.snapshot as unknown as SceneSnapshot),
    ).toEqual(withoutKernelFields(before));
    expect("finalTransform" in candidate.snapshot).toBe(false);
    expect(candidate.quality.scores).toHaveLength(
      EVOLUTION_CANDIDATE_QUALITY_PROBES,
    );
    expect(candidate.quality.minimum).toBeGreaterThanOrEqual(
      MIN_OCCUPIED_CELLS,
    );

    expect(Object.isFrozen(candidate.snapshot)).toBe(true);
    expect(Object.isFrozen(candidate.snapshot.transforms)).toBe(true);
    expect(Object.isFrozen(candidate.snapshot.transforms[0].position)).toBe(
      true,
    );
    expect(Object.isFrozen(candidate.snapshot.schedule)).toBe(true);
    expect(Object.isFrozen(candidate.snapshot.schedule?.transforms[0])).toBe(
      true,
    );
    expect(Object.isFrozen(candidate.snapshot.camera?.target)).toBe(true);
    expect(Object.isFrozen(candidate.snapshot.fourD?.pair.p)).toBe(true);

    parent.schedule!.depth = 4;
    parent.camera!.target[0] = 999;
    parent.fourD!.pair.p[0] = 0;
    parent.shapeTrap!.position![0] = 999;
    expect(candidate.snapshot.schedule?.depth).toBe(1);
    expect(candidate.snapshot.camera?.target[0]).toBe(0.2);
    expect(candidate.snapshot.fourD?.pair.p[0]).toBe(1);
    expect(candidate.snapshot.shapeTrap?.position?.[0]).toBe(0.1);
  });

  it("returns a structured two-probe rejection and no candidate below threshold", () => {
    const parent = scheduledParent();
    parent.transforms = parent.transforms
      .slice(0, 3)
      .map((transform) => ({ ...transform, scale: [0.1, 0.1, 0.1] }));
    delete parent.schedule;
    const result = createEvolutionMutationCandidate(parent, REQUEST);
    expect(result.accepted).toBe(false);
    if (result.accepted) return;
    expect(result.rejection).toMatchObject({
      reason: "quality-below-threshold",
      nodeSeed: REQUEST.nodeSeed,
      childOrdinal: REQUEST.childOrdinal,
      algorithmVersion: SEEDED_MUTATION_ALGORITHM_VERSION,
      quality: {
        threshold: MIN_OCCUPIED_CELLS,
      },
    });
    expect(result.rejection.quality.scores).toHaveLength(2);
    expect(result.rejection.quality.minimum).toBeLessThan(MIN_OCCUPIED_CELLS);
    expect("candidate" in result).toBe(false);
  });

  /** A plain document holding `transforms` and nothing else authored. */
  function plainParent(transforms: SceneSnapshot["transforms"]): SceneSnapshot {
    const snapshot = toSnapshot(initialState(false));
    snapshot.transforms = transforms;
    delete snapshot.finalTransform;
    return snapshot;
  }

  it.each(["woodGrain", "mandelboxRings"] as const)(
    "offers near neighbours of %s, whose point cloud is out of the probe's range",
    (preset) => {
      const parent = plainParent(presetTransforms(preset));
      for (let childOrdinal = 0; childOrdinal < 4; childOrdinal++) {
        const { snapshot, quality } = accepted(
          createEvolutionMutationCandidate(parent, {
            ...REQUEST,
            childOrdinal,
            profile: {},
          }),
        );
        expect(quality.minimum).toBeLessThan(MIN_OCCUPIED_CELLS);
        snapshot.transforms.forEach((child, i) => {
          child.position.forEach((value, axis) => {
            const from = parent.transforms[i].position[axis];
            expect(Math.abs(value - from)).toBeLessThanOrEqual(0.08 + 1e-9);
          });
          child.variations?.forEach((variation, v) => {
            const from = parent.transforms[i].variations![v].weight;
            expect(variation.weight / from).toBeGreaterThanOrEqual(0.8);
          });
        });
      }
    },
  );

  it("keeps the strict score for a thin parent that Surface could draw", () => {
    // Three maps at scale 0.1: in the probe's range, but only scattered dust.
    const parent = plainParent(
      sierpinskiTetrahedron()
        .slice(0, 3)
        .map((transform) => ({ ...transform, scale: [0.1, 0.1, 0.1] })),
    );
    expect(evaluateEvolutionSurfaceAdmission(parent, true).admitted).toBe(true);
    expect(
      createEvolutionMutationCandidate(parent, { ...REQUEST, profile: {} })
        .accepted,
    ).toBe(false);
  });

  it("isolates child ordinals from rejected sibling generation", () => {
    const parent = scheduledParent();
    const nextRequest = { ...REQUEST, childOrdinal: 4 };
    const before = createEvolutionMutationCandidate(parent, nextRequest);

    const invalid = scheduledParent();
    invalid.transforms = [];
    delete invalid.schedule;
    expect(createEvolutionMutationCandidate(invalid, REQUEST).accepted).toBe(
      false,
    );

    const after = createEvolutionMutationCandidate(parent, nextRequest);
    expect(after).toEqual(before);
    expect(
      accepted(createEvolutionMutationCandidate(parent, REQUEST)).snapshot,
    ).not.toEqual(accepted(after).snapshot);
  });

  it("does not perturb a later child stream when Surface admission rejects a sibling", () => {
    const parent = scheduledParent();
    const laterRequest = { ...REQUEST, childOrdinal: 11 };
    const before = createEvolutionMutationCandidate(parent, laterRequest);

    const refusal = evaluateEvolutionSurfaceAdmission(
      {
        transforms: [
          {
            id: 1,
            position: [0, 0, 0],
            rotation: [0, 0, 0],
            scale: [1, 1, 1],
            variations: [{ type: "qsquare", weight: 1 }],
          },
        ],
        symmetry: { order: 1, plane: "xy" },
      },
      true,
    );
    expect(refusal.admitted).toBe(false);

    const after = createEvolutionMutationCandidate(parent, laterRequest);
    expect(after).toEqual(before);
  });

  it("includes the carried effective schedule in strict quality scoring", () => {
    const scheduled = scheduledParent();
    const classic = structuredClone(scheduled);
    delete classic.schedule;
    const scheduledCandidate = accepted(
      createEvolutionMutationCandidate(scheduled, REQUEST),
    );
    const classicCandidate = accepted(
      createEvolutionMutationCandidate(classic, REQUEST),
    );
    expect(scheduledCandidate.snapshot.transforms).toEqual(
      classicCandidate.snapshot.transforms,
    );
    expect(scheduledCandidate.quality.scores).not.toEqual(
      classicCandidate.quality.scores,
    );
  });

  it("returns sorted custom-mesh resource ids without changing the carried trap", () => {
    const a: CustomMeshAssetId = `mesh-sha256-${"a".repeat(64)}`;
    const b: CustomMeshAssetId = `mesh-sha256-${"b".repeat(64)}`;
    const parent = scheduledParent();
    parent.shapeTrap = {
      shape: {
        parts: [
          { primitive: { kind: "mesh", meshId: b }, combine: "union" },
          { primitive: { kind: "mesh", meshId: a }, combine: "union" },
          { primitive: { kind: "mesh", meshId: b }, combine: "union" },
        ],
      },
      position: [0.1, 0.2, 0.3],
    };
    const candidate = accepted(
      createEvolutionMutationCandidate(parent, REQUEST),
    );
    expect(candidate.resourceIds).toEqual([a, b]);
    expect(Object.isFrozen(candidate.resourceIds)).toBe(true);
    expect(candidate.snapshot.shapeTrap).toEqual(parent.shapeTrap);
    expect(candidate.snapshot.shapeTrap).not.toBe(parent.shapeTrap);
  });

  it("uses the same defensive ownership boundary for lineage roots", () => {
    const source = scheduledParent();
    const owned = ownEvolutionSceneSnapshot(source);
    source.transforms[0].position[0] = 99;
    source.surface.lightAzimuth = 99;
    expect(owned.transforms[0].position[0]).not.toBe(99);
    expect(owned.surface.lightAzimuth).not.toBe(99);
    expect(Object.isFrozen(owned.surface)).toBe(true);
  });
});

describe("a child is judged by the picture it gets", () => {
  const LOCKS = MUTATION_DOMAINS;
  const sceneOf = (preset: Preset): SceneSnapshot =>
    toSnapshot(presetLoadState(initialState(false), preset));
  const child = (
    parent: SceneSnapshot,
    childOrdinal: number,
    lockedDomains: readonly MutationDomain[] = [],
  ): EvolutionMutationCandidateResult =>
    createEvolutionMutationCandidate(parent, {
      ...REQUEST,
      childOrdinal,
      profile: { wildcard: childOrdinal === 7, lockedDomains },
    });
  /** Whether a child counts as one, whatever its cloud is like. */
  const judge = (
    snapshot: SceneSnapshot,
    ...parents: SceneSnapshot[]
  ): EvolutionChildRefusal | null => {
    const [owned, ...family] = [snapshot, ...parents].map(
      ownEvolutionSceneSnapshot,
    );
    const rng = (probe: 0 | 1) => mulberry32(5 + probe);
    const quality = evaluateEvolutionCandidateQuality(owned, rng);
    return judgeEvolutionChild(owned, family, quality, rng);
  };

  it.each([
    "mandelbulbClassic",
    "mandelbulbRotated",
    "mandelboxClassic",
    "hybridChainCube",
    // 4D
    "mandelboxBrick",
    "hybridChainQuaternion",
  ] as const)(
    "%s, which only Surface can show, has eight children of its kind, and so does each of them",
    (preset) => {
      const root = sceneOf(preset);
      expect(surfaceShows(root)).toBe("alone");
      const first = Array.from({ length: 8 }, (_, i) =>
        accepted(child(root, i)),
      );
      const picked = structuredClone(first[2].snapshot) as SceneSnapshot;
      const second = Array.from({ length: 8 }, (_, i) =>
        accepted(child(picked, i)),
      );
      for (const { snapshot } of [...first, ...second]) {
        expect(surfaceShows(snapshot as SceneSnapshot)).toBe("alone");
      }
    },
  );

  it("a set of shrinking folds never has a child that only Surface can show", () => {
    for (const preset of ["mandelboxKifs", "hyperkifs"] as const) {
      const root = sceneOf(preset);
      for (let i = 0; i < 8; i++) {
        const { snapshot } = accepted(child(root, i));
        expect(surfaceShows(snapshot as SceneSnapshot)).toBe(true);
      }
    }
    expect(judge(sceneOf("mandelboxClassic"), sceneOf("sierpinski"))).toBe(
      "other-kind",
    );
    expect(judge(sceneOf("sierpinski"), sceneOf("mandelboxClassic"))).toBe(
      "other-kind",
    );
  });

  it("is refused when it looks like a parent of its own", () => {
    const parent = sceneOf("sierpinski");
    const result = child(parent, 0, LOCKS);
    expect(result.accepted).toBe(false);
    if (!result.accepted) expect(result.rejection.reason).toBe("copy");

    // Another view of the same scene is the same scene.
    const turned = {
      ...structuredClone(parent),
      camera: { target: [0, 0, 0], radius: 3, theta: 1, phi: 1 },
    } as SceneSnapshot;
    expect(judge(turned, parent)).toBe("copy");
    const moved = structuredClone(parent);
    moved.transforms[0].position[0] += 0.1;
    expect(judge(moved, parent)).toBeNull();
    expect(judge(moved, parent, structuredClone(moved))).toBe("copy");
  });

  it("does not look different for a map's weight where no map is picked", () => {
    const heavier = (scene: SceneSnapshot): SceneSnapshot => ({
      ...scene,
      transforms: scene.transforms.map((map, i) =>
        i === 0 ? { ...map, weight: 1.5 } : map,
      ),
    });
    for (const [preset, refusal] of [
      ["mandelboxClassic", "copy"],
      ["hybridChainCube", "copy"],
      ["sierpinski", null],
    ] as const) {
      const parent = sceneOf(preset);
      expect(judge(heavier(parent), parent), preset).toBe(refusal);
    }
  });

  it.each(["swirlTetrahedron", "swirlPentatope"] as const)(
    "%s swirls no further than Surface can draw",
    (preset) => {
      const root = sceneOf(preset);
      for (let i = 0; i < 8; i++) {
        const { snapshot } = accepted(child(root, i));
        const scene = snapshot as SceneSnapshot;
        expect(evaluateEvolutionSurfaceAdmission(scene, true).admitted).toBe(
          true,
        );
      }
      const locked = accepted(child(root, 7, ["finalLens"])).snapshot;
      expect(locked.finalTransform).toEqual(root.finalTransform);
    },
  );
});

describe("a scene of a special shape", () => {
  const sceneOf = (preset: Preset): SceneSnapshot =>
    toSnapshot(presetLoadState(initialState(false), preset));
  function child(
    parent: SceneSnapshot,
    tile: number,
  ): EvolutionMutationCandidateResult {
    // Like the lab, give each tile eight ordinals to reject copies or poor candidates.
    const attempts = 8;
    let attempt = 0;
    let result: EvolutionMutationCandidateResult;
    do {
      result = createEvolutionMutationCandidate(parent, {
        ...REQUEST,
        childOrdinal: evolutionChildOrdinal(0, tile, attempt, attempts),
        profile: { wildcard: tile === 7 },
      });
      attempt++;
    } while (!result.accepted && attempt < attempts);
    return result;
  }
  const judge = (
    snapshot: SceneSnapshot,
    parent: SceneSnapshot,
  ): EvolutionChildRefusal | null => {
    const [owned, family] = [snapshot, parent].map(ownEvolutionSceneSnapshot);
    const rng = (probe: 0 | 1) => mulberry32(5 + probe);
    const quality = evaluateEvolutionCandidateQuality(owned, rng);
    return judgeEvolutionChild(owned, [family], quality, rng);
  };

  const isNonFlat = (scene: SceneSnapshot): boolean =>
    scenePartsAreNonFlat(
      scene.transforms,
      scene.finalTransform ?? null,
      scene.symmetry,
      scene.depthLift,
      scene.sphereInversion,
      scene.mengerTwist,
      scene.sphairahedron,
    );

  it.each([
    ["mengerCarve", 3],
    ["sphairaQuasisphere", 3],
    ["sphairaCraters4", 3],
    ["sphairaCraters9", 3],
    ["sphairaTerrain", 3],
    ["sphairaOrb", 3],
    ["mengerCarve4", 4],
    ["sphairaOrb4", 4],
  ] as const)("%s has eight %dD children of its shape", (preset, dimension) => {
    const root = sceneOf(preset);
    for (let i = 0; i < 8; i++) {
      const { snapshot } = accepted(child(root, i));
      const { mengerTwist, sphairahedron, ...rest } = snapshot;
      const { mengerTwist: carve, sphairahedron: solid, ...parent } = root;
      expect(rest).toEqual(parent);
      expect(mengerTwist ?? sphairahedron).not.toEqual(carve ?? solid);
      expect(isNonFlat(snapshot as SceneSnapshot)).toBe(dimension === 4);
    }
  });

  it("refuses a child whose shape was lost", () => {
    const orb = sceneOf("sphairaOrb");
    const insideOut = structuredClone(orb);
    insideOut.sphairahedron!.inversion!.cy = -0.4;
    expect(judge(insideOut, orb)).toBe("other-kind");
    const lower = structuredClone(orb);
    lower.sphairahedron!.inversion!.cy = 0.35;
    expect(judge(lower, orb)).toBeNull();
  });

  it("does not look different for what it hides, or for a default written out", () => {
    const carve = sceneOf("mengerCarve4");
    const solid = sceneOf("sphairaQuasisphere");
    for (const parent of [carve, solid]) {
      const other = structuredClone(parent);
      other.transforms[0].position[0] += 0.3;
      other.symmetry = { order: 5, plane: "xy" };
      expect(judge(other, parent)).toBe("copy");
    }
    const bare = { ...solid, sphairahedron: { family: "cube1" } };
    const written = {
      ...solid,
      sphairahedron: { family: "cube1", za: 0.5, zb: 1 },
    };
    expect(judge(written, bare)).toBe("copy");
    const still = { ...carve, mengerTwist: {} };
    expect(judge({ ...carve, mengerTwist: { offset: [0, 0, 0] } }, still)).toBe(
      "copy",
    );
  });
});
