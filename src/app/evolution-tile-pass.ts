/**
 * One generation pass of the Evolution Lab: up to one child per tile, one try
 * per frame, until the tiles are full, the family is, or the pass stops being
 * the Lab's work.
 */
import {
  MUTATION_DOMAINS,
  SEEDED_MUTATION_ALGORITHM_VERSION,
} from "../fractal/mutate-streams";
import type { MutationDomain } from "../fractal/mutate-streams";
import {
  createEvolutionMutationCandidate,
  type EvolutionMutationCandidateResult,
} from "./evolution-candidate";
import type { ImmutableSceneSnapshot, SceneSnapshot } from "./scene-snapshot";
import {
  decideEvolutionMutationAttempt,
  evolutionChildOrdinal,
} from "./evolution-generation";
import { emptyTileReason, type EmptyTileRefusal } from "./evolution-lab-view";
import { evaluateEvolutionSurfaceAdmission } from "./evolution-surface-constraint";

export type MadeChild = EvolutionMutationCandidateResult & { accepted: true };

export interface TilePass {
  tiles: number;
  attemptsPerTile: number;
  parent: { snapshot: ImmutableSceneSnapshot; seed: number };
  /** The pass's first child ordinal. */
  base: number;
  lockedDomains: ReadonlySet<MutationDomain>;
  /** Whether every child has to be one that Surface can draw. */
  surfaceOnly: boolean;
  nextFrame: (step: () => void) => void;
  /** Whether the pass is still the Lab's work. */
  current: () => boolean;
  /** Why a child does not morph, or null when it does; null when children
   * need not morph. */
  whyNoMorph:
    ((child: ImmutableSceneSnapshot) => Promise<string | null>) | null;
  /** Keep and show a child. Returns why no further one can be kept. */
  keep: (tile: number, made: MadeChild) => string | null;
  unavailable: (tile: number, reason: string) => void;
  finish: (status: string) => void;
}

export function runTilePass(pass: TilePass): void {
  const lockedDomains = MUTATION_DOMAINS.filter((domain) =>
    pass.lockedDomains.has(domain),
  );
  let tile = 0;
  let kept = 0;
  /** What was wrong with each try for the tile so far. */
  let refusals: EmptyTileRefusal[] = [];
  let unmorphed: string | null = null;
  const step = async (): Promise<void> => {
    if (!pass.current()) return;
    const attempt = refusals.length;
    const made = createEvolutionMutationCandidate(
      pass.parent.snapshot as SceneSnapshot,
      {
        algorithmVersion: SEEDED_MUTATION_ALGORITHM_VERSION,
        nodeSeed: pass.parent.seed,
        childOrdinal: evolutionChildOrdinal(
          pass.base,
          tile,
          attempt,
          pass.attemptsPerTile,
        ),
        profile: { wildcard: tile === pass.tiles - 1, lockedDomains },
      },
    );
    let refusal: EmptyTileRefusal | null = null;
    if (!made.accepted) {
      refusal = made.rejection.reason;
    } else if (
      !evaluateEvolutionSurfaceAdmission(
        made.candidate.snapshot as unknown as SceneSnapshot,
        pass.surfaceOnly,
      ).admitted
    ) {
      refusal = "surface-incompatible";
    } else if (pass.whyNoMorph !== null) {
      const why = await pass.whyNoMorph(made.candidate.snapshot);
      if (!pass.current()) return;
      if (why !== null) {
        refusal = "no-morph";
        unmorphed = why;
      }
    }
    if (refusal !== null) refusals.push(refusal);
    const decision = decideEvolutionMutationAttempt(
      attempt,
      pass.attemptsPerTile,
      made.accepted ? made : null,
      refusal === null,
    );
    if (decision.kind === "retry") {
      pass.nextFrame(() => void step());
      return;
    }
    if (decision.kind === "admit") {
      const full = pass.keep(tile, decision.candidate);
      if (full !== null) {
        pass.finish(full);
        return;
      }
      kept += 1;
    } else {
      pass.unavailable(
        tile,
        emptyTileReason(refusals, lockedDomains.length > 0),
      );
    }
    tile += 1;
    refusals = [];
    if (tile < pass.tiles) pass.nextFrame(() => void step());
    else
      pass.finish(
        unmorphed !== null && kept === 0
          ? unmorphed
          : "Eight-child generation pass complete.",
      );
  };
  pass.nextFrame(() => void step());
}
