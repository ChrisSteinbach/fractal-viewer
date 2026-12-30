// @vitest-environment jsdom
import type { RampPalette, RgbStop } from "../fractal/palette";
import { composeAffine } from "../fractal/affine";
import {
  DEFAULT_COLOR_SPEED,
  MAX_TRANSFORMS,
} from "../fractal/chaos-game-prepare";
import { COLLECTION_CAP } from "./collection";
import {
  FLAM3_BRIGHTNESS_KAPPA_FALLBACK,
  flam3CameraFromPose,
  flam3CameraPose,
  type Flam3Camera,
} from "./flame-file-framing";
import { decodeFlameFile } from "./flame-file-import";
import { encodeFlameFile } from "./flame-file-export";
import {
  DEFAULT_CAMERA_FOV,
  cameraUpVector,
  sphericalToCartesian,
  type CameraPose,
} from "./orbit";
import { decodeScene } from "./persist";
import { toSnapshot } from "./scene-snapshot";
import type { SceneSnapshot } from "./scene-snapshot";
import { initialState } from "./state-initial";
import type { Transform, Variation } from "../fractal/types";

/** Load one decoded flame's first scene as a SceneSnapshot, asserting the
 * chain the module promises: flame XML → encoded string → decodeScene. */
function loadFirstScene(xml: string): SceneSnapshot {
  const file = decodeFlameFile(xml);
  expect(file).not.toBeNull();
  expect(file!.scenes.length).toBeGreaterThan(0);
  const snap = decodeScene(file!.scenes[0].encoded);
  expect(snap).not.toBeNull();
  return snap!;
}

/** The 2D reading of a composed transform, in flam3 coefs order
 * [a, b, c, d, e, f]: x' = a·x + c·y + e, y' = b·x + d·y + f. */
function coefsOf(t: Transform): number[] {
  const { m, t: tr } = composeAffine(t);
  return [m[0], m[3], m[1], m[4], tr[0], tr[1]];
}

function snapshotWith(overrides: Partial<SceneSnapshot>): SceneSnapshot {
  return { ...toSnapshot(initialState(false)), ...overrides };
}

describe("decodeFlameFile", () => {
  it("reconstructs an arbitrary sheared coefs matrix exactly (QR import)", () => {
    // A matrix with rotation + shear + non-uniform scale + negative
    // determinant — beyond what rotation/scale alone can express.
    const coefs = [0.62, -0.41, 0.55, -0.73, 0.25, -1.1];
    const xml = `<flame name="qr"><xform weight="0.5" coefs="${coefs.join(" ")}"/><xform weight="0.5" coefs="0.5 0 0 0.5 0 0"/></flame>`;

    const snap = loadFirstScene(xml);
    expect(snap.transforms).toHaveLength(2);
    const got = coefsOf(snap.transforms[0]);
    for (let i = 0; i < 6; i++) {
      // persist.ts rounds fields to 4 decimals, so exactness means ~1e-3.
      expect(got[i]).toBeCloseTo(coefs[i], 3);
    }
    // The orbit is pinned to the z = 0 plane.
    expect(snap.transforms[0].scale[2]).toBe(0);
    expect(snap.transforms[0].position[2]).toBe(0);
  });

  it("maps variation attributes onto our variation list by name", () => {
    const xml = `<flame><xform weight="1" spherical="0.7" swirl="-0.3" coefs="0.5 0 0 0.5 0.1 0"/></flame>`;
    const snap = loadFirstScene(xml);
    expect(snap.transforms[0].variations).toEqual([
      { type: "spherical", weight: 0.7 },
      { type: "swirl", weight: -0.3 },
    ]);
  });

  it("folds a pure linear blend into the affine coefficients", () => {
    const xml = `<flame><xform weight="1" linear="2" coefs="0.3 0 0 0.4 0.1 -0.2"/></flame>`;
    const snap = loadFirstScene(xml);
    const t = snap.transforms[0];
    expect(t.variations).toBeUndefined();
    const got = coefsOf(t);
    expect(got[0]).toBeCloseTo(0.6, 3);
    expect(got[3]).toBeCloseTo(0.8, 3);
    expect(got[4]).toBeCloseTo(0.2, 3);
    expect(got[5]).toBeCloseTo(-0.4, 3);
  });

  it("composes a post matrix into a purely affine xform exactly", () => {
    // post ∘ affine: p' = P·(A·p + o) + o_p. Check the composed transform
    // reproduces that on the linear block and translation.
    const xml = `<flame><xform weight="1" linear="1" coefs="0.5 0.1 -0.2 0.4 0.3 0.6" post="0 -1 1 0 0.5 0"/></flame>`;
    const snap = loadFirstScene(xml);
    const [a, b, c, d, e, f] = coefsOf(snap.transforms[0]);
    // P = rot90-ish: x' = 0·x + 1·y + 0.5, y' = -1·x + 0·y + 0.
    // A columns: (0.5, 0.1), (-0.2, 0.4), o = (0.3, 0.6).
    expect(a).toBeCloseTo(0.1, 3); // P(col x): x' = y-component = 0.1
    expect(b).toBeCloseTo(-0.5, 3);
    expect(c).toBeCloseTo(0.4, 3);
    expect(d).toBeCloseTo(0.2, 3);
    expect(e).toBeCloseTo(0.6 + 0.5, 3); // P·o + o_p, x: o.y + 0.5
    expect(f).toBeCloseTo(-0.3, 3);
  });

  it("returns null for non-flame text", () => {
    expect(decodeFlameFile("just some text")).toBeNull();
    expect(decodeFlameFile(`{"app":"fractal-viewer"}`)).toBeNull();
    expect(decodeFlameFile("<svg><rect/></svg>")).toBeNull();
  });

  it("returns null for unterminated XML", () => {
    expect(decodeFlameFile("<flame><xform coefs='1 0 0 1 0 0'")).toBeNull();
  });

  it("returns null for a flame-shaped document with no flame element", () => {
    expect(decodeFlameFile("<flames></flames>")).toBeNull();
  });

  it("imports every <flame> in a multi-flame file with positional name fallback", () => {
    const xml = `<flames>
      <flame name="alpha"><xform weight="1" coefs="0.5 0 0 0.5 0 0"/></flame>
      <flame><xform weight="1" coefs="0.4 0 0 0.4 0.1 0.1"/></flame>
    </flames>`;
    const file = decodeFlameFile(xml);
    expect(file).not.toBeNull();
    expect(file!.scenes).toHaveLength(2);
    expect(file!.scenes[0].name).toBe("alpha");
    expect(file!.scenes[1].name).toBe("Flame 2");
    expect(decodeScene(file!.scenes[0].encoded)).not.toBeNull();
    expect(decodeScene(file!.scenes[1].encoded)).not.toBeNull();
  });

  it("repairs concatenated <flame> roots with no enclosing <flames> element", () => {
    // The shape Electric Sheep's genome servers served: two complete flame
    // documents back to back, which XML rejects for having two roots.
    const xml =
      `<flame name="first"><xform weight="1" coefs="0.5 0 0 0.5 0 0"/></flame>\n` +
      `<flame name="second"><xform weight="1" coefs="0.4 0 0 0.4 0.1 0.1"/></flame>`;
    const file = decodeFlameFile(xml);
    expect(file).not.toBeNull();
    expect(file!.scenes.map((s) => s.name)).toEqual(["first", "second"]);
    expect(decodeScene(file!.scenes[0].encoded)).not.toBeNull();
    expect(decodeScene(file!.scenes[1].encoded)).not.toBeNull();
  });

  it("repairs concatenated roots despite a leading XML declaration", () => {
    // An XML declaration is legal only at the top of a document, so the
    // wrapper repair must drop it before wrapping or the retry cannot parse.
    const xml =
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<flame name="first"><xform weight="1" coefs="0.5 0 0 0.5 0 0"/></flame>` +
      `<flame name="second"><xform weight="1" coefs="0.4 0 0 0.4 0.1 0.1"/></flame>`;
    const file = decodeFlameFile(xml);
    expect(file).not.toBeNull();
    expect(file!.scenes.map((s) => s.name)).toEqual(["first", "second"]);
  });

  it("returns null when concatenated roots are themselves malformed", () => {
    // Two flame roots is not a licence to accept broken XML: the wrapper
    // retry still has to parse.
    expect(
      decodeFlameFile(
        "<flame><xform coefs='1 0 0 1 0 0'<flame><xform coefs='1 0 0 1 0 0'",
      ),
    ).toBeNull();
  });

  it("returns null for leading junk before a lone flame root", () => {
    // The repair is for the real concatenation shape, not a blanket second
    // parse: one malformed root with stray text stays rejected.
    expect(
      decodeFlameFile("garbage text <flame><xform coefs='1 0 0 1 0 0'</flame>"),
    ).toBeNull();
  });

  it("skips xforms with non-positive weight but keeps a valid sibling", () => {
    const xml = `<flame><xform weight="0" coefs="1 0 0 1 0 0"/><xform weight="-1" coefs="1 0 0 1 0 0"/><xform weight="1" coefs="0.5 0 0 0.5 0.2 0.3"/></flame>`;
    const file = decodeFlameFile(xml);
    expect(file).not.toBeNull();
    expect(file!.warnings.some((w) => /non-positive weight/i.test(w))).toBe(
      true,
    );

    const snap = decodeScene(file!.scenes[0].encoded);
    expect(snap).not.toBeNull();
    expect(snap!.transforms).toHaveLength(1);
    const got = coefsOf(snap!.transforms[0]);
    const want = [0.5, 0, 0, 0.5, 0.2, 0.3];
    for (let i = 0; i < 6; i++) expect(got[i]).toBeCloseTo(want[i], 3);
  });

  it("drops a flame whose only xform has zero weight", () => {
    const xml = `<flame name="deadweight"><xform weight="0" coefs="1 0 0 1 0 0"/></flame>`;
    const file = decodeFlameFile(xml);
    expect(file).not.toBeNull();
    expect(file!.scenes).toEqual([]);
    expect(file!.warnings.some((w) => /no usable transforms/i.test(w))).toBe(
      true,
    );
  });

  it("aggregates unknown variation attributes into one warning naming them", () => {
    // `crop`/`crop_left` are an Apophysis plugin warp and its parameter,
    // outside flam3 3.1.1's 99 — once the flam3 batches implement every
    // flam3 name, only foreign names like these still reach this warning.
    const xml = `<flame><xform weight="1" crop="1" crop_left="2" coefs="0.5 0 0 0.5 0.1 0.2"/></flame>`;
    const file = decodeFlameFile(xml);
    expect(file).not.toBeNull();

    const snap = decodeScene(file!.scenes[0].encoded);
    expect(snap).not.toBeNull();
    expect(snap!.transforms[0].variations).toBeUndefined();

    const unsupported = file!.warnings.filter((w) =>
      /Unsupported flame features/i.test(w),
    );
    expect(unsupported).toHaveLength(1);
    expect(unsupported[0]).toContain("crop");
    expect(unsupported[0]).toContain("crop_left");
  });

  it("imports a parametric julian with its params, cleanly — the genome needs no unsupported-features warning at all", () => {
    const xml = `<flame><xform weight="1" julian="0.5" julian_power="3" julian_dist="1" coefs="0.5 0 0 0.5 0.1 0.2"/></flame>`;
    const file = decodeFlameFile(xml);
    expect(file).not.toBeNull();
    expect(
      file!.warnings.some((w) => /Unsupported flame features/i.test(w)),
    ).toBe(false);

    const snap = decodeScene(file!.scenes[0].encoded);
    expect(snap).not.toBeNull();
    expect(snap!.transforms[0].variations).toEqual([
      { type: "julian", weight: 0.5, julianPower: 3, julianDist: 1 },
    ]);
  });

  it("imports curl and juliascope params by their own attribute names, whatever the attribute order", () => {
    const xml = `<flame><xform weight="1" curl_c2="0.75" curl="2" curl_c1="0.25" juliascope="1" juliascope_power="4" juliascope_dist="0.8" coefs="0.5 0 0 0.5 0 0"/></flame>`;
    const file = decodeFlameFile(xml);
    expect(file).not.toBeNull();
    expect(
      file!.warnings.some((w) => /Unsupported flame features/i.test(w)),
    ).toBe(false);
    const snap = decodeScene(file!.scenes[0].encoded);
    expect(snap!.transforms[0].variations).toEqual([
      { type: "curl", weight: 2, curlC1: 0.25, curlC2: 0.75 },
      {
        type: "juliascope",
        weight: 1,
        juliascopePower: 4,
        juliascopeDist: 0.8,
      },
    ]);
  });

  it("imports bipolar and PDJ parameters losslessly, without treating their attrs as unsupported", () => {
    const xml = `<flame><xform weight="1" pdj_d="4.5" bipolar="0.75" pdj="1.25" bipolar_shift="7.25" pdj_a="-8.5" pdj_b="2" pdj_c="-3" coefs="0.5 0 0 0.5 0.2 -0.1"/></flame>`;
    const file = decodeFlameFile(xml);
    expect(file).not.toBeNull();
    expect(
      file!.warnings.some((w) => /Unsupported flame features/i.test(w)),
    ).toBe(false);
    const snap = decodeScene(file!.scenes[0].encoded);
    expect(snap!.transforms[0].variations).toEqual([
      { type: "bipolar", weight: 0.75, bipolarShift: 7.25 },
      {
        type: "pdj",
        weight: 1.25,
        pdjA: -8.5,
        pdjB: 2,
        pdjC: -3,
        pdjD: 4.5,
      },
    ]);
  });

  it("imports rings as a bare variation while preserving the affine translation it reads", () => {
    const file = decodeFlameFile(
      `<flame><xform weight="1" rings="1" coefs="0.5 0 0 0.5 0.2 -0.1"/></flame>`,
    )!;
    const snap = decodeScene(file.scenes[0].encoded)!;
    expect(snap.transforms[0].position).toEqual([0.2, -0.1, 0]);
    expect(snap.transforms[0].variations).toEqual([
      { type: "rings", weight: 1 },
    ]);
    expect(
      file.warnings.some((w) => /Unsupported flame features/i.test(w)),
    ).toBe(false);
  });

  it("imports flam3 batch 1 by name with rectangles' parameters and no unsupported warning", () => {
    const xml = `<flame><xform weight="1" rectangles_y="0" fisheye="0.2" waves="0.3" gaussian_blur="0.1" rectangles="0.4" rectangles_x="0.25" blur="0.15" cylinder="0.5" coefs="0.5 0 0 0.5 0.2 -0.1"/></flame>`;
    const file = decodeFlameFile(xml)!;
    expect(
      file.warnings.some((w) => /Unsupported flame features/i.test(w)),
    ).toBe(false);
    const snap = decodeScene(file.scenes[0].encoded)!;
    expect(snap.transforms[0].variations).toEqual([
      { type: "fisheye", weight: 0.2 },
      { type: "waves", weight: 0.3 },
      { type: "gaussian_blur", weight: 0.1 },
      { type: "rectangles", weight: 0.4, rectanglesX: 0.25, rectanglesY: 0 },
      { type: "blur", weight: 0.15 },
      { type: "cylinder", weight: 0.5 },
    ]);
  });

  it("leaves rectangles' size absent when the file omits it — flam3's unit default", () => {
    const file = decodeFlameFile(
      `<flame><xform weight="1" rectangles="1" coefs="0.5 0 0 0.5 0 0"/></flame>`,
    )!;
    const snap = decodeScene(file.scenes[0].encoded)!;
    expect(snap.transforms[0].variations).toEqual([
      { type: "rectangles", weight: 1 },
    ]);
  });

  it("imports flam3 batch 2 by name with its parameters and no unsupported warning", () => {
    const xml = `<flame><xform weight="1" perspective_dist="2.2" hyperbolic="0.1" rings2="0.2" rings2_val="0.6" eyefish="0.3" radial_blur="0.15" radial_blur_angle="0.5" perspective="0.25" perspective_angle="0.3" exponential="0.05" coefs="0.5 0 0 0.5 0.2 -0.1"/></flame>`;
    const file = decodeFlameFile(xml)!;
    expect(
      file.warnings.some((w) => /Unsupported flame features/i.test(w)),
    ).toBe(false);
    const snap = decodeScene(file.scenes[0].encoded)!;
    expect(snap.transforms[0].variations).toEqual([
      { type: "hyperbolic", weight: 0.1 },
      { type: "rings2", weight: 0.2, rings2Val: 0.6 },
      { type: "eyefish", weight: 0.3 },
      { type: "radial_blur", weight: 0.15, radialBlurAngle: 0.5 },
      {
        type: "perspective",
        weight: 0.25,
        perspectiveAngle: 0.3,
        perspectiveDist: 2.2,
      },
      { type: "exponential", weight: 0.05 },
    ]);
  });

  it("exports batch 2's raw non-default parameters and re-imports them; defaults write nothing", () => {
    const scene: SceneSnapshot = {
      ...toSnapshot(initialState(false)),
      transforms: [
        {
          id: 0,
          position: [0.2, -0.1, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0],
          variations: [
            { type: "rings2", weight: 0.5, rings2Val: 0 },
            { type: "radial_blur", weight: 0.3, radialBlurAngle: -0.5 },
            { type: "perspective", weight: 0.2, perspectiveDist: 2.2 },
          ],
        },
      ],
    };
    const exported = encodeFlameFile(scene, "batch2");
    expect(exported.xml).toContain('radial_blur_angle="-0.5"');
    expect(exported.xml).toContain('perspective_dist="2.2"');
    expect(exported.xml).not.toContain("rings2_val");
    expect(exported.xml).not.toContain("perspective_angle");
    const snap = decodeScene(decodeFlameFile(exported.xml)!.scenes[0].encoded)!;
    expect(snap.transforms[0].variations).toEqual([
      { type: "rings2", weight: 0.5 },
      { type: "radial_blur", weight: 0.3, radialBlurAngle: -0.5 },
      { type: "perspective", weight: 0.2, perspectiveDist: 2.2 },
    ]);
  });

  it("imports flam3 batch 3 by name with super_shape's parameters and no unsupported warning", () => {
    const xml = `<flame><xform weight="1" super_shape_holes="1" noise="0.1" super_shape="0.2" super_shape_rnd="0.3" super_shape_m="5" super_shape_n1="2" super_shape_n2="0.3" super_shape_n3="0.7" fan="0.15" power="0.25" bent="0.05" cross="0.08" coefs="0.5 0 0 0.5 0.2 -0.1"/></flame>`;
    const file = decodeFlameFile(xml)!;
    expect(
      file.warnings.some((w) => /Unsupported flame features/i.test(w)),
    ).toBe(false);
    const snap = decodeScene(file.scenes[0].encoded)!;
    expect(snap.transforms[0].variations).toEqual([
      { type: "noise", weight: 0.1 },
      {
        type: "super_shape",
        weight: 0.2,
        superShapeRnd: 0.3,
        superShapeM: 5,
        superShapeN1: 2,
        superShapeN2: 0.3,
        superShapeN3: 0.7,
        superShapeHoles: 1,
      },
      { type: "fan", weight: 0.15 },
      { type: "power", weight: 0.25 },
      { type: "bent", weight: 0.05 },
      { type: "cross", weight: 0.08 },
    ]);
  });

  it("exports super_shape's non-default raw parameters and re-imports them; defaults write nothing", () => {
    const scene: SceneSnapshot = {
      ...toSnapshot(initialState(false)),
      transforms: [
        {
          id: 0,
          position: [0.2, -0.1, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0],
          variations: [
            {
              type: "super_shape",
              weight: 0.5,
              superShapeM: 6,
              superShapeN1: 1,
              superShapeN3: 11.5,
              superShapeHoles: -0.3,
            },
          ],
        },
      ],
    };
    const exported = encodeFlameFile(scene, "batch3");
    expect(exported.xml).toContain('super_shape_m="6"');
    expect(exported.xml).toContain('super_shape_n3="11.5"');
    expect(exported.xml).toContain('super_shape_holes="-0.3"');
    expect(exported.xml).not.toContain("super_shape_n1");
    expect(exported.xml).not.toContain("super_shape_rnd");
    const snap = decodeScene(decodeFlameFile(exported.xml)!.scenes[0].encoded)!;
    expect(snap.transforms[0].variations).toEqual([
      {
        type: "super_shape",
        weight: 0.5,
        superShapeM: 6,
        superShapeN3: 11.5,
        superShapeHoles: -0.3,
      },
    ]);
  });

  it("imports the brood genome's pure-waves2 xform with its parameters and no unsupported warning", () => {
    // electricsheep.247.26977's weight-25 xform: the case behind the
    // whole flam3-coverage epic.
    const xml = `<flame><xform weight="25" waves2="0.99" waves2_scalex="0.066" waves2_scaley="0.02" waves2_freqx="-2" waves2_freqy="20" coefs="-0.9 0.4 0.3 0.8 0.1 -0.2"/><xform weight="0.5" linear="1" coefs="0.5 0 0 0.5 0 0"/></flame>`;
    const file = decodeFlameFile(xml)!;
    expect(
      file.warnings.some((w) => /Unsupported flame features/i.test(w)),
    ).toBe(false);
    const snap = decodeScene(file.scenes[0].encoded)!;
    expect(snap.transforms[0].variations).toEqual([
      {
        type: "waves2",
        weight: 0.99,
        waves2ScaleX: 0.066,
        waves2ScaleY: 0.02,
        waves2FreqX: -2,
        waves2FreqY: 20,
      },
    ]);
  });

  it("imports flam3 batch 5 by name with its parameters and no unsupported warning", () => {
    const xml = `<flame><xform weight="1" disc2_twist="0.4" cosine="0.1" popcorn="0.2" parabola="0.3" parabola_height="1.2" parabola_width="0.7" disc2="0.15" disc2_rot="0.9" secant2="0.05" arch="0.08" coefs="0.5 0 0 0.5 0.2 -0.1"/></flame>`;
    const file = decodeFlameFile(xml)!;
    expect(
      file.warnings.some((w) => /Unsupported flame features/i.test(w)),
    ).toBe(false);
    const snap = decodeScene(file.scenes[0].encoded)!;
    expect(snap.transforms[0].variations).toEqual([
      { type: "cosine", weight: 0.1 },
      { type: "popcorn", weight: 0.2 },
      {
        type: "parabola",
        weight: 0.3,
        parabolaHeight: 1.2,
        parabolaWidth: 0.7,
      },
      { type: "disc2", weight: 0.15, disc2Rot: 0.9, disc2Twist: 0.4 },
      { type: "secant2", weight: 0.05 },
      { type: "arch", weight: 0.08 },
    ]);
  });

  it("exports batch 5's non-default raw parameters and re-imports them; defaults write nothing", () => {
    const scene: SceneSnapshot = {
      ...toSnapshot(initialState(false)),
      transforms: [
        {
          id: 0,
          position: [0.2, -0.1, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0],
          variations: [
            { type: "parabola", weight: 0.4, parabolaHeight: 1.2 },
            {
              type: "waves2",
              weight: 0.3,
              waves2FreqY: 20,
              waves2ScaleY: 0.02,
            },
            { type: "disc2", weight: 0.2, disc2Twist: -0.5 },
          ],
        },
      ],
    };
    const exported = encodeFlameFile(scene, "batch5");
    expect(exported.xml).toContain('parabola_height="1.2"');
    expect(exported.xml).toContain('waves2_freqy="20"');
    expect(exported.xml).toContain('disc2_twist="-0.5"');
    expect(exported.xml).not.toContain("parabola_width");
    expect(exported.xml).not.toContain("waves2_scalex");
    expect(exported.xml).not.toContain("disc2_rot");
    const snap = decodeScene(decodeFlameFile(exported.xml)!.scenes[0].encoded)!;
    expect(snap.transforms[0].variations).toEqual([
      { type: "parabola", weight: 0.4, parabolaHeight: 1.2 },
      { type: "waves2", weight: 0.3, waves2ScaleY: 0.02, waves2FreqY: 20 },
      { type: "disc2", weight: 0.2, disc2Twist: -0.5 },
    ]);
  });

  it("imports flam3 batch 4 by name with its parameters and no unsupported warning", () => {
    const xml = `<flame><xform weight="1" pie_slices="5" pre_blur="0.5" flower="0.1" flower_petals="3" blob="0.2" blob_low="0.3" blob_waves="6" ngon="0.15" ngon_sides="4" ngon_power="2" fan2="0.25" fan2_x="0.5" fan2_y="-0.1" pie="0.05" pie_thickness="0.3" linear="0.4" coefs="0.5 0 0 0.5 0.2 -0.1"/></flame>`;
    const file = decodeFlameFile(xml)!;
    expect(
      file.warnings.some((w) => /Unsupported flame features/i.test(w)),
    ).toBe(false);
    const snap = decodeScene(file.scenes[0].encoded)!;
    // Attribute order is kept; pre_blur's position is immaterial (the
    // composers apply it before every summed term).
    expect(snap.transforms[0].variations).toEqual([
      { type: "pre_blur", weight: 0.5 },
      { type: "flower", weight: 0.1, flowerPetals: 3 },
      { type: "blob", weight: 0.2, blobLow: 0.3, blobWaves: 6 },
      { type: "ngon", weight: 0.15, ngonSides: 4, ngonPower: 2 },
      { type: "fan2", weight: 0.25, fan2X: 0.5, fan2Y: -0.1 },
      { type: "pie", weight: 0.05, pieSlices: 5, pieThickness: 0.3 },
      { type: "linear", weight: 0.4 },
    ]);
  });

  it("imports flam3 batch 7's complex functions by name with no unsupported warning", () => {
    const xml = `<flame><xform weight="1" exp="0.01" log="0.02" sin="0.03" cos="0.04" tan="0.05" sec="0.06" csc="0.07" cot="0.08" sinh="0.09" cosh="0.1" tanh="0.11" sech="0.12" csch="0.13" coth="0.14" coefs="0.5 0 0 0.5 0.2 -0.1"/></flame>`;
    const file = decodeFlameFile(xml)!;
    expect(
      file.warnings.some((w) => /Unsupported flame features/i.test(w)),
    ).toBe(false);
    const snap = decodeScene(file.scenes[0].encoded)!;
    expect(snap.transforms[0].variations).toEqual([
      { type: "exp", weight: 0.01 },
      { type: "log", weight: 0.02 },
      { type: "sin", weight: 0.03 },
      { type: "cos", weight: 0.04 },
      { type: "tan", weight: 0.05 },
      { type: "sec", weight: 0.06 },
      { type: "csc", weight: 0.07 },
      { type: "cot", weight: 0.08 },
      { type: "sinh", weight: 0.09 },
      { type: "cosh", weight: 0.1 },
      { type: "tanh", weight: 0.11 },
      { type: "sech", weight: 0.12 },
      { type: "csch", weight: 0.13 },
      { type: "coth", weight: 0.14 },
    ]);
  });

  it("exports batch 7's complex functions by their flam3 names and re-imports them", () => {
    const variations: Variation[] = [
      { type: "exp", weight: 0.01 },
      { type: "log", weight: 0.02 },
      { type: "sin", weight: 0.03 },
      { type: "cos", weight: 0.04 },
      { type: "tan", weight: 0.05 },
      { type: "sec", weight: 0.06 },
      { type: "csc", weight: 0.07 },
      { type: "cot", weight: 0.08 },
      { type: "sinh", weight: 0.09 },
      { type: "cosh", weight: 0.1 },
      { type: "tanh", weight: 0.11 },
      { type: "sech", weight: 0.12 },
      { type: "csch", weight: 0.13 },
      { type: "coth", weight: 0.14 },
    ];
    const scene: SceneSnapshot = {
      ...toSnapshot(initialState(false)),
      transforms: [
        {
          id: 0,
          position: [0.2, -0.1, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0],
          variations,
        },
      ],
    };
    const exported = encodeFlameFile(scene, "batch7");
    expect(exported.xml).toContain('coth="0.14"');
    const snap = decodeScene(decodeFlameFile(exported.xml)!.scenes[0].encoded)!;
    expect(snap.transforms[0].variations).toEqual(variations);
  });

  it("imports flam3 batch 10 by name with its parameters, flam3's alias spellings included", () => {
    const xml = `<flame><xform weight="1" cpow="0.1" cpow_r="1.4" cpow_i="0.3" cpow_power="3" curve="0.1" curve_xamp="1.5" curve_ylength="2" lazysusan="0.2" lazysusan_spin="0.8" lazysusan_x="0.3" oscilloscope="0.1" oscope_frequency="2" oscilloscope_damping="0.6" popcorn2="0.1" popcorn2_c="2.5" separation="0.1" separation_x="0.5" wedge="0.1" wedge_count="3" wedge_julia="0.1" wedge_julia_power="4" wedge_julia_dist="1" auger="0.1" auger_freq="3" mobius="0.1" Re_A="1" mobius_im_a="0.4" Im_D="-0.2" coefs="0.5 0 0 0.5 0.2 -0.1"/></flame>`;
    const file = decodeFlameFile(xml)!;
    expect(
      file.warnings.some((w) => /Unsupported flame features/i.test(w)),
    ).toBe(false);
    const snap = decodeScene(file.scenes[0].encoded)!;
    expect(snap.transforms[0].variations).toEqual([
      { type: "cpow", weight: 0.1, cpowR: 1.4, cpowI: 0.3, cpowPower: 3 },
      { type: "curve", weight: 0.1, curveXAmp: 1.5, curveYLength: 2 },
      { type: "lazysusan", weight: 0.2, lazysusanSpin: 0.8, lazysusanX: 0.3 },
      {
        type: "oscilloscope",
        weight: 0.1,
        oscilloscopeFrequency: 2,
        oscilloscopeDamping: 0.6,
      },
      { type: "popcorn2", weight: 0.1, popcorn2C: 2.5 },
      { type: "separation", weight: 0.1, separationX: 0.5 },
      { type: "wedge", weight: 0.1, wedgeCount: 3 },
      {
        type: "wedge_julia",
        weight: 0.1,
        wedgeJuliaPower: 4,
        wedgeJuliaDist: 1,
      },
      { type: "auger", weight: 0.1, augerFreq: 3 },
      {
        type: "mobius",
        weight: 0.1,
        mobiusReA: 1,
        mobiusImA: 0.4,
        mobiusImD: -0.2,
      },
    ]);
  });

  it("exports batch 10's parameters by the names flam3 writes, only where they leave its defaults", () => {
    const variations: Variation[] = [
      { type: "cpow", weight: 0.1, cpowR: 1.4, cpowPower: 1 },
      {
        type: "oscilloscope",
        weight: 0.1,
        oscilloscopeSeparation: 0.7,
        oscilloscopeFrequency: Math.PI,
      },
      { type: "auger", weight: 0.1, augerWeight: 0.8 },
      { type: "mobius", weight: 0.1, mobiusReA: 1, mobiusImD: -0.2 },
    ];
    const scene: SceneSnapshot = {
      ...toSnapshot(initialState(false)),
      transforms: [
        {
          id: 0,
          position: [0.2, -0.1, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0],
          variations,
        },
      ],
    };
    const exported = encodeFlameFile(scene, "batch10");
    expect(exported.xml).toContain('cpow_r="1.4"');
    expect(exported.xml).not.toContain("cpow_power");
    expect(exported.xml).toContain('oscilloscope_separation="0.7"');
    expect(exported.xml).not.toContain("frequency");
    expect(exported.xml).toContain('mobius_re_a="1"');
    expect(exported.xml).toContain('mobius_im_d="-0.2"');
    const snap = decodeScene(decodeFlameFile(exported.xml)!.scenes[0].encoded)!;
    expect(snap.transforms[0].variations).toEqual([
      { type: "cpow", weight: 0.1, cpowR: 1.4 },
      { type: "oscilloscope", weight: 0.1, oscilloscopeSeparation: 0.7 },
      ...variations.slice(2),
    ]);
  });

  it("imports flam3 batch 9 by name with its parameters and no unsupported warning", () => {
    const xml = `<flame><xform weight="1" whorl_outside="0.7" cell="0.1" cell_size="1.5" escher="0.2" escher_beta="0.8" modulus="0.3" modulus_x="0.6" modulus_y="-0.3" splits="0.2" splits_x="1" splits_y="-1" stripes="0.3" stripes_space="0.5" stripes_warp="2" whorl="0.6" whorl_inside="0.5" flux="0.25" flux_spread="0.75" coefs="0.5 0 0 0.5 0.2 -0.1"/></flame>`;
    const file = decodeFlameFile(xml)!;
    expect(
      file.warnings.some((w) => /Unsupported flame features/i.test(w)),
    ).toBe(false);
    const snap = decodeScene(file.scenes[0].encoded)!;
    expect(snap.transforms[0].variations).toEqual([
      { type: "cell", weight: 0.1, cellSize: 1.5 },
      { type: "escher", weight: 0.2, escherBeta: 0.8 },
      { type: "modulus", weight: 0.3, modulusX: 0.6, modulusY: -0.3 },
      { type: "splits", weight: 0.2, splitsX: 1, splitsY: -1 },
      { type: "stripes", weight: 0.3, stripesSpace: 0.5, stripesWarp: 2 },
      { type: "whorl", weight: 0.6, whorlInside: 0.5, whorlOutside: 0.7 },
      { type: "flux", weight: 0.25, fluxSpread: 0.75 },
    ]);
  });

  it("exports batch 9's parameters by flam3's names only where they leave its defaults", () => {
    const variations: Variation[] = [
      { type: "cell", weight: 0.1, cellSize: 1 },
      { type: "escher", weight: 0.2, escherBeta: 0.8 },
      { type: "modulus", weight: 0.3, modulusX: 0.6, modulusY: -0.3 },
      { type: "splits", weight: 0.2, splitsX: 1, splitsY: -1 },
      { type: "stripes", weight: 0.3, stripesSpace: 0.5, stripesWarp: 2 },
      { type: "whorl", weight: 0.6, whorlInside: 0.5, whorlOutside: 0.7 },
      { type: "flux", weight: 0.25, fluxSpread: 0.75 },
    ];
    const scene: SceneSnapshot = {
      ...toSnapshot(initialState(false)),
      transforms: [
        {
          id: 0,
          position: [0.2, -0.1, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0],
          variations,
        },
      ],
    };
    const exported = encodeFlameFile(scene, "batch9");
    expect(exported.xml).not.toContain("cell_size");
    expect(exported.xml).toContain('escher_beta="0.8"');
    expect(exported.xml).toContain('whorl_outside="0.7"');
    const snap = decodeScene(decodeFlameFile(exported.xml)!.scenes[0].encoded)!;
    expect(snap.transforms[0].variations).toEqual([
      { type: "cell", weight: 0.1 },
      ...variations.slice(1),
    ]);
  });

  it("imports flam3 batch 8's geometric warps by name with no unsupported warning", () => {
    const xml = `<flame><xform weight="1" square="0.01" boarders="0.02" butterfly="0.03" edisc="0.04" elliptic="0.05" foci="0.06" loonie="0.07" polar2="0.08" scry="0.09" coefs="0.5 0 0 0.5 0.2 -0.1"/></flame>`;
    const file = decodeFlameFile(xml)!;
    expect(
      file.warnings.some((w) => /Unsupported flame features/i.test(w)),
    ).toBe(false);
    const snap = decodeScene(file.scenes[0].encoded)!;
    expect(snap.transforms[0].variations).toEqual([
      { type: "square", weight: 0.01 },
      { type: "boarders", weight: 0.02 },
      { type: "butterfly", weight: 0.03 },
      { type: "edisc", weight: 0.04 },
      { type: "elliptic", weight: 0.05 },
      { type: "foci", weight: 0.06 },
      { type: "loonie", weight: 0.07 },
      { type: "polar2", weight: 0.08 },
      { type: "scry", weight: 0.09 },
    ]);
  });

  it("exports batch 8's geometric warps by their flam3 names and re-imports them", () => {
    const variations: Variation[] = [
      { type: "square", weight: 0.01 },
      { type: "boarders", weight: 0.02 },
      { type: "butterfly", weight: 0.03 },
      { type: "edisc", weight: 0.04 },
      { type: "elliptic", weight: 0.05 },
      { type: "foci", weight: 0.06 },
      { type: "loonie", weight: 0.07 },
      { type: "polar2", weight: 0.08 },
      { type: "scry", weight: 0.09 },
    ];
    const scene: SceneSnapshot = {
      ...toSnapshot(initialState(false)),
      transforms: [
        {
          id: 0,
          position: [0.2, -0.1, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0],
          variations,
        },
      ],
    };
    const exported = encodeFlameFile(scene, "batch8");
    expect(exported.xml).toContain('polar2="0.08"');
    expect(exported.xml).toContain('scry="0.09"');
    const snap = decodeScene(decodeFlameFile(exported.xml)!.scenes[0].encoded)!;
    expect(snap.transforms[0].variations).toEqual(variations);
  });

  it("imports flam3 batch 6 by name with its parameters and no unsupported warning", () => {
    const xml = `<flame><xform weight="1" wedge_sph_count="3" rays="0.1" tangent="0.05" blade="0.2" conic="0.3" conic_eccentricity="0.6" conic_holes="0.2" split="0.25" split_xsize="0.8" twintrian="0.15" bent2="0.4" bent2_y="-0.5" wedge_sph="0.35" wedge_sph_angle="0.7" wedge_sph_hole="0.1" wedge_sph_swirl="0.2" split_ysize="1.5" bent2_x="2" coefs="0.5 0 0 0.5 0.2 -0.1"/></flame>`;
    const file = decodeFlameFile(xml)!;
    expect(
      file.warnings.some((w) => /Unsupported flame features/i.test(w)),
    ).toBe(false);
    const snap = decodeScene(file.scenes[0].encoded)!;
    expect(snap.transforms[0].variations).toEqual([
      { type: "rays", weight: 0.1 },
      { type: "tangent", weight: 0.05 },
      { type: "blade", weight: 0.2 },
      {
        type: "conic",
        weight: 0.3,
        conicEccentricity: 0.6,
        conicHoles: 0.2,
      },
      { type: "split", weight: 0.25, splitXSize: 0.8, splitYSize: 1.5 },
      { type: "twintrian", weight: 0.15 },
      { type: "bent2", weight: 0.4, bent2X: 2, bent2Y: -0.5 },
      {
        type: "wedge_sph",
        weight: 0.35,
        wedgeSphAngle: 0.7,
        wedgeSphHole: 0.1,
        wedgeSphCount: 3,
        wedgeSphSwirl: 0.2,
      },
    ]);
  });

  it("exports batch 6's non-default raw parameters and re-imports them; defaults write nothing", () => {
    const scene: SceneSnapshot = {
      ...toSnapshot(initialState(false)),
      transforms: [
        {
          id: 0,
          position: [0.2, -0.1, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0],
          variations: [
            { type: "bent2", weight: 0.4, bent2X: 1, bent2Y: -0.5 },
            {
              type: "wedge_sph",
              weight: 0.3,
              wedgeSphCount: 1,
              wedgeSphAngle: 0.7,
            },
            { type: "conic", weight: 0.2, conicEccentricity: 0.6 },
            { type: "split", weight: 0.1, splitYSize: 1.5 },
          ],
        },
      ],
    };
    const exported = encodeFlameFile(scene, "batch6");
    expect(exported.xml).toContain('bent2_y="-0.5"');
    expect(exported.xml).toContain('wedge_sph_angle="0.7"');
    expect(exported.xml).toContain('conic_eccentricity="0.6"');
    expect(exported.xml).toContain('split_ysize="1.5"');
    expect(exported.xml).not.toContain("bent2_x");
    expect(exported.xml).not.toContain("wedge_sph_count");
    expect(exported.xml).not.toContain("conic_holes");
    expect(exported.xml).not.toContain("split_xsize");
    const snap = decodeScene(decodeFlameFile(exported.xml)!.scenes[0].encoded)!;
    expect(snap.transforms[0].variations).toEqual([
      { type: "bent2", weight: 0.4, bent2Y: -0.5 },
      { type: "wedge_sph", weight: 0.3, wedgeSphAngle: 0.7 },
      { type: "conic", weight: 0.2, conicEccentricity: 0.6 },
      { type: "split", weight: 0.1, splitYSize: 1.5 },
    ]);
  });

  it("keeps a pre_blur beside linear as a variation list rather than folding it into the affine", () => {
    const xml = `<flame><xform weight="1" linear="1" pre_blur="0.2" coefs="0.5 0 0 0.5 0.2 -0.1"/></flame>`;
    const snap = decodeScene(decodeFlameFile(xml)!.scenes[0].encoded)!;
    expect(snap.transforms[0].variations).toEqual([
      { type: "linear", weight: 1 },
      { type: "pre_blur", weight: 0.2 },
    ]);
  });

  it("exports batch 4's non-default raw parameters and re-imports them; defaults write nothing", () => {
    const scene: SceneSnapshot = {
      ...toSnapshot(initialState(false)),
      transforms: [
        {
          id: 0,
          position: [0.2, -0.1, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0],
          variations: [
            { type: "ngon", weight: 0.4, ngonSides: 5, ngonCorners: 1.5 },
            { type: "pie", weight: 0.3, pieThickness: 0.5, pieRotation: 1 },
            { type: "pre_blur", weight: 0.2 },
          ],
        },
      ],
    };
    const exported = encodeFlameFile(scene, "batch4");
    expect(exported.xml).toContain('ngon_corners="1.5"');
    expect(exported.xml).toContain('pie_rotation="1"');
    expect(exported.xml).toContain('pre_blur="0.2"');
    expect(exported.xml).not.toContain("ngon_sides");
    expect(exported.xml).not.toContain("pie_thickness");
    const snap = decodeScene(decodeFlameFile(exported.xml)!.scenes[0].encoded)!;
    expect(snap.transforms[0].variations).toEqual([
      { type: "ngon", weight: 0.4, ngonCorners: 1.5 },
      { type: "pie", weight: 0.3, pieRotation: 1 },
      { type: "pre_blur", weight: 0.2 },
    ]);
  });

  it("exports a non-unit rectangles size and re-imports it; a unit size writes nothing", () => {
    const scene: SceneSnapshot = {
      ...toSnapshot(initialState(false)),
      transforms: [
        {
          id: 0,
          position: [0.2, -0.1, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0],
          variations: [
            {
              type: "rectangles",
              weight: 0.75,
              rectanglesX: 0.4,
              rectanglesY: 1,
            },
          ],
        },
      ],
    };
    const exported = encodeFlameFile(scene, "rectangles");
    expect(exported.xml).toContain('rectangles_x="0.4"');
    expect(exported.xml).not.toContain("rectangles_y");
    const snap = decodeScene(decodeFlameFile(exported.xml)!.scenes[0].encoded)!;
    expect(snap.transforms[0].variations).toEqual([
      { type: "rectangles", weight: 0.75, rectanglesX: 0.4 },
    ]);
  });

  it("leaves a parametric variation's params absent when the file writes only the weight", () => {
    const xml = `<flame><xform weight="1" julian="1" coefs="0.5 0 0 0.5 0 0"/></flame>`;
    const file = decodeFlameFile(xml);
    const snap = decodeScene(file!.scenes[0].encoded);
    expect(snap!.transforms[0].variations).toEqual([
      { type: "julian", weight: 1 },
    ]);
  });

  it("round-trips parametric parameters through export and re-import", () => {
    const scene: SceneSnapshot = {
      ...toSnapshot(initialState(false)),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0],
          variations: [
            { type: "julian", weight: 1, julianPower: 3, julianDist: 1.5 },
          ],
        },
        {
          id: 1,
          position: [0.2, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0],
          variations: [{ type: "curl", weight: 1, curlC1: 0.5, curlC2: -1 }],
        },
      ],
    };
    const exported = encodeFlameFile(scene, "params round-trip");
    expect(
      exported.warnings.some((w) => /parametric|julian|curl/i.test(w)),
    ).toBe(false);
    const reimported = decodeFlameFile(exported.xml);
    expect(reimported).not.toBeNull();
    const snap = decodeScene(reimported!.scenes[0].encoded);
    expect(snap!.transforms[0].variations).toEqual([
      { type: "julian", weight: 1, julianPower: 3, julianDist: 1.5 },
    ]);
    expect(snap!.transforms[1].variations).toEqual([
      { type: "curl", weight: 1, curlC1: 0.5, curlC2: -1 },
    ]);
  });

  it("exports authored bipolar and PDJ attributes and re-imports their values", () => {
    const scene: SceneSnapshot = {
      ...toSnapshot(initialState(false)),
      transforms: [
        {
          id: 0,
          position: [0.2, -0.1, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0],
          variations: [
            { type: "bipolar", weight: 0.75, bipolarShift: 1.25 },
            {
              type: "pdj",
              weight: 1,
              pdjA: -1.5,
              pdjB: 2,
              pdjC: 0.25,
              pdjD: -0.75,
            },
          ],
        },
      ],
    };
    const exported = encodeFlameFile(scene, "new params");
    expect(exported.xml).toContain('bipolar_shift="1.25"');
    expect(exported.xml).toContain('pdj_a="-1.5"');
    expect(exported.xml).toContain('pdj_d="-0.75"');
    const reimported = decodeFlameFile(exported.xml)!;
    const snap = decodeScene(reimported.scenes[0].encoded)!;
    expect(snap.transforms[0].variations).toEqual(
      scene.transforms[0].variations,
    );
  });

  it("exports a classic-parameterized entry as the bare weight — flam3's absent-means-default convention", () => {
    const scene: SceneSnapshot = {
      ...toSnapshot(initialState(false)),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0],
          // julian_power="1" julian_dist="1" is what the resolver would
          // hand back anyway: writing them would be noise.
          variations: [{ type: "julian", weight: 2, julianPower: 1 }],
        },
      ],
    };
    const exported = encodeFlameFile(scene, "classic params");
    expect(exported.xml).toContain('julian="2"');
    expect(exported.xml).not.toContain("julian_power");
    expect(exported.xml).not.toContain("julian_dist");
  });

  it("imports a post transform on a nonlinear map as the map's own post-affine, leaving coefs untouched", () => {
    const xml = `<flame><xform weight="1" spherical="1" coefs="0.5 0 0 0.5 0.1 0.2" post="0 1 -1 0 0.3 0.4"/></flame>`;
    const file = decodeFlameFile(xml);
    expect(file).not.toBeNull();
    // The post is no longer dropped — no shape warning.
    expect(file!.warnings.some((w) => /post transform/i.test(w))).toBe(false);

    const snap = decodeScene(file!.scenes[0].encoded);
    expect(snap).not.toBeNull();
    expect(snap!.transforms[0].variations).toEqual([
      { type: "spherical", weight: 1 },
    ]);
    const got = coefsOf(snap!.transforms[0]);
    const want = [0.5, 0, 0, 0.5, 0.1, 0.2];
    for (let i = 0; i < 6; i++) expect(got[i]).toBeCloseTo(want[i], 3);
    // flam3's post="a b c d e f" (x' = a·x + c·y + e, y' = b·x + d·y + f)
    // rides Transform.post as a row-major 3x3 with the identity z
    // row/column, and the translation in t.
    expect(snap!.transforms[0].post).toEqual({
      m: [0, -1, 0, 1, 0, 0, 0, 0, 1],
      t: [0.3, 0.4, 0],
    });
  });

  it("imports a chaos row without any warning, truncating a column past the base transform count", () => {
    // A single-xform system: base transform count is 1, so entry 1 (toward
    // a second base map that doesn't exist) is truncated away per flam3's
    // parser rule, leaving only entry 0 — which is 1, i.e. trivial — so the
    // row is left off the transform entirely.
    const xml = `<flame><xform weight="1" chaos="1 0" coefs="0.5 0 0 0.5 0 0"/></flame>`;
    const file = decodeFlameFile(xml);
    expect(file).not.toBeNull();
    expect(file!.warnings.some((w) => /xaos/i.test(w))).toBe(false);
    const snap = decodeScene(file!.scenes[0].encoded);
    expect(snap).not.toBeNull();
    expect(snap!.transforms).toHaveLength(1);
    expect(snap!.transforms[0].chaos).toBeUndefined();
  });

  it("imports a hidden and a half-visible map's opacity without a warning, and leaves an opaque one absent", () => {
    const xml = `<flame><xform weight="1" opacity="0" coefs="0.5 0 0 0.5 0 0"/><xform weight="1" opacity="0.5" coefs="0.4 0 0 0.4 0.2 0.2"/><xform weight="1" opacity="1" coefs="0.4 0 0 0.4 -0.2 0.2"/></flame>`;
    const file = decodeFlameFile(xml);
    expect(file).not.toBeNull();
    expect(file!.warnings.filter((w) => /opacity/i.test(w))).toEqual([]);

    const snap = decodeScene(file!.scenes[0].encoded);
    expect(snap).not.toBeNull();
    expect(snap!.transforms.map((t) => t.opacity)).toEqual([0, 0.5, undefined]);
  });

  it("clamps an out-of-range opacity into [0, 1]", () => {
    const xml = `<flame><xform weight="1" opacity="-1" coefs="0.5 0 0 0.5 0 0"/><xform weight="1" opacity="7" coefs="0.4 0 0 0.4 0.2 0.2"/></flame>`;
    const snap = decodeScene(decodeFlameFile(xml)!.scenes[0].encoded)!;
    expect(snap.transforms.map((t) => t.opacity)).toEqual([0, undefined]);
  });

  it("warns that a final xform's partial opacity is ignored, and stores none on the lens", () => {
    const xml = `<flame><xform weight="1" coefs="0.5 0 0 0.5 0 0"/><finalxform opacity="0.5" color_speed="0" coefs="0.9 0 0 0.9 0 0"/></flame>`;
    const file = decodeFlameFile(xml)!;
    expect(file.warnings.filter((w) => /opacity/i.test(w))).toHaveLength(1);
    const snap = decodeScene(file.scenes[0].encoded)!;
    expect(snap.finalTransform?.opacity).toBeUndefined();
  });

  it("exports a map's opacity onto every kaleidoscope copy and reads it back", () => {
    const scene = {
      ...toSnapshot(initialState(false)),
      symmetry: { order: 2, plane: "xy" as const },
      transforms: [
        {
          id: 0,
          position: [0.2, -0.1, 0] as [number, number, number],
          rotation: [0, 0, 0] as [number, number, number],
          scale: [0.5, 0.5, 0] as [number, number, number],
          opacity: 0.25,
        },
        {
          id: 1,
          position: [-0.2, 0.1, 0] as [number, number, number],
          rotation: [0, 0, 0] as [number, number, number],
          scale: [0.5, 0.5, 0] as [number, number, number],
        },
      ],
    };
    const exported = encodeFlameFile(scene, "opacity");
    expect(exported.xml.match(/opacity="0.25"/g)).toHaveLength(2);
    expect(exported.xml.match(/opacity=/g)).toHaveLength(2);
    const snap = decodeScene(decodeFlameFile(exported.xml)!.scenes[0].encoded)!;
    expect(snap.transforms.map((t) => t.opacity)).toEqual([
      0.25,
      undefined,
      0.25,
      undefined,
    ]);
  });

  it("imports an Apophysis-style <palette> hex block as a full-resolution ramp", () => {
    const hex = Array.from({ length: 256 }, (_, i) => {
      if (i === 0) return "ff0000";
      if (i === 255) return "0000ff";
      return "808080";
    }).join("");
    const xml = `<flame><xform weight="1" coefs="0.5 0 0 0.5 0 0"/><palette count="256" format="RGB">${hex}</palette></flame>`;

    const snap = loadFirstScene(xml);
    expect(snap.customPalette).toBeDefined();
    const palette = snap.customPalette!;
    if (!("kind" in palette)) throw new Error("expected a ramp palette");
    expect(palette.entries).toHaveLength(256);
    expect(palette.entries[0]).toEqual([1, 0, 0]);
    expect(palette.entries[255]).toEqual([0, 0, 1]);
    // An interior entry keeps its own color — the 8-stop point-sample this
    // module used to take never let one survive to the scene.
    expect(palette.entries[128]).toEqual([0x80 / 255, 0x80 / 255, 0x80 / 255]);
    expect(snap.flame.paletteId).toBe("custom");
    expect(snap.rampPaletteId).toBe("custom");
  });

  it("imports flam3-style <color> entries as a ramp with every entry", () => {
    const xml = `<flame><xform weight="1" coefs="0.5 0 0 0.5 0 0"/><color index="0" rgb="255 0 0"/><color index="1" rgb="0 255 0"/><color index="2" rgb="0 0 255"/><color index="3" rgb="255 255 0"/></flame>`;

    const snap = loadFirstScene(xml);
    expect(snap.customPalette).toBeDefined();
    const palette = snap.customPalette!;
    if (!("kind" in palette)) throw new Error("expected a ramp palette");
    expect(palette.entries).toHaveLength(4);
    expect(palette.entries[0]).toEqual([1, 0, 0]);
    expect(palette.entries[3]).toEqual([1, 1, 0]);
  });

  it("preserves a banded palette's bright band and hard hue jump end to end", () => {
    // The import-path twin of palette.test.ts's banded-ramp acceptance
    // test: a one-entry bright band amid black and an adjacent-entry
    // red→blue jump — the features an 8-stop point sample flattened — must
    // survive the whole import → encode → decodeScene chain (which also
    // exercises the ramp wire form's validator against a real import).
    const hex = Array.from({ length: 256 }, (_, i) => {
      if (i === 100) return "ffffff";
      if (i === 200) return "ff0000";
      if (i === 201) return "0000ff";
      return "000000";
    }).join("");
    const xml = `<flame><xform weight="1" coefs="0.5 0 0 0.5 0 0"/><palette count="256" format="RGB">${hex}</palette></flame>`;

    const snap = loadFirstScene(xml);
    const palette = snap.customPalette!;
    if (!("kind" in palette)) throw new Error("expected a ramp palette");
    expect(palette.entries[100]).toEqual([1, 1, 1]);
    expect(palette.entries[200]).toEqual([1, 0, 0]);
    expect(palette.entries[201]).toEqual([0, 0, 1]);
    expect(palette.entries[99]).toEqual([0, 0, 0]);
  });

  it("leaves the palette at its default when the flame carries none", () => {
    const defaultPaletteId = toSnapshot(initialState(false)).flame.paletteId;
    const xml = `<flame><xform weight="1" coefs="0.5 0 0 0.5 0 0"/></flame>`;
    const snap = loadFirstScene(xml);
    expect(snap.customPalette).toBeUndefined();
    expect(snap.flame.paletteId).toBe(defaultPaletteId);
  });

  it("maps brightness/gamma/vibrancy header attributes", () => {
    const xml = `<flame brightness="8" gamma="3" vibrancy="0.5"><xform weight="1" coefs="0.5 0 0 0.5 0 0"/></flame>`;
    const snap = loadFirstScene(xml);
    // No size/scale: the corpus-median κ, inside the gamma curve.
    expect(snap.flame.exposure).toBeCloseTo(
      (FLAM3_BRIGHTNESS_KAPPA_FALLBACK * 8) ** (1 / 3),
      3,
    );
    expect(snap.flame.gamma).toBeCloseTo(3, 3);
    expect(snap.flame.vibrancy).toBeCloseTo(0.5, 3);
  });

  it("imports a non-negative highlight_power as the flame's highlightPower", () => {
    const snap = loadFirstScene(
      `<flame highlight_power="1"><xform weight="1" coefs="0.5 0 0 0.5 0 0"/></flame>`,
    );
    expect(snap.flame.highlightPower).toBe(1);
  });

  it("leaves highlightPower absent for flam3's off value and for no attribute", () => {
    const off = loadFirstScene(
      `<flame highlight_power="-1"><xform weight="1" coefs="0.5 0 0 0.5 0 0"/></flame>`,
    );
    const none = loadFirstScene(
      `<flame><xform weight="1" coefs="0.5 0 0 0.5 0 0"/></flame>`,
    );
    expect("highlightPower" in off.flame).toBe(false);
    expect("highlightPower" in none.flame).toBe(false);
  });

  it("round-trips highlightPower through export, and writes -1 when absent", () => {
    const base = toSnapshot(initialState(false));
    const lit = encodeFlameFile(
      { ...base, flame: { ...base.flame, highlightPower: 0.5 } },
      "lit",
    ).xml;
    expect(lit).toContain('highlight_power="0.5"');
    const back = decodeScene(decodeFlameFile(lit)!.scenes[0].encoded)!;
    expect(back.flame.highlightPower).toBe(0.5);
    expect(encodeFlameFile(base, "plain").xml).toContain(
      'highlight_power="-1"',
    );
  });

  it("imports brightness inside the gamma curve, not as a linear multiplier", () => {
    const at = (gamma: number) =>
      loadFirstScene(
        `<flame size="800 600" scale="400" brightness="15" gamma="${gamma}"><xform weight="1" coefs="0.5 0 0 0.5 0 0"/></flame>`,
      ).flame.exposure;
    // The same brightness flattens toward 1 as gamma rises.
    expect(at(2)).toBeGreaterThan(at(3.5));
    expect(at(3.5)).toBeGreaterThan(at(5));
  });

  it("imports a hot Electric Sheep header well below the old brightness/4", () => {
    // electricsheep.247.26977's header: brightness 15, gamma 3.5.
    const snap = loadFirstScene(
      `<flame size="800 592" scale="658.27" brightness="15" gamma="3.5"><xform weight="1" coefs="0.5 0 0 0.5 0 0"/></flame>`,
    );
    expect(snap.flame.exposure).toBeLessThan(15 / 4);
    expect(snap.flame.exposure).toBeGreaterThan(2);
  });

  it("imports a dimmer exposure for a genome framing more world area", () => {
    const at = (scale: number) =>
      loadFirstScene(
        `<flame size="800 600" scale="${scale}" brightness="4" gamma="4"><xform weight="1" coefs="0.5 0 0 0.5 0 0"/></flame>`,
      ).flame.exposure;
    expect(at(400)).toBeGreaterThan(at(100));
  });

  it("falls back to the corpus-median κ when the genome's scale is unusable", () => {
    const snap = loadFirstScene(
      `<flame size="800 592" scale="nan" brightness="4" gamma="4"><xform weight="1" coefs="0.5 0 0 0.5 0 0"/></flame>`,
    );
    expect(snap.flame.exposure).toBeCloseTo(
      (FLAM3_BRIGHTNESS_KAPPA_FALLBACK * 4) ** (1 / 4),
      3,
    );
  });

  it("clamps brightness/gamma header attributes to our range", () => {
    const xml = `<flame brightness="100" gamma="0.1"><xform weight="1" coefs="0.5 0 0 0.5 0 0"/></flame>`;
    const snap = loadFirstScene(xml);
    expect(snap.flame.exposure).toBeCloseTo(4, 3);
    expect(snap.flame.gamma).toBeCloseTo(1, 3);
  });

  it("reads supersample from either `supersample` or the `oversample` alias", () => {
    const snapA = loadFirstScene(
      `<flame supersample="2"><xform weight="1" coefs="0.5 0 0 0.5 0 0"/></flame>`,
    );
    expect(snapA.flame.supersample).toBe(2);

    const snapB = loadFirstScene(
      `<flame oversample="2"><xform weight="1" coefs="0.5 0 0 0.5 0 0"/></flame>`,
    );
    expect(snapB.flame.supersample).toBe(2);
  });

  it("maps estimator_radius", () => {
    const xml = `<flame estimator_radius="5"><xform weight="1" coefs="0.5 0 0 0.5 0 0"/></flame>`;
    const snap = loadFirstScene(xml);
    expect(snap.flame.estimatorRadius).toBe(5);
  });

  it("defaults to the identity affine when coefs is absent", () => {
    const xml = `<flame><xform weight="1"/></flame>`;
    const snap = loadFirstScene(xml);
    const got = coefsOf(snap.transforms[0]);
    const want = [1, 0, 0, 1, 0, 0];
    for (let i = 0; i < 6; i++) expect(got[i]).toBeCloseTo(want[i], 3);
  });

  it("drops a flame whose only xform has too few coefs numbers", () => {
    const xml = `<flame name="bad"><xform weight="1" coefs="1 2 3"/></flame>`;
    const file = decodeFlameFile(xml);
    expect(file).not.toBeNull();
    expect(file!.scenes).toEqual([]);
    expect(file!.warnings.some((w) => /malformed coefficient/i.test(w))).toBe(
      true,
    );
    expect(file!.warnings.some((w) => /no usable transforms/i.test(w))).toBe(
      true,
    );
  });

  it("drops a flame whose only xform has non-numeric coefs", () => {
    const xml = `<flame name="bad2"><xform weight="1" coefs="a b c d e f"/></flame>`;
    const file = decodeFlameFile(xml);
    expect(file).not.toBeNull();
    expect(file!.scenes).toEqual([]);
    expect(file!.warnings.some((w) => /malformed coefficient/i.test(w))).toBe(
      true,
    );
  });

  it("imports a finalxform with a nonlinear variation", () => {
    const xml = `<flame><xform weight="1" coefs="1 0 0 1 0 0"/><finalxform spherical="1" coefs="0.5 0 0 0.5 0 0"/></flame>`;
    const snap = loadFirstScene(xml);
    expect(snap.finalTransform).toBeDefined();
    expect(snap.finalTransform!.variations).toEqual([
      { type: "spherical", weight: 1 },
    ]);
    const got = coefsOf(snap.finalTransform!);
    const want = [0.5, 0, 0, 0.5, 0, 0];
    for (let i = 0; i < 6; i++) expect(got[i]).toBeCloseTo(want[i], 3);
  });

  it("truncates a flame's transforms at MAX_TRANSFORMS and warns", () => {
    const xforms = Array.from(
      { length: 300 },
      () => `<xform weight="1" coefs="0.5 0 0 0.5 0 0"/>`,
    ).join("");
    const xml = `<flame name="huge">${xforms}</flame>`;
    const file = decodeFlameFile(xml);
    expect(file).not.toBeNull();
    expect(
      file!.warnings.some((w) => w.includes(`first ${MAX_TRANSFORMS}`)),
    ).toBe(true);

    const snap = decodeScene(file!.scenes[0].encoded);
    expect(snap).not.toBeNull();
    expect(snap!.transforms).toHaveLength(MAX_TRANSFORMS);
  });

  it("caps the flames read from one file at the collection size and warns", () => {
    const flames = Array.from(
      { length: COLLECTION_CAP + 1 },
      (_, i) =>
        `<flame name="f${i}"><xform weight="1" coefs="0.5 0 0 0.5 0 0"/></flame>`,
    ).join("");
    const file = decodeFlameFile(`<flames>${flames}</flames>`);
    expect(file).not.toBeNull();
    expect(file!.scenes).toHaveLength(COLLECTION_CAP);
    // File order is kept: the dropped flame is the LAST one, not an arbitrary one.
    expect(file!.scenes[0].name).toBe("f0");
    expect(file!.scenes[COLLECTION_CAP - 1].name).toBe(
      `f${COLLECTION_CAP - 1}`,
    );
    expect(
      file!.warnings.some((w) => w.includes(`first ${COLLECTION_CAP} flames`)),
    ).toBe(true);
  });

  it("clamps an oversized variation weight to the maximum", () => {
    const xml = `<flame><xform weight="1" spherical="500" coefs="0.5 0 0 0.5 0 0"/></flame>`;
    const snap = loadFirstScene(xml);
    expect(snap.transforms[0].variations).toEqual([
      { type: "spherical", weight: 100 },
    ]);
  });

  it("reads an xform's `color` attribute as its palette index", () => {
    const xml = `<flame><xform weight="1" color="0.25" coefs="0.5 0 0 0.5 0 0"/><xform weight="1" color="0.8" coefs="0.5 0 0 0.5 0.2 0"/></flame>`;
    const snap = loadFirstScene(xml);
    expect(snap.transforms[0].colorIndex).toBe(0.25);
    expect(snap.transforms[1].colorIndex).toBe(0.8);
  });

  it("converts the legacy `symmetry` attribute to a color speed", () => {
    // speed = (1 - symmetry) / 2: flam3's default 0 is the halfway blend,
    // 1 is a color-pinning "symmetry xform", -1 snaps straight to the slot.
    const xml = `<flame>
      <xform weight="1" symmetry="0" coefs="0.5 0 0 0.5 0 0"/>
      <xform weight="1" symmetry="1" coefs="0.5 0 0 0.5 0.2 0"/>
      <xform weight="1" symmetry="-1" coefs="0.5 0 0 0.5 0 0.2"/>
    </flame>`;
    const snap = loadFirstScene(xml);
    // persist.ts canonicalizes the default speed to absent — same meaning.
    expect(snap.transforms[0].colorSpeed ?? DEFAULT_COLOR_SPEED).toBe(0.5);
    expect(snap.transforms[1].colorSpeed).toBe(0);
    expect(snap.transforms[2].colorSpeed).toBe(1);
  });

  it("reads the modern `color_speed` attribute directly", () => {
    const xml = `<flame><xform weight="1" color_speed="0.3" coefs="0.5 0 0 0.5 0 0"/></flame>`;
    const snap = loadFirstScene(xml);
    expect(snap.transforms[0].colorSpeed).toBe(0.3);
  });

  it("prefers `color_speed` over the legacy `symmetry` when both are present", () => {
    // symmetry="0" would be speed 0.5; the modern attribute wins in either
    // attribute order, so a hand-edited file can't flip the reading.
    const xml = `<flame>
      <xform weight="1" symmetry="0" color_speed="0.9" coefs="0.5 0 0 0.5 0 0"/>
      <xform weight="1" color_speed="0.9" symmetry="0" coefs="0.5 0 0 0.5 0.2 0"/>
    </flame>`;
    const snap = loadFirstScene(xml);
    expect(snap.transforms[0].colorSpeed).toBe(0.9);
    expect(snap.transforms[1].colorSpeed).toBe(0.9);
  });

  it("clamps out-of-range color attributes into [0, 1]", () => {
    const xml = `<flame>
      <xform weight="1" color="1.7" color_speed="4" coefs="0.5 0 0 0.5 0 0"/>
      <xform weight="1" color="-0.3" symmetry="-9" coefs="0.5 0 0 0.5 0.2 0"/>
    </flame>`;
    const snap = loadFirstScene(xml);
    expect(snap.transforms[0].colorIndex).toBe(1);
    expect(snap.transforms[0].colorSpeed).toBe(1);
    expect(snap.transforms[1].colorIndex).toBe(0);
    expect(snap.transforms[1].colorSpeed).toBe(1); // (1 + 9) / 2, clamped
  });

  it("leaves the color keys absent for unparseable color attributes", () => {
    const xml = `<flame><xform weight="1" color="wat" color_speed="" symmetry="NaN" coefs="0.5 0 0 0.5 0 0"/></flame>`;
    const snap = loadFirstScene(xml);
    expect(snap.transforms[0].colorIndex).toBeUndefined();
    expect(snap.transforms[0].colorSpeed).toBeUndefined();
  });

  it("falls back to `symmetry` when `color_speed` is unparseable", () => {
    const xml = `<flame><xform weight="1" color_speed="wat" symmetry="1" coefs="0.5 0 0 0.5 0 0"/></flame>`;
    const snap = loadFirstScene(xml);
    expect(snap.transforms[0].colorSpeed).toBe(0);
  });

  it("imports an xform with no color attributes with both keys absent", () => {
    // Absent ⇒ the derived slot and DEFAULT_COLOR_SPEED apply at render time;
    // storing a value here would freeze what should stay derived.
    const xml = `<flame><xform weight="1" coefs="0.5 0 0 0.5 0 0"/><xform weight="1" coefs="0.5 0 0 0.5 0.2 0"/></flame>`;
    const snap = loadFirstScene(xml);
    expect(snap.transforms[0].colorIndex).toBeUndefined();
    expect(snap.transforms[0].colorSpeed).toBeUndefined();
    expect(snap.transforms[1].colorIndex).toBeUndefined();
    expect(snap.transforms[1].colorSpeed).toBeUndefined();
  });

  it("imports a finalxform's color attributes onto the final transform", () => {
    const xml = `<flame><xform weight="1" coefs="0.5 0 0 0.5 0 0"/><finalxform color="0.4" color_speed="0" coefs="1 0 0 1 0 0"/></flame>`;
    const snap = loadFirstScene(xml);
    expect(snap.finalTransform?.colorIndex).toBe(0.4);
    // Speed 0 is the lens's ABSENT value (no recolor), so the share link the
    // import round-trips through omits it.
    expect(snap.finalTransform?.colorSpeed).toBeUndefined();
  });

  it("imports a recoloring finalxform's legacy symmetry as its color speed", () => {
    const xml = `<flame><xform weight="1" coefs="0.5 0 0 0.5 0 0"/><finalxform color="0.7" symmetry="0.2" coefs="1 0 0 1 0 0"/></flame>`;
    const snap = loadFirstScene(xml);
    expect(snap.finalTransform?.colorIndex).toBe(0.7);
    expect(snap.finalTransform?.colorSpeed).toBeCloseTo(0.4, 12);
  });

  it("imports a finalxform with no speed attribute at flam3's default speed 0.5", () => {
    // Our absent lens speed means 0 (no recolor); flam3 initializes every
    // xform, its final one included, at color_speed 0.5.
    const xml = `<flame><xform weight="1" coefs="0.5 0 0 0.5 0 0"/><finalxform color="0.7" coefs="1 0 0 1 0 0"/></flame>`;
    const snap = loadFirstScene(xml);
    expect(snap.finalTransform?.colorSpeed).toBe(DEFAULT_COLOR_SPEED);
  });
});

describe("decodeFlameFile chaos rows", () => {
  it("imports a chaos row onto Transform.chaos", () => {
    const xml = `<flame>
      <xform weight="1" chaos="2 1 0.5" coefs="0.5 0 0 0.5 0.2 0"/>
      <xform weight="1" coefs="0.5 0 0 0.5 -0.2 0"/>
      <xform weight="1" chaos="0 1 1" coefs="0.4 0 0 0.4 0 0.2"/>
    </flame>`;
    const snap = loadFirstScene(xml);
    expect(snap.transforms[0].chaos).toEqual([2, 1, 0.5]);
    expect(snap.transforms[1].chaos).toBeUndefined();
    expect(snap.transforms[2].chaos).toEqual([0, 1, 1]);
  });

  it("sanitizes a chaos row's entries: non-finite reads as 1, negative clamps to 0", () => {
    const xml = `<flame>
      <xform weight="1" chaos="abc -3 2" coefs="0.5 0 0 0.5 0.2 0"/>
      <xform weight="1" coefs="0.5 0 0 0.5 -0.2 0"/>
      <xform weight="1" coefs="0.4 0 0 0.4 0 0.2"/>
    </flame>`;
    const snap = loadFirstScene(xml);
    expect(snap.transforms[0].chaos).toEqual([1, 0, 2]);
  });

  it("pads a short chaos row with 1s and truncates a long one to the base transform count", () => {
    const xml = `<flame>
      <xform weight="1" chaos="0.5" coefs="0.5 0 0 0.5 0.2 0"/>
      <xform weight="1" chaos="0.25 2 3 4 5" coefs="0.5 0 0 0.5 -0.2 0"/>
      <xform weight="1" coefs="0.4 0 0 0.4 0 0.2"/>
    </flame>`;
    const snap = loadFirstScene(xml);
    // One entry pads with 1s out to the 3-map base count.
    expect(snap.transforms[0].chaos).toEqual([0.5, 1, 1]);
    // Five entries truncate down to the 3-map base count.
    expect(snap.transforms[1].chaos).toEqual([0.25, 2, 3]);
  });

  it("omits an explicit all-1s chaos row — trivial reads as absent", () => {
    const xml = `<flame>
      <xform weight="1" chaos="1 1 1" coefs="0.5 0 0 0.5 0.2 0"/>
      <xform weight="1" coefs="0.5 0 0 0.5 -0.2 0"/>
      <xform weight="1" coefs="0.4 0 0 0.4 0 0.2"/>
    </flame>`;
    const snap = loadFirstScene(xml);
    expect(snap.transforms[0].chaos).toBeUndefined();
  });

  it("reindexes chaos rows and columns around an xform the import drops between two chi-carrying ones", () => {
    // Raw xform 1 (weight 0) is dropped; raw xforms 0 and 2 survive and
    // become the imported system's indices 0 and 1. Each raw row is keyed
    // to RAW columns [0, 1, 2] — dropping column 1 (the dead xform) must
    // close the gap so the survivors' columns realign to their NEW indices
    // [0, 1].
    const xml = `<flame>
      <xform weight="1" chaos="1 0.5 2" coefs="0.5 0 0 0.5 0.2 0"/>
      <xform weight="0" coefs="0.5 0 0 0.5 0 0"/>
      <xform weight="1" chaos="2 1 0.5" coefs="0.4 0 0 0.4 0 0.2"/>
    </flame>`;
    const file = decodeFlameFile(xml);
    expect(file).not.toBeNull();
    const snap = decodeScene(file!.scenes[0].encoded);
    expect(snap).not.toBeNull();
    expect(snap!.transforms).toHaveLength(2);
    // Raw row [1, 0.5, 2] loses column 1 (the dropped xform) -> [1, 2].
    expect(snap!.transforms[0].chaos).toEqual([1, 2]);
    // Raw row [2, 1, 0.5] loses column 1 -> [2, 0.5].
    expect(snap!.transforms[1].chaos).toEqual([2, 0.5]);
  });

  it("excludes the final transform from chi entirely: no row in, no column toward it", () => {
    const xml = `<flame>
      <xform weight="1" chaos="1 0.5" coefs="0.5 0 0 0.5 0.2 0"/>
      <xform weight="1" coefs="0.5 0 0 0.5 -0.2 0"/>
      <finalxform chaos="1 1" coefs="0.5 0 0 0.5 0 0"/>
    </flame>`;
    const snap = loadFirstScene(xml);
    // The base row only ever spans the 2 standard xforms — a finalxform
    // attribute (even on a hand-edited file) contributes no column, and the
    // final transform itself carries no row.
    expect(snap.transforms[0].chaos).toEqual([1, 0.5]);
    expect(snap.finalTransform?.chaos).toBeUndefined();
  });

  it("imports a hand-authored flam3-style xaos flame's rows (golden fixture)", () => {
    // A hand-authored fixture in flam3's own documented xaos form: three
    // standard xforms, two chi-carrying and one plain. This is the standing
    // assertion in place of the one-time manual pixel-diff against a
    // reference renderer (flam3/Fractorium) — that check isn't reachable in
    // this environment (no such binary/browser plugin here), so it is
    // deliberately skipped, and these imported ROWS stand in for it.
    const xml = `<flame name="golden-xaos" version="flam3 3.1.1">
      <xform weight="1" chaos="1 0.5 0" color="0" linear="1" coefs="0.5 0 0 0.5 0.2 0"/>
      <xform weight="1" chaos="0 1 2" color="0.5" linear="1" coefs="0.5 0 0 0.5 -0.2 0"/>
      <xform weight="1" color="1" linear="1" coefs="0.4 0 0 0.4 0 0.2"/>
    </flame>`;
    const snap = loadFirstScene(xml);
    expect(snap.transforms).toHaveLength(3);
    expect(snap.transforms[0].chaos).toEqual([1, 0.5, 0]);
    expect(snap.transforms[1].chaos).toEqual([0, 1, 2]);
    expect(snap.transforms[2].chaos).toBeUndefined();
  });

  it("round-trips chaos rows through import → export → import byte-for-byte", () => {
    const xml = `<flame>
      <xform weight="1" chaos="1 0.5 2" coefs="0.5 0 0 0.5 0.2 0"/>
      <xform weight="1" coefs="0.5 0 0 0.5 -0.2 0"/>
      <xform weight="1" chaos="0 1 1" coefs="0.4 0 0 0.4 0 0.2"/>
    </flame>`;
    const first = loadFirstScene(xml);
    expect(first.transforms[0].chaos).toEqual([1, 0.5, 2]);
    expect(first.transforms[1].chaos).toBeUndefined();
    expect(first.transforms[2].chaos).toEqual([0, 1, 1]);

    const { xml: exported } = encodeFlameFile(first, "chi-round-trip");
    const second = loadFirstScene(exported);
    expect(second.transforms[0].chaos).toEqual(first.transforms[0].chaos);
    expect(second.transforms[1].chaos).toEqual(first.transforms[1].chaos);
    expect(second.transforms[2].chaos).toEqual(first.transforms[2].chaos);
  });
});

describe("encodeFlameFile → decodeFlameFile round trip", () => {
  it("reproduces a nonlinear system's maps, weights, and variations", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.4, -0.2, 0],
        rotation: [0, 0, 0.7],
        scale: [0.6, 0.45, 0],
        shear: [0.3, 0, 0],
        weight: 2,
        variations: [{ type: "spherical", weight: 0.8 }],
      },
      {
        id: 1,
        position: [-0.5, 0.1, 0],
        rotation: [0, 0, -0.4],
        scale: [0.5, 0.5, 0],
        weight: 1,
      },
    ];
    const source = snapshotWith({ transforms });

    const { xml, warnings } = encodeFlameFile(source, "round-trip");
    expect(warnings).toEqual([]); // z-flat system: nothing to lose.

    const back = loadFirstScene(xml);
    expect(back.transforms).toHaveLength(2);
    for (let i = 0; i < 2; i++) {
      const want = coefsOf(transforms[i]);
      const got = coefsOf(back.transforms[i]);
      for (let j = 0; j < 6; j++) expect(got[j]).toBeCloseTo(want[j], 3);
    }
    expect(back.transforms[0].variations).toEqual([
      { type: "spherical", weight: 0.8 },
    ]);
    expect(back.transforms[0].weight).toBe(2);
    // persist.ts canonicalizes weight 1 to absent — same meaning.
    expect(back.transforms[1].weight ?? 1).toBe(1);
  });

  it("warns that a shape emitter exports as a plain map, and stays quiet without one", () => {
    const emitter = {
      parts: [
        {
          combine: "union" as const,
          primitive: { kind: "sphere" as const, radius: 0.5 },
        },
      ],
    };
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.2, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0],
      },
      {
        id: 1,
        position: [-0.2, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0],
        emitter,
      },
    ];
    const withEmitter = encodeFlameFile(snapshotWith({ transforms }), "e");
    expect(
      withEmitter.warnings.some((w) => /shape emitter.*plain map/i.test(w)),
    ).toBe(true);
    // The xform itself still exports (plain affine — nothing else changes).
    expect(withEmitter.xml.match(/<xform /g)).toHaveLength(2);

    const plain = transforms.map(({ emitter: _e, ...rest }) => rest);
    const without = encodeFlameFile(snapshotWith({ transforms: plain }), "e");
    expect(without.warnings.some((w) => /emitter/i.test(w))).toBe(false);
  });

  it("composes a z-axis kaleidoscope copy's rotation into an affine map's coefs", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.3, -0.1, 0],
        rotation: [0, 0, 0.2],
        scale: [0.5, 0.4, 0],
      },
      {
        id: 1,
        position: [-0.2, 0.15, 0],
        rotation: [0, 0, -0.3],
        scale: [0.45, 0.5, 0],
      },
    ];
    const source = snapshotWith({
      transforms,
      symmetry: { order: 3, plane: "xy" },
    });

    const { xml, warnings } = encodeFlameFile(source, "kaleido-affine");
    expect(warnings).toEqual([]);

    const back = loadFirstScene(xml);
    expect(back.transforms).toHaveLength(6);

    // Index 2 is copy k=1 of base transform 0 (loop order is k-major,
    // i-minor — see encodeFlameFile): its composed block should be
    // R(2π/3) · (base 0's block), rotation and translation alike.
    const theta = (2 * Math.PI) / 3;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const [a0, b0, c0, d0, e0, f0] = coefsOf(transforms[0]);
    const want = [
      cosT * a0 - sinT * b0,
      sinT * a0 + cosT * b0,
      cosT * c0 - sinT * d0,
      sinT * c0 + cosT * d0,
      cosT * e0 - sinT * f0,
      sinT * e0 + cosT * f0,
    ];
    const got = coefsOf(back.transforms[2]);
    for (let i = 0; i < 6; i++) expect(got[i]).toBeCloseTo(want[i], 3);
  });

  it("bakes a nonlinear kaleidoscope copy's rotation into `post`, not `coefs`, composed over the map's own post", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.2, -0.1, 0],
        rotation: [0, 0, 0.1],
        scale: [0.5, 0.5, 0],
        variations: [{ type: "spherical", weight: 1 }],
      },
    ];
    const source = snapshotWith({
      transforms,
      symmetry: { order: 2, plane: "xy" },
    });

    const { xml } = encodeFlameFile(source, "kaleido-nonlinear");
    // Only the rotated copy (k=1) carries a post — the unrotated original
    // (k=0) does not.
    expect((xml.match(/post="/g) ?? []).length).toBe(1);

    const file = decodeFlameFile(xml);
    expect(file).not.toBeNull();
    // The copy rotation imports as the copy's own post-affine now — the
    // same stage it exported into — so no shape warning.
    expect(file!.warnings.some((w) => /post transform/i.test(w))).toBe(false);

    const back = decodeScene(file!.scenes[0].encoded);
    expect(back).not.toBeNull();
    expect(back!.transforms).toHaveLength(2);
    expect(back!.transforms[0].variations).toEqual([
      { type: "spherical", weight: 1 },
    ]);
    expect(back!.transforms[1].variations).toEqual([
      { type: "spherical", weight: 1 },
    ]);
  });

  it("round-trips a finalTransform through export/import", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.1, 0.1, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0],
      },
    ];
    const finalTransform: Transform = {
      id: 0,
      position: [0.05, -0.05, 0],
      rotation: [0, 0, 0.3],
      scale: [0.8, 0.6, 0],
    };
    const source = snapshotWith({ transforms, finalTransform });

    const { xml } = encodeFlameFile(source, "final");
    expect(xml).toContain("<finalxform");

    const back = loadFirstScene(xml);
    expect(back.finalTransform).toBeDefined();
    const want = coefsOf(finalTransform);
    const got = coefsOf(back.finalTransform!);
    for (let i = 0; i < 6; i++) expect(got[i]).toBeCloseTo(want[i], 3);
  });

  it("escapes special characters in the scene name and reimports it verbatim", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.1, 0.1, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0],
      },
    ];
    const source = snapshotWith({ transforms });
    const name = `a<b&"c"`;

    const { xml } = encodeFlameFile(source, name);
    const file = decodeFlameFile(xml);
    expect(file).not.toBeNull();
    expect(file!.scenes[0].name).toBe(name);
  });

  it("merges duplicate variation types on export", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.1, 0.1, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0],
        variations: [
          { type: "spherical", weight: 0.3 },
          { type: "spherical", weight: 0.2 },
        ],
      },
    ];
    const source = snapshotWith({ transforms });

    const { xml } = encodeFlameFile(source, "merge");
    const back = loadFirstScene(xml);
    expect(back.transforms[0].variations).toHaveLength(1);
    expect(back.transforms[0].variations![0].type).toBe("spherical");
    expect(back.transforms[0].variations![0].weight).toBeCloseTo(0.5, 3);
  });

  it("round-trips a custom palette through export/import", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.1, 0.1, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0],
      },
    ];
    const source = snapshotWith({
      transforms,
      customPalette: {
        stops: [
          [1, 0, 0],
          [0, 0, 1],
        ],
      },
      flame: { ...toSnapshot(initialState(false)).flame, paletteId: "custom" },
    });

    const { xml } = encodeFlameFile(source, "custom-palette");
    const back = loadFirstScene(xml);
    expect(back.customPalette).toBeDefined();
    // The export writes the scene's resolved 256-entry LUT as the `<palette>`
    // block, and the import now preserves that block whole — so the payload
    // comes back as a full-resolution ramp whose endpoints land on the
    // authored stops.
    const palette = back.customPalette!;
    if (!("kind" in palette)) throw new Error("expected a ramp palette");
    expect(palette.entries).toHaveLength(256);
    const first = palette.entries[0];
    expect(first[0]).toBeCloseTo(1, 3);
    expect(first[1]).toBeCloseTo(0, 3);
    expect(first[2]).toBeCloseTo(0, 3);
    const last = palette.entries[palette.entries.length - 1];
    expect(last[0]).toBeCloseTo(0, 3);
    expect(last[1]).toBeCloseTo(0, 3);
    expect(last[2]).toBeCloseTo(1, 3);
  });

  it('reads palette_mode="linear" as the ramp\'s linear blend and leaves step absent', () => {
    const hex = "ff0000".repeat(128) + "0000ff".repeat(128);
    const flame = (mode: string) =>
      `<flame ${mode}><xform weight="1" coefs="0.5 0 0 0.5 0 0"/><palette count="256" format="RGB">${hex}</palette></flame>`;

    const linear = loadFirstScene(flame('palette_mode="linear"'))
      .customPalette as RampPalette;
    const step = loadFirstScene(flame('palette_mode="step"'))
      .customPalette as RampPalette;
    const absent = loadFirstScene(flame("")).customPalette as RampPalette;

    expect(linear.blend).toBe("linear");
    expect(step).not.toHaveProperty("blend");
    expect(absent).not.toHaveProperty("blend");
  });

  it("round-trips a linear 256-entry ramp verbatim with its palette_mode", () => {
    const entries = Array.from({ length: 256 }, (_, i): RgbStop => [
      i / 255,
      (255 - i) / 255,
      (i % 7) / 255,
    ]);
    const source = snapshotWith({
      transforms: [
        {
          id: 0,
          position: [0.1, 0.1, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0],
        },
      ],
      customPalette: { kind: "ramp", entries, blend: "linear" },
      flame: { ...toSnapshot(initialState(false)).flame, paletteId: "custom" },
    });

    const { xml } = encodeFlameFile(source, "linear-ramp");
    expect(xml).toContain('palette_mode="linear"');
    const back = loadFirstScene(xml).customPalette as RampPalette;
    expect(back).toEqual({ kind: "ramp", entries, blend: "linear" });
  });

  it('writes palette_mode="step" for a palette exported as its LUT', () => {
    const { xml } = encodeFlameFile(toSnapshot(initialState(false)), "preset");
    expect(xml).toContain('palette_mode="step"');
  });

  it("round-trips authored per-transform color index and speed", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.3, 0.1, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0],
        colorIndex: 0.15,
        colorSpeed: 0.9,
      },
      {
        id: 1,
        position: [-0.2, -0.1, 0],
        rotation: [0, 0, 0],
        scale: [0.4, 0.4, 0],
        colorIndex: 0.75,
        colorSpeed: 0,
      },
    ];
    const source = snapshotWith({ transforms });

    const { xml } = encodeFlameFile(source, "authored-color");
    const back = loadFirstScene(xml);
    expect(back.transforms[0].colorIndex).toBe(0.15);
    expect(back.transforms[0].colorSpeed).toBe(0.9);
    expect(back.transforms[1].colorIndex).toBe(0.75);
    expect(back.transforms[1].colorSpeed).toBe(0);
  });

  it("writes both spellings of color speed, consistently", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.1, 0.1, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0],
        colorSpeed: 0.25,
      },
    ];
    const source = snapshotWith({ transforms });

    const { xml } = encodeFlameFile(source, "both-spellings");
    // symmetry = 1 - 2·speed, so a reader that prefers either attribute
    // reconstructs the same 0.25.
    expect(xml).toContain('color_speed="0.25" symmetry="0.5"');
  });

  it("writes the derived color slot and default speed explicitly when a system authors none", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.3, 0.1, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0],
      },
      {
        id: 1,
        position: [0, -0.2, 0],
        rotation: [0, 0, 0],
        scale: [0.4, 0.4, 0],
      },
      {
        id: 2,
        position: [-0.3, 0.1, 0],
        rotation: [0, 0, 0],
        scale: [0.45, 0.45, 0],
      },
    ];
    const source = snapshotWith({ transforms });

    const { xml } = encodeFlameFile(source, "derived-color");
    // The even spread i/(n-1) over three maps, at the 0.5 halfway blend —
    // exactly what the render resolves for an unauthored system.
    expect(xml).toContain('color="0" color_speed="0.5" symmetry="0"');
    expect(xml).toContain('color="0.5" color_speed="0.5" symmetry="0"');
    expect(xml).toContain('color="1" color_speed="0.5" symmetry="0"');

    // …and it re-imports as those same values, now explicit: same rendered
    // colors, one round trip later.
    const back = loadFirstScene(xml);
    expect(back.transforms.map((t) => t.colorIndex)).toEqual([0, 0.5, 1]);
    // The speed round-trips through persist.ts's canonicalization, which
    // drops a stored DEFAULT_COLOR_SPEED as the default it is.
    expect(
      back.transforms.map((t) => t.colorSpeed ?? DEFAULT_COLOR_SPEED),
    ).toEqual([0.5, 0.5, 0.5]);
  });

  it("writes a lone map's derived middle slot", () => {
    // derivedColorIndex(0, 1) is 0.5, not 0: there is no spread to speak of,
    // and 0.5 is the slot the render actually uses.
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.1, 0.1, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0],
      },
    ];
    const source = snapshotWith({ transforms });

    const { xml } = encodeFlameFile(source, "lone-map");
    expect(xml).toContain('color="0.5"');
  });

  it("gives every baked kaleidoscope copy its base map's color", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.3, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0],
        colorIndex: 0.1,
      },
      {
        id: 1,
        position: [-0.3, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.4, 0.4, 0],
        colorIndex: 0.9,
      },
    ];
    const source = snapshotWith({
      transforms,
      symmetry: { order: 3, plane: "xy" },
    });

    const { xml } = encodeFlameFile(source, "kaleido-color");
    // Six xforms, k-major: each copy colors as the map it copies — flame.ts's
    // `idx % baseTransformCount` invariant in flam3's vocabulary.
    const colors = [...xml.matchAll(/<xform [^>]*\bcolor="([^"]*)"/g)].map(
      (m) => Number(m[1]),
    );
    expect(colors).toEqual([0.1, 0.9, 0.1, 0.9, 0.1, 0.9]);
  });

  it("exports a lens that authors no speed at color_speed 0, the no-recolor value", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.1, 0.1, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0],
      },
    ];
    const finalTransform: Transform = {
      id: 0,
      position: [0, 0, 0],
      rotation: [0, 0, 0.3],
      scale: [0.8, 0.8, 0],
      colorIndex: 0.4,
    };
    const source = snapshotWith({ transforms, finalTransform });

    const { xml } = encodeFlameFile(source, "final-color");
    // Left off, flam3 would read its own default speed 0.5 and recolor every
    // plotted point; ours renders this lens without recoloring.
    expect(xml).toContain(
      '<finalxform color="0.4" color_speed="0" symmetry="1"',
    );
  });

  it("exports a recoloring lens's color pair as authored", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.1, 0.1, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0],
      },
    ];
    const finalTransform: Transform = {
      id: 0,
      position: [0, 0, 0],
      rotation: [0, 0, 0.3],
      scale: [0.8, 0.8, 0],
      colorIndex: 0.4,
      colorSpeed: 0.25,
    };
    const source = snapshotWith({ transforms, finalTransform });

    const { xml } = encodeFlameFile(source, "final-color");
    expect(xml).toContain(
      '<finalxform color="0.4" color_speed="0.25" symmetry="0.5"',
    );
  });

  it("round-trips a recoloring lens's color pair through export → import", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.1, 0.1, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0],
      },
    ];
    const finalTransform: Transform = {
      id: 0,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [0.8, 0.8, 0],
      colorIndex: 0.6,
      colorSpeed: 0.75,
    };
    const { xml } = encodeFlameFile(
      snapshotWith({ transforms, finalTransform }),
      "final-color",
    );
    const snap = loadFirstScene(xml);
    expect(snap.finalTransform?.colorIndex).toBe(0.6);
    expect(snap.finalTransform?.colorSpeed).toBe(0.75);
  });

  it("round-trips chi rows through export → import", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.3, 0.1, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0],
        chaos: [2, 1, 0.5],
      },
      {
        id: 1,
        position: [-0.2, -0.1, 0],
        rotation: [0, 0, 0],
        scale: [0.4, 0.4, 0],
      },
      {
        id: 2,
        position: [0, -0.3, 0],
        rotation: [0, 0, 0],
        scale: [0.35, 0.35, 0],
        chaos: [0, 1, 1],
      },
    ];
    const source = snapshotWith({ transforms });

    const { xml } = encodeFlameFile(source, "chi-round-trip");
    const back = loadFirstScene(xml);
    expect(back.transforms[0].chaos).toEqual([2, 1, 0.5]);
    expect(back.transforms[1].chaos).toBeUndefined();
    expect(back.transforms[2].chaos).toEqual([0, 1, 1]);
  });
});

describe("encodeFlameFile warnings", () => {
  it("warns when 3D structure is flattened onto the XY plane", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0, 0, 0.5],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
      },
    ];
    const source = snapshotWith({ transforms });
    const { warnings } = encodeFlameFile(source, "three-d");
    expect(warnings.some((w) => /3D structure/i.test(w))).toBe(true);
  });

  it("warns when 4D structure is flattened onto the XY plane", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0],
        w: { position: 0.5 },
      },
    ];
    const source = snapshotWith({ transforms });
    const { warnings } = encodeFlameFile(source, "four-d");
    expect(warnings.some((w) => /4D structure/i.test(w))).toBe(true);
  });

  it("warns when a kaleidoscope outside the XY plane exports as its flat shadow", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.2, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0],
      },
    ];
    const source = snapshotWith({
      transforms,
      symmetry: { order: 2, plane: "yz" },
    });
    const { warnings } = encodeFlameFile(source, "yz-kaleido");
    expect(warnings.some((w) => /outside the XY plane/i.test(w))).toBe(true);
  });

  it("drops a 4D kaleidoscope with a warning instead of refusing the export", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.2, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0],
      },
    ];
    const source = snapshotWith({
      transforms,
      symmetry: { order: 3, plane: "zw" },
    });
    const { xml, warnings } = encodeFlameFile(source, "zw-kaleido");
    expect(warnings.some((w) => /4D kaleidoscope/i.test(w))).toBe(true);
    // One xform, not three copies: the kaleidoscope dropped rather than
    // emitting rotations the XY projection cannot express.
    expect(xml.match(/<xform /g)).toHaveLength(1);
  });

  it("keeps a twisted w-free kaleidoscope's copies but warns that the twist was dropped", () => {
    // Plane "xy" projects faithfully, so without the twist this export would
    // carry no kaleidoscope warning at all — but the twist's second rotation
    // turns the copies through zw, which no 2D xform can express.
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.2, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0],
      },
    ];
    const source = snapshotWith({
      transforms,
      symmetry: { order: 3, plane: "xy", twist: 1 },
    });
    const { xml, warnings } = encodeFlameFile(source, "twisted-kaleido");
    expect(warnings.some((w) => /twist/i.test(w))).toBe(true);
    // The in-plane copies still export: three xforms, only the second
    // rotation lost.
    expect(xml.match(/<xform /g)).toHaveLength(3);
  });

  it("warns only about the whole dropped kaleidoscope when a w-plane one also carries a twist", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.2, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0],
      },
    ];
    const source = snapshotWith({
      transforms,
      symmetry: { order: 3, plane: "zw", twist: 2 },
    });
    const { warnings } = encodeFlameFile(source, "twisted-zw-kaleido");
    // The twist rides the kaleidoscope drop — a second twist warning about a
    // kaleidoscope that is not in the file would just be noise.
    expect(warnings.some((w) => /4D kaleidoscope/i.test(w))).toBe(true);
    expect(warnings.some((w) => /twist/i.test(w))).toBe(false);
  });

  it("has no warnings for a z-flat system with default symmetry", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.3, 0.2, 0],
        rotation: [0, 0, 0.4],
        scale: [0.5, 0.5, 0],
      },
      {
        id: 1,
        position: [-0.2, -0.3, 0],
        rotation: [0, 0, -0.5],
        scale: [0.4, 0.45, 0],
      },
    ];
    const source = snapshotWith({ transforms });
    const { warnings } = encodeFlameFile(source, "flat");
    expect(warnings).toEqual([]);
  });

  it("round-trips exposure through the exported brightness", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.1, 0.1, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0],
      },
    ];
    const source = snapshotWith({ transforms });
    source.flame = { ...source.flame, exposure: 1.7, gamma: 3.5 };
    const { xml } = encodeFlameFile(source, "round-trip-exposure");
    const back = loadFirstScene(xml);
    expect(back.flame.gamma).toBeCloseTo(3.5, 6);
    expect(back.flame.exposure).toBeCloseTo(1.7, 3);
  });
});

describe("encodeFlameFile fold radii", () => {
  it("warns when a fold variation's lengths differ from the classic Mandelbox radii", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.1, 0.1, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0],
        variations: [{ type: "mandelbox", weight: 1, minRadius: 0.3 }],
      },
    ];
    const source = snapshotWith({ transforms });
    const { warnings } = encodeFlameFile(source, "custom-fold-radii");
    expect(warnings.some((w) => /classic Mandelbox lengths/i.test(w))).toBe(
      true,
    );
  });

  it("adds no warning and unchanged XML for a fold variation at the (absent) classic lengths", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.1, 0.1, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0],
        variations: [{ type: "mandelbox", weight: 1 }],
      },
    ];
    const source = snapshotWith({ transforms });
    const { xml, warnings } = encodeFlameFile(source, "default-fold-radii");
    expect(warnings).toEqual([]);
    // No radius attribute exists to write -- the xform is exactly the bare
    // type="weight" attribute it would have been before minRadius/
    // fixedRadius/boxLimit existed.
    expect(xml).toContain('mandelbox="1"');
    expect(xml).not.toMatch(/minRadius|fixedRadius|boxLimit/);
  });

  it("adds no warning for a fold variation whose lengths are present but exactly the classic values", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.1, 0.1, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0],
        variations: [
          {
            type: "mandelbox",
            weight: 1,
            minRadius: 0.5,
            fixedRadius: 1,
            boxLimit: 1,
          },
        ],
      },
    ];
    const source = snapshotWith({ transforms });
    const { warnings } = encodeFlameFile(source, "explicit-classic-fold-radii");
    expect(warnings).toEqual([]);
  });
});

describe("encodeFlameFile and the scheduled-hybrid block", () => {
  it("drops the schedule with a warning — system A alone reaches the file", () => {
    const s: SceneSnapshot = {
      ...snapshotWith({}),
      schedule: {
        transforms: [
          {
            id: 0,
            position: [0.5, 0, 0],
            rotation: [0, 0, 0],
            scale: [0.5, 0.5, 0.5],
          },
        ],
        depth: 2,
      },
    };
    const out = encodeFlameFile(s, "scheduled");
    expect(out.warnings.some((w) => w.includes("hybrid schedule"))).toBe(true);
    // The file itself carries only system A's xforms (no extra maps).
    const xformCount = (out.xml.match(/<xform /g) ?? []).length;
    expect(xformCount).toBe(s.transforms.length);
  });

  it("a dead block (depth 0) warns exactly as it renders: not at all", () => {
    const s: SceneSnapshot = {
      ...snapshotWith({}),
      schedule: {
        transforms: [
          {
            id: 0,
            position: [0.5, 0, 0],
            rotation: [0, 0, 0],
            scale: [0.5, 0.5, 0.5],
          },
        ],
        depth: 0,
      },
    };
    const out = encodeFlameFile(s, "dead");
    expect(out.warnings.some((w) => w.includes("hybrid schedule"))).toBe(false);
  });
});

describe("encodeFlameFile chaos rows", () => {
  it("writes chaos attributes on every xform once the system carries any non-trivial row", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.1, 0.1, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0],
        chaos: [2, 1, 0.5],
      },
      {
        id: 1,
        position: [-0.2, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.4, 0.4, 0],
        // No row of its own — the system-level gate still writes an
        // explicit "1 1 1" here (flam3_check_unity_chaos parity: once ANY
        // row is non-trivial the file states every row explicitly).
      },
      {
        id: 2,
        position: [0.1, -0.2, 0],
        rotation: [0, 0, 0],
        scale: [0.3, 0.3, 0],
        chaos: [0, 1, 1],
      },
    ];
    const source = snapshotWith({ transforms });

    const { xml } = encodeFlameFile(source, "chaos-export");
    const rows = [...xml.matchAll(/<xform [^>]*\bchaos="([^"]*)"/g)].map(
      (m) => m[1],
    );
    expect(rows).toEqual(["2 1 0.5", "1 1 1", "0 1 1"]);
  });

  it("writes no chaos attributes when every row is absent or explicitly all-1s", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.1, 0.1, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0],
        chaos: [1, 1],
      },
      {
        id: 1,
        position: [-0.2, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.4, 0.4, 0],
      },
    ];
    const source = snapshotWith({ transforms });

    const { xml } = encodeFlameFile(source, "no-chaos-export");
    expect(xml).not.toContain("chaos=");
  });

  it("expands each kaleidoscope copy's chaos row from its base map", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.3, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0],
        chaos: [2, 1],
      },
      {
        id: 1,
        position: [-0.3, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.4, 0.4, 0],
      },
    ];
    const source = snapshotWith({
      transforms,
      symmetry: { order: 2, plane: "xy" },
    });

    const { xml } = encodeFlameFile(source, "kaleido-chaos");
    const rows = [...xml.matchAll(/<xform [^>]*\bchaos="([^"]*)"/g)].map(
      (m) => m[1],
    );
    // k-major, i-minor, matching the color test's own enumeration: copy0 of
    // base0, copy0 of base1, copy1 of base0, copy1 of base1. Both copies of
    // base0 carry the identical 4-entry row (base0's row [2, 1] broadcast to
    // every copy of each base), and likewise for base1's absent (all-1s) row.
    expect(rows).toEqual(["2 1 2 1", "1 1 1 1", "2 1 2 1", "1 1 1 1"]);
  });
});

describe("encodeFlameFile and the sphere-inversion block", () => {
  it("writes the preserved transform system unchanged and warns that the block was dropped", () => {
    const s: SceneSnapshot = toSnapshot(initialState(true));
    const plain = encodeFlameFile(s, "scene");
    const withBlock = encodeFlameFile(
      { ...s, sphereInversion: { arrangement: "cell600" } },
      "scene",
    );
    expect(withBlock.xml).toBe(plain.xml);
    expect(
      withBlock.warnings.some((w) => w.includes("sphere-inversion scene")),
    ).toBe(true);
    expect(plain.warnings.some((w) => w.includes("sphere-inversion"))).toBe(
      false,
    );
  });
});

/** Where our camera puts world point `p` in NDC (x right, y up) on a canvas
 * of `aspect` — the projection Three builds from `lookAt` with
 * `cameraUpVector`'s up, written out so the test needs no Three. */
function ourNdc(pose: CameraPose, aspect: number, p: number[]): number[] {
  const off = sphericalToCartesian(pose);
  const eye = [
    pose.target[0] + off[0],
    pose.target[1] + off[1],
    pose.target[2] + off[2],
  ];
  const len = Math.hypot(off[0], off[1], off[2]);
  const back = [off[0] / len, off[1] / len, off[2] / len];
  const up = cameraUpVector(
    eye as [number, number, number],
    pose.target,
    pose.roll ?? 0,
  );
  const right = [
    up[1] * back[2] - up[2] * back[1],
    up[2] * back[0] - up[0] * back[2],
    up[0] * back[1] - up[1] * back[0],
  ];
  const v = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]];
  const dot = (a: number[], b: number[]) =>
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const depth = -dot(v, back);
  const halfTan = Math.tan(((pose.fov ?? DEFAULT_CAMERA_FOV) * Math.PI) / 360);
  return [
    dot(v, right) / (depth * halfTan * aspect),
    dot(v, up) / (depth * halfTan),
  ];
}

/** flam3's own NDC for a world point: rect.c's rotation about the center,
 * then rows running down in world y. */
function flam3Ndc(cam: Flam3Camera, p: number[]): number[] {
  const a = (cam.rotateDeg * Math.PI) / 180;
  const tx = p[0] - cam.centerX;
  const ty = p[1] - cam.centerY;
  const qx = Math.cos(a) * tx - Math.sin(a) * ty;
  const qy = Math.sin(a) * tx + Math.cos(a) * ty;
  return [
    ((2 * cam.pixelsPerUnit) / cam.width) * qx,
    ((-2 * cam.pixelsPerUnit) / cam.height) * qy,
  ];
}

const CAMERA_PROBES = [
  [0, 0, 0],
  [0.7, -0.2, 0],
  [-1.3, 0.9, 0],
  [2.1, 1.4, 0],
];

describe("flam3 camera import", () => {
  it("lands every z = 0 point where flam3 draws it, at flam3's own aspect", () => {
    for (const rotateDeg of [0, 37, -120, 180, 271.5]) {
      const cam: Flam3Camera = {
        width: 800,
        height: 592,
        centerX: 0.31,
        centerY: -0.42,
        pixelsPerUnit: 150,
        rotateDeg,
      };
      const pose = flam3CameraPose(cam);
      for (const p of CAMERA_PROBES) {
        const ours = ourNdc(pose, 800 / 592, p);
        const theirs = flam3Ndc(cam, p);
        expect(ours[0]).toBeCloseTo(theirs[0], 9);
        expect(ours[1]).toBeCloseTo(theirs[1], 9);
      }
    }
  });

  it("keeps the crop exact through the lens when the frame is closer than the orbit allows", () => {
    // electricsheep.247.26977's frame: 0.9 world units tall, which a 60°
    // lens would need a 0.78 orbit radius for.
    const cam: Flam3Camera = {
      width: 800,
      height: 592,
      centerX: 0.1,
      centerY: 0.2,
      pixelsPerUnit: 658.27,
      rotateDeg: 12,
    };
    const pose = flam3CameraPose(cam);
    expect(pose.radius).toBe(1);
    expect(pose.fov).toBeLessThan(DEFAULT_CAMERA_FOV);
    expect(pose.infiniteZoom).toBe(true);
    const p = [0.35, 0.05, 0];
    const ours = ourNdc(pose, 800 / 592, p);
    const theirs = flam3Ndc(cam, p);
    expect(ours[0]).toBeCloseTo(theirs[0], 9);
    expect(ours[1]).toBeCloseTo(theirs[1], 9);
  });

  it("writes the genome's camera into the imported document", () => {
    const snap = loadFirstScene(
      `<flame size="640 480" center="0.5 -0.25" scale="120" rotate="30"><xform weight="1" coefs="0.5 0 0 0.5 0 0"/></flame>`,
    );
    expect(snap.camera).toBeDefined();
    expect(snap.camera!.target).toEqual([0.5, -0.25, 0]);
    const p = [0.9, 0.3, 0];
    const ours = ourNdc(snap.camera!, 640 / 480, p);
    const theirs = flam3Ndc(
      {
        width: 640,
        height: 480,
        centerX: 0.5,
        centerY: -0.25,
        pixelsPerUnit: 120,
        rotateDeg: 30,
      },
      p,
    );
    expect(ours[0]).toBeCloseTo(theirs[0], 9);
    expect(ours[1]).toBeCloseTo(theirs[1], 9);
  });

  it("scales the frame by flam3's zoom exponent", () => {
    const plain = loadFirstScene(
      `<flame size="400 400" scale="40"><xform weight="1" coefs="0.5 0 0 0.5 0 0"/></flame>`,
    );
    const zoomed = loadFirstScene(
      `<flame size="400 400" scale="20" zoom="1"><xform weight="1" coefs="0.5 0 0 0.5 0 0"/></flame>`,
    );
    expect(zoomed.camera!.radius).toBeCloseTo(plain.camera!.radius, 9);
  });

  it("leaves the document pose-less, for the auto-fit, without a usable size and scale", () => {
    for (const header of [
      'center="1 1" rotate="20"',
      'size="800 600"',
      'size="800 600" scale="nan"',
    ]) {
      const snap = loadFirstScene(
        `<flame ${header}><xform weight="1" coefs="0.5 0 0 0.5 0 0"/></flame>`,
      );
      expect(snap.camera).toBeUndefined();
    }
  });

  it("defaults an absent center to the origin, as flam3 does", () => {
    const snap = loadFirstScene(
      `<flame size="800 600" scale="200"><xform weight="1" coefs="0.5 0 0 0.5 0 0"/></flame>`,
    );
    expect(snap.camera!.target).toEqual([0, 0, 0]);
  });
});

describe("flam3 camera export", () => {
  const AFFINE = `<xform weight="1" coefs="0.5 0 0 0.5 0 0"/><xform weight="1" coefs="0.5 0 0 0.5 0.5 0"/>`;

  function headerOf(xml: string): Element {
    const doc = new DOMParser().parseFromString(xml, "text/xml");
    return doc.getElementsByTagName("flame")[0];
  }

  it("writes back the imported genome's camera", () => {
    const snap = loadFirstScene(
      `<flame size="800 600" center="0.3 -0.1" scale="250" rotate="40">${AFFINE}</flame>`,
    );
    const { xml, warnings } = encodeFlameFile(snap, "rt", 800 / 600);
    expect(warnings).toEqual([]);
    const el = headerOf(xml);
    expect(el.getAttribute("size")).toBe("1024 768");
    const center = el.getAttribute("center")!.split(" ").map(Number);
    expect(center[0]).toBeCloseTo(0.3, 6);
    expect(center[1]).toBeCloseTo(-0.1, 6);
    // 250 px/unit over 600 rows is 1024/768's 320 px/unit over 768.
    expect(Number(el.getAttribute("scale"))).toBeCloseTo(320, 4);
    expect(Number(el.getAttribute("rotate"))).toBeCloseTo(40, 4);
  });

  it("round-trips the camera through export and import", () => {
    const first = loadFirstScene(
      `<flame size="1024 768" center="-0.6 0.45" scale="333" rotate="-75">${AFFINE}</flame>`,
    );
    const second = loadFirstScene(encodeFlameFile(first, "rt", 1024 / 768).xml);
    expect(second.camera!.target[0]).toBeCloseTo(first.camera!.target[0], 5);
    expect(second.camera!.target[1]).toBeCloseTo(first.camera!.target[1], 5);
    expect(second.camera!.radius).toBeCloseTo(first.camera!.radius, 5);
    expect(second.camera!.roll).toBeCloseTo(first.camera!.roll!, 5);
  });

  it("omits rotate for an upright flam3 view", () => {
    const snap = loadFirstScene(
      `<flame size="800 800" center="0 0" scale="200">${AFFINE}</flame>`,
    );
    const el = headerOf(encodeFlameFile(snap, "up", 1).xml);
    expect(el.hasAttribute("rotate")).toBe(false);
  });

  it("re-fits, with a note, when the shown view is not a flam3 crop", () => {
    const snap = snapshotWith({
      camera: { target: [0, 0, 0], radius: 5, theta: 0.8, phi: 1.1 },
    });
    const { xml, warnings } = encodeFlameFile(snap, "oblique", 1.5);
    expect(warnings.some((w) => w.includes("no flam3 equivalent"))).toBe(true);
    expect(headerOf(xml).getAttribute("size")).toBe("1024 1024");
  });

  it("refuses the mirrored front view", () => {
    expect(
      flam3CameraFromPose(
        { target: [0, 0, 0], radius: 3, theta: 0, phi: Math.PI / 2 },
        1,
      ),
    ).toBeNull();
  });

  it("sizes a portrait canvas's frame by its longer side", () => {
    const cam = flam3CameraFromPose(
      { target: [0, 0, 0], radius: 3, theta: Math.PI, phi: Math.PI / 2 },
      0.5,
    );
    expect(cam).not.toBeNull();
    expect([cam!.width, cam!.height]).toEqual([512, 1024]);
  });
});
