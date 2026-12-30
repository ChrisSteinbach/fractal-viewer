import { GEAR_SHAPE } from "../shape/shapes";
import {
  analyzeEscapeSystem,
  buildEscapeDE,
  ESCAPE_LINK_BULB,
  ESCAPE_LINK_BOXFOLD,
  ESCAPE_LINK_MANDELBOX,
  ESCAPE_LINK_QSQUARE,
} from "./escape-de";
import {
  analyzeEscapeSystem4,
  buildEscapeDE4,
  probeEscapeFill4,
} from "./escape-de-4d";
import {
  hybridChainCraters,
  hybridChainCube,
  hybridChainQuaternion,
  hybridChainShells,
  brickRosette,
  turnedShells,
  mandelboxBrick,
  mandelboxColumn,
} from "../examples/presets-escape";
import {
  PRESET_RENDER_HINTS,
  PRESET_SYMMETRIES,
  PRESET_TRAPS,
} from "../examples/presets-tables";
import { presetTransforms } from "../examples/presets-catalog";

describe("PRESET_TRAPS", () => {
  it("keeps Mandelbox Peace color-only and reaches gear geometry through a fold-only surface preset", () => {
    expect(PRESET_TRAPS.mandelboxPeace?.().geometry).toBeUndefined();

    const transforms = presetTransforms("foldChainGear");
    const analysis = analyzeEscapeSystem(transforms);
    expect(analysis.status).toBe("eligible");
    if (analysis.status !== "eligible") return;
    const de = buildEscapeDE(transforms);
    expect(
      de.links.every(
        (link) =>
          link.kind === ESCAPE_LINK_MANDELBOX ||
          link.kind === ESCAPE_LINK_BOXFOLD,
      ),
    ).toBe(true);
    expect(PRESET_RENDER_HINTS.foldChainGear).toBe("surface");
    expect(PRESET_TRAPS.foldChainGear?.()).toEqual({
      shape: GEAR_SHAPE,
      position: [0.15, -0.1, 0.2],
      rotation: [0.55, 0.2, -0.15],
      scale: 0.72,
      geometry: true,
    });
  });
});

describe("hybrid chain presets (cross-family links)", () => {
  // Pins each preset to its own renderer's gate: a preset that drifted out
  // of analyzeEscapeSystem's eligibility (a stray final transform, a weight
  // edited to 0, a third active map) would still build a valid Transform[]
  // and pass every test above, but would silently stop reaching the
  // escape-time marcher at all — and if it stayed eligible but lost its
  // power link, it would silently fall back to the linear (non-Böttcher)
  // estimate instead.
  it("hybridChainCube is a mandelbox-then-bulb chain the escape gate admits", () => {
    const transforms = hybridChainCube();
    expect(analyzeEscapeSystem(transforms).status).toBe("eligible");
    const de = buildEscapeDE(transforms);
    expect(de.logEstimate).toBe(true);
    expect(de.links.map((l) => l.kind)).toEqual([
      ESCAPE_LINK_MANDELBOX,
      ESCAPE_LINK_BULB,
    ]);
  });

  it("hybridChainCraters is a bulb-then-mandelbox chain the escape gate admits", () => {
    const transforms = hybridChainCraters();
    expect(analyzeEscapeSystem(transforms).status).toBe("eligible");
    const de = buildEscapeDE(transforms);
    expect(de.logEstimate).toBe(true);
    expect(de.links.map((l) => l.kind)).toEqual([
      ESCAPE_LINK_BULB,
      ESCAPE_LINK_MANDELBOX,
    ]);
  });

  it("hybridChainQuaternion is a mandelbox-then-qsquare chain the escape gate admits", () => {
    const transforms = hybridChainQuaternion();
    expect(analyzeEscapeSystem(transforms).status).toBe("eligible");
    const de = buildEscapeDE(transforms);
    expect(de.logEstimate).toBe(true);
    expect(de.links.map((l) => l.kind)).toEqual([
      ESCAPE_LINK_MANDELBOX,
      ESCAPE_LINK_QSQUARE,
    ]);
  });
});

describe("the 4D escape-time presets", () => {
  // THE GATE PAIRING IS THE POINT, so every preset below asserts BOTH halves
  // of it. `analyzeEscapeSystem` refusing with "extends into 4D" is what says
  // the system is a genuinely new object rather than a new view of a shipped
  // one — no 3D document can express it — and `analyzeEscapeSystem4` admitting
  // it is what says something renders. A preset that lost its `w` rotation
  // would still build a valid Transform[], still pass every other test here,
  // and silently become its 3D twin: eligible in 3D, and identical to a preset
  // the menu already offers one optgroup up.

  it("mandelboxBrick is mandelboxCube turned in xw — refused in 3D, admitted in 4D", () => {
    const transforms = mandelboxBrick();
    const gate3 = analyzeEscapeSystem(transforms);

    expect(gate3.status).toBe("ineligible");
    expect(gate3.reasons.join("; ")).toContain("map 1 extends into 4D");
    expect(analyzeEscapeSystem4(transforms).status).toBe("eligible");
  });

  it("mandelboxColumn is the same map turned in yw — refused in 3D, admitted in 4D", () => {
    const transforms = mandelboxColumn();
    const gate3 = analyzeEscapeSystem(transforms);

    expect(gate3.status).toBe("ineligible");
    expect(gate3.reasons.join("; ")).toContain("map 1 extends into 4D");
    expect(analyzeEscapeSystem4(transforms).status).toBe("eligible");
  });

  it("hybridChainShells turns the SECOND link — refused in 3D, admitted in 4D", () => {
    const transforms = hybridChainShells();
    const gate3 = analyzeEscapeSystem(transforms);

    // Map 2, not map 1: the rotation rides the qsquare link, which is the one
    // link position the harness measured as costing essentially no rays.
    expect(gate3.status).toBe("ineligible");
    expect(gate3.reasons.join("; ")).toContain("map 2 extends into 4D");
    expect(analyzeEscapeSystem4(transforms).status).toBe("eligible");
  });

  it("builds mandelboxBrick as a single fold link on the linear estimate", () => {
    const de = buildEscapeDE4(mandelboxBrick());

    expect(de.links.map((l) => l.kind)).toEqual([ESCAPE_LINK_MANDELBOX]);
    // No power link, so the terminal radius is read through the linear r/dr
    // and not the Böttcher log form.
    expect(de.logEstimate).toBe(false);
  });

  it("builds mandelboxColumn as a single fold link on the linear estimate", () => {
    const de = buildEscapeDE4(mandelboxColumn());

    expect(de.links.map((l) => l.kind)).toEqual([ESCAPE_LINK_MANDELBOX]);
    expect(de.logEstimate).toBe(false);
  });

  it("builds hybridChainShells as a fold-then-power chain on the Böttcher estimate", () => {
    const de = buildEscapeDE4(hybridChainShells());

    expect(de.links.map((l) => l.kind)).toEqual([
      ESCAPE_LINK_MANDELBOX,
      ESCAPE_LINK_QSQUARE,
    ]);
    // A power link makes the chain super-exponential, so the estimate form
    // follows the escape law (`escape-de.ts`'s THE ESTIMATE FORM FOLLOWS THE
    // CHAIN'S ESCAPE LAW).
    expect(de.logEstimate).toBe(true);
  });

  // ONE MEASURED GUARD PER PRESET, and it is a BAND rather than a value: an
  // empty set renders a blank frame (`escape-de.ts`'s EMPTY CHAINS ARE
  // REACHABLE) and a set filling its own bailout ball renders as the bounding
  // sphere (the Mandelbrot form's own defect), and both are reachable by
  // editing one weight. Sampled far below the sheet's 131072 for suite
  // speed, so the figure moves; the band is wide enough to be about the
  // OBJECT and not the sample. Fill is never a visibility predicate — see
  // the third case.
  const FILL_SAMPLES = 4096;

  it("keeps mandelboxBrick a solid but partial fraction of the 4-ball", () => {
    // Sheet: 14.816% at 131072 samples; 15.186% at this budget.
    const fill = probeEscapeFill4(
      buildEscapeDE4(mandelboxBrick()),
      FILL_SAMPLES,
    );

    expect(fill).toBeGreaterThan(0.08);
    expect(fill).toBeLessThan(0.25);
  });

  it("keeps mandelboxColumn a solid but partial fraction of the 4-ball", () => {
    // Sheet: 14.452% at 131072 samples; 14.722% at this budget.
    const fill = probeEscapeFill4(
      buildEscapeDE4(mandelboxColumn()),
      FILL_SAMPLES,
    );

    expect(fill).toBeGreaterThan(0.08);
    expect(fill).toBeLessThan(0.25);
  });

  it("keeps hybridChainShells a THIN set that still renders", () => {
    // Sheet: 0.346% at 131072 samples, 0.464% at this budget — 43x less
    // volume than the brick while drawing 1.06x its rays (43.7% against
    // 41.4%), which is why the upper bound here sits four times BELOW the
    // pair's lower one and the lower bound is only "not empty".
    const fill = probeEscapeFill4(
      buildEscapeDE4(hybridChainShells()),
      FILL_SAMPLES,
    );

    expect(fill).toBeGreaterThan(0);
    expect(fill).toBeLessThan(0.02);
  });
});

describe("the second-wave 4D surface presets", () => {
  // The gate pairing is the point (the first trio's describe block above
  // carries the full argument): a preset whose `w` content dropped would
  // pass every other test here and silently become its 3D twin.

  it("turnedShells turns the HEAD link — refused in 3D, admitted in 4D", () => {
    const transforms = turnedShells();
    const gate3 = analyzeEscapeSystem(transforms);
    expect(gate3.status).toBe("ineligible");
    expect(gate3.reasons.join("; ")).toContain("map 1 extends into 4D");
    expect(analyzeEscapeSystem4(transforms).status).toBe("eligible");
    // It is hybridChainQuaternion with the head link turned — the mirror
    // of hybridChainShells' own relationship, so the link-turn cannot
    // drift onto the wrong link.
    const [head, power] = turnedShells();
    const [flatHead, flatPower] = hybridChainQuaternion();
    expect({ ...head, w: undefined }).toEqual({ ...flatHead, w: undefined });
    expect(power).toEqual(flatPower);
    expect(head.w).toEqual({ rotation: { xw: 0.3 } });
  });

  it("brickRosette is mandelboxBrick's map under a three-fold wedge", () => {
    expect(brickRosette()).toEqual(mandelboxBrick());
    // The 3D gate refuses the w-rotated map...
    expect(analyzeEscapeSystem(brickRosette()).status).toBe("ineligible");
    // ...and refuses it just as hard WITH the kaleidoscope (a w-free wedge
    // still rotates the query, but the system itself is what extends into
    // 4D); the 4D gate admits the whole composition.
    expect(
      analyzeEscapeSystem(brickRosette(), null, { order: 3, plane: "xz" })
        .status,
    ).toBe("ineligible");
    expect(
      analyzeEscapeSystem4(brickRosette(), null, { order: 3, plane: "xz" })
        .status,
    ).toBe("eligible");
    expect(PRESET_SYMMETRIES.brickRosette).toEqual({ order: 3, plane: "xz" });
  });
});
