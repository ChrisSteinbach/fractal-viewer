import { PRESET_FINALS, PRESET_SYMMETRIES } from "../examples/presets-tables";
import { presetTransforms } from "../examples/presets-catalog";
import type { Preset } from "../examples/presets-catalog";
import type { Transform } from "../shape/types";
import { initialState } from "./state-initial";
import type { AppState } from "./state-model";
import type { SurfaceBlockLegFlatCrossing } from "./surface-block-leg";
import {
  SurfaceLegFrames,
  isSurfaceLegFrame,
  surfaceLegForecast,
  surfaceLegForecastCopy,
  surfaceLegLaunch,
  surfaceLegSessionOf,
} from "./surface-leg-verdict";
import type {
  SurfaceLegEngine,
  SurfaceLegForecast,
  SurfaceLegForecastOptions,
  SurfaceLegRefusal,
} from "./surface-leg-verdict";

/** A document holding preset `p`'s system, every Surface extra off. */
function presetDoc(p: Preset): AppState {
  return {
    ...initialState(true),
    transforms: presetTransforms(p),
    finalTransform: PRESET_FINALS[p]?.() ?? undefined,
    symmetry: PRESET_SYMMETRIES[p] ?? { order: 1, plane: "xy" },
  };
}

/** `doc` with map `index` replaced by `edit` of it. */
function withMap(
  doc: AppState,
  index: number,
  edit: (t: Transform) => Transform,
): AppState {
  return {
    ...doc,
    transforms: doc.transforms.map((t, i) => (i === index ? edit(t) : t)),
  };
}

/** `doc` with every map moved by `dx`: an authoring edit of a keyframe. */
function moved(doc: AppState, dx: number): AppState {
  return {
    ...doc,
    transforms: doc.transforms.map((t) => ({
      ...t,
      position: [t.position[0] + dx, t.position[1], t.position[2]],
    })),
  };
}

/** The session's choice for the fixtures: compute wherever
 * the session runs on it, given availability. */
function options(
  computeAvailable: boolean,
  engine: SurfaceLegEngine = computeAvailable ? "compute" : "webgl",
): SurfaceLegForecastOptions {
  return {
    computeAvailable,
    frames: new SurfaceLegFrames(16),
    engineOf: () => engine,
  };
}

/** The panel's word count (`ui-copy-budget.test.ts`'s rule): a word holds
 * a letter or a digit, so standing punctuation is not one. */
function wordCount(text: string): number {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
}

describe("surfaceLegForecast", () => {
  it("morphs an edit of an affine IFS in place on compute", () => {
    const from = presetDoc("default");

    const forecast = surfaceLegForecast(from, moved(from, 0.05), options(true));

    expect(forecast).toEqual({ outcome: "in-place" });
  });

  it("morphs an edit of an affine IFS in place on WebGL", () => {
    const from = presetDoc("default");

    const forecast = surfaceLegForecast(
      from,
      moved(from, 0.05),
      options(false),
    );

    expect(forecast).toEqual({ outcome: "in-place" });
  });

  it.each([
    ["compute", true],
    ["WebGL", false],
  ] as const)(
    "morphs a Mandelbulb's chain twist in place on %s",
    (_engine, computeAvailable) => {
      const from: AppState = {
        ...presetDoc("mandelbulbClassic"),
        chainTwist: { rotation: [0.4, 0, 0] },
      };
      const to: AppState = { ...from, chainTwist: { rotation: [1.1, 0, 0] } };

      const forecast = surfaceLegForecast(from, to, options(computeAvailable));

      expect(forecast).toEqual({ outcome: "in-place" });
    },
  );

  it.each([
    ["a Menger carve's twist in place on compute", true, {}],
    ["a Menger carve's twist in place on WebGL", false, {}],
    [
      "a 4D Menger carve's twist in place on compute",
      true,
      { w: { rotation: { xw: 0.4 } } },
    ],
  ] as const)("morphs %s", (_, computeAvailable, w) => {
    const from: AppState = { ...presetDoc("default"), mengerTwist: { ...w } };
    const to: AppState = {
      ...from,
      mengerTwist: { ...w, rotation: [0.3, 0.8, 0] },
    };

    const forecast = surfaceLegForecast(from, to, options(computeAvailable));

    expect(forecast).toEqual({ outcome: "in-place" });
  });

  it("names the dimension when a Menger carve turns 4D", () => {
    const from: AppState = { ...presetDoc("default"), mengerTwist: {} };
    const to: AppState = {
      ...from,
      mengerTwist: { w: { rotation: { xw: 0.4 } } },
    };

    const forecast = surfaceLegForecast(from, to, options(true));

    expect(surfaceLegForecastCopy(forecast, "row").text).toBe(
      "Fades out and in: the Surface kind changes (Menger carve to 4D Menger carve). Keep one kind.",
    );
  });

  it("morphs an edit of a 4D IFS in place", () => {
    const from = presetDoc("pentatope");

    const forecast = surfaceLegForecast(from, moved(from, 0.05), options(true));

    expect(forecast).toEqual({ outcome: "in-place" });
  });

  it("dips a mirror flip through the backdrop, naming the map and the scale", () => {
    // The owner's first timeline: map 1's Y scale 0.5 mirrored to -0.5.
    const from = withMap(presetDoc("default"), 0, (t) => ({
      ...t,
      scale: [t.scale[0], 0.5, t.scale[2]],
    }));
    const to = withMap(from, 0, (t) => ({
      ...t,
      scale: [t.scale[0], -0.5, t.scale[2]],
    }));

    const forecast = surfaceLegForecast(from, to, options(true));

    expect(forecast).toMatchObject({
      outcome: "dips",
      refusal: { code: "flat", flat: [{ map: 0, part: "y" }] },
    });
    expect(surfaceLegForecastCopy(forecast, "row")).toEqual({
      tone: "warn",
      text: "Fades out and in: map 1 flattens mid-morph as its Y scale changes sign. Keep each sign.",
    });
  });

  it("dips a 4D map's W scale flip through the backdrop", () => {
    const base = presetDoc("pentatope");
    const withW = (scale: number): AppState =>
      withMap(base, 0, (t) => ({ ...t, w: { ...t.w, scale } }));

    const forecast = surfaceLegForecast(withW(0.5), withW(-0.6), options(true));

    expect(forecast).toMatchObject({
      outcome: "dips",
      refusal: { code: "flat", flat: [{ map: 0, part: "w" }] },
    });
  });

  it("enters a fold that appears mid-leg on compute", () => {
    const from = presetDoc("sierpinski");
    const to: AppState = {
      ...from,
      transforms: from.transforms.map((t) => ({
        ...t,
        variations: [{ type: "boxfold", weight: 1, boxLimit: 0.55 }],
      })),
    };

    const forecast = surfaceLegForecast(from, to, options(true));

    expect(forecast).toMatchObject({ outcome: "enters", landing: null });
  });

  it("dips a fold that appears mid-leg on WebGL", () => {
    const from = presetDoc("sierpinski");
    const to: AppState = {
      ...from,
      transforms: from.transforms.map((t) => ({
        ...t,
        variations: [{ type: "boxfold", weight: 1, boxLimit: 0.55 }],
      })),
    };

    const forecast = surfaceLegForecast(from, to, options(false));

    expect(forecast).toMatchObject({
      outcome: "dips",
      refusal: { code: "webglEntry" },
    });
  });

  it.each([
    ["default", true],
    ["default", false],
    ["pentatope", true],
    ["pentatope", false],
  ] as const)(
    "fades a %s map from a never-edited opacity without a jump (WebGPU: %s)",
    (preset, computeAvailable) => {
      const from = presetDoc(preset);
      const to = withMap(from, 1, (t) => ({ ...t, opacity: 0.4 }));

      expect(
        surfaceLegForecast(from, to, options(computeAvailable)),
      ).toMatchObject({ outcome: "enters", landing: null });
      expect(
        surfaceLegForecast(to, from, options(computeAvailable)),
      ).toMatchObject({ outcome: "lands" });
    },
  );

  it("morphs a retiring fold, then re-renders on its fold-free arrival", () => {
    const to = presetDoc("sierpinski");
    const from: AppState = {
      ...to,
      transforms: to.transforms.map((t) => ({
        ...t,
        variations: [{ type: "boxfold", weight: 1, boxLimit: 0.55 }],
      })),
    };

    const forecast = surfaceLegForecast(from, to, options(true));

    expect(forecast).toMatchObject({ outcome: "lands" });
  });

  it("dips a sphere-inversion scene, by design", () => {
    const from: AppState = {
      ...presetDoc("default"),
      sphereInversion: {
        spheres: [],
      } as unknown as AppState["sphereInversion"],
    };

    const forecast = surfaceLegForecast(from, moved(from, 0.05), options(true));

    expect(forecast).toMatchObject({
      outcome: "dips",
      refusal: { code: "subject", subject: "sphere-inversion" },
    });
    expect(surfaceLegForecastCopy(forecast, "row").text).toBe(
      "Fades out and in: sphere inversion scenes never morph in Surface.",
    );
  });

  it("dips a tiled keyframe", () => {
    const from = presetDoc("default");
    const to: AppState = {
      ...moved(from, 0.05),
      tiling: { kind: "cubic" } as unknown as AppState["tiling"],
    };

    const forecast = surfaceLegForecast(from, to, options(true));

    expect(forecast).toMatchObject({
      outcome: "dips",
      refusal: { code: "tiling" },
    });
  });

  it("morphs into real light, and out of it, in place on compute", () => {
    const plain = presetDoc("default");
    const lit: AppState = {
      ...moved(plain, 0.05),
      surface: { ...plain.surface, realLight: {} },
    };

    expect(surfaceLegForecast(plain, lit, options(true))).toEqual({
      outcome: "in-place",
    });
    expect(surfaceLegForecast(lit, plain, options(true))).toEqual({
      outcome: "in-place",
    });
  });

  it("enters WebGPU for a leg into real light that WebGL sets out on", () => {
    const from = presetDoc("default");
    const to: AppState = {
      ...moved(from, 0.05),
      surface: { ...from.surface, realLight: {} },
    };
    const engines: SurfaceLegForecastOptions = {
      ...options(true),
      engineOf: (_session, _frame, doc) =>
        doc.surface.realLight === undefined ? "webgl" : "compute",
    };

    expect(surfaceLegForecast(from, to, engines)).toMatchObject({
      outcome: "enters",
      landing: null,
    });
    expect(surfaceLegForecast(to, from, engines)).toEqual({
      outcome: "in-place",
    });
  });

  it("dips a floor switched on at one keyframe", () => {
    const from = presetDoc("default");
    const to: AppState = { ...moved(from, 0.05), groundPlane: true };

    const forecast = surfaceLegForecast(from, to, options(true));

    expect(forecast).toMatchObject({
      outcome: "dips",
      refusal: { code: "fixed", field: "floor" },
    });
  });
});

describe("surfaceLegLaunch", () => {
  it("refuses a session that cannot swap in place, after the admission's rules", () => {
    const from = presetDoc("default");

    const launch = surfaceLegLaunch(from, moved(from, 0.05), {
      computeAvailable: true,
      engine: () => "compute",
      session: null,
      endFrame: () => {
        throw new Error("no frame without a session");
      },
      liveMaterials: () => null,
      pathProgram: () => null,
    });

    expect(launch).toMatchObject({
      admitted: false,
      refusal: { code: "session" },
    });
  });

  it("refuses a live wire whose gates the arrival does not share", () => {
    const from = presetDoc("default");
    const session = surfaceLegSessionOf(from, true)!;
    const frames = new SurfaceLegFrames(4);

    const launch = surfaceLegLaunch(from, moved(from, 0.05), {
      computeAvailable: true,
      engine: () => "compute",
      session,
      endFrame: (s, end) =>
        frames.end(
          s,
          end === "departure"
            ? { ...from, finalTransform: from.finalTransform ?? null }
            : {
                ...moved(from, 0.05),
                finalTransform: from.finalTransform ?? null,
              },
        ),
      liveMaterials: () =>
        ({
          finish: true,
          pattern: false,
          optics: false,
        }) as never,
      pathProgram: () => null,
    });

    expect(launch).toMatchObject({
      admitted: false,
      refusal: { code: "materials", from: "finish", to: "classic" },
    });
  });

  it("enters the program change a set path's check reports, on compute", () => {
    const from = presetDoc("sierpinski");
    const to: AppState = {
      ...from,
      transforms: [...from.transforms, { ...from.transforms[0], id: 99 }],
    };
    const frames = new SurfaceLegFrames(4);
    const session = surfaceLegSessionOf(from, true)!;

    const launch = surfaceLegLaunch(from, to, {
      computeAvailable: true,
      engine: () => "compute",
      session,
      endFrame: (s, end) =>
        frames.end(s, {
          transforms: (end === "departure" ? from : to).transforms,
          finalTransform: null,
          symmetry: from.symmetry,
        }),
      liveMaterials: (departure) => departure.materials,
      pathProgram: () => ({ program: "the kernel changes" }),
    });

    expect(launch).toMatchObject({
      admitted: true,
      enter: "the kernel changes",
    });
  });
});

describe("SurfaceLegFrames", () => {
  it("builds a keyframe's frame once", () => {
    const doc = presetDoc("default");
    const session = surfaceLegSessionOf(doc, true)!;
    const frames = new SurfaceLegFrames(4);
    const system = {
      transforms: doc.transforms,
      finalTransform: null,
      symmetry: doc.symmetry,
    };

    const first = frames.end(session, system);
    const again = frames.end(session, { ...system });

    expect(isSurfaceLegFrame(first)).toBe(true);
    expect(again).toBe(first);
  });

  it("forgets the least recently used frame past its capacity", () => {
    const doc = presetDoc("default");
    const session = surfaceLegSessionOf(doc, true)!;
    const frames = new SurfaceLegFrames(1);
    const system = (dx: number) => ({
      transforms: moved(doc, dx).transforms,
      finalTransform: null,
      symmetry: doc.symmetry,
    });

    const first = frames.end(session, system(0));
    frames.end(session, system(0.05));

    expect(frames.end(session, system(0))).not.toBe(first);
  });
});

describe("surfaceLegForecastCopy", () => {
  const crossing = (
    map: number | "final",
    part: SurfaceBlockLegFlatCrossing["part"],
  ): SurfaceBlockLegFlatCrossing => ({ map, part, t: 0.5 });

  /** Every refusal the launch can make, at its longest wording. */
  const refusals: SurfaceLegRefusal[] = [
    { code: "subject", subject: "sphere-inversion", reason: "" },
    { code: "subject", subject: "sphairahedron", reason: "" },
    ...(
      ["schedule", "balloon", "floor", "lighting", "carveLevels"] as const
    ).map((field): SurfaceLegRefusal => ({ code: "fixed", field, reason: "" })),
    ...(["x", "y", "z", "w", "post", "postW", "fold"] as const).flatMap(
      (part): SurfaceLegRefusal[] => [
        { code: "flat", flat: [crossing(0, part)], reason: "" },
        { code: "flat", flat: [crossing("final", part)], reason: "" },
        {
          code: "flat",
          flat: [
            crossing(10, part),
            crossing(11, part),
            crossing("final", part),
          ],
          reason: "",
        },
        {
          code: "flat",
          flat: [crossing(10, part), crossing(11, part)],
          reason: "",
        },
      ],
    ),
    ...(["departure", "arrival", "path"] as const).map(
      (at): SurfaceLegRefusal => ({ code: "route", at, note: "", reason: "" }),
    ),
    { code: "kind", from: "escape4", to: "sphereInversion4", reason: "" },
    { code: "kind", from: "menger", to: "menger4", reason: "" },
    { code: "sessionKind", from: "escape4", to: "sphairahedron4", reason: "" },
    { code: "records", from: 4, to: 5, reason: "" },
    { code: "program", reason: "" },
    { code: "tiling", reason: "" },
    { code: "trap", reason: "" },
    { code: "session", reason: "" },
    ...(["departure", "arrival", "path"] as const).map(
      (at): SurfaceLegRefusal => ({
        code: "estimator",
        at,
        detail: "",
        reason: "",
      }),
    ),
    { code: "materials", from: "finish+pattern", to: "classic", reason: "" },
    { code: "webglEntry", program: "", reason: "" },
  ];
  const forecasts: SurfaceLegForecast[] = [
    { outcome: "in-place" },
    { outcome: "enters", program: "", landing: null },
    { outcome: "enters", program: "", landing: "" },
    { outcome: "lands", program: "" },
    { outcome: "jumps", program: "" },
    ...refusals.map((refusal): SurfaceLegForecast => ({
      outcome: "dips",
      refusal,
    })),
  ];

  it.each(
    forecasts.flatMap((f) => [[f, "row"] as const, [f, "next"] as const]),
  )(
    "keeps %j's %s line within the panel's 24-word note budget",
    (forecast, where) => {
      const { text } = surfaceLegForecastCopy(forecast, where);

      expect(wordCount(text)).toBeLessThanOrEqual(24);
    },
  );

  it("warns exactly when the leg leaves Surface", () => {
    const tones = forecasts.map((f) => [
      f.outcome,
      surfaceLegForecastCopy(f, "row").tone,
    ]);

    for (const [outcome, tone] of tones) {
      expect(tone).toBe(
        outcome === "dips" || outcome === "jumps" ? "warn" : "ok",
      );
    }
  });

  it("speaks of the next leg on the live line", () => {
    const copy = surfaceLegForecastCopy({ outcome: "in-place" }, "next");

    expect(copy.text).toBe("Next leg morphs in Surface.");
  });

  it("names a multi-map flip by count, and the final transform by name", () => {
    const forecast: SurfaceLegForecast = {
      outcome: "dips",
      refusal: {
        code: "flat",
        flat: [
          crossing(0, "y"),
          crossing(1, "y"),
          crossing(2, "y"),
          crossing("final", "y"),
        ],
        reason: "",
      },
    };

    expect(surfaceLegForecastCopy(forecast, "row").text).toBe(
      "Fades out and in: 3 maps and the final transform flatten mid-morph as their Y scales change sign. Keep each sign.",
    );
  });
});
