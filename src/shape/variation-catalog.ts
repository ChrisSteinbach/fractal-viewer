/**
 * The variation catalog: what the panel's variation picker says about each
 * {@link VariationType} — its group, a one-line description, and (for the
 * warps whose flam3 defaults draw nothing recognisable) the example
 * parameters its thumbnail is drawn with.
 *
 * Typed as a TOTAL `Record` over `VARIATION_TYPES`, exactly like the
 * registry in `variations.ts`: a new variation that lands without a catalog
 * entry fails to compile, so the picker can never silently grow an
 * uncategorised, undescribed tile.
 *
 * EXAMPLES ARE PREVIEW-ONLY. Adding a variation from the picker still writes
 * `{ type, weight }` alone — absent means classic, byte for byte — and the
 * picker discloses that a tile was drawn with example parameters. The
 * parameter rows below the variation are where a user sets them for real.
 * The coupled warps (`rings`, `waves`, `fan`, `popcorn`) read their
 * transform's own affine rather than a field, so their example is a
 * {@link PreAffineCoupling}, not a parameter.
 */

import type { Variation, VariationType } from "./types";
import { NO_PRE_AFFINE_COUPLING } from "./variation-params";
import type { PreAffineCoupling } from "./variation-params";
import { PREVIEW_FRAME_QUANTILE } from "./variation-preview";
import type { PreviewPlane } from "./variation-preview";

/** The picker's group headings, in display order. */
export const VARIATION_GROUPS = [
  "Folds & 3D",
  "Bends & grids",
  "Inversions & lenses",
  "Polar & radial",
  "Swirls & waves",
  "Blurs & scatter",
  "Complex functions",
] as const;

export type VariationGroup = (typeof VARIATION_GROUPS)[number];

/** Preview-only inputs for a warp whose classic defaults draw a point, the
 * identity, or a collapse — see the module header. */
export interface VariationPreviewExample {
  /** Parameter fields merged over `{ type, weight: 1 }` for the thumbnail. */
  params?: Partial<Omit<Variation, "type" | "weight">>;
  /** The transform-coupled warps' stand-in for their affine coefficients. */
  coupling?: PreAffineCoupling;
  /**
   * Extra entries composed beside the variation itself. `pre_blur` alone
   * collapses everything to the origin (flam3's empty-sum rule); with a
   * `linear` companion its thumbnail shows the jitter it actually adds.
   */
  companions?: readonly Variation[];
  /** The slice the thumbnail shows (default xy) — see
   * `variation-preview.ts`. A view choice, not an input: it is not
   * disclosed as an example. */
  plane?: PreviewPlane;
  /** A tighter framing quantile for a warp whose bulk is a thin curve with
   * tails running to infinity (arch, secant2) — also a view choice. */
  frameQuantile?: number;
}

export interface VariationCatalogEntry {
  group: VariationGroup;
  /** One sentence, at most {@link VARIATION_DESCRIPTION_MAX_WORDS} words. */
  description: string;
  example?: VariationPreviewExample;
}

/**
 * The description budget. The picker shows "Name — description" on one hint
 * line, and the panel's hint budget is 16 words; two words go to the name
 * and the dash, so a description gets fourteen.
 */
export const VARIATION_DESCRIPTION_MAX_WORDS = 14;

export const VARIATION_CATALOG: Readonly<
  Record<VariationType, VariationCatalogEntry>
> = {
  boxfold: {
    group: "Folds & 3D",
    description:
      "Reflects each axis back inside a cube, the Mandelbox box fold.",
  },
  spherefold: {
    group: "Folds & 3D",
    description: "Inverts points between two radii, the Mandelbox sphere fold.",
  },
  mandelbox: {
    group: "Folds & 3D",
    description: "Box fold then sphere fold: one full Mandelbox step.",
  },
  bulb: {
    group: "Folds & 3D",
    description: "The triplex eighth power, the map the Mandelbulb iterates.",
    example: { plane: "xz" },
  },
  qsquare: {
    group: "Folds & 3D",
    description: "Squares the point as a quaternion, the quaternion Julia map.",
  },

  linear: {
    group: "Bends & grids",
    description: "Leaves the point where the affine part put it.",
  },
  bent: {
    group: "Bends & grids",
    description:
      "Doubles negative x and halves negative y, creasing the plane.",
  },
  bent2: {
    group: "Bends & grids",
    description: "Bent with its own scale for each negative half-axis.",
    example: { params: { bent2X: 2, bent2Y: 0.5 } },
  },
  cross: {
    group: "Bends & grids",
    description: "Pulls the plane outward along the axes into a cross.",
  },
  rectangles: {
    group: "Bends & grids",
    description: "Reflects each axis within a grid of rectangular cells.",
    example: { params: { rectanglesX: 0.5, rectanglesY: 0.5 } },
  },
  split: {
    group: "Bends & grids",
    description:
      "Flips alternating bands of the plane by the sign of a cosine.",
    example: { params: { splitXSize: 0.6, splitYSize: 0.6 } },
  },
  pdj: {
    group: "Bends & grids",
    description: "Peter de Jong map: sines and cosines of the other axis.",
    example: { params: { pdjA: 1.4, pdjB: -2.3, pdjC: 2.4, pdjD: -2.1 } },
  },
  bipolar: {
    group: "Bends & grids",
    description: "Bipolar coordinates: two foci pull the plane into lobes.",
  },
  tangent: {
    group: "Bends & grids",
    description: "Tangent of each axis: stretched cells between poles.",
  },
  cylinder: {
    group: "Bends & grids",
    description: "Wraps x around a cylinder and keeps y.",
  },

  spherical: {
    group: "Inversions & lenses",
    description: "Inverts through the unit sphere, turning the inside out.",
  },
  bubble: {
    group: "Inversions & lenses",
    description: "Packs all of space into a ball of nested shells.",
  },
  fisheye: {
    group: "Inversions & lenses",
    description: "Fisheye lens: compresses the radius and swaps the axes.",
  },
  eyefish: {
    group: "Inversions & lenses",
    description: "Fisheye lens with the axes kept in place.",
  },
  perspective: {
    group: "Inversions & lenses",
    description: "Tilts the plane away from the viewer in perspective.",
    example: { params: { perspectiveAngle: 0.6, perspectiveDist: 2 } },
  },
  hyperbolic: {
    group: "Inversions & lenses",
    description: "Angle over radius: splits the plane along hyperbolas.",
  },
  curl: {
    group: "Inversions & lenses",
    description: "A complex reciprocal that curls straight lines into loops.",
  },
  wedge_sph: {
    group: "Inversions & lenses",
    description: "Spherical inversion cut into rotated wedges.",
    example: {
      params: { wedgeSphCount: 4, wedgeSphAngle: 1, wedgeSphHole: 0.1 },
    },
  },
  secant2: {
    group: "Inversions & lenses",
    description: "Secant of the radius: bands that flip at each pole.",
    example: { frameQuantile: 0.6 },
  },

  polar: {
    group: "Polar & radial",
    description: "Unrolls angle and radius onto a flat strip.",
  },
  disc: {
    group: "Polar & radial",
    description: "Angle becomes radius: the plane wraps onto a rippling disc.",
  },
  disc2: {
    group: "Polar & radial",
    description: "Disc with its own rotation and twist.",
    example: { params: { disc2Rot: 0.5, disc2Twist: 1 } },
  },
  spiral: {
    group: "Polar & radial",
    description: "Winds the plane into spiral arms around the origin.",
  },
  horseshoe: {
    group: "Polar & radial",
    description: "Doubles the angle, bending the plane into a horseshoe.",
  },
  heart: {
    group: "Polar & radial",
    description: "Pinches circles into nested heart shapes.",
  },
  diamond: {
    group: "Polar & radial",
    description: "Mixes sines and cosines of angle and radius into diamonds.",
  },
  ex: {
    group: "Polar & radial",
    description: "Cubed lobes of angle plus and minus radius: flared petals.",
  },
  power: {
    group: "Polar & radial",
    description: "Raises the radius to a power set by the angle.",
  },
  exponential: {
    group: "Polar & radial",
    description:
      "Complex exponential: straight lines become circles and spirals.",
  },
  cosine: {
    group: "Polar & radial",
    description: "Complex cosine: a lattice of stretched loops.",
  },
  julia: {
    group: "Polar & radial",
    description: "Complex square root: two half-turn copies of the plane.",
  },
  julian: {
    group: "Polar & radial",
    description: "Julia generalised: several rotated root copies of the plane.",
    example: { params: { julianPower: 3 } },
  },
  juliascope: {
    group: "Polar & radial",
    description: "Like Julian, with every other copy mirrored.",
    example: { params: { juliascopePower: 3 } },
  },
  rings: {
    group: "Polar & radial",
    description:
      "Folds the radius into concentric bands, sized by the transform's offset.",
    example: { coupling: { c10: 0, c11: 0, c20: 0.6, c21: 0 } },
  },
  rings2: {
    group: "Polar & radial",
    description: "Concentric bands with their own width.",
    example: { params: { rings2Val: 0.6 } },
  },
  fan: {
    group: "Polar & radial",
    description:
      "Cuts the angle into fan blades, sized by the transform's offset.",
    example: { coupling: { c10: 0, c11: 0, c20: 0.6, c21: 0 } },
  },
  fan2: {
    group: "Polar & radial",
    description: "Fan blades with their own width and offset.",
    example: { params: { fan2X: 0.6, fan2Y: 2 } },
  },
  ngon: {
    group: "Polar & radial",
    description: "Bends circles into polygons with a set number of sides.",
  },
  super_shape: {
    group: "Polar & radial",
    description: "Bends the radius along a Gielis superformula outline.",
    example: {
      params: {
        superShapeM: 5,
        superShapeN1: 2,
        superShapeN2: 7,
        superShapeN3: 7,
      },
    },
  },
  blob: {
    group: "Polar & radial",
    description: "Wobbles the radius with the angle into a blobby outline.",
    example: { params: { blobLow: 0.3, blobHigh: 1, blobWaves: 6 } },
  },
  flower: {
    group: "Polar & radial",
    description: "Scatters points onto the petals of a rose curve.",
    example: { params: { flowerPetals: 5 } },
  },
  conic: {
    group: "Polar & radial",
    description: "Scatters points inside a conic section outline.",
    example: { params: { conicEccentricity: 0.6 } },
  },

  swirl: {
    group: "Swirls & waves",
    description: "Twists about the z axis, more the farther from the origin.",
  },
  sinusoidal: {
    group: "Swirls & waves",
    description: "Sine of each axis squeezes space into a wavy box.",
  },
  handkerchief: {
    group: "Swirls & waves",
    description:
      "Ripples outward with the radius like a fluttering handkerchief.",
  },
  waves: {
    group: "Swirls & waves",
    description:
      "Sine waves across each axis, driven by the transform's own affine.",
    example: { coupling: { c10: 0.4, c11: 0.4, c20: 0.6, c21: 0.6 } },
  },
  waves2: {
    group: "Swirls & waves",
    description: "Sine waves with their own frequency and amplitude per axis.",
    example: {
      params: {
        waves2ScaleX: 0.3,
        waves2ScaleY: 0.3,
        waves2FreqX: 4,
        waves2FreqY: 4,
      },
    },
  },
  popcorn: {
    group: "Swirls & waves",
    description: "Small tangent kicks that pop points into ripples.",
    example: { coupling: { c10: 0, c11: 0, c20: 0.3, c21: 0.3 } },
  },

  gaussian_blur: {
    group: "Blurs & scatter",
    description:
      "Random Gaussian scatter around the origin; ignores the input.",
  },
  blur: {
    group: "Blurs & scatter",
    description: "A random point in the unit disc; ignores the input.",
  },
  pre_blur: {
    group: "Blurs & scatter",
    description: "Jitters the point before the other variations run.",
    example: { companions: [{ type: "linear", weight: 1 }] },
  },
  noise: {
    group: "Blurs & scatter",
    description: "Random scatter that grows with the point's distance.",
  },
  radial_blur: {
    group: "Blurs & scatter",
    description: "Random spin and zoom streaks around the origin.",
    example: { params: { radialBlurAngle: 0.5 } },
  },
  arch: {
    group: "Blurs & scatter",
    description: "Scatters points along a random arch; ignores the input.",
    example: { frameQuantile: 0.6 },
  },
  rays: {
    group: "Blurs & scatter",
    description: "Random rays streaking out from the origin.",
  },
  blade: {
    group: "Blurs & scatter",
    description: "Random blade-shaped streaks along each point's radius.",
  },
  twintrian: {
    group: "Blurs & scatter",
    description: "Random twin-triangle streaks along each point's radius.",
  },
  pie: {
    group: "Blurs & scatter",
    description:
      "A random point in one of several pie slices; ignores the input.",
  },
  parabola: {
    group: "Blurs & scatter",
    description: "Random points under a sine and cosine parabola.",
    example: { params: { parabolaHeight: 1, parabolaWidth: 1 } },
  },

  exp: {
    group: "Complex functions",
    description: "Complex exponential: x sets the radius, y the angle.",
  },
  log: {
    group: "Complex functions",
    description:
      "Complex logarithm: the plane unrolls into a strip of log-radius and angle.",
  },
  sin: {
    group: "Complex functions",
    description:
      "Complex sine: vertical lines bend into ellipses and hyperbolas.",
  },
  cos: {
    group: "Complex functions",
    description:
      "Complex cosine: the complex sine shifted by a quarter period.",
  },
  tan: {
    group: "Complex functions",
    description:
      "Complex tangent: real-axis poles; far points crowd toward plus or minus i.",
  },
  sec: {
    group: "Complex functions",
    description:
      "Complex secant: one over cosine, with poles along the real axis.",
  },
  csc: {
    group: "Complex functions",
    description:
      "Complex cosecant: one over sine, with poles along the real axis.",
  },
  cot: {
    group: "Complex functions",
    description:
      "Complex cotangent: one over tangent, with a pole at the origin.",
  },
  sinh: {
    group: "Complex functions",
    description:
      "Hyperbolic sine: the complex sine with both planes turned a quarter turn.",
  },
  cosh: {
    group: "Complex functions",
    description:
      "Hyperbolic cosine: horizontal lines bend into ellipses and hyperbolas.",
  },
  tanh: {
    group: "Complex functions",
    description:
      "Hyperbolic tangent: imaginary-axis poles; far points crowd toward plus or minus one.",
  },
  sech: {
    group: "Complex functions",
    description:
      "Hyperbolic secant: one over cosh, with poles along the imaginary axis.",
  },
  csch: {
    group: "Complex functions",
    description:
      "Hyperbolic cosecant: one over sinh, with a pole at the origin.",
  },
  coth: {
    group: "Complex functions",
    description:
      "Hyperbolic cotangent: one over tanh, with a pole at the origin.",
  },

  square: {
    group: "Blurs & scatter",
    description: "A random point in a unit square; ignores the input.",
  },
  boarders: {
    group: "Bends & grids",
    description:
      "Shrinks each unit cell's contents, pushing most toward its borders: bordered tiles.",
  },
  butterfly: {
    group: "Bends & grids",
    description: "Folds the plane into a pair of butterfly wings.",
  },
  edisc: {
    group: "Bends & grids",
    description:
      "Elliptic coordinates about two foci, rolled into a small disc.",
  },
  elliptic: {
    group: "Bends & grids",
    description:
      "Elliptic coordinates: confocal ellipses unroll into a flat strip.",
  },
  foci: {
    group: "Bends & grids",
    description:
      "Half-angle hyperbolic cotangent: far points crowd toward plus or minus one.",
  },
  loonie: {
    group: "Inversions & lenses",
    description:
      "Inside a circle sized by its weight, points near the center fly outward.",
  },
  polar2: {
    group: "Polar & radial",
    description:
      "Polar coordinates on a log-radius strip, with angle measured from y.",
  },
  scry: {
    group: "Inversions & lenses",
    description:
      "Inverts the plane: distant points fall inward, the center spreads to a ring.",
  },

  cell: {
    group: "Bends & grids",
    description:
      "Shuffles grid cells so the four quadrants interleave, flipped upside down.",
  },
  escher: {
    group: "Polar & radial",
    description:
      "A complex power that rolls the plane into Escher-like spirals.",
    example: { params: { escherBeta: 0.6 } },
  },
  modulus: {
    group: "Bends & grids",
    description: "Wraps the plane into a repeating rectangle of the set size.",
    example: { params: { modulusX: 0.6, modulusY: 0.4 } },
  },
  splits: {
    group: "Bends & grids",
    description:
      "Pushes the four quadrants apart, leaving gaps along both axes.",
    example: { params: { splitsX: 0.3, splitsY: 0.3 } },
  },
  stripes: {
    group: "Bends & grids",
    description: "Squeezes the plane into vertical stripes and bends each one.",
    example: { params: { stripesSpace: 0.5, stripesWarp: 1.5 } },
  },
  whorl: {
    group: "Swirls & waves",
    description:
      "Twists inside and outside a circle sized by its weight, fastest at the rim.",
    example: { params: { whorlInside: 0.5, whorlOutside: 0.5 } },
  },
  flux: {
    group: "Inversions & lenses",
    description: "Bipolar flow between two poles set by its weight.",
    example: { params: { fluxSpread: 0.75 } },
  },
  cpow: {
    group: "Polar & radial",
    description: "Raises the plane to a complex power on a random branch.",
    example: { params: { cpowR: 1.5, cpowI: 0.2, cpowPower: 2 } },
  },
  curve: {
    group: "Swirls & waves",
    description: "Bends each axis by a Gaussian bump across the other.",
    example: {
      params: {
        curveXAmp: 1.5,
        curveYAmp: 1,
        curveXLength: 1.5,
        curveYLength: 1.5,
      },
    },
  },
  lazysusan: {
    group: "Swirls & waves",
    description: "Spins a disc sized by its weight and pushes the outside out.",
    example: {
      params: { lazysusanSpin: 0.7, lazysusanTwist: 1, lazysusanSpace: 0.5 },
    },
  },
  oscilloscope: {
    group: "Bends & grids",
    description: "Mirrors the plane vertically inside a damped cosine band.",
    example: {
      params: {
        oscilloscopeSeparation: 0.5,
        oscilloscopeFrequency: 0.5,
        oscilloscopeAmplitude: 1,
        oscilloscopeDamping: 0.3,
      },
      // Alone the mirror is invisible on the y-symmetric grid; a half
      // linear beside it squeezes the band, so its cosine edge shows.
      companions: [{ type: "linear", weight: 0.5 }],
    },
  },
  popcorn2: {
    group: "Swirls & waves",
    description: "Ripples each axis by the sine of a tangent of the other.",
    example: { params: { popcorn2X: 0.2, popcorn2Y: 0.2, popcorn2C: 3 } },
  },
  separation: {
    group: "Bends & grids",
    description: "Pushes the plane away from both axes, opening a cross gap.",
    example: {
      params: {
        separationX: 0.5,
        separationXInside: 0.2,
        separationY: 0.5,
        separationYInside: 0.2,
      },
    },
  },
  wedge: {
    group: "Polar & radial",
    description: "Cuts the plane into turned wedges with a hole and swirl.",
    example: {
      params: {
        wedgeAngle: 1.8,
        wedgeHole: 0.1,
        wedgeCount: 3,
        wedgeSwirl: 0.3,
      },
    },
  },
  wedge_julia: {
    group: "Polar & radial",
    description: "Julian's random branches, cut into turned wedges.",
    example: {
      params: {
        wedgeJuliaPower: 4,
        wedgeJuliaDist: 1,
        wedgeJuliaCount: 2,
        wedgeJuliaAngle: 1.6,
      },
    },
  },
  auger: {
    group: "Swirls & waves",
    description: "Drills a sine auger along each axis, scaled by distance.",
    example: {
      params: {
        augerFreq: 2,
        augerWeight: 0.8,
        augerSym: 0.5,
        augerScale: 0.5,
      },
    },
  },
  mobius: {
    group: "Inversions & lenses",
    description: "A Möbius map (az + b)/(cz + d) of the complex plane.",
    example: {
      params: {
        mobiusReA: 1,
        mobiusImA: 0.3,
        mobiusReB: 0.2,
        mobiusReC: 0.4,
        mobiusImC: -0.3,
        mobiusReD: 1,
      },
    },
  },
};

/** The variation list a thumbnail is drawn from: the variation at weight 1
 * with its example parameters, then any companions. */
export function previewVariations(type: VariationType): Variation[] {
  const example = VARIATION_CATALOG[type].example;
  return [
    { ...(example?.params ?? {}), type, weight: 1 },
    ...(example?.companions ?? []).map((v) => ({ ...v })),
  ];
}

/** The pre-affine coupling a thumbnail is drawn with (zero unless the
 * catalog gives a coupled warp an example). */
export function previewCoupling(type: VariationType): PreAffineCoupling {
  return VARIATION_CATALOG[type].example?.coupling ?? NO_PRE_AFFINE_COUPLING;
}

/** The slice a thumbnail shows. */
export function previewPlane(type: VariationType): PreviewPlane {
  return VARIATION_CATALOG[type].example?.plane ?? "xy";
}

/** The framing quantile a thumbnail uses. */
export function previewFrameQuantile(type: VariationType): number {
  return (
    VARIATION_CATALOG[type].example?.frameQuantile ?? PREVIEW_FRAME_QUANTILE
  );
}

/** Does this type's thumbnail use inputs the added variation will not have? */
export function previewUsesExample(type: VariationType): boolean {
  const example = VARIATION_CATALOG[type].example;
  return example?.params !== undefined || example?.coupling !== undefined;
}
