/**
 * The showcases of the Surface render's contracting descent and materials: the
 * final-transform lens every composition starts from, the swirl and twisted-sponge
 * lenses, the finish and pattern showcases and the fold systems.
 */

import { hyperMengerSpongeTransforms, mengerSponge } from "./presets-flakes";
import type { SurfaceFinish, Transform } from "../shape/types";
import type { Vec3, Vec4 } from "../shape/vec";

/**
 * The identity map the final-transform lens starts as when first enabled: a
 * visual no-op (unit scale, no rotation/translation, no variation) the user then
 * shapes — mirroring how "+ Add" seeds a plain transform.
 */
export function defaultFinalTransform(): Transform {
  return { id: 0, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };
}

/** Size-preserving Surface swirl lens. The pre-scale sets the twist strength;
 * the reciprocal variation weight restores the visible size. Cancel swirl's
 * fixed quarter-turn so its radius-dependent bend is legible against the
 * unwarped sibling. Both showcases keep their enclosing pre-swirl radius
 * below the qualified 0.5 limit; presets.test.ts checks the actual builders. */
function surfaceSwirlLens(scale: number): Transform {
  return {
    ...defaultFinalTransform(),
    rotation: [0, 0, -Math.PI / 2],
    scale: [scale, scale, scale],
    variations: [{ type: "swirl", weight: 1 / scale }],
  };
}

/** The ordinary Sierpinski tetrahedron through a bounded plot-time swirl. */
export function swirlTetrahedronLens(): Transform {
  return surfaceSwirlLens(0.27);
}

/** The ordinary Pentatope through the same lens. A fixed xw tilt gives its
 * zero-thickness Surface slice an oblique cut even before the view tumbles;
 * the absent w scale lifts the same uniform pre-scale into all four axes. */
export function swirlPentatopeLens(): Transform {
  return {
    ...surfaceSwirlLens(0.47),
    w: { rotation: { xw: 0.45 } },
  };
}

/**
 * "Four Finishes" — the surface FINISH feature's showcase, and the one
 * preset whose subject is how a map's part of the surface CATCHES LIGHT
 * rather than where it lands.
 *
 * The system is the fold-FINAL lens archetype: a Sierpinski-shaped
 * four-map affine base under a `boxfold` final transform
 * ({@link fourFinishesLens}), so the descent takes the same
 * `descendLens` sweep the surface tracers' lens arm exists for, and the
 * frame FILLS — a sparse object cannot show a material.
 *
 * WHY FOUR MAPS AND WHY THIS ONE. A finish is keyed on the hit's depth-0
 * winning branch — exactly the partition the "By Transform" colour source
 * paints — so a showcase has to be a system whose partition is already
 * legible to the eye. Four corner maps of a tetrahedron are the most
 * legible partition this project has: each owns a whole visible lobe, so
 * four different finishes read as four MATERIALS of one object rather than
 * as noise. More maps would be more impressive and less instructive;
 * `mandelboxKifs`'s twelve would be a mosaic.
 *
 * The four are chosen to separate the BRDF's terms rather than to be
 * pretty in isolation: GLASS (transmit 0.75 under a fresnel-weighted
 * reflection) shows the thin-shell read, transmitting head-on and
 * reflecting at grazing; GEMSTONE sits beside it, a hard pinpoint specular
 * over a partial transmit; SATIN is the other end of the exponent, a broad
 * soft sheen; and the fourth map is left UNAUTHORED
 * — the classic formula, byte for byte — because the feature's whole
 * claim is that an absent finish renders exactly as it always did, and a
 * showcase that authors every map cannot show it. The comparison IS the
 * fourth panel.
 *
 * Surface-hinted ({@link PRESET_RENDER_HINTS}): finishes are read by the
 * surface tracers and by nothing else, so the preset opens where its
 * subject exists.
 */
export function fourFinishes(): Transform[] {
  const corners: Vec3[] = [
    [0.35, 0.35, 0.35],
    [-0.35, -0.35, 0.35],
    [0.35, -0.35, -0.35],
    [-0.35, 0.35, -0.35],
  ];
  // Glass, gemstone, satin — then the classic control. Every value is a
  // named bundle from the panel's own Finish select (`editor-material-values.ts`'s
  // FINISH_BUNDLES), spelled out here as the numbers the document stores:
  // a bundle is UI vocabulary and never rides a scene, so a preset carries
  // params exactly as a hand-authored scene does. Fields equal to their
  // classic value are OMITTED, which is what the panel's own write rule
  // does and what keeps the fourth map's absence meaningful.
  //
  // NO METAL HERE, and that is a MEASUREMENT rather than a taste: a
  // metalness-1 finish damps the diffuse body away entirely and lights the
  // surface from the backdrop alone, so against this app's SHIPPED dark
  // backdrop (dark's stops are near-black) a chrome map renders very
  // nearly BLACK — measured on this exact system, the lobe that reads
  // bright red unauthored going dark maroon under Chrome. That is
  // physically right (a mirror in an unlit room is dark) and it is exactly
  // why the panel's Finish hint says metals show their backdrop; it is
  // also useless as a showcase, which must read on the backdrop the app
  // actually opens with. The three authored here keep `metalness` at its
  // classic 0, so each shades its own albedo and the differences between
  // them are differences the eye can attribute.
  const finishes: (SurfaceFinish | undefined)[] = [
    // Glass: transmits head-on, reflects at grazing.
    { specular: 0.9, shininess: 96, reflect: 0.35, transmit: 0.75 },
    // Gemstone: a hard pinpoint over a partial transmit.
    { specular: 1, shininess: 128, reflect: 0.5, transmit: 0.35 },
    // Satin: a broad, soft sheen — the other end of the exponent.
    { specular: 0.25, shininess: 8, reflect: 0.08 },
    undefined,
  ];
  return corners.map((position, i) => ({
    id: i,
    position,
    rotation: [0, 0, 0] as Vec3,
    scale: [0.5, 0.5, 0.5] as Vec3,
    ...(finishes[i] ? { finish: finishes[i] } : {}),
  }));
}

/** {@link fourFinishes}'s plot-time lens: the `boxfold` FINAL transform
 * that turns four plain affine corners into a folded surface with enough
 * area to show a material. Turned off-axis so no two lobes catch the light
 * identically — with the fold square to the camera the chrome map and the
 * gemstone map return the same highlight and the sheet reads as two
 * materials, not four. */
export function fourFinishesLens(): Transform {
  return {
    id: 0,
    position: [0.15, -0.1, 0.05],
    rotation: [0.2, 0.3, 0.1],
    scale: [0.9, 0.9, 0.9],
    variations: [{ type: "boxfold", weight: 0.55 }],
  };
}

/**
 * The twisted-sponge maps: the plain Menger's 20 maps each carrying ONE
 * shared twist — the reference construction's own `ma` rotation (53.13°
 * about Y, `atan2(0.8, 0.6)` off KentaYoshii/Raymarcher's matrix). The
 * shared rotation is the columnar twist the family record measured: cells
 * stay legible and the brick chains bend, but the outline cannot — the
 * hull is still the sponge's. The outline is {@link twistedSpongeLens}'s
 * job: the lens wraps the twisted sponge into the round crusty ball.
 */
export function twistedSpongeMaps(): Transform[] {
  const twist: Vec3 = [0, Math.atan2(0.8, 0.6), 0];
  return mengerSponge().map((t) => ({ ...t, rotation: twist }));
}

/** {@link twistedSpongeMaps} one dimension up, over the hyper-Menger. */
export function twistedSponge4Maps(): Transform[] {
  const twist: Vec3 = [0, Math.atan2(0.8, 0.6), 0];
  return hyperMengerSpongeTransforms().map((t) => ({ ...t, rotation: twist }));
}

/**
 * The twisted-sponge lens: the (twisted — {@link twistedSpongeMaps}) Menger
 * sponge through a strong, off-axis `spherefold` FINAL. This is the shipped
 * approximation of the "bent, swollen sponge ball" — the look of
 * KentaYoshii/Raymarcher's twisted Menger render (a fixed rotation applied
 * to the SDF's query point between carve levels). That construction is NOT
 * an IFS — the twist sits between levels at full scale, so no per-map
 * composition closes — and the lens alone cannot reach its shape either
 * (measured, same-renderer A/B against the reference image, 2026-10-08:
 * lens-only crust reads shallow, fine-edge fraction 0.29 against the
 * reference's 0.45; the shared per-map twist alone keeps cells but a box
 * outline — so the SHIPPED TUNED COMPOSITION is both: the columnar twist
 * in the maps plus a lens that bends the outline, fine-edge fraction 0.45).
 * The lens's tuned values: fold radii mR 0.8/fR 0.9 — against the classic
 * 0.5/1.0 this cuts the fold's worst magnification fR²/mR² from 4 to 1.27,
 * which is what stops the sponge's level-1 lobes reading as giant smooth
 * plates — and a strong off-axis rotation (0.35, 0.9273, 0.55) that lands
 * the fold's involution obliquely on the sponge's faces, breaking the
 * face-on views the reference does not show. Position, scale and weight
 * stay the shipped ones (the off-centre fold is load-bearing: recentring
 * it rounds the silhouette but calms the crust — 0.41 — and weight < 1
 * reads identical at this range).
 *
 * The 4D twin ({@link twistedSponge4Lens}) carries the same lens one
 * dimension up with an xw tilt, over the twisted hyper-Menger.
 */
export function twistedSpongeLens(): Transform {
  return {
    ...defaultFinalTransform(),
    position: [0.1, 0.05, -0.1],
    rotation: [0.35, 0.9273, 0.55],
    scale: [0.85, 0.85, 0.85],
    variations: [
      { type: "spherefold", weight: 1, minRadius: 0.8, fixedRadius: 0.9 },
    ],
  };
}

/** {@link twistedSpongeLens} one dimension up. The xw tilt is the
 * swirlPentatopeLens rule: it gives the zero-thickness Surface slice an
 * oblique cut even before the view tumbles — and for the explorer cloud it
 * turns the flat w-ramp into an oblique one, so the hyper-Menger's four
 * directions all read. */
export function twistedSponge4Lens(): Transform {
  return {
    ...twistedSpongeLens(),
    w: { rotation: { xw: 0.45 } },
  };
}

/**
 * The burst lens: the {@link twistedSpongeMaps} sponge through a WIDE-BAND,
 * ORIGIN-CENTRED sphere-fold final — the opposite regime from
 * {@link twistedSpongeLens}'s tuned pair. There the fold radii (0.8/0.9)
 * sit INSIDE the sponge so most of it stays outside the inversion band and
 * keeps its straight plates; here `fixedRadius` 1.3 is WIDER than the
 * sponge's whole hull (boundingRadius ~1.32) with `minRadius` 0.25 deep
 * inside the central void, so nearly the entire sponge sits in the band and
 * the inversion curls every brick chain into an arc around the origin — a
 * wild crusty burst with no flat faces anywhere. The magnification the
 * core magnifies with (fR²/mR² = 27) lands on the central void, which is
 * empty at every recursion level, so the blowup hits nothing; the crust
 * reads dense and scrambled because the band compresses the sponge's outer
 * structure inward while magnifying its inner structure outward.
 *
 * The look is a deliberate sibling, not a tune of the reference-image lens:
 * where {@link twistedSpongeLens} approximates KentaYoshii/Raymarcher's
 * README render (round crusty ball, curved chains, plates still visible),
 * this one abandons the plates entirely. Provenance: measured ablation
 * frames from the lens sweep (2026-10-08, `scripts/tune-doc.ts`'s
 * `twist+lens` mode with `--mR=0.25 --fR=1.3 --scale=1 --pos=0,0,0`), whose
 * scratch render this preset reproduces bit-for-bit (same hit fraction at
 * the same 1024px raster on the real driver).
 *
 * AUTHORING FROM SCRATCH (the panel path, no preset needed): load
 * "Menger Sponge", turn every transform's Y rotation to ~0.93 rad (or load
 * "Twisted Sponge", which already carries the shared twist), then add a
 * final transform with one `spherefold` at weight 1, min radius 0.25,
 * fixed radius 1.3, position origin, scale 1 — the values ride the same
 * sliders this preset ships.
 */
export function twistedSpongeBurstLens(): Transform {
  return {
    ...defaultFinalTransform(),
    rotation: [0.35, 0.9273, 0.55],
    variations: [
      { type: "spherefold", weight: 1, minRadius: 0.25, fixedRadius: 1.3 },
    ],
  };
}

/** {@link twistedSpongeBurstLens} one dimension up, xw tilt per the
 * {@link twistedSponge4Lens} rule. */
export function twistedSponge4BurstLens(): Transform {
  return {
    ...twistedSpongeBurstLens(),
    w: { rotation: { xw: 0.45 } },
  };
}

/**
 * "Mandelbox KIFS" — the fold family's SURFACE-render showcase:
 * twelve maps whose variation lists are each exactly ONE fold entry, so the
 * surface DE can descend them. Its sibling {@link mandelboxLattice} never
 * can: a `mandelbox` + `linear` BLEND is a weighted sum, not a composition,
 * and has no inverse branches to descend (see `surface-de.ts`'s fold
 * section) — this preset is that lattice's pure-fold twin, kept as its own
 * system rather than a derived variant because the pure-fold contraction
 * budget forces every other number to move with it.
 *
 * THE BUDGET. A pure-fold map iterates `w·V(Mp + t)`, so eligibility gates
 * the composite Lipschitz bound `|w|·L_V·sigma_max < 1`. The sphere fold's
 * inner branch multiplies by 4 (`L = 4` for `mandelbox`/`spherefold`), so at
 * the lattice's own fold weight `1.2` the affine scale could go as high as
 * `1/(4·1.2) ≈ 0.208` — but the BINDING constraint is the descent's depth
 * ceiling, not the gate: `buildSurfaceDE` sizes `maxDepth` so the slowest
 * branch factor resolves features below `1e-4`, and a composite of `0.97`
 * would need ~300 levels against `MAX_DESCENT_DEPTH`'s 128 — the clamp
 * measured as ~0.23%R of erosion on exact on-attractor probes (the
 * clamp-erosion residual class, fold edition). `0.19` puts the composite at
 * `4·1.2·0.19 = 0.912`, which resolves in exactly 100 levels — under the
 * ceiling with margin — at a barely-visible cost in fold-structure size.
 * The box fold's branches are plane REFLECTIONS (`L = 1`), so a `boxfold`
 * map's whole budget is `|w|·sigma_max` — which is why the four binder
 * maps below contract at `0.66` where the eight Mandelbox maps must sit
 * at `0.19`.
 *
 * THE SHAPE. Eight `mandelbox` maps sit on the cube's corners (`±0.7`), one
 * per corner: at ratio `0.242` those eight alone are a dust (similarity
 * dimension `log 8 / log 4.1 ≈ 1.5`), so a `boxfold` tetrahedron — the four
 * EVEN corners at `0.62`, contracting at `0.66` — knits them into a
 * connected body. Rendered: a cubic core of rounded, crease-carved blocks
 * with eight corner lobes repeating the whole at every scale, hollow enough
 * (measured 74% empty cells inside its own p90 ball) that the surface tracer
 * sees real interior.
 *
 * THE SYMMETRY. Every element of the tetrahedral group `T_d` is a signed
 * permutation matrix; the box fold acts per axis and is odd, so it commutes
 * with signed permutations, and the sphere fold is radius-only, so it
 * commutes with every orthogonal map. Conjugating a map by a `T_d` element
 * therefore moves ONLY its translation (rotation is identity throughout,
 * scale and variation untouched), and both translation orbits — all eight
 * cube corners, the four even corners — are closed under `T_d`. The
 * attractor carries the full 24-element tetrahedral symmetry with not one
 * rotated map, and the chaos-game cloud lands a `±1.11` cube (max radius
 * `1.92`, octants even to 14%).
 *
 * WHY TWELVE. A fold map expands into 81 (`mandelbox`) or 27 (`boxfold`)
 * inverse branches per descent level, so map count is a direct cost on the
 * tracer, not just on the 24-slot uniform arrays: the 20-cell Menger
 * arrangement of the same maps measured ~14x this system's descent cost for
 * no more structure.
 */
export function mandelboxKifs(): Transform[] {
  const foldWeight = 1.2;
  const foldScale = 0.19;
  const binderScale = 0.66;
  const corner = 0.7;
  const binder = 0.62;
  const transforms: Transform[] = [];
  for (const x of [1, -1]) {
    for (const y of [1, -1]) {
      for (const z of [1, -1]) {
        transforms.push({
          id: transforms.length,
          position: [x * corner, y * corner, z * corner],
          rotation: [0, 0, 0],
          scale: [foldScale, foldScale, foldScale],
          variations: [{ type: "mandelbox", weight: foldWeight }],
        });
      }
    }
  }
  // The even corners (an even number of minus signs) are one of the cube's
  // two inscribed tetrahedra — the orbit `T_d` preserves.
  for (const corners of [
    [1, 1, 1],
    [1, -1, -1],
    [-1, 1, -1],
    [-1, -1, 1],
  ] as Vec3[]) {
    transforms.push({
      id: transforms.length,
      position: [corners[0] * binder, corners[1] * binder, corners[2] * binder],
      rotation: [0, 0, 0],
      scale: [binderScale, binderScale, binderScale],
      variations: [{ type: "boxfold", weight: 1 }],
    });
  }
  return transforms;
}

/**
 * "Hyperbox KIFS" — {@link mandelboxKifs}' fold-FRONTIER construction one
 * dimension up, and the shipped preset that exercises the 4D fold kernel
 * (`core:"fold4"`, reached off `deHasFolds4`) from the menu: before this
 * preset the contracting 4D fold path had no named way in at all — every
 * shipped 4D surface preset is either affine-only or an escape chain, and
 * the 4D fold-branch machinery was reachable only by hand-authoring folds.
 *
 * The maps are the same recipe one dimension up: eight `mandelbox` maps at
 * the tesseract's EVEN-parity corners and eight `boxfold` binders at the
 * odd ones (the parity swap is the 4-cube's own symmetry, the demitesseract
 * relationship the 3D preset's even-corner tetrahedron has to `T_d`), with
 * the `w` coordinate riding the `w` extension at the same contractions —
 * the derived `w` scale IS the spatial one, so the fold budget
 * `4·1.2·0.19 = 0.912` carries over exactly.
 *
 * THE SLICE IS THE SHOW. A zero-thickness cut through the `w = 0`
 * hyperplane shows one cross-section of a genuinely four-dimensional
 * solid; the slice slider sweeps other ones, and — because every map's
 * `w` position is in play, the set's `w` extent is as wide as its `x/y/z`
 * extent — the sections keep changing character instead of eroding away.
 * The 3D twin's doc explains the contraction budget; every figure there
 * (the 0.19 composite, the 100-level depth margin) transfers verbatim
 * because the folds act per axis and the lifted `w` scale is the same
 * 0.19. Sixteen maps is a direct per-query cost (the 3D preset's WHY
 * TWELVE paragraph), accepted because compute is this system's only
 * route — fold-shaped 4D is compute-only — and the GPU kernel prices
 * maps × branches per frontier level, which 16 maps at this mix (8
 * mandelbox / 8 boxfold) keeps near the 3D preset's cost on the same
 * hardware.
 */
export function hyperkifs(): Transform[] {
  const transforms: Transform[] = [];
  // Eight `mandelbox` maps at the tesseract's even-parity corners and
  // eight `boxfold` binders at the odd ones — the parity swap is the
  // 4-cube's own symmetry, so the arrangement is symmetric under the full
  // demitesseract group the way the 3D preset's corners are under T_d.
  for (const [x, y, z, w] of evenTesseractCorners()) {
    transforms.push({
      id: transforms.length,
      position: [x * 0.7, y * 0.7, z * 0.7],
      rotation: [0, 0, 0],
      scale: [0.19, 0.19, 0.19],
      w: { position: w * 0.7 },
      variations: [{ type: "mandelbox", weight: 1.2 }],
    });
  }
  for (const [x, y, z, w] of evenTesseractCorners().map(
    ([x, y, z, w]) => [-x, -y, -z, -w] as Vec4,
  )) {
    transforms.push({
      id: transforms.length,
      position: [x * 0.62, y * 0.62, z * 0.62],
      rotation: [0, 0, 0],
      scale: [0.66, 0.66, 0.66],
      w: { position: w * 0.62 },
      variations: [{ type: "boxfold", weight: 1 }],
    });
  }
  return transforms;
}

/** The eight even-parity corners of the tesseract — the demitesseract, the
 * 4-cube's largest inscribed cross-polytope-analogue simplex set. */
function evenTesseractCorners(): Vec4[] {
  const out: Vec4[] = [];
  for (const x of [1, -1]) {
    for (const y of [1, -1]) {
      for (const z of [1, -1]) {
        for (const w of [1, -1]) {
          const minus =
            (x < 0 ? 1 : 0) +
            (y < 0 ? 1 : 0) +
            (z < 0 ? 1 : 0) +
            (w < 0 ? 1 : 0);
          if (minus % 2 === 0) out.push([x, y, z, w]);
        }
      }
    }
  }
  return out;
}

/**
 * "Wood Grain" — the patterned-Surface feature's post-acceptance showcase.
 * Three spatial affine maps are each duplicated at `w = ±0.15`, so the
 * attractor is a triangular gasket carried through a short fourth-dimensional
 * interval. The six depth-0 partitions alternate the Wood axis y/z/x, making
 * the object-attached grain change direction with the structure instead of
 * reading as one screen-space overlay.
 *
 * WHY THIS EXACT SYSTEM. The pattern release gate's real-Intel matrix —
 * its ordinary 1x,
 * slice-0 affine4 Wood card passed every effect gate, retained its variance
 * through 64x, and was the only Wood card the blinded owner named Wood. The
 * evidence remains deliberately modest (confidence 2/5 and only 2/9 exact
 * names overall), so this is a study of the accepted material, not a claim
 * that every view is unmistakable. The exact accepted settled capture is
 * `affine4/compute/wood/1x/slice-0` in the
 * `pattern-release-machine-e3397fd-20260823a` manifest.
 *
 * The large xyz translations are not decorative: they are the accepted
 * fixture's 67.2x homothety, which kept the complete 1x/4x/16x/64x camera
 * ladder above the production camera's radius floor. Do not normalize them
 * while retaining the fixture claim. Likewise, no finish is authored: the
 * accepted frame paired Wood with the classic lighting response. Only stable
 * material values ride the transforms; the menu label never enters a scene.
 * Surface-hinted because no other renderer reads `surfacePattern`.
 */
export function woodGrain(): Transform[] {
  const spatialPositions: Vec3[] = [
    [33.6, 0, 0],
    [-16.8, 28.896, 0],
    [-16.8, -28.896, 0],
  ];
  const axes = ["y", "z", "x", "y", "z", "x"] as const;
  return spatialPositions.flatMap((position, spatialIndex) =>
    [-0.15, 0.15].map((wPosition, wIndex): Transform => {
      const id = spatialIndex * 2 + wIndex;
      return {
        id,
        position: [...position] as Vec3,
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
        w: { position: wPosition, scale: 0.5 },
        surfacePattern: {
          kind: "wood",
          axis: axes[id],
          scale: 3,
          strength: 1,
        },
      };
    }),
  );
}
