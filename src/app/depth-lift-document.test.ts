import { encodeFlameFile } from "./flame-file-export";
import { decodeScene, encodeScene } from "./persist";
import { toSnapshot } from "./scene-snapshot";
import { initialState } from "./state-initial";
import { setDepthLift } from "./state-composition";
import { systemIsNonFlat } from "./state-view";
import { displayedIsNonFlat } from "./on-screen";
import { classifyTransformEdit } from "./transform-edit-effects";

describe("depth lift — document", () => {
  it("round-trips through the share link", () => {
    const state = setDepthLift(initialState(false), { z: 0.5, w: -1.25 });
    const decoded = decodeScene(encodeScene(toSnapshot(state)));
    expect(decoded?.depthLift).toEqual({ z: 0.5, w: -1.25 });
  });

  it("encodes an all-zero lift exactly like no lift", () => {
    const plain = initialState(false);
    const zeroed = { ...plain, depthLift: { z: 0, w: 0 } };
    expect(encodeScene(toSnapshot(zeroed))).toBe(
      encodeScene(toSnapshot(plain)),
    );
  });

  it("decodes a malformed block to absence", () => {
    const state = setDepthLift(initialState(false), { z: 1, w: 0 });
    const raw = encodeScene(toSnapshot(state));
    const payload = JSON.parse(
      Buffer.from(raw.slice(3), "base64url").toString("utf8"),
    ) as Record<string, unknown>;
    payload.depthLift = { z: "deep" };
    const tampered =
      "v1=" + Buffer.from(JSON.stringify(payload)).toString("base64url");
    expect(decodeScene(tampered)?.depthLift).toBeUndefined();
  });

  it("removes the block when both amounts return to zero", () => {
    const lifted = setDepthLift(initialState(false), { z: 1, w: 0 });
    expect(setDepthLift(lifted, { z: 0, w: 0 }).depthLift).toBeUndefined();
  });

  it("makes a flat system 4D with a w amount", () => {
    const state = setDepthLift(initialState(false), { z: 0, w: 1 });
    expect(systemIsNonFlat(state)).toBe(true);
  });

  it("keeps a flat system 3D with only a z amount", () => {
    const state = setDepthLift(initialState(false), { z: 1, w: 0 });
    expect(systemIsNonFlat(state)).toBe(false);
  });

  it("leaves Surface's dimension to the transforms", () => {
    const state = {
      ...setDepthLift(initialState(false), { z: 0, w: 1 }),
      renderMode: "surface" as const,
    };
    expect(displayedIsNonFlat(state)).toBe(false);
  });

  it("classifies a lift change as a geometry edit", () => {
    const base = initialState(false);
    const previous = {
      transforms: base.transforms,
      symmetry: base.symmetry,
    };
    const next = { ...previous, depthLift: { z: 1 } };
    expect(classifyTransformEdit(previous, next).geometry).toBe(true);
  });

  it("warns that a .flame export drops the lift", () => {
    const state = setDepthLift(initialState(false), { z: 1, w: 0 });
    const { warnings } = encodeFlameFile(toSnapshot(state), "lifted");
    expect(warnings.some((w) => w.includes("depth lift"))).toBe(true);
  });
});

describe("depth lift inflate — document", () => {
  it("round-trips the inflate tilts through the share link", () => {
    const state = setDepthLift(initialState(false), {
      inflateZ: 0.4,
      inflateW: -0.25,
    });
    const decoded = decodeScene(encodeScene(toSnapshot(state)));
    expect(decoded?.depthLift).toEqual({ inflateZ: 0.4, inflateW: -0.25 });
  });

  it("makes a flat system 4D with a w inflate", () => {
    const state = setDepthLift(initialState(false), { inflateW: 0.3 });
    expect(systemIsNonFlat(state)).toBe(true);
  });

  it("warns that a .flame export drops the inflate", () => {
    const state = setDepthLift(initialState(false), { inflateZ: 0.5 });
    const { warnings } = encodeFlameFile(toSnapshot(state), "inflated");
    expect(warnings.some((w) => w.startsWith("Inflate"))).toBe(true);
  });
});
