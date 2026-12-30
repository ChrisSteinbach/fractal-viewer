import { PRESET_NAMES, type Preset } from "../examples/presets-catalog";
import { presetLoadState } from "./preset-load";
import { initialState } from "./state-initial";
import type { AppState } from "./state-model";
import {
  planSurface,
  type SurfaceInstaller,
  type SurfaceMeans,
  type SurfaceOrder,
  type SurfacePlan,
} from "./surface-plan";

const WEBGPU: SurfaceMeans = {
  compute: true,
  computeForced: false,
  computeSupported: true,
  computeRefusal: null,
};
const WEBGL: SurfaceMeans = {
  ...WEBGPU,
  compute: false,
  computeSupported: false,
};

const scene = (preset: Preset, change: Partial<AppState> = {}): AppState => ({
  ...presetLoadState(initialState(true), preset),
  ...change,
});

const order = (
  doc: AppState,
  over: Partial<SurfaceOrder> = {},
): SurfaceOrder => ({
  doc,
  means: WEBGPU,
  glass: false,
  unasked: false,
  ...over,
});

function planOf(doc: AppState, over: Partial<SurfaceOrder> = {}): SurfacePlan {
  const plan = planSurface(order(doc, over));
  if ("refusal" in plan) throw new Error(plan.refusal);
  return plan;
}

function refusalOf(doc: AppState, over: Partial<SurfaceOrder> = {}) {
  const plan = planSurface(order(doc, over));
  if (!("refusal" in plan)) throw new Error("it would start");
  return plan;
}

/** What the scene is asked for. */
function installed(plan: SurfacePlan): string[] {
  const calls: string[] = [];
  const surface = new Proxy({} as SurfaceInstaller["surface"], {
    get: (_, name) => () => void calls.push(String(name)),
  });
  plan.install({ surface });
  return calls;
}

describe("what a Surface session draws", () => {
  it.each(["WebGPU", "WebGL"])(
    "is planned or refused with a reason for every preset on %s",
    (engine) => {
      const means = engine === "WebGPU" ? WEBGPU : WEBGL;
      for (const preset of PRESET_NAMES) {
        const plan = planSurface(order(scene(preset), { means }));
        if ("refusal" in plan) expect(plan.refusal).not.toBe("");
        else {
          expect(installed(plan)).toHaveLength(1);
          expect(plan.compute === null || engine === "WebGPU").toBe(true);
        }
      }
    },
  );

  it.each([
    ["menger", WEBGL, "setSurfaceSystem"],
    ["mandelboxKifs", WEBGPU, "enterSurfaceComputeSession"],
    ["pentatope", WEBGPU, "enterSurfaceCompute4Session"],
    ["pentatope", WEBGL, "setSurfaceSystem4"],
    ["mandelboxClassic", WEBGPU, "enterSurfaceComputeEscapeSession"],
    ["mandelboxClassic", WEBGL, "setEscapeSystem"],
    ["mandelbulbClassic", WEBGPU, "enterSurfaceComputeBulbSession"],
    ["mandelbulbClassic", WEBGL, "setBulbSystem"],
    ["mandelboxBrick", WEBGPU, "enterSurfaceComputeEscape4Session"],
    ["mengerCarve", WEBGPU, "enterSurfaceComputeMengerSession"],
    ["mengerCarve", WEBGL, "setMengerSystem"],
    ["mengerCarve4", WEBGPU, "enterSurfaceComputeMengerSession"],
    ["inversionPearls", WEBGPU, "enterSurfaceComputeSphereInversionSession"],
    ["inversionPearls", WEBGL, "setSphereInversionSystem"],
    ["sphairaOrb", WEBGPU, "enterSurfaceComputeSphairahedronSession"],
    ["sphairaOrb", WEBGL, "setSphairahedronSystem"],
  ] as const)("hands %s to its own tracer", (preset, means, entry) => {
    expect(installed(planOf(scene(preset), { means }))).toEqual([entry]);
  });

  it("draws a plain system on WebGL, with an empty-space grid", () => {
    const plan = planOf(scene("menger"));
    expect(plan.compute).toBeNull();
    expect(plan.grid).toMatchObject({ tiled: false });
    expect(plan.facts.webglDetail).toBeNull();
  });

  it("draws a plain system on WebGPU where the address or real light asks for it", () => {
    const forced = { ...WEBGPU, computeForced: true };
    expect(planOf(scene("menger"), { means: forced })).toMatchObject({
      compute: {},
      grid: null,
      facts: { computeForRealLight: false },
    });
    const { surface } = scene("menger");
    const lit = scene("menger", { surface: { ...surface, realLight: {} } });
    expect(planOf(lit)).toMatchObject({
      compute: {},
      facts: { computeForRealLight: true },
    });
  });

  it("says why folds are drawn on WebGL", () => {
    const { facts } = planOf(scene("mandelboxClassic"), {
      means: { ...WEBGL, computeSupported: true, computeRefusal: "failed" },
    });
    expect(facts.webglDetail).not.toBeNull();
  });
});

describe("what the camera shows of a scene just opened", () => {
  it("is all of a formula, whose cloud lies inside it", () => {
    const { framing, facts } = planOf(scene("mandelboxClassic"));
    expect(framing).toEqual({ ball: facts.forwardRadius });
    expect(facts.forwardRadius).toBeGreaterThan(1);
  });

  it("is one cell of an endless lattice", () => {
    const { tiling } = scene("mirroredLattice");
    const plan = planOf(scene("menger", { tiling }));
    expect(plan.framing).toMatchObject({ fourD: false });
    expect(plan.framing).toHaveProperty("cell");
    expect(plan.facts.latticePresentation).not.toBeNull();
  });

  it.each(["menger", "inversionPearls", "sphairaOrb"] as const)(
    "stays as the cloud framed it for %s",
    (preset) => {
      expect(planOf(scene(preset)).framing).toBeNull();
    },
  );
});

describe("the thickness of a 4D slice", () => {
  it.each([
    ["pentatope", true, null],
    ["swirlPentatope", false, "swirl"],
    ["mirroredLattice4", false, "tiling"],
    ["mandelboxBrick", false, null],
    ["mengerCarve4", false, "menger"],
    ["inversionVault4", false, "sphereInversion"],
    ["sphairaOrb4", false, "sphairahedron"],
  ] as const)("of %s: %s, for the reason %s", (preset, available, reason) => {
    const { facts, slabReason } = planOf(scene(preset));
    expect(facts.is4D).toBe(true);
    expect([facts.slabAvailable, slabReason]).toEqual([available, reason]);
  });
});

describe("the message for an empty first picture", () => {
  it.each([
    ["mandelboxClassic", "This fold"],
    ["foldChain", "This chain"],
    ["mandelboxBrick", "This 4D chain"],
    ["mandelbulbClassic", "This power"],
    ["inversionPearls", "This sphere-inversion scene"],
  ] as const)("names %s: %s", (preset, start) => {
    expect(planOf(scene(preset)).facts.blankNotice).toMatch(
      new RegExp(`^${start} rendered almost nothing`),
    );
  });

  it("is none for maps that contract, which always draw something", () => {
    expect(planOf(scene("menger")).facts.blankNotice).toBeNull();
  });
});

describe("a session that does not start", () => {
  it("passes on what the button would say", () => {
    expect(refusalOf(scene("barnsley"))).toEqual({
      refusal: "Surface is unavailable: map 1 is nearly flat (scale ≈ 0).",
      inPassing: false,
    });
  });

  it("does not make anybody wait for minutes who did not ask for it", () => {
    const onWebgl = { means: WEBGL };
    const slow = scene("mandelboxKifs");
    expect(refusalOf(slow, { ...onWebgl, unasked: true }).refusal).toMatch(
      /many minutes/,
    );
    expect(planOf(slow, onWebgl).compute).toBeNull();
  });

  it("has a balloon around what never ends", () => {
    const { tiling } = scene("mirroredLattice");
    const doc = scene("menger", { tiling, balloonEcho: true });
    expect(refusalOf(doc).refusal).toMatch(/^Lattice tiling is unavailable/);
  });

  it.each(["mengerCarve", "inversionPearls", "sphairaOrb"] as const)(
    "says in passing that %s takes no balloon",
    (preset) => {
      const doc = scene(preset, { balloonEcho: true });
      expect(refusalOf(doc).inPassing).toBe(true);
    },
  );

  it("is Glass without WebGPU", () => {
    const glass = { glass: true, means: WEBGL };
    expect(refusalOf(scene("glassPearls"), glass).refusal).toMatch(/WebGPU/);
  });
});

describe("the Glass button's exact spheres", () => {
  const spheres = (over: Partial<SurfaceOrder> = {}) =>
    planOf(scene("glassPearls"), over);

  it("bend light, which Surface leaves to Glass", () => {
    expect(spheres({ glass: true }).facts.opticsBackend).toBe(
      "sphereInversion",
    );
    expect(spheres().facts.opticsBackend).toBeUndefined();
  });

  it("leave out the balloon and the tiling of the scene", () => {
    const { tiling } = scene("mirroredLattice");
    const doc = scene("glassPearls", { tiling, balloonEcho: true });
    expect(planOf(doc, { glass: true }).compute).not.toBeNull();
  });
});
