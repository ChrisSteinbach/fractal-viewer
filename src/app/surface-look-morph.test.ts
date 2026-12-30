import { buildPaletteLUT } from "../fractal/palette";
import { resolveFloorPentagrid } from "../fractal/pentagrid-floor";
import { realLightLensBlur } from "../fractal/real-light";
import {
  cloneSurfaceLighting,
  DEFAULT_SURFACE_LIGHTING,
} from "../fractal/surface-lighting";
import type { SurfaceLighting } from "../fractal/surface-lighting";
import type { Vec3 } from "../fractal/vec";
import { initialState } from "./state-initial";
import type { AppState } from "./state-model";
import type { SurfaceParams } from "./surface-params";
import { surfaceLookMorph, surfaceLookOf } from "./surface-look-morph";

/** A fresh document with `overrides` on top and `surface` merged into its
 * SurfaceParams. */
function stateWith(
  overrides: Partial<AppState> = {},
  surface: Partial<SurfaceParams> = {},
): AppState {
  const base = initialState(false);
  return { ...base, ...overrides, surface: { ...base.surface, ...surface } };
}

/** Two shapes with their middle at the origin. */
const AT_ORIGIN: [Vec3, Vec3] = [
  [0, 0, 0],
  [0, 0, 0],
];

/** The default two-light rig with light 0 edited. */
function rigWith(edit: Partial<SurfaceLighting["lights"][0]>): SurfaceLighting {
  const rig = cloneSurfaceLighting(DEFAULT_SURFACE_LIGHTING);
  rig.lights[0] = { ...rig.lights[0], ...edit };
  return rig;
}

describe("surfaceLookMorph endpoints", () => {
  it("returns each endpoint by reference, and past them", () => {
    const from = surfaceLookOf(stateWith({}, { ambient: 0 }));
    const to = surfaceLookOf(stateWith({}, { ambient: 1 }));
    const look = surfaceLookMorph(from, to, AT_ORIGIN);

    expect(look(0)).toBe(from);
    expect(look(-0.5)).toBe(from);
    expect(look(1)).toBe(to);
    expect(look(1.5)).toBe(to);
  });
});

describe("surfaceLookMorph numbers", () => {
  it("lerps the light, the environment, color speed and the floor's scale", () => {
    const from = surfaceLookOf(
      stateWith(
        {},
        {
          lightElevation: 10,
          ambient: 0,
          envLight: 0,
          colorSpeed: 0,
          floorTileScale: 0.2,
          floorEmission: 0,
        },
      ),
    );
    const to = surfaceLookOf(
      stateWith(
        {},
        {
          lightElevation: 50,
          ambient: 1,
          envLight: 1,
          colorSpeed: 1,
          floorTileScale: 1,
          floorEmission: 2,
        },
      ),
    );

    const quarter = surfaceLookMorph(from, to, AT_ORIGIN)(0.25).surface;

    expect(quarter.lightElevation).toBeCloseTo(20, 12);
    expect(quarter.ambient).toBeCloseTo(0.25, 12);
    expect(quarter.envLight).toBeCloseTo(0.25, 12);
    expect(quarter.colorSpeed).toBeCloseTo(0.25, 12);
    expect(quarter.floorTileScale).toBeCloseTo(0.4, 12);
    expect(quarter.floorEmission).toBeCloseTo(0.5, 12);
  });

  it("turns the light's azimuth the short way round", () => {
    const from = surfaceLookOf(stateWith({}, { lightAzimuth: 170 }));
    const to = surfaceLookOf(stateWith({}, { lightAzimuth: -170 }));

    // 170 -> -170 is +20 through 180, so a quarter of the way is 175; the
    // raw numeric lerp would swing back through 85.
    expect(
      surfaceLookMorph(from, to, AT_ORIGIN)(0.25).surface.lightAzimuth,
    ).toBeCloseTo(175, 9);
  });

  it("wraps the azimuth back into the panel's range past 180", () => {
    const from = surfaceLookOf(stateWith({}, { lightAzimuth: 170 }));
    const to = surfaceLookOf(stateWith({}, { lightAzimuth: -170 }));

    expect(
      surfaceLookMorph(from, to, AT_ORIGIN)(0.75).surface.lightAzimuth,
    ).toBeCloseTo(-175, 9);
  });

  it("lerps the fog's density and strength, and its tint as sRGB", () => {
    const from = surfaceLookOf(
      stateWith({ fogDensity: 1, fogTint: "#000000", fogTintStrength: 0 }),
    );
    const to = surfaceLookOf(
      stateWith({ fogDensity: 3, fogTint: "#ffffff", fogTintStrength: 1 }),
    );

    const mid = surfaceLookMorph(from, to, AT_ORIGIN)(0.5);

    expect(mid.fogDensity).toBeCloseTo(2, 12);
    expect(mid.fogTint).toEqual([0.5, 0.5, 0.5]);
    expect(mid.fogTintStrength).toBeCloseTo(0.5, 12);
  });

  it("lerps the balloon's radius, its tint as sRGB, and the tint strength", () => {
    const from = surfaceLookOf(
      stateWith({
        balloonRadius: 1.2,
        balloonTint: "#ff0000",
        balloonTintStrength: 0,
      }),
    );
    const to = surfaceLookOf(
      stateWith({
        balloonRadius: 2,
        balloonTint: "#0000ff",
        balloonTintStrength: 0.5,
      }),
    );

    const mid = surfaceLookMorph(from, to, AT_ORIGIN)(0.5);

    expect(mid.balloonRadius).toBeCloseTo(1.6, 12);
    expect(mid.balloonTint).toEqual([0.5, 0, 0.5]);
    expect(mid.balloonTintStrength).toBeCloseTo(0.25, 12);
  });
});

describe("surfaceLookMorph switches", () => {
  it("switches the color source, floor pattern and depth of field at the midpoint", () => {
    const from = surfaceLookOf(
      stateWith(
        {},
        { colorSource: "height", floorPattern: "solid", depthOfField: false },
      ),
    );
    const to = surfaceLookOf(
      stateWith(
        {},
        { colorSource: "radius", floorPattern: "checker", depthOfField: true },
      ),
    );
    const look = surfaceLookMorph(from, to, AT_ORIGIN);

    expect(look(0.49).surface).toMatchObject({
      colorSource: "height",
      floorPattern: "solid",
      depthOfField: false,
    });
    expect(look(0.5).surface).toMatchObject({
      colorSource: "radius",
      floorPattern: "checker",
      depthOfField: true,
    });
  });

  it("carries the fields it does not blend through the same switch", () => {
    const from = surfaceLookOf(stateWith({}, { antialiasSamples: 8 }));
    const to = surfaceLookOf(
      stateWith({}, { antialiasSamples: 32, floorPaletteTie: true }),
    );
    const look = surfaceLookMorph(from, to, AT_ORIGIN);

    expect(look(0.49).surface.antialiasSamples).toBe(8);
    expect("floorPaletteTie" in look(0.49).surface).toBe(false);
    expect(look(0.5).surface.antialiasSamples).toBe(32);
    expect(look(0.5).surface.floorPaletteTie).toBe(true);
  });
});

describe("surfaceLookMorph color ramp", () => {
  it("blends the ramp entry-wise while both ends read one color source", () => {
    const from = surfaceLookOf(
      stateWith({}, { colorSource: "palette", paletteId: "spectrum" }),
    );
    const to = surfaceLookOf(
      stateWith({}, { colorSource: "palette", paletteId: "ember" }),
    );
    const a = buildPaletteLUT("spectrum");
    const b = buildPaletteLUT("ember");

    const mid = surfaceLookMorph(from, to, AT_ORIGIN)(0.5).colorLUT;

    expect(mid).not.toBeNull();
    for (const i of [0, 1, 2, 300, 765, 766, 767]) {
      expect(mid?.[i]).toBeCloseTo(((a?.[i] ?? NaN) + (b?.[i] ?? NaN)) / 2, 6);
    }
  });

  it("switches the ramp with the color source when the sources differ", () => {
    const from = surfaceLookOf(
      stateWith({}, { colorSource: "palette", paletteId: "spectrum" }),
    );
    const to = surfaceLookOf(stateWith({}, { colorSource: "height" }));
    const look = surfaceLookMorph(from, to, AT_ORIGIN);

    expect(look(0.49).colorLUT).toBe(from.colorLUT);
    expect(look(0.5).colorLUT).toBe(to.colorLUT);
  });

  it("keeps an unchanged ramp as the departure's own array", () => {
    // Two projections build two equal arrays; the leg must not hand the
    // scene a fresh copy (and a texture upload) per sample.
    const from = surfaceLookOf(
      stateWith({}, { colorSource: "palette", paletteId: "spectrum" }),
    );
    const to = surfaceLookOf(
      stateWith({}, { colorSource: "palette", paletteId: "spectrum" }),
    );

    expect(surfaceLookMorph(from, to, AT_ORIGIN)(0.3).colorLUT).toBe(
      from.colorLUT,
    );
  });

  it("blends two concrete balloon palettes entry-wise", () => {
    const from = surfaceLookOf(stateWith({ balloonPaletteId: "sunset" }));
    const to = surfaceLookOf(stateWith({ balloonPaletteId: "lagoon" }));
    const a = buildPaletteLUT("sunset");
    const b = buildPaletteLUT("lagoon");

    const quarter = surfaceLookMorph(from, to, AT_ORIGIN)(0.25).balloonLUT;

    expect(quarter?.[100]).toBeCloseTo(
      (a?.[100] ?? NaN) * 0.75 + (b?.[100] ?? NaN) * 0.25,
      6,
    );
  });

  it("switches the balloon palette at the midpoint when one end inherits", () => {
    const from = surfaceLookOf(stateWith({ balloonPaletteId: "inherit" }));
    const to = surfaceLookOf(stateWith({ balloonPaletteId: "lagoon" }));
    const look = surfaceLookMorph(from, to, AT_ORIGIN);

    expect(look(0.49).balloonLUT).toBeNull();
    expect(look(0.5).balloonLUT).toBe(to.balloonLUT);
  });
});

describe("surfaceLookMorph lighting rig", () => {
  it("blends a same-count rig light by light", () => {
    const from = surfaceLookOf(
      stateWith({}, { lighting: rigWith({ intensity: 30 }) }),
    );
    const to = surfaceLookOf(
      stateWith(
        {},
        { lighting: { ...rigWith({ intensity: 50 }), specular: 0.5 } },
      ),
    );

    const rig = surfaceLookMorph(from, to, AT_ORIGIN)(0.5).surface.lighting;

    expect(rig?.lights[0].intensity).toBeCloseTo(40, 9);
    expect(rig?.specular).toBeCloseTo((0.18 + 0.5) / 2, 9);
  });

  it("turns a light's facing as a direction, whatever length it was authored at", () => {
    const from = surfaceLookOf(
      stateWith({}, { lighting: rigWith({ normal: [4, 0, 0] }) }),
    );
    const to = surfaceLookOf(
      stateWith({}, { lighting: rigWith({ normal: [0, 0, 1] }) }),
    );

    const normal = surfaceLookMorph(from, to, AT_ORIGIN)(0.5).surface.lighting
      ?.lights[0].normal;

    // Halfway between +x and +z is 45 degrees: equal x and z. Lerping the
    // authored vectors would land at [2, 0, 0.5], nearer to +x.
    expect(normal?.[0]).toBeCloseTo(normal?.[2] ?? NaN, 12);
  });

  it("switches a rig whose light count changes at the midpoint", () => {
    const two = rigWith({});
    const one = { ...two, lights: two.lights.slice(0, 1) };
    const from = surfaceLookOf(stateWith({}, { lighting: two }));
    const to = surfaceLookOf(stateWith({}, { lighting: one }));
    const look = surfaceLookMorph(from, to, AT_ORIGIN);

    expect(look(0.49).surface.lighting).toBe(two);
    expect(look(0.5).surface.lighting).toBe(one);
  });

  it("takes real light through its own exposure, where it can be drawn", () => {
    const from = stateWith({}, { realLight: {} });
    const to = stateWith({}, { realLight: { exposure: 2 } });
    const classic = surfaceLookOf(stateWith()).exposure;

    const look = surfaceLookMorph(
      surfaceLookOf(from),
      surfaceLookOf(to),
      AT_ORIGIN,
    );

    const [dark, middle, bright] = [0, 0.5, 1].map((t) => look(t).exposure);
    expect(dark).not.toEqual(classic);
    expect(middle).not.toEqual(dark);
    expect(middle).not.toEqual(bright);
    expect(surfaceLookOf(to, false).exposure).toEqual(classic);
  });

  it("fades real light in where only the arrival has it", () => {
    const from = surfaceLookOf(stateWith());
    const to = surfaceLookOf(stateWith({}, { realLight: {} }));
    const look = surfaceLookMorph(from, to, AT_ORIGIN);

    expect(look(0).realLight).toBe(0);
    expect(look(0).surface.realLight).toBeUndefined();
    expect(look(0.25).realLight).toBe(0.25);
    expect(look(0.25).surface.realLight).toEqual({});
    expect(look(1).realLight).toBe(1);
  });

  it("fades real light out where only the departure has it", () => {
    const from = surfaceLookOf(stateWith({}, { realLight: {} }));
    const to = surfaceLookOf(stateWith());
    const look = surfaceLookMorph(from, to, AT_ORIGIN);

    expect(look(0.75).realLight).toBe(0.25);
    expect(look(0.75).surface.realLight).toEqual({});
    expect(look(1).surface.realLight).toBeUndefined();
  });

  it("lets mist come up from clear air, and leaves the ends as they are", () => {
    const clear = surfaceLookOf(stateWith({}, { realLight: {} }));
    const misty = surfaceLookOf(stateWith({}, { realLight: { mist: 0.4 } }));
    const look = surfaceLookMorph(clear, misty, AT_ORIGIN);

    expect(look(0).surface.realLight).toEqual({});
    expect(look(0.5).surface.realLight?.mist).toBeCloseTo(0.2);
    expect(look(1).surface.realLight).toEqual({ mist: 0.4 });
  });

  it("brings mist along with real light, at its full strength", () => {
    const plain = surfaceLookOf(stateWith());
    const misty = surfaceLookOf(stateWith({}, { realLight: { mist: 0.4 } }));
    const look = surfaceLookMorph(plain, misty, AT_ORIGIN);

    expect(look(0.25).realLight).toBe(0.25);
    expect(look(0.25).surface.realLight).toEqual({ mist: 0.4 });
  });

  it("fades a camera exposure in from a classic keyframe instead of jumping", () => {
    const rig = rigWith({});
    const from = surfaceLookOf(stateWith({}, { lighting: rig }));
    const to = surfaceLookOf(
      stateWith({}, { lighting: { ...rig, exposure: 2 } }),
    );
    const look = surfaceLookMorph(from, to, AT_ORIGIN);

    expect(look(0).exposure).toBeNull();
    expect(look(0.25).exposure).toEqual({ gain: 4, amount: 0.25 });
    expect(look(1).exposure).toEqual({ gain: 4, amount: 1 });
  });

  it("keeps the classic picture between two classic keyframes", () => {
    const from = surfaceLookOf(stateWith({}, { lighting: rigWith({}) }));
    const to = surfaceLookOf(
      stateWith({}, { lighting: rigWith({ intensity: 50 }) }),
    );

    expect(surfaceLookMorph(from, to, AT_ORIGIN)(0.5).exposure).toBeNull();
  });

  it("keeps a classic document's absent rig absent", () => {
    const from = surfaceLookOf(stateWith({}, { ambient: 0 }));
    const to = surfaceLookOf(stateWith({}, { ambient: 1 }));

    expect(
      "lighting" in surfaceLookMorph(from, to, AT_ORIGIN)(0.5).surface,
    ).toBe(false);
  });
});

describe("surfaceLookMorph focus", () => {
  it("moves the focus from one end's place to the other's", () => {
    const from = surfaceLookOf(
      stateWith({}, { depthOfField: true, focus: [1, 0, 0] }),
    );
    const to = surfaceLookOf(
      stateWith({}, { depthOfField: true, focus: [3, 2, 0] }),
    );

    const quarter = surfaceLookMorph(from, to, AT_ORIGIN)(0.25).surface;

    expect(quarter.focus).toEqual([1.5, 0.5, 0]);
  });

  it("starts at the centre of the shape where the departure picked nothing", () => {
    const from = surfaceLookOf(stateWith({}, { depthOfField: true }));
    const to = surfaceLookOf(
      stateWith({}, { depthOfField: true, focus: [2, 2, 2] }),
    );

    const look = surfaceLookMorph(from, to, [
      [0, 1, 0],
      [9, 9, 9],
    ]);

    expect(look(0.5).surface.focus).toEqual([1, 1.5, 1]);
  });

  it("stays with the centre of the shape where neither end picked anything", () => {
    const from = surfaceLookOf(stateWith({}, { depthOfField: true }));
    const to = surfaceLookOf(stateWith({}, { depthOfField: true }));

    const { surface } = surfaceLookMorph(from, to, AT_ORIGIN)(0.25);

    expect("focus" in surface).toBe(false);
  });

  it("is there from the start where only the arrival is blurred at all", () => {
    const from = surfaceLookOf(stateWith({}, { focus: [9, 9, 9] }));
    const to = surfaceLookOf(
      stateWith({}, { depthOfField: true, focus: [1, 2, 3] }),
    );

    const { surface } = surfaceLookMorph(from, to, AT_ORIGIN)(0.25);

    expect(surface.focus).toEqual([1, 2, 3]);
  });
});

describe("surfaceLookMorph lens blur", () => {
  /** What a leg draws at `t`: how far its lens blurs what is in real light,
   * how much of the picture that is, and the blur of the rest. */
  const blursOf = (
    from: Partial<SurfaceParams>,
    to: Partial<SurfaceParams>,
    t: number,
  ): { lens: number; share: number; ordinary: number } => {
    const look = surfaceLookMorph(
      surfaceLookOf(stateWith({}, from)),
      surfaceLookOf(stateWith({}, to)),
      AT_ORIGIN,
    )(t);
    return {
      lens: realLightLensBlur(look.surface),
      share: look.realLight,
      ordinary: look.surface.depthOfField ? look.ordinaryBlur : 0,
    };
  };

  it("opens the lens slowly from a scene that is sharp all over", () => {
    const sharp = { realLight: {} };
    const blurred = { realLight: { blur: 0.04 }, depthOfField: true };

    expect(blursOf(sharp, blurred, 0.25).lens).toBeCloseTo(0.01, 12);
    expect(blursOf(blurred, sharp, 0.25).lens).toBeCloseTo(0.03, 12);
  });

  it("goes from the usual blur to a strong one", () => {
    const usual = { realLight: {}, depthOfField: true };
    const strong = { realLight: { blur: 0.036 }, depthOfField: true };

    expect(blursOf(usual, strong, 0.5).lens).toBeCloseTo(0.024, 12);
  });

  it("leaves a lens that is the same at both ends as it is", () => {
    const usual = stateWith({}, { realLight: {}, depthOfField: true });

    const { surface } = surfaceLookMorph(
      surfaceLookOf(usual),
      surfaceLookOf(usual),
      AT_ORIGIN,
    )(0.5);

    expect(surface.realLight).toEqual({});
    expect(surface.depthOfField).toBe(true);
  });

  it("keeps real light's lens as it fades out to a sharp ordinary scene", () => {
    const real = { realLight: { blur: 0.03 }, depthOfField: true };

    expect(blursOf(real, {}, 0.75)).toEqual({
      lens: 0.03,
      share: 0.25,
      ordinary: 0,
    });
  });

  it("keeps the ordinary blur as it fades out to a sharp scene in real light", () => {
    const ordinary = { depthOfField: true };

    expect(blursOf(ordinary, { realLight: {} }, 0.75)).toEqual({
      lens: 0,
      share: 0.75,
      ordinary: 1,
    });
  });

  it("switches at the middle where real light cannot be drawn", () => {
    const from = stateWith({}, { realLight: {} });
    const to = stateWith({}, { realLight: {}, depthOfField: true });

    const look = surfaceLookMorph(
      surfaceLookOf(from, false),
      surfaceLookOf(to, false),
      AT_ORIGIN,
    );

    expect(look(0.49).surface.depthOfField).toBe(false);
    expect(look(0.5).surface.depthOfField).toBe(true);
  });
});

describe("surfaceLookMorph pentagrid floor", () => {
  it("turns the phason shifts and the rotation the short way round", () => {
    const from = surfaceLookOf(
      stateWith(
        {},
        { floorPentagrid: { shifts: [0.95, 0, 0, 0, 0], rotationDeg: 70 } },
      ),
    );
    const to = surfaceLookOf(
      stateWith(
        {},
        { floorPentagrid: { shifts: [0.05, 0, 0, 0, 0], rotationDeg: 2 } },
      ),
    );

    const grid = resolveFloorPentagrid(
      surfaceLookMorph(from, to, AT_ORIGIN)(0.75).surface.floorPentagrid,
    );

    // 0.95 -> 0.05 is +0.1 across 1, and 70 -> 2 is +4 across 72: three
    // quarters of the way is 1.025 and 73, which the floor reads as 0.025
    // and 1.
    expect(grid.shifts[0]).toBeCloseTo(0.025, 9);
    expect(grid.rotationDeg).toBeCloseTo(1, 9);
  });

  it("blends an authored block against the defaults an absent end means", () => {
    const from = surfaceLookOf(stateWith({}, {}));
    const to = surfaceLookOf(stateWith({}, { floorPentagrid: { grout: 3 } }));

    const grid = surfaceLookMorph(from, to, AT_ORIGIN)(0.5).surface
      .floorPentagrid;

    // The default grout is 1.
    expect(grid?.grout).toBeCloseTo(2, 12);
  });

  it("switches the color rule and palette at the midpoint", () => {
    const from = surfaceLookOf(
      stateWith(
        {},
        { floorPentagrid: { colorRule: "grey", palette: "sunset" } },
      ),
    );
    const to = surfaceLookOf(
      stateWith(
        {},
        { floorPentagrid: { colorRule: "height", palette: "marine" } },
      ),
    );
    const look = surfaceLookMorph(from, to, AT_ORIGIN);

    expect(look(0.49).surface.floorPentagrid).toMatchObject({
      colorRule: "grey",
      palette: "sunset",
    });
    expect(look(0.5).surface.floorPentagrid).toMatchObject({
      colorRule: "height",
      palette: "marine",
    });
  });

  it("keeps a block absent at both ends absent", () => {
    const from = surfaceLookOf(stateWith({}, { ambient: 0 }));
    const to = surfaceLookOf(stateWith({}, { ambient: 1 }));

    expect(
      "floorPentagrid" in surfaceLookMorph(from, to, AT_ORIGIN)(0.5).surface,
    ).toBe(false);
  });
});

describe("surfaceLookOf", () => {
  it("projects the document into the scene setters' vocabulary", () => {
    const state = stateWith(
      { fogTint: "#ff8000", balloonPaletteId: "inherit" },
      { colorSource: "transform" },
    );

    const look = surfaceLookOf(state);

    expect(look.surface).toBe(state.surface);
    expect(look.fogTint).toEqual([1, 128 / 255, 0]);
    // The per-map source samples no ramp, and Inherit has no LUT of its own.
    expect(look.colorLUT).toBeNull();
    expect(look.balloonLUT).toBeNull();
  });
});
