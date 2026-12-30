import { SEEDED_MUTATION_ALGORITHM_VERSION } from "../remix/mutate-streams";
import { sierpinskiTetrahedron } from "../examples/presets-flakes";
import type { Preset } from "../examples/presets-catalog";
import { createEvolutionMutationCandidate } from "./evolution-candidate";
import { presetLoadState } from "./preset-load";
import { initialState } from "./state-initial";
import { surfaceShows } from "./surface-picture-frame";
import { toSnapshot, type SceneSnapshot } from "./scene-snapshot";
import { CROSSOVER_ALGORITHM_VERSION } from "./evolution-crossover";
import { SURFACE_COMPUTE_MAX_MAPS } from "../distance/surface-de-gpu-layout";
import {
  CROSSOVER_MAX_ATTEMPTS,
  evolutionCrossoverCandidates,
  type EvolutionCrossoverCandidate,
  type EvolutionCrossoverCandidateRequest,
  type EvolutionCrossoverCandidateResult,
} from "./evolution-crossover-candidate";

const REQUEST: EvolutionCrossoverCandidateRequest = {
  algorithmVersion: CROSSOVER_ALGORITHM_VERSION,
  nodeSeed: 0x51a7cafe,
  childOrdinal: 3,
  surfaceRequired: false,
};

/** The first child that is offered, or why there is none. */
function createEvolutionCrossoverCandidate(
  ...request: Parameters<typeof evolutionCrossoverCandidates>
): EvolutionCrossoverCandidateResult {
  const first = evolutionCrossoverCandidates(...request).next();
  return first.done
    ? { accepted: false, rejection: first.value }
    : { accepted: true, candidate: first.value };
}

function snapshot(): SceneSnapshot {
  const result = toSnapshot(initialState(false));
  result.transforms = sierpinskiTetrahedron();
  result.symmetry = { order: 1, plane: "xz" };
  delete result.finalTransform;
  delete result.schedule;
  delete result.shapeTrap;
  return result;
}

/** A scene of the same kind that looks different. */
function sibling(scene = snapshot()): SceneSnapshot {
  for (const transform of scene.transforms) transform.position[0] += 0.03;
  return scene;
}

function accepted(
  result: EvolutionCrossoverCandidateResult,
): EvolutionCrossoverCandidate {
  expect(result.accepted).toBe(true);
  if (!result.accepted) throw new Error(result.rejection.reason);
  return result.candidate;
}

describe("crossover strict candidate gate", () => {
  it.each([
    ["non-boolean Surface policy", { ...REQUEST, surfaceRequired: 1 }],
    ["negative-zero ordinal", { ...REQUEST, childOrdinal: -0 }],
  ])(
    "refuses an invalid request before producing a candidate: %s",
    (_name, request) => {
      const result = createEvolutionCrossoverCandidate(
        { snapshot: snapshot() },
        { snapshot: snapshot() },
        request as unknown as EvolutionCrossoverCandidateRequest,
      );
      expect(result).toMatchObject({
        accepted: false,
        rejection: {
          reason: "preflight-refusal",
          refusal: { code: "invalid-coordinates" },
        },
      });
    },
  );

  it("returns the first deterministic two-probe exact document with complete provenance", () => {
    const primary = snapshot();
    const secondary = sibling();
    const first = accepted(
      createEvolutionCrossoverCandidate(
        { snapshot: primary },
        { snapshot: secondary },
        REQUEST,
      ),
    );
    const second = accepted(
      createEvolutionCrossoverCandidate(
        { snapshot: primary },
        { snapshot: secondary },
        REQUEST,
      ),
    );
    expect(first).toEqual(second);
    expect(first.quality.scores).toHaveLength(2);
    expect(first.profile).toMatchObject({
      algorithmVersion: CROSSOVER_ALGORITHM_VERSION,
      nodeSeed: REQUEST.nodeSeed,
      childOrdinal: REQUEST.childOrdinal,
      pairingKind: "unrelated-role-order-v1",
      surfaceRequired: false,
    });
    expect(first.profile.acceptedAttempt).toBeLessThan(CROSSOVER_MAX_ATTEMPTS);
    expect(first.surfaceEligibility).toBeNull();
    expect(Object.isFrozen(first.snapshot)).toBe(true);
    expect(Object.isFrozen(first.topology.slotKeys)).toBe(true);
    expect(first.profile.topologyToken).toBe(first.topology.token);
    expect(first.profile.topologySlotKeys).toBe(first.topology.slotKeys);
  });

  it("returns structured eight-attempt exhaustion and never a candidate below quality", () => {
    const primary = snapshot();
    const secondary = snapshot();
    for (const parent of [primary, secondary]) {
      parent.transforms = [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0, 0, 0],
        },
        {
          id: 1,
          position: [parent === primary ? 0.1 : 0.2, 0, 0],
          rotation: [parent === primary ? 0.1 : 0.2, 0, 0],
          scale: [0, 0, 0],
          colorIndex: parent === primary ? 0.1 : 0.2,
        },
      ];
    }
    const result = createEvolutionCrossoverCandidate(
      { snapshot: primary },
      { snapshot: secondary },
      REQUEST,
    );
    expect(result.accepted).toBe(false);
    if (result.accepted) return;
    expect(result.rejection).toMatchObject({ reason: "attempts-exhausted" });
    if (result.rejection.reason !== "attempts-exhausted") return;
    expect(result.rejection.attempts).toHaveLength(CROSSOVER_MAX_ATTEMPTS);
    expect(
      result.rejection.attempts.every(
        (failure) =>
          failure.reason === "quality-below-threshold" ||
          failure.reason === "copy",
      ),
    ).toBe(true);
    expect("candidate" in result).toBe(false);
  });

  it("retains the complete frozen neutral Surface result in lineage provenance", () => {
    const candidate = accepted(
      createEvolutionCrossoverCandidate(
        { snapshot: snapshot() },
        { snapshot: sibling() },
        { ...REQUEST, surfaceRequired: true },
      ),
    );
    expect(candidate.surfaceEligibility).toEqual({
      status: "eligible",
      note: null,
      kind: "ifs",
    });
    expect(candidate.profile.surfaceEligibility).toEqual(
      candidate.surfaceEligibility,
    );
    expect(candidate.profile.surfaceEligibility).toBe(
      candidate.surfaceEligibility,
    );
    expect(Object.isFrozen(candidate.profile.surfaceEligibility)).toBe(true);
  });

  it("applies capability-neutral Surface after quality and isolates later ordinals", () => {
    const primary = snapshot();
    const secondary = snapshot();
    for (const parent of [primary, secondary]) {
      // Repeating the healthy tetrahedron leaves its distribution intact but
      // exceeds every Surface tracer's bounded map representation exactly —
      // past the compute route's 48 there is no engine left, so the
      // capability-neutral gate refuses (the 24/48 split's own boundary;
      // 25..48 would be compute-only, still a document-level pass).
      const tetrahedron = sierpinskiTetrahedron();
      parent.transforms = Array.from(
        { length: SURFACE_COMPUTE_MAX_MAPS + 1 },
        (_, index) => ({
          ...structuredClone(tetrahedron[index % tetrahedron.length]),
          id: index,
        }),
      );
    }
    sibling(secondary);
    const unconstrained = createEvolutionCrossoverCandidate(
      { snapshot: primary },
      { snapshot: secondary },
      REQUEST,
    );
    expect(unconstrained.accepted).toBe(true);

    const laterRequest = { ...REQUEST, childOrdinal: 19 };
    const before = createEvolutionCrossoverCandidate(
      { snapshot: primary },
      { snapshot: secondary },
      laterRequest,
    );
    const rejected = createEvolutionCrossoverCandidate(
      { snapshot: primary },
      { snapshot: secondary },
      { ...REQUEST, surfaceRequired: true },
    );
    expect(rejected.accepted).toBe(false);
    if (
      !rejected.accepted &&
      rejected.rejection.reason === "attempts-exhausted"
    ) {
      expect(
        rejected.rejection.attempts.some(
          (failure) => failure.reason === "surface-incompatible",
        ),
      ).toBe(true);
    }
    const after = createEvolutionCrossoverCandidate(
      { snapshot: primary },
      { snapshot: secondary },
      laterRequest,
    );
    expect(after).toEqual(before);
  });

  const sceneOf = (preset: Preset): SceneSnapshot =>
    toSnapshot(presetLoadState(initialState(false), preset));

  it.each([
    "mandelbulbClassic",
    "mandelboxClassic",
    "hybridChainCube",
    // 4D
    "mandelboxBrick",
    "hybridChainQuaternion",
  ] as const)("breeds two of a shape that only Surface can show: %s", (id) => {
    const primary = sceneOf(id);
    const secondary = sceneOf(id);
    for (const map of secondary.transforms) {
      map.rotation = [map.rotation[0] + 0.2, map.rotation[1], map.rotation[2]];
      map.scale = map.scale.map((v) => v * 0.95) as typeof map.scale;
      map.colorIndex = 0.3;
    }
    const { snapshot: child } = accepted(
      createEvolutionCrossoverCandidate(
        { snapshot: primary },
        { snapshot: secondary },
        REQUEST,
      ),
    );
    expect(surfaceShows(child as SceneSnapshot)).toBe("alone");
  });

  it.each([
    "mengerCarve",
    "sphairaQuasisphere",
    // 4D
    "mengerCarve4",
    "sphairaOrb4",
  ] as const)("breeds two variations of %s, and never a copy", (id) => {
    const parents = [1, 2].map((childOrdinal) => {
      const result = createEvolutionMutationCandidate(sceneOf(id), {
        algorithmVersion: SEEDED_MUTATION_ALGORITHM_VERSION,
        nodeSeed: 5,
        childOrdinal,
      });
      if (!result.accepted) throw new Error(result.rejection.reason);
      return result.candidate.snapshot;
    });
    const blockOf = (scene: (typeof parents)[number]): string =>
      JSON.stringify(scene.mengerTwist ?? scene.sphairahedron);
    for (let childOrdinal = 0; childOrdinal < 20; childOrdinal++) {
      const { snapshot: child } = accepted(
        createEvolutionCrossoverCandidate(
          { snapshot: parents[0] },
          { snapshot: parents[1] },
          { ...REQUEST, childOrdinal },
        ),
      );
      expect(parents.map(blockOf)).not.toContain(blockOf(child));
    }
  });

  it("never breeds a copy of a parent, and refuses a pair that gives no other", () => {
    const [a, b] = [snapshot(), sibling()];
    const maps = [a, b].map(({ transforms }) => JSON.stringify(transforms));
    for (let childOrdinal = 0; childOrdinal < 40; childOrdinal++) {
      const { snapshot: child } = accepted(
        createEvolutionCrossoverCandidate(
          { snapshot: a },
          { snapshot: b },
          { ...REQUEST, childOrdinal },
        ),
      );
      expect(maps).not.toContain(JSON.stringify(child.transforms));
    }

    const twins = createEvolutionCrossoverCandidate(
      { snapshot: snapshot() },
      { snapshot: snapshot() },
      REQUEST,
    );
    expect(twins.accepted).toBe(false);
    if (twins.accepted || twins.rejection.reason !== "attempts-exhausted")
      return;
    expect(twins.rejection.attempts.map(({ reason }) => reason)).toEqual(
      Array.from({ length: CROSSOVER_MAX_ATTEMPTS }, () => "copy"),
    );
  });

  it("offers the next child when one is refused, and at last says why", () => {
    const children = evolutionCrossoverCandidates(
      { snapshot: snapshot() },
      { snapshot: sibling() },
      REQUEST,
    );
    const offered: number[] = [];
    let next = children.next();
    while (!next.done) {
      offered.push(next.value.profile.acceptedAttempt);
      next = children.next(`not number ${String(offered.length)}`);
    }
    expect(offered.length).toBeGreaterThan(1);
    expect(offered).toEqual([...new Set(offered)].sort((a, b) => a - b));
    const rejection = next.value;
    if (rejection.reason !== "attempts-exhausted")
      throw new Error(rejection.reason);
    expect(rejection.attempts).toHaveLength(CROSSOVER_MAX_ATTEMPTS);
    expect(
      rejection.attempts.filter(({ reason }) => reason === "refused-by-caller"),
    ).toEqual(
      offered.map((attempt, index) => ({
        attempt,
        reason: "refused-by-caller",
        detail: `not number ${String(index + 1)}`,
      })),
    );
  });

  it("preflights missing custom resources before any candidate attempt", () => {
    const id = `mesh-sha256-${"a".repeat(64)}` as const;
    const primary = snapshot();
    const secondary = snapshot();
    primary.transforms[0].emitter = {
      parts: [
        {
          primitive: { kind: "mesh", meshId: id },
          combine: "union",
        },
      ],
    };
    secondary.transforms[0].emitter = structuredClone(
      primary.transforms[0].emitter,
    );
    const result = createEvolutionCrossoverCandidate(
      { snapshot: primary },
      { snapshot: secondary },
      REQUEST,
      { availableResourceIds: new Set() },
    );
    expect(result).toMatchObject({
      accepted: false,
      rejection: {
        reason: "preflight-refusal",
        refusal: { code: "missing-resource", resourceId: id },
      },
    });
  });
});
