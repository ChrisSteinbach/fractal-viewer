/**
 * What a Surface session decides when it starts and holds until it ends:
 * which kind of object it draws, and what follows from that for the panel,
 * the camera, the engine and the messages.
 *
 * Every start begins with a new record ({@link newSurfaceSession}), and the
 * end puts {@link noSurfaceSession} in its place, so nothing of one session
 * can reach the next. These used to be variables side by side, which each
 * start had to clear by hand, and one was forgotten: after a scene of glass
 * spheres every later session still counted as glass, and a scene with placed
 * lights was compiled without them and never drew.
 */
import type { ResolvedLatticePresentation } from "../shape/lattice-march";
import type { SphairahedronConstruction } from "../shape/sphairahedron-geometry";
import type { SphereInversionConstruction } from "../shape/sphere-inversion";
import type { AppState } from "./state-model";
import type { SurfaceBlockKind } from "./surface-block-frame";

export interface SurfaceSessionFacts {
  /** The session draws a 4D object, through the live rotor and slice. */
  is4D: boolean;
  /** False where a 4D session cannot take a slab at all (a swirl lens, a
   * condensation, the lattice, a forward orbit, a subject block): the view
   * then holds the slice's thickness at 0, and the panel rests the row beside
   * its reason. */
  slabAvailable: boolean;
  /** The kind of session a continuous-motion block can swap a system into
   * (surface-block-frame.ts), or null. */
  blockKind: SurfaceBlockKind | null;
  /** The subject block the session was entered with, as the document writes
   * it. Its construction is fixed when the session starts, so an edit to the
   * block starts the session again; the start notes the new block, and cannot
   * set that off a second time. */
  readonly sphereInversionBlock: string;
  readonly sphairahedronBlock: string;
  /** The construction itself, for the kinds that have one. */
  sphereInversion: SphereInversionConstruction | null;
  sphairahedron: SphairahedronConstruction | null;
  /** How the endless lattice fades out, where the session draws one. */
  latticePresentation: ResolvedLatticePresentation | null;
  /** A forward session's object is a ball about the origin of this radius.
   * Null for every other kind. */
  forwardRadius: number | null;
  /** The exact spheres' light transport, where the session bends light. */
  opticsBackend: "sphereInversion" | undefined;
  /** Without real light this session would run on WebGL. */
  computeForRealLight: boolean;
  /** Real light broke down on this session's graphics card. */
  realLightFailed: boolean;
  /** Why the session runs on WebGL where WebGPU would have been its home, for
   * the progress row. Null where WebGL is the natural engine. */
  webglDetail: string | null;
  /** The 3D sphere-inversion finish limit, when it affects this picture. */
  webglFinishNotice: string | null;
  /** What to say if the session's first finished picture is empty. Null for
   * maps that contract, whose attractor is never empty. */
  blankNotice: string | null;
}

/** A session on this scene that has not decided anything yet. */
export function newSurfaceSession(
  scene: Pick<AppState, "sphereInversion" | "sphairahedron">,
): SurfaceSessionFacts {
  return {
    is4D: false,
    slabAvailable: true,
    blockKind: null,
    sphereInversionBlock: blockText(scene.sphereInversion),
    sphairahedronBlock: blockText(scene.sphairahedron),
    sphereInversion: null,
    sphairahedron: null,
    latticePresentation: null,
    forwardRadius: null,
    opticsBackend: undefined,
    computeForRealLight: false,
    realLightFailed: false,
    webglDetail: null,
    webglFinishNotice: null,
    blankNotice: null,
  };
}

/** What holds while no session runs. */
export function noSurfaceSession(): SurfaceSessionFacts {
  return newSurfaceSession({});
}

/** Whether the session draws the subject block that the scene has now. */
export function drawsBlocksOf(
  session: SurfaceSessionFacts,
  scene: Pick<AppState, "sphereInversion" | "sphairahedron">,
): boolean {
  return (
    blockText(scene.sphereInversion) === session.sphereInversionBlock &&
    blockText(scene.sphairahedron) === session.sphairahedronBlock
  );
}

const blockText = (block: object | undefined): string =>
  JSON.stringify(block ?? null);
