import {
  PRESET_SPHAIRAHEDRONS,
  PRESET_SPHERE_INVERSIONS,
} from "../fractal/presets";
import {
  newSurfaceSession,
  noSurfaceSession,
  surfaceBlockText,
} from "./surface-session-facts";

describe("what a Surface session decides at its start", () => {
  it("does not reach the next session", () => {
    const spheres = newSurfaceSession({});
    Object.assign(spheres, {
      is4D: true,
      slabAvailable: false,
      blockKind: "escape4",
      latticePresentation: {},
      forwardRadius: 2,
      opticsBackend: "sphereInversion",
      computeForRealLight: true,
      realLightFailed: true,
      webglDetail: "compute failed",
      blankNotice: () => {},
    });

    expect(newSurfaceSession({})).toEqual({
      is4D: false,
      slabAvailable: true,
      blockKind: null,
      sphereInversionBlock: "null",
      sphairahedronBlock: "null",
      sphereInversion: null,
      sphairahedron: null,
      latticePresentation: null,
      forwardRadius: null,
      opticsBackend: undefined,
      computeForRealLight: false,
      realLightFailed: false,
      webglDetail: null,
      blankNotice: null,
    });
  });

  it("is nothing once the session has ended", () => {
    expect(noSurfaceSession()).toEqual(newSurfaceSession({}));
  });

  it("tells an edited subject block from the one it was entered with", () => {
    const [spheres] = Object.values(PRESET_SPHERE_INVERSIONS);
    const [solid] = Object.values(PRESET_SPHAIRAHEDRONS);
    const scene = { sphereInversion: spheres(), sphairahedron: solid() };
    const session = newSurfaceSession(scene);

    expect(surfaceBlockText(spheres())).toBe(session.sphereInversionBlock);
    expect(surfaceBlockText(solid())).toBe(session.sphairahedronBlock);
    expect(surfaceBlockText({ ...scene.sphereInversion, depth: 1 })).not.toBe(
      session.sphereInversionBlock,
    );
    expect(surfaceBlockText(undefined)).not.toBe(session.sphairahedronBlock);
  });
});
