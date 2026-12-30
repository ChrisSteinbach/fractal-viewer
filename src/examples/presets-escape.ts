/**
 * The escape-time systems, whose maps do not contract: the Mandelbox, the fold
 * chains, the Mandelbulb, the cross-family hybrid chains and their 4D turns.
 */

import type { Rotation4, Transform } from "../shape/types";
import type { Vec3 } from "../shape/vec";

/**
 * The escape-time Mandelbox family's shared recipe: ONE fold map
 * at a non-contracting weight, no pre-fold offset.
 *
 * `analyzeSurfaceSystem` refuses this shape — an expanding map has no IFS
 * attractor to descend onto — and that refusal is precisely what routes it to
 * `escape-de.ts` instead, which iterates the map FORWARD from each query and
 * marches the boundary of the set whose orbits stay bounded. So these presets
 * reach a render mode no other preset can, which is the whole reason they
 * exist: before them the only way into the escape-time mode was to author a
 * single fold map by hand and hope the weight was a good one.
 *
 * `weight` is the classic Mandelbox `scale`, and it is the family's real
 * knob — the three presets below are one number apart and are three different
 * objects. `position` (the fold's box/sphere centre) is a second, continuous
 * one: left at zero here for the textbook object, but live, and morphs and
 * mutations already interpolate it.
 */
function escapeMandelbox(weight: number): Transform[] {
  return [
    {
      id: 0,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      variations: [{ type: "mandelbox", weight }],
    },
  ];
}

/**
 * The Mandelbox itself, at the canonical scale 2 — the knobbly
 * fractal ball with crevices running to every depth, and the object the
 * escape-time mode was built for. Measured (`scripts/escape-form-sweep.harness.ts`):
 * its non-escaping set fills 10.6% of the bailout ball and reaches to the
 * ball's own radius, so the session's opening framing is right for it.
 */
export function mandelboxClassic(): Transform[] {
  return escapeMandelbox(2);
}

/**
 * The same map at scale 3: by far the sparsest of the three at
 * 2.8% ball fill, and the sparseness is what shapes it — the solid breaks up
 * into many small densely-packed lobes arranged in a shell around a hollow
 * centre, which from the session's opening view reads as a ring. (Described
 * from the shipped render at that pose rather than from the fold algebra: an
 * earlier draft of this comment called it "a ball drilled through by rings of
 * circular voids", which is the CPU harness's higher-angle view and overstates
 * what the default framing shows.)
 */
export function mandelboxRings(): Transform[] {
  return escapeMandelbox(3);
}

/**
 * The same map at scale -1.5. Negative scales turn the Mandelbox
 * inside out: the set becomes a solid CUBE (17.7% ball fill, the fattest of
 * the three) with fractal detail carved into its faces rather than a lobed
 * ball — the cheapest of the three to march, and the one that reads clearly
 * at a glance.
 */
export function mandelboxCube(): Transform[] {
  return escapeMandelbox(-1.5);
}

/**
 * One link of an escape-time CHAIN in the document's own
 * vocabulary: a transform whose only variation is a single fold, at a
 * `weight` that is the classic Mandelbox `scale` and a `rotation` that is
 * genuinely part of the formula rather than a re-posing (the orbit applies
 * `M` before the fold, and folds do not commute with rotations).
 *
 * The whole point of these presets is that the transform LIST is a formula
 * chain: orbit step `i` applies link `i mod n`, with the Mandelbrot offset
 * `+ p` and the bailout test after EACH link (see `escape-de.ts` — "THE LIST
 * IS THE SEQUENCE"). So a link is exactly {@link escapeMandelbox}'s single
 * map with the list one longer, and no preset below invents any vocabulary
 * the single-map trio did not already have.
 */
function foldLink(
  id: number,
  type: "mandelbox" | "boxfold" | "spherefold",
  weight: number,
  rotationY = 0,
): Transform {
  return {
    id,
    position: [0, 0, 0],
    rotation: [0, (rotationY * Math.PI) / 180, 0],
    scale: [1, 1, 1],
    variations: [{ type, weight }],
  };
}

/**
 * "Fold Chain" — the escape-time mode's first HYBRID: a
 * Mandelbox at the canonical scale 2 followed by a box fold at 1.6 through a
 * 20° turn about `y`, the orbit alternating between them one link per step.
 *
 * It exists because the chain shipped with no way in. `escape-de.ts` became a
 * formula chain and both shader mirrors learned to cycle it, but every
 * escape-time preset was still ONE map — so the only route to a hybrid was to
 * hand-author two transforms and guess two weights and an angle, which is the
 * "a render mode with no preset is a mode nobody reaches" hole
 * {@link mandelboxClassic} was created to close, one composition level up.
 *
 * The 20° turn is what makes this a chain rather than a longer Mandelbox: with
 * both links axis-aligned the two folds share the cube's symmetry group, and
 * the second fold's creases land on the first's. Turned, the box fold cuts
 * ACROSS them, and the flanged, ring-eyed body of {@link mandelboxClassic}
 * becomes a wider, flatter-topped mass carved by coarse voids that run right
 * through it (close in it reads as a fluted drum; from the session's opening
 * stand-off, as a cratered round body). Measured
 * (`scripts/escape-chain.harness.ts`'s method): 6.7% of the bailout ball,
 * against the single map's 7.8% — composition here changes the SHAPE at
 * essentially unchanged density, which is the argument for shipping it beside
 * the trio rather than instead of any of them.
 */
export function foldChain(): Transform[] {
  return [foldLink(0, "mandelbox", 2), foldLink(1, "boxfold", 1.6, 20)];
}

/**
 * "Fold Chain Boulder" — three links: Mandelbox 2, Mandelbox −1.5, and
 * {@link foldChain}'s 20°-turned box fold at 1.6. Where the
 * two-link chain is carved by a few coarse voids, this is the densest and
 * roundest of the three — a near-spherical MASS filling its bailout ball,
 * finely pitted all over rather than cut through.
 *
 * The middle link is the map {@link mandelboxCube} is built on. A negative
 * scale turns the Mandelbox inside out (that preset's whole subject), so as
 * a link it re-enters the positive-scale fold's output through an
 * orientation-reversing one every pass, and the turned box fold then cuts
 * across both. Three links, three genuinely different maps: nothing here can
 * collapse back to a longer Mandelbox.
 *
 * SUBSTITUTED, and the reason is framing. The chain first drafted
 * here was `Mandelbox 2 → box fold 1.6 → sphere fold 1.2`, whose silhouette
 * is a far more interesting object — a flat-topped urn with a rim and a
 * waist, no single fold map's shape at any weight. But `buildEscapeDE` pins
 * `boundingRadius` to the BAILOUT ball for every escape system, and a new
 * escape session is framed on exactly that ball, so an object reaching
 * only ~2.0 of a radius-4 ball opens as a speck a quarter of the pane wide
 * (measured: 2.8% ball fill, ~7% of pixels hit). This chain fills 7.8% and
 * reaches 3.96 — the same presence as {@link mandelboxClassic} — which is
 * what a preset owes on load. The urn is still one edit away for anyone who
 * wants it; it is just not what a menu entry should open on.
 */
export function foldChainBoulder(): Transform[] {
  return [
    foldLink(0, "mandelbox", 2),
    foldLink(1, "mandelbox", -1.5),
    foldLink(2, "boxfold", 1.6, 20),
  ];
}

/**
 * "Fold Chain Flower" — {@link foldChain}'s two links under a five-fold
 * kaleidoscope, and the preset that needed {@link PRESET_SYMMETRIES} to
 * exist at all.
 *
 * The kaleidoscope is not decoration here, it is the object: `escape-de.ts`
 * folds the QUERY into one sector before the orbit runs (`foldQueryIntoSector`
 * — 1-Lipschitz, an isometry per sector, so the rendered set is exactly
 * `g⁻¹(M)` and costs nothing per orbit step), which makes the result dihedral
 * rather than the chaos game's cyclic. Looked at down its own axis it is a
 * five-petalled flower around a ring; obliquely — the app's opening camera —
 * it reads as radial fluting on a drum, so this preset rewards an orbit to
 * the pole in a way the other two do not.
 *
 * FIVE, specifically. Both links' folds are odd axis by axis, so the chain
 * already carries the cube's own symmetry and a wedge fold at order 2 or 4
 * would be a NO-OP — the preset would silently be {@link foldChain} again.
 * Five is coprime to the cube's 4-fold axis, so every sector boundary cuts
 * new geometry. Measured 7.0% of the bailout ball against the bare chain's
 * 6.7%: the fold moves structure around the axis without inflating the set.
 */
export function foldChainFlower(): Transform[] {
  return foldChain();
}

/**
 * The Mandelbulb family's shared recipe: ONE map whose only
 * variation is the `bulb` triplex 8th power at weight 1 — the exact shape
 * `analyzeBulbSystem` admits, and the deliberate complement of both other
 * surface gates (`analyzeSurfaceSystem` refuses it for "uses variations",
 * `analyzeEscapeSystem` for "not a pure fold"). Surface then iterates the
 * map FORWARD from every query and marches the boundary of the set whose
 * orbits stay bounded: the Mandelbulb.
 *
 * These exist for {@link mandelboxClassic}'s reason, one object over: the
 * `bulb` variation, its CPU estimator and both shader mirrors all shipped
 * before anything routed a bulb system into the renderer, so the only way
 * to reach the most famous 3D fractal there is was to author a single
 * triplex-power map by hand and hope. A render mode with no preset is a
 * mode nobody reaches.
 *
 * The whole family is ONE map with two knobs, and both are already
 * document state that morphs and mutations interpolate: `position` is the
 * PRE-power offset `t` (the textbook object is `t = 0`), and `rotation`
 * is a genuinely SECOND family rather than a re-posing, because `M` does
 * not commute with the triplex power (see `bulb-de.ts`). The power itself
 * is fixed at 8 and deliberately not a knob — every power needs its own
 * closed form, since triplex multiplication is not associative.
 */
function bulbMap(t: Vec3 = [0, 0, 0], rotation: Vec3 = [0, 0, 0]): Transform[] {
  return [
    {
      id: 0,
      position: t,
      rotation,
      scale: [1, 1, 1],
      variations: [{ type: "bulb", weight: 1 }],
    },
  ];
}

/**
 * The Mandelbulb itself — the White/Nylander triplex 8th power
 * at `t = 0`, which is the object every published "Mandelbulb" render
 * shows: a knobbly ball of stacked bulbs with a fluted equator and
 * filigree running into every crease. `scripts/bulb-preview.harness.ts`'s
 * first panel is this exact system through the shipped estimator.
 */
export function mandelbulbClassic(): Transform[] {
  return bulbMap();
}

/**
 * The same power with a pre-power offset. `t` is added BEFORE
 * the triplex power rather than after it, so it does not slide the object
 * — it bites into it, opening the bulbs asymmetrically and breaking the
 * z-axis symmetry the classic object has. The one continuous deformation
 * knob the mode carries, at a value the harness sheet renders.
 */
export function mandelbulbOffset(): Transform[] {
  return bulbMap([0.2, -0.1, 0.3]);
}

/**
 * The same power behind a ROTATION — a genuinely different
 * object, not a different view of the first. A rigid rotation `M` applied
 * before the power does not commute with it (the triplex power is defined
 * in spherical coordinates about the z axis, so rotating first moves
 * which direction the eight-fold azimuthal fan is measured from), and the
 * orbit re-applies `M` every iteration: the poles walk, and the stacked
 * bulbs shear into a spiral rather than a stack. Turning the camera
 * around {@link mandelbulbClassic} can never produce it.
 */
export function mandelbulbRotated(): Transform[] {
  return bulbMap([0, 0, 0], [0.4, -0.8, 0.3]);
}

/**
 * One link of a CROSS-FAMILY escape-time chain: {@link foldLink}'s
 * SIBLING, admitting the two POWER maps — `bulb`, `qsquare` — beside the
 * three folds, and spending its fourth parameter on a uniform `scale` where
 * {@link foldLink} spends one on rotation. `scale` is `escape-de.ts`'s
 * "pre-scale" — the same affine scale every transform already carries,
 * multiplying the point BEFORE the variation runs.
 *
 * A SIBLING RATHER THAN A WIDENING, deliberately. {@link foldLink}'s own doc
 * says it builds a transform whose only variation is a single FOLD, and
 * widening its type union would falsify that sentence for all three
 * `foldChain*` presets without changing a thing about what they build. The
 * two also want different fourth parameters — no fold-chain preset needs a
 * scale, and none of these three needs a rotation — and two independently
 * motivated fourth parameters on one function is worse than two functions
 * with narrower, honest docs. Both return an ordinary `Transform`, so
 * nothing downstream knows a helper exists at all.
 *
 * A power link needs this knob in a way a fold link never did: a
 * unit-weight triplex power's own safe affine scale against this mode's
 * radius-4 bailout ball is 0.30 (0.5 for the quaternion square) —
 * `escape-de.ts`'s `escapeLinkStiffnessLimit`, an order of magnitude
 * tighter than any fold link here has ever needed. The shipped orbit CYCLES
 * rather than chains, which is what makes a link renderable well past that
 * bound rather than merely near it (that module's POWER LINKS ARE STIFF
 * paragraph) — the three presets below sit at 0.5, past the bulb's own
 * "safe" limit, and still render cleanly.
 */
function hybridLink(
  id: number,
  type: "boxfold" | "spherefold" | "mandelbox" | "bulb" | "qsquare",
  weight: number,
  scale = 1,
): Transform {
  return {
    id,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [scale, scale, scale],
    variations: [{ type, weight }],
  };
}

/**
 * "Hybrid Chain Cube" — the escape-time mode's first CROSS-FAMILY chain:
 * {@link mandelboxCube}'s own inside-out mandelbox fold (weight −1.5)
 * followed by a Mandelbulb triplex power pre-scaled to 0.5. A
 * Mandelbox and a Mandelbulb, in one formula chain — exactly the
 * combination `escape-de.ts`'s CROSS-FAMILY LINKS section widened the chain
 * to reach, where before the three estimators shipped as three separate
 * modes, unable to be combined.
 *
 * The composition reads as exactly what it is. {@link mandelboxCube}'s
 * negative-scale fold is already a solid cube with fractal detail carved
 * into its faces (that preset's own doc); cycling a pre-scaled bulb link
 * into the orbit after it stamps a Mandelbulb's cauliflower skin onto those
 * faces and bores circular pits into them — unmistakably two named objects
 * composed, not a third, unrelated one.
 *
 * Measured (`scripts/hybrid-chain.harness.ts`'s own preset test, a single
 * quiet-box run — see that file to regenerate these figures rather than
 * re-derive them): 29.0% of rays hit; `probeEscapeFill` reads 17.642% of
 * the bailout ball filled at 131072 samples — the densest of the three
 * hybrids, and the only one with double-digit fill. It is also the
 * priciest per eval of the three (0.34 us), and the only hybrid dearer
 * than either shipped fold control (foldChain 0.15, mandelboxClassic
 * 0.14 — 2.3-2.4x). Plausibly the same mechanism as the module doc's
 * n-times iteration ceiling, paid only by a non-escaping orbit — this
 * chain leaves the most orbits non-escaping of the three, consistent
 * with being the only one whose fill sits in double digits — though the
 * cost/fill relationship was not separately measured for this trio. Its
 * heuristic bound is also the loosest of the three at this pose (44.1%
 * raw overshoot, against Quaternion's 7.3% and Craters' 0.0%) — but the
 * DAMPED marching step, the number that actually governs the tracer,
 * overshoots only 0.3% of the time, tighter than the shipped
 * {@link foldChain} control's 4.1%.
 */
export function hybridChainCube(): Transform[] {
  return [hybridLink(0, "mandelbox", -1.5), hybridLink(1, "bulb", 1, 0.5)];
}

/**
 * "Hybrid Chain Craters" — the POWER LINK FIRST: a Mandelbulb
 * triplex power pre-scaled to 0.5, followed by {@link mandelboxClassic}'s
 * own mandelbox fold at weight 2 — the same two map types
 * {@link hybridChainCube} chains, reordered, and at the classic scale
 * rather than Cube's inside-out −1.5.
 *
 * LINK ORDER IS A REAL KNOB, and this pair is the demonstration: the same
 * two maps, the other way round, are a different object entirely. Cube's
 * fold-then-bulb order reads as a cube with a Mandelbulb skin stamped onto
 * its faces; running the bulb FIRST instead folds its already
 * power-stretched output back toward the origin every pass, and the result
 * reads as nothing like a cube at all — a pitted sphere whose entire
 * surface is bulb-shaped craters.
 *
 * A thin fractal, and not merely by description: 18.5% of rays hit while
 * `probeEscapeFill` reads just 0.011% of the bailout ball filled at
 * 131072 samples (same harness run as {@link hybridChainCube}'s doc).
 * {@link mandelboxRings} is the shipped precedent for exactly this
 * shape — a thin fractal with a large surface and essentially no
 * volume: `escape-de.ts`'s own EMPTY CHAINS section quotes it at
 * "0.0000% fill at 65536 samples." Both are systems a volume probe reads
 * as next to nothing while the renderer fills a meaningful fraction of
 * the frame with them — literally the pair of numbers the blank-frame
 * notice's first cut got wrong, reproduced by a preset that ships.
 *
 * Its heuristic bound is exact at this pose (0.0% / 0.0% overshoot), and
 * at 0.08 us/eval it is cheaper than BOTH shipped fold controls
 * (foldChain 0.15, mandelboxClassic 0.14) — not merely the cheapest of
 * the three hybrids. A cross-family chain costing less per estimate than
 * the single Mandelbox is the opposite of what a stiff power link sounds
 * like it should produce: an orbit that leaves via the stiff bulb link
 * on its first pass never reaches the fold at all, so it never pays the
 * chain's n-times iteration ceiling, resolving well inside the 30-pass
 * budget (by pass 8, per the harness's own budget table).
 */
export function hybridChainCraters(): Transform[] {
  return [hybridLink(0, "bulb", 1, 0.5), hybridLink(1, "mandelbox", 2)];
}

/**
 * "Hybrid Chain Quaternion" — the only place in the app a `qsquare` map
 * renders at all: {@link mandelboxClassic}'s own mandelbox fold
 * at weight 2, followed by the quaternion square pre-scaled to 0.5.
 *
 * `qjulia-de.ts` measured the quaternion square ALONE as smooth and
 * detail-free — twenty panels across rotations, rotor-posed slices and
 * several constants, all shells and whorls and none of them fractal
 * detail — and a renderer of its own was refused on exactly that
 * measurement (see that module's doc). `escape-de.ts`'s own gate names it
 * directly on the same grounds when it refuses a LONE quaternion square —
 * "`qjulia-de.ts`'s measured-dull object" — but a chain is not a lone map,
 * and composed with a fold the object earns a place it does not have
 * alone.
 *
 * Measured (same harness run as {@link hybridChainCube}'s doc): 47.9% of
 * rays hit; `probeEscapeFill` reads 1.587% of the bailout ball filled at
 * 131072 samples, at 0.11 us/eval — cheaper than BOTH shipped fold
 * controls (foldChain 0.15, mandelboxClassic 0.14), 0.73x foldChain's
 * cost despite being a genuinely new map pairing. Its heuristic bound is
 * also TIGHTER than that control at the same pose (7.3% / 2.1% overshoot
 * against 8.0% / 4.1%), another instance of composition not degrading DE
 * quality (`escape-de.ts`'s COMPOSITION BUYS DE QUALITY section). One
 * plausible contributor, not separately confirmed here: one of the two
 * links' bound is EXACT rather than heuristic — the quaternion square's
 * `2|y|` local factor, exact because quaternion norms are multiplicative
 * rather than merely Lipschitz-bounded.
 */
export function hybridChainQuaternion(): Transform[] {
  return [hybridLink(0, "mandelbox", 2), hybridLink(1, "qsquare", 1, 0.5)];
}

/**
 * The 4D escape-time PAIR's shared recipe: {@link mandelboxCube}'s
 * own map — the inside-out fold at weight −1.5 — with ONE `w`-mixing rotation
 * angle spliced onto it, and nothing else touched.
 *
 * SPREAD ONTO THE 3D PRESET'S TRANSFORM rather than re-spelled, because the
 * pair's whole claim is that these two systems ARE {@link mandelboxCube} with
 * one angle changed. Written out longhand that claim would be a comment
 * anybody could falsify with an edit; here it is the code, and the two
 * presets below differ from each other by exactly the argument. A rotation is
 * the only parameter the recipe takes because the rotation is the only thing
 * that differs — the `w` block (`types.ts`'s
 * {@link import("../shape/types").WExtension}) carries a `w` position, a `w` scale
 * and a shear too, and none of them is in play here.
 *
 * BOTH ARE REFUSED BY THE 3D GATE AND ADMITTED BY THE 4D ONE, which is the
 * whole reason they are new objects rather than new views:
 * `analyzeEscapeSystem` reports `map 1 extends into 4D` for each of them, and
 * `analyzeEscapeSystem4` — the twin whose folds treat `w` exactly like a
 * spatial axis — admits them. No 3D document can express either.
 *
 * A `w` ROTATION AND NEVER A `w` TRANSLATION, and that is measured rather
 * than stylistic. A sweep of the other knob — the quaternion square's `k`
 * component, i.e. a `w` OFFSET on a chain link — came back negative: it
 * behaves as a weaker fourth translation, every slice off `w = 0` is an
 * EROSION of the `w = 0` set (containment 94-98%), and there is nothing left
 * to draw at all by `w0 = 0.8`. A translation cannot MIX `w` with a spatial
 * axis; it can only slide the object along an axis the render then cuts
 * across. A rotation mixes, so a flat query's orbit leaves the `w = 0`
 * hyperplane at the very first link. `scripts/escape-4d.harness.ts` section 3
 * re-ran that same question against the rotation knob (on its own subject
 * chain, `mandelbox 2` turned `xw 0.35` then `mandelbox −1.5`, not on this
 * pair) and got the opposite answer: containment reads 57.0 / 55.3 / 52.5 /
 * 61.3 / 61.5% as `w0` runs 0.1 → 1.2, so roughly HALF of every offset
 * slice's members are not members of the `w0 = 0` slice — genuinely different
 * cuts rather than a shrinking subset — and 16.0% of rays still draw at
 * `w0 = 1.2`, where the translation sweep had gone blank by 0.8. The slice
 * slider is a live knob on a `w`-rotated system; it pays in density, not in
 * existence.
 */
function turnedCube(
  rotation: Pick<Rotation4, "xw" | "yw" | "zw">,
): Transform[] {
  const [cube] = mandelboxCube();
  return [{ ...cube, w: { rotation } }];
}

/**
 * "Mandelbox Brick" — {@link mandelboxCube} turned 1.0 rad in the `xw`
 * plane, and half of a PAIR whose other half is {@link mandelboxColumn}.
 *
 * THE ROTATION PLANE PICKS THE LONG AXIS, and that is the pair's subject.
 * `mandelboxCube` renders a solid cube with fractal detail carved into its
 * faces, and the sheet's per-axis extent column reads 2.00/2.00/2.00 for it —
 * a cube, to the instrument's own resolution. Turn the same map into `w` and
 * the proportions move with the PLANE: `xw` reads 3.13/2.00/2.00, a wide
 * BRICK with its face medallions flattened into shallow pits, while
 * {@link mandelboxColumn}'s `yw` reads 2.00/2.49/2.00, a standing column. A
 * 4D rotation showing up as a 3D PROPORTION is the clearest thing this family
 * can show a user, and it happens here on a single-map document — the
 * simplest shape either escape-time gate admits. (`reach` cannot see any of
 * it: reach is a radius, and a brick and a cube of the same diagonal read
 * identically through one, which is why `scripts/escape-4d.harness.ts` prints
 * three numbers per row.)
 *
 * AND THE 4D VIEW'S ROTOR UNDOES IT, live. The sheet's section 4 poses this
 * exact system through `rotorInv · vec4(p, w0)`, the kernel body's own lift,
 * and the three `w`-FREE control poses hold its member count to 0.4%
 * (67367-67604 against the identity pose's 67427) — a rigid turn, exactly as
 * the algebra requires. The `xw` rotor poses instead drop 20-28% of their
 * members and walk the extent from 3.13/2.00/2.00 through 2.39 and 2.14 to
 * EXACTLY 2.00/2.00/2.00 at rotor `xw = 1.0`: the rotor cancelling the
 * document's own `xw = 1` and handing back cube proportions. `zw 0.6`
 * redirects instead, to 3.13/2.00/2.42. So on this pair — anisotropic in `w`
 * by construction — the 4D rotor slider reads as geometry rather than as a
 * tumble, which the sheet's other subject (a chain, near-isotropic in `w`)
 * does not do.
 *
 * Measured at the entry pose (`scripts/escape-4d.harness.ts`'s shortlist,
 * where this row is `escapeBrick`): 41.4% of rays hit, against the 3D
 * {@link mandelboxCube} control's 30.7% through the same marcher at the same
 * camera — 4-ball fill 14.816%, `w = 0` slice fill 25.705%. Cost 1.45
 * us/eval against the control's 0.90. The fill, extent and hit columns are
 * seeded and deterministic; the us column is wall clock and moves with the
 * machine, so read it as the 1.6x ratio to the control on that same run.
 */
export function mandelboxBrick(): Transform[] {
  return turnedCube({ xw: 1 });
}

/**
 * "Mandelbox Column" — the same map as {@link mandelboxBrick}, turned 0.8 rad
 * in `yw` instead of `xw`. It exists to run that preset's
 * plane → axis claim TWICE, which is what turns an observation into a knob:
 * one rotated system is a curiosity, two systems whose long axis follows the
 * plane you rotated in is a rule the user can predict and steer.
 *
 * The extent column reads 2.00/2.49/2.00 against the brick's 3.13/2.00/2.00
 * and the 3D cube's 2.00/2.00/2.00, so this is a standing COLUMN where that
 * one is a lying brick — and its faces read as banded in horizontal courses
 * rather than medallioned. The two angles differ (1.0 rad and 0.8) because
 * each is the value the sheet measured, not because the plane demands one:
 * the axis follows the PLANE, and the angle sets how far.
 *
 * Measured at the entry pose (the sheet's `escapeColumn` row): 41.6% of rays,
 * 4-ball fill 14.452%, slice fill 21.512%, 1.30 us/eval. The two columns a
 * user reads as "is it there" land within half a point of the brick's (41.4%
 * of rays, 14.816% fill); what moves is the shape — the extents above, and a
 * `w = 0` slice 4.2 points thinner. That is the pair's point.
 * Both are refused in 3D with `map 1 extends into 4D` (see {@link
 * turnedCube}).
 */
export function mandelboxColumn(): Transform[] {
  return turnedCube({ yw: 0.8 });
}

/**
 * "Brick Rosette" — {@link mandelboxBrick}'s map under a three-fold
 * kaleidoscope ({@link PRESET_SYMMETRIES}), the {@link foldChainFlower}
 * relationship one dimension up: the same document plus a symmetry table
 * entry, rendered as a different object because the escape-time estimator
 * folds the QUERY into one sector before the orbit runs (`foldQueryIntoSector4`
 * — 1-Lipschitz, an isometry per sector, so the set is exactly `g⁻¹(M)`).
 *
 * THREE, SPECIFICALLY, and measured on this exact system rather than
 * inherited: the underlying brick carries its box fold's per-axis mirror,
 * so the order-2 wedge is an EXACT no-op on the rendered slice — 0 of
 * 65536 sampled points change side. But unlike the near-isotropic chain
 * the 4D lift's measurement sheet ran its sweep on, the brick's `xw` turn
 * breaks every OTHER mirror, so higher even orders are NOT no-ops here
 * (order 4 changes 5.3% of points) — they are just mirrors twice over,
 * rosettes with even petal counts that read as the same picture in half
 * the sectors. Three-fold (8.0% of points moved against order 1) is the
 * smallest order that is neither the identity nor a mirror: every petal
 * is new geometry, which is what a rosette preset is for. Figures:
 * `scripts/preset-4d-showcase.harness.ts`'s wedge-order block.
 *
 * The wedge plane is deliberately a `w`-FREE one (`xz`): a `w`-plane wedge
 * reads as the unsymmetrised object with its lobes rearranged (the sheet's
 * KALEIDOSCOPE section), because the wedge's symmetry plane contains `w`
 * and so does not lie in the rendered slice. `analyzeEscapeSystem` refuses
 * the underlying system (it extends into 4D); `analyzeEscapeSystem4` admits
 * it WITH the kaleidoscope — a w-free wedge never rotates anything into
 * 4D, which is exactly what the 3D gate's kaleidoscope clause checks.
 */
export function brickRosette(): Transform[] {
  return turnedCube({ xw: 1 });
}

/**
 * "Hybrid Shells" — {@link hybridChainQuaternion} with the QUATERNION SQUARE
 * link turned 0.35 rad in the `zw` plane: the cross-family member
 * of the 4D escape-time trio, and the sheet's own pick if only one of the
 * three shipped.
 *
 * WHICH LINK CARRIES THE ROTATION IS THE WHOLE DESIGN, and
 * `scripts/escape-4d.harness.ts` says so outright — "IF ONE ROW OF THIS SHEET
 * DECIDES A PRESET, IT IS THAT ONE". Rotating the chain's HEAD (the Mandelbox
 * at weight 2) reaches every later step through the whole orbit: it costs a
 * third of the rays, 49.2% → 32.6%, and FLATTENS the set along the rotated
 * axis while the other two hold, per-axis extents running 3.99/4.00/3.99 →
 * 3.16/4.00/3.99 → 1.29/4.00/3.99 as the angle opens. Rotating the POWER link
 * instead leaves all three extents at 3.99/4.00/3.99 on every row of that
 * sweep and holds 43.8-51.6% of rays, because a power link's output meets the
 * bailout test before any fold can compound it — so the rotation DEFORMS
 * without shrinking. It is the one link position in the family that costs
 * essentially nothing. (The sweep turns `xw`; this preset ships `zw 0.35`,
 * which the shortlist measures at 43.7% of rays against the 3D twin's 47.9%
 * — the same verdict at a second plane.) The
 * 3D gate names the link, which is a useful thing to be able to read back:
 * `analyzeEscapeSystem` refuses this system with `map 2 extends into 4D`,
 * and `analyzeEscapeSystem4` admits it.
 *
 * IT IS ALSO `probeEscapeFill`'s OWN WARNING IN MINIATURE, off one table.
 * This chain occupies 0.346% of the bailout 4-ball while drawing 43.7% of its
 * rays; {@link mandelboxBrick} occupies 14.816% and draws 41.4%. That is 43x
 * less volume for 1.06x the pixels. A set of shells is a set of SURFACES and
 * no volume statistic can see one — `escape-de-4d.ts`'s `probeEscapeFill4`
 * doc carries the stronger case, where a `w = 0.4` slice of this preset's
 * own 3D twin has literally zero members in 524288 samples and still
 * draws 20.9% of its rays as a coherent shaded object. Read the hit column.
 *
 * Rendered: broken plates, arcs and hooks scattered round a core — the
 * family's most dramatic morphology, and about as far from
 * {@link mandelboxBrick}'s solid block as this gate's vocabulary reaches.
 *
 * The `w` block is spread onto {@link hybridLink}'s output at the call site
 * rather than passed through a fifth parameter, so this function reads as
 * {@link hybridChainQuaternion} line for line with one field added — the
 * diff a reader wants to see. Widening the helper would instead make all
 * three flat hybrid chains above declare a `w` extension none of them has,
 * which is {@link hybridLink}'s own A SIBLING RATHER THAN A WIDENING
 * argument, one field over.
 */
export function hybridChainShells(): Transform[] {
  return [
    hybridLink(0, "mandelbox", 2),
    { ...hybridLink(1, "qsquare", 1, 0.5), w: { rotation: { zw: 0.35 } } },
  ];
}

/**
 * "Turned Shells" — {@link hybridChainShells}' sibling with the rotation on
 * the OTHER link: the chain's HEAD (the Mandelbox at weight 2) turned 0.3
 * rad in the `xw` plane, the quaternion square left flat. Which link
 * carries the `w` rotation is the whole design space the 4D chain lift's
 * measurement sheet mapped, and the two positions are opposite findings:
 * the power link's rotation deforms without shrinking (that sheet's own
 * verdict, and {@link hybridChainShells}' choice), while a HEAD link's
 * rotation reaches every later step through the whole orbit — it costs
 * rays and flattens the set along the rotated axis. This preset spends
 * that cost on purpose: the slice's extent column reads 3.16/3.99/3.99
 * against the flat chain's 3.97/3.99/3.99, the 4-ball fill RISES
 * (0.476% against 0.415% — the turn trades slice width for `w` depth),
 * and the box architecture rotated out of true renders as larger, cleaner
 * rings and plates — at the design sheet's entry-pose stand-off the turn
 * costs roughly a quarter of its rays against the flat chain. Figures:
 * `scripts/preset-4d-showcase.harness.ts`, which renders the pair beside
 * its flat control and prints the fill/extent columns.
 *
 * Both gates name the difference: `analyzeEscapeSystem` refuses with
 * `map 1 extends into 4D` (head link, not the power link — the reason this
 * is a different object from its sibling and not a re-tune), and
 * `analyzeEscapeSystem4` admits it. No view entry: an escape session
 * frames on the bailout ball like every other escape-time preset.
 */
export function turnedShells(): Transform[] {
  return [
    { ...hybridLink(0, "mandelbox", 2), w: { rotation: { xw: 0.3 } } },
    hybridLink(1, "qsquare", 1, 0.5),
  ];
}
